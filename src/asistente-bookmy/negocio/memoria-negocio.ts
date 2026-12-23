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
 * búsqueda con cita_ref) si no se usa: después se olvida.
 */
export const VIGENCIA_MOVER_MIN = 20;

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
   * otro cliente elegido o una búsqueda de reserva nueva) o caduca.
   */
  citaAMover: string | null;
  /** hasta cuándo vale citaAMover: la ref a la que se le puso la hora y la hora (ISO) */
  citaAMoverVence: { ref: string; hasta: string } | null;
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
  const { ref, hasta } = valor;
  return typeof ref === 'string' &&
    typeof hasta === 'string' &&
    !Number.isNaN(Date.parse(hasta))
    ? { ref, hasta }
    : null;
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

/** Apunta (o renueva) la intención de mover esta cita: vale VIGENCIA_MOVER_MIN más. */
export function apuntarCitaAMover(
  ctx: MemoriaNegocio,
  ref: string,
  ahora = Date.now(),
): void {
  ctx.citaAMover = ref;
  ctx.citaAMoverVence = {
    ref,
    hasta: new Date(ahora + VIGENCIA_MOVER_MIN * 60_000).toISOString(),
  };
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
  ...'su sus mi mis tu tus este esta estos estas ese esa esos esas aquel aquella ella ellas el ellos la las los lo le les un una unos unas otro otra otros otras hoy manana pasado ayer anteayer semana mes ano proxima proximo siguiente cliente clienta clientes nuestra nuestro vuestra vuestro primera primero segunda segundo ultima ultimo nueva nuevo misma mismo tarde noche manana mediodia dia dias hora horas cual quien alguien nadie todas todos cada que mover cambiar reservar ver buscar hacer confirmar cancelar pasar poner dar anular reprogramar mirar saber esto eso ahi aqui alli antes despues luego pronto tiempo vez momento siempre nunca cita citas reserva reservas turno hueco huecos corte'.split(
    ' ',
  ),
  ...'lunes martes miercoles jueves viernes sabado domingo enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre'.split(
    ' ',
  ),
  ...'her his their my your our the this that these those it them him today tomorrow yesterday next new same client customer someone which who what monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december morning afternoon evening noon week day time a an one another'.split(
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

/** Cuántas palabras de su nombre (de 3 letras o más) salen en el texto. */
function palabrasDelNombre(
  delTexto: Set<string>,
  nombre: string,
  salvo: Set<string>,
): number {
  const suyas = palabrasDe(nombre).filter(
    (p) => p.length >= 3 && !NO_ES_NOMBRE.has(p) && !salvo.has(p),
  );
  return new Set(suyas.filter((p) => delTexto.has(p))).size;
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

/**
 * Los clientes que nombra el texto (users.id), de los que conoce el chat
 * (los enseñados y los de las citas). Si a uno lo nombra más entero que a
 * otro («Ana López» frente a «Ana Martín»), solo ese. No cuentan las
 * palabras de un profesional o un servicio ya vistos ni lo que va detrás
 * de «con».
 */
export function clientesNombrados(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
): number[] {
  if (!texto) return [];
  const conocidos = new Map<number, string>();
  for (const c of ctx.clientes) conocidos.set(c.id, c.nombre);
  for (const c of ctx.citas) {
    if (!conocidos.has(c.clienteId))
      conocidos.set(c.clienteId, c.clienteNombre);
  }
  const delTexto = palabrasQueNombran(texto);
  const salvo = palabrasQueNoSonDeClientes(ctx);
  const puntos = [...conocidos]
    .map(([id, nombre]) => ({
      id,
      n: palabrasDelNombre(delTexto, nombre, salvo),
    }))
    .filter((p) => p.n > 0);
  const mejor = Math.max(0, ...puntos.map((p) => p.n));
  return puntos.filter((p) => p.n === mejor).map((p) => p.id);
}

/** Dónde suele ir de quién es la cita: «la cita de X», «para X», «mueve a X»… */
const DE_QUIEN: RegExp[] = [
  /\b(?:cita|citas|reserva|reservas|turno|hueco|huecos)\s+(?:de|del|para)\s+(?:(?:la|el|don|dona|senor|senora|sr|sra|srta)\.?\s+)?(\p{L}+)/gu,
  /\bpara\s+(?:(?:la|el|don|dona|senor|senora|sr|sra|srta)\.?\s+)?(\p{L}+)/gu,
  /\b(?:muev\w*|mover\w*|pasa\w*|cambi\w*|reprogram\w*|traslad\w*|adelant\w*|atras\w*|retras\w*)\s+a\s+(?:(?:la|el|don|dona|senor|senora)\s+)?(\p{L}+)/gu,
  /\b(?:appointment|appointments|booking|bookings|slot|slots)\s+(?:of|for)\s+(?:(?:mr|mrs|ms|miss)\.?\s+)?(\p{L}+)/gu,
  /\bfor\s+(?:(?:mr|mrs|ms|miss)\.?\s+)?(\p{L}+)/gu,
  /\b(\p{L}+)'s\s+(?:appointment|booking)/gu,
];

/**
 * ¿Habla de la cita de alguien que el chat no conoce («mueve la cita de
 * Bea», «huecos para Bea»)? No cuenta lo que es de un cliente conocido,
 * de un profesional o un servicio ya vistos, ni los días o las horas.
 */
export function nombraAOtraPersona(
  ctx: MemoriaNegocio,
  texto: string | null | undefined,
): boolean {
  if (!texto) return false;
  const t = normalizarClave(texto);
  const conocidas = palabrasQueNoSonDeClientes(ctx);
  for (const c of ctx.clientes) {
    for (const p of palabrasDe(c.nombre)) conocidas.add(p);
  }
  for (const c of ctx.citas) {
    for (const p of palabrasDe(c.clienteNombre)) conocidas.add(p);
  }
  return DE_QUIEN.some((patron) =>
    [...t.matchAll(patron)].some((m) => {
      const p = m[1] ?? '';
      return p.length >= 3 && !NO_ES_PERSONA.has(p) && !conocidas.has(p);
    }),
  );
}

/** Hacia dónde: «al martes», «a las 12», «para el lunes», «a mañana». */
const DESTINO = String.raw`(?:\ba\s+las?\b|\bal\b|\bpara\s+(?:el|la|las|manana|pasado)\b|\ba\s+(?:manana|pasado|otro|otra)\b|\bto\b)`;

/**
 * Formas de pedir que se mueva una cita (sin tildes), en español y en
 * inglés. «Adelante» (dar paso) no es adelantar ni «retraso» (el nombre)
 * es retrasar.
 */
const PIDE_MOVER: RegExp[] = [
  /\bmuev\w*/,
  /\bmover\w*/,
  /\bmov(?:amos|emos)\b/,
  /\breprogram\w*/,
  /\btraslad\w*/,
  /\badelant(?:a|as|an|ar|es|en|emos|amos|ad|ala|alo|alas|alos|arla|arlo|arlas|arlos|asela|aselo)\b/,
  /\b(?:re|a)tras(?:a|as|an|ar|e|es|en|emos|amos|ad|ala|alo|alas|alos|arla|arlo|arlas|arlos|asela|aselo)\b/,
  /\bpospon\w*/,
  /\bapla[zc]\w*/,
  /\bcambi\w*\b[^.?!;]{0,40}\b(?:cita|hora|dia|fecha|reserva|turno)\b/,
  new RegExp(String.raw`\bcambi\w*\b[^.?!;]{0,30}${DESTINO}`),
  new RegExp(
    String.raw`\bpas(?:a|ar|ad)(?:se)?l[ao]s?\b[^.?!;]{0,40}${DESTINO}`,
  ),
  /\bpas(?:a|ar|amos|emos)\b[^.?!;]{0,30}\b(?:cita|reserva)\b/,
  /\bmov(?:e|es|ed|ing)\b/,
  /\breschedul\w*/,
  /\bpostpon\w*/,
  /\bpush\b[^.?!;]{0,20}\bback\b/,
  /\bbring\b[^.?!;]{0,20}\bforward\b/,
  /\bchang\w*\b[^.?!;]{0,30}\b(?:time|date|day|hour|appointment|booking)\b/,
];

/** Lo que niega lo que viene detrás en la misma frase. */
const NIEGA = /\b(?:no|nunca|ni|don'?t|do not|not|never)\b/;

/**
 * ¿Pide el mensaje mover (cambiar de hora o de día) una cita? «Mueve la
 * cita de Elena al martes», «pásala al jueves», «reprograma…»,
 * «adelántala», «move it to Friday», «reschedule…». No cuenta lo negado
 * en su frase («no la muevas»); «No, no quiero una reserva nueva. Quiero
 * moverla» sí pide moverla.
 */
export function pideMoverCita(texto: string | null | undefined): boolean {
  if (!texto) return false;
  const frases = normalizarClave(texto).split(
    /[.,;:!?¿¡\n]+|\b(?:pero|sino|but)\b/,
  );
  return frases.some((frase) =>
    PIDE_MOVER.some((p) => {
      const m = p.exec(frase);
      return !!m && !NIEGA.test(frase.slice(0, m.index));
    }),
  );
}

/** Cómo rechaza cada tipo de propuesta (sin tildes). */
const RECHAZA: Record<TipoPropuestaNegocio, RegExp[]> = {
  RESERVA: [
    /\bno\b[^.?!;]{0,12}\b(?:quiero|queria|necesito|hace falta|es|era|hagas|hagamos)\b[^.?!;]{0,20}\b(?:reserv\w*|cita nueva)/,
    /\bno\s+(?:la\s+|lo\s+|le\s+|les\s+)?reserves\b/,
    /\b(?:don'?t|do not)\s+(?:want|need)\b[^.?!;]{0,20}\b(?:booking|appointment)\b/,
    /\b(?:don'?t|do not)\s+book\b/,
    /\bnot\s+a\s+new\s+(?:booking|appointment)\b/,
  ],
  CAMBIO: [
    /\bno\b[^.?!;]{0,12}\b(?:quiero|queria|necesito|hace falta|hagas)\b[^.?!;]{0,12}\b(?:mover\w*|cambiar\w*)/,
    /\bno\s+(?:la|lo)\s+(?:muevas|cambies)\b/,
    /\b(?:don'?t|do not)\s+(?:want\s+to\s+)?(?:move|reschedule)\b/,
  ],
  CANCELACION: [
    /\bno\b[^.?!;]{0,12}\b(?:quiero|queria|necesito|hace falta)\b[^.?!;]{0,12}\b(?:cancelar\w*|anular\w*)/,
    /\bno\s+(?:la|lo)\s+(?:canceles|anules)\b/,
    /\b(?:don'?t|do not)\s+(?:want\s+to\s+)?cancel\b/,
  ],
  ALTA_CLIENTE: [
    /\bno\b[^.?!;]{0,12}\b(?:quiero|queria|necesito|hace falta)\b[^.?!;]{0,12}\bdar\w* de alta\b/,
    /\bno\s+(?:la|lo|le)\s+des\s+de\s+alta\b/,
    /\b(?:don'?t|do not)\s+(?:want\s+to\s+)?(?:register|sign\s+up)\b/,
  ],
};

/**
 * ¿Rechaza la propuesta pendiente de ese tipo? «No, no quiero una reserva
 * nueva», «no la muevas», «olvida la reserva». Un «no» suelto no: puede
 * contestar a otra pregunta (¿añado una nota?).
 */
export function rechazaLaPropuesta(
  texto: string | null | undefined,
  tipo: TipoPropuestaNegocio,
): boolean {
  if (!texto) return false;
  const t = normalizarClave(texto);
  return (
    RECHAZA[tipo].some((p) => p.test(t)) ||
    /\b(?:olvida|descarta)(?:la|lo)?\b[^.?!;]{0,15}\b(?:propuesta|reserva|cambio|cancelacion|alta)\b/.test(
      t,
    )
  );
}

/**
 * Las citas de las que habla un mensaje que pide moverlas: de las que
 * enseñó la agenda en este turno o en el anterior y entonces se podían
 * mover, las del cliente que nombra. Si nombra a alguien que el chat no
 * conoce, ninguna. Si no nombra a nadie, las de la última agenda de un
 * cliente (si es de entonces); si tampoco, todas. clienteId: de quién
 * habla, si se sabe.
 */
export function citasQuePideMover(
  ctx: MemoriaNegocio,
  mensaje: string,
  turno: number,
): {
  citas: CitaRecordada[];
  clienteId: number | null;
  nombrados: number[];
  otraPersona: boolean;
} {
  const recientes = ctx.citas.filter(
    (c) =>
      c.modificable === true &&
      typeof c.turno === 'number' &&
      c.turno >= turno - 1,
  );
  const unico = (citas: CitaRecordada[]) => {
    const de = [...new Set(citas.map((c) => c.clienteId))];
    return de.length === 1 ? de[0] : null;
  };
  const nombrados = clientesNombrados(ctx, mensaje);
  if (nombrados.length) {
    const citas = recientes.filter((c) => nombrados.includes(c.clienteId));
    return {
      citas,
      clienteId: nombrados.length === 1 ? nombrados[0] : unico(citas),
      nombrados,
      otraPersona: false,
    };
  }
  if (nombraAOtraPersona(ctx, mensaje)) {
    return { citas: [], clienteId: null, nombrados, otraPersona: true };
  }
  const agenda = ctx.agendaDeCliente;
  const suya = agenda && agenda.turno >= turno - 1 ? agenda.clienteId : null;
  const citas =
    suya != null ? recientes.filter((c) => c.clienteId === suya) : recientes;
  return {
    citas,
    clienteId: suya ?? unico(citas),
    nombrados,
    otraPersona: false,
  };
}

/**
 * Si el mensaje nombra a otro cliente que el de la cita que quería mover
 * (o a alguien que el chat no conoce), esa intención se olvida. Devuelve
 * la que sigue viva, o null.
 */
function moverSiSigueSiendoSuya(
  ctx: MemoriaNegocio,
  mensaje: string | null | undefined,
  ahora: number,
): string | null {
  const vigente = citaAMoverVigente(ctx, ahora);
  if (!vigente || !mensaje) return vigente;
  const nombrados = clientesNombrados(ctx, mensaje);
  if (!nombrados.length && !nombraAOtraPersona(ctx, mensaje)) return vigente;
  const suya = ctx.citas.find((c) => c.ref === vigente)?.clienteId;
  if (suya != null && nombrados.includes(suya)) return vigente;
  olvidarCitaAMover(ctx);
  return null;
}

/**
 * Pide con palabras mover una cita y la agenda de este turno o del
 * anterior dejó una sola que encaja: queda apuntada como con el botón
 * Mover (la misma caducidad). Si ya quería mover otra, solo cambia si el
 * mensaje nombra a su cliente; si nombra a otros, la de antes se olvida.
 * Devuelve la ref apuntada, o null.
 */
export function apuntarMoverPorPalabras(
  ctx: MemoriaNegocio,
  mensaje: string | null | undefined,
  turno: number,
  ahora = Date.now(),
): string | null {
  if (!mensaje || !pideMoverCita(mensaje)) return null;
  const vigente = moverSiSigueSiendoSuya(ctx, mensaje, ahora);
  const { citas, nombrados } = citasQuePideMover(ctx, mensaje, turno);
  if (citas.length !== 1) return null;
  const ref = citas[0].ref;
  if (vigente && vigente !== ref && nombrados.length === 0) return null;
  apuntarCitaAMover(ctx, ref, ahora);
  return ref;
}

/** Para qué es una búsqueda de huecos sin cita_ref ni reserva_nueva. */
export type HuecosSinCitaRef =
  /** para mover esta cita (porElMensaje: la eligió el mensaje, no el botón) */
  | { mover: string; porElMensaje: boolean }
  /** pide mover una cita, pero puede ser más de una: hay que preguntar cuál */
  | { cual: CitaRecordada[] }
  /** reserva nueva (pidioMover: el mensaje pedía mover una cita sin saber cuál) */
  | { pidioMover: { clienteId: number | null } | null };

/**
 * buscar_huecos sin cita_ref ni reserva_nueva: ¿mueve una cita o es una
 * reserva nueva? Como el botón Mover, pero leyendo el mensaje. La cita
 * que apuntó este mismo mensaje (provisional) se decide otra vez con lo
 * que se ha visto después en el turno.
 */
export function huecosSinCitaRef(
  ctx: MemoriaNegocio,
  p: {
    mensaje: string | null | undefined;
    turno: number;
    provisional?: string | null;
    ahora?: number;
  },
): HuecosSinCitaRef {
  const ahora = p.ahora ?? Date.now();
  const vigente = moverSiSigueSiendoSuya(ctx, p.mensaje, ahora);
  if (!p.mensaje || !pideMoverCita(p.mensaje)) {
    return vigente
      ? { mover: vigente, porElMensaje: false }
      : { pidioMover: null };
  }
  const { citas, clienteId, nombrados } = citasQuePideMover(
    ctx,
    p.mensaje,
    p.turno,
  );
  const firme = vigente && vigente !== p.provisional ? vigente : null;
  if (citas.length === 1) {
    const una = citas[0];
    /* Ya quería mover otra (el botón Mover) y no nombra a nadie: ¿cuál? */
    const otra =
      firme && firme !== una.ref && nombrados.length === 0
        ? ctx.citas.find((c) => c.ref === firme)
        : undefined;
    if (otra) return { cual: [otra, una] };
    apuntarCitaAMover(ctx, una.ref, ahora);
    return { mover: una.ref, porElMensaje: una.ref !== firme };
  }
  if (citas.length > 1) {
    if (firme && citas.some((c) => c.ref === firme)) {
      return { mover: firme, porElMensaje: false };
    }
    return { cual: citas };
  }
  if (vigente) return { mover: vigente, porElMensaje: vigente !== firme };
  return { pidioMover: { clienteId } };
}

/** ¿Salió en una búsqueda, se eligió o se dio de alta en este turno o en el anterior? */
export function clienteReciente(
  c: Pick<ClienteRecordado, 'turno'>,
  turno: number,
): boolean {
  return typeof c.turno === 'number' && c.turno >= turno - 1;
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
    memoria.push(
      d.turno == null || clienteReciente(foco, d.turno)
        ? `- Cliente de esta conversación: ${quien}.`
        : `- Último cliente elegido (de hace varios mensajes): ${quien}. Si ahora te habla de otro cliente, no es este: búscalo.`,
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
      `- Quiere mover la cita ${ctx.citaAMover}${de}: si no te ha dicho el nuevo día y la hora, pregúntaselos; luego busca con buscar_huecos y cita_ref ${ctx.citaAMover}, con la fecha, la hora_preferida y el profesional_id que pida. Mientras siga pendiente, buscar_huecos sin cita_ref la usa sola. Si ahora pide otra cosa (una reserva nueva), busca con reserva_nueva: true.`,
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
