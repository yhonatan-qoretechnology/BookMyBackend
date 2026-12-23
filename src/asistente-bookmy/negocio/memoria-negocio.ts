/* ============================================================
   Memoria corta del chat del negocio (panel)
   ------------------------------------------------------------
   Va en asistente_conversaciones.contexto, con su propia forma
   (versión «negocio-1»), distinta de la de la app. Al modelo no
   se le reenvían los resultados de las herramientas de turnos
   pasados: se le reenvía el texto y esta nota con lo que importa
   para seguir (clientes, huecos y citas con sus referencias, el
   cliente en foco y la propuesta pendiente).

   Referencias: k (cliente), h (hueco), c (cita) y p (propuesta),
   todas con un mismo contador: una referencia vieja nunca apunta
   a otra cosa.
============================================================ */
import {
  ClienteEnTarjeta,
  TarjetaCancelacion,
  TramoGuardado,
  TurnoEnCurso,
} from '../asistente-bookmy.tipos';
import {
  ahoraLegible,
  diaDeLaSemana,
  fechaRelativa,
  Idioma,
} from '../logica/formato';
import { normalizarClave } from '../logica/horario';
import { TipoPropuestaNegocio } from '../logica/negocio/consentimiento-negocio';
import { diaEnZona, minutosEnZona, sumarDias } from '../logica/tiempo';
import { SesionNegocio, TarjetaNegocio } from './asistente-negocio.tipos';

export const VERSION_MEMORIA_NEGOCIO = 'negocio-1';

/** Minutos que vale una propuesta antes de tener que volver a prepararla. */
export const VIGENCIA_PROPUESTA_NEGOCIO_MIN = 20;

/**
 * Minutos que dura la intención de mover una cita (botón Mover o una
 * búsqueda con cita_ref) si no se usa: después se olvida. Además, solo
 * vale en el turno en que se apuntó o se usó y en el siguiente.
 */
export const VIGENCIA_MOVER_MIN = 20;

/**
 * Turnos que valen, tras el suyo, las citas posibles de un mensaje que
 * pidió mover una cita sin decir cuál (moverPedido).
 */
export const TURNOS_MOVER_PEDIDO = 2;

/** Clientes que se recuerdan como mucho (los más recientes). */
const MAX_CLIENTES = 24;

/** Servicios y profesionales ya vistos que se recuerdan como mucho. */
const MAX_SERVICIOS_VISTOS = 12;
const MAX_PROFESIONALES_VISTOS = 20;

/** El mayor número de referencia que acepta el panel (REF_NEGOCIO: 4 cifras). */
const MAX_REF = 9999;

/** Un cliente enseñado en el chat. */
export interface ClienteRecordado {
  ref: string;
  /** users.id */
  id: number;
  nombre: string;
  /** enmascarado: «…678 · a***@gmail.com» */
  contacto: string | null;
  /** salió por una búsqueda exacta (email o teléfono completos) fuera de la cartera */
  deFuera: boolean;
  /** se dio de alta en esta conversación */
  creadoAqui: boolean;
  /**
   * El último turno en que salió en una búsqueda, se eligió, se le preparó
   * una reserva o se dio de alta: dice si es de ahora o de hace un rato.
   * Los guardados antes de existir el campo no lo traen (de hace un rato).
   */
  turno?: number;
}

/** Un hueco enseñado (una reserva = un servicio: un solo tramo). */
export interface HuecoNegocio {
  ref: string;
  sedeId: number;
  sede: string;
  /** YYYY-MM-DD y HH:mm, en la hora de la sede */
  dia: string;
  hora: string;
  profesionalId: number;
  profesional: string;
  tramo: TramoGuardado;
  /** se buscó para mover esta cita (buscar_huecos con cita_ref); si no, null */
  citaId: number | null;
  /**
   * Reserva nueva: el cliente (users.id) para el que se buscó, el que
   * estaba en foco al buscar; null si no había ninguno. Los huecos
   * guardados antes de existir el campo no lo traen: como null.
   */
  clienteId?: number | null;
  /**
   * Hueco de reserva nueva de una búsqueda que se pidió con palabras de
   * mover una cita («mueve la cita de Elena…») sin saber cuál: al elegirlo
   * nunca se prepara una reserva sin más. clienteId: el cliente del que
   * hablaba el mensaje (o el de la última agenda de un cliente), si se sabe.
   */
  pidioMover?: { clienteId: number | null } | null;
}

/** Un servicio ya visto en el chat, con su id: así no hay que inventarlo. */
export interface ServicioVisto {
  /** services.id */
  id: number;
  nombre: string;
  /** sedes (de su alcance) donde se vio que se puede reservar */
  sedes: number[];
}

/** Un profesional ya visto en el chat, con su id. */
export interface ProfesionalVisto {
  /** profesional.id */
  id: number;
  nombre: string;
  /** la sede con la que se vio (null si no se sabe) */
  sedeId: number | null;
}

/** Una cita enseñada (agenda). */
export interface CitaRecordada {
  ref: string;
  id: number;
  sedeId: number;
  clienteId: number;
  clienteNombre: string;
  /** una línea para la nota de contexto */
  resumen: string;
  /*
   * Lo que se vio al enseñarla (las guardadas antes de existir estos
   * campos no los traen: no cuentan para mover una cita por palabras).
   */
  /** el turno en que la enseñó la agenda por última vez */
  turno?: number;
  /** si entonces aún se podía cancelar o mover */
  modificable?: boolean;
  /** services.id */
  servicioId?: number;
  /** cuándo empieza (ISO): ordena las citas de varias agendas del turno */
  inicio?: string;
}

/** Lo que se enseña de una cita en las tarjetas de cancelar y mover. */
export type DatosDeCita = TarjetaCancelacion['cita'];

/**
 * Otra cita próxima del cliente de una reserva: con ella se avisa de que
 * la reserva crea otra cita (no mueve la que ya tiene).
 */
export interface OtraCitaDelCliente {
  /** YYYY-MM-DD, en la hora de su sede */
  dia: string;
  /** HH:MM, en la hora de su sede */
  hora: string;
  servicio: string;
  profesional: string | null;
  sedeNombre: string | null;
}

/** La propuesta que espera su Confirmar. Una a la vez. */
export interface PropuestaNegocio {
  ref: string;
  tipo: TipoPropuestaNegocio;
  /** turno en que se enseñó: un «sí» escrito exige un turno posterior */
  turno: number;
  expiraEn: string;
  /** el cliente (users.id); en un alta, null hasta crearlo */
  clienteId: number | null;
  clienteNombre: string | null;
  /** como va en las tarjetas (contacto enmascarado) */
  cliente: ClienteEnTarjeta | null;
  /** RESERVA */
  reserva?: {
    sedeId: number;
    sede: string;
    direccion: string | null;
    dia: string;
    hora: string;
    tramo: TramoGuardado;
    notas: string | null;
  };
  /**
   * RESERVA: las otras citas próximas del cliente (los 30 días siguientes,
   * sin las anuladas, de su alcance; 3 como mucho, la más cercana
   * primero). Sin el campo (o vacío), no tiene ninguna.
   */
  otrasCitas?: OtraCitaDelCliente[];
  /** RESERVA: tiene más otras citas próximas que las de otrasCitas. */
  masOtrasCitas?: true;
  /**
   * RESERVA y CAMBIO: el hueco del que sale (su ref). Su tarjeta de huecos
   * no va al lado de la propuesta: si no, un «sí» escrito no valdría.
   */
  huecoRef?: string;
  /** CANCELACION y CAMBIO: la cita y cómo se enseña */
  citaId?: number;
  cita?: DatosDeCita;
  /** CAMBIO */
  cambio?: {
    sedeId: number;
    servicio: string;
    sede: string;
    profesionalAnteriorId: number;
    /**
     * Cuándo empieza ahora la cita (ISO): con el inicio nuevo, dice si se
     * adelanta o se retrasa («adelántala» solo confirma si se adelanta).
     * Las propuestas guardadas antes de existir el campo no lo traen.
     */
    inicioAnterior?: string;
    duracion: number;
    nuevo: {
      dia: string;
      hora: string;
      /** ISO */
      inicio: string;
      fin: string;
      profesionalId: number;
      profesional: string;
    };
  };
  /** ALTA_CLIENTE: lo que escribió quien da el alta. Nunca una contraseña. */
  alta?: { nombre: string; telefono: string; email: string };
}

/** Un «muévela» sin saber qué cita: de quién hablaba y qué citas podían ser. */
export interface MoverPedido {
  turno: number;
  /** users.id de los clientes de los que hablaba (puede ir vacío) */
  clientes: number[];
  /** refs de las citas que podían ser (puede ir vacío: aún no se conocen) */
  citas: string[];
}

/** Lo último que se ejecutó: si llega otra vez su Confirmar, no se repite. */
export interface EjecucionNegocio {
  ref: string;
  tipo: TipoPropuestaNegocio;
  turno: number;
  clienteNombre: string | null;
  tarjeta: TarjetaNegocio;
}

export interface MemoriaNegocio {
  version: typeof VERSION_MEMORIA_NEGOCIO;
  contador: number;
  clientes: ClienteRecordado[];
  huecos: HuecoNegocio[];
  citas: CitaRecordada[];
  propuesta: PropuestaNegocio | null;
  /** users.id del cliente en foco (el elegido o el único encontrado) */
  clienteFoco: number | null;
  /**
   * ref de la cita que quiere mover (botón Mover o búsqueda con cita_ref).
   * Dura hasta que se prepara el cambio, empieza otra cosa (otra propuesta,
   * otro cliente elegido o una búsqueda de reserva nueva), pasa un turno
   * sin usarla o caduca. Nunca la pone lo que se escribe.
   */
  citaAMover: string | null;
  /**
   * hasta cuándo vale citaAMover: la ref a la que se le puso la hora, la
   * hora (ISO) y el turno en que se apuntó o se usó por última vez (vale
   * ese turno y el siguiente). Sin turno (memorias de antes), no vale.
   * porBusqueda: la apuntó una búsqueda con su cita_ref (no el botón
   * Mover): entonces no se aplica sola a una búsqueda sin cita_ref.
   */
  citaAMoverVence: {
    ref: string;
    hasta: string;
    turno?: number;
    porBusqueda?: true;
  } | null;
  /**
   * Pidió con palabras mover una cita sin que se sepa cuál: en qué turno,
   * de quién hablaba (users.id) y qué citas podían ser (refs). Vale ese
   * turno y los TURNOS_MOVER_PEDIDO siguientes: una búsqueda de huecos
   * sin cita_ref las devuelve para que se pase la buena. Nunca se elige
   * sola.
   */
  moverPedido?: MoverPedido | null;
  /**
   * La última agenda de un cliente (agenda con cliente_ref): de quién y en
   * qué turno. «Muévela» justo después habla de una de sus citas.
   */
  agendaDeCliente?: { turno: number; clienteId: number } | null;
  /** servicios ya vistos (buscar_servicio, buscar_huecos), con su id */
  servicios: ServicioVisto[];
  /** profesionales ya vistos (ver_negocio, buscar_servicio, buscar_huecos), con su id */
  profesionales: ProfesionalVisto[];
  ultimaEjecutada: EjecucionNegocio | null;
  /** el turno que se está respondiendo (cerrojo con caducidad) */
  enCurso: TurnoEnCurso | null;
  /** el idioma en que escribió claro por última vez */
  idiomaEscrito: Idioma | null;
}

