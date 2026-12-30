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
import {
  DIA_DE_LA_SEMANA,
  diaEnZona,
  diaSemanaDeDia,
  minutosEnZona,
  sumarDias,
} from '../logica/tiempo';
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

/**
 * Lo que salió de lo de siempre del cliente y no de lo que se escribió
 * (undécima ronda, decisión del dueño): la sede en que suele venir, su
 * servicio de siempre o los dos. El texto fijo de la reserva lo dice.
 */
export interface DeSiempre {
  sede?: true;
  servicio?: true;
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
  /**
   * Hueco de reserva nueva de una búsqueda que pedía reservar con
   * palabras («resérvale otra», «una cita nueva»): aunque haya un cambio
   * pendiente del mismo cliente, es una reserva (no se pregunta).
   */
  otraCita?: true;
  /**
   * El turno en que se buscó: los huecos de un cliente solo dicen que
   * «sigue con lo suyo» si son de este turno o del anterior (R6A-4). Los
   * guardados antes de existir el campo no lo traen (de hace rato).
   */
  turno?: number;
  /**
   * La búsqueda de la que sale: la ref del primer hueco de esa búsqueda.
   * Un turno guarda todas sus búsquedas (S4, 3607) y así se sabe qué
   * tarjetas son de la misma (una por sede, M6). Los guardados antes de
   * existir el campo no lo traen.
   */
  busqueda?: string;
  /**
   * Reserva nueva de un cliente: la sede o el servicio de la búsqueda
   * salieron de lo de siempre del cliente, no del mensaje (undécima
   * ronda). Pasa a su propuesta. Sin el campo, de nada de eso.
   */
  deSiempre?: DeSiempre;
  /**
   * El turno en que lo tocó en su tarjeta sin tener cliente (y se le
   * preguntó para quién es): su sede y su servicio ya los eligió él, y lo
   * de siempre no los cambia (undécima ronda). Sin el campo, no lo tocó.
   */
  tocado?: number;
  /**
   * Reserva nueva que es el primer paso de llevar a esta sede una cita
   * del cliente que está en otra (el «sí» a los dos pasos, R7A-5): esa
   * cita (appointments.id). Pasa a su propuesta: su «Ojo» dice que,
   * cuando se confirme, se prepara la cancelación de esa (duodécima
   * ronda, M1). Sin el campo, no lo es.
   */
  llevaLaCita?: number;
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
  /** Lo que dicen sus botones, como en su tarjeta (las de la agenda). */
  servicio?: string;
  fecha?: string;
  hora?: string;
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
  /**
   * La reservó o la movió esta conversación: sigue en la memoria con su
   * cita_ref aunque otra agenda no la enseñe («la que acabamos de
   * reservar», revisión H2). Al cancelarla aquí deja de serlo. Sin el
   * campo, no lo es.
   */
  hechaAqui?: true;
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
  /**
   * El nombre del servicio en cada idioma, solo si cambia de uno a otro:
   * el «Ojo» de un texto en otro idioma lo nombra en el suyo (FD-11).
   */
  servicioPorIdioma?: ServicioPorIdioma;
  profesional: string | null;
  sedeNombre: string | null;
  /**
   * Es la cita que esta reserva lleva a otra sede (su primer paso, M1):
   * cuando se confirme la reserva, se ofrece preparar su cancelación, con
   * su tarjeta y su «sí». Sin el campo, no lo es.
   */
  seCancelaDespues?: true;
}

/** El nombre de un servicio en español y en inglés. */
export interface ServicioPorIdioma {
  es: string;
  en: string;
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
  /**
   * El nombre de su servicio en cada idioma, solo si cambia de uno a
   * otro: la tarjeta que vuelve en otro idioma lo nombra en el suyo
   * (FD-11). Las de antes no lo traen.
   */
  servicioPorIdioma?: ServicioPorIdioma;
  /**
   * RESERVA: su sede o su servicio salieron de lo de siempre del cliente
   * (del hueco del que sale): el texto fijo lo dice («…, su servicio de
   * siempre, …», «…, donde suele venir»). Sin el campo, nada.
   */
  deSiempre?: DeSiempre;
  /**
   * RESERVA: la cita (appointments.id) que esta reserva lleva a otra sede,
   * si es su primer paso (M1): al confirmarla se mira si esa sigue en pie
   * antes de ofrecer su cancelación (revisión R9B-9). Sin el campo, no se
   * mira.
   */
  llevaLaCita?: number;
  /**
   * CANCELACION: el cliente tiene otra cita a esa misma hora en otra sede
   * (tras llevar una cita a otra sede, M1): el texto fijo dice la sede de
   * la que se cancela (revisión R9B-3). Sin el campo, no la dice.
   */
  conSuSede?: true;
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
  /**
   * ALTA_CLIENTE: lo que escribió quien da el alta. Nunca una contraseña.
   * parecidos: los nombres de clientes de su cartera que se parecen al del
   * alta (puede ser una errata): el texto fijo los nombra antes del «sí».
   * loDemas: lo que su mensaje pedía además del alta («y le pones el corte
   * el miércoles 13 a las 17»), sin emails ni teléfonos: al confirmar el
   * alta, se sigue con ello (R6B-3).
   */
  alta?: {
    nombre: string;
    telefono: string;
    email: string;
    parecidos?: string[];
    loDemas?: string;
  };
  /**
   * La propuesta pendiente que esta reemplazó (de otro cliente o de otro
   * tipo): el texto fijo dice que esa queda descartada.
   */
  reemplaza?: {
    ref: string;
    tipo: TipoPropuestaNegocio;
    clienteNombre: string | null;
  };
}

/** Por qué se descartó una propuesta sin hacerse. */
export type MotivoDescarte = 'reemplazada' | 'rechazada' | 'mover' | 'caducada';

/** Lo justo de una propuesta para nombrarla después («la reserva de Corte para Ana»). */
export interface PropuestaNombrada {
  tipo: TipoPropuestaNegocio;
  clienteId: number | null;
  clienteNombre: string | null;
  servicio: string | null;
}

/**
 * Una propuesta que se descartó sin hacerse: si luego llega su Confirmar,
 * se dice qué pasó con ella (nunca se hace).
 */
export interface PropuestaDescartada {
  ref: string;
  tipo: TipoPropuestaNegocio;
  clienteNombre: string | null;
  /** el turno en que se descartó */
  turno: number;
  por: MotivoDescarte;
  /** opcionales (las de antes no los traen): para nombrarla en el aviso */
  clienteId?: number | null;
  servicio?: string | null;
  /** la que la sustituyó, si se descartó al preparar otra */
  sustituta?: PropuestaNombrada;
}

/** Propuestas descartadas que se recuerdan como mucho (las últimas). */
const MAX_DESCARTADAS = 5;

/** Un «muévela» sin saber qué cita: de quién hablaba y qué citas podían ser. */
export interface MoverPedido {
  turno: number;
  /** users.id de los clientes de los que hablaba (puede ir vacío) */
  clientes: number[];
  /** refs de las citas que podían ser (puede ir vacío: aún no se conocen) */
  citas: string[];
}

/**
 * Los dos pasos de llevar una cita a otra sede que dijo buscar_huecos (su
 * cita_ref y otra sede en el mensaje, R7A-5): qué cita, adónde y en qué
 * turno. El «sí» suelto del turno siguiente es su primer paso, se pidiera
 * como se pidiera («Mejor en Demo Playa», «¿se la cambias…?», revisión
 * R9C-7).
 */
export interface DosPasosDichos {
  /** appointments.id */
  citaId: number;
  /** la sede adonde la quiere llevar */
  sedeId: number;
  turno: number;
}

/**
 * La cancelación que ofreció el «Hecho» del primer paso de llevar una
 * cita a otra sede («¿Te preparo ahora la cancelación de su cita del…?»,
 * M1): qué cita (appointments.id), cómo se nombró y en qué turno. Vale el
 * turno siguiente: su «sí» solo prepara la de esa cita (revisión R9C-4).
 */
