/* ============================================================
   Turno del chat del negocio (panel)
   ------------------------------------------------------------
   Igual que el turno de la app (AsistenteBookmyService): un turno
   a la vez por conversación (409 si hay otro en curso), el mensaje
   del usuario siempre guardado, los topes, el mismo proveedor de
   IA con las herramientas del negocio (máx. 8 vueltas y 45 s), la
   puerta de consentimiento, el filtro de afirmaciones y la
   respuesta guardada soltando el turno. Las herramientas pasan
   SIEMPRE por HerramientasNegocioService, también las que pone el
   servidor al tocar un botón. Lo que no es de Bookmy lo corta el
   filtro de tema (assistant/tema) antes de usar nada del modelo.
============================================================ */
import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { AsistenteBookmyConfig, Prisma } from '@prisma/client';
import { AssistantMessageDto } from '../../assistant/dto/assistant-chat.dto';
import { AnthropicProvider } from '../../assistant/providers/anthropic.provider';
import {
  LlmOpcionesChat,
  LlmProvider,
  LlmToolCall,
} from '../../assistant/providers/llm-provider.interface';
import { OpenAiProvider } from '../../assistant/providers/openai.provider';
import {
  esTextoFueraDeTema,
  loQueVeElFiltro,
  NOTA_DE_MEZCLA,
  sinLoFueraDeTema,
  textoFueraDeTema,
} from '../../assistant/tema/filtro-tema';
import {
  FiltroDeTemaService,
  siLlegaEnseguida,
} from '../../assistant/tema/filtro-tema.service';
import {
  avisoDeSoloElMensaje,
  encargoDeMensaje,
  pideAvisarle,
  mensajeAparte,
  trozosDeLaRespuesta,
} from '../../assistant/tema/mensaje-para-otro';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CONFIRMAR_REPETIDO,
  diceQueNoSalio,
  enOtroIdioma,
  ensenaLaPropuesta,
  notaDeIdiomaDelTurno,
  PRESUPUESTO_TURNO_MS,
  textoTurnoOcupado,
} from '../asistente-bookmy.service';
import {
  fechaLarga,
  Idioma,
  idiomaClaro,
  idiomaDelTexto,
  textoPlano,
} from '../logica/formato';
import { recortarHistorial } from '../logica/memoria';
import {
  afirmacionNegocioSinRespaldo,
  AgendaMirada,
  agendaMiradaDe,
  BusquedaDeHuecos,
  busquedaDeHuecosDe,
  daPorHechoNegocio,
  detallesDePropuesta,
  fallaPorHoraOcupada,
  notaDeHacerloAntesNegocio,
  notaDeRevisionNegocio,
  RespaldoNegocio,
  textoNegocioSinRespaldo,
} from '../logica/negocio/afirmaciones-negocio';
import {
  diceSiOSuVerboNegocio,
  esSoloUnSiNegocio,
  TipoPropuestaNegocio,
} from '../logica/negocio/consentimiento-negocio';
import { diaEnZona } from '../logica/tiempo';
import { AsistenteConfigService } from '../servicios/config.service';
import { textoSedeAjena } from './alcance-negocio';
import {
  MensajeVisibleNegocio,
  RespuestaChatNegocio,
  SesionNegocio,
  TarjetaNegocio,
  TopesNegocio,
} from './asistente-negocio.tipos';
import { ChatNegocioDto } from './dto/chat-negocio.dto';
import { HERRAMIENTAS_NEGOCIO } from './herramientas-negocio';
import {
  clienteSinEncontrar,
  EjecutadaEnElTurno,
  HerramientasNegocioService,
  ResultadoNegocio,
  TurnoHerramientasNegocio,
} from './herramientas-negocio.service';
import {
  apuntarCitaAMover,
  apuntarDescartada,
  citaAMoverDelTurno,
  HuecoNegocio,
  leerMemoriaNegocio,
  apuntarLoDemasDelAlta,
  MemoriaNegocio,
  nombreEntreComillas,
  notaDeContextoNegocio,
  moverPedidoVigente,
  MotivoDescarte,
  olvidarCitaAMover,
  olvidarMoverPedido,
  PropuestaDescartada,
  propuestaDescartada,
  PropuestaNegocio,
  propuestaVigente,
  rechazaLaPropuesta,
  zonaPrincipal,
} from './memoria-negocio';
import {
  idiomaDelMensajeNegocio,
  instruccionesNegocio,
  textoDeCorteNegocio,
  textoDeRespaldoNegocio,
  textoNegocioConfirmarFallido,
  textoNegocioRepregunta,
  textoNegocioSinModelo,
  textoNegocioTopeGlobal,
  textoNegocioTopeNegocio,
  textoNegocioTopeUsuario,
  textoNegocioYaHecha,
  tipoDeLoHecho,
} from './prompt-negocio';
import {
  quiereConfirmarNegocio,
  TARJETA_DE_PROPUESTA,
  tarjetaQueFaltaNegocio,
  vuelveAPedirElSiNegocio,
} from './repregunta-negocio';
import {
  contactosConocidosNegocio,
  sinContactosCompletos,
} from './privacidad-negocio';
import {
  conAvisoDeDatos,
  conContraccionesNegocio,
  deTuNegocio,
  memoriaParaLaNota,
  nombresConRefNegocio,
  nombresDelTurnoNegocio,
  pulirTextoNegocio,
  refsConocidasNegocio,
  sesionParaLaNota,
  sinReferenciasNegocio,
} from './saneado-negocio';
import {
  conLaPreguntaDeSiempreNegocio,
  ParaLosHuecos,
  pideAlgoMasQueElAlta,
  sinLaPreguntaDelServicioNegocio,
  sinLosHuecosDeLaPropuesta,
  soloInformaJuntoA,
  textoDeOtraHoraNegocio,
  textoFijoNegocio,
  textoNegocioLoDemasSinPreparar,
  textoNegocioOfreceCancelar,
  textoNegocioQuienAvisa,
  textoNegocioPreguntaDeSiempre,
  textoNegocioPropuestaQueYaNoEsta,
  textoNegocioRechazada,
  textoNegocioServicioConElProfesional,
} from './textos-fijos-negocio';

/** Las herramientas que intentan coger una hora: su fallo dice si estaba ocupada (FD-08). */
const COGEN_UNA_HORA = new Set([
  'confirmar',
  'preparar_reserva',
  'preparar_cambio',
]);

/**
 * La conversación del turno tal como se leyó: del usuario, de su empresa,
 * de su sede (admin de sede) y del canal NEGOCIO (ya comprobado).
 */
export interface ConversacionDelTurno {
  id: string;
  /** `turnos` leído: el cerrojo del turno se reclama sobre este valor */
  turnos: number;
  /** `contexto` tal como vino de la base de datos, sin normalizar */
  contexto: Prisma.JsonValue;
  /** todavía sin mensajes */
  nueva: boolean;
}

/** Todo lo que necesita un turno del chat del negocio. */
export interface EntradaTurnoNegocio {
  /** quién escribe, con su alcance, idioma y nombre ya resueltos */
  sesion: SesionNegocio;
  conversacion: ConversacionDelTurno;
  dto: ChatNegocioDto;
  /** la configuración global (nombre, topes, modelo, indicaciones…) */
  config: AsistenteBookmyConfig;
  /** Date.now() al llegar el mensaje (para el presupuesto de 45 s) */
  inicio: number;
  /**
   * Cuenta los topes de hoy de este usuario y de su empresa. Como en la
   * app: llamarla DESPUÉS de guardar el mensaje del usuario, y si
   * `pasado` no es null, contestar con un texto fijo sin el modelo.
   */
  topes: () => Promise<TopesNegocio>;
}

/**
 * Llamadas al modelo como mucho en un turno. La app se queda en 6; aquí
 * son 8 porque el dueño pide dos cosas a la vez («resérvale a Ana y
 * busca huecos para David») y gpt-6-luna, el sustituto de gpt-4o-mini,
 * llama a más herramientas: con 6 se cortaba. El tope de tiempo
 * (PRESUPUESTO_TURNO_MS, 45 s) sigue igual.
 */
const MAX_VUELTAS = 8;

/**
 * Cuánto retiene un turno la conversación si el proceso muere a mitad
 * (como en la app). Un turno normal acaba mucho antes.
 */
const CERROJO_TURNO_MS = 2 * 60_000;

/* La tarjeta con la que se enseña cada propuesta: TARJETA_DE_PROPUESTA
   (repregunta-negocio.ts, que también la usa para volver a enseñarla). */
const TIPOS_DE_PROPUESTA = new Set<string>(Object.values(TARJETA_DE_PROPUESTA));

/** Orden en que se pintan las tarjetas de una respuesta. */
const ORDEN_TARJETAS: string[] = [
  'clientes',
  'cliente_creado',
  'citas',
  'huecos',
  'resumen',
  'cancelacion',
  'cambio',
  'alta_cliente',
  'confirmada',
  'cancelada',
  'cambiada',
  'aviso',
];

type TarjetaDeCitas = Extract<TarjetaNegocio, { tipo: 'citas' }>;
type TarjetaDeHuecos = Extract<TarjetaNegocio, { tipo: 'huecos' }>;

/** Qué huecos valen al acabar el turno, para enseñar sus tarjetas (M6). */
export interface HuecosDelTurno {
  /** las refs de ctx.huecos: los de la última búsqueda */
  huecosVigentes?: ReadonlySet<string>;
  /** el hueco del que sale la propuesta pendiente */
  huecoDeLaPropuesta?: string | null;
  /**
   * De cada hueco que vale (los de ctx.huecos: todas las búsquedas del
   * turno), su búsqueda y para qué es: mover una cita, una reserva para un
   * cliente o sin cliente (S4). Con esto, de cada uso va la última
   * búsqueda, con todas sus tarjetas. `firma`, lo que es el hueco (sede,
   * día, hora, profesional y servicio): dos búsquedas con las mismas son
   * la misma (R7B-6).
   */
  deCadaHueco?: ReadonlyMap<
    string,
    { busqueda: string; uso: string; firma?: string }
  >;
}

/** Lo que es un hueco, sin su ref: dos búsquedas iguales dan los mismos. */
const firmaDelHueco = (h: HuecoNegocio): string =>
  [h.sedeId, h.dia, h.hora, h.profesionalId, h.tramo.servicioId].join('|');

/** Para qué es un hueco: mover una cita, una reserva para un cliente o sin cliente. */
const usoDelHueco = (h: HuecoNegocio): string =>
  h.citaId != null
    ? `cita:${h.citaId}`
    : h.clienteId != null
      ? `cliente:${h.clienteId}`
      : 'sin cliente';

/** Los huecos que valen al acabar el turno (M6), con su búsqueda y su uso (S4). */
function huecosDelTurno(
  ctx: MemoriaNegocio,
  pendiente: PropuestaNegocio | null,
): HuecosDelTurno {
  return {
    huecosVigentes: new Set(ctx.huecos.map((h) => h.ref)),
    huecoDeLaPropuesta: pendiente?.huecoRef ?? null,
    deCadaHueco: new Map(
      ctx.huecos.map((h) => [
        h.ref,
        {
          busqueda: h.busqueda ?? 'antes',
          uso: usoDelHueco(h),
          firma: firmaDelHueco(h),
        },
      ]),
    ),
  };
}

/** La búsqueda de una tarjeta de huecos (la de su primer hueco), si se sabe. */
function busquedaDeLaTarjeta(
  t: TarjetaNegocio,
  huecos: HuecosDelTurno,
): string | undefined {
  if (t.tipo !== 'huecos' || !Array.isArray(t.huecos)) return undefined;
  const ref = t.huecos[0]?.ref;
  return ref ? huecos.deCadaHueco?.get(ref)?.busqueda : undefined;
}

/**
 * Para el texto fijo, una tarjeta de huecos por búsqueda: la frase de las
 * de una misma búsqueda (una por sede) es la misma para todas (M6); las de
 * otra búsqueda (los huecos de David junto a los de Ana) llevan la suya
 * (S4). Sin saber de qué búsqueda es cada una, la primera.
 */
