import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { AsistenteBookmyConfig, Prisma, Role } from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { AssistantMessageDto } from '../assistant/dto/assistant-chat.dto';
import { AnthropicProvider } from '../assistant/providers/anthropic.provider';
import {
  LlmOpcionesChat,
  LlmProvider,
  LlmToolCall,
} from '../assistant/providers/llm-provider.interface';
import { OpenAiProvider } from '../assistant/providers/openai.provider';
import {
  esTextoFueraDeTema,
  loQueVeElFiltro,
  NOTA_DE_MEZCLA,
  sinLoFueraDeTema,
  textoFueraDeTema,
} from '../assistant/tema/filtro-tema';
import {
  FiltroDeTemaService,
  siLlegaEnseguida,
} from '../assistant/tema/filtro-tema.service';
import {
  AVISO_DE_LA_QUE_FALTA,
  avisoDeSoloElMensaje,
  type Encargo,
  encargoDeMensaje,
  mensajeAparte,
} from '../assistant/tema/mensaje-para-otro';
import { HERRAMIENTAS_ASISTENTE } from './asistente-bookmy.herramientas';
import {
  instruccionesAsistente,
  textoConfirmarFallido,
  textoSiFaltaAlgo,
  textoSinModelo,
  textoTopeGlobal,
  textoTopeUsuario,
  textoCancelarTambien,
  textoSigueReservada,
  textoTurnoLargo,
  textoYaHecha,
} from './asistente-bookmy.prompt';
import {
  ContextoConversacion,
  EstadoAsistente,
  HuecoGuardado,
  MensajeVisible,
  PerfilCliente,
  PropuestaGuardada,
  RespuestaChat,
  Tarjeta,
  TarjetaCancelacion,
  TarjetaCancelada,
  TarjetaCitas,
  TarjetaConfirmada,
  TarjetaExtra,
  TarjetaHuecos,
  TarjetaResumen,
} from './asistente-bookmy.tipos';
import { ChatAsistenteDto } from './dto/chat-asistente.dto';
import {
  Afirmacion,
  afirmacionSinRespaldo,
  daPorHecho,
  DatosDeReserva,
  datosDeCitaGuardada,
  diaDeFecha,
  importesEn,
  normalizarTexto,
  notaDeHacerloAntes,
  notaDeRevision,
  pideUnaCuenta,
  precioDeTotal,
  ProfesionalesDelTurno,
  Respaldo,
  respuestaSinRespaldo,
  serviciosEn,
} from './logica/afirmaciones';
import {
  fechaLarga,
  fechaRelativa,
  formatearPrecio,
  Idioma,
  idiomaClaro,
  idiomaDelTexto,
  pareceDeOtroIdioma,
  pareceEnPortugues,
  textoPlano,
} from './logica/formato';
import { normalizarClave } from './logica/horario';
import {
  daVueltasConElSi,
  diceSiOSuVerbo,
  rechazaLaPropuesta,
  yaNoVaConEso,
  herramientaObligada,
  pideAnadir,
  vuelveAPedirElSi,
} from './logica/intencion';
import {
  contextoVacio,
  leerContexto,
  MemoriaConversacion,
  ProfesionalesDeAntes,
  sumarProfesionalesVistos,
  notaDeContexto,
  recortarHistorial,
} from './logica/memoria';
import {
  diaEnZona,
  esDiaValido,
  hhmm,
  minutosDeHHmm,
  resolverFecha,
  sumarDias,
} from './logica/tiempo';
import {
  AsistenteConfigService,
  idiomaDeCuenta,
} from './servicios/config.service';
import {
  CitaQueSigue,
  HerramientasService,
  TurnoHerramientas,
} from './servicios/herramientas.service';
import { PerfilClienteService } from './servicios/perfil.service';

/** Vueltas máximas modelo → herramientas por mensaje del usuario. */
const MAX_VUELTAS = 6;
/**
 * Pasado este tiempo desde que llegó el mensaje, no se empieza otra
 * llamada al modelo: el turno se cierra con lo que ya haya. Con la última
 * llamada (hasta 30 s) y sus herramientas, el peor caso ronda los 90 s;
 * la app espera hasta 100 s.
 */
export const PRESUPUESTO_TURNO_MS = 45_000;
/** El perfil del cliente se recalcula si tiene más de esto. */
const PERFIL_VIGENTE_MS = 30 * 60_000;
/** Las categorías que se le cuentan al modelo se vuelven a leer pasado esto. */
const CATEGORIAS_VIGENTES_MS = 10 * 60_000;
/** Orden en que se pintan las tarjetas de una respuesta. */
const ORDEN_TARJETAS: Tarjeta['tipo'][] = [
  'cliente',
  'opciones',
  'sede',
  'citas',
  'huecos',
  'extra',
  'resumen',
  'cancelacion',
  'confirmada',
  'cancelada',
  'accion',
  'aviso',
];

const inicioDelDiaUtc = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

/**
 * Cuánto retiene un turno la conversación si el proceso muere a mitad.
 * Un turno normal acaba mucho antes (peor caso, unos 90 s).
 */
const CERROJO_TURNO_MS = 2 * 60_000;

/** El 409 de un mensaje que llega mientras se responde el anterior. */
export const TEXTO_TURNO_OCUPADO =
  'Todavía estoy con tu mensaje anterior. Espera un momento y vuelve a intentarlo.';

/** El 409 en el idioma del usuario (el de su perfil, si ya se conoce). */
export function textoTurnoOcupado(idioma: Idioma): string {
  return idioma === 'en'
    ? 'I am still working on your previous message. Wait a moment and try again.'
    : TEXTO_TURNO_OCUPADO;
}

/** El 403 de quien no es cliente (también el superadmin). */
export const TEXTO_SOLO_CLIENTES =
  'El Asistente Bookmy es solo para los clientes de la app.';

/** El 403 de quien no es cliente (también el superadmin), en el idioma de su cuenta. */
export function textoSoloClientes(idioma: Idioma): string {
  return idioma === 'en'
    ? 'The Bookmy Assistant is only for app customers.'
    : TEXTO_SOLO_CLIENTES;
}

/** El 403 del cliente con el asistente apagado, en el idioma de su cuenta. */
export function textoApagado(
  para: 'plataforma' | 'usuario',
  idioma: Idioma,
): string {
  if (para === 'plataforma') {
    return idioma === 'en'
      ? 'The assistant is not available right now.'
      : 'El asistente no está disponible ahora mismo.';
  }
  return idioma === 'en'
    ? 'You have the assistant turned off. Turn it on in the app settings.'
    : 'Tienes el asistente apagado. Actívalo en los ajustes de la app.';
}

/**
 * Quién usa el asistente de la app:
 *  · CLIENT: de verdad (reserva y cancela citas).
 *  · Cualquier otro rol (negocios, sedes, empleados y el superadmin):
 *    nadie. Así nadie gasta IA fuera de los topes. El dueño y el admin de
 *    sede tienen el suyo en el panel (negocio/); el superadmin, solo el
 *    control.
 * Ya no hay modo prueba: reservar y cancelar siempre son de verdad.
 */
export function accesoAsistente(role: Role): 'cliente' | null {
  if (role === Role.CLIENT) return 'cliente';
  return null;
}

/** Lo que tocó el usuario en una tarjeta, escrito para el modelo. */
function pistaDeAccion(dto: ChatAsistenteDto): string | null {
  const a = dto.accion;
  if (!a) return null;
  switch (a.tipo) {
    case 'elegir_hueco':
      return a.ref ? `(En pantalla: eligió el hueco ${a.ref})` : null;
    case 'elegir_opcion':
      return a.ref ? `(En pantalla: eligió la opción ${a.ref})` : null;
    case 'aceptar_extra':
      return a.servicioId ? `(En pantalla: acepta el extra servicio_id ${a.servicioId})` : '(En pantalla: acepta el extra)';
    case 'rechazar_extra':
      return '(En pantalla: no quiere el extra)';
    case 'confirmar':
      return a.ref ? `(En pantalla: pulsó Confirmar en la propuesta ${a.ref})` : null;
    case 'cancelar_cita':
      return a.ref ? `(En pantalla: quiere cancelar la cita ${a.ref})` : null;
    default:
      return null;
  }
}

/**
 * Lo que dice la app al tocar una tarjeta de este chat, en sus dos idiomas
 * (los textos de su tema.ts); null si no hay tal tarjeta. Lo de un botón no
 * pasa por el filtro de tema, así que su texto se escribe aquí: quien llame
 * a la API a mano podría mandar cualquier cosa con un botón de verdad.
 */
function textosDelToque(
  accion: ChatAsistenteDto['accion'],
  ctx: ContextoConversacion,
): Record<Idioma, string> | null {
  if (!accion) return null;
  const { tipo, ref } = accion;
  const enLaMemoria = <T extends { ref: string }>(lista: T[]) =>
    ref ? lista.find((x) => x?.ref === ref) : undefined;
  switch (tipo) {
    case 'elegir_hueco': {
      const h = enLaMemoria(ctx.huecos);
      return h
        ? {
            es: `A las ${h.hora} con ${h.profesional}`,
            en: `At ${h.hora} with ${h.profesional}`,
          }
        : null;
    }
    case 'elegir_opcion': {
      const o = enLaMemoria(ctx.opciones);
      return o
        ? {
            es: `${o.servicio} en ${o.sede}`,
            en: `${o.servicio} at ${o.sede}`,
          }
        : null;
    }
    case 'cancelar_cita': {
      const c = enLaMemoria(ctx.citas);
      return c?.servicio
        ? {
            es: `Quiero cancelar la cita de ${c.servicio} (${c.fecha} a las ${c.hora})`,
            en: `I want to cancel my ${c.servicio} appointment (${c.fecha} at ${c.hora})`,
          }
        : null;
    }
    case 'confirmar': {
      const suya = [ctx.propuesta, ctx.ultimaEjecutada].find(
        (x) => !!ref && x?.ref === ref,
      );
      if (!suya) return null;
      return suya.tipo === 'CANCELACION'
        ? { es: 'Sí, cancélala', en: 'Yes, cancel it' }
        : { es: 'Confirmo', en: 'I confirm' };
    }
    /* Un extra no lleva referencia, y decirle que sí a nada no hace nada. */
    case 'aceptar_extra':
      return { es: 'Sí, añádelo', en: 'Yes, add it' };
    case 'rechazar_extra':
      return { es: 'No, gracias', en: 'No, thanks' };
    default:
      return null;
  }
}

/**
 * Texto cuando el modelo no escribe nada: si hay tarjetas, una frase
 * que les dé paso (nunca un "no puedo ayudarte" encima de una reserva
 * que sí se hizo); si no hay nada, el texto de reserva.
 */
export function textoDeRespaldo(tarjetas: Tarjeta[], idioma: 'es' | 'en'): string {
  const tipos = new Set(tarjetas.map((t) => t.tipo));
  if (tipos.has('confirmada')) return idioma === 'en' ? 'Done! Your booking is confirmed.' : '¡Hecho! Tu reserva está confirmada.';
  if (tipos.has('cancelada')) return idioma === 'en' ? 'Done, your appointment is cancelled.' : 'Hecho, tu cita está cancelada.';
  if (tipos.size > 0) return idioma === 'en' ? 'Here you go:' : 'Mira:';
  return textoSinModelo(idioma);
}

/** Tocar uno de estos en una tarjeta es elegir algo nuevo. */
const ELECCIONES_NUEVAS = new Set([
  'elegir_hueco',
  'elegir_opcion',
  'aceptar_extra',
]);

/**
 * Lo que respalda lo que diga el texto de un turno: sus tarjetas, la
 * propuesta que sigue pendiente, lo que ya se hizo en este chat y las
 * citas que de verdad tiene.
 *  · Si en esta respuesta se eligió algo nuevo (tocó un hueco, una opción
 *    o el extra) o se enseñaron opciones, huecos o un extra, la propuesta
 *    de antes no respalda «te la he preparado»: la frase habla de lo nuevo.
 *  · Si en esta respuesta un confirmar no salió, lo hecho antes no
 *    respalda «tu cita está confirmada»: puede hablar de la que falló.
 *  · Los huecos enseñados en esta respuesta (sus días y sus horas): el
 *    texto no puede ponerlos en otro día.
 *  · Los días que miró buscar_huecos en esta respuesta: decir que otro
 *    día no hay huecos es hablar sin haberlo mirado.
 *  · Los extras ofrecidos de verdad (su tarjeta en esta respuesta o una
 *    anterior todavía sin contestar): solo esos se pueden ofrecer.
 *  · Los precios que el chat ya enseña (las tarjetas de esta respuesta, lo
 *    elegido y lo elegido más cada extra ofrecido): «el total sería 33 €»
 *    no es un extra inventado.
 *  · Los datos (servicio, día, hora, sede e importe) de la propuesta, de
 *    lo reservado o cancelado en esta respuesta y antes, de la cita
 *    preparada para cancelar y de las citas que de verdad tiene (la
 *    tarjeta de mis_citas, las de la memoria del chat y la que sigue tras
 *    cancelar otra): lo que el texto diga de ellos tiene que coincidir, y
 *    los textos fijos los dicen tal cual.
 */