export interface CancelacionOfrecida {
  citaId: number;
  turno: number;
  servicio: string;
  /** YYYY-MM-DD y HH:MM, en la hora de su sede */
  dia: string;
  hora: string;
  sedeNombre: string | null;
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
  /**
   * Las últimas propuestas que se descartaron sin hacerse (otra las
   * reemplazó, las rechazó por escrito o se empezó a mover una cita). Sin
   * el campo, ninguna.
   */
  descartadas?: PropuestaDescartada[];
  /**
   * La cancelación que le ofreció el «Hecho» del primer paso de llevar
   * una cita a otra sede: su «sí» del turno siguiente solo prepara esa
   * (revisión R9C-4). Sin el campo, ninguna.
   */
  cancelacionOfrecida?: CancelacionOfrecida | null;
  /**
   * Los dos pasos de llevar una cita a otra sede que se dijeron (R9C-7).
   * Sin el campo, ninguno.
   */
  dosPasos?: DosPasosDichos | null;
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

const MOTIVOS_DE_DESCARTE: readonly MotivoDescarte[] = [
  'reemplazada',
  'rechazada',
  'mover',
  'caducada',
];

function leerNombrada(valor: unknown): PropuestaNombrada | null {
  if (!esObjeto(valor) || !TIPOS.includes(valor.tipo as TipoPropuestaNegocio)) {
    return null;
  }
  return {
    tipo: valor.tipo as TipoPropuestaNegocio,
    clienteId: typeof valor.clienteId === 'number' ? valor.clienteId : null,
    clienteNombre:
      typeof valor.clienteNombre === 'string' ? valor.clienteNombre : null,
    servicio: typeof valor.servicio === 'string' ? valor.servicio : null,
  };
}

function leerDescartadas(valor: unknown): PropuestaDescartada[] {
  if (!Array.isArray(valor)) return [];
  return valor
    .filter(
      (d): d is PropuestaDescartada =>
        esObjeto(d) &&
        typeof d.ref === 'string' &&
        typeof d.turno === 'number' &&
        TIPOS.includes(d.tipo as TipoPropuestaNegocio) &&
        MOTIVOS_DE_DESCARTE.includes(d.por as MotivoDescarte),
    )
    .map((d) => {
      const leida: PropuestaDescartada = {
        ref: d.ref,
        tipo: d.tipo,
        clienteNombre:
          typeof d.clienteNombre === 'string' ? d.clienteNombre : null,
        turno: d.turno,
        por: d.por,
      };
      if (typeof d.clienteId === 'number') leida.clienteId = d.clienteId;
      if (typeof d.servicio === 'string') leida.servicio = d.servicio;
      const sustituta = leerNombrada(d.sustituta);
      if (sustituta) leida.sustituta = sustituta;
      return leida;
    })
    .slice(-MAX_DESCARTADAS);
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
  const descartadas = leerDescartadas(v.descartadas);
  if (descartadas.length) leida.descartadas = descartadas;
  const ofrecida = leerCancelacionOfrecida(v.cancelacionOfrecida);
  if (ofrecida) leida.cancelacionOfrecida = ofrecida;
  const dos = v.dosPasos;
  if (
    esObjeto(dos) &&
    typeof dos.citaId === 'number' &&
    typeof dos.sedeId === 'number' &&
    typeof dos.turno === 'number'
  ) {
    leida.dosPasos = {
      citaId: dos.citaId,
      sedeId: dos.sedeId,
      turno: dos.turno,
    };
  }
  citaAMoverVigente(leida, ahora);
  return leida;
}

function leerCancelacionOfrecida(valor: unknown): CancelacionOfrecida | null {
  if (!esObjeto(valor)) return null;
  const { citaId, turno, servicio, dia, hora, sedeNombre } = valor;
  return typeof citaId === 'number' &&
    typeof turno === 'number' &&
    typeof servicio === 'string' &&
    typeof dia === 'string' &&
    typeof hora === 'string'
    ? {
        citaId,
        turno,
        servicio,
        dia,
        hora,
        sedeNombre: typeof sedeNombre === 'string' ? sedeNombre : null,
      }
    : null;
}

/**
 * La cancelación que ofreció el «Hecho» del turno anterior (M1), si la
 * hay: solo vale el turno siguiente al de la oferta (revisión R9C-4).
 */
export function cancelacionOfrecidaVigente(
  ctx: MemoriaNegocio,
  turno: number,
): CancelacionOfrecida | null {
  const o = ctx.cancelacionOfrecida;
  return o && o.turno === turno - 1 ? o : null;
}

/* ── Propuestas descartadas ───────────────────────────────── */

/**
 * Apunta una propuesta que se descarta sin hacerse (las últimas
 * MAX_DESCARTADAS): si luego llega su Confirmar, se dice qué pasó.
 */
export function apuntarDescartada(
  ctx: MemoriaNegocio,
  p: Pick<PropuestaNegocio, 'ref' | 'tipo' | 'clienteNombre'> &
    Partial<
      Pick<PropuestaNegocio, 'clienteId' | 'reserva' | 'cambio' | 'cita'>
    >,
  por: MotivoDescarte,
  turno: number,
  sustituta?: PropuestaNegocio | null,
): void {
  const apuntada: PropuestaDescartada = {
    ref: p.ref,
    tipo: p.tipo,
    clienteNombre: p.clienteNombre ?? null,
    turno,
    por,
  };
  if (typeof p.clienteId === 'number') apuntada.clienteId = p.clienteId;
  const servicio = servicioDeLaPropuesta(p);
  if (servicio) apuntada.servicio = servicio;
  if (sustituta) apuntada.sustituta = propuestaNombrada(sustituta);
  ctx.descartadas = [
    ...(ctx.descartadas ?? []).filter((d) => d.ref !== p.ref),
    apuntada,
  ].slice(-MAX_DESCARTADAS);
}

/** El servicio de una propuesta (el de su reserva, su cambio o su cita), si lo lleva. */
function servicioDeLaPropuesta(
  p: Partial<Pick<PropuestaNegocio, 'reserva' | 'cambio' | 'cita'>>,
): string | null {
  return (
    p.reserva?.tramo?.servicio ?? p.cambio?.servicio ?? p.cita?.servicio ?? null
  );
}

/** Lo justo de una propuesta para nombrarla en un aviso. */
export function propuestaNombrada(p: PropuestaNegocio): PropuestaNombrada {
  return {
    tipo: p.tipo,
    clienteId: p.clienteId ?? null,
    clienteNombre: p.clienteNombre ?? p.alta?.nombre ?? null,
    servicio: servicioDeLaPropuesta(p),
  };
}

/** La propuesta descartada con esa referencia, si se recuerda. */
export function propuestaDescartada(
  ctx: MemoriaNegocio,
  ref: string | null | undefined,
): PropuestaDescartada | null {
  if (!ref) return null;
  return ctx.descartadas?.find((d) => d.ref === ref) ?? null;
}

/** Lo que se guarda, como mucho, de lo demás que pedía el mensaje de un alta. */
const MAX_LO_DEMAS = 400;

/**
 * Apunta en el alta pendiente lo que su mensaje pedía además del alta
 * (quien llama ya sabe que pide algo más): el mensaje sin emails ni
 * teléfonos, junto a lo de antes si es otro mensaje. Al confirmar el
 * alta, la nota pide seguir con ello (R6B-3).
 */
export function apuntarLoDemasDelAlta(
  p: PropuestaNegocio,
  mensaje: string,
): void {
  if (p.tipo !== 'ALTA_CLIENTE' || !p.alta) return;
  const limpio = mensaje
    .replace(/\S+@\S+/g, ' ')
    .replace(/\+?\d[\d\s.-]{5,}\d/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!limpio) return;
  const antes = p.alta.loDemas;
  if (antes?.includes(limpio)) return;
  p.alta.loDemas = (antes ? `${antes} / ${limpio}` : limpio).slice(
    0,
    MAX_LO_DEMAS,
  );
}

/**
 * Pone la propuesta nueva como la pendiente. Si había otra que aún valía,
 * queda descartada (apuntada) y, si era de otro cliente o de otro tipo, la
 * nueva lo lleva en `reemplaza` para que el texto fijo lo diga.
 */
export function ponerPropuesta(
  ctx: MemoriaNegocio,
  nueva: PropuestaNegocio,
  ahora = Date.now(),
): void {
  const vieja = propuestaVigente(ctx, ahora);
  if (vieja && vieja.ref !== nueva.ref) {
    apuntarDescartada(ctx, vieja, 'reemplazada', nueva.turno, nueva);
    if (vieja.clienteId !== nueva.clienteId || vieja.tipo !== nueva.tipo) {
      nueva.reemplaza = {
        ref: vieja.ref,
        tipo: vieja.tipo,
        clienteNombre: vieja.clienteNombre,
      };
    }
  }
  ctx.propuesta = nueva;
}

/* ── Citas que se acaban de reservar o mover ─────────────── */

/** Citas que se recuerdan como mucho. */
const MAX_CITAS_RECORDADAS = 60;

/**
 * Apunta la cita que se acaba de reservar o mover (con su día y su hora
 * nuevos): así se puede cancelar o mover enseguida con su cita_ref, sin
 * que una cita vieja ocupe su sitio. Con la ref que ya tenía (la que se
 * da o la de la memoria) o una nueva.
 */
export function recordarCitaHecha(
  ctx: MemoriaNegocio,
  c: Omit<CitaRecordada, 'ref'> & { ref?: string | null },
): CitaRecordada {
  const ya = ctx.citas.find((x) => x.id === c.id);
  const cita: CitaRecordada = {
    ...c,
    ref: c.ref || ya?.ref || siguienteRefNegocio(ctx, 'c'),
    hechaAqui: true,
  };
  ctx.citas = [cita, ...ctx.citas.filter((x) => x.id !== c.id)].slice(
    0,
    MAX_CITAS_RECORDADAS,
  );
  return cita;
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
 * ¿Es una palabra (sin tildes ni mayúsculas) que no es una persona, como
 * «semana», «próxima», «next» o «tomorrow» (NO_ES_PERSONA)?
 */
export function palabraQueNoEsPersona(palabra: string): boolean {
  return NO_ES_PERSONA.has(palabra);
}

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
  /* Otra palabra pegada, con mayúscula, que no es de nadie conocido. Un
     tratamiento («Mrs Nunez», «la Sra Nunez», «Don Vidal») no es otro
     nombre: es el mismo cliente (R6A-3). */
  const deOtro = (
    x: (typeof lista)[number] | undefined,
  ): x is (typeof lista)[number] =>
    !!x &&
    /^\p{Lu}\p{Ll}/u.test(x.cruda) &&
    x.clave.length >= 3 &&
    !suyas.has(x.clave) &&
    !TRATAMIENTOS.has(x.clave) &&
    !NO_ES_PERSONA.has(x.clave) &&
    !NO_ES_NOMBRE.has(x.clave) &&
    !conocidas.has(x.clave);
  /* Si lo que sale es su apellido, el nombre de delante es el de otra:
     «Lola Nunez» cuando el chat solo conoce a Clara Nunez (L13). No al
     empezar el mensaje o la frase, donde la mayúscula no dice nada. */
  const esSuApellido = palabrasUtiles(c.nombre, new Set())[0] !== palabra;
  return lista.some((p, i) => {
    if (p.clave !== palabra) return false;
    const sig = lista[i + 1];
    if (deOtro(sig) && /^\s+$/.test(texto.slice(p.hasta, sig.desde))) {
      return true;
    }
    const ant = lista[i - 1];
    return (
      esSuApellido &&
      deOtro(ant) &&
      /^\s+$/.test(texto.slice(ant.hasta, p.desde)) &&
      i - 1 > 0 &&
      !/[.!?¿¡]\s*$/.test(texto.slice(0, ant.desde))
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
  const clientes = enteros
    .filter((p) => !aMedias.includes(p))
    .map((p) => p.id);
  return {
    clientes,
    /* «me está llamando una señora» sin nombrar a nadie conocido: otra
       persona (si nombra a un cliente, puede ser ese) (L32) */
    otraPersona:
      aMedias.length > 0 ||
      nombraAOtraPersona(ctx, texto) ||
      hablaDeUnTercero(texto) ||
      (clientes.length === 0 && hablaDeAlguienSinNombre(texto)),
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
 * Lo que puede ir delante del nombre: el artículo, el tratamiento o los
 * dos, con su punto o sin él («la Sra.», «el señor», «la Srta.», «Dña.»,
 * «D.», «el Dr.»; «Mrs.», «Mr», «Ms.»), sin tildes ni mayúsculas. Con una
 * sola palabra, «para la Sra. Soto» daba «sra» por otra persona (revisión
 * R9C-8).
 */
const DELANTE_DEL_NOMBRE = String.raw`(?:(?:la|el)\s+)?(?:(?:don|dona|dna|d|senor|senora|senorita|sr|sra|srta|sres|sras|dr|dra|mr|mrs|ms|miss)\.?\s+)?`;

/**
 * Dónde suele ir de quién es la cita o quién escribe: «la cita de X»,
 * «para X», «mueve a X», «X quiere…», «soy X», «ha llamado X», «move X
 * to…».
 */
const DE_QUIEN: RegExp[] = [
  new RegExp(
    String.raw`\b(?:cita|citas|reserva|reservas|turno|hueco|huecos)\s+(?:de|del|para)\s+${DELANTE_DEL_NOMBRE}(\p{L}+)`,
    'gu',
  ),
  new RegExp(String.raw`\bpara\s+${DELANTE_DEL_NOMBRE}(\p{L}+)`, 'gu'),
  new RegExp(
    String.raw`\b(?:muev\w*|mover\w*|pasa\w*|cambi\w*|reprogram\w*|traslad\w*|adelant\w*|atras\w*|retras\w*)\s+a\s+${DELANTE_DEL_NOMBRE}(\p{L}+)`,
    'gu',
  ),
  new RegExp(
    String.raw`\b(?:appointment|appointments|booking|bookings|slot|slots)\s+(?:of|for)\s+${DELANTE_DEL_NOMBRE}(\p{L}+)`,
    'gu',
  ),
  new RegExp(String.raw`\bfor\s+${DELANTE_DEL_NOMBRE}(\p{L}+)`, 'gu'),
  /\b(\p{L}+)'s\s+(?:appointment|booking)/gu,
  /(?:^|[.!?¿¡:;,«"]\s*)(\p{L}+)\s+(?:quiere|queria|necesita|pide|dice|wants|needs|asks)\b/gu,
  /\bsoy\s+(\p{L}+)/gu,
  new RegExp(
    String.raw`\b(?:ha\s+llamado|llamo|ha\s+escrito|escribio|called|texted)\s+${DELANTE_DEL_NOMBRE}(\p{L}+)`,
    'gu',
  ),
  /(?:^|[.!?¿¡:;,]\s*)a\s+(\p{L}+)\s+(?:muev|mov|pas|cambi|reprogram|adelant|atras|retras|pon)\w*/gu,
  /\b(?:move|reschedule)\s+(\p{L}+)\s+(?:to|for|on|until)\b/gu,
];

/**
 * Una orden con el pronombre pegado, sin tildes: «para atenderla», «para
 * darle cita», «para ponérselo». No es el nombre de nadie (L32).
 */
const ORDEN_CON_PRONOMBRE =
  /^(?:atender|citar|apuntar|meter|avisar|llamar|decir|dejar|encontrar|conseguir|sacar|ofrecer|agendar|colar|mover|cambiar|reservar|ver|buscar|hacer|confirmar|cancelar|pasar|poner|dar|anular|reprogramar|mirar|recibir|arreglar|cortar)(?:se)?(?:le|la|lo|les|las|los)$/;

/**
 * ¿Habla de alguien que el chat no conoce («mueve la cita de Bea»,
 * «huecos para Bea», «Bea quiere…», «soy Bea»)? No cuenta lo que es de un
 * cliente conocido, de un profesional o un servicio ya vistos, ni los días
 * o las horas, ni una orden con el pronombre pegado («para atenderla»).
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
      return (
        p.length >= 3 &&
        !NO_ES_PERSONA.has(p) &&
        !conocidas.has(p) &&
        !ORDEN_CON_PRONOMBRE.test(p)
      );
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
    String.raw`\b(?:para|a|al|de|del|por)\s+(?:su|sus|mi|mis|tu|tus|nuestr[oa]s?|vuestr[oa]s?)\s+${PARIENTES}\b`,
  ),
  new RegExp(
    String.raw`\b(?:para|a|al|de|del)\s+(?:la|el|los|las)\s+${PARIENTES}\s+de\b`,
  ),
  /* El pariente es quien quiere, puede o tiene la cita: «que su hija no
     puede venir», «su hijo quiere cambiarla», «her daughter needs to
     move» (no si es el motivo: «porque su hija tiene médico») (R5M-02). */
  new RegExp(
    String.raw`(?<!\b(?:porque|ya\s+que|pues|because|since|as)\s+)\b(?:su|sus|mi|mis|tu|tus)\s+${PARIENTES}\s+(?:(?:tambien|ya|todavia|aun|no)\s+)*(?:puede|pueden|podra|podria|quiere|quieren|queria|querria|necesita|necesitan|necesitaria|prefiere|pide|viene|vienen|vendra|va\s+a|iba\s+a|llega|(?:tiene|tienen|tenia|tendra)\s+(?:(?:una|la|su|otra)\s+)?(?:cita|hora|reserva|turno))\b`,
  ),
  new RegExp(
    String.raw`(?<!\b(?:because|since|as|porque)\s+)\b(?:her|his|my|your|their|our)\s+(?:little\s+|older\s+|younger\s+|elder\s+|big\s+)?${RELATIVES}\s+(?:(?:also|still|now|just|really)\s+)*(?:can't|cant|cannot|can\s+not|can|could|couldn't|won't|wont|will|would|needs|need|wants|want|has\s+(?:an?\s+)?(?:appointment|booking)|is\s+(?:coming|booked|due))\b`,
  ),
  /* «la cita de la niña», «para el peque», «del bebé»: un niño sin nombre. */
  /\b(?:para|a|de|por)\s+(?:la|el|los|las)\s+(?:nin[oa]s?|peque|pequen[oa]s?|bebe|nene|nena|cri[oa]s?)\b/,
  /\b(?:del|al)\s+(?:nino|ninos|peque|pequeno|bebe|nene|crio)\b/,
  /\b(?:for|of|to)\s+the\s+(?:kids?|baby|little\s+one|child|children)\b|\bthe\s+(?:kid|baby|child)'s\s+(?:appointment|booking)\b/,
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
 * ¿Sale un pariente que no acompaña («viene con su hija»), no es el
 * motivo («porque su hija…») y no es quien llama («su madre ha llamado»,
 * «ha llamado su madre»)? Si quien llama es el cliente, la cita puede ser
 * de ese pariente: «Begoña ha llamado, su hijo…» (R5M-02).
 */
function parienteQueNoLlamaNiAcompana(texto: string): boolean {
  const t = normalizarMensaje(texto);
  const todos = new RegExp(UN_PARIENTE.source, 'gu');
  for (const m of t.matchAll(todos)) {
    const antes = t.slice(0, m.index);
    const detras = t.slice(m.index + m[0].length);
    if (
      /\b(?:con|with|junto\s+a|junto\s+con|together\s+with|porque|ya\s+que|because|since)\s+$/.test(
        antes,
      )
    ) {
      continue;
    }
    if (LLAMA_DETRAS.test(detras) || LLAMA_DELANTE.test(antes)) continue;
    return true;
  }
  return false;
}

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

/* ── Alguien sin nombre: «me está llamando una señora» (L32) ─── */

/** Una persona sin su nombre, sin tildes: «una señora», «un señor», «una clienta», «alguien». */
const ALGUIEN = String.raw`(?:una\s+(?:senora|senorita|clienta|cliente|chica|mujer|persona|muchacha)|un\s+(?:senor|cliente|chico|hombre|muchacho|caballero)|alguien)`;
const SOMEONE = String.raw`(?:a\s+(?:lady|woman|man|gentleman|guy|girl|client|customer|person)|someone|somebody)`;

/**
 * Hablar de alguien que el chat no conoce sin dar su nombre: quien llama
 * o está al teléfono, una persona cualquiera o un cliente nuevo. «Por si
 * llama alguien» (paraNadieEnConcreto) también cae aquí.
 */
const ALGUIEN_SIN_NOMBRE: RegExp[] = [
  /* «me está llamando una señora», «llama un señor», «ha llamado alguien», «me escribe una clienta» */
  new RegExp(
    String.raw`\b(?:(?:esta|estan|estaba)\s+llamando|llama|llamo|ha\s+llamado|acaba\s+de\s+llamar|(?:esta|estaba)\s+escribiendo|escribe|ha\s+escrito)\s+(?:(?:ahora|ahora\s+mismo|por\s+telefono)\s+)?${ALGUIEN}\b`,
  ),
  /* «una señora me llama», «una clienta al teléfono», «un señor quiere un corte» */
  new RegExp(
    String.raw`\b${ALGUIEN}\s+(?:(?:que\s+)?me\s+)?(?:esta\s+llamando|llama|ha\s+llamado|al\s+telefono|en\s+(?:el\s+)?telefono|en\s+(?:la\s+)?linea|al\s+aparato|quiere|queria|pide|pregunta|necesita)\b`,
  ),
  /* «tengo a una clienta al teléfono», «hay una señora en la línea» */
  new RegExp(
    String.raw`\b(?:tengo|hay|esta)\s+(?:aqui\s+)?(?:a\s+)?${ALGUIEN}\s+(?:al|en\s+el|en\s+la|por\s+el)\s+(?:telefono|linea|aparato|movil)\b`,
  ),
  /* «un cliente nuevo», «una clienta nueva», «un nuevo cliente» */
  /\b(?:un|una)\s+(?:client[ea]\s+nuev[oa]|nuev[oa]\s+client[ea])\b/,
  /* «es para una señora», «para una persona», «para un cliente» */
  new RegExp(String.raw`\bpara\s+${ALGUIEN}\b`),
  /* «la señora que me llama», «el señor que ha llamado», «la clienta del teléfono» */
  /\b(?:la|el|esa|ese|esta|este)\s+(?:senora|senor|clienta|cliente|chica|chico|mujer|hombre|persona|caballero)\s+(?:que\s+(?:me\s+)?(?:llama|ha\s+llamado|esta\s+llamando|esta\s+al\s+telefono|llamo|escribe|ha\s+escrito)|del\s+telefono|de\s+la\s+llamada)\b/,
  /* «a lady is calling», «someone called», «I have a client on the phone», «a new customer», «for a lady» */
  new RegExp(
    String.raw`\b${SOMEONE}\s+(?:is\s+)?(?:calling|on\s+the\s+(?:phone|line)|called|rang|phoned|wants|needs)\b`,
  ),
  new RegExp(
    String.raw`\b(?:have|got)\s+${SOMEONE}\s+on\s+the\s+(?:phone|line)\b`,
  ),
  /\b(?:a|an)\s+new\s+(?:client|customer)\b/,
  new RegExp(String.raw`\bfor\s+${SOMEONE}\b`),
];

/**
 * ¿Habla de alguien que el chat no conoce y no da su nombre («me está
 * llamando una señora», «tengo a una clienta al teléfono», «es para una
 * persona», «un cliente nuevo», «a lady is calling»)? Entonces lo que
 * pide no es del cliente de esta conversación (L32). Si además nombra a un
 * cliente, quien lo mira decide (puede ser ese: «me llama una señora, Ana
 * Molina»).
 */
export function hablaDeAlguienSinNombre(
  texto: string | null | undefined,
): boolean {
  if (!texto) return false;
  const t = normalizarMensaje(texto);
  return ALGUIEN_SIN_NOMBRE.some((p) => p.test(t));
}

/**
 * Señalar al cliente sin nombrarlo, al pedir una reserva o huecos: con el
 * pronombre pegado a la orden («búscale», «resérvale», «ponle», «hazle una
 * reserva», «dale cita», «atenderla», «¿le busco hueco?»), «para ella» o
 * «para él», «book her», «for him». Sin tildes ni mayúsculas.
 */
const SENALA_AL_CLIENTE: RegExp[] = [
  /\b(?:reserva|busca|pon|apunta|cita|agenda|encuentra|consigue|mete|coge|atiende|saca|mira)(?:le|la|lo|les|las|los|sela|selo|selas|selos|mela|melo)\b/,
  /\b(?:reservar|buscar|poner|apuntar|citar|agendar|encontrar|conseguir|meter|coger|atender|sacar|mirar)(?:le|la|lo|les|las|los|sela|selo)\b/,
  /\b(?:dale|darle|dales)\s+(?:una\s+|la\s+|otra\s+)?(?:cita|hora|turno|hueco|reserva)\b/,
  /\b(?:hazle|hacerle|hazles)\s+(?:una\s+|la\s+|otra\s+|un\s+|el\s+)?(?:reserva|cita|hueco|sitio|turno|hora)\b/,
  /\b(?:le|la|lo|les)\s+(?:busco|buscas|pongo|pones|reservo|reservas|apunto|apuntas|cito|meto|hago\s+(?:una\s+)?(?:reserva|cita|hueco)|doy\s+(?:una\s+)?(?:cita|hora|hueco))\b/,
  /\b(?:para|a)\s+ella\b/,
  /\b(?:book|schedule|fit|squeeze|put|get|find)\s+(?:her|him|them)\b/,
  /\b(?:for|to)\s+(?:her|him)\b(?!\s+(?:little|older|younger|elder|big|sister|brother|mother|mum|mom|father|dad|daughter|son|wife|husband|partner|friend|kid|child|baby|boss|colleague|cousin|aunt|uncle|niece|nephew|grand\w*|step\w*|family))/,
];

/**
 * ¿Señala este mensaje a un cliente sin nombrarlo («búscale hueco el
 * viernes», «ponle la de las 5», «para ella», «book her in»)? Entonces es
 * para el de esta conversación (L32).
 */
export function seRefiereAUnCliente(texto: string | null | undefined): boolean {
  if (!texto) return false;
  /* «para él» se ve antes de quitar las tildes: «para el lunes» no es nadie */
  if (/\b(?:para|a)\s+él(?![\p{L}])/u.test(texto.toLowerCase())) return true;
  const t = normalizarMensaje(texto);
  return SENALA_AL_CLIENTE.some((p) => p.test(t));
}

/**
 * Lo que acompaña a un nombre que se da solo («para Ana», «Es para Ana
 * Molina.», «sí, Ana») o que se busca («Busca a Ana», «Busca al cliente
 * Ana», «Find Ana»).
 */
const SOLO_ACOMPANA = new Set(
  'es era para a al la el de del si vale ok okay pues esa ese esta este clienta cliente senora senor la mi busca buscame encuentra for it is its yes the client customer mrs mr ms find search look up'.split(
    ' ',
  ),
);

/**
 * ¿El texto solo da el nombre de ese cliente («Ana Molina (…000)», el
 * botón de su tarjeta; «para Ana»; «Es para Ana Molina») o lo busca
 * («Busca a Ana Molina»: buscarlo es elegirlo)? Es la respuesta a «¿para
 * quién es?» o lo elige: lo que se pide después es para él (L32).
 */
export function soloNombraAlCliente(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
  clienteId: number,
): boolean {
  if (!texto) return false;
  const nombre = clientesConocidos(ctx).get(clienteId);
  if (!nombre) return false;
  /* sin el contacto que lleva el botón: «Ana Molina (…000 · a***@…)» */
  const sinContacto = texto.replace(/\([^)]*\)/g, ' ');
  const { clientes, otraPersona } = personasDelMensaje(ctx, sinContacto);
  if (otraPersona || clientes.length !== 1 || clientes[0] !== clienteId) {
    return false;
  }
  const suyas = new Set(palabrasDe(nombre));
  return palabrasDe(sinContacto).every(
    (p) => suyas.has(p) || SOLO_ACOMPANA.has(p),
  );
}

/* ── Nombres que se parecen ───────────────────────────────── */

/**
 * Una palabra como suena: sin tildes ni mayúsculas, «ll» e «y» como «i»,
 * «z» y «ce/ci» como «s», «v» como «b» y sin «h». «Reyez» y «Reyes»,
 * «Yolanda» e «Iolanda» o «Elena» y «Helena» suenan igual. (La búsqueda
 * aproximada de clientes hace lo mismo en la base de datos.)
 */
export function claveFonetica(palabra: string): string {
  return normalizarClave(palabra)
    .replace(/ll/g, 'i')
    .replace(/y/g, 'i')
    .replace(/z/g, 's')
    .replace(/v/g, 'b')
    .replace(/h/g, '')
    .replace(/c(?=[ei])/g, 's');
}

/** Distancia de edición (con letras cambiadas de sitio), o tope + 1 si pasa de tope. */
function distanciaDeEdicion(a: string, b: string, tope: number): number {
  if (Math.abs(a.length - b.length) > tope) return tope + 1;
  const filas: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    filas.push([i, ...new Array<number>(b.length).fill(0)]);
  }
  for (let j = 0; j <= b.length; j++) filas[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const coste = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(
        filas[i - 1][j] + 1,
        filas[i][j - 1] + 1,
        filas[i - 1][j - 1] + coste,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, filas[i - 2][j - 2] + 1);
      }
      filas[i][j] = d;
    }
  }
  return filas[a.length][b.length];
}

/** «Mario» y «María», «Luis» y «Luisa»: no son la misma persona con una errata. */
function esOtroGenero(a: string, b: string): boolean {
  if (a.length === b.length && a.length > 1) {
    return (
      a.slice(0, -1) === b.slice(0, -1) && /[ao]$/.test(a) && /[ao]$/.test(b)
    );
  }
  const [corta, larga] = a.length < b.length ? [a, b] : [b, a];
  return larga === `${corta}a`;
}

/**
 * ¿Es la misma palabra de un nombre, con una errata como mucho? Sin
 * tildes, como suena y, según lo larga que sea la escrita: hasta 3
 * letras, igual; de 4 a 7, una letra de diferencia; de 8 o más, dos. La
 * primera letra (como suena) no cambia, ni el género («Mario» no es
 * «María»).
 */
export function palabrasParecidas(escrita: string, otra: string): boolean {
  const a = claveFonetica(escrita);
  const b = claveFonetica(otra);
  if (!a || !b) return false;
  if (a === b) return true;
  const largo = normalizarClave(escrita).length;
  const tope = largo <= 3 ? 0 : largo <= 7 ? 1 : 2;
  if (tope === 0 || a[0] !== b[0] || esOtroGenero(a, b)) return false;
  return distanciaDeEdicion(a, b, tope) <= tope;
}

/** Las palabras de un nombre que cuentan (sin «de», «del», «la»…). */
function palabrasDeNombre(nombre: string): string[] {
  return palabrasDe(nombre).filter(
    (p) => p.length >= 2 && !NO_ES_NOMBRE.has(p) && p !== 'de' && p !== 'la',
  );
}

/* ── A quién nombra el mensaje (aunque el chat no lo conozca) ─ */

/** De quién es la cita o la reserva, quién llama o escribe, o de quién es pariente. */
export type PapelDeLaPersona = 'sujeto' | 'llama' | 'ancla';

/** Alguien nombrado en el mensaje: su nombre tal cual y qué papel tiene. */
export interface PersonaNombrada {
  /** las palabras que tienen que cuadrar con su nombre (claves sin tildes) */
  palabras: string[];
  /** detrás, en minúscula y sin que nadie las conozca: pueden ser su apellido o no */
  dudosas: string[];
  /** como se escribió: «Begoña Lasa» */
  texto: string;
  papel: PapelDeLaPersona;
}

/** Lo que da nombre a una cita: «la cita de X», «la reserva de X», «la agenda de X». */
const NOMBRES_DE_CITA = new Set(
  'cita citas reserva reservas turno turnos hueco huecos agenda hora horas visita visitas sesion sesiones'.split(
    ' ',
  ),
);

/**
 * Servicios corrientes: «la manicura de X» habla de la cita de X, y «la
 * de manicura» no es una persona. Los del negocio que ya salieron, aparte.
 */
const SERVICIOS_CORRIENTES = new Set(
  'corte cortes manicura manicuras pedicura pedicuras tinte tintes color mechas peinado peinados depilacion depilaciones masaje masajes tratamiento tratamientos limpieza facial faciales unas una barba pelo cabello alisado keratina permanente maquillaje cejas pestanas lavado secado brushing extensiones recogido laser cera spa pack bono consulta revision sesion haircut cut nails manicure pedicure massage dye beard wax waxing treatment session facial blowdry trim'.split(
    ' ',
  ),
);

/** «don», «señora», «Dña.», «Mr», «Dra»… delante del nombre. */
const TRATAMIENTOS = new Set(
  'don dona dna senor senora sr sra srta sres sras senorita dr dra mr mrs ms miss'.split(
    ' ',
  ),
);

/**
 * Lo que corta un nombre o no puede ser uno: artículos, preposiciones,
 * días, horas, verbos y muletillas corrientes. (Sin tildes.)
 */
const NO_ES_DEL_NOMBRE = new Set([
  ...NO_ES_PERSONA,
  ...'de del a al en con por para y e o u ni que q pero sino como cuando donde porque pq xq x sin sobre tras desde hasta entre hacia segun es era sera fue esta estaba ha han he hay tiene tenia viene vino va iba quiere queria necesita pide pidio dice dijo llama llamo escribe escribio puede podria no si ya tambien tampoco mejor bueno pues vale ok okay porfa porfavor favor gracias ahora sigue siguen queda quedo me te se le les nos os mas menos muy algo nada todo toda aqui alli arriba abajo encima debajo izquierda derecha anterior proxima misma mismo ese esa eso esto este esta asi tal vez pagar cobrar avisar venir ir llegar esperar empezar terminar acabar cortar peinar recordar preguntar decir hablar contestar responder enviar mandar poner quitar volver salir entrar hacer tener querer poder deber pie acuerdo verdad seguro claro genial perfecto oye mira hola buenas'.split(
    ' ',
  ),
  ...'and or but with from at in on to by of if so is was are were has have had will would can could please pls thanks thank ok okay yes no not just also too then now later before after up down want need like call tell ask see look show give put get make let try keep go come called texted rang phoned emailed says said wrote messaged asked wants needs'.split(
    ' ',
  ),
  /* Muletillas, adverbios y palabras de la cita que pueden abrir una
     frase con mayúscula («Venga, muévela», «Solo puede el jueves», «¿Qué
     tiene pendiente?»): nunca un nombre (R5M-01). */
  ...'venga vamos espera esperate perdona perdon disculpa disculpe oiga mire escucha ojo cuidado atencion urgente importante nota recuerda exacto correcto entendido estupendo fenomenal guay bien entonces ademas listo hecho total igual finalmente final okey vaya uf ay eh ah uy ups jaja jajaja mmm solo solamente unicamente casi quizas quiza seguramente probablemente creo parece libre libres disponible disponibles ocupado ocupada ocupados ocupadas completo completa pendiente pendientes reservado reservada confirmado confirmada apuntado apuntada media medio medias medios nombre nombres domicilio navaja tijera maquina cero'.split(
    ' ',
  ),
  ...'buenos buenas buen buena cierto porfi plis asistente bookmy bot recordatorio asunto pregunta duda cancelacion cancelaciones anulacion modificacion confirmacion cambios pedido peticion solicitud mensaje llamada whatsapp email correo telefono movil online distancia videollamada presencial remoto cualquiera cualquier uno cuanto cuanta cuantos cuantas llega llegara llegaba vendra venia tendra toca digo decir mucho mucha muchos muchas poco poca pocos pocas bastante demasiado varios varias dos tres cuatro cinco seis siete ocho nueve diez once doce sola solos solas acompanada acompanado enferma enfermo puntual mal disponibilidad preferencia alergia alergias descuento descuentos oferta ofertas deuda ganas razon prisa lio problema problemas imprevisto imprevistos asuntos recado recados medico medica medicos doctor doctora dentista hospital urgencias trabajo curro clase clases examen examenes reunion colegio cole guarderia viaje vuelo fiebre gripe operacion boda cumpleanos entierro funeral compromiso partido evento fiesta vacaciones'.split(
    ' ',
  ),
  ...'hey hi hello sorry well right alright cool fine great perfect sure yeah yep nope actually anyway btw first note urgent important wait listen hmm oh free busy booked booking bookings appointment appointments cancellation reminder request question update message coming arrive arriving due does did do when where why how whose whom dentist work job school exam meeting flight trip fever flu surgery wedding birthday party holiday holidays vacation problem emergency'.split(
    ' ',
  ),
]);

/** Verbos de pedir algo de una cita (con o sin pronombres): «pásala», «ponle», «cancélalo». */
const VERBO_DE_CITA =
  /^(?:pas|pon|muev|mov|cambi|cancel|anul|reserv|apunt|busc|mir|dej|adelant|atras|retras|reprogram|traslad|confirm|avis|llam|escrib|mand|envi|quit|borr|elimin|agend|prepar)(?:a|e|o|ale|ala|alo|ales|alas|alos|ele|ela|elo|eles|elas|elos|ame|amela|amelo|asela|aselo|aselas|aselos|le|la|lo|les|las|los|selo|sela)?$|^(?:haz|hazle|hazla|hazlo|dale|dales|daselo|dasela|dile|diles|dimelo|dimela|move|book|cancel|reschedule|shift|find|check)$/;

/** Un infinitivo con pronombre («moverla», «pasarle»): nunca un nombre en minúscula. */
const VERBO_CON_PRONOMBRE =
  /^\w{2,}(?:ar|er|ir)(?:se|lo|la|le|los|las|les|me|te|nos|selo|sela|melo|mela)$/;

/** Un infinitivo suelto («para cortarse», «para mover»): tras «para», nunca un nombre en minúscula. */
const INFINITIVO = /^\w{2,}(?:ar|er|ir)$/;

/** Lo que dice quien llama o escribe: «ha llamado», «me acaba de escribir», «called». */
const LLAMA_DETRAS =
  /^\s*(?:me\s+)?(?:ha|han|acaba\s+de|acaban\s+de)\s+(?:llamar|llamado|escribir|escrito|mandar|mandado|enviar|enviado|pedir|pedido|decir|dicho|avisar|avisado)\b|^\s*(?:me\s+)?(?:llamo|llama|escribio|escribe|dice|dijo|pide|pidio|avisa|aviso|manda|mando)\b|^\s*(?:called|texted|rang|phoned|emailed|says|said|wrote|messaged|asked)\b/;

/** «ha llamado X», «de parte de X», «on behalf of X»: X llama o escribe. */
const LLAMA_DELANTE =
  /(?:\b(?:ha|han|acaba\s+de|acaban\s+de)\s+(?:llamar|llamado|escribir|escrito)|\b(?:llamo|escribio)|\bde\s+parte\s+de|\ben\s+nombre\s+de|\bon\s+behalf\s+of|\b(?:called|texted)\s+by)\s+$/;

/**
 * «X quiere…», «X no puede…», «X viene el jueves», «X tiene cita», «X
 * can't make it»: X pide algo o es de quien es la cita (o, con un
 * pariente, quien llama por otro) (R5M-01).
 */
const SUJETO_DETRAS =
  /^\s*(?:(?:tambien|tampoco|ya|todavia|aun|ahora|hoy|manana|nunca|no|solo|al\s+final|finalmente)\s+)*(?:quiere|queria|querria|necesita|necesitaria|pide|pidio|busca|prefiere|preferiria|puede|podra|podria|viene|vendra|venia|vino|llega|llegara|llegaba|tiene|tenia|tendra|va\s+a|iba\s+a|cancela|anula|cambia|mueve|se\s+retrasa|se\s+ha\s+retrasado|esta|estara|sigue|ha\s+cancelado|ha\s+anulado)\b|^\s*(?:(?:also|still|now|just|really|probably|definitely|never|not)\s+)*(?:can't|cant|cannot|can\s+not|couldn't|won't|wont|will\s+not|isn't|is\s+not|is\s+coming|is\s+running|is\s+late|is\s+sick|is\s+ill|is\s+booked|is\s+free|is\s+available|has|had|needs|needed|wants|wanted|would\s+like|prefers|asks|asked\s+for|will\s+come|will\s+be|can\s+come|can\s+make|could\s+come|cancell?ed|is\s+cancell?ing|is\s+moving)\b/;

/** «X: muévele la cita…», «X, pásala al jueves»: una orden sobre la cita de X. */
const ORDEN_DETRAS =
  /^\s*[:,\u2013-]\s*(?:(?:porfa|porfi|por\s+favor|please|pls)\s*,?\s*)?(\p{L}+)/u;

/** Un verbo de la cita con «le»: «muévele», «resérvale», «pásasela», «ponle». */
const VERBO_CON_LE =
  /^(?:pas|pon|muev|cambi|cancel|anul|reserv|apunt|busc|mir|dej|adelant|atras|retras|reprogram|traslad|confirm|quit|borr|elimin|agend|cit|prepar)\p{L}*(?:le|les|sela|selo|selas|selos)$|^(?:ponle|ponles|dale|dales|hazle|hazles)$/u;

/** Un pariente: «la hermana de X», «su hija», «X's daughter». */
const PARIENTE_SUELTO = new RegExp(String.raw`^(?:${PARIENTES}|${RELATIVES})$`);

/** Las palabras del mensaje con su posición y lo que hay entre ellas. */
interface PalabraDelMensaje {
  cruda: string;
  clave: string;
  desde: number;
  hasta: number;
  /** «Begoña's» */
  posesivo: boolean;
}

function palabrasDelMensaje(texto: string): PalabraDelMensaje[] {
  return [...texto.matchAll(/[\p{L}\p{N}'’]+/gu)].map((m) => ({
    cruda: m[0],
    clave: normalizarClave(m[0])
      .replace(/['’]s$/, '')
      .replace(/^['’]+|['’]+$/g, ''),
    desde: m.index,
    hasta: m.index + m[0].length,
    posesivo: /['’]s$/i.test(m[0]),
  }));
}

/** Opciones de personasNombradas: lo que el chat conoce y lo que no es una persona. */
export interface OpcionesDePersonas {
  /** nombres que conoce (clientes y profesionales): su apellido en minúscula cuenta */
  conocidos?: string[];
  /** palabras que no son de una persona (las sedes, los servicios del negocio) */
  noSonPersonas?: string[];
}

/**
 * Las personas que nombra el mensaje y qué papel tienen, aunque el chat
 * aún no las conozca: «la cita de X», «la de X», «lo de X», «la manicura
 * de X», «para X», «a X ponle…», «mueve a X», «X quiere…», «X's
 * appointment», «move X to…» (de quién es la cita o la reserva); «X ha
 * llamado», «ha llamado X», «de parte de X», «X called» (quien llama o
 * escribe); «la hermana de X», «X's daughter» (de quién es pariente). El
 * nombre: la palabra de detrás y hasta dos más pegadas (sus apellidos),
 * que cuentan si van en mayúscula o el chat las conoce; en minúscula y
 * desconocidas, quedan como dudosas. Nunca un día, una hora, un servicio,
 * una sede, un pronombre o un verbo.
 */
export function personasNombradas(
  texto: string | null | undefined,
  opciones: OpcionesDePersonas = {},
): PersonaNombrada[] {
  if (!texto) return [];
  const lista = palabrasDelMensaje(texto);
  const conMayusculas = /\p{Ll}/u.test(texto) && /\p{Lu}/u.test(texto);
  const conocidas = new Set(
    (opciones.conocidos ?? []).flatMap((n) => palabrasDeNombre(n)),
  );
  const noSon = new Set(
    (opciones.noSonPersonas ?? []).flatMap((n) => palabrasDe(n)),
  );
  const tercero =
    hablaDeUnTercero(texto) || UN_PARIENTE.test(normalizarMensaje(texto));
  const entre = (i: number): string =>
    i <= 0 || i >= lista.length
      ? ''
      : texto.slice(lista[i - 1].hasta, lista[i].desde);
  const pegada = (i: number): boolean =>
    i > 0 && i < lista.length && /^\s+$/.test(entre(i));
  const iniciaFrase = (i: number): boolean =>
    i === 0 || /[.!?¿¡:;,\n]/.test(entre(i));
  const clave = (i: number): string => lista[i]?.clave ?? '';
  const noEsPersona = (p: string) =>
    SERVICIOS_CORRIENTES.has(p) || noSon.has(p);
  const enMayuscula = (i: number) =>
    conMayusculas && /^\p{Lu}/u.test(lista[i]?.cruda ?? '');
  /** ¿Puede ir en un nombre? tras «para», tampoco un infinitivo en minúscula */
  const vale = (i: number, primera: boolean, trasPara = false): boolean => {
    const w = lista[i];
    if (!w) return false;
    const p = w.clave;
    if (p.length < 2 || /\d/.test(p)) return false;
    /* «can't», «won't», «I'll»: nunca un nombre */
    if (/'(?:t|ll|m|re|ve|d)$/.test(p)) return false;
    if (NO_ES_DEL_NOMBRE.has(p) || TRATAMIENTOS.has(p) || noEsPersona(p)) {
      return false;
    }
    if (PARIENTE_SUELTO.test(p) || NOMBRES_DE_CITA.has(p)) return false;
    if (conocidas.has(p)) return true;
    if (VERBO_DE_CITA.test(p)) return false;
    if (!enMayuscula(i) && VERBO_CON_PRONOMBRE.test(p)) return false;
    if (trasPara && !enMayuscula(i) && INFINITIVO.test(p)) return false;
    return primera ? p.length >= 3 || enMayuscula(i) : true;
  };
  /** El nombre que empieza en i: hasta tres palabras pegadas. */
  const nombreDesde = (
    i: number,
    papel: PapelDeLaPersona,
    trasPara = false,
  ): { persona: PersonaNombrada; fin: number } | null => {
    let j = i;
    /* «para el señor Martínez», «la cita de doña Rosa» */
    if (['el', 'la'].includes(clave(j)) && TRATAMIENTOS.has(clave(j + 1))) j++;
    while (TRATAMIENTOS.has(clave(j)) && pegada(j + 1)) j++;
    if (!vale(j, true, trasPara)) return null;
    const palabras = [lista[j].clave];
    const dudosas: string[] = [];
    let fin = j;
    for (let k = j + 1; k < lista.length && k <= j + 2; k++) {
      if (!pegada(k) || lista[k - 1].posesivo || !vale(k, false, trasPara)) {
        break;
      }
      const segura = enMayuscula(k) || conocidas.has(lista[k].clave);
      if (segura && dudosas.length === 0) palabras.push(lista[k].clave);
      else dudosas.push(lista[k].clave);
      fin = k;
    }
    return {
      persona: {
        palabras,
        dudosas,
        texto: texto
          .slice(lista[j].desde, lista[fin].hasta)
          .replace(/['’]s$/i, ''),
        papel,
      },
      fin,
    };
  };

  const halladas: PersonaNombrada[] = [];
  const apuntar = (i: number, papel: PapelDeLaPersona, trasPara = false) => {
    const n = nombreDesde(i, papel, trasPara);
    if (n) halladas.push(n.persona);
  };
  const ARTICULOS = ['la', 'lo', 'el', 'las', 'los'];
  const DETERMINANTES = [
    ...ARTICULOS,
    'su',
    'una',
    'un',
    'esa',
    'ese',
    'esta',
    'este',
  ];
  const POSESIVOS = [
    'su',
    'sus',
    'mi',
    'mis',
    'tu',
    'tus',
    'her',
    'his',
    'my',
    'your',
    'their',
  ];
  const ENLACES = [
    'y',
    'e',
    'pero',
    'tambien',
    'luego',
    'que',
    'and',
    'but',
    'also',
  ];
  /**
   * Para los marcos sueltos («a X», «viene X», «tiene X»): con mayúsculas
   * en el mensaje, el nombre va en mayúscula o el chat lo conoce («porque
   * su hija tiene médico» no nombra a nadie).
   */
  const nombreFirme = (i: number): boolean =>
    !conMayusculas || enMayuscula(i) || conocidas.has(clave(i));
  /**
   * Lo que sigue a la segunda de una lista es su cita («y luego a Ana la de
   * las 10:00», «… a las 10», «… el jueves», o nada), no un recado («y
   * luego a Ana la llamas»).
   */
  const sigueLaCita = (j: number): boolean =>
    j >= lista.length ||
    iniciaFrase(j) ||
    SIGUE_LA_CITA.test(clave(j)) ||
    (clave(j) === 'la' && clave(j + 1) === 'de');
  /** ¿Hay un verbo de la cita con «le» antes de i en la misma frase? («resérvale mañana a X») */
  const conVerboConLe = (i: number): boolean => {
    for (let k = i - 1; k >= 0 && k >= i - 6; k--) {
      if (VERBO_CON_LE.test(clave(k))) return true;
      if (iniciaFrase(k)) break;
    }
    return false;
  };
  const DE_LA_CITA_EN_INGLES =
    /^(?:appointment|appointments|booking|bookings|slot|slots|visit|session|haircut|manicure|pedicure|cut|color|colour)$/;
  for (let i = 0; i < lista.length; i++) {
    const a1 = clave(i - 1);
    const a2 = clave(i - 2);
    const a3 = clave(i - 3);
    const p = clave(i);
    /* «la cita de X», «la agenda del señor X» */
    if ((a1 === 'de' || a1 === 'del') && NOMBRES_DE_CITA.has(a2)) {
      apuntar(i, 'sujeto');
      continue;
    }
    /* «la de X», «lo de X», «el de X» */
    if (a1 === 'de' && ARTICULOS.includes(a2)) {
      apuntar(i, 'sujeto');
      continue;
    }
    /* «la manicura de X», «el corte de X» */
    if (a1 === 'de' && noEsPersona(a2) && DETERMINANTES.includes(a3)) {
      apuntar(i, 'sujeto');
      continue;
    }
    /* «la hermana de X», «hija de X»: X es de quien es pariente. Si ese
       pariente es quien llama («Ha llamado la madre de Ana», «La madre de
       Ana dice…»), la cita es de X. */
    if ((a1 === 'de' || a1 === 'del') && PARIENTE_SUELTO.test(a2)) {
      const n = nombreDesde(i, 'ancla');
      if (n) {
        const desde = DETERMINANTES.includes(a3) ? i - 3 : i - 2;
        const antes = `${normalizarMensaje(texto.slice(0, lista[desde].desde))} `;
        const detras = normalizarMensaje(texto.slice(lista[n.fin].hasta));
        if (LLAMA_DELANTE.test(antes) || LLAMA_DETRAS.test(detras)) {
          n.persona.papel = 'sujeto';
        }
        halladas.push(n.persona);
      }
      continue;
    }
    /* «su madre X», «mi hermana X»: X es el pariente (quien llama); en
       «la cita de su hija X», «para su hija X», X es de quien es la cita,
       y también en «su hija X no puede venir» (con un verbo de quien
       tiene la cita, no de quien llama). */
    if (PARIENTE_SUELTO.test(a1) && POSESIVOS.includes(a2) && pegada(i)) {
      const n = nombreDesde(i, 'llama');
      if (n) {
        const detras = normalizarMensaje(texto.slice(lista[n.fin].hasta));
        if (
          /^(?:de|del|para|por|a|al|for|of)$/.test(a3) ||
          (SUJETO_DETRAS.test(detras) && !LLAMA_DETRAS.test(detras))
        ) {
          n.persona.papel = 'sujeto';
        }
        halladas.push(n.persona);
      }
      continue;
    }
    /* «para su hija, Lola», «la cita de su madre, Clara»: como sin la
       coma, si el nombre va firme (L13) */
    if (
      PARIENTE_SUELTO.test(a1) &&
      POSESIVOS.includes(a2) &&
      /^(?:de|del|para|por|a|al|for|of)$/.test(a3) &&
      /^\s*,\s*$/.test(entre(i)) &&
      nombreFirme(i)
    ) {
      apuntar(i, 'sujeto');
      continue;
    }
    /* «se llama Lola», «her name is Lola», «she's called Lola» (L13) */
    if (
      (a1 === 'llama' && a2 === 'se') ||
      (a1 === 'is' && a2 === 'name') ||
      (a1 === 'called' && /^(?:she's|he's|is|was)$/.test(a2))
    ) {
      apuntar(i, 'sujeto');
      continue;
    }
    /* El alta: «dala de alta: Lola Nunez», «dale de alta a Lola», «el alta
       de Lola», «alta: Lola Nunez», «add Lola as a client» (L13) */
    const DAR =
      /^(?:da|dar|dala|dale|dalo|dalos|dalas|darla|darle|darlo|dame|dad|demos)$/;
    if (
      (a1 === 'alta' && a2 === 'de' && DAR.test(a3)) ||
      (a1 === 'a' && a2 === 'alta' && a3 === 'de') ||
      ((a1 === 'de' || a1 === 'a' || a1 === 'para') && a2 === 'alta') ||
      (a1 === 'alta' && /^\s*:\s*$/.test(entre(i))) ||
      (/^(?:add|register|sign)$/.test(a1) && nombreFirme(i))
    ) {
      apuntar(i, 'sujeto');
      continue;
    }
    /* «para X», «for X» */
    if (a1 === 'para' || a1 === 'for') {
      apuntar(i, 'sujeto', true);
      continue;
    }
    /* «mueve a X», «pásale a X», «resérvale a X» */
    if (a1 === 'a' && VERBO_DE_CITA.test(a2)) {
      apuntar(i, 'sujeto');
      continue;
    }
    /* «muévele la cita a X», «un corte a X», «¿le toca a X?»,
       «resérvale mañana a X» (R5M-01), «y después otra a X» */
    if (
      a1 === 'a' &&
      nombreFirme(i) &&
      (NOMBRES_DE_CITA.has(a2) ||
        noEsPersona(a2) ||
        a2 === 'toca' ||
        a2 === 'otra' ||
        a2 === 'otro' ||
        conVerboConLe(i - 1))
    ) {
      apuntar(i, 'sujeto');
      continue;
    }
    /* «a nombre de X» */
    if (a1 === 'de' && a2 === 'nombre' && a3 === 'a') {
      apuntar(i, 'sujeto');
      continue;
    }
    /* «¿cuándo viene X?», «¿qué citas tiene X?», «mañana viene X» */
    if (
      /^(?:viene|vendra|venia|llega|llegara|llegaba|tiene|tenia|tendra)$/.test(
        a1,
      ) &&
      nombreFirme(i)
    ) {
      apuntar(i, 'sujeto');
      continue;
    }
    /* «ha llamado X», «de parte de X» */
    if (
      LLAMA_DELANTE.test(
        `${normalizarMensaje(texto.slice(0, lista[i].desde))} `,
      )
    ) {
      apuntar(i, 'llama');
      continue;
    }
    /* «y a X ponle…», «a X resérvale…» (al empezar la frase); tras otro
       cliente, «resérvale a Marta la de las 10:30 y luego a Ana la de las
       10:00»: la segunda de la lista, también sin verbo detrás */
    const enlazada =
      ENLACES.includes(a1) || a1 === 'despues' || a1 === 'ademas';
    if (p === 'a' && (iniciaFrase(i) || enlazada)) {
      const n = nombreDesde(i + 1, 'sujeto');
      if (
        n &&
        (VERBO_DE_CITA.test(clave(n.fin + 1)) ||
          (enlazada &&
            nombreFirme(i + 1) &&
            sigueLaCita(n.fin + 1) &&
            halladas.some((h) => h.papel === 'sujeto')))
      ) {
        halladas.push(n.persona);
      }
      continue;
    }
    /* Donde empieza un nombre: «X's appointment», «move X to…», «X ha
       llamado» o «X quiere…» al empezar la frase */
    if (pegada(i) && vale(i - 1, false)) continue;
    const n = nombreDesde(i, 'sujeto');
    if (!n) continue;
    const sig = clave(n.fin + 1);
    if (lista[n.fin].posesivo) {
      if (PARIENTE_SUELTO.test(sig)) n.persona.papel = 'ancla';
      else if (
        !NOMBRES_DE_CITA.has(sig) &&
        !noEsPersona(sig) &&
        !DE_LA_CITA_EN_INGLES.test(sig)
      ) {
        continue;
      }
      halladas.push(n.persona);
      continue;
    }
    if (/^(?:move|reschedule|book|cancel|shift)$/.test(a1)) {
      if (/^(?:to|for|on|until|at|in|from)$/.test(sig))
        halladas.push(n.persona);
      continue;
    }
    /* La segunda de una lista: «book Marta at 10:30 and Ana at 11»,
       «la de Marta y Ana a las 10», como la primera */
    if (
      (a1 === 'and' || a1 === 'y' || a1 === 'e') &&
      nombreFirme(i) &&
      halladas.some((h) => h.papel === 'sujeto') &&
      /^(?:to|for|on|at|in|a|al|para)$/.test(sig)
    ) {
      halladas.push(n.persona);
      continue;
    }
    /* «When is X coming?», «Does X have…?», «What appointments does X have?» */
    if (
      /^(?:is|does|did|will|has|was|can|could)$/.test(a1) &&
      /^(?:coming|come|arrive|arriving|due|have|booked|got|scheduled|make)$/.test(
        sig,
      )
    ) {
      halladas.push(n.persona);
      continue;
    }
    const empieza = iniciaFrase(i) || ENLACES.includes(a1);
    if (!empieza) continue;
    const detras = normalizarMensaje(texto.slice(lista[n.fin].hasta));
    const orden = ORDEN_DETRAS.exec(detras);
    if (LLAMA_DETRAS.test(detras)) {
      n.persona.papel = 'llama';
      halladas.push(n.persona);
    } else if (
      SUJETO_DETRAS.test(detras) ||
      (orden && (VERBO_DE_CITA.test(orden[1]) || VERBO_CON_LE.test(orden[1])))
    ) {
      n.persona.papel = tercero ? 'llama' : 'sujeto';
      halladas.push(n.persona);
    }
  }
  /* Una vez cada una (con el papel más claro). */
  const orden: Record<PapelDeLaPersona, number> = {
    sujeto: 0,
    ancla: 1,
    llama: 2,
  };
  const unicas = new Map<string, PersonaNombrada>();
  for (const h of halladas) {
    const k = h.palabras.join(' ');
    const ya = unicas.get(k);
    if (!ya || orden[h.papel] < orden[ya.papel]) unicas.set(k, h);
  }
  return [...unicas.values()];
}

/** Por qué el cliente de una herramienta no es la persona de la que habla el mensaje. */
export type ClienteQueNoCuadra =
  /** nombra a otra persona (o a varias) y el cliente no es ninguna */
  | {
      tipo: 'otra';
      quien: PersonaNombrada[];
      /** el cliente conocido que sí es esa persona, si el chat lo conoce */
      conocido: { id: number; nombre: string } | null;
    }
  /** el nombre es de más de un cliente que conoce el chat */
  | {
      tipo: 'tocayos';
      quien: PersonaNombrada;
      clientes: Array<{ id: number; nombre: string }>;
    }
  /** habla de un tercero («su hija») y el cliente es quien llama o el del chat */
  | { tipo: 'tercero'; quien: PersonaNombrada | null }
  /** llama o escribe otra persona y el cliente es el del chat, que no nombra */
  | { tipo: 'llama'; quien: PersonaNombrada };

/** Lo que puede seguir a la segunda persona de una lista de citas («a Ana la de las 10», «a Ana a las 10», «a Ana el jueves»). */
const SIGUE_LA_CITA =
  /^(?:el|los|las|a|al|para|otra|otro|un|una|manana|hoy|pasado|lunes|martes|miercoles|jueves|viernes|sabado|domingo|tambien|igual|\d+)$/;

/**
 * Nombres distintos que se escriben casi igual: con una letra de
 * diferencia no son una errata («Marta» no es «María», ni «Alba» «Alma»)
 * (R5M-08). Solo para saber de quién habla el mensaje.
 */
const NOMBRES_DISTINTOS = new Set(
  [
    ['marta', 'maria'],
    ['marta', 'mara'],
    ['maria', 'mara'],
    ['alba', 'alma'],
    ['sara', 'sarai'],
    ['noa', 'noah'],
    ['nora', 'noa'],
    ['laura', 'lara'],
    ['paula', 'paola'],
    ['sofia', 'sonia'],
    ['elisa', 'elsa'],
    ['marina', 'mariana'],
    ['cristina', 'cristian'],
    ['andrea', 'andres'],
    ['mario', 'marco'],
    ['diana', 'dina'],
    ['diana', 'dana'],
    ['luna', 'lina'],
    ['rosa', 'rosi'],
  ].flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]),
);

/**
 * Nombres enteros que empiezan como otro: «Rosa» no es «Rosario», ni
 * «Víctor» «Victoria»; no valen como acortado.
 */
const NOMBRES_ENTEROS = new Set(
  'rosa julia lucia adela elisa alba mario jose angel victor carmen clara marta paula sara emilia luz mar eva ana'.split(
    ' ',
  ),
);

/**
 * Apodos corrientes y el nombre (o los nombres) de los que salen: «Paco»
 * es Francisco, «Majo» María José, «Liz» Elizabeth (R5M-07). Sin tildes.
 */
const DIMINUTIVOS: Readonly<Record<string, readonly string[]>> = {
  paco: ['francisco'],
  curro: ['francisco'],
  pancho: ['francisco'],
  quico: ['francisco'],
  paca: ['francisca'],
  paqui: ['francisca'],
  pepe: ['jose'],
  pepito: ['jose'],
  pepa: ['josefa'],
  pepi: ['josefa'],
  fina: ['josefina'],
  nacho: ['ignacio'],
  lola: ['dolores'],
  loli: ['dolores'],
  loles: ['dolores'],
  charo: ['rosario'],
  chari: ['rosario'],
  concha: ['concepcion'],
  conchi: ['concepcion'],
  conchita: ['concepcion'],
  merche: ['mercedes'],
  meche: ['mercedes'],
  maite: ['maria teresa', 'teresa'],
  mayte: ['maria teresa', 'teresa'],
  majo: ['maria jose'],
  mari: ['maria'],
  marisa: ['maria luisa'],
  maribel: ['maria isabel', 'isabel'],
  marisol: ['maria soledad', 'maria sol', 'soledad'],
  maripaz: ['maria paz'],
  maricarmen: ['maria carmen', 'carmen'],
  mamen: ['maria carmen', 'carmen'],
  marichu: ['maria jesus'],
  chus: ['jesus', 'maria jesus'],
  chema: ['jose maria'],
  josema: ['jose maria'],
  quique: ['enrique'],
  kike: ['enrique'],
  juanjo: ['juan jose'],
  juanma: ['juan manuel'],
  juanra: ['juan ramon'],
  juanlu: ['juan luis'],
  juanan: ['juan antonio'],
  toni: ['antonio', 'antonia'],
  tony: ['antonio', 'anthony'],
  manolo: ['manuel'],
  manu: ['manuel', 'manuela'],
  lupe: ['guadalupe'],
  pili: ['pilar'],
  alex: ['alejandro', 'alejandra', 'alexandra', 'alexander', 'alexis'],
  alejo: ['alejandro'],
  edu: ['eduardo'],
  isa: ['isabel'],
  bea: ['beatriz'],
  susi: ['susana'],
  nando: ['fernando'],
  fer: ['fernando', 'fernanda'],
  chelo: ['consuelo'],
  puri: ['purificacion'],
  goyo: ['gregorio'],
  quino: ['joaquin'],
  chimo: ['joaquin'],
  nati: ['natalia', 'natividad'],
  cata: ['catalina'],
  gabi: ['gabriel', 'gabriela'],
  luci: ['lucia'],
  sofi: ['sofia'],
  liz: ['elizabeth', 'elisabeth'],
  lizzie: ['elizabeth'],
  beth: ['elizabeth', 'bethany'],
  betty: ['elizabeth'],
  bob: ['robert'],
  bobby: ['robert'],
  rob: ['robert'],
  robbie: ['robert'],
  bill: ['william'],
  billy: ['william'],
  jim: ['james'],
  jimmy: ['james'],
  mike: ['michael'],
  tom: ['thomas', 'tomas'],
  tommy: ['thomas'],
  dave: ['david'],
  chris: ['christopher', 'christine', 'christina', 'cristina', 'cristian'],
  kate: ['katherine', 'catherine', 'kathryn'],
  katie: ['katherine', 'catherine'],
  sue: ['susan', 'susana'],
  jenny: ['jennifer'],
  maggie: ['margaret'],
  peggy: ['margaret'],
  rick: ['richard', 'ricardo'],
  ricky: ['richard', 'ricardo'],
  andy: ['andrew', 'andres'],
  nick: ['nicholas', 'nicolas'],
  sam: ['samuel', 'samantha'],
  ben: ['benjamin'],
  danny: ['daniel'],
  joe: ['joseph', 'jose'],
  matt: ['matthew'],
  pat: ['patrick', 'patricia'],
  eddie: ['edward', 'eduardo'],
  abby: ['abigail'],
  becky: ['rebecca', 'rebeca'],
  vicky: ['victoria'],
  johnny: ['john'],
  steve: ['steven', 'stephen'],
};

/** «Bego» de «Begoña», «Javi» de «Javier», «Guille» de «Guillermo» (4 letras o más). */
function esAcortado(corto: string, largo: string): boolean {
  return (
    corto.length >= 4 &&
    largo.length >= corto.length + 2 &&
    largo.startsWith(corto) &&
    !NOMBRES_ENTEROS.has(corto) &&
    !esOtroGenero(corto, largo)
  );
}

/**
 * ¿Es esta palabra del mensaje la de un nombre? Igual, con una errata
 * (salvo nombres distintos que se parecen), acortada («Bego») o su apodo
 * («Paco» por Francisco, «Majo» por María José, y al revés).
 */
function palabraQueSale(w: string, suyas: string[]): boolean {
  const a = normalizarClave(w);
  if (!a) return false;
  const misma = (b: string) =>
    a === b ||
    (!NOMBRES_DISTINTOS.has(`${a}|${b}`) &&
      (palabrasParecidas(a, b) || esAcortado(a, b) || esAcortado(b, a)));
  if (suyas.some(misma)) return true;
  const enteros = DIMINUTIVOS[a];
  if (enteros?.some((e) => e.split(' ').every((x) => suyas.includes(x)))) {
    return true;
  }
  /* El cliente está apuntado con el apodo («Paco Pérez») y el mensaje dice el nombre. */
  return suyas.some((s) =>
    (DIMINUTIVOS[s] ?? []).some((e) => e.split(' ').includes(a)),
  );
}

/** Las palabras de un nombre que cuentan, sin tildes (para recordar qué se buscó). */
export function palabrasDeUnNombre(nombre: string): string[] {
  return palabrasDeNombre(nombre);
}

/**
 * Cuántas palabras de la persona salen en su nombre (null si alguna segura
 * no sale). alias: palabras que una búsqueda de este turno ya dio por suyas.
 */
function puntosDeNombre(
  p: PersonaNombrada,
  nombre: string,
  alias?: ReadonlySet<string>,
): number | null {
  const suyas = palabrasDeNombre(nombre);
  const sale = (w: string) => !!alias?.has(w) || palabraQueSale(w, suyas);
  if (!p.palabras.every(sale)) return null;
  return p.palabras.length + p.dudosas.filter(sale).length;
}

/** ¿Es un profesional (todas sus palabras salen en el nombre de uno)? */
function esDeUnProfesional(
  p: PersonaNombrada,
  profesionales: string[],
): boolean {
  return profesionales.some((n) => puntosDeNombre(p, n) != null);
}

/**
 * ¿Es este cliente la persona de la que habla el mensaje? Null si sí (o
 * si no se sabe). Si nombra a alguien (de quién es la cita o la reserva)
 * y el cliente no es ninguno de ellos: «otra» (con el cliente conocido
 * que sí lo es, si lo hay). Si el nombre es de dos clientes que conoce el
 * chat y ninguno es más reciente: «tocayos». Si habla de un tercero («su
 * hija», «para otra persona») y el cliente es quien llama, su pariente o
 * el de esta conversación: «tercero». Si solo dice quién llama («Carlos
 * me acaba de escribir») y el cliente es el de esta conversación, que no
 * nombra: «llama». Los profesionales no cuentan como personas («la de
 * Lucía»), ni los servicios ni las sedes.
 */
export function clienteQueNoCuadra(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
  cliente: { id: number; nombre: string },
  opciones: {
    profesionales?: string[];
    noSonPersonas?: string[];
    /** lo que buscó buscar_cliente en este turno y a quién dio (sus palabras cuentan) */
    alias?: ReadonlyArray<{ palabras: string[]; ids: number[] }>;
  } = {},
): ClienteQueNoCuadra | null {
  if (!texto) return null;
  const conocidos = clientesConocidos(ctx);
  const aliasDe = (id: number): Set<string> =>
    new Set(
      (opciones.alias ?? [])
        .filter((a) => a.ids.includes(id))
        .flatMap((a) => a.palabras),
    );
  const delCliente = aliasDe(cliente.id);
  const puntosDelCliente = (p: PersonaNombrada) =>
    puntosDeNombre(p, cliente.nombre, delCliente);
  const profesionales = [
    ...ctx.profesionales.map((x) => x.nombre),
    ...(opciones.profesionales ?? []),
  ];
  const personas = personasNombradas(texto, {
    conocidos: [...conocidos.values(), cliente.nombre, ...profesionales],
    noSonPersonas: [
      ...ctx.servicios.map((x) => x.nombre),
      ...(opciones.noSonPersonas ?? []),
    ],
  }).filter(
    (p) => puntosDelCliente(p) != null || !esDeUnProfesional(p, profesionales),
  );
  const sujetos = personas.filter((p) => p.papel === 'sujeto');
  const llaman = personas.filter((p) => p.papel === 'llama');
  const anclas = personas.filter((p) => p.papel === 'ancla');
  /* «para su hermana», «la de su hija», «la hermana de Ana». Un pariente
     que llama o acompaña («su madre me ha llamado», «viene con su hija»)
     no es un tercero: la cita sigue siendo del cliente. */
  const llamaElCliente = llaman.some((p) => puntosDelCliente(p) != null);
  /* «me está llamando una señora» sin nombrar a nadie: otra persona (L32) */
  const tercero =
    hablaDeUnTercero(texto) ||
    anclas.length > 0 ||
    (llamaElCliente && parienteQueNoLlamaNiAcompana(texto)) ||
    (personas.length === 0 && hablaDeAlguienSinNombre(texto));
  const turnoDe = (id: number): number =>
    Math.max(
      -1,
      ...ctx.clientes
        .filter((c) => c.id === id && typeof c.turno === 'number')
        .map((c) => c.turno as number),
    );
  if (sujetos.length) {
    const suyo = sujetos
      .map((p) => ({ p, puntos: puntosDelCliente(p) }))
      .filter((x) => x.puntos != null)
      .sort((a, b) => (b.puntos ?? 0) - (a.puntos ?? 0))[0];
    const otrosQueCuadran = (p: PersonaNombrada) =>
      [...conocidos]
        .filter(([id]) => id !== cliente.id)
        .map(([id, nombre]) => ({
          id,
          nombre,
          puntos: puntosDeNombre(p, nombre, aliasDe(id)),
        }))
        .filter((x) => x.puntos != null);
    if (suyo) {
      const otros = otrosQueCuadran(suyo.p);
      const mejor = otros.filter((o) => (o.puntos ?? 0) > (suyo.puntos ?? 0));
      if (mejor.length === 1) {
        return {
          tipo: 'otra',
          quien: [suyo.p],
          conocido: { id: mejor[0].id, nombre: mejor[0].nombre },
        };
      }
      const iguales = otros.filter((o) => o.puntos === suyo.puntos);
      const masReciente = iguales.every(
        (o) => turnoDe(cliente.id) > turnoDe(o.id),
      );
      if (iguales.length && !masReciente) {
        return {
          tipo: 'tocayos',
          quien: suyo.p,
          clientes: [
            { id: cliente.id, nombre: cliente.nombre },
            ...iguales.map((o) => ({ id: o.id, nombre: o.nombre })),
          ],
        };
      }
      return null;
    }
    const delPrimero = otrosQueCuadran(sujetos[0]).sort(
      (a, b) => (b.puntos ?? 0) - (a.puntos ?? 0),
    );
    const unico =
      delPrimero.length === 1 ||
      (delPrimero.length > 1 &&
        (delPrimero[0].puntos ?? 0) > (delPrimero[1].puntos ?? 0));
    return {
      tipo: 'otra',
      quien: sujetos,
      conocido: unico
        ? { id: delPrimero[0].id, nombre: delPrimero[0].nombre }
        : null,
    };
  }
  if (tercero) {
    const deQuien = [...llaman, ...anclas].find(
      (p) => puntosDelCliente(p) != null,
    );
    if (deQuien) return { tipo: 'tercero', quien: deQuien };
    /* Con el cliente en foco, el mensaje habla de otra persona («Ha
       llamado Begoña por su hijo» con la cita de Ana, la de la
       conversación): que pregunte de quién es (R5M-02). Con la cita de
       otro cliente («Luis ha llamado: mueve la cita de su hija» con la de
       Ana), puede ser la del tercero, que no es la de quien llama (R4M-04). */
    if (ctx.clienteFoco === cliente.id) {
      return { tipo: 'tercero', quien: anclas[0] ?? llaman[0] ?? null };
    }
    return null;
  }
  /* Llama o escribe otra persona y al cliente en foco no lo nombra. */
  if (llaman.length && !llamaElCliente && ctx.clienteFoco === cliente.id) {
    return { tipo: 'llama', quien: llaman[0] };
  }
  return null;
}

/* ── Qué días y qué horas dice el mensaje ─────────────────── */

/**
 * El papel de un día o una hora del mensaje: el de la cita que ya existe
 * («la del lunes», «del lunes 28 a las 16:00», «en vez del miércoles»,
 * «el sábado no puede»), el nuevo o el pedido («al jueves», «para el
 * lunes», «to Thursday») o sin marca («el jueves», «on Monday»).
 */
export type PapelDelDia = 'cita' | 'nuevo' | 'neutro';

/** Un día (o solo una hora) que dice el mensaje. */
export interface DiaDelMensaje {
  papel: PapelDelDia;
  /** 0 = domingo, si nombra un día de la semana */
  diaSemana: number | null;
  /** el número del día del mes, si lo dice */
  numero: number | null;
  /** hoy (0), mañana (1), pasado mañana (2) */
  relativo: number | null;
  /** HH:mm, si dice una hora */
  hora: string | null;
  /** como se escribió (sin tildes) */
  texto: string;
  /** «el próximo lunes», «el lunes que viene», «next Monday»: desde mañana, el primero (R5M-10) */
  siguiente?: boolean;
  /** «el jueves de la semana que viene», «Thursday next week»: el de la semana siguiente (R5M-10) */
  semanaQueViene?: boolean;
  /** la frase en la que va (sin tildes), para saber de qué habla */
  frase?: string;
}

/** Lo que de un día cuenta para saber cuál es: el día de la semana, el número, «mañana» y sus marcas. */
export type DiaDicho = Pick<
  DiaDelMensaje,
  'diaSemana' | 'numero' | 'relativo'
> &
  Partial<Pick<DiaDelMensaje, 'siguiente' | 'semanaQueViene'>>;

const DIA_SEMANA_RE = String.raw`(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|monday|tuesday|wednesday|thursday|friday|saturday|sunday)`;

/** Lo que va delante y dice de qué día se habla. */
const DELANTE_DE_LA_CITA =
  /(?:\ben\s+(?:vez|lugar)\s+del?|\binstead\s+of|\b(?:la|el|las|los|lo)\s+del?|\bdel|\bde|\bfrom)\s+$/;
const DELANTE_DEL_NUEVO =
  /(?:\bal|\ba|\bpara\s+el|\bpara|\bhasta\s+el|\bto|\buntil|\btill|\bfor|\bmove\s+(?:it|her|him|them)\s+to)\s+$/;
const COMO_EL = /\bcomo\s+(?:el|la)\s+$|\blike\s+(?:on\s+)?$/;
/** «es el 30», «era hoy»: dice qué día es, no pide uno. */
const ES_ANTES = /\b(?:es|era|sera|is|was)\s+$/;

/** Una hora: «a las 16:00», «las 10», «10:30», «a la una», «at 4pm». */
const HORA_RE =
  /\b(?:(?:a|sobre|hacia|para|de|desde|hasta)\s+)?(?:las?\s+)(\d{1,2})(?:\s*[:.h]\s*(\d{2}))?\s*(?:h|hs|horas)?\b|\b(\d{1,2})\s*[:.]\s*(\d{2})\b|\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b|\b(\d{1,2})\s*(am|pm)\b/g;

function horaDe(h: number, m: number, ampm?: string): string | null {
  let hh = h;
  if (ampm === 'pm' && hh < 12) hh += 12;
  if (ampm === 'am' && hh === 12) hh = 0;
  if (hh > 23 || m > 59) return null;
  return `${String(hh).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Lo que va detrás y dice que ese día no: «el sábado no puede», «para hoy no». */
const NO_ESE_DIA =
  /^\s*(?:\d{1,2}(?::\d{2})?\s*)?(?:,\s*)?(?:ya\s+)?no\b|^\s*(?:\d{1,2}\s*)?(?:she|he|they)?\s*(?:can'?t|cannot|isn'?t\s+able)\b/;

/**
 * Un día que no es de la cita ni el pedido, sino de lo que cuenta: «Hoy
 * ha llamado Ana», «me lo dijo el lunes», «la que pidió el lunes», «ya
 * hablé con ella hoy», «mañana te digo», «mañana tiene un viaje», «hoy
 * no puede hablar», «hoy estoy liado», «Ana called today» (R5M-09).
 */
const CUENTA_DETRAS =
  /^\s*(?:\p{L}+\s+)?(?:(?:me|te|nos|le|les)\s+)?(?:(?:lo|la)\s+)?(?:ha|han|he|hemos)\s+(?:llamado|escrito|dicho|avisado|comentado|contado|mandado|enviado|hablado|pedido)\b|^\s*(?:\p{L}+\s+)?(?:(?:me|te|nos|le|les)\s+)?(?:(?:lo|la)\s+)?(?:llamo|escribio|dijo|aviso|comento|conto|mando|pidio|hable|hablamos|hablo)\b|^\s*(?:te|le|os|les)\s+(?:digo|cuento|aviso|confirmo|escribo|llamo)\b|^\s*(?:\p{L}+\s+)?(?:tiene|tenia|tendra|tengo)\s+(?:un|una)\s+(?!cita|hora|reserva|turno|hueco)|^\s*(?:\p{L}+\s+)?(?:no\s+)?(?:puede|podra|podia)\s+(?:hablar|contestar|responder|ponerse|coger\s+el)|^\s*(?:estoy|estamos|ando|andamos)\b|^\s*(?:\p{L}+\s+)?(?:viaja|vuela|se\s+va\s+de\s+viaje)\b|^\s*(?:\p{L}+\s+)?(?:called|texted|rang|phoned|emailed|wrote|told\s+me|messaged|mentioned)\b|^\s*(?:i'm|im|i\s+am|we're)\s+(?:busy|swamped|out)\b/u;
const CUENTA_DELANTE =
  /\b(?:llamo|llamado|escribio|escrito|dijo|dicho|hable|hablamos|hablado|hablo|pidio|reservo|reservamos|reserve|aviso|avisado|comento|comentado|conto|contado|called|texted|rang|phoned|emailed|wrote|said|told\s+me|messaged|mentioned|talked|spoke)\s+(?:(?:con|to|with)\s+(?:ella|el|ellos|ellas|her|him|them|me)\s+|\p{L}+\s+)?$/u;

/** Lo que dice de qué cita se habla al cancelar: «cancela», «la cita», «no puede venir». */
const DE_LA_CANCELACION =
  /\b(?:cancel\w*|anul\w*|borr\w*|elimin\w*|quit\w*|cita|citas|reserva|reservas|turno|appointment|booking|no\s+(?:puede|podra|viene|va\s+a\s+venir)|can'?t\s+(?:come|make))/;

/** «el lunes que viene», «Thursday next week», «la semana que viene, el jueves». */
const QUE_VIENE_DETRAS = /^\s+que\s+viene\b/;
const SEMANA_QUE_VIENE_DETRAS =
  /^\s*,?\s+(?:de\s+)?(?:la\s+)?(?:semana\s+(?:que\s+viene|proxima|siguiente)|proxima\s+semana)\b|^\s*,?\s+(?:of\s+)?next\s+week\b/;
const SEMANA_QUE_VIENE_DELANTE =
  /(?:\bsemana\s+(?:que\s+viene|proxima|siguiente)|\bproxima\s+semana|\bnext\s+week)\s*,?\s*(?:el\s+|on\s+)?$/;

/** El papel por lo que va delante (y por un «no» detrás: ese día no es el nuevo). */
function papelPor(antes: string, despues: string): PapelDelDia | 'como' {
  if (COMO_EL.test(antes)) return 'como';
  if (NO_ESE_DIA.test(despues)) return 'cita';
  if (DELANTE_DE_LA_CITA.test(antes)) return 'cita';
  if (DELANTE_DEL_NUEVO.test(antes)) return 'nuevo';
  return 'neutro';
}

/**
 * Los días y las horas que dice el mensaje, con su papel: «la cita de
 * Tomás del lunes 28 a las 16:00» (cita: lunes 28, 16:00), «pásala al
 * jueves» (nuevo: jueves), «de la del lunes al jueves» (cita: lunes;
 * nuevo: jueves), «el sábado no puede, pásaselo al lunes» (cita: sábado;
 * nuevo: lunes), «resérvale el lunes 28 a las 10» (neutro). «Por la
 * mañana» no es mañana; «como el martes» y «eso es hoy» no piden un día.
 * La hora pegada a un día va con él; la suelta lleva su propio papel
 * («la de las 10»: cita; «a las 12»: neutro).
 */
export function diasDelMensaje(
  texto: string | null | undefined,
): DiaDelMensaje[] {
  if (!texto) return [];
  const t = normalizarMensaje(texto);
  const dias: Array<DiaDelMensaje & { desde: number; hasta: number }> = [];
  const ocupado: Array<[number, number]> = [];
  const libre = (a: number, b: number) =>
    !ocupado.some(([x, y]) => a < y && b > x);

  const conDia = new RegExp(
    String.raw`\b(?:(proxim[oa]|siguiente|next|this|este|esta)\s+)?(${DIA_SEMANA_RE})(?:\s+(?:dia\s+)?(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*[:.h]\s*\d|\s*(?:h|hs|horas|hrs|am|pm|min|minutos)\b))?`,
    'g',
  );
  for (const m of t.matchAll(conDia)) {
    const desde = m.index;
    let hasta = desde + m[0].length;
    /* «el lunes que viene», «el jueves de la semana que viene» (R5M-10) */
    let siguiente = /^(?:proxim|siguiente|next)/.test(m[1] ?? '');
    let semanaQueViene = SEMANA_QUE_VIENE_DELANTE.test(t.slice(0, desde));
    const queViene = QUE_VIENE_DETRAS.exec(t.slice(hasta));
    if (queViene) {
      siguiente = true;
      hasta += queViene[0].length;
    }
    const deLaSemana = SEMANA_QUE_VIENE_DETRAS.exec(t.slice(hasta));
    if (deLaSemana) {
      semanaQueViene = true;
      hasta += deLaSemana[0].length;
    }
    const papel = papelPor(t.slice(0, desde), t.slice(hasta));
    ocupado.push([desde, hasta]);
    if (papel === 'como') continue;
    dias.push({
      papel,
      diaSemana: DIA_DE_LA_SEMANA.get(m[2]) ?? null,
      numero: m[3] ? Number(m[3]) : null,
      relativo: null,
      hora: null,
      texto: t.slice(desde, hasta),
      ...(m[3]
        ? {}
        : semanaQueViene
          ? { semanaQueViene }
          : siguiente
            ? { siguiente }
            : {}),
      desde,
      hasta,
    });
  }
  const relativos =
    /\b(pasado\s+manana|day\s+after\s+tomorrow|manana|hoy|tomorrow|today)\b/g;
  for (const m of t.matchAll(relativos)) {
    const desde = m.index;
    const hasta = desde + m[0].length;
    if (!libre(desde, hasta)) continue;
    const antes = t.slice(0, desde);
    /* «por la mañana», «esta mañana», «de la mañana»: la franja, no el día */
    if (
      m[1] === 'manana' &&
      /\b(?:la|las|esta|cada|toda|una)\s+$/.test(antes)
    ) {
      continue;
    }
    if (ES_ANTES.test(antes)) continue;
    const papel = papelPor(antes, t.slice(hasta));
    ocupado.push([desde, hasta]);
    if (papel === 'como') continue;
    dias.push({
      papel,
      diaSemana: null,
      numero: null,
      relativo: /pasado|after/.test(m[1])
        ? 2
        : /manana|tomorrow/.test(m[1])
          ? 1
          : 0,
      hora: null,
      texto: m[0],
      desde,
      hasta,
    });
  }
  /* «el 28», «del 28», «al 28», «para el 28»; «es el 30» completa el día de antes */
  const numeros =
    /\b(?:el|del|al|para\s+el|hasta\s+el|on\s+the|the)\s+(?:dia\s+)?(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*[:.h]\s*\d|\s*(?:h|hs|horas|hrs|am|pm|min|minutos|euros|eur|personas|people)\b)/g;
  for (const m of t.matchAll(numeros)) {
    const desde = m.index;
    const hasta = desde + m[0].length;
    const n = Number(m[1]);
    if (!libre(desde, hasta) || n < 1 || n > 31) continue;
    const antes = t.slice(0, desde);
    const previo = dias.filter((d) => d.hasta <= desde).at(-1);
    if (
      ES_ANTES.test(antes) &&
      previo &&
      previo.numero == null &&
      previo.diaSemana != null &&
      /^\s*$/.test(
        t.slice(previo.hasta, desde).replace(/\b(?:es|era|sera|is|was)\b/, ''),
      )
    ) {
      previo.numero = n;
      ocupado.push([desde, hasta]);
      continue;
    }
    const articulo = /^(?:del|al)/.test(m[0]) ? `${m[0].slice(0, 3)} ` : '';
    const papel = papelPor(`${antes}${articulo}`, t.slice(hasta));
    ocupado.push([desde, hasta]);
    if (papel === 'como') continue;
    dias.push({
      papel,
      diaSemana: null,
      numero: n,
      relativo: null,
      hora: null,
      texto: m[0],
      desde,
      hasta,
    });
  }
  /* Las horas: con el día de delante si van pegadas; si no, sueltas. */
  for (const m of t.matchAll(HORA_RE)) {
    const desde = m.index;
    const hasta = desde + m[0].length;
    if (!libre(desde, hasta)) continue;
    const h = Number(m[1] ?? m[3] ?? m[5] ?? m[8]);
    const min = Number(m[2] ?? m[4] ?? m[6] ?? 0);
    const tarde =
      /^\s*(?:de|por|en)\s+la\s+(?:tarde|noche)\b|^\s*(?:in\s+the\s+)?(?:afternoon|evening)\b/.test(
        t.slice(hasta),
      );
    const hora = horaDe(h < 12 && tarde ? h + 12 : h, min, m[7] ?? m[9]);
    if (!hora) continue;
    ocupado.push([desde, hasta]);
    const previo = dias.filter((d) => d.hasta <= desde).at(-1);
    if (
      previo &&
      previo.hora == null &&
      /^[\s,]*(?:(?:a|at|sobre|hacia)\s*)?$/.test(t.slice(previo.hasta, desde))
    ) {
      previo.hora = hora;
      previo.hasta = hasta;
      continue;
    }
    const antes = t.slice(0, desde);
    const papel: PapelDelDia | 'como' =
      /^(?:de|desde)\s/.test(m[0]) ||
      /\b(?:la|el|las|los|lo)\s+de\s+$/.test(antes)
        ? 'cita'
        : /^(?:a|para|hasta)\s/.test(m[0])
          ? NO_ESE_DIA.test(t.slice(hasta))
            ? 'cita'
            : 'neutro'
          : papelPor(antes, t.slice(hasta));
    if (papel === 'como') continue;
    dias.push({
      papel,
      diaSemana: null,
      numero: null,
      relativo: null,
      hora,
      texto: m[0],
      desde,
      hasta,
    });
  }
  /* La frase de cada día: entre puntos, punto y coma, dos puntos o un «y»
     (sin las comas, que suelen seguir con lo mismo). */
  const frase = (desde: number, hasta: number, conComas: boolean) => {
    const corte = conComas ? /[.;:!?\n,]/ : /[.;:!?\n]/;
    let a = desde;
    while (a > 0 && !corte.test(t[a - 1])) a--;
    let b = hasta;
    while (b < t.length && !corte.test(t[b])) b++;
    return { a, b };
  };
  return dias
    .sort((a, b) => a.desde - b.desde)
    .filter((d) => {
      /* Lo que cuenta («Hoy ha llamado Ana», «me lo dijo el lunes»): no
         es el día de la cita ni el pedido (R5M-09). */
      const { a, b } = frase(d.desde, d.hasta, true);
      return (
        !CUENTA_DETRAS.test(t.slice(d.hasta, b)) &&
        !CUENTA_DELANTE.test(t.slice(a, d.desde))
      );
    })
    .map((d) => {
      const { a, b } = frase(d.desde, d.hasta, false);
      /* sin lo que va tras un «y» o un «pero» que empieza otra cosa */
      const antes =
        t
          .slice(a, d.desde)
          .split(/\s(?:y|e|pero|luego|despues|and|but|then)\s/)
          .at(-1) ?? '';
      const detras =
        t
          .slice(d.hasta, b)
          .split(/\s(?:y|e|pero|luego|despues|and|but|then)\s/)[0] ?? '';
      return {
        papel: d.papel,
        diaSemana: d.diaSemana,
        numero: d.numero,
        relativo: d.relativo,
        hora: d.hora,
        texto: d.texto,
        ...(d.siguiente ? { siguiente: true } : {}),
        ...(d.semanaQueViene ? { semanaQueViene: true } : {}),
        frase: `${antes}${t.slice(d.desde, d.hasta)}${detras}`.trim(),
      };
    });
}

/**
 * ¿Pide lo de siempre («lo de siempre», «lo habitual», «como siempre»,
 * «the usual», «same as always»)? Solo entonces vale lo_habitual del
 * cliente sin que el mensaje diga el servicio (vivo 24/12, 3633).
 */
export function pideLoDeSiempre(texto: string | null | undefined): boolean {
  if (!texto) return false;
  return /\blo\s+(?:de\s+siempre|habitual|mismo\s+de\s+siempre|mismo\s+que\s+siempre)\b|\bcomo\s+siempre\b|\b(?:lo|el|la)\s+de\s+(?:siempre|costumbre)\b|\bthe\s+usual\b|\bsame\s+as\s+(?:always|usual|last\s+time)\b|\bhis\s+usual\b|\bher\s+usual\b|\btheir\s+usual\b/.test(
    normalizarMensaje(texto),
  );
}

/* Cómo se llama al que atiende sin decir su nombre. */
const QUIEN_ATIENDE = String.raw`(?:peluquer[oa]|profesional|estilista|barber[oa]|manicurista|masajista|esteticista|chic[oa])`;
const WHO_SERVES = String.raw`(?:stylist|hairdresser|barber|professional|person|guy|girl)`;
/* Lo que va detrás de «con el mismo» o «con el otro» cuando no es el
   profesional («con la misma hora», «con el otro sitio»). */
const NO_ES_QUIEN_ATIENDE = String.raw`(?!\s+(?:hora|dia|fecha|sede|sitio|centro|local|salon|peluqueria|servicio|precio|horario)\b)`;
const EL_MISMO_PROFESIONAL = new RegExp(
  [
    String.raw`\b(?:otra|una)\s+(?:cita\s+|reserva\s+)?(?:igual|como\s+(?:esa|esta|la\s+(?:de\s+antes|ultima|anterior)))\b`,
    String.raw`\b(?:su|el|la)\s+${QUIEN_ATIENDE}\s+(?:de\s+(?:siempre|costumbre|antes|la\s+ultima\s+vez)|habitual)\b`,
    String.raw`\b(?:mism[oa]|otr[oa])\s+${QUIEN_ATIENDE}\b`,
    String.raw`\bcon\s+(?:el\s+mismo|la\s+misma|el\s+otro|la\s+otra)\b${NO_ES_QUIEN_ATIENDE}`,
    String.raw`\b(?:same|usual|regular)\s+(?:${WHO_SERVES}|one)\b|\bother\s+${WHO_SERVES}\b|\bwith\s+the\s+other\s+one\b`,
    String.raw`\bwith\s+the\s+same\b(?!\s+(?:time|day|date|location|place|service)\b)`,
    String.raw`\banother\s+(?:one\s+)?(?:just\s+)?like\s+(?:that|this|the\s+last\s+one|last\s+time)\b`,
  ].join('|'),
);

/**
 * ¿Pide el mismo profesional, o el otro, sin decir su nombre? «otra
 * igual», «con su peluquero de siempre», «con el mismo», «con la misma
 * peluquera», «con el otro», «same stylist», «with the other one». Como
 * con «lo de siempre», el profesional que pasa el modelo vale aunque el
 * mensaje no lo nombre (R7B-2).
 */
export function pideElMismoProfesional(
  texto: string | null | undefined,
): boolean {
  return !!texto && EL_MISMO_PROFESIONAL.test(normalizarMensaje(texto));
}

/** ¿Pide la misma hora que tiene la cita? «a la misma hora», «same time». */
export function pideLaMismaHora(texto: string | null | undefined): boolean {
  if (!texto) return false;
  const t = normalizarMensaje(texto);
  /* «a la misma hora que la de Luis» es la hora de otra cita: no esta. */
  return /\bmisma\s+hora\b(?!\s+(?:que|de|del)\b)|\bsame\s+time\b(?!\s+(?:as|than)\b)|\ba\s+la\s+misma\s*(?:$|[.,;:!?])/.test(
    t,
  );
}

/**
 * ¿Pide huecos sin que sean para nadie en concreto? «por si llama
 * alguien», «x si llama alguien», «para un cliente nuevo», «para
 * cualquiera», «in case someone calls», «for a new client».
 */
export function paraNadieEnConcreto(texto: string | null | undefined): boolean {
  if (!texto) return false;
  return /\b(?:por|x)\s+si\s+(?:me\s+)?(?:llama|llamara|llaman|viene|viniera|vienen|escribe|escribiera|pregunta|preguntan|pide|piden)\b|\bpara\s+(?:un|una)\s+(?:cliente|clienta)\s+(?:nuev[oa]|cualquiera)\b|\bpara\s+(?:cualquier[ao]?|quien\s+sea|nadie\s+en\s+concreto)\b|\bsin\s+cliente\b|\bin\s+case\s+(?:someone|somebody|anyone|anybody)\b|\bfor\s+(?:a\s+)?new\s+(?:client|customer)\b|\bfor\s+(?:anyone|anybody|whoever)\b/.test(
    normalizarMensaje(texto),
  );
}

/**
 * ¿Pregunta quién está libre («¿quién está libre a las 5?», «¿quiénes
 * tienen hueco?», «who's free at 5?»)? Entonces se buscan todos los
 * profesionales libres a esa hora, en todas sus sedes.
 */
export function preguntaQuienEstaLibre(
  texto: string | null | undefined,
): boolean {
  if (!texto) return false;
  return /\bquien(?:es)?\s+(?:esta|estan|estaria|estarian|queda|quedan|hay)\s+(?:libres?|disponibles?)\b|\bquien(?:es)?\s+(?:tiene|tienen|tendria|tendrian)\s+(?:hueco|huecos|sitio|un\s+hueco)\b|\bquien(?:es)?\s+(?:puede|pueden|podria|podrian)\s+(?:atender|cogerl[oa]|hacerl[oa]|a\s+esa\s+hora)\b|\bwho(?:'s|\s+is|\s+are)?\s+(?:free|available)\b|\bwho\s+(?:can|could)\s+(?:take|do|see)\b/.test(
    normalizarMensaje(texto),
  );
}

/* ── Lo que pide para cada cliente en un mismo mensaje (S4) ───── */

/**
 * Reservar, como orden: «resérvale», «resérvaselo», «ponle», «apúntale»,
 * «dale cita», «prepárale la reserva», «book», «schedule». «Reserva»
 * solo como verbo: «la reserva de Ana» no es pedir una.
 */
const ORDEN_DE_RESERVA = String.raw`(?:reservale|reservales|reservalo|reservala|reservame|reservaselo|reservasela|reservaselos|reservar|reservarle|reservarla|reservarlo|(?<!\b(?:la|las|su|sus|tu|tus|mi|mis|esa|esta|una|otra|de|del|nueva)\s)reserva(?!\s+(?:de|del)\b)|haz(?:le|me|les)?\s+(?:una\s+|la\s+)?(?:reserva|cita)|ponle|ponles|ponla|ponlo|ponme|ponselo|ponsela|pon|apuntale|apuntala|apuntalo|apuntame|apunta|agendale|agendala|agendalo|citale|citala|citalo|dale\s+(?:una\s+)?(?:cita|hora|turno)|prepara(?:le|me)?\s+(?:una\s+|la\s+|su\s+)?(?:reserva|cita)|book|schedule|reserve|put\s+(?:her|him|them)\s+(?:down|in))`;

/** Mirar, como orden: «busca», «búscale», «mira», «dime», «find», «check». */
const ORDEN_DE_MIRAR = String.raw`(?:buscale|buscales|buscame|buscar|busca|mirale|mirame|mira|dime|dame|ensename|ensenale|sacame|saca|comprueba|consulta|find|check|look|show|tell)`;

/**
 * Reservar, dicho de otra manera y casi siempre al final del trozo: «y se
 * lo reservas», «, me lo apuntas», «y le pones el corte» (R8A-13), «y le
 * haces la reserva», «pues dáselo», «and get him booked», «make the
 * booking», «pencil him in».
 * Solo cuenta para saber si el trozo pide reservar (R6A-1): no corta el
 * pedido, así que la hora y el día del trozo son los de esa reserva.
 */
const ORDEN_DE_RESERVA_DICHA = String.raw`(?:(?:lo|la|le|les|me|nos)\s+(?:reservas|apuntas|agendas|pones)|(?:le|les|me|nos)\s+haces\s+(?:una\s+|la\s+|su\s+)?(?:reserva|cita)|reservamelo|reservamela|apuntaselo|apuntasela|apuntamelo|apuntamela|daselo|dasela|get\s+(?:her|him|them)\s+booked|(?:make|do)\s+(?:the|a)\s+booking|pencil\s+(?:her|him|them|it)\s+in)`;

const PIDE_RESERVA = new RegExp(
  String.raw`\b(?:${ORDEN_DE_RESERVA}|${ORDEN_DE_RESERVA_DICHA})\b`,
);

/** Huecos, sin reservar: «busca huecos», «¿hay hueco…?», «¿quién está libre?», «any slots». */
const PIDE_HUECOS =
  /\b(?:hueco|huecos|disponibilidad|disponible|disponibles|libre|libres|slot|slots|opening|openings|availability|available|free)\b/;

/**
 * Huecos, dicho de otra manera (R7B-10): «búscale hora», «busca cita para
 * David», «a qué hora puede venir», «cuándo puede venir», «búscale lo de
 * siempre», «find him a time», «when can he come». «Busca la cita de
 * David» no: esa ya está.
 */
const PIDE_HUECOS_DICHO = new RegExp(
  [
    String.raw`\b(?:buscale|buscales|buscame|busca|mirale|mira)\s+(?:una\s+|alguna\s+|otra\s+)?(?:hora|horas|cita|turno)\b(?!\s+(?:de|del)\b)`,
    String.raw`\ba\s+que\s+horas?\s+(?:puede|podria|pueden|podrian|le\s+(?:viene|va|cuadra|vendria))\b`,
    String.raw`\bcuando\s+(?:puede|podria|pueden|podrian|le\s+(?:viene|va|cuadra))\b`,
    String.raw`\b(?:buscale|buscales|busca|mirale|mira)\b.*\b(?:lo\s+de\s+siempre|lo\s+habitual|como\s+siempre)\b`,
    String.raw`\bfind\s+(?:him|her|them)\s+(?:a\s+)?(?:time|slot|spot|appointment|the\s+usual)\b`,
    String.raw`\b(?:when|what\s+time)\s+(?:can|could)\s+(?:\S+\s+){1,3}?(?:come|make\s+it)\b`,
  ].join('|'),
);

/**
 * El hueco ya elegido, nombrado al decir para quién es: «ese hueco es
 * para David», «el hueco de las 10 es para…», «that slot is for…», «the
 * slot's for…». Eso no es pedir huecos (R6A-2): se quita antes de mirar
 * PIDE_HUECOS.
 */
const HUECO_ELEGIDO =
  /\b(?:ese|este|aquel)\s+(?:mismo\s+)?hueco\b|\bel\s+(?:mismo\s+)?hueco\b(?=.*\b(?:es|era|sera)\s+para\b)|\b(?:that|this)\s+(?:same\s+)?(?:slot|opening)\b|\bthe\s+(?:same\s+)?(?:slot|opening)\b(?=.*(?:\b(?:is|was)|'s)\s+for\b)/g;

/**
 * Dónde empieza otro pedido del mismo mensaje: tras un punto, o tras una
 * coma o una «y» si sigue otra orden («… en Demo Centro y busca huecos
 * para David», «…, and find slots for David»).
 */
const CORTE_DE_PEDIDO = new RegExp(
  String.raw`[;!?¿¡]+|\.(?=\s|$)|,?\s+(?:y|e|and)\s+(?:(?:luego|despues|tambien|ademas|then|also)\s+)?(?=(?:${ORDEN_DE_RESERVA}|${ORDEN_DE_MIRAR})\b)|,\s*(?:(?:luego|despues|tambien|ademas|then|also)\s+)?(?=(?:${ORDEN_DE_RESERVA}|${ORDEN_DE_MIRAR})\b)`,
  'g',
);

/** Un pedido de un mensaje: un trozo con su cliente, qué pide y a qué hora. */
export interface PedidoDelMensaje {
  /** el trozo, tal como lo escribió */
  texto: string;
  /** los clientes conocidos que nombra (o, sin nombrar a nadie, los del trozo de antes: «… y resérvaselo») */
  clientes: number[];
  /** pide reservar */
  reserva: boolean;
  /** pide huecos, sin reservar */
  huecos: boolean;
  /** la hora que dice ese trozo */
  hora: string | null;
  /** el día que dice ese trozo, si dice uno («el lunes 28») */
  dia: DiaDelMensaje | null;
}

/**
 * Los pedidos de un mensaje, trozo a trozo: «Resérvale a Ana Molina un
 * corte el lunes 28 a las 16:00 y busca huecos para David Ortiz ese día»
 * son dos: reservar a Ana a las 16:00 y huecos para David (S4).
 */
export function pedidosDelMensaje(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
): PedidoDelMensaje[] {
  if (!texto?.trim()) return [];
  /* Sin tildes ni mayúsculas, pero con las mismas posiciones (sin
     recortar): los trozos se sacan del texto tal cual. */
  const plano = texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[’‘]/g, "'");
  const fuente = plano.length === texto.length ? texto : plano;
  const tramos: Array<[number, number]> = [];
  let desde = 0;
  for (const m of plano.matchAll(CORTE_DE_PEDIDO)) {
    tramos.push([desde, m.index]);
    desde = m.index + m[0].length;
  }
  tramos.push([desde, plano.length]);
  const pedidos: PedidoDelMensaje[] = [];
  let anteriores: number[] = [];
  for (const [a, b] of tramos) {
    const normal = plano.slice(a, b).trim();
    if (!normal) continue;
    const crudo = fuente.slice(a, b).trim();
    const nombrados = clientesMencionados(ctx, crudo);
    const reserva = PIDE_RESERVA.test(normal);
    const clientes = nombrados.length ? nombrados : anteriores;
    const dicho = diaNuevoQueDice(crudo);
    pedidos.push({
      texto: crudo,
      clientes,
      reserva,
      huecos:
        !reserva &&
        (PIDE_HUECOS.test(normal.replace(HUECO_ELEGIDO, ' ')) ||
          PIDE_HUECOS_DICHO.test(normal)),
      hora: dicho.hora,
      dia: dicho.dia,
    });
    anteriores = clientes;
  }
  return pedidos;
}

/** Lo que pide un mensaje para un cliente: reservar (a qué horas) o solo huecos. */
export interface LoQuePidePara {
  reserva: boolean;
  /** pide huecos y no reservar: se enseñan, sin preparar nada */
  soloHuecos: boolean;
  /** las horas de los trozos en que pide reservarle */
  horas: string[];
  /**
   * los trozos en que pide reservarle, con su texto, su hora y su día:
   * dicen qué reserva es la suya (R6A-5)
   */
  reservas: Array<Pick<PedidoDelMensaje, 'texto' | 'hora' | 'dia'>>;
}

/**
 * Lo que el mensaje pide para ese cliente (S4). Cuentan los trozos que lo
 * nombran (o que siguen a uno que lo nombra) y, con sinNombre, también los
 * que no nombran a nadie (el cliente de esta conversación). Null si
 * ningún trozo es suyo.
 */
export function loQuePideParaElCliente(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
  clienteId: number,
  sinNombre: boolean,
): LoQuePidePara | null {
  const suyos = pedidosDelMensaje(ctx, texto).filter((p) =>
    p.clientes.length ? p.clientes.includes(clienteId) : sinNombre,
  );
  if (!suyos.length) return null;
  const reserva = suyos.some((p) => p.reserva);
  const reservas = suyos.filter((p) => p.reserva);
  return {
    reserva,
    soloHuecos: !reserva && suyos.some((p) => p.huecos),
    horas: [
      ...new Set(reservas.map((p) => p.hora).filter((h): h is string => !!h)),
    ],
    reservas: reservas.map(({ texto: trozo, hora, dia }) => ({
      texto: trozo,
      hora,
      dia,
    })),
  };
}

/** ¿Pide adelantar la cita? Entonces el día nuevo puede ser antes que el suyo. */
export function pideAdelantar(texto: string | null | undefined): boolean {
  if (!texto) return false;
  return /\badelant\w*|\bantes\b|\bearlier\b|\bsooner\b|\bbring\s+(?:it\s+)?forward\b/.test(
    normalizarMensaje(texto),
  );
}

/**
 * ¿Pide retrasar la cita («retrásala», «atrásala», «aplázala»,
 * «posponla», «push it back», «postpone it», «put it off»)? Entonces el
 * día nuevo va después del suyo: con la cita el martes 29, «retrásala al
 * lunes» es el lunes 4 (R6A-7). «Llega con retraso» no lo pide.
 */
export function pideRetrasar(texto: string | null | undefined): boolean {
  if (!texto) return false;
  return /\b(?:re|a)tras[ae]\w*|\bapla[zc]\w*|\bpospon\w*|\bpospus\w*|\bpostpon\w*|\bpush\b[^.?!;]{0,20}\bback\b|\bput\s+(?:it|her|him|them)\s+off\b|\bdelay\s+(?:it|her|him|them|the\s+(?:appointment|booking))\b/.test(
    normalizarMensaje(texto),
  );
}

/**
 * ¿Cuadra un día (YYYY-MM-DD) y su hora (HH:mm) con lo que dice el
 * mensaje de ese día? Con el día de la semana, el número o «mañana», y
 * con la hora (sin minutos dichos, vale cualquier minuto de esa hora; «a
 * las 4» también puede ser las 16).
 */
export function cuadraConElDia(
  d: DiaDicho & Pick<DiaDelMensaje, 'hora'>,
  dia: string,
  hora: string | null,
  hoy: string,
): boolean {
  if (d.diaSemana != null && diaSemanaDeDia(dia) !== d.diaSemana) return false;
  if (d.numero != null && Number(dia.slice(8, 10)) !== d.numero) return false;
  if (d.relativo != null && sumarDias(hoy, d.relativo) !== dia) return false;
  /* «el lunes que viene», «el jueves de la semana que viene»: solo ese (R5M-10) */
  if (
    d.diaSemana != null &&
    d.numero == null &&
    (d.siguiente || d.semanaQueViene) &&
    diasQuePuedeSer(d, hoy)[0] !== dia
  ) {
    return false;
  }
  if (d.hora && hora) {
    const [h, m] = d.hora.split(':').map(Number);
    const [hh, mm] = hora.split(':').map(Number);
    if (!(h < 12 ? [h, h + 12] : [h]).includes(hh)) return false;
    if (m !== 0 && mm !== m) return false;
  }
  return true;
}

/**
 * Los días que puede ser un día de la semana (con número o no) contando
 * desde hoy: el primero que cuadra (hoy incluido; si `desdeManana`, desde
 * mañana) y, si solo dice el día de la semana, el de la semana siguiente.
 * Vacío si no hay ninguno en dos meses (un «jueves 30» que no existe).
 */
export function diasQuePuedeSer(
  d: DiaDicho,
  hoy: string,
  desdeManana = false,
): string[] {
  if (d.relativo != null) return [sumarDias(hoy, d.relativo)];
  if (d.diaSemana == null && d.numero == null) return [];
  if (d.diaSemana != null && d.numero == null && d.semanaQueViene) {
    /* el de la semana siguiente (de lunes a domingo) */
    const hoySemana = diaSemanaDeDia(hoy) || 7;
    const lunes = sumarDias(hoy, 8 - hoySemana);
    return [sumarDias(lunes, (d.diaSemana || 7) - 1)];
  }
  if (d.diaSemana != null && d.numero == null && d.siguiente) {
    for (let n = 1; n <= 7; n++) {
      const dia = sumarDias(hoy, n);
      if (diaSemanaDeDia(dia) === d.diaSemana) return [dia];
    }
  }
  for (let n = desdeManana ? 1 : 0; n <= 62; n++) {
    const dia = sumarDias(hoy, n);
    if (d.diaSemana != null && diaSemanaDeDia(dia) !== d.diaSemana) continue;
    if (d.numero != null && Number(dia.slice(8, 10)) !== d.numero) continue;
    return d.numero == null ? [dia, sumarDias(dia, 7)] : [dia];
  }
  return [];
}

/** Un día con algo de día (no solo una hora). */
const conDiaDicho = (d: DiaDelMensaje) =>
  d.diaSemana != null || d.numero != null || d.relativo != null;

/** Clave de un día para no contarlo dos veces («el jueves… el jueves»). */
const claveDelDia = (d: DiaDelMensaje) =>
  `${d.diaSemana ?? ''}-${d.numero ?? ''}-${d.relativo ?? ''}`;

/** Las marcas de un día («que viene», «de la semana que viene»). */
const marcasDelDia = (d: DiaDelMensaje): Partial<DiaDelMensaje> => ({
  ...(d.siguiente ? { siguiente: true } : {}),
  ...(d.semanaQueViene ? { semanaQueViene: true } : {}),
});

/** Los días distintos, una vez cada uno (con su marca, si alguno la lleva). */
function diasDistintos(lista: DiaDelMensaje[]): DiaDelMensaje[] {
  const unicos = new Map<string, DiaDelMensaje>();
  for (const d of lista) {
    const ya = unicos.get(claveDelDia(d));
    unicos.set(
      claveDelDia(d),
      ya ? { ...d, ...marcasDelDia(ya), ...marcasDelDia(d) } : d,
    );
  }
  return [...unicos.values()];
}

/**
 * El día nuevo (o el pedido) que dice el mensaje y su hora: el que va con
 * «al», «para», «to»… o, si no hay ninguno, el que va sin marca. Null si
 * no dice ninguno o dice varios distintos. La hora: la de ese día o, si
 * no lleva, la única hora suelta que no es de la cita.
 */
export function diaNuevoQueDice(texto: string | null | undefined): {
  dia: DiaDelMensaje | null;
  hora: string | null;
} {
  const dias = diasDelMensaje(texto);
  const nuevos = dias.filter((d) => d.papel === 'nuevo' && conDiaDicho(d));
  const lista = nuevos.length
    ? nuevos
    : dias.filter((d) => d.papel === 'neutro' && conDiaDicho(d));
  const distintos = diasDistintos(lista);
  const dia = distintos.length === 1 ? distintos[0] : null;
  const sueltas = dias.filter(
    (d) => !conDiaDicho(d) && d.hora && d.papel !== 'cita',
  );
  const hora =
    dia?.hora ??
    (sueltas.length === 1 && !lista.some((d) => d.hora)
      ? sueltas[0].hora
      : null);
  return { dia, hora };
}

/**
 * El día y la hora de la cita que ya existe según el mensaje: «la del
 * lunes», «del lunes 28 a las 16:00», «la de las 10», «el sábado no
 * puede». Para cancelar, también lo que va sin marca («cancela la cita
 * de Ana el lunes»). Null si no dice nada de la cita o dice varias.
 */
export function citaQueDice(
  texto: string | null | undefined,
  cancelar = false,
): DiaDelMensaje | null {
  const dias = diasDelMensaje(texto);
  /* Al cancelar, el día sin marca solo si va con la cita o con lo de
     cancelar («cancela la de Ana el lunes»), no el de otra cosa que pide
     («y resérvale el jueves») (R5M-09). */
  const deLaCita = dias.filter(
    (d) =>
      d.papel === 'cita' ||
      (cancelar &&
        d.papel === 'neutro' &&
        DE_LA_CANCELACION.test(d.frase ?? '')),
  );
  const conDia = deLaCita.filter(conDiaDicho);
  const distintos = diasDistintos(conDia);
  if (distintos.length > 1) return null;
  const horas = [
    ...new Set(deLaCita.map((d) => d.hora).filter((h): h is string => !!h)),
  ];
  if (horas.length > 1 || (!distintos.length && !horas.length)) return null;
  const base: DiaDelMensaje = distintos[0] ?? {
    papel: 'cita',
    diaSemana: null,
    numero: null,
    relativo: null,
    hora: null,
    texto: '',
  };
  return { ...base, hora: base.hora ?? horas[0] ?? null };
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
    /* «Deja la de Ana, ya no la quiere» (R5M-03) */
    /\bya\s+no\s+(?:la|lo)\s+(?:quiere|quieren|necesita|necesitan)\b/,
    /\b(?:doesn'?t|does\s+not|no\s+longer)\s+(?:want|need)s?\s+it\b/,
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
 * Rechazos que valen para cualquier propuesta: «olvídalo» al empezar (o a
 * secas), «no la toques», «esa no», «eso no.», «eso no es para Carlos»,
 * «not that one», «don't touch it», «forget it». Un «eso no» que sigue
 * con otra cosa («eso no hace falta») no: puede contestar a otra pregunta.
 * Los «no» repetidos, con una sola manera de leer cada espacio: si no, treinta
 * seguidos paraban el servidor diez segundos.
 */
const RECHAZA_CUALQUIERA: RegExp[] = [
  /^(?:\W*(?:no|vale|bueno|pues|mejor|uf|ay)\b)*\W*olvidal[oa]s?\b/,
  /(?:^|[.,;:!?¡¿…]\s*)olvidal[oa]s?(?:\s+(?:todo|entonces|mejor))?\s*(?:[.,;:!?…]|$)/,
  /\bno\s+(?:la|lo|las|los|le|les)\s+toques\b/,
  /(?:^|[.,;:!?¡¿…]\s*)(?:no(?:\s*,)?\s*)*(?:esa|ese|esta|este)\s+no\b(?!\s+(?:hace|importa|pasa|lo\s+se|se)\b)/,
  /(?:^|[.,;:!?¡¿…]\s*)(?:no(?:\s*,)?\s*)*eso\s+no\s*(?:[.,;:!?…]|$)/,
  /\b(?:eso|esa|esto|esta)\s+no\s+es\s+(?:para|de)\b/,
  /\bnot\s+(?:that|this)\s+one\b/,
  /\b(?:don'?t|do\s+not)\s+touch\s+(?:it|that|this|her|him|them)\b/,
  /(?:^|[.,;:!?…]\s*)(?:no(?:\s*,)?\s*)*forget\s+(?:it|that|about\s+it)\b/,
];

/** «Olvida lo de Carlos», «olvida la de Marta»: el nombre que va detrás. */
/* Sin «deja»: «deja la de Ana como está» no la descarta (R5M-03). */
const OLVIDA_LO_DE =
  /\b(?:olvida|olvidate|olvidemos|descarta)\s+(?:lo|la|el|las|los)\s+de\s+(?:la\s+|el\s+)?(\p{L}+)(?:\s+(\p{L}+))?/u;

/** «Forget Ana's booking», «drop the booking for Ana», «forget about Ana». */
const FORGET_X =
  /\b(?:forget|drop|scrap|discard)\s+(?:about\s+)?(?:(\p{L}+)'s\s+(?:booking|appointment|reservation|change|cancellation)|(?:the\s+)?(?:booking|appointment|reservation|change|cancellation)\s+(?:for|of)\s+(\p{L}+))|\bforget\s+about\s+(\p{L}+)\b(?!['’]s\b)/u;

/** ¿Las palabras de detrás de «olvida lo de» son del nombre del cliente de la propuesta? */
function olvidaLoDe(
  t: string,
  clienteNombre: string | null | undefined,
): boolean {
  if (!clienteNombre) return false;
  const en = FORGET_X.exec(t);
  if (en) {
    const w = en[1] ?? en[2] ?? en[3];
    if (w && palabraQueSale(w, palabrasDeNombre(clienteNombre))) return true;
  }
  const m = OLVIDA_LO_DE.exec(t);
  if (!m) return false;
  const suyas = palabrasDeNombre(clienteNombre);
  return [m[1], m[2]]
    .filter((w): w is string => !!w && w.length >= 3)
    .some((w) => palabraQueSale(w, suyas));
}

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
  clienteNombre?: string | null,
): boolean {
  if (!texto) return false;
  const t = normalizarMensaje(texto);
  const rechaza =
    RECHAZA[tipo].some((p) => p.test(t)) ||
    RECHAZA_CUALQUIERA.some((p) => p.test(t)) ||
    olvidaLoDe(t, clienteNombre) ||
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

/** Cuántos huecos se guardan como mucho (las búsquedas de un mismo turno). */
export const MAX_HUECOS_GUARDADOS = 30;

/**
 * Guarda los huecos de una búsqueda (vacía si no salió ninguno). Los de
 * las búsquedas anteriores del mismo turno siguen valiendo: con
 * «resérvale a Ana… y busca huecos para David», la reserva de Ana se
 * prepara con un hueco de su búsqueda aunque después se buscaran los de
 * David (S4, 3607: «hueco_ref desconocido»). Los de otros turnos, no:
 * cada mensaje que busca empieza la lista. Cada hueco nuevo lleva su
 * búsqueda (la ref del primero). Las refs no se repiten (un solo
 * contador); si una se repitiera, gana la nueva. Como mucho
 * MAX_HUECOS_GUARDADOS, los más nuevos.
 */
export function guardarHuecosDeLaBusqueda(
  ctx: MemoriaNegocio,
  nuevos: HuecoNegocio[],
  turno: number,
): void {
  const busqueda = nuevos[0]?.ref;
  for (const h of nuevos) h.busqueda ??= busqueda;
  const refs = new Set(nuevos.map((h) => h.ref));
  const delTurno = ctx.huecos.filter(
    (h) => h.turno === turno && !refs.has(h.ref),
  );
  ctx.huecos = [...delTurno, ...nuevos].slice(-MAX_HUECOS_GUARDADOS);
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
/**
 * Un hueco enseñado, como lo lee el modelo (la nota de contexto y el error
 * de un hueco_ref que ya no vale): «h4 = mañana a las 10:00 con Lucía
 * (2026-12-23; Corte en Centro; reserva nueva para «Ana López» (k1))».
 */
export function huecoParaElModelo(
  ctx: MemoriaNegocio,
  h: HuecoNegocio,
  hoy: string,
): string {
  const cita = h.citaId ? ctx.citas.find((c) => c.id === h.citaId) : null;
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
}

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
        .map((h) => huecoParaElModelo(ctx, h, hoy))
        .join('; ')}.`,
    );
  }
  if (ctx.citas.length) {
    memoria.push(
      `- Citas enseñadas: ${ctx.citas
        .slice(0, 20)
        .map(
          (c) =>
            `${c.ref} = ${c.resumen}${c.hechaAqui ? ' (la reservaste o la moviste en esta conversación)' : ''}`,
        )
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
