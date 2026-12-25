import { Injectable, Logger } from '@nestjs/common';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ContextoConversacion,
  HuecoGuardado,
  PantallaApp,
  PropuestaGuardada,
  Tarjeta,
  TarjetaAccion,
  TarjetaCancelada,
  TarjetaConfirmada,
  TramoGuardado,
} from '../asistente-bookmy.tipos';
import {
  CandidatoExtra,
  etiquetaExtra,
  ExtraElegido,
  ordenarExtras,
  SenalesExtra,
} from '../logica/extra';
import {
  diaDeLaSemana,
  distanciaLegible,
  duracionLegible,
  estadoDeCita,
  fechaLarga,
  fechaRelativa,
  formatearPrecio,
  Idioma,
  idiomaDelTexto,
  recortar,
} from '../logica/formato';
import { normalizarClave } from '../logica/horario';
import { siguienteRef } from '../logica/memoria';
import {
  DelChat,
  leValeOtroProfesional,
  ProfesionalDeLista,
  profesionalesNombrados,
  profesionalNombrado,
} from '../logica/profesionales';
import {
  diaConNumero,
  DiaConNumero,
  diaEnZona,
  diaNombrado,
  esDiaValido,
  fechaFueraDelNumero,
  hhmm,
  horaLocalAInstante,
  minutosDeHHmm,
  resolverFecha,
  sumarDias,
} from '../logica/tiempo';
import { AgendaAsistenteService } from './agenda.service';
import {
  CatalogoAsistenteService,
  nombreEncaja,
  RELACION_RESERVABLE,
  tarifaBase,
  traducir,
} from './catalogo.service';
import { ESTADOS_ANULADOS, PerfilClienteService } from './perfil.service';
import { ReservasAsistenteService } from './reservas.service';

/** Minutos que vale una propuesta antes de tener que volver a comprobarla. */
const VIGENCIA_PROPUESTA_MIN = 20;

export interface TurnoHerramientas {
  ctx: ContextoConversacion;
  sesion: AuthenticatedUser;
  conversacionId: string;
  turno: number;
  modoPrueba: boolean;
  idioma: Idioma;
  /** zona del usuario (para "hoy" y "mañana" cuando no hay sede) */
  zona: string;
  /** referencia de la propuesta que el usuario confirmó con el botón en este turno */
  confirmadaConBoton: string | null;
  /**
   * Referencia de la propuesta a la que la persona dijo un «sí» claro en
   * este turno, por escrito. Lo decide herramientaObligada (la misma regla
   * que obliga a confirmar). Sin esto ni el botón, confirmar no se ejecuta:
   * el modelo nunca reserva ni cancela por su cuenta.
   */
  siClaroPara?: string | null;
  /** hueco que tocó en la tarjeta en este turno (h1, h2…), si tocó uno */
  huecoElegido?: string | null;
  /**
   * Lo que escribió la persona en este turno (null si tocó una tarjeta):
   * buscar_huecos mira el día que nombra.
   */
  mensaje?: string | null;
  /**
   * Lo que escribió antes en este chat, del más reciente al más antiguo:
   * si un profesional_id no hace el servicio, buscar_huecos dice a quién
   * de los que lo hacen nombró.
   */
  mensajesAnteriores?: string[];
  /**
   * Sede y servicio («5:191») para los que buscar_huecos ya miró en este
   * turno el día que nombró: ahí puede mirar otros. Otra sede u otro
   * servicio en la misma respuesta se corrige igual.
   */
  diaDelMensajeBuscadoEn?: string[];
  /**
   * Lo mismo con el profesional que nombra su mensaje: mirado con él en
   * esa sede y para ese servicio, puede buscar con otro o sin nadie.
   */
  profesionalDelMensajeBuscadoEn?: string[];
  /** las categorías que hay hoy en Bookmy (las mismas que lleva el prompt) */
  categorias?: string[];
  /** lo que buscó en este turno sin ningún resultado */
  busquedasVacias?: string[];
  /**
   * El servidor le ha pedido al modelo que corrija un texto sin respaldo.
   * Desde ahí, confirmar no se ejecuta (salvo el botón Confirmar): una
   * corrección nunca reserva ni cancela sin el «sí» de la persona.
   */
  enRevision?: boolean;
  /** guarda ya la memoria del chat, sin esperar al final del turno */
  guardarContexto: () => Promise<void>;
}

export interface ResultadoHerramienta {
  /** lo que lee el modelo (JSON) */
  datos: Record<string, unknown>;
  tarjetas: Tarjeta[];
  /** una línea para la auditoría del panel */
  resumen: string;
  citasCreadas?: number;
  /**
   * Se canceló una cita reservada junto con otra que sigue activa: el
   * turno lo dice al final del texto y ofrece cancelarla también.
   */
  sigueReservada?: CitaQueSigue | null;
  /**
   * Lo que la herramienta sabe de los profesionales: con esto el filtro
   * mira lo que el texto dice de uno («X no hace ese servicio», «no hay
   * hueco con X»).
   */
  profesionales?: ProfesionalesVistos;
}

/** Los profesionales que ha visto una herramienta. */
export interface ProfesionalesVistos {
  /** sus nombres: los que hacen lo pedido en la sede, los de los huecos… */
  conocidos: string[];
  /** con quién buscó huecos (con su profesional_id), si buscó con alguien */
  buscado?: string | null;
  /** los que, según la herramienta, no hacen lo pedido en esa sede */
  noLoHacen?: string[];
}

/** La otra cita de una reserva con extra, que no se canceló. */
export interface CitaQueSigue {
  /** c1, c2… si está en la lista de sus citas */
  ref: string | null;
  servicio: string;
  /** YYYY-MM-DD y HH:mm, en la hora del negocio */
  dia: string;
  hora: string;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : null;
};
const str = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const error = (mensaje: string, resumen = mensaje): ResultadoHerramienta => ({ datos: { error: mensaje }, tarjetas: [], resumen });

/**
 * La franja de la mañana («por la mañana», «en la mañana», «toda la
 * mañana», «Monday morning»): la que el modelo lee a veces como el día
 * «mañana». Sobre el texto sin tildes y en minúsculas.
 */
const DICE_POR_LA_MANANA =
  /\b(?:la|las|esta|una|toda|cada|media) mananas?\b|\bmornings?\b/;
/**
 * ¿La fecha del modelo es mañana? «mañana» o «tomorrow» tal cual; o, si
 * cae mañana (`pedida`, con el hoy de la sede), una fecha ISO
 * («2026-12-18»: gpt-4o-mini casi siempre la manda así) o una frase que
 * empieza por «mañana» o «tomorrow» («mañana por la mañana», «tomorrow
 * morning»). Un día de la semana («viernes») lo calculó el modelo: no.
 */
const diceManana = (fecha: string, pedida: string | null, hoy: string) => {
  const t = normalizarClave(fecha);
  const palabras = t.replace(/[^a-z]+/g, ' ').trim();
  if (/^(?:manana|tomorrow)$/.test(palabras)) return true;
  if (!pedida || pedida !== sumarDias(hoy, 1)) return false;
  return (
    /^\d{4}-\d{2}-\d{2}(?!\d)/.test(t) ||
    /^(?:manana|tomorrow)\b/.test(palabras)
  );
};

/** El día que nombra su mensaje para buscar_huecos (ver diaDelMensaje). */
interface DiaDelMensaje {
  /** hoy en la sede */
  hoy: string;
  dia: string;
  /** lo nombra con su número («el jueves 7», «el 4 de enero») */
  conNumero?: DiaConNumero;
  /** lo nombró en un mensaje de antes (solo para una fecha ya pasada) */
  deAntes?: boolean;
}

const DIAS_DE_LA_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES_DEL_ANIO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Para el modelo, si el día de la semana que nombra no cae en su número
 * («el miércoles 7» y el 7 es jueves): qué día es cada uno, para que le
 * pregunte cuál quiere. Vacío si cuadra o no nombra ninguno.
 */
function avisoDelNumero(n: DiaConNumero): string {
  if (!n.noCuadra || n.diaSemana === null) return '';
  const nombrado = DIAS_DE_LA_SEMANA[n.diaSemana];
  const mes = n.mes ? ` de ${MESES_DEL_ANIO[n.mes - 1]}` : '';
  const cerca = n.cercano
    ? ` y el ${nombrado} más cercano es el ${Number(n.cercano.slice(8))} (${n.cercano})`
    : '';
  return (
    `Ojo: su mensaje dice ${nombrado} ${n.numero}, pero el ${n.numero}${mes} (${n.dia}) es ${diaDeLaSemana(n.dia)}${cerca}: ` +
    'contesta con el día que has buscado, di qué día de la semana es y pregúntale si es el que quiere.'
  );
}

/** El error de la agenda cuando el profesional_id no hace lo pedido en esa sede. */
const NO_HACE_LO_PEDIDO = /^El profesional_id \d+ no hace /;
/** …y su consejo, que sobra si se dice quién lo hace. */
const BUSCALO_SIN_PROFESIONAL =
  / Búscalo sin profesional_id o mira con \S+ quién lo hace\.$/;
/** Los que se nombran, como mucho, al decir quién lo hace en una sede. */
const MAX_EN_LA_PISTA = 8;

/** Quién hace lo pedido en una sede (ver quienLoHace). */
interface QuienLoHace {
  lista: ProfesionalDeLista[];
  sede: string | null;
  /** lo que no nombra a nadie aunque lo parezca: el nombre de la sede */
  quitar: string[];
}

/**
 * A quién de la lista nombró en sus mensajes de antes: el más reciente
 * que nombra a alguien de ella, si nombra a uno solo (mira los tres
 * últimos).
 */
function nombradoAntes(
  mensajes: string[] | undefined,
  lista: ProfesionalDeLista[],
  quitar: string[],
  delChat: DelChat,
): ProfesionalDeLista | null {
  for (const mensaje of (mensajes ?? []).slice(0, 3)) {
    const nombrados = profesionalesNombrados(mensaje, lista, quitar, delChat);
    if (nombrados.length > 0) {
      return nombrados.length === 1 ? nombrados[0] : null;
    }
  }
  return null;
}

/**
 * Lo que el chat sabe de los nombres además de la lista de la sede: su
 * profesional habitual (puede ser de otra sede) y el nombre de quien
 * escribe (ver profesionalesNombrados).
 */
function delChat(t: TurnoHerramientas): DelChat {
  const habitual = t.ctx.perfil?.profesionalHabitual;
  return {
    otros: habitual ? [{ id: habitual.id, nombre: habitual.nombre }] : [],
    suNombre: t.ctx.perfil?.nombre ?? null,
  };
}

/** Lo que vio una herramienta de los profesionales, si vio alguno. */
function vistos(
  lista: ProfesionalDeLista[],
  otros: string[],
  extra: { buscado?: string | null; noLoHacen?: string[] } = {},
): { profesionales?: ProfesionalesVistos } {
  const conocidos = [...new Set([...lista.map((p) => p.nombre), ...otros])];
  if (conocidos.length === 0 && !extra.buscado && !extra.noLoHacen?.length) {
    return {};
  }
  return {
    profesionales: {
      conocidos,
      ...(extra.buscado ? { buscado: extra.buscado } : {}),
      ...(extra.noLoHacen?.length ? { noLoHacen: extra.noLoHacen } : {}),
    },
  };
}

const PANTALLAS: PantallaApp[] = ['reserva', 'sede', 'mis_reservas', 'perfil', 'notificaciones', 'metodos_pago'];
const TEXTO_BOTON: Record<Idioma, Record<PantallaApp, string>> = {
  es: {
    reserva: 'Terminar la reserva en la app',
    sede: 'Ver el negocio',
    mis_reservas: 'Ver mis reservas',
    perfil: 'Ir a mi perfil',
    notificaciones: 'Ver notificaciones',
    metodos_pago: 'Mis métodos de pago',
  },
  en: {
    reserva: 'Finish the booking in the app',
    sede: 'See the business',
    mis_reservas: 'See my bookings',
    perfil: 'Go to my profile',
    notificaciones: 'See notifications',
    metodos_pago: 'My payment methods',
  },
};

/**
 * Un texto de botón de citas que promete cambiar algo («Cambiar cita a
 * las 12», «Reschedule»). El botón solo abre la pantalla: con ese texto se
 * usa el de siempre. Se mira sin tildes y en minúsculas. En el perfil o
 * los métodos de pago, «Cambiar…» sí es lo que se hace allí.
 */
const PROMETE_UN_CAMBIO =
  /\b(cambi\w*|mover|mueve\w*|muevo|reprogram\w*|aplaz\w*|modific\w*|change\w*|move|moving|reschedul\w*|modif\w*)\b/;
const PANTALLAS_DE_CITAS: PantallaApp[] = ['reserva', 'sede', 'mis_reservas'];

/**
 * Lo que el botón de reserva no puede llevar a la app: el extra (la app
 * reserva un servicio) y una tarifa que no es la que la app pone por
 * defecto. Se dice en el propio botón.
 */
function coletillaReserva(
  falta: { extra: boolean; tarifa: boolean },
  idioma: Idioma,
): string {
  if (falta.extra && falta.tarifa) {
    return idioma === 'en'
      ? ' (add the extra and pick the rate in the app)'
      : ' (añade el extra y elige la tarifa en la app)';
  }
  if (falta.extra)
    return idioma === 'en'
      ? ' (add the extra in the app)'
      : ' (añade el extra en la app)';
  if (falta.tarifa)
    return idioma === 'en'
      ? ' (pick the rate in the app)'
      : ' (elige la tarifa en la app)';
  return '';
}

/** Lo que se abre en la pantalla de reserva cuando sale del chat (un hueco o la propuesta). */
interface OrigenReserva {
  /** de dónde sale, para explicarle al modelo lo que no se usó */
  de: 'hueco' | 'propuesta';
  sedeId: number;
  sede: string;
  profesionalId: number;
  profesional: string;
  dia: string;
  hora: string;
  tramos: TramoGuardado[];
}

/** El hueco o la propuesta de la reserva; un error para el modelo; o nada (se comprueban sus datos). */
type EleccionReserva =
  | { origen: OrigenReserva; descartado: string[] }
  | { error: string; resumen: string }
  | null;