export function respaldoDelTurno(
  tarjetas: Tarjeta[],
  ctx: ContextoConversacion,
  turno: {
    eligioAlgoNuevo?: boolean;
    confirmarSinExito?: boolean;
    /** días (YYYY-MM-DD) de los huecos que buscó en esta respuesta */
    diasDeHuecos?: string[];
    /**
     * días (YYYY-MM-DD) que miró buscar_huecos en esta respuesta, con
     * huecos o sin ellos. Sin esto no se mira si dice que un día no hay.
     */
    diasBuscados?: string[];
    /** huso del usuario, para «hoy» y «mañana» */
    zona?: string;
    /** importes de los extras ofrecidos antes y aún sin contestar */
    extrasPendientes?: number[];
    /** la otra cita de una reserva con extra, que sigue tras cancelar una */
    sigueReservada?: CitaQueSigue | null;
    /** las tarjetas de lo reservado y lo cancelado en turnos anteriores, en orden */
    hechasAntes?: Array<TarjetaConfirmada | TarjetaCancelada>;
    /**
     * el día (YYYY-MM-DD) en que se miraron sus citas por última vez: la
     * memoria las guarda con «hoy» o «mañana» de ese día
     */
    diaDeSusCitas?: string | null;
    /**
     * lo que vieron las herramientas de esta respuesta de los
     * profesionales: con esto se mira lo que el texto dice de uno
     */
    profesionales?: {
      conocidos: string[];
      buscados: string[];
      noLoHacen: string[];
    };
    /**
     * lo mismo de los turnos anteriores (la memoria): con quién se buscó
     * antes respalda lo que diga de esa persona ahora
     */
    profesionalesAntes?: ProfesionalesDeAntes | null;
    /** el nombre de la sede de su profesional habitual, si se sabe */
    sedeDelHabitual?: string | null;
    /**
     * los servicios de la última tarjeta de huecos de esta respuesta,
     * contados por sus tramos (ver serviciosDeLosTramos). Sin esto, los de
     * sus huecos en la memoria o su nombre entero.
     */
    serviciosDeLosHuecos?: string[] | null;
    /** pidió una cuenta con el precio (ver pideUnaCuenta) */
    cuenta?: boolean;
    /** pidió un mensaje para otra persona (ver encargoDeMensaje) */
    encargo?: Encargo | null;
  } = {},
  ahora = Date.now(),
): Respaldo {
  const tipos = new Set<string>(tarjetas.map((t) => t.tipo));
  const otraEleccion =
    !!turno.eligioAlgoNuevo ||
    tipos.has('opciones') ||
    tipos.has('huecos') ||
    tipos.has('extra');
  const p = ctx.propuesta;
  const vigente = !!p && new Date(p.expiraEn).getTime() > ahora;
  const pendiente = p && vigente && !otraEleccion ? p.tipo : null;
  const ejecutada = turno.confirmarSinExito ? null : ctx.ultimaEjecutada;
  const hoy = diaEnZona(new Date(ahora), turno.zona ?? 'Europe/Madrid');
  const huecos = tarjetas.filter((t): t is TarjetaHuecos => t.tipo === 'huecos');
  const confirmada = tarjetas.find(
    (t): t is TarjetaConfirmada => t.tipo === 'confirmada',
  );
  const cancelacion = tarjetas.find(
    (t): t is TarjetaCancelacion => t.tipo === 'cancelacion',
  );
  const canceladaAhora = datosDeTarjeta(
    tarjetas.find((t): t is TarjetaCancelada => t.tipo === 'cancelada'),
    hoy,
  );
  const citas = tarjetas.filter((t): t is TarjetaCitas => t.tipo === 'citas');
  const extras = [
    ...tarjetas
      .filter((t): t is TarjetaExtra => t.tipo === 'extra')
      .flatMap((t) => importesEn(t.precio)),
    ...(turno.extrasPendientes ?? []),
  ];
  const deAntes = lasHechas(
    Array.isArray(turno.hechasAntes) ? turno.hechasAntes : [],
    hoy,
    canceladaAhora,
  );
  /* Lo de antes, si un confirmar no salió ahora, no respalda una frase
     sin datos («¡Reservado!» puede ser lo que no salió): solo la que
     nombra una de esas citas (van en conocidas y en canceladasAntes). */
  const hechas = turno.confirmarSinExito
    ? { reservas: [], cancelaciones: [] }
    : deAntes;
  const ultima = turno.confirmarSinExito
    ? datosDeTarjeta(ctx.ultimaEjecutada?.tarjeta, hoy, false)
    : null;
  const nombradas = (
    lista: DatosDeReserva[],
    tipo: 'RESERVA' | 'CANCELACION',
  ) =>
    ultima &&
    ctx.ultimaEjecutada?.tipo === tipo &&
    !lista.some((d) => mismaCita(d, ultima))
      ? [...lista, ultima]
      : lista;
  const sedes = sedesDelChat(tarjetas, ctx);
  const conocidas = citasConocidas(
    citas,
    ctx,
    turno.sigueReservada ?? null,
    [canceladaAhora, ...deAntes.cancelaciones],
    hoy,
    sedes,
    /* Si se miraron en esta respuesta, la memoria es de hoy. */
    citas.length > 0 ? hoy : (turno.diaDeSusCitas ?? hoy),
  );
  /* «mañana» en una tarjeta de otro turno puede ser otro día: sin día. */
  const anteriorDeAhora =
    !!ejecutada &&
    tarjetas.some(
      (t) => JSON.stringify(t) === JSON.stringify(ejecutada.tarjeta),
    );
  return {
    tarjetas: tipos,
    pendiente,
    ejecutada: ejecutada?.tipo ?? null,
    hoy,
    cuenta: turno.cuenta,
    encargo: turno.encargo,
    tieneCitas: (ctx.perfil?.proximas ?? 0) > 0,
    huecos: huecos.length
      ? {
          dias: [...new Set(turno.diasDeHuecos ?? [])],
          horas: huecos.flatMap((t) => t.huecos.map((h) => h.hora)),
          hoy,
        }
      : null,
    extras,
    importes: importesConocidos(tarjetas, ctx, extras),
    /* La que enseña el resumen de esta respuesta o la que sigue pendiente. */
    propuesta:
      p?.tipo === 'RESERVA' &&
      vigente &&
      (pendiente === 'RESERVA' || tipos.has('resumen'))
        ? datosDePropuesta(p)
        : null,
    confirmada: datosDeTarjeta(confirmada, hoy),
    anterior: datosDeTarjeta(ejecutada?.tarjeta, hoy, anteriorDeAhora),
    susCitas: citas.length ? datosDeSusCitas(citas) : null,
    /* La de la tarjeta de esta respuesta o la de la cancelación pendiente. */
    cancelacion: cancelacion
      ? datosDeCita(cancelacion.cita, hoy)
      : pendiente === 'CANCELACION' && p
        ? (datosDeCita(p.cita, hoy) ??
          citaDeLaMemoria(ctx, p.citaId, hoy, sedes))
        : null,
    cancelada: canceladaAhora,
    conocidas: turno.confirmarSinExito
      ? [
          ...conocidas,
          ...nombradas(deAntes.reservas, 'RESERVA').filter(
            (d) => !conocidas.some((c) => mismaCita(c, d)),
          ),
        ]
      : conocidas,
    reservasHechas: hechas.reservas,
    cancelacionesHechas: hechas.cancelaciones,
    ...(turno.confirmarSinExito
      ? { canceladasAntes: nombradas(deAntes.cancelaciones, 'CANCELACION') }
      : {}),
    /* Aunque ahora no respalde nada: los textos fijos no lo niegan. */
    hechoEnElChat: hechoEnElChat(ctx, turno.hechasAntes),
    sedes,
    busqueda: turno.diasBuscados
      ? { dias: [...new Set(turno.diasBuscados)], hoy }
      : null,
    opcionesAntes:
      (Array.isArray(ctx.opciones) && ctx.opciones.length > 0) ||
      (Array.isArray(ctx.huecos) && ctx.huecos.length > 0),
    profesionales: profesionalesDelTurno(
      tarjetas,
      ctx,
      turno.profesionales,
      turno.profesionalesAntes,
      turno.sedeDelHabitual,
    ),
    /* Solo se ve la última tarjeta de huecos (sin ninguna en esta
       respuesta, la de antes, que guarda la memoria): sus servicios, para
       lo que diga de «los dos servicios». Se cuentan por los tramos (dos
       si se buscaron juntos), no partiendo el nombre por « + »: hay
       servicios que lo llevan («Depilación Con Cera Pubis Completo +
       Perianal»). */
    serviciosDeLosHuecos: huecos.length
      ? (turno.serviciosDeLosHuecos ??
        serviciosDeLaTarjeta(huecos[huecos.length - 1], ctx))
      : serviciosDeLosTramos(ctx.huecos),
    /* La propuesta viva y nada más en pantalla: con su tarjeta, un «Sí» a
       una pregunta que solo pide confirmarla la confirma. */
    soloLaPropuesta:
      !!p &&
      vigente &&
      tarjetas.every(
        (t) =>
          t.tipo === 'cliente' ||
          (t.tipo === suTarjeta(p.tipo) && t.propuesta === p.ref),
      ),
  };
}

/** Los servicios distintos de unos huecos guardados, por sus tramos. */
function serviciosDeLosTramos(huecos: unknown): string[] {
  const porId = new Map<number, string>();
  for (const h of Array.isArray(huecos) ? (huecos as HuecoGuardado[]) : []) {
    for (const tr of Array.isArray(h?.tramos) ? h.tramos : []) {
      if (
        typeof tr?.servicioId === 'number' &&
        typeof tr.servicio === 'string' &&
        !porId.has(tr.servicioId)
      ) {
        porId.set(tr.servicioId, tr.servicio);
      }
    }
  }
  return [...porId.values()];
}

/**
 * Los servicios de una tarjeta de huecos: los de sus huecos en la memoria
 * si son los mismos; si no, su nombre entero.
 */
function serviciosDeLaTarjeta(
  tarjeta: TarjetaHuecos,
  ctx: ContextoConversacion,
): string[] {
  const memoria = Array.isArray(ctx.huecos) ? ctx.huecos : [];
  const suyos = tarjeta.huecos.map((h) =>
    memoria.find(
      (g) =>
        g?.ref === h.ref && g.hora === h.hora && g.profesional === h.profesional,
    ),
  );
  const servicios =
    suyos.length > 0 && suyos.every(Boolean) ? serviciosDeLosTramos(suyos) : [];
  return servicios.length > 0 ? servicios : [tarjeta.servicio];
}

/**
 * Los profesionales de esta respuesta para el filtro: los que vieron las
 * herramientas (en esta respuesta y en las anteriores del chat), más los
 * de los huecos (de esta respuesta y de la memoria), la propuesta y la
 * habitual, que el chat también conoce por su nombre, con la sede de la
 * habitual si se sabe. Sin lo de las herramientas, nada: no se mira.
 */
function profesionalesDelTurno(
  tarjetas: Tarjeta[],
  ctx: ContextoConversacion,
  vistos?: { conocidos: string[]; buscados: string[]; noLoHacen: string[] },
  antes?: ProfesionalesDeAntes | null,
  sedeDelHabitual?: string | null,
): ProfesionalesDelTurno | null {
  if (!vistos) return null;
  const habitual = ctx.perfil?.profesionalHabitual;
  const conocidos = [
    ...vistos.conocidos,
    ...(antes?.conocidos ?? []),
    ...tarjetas.flatMap((t) =>
      t.tipo === 'huecos' ? t.huecos.map((h) => h.profesional) : [],
    ),
    ...(Array.isArray(ctx.huecos) ? ctx.huecos.map((h) => h.profesional) : []),
    ...(ctx.propuesta?.tramos ?? []).map((tr) => tr.profesional),
    ...(habitual ? [habitual.nombre] : []),
  ].filter((n): n is string => typeof n === 'string' && !!n.trim());
  return {
    conocidos: [...new Set(conocidos)],
    buscados: [...new Set([...vistos.buscados, ...(antes?.buscados ?? [])])],
    noLoHacen: [
      ...new Set([...vistos.noLoHacen, ...(antes?.noLoHacen ?? [])]),
    ],
    habitual:
      habitual?.nombre?.trim() && sedeDelHabitual?.trim()
        ? { nombre: habitual.nombre, sede: sedeDelHabitual }
        : null,
  };
}

/** La tarjeta que enseña una propuesta de su clase. */
const suTarjeta = (tipo: PropuestaGuardada['tipo']) =>
  tipo === 'CANCELACION' ? 'cancelacion' : 'resumen';

/**
 * La tarjeta de la propuesta viva de esa clase, para un texto fijo que la
 * enseña o la nombra: la de esta respuesta, si ya está; si no, la última
 * que se enseñó en el chat (la que vio) o, si no se encuentra, una hecha
 * con sus datos, como la de preparar_reserva o preparar_cancelacion. Null
 * si no hay ninguna viva de esa clase o ya va en esta respuesta.
 */
export function tarjetaQueFalta(
  sobre: 'RESERVA' | 'CANCELACION',
  ctx: ContextoConversacion,
  tarjetas: Tarjeta[],
  anteriores: Array<{ tarjetas?: unknown }>,
  p: { idioma: Idioma; modoPrueba: boolean; ahora?: number },
): TarjetaResumen | TarjetaCancelacion | null {
  const prop = ctx.propuesta;
  if (
    !prop ||
    prop.tipo !== sobre ||
    !(new Date(prop.expiraEn).getTime() > (p.ahora ?? Date.now()))
  ) {
    return null;
  }
  const tipo = suTarjeta(sobre);
  const laSuya = (t: unknown): t is TarjetaResumen | TarjetaCancelacion =>
    !!t &&
    typeof t === 'object' &&
    (t as { tipo?: unknown }).tipo === tipo &&
    (t as { propuesta?: unknown }).propuesta === prop.ref;
  if (tarjetas.some(laSuya)) return null;
  for (const m of [...anteriores].reverse()) {
    const vista = Array.isArray(m.tarjetas)
      ? (m.tarjetas as unknown[]).find(laSuya)
      : undefined;
    if (vista) return vista;
  }
  if (sobre === 'CANCELACION') {
    return prop.cita
      ? {
          tipo: 'cancelacion',
          propuesta: prop.ref,
          cita: prop.cita,
          prueba: p.modoPrueba,
        }
      : null;
  }
  const tramos = Array.isArray(prop.tramos) ? prop.tramos : [];
  if (!prop.dia || !prop.hora || tramos.length === 0) return null;
  /* La hora de cada servicio, desde la de empezar (como preparar_reserva). */
  const empieza = new Date(tramos[0].inicio).getTime();
  const horaDe = (inicio: string) =>
    hhmm(
      minutosDeHHmm(prop.hora) +
        Math.round((new Date(inicio).getTime() - empieza) / 60_000),
    );
  const moneda = prop.moneda ?? tramos[0].moneda;
  const total = prop.total ?? tramos.reduce((s, x) => s + x.importe, 0);
  return {
    tipo: 'resumen',
    propuesta: prop.ref,
    sede: prop.sede ?? '',
    direccion: prop.direccion ?? null,
    fecha: fechaLarga(prop.dia, p.idioma),
    lineas: tramos.map((x) => ({
      servicio: x.servicio,
      profesional: x.profesional,
      hora: horaDe(x.inicio),
      precio: formatearPrecio(x.importe, x.moneda, p.idioma),
    })),
    total: formatearPrecio(total, moneda, p.idioma),
    pago: p.idioma === 'en' ? 'Pay at the venue' : 'Pagas en el local',
    prueba: p.modoPrueba,
  };
}

/** ¿Esa respuesta enseñaba la propuesta que aún espera su «sí»? */
export function ensenaLaPropuesta(
  respuesta: { tarjetas?: unknown } | undefined,
  propuesta: { ref: string } | null,
): boolean {
  return (
    !!propuesta &&
    Array.isArray(respuesta?.tarjetas) &&
    (respuesta.tarjetas as Array<{ propuesta?: unknown } | null>).some(
      (t) => t?.propuesta === propuesta.ref,
    )
  );
}

