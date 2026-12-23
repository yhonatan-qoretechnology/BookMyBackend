import { Injectable, Logger } from '@nestjs/common';
import { AppointmentStatus, ClientState, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ClienteEnTarjeta,
  TarjetaCancelada,
  TarjetaCitas,
  TarjetaConfirmada,
  TarjetaHuecos,
  TarjetaResumen,
  TramoGuardado,
} from '../asistente-bookmy.tipos';
import {
  duracionLegible,
  estadoDeCita,
  fechaLarga,
  fechaRelativa,
  formatearPrecio,
  Idioma,
  recortar,
} from '../logica/formato';
import { normalizarClave, resumenSemanal } from '../logica/horario';
import { elegirHuecos } from '../logica/huecos';
import { TipoPropuestaNegocio } from '../logica/negocio/consentimiento-negocio';
import {
  diaEnZona,
  diasEntre,
  hhmm,
  horaLocalAInstante,
  minutosDeHHmm,
  minutosEnZona,
  resolverFecha,
  sumarDias,
} from '../logica/tiempo';
import { AgendaAsistenteService } from '../servicios/agenda.service';
import {
  RELACION_RESERVABLE,
  Tarifa,
  tarifaBase,
  traducir,
} from '../servicios/catalogo.service';
import { ESTADOS_ANULADOS } from '../servicios/perfil.service';
import {
  AccionesNegocioService,
  CoincidenciaContacto,
  datoQueCoincide,
  ESTADOS_QUE_SE_CAMBIAN,
  textoCuentaNoCliente,
} from './acciones-negocio.service';
import {
  carteraDelAlcance,
  citasDelAlcance,
  profesionalesDelAlcance,
  sedeDelAlcance,
  textoSedeAjena,
} from './alcance-negocio';
import {
  AlcanceNegocio,
  SesionNegocio,
  TarjetaAltaCliente,
  TarjetaCambiada,
  TarjetaCambio,
  TarjetaClienteCreado,
  TarjetaClientes,
  TarjetaNegocio,
} from './asistente-negocio.tipos';
import { NOMBRES_HERRAMIENTAS_NEGOCIO } from './herramientas-negocio';
import {
  apuntarCitaAMover,
  apuntarMoverPedido,
  CandidatasAMover,
  candidatasAMover,
  citaAMoverDelTurno,
  citaAMoverPorBusqueda,
  CitaRecordada,
  ClienteRecordado,
  clienteEnFoco,
  clientesMencionados,
  clientesNombrados,
  DatosDeCita,
  hablaDeUnTercero,
  hayOtroClienteDespues,
  HuecoNegocio,
  llamaPorOtro,
  MemoriaNegocio,
  MoverPedido,
  moverPedidoVigente,
  nombraA,
  nombraAOtraPersona,
  nombreEntreComillas,
  noQuiereMoverla,
  olvidarCitaAMover,
  olvidarMoverPedido,
  OtraCitaDelCliente,
  personasDelMensaje,
  pideMoverCita,
  pideMoverEnContexto,
  pideReservaNueva,
  PropuestaNegocio,
  propuestaVigente,
  recordarCliente,
  recordarProfesional,
  recordarServicio,
  siguienteRefNegocio,
  VIGENCIA_PROPUESTA_NEGOCIO_MIN,
  zonaPrincipal,
} from './memoria-negocio';
import {
  contactoEnmascarado,
  emailCompleto,
  soloDigitos,
  telefonoCompleto,
} from './privacidad-negocio';
import { telefonoParaGuardar } from './telefono-negocio';
import {
  avisoAltaCliente,
  pagoEnElLocal,
  textoClienteCreado,
  tituloClientes,
} from './prompt-negocio';
import { fechaDeLaCitaAlDia } from './textos-fijos-negocio';

/** Clientes que devuelve una búsqueda como mucho. */
const MAX_CLIENTES_BUSQUEDA = 8;
/** Huecos que se enseñan como mucho. */
const MAX_HUECOS = 6;
/** Horas libres de un día que se piden a la agenda (para contar las que no salen). */
const MAX_HORAS_DEL_DIA = 200;
/** Días de agenda que se miran como mucho de una vez. */
const MAX_DIAS_AGENDA = 14;
/** Citas de agenda que se enseñan como mucho de una vez. */
const MAX_CITAS_AGENDA = 40;
/** Otras citas próximas del cliente que se avisan en una reserva, como mucho. */
const MAX_OTRAS_CITAS = 3;
/** Días por delante en los que se miran sus otras citas. */
const DIAS_OTRAS_CITAS = 30;
/** Servicios que devuelve una búsqueda como mucho. */
const MAX_SERVICIOS = 12;
/** Cómo se llaman aquí las herramientas que nombran los textos de la agenda. */
const HERRAMIENTAS_PARA_LA_AGENDA = {
  verSede: 'ver_negocio',
  buscarServicios: 'buscar_servicio',
} as const;

/** Lo que necesita cada herramienta del negocio en un turno. */
export interface TurnoHerramientasNegocio {
  ctx: MemoriaNegocio;
  sesion: SesionNegocio;
  conversacionId: string;
  turno: number;
  /**
   * idioma de las tarjetas y de los nombres de los servicios: el del
   * turno (en el que escribe o venía escribiendo; si no, el de su cuenta)
   */
  idioma: Idioma;
  /** la propuesta que confirmó con el botón en este turno */
  confirmadaConBoton: string | null;
  /**
   * La propuesta a la que dijo un «sí» claro por escrito en este turno,
   * justo después de su tarjeta (esSoloUnSiNegocio). Sin esto ni el
   * botón, confirmar no se ejecuta.
   */
  siClaroPara: string | null;
  /** el servidor pidió corregir un texto: confirmar no se ejecuta (salvo el botón) */
  enRevision: boolean;
  /** guarda ya la memoria del chat, sin esperar al final del turno */
  guardarContexto: () => Promise<void>;
  /**
   * Lo que escribió en este turno (null si tocó un botón; sin él, las
   * herramientas no miran el mensaje): a quién nombra y si pide mover
   * (solo como pista: la cita a mover nunca sale de las palabras).
   */
  mensaje?: string | null;
  /**
   * Los cliente_ref a los que la agenda ya les quitó el filtro en este
   * turno (el mensaje preguntaba por la agenda en general): si vuelve a
   * pedir la de ese cliente, se respeta.
   */
  agendaSinFiltro?: string[];
}

/** Lo que algo ejecutó de verdad (para el filtro de afirmaciones). */
export interface EjecutadaEnElTurno {
  tipo: TipoPropuestaNegocio;
  clienteNombre: string | null;
}

export interface ResultadoNegocio {
  /** lo que lee el modelo (JSON): nombres, contactos enmascarados y referencias */
  datos: Record<string, unknown>;
  tarjetas: TarjetaNegocio[];
  /** una línea para la auditoría (sin contactos) */
  resumen: string;
  citasCreadas?: number;
  ejecutada?: EjecutadaEnElTurno;
  /** confirmar no creó nada porque el cliente ya existía (no es un fallo) */
  yaExistia?: boolean;
}

const num = (v: unknown): number | null => {
  const n =
    typeof v === 'number'
      ? v
      : typeof v === 'string' && v.trim()
        ? Number(v)
        : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : null;
};
const str = (v: unknown, max = 200): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const error = (mensaje: string, resumen = mensaje): ResultadoNegocio => ({
  datos: { error: mensaje },
  tarjetas: [],
  resumen,
});

/** Una sede_id que no es de su alcance: el error, con las que sí valen. */
function sedeIncorrecta(a: AlcanceNegocio): string {
  const una = a.sedes.length === 1;
  return `${textoSedeAjena(a)} ${una ? 'Su sede' : 'Sus sedes'}: ${a.sedes
    .map((s) => `${nombreEntreComillas(s.nombre)} = sede_id ${s.id}`)
    .join('; ')}. ${una ? 'Usa ese sede_id.' : 'Usa uno de esos sede_id.'}`;
}

/**
 * El admin de sede solo ve su sede: lo que le dan las herramientas es de
 * ella y de las otras no sabe nada. Sin esto, «no hay citas» o «el negocio
 * tiene una sede» suenan al negocio entero. Para el dueño, nada.
 */
function soloSuSede(a: AlcanceNegocio): string {
  if (a.sedeFija == null) return '';
  const suya = sedeDelAlcance(a, a.sedeFija);
  return `Solo ves tu sede${suya ? ` ${nombreEntreComillas(suya.nombre)}` : ''}: de las otras sedes del negocio no sabes nada. No digas que no hay nada en ellas ni cuántas sedes tiene el negocio; si te preguntan por otra, di que desde aquí solo ves la tuya.`;
}

/**
 * Tras el error de una cita que no se puede cancelar ni mover: si no era
 * la que pedían (otro día u otra hora), que busque la buena en su día.
 */
const MIRA_SU_DIA =
  'Si te pedían otra cita, mira antes la agenda de su día y usa la cita_ref que salga ahí.';

/** «Corte» = 11; «Tinte» = 12 … (como mucho 15). */
const listaDeIds = (
  lista: Array<{ id: number; nombre: string }>,
  campo: 'servicio_id' | 'profesional_id',
): string =>
  lista
    .slice(0, 15)
    .map((x) => `${nombreEntreComillas(x.nombre)} = ${campo} ${x.id}`)
    .join('; ');

/**
 * Un profesional_id que no es de nadie que pueda gestionar: el error es
 * del id (inventado o de otro sitio), no del profesional.
 */
function profesionalIdIncorrecto(
  id: number,
  validos: Array<{ id: number; nombre: string }>,
  donde: string,
): string {
  return `El profesional_id ${id} no es correcto: no es de ningún profesional que puedas gestionar${donde}. Es un error del id, no del profesional: NO le digas que ese profesional no existe, no trabaja ahí o no está disponible.${
    validos.length
      ? ` Los que valen: ${listaDeIds(validos, 'profesional_id')}. Usa uno de esos (o ninguno, para cualquiera).`
      : ' Saca el profesional_id con ver_negocio o buscar_servicio.'
  }`;
}

/** «su email completo», «su teléfono completo» o los dos. */
const porSuDato = (c: CoincidenciaContacto): string =>
  c === 'ambos'
    ? 'su email y su teléfono completos'
    : c === 'email'
      ? 'su email completo'
      : 'su teléfono completo';

/**
 * Alguien que salió fuera de la cartera por su email o su teléfono
 * enteros: ya tiene cuenta en Bookmy y se puede reservar para él. Nunca
 * «no es cliente» ni ofrecer el alta.
 */
function notaDeFuera(a: AlcanceNegocio, c: CoincidenciaContacto): string {
  return `Salió por ${porSuDato(c)}: ya tiene cuenta en Bookmy, pero aún no tiene citas en ${a.sedeFija != null ? 'tu sede' : 'tu negocio'}. Se puede reservar para él tal cual: NO hace falta darlo de alta (no lo ofrezcas) y no digas que no es cliente.`;
}

/**
 * Un alta de alguien que ya existe: qué dato coincidió y qué pasa con el
 * otro (no se guarda nada de lo escrito). Sin ofrecer el alta.
 */
function notaYaExiste(
  a: AlcanceNegocio,
  c: CoincidenciaContacto,
  deFuera: boolean,
): string {
  const otro =
    c === 'email'
      ? ' El teléfono que te dio no es el suyo: no se guarda.'
      : c === 'telefono'
        ? ' El email que te dio no es el suyo: no se guarda.'
        : '';
  const fuera = deFuera
    ? ` Aún no tiene citas en ${a.sedeFija != null ? 'tu sede' : 'tu negocio'}, pero se puede reservar para él.`
    : '';
  return `Ya existe: hay un cliente en Bookmy con ${datoQueCoincide(c)} (coincide ${c === 'ambos' ? 'el email y el teléfono' : c === 'email' ? 'el email' : 'el teléfono'}).${otro}${fuera} No hace falta darlo de alta: díselo así, con el dato que coincidió, y sigue con él (ya es el cliente de esta conversación).`;
}

/** Un servicio que se puede reservar en una sede de su alcance. */
interface ServicioDeSede {
  sedeId: number;
  sede: string;
  servicioId: number;
  /** en el idioma de las tarjetas */
  nombre: string;
  /** todos sus nombres (uno por traducción): se encuentra en cualquier idioma */
  nombres: string[];
  tarifa: Tarifa;
  /** quién lo hace allí (de los que puede gestionar): id → nombre */
  profesionales: Map<number, string>;
}

const PALABRAS_VACIAS = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'con',
  'para',
  'por',
  'y',
  'e',
  'o',
  'a',
  'al',
  'en',
  'mi',
  'su',
  'the',
  'of',
  'for',
  'with',
  'and',
  'an',
  'to',
]);

const palabrasDe = (texto: string) =>
  normalizarClave(texto)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((p) => p.length >= 2 && !PALABRAS_VACIAS.has(p));

/**
 * ¿Encaja el nombre de un servicio con lo que pidió? Todas sus palabras
 * (sin tildes ni mayúsculas, «cortes» vale por «corte») o, con `alguna`,
 * al menos una de 4 letras o más.
 */
export function encajaServicio(
  pedido: string,
  nombre: string,
  alguna = false,
): boolean {
  const pedidas = palabrasDe(pedido);
  if (pedidas.length === 0) return true;
  const delNombre = palabrasDe(nombre);
  const esta = (p: string) =>
    delNombre.some(
      (n) => n.startsWith(p) || (n.length >= 4 && p.startsWith(n)),
    );
  return alguna
    ? pedidas.some((p) => p.length >= 4 && esta(p))
    : pedidas.every(esta);
}

/**
 * ¿Nombra el mensaje esta sede? Su nombre entero o una palabra suya de 4
 * letras o más que no esté en el nombre de las otras («Playa» en «Demo
 * Playa» frente a «Demo Centro»). Sin tildes ni mayúsculas.
 */
export function nombraLaSede(
  mensaje: string,
  sede: { id: number; nombre: string },
  sedes: Array<{ id: number; nombre: string }>,
): boolean {
  const texto = ` ${palabrasDe(mensaje).join(' ')} `;
  const suyas = palabrasDe(sede.nombre);
  if (suyas.length && texto.includes(` ${suyas.join(' ')} `)) return true;
  const deOtras = new Set(
    sedes.filter((s) => s.id !== sede.id).flatMap((s) => palabrasDe(s.nombre)),
  );
  return suyas.some(
    (p) => p.length >= 4 && !deOtras.has(p) && texto.includes(` ${p} `),
  );
}

/**
 * Pregunta por las citas de una persona sin nombrarla: «¿y sus citas?»,
 * «¿cuándo viene?», «¿qué tiene mañana?», «¿y la próxima?», «her next
 * one». Un posesivo solo cuenta con «cita», «reserva» o «agenda» («sus
 * horas» no es de nadie). «Quién viene», «cómo viene el día», «la semana
 * que viene» o «la próxima semana» no son de nadie.
 */