/** «9:05» → «09:05»; si no es una hora, tal cual (la validación lo dirá). */
function horaNormal(hora: string | null): string | null {
  if (!hora || !/^\d{1,2}:\d{2}$/.test(hora)) return hora;
  return hhmm(minutosDeHHmm(hora));
}

/** ¿Empieza todavía en el futuro? Un hueco o una propuesta vieja no abren la reserva. */
function porVenir(inicio: string | undefined, ahora: number): boolean {
  return !!inicio && new Date(inicio).getTime() > ahora;
}

const DE_ORIGEN: Record<OrigenReserva['de'], string> = {
  hueco: 'del hueco elegido',
  propuesta: 'de la propuesta pendiente',
};

/** Lo que el modelo mandó distinto del hueco o la propuesta que se usa. */
function descartadoFrente(
  o: OrigenReserva,
  pedido: {
    sedeId: number | null;
    servicioId: number | null;
    profesionalId: number | null;
    fecha: string | null;
    hora: string | null;
  },
): string[] {
  const de = DE_ORIGEN[o.de];
  const principal = o.tramos[0];
  const fuera: string[] = [];
  if (pedido.sedeId && pedido.sedeId !== o.sedeId)
    fuera.push(`sede_id ${pedido.sedeId}: se usa la ${de} (${o.sede})`);
  if (pedido.servicioId && pedido.servicioId !== principal.servicioId)
    fuera.push(
      `servicio_id ${pedido.servicioId}: se usa el ${de} (${principal.servicio})`,
    );
  if (pedido.profesionalId && pedido.profesionalId !== o.profesionalId)
    fuera.push(
      `profesional_id ${pedido.profesionalId}: se usa el ${de} (${o.profesional})`,
    );
  if (pedido.fecha && pedido.fecha !== o.dia)
    fuera.push(`fecha ${pedido.fecha}: se usa la ${de} (${o.dia})`);
  if (pedido.hora && pedido.hora !== o.hora)
    fuera.push(`hora ${pedido.hora}: se usa la ${de} (${o.hora})`);
  return fuera;
}

/** De dónde sale el extra: la hora elegida (o, sin ella, sede y servicio). */
interface BaseDelExtra {
  sedeId: number;
  sede: string | null;
  /** el servicio principal */
  servicioId: number;
  profesionalId: number | null;
  profesional: string | null;
  /** día y hora del hueco o la propuesta (null si no se sabe) */
  dia: string | null;
  hora: string | null;
  duracion: number | null;
  /** el hueco de la lista para preparar_reserva, si sigue en ella */
  hueco: string | null;
  yaLlevaExtra: boolean;
  /** el servicio del extra que ya lleva esa hora (null si no lleva) */
  extraServicioId: number | null;
  /** lo que mandó el modelo y no se usa */
  descartado: string[];
}

/** Palabras de relleno de un pedido («añádeme también un corte justo después»). */
const RELLENO_PEDIDO =
  /^(una?|unos|unas|del?|los|las|con|para|por|que|the|and|for|with|also|too|just|right|after|then|justo|despues|tambien|luego|otro|otra|mas|quiero|want|please|anad\w*|agreg\w*|sum\w*|add\w*)$/;

/**
 * Los servicios de la sede que pidió añadir la persona: su servicio_id o
 * su nombre («corte de pelo», «haircut», en cualquier idioma de la carta).
 * Devuelve los que mejor encajan (varios si empatan; ninguno si nada).
 */