/**
 * La propuesta que sigue esperando, con su tarjeta y una pregunta fija a la
 * que un «Sí» le vale: se mira con la misma regla que lo obliga
 * (herramientaObligada). Si no le valdría, la que pide pulsar Confirmar.
 * Null si no hay ninguna viva o su tarjeta ya va en esta respuesta.
 */
function preguntaConSuTarjeta(p: {
  ctx: ContextoConversacion;
  tarjetas: Tarjeta[];
  anteriores: Array<{ tarjetas?: unknown }>;
  respaldo: Respaldo;
  idioma: Idioma;
  idiomaDeLaApp: Idioma;
  modoPrueba: boolean;
  /** El texto entero, si la pregunta lleva algo delante. */
  conLoDeDelante?: (pregunta: string) => string;
  /** Con el «Aún no está cancelada» delante: se acaba de dar por hecho. */
  aunNo?: boolean;
}): { texto: string; tarjeta: TarjetaResumen | TarjetaCancelacion } | null {
  const sobre = p.ctx.propuesta?.tipo;
  if (!sobre) return null;
  const tarjeta = tarjetaQueFalta(sobre, p.ctx, p.tarjetas, p.anteriores, {
    idioma: p.idiomaDeLaApp,
    modoPrueba: p.modoPrueba,
  });
  if (!tarjeta) return null;
  /* El camino de un texto que lo daba por hecho, sin el «aún no» (salvo
     aunNo): enseña lo preparado y pregunta si lo confirma. */
  const comoHecho: Afirmacion = {
    tipo: sobre === 'CANCELACION' ? 'cancelacion_hecha' : 'reserva_hecha',
    sobre,
    ...(!p.aunNo && { deLoPreparado: false }),
  };
  const conRespaldo = (respaldo: Respaldo) => {
    const { texto } = respuestaSinRespaldo(comoHecho, respaldo, p.idioma);
    return p.conLoDeDelante?.(texto) ?? texto;
  };
  const texto = conRespaldo(p.respaldo);
  const confirmaria =
    herramientaObligada({
      texto: 'Sí',
      toque: false,
      ctx: p.ctx,
      anterior: { texto, tarjetas: [...p.tarjetas, tarjeta] },
      mensajeAnterior: null,
    }) === 'confirmar';
  return {
    texto: confirmaria
      ? texto
      : conRespaldo({ ...p.respaldo, soloLaPropuesta: false }),
    tarjeta,
  };
}

/* Sin fiarse de la forma: un dato que falte nunca rompe el turno. */
const textoSiHay = (x: unknown): string | null =>
  typeof x === 'string' && x.trim() ? x : null;
const citaDe = (
  c: { servicio?: unknown; hora?: unknown } | null | undefined,
) =>
  typeof c?.servicio === 'string' && typeof c?.hora === 'string'
    ? [{ servicio: c.servicio, hora: c.hora }]
    : [];

/** «hoy», «mañana», «today», «tomorrow»: dependen del día en que se escribió. */
const FECHA_RELATIVA =
  /^\s*(hoy|mañana|manana|pasado mañana|today|tomorrow)\b/i;

/**
 * El día de una fecha escrita en una tarjeta. La de otro turno, si es
 * «hoy» o «mañana», no se sabe: el chat pudo seguir otro día.
 */
function fechaDeTarjeta(
  fecha: string | null,
  hoy: string,
  deAhora: boolean,
): { dia: string | null; fecha: string | null } {
  if (!fecha) return { dia: null, fecha: null };
  if (!deAhora && FECHA_RELATIVA.test(fecha)) return { dia: null, fecha: null };
  return { dia: diaDeFecha(fecha, hoy), fecha };
}

/**
 * Los datos de una propuesta de reserva: cada servicio a su hora (la del
 * primero más lo que empieza después), sus importes y el total.
 */
function datosDePropuesta(p: PropuestaGuardada): DatosDeReserva {
  const tramos = Array.isArray(p.tramos) ? p.tramos : [];
  const primero = Date.parse(tramos[0]?.inicio ?? '');
  const desde = minutosDeHHmm(p.hora);
  const citas = tramos.flatMap((t) => {
    const minutos =
      desde + Math.round((Date.parse(t?.inicio ?? '') - primero) / 60_000);
    return typeof t?.servicio === 'string' && Number.isFinite(minutos)
      ? [{ servicio: t.servicio, hora: hhmm(minutos) }]
      : [];
  });
  const importes = tramos
    .map((t) => t?.importe)
    .filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  const total =
    typeof p.total === 'number' && Number.isFinite(p.total) ? p.total : null;
  return {
    citas,
    importes: total === null ? importes : [...importes, total],
    total: null,
    ...(total !== null
      ? {
          precio: {
            importe: total,
            moneda:
              textoSiHay(p.moneda) ?? textoSiHay(tramos[0]?.moneda) ?? 'EUR',
          },
        }
      : {}),
    dia: esDiaValido(p.dia) ? p.dia : null,
    fecha: null,
    sede: textoSiHay(p.sede),
  };
}

/**
 * Los datos de una reserva hecha o de una cita cancelada (su tarjeta).
 * `deAhora`: la tarjeta es de esta respuesta (su «mañana» es mañana).
 */
function datosDeTarjeta(
  t: TarjetaConfirmada | TarjetaCancelada | null | undefined,
  hoy: string,
  deAhora = true,
): DatosDeReserva | null {
  if (t?.tipo === 'confirmada') {
    const citas = (Array.isArray(t.citas) ? t.citas : []).flatMap(citaDe);
    const total = textoSiHay(t.total);
    const precio = precioDeTotal(total);
    return {
      citas,
      /* Con varias citas la tarjeta solo trae el total: el importe de cada
         servicio no se sabe y no se mira. */
      importes: total && citas.length <= 1 ? importesEn(total) : [],
      total,
      ...(precio ? { precio } : {}),
      ...fechaDeTarjeta(textoSiHay(t.fecha), hoy, deAhora),
      sede: textoSiHay(t.sede),
    };
  }
  if (t?.tipo === 'cancelada') return datosDeCita(t.cita, hoy, deAhora);
  return null;
}

/** Los datos de una cita (la cancelada, la preparada para cancelar). */
function datosDeCita(
  c:
    | { servicio?: unknown; hora?: unknown; fecha?: unknown; sede?: unknown }
    | null
    | undefined,
  hoy: string,
  deAhora = true,
): DatosDeReserva | null {
  if (!c || typeof c !== 'object') return null;
  const fecha = textoSiHay(c.fecha);
  return {
    citas: citaDe(c),
    importes: [],
    total: null,
    ...(esDiaValido(fecha)
      ? { dia: fecha, fecha: null }
      : fechaDeTarjeta(fecha, hoy, deAhora)),
    sede: textoSiHay(c.sede),
  };
}

/** La cita de la memoria del chat con ese id (la que se va a cancelar). */
function citaDeLaMemoria(
  ctx: ContextoConversacion,
  id: number | undefined,
  hoy: string,
  sedes: string[],
): DatosDeReserva | null {
  const guardada = (Array.isArray(ctx.citas) ? ctx.citas : []).find(
    (c) => c?.id === id,
  );
  return guardada ? datosDeCitaGuardada(guardada.resumen, hoy, sedes) : null;
}

/** Sus citas consultadas (la tarjeta de mis_citas): sus servicios y sus horas. */
function datosDeSusCitas(tarjetas: TarjetaCitas[]): DatosDeReserva {
  return {
    citas: tarjetas.flatMap((t) =>
      (Array.isArray(t.citas) ? t.citas : []).flatMap(citaDe),
    ),
    importes: [],
    total: null,
    dia: null,
    fecha: null,
    sede: null,
  };
}

/** ¿Es la misma cita? El mismo servicio a la misma hora, el mismo día si se sabe. */
function mismaCita(a: DatosDeReserva, b: DatosDeReserva): boolean {
  if (a.dia && b.dia && a.dia !== b.dia) return false;
  return a.citas.some((x) =>
    b.citas.some(
      (y) =>
        x.hora === y.hora &&
        normalizarClave(x.servicio) === normalizarClave(y.servicio),
    ),
  );
}

/**
 * Lo reservado y lo cancelado en turnos anteriores (sus tarjetas, en
 * orden). Una reserva de varias citas cuenta entera y cita a cita; la que
 * luego se canceló (también la cancelada en esta respuesta) ya no cuenta.
 */
function lasHechas(
  tarjetas: Array<TarjetaConfirmada | TarjetaCancelada>,
  hoy: string,
  canceladaAhora: DatosDeReserva | null = null,
): { reservas: DatosDeReserva[]; cancelaciones: DatosDeReserva[] } {
  let reservas: Array<{ entera: DatosDeReserva; sueltas: DatosDeReserva[] }> =
    [];
  const cancelaciones: DatosDeReserva[] = [];
  const quitar = (cancelada: DatosDeReserva) => {
    reservas = reservas.map((r) => ({
      entera: r.entera,
      sueltas: r.sueltas.filter((s) => !mismaCita(s, cancelada)),
    }));
  };
  for (const t of tarjetas) {
    const datos = datosDeTarjeta(t, hoy, false);
    if (!datos) continue;
    if (t.tipo === 'cancelada') {
      cancelaciones.push(datos);
      quitar(datos);
      continue;
    }
    /* Cada cita de una reserva de varias, sin el total: es de todas. */
    reservas.push({
      entera: datos,
      sueltas:
        datos.citas.length > 1
          ? datos.citas.map((c) => ({
              citas: [c],
              importes: [],
              total: null,
              dia: datos.dia,
              fecha: datos.fecha,
              sede: datos.sede,
            }))
          : [datos],
    });
  }
  if (canceladaAhora) quitar(canceladaAhora);
  return {
    reservas: reservas.flatMap((r) =>
      r.sueltas.length === r.entera.citas.length
        ? r.sueltas.length > 1
          ? [r.entera, ...r.sueltas]
          : [r.entera]
        : r.sueltas,
    ),
    cancelaciones,
  };
}

/**
 * Las citas que de verdad tiene, una a una: las de la tarjeta de sus
 * citas, las de la memoria del chat (la última vez que se miraron, sin las
 * canceladas después) y la que sigue tras cancelar otra de su reserva.
 */
function citasConocidas(
  tarjetas: TarjetaCitas[],
  ctx: ContextoConversacion,
  sigue: CitaQueSigue | null,
  canceladas: Array<DatosDeReserva | null>,
  hoy: string,
  sedes: string[],
  /* el día en que se guardó la memoria: su «mañana» es desde ese día */
  diaDeLaMemoria: string,
): DatosDeReserva[] {
  const deTarjetas = tarjetas.flatMap((t) =>
    (Array.isArray(t.citas) ? t.citas : []).flatMap((c) => {
      const datos = datosDeCita(c, hoy);
      return datos ? [datos] : [];
    }),
  );
  const deMemoria = (Array.isArray(ctx.citas) ? ctx.citas : []).flatMap((c) => {
    const datos = datosDeCitaGuardada(c?.resumen, diaDeLaMemoria, sedes);
    return datos ? [datos] : [];
  });
  const deSigue: DatosDeReserva[] =
    sigue && typeof sigue.servicio === 'string'
      ? [
          {
            citas: citaDe(sigue),
            importes: [],
            total: null,
            dia: esDiaValido(sigue.dia) ? sigue.dia : null,
            fecha: null,
            sede: null,
          },
        ]
      : [];
  const quitadas = canceladas.filter((c): c is DatosDeReserva => !!c);
  return [...deTarjetas, ...deMemoria, ...deSigue].filter(
    (c) => c.citas.length > 0 && !quitadas.some((q) => mismaCita(c, q)),
  );
}

/** Los nombres de las sedes que salen en el chat: las de las tarjetas y las de la memoria. */
function sedesDelChat(
  tarjetas: Tarjeta[],
  ctx: ContextoConversacion,
): string[] {
  const lista = <T>(x: T[] | undefined): T[] => (Array.isArray(x) ? x : []);
  const nombres = tarjetas.flatMap((t): unknown[] => {
    switch (t.tipo) {
      case 'opciones':
        return lista(t.opciones).map((o) => o?.sede);
      case 'sede':
        return [t.nombre];
      case 'huecos':
      case 'resumen':
      case 'confirmada':
        return [t.sede];
      case 'cancelacion':
      case 'cancelada':
        return [t.cita?.sede];
      case 'citas':
        return lista(t.citas).map((c) => c?.sede);
      default:
        return [];
    }
  });
  return [
    ...new Set(
      [
        ...nombres,
        ctx.propuesta?.sede,
        ctx.propuesta?.cita?.sede,
        ...lista(ctx.opciones).map((o) => o?.sede),
        ...lista(ctx.huecos).map((h) => h?.sede),
        ctx.ultimaSede?.nombre,
        ctx.perfil?.ultimaVisita?.sede,
      ].filter((x): x is string => typeof x === 'string' && !!x.trim()),
    ),
  ];
}

/** Lo que se ha hecho alguna vez en este chat: reservar, cancelar o las dos. */
function hechoEnElChat(
  ctx: ContextoConversacion,
  hechasAntes: Array<TarjetaConfirmada | TarjetaCancelada> | undefined,
): Array<'RESERVA' | 'CANCELACION'> {
  const tipos = (Array.isArray(hechasAntes) ? hechasAntes : []).map((t) =>
    t?.tipo === 'cancelada' ? 'CANCELACION' : 'RESERVA',
  );
  if (ctx.ultimaEjecutada?.tipo) tipos.push(ctx.ultimaEjecutada.tipo);
  return [...new Set(tipos)];
}

/**
 * El día (YYYY-MM-DD, en su huso) del último mensaje que enseñó sus citas:
 * la memoria del chat las guarda con «hoy» o «mañana» de ese día. Si
 * no se sabe, null (se leen desde hoy).
 */
export function diaDeSusCitas(
  mensajes: Array<{ rol: string; tarjetas?: unknown; createdAt?: unknown }>,
  zona: string,
): string | null {
  for (let i = mensajes.length - 1; i >= 0; i--) {
    const m = mensajes[i];
    if (m.rol !== 'assistant' || !Array.isArray(m.tarjetas)) continue;
    const tarjetas = m.tarjetas as Array<{ tipo?: unknown }>;
    if (!tarjetas.some((t) => t?.tipo === 'citas')) continue;
    const cuando = m.createdAt;
    return cuando instanceof Date && !Number.isNaN(cuando.getTime())
      ? diaEnZona(cuando, zona)
      : null;
  }
  return null;
}

/**
 * Las tarjetas de lo reservado y lo cancelado en los mensajes del chat,
 * del más antiguo al más reciente.
 */