const DE_UNA_PERSONA: RegExp[] = [
  /\b(?:su|sus)\s+(?:(?:proxima|proximas|siguiente|siguientes|ultima|ultimas|otra|otras)\s+)?(?:cita|citas|reserva|reservas|agenda|turno|turnos|proxima|proximas|siguiente)\b/,
  /\b(?:ella|ellas)\b/,
  /\b(?:tiene|tendra|tenia)\b/,
  /\bles?\s+(?:toca|tocan|queda|quedan)\b/,
  /(?<!\b(?:quien|quienes|como)\s)(?<!\b(?:semana|mes|ano|finde|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\s+que\s)\b(?:viene|vendra|vuelve|volvera)\b/,
  /\bla\s+(?:proxima|siguiente)\b(?!\s+semana)/,
  /\b(?:she|he|her|his|him|hers)\b/,
  /\bnext\s+one\b/,
];

/**
 * Pregunta por la agenda en general: «¿qué citas hay mañana?», «la
 * agenda», «¿quién viene?», «¿cómo va el día?», «what do we have
 * tomorrow?», «any appointments».
 */
const AGENDA_GENERAL: RegExp[] = [
  /\bque\s+(?:citas|reservas|turnos)\s+(?:hay|habra|quedan|tenemos|tengo|tienen)\b/,
  /\bque\s+(?:hay|habra|tenemos|tengo|queda|quedan)\b/,
  /\b(?:citas|reservas)\s+(?:de|para)\s+(?:hoy|manana|pasado|esta|este|la\s+semana|el\s+(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo))\b/,
  /\b(?:la|mi|nuestra)\s+agenda\b/,
  /\btodas\s+las\s+(?:citas|reservas)\b/,
  /\bquien(?:es)?\s+(?:viene|vienen|hay|tenemos|tengo|toca)\b/,
  /\bcomo\s+(?:va|viene|esta|tenemos|tengo|pinta)\b/,
  /\bcuantas\s+(?:citas|reservas)\s+(?:hay|habra|tenemos|tengo|quedan)\b/,
  /\b(?:hay|tengo|tenemos)\s+(?:citas|reservas|algo|alguna|algun)\b/,
  /\bwhat\s+(?:appointments|bookings)\b/,
  /\bwhat\s+(?:do|did|will)\s+(?:we|i)\s+have\b/,
  /\bwhat\s+have\s+(?:we|i)\s+got\b/,
  /\bwhat(?:'s|\s+is)\s+on\b/,
  /\b(?:today|tomorrow)(?:'s|s)?\s+(?:appointments|bookings|schedule|agenda)\b/,
  /\b(?:the|my|our)\s+(?:schedule|agenda|calendar)\b/,
  /\ball\s+(?:the\s+)?(?:appointments|bookings)\b/,
  /\bany\s+(?:appointments|bookings)\b/,
  /\bwho(?:'s|\s+is|\s+are)?\s+coming\b/,
  /\bhow\s+(?:does|is|do)\s+(?:the\s+day|today|tomorrow|the\s+week|it)\s+(?:look|looking)\b/,
  /\bhow\s+many\s+(?:appointments|bookings)\b/,
];

/** Pregunta por la agenda en general (para quitar el filtro de profesional). */
const DE_LA_AGENDA =
  /\b(?:hay|habra|agenda|todas|todos|tengo|tenemos|sede|sedes|negocio|local|general|there|schedule|everyone|all)\b/;

/**
 * agenda con un cliente que el mensaje no nombra: ¿pregunta por la agenda
 * en general («¿qué citas hay mañana?», «¿quién viene?», «what do we have
 * tomorrow?»)? No si pregunta por las citas de alguien sin nombrarlo
 * («¿y sus citas?», «¿cuándo viene?», «her next one»). Con nada de eso
 * («¿y el jueves?»), sigue siendo de ese cliente.
 */
export function esAgendaGeneral(mensaje: string): boolean {
  const t = normalizarClave(mensaje);
  if (DE_UNA_PERSONA.some((p) => p.test(t))) return false;
  return AGENDA_GENERAL.some((p) => p.test(t));
}

/**
 * agenda con un profesional que el mensaje no nombra: ¿lo pide? No si
 * pregunta por un cliente («¿qué citas tiene Elena?») o por la agenda en
 * general («¿qué citas hay mañana?»). Sin nada de eso («¿y el jueves?»),
 * puede seguir hablando de ese profesional: el filtro se queda.
 */
function profesionalNoPedido(
  ctx: MemoriaNegocio,
  mensaje: string,
  profesional: string,
  deUnCliente: boolean,
): boolean {
  if (nombraA(mensaje, profesional)) return false;
  return (
    deUnCliente ||
    clientesNombrados(ctx, mensaje).length > 0 ||
    nombraAOtraPersona(ctx, mensaje) ||
    DE_LA_AGENDA.test(normalizarClave(mensaje))
  );
}

/** El nombre de un cliente que conoce el chat (de la lista o de sus citas). */
function nombreDeCliente(ctx: MemoriaNegocio, id: number): string | null {
  return (
    ctx.clientes.find((c) => c.id === id)?.nombre ??
    ctx.citas.find((c) => c.clienteId === id)?.clienteNombre ??
    null
  );
}

/** «Ana López» (k1), o solo el nombre si no está en la lista de clientes. */
function clienteConRef(ctx: MemoriaNegocio, id: number): string {
  const k = ctx.clientes.find((c) => c.id === id);
  const nombre = k?.nombre ?? nombreDeCliente(ctx, id) ?? 'otro cliente';
  return `${nombreEntreComillas(nombre)}${k ? ` (${k.ref})` : ''}`;
}

/**
 * Pide mover una cita y buscar_huecos llegó sin cita_ref: el servidor no
 * elige cuál. Las que puede ser (para que pase su cita_ref o pregunte) o,
 * si no conoce ninguna, cómo encontrarlas.
 */
function textoMoverSinCitaRef(
  ctx: MemoriaNegocio,
  c: CandidatasAMover,
): string {
  const nombre =
    c.clientes.length === 1 ? nombreDeCliente(ctx, c.clientes[0]) : null;
  const deQuien = nombre ? ` de ${nombreEntreComillas(nombre)}` : '';
  const empieza = `Te pide mover una cita${deQuien}, pero no me has pasado su cita_ref (no la elijo yo).`;
  const nueva =
    ' Si en realidad es una reserva nueva, busca con reserva_nueva: true.';
  if (c.citas.length) {
    return `${empieza} ${
      c.citas.length === 1 ? 'La que conozco' : 'Las que conozco'
    }: ${c.citas
      .slice(0, 8)
      .map((x) => `${x.ref} = ${nombreEntreComillas(x.resumen, 200)}`)
      .join(
        '; ',
      )}. Si es ${c.citas.length === 1 ? 'esa' : 'una de estas'}, vuelve a llamar a buscar_huecos con su cita_ref${
      c.citas.length > 1 ? '; si puede ser más de una, pregúntale cuál' : ''
    }. Si no es ${c.citas.length === 1 ? 'esa' : 'ninguna'}, mira su agenda (agenda con su cliente_ref, sin fecha).${nueva}`;
  }
  const luego =
    'mira su agenda (agenda con su cliente_ref y SIN fecha) y vuelve a llamar a buscar_huecos con el cita_ref de esa cita.';
  if (c.otraPersona) {
    return `${empieza} Habla de alguien que aún no conozco: si no te ha dicho claro de quién es la cita, pregúntaselo; si te dio su nombre, búscalo con buscar_cliente. Luego ${luego}${nueva}`;
  }
  const k =
    c.clientes.length === 1
      ? ctx.clientes.find((x) => x.id === c.clientes[0])
      : undefined;
  if (k) {
    return `${empieza} Aún no conozco sus citas: mira su agenda con agenda, cliente_ref ${k.ref} y SIN fecha (el día que te dice puede ser el nuevo, no el de la cita), y luego vuelve a llamar a buscar_huecos con el cita_ref de esa cita.${nueva}`;
  }
  if (nombre) {
    return `${empieza} Aún no conozco citas suyas que se puedan mover: búscalo con buscar_cliente, ${luego}${nueva}`;
  }
  return `${empieza} No sé de quién es: pregúntale de quién es la cita; luego búscalo con buscar_cliente, ${luego}${nueva}`;
}

/**
 * El cita_ref es de un cliente y el mensaje nombra a otro (uno solo, que
 * el chat conoce): el error, para que no se mueva ni cancele la cita de
 * otra persona. null si no (o si no hay mensaje), ni si el mensaje habla
 * de un tercero sin nombrarlo («mueve la cita de su hija») o de quien
 * llama por otro («Ha llamado Ana López…»): ahí el nombre que sale puede
 * no ser el de la cita.
 */
function citaDeOtroCliente(
  t: TurnoHerramientasNegocio,
  c: CitaRecordada,
): string | null {
  if (typeof t.mensaje !== 'string') return null;
  const nombrados = clientesMencionados(t.ctx, t.mensaje);
  if (nombrados.length !== 1 || nombrados[0] === c.clienteId) return null;
  if (hablaDeUnTercero(t.mensaje) || llamaPorOtro(t.mensaje)) return null;
  return `La cita ${c.ref} es de ${nombreEntreComillas(c.clienteNombre)}, pero te habla de ${clienteConRef(t.ctx, nombrados[0])}: no cuadra. Si es una cita de ${nombreEntreComillas(nombreDeCliente(t.ctx, nombrados[0]) ?? 'ese cliente')}, mira su agenda (agenda con su cliente_ref y sin fecha) y usa el cita_ref de esa cita; si de verdad es la de ${nombreEntreComillas(c.clienteNombre)}, pregúntale para confirmarlo.`;
}

/** Una cita del alcance que se puede cancelar o mover, lista para enseñar. */
interface CitaParaCambiar {
  id: number;
  sedeId: number;
  serviceId: number;
  profesionalId: number;
  duracion: number;
  inicio: Date;
  dia: string;
  hora: string;
  zona: string;
  datos: DatosDeCita;
  cliente: ClienteEnTarjeta;
}

/**
 * Las herramientas del asistente del negocio. Cada una comprueba el
 * alcance antes de leer o escribir: la sede es de su alcance, el
 * profesional es de una sede de su alcance, la cita es de una sede de su
 * alcance y el cliente es de su cartera, salió por una búsqueda exacta o
 * se dio de alta en este chat. Lo que escribe lo hace AccionesNegocioService,
 * solo desde confirmar.
 */
@Injectable()
export class HerramientasNegocioService {
  private readonly logger = new Logger(HerramientasNegocioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly agenda: AgendaAsistenteService,
    private readonly acciones: AccionesNegocioService,
  ) {}

  async ejecutar(
    nombre: string,
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    /* Solo las del negocio, también si la llamada la pone el servidor. */
    if (!NOMBRES_HERRAMIENTAS_NEGOCIO.has(nombre)) {
      const quien = recortar(nombre, 40);
      return error(
        `La herramienta ${quien} no existe aquí.`,
        `${quien}: rechazada (no es del asistente del negocio)`,
      );
    }
    try {
      switch (nombre) {
        case 'ver_negocio':
          return await this.verNegocio(args, t);
        case 'buscar_servicio':
          return await this.buscarServicio(args, t);
        case 'buscar_cliente':
          return await this.buscarCliente(args, t);
        case 'preparar_alta_cliente':
          return await this.prepararAltaCliente(args, t);
        case 'buscar_huecos':
          return await this.buscarHuecos(args, t);
        case 'agenda':
          return await this.verAgenda(args, t);
        case 'preparar_reserva':
          return await this.prepararReserva(args, t);
        case 'preparar_cancelacion':
          return await this.prepararCancelacion(args, t);
        case 'preparar_cambio':
          return await this.prepararCambio(args, t);
        case 'confirmar':
          return await this.confirmar(args, t);
        default:
          return error(`La herramienta ${nombre} no existe aquí.`);
      }
    } catch (e) {
      /* Solo el tipo y el mensaje recortado: ni la traza ni los datos. */
      this.logger.error(
        `Herramienta del negocio ${nombre} falló: ${e instanceof Error ? `${e.name}: ${recortar(e.message, 200)}` : 'error desconocido'}`,
      );
      return error(
        'No se pudo consultar ahora mismo. Inténtalo de otra forma o más tarde.',
        `${nombre}: error interno`,
      );
    }
  }

  /**
   * El prefijo del país de su empresa («34» para +34), o null si no se
   * sabe: el turno lo usa para enmascarar los teléfonos escritos sin él.
   */
  async prefijoDeLaEmpresa(sesion: SesionNegocio): Promise<string | null> {
    return this.acciones.prefijoDelPais(sesion.alcance.countryId);
  }

  /* ── Alcance ──────────────────────────────────────────────── */

  private async profesionalDelAlcance(
    alcance: AlcanceNegocio,
    profesionalId: number,
  ): Promise<boolean> {
    return !!(await this.profesionalVisible(alcance, profesionalId));
  }

  /** El profesional, si es de los que puede gestionar (con su nombre). */
  private async profesionalVisible(
    alcance: AlcanceNegocio,
    profesionalId: number,
  ): Promise<{ id: number; nombre: string } | null> {
    return this.prisma.profesional.findFirst({
      where: { id: profesionalId, ...profesionalesDelAlcance(alcance) },
      select: { id: true, nombre: true },
    });
  }

  /** Los profesionales activos que puede gestionar en esas sedes (para dar opciones). */
  private profesionalesDeSedes(
    alcance: AlcanceNegocio,
    sedeIds: number[],
  ): Promise<Array<{ id: number; nombre: string; sedeId: number }>> {
    return this.prisma.profesional.findMany({
      where: {
        AND: [
          profesionalesDelAlcance(alcance),
          { state: ClientState.enabled },
          {
            OR: [
              { sedeId: { in: sedeIds } },
              {
                serviceSedeProfesional: { some: { sedeId: { in: sedeIds } } },
              },
            ],
          },
        ],
      },
      orderBy: { nombre: 'asc' },
      take: 20,
      select: { id: true, nombre: true, sedeId: true },
    });
  }

  /**
   * Lo que se puede reservar en esas sedes de su alcance: cada servicio con
   * su tarifa base, todos sus nombres y quién lo hace (solo profesionales
   * que puede gestionar). Ordenado por nombre.
   */
  private async catalogo(
    a: AlcanceNegocio,
    sedeIds: number[],
    idioma: Idioma,
  ): Promise<ServicioDeSede[]> {
    const relaciones = await this.prisma.serviceSedeProfesional.findMany({
      where: {
        AND: [
          RELACION_RESERVABLE,
          {
            sedeId: { in: sedeIds },
            service: { is: { interno: false } },
            profesional: { is: profesionalesDelAlcance(a) },
          },
        ],
      },
      take: 3000,
      select: {
        sedeId: true,
        serviceId: true,
        profesional: { select: { id: true, nombre: true } },
        service: {
          select: {
            translations: { select: { language: true, name: true } },
            prices: {
              select: { amount: true, duration: true, currency: true },
            },
          },
        },
        sede: {
          select: {
            nombre: true,
            empresa: { select: { country: { select: { moneda: true } } } },
          },
        },
      },
    });

    const grupos = new Map<string, ServicioDeSede>();
    for (const r of relaciones) {
      if (!r.profesional) continue;
      const clave = `${r.sedeId}-${r.serviceId}`;
      let g = grupos.get(clave);
      if (!g) {
        const { base } = tarifaBase(
          r.service.prices,
          r.sede.empresa?.country?.moneda ?? 'EUR',
        );
        if (!base) continue;
        g = {
          sedeId: r.sedeId,
          sede: r.sede.nombre,
          servicioId: r.serviceId,
          nombre: traducir(r.service.translations, idioma).nombre,
          nombres: [
            ...new Set(
              r.service.translations
                .map((x) => x.name?.trim())
                .filter((n): n is string => !!n),
            ),
          ],
          tarifa: base,
          profesionales: new Map(),
        };
        grupos.set(clave, g);
      }
      g.profesionales.set(r.profesional.id, r.profesional.nombre);
    }
    return [...grupos.values()].sort(
      (x, y) => x.nombre.localeCompare(y.nombre) || x.sedeId - y.sedeId,
    );
  }

  private expira(): string {
    return new Date(
      Date.now() + VIGENCIA_PROPUESTA_NEGOCIO_MIN * 60_000,
    ).toISOString();
  }

  /* ── Negocio y servicios ──────────────────────────────────── */

  private async verNegocio(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const pedida = num(args.sede_id);
    if (pedida != null && !sedeDelAlcance(a, pedida)) {
      return error(
        sedeIncorrecta(a),
        `ver_negocio: sede ${pedida} fuera del alcance`,
      );
    }
    const ids = pedida != null ? [pedida] : a.sedes.map((s) => s.id);
    const [sedes, profesionales] = await Promise.all([
      this.prisma.sede.findMany({
        where: { id: { in: ids } },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          nombre: true,
          direccion: true,
          horario: true,
          HorarioSede: {
            select: {
              diaSemana: true,
              horaApertura: true,
              horaCierre: true,
              activo: true,
            },
          },
        },
      }),
      this.prisma.profesional.findMany({
        where: {
          AND: [
            profesionalesDelAlcance(a),
            { state: ClientState.enabled },
            {
              OR: [
                { sedeId: { in: ids } },
                { serviceSedeProfesional: { some: { sedeId: { in: ids } } } },
              ],
            },
          ],
        },
        orderBy: { nombre: 'asc' },
        take: 40,
        select: {
          id: true,
          nombre: true,
          sedeId: true,
          _count: {
            select: {
              serviceSedeProfesional: {
                where: {
                  sedeId: { in: ids },
                  service: { is: { interno: false } },
                },
              },
            },
          },
        },
      }),
    ]);
    const nombreSede = (id: number) => sedeDelAlcance(a, id)?.nombre ?? null;
    /* Sus ids, para los turnos siguientes (que no los invente). */
    for (const p of profesionales) {
      recordarProfesional(t.ctx, {
        id: p.id,
        nombre: p.nombre,
        sedeId: sedeDelAlcance(a, p.sedeId) ? p.sedeId : null,
      });
    }
    return {
      datos: {
        negocio: a.empresa,
        sedes: sedes.map((s) => ({
          sede_id: s.id,
          nombre: s.nombre,
          direccion: s.direccion ?? null,
          horario: resumenSemanal(s.HorarioSede, s.horario, t.idioma),
          huso: sedeDelAlcance(a, s.id)?.zona ?? null,
        })),
        profesionales: profesionales.map((p) => ({
          profesional_id: p.id,
          nombre: p.nombre,
          sede: nombreSede(p.sedeId),
          servicios: p._count.serviceSedeProfesional,
        })),
        ...(a.sedeFija != null ? { nota: soloSuSede(a) } : {}),
      },
      tarjetas: [],
      resumen: `ver_negocio: ${sedes.length} sedes, ${profesionales.length} profesionales`,
    };
  }

  private async buscarServicio(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const texto = str(args.texto, 80);
    if (!texto) return error('Falta texto: qué servicio busca.');
    const a = t.sesion.alcance;
    const pedida = num(args.sede_id);
    if (pedida != null && !sedeDelAlcance(a, pedida)) {
      return error(
        sedeIncorrecta(a),
        `buscar_servicio: sede ${pedida} fuera del alcance`,
      );
    }
    const ids = pedida != null ? [pedida] : a.sedes.map((s) => s.id);
    const todos = await this.catalogo(a, ids, t.idioma);
    /* Con cualquiera de sus nombres: «pedicure» encuentra «Pedicura spa»
       por su traducción («Spa pedicure»). */
    const encaja = (g: ServicioDeSede, alguna = false) =>
      [g.nombre, ...g.nombres].some((n) => encajaServicio(texto, n, alguna));
    let encajan = todos.filter((g) => encaja(g));
    const parecidos = encajan.length === 0;
    if (parecidos) encajan = todos.filter((g) => encaja(g, true));

    if (encajan.length === 0) {
      const nombres = [...new Set(todos.map((g) => g.nombre))].slice(0, 15);
      return {
        datos: {
          servicios: [],
          hay_en_tus_sedes: nombres,
          nota: nombres.length
            ? `No hay ningún servicio así en tus sedes. Dile cuáles hay (en hay_en_tus_sedes) y pregunta cuál quiere.`
            : 'Tus sedes no tienen ningún servicio que se pueda reservar ahora mismo.',
        },
        tarjetas: [],
        resumen: `buscar_servicio: ninguno (${todos.length} en el alcance)`,
      };
    }
    const elegidos = encajan.slice(0, MAX_SERVICIOS);
    /* Sus ids, para los turnos siguientes (que no los invente). */
    for (const g of elegidos) {
      recordarServicio(t.ctx, {
        id: g.servicioId,
        nombre: g.nombre,
        sedeId: g.sedeId,
      });
      for (const [id, nombre] of g.profesionales) {
        recordarProfesional(t.ctx, { id, nombre, sedeId: g.sedeId });
      }
    }
    return {
      datos: {
        servicios: elegidos.map((g) => ({
          servicio_id: g.servicioId,
          nombre: g.nombre,
          sede_id: g.sedeId,
          sede: g.sede,
          duracion: duracionLegible(g.tarifa.duracion),
          precio: formatearPrecio(g.tarifa.importe, g.tarifa.moneda, t.idioma),
          profesionales: [...g.profesionales].map(([id, n]) => ({
            profesional_id: id,
            nombre: n,
          })),
        })),
        ...(parecidos
          ? {
              nota: 'Ninguno encaja del todo con lo que pidió: estos se parecen. Pregúntale de tú, por ejemplo: «¿Es alguno de estos?».',
            }
          : {}),
      },
      tarjetas: [],
      resumen: `buscar_servicio: ${elegidos.length}${parecidos ? ' parecidos' : ''}`,
    };
  }

  /* ── Clientes ─────────────────────────────────────────────── */

  private async buscarCliente(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const texto = str(args.texto, 100);
    if (!texto || texto.length < 2) {
      return error('Falta el nombre, el email o el teléfono del cliente.');
    }
    const a = t.sesion.alcance;
    const email = emailCompleto(texto);
    const telefono = email ? null : telefonoCompleto(texto);
    const cifras = soloDigitos(texto);
    const pareceTelefono = /^\+?[\d\s().-]+$/.test(texto);
    const palabras = texto
      .split(/\s+/)
      .filter((p) => p.length >= 2)
      .slice(0, 4);

    /* En la cartera, también por trozos (como el listado del panel). */
    const condiciones: Prisma.UsersWhereInput[] = [
      { UserData: { name: { contains: texto, mode: 'insensitive' } } },
      { email: { contains: texto.toLowerCase(), mode: 'insensitive' } },
    ];
    if (palabras.length > 1) {
      condiciones.push({
        AND: palabras.map((p) => ({
          UserData: { name: { contains: p, mode: 'insensitive' } },
        })),
      });
    }
    if (pareceTelefono && cifras.length >= 3) {
      condiciones.push({ UserData: { phone: { contains: cifras } } });
    }
    const ahora = new Date();
    const select = {
      id: true,
      email: true,
      UserData: { select: { name: true, phone: true } },
      _count: {
        select: {
          Appointment: {
            where: {
              ...citasDelAlcance(a),
              estado: { notIn: ESTADOS_ANULADOS },
              horaInicio: { lt: ahora },
            },
          },
        },
      },
    } satisfies Prisma.UsersSelect;
    const deLaCartera = await this.prisma.users.findMany({
      where: { AND: [carteraDelAlcance(a), { OR: condiciones }] },
      orderBy: [{ UserData: { name: 'asc' } }, { id: 'asc' }],
      take: MAX_CLIENTES_BUSQUEDA,
      select,
    });

    /* Fuera de la cartera, solo con el email o el teléfono COMPLETOS y
       exactos (la regla del panel): nunca por trozos ni con comodines
       (un «%» o un «_» del email son letras). El teléfono, por sus
       cifras, con y sin el prefijo del país. */
    let deFuera: (typeof deLaCartera)[number] | null = null;
    let deFueraEnCartera = false;
    let coincide: CoincidenciaContacto | null = null;
    if (email || telefono) {
      const hallado = await this.acciones.usuarioPorContacto({
        email,
        telefono: email ? null : texto,
        countryId: a.countryId,
        soloClientes: true,
      });
      if (hallado && !deLaCartera.some((u) => u.id === hallado.id)) {
        deFuera = await this.prisma.users.findFirst({
          where: { id: hallado.id, role: Role.CLIENT },
          select,
        });
        coincide = hallado.coincide;
      }
      if (deFuera) {
        deFueraEnCartera = await this.acciones.clienteAccesible(t.sesion, {
          id: deFuera.id,
          deFuera: false,
          creadoAqui: false,
        });
      }
    }

    const lista = [
      ...(deFuera ? [{ u: deFuera, fuera: !deFueraEnCartera }] : []),
      ...deLaCartera.map((u) => ({ u, fuera: false })),
    ].slice(0, MAX_CLIENTES_BUSQUEDA);
    const sinNombre = t.idioma === 'en' ? 'No name' : 'Sin nombre';
    const recordados = lista.map(({ u, fuera }) => ({
      c: recordarCliente(t.ctx, {
        id: u.id,
        nombre: u.UserData?.name?.trim() || sinNombre,
        contacto: contactoEnmascarado(u.UserData?.phone, u.email),
        deFuera: fuera,
        creadoAqui: false,
        turno: t.turno,
      }),
      visitas: fuera ? null : u._count.Appointment,
    }));
    if (recordados.length === 1) t.ctx.clienteFoco = recordados[0].c.id;
    const fuera = recordados.filter((r) => r.c.deFuera).length;

    if (recordados.length === 0) {
      return {
        datos: {
          clientes: [],
          nota:
            email || telefono
              ? `Nadie en Bookmy tiene ese ${email ? 'email' : 'teléfono'}. Si es un cliente nuevo, ofrece darlo de alta: necesitas su nombre, su teléfono y su email.`
              : `No hay ningún cliente así en tu cartera. Prueba con su email o su teléfono completos o, si es nuevo, ofrece darlo de alta (nombre, teléfono y email).${a.sedeFija != null ? ` ${soloSuSede(a)}` : ''}`,
        },
        tarjetas: [],
        resumen: 'clientes: ninguno',
      };
    }
    const unoDeFuera =
      recordados.length === 1 && recordados[0].c.deFuera
        ? notaDeFuera(
            t.sesion.alcance,
            coincide ?? (email ? 'email' : 'telefono'),
          )
        : '';
    const tarjeta: TarjetaClientes = {
      tipo: 'clientes',
      titulo: tituloClientes(t.idioma),
      clientes: recordados.map(({ c, visitas }) => ({
        ref: c.ref,
        id: c.id,
        nombre: c.nombre,
        contacto: c.contacto,
        visitas,
        deFuera: c.deFuera,
      })),
    };
    return {
      datos: {
        clientes: recordados.map(({ c, visitas }) => ({
          ref: c.ref,
          nombre: c.nombre,
          contacto: c.contacto,
          visitas,
          de_fuera: c.deFuera,
        })),
        ...(unoDeFuera ? { encontrado_por: coincide ?? null } : {}),
        /* Para el admin de sede, la cartera y las visitas son las de su sede. */
        nota: `${
          recordados.length === 1
            ? `Un cliente: ya es el cliente de esta conversación. Nómbralo y sigue.${unoDeFuera ? ` ${unoDeFuera}` : ''}`
            : 'Varios clientes, enseñados en una tarjeta: pregunta cuál es (sin repetir sus contactos completos).'
        }${a.sedeFija != null ? ` ${soloSuSede(a)}` : ''}`,
      },
      tarjetas: [tarjeta],
      resumen: `clientes: ${recordados.length}${fuera ? ` (${fuera} de fuera, por búsqueda exacta)` : ''}`,
    };
  }

  private async prepararAltaCliente(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const nombre = str(args.nombre, 120)?.replace(/\s+/g, ' ') ?? null;
    const email = emailCompleto(str(args.email, 120));
    /* Como lo guarda el alta a mano del panel: tal cual se escribió. */
    const escrito = str(args.telefono, 40);
    const telefono =
      escrito && telefonoCompleto(escrito)
        ? telefonoParaGuardar(escrito)
        : null;
    const faltan = [
      !nombre || nombre.length < 2 ? 'su nombre' : null,
      !telefono ? 'un teléfono completo (7 cifras o más)' : null,
      !email ? 'un email completo' : null,
    ].filter(Boolean);
    if (faltan.length || !nombre || !email || !telefono) {
      return error(
        `Para darlo de alta falta ${faltan.join(', ')}. Pídeselo.`,
        'alta: faltan datos',
      );
    }
    if (nombre.length > 50) {
      return error(
        'El nombre es demasiado largo (50 caracteres como mucho). Pide uno más corto.',
        'alta: nombre largo',
      );
    }

    /* Si ya hay alguien con ese email o ese teléfono (también el mismo
       número con o sin el prefijo del país), no hay alta. */
    const a = t.sesion.alcance;
    const ya = await this.acciones.usuarioExistente(
      email,
      telefono,
      a.countryId,
    );
    if (ya) {
      if (!ya.esCliente) {
        return error(
          textoCuentaNoCliente(ya.coincide),
          `alta: ${ya.coincide} de una cuenta que no es de cliente`,
        );
      }
      const enCartera = await this.acciones.clienteAccesible(t.sesion, {
        id: ya.id,
        deFuera: false,
        creadoAqui: false,
      });
      const c = recordarCliente(t.ctx, {
        id: ya.id,
        nombre: ya.nombre || nombre,
        contacto: contactoEnmascarado(ya.telefono, ya.email),
        deFuera: !enCartera,
        creadoAqui: false,
        turno: t.turno,
      });
      t.ctx.clienteFoco = c.id;
      return {
        datos: {
          ya_existe: true,
          coincide: ya.coincide,
          cliente: {
            ref: c.ref,
            nombre: c.nombre,
            contacto: c.contacto,
            de_fuera: c.deFuera,
          },
          nota: notaYaExiste(a, ya.coincide, c.deFuera),
        },
        tarjetas: [
          {
            tipo: 'clientes',
            titulo: tituloClientes(t.idioma),
            clientes: [
              {
                ref: c.ref,
                id: c.id,
                nombre: c.nombre,
                contacto: c.contacto,
                visitas: null,
                deFuera: c.deFuera,
              },
            ],
          },
        ],
        resumen: `alta: ya existía el cliente ${c.id} (coincide ${ya.coincide})`,
      };
    }

    const propuesta: PropuestaNegocio = {
      ref: siguienteRefNegocio(t.ctx, 'p'),
      tipo: 'ALTA_CLIENTE',
      turno: t.turno,
      expiraEn: this.expira(),
      clienteId: null,
      clienteNombre: nombre,
      cliente: null,
      alta: { nombre, telefono, email },
    };
    t.ctx.propuesta = propuesta;
    /* Otra cosa: ya no está moviendo una cita. */
    olvidarCitaAMover(t.ctx);
    const tarjeta: TarjetaAltaCliente = {
      tipo: 'alta_cliente',
      propuesta: propuesta.ref,
      nombre,
      telefono,
      email,
      aviso: avisoAltaCliente(t.idioma),
    };
    return {
      datos: {
        propuesta: propuesta.ref,
        nombre,
        contacto: contactoEnmascarado(telefono, email),
        nota: 'Enseñado en una tarjeta con el botón Confirmar y el aviso de que el cliente acepta los términos y la política de privacidad de Bookmy. Pregúntale de tú, por ejemplo: «¿Lo doy de alta?», y espera su respuesta: NO llames a confirmar en esta misma respuesta. No hables de contraseñas: entrará con «¿Olvidaste tu contraseña?».',
      },
      tarjetas: [tarjeta],
      resumen: `propuesta ${propuesta.ref}: alta de un cliente`,
    };
  }

  /* ── Huecos y agenda ──────────────────────────────────────── */

  /**
   * La cita de la memoria, leída otra vez y solo si es de su alcance, está
   * pendiente o confirmada y aún no ha empezado. Si no se puede, el error
   * dice qué cita era (de quién, qué día y a qué hora): así se ve si no es
   * la que pedían («la de mañana a las 10» no es una de septiembre).
   */
  private async citaParaCambiar(
    t: TurnoHerramientasNegocio,
    recordada: CitaRecordada,
  ): Promise<{ cita: CitaParaCambiar } | { error: string }> {
    const a = t.sesion.alcance;
    const c = await this.prisma.appointment.findFirst({
      where: { id: recordada.id, ...citasDelAlcance(a) },
      select: {
        id: true,
        sedeId: true,
        serviceId: true,
        profesionalId: true,
        duracion: true,
        estado: true,
        horaInicio: true,
        userId: true,
        profesional: { select: { nombre: true } },
        service: {
          select: { translations: { select: { language: true, name: true } } },
        },
        sede: { select: { nombre: true } },
        user: {
          select: {
            email: true,
            UserData: { select: { name: true, phone: true } },
          },
        },
      },
    });
    if (!c) {
      return {
        error: `Esa cita ya no está en tu agenda. Era ${nombreEntreComillas(recordada.resumen, 200)}. ${MIRA_SU_DIA}`,
      };
    }
    const zona = sedeDelAlcance(a, c.sedeId)?.zona ?? zonaPrincipal(t.sesion);
    const dia = diaEnZona(c.horaInicio, zona);
    const hora = hhmm(minutosEnZona(c.horaInicio, zona));
    const nombre =
      c.user.UserData?.name?.trim() ||
      (t.idioma === 'en' ? 'No name' : 'Sin nombre');
    const cual = `es la de ${nombreEntreComillas(nombre)} del ${dia} a las ${hora}`;
    if (!ESTADOS_QUE_SE_CAMBIAN.includes(c.estado)) {
      return {
        error: `Esa cita ya no está pendiente ni confirmada: ${cual}. ${MIRA_SU_DIA}`,
      };
    }
    if (c.horaInicio.getTime() <= Date.now()) {
      return {
        error: `Esa cita ya ha empezado o ha pasado: ${cual}. ${MIRA_SU_DIA}`,
      };
    }
    const hoy = diaEnZona(new Date(), zona);
    return {
      cita: {
        id: c.id,
        sedeId: c.sedeId,
        serviceId: c.serviceId,
        profesionalId: c.profesionalId,
        duracion: c.duracion,
        inicio: c.horaInicio,
        dia,
        hora,
        zona,
        datos: {
          servicio: traducir(c.service.translations, t.idioma).nombre,
          sede: c.sede.nombre,
          fecha: fechaRelativa(dia, hoy, t.idioma),
          hora,
          profesional: c.profesional.nombre,
        },
        cliente: {
          id: c.userId,
          nombre,
          contacto: contactoEnmascarado(c.user.UserData?.phone, c.user.email),
        },
      },
    };
  }

  /**
   * Para quién son los huecos de una reserva nueva: el cliente de esta
   * conversación mientras no salga otro (que el mensaje nombre a otra
   * persona, o que después se buscara, se eligiera o se usara otro
   * cliente). Si habla de un tercero sin nombrarlo («para su hermana»,
   * «for her sister»), de nadie, aunque nombre al cliente. Para el
   * encargado de una sede, nunca uno de fuera de ella que el mensaje no
   * nombra. ultimo: el elegido que no se usa (para decirlo).
   */
  private clienteParaHuecos(t: TurnoHerramientasNegocio): {
    cliente: ClienteRecordado | null;
    ultimo: ClienteRecordado | null;
  } {
    const foco = clienteEnFoco(t.ctx);
    if (!foco) return { cliente: null, ultimo: null };
    if (hablaDeUnTercero(t.mensaje)) return { cliente: null, ultimo: foco };
    const { clientes, otraPersona } = personasDelMensaje(t.ctx, t.mensaje);
    if (clientes.includes(foco.id)) return { cliente: foco, ultimo: null };
    if (clientes.length || otraPersona) return { cliente: null, ultimo: null };
    if (t.sesion.alcance.sedeFija != null && foco.deFuera) {
      return { cliente: null, ultimo: foco };
    }
    return hayOtroClienteDespues(t.ctx, foco)
      ? { cliente: null, ultimo: foco }
      : { cliente: foco, ultimo: null };
  }

  /**
   * ¿Esta búsqueda sigue el «muévela» sin cita de hace poco? No si el
   * mensaje habla de otro cliente (o de alguien que el chat no conoce) ni
   * si busca un servicio que no es el de ninguna de esas citas.
   */
  private sigueElPedido(
    t: TurnoHerramientasNegocio,
    pedido: MoverPedido,
    args: Record<string, unknown>,
  ): boolean {
    const personas = personasDelMensaje(t.ctx, t.mensaje);
    if (personas.otraPersona && !personas.clientes.length) return false;
    if (
      personas.clientes.length > 0 &&
      !personas.clientes.some((id) => pedido.clientes.includes(id))
    ) {
      return false;
    }
    const servicioPedido = num(args.servicio_id);
    const delPedido = t.ctx.citas.filter((c) => pedido.citas.includes(c.ref));
    return !(
      servicioPedido != null &&
      delPedido.length > 0 &&
      delPedido.every(
        (c) => c.servicioId != null && c.servicioId !== servicioPedido,
      )
    );
  }

  /**
   * El cliente de una cita que se va a mover o cancelar pasa a ser el de
   * esta conversación (como al elegirlo): se habla de él.
   */
  private enfocarClienteDeCita(
    t: TurnoHerramientasNegocio,
    cita: CitaParaCambiar,
  ): void {
    /* Es de una sede de su alcance: de su cartera (no de fuera). */
    recordarCliente(t.ctx, {
      id: cita.cliente.id,
      nombre: cita.cliente.nombre,
      contacto: cita.cliente.contacto,
      deFuera: false,
      creadoAqui: false,
      turno: t.turno,
    });
    t.ctx.clienteFoco = cita.cliente.id;
  }

  private async buscarHuecos(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const ahora = Date.now();
    const reservaNueva = args.reserva_nueva === true;
    let citaRef = str(args.cita_ref, 8);
    if (reservaNueva && citaRef) {
      return error(
        'O mueves una cita (cita_ref) o buscas para una reserva nueva (reserva_nueva): las dos cosas a la vez, no.',
        'huecos: cita_ref y reserva_nueva a la vez',
      );
    }
    /* La cita que se mueve la elige el modelo con su cita_ref: el servidor
       no la saca de las palabras. Solo la del botón Mover se usa sola, en
       su turno y en el siguiente, y nunca para otro cliente ni para otro
       servicio, ni si dice que no la mueva o pide reservar. La de una
       búsqueda con su cita_ref no se aplica sola: se le pide que la pase.
       Si el mensaje pide mover una cita y la búsqueda no trae cita_ref ni
       reserva_nueva, no se busca: se le dicen las citas que pueden ser. */
    let aplicada = false;
    let pidioMover: { clienteId: number | null } | null = null;
    const conMensaje = typeof t.mensaje === 'string';
    const pideOtra = conMensaje && pideReservaNueva(t.mensaje);
    /* «no la muevas», «déjala», «don't move it»: ya no es moverla */
    const noMover = conMensaje && !pideOtra && noQuiereMoverla(t.mensaje);
    if (noMover) olvidarMoverPedido(t.ctx);
    const pideMover =
      conMensaje &&
      !pideOtra &&
      !noMover &&
      pideMoverEnContexto(t.ctx, t.mensaje, t.turno, ahora);
    /* Un «muévela» de hace poco sin cita sigue («sí», «la del jueves»),
       salvo que ahora hable de otro cliente o busque otro servicio. */
    const moverPedido =
      conMensaje && !pideOtra && !noMover
        ? moverPedidoVigente(t.ctx, t.turno)
        : null;
    const sigueElPedido =
      !!moverPedido && !pideMover && this.sigueElPedido(t, moverPedido, args);
    if (reservaNueva) {
      olvidarCitaAMover(t.ctx);
      if (pideMover || sigueElPedido) {
        const posibles = candidatasAMover(t.ctx, {
          mensaje: t.mensaje,
          turno: t.turno,
          ahora,
        });
        pidioMover = {
          clienteId:
            posibles.clientes.length === 1 ? posibles.clientes[0] : null,
        };
      } else {
        olvidarMoverPedido(t.ctx);
      }
    } else if (!citaRef) {
      const apuntada = citaAMoverDelTurno(t.ctx, t.turno, ahora);
      if (apuntada) {
        const suya = t.ctx.citas.find((c) => c.ref === apuntada);
        const personas = personasDelMensaje(t.ctx, t.mensaje);
        const deOtro =
          personas.otraPersona ||
          personas.clientes.some((id) => id !== suya?.clienteId);
        const servicioPedido = num(args.servicio_id);
        const otroServicio =
          servicioPedido != null &&
          suya?.servicioId != null &&
          servicioPedido !== suya.servicioId;
        if (deOtro || otroServicio || pideOtra || noMover) {
          olvidarCitaAMover(t.ctx);
        } else if (citaAMoverPorBusqueda(t.ctx)) {
          /* La apuntó una búsqueda con su cita_ref, no el botón: no se
             aplica sola. Que la pase (o diga que es una reserva nueva). */
          return error(
            `Hace poco buscaste huecos para mover la cita ${apuntada}${
              suya ? ` (${nombreEntreComillas(suya.resumen, 200)})` : ''
            }, pero esta búsqueda no lleva su cita_ref y no la aplico yo. Si sigue siendo para moverla, vuelve a llamar a buscar_huecos con cita_ref ${apuntada}; si es una reserva nueva, con reserva_nueva: true; si no lo sabes, pregúntaselo.`,
            `huecos: sin cita_ref tras buscar para mover ${apuntada} (no se aplica sola)`,
          );
        } else {
          citaRef = apuntada;
          aplicada = true;
        }
      }
      if (!citaRef && (pideMover || sigueElPedido)) {
        const posibles = candidatasAMover(t.ctx, {
          mensaje: t.mensaje,
          turno: t.turno,
          ahora,
        });
        apuntarMoverPedido(
          t.ctx,
          pideMover || !moverPedido ? t.turno : moverPedido.turno,
          posibles.clientes,
          posibles.citas.map((c) => c.ref),
        );
        return error(
          textoMoverSinCitaRef(t.ctx, posibles),
          `huecos: pide mover una cita sin cita_ref (${
            posibles.citas.length
              ? `posibles ${posibles.citas.map((c) => c.ref).join(', ')}`
              : 'ninguna conocida'
          })`,
        );
      }
    }
    let sedeId = num(args.sede_id);
    let servicioId = num(args.servicio_id);
    let cita: CitaParaCambiar | null = null;
    let deQuien = '';
    /* la reserva nueva pendiente que se descartó al empezar a mover */
    let descartada: string | null = null;
    if (citaRef) {
      const recordada = t.ctx.citas.find((c) => c.ref === citaRef);
      if (!recordada) {
        if (aplicada) olvidarCitaAMover(t.ctx);
        return error(
          aplicada
            ? `La cita ${citaRef} que quería mover ya no está en la lista: mira la agenda otra vez. Si ahora es una reserva nueva, busca con reserva_nueva: true.`
            : 'Esa cita no está en la lista. Usa primero agenda.',
          `huecos: cita ${citaRef} desconocida`,
        );
      }
      /* Un cita_ref de otro cliente que el que nombra el mensaje: no. */
      const deOtro = aplicada ? null : citaDeOtroCliente(t, recordada);
      if (deOtro) {
        return error(
          deOtro,
          `huecos: la cita ${recordada.id} no es del cliente que nombra el mensaje`,
        );
      }
      const leida = await this.citaParaCambiar(t, recordada);
      if ('error' in leida) {
        if (citaRef === t.ctx.citaAMover) olvidarCitaAMover(t.ctx);
        return error(
          aplicada
            ? `La cita ${citaRef} que quería mover ya no se puede mover: ${leida.error} Si ahora es una reserva nueva, busca con reserva_nueva: true.`
            : leida.error,
          `huecos: cita ${recordada.id}: ${leida.error}`,
        );
      }
      cita = leida.cita;
      deQuien = ` (de ${nombreEntreComillas(cita.cliente.nombre)})`;
      /* Mover no cambia el servicio ni la sede: salen de la cita. */
      sedeId = cita.sedeId;
      servicioId = cita.serviceId;
      /* La intención de mover esta cita empieza (o sigue) aquí: con su
         cita_ref, o si el mensaje pide mover, vale en este turno y en el
         siguiente. Aplicada sola a una búsqueda que no pide mover, no se
         renueva: el plazo sigue siendo el del botón Mover (VD-01). La de
         una búsqueda con cita_ref queda como de búsqueda: no se aplicará
         sola a otra búsqueda sin cita_ref (R4M-06). */
      if (!aplicada || pideMover) {
        apuntarCitaAMover(t.ctx, citaRef, ahora, t.turno, !aplicada);
      }
      olvidarMoverPedido(t.ctx);
      /* Se habla de su cliente: pasa a ser el de esta conversación. */
      this.enfocarClienteDeCita(t, cita);
      /* Una reserva nueva pendiente para el mismo cliente ya no es lo que
         quiere: ahora mueve su cita. */
      const pendiente = propuestaVigente(t.ctx, ahora);
      if (
        pendiente?.tipo === 'RESERVA' &&
        pendiente.clienteId === cita.cliente.id
      ) {
        t.ctx.propuesta = null;
        descartada = pendiente.ref;
      }
    }
    if (!sedeId || !servicioId) {
      return error(
        'Faltan sede_id y servicio_id (o el cita_ref de la cita que se mueve). Sácalos de buscar_servicio.',
      );
    }
    const sede = sedeDelAlcance(a, sedeId);
    if (!sede) {
      return error(
        sedeIncorrecta(a),
        `huecos: sede ${sedeId} fuera del alcance`,
      );
    }

    /* El servicio en esa sede, con quien lo hace y puede gestionar, antes
       de mirar la agenda: un servicio_id equivocado (o de otro negocio)
       no llega a la agenda ni se nombra. */
    const deLaSede = await this.catalogo(a, [sede.id], t.idioma);
    const servicio = deLaSede.find((g) => g.servicioId === servicioId);
    if (!servicio && !cita) {
      return error(
        deLaSede.length
          ? `El servicio_id ${servicioId} no es correcto para ${nombreEntreComillas(sede.nombre)} (sede_id ${sede.id}): no es un servicio que se pueda reservar allí. Es un error del id: NO le digas que ese servicio no existe ni que no se puede reservar. Los de esa sede: ${listaDeIds(
              deLaSede.map((g) => ({ id: g.servicioId, nombre: g.nombre })),
              'servicio_id',
            )}. Usa uno de esos o búscalo con buscar_servicio.`
          : `En ${nombreEntreComillas(sede.nombre)} no hay ahora mismo ningún servicio que se pueda reservar.`,
        `huecos: servicio ${servicioId} no se reserva en la sede ${sede.id}`,
      );
    }
    /* Quién puede salir: quien lo hace allí y puede gestionar (y, al
       mover, el profesional que ya tiene la cita). */
    const validos = new Map<number, string>(servicio?.profesionales ?? []);
    if (cita) validos.set(cita.profesionalId, cita.datos.profesional);
    const nombreServicio = servicio?.nombre ?? cita?.datos.servicio ?? '';

    const pedido = num(args.profesional_id);
    if (pedido != null && !validos.has(pedido)) {
      const quien = await this.profesionalVisible(a, pedido);
      const opciones = [...validos].map(([id, nombre]) => ({ id, nombre }));
      return error(
        quien
          ? `${nombreEntreComillas(quien.nombre)} (profesional_id ${quien.id}) no hace ${nombreEntreComillas(nombreServicio)} en ${nombreEntreComillas(sede.nombre)}.${
              opciones.length
                ? ` Lo hacen: ${listaDeIds(opciones, 'profesional_id')}.`
                : ''
            } Díselo así y ofrece otro profesional u otra sede.`
          : profesionalIdIncorrecto(
              pedido,
              opciones,
              ` que haga ${nombreEntreComillas(nombreServicio)} en ${nombreEntreComillas(sede.nombre)}`,
            ),
        `huecos: profesional ${pedido} ${quien ? 'no hace ese servicio en esa sede' : 'fuera del alcance'}`,
      );
    }
    const profesionalId = pedido;

    /* Al mover sin fecha, desde el día de la cita (no desde hoy): «muévela
       a las 13:30» es ese mismo día. */
    const fechaDada = str(args.fecha, 40);
    const fecha = fechaDada ?? cita?.dia ?? null;
    const horaPreferida = str(args.hora_preferida, 5);
    const franja = str(args.franja, 10);
    const soloEseDia = args.solo_ese_dia === true;
    const r = await this.agenda.buscarHuecos({
      sedeId: sede.id,
      servicioId,
      profesionalId,
      profesionalPreferidoId: cita?.profesionalId ?? null,
      fecha,
      soloEseDia,
      horaPreferida,
      franja,
      duracion: cita?.duracion ?? null,
      idioma: t.idioma,
      /* Todas las horas libres de ese día (una por hora): se enseñan
         MAX_HUECOS y con el resto se cuenta cuántas horas quedan. */
      maximo: MAX_HORAS_DEL_DIA,
      /* Solo los que puede gestionar: los que comprobará el Confirmar. */
      profesionalesPermitidos: [...validos.keys()],
      nombresHerramientas: HERRAMIENTAS_PARA_LA_AGENDA,
      /* El negocio reserva desde ahora mismo (la app, con 30 min). */
      antelacionMin: 0,
      /* La cita que se mueve no se ocupa a sí misma. */
      ignorarCitaId: cita?.id ?? null,
    });
    if (!r.ok) return error(r.motivo, `huecos: ${r.motivo}`);
    if (cita && r.servicio.tarifa.duracion !== cita.duracion) {
      return error(
        'El servicio de esa cita ya no tiene una tarifa de esa duración: no se puede mover desde aquí. Que la mueva desde el panel.',
        `huecos: la cita ${cita.id} dura ${cita.duracion} min y el servicio ya no`,
      );
    }

    /* Solo de los que puede gestionar y, de ellos, los más cercanos a la
       hora pedida (la exacta siempre, si está libre) y luego por hora; sin
       hora pedida, repartidos por el día. */
    const preferidaMin = minutosDeHHmm(horaPreferida);
    const huecos = elegirHuecos(
      r.huecos.filter((h) => validos.has(h.profesionalId)),
      {
        preferidaMin: Number.isNaN(preferidaMin) ? null : preferidaMin,
        profesionalPreferidoId: profesionalId ?? cita?.profesionalId ?? null,
        maximo: MAX_HUECOS,
      },
    );
    const hoy = diaEnZona(new Date(), r.zona);

    /* Lo que se ha mirado de verdad: los días, el profesional y la hora. */
    const hasta = sumarDias(r.diaPedido, soloEseDia ? 0 : 13);
    const conQuien =
      profesionalId != null
        ? (validos.get(profesionalId) ?? `el profesional_id ${profesionalId}`)
        : null;
    const textoBuscado = `${
      soloEseDia ? `el ${r.diaPedido}` : `del ${r.diaPedido} al ${hasta}`
    }, ${conQuien ? `con ${conQuien}` : 'con cualquier profesional'}${
      horaPreferida ? `, cerca de las ${horaPreferida}` : ''
    }${franja ? `, por la ${franja}` : ''}`;
    const buscado = {
      desde: r.diaPedido,
      hasta,
      profesional: conQuien ?? 'cualquiera',
      ...(horaPreferida ? { hora_preferida: horaPreferida } : {}),
      ...(franja ? { franja } : {}),
      ...(fechaDada
        ? {}
        : cita
          ? { sin_fecha: true, desde_el_dia_de_la_cita: true }
          : { sin_fecha: true }),
    };
    const sinFecha = fechaDada
      ? ''
      : cita
        ? ` Sin fecha: se buscó desde el día de la cita (${cita.dia}), no desde hoy. Si te dijo otro día, vuelve a buscar con esa fecha.${
            horaPreferida
              ? ''
              : ' Si te dijo una hora, vuelve a buscar con su hora_preferida.'
          }`
        : ` Sin fecha: se buscó desde hoy (${r.diaPedido}).`;
    const avisoMover = aplicada
      ? `Sigue pendiente mover la cita ${citaRef}${deQuien}: esta búsqueda es para moverla (se le aplicó su cita_ref). Si en realidad pide una reserva nueva u otro servicio, vuelve a buscar con reserva_nueva: true. `
      : '';
    const avisoDescartada = descartada
      ? `La reserva nueva ${descartada} que estaba pendiente${deQuien} queda descartada: ahora se mueve su cita. No la nombres como pendiente ni la confirmes. `
      : '';
    /* Dónde y cuándo está ahora la cita que se mueve: su hora de ahora no
       es ninguna de las de la tarjeta. */
    const citaActual = cita
      ? {
          dia: cita.dia,
          dia_texto: cita.datos.fecha,
          hora: cita.hora,
          profesional: cita.datos.profesional,
        }
      : null;
    const ahoraEsta = citaActual
      ? ` Ahora la cita es ${citaActual.dia_texto} (${citaActual.dia}) a las ${citaActual.hora} con ${citaActual.profesional}: esa es su hora de ahora; las horas que enseñes son las nuevas posibles.`
      : '';
    /* Sin profesional pedido, una opción por hora: no es que los demás
       estén ocupados. */
    const unaPorHora =
      profesionalId != null
        ? ''
        : cita
          ? ` Sin profesional pedido: a cada hora sale ${cita.datos.profesional} (el de la cita) si está libre y, si no, otro. Es una opción por hora: a esa hora puede haber otros profesionales libres. No digas que solo hay hueco con uno; si pide otro profesional, busca con su profesional_id.`
          : ' Sin profesional pedido: es una opción por hora (un profesional libre a esa hora); a esa hora puede haber otros libres. No digas que solo hay hueco con uno; si pide otro profesional, busca con su profesional_id.';
    const ignorados =
      cita &&
      ((num(args.servicio_id) != null &&
        num(args.servicio_id) !== cita.serviceId) ||
        (num(args.sede_id) != null && num(args.sede_id) !== cita.sedeId))
        ? ' El servicio_id y el sede_id que pasaste no cuentan: al mover salen de la cita.'
        : '';
    const paraMover = cita
      ? {
          para_mover: citaRef,
          ...(aplicada ? { cita_ref_aplicada: citaRef } : {}),
          cita_actual: citaActual,
          ...(descartada ? { reserva_descartada: descartada } : {}),
        }
      : {};
    /* El servicio buscado, ya conocido: su nombre en el mensaje («hueco
       para manicura») no es una persona. */
    recordarServicio(t.ctx, {
      id: r.servicio.id,
      nombre: r.servicio.nombre,
      sedeId: r.sede.id,
    });
    /* Reserva nueva: para quién son los huecos (el cliente de esta
       conversación mientras no salga otro, nunca otro que el que nombra
       el mensaje). */
    const { cliente: paraCliente, ultimo } = cita
      ? { cliente: null, ultimo: null }
      : this.clienteParaHuecos(t);
    const deQuienMover =
      pidioMover?.clienteId != null
        ? nombreDeCliente(t.ctx, pidioMover.clienteId)
        : null;

    if (!r.dia || huecos.length === 0) {
      t.ctx.huecos = [];
      return {
        datos: {
          huecos: [],
          dia_pedido: r.diaPedido,
          buscado,
          profesionales_del_servicio: [...validos.values()],
          ...paraMover,
          nota: `${avisoDescartada}${avisoMover}${
            soloEseDia
              ? `No queda ningún hueco ${fechaRelativa(r.diaPedido, hoy, t.idioma)} (${r.diaPedido}) para ${r.servicio.nombre} en ${r.sede.nombre}${conQuien ? ` con ${conQuien}` : ''}. Ofrece mirar otro día.`
              : `No hay huecos para ${r.servicio.nombre} en ${r.sede.nombre} ${textoBuscado}. Ofrece otra franja u otro profesional.`
          }${ahoraEsta}${sinFecha}${ignorados}`,
        },
        tarjetas: [],
        resumen: `huecos ${r.servicio.nombre} en ${r.sede.nombre} (${textoBuscado}): ninguno${cita ? ` · para mover la cita ${cita.id}` : ''}`,
      };
    }

    /* Cada hueco sabe para qué es: mover esta cita, o una reserva para el
       cliente de esta conversación (null si no lo hay o es de hace rato).
       El de una búsqueda que pedía mover una cita lo lleva apuntado. */
    const guardados: HuecoNegocio[] = huecos.map((h) => {
      const tr = h.tramos[0];
      return {
        ref: siguienteRefNegocio(t.ctx, 'h'),
        sedeId: r.sede.id,
        sede: r.sede.nombre,
        dia: h.dia,
        hora: hhmm(h.inicioMin),
        profesionalId: h.profesionalId,
        profesional: h.profesional,
        tramo: {
          servicioId: tr.servicioId,
          servicio: r.servicio.nombre,
          profesionalId: h.profesionalId,
          profesional: h.profesional,
          inicio: tr.inicio.toISOString(),
          fin: tr.fin.toISOString(),
          duracion: tr.duracion,
          importe: r.servicio.tarifa.importe,
          moneda: r.servicio.tarifa.moneda,
        },
        citaId: cita?.id ?? null,
        clienteId: paraCliente?.id ?? null,
        ...(pidioMover && !cita ? { pidioMover } : {}),
      };
    });
    t.ctx.huecos = guardados;
    /* Sus ids, para los turnos siguientes (que no los invente). */
    for (const h of guardados) {
      recordarProfesional(t.ctx, {
        id: h.profesionalId,
        nombre: h.profesional,
        sedeId: r.sede.id,
      });
    }

    const diaTexto = fechaRelativa(r.dia, hoy, t.idioma);
    const tarjeta: TarjetaHuecos = {
      tipo: 'huecos',
      titulo: fechaLarga(r.dia, t.idioma),
      fecha: diaTexto,
      sede: r.sede.nombre,
      servicio: r.servicio.nombre,
      huecos: guardados.map((h) => ({
        ref: h.ref,
        hora: h.hora,
        profesional: h.profesional,
        texto:
          t.idioma === 'en'
            ? `${h.hora} with ${h.profesional}`
            : `${h.hora} con ${h.profesional}`,
      })),
    };
    const otroDia =
      r.dia !== r.diaPedido
        ? ` El ${r.diaPedido} no queda hueco: estos son del ${r.dia}.`
        : '';
    /* Cuántas horas libres de ese día no salen (cada hora una vez, no una
       por profesional). Con franja solo se saben las de la franja: del día
       entero no se sabe (null). */
    const horasLibres = new Set(
      r.huecos
        .filter((h) => validos.has(h.profesionalId))
        .map((h) => h.inicioMin),
    ).size;
    const masEnLoBuscado = Math.max(0, horasLibres - guardados.length);
    const masEseDia: number | null = franja ? null : masEnLoBuscado;
    /* Sin hora pedida y con más huecos ese día: lo enseñado va repartido y
       no dice nada de una hora concreta (CA-01). */
    const repartidos =
      !horaPreferida && masEnLoBuscado > 0
        ? ` Sin hora_preferida: estos huecos van repartidos ${franja ? `por la ${franja}` : 'por el día'} y quedan ${masEnLoBuscado} más ${franja ? `por la ${franja}` : 'ese día'}. No se miró ninguna hora en concreto, así que no sirve para decir que una hora no está libre: para negar una hora, busca con esa fecha y su hora_preferida.`
        : '';
    return {
      datos: {
        sede: r.sede.nombre,
        servicio: r.servicio.nombre,
        dia: r.dia,
        dia_texto: diaTexto,
        dia_pedido: r.diaPedido,
        dia_pedido_sin_hueco: r.dia !== r.diaPedido ? r.diaPedido : null,
        buscado,
        huecos: guardados.map((h) => ({
          ref: h.ref,
          hora: h.hora,
          profesional: h.profesional,
          profesional_id: h.profesionalId,
        })),
        mas_huecos_ese_dia: masEseDia,
        ...(franja ? { mas_huecos_en_la_franja: masEnLoBuscado } : {}),
        /* Una opción por hora: a esa hora puede haber otro libre. Solo si
           salieron todas las opciones del día (cada hora con cada
           profesional) se sabe quién no tiene hueco (el filtro lo mira). */
        todas_las_opciones_del_dia: r.libresEseDia <= guardados.length,
        /* Quién hace el servicio allí: «solo Paula tiene hueco» pide haber
           buscado con todos los demás. */
        profesionales_del_servicio: [...validos.values()],
        otros_dias_con_hueco: r.otrosDias.map((d) =>
          fechaRelativa(d, hoy, t.idioma),
        ),
        precio: formatearPrecio(
          r.servicio.tarifa.importe,
          r.servicio.tarifa.moneda,
          t.idioma,
        ),
        duracion: duracionLegible(r.servicio.tarifa.duracion),
        ...paraMover,
        ...(cita
          ? {}
          : {
              para_cliente: paraCliente?.ref ?? null,
              ...(pidioMover ? { pidio_mover_una_cita: true } : {}),
            }),
        nota: cita
          ? `${avisoDescartada}${avisoMover}Huecos para mover la cita ${citaRef}${deQuien} (mismo servicio y misma duración), ${diaTexto} (${r.dia}), enseñados en una tarjeta. Buscado: ${textoBuscado}.${otroDia}${ahoraEsta}${unaPorHora}${repartidos}${sinFecha}${ignorados} Menciona una o dos horas y pregunta cuál prefiere; luego preparar_cambio con cita_ref ${citaRef} y el hueco.`
          : `${
              pidioMover
                ? `Ojo: te pidió mover una cita${deQuienMover ? ` de ${nombreEntreComillas(deQuienMover)}` : ''}, pero esta búsqueda no lleva cita_ref: estos huecos son para una reserva nueva. No digas que son para moverla. Para moverla, mira su agenda (agenda con su cliente_ref) y busca con buscar_huecos y el cita_ref de la cita. `
                : ''
            }Enseñados en una tarjeta: ${diaTexto} (${r.dia}). Buscado: ${textoBuscado}.${otroDia}${unaPorHora}${repartidos}${sinFecha} ${
              paraCliente
                ? `Son para ${nombreEntreComillas(paraCliente.nombre)} (${paraCliente.ref}), el cliente de esta conversación.`
                : ultimo
                  ? `Aún no hay cliente elegido para estos huecos: pregunta para quién es. El último elegido fue ${nombreEntreComillas(ultimo.nombre)} (${ultimo.ref}): no lo des por hecho.`
                  : 'Aún no hay cliente elegido: pregunta para quién es.'
            } ${
              pidioMover
                ? 'Menciona una o dos horas y pregúntale de tú: «¿Quieres mover su cita o hacer una reserva nueva?».'
                : 'Menciona una o dos horas y pregunta cuál prefiere; luego preparar_reserva con el hueco y el cliente.'
            }`,
      },
      tarjetas: [tarjeta],
      resumen: `huecos ${r.servicio.nombre} en ${r.sede.nombre} ${r.dia} (${textoBuscado}): ${guardados.map((h) => h.hora).join(', ')}${cita ? ` · para mover la cita ${cita.id}${aplicada ? ` (cita_ref aplicada sola)` : ''}${descartada ? ` · reserva ${descartada} descartada` : ''}` : pidioMover ? ' · reserva nueva, aunque pedía mover una cita' : ''}`,
    };
  }

  private async verAgenda(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const pedida = num(args.sede_id);
    let una = pedida != null ? sedeDelAlcance(a, pedida) : null;
    if (pedida != null && !una) {
      return error(
        sedeIncorrecta(a),
        `agenda: sede ${pedida} fuera del alcance`,
      );
    }
    const clienteRef = str(args.cliente_ref, 8);
    let cliente = clienteRef
      ? (t.ctx.clientes.find((c) => c.ref === clienteRef) ?? null)
      : null;
    if (clienteRef && !cliente) {
      return error(
        'Ese cliente no está en la lista. Búscalo con buscar_cliente.',
      );
    }
    /* Los filtros que este mensaje no pide no se usan: «¿qué citas hay
       mañana?» no es la agenda de un cliente que no nombra (sea o no el
       de esta conversación) ni la de una sola sede ni la de un
       profesional. «¿Cuándo viene?» o «¿y sus citas?» sí son de él. (Con
       un botón no hay mensaje: se usan tal cual.) */
    const ignorado: { cliente?: string; sede?: string; profesional?: string } =
      {};
    if (t.mensaje) {
      if (cliente) {
        const nombrados = clientesMencionados(t.ctx, t.mensaje);
        if (nombrados.length === 1 && nombrados[0] !== cliente.id) {
          const otro = t.ctx.clientes.find((c) => c.id === nombrados[0]);
          return error(
            `Ese cliente_ref es de ${nombreEntreComillas(cliente.nombre)} (${cliente.ref}), pero te pregunta por ${clienteConRef(t.ctx, nombrados[0])}: ${
              otro
                ? 'usa su cliente_ref.'
                : 'búscalo con buscar_cliente y usa su cliente_ref.'
            }`,
            `agenda: el cliente ${cliente.id} no es el que nombra el mensaje`,
          );
        }
        const yaSinFiltro = t.agendaSinFiltro?.includes(cliente.ref) ?? false;
        if (
          !nombrados.includes(cliente.id) &&
          cliente.turno !== t.turno &&
          !yaSinFiltro &&
          esAgendaGeneral(t.mensaje)
        ) {
          /* Si vuelve a pedirla con su cliente_ref en este turno, se respeta. */
          t.agendaSinFiltro = [...(t.agendaSinFiltro ?? []), cliente.ref];
          ignorado.cliente = cliente.nombre;
          cliente = null;
        }
      }
      if (una && a.sedes.length > 1 && !nombraLaSede(t.mensaje, una, a.sedes)) {
        ignorado.sede = una.nombre;
        una = null;
      }
    }
    const sedes = una ? [una] : a.sedes;
    const zona = sedes[0]?.zona ?? zonaPrincipal(t.sesion);
    const hoy = diaEnZona(new Date(), zona);
    const fechaDada = str(args.fecha, 40);
    const desde = fechaDada ? resolverFecha(fechaDada, hoy) : hoy;
    if (!desde) {
      return error(
        `No entiendo la fecha «${fechaDada}». Usa YYYY-MM-DD, «hoy», «mañana» o un día de la semana.`,
      );
    }
    const hastaDada = str(args.hasta, 40);
    /* Las citas de un cliente sin fecha: los próximos 14 días, no solo hoy. */
    const deUnCliente = !!cliente && !fechaDada && !hastaDada;
    let hasta = hastaDada
      ? resolverFecha(hastaDada, desde)
      : deUnCliente
        ? sumarDias(desde, MAX_DIAS_AGENDA - 1)
        : desde;
    if (!hasta) {
      return error(
        `No entiendo la fecha «${hastaDada}». Usa YYYY-MM-DD, «hoy», «mañana» o un día de la semana.`,
      );
    }
    if (hasta < desde) hasta = desde;
    const recortada = diasEntre(desde, hasta) > MAX_DIAS_AGENDA - 1;
    if (recortada) hasta = sumarDias(desde, MAX_DIAS_AGENDA - 1);

    const profesionalId = num(args.profesional_id);
    let profesional: { id: number; nombre: string } | null = null;
    if (profesionalId != null) {
      profesional = await this.profesionalVisible(a, profesionalId);
      if (!profesional) {
        const opciones = await this.profesionalesDeSedes(
          a,
          sedes.map((s) => s.id),
        );
        return error(
          profesionalIdIncorrecto(
            profesionalId,
            opciones,
            sedes.length === 1
              ? ` en ${nombreEntreComillas(sedes[0].nombre)}`
              : ' en tus sedes',
          ),
          `agenda: profesional ${profesionalId} fuera del alcance`,
        );
      }
      /* «¿Qué citas tiene Elena?» con el profesional que no nombra: las de
         Elena con todos (si no, «no tiene citas» sería solo con uno). */
      if (
        t.mensaje &&
        profesionalNoPedido(t.ctx, t.mensaje, profesional.nombre, !!cliente)
      ) {
        ignorado.profesional = profesional.nombre;
        profesional = null;
      }
    }
    const conCanceladas = args.incluir_canceladas === true;
    const ahora = Date.now();
    /* ¿Pide mover una cita? (antes de apuntar las de esta agenda) */
    const pideMover =
      !!t.mensaje && pideMoverEnContexto(t.ctx, t.mensaje, t.turno, ahora);

    /* proximas: las próximas citas de verdad del cliente (desde ahora,
       pendientes o confirmadas), en todas las sedes de su alcance y con
       todos los profesionales: sin los filtros de lo pedido. */
    const leer = (de: string, hastaDia: string, proximas = false) =>
      this.prisma.appointment.findMany({
        where: {
          sedeId: { in: (proximas ? a.sedes : sedes).map((s) => s.id) },
          horaInicio: {
            gte: proximas ? new Date(ahora) : horaLocalAInstante(de, 0, zona),
            lt: horaLocalAInstante(sumarDias(hastaDia, 1), 0, zona),
          },
          ...(proximas
            ? { estado: { in: ESTADOS_QUE_SE_CAMBIAN } }
            : conCanceladas
              ? {}
              : { estado: { not: AppointmentStatus.CANCELLED } }),
          ...(profesional && !proximas
            ? { profesionalId: profesional.id }
            : {}),
          ...(cliente ? { userId: cliente.id } : {}),
        },
        orderBy: [{ horaInicio: 'asc' }, { id: 'asc' }],
        take: MAX_CITAS_AGENDA + 1,
        select: {
          id: true,
          sedeId: true,
          serviceId: true,
          estado: true,
          horaInicio: true,
          userId: true,
          profesional: { select: { nombre: true } },
          service: {
            select: {
              translations: { select: { language: true, name: true } },
            },
          },
          user: {
            select: {
              email: true,
              UserData: { select: { name: true, phone: true } },
            },
          },
        },
      });
    let filas = await leer(desde, hasta);
    /* Con fecha y ni una cita de ese cliente: también sus próximas citas
       (desde ahora hasta dentro de 14 días, pendientes o confirmadas, con
       todos los profesionales y en todas sus sedes), marcadas como fuera
       de lo pedido. El día que dice puede ser el nuevo («muévela al
       jueves»), no el de la cita: que no diga que no tiene ninguna. */
    const finProximas = sumarDias(hoy, MAX_DIAS_AGENDA - 1);
    let fueraDeLoPedido = false;
    if (
      filas.length === 0 &&
      cliente &&
      (fechaDada || hastaDada) &&
      hasta >= hoy &&
      desde <= sumarDias(hoy, MAX_DIAS_AGENDA)
    ) {
      filas = await leer(hoy, finProximas, true);
      fueraDeLoPedido = true;
    }
    /* Lo mirado de verdad: lo pedido y, si se miraron, sus próximas citas. */
    const miradoDesde = fueraDeLoPedido && hoy < desde ? hoy : desde;
    const miradoHasta =
      fueraDeLoPedido && finProximas > hasta ? finProximas : hasta;
    const hayMas = filas.length > MAX_CITAS_AGENDA;
    const sinNombre = t.idioma === 'en' ? 'No name' : 'Sin nombre';
    const vistas = filas.slice(0, MAX_CITAS_AGENDA).map((c) => {
      const s = sedeDelAlcance(a, c.sedeId);
      const z = s?.zona ?? zona;
      const dia = diaEnZona(c.horaInicio, z);
      const previa = t.ctx.citas.find((x) => x.id === c.id);
      return {
        ref: previa?.ref ?? siguienteRefNegocio(t.ctx, 'c'),
        id: c.id,
        sedeId: c.sedeId,
        servicioId: c.serviceId,
        inicio: c.horaInicio.toISOString(),
        sede: s?.nombre ?? '',
        dia,
        fecha: fechaRelativa(dia, diaEnZona(new Date(), z), t.idioma),
        hora: hhmm(minutosEnZona(c.horaInicio, z)),
        servicio: traducir(c.service.translations, t.idioma).nombre,
        profesional: c.profesional.nombre,
        estado: estadoDeCita(c.estado, t.idioma),
        /* La misma regla que citaParaCambiar: pendiente o confirmada y sin empezar. */
        modificable:
          ESTADOS_QUE_SE_CAMBIAN.includes(c.estado) &&
          c.horaInicio.getTime() > ahora,
        cliente: {
          id: c.userId,
          nombre: c.user.UserData?.name?.trim() || sinNombre,
          contacto: contactoEnmascarado(c.user.UserData?.phone, c.user.email),
        } satisfies ClienteEnTarjeta,
      };
    });
    const nuevas = vistas.map<CitaRecordada>((v) => ({
      ref: v.ref,
      id: v.id,
      sedeId: v.sedeId,
      clienteId: v.cliente.id,
      clienteNombre: v.cliente.nombre,
      resumen: `${v.servicio} de ${v.cliente.nombre} en ${v.sede}, ${v.dia} a las ${v.hora} con ${v.profesional} (${v.estado})`,
      /* Lo que se vio ahora: para mover una cita pedida con palabras y
         para ordenar las citas de varias agendas del turno. */
      turno: t.turno,
      modificable: v.modificable,
      servicioId: v.servicioId,
      inicio: v.inicio,
    }));
    /* Las que aún se usan (la que quiere mover, la de los huecos para
       moverla, la de la propuesta) y las de otra agenda de este mismo
       turno (salen en la misma tarjeta) se quedan aunque no salgan ahora:
       ninguna referencia viva se queda sin su cita. */
    const enUso = new Set<number>();
    for (const h of t.ctx.huecos) if (h.citaId != null) enUso.add(h.citaId);
    if (t.ctx.propuesta?.citaId != null) enUso.add(t.ctx.propuesta.citaId);
    const aMover = t.ctx.citas.find((c) => c.ref === t.ctx.citaAMover);
    if (aMover) enUso.add(aMover.id);
    /* las que podían ser de un «muévela» sin cita: aún se pregunta cuál */
    for (const c of t.ctx.citas) {
      if (t.ctx.moverPedido?.citas.includes(c.ref)) enUso.add(c.id);
    }
    t.ctx.citas = [
      ...nuevas,
      ...t.ctx.citas.filter(
        (c) =>
          (enUso.has(c.id) || c.turno === t.turno) &&
          !nuevas.some((n) => n.id === c.id),
      ),
    ];
    /* La agenda de un cliente: «muévela» justo después habla de las suyas,
       y es el cliente de esta conversación (como al elegirlo). */
    t.ctx.agendaDeCliente = cliente
      ? { turno: t.turno, clienteId: cliente.id }
      : null;
    if (cliente) {
      cliente.turno = t.turno;
      t.ctx.clienteFoco = cliente.id;
    }
    /* Pide mover una cita: no se elige sola. Se apuntan las que pueden ser
       (las que se pueden mover de quien habla) para los mensajes
       siguientes, y se le dice que pase su cita_ref o pregunte cuál. */
    let pistaMover = '';
    if (pideMover && t.mensaje) {
      const nombrados = clientesMencionados(t.ctx, t.mensaje);
      const de = cliente ? [cliente.id] : nombrados;
      const posibles = vistas.filter(
        (v) => v.modificable && (de.length === 0 || de.includes(v.cliente.id)),
      );
      apuntarMoverPedido(
        t.ctx,
        t.turno,
        de.length ? de : posibles.map((v) => v.cliente.id),
        posibles.map((v) => v.ref),
      );
      pistaMover =
        posibles.length === 0
          ? ` Te pidió mover una cita, pero aquí no sale ninguna que se pueda mover${
              de.length === 1
                ? ` de ${nombreEntreComillas(nombreDeCliente(t.ctx, de[0]) ?? '')}`
                : ''
            }: no busques huecos para moverla. Dilo y ofrece mirar otras fechas.`
          : posibles.length === 1
            ? ` Te pidió mover una cita: aquí sale una que se puede mover (${posibles[0].ref}). Si es esa, busca los huecos con buscar_huecos y cita_ref ${posibles[0].ref} (no se elige sola).`
            : ` Te pidió mover una cita y aquí hay ${posibles.length} que se pueden mover (${posibles
                .map((v) => v.ref)
                .join(
                  ', ',
                )}): si no sabes cuál, pregúntale cuál antes de buscar huecos y luego usa su cita_ref (no se elige sola).`;
    }

    /* Lo que se ha mirado de verdad: sedes, fechas, profesional y cliente. */
    const rango = {
      desde,
      hasta,
      ...(recortada ? { recortado_a_14_dias: true } : {}),
    };
    const mirado = {
      sedes: sedes.map((s) => s.nombre),
      ...(a.sedeFija != null
        ? { solo_tu_sede: true }
        : una
          ? { solo_esa_sede: true }
          : {}),
      profesional: profesional?.nombre ?? 'todos',
      ...(cliente ? { cliente: cliente.nombre } : {}),
      desde: miradoDesde,
      hasta: miradoHasta,
      /* sin citas suyas en lo pedido: también se miraron sus próximas */
      ...(fueraDeLoPedido
        ? {
            pedido: { desde, hasta },
            proximas: { desde: hoy, hasta: finProximas },
          }
        : {}),
      ...(deUnCliente ? { sin_fecha: 'los próximos 14 días' } : {}),
      canceladas: conCanceladas ? 'incluidas' : 'no',
      ...(ignorado.cliente || ignorado.sede || ignorado.profesional
        ? {
            sin_filtrar_por: {
              ...(ignorado.cliente ? { cliente: ignorado.cliente } : {}),
              ...(ignorado.sede ? { sede: ignorado.sede } : {}),
              ...(ignorado.profesional
                ? { profesional: ignorado.profesional }
                : {}),
            },
          }
        : {}),
    };
    const textoIgnorado =
      ignorado.cliente || ignorado.sede || ignorado.profesional
        ? ` No se filtró por ${[
            ignorado.cliente
              ? `el cliente ${nombreEntreComillas(ignorado.cliente)}`
              : null,
            ignorado.sede
              ? `la sede ${nombreEntreComillas(ignorado.sede)}`
              : null,
            ignorado.profesional
              ? `el profesional ${nombreEntreComillas(ignorado.profesional)}`
              : null,
          ]
            .filter(Boolean)
            .join(
              ' ni por ',
            )}: este mensaje no lo pide. Contesta con lo mirado (sin decir que es de ese cliente, de esa sede o de ese profesional).`
        : '';
    const textoMirado = `${
      sedes.length === 1
        ? `la sede ${nombreEntreComillas(sedes[0].nombre)} (${a.sedeFija != null ? 'la tuya' : 'solo esa'})`
        : `tus ${sedes.length} sedes`
    }, ${desde === hasta ? `el ${desde}` : `del ${desde} al ${hasta}`}, ${
      profesional
        ? `solo con ${nombreEntreComillas(profesional.nombre)}`
        : 'con todos los profesionales'
    }${cliente ? `, solo las de ${nombreEntreComillas(cliente.nombre)}` : ''}${
      conCanceladas ? ', también las canceladas' : ''
    }`;
    const sinFecha = deUnCliente
      ? ' Sin fecha: se miraron los próximos 14 días.'
      : '';
    /* Sin citas suyas en lo pedido: sus próximas citas, aparte (sin los
       filtros de profesional ni de sede de lo pedido, que se dicen). */
    const textoPedido = `${
      desde === hasta ? `el ${desde}` : `del ${desde} al ${hasta}`
    }${profesional ? `, con ${nombreEntreComillas(profesional.nombre)}` : ''}${
      una && a.sedes.length > 1 ? `, en ${nombreEntreComillas(una.nombre)}` : ''
    }`;
    const sinFiltros =
      a.sedes.length > 1
        ? 'con todos los profesionales y en todas tus sedes'
        : 'con todos los profesionales';
    const fuera =
      fueraDeLoPedido && cliente
        ? vistas.length
          ? ` ${nombreEntreComillas(cliente.nombre)} no tiene citas en lo pedido (${textoPedido}); sus próximas citas (desde ahora, ${sinFiltros}) son: ${vistas
              .map(
                (v) =>
                  `${v.ref} = ${v.servicio}, ${v.dia} a las ${v.hora} con ${v.profesional}${a.sedes.length > 1 ? ` en ${v.sede}` : ''}`,
              )
              .join(
                '; ',
              )}. Van en la tarjeta, fuera de lo pedido (fuera_de_lo_pedido). No digas que no tiene citas. Si te dijo «al» o «para» ese día, puede ser el día nuevo, no el de la cita.`
          : ` ${nombreEntreComillas(cliente.nombre)} no tiene citas en lo pedido (${textoPedido}) ni próximas desde ahora hasta el ${finProximas} (${sinFiltros}).`
        : '';
    /* El admin de sede no puede mirar otra sede: no se le ofrece. */
    const noNegar =
      a.sedeFija != null
        ? ` Si te habla de una cita que no sale aquí, NO digas que no existe: di qué has mirado y ofrece mirar otras fechas u otro profesional. ${soloSuSede(a)}`
        : ' Si te habla de una cita que no sale aquí, NO digas que no existe: di qué has mirado y ofrece mirar otras fechas, otra sede u otro profesional.';
    const resumen = `agenda ${desde}..${hasta}${fueraDeLoPedido ? ` y sus próximas ${hoy}..${finProximas}` : ''} (sedes ${sedes.map((s) => s.id).join(', ')}${profesional ? `, profesional ${profesional.id}` : ''}${cliente ? `, cliente ${cliente.id}` : ''}${ignorado.cliente ? ', sin el filtro de cliente que el mensaje no pide' : ''}${ignorado.sede ? ', sin el filtro de sede que el mensaje no pide' : ''}${ignorado.profesional ? ', sin el filtro de profesional que el mensaje no pide' : ''})`;
    if (vistas.length === 0) {
      return {
        datos: {
          ...rango,
          mirado,
          citas: [],
          nota: `No hay citas en lo mirado: ${textoMirado}.${sinFecha}${fuera}${textoIgnorado}${pistaMover}${noNegar}`,
        },
        tarjetas: [],
        resumen: `${resumen}: ninguna`,
      };
    }
    const tarjeta: TarjetaCitas = {
      tipo: 'citas',
      citas: vistas.map((v) => ({
        ref: v.ref,
        id: v.id,
        servicio: v.servicio,
        sede: v.sede,
        fecha: v.fecha,
        hora: v.hora,
        profesional: v.profesional,
        estado: v.estado,
        cliente: v.cliente,
        modificable: v.modificable,
      })),
    };
    return {
      datos: {
        ...rango,
        mirado,
        citas: vistas.map((v) => ({
          ref: v.ref,
          fecha: v.fecha,
          dia: v.dia,
          hora: v.hora,
          servicio: v.servicio,
          profesional: v.profesional,
          cliente: v.cliente.nombre,
          estado: v.estado,
          sede: v.sede,
          se_puede_cambiar: v.modificable,
          ...(fueraDeLoPedido ? { fuera_de_lo_pedido: true } : {}),
        })),
        hay_mas: hayMas,
        nota: `Enseñadas en una tarjeta con los botones Cancelar y Mover (solo en las que aún se pueden cambiar). Mirado: ${textoMirado}.${sinFecha}${fuera}${textoIgnorado} Resume lo esencial.${hayMas ? ` Hay más de ${MAX_CITAS_AGENDA}: pide acotar por día, sede o profesional.` : ''}${pistaMover}${noNegar}`,
      },
      tarjetas: [tarjeta],
      resumen: `${resumen}: ${vistas.length}${hayMas ? '+' : ''} citas`,
    };
  }

  /* ── Propuestas ───────────────────────────────────────────── */

  /**
   * Las próximas citas del cliente (los próximos DIAS_OTRAS_CITAS días,
   * sin las canceladas ni las de «no vino», de su alcance), la más cercana
   * primero y MAX_OTRAS_CITAS como mucho (mas: tiene más): con ellas se
   * avisa de que una reserva crea otra cita. Si no se pueden leer, ninguna.
   */
  private async otrasCitasDelCliente(
    t: TurnoHerramientasNegocio,
    clienteId: number,
  ): Promise<{ citas: OtraCitaDelCliente[]; mas: boolean }> {
    const a = t.sesion.alcance;
    const ahora = Date.now();
    const filas = await this.prisma.appointment
      .findMany({
        where: {
          userId: clienteId,
          ...citasDelAlcance(a),
          estado: { notIn: ESTADOS_ANULADOS },
          extensionDeId: null,
          horaInicio: {
            gte: new Date(ahora),
            lt: new Date(ahora + DIAS_OTRAS_CITAS * 86_400_000),
          },
        },
        orderBy: [{ horaInicio: 'asc' }, { id: 'asc' }],
        /* una más: para saber si tiene más de las que se cuentan */
        take: MAX_OTRAS_CITAS + 1,
        select: {
          sedeId: true,
          horaInicio: true,
          profesional: { select: { nombre: true } },
          service: {
            select: {
              translations: { select: { language: true, name: true } },
            },
          },
          sede: { select: { nombre: true } },
        },
      })
      .catch(() => null);
    if (!Array.isArray(filas)) return { citas: [], mas: false };
    const citas = filas.slice(0, MAX_OTRAS_CITAS).map((c) => {
      const zona = sedeDelAlcance(a, c.sedeId)?.zona ?? zonaPrincipal(t.sesion);
      return {
        dia: diaEnZona(c.horaInicio, zona),
        hora: hhmm(minutosEnZona(c.horaInicio, zona)),
        servicio: traducir(c.service.translations, t.idioma).nombre,
        profesional: c.profesional?.nombre ?? null,
        sedeNombre: c.sede?.nombre ?? null,
      };
    });
    return { citas, mas: filas.length > MAX_OTRAS_CITAS };
  }

  private async prepararReserva(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const hueco = t.ctx.huecos.find((h) => h.ref === str(args.hueco_ref, 8));
    if (!hueco)
      return error('Ese hueco ya no está en la lista. Vuelve a buscar huecos.');
    if (hueco.citaId != null) {
      const deLa = t.ctx.citas.find((c) => c.id === hueco.citaId);
      return error(
        `Ese hueco es para mover ${
          deLa
            ? `la cita de ${nombreEntreComillas(deLa.clienteNombre)} (${deLa.ref})`
            : 'una cita'
        }: para moverla usa preparar_cambio; para una reserva nueva busca con reserva_nueva: true.`,
        'preparar_reserva: el hueco es para mover una cita',
      );
    }
    /* Un hueco de reserva nueva de una búsqueda que pedía mover una cita:
       sin que lo aclare por escrito, no se prepara una reserva. */
    if (hueco.pidioMover && (t.mensaje == null || pideMoverCita(t.mensaje))) {
      return error(
        'Ese hueco es de una búsqueda para una reserva nueva, pero te pidió mover una cita. No prepares una reserva: pregúntale de tú «¿Quieres mover su cita o hacer una reserva nueva?». Si es moverla, mira su agenda y busca con buscar_huecos y su cita_ref.',
        'preparar_reserva: hueco de reserva nueva cuando pedía mover una cita',
      );
    }
    const cliente = t.ctx.clientes.find(
      (c) => c.ref === str(args.cliente_ref, 8),
    );
    if (!cliente) {
      return error(
        'Sin cliente elegido no se prepara la reserva. Búscalo con buscar_cliente y usa su referencia.',
        'preparar_reserva: sin cliente',
      );
    }
    if (!sedeDelAlcance(a, hueco.sedeId)) {
      return error(
        textoSedeAjena(a),
        `preparar_reserva: sede ${hueco.sedeId} fuera del alcance`,
      );
    }
    if (!(await this.acciones.clienteAccesible(t.sesion, cliente))) {
      return error(
        'Ese cliente no es de tu negocio. Búscalo por su email o su teléfono completos.',
        `preparar_reserva: cliente ${cliente.id} fuera del alcance`,
      );
    }
    if (!(await this.profesionalDelAlcance(a, hueco.profesionalId))) {
      return error(
        'Ese profesional no es de tu negocio (o de tu sede).',
        `preparar_reserva: profesional ${hueco.profesionalId} fuera del alcance`,
      );
    }

    /* Se vuelve a mirar la agenda: entre que se enseñó y ahora pudo ocuparse. */
    const r = await this.agenda.buscarHuecos({
      sedeId: hueco.sedeId,
      servicioId: hueco.tramo.servicioId,
      profesionalId: hueco.profesionalId,
      fecha: hueco.dia,
      soloEseDia: true,
      soloInicioMin: minutosDeHHmm(hueco.hora),
      duracion: hueco.tramo.duracion,
      idioma: t.idioma,
      antelacionMin: 0,
      nombresHerramientas: HERRAMIENTAS_PARA_LA_AGENDA,
    });
    if (!r.ok) return error(r.motivo);
    const valido = r.huecos[0];
    if (!valido) {
      return error(
        `El hueco de las ${hueco.hora} con ${hueco.profesional} ya no está libre. Busca huecos de nuevo.`,
      );
    }
    const tr = valido.tramos[0];
    const tramo: TramoGuardado = {
      servicioId: tr.servicioId,
      servicio: r.servicio.nombre,
      profesionalId: valido.profesionalId,
      profesional: valido.profesional,
      inicio: tr.inicio.toISOString(),
      fin: tr.fin.toISOString(),
      duracion: tr.duracion,
      importe: r.servicio.tarifa.importe,
      moneda: r.servicio.tarifa.moneda,
    };
    const enTarjeta: ClienteEnTarjeta = {
      id: cliente.id,
      nombre: cliente.nombre,
      contacto: cliente.contacto,
    };
    const propuesta: PropuestaNegocio = {
      ref: siguienteRefNegocio(t.ctx, 'p'),
      tipo: 'RESERVA',
      turno: t.turno,
      expiraEn: this.expira(),
      clienteId: cliente.id,
      clienteNombre: cliente.nombre,
      cliente: enTarjeta,
      reserva: {
        sedeId: r.sede.id,
        sede: r.sede.nombre,
        direccion: r.sede.direccion,
        dia: hueco.dia,
        hora: hueco.hora,
        tramo,
        notas: str(args.notas, 300),
      },
      /* su tarjeta de huecos no va al lado de la de la reserva */
      huecoRef: hueco.ref,
    };
    /* Si ya tiene citas próximas, la tarjeta y el texto lo dicen: esta
       reserva crea otra cita, no mueve ninguna. */
    const { citas: otrasCitas, mas: masOtras } =
      await this.otrasCitasDelCliente(t, cliente.id);
    if (otrasCitas.length) propuesta.otrasCitas = otrasCitas;
    if (otrasCitas.length && masOtras) propuesta.masOtrasCitas = true;
    t.ctx.propuesta = propuesta;
    t.ctx.clienteFoco = cliente.id;
    cliente.turno = t.turno;
    /* Otra cosa: ya no está moviendo una cita. */
    olvidarCitaAMover(t.ctx);
    olvidarMoverPedido(t.ctx);

    const hoy = diaEnZona(new Date(), r.zona);
    const precio = formatearPrecio(tramo.importe, tramo.moneda, t.idioma);
    const tarjeta: TarjetaResumen = {
      tipo: 'resumen',
      propuesta: propuesta.ref,
      sede: r.sede.nombre,
      direccion: r.sede.direccion,
      fecha: fechaLarga(hueco.dia, t.idioma),
      lineas: [
        {
          servicio: tramo.servicio,
          profesional: tramo.profesional,
          hora: hueco.hora,
          precio,
        },
      ],
      total: precio,
      pago: pagoEnElLocal(t.idioma),
      prueba: false,
      cliente: enTarjeta,
    };
    return {
      datos: {
        propuesta: propuesta.ref,
        cliente: cliente.nombre,
        servicio: tramo.servicio,
        profesional: tramo.profesional,
        cuando: `${fechaRelativa(hueco.dia, hoy, t.idioma)} ${t.idioma === 'en' ? 'at' : 'a las'} ${hueco.hora}`,
        sede: r.sede.nombre,
        total: precio,
        pago: 'en el local',
        ...(otrasCitas.length
          ? {
              otras_citas_del_cliente: otrasCitas.map((o) => ({
                dia: o.dia,
                fecha: fechaRelativa(o.dia, hoy, t.idioma),
                hora: o.hora,
                servicio: o.servicio,
                profesional: o.profesional,
                sede: o.sedeNombre,
              })),
              ...(masOtras ? { tiene_mas_citas: true } : {}),
            }
          : {}),
        nota: `Enseñado en una tarjeta con el botón Confirmar.${
          otrasCitas.length
            ? ` Ojo: ${nombreEntreComillas(cliente.nombre)} ya tiene ${
                masOtras
                  ? `más de ${MAX_OTRAS_CITAS} citas próximas; las primeras`
                  : otrasCitas.length === 1
                    ? 'otra cita'
                    : 'otras citas'
              } (${otrasCitas
                .map(
                  (o) =>
                    `${o.servicio}, ${fechaRelativa(o.dia, hoy, t.idioma)} a las ${o.hora}${o.profesional ? ` con ${o.profesional}` : ''}`,
                )
                .join(
                  '; ',
                )}): esta reserva crea otra cita, no mueve ${otrasCitas.length === 1 ? 'esa' : 'ninguna de esas'}. Díselo. Si lo que quiere es moverla, mira su agenda y busca con buscar_huecos y su cita_ref.`
            : ''
        } Nombra al cliente y pregunta de tú, por ejemplo: «¿Confirmas la reserva?». Espera su respuesta: NO llames a confirmar en esta misma respuesta.`,
      },
      tarjetas: [tarjeta],
      resumen: `propuesta ${propuesta.ref}: reserva del servicio ${tramo.servicioId} ${hueco.dia} ${hueco.hora} con el profesional ${tramo.profesionalId} para el cliente ${cliente.id}`,
    };
  }

  private async prepararCancelacion(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const recordada = t.ctx.citas.find((c) => c.ref === str(args.cita_ref, 8));
    if (!recordada)
      return error('Esa cita no está en la lista. Usa primero agenda.');
    const deOtro = citaDeOtroCliente(t, recordada);
    if (deOtro) {
      return error(
        deOtro,
        `preparar_cancelacion: la cita ${recordada.id} no es del cliente que nombra el mensaje`,
      );
    }
    const leida = await this.citaParaCambiar(t, recordada);
    if ('error' in leida) {
      return error(
        leida.error,
        `preparar_cancelacion: cita ${recordada.id}: ${leida.error}`,
      );
    }
    const c = leida.cita;
    const propuesta: PropuestaNegocio = {
      ref: siguienteRefNegocio(t.ctx, 'p'),
      tipo: 'CANCELACION',
      turno: t.turno,
      expiraEn: this.expira(),
      clienteId: c.cliente.id,
      clienteNombre: c.cliente.nombre,
      cliente: c.cliente,
      citaId: c.id,
      cita: c.datos,
    };
    t.ctx.propuesta = propuesta;
    /* Otra cosa: ya no está moviendo una cita. */
    olvidarCitaAMover(t.ctx);
    olvidarMoverPedido(t.ctx);
    /* Se habla de su cliente: pasa a ser el de esta conversación. */
    this.enfocarClienteDeCita(t, c);
    return {
      datos: {
        propuesta: propuesta.ref,
        cliente: c.cliente.nombre,
        cita: c.datos,
        nota: 'Enseñado en una tarjeta con el botón Confirmar. Nombra al cliente y pregunta de tú, por ejemplo: «¿Confirmas la cancelación?». Espera su respuesta: NO llames a confirmar en esta misma respuesta. Al cancelarla, Bookmy avisa al cliente.',
      },
      tarjetas: [
        {
          tipo: 'cancelacion',
          propuesta: propuesta.ref,
          cita: c.datos,
          prueba: false,
          cliente: c.cliente,
        },
      ],
      resumen: `propuesta ${propuesta.ref}: cancelar la cita ${c.id}`,
    };
  }

  private async prepararCambio(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const recordada = t.ctx.citas.find((c) => c.ref === str(args.cita_ref, 8));
    if (!recordada)
      return error('Esa cita no está en la lista. Usa primero agenda.');
    const hueco = t.ctx.huecos.find((h) => h.ref === str(args.hueco_ref, 8));
    if (!hueco) {
      return error(
        'Ese hueco ya no está en la lista. Busca huecos con el cita_ref de la cita.',
      );
    }
    if (hueco.citaId !== recordada.id) {
      return error(
        'Ese hueco no se buscó para esta cita: busca huecos con su cita_ref.',
        `preparar_cambio: el hueco ${hueco.ref} no es de la cita ${recordada.id}`,
      );
    }
    const deOtro = citaDeOtroCliente(t, recordada);
    if (deOtro) {
      return error(
        deOtro,
        `preparar_cambio: la cita ${recordada.id} no es del cliente que nombra el mensaje`,
      );
    }
    const leida = await this.citaParaCambiar(t, recordada);
    if ('error' in leida) {
      return error(
        leida.error,
        `preparar_cambio: cita ${recordada.id}: ${leida.error}`,
      );
    }
    const c = leida.cita;
    if (hueco.sedeId !== c.sedeId || hueco.tramo.servicioId !== c.serviceId) {
      return error(
        'Ese hueco es de otra sede u otro servicio: busca huecos con el cita_ref de la cita.',
      );
    }
    if (hueco.tramo.duracion !== c.duracion) {
      return error(
        'El hueco no dura lo mismo que la cita. Busca huecos de nuevo con su cita_ref.',
      );
    }
    const cambiaProfesional = hueco.profesionalId !== c.profesionalId;
    if (
      cambiaProfesional &&
      !(await this.profesionalDelAlcance(a, hueco.profesionalId))
    ) {
      return error(
        'Ese profesional no es de tu negocio (o de tu sede).',
        `preparar_cambio: profesional ${hueco.profesionalId} fuera del alcance`,
      );
    }
    if (
      !cambiaProfesional &&
      Date.parse(hueco.tramo.inicio) === c.inicio.getTime()
    ) {
      return error(
        'Es la misma hora y el mismo profesional que ya tiene la cita.',
      );
    }

    /* Se vuelve a mirar la agenda, sin contar la propia cita. */
    const r = await this.agenda.buscarHuecos({
      sedeId: c.sedeId,
      servicioId: c.serviceId,
      profesionalId: hueco.profesionalId,
      fecha: hueco.dia,
      soloEseDia: true,
      soloInicioMin: minutosDeHHmm(hueco.hora),
      duracion: c.duracion,
      idioma: t.idioma,
      antelacionMin: 0,
      ignorarCitaId: c.id,
      nombresHerramientas: HERRAMIENTAS_PARA_LA_AGENDA,
    });
    if (!r.ok) return error(r.motivo);
    const valido = r.huecos[0];
    if (!valido || valido.tramos[0].duracion !== c.duracion) {
      return error(
        `El hueco de las ${hueco.hora} con ${hueco.profesional} ya no está libre. Busca huecos de nuevo.`,
      );
    }
    const tr = valido.tramos[0];
    const propuesta: PropuestaNegocio = {
      ref: siguienteRefNegocio(t.ctx, 'p'),
      tipo: 'CAMBIO',
      turno: t.turno,
      expiraEn: this.expira(),
      clienteId: c.cliente.id,
      clienteNombre: c.cliente.nombre,
      cliente: c.cliente,
      citaId: c.id,
      cita: c.datos,
      cambio: {
        sedeId: c.sedeId,
        servicio: c.datos.servicio,
        sede: c.datos.sede,
        profesionalAnteriorId: c.profesionalId,
        inicioAnterior: c.inicio.toISOString(),
        duracion: c.duracion,
        nuevo: {
          dia: hueco.dia,
          hora: hueco.hora,
          inicio: tr.inicio.toISOString(),
          fin: tr.fin.toISOString(),
          profesionalId: valido.profesionalId,
          profesional: valido.profesional,
        },
      },
      /* su tarjeta de huecos no va al lado de la del cambio */
      huecoRef: hueco.ref,
    };
    t.ctx.propuesta = propuesta;
    /* El cambio ya está preparado: la intención de mover se cumplió. */
    olvidarCitaAMover(t.ctx);
    olvidarMoverPedido(t.ctx);
    /* Se habla de su cliente: pasa a ser el de esta conversación. */
    this.enfocarClienteDeCita(t, c);
    const hoy = diaEnZona(new Date(), r.zona);
    const despues = {
      fecha: fechaRelativa(hueco.dia, hoy, t.idioma),
      hora: hueco.hora,
      profesional: valido.profesional,
    };
    const antes = {
      fecha: c.datos.fecha,
      hora: c.datos.hora,
      profesional: c.datos.profesional,
    };
    const tarjeta: TarjetaCambio = {
      tipo: 'cambio',
      propuesta: propuesta.ref,
      cliente: c.cliente,
      servicio: c.datos.servicio,
      sede: c.datos.sede,
      antes,
      despues,
    };
    return {
      datos: {
        propuesta: propuesta.ref,
        cliente: c.cliente.nombre,
        servicio: c.datos.servicio,
        antes,
        despues,
        cambia_profesional: cambiaProfesional,
        nota: 'Enseñado en una tarjeta con el botón Confirmar. Nombra al cliente y pregunta de tú, por ejemplo: «¿Confirmas el cambio?». Espera su respuesta: NO llames a confirmar en esta misma respuesta. Al moverla, Bookmy avisa al cliente.',
      },
      tarjetas: [tarjeta],
      resumen: `propuesta ${propuesta.ref}: mover la cita ${c.id} a ${hueco.dia} ${hueco.hora}${cambiaProfesional ? ` con el profesional ${valido.profesionalId}` : ''}`,
    };
  }

  /* ── Confirmar ────────────────────────────────────────────── */

  private async confirmar(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const ref = str(args.ref, 8) ?? str(args.propuesta, 8);
    const p = t.ctx.propuesta;
    if (!p || p.ref !== ref) {
      /* Ya se ejecutó en un mensaje anterior: no se repite. */
      const hecha = t.ctx.ultimaEjecutada;
      if (ref && hecha?.ref === ref) {
        return {
          datos: {
            ya_hecha: true,
            tipo: hecha.tipo,
            nota: 'Ya se hizo en un mensaje anterior y no se ha repetido. Díselo en una frase.',
          },
          tarjetas: [hecha.tarjeta],
          resumen: `confirmar ${ref}: ya estaba hecha, no se repite`,
        };
      }
      return error(
        'No hay ninguna propuesta pendiente con esa referencia.',
        `confirmar ${ref ?? '—'}: sin propuesta`,
      );
    }
    if (Date.parse(p.expiraEn) < Date.now()) {
      t.ctx.propuesta = null;
      return error(
        'La propuesta caducó. Vuelve a prepararla (con huecos nuevos si hace falta) antes de confirmar.',
        `confirmar ${p.ref}: caducada`,
      );
    }
    if (p.turno >= t.turno && t.confirmadaConBoton !== p.ref) {
      return error(
        'Antes de confirmar, enséñale la propuesta y espera a que diga que sí en su siguiente mensaje.',
        `confirmar ${p.ref}: bloqueado (mismo turno)`,
      );
    }
    if (t.enRevision && t.confirmadaConBoton !== p.ref) {
      return error(
        'Ahora no se puede confirmar: pregúntale de tú «¿La confirmas?» y espera su respuesta en un mensaje nuevo.',
        `confirmar ${p.ref}: bloqueado (revisión)`,
      );
    }
    /* Solo ejecuta el «sí» de quien escribe: el botón Confirmar o un «sí»
       claro escrito justo después de esta tarjeta. */
    if (t.confirmadaConBoton !== p.ref && t.siClaroPara !== p.ref) {
      /* Quién tiene que decir que sí: quien escribe, nunca el cliente. */
      const quien =
        t.sesion.rol === 'COMPANY_ADMIN'
          ? 'el dueño del negocio'
          : 'el encargado de la sede';
      return error(
        `No lo confirmes todavía: quien te escribe (${quien}) no ha dicho un sí claro a esta propuesta. El cliente no confirma nada aquí: no le pidas que se lo pregunte al cliente. Pregúntale a quien te escribe, de tú: «¿La confirmas?», o que pulse Confirmar. Si su tarjeta no salió en tu última respuesta, vuelve a prepararla para que la vea.`,
        `confirmar ${p.ref}: bloqueado (sin un «sí» claro)`,
      );
    }

    /* La propuesta se gasta y se guarda ANTES de ejecutarla: aunque el
       turno se corte después, la misma referencia no vuelve a hacer nada.
       Si no se puede guardar, no se ejecuta. */
    t.ctx.propuesta = null;
    if (p.tipo === 'RESERVA' || p.tipo === 'CAMBIO') t.ctx.huecos = [];
    if (p.tipo === 'CANCELACION' || p.tipo === 'CAMBIO') {
      t.ctx.citas = t.ctx.citas.filter((c) => c.id !== p.citaId);
    }
    await t.guardarContexto();

    switch (p.tipo) {
      case 'RESERVA':
        return this.ejecutarReserva(p, t);
      case 'CANCELACION':
        return this.ejecutarCancelacion(p, t);
      case 'CAMBIO':
        return this.ejecutarCambio(p, t);
      case 'ALTA_CLIENTE':
        return this.ejecutarAlta(p, t);
      default:
        return error('No se pudo confirmar.');
    }
  }

  /**
   * Recuerda lo que se acaba de ejecutar: si llega otra vez su Confirmar,
   * se contesta que ya está hecho. Se guarda ya (best-effort).
   */
  private async recordarEjecutada(
    t: TurnoHerramientasNegocio,
    p: PropuestaNegocio,
    tarjeta: TarjetaNegocio,
  ): Promise<void> {
    t.ctx.ultimaEjecutada = {
      ref: p.ref,
      tipo: p.tipo,
      turno: t.turno,
      clienteNombre: p.clienteNombre,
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

  private async ejecutarReserva(
    p: PropuestaNegocio,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const r = p.reserva;
    const cliente = t.ctx.clientes.find((c) => c.id === p.clienteId);
    if (!r || !p.clienteId)
      return error('No se pudo reservar: la propuesta está incompleta.');
    /* El cliente, otra vez: de su cartera, por búsqueda exacta o dado de alta aquí. */
    const accesible = await this.acciones.clienteAccesible(t.sesion, {
      id: p.clienteId,
      deFuera: cliente?.deFuera ?? false,
      creadoAqui: cliente?.creadoAqui ?? false,
    });
    if (!accesible) {
      return error(
        'No se pudo reservar: ese cliente no es de tu negocio.',
        `reserva fallida: cliente ${p.clienteId} fuera del alcance`,
      );
    }
    const hecho = await this.acciones.reservar({
      sesion: t.sesion,
      conversacionId: t.conversacionId,
      propuesta: p,
    });
    if (!hecho.ok) {
      return error(
        `No se pudo reservar: ${hecho.motivo} Busca huecos de nuevo y ofrece otra hora.`,
        `reserva fallida: ${hecho.motivo}`,
      );
    }
    const precio = formatearPrecio(r.tramo.importe, r.tramo.moneda, t.idioma);
    const confirmada: TarjetaConfirmada = {
      tipo: 'confirmada',
      citas: [
        {
          id: hecho.citaId,
          servicio: r.tramo.servicio,
          profesional: r.tramo.profesional,
          hora: r.hora,
        },
      ],
      sede: r.sede,
      direccion: r.direccion,
      fecha: fechaLarga(r.dia, t.idioma),
      total: precio,
      pago: pagoEnElLocal(t.idioma),
      recordatorio: null,
      prueba: false,
      avisos: [],
      ...(p.cliente ? { cliente: p.cliente } : {}),
    };
    await this.recordarEjecutada(t, p, confirmada);
    const hoy = diaEnZona(
      new Date(),
      sedeDelAlcance(t.sesion.alcance, r.sedeId)?.zona ??
        zonaPrincipal(t.sesion),
    );
    return {
      datos: {
        ok: true,
        cliente: p.clienteNombre,
        servicio: r.tramo.servicio,
        profesional: r.tramo.profesional,
        cuando: `${fechaRelativa(r.dia, hoy, t.idioma)} ${t.idioma === 'en' ? 'at' : 'a las'} ${r.hora}`,
        sede: r.sede,
        total: precio,
        pago: 'en el local',
        nota: 'Reserva hecha a nombre del cliente. Díselo en una frase con el cliente, el día y la hora.',
      },
      tarjetas: [confirmada],
      resumen: `reserva ${hecho.citaId} para el cliente ${p.clienteId}`,
      citasCreadas: 1,
      ejecutada: { tipo: 'RESERVA', clienteNombre: p.clienteNombre },
    };
  }

  private async ejecutarCancelacion(
    p: PropuestaNegocio,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const hecho = await this.acciones.cancelar({
      sesion: t.sesion,
      conversacionId: t.conversacionId,
      propuesta: p,
    });
    if (!hecho.ok || !p.cita) {
      const motivo = hecho.ok ? 'No se pudo cancelar la cita.' : hecho.motivo;
      return error(
        `No se pudo cancelar: ${motivo}`,
        `cancelación fallida (cita ${p.citaId}): ${motivo}`,
      );
    }
    /* La fecha de la propuesta («mañana») es la del día en que se preparó:
       si el «sí» llega pasada la medianoche, se cuenta desde hoy (RT-07). */
    const zonaDeLaCita =
      sedeDelAlcance(
        t.sesion.alcance,
        t.ctx.citas.find((c) => c.id === p.citaId)?.sedeId,
      )?.zona ??
      t.sesion.alcance.sedes.find((s) => s.nombre === p.cita?.sede)?.zona ??
      zonaPrincipal(t.sesion);
    const fecha = fechaDeLaCitaAlDia(p, zonaDeLaCita) ?? p.cita.fecha;
    const cancelada: TarjetaCancelada = {
      tipo: 'cancelada',
      cita: {
        servicio: p.cita.servicio,
        sede: p.cita.sede,
        fecha,
        hora: p.cita.hora,
      },
      prueba: false,
      ...(p.cliente ? { cliente: p.cliente } : {}),
    };
    await this.recordarEjecutada(t, p, cancelada);
    return {
      datos: {
        ok: true,
        cliente: p.clienteNombre,
        cancelada: { ...p.cita, fecha },
        nota: 'Cita cancelada; Bookmy avisa al cliente. Díselo en una frase.',
      },
      tarjetas: [cancelada],
      resumen: `cita ${p.citaId} cancelada`,
      ejecutada: { tipo: 'CANCELACION', clienteNombre: p.clienteNombre },
    };
  }

  private async ejecutarCambio(
    p: PropuestaNegocio,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const hecho = await this.acciones.mover({
      sesion: t.sesion,
      conversacionId: t.conversacionId,
      propuesta: p,
    });
    const cambio = p.cambio;
    if (!hecho.ok && hecho.aMedias) {
      /* No se pudo deshacer: lo que hay que decir es cómo está la cita. */
      return error(
        `${hecho.motivo} Díselo así, tal cual, y no lo vuelvas a intentar desde aquí.`,
        `cambio fallido y sin deshacer (cita ${p.citaId}): queda con el nuevo profesional a la hora de antes`,
      );
    }
    if (!hecho.ok || !cambio || !p.citaId) {
      const motivo = hecho.ok ? 'No se pudo mover la cita.' : hecho.motivo;
      return error(
        `No se pudo mover: ${motivo} Busca huecos de nuevo con su cita_ref.`,
        `cambio fallido (cita ${p.citaId}): ${motivo}`,
      );
    }
    const n = cambio.nuevo;
    const cambiada: TarjetaCambiada = {
      tipo: 'cambiada',
      citaId: p.citaId,
      cliente: p.cliente,
      servicio: cambio.servicio,
      sede: cambio.sede,
      fecha: fechaLarga(n.dia, t.idioma),
      hora: n.hora,
      profesional: n.profesional,
    };
    await this.recordarEjecutada(t, p, cambiada);
    const hoy = diaEnZona(
      new Date(),
      sedeDelAlcance(t.sesion.alcance, cambio.sedeId)?.zona ??
        zonaPrincipal(t.sesion),
    );
    return {
      datos: {
        ok: true,
        cliente: p.clienteNombre,
        servicio: cambio.servicio,
        ahora: {
          cuando: `${fechaRelativa(n.dia, hoy, t.idioma)} ${t.idioma === 'en' ? 'at' : 'a las'} ${n.hora}`,
          profesional: n.profesional,
        },
        nota: 'Cita movida; Bookmy avisa al cliente. Díselo en una frase con el nuevo día y la nueva hora.',
      },
      tarjetas: [cambiada],
      resumen: `cita ${p.citaId} movida a ${n.dia} ${n.hora}${n.profesionalId !== cambio.profesionalAnteriorId ? ` con el profesional ${n.profesionalId}` : ''}`,
      ejecutada: { tipo: 'CAMBIO', clienteNombre: p.clienteNombre },
    };
  }

  private async ejecutarAlta(
    p: PropuestaNegocio,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const alta = p.alta;
    const hecho = await this.acciones.darDeAlta({
      sesion: t.sesion,
      conversacionId: t.conversacionId,
      propuesta: p,
    });
    if (!hecho.ok || !alta) {
      const motivo = hecho.ok
        ? 'No se pudo dar de alta al cliente.'
        : hecho.motivo;
      return error(
        `No se pudo dar de alta: ${motivo}`,
        `alta fallida: ${motivo}`,
      );
    }
    if (hecho.existente) {
      /* Alguien lo creó entre medias: no se crea otro, se usa ese. */
      const ya = hecho.existente;
      const enCartera = await this.acciones.clienteAccesible(t.sesion, {
        id: ya.id,
        deFuera: false,
        creadoAqui: false,
      });
      const c = recordarCliente(t.ctx, {
        id: ya.id,
        nombre: ya.nombre || alta.nombre,
        contacto: contactoEnmascarado(ya.telefono, ya.email),
        deFuera: !enCartera,
        creadoAqui: false,
        turno: t.turno,
      });
      t.ctx.clienteFoco = c.id;
      const tarjeta: TarjetaClientes = {
        tipo: 'clientes',
        titulo: tituloClientes(t.idioma),
        clientes: [
          {
            ref: c.ref,
            id: c.id,
            nombre: c.nombre,
            contacto: c.contacto,
            visitas: null,
            deFuera: c.deFuera,
          },
        ],
      };
      return {
        datos: {
          ya_existia: true,
          coincide: ya.coincide,
          cliente: { ref: c.ref, nombre: c.nombre, contacto: c.contacto },
          nota: `No se ha creado nada. ${notaYaExiste(t.sesion.alcance, ya.coincide, c.deFuera)}`,
        },
        tarjetas: [tarjeta],
        resumen: `alta: ya existía el cliente ${c.id}, no se crea otro`,
        yaExistia: true,
      };
    }
    const c = recordarCliente(t.ctx, {
      id: hecho.clienteId,
      nombre: alta.nombre,
      contacto: contactoEnmascarado(alta.telefono, alta.email),
      deFuera: false,
      creadoAqui: true,
      turno: t.turno,
    });
    t.ctx.clienteFoco = c.id;
    const enTarjeta: ClienteEnTarjeta = {
      id: c.id,
      nombre: c.nombre,
      contacto: c.contacto,
    };
    const creado: TarjetaClienteCreado = {
      tipo: 'cliente_creado',
      cliente: enTarjeta,
      texto: textoClienteCreado(t.idioma),
    };
    await this.recordarEjecutada(
      t,
      { ...p, clienteId: c.id, cliente: enTarjeta },
      creado,
    );
    return {
      datos: {
        ok: true,
        cliente: { ref: c.ref, nombre: c.nombre, contacto: c.contacto },
        nota: 'Cliente dado de alta: ya es el cliente de esta conversación. Díselo en una frase y pregunta qué le reservas. No hables de contraseñas: entrará con «¿Olvidaste tu contraseña?».',
      },
      tarjetas: [creado],
      resumen: `cliente ${c.id} dado de alta`,
      ejecutada: { tipo: 'ALTA_CLIENTE', clienteNombre: c.nombre },
    };
  }
}