function conUnaDeHuecos(
  tarjetas: TarjetaNegocio[],
  huecos: HuecosDelTurno = {},
): TarjetaNegocio[] {
  const vistas = new Set<string>();
  return tarjetas.filter((t) => {
    if (t.tipo !== 'huecos') return true;
    const clave = busquedaDeLaTarjeta(t, huecos) ?? '?';
    if (vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });
}

/**
 * Las tarjetas de citas del turno (una por cada agenda) en una sola: sus
 * filas juntas, sin repetir ninguna (por ref; queda la última vista) y
 * por día y hora (las que no se sabe cuándo empiezan, al final).
 */
function juntarCitas(
  tarjetas: TarjetaDeCitas[],
  inicioDeCita: (ref: string) => string | null,
): TarjetaDeCitas {
  if (tarjetas.length === 1) return tarjetas[0];
  const porRef = new Map<string, TarjetaDeCitas['citas'][number]>();
  for (const t of tarjetas) {
    for (const c of t.citas) {
      porRef.delete(c.ref);
      porRef.set(c.ref, c);
    }
  }
  const cuando = (ref: string) => {
    const inicio = inicioDeCita(ref);
    const ms = inicio ? Date.parse(inicio) : NaN;
    return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
  };
  const filas = [...porRef.values()]
    .map((c, i) => ({ c, i, ms: cuando(c.ref) }))
    /* Infinity - Infinity es NaN: entre dos sin hora, el orden de llegada */
    .sort((a, b) => a.ms - b.ms || a.i - b.i)
    .map((x) => x.c);
  return { ...tarjetas[tarjetas.length - 1], citas: filas };
}

/**
 * Una tarjeta por tipo (la última) y en orden fijo; las de citas de
 * varias agendas del turno se juntan en una. De las propuestas solo se
 * enseña la que sigue pendiente al acabar el turno: una ya ejecutada o
 * sustituida no lleva un Confirmar que ya no vale. Los libres a una hora
 * en varias sedes («¿quién está libre…?») son una tarjeta por sede de la
 * misma búsqueda (la última: sus refs son las de ctx.huecos, en
 * `huecos.huecosVigentes`): van todas; si la propuesta pendiente sale de
 * una de ellas, ninguna, que ya está elegido (M6).
 * Con `huecos.deCadaHueco` (las búsquedas de este turno y para qué es
 * cada una), de cada uso va su última búsqueda, con todas sus tarjetas, y
 * la de la propuesta pendiente no: la reserva de Ana sale de su búsqueda
 * y los huecos buscados para David siguen a su lado (S4, 3607).
 */
export function ordenarTarjetasNegocio(
  tarjetas: TarjetaNegocio[],
  pendiente: string | null,
  inicioDeCita: (ref: string) => string | null = () => null,
  huecos: HuecosDelTurno = {},
): TarjetaNegocio[] {
  const porBusqueda = conLasBusquedasDelTurno(
    tarjetas,
    pendiente,
    inicioDeCita,
    huecos,
  );
  if (porBusqueda) return porBusqueda;
  const ultimas = new Map<string, TarjetaNegocio>();
  const deCitas: TarjetaDeCitas[] = [];
  const deHuecos: TarjetaDeHuecos[] = [];
  for (const t of tarjetas) {
    if (
      TIPOS_DE_PROPUESTA.has(t.tipo) &&
      (t as { propuesta?: unknown }).propuesta !== pendiente
    ) {
      continue;
    }
    if (t.tipo === 'citas') deCitas.push(t);
    if (t.tipo === 'huecos') deHuecos.push(t);
    ultimas.set(t.tipo, t);
  }
  if (deCitas.length) ultimas.set('citas', juntarCitas(deCitas, inicioDeCita));
  const posicion = (tipo: string) => {
    const i = ORDEN_TARJETAS.indexOf(tipo);
    return i < 0 ? ORDEN_TARJETAS.length : i;
  };
  const ordenadas = [...ultimas.values()].sort(
    (a, b) => posicion(a.tipo) - posicion(b.tipo),
  );
  const vigentes = huecos.huecosVigentes;
  const grupo = vigentes
    ? deHuecos.filter(
        (t) =>
          Array.isArray(t.huecos) &&
          t.huecos.length > 0 &&
          t.huecos.every((h) => vigentes.has(h.ref)),
      )
    : [];
  if (grupo.length < 2) return ordenadas;
  const elegido = huecos.huecoDeLaPropuesta;
  const yaElegido =
    !!elegido && grupo.some((t) => t.huecos.some((h) => h.ref === elegido));
  return ordenadas.flatMap((t): TarjetaNegocio[] =>
    t.tipo !== 'huecos' ? [t] : yaElegido ? [] : grupo,
  );
}

/**
 * Las tarjetas con las búsquedas de huecos del turno (S4): de cada uso
 * (mover una cita, una reserva para un cliente, sin cliente) su última
 * búsqueda, con todas sus tarjetas (una por sede, M6), en su orden y en
 * el sitio de los huecos; la búsqueda de la que sale la propuesta
 * pendiente, ninguna (ya está elegido). Null si no se sabe de qué búsqueda
 * es ninguna tarjeta de huecos: entonces, como siempre.
 */
function conLasBusquedasDelTurno(
  tarjetas: TarjetaNegocio[],
  pendiente: string | null,
  inicioDeCita: (ref: string) => string | null,
  huecos: HuecosDelTurno,
): TarjetaNegocio[] | null {
  const mapa = huecos.deCadaHueco;
  if (!mapa) return null;
  const deHuecos = tarjetas.filter(
    (t): t is TarjetaDeHuecos => t.tipo === 'huecos',
  );
  const deLa = (t: TarjetaDeHuecos) => {
    const ref = Array.isArray(t.huecos) ? t.huecos[0]?.ref : undefined;
    return ref ? mapa.get(ref) : undefined;
  };
  if (!deHuecos.some((t) => deLa(t))) return null;
  /* la última búsqueda de cada uso */
  const ultimaDe = new Map<string, string>();
  for (const t of deHuecos) {
    const suya = deLa(t);
    if (suya) ultimaDe.set(suya.uso, suya.busqueda);
  }
  const deLaElegida = huecos.huecoDeLaPropuesta
    ? mapa.get(huecos.huecoDeLaPropuesta)
    : undefined;
  const elegida = deLaElegida?.busqueda;
  /* Lo que trae cada búsqueda (sus huecos sin las refs); sin la firma de
     alguno, no se sabe (null). */
  const firmaDe = (busqueda: string): string | null => {
    const suyas = [...mapa.values()].filter((v) => v.busqueda === busqueda);
    return suyas.every((v) => v.firma)
      ? suyas
          .map((v) => v.firma)
          .sort()
          .join(',')
      : null;
  };
  const firmaElegida = elegida ? firmaDe(elegida) : null;
  /* Una copia de la búsqueda de la propuesta (el mismo uso y los mismos
     huecos: el modelo buscó dos veces lo mismo) tampoco va: ya está
     elegido, y a su lado el «sí» no confirmaría (R7B-6). */
  const esCopia = (uso: string, busqueda: string) =>
    !!firmaElegida &&
    uso === deLaElegida?.uso &&
    firmaDe(busqueda) === firmaElegida;
  const van = new Set(
    [...ultimaDe.entries()]
      .filter(([uso, b]) => b !== elegida && !esCopia(uso, b))
      .map(([, b]) => b),
  );
  const lasQueVan = deHuecos.filter((t) => {
    const suya = deLa(t);
    return !!suya && van.has(suya.busqueda);
  });
  /* las demás, como siempre (una por tipo); los huecos, en su sitio */
  const resto = ordenarTarjetasNegocio(
    tarjetas.filter((t) => t.tipo !== 'huecos'),
    pendiente,
    inicioDeCita,
  );
  const sitio = ORDEN_TARJETAS.indexOf('huecos');
  const posicion = (tipo: string) => {
    const i = ORDEN_TARJETAS.indexOf(tipo);
    return i < 0 ? ORDEN_TARJETAS.length : i;
  };
  const antes = resto.filter((t) => posicion(t.tipo) < sitio);
  const despues = resto.filter((t) => posicion(t.tipo) >= sitio);
  return [...antes, ...lasQueVan, ...despues];
}

/**
 * Junto a la tarjeta del alta pendiente, si el mensaje pedía algo más (una
 * reserva, huecos, una hora…), los huecos no se enseñan: eso va después
 * de confirmar el alta, y el texto fijo lo dice («Cuando confirmes el
 * alta, sigo con lo demás que me pediste.») (L13).
 */
export function sinHuecosJuntoAlAltaNegocio(
  tarjetas: TarjetaNegocio[],
  pendiente: PropuestaNegocio | null,
  mensaje: string | null,
): TarjetaNegocio[] {
  if (pendiente?.tipo !== 'ALTA_CLIENTE' || !pideAlgoMasQueElAlta(mensaje)) {
    return tarjetas;
  }
  const suya = TARJETA_DE_PROPUESTA[pendiente.tipo];
  const conElAlta = tarjetas.some(
    (t) =>
      t.tipo === suya &&
      (t as { propuesta?: unknown }).propuesta === pendiente.ref,
  );
  return conElAlta ? tarjetas.filter((t) => t.tipo !== 'huecos') : tarjetas;
}

/** Una tarjeta guardada, leída sin fiarse de su forma. */
type TarjetaLeida = { tipo?: unknown; propuesta?: unknown; clientes?: unknown };

const tarjetasLeidas = (valor: unknown): TarjetaLeida[] =>
  Array.isArray(valor)
    ? valor.filter((t): t is TarjetaLeida => !!t && typeof t === 'object')
    : [];

/**
 * ¿Es un «sí» claro a la propuesta pendiente, escrito justo después de
 * su tarjeta? Devuelve su referencia o null. Hace falta todo:
 *  · lo escribió (un toque nunca cuenta como «sí»);
 *  · la propuesta sigue viva y se enseñó en un turno anterior;
 *  · su tarjeta va en la última respuesta, sin otra cosa que elegir al
 *    lado (huecos, varios clientes…): si no, ¿a qué dice que sí?;
 *  · esSoloUnSiNegocio: un «sí» y nada más (puede nombrar a su cliente).
 */
export function siClaroParaNegocio(p: {
  texto: string;
  toque: boolean;
  ctx: MemoriaNegocio;
  turno: number;
  /** las tarjetas de la última respuesta del asistente */
  tarjetasAnteriores: unknown;
  ahora?: number;
}): string | null {
  if (p.toque) return null;
  const propuesta = propuestaVigente(p.ctx, p.ahora);
  if (!propuesta || propuesta.turno >= p.turno) return null;
  const suya = TARJETA_DE_PROPUESTA[propuesta.tipo];
  const esLaSuya = (t: TarjetaLeida) =>
    t.tipo === suya && t.propuesta === propuesta.ref;
  /* Lo que solo informa: lo ya hecho, un único cliente y, al cancelar o
     mover, la lista de citas de la que sale la cita (la misma regla con
     la que el texto fijo pide pulsar el botón). */
  const soloInforma = (t: TarjetaLeida) => soloInformaJuntoA(t, propuesta.tipo);
  const tarjetas = tarjetasLeidas(p.tarjetasAnteriores);
  if (!tarjetas.some(esLaSuya)) return null;
  if (tarjetas.some((t) => !esLaSuya(t) && !soloInforma(t))) return null;
  /* Al mover una cita, la puerta sabe además si se adelanta o se retrasa
     («adelántala») y si cambia el profesional («confirmo el cambio de
     profesional»): sin eso, esas formas no confirman. */
  const cambio = propuesta.tipo === 'CAMBIO' ? propuesta.cambio : undefined;
  return esSoloUnSiNegocio(p.texto, {
    tipo: propuesta.tipo,
    clienteNombre: propuesta.clienteNombre,
    ...(cambio
      ? {
          sentido: sentidoDelCambio(cambio),
          cambiaProfesional:
            cambio.nuevo.profesionalId !== cambio.profesionalAnteriorId,
        }
      : {}),
  })
    ? propuesta.ref
    : null;
}

/** Cómo nombra el texto fijo cada motivo de descarte. */
const MOTIVO_DEL_TEXTO: Record<MotivoDescarte, string> = {
  reemplazada: 'sustituida',
  rechazada: 'rechazada',
  mover: 'mover',
  caducada: 'caducada',
};

/**
 * El texto fijo de un Confirmar (el botón o un «sí» escrito) sobre una
 * propuesta que ya no está (E6): qué era, qué pasó con ella y que no se
 * ha hecho nada. Sin saber cuál era (`d` null), el texto corto genérico.
 */
export function textoDeLaQueYaNoEsta(
  d: PropuestaDescartada | null,
  idioma: Idioma,
): string {
  return textoNegocioPropuestaQueYaNoEsta({
    idioma,
    propuesta: d,
    motivo: d ? MOTIVO_DEL_TEXTO[d.por] : null,
    por: d?.sustituta ?? null,
  });
}

/** El tipo de propuesta de cada tarjeta de propuesta. */
const TIPO_DE_TARJETA = new Map<unknown, TipoPropuestaNegocio>(
  (Object.keys(TARJETA_DE_PROPUESTA) as TipoPropuestaNegocio[]).map((t) => [
    TARJETA_DE_PROPUESTA[t],
    t,
  ]),
);

/**
 * ¿Es un «sí» claro escrito justo después de la tarjeta de una propuesta
 * que ya no está (caducó, otra la sustituyó, la rechazó)? Entonces el
 * texto es el fijo de la que ya no está (E6), nunca el del modelo.
 * Devuelve su referencia, lo que se sabe de ella (apuntada como
 * descartada) y, si caducó sin apuntarse aún, la propuesta caducada. Null
 * si es otra cosa: un toque, una respuesta sin una (y solo una) tarjeta
 * de propuesta, una propuesta pendiente (la puerta de siempre), lo ya
 * hecho, o un mensaje que no es un «sí» claro (esSoloUnSiNegocio).
 */
export function siAUnaQueYaNoEsta(p: {
  texto: string;
  toque: boolean;
  ctx: MemoriaNegocio;
  /** las tarjetas de la última respuesta del asistente */
  tarjetasAnteriores: unknown;
  ahora?: number;
}): {
  ref: string;
  descartada: PropuestaDescartada | null;
  caducada: PropuestaNegocio | null;
} | null {
  if (p.toque || propuestaVigente(p.ctx, p.ahora)) return null;
  const suyas = tarjetasLeidas(p.tarjetasAnteriores).filter(
    (t) => TIPO_DE_TARJETA.has(t.tipo) && typeof t.propuesta === 'string',
  );
  if (suyas.length !== 1) return null;
  const ref = suyas[0].propuesta as string;
  const tipo = TIPO_DE_TARJETA.get(suyas[0].tipo) as TipoPropuestaNegocio;
  if (p.ctx.ultimaEjecutada?.ref === ref) return null;
  const caducada = p.ctx.propuesta?.ref === ref ? p.ctx.propuesta : null;
  const descartada = caducada ? null : propuestaDescartada(p.ctx, ref);
  const clienteNombre =
    caducada?.clienteNombre ?? descartada?.clienteNombre ?? null;
  return esSoloUnSiNegocio(p.texto, { tipo, clienteNombre })
    ? { ref, descartada, caducada }
    : null;
}

/**
 * Con una reserva o un cambio pendientes, «Sí, pero a las 11» (o «mejor
 * el jueves»): es esa misma propuesta con otra hora u otro día, nunca
 * mover otra cita ni confirmar la de antes (FD-01, FS-09). La nota para
 * el modelo; null si el mensaje no es eso.
 */
export function notaDeSiPeroNegocio(
  mensaje: string | null,
  pendiente: PropuestaNegocio | null,
  ctx: MemoriaNegocio,
  idioma: Idioma,
): string | null {
  if (!mensaje || !pendiente) return null;
  if (pendiente.tipo !== 'RESERVA' && pendiente.tipo !== 'CAMBIO') return null;
  const plano = mensaje
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
  const empiezaAsi =
    /^[^\p{L}\p{N}]*(?:(?:si|vale|ok|okay|dale|venga|claro|yes|yeah|yep|sure)\b[^\p{L}\p{N}]*(?:pero|but|mejor|better|rather)\b|(?:pero|mejor|better|rather|but)\b)/u.test(
      plano,
    );
  if (!empiezaAsi) return null;
  const hora =
    pendiente.tipo === 'CAMBIO'
      ? (pendiente.cambio?.nuevo.hora ?? null)
      : (pendiente.reserva?.hora ?? null);
  if (
    !textoDeOtraHoraNegocio({ tipo: pendiente.tipo, mensaje, idioma, hora })
  ) {
    return null;
  }
  const de = pendiente.clienteNombre
    ? ` de ${nombreEntreComillas(pendiente.clienteNombre)}`
    : '';
  if (pendiente.tipo === 'CAMBIO') {
    const cita = ctx.citas.find((c) => c.id === pendiente.citaId);
    return `(Nota del servidor: hay un cambio pendiente${de} (${pendiente.ref}). Este mensaje pide ese mismo cambio con otra hora u otro día: busca huecos con buscar_huecos, la cita_ref ${cita?.ref ?? 'de su cita'} y esa hora en hora_preferida, y prepara el cambio con el hueco. No confirmes el de antes ni vuelvas a preguntar la hora que ya dio.)`;
  }
  return `(Nota del servidor: hay una reserva pendiente${de} (${pendiente.ref}). Este mensaje pide esa misma reserva con otra hora u otro día: búscala otra vez con buscar_huecos, reserva_nueva: true, su servicio y esa hora en hora_preferida, y prepárala con el hueco. No muevas ni canceles ninguna otra cita, no confirmes la de antes y no vuelvas a preguntar la hora que ya dio.)`;
}

/**
 * ¿La cita pasa a una hora anterior o posterior? null si empieza a la
 * misma hora o si la propuesta no guardó cuándo empezaba (las de antes).
 */
function sentidoDelCambio(
  cambio: NonNullable<PropuestaNegocio['cambio']>,
): 'antes' | 'despues' | null {
  const antes = cambio.inicioAnterior ? Date.parse(cambio.inicioAnterior) : NaN;
  const ahora = Date.parse(cambio.nuevo.inicio);
  if (Number.isNaN(antes) || Number.isNaN(ahora) || antes === ahora) {
    return null;
  }
  return ahora < antes ? 'antes' : 'despues';
}

/**
 * La zona de la sede de una propuesta (la de su reserva o su cambio; en
 * una cancelación, la de la sede de su cita). Si no se sabe, la de la
 * sesión: las fechas de su texto fijo se cuentan desde el «hoy» de ahí.
 */
export function zonaDeLaPropuestaNegocio(
  p: PropuestaNegocio | null,
  ctx: MemoriaNegocio,
  sesion: SesionNegocio,
): string {
  const sedes = sesion.alcance.sedes;
  const sedeId =
    p?.reserva?.sedeId ??
    p?.cambio?.sedeId ??
    (p?.citaId != null
      ? ctx.citas.find((c) => c.id === p.citaId)?.sedeId
      : undefined) ??
    null;
  const suya =
    (sedeId != null ? sedes.find((s) => s.id === sedeId) : undefined) ??
    (p?.cita?.sede ? sedes.find((s) => s.nombre === p.cita?.sede) : undefined);
  return suya?.zona ?? zonaPrincipal(sesion);
}

/**
 * Para quién son los huecos de una tarjeta (por sus refs, los de la
 * última búsqueda): mover la cita de un cliente o una reserva para él.
 * null si no se sabe (huecos sin cliente o que ya no están).
 */
export function paraLosHuecosDe(
  ctx: MemoriaNegocio,
  refs: readonly string[],
): ParaLosHuecos | null {
  const hueco = ctx.huecos.find((h) => refs.includes(h.ref));
  if (!hueco) return null;
  if (hueco.citaId != null) {
    const cita = ctx.citas.find((c) => c.id === hueco.citaId);
    return cita?.clienteNombre
      ? { cliente: cita.clienteNombre, mover: true }
      : null;
  }
  const cliente =
    hueco.clienteId != null
      ? ctx.clientes.find((c) => c.id === hueco.clienteId)
      : undefined;
  return cliente?.nombre ? { cliente: cliente.nombre, mover: false } : null;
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

/**
 * ¿La marca del turno sigue viva? Es la del último turno de la
 * conversación y aún no ha caducado (si el proceso murió a mitad, caduca
 * sola).
 */
function cerrojoVivo(
  marca: MemoriaNegocio['enCurso'],
  turnos: number,
  ahora = Date.now(),
): boolean {
  return !!marca && marca.turno === turnos && Date.parse(marca.hasta) > ahora;
}

/**
 * ¿Tiene la conversación un turno en marcha? Con sus `turnos` y su
 * `contexto` tal como vinieron de la base de datos. Mientras lo tenga, ni
 * otro mensaje ni «Nueva conversación» pueden entrar.
 */
export function turnoNegocioEnCurso(
  conv: { turnos: number; contexto: Prisma.JsonValue },
  ahora = Date.now(),
): boolean {
  return cerrojoVivo(
    leerMemoriaNegocio(conv.contexto, ahora).enCurso,
    conv.turnos,
    ahora,
  );
}

/**
 * Filtro «el contexto guardado sigue siendo exactamente el que se leyó»
 * (igualdad de jsonb), como en la app. Con el valor tal y como vino de
 * la base de datos, no el ya normalizado.
 */
function mismoContexto(
  leido: Prisma.JsonValue,
): Prisma.AsistenteConversacionWhereInput['contexto'] {
  return leido === null
    ? { equals: Prisma.AnyNull }
    : { equals: leido as Prisma.InputJsonValue };
}

/** Un mensaje guardado, tal como lo pinta el panel. */
function visible(m: {
  id: number;
  rol: string;
  texto: string | null;
  tarjetas: Prisma.JsonValue;
  createdAt: Date;
}): MensajeVisibleNegocio {
  return {
    id: m.id,
    rol: m.rol === 'user' ? 'user' : 'assistant',
    texto: m.texto,
    tarjetas: Array.isArray(m.tarjetas)
      ? (m.tarjetas as unknown as TarjetaNegocio[])
      : [],
    createdAt: m.createdAt.toISOString(),
  };
}

type Usada = { herramienta: string; resumen: string };

/** Lo que el servidor hace por un botón: la pista y su herramienta. */
export interface Boton {
  pista: string;
  herramienta: { nombre: string; args: Record<string, string> } | null;
  /** Tocó un hueco de reserva sin cliente: el turno pregunta para quién es con un texto fijo, sin el modelo (L32). */
  paraQuien?: HuecoNegocio;
}

/**
 * «¿Para quién es?» tras tocar un hueco que se buscó sin cliente: con el
 * hueco (día, hora, profesional y sede) para que se vea cuál es, y sin
 * preparar nada (L32).
 */
export function textoNegocioParaQuien(
  hueco: HuecoNegocio,
  idioma: Idioma,
): string {
  const dia = fechaLarga(hueco.dia, idioma);
  return idioma === 'en'
    ? `Who is it for? It's the slot on ${dia} at ${hueco.hora} with ${hueco.profesional} at ${hueco.sede}: tell me their name or phone number and I'll prepare the booking.`
    : `¿Para quién es? Es el hueco del ${dia} a las ${hueco.hora} con ${hueco.profesional} en ${hueco.sede}: dime su nombre o su teléfono y te preparo la reserva.`;
}

/**
 * Lo que tocó en una tarjeta. Cambia ya la memoria que verá el modelo
 * (el cliente en foco, la cita que quiere mover) y dice qué herramienta
 * ejecuta el servidor por él (siempre por el ejecutor del negocio) y qué
 * pista lleva su mensaje. Con el turno, el cliente elegido cuenta como
 * de ahora.
 */
export function prepararBoton(
  accion: NonNullable<ChatNegocioDto['accion']>,
  ctx: MemoriaNegocio,
  turno?: number,
): Boton {
  const ref = accion.ref;
  switch (accion.tipo) {
    case 'confirmar':
      return {
        pista: `(En pantalla: pulsó Confirmar en la propuesta ${ref})`,
        herramienta: { nombre: 'confirmar', args: { ref } },
      };
    case 'cancelar_cita':
      return {
        pista: `(En pantalla: quiere cancelar la cita ${ref})`,
        herramienta: {
          nombre: 'preparar_cancelacion',
          args: { cita_ref: ref },
        },
      };
    case 'mover_cita': {
      if (!ctx.citas.some((c) => c.ref === ref)) {
        return {
          pista:
            '(En pantalla: quiere mover una cita que ya no está en la lista: vuelve a mirar la agenda)',
          herramienta: null,
        };
      }
      /* Con su hora y su turno: vale en este turno y en el siguiente
         (volver a tocar Mover la renueva). Ya se sabe qué cita es. */
      apuntarCitaAMover(ctx, ref, Date.now(), turno);
      olvidarMoverPedido(ctx);
      return {
        pista: `(En pantalla: quiere mover la cita ${ref}. Pregúntale a qué día y a qué hora; luego busca con buscar_huecos y cita_ref ${ref})`,
        herramienta: null,
      };
    }
    case 'elegir_cliente': {
      const cliente = ctx.clientes.find((c) => c.ref === ref);
      if (!cliente) {
        return {
          pista:
            '(En pantalla: eligió un cliente que ya no está en la lista: búscalo de nuevo)',
          herramienta: null,
        };
      }
      ctx.clienteFoco = cliente.id;
      if (turno != null) cliente.turno = turno;
      /* Otro cliente que el de la cita que quería mover: ya es otra cosa. */
      const aMover = ctx.citaAMover
        ? ctx.citas.find((c) => c.ref === ctx.citaAMover)
        : null;
      if (aMover && aMover.clienteId !== cliente.id) olvidarCitaAMover(ctx);
      /* Los huecos de reserva que se buscaron sin cliente ya tienen para quién. */
      for (const h of ctx.huecos) {
        if (h.citaId == null && h.clienteId == null) h.clienteId = cliente.id;
      }
      return {
        pista: `(En pantalla: eligió al cliente ${ref}, ${cliente.nombre})`,
        herramienta: null,
      };
    }
    case 'elegir_hueco': {
      const hueco = ctx.huecos.find((h) => h.ref === ref);
      if (!hueco) {
        return {
          pista:
            '(En pantalla: eligió un hueco que ya no está en la lista: busca huecos de nuevo)',
          herramienta: null,
        };
      }
      /* Un hueco para mover una cita: el cambio. */
      if (hueco.citaId != null) {
        const cita = ctx.citas.find((c) => c.id === hueco.citaId);
        return cita
          ? {
              pista: `(En pantalla: eligió el hueco ${ref} para la cita ${cita.ref})`,
              herramienta: {
                nombre: 'preparar_cambio',
                args: { cita_ref: cita.ref, hueco_ref: ref },
              },
            }
          : {
              pista: `(En pantalla: eligió el hueco ${ref}, pero su cita ya no está en la lista: vuelve a mirar la agenda)`,
              herramienta: null,
            };
      }
      /* Un hueco de reserva nueva mientras quiere mover una cita (la del
         botón Mover, de este turno o del anterior): nunca una reserva sin
         decirlo. Se le pregunta qué quiere hacer. */
      const aMover = citaAMoverDelTurno(ctx, turno);
      if (aMover) {
        return {
          pista: `(En pantalla: eligió el hueco ${ref}, que es de una búsqueda para una reserva nueva, pero quería mover la cita ${aMover}. No prepares nada aún: pregúntale de tú: «¿Quieres mover esa cita o hacer una reserva nueva?». Para moverla, busca con buscar_huecos y cita_ref ${aMover})`,
          herramienta: null,
        };
      }
      /* Un hueco de reserva nueva de una búsqueda que pedía mover una cita
         (sin saber cuál): nunca una reserva ni un cambio sin más (el
         servidor no elige la cita). Se le pregunta. */
      if (hueco.pidioMover) {
        const de = hueco.pidioMover.clienteId ?? hueco.clienteId ?? null;
        const nombre =
          de == null
            ? null
            : (ctx.clientes.find((c) => c.id === de)?.nombre ??
              ctx.citas.find((c) => c.clienteId === de)?.clienteNombre ??
              null);
        const pregunta = nombre
          ? `de tú qué quiere hacer con ${nombreEntreComillas(nombre)}, por ejemplo: «¿Muevo su cita o le hago una reserva nueva?»`
          : 'de tú, por ejemplo: «¿Quieres mover una cita o hacer una reserva nueva? ¿De quién es?»';
        return {
          pista: `(En pantalla: eligió el hueco ${ref}, de una búsqueda para una reserva nueva, pero había pedido mover una cita. No prepares nada aún: pregúntale ${pregunta}. Para moverla, mira su agenda y busca con buscar_huecos y su cita_ref; para una reserva nueva, busca con reserva_nueva: true)`,
          herramienta: null,
        };
      }
      /* Un hueco de reserva nueva del cliente de un cambio pendiente
         («¿y si fuera con Marco a la misma hora?» buscado sin su cita):
         nunca otra cita sin decirlo, salvo que la búsqueda pidiera
         reservar. Se le pregunta (FS-03). */
      const pendiente = propuestaVigente(ctx);
      if (
        pendiente?.tipo === 'CAMBIO' &&
        !hueco.otraCita &&
        hueco.clienteId != null &&
        pendiente.clienteId === hueco.clienteId
      ) {
        const suya = ctx.citas.find((c) => c.id === pendiente.citaId);
        const deQuien = pendiente.clienteNombre
          ? ` de ${nombreEntreComillas(pendiente.clienteNombre)}`
          : '';
        return {
          pista: `(En pantalla: eligió el hueco ${ref}, que es de una búsqueda para una reserva nueva, pero hay un cambio pendiente (${pendiente.ref}) de la cita${suya ? ` ${suya.ref}` : ''}${deQuien}. No prepares nada aún: pregúntale de tú, por ejemplo: «¿Quieres mover su cita a esa hora o hacer una reserva nueva?». Para moverla, busca con buscar_huecos y cita_ref ${suya?.ref ?? 'de su cita'}; para una reserva nueva, prepárala con preparar_reserva y hueco_ref ${ref})`,
          herramienta: null,
        };
      }
      /* Una reserva: para el cliente para el que se buscó el hueco (nunca
         un foco de otro momento); si no hay, se le pregunta con un texto
         fijo (paraQuien), sin el modelo (L32). */
      const para =
        hueco.clienteId != null
          ? ctx.clientes.find((c) => c.id === hueco.clienteId)
          : undefined;
      return para
        ? {
            pista: `(En pantalla: eligió el hueco ${ref} para ${para.nombre})`,
            herramienta: {
              nombre: 'preparar_reserva',
              args: { hueco_ref: ref, cliente_ref: para.ref },
            },
          }
        : {
            pista: `(En pantalla: eligió el hueco ${ref}. Aún no hay cliente elegido para ese hueco: pregunta para quién es)`,
            herramienta: null,
            paraQuien: hueco,
          };
    }
    default:
      return { pista: '', herramienta: null };
  }
}

/**
 * Lo que manda el panel al tocar una tarjeta de este chat, en sus dos
 * idiomas (los textos de su acciones.ts); null si lo que toca no está en la
 * memoria. Lo de un botón no pasa por el filtro de tema, así que su texto se
 * escribe aquí: quien llame a la API a mano podría mandar cualquier cosa con
 * un botón de verdad.
 */
function textosDelBoton(
  accion: NonNullable<ChatNegocioDto['accion']>,
  ctx: MemoriaNegocio,
): Record<Idioma, string> | null {
  const esSuya = (x: { ref: string } | null) => x?.ref === accion.ref;
  switch (accion.tipo) {
    case 'elegir_hueco': {
      const h = ctx.huecos.find(esSuya);
      return h
        ? {
            es: `A las ${h.hora} con ${h.profesional}`,
            en: `At ${h.hora} with ${h.profesional}`,
          }
        : null;
    }
    case 'elegir_cliente': {
      const c = ctx.clientes.find(esSuya);
      if (!c) return null;
      const quien = c.contacto ? `${c.nombre} (${c.contacto})` : c.nombre;
      return { es: quien, en: quien };
    }
    case 'cancelar_cita':
    case 'mover_cita': {
      const c = ctx.citas.find(esSuya);
      if (!c?.servicio) return null;
      const [es, en] =
        accion.tipo === 'mover_cita'
          ? ['mover', 'move']
          : ['cancelar', 'cancel'];
      const cual = `${c.servicio}, ${c.fecha}`;
      return {
        es: `Quiero ${es} la cita de ${c.clienteNombre}: ${cual} a las ${c.hora}`,
        en: `I want to ${en} ${c.clienteNombre}'s appointment: ${cual} at ${c.hora}`,
      };
    }
    /* El de algo que ya no está cierra el turno sin el modelo, pero su
       texto se guarda igual en la conversación. */
    case 'confirmar': {
      const suya = [
        ctx.propuesta,
        ctx.ultimaEjecutada,
        ...(ctx.descartadas ?? []),
      ].find(esSuya);
      return suya?.tipo === 'CANCELACION'
        ? { es: 'Sí, cancélala', en: 'Yes, cancel it' }
        : { es: 'Confirmo', en: 'I confirm' };
    }
  }
}

/**
 * La propuesta que sigue esperando, con su tarjeta y su pregunta fija: sin
 * ellas, el botón de antes ya no está encendido y un «sí» no valdría. Null
 * si no hay ninguna.
 */
function repreguntaConSuTarjeta(p: {
  ctx: MemoriaNegocio;
  sesion: SesionNegocio;
  anteriores: Array<{ rol: string; tarjetas: unknown }>;
  idioma: Idioma;
  /** Quería que saliera: dice antes que aún no está hecha. */
  aunNo: (pendiente: PropuestaNegocio) => boolean;
}): { texto: string; tarjeta: TarjetaNegocio } | null {
  const pendiente = propuestaVigente(p.ctx);
  if (!pendiente) return null;
  const zona = zonaDeLaPropuestaNegocio(pendiente, p.ctx, p.sesion);
  const tarjeta = tarjetaQueFaltaNegocio({
    propuesta: pendiente,
    anteriores: p.anteriores,
    idioma: p.idioma,
    zona,
  });
  if (!tarjeta) return null;
  return {
    tarjeta,
    texto: textoNegocioRepregunta(
      pendiente,
      p.idioma,
      diaEnZona(new Date(), zona),
      { tarjeta, zona, panel: p.sesion.idioma, aunNo: p.aunNo(pendiente) },
    ),
  };
}

/**
 * Un turno del chat del negocio: el cerrojo del turno (409 si hay otro en
 * curso), guardar el mensaje, los topes, el modelo con las herramientas
 * del negocio, la puerta de consentimiento, el filtro de afirmaciones y
 * guardar la respuesta soltando el turno.
 */
@Injectable()
export class TurnoNegocioService {
  private readonly logger = new Logger(TurnoNegocioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AsistenteConfigService,
    private readonly herramientas: HerramientasNegocioService,
    private readonly anthropic: AnthropicProvider,
    private readonly openai: OpenAiProvider,
    private readonly filtroDeTema: FiltroDeTemaService,
  ) {}

  private proveedor(): LlmProvider {
    return this.config.proveedor().nombre === 'anthropic'
      ? this.anthropic
      : this.openai;
  }

  /**
   * El prefijo del país de su empresa («34»), para enmascarar los
   * teléfonos escritos sin él. Null si no se sabe: se enmascaran igual,
   * solo que sin esa forma.
   */
  private async prefijoDeLaEmpresa(
    sesion: SesionNegocio,
  ): Promise<string | null> {
    try {
      return (await this.herramientas.prefijoDeLaEmpresa(sesion)) ?? null;
    } catch {
      return null;
    }
  }

  async responder(entrada: EntradaTurnoNegocio): Promise<RespuestaChatNegocio> {
    const { conversacion, sesion } = entrada;
    const ctx = leerMemoriaNegocio(conversacion.contexto);
    const turno = await this.tomarTurno(
      conversacion,
      ctx,
      ctx.idiomaEscrito ?? sesion.idioma,
    );
    try {
      return await this.responderTurno(entrada, ctx, turno);
    } catch (e) {
      await this.soltarTurno(conversacion.id, turno);
      throw e;
    }
  }

  /**
   * Un turno a la vez por conversación, con el mismo cerrojo optimista
   * que la app: gana quien leyó los `turnos` y el `contexto` que siguen
   * guardados, y deja una marca con caducidad (enCurso). Mientras dure,
   * otro mensaje de la conversación recibe 409.
   */
  private async tomarTurno(
    conv: ConversacionDelTurno,
    ctx: MemoriaNegocio,
    idioma: Idioma,
  ): Promise<number> {
    const ocupado = () => new ConflictException(textoTurnoOcupado(idioma));
    if (cerrojoVivo(ctx.enCurso, conv.turnos)) throw ocupado();
    const turno = conv.turnos + 1;
    ctx.enCurso = {
      turno,
      hasta: new Date(Date.now() + CERROJO_TURNO_MS).toISOString(),
    };
    /* Y solo si sigue abierta: «Nueva conversación» pudo cerrarla entre
       medias, y un turno en una conversación cerrada no lo vería nadie. */
    const { count } = await this.prisma.asistenteConversacion.updateMany({
      where: {
        id: conv.id,
        turnos: conv.turnos,
        contexto: mismoContexto(conv.contexto),
        abierta: true,
      },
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
    ctx: MemoriaNegocio,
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
   * espere. Solo quita la marca de lo ya guardado: lo que el turno cambió
   * en memoria no llegó a enseñarse y se descarta (nada se confirma sin
   * haberse visto). Lo guardado a mitad (la propuesta que gastó
   * confirmar) se queda. Si ni eso se puede, la marca caduca sola.
   */
  private async soltarTurno(convId: string, turno: number): Promise<void> {
    try {
      const fila = await this.prisma.asistenteConversacion.findFirst({
        where: { id: convId, turnos: turno },
        select: { contexto: true },
      });
      if (!fila) return;
      const guardado = leerMemoriaNegocio(fila.contexto);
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
        `Asistente del negocio: no se pudo soltar el turno ${turno} (conversación ${convId}): ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /** El turno ya es suyo: guarda el mensaje, mira los topes y habla con el modelo. */
  private async responderTurno(
    entrada: EntradaTurnoNegocio,
    ctx: MemoriaNegocio,
    turno: number,
  ): Promise<RespuestaChatNegocio> {
    const { sesion, dto, config } = entrada;
    const convId = entrada.conversacion.id;
    const accion = dto.accion ?? null;
    const recibido = dto.texto.trim();
    const delBoton = accion && textosDelBoton(accion, ctx);
    const texto =
      !delBoton || Object.values(delBoton).includes(recibido)
        ? recibido
        : delBoton[idiomaDelTexto(recibido) ?? sesion.idioma];

    /* Otra vez el Confirmar de algo ya hecho (doble toque o una tarjeta
       vieja): se contesta sin el modelo, sin repetirlo y sin gastar tope. */
    const ref = accion?.tipo === 'confirmar' ? accion.ref : null;
    const repetida =
      ref && ctx.propuesta?.ref !== ref && ctx.ultimaEjecutada?.ref === ref
        ? ctx.ultimaEjecutada
        : null;

    /* El mensaje del usuario se guarda siempre. El Confirmar repetido va
       marcado: los topes no lo cuentan. */
    const mensajeUsuario = await this.prisma.asistenteMensaje.create({
      data: {
        conversacionId: convId,
        rol: 'user',
        texto,
        ...(repetida
          ? {
              herramientas: [
                {
                  herramienta: 'confirmar (botón)',
                  resumen: CONFIRMAR_REPETIDO,
                },
              ] as unknown as Prisma.InputJsonValue,
            }
          : {}),
      },
      select: { id: true },
    });

    const topes = await entrada.topes();

    /* Los textos fijos van en el idioma en que escribe, si se ve claro;
       si no, en el último en que escribió claro; si no, en el de su cuenta. */
    const idiomaEscrito =
      accion || enOtroIdioma(texto) ? null : idiomaDelMensajeNegocio(texto);
    if (idiomaEscrito) ctx.idiomaEscrito = idiomaEscrito;
    let idioma: Idioma = idiomaEscrito ?? ctx.idiomaEscrito ?? sesion.idioma;

    if (repetida) {
      return this.cerrarTurno({
        convId,
        turno,
        ctx,
        texto: textoNegocioYaHecha(repetida.tipo, idioma),
        tarjetas: [repetida.tarjeta],
        restantesHoy: topes.restantesHoy,
        error: false,
        herramientas: [
          {
            herramienta: 'confirmar (botón)',
            resumen: `${repetida.ref}: ya estaba hecha, no se repite`,
          },
        ],
      });
    }

    if (topes.pasado) {
      const aviso =
        topes.pasado === 'usuario'
          ? textoNegocioTopeUsuario(idioma)
          : topes.pasado === 'negocio'
            ? textoNegocioTopeNegocio(idioma)
            : textoNegocioTopeGlobal(idioma);
      return this.cerrarTurno({
        convId,
        turno,
        ctx,
        texto: aviso,
        tarjetas: [],
        restantesHoy: topes.restantesHoy,
        error: false,
      });
    }

    if (!this.config.proveedor().claveConfigurada) {
      this.logger.warn(
        'Asistente del negocio sin proveedor de IA configurado (falta ANTHROPIC_API_KEY u OPENAI_API_KEY).',
      );
      return this.cerrarTurno({
        convId,
        turno,
        ctx,
        texto: textoNegocioSinModelo(idioma),
        tarjetas: [],
        restantesHoy: topes.restantesHoy,
        error: true,
      });
    }

    /* Historial: el texto de los turnos anteriores (sin el de ahora). */
    const anteriores = (
      await this.prisma.asistenteMensaje.findMany({
        where: { conversacionId: convId, id: { lt: mensajeUsuario.id } },
        orderBy: { id: 'desc' },
        take: 24,
        select: { rol: true, texto: true, tarjetas: true },
      })
    ).reverse();
    const dichos = anteriores
      .filter((m) => m.texto)
      .map((m) => ({
        rol: m.rol === 'user' ? ('user' as const) : ('assistant' as const),
        texto: m.texto ?? '',
      }));
    /* Al modelo, sin las preguntas que cortó el filtro de tema. */
    const historial = recortarHistorial(sinLoFueraDeTema(dichos, (m) => m));
    const idiomaConversacion =
      ctx.idiomaEscrito ?? idiomaDeLaConversacion(anteriores);
    if (!idiomaEscrito && idiomaConversacion) idioma = idiomaConversacion;
    const notaIdioma = notaDeIdiomaDelTurno({
      escrito: idiomaEscrito,
      toque: !!accion,
      conversacion: idiomaConversacion,
      texto: accion ? null : texto,
    });
    const conNotaDeIdioma = (
      lista: AssistantMessageDto[],
    ): AssistantMessageDto[] =>
      notaIdioma
        ? [...lista, { role: 'system', content: notaIdioma }]
        : [...lista];

    /* La última respuesta: un «sí» solo confirma lo que enseñó ella. */
    const ultimaRespuesta = [...anteriores]
      .reverse()
      .find((m) => m.rol === 'assistant');

    /* Lo que el chat ya conoce al empezar, antes de que las herramientas
       cambien la memoria: las referencias (una suelta en el texto solo se
       quita si existe), los nombres que llevan algo con forma de
       referencia («Pack p2») y el alta pendiente (sus datos completos no
       se repiten en el texto). */
    const refsAlEmpezar = refsConocidasNegocio(ctx);
    const nombresAlEmpezar = nombresConRefNegocio(ctx);
    const altaAlEmpezar = ctx.propuesta?.alta ?? null;

    /* Lo que tocó en una tarjeta lo hace el servidor (sin el modelo) y el
       modelo solo redacta. Antes de la nota: cambia la memoria que ve. */
    const boton = accion ? prepararBoton(accion, ctx, turno) : null;

    /* La cita del botón Mover vale en su turno y en el siguiente; el
       «muévela» sin cita, unos pocos turnos. Lo que ya no vale se olvida
       antes de la nota (que no lo vea el modelo). Nunca se apunta una cita
       por las palabras del mensaje: la elige el modelo con su cita_ref. */
    citaAMoverDelTurno(ctx, turno);
    moverPedidoVigente(ctx, turno);

    /* Tocó un hueco que se buscó sin cliente: «¿Para quién es?» con un
       texto fijo, sin el modelo y sin preparar nada; nunca a nombre del
       cliente de antes (L32). La propuesta pendiente, si la hay, sigue. */
    if (boton?.paraQuien) {
      /* lo eligió él: su sede y su servicio no salen de lo de siempre del
         cliente que diga después (undécima ronda) */
      const tocado = ctx.huecos.find((h) => h.ref === boton.paraQuien?.ref);
      if (tocado) tocado.tocado = turno;
      return this.cerrarTurno({
        convId,
        turno,
        ctx,
        texto: textoNegocioParaQuien(boton.paraQuien, idioma),
        tarjetas: [],
        restantesHoy: topes.restantesHoy,
        error: false,
        herramientas: [
          {
            herramienta: 'elegir_hueco (botón)',
            resumen: `${boton.paraQuien.ref}: sin cliente, se pregunta para quién es`,
          },
        ],
      });
    }

    /* El admin de una sede pide algo de otra sede de su empresa («en Demo
       Playa», «en la de la playa»): el texto fijo de la sede ajena, sin el
       modelo, sin buscar ni preparar nada y sin datos de esa sede; nunca en
       la suya sin decirlo (sede-H1). Un «sí» claro a la propuesta
       pendiente, justo tras su tarjeta, no pide nada de otra sede: va a la
       puerta como siempre. Y lo que va dentro del nombre de un cliente
       conocido no es una sede («Sí, para Marta Toledo» no nombra «Bookmy
       Toledo») (R6B-2). Una palabra suelta de otra sede que no la nombra
       como un sitio («que luego se va a la playa») no cierra el turno, pero
       no se calla: va una nota para el modelo (prueba en vivo del 24/12). */
    const otraSede =
      accion ||
      sesion.alcance.sedeFija == null ||
      siClaroParaNegocio({
        texto,
        toque: false,
        ctx,
        turno,
        tarjetasAnteriores: ultimaRespuesta?.tarjetas ?? null,
      })
        ? null
        : await this.herramientas.otraSedeDelMensaje(
            sesion,
            texto,
            [
              ...ctx.clientes.map((c) => c.nombre),
              ...(ctx.propuesta?.clienteNombre
                ? [ctx.propuesta.clienteNombre]
                : []),
            ],
            idioma,
          );
    if (otraSede?.nombrada) {
      /* Con una propuesta pendiente, vuelve su tarjeta con su pregunta
         fija: sin ella, su «sí» de este mensaje («Sí, confírmala. Y dime…
         en la de la playa») se perdía sin decirlo y su botón ya no valía.
         No se confirma nada: hace falta el botón o un «sí» tras ella
         (R7A-10). */
      const suya = repreguntaConSuTarjeta({
        ctx,
        sesion,
        anteriores,
        idioma,
        /* con su «sí» en el mensaje, dice antes que aún no la ha
           confirmado (undécima ronda, 3699) */
        aunNo: (pendiente) => quiereConfirmarNegocio(texto, pendiente),
      });
      const ajena = textoSedeAjena(sesion.alcance, idioma);
      return this.cerrarTurno({
        convId,
        turno,
        ctx,
        texto: suya ? `${ajena} ${suya.texto}` : ajena,
        tarjetas: suya ? [suya.tarjeta] : [],
        restantesHoy: topes.restantesHoy,
        error: false,
        herramientas: [
          {
            herramienta: 'alcance',
            resumen: `el mensaje nombra la sede ${otraSede.nombrada.id}, fuera del alcance: no se mira`,
          },
        ],
      });
    }
    const quizaOtraSede = otraSede?.quizas ?? null;

    /* Lo que escribió, antes de la nota: si rechaza la propuesta pendiente
       («no, no quiero una reserva nueva»), se descarta. */
    const mensaje = accion ? null : texto;
    const rechazada =
      mensaje &&
      ctx.propuesta &&
      rechazaLaPropuesta(
        mensaje,
        ctx.propuesta.tipo,
        ctx.propuesta.clienteNombre,
      )
        ? ctx.propuesta
        : null;
    if (rechazada) {
      ctx.propuesta = null;
      /* si luego llega su Confirmar, se dice que la rechazó (FL-11) */
      apuntarDescartada(ctx, rechazada, 'rechazada', turno);
    }

    const mensajes: AssistantMessageDto[] = [
      { role: 'system', content: instruccionesNegocio(config.nombre) },
      /* Los nombres que escribió otra gente van en la nota como datos
         (en una línea, cortos y entre «»): solo en la nota, la memoria y
         las herramientas siguen con los de verdad. */
      {
        role: 'system',
        content: conAvisoDeDatos(
          notaDeContextoNegocio(memoriaParaLaNota(ctx), {
            ahora: new Date(),
            sesion: sesionParaLaNota(sesion),
            turno,
          }),
        ),
      },
      ...historial.map<AssistantMessageDto>((m) => ({
        role: m.rol,
        content: m.texto,
      })),
      {
        role: 'user',
        content: boton?.pista ? `${texto}\n\n${boton.pista}` : texto,
      },
    ];
    if (quizaOtraSede) {
      mensajes.push({ role: 'system', content: quizaOtraSede.nota });
    }
    /* «Sí, pero a las 11» con una reserva o un cambio pendientes: la misma
       propuesta con otra hora, nunca mover otra cita (FD-01, FS-09). */
    const notaSiPero = notaDeSiPeroNegocio(
      mensaje,
      propuestaVigente(ctx),
      ctx,
      idioma,
    );
    if (notaSiPero) mensajes.push({ role: 'system', content: notaSiPero });
    /* La que rechazó por escrito ya no está: que lo diga, sin confirmarla
       ni darla por pendiente (R5M-03). */
    const rechazo = rechazada ? textoNegocioRechazada(rechazada, idioma) : null;
    if (rechazo) {
      mensajes.push({
        role: 'system',
        content: `La propuesta ${rechazada?.ref ?? ''} que estaba pendiente la ha rechazado en este mensaje: ya está descartada y no se puede confirmar. Díselo en una frase corta, por ejemplo: «${rechazo}», y sigue con lo demás que pida.`,
      });
    }

    /* Las tarjetas y los nombres de los servicios, en el idioma del turno:
       en una conversación en inglés, «pedicure» encuentra «Spa pedicure» y
       las fechas salen en inglés aunque la cuenta esté en español. */
    const turnoHerramientas: TurnoHerramientasNegocio = {
      ctx,
      sesion,
      conversacionId: convId,
      turno,
      idioma,
      confirmadaConBoton: null,
      siClaroPara: null,
      enRevision: false,
      guardarContexto: () => this.guardarContexto(convId, turno, ctx),
      mensaje,
      /* lo que escribió (o tocó) antes: «mañana a las 10» contesta a eso (L32) */
      mensajeAnterior:
        [...anteriores].reverse().find((m) => m.rol === 'user')?.texto ?? null,
      /* y el de antes: «¿quién está libre…?», «el de las 10» y el nombre (B4) */
      mensajeAntesDelAnterior:
        [...anteriores].reverse().filter((m) => m.rol === 'user')[1]?.texto ??
        null,
      /* el botón que tocó (sin mensaje): elegir_cliente no hereda filtros */
      boton: accion?.tipo ?? null,
      agendaSinFiltro: [],
    };

    const tarjetas: TarjetaNegocio[] = [];
    const usadas: Usada[] = [];
    if (quizaOtraSede) {
      usadas.push({
        herramienta: 'alcance (nota)',
        resumen: `«${quizaOtraSede.palabra}» puede ser la sede ${quizaOtraSede.id}, que no es suya: nota para el modelo`,
      });
    }
    if (rechazada) {
      usadas.push({
        herramienta: 'propuesta',
        resumen: `${rechazada.ref}: descartada (la rechazó por escrito)`,
      });
    }
    /* las herramientas llamadas en el turno (para el filtro) */
    const llamadas: string[] = [];
    /* y cómo terminó cada llamada: la que devolvió un error (fallo,
       argumentos malos, propuesta bloqueada o caducada) no respalda nada */
    const resultados: NonNullable<RespaldoNegocio['resultados']> = [];
    /* lo que miró de verdad cada búsqueda de huecos y cada agenda que
       salió bien (de sus datos): qué respalda «no hay hueco», «la cita
       está ahora a las…» o «Elena no tiene citas» */
    const busquedas: BusquedaDeHuecos[] = [];
    const agendas: AgendaMirada[] = [];
    let citasCreadas = 0;
    let ejecutada: EjecutadaEnElTurno | null = null;
    /* un confirmar gastó su propuesta sin hacer nada */
    let confirmarFallido: TipoPropuestaNegocio | null = null;
    /* un confirmar con la referencia de una propuesta descartada antes */
    let descartadaAntes: PropuestaDescartada | null = null;
    /* las propuestas pendientes que se perdieron en este turno al preparar
       otras (todas, en orden): su texto fijo lo dice (E6, R5M-05) */
    const descartadasEnElTurno: PropuestaNegocio[] = [];
    /* el modelo llamó a confirmar, no salió y la propuesta sigue pendiente */
    let confirmarBloqueado = false;
    /* La tarjeta de algo hecho en un mensaje anterior (confirmar con la
       referencia de lo ya ejecutado): se enseña, pero no respalda nada de
       este turno. Ni el filtro ni los textos fijos la cuentan como hecha
       ahora: para ellos solo vale lo ejecutado en este turno. */
    const yaHechas: TarjetaNegocio[] = [];
    /* los argumentos de cada herramienta del turno (botón incluido): un
       teléfono o un email que el modelo pasó a buscar_cliente o al alta */
    const argumentos: Array<Record<string, unknown>> = [];

    /* El texto del modelo en plano y sin las referencias internas que se
       le escapan: las escapadas («(k2)», «ref. k2», «k2 = …») siempre; las
       sueltas en la frase, solo si existen en el chat (al empezar el turno
       o ahora, con sus tarjetas, y la del botón que tocó). Con el artículo
       que lleva delante, también la que ya se dio en el chat aunque ya no
       exista (el contador de refs): «que sea la p24» (VS-07). Nunca los
       nombres que llevan algo así. */
    const sinRefs = (crudo: string): string =>
      sinReferenciasNegocio(
        textoPlano(crudo),
        new Set([
          ...refsAlEmpezar,
          ...refsConocidasNegocio(ctx, tarjetas, yaHechas),
          ...(accion?.ref ? [accion.ref] : []),
        ]),
        [...nombresAlEmpezar, ...nombresConRefNegocio(ctx, tarjetas, yaHechas)],
        ctx.contador,
      );
    /* Y sin los teléfonos ni los emails completos de los clientes que
       salieron en la conversación (los suyos, en sus mensajes; los de un
       alta; los que el modelo pasó a las herramientas): enmascarados como
       en las tarjetas, con o sin el prefijo del país de su empresa. Sus
       datos se revisan en la tarjeta del alta. */
    const sinContactos = async (t: string): Promise<string> => {
      const conocidos = contactosConocidosNegocio({
        mensajes: [
          texto,
          ...anteriores.filter((m) => m.rol === 'user').map((m) => m.texto),
        ],
        altas: [altaAlEmpezar, ctx.propuesta?.alta],
        argumentos,
      });
      const prefijo = conocidos.some((c) => !!c.telefono)
        ? await this.prefijoDeLaEmpresa(sesion)
        : null;
      return sinContactosCompletos(t, conocidos, prefijo);
    };

    const apuntar = (
      nombre: string,
      res: ResultadoNegocio,
      etiqueta = nombre,
    ) => {
      for (const t of res.tarjetas) {
        if (!res.ejecutada && tipoDeLoHecho(t)) yaHechas.push(t);
        else tarjetas.push(t);
      }
      usadas.push({ herramienta: etiqueta, resumen: res.resumen });
      llamadas.push(nombre);
      /* Con su nombre, no con la etiqueta «(botón)». Un confirmar de algo
         ya hecho (ya_hecha) o de un cliente que ya existía no es un error.
         Lo que intenta coger una hora y falla dice si fue por estar ocupada:
         «No conozco ese hueco_ref» no respalda «ya no está libre» (FD-08). */
      const fallo = 'error' in res.datos;
      resultados.push({
        herramienta: nombre,
        ok: !fallo,
        ...(fallo && COGEN_UNA_HORA.has(nombre)
          ? {
              ocupada: fallaPorHoraOcupada(
                typeof res.datos.error === 'string' ? res.datos.error : '',
              ),
            }
          : {}),
      });
      const buscada =
        nombre === 'buscar_huecos' ? busquedaDeHuecosDe(res.datos) : null;
      if (buscada) busquedas.push(buscada);
      const mirada = nombre === 'agenda' ? agendaMiradaDe(res.datos) : null;
      if (mirada) agendas.push(mirada);
      citasCreadas += res.citasCreadas ?? 0;
      if (res.ejecutada) ejecutada = res.ejecutada;
      if (nombre === 'confirmar' && res.descartadaAntes) {
        descartadaAntes = res.descartadaAntes;
      }
    };

    /* La propuesta que estaba pendiente antes de una herramienta y ya no lo
       está (otra la sustituyó, o se puso a mover una cita): todas las del
       turno se pasan al texto fijo (E6, R5M-05). Un confirmar no descarta
       nada. */
    const vigilarDescarte = (
      nombre: string,
      antes: PropuestaNegocio | null,
      res: ResultadoNegocio,
    ) => {
      if (
        antes &&
        nombre !== 'confirmar' &&
        !res.ejecutada &&
        ctx.propuesta?.ref !== antes.ref &&
        !descartadasEnElTurno.some((d) => d.ref === antes.ref)
      ) {
        descartadasEnElTurno.push(antes);
      }
    };

    /* El botón: su herramienta, por el mismo ejecutor que las del modelo. */
    if (boton?.herramienta) {
      const { nombre, args } = boton.herramienta;
      const propuestaAntes = ctx.propuesta;
      const vigenteAntes = propuestaVigente(ctx);
      if (nombre === 'confirmar' && propuestaAntes?.ref === args.ref) {
        turnoHerramientas.confirmadaConBoton = propuestaAntes.ref;
      }
      argumentos.push(args);
      const res = await this.herramientas.ejecutar(
        nombre,
        args,
        turnoHerramientas,
      );
      apuntar(nombre, res, `${nombre} (botón)`);
      vigilarDescarte(nombre, vigenteAntes, res);
      /* Confirmar sobre una propuesta que ya no está (caducó, otra la
         sustituyó, la rechazó, o ni se recuerda): un texto fijo corto, sin
         el modelo y sin tarjetas; no se ha hecho nada (E6). */
      if (
        nombre === 'confirmar' &&
        !res.ejecutada &&
        !res.yaExistia &&
        !('ya_hecha' in res.datos) &&
        vigenteAntes?.ref !== args.ref
      ) {
        return this.cerrarTurno({
          convId,
          turno,
          ctx,
          texto: textoDeLaQueYaNoEsta(res.descartadaAntes ?? null, idioma),
          tarjetas: [],
          restantesHoy: topes.restantesHoy,
          error: false,
          herramientas: usadas,
        });
      }
      if (
        nombre === 'confirmar' &&
        !res.ejecutada &&
        !res.yaExistia &&
        propuestaAntes?.ref === args.ref
      ) {
        confirmarFallido = propuestaAntes.tipo;
      }
      const id = `boton_${turno}`;
      mensajes.push(
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id,
              type: 'function',
              function: { name: nombre, arguments: JSON.stringify(args) },
            },
          ],
        },
        {
          role: 'tool',
          tool_call_id: id,
          name: nombre,
          content: JSON.stringify(res.datos),
        },
      );
    }

    /* Un «sí» claro escrito justo después de la tarjeta de la propuesta:
       la primera llamada tiene que usar confirmar, y solo con esto (o con
       el botón) confirmar ejecuta. Nunca otra herramienta obligada. */
    const siClaro = siClaroParaNegocio({
      texto,
      toque: !!accion,
      ctx,
      turno,
      tarjetasAnteriores: ultimaRespuesta?.tarjetas ?? null,
    });
    /* Justo detrás de un «no» del filtro, un «vale» o un «hazlo» puede ir por
       lo que no se le contestó: se le vuelve a preguntar, sin el modelo. Con
       un «sí», con el verbo de la propuesta o con el botón, adelante. */
    if (
      siClaro &&
      ctx.propuesta &&
      esTextoFueraDeTema(ultimaRespuesta?.texto) &&
      !diceSiOSuVerboNegocio(texto, ctx.propuesta)
    ) {
      const suya = repreguntaConSuTarjeta({
        ctx,
        sesion,
        anteriores,
        idioma,
        aunNo: () => true,
      });
      if (suya) {
        usadas.push({
          herramienta: 'revisión',
          resumen: 'un «vale» detrás de un «no» del filtro: vuelve a preguntar',
        });
        return this.cerrarTurno({
          convId,
          turno,
          ctx,
          texto: suya.texto,
          tarjetas: [suya.tarjeta],
          restantesHoy: topes.restantesHoy,
          error: false,
          herramientas: usadas,
        });
      }
    }
    turnoHerramientas.siClaroPara = siClaro;
    let obligada: string | null = siClaro ? 'confirmar' : null;

    /* Un «sí» claro justo después de la tarjeta de una propuesta que ya no
       está (caducó, otra la sustituyó, la rechazó): el texto fijo de la que
       ya no está, sin el modelo y sin hacer nada (E6). */
    const aUnaQueYaNoEsta = siClaro
      ? null
      : siAUnaQueYaNoEsta({
          texto,
          toque: !!accion,
          ctx,
          tarjetasAnteriores: ultimaRespuesta?.tarjetas ?? null,
        });
    if (aUnaQueYaNoEsta) {
      if (aUnaQueYaNoEsta.caducada) {
        ctx.propuesta = null;
        apuntarDescartada(ctx, aUnaQueYaNoEsta.caducada, 'caducada', turno);
      }
      const suya = propuestaDescartada(ctx, aUnaQueYaNoEsta.ref);
      usadas.push({
        herramienta: 'confirmar',
        resumen: `${aUnaQueYaNoEsta.ref}: «sí» a una propuesta que ya no está (${suya?.por ?? 'no se recuerda'}), no se hace`,
      });
      return this.cerrarTurno({
        convId,
        turno,
        ctx,
        texto: textoDeLaQueYaNoEsta(suya, idioma),
        tarjetas: [],
        restantesHoy: topes.restantesHoy,
        error: false,
        herramientas: usadas,
      });
    }

    /* «Escríbele a Ana…»: lo de dentro del mensaje no lo dice el asistente. */
    const encargo = accion
      ? null
      : encargoDeMensaje({
          canal: 'negocio',
          texto,
          anterior: ultimaRespuesta?.texto,
          suNombre: sesion.nombre,
        });
    const tarjetasDeAntes = anteriores.flatMap((m) =>
      Array.isArray(m.tarjetas)
        ? (m.tarjetas as unknown as TarjetaNegocio[])
        : [],
    );

    const zona = zonaPrincipal(sesion);
    const respaldo = (propio: string): RespaldoNegocio => {
      const pendiente = propuestaVigente(ctx);
      return {
        idioma: idiomaDelTexto(mensajeAparte(propio, encargo).suyo) ?? idioma,
        /* el de la cuenta: el de los botones del panel (V10) */
        panel: sesion.idioma,
        hoy: diaEnZona(new Date(), zona),
        mensaje,
        tarjetas: [...tarjetas],
        herramientas: [...llamadas],
        resultados: [...resultados],
        /* Con su día, su hora y su profesional: «¿La confirmas?» para otra
           hora no es lo pendiente (VS-03). */
        pendiente: pendiente
          ? {
              tipo: pendiente.tipo,
              clienteNombre: pendiente.clienteNombre,
              ...detallesDePropuesta(pendiente),
            }
          : null,
        ejecutada,
        busquedas: [...busquedas],
        agendas: [...agendas],
        ...(encargo ? { encargo } : {}),
        tarjetasDeAntes,
      };
    };

    /* D2: si la respuesta enseña la tarjeta de la propuesta pendiente o la
       de algo hecho en este turno, el texto lo pone el servidor con lo que
       dice la tarjeta (textoFijoNegocio): lo que el dueño confirma nunca
       lo contradice el texto del modelo. No cuentan las tarjetas de algo
       hecho en un mensaje anterior. Null si no enseña ninguna: entonces
       vale el texto del modelo, con el filtro. */
    const textoFijoDelTurno = (idiomaDelTurno: Idioma): string | null => {
      const pendiente = propuestaVigente(ctx);
      const zonaFija = zonaDeLaPropuestaNegocio(pendiente, ctx, sesion);
      const delTurno = huecosDelTurno(ctx, pendiente);
      return textoFijoNegocio({
        tarjetas: conUnaDeHuecos(
          sinHuecosJuntoAlAltaNegocio(
            sinLosHuecosDeLaPropuesta(
              ordenarTarjetasNegocio(
                tarjetas,
                pendiente?.ref ?? null,
                undefined,
                delTurno,
              ),
              pendiente,
            ),
            pendiente,
            mensaje,
          ),
          delTurno,
        ),
        pendiente,
        idioma: idiomaDelTurno,
        hoy: diaEnZona(new Date(), zonaFija),
        zona: zonaFija,
        paraLosHuecos: (refs) => paraLosHuecosDe(ctx, refs),
        /* las que se perdieron en este turno al preparar esta (E6, FD-01) */
        descartadas: descartadasEnElTurno.filter(
          (d) => d.ref !== pendiente?.ref,
        ),
        /* la que rechazó por escrito en este mensaje (R5M-03) */
        rechazada,
        mensaje,
        /* los botones, como los enseña el panel: en el idioma de la
           cuenta, no en el del turno (V10, msg 3492) */
        panel: sesion.idioma,
        /* la cancelación de una de sus dos citas a la misma hora, una en
           cada sede: el «Hecho» dice de cuál era (H5, msg 3956) */
        conSuSede:
          ejecutada?.tipo === 'CANCELACION' && ejecutada.conSuSede === true,
      });
    };

    let textoFinal: string | null = null;
    let modelo: string | null = null;
    let fallo = false;
    /* se cortó sin respuesta final: por tiempo o por vueltas */
    let cortado: 'tiempo' | 'vueltas' | null = null;
    let revisado = false;
    /* ya tuvo su vuelta para lo que faltaba de otro cliente (H1) */
    let completado = false;
    /* Un «sí» claro ya se sabe de qué va, y el texto de un botón lo ha
       puesto el servidor: lo demás pasa por el filtro de tema. */
    const pasaPorElFiltro = !siClaro && !delBoton;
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

    try {
      for (let vuelta = 1; vuelta <= MAX_VUELTAS; vuelta++) {
        /* Sin tiempo para otra llamada: se cierra con lo que ya hay. */
        if (Date.now() - entrada.inicio > PRESUPUESTO_TURNO_MS) {
          cortado = 'tiempo';
          this.logger.warn(
            `Asistente del negocio: turno cortado por tiempo tras ${vuelta - 1} llamadas al modelo (conversación ${convId}).`,
          );
          break;
        }
        const llamada = this.proveedor().chat(
          conNotaDeIdioma(mensajes),
          HERRAMIENTAS_NEGOCIO,
          true,
          obligada
            ? { ...opciones, herramientaObligatoria: obligada }
            : opciones,
        );
        if (vuelta === 1 && pasaPorElFiltro) {
          llamada.catch(() => undefined); // si falla, salta más abajo
          /* El filtro de tema va a la vez que ella, para no alargar el
             turno, y se espera antes de usar nada de lo que diga. */
          const { tema, tokens: delFiltro } = await this.filtroDeTema.mirar({
            canal: 'negocio',
            texto,
            antes: loQueVeElFiltro(dichos, historial),
            proveedor: this.proveedor(),
            modelo: opciones.modelo,
            mientras: llamada,
          });
          sumarTokens(delFiltro);
          /* Con su modelo, aunque la llamada falle: unos tokens sin él
             dejan al superadmin sin estimación del gasto. */
          if (delFiltro.entrada) {
            modelo = opciones.modelo ?? this.config.proveedor().modelo;
          }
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

        const pedidas: LlmToolCall[] = r.toolCalls ?? [];
        if (pedidas.length === 0) {
          /* ¿Da por hecho algo que nada respalda? Una sola llamada más
             para que lo arregle, si queda tiempo. Si la respuesta lleva el
             texto fijo de una propuesta o de algo hecho (D2), su texto no
             se usa: no hay nada que revisar. */
          const propio = sinRefs(r.content ?? '');
          const r0 = respaldo(propio);
          const sinRespaldo =
            propio && !textoFijoDelTurno(r0.idioma)
              ? afirmacionNegocioSinRespaldo(propio, r0)
              : null;
          if (
            sinRespaldo &&
            !revisado &&
            vuelta < MAX_VUELTAS &&
            Date.now() - entrada.inicio <= PRESUPUESTO_TURNO_MS
          ) {
            revisado = true;
            /* Desde aquí confirmar no ejecuta (salvo el botón). */
            turnoHerramientas.enRevision = true;
            usadas.push({
              herramienta: 'revisión',
              resumen: `decía «${sinRespaldo.tipo}» sin respaldo: se le pide corregirlo`,
            });
            mensajes.push({
              role: 'system',
              content: notaDeRevisionNegocio(sinRespaldo, propio, r0),
            });
            continue;
          }
          /* «Cancela la cita de Ana y avísala»: el mensaje ya la da por
             cancelada y no lo está. Una vuelta para prepararlo antes. */
          const sinHacerAntes =
            propio && encargo?.yHacerlo && !textoFijoDelTurno(r0.idioma)
              ? daPorHechoNegocio(propio, r0)
              : null;
          if (
            sinHacerAntes &&
            !revisado &&
            vuelta < MAX_VUELTAS &&
            Date.now() - entrada.inicio <= PRESUPUESTO_TURNO_MS
          ) {
            revisado = true;
            turnoHerramientas.enRevision = true;
            usadas.push({
              herramienta: 'revisión',
              resumen: `el mensaje da por hecho «${sinHacerAntes}»: se le pide prepararlo antes`,
            });
            mensajes.push({
              role: 'system',
              content: notaDeHacerloAntesNegocio(sinHacerAntes),
            });
            continue;
          }
          /* Pedía algo para otro cliente que nombra y el turno no le da
             nada (ni sus huecos ni una pregunta por él que se vaya a ver):
             una vuelta más con lo que falta, una sola y si queda tiempo
             (vivo 24/12, H1: 3629, 3681). Y si cabe: la búsqueda y la
             respuesta son dos vueltas más; en la última, la búsqueda no se
             haría y saldría el texto del corte (R7B-7). Si no cabe, la
             línea fija lo dice. */
          const falta =
            accion || completado
              ? null
              : await this.herramientas.loQueFaltaDelMensaje(
                  turnoHerramientas,
                  textoFijoDelTurno(r0.idioma) ? null : propio,
                );
          if (
            falta?.nota &&
            vuelta < MAX_VUELTAS - 1 &&
            Date.now() - entrada.inicio <= PRESUPUESTO_TURNO_MS
          ) {
            completado = true;
            usadas.push({
              herramienta: 'revisión',
              resumen: `faltaba lo del cliente ${falta.clienteId}: una vuelta más`,
            });
            mensajes.push({ role: 'system', content: falta.nota });
            continue;
          }
          textoFinal = r.content;
          break;
        }
        /* Última vuelta y aún quiere herramientas: se corta aquí, como al
           acabarse el tiempo. El texto que acompañaba a las herramientas
           («Mira:») no es una respuesta. */
        if (vuelta === MAX_VUELTAS) {
          cortado = 'vueltas';
          this.logger.warn(
            `Asistente del negocio: ${MAX_VUELTAS} vueltas sin respuesta final (conversación ${convId}).`,
          );
          break;
        }

        mensajes.push({
          role: 'assistant',
          content: r.content,
          tool_calls: pedidas,
        });
        for (const llamada of pedidas) {
          let args: Record<string, unknown> = {};
          try {
            const leido: unknown = JSON.parse(
              llamada.function.arguments || '{}',
            );
            if (leido && typeof leido === 'object' && !Array.isArray(leido)) {
              args = leido as Record<string, unknown>;
            }
          } catch {
            /* argumentos rotos: la herramienta contestará qué falta */
          }
          /* Un «sí» claro a la tarjeta de la propuesta pendiente: confirmar
             es el de esa propuesta, con la ref que dé el modelo (L15, msg
             3511: p25 en vez de p24). Nunca otra propuesta. */
          if (
            llamada.function.name === 'confirmar' &&
            siClaro &&
            ctx.propuesta?.ref === siClaro
          ) {
            args = { ...args, ref: siClaro };
          }
          const propuestaAntes = ctx.propuesta;
          const vigenteAntes = propuestaVigente(ctx);
          argumentos.push(args);
          const res = await this.herramientas.ejecutar(
            llamada.function.name,
            args,
            turnoHerramientas,
          );
          apuntar(llamada.function.name, res);
          vigilarDescarte(llamada.function.name, vigenteAntes, res);
          /* Gastó la propuesta sin hacer nada (no salió o caducó): un fallo
             de verdad. Si sigue ahí (bloqueado), sigue pendiente. */
          if (
            llamada.function.name === 'confirmar' &&
            !res.ejecutada &&
            !res.yaExistia &&
            !res.descartadaAntes &&
            propuestaAntes &&
            !ctx.propuesta
          ) {
            confirmarFallido ??= propuestaAntes.tipo;
          }
          /* No salió y la misma propuesta sigue pendiente: bloqueado. */
          if (
            llamada.function.name === 'confirmar' &&
            !res.ejecutada &&
            !res.yaExistia &&
            propuestaAntes &&
            ctx.propuesta?.ref === propuestaAntes.ref
          ) {
            confirmarBloqueado = true;
          }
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
      this.logger.error(
        `Asistente del negocio: el modelo no respondió (conversación ${convId}): ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    /* No es de Bookmy: el texto fijo y nada más. Si la última respuesta
       esperaba un «sí», vuelve con su tarjeta: la de antes ya no tiene los
       botones encendidos. */
    if (fueraDeTema) {
      usadas.push({ herramienta: 'filtro de tema', resumen: 'fuera de tema' });
      const suya = ensenaLaPropuesta(ultimaRespuesta, ctx.propuesta)
        ? repreguntaConSuTarjeta({
            ctx,
            sesion,
            anteriores,
            idioma,
            aunNo: () => false,
          })
        : null;
      return this.cerrarTurno({
        convId,
        turno,
        ctx,
        texto: textoFueraDeTema('negocio', idioma, suya?.texto),
        tarjetas: suya ? [suya.tarjeta] : [],
        restantesHoy: topes.restantesHoy,
        error: false,
        herramientas: usadas,
        modelo,
        tokens,
      });
    }

    /* El turno del primer paso de llevar una cita a otra sede (su reserva
       nueva allí, preparada ahora): la respuesta es solo esa reserva. Ni
       la tarjeta de citas con esa cita ni huecos para moverla dentro de
       su sede: al elegir uno, la reserva nueva se descartaría (vivo 25/12,
       3946-3947; revisión H3). */
    const primerPaso = propuestaVigente(ctx);
    const lleva =
      primerPaso?.turno === turno ? (primerPaso.llevaLaCita ?? null) : null;
    if (lleva != null) {
      const sobra = (x: TarjetaNegocio) =>
        (x.tipo === 'citas' && x.citas.some((c) => c.id === lleva)) ||
        (x.tipo === 'huecos' &&
          x.huecos.some(
            (h) => ctx.huecos.find((c) => c.ref === h.ref)?.citaId === lleva,
          ));
      for (let i = tarjetas.length - 1; i >= 0; i--) {
        if (sobra(tarjetas[i])) tarjetas.splice(i, 1);
      }
    }

    /* Cortado (por tiempo o por vueltas): un texto fijo que encaje con lo
       que pasó y todas las tarjetas que ya hay (lo hecho nunca se pierde),
       con qué es cada una (S4, L08).
       Las referencias internas que se le escapen al modelo no salen, ni
       los contactos completos de los clientes. */
    let textoLimpio = cortado
      ? textoDeCorteNegocio(tarjetas, idioma, confirmarFallido, yaHechas, {
          fijo: textoFijoDelTurno(idioma),
          paraLosHuecos: (refs) => paraLosHuecosDe(ctx, refs),
          panel: sesion.idioma,
          /* la de antes que sigue pendiente: no «nada que confirmar» (R6B-4) */
          pendiente: propuestaVigente(ctx),
        })
      : await sinContactos(sinRefs(textoFinal ?? ''));
    /* El del modelo, pulido antes del filtro: sin listas numeradas, sin
       comillas en los nombres y con los nombres como en las tarjetas
       (FS-06). Nunca un texto fijo. */
    if (!cortado && textoLimpio) {
      textoLimpio = pulirTextoNegocio(textoLimpio, {
        idioma: idiomaDelTexto(textoLimpio) ?? idioma,
        nombres: nombresDelTurnoNegocio(
          ctx,
          tarjetas,
          yaHechas,
          sesion.alcance.sedes,
        ),
      });
    }
    const sinTarjetas = tarjetas.length === 0 && yaHechas.length === 0;
    if (cortado && sinTarjetas) fallo = true;

    /* El alta pendiente con un mensaje que pide algo más («… y le pones el
       corte el miércoles 13 a las 17»): el texto promete seguir con ello al
       confirmarla, así que se apunta en el alta (R6B-3). */
    const altaAlAcabar = propuestaVigente(ctx);
    if (
      altaAlAcabar?.tipo === 'ALTA_CLIENTE' &&
      mensaje &&
      pideAlgoMasQueElAlta(mensaje)
    ) {
      apuntarLoDemasDelAlta(altaAlAcabar, mensaje);
    }

    /* D2: con la tarjeta de la propuesta pendiente o la de algo hecho en
       este turno, el texto es el fijo de la tarjeta (nunca el del modelo,
       sin filtro y sin volver a pedir el «sí»). El del corte manda. Si un
       Confirmar no salió o vuelve algo hecho antes, el aviso va delante. */
    /* En el idioma del turno: el de las tarjetas (R4M-11). */
    const idiomaFijo = idioma;
    const fijo = cortado ? null : textoFijoDelTurno(idiomaFijo);
    if (fijo) {
      const yaHecha =
        yaHechas.map(tipoDeLoHecho).find((t) => t !== null) ?? null;
      textoLimpio =
        confirmarFallido && !diceQueNoSalio(fijo)
          ? `${textoNegocioConfirmarFallido(confirmarFallido, idiomaFijo)} ${fijo}`
          : yaHecha
            ? `${textoNegocioYaHecha(yaHecha, idiomaFijo)} ${fijo}`
            : fijo;
      /* El alta que pedía algo más, confirmada en este turno, sin nada
         preparado después ni huecos para elegir: lo demás no se da por
         seguido; se dice qué viene ahora (R6B-3), o la pregunta de lo de
         siempre si se mandó hacer (sin sede o sin servicio en su mensaje,
         a un cliente nuevo se le pregunta, R8A-7). (Se apunta dentro de
         apuntar: TypeScript no lo ve.) */
      const hecha = ejecutada as EjecutadaEnElTurno | null;
      if (
        hecha?.tipo === 'ALTA_CLIENTE' &&
        hecha.loDemas &&
        !propuestaVigente(ctx) &&
        !tarjetas.some((t) => t.tipo === 'huecos')
      ) {
        const pregunta = turnoHerramientas.preguntaDeSiempre;
        textoLimpio = `${textoLimpio} ${
          pregunta
            ? textoNegocioPreguntaDeSiempre(pregunta, idiomaFijo)
            : textoNegocioLoDemasSinPreparar(idiomaFijo)
        }`;
      }
      /* Duodécima ronda (M1): la reserva confirmada era el primer paso de
         llevar a su sede una cita del cliente de otra. Sin nada preparado
         después ni huecos para elegir, se le pregunta si le prepara ya la
         cancelación de esa: solo se pregunta (la cancelación va con su
         tarjeta y su «sí»). */
      const otra = hecha?.tipo === 'RESERVA' ? hecha.cancelarDespues : null;
      if (
        otra &&
        !propuestaVigente(ctx) &&
        !tarjetas.some((t) => t.tipo === 'huecos')
      ) {
        const zonaDeLaOtra =
          sesion.alcance.sedes.find((s) => s.nombre === otra.sedeNombre)
            ?.zona ?? zonaPrincipal(sesion);
        const ofrece = textoNegocioOfreceCancelar(
          otra,
          idiomaFijo,
          diaEnZona(new Date(), zonaDeLaOtra),
        );
        if (ofrece) textoLimpio = `${textoLimpio} ${ofrece}`;
        /* Lo que ofrece se recuerda el turno siguiente: su «sí» solo
           prepara la cancelación de esa cita (revisión R9C-4). */
        if (ofrece && hecha?.cancelarDespuesCitaId != null) {
          ctx.cancelacionOfrecida = {
            citaId: hecha.cancelarDespuesCitaId,
            turno,
            servicio: otra.servicio,
            dia: otra.dia,
            hora: otra.hora,
            sedeNombre: otra.sedeNombre,
          };
        }
      }
      /* «Cancélala y avísala»: el texto fijo no decía nada de lo segundo.
         Lo pidió con la propuesta, o al confirmarla. */
      if (
        hecha &&
        hecha.tipo !== 'ALTA_CLIENTE' &&
        !otra &&
        !propuestaVigente(ctx) &&
        (pideAvisarle(turnoHerramientas.mensajeAnterior) ||
          pideAvisarle(mensaje))
      ) {
        textoLimpio = `${textoLimpio} ${textoNegocioQuienAvisa(hecha.tipo, idiomaFijo)}`;
      }
    }
    if (!textoLimpio) {
      textoLimpio = textoDeRespaldoNegocio(tarjetas, idioma, yaHechas);
      if (sinTarjetas) fallo = true;
    }

    /* El modelo llamó a confirmar con la referencia de una propuesta que
       ya no está (E6): lo dice el texto fijo, nunca el del modelo («esa
       hora ya no está libre»); con el texto fijo de una tarjeta, delante. */
    const noEsta: PropuestaDescartada | null =
      descartadaAntes && !ejecutada && !cortado ? descartadaAntes : null;
    if (noEsta) {
      const aviso = textoDeLaQueYaNoEsta(noEsta, idioma);
      textoLimpio = fijo ? `${aviso} ${textoLimpio}` : aviso;
    }

    /* Duodécima ronda (NU2; vivo 25/12, 3852 → 3855): a un cliente sin
       servicio ni sede de siempre, si el mensaje no dice ninguno de los
       dos, una sola pregunta por las dos cosas. Si el turno no hizo,
       preparó ni enseñó nada más (solo la tarjeta de ese cliente) y el
       modelo no pregunta las dos («¿Qué servicio quieres reservarle a
       Marina Nunez?»), su pregunta es la que se le dio, fija (como tras
       confirmar su alta, R8A-7). Si ninguna herramienta la puso (miró su
       agenda, o nada, con el cliente ya en la memoria), se mira aquí
       (revisión R9A-7). */
    const sinNadaMas =
      !cortado &&
      !fijo &&
      !noEsta &&
      !ejecutada &&
      !yaHechas.length &&
      tarjetas.every((x) => x.tipo === 'clientes');
    const preguntaDeSiempre = sinNadaMas
      ? await this.herramientas.preguntaDeSiempreDelTurno(turnoHerramientas)
      : null;
    if (
      preguntaDeSiempre?.servicio &&
      preguntaDeSiempre.sedes.length >= 2 &&
      tarjetas.every(
        (x) =>
          x.tipo === 'clientes' &&
          x.clientes.every((c) => c.nombre === preguntaDeSiempre.nombre),
      )
    ) {
      textoLimpio = conLaPreguntaDeSiempreNegocio(
        textoLimpio,
        preguntaDeSiempre,
        idioma,
      );
    }

    /* Prueba en vivo del 25/12 por la noche (H4, 3876-3877; H1,
       3978-3979): buscó como cliente a alguien de su equipo y el turno no
       enseñó ni preparó nada más. Si así eligió por escrito uno de los
       huecos de «¿quién está libre…?» («El de las 10 con Ivan Torres»),
       se le pregunta para quién es, con el texto fijo de tocarlo; si pedía
       huecos o una reserva con él y nadie ha dicho el servicio, de cuál.
       Nunca el «puedo darlo de alta» del modelo. */
    const delEquipo =
      sinNadaMas && !tarjetas.length
        ? turnoHerramientas.profesionalSinCliente
        : undefined;
    const porSuEquipo = delEquipo?.hueco
      ? textoNegocioParaQuien(delEquipo.hueco, idioma)
      : delEquipo?.preguntaElServicio
        ? textoNegocioServicioConElProfesional(delEquipo.nombre, idioma)
        : null;
    if (porSuEquipo) textoLimpio = porSuEquipo;

    /* Prueba en vivo del 25/12 por la noche (S4, 3900-3901): el cliente
       del mensaje no está (buscar_cliente no dio con nadie) y el turno no
       enseñó ni preparó nada: se le pregunta solo por el cliente, sin el
       «¿Qué servicio le reservo?» de alguien que aún no se ha encontrado. */
    if (
      sinNadaMas &&
      !tarjetas.length &&
      !porSuEquipo &&
      clienteSinEncontrar(turnoHerramientas)
    ) {
      textoLimpio = sinLaPreguntaDelServicioNegocio(textoLimpio);
    }

    /* Nunca se dice que algo está hecho o preparado sin respaldo: si aun
       así lo dice, va el texto fijo del filtro. */
    let sustituido = false;
    if (!cortado && !fijo && !noEsta && !porSuEquipo) {
      const r1 = respaldo(textoLimpio);
      const sinRespaldo = afirmacionNegocioSinRespaldo(textoLimpio, r1);
      if (sinRespaldo) {
        sustituido = true;
        this.logger.warn(
          `Asistente del negocio: texto sin respaldo («${sinRespaldo.tipo}») sustituido (conversación ${convId}).`,
        );
        usadas.push({
          herramienta: 'revisión',
          resumen: `texto sustituido: decía «${sinRespaldo.tipo}» sin respaldo`,
        });
        const delFiltro = textoNegocioSinRespaldo(
          sinRespaldo,
          r1,
          textoLimpio,
        );
        /* Un confirmar que no salió en este turno: el aviso no se pierde.
           Si se enseña la tarjeta de algo hecho antes, el texto lo dice. */
        const yaHecha =
          yaHechas.map(tipoDeLoHecho).find((t) => t !== null) ?? null;
        textoLimpio =
          confirmarFallido && !diceQueNoSalio(delFiltro)
            ? `${textoNegocioConfirmarFallido(confirmarFallido, r1.idioma)} ${delFiltro}`
            : yaHecha
              ? `${textoNegocioYaHecha(yaHecha, r1.idioma)} ${delFiltro}`
              : delFiltro;
      }
    }

    /* El texto del modelo en español (nunca un texto fijo), de tú y con
       «al jueves» en vez de «a el jueves»: una lista cerrada que solo
       cambia lo seguro (VS-08, VN-04, RD-05). */
    if (
      !cortado &&
      !fijo &&
      !noEsta &&
      !sustituido &&
      !porSuEquipo &&
      (idiomaDelTexto(textoLimpio) ?? idioma) === 'es'
    ) {
      /* De tú al dueño; a su clienta, como él haya pedido. */
      textoLimpio = trozosDeLaRespuesta(
        conContraccionesNegocio(textoLimpio),
        encargo,
      )
        .map((t) => (t.paraOtro ? t.texto : deTuNegocio(t.texto)))
        .join('');
    }

    /* Lo de este turno y, detrás, lo hecho antes (si es del mismo tipo,
       gana lo de este turno). */
    const pendiente = propuestaVigente(ctx);
    /* Sin la tarjeta de los huecos de la que sale la propuesta: ya está
       elegido, y con ella al lado un «sí» escrito no valdría (R4M-02). */
    let mostradas = sinHuecosJuntoAlAltaNegocio(
      sinLosHuecosDeLaPropuesta(
        ordenarTarjetasNegocio(
          [...yaHechas, ...tarjetas],
          pendiente?.ref ?? null,
          (ref) => ctx.citas.find((c) => c.ref === ref)?.inicio ?? null,
          huecosDelTurno(ctx, pendiente),
        ),
        pendiente,
      ),
      pendiente,
      mensaje,
    );

    /* Volvía a pedir el «sí» de la propuesta sin su tarjeta: el siguiente
       «sí» no valdría y el botón de antes ya no está activo. Vuelve su
       tarjeta, con una pregunta fija (nunca el texto del modelo). Tras
       algo que no es un «sí» claro, solo con la lista cerrada de lo que no
       cambia nada (D3, en vuelveAPedirElSiNegocio). Con el texto fijo de
       una tarjeta (D2) no hace falta. La puerta del «sí» no cambia. */
    if (
      pendiente &&
      !cortado &&
      !fallo &&
      !sustituido &&
      !fijo &&
      !noEsta &&
      !porSuEquipo &&
      vuelveAPedirElSiNegocio({
        texto: textoLimpio,
        mensaje: accion ? null : texto,
        ctx,
        turno,
        tarjetas: mostradas,
        confirmarBloqueado,
      })
    ) {
      /* Lo dice igual que la tarjeta que vuelve (sus fechas, ya de hoy), en
         el idioma del turno, como ella. Si quería que saliera (la puerta
         paró su confirmar, o lo que escribió era un «sí»), dice antes que
         aún no está hecha (undécima ronda, 3727). */
      const suya = repreguntaConSuTarjeta({
        ctx,
        sesion,
        anteriores,
        idioma,
        aunNo: (p) =>
          confirmarBloqueado ||
          quiereConfirmarNegocio(accion ? null : texto, p),
      });
      if (suya) {
        this.logger.warn(
          `Asistente del negocio: pedía el «sí» sin su tarjeta; vuelve con ella (conversación ${convId}).`,
        );
        usadas.push({
          herramienta: 'revisión',
          resumen: 'pedía el «sí» sin su tarjeta: pregunta fija con ella',
        });
        /* con lo que solo informa al lado, si lo había (FD-09) */
        mostradas = [suya.tarjeta, ...mostradas];
        textoLimpio = suya.texto;
      }
    }

    /* Lo que pedía para otro cliente y sigue sin nada: se dice con una
       frase fija, nunca se pierde en silencio (vivo 24/12, H1). */
    const sinHacer =
      accion || fallo
        ? null
        : await this.herramientas.loQueFaltaDelMensaje(
            turnoHerramientas,
            cortado || fijo || sustituido || noEsta || porSuEquipo
              ? null
              : textoLimpio,
          );
    if (sinHacer) {
      usadas.push({
        herramienta: 'revisión',
        resumen: `lo del cliente ${sinHacer.clienteId} sin hacer: se dice`,
      });
      textoLimpio = `${textoLimpio} ${sinHacer.linea}`;
    }

    /* El mensaje para su clienta da por hecho algo que aquí no se ha hecho:
       se le dice, para que la cita no se quede en la agenda. */
    const soloElMensaje =
      cortado || fijo || sustituido || noEsta || porSuEquipo
        ? null
        : daPorHechoNegocio(textoLimpio, respaldo(textoLimpio));
    if (soloElMensaje) {
      usadas.push({
        herramienta: 'revisión',
        resumen: `el mensaje da por hecho «${soloElMensaje}»: se dice que es solo el mensaje`,
      });
      textoLimpio = `${textoLimpio}\n\n${avisoDeSoloElMensaje('negocio', idioma, soloElMensaje)}`;
    }

    return this.cerrarTurno({
      convId,
      turno,
      ctx,
      texto: textoLimpio,
      tarjetas: mostradas,
      restantesHoy: topes.restantesHoy,
      error: fallo,
      herramientas: usadas,
      modelo,
      tokens,
      citasCreadas,
    });
  }

  /** Cierre del turno: el mensaje y la memoria, soltando el turno. */
  private async cerrarTurno(p: {
    convId: string;
    turno: number;
    ctx: MemoriaNegocio;
    texto: string;
    tarjetas: TarjetaNegocio[];
    restantesHoy: number;
    error: boolean;
    herramientas?: Usada[];
    modelo?: string | null;
    tokens?: { entrada: number; salida: number };
    citasCreadas?: number;
  }): Promise<RespuestaChatNegocio> {
    /* `turnos` ya se subió al reclamar el turno: aquí no se toca. */
    const memoria: MemoriaNegocio = { ...p.ctx, enCurso: null };
    const [mensaje, cierre] = await this.prisma.$transaction([
      this.prisma.asistenteMensaje.create({
        data: {
          conversacionId: p.convId,
          rol: 'assistant',
          texto: p.texto,
          tarjetas: p.tarjetas as unknown as Prisma.InputJsonValue,
          ...(p.herramientas?.length
            ? {
                herramientas:
                  p.herramientas as unknown as Prisma.InputJsonValue,
              }
            : {}),
          modelo: p.modelo ?? null,
          tokensEntrada: p.tokens?.entrada || null,
          tokensSalida: p.tokens?.salida || null,
          error: p.error,
        },
        select: {
          id: true,
          rol: true,
          texto: true,
          tarjetas: true,
          createdAt: true,
        },
      }),
      this.prisma.asistenteConversacion.updateMany({
        where: { id: p.convId, turnos: p.turno },
        data: {
          contexto: memoria as unknown as Prisma.InputJsonValue,
          ...(p.citasCreadas
            ? { reservas: { increment: p.citasCreadas } }
            : {}),
        },
      }),
    ]);
    if (cierre.count === 0) {
      this.logger.warn(
        `Asistente del negocio: el turno ${p.turno} de la conversación ${p.convId} acabó después de caducar; su memoria no se guarda.`,
      );
    }
    return {
      conversacionId: p.convId,
      mensaje: visible(mensaje),
      restantesHoy: Math.max(0, p.restantesHoy),
    };
  }
}