export function hechasEnMensajes(
  mensajes: Array<{ rol: string; tarjetas?: unknown }>,
): Array<TarjetaConfirmada | TarjetaCancelada> {
  const hechas: Array<TarjetaConfirmada | TarjetaCancelada> = [];
  for (const m of mensajes) {
    if (m.rol !== 'assistant' || !Array.isArray(m.tarjetas)) continue;
    for (const t of m.tarjetas as Array<{ tipo?: unknown }>) {
      if (t?.tipo === 'confirmada' || t?.tipo === 'cancelada') {
        hechas.push(t as TarjetaConfirmada | TarjetaCancelada);
      }
    }
  }
  return hechas;
}

/** Días que mira buscar_huecos como mucho de una vez (con margen). */
const MAX_DIAS_BUSCADOS = 31;

/**
 * Los días (YYYY-MM-DD) que miró una llamada a buscar_huecos: si encontró
 * huecos, del día pedido al día de esos huecos; si no, toda la ventana
 * que miró (14 días desde el pedido, o solo ese con solo_ese_dia). Con un
 * error, ninguno. Los días de después del de los huecos no cuentan:
 * otros_dias_con_hueco no dice cuáles se miraron.
 */
export function diasBuscados(
  args: Record<string, unknown>,
  datos: Record<string, unknown> | null | undefined,
  hoy: string,
): string[] {
  if (!datos || typeof datos !== 'object' || datos.error) return [];
  let desde: string | null = null;
  let hasta: string | null = null;
  /* El día del que partió la búsqueda lo dice la herramienta: puede no
     ser la fecha del modelo (se corrige al día que nombró la persona). */
  const pedido = esDiaValido(datos.dia_pedido) ? datos.dia_pedido : null;
  if (esDiaValido(datos.dia)) {
    hasta = datos.dia;
    desde =
      pedido ??
      (esDiaValido(datos.dia_pedido_sin_hueco)
        ? datos.dia_pedido_sin_hueco
        : datos.dia);
    if (desde > hasta) desde = hasta;
  } else if (Array.isArray(datos.huecos)) {
    const fecha =
      typeof args?.fecha === 'string' && args.fecha.trim() ? args.fecha : null;
    desde = pedido ?? (fecha ? resolverFecha(fecha, hoy) : hoy);
    hasta = desde
      ? sumarDias(desde, args?.solo_ese_dia === true ? 0 : 13)
      : null;
  }
  const dias: string[] = [];
  for (
    let dia = desde;
    dia && hasta && dia <= hasta && dias.length < MAX_DIAS_BUSCADOS;
    dia = sumarDias(dia, 1)
  ) {
    dias.push(dia);
  }
  return dias;
}

/**
 * Los precios que el chat ya enseña: los de las tarjetas de esta
 * respuesta, lo elegido (la propuesta, los huecos y las opciones de la
 * memoria) y lo elegido más cada extra ofrecido.
 */
function importesConocidos(
  tarjetas: Tarjeta[],
  ctx: ContextoConversacion,
  extras: number[],
): number[] {
  const sumar = (xs: number[]) =>
    Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100;
  /* Sin fiarse de la forma: un dato que falte nunca rompe el turno. */
  const lista = <T>(x: T[] | undefined): T[] => (Array.isArray(x) ? x : []);
  const leer = (precio: unknown) =>
    typeof precio === 'string' ? importesEn(precio) : [];
  const importesDe = (tramos: unknown) =>
    (Array.isArray(tramos) ? (tramos as Array<{ importe?: unknown }>) : [])
      .map((x) => x?.importe)
      .filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  const deTarjetas = tarjetas.flatMap((t) => {
    switch (t.tipo) {
      case 'opciones':
        return lista(t.opciones).flatMap((o) => leer(o.precio));
      case 'sede':
        return lista(t.servicios).flatMap((s) => leer(s.precio));
      case 'resumen':
        return [
          ...lista(t.lineas).flatMap((l) => leer(l.precio)),
          ...leer(t.total),
        ];
      case 'confirmada':
        return leer(t.total);
      default:
        return [];
    }
  });
  const p = ctx.propuesta;
  const elegidos = [
    ...(p?.tipo === 'RESERVA'
      ? [
          ...(typeof p.total === 'number' ? [p.total] : []),
          ...importesDe(p.tramos),
        ]
      : []),
    ...lista(ctx.huecos).flatMap((h) => {
      const suyos = importesDe(h?.tramos);
      return suyos.length > 1 ? [...suyos, sumar(suyos)] : suyos;
    }),
    ...lista(ctx.opciones).flatMap((o) => leer(o?.precio)),
  ];
  return [
    ...new Set([
      ...deTarjetas,
      ...elegidos,
      ...elegidos.flatMap((b) => extras.map((e) => sumar([b, e]))),
    ]),
  ];
}

/**
 * Los importes de los extras que el chat ofreció (su tarjeta) desde la
 * última reserva o cancelación hecha: respaldan que se vuelvan a ofrecer.
 * Los mensajes, del más antiguo al más reciente.
 */
export function extrasPendientes(
  mensajes: Array<{ rol: string; tarjetas?: unknown }>,
): number[] {
  let importes: number[] = [];
  for (const m of mensajes) {
    if (m.rol !== 'assistant' || !Array.isArray(m.tarjetas)) continue;
    for (const t of m.tarjetas as Array<{ tipo?: unknown; precio?: unknown }>) {
      if (t?.tipo === 'confirmada' || t?.tipo === 'cancelada') importes = [];
      else if (t?.tipo === 'extra' && typeof t.precio === 'string') {
        importes.push(...importesEn(t.precio));
      }
    }
  }
  return importes;
}

/**
 * Nota del idioma de ESTE mensaje, más fuerte que el historial y que el
 * idioma de la app: si escribe en inglés, se contesta en inglés.
 */
export function notaDeIdioma(idioma: Idioma): string {
  return idioma === 'en'
    ? 'IDIOMA DE ESTE MENSAJE: inglés. This message is in English: answer in English, even if earlier messages or the app are in Spanish.'
    : 'IDIOMA DE ESTE MENSAJE: español. Este mensaje está en español: contesta en español, aunque los mensajes anteriores o la app estén en inglés.';
}

/**
 * Nota para un toque en una tarjeta: su texto lo pone la app, en el idioma
 * de la app, así que no cambia el idioma en que se venía hablando.
 */
export function notaDeIdiomaDeToque(idioma: Idioma): string {
  return idioma === 'en'
    ? 'IDIOMA DE LA CONVERSACIÓN: inglés. The text of this message comes from a tap in the app, in the app language: keep answering in English.'
    : 'IDIOMA DE LA CONVERSACIÓN: español. El texto de este mensaje es un toque en la app y va en el idioma de la app: sigue contestando en español.';
}

/**
 * Nota para un mensaje escrito que no deja claro su idioma («ok», «10:30»):
 * sigue el idioma en que se venía hablando, como un toque.
 */
export function notaDeIdiomaSinClaro(idioma: Idioma): string {
  return idioma === 'en'
    ? 'IDIOMA DE LA CONVERSACIÓN: inglés. This message does not show its language clearly: keep answering in English, the language of the conversation.'
    : 'IDIOMA DE LA CONVERSACIÓN: español. Este mensaje no deja claro su idioma: sigue contestando en español, el idioma de la conversación.';
}

/**
 * ¿Está escrito en otro idioma, ni español ni inglés? Con letras de otra
 * escritura (ruso, árabe, chino…), con palabras que solo son del
 * portugués, el francés, el italiano, el alemán o el neerlandés (comparten
 * tantas con el español que contarlas no basta: «Olá, quero marcar um
 * corte», «Je voudrais un rendez-vous de coiffure»), o con cinco palabras
 * o más, menos de una de cada cuatro conocidas y ninguna que diga si es
 * español o inglés. Un «ok», un «10:30» o un nombre suelto, no; tampoco
 * una lista de servicios o de marcas en español o en inglés («Quiero
 * balayage, keratina y botox capilar»).
 */