function serviciosDePedido(
  pedido: unknown,
  nombres: Map<number, string[]>,
): number[] {
  const id = num(pedido);
  if (id && nombres.has(id)) return [id];
  const limpio = (s: string) =>
    s
      .replace(/[^a-z0-9ñ ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const texto = limpio(
    normalizarClave(typeof pedido === 'string' ? pedido : ''),
  );
  if (!texto) return [];
  const palabras = texto
    .split(' ')
    .filter((p) => p.length >= 3 && !RELLENO_PEDIDO.test(p));
  const mismaPalabra = (p: string, w: string) =>
    p === w || (p.length >= 4 && w.length >= 4 && (w.startsWith(p) || p.startsWith(w)));
  /* Con palabras enteras («espalda» no lleva dentro «Spa»): igual 4; uno
     dentro del otro 3; todas sus palabras 2; la mitad o más, menos. */
  const puntosDe = (suNombre: string): number => {
    const nombre = limpio(suNombre);
    if (!nombre) return 0;
    if (nombre === texto) return 4;
    if (` ${nombre} `.includes(` ${texto} `) || ` ${texto} `.includes(` ${nombre} `)) {
      return 3;
    }
    if (palabras.length === 0) return 0;
    const suyas = nombre.split(' ');
    const dentro = palabras.filter((p) => suyas.some((w) => mismaPalabra(p, w))).length;
    if (dentro === palabras.length) return 2;
    return dentro * 2 >= palabras.length ? dentro / palabras.length : 0;
  };
  let mejor = 0;
  let ids: number[] = [];
  for (const [servicioId, lista] of nombres) {
    const puntos = Math.max(0, ...lista.map(puntosDe));
    if (puntos <= 0) continue;
    if (puntos > mejor + 1e-9) {
      mejor = puntos;
      ids = [servicioId];
    } else if (Math.abs(puntos - mejor) <= 1e-9) ids.push(servicioId);
  }
  return ids;
}

/**
 * Ejecuta las herramientas del asistente con la sesión del usuario y
 * va dejando en la memoria de la conversación lo que hace falta para
 * el siguiente paso (opciones, huecos, propuesta…).
 */
@Injectable()
export class HerramientasService {
  private readonly logger = new Logger(HerramientasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogo: CatalogoAsistenteService,
    private readonly perfil: PerfilClienteService,
    private readonly agenda: AgendaAsistenteService,
    private readonly reservas: ReservasAsistenteService,
  ) {}

  async ejecutar(nombre: string, args: Record<string, unknown>, t: TurnoHerramientas): Promise<ResultadoHerramienta> {
    try {
      switch (nombre) {
        case 'buscar_servicios':
          return await this.buscarServicios(args, t);
        case 'ver_sede':
          return await this.verSede(args, t);
        case 'mi_historial':
          return await this.miHistorial(args, t);
        case 'buscar_huecos':
          return await this.buscarHuecos(args, t);
        case 'sugerir_extra':
          return await this.sugerirExtra(args, t);
        case 'preparar_reserva':
          return await this.prepararReserva(args, t);
        case 'confirmar':
          return await this.confirmar(args, t);
        case 'mis_citas':
          return await this.misCitas(t);
        case 'preparar_cancelacion':
          return await this.prepararCancelacion(args, t);
        case 'abrir_en_app':
          return await this.abrirEnApp(args, t);
        default:
          return error(`La herramienta ${nombre} no existe.`);
      }
    } catch (e) {
      this.logger.error(`Herramienta ${nombre} falló: ${e instanceof Error ? e.stack ?? e.message : e}`);
      return error('No se pudo consultar ahora mismo. Inténtalo de otra forma o más tarde.', `${nombre}: error interno`);
    }
  }

  /* ── Buscar ───────────────────────────────────────────────── */

  private async buscarServicios(args: Record<string, unknown>, t: TurnoHerramientas): Promise<ResultadoHerramienta> {
    const texto = str(args.texto, 80);
    if (!texto) return error('Falta qué buscar.');
    const ciudad = str(args.ciudad, 60);
    const conUbicacion = t.ctx.perfil?.lat != null && t.ctx.perfil?.lng != null;
    const r = await this.catalogo.buscarServicios({
      texto,
      ciudad,
      idioma: t.idioma,
      lat: t.ctx.perfil?.lat ?? null,
      lng: t.ctx.perfil?.lng ?? null,
      maximo: 6,
    });

    t.ctx.opciones = r.opciones.map((o, i) => ({
      ref: `o${i + 1}`,
      sedeId: o.sedeId,
      sede: o.sede,
      servicioId: o.servicioId,
      servicio: o.servicio,
      precio: formatearPrecio(o.tarifa.importe, o.tarifa.moneda, t.idioma),
    }));
    const sedesDistintas = new Set(r.opciones.map((o) => o.sedeId));
    if (sedesDistintas.size === 1) t.ctx.ultimaSede = { id: r.opciones[0].sedeId, nombre: r.opciones[0].sede };
    const nombres = [...new Set(r.sedesPorNombre.map((x) => x.sede))].join(', ');
    /* Lo que pidió no sale en su carta: la tarjeta es su carta. */
    const titulo = r.negocioNombrado?.noEncontrado
      ? t.idioma === 'en'
        ? `${nombres}: services`
        : `Carta de ${nombres}`
      : t.idioma === 'en'
        ? `Options for “${texto}”`
        : `Opciones para «${texto}»`;

    const datos = {
      opciones: r.opciones.map((o, i) => ({
        ref: `o${i + 1}`,
        sede_id: o.sedeId,
        sede: o.sede,
        negocio: o.empresa,
        ciudad: o.ciudad,
        /* Con un negocio nombrado, la ciudad no filtra (y puede ser su
           nombre puesto en la ciudad): «false» se leería como «no está
           donde lo pides». */
        ...(ciudad && !r.negocioNombrado
          ? { en_la_ciudad_pedida: o.enCiudad }
          : {}),
        /* Pidió un tipo de negocio («una barbería»): si este es de ese tipo. */
        ...(o.delTipo !== undefined ? { del_tipo_pedido: o.delTipo } : {}),
        distancia:
          o.distanciaKm != null
            ? distanciaLegible(o.distanciaKm, t.idioma)
            : null,
        valoracion: o.valoracion,
        servicio_id: o.servicioId,
        servicio: o.servicio,
        descripcion: o.descripcion,
        precio: `${o.variasTarifas ? 'desde ' : ''}${formatearPrecio(o.tarifa.importe, o.tarifa.moneda, t.idioma)}`,
        duracion: duracionLegible(o.tarifa.duracion),
      })),
      negocios_por_nombre: r.sedesPorNombre.map((s) => ({ sede_id: s.sedeId, sede: s.sede, negocio: s.empresa, direccion: s.direccion })),
      nota: notaDeBusqueda({
        hay: r.opciones.length > 0,
        ciudad,
        ciudadSinResultados: r.ciudadSinResultados,
        fueraDeLaCiudad: r.opciones.some((o) => !o.enCiudad),
        conUbicacion,
        otrasDelTipo:
          r.opciones.some((o) => o.delTipo === true) &&
          r.opciones.some((o) => o.delTipo === false),
        texto,
        negocio: r.negocioNombrado
          ? {
              nombres,
              servicio: r.negocioNombrado.servicio,
              noEncontrado: !!r.negocioNombrado.noEncontrado,
            }
          : null,
        vaciasAntes: t.busquedasVacias ?? [],
        categorias: t.categorias ?? [],
      }),
    };
    /* Para la búsqueda siguiente de este turno: lo que no dio nada. */
    if (r.opciones.length === 0) {
      t.busquedasVacias = [...(t.busquedasVacias ?? []), texto];
    }

    const tarjetas: Tarjeta[] = r.opciones.length
      ? [
          {
            tipo: 'opciones',
            titulo,
            opciones: r.opciones.map((o, i) => ({
              ref: `o${i + 1}`,
              sedeId: o.sedeId,
              sede: o.sede,
              empresa: o.empresa,
              direccion: o.direccion,
              distancia:
                o.distanciaKm != null
                  ? distanciaLegible(o.distanciaKm, t.idioma)
                  : null,
              servicioId: o.servicioId,
              servicio: o.servicio,
              precio: `${o.variasTarifas ? (t.idioma === 'en' ? 'from ' : 'desde ') : ''}${formatearPrecio(o.tarifa.importe, o.tarifa.moneda, t.idioma)}`,
              duracion: duracionLegible(o.tarifa.duracion),
              imagen: o.imagen,
              valoracion: o.valoracion,
            })),
          },
        ]
      : [];
    return { datos, tarjetas, resumen: `buscar «${texto}»: ${r.opciones.length} opciones` };
  }

  private async verSede(args: Record<string, unknown>, t: TurnoHerramientas): Promise<ResultadoHerramienta> {
    const sedeId = num(args.sede_id);
    if (!sedeId) return error('Falta sede_id.');
    const s = await this.catalogo.verSede(sedeId, t.idioma);
    if (!s) return error('Esa sede no existe o no acepta reservas ahora mismo.');
    /* Pidió otro negocio: el sede_id de la memoria no vale. */
    const pedido = str(args.nombre, 80);
    if (
      pedido &&
      !nombreEncaja(pedido, `${s.nombre} ${s.empresa ?? ''}`, s.lugar)
    ) {
      return error(
        `Esa sede es «${s.nombre}», no «${pedido}». Busca «${pedido}» por su nombre con buscar_servicios.`,
        `ver sede ${sedeId}: no es «${pedido}»`,
      );
    }
    t.ctx.ultimaSede = { id: s.sedeId, nombre: s.nombre };

    return {
      datos: {
        sede_id: s.sedeId,
        nombre: s.nombre,
        negocio: s.empresa,
        descripcion: s.descripcion,
        direccion: s.direccion,
        telefono: s.telefono,
        valoracion: s.valoracion,
        horario: s.horario,
        profesionales: s.profesionales.map((p) => ({ profesional_id: p.id, nombre: p.nombre })),
        servicios: s.servicios.slice(0, 40).map((x) => ({
          servicio_id: x.servicioId,
          nombre: x.nombre,
          categoria: x.categoria,
          precio: x.precio,
          duracion: x.duracion,
          profesionales: x.profesionales,
        })),
      },
      tarjetas: [
        {
          tipo: 'sede',
          sedeId: s.sedeId,
          nombre: s.nombre,
          empresa: s.empresa,
          direccion: s.direccion,
          imagen: s.imagen,
          valoracion: s.valoracion,
          horario: s.horario,
          servicios: s.servicios.slice(0, 6).map((x) => ({ servicioId: x.servicioId, nombre: x.nombre, precio: x.precio, duracion: x.duracion })),
        },
      ],
      resumen: `ver sede ${s.nombre}: ${s.servicios.length} servicios`,
    };
  }

  private async miHistorial(args: Record<string, unknown>, t: TurnoHerramientas): Promise<ResultadoHerramienta> {
    const sedeId = num(args.sede_id) ?? undefined;
    const h = await this.perfil.historial(t.sesion.userId, t.idioma, t.zona, sedeId);
    return {
      datos: { ...h, servicios_que_valoro_bien: t.ctx.perfil?.serviciosQueLeEncantaron ?? [] },
      tarjetas: [],
      resumen: `historial: ${h.visitas} visitas`,
    };
  }

  /* ── Huecos y extra ───────────────────────────────────────── */

  private async buscarHuecos(args: Record<string, unknown>, t: TurnoHerramientas): Promise<ResultadoHerramienta> {
    const sedeId = num(args.sede_id);
    const servicioId = num(args.servicio_id);
    if (!sedeId || !servicioId) return error('Faltan sede_id y servicio_id.');
    const extraId = num(args.extra_servicio_id);
    const profesionalPedido = num(args.profesional_id);
    const habitual = t.ctx.perfil?.profesionalHabitual;

    /* Quién hace aquí lo pedido. Si su mensaje nombra a uno solo de ellos
       («con Katy Alvarez») y el modelo pasa otro profesional_id (el de la
       habitual, que es de otra sede) o ninguno, se busca con ese y se le
       dice, como con el día. Mirado ya con él en esta sede y para este
       servicio, puede buscar con otro o sin nadie en la misma respuesta.
       En la duda no se toca: un nombre de pila que comparte con la
       habitual, el de otra persona o el suyo propio no nombran a nadie
       (ver profesionalesNombrados). */
    const quienes = await this.quienLoHace(
      sedeId,
      extraId && extraId !== servicioId ? [servicioId, extraId] : [servicioId],
    );
    const claveDelProfesional = `${sedeId}:${servicioId}`;
    /* Su habitual no está entre quienes lo hacen aquí: no lo hace en esta
       sede (respalda lo que se diga de ella; ver profesionalSinBuscar). */
    const habitualFuera =
      habitual?.nombre &&
      quienes.lista.length > 0 &&
      !quienes.lista.some((p) => p.id === habitual.id)
        ? [habitual.nombre]
        : [];
    const nombrado =
      t.mensaje &&
      !t.profesionalDelMensajeBuscadoEn?.includes(claveDelProfesional) &&
      !leValeOtroProfesional(t.mensaje)
        ? profesionalNombrado(t.mensaje, quienes.lista, quienes.quitar, delChat(t))
        : null;
    let profesionalId = profesionalPedido;
    let profesionalCorregido: string | null = null;
    if (nombrado && nombrado.id !== profesionalPedido) {
      profesionalId = nombrado.id;
      profesionalCorregido =
        `${profesionalPedido ? `Pediste profesional_id ${profesionalPedido}` : 'Buscaste sin profesional_id'}, ` +
        `pero su mensaje nombra a ${nombrado.nombre} (profesional_id ${nombrado.id}), que hace este servicio en ${quienes.sede ?? 'esta sede'}: ` +
        `se ha buscado con ${nombrado.nombre}. Contesta con lo que salga con ${nombrado.nombre}.`;
    }

    /* El día lo pone la persona, pero se corrigen los errores de siempre:
       su mensaje nombra un día «por la mañana» («el lunes por la mañana»,
       «Monday morning») y el modelo pide mañana («mañana», «tomorrow
       morning» o la fecha ISO de mañana, que es como la suele mandar), o
       ningún día. Un día de la semana que cae mañana lo ha calculado él
       («Mi boda es el sábado, ¿me haces las uñas antes?» → «viernes»): se
       deja. Con su número («el jueves 7», «el 4 de enero») manda el
       número: se corrige la fecha que no cae en él, la que ya ha pasado y
       un día de la semana sin número («jueves» era el 24/12, no el 7). */
    const fechaDada = str(args.fecha, 40);
    let fecha = fechaDada;
    let fechaCorregida: string | null = null;
    let avisoFecha: string | null = null;
    const claveDelMensaje = `${sedeId}:${servicioId}`;
    const delMensaje = await this.diaDelMensaje(
      sedeId,
      claveDelMensaje,
      t,
      fechaDada,
    );
    if (delMensaje) {
      const { hoy, dia, conNumero, deAntes } = delMensaje;
      const pedida = fechaDada ? resolverFecha(fechaDada, hoy) : hoy;
      const leyoManana = !fechaDada || diceManana(fechaDada, pedida, hoy);
      const corrige = conNumero
        ? fechaFueraDelNumero(fechaDada, conNumero, hoy)
        : leyoManana;
      if (pedida !== dia && corrige) {
        fecha = dia;
        const franja =
          leyoManana &&
          fechaDada &&
          DICE_POR_LA_MANANA.test(normalizarClave(t.mensaje ?? ''));
        const aviso = conNumero ? avisoDelNumero(conNumero) : '';
        fechaCorregida =
          `Pediste ${fechaDada ? `«${fechaDada}»` : 'hoy'}${pedida && pedida !== fechaDada ? ` (${pedida})` : ''}` +
          `${pedida && pedida < hoy ? ', que ya ha pasado' : ''}, ` +
          `pero su mensaje${deAntes ? ' de antes' : ''} nombra ${fechaRelativa(dia, hoy, 'es')} (${dia}): se ha buscado ese día. ` +
          (!conNumero || franja
            ? '«Por la mañana» o «por la tarde» dicen la franja, no el día. '
            : '') +
          (aviso || 'Contesta con este día.');
      } else if (conNumero?.noCuadra) {
        /* Busca su número o el día de la semana más cercano, como pidió
           el modelo, pero no cuadran: que le pregunte (antes se buscaba
           el siguiente miércoles 7, en abril). */
        avisoFecha = avisoDelNumero(conNumero) || null;
      }
    }
    const delMensajeDeAntes = !!(fechaCorregida && delMensaje?.deAntes);
    /* Para la auditoría: lo que pidió el modelo y lo que se buscó. */
    const pedidoTexto = (usada: string | null) =>
      `fecha «${fechaDada ?? '—'}» → ${usada ?? '?'}${fechaCorregida ? (delMensajeDeAntes ? ' (el día de su mensaje de antes)' : ' (el día de su mensaje)') : ''}, ` +
      `sede ${sedeId}, servicio ${servicioId}${extraId ? ` + ${extraId}` : ''}, profesional ${profesionalPedido ?? '—'}` +
      (profesionalCorregido ? ` → ${profesionalId} (el de su mensaje)` : '');

    const r = await this.agenda.buscarHuecos({
      sedeId,
      servicioId,
      extraServicioId: extraId && extraId !== servicioId ? extraId : null,
      profesionalId,
      profesionalPreferidoId: habitual && habitual.sedeId === sedeId ? habitual.id : null,
      fecha,
      soloEseDia: args.solo_ese_dia === true,
      horaPreferida: str(args.hora_preferida, 5),
      franja: str(args.franja, 10),
      duracion: num(args.duracion),
      idioma: t.idioma,
      maximo: 4,
    });
    if (!r.ok) {
      const resumen = `huecos: ${r.motivo} · ${pedidoTexto(fecha)}`;
      if (!profesionalId || !NO_HACE_LO_PEDIDO.test(r.motivo)) {
        return error(r.motivo, resumen);
      }
      /* Ese profesional_id no lo hace aquí: quién es, quién lo hace y a
         quién de ellos nombra la persona (en directo, el modelo pasaba el
         de la habitual y luego decía «Katy no realiza ese servicio»). */
      const noVa = await this.profesionalQueNoVa(profesionalId, {
        sedeId,
        sede: quienes.sede ?? undefined,
        servicioId,
      });
      const pista = this.pistaDeQuienLoHace(quienes, t, true);
      const motivo = [
        pista ? r.motivo.replace(BUSCALO_SIN_PROFESIONAL, '') : r.motivo,
        noVa.texto,
        pista,
      ]
        .filter(Boolean)
        .join(' ');
      const fuera = [
        ...new Set([...(noVa.nombre ? [noVa.nombre] : []), ...habitualFuera]),
      ];
      return {
        ...error(motivo, resumen),
        ...vistos(quienes.lista, fuera, { noLoHacen: fuera }),
      };
    }

    /* El día de su mensaje ya está mirado en esta sede y para este
       servicio: aquí puede buscar otros. Lo mismo con quien nombra. */
    if (delMensaje && r.diaPedido === delMensaje.dia) {
      t.diaDelMensajeBuscadoEn = [
        ...(t.diaDelMensajeBuscadoEn ?? []),
        claveDelMensaje,
      ];
    }
    if (nombrado && profesionalId === nombrado.id) {
      t.profesionalDelMensajeBuscadoEn = [
        ...(t.profesionalDelMensajeBuscadoEn ?? []),
        claveDelProfesional,
      ];
    }
    /* Con quién buscó, para el filtro de lo que diga de él. */
    const buscado = profesionalId
      ? (quienes.lista.find((p) => p.id === profesionalId)?.nombre ??
        r.huecos.find((h) => h.profesionalId === profesionalId)?.profesional ??
        null)
      : null;
    t.ctx.ultimaSede = { id: r.sede.id, nombre: r.sede.nombre };
    t.ctx.ultimoServicio = { id: r.servicio.id, nombre: r.servicio.nombre };
    const hoy = diaEnZona(new Date(), r.zona);
    const correccion = {
      ...(fechaCorregida ? { fecha_corregida: fechaCorregida } : {}),
      ...(avisoFecha ? { aviso_fecha: avisoFecha } : {}),
      ...(profesionalCorregido
        ? { profesional_corregido: profesionalCorregido }
        : {}),
    };

    /* La sede cierra el día pedido (festivo, sin horario o cerrado todo
       el día, según la agenda): es «ese día cierra», no «no queda hueco»
       (A12: del festivo del 6 de enero decía que no había hueco, sin más). */
    const cierraEseDia = r.cerrados?.includes(r.diaPedido) === true;
    const cierra = cierraEseDia
      ? `${r.sede.nombre} cierra ${fechaRelativa(r.diaPedido, hoy, t.idioma)} (${r.diaPedido}): es festivo o no abre ese día. ` +
        'Dile que ese día cierra (no que no queda hueco) y '
      : '';
    const cierraResumen = cierraEseDia ? ` · el ${r.diaPedido} cierra` : '';
    const cerrado = cierraEseDia ? { dia_pedido_cerrado: true } : {};

    if (!r.dia || r.huecos.length === 0) {
      t.ctx.huecos = [];
      const hasta = sumarDias(r.diaPedido, args.solo_ese_dia === true ? 0 : 13);
      const sinHueco =
        args.solo_ese_dia === true
          ? cierraEseDia
            ? `${cierra}busca el siguiente día con hueco: llama a buscar_huecos con fecha ${sumarDias(r.diaPedido, 1)}, sin solo_ese_dia, y ofrécele lo que salga.`
            : `No queda ningún hueco ${fechaRelativa(r.diaPedido, hoy, t.idioma)} para ${r.servicio.nombre} en ${r.sede.nombre}. Ofrece mirar otro día.`
          : `${cierra}No hay huecos para ${r.servicio.nombre} en ${r.sede.nombre} entre ${r.diaPedido} y ${hasta}${args.franja ? ' en esa franja' : ''}. Ofrece otra franja, otro profesional u otro negocio.`;
      return {
        datos: {
          huecos: [],
          dia_pedido: r.diaPedido,
          ...cerrado,
          ...correccion,
          nota: sinHueco,
        },
        tarjetas: [],
        resumen: `huecos ${r.servicio.nombre} en ${r.sede.nombre}: ninguno · ${pedidoTexto(r.diaPedido)}${cierraResumen}`,
        ...vistos(quienes.lista, habitualFuera, {
          buscado,
          noLoHacen: habitualFuera,
        }),
      };
    }

    const nombreDe = (servicioIdTramo: number) => (r.extra && servicioIdTramo === r.extra.id ? r.extra.nombre : r.servicio.nombre);
    const tarifaDe = (servicioIdTramo: number) => (r.extra && servicioIdTramo === r.extra.id ? r.extra.tarifa : r.servicio.tarifa);

    const guardados: HuecoGuardado[] = r.huecos.map((h, i) => ({
      ref: `h${i + 1}`,
      sedeId: r.sede.id,
      sede: r.sede.nombre,
      dia: h.dia,
      hora: hhmm(h.inicioMin),
      profesionalId: h.profesionalId,
      profesional: h.profesional,
      tramos: h.tramos.map<TramoGuardado>((tr) => ({
        servicioId: tr.servicioId,
        servicio: nombreDe(tr.servicioId),
        profesionalId: h.profesionalId,
        profesional: h.profesional,
        inicio: tr.inicio.toISOString(),
        fin: tr.fin.toISOString(),
        duracion: tr.duracion,
        importe: tarifaDe(tr.servicioId).importe,
        moneda: tarifaDe(tr.servicioId).moneda,
      })),
    }));
    t.ctx.huecos = guardados;

    const total = guardados[0].tramos.reduce((s, x) => s + x.importe, 0);
    const moneda = guardados[0].tramos[0].moneda;
    const diaTexto = fechaRelativa(r.dia, hoy, t.idioma);
    const servicioTexto = r.extra ? `${r.servicio.nombre} + ${r.extra.nombre}` : r.servicio.nombre;

    return {
      datos: {
        sede: r.sede.nombre,
        servicio: servicioTexto,
        dia: r.dia,
        dia_texto: diaTexto,
        dia_pedido: r.diaPedido,
        ...correccion,
        dia_pedido_sin_hueco: r.dia !== r.diaPedido ? r.diaPedido : null,
        ...cerrado,
        huecos: guardados.map((h) => ({ ref: h.ref, hora: h.hora, profesional: h.profesional, profesional_id: h.profesionalId })),
        mas_huecos_ese_dia: Math.max(0, r.libresEseDia - guardados.length),
        otros_dias_con_hueco: r.otrosDias.map((d) => fechaRelativa(d, hoy, t.idioma)),
        precio: formatearPrecio(total, moneda, t.idioma),
        duracion: duracionLegible(guardados[0].tramos.reduce((s, x) => s + x.duracion, 0)),
        nota:
          (cierraEseDia
            ? `${cierra}ofrécele estas horas: ${diaTexto} es el primer día con hueco. `
            : '') +
          'Enseñados en una tarjeta. Menciona una o dos horas y pregunta cuál prefiere.',
      },
      tarjetas: [
        {
          tipo: 'huecos',
          titulo: fechaLarga(r.dia, t.idioma),
          fecha: diaTexto,
          sede: r.sede.nombre,
          servicio: servicioTexto,
          huecos: guardados.map((h) => ({
            ref: h.ref,
            hora: h.hora,
            profesional: h.profesional,
            texto: t.idioma === 'en' ? `${h.hora} with ${h.profesional}` : `${h.hora} con ${h.profesional}`,
          })),
        },
      ],
      resumen: `huecos ${servicioTexto} en ${r.sede.nombre} ${r.dia}: ${guardados.map((h) => h.hora).join(', ')} · ${pedidoTexto(r.diaPedido)}${cierraResumen}`,
      ...vistos(
        quienes.lista,
        [...guardados.map((h) => h.profesional), ...habitualFuera],
        { buscado, noLoHacen: habitualFuera },
      ),
    };
  }

  /**
   * Quién hace en la sede todo lo pedido (el servicio y, si va, el extra),
   * con su nombre y por orden, y el nombre de la sede (no nombra a nadie:
   * «Peluquería Lucía»). Si no se puede leer, nadie: solo sirve para ver
   * a quién nombra su mensaje y para decírselo al modelo.
   */
  private async quienLoHace(
    sedeId: number,
    servicioIds: number[],
  ): Promise<QuienLoHace> {
    try {
      const filas = await this.prisma.serviceSedeProfesional.findMany({
        where: {
          ...RELACION_RESERVABLE,
          sedeId,
          serviceId: { in: servicioIds },
        },
        select: {
          serviceId: true,
          profesional: { select: { id: true, nombre: true } },
          sede: { select: { nombre: true } },
        },
      });
      const suyos = new Map<number, { p: ProfesionalDeLista; s: Set<number> }>();
      let sede: string | null = null;
      for (const f of filas ?? []) {
        sede ??= f.sede?.nombre ?? null;
        if (!f.profesional) continue;
        const uno = suyos.get(f.profesional.id) ?? {
          p: { id: f.profesional.id, nombre: f.profesional.nombre },
          s: new Set<number>(),
        };
        uno.s.add(f.serviceId);
        suyos.set(f.profesional.id, uno);
      }
      const lista = [...suyos.values()]
        .filter((x) => servicioIds.every((id) => x.s.has(id)))
        .map((x) => x.p)
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      return { lista, sede, quitar: sede ? [sede] : [] };
    } catch (e) {
      this.logger.warn(
        `Asistente Bookmy: no se pudo leer quién hace el servicio en la sede ${sedeId}: ${e instanceof Error ? e.message : String(e)}`,
      );
      return { lista: [], sede: null, quitar: [] };
    }
  }

  /**
   * Para el modelo: quién hace lo pedido en la sede, con su profesional_id,
   * y a cuál de ellos nombra la persona (en este mensaje o, si no, en uno
   * de antes). Con `paraBuscar`, qué hacer con eso. Vacío si no se sabe
   * quién lo hace.
   */
  private pistaDeQuienLoHace(
    q: QuienLoHace,
    t: TurnoHerramientas,
    paraBuscar: boolean,
  ): string {
    if (q.lista.length === 0) return '';
    const lista = q.lista
      .slice(0, MAX_EN_LA_PISTA)
      .map((p) => `${p.nombre} (profesional_id ${p.id})`)
      .join(', ');
    const mas =
      q.lista.length > MAX_EN_LA_PISTA
        ? ` y ${q.lista.length - MAX_EN_LA_PISTA} más`
        : '';
    const partes = [`En ${q.sede ?? 'esta sede'} lo hacen: ${lista}${mas}.`];
    /* «Katy está de vacaciones, ¿quién más…?»: no se le manda con Katy. */
    const conocidos = delChat(t);
    const leVale = leValeOtroProfesional(t.mensaje);
    const ahora = leVale
      ? null
      : profesionalNombrado(t.mensaje, q.lista, q.quitar, conocidos);
    const antes =
      ahora || leVale
        ? null
        : nombradoAntes(t.mensajesAnteriores, q.lista, q.quitar, conocidos);
    const nombrado = ahora ?? antes;
    if (nombrado) {
      partes.push(
        `${ahora ? 'Su mensaje nombra' : 'Antes nombró'} a ${nombrado.nombre}: profesional_id ${nombrado.id}.` +
          (paraBuscar ? ' Busca con ese profesional_id.' : ''),
      );
    } else if (paraBuscar) {
      partes.push(
        'Si nombra a alguien de esta lista, usa su profesional_id; si no, busca sin profesional_id.',
      );
    }
    return partes.join(' ');
  }

  /**
   * El día que nombra lo que escribió en este turno, si aún no se ha
   * mirado en esa sede para ese servicio: el día con su número («el
   * jueves 7», «el 4 de enero»), o, si dice «por la mañana» (o
   * «morning»), el único día que busca. Si no nombra ninguno y el modelo
   * pide una fecha ya pasada, el día con ese mismo número de su mensaje
   * de antes («2026-12-07» por «el jueves 7» del mensaje anterior). Con
   * «hoy» de la sede, como la agenda.
   */
  private async diaDelMensaje(
    sedeId: number,
    clave: string,
    t: TurnoHerramientas,
    fechaDada: string | null,
  ): Promise<DiaDelMensaje | null> {
    const mensaje = t.mensaje;
    if (!mensaje || t.diaDelMensajeBuscadoEn?.includes(clave)) return null;
    const porLaManana = DICE_POR_LA_MANANA.test(normalizarClave(mensaje));
    /* «el 2» a secas, con dos opciones o huecos en pantalla, puede ser
       la opción 2: no es un día. */
    const enPantalla = Math.max(
      Array.isArray(t.ctx.huecos) ? t.ctx.huecos.length : 0,
      Array.isArray(t.ctx.opciones) ? t.ctx.opciones.length : 0,
    );
    const conNumero = (texto: string, hoy: string) => {
      const n = diaConNumero(texto, hoy);
      return n && !(n.soloElNumero && n.numero <= enPantalla) ? n : null;
    };
    const nombra = (hoy: string): DiaDelMensaje | null => {
      const n = conNumero(mensaje, hoy);
      if (n) return { hoy, dia: n.dia, conNumero: n };
      const dia = porLaManana ? diaNombrado(mensaje, hoy) : null;
      if (dia) return { hoy, dia };
      /* Lo de antes, solo para una fecha ISO ya pasada con su número. */
      if (!fechaDada || !esDiaValido(fechaDada) || fechaDada >= hoy) {
        return null;
      }
      if (diaNombrado(mensaje, hoy)) return null;
      for (const antes of (t.mensajesAnteriores ?? []).slice(0, 3)) {
        const m = conNumero(antes, hoy);
        if (m) {
          const mismoNumero =
            Number(fechaDada.slice(8)) === m.numero &&
            (m.mes === null || Number(fechaDada.slice(5, 7)) === m.mes);
          return mismoNumero
            ? { hoy, dia: m.dia, conNumero: m, deAntes: true }
            : null;
        }
        /* otro día después: ese ya no es el que busca */
        if (diaNombrado(antes, hoy)) return null;
      }
      return null;
    };
    /* Primero con la zona del usuario: casi ningún mensaje nombra un día,
       y así no se pregunta la zona de la sede. */
    if (!nombra(diaEnZona(new Date(), t.zona))) return null;
    return nombra(
      diaEnZona(new Date(), await this.agenda.zonaDeSede(sedeId)),
    );
  }

  /**
   * UN extra para la hora elegida. El servicio, el profesional, el día y la
   * hora salen del hueco (el que pasa el modelo, el que tocó la persona en
   * este turno) o de la propuesta pendiente: un sede_id, servicio_id o
   * profesional_id del modelo que no cuadre no se usa (va en `descartado`).
   * Solo se ofrece lo que ese profesional hace en esa sede y cabe justo
   * después en su agenda. Con `pedido` (lo que pidió añadir la persona) se
   * mira ese servicio: si cabe, se ofrece igual que un extra; si no (o si
   * la hora ya lleva un extra), se dice por qué y que se reserva aparte. Sin
   * hueco ni propuesta, valen sede_id y servicio_id (y no se puede mirar la
   * agenda).
   */
  private async sugerirExtra(
    args: Record<string, unknown>,
    t: TurnoHerramientas,
  ): Promise<ResultadoHerramienta> {
    const base = this.baseDelExtra(args, t);
    if ('error' in base) return error(base.error, base.resumen);
    const { sedeId, servicioId, descartado } = base;
    const ids = `sede ${sedeId}, servicio ${servicioId}${base.profesionalId ? `, profesional ${base.profesionalId}` : ''}`;
    const ninguno = (motivo: string, nota: string): ResultadoHerramienta => ({
      datos: {
        extra: null,
        nota,
        ...(descartado.length ? { descartado } : {}),
      },
      tarjetas: [],
      resumen: `extra: ninguno (${motivo}) · ${ids}`,
    });
    const pedido = args.pedido;
    const conPedido = typeof pedido === 'number' || !!str(pedido, 80);
    /* Con pedido sí se sigue: extraPedido dice que va aparte. */
    if (base.yaLlevaExtra && !conPedido) {
      return ninguno(
        'ya lleva un extra',
        'Esa hora ya lleva un extra. Sigue con la reserva.',
      );
    }

    const relaciones = await this.prisma.serviceSedeProfesional.findMany({
      where: {
        ...RELACION_RESERVABLE,
        sedeId,
        service: { is: { interno: false } },
      },
      select: {
        profesionalId: true,
        service: {
          select: {
            id: true,
            categoryId: true,
            translations: { select: { language: true, name: true } },
            prices: { select: { amount: true, duration: true, currency: true } },
          },
        },
      },
    });
    const sede = await this.prisma.sede.findUnique({
      where: { id: sedeId },
      select: {
        nombre: true,
        empresa: { select: { country: { select: { moneda: true } } } },
      },
    });
    const moneda = sede?.empresa?.country?.moneda ?? 'EUR';
    const nombreSede = base.sede ?? sede?.nombre ?? 'esa sede';

    /* La carta de la sede y lo que hace allí cada profesional. */
    const oferta = new Map<number, CandidatoExtra>();
    const nombres = new Map<number, string[]>();
    const porProfesional = new Map<number, Set<number>>();
    for (const r of relaciones) {
      const s = r.service;
      if (r.profesionalId) {
        const suyos = porProfesional.get(r.profesionalId) ?? new Set<number>();
        porProfesional.set(r.profesionalId, suyos.add(s.id));
      }
      if (oferta.has(s.id)) continue;
      const { base: tarifa } = tarifaBase(s.prices, moneda);
      if (!tarifa) continue;
      oferta.set(s.id, {
        servicioId: s.id,
        nombre: traducir(s.translations, t.idioma).nombre,
        categoriaId: s.categoryId,
        importe: tarifa.importe,
        duracion: tarifa.duracion,
        moneda: tarifa.moneda,
      });
      nombres.set(
        s.id,
        s.translations.map((x) => normalizarClave(x.name)),
      );
    }
    const principal =
      oferta.get(servicioId) ??
      (await this.servicioSuelto(servicioId, t.idioma, moneda));
    if (!principal) return error('Ese servicio no se ofrece en esta sede.');
    /* Sin hueco, un profesional_id que no hace el servicio no filtra nada. */
    if (
      base.profesionalId &&
      !base.dia &&
      !porProfesional.get(base.profesionalId)?.has(servicioId)
    ) {
      /* Con quién lo hace allí y a quién de ellos nombró. */
      const pista = this.pistaDeQuienLoHace(
        await this.quienLoHace(sedeId, [servicioId]),
        t,
        false,
      );
      descartado.push(
        `profesional_id ${base.profesionalId}: no hace ese servicio en esta sede${pista ? `. ${pista}` : ''}`,
      );
      base.profesionalId = null;
    }
    const loHace = base.profesionalId
      ? (porProfesional.get(base.profesionalId) ?? new Set<number>())
      : new Set(oferta.keys());

    if (conPedido) {
      const encontrados = serviciosDePedido(pedido, nombres)
        .map((id) => oferta.get(id))
        .filter((c): c is CandidatoExtra => !!c);
      /* Si empatan varios, el que hace ese profesional. */
      const suyos = encontrados.filter((c) => loHace.has(c.servicioId));
      return this.extraPedido(
        { ...base, nombreSede, ids },
        suyos.length === 1 ? suyos : encontrados,
        typeof pedido === 'number' ? String(pedido) : (str(pedido, 80) ?? ''),
        loHace,
        t,
      );
    }

    const candidatos = [...oferta.values()].filter(
      (c) => c.servicioId !== servicioId && loHace.has(c.servicioId),
    );
    if (candidatos.length === 0) {
      return ninguno(
        base.profesionalId
          ? 'el profesional no hace otros servicios aquí'
          : 'no hay otros servicios en esta sede',
        'No hay un extra que encaje. Sigue con la reserva.',
      );
    }

    const ordenados = ordenarExtras(
      candidatos,
      await this.senalesDelExtra(t, sedeId, principal, candidatos),
    );
    if (ordenados.length === 0) {
      return ninguno(
        'ninguno encaja: precio, duración o categoría',
        'No hay un extra que encaje con sentido. Sigue con la reserva.',
      );
    }
    /* El mejor que cabe justo después (se prueban los tres primeros). */
    for (const elegido of ordenados.slice(0, 3)) {
      if (!(await this.cabeDespues(base, elegido.candidato.servicioId, t))) {
        continue;
      }
      return this.ofrecerExtra(base, elegido, t, {
        etiqueta: etiquetaExtra(elegido.motivo, t.idioma),
        nota: 'Pregúntale UNA vez si lo añade (di su nombre y su precio tal cual). Si dice que sí, usa preparar_reserva con extra_servicio_id.',
        resumen: `extra: ${elegido.candidato.nombre} (${elegido.motivo}) · ${ids}`,
      });
    }
    return ninguno(
      'sin hueco después',
      `Ningún extra cabe justo después con ${base.profesional ?? 'ese profesional'}. Sigue con la reserva sin extra.`,
    );
  }

  /** Lo que la persona pidió añadir: si cabe justo después, como un extra. */
  private async extraPedido(
    base: BaseDelExtra & { nombreSede: string; ids: string },
    encontrados: CandidatoExtra[],
    pedido: string,
    loHace: Set<number>,
    t: TurnoHerramientas,
  ): Promise<ResultadoHerramienta> {
    const sinTarjeta = (resumen: string, nota: string) => ({
      datos: {
        extra: null,
        pedido,
        nota,
        ...(base.descartado.length ? { descartado: base.descartado } : {}),
      },
      tarjetas: [],
      resumen: `extra pedido ${resumen} · ${base.ids}`,
    });
    if (encontrados.length === 0) {
      return sinTarjeta(
        `«${recortar(pedido, 40)}»: no está en esta sede`,
        `No encuentro «${pedido}» en la carta de ${base.nombreSede}. Mira su carta con ver_sede antes de decir que no lo hay; si de verdad no está, díselo.`,
      );
    }
    if (encontrados.length > 1) {
      const lista = encontrados.map((c) => c.nombre).join(', ');
      return sinTarjeta(
        `«${recortar(pedido, 40)}»: varios (${recortar(lista, 80)})`,
        `«${pedido}» puede ser: ${lista}. Pregúntale cuál y vuelve a llamar con ese nombre en pedido.`,
      );
    }
    const servicio = encontrados[0];
    if (servicio.servicioId === base.servicioId) {
      return sinTarjeta(
        `${servicio.nombre}: es el servicio principal`,
        `${servicio.nombre} es el servicio que ya va a reservar. Pregúntale qué quiere añadir.`,
      );
    }
    if (servicio.servicioId === base.extraServicioId) {
      return sinTarjeta(
        `${servicio.nombre}: ya va en esa hora`,
        `${servicio.nombre} ya va justo después en esa hora. Sigue con la reserva.`,
      );
    }
    const aparte = `Se reserva aparte: díselo así (sí existe, no digas que no está disponible) y ofrécele huecos con buscar_huecos (sede_id ${base.sedeId}, servicio_id ${servicio.servicioId}).`;
    /* Solo cabe un extra por reserva: el segundo va en otra cita. */
    if (base.yaLlevaExtra) {
      return sinTarjeta(
        `${servicio.nombre}: aparte (ya lleva un extra)`,
        `Esa hora ya lleva un extra y solo cabe uno por reserva, así que ${servicio.nombre} no puede ir justo después. ${aparte}`,
      );
    }
    if (!loHace.has(servicio.servicioId)) {
      return sinTarjeta(
        `${servicio.nombre}: aparte (${base.profesional ?? 'el profesional'} no lo hace)`,
        `${base.profesional ?? 'Ese profesional'} no hace ${servicio.nombre} en ${base.nombreSede}, así que no puede ir justo después con la misma persona. ${aparte}`,
      );
    }
    if (!base.dia || !base.hora) {
      return sinTarjeta(
        `${servicio.nombre}: falta la hora`,
        `Para añadirlo justo después hace falta la hora: busca huecos con buscar_huecos (sede_id ${base.sedeId}, servicio_id ${base.servicioId}, extra_servicio_id ${servicio.servicioId}) y salen los dos seguidos.`,
      );
    }
    if (!(await this.cabeDespues(base, servicio.servicioId, t))) {
      return sinTarjeta(
        `${servicio.nombre}: aparte (sin hueco después)`,
        `${servicio.nombre} no cabe justo después con ${base.profesional ?? 'ese profesional'} (${base.dia} a las ${base.hora}). ${aparte}`,
      );
    }
    return this.ofrecerExtra(
      base,
      {
        candidato: servicio,
        motivo: 'similar',
        puntos: 0,
        detalle: 'Lo ha pedido la persona.',
        leEncanto: false,
      },
      t,
      {
        etiqueta: t.idioma === 'en' ? 'You asked for it' : 'Lo has pedido',
        nota: 'Cabe justo después con el mismo profesional. Pregúntale si lo añade (di su precio). Si dice que sí, usa preparar_reserva con el hueco y extra_servicio_id.',
        resumen: `extra pedido ${servicio.nombre}: cabe después · ${base.ids}`,
      },
    );
  }

  /**
   * De qué hueco o propuesta sale el extra: el hueco que pasa el modelo, el
   * que tocó la persona en este turno o la propuesta pendiente. Si no hay
   * ninguno, sede_id y servicio_id (y profesional_id) del modelo.
   */
  private baseDelExtra(
    args: Record<string, unknown>,
    t: TurnoHerramientas,
  ): BaseDelExtra | { error: string; resumen: string } {
    const pedido = {
      sedeId: num(args.sede_id),
      servicioId: num(args.servicio_id),
      profesionalId: num(args.profesional_id),
      fecha: null,
      hora: null,
    };
    const ref = str(args.hueco, 8) ?? t.huecoElegido ?? null;
    const hueco = ref ? t.ctx.huecos.find((h) => h.ref === ref) : undefined;
    if (str(args.hueco, 8) && !hueco) {
      return {
        error: 'Ese hueco ya no está en la lista. Vuelve a buscar huecos.',
        resumen: `extra: hueco ${ref} no vale`,
      };
    }
    const p = t.ctx.propuesta;
    const origen: OrigenReserva | null = hueco
      ? {
          de: 'hueco',
          sedeId: hueco.sedeId,
          sede: hueco.sede,
          profesionalId: hueco.profesionalId,
          profesional: hueco.profesional,
          dia: hueco.dia,
          hora: hueco.hora,
          tramos: hueco.tramos,
        }
      : p?.tipo === 'RESERVA' &&
          p.sedeId &&
          p.dia &&
          p.hora &&
          p.tramos?.length &&
          new Date(p.expiraEn).getTime() > Date.now()
        ? {
            de: 'propuesta',
            sedeId: p.sedeId,
            sede: p.sede ?? '',
            profesionalId: p.tramos[0].profesionalId,
            profesional: p.tramos[0].profesional,
            dia: p.dia,
            hora: p.hora,
            tramos: p.tramos,
          }
        : null;
    if (origen) {
      const principal = origen.tramos[0];
      /* El hueco de la propuesta, si sigue en la lista: para preparar_reserva. */
      const suHueco =
        hueco ??
        t.ctx.huecos.find(
          (h) =>
            h.sedeId === origen.sedeId &&
            h.dia === origen.dia &&
            h.hora === origen.hora &&
            h.profesionalId === origen.profesionalId,
        );
      return {
        sedeId: origen.sedeId,
        sede: origen.sede || null,
        servicioId: principal.servicioId,
        profesionalId: origen.profesionalId,
        profesional: origen.profesional,
        dia: origen.dia,
        hora: origen.hora,
        duracion: principal.duracion,
        hueco: suHueco?.ref ?? null,
        yaLlevaExtra: origen.tramos.length > 1,
        extraServicioId:
          origen.tramos.length > 1 ? origen.tramos[1].servicioId : null,
        descartado: descartadoFrente(origen, pedido),
      };
    }
    if (!pedido.sedeId || !pedido.servicioId) {
      return {
        error: 'Falta el hueco elegido (h1, h2…) o, si no hay, sede_id y servicio_id.',
        resumen: 'extra: faltan datos',
      };
    }
    return {
      sedeId: pedido.sedeId,
      sede: null,
      servicioId: pedido.servicioId,
      profesionalId: pedido.profesionalId,
      profesional: null,
      dia: null,
      hora: null,
      duracion: null,
      hueco: null,
      yaLlevaExtra: false,
      extraServicioId: null,
      descartado: [],
    };
  }

  /** ¿Cabe el extra justo después, con el mismo profesional? (Sin hora, sí.) */
  private async cabeDespues(
    b: BaseDelExtra,
    extraId: number,
    t: TurnoHerramientas,
  ): Promise<boolean> {
    if (!b.dia || !b.hora) return true;
    const r = await this.agenda.buscarHuecos({
      sedeId: b.sedeId,
      servicioId: b.servicioId,
      extraServicioId: extraId,
      profesionalId: b.profesionalId,
      fecha: b.dia,
      soloEseDia: true,
      soloInicioMin: minutosDeHHmm(b.hora),
      duracion: b.duracion,
      idioma: t.idioma,
    });
    return r.ok && r.huecos.length > 0;
  }

  /** Historial del usuario y lo que se reserva junto en la sede. */
  private async senalesDelExtra(
    t: TurnoHerramientas,
    sedeId: number,
    principal: CandidatoExtra,
    candidatos: CandidatoExtra[],
  ): Promise<SenalesExtra> {
    const servicioId = principal.servicioId;
    const ids = candidatos.map((c) => c.servicioId);
    const hace180 = new Date(Date.now() - 180 * 86_400_000);
    const [delUsuario, deLaSede] = await Promise.all([
      this.prisma.appointment.findMany({
        where: {
          userId: t.sesion.userId,
          serviceId: { in: ids },
          estado: { notIn: ESTADOS_ANULADOS },
          horaInicio: { lt: new Date() },
        },
        orderBy: { horaInicio: 'desc' },
        take: 100,
        select: { serviceId: true, horaInicio: true },
      }),
      this.prisma.appointment.findMany({
        where: {
          sedeId,
          serviceId: { in: [servicioId, ...ids] },
          estado: { notIn: ESTADOS_ANULADOS },
          horaInicio: { gte: hace180 },
        },
        take: 3000,
        select: { userId: true, serviceId: true, horaInicio: true },
      }),
    ]);

    const hoy = diaEnZona(new Date(), t.zona);
    const historial = new Map<number, { veces: number; ultimoDia: string }>();
    for (const c of delUsuario) {
      const ya = historial.get(c.serviceId);
      const dia = diaEnZona(c.horaInicio, t.zona);
      if (ya) ya.veces += 1;
      else {
        historial.set(c.serviceId, {
          veces: 1,
          ultimoDia: fechaRelativa(dia, hoy, t.idioma),
        });
      }
    }
    const grupos = new Map<string, Set<number>>();
    for (const c of deLaSede) {
      const clave = `${c.userId}|${c.horaInicio.toISOString().slice(0, 10)}`;
      if (!grupos.has(clave)) grupos.set(clave, new Set());
      grupos.get(clave)!.add(c.serviceId);
    }
    const combinados = new Map<number, number>();
    for (const servicios of grupos.values()) {
      if (!servicios.has(servicioId)) continue;
      for (const s of servicios) {
        if (s !== servicioId) combinados.set(s, (combinados.get(s) ?? 0) + 1);
      }
    }
    return {
      principal: {
        servicioId,
        categoriaId: principal.categoriaId,
        importe: principal.importe,
        duracion: principal.duracion,
      },
      historial,
      encantaron: new Set(t.ctx.perfil?.serviciosQueLeEncantaron ?? []),
      combinados,
    };
  }

  /** La tarjeta del extra y lo que lee el modelo. */
  private ofrecerExtra(
    base: BaseDelExtra,
    elegido: ExtraElegido,
    t: TurnoHerramientas,
    textos: { etiqueta: string; nota: string; resumen: string },
  ): ResultadoHerramienta {
    const c = elegido.candidato;
    const precio = formatearPrecio(c.importe, c.moneda, t.idioma);
    return {
      datos: {
        extra: {
          servicio_id: c.servicioId,
          nombre: c.nombre,
          precio,
          duracion: duracionLegible(c.duracion),
          motivo: elegido.motivo,
          por_que: elegido.detalle,
          le_encanto: elegido.leEncanto,
        },
        ...(base.hueco ? { hueco: base.hueco } : {}),
        ...(base.descartado.length ? { descartado: base.descartado } : {}),
        nota:
          base.hueco || !base.dia
            ? textos.nota
            : `${textos.nota} Esa hora ya no está en la lista de huecos: si dice que sí, búscala de nuevo con buscar_huecos y extra_servicio_id ${c.servicioId}.`,
      },
      tarjetas: [
        {
          tipo: 'extra',
          servicioId: c.servicioId,
          servicio: c.nombre,
          precio: `+${precio}`,
          duracion: duracionLegible(c.duracion),
          motivo: elegido.motivo,
          etiqueta: textos.etiqueta,
        },
      ],
      resumen: textos.resumen,
    };
  }

  private async servicioSuelto(id: number, idioma: Idioma, moneda: string): Promise<CandidatoExtra | null> {
    const s = await this.prisma.service.findUnique({
      where: { id },
      select: { id: true, categoryId: true, translations: { select: { language: true, name: true } }, prices: { select: { amount: true, duration: true, currency: true } } },
    });
    if (!s) return null;
    const { base } = tarifaBase(s.prices, moneda);
    if (!base) return null;
    return { servicioId: s.id, nombre: traducir(s.translations, idioma).nombre, categoriaId: s.categoryId, importe: base.importe, duracion: base.duracion, moneda: base.moneda };
  }

  /* ── Reservar ─────────────────────────────────────────────── */

  private async prepararReserva(args: Record<string, unknown>, t: TurnoHerramientas): Promise<ResultadoHerramienta> {
    const ref = str(args.hueco, 8);
    const hueco = t.ctx.huecos.find((h) => h.ref === ref);
    if (!hueco) return error('Ese hueco ya no está en la lista. Vuelve a buscar huecos.');

    const principal = hueco.tramos[0];
    const extraPedido = num(args.extra_servicio_id);
    const yaTraeExtra = hueco.tramos.length > 1;
    const extraId = extraPedido && extraPedido !== principal.servicioId && !yaTraeExtra ? extraPedido : yaTraeExtra ? hueco.tramos[1].servicioId : null;

    /* Se vuelve a mirar la agenda: entre que se enseñó el hueco y ahora
       otro cliente pudo quedárselo. */
    const r = await this.agenda.buscarHuecos({
      sedeId: hueco.sedeId,
      servicioId: principal.servicioId,
      extraServicioId: extraId,
      profesionalId: hueco.profesionalId,
      fecha: hueco.dia,
      soloEseDia: true,
      soloInicioMin: minutosDeHHmm(hueco.hora),
      duracion: principal.duracion,
      idioma: t.idioma,
    });
    if (!r.ok) return error(r.motivo);
    const valido = r.huecos[0];
    if (!valido) {
      return error(
        extraId
          ? `El extra no cabe justo después con ${hueco.profesional} a las ${hueco.hora}. Ofrécele otra hora (buscar_huecos con extra_servicio_id) o reservar sin el extra.`
          : `El hueco de las ${hueco.hora} con ${hueco.profesional} se acaba de ocupar. Busca huecos de nuevo.`,
      );
    }

    const tramos: TramoGuardado[] = valido.tramos.map((tr, i) => {
      const s = i === 0 ? r.servicio : r.extra!;
      return {
        servicioId: tr.servicioId,
        servicio: s.nombre,
        profesionalId: valido.profesionalId,
        profesional: valido.profesional,
        inicio: tr.inicio.toISOString(),
        fin: tr.fin.toISOString(),
        duracion: tr.duracion,
        importe: s.tarifa.importe,
        moneda: s.tarifa.moneda,
      };
    });
    const total = tramos.reduce((s, x) => s + x.importe, 0);
    const moneda = tramos[0].moneda;

    const propuesta: PropuestaGuardada = {
      ref: siguienteRef(t.ctx, 'p'),
      tipo: 'RESERVA',
      turno: t.turno,
      expiraEn: new Date(Date.now() + VIGENCIA_PROPUESTA_MIN * 60_000).toISOString(),
      sedeId: r.sede.id,
      sede: r.sede.nombre,
      direccion: r.sede.direccion,
      dia: hueco.dia,
      hora: hueco.hora,
      tramos,
      total,
      moneda,
      notas: str(args.notas, 300),
    };
    t.ctx.propuesta = propuesta;

    const hoy = diaEnZona(new Date(), r.zona);
    const pago = t.idioma === 'en' ? 'Pay at the venue' : 'Pagas en el local';

    return {
      datos: {
        propuesta: propuesta.ref,
        sede: r.sede.nombre,
        direccion: r.sede.direccion,
        cuando: `${fechaRelativa(hueco.dia, hoy, t.idioma)} ${t.idioma === 'en' ? 'at' : 'a las'} ${hueco.hora}`,
        lineas: tramos.map((x) => ({ servicio: x.servicio, profesional: x.profesional, precio: formatearPrecio(x.importe, x.moneda, t.idioma) })),
        total: formatearPrecio(total, moneda, t.idioma),
        pago: t.idioma === 'en' ? 'at the venue' : 'en el local',
        nota: 'Enseñado en una tarjeta con el botón Confirmar. Pregunta si lo confirma y espera su respuesta: NO llames a confirmar en esta misma respuesta.',
      },
      tarjetas: [
        {
          tipo: 'resumen',
          propuesta: propuesta.ref,
          sede: r.sede.nombre,
          direccion: r.sede.direccion,
          fecha: fechaLarga(hueco.dia, t.idioma),
          lineas: tramos.map((x) => ({
            servicio: x.servicio,
            profesional: x.profesional,
            hora: this.horaDeTramo(x, propuesta),
            precio: formatearPrecio(x.importe, x.moneda, t.idioma),
          })),
          total: formatearPrecio(total, moneda, t.idioma),
          pago,
          prueba: t.modoPrueba,
        },
      ],
      resumen: `propuesta ${propuesta.ref}: ${tramos.map((x) => x.servicio).join(' + ')} ${hueco.dia} ${hueco.hora} (${formatearPrecio(total, moneda)})`,
    };
  }

  private async confirmar(args: Record<string, unknown>, t: TurnoHerramientas): Promise<ResultadoHerramienta> {
    const ref = str(args.propuesta, 8);
    const p = t.ctx.propuesta;
    if (!p || p.ref !== ref) {
      /* Ya se ejecutó en un mensaje anterior: no se repite. */
      const hecha = t.ctx.ultimaEjecutada;
      if (ref && hecha?.ref === ref) {
        return {
          datos: {
            ya_hecha: true,
            tipo: hecha.tipo === 'RESERVA' ? 'reserva' : 'cancelacion',
            prueba: hecha.tarjeta.prueba,
            nota: hecha.tarjeta.prueba
              ? 'Ya se hizo en un mensaje anterior, en MODO PRUEBA: no se creó ni se canceló ninguna cita de verdad. No se ha repetido. Díselo en una frase y di que fue una prueba.'
              : 'Ya se hizo en un mensaje anterior y no se ha repetido. Díselo en una frase.',
          },
          tarjetas: [hecha.tarjeta],
          resumen: `confirmar ${ref}: ya estaba hecha, no se repite`,
        };
      }
      return error('No hay ninguna propuesta pendiente con esa referencia.');
    }
    if (new Date(p.expiraEn).getTime() < Date.now()) {
      t.ctx.propuesta = null;
      return error('La propuesta caducó. Vuelve a comprobar el hueco antes de confirmar.');
    }
    if (p.turno >= t.turno && t.confirmadaConBoton !== p.ref) {
      return error('Antes de confirmar, enséñale la propuesta y espera a que diga que sí en su siguiente mensaje.', `confirmar ${p.ref}: bloqueado (mismo turno)`);
    }
    if (t.enRevision && t.confirmadaConBoton !== p.ref) {
      return error(
        'Ahora no se puede confirmar: pregúntale si confirma la propuesta y espera su respuesta en un mensaje nuevo.',
        `confirmar ${p.ref}: bloqueado (revisión)`,
      );
    }
    /* Solo reserva o cancela el «sí» de la persona: el botón Confirmar o
       un «sí» claro escrito a esta propuesta. Un «ok, gracias» o un «Sí,
       pero a las 11» no lo son, aunque el modelo lo lea como un sí. La
       propuesta sigue: un «Sí» después o el botón aún la confirman. Un
       «sí» escrito solo vale justo después de su tarjeta: si salió antes,
       el modelo la vuelve a preparar para que la vea. */
    if (t.confirmadaConBoton !== p.ref && t.siClaroPara !== p.ref) {
      return error(
        'No lo confirmes todavía: la persona no ha dicho un sí claro a esta propuesta. Pregúntale si la confirma, o que pulse Confirmar. Si su tarjeta no salió en tu última respuesta, vuelve a prepararla para que la vea.',
        `confirmar ${p.ref}: bloqueado (sin un «sí» claro)`,
      );
    }

    /* La propuesta se gasta y se guarda ANTES de ejecutarla: aunque el
       turno se corte después, la misma referencia no vuelve a reservar
       ni a cancelar. Si no se puede guardar, no se ejecuta. */
    t.ctx.propuesta = null;
    /* Solo sale de la lista la cita que se cancela: las demás (la otra de
       una reserva con extra, por ejemplo) se pueden cancelar después. */
    if (p.tipo === 'CANCELACION')
      t.ctx.citas = t.ctx.citas.filter((c) => c.id !== p.citaId);
    else t.ctx.huecos = [];
    await t.guardarContexto();

    if (p.tipo === 'CANCELACION') {
      const r = await this.reservas.cancelar({ citaId: p.citaId!, sesion: t.sesion, modoPrueba: t.modoPrueba });
      if (!r.ok) return error(r.motivo ?? 'No se pudo cancelar.', `cancelar ${p.citaId}: ${r.motivo}`);
      const cancelada: TarjetaCancelada = {
        tipo: 'cancelada',
        cita: {
          servicio: p.cita!.servicio,
          sede: p.cita!.sede,
          fecha: p.cita!.fecha,
          hora: p.cita!.hora,
        },
        prueba: t.modoPrueba,
      };
      await this.recordarEjecutada(t, p, cancelada);
      /* La otra cita de la misma reserva sigue: el turno lo dice al final
         del texto y ofrece cancelarla (con su propio «sí»). */
      const sigue = await this.otraCitaDeLaReserva(p.citaId!, t);
      const nota = [
        t.modoPrueba
          ? 'MODO PRUEBA: no se ha cancelado nada de verdad. Dilo.'
          : null,
        sigue
          ? `La cita de ${sigue.servicio} que se reservó con esta sigue activa: NO se ha cancelado. El sistema lo dice al final de tu respuesta y ofrece cancelarla. Tú confirma solo esta cancelación, en una frase, y no preguntes nada más.`
          : null,
      ]
        .filter(Boolean)
        .join(' ');
      return {
        datos: {
          ok: true,
          cancelada: p.cita,
          prueba: t.modoPrueba,
          ...(sigue
            ? { sigue_reservada: this.citaParaElModelo(sigue, t) }
            : {}),
          ...(nota ? { nota } : {}),
        },
        tarjetas: [cancelada],
        resumen: `${
          t.modoPrueba
            ? `cancelación simulada de la cita ${p.citaId} (prueba)`
            : `cita ${p.citaId} cancelada`
        }${sigue ? ` · sigue la de ${sigue.servicio} (${sigue.dia} ${sigue.hora})` : ''}`,
        sigueReservada: sigue,
      };
    }

    const r = await this.reservas.reservar({
      propuesta: p,
      sesion: t.sesion,
      conversacionId: t.conversacionId,
      modoPrueba: t.modoPrueba,
      notas: p.notas,
    });

    if (r.creadas.length === 0) {
      const motivo = r.fallidas[0]?.motivo ?? 'No se pudo reservar.';
      return error(`No se pudo reservar: ${motivo}. Busca huecos de nuevo y ofrécele otra hora.`, `reserva fallida: ${motivo}`);
    }

    const hoy = diaEnZona(new Date(), t.zona);
    const total = r.creadas.reduce((s, c) => s + c.tramo.importe, 0);
    const moneda = r.creadas[0].tramo.moneda;
    const recordatorio = r.recordatorio
      ? t.idioma === 'en'
        ? 'We will remind you before your appointment.'
        : 'Te avisaremos antes de la cita.'
      : null;
    const avisos = r.fallidas.map((f) =>
      t.idioma === 'en' ? `${f.tramo.servicio} could not be added: ${f.motivo}` : `No se pudo añadir ${f.tramo.servicio}: ${f.motivo}`,
    );
    const pago = t.idioma === 'en' ? 'Pay at the venue' : 'Pagas en el local';
    const realesCreadas = r.creadas.filter((c) => c.id != null).length;
    const confirmada: TarjetaConfirmada = {
      tipo: 'confirmada',
      citas: r.creadas.map((c) => ({
        id: c.id,
        servicio: c.tramo.servicio,
        profesional: c.tramo.profesional,
        hora: this.horaDeTramo(c.tramo, p),
      })),
      sede: p.sede ?? '',
      direccion: p.direccion ?? null,
      fecha: p.dia ? fechaLarga(p.dia, t.idioma) : '',
      total: formatearPrecio(total, moneda, t.idioma),
      pago,
      recordatorio,
      prueba: t.modoPrueba,
      avisos,
    };
    await this.recordarEjecutada(t, p, confirmada);

    return {
      datos: {
        ok: true,
        prueba: t.modoPrueba,
        citas: r.creadas.map((c) => ({ servicio: c.tramo.servicio, profesional: c.tramo.profesional })),
        cuando: `${p.dia ? fechaRelativa(p.dia, hoy, t.idioma) : ''} ${t.idioma === 'en' ? 'at' : 'a las'} ${p.hora}`,
        sede: p.sede,
        total: formatearPrecio(total, moneda, t.idioma),
        pago: t.idioma === 'en' ? 'at the venue' : 'en el local',
        recordatorio: !!r.recordatorio,
        no_se_pudo_anadir: r.fallidas.map((f) => ({ servicio: f.tramo.servicio, motivo: f.motivo })),
        nota: t.modoPrueba
          ? 'MODO PRUEBA: no se ha creado ninguna cita de verdad. Dilo al confirmar.'
          : 'Reserva hecha. Confírmaselo en una frase con el total y la hora; menciona el recordatorio.',
      },
      tarjetas: [confirmada],
      resumen: `${t.modoPrueba ? 'reserva simulada (prueba)' : `reserva ${r.creadas.map((c) => c.id ?? '—').join(', ')}`}${avisos.length ? ` · ${avisos.join(' · ')}` : ''}`,
      citasCreadas: realesCreadas,
    };
  }

  /**
   * Recuerda lo que se acaba de ejecutar: si llega otra vez su Confirmar,
   * se contesta que ya está hecho. Se guarda ya (best-effort): así vale
   * aunque el cierre del turno falle.
   */
  private async recordarEjecutada(
    t: TurnoHerramientas,
    p: PropuestaGuardada,
    tarjeta: TarjetaConfirmada | TarjetaCancelada,
  ): Promise<void> {
    t.ctx.ultimaEjecutada = {
      ref: p.ref,
      tipo: p.tipo,
      turno: t.turno,
      tarjeta,
    };
    await t
      .guardarContexto()
      .catch((e: unknown) =>
        this.logger.warn(
          `No se pudo guardar ya la propuesta ejecutada ${p.ref}: ${e instanceof Error ? e.message : String(e)}`,
        ),
      );
  }

  /** Hora de pared de un tramo a partir de la hora del primero. */
  private horaDeTramo(tramo: TramoGuardado, p: PropuestaGuardada): string {
    const primero = p.tramos?.[0];
    if (!primero || !p.hora) return '';
    const diff = Math.round((new Date(tramo.inicio).getTime() - new Date(primero.inicio).getTime()) / 60_000);
    return hhmm(minutosDeHHmm(p.hora) + diff);
  }

  /* ── Citas y cancelación ─────────────────────────────────── */

  private async misCitas(t: TurnoHerramientas): Promise<ResultadoHerramienta> {
    const citas = await this.perfil.proximasCitas(t.sesion.userId, t.idioma, t.zona);
    t.ctx.citas = citas.map((c, i) => ({
      ref: `c${i + 1}`,
      id: c.id,
      resumen: `${c.servicio} en ${c.sede}, ${c.fecha} a las ${c.hora} con ${c.profesional}`,
    }));
    if (citas.length === 0) {
      return { datos: { citas: [], nota: 'No tiene citas próximas. Ofrécele buscar una.' }, tarjetas: [], resumen: 'mis citas: ninguna' };
    }
    return {
      datos: {
        citas: citas.map((c, i) => ({
          ref: `c${i + 1}`,
          servicio: c.servicio,
          sede: c.sede,
          fecha: c.fecha,
          hora: c.hora,
          profesional: c.profesional,
          estado: estadoDeCita(c.estado, t.idioma),
        })),
      },
      tarjetas: [
        {
          tipo: 'citas',
          citas: citas.map((c, i) => ({
            ref: `c${i + 1}`,
            id: c.id,
            servicio: c.servicio,
            sede: c.sede,
            fecha: c.fecha,
            hora: c.hora,
            profesional: c.profesional,
            estado: estadoDeCita(c.estado, t.idioma),
          })),
        },
      ],
      resumen: `mis citas: ${citas.length}`,
    };
  }

  private async prepararCancelacion(args: Record<string, unknown>, t: TurnoHerramientas): Promise<ResultadoHerramienta> {
    const ref = str(args.cita, 8);
    const guardada = t.ctx.citas.find((c) => c.ref === ref);
    if (!guardada) return error('Esa cita no está en la lista. Usa primero mis_citas.');
    const actuales = await this.perfil.proximasCitas(t.sesion.userId, t.idioma, t.zona);
    const cita = actuales.find((c) => c.id === guardada.id);
    if (!cita) return error('Esa cita ya no está activa (puede que ya se haya cancelado o pasado).');

    const propuesta: PropuestaGuardada = {
      ref: siguienteRef(t.ctx, 'p'),
      tipo: 'CANCELACION',
      turno: t.turno,
      expiraEn: new Date(Date.now() + VIGENCIA_PROPUESTA_MIN * 60_000).toISOString(),
      citaId: cita.id,
      cita: { servicio: cita.servicio, sede: cita.sede, fecha: cita.fecha, hora: cita.hora, profesional: cita.profesional },
    };
    t.ctx.propuesta = propuesta;
    /* El servicio y su extra son dos citas: cancelar una no cancela la otra. */
    const junto = await this.otraCitaDeLaReserva(cita.id, t, actuales);
    return {
      datos: {
        propuesta: propuesta.ref,
        cita: propuesta.cita,
        ...(junto
          ? { reservada_junto_con: this.citaParaElModelo(junto, t) }
          : {}),
        nota: [
          'Pregúntale si confirma la cancelación y espera su respuesta: NO llames a confirmar en esta misma respuesta.',
          junto
            ? `Esta cita se reservó junto con la de ${junto.servicio} (en reservada_junto_con), que sigue activa y NO se cancela con esta. Díselo al preguntarle, y ofrécele cancelar también esa después, con su propia confirmación.`
            : null,
        ]
          .filter(Boolean)
          .join(' '),
      },
      tarjetas: [{ tipo: 'cancelacion', propuesta: propuesta.ref, cita: propuesta.cita!, prueba: t.modoPrueba }],
      resumen: `propuesta ${propuesta.ref}: cancelar cita ${cita.id}${junto ? ` (reservada con la de ${junto.servicio}, que sigue)` : ''}`,
    };
  }

  /**
   * La otra cita de una reserva con extra (el servicio y su extra son dos
   * citas), si sigue activa. Si no se puede mirar, ninguna: es un aviso,
   * no frena la cancelación.
   */
  private async otraCitaDeLaReserva(
    citaId: number,
    t: TurnoHerramientas,
    actuales?: Awaited<ReturnType<PerfilClienteService['proximasCitas']>>,
  ): Promise<CitaQueSigue | null> {
    try {
      const [otraId] = await this.reservas.reservadasJunto(
        citaId,
        t.sesion.userId,
      );
      if (!otraId) return null;
      const lista =
        actuales ??
        (await this.perfil.proximasCitas(t.sesion.userId, t.idioma, t.zona));
      const otra = lista.find((c) => c.id === otraId);
      if (!otra) return null;
      return {
        ref: t.ctx.citas.find((c) => c.id === otraId)?.ref ?? null,
        servicio: otra.servicio,
        dia: otra.dia,
        hora: otra.hora,
      };
    } catch (e) {
      this.logger.warn(
        `No se pudo mirar la otra cita de la reserva de ${citaId}: ${e instanceof Error ? e.message : String(e)}`,
      );
      return null;
    }
  }

  /** La otra cita, como la lee el modelo. */
  private citaParaElModelo(c: CitaQueSigue, t: TurnoHerramientas) {
    return {
      ref: c.ref,
      servicio: c.servicio,
      fecha: fechaRelativa(c.dia, diaEnZona(new Date(), t.zona), t.idioma),
      hora: c.hora,
    };
  }

  /* ── Abrir en la app ─────────────────────────────────────── */

  private async abrirEnApp(
    args: Record<string, unknown>,
    t: TurnoHerramientas,
  ): Promise<ResultadoHerramienta> {
    const pantalla = str(args.pantalla, 20) as PantallaApp | null;
    if (!pantalla || !PANTALLAS.includes(pantalla)) return error('Pantalla desconocida.');
    const textoBoton = str(args.texto_boton, 40);
    if (pantalla === 'reserva') return this.abrirReserva(args, t, textoBoton);

    const params: Record<string, string | number> = {};
    if (pantalla === 'sede') {
      const sedeId = num(args.sede_id);
      if (!sedeId) return error('Para abrir el negocio hace falta sede_id.');
      if (!(await this.sedeReservable(sedeId)))
        return error('Esa sede no existe o no acepta reservas ahora mismo.');
      params.sedeId = sedeId;
    }
    return this.boton({ pantalla, params, textoBoton, idioma: t.idioma });
  }

  /**
   * La pantalla de reserva de la app. Si el chat ya tiene el hueco elegido
   * o la propuesta, van SUS datos (ya comprobados con la agenda), aunque el
   * modelo mande otro servicio: lo que no se usa vuelve en `descartado`. Si
   * no, se comprueban los del modelo: la sede existe, ofrece el servicio,
   * el profesional lo hace allí (si no, se quita) y la fecha y la hora son
   * válidas y no han pasado. Si algo no cuadra, no hay botón.
   */
  private async abrirReserva(
    args: Record<string, unknown>,
    t: TurnoHerramientas,
    textoBoton: string | null,
  ): Promise<ResultadoHerramienta> {
    const sedeId = num(args.sede_id);
    const servicioId = num(args.servicio_id);
    const fecha = str(args.fecha, 10);
    const hora = str(args.hora, 5);

    const eleccion = this.origenDeReserva(args, t, {
      sedeId,
      servicioId,
      profesionalId: num(args.profesional_id),
      fecha,
      hora: horaNormal(hora),
    });
    if (eleccion && 'error' in eleccion) {
      return error(eleccion.error, eleccion.resumen);
    }
    if (eleccion) {
      const { origen } = eleccion;
      const principal = origen.tramos[0];
      return this.boton({
        pantalla: 'reserva',
        params: {
          sedeId: origen.sedeId,
          servicioId: principal.servicioId,
          profesionalId: origen.profesionalId,
          fecha: origen.dia,
          hora: origen.hora,
        },
        textoBoton,
        idioma: t.idioma,
        falta: {
          extra: origen.tramos.length > 1,
          tarifa: await this.tarifaDistintaEnLaApp(principal),
        },
        descartado: await this.explicarDescartado(
          eleccion.descartado,
          num(args.profesional_id),
          origen,
        ),
      });
    }

    if (!sedeId || !servicioId)
      return error('Para abrir la reserva hacen falta sede_id y servicio_id.');
    if (!(await this.sedeReservable(sedeId)))
      return error('Esa sede no existe o no acepta reservas ahora mismo.');
    const relaciones = await this.prisma.serviceSedeProfesional.findMany({
      where: {
        ...RELACION_RESERVABLE,
        sedeId,
        serviceId: servicioId,
        service: { is: { interno: false } },
      },
      select: { profesionalId: true },
    });
    if (relaciones.length === 0) {
      return error(
        'Ese servicio no se ofrece en esa sede. Compruébalo con ver_sede antes de poner el botón.',
      );
    }

    const params: Record<string, string | number> = { sedeId, servicioId };
    const descartado: string[] = [];
    let vistosAqui: { profesionales?: ProfesionalesVistos } = {};
    const profesionalId = num(args.profesional_id);
    if (profesionalId) {
      if (relaciones.some((r) => r.profesionalId === profesionalId))
        params.profesionalId = profesionalId;
      else {
        /* Por qué, quién lo hace allí y a quién de ellos nombró. */
        const quienes = await this.quienLoHace(sedeId, [servicioId]);
        const noVa = await this.profesionalQueNoVa(profesionalId, {
          sedeId,
          sede: quienes.sede ?? undefined,
          servicioId,
        });
        const pista = this.pistaDeQuienLoHace(quienes, t, false);
        descartado.push(
          `profesional_id ${profesionalId}: ${noVa.texto ?? 'no hace ese servicio en esa sede.'}${pista ? ` ${pista}` : ''}`,
        );
        const fuera = noVa.nombre ? [noVa.nombre] : [];
        vistosAqui = vistos(quienes.lista, fuera, { noLoHacen: fuera });
      }
    }
    if (fecha) {
      if (!esDiaValido(fecha))
        return error('La fecha tiene que ser YYYY-MM-DD y existir.');
      const zona = await this.agenda.zonaDeSede(sedeId);
      if (fecha < diaEnZona(new Date(), zona))
        return error('Esa fecha ya ha pasado.');
      params.fecha = fecha;
      if (hora) {
        const minutos = /^\d{1,2}:\d{2}$/.test(hora)
          ? minutosDeHHmm(hora)
          : NaN;
        if (Number.isNaN(minutos) || minutos >= 24 * 60)
          return error('La hora tiene que ser HH:mm.');
        if (horaLocalAInstante(fecha, minutos, zona).getTime() <= Date.now())
          return error('Esa hora ya ha pasado.');
        params.hora = hhmm(minutos);
      }
    } else if (hora) {
      descartado.push('hora: sin fecha no se puede usar');
    }
    return {
      ...this.boton({
        pantalla: 'reserva',
        params,
        textoBoton,
        idioma: t.idioma,
        descartado,
      }),
      ...vistosAqui,
    };
  }

  /**
   * El hueco o la propuesta del chat de los que sale la reserva. En este
   * orden: el hueco que tocó el usuario en este turno, el que pasa el
   * modelo en `hueco`, el de la fecha y la hora que dice (en su sede) y la
   * propuesta pendiente (si encaja con la sede, la fecha y la hora que
   * diga; con otro servicio, solo si dice su fecha y su hora). Lo que el
   * modelo mande distinto (otro servicio, otro profesional…) no se usa y
   * se le dice en `descartado`: el servicio equivocado del modelo nunca
   * gana al hueco que eligió la persona. Los huecos y las propuestas que
   * ya han empezado no valen.
   *
   * Si nada de eso encaja pero el chat tiene huecos o una propuesta de OTRO
   * servicio en esa sede (y su última búsqueda de huecos no fue del que
   * pide), es un error: no se pone en silencio el servicio del modelo. Si
   * no, null (se comprueban los datos del modelo).
   */
  private origenDeReserva(
    args: Record<string, unknown>,
    t: TurnoHerramientas,
    pedido: {
      sedeId: number | null;
      servicioId: number | null;
      profesionalId: number | null;
      fecha: string | null;
      hora: string | null;
    },
  ): EleccionReserva {
    const ahora = Date.now();
    const vale = (h: HuecoGuardado | undefined): h is HuecoGuardado =>
      !!h && h.tramos.length > 0 && porVenir(h.tramos[0].inicio, ahora);
    const desdeHueco = (h: HuecoGuardado): OrigenReserva => ({
      de: 'hueco',
      sedeId: h.sedeId,
      sede: h.sede,
      profesionalId: h.profesionalId,
      profesional: h.profesional,
      dia: h.dia,
      hora: h.hora,
      tramos: h.tramos,
    });
    const elegido = (origen: OrigenReserva, extra: string[] = []) => ({
      origen,
      descartado: [...extra, ...descartadoFrente(origen, pedido)],
    });

    /* 1. El hueco que tocó en este turno manda sobre todo lo demás. */
    const ref = str(args.hueco, 8);
    const tocado = t.huecoElegido
      ? t.ctx.huecos.find((x) => x.ref === t.huecoElegido)
      : undefined;
    if (vale(tocado)) {
      return elegido(
        desdeHueco(tocado),
        ref && ref !== tocado.ref
          ? [`hueco ${ref}: se usa ${tocado.ref}, el que tocó la persona`]
          : [],
      );
    }

    /* 2. El hueco que pasa el modelo: si no está o ya pasó, no hay botón. */
    if (ref) {
      const h = t.ctx.huecos.find((x) => x.ref === ref);
      if (!vale(h)) {
        return {
          error:
            'Ese hueco ya no está en la lista o ya ha pasado. Vuelve a buscar huecos antes de poner el botón.',
          resumen: `abrir reserva: hueco ${ref} no vale`,
        };
      }
      return elegido(desdeHueco(h));
    }

    /* 3. El hueco de esa fecha y esa hora (en su sede, si la dice). */
    const huecos = t.ctx.huecos.filter(vale);
    if (pedido.fecha && pedido.hora) {
      const mismos = huecos.filter(
        (x) =>
          x.dia === pedido.fecha &&
          x.hora === pedido.hora &&
          (!pedido.sedeId || x.sedeId === pedido.sedeId),
      );
      const h =
        mismos.find((x) => x.profesionalId === pedido.profesionalId) ??
        mismos[0];
      if (h) return elegido(desdeHueco(h));
    }

    /* 4. La propuesta pendiente, si no pide otra sede, otro día u otra hora. */
    const p = t.ctx.propuesta;
    const propuesta: OrigenReserva | null =
      p?.tipo === 'RESERVA' &&
      p.sedeId &&
      p.dia &&
      p.hora &&
      p.tramos?.length &&
      new Date(p.expiraEn).getTime() > ahora &&
      porVenir(p.tramos[0].inicio, ahora)
        ? {
            de: 'propuesta',
            sedeId: p.sedeId,
            sede: p.sede ?? '',
            profesionalId: p.tramos[0].profesionalId,
            profesional: p.tramos[0].profesional,
            dia: p.dia,
            hora: p.hora,
            tramos: p.tramos,
          }
        : null;
    /* Con otro servicio, solo si dice su día y su hora: entonces habla de
       ella y el servicio es un error del modelo. */
    if (
      propuesta &&
      (!pedido.sedeId || pedido.sedeId === propuesta.sedeId) &&
      (!pedido.fecha || pedido.fecha === propuesta.dia) &&
      (!pedido.hora || pedido.hora === propuesta.hora) &&
      (!pedido.servicioId ||
        pedido.servicioId === propuesta.tramos[0].servicioId ||
        (!!pedido.fecha && !!pedido.hora))
    ) {
      return elegido(propuesta);
    }

    /* 5. Hay huecos o una propuesta de otro servicio en esa sede y su
          última búsqueda de huecos no fue de ese servicio: el modelo se ha
          equivocado de servicio. Que lo aclare. (Si buscó huecos de ese
          servicio, aunque no saliera ninguno, se comprueban sus datos.) */
    if (
      pedido.sedeId &&
      pedido.servicioId &&
      t.ctx.ultimoServicio?.id !== pedido.servicioId
    ) {
      const enLaSede = [
        ...huecos.map(desdeHueco),
        ...(propuesta ? [propuesta] : []),
      ].filter((o) => o.sedeId === pedido.sedeId);
      if (
        enLaSede.length > 0 &&
        !enLaSede.some((o) => o.tramos[0].servicioId === pedido.servicioId)
      ) {
        const servicios = [
          ...new Set(enLaSede.map((o) => o.tramos[0].servicio)),
        ];
        return {
          error: `servicio_id ${pedido.servicioId} no coincide con el hueco elegido ni con la propuesta (${servicios.join(', ')}). Si es para ese hueco, pasa hueco (h1, h2…) o su fecha y su hora. Si de verdad quiere otro servicio, busca antes sus huecos con buscar_huecos.`,
          resumen: `abrir reserva: servicio ${pedido.servicioId} no es el del hueco`,
        };
      }
    }
    return null;
  }

  /**
   * El profesional que pidió el modelo y no va en el botón: por qué
   * («Paula Gomez no trabaja en Demo Centro: trabaja en Demo Playa»), para
   * que se lo diga a la persona en vez de callárselo.
   */
  private async explicarDescartado(
    descartado: string[],
    profesionalId: number | null,
    o: OrigenReserva,
  ): Promise<string[]> {
    if (!profesionalId || profesionalId === o.profesionalId) return descartado;
    const principal = o.tramos[0];
    const porQue = await this.porQueNoProfesional(
      profesionalId,
      {
        sedeId: o.sedeId,
        sede: o.sede,
        servicioId: principal.servicioId,
        servicio: principal.servicio,
      },
      o.profesional,
    );
    if (!porQue) return descartado;
    const prefijo = `profesional_id ${profesionalId}:`;
    return descartado.map((d) =>
      d.startsWith(prefijo)
        ? `${prefijo} ${porQue} El botón va con ${o.profesional} (${DE_ORIGEN[o.de]}).`
        : d,
    );
  }

  /** Por qué ese profesional no puede ir en el botón (null si no se sabe). */
  private async porQueNoProfesional(
    profesionalId: number,
    d: {
      sedeId: number;
      sede?: string;
      servicioId: number;
      servicio?: string;
    },
    horaCon?: string,
  ): Promise<string | null> {
    return (await this.profesionalQueNoVa(profesionalId, d, horaCon)).texto;
  }

  /** Lo mismo, con su nombre (null lo que no se sabe). */
  private async profesionalQueNoVa(
    profesionalId: number,
    d: {
      sedeId: number;
      sede?: string;
      servicioId: number;
      servicio?: string;
    },
    horaCon?: string,
  ): Promise<{ nombre: string | null; texto: string | null }> {
    const servicio = d.servicio ?? 'ese servicio';
    try {
      const sede =
        d.sede ??
        (
          await this.prisma.sede.findUnique({
            where: { id: d.sedeId },
            select: { nombre: true },
          })
        )?.nombre ??
        'esa sede';
      const pro = await this.prisma.profesional.findUnique({
        where: { id: profesionalId },
        select: {
          nombre: true,
          sede: { select: { id: true, nombre: true } },
          serviceSedeProfesional: {
            where: { sedeId: d.sedeId },
            select: { serviceId: true },
          },
        },
      });
      if (!pro) return { nombre: null, texto: 'ese profesional no existe.' };
      const de = (texto: string | null) => ({ nombre: pro.nombre, texto });
      if (pro.serviceSedeProfesional.length === 0 && pro.sede.id !== d.sedeId) {
        return de(`${pro.nombre} no trabaja en ${sede}: trabaja en ${pro.sede.nombre}.`);
      }
      if (!pro.serviceSedeProfesional.some((r) => r.serviceId === d.servicioId)) {
        return de(`${pro.nombre} no hace ${servicio} en ${sede}.`);
      }
      return de(
        horaCon
          ? `${pro.nombre} sí hace ${servicio} en ${sede}, pero la hora elegida es con ${horaCon}: para ir con ${pro.nombre}, busca sus huecos (buscar_huecos con profesional_id ${profesionalId}).`
          : null,
      );
    } catch (e) {
      this.logger.warn(
        `Asistente Bookmy: no se pudo leer el profesional ${profesionalId}: ${e instanceof Error ? e.message : String(e)}`,
      );
      return { nombre: null, texto: null };
    }
  }

  private async sedeReservable(sedeId: number): Promise<boolean> {
    const sede = await this.prisma.sede.findFirst({
      where: { id: sedeId, empresa: { is: { bloqueada: false } } },
      select: { id: true },
    });
    return !!sede;
  }

  /**
   * ¿La tarifa del tramo no es la que la app pone por defecto al abrir la
   * reserva (el primer precio del servicio)?
   */
  private async tarifaDistintaEnLaApp(tramo: TramoGuardado): Promise<boolean> {
    const primera = await this.prisma.price.findFirst({
      where: { serviceId: tramo.servicioId },
      orderBy: { id: 'asc' },
      select: { amount: true, duration: true },
    });
    if (!primera) return false;
    return (
      primera.duration !== tramo.duracion ||
      Math.abs(primera.amount - tramo.importe) > 0.005
    );
  }

  private boton(b: {
    pantalla: PantallaApp;
    params: Record<string, string | number>;
    textoBoton: string | null;
    idioma: Idioma;
    falta?: { extra: boolean; tarifa: boolean };
    descartado?: string[];
  }): ResultadoHerramienta {
    const coletilla = b.falta ? coletillaReserva(b.falta, b.idioma) : '';
    /* El botón solo abre una pantalla: un texto de citas que promete un
       cambio («Cambiar cita a las 12») no se usa. */
    const prometeUnCambio =
      !!b.textoBoton &&
      PANTALLAS_DE_CITAS.includes(b.pantalla) &&
      PROMETE_UN_CAMBIO.test(normalizarClave(b.textoBoton));
    const textoBoton = prometeUnCambio ? null : b.textoBoton;
    const tarjeta: TarjetaAccion = {
      tipo: 'accion',
      texto: `${recortar(textoBoton ?? TEXTO_BOTON[b.idioma][b.pantalla], 40)}${coletilla}`,
      pantalla: b.pantalla,
      params: b.params,
    };
    const aviso = [
      b.falta?.extra
        ? 'El extra no pasa a la app: tendrá que añadirlo allí.'
        : null,
      b.falta?.tarifa
        ? 'La app abre con la tarifa por defecto del servicio: tendrá que elegir allí la de la propuesta.'
        : null,
    ]
      .filter(Boolean)
      .join(' ');
    /* Solo un botón: no se abre nada ni cambia ninguna reserva. */
    const nota = [
      'Solo se ha puesto un botón en la app: no se ha abierto nada ni ha cambiado ninguna reserva. Di «te dejo un botón para…» (nunca «he abierto» ni «he actualizado») y que lo pulse para seguir allí.',
      aviso ? 'Dile en pocas palabras lo que tendrá que elegir allí.' : null,
      b.descartado?.length
        ? 'Lo de descartado NO se ha aplicado (el botón lleva los datos de params): dile qué no se pudo y por qué, en pocas palabras.'
        : null,
    ]
      .filter(Boolean)
      .join(' ');
    return {
      datos: {
        ok: true,
        boton: tarjeta.texto,
        params: b.params,
        ...(aviso ? { aviso } : {}),
        ...(b.descartado?.length ? { descartado: b.descartado } : {}),
        nota,
      },
      tarjetas: [tarjeta],
      resumen: `abrir ${b.pantalla}${aviso ? ' (con aviso)' : ''}${prometeUnCambio ? ` (sin el texto «${b.textoBoton}»)` : ''}`,
    };
  }
}

/** Lo que se le dice al modelo sobre una búsqueda. */
function notaDeBusqueda(b: {
  hay: boolean;
  ciudad: string | null;
  ciudadSinResultados: boolean;
  fueraDeLaCiudad: boolean;
  conUbicacion: boolean;
  /** pidió un tipo de negocio y, detrás de los de ese tipo, salen otros */
  otrasDelTipo?: boolean;
  texto: string;
  /** nombró un negocio: las opciones son solo suyas */
  negocio?: {
    nombres: string;
    servicio: string | null;
    /** lo que pidió no sale: las opciones son su carta entera */
    noEncontrado?: boolean;
  } | null;
  /** lo que ya se buscó en este turno sin ningún resultado */
  vaciasAntes?: string[];
  /** las categorías que hay hoy en Bookmy */
  categorias?: string[];
}): string {
  const nota = notaDeLaBusqueda(b);
  const antes = (b.vaciasAntes ?? []).filter((x) => x !== b.texto);
  const pedido = antes.map((x) => `«${x}»`).join(' ni ');
  /* Lo que pidió no salió y esto es otra cosa: que lo diga primero. */
  if (b.hay && antes.length > 0) {
    return `En esta misma respuesta, ${pedido} no dio ningún resultado: estas opciones son de «${b.texto}». Si no son lo que pidió, empieza diciéndole con claridad que no hay ${pedido} en Bookmy y luego ofrécele esto como lo más parecido (si solo cambiaste de idioma o de forma de decirlo, no hace falta). ${nota}`;
  }
  if (!b.hay && !b.negocio && !b.ciudadSinResultados) {
    const tampoco = antes.length
      ? ` Antes, en esta misma respuesta, tampoco salió nada con ${pedido}.`
      : '';
    return `${nota}${tampoco} ${queHayHoy(antes[0] ?? b.texto, b.categorias ?? [])}`;
  }
  return nota;
}

/** Máximo de categorías que se nombran en una nota. */
const MAX_CATEGORIAS_NOTA = 12;

/**
 * Lo que hay hoy en Bookmy, para que diga que no hay lo que pidió sin
 * ofrecer cosas que no existen («algo para tu mascota»).
 */
function queHayHoy(texto: string, categorias: string[]): string {
  const lista = categorias.slice(0, MAX_CATEGORIAS_NOTA).join(', ');
  return lista
    ? `Si con otra palabra tampoco sale, dile con claridad que todavía no hay «${texto}» en Bookmy (no «en este momento»). Lo que hay hoy son estas categorías: ${lista}. Ofrécele algo de ellas si encaja y nada que no esté ahí (ni «algo para tu mascota» ni servicios parecidos que no existan).`
    : `Si con otra palabra tampoco sale, dile con claridad que todavía no hay «${texto}» en Bookmy (no «en este momento») y no le ofrezcas nada relacionado que no te haya dado una herramienta.`;
}

/** La nota de una búsqueda sola (sin lo que pasó antes en el turno). */
function notaDeLaBusqueda(b: {
  hay: boolean;
  ciudad: string | null;
  ciudadSinResultados: boolean;
  fueraDeLaCiudad: boolean;
  conUbicacion: boolean;
  otrasDelTipo?: boolean;
  texto: string;
  negocio?: {
    nombres: string;
    servicio: string | null;
    noEncontrado?: boolean;
  } | null;
}): string {
  /* Ni la tarjeta ni negocios_por_nombre traen el teléfono ni el horario. */
  const verSede =
    'Si pregunta su teléfono, su horario o su dirección, llama a ver_sede con su sede_id y contesta con lo que devuelva: aquí no vienen.';
  if (b.negocio) {
    const { nombres, servicio } = b.negocio;
    if (!b.hay) {
      return servicio
        ? `${nombres} no tiene «${servicio}» en Bookmy. Díselo y ofrécele ver su carta con ver_sede o buscarlo en otro negocio.`
        : `${nombres} no tiene ahora servicios que se puedan reservar en Bookmy. Díselo. ${verSede}`;
    }
    if (b.negocio.noEncontrado && servicio) {
      return `«${servicio}» no sale en la carta de ${nombres} (puede que no lo tengan o que se llame de otra forma). La tarjeta enseña su carta entera: díselo con claridad, sin presentarla como si fuera lo que pidió, y pregúntale qué le interesa. Si buscaba otra cosa (el teléfono, el horario, la dirección), usa ver_sede.`;
    }
    return `Son solo de ${nombres}, el negocio que ha nombrado${servicio ? ` (lo que coincide con «${servicio}»)` : ' (su carta)'}. Enseñadas en una tarjeta. Nómbralo tal cual y pregunta cuál le encaja. ${verSede}`;
  }
  if (!b.hay) {
    if (b.ciudadSinResultados) {
      return `No hay «${b.texto}» en ${b.ciudad}. Díselo y ofrécele buscar en otra ciudad o con otra palabra.`;
    }
    const base = b.conUbicacion
      ? 'Sin resultados para ese servicio. Prueba con otra palabra (más general o un sinónimo).'
      : 'Sin resultados para ese servicio. Prueba con otra palabra (más general o un sinónimo) o pregunta en qué ciudad.';
    /* Casi todos los servicios están escritos en español: una búsqueda
       en inglés («haircut») puede no encontrar nada aunque lo haya. */
    return idiomaDelTexto(b.texto) === 'es'
      ? base
      : `${base} Si la palabra está en otro idioma, busca antes con la palabra en español (haircut → corte de pelo, barber → barbería, nails → uñas, massage → masaje, vet → veterinario), aunque le sigas hablando en su idioma.`;
  }
  /* Pidió un tipo de negocio: los de ese tipo van primero, y los otros
     no se presentan como si lo fueran. */
  const delTipo = b.otrasDelTipo
    ? ' Van primero las del tipo de negocio que pidió (del_tipo_pedido: true); las otras también lo ofrecen, pero no las presentes como de ese tipo.'
    : '';
  if (b.ciudadSinResultados) {
    return `Ninguna está en ${b.ciudad}: son las más cercanas a su ubicación. Díselo. Enseñadas en una tarjeta.${delTipo}`;
  }
  if (b.fueraDeLaCiudad) {
    return `Primero las de ${b.ciudad}; detrás, las más cercanas a su ubicación (en_la_ciudad_pedida: false). Enseñadas en una tarjeta. Pregunta cuál le encaja.${delTipo}`;
  }
  if (delTipo) {
    return `Enseñadas en una tarjeta.${delTipo} Pregunta cuál le encaja.`;
  }
  return b.conUbicacion
    ? 'Enseñadas en una tarjeta, de la más cercana a la más lejana. Pregunta cuál le encaja (o propón la más cercana).'
    : 'Enseñadas en una tarjeta. Pregunta cuál le encaja.';
}