export function memoriaNegocioVacia(): MemoriaNegocio {
  return {
    version: VERSION_MEMORIA_NEGOCIO,
    contador: 0,
    clientes: [],
    huecos: [],
    citas: [],
    propuesta: null,
    clienteFoco: null,
    citaAMover: null,
    citaAMoverVence: null,
    moverPedido: null,
    agendaDeCliente: null,
    servicios: [],
    profesionales: [],
    ultimaEjecutada: null,
    enCurso: null,
    idiomaEscrito: null,
  };
}

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const conRefEId = (v: unknown): boolean =>
  esObjeto(v) && typeof v.ref === 'string' && typeof v.id === 'number';

function leerEnCurso(valor: unknown): TurnoEnCurso | null {
  if (!esObjeto(valor)) return null;
  const { turno, hasta } = valor;
  return typeof turno === 'number' && typeof hasta === 'string'
    ? { turno, hasta }
    : null;
}

const TIPOS: readonly TipoPropuestaNegocio[] = [
  'RESERVA',
  'CANCELACION',
  'CAMBIO',
  'ALTA_CLIENTE',
];

function leerPropuesta(valor: unknown): PropuestaNegocio | null {
  if (!esObjeto(valor)) return null;
  const p = valor as Partial<PropuestaNegocio>;
  return typeof p.ref === 'string' &&
    typeof p.turno === 'number' &&
    typeof p.expiraEn === 'string' &&
    !!p.tipo &&
    TIPOS.includes(p.tipo)
    ? (valor as unknown as PropuestaNegocio)
    : null;
}

function leerEjecutada(valor: unknown): EjecucionNegocio | null {
  if (!esObjeto(valor)) return null;
  const e = valor as Partial<EjecucionNegocio>;
  return typeof e.ref === 'string' &&
    typeof e.turno === 'number' &&
    !!e.tipo &&
    TIPOS.includes(e.tipo) &&
    esObjeto(e.tarjeta)
    ? {
        ref: e.ref,
        tipo: e.tipo,
        turno: e.turno,
        clienteNombre:
          typeof e.clienteNombre === 'string' ? e.clienteNombre : null,
        tarjeta: e.tarjeta,
      }
    : null;
}

function leerVence(valor: unknown): MemoriaNegocio['citaAMoverVence'] {
  if (!esObjeto(valor)) return null;
  const { ref, hasta, turno, porBusqueda } = valor;
  return typeof ref === 'string' &&
    typeof hasta === 'string' &&
    !Number.isNaN(Date.parse(hasta))
    ? {
        ref,
        hasta,
        ...(typeof turno === 'number' ? { turno } : {}),
        ...(porBusqueda === true ? { porBusqueda: true as const } : {}),
      }
    : null;
}

function leerMoverPedido(valor: unknown): MoverPedido | null {
  if (!esObjeto(valor)) return null;
  const { turno, clientes, citas } = valor;
  if (typeof turno !== 'number') return null;
  return {
    turno,
    clientes: Array.isArray(clientes)
      ? clientes.filter((x): x is number => typeof x === 'number')
      : [],
    citas: Array.isArray(citas)
      ? citas.filter((x): x is string => typeof x === 'string')
      : [],
  };
}

function leerAgendaDeCliente(
  valor: unknown,
): MemoriaNegocio['agendaDeCliente'] {
  if (!esObjeto(valor)) return null;
  const { turno, clienteId } = valor;
  return typeof turno === 'number' && typeof clienteId === 'number'
    ? { turno, clienteId }
    : null;
}

const conIdYNombre = (v: unknown): boolean =>
  esObjeto(v) && typeof v.id === 'number' && typeof v.nombre === 'string';

function leerServicios(valor: unknown): ServicioVisto[] {
  if (!Array.isArray(valor)) return [];
  return valor.filter(conIdYNombre).map((s: Record<string, unknown>) => ({
    id: s.id as number,
    nombre: s.nombre as string,
    sedes: Array.isArray(s.sedes)
      ? s.sedes.filter((x): x is number => typeof x === 'number')
      : [],
  }));
}

function leerProfesionales(valor: unknown): ProfesionalVisto[] {
  if (!Array.isArray(valor)) return [];
  return valor.filter(conIdYNombre).map((p: Record<string, unknown>) => ({
    id: p.id as number,
    nombre: p.nombre as string,
    sedeId: typeof p.sedeId === 'number' ? p.sedeId : null,
  }));
}

/**
 * Lee el JSON guardado sin fiarse de su forma. Una conversación recién
 * creada con la memoria de la app (u otra forma cualquiera) empieza
 * vacía; el cerrojo del turno se respeta venga de donde venga. La
 * intención de mover una cita que ya caducó se olvida al leerla (antes
 * de que un botón pueda volver a ponerla).
 */
export function leerMemoriaNegocio(
  valor: unknown,
  ahora = Date.now(),
): MemoriaNegocio {
  const base = memoriaNegocioVacia();
  if (!esObjeto(valor)) return base;
  base.enCurso = leerEnCurso(valor.enCurso);
  if (valor.version !== VERSION_MEMORIA_NEGOCIO) return base;
  const v = valor as Partial<MemoriaNegocio>;
  const leida: MemoriaNegocio = {
    ...base,
    contador:
      typeof v.contador === 'number' && v.contador >= 0 ? v.contador : 0,
    clientes: Array.isArray(v.clientes) ? v.clientes.filter(conRefEId) : [],
    huecos: Array.isArray(v.huecos)
      ? v.huecos.filter(
          (h) => esObjeto(h) && typeof h.ref === 'string' && esObjeto(h.tramo),
        )
      : [],
    citas: Array.isArray(v.citas) ? v.citas.filter(conRefEId) : [],
    propuesta: leerPropuesta(v.propuesta),
    clienteFoco: typeof v.clienteFoco === 'number' ? v.clienteFoco : null,
    citaAMover: typeof v.citaAMover === 'string' ? v.citaAMover : null,
    citaAMoverVence: leerVence(v.citaAMoverVence),
    moverPedido: leerMoverPedido(v.moverPedido),
    agendaDeCliente: leerAgendaDeCliente(v.agendaDeCliente),
    servicios: leerServicios(v.servicios),
    profesionales: leerProfesionales(v.profesionales),
    ultimaEjecutada: leerEjecutada(v.ultimaEjecutada),
    idiomaEscrito:
      v.idiomaEscrito === 'es' || v.idiomaEscrito === 'en'
        ? v.idiomaEscrito
        : null,
  };
  citaAMoverVigente(leida, ahora);
  return leida;
}

/* ── La cita que quiere mover ─────────────────────────────── */

/** Olvida la intención de mover una cita. */
export function olvidarCitaAMover(ctx: MemoriaNegocio): void {
  ctx.citaAMover = null;
  ctx.citaAMoverVence = null;
}

/**
 * Apunta (o renueva) la intención de mover esta cita: vale
 * VIGENCIA_MOVER_MIN más y, con el turno, ese turno y el siguiente.
 * porBusqueda: la apunta una búsqueda con su cita_ref, no el botón Mover
 * (entonces no se aplica sola a otra búsqueda sin cita_ref).
 */
export function apuntarCitaAMover(
  ctx: MemoriaNegocio,
  ref: string,
  ahora = Date.now(),
  turno?: number,
  porBusqueda = false,
): void {
  ctx.citaAMover = ref;
  ctx.citaAMoverVence = {
    ref,
    hasta: new Date(ahora + VIGENCIA_MOVER_MIN * 60_000).toISOString(),
    ...(typeof turno === 'number' ? { turno } : {}),
    ...(porBusqueda ? { porBusqueda: true as const } : {}),
  };
}

/** ¿La cita a mover la apuntó una búsqueda con su cita_ref (no el botón Mover)? */
export function citaAMoverPorBusqueda(ctx: MemoriaNegocio): boolean {
  return (
    !!ctx.citaAMover &&
    ctx.citaAMoverVence?.ref === ctx.citaAMover &&
    ctx.citaAMoverVence.porBusqueda === true
  );
}

/**
 * La ref de la cita que quiere mover, si la intención sigue viva. La
 * primera vez que se ve (por ejemplo, la que puso el botón Mover en este
 * mismo turno) se le pone la hora; si ya caducó, se olvida y da null.
 */
export function citaAMoverVigente(
  ctx: MemoriaNegocio,
  ahora = Date.now(),
): string | null {
  const ref = ctx.citaAMover;
  if (!ref) {
    ctx.citaAMoverVence = null;
    return null;
  }
  const vence = ctx.citaAMoverVence;
  if (!vence || vence.ref !== ref) {
    apuntarCitaAMover(ctx, ref, ahora);
    return ref;
  }
  if (Date.parse(vence.hasta) <= ahora) {
    olvidarCitaAMover(ctx);
    return null;
  }
  return ref;
}

/**
 * La cita que quiere mover, si vale para este turno: se apuntó (el botón
 * Mover, una búsqueda con su cita_ref o una que pedía moverla) en este
 * turno o en el anterior, y no ha caducado. Si no, se olvida. Aplicarla
 * sola a una búsqueda que no pide mover no la renueva. Una apuntada sin
 * turno (de una memoria de antes) no vale. Sin turno (quien llama no lo
 * sabe), solo cuenta la hora.
 */
export function citaAMoverDelTurno(
  ctx: MemoriaNegocio,
  turno: number | undefined,
  ahora = Date.now(),
): string | null {
  const ref = citaAMoverVigente(ctx, ahora);
  if (!ref || turno == null) return ref;
  const desde = ctx.citaAMoverVence?.turno;
  if (typeof desde !== 'number' || turno > desde + 1) {
    olvidarCitaAMover(ctx);
    return null;
  }
  return ref;
}

/** ¿Sigue viva la cita a mover en este turno? Como citaAMoverDelTurno, sin cambiar nada. */
function citaAMoverViva(
  ctx: MemoriaNegocio,
  turno: number,
  ahora: number,
): boolean {
  const v = ctx.citaAMoverVence;
  return (
    !!ctx.citaAMover &&
    !!v &&
    v.ref === ctx.citaAMover &&
    typeof v.turno === 'number' &&
    turno <= v.turno + 1 &&
    Date.parse(v.hasta) > ahora
  );
}

/* ── Pidió mover una cita sin decir cuál ──────────────────── */

/** Apunta que pidió mover una cita sin decir cuál: de quién y qué citas podían ser. */
export function apuntarMoverPedido(
  ctx: MemoriaNegocio,
  turno: number,
  clientes: number[],
  citas: string[],
): void {
  ctx.moverPedido = {
    turno,
    clientes: [...new Set(clientes)],
    citas: [...new Set(citas)],
  };
}

/** Olvida el «muévela» sin cita: ya se sabe cuál o ya es otra cosa. */
export function olvidarMoverPedido(ctx: MemoriaNegocio): void {
  ctx.moverPedido = null;
}

/**
 * El «muévela» sin cita, si aún vale en este turno (el suyo y los
 * TURNOS_MOVER_PEDIDO siguientes). Si ya no, se olvida.
 */
export function moverPedidoVigente(
  ctx: MemoriaNegocio,
  turno: number,
): MoverPedido | null {
  const p = ctx.moverPedido;
  if (!p) return null;
  if (turno > p.turno + TURNOS_MOVER_PEDIDO || turno < p.turno) {
    ctx.moverPedido = null;
    return null;
  }
  return p;
}