export function enOtroIdioma(texto: string | null | undefined): boolean {
  if (pareceEnPortugues(texto) || pareceDeOtroIdioma(texto)) return true;
  const limpio = (texto ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[’'`´]/g, '');
  /* Letras que no son de la a a la z: otra escritura (una «ß» suelta no basta). */
  if ((limpio.match(/[^\P{L}a-z]/gu) ?? []).length >= 4) return true;
  const palabras = limpio.split(/[^a-z]+/).filter((p) => p.length >= 2);
  if (palabras.length < 5) return false;
  const conocidas = palabras.filter((p) => idiomaDelTexto(p) !== null).length;
  if (conocidas * 4 >= palabras.length) return false;
  /* Pocas conocidas, pero las que hay dicen qué idioma es (el resto son
     nombres de servicios o de marcas): no es otro. */
  return idiomaDelTexto(texto) === null;
}

/**
 * La nota de idioma de este turno. Va al final de cada llamada al modelo
 * (también después de lo que devuelvan las herramientas, que está en
 * español): es lo último que lee antes de escribir.
 *  · escribió en otro idioma, ni español ni inglés («Bonjour, je
 *    voudrais…»): ninguna, para no pedirle que siga en español o en
 *    inglés (las instrucciones le dicen que conteste en el suyo);
 *  · escribió en un idioma claro: ese;
 *  · tocó una tarjeta o escribió algo corto o neutro sin idioma claro
 *    («ok», «10:30»): el de la conversación.
 * Sin idioma de la conversación, ninguna: el modelo sigue su mensaje.
 */
export function notaDeIdiomaDelTurno(p: {
  escrito: Idioma | null;
  toque: boolean;
  conversacion: Idioma | null;
  /** lo que escribió (null si fue un toque) */
  texto?: string | null;
}): string | null {
  if (!p.toque && enOtroIdioma(p.texto)) return null;
  if (p.escrito && !p.toque) return notaDeIdioma(p.escrito);
  if (!p.conversacion) return null;
  if (p.toque) return notaDeIdiomaDeToque(p.conversacion);
  return notaDeIdiomaSinClaro(p.conversacion);
}

/** «Sigue» dicho de cualquier forma, sobre una cita (no «todavía hay huecos» ni «if you still want»). */
const DICE_QUE_SIGUE =
  /\b(sigue|seguira|siguen|sigues teniendo|continua|continuan|continuara|se mantiene|mantiene|mantienes|mantenemos|mantengo|en pie|(?:todavia|aun) (?:(?:la|lo) (?:tienes|tiene|mantienes|conservas)|tienes (?:tu|tus|la|las|el|los)|esta|estan|queda|quedan|sigue|siguen)|(?:te espera|te esperamos|la tienes|la mantienes) igualmente|conservas|se queda|sin cambios|intact[ao]|como estaba|como antes|no la he tocado|no lo he tocado|no se ha tocado|still (?:on|booked|scheduled|reserved|active|confirmed|stands|standing|there|in place|valid|happening|going ahead|set|have|has|got)|(?:is|are|remains?|stays?) still|remains?|stays|is kept|kept|you keep|unchanged|untouched|as before|as it was|in place)\b/;
/** Que se canceló (no «¿quieres que la cancele?» ni «puedo cancelarla»). */
const DICE_QUE_SE_CANCELO =
  /\b(cancelad[ao]s?|anulad[ao]s?|(?:he|hemos|has|ha|han|se ha|se han) (?:cancelado|anulado)|se (?:cancelo|anulo)|(?<!\bque (?:te |se |la |lo |le )*)cancele|cancelled|canceled|removed|deleted)\b/;
/** Lo que separa dos afirmaciones de una frase: «…cancelado, pero la manicura sigue». */
const OTRA_AFIRMACION =
  /;|¿|¡|\b(?:pero|aunque|mientras que|but|although|while)\b/;

/**
 * ¿Dice ya el texto que la otra cita sigue? Su hora o su servicio y
 * «sigue» dicho de cualquier forma («continúa reservada», «la mantienes»,
 * «sigue en pie», «todavía está reservada», «no la he tocado», «is still
 * on», «remains booked»), en la misma frase y sin decir en ella que se
 * canceló: «He cancelado el corte y la manicura de las 10:30. Todavía
 * puedes reservar otra» no lo dice. Entonces solo falta ofrecer
 * cancelarla, si no lo ofrece ya.
 */
export function yaDiceQueSigue(
  texto: string,
  cita: CitaQueSigue,
): { sigue: boolean; ofrece: boolean } {
  const t = normalizarClave(texto);
  const sinCero = cita.hora.replace(/^0/, '');
  const suHora = new RegExp(`(^|[^0-9])(${cita.hora}|${sinCero})\\b`);
  const servicio = normalizarTexto(
    typeof cita.servicio === 'string' ? cita.servicio : '',
  );
  const tipos = serviciosEn(servicio);
  const suServicio = (frase: string) =>
    (!!servicio && frase.includes(servicio)) ||
    serviciosEn(normalizarTexto(frase)).some((s) => tipos.includes(s));
  const sigue = t
    .split(/(?<=[.!?])\s+|\n+/)
    .flatMap((frase) => frase.split(OTRA_AFIRMACION))
    .some(
      (trozo) =>
        (suHora.test(trozo) || suServicio(trozo)) &&
        DICE_QUE_SIGUE.test(trozo) &&
        !DICE_QUE_SE_CANCELO.test(trozo),
    );
  const ofrece =
    /\b(si quieres|quieres que|te la cancelo|la cancelo|cancelo tambien|if you want|want me to|would you like|shall i|i can cancel)\b/.test(
      t,
    );
  return { sigue, ofrece };
}

/** El idioma en que se viene hablando: el de la última respuesta clara. */
function idiomaDeLaConversacion(
  mensajes: Array<{ rol: string; texto: string | null }>,
): Idioma | null {
  for (let i = mensajes.length - 1; i >= 0; i--) {
    const m = mensajes[i];
    if (m.rol !== 'assistant' || !m.texto) continue;
    const idioma = idiomaClaro(m.texto);
    if (idioma) return idioma;
  }
  return null;
}

/** Lo que se apunta en el mensaje de un Confirmar repetido (no gasta el tope). */
export const CONFIRMAR_REPETIDO = 'repetido: no cuenta para el tope del día';

/** ¿Hizo algo un confirmar? (su tarjeta de reserva o de cancelación) */
const confirmarHizoAlgo = (tarjetas: Tarjeta[]) =>
  tarjetas.some((x) => x.tipo === 'confirmada' || x.tipo === 'cancelada');

/** ¿Dice ya el texto que algo no se pudo hacer? («no he podido», «couldn't») */
export function diceQueNoSalio(texto: string): boolean {
  return /\b(no (he|hemos|se ha) podido|no (pude|pudimos|se pudo)|no (fue|ha sido) posible|couldnt|could not|wasnt able|was not able|werent able|unable to)\b/.test(
    normalizarTexto(texto),
  );
}

/**
 * Texto de un turno cortado por tiempo. Encima de una reserva o una
 * cancelación hecha, primero se dice que está hecha (nunca un texto que
 * suene a fallo). Si el Confirmar del botón no salió, se dice. Si no,
 * el cierre fijo.
 */
export function textoDeCorte(
  tarjetas: Tarjeta[],
  idioma: Idioma,
  confirmarFallido: PropuestaGuardada['tipo'] | null,
): string {
  const tipos = new Set(tarjetas.map((t) => t.tipo));
  if (tipos.has('confirmada') || tipos.has('cancelada')) {
    return `${textoDeRespaldo(tarjetas, idioma)} ${textoSiFaltaAlgo(idioma)}`;
  }
  if (confirmarFallido) return textoConfirmarFallido(confirmarFallido, idioma);
  return textoTurnoLargo(idioma);
}

/**
 * Filtro «el contexto guardado sigue siendo exactamente el que se leyó»
 * (igualdad de jsonb). Hay que pasarle el valor tal y como vino de la
 * base de datos, no el ya normalizado por leerContexto.
 */
function mismoContexto(
  leido: Prisma.JsonValue,
): Prisma.AsistenteConversacionWhereInput['contexto'] {
  return leido === null
    ? { equals: Prisma.AnyNull }
    : { equals: leido as Prisma.InputJsonValue };
}

/** Una tarjeta por tipo (la última), salvo los botones, y en orden fijo. */
export function ordenarTarjetas(tarjetas: Tarjeta[]): Tarjeta[] {
  const ultimas = new Map<string, Tarjeta>();
  const acciones: Tarjeta[] = [];
  for (const t of tarjetas) {
    if (t.tipo === 'accion') acciones.push(t);
    else ultimas.set(t.tipo, t);
  }
  /* Una propuesta ya ejecutada no se vuelve a enseñar. */
  if (ultimas.has('confirmada')) ultimas.delete('resumen');
  if (ultimas.has('cancelada')) ultimas.delete('cancelacion');
  return [...ultimas.values(), ...acciones].sort((a, b) => ORDEN_TARJETAS.indexOf(a.tipo) - ORDEN_TARJETAS.indexOf(b.tipo));
}

@Injectable()
export class AsistenteBookmyService {
  private readonly logger = new Logger(AsistenteBookmyService.name);
  private categorias: { nombres: string[]; hasta: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AsistenteConfigService,
    private readonly perfil: PerfilClienteService,
    private readonly herramientas: HerramientasService,
    private readonly anthropic: AnthropicProvider,
    private readonly openai: OpenAiProvider,
    private readonly filtro: FiltroDeTemaService,
  ) {}

  /**
   * Siempre false: ya no hay modo prueba (el superadmin no chatea), y
   * reservar y cancelar ya no saben simular: no se puede volver a encender
   * sin rehacer la simulación. Se queda la tubería (modoPrueba, canal
   * PRUEBA, `prueba` de las tarjetas) porque la app sigue recibiendo
   * `modoPrueba: false` y las conversaciones de prueba viejas se ven en el
   * historial hasta que caducan. Para los roles sin acceso lanza el 403, en
   * el idioma de su cuenta, sin escribir nada ni tocar las conversaciones.
   */
  private async modoPrueba(sesion: AuthenticatedUser): Promise<boolean> {
    if (!accesoAsistente(sesion.role)) {
      const idioma = await this.idiomaDeCuenta(sesion.userId);
      throw new ForbiddenException(textoSoloClientes(idioma));
    }
    return false;
  }

  /**
   * Idioma de la cuenta (user_data.idioma), para los textos que salen
   * antes de tener el perfil. Si no se puede leer, español.
   */
  private idiomaDeCuenta(userId: number): Promise<Idioma> {
    return idiomaDeCuenta(this.prisma, userId);
  }

  /**
   * Categorías que hay hoy en Bookmy, para que el modelo sepa que no es
   * solo de belleza. Se guardan 10 minutos: una categoría nueva aparece
   * sola, sin tocar código. Si no se pueden leer, sigue sin ellas.
   */
  private async categoriasDisponibles(): Promise<string[]> {
    const ahora = Date.now();
    if (this.categorias && this.categorias.hasta > ahora) {
      return this.categorias.nombres;
    }
    try {
      const filas = await this.prisma.categoryTranslation.findMany({
        where: { language: 'es' },
        select: { name: true },
        orderBy: { name: 'asc' },
      });
      const nombres = [
        ...new Set(filas.map((f) => f.name.trim()).filter(Boolean)),
      ];
      this.categorias = { nombres, hasta: ahora + CATEGORIAS_VIGENTES_MS };
      return nombres;
    } catch (e) {
      this.logger.warn(
        `Asistente Bookmy: no se pudieron leer las categorías: ${e instanceof Error ? e.message : String(e)}`,
      );
      return this.categorias?.nombres ?? [];
    }
  }

  /**
   * El nombre de la sede de su profesional habitual, para la nota del
   * turno (su profesional_id solo vale allí). Si su última visita fue en
   * esa sede, la nota ya lo sabe; si no se puede leer, va su sede_id.
   */
  private async sedeDelHabitual(perfil: PerfilCliente): Promise<string | null> {
    const h = perfil.profesionalHabitual;
    if (!h) return null;
    if (perfil.ultimaVisita?.sedeId === h.sedeId) return perfil.ultimaVisita.sede;
    try {
      const sede = await this.prisma.sede.findUnique({
        where: { id: h.sedeId },
        select: { nombre: true },
      });
      return sede?.nombre ?? null;
    } catch (e) {
      this.logger.warn(
        `Asistente Bookmy: no se pudo leer la sede ${h.sedeId} del profesional habitual: ${e instanceof Error ? e.message : String(e)}`,
      );
      return null;
    }
  }

  private proveedor(): LlmProvider {
    return this.config.proveedor().nombre === 'anthropic' ? this.anthropic : this.openai;
  }

  /** Saludo y botones en el idioma de su cuenta (si siguen siendo los de fábrica). */
  async estado(sesion: AuthenticatedUser): Promise<EstadoAsistente> {
    const idioma = await this.idiomaDeCuenta(sesion.userId);
    if (!accesoAsistente(sesion.role))
      return this.config.estadoSoloClientes(idioma);
    return this.config.estadoPara(sesion.userId, idioma);
  }

  async guardarPreferencia(sesion: AuthenticatedUser, activo: boolean): Promise<EstadoAsistente> {
    await this.modoPrueba(sesion); // 403 si su rol no puede usar el asistente
    await this.config.guardarPreferencia(sesion.userId, activo);
    return this.config.estadoPara(
      sesion.userId,
      await this.idiomaDeCuenta(sesion.userId),
    );
  }

  private visible(m: { id: number; rol: string; texto: string | null; tarjetas: Prisma.JsonValue; createdAt: Date }): MensajeVisible {
    return {
      id: m.id,
      rol: m.rol === 'user' ? 'user' : 'assistant',
      texto: m.texto,
      tarjetas: Array.isArray(m.tarjetas) ? (m.tarjetas as unknown as Tarjeta[]) : [],
      createdAt: m.createdAt.toISOString(),
    };
  }

  /** La conversación abierta del usuario, para pintar el chat al abrirlo. */
  async conversacionActual(sesion: AuthenticatedUser) {
    const modoPrueba = await this.modoPrueba(sesion);
    const canal = modoPrueba ? 'PRUEBA' : 'APP';
    const conv = await this.prisma.asistenteConversacion.findFirst({
      where: { userId: sesion.userId, canal, abierta: true },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        mensajes: {
          orderBy: { id: 'desc' },
          take: 60,
          select: { id: true, rol: true, texto: true, tarjetas: true, createdAt: true },
        },
      },
    });
    return {
      conversacionId: conv?.id ?? null,
      mensajes: conv ? conv.mensajes.reverse().map((m) => this.visible(m)) : [],
      modoPrueba,
    };
  }

  /** Cierra la conversación abierta: el siguiente mensaje empieza otra. */
  async nuevaConversacion(sesion: AuthenticatedUser) {
    const canal = (await this.modoPrueba(sesion)) ? 'PRUEBA' : 'APP';
    await this.prisma.asistenteConversacion.updateMany({
      where: { userId: sesion.userId, canal, abierta: true },
      data: { abierta: false },
    });
    return { ok: true };
  }

  private async conversacionPara(sesion: AuthenticatedUser, canal: string, id?: string) {
    if (id) {
      const existente = await this.prisma.asistenteConversacion.findFirst({
        where: { id, userId: sesion.userId, canal, abierta: true },
        select: { id: true, turnos: true, contexto: true, mensajes: { select: { id: true }, take: 1 } },
      });
      if (existente) return { ...existente, nueva: existente.mensajes.length === 0 };
    }
    await this.prisma.asistenteConversacion.updateMany({
      where: { userId: sesion.userId, canal, abierta: true },
      data: { abierta: false },
    });
    const creada = await this.prisma.asistenteConversacion.create({
      data: { userId: sesion.userId, canal, contexto: contextoVacio() as unknown as Prisma.InputJsonValue },
      select: { id: true, turnos: true, contexto: true },
    });
    return { ...creada, nueva: true };
  }

  async chat(sesion: AuthenticatedUser, dto: ChatAsistenteDto): Promise<RespuestaChat> {
    const inicio = Date.now();
    const modoPrueba = await this.modoPrueba(sesion);
    const config = await this.config.obtener();
    const canal = modoPrueba ? 'PRUEBA' : 'APP';

    /* Apagado para la plataforma o para él: 403. (modoPrueba ya es
       siempre false; ver modoPrueba().) */
    if (!modoPrueba) {
      if (!config.activo) {
        throw new ForbiddenException(
          textoApagado('plataforma', await this.idiomaDeCuenta(sesion.userId)),
        );
      }
      if (!(await this.config.preferencia(sesion.userId))) {
        throw new ForbiddenException(
          textoApagado('usuario', await this.idiomaDeCuenta(sesion.userId)),
        );
      }
    }

    const conv = await this.conversacionPara(sesion, canal, dto.conversacionId);
    const ctx: MemoriaConversacion = leerContexto(conv.contexto);
    const turno = await this.tomarTurno(
      conv.id,
      conv.turnos,
      conv.contexto,
      ctx,
    );
    try {
      return await this.responderTurno({
        sesion,
        dto,
        config,
        conv,
        ctx,
        turno,
        modoPrueba,
        inicio,
      });
    } catch (e) {
      await this.soltarTurno(conv.id, turno);
      throw e;
    }
  }

  /**
   * Un turno a la vez por conversación. Se reclama con un cerrojo
   * optimista: solo gana quien leyó los `turnos` y el `contexto` que
   * siguen guardados. Así un turno nuevo nunca pisa con una copia vieja
   * lo que otro escribió después de leerla (por ejemplo, una propuesta
   * que gastó un turno que se pasó de su marca). Deja en el contexto una
   * marca con caducidad: mientras dure, otro mensaje de la misma
   * conversación recibe 409. Si el proceso muere a mitad de turno, la
   * marca caduca sola y la conversación no se queda bloqueada.
   */
  private async tomarTurno(
    convId: string,
    turnos: number,
    leido: Prisma.JsonValue,
    ctx: ContextoConversacion,
  ): Promise<number> {
    const ocupado = () =>
      new ConflictException(textoTurnoOcupado(ctx.perfil?.idioma ?? 'es'));
    const marca = ctx.enCurso;
    if (
      marca &&
      marca.turno === turnos &&
      Date.parse(marca.hasta) > Date.now()
    ) {
      throw ocupado();
    }
    const turno = turnos + 1;
    ctx.enCurso = {
      turno,
      hasta: new Date(Date.now() + CERROJO_TURNO_MS).toISOString(),
    };
    const { count } = await this.prisma.asistenteConversacion.updateMany({
      where: { id: convId, turnos, contexto: mismoContexto(leido) },
      data: {
        turnos: turno,
        contexto: ctx as unknown as Prisma.InputJsonValue,
      },
    });
    if (count === 0) throw ocupado();
    return turno;
  }

  /** Guarda la memoria a mitad de turno sin soltarlo. Falla si el turno ya no es suyo. */
  private async guardarContexto(
    convId: string,
    turno: number,
    ctx: ContextoConversacion,
  ): Promise<void> {
    const { count } = await this.prisma.asistenteConversacion.updateMany({
      where: { id: convId, turnos: turno },
      data: { contexto: ctx as unknown as Prisma.InputJsonValue },
    });
    if (count === 0) {
      throw new Error(
        `El turno ${turno} de la conversación ${convId} ya no está activo.`,
      );
    }
  }

  /**
   * Si el turno falla a mitad, lo suelta para que el siguiente mensaje no
   * espere. Solo quita la marca de lo que ya está guardado: lo que el
   * turno cambió en memoria (una propuesta, huecos, opciones…) no llegó a
   * enseñarse y se descarta, para que nada se pueda confirmar sin que el
   * usuario lo haya visto. Lo que sí se guardó a mitad de turno (la
   * propuesta que gastó confirmar) se queda como está. Si ni eso se puede
   * guardar, la marca caduca sola.
   */
  private async soltarTurno(convId: string, turno: number): Promise<void> {
    try {
      const fila = await this.prisma.asistenteConversacion.findFirst({
        where: { id: convId, turnos: turno },
        select: { contexto: true },
      });
      /* Sin fila, otro turno ya la reclamó: no hay nada que soltar. */
      if (!fila) return;
      const guardado = leerContexto(fila.contexto);
      if (guardado.enCurso?.turno !== turno) return;
      guardado.enCurso = null;
      await this.prisma.asistenteConversacion.updateMany({
        where: {
          id: convId,
          turnos: turno,
          contexto: mismoContexto(fila.contexto),
        },
        data: { contexto: guardado as unknown as Prisma.InputJsonValue },
      });
    } catch (e) {
      this.logger.error(
        `Asistente Bookmy: no se pudo soltar el turno ${turno} (conversación ${convId}): ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /** El turno ya es suyo: guarda el mensaje, mira los topes y habla con el modelo. */
  private async responderTurno(t: {
    sesion: AuthenticatedUser;
    dto: ChatAsistenteDto;
    config: AsistenteBookmyConfig;
    conv: { id: string };
    ctx: MemoriaConversacion;
    turno: number;
    modoPrueba: boolean;
    /** Date.now() al llegar el mensaje */
    inicio: number;
  }): Promise<RespuestaChat> {
    const { sesion, dto, config, conv, ctx, turno, modoPrueba } = t;
    const recibido = dto.texto.trim();
    const delToque = textosDelToque(dto.accion, ctx);
    const texto =
      !delToque || Object.values(delToque).includes(recibido)
        ? recibido
        : delToque[idiomaDelTexto(recibido) ?? ctx.perfil?.idioma ?? 'es'];

    /* Otra vez el Confirmar de algo que ya se hizo (un doble toque o el
       botón de una tarjeta vieja): se contesta más abajo sin el modelo y
       sin volver a reservar ni cancelar, y no gasta el tope del día. */
    const ref = dto.accion?.tipo === 'confirmar' ? dto.accion.ref : undefined;
    const repetida =
      ref && ctx.propuesta?.ref !== ref && ctx.ultimaEjecutada?.ref === ref
        ? ctx.ultimaEjecutada
        : null;

    /* El mensaje del usuario se guarda siempre, conteste o no el modelo.
       El Confirmar repetido va marcado: los topes no lo cuentan. */
    const mensajeUsuario = await this.prisma.asistenteMensaje.create({
      data: {
        conversacionId: conv.id,
        rol: 'user',
        texto,
        ...(repetida
          ? {
              herramientas: [
                { herramienta: 'confirmar (botón)', resumen: CONFIRMAR_REPETIDO },
              ] as unknown as Prisma.InputJsonValue,
            }
          : {}),
      },
      select: { id: true },
    });

    /* Topes del día (UTC). El del usuario cuenta sus mensajes en todos
       los canales; el de toda la plataforma, los de la app y los del
       panel de los negocios (APP + NEGOCIO, no las pruebas viejas). No
       cuentan los Confirmar repetidos (los únicos mensajes del usuario
       que llevan herramientas). */
    const hoy = inicioDelDiaUtc();
    const cuentan = {
      rol: 'user',
      createdAt: { gte: hoy },
      herramientas: { equals: Prisma.DbNull },
    };
    const [delUsuarioHoy, globalHoy] = await Promise.all([
      this.prisma.asistenteMensaje.count({
        where: { ...cuentan, conversacion: { is: { userId: sesion.userId } } },
      }),
      modoPrueba
        ? Promise.resolve(0)
        : this.prisma.asistenteMensaje.count({
            where: {
              ...cuentan,
              conversacion: { is: { canal: { in: ['APP', 'NEGOCIO'] } } },
            },
          }),
    ]);
    const restantesHoy = Math.max(0, config.topeUsuarioDia - delUsuarioHoy);
    /* Los textos fijos del mensaje van en el idioma en que escribe, si se
       ve claro (como contesta el modelo); si no, en el último en que
       escribió claro; si no, en el de su app: el del perfil guardado o,
       antes de tenerlo, el de la cuenta. El texto de un toque en una
       tarjeta lo pone la app (en el idioma de la app): no dice en qué
       idioma escribe. En el historial no se distingue un toque de lo
       escrito (solo se guarda el texto): por eso la memoria apunta el
       idioma del último mensaje escrito claro. Un mensaje en otro idioma
       no dice ninguno de los dos: «un» y «de» no hacen español a «Je
       voudrais un rendez-vous de…». */
    const idiomaEscrito =
      dto.accion || enOtroIdioma(texto) ? null : idiomaClaro(texto);
    if (idiomaEscrito) ctx.idiomaEscrito = idiomaEscrito;
    const idiomaInicial = async () =>
      idiomaEscrito ??
      ctx.idiomaEscrito ??
      ctx.perfil?.idioma ??
      (await this.idiomaDeCuenta(sesion.userId));

    /* El Confirmar repetido: la tarjeta de lo que se hizo, sin el modelo. */
    if (repetida) {
      return this.responder({
        convId: conv.id,
        turno,
        ctx,
        texto: textoYaHecha(repetida.tipo, await idiomaInicial()),
        tarjetas: [repetida.tarjeta],
        restantesHoy,
        modoPrueba,
        error: false,
        herramientas: [
          {
            herramienta: 'confirmar (botón)',
            resumen: `${repetida.ref}: ya estaba hecha, no se repite`,
          },
        ],
      });
    }

    const sobreTopeUsuario = delUsuarioHoy > config.topeUsuarioDia;
    if (sobreTopeUsuario || globalHoy > config.topeDiario) {
      const idioma = await idiomaInicial();
      const aviso = sobreTopeUsuario
        ? textoTopeUsuario(idioma)
        : textoTopeGlobal(idioma);
      return this.responder({ convId: conv.id, turno, ctx, texto: aviso, tarjetas: [], restantesHoy, modoPrueba, error: false });
    }

    /* Perfil del cliente (nombre, visitas, habitual…), refrescado cada
       media hora. La ubicación que mande la app se aplica siempre, y las
       citas que tiene por delante se cuentan en cada turno (cambian a
       menudo, también en este mismo chat). */
    const caducado = !ctx.perfil || Date.now() - new Date(ctx.perfil.calculadoEn).getTime() > PERFIL_VIGENTE_MS;
    if (caducado) {
      ctx.perfil = await this.perfil.calcularPerfil(sesion.userId, dto.ubicacion ?? null);
    } else if (ctx.perfil) {
      if (dto.ubicacion) {
        ctx.perfil.lat = dto.ubicacion.lat;
        ctx.perfil.lng = dto.ubicacion.lng;
      }
      ctx.perfil.proximas = await this.perfil.contarProximas(sesion.userId);
    }
    const perfil = ctx.perfil!;
    let idioma = idiomaEscrito ?? ctx.idiomaEscrito ?? perfil.idioma;

    const proveedor = this.config.proveedor();
    if (!proveedor.claveConfigurada) {
      this.logger.warn('Asistente Bookmy sin proveedor de IA configurado (falta ANTHROPIC_API_KEY u OPENAI_API_KEY).');
      return this.responder({
        convId: conv.id,
        turno,
        ctx,
        texto: textoSinModelo(idioma),
        tarjetas: [],
        restantesHoy,
        modoPrueba,
        error: true,
      });
    }

    /* Historial: el texto de los turnos anteriores (sin el mensaje de ahora). */
    const anteriores = (
      await this.prisma.asistenteMensaje.findMany({
        where: { conversacionId: conv.id, id: { lt: mensajeUsuario.id } },
        orderBy: { id: 'desc' },
        take: 24,
        select: { rol: true, texto: true, tarjetas: true, createdAt: true },
      })
    ).reverse();
    const dicho = anteriores
      .filter((m) => m.texto)
      .map((m) => ({ rol: m.rol === 'user' ? ('user' as const) : ('assistant' as const), texto: m.texto! }));
    /* Lo que cortó el filtro de tema no vuelve al modelo. */
    const deBookmy = sinLoFueraDeTema(dicho, (m) => m);
    const historial = recortarHistorial(deBookmy);
    const antesParaElFiltro = loQueVeElFiltro(dicho, historial);
    /* Un toque, o un mensaje sin idioma claro («ok»), sigue en el idioma
       en que se venía hablando: el último en que escribió claro o, si no
       se sabe, el de la última respuesta clara. */
    const idiomaConversacion =
      ctx.idiomaEscrito ?? idiomaDeLaConversacion(anteriores);
    if (!idiomaEscrito && idiomaConversacion) idioma = idiomaConversacion;
    /* Va al final de cada llamada al modelo, no en el historial: así es lo
       último que lee también después de las herramientas. */
    const notaIdioma = notaDeIdiomaDelTurno({
      escrito: idiomaEscrito,
      toque: !!dto.accion,
      conversacion: idiomaConversacion,
      texto: dto.accion ? null : texto,
    });
    const conNotaDeIdioma = (
      lista: AssistantMessageDto[],
    ): AssistantMessageDto[] =>
      notaIdioma
        ? [...lista, { role: 'system', content: notaIdioma }]
        : [...lista];

    const categorias = await this.categoriasDisponibles();
    const pista = pistaDeAccion(dto);
    /* Para la nota del turno y para el filtro (dónde trabaja la habitual). */
    const sedeDelHabitual = await this.sedeDelHabitual(perfil);
    const mensajes: AssistantMessageDto[] = [
      {
        role: 'system',
        content: instruccionesAsistente(config.nombre, categorias),
      },
      {
        role: 'system',
        content: notaDeContexto(ctx, {
          ahora: new Date(),
          zona: perfil.zona,
          modoPrueba,
          indicaciones: config.indicaciones,
          sedeDelHabitual,
        }),
      },
      ...historial.map<AssistantMessageDto>((m) => ({
        role: m.rol,
        content: m.texto,
      })),
      { role: 'user', content: pista ? `${texto}\n\n${pista}` : texto },
    ];

    const turnoHerramientas: TurnoHerramientas = {
      ctx,
      sesion,
      conversacionId: conv.id,
      turno,
      modoPrueba,
      idioma: perfil.idioma,
      zona: perfil.zona,
      confirmadaConBoton: null,
      huecoElegido:
        dto.accion?.tipo === 'elegir_hueco' ? (dto.accion.ref ?? null) : null,
      /* buscar_huecos mira el día que nombra lo que escribió (no un toque) */
      mensaje: dto.accion ? null : texto,
      /* y, si un profesional_id no lo hace, a quién nombró antes */
      mensajesAnteriores: deBookmy
        .filter((m) => m.rol === 'user' && m.texto.trim())
        .map((m) => m.texto)
        .reverse()
        .slice(0, 3),
      categorias,
      busquedasVacias: [],
      guardarContexto: () => this.guardarContexto(conv.id, turno, ctx),
    };
    /* La otra cita de una reserva con extra que sigue tras cancelar una. */
    let sigueReservada: CitaQueSigue | null = null;

    const tarjetas: Tarjeta[] = [];
    const usadas: Array<{ herramienta: string; resumen: string }> = [];
    let citasCreadas = 0;

    /* Botón Confirmar: la escritura la decide el usuario con el dedo, no
       el modelo. Se ejecuta aquí y el modelo solo redacta la respuesta. */
    let confirmarFallido: PropuestaGuardada['tipo'] | null = null;
    if (dto.accion?.tipo === 'confirmar' && dto.accion.ref && ctx.propuesta?.ref === dto.accion.ref) {
      const tipoPropuesta = ctx.propuesta.tipo;
      turnoHerramientas.confirmadaConBoton = dto.accion.ref;
      const args = { propuesta: dto.accion.ref };
      const r = await this.herramientas.ejecutar('confirmar', args, turnoHerramientas);
      if (!confirmarHizoAlgo(r.tarjetas)) confirmarFallido = tipoPropuesta;
      if (r.sigueReservada) sigueReservada = r.sigueReservada;
      tarjetas.push(...r.tarjetas);
      usadas.push({ herramienta: 'confirmar (botón)', resumen: r.resumen });
      citasCreadas += r.citasCreadas ?? 0;
      const id = `boton_${turno}`;
      mensajes.push(
        { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'confirmar', arguments: JSON.stringify(args) } }] },
        { role: 'tool', tool_call_id: id, name: 'confirmar', content: JSON.stringify(r.datos) },
      );
    }

    let textoFinal: string | null = null;
    let ultimoTexto: string | null = null;
    let modelo: string | null = null;
    let fallo = false;
    let cortadoPorTiempo = false;
    let fueraDeTema = false;
    const tokens = { entrada: 0, salida: 0 };
    const sumarTokens = (gasto?: { entrada: number; salida: number }) => {
      tokens.entrada += gasto?.entrada ?? 0;
      tokens.salida += gasto?.salida ?? 0;
    };
    const opciones: LlmOpcionesChat = {
      modelo: this.config.modeloElegido(config),
      maxTokens: 700,
      cachearPrompt: true,
    };
    /* Lo que escribió pide una herramienta concreta: la primera llamada la
       usa sí o sí (herramientaObligada). Un «sí» a secas a la propuesta que
       acaba de ver: confirmar (que sigue comprobando su referencia). Añadir
       un servicio a la hora elegida: sugerir_extra. Preguntar por sus citas
       o cancelar una: mis_citas, para no contestar de memoria. */
    const ultimaRespuesta = [...anteriores]
      .reverse()
      .find((m) => m.rol === 'assistant');
    const posUltima = ultimaRespuesta
      ? anteriores.lastIndexOf(ultimaRespuesta)
      : -1;
    const mensajeAnterior =
      posUltima > 0 && anteriores[posUltima - 1]?.rol === 'user'
        ? anteriores[posUltima - 1].texto
        : null;
    /* La que esperaba su respuesta, antes de que el modelo prepare otra. */
    const propuestaAlEmpezar = ctx.propuesta;
    let obligada: string | null = herramientaObligada({
      texto,
      toque: !!dto.accion,
      ctx,
      anterior: ultimaRespuesta
        ? { texto: ultimaRespuesta.texto, tarjetas: ultimaRespuesta.tarjetas }
        : null,
      mensajeAnterior,
    });
    /* Un «sí» claro a la propuesta que acaba de ver (la misma regla que
       obliga a confirmar): solo con eso, o con el botón, confirmar
       reserva o cancela. Se guarda antes de que `obligada` se vacíe tras
       la primera llamada. */
    turnoHerramientas.siClaroPara =
      obligada === 'confirmar' ? (ctx.propuesta?.ref ?? null) : null;
    /* El filtro de tema mira todo lo demás: ese «sí» ya se sabe de qué va,
       y el texto de un toque lo ha puesto el servidor. */
    const seFiltra = obligada !== 'confirmar' && !delToque;
    /* Lo que pidió añadir, para sugerir_extra si el modelo no lo pasa.
       Con la memoria, como en herramientaObligada: el servicio que ya va
       a reservar («añade también un corte» con el corte preparado) no es
       un extra, y no se le pone. */
    const pedidoEscrito = dto.accion ? null : pideAnadir(texto, ctx);
    /* Ya se pidió al modelo que corrigiera un texto sin respaldo. */
    let revisado = false;
    /* confirmar se bloqueó en este turno por no haber un «sí» claro. */
    let confirmarBloqueado = false;
    /* Para la revisión: tocó un hueco, una opción o el extra (la
       propuesta de antes no respalda lo que se diga de lo nuevo) y si un
       confirmar no salió en este turno (lo de antes no respalda «está
       confirmada»). */
    const enEsteTurno = {
      eligioAlgoNuevo: ELECCIONES_NUEVAS.has(dto.accion?.tipo ?? ''),
      confirmarSinExito: confirmarFallido !== null,
      /* los días de los huecos que busque: el texto no los cambia de día */
      diasDeHuecos: [] as string[],
      /* los días que miró: de otro no puede decir que no hay huecos */
      diasBuscados: [] as string[],
      zona: perfil.zona,
      /* un extra ofrecido antes y aún sin contestar se puede repetir */
      extrasPendientes: extrasPendientes(anteriores),
      /* la otra cita de una reserva con extra que sigue tras cancelar una */
      sigueReservada,
      /* lo reservado y cancelado en turnos anteriores, con sus datos */
      hechasAntes: hechasEnMensajes(anteriores),
      /* el día en que se miraron sus citas: la memoria dice «mañana» desde ese día */
      diaDeSusCitas: diaDeSusCitas(anteriores, perfil.zona),
      /* de quién buscó huecos y quién no lo hace: lo que diga de ellos */
      profesionales: {
        conocidos: [] as string[],
        buscados: [] as string[],
        noLoHacen: [] as string[],
      },
      /* lo mismo de los turnos anteriores, y la sede de su habitual */
      profesionalesAntes: ctx.profesionalesVistos ?? null,
      sedeDelHabitual,
      /* los servicios de la última tarjeta de huecos, por sus tramos */
      serviciosDeLosHuecos: null as string[] | null,
      cuenta: !dto.accion && pideUnaCuenta(texto),
      /* «Escríbele a mi marido…»: lo de dentro no lo dice el asistente */
      encargo: dto.accion
        ? null
        : encargoDeMensaje({
            canal: 'cliente',
            texto,
            anterior: ultimaRespuesta?.texto,
            suNombre: perfil.nombre,
          }),
    };

    /** La propuesta que enseñó la última respuesta, otra vez con su tarjeta. */
    const laPendiente = (conLoDeDelante?: (pregunta: string) => string) =>
      ensenaLaPropuesta(ultimaRespuesta, ctx.propuesta)
        ? preguntaConSuTarjeta({
            ctx,
            tarjetas: [],
            anteriores,
            respaldo: respaldoDelTurno([], ctx, enEsteTurno),
            idioma,
            idiomaDeLaApp: perfil.idioma,
            modoPrueba,
            conLoDeDelante,
          })
        : null;

    /* Justo detrás de un «no» del filtro, un «vale» o un «hazlo» puede ir por
       lo que no se le contestó: se le vuelve a preguntar, sin el modelo. Con
       un «sí», con el verbo de la propuesta o con el botón, adelante. */
    if (
      obligada === 'confirmar' &&
      ctx.propuesta &&
      esTextoFueraDeTema(ultimaRespuesta?.texto) &&
      !diceSiOSuVerbo(texto, ctx.propuesta.tipo)
    ) {
      const pregunta = laPendiente();
      if (pregunta) {
        return this.responder({
          convId: conv.id,
          turno,
          ctx,
          texto: pregunta.texto,
          tarjetas: [pregunta.tarjeta],
          restantesHoy,
          modoPrueba,
          error: false,
          herramientas: [
            {
              herramienta: 'revisión',
              resumen:
                'un «vale» detrás de un «no» del filtro: vuelve a preguntar',
            },
          ],
          modelo,
          tokens,
        });
      }
    }

    try {
      for (let vuelta = 1; vuelta <= MAX_VUELTAS; vuelta++) {
        /* Sin tiempo para otra llamada: se cierra con lo que ya hay. */
        if (Date.now() - t.inicio > PRESUPUESTO_TURNO_MS) {
          cortadoPorTiempo = true;
          this.logger.warn(
            `Asistente Bookmy: turno cortado por tiempo tras ${vuelta - 1} llamadas al modelo (conversación ${conv.id}).`,
          );
          break;
        }
        /* Las herramientas van siempre: Anthropic rechaza una conversación
           con tool_use si la petición no las declara. */
        const llamada = this.proveedor().chat(
          conNotaDeIdioma(mensajes),
          HERRAMIENTAS_ASISTENTE,
          true,
          obligada
            ? { ...opciones, herramientaObligatoria: obligada }
            : opciones,
        );
        if (vuelta === 1 && seFiltra) {
          /* Nada de la primera llamada se usa sin saber el tema, tampoco su
             fallo: si es de Bookmy, salta en el `await` de más abajo. */
          llamada.catch(() => undefined);
          /* El filtro va a la vez que ella: así no alarga el turno. */
          const { tema, tokens: delFiltro } = await this.filtro.mirar({
            canal: 'cliente',
            texto,
            antes: antesParaElFiltro,
            proveedor: this.proveedor(),
            modelo: opciones.modelo,
            mientras: llamada,
          });
          sumarTokens(delFiltro);
          /* Con su modelo, aunque la llamada fallara: con tokens sin modelo
             el panel no puede estimar el gasto de todo el periodo. */
          if (delFiltro.entrada) modelo = opciones.modelo ?? proveedor.modelo;
          if (tema !== 'bookmy') {
            /* Lo que conteste ya no se usa, pero se gasta y se apunta. */
            const apuntada = llamada.then(
              (r) => {
                modelo = r.model;
                sumarTokens(r.usage);
              },
              () => undefined,
            );
            if (tema === 'fuera') {
              fueraDeTema = true;
              await siLlegaEnseguida(apuntada);
              break;
            }
            /* Otra vuelta, con la nota y la misma herramienta obligada. */
            mensajes.push({ role: 'system', content: NOTA_DE_MEZCLA });
            continue;
          }
        }
        const r = await llamada;
        obligada = null;
        modelo = r.model;
        sumarTokens(r.usage);
        if (r.content) ultimoTexto = r.content;

        const llamadas: LlmToolCall[] = r.toolCalls ?? [];
        if (llamadas.length === 0) {
          /* ¿Dice que algo está preparado, hecho o por confirmar sin que
             ninguna tarjeta lo respalde? Una sola llamada más para que lo
             arregle, si queda tiempo. Si no, se sustituye más abajo. */
          const propio = textoPlano(r.content ?? '');
          const respaldo = respaldoDelTurno(tarjetas, ctx, enEsteTurno);
          const sinRespaldo = propio
            ? afirmacionSinRespaldo(propio, respaldo)
            : null;
          if (
            sinRespaldo &&
            !revisado &&
            vuelta < MAX_VUELTAS &&
            Date.now() - t.inicio <= PRESUPUESTO_TURNO_MS
          ) {
            revisado = true;
            /* Desde aquí confirmar no se ejecuta (salvo el botón): una
               corrección nunca reserva ni cancela sin su «sí». */
            turnoHerramientas.enRevision = true;
            usadas.push({
              herramienta: 'revisión',
              resumen: `decía «${sinRespaldo.tipo}» sin tarjeta: se le pide corregirlo`,
            });
            mensajes.push({
              role: 'system',
              content: notaDeRevision(sinRespaldo, propio, respaldo),
            });
            continue;
          }
          /* «Cancela la cita y avisa a mi madre»: el mensaje ya la da por
             cancelada y no lo está. Una vuelta para prepararlo antes. */
          const sinHacerAntes =
            propio && enEsteTurno.encargo?.yHacerlo
              ? daPorHecho(propio, respaldo)
              : null;
          if (
            sinHacerAntes &&
            !revisado &&
            vuelta < MAX_VUELTAS &&
            Date.now() - t.inicio <= PRESUPUESTO_TURNO_MS
          ) {
            revisado = true;
            turnoHerramientas.enRevision = true;
            usadas.push({
              herramienta: 'revisión',
              resumen: `el mensaje da por hecho «${sinHacerAntes}»: se le pide prepararlo antes`,
            });
            mensajes.push({
              role: 'system',
              content: notaDeHacerloAntes(sinHacerAntes),
            });
            continue;
          }
          textoFinal = r.content;
          break;
        }
        /* Última vuelta y aún quiere herramientas: se corta aquí. */
        if (vuelta === MAX_VUELTAS) {
          this.logger.warn(`Asistente Bookmy: ${MAX_VUELTAS} vueltas sin respuesta final (conversación ${conv.id}).`);
          break;
        }

        mensajes.push({ role: 'assistant', content: r.content, tool_calls: llamadas });
        for (const llamada of llamadas) {
          let args: Record<string, unknown> = {};
          try {
            const leido = JSON.parse(llamada.function.arguments || '{}');
            if (leido && typeof leido === 'object') args = leido;
          } catch {
            /* argumentos rotos: la herramienta contestará qué falta */
          }
          /* Pidió añadir algo concreto («añádeme una manicura»): sugerir_extra
             mira eso, aunque el modelo no lo pase. */
          if (
            llamada.function.name === 'sugerir_extra' &&
            pedidoEscrito &&
            !(
              typeof args.pedido === 'number' ||
              (typeof args.pedido === 'string' && args.pedido.trim())
            )
          ) {
            args = { ...args, pedido: pedidoEscrito };
          }
          /* La propuesta antes de llamar: si confirmar la gasta sin hacer
             nada (no salió o caducó), es un fallo de verdad; si sigue ahí
             (bloqueado en la revisión o en el mismo turno), sigue
             pendiente y no hay nada que avisar. */
          const propuestaAntes = ctx.propuesta;
          const res = await this.herramientas.ejecutar(
            llamada.function.name,
            args,
            turnoHerramientas,
          );
          if (res.sigueReservada) {
            sigueReservada = res.sigueReservada;
            enEsteTurno.sigueReservada = res.sigueReservada;
          }
          if (res.profesionales) {
            const vistos = enEsteTurno.profesionales;
            vistos.conocidos.push(...res.profesionales.conocidos);
            if (res.profesionales.buscado) {
              vistos.buscados.push(res.profesionales.buscado);
            }
            vistos.noLoHacen.push(...(res.profesionales.noLoHacen ?? []));
          }
          if (
            llamada.function.name === 'confirmar' &&
            !confirmarHizoAlgo(res.tarjetas)
          ) {
            enEsteTurno.confirmarSinExito = true;
            /* La puerta de confirmar: no hubo un «sí» claro. */
            if (/bloqueado \(sin un «sí» claro\)/.test(res.resumen)) {
              confirmarBloqueado = true;
            }
            if (propuestaAntes && !ctx.propuesta) {
              confirmarFallido ??= propuestaAntes.tipo;
            }
          }
          if (llamada.function.name === 'buscar_huecos') {
            if (typeof res.datos.dia === 'string') {
              enEsteTurno.diasDeHuecos.push(res.datos.dia);
            }
            enEsteTurno.diasBuscados.push(
              ...diasBuscados(
                args,
                res.datos,
                diaEnZona(new Date(), perfil.zona),
              ),
            );
          }
          tarjetas.push(...res.tarjetas);
          /* Sus huecos acaban de pasar a la memoria: de ahí sus servicios
             (otra búsqueda sin hueco la vacía, y la tarjeta sigue). */
          if (res.tarjetas.some((x) => x.tipo === 'huecos')) {
            const servicios = serviciosDeLosTramos(ctx.huecos);
            enEsteTurno.serviciosDeLosHuecos = servicios.length ? servicios : null;
          }
          usadas.push({ herramienta: llamada.function.name, resumen: res.resumen });
          citasCreadas += res.citasCreadas ?? 0;
          mensajes.push({
            role: 'tool',
            tool_call_id: llamada.id,
            name: llamada.function.name,
            content: JSON.stringify(res.datos),
          });
        }
      }
    } catch (e) {
      fallo = true;
      this.logger.error(`Asistente Bookmy: el modelo no respondió (conversación ${conv.id}): ${e instanceof Error ? e.message : e}`);
    }

    /* No es de Bookmy: el «no» es un texto fijo y sale tal cual, sin la
       revisión de más abajo. Si la última respuesta esperaba un «sí»,
       vuelve con su tarjeta: la de antes ya no tiene los botones
       encendidos. */
    if (fueraDeTema) {
      /* «No, déjala. ¿Quién ganó ayer?»: ya ha dicho que no */
      const pendiente = rechazaLaPropuesta(texto)
        ? null
        : laPendiente((pregunta) =>
            textoFueraDeTema('cliente', idioma, pregunta),
          );
      return this.responder({
        convId: conv.id,
        turno,
        ctx,
        texto: pendiente?.texto ?? textoFueraDeTema('cliente', idioma),
        tarjetas: pendiente ? [pendiente.tarjeta] : [],
        restantesHoy,
        modoPrueba,
        error: false,
        herramientas: [
          { herramienta: 'filtro de tema', resumen: 'fuera de tema' },
        ],
        modelo,
        tokens,
      });
    }

    /* Cortado por tiempo: un texto fijo que encaje con lo que pasó y todas
       las tarjetas que ya hay (una reserva hecha nunca se pierde). */
    let textoLimpio = cortadoPorTiempo
      ? textoDeCorte(tarjetas, idioma, confirmarFallido)
      : textoPlano(textoFinal ?? ultimoTexto ?? '');
    if (cortadoPorTiempo && tarjetas.length === 0) fallo = true;
    if (!textoLimpio) {
      textoLimpio = textoDeRespaldo(tarjetas, idioma);
      if (tarjetas.length === 0) fallo = true;
    }

    /* La pregunta fija por lo que aún espera su «sí», con su tarjeta y algo
       delante (el mensaje que ha escrito, o que no puede avisar a nadie). */
    const vaLaPreguntaFija = (
      conLoDeDelante: ((pregunta: string) => string) | undefined,
      porque: string,
      aunNo = false,
    ): boolean => {
      const ref = ctx.propuesta?.ref;
      const lasDemas = tarjetas.filter(
        (x) => !('propuesta' in x) || x.propuesta !== ref,
      );
      const pregunta = preguntaConSuTarjeta({
        ctx,
        tarjetas: lasDemas,
        anteriores,
        /* La respuesta ya volvía a esa propuesta: ver además sus citas no lo
           cambia (y si con esas tarjetas el «sí» no valiera, lo mira
           preguntaConSuTarjeta). */
        respaldo: {
          ...respaldoDelTurno(tarjetas, ctx, enEsteTurno),
          soloLaPropuesta: true,
        },
        idioma: idiomaDelTexto(textoLimpio) ?? idioma,
        idiomaDeLaApp: perfil.idioma,
        modoPrueba,
        conLoDeDelante,
        aunNo,
      });
      if (!pregunta) return false;
      this.logger.warn(
        `Asistente Bookmy: ${porque}; va la pregunta fija (conversación ${conv.id}).`,
      );
      usadas.push({
        herramienta: 'revisión',
        resumen: `${porque}: pregunta fija`,
      });
      textoLimpio = pregunta.texto;
      if (lasDemas.length === tarjetas.length) tarjetas.push(pregunta.tarjeta);
      return true;
    };
    /* ¿Se le está preguntando por la propuesta? La prepara ahora, o se la
       acababa de enseñar y no ha dicho que no. */
    const sigueEnElAire = () =>
      !dto.accion &&
      !confirmarFallido &&
      (ensenaLaPropuesta({ tarjetas }, ctx.propuesta ?? null) ||
        (ensenaLaPropuesta(ultimaRespuesta, ctx.propuesta ?? null) &&
          !rechazaLaPropuesta(texto)));

    /* Nunca se dice que algo está preparado o hecho si ninguna tarjeta lo
       respalda: si aun así lo dice, va un texto fijo que pide elegir de
       nuevo. */
    let sustituido = false;
    if (!cortadoPorTiempo) {
      const respaldo = respaldoDelTurno(tarjetas, ctx, enEsteTurno);
      const sinRespaldo = afirmacionSinRespaldo(textoLimpio, respaldo);
      if (sinRespaldo) {
        sustituido = true;
        this.logger.warn(
          `Asistente Bookmy: texto sin respaldo («${sinRespaldo.tipo}») sustituido (conversación ${conv.id}).`,
        );
        usadas.push({
          herramienta: 'revisión',
          resumen: `texto sustituido: decía «${sinRespaldo.tipo}» sin tarjeta`,
        });
        /* En el idioma en que iba el texto (el de la conversación). Con
           el texto: si solo sobra la frase de un botón, se quita esa. Con
           el aviso de un confirmar que no salió delante, el texto ya no
           solo pregunta por lo preparado: no se le pide un «sí». */
        const idiomaTexto =
          idiomaDelTexto(
            mensajeAparte(textoLimpio, enEsteTurno.encargo).suyo,
          ) ?? idioma;
        /* «Esa no, la otra», y el modelo no ha preparado la otra: con lo que
           acaba de descartar delante, un «Sí» distraído haría justo eso. */
        const descartada =
          !ensenaLaPropuesta({ tarjetas }, ctx.propuesta ?? null) &&
          yaNoVaConEso({
            mensaje: dto.accion ? null : texto,
            anterior: ultimaRespuesta ?? null,
            ctx,
          });
        const respaldoFijo: Respaldo = descartada
          ? {
              ...respaldo,
              pendiente: null,
              propuesta: null,
              cancelacion: null,
              soloLaPropuesta: false,
            }
          : confirmarFallido
            ? { ...respaldo, soloLaPropuesta: false }
            : respaldo;
        let fijo = respuestaSinRespaldo(
          sinRespaldo,
          respaldoFijo,
          idiomaTexto,
          textoLimpio,
        );
        /* Si pregunta si lo confirma, un «Sí» después tiene que confirmarlo
           de verdad: se mira con la misma regla que lo obliga, con su
           tarjeta. Si no (un día que no se entiende, un nombre de la
           conversación…), no se pregunta: que pulse Confirmar. */
        if (fijo.tarjeta && respaldoFijo.soloLaPropuesta) {
          const suya = tarjetaQueFalta(
            fijo.tarjeta,
            ctx,
            tarjetas,
            anteriores,
            { idioma: perfil.idioma, modoPrueba },
          );
          const confirmaria =
            herramientaObligada({
              texto: 'Sí',
              toque: false,
              ctx,
              anterior: {
                texto: fijo.texto,
                tarjetas: suya ? [...tarjetas, suya] : tarjetas,
              },
              mensajeAnterior: null,
            }) === 'confirmar';
          if (!confirmaria) {
            fijo = respuestaSinRespaldo(
              sinRespaldo,
              { ...respaldoFijo, soloLaPropuesta: false },
              idiomaTexto,
              textoLimpio,
            );
          }
        }
        /* Un confirmar que no salió en este turno: el aviso no se pierde. */
        textoLimpio =
          confirmarFallido && !diceQueNoSalio(fijo.texto)
            ? `${textoConfirmarFallido(confirmarFallido, idiomaTexto)} ${fijo.texto}`
            : fijo.texto;
        /* El texto enseña lo preparado (o dice que pulse Confirmar en
           ello): su tarjeta va en la respuesta, para que un «Sí» o el
           botón lo confirmen. */
        const falta = fijo.tarjeta
          ? tarjetaQueFalta(fijo.tarjeta, ctx, tarjetas, anteriores, {
              idioma: perfil.idioma,
              modoPrueba,
            })
          : null;
        if (falta) tarjetas.push(falta);
        /* «He avisado al salón. ¿Confirmas que la cancele?»: el aviso no era
           verdad, pero la pregunta sí hacía falta. */
        if (sinRespaldo.tipo === 'mensaje_enviado' && sigueEnElAire()) {
          const aviso = textoLimpio;
          vaLaPreguntaFija(
            (pregunta) => `${aviso}\n\n${pregunta}`,
            'decía que avisaba y perdía la pregunta',
          );
        }
      }
    }

    /* Tras un «no-sí» («ok, gracias») confirmar se bloquea, y el modelo
       vuelve a pedir el «sí» solo con texto, sin la tarjeta («Para
       confirmar la reserva, dime "sí" o "confírmala"»). El «Sí» de
       después tampoco valdría (su tarjeta no estaba en esa respuesta) y
       la persona se quedaría dando vueltas, con los botones de antes
       apagados. Solo cuando escribió cortesía sola o un «sí» claro que no
       se pudo cumplir (vuelveAPedirElSi dice cuándo) y la respuesta no
       trae ninguna tarjeta, va la pregunta fija con los datos de verdad y
       su tarjeta. Nunca el texto del modelo: «la cambio a esa hora, ¿lo
       confirmo?» con la tarjeta de antes haría que un «Sí» reservara lo
       de antes. Si la pregunta fija no obligaría a confirmar, va la que
       pide pulsar Confirmar en la tarjeta. */
    if (
      !cortadoPorTiempo &&
      !fallo &&
      !sustituido &&
      !enEsteTurno.eligioAlgoNuevo &&
      ctx.propuesta &&
      !tarjetas.some((x) => x.tipo !== 'cliente') &&
      vuelveAPedirElSi({
        texto: textoLimpio,
        mensaje: dto.accion ? null : texto,
        anterior: ultimaRespuesta ?? null,
        ctx,
        confirmarBloqueado,
      })
    ) {
      const pregunta = preguntaConSuTarjeta({
        ctx,
        tarjetas,
        anteriores,
        respaldo: respaldoDelTurno(tarjetas, ctx, enEsteTurno),
        idioma: idiomaDelTexto(textoLimpio) ?? idioma,
        idiomaDeLaApp: perfil.idioma,
        modoPrueba,
      });
      if (pregunta) {
        this.logger.warn(
          `Asistente Bookmy: pedía el «sí» sin su tarjeta; va la pregunta fija con ella (conversación ${conv.id}).`,
        );
        usadas.push({
          herramienta: 'revisión',
          resumen: 'pedía el «sí» sin su tarjeta: pregunta fija con ella',
        });
        textoLimpio = pregunta.texto;
        tarjetas.push(pregunta.tarjeta);
      }
    }

    /* Ya dijo que sí a esto mismo y el modelo lo vuelve a preguntar de una
       forma a la que otro «sí» tampoco valdría: la pregunta fija, con su
       tarjeta (daVueltasConElSi). Si además ha escrito el mensaje para otra
       persona, va delante: eso también se lo habían pedido. */
    if (
      !cortadoPorTiempo &&
      !fallo &&
      !sustituido &&
      !confirmarFallido &&
      daVueltasConElSi({
        texto: textoLimpio,
        tarjetas,
        mensaje: dto.accion ? null : texto,
        anterior: ultimaRespuesta ?? null,
        alEmpezar: propuestaAlEmpezar,
        ctx,
        confirmarBloqueado,
      })
    ) {
      const { mensaje } = mensajeAparte(
        textoLimpio,
        enEsteTurno.encargo ?? {
          canal: 'cliente',
          pedido: '',
          suNombre: perfil.nombre,
          yHacerlo: false,
        },
      );
      vaLaPreguntaFija(
        mensaje ? (x) => `${mensaje}\n\n${x}` : undefined,
        'volvía a pedir un «sí» ya dado',
      );
    }

    /* Se canceló una cita reservada junto con otra (servicio y extra): se
       dice que la otra sigue y se ofrece cancelarla, con su propio «sí».
       Siempre, en el idioma del texto, aunque el modelo no lo diga. */
    if (sigueReservada) {
      const idiomaTexto = idiomaDelTexto(textoLimpio) ?? idioma;
      const dice = yaDiceQueSigue(textoLimpio, sigueReservada);
      if (!dice.sigue) {
        textoLimpio = `${textoLimpio} ${textoSigueReservada(
          {
            servicio: sigueReservada.servicio,
            cuando: fechaRelativa(
              sigueReservada.dia,
              diaEnZona(new Date(), perfil.zona),
              idiomaTexto,
            ),
            hora: sigueReservada.hora,
          },
          idiomaTexto,
        )}`;
      } else if (!dice.ofrece) {
        textoLimpio = `${textoLimpio} ${textoCancelarTambien(idiomaTexto)}`;
      }
    }

    /* El mensaje para otra persona da por hecho algo que aquí no se ha
       hecho. Si es lo que aún espera su «sí», detrás del mensaje va la
       pregunta fija con su tarjeta: con un aviso («si quieres cancelarla,
       dímelo») el «Sí» no valdría. Si no, se le dice que es solo el mensaje,
       para que no crea que ya está. */
    const respaldoFinal = respaldoDelTurno(tarjetas, ctx, enEsteTurno);
    const soloElMensaje =
      cortadoPorTiempo || sustituido
        ? null
        : daPorHecho(textoLimpio, respaldoFinal);
    if (soloElMensaje) {
      const { mensaje } = mensajeAparte(textoLimpio, enEsteTurno.encargo);
      /* con su tarjeta ya en la respuesta, un aviso detrás de la pregunta
         haría que el «Sí» no valiera nunca */
      const ensenaLaSuya = ensenaLaPropuesta({ tarjetas }, ctx.propuesta ?? null);
      const yaLoPregunta =
        ensenaLaSuya &&
        herramientaObligada({
          texto: 'Sí',
          toque: false,
          ctx,
          anterior: { texto: textoLimpio, tarjetas },
          mensajeAnterior: null,
        }) === 'confirmar';
      const vaLaPregunta =
        !yaLoPregunta &&
        soloElMensaje === ctx.propuesta?.tipo &&
        sigueEnElAire() &&
        vaLaPreguntaFija(
          (x) => `${mensaje}\n\n${x}`,
          `el mensaje da por hecho «${soloElMensaje}» y aún espera su «sí»`,
          true,
        );
      if (!vaLaPregunta && !ensenaLaSuya) {
        usadas.push({
          herramienta: 'revisión',
          resumen: `el mensaje da por hecho «${soloElMensaje}»: se dice que es solo el mensaje`,
        });
        const yaHizoOtra =
          soloElMensaje !== 'CAMBIO' &&
          !!respaldoFinal.hechoEnElChat?.includes(soloElMensaje);
        const aviso = yaHizoOtra
          ? AVISO_DE_LA_QUE_FALTA[idioma][soloElMensaje]
          : avisoDeSoloElMensaje('cliente', idioma, soloElMensaje);
        textoLimpio = `${textoLimpio}\n\n${aviso}`;
      }
    }

    /* Para los turnos siguientes: lo que vieron las herramientas de los
       profesionales (con quién buscó, quién no lo hace). */
    const vistosAhora = enEsteTurno.profesionales;
    if (
      vistosAhora.conocidos.length ||
      vistosAhora.buscados.length ||
      vistosAhora.noLoHacen.length
    ) {
      ctx.profesionalesVistos = sumarProfesionalesVistos(
        ctx.profesionalesVistos,
        vistosAhora,
      );
    }

    /* «Cliente habitual · 14 visitas», una vez por conversación. */
    if (!ctx.etiquetaClienteMostrada && perfil.visitas > 0) {
      ctx.etiquetaClienteMostrada = true;
      tarjetas.unshift({
        tipo: 'cliente',
        visitas: perfil.visitas,
        texto:
          perfil.idioma === 'en'
            ? `Regular client · ${perfil.visitas} ${perfil.visitas === 1 ? 'visit' : 'visits'}`
            : `Cliente habitual · ${perfil.visitas} ${perfil.visitas === 1 ? 'visita' : 'visitas'}`,
      });
    }

    return this.responder({
      convId: conv.id,
      turno,
      ctx,
      texto: textoLimpio,
      tarjetas: ordenarTarjetas(tarjetas),
      restantesHoy,
      modoPrueba,
      error: fallo,
      herramientas: usadas,
      modelo,
      tokens,
      citasCreadas,
    });
  }

  private async responder(p: {
    convId: string;
    turno: number;
    ctx: ContextoConversacion;
    texto: string;
    tarjetas: Tarjeta[];
    restantesHoy: number;
    modoPrueba: boolean;
    error: boolean;
    herramientas?: Array<{ herramienta: string; resumen: string }>;
    modelo?: string | null;
    tokens?: { entrada: number; salida: number };
    citasCreadas?: number;
  }): Promise<RespuestaChat> {
    /* Cierre del turno: el mensaje y la memoria, y se suelta el turno.
       `turnos` ya se subió al reclamarlo: aquí no se toca. */
    const memoria = { ...p.ctx, enCurso: null };
    const [mensaje, cierre] = await this.prisma.$transaction([
      this.prisma.asistenteMensaje.create({
        data: {
          conversacionId: p.convId,
          rol: 'assistant',
          texto: p.texto,
          tarjetas: p.tarjetas as unknown as Prisma.InputJsonValue,
          ...(p.herramientas?.length ? { herramientas: p.herramientas as unknown as Prisma.InputJsonValue } : {}),
          modelo: p.modelo ?? null,
          tokensEntrada: p.tokens?.entrada || null,
          tokensSalida: p.tokens?.salida || null,
          error: p.error,
        },
        select: { id: true, rol: true, texto: true, tarjetas: true, createdAt: true },
      }),
      this.prisma.asistenteConversacion.updateMany({
        where: { id: p.convId, turnos: p.turno },
        data: {
          contexto: memoria as unknown as Prisma.InputJsonValue,
          ...(p.citasCreadas ? { reservas: { increment: p.citasCreadas } } : {}),
        },
      }),
    ]);
    if (cierre.count === 0) {
      this.logger.warn(
        `Asistente Bookmy: el turno ${p.turno} de la conversación ${p.convId} acabó después de caducar; su memoria no se guarda.`,
      );
    }

    return {
      conversacionId: p.convId,
      mensaje: this.visible(mensaje),
      modoPrueba: p.modoPrueba,
      restantesHoy: Math.max(0, p.restantesHoy),
    };
  }

}