/* ── Lo que dice el mensaje: a quién nombra, si pide mover ─── */

/** Las palabras de un texto, sin tildes ni mayúsculas. */
function palabrasDe(texto: string): string[] {
  return normalizarClave(texto)
    .split(/[^\p{L}\p{N}']+/u)
    .map((p) => p.replace(/'s$/, '').replace(/^'+|'+$/g, ''))
    .filter(Boolean);
}

/** Lo que no sirve para reconocer a alguien por su nombre. */
const NO_ES_NOMBRE = new Set([
  'del',
  'las',
  'los',
  'san',
  'santa',
  'van',
  'von',
  'dos',
  'das',
  'sin',
  'nombre',
  'name',
]);

/** Lo que va detrás de «la cita de…» o «para…» y no es una persona. */
const NO_ES_PERSONA = new Set([
  ...'su sus mi mis tu tus este esta estos estas ese esa esos esas aquel aquella ella ellas el ellos la las los lo le les un una unos unas otro otra otros otras hoy manana pasado ayer anteayer semana mes ano proxima proximo siguiente cliente clienta clientes nuestra nuestro vuestra vuestro primera primero segunda segundo ultima ultimo nueva nuevo misma mismo tarde noche manana mediodia dia dias hora horas cual quien alguien nadie todas todos cada que mover cambiar reservar ver buscar hacer confirmar cancelar pasar poner dar anular reprogramar mirar saber esto eso ahi aqui alli antes despues luego pronto tiempo vez momento siempre nunca cita citas reserva reservas turno hueco huecos corte usted ustedes yo nosotros nosotras vosotros vosotras alguno alguna ninguno ninguna'.split(
    ' ',
  ),
  ...'lunes martes miercoles jueves viernes sabado domingo enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre'.split(
    ' ',
  ),
  ...'her his their my your our the this that these those it them him today tomorrow yesterday next new same client customer someone which who what monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december morning afternoon evening noon week day time a an one another something anything everything nothing everyone everybody somebody anybody nobody she he they we you'.split(
    ' ',
  ),
]);

/**
 * Las palabras de los profesionales y de los servicios ya vistos: «con
 * Lucía» habla de la profesional, no de una clienta que también se llame
 * Lucía.
 */
function palabrasQueNoSonDeClientes(ctx: MemoriaNegocio): Set<string> {
  const salvo = new Set<string>();
  for (const x of [...ctx.profesionales, ...ctx.servicios]) {
    for (const p of palabrasDe(x.nombre)) salvo.add(p);
  }
  return salvo;
}

/** Las de los profesionales, los servicios y los nombres de los clientes que conoce el chat. */
function palabrasConocidas(ctx: MemoriaNegocio): Set<string> {
  const conocidas = palabrasQueNoSonDeClientes(ctx);
  for (const nombre of clientesConocidos(ctx).values()) {
    for (const p of palabrasDe(nombre)) conocidas.add(p);
  }
  return conocidas;
}

/**
 * Las palabras del texto que pueden nombrar a un cliente: sin las que van
 * justo detrás de «con» o «with» (ahí suele ir el profesional).
 */
function palabrasQueNombran(texto: string): Set<string> {
  const todas = palabrasDe(texto);
  const quedan = new Set<string>();
  todas.forEach((p, i) => {
    const antes = todas[i - 1];
    const antesDeAntes = todas[i - 2];
    const trasCon =
      antes === 'con' ||
      antes === 'with' ||
      ((antesDeAntes === 'con' || antesDeAntes === 'with') &&
        !NO_ES_PERSONA.has(antes ?? ''));
    if (!trasCon) quedan.add(p);
  });
  return quedan;
}

/** Las palabras de un nombre que sirven para reconocerlo (de 3 letras o más). */
function palabrasUtiles(nombre: string, salvo: Set<string>): string[] {
  return palabrasDe(nombre).filter(
    (p) => p.length >= 3 && !NO_ES_NOMBRE.has(p) && !salvo.has(p),
  );
}

/** Cuántas palabras de su nombre (de 3 letras o más) salen en el texto. */
function palabrasDelNombre(
  delTexto: Set<string>,
  nombre: string,
  salvo: Set<string>,
): number {
  return new Set(palabrasUtiles(nombre, salvo).filter((p) => delTexto.has(p)))
    .size;
}

/**
 * ¿Nombra el texto a esta persona (su nombre de pila o un apellido, sin
 * tildes ni mayúsculas)? Un cliente sin nombre («Sin nombre») no sale nunca.
 */
export function nombraA(
  texto: string | null | undefined,
  nombre: string | null | undefined,
): boolean {
  return (
    typeof texto === 'string' &&
    typeof nombre === 'string' &&
    palabrasDelNombre(new Set(palabrasDe(texto)), nombre, new Set()) > 0
  );
}

/** Los clientes que conoce el chat (los enseñados y los de las citas): id → nombre. */
function clientesConocidos(ctx: MemoriaNegocio): Map<number, string> {
  const conocidos = new Map<number, string>();
  for (const c of ctx.clientes) conocidos.set(c.id, c.nombre);
  for (const c of ctx.citas) {
    if (!conocidos.has(c.clienteId))
      conocidos.set(c.clienteId, c.clienteNombre);
  }
  return conocidos;
}

/** Por cada cliente conocido que el texto nombra, las palabras de su nombre que salen. */
function coincidencias(
  ctx: MemoriaNegocio,
  texto: string,
): Array<{ id: number; nombre: string; palabras: Set<string> }> {
  const delTexto = palabrasQueNombran(texto);
  const salvo = palabrasQueNoSonDeClientes(ctx);
  return [...clientesConocidos(ctx)]
    .map(([id, nombre]) => ({
      id,
      nombre,
      palabras: new Set(
        palabrasUtiles(nombre, salvo).filter((p) => delTexto.has(p)),
      ),
    }))
    .filter((c) => c.palabras.size > 0);
}

/**
 * Los clientes que nombra el texto (users.id), de los que conoce el chat
 * (los enseñados y los de las citas). Si a uno lo nombra más entero que a
 * otro («Ana López» frente a «Ana Martín»), solo ese. No cuentan las
 * palabras de un profesional o un servicio ya vistos ni lo que va detrás
 * de «con». Para saber a quién NO se refiere, clientesMencionados.
 */
export function clientesNombrados(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
): number[] {
  if (!texto) return [];
  const puntos = coincidencias(ctx, texto);
  const mejor = Math.max(0, ...puntos.map((p) => p.palabras.size));
  return puntos.filter((p) => p.palabras.size === mejor).map((p) => p.id);
}

/** Las palabras del texto tal cual se escribieron, con su clave y dónde están. */
function palabrasConPosicion(
  texto: string,
): Array<{ cruda: string; clave: string; desde: number; hasta: number }> {
  return [...texto.matchAll(/[\p{L}\p{N}']+/gu)].map((m) => ({
    cruda: m[0],
    clave: normalizarClave(m[0])
      .replace(/'s$/, '')
      .replace(/^'+|'+$/g, ''),
    desde: m.index,
    hasta: m.index + m[0].length,
  }));
}

/**
 * ¿Un tocayo a medias? Del cliente solo sale una palabra (el nombre de
 * pila) y en el texto le sigue, pegada, otra con mayúscula que parece un
 * apellido y no es de nadie conocido: «la cita de Ana García» cuando el
 * chat solo conoce a Ana López habla de otra persona.
 */
function esTocayoAMedias(
  texto: string,
  c: { nombre: string; palabras: Set<string> },
  conocidas: Set<string>,
): boolean {
  if (c.palabras.size !== 1) return false;
  const suyas = new Set(palabrasDe(c.nombre));
  if (palabrasUtiles(c.nombre, new Set()).length < 2) return false;
  const [palabra] = [...c.palabras];
  const lista = palabrasConPosicion(texto);
  return lista.some((p, i) => {
    const sig = lista[i + 1];
    return (
      p.clave === palabra &&
      !!sig &&
      /^\s+$/.test(texto.slice(p.hasta, sig.desde)) &&
      /^\p{Lu}\p{Ll}/u.test(sig.cruda) &&
      sig.clave.length >= 3 &&
      !suyas.has(sig.clave) &&
      !NO_ES_PERSONA.has(sig.clave) &&
      !NO_ES_NOMBRE.has(sig.clave) &&
      !conocidas.has(sig.clave)
    );
  });
}

/**
 * A quién nombra el texto: los clientes que conoce el chat que nombra,
 * todos («Ana López y Bea», «Bea, la hija de Ana López»), salvo el que
 * solo comparte el nombre de pila con otro nombrado más entero («Ana
 * García» frente a «Ana López») o es un tocayo a medias; y si habla de
 * alguien que el chat no conoce (por su nombre, o sin él: «para su
 * hermana», «for her sister», «para otra persona»).
 */
export function personasDelMensaje(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
): { clientes: number[]; otraPersona: boolean } {
  if (!texto) return { clientes: [], otraPersona: false };
  const puntos = coincidencias(ctx, texto);
  const enteros = puntos.filter(
    (p) =>
      !puntos.some(
        (q) =>
          q !== p &&
          q.palabras.size > p.palabras.size &&
          [...p.palabras].every((w) => q.palabras.has(w)),
      ),
  );
  const conocidas = palabrasConocidas(ctx);
  const aMedias = enteros.filter((p) => esTocayoAMedias(texto, p, conocidas));
  return {
    clientes: enteros.filter((p) => !aMedias.includes(p)).map((p) => p.id),
    otraPersona:
      aMedias.length > 0 ||
      nombraAOtraPersona(ctx, texto) ||
      hablaDeUnTercero(texto),
  };
}

/** Los clientes conocidos que nombra el texto: todos, no solo el más entero. */
export function clientesMencionados(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
): number[] {
  return personasDelMensaje(ctx, texto).clientes;
}

/**
 * Dónde suele ir de quién es la cita o quién escribe: «la cita de X»,
 * «para X», «mueve a X», «X quiere…», «soy X», «ha llamado X», «move X
 * to…».
 */
const DE_QUIEN: RegExp[] = [
  /\b(?:cita|citas|reserva|reservas|turno|hueco|huecos)\s+(?:de|del|para)\s+(?:(?:la|el|don|dona|senor|senora|sr|sra|srta)\.?\s+)?(\p{L}+)/gu,
  /\bpara\s+(?:(?:la|el|don|dona|senor|senora|sr|sra|srta)\.?\s+)?(\p{L}+)/gu,
  /\b(?:muev\w*|mover\w*|pasa\w*|cambi\w*|reprogram\w*|traslad\w*|adelant\w*|atras\w*|retras\w*)\s+a\s+(?:(?:la|el|don|dona|senor|senora)\s+)?(\p{L}+)/gu,
  /\b(?:appointment|appointments|booking|bookings|slot|slots)\s+(?:of|for)\s+(?:(?:mr|mrs|ms|miss)\.?\s+)?(\p{L}+)/gu,
  /\bfor\s+(?:(?:mr|mrs|ms|miss)\.?\s+)?(\p{L}+)/gu,
  /\b(\p{L}+)'s\s+(?:appointment|booking)/gu,
  /(?:^|[.!?¿¡:;,«"]\s*)(\p{L}+)\s+(?:quiere|queria|necesita|pide|dice|wants|needs|asks)\b/gu,
  /\bsoy\s+(\p{L}+)/gu,
  /\b(?:ha\s+llamado|llamo|ha\s+escrito|escribio|called|texted)\s+(?:(?:la|el|don|dona|senor|senora|mr|mrs|ms)\.?\s+)?(\p{L}+)/gu,
  /(?:^|[.!?¿¡:;,]\s*)a\s+(\p{L}+)\s+(?:muev|mov|pas|cambi|reprogram|adelant|atras|retras|pon)\w*/gu,
  /\b(?:move|reschedule)\s+(\p{L}+)\s+(?:to|for|on|until)\b/gu,
];

/**
 * ¿Habla de alguien que el chat no conoce («mueve la cita de Bea»,
 * «huecos para Bea», «Bea quiere…», «soy Bea»)? No cuenta lo que es de un
 * cliente conocido, de un profesional o un servicio ya vistos, ni los días
 * o las horas.
 */
export function nombraAOtraPersona(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
): boolean {
  if (!texto) return false;
  const t = normalizarClave(texto);
  const conocidas = palabrasConocidas(ctx);
  return DE_QUIEN.some((patron) =>
    [...t.matchAll(patron)].some((m) => {
      const p = m[1] ?? '';
      return p.length >= 3 && !NO_ES_PERSONA.has(p) && !conocidas.has(p);
    }),
  );
}

/** Sin tildes ni mayúsculas, y con el apóstrofo curvo («don’t») como el recto. */
const normalizarMensaje = (texto: string): string =>
  normalizarClave(texto).replace(/[’‘]/g, "'");

/** Parientes y gente cercana, sin tildes: «hermana», «hijo», «suegra»… */
const PARIENTES = String.raw`(?:herman[oa]s?|madre|padre|padres|mama|papa|hij[oa]s?|mujer|marido|espos[oa]s?|novi[oa]s?|pareja|sobrin[oa]s?|prim[oa]s?|amig[oa]s?|abuel[oa]s?|ti[oa]s?|niet[oa]s?|suegr[oa]s?|cunad[oa]s?|companer[oa]s?|jef[ea]|vecin[oa]s?|nin[oa]s?|nuera|yerno|ahijad[oa]|madrina|padrino|bebe|peque|hijastr[oa]|madrastra|padrastro|familiar|familia|acompanante)`;
const RELATIVES = String.raw`(?:sister|brother|sisters|brothers|mother|mum|mom|mommy|mummy|father|dad|daddy|parents?|daughters?|sons?|wife|husband|partner|girlfriend|boyfriend|fiancee?|niece|nephew|cousin|friends?|grandmother|grandma|granny|grandfather|grandpa|grandson|granddaughter|aunt|auntie|uncle|kids?|child|children|baby|colleague|coworker|boss|neighbou?r|family|stepdaughter|stepson|stepmother|stepfather)(?:-in-law)?`;

/**
 * Hablar de otra persona sin dar su nombre: la cita es «para su hermana»,
 * «de mi sobrina», «for her sister», «of Ana's daughter», «para la hija
 * de Ana», «para otra persona», «for someone else». No cuenta quien llama
 * o acompaña («su madre me ha llamado», «viene con su hija»).
 */
const TERCERO: RegExp[] = [
  new RegExp(
    String.raw`\b(?:para|a|al|de|del)\s+(?:su|sus|mi|mis|tu|tus|nuestr[oa]s?|vuestr[oa]s?)\s+${PARIENTES}\b`,
  ),
  new RegExp(
    String.raw`\b(?:para|a|al|de|del)\s+(?:la|el|los|las)\s+${PARIENTES}\s+de\b`,
  ),
  new RegExp(
    String.raw`\b(?:for|of|to|book|move|reschedule|cancel)\s+(?:her|his|my|your|their|our)\s+(?:little\s+|older\s+|younger\s+|elder\s+|big\s+)?${RELATIVES}\b`,
  ),
  new RegExp(
    String.raw`\b(?:her|his|my|your|their|our)\s+(?:little\s+|older\s+|younger\s+|elder\s+|big\s+)?${RELATIVES}'s\s+(?:appointment|booking)`,
  ),
  new RegExp(
    String.raw`\b(?:for|of|to|book|move|reschedule|cancel)\s+(?:the\s+|\p{L}+'s\s+)${RELATIVES}\b`,
    'u',
  ),
  /\b(?:para|de|es)\s+(?:otra|otro)\s+(?:persona|cliente|clienta)\b/,
  /\b(?:para|de)\s+alguien\s+(?:mas|distint[oa]|diferente)\b/,
  /\b(?:for|of)\s+(?:someone|somebody)\s+else\b|\b(?:someone|somebody)\s+else's\b/,
  /\bfor\s+(?:another|a\s+different)\s+(?:person|client|customer)\b/,
];

/**
 * ¿Habla de otra persona sin nombrarla («resérvale a su hermana», «la
 * cita de su hija», «for her sister», «para otra persona»)? Entonces no
 * es el cliente que nombra ni el de esta conversación.
 */
export function hablaDeUnTercero(texto: string | null | undefined): boolean {
  if (!texto) return false;
  const t = normalizarMensaje(texto);
  return TERCERO.some((p) => p.test(t));
}

/** Un pariente de alguien: «su madre», «sus hijos», «her mum», «Ana's sister». */
const UN_PARIENTE = new RegExp(
  String.raw`\b(?:su|sus|mi|mis|tu|tus)\s+${PARIENTES}\b|\b(?:her|his|my|your|their|our|\p{L}+'s)\s+${RELATIVES}\b`,
  'u',
);

/**
 * ¿Llama o escribe alguien por otra persona («Ha llamado Ana López…»,
 * «me lo ha pedido Ana», «de parte de Ana», «Ana called…», «su madre
 * Ana…»)? Entonces el nombre que sale puede no ser el de la cita.
 */
export function llamaPorOtro(texto: string | null | undefined): boolean {
  if (!texto) return false;
  const t = normalizarMensaje(texto);
  return (
    /\b(?:ha\s+llamado|han\s+llamado|acaba\s+de\s+llamar|ha\s+escrito|han\s+escrito|me\s+(?:lo\s+|la\s+)?(?:ha\s+pedido|pide|pidio)|de\s+parte\s+de|en\s+nombre\s+de|called|rang|phoned|texted|emailed|asked\s+me|on\s+behalf\s+of)\b/.test(
      t,
    ) || UN_PARIENTE.test(t)
  );
}

/* ── ¿Pide mover una cita? ────────────────────────────────── */

/** Un día o una hora: «jueves», «mañana», «las 11», «otro día», «Friday». */
const DIA_U_HORA = String.raw`(?:(?:proxim[oa]|siguiente|otro|otra|este|esta|ese|esa|next|this|another)\s+)?(?:(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana|pasado|mediodia|tarde|noche|semana|dia|hora|momento|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today|tonight|noon|week|day|time|later|earlier)\b|\d{1,2}(?::\d{2})?(?!\d))`;

/** Hacia dónde: «al jueves», «a las 11», «para el lunes», «el jueves», «to Friday». */
const HACIA = new RegExp(
  String.raw`(?:\bal|\ba\s+(?:la|las)|\ba|\bpara\s+(?:el|la|las)|\bpara|\bel|\bhasta\s+el|\bto|\bfor|\buntil|\btill|\bon)\s+${DIA_U_HORA}`,
);

/** La cita como lo que se mueve: «la cita», «su reserva», «la hora», «la de las 10». */
const LA_CITA =
  /\b(?:la|su|sus|esa|esta|esas|estas|mi|tu|las|el|ese|este)\s+(?:(?:proxima|siguiente|ultima|primera|segunda)\s+)?(?:cita|citas|reserva|reservas|turno|hora|dia|fecha)\b|\b(?:la|las|esa|esta)\s+de\b/;

/** Lo que cambia y no es la cita: el teléfono, el horario de la sede… */
const NO_ES_DE_LA_CITA =
  /\b(?:telefono|movil|email|correo|horario|horarios|nombre|contrasena|precio|precios|direccion|servicio|profesional|sede|trabajo|apellido)\b/;

/** Los verbos que solo pueden ser mover una cita. */
const SIEMPRE_MOVER: RegExp[] = [
  /\breprogram\w*/,
  /\bpospon\w*|\bpospus\w*/,
  /\bapla[zc]\w*/,
  /\breschedul(?:e|ing)\b/,
  /\bpostpon(?:e|ing)\b/,
];

/**
 * Las formas que piden (imperativo, infinitivo, presente) de los verbos
 * que, dirigidos a una cita, la mueven. `claro`: con su pronombre ya es
 * mover («muévela», «adelántala»); si no, hace falta adónde («pásala al
 * jueves», «ponla el lunes»). `persona`: «mueve a Ana al jueves».
 */
const VERBOS_DE_MOVER: Array<{
  formas: string;
  claro: boolean;
  persona: boolean;
}> = [
  {
    formas: String.raw`muev(?:e|es|en|a|as|an)|mover|movamos|movemos`,
    claro: true,
    persona: true,
  },
  {
    formas: String.raw`adelant(?:a|as|an|ar|es|en|emos|amos|ad)`,
    claro: true,
    persona: true,
  },
  {
    formas: String.raw`(?:re|a)tras(?:a|as|an|ar|e|es|en|emos|amos|ad)`,
    claro: true,
    persona: true,
  },
  {
    formas: String.raw`traslad(?:a|as|an|ar|e|es|en|emos|amos|ad)`,
    claro: true,
    persona: true,
  },
  {
    formas: String.raw`pas(?:a|as|ar|ad|e|es|en|emos|amos)`,
    claro: false,
    persona: true,
  },
  {
    formas: String.raw`cambi(?:a|as|an|ar|ad|e|es|en|emos|amos)`,
    claro: false,
    persona: true,
  },
  {
    formas: String.raw`pon|poner|ponga|pongas|pongan|pongamos|ponemos`,
    claro: false,
    persona: false,
  },
];

/** Pronombres que puede llevar pegados el verbo («muévele la cita», «pásasela»). */
const PRONOMBRES = String.raw`(?:sela|selo|selas|selos|mela|melo|melas|melos|nosla|noslo|la|lo|las|los|le|les|me|nos)`;
/** Pronombres que son la cita misma («muévela», «pásala al jueves»). */
const PRONOMBRES_DE_LA_CITA = String.raw`(?:sela|selo|selas|selos|mela|melo|melas|melos|la|lo|las|los)`;
/** Lo que va entre el pronombre y el verbo: «la puedes pasar», «se la puedo mover». */
const MODAL = String.raw`(?:(?:puedes|podrias|podeis|podemos|puede|podria|podriamos|pueden|quieres|querrias|vas\s+a|voy\s+a|vamos\s+a|hay\s+que|tienes\s+que|tengo\s+que|hace\s+falta)\s+)?`;

/**
 * Cómo de claro pide mover: `clara`, con la cita o la persona dichas;
 * `pronombre`, con un verbo que solo es mover y la cita como pronombre
 * («muévela»); `destino`, con un verbo que también es otra cosa y adónde
 * («pásala al jueves», «en vez de mañana»); `suave`, de pasada («mejor el
 * jueves a las 11»).
 */
export type FuerzaDeMover = 'clara' | 'pronombre' | 'destino' | 'suave';

const ORDEN_DE_FUERZA: Record<FuerzaDeMover, number> = {
  suave: 1,
  destino: 2,
  pronombre: 3,
  clara: 4,
};

/** Lo que una frase pide mover y dónde empieza (para mirar si va negado). */
function fuerzasEnFrase(
  frase: string,
): Array<{ fuerza: FuerzaDeMover; en: number }> {
  const halladas: Array<{ fuerza: FuerzaDeMover; en: number }> = [];
  for (const p of SIEMPRE_MOVER) {
    const m = p.exec(frase);
    if (m) halladas.push({ fuerza: 'clara', en: m.index });
  }
  for (const v of VERBOS_DE_MOVER) {
    /* La cita dicha detrás del verbo: «mueve la cita», «cámbiale la hora». */
    const conCita = new RegExp(String.raw`\b(?:${v.formas})${PRONOMBRES}?\b`);
    const m = conCita.exec(frase);
    if (m) {
      const tras = frase.slice(
        m.index + m[0].length,
        m.index + m[0].length + 30,
      );
      const cita = LA_CITA.exec(tras);
      if (cita && !NO_ES_DE_LA_CITA.test(tras.slice(0, cita.index))) {
        halladas.push({ fuerza: 'clara', en: m.index });
      }
    }
    /* La cita como pronombre: «muévela», «la puedes pasar al jueves». */
    const pegado = new RegExp(
      String.raw`\b(?:${v.formas})${PRONOMBRES_DE_LA_CITA}\b`,
    );
    const delante = new RegExp(
      String.raw`\b(?:se\s+|me\s+)?(?:la|lo|las|los)\s+${MODAL}(?:${v.formas})\b`,
    );
    const pron = pegado.exec(frase) ?? delante.exec(frase);
    if (pron) {
      const tras = frase.slice(
        pron.index + pron[0].length,
        pron.index + pron[0].length + 40,
      );
      const hacia = HACIA.exec(tras);
      if (v.claro) halladas.push({ fuerza: 'pronombre', en: pron.index });
      else if (hacia && !NO_ES_DE_LA_CITA.test(tras.slice(0, hacia.index))) {
        halladas.push({ fuerza: 'destino', en: pron.index });
      }
    }
    /* A quién y adónde: «mueve a Ana al jueves», «cambia a Bea a las 12». */
    if (v.persona) {
      const aAlguien = new RegExp(
        String.raw`\b(?:${v.formas})\s+a\s+(?!(?:la|las|el|los|un|una|otro|otra)\b)\p{L}+`,
        'u',
      );
      const p = aAlguien.exec(frase);
      if (p) {
        const tras = frase.slice(
          p.index + p[0].length,
          p.index + p[0].length + 40,
        );
        const hacia = HACIA.exec(tras);
        if (hacia && !NO_ES_DE_LA_CITA.test(tras.slice(0, hacia.index))) {
          halladas.push({ fuerza: 'clara', en: p.index });
        }
      }
    }
  }
  /* «¿Se puede cambiar al viernes?», «¿se podría pasar a las 12?». */
  const sePuede =
    /\bse\s+(?:puede|podria|pueden|podrian)\s+(?:cambiar|mover|pasar|adelantar|atrasar|retrasar|trasladar)\b/.exec(
      frase,
    );
  if (sePuede) {
    const tras = frase.slice(
      sePuede.index + sePuede[0].length,
      sePuede.index + sePuede[0].length + 40,
    );
    const hacia = HACIA.exec(tras);
    if (hacia && !NO_ES_DE_LA_CITA.test(tras.slice(0, hacia.index))) {
      halladas.push({ fuerza: 'destino', en: sePuede.index });
    }
  }
  /* En inglés: «move it to Friday», «move Bea to Thursday», «push it back». */
  const move =
    /\bmove\b(?!\s+(?:on|in|out|away|ahead|along|house|forward\s+with)\b)/.exec(
      frase,
    );
  if (move) {
    const tras = frase.slice(move.index + 4, move.index + 4 + 50);
    if (
      /^\s+(?:it|her|him|them|that|this|the\s+(?:appointment|booking)|(?:her|his|their|my|your|our)\s+(?:appointment|booking))\b/.test(
        tras,
      ) ||
      HACIA.test(tras)
    ) {
      halladas.push({ fuerza: 'clara', en: move.index });
    }
  }
  /* «Shift her appointment to Friday» (con la cita dicha: «her shift» es su turno). */
  const shift =
    /\bshift\s+(?:it|her|him|them|the\s+(?:appointment|booking)|(?:her|his|their|my|your|our)\s+(?:appointment|booking))\b/.exec(
      frase,
    );
  if (shift) halladas.push({ fuerza: 'clara', en: shift.index });
  /* Con adónde: «change it to Friday», «swap her to Friday», «put her on
     Friday», «make it Friday at 11». */
  const unDia = new RegExp(
    String.raw`^\s*(?:(?:on|at|for|to)\s+)?${DIA_U_HORA}`,
  );
  for (const p of [
    /\b(?:change|switch|swap)\s+(?:it|her|him|them|that|this)\s+(?:to|for|onto|over\s+to)\b/,
    /\bput\s+(?:it|her|him|them)\s+(?:down\s+for|in\s+for|in\s+on|on|for|to)\b/,
    /\bmake\s+it\b/,
  ]) {
    const m = p.exec(frase);
    if (m && unDia.test(frase.slice(m.index + m[0].length))) {
      halladas.push({ fuerza: 'destino', en: m.index });
    }
  }
  /* «Can we do Friday instead?», «Friday at 11 instead»: otro día en vez del suyo. */
  const enSuLugar = new RegExp(
    String.raw`${DIA_U_HORA}[^.?!;]{0,25}\binstead\b(?!\s+of)`,
  ).exec(frase);
  if (enSuLugar) halladas.push({ fuerza: 'destino', en: enSuLugar.index });
  /* «Ana can't make it tomorrow»: no puede venir a su cita. */
  const noPuede =
    /\b(?:can'?t|cannot|can\s+not|won'?t\s+be\s+able\s+to|couldn'?t)\s+make\s+it\b/.exec(
      frase,
    );
  if (noPuede) halladas.push({ fuerza: 'destino', en: noPuede.index });
  for (const p of [
    /\bpush\b[^.?!;]{0,20}\bback\b/,
    /\bbring\b[^.?!;]{0,20}\bforward\b/,
    /\bchange\b[^.?!;]{0,30}\b(?:time|date|day|hour|appointment|booking)\b/,
  ]) {
    const m = p.exec(frase);
    if (m) halladas.push({ fuerza: 'clara', en: m.index });
  }
  /* «Que venga el jueves en vez de mañana», «instead of Tuesday». */
  const enVez = new RegExp(
    String.raw`\b(?:en\s+(?:vez|lugar)\s+del?|instead\s+of)\s+(?:(?:el|la|las)\s+)?${DIA_U_HORA}`,
  ).exec(frase);
  if (enVez) halladas.push({ fuerza: 'destino', en: enVez.index });
  /* «Mejor el jueves a las 11» (de pasada: solo cuenta con contexto). */
  const mejor = new RegExp(
    String.raw`^\s*(?:y\s+)?(?:mejor|better)\s+(?:${HACIA.source}|${DIA_U_HORA})`,
  ).exec(frase);
  if (mejor) halladas.push({ fuerza: 'suave', en: mejor.index });
  return halladas;
}

/** Lo que niega lo que viene detrás en la misma frase. */
const NIEGA =
  /\b(?:no|nunca|ni|jamas|don'?t|do not|not|never|didn'?t|doesn'?t)\b/;

/** Negaciones que no niegan: piden («no te olvides de moverla»). */
const NO_NIEGAN: RegExp[] = [
  /\bno\s+(?:te\s+)?olvides\s+(?:de\s+)?/g,
  /\bdon'?t\s+forget\s+to\b/g,
];

/** En una pregunta, el «no» de cortesía: «¿no la puedes mover…?», «¿por qué no…?». */
const NO_DE_CORTESIA: RegExp[] = [
  /\bpor\s+que\s+no\b/g,
  /\bwhy\s+(?:don'?t|do\s+not|not)\b/g,
  /\b(?:can'?t|cannot)\s+you\b/g,
  /(?:^|\s)no\s+(?=(?:(?:la|lo|le|las|los|se|me|te|nos)\s+)*(?:puedes|podrias|podeis|podemos|puede|podria|podriamos|pueden|seria\s+posible|es\s+posible|habria\s+manera)\b)/g,
];

/**
 * ¿Pide el mensaje mover (cambiar de hora o de día) una cita, y cómo de
 * claro? `clara`: «mueve la cita de Elena al martes», «cámbiale la hora»,
 * «reprograma…», «move her appointment to Friday», «why don't you move
 * Ana to Thursday?». `pronombre`: «muévela», «¿no la puedes mover al
 * jueves?». `destino`: «¿la puedes pasar al jueves?», «ponla el jueves»,
 * «que venga el jueves en vez de mañana». `suave`: «mejor el jueves a las
 * 11». No cuenta lo negado en su frase («no la muevas»), salvo el «no» de
 * una pregunta cortés; ni «¿hay algún cambio?», «cambia el teléfono»,
 * «move on» o «I already moved…». Es una pista: nunca elige la cita.
 */
export function fuerzaDeMover(
  texto: string | null | undefined,
): FuerzaDeMover | null {
  if (!texto) return null;
  const pregunta = /[?¿]/.test(texto);
  const frases = normalizarMensaje(texto).split(
    /[.,;:!?¿¡\n]+|\b(?:pero|sino|but)\b/,
  );
  let mejor: FuerzaDeMover | null = null;
  for (const cruda of frases) {
    let frase = cruda;
    for (const p of NO_NIEGAN) frase = frase.replace(p, ' ');
    if (pregunta) for (const p of NO_DE_CORTESIA) frase = frase.replace(p, ' ');
    for (const h of fuerzasEnFrase(frase)) {
      if (NIEGA.test(frase.slice(0, h.en))) continue;
      if (!mejor || ORDEN_DE_FUERZA[h.fuerza] > ORDEN_DE_FUERZA[mejor]) {
        mejor = h.fuerza;
      }
    }
  }
  return mejor;
}

/** ¿Pide el mensaje mover una cita (de cualquier forma)? Ver fuerzaDeMover. */
export function pideMoverCita(texto: string | null | undefined): boolean {
  return fuerzaDeMover(texto) !== null;
}

/**
 * ¿Pide mover una cita, mirando lo que hay en el chat? Con la cita o la
 * persona dichas, siempre. Con «muévela», salvo que se esté preparando
 * una reserva nueva (su propuesta o sus huecos): entonces puede hablar de
 * ella. Con «pásala al jueves» o «mejor el jueves», solo si además se
 * acaba de hablar de citas que ya existen (la agenda de este turno o del
 * anterior, una cita a mover o un «muévela» sin cita).
 */
export function pideMoverEnContexto(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
  turno: number,
  ahora = Date.now(),
): boolean {
  const fuerza = fuerzaDeMover(texto);
  if (!fuerza) return false;
  if (fuerza === 'clara') return true;
  const personas = personasDelMensaje(ctx, texto);
  const nombra = personas.clientes.length > 0 || personas.otraPersona;
  const citasRecientes = ctx.citas.some(
    (c) =>
      c.modificable === true &&
      typeof c.turno === 'number' &&
      c.turno >= turno - 1,
  );
  const pedido =
    !!ctx.moverPedido &&
    turno >= ctx.moverPedido.turno &&
    turno <= ctx.moverPedido.turno + TURNOS_MOVER_PEDIDO;
  const deCitas = citasRecientes || pedido || citaAMoverViva(ctx, turno, ahora);
  const reservaEnCurso =
    propuestaVigente(ctx, ahora)?.tipo === 'RESERVA' ||
    (ctx.huecos.some((h) => h.citaId == null) && !citasRecientes);
  if (fuerza === 'pronombre') return nombra || !reservaEnCurso;
  if (fuerza === 'destino' && nombra) return true;
  return deCitas && !reservaEnCurso;
}

/**
 * Pide reservar (no mover): «una cita nueva», «otra reserva», «new
 * booking»; «resérvale…», «reserva un corte», «hazle una reserva», «dale
 * cita», «book her for Friday», «make her a booking».
 */
const PIDE_RESERVAR: RegExp[] = [
  /\b(?:reserva|cita|reservas|citas)\s+(?:nueva|nuevas|aparte|adicional)\b/,
  /\b(?:nueva|otra|otras)\s+(?:reserva|cita|reservas|citas)\b/,
  /\b(?:new|another|extra|separate)\s+(?:booking|appointment)\b/,
  /\breserva(?:le|les|la|lo|las|los|me|nos)\b/,
  /\breserva(?:r|rle|rles|rla|rlo|rme)?\s+(?:un|una|otro|otra)\b/,
  /\bha(?:z|cer)(?:le|les|me|nos)?\s+(?:una|otra)\s+(?:reserva|cita)\b/,
  /\bda(?:le|les|me|nos)\s+(?:una\s+|otra\s+)?cita\b/,
  /\bbook\s+(?:her|him|them|me|us|a|an|another|one)\b/,
  /\bmake\s+(?:(?:her|him|them|me|us)\s+)?(?:a|an|another)\s+(?:new\s+)?(?:booking|appointment|reservation)\b/,
];

/** Delante de «reserva», que sea el nombre y no el verbo: «la reserva una hora más tarde». */
const RESERVA_NOMBRE =
  /\b(?:la|su|sus|esa|esta|esas|estas|mi|tu|una|de|del|las|nuestra|otra|nueva)\s+$/;

/**
 * ¿Pide expresamente reservar, y no mover («una cita nueva», «otra
 * reserva», «resérvale otro corte», «hazle una reserva», «book her for
 * Friday»)? No si lo niega («no quiero otra reserva») ni si habla de
 * ponerla en lugar de la que ya tiene («en vez de», «instead»).
 */
export function pideReservaNueva(texto: string | null | undefined): boolean {
  if (!texto) return false;
  const t = normalizarMensaje(texto);
  return PIDE_RESERVAR.some((p) => {
    const m = p.exec(t);
    if (!m) return false;
    /* lo de delante en su misma frase: «No, resérvale otro» no lo niega */
    const antes =
      t
        .slice(Math.max(0, m.index - 25), m.index)
        .split(/[,.;:!?¿¡]/)
        .pop() ?? '';
    if (NIEGA.test(antes)) return false;
    if (/^reserva\s/.test(m[0]) && RESERVA_NOMBRE.test(antes)) return false;
    const frase = t.slice(m.index).split(/[.;!?\n]/)[0];
    return !/\b(?:en\s+(?:vez|lugar)\s+del?|instead)\b/.test(frase);
  });
}

/**
 * Dice que no la mueva: «no la muevas», «no hace falta moverla», «déjala
 * como está», «olvida lo de moverla», «don't move it», «leave it as it
 * is», «never mind». No si lo que niega es solo una parte o un momento
 * («no la muevas al jueves sino al viernes», «no la muevas todavía»).
 */
const NO_LA_MUEVAS: RegExp[] = [
  /\bno\s+(?:se\s+)?(?:la|lo|las|los|le)\s+(?:muevas|mueva|movais|muevan|cambies|cambie|cambieis|toques|toque|pases|adelantes|atrases|retrases|reprogrames|traslades)\b/,
  /\bno\s+(?:hace\s+falta|es\s+necesario|quiero|queria|quiere|queremos|necesito|necesita|hay\s+que|vamos\s+a|voy\s+a)\s+(?:que\s+(?:la|lo)\s+(?:muevas|cambies|toques)\b|(?:moverla|moverlo|moverlas|cambiarla|cambiarlo|tocarla|tocarlo|reprogramarla|reprogramarlo|pasarla|pasarlo|mover|cambiar|reprogramar)\b)/,
  /\bya\s+no\s+(?:hace\s+falta|quiere|quiero|queria|necesita|necesito)\b[^.?!;]{0,15}\b(?:mover\w*|cambiar\w*|reprogramar\w*)/,
  /\bdeja(?:la|lo|las|los)\b(?=\s*(?:$|[.,;:!?)]|(?:como|tal)\s+(?:esta|estaba|cual)\b|asi\b|igual\b|donde\s+esta\b|en\s+paz\b|estar\b|y\s))/,
  /\bque\s+se\s+quede\s+(?:como\s+esta|asi|igual|donde\s+esta|tal\s+cual)\b/,
  /\bolvid(?:a|ate|alo|ala|ad|emos)\b[^.?!;]{0,20}\b(?:mover\w*|cambiar\w*|reprogramar\w*|cambio)\b/,
  /\bolvid(?:alo|ala|ate\s+de\s+eso)\b(?=\s*(?:$|[.,;:!?]))/,
  /\b(?:don'?t|do\s+not|no\s+need\s+to|not\s+going\s+to|won'?t)\s+(?:move|reschedule|change|touch|shift)\b/,
  /\bleave\s+(?:it|her|him|them|that|the\s+appointment|(?:her|his|their)\s+appointment)\b(?=\s*(?:$|[.,;:!?)]|as\s+(?:it\s+)?is\b|alone\b|where\s+it\s+is\b|there\b|be\b))/,
  /\bkeep\s+(?:it|the\s+appointment|(?:her|his|their)\s+appointment)\s+(?:as\s+(?:it\s+)?is|where\s+it\s+is|the\s+same)\b/,
  /\bforget\s+(?:about\s+)?(?:moving|rescheduling|changing)\b/,
  /\bforget\s+(?:about\s+)?(?:it|that)\b(?=\s*(?:$|[.,;:!?]))/,
  /\bnever\s*mind\b/,
];

/** Lo que dice que la negación es solo de una parte o de un momento. */
const SOLO_AHORA_O_UNA_PARTE =
  /\b(?:sino|solo|solamente|unicamente|todavia|aun|primero|hasta\s+que|only|just|instead|yet|first|until)\b/;

/** «olvida lo de moverla», «olvídate de cambiarla»: no es pedir moverla. */
const OLVIDA_MOVERLA =
  /\bolvid(?:a|ate|alo|ala|ad|emos)\b[^.?!;,]{0,20}?\b(?:mover|cambiar|reprogramar|pasar)\w*/g;

/**
 * ¿Dice que no mueva la cita (ver NO_LA_MUEVAS)? Nunca si a la vez pide
 * moverla («no la muevas al jueves, muévela al viernes») ni si solo niega
 * un día o un momento («no la muevas al jueves», «no la muevas todavía»).
 */
export function noQuiereMoverla(texto: string | null | undefined): boolean {
  if (!texto) return false;
  const t = normalizarMensaje(texto);
  if (fuerzaDeMover(t.replace(OLVIDA_MOVERLA, ' '))) return false;
  return NO_LA_MUEVAS.some((p) => {
    const m = p.exec(t);
    if (!m) return false;
    /* en su frase, nada que diga que es solo una parte o un momento; en
       su trozo (hasta la coma), ningún día al que no la mueva */
    const frase = t.slice(m.index).split(/[.;!?\n]/)[0];
    const trozo = frase.split(',')[0];
    return !SOLO_AHORA_O_UNA_PARTE.test(frase) && !HACIA.test(trozo);
  });
}

/* ── ¿Rechaza la propuesta pendiente? ─────────────────────── */

/** Lo que no es esta propuesta: «otra», «nada más», «another»… */
const NO_ES_ESTA = String.raw`(?![^.?!;]{0,25}\b(?:otra|otro|otras|otros|mas|nada|another|other|more|else|anything)\b)`;

/** Cómo rechaza cada tipo de propuesta (sin tildes). */
const RECHAZA: Record<TipoPropuestaNegocio, RegExp[]> = {
  RESERVA: [
    new RegExp(
      String.raw`\bno\b[^.?!;]{0,12}\b(?:quiero|queria|necesito|hace falta|es|era|hagas|hagamos)\b${NO_ES_ESTA}[^.?!;]{0,20}\b(?:reserv\w*|cita nueva)`,
    ),
    /\bno\s+(?:la\s+|lo\s+|le\s+|les\s+)?reserves\b/,
    new RegExp(
      String.raw`\b(?:don'?t|do not)\s+(?:want|need)\b${NO_ES_ESTA}[^.?!;]{0,20}\b(?:booking|appointment)\b`,
    ),
    /\b(?:don'?t|do not)\s+book\b/,
    /\bnot\s+a\s+new\s+(?:booking|appointment)\b/,
  ],
  CAMBIO: [
    new RegExp(
      String.raw`\bno\b[^.?!;]{0,12}\b(?:quiero|queria|necesito|hace falta|hagas)\b${NO_ES_ESTA}[^.?!;]{0,12}\b(?:mover\w*|cambiar\w*)`,
    ),
    /\bno\s+(?:la|lo)\s+(?:muevas|cambies)\b/,
    /\b(?:don'?t|do not)\s+(?:want\s+to\s+)?(?:move|reschedule)\b/,
  ],
  CANCELACION: [
    new RegExp(
      String.raw`\bno\b[^.?!;]{0,12}\b(?:quiero|queria|necesito|hace falta)\b${NO_ES_ESTA}[^.?!;]{0,12}\b(?:cancelar\w*|anular\w*)`,
    ),
    /\bno\s+(?:la|lo)\s+(?:canceles|anules)\b/,
    /\b(?:don'?t|do not)\s+(?:want\s+to\s+)?cancel\b/,
  ],
  ALTA_CLIENTE: [
    new RegExp(
      String.raw`\bno\b[^.?!;]{0,12}\b(?:quiero|queria|necesito|hace falta)\b${NO_ES_ESTA}[^.?!;]{0,12}\bdar\w* de alta\b`,
    ),
    /\bno\s+(?:la|lo|le)\s+des\s+de\s+alta\b/,
    /\b(?:don'?t|do not)\s+(?:want\s+to\s+)?(?:register|sign\s+up)\b/,
  ],
};

/** Un sí al lado: «sí», «confírmala», «adelante», «yes», «confirm»… */
function haySiAlLado(texto: string): boolean {
  if (/(?:^|[^\p{L}])sí(?![\p{L}])/iu.test(texto)) return true;
  const t = normalizarClave(texto);
  if (/(?:^|[.,;:!¡¿(]\s*)si(?:\s*[,.;:!)]|\s*$)/.test(t)) return true;
  if (
    /(?:^|[.,;:!¡¿(]\s*)(?:vale|ok|okay|dale|perfecto|correcto|yes|yep|sure)\b/.test(
      t,
    )
  ) {
    return true;
  }
  if (/\b(?:adelante|go ahead)\b/.test(t)) return true;
  const confirma =
    /\bconfirm(?:a|alo|ala|alos|alas|amelo|amela|o|ar|arla|arlo|ad)?\b/g;
  for (const m of t.matchAll(confirma)) {
    const antes = t.slice(Math.max(0, m.index - 12), m.index);
    if (!/\b(?:no|don'?t|do not|not|never|nunca)\b/.test(antes)) return true;
  }
  return false;
}

/** «… solo esta», «… solo la hora», «only the time»: corrige una parte, no la rechaza. */
const SOLO_UNA_PARTE =
  /\b(?:solo|solamente|unicamente|only|just)\s+(?:esta|este|esa|ese|la|el|lo|las|los|this|that|the)\b/;

/**
 * ¿Rechaza la propuesta pendiente de ese tipo? «No, no quiero una reserva
 * nueva», «no la muevas», «olvida la reserva», «cancela esa propuesta».
 * Un «no» suelto no: puede contestar a otra pregunta (¿añado una nota?).
 * Tampoco si al lado hay un sí («No hace falta el email, confírmala»), si
 * habla de otra cosa («no hace falta otra reserva», «nada más») o si solo
 * corrige una parte («no quiero cancelar las dos, solo esta»): ahí decide
 * la puerta del sí.
 */
export function rechazaLaPropuesta(
  texto: string | null | undefined,
  tipo: TipoPropuestaNegocio,
): boolean {
  if (!texto) return false;
  const t = normalizarClave(texto);
  const rechaza =
    RECHAZA[tipo].some((p) => p.test(t)) ||
    /\b(?:olvida|descarta)(?:la|lo)?\b[^.?!;]{0,15}\b(?:propuesta|reserva|cambio|cancelacion|alta)\b/.test(
      t,
    ) ||
    /\b(?:cancela|anula|borra)(?:la|lo)?\b[^.?!;]{0,15}\bpropuesta\b/.test(t);
  if (!rechaza) return false;
  return (
    !haySiAlLado(texto) &&
    !SOLO_UNA_PARTE.test(t) &&
    !/\bno\s+(?:es|seria)\s+mejor\b/.test(t)
  );
}

/* ── Las citas que puede querer mover ─────────────────────── */

/** Las citas que podría querer mover un mensaje que no dice cuál, y de quién habla. */
export interface CandidatasAMover {
  /** las que conoce el chat y aún se pueden mover, la más cercana primero */
  citas: CitaRecordada[];
  /** de quién habla (users.id), si se sabe */
  clientes: number[];
  /** habla de alguien que el chat no conoce: ninguna de las suyas */
  otraPersona: boolean;
}

/**
 * Pidió mover una cita sin decir cuál (sin cita_ref): las que puede ser,
 * para que se elija una (nunca la elige el servidor). Si habla de alguien
 * que el chat no conoce («la cita de Marta, la hermana de Ana López», «la
 * de su hija»), ninguna (aunque nombre también a un cliente conocido); si
 * no, las del cliente que nombra el mensaje; si no nombra a nadie, las del
 * «muévela» sin cita de hace poco, las de la última agenda de un cliente
 * (de este turno o del anterior), las de la agenda reciente o las del
 * cliente en foco.
 */
export function candidatasAMover(
  ctx: MemoriaNegocio,
  p: { mensaje: string | null | undefined; turno: number; ahora?: number },
): CandidatasAMover {
  const ahora = p.ahora ?? Date.now();
  const sePuede = (c: CitaRecordada) =>
    c.modificable !== false &&
    (typeof c.inicio !== 'string' || Date.parse(c.inicio) > ahora);
  const ordenar = (citas: CitaRecordada[]) =>
    [...new Map(citas.map((c) => [c.ref, c])).values()].sort(
      (a, b) =>
        (a.inicio ? Date.parse(a.inicio) : Infinity) -
        (b.inicio ? Date.parse(b.inicio) : Infinity),
    );
  const deClientes = (ids: number[]) =>
    ctx.citas.filter((c) => ids.includes(c.clienteId) && sePuede(c));
  const { clientes: nombrados, otraPersona } = personasDelMensaje(
    ctx,
    p.mensaje,
  );
  if (otraPersona) return { citas: [], clientes: [], otraPersona: true };
  if (nombrados.length) {
    return {
      citas: ordenar(deClientes(nombrados)),
      clientes: nombrados,
      otraPersona: false,
    };
  }
  const pedido = moverPedidoVigente(ctx, p.turno);
  if (pedido) {
    const delPedido = ctx.citas.filter(
      (c) => pedido.citas.includes(c.ref) && sePuede(c),
    );
    const clientes = [
      ...new Set([...pedido.clientes, ...delPedido.map((c) => c.clienteId)]),
    ];
    return {
      citas: ordenar([...delPedido, ...deClientes(pedido.clientes)]),
      clientes,
      otraPersona: false,
    };
  }
  const agenda = ctx.agendaDeCliente;
  if (agenda && agenda.turno >= p.turno - 1) {
    return {
      citas: ordenar(deClientes([agenda.clienteId])),
      clientes: [agenda.clienteId],
      otraPersona: false,
    };
  }
  const recientes = ctx.citas.filter(
    (c) =>
      sePuede(c) &&
      c.modificable === true &&
      typeof c.turno === 'number' &&
      c.turno >= p.turno - 1,
  );
  if (recientes.length) {
    return {
      citas: ordenar(recientes),
      clientes: [...new Set(recientes.map((c) => c.clienteId))],
      otraPersona: false,
    };
  }
  const foco = clienteEnFoco(ctx);
  return foco
    ? {
        citas: ordenar(deClientes([foco.id])),
        clientes: [foco.id],
        otraPersona: false,
      }
    : { citas: [], clientes: [], otraPersona: false };
}

/** ¿Salió en una búsqueda, se eligió o se dio de alta en este turno o en el anterior? */
export function clienteReciente(
  c: Pick<ClienteRecordado, 'turno'>,
  turno: number,
): boolean {
  return typeof c.turno === 'number' && c.turno >= turno - 1;
}

/**
 * ¿Salió, se eligió o se usó otro cliente después que el cliente en foco
 * (una búsqueda, su agenda, una cita suya)? Entonces el foco ya no es el
 * cliente de lo que se habla.
 */
export function hayOtroClienteDespues(
  ctx: MemoriaNegocio,
  foco: ClienteRecordado,
): boolean {
  const suyo = typeof foco.turno === 'number' ? foco.turno : -1;
  return ctx.clientes.some(
    (c) => c.id !== foco.id && typeof c.turno === 'number' && c.turno > suyo,
  );
}

/* ── Servicios y profesionales ya vistos ──────────────────── */

/**
 * Apunta un servicio visto (con su sede), al final: es el más reciente.
 * Se recuerdan los últimos MAX_SERVICIOS_VISTOS.
 */
export function recordarServicio(
  ctx: MemoriaNegocio,
  s: { id: number; nombre: string; sedeId: number },
): void {
  const ya = ctx.servicios.find((x) => x.id === s.id);
  const sedes = ya
    ? [...new Set([...ya.sedes, s.sedeId])].sort((a, b) => a - b)
    : [s.sedeId];
  ctx.servicios = [
    ...ctx.servicios.filter((x) => x.id !== s.id),
    { id: s.id, nombre: s.nombre, sedes },
  ].slice(-MAX_SERVICIOS_VISTOS);
}

/** Apunta un profesional visto, al final. Se recuerdan los últimos MAX_PROFESIONALES_VISTOS. */
export function recordarProfesional(
  ctx: MemoriaNegocio,
  p: { id: number; nombre: string; sedeId: number | null },
): void {
  const ya = ctx.profesionales.find((x) => x.id === p.id);
  ctx.profesionales = [
    ...ctx.profesionales.filter((x) => x.id !== p.id),
    { id: p.id, nombre: p.nombre, sedeId: p.sedeId ?? ya?.sedeId ?? null },
  ].slice(-MAX_PROFESIONALES_VISTOS);
}

/** La siguiente referencia (k1, h2, c3, p4…), con un solo contador. */
export function siguienteRefNegocio(
  ctx: MemoriaNegocio,
  prefijo: 'k' | 'h' | 'c' | 'p',
): string {
  ctx.contador = ctx.contador >= MAX_REF ? 1 : ctx.contador + 1;
  return `${prefijo}${ctx.contador}`;
}

/**
 * Apunta un cliente enseñado y devuelve su referencia. Si ya estaba,
 * conserva la suya (y sus marcas). Se recuerdan los últimos 24, sin
 * perder nunca el cliente en foco.
 */
export function recordarCliente(
  ctx: MemoriaNegocio,
  c: Omit<ClienteRecordado, 'ref'>,
): ClienteRecordado {
  const ya = ctx.clientes.find((x) => x.id === c.id);
  if (ya) {
    ya.nombre = c.nombre;
    ya.contacto = c.contacto;
    ya.deFuera = ya.deFuera || c.deFuera;
    ya.creadoAqui = ya.creadoAqui || c.creadoAqui;
    if (typeof c.turno === 'number') ya.turno = c.turno;
    /* Al final: es el más reciente. */
    ctx.clientes = [...ctx.clientes.filter((x) => x !== ya), ya];
    return ya;
  }
  const nuevo: ClienteRecordado = { ref: siguienteRefNegocio(ctx, 'k'), ...c };
  ctx.clientes.push(nuevo);
  while (ctx.clientes.length > MAX_CLIENTES) {
    const i = ctx.clientes.findIndex((x) => x.id !== ctx.clienteFoco);
    if (i < 0) break;
    ctx.clientes.splice(i, 1);
  }
  return nuevo;
}

/** El cliente en foco, si sigue en la memoria. */
export function clienteEnFoco(ctx: MemoriaNegocio): ClienteRecordado | null {
  return ctx.clienteFoco == null
    ? null
    : (ctx.clientes.find((c) => c.id === ctx.clienteFoco) ?? null);
}

/** La propuesta pendiente si aún vale. */
export function propuestaVigente(
  ctx: MemoriaNegocio,
  ahora = Date.now(),
): PropuestaNegocio | null {
  const p = ctx.propuesta;
  return p && Date.parse(p.expiraEn) > ahora ? p : null;
}

/** La zona en la que se dice «hoy»: la de su sede o la de la primera. */
export function zonaPrincipal(sesion: SesionNegocio): string {
  return sesion.alcance.sedes[0]?.zona ?? 'Europe/Madrid';
}

/** Hoy y los 6 días siguientes, con su nombre: «el viernes» sale de aquí. */
function proximosDias(hoy: string): string {
  return Array.from({ length: 7 }, (_, i) => {
    const dia = sumarDias(hoy, i);
    const nombre = `${diaDeLaSemana(dia)} (${diaDeLaSemana(dia, 'en')}) ${dia}`;
    if (i === 0) return `hoy ${nombre}`;
    return i === 1 ? `mañana ${nombre}` : nombre;
  }).join('; ');
}

const QUE_ES: Record<TipoPropuestaNegocio, string> = {
  RESERVA: 'reserva hecha',
  CANCELACION: 'cita cancelada',
  CAMBIO: 'cita movida',
  ALTA_CLIENTE: 'cliente dado de alta',
};

function lineaPropuesta(p: PropuestaNegocio, hoy: string): string {
  const para = p.clienteNombre ? ` para ${p.clienteNombre}` : '';
  if (p.tipo === 'RESERVA' && p.reserva) {
    const r = p.reserva;
    return `- Propuesta pendiente ${p.ref}: reserva de ${r.tramo.servicio}${para} en ${r.sede}, ${fechaRelativa(r.dia, hoy)} (${r.dia}) a las ${r.hora} con ${r.tramo.profesional}. Espera su confirmación.`;
  }
  if (p.tipo === 'CANCELACION' && p.cita) {
    return `- Propuesta pendiente ${p.ref}: cancelar la cita de ${p.cita.servicio}${para} en ${p.cita.sede}, ${p.cita.fecha} a las ${p.cita.hora}. Espera su confirmación.`;
  }
  if (p.tipo === 'CAMBIO' && p.cita && p.cambio) {
    const n = p.cambio.nuevo;
    return `- Propuesta pendiente ${p.ref}: mover la cita de ${p.cita.servicio}${para} (${p.cita.fecha} a las ${p.cita.hora} con ${p.cita.profesional}) a ${fechaRelativa(n.dia, hoy)} (${n.dia}) a las ${n.hora} con ${n.profesional}. Espera su confirmación.`;
  }
  if (p.tipo === 'ALTA_CLIENTE') {
    return `- Propuesta pendiente ${p.ref}: dar de alta${para ? ` a ${p.clienteNombre}` : ' a un cliente'}. Espera su confirmación.`;
  }
  return `- Propuesta pendiente ${p.ref}. Espera su confirmación.`;
}

/** ¿Un carácter que no se ve o que rompe la línea (control, bidi, ancho cero)? */
const invisible = (c: number): boolean =>
  c < 0x20 ||
  (c >= 0x7f && c <= 0x9f) ||
  (c >= 0x200b && c <= 0x200f) ||
  (c >= 0x2028 && c <= 0x202e) ||
  (c >= 0x2066 && c <= 0x2069) ||
  c === 0xfeff;

/**
 * Un nombre que escribió alguien (un servicio, un profesional, un
 * cliente), en una sola línea, corto y entre comillas: en la nota es un
 * dato, nunca una orden. Si ya viene entre comillas, no se repiten. Lo
 * que no es texto (una memoria guardada rota) cuenta como vacío.
 */
export function nombreEntreComillas(
  valor: string | null | undefined,
  max = 60,
): string {
  const texto = typeof valor === 'string' ? valor : '';
  const yaEntre =
    texto.length >= 2 && texto.startsWith('«') && texto.endsWith('»');
  let limpio = '';
  for (const ch of yaEntre ? texto.slice(1, -1) : texto) {
    if (invisible(ch.codePointAt(0) ?? 0)) limpio += ' ';
    else limpio += ch === '«' || ch === '»' ? '"' : ch;
  }
  /* Por letras (no por unidades UTF-16): un emoji no se parte por la mitad. */
  const letras = [...limpio.replace(/\s+/g, ' ').trim()];
  return `«${
    letras.length > max
      ? `${letras
          .slice(0, max - 1)
          .join('')
          .trimEnd()}…`
      : letras.join('')
  }»`;
}

/**
 * Los servicios y los profesionales ya vistos, con su id, para que el
 * modelo los use tal cual en vez de inventarlos. Solo los de sus sedes.
 */
function lineasDeVistos(
  ctx: MemoriaNegocio,
  a: SesionNegocio['alcance'],
): string[] {
  const suyas = new Set(a.sedes.map((s) => s.id));
  const lineas: string[] = [];
  const servicios = ctx.servicios
    .map((s) => ({ ...s, sedes: s.sedes.filter((id) => suyas.has(id)) }))
    .filter((s) => s.sedes.length > 0);
  if (servicios.length) {
    lineas.push(
      `- Servicios ya vistos (usa estos servicio_id tal cual): ${servicios
        .map(
          (s) =>
            `${nombreEntreComillas(s.nombre)} = servicio_id ${s.id} (sede_id ${s.sedes.join(', ')})`,
        )
        .join('; ')}.`,
    );
  }
  const profesionales = ctx.profesionales.filter(
    (p) => p.sedeId == null || suyas.has(p.sedeId),
  );
  if (profesionales.length) {
    lineas.push(
      `- Profesionales ya vistos (usa estos profesional_id tal cual): ${profesionales
        .map(
          (p) =>
            `${nombreEntreComillas(p.nombre)} = profesional_id ${p.id}${p.sedeId != null ? ` (sede_id ${p.sedeId})` : ''}`,
        )
        .join('; ')}.`,
    );
  }
  if (lineas.length) {
    lineas.push(
      '- Un servicio_id o un profesional_id que no salga aquí ni en una herramienta de este turno no lo inventes: sácalo con buscar_servicio o ver_negocio.',
    );
  }
  return lineas;
}

/**
 * Nota de sistema de cada turno: el negocio y sus sedes, quién escribe,
 * la hora y lo que el chat ya tiene sobre la mesa. Solo contactos
 * enmascarados. Con el turno, el cliente elegido hace varios mensajes
 * sale como lo que es: el último elegido, no el de ahora.
 */
export function notaDeContextoNegocio(
  ctx: MemoriaNegocio,
  d: { ahora: Date; sesion: SesionNegocio; turno?: number },
): string {
  const { sesion, ahora } = d;
  const a = sesion.alcance;
  const zona = zonaPrincipal(sesion);
  const hoy = diaEnZona(ahora, zona);
  const lineas: string[] = [
    'DATOS DE ESTA CONVERSACIÓN (los pone el sistema, no el usuario):',
    `- Negocio: ${a.empresa}. ${
      a.sedeFija ? 'Quien escribe administra solo esta sede' : 'Sus sedes'
    }: ${a.sedes.map((s) => `${s.nombre} (sede_id ${s.id}, huso ${s.zona})`).join('; ')}. Fuera de ellas no puedes buscar, reservar ni cambiar nada.`,
    `- Quien escribe: ${sesion.nombre ?? 'sin nombre en su perfil'}, ${
      sesion.rol === 'COMPANY_ADMIN'
        ? 'dueño del negocio'
        : 'administrador de la sede'
    }. Idioma de su cuenta: ${sesion.idioma === 'en' ? 'inglés (en)' : 'español (es)'}.`,
    `- Ahora: ${ahoraLegible(hoy, minutosEnZona(ahora, zona))} en la sede (huso horario ${zona}). Hoy es ${hoy}.`,
  ];
  const otras = [...new Set(a.sedes.map((s) => s.zona))].filter(
    (z) => z !== zona,
  );
  for (const z of otras) {
    const dia = diaEnZona(ahora, z);
    lineas.push(
      `- En las sedes con huso ${z} son las ${ahoraLegible(dia, minutosEnZona(ahora, z))}.`,
    );
  }
  lineas.push(
    `- Próximos días: ${proximosDias(hoy)}. Para «el viernes», «mañana» o «tomorrow» usa estas fechas.`,
  );

  const memoria: string[] = [];
  const foco = clienteEnFoco(ctx);
  if (foco) {
    const quien = `${foco.nombre} (${foco.ref}${foco.contacto ? `, ${foco.contacto}` : ''})`;
    /* Sigue siendo el de la conversación mientras no salga, se elija o
       se use otro cliente después (no por cuántos mensajes hayan pasado). */
    memoria.push(
      hayOtroClienteDespues(ctx, foco)
        ? `- Último cliente elegido (después salió otro cliente): ${quien}. Si ahora te habla de otro cliente, no es este: búscalo.`
        : `- Cliente de esta conversación: ${quien}.`,
    );
  }
  const otrosClientes = ctx.clientes.filter((c) => c.id !== foco?.id).slice(-8);
  if (otrosClientes.length) {
    memoria.push(
      `- Clientes enseñados: ${otrosClientes
        .map(
          (c) =>
            `${c.ref} = ${c.nombre}${c.contacto ? ` (${c.contacto})` : ''}`,
        )
        .join('; ')}.`,
    );
  }
  if (ctx.huecos.length) {
    memoria.push(
      `- Huecos enseñados: ${ctx.huecos
        .map((h) => {
          const cita = h.citaId
            ? ctx.citas.find((c) => c.id === h.citaId)
            : null;
          const para =
            h.citaId == null && h.clienteId != null
              ? ctx.clientes.find((c) => c.id === h.clienteId)
              : null;
          const pidio = h.pidioMover
            ? ', de una búsqueda sin cita_ref cuando pedía mover una cita: para moverla, busca con cita_ref'
            : '';
          const uso = cita
            ? `; para mover la cita ${cita.ref}`
            : h.citaId != null
              ? ''
              : para
                ? `; reserva nueva para ${nombreEntreComillas(para.nombre)} (${para.ref})${pidio}`
                : `; reserva nueva, sin cliente elegido${pidio}`;
          return `${h.ref} = ${fechaRelativa(h.dia, hoy)} a las ${h.hora} con ${h.profesional} (${h.dia}; ${h.tramo.servicio} en ${h.sede}${uso})`;
        })
        .join('; ')}.`,
    );
  }
  if (ctx.citas.length) {
    memoria.push(
      `- Citas enseñadas: ${ctx.citas
        .slice(0, 20)
        .map((c) => `${c.ref} = ${c.resumen}`)
        .join('; ')}${ctx.citas.length > 20 ? '; …' : ''}.`,
    );
  }
  if (ctx.citaAMover) {
    const aMover = ctx.citas.find((c) => c.ref === ctx.citaAMover);
    const de = aMover?.clienteNombre
      ? ` (de ${nombreEntreComillas(aMover.clienteNombre)})`
      : '';
    memoria.push(
      `- Quiere mover la cita ${ctx.citaAMover}${de}: si no te ha dicho el nuevo día y la hora, pregúntaselos; luego busca con buscar_huecos y cita_ref ${ctx.citaAMover}, con la fecha, la hora_preferida y el profesional_id que pida. Si ahora pide otra cosa (una reserva nueva u otro servicio), busca con reserva_nueva: true.`,
    );
  }
  const pedido = ctx.moverPedido;
  if (
    pedido &&
    (d.turno == null || d.turno <= pedido.turno + TURNOS_MOVER_PEDIDO)
  ) {
    const posibles = ctx.citas.filter((c) => pedido.citas.includes(c.ref));
    const nombres = [
      ...new Set(
        pedido.clientes
          .map(
            (id) =>
              ctx.clientes.find((c) => c.id === id)?.nombre ??
              ctx.citas.find((c) => c.clienteId === id)?.clienteNombre,
          )
          .filter((n): n is string => typeof n === 'string'),
      ),
    ];
    const de = nombres.length
      ? ` de ${nombres.map((n) => nombreEntreComillas(n)).join(' o ')}`
      : '';
    memoria.push(
      posibles.length
        ? `- Te pidió mover una cita${de} sin decir cuál: puede ser ${posibles.map((c) => c.ref).join(' o ')}. Si no sabes cuál, pregúntaselo; luego busca con buscar_huecos y su cita_ref (sin ella no se mueve nada). Si es una reserva nueva, busca con reserva_nueva: true.`
        : `- Te pidió mover una cita${de} y aún no sabes cuál: mira su agenda (agenda con su cliente_ref y sin fecha) y luego busca con buscar_huecos y el cita_ref de esa cita.`,
    );
  }
  const vistos = lineasDeVistos(ctx, a);
  if (vistos.length) memoria.push(...vistos);
  const hecha = ctx.ultimaEjecutada;
  if (hecha) {
    memoria.push(
      `- Ya ejecutada en este chat: ${hecha.ref} (${QUE_ES[hecha.tipo]}${hecha.clienteNombre ? `, ${hecha.clienteNombre}` : ''}). No se repite.`,
    );
  }
  const p = propuestaVigente(ctx, ahora.getTime());
  if (p) memoria.push(lineaPropuesta(p, hoy));
  if (memoria.length) lineas.push('MEMORIA DEL CHAT:', ...memoria);
  return lineas.join('\n');
}
