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
import {
  esNombreDeMujerNegocio,
  esSoloUnSiNegocio,
  sexoDelTratamientoNegocio,
  TipoPropuestaNegocio,
} from '../logica/negocio/consentimiento-negocio';
import { horaYDiaDelMensaje } from '../logica/negocio/otra-hora-negocio';
import {
  diaEnZona,
  diaSemanaDeDia,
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
  SedeDelAlcance,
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
  apuntarDescartada,
  apuntarMoverPedido,
  CandidatasAMover,
  candidatasAMover,
  cancelacionOfrecidaVigente,
  citaAMoverDelTurno,
  citaAMoverPorBusqueda,
  citaQueDice,
  CitaRecordada,
  claveFonetica,
  ClienteQueNoCuadra,
  clienteQueNoCuadra,
  ClienteRecordado,
  clienteEnFoco,
  clientesMencionados,
  clientesNombrados,
  cuadraConElDia,
  DatosDeCita,
  DeSiempre,
  DiaDelMensaje,
  diaNuevoQueDice,
  diasDelMensaje,
  diasQuePuedeSer,
  guardarHuecosDeLaBusqueda,
  hablaDeAlguienSinNombre,
  hablaDeUnTercero,
  hayOtroClienteDespues,
  HuecoNegocio,
  huecoParaElModelo,
  llamaPorOtro,
  LoQuePidePara,
  loQuePideParaElCliente,
  MemoriaNegocio,
  palabrasDeUnNombre,
  MoverPedido,
  moverPedidoVigente,
  nombraA,
  nombraAOtraPersona,
  nombreEntreComillas,
  noQuiereMoverla,
  olvidarCitaAMover,
  olvidarMoverPedido,
  OtraCitaDelCliente,
  palabraQueNoEsPersona,
  palabrasParecidas,
  paraNadieEnConcreto,
  PedidoDelMensaje,
  pedidosDelMensaje,
  PersonaNombrada,
  personasDelMensaje,
  pideAdelantar,
  pideElMismoProfesional,
  pideLaMismaHora,
  pideLoDeSiempre,
  pideMoverCita,
  pideMoverEnContexto,
  pideReservaNueva,
  pideRetrasar,
  ponerPropuesta,
  preguntaQuienEstaLibre,
  PropuestaDescartada,
  PropuestaNegocio,
  propuestaDescartada,
  propuestaVigente,
  recordarCitaHecha,
  recordarCliente,
  recordarProfesional,
  recordarServicio,
  seRefiereAUnCliente,
  ServicioPorIdioma,
  siguienteRefNegocio,
  soloNombraAlCliente,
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
import {
  fechaDeLaCitaAlDia,
  PreguntaDeSiempreNegocio,
  textoNegocioLoQueFalta,
  textoNegocioPreguntaDeSiempre,
} from './textos-fijos-negocio';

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
   * La pregunta de lo de siempre que se mandó hacer en este turno (un
   * cliente nuevo, sin sede o sin servicio en el mensaje): tras confirmar
   * su alta, la hace el texto fijo (R8A-7).
   */
  preguntaDeSiempre?: PreguntaDeSiempreNegocio | null;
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
   * El mensaje anterior que escribió (o el texto del botón que tocó), si
   * lo hay: lo que este contesta. «Resérvale a Ana un corte» y luego
   * «mañana a las 10»: esos huecos son de Ana (L32).
   */
  mensajeAnterior?: string | null;
  /**
   * El que escribió (o tocó) antes del anterior, si lo hay: «¿quién está
   * libre…?», «el de las 10 con Marco» y luego «Para David Ortiz»: ese
   * hueco ya lo eligió (duodécima ronda, B4).
   */
  mensajeAntesDelAnterior?: string | null;
  /**
   * Los huecos que ya eligió y que en este turno ya se le mandó preparar
   * en vez de buscar otra vez (huecoQueEligio): otra búsqueda no se para
   * (si ya no está libre, que busque).
   */
  huecosElegidosDichos?: string[];
  /**
   * Los cliente_ref a los que la agenda ya les quitó el filtro en este
   * turno (el mensaje preguntaba por la agenda en general): si vuelve a
   * pedir la de ese cliente, se respeta.
   */
  agendaSinFiltro?: string[];
  /**
   * El botón que tocó en este turno (accion.tipo), si tocó uno: tras
   * «elegir_cliente», la agenda no se filtra por una sede ni por un
   * profesional que nadie pidió.
   */
  boton?: string | null;
  /**
   * Los nombres de los profesionales del negocio, leídos una vez en el
   * turno y solo si hace falta: «la de Lucía» puede ser de una
   * profesional, no de una clienta.
   */
  profesionalesDelNegocio?: string[];
  /**
   * Lo que buscó buscar_cliente en este turno (las palabras del nombre) y
   * a quién dio: esas palabras son de esos clientes aunque no salgan en su
   * nombre («Pepa» que da Josefa por su email). E1 no los rechaza (R5M-07).
   */
  nombresBuscados?: Array<{ palabras: string[]; ids: number[] }>;
  /**
   * Los nombres que buscar_cliente buscó en este turno sin dar con nadie
   * (sus palabras, como en nombresBuscados): ya se buscaron, así que la
   * guarda de R9A-8 no vuelve a mandar buscarlos (revisión R9C-1).
   */
  nombresSinCliente?: string[][];
  /**
   * Ya se le mandó en este turno buscar antes al cliente de la reserva
   * (R9A-8): otra búsqueda de huecos del turno no se para (revisión R9C-1:
   * un aviso por turno, sin bucle).
   */
  avisoBuscarAntesAlCliente?: boolean;
  /**
   * buscar_cliente buscó en este turno a alguien de su equipo, que no es
   * un cliente (prueba en vivo del 25/12 por la noche, H1 y H4): su nombre
   * y, si con él eligió por escrito uno de los huecos de «¿quién está
   * libre…?» («El de las 10 con Ivan Torres»), ese hueco (se le pregunta
   * para quién es, como al tocarlo); o si pedía huecos o una reserva con
   * él sin que nadie dijera el servicio (se le pregunta cuál).
   */
  profesionalSinCliente?: {
    nombre: string;
    hueco?: HuecoNegocio;
    preguntaElServicio?: boolean;
  };
  /**
   * Los clientes cuya reserva del mensaje ya se buscó en este turno, con
   * su hora libre («… resérvale a Ana un corte a las 16:00…»): otra
   * búsqueda igual ya no es la suya, sino la del que solo pide huecos
   * (vivo 24/12, H1: la segunda búsqueda de la 3607 era la de David). Sin
   * su hora, no se apunta (R7B-3).
   */
  reservasBuscadas?: number[];
  /**
   * Los clientes del mensaje que solo piden huecos y a los que ya se les
   * buscaron en este turno, salieran o no (lo que falta del mensaje, H1).
   */
  huecosBuscadosPara?: number[];
  /**
   * Lo de siempre de cada cliente (users.id), leído una vez en el turno y
   * solo si hace falta (undécima ronda); null si no se pudo leer.
   */
  loDeSiempre?: Map<number, LoDeSiempre | null>;
}

/** Una cita de lo habitual de un cliente (sin las anuladas): dónde y de qué. */
export interface CitaDeLoHabitual {
  sedeId: number;
  serviceId: number;
  /** cuándo es (sin ella, cuenta como ya pasada) */
  horaInicio?: Date | string | null;
}

/** Una cita de lo habitual, como la lee la base de datos. */
interface FilaDeLoHabitual extends CitaDeLoHabitual {
  userId: number;
  profesionalId: number;
  profesional?: { nombre?: string } | null;
  service?: {
    translations?: Array<{ language: string; name: string }>;
  } | null;
}

/**
 * Lo de siempre de un cliente para una reserva nueva en que no se dice la
 * sede o el servicio (undécima ronda, decisión del dueño: «usa la sede y
 * el servicio donde más va ese cliente, y lo dice»), de sus citas de lo
 * habitual: los últimos MESES_LO_HABITUAL meses, sin las anuladas ni en
 * las que no vino, ni las que solo alargan otra (las hechas y las
 * pendientes o confirmadas, pasadas o próximas: nada da por hechas las
 * pasadas). Cada cosa, solo si gana una: con un empate, ninguna. Y solo
 * si ha venido alguna vez (una cita ya pasada, R8B-3) y tiene al menos
 * MIN_CITAS_DE_SIEMPRE: con una sola visita no hay «de siempre» (R8A-12).
 */
export interface LoDeSiempre {
  /** el servicio que más se ha hecho */
  servicioId: number | null;
  /** la sede en que más ha estado, con cualquier servicio */
  sedeId: number | null;
  /** de cada servicio que se ha hecho, la sede en que más (null: empatan) */
  sedeDelServicio: Map<number, number | null>;
  /** cuántas citas se miraron (0: cliente nuevo) */
  citas: number;
  /** si alguna ya pasó (si no, aún no ha venido: solo tiene citas por venir) */
  vino: boolean;
}

/** Las citas que hacen falta para que algo sea «de siempre» (R8A-12). */
const MIN_CITAS_DE_SIEMPRE = 2;

/** El que más sale, si gana uno solo; sin ninguno o con un empate, null. */
function elQueMasSale(ids: readonly number[]): number | null {
  const veces = new Map<number, number>();
  for (const id of ids) veces.set(id, (veces.get(id) ?? 0) + 1);
  const orden = [...veces].sort((x, y) => y[1] - x[1]);
  if (!orden.length || orden[1]?.[1] === orden[0][1]) return null;
  return orden[0][0];
}

/** Lo de siempre de un cliente, de sus citas de lo habitual (ver LoDeSiempre). */
export function loDeSiempreDe(
  citas: readonly CitaDeLoHabitual[],
  ahora = Date.now(),
): LoDeSiempre {
  const vino = citas.some(
    (c) => c.horaInicio == null || new Date(c.horaInicio).getTime() < ahora,
  );
  const cuenta = vino && citas.length >= MIN_CITAS_DE_SIEMPRE;
  const sedeDelServicio = new Map<number, number | null>();
  if (cuenta) {
    for (const servicioId of new Set(citas.map((c) => c.serviceId))) {
      sedeDelServicio.set(
        servicioId,
        elQueMasSale(
          citas.filter((c) => c.serviceId === servicioId).map((c) => c.sedeId),
        ),
      );
    }
  }
  return {
    servicioId: cuenta ? elQueMasSale(citas.map((c) => c.serviceId)) : null,
    sedeId: cuenta ? elQueMasSale(citas.map((c) => c.sedeId)) : null,
    sedeDelServicio,
    citas: citas.length,
    vino,
  };
}

/**
 * Por qué no tiene nada «de siempre» con tan pocas citas: ninguna, solo
 * por venir o una sola visita. Null si tiene bastantes.
 */
function conPocasCitas(l: LoDeSiempre): string | null {
  if (l.citas === 0) {
    return `no tiene citas en tus sedes de los últimos ${MESES_LO_HABITUAL} meses`;
  }
  if (!l.vino) return 'aún no ha venido: solo tiene citas por venir';
  if (l.citas < MIN_CITAS_DE_SIEMPRE) {
    return `solo ha venido una vez en los últimos ${MESES_LO_HABITUAL} meses`;
  }
  return null;
}

/** Por qué no tiene un servicio de siempre, para decírselo al modelo. */
function porQueSinServicioDeSiempre(l: LoDeSiempre): string {
  return (
    conPocasCitas(l) ??
    (l.servicioId != null
      ? 'el de siempre ya no se puede reservar en tus sedes'
      : 'no se ha hecho uno más que los otros')
  );
}

/**
 * A la reserva nueva de un cliente no le dicen el servicio y no tiene uno
 * de siempre: que no busque nada y que pregunte, en una frase (con la
 * sede, si también falta: una sola pregunta).
 */
function errorSinServicioDeSiempre(
  nombre: string,
  porQue: string,
  pregunta: PreguntaDeSiempreNegocio,
): string {
  return `Para ${nombreEntreComillas(nombre)} el mensaje no dice el servicio y no tiene uno de siempre (${porQue}): no busques ni prepares nada. Pregúntale de tú qué servicio${pregunta.sedes.length ? ' y en qué sede' : ''}, en una frase: «${textoNegocioPreguntaDeSiempre(pregunta, 'es')}».`;
}

/**
 * La sede de siempre para ese servicio: la que gana en sus citas de ese
 * servicio (los cortes de Ana, 5 a 0 en Demo Playa; las manicuras de
 * David, 3 a 1 en Demo Centro, aunque con todo va más a Demo Playa) o, si
 * nunca se lo ha hecho o empatan, la que gana con todo. Null si tampoco.
 */
export function sedeDeSiempre(
  l: LoDeSiempre,
  servicioId: number,
): number | null {
  return l.sedeDelServicio.get(servicioId) ?? l.sedeId;
}

/**
 * Lo que la reserva de un cliente toma de lo de siempre (undécima ronda):
 * el error si no cuadra (que busque otra cosa o que pregunte) o lo que
 * salió de lo de siempre (para decirlo).
 */
type LoDeSiempreEnLaReserva =
  | { error: string; resumen: string }
  | { deSiempre: DeSiempre | null };

/**
 * Lo que el mensaje no le dice a la reserva de un cliente (undécima
 * ronda): la sede, el servicio o los dos. Null si no aplica.
 */
interface SinDecir {
  sede: boolean;
  servicio: boolean;
  /** «reservo» si le pide reservar; si solo pide huecos, «busco» */
  verbo: 'reservo' | 'busco';
  /**
   * pide «lo de siempre» (R8A-9): vale lo de siempre si lo tiene; si no,
   * no se pregunta aquí (el modelo pregunta qué le hace, como antes)
   */
  loDeSiempre?: boolean;
}

/**
 * Lo que el mensaje pide para otro cliente y el turno aún no le da (vivo
 * 24/12, H1): la nota de una vuelta más para el modelo (null si ya se le
 * buscó y no salió nada) y la frase fija si aun así sigue faltando.
 */
export interface LoQueFaltaDelMensaje {
  clienteId: number;
  nota: string | null;
  linea: string;
}

/** Lo que algo ejecutó de verdad (para el filtro de afirmaciones). */
export interface EjecutadaEnElTurno {
  tipo: TipoPropuestaNegocio;
  clienteNombre: string | null;
  /** un alta: lo demás que pedía su mensaje, con lo que se sigue (R6B-3) */
  loDemas?: string;
  /**
   * Una reserva que era el primer paso de llevar a su sede una cita del
   * cliente de otra (M1): esa cita. El texto pregunta si se prepara ya su
   * cancelación; no se prepara ni se cancela nada sin su «sí».
   */
  cancelarDespues?: OtraCitaDelCliente;
  /**
   * El id (appointments.id) de esa cita: si el texto ofrece preparar su
   * cancelación, la memoria la apunta y su «sí» solo prepara esa
   * (revisión R9C-4).
   */
  cancelarDespuesCitaId?: number;
  /**
   * Una cancelación cuya propuesta decía la sede (conSuSede: el cliente
   * tiene otra cita a esa hora en otra sede): su «Hecho» también la dice
   * (revisión H5).
   */
  conSuSede?: true;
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
  /**
   * confirmar con la referencia de una propuesta que se descartó antes
   * (otra la reemplazó, dijo que no o se puso a mover una cita): cuál era
   * y por qué. No se hizo nada.
   */
  descartadaAntes?: PropuestaDescartada;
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
  campo: 'servicio_id' | 'profesional_id' | 'sede_id',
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
/** Alguien de su equipo que se llama como lo que se buscó (H1, H4), con sus sedes de su catálogo. */
interface ProfesionalDelEquipo {
  id: number;
  nombre: string;
  sedes: Array<{ id: number; nombre: string }>;
}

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
 * El cliente del mensaje aún no está (prueba en vivo del 25/12 por la
 * noche, S4, 3900-3901): buscar_cliente lo buscó en este turno por su
 * nombre sin dar con nadie (ni era alguien de su equipo) y el mensaje no
 * nombra a ningún cliente que el chat conozca. Hasta saber quién es, no se
 * le pregunta el servicio: solo por el cliente.
 */
export function clienteSinEncontrar(t: TurnoHerramientasNegocio): boolean {
  return (
    !!t.nombresSinCliente?.length &&
    !t.profesionalSinCliente &&
    clientesMencionados(t.ctx, t.mensaje).length === 0
  );
}

/**
 * Lo que se le dice al modelo cuando el cliente del mensaje aún no está
 * (S4, 3900-3901): que pregunte solo por él, no también el servicio.
 */
const SOLO_EL_CLIENTE =
  'buscar_cliente no ha encontrado al cliente de este mensaje: aún no sabes para quién es. No le preguntes ahora qué servicio: pregúntale solo por el cliente, como dice buscar_cliente (si su nombre está bien escrito, o su email o su teléfono), en una sola pregunta. El servicio, cuando sepas quién es.';

/**
 * Palabras que no son de ningún servicio: el día, la hora, la reserva o
 * el hueco («Busca huecos para David el lunes por la tarde»: buscar
 * «tarde» no es buscar un servicio; vivo 24/12, 3641).
 */
const NO_SON_DE_UN_SERVICIO = new Set([
  'servicio',
  'servicios',
  'cita',
  'citas',
  'reserva',
  'reservas',
  'hueco',
  'huecos',
  'hora',
  'horas',
  'dia',
  'dias',
  'semana',
  'manana',
  'tarde',
  'noche',
  'mediodia',
  'hoy',
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
  'service',
  'services',
  'appointment',
  'booking',
  'slot',
  'slots',
  'morning',
  'afternoon',
  'evening',
  'today',
  'tomorrow',
  /* los meses, los días en inglés y lo que señala un día («el 12 de
     enero», «la semana que viene», «on Monday 11 January»): tampoco son
     un servicio (undécima ronda, 3732) */
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'setiembre',
  'octubre',
  'noviembre',
  'diciembre',
  'pasado',
  'proximo',
  'proxima',
  'siguiente',
  'january',
  'february',
  'march',
  'april',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  'next',
  'week',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
]);

/**
 * Palabras de una orden o de relleno, que tampoco son un servicio
 * («busca huecos para David Ortiz el martes 12»: no dice ninguno).
 */
const ORDENES_Y_RELLENO = new Set([
  'busca',
  'buscale',
  'buscales',
  'buscame',
  'buscar',
  'buscas',
  'mira',
  'mirale',
  'mirame',
  'mirar',
  'miras',
  'reserva',
  'reservale',
  'reservalo',
  'reservala',
  'reservaselo',
  'reservasela',
  'reservas',
  'reservar',
  'reservame',
  'apunta',
  'apuntale',
  'apuntalo',
  'apuntala',
  'apuntaselo',
  'apuntas',
  'ponle',
  'ponlo',
  'ponla',
  'pones',
  'hazle',
  'haces',
  'hacer',
  'dale',
  'tiene',
  'tienes',
  'tienen',
  'quiero',
  'quiere',
  'puedes',
  'podrias',
  'porfa',
  'favor',
  'gracias',
  'hola',
  'tambien',
  'luego',
  'despues',
  'otro',
  'otra',
  'otros',
  'otras',
  'este',
  'esta',
  'estos',
  'estas',
  'mismo',
  'misma',
  'todo',
  'toda',
  'algo',
  'alguno',
  'alguna',
  'dime',
  'dile',
  'pero',
  'como',
  'cuando',
  'donde',
  'libre',
  'libres',
  'find',
  'book',
  'look',
  'check',
  'also',
  'then',
  'same',
  'that',
  'this',
  'them',
  'their',
  'please',
  'thanks',
  'time',
  'free',
  'some',
  /* muletillas y otras formas de pedir la reserva («Vale, resérvale a
     David…», «Agéndale a David…», «…, que me lo ha pedido», «Schedule
     David…», «Get David booked…»): tampoco dicen un servicio (R8A-5) */
  'vale',
  'pues',
  'bueno',
  'buena',
  'ahora',
  'perfecto',
  'perfecta',
  'genial',
  'venga',
  'vamos',
  'entonces',
  'mejor',
  'claro',
  'okey',
  'okay',
  'listo',
  'porfi',
  'agenda',
  'agendale',
  'agendalo',
  'agendala',
  'agendales',
  'agendaselo',
  'agendasela',
  'agendame',
  'agendar',
  'agendas',
  'ponme',
  'ponles',
  'ponselo',
  'ponsela',
  'poner',
  'ponerle',
  'apuntame',
  'apuntales',
  'apuntar',
  'apuntasela',
  'reservales',
  'hazme',
  'hazlo',
  'pedido',
  'pidio',
  'pide',
  'piden',
  'pedir',
  'llamado',
  'llama',
  'llamo',
  'necesita',
  'necesito',
  'quieres',
  'querria',
  'quisiera',
  'puede',
  'pueden',
  'podria',
  'podemos',
  'venir',
  'viene',
  'nuevo',
  'nueva',
  'sure',
  'great',
  'perfect',
  'well',
  'right',
  'alright',
  'thank',
  'just',
  'yeah',
  'cool',
  'fine',
  'good',
  'actually',
  'instead',
  'again',
  'booked',
  'schedule',
  'scheduled',
  'reserve',
  'reserved',
  'make',
  'give',
  'want',
  'wants',
  'need',
  'needs',
  'would',
  'could',
  'like',
  'have',
  'take',
  'pencil',
  'squeeze',
  'from',
  'there',
  'here',
  'asked',
  'called',
  'client',
  'customer',
  /* «lo de siempre», «lo habitual», «the usual»: pide lo de siempre, no
     dice un servicio (R8A-9) */
  'siempre',
  'habitual',
  'costumbre',
  'usual',
  'always',
]);

/**
 * Servicios de tres letras, que no se miran como los de cuatro o más:
 * «a cut» es el corte («Haircut»), «a dye» el tinte, «a wax» la
 * depilación (R8A-4).
 */
const SERVICIOS_DE_TRES_LETRAS = new Set(['cut', 'dye', 'wax']);

/**
 * ¿Tiene cada palabra escrita una palabra parecida en el nombre, cada una
 * la suya («marta reyez» y «Marta Reyes»; «hugo serano» y «Hugo
 * Serrano»)? Ver palabrasParecidas.
 */
function cadaPalabraTieneLaSuya(escritas: string[], nombre: string): boolean {
  const suyas = palabrasDe(nombre);
  const usadas = new Set<number>();
  const asignar = (i: number): boolean => {
    if (i === escritas.length) return true;
    for (let j = 0; j < suyas.length; j++) {
      if (usadas.has(j) || !palabrasParecidas(escritas[i], suyas[j])) continue;
      usadas.add(j);
      if (asignar(i + 1)) return true;
      usadas.delete(j);
    }
    return false;
  };
  return escritas.length > 0 && escritas.length <= 6 && asignar(0);
}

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
 * Lo que va justo antes del nombre de un sitio: «en Playa», «pásala a
 * Playa», «at Playa» (R6A-8). «De» y «del», solo con lo que nombra una sede
 * delante (CABEZA_DE_UNA_SEDE): «un día de playa» no es una sede.
 */
const ANTES_DE_UNA_SEDE = new Set([
  'en',
  'desde',
  'a',
  'sede',
  'in',
  'at',
  'from',
  'to',
]);

/**
 * Lo que señala una sede delante de «de» o «del» y una palabra suya: «la de
 * la playa», «el del centro», «la sede de playa», «el local de la playa»,
 * «la agenda de la playa» (prueba en vivo del 24/12, 3658 y 3663). Otra
 * cosa delante no la señala: «viene de la playa», «un día de playa».
 */
const CABEZA_DE_UNA_SEDE = new Set([
  'la',
  'el',
  'las',
  'los',
  'sede',
  'sedes',
  'local',
  'salon',
  'tienda',
  'peluqueria',
  'centro',
  'sucursal',
  'establecimiento',
  'estudio',
  'sitio',
  'agenda',
  'cita',
  'citas',
  'reserva',
  'reservas',
  'hueco',
  'huecos',
  'horario',
  'equipo',
]);

/**
 * Lo que va justo detrás del nombre de un sitio en inglés: «the playa
 * one», «the playa location», «the playa schedule», «any playa
 * appointments». «At the playa» no: es como «en la playa».
 */
const DETRAS_DE_UNA_SEDE = new Set([
  'one',
  'location',
  'branch',
  'salon',
  'shop',
  'store',
  'site',
  'venue',
  'studio',
  'place',
  'schedule',
  'calendar',
  'appointments',
  'bookings',
  'team',
]);

/**
 * Lo que nombra un sitio del negocio, como en CABEZA_DE_UNA_SEDE y
 * DETRAS_DE_UNA_SEDE (en singular y en plural): «la otra sede», «el otro
 * sitio», «the other studio». «Centro comercial» no es un sitio suyo.
 */
const SITIOS = String.raw`(?:sedes?|local(?:es)?|salon(?:es|s)?|tiendas?|peluquerias?|centros?(?!\s+comercial)|sucursal(?:es)?|establecimientos?|estudios?|sitios?|locations?|branch(?:es)?|shops?|stores?|sites?|venues?|studios?|places?)`;

/** Lo que en un negocio solo es una sede suya, aun sin artículo: «otra sede», «another branch». */
const SOLO_SEDES = String.raw`(?:sedes?|sucursal(?:es)?|locations?|branch(?:es)?)`;

/**
 * Lo que puede ir detrás de «en la otra» o «en el otro» solos para que sea
 * una sede: nada, un signo, o una palabra de enlace o del día («en la otra
 * el viernes»). «En la otra semana» o «en el otro hueco», no.
 */
const TRAS_LA_OTRA = String.raw`(?=\s*(?:$|[,.;:!?)]|(?:el|la|los|las|a|al|para|con|y|e|o|pero|que|hoy|manana|pasado|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b))`;

/**
 * «La otra sede», «el otro local», «el otro sitio», «the other location»,
 * «another branch», «en la otra el viernes», «at the other one». Con
 * artículo delante señala un sitio del negocio; sin él, solo «sede»,
 * «sucursal», «location» y «branch»: «otra peluquería», «otro centro
 * comercial» o «another salon» pueden ser la competencia y no son una sede
 * suya (R7A-1, R7A-9).
 */
const OTRA_SEDE = new RegExp(
  [
    String.raw`\b(?:la|el|las|los)\s+(?:otra|otro|otras|otros)\s+${SITIOS}\b`,
    String.raw`\bthe\s+other\s+${SITIOS}\b`,
    String.raw`\b(?:otra|otro|otras|otros|other|another)\s+${SOLO_SEDES}\b`,
    String.raw`\ben\s+(?:la\s+otra|el\s+otro)${TRAS_LA_OTRA}`,
    String.raw`\b(?:at|in)\s+the\s+other\s+one\b`,
  ].join('|'),
);

/**
 * ¿Nombra el mensaje «la otra sede» (OTRA_SEDE) sin negarla? «Aquí, no en
 * la otra sede» no la pide (R7A-2). Como en negadasDe, el «no» que abre el
 * mensaje o el de «si no» no niegan.
 */
function nombraOtraSede(mensaje: string): boolean {
  const texto = normalizarClave(mensaje);
  const todas = new RegExp(OTRA_SEDE.source, 'g');
  for (const m of texto.matchAll(todas)) {
    const antes = texto.slice(0, m.index);
    const negada =
      /(?:^|[^\p{L}\p{N}])(?:no|not|ni|nor|nunca|never)\s+(?:(?:sea|es|este|be)\s+)?(?:(?:en|a|at|in|to)\s+)?$/u.exec(
        antes,
      );
    const delante = negada ? antes.slice(0, negada.index).trim() : '';
    if (!negada || !delante || /\b(?:si|if)$/.test(delante)) return true;
  }
  return false;
}

/**
 * ¿Nombra el texto a alguno de esos profesionales (su nombre de pila o un
 * apellido, de 3 letras o más)? No cuentan las palabras de `noSon` (los
 * clientes que conoce el chat y las sedes): «Resérvale a Ana Fernandez…»
 * no nombra a Lucia Fernandez (undécima ronda: un profesional nombrado
 * fija la sede).
 */
function nombraAUnProfesional(
  texto: string,
  profesionales: readonly string[],
  noSon: readonly string[],
): boolean {
  const ajenas = new Set(noSon.flatMap((n) => palabrasDe(n)));
  const escritas = new Set(palabrasDe(texto).filter((w) => !ajenas.has(w)));
  return profesionales.some((n) =>
    palabrasDe(n).some((w) => w.length >= 3 && escritas.has(w)),
  );
}

/**
 * Las palabras de quien solo dice para quién es el hueco que ya eligió
 * («Ese hueco es para David Ortiz», «Vale, resérvaselo a David Ortiz,
 * gracias», «That slot is for David Ortiz», «It's for David Ortiz,
 * thanks»), sin tildes ni mayúsculas. Con ellas, el nombre del cliente y
 * lo que ya es ese hueco (su día, su hora, su profesional, su sede y su
 * servicio), el mensaje no pide otra cosa (pideOtraCosaQueElHueco, B4).
 * Cualquier otra («pero», «no», «sin», «tarde», «semana», «playa»,
 * «siempre», «but», «later»), sí (revisión R9A-1 a R9A-3 y R9B-1). Lo que
 * dice otra cosa (DICE_OTRA_COSA) se mira antes, así que la lista también
 * lleva cortesías, verbos de reservar, pronombres y tratamientos («Mil
 * gracias», «Agéndaselo», «va a ser», «el Sr. Ortiz», «Can you book it»,
 * «Reserve it», «Alright»: revisión R9C-3).
 */
const SOLO_DICE_PARA_QUIEN = new Set([
  ...'mil muchisimas muchisimo acuerdo muy bien estupendo estupenda fenomenal guay excelente super buenos que hora'.split(
    ' ',
  ),
  ...'alright all right awesome excellent lovely nice cheers lot very much pls plz ty time'.split(
    ' ',
  ),
  ...'agendaselo agendasela agendar agendarlo agendarla agendarle agendarselo agendarsela agendas preparaselo preparasela preparar prepararlo prepararla prepararle prepararselo prepararsela preparas reservar reservarlo reservarla reservarle reservarselo reservarsela reservas apuntar apuntarlo apuntarla apuntarle apuntarselo apuntarsela apuntas poner ponerlo ponerla ponerle ponerselo ponersela pones guardale guardalo guardala guardaselo guardasela guardar guardarlo guardarla guardas metele metelo metela meteselo metesela hazle hazlo hazla haz hacer hacerle puedes podrias puede podria quiero ser sea seria'.split(
    ' ',
  ),
  ...'reserve reserved booked schedule scheduled get make set up hold save give can could would will shall do want like to be going gonna i we d ll ve m'.split(
    ' ',
  ),
  ...'se selo sela me te nos ella he she they his their us'.split(' '),
  ...'sr sra srta sres sras d dna dr dra senorita miss sir madam'.split(' '),
  'es',
  'era',
  'sera',
  'va',
  'para',
  'pa',
  'ese',
  'esa',
  'eso',
  'este',
  'esta',
  'esto',
  'aquel',
  'aquella',
  'mismo',
  'misma',
  'hueco',
  'cita',
  'reserva',
  'turno',
  'nombre',
  'un',
  'uno',
  'una',
  'el',
  'la',
  'lo',
  'los',
  'las',
  'le',
  'de',
  'del',
  'a',
  'al',
  'en',
  'con',
  'y',
  'e',
  'si',
  'vale',
  'ok',
  'okey',
  'okay',
  'perfecto',
  'perfecta',
  'genial',
  'gracias',
  'porfa',
  'porfi',
  'por',
  'favor',
  'pues',
  'entonces',
  'bueno',
  'venga',
  'listo',
  'claro',
  'hola',
  'buenas',
  'oye',
  'mira',
  'muchas',
  'porfavor',
  'xfa',
  'cliente',
  'mi',
  'senor',
  'senora',
  'don',
  'dona',
  'reservale',
  'reservalo',
  'reservala',
  'reservaselo',
  'reservasela',
  'ponle',
  'ponlo',
  'ponla',
  'ponselo',
  'ponsela',
  'apuntale',
  'apuntalo',
  'apuntala',
  'apuntaselo',
  'apuntasela',
  'agendale',
  'agendalo',
  'agendala',
  'dale',
  'daselo',
  'dasela',
  'preparale',
  'preparalo',
  'preparala',
  'that',
  'this',
  'the',
  'same',
  'one',
  'slot',
  'appointment',
  'booking',
  'name',
  'is',
  'it',
  'its',
  's',
  'for',
  'at',
  'on',
  'with',
  'and',
  'yes',
  'yeah',
  'yep',
  'sure',
  'great',
  'perfect',
  'cool',
  'fine',
  'good',
  'please',
  'thanks',
  'thank',
  'you',
  'so',
  'then',
  'book',
  'put',
  'in',
  'down',
  'him',
  'her',
  'them',
  'go',
  'ahead',
  'hi',
  'hello',
  'hey',
  'thx',
  'client',
  'customer',
  'my',
  'mr',
  'mrs',
  'ms',
]);

/** Los días de la semana y los meses, sin tildes, en los dos idiomas (0 = domingo; 0 = enero). */
const DIAS_DE_LA_SEMANA = [
  ['domingo', 'sunday'],
  ['lunes', 'monday'],
  ['martes', 'tuesday'],
  ['miercoles', 'wednesday'],
  ['jueves', 'thursday'],
  ['viernes', 'friday'],
  ['sabado', 'saturday'],
];
const MESES_DEL_ANO = [
  ['enero', 'january'],
  ['febrero', 'february'],
  ['marzo', 'march'],
  ['abril', 'april'],
  ['mayo', 'may'],
  ['junio', 'june'],
  ['julio', 'july'],
  ['agosto', 'august'],
  ['septiembre', 'setiembre', 'september'],
  ['octubre', 'october'],
  ['noviembre', 'november'],
  ['diciembre', 'december'],
];

/**
 * ¿Pregunta por las citas que ya tiene alguien, sin tildes? «¿Tiene Marina
 * Nunez una cita para mañana?», «¿Marina Nunez tiene una cita a las 10?»,
 * «¿Hay una cita para Marina Nunez mañana?», «Does Marina Nunez have an
 * appointment for tomorrow?», «Is there an appointment for Marina?»
 * (revisión R9C-6). «Tiene que tener una cita» o «¿hay una cita libre…?»
 * sí piden una.
 */
const PREGUNTA_POR_SUS_CITAS =
  /\b(?:tiene|tienen|tenia|tenian|tendra|tendran)\b(?!\s+que\b)(?:\s+[\p{L}'-]+){0,4}?\s+(?:una|alguna|otra|ninguna)\s+(?:cita|reserva|turno)s?\b(?!\s+(?:libre|disponible)s?\b)|\b(?:hay|habia|habra)\s+(?:una|alguna|otra|ninguna)\s+(?:cita|reserva|turno)s?\b(?!\s+(?:libre|disponible)s?\b)|\b(?:does|do|did|has|have|had)\b(?:\s+[\p{L}'-]+){1,4}?\s+(?:have|got)\s+(?:an?|any|another)\s+(?:appointment|booking)s?\b(?!\s+(?:free|available|open)\b)|\b(?:is|are|was|were)\s+there\s+(?:an?|any|another)\s+(?:appointment|booking)s?\b(?!\s+(?:free|available|open)\b)/u;

/**
 * ¿Pide una cita con otras palabras que una orden de reservar? «Quiero una
 * cita para Marina Nunez», «Marina Nunez quiere cita», «necesita una hora»,
 * «Marina Nunez wants an appointment», «an appointment for Marina»
 * (ORDEN_DE_RESERVA no los ve). Para la pregunta de lo de siempre (NU2;
 * revisión R9A-6). Frase a frase, sin las que preguntan por las citas que
 * ya tiene alguien («¿Tiene Marina Nunez una cita para mañana?»: miran la
 * agenda, no piden una; revisión R9C-6).
 */
function pideUnaCita(texto: string | null | undefined): boolean {
  if (!texto) return false;
  return normalizarClave(texto)
    .split(/[.!?¿¡;]+/)
    .some(
      (f) =>
        !PREGUNTA_POR_SUS_CITAS.test(f) &&
        /\b(?:quiero|quiere|quieren|queria|quisiera|necesito|necesita|necesitan|pide|pido|pidio)\s+(?:una\s+|otra\s+)?(?:cita|reserva|turno|hora)\b|\b(?:una|otra)\s+cita\s+(?:para|a)\b|\b(?:wants?|needs?|would\s+like)\s+(?:an?\s+|another\s+)?(?:appointment|booking)\b|\ban?\s+appointment\s+for\b/.test(
          f,
        ),
    );
}

/**
 * ¿Pide dar de alta a alguien como cliente («dala de alta», «regístralo»,
 * «es una clienta nueva», «add her as a new client»)? Solo así se da de
 * alta como cliente a alguien de su equipo (prueba en vivo del 25/12 por
 * la noche, H1).
 */
function pideElAlta(texto: string | null | undefined): boolean {
  if (!texto) return false;
  return /\b(?:alta|registr\w*|nuev[oa]s?\s+client[ea]s?|client[ea]s?\s+nuev[oa]s?|como\s+client[ea]|new\s+(?:client|customer)s?|register\w*|sign\s+(?:\w+\s+)?up|as\s+an?\s+(?:new\s+)?(?:client|customer))\b/.test(
    normalizarClave(texto),
  );
}

/** Todas las palabras de un texto, sin tildes ni mayúsculas (también las cortas). */
const palabrasSueltas = (texto: string) =>
  normalizarClave(texto)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Los días y los meses abreviados, sin tildes, en los dos idiomas («Tue», «Jan», «mié.», «ene.»). */
const DIAS_Y_MESES_ABREVIADOS = new Set([
  ...'lun mar mie jue vie sab dom mon tue tues wed thu thur thurs fri sat sun'.split(
    ' ',
  ),
  ...'ene feb abr may jun jul ago sep sept set oct nov dic jan apr aug dec'.split(
    ' ',
  ),
]);

/**
 * Las fiestas y lo que se escribe con mayúscula para decir cuándo
 * («para Navidad», «for Christmas», «para Fin de Año»), sin tildes.
 * «Reyes» solo sola o con «Magos» (también es un nombre y un apellido).
 */
const FIESTAS = new Set(
  'navidad navidades nochebuena nochevieja christmas xmas easter thanksgiving halloween carnaval carnavales pascua pascuas valentine valentines san fin puente'.split(
    ' ',
  ),
);

/**
 * ¿Es un día, un mes, una fiesta, una sede o una palabra que no es de
 * nadie, y no alguien? «for Tuesday», «for January 12», «para Demo
 * Centro» (revisión R9A-8: no se manda buscar antes a ese cliente); «for
 * Jan 12», «for Tue 12 Jan», «para Navidad» (revisión R9C-5). Un día o un
 * mes abreviados, solo con una cifra o con otro día o mes detrás
 * (`despues`: lo que sigue al nombre en el mensaje): «Jan Novak» es
 * alguien.
 */
function noEsAlguien(
  nombre: string,
  sedes: { nombre: string }[],
  despues = '',
): boolean {
  const suyas = palabrasSueltas(nombre);
  const primera = suyas[0] ?? '';
  const esDiaOMes = (w: string) =>
    [...DIAS_DE_LA_SEMANA, ...MESES_DEL_ANO].some((x) => x.includes(w));
  const siguiente =
    suyas[1] ??
    /^[.,]?\s*([\p{L}\p{N}]+)/u.exec(normalizarClave(despues))?.[1] ??
    '';
  return (
    esDiaOMes(primera) ||
    ['hoy', 'manana', 'today', 'tomorrow', 'tonight'].includes(primera) ||
    (DIAS_Y_MESES_ABREVIADOS.has(primera) &&
      (/^\d/.test(siguiente) ||
        esDiaOMes(siguiente) ||
        DIAS_Y_MESES_ABREVIADOS.has(siguiente))) ||
    FIESTAS.has(primera) ||
    (primera === 'reyes' && (suyas.length === 1 || suyas[1] === 'magos')) ||
    palabraQueNoEsPersona(primera) ||
    sedes.some((s) => {
      const deLaSede = palabrasSueltas(s.nombre);
      return suyas.every((p) => deLaSede.includes(p));
    })
  );
}

/**
 * ¿Es el nombre de uno de esos profesionales, entero, solo el de pila o
 * un apellido? Todas sus palabras, de uno mismo: «Marco», «Marco Ruiz»,
 * «Lucia»; no «Lucia Gomez», con palabras de dos (revisión R9C-1).
 */
function esDeUnProfesional(
  nombre: string,
  profesionales: readonly string[],
): boolean {
  const suyas = palabrasSueltas(nombre);
  return (
    suyas.length > 0 &&
    profesionales.some((p) => {
      const delPro = palabrasSueltas(p);
      return suyas.every((w) => delPro.includes(w));
    })
  );
}

/**
 * Un tratamiento delante del nombre, con mayúscula o sin ella y con su
 * punto o sin él: «Sra.», «señor», «Dña.», «D.», «Mrs.», «Mr» (revisión
 * R9C-8: se llega al nombre, «Soto», y no se toma «Sra» por alguien).
 */
const TRATAMIENTO = String.raw`(?:[Ss]e[ñn]or(?:it)?a|[Ss]e[ñn]or|[Dd]o[ñn]a|[Dd]on|D[ñn]a|Dª|D|[Ss]r(?:t?a|e?s|as)?|[Dd]ra?|[Mm](?:rs?|s|iss))\.?\s+`;

/**
 * El nombre que se busca, sin el artículo ni el tratamiento de delante
 * («la Sra. Soto», «Sr. Ortiz», «Mrs Nunez», «D. David Ortiz»: «Soto»,
 * «Ortiz», «Nunez», «David Ortiz»). Con él delante, buscar_cliente no
 * encontraba a nadie (prueba en vivo del 27/12, R9C-8). Si no queda un
 * nombre, el texto tal cual. En inglés, «Don» y «Dona» se quedan.
 */
export function sinTratamientoDelante(texto: string, idioma = 'es'): string {
  return tratamientoDelante(texto, idioma)?.sin ?? texto;
}

/**
 * ¿Puede ser de ese sexo quien se llama así? Sí si el tratamiento no lo
 * dice o si su nombre de pila no se sabe (revisiones REV-F-2 y REV-H-5).
 */
function delSexoDelTratamiento(
  sexo: 'mujer' | 'hombre' | null,
  nombre: string | null | undefined,
): boolean {
  if (!sexo) return true;
  const mujer = esNombreDeMujerNegocio(nombre);
  return mujer === null || mujer === (sexo === 'mujer');
}

/**
 * El tratamiento de delante de un nombre: el nombre sin él (`sin`), el
 * tratamiento sin tildes ni punto (`palabra`: «sra», «dr», «don») y el
 * sexo que dice con su artículo («la Sra.», «el Dr.»; null si no lo dice).
 * Null si no lleva, si no queda un nombre o si es «Don» o «Dona» en inglés.
 */
export function tratamientoDelante(
  texto: string,
  idioma = 'es',
): {
  sin: string;
  palabra: string;
  sexo: 'mujer' | 'hombre' | null;
} | null {
  const m = new RegExp(
    String.raw`^\s*(?:([Ll]a|[Ee]l|[Tt]he)\s+)?(${TRATAMIENTO})`,
    'u',
  ).exec(texto);
  if (!m) return null;
  /* En inglés, «Don» y «Dona» son nombres de pila («Don Johnson»):
     revisión R11C-3. */
  const palabra = normalizarClave(m[2]).replace(/[.\s]+$/, '');
  if (idioma === 'en' && /^(?:don|dona|dna)$/.test(palabra)) return null;
  const sin = texto.slice(m[0].length).trim();
  if (sin.length < 2) return null;
  return { sin, palabra, sexo: sexoDelTratamientoNegocio(palabra, m[1]) };
}

/**
 * Los nombres con mayúscula detrás de «a», «para», «for» o «book» en un
 * mensaje que pide una reserva («Resérvale a Marina Nunez…», «book Marco
 * at 10», «for Tue 12 Jan»), con lo que les sigue: puede ser un cliente,
 * pero también un profesional, un servicio, un día o una sede (R9A-8).
 * Sin el tratamiento de delante («a la Sra. Soto», «al Sr. Ortiz»:
 * «Soto», «Ortiz»).
 */
function nombresDetrasDeLaReserva(
  mensaje: string,
): Array<{ nombre: string; desde: number; despues: string }> {
  return [
    ...mensaje.matchAll(
      new RegExp(
        String.raw`\b(?:a|para|for|book|al(?=\s+${TRATAMIENTO}))\s+(?:(?:(?:la|el)\s+)?${TRATAMIENTO})?(\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’-]*)*)`,
        'gu',
      ),
    ),
  ].map((m) => {
    const hasta = m.index + m[0].length;
    return {
      nombre: m[1],
      desde: hasta - m[1].length,
      despues: mensaje.slice(hasta),
    };
  });
}

/** Las horas dichas con letra, en los dos idiomas («a las diez», «at ten»). */
const HORAS_CON_LETRA = new Map([
  ['dos', 2],
  ['tres', 3],
  ['cuatro', 4],
  ['cinco', 5],
  ['seis', 6],
  ['siete', 7],
  ['ocho', 8],
  ['nueve', 9],
  ['diez', 10],
  ['once', 11],
  ['doce', 12],
  ['two', 2],
  ['three', 3],
  ['four', 4],
  ['five', 5],
  ['six', 6],
  ['seven', 7],
  ['eight', 8],
  ['nine', 9],
  ['ten', 10],
  ['eleven', 11],
  ['twelve', 12],
]);

/**
 * Lo que dice otra cosa que el hueco que ya eligió, sea cual sea el resto
 * del mensaje: un «pero» o un «no», otro u otra, que lo cambie o lo
 * prefiera, antes o después, más tarde o más temprano, el mediodía, otra
 * semana u otro mes («but», «not», «another», «later», «next», «week»).
 * Se mira antes que la lista SOLO_DICE_PARA_QUIEN (revisión R9C-3).
 */
const DICE_OTRA_COSA =
  /\b(?:pero|sino|aunque|sin|ni|no|nunca|but|not|nor|never|without|instead|rather|except|unless|otro|otra|otros|otras|other|others|another|different|distint[oa]s?|diferentes?|cambi\w*|change\w*|else|mejor|better|prefier\w*|prefer\w*|antes|despues|luego|tarde|temprano|pronto|siguiente|proxim[oa]s?|viene|later|earlier|sooner|before|after|next|following|mas|more|menos|less|mediodia|noon|midday|semana|semanas|mes|meses|week|weeks|month|months|weekend|finde)\b/;

/**
 * Lo que va justo delante del nombre de un cliente: «para», «a», «de» («a
 * nombre de Mas»), «es», «cliente», el artículo y los tratamientos, sin
 * tildes ni punto (revisiones REV-F-1 y REV-H-3).
 */
const DELANTE_DEL_NOMBRE = new Set(
  'para a al la el de del es for to of is under cliente clienta client customer sr sra srta sres sras senor senora senorita don dona d dna dr dra doctor doctora mr mrs ms miss'.split(
    ' ',
  ),
);

/**
 * El texto sin tildes ni mayúsculas y sin lo que no dice nada del hueco:
 * los saludos («buenos días», «good morning»), «en punto», «o'clock» y lo
 * que es de su misma hora («de la mañana» a las 10, «de la tarde» a las
 * 5, «in the morning»), revisión R9C-3.
 */
function sinLoQueNoCambiaElHueco(texto: string, hh: number): string {
  const frases = [
    String.raw`buen(?:os|as)\s+(?:dias|tardes|noches)`,
    String.raw`good\s+(?:morning|afternoon|evening)`,
    String.raw`en\s+punto`,
    String.raw`o'?\s*clock`,
    ...(hh < 12
      ? [String.raw`de\s+la\s+manana`, String.raw`in\s+the\s+morning`]
      : []),
    ...(hh >= 12 && hh < 21
      ? [String.raw`de\s+la\s+tarde`, String.raw`in\s+the\s+afternoon`]
      : []),
    ...(hh >= 19
      ? [
          String.raw`de\s+la\s+noche`,
          String.raw`in\s+the\s+evening`,
          String.raw`at\s+night`,
        ]
      : []),
    ...(hh === 12 || hh === 13 ? [String.raw`del\s+mediodia`] : []),
  ];
  return normalizarClave(texto)
    .replace(/[’‘]/g, "'")
    .replace(new RegExp(String.raw`\b(?:${frases.join('|')})\b`, 'g'), ' ');
}

/**
 * ¿Dice el texto solo lo que ya es ese hueco, para ese cliente? Nada que
 * diga otra cosa (DICE_OTRA_COSA), fuera del nombre del cliente («Jordi
 * Mas») y de los nombres enteros del hueco («Corte sin lavado»), y, sin lo
 * que no cambia el hueco
 * (sinLoQueNoCambiaElHueco), cada palabra es de SOLO_DICE_PARA_QUIEN, del
 * nombre del cliente, del profesional, de la sede o del servicio del hueco
 * (`nombres`, con sus traducciones), su día de la semana, su mes, «hoy» o
 * «mañana» si lo es, o un número suyo (la hora, los minutos, el día o el
 * año: «a las 10», «a las diez y media», «10h», «12th», «10 am»).
 */
function soloDiceElHueco(
  texto: string,
  h: HuecoNegocio,
  cliente: string,
  nombres: readonly string[],
  hoy: string,
): boolean {
  const [anio, mes, dia] = h.dia.split('-').map(Number);
  const [hh, mm] = h.hora.split(':').map(Number);
  const horas = new Set([hh, hh > 12 ? hh - 12 : hh === 0 ? 12 : hh]);
  const numeros = new Set([...horas, mm, dia, anio]);
  const limpio = sinLoQueNoCambiaElHueco(texto, hh);
  /* No dicen otra cosa los nombres del hueco dichos enteros («Corte sin
     lavado», «Haircut (no wash)») ni las palabras del cliente donde se dice
     su nombre: pegadas a otra suya o tras «para», el artículo o el
     tratamiento («para Jordi Mas», «el Sr. Mas»). Un «sin», un «no» o un
     «más» sueltos, sí («…, sin Marco», «una hora más»): revisiones R10C-1,
     R11C-1 y REV-F-1. */
  const palabras = palabrasSueltas(limpio);
  const quitar = palabras.map(() => false);
  for (const n of nombres) {
    const frase = palabrasSueltas(n);
    if (!frase.length) continue;
    for (let i = 0; i + frase.length <= palabras.length; i++) {
      if (frase.every((w, j) => palabras[i + j] === w)) {
        for (let j = 0; j < frase.length; j++) quitar[i + j] = true;
      }
    }
  }
  const delCliente = new Set(palabrasSueltas(cliente));
  palabras.forEach((w, i) => {
    if (!delCliente.has(w)) return;
    const antes = palabras[i - 1];
    const despues = palabras[i + 1];
    /* También al empezar el mensaje: la respuesta «Mas» (REV-I-1). */
    if (
      antes === undefined ||
      delCliente.has(antes) ||
      DELANTE_DEL_NOMBRE.has(antes) ||
      (despues !== undefined && delCliente.has(despues))
    ) {
      quitar[i] = true;
    }
  });
  const loDemas = palabras.filter((_, i) => !quitar[i]).join(' ');
  if (DICE_OTRA_COSA.test(loDemas)) return false;
  /* «a la una», «at one»: «una» y «one» también son «una cita», «that one». */
  if (/\b(?:a la una|at one)\b/.test(limpio) && !horas.has(1)) {
    return false;
  }
  const suyas = new Set([
    ...SOLO_DICE_PARA_QUIEN,
    ...nombres.flatMap((n) => palabrasSueltas(n)),
    ...(DIAS_DE_LA_SEMANA[diaSemanaDeDia(h.dia)] ?? []),
    ...(MESES_DEL_ANO[mes - 1] ?? []),
    ...(h.dia === hoy ? ['hoy', 'today'] : []),
    ...(h.dia === sumarDias(hoy, 1) ? ['manana', 'tomorrow'] : []),
    ...(h.dia === sumarDias(hoy, 2) ? ['pasado', 'manana'] : []),
    ...(mm === 30 ? ['media', 'half'] : []),
    ...(mm === 15 ? ['cuarto', 'quarter'] : []),
    'h',
    'hs',
    'hrs',
    hh < 12 ? 'am' : 'pm',
  ]);
  return palabrasSueltas(limpio).every((w) => {
    if (suyas.has(w)) return true;
    const enLetra = HORAS_CON_LETRA.get(w);
    if (enLetra !== undefined) return horas.has(enLetra);
    const n = /^(\d{1,4})(h|hs|hrs|am|pm|st|nd|rd|th)?$/.exec(w);
    if (!n || !numeros.has(Number(n[1]))) return false;
    return n[2] === 'am' ? hh < 12 : n[2] === 'pm' ? hh >= 12 : true;
  });
}

/** «Demo Centro o Demo Playa», «A, B o C». */
function listaConO(nombres: readonly string[]): string {
  return nombres.length > 1
    ? `${nombres.slice(0, -1).join(', ')} o ${nombres[nombres.length - 1]}`
    : (nombres[0] ?? '');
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
 * Una palabra del mensaje: sin tildes ni mayúsculas, como se escribió, si
 * empezaba por mayúscula y si va pegada a la anterior solo con espacios
 * (sin una coma, un punto ni otro signo en medio).
 */
interface Escrita {
  clave: string;
  tal: string;
  mayuscula: boolean;
  junta: boolean;
}

const escritasDe = (mensaje: string): Escrita[] => {
  let fin = 0;
  return [...mensaje.matchAll(/[\p{L}\p{N}]+/gu)].map((m, i) => {
    const entre = mensaje.slice(fin, m.index);
    fin = m.index + m[0].length;
    return {
      clave: normalizarClave(m[0]),
      tal: m[0],
      mayuscula: /^\p{Lu}/u.test(m[0]),
      junta: i > 0 && /^\s+$/.test(entre),
    };
  });
};

/**
 * ¿Va la palabra de la posición i dentro de un nombre propio más largo?
 * Con mayúscula y seguida, sin signos en medio, de otra con mayúscula o de
 * «de»/«del» y otra con mayúscula: «Playa del Carmen» y «Playa Blanca» son
 * otro sitio, no la sede «Demo Playa» (R7A-3). Su nombre entero se mira
 * aparte (saleSuNombreEntero).
 */
function dentroDeUnNombrePropio(escritas: Escrita[], i: number): boolean {
  if (!escritas[i].mayuscula) return false;
  const sig = escritas[i + 1];
  if (!sig?.junta) return false;
  if (sig.mayuscula) return true;
  const tras = escritas[i + 2];
  return (
    (sig.clave === 'de' || sig.clave === 'del') &&
    !!tras?.junta &&
    tras.mayuscula
  );
}

/** Lo que niega lo que sigue: «no», «not», «ni»… */
const NIEGA_UN_SITIO = new Set(['no', 'not', 'ni', 'nor', 'nunca', 'never']);

/** Lo que puede ir entre la negación y la sede: «no sea en la de la», «not at the». */
const ENTRE_NO_Y_LA_SEDE = new Set([
  'sea',
  'sean',
  'es',
  'este',
  'be',
  'en',
  'a',
  'al',
  'de',
  'del',
  'the',
  'at',
  'in',
  'to',
  'from',
]);

/**
 * Las posiciones de lo que el mensaje niega: lo que va detrás de «no»,
 * «not» o «ni», sin signos en medio y solo con lo que lleva a un sitio
 * («pero no en la de la playa», «que no sea en Demo Playa», «but not at
 * the playa location»): esa sede no se pide, se excluye (R7A-2). No niega
 * el «no» que abre el mensaje («No, en la de la playa», «No en la de la
 * playa»: contesta a otra cosa) ni el de «si no» («y si no, en la de la
 * playa»). `deSedes`, las palabras de los nombres de las sedes.
 */
function negadasDe(escritas: Escrita[], deSedes: Set<string>): Set<number> {
  const negadas = new Set<number>();
  for (let i = 1; i < escritas.length; i++) {
    for (let j = i; j > 0 && i - j < 7 && escritas[j].junta; j--) {
      const antes = escritas[j - 1].clave;
      if (NIEGA_UN_SITIO.has(antes)) {
        const previa = escritas[j - 2]?.clave;
        if (j - 1 > 0 && previa !== 'si' && previa !== 'if') negadas.add(i);
        break;
      }
      if (
        !ENTRE_NO_Y_LA_SEDE.has(antes) &&
        !CABEZA_DE_UNA_SEDE.has(antes) &&
        !deSedes.has(antes)
      ) {
        break;
      }
    }
  }
  return negadas;
}

/** Las palabras de los nombres de esas sedes, para negadasDe. */
const palabrasDeSedes = (sedes: Array<{ nombre: string }>): Set<string> =>
  new Set(sedes.flatMap((s) => palabrasDe(s.nombre)));

/** Las posiciones de las palabras que cuentan para un nombre (sin las vacías), menos las de `fuera`. */
const llenasDe = (escritas: Escrita[], fuera: Set<number>): number[] =>
  escritas.flatMap((w, i) =>
    !fuera.has(i) && w.clave.length >= 2 && !PALABRAS_VACIAS.has(w.clave)
      ? [i]
      : [],
  );

/**
 * Las posiciones de cada vez que sale entero uno de esos nombres, palabra a
 * palabra y sin contar las vacías («Ana de la Fuente»): lo que está dentro
 * del nombre de la sede suya o de un cliente no nombra otra sede (R6B-2).
 */
function dentroDeNombres(escritas: Escrita[], nombres: string[]): Set<number> {
  const llenas = llenasDe(escritas, new Set());
  const dentro = new Set<number>();
  for (const nombre of nombres) {
    const suyas = palabrasDe(nombre);
    if (!suyas.length) continue;
    for (let k = 0; k + suyas.length <= llenas.length; k++) {
      const trozo = llenas.slice(k, k + suyas.length);
      if (suyas.every((p, j) => escritas[trozo[j]].clave === p)) {
        trozo.forEach((i) => dentro.add(i));
      }
    }
  }
  return dentro;
}

/**
 * ¿Está la palabra de la posición i escrita como el nombre de un sitio?
 * Tras «en», «desde», «a», «sede», «in», «at», «from» o «to»; con
 * mayúscula y no pegada a otra con mayúscula («Playa», no «Ana Playa»);
 * tras «de» o «del» con lo que señala una sede delante («la de la playa»,
 * «la del centro», «la sede de playa», «el local de la playa»); o delante
 * de «one», «location», «branch»… («the playa one»). Lo que señala la sede
 * delante de «de» se apunta en `cabezas` («centro» en «el centro de la
 * playa» no es otra sede). Dentro de un nombre propio más largo («a Playa
 * del Carmen», «de Playa Blanca»), nunca (R7A-3).
 */
function comoUnSitio(
  escritas: Escrita[],
  i: number,
  cabezas?: Set<number>,
): boolean {
  const w = escritas[i];
  const antes = escritas[i - 1];
  if (dentroDeUnNombrePropio(escritas, i)) return false;
  if (antes && ANTES_DE_UNA_SEDE.has(antes.clave)) return true;
  if (w.mayuscula && !antes?.mayuscula) return true;
  if (DETRAS_DE_UNA_SEDE.has(escritas[i + 1]?.clave ?? '')) return true;
  /* «de la playa», «de playa», «del centro» */
  const articulo =
    !!antes && ['la', 'el', 'las', 'los'].includes(antes.clave) ? 1 : 0;
  const de = escritas[i - 1 - articulo]?.clave;
  const cabeza = i - 2 - articulo;
  if (
    (de === 'de' || (de === 'del' && !articulo)) &&
    CABEZA_DE_UNA_SEDE.has(escritas[cabeza]?.clave ?? '')
  ) {
    cabezas?.add(cabeza);
    return true;
  }
  return false;
}

/**
 * Las palabras de una sede que la señalan solas: las suyas de 4 letras o
 * más que no están en el nombre de las otras («Playa» en «Demo Playa» frente
 * a «Demo Centro»), o su nombre si es de una palabra («Sol»).
 */
function palabrasDeLaSede(
  sede: { id: number; nombre: string },
  sedes: Array<{ id: number; nombre: string }>,
): string[] {
  const suyas = palabrasDe(sede.nombre);
  if (suyas.length === 1) return suyas;
  const deOtras = new Set(
    sedes.filter((s) => s.id !== sede.id).flatMap((s) => palabrasDe(s.nombre)),
  );
  return suyas.filter((p) => p.length >= 4 && !deOtras.has(p));
}

/** ¿Sale su nombre entero, de dos palabras o más, fuera de `fuera`? */
function saleSuNombreEntero(
  escritas: Escrita[],
  sede: { nombre: string },
  fuera: Set<number>,
): boolean {
  const suyas = palabrasDe(sede.nombre);
  const llenas = llenasDe(escritas, fuera);
  for (let k = 0; suyas.length >= 2 && k + suyas.length <= llenas.length; k++) {
    if (suyas.every((p, j) => escritas[llenas[k + j]].clave === p)) return true;
  }
  return false;
}

/**
 * ¿Nombra el mensaje esa sede como un sitio? (R6A-8; prueba en vivo del
 * 24/12, 3658 y 3663) Su nombre entero si es de dos palabras o más; si no,
 * una palabra que la señala sola (palabrasDeLaSede) escrita como un sitio
 * (comoUnSitio): «en playa», «Playa», «la de la playa», «la sede de
 * playa», «el local de la playa», «the playa one». «Que luego se va a la
 * playa», «un día de playa» o «está en la playa» no la nombran. Sin tildes
 * ni mayúsculas; lo que está en `fuera` no cuenta.
 */
function nombraLaSedeComoUnSitio(
  escritas: Escrita[],
  sede: { id: number; nombre: string },
  sedes: Array<{ id: number; nombre: string }>,
  fuera: Set<number>,
  cabezas?: Set<number>,
): boolean {
  if (saleSuNombreEntero(escritas, sede, fuera)) return true;
  const suyas = palabrasDeLaSede(sede, sedes);
  return escritas.some(
    (w, i) =>
      !fuera.has(i) &&
      suyas.includes(w.clave) &&
      comoUnSitio(escritas, i, cabezas),
  );
}

/**
 * La sede que pide el mensaje entre las de su alcance: la única que nombra
 * como un sitio (nombraLaSedeComoUnSitio), si no sale ninguna otra de
 * ninguna forma. El dueño que pide una reserva o la agenda «en la de la
 * playa» habla de Demo Playa (prueba en vivo del 24/12, 3658 y 3663); «en
 * la de la playa o en el centro», de las dos (null), y «que luego se va a
 * la playa», de ninguna. Lo que va dentro del nombre de un cliente conocido
 * (2 palabras o más) no cuenta, ni lo que señala la sede delante de «de»
 * («centro» en «el centro de la playa»), ni lo negado («…, pero no en la
 * de la playa»: R7A-2). Con una sola sede, null.
 */
export function sedeQuePideElMensaje<S extends { id: number; nombre: string }>(
  mensaje: string,
  sedes: S[],
  /** los nombres de los clientes que ya conoce el chat */
  clientes: string[] = [],
): S | null {
  if (sedes.length < 2) return null;
  const escritas = escritasDe(mensaje);
  /* lo negado («pero no en la de la playa») no la pide (R7A-2) */
  const fuera = new Set([
    ...dentroDeNombres(
      escritas,
      clientes.filter((c) => palabrasDe(c).length >= 2),
    ),
    ...negadasDe(escritas, palabrasDeSedes(sedes)),
  ]);
  const cabezas = new Set<number>();
  const nombradas = sedes.filter((s) =>
    nombraLaSedeComoUnSitio(escritas, s, sedes, fuera, cabezas),
  );
  if (nombradas.length !== 1) return null;
  const [una] = nombradas;
  const noCuentan = new Set([...fuera, ...cabezas]);
  const otra = sedes.some(
    (s) =>
      s.id !== una.id &&
      (saleSuNombreEntero(escritas, s, noCuentan) ||
        escritas.some(
          (w, i) =>
            !noCuentan.has(i) && palabrasDeLaSede(s, sedes).includes(w.clave),
        )),
  );
  return otra ? null : una;
}

/**
 * Las sedes que el mensaje nombra como un sitio (nombraLaSedeComoUnSitio),
 * sin lo que va dentro del nombre de un cliente conocido (2 palabras o
 * más). A diferencia de sedeQuePideElMensaje, pueden ser varias: «en Demo
 * Centro» y «la de la playa», las dos; «que luego se va a la playa»,
 * ninguna.
 */
export function sedesNombradasComoUnSitio<
  S extends { id: number; nombre: string },
>(
  mensaje: string,
  sedes: S[],
  /** los nombres de los clientes que ya conoce el chat */
  clientes: string[] = [],
): S[] {
  const escritas = escritasDe(mensaje);
  const fuera = new Set([
    ...dentroDeNombres(
      escritas,
      clientes.filter((c) => palabrasDe(c).length >= 2),
    ),
    ...negadasDe(escritas, palabrasDeSedes(sedes)),
  ]);
  return sedes.filter((s) =>
    nombraLaSedeComoUnSitio(escritas, s, sedes, fuera),
  );
}

/**
 * Las sedes que el mensaje excluye («…, pero no en la de la playa», «but
 * not at the playa location»): las que solo salen negadas (negadasDe), con
 * su nombre entero o una palabra suya escrita como un sitio (R7A-2).
 */
export function sedesQueExcluyeElMensaje<
  S extends { id: number; nombre: string },
>(
  mensaje: string,
  sedes: S[],
  /** los nombres de los clientes que ya conoce el chat */
  clientes: string[] = [],
): S[] {
  if (sedes.length < 2) return [];
  const escritas = escritasDe(mensaje);
  const deClientes = dentroDeNombres(
    escritas,
    clientes.filter((c) => palabrasDe(c).length >= 2),
  );
  const negadas = negadasDe(escritas, palabrasDeSedes(sedes));
  const sinNegar = new Set(
    escritas.flatMap((_, i) => (negadas.has(i) ? [] : [i])),
  );
  const pedidas = sedesNombradasComoUnSitio(mensaje, sedes, clientes);
  return sedes.filter(
    (s) =>
      !pedidas.some((p) => p.id === s.id) &&
      nombraLaSedeComoUnSitio(
        escritas,
        s,
        sedes,
        new Set([...deClientes, ...sinNegar]),
      ),
  );
}

/** Lo que va delante de «el/la» y una palabra de la sede para decirla: «en el centro», «at the playa». */
const ANTES_DEL_ARTICULO = new Set(['en', 'in', 'at']);
const ARTICULOS = new Set(['la', 'el', 'las', 'los', 'the']);

/** Lo que acompaña a una respuesta que solo dice la sede: «pues en la playa», «centro, porfa». */
const RELLENO_DE_LA_RESPUESTA = new Set([
  'pues',
  'vale',
  'ok',
  'okay',
  'si',
  'mejor',
  'sede',
  'local',
  'porfa',
  'favor',
  'gracias',
  'please',
  'thanks',
  'one',
  'branch',
  'location',
]);

/** La respuesta que solo dice el orden de la sede en la pregunta: «la primera», «the second one». */
const SOLO_EL_ORDEN =
  /^(?:(?:pues|vale|ok|mejor|en|si)\s+)*(?:(?:la|el|the)\s+)?(?:primera|primero|segunda|segundo|tercera|tercero|ultima|ultimo|first|second|third|last)(?:\s+(?:sede|opcion|one|option|branch|location))?(?:\s+(?:porfa|por favor|please|gracias|thanks))?$/;

/**
 * ¿Dice el mensaje una sede para la reserva, aunque no la nombre como un
 * sitio (revisión de la undécima ronda: R8B-1, R8B-2 y R8A-8)? Lo de
 * sedesNombradasComoUnSitio, sedesQueExcluyeElMensaje y «la otra sede»,
 * y además una palabra suya tras «en el», «en la», «at the» o «in the»
 * («en el centro», «en la playa», «pero no en la playa»), una respuesta
 * que solo dice la sede («playa», «En la playa», «centro, porfa») o su
 * orden en la pregunta («la primera», «la segunda»). Solo para lo de
 * siempre: si cuenta de más, vale la sede que eligió el modelo, como
 * antes de la undécima ronda; si cuenta de menos, se forzaría otra.
 * «Que luego se va a la playa» sigue sin decirla (3744, 3766 y 3768).
 */
export function diceUnaSedeParaLaReserva<
  S extends { id: number; nombre: string },
>(
  mensaje: string,
  sedes: S[],
  /** los nombres de los clientes que ya conoce el chat */
  clientes: string[] = [],
): boolean {
  if (sedes.length < 2) return false;
  if (
    sedesNombradasComoUnSitio(mensaje, sedes, clientes).length > 0 ||
    sedesQueExcluyeElMensaje(mensaje, sedes, clientes).length > 0 ||
    nombraOtraSede(mensaje)
  ) {
    return true;
  }
  const escritas = escritasDe(mensaje);
  const fuera = dentroDeNombres(
    escritas,
    clientes.filter((c) => palabrasDe(c).length >= 2),
  );
  const suyas = new Set(sedes.flatMap((s) => palabrasDeLaSede(s, sedes)));
  const trasEnEl = escritas.some(
    (w, i) =>
      i >= 2 &&
      !fuera.has(i) &&
      suyas.has(w.clave) &&
      w.junta &&
      escritas[i - 1].junta &&
      ARTICULOS.has(escritas[i - 1].clave) &&
      ANTES_DEL_ARTICULO.has(escritas[i - 2].clave),
  );
  if (trasEnEl) return true;
  const deLasSedes = new Set(sedes.flatMap((s) => palabrasDe(s.nombre)));
  const llenas = llenasDe(escritas, fuera)
    .map((i) => escritas[i].clave)
    .filter((c) => !RELLENO_DE_LA_RESPUESTA.has(c));
  if (
    llenas.length > 0 &&
    llenas.every((c) => deLasSedes.has(c)) &&
    llenas.some((c) => suyas.has(c))
  ) {
    return true;
  }
  return SOLO_EL_ORDEN.test(escritas.map((w) => w.clave).join(' '));
}

/** «También», «otro igual», «lo mismo», «same», «too»: copia lo de antes (R8A-1). */
const COPIA_LO_DE_ANTES =
  /\b(?:tambien|igual|iguales|lo mismo|same|too|as well)\b/;

/**
 * Mover una cita «a la playa» o «al centro»: el verbo de mover (y quizá
 * «la cita» y «de» con el nombre del cliente: «pasa la cita de Elena Soto
 * a la playa»), y detrás «a la», «a el», «al» o «to the» con una palabra.
 */
const MOVER_A_UN_SITIO =
  /\b(?:pasa|pasala|pasalo|pasale|mueve|muevela|muevelo|muevele|cambia|cambiala|cambialo|cambiale|lleva|llevala|llevalo|manda|mandala|mandalo|move|switch|transfer)\b(?:\s+(?:la|el|su|esta|esa|cita|reserva|it|her|him|the|appointment|booking))*(?:\s+de\s+\p{L}+(?:\s+\p{L}+){0,2})?\s+(?:a\s+la|a\s+el|al|to\s+the)\s+(\p{L}+)/gu;

/**
 * Un verbo de llevar una cita a otro sitio («pásala», «muévela», «move»,
 * «¿se la cambias?», «¿se la puedes cambiar?»), sin tildes (R9B-2,
 * R9C-7).
 */
const VERBO_DE_LLEVAR =
  /\b(?:pasa|pasala|pasalo|pasale|mueve|muevela|muevelo|muevele|cambia|cambiala|cambialo|cambiale|cambias|cambiar|cambiarla|cambiarlo|cambiarsela|cambiarselo|lleva|llevala|llevalo|manda|mandala|mandalo|move|switch|transfer)\b/;

/**
 * Pide otra cita más («también otra», «otra cita», «otra más», «resérvale
 * otra a las 11», «another one»), no otra hora ni otro horario para la
 * misma («a otra hora», «con otro horario», «otro día», «another time»):
 * sin tildes (revisión R9C-9).
 */
const PIDE_OTRA_CITA_MAS =
  /\b(?:ademas|tambien|also)\b|\b(?:otra|otro|another)\b(?!\s+(?:hora|horas|horario|horarios|dia|dias|momento|fecha|franja|hueco|huecos|vez|profesional|peluquera|peluquero|persona|time|day|slot|hour)\b)/;

/**
 * La sede adonde pide mover una cita (R7A-5): la que pide el mensaje
 * (sedeQuePideElMensaje) o, si no, la única cuya palabra va justo tras un
 * verbo de mover y «a la» o «al»: «pásala a la playa», «muévela a la
 * playa», «cámbiala al centro» (revisión de la undécima ronda, R8B-6).
 * «Muévela a las 11, que luego se va a la playa» no pide ninguna.
 */
export function sedeAdondeMoverLaCita<S extends { id: number; nombre: string }>(
  mensaje: string,
  sedes: S[],
  /** los nombres de los clientes que ya conoce el chat */
  clientes: string[] = [],
): S | null {
  const pedida = sedeQuePideElMensaje(mensaje, sedes, clientes);
  if (pedida || sedes.length < 2) return pedida;
  const tras = [...normalizarClave(mensaje).matchAll(MOVER_A_UN_SITIO)].map(
    (m) => m[1],
  );
  const adonde = sedes.filter((s) =>
    palabrasDeLaSede(s, sedes).some((p) => tras.includes(p)),
  );
  return adonde.length === 1 ? adonde[0] : null;
}

/**
 * Un «sí» suelto («Sí», «vale», «ok, allí», «sí, por favor»): contesta a
 * la pregunta de antes sin cambiar nada (R8A-8).
 */
const SI_A_LA_PREGUNTA =
  /^(?:si|vale|ok|okay|okey|claro|venga|dale|perfecto|adelante|de acuerdo|yes|yep|sure)(?:\s+(?:si|vale|ok|claro|perfecto|alli|ahi|mismo|en esa|sede|entonces|porfa|por favor|gracias|please|thanks|there))*$/;

function esUnSiALaPregunta(mensaje: string | null | undefined): boolean {
  if (!mensaje) return false;
  return SI_A_LA_PREGUNTA.test(
    normalizarClave(mensaje)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim(),
  );
}

/**
 * La nota para el modelo cuando el mensaje del admin de una sede lleva una
 * palabra suelta de otra sede de su empresa que no la nombra como un sitio
 * («que luego se va a la playa», «está en la playa»): puede ser esa sede o
 * no (prueba en vivo del 24/12). Si le pide algo de ella, el texto de la
 * sede ajena, sin buscar ni preparar nada; si no, sigue en la suya. Sin el
 * nombre ni nada de la otra sede: solo la palabra que escribió.
 */
function notaDeOtraSede(
  palabra: string,
  alcance: AlcanceNegocio,
  idioma: Idioma,
): string {
  const suya = sedeDelAlcance(alcance, alcance.sedeFija);
  return `Ojo: «${palabra}» puede ser el nombre de otra sede de su empresa, que no es la suya${
    suya ? ` (solo administra ${nombreEntreComillas(suya.nombre)})` : ''
  }. Si te pide algo de esa sede (reservar, buscar huecos o mirar citas allí), no busques ni prepares nada: contéstale solo «${textoSedeAjena(alcance, idioma)}». Si «${palabra}» no es una sede (un sitio o un plan, como «se va a la playa»), sigue como siempre en su sede.`;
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

/** Nombres de profesionales del negocio que se leen como mucho (para no tomarlos por clientes). */
const MAX_NOMBRES_PROFESIONALES = 200;
/** Clientes parecidos (una errata) que se ofrecen como mucho. */
const MAX_PARECIDOS = 3;
/** Candidatos que trae la base de datos para la búsqueda aproximada. */
const MAX_CANDIDATOS_PARECIDOS = 50;
/** Meses hacia atrás en los que se mira lo habitual de un cliente. */
const MESES_LO_HABITUAL = 6;
/** Citas que se leen como mucho para lo habitual. */
const MAX_CITAS_LO_HABITUAL = 300;
/** Servicios, profesionales o sedes habituales que se dan como mucho. */
const MAX_LO_HABITUAL = 3;
/** Con cuántos clientes encontrados, como mucho, se mira su lo habitual. */
const MAX_CLIENTES_LO_HABITUAL = 3;

const NOMBRES_DE_DIAS = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
];

/** «jueves 31 (2026-12-31)». */
function diaConNombre(dia: string): string {
  return `${NOMBRES_DE_DIAS[diaSemanaDeDia(dia)]} ${Number(dia.slice(8, 10))} (${dia})`;
}

/**
 * El día de la cita de la que habla el mensaje («su cita del jueves 14 de
 * enero») si cae más allá de los próximos MAX_DIAS_AGENDA días, los que
 * mira la agenda de un cliente sin fecha. Null si no dice ninguno o si
 * cae dentro (revisión H2).
 */
function diaDeSuCitaMasAlla(
  mensaje: string | null | undefined,
  hoy: string,
): string | null {
  const dicho = citaQueDice(mensaje);
  const posibles = dicho ? diasQuePuedeSer(dicho, hoy) : [];
  const fin = sumarDias(hoy, MAX_DIAS_AGENDA - 1);
  return posibles.length && !posibles.some((d) => d >= hoy && d <= fin)
    ? posibles[0]
    : null;
}

/** Para preguntar: «lunes 28» en el mes de hoy y, si no, «lunes 4 de enero». */
function diaParaPreguntar(dia: string, hoy: string): string {
  return dia.slice(0, 7) === hoy.slice(0, 7)
    ? `${NOMBRES_DE_DIAS[diaSemanaDeDia(dia)]} ${Number(dia.slice(8, 10))}`
    : fechaLarga(dia, 'es');
}

/** Cómo dijo el día o la hora: «lunes 28 a las 16:00», «mañana», «las 10:00». */
function diaDicho(
  d: Pick<DiaDelMensaje, 'diaSemana' | 'numero' | 'relativo' | 'hora'> &
    Partial<Pick<DiaDelMensaje, 'siguiente' | 'semanaQueViene'>>,
): string {
  const partes: string[] = [];
  if (d.relativo != null) {
    partes.push(
      ['hoy', 'mañana', 'pasado mañana'][d.relativo] ??
        `dentro de ${d.relativo} días`,
    );
  }
  if (d.diaSemana != null) partes.push(NOMBRES_DE_DIAS[d.diaSemana]);
  if (d.numero != null) partes.push(String(d.numero));
  if (d.numero == null && d.semanaQueViene) {
    partes.push('de la semana que viene');
  } else if (d.numero == null && d.siguiente) {
    partes.push('que viene');
  }
  const dia = partes.join(' ');
  if (!d.hora) return dia;
  return dia ? `${dia} a las ${d.hora}` : `las ${d.hora}`;
}

/** «carlos vidal» → «Carlos Vidal» (como lo escribió, con mayúsculas). */
const conMayusculas = (texto: string): string =>
  texto.replace(
    /(^|[\s-])(\p{Ll})/gu,
    (_m, a: string, b: string) => `${a}${b.toUpperCase()}`,
  );

/** «Begoña Lasa» o «Begoña Lasa» y «Hugo Serrano». */
const quienesSon = (personas: PersonaNombrada[]): string =>
  personas.map((p) => nombreEntreComillas(conMayusculas(p.texto))).join(' y ');

/** El día y la hora (en la de su sede) de una cita recordada, si se sabe. */
function diaYHoraDe(
  c: Pick<CitaRecordada, 'inicio' | 'sedeId'>,
  t: TurnoHerramientasNegocio,
): { dia: string; hora: string } | null {
  if (!c.inicio) return null;
  const inicio = new Date(c.inicio);
  if (Number.isNaN(inicio.getTime())) return null;
  const zona =
    sedeDelAlcance(t.sesion.alcance, c.sedeId)?.zona ?? zonaPrincipal(t.sesion);
  return {
    dia: diaEnZona(inicio, zona),
    hora: hhmm(minutosEnZona(inicio, zona)),
  };
}

/** Cuántos huecos que valen dice, como mucho, el error de un hueco_ref que ya no vale. */
const MAX_HUECOS_QUE_VALEN = 12;

/**
 * Un hueco_ref que no está en la lista (era de un mensaje anterior: cada
 * mensaje que busca la cambia; las búsquedas de un mismo turno valen
 * todas, S4): no dice que la hora esté ocupada (FD-08) y da los que
 * valen ahora, para que no tenga que volver a buscar (M7). `siNo`: qué
 * hacer si el que quiere no está.
 */
function textoHuecoQueNoVale(
  t: TurnoHerramientasNegocio,
  pedida: unknown,
  siNo: string,
): string {
  const ref = str(pedida, 8);
  const hoy = diaEnZona(new Date(), zonaPrincipal(t.sesion));
  const valen = t.ctx.huecos
    .slice(0, MAX_HUECOS_QUE_VALEN)
    .map((h) => huecoParaElModelo(t.ctx, h, hoy));
  const mas = t.ctx.huecos.length > MAX_HUECOS_QUE_VALEN ? '; …' : '';
  const empieza = `No conozco ese hueco_ref${ref ? ` (${ref})` : ''}: cada mensaje que busca huecos cambia la lista y solo valen los de sus búsquedas. Eso no quiere decir que la hora esté ocupada (puede seguir libre): no digas que está ocupada.`;
  return valen.length
    ? `${empieza} Los que valen ahora: ${valen.join('; ')}${mas}. Si el que quieres está ahí, prepara con su hueco_ref; si no, ${siNo}`
    : `${empieza} ${siNo.charAt(0).toUpperCase()}${siNo.slice(1)}`;
}

/**
 * La nota de unos huecos para alguien que el chat no conoce («me está
 * llamando una señora», «un cliente nuevo»): no son de ningún cliente del
 * chat y, si no dice quién es, hay que preguntárselo (L32).
 */
function textoParaAlguienSinNombre(ultimo: ClienteRecordado | null): string {
  return `Son para una persona que el chat no conoce (te llama o te escribe alguien, o es un cliente nuevo): no son de ${
    ultimo ? `${nombreEntreComillas(ultimo.nombre)} (${ultimo.ref}) ni de ` : ''
  }ningún cliente del chat. Si el mensaje no dice quién es, pregúntale de tú su nombre o su teléfono; búscala con buscar_cliente (o dala de alta) y no prepares la reserva hasta tenerla.`;
}

/** Dónde no cuadra la persona: la agenda de un cliente, una cita o una reserva. */
type DondeNoCuadra =
  | { tipo: 'agenda'; ref: string }
  | { tipo: 'cita'; ref: string }
  | { tipo: 'reserva'; ref: string };

/**
 * El error de una herramienta cuyo cliente no es la persona de la que
 * habla el mensaje (clienteQueNoCuadra): de quién es lo que pasó, de quién
 * habla y qué hacer (buscarlo, usar su referencia o preguntar). Nunca se
 * sigue con el cliente que no es.
 */
function textoNoCuadra(
  t: TurnoHerramientasNegocio,
  nc: ClienteQueNoCuadra,
  cliente: { id: number; nombre: string },
  donde: DondeNoCuadra,
): string {
  const suyo = nombreEntreComillas(cliente.nombre);
  const es =
    donde.tipo === 'cita'
      ? `La cita ${donde.ref} es de ${suyo}`
      : `Ese cliente_ref es de ${suyo} (${donde.ref})`;
  const seguir =
    donde.tipo === 'agenda'
      ? 'antes de mirar su agenda'
      : donde.tipo === 'cita'
        ? 'antes de seguir con esta cita'
        : 'antes de preparar la reserva';
  switch (nc.tipo) {
    case 'otra': {
      const conocido = nc.conocido
        ? t.ctx.clientes.find((c) => c.id === nc.conocido?.id)
        : undefined;
      if (conocido) {
        const k = clienteConRef(t.ctx, conocido.id);
        return donde.tipo === 'agenda'
          ? `${es}, pero te pregunta por ${k}: usa su cliente_ref.`
          : donde.tipo === 'cita'
            ? `${es}, pero te habla de ${k}: no cuadra. Mira su agenda (agenda con su cliente_ref y sin fecha) y usa el cita_ref de su cita.`
            : `${es}, pero te habla de ${k}: no prepares la reserva para ${suyo}. Usa su cliente_ref.`;
      }
      const quien = quienesSon(nc.quien);
      return donde.tipo === 'agenda'
        ? `${es}, pero te pregunta por ${quien}: búscalo con buscar_cliente y usa su cliente_ref (si no sale, pregúntale).`
        : donde.tipo === 'cita'
          ? `${es}, pero te habla de ${quien}: no cuadra. Busca a ${quien} con buscar_cliente, mira su agenda (agenda con su cliente_ref y sin fecha) y usa el cita_ref de su cita; si no sale, pregúntale de quién es la cita.`
          : `${es}, pero te habla de ${quien}: no prepares la reserva para ${suyo}. Busca a ${quien} con buscar_cliente o pregúntale para quién es.`;
    }
    case 'tocayos': {
      const nombres = nc.clientes.map((c) => clienteConRef(t.ctx, c.id));
      const pregunta = nc.clientes.map((c) => c.nombre).join(' o ');
      return `Hay más de un cliente que se llama ${nombreEntreComillas(conMayusculas(nc.quien.texto))}: ${nombres.join(' y ')}. Pregúntale de tú cuál es, por ejemplo: «¿${pregunta}?», ${seguir}.`;
    }
    case 'tercero': {
      const llama = nc.quien
        ? ` (${nombreEntreComillas(conMayusculas(nc.quien.texto))} llama o habla por ella)`
        : '';
      return donde.tipo === 'reserva'
        ? `Te dice que es para otra persona${llama}, no para ${suyo}: no prepares la reserva a nombre de ${suyo}. Pregúntale de tú su nombre y búscala con buscar_cliente o, si es nueva, dala de alta.`
        : `${es}, pero te habla de otra persona${llama}, no de ${suyo}. Pregúntale de tú de quién es la cita (su nombre, o si está a nombre de ${suyo}) ${seguir}; si es de otra persona, búscala con buscar_cliente.`;
    }
    case 'llama': {
      const quien = nombreEntreComillas(conMayusculas(nc.quien.texto));
      return donde.tipo === 'reserva'
        ? `Te escribe o llama ${quien}, pero la reserva es para ${suyo}, a quien no nombra. Pregúntale de tú para quién es antes de prepararla; si es para ${quien}, búscalo con buscar_cliente.`
        : `${es}, pero quien te escribe o llama es ${quien} y no nombra a ${suyo}. Pregúntale de tú de quién es ${donde.tipo === 'cita' ? 'la cita' : 'lo que pide'} ${seguir}; si es de ${quien}, búscalo con buscar_cliente.`;
    }
  }
}

/** Cómo se nombra cada tipo de propuesta (con su género). */
const PROPUESTA_DICHA: Record<
  PropuestaNegocio['tipo'],
  { que: string; preparada: string; descartada: string }
> = {
  RESERVA: {
    que: 'la reserva',
    preparada: 'preparada',
    descartada: 'descartada',
  },
  CANCELACION: {
    que: 'la cancelación',
    preparada: 'preparada',
    descartada: 'descartada',
  },
  CAMBIO: {
    que: 'el cambio',
    preparada: 'preparado',
    descartada: 'descartado',
  },
  ALTA_CLIENTE: {
    que: 'el alta',
    preparada: 'preparada',
    descartada: 'descartada',
  },
};

/**
 * La frase de la nota cuando la propuesta nueva reemplaza otra pendiente
 * de otro cliente o de otro tipo (FD-10): esa queda descartada y se dice.
 */
function textoReemplaza(p: PropuestaNegocio): string {
  const r = p.reemplaza;
  if (!r) return '';
  const d = PROPUESTA_DICHA[r.tipo];
  const de = r.clienteNombre
    ? ` de ${nombreEntreComillas(r.clienteNombre)}`
    : '';
  return ` Ojo: ${d.que}${de} que estaba ${d.preparada} (${r.ref}) queda ${d.descartada}: su botón Confirmar ya no vale. Díselo en una frase.`;
}

/** Los datos de la propuesta que se descartó al poner esta (si hay). */
function datosReemplaza(p: PropuestaNegocio): Record<string, unknown> {
  const r = p.reemplaza;
  return r
    ? {
        descarta: {
          propuesta: r.ref,
          tipo: r.tipo,
          cliente: r.clienteNombre,
        },
      }
    : {};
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
  /** el nombre de su servicio en cada idioma, si cambia (FD-11) */
  servicioPorIdioma?: ServicioPorIdioma;
}

/** Lo que trae una búsqueda de huecos, para saber de qué trozo del mensaje es (S4). */
interface BusquedaDelPedido {
  sedeId: number;
  servicioId: number;
  servicio: string;
  /** YYYY-MM-DD, si llegó fecha */
  fecha: string | null;
  /** HH:mm, si llegó hora_preferida */
  hora: string | null;
  hoy: string;
}

/**
 * El nombre de un servicio en español y en inglés, solo si cambia de uno
 * a otro (si no, nada: la tarjeta ya lo dice igual en los dos) (FD-11).
 */
function servicioPorIdiomaDe(
  traducciones: Array<{ language: string; name: string }>,
): ServicioPorIdioma | null {
  const es = traducir(traducciones, 'es').nombre;
  const en = traducir(traducciones, 'en').nombre;
  return es !== en ? { es, en } : null;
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

  /**
   * La sede de su empresa que nombra el mensaje y no es de su alcance: el
   * admin de Demo Centro que pide una reserva «en Demo Playa» o «en la de
   * la playa». Su nombre entero o una palabra que la señala sola escrita
   * como un sitio (nombraLaSedeComoUnSitio), sin tildes ni mayúsculas; lo
   * que es el nombre de una sede suya no cuenta («Centro» dentro de
   * «Centro Norte»), ni lo que va dentro del nombre de un cliente que ya
   * conoce el chat («Marta Toledo» no es «Bookmy Toledo»: R6B-2). «La otra
   * sede» o «the other location» también es una de fuera. Para el dueño
   * (todas sus sedes) o sin mensaje, null y sin leer nada (sede-H1).
   */
  async sedeAjenaDelMensaje(
    sesion: SesionNegocio,
    mensaje: string | null | undefined,
    /** los nombres de los clientes que ya conoce el chat */
    clientes: string[] = [],
  ): Promise<{ id: number; nombre: string } | null> {
    return (await this.otraSedeDelMensaje(sesion, mensaje, clientes)).nombrada;
  }

  /**
   * Lo que dice de otra sede de su empresa el mensaje del admin de una
   * sede, con una sola lectura de las sedes: la que nombra
   * (sedeAjenaDelMensaje: el turno se cierra con el texto de la sede
   * ajena) y, si no nombra ninguna, la que quizá señala una palabra suelta
   * suya que no va escrita como un sitio («que luego se va a la playa»,
   * «está en la playa»). Con esa el turno sigue, pero no se calla: la nota
   * para el modelo (notaDeOtraSede), y su id para la auditoría (prueba en
   * vivo del 24/12). Una palabra que también es de su sede no cuenta.
   */
  async otraSedeDelMensaje(
    sesion: SesionNegocio,
    mensaje: string | null | undefined,
    /** los nombres de los clientes que ya conoce el chat */
    clientes: string[] = [],
    idioma: Idioma = 'es',
  ): Promise<{
    nombrada: { id: number; nombre: string } | null;
    quizas: { id: number; palabra: string; nota: string } | null;
  }> {
    const a = sesion.alcance;
    if (a.sedeFija == null || !mensaje?.trim()) {
      return { nombrada: null, quizas: null };
    }
    const todas = await this.prisma.sede.findMany({
      where: { empresaId: a.empresaId },
      select: { id: true, nombre: true },
    });
    const ajenas = todas
      .filter((s) => !sedeDelAlcance(a, s.id))
      .sort((x, y) => x.id - y.id);
    const escritas = escritasDe(mensaje);
    /* De los clientes, solo nombres de dos palabras o más: uno suelto
       puede ser la sede. */
    const fuera = dentroDeNombres(escritas, [
      ...a.sedes.map((s) => s.nombre),
      ...clientes.filter((c) => palabrasDe(c).length >= 2),
    ]);
    /* «La otra sede»: para el admin de una sede, siempre una de fuera (la
       primera, si hay varias); si su empresa no tiene otra, ninguna. Lo
       negado («aquí en Demo Centro, no en la de la playa») no la pide: no
       cierra el turno, pero la nota va (R7A-2). */
    const sinLoNegado = new Set([
      ...fuera,
      ...negadasDe(escritas, palabrasDeSedes(todas)),
    ]);
    const nombrada =
      ajenas.find((s) =>
        nombraLaSedeComoUnSitio(escritas, s, todas, sinLoNegado),
      ) ?? (nombraOtraSede(mensaje) ? ajenas[0] : undefined);
    if (nombrada) return { nombrada, quizas: null };
    const deLaSuya = new Set(a.sedes.flatMap((s) => palabrasDe(s.nombre)));
    for (const s of ajenas) {
      const suyas = palabrasDeLaSede(s, todas);
      const w = escritas.find(
        (x, i) =>
          !fuera.has(i) && !deLaSuya.has(x.clave) && suyas.includes(x.clave),
      );
      if (w) {
        return {
          nombrada: null,
          quizas: {
            id: s.id,
            palabra: w.tal,
            nota: notaDeOtraSede(w.tal, a, idioma),
          },
        };
      }
    }
    return { nombrada: null, quizas: null };
  }

  /**
   * Lo del mensaje en que se mira la sede que pide (o excluye) el dueño:
   * el mensaje entero o, si tiene varios pedidos («Resérvale a Ana… a las
   * 16:00 y busca huecos para David… en la de la playa»), solo el trozo de
   * esta búsqueda, el único cuya hora lleva (`hora`); si no se sabe cuál
   * es, ninguno. Así cuenta aunque el chat aún no conozca al otro cliente
   * (R7A-4). Con una sola sede, sin mensaje o con pedidos para varios
   * clientes que ya conoce (la sede puede ser solo de uno, R6A-5), null.
   */
  private dondeMirarLaSede(
    t: TurnoHerramientasNegocio,
    hora: string | null,
    hoy: string,
  ): string | null {
    const a = t.sesion.alcance;
    if (!t.mensaje || a.sedes.length < 2 || this.pideParaVarios(t)) {
      return null;
    }
    const pedidos = pedidosDelMensaje(t.ctx, t.mensaje).filter(
      (p) => p.reserva || p.huecos,
    );
    if (pedidos.length < 2) return t.mensaje;
    const soloHora = { diaSemana: null, numero: null, relativo: null };
    const suyos = hora
      ? pedidos.filter(
          (p) =>
            !!p.hora &&
            cuadraConElDia({ ...soloHora, hora: p.hora }, hoy, hora, hoy),
        )
      : [];
    return suyos.length === 1 ? suyos[0].texto : null;
  }

  /** Los nombres de los clientes que conoce el chat (para no leerlos como una sede). */
  private clientesConocidos(t: TurnoHerramientasNegocio): string[] {
    return [
      ...t.ctx.clientes.map((c) => c.nombre),
      ...(t.ctx.propuesta?.clienteNombre
        ? [t.ctx.propuesta.clienteNombre]
        : []),
    ];
  }

  /**
   * La sede de su alcance que pide el mensaje (sedeQuePideElMensaje) en lo
   * que toca mirar (dondeMirarLaSede), sin los nombres de los clientes que
   * conoce el chat: el dueño que dice «en la de la playa» (prueba en vivo
   * del 24/12, 3658 y 3663). `busqueda`, la hora de la búsqueda de huecos
   * y el día de hoy en su sede; sin ella (la agenda), el mensaje entero.
   */
  private sedeQuePide(
    t: TurnoHerramientasNegocio,
    busqueda: { hora: string | null; hoy: string } = { hora: null, hoy: '' },
  ): AlcanceNegocio['sedes'][number] | null {
    const texto = this.dondeMirarLaSede(t, busqueda.hora, busqueda.hoy);
    if (!texto) return null;
    return sedeQuePideElMensaje(
      texto,
      t.sesion.alcance.sedes,
      this.clientesConocidos(t),
    );
  }

  /**
   * La sede de su alcance que el mensaje excluye («…, pero no en la de la
   * playa»: sedesQueExcluyeElMensaje), si es esa; mirada como en
   * sedeQuePide (R7A-2).
   */
  private sedeExcluida(
    t: TurnoHerramientasNegocio,
    sedeId: number,
    busqueda: { hora: string | null; hoy: string },
  ): AlcanceNegocio['sedes'][number] | null {
    const texto = this.dondeMirarLaSede(t, busqueda.hora, busqueda.hoy);
    if (!texto) return null;
    return (
      sedesQueExcluyeElMensaje(
        texto,
        t.sesion.alcance.sedes,
        this.clientesConocidos(t),
      ).find((s) => s.id === sedeId) ?? null
    );
  }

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
    if (!texto) {
      /* Sin texto porque el mensaje no dice el servicio (vivo 25/12, 3852):
         si su cliente no tiene uno de siempre, la pregunta, y con la sede
         si también falta (NU2). */
      const falta = await this.preguntaSinServicioDeSiempre(t);
      if (!falta) {
        return error(
          clienteSinEncontrar(t)
            ? SOLO_EL_CLIENTE
            : 'Falta texto: qué servicio busca.',
        );
      }
      t.preguntaDeSiempre = falta.pregunta;
      return error(
        errorSinServicioDeSiempre(
          falta.cliente.nombre,
          falta.porQue,
          falta.pregunta,
        ),
        `buscar_servicio: sin servicio en el mensaje y el cliente ${falta.cliente.id} no tiene uno de siempre: que pregunte`,
      );
    }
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
      /* El mensaje no dice qué servicio: no es que no lo haya, es que hay
         que preguntarlo (vivo 24/12, 3641: «No encuentro un servicio con
         ese nombre» cuando no había dicho ninguno). */
      const sinServicio =
        nombres.length > 0 && this.noDiceElServicio(t, texto, todos);
      /* Si es de un cliente con su servicio de siempre, ese (undécima
         ronda): no se pregunta. */
      const suyo = sinServicio
        ? await this.servicioDeSiempreSinDecir(t, todos)
        : null;
      /* Sin uno de siempre y sin sede de siempre tampoco: una sola
         pregunta por las dos cosas (NU2). Con la sede de siempre (o el
         admin de sede), la del servicio, como antes. */
      const falta =
        sinServicio && !suyo
          ? await this.preguntaSinServicioDeSiempre(t)
          : null;
      const lasDos = falta?.pregunta.sedes.length ? falta : null;
      if (lasDos) t.preguntaDeSiempre = lasDos.pregunta;
      return {
        datos: {
          servicios: [],
          hay_en_tus_sedes: nombres,
          ...(sinServicio ? { sin_servicio_en_el_mensaje: true } : {}),
          ...(suyo
            ? {
                servicio_de_siempre: {
                  cliente: suyo.cliente.ref,
                  servicio_id: suyo.servicio.servicioId,
                  nombre: suyo.servicio.nombre,
                  ...(suyo.sede
                    ? { sede_id: suyo.sede.id, sede: suyo.sede.nombre }
                    : {}),
                },
              }
            : {}),
          nota: sinServicio
            ? suyo
              ? `El mensaje no dice qué servicio (${nombreEntreComillas(texto)} no es un servicio que haya dicho): para ${nombreEntreComillas(suyo.cliente.nombre)} es el suyo de siempre, ${nombreEntreComillas(suyo.servicio.nombre)} (servicio_id ${suyo.servicio.servicioId})${
                  suyo.sede
                    ? `, en ${nombreEntreComillas(suyo.sede.nombre)} (sede_id ${suyo.sede.id}), donde suele venir`
                    : ''
                }. Busca sus huecos con buscar_huecos con ese servicio_id. No le preguntes qué servicio: díselo («${suyo.servicio.nombre}, su servicio de siempre»). No le digas que no encuentras ese servicio ni que no existe.`
              : lasDos
                ? `El mensaje no dice qué servicio (${nombreEntreComillas(texto)} no es un servicio que haya dicho): no le digas que no encuentras ese servicio ni que no existe. ${errorSinServicioDeSiempre(lasDos.cliente.nombre, lasDos.porQue, lasDos.pregunta)}`
                : this.notaSinServicio(t, texto)
            : nombres.length
              ? `No hay ningún servicio así en tus sedes. Dile cuáles hay (en hay_en_tus_sedes) y pregunta cuál quiere.`
              : 'Tus sedes no tienen ningún servicio que se pueda reservar ahora mismo.',
        },
        tarjetas: [],
        resumen: lasDos
          ? `buscar_servicio: sin servicio en el mensaje y el cliente ${lasDos.cliente.id} no tiene uno de siempre: que pregunte`
          : `buscar_servicio: ninguno (${todos.length} en el alcance)`,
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

  /**
   * ¿El mensaje (o el anterior, al que contesta) no dice qué servicio?
   * Ninguno de sus servicios sale en ellos y lo buscado no es algo que
   * digan, o solo es el día, la hora, la reserva o el nombre de un
   * cliente («Busca huecos para David Ortiz el lunes 11 de enero por la
   * tarde y se lo reservas a las 17», vivo 24/12, 3641). Sin mensaje (un
   * botón), no se sabe: no.
   */
  private noDiceElServicio(
    t: TurnoHerramientasNegocio,
    texto: string,
    todos: ServicioDeSede[],
  ): boolean {
    if (typeof t.mensaje !== 'string' || !t.mensaje.trim()) return false;
    const dichos = [t.mensaje, t.mensajeAnterior ?? ''];
    const nombraUno = todos.some((g) =>
      [g.nombre, ...g.nombres].some((n) =>
        dichos.some((d) => encajaServicio(n, d, true)),
      ),
    );
    if (nombraUno) return false;
    /* Con los nombres que buscar_cliente no encontró en este turno: el
       nombre de quien aún no está no es un servicio (S4, 3900-3901). */
    const deClientes = new Set([
      ...t.ctx.clientes.flatMap((c) => palabrasDe(c.nombre)),
      ...(t.nombresSinCliente ?? []).flatMap((n) => palabrasDe(n.join(' '))),
    ]);
    const dichas = new Set(dichos.flatMap((d) => palabrasDe(d)));
    return palabrasDe(texto)
      .filter((p) => !NO_SON_DE_UN_SERVICIO.has(p) && !deClientes.has(p))
      .every((p) => !dichas.has(p));
  }

  /**
   * El servicio de siempre del cliente del mensaje, cuando no dice ninguno
   * (undécima ronda): el único cliente que nombra este mensaje (o, si no
   * nombra a nadie, el anterior), si a su reserva no le dicen el servicio
   * (sinDecirParaLaReserva) y tiene uno de siempre que se puede reservar.
   * Con la sede que tampoco dicen, la suya de siempre para ese servicio.
   * Null si no.
   */
  private async servicioDeSiempreSinDecir(
    t: TurnoHerramientasNegocio,
    todos: readonly ServicioDeSede[],
  ): Promise<{
    cliente: ClienteRecordado;
    servicio: ServicioDeSede;
    sede: SedeDelAlcance | null;
  } | null> {
    const enEste = clientesMencionados(t.ctx, t.mensaje);
    const nombrados = enEste.length
      ? enEste
      : clientesMencionados(t.ctx, t.mensajeAnterior);
    const cliente =
      nombrados.length === 1
        ? t.ctx.clientes.find((c) => c.id === nombrados[0])
        : undefined;
    if (!cliente) return null;
    const a = t.sesion.alcance;
    const catalogo = await this.catalogoDeSusSedes(t);
    if (!catalogo) return null;
    const sin = await this.sinDecirParaLaReserva(t, cliente, catalogo);
    if (!sin?.servicio) return null;
    const l = await this.loDeSiempreDelCliente(t, cliente.id);
    if (l?.servicioId == null) return null;
    const servicio =
      todos.find((g) => g.servicioId === l.servicioId) ??
      catalogo.find((g) => g.servicioId === l.servicioId);
    if (!servicio) return null;
    const s = sin.sede ? sedeDeSiempre(l, servicio.servicioId) : null;
    return {
      cliente,
      servicio,
      sede: s != null ? (sedeDelAlcance(a, s) ?? null) : null,
    };
  }

  /**
   * La pregunta de lo de siempre por las dos cosas para ese cliente (NU2):
   * si el mensaje le pide una reserva o huecos (también «Quiero una cita
   * para…», R9A-6) y preguntaSinServicioDeSiempre pregunta también la
   * sede. Null si no.
   */
  private async preguntaDeSiemprePara(
    t: TurnoHerramientasNegocio,
    clienteId: number,
  ): Promise<PreguntaDeSiempreNegocio | null> {
    const pide =
      pedidosDelMensaje(t.ctx, t.mensaje).some(
        (x) => (x.reserva || x.huecos) && x.clientes.includes(clienteId),
      ) || pideUnaCita(t.mensaje);
    if (!pide) return null;
    const falta = await this.preguntaSinServicioDeSiempre(t);
    return falta?.pregunta.sedes.length && falta.cliente.id === clienteId
      ? falta.pregunta
      : null;
  }

  /**
   * La pregunta de lo de siempre al final del turno, si ninguna
   * herramienta la puso (revisión R9A-7): con el cliente ya en la memoria,
   * el modelo miró su agenda, el negocio o nada, y preguntó solo el
   * servicio. Es la de buscar_cliente para el único cliente que nombra el
   * mensaje. Null si no (o si falla algo: el texto del modelo se queda).
   */
  async preguntaDeSiempreDelTurno(
    t: TurnoHerramientasNegocio,
  ): Promise<PreguntaDeSiempreNegocio | null> {
    if (t.preguntaDeSiempre) return t.preguntaDeSiempre;
    const nombrados = clientesMencionados(t.ctx, t.mensaje);
    if (nombrados.length !== 1) return null;
    try {
      return await this.preguntaDeSiemprePara(t, nombrados[0]);
    } catch {
      return null;
    }
  }

  /**
   * La pregunta de lo de siempre cuando a la reserva nueva del cliente del
   * mensaje no le dicen el servicio y no tiene uno de siempre (duodécima
   * ronda, NU2; vivo 25/12, 3815 y 3852): el cliente es el de
   * servicioDeSiempreSinDecir. Si tampoco le dicen la sede y no tiene una
   * de siempre (un cliente nuevo), las dos cosas en una sola pregunta, como
   * en loDeSiempreEnLaReserva; al admin de sede, solo el servicio. Con
   * «lo de siempre» (R8A-9), o si la conversación ya le fijó algo (su
   * reserva pendiente, sus huecos), no se pregunta. Null si no.
   */
  private async preguntaSinServicioDeSiempre(
    t: TurnoHerramientasNegocio,
  ): Promise<{
    cliente: ClienteRecordado;
    pregunta: PreguntaDeSiempreNegocio;
    porQue: string;
  } | null> {
    const enEste = clientesMencionados(t.ctx, t.mensaje);
    const nombrados = enEste.length
      ? enEste
      : clientesMencionados(t.ctx, t.mensajeAnterior);
    const cliente =
      nombrados.length === 1
        ? t.ctx.clientes.find((c) => c.id === nombrados[0])
        : undefined;
    if (!cliente) return null;
    const catalogo = await this.catalogoDeSusSedes(t);
    if (!catalogo) return null;
    const sin = await this.sinDecirParaLaReserva(t, cliente, catalogo);
    if (!sin?.servicio || sin.loDeSiempre) return null;
    const pendiente = propuestaVigente(t.ctx);
    if (
      (pendiente?.tipo === 'RESERVA' && pendiente.clienteId === cliente.id) ||
      t.ctx.huecos.some((h) => h.citaId == null && h.clienteId === cliente.id)
    ) {
      return null;
    }
    const l = await this.loDeSiempreDelCliente(t, cliente.id);
    if (!l) return null;
    if (
      l.servicioId != null &&
      catalogo.some((g) => g.servicioId === l.servicioId)
    ) {
      return null;
    }
    const yLaSede = sin.sede && l.sedeId == null;
    return {
      cliente,
      porQue: porQueSinServicioDeSiempre(l),
      pregunta: {
        nombre: cliente.nombre,
        verbo: sin.verbo,
        servicio: true,
        sedes: yLaSede ? t.sesion.alcance.sedes.map((x) => x.nombre) : [],
      },
    };
  }

  /**
   * La nota de buscar_servicio cuando el mensaje no dice qué servicio: que
   * pregunte cuál («¿Qué servicio le reservo a David Ortiz?»), sin decir
   * que no lo encuentra ni que no existe (vivo 24/12, 3641).
   */
  private notaSinServicio(t: TurnoHerramientasNegocio, texto: string): string {
    if (clienteSinEncontrar(t)) {
      return `El mensaje no dice qué servicio (${nombreEntreComillas(texto)} no es un servicio que haya dicho): no le digas que no encuentras ese servicio ni que no existe. ${SOLO_EL_CLIENTE}`;
    }
    const nombrados = clientesMencionados(t.ctx, t.mensaje);
    const cliente =
      nombrados.length === 1
        ? t.ctx.clientes.find((c) => c.id === nombrados[0])
        : undefined;
    const verbo = pedidosDelMensaje(t.ctx, t.mensaje).some((p) => p.reserva)
      ? 'reservo'
      : 'busco';
    const pregunta = `¿Qué servicio le ${verbo}${cliente ? ` a ${cliente.nombre}` : ''}?`;
    return `El mensaje no dice qué servicio (${nombreEntreComillas(texto)} no es un servicio que haya dicho): no le digas que no encuentras ese servicio ni que no existe. Pregúntale de tú qué servicio es, en una frase: «${pregunta}». Si ayuda, dile cuáles hay (en hay_en_tus_sedes).`;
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
    /* En la cartera, también por trozos (como el listado del panel). */
    const condicionesPara = (buscado: string): Prisma.UsersWhereInput[] => {
      const palabras = buscado
        .split(/\s+/)
        .filter((p) => p.length >= 2)
        .slice(0, 4);
      const condiciones: Prisma.UsersWhereInput[] = [
        { UserData: { name: { contains: buscado, mode: 'insensitive' } } },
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
      return condiciones;
    };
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
    const enLaCartera = (buscado: string, take = MAX_CLIENTES_BUSQUEDA) =>
      this.prisma.users.findMany({
        where: {
          AND: [carteraDelAlcance(a), { OR: condicionesPara(buscado) }],
        },
        orderBy: [{ UserData: { name: 'asc' } }, { id: 'asc' }],
        take,
        select,
      });
    /* Con un tratamiento delante («la Sra. Soto», «Dr Ortiz», «Don
       Johnson»), tal cual solo vale quien lo lleva en el nombre («Don
       Johnson», revisión R11C-3), no quien lo tiene dentro de otra palabra
       («Dr» en Pedro, «Sra» en Israel: revisión REV-F-3). Si no hay nadie,
       sin el tratamiento («Soto»: prueba en vivo del 27/12, R9C-8) y nunca
       alguien del otro sexo («la Sra. Soto» no es David Soto: REV-F-2). */
    let nombre = texto;
    let deLaCartera = await enLaCartera(texto);
    const tratamiento =
      email || telefono || pareceTelefono
        ? null
        : tratamientoDelante(texto, t.idioma);
    if (tratamiento) {
      deLaCartera = deLaCartera.filter((u) =>
        palabrasSueltas(u.UserData?.name ?? '').includes(tratamiento.palabra),
      );
      if (!deLaCartera.length) {
        nombre = tratamiento.sin;
        /* Con más filas antes de cortar: ocho García mujeres no esconden a
           Pedro García para «el Sr. García» (revisión REV-H-2). */
        deLaCartera = (
          await enLaCartera(
            nombre,
            tratamiento.sexo
              ? MAX_CLIENTES_BUSQUEDA * 5
              : MAX_CLIENTES_BUSQUEDA,
          )
        )
          .filter((u) =>
            delSexoDelTratamiento(tratamiento.sexo, u.UserData?.name),
          )
          .slice(0, MAX_CLIENTES_BUSQUEDA);
      }
    }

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
    /* Lo que acaba de dar esta búsqueda por un nombre es de esos clientes:
       «la cita de Pepa» no se rechaza para la que encontró (R5M-07). */
    if (recordados.length && !email && !telefono && !/[@\d]/.test(texto)) {
      const suyas = palabrasDeUnNombre(nombre);
      if (suyas.length) {
        t.nombresBuscados = [
          ...(t.nombresBuscados ?? []),
          { palabras: suyas, ids: recordados.map((r) => r.c.id) },
        ];
      }
    }

    if (recordados.length === 0) {
      /* Nadie se llama así: puede ser una errata («marta reyez» es Marta
         Reyes). Se enseñan los parecidos de su cartera para preguntar,
         nunca se dice que no existe ni se ofrece el alta sin más (FL-03). */
      if (!email && !telefono && !/[@\d]/.test(texto)) {
        const suyas = palabrasDeUnNombre(nombre);
        if (suyas.length) {
          t.nombresSinCliente = [...(t.nombresSinCliente ?? []), suyas];
        }
        /* Prueba en vivo del 25/12 por la noche (H1, H4): es alguien de su
           equipo («Busca huecos para Lucia Fernandez…», «El de las 10 con
           Ivan Torres»), no un cliente. Ni parecidos ni el alta. */
        /* Con un tratamiento, del equipo solo si dice su nombre de pila: «el
           Dr. Marco Ruiz» o «la Dra. Lucia» sí, «la Sra. Fernandez» por el
           apellido no (revisiones REV-G-1 y REV-H-1). */
        let delEquipo = await this.profesionalQueSeLlamaAsi(
          t,
          tratamiento ? tratamiento.sin : texto,
        );
        if (
          delEquipo &&
          tratamiento &&
          palabrasSueltas(delEquipo.nombre)[0] !==
            palabrasSueltas(tratamiento.sin)[0]
        ) {
          delEquipo = null;
        }
        /* Revisión R10C-2: si el mensaje dice que es un cliente («Busca a la
           clienta Lucia») o en su cartera hay alguien que se llama así sin
           mirar las tildes («Lucia» también es Lucía Sanz), primero sus
           parecidos, con el aviso de que también es de su equipo. */
        const comoCliente = delEquipo
          ? await this.loBuscaComoCliente(t, nombre, delEquipo)
          : null;
        if (delEquipo && !comoCliente) {
          return this.noEsUnClienteSinoDelEquipo(t, delEquipo);
        }
        const aproximados = await this.clientesAproximados(
          t,
          nombre,
          select,
          comoCliente === 'se-llama-igual' ? delEquipo : null,
          tratamiento?.sexo ?? null,
        );
        if (aproximados) return aproximados;
      }
      return {
        datos: {
          clientes: [],
          nota:
            email || telefono
              ? `Nadie en Bookmy tiene ese ${email ? 'email' : 'teléfono'}. Si es un cliente nuevo, ofrece darlo de alta: necesitas su nombre, su teléfono y su email.`
              : `No hay ningún cliente así en tu cartera. Dilo así («No encuentro a nadie con ese nombre»), sin decir que no está registrado: puede ser una errata. Pregúntale si está bien escrito o prueba con su email o su teléfono completos; si es nuevo, ofrece darlo de alta (nombre, teléfono y email).${a.sedeFija != null ? ` ${soloSuSede(a)}` : ''}`,
        },
        tarjetas: [],
        resumen: 'clientes: ninguno',
      };
    }
    /* «Lo de siempre»: lo que más se hace cada uno (FL-12). Solo con pocos
       y de su cartera. */
    const habitual =
      recordados.length <= MAX_CLIENTES_LO_HABITUAL && !fuera
        ? await this.loHabitual(
            t,
            recordados.map((r) => r.c.id),
          )
        : new Map<number, Record<string, unknown>>();
    const unoDeFuera =
      recordados.length === 1 && recordados[0].c.deFuera
        ? notaDeFuera(
            t.sesion.alcance,
            coincide ?? (email ? 'email' : 'telefono'),
          )
        : '';
    /* NU2: el único cliente, para una reserva nueva sin servicio ni sede
       en el mensaje y sin nada de siempre. Si el modelo pregunta ya, solo
       el servicio, el texto fijo pregunta las dos cosas (turno-negocio). */
    const elUnico = recordados.length === 1 ? recordados[0].c : null;
    if (elUnico) {
      const pregunta = await this.preguntaDeSiemprePara(t, elUnico.id);
      if (pregunta) t.preguntaDeSiempre = pregunta;
    }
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
          ...(habitual.has(c.id) ? { lo_habitual: habitual.get(c.id) } : {}),
        })),
        ...(unoDeFuera ? { encontrado_por: coincide ?? null } : {}),
        /* Para el admin de sede, la cartera y las visitas son las de su sede. */
        nota: `${
          recordados.length === 1
            ? `Un cliente: ya es el cliente de esta conversación. Nómbralo y sigue.${unoDeFuera ? ` ${unoDeFuera}` : ''}`
            : 'Varios clientes, enseñados en una tarjeta: pregunta cuál es (sin repetir sus contactos completos).'
        }${
          habitual.size
            ? ' Si te pide «lo de siempre» (o lo habitual), es el lo_de_siempre de su lo_habitual: el servicio que más se ha hecho en los últimos 6 meses, en la sede donde más se lo hace y con quien más se lo hace allí (con sus ids). Úsalo junto, no el primero de cada lista; si no lo tiene, pregúntale de tú qué le hacéis. Nunca uses el servicio ni la sede de lo que se habló antes con otro cliente.'
            : ''
        }${a.sedeFija != null ? ` ${soloSuSede(a)}` : ''}`,
      },
      tarjetas: [tarjeta],
      resumen: `clientes: ${recordados.length}${fuera ? ` (${fuera} de fuera, por búsqueda exacta)` : ''}`,
    };
  }

  /**
   * Con el nombre de alguien de su equipo y ningún cliente que se llame
   * exactamente así (revisión R10C-2), ¿lo busca como cliente? «lo-dice»
   * si el mensaje lo dice junto al nombre («Busca a la clienta Lucia»);
   * «se-llama-igual» si en su cartera hay alguien con todas esas palabras
   * en su nombre, sin mirar las tildes («Lucia» también es Lucía Sanz: la
   * búsqueda exacta sí las mira). Null si no, si el mensaje dice «con» él
   * («Busca huecos con Lucia Fernandez para un cliente nuevo») o si con él
   * elige por escrito uno de los huecos que acaba de ver («El de las 10
   * con Ivan»).
   */
  private async loBuscaComoCliente(
    t: TurnoHerramientasNegocio,
    nombre: string,
    pro: ProfesionalDelEquipo,
  ): Promise<'lo-dice' | 'se-llama-igual' | null> {
    if (this.huecoQueEligePorEscrito(t, pro.id)) return null;
    const suyas = palabrasSueltas(nombre);
    if (!suyas.length) return null;
    const mensaje = ` ${palabrasSueltas(
      typeof t.mensaje === 'string' ? t.mensaje : '',
    ).join(' ')} `;
    /* «con Lucia», «with Ivan Torres»: es el profesional, aunque el mensaje
       hable de un cliente («…para un cliente nuevo»): revisión R11C-2. */
    if (
      new RegExp(String.raw` (?:con (?:el |la )?|with )${suyas[0]} `).test(
        mensaje,
      )
    ) {
      return null;
    }
    /* Que es un cliente lo dice la palabra pegada al nombre («la clienta
       Lucia», «my client Ivan»), no un «cliente» en otro sitio. */
    if (
      new RegExp(
        String.raw` (?:client(?:e|a|es|as|s)?|customers?) ${suyas[0]} `,
      ).test(mensaje)
    ) {
      return 'lo-dice';
    }
    const parecidos = await this.clientesParecidos(t.sesion.alcance, nombre);
    return parecidos.some((p) => {
      const delCliente = palabrasSueltas(p.nombre);
      return suyas.every((w) => delCliente.includes(w));
    })
      ? 'se-llama-igual'
      : null;
  }

  /**
   * El profesional de sus sedes que se llama así (todas las palabras, de
   * uno solo: «Lucia Fernandez», «Ivan»), de los que hacen algo de su
   * catálogo: el admin de sede solo ve los de la suya. Null si no es
   * ninguno, si son varios o si no se puede leer.
   */
  private async profesionalQueSeLlamaAsi(
    t: TurnoHerramientasNegocio,
    texto: string,
  ): Promise<ProfesionalDelEquipo | null> {
    const todos = await this.catalogoDeSusSedes(t);
    if (!todos) return null;
    const suyos = new Map<number, ProfesionalDelEquipo>();
    for (const g of todos) {
      for (const [id, nombre] of g.profesionales) {
        if (!esDeUnProfesional(texto, [nombre])) continue;
        const p = suyos.get(id) ?? { id, nombre, sedes: [] };
        if (!p.sedes.some((s) => s.id === g.sedeId)) {
          p.sedes.push({ id: g.sedeId, nombre: g.sede });
        }
        suyos.set(id, p);
      }
    }
    return suyos.size === 1 ? [...suyos.values()][0] : null;
  }

  /**
   * buscar_cliente con el nombre de alguien de su equipo, sin ningún
   * cliente que se llame así (prueba en vivo del 25/12 por la noche, H1 y
   * H4): no es un cliente y nunca se le ofrece darlo de alta. Si con él
   * elige por escrito uno de los huecos que acaba de ver tras «¿quién está
   * libre…?» («El de las 10 con Ivan Torres»), es como si lo tocara: queda
   * elegido y el turno le pregunta para quién es (el texto fijo de tocarlo).
   * Si no, que busque los huecos con él (o mire su agenda) con el servicio
   * del mensaje o de la conversación; si pedía huecos o una reserva y nadie
   * ha dicho el servicio, el turno le pregunta cuál.
   */
  private async noEsUnClienteSinoDelEquipo(
    t: TurnoHerramientasNegocio,
    pro: ProfesionalDelEquipo,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const suNombre = nombreEntreComillas(pro.nombre);
    const elegido = this.huecoQueEligePorEscrito(t, pro.id);
    if (elegido) {
      elegido.tocado = t.turno;
      t.profesionalSinCliente = { nombre: pro.nombre, hueco: elegido };
      return {
        datos: {
          clientes: [],
          nota: `${suNombre} no es un cliente: es de tu equipo, el profesional del hueco ${elegido.ref} que acaba de elegir (${fechaLarga(elegido.dia, 'es')} a las ${elegido.hora} en ${nombreEntreComillas(elegido.sede)}). No lo busques como cliente: pregúntale solo para quién es ese hueco (su nombre o su teléfono).`,
        },
        tarjetas: [],
        resumen: `clientes: ninguno (${suNombre} es el profesional ${pro.id} del hueco ${elegido.ref} que eligió: se pregunta para quién es)`,
      };
    }
    const mensaje = typeof t.mensaje === 'string' ? t.mensaje : '';
    const pideAlgo =
      pedidosDelMensaje(t.ctx, mensaje).some((x) => x.huecos || x.reserva) ||
      pideUnaCita(mensaje);
    if (pideAlgo && !(await this.servicioDeLaConversacion(t))) {
      t.profesionalSinCliente = {
        nombre: pro.nombre,
        preguntaElServicio: true,
      };
    }
    const donde = pro.sedes
      .map((s) => `${nombreEntreComillas(s.nombre)} (sede_id ${s.id})`)
      .join(', ');
    return {
      datos: {
        clientes: [],
        nota: `${suNombre} no es un cliente: es de tu equipo (profesional_id ${pro.id}, en ${donde}). No lo busques como cliente. Si el mensaje pide huecos o una reserva con ${suNombre}, búscalos con buscar_huecos con profesional_id ${pro.id} y su sede_id, con el servicio que diga el mensaje o la conversación; si nadie lo ha dicho, pregúntale de qué servicio, sin elegirlo tú. Si pregunta por su agenda, mírala con agenda y profesional_id ${pro.id}.${a.sedeFija != null ? ` ${soloSuSede(a)}` : ''}`,
      },
      tarjetas: [],
      resumen: `clientes: ninguno (${suNombre} es el profesional ${pro.id}, de su equipo: no es un cliente)`,
    };
  }

  /**
   * El hueco que elige por escrito justo tras preguntar «¿quién está
   * libre…?», de los que se le acaban de enseñar sin cliente, si es de ese
   * profesional y el mensaje no nombra a ningún cliente ni a otra persona
   * («El de las 10 con Ivan Torres»). Null si no.
   */
  private huecoQueEligePorEscrito(
    t: TurnoHerramientasNegocio,
    profesionalId: number,
  ): HuecoNegocio | null {
    const mensaje = t.mensaje;
    if (
      typeof mensaje !== 'string' ||
      !mensaje.trim() ||
      !preguntaQuienEstaLibre(t.mensajeAnterior)
    ) {
      return null;
    }
    const nombra = personasDelMensaje(t.ctx, mensaje);
    if (nombra.otraPersona || nombra.clientes.length) return null;
    const libres = t.ctx.huecos.filter(
      (h) =>
        h.citaId == null &&
        h.clienteId == null &&
        !h.pidioMover &&
        h.turno != null &&
        h.turno >= t.turno - 1,
    );
    const h = this.elHuecoQueNombra(t, mensaje, libres);
    return h && h.profesionalId === profesionalId ? h : null;
  }

  /**
   * ¿Ya dicen el servicio el mensaje, el anterior o los huecos que acaba de
   * ver? Sin catálogo, se da por dicho (no se pregunta nada fijo).
   */
  private async servicioDeLaConversacion(
    t: TurnoHerramientasNegocio,
  ): Promise<boolean> {
    const todos = await this.catalogoDeSusSedes(t);
    if (!todos) return true;
    const dichos = [
      ...(typeof t.mensaje === 'string' ? [t.mensaje] : []),
      ...(t.mensajeAnterior ? [t.mensajeAnterior] : []),
      ...t.ctx.huecos
        .filter((h) => h.turno === t.turno - 1)
        .map((h) => h.tramo.servicio),
    ];
    return this.dicenElServicio(t, dichos, todos);
  }

  /**
   * Sin ningún cliente que se llame así, los parecidos de su cartera
   * (clientesParecidos), en una tarjeta «¿Te refieres a…?» para que elija o
   * diga que no. Ninguno queda en foco: primero tiene que decir cuál.
   * Con `pro`, alguien de su equipo que también se llama así: la nota lo
   * avisa (revisión R10C-2). Con `sexo`, el del tratamiento, nadie del
   * otro. Null si no hay ninguno.
   */
  private async clientesAproximados(
    t: TurnoHerramientasNegocio,
    texto: string,
    select: {
      id: true;
      email: true;
      UserData: { select: { name: true; phone: true } };
      _count: {
        select: { Appointment: { where: Prisma.AppointmentWhereInput } };
      };
    },
    pro: ProfesionalDelEquipo | null = null,
    sexo: 'mujer' | 'hombre' | null = null,
  ): Promise<ResultadoNegocio | null> {
    const a = t.sesion.alcance;
    /* Tampoco entre los parecidos sale alguien del otro sexo que el del
       tratamiento: «la Sra. Soto» no es David Soto (revisión REV-H-5). */
    const parecidos = (await this.clientesParecidos(a, texto)).filter((p) =>
      delSexoDelTratamiento(sexo, p.nombre),
    );
    if (!parecidos.length) return null;
    const orden = parecidos.map((p) => p.id);
    let filas: unknown;
    try {
      /* Otra vez por su cartera: lo que se enseña es siempre de su alcance. */
      filas = await this.prisma.users.findMany({
        where: { AND: [carteraDelAlcance(a), { id: { in: orden } }] },
        take: MAX_PARECIDOS,
        select,
      });
    } catch {
      return null;
    }
    type Fila = {
      id: number;
      email: string | null;
      UserData: { name: string | null; phone: string | null } | null;
      _count: { Appointment: number };
    };
    const lista = (Array.isArray(filas) ? (filas as Fila[]) : [])
      .filter((u) => orden.includes(u.id))
      .sort((x, y) => orden.indexOf(x.id) - orden.indexOf(y.id));
    if (!lista.length) return null;
    const sinNombre = t.idioma === 'en' ? 'No name' : 'Sin nombre';
    const vistos = lista.map((u) => ({
      c: recordarCliente(t.ctx, {
        id: u.id,
        nombre: u.UserData?.name?.trim() || sinNombre,
        contacto: contactoEnmascarado(u.UserData?.phone, u.email),
        deFuera: false,
        creadoAqui: false,
        turno: t.turno,
      }),
      visitas: u._count.Appointment,
    }));
    const tarjeta: TarjetaClientes = {
      tipo: 'clientes',
      titulo: t.idioma === 'en' ? 'Did you mean…?' : '¿Te refieres a…?',
      clientes: vistos.map(({ c, visitas }) => ({
        ref: c.ref,
        id: c.id,
        nombre: c.nombre,
        contacto: c.contacto,
        visitas,
        deFuera: false,
      })),
    };
    const nombres = vistos.map(({ c }) => nombreEntreComillas(c.nombre));
    return {
      datos: {
        clientes: vistos.map(({ c, visitas }) => ({
          ref: c.ref,
          nombre: c.nombre,
          contacto: c.contacto,
          visitas,
          de_fuera: false,
          aproximado: true,
        })),
        aproximados: true,
        nota: `No hay ningún cliente que se llame exactamente así, pero en tu cartera ${
          vistos.length === 1
            ? 'hay uno parecido'
            : `hay ${vistos.length} parecidos`
        }: ${nombres.join(', ')} (enseñados en una tarjeta). Puede ser una errata: pregúntale de tú, por ejemplo: «¿Te refieres a ${vistos[0].c.nombre}?»${
          vistos.length > 1 ? ' (o cuál de ellos)' : ''
        }, y espera su respuesta. No digas que no existe ni que no está registrado, y no ofrezcas darlo de alta.${
          pro
            ? ` Ojo: ${nombreEntreComillas(pro.nombre)} también se llama así y es de tu equipo (profesional_id ${pro.id}): si el mensaje habla de ese profesional y no de un cliente, no lo busques como cliente; busca sus huecos con buscar_huecos y profesional_id ${pro.id}.`
            : ''
        }${a.sedeFija != null ? ` ${soloSuSede(a)}` : ''}`,
      },
      tarjetas: [tarjeta],
      resumen: `clientes: ninguno exacto, ${vistos.length} parecido${vistos.length === 1 ? '' : 's'}`,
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
    /* Prueba en vivo del 25/12 por la noche (H1): a alguien de su equipo
       no se le da de alta como cliente, salvo que lo pida así («dala de
       alta como clienta»). */
    if (!pideElAlta(t.mensaje) && !pideElAlta(t.mensajeAnterior)) {
      const pro = await this.profesionalQueSeLlamaAsi(t, nombre);
      if (
        pro &&
        palabrasSueltas(pro.nombre).join(' ') ===
          palabrasSueltas(nombre).join(' ')
      ) {
        return error(
          `${nombreEntreComillas(pro.nombre)} es de tu equipo (profesional_id ${pro.id}), no un cliente: no lo des de alta como cliente salvo que te lo pida así. Si pedía huecos o una reserva con ese profesional, búscalos con buscar_huecos y profesional_id ${pro.id}.`,
          `alta: ${nombreEntreComillas(pro.nombre)} es el profesional ${pro.id}, de su equipo, y no pidió darlo de alta`,
        );
      }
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

    /* «Marta Reyez» puede ser Marta Reyes, que ya está en su cartera
       (FL-03): la propuesta lo lleva y la nota pide preguntarlo. */
    const parecidos = (await this.clientesParecidos(a, nombre)).map(
      (c) => c.nombre,
    );
    const propuesta: PropuestaNegocio = {
      ref: siguienteRefNegocio(t.ctx, 'p'),
      tipo: 'ALTA_CLIENTE',
      turno: t.turno,
      expiraEn: this.expira(),
      clienteId: null,
      clienteNombre: nombre,
      cliente: null,
      alta: parecidos.length
        ? { nombre, telefono, email, parecidos }
        : { nombre, telefono, email },
    };
    ponerPropuesta(t.ctx, propuesta);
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
        ...(parecidos.length ? { parecidos } : {}),
        ...datosReemplaza(propuesta),
        nota: `Enseñado en una tarjeta con el botón Confirmar y el aviso de que el cliente acepta los términos y la política de privacidad de Bookmy.${
          parecidos.length
            ? ` Ojo: en tu cartera ya hay ${parecidos.length === 1 ? 'un cliente' : 'clientes'} con un nombre parecido (${parecidos.map((n) => nombreEntreComillas(n)).join(', ')}): pregúntale de tú si no es ${parecidos.length === 1 ? 'esa persona' : 'uno de ellos'} antes de darlo de alta, por ejemplo: «¿No será ${parecidos[0]}?». Si lo es, búscalo con buscar_cliente y no lo des de alta.`
            : ''
        }${textoReemplaza(propuesta)} Pregúntale de tú, por ejemplo: «¿Lo doy de alta?», y espera su respuesta: NO llames a confirmar en esta misma respuesta. No hables de contraseñas: entrará con «¿Olvidaste tu contraseña?».`,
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
    const porIdioma = servicioPorIdiomaDe(c.service.translations);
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
        ...(porIdioma ? { servicioPorIdioma: porIdioma } : {}),
      },
    };
  }

  /**
   * ¿El mensaje hace pedidos para clientes distintos, cada uno en su
   * trozo («resérvale a Ana… y busca huecos para David»)? (S4)
   */
  private pideParaVarios(t: TurnoHerramientasNegocio): boolean {
    return this.pideParaVariosEn(t, t.mensaje);
  }

  /** ¿Hace ese mensaje pedidos para clientes distintos, cada uno en su trozo? */
  private pideParaVariosEn(
    t: TurnoHerramientasNegocio,
    mensaje: string | null | undefined,
  ): boolean {
    const de = new Set(
      pedidosDelMensaje(t.ctx, mensaje)
        .filter((p) => p.clientes.length > 0)
        .map((p) => [...p.clientes].sort((a, b) => a - b).join(',')),
    );
    return de.size > 1;
  }

  /**
   * Lo que pide el mensaje para cada cliente que nombra (S4): reservar (y
   * a qué horas) o solo huecos. Nada en un botón.
   */
  private loQuePideCadaCliente(
    t: TurnoHerramientasNegocio,
  ): Array<{ cliente: ClienteRecordado; pide: LoQuePidePara }> {
    const mensaje = t.mensaje;
    if (!mensaje) return [];
    const ids = [
      ...new Set(pedidosDelMensaje(t.ctx, mensaje).flatMap((p) => p.clientes)),
    ];
    return ids.flatMap((id) => {
      const cliente = t.ctx.clientes.find((c) => c.id === id);
      const pide = cliente
        ? loQuePideParaElCliente(t.ctx, mensaje, id, false)
        : null;
      return cliente && pide ? [{ cliente, pide }] : [];
    });
  }

  /**
   * ¿Es ese hueco la reserva que el mensaje pide para ese cliente (S4)?
   * Uno de los trozos en que pide reservarle lleva su hora y, si los dice,
   * su día, su sede y su servicio. Lo que se busca para otro a la hora de
   * este, pero otro día, en otra sede o de otro servicio, no es su
   * reserva: no se empuja a rehacerla ahí (R6A-5).
   */
  private esLaReservaQuePide(
    t: TurnoHerramientasNegocio,
    pide: LoQuePidePara,
    h: HuecoNegocio,
    hoy: string,
  ): boolean {
    const sedes = t.sesion.alcance.sedes;
    const clientes = t.ctx.clientes.map((c) => c.nombre);
    /* el trozo nombra ese servicio: «un corte» con «Corte de pelo» */
    const nombraElServicio = (trozo: string, servicio: string) =>
      encajaServicio(servicio, trozo, true);
    return pide.reservas.some((r) => {
      if (r.hora !== h.hora) return false;
      if (r.dia && !cuadraConElDia(r.dia, h.dia, null, hoy)) return false;
      /* Otra sede, solo si el trozo la nombra como un sitio y la del hueco
         no sale de ninguna forma, como en cuadraConSuReserva: «…, que luego
         se va a la playa» no es Demo Playa (vivo 25/12, 3768-3769: sin el
         empujón, el modelo preguntó «¿Preparo la reserva?»). */
      const laDice = sedes.some(
        (s) => s.id === h.sedeId && nombraLaSede(r.texto, s, sedes),
      );
      if (
        sedesNombradasComoUnSitio(r.texto, sedes, clientes).length &&
        !laDice
      ) {
        return false;
      }
      const otros = t.ctx.servicios.filter(
        (s) =>
          s.id !== h.tramo.servicioId && nombraElServicio(r.texto, s.nombre),
      );
      return !otros.length || nombraElServicio(r.texto, h.tramo.servicio);
    });
  }

  /**
   * ¿Cuadra una búsqueda con uno de los trozos en que el mensaje pide
   * reservarle a ese cliente? Su hora (si el trozo dice una, la búsqueda
   * la lleva), y su día, su sede y su servicio si los dicen los dos.
   */
  private cuadraConSuReserva(
    t: TurnoHerramientasNegocio,
    pide: LoQuePidePara,
    b: BusquedaDelPedido,
  ): boolean {
    const sedes = t.sesion.alcance.sedes;
    const clientes = t.ctx.clientes.map((c) => c.nombre);
    const soloHora = { diaSemana: null, numero: null, relativo: null };
    return pide.reservas.some((r) => {
      if (
        r.hora &&
        (!b.hora ||
          !cuadraConElDia({ ...soloHora, hora: r.hora }, b.hoy, b.hora, b.hoy))
      ) {
        return false;
      }
      if (r.dia && b.fecha && !cuadraConElDia(r.dia, b.fecha, null, b.hoy)) {
        return false;
      }
      /* Su sede, si el trozo la nombra como un sitio y la de la búsqueda
         no sale de ninguna forma: «… a las 16:00, que luego se va a la
         playa» no es Demo Playa, y la búsqueda de las 16:00 en Demo Centro
         es la suya (3612 dentro de 3606), no la de David. */
      const laDice = sedes.some(
        (s) => s.id === b.sedeId && nombraLaSede(r.texto, s, sedes),
      );
      if (
        sedesNombradasComoUnSitio(r.texto, sedes, clientes).length &&
        !laDice
      ) {
        return false;
      }
      const otros = t.ctx.servicios.filter(
        (s) => s.id !== b.servicioId && encajaServicio(s.nombre, r.texto, true),
      );
      return !otros.length || encajaServicio(b.servicio, r.texto, true);
    });
  }

  /**
   * «Resérvale a Ana Molina un corte… a las 16:00 y busca huecos para
   * David Ortiz ese día» (vivo 24/12, H1 y H5): ¿de quién es esta
   * búsqueda? Si cuadra con la reserva de otro cliente que aún no se ha
   * buscado en este turno ni está preparada, es la suya (`reservaDe`: se
   * apunta al buscar) y sus huecos siguen sin ser de nadie, como en M1. Si
   * no, es la del único cliente al que el mensaje solo le pide huecos
   * (`para`, con su trozo): sus huecos son suyos. Con un tercero, alguien
   * sin nombre o «por si llama alguien» (M3), o con varios que solo piden
   * huecos, de nadie, como siempre.
   */
  private deQuienEsLaBusqueda(
    t: TurnoHerramientasNegocio,
    b: BusquedaDelPedido,
  ): {
    para: { cliente: ClienteRecordado; pedido: PedidoDelMensaje } | null;
    reservaDe: number | null;
  } {
    const nada = { para: null, reservaDe: null };
    const mensaje = t.mensaje;
    if (typeof mensaje !== 'string' || !this.pideParaVarios(t)) return nada;
    if (
      hablaDeUnTercero(mensaje) ||
      paraNadieEnConcreto(mensaje) ||
      hablaDeAlguienSinNombre(mensaje)
    ) {
      return nada;
    }
    const cada = this.loQuePideCadaCliente(t);
    const soloHuecos = cada.filter((x) => x.pide.soloHuecos);
    if (soloHuecos.length !== 1) return nada;
    const suyo = soloHuecos[0].cliente;
    const pendiente = propuestaVigente(t.ctx);
    for (const otro of cada) {
      if (otro.cliente.id === suyo.id || !otro.pide.reserva) continue;
      const yaEsta =
        (t.reservasBuscadas ?? []).includes(otro.cliente.id) ||
        (pendiente?.tipo === 'RESERVA' &&
          pendiente.clienteId === otro.cliente.id &&
          pendiente.turno === t.turno);
      if (!yaEsta && this.cuadraConSuReserva(t, otro.pide, b)) {
        return { para: null, reservaDe: otro.cliente.id };
      }
    }
    const pedido = pedidosDelMensaje(t.ctx, mensaje).find(
      (p) => p.huecos && p.clientes.includes(suyo.id),
    );
    return pedido ? { para: { cliente: suyo, pedido }, reservaDe: null } : nada;
  }

  /**
   * Lo que el mensaje pide para otro cliente y el turno aún no le da (vivo
   * 24/12, H1: en la 3629 y la 3681 se preparó la reserva de Ana y a David
   * no se le buscó nada; el texto fijo de la reserva tapaba lo que dijera
   * el modelo de él). Solo cuando sus huecos serían suyos (como en
   * deQuienEsLaBusqueda): el único cliente que solo pide huecos, junto a
   * otro que pide reservar. Nada si ya tiene sus huecos o su propuesta, o
   * si el texto que sale (el del modelo, sin texto fijo) pregunta por él.
   * La nota dice qué falta, para quién, su día y su sede, y qué servicio:
   * el de su trozo, el de lo del otro (diciéndolo) o que lo pregunte.
   */
  async loQueFaltaDelMensaje(
    t: TurnoHerramientasNegocio,
    textoQueSale: string | null,
  ): Promise<LoQueFaltaDelMensaje | null> {
    const mensaje = t.mensaje;
    if (typeof mensaje !== 'string' || !this.pideParaVarios(t)) return null;
    if (
      hablaDeUnTercero(mensaje) ||
      paraNadieEnConcreto(mensaje) ||
      hablaDeAlguienSinNombre(mensaje)
    ) {
      return null;
    }
    const cada = this.loQuePideCadaCliente(t);
    const soloHuecos = cada.filter((x) => x.pide.soloHuecos);
    if (soloHuecos.length !== 1) return null;
    const suyo = soloHuecos[0].cliente;
    const otro = cada.find((x) => x.pide.reserva && x.cliente.id !== suyo.id);
    if (!otro) return null;
    const tiene =
      t.ctx.propuesta?.clienteId === suyo.id ||
      t.ctx.huecos.some(
        (h) =>
          h.citaId == null && h.clienteId === suyo.id && h.turno === t.turno,
      );
    if (tiene) return null;
    if (textoQueSale?.includes('?') && nombraA(textoQueSale, suyo.nombre)) {
      return null;
    }
    const trozo = pedidosDelMensaje(t.ctx, mensaje).find(
      (p) => p.huecos && p.clientes.includes(suyo.id),
    );
    if (!trozo) return null;
    const a = t.sesion.alcance;
    const nombre = nombreEntreComillas(suyo.nombre);
    const deLoDelOtro = `lo de ${nombreEntreComillas(otro.cliente.nombre)}`;
    const catalogo = await this.catalogo(
      a,
      a.sedes.map((s) => s.id),
      t.idioma,
    );
    const nombra = (texto: string) =>
      catalogo.find((g) =>
        g.nombres.some((n) => encajaServicio(n, texto, true)),
      ) ?? null;
    const suServicio = nombra(trozo.texto);
    /* «búscale a David lo de siempre»: su lo_habitual, nunca lo del otro
       (R7B-10) */
    const loDeSiempre = !suServicio && pideLoDeSiempre(trozo.texto);
    /* Dice algo que puede ser un servicio y no sale tal cual en el
       catálogo («uñas», «un tinte»): no es que no diga ninguno (R7B-9). */
    const conOtrasPalabras =
      !suServicio &&
      !loDeSiempre &&
      this.diceAlgoComoUnServicio(t, trozo.texto, new Map());
    /* lo del otro: su reserva preparada o su búsqueda de este turno */
    const p = t.ctx.propuesta;
    const reservaDelOtro =
      p?.tipo === 'RESERVA' && p.clienteId === otro.cliente.id
        ? (p.reserva ?? null)
        : null;
    const huecoDelOtro = t.ctx.huecos.find(
      (h) => h.citaId == null && h.clienteId == null && h.turno === t.turno,
    );
    const tramoDelOtro = reservaDelOtro?.tramo ?? huecoDelOtro?.tramo ?? null;
    const servicioDelOtro = tramoDelOtro
      ? { id: tramoDelOtro.servicioId, nombre: tramoDelOtro.servicio }
      : null;
    const servicio = suServicio
      ? { id: suServicio.servicioId, nombre: suServicio.nombre }
      : null;
    const linea = textoNegocioLoQueFalta(
      {
        nombre: suyo.nombre,
        servicio: servicio?.nombre ?? null,
        sinHuecos: (t.huecosBuscadosPara ?? []).includes(suyo.id),
      },
      t.idioma,
    );
    if ((t.huecosBuscadosPara ?? []).includes(suyo.id)) {
      return { clienteId: suyo.id, nota: null, linea };
    }
    /* su sede, si la nombra como un sitio («que luego se va a la playa»
       no: R7A-6); si no, la de lo del otro (se dice) */
    const suSede = sedeQuePideElMensaje(
      trozo.texto,
      a.sedes,
      this.clientesConocidos(t),
    );
    const sedeDelOtro = reservaDelOtro
      ? (sedeDelAlcance(a, reservaDelOtro.sedeId) ?? null)
      : huecoDelOtro
        ? (sedeDelAlcance(a, huecoDelOtro.sedeId) ?? null)
        : null;
    const sede = suSede ?? sedeDelOtro;
    /* su día o, sin él («ese día»), el del mensaje */
    const dicho = trozo.dia ?? diaNuevoQueDice(mensaje).dia;
    const hoy = diaEnZona(new Date(), sede?.zona ?? zonaPrincipal(t.sesion));
    const fecha = dicho ? (diasQuePuedeSer(dicho, hoy)[0] ?? null) : null;
    const donde = [
      fecha ? `fecha del ${diaConNombre(fecha)}` : null,
      sede
        ? `sede_id ${sede.id} (${nombreEntreComillas(sede.nombre)}${suSede ? '' : `, la de ${deLoDelOtro}`})`
        : null,
      trozo.hora
        ? `hora_preferida ${trozo.hora}`
        : 'sin hora_preferida (para él no pidió hora)',
    ].filter((x): x is string => !!x);
    const queServicio = servicio
      ? `servicio_id ${servicio.id} (${nombreEntreComillas(servicio.nombre)}, el que dice para él)`
      : servicioDelOtro && !conOtrasPalabras && !loDeSiempre
        ? `servicio_id ${servicioDelOtro.id}: para él no dice servicio, así que usa el de ${deLoDelOtro} (${nombreEntreComillas(servicioDelOtro.nombre)}) y dilo así al contestar; si no encaja, pregúntale de tú qué servicio le busca`
        : null;
    /* con lo de siempre, la sede de su lo_habitual si su trozo no dice otra */
    const dondeLoDeSiempre = donde.filter(
      (x) => suSede || !x.startsWith('sede_id'),
    );
    const nota = loDeSiempre
      ? `Falta lo de ${nombre} (${suyo.ref}): el mensaje también te pide huecos para él (${nombreEntreComillas(trozo.texto, 200)}) y pide lo de siempre. Búscaselos ahora con buscar_huecos con el lo_de_siempre de su lo_habitual (el servicio, la sede y el profesional juntos que te dio buscar_cliente): ${dondeLoDeSiempre.join('; ')}. Si no tiene lo_habitual, pregúntale de tú, en una frase, qué servicio le busca («¿Qué servicio le busco a ${suyo.nombre}?»). No uses el de ${deLoDelOtro}. Son solo huecos: no le prepares la reserva.`
      : conOtrasPalabras
        ? `Falta lo de ${nombre} (${suyo.ref}): el mensaje también te pide huecos para él (${nombreEntreComillas(trozo.texto, 200)}), con un servicio dicho con otras palabras. Búscalo con buscar_servicio con lo que dice y, si sale uno claro, sus huecos con buscar_huecos: ${donde.join('; ')}. Si no sale ninguno claro, pregúntale de tú, en una frase, qué servicio le busca («¿Qué servicio le busco a ${suyo.nombre}?»). No uses el de ${deLoDelOtro}. Son solo huecos: no le prepares la reserva.`
        : queServicio
          ? `Falta lo de ${nombre} (${suyo.ref}): el mensaje también te pide huecos para él (${nombreEntreComillas(trozo.texto, 200)}) y en este turno aún no le has buscado ninguno. Búscaselos ahora con buscar_huecos: ${[...donde, queServicio].join('; ')}. Son solo huecos: no le prepares la reserva; elegirá uno en su tarjeta.`
          : `Falta lo de ${nombre} (${suyo.ref}): el mensaje también te pide huecos para él (${nombreEntreComillas(trozo.texto, 200)}), pero no dice de qué servicio. Pregúntale de tú, en una frase, qué servicio le busca («¿Qué servicio le busco a ${suyo.nombre}?»); no busques ni prepares nada para él.`;
    return { clienteId: suyo.id, nota, linea };
  }

  /** Los trozos del mensaje que son de ese cliente, si el mensaje también tiene trozos de otros. */
  private trozosSuyos(
    t: TurnoHerramientasNegocio,
    mensaje: string,
    clienteId: number,
  ): string[] {
    const trozos = pedidosDelMensaje(t.ctx, mensaje);
    const suyos = trozos.filter((x) => x.clientes.includes(clienteId));
    const deOtros = trozos.some(
      (x) => x.clientes.length > 0 && !x.clientes.includes(clienteId),
    );
    return suyos.length && deOtros ? suyos.map((x) => x.texto) : [];
  }

  /** ¿Es un mensaje con trozos solo de otros clientes, ninguno de este? (R7B-5) */
  private esSoloDeOtros(
    t: TurnoHerramientasNegocio,
    mensaje: string,
    clienteId: number,
  ): boolean {
    const trozos = pedidosDelMensaje(t.ctx, mensaje).filter(
      (x) => x.clientes.length > 0,
    );
    return (
      trozos.length > 0 && !trozos.some((x) => x.clientes.includes(clienteId))
    );
  }

  /**
   * Dónde mirar, en un mensaje, la sede de los huecos de ese cliente
   * (loQueNadiePidio):
   *  · su trozo, si el mensaje tiene trozos de otros y el suyo nombra una
   *    sede como un sitio («… y busca huecos para David ese día en la de la
   *    playa»: R7B-8);
   *  · en este mensaje con varios pedidos, el único trozo cuya hora lleva
   *    la búsqueda, aunque el otro cliente aún no esté en el chat («… a las
   *    16:00 y busca huecos para David… en la de la playa»: lo de las 16:00
   *    es de Ana, R7A-4), nombre o no una sede;
   *  · si no, el mensaje entero (`suyo` false): la sede que se dice para lo
   *    del otro también vale para él (3633), si su servicio se hace allí.
   */
  private sedesParaLosHuecos(
    t: TurnoHerramientasNegocio,
    mensaje: string,
    clienteId: number,
    hora: string | null,
    hoy: string,
    clientes: string[],
  ): { texto: string; suyo: boolean } {
    const sedes = t.sesion.alcance.sedes;
    const suyos = this.trozosSuyos(t, mensaje, clienteId).join(' ');
    if (suyos && sedesNombradasComoUnSitio(suyos, sedes, clientes).length) {
      return { texto: suyos, suyo: true };
    }
    if (mensaje === t.mensaje && hora && !suyos) {
      const pedidos = pedidosDelMensaje(t.ctx, mensaje).filter(
        (x) => x.reserva || x.huecos,
      );
      const soloHora = { diaSemana: null, numero: null, relativo: null };
      const deLaHora = pedidos.filter(
        (x) =>
          !!x.hora &&
          cuadraConElDia({ ...soloHora, hora: x.hora }, hoy, hora, hoy),
      );
      if (pedidos.length > 1 && deLaHora.length === 1) {
        return { texto: deLaHora[0].texto, suyo: true };
      }
    }
    return { texto: mensaje, suyo: false };
  }

  /** ¿Lo nombra este mensaje o el anterior (al que contesta)? */
  private loNombraElMensaje(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
  ): boolean {
    return [t.mensaje, t.mensajeAnterior].some(
      (m) =>
        typeof m === 'string' &&
        personasDelMensaje(t.ctx, m).clientes.includes(c.id),
    );
  }

  /**
   * Lo que nadie pidió para ese cliente en una búsqueda de huecos (vivo
   * 24/12, 3633: «¿Y lo de David?» tras «… y busca huecos para David Ortiz
   * el martes 12» buscó su manicura con Ivan Torres en Demo Playa, lo
   * habitual de David, cuando el mensaje hablaba de un corte en Demo
   * Centro). Mira este mensaje y el anterior:
   *  · el servicio: si lo suyo no dice ninguno (ni otra palabra que pueda
   *    serlo: «un tinte») y los mensajes nombran otros, tiene que ser uno
   *    de esos, el de su propuesta o el de sus huecos de este turno o del
   *    anterior; si no, el error (que pregunte cuál). Si no nombran
   *    ninguno, no se sabe: sigue como siempre;
   *  · la sede: si nombran sedes, una de esas (o la de su propuesta o sus
   *    huecos); si no, el error;
   *  · el profesional: uno que nadie nombra (ni el de su propuesta o sus
   *    huecos) no filtra: se busca con cualquiera y se dice.
   * Con «lo de siempre» (su lo_habitual), su servicio y su profesional
   * valen; con «otra igual» o «con el mismo», su profesional (R7B-2); la
   * sede que nombran, no se cambia. Un mensaje con trozos de
   * otros clientes y ninguno suyo no cuenta (R7B-5); el servicio y la sede
   * que dice su trozo, sí (R7B-8; ver sedesParaLosHuecos).
   */
  private async loQueNadiePidio(
    t: TurnoHerramientasNegocio,
    p: {
      cliente: ClienteRecordado;
      sede: SedeDelAlcance;
      servicio: ServicioDeSede | null;
      deLaSede: ServicioDeSede[];
      profesionalId: number | null;
      validos: ReadonlyMap<number, string>;
      /** la hora de la búsqueda (hora_preferida), si lleva */
      hora: string | null;
    },
  ): Promise<
    | { error: string; resumen: string }
    | { sinProfesional: boolean; aviso: string }
  > {
    const nada = { sinProfesional: false, aviso: '' };
    /* Lo de otro cliente («Resérvale a Ana… en Demo Playa» y luego «Busca
       huecos para David…»): ese mensaje no es suyo (R7B-5). */
    const dichos = [t.mensaje, t.mensajeAnterior].filter(
      (m): m is string =>
        typeof m === 'string' &&
        !!m.trim() &&
        !this.esSoloDeOtros(t, m, p.cliente.id),
    );
    if (!p.servicio) return nada;
    /* «lo de siempre»: su servicio y su profesional valen; una sede que
       nombran, no se cambia */
    const loDeSiempre = dichos.some(pideLoDeSiempre);
    const a = t.sesion.alcance;
    const nombre = nombreEntreComillas(p.cliente.nombre);
    const pendiente = propuestaVigente(t.ctx);
    const suReserva =
      pendiente?.tipo === 'RESERVA' && pendiente.clienteId === p.cliente.id
        ? (pendiente.reserva ?? null)
        : null;
    const susHuecos = t.ctx.huecos.filter(
      (h) =>
        h.citaId == null &&
        h.clienteId === p.cliente.id &&
        h.turno != null &&
        h.turno >= t.turno - 1,
    );
    const loDicen = (g: ServicioDeSede) =>
      [g.nombre, ...g.nombres].some((n) =>
        dichos.some((d) => encajaServicio(n, d, true)),
      );
    /* lo suyo: si el mensaje tiene trozos que no son suyos («Resérvale
       a Ana… y busca huecos para David»), solo los suyos */
    const loSuyo = dichos.map((d) => {
      const trozos = pedidosDelMensaje(t.ctx, d);
      const suyos = trozos.filter((x) => x.clientes.includes(p.cliente.id));
      return suyos.length && suyos.length < trozos.length
        ? suyos.map((x) => x.texto).join(' ')
        : d;
    });
    const servicioId = p.servicio.servicioId;
    const servicioSuyo =
      suReserva?.tramo.servicioId === servicioId ||
      susHuecos.some((h) => h.tramo.servicioId === servicioId);
    const otrosDichos = p.deLaSede.filter(
      (g) => g.servicioId !== servicioId && loDicen(g),
    );
    /* Su trozo nombra otro servicio («… y busca huecos de manicura para
       David», buscando su corte): ese, en una sede que lo haga (R7B-8). */
    const suyos = dichos.flatMap((d) => this.trozosSuyos(t, d, p.cliente.id));
    if (!loDeSiempre && !servicioSuyo && suyos.length) {
      const todos = await this.catalogo(
        a,
        a.sedes.map((s) => s.id),
        t.idioma,
      );
      const nombrados = todos.filter((g) =>
        [g.nombre, ...g.nombres].some((n) =>
          suyos.some((x) => encajaServicio(n, x, true)),
        ),
      );
      const pide = [
        ...new Map(nombrados.map((g) => [g.servicioId, g])).values(),
      ];
      if (pide.length && !pide.some((g) => g.servicioId === servicioId)) {
        const donde = (id: number) =>
          [
            ...new Set(
              todos.filter((g) => g.servicioId === id).map((g) => g.sede),
            ),
          ]
            .map((x) => nombreEntreComillas(x))
            .join(', ');
        const pedidos = pide
          .map(
            (g) =>
              `${nombreEntreComillas(g.nombre)} (servicio_id ${g.servicioId}, en ${donde(g.servicioId)})`,
          )
          .join(' o ');
        return {
          error: `Para ${nombre} el mensaje pide ${pedidos}, no ${nombreEntreComillas(p.servicio.nombre)}: busca ese servicio en una sede que lo haga, o si no lo sabes, pregúntale de tú qué servicio le busca.`,
          resumen: `huecos: para el cliente ${p.cliente.id} el mensaje pide el servicio ${pide.map((g) => g.servicioId).join(',')}, no el ${servicioId}`,
        };
      }
    }
    if (
      !loDeSiempre &&
      !loDicen(p.servicio) &&
      !servicioSuyo &&
      otrosDichos.length > 0 &&
      !loSuyo.some((x) => this.diceAlgoComoUnServicio(t, x, p.validos))
    ) {
      return {
        error: `Para ${nombre} nadie ha pedido ${nombreEntreComillas(p.servicio.nombre)}: para él no dice ningún servicio y los mensajes hablan de ${listaDeIds(
          otrosDichos.map((g) => ({ id: g.servicioId, nombre: g.nombre })),
          'servicio_id',
        )} (su lo_habitual solo vale si te pide «lo de siempre»). No busques un servicio que no te ha dicho: si es ese, busca con ese y díselo; si no lo sabes, pregúntale de tú qué servicio le busca, en una frase («¿Qué servicio le busco a ${p.cliente.nombre}?»).`,
        resumen: `huecos: nadie pidió el servicio ${servicioId} para el cliente ${p.cliente.id}`,
      };
    }
    /* Las que nombran como un sitio («en Demo Centro», «la de la playa»),
       como en sedeQuePideElMensaje: «que luego se va a la playa» no pide
       Demo Playa (3612, R6A-8). Y solo si la de la búsqueda no sale de
       ninguna forma («la de la playa o en el centro»: las dos valen). En
       cada mensaje, lo que toca mirar (sedesParaLosHuecos). */
    const clientes = this.clientesConocidos(t);
    const hoy = diaEnZona(new Date(), p.sede.zona);
    const fuentes = dichos.map((d) =>
      this.sedesParaLosHuecos(t, d, p.cliente.id, p.hora, hoy, clientes),
    );
    const comoUnSitio = new Set(
      fuentes.flatMap((f) =>
        sedesNombradasComoUnSitio(f.texto, a.sedes, clientes).map((s) => s.id),
      ),
    );
    const nombradas = a.sedes.filter((s) => comoUnSitio.has(s.id));
    const laDicen = fuentes.some((f) => nombraLaSede(f.texto, p.sede, a.sedes));
    const sedeSuya =
      suReserva?.sedeId === p.sede.id ||
      susHuecos.some((h) => h.sedeId === p.sede.id);
    /* Dichas para lo de otro cliente y no en lo suyo («Resérvale a Ana…
       en Demo Centro y busca huecos de manicura para David», con la
       manicura solo en Demo Playa): solo si su servicio se hace allí
       (R7B-4). */
    const deLoDeOtro = fuentes.every((f) => !f.suyo);
    const seHaceAlli =
      !deLoDeOtro ||
      !nombradas.length ||
      (
        await this.catalogo(
          a,
          nombradas.map((s) => s.id),
          t.idioma,
        )
      ).some((g) => g.servicioId === servicioId);
    if (nombradas.length && !laDicen && !sedeSuya && seHaceAlli) {
      return {
        error: `Para ${nombre} nadie ha pedido ${nombreEntreComillas(p.sede.nombre)}: los mensajes dicen ${listaDeIds(
          nombradas.map((s) => ({ id: s.id, nombre: s.nombre })),
          'sede_id',
        )}. Busca allí o, si no sabes en qué sede, pregúntaselo.`,
        resumen: `huecos: nadie pidió la sede ${p.sede.id} para el cliente ${p.cliente.id}`,
      };
    }
    const pro = p.profesionalId;
    const deQuien = pro != null ? p.validos.get(pro) : undefined;
    if (loDeSiempre || pro == null || !deQuien) return nada;
    /* «otra igual», «con su peluquero de siempre», «con el mismo», «con
       el otro»: lo pide sin decir su nombre (R7B-2) */
    if (dichos.some(pideElMismoProfesional)) return nada;
    const proSuyo =
      suReserva?.tramo.profesionalId === pro ||
      susHuecos.some((h) => h.profesionalId === pro);
    if (dichos.some((d) => nombraA(d, deQuien)) || proSuyo) return nada;
    return {
      sinProfesional: true,
      aviso: `No filtré por ${nombreEntreComillas(deQuien)}: nadie lo ha pedido para ${nombre} (su lo_habitual solo vale si te pide «lo de siempre»), así que busqué con cualquier profesional. `,
    };
  }

  /* ── Lo de siempre (undécima ronda, 25/12) ───────────────────
     La decisión del dueño: una reserva nueva de un cliente que el mensaje
     no dice dónde ni de qué va a lo de siempre del cliente, y se dice
     («en Demo Playa, donde suele venir»); si el cliente es nuevo, se
     pregunta. */

  /**
   * El catálogo de todas sus sedes, para lo de siempre. Null si no se
   * puede leer: entonces no se aplica (como sin sus citas).
   */
  private async catalogoDeSusSedes(
    t: TurnoHerramientasNegocio,
  ): Promise<ServicioDeSede[] | null> {
    const a = t.sesion.alcance;
    try {
      return await this.catalogo(
        a,
        a.sedes.map((s) => s.id),
        t.idioma,
      );
    } catch {
      return null;
    }
  }

  /**
   * La guarda de R9A-8: el nombre de alguien que el chat aún no conoce, en
   * un mensaje que pide una reserva sin decir el servicio («Resérvale a
   * Marina Nunez el martes 12 a las 10»): que lo busque antes que los
   * huecos. Null si no pide una reserva, si nombra a un cliente que ya
   * conoce o si ya se le avisó en este turno (revisión R9C-1: sin bucle).
   * Lo que va detrás de «a», «para», «for» o «book» no es ese cliente si
   * es un profesional de sus sedes («book Marco at 10»), un servicio de su
   * catálogo («a Haircut»), un día, un mes o una fiesta («for Jan 12»,
   * «para Navidad»), una sede o alguien ya buscado en el turno; y el
   * servicio también lo dicen la pregunta de antes («¿quién está libre…
   * para un corte?») o los huecos sin cliente que acaba de ver (revisión
   * R9C-1, R9C-2 y R9C-5).
   */
  private async alguienSinBuscar(
    t: TurnoHerramientasNegocio,
  ): Promise<string | null> {
    const mensaje = t.mensaje;
    if (
      typeof mensaje !== 'string' ||
      t.avisoBuscarAntesAlCliente ||
      clientesMencionados(t.ctx, mensaje).length ||
      !(
        pedidosDelMensaje(t.ctx, mensaje).some((x) => x.reserva) ||
        pideUnaCita(mensaje)
      )
    ) {
      return null;
    }
    const sedes = t.sesion.alcance.sedes;
    const nombres = nombresDetrasDeLaReserva(mensaje);
    const quizas = nombres.filter(
      (x) => !noEsAlguien(x.nombre, sedes, x.despues),
    );
    if (!quizas.length) return null;
    const todos = await this.catalogoDeSusSedes(t);
    if (!todos) return null;
    const servicios = todos.flatMap((g) => [g.nombre, ...g.nombres]);
    const esServicio = (n: string) =>
      servicios.some((s) => encajaServicio(n, s));
    const profesionales = [
      ...todos.flatMap((g) => [...g.profesionales.values()]),
      ...t.ctx.profesionales.map((p) => p.nombre),
    ];
    const buscados = [
      ...(t.nombresBuscados ?? []).map((x) => x.palabras),
      ...(t.nombresSinCliente ?? []),
    ];
    const yaBuscado = (n: string) => {
      const suyas = palabrasDeUnNombre(n);
      return (
        suyas.length > 0 &&
        buscados.some((b) => suyas.every((w) => b.includes(w)))
      );
    };
    const aQuien = quizas.find(
      (x) =>
        !esServicio(x.nombre) &&
        !esDeUnProfesional(x.nombre, profesionales) &&
        !yaBuscado(x.nombre),
    );
    if (!aQuien) return null;
    /* sin los nombres, salvo los de un servicio («Marina» podría parecerlo) */
    let sinSusNombres = mensaje;
    for (const x of [...nombres].reverse()) {
      if (esServicio(x.nombre)) continue;
      sinSusNombres = `${sinSusNombres.slice(0, x.desde)} ${sinSusNombres.slice(x.desde + x.nombre.length)}`;
    }
    const dichos = [
      sinSusNombres,
      ...(t.mensajeAnterior && preguntaQuienEstaLibre(t.mensajeAnterior)
        ? [t.mensajeAnterior]
        : []),
      ...t.ctx.huecos
        .filter(
          (h) =>
            h.turno === t.turno - 1 && h.clienteId == null && h.citaId == null,
        )
        .map((h) => h.tramo.servicio),
    ];
    return (await this.dicenElServicio(t, dichos, todos))
      ? null
      : aQuien.nombre;
  }

  /**
   * Lo de siempre de un cliente (loDeSiempreDe), leído una vez en el
   * turno. Null si no se puede leer: entonces no se aplica.
   */
  private async loDeSiempreDelCliente(
    t: TurnoHerramientasNegocio,
    clienteId: number,
  ): Promise<LoDeSiempre | null> {
    t.loDeSiempre ??= new Map();
    if (t.loDeSiempre.has(clienteId)) {
      return t.loDeSiempre.get(clienteId) ?? null;
    }
    const filas = await this.citasDeLoHabitual(t, [clienteId]);
    const l = filas
      ? loDeSiempreDe(
          filas.filter(
            (f) => f.userId === clienteId && typeof f.sedeId === 'number',
          ),
        )
      : null;
    t.loDeSiempre.set(clienteId, l);
    return l;
  }

  /**
   * ¿Es el turno del botón Confirmar del alta de este cliente? Entonces el
   * turno sigue con lo que pedía el mensaje del alta (R6B-3), el anterior,
   * y lo de siempre lo mira como con su «sí» escrito (R8A-7).
   */
  private trasConfirmarSuAlta(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
  ): boolean {
    const u = t.ctx.ultimaEjecutada;
    return (
      t.mensaje == null &&
      t.confirmadaConBoton != null &&
      u?.ref === t.confirmadaConBoton &&
      u.tipo === 'ALTA_CLIENTE' &&
      u.turno === t.turno &&
      u.tarjeta.tipo === 'cliente_creado' &&
      u.tarjeta.cliente.id === c.id
    );
  }

  /**
   * ¿Es el «sí» al primer paso de llevar una cita de este cliente a otra
   * sede (R7A-5)? Un «sí» suelto justo tras pedir moverla a una sede que
   * no es la suya: ese paso es la reserva nueva allí (R8B-4), así que la
   * búsqueda es para él y lo de siempre no la pisa (la sede la dijo ese
   * mensaje y el servicio es el de su cita).
   */
  private esElSiParaLaOtraSede(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
  ): boolean {
    const anterior = t.mensajeAnterior;
    if (!esUnSiALaPregunta(t.mensaje) || typeof anterior !== 'string') {
      return false;
    }
    const adonde = sedeAdondeMoverLaCita(
      anterior,
      t.sesion.alcance.sedes,
      this.clientesConocidos(t),
    );
    return (
      adonde != null &&
      t.ctx.citas.some((x) => x.clienteId === c.id && x.sedeId !== adonde.id)
    );
  }

  /**
   * La cita de este cliente que su «sí» lleva a esa sede (duodécima
   * ronda, M1; vivo 25/12, 3840-3843): el «sí» suelto a los dos pasos,
   * justo tras pedir llevarla a esa sede (como esElSiParaLaOtraSede), y su
   * única cita de otra sede con ese servicio que aún se puede cambiar. Su
   * reserva nueva allí es el primer paso: la cancelación de esa va
   * después, con su tarjeta y su «sí». Null si no es eso o no se sabe
   * cuál.
   */
  private citaQueLlevaAOtraSede(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
    sedeId: number,
    servicioId: number,
  ): CitaRecordada | null {
    if (this.sedeAdondeLaLleva(t)?.id !== sedeId) return null;
    return this.suCitaDeOtraSede(t, c, sedeId, servicioId);
  }

  /**
   * La sede adonde el mensaje anterior pedía llevar una cita, si este es
   * el «sí» suelto a sus dos pasos: este turno es el primer paso, su
   * reserva nueva allí (M1). Null si no es eso.
   */
  private sedeAdondeLaLleva(
    t: TurnoHerramientasNegocio,
  ): SedeDelAlcance | null {
    const anterior = t.mensajeAnterior;
    if (!esUnSiALaPregunta(t.mensaje) || typeof anterior !== 'string') {
      return null;
    }
    /* nunca otra reserva («Resérvale otra manicura en Demo Playa», R9B-2) */
    if (pideReservaNueva(anterior)) return null;
    /* En el turno anterior buscar_huecos dijo los dos pasos (su cita_ref y
       otra sede en el mensaje): esa sede, se pidiera como se pidiera
       («Mejor en Demo Playa», «Ponla en Demo Playa», revisión R9C-7). */
    const dichos = t.ctx.dosPasos;
    if (dichos && dichos.turno === t.turno - 1) {
      return sedeDelAlcance(t.sesion.alcance, dichos.sedeId);
    }
    /* si no, el de antes pedía llevar su cita allí («Pásala a la playa»,
       «Move it to Demo Playa») */
    if (
      !(
        pideMoverCita(anterior) ||
        VERBO_DE_LLEVAR.test(normalizarClave(anterior))
      )
    ) {
      return null;
    }
    return sedeAdondeMoverLaCita(
      anterior,
      t.sesion.alcance.sedes,
      this.clientesConocidos(t),
    );
  }

  /**
   * ¿Rehace la reserva pendiente del primer paso de llevar su cita a otra
   * sede («Sí, pero a las 11» tras su tarjeta)? La misma clienta, la misma
   * sede y el mismo servicio, sin pedir otra más («también otra», «otra
   * más»): sigue siendo el primer paso (revisión R9B-6). «A otra hora» u
   * «otro horario» no es otra cita (revisión R9C-9).
   */
  private rehaceElPrimerPaso(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
    hueco: HuecoNegocio,
  ): boolean {
    const pendiente = propuestaVigente(t.ctx);
    return (
      pendiente?.tipo === 'RESERVA' &&
      pendiente.clienteId === c.id &&
      pendiente.reserva?.sedeId === hueco.sedeId &&
      pendiente.reserva.tramo.servicioId === hueco.tramo.servicioId &&
      !!pendiente.otrasCitas?.some((o) => o.seCancelaDespues) &&
      !PIDE_OTRA_CITA_MAS.test(normalizarClave(t.mensaje ?? ''))
    );
  }

  /** Su única cita de otra sede con ese servicio que aún se puede cambiar (M1). */
  private suCitaDeOtraSede(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
    sedeId: number,
    servicioId: number,
  ): CitaRecordada | null {
    const suyas = t.ctx.citas.filter(
      (x) =>
        x.clienteId === c.id &&
        x.sedeId !== sedeId &&
        x.servicioId === servicioId &&
        x.modificable !== false,
    );
    return suyas.length === 1 ? suyas[0] : null;
  }

  /**
   * El hueco sin cliente que ya eligió para ese cliente (duodécima ronda,
   * B4; vivo 25/12, 3820-3829): lo tocó en su tarjeta en este turno o en
   * el anterior (tocado, como en preparar_reserva) o lo eligió por escrito
   * justo tras preguntar «¿quién está libre…?» (en este mensaje, o en el
   * anterior si la pregunta va dos mensajes atrás: R8A-3), y este mensaje
   * nombra a ese cliente y a nadie más. O al revés: tras la pregunta, el
   * mensaje anterior dijo para quién («Para David Ortiz») y este elige el
   * hueco sin nombrar a nadie («El de las 10 con Marco», revisión R9A-5).
   * Su servicio, su sede y su profesional ya los eligió: lo de siempre no
   * los cambia. Null si no, o si este mensaje pide «lo de siempre»: lo
   * que dice ahora manda sobre el servicio del hueco (revisión R9A-4).
   */
  private huecoQueEligio(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
  ): HuecoNegocio | null {
    if (typeof t.mensaje !== 'string' || !t.mensaje.trim()) return null;
    if (pideLoDeSiempre(t.mensaje)) return null;
    const nombra = personasDelMensaje(t.ctx, t.mensaje);
    if (nombra.otraPersona || nombra.clientes.some((id) => id !== c.id)) {
      return null;
    }
    const libres = t.ctx.huecos.filter(
      (h) => h.citaId == null && h.clienteId == null && !h.pidioMover,
    );
    const desde = (turno: number) =>
      libres.filter((h) => h.turno != null && h.turno >= turno);
    if (!nombra.clientes.length) {
      const anterior = t.mensajeAnterior;
      if (
        typeof anterior !== 'string' ||
        !preguntaQuienEstaLibre(t.mensajeAntesDelAnterior)
      ) {
        return null;
      }
      const antes = personasDelMensaje(t.ctx, anterior);
      if (
        antes.otraPersona ||
        antes.clientes.length !== 1 ||
        antes.clientes[0] !== c.id
      ) {
        return null;
      }
      return this.elHuecoQueNombra(t, t.mensaje, desde(t.turno - 2));
    }
    const tocado = libres
      .filter((h) => h.tocado != null && h.tocado >= t.turno - 1)
      .sort((x, y) => (y.tocado ?? 0) - (x.tocado ?? 0))[0];
    if (tocado) return tocado;
    if (preguntaQuienEstaLibre(t.mensajeAnterior)) {
      return this.elHuecoQueNombra(t, t.mensaje, desde(t.turno - 1));
    }
    const anterior = t.mensajeAnterior;
    if (
      typeof anterior === 'string' &&
      preguntaQuienEstaLibre(t.mensajeAntesDelAnterior)
    ) {
      const antes = personasDelMensaje(t.ctx, anterior);
      if (antes.clientes.length || antes.otraPersona) return null;
      return this.elHuecoQueNombra(t, anterior, desde(t.turno - 2));
    }
    return null;
  }

  /**
   * El hueco de esos que señala el texto por su hora, su día o su
   * profesional («el de las 10 con Marco», «the one at 10 with Marco»):
   * solo si dice la hora o el profesional y cuadra uno solo (o el mismo
   * de dos búsquedas: el último). Null si no.
   */
  private elHuecoQueNombra(
    t: TurnoHerramientasNegocio,
    texto: string,
    huecos: readonly HuecoNegocio[],
  ): HuecoNegocio | null {
    const dias = diasDelMensaje(texto);
    const hoy = diaEnZona(new Date(), zonaPrincipal(t.sesion));
    const noSon = [
      ...this.clientesConocidos(t),
      ...t.sesion.alcance.sedes.map((s) => s.nombre),
    ];
    const suyo = (h: HuecoNegocio) =>
      nombraAUnProfesional(texto, [h.profesional], noSon);
    const conProfesional = huecos.some(suyo);
    if (!conProfesional && !dias.some((d) => d.hora)) return null;
    const cuadran = huecos.filter(
      (h) =>
        dias.every((d) => cuadraConElDia(d, h.dia, h.hora, hoy)) &&
        (!conProfesional || suyo(h)),
    );
    const ultimo = cuadran[cuadran.length - 1];
    if (!ultimo) return null;
    const mismo = (h: HuecoNegocio) =>
      h.dia === ultimo.dia &&
      h.hora === ultimo.hora &&
      h.sedeId === ultimo.sedeId &&
      h.profesionalId === ultimo.profesionalId &&
      h.tramo.servicioId === ultimo.tramo.servicioId;
    return cuadran.every(mismo) ? ultimo : null;
  }

  /**
   * ¿Pide este mensaje algo que no es ese hueco? Otro día u otra hora
   * («Para David Ortiz, pero a las 11»), una franja, o cualquier palabra
   * que no sea de quien solo dice para quién es (soloDiceElHueco): otro
   * servicio, otra sede o que no sea en la suya («pero en la playa»,
   * «pero no en el centro»), otro profesional o que no sea con el suyo
   * («no con Marco», «sin Marco», «con la otra»), o la hora o el día
   * dichos de otra forma («una hora después», «más tarde», «la semana que
   * viene», «but the next day»). Entonces se busca lo que pide, sin lo de
   * siempre: el hueco ya dijo el servicio y la sede (B4; revisión R9A-1 a
   * R9A-3 y R9B-1).
   */
  private async pideOtraCosaQueElHueco(
    t: TurnoHerramientasNegocio,
    h: HuecoNegocio,
    cliente: { nombre: string },
  ): Promise<boolean> {
    const m = t.mensaje;
    if (typeof m !== 'string') return false;
    const hoy = diaEnZona(new Date(), zonaPrincipal(t.sesion));
    const dias = diasDelMensaje(m);
    if (dias.some((d) => !cuadraConElDia(d, h.dia, h.hora, hoy))) {
      return true;
    }
    /* Una franja es otra cosa, salvo la de su misma hora dicha con ella
       («at 10 in the morning», «a las 5 de la tarde»: revisión R9C-3). */
    const franja = horaYDiaDelMensaje(m, t.idioma).franja;
    const hh = Number(h.hora.slice(0, 2));
    const suFranja = franja
      ? /manana|morning/.test(normalizarClave(franja))
        ? hh < 12
        : /tarde|afternoon/.test(franja)
          ? hh >= 12 && hh < 21
          : hh >= 19
      : false;
    if (franja && !(suFranja && dias.some((d) => d.hora))) return true;
    const delServicio = ((await this.catalogoDeSusSedes(t)) ?? [])
      .filter((g) => g.servicioId === h.tramo.servicioId)
      .flatMap((g) => [g.nombre, ...g.nombres]);
    const suyos = [
      cliente.nombre,
      h.profesional,
      h.sede,
      h.tramo.servicio,
      ...delServicio,
    ];
    return !soloDiceElHueco(m, h, cliente.nombre, suyos, hoy);
  }

  /**
   * ¿Copia este mensaje lo del otro cliente del mensaje anterior? «Y a Ana
   * Molina también», «Y otro igual para Ana Molina», «lo mismo para
   * David», «same for David» tras un mensaje con pedidos solo de otros:
   * vale lo que se pidió o se le preparó a ese otro, y lo de siempre no se
   * mira (R8A-1).
   */
  private copiaLoDelOtro(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
  ): boolean {
    const { mensaje, mensajeAnterior } = t;
    return (
      typeof mensaje === 'string' &&
      typeof mensajeAnterior === 'string' &&
      COPIA_LO_DE_ANTES.test(normalizarClave(mensaje)) &&
      this.esSoloDeOtros(t, mensajeAnterior, c.id)
    );
  }

  /**
   * Los mensajes que cuentan para la reserva de ese cliente: este y el
   * anterior (al que contesta), sin los que solo traen pedidos de otros
   * clientes (R7B-5).
   */
  private dichosParaLaReserva(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
  ): string[] {
    return [t.mensaje, t.mensajeAnterior].filter(
      (m): m is string =>
        typeof m === 'string' && !!m.trim() && !this.esSoloDeOtros(t, m, c.id),
    );
  }

  /**
   * ¿Dicen dónde? Una sede nombrada como un sitio, una que excluyen, «la
   * otra sede», una dicha en minúscula con su artículo («en el centro»,
   * «pero no en la playa»), una respuesta que solo la dice («playa», «la
   * primera»: diceUnaSedeParaLaReserva, R8B-1, R8B-2 y R8A-8) o un
   * profesional del negocio (que la fija: los del negocio, los ya vistos,
   * los del catálogo `todos` y `otros`, como el del hueco que se
   * prepara). «Que luego se va a la playa» no lo dice (R6A-8).
   */
  private async dicenLaSede(
    t: TurnoHerramientasNegocio,
    dichos: readonly string[],
    todos: readonly ServicioDeSede[],
    otros: readonly string[] = [],
  ): Promise<boolean> {
    const a = t.sesion.alcance;
    const clientes = this.clientesConocidos(t);
    if (dichos.some((d) => diceUnaSedeParaLaReserva(d, a.sedes, clientes))) {
      return true;
    }
    const profesionales = [
      ...(await this.nombresDeProfesionales(t)),
      ...t.ctx.profesionales.map((p) => p.nombre),
      ...todos.flatMap((g) => [...g.profesionales.values()]),
      ...otros,
    ];
    const noSon = [...clientes, ...a.sedes.map((s) => s.nombre)];
    return dichos.some((d) => nombraAUnProfesional(d, profesionales, noSon));
  }

  /**
   * ¿Dicen qué servicio? Uno del catálogo de sus sedes (con cualquiera de
   * sus nombres), una palabra corta de uno («spa») o algo que puede serlo
   * («un tinte», «uñas»: diceAlgoComoUnServicio). Entonces vale lo que
   * busque el modelo, como antes (los sinónimos, R6A-1).
   */
  private async dicenElServicio(
    t: TurnoHerramientasNegocio,
    dichos: readonly string[],
    todos: readonly ServicioDeSede[],
  ): Promise<boolean> {
    const nombres = todos.flatMap((g) => [g.nombre, ...g.nombres]);
    if (nombres.some((n) => dichos.some((d) => encajaServicio(n, d, true)))) {
      return true;
    }
    const cortas = new Set(
      nombres.flatMap((n) => palabrasDe(n)).filter((w) => w.length === 3),
    );
    if (dichos.some((d) => palabrasDe(d).some((w) => cortas.has(w)))) {
      return true;
    }
    const profesionales = new Map(
      (await this.nombresDeProfesionales(t)).map((n, i) => [i, n] as const),
    );
    return dichos.some((d) => this.diceAlgoComoUnServicio(t, d, profesionales));
  }

  /**
   * Lo que no le dicen a la reserva nueva de ese cliente: la sede (solo el
   * dueño con varias sedes; el encargado tiene la suya) y el servicio.
   * Solo por escrito (un botón no dice nada; el Confirmar de su alta, sí:
   * sigue con el mensaje del alta, R8A-7), con el cliente nombrado en
   * este mensaje o en el anterior (loNombraElMensaje) y pedidos para él
   * solo: con trozos para varios clientes sigue lo de la décima ronda
   * (R6A-5, R7B-*), y con «con el mismo» también (su lo_habitual, R7B-2),
   * como al preguntar quién está libre (A3) o pedir mover una cita. Con
   * «lo de siempre», sí: es lo mismo que la regla, si lo tiene (R8A-9).
   * Tampoco con dos clientes en un mismo trozo («a Ana Molina y a Elena
   * Soto», R8A-2), cuando copia lo del otro cliente del mensaje anterior
   * («Y a Ana también», R8A-1), tras «¿quién está libre…?» (el hueco que
   * enseñó es el que elige, R8A-3), cuando es para el hueco que ya eligió
   * (lo tocó o lo dijo tras esa pregunta: huecoQueEligio, B4) ni al mover,
   * como en buscar_huecos: si no pide reservar y hay una cita que mover
   * (pideMoverEnContexto; «mejor el…» solo, no, R8A-6). Null si no aplica
   * o no falta nada.
   */
  private async sinDecirParaLaReserva(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
    todos: readonly ServicioDeSede[],
    profesionales: readonly string[] = [],
  ): Promise<SinDecir | null> {
    const trasSuAlta = this.trasConfirmarSuAlta(t, c);
    const mensaje = trasSuAlta ? '' : t.mensaje;
    if (typeof mensaje !== 'string') return null;
    if (!trasSuAlta && !mensaje.trim()) return null;
    if (!this.loNombraElMensaje(t, c)) return null;
    if (
      this.copiaLoDelOtro(t, c) ||
      this.esElSiParaLaOtraSede(t, c) ||
      this.huecoQueEligio(t, c)
    ) {
      return null;
    }
    const dichos = this.dichosParaLaReserva(t, c);
    if (
      !dichos.length ||
      dichos.some(
        (d) =>
          this.pideParaVariosEn(t, d) ||
          clientesMencionados(t.ctx, d).length > 1 ||
          pideElMismoProfesional(d),
      ) ||
      preguntaQuienEstaLibre(mensaje) ||
      /* tras «¿quién está libre…?», «Resérvale a David lo de siempre a
         las 10 con Marco» pide lo de siempre (revisión R9A-4) */
      (preguntaQuienEstaLibre(t.mensajeAnterior) &&
        !pideLoDeSiempre(mensaje)) ||
      (!pideReservaNueva(mensaje) &&
        pideMoverEnContexto(t.ctx, mensaje, t.turno))
    ) {
      return null;
    }
    const a = t.sesion.alcance;
    const sede =
      a.sedeFija == null &&
      a.sedes.length >= 2 &&
      !(await this.dicenLaSede(t, dichos, todos, profesionales));
    /* «lo de siempre» en este mensaje manda sobre el servicio que dijo el
       anterior («¿quién está libre… para un corte?», revisión R9A-4) */
    const servicio = !(await this.dicenElServicio(
      t,
      pideLoDeSiempre(mensaje) ? [mensaje] : dichos,
      todos,
    ));
    if (!sede && !servicio) return null;
    const reserva = dichos.some(
      (d) =>
        pedidosDelMensaje(t.ctx, d).some((x) => x.reserva) || pideUnaCita(d),
    );
    return {
      sede,
      servicio,
      verbo: reserva ? 'reservo' : 'busco',
      ...(dichos.some((d) => pideLoDeSiempre(d)) ? { loDeSiempre: true } : {}),
    };
  }

  /**
   * La sede y el servicio de la reserva nueva de ese cliente, frente a lo
   * de siempre (sinDecirParaLaReserva dice qué no le dicen):
   *  · el servicio que no dicen es el suyo de siempre (loDeSiempreDe); si
   *    no tiene uno, que pregunte cuál («¿Qué servicio le reservo a…?»);
   *  · la sede que no dicen es la suya de siempre para ese servicio
   *    (sedeDeSiempre); si no tiene una, que pregunte en cuál («¿En qué
   *    sede le reservo a…: Demo Centro o Demo Playa?»), y si allí no se
   *    hace ese servicio, que lo diga y pregunte.
   * Lo que ya fijó la conversación no se cambia: su reserva pendiente o
   * sus huecos que siguen en la memoria (los de la última búsqueda, aunque
   * después hubiera una pregunta en medio, R8A-10), en esa sede o de ese
   * servicio (de ellos sale si fue lo de siempre). Con un error, no se
   * busca ni se prepara nada; si no, lo que salió de lo de siempre (para
   * decirlo).
   */
  private async loDeSiempreEnLaReserva(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
    p: {
      sedeId: number;
      servicioId: number;
      /** buscar_huecos o preparar_reserva (con un hueco que no es suyo) */
      herramienta: 'huecos' | 'preparar_reserva';
      /** el profesional del hueco que se prepara: si lo nombran, fija la sede */
      profesional?: string;
    },
  ): Promise<LoDeSiempreEnLaReserva> {
    const a = t.sesion.alcance;
    const todos = await this.catalogoDeSusSedes(t);
    if (!todos) return { deSiempre: null };
    const sin = await this.sinDecirParaLaReserva(
      t,
      c,
      todos,
      p.profesional ? [p.profesional] : [],
    );
    if (!sin) return { deSiempre: null };
    const pendiente = propuestaVigente(t.ctx);
    const deAntes = [
      ...(pendiente?.tipo === 'RESERVA' &&
      pendiente.clienteId === c.id &&
      pendiente.reserva
        ? [
            {
              sedeId: pendiente.reserva.sedeId,
              servicioId: pendiente.reserva.tramo.servicioId,
              deSiempre: pendiente.deSiempre,
            },
          ]
        : []),
      ...t.ctx.huecos
        .filter((h) => h.citaId == null && h.clienteId === c.id)
        .map((h) => ({
          sedeId: h.sedeId,
          servicioId: h.tramo.servicioId,
          deSiempre: h.deSiempre,
        })),
    ];
    const sedeDeAntes = deAntes.filter((x) => x.sedeId === p.sedeId);
    const servicioDeAntes = deAntes.filter(
      (x) => x.servicioId === p.servicioId,
    );
    const deSiempre: DeSiempre = {};
    if (sin.sede && sedeDeAntes.some((x) => x.deSiempre?.sede)) {
      deSiempre.sede = true;
    }
    if (sin.servicio && servicioDeAntes.some((x) => x.deSiempre?.servicio)) {
      deSiempre.servicio = true;
    }
    const miraSede = sin.sede && !sedeDeAntes.length;
    const miraServicio = sin.servicio && !servicioDeAntes.length;
    const hecho = () => ({
      deSiempre: deSiempre.sede || deSiempre.servicio ? deSiempre : null,
    });
    if (!miraSede && !miraServicio) return hecho();
    const l = await this.loDeSiempreDelCliente(t, c.id);
    if (!l) return hecho();

    const nombre = nombreEntreComillas(c.nombre);
    /* sin citas, solo por venir o con una sola visita: como uno nuevo */
    const pocas = conPocasCitas(l);
    const enPreparar = p.herramienta === 'preparar_reserva';
    const de = enPreparar ? 'preparar_reserva' : 'huecos';
    /* al preparar, siempre es reservar */
    const verbo = enPreparar ? 'reservo' : sin.verbo;
    const servicioDe = (id: number) =>
      todos.find((g) => g.servicioId === id) ?? null;
    if (miraServicio) {
      const suyo = l.servicioId != null ? servicioDe(l.servicioId) : null;
      /* «lo de siempre» sin uno de siempre: aquí no se pregunta (R8A-9) */
      if (!suyo && sin.loDeSiempre) return hecho();
      if (!suyo) {
        /* sin sede de siempre tampoco (un cliente nuevo), las dos cosas en
           una sola pregunta */
        const yLaSede = sin.sede && l.sedeId == null;
        const pregunta: PreguntaDeSiempreNegocio = {
          nombre: c.nombre,
          verbo,
          servicio: true,
          sedes: yLaSede ? a.sedes.map((x) => x.nombre) : [],
        };
        t.preguntaDeSiempre = pregunta;
        return {
          error: errorSinServicioDeSiempre(
            c.nombre,
            porQueSinServicioDeSiempre(l),
            pregunta,
          ),
          resumen: `${de}: sin servicio en el mensaje y el cliente ${c.id} no tiene uno de siempre: que pregunte`,
        };
      }
      if (suyo.servicioId !== p.servicioId) {
        const s = sin.sede ? sedeDeSiempre(l, suyo.servicioId) : null;
        const alli = s != null ? sedeDelAlcance(a, s) : null;
        const donde = alli
          ? ` y sede_id ${alli.id} (${nombreEntreComillas(alli.nombre)}, donde suele venir)`
          : '';
        return {
          error: `Para ${nombre} el mensaje no dice el servicio, así que es el suyo de siempre: ${nombreEntreComillas(suyo.nombre)} (servicio_id ${suyo.servicioId}). ${
            enPreparar
              ? `Ese hueco es de otro servicio: no lo prepares. Busca sus huecos con buscar_huecos con servicio_id ${suyo.servicioId}${donde} y prepara uno de esos.`
              : `Busca con servicio_id ${suyo.servicioId}${donde}.`
          } No le preguntes el servicio: díselo («${suyo.nombre}, su servicio de siempre»).`,
          resumen: `${de}: sin servicio en el mensaje, el de siempre del cliente ${c.id} es el ${suyo.servicioId}, no el ${p.servicioId}`,
        };
      }
      deSiempre.servicio = true;
    }
    if (miraSede) {
      const s = sedeDeSiempre(l, p.servicioId);
      const suya = s != null ? sedeDelAlcance(a, s) : null;
      if (!suya && sin.loDeSiempre) return hecho();
      if (!suya) {
        const porQue = pocas ?? 'no va más a una que a otra';
        const pregunta: PreguntaDeSiempreNegocio = {
          nombre: c.nombre,
          verbo,
          servicio: false,
          sedes: a.sedes.map((x) => x.nombre),
        };
        t.preguntaDeSiempre = pregunta;
        return {
          error: `Para ${nombre} el mensaje no dice la sede y no tiene una de siempre (${porQue}): no busques ni prepares nada. Pregúntale de tú en qué sede, en una frase: «${textoNegocioPreguntaDeSiempre(pregunta, 'es')}».`,
          resumen: `${de}: sin sede en el mensaje y el cliente ${c.id} no tiene una de siempre: que pregunte`,
        };
      }
      if (suya.id !== p.sedeId) {
        const loHacen = todos.filter((g) => g.servicioId === p.servicioId);
        /* Un «sí» suelto a la pregunta de abajo («… no se hace X: ¿se lo
           reservo en Demo Centro?») acepta una sede que lo hace: no se
           vuelve a preguntar (R8A-8). No es la de siempre: no se dice. */
        if (
          !loHacen.some((g) => g.sedeId === suya.id) &&
          loHacen.some((g) => g.sedeId === p.sedeId) &&
          esUnSiALaPregunta(t.mensaje)
        ) {
          return hecho();
        }
        if (!loHacen.some((g) => g.sedeId === suya.id) && sin.loDeSiempre) {
          return hecho();
        }
        if (!loHacen.some((g) => g.sedeId === suya.id)) {
          const servicio = loHacen[0]?.nombre ?? 'ese servicio';
          const otras = [...new Set(loHacen.map((g) => g.sede))];
          return {
            error: `Para ${nombre} el mensaje no dice la sede y en la suya de siempre, ${nombreEntreComillas(suya.nombre)}, donde suele venir, no se hace ${nombreEntreComillas(servicio)}: no busques ni prepares nada. Díselo y pregúntale de tú en qué sede, en una frase: «En ${suya.nombre}, donde suele venir, no se hace ${servicio}: ¿se lo ${verbo} en ${listaConO(otras)}?».`,
            resumen: `${de}: sin sede en el mensaje, la de siempre del cliente ${c.id} (la ${suya.id}) no hace el servicio ${p.servicioId}: que pregunte`,
          };
        }
        return {
          error: `Para ${nombre} el mensaje no dice la sede, así que es la suya de siempre: ${nombreEntreComillas(suya.nombre)} (sede_id ${suya.id}), donde suele venir. ${
            enPreparar
              ? `Ese hueco es de otra sede: no lo prepares. Busca sus huecos con buscar_huecos con sede_id ${suya.id} y prepara uno de esos.`
              : `Busca con sede_id ${suya.id} y un servicio_id de esa sede (si no lo tienes, buscar_servicio con sede_id ${suya.id}).`
          } No le preguntes la sede: díselo («en ${suya.nombre}, donde suele venir»).`,
          resumen: `${de}: sin sede en el mensaje, la de siempre del cliente ${c.id} es la ${suya.id}, no la ${p.sedeId}`,
        };
      }
      deSiempre.sede = true;
    }
    return hecho();
  }

  /**
   * Lo que se dijo de lo de siempre a quien pide los huecos (o la
   * reserva): la nota para que lo diga igual que el texto fijo. Vacío si
   * nada salió de ahí.
   */
  private notaDeSiempre(
    c: ClienteRecordado,
    deSiempre: DeSiempre | null,
    sede: string,
    servicio: string,
  ): string {
    if (!deSiempre) return '';
    const nombre = nombreEntreComillas(c.nombre);
    if (deSiempre.sede && deSiempre.servicio) {
      return ` Para ${nombre} el mensaje no dice el servicio ni la sede: son los de siempre, ${nombreEntreComillas(servicio)} en ${nombreEntreComillas(sede)}, donde suele venir. Díselo así («${servicio}, su servicio de siempre, en ${sede}, donde suele venir»).`;
    }
    if (deSiempre.sede) {
      return ` Para ${nombre} el mensaje no dice la sede: es la suya de siempre, ${nombreEntreComillas(sede)}, donde suele venir. Díselo así («en ${sede}, donde suele venir»).`;
    }
    return ` Para ${nombre} el mensaje no dice el servicio: es el suyo de siempre, ${nombreEntreComillas(servicio)}. Díselo así («${servicio}, su servicio de siempre»).`;
  }

  /**
   * ¿Dice algo que pueda ser un servicio? Una palabra de 4 letras o más
   * (o «cut», «dye», «wax») que no es de una orden («busca», «resérvale»),
   * del día o la hora, ni el nombre de un cliente, de una sede o de un
   * profesional: «un tinte» puede ser «Color y mechas» aunque no se llame
   * así.
   */
  private diceAlgoComoUnServicio(
    t: TurnoHerramientasNegocio,
    texto: string,
    profesionales: ReadonlyMap<number, string>,
  ): boolean {
    const nombres = new Set(
      [
        ...t.ctx.clientes.map((c) => c.nombre),
        ...t.sesion.alcance.sedes.map((s) => s.nombre),
        ...t.ctx.profesionales.map((x) => x.nombre),
        ...profesionales.values(),
      ].flatMap((n) => palabrasDe(n)),
    );
    /* «uñas» sin la tilde es «unas», que no cuenta: se mira tal cual */
    if (/(?<![\p{L}\p{N}])uñas(?![\p{L}\p{N}])/iu.test(texto)) return true;
    return palabrasDe(texto).some(
      (w) =>
        (w.length >= 4 || SERVICIOS_DE_TRES_LETRAS.has(w)) &&
        !/\d/.test(w) &&
        !NO_SON_DE_UN_SERVICIO.has(w) &&
        !ORDENES_Y_RELLENO.has(w) &&
        !nombres.has(w),
    );
  }

  /**
   * Para quién son los huecos de una reserva nueva: el cliente de esta
   * conversación, solo si este mensaje, o lo que contesta, es para él
   * (esParaElCliente) y no salió otro después (que el mensaje nombre a
   * otra persona, o que después se buscara, se eligiera o se usara otro
   * cliente). Si habla de un tercero sin nombrarlo («para su hermana»,
   * «for her sister»), de nadie, aunque nombre al cliente. Si habla de
   * alguien sin nombre («me está llamando una señora»), de nadie y
   * sinNombre. Para el encargado de una sede, nunca uno de fuera de ella
   * que el mensaje no nombra. ultimo: el elegido que no se usa (para
   * decirlo).
   */
  private clienteParaHuecos(t: TurnoHerramientasNegocio): {
    cliente: ClienteRecordado | null;
    ultimo: ClienteRecordado | null;
    sinNombre?: true;
  } {
    const foco = clienteEnFoco(t.ctx);
    if (!foco) return { cliente: null, ultimo: null };
    if (hablaDeUnTercero(t.mensaje)) return { cliente: null, ultimo: foco };
    const { clientes, otraPersona } = personasDelMensaje(t.ctx, t.mensaje);
    /* Pide cosas para varios («resérvale a Ana… y busca huecos para
       David»): no se sabe de cuál de ellos son estos huecos (S4). */
    if (clientes.includes(foco.id)) {
      return this.pideParaVarios(t)
        ? { cliente: null, ultimo: foco }
        : { cliente: foco, ultimo: null };
    }
    /* «Me está llamando una señora», «tengo a una clienta al teléfono»:
       alguien que el chat no conoce, no el de la conversación (L32). */
    if (!clientes.length && hablaDeAlguienSinNombre(t.mensaje)) {
      return { cliente: null, ultimo: foco, sinNombre: true };
    }
    if (clientes.length || otraPersona) return { cliente: null, ultimo: null };
    if (t.sesion.alcance.sedeFija != null && foco.deFuera) {
      return { cliente: null, ultimo: foco };
    }
    return !hayOtroClienteDespues(t.ctx, foco) && this.esParaElCliente(t, foco)
      ? { cliente: foco, ultimo: null }
      : { cliente: null, ultimo: foco };
  }

  /**
   * ¿Lo que pide este mensaje es para ese cliente? Sí si lo nombra o lo
   * señala («búscale», «resérvale», «para ella»), si se buscó, se eligió o
   * se usó en este mismo turno, si sigue con lo suyo (su reserva o su
   * cambio pendientes, o los huecos que se le buscaron en este turno o en
   * el anterior, no los de hace rato: R6A-4), o si el
   * mensaje anterior le pedía una reserva o huecos, o solo lo nombraba
   * (su botón, «para Ana»): «mañana a las 10» contesta a eso. Un cliente
   * de hace rato no se da por hecho: «¿quién está libre el martes a las
   * 10?» tras «¿cuándo viene Ana?» no es para Ana (L32, L10). Sin
   * mensaje (un botón), como siempre: sí.
   */
  private esParaElCliente(
    t: TurnoHerramientasNegocio,
    c: ClienteRecordado,
  ): boolean {
    if (typeof t.mensaje !== 'string') return true;
    if (personasDelMensaje(t.ctx, t.mensaje).clientes.includes(c.id)) {
      return true;
    }
    if (c.turno === t.turno) return true;
    /* el «sí» a buscarle hueco en la otra sede para su cita (R8B-4) */
    if (this.esElSiParaLaOtraSede(t, c)) return true;
    const esElFoco = t.ctx.clienteFoco === c.id;
    if (esElFoco && seRefiereAUnCliente(t.mensaje)) return true;
    const pendiente = propuestaVigente(t.ctx);
    if (
      (pendiente?.tipo === 'RESERVA' || pendiente?.tipo === 'CAMBIO') &&
      pendiente.clienteId === c.id
    ) {
      return true;
    }
    /* sus huecos, si se le buscaron en este turno o en el anterior: los
       de una búsqueda de hace rato no dicen nada de ahora (R6A-4) */
    if (
      t.ctx.huecos.some(
        (h) =>
          h.citaId == null &&
          h.clienteId === c.id &&
          h.turno != null &&
          h.turno >= t.turno - 1,
      )
    ) {
      return true;
    }
    const anterior = t.mensajeAnterior;
    if (!anterior) return false;
    const pidio = loQuePideParaElCliente(t.ctx, anterior, c.id, false);
    if (pidio && (pidio.reserva || pidio.soloHuecos)) return true;
    if (soloNombraAlCliente(t.ctx, anterior, c.id)) return true;
    /* «Resérvale un corte» y luego «mañana a las 10»: al de entonces */
    const antes = personasDelMensaje(t.ctx, anterior);
    return (
      esElFoco &&
      seRefiereAUnCliente(anterior) &&
      !antes.otraPersona &&
      antes.clientes.every((id) => id === c.id)
    );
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

  /* ── ¿Es la persona del mensaje? ¿Es el día del mensaje? ──── */

  /**
   * Los nombres de los profesionales del negocio, una vez por turno: «la
   * de Lucía» puede ser de una profesional. Si no se pueden leer, ninguno.
   */
  private async nombresDeProfesionales(
    t: TurnoHerramientasNegocio,
  ): Promise<string[]> {
    if (t.profesionalesDelNegocio) return t.profesionalesDelNegocio;
    let nombres: string[] = [];
    try {
      const filas: unknown = await this.prisma.profesional.findMany({
        where: { sede: { empresaId: t.sesion.alcance.empresaId } },
        select: { nombre: true },
        take: MAX_NOMBRES_PROFESIONALES,
      });
      nombres = Array.isArray(filas)
        ? filas
            .map((f: unknown) =>
              f && typeof f === 'object'
                ? (f as { nombre?: unknown }).nombre
                : null,
            )
            .filter(
              (n): n is string => typeof n === 'string' && n.trim() !== '',
            )
        : [];
    } catch {
      nombres = [];
    }
    t.profesionalesDelNegocio = nombres;
    return nombres;
  }

  /**
   * ¿El cliente de esta herramienta no es la persona de la que habla el
   * mensaje (clienteQueNoCuadra)? Sin mensaje (un botón), nunca. Las sedes
   * no son personas, ni los profesionales del negocio (que solo se leen si
   * algo no cuadra).
   */
  private async personaQueNoCuadra(
    t: TurnoHerramientasNegocio,
    cliente: { id: number; nombre: string },
  ): Promise<ClienteQueNoCuadra | null> {
    const mensaje = t.mensaje;
    if (typeof mensaje !== 'string' || !mensaje.trim()) return null;
    const noSonPersonas = t.sesion.alcance.sedes.map((s) => s.nombre);
    const mirar = (profesionales: string[]) =>
      clienteQueNoCuadra(t.ctx, mensaje, cliente, {
        profesionales,
        noSonPersonas,
        alias: t.nombresBuscados,
      });
    const primera = mirar(t.profesionalesDelNegocio ?? []);
    if (!primera || t.profesionalesDelNegocio) return primera;
    return mirar(await this.nombresDeProfesionales(t));
  }

  /**
   * El mensaje dice el día o la hora de la cita («la del lunes 28 a las
   * 16:00», «la de las 10», «la de mañana») y no son los de esta: el
   * error, con la cita que sí cuadra si el chat la conoce o cómo
   * encontrarla. Null si cuadra o si no dice nada de la cita. Al cancelar,
   * también cuenta el día sin marca («cancela la de Ana el lunes»).
   */
  private citaDeOtroDia(
    t: TurnoHerramientasNegocio,
    ref: string,
    cita: CitaParaCambiar,
    cancelar: boolean,
  ): string | null {
    if (typeof t.mensaje !== 'string') return null;
    const dicho = citaQueDice(t.mensaje, cancelar);
    if (!dicho) return null;
    const hoy = diaEnZona(new Date(), cita.zona);
    if (cuadraConElDia(dicho, cita.dia, cita.hora, hoy)) return null;
    const cuadran = t.ctx.citas
      .filter((c) => c.ref !== ref && c.modificable !== false)
      .filter((c) => {
        const cuando = diaYHoraDe(c, t);
        return !!cuando && cuadraConElDia(dicho, cuando.dia, cuando.hora, hoy);
      });
    const suyas = cuadran.filter((c) => c.clienteId === cita.cliente.id);
    const buenas = suyas.length ? suyas : cuadran;
    const empieza = `La cita ${ref} de ${nombreEntreComillas(cita.cliente.nombre)} es del ${diaConNombre(cita.dia)} a las ${cita.hora}, pero te habla de la de ${diaDicho(dicho)}: no es esa.`;
    if (buenas.length === 1) {
      return `${empieza} La que cuadra es ${buenas[0].ref} = ${nombreEntreComillas(buenas[0].resumen, 200)}: usa esa cita_ref.`;
    }
    if (buenas.length > 1) {
      return `${empieza} Las que cuadran: ${buenas
        .slice(0, 6)
        .map((c) => `${c.ref} = ${nombreEntreComillas(c.resumen, 200)}`)
        .join('; ')}. Si no sabes cuál, pregúntale.`;
    }
    const dias = diasQuePuedeSer(dicho, hoy);
    const fecha = dias.length === 1 ? ` y fecha ${dias[0]}` : ' y esa fecha';
    return `${empieza} Mira la agenda de ese día (agenda con su cliente_ref${fecha}) y usa el cita_ref de la cita que salga; si no sale ninguna, díselo.`;
  }

  /**
   * El día que dice el mensaje para buscar huecos (al mover, el nuevo; en
   * una reserva, el pedido) frente a la fecha que llegó. Si no cuadran, o
   * el día de la semana y el número no son el mismo día, el error (con la
   * fecha buena). Sin fecha y con un día claro, esa fecha (se dice). Al
   * mover a un día de la semana (sin número), el primero desde mañana si
   * cae el día de la cita o después (E3); si cae antes y no pide
   * adelantarla, se pregunta cuál (M5): con la cita el miércoles 30, «al
   * lunes» puede ser el 28 o el 4, «adelántala al lunes» es el 28 y
   * «retrásala al lunes», el 4 (R6A-7). La
   * hora: «a la misma hora» es la de la cita (o la del
   * cambio pendiente de esa cita) y, si no llegó hora_preferida, la hora
   * clara que dice el mensaje. Con el trozo de un cliente que solo pide
   * huecos («… y busca huecos para David el martes 12»), su día (o, si no
   * dice ninguno, «ese día», el del mensaje) y solo su hora: la de la
   * reserva de otro no es la suya (vivo 24/12, H5).
   */
  private diaParaBuscar(
    t: TurnoHerramientasNegocio,
    p: {
      fechaDada: string | null;
      horaDada: string | null;
      zona: string;
      cita: CitaParaCambiar | null;
      trozo?: Pick<PedidoDelMensaje, 'dia' | 'hora'> | null;
    },
  ):
    | { error: string; resumen: string }
    | {
        fecha: string | null;
        hora: string | null;
        /** el día que pide el mensaje (YYYY-MM-DD), si se sabe uno */
        delMensaje: string | null;
        /** cómo se puso la fecha o la hora, para la nota */
        aviso: string;
        fechaDelMensaje: boolean;
      } {
    const sinCambios = {
      fecha: p.fechaDada,
      hora: p.horaDada,
      delMensaje: null,
      aviso: '',
      fechaDelMensaje: false,
    };
    if (typeof t.mensaje !== 'string' || !t.mensaje.trim()) return sinCambios;
    const hoy = diaEnZona(new Date(), p.zona);
    const delMensajeEntero = diaNuevoQueDice(t.mensaje);
    const d = p.trozo
      ? (p.trozo.dia ?? delMensajeEntero.dia)
      : delMensajeEntero.dia;
    const horaDicha = p.trozo ? p.trozo.hora : delMensajeEntero.hora;
    let fecha = p.fechaDada;
    let hora = p.horaDada;
    let delMensaje: string | null = null;
    let fechaDelMensaje = false;
    const avisos: string[] = [];

    if (d) {
      /* «el jueves 30» cuando el 30 es miércoles: no se adivina. */
      if (d.numero != null && d.diaSemana != null) {
        const conNumero = diasQuePuedeSer(
          { diaSemana: null, numero: d.numero, relativo: null },
          hoy,
        )[0];
        if (conNumero && diaSemanaDeDia(conNumero) !== d.diaSemana) {
          const cerca = [-3, -2, -1, 1, 2, 3]
            .map((n) => sumarDias(conNumero, n))
            .find((x) => diaSemanaDeDia(x) === d.diaSemana && x >= hoy);
          return {
            error: `El mensaje dice «${diaDicho({ ...d, hora: null })}», pero el ${d.numero} es ${NOMBRES_DE_DIAS[diaSemanaDeDia(conNumero)]} (${conNumero}): no cuadran. Pregúntale de tú qué día es, por ejemplo: «¿El ${NOMBRES_DE_DIAS[diaSemanaDeDia(conNumero)]} ${d.numero}${cerca ? ` o el ${NOMBRES_DE_DIAS[d.diaSemana]} ${Number(cerca.slice(8, 10))}` : ''}?», y busca con esa fecha.`,
            resumen: `huecos: el día de la semana y el número del mensaje no cuadran (${diaDicho({ ...d, hora: null })})`,
          };
        }
      }
      const mover = !!p.cita;
      const posibles =
        d.relativo != null
          ? [sumarDias(hoy, d.relativo)]
          : diasQuePuedeSer(d, hoy, mover && d.numero == null);
      /* Al mover a «el lunes» (sin número ni «que viene»), sin pedir
         adelantarla. */
      const soloElDiaDeLaSemana =
        mover &&
        d.relativo == null &&
        d.numero == null &&
        d.diaSemana != null &&
        !d.siguiente &&
        !d.semanaQueViene;
      /* «Adelántala» puede ir antes que la cita. «Retrásala», «aplázala»
         o «push it back» van después: «al lunes» es el primero después de
         ella, sin preguntar (R6A-7). Si dice las dos cosas, no se sabe: se
         pregunta (M5). */
      const adelantar = pideAdelantar(t.mensaje);
      const retrasar = pideRetrasar(t.mensaje);
      const antesDeLaCita = (x: string): boolean =>
        soloElDiaDeLaSemana &&
        !!p.cita &&
        x < p.cita.dia &&
        (!adelantar || retrasar);
      /* ese mismo día de la semana, el primero después de la cita */
      const despuesDeLaCita = (x: string): string => {
        let y = x;
        while (p.cita && y <= p.cita.dia) y = sumarDias(y, 7);
        return y;
      };
      const elPrimero: string | undefined = posibles[0];
      const primero =
        elPrimero && retrasar && !adelantar && antesDeLaCita(elPrimero)
          ? despuesDeLaCita(elPrimero)
          : elPrimero;
      /* Si el primero desde mañana cae antes que la cita, puede ser ese o
         el primero después de ella: con la cita el martes 29, «al lunes»
         es el 28 o el 4 de enero. No se adivina: se pregunta con los dos,
         sin buscar ni preparar nada, llegue la fecha que llegue (M5). Si
         cae el día de la cita o después, ese (E3). */
      if (primero && p.cita && antesDeLaCita(primero)) {
        const despues = despuesDeLaCita(primero);
        const dicho = diaDicho({ ...d, hora: null });
        return {
          error: `El mensaje dice «${dicho}» y la cita es del ${diaConNombre(p.cita.dia)}: puede ser el ${diaConNombre(primero)}, antes de la cita, o el ${diaConNombre(despues)}, después. No lo adivines y no busques ni prepares nada: pregúntale de tú «¿El ${diaParaPreguntar(primero, hoy)} o el ${diaParaPreguntar(despues, hoy)}?» y busca con la fecha que te diga.`,
          resumen: `huecos: «${dicho}» puede ser el ${primero} o el ${despues} (la cita es del ${p.cita.dia}): se pregunta`,
        };
      }
      const opciones = primero ? [primero] : [];
      const resuelta = fecha ? resolverFecha(fecha, hoy) : null;
      if (fecha && resuelta) {
        const esEseDia = cuadraConElDia(
          { ...d, hora: null },
          resuelta,
          null,
          hoy,
        );
        if (!esEseDia || antesDeLaCita(resuelta)) {
          const buena = opciones.length
            ? `es el ${diaConNombre(opciones[0])}`
            : 'es otro día';
          const porLaCita =
            p.cita && antesDeLaCita(resuelta)
              ? ` (la cita es el ${diaConNombre(p.cita.dia)} y ${retrasar ? 'pide retrasarla' : 'no pide adelantarla'})`
              : '';
          return {
            error: `Buscaste el ${diaConNombre(resuelta)}, pero el mensaje dice «${diaDicho({ ...d, hora: null })}»${porLaCita}: ${buena}. No enseñes huecos de otro día: vuelve a buscar${opciones.length ? ` con fecha ${opciones[0]}` : ' con la fecha de ese día'}.`,
            /* el lunes 28 sí es lunes: si sobra es por ser antes de la cita */
            resumen:
              esEseDia && p.cita
                ? `huecos: la fecha ${resuelta} es antes de la cita (${p.cita.dia}) y el mensaje ${retrasar ? 'pide retrasarla' : 'no pide adelantarla'}`
                : `huecos: la fecha ${resuelta} no es el día del mensaje (${diaDicho({ ...d, hora: null })})`,
          };
        }
        delMensaje = resuelta;
      } else if (!fecha) {
        if (opciones.length === 1) {
          fecha = opciones[0];
          delMensaje = opciones[0];
          fechaDelMensaje = true;
          avisos.push(
            `No me pasaste fecha: busqué el ${diaConNombre(opciones[0])}, el día que dice el mensaje («${diaDicho({ ...d, hora: null })}»).`,
          );
        }
      }
    }

    /* «a la misma hora»: la de la cita o, si hay un cambio pendiente de
       esa cita, la nueva de ese cambio (y su día, si no dice otro). */
    if (!hora && p.cita && pideLaMismaHora(t.mensaje)) {
      const pendiente = propuestaVigente(t.ctx);
      const cambio =
        pendiente?.tipo === 'CAMBIO' && pendiente.citaId === p.cita.id
          ? pendiente.cambio
          : null;
      hora = cambio?.nuevo.hora ?? p.cita.hora;
      if (cambio && !fecha) {
        fecha = cambio.nuevo.dia;
        delMensaje = cambio.nuevo.dia;
        fechaDelMensaje = true;
      }
      avisos.push(
        cambio
          ? `«A la misma hora»: busqué a las ${hora} del ${diaConNombre(cambio.nuevo.dia)}, la del cambio pendiente ${pendiente?.ref}.`
          : `«A la misma hora»: busqué cerca de las ${hora}, la hora de la cita.`,
      );
    }
    /* Una hora clara del mensaje (de las 9 en adelante o con «de la
       tarde»): «a las 5» a secas puede ser de la mañana o de la tarde. */
    if (!hora && horaDicha && minutosDeHHmm(horaDicha) >= 9 * 60) {
      hora = horaDicha;
      avisos.push(
        `No me pasaste hora_preferida: busqué cerca de las ${horaDicha}, la hora que dice el mensaje.`,
      );
    }
    return {
      fecha,
      hora,
      delMensaje,
      aviso: avisos.length ? ` ${avisos.join(' ')}` : '',
      fechaDelMensaje,
    };
  }

  /**
   * Los clientes de su cartera cuyo nombre se parece al texto (una errata:
   * «marta reyez», «hugo serano»). En la base de datos, los que comparten
   * trozos de tres letras con él tal como suena (ver claveFonetica); aquí,
   * los que tienen una palabra parecida por cada palabra del texto (cada
   * una con la suya), el más parecido primero. Como mucho MAX_PARECIDOS.
   * Si no se puede o no hay, ninguno.
   */
  private async clientesParecidos(
    a: AlcanceNegocio,
    texto: string,
    excluir: number[] = [],
  ): Promise<Array<{ id: number; nombre: string }>> {
    const escritas = palabrasDe(texto).filter((p) => p.length >= 3);
    if (!escritas.length) return [];
    const trozos = [
      ...new Set(
        escritas.flatMap((w) => {
          const k = claveFonetica(w);
          if (k.length <= 3) return [k];
          return Array.from({ length: k.length - 2 }, (_, i) =>
            k.slice(i, i + 3),
          );
        }),
      ),
    ]
      .filter((k) => k.length >= 2)
      .slice(0, 40);
    if (!trozos.length) return [];
    try {
      const clave = Prisma.sql`regexp_replace(translate(replace(translate(lower(coalesce(ud.name, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'), 'll', 'i'), 'yzvh', 'isb'), 'c([ei])', 's\\1', 'g')`;
      const puntos = Prisma.join(
        trozos.map(
          (k) =>
            Prisma.sql`(CASE WHEN ${clave} LIKE ${`%${k}%`} THEN 1 ELSE 0 END)`,
        ),
        ' + ',
      );
      const deSuCartera =
        a.sedeFija != null
          ? Prisma.sql`(EXISTS (SELECT 1 FROM "Appointment" ap WHERE ap."userId" = u.id AND ap."sedeId" = ${a.sedeFija}) OR EXISTS (SELECT 1 FROM clientes_empresa ce WHERE ce.user_id = u.id AND ce.sede_id = ${a.sedeFija}))`
          : Prisma.sql`(EXISTS (SELECT 1 FROM "Appointment" ap JOIN sedes s ON s.id = ap."sedeId" WHERE ap."userId" = u.id AND s."empresaId" = ${a.empresaId}) OR EXISTS (SELECT 1 FROM clientes_empresa ce WHERE ce.user_id = u.id AND ce.empresa_id = ${a.empresaId}))`;
      const filas: unknown = await this.prisma.$queryRaw(
        Prisma.sql`SELECT u.id AS id, ud.name AS nombre FROM users u JOIN user_data ud ON ud.user_id = u.id WHERE u.role::text = 'CLIENT' AND ${deSuCartera} AND (${puntos}) > 0 ORDER BY (${puntos}) DESC, u.id ASC LIMIT ${MAX_CANDIDATOS_PARECIDOS}`,
      );
      if (!Array.isArray(filas)) return [];
      return filas
        .map((f: unknown) => {
          const fila = (f ?? {}) as { id?: unknown; nombre?: unknown };
          return {
            id: Number(fila.id),
            nombre: typeof fila.nombre === 'string' ? fila.nombre.trim() : '',
          };
        })
        .filter(
          (f) =>
            Number.isInteger(f.id) &&
            !!f.nombre &&
            !excluir.includes(f.id) &&
            cadaPalabraTieneLaSuya(escritas, f.nombre),
        )
        .slice(0, MAX_PARECIDOS);
    } catch {
      return [];
    }
  }

  /**
   * Las citas de lo habitual de esos clientes: las de los últimos
   * MESES_LO_HABITUAL meses en su alcance, sin las anuladas ni en las que
   * no vino (ESTADOS_ANULADOS) ni las que alargan otra (extensionDeId), la
   * más nueva primero. Null si no se pueden leer.
   */
  private async citasDeLoHabitual(
    t: TurnoHerramientasNegocio,
    clientes: number[],
  ): Promise<FilaDeLoHabitual[] | null> {
    const a = t.sesion.alcance;
    let filas: unknown;
    try {
      const desde = new Date(Date.now() - MESES_LO_HABITUAL * 30 * 86_400_000);
      filas = await this.prisma.appointment.findMany({
        where: {
          userId: { in: clientes },
          ...citasDelAlcance(a),
          estado: { notIn: ESTADOS_ANULADOS },
          horaInicio: { gte: desde },
          /* alargar una cita crea otra fila enlazada: no es otra visita (R8A-11) */
          extensionDeId: null,
        },
        orderBy: [{ horaInicio: 'desc' }, { id: 'desc' }],
        take: MAX_CITAS_LO_HABITUAL,
        select: {
          userId: true,
          sedeId: true,
          serviceId: true,
          horaInicio: true,
          profesionalId: true,
          profesional: { select: { nombre: true } },
          service: {
            select: {
              translations: { select: { language: true, name: true } },
            },
          },
        },
      });
    } catch {
      return null;
    }
    if (!Array.isArray(filas)) return null;
    return filas.filter(
      (f: unknown): f is FilaDeLoHabitual =>
        !!f &&
        typeof f === 'object' &&
        typeof (f as FilaDeLoHabitual).userId === 'number' &&
        typeof (f as FilaDeLoHabitual).serviceId === 'number',
    );
  }

  /**
   * Lo que más se ha hecho cada cliente en los últimos MESES_LO_HABITUAL
   * meses en su alcance (sin las anuladas): servicio, profesional y sede,
   * con sus ids y cuántas veces. «Lo de siempre» sale de aquí. Si no se
   * puede leer, nada.
   */
  private async loHabitual(
    t: TurnoHerramientasNegocio,
    clientes: number[],
  ): Promise<Map<number, Record<string, unknown>>> {
    const a = t.sesion.alcance;
    const habitual = new Map<number, Record<string, unknown>>();
    if (!clientes.length) return habitual;
    const lista = await this.citasDeLoHabitual(t, clientes);
    if (!lista) return habitual;
    const top = (
      cuentas: Map<number, { nombre: string; veces: number }>,
      campo: string,
    ) =>
      [...cuentas]
        .sort((x, y) => y[1].veces - x[1].veces || x[0] - y[0])
        .slice(0, MAX_LO_HABITUAL)
        .map(([id, v]) => ({ [campo]: id, nombre: v.nombre, veces: v.veces }));
    for (const id of clientes) {
      const suyas = lista.filter((f) => f.userId === id);
      if (!suyas.length) continue;
      const servicios = new Map<number, { nombre: string; veces: number }>();
      const profesionales = new Map<
        number,
        { nombre: string; veces: number }
      >();
      const sedes = new Map<number, { nombre: string; veces: number }>();
      const contar = (
        m: Map<number, { nombre: string; veces: number }>,
        clave: number,
        nombre: string,
      ) => {
        const ya = m.get(clave);
        m.set(clave, {
          nombre: ya?.nombre ?? nombre,
          veces: (ya?.veces ?? 0) + 1,
        });
      };
      for (const f of suyas) {
        contar(
          servicios,
          f.serviceId,
          traducir(f.service?.translations ?? [], t.idioma).nombre,
        );
        if (typeof f.profesionalId === 'number') {
          contar(profesionales, f.profesionalId, f.profesional?.nombre ?? '');
        }
        contar(sedes, f.sedeId, sedeDelAlcance(a, f.sedeId)?.nombre ?? '');
      }
      /* Lo de siempre, junto (R8A-9): el servicio que más se hace, en la
         sede donde más se lo hace y con quien más se lo hace allí, como la
         regla de la reserva (loDeSiempreDe y sedeDeSiempre); no el primero
         de cada lista, que puede no ir junto. */
      const l = loDeSiempreDe(suyas);
      const sedeSuya =
        l.servicioId != null ? sedeDeSiempre(l, l.servicioId) : null;
      const quien =
        l.servicioId != null && sedeSuya != null
          ? elQueMasSale(
              suyas
                .filter(
                  (f) =>
                    f.serviceId === l.servicioId &&
                    f.sedeId === sedeSuya &&
                    typeof f.profesionalId === 'number',
                )
                .map((f) => f.profesionalId),
            )
          : null;
      const loDeSiempre =
        l.servicioId != null
          ? {
              servicio_id: l.servicioId,
              servicio: servicios.get(l.servicioId)?.nombre ?? '',
              ...(sedeSuya != null
                ? {
                    sede_id: sedeSuya,
                    sede: sedes.get(sedeSuya)?.nombre ?? '',
                  }
                : {}),
              ...(quien != null
                ? {
                    profesional_id: quien,
                    profesional: profesionales.get(quien)?.nombre ?? '',
                  }
                : {}),
            }
          : null;
      habitual.set(id, {
        citas_miradas: suyas.length,
        servicios: top(servicios, 'servicio_id'),
        profesionales: top(profesionales, 'profesional_id'),
        sedes: top(sedes, 'sede_id'),
        ...(loDeSiempre ? { lo_de_siempre: loDeSiempre } : {}),
      });
    }
    return habitual;
  }

  /**
   * «¿Quién está libre a las 5?»: todos los profesionales libres a esa
   * hora, en todas sus sedes que hacen el servicio (no uno por hora ni solo
   * la sede del contexto), cada uno con su hueco, y una tarjeta por sede.
   * Null si no hay nadie libre a esa hora en ninguna (entonces se buscan
   * los más cercanos, como siempre).
   */
  private async libresALaHora(
    t: TurnoHerramientasNegocio,
    p: {
      servicioId: number;
      fecha: string | null;
      hora: string;
      paraCliente: ClienteRecordado | null;
      ultimo: ClienteRecordado | null;
      sinNadie: boolean;
      /* habla de alguien sin nombre: «me está llamando una señora» (L32) */
      sinNombre: boolean;
      aviso: string;
      delMensaje: string | null;
      avisoDia: string;
      /** la sede que pide el mensaje («¿quién está libre en la de la playa…?»): solo esa (R7A-8) */
      soloSede: SedeDelAlcance | null;
    },
  ): Promise<ResultadoNegocio | null> {
    const a = t.sesion.alcance;
    const minuto = minutosDeHHmm(p.hora);
    if (Number.isNaN(minuto)) return null;
    const donde = (
      await this.catalogo(
        a,
        p.soloSede ? [p.soloSede.id] : a.sedes.map((s) => s.id),
        t.idioma,
      )
    ).filter((g) => g.servicioId === p.servicioId);
    const guardados: HuecoNegocio[] = [];
    const tarjetas: TarjetaNegocio[] = [];
    let dia: string | null = null;
    let zona = zonaPrincipal(t.sesion);
    let servicioNombre = '';
    for (const g of donde) {
      const r = await this.agenda.buscarHuecos({
        sedeId: g.sedeId,
        servicioId: p.servicioId,
        profesionalId: null,
        fecha: p.fecha,
        soloEseDia: true,
        soloInicioMin: minuto,
        idioma: t.idioma,
        antelacionMin: 0,
        profesionalesPermitidos: [...g.profesionales.keys()],
        nombresHerramientas: HERRAMIENTAS_PARA_LA_AGENDA,
      });
      if (!r.ok) continue;
      const libres = r.huecos.filter(
        (h) => h.inicioMin === minuto && g.profesionales.has(h.profesionalId),
      );
      if (!libres.length) continue;
      dia ??= r.dia ?? r.diaPedido;
      zona = r.zona;
      servicioNombre ||= r.servicio.nombre;
      const deEsta = libres.map((h): HuecoNegocio => {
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
          citaId: null,
          clienteId: p.paraCliente?.id ?? null,
          turno: t.turno,
        };
      });
      guardados.push(...deEsta);
      const hoySede = diaEnZona(new Date(), r.zona);
      tarjetas.push({
        tipo: 'huecos',
        titulo: fechaLarga(deEsta[0].dia, t.idioma),
        fecha: fechaRelativa(deEsta[0].dia, hoySede, t.idioma),
        sede: r.sede.nombre,
        servicio: r.servicio.nombre,
        huecos: deEsta.map((h) => ({
          ref: h.ref,
          hora: h.hora,
          profesional: h.profesional,
          texto:
            t.idioma === 'en'
              ? `${h.hora} with ${h.profesional}`
              : `${h.hora} con ${h.profesional}`,
        })),
      });
    }
    if (!guardados.length || !dia) return null;
    guardarHuecosDeLaBusqueda(t.ctx, guardados, t.turno);
    for (const h of guardados) {
      recordarProfesional(t.ctx, {
        id: h.profesionalId,
        nombre: h.profesional,
        sedeId: h.sedeId,
      });
    }
    const hoy = diaEnZona(new Date(), zona);
    const diaTexto = fechaRelativa(dia, hoy, t.idioma);
    const sedesMiradas = donde.map((g) => g.sede);
    const variasSedes = new Set(guardados.map((h) => h.sedeId)).size > 1;
    const lista = guardados
      .map(
        (h) =>
          `${h.profesional}${variasSedes || sedesMiradas.length > 1 ? ` (${h.sede})` : ''} = ${h.ref}`,
      )
      .join('; ');
    const para = p.paraCliente
      ? `Son para ${nombreEntreComillas(p.paraCliente.nombre)} (${p.paraCliente.ref}), el cliente de esta conversación.`
      : p.sinNadie
        ? 'Son huecos sin cliente (los pide por si llama alguien): cuando elija uno, pregúntale para quién es.'
        : p.sinNombre
          ? textoParaAlguienSinNombre(p.ultimo)
          : p.ultimo
          ? `Aún no hay cliente elegido para estos huecos: pregunta para quién es. El último elegido fue ${nombreEntreComillas(p.ultimo.nombre)} (${p.ultimo.ref}): no lo des por hecho.`
          : 'Aún no hay cliente elegido: pregunta para quién es.';
    return {
      datos: {
        servicio: servicioNombre,
        dia,
        dia_texto: diaTexto,
        dia_pedido: dia,
        ...(p.delMensaje ? { dia_del_mensaje: p.delMensaje } : {}),
        libres_a_las: p.hora,
        buscado: {
          desde: dia,
          hasta: dia,
          profesional: 'cualquiera',
          hora_preferida: p.hora,
          solo_esa_hora: true,
          sedes: sedesMiradas,
        },
        huecos: guardados.map((h) => ({
          ref: h.ref,
          hora: h.hora,
          profesional: h.profesional,
          profesional_id: h.profesionalId,
          sede: h.sede,
        })),
        /* Todos los libres a esa hora (no los del resto del día). */
        todas_las_opciones_del_dia: false,
        profesionales_del_servicio: [
          ...new Set(donde.flatMap((g) => [...g.profesionales.values()])),
        ],
        para_cliente: p.paraCliente?.ref ?? null,
        ...(p.sinNadie || p.sinNombre ? { sin_cliente: true } : {}),
        nota: `${p.aviso}A las ${p.hora} ${diaTexto} (${dia}) están libres para ${servicioNombre}: ${lista}. ${
          p.soloSede
            ? `Se miró solo ${nombreEntreComillas(p.soloSede.nombre)}, la sede que pide el mensaje, a esa hora.`
            : `Se miraron todas tus sedes que lo hacen (${sedesMiradas.join(', ')}), solo a esa hora.`
        }${p.avisoDia} Nómbralos a todos (no digas que solo hay uno) y pregunta con quién lo quiere; luego preparar_reserva con su hueco. ${para}`,
      },
      tarjetas,
      resumen: `libres a las ${p.hora} ${dia} para el servicio ${p.servicioId}: ${guardados.map((h) => `${h.profesionalId}@${h.sedeId}`).join(', ')}`,
    };
  }

  private async buscarHuecos(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const ahora = Date.now();
    let reservaNueva = args.reserva_nueva === true;
    let citaRef = str(args.cita_ref, 8);
    /* Las dos a la vez: se queda con mover la cita (cita_ref), salvo que
       el mensaje pida una reserva nueva y no pida mover (FL-04). */
    let lasDos = '';
    if (reservaNueva && citaRef) {
      if (
        typeof t.mensaje === 'string' &&
        pideReservaNueva(t.mensaje) &&
        !pideMoverCita(t.mensaje)
      ) {
        lasDos = `Llegaron cita_ref y reserva_nueva a la vez: el mensaje pide una reserva nueva, así que busqué para una reserva nueva (no se mueve la cita ${citaRef}). `;
        citaRef = null;
      } else {
        lasDos = `Llegaron cita_ref y reserva_nueva a la vez: me quedé con cita_ref ${citaRef} (mover esa cita). Si era una reserva nueva, vuelve a buscar solo con reserva_nueva: true. `;
        reservaNueva = false;
      }
    }
    /* Un hueco no es una cita (cita_ref «h12»). */
    if (
      citaRef &&
      !t.ctx.citas.some((c) => c.ref === citaRef) &&
      t.ctx.huecos.some((h) => h.ref === citaRef)
    ) {
      return error(
        `${citaRef} es un hueco, no una cita: cita_ref es la referencia de una cita de la agenda. Para reservar ese hueco usa preparar_reserva; para otra hora de una reserva nueva, busca con reserva_nueva: true y su hora_preferida.`,
        `huecos: cita_ref ${citaRef} es un hueco`,
      );
    }
    /* Con una reserva pendiente, una búsqueda con cita_ref de un mensaje
       que no pide mover ninguna cita («Sí, pero a las 11»): es cambiar la
       reserva, no mover otra cita (FD-01). */
    const pendienteAlEmpezar = propuestaVigente(t.ctx, ahora);
    if (
      citaRef &&
      typeof t.mensaje === 'string' &&
      pendienteAlEmpezar?.tipo === 'RESERVA' &&
      !pideMoverCita(t.mensaje) &&
      !pideMoverEnContexto(t.ctx, t.mensaje, t.turno, ahora)
    ) {
      return error(
        `Hay una reserva pendiente (${pendienteAlEmpezar.ref}) para ${nombreEntreComillas(pendienteAlEmpezar.clienteNombre ?? 'el cliente')} y este mensaje no pide mover ninguna cita: no busques con cita_ref. Si quiere otra hora u otro día para esa reserva, busca con reserva_nueva: true, su fecha y su hora_preferida, y vuelve a prepararla con preparar_reserva. Si de verdad quiere mover una cita, pregúntaselo antes.`,
        `huecos: cita_ref ${citaRef} con la reserva ${pendienteAlEmpezar.ref} pendiente y sin pedir mover`,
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
      /* Con un cambio pendiente, una búsqueda del mismo cliente sin
         cita_ref ni reserva_nueva («¿y si fuera con Marco a la misma
         hora?»): sus huecos serían de una reserva nueva (FS-03). */
      const cambio =
        pendienteAlEmpezar?.tipo === 'CAMBIO' ? pendienteAlEmpezar : null;
      if (cambio && !pideOtra && !noMover) {
        const { cliente: para } = this.clienteParaHuecos(t);
        if (para && para.id === cambio.clienteId) {
          const suya = t.ctx.citas.find((c) => c.id === cambio.citaId);
          return error(
            `Hay un cambio pendiente (${cambio.ref}) de la cita ${suya ? `${suya.ref} ` : ''}de ${nombreEntreComillas(cambio.clienteNombre ?? para.nombre)} y esta búsqueda no lleva cita_ref: sus huecos serían de una reserva nueva. Si es para ese cambio (otro profesional, otra hora u otro día), vuelve a llamar a buscar_huecos con cita_ref ${suya?.ref ?? 'de esa cita (mira su agenda)'}; si de verdad es una reserva nueva, con reserva_nueva: true; si no lo sabes, pregúntaselo.`,
            `huecos: sin cita_ref con el cambio ${cambio.ref} pendiente del mismo cliente`,
          );
        }
      }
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
      /* Ni de otra persona que el chat aún no conoce, de un tercero («su
         hija») o de quien llama por otro (E1). */
      const noCuadra = aplicada
        ? null
        : await this.personaQueNoCuadra(t, {
            id: recordada.clienteId,
            nombre: recordada.clienteNombre,
          });
      if (noCuadra) {
        return error(
          textoNoCuadra(
            t,
            noCuadra,
            { id: recordada.clienteId, nombre: recordada.clienteNombre },
            { tipo: 'cita', ref: recordada.ref },
          ),
          `huecos: la cita ${recordada.id} no es de la persona del mensaje (${noCuadra.tipo})`,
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
      /* «La del lunes 28 a las 16:00» no es una cita del jueves (E2). */
      const otroDia = aplicada
        ? null
        : this.citaDeOtroDia(t, recordada.ref, leida.cita, false);
      if (otroDia) {
        return error(
          otroDia,
          `huecos: la cita ${recordada.id} no es la del día o la hora del mensaje`,
        );
      }
      /* Mover no cambia la sede: «pásala a la de la playa» con la cita en
         Demo Centro no se busca en silencio en su sede (R7A-5). Que lo
         diga y ofrezca reservar allí y cancelarla: dos pasos, cada uno
         con su tarjeta y su «sí», y la pregunta solo por el primero (en
         la 3753 preguntó una vez por los dos, sin tarjeta). Primero la
         reserva nueva: cancelar antes, sin saber si allí hay hueco, podía
         dejarla sin cita (R8B-4). «Pásala a la playa» también pide Demo
         Playa (R8B-6). */
      const otraSede = sedeAdondeMoverLaCita(
        t.mensaje ?? '',
        a.sedes,
        this.clientesConocidos(t),
      );
      if (otraSede && otraSede.id !== leida.cita.sedeId) {
        const suya =
          sedeDelAlcance(a, leida.cita.sedeId)?.nombre ?? leida.cita.datos.sede;
        const otra = nombreEntreComillas(otraSede.nombre);
        /* dentro de la frase de ejemplo, sin sus comillas */
        const otraEnLaFrase = otra.slice(1, -1);
        /* su «sí» del turno siguiente es el primer paso (R9C-7) */
        t.ctx.dosPasos = {
          citaId: leida.cita.id,
          sedeId: otraSede.id,
          turno: t.turno,
        };
        return error(
          `Una cita no se puede pasar a otra sede: la de ${nombreEntreComillas(leida.cita.cliente.nombre)} es en ${nombreEntreComillas(suya)} y el mensaje pide ${otra}. Díselo así y, si quiere ir a ${otra}, dile que son dos pasos, cada uno con su tarjeta y su «sí»: primero se le reserva allí una nueva y, cuando esté confirmada, se cancela esta (así no se queda sin cita si allí no hay hueco). Nunca una sola pregunta de sí o no para las dos cosas: pregunta solo por el primer paso, de tú, por ejemplo: «Una cita no se puede pasar de una sede a otra. Si quieres que vaya a ${otraEnLaFrase}, son dos pasos, cada uno con su tarjeta y tu “sí”: primero le busco hueco allí y te preparo la reserva nueva y, cuando la confirmes, te preparo la cancelación de esta cita. ¿Le busco hueco en ${otraEnLaFrase}?». No canceles esta cita ni prepares ningún cambio: si te dice que sí, busca en ${otra} con reserva_nueva: true.`,
          `huecos: la cita ${leida.cita.id} es de la sede ${leida.cita.sedeId} y el mensaje pide la ${otraSede.id}`,
        );
      }
      /* El «sí» a los dos pasos de llevar esta cita a otra sede: este
         turno es el primer paso, la reserva nueva allí. No se buscan
         huecos para moverla dentro de la suya: al elegir uno, esa reserva
         se descartaría (vivo 25/12, 3946-3947; revisión H3). */
      const adonde = this.sedeAdondeLaLleva(t);
      if (adonde && adonde.id !== leida.cita.sedeId) {
        const suya =
          sedeDelAlcance(a, leida.cita.sedeId)?.nombre ?? leida.cita.datos.sede;
        const alli = nombreEntreComillas(adonde.nombre);
        return error(
          `Te dijo que sí a llevar esta cita a ${alli}: este turno es el primer paso, la reserva nueva allí. No busques huecos para moverla en ${nombreEntreComillas(suya)} (al elegir uno, la reserva nueva se descartaría): busca en ${alli} con sede_id ${adonde.id} y reserva_nueva: true y prepara allí la reserva. La cancelación de esta cita va después, con su tarjeta y su «sí».`,
          `huecos: la cita ${leida.cita.id} se lleva a la sede ${adonde.id} (primer paso), no se busca para moverla`,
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
        apuntarDescartada(t.ctx, pendiente, 'mover', t.turno);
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
    /* El dueño pide la reserva en una sede que nombra («en la de la
       playa»): no se busca en otra (prueba en vivo del 24/12, 3658). Al
       mover, la sede es la de la cita. Con varios pedidos, la del trozo
       de esta búsqueda (R7A-4). */
    const deEstaBusqueda = {
      hora: str(args.hora_preferida, 5),
      hoy: diaEnZona(new Date(), sede.zona),
    };
    const laQuePide = cita ? null : this.sedeQuePide(t, deEstaBusqueda);
    if (laQuePide && laQuePide.id !== sede.id) {
      return error(
        `El mensaje pide ${nombreEntreComillas(laQuePide.nombre)} (sede_id ${laQuePide.id}), no ${nombreEntreComillas(sede.nombre)}: busca con sede_id ${laQuePide.id} y un servicio_id de esa sede (si no lo tienes, buscar_servicio con sede_id ${laQuePide.id}).`,
        `huecos: el mensaje pide la sede ${laQuePide.id}, no la ${sede.id}`,
      );
    }
    /* Ni en la que excluye («…, pero no en la de la playa»): R7A-2. */
    const excluida = cita
      ? null
      : this.sedeExcluida(t, sede.id, deEstaBusqueda);
    if (excluida) {
      const otras = a.sedes.filter((s) => s.id !== excluida.id);
      return error(
        `El mensaje pide que no sea en ${nombreEntreComillas(excluida.nombre)}: no busques ahí. Busca en ${listaDeIds(
          otras.map((s) => ({ id: s.id, nombre: s.nombre })),
          'sede_id',
        )}${otras.length > 1 ? ' (si no sabes en cuál, pregúntaselo)' : ''}.`,
        `huecos: el mensaje excluye la sede ${excluida.id}`,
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
    let profesionalId = pedido;

    /* Con pedidos para varios clientes, de quién es esta búsqueda: la de
       la reserva de uno («resérvale a Ana… a las 16:00») o la del que solo
       pide huecos («… y busca huecos para David»), que son suyos (vivo
       24/12, H1 y H5). */
    const fechaArg = str(args.fecha, 40);
    let horaArg = str(args.hora_preferida, 5);
    const hoySede = diaEnZona(new Date(), sede.zona);
    const deQuienEs = cita
      ? { para: null, reservaDe: null }
      : this.deQuienEsLaBusqueda(t, {
          sedeId: sede.id,
          servicioId,
          servicio: nombreServicio,
          fecha: fechaArg ? resolverFecha(fechaArg, hoySede) : null,
          hora: horaArg,
          hoy: hoySede,
        });
    const huecosDe = deQuienEs.para;
    /* Para él no pide hora: la de otro trozo (las 16:00 de la reserva de
       Ana) no es la suya y no se busca cerca de ella (H5). */
    let avisoHoraDeOtro = '';
    if (huecosDe && !huecosDe.pedido.hora && horaArg) {
      const minArg = minutosDeHHmm(horaArg);
      const otroTrozo = pedidosDelMensaje(t.ctx, t.mensaje).find(
        (x) =>
          !!x.hora &&
          minutosDeHHmm(x.hora) === minArg &&
          !x.clientes.includes(huecosDe.cliente.id),
      );
      if (otroTrozo) {
        const deQuienEsLaHora = otroTrozo.clientes
          .map((id) => nombreDeCliente(t.ctx, id))
          .filter((n): n is string => !!n)
          .map((n) => nombreEntreComillas(n))
          .join(' y ');
        avisoHoraDeOtro = `Para ${nombreEntreComillas(huecosDe.cliente.nombre)} no pidió hora: las ${horaArg} son ${deQuienEsLaHora ? `de lo de ${deQuienEsLaHora}` : 'de otro pedido del mensaje'}, así que busqué sin hora_preferida. `;
        horaArg = null;
      }
    }

    /* El día y la hora que dice el mensaje (E3): una fecha que no es la
       suya no se busca; sin fecha ni hora, las del mensaje si son claras. */
    const delMensaje = this.diaParaBuscar(t, {
      fechaDada: fechaArg,
      horaDada: horaArg,
      zona: sede.zona,
      cita,
      trozo: huecosDe?.pedido ?? null,
    });
    if ('error' in delMensaje) {
      return error(delMensaje.error, delMensaje.resumen);
    }
    /* Al mover sin fecha, desde el día de la cita (no desde hoy): «muévela
       a las 13:30» es ese mismo día. */
    const fechaDada = delMensaje.fecha;
    const fecha = fechaDada ?? cita?.dia ?? null;
    const horaPreferida = delMensaje.hora;
    const franja = str(args.franja, 10);
    const soloEseDia = args.solo_ese_dia === true;

    /* El servicio buscado, ya conocido: su nombre en el mensaje («hueco
       para manicura») no es una persona. */
    if (servicio) {
      recordarServicio(t.ctx, {
        id: servicio.servicioId,
        nombre: servicio.nombre,
        sedeId: sede.id,
      });
    }
    /* Reserva nueva: para quién son los huecos (el cliente de esta
       conversación mientras no salga otro, nunca otro que el que nombra
       el mensaje, ni si el mensaje habla de otra persona, de un tercero o
       de quien llama por otro; ni si son «por si llama alguien»). */
    const huecosPara: {
      cliente: ClienteRecordado | null;
      ultimo: ClienteRecordado | null;
      sinNombre?: true;
    } = cita
      ? { cliente: null, ultimo: null }
      : huecosDe
        ? { cliente: huecosDe.cliente, ultimo: null }
        : this.clienteParaHuecos(t);
    let paraCliente: ClienteRecordado | null = huecosPara.cliente;
    let ultimo: ClienteRecordado | null = huecosPara.ultimo;
    let avisoPara = '';
    if (paraCliente) {
      const nc = await this.personaQueNoCuadra(t, paraCliente);
      if (nc) {
        avisoPara = `${textoNoCuadra(t, nc, paraCliente, { tipo: 'reserva', ref: paraCliente.ref })} Estos huecos no son para ${nombreEntreComillas(paraCliente.nombre)}. `;
        ultimo = paraCliente;
        paraCliente = null;
      }
    }
    const sinNadie = !cita && paraNadieEnConcreto(t.mensaje);
    /* «Me está llamando una señora»: para alguien que el chat no conoce,
       sin nombre (L32). */
    const sinNombre =
      !cita &&
      !sinNadie &&
      !paraCliente &&
      (huecosPara.sinNombre === true ||
        (hablaDeAlguienSinNombre(t.mensaje) &&
          !clientesMencionados(t.ctx, t.mensaje).length));
    if (sinNadie && paraCliente) {
      ultimo = paraCliente;
      paraCliente = null;
    }

    /* Revisión de la duodécima ronda (R9A-8): una reserva para alguien
       que el chat aún no conoce («Resérvale a Marina Nunez el martes 12
       a las 10»), buscada antes que el cliente y con un servicio que el
       mensaje no dice: lo ha elegido el modelo. Que busque antes al
       cliente: con él sale lo de siempre, o la pregunta por el servicio y
       la sede si es nuevo (NU2). Una vez por turno (alguienSinBuscar). */
    const sinBuscar =
      !cita && !paraCliente && !sinNadie && !sinNombre
        ? await this.alguienSinBuscar(t)
        : null;
    if (sinBuscar) {
      t.avisoBuscarAntesAlCliente = true;
      return error(
        `El mensaje pide una reserva para alguien que aún no has buscado (${nombreEntreComillas(sinBuscar)}) y no dice el servicio: busca primero al cliente con buscar_cliente (si no está, ofrece darlo de alta). No busques huecos de un servicio que no ha pedido.`,
        'huecos: reserva para alguien que aún no se ha buscado, sin servicio en el mensaje: que busque antes al cliente',
      );
    }

    /* Duodécima ronda (B4; vivo 25/12, 3820-3829): tocó un hueco sin
       cliente (o lo eligió tras «¿quién está libre…?») y ahora dice para
       quién es, pero el modelo vuelve a buscar antes de prepararlo (y lo
       de siempre lo mandaba a la manicura de David). Ese hueco manda: que
       lo prepare, sin buscar otra vez. Si el mensaje pide otra cosa (otra
       hora, otro servicio…), se busca lo que pide, sin lo de siempre
       (sinDecirParaLaReserva); y otra búsqueda en el turno ya no se para
       (si ya no está libre, que busque). */
    if (!cita && paraCliente && !pidioMover) {
      const elegido = this.huecoQueEligio(t, paraCliente);
      const dichos = (t.huecosElegidosDichos ??= []);
      if (
        elegido &&
        !dichos.includes(elegido.ref) &&
        !(await this.pideOtraCosaQueElHueco(t, elegido, paraCliente))
      ) {
        dichos.push(elegido.ref);
        return error(
          `Para ${nombreEntreComillas(paraCliente.nombre)} es el hueco que ya eligió: ${elegido.ref} (${nombreEntreComillas(elegido.tramo.servicio)}, ${fechaLarga(elegido.dia, 'es')} a las ${elegido.hora} con ${nombreEntreComillas(elegido.profesional)} en ${nombreEntreComillas(elegido.sede)}). No busques otra vez ni cambies el servicio, la sede ni el profesional (lo de siempre del cliente no cuenta aquí): prepara ya su reserva con preparar_reserva, con hueco_ref ${elegido.ref} y cliente_ref ${paraCliente.ref}.`,
          `huecos: el cliente ${paraCliente.id} es para el hueco ${elegido.ref} que ya eligió: que lo prepare`,
        );
      }
    }

    /* Undécima ronda (25/12), la decisión del dueño: sin sede ni servicio
       en el mensaje, la reserva nueva de su cliente va a lo de siempre (la
       sede donde suele venir, su servicio de siempre) y se dice; si es
       nuevo, se pregunta (loDeSiempreEnLaReserva). Vivo 25/12, 3764: la
       reserva de Ana Molina en Demo Centro, cuando sus cortes son en Demo
       Playa. Al mover, con un botón (salvo el Confirmar de su alta), con
       pedidos para varios clientes, con «con el mismo» o al preguntar quién
       está libre, como antes (sinDecirParaLaReserva). */
    let deSiempre: DeSiempre | null = null;
    if (!cita && paraCliente && !pidioMover) {
      const siempre = await this.loDeSiempreEnLaReserva(t, paraCliente, {
        sedeId: sede.id,
        servicioId,
        herramienta: 'huecos',
      });
      if ('error' in siempre) return error(siempre.error, siempre.resumen);
      deSiempre = siempre.deSiempre;
    }

    /* Para un cliente que nombra este mensaje (o el anterior), nada que
       nadie pidió para él: ni un servicio que no dicen, ni una sede que
       no es la que dicen, ni un profesional que nadie nombra (su lo
       habitual solo con «lo de siempre»). Vivo 24/12, 3633: «¿Y lo de
       David?» buscó su manicura con Ivan Torres en Demo Playa. Lo de
       «¿quién está libre…?» sin cliente sigue igual. */
    let avisoSinPedir = '';
    if (!cita && paraCliente && this.loNombraElMensaje(t, paraCliente)) {
      const sinPedir = await this.loQueNadiePidio(t, {
        cliente: paraCliente,
        sede,
        servicio: servicio ?? null,
        deLaSede,
        profesionalId,
        validos,
        hora: horaArg,
      });
      if ('error' in sinPedir) {
        return error(sinPedir.error, sinPedir.resumen);
      }
      if (sinPedir.sinProfesional) {
        profesionalId = null;
        avisoSinPedir = sinPedir.aviso;
      }
    }

    /* «¿Quién está libre a las 5?»: todos los libres a esa hora, en todas
       sus sedes que hacen el servicio (FL-09). */
    let avisoLibres = '';
    if (
      !cita &&
      profesionalId == null &&
      horaPreferida &&
      servicioId != null &&
      preguntaQuienEstaLibre(t.mensaje)
    ) {
      const libres = await this.libresALaHora(t, {
        servicioId,
        fecha,
        hora: horaPreferida,
        paraCliente,
        ultimo,
        sinNadie,
        sinNombre,
        aviso: `${lasDos}${avisoPara}`,
        delMensaje: delMensaje.delMensaje,
        avisoDia: delMensaje.aviso,
        soloSede: laQuePide,
      });
      if (libres) return libres;
      avisoLibres = laQuePide
        ? `A las ${horaPreferida} no hay nadie libre en ${nombreEntreComillas(laQuePide.nombre)} para ${nombreEntreComillas(nombreServicio)}: estos son los huecos más cercanos allí. `
        : `A las ${horaPreferida} no hay nadie libre en ninguna de tus sedes que hacen ${nombreEntreComillas(nombreServicio)}: estos son los huecos más cercanos en ${nombreEntreComillas(sede.nombre)}. `;
    }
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
    recordarServicio(t.ctx, {
      id: r.servicio.id,
      nombre: r.servicio.nombre,
      sedeId: r.sede.id,
    });
    const deQuienMover =
      pidioMover?.clienteId != null
        ? nombreDeCliente(t.ctx, pidioMover.clienteId)
        : null;

    /* El día que pide el mensaje, si se sabe: los huecos de otro día no
       son de ese día (para el filtro y para el texto). */
    const diaDelMensaje = delMensaje.delMensaje
      ? { dia_del_mensaje: delMensaje.delMensaje }
      : {};
    const antes = `${lasDos}${avisoPara}${avisoLibres}${avisoHoraDeOtro}${avisoSinPedir}`;
    /* sus huecos ya se buscaron en este turno, salgan o no (H1) */
    if (huecosDe) {
      t.huecosBuscadosPara = [
        ...(t.huecosBuscadosPara ?? []),
        huecosDe.cliente.id,
      ];
    }

    if (!r.dia || huecos.length === 0) {
      /* sin huecos: los de otras búsquedas de este turno siguen (S4) */
      guardarHuecosDeLaBusqueda(t.ctx, [], t.turno);
      return {
        datos: {
          huecos: [],
          dia_pedido: r.diaPedido,
          ...diaDelMensaje,
          buscado,
          profesionales_del_servicio: [...validos.values()],
          ...paraMover,
          nota: `${antes}${avisoDescartada}${avisoMover}${
            soloEseDia
              ? `No queda ningún hueco ${fechaRelativa(r.diaPedido, hoy, t.idioma)} (${r.diaPedido}) para ${r.servicio.nombre} en ${r.sede.nombre}${conQuien ? ` con ${conQuien}` : ''}. Ofrece mirar otro día.`
              : `No hay huecos para ${r.servicio.nombre} en ${r.sede.nombre} ${textoBuscado}. Ofrece otra franja u otro profesional.`
          }${ahoraEsta}${sinFecha}${ignorados}${delMensaje.aviso}${
            paraCliente
              ? this.notaDeSiempre(
                  paraCliente,
                  deSiempre,
                  r.sede.nombre,
                  r.servicio.nombre,
                )
              : ''
          }`,
        },
        tarjetas: [],
        resumen: `huecos ${r.servicio.nombre} en ${r.sede.nombre} (${textoBuscado}): ninguno${cita ? ` · para mover la cita ${cita.id}` : ''}`,
      };
    }

    /* El «sí» a los dos pasos de llevar su cita a esta sede: estos huecos
       son el primer paso, y su propuesta lo dirá (M1). */
    const llevaLaCita =
      !cita && paraCliente
        ? (this.citaQueLlevaAOtraSede(t, paraCliente, r.sede.id, r.servicio.id)
            ?.id ?? null)
        : null;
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
        ...(pideOtra && !cita ? { otraCita: true as const } : {}),
        ...(deSiempre && paraCliente ? { deSiempre: { ...deSiempre } } : {}),
        ...(llevaLaCita != null ? { llevaLaCita } : {}),
        turno: t.turno,
      };
    });
    /* con los de las otras búsquedas de este turno (S4, 3607) */
    guardarHuecosDeLaBusqueda(t.ctx, guardados, t.turno);
    /* Huecos del que solo los pide, en un mensaje con más clientes: la
       tarjeta dice para quién son (H1). */
    const deUnoDeVarios =
      !!huecosDe && paraCliente?.id === huecosDe.cliente.id
        ? paraCliente
        : null;
    const porQueSonSuyos = deUnoDeVarios
      ? 'que es para quien los pide este mensaje: su tarjeta lo dice. Si elige uno en ella, se prepara su reserva.'
      : 'el cliente de esta conversación.';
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
      titulo: deUnoDeVarios
        ? `${fechaLarga(r.dia, t.idioma)} · ${t.idioma === 'en' ? 'for' : 'para'} ${deUnoDeVarios.nombre}`
        : fechaLarga(r.dia, t.idioma),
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
    /* El día pedido sin hueco: si la sede cierra ese día (festivo o
       cerrado) se dice así, y con franja, que es en esa franja (FL-05). */
    const cerrados = (r.cerrados ?? []).filter((d) => d < (r.dia ?? '9999'));
    const pedidoCerrado =
      r.dia !== r.diaPedido && cerrados.includes(r.diaPedido);
    const otroDia =
      r.dia !== r.diaPedido
        ? ` ${
            pedidoCerrado
              ? `El ${r.diaPedido} la sede cierra (festivo o cerrado todo el día)`
              : franja
                ? `El ${r.diaPedido} no queda hueco por la ${franja}`
                : `El ${r.diaPedido} no queda hueco`
          }: estos son del ${r.dia}.${
            delMensaje.delMensaje === r.diaPedido
              ? ` Díselo así: son del ${diaConNombre(r.dia)}, no del día que pidió.`
              : ''
          }`
        : '';
    /* La hora pedida, libre ese mismo día (con el profesional pedido, o el
       de la cita si está libre, o cualquiera): se prepara ya (FL-10). */
    const minutoPedido = minutosDeHHmm(horaPreferida);
    const preferido = profesionalId ?? cita?.profesionalId ?? null;
    const aEsaHora =
      horaPreferida && !Number.isNaN(minutoPedido) && r.dia === r.diaPedido
        ? guardados.filter((h) => h.hora === hhmm(minutoPedido))
        : [];
    const libreALaHora =
      aEsaHora.find((h) => h.profesionalId === preferido) ??
      (profesionalId == null ? aEsaHora[0] : undefined) ??
      null;
    /* La reserva de ese cliente ya se buscó y salió su hora: otra búsqueda
       igual es la del que solo pide huecos (H1). Si no salió (con Marco,
       que no puede a esa hora), la siguiente sigue siendo la suya (R7B-3). */
    if (deQuienEs.reservaDe != null && libreALaHora) {
      t.reservasBuscadas = [...(t.reservasBuscadas ?? []), deQuienEs.reservaDe];
    }
    /* Se prepara ya solo si es la hora que pide para ese cliente: nunca si
       para él solo pide huecos, ni con la hora de otro, ni si su reserva a
       esa hora ya está preparada. Sin cliente, si es la que pide para uno
       que nombra, para ese (S4). */
    const pidePara = cita ? [] : this.loQuePideCadaCliente(t);
    const soloHuecos = pidePara
      .filter((x) => x.pide.soloHuecos)
      .map((x) => x.cliente);
    const delCliente =
      paraCliente && t.mensaje
        ? loQuePideParaElCliente(t.ctx, t.mensaje, paraCliente.id, true)
        : null;
    const aEsaHoraPara = libreALaHora
      ? pidePara
          .filter((x) => this.esLaReservaQuePide(t, x.pide, libreALaHora, hoy))
          .map((x) => x.cliente)
      : [];
    const deOtro =
      !paraCliente && aEsaHoraPara.length === 1 ? aEsaHoraPara[0] : null;
    const pendiente = propuestaVigente(t.ctx);
    const yaPreparada = (c: ClienteRecordado | null) =>
      !!c &&
      !!libreALaHora &&
      pendiente?.tipo === 'RESERVA' &&
      pendiente.clienteId === c.id &&
      pendiente.reserva?.dia === libreALaHora.dia &&
      pendiente.reserva?.hora === libreALaHora.hora;
    /* Buscados para él, su reserva ya preparada es la misma solo en la
       misma sede, del mismo servicio y, si se pidió un profesional, con
       ese: «Mejor con Marco, a la misma hora» ya es otra reserva y se
       empuja a prepararla, como antes de M1 (R6A-6). Para el que pide esa
       hora sin ser el de la búsqueda (deOtro), basta el día y la hora: la
       sede, el servicio y el profesional son los de la búsqueda de otro. */
    const yaPreparadaLaMisma = (c: ClienteRecordado) =>
      yaPreparada(c) &&
      pendiente?.reserva?.sedeId === libreALaHora?.sedeId &&
      pendiente?.reserva?.tramo.servicioId === libreALaHora?.tramo.servicioId &&
      (profesionalId == null ||
        pendiente?.reserva?.tramo.profesionalId ===
          libreALaHora?.profesionalId);
    const empuja =
      !!libreALaHora &&
      (cita != null ||
        (paraCliente
          ? !delCliente?.soloHuecos &&
            (!delCliente?.horas.length ||
              this.esLaReservaQuePide(t, delCliente, libreALaHora, hoy)) &&
            !yaPreparadaLaMisma(paraCliente)
          : deOtro
            ? !yaPreparada(deOtro)
            : soloHuecos.length === 0));
    const notaHoraLibre =
      libreALaHora && empuja
        ? cita
          ? ` La hora pedida (${libreALaHora.hora}) está libre con ${libreALaHora.profesional} (${libreALaHora.ref}): si no falta nada, prepara ya el cambio con preparar_cambio, cita_ref ${citaRef} y ese hueco, sin preguntar cuál prefiere.`
          : paraCliente
            ? ` La hora pedida (${libreALaHora.hora}) está libre con ${libreALaHora.profesional} (${libreALaHora.ref}): si no falta nada, prepara ya la reserva con preparar_reserva, ese hueco y ${paraCliente.ref}, sin preguntar cuál prefiere.`
            : deOtro
              ? ` La hora pedida (${libreALaHora.hora}) está libre con ${libreALaHora.profesional} (${libreALaHora.ref}) y es la que pide para ${nombreEntreComillas(deOtro.nombre)} (${deOtro.ref}): si no falta nada, prepara ya su reserva con preparar_reserva, ese hueco y ${deOtro.ref}, sin preguntar cuál prefiere.`
              : ` La hora pedida (${libreALaHora.hora}) está libre con ${libreALaHora.profesional} (${libreALaHora.ref}): en cuanto sepas para quién es, prepara la reserva con ese hueco.`
        : '';
    const notaSoloHuecos =
      soloHuecos.length && this.pideParaVarios(t)
        ? ` Para ${soloHuecos.map((c) => `${nombreEntreComillas(c.nombre)} (${c.ref})`).join(' y ')} solo te pidió huecos: enséñaselos y que elija uno; no le prepares la reserva.`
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
        /* los días mirados en que la sede cierra (FL-05) */
        ...(cerrados.length ? { dias_cerrados: cerrados } : {}),
        ...(pedidoCerrado ? { dia_pedido_cerrado: true } : {}),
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
        ...diaDelMensaje,
        ...(delMensaje.delMensaje && delMensaje.delMensaje !== r.dia
          ? { otro_dia_que_el_del_mensaje: true }
          : {}),
        ...(libreALaHora && empuja
          ? {
              hora_pedida_libre: {
                ref: libreALaHora.ref,
                hora: libreALaHora.hora,
                profesional: libreALaHora.profesional,
              },
            }
          : {}),
        ...paraMover,
        ...(deSiempre && paraCliente
          ? {
              de_siempre: {
                ...(deSiempre.sede ? { sede: r.sede.nombre } : {}),
                ...(deSiempre.servicio ? { servicio: r.servicio.nombre } : {}),
              },
            }
          : {}),
        ...(cita
          ? {}
          : {
              para_cliente: paraCliente?.ref ?? null,
              ...(sinNadie || sinNombre ? { sin_cliente: true } : {}),
              ...(pidioMover ? { pidio_mover_una_cita: true } : {}),
            }),
        nota: cita
          ? `${antes}${avisoDescartada}${avisoMover}Huecos para mover la cita ${citaRef}${deQuien} (mismo servicio y misma duración), ${diaTexto} (${r.dia}), enseñados en una tarjeta. Buscado: ${textoBuscado}.${otroDia}${ahoraEsta}${unaPorHora}${repartidos}${sinFecha}${ignorados}${delMensaje.aviso}${
              notaHoraLibre ||
              ` Menciona una o dos horas y pregunta cuál prefiere; luego preparar_cambio con cita_ref ${citaRef} y el hueco.`
            }`
          : `${antes}${
              pidioMover
                ? `Ojo: te pidió mover una cita${deQuienMover ? ` de ${nombreEntreComillas(deQuienMover)}` : ''}, pero esta búsqueda no lleva cita_ref: estos huecos son para una reserva nueva. No digas que son para moverla. Para moverla, mira su agenda (agenda con su cliente_ref) y busca con buscar_huecos y el cita_ref de la cita. `
                : ''
            }Enseñados en una tarjeta: ${diaTexto} (${r.dia}). Buscado: ${textoBuscado}.${otroDia}${unaPorHora}${repartidos}${sinFecha}${delMensaje.aviso} ${
              paraCliente
                ? `Son para ${nombreEntreComillas(paraCliente.nombre)} (${paraCliente.ref}), ${porQueSonSuyos}`
                : sinNadie
                  ? 'Son huecos sin cliente (los pide por si llama alguien): no son de nadie todavía. Cuando elija uno, pregúntale para quién es.'
                  : sinNombre
                    ? textoParaAlguienSinNombre(ultimo)
                    : ultimo
                    ? `Aún no hay cliente elegido para estos huecos: pregunta para quién es. El último elegido fue ${nombreEntreComillas(ultimo.nombre)} (${ultimo.ref}): no lo des por hecho.`
                    : 'Aún no hay cliente elegido: pregunta para quién es.'
            }${
              paraCliente
                ? this.notaDeSiempre(
                    paraCliente,
                    deSiempre,
                    r.sede.nombre,
                    r.servicio.nombre,
                  )
                : ''
            }${notaSoloHuecos} ${
              pidioMover
                ? 'Menciona una o dos horas y pregúntale de tú: «¿Quieres mover su cita o hacer una reserva nueva?».'
                : notaHoraLibre.trim() ||
                  (deUnoDeVarios
                    ? 'Menciona una o dos horas y dile que elija una en su tarjeta.'
                    : 'Menciona una o dos horas y pregunta cuál prefiere; luego preparar_reserva con el hueco y el cliente.')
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
      /* Pide la agenda de una sede que nombra («¿qué citas hay en la de la
         playa?»): esa, la pase el modelo o no (prueba en vivo del 24/12,
         3663). Al mover la cita de un cliente, la sede que nombra es
         adonde la quiere llevar, no dónde está: se miran todas (R7A-7). */
      const laQuePide = this.sedeQuePide(t);
      const adonde = !!laQuePide && !!cliente && pideMoverCita(t.mensaje);
      if (adonde) {
        if (una) ignorado.sede = una.nombre;
        una = null;
      } else if (laQuePide) una = laQuePide;
      else if (
        una &&
        a.sedes.length > 1 &&
        !nombraLaSede(t.mensaje, una, a.sedes)
      ) {
        ignorado.sede = una.nombre;
        una = null;
      }
    } else if (t.boton === 'elegir_cliente' && una && a.sedes.length > 1) {
      /* Tras elegir un cliente con su botón, nadie pidió una sede (FN-06). */
      ignorado.sede = una.nombre;
      una = null;
    }
    /* El cliente del cliente_ref no es la persona de la que habla el
       mensaje (otra que el chat aún no conoce, un tocayo o quien llama por
       otro): no se mira (E1). Si habla de un tercero («su hija»), se miran
       las de este cliente, pero no se ofrecen para mover (FS-08). */
    let deUnTercero: ClienteQueNoCuadra | null = null;
    if (cliente && t.mensaje) {
      const nc = await this.personaQueNoCuadra(t, cliente);
      if (nc?.tipo === 'tercero') deUnTercero = nc;
      else if (nc) {
        return error(
          textoNoCuadra(t, nc, cliente, { tipo: 'agenda', ref: cliente.ref }),
          `agenda: el cliente ${cliente.id} no es la persona del mensaje (${nc.tipo})`,
        );
      }
    }
    const sedes = una ? [una] : a.sedes;
    const zona = sedes[0]?.zona ?? zonaPrincipal(t.sesion);
    const hoy = diaEnZona(new Date(), zona);
    const fechaDada = str(args.fecha, 40);
    const hastaDada = str(args.hasta, 40);
    /* Las de un cliente sin fecha, y el mensaje dice el día de la cita de
       la que habla («su cita del jueves 14 de enero») más allá de los
       próximos 14 días: se mira ese día, lo pida el modelo o no. Nunca
       «no tiene cita» de un día que no se miró (vivo 25/12, 3934-3935;
       revisión H2). */
    const suDia =
      cliente && !fechaDada && !hastaDada
        ? diaDeSuCitaMasAlla(t.mensaje, hoy)
        : null;
    const desde = fechaDada ? resolverFecha(fechaDada, hoy) : (suDia ?? hoy);
    if (!desde) {
      return error(
        `No entiendo la fecha «${fechaDada}». Usa YYYY-MM-DD, «hoy», «mañana» o un día de la semana.`,
      );
    }
    /* Las citas de un cliente sin fecha: los próximos 14 días, no solo hoy. */
    const deUnCliente = !!cliente && !fechaDada && !hastaDada && !suDia;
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
    /* El mensaje dice qué día (o qué días) y la fecha pedida no es
       ninguno de ellos: no se mira otro día (E3). */
    if (t.mensaje && fechaDada) {
      const dichos = diasDelMensaje(t.mensaje).filter(
        (d) => d.diaSemana != null || d.numero != null || d.relativo != null,
      );
      const mirados: string[] = [];
      for (let d = desde; d <= hasta; d = sumarDias(d, 1)) mirados.push(d);
      if (
        dichos.length &&
        !dichos.some((d) =>
          mirados.some((dia) =>
            cuadraConElDia({ ...d, hora: null }, dia, null, hoy),
          ),
        )
      ) {
        const posibles = [
          ...new Set(
            dichos.flatMap((d) => diasQuePuedeSer(d, hoy).slice(0, 1)),
          ),
        ];
        return error(
          `Pediste la agenda ${desde === hasta ? `del ${diaConNombre(desde)}` : `del ${desde} al ${hasta}`}, pero el mensaje habla de ${dichos
            .map((d) => `«${diaDicho({ ...d, hora: null })}»`)
            .join(' y ')}${
            posibles.length
              ? ` (${posibles.map(diaConNombre).join(' o ')})`
              : ''
          }: vuelve a llamar a agenda con la fecha de ese día.`,
          `agenda: la fecha ${desde} no es ningún día del mensaje`,
        );
      }
    }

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
        (t.mensaje &&
          profesionalNoPedido(
            t.ctx,
            t.mensaje,
            profesional.nombre,
            !!cliente,
          )) ||
        (!t.mensaje && t.boton === 'elegir_cliente')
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
      (fechaDada || hastaDada || suDia) &&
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
      servicio: v.servicio,
      fecha: v.fecha,
      hora: v.hora,
      /* Lo que se vio ahora: para mover una cita pedida con palabras y
         para ordenar las citas de varias agendas del turno. */
      turno: t.turno,
      modificable: v.modificable,
      servicioId: v.servicioId,
      inicio: v.inicio,
      /* la reservada o movida aquí lo sigue siendo mientras siga en pie */
      ...(v.modificable && t.ctx.citas.some((c) => c.id === v.id && c.hechaAqui)
        ? { hechaAqui: true as const }
        : {}),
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
    /* la que se ofreció cancelar tras el primer paso (R9C-4) */
    const ofrecida = cancelacionOfrecidaVigente(t.ctx, t.turno);
    if (ofrecida) enUso.add(ofrecida.citaId);
    /* Las que se reservaron o movieron en esta conversación y no salen
       ahora (otro día, otra sede u otro profesional): las de este cliente,
       si siguen en pie, se le dicen con su cita_ref, para que no diga que
       no tiene ninguna (revisión H2). */
    const deAqui: CitaRecordada[] = [];
    if (cliente) {
      for (const c of t.ctx.citas) {
        if (
          c.hechaAqui &&
          c.clienteId === cliente.id &&
          !nuevas.some((n) => n.id === c.id) &&
          (typeof c.inicio !== 'string' || Date.parse(c.inicio) > ahora) &&
          (await this.sigueEnPie(c.id))
        ) {
          deAqui.push(c);
        }
      }
    }
    t.ctx.citas = [
      ...nuevas,
      ...t.ctx.citas.filter(
        (c) =>
          (enUso.has(c.id) || c.turno === t.turno || c.hechaAqui) &&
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
    if (deUnTercero && cliente) {
      /* Habla de otra persona («mueve la cita de su hija»): estas son las
         de quien llama, no las de esa persona. No se ofrecen para mover. */
      const quien = nombreEntreComillas(cliente.nombre);
      if (pideMover) apuntarMoverPedido(t.ctx, t.turno, [], []);
      pistaMover = ` Ojo: te habla de otra persona, no de ${quien}: estas son las citas de ${quien}. No le ofrezcas moverlas ni busques huecos para ninguna sin saber de quién es la cita: pregúntale de tú de quién es (su nombre, o si está a nombre de ${quien}).`;
    } else if (pideMover && t.mensaje) {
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
      ...(suDia ? { sin_fecha: 'el día de su cita que dice el mensaje' } : {}),
      ...(deAqui.length
        ? { de_esta_conversacion: deAqui.map((c) => c.ref) }
        : {}),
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
      : suDia
        ? ` Sin fecha: el mensaje dice el día de su cita, el ${diaConNombre(suDia)}, y se miró ese día.`
        : '';
    const textoDeAqui =
      deAqui.length === 1
        ? ` En esta conversación se reservó o se movió su cita ${deAqui[0].ref} = ${deAqui[0].resumen}, que no sale en lo mirado: si te habla de esa («la que acabamos de reservar», su día o su hora), usa su cita_ref ${deAqui[0].ref} sin volver a buscarla. No digas que no tiene citas.`
        : deAqui.length
          ? ` En esta conversación se reservaron o se movieron sus citas ${deAqui
              .map((c) => `${c.ref} = ${c.resumen}`)
              .join(
                '; ',
              )}, que no salen en lo mirado: si te habla de una de esas, usa su cita_ref sin volver a buscarla. No digas que no tiene citas.`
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
          nota: `No hay citas en lo mirado: ${textoMirado}.${sinFecha}${fuera}${textoDeAqui}${textoIgnorado}${pistaMover}${noNegar}`,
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
        nota: `Enseñadas en una tarjeta con los botones Cancelar y Mover (solo en las que aún se pueden cambiar). Mirado: ${textoMirado}.${sinFecha}${fuera}${textoDeAqui}${textoIgnorado} Resume lo esencial.${hayMas ? ` Hay más de ${MAX_CITAS_AGENDA}: pide acotar por día, sede o profesional.` : ''}${pistaMover}${noNegar}`,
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
  /**
   * El nombre de un servicio en español y en inglés, si cambia de uno a
   * otro (FD-11). Si no se puede leer, nada: la tarjeta sigue con el suyo.
   */
  private async servicioPorIdioma(
    servicioId: number,
  ): Promise<ServicioPorIdioma | null> {
    try {
      const s = await this.prisma.service.findUnique({
        where: { id: servicioId },
        select: { translations: { select: { language: true, name: true } } },
      });
      return s ? servicioPorIdiomaDe(s.translations) : null;
    } catch {
      return null;
    }
  }

  /* `seCancela`: la cita (appointments.id) que esta reserva lleva a otra
     sede (M1); si sigue en pie entre ellas, va con seCancelaDespues. */
  private async otrasCitasDelCliente(
    t: TurnoHerramientasNegocio,
    clienteId: number,
    seCancela: number | null = null,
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
          id: true,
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
      const porIdioma = servicioPorIdiomaDe(c.service.translations);
      const otra: OtraCitaDelCliente = {
        dia: diaEnZona(c.horaInicio, zona),
        hora: hhmm(minutosEnZona(c.horaInicio, zona)),
        servicio: traducir(c.service.translations, t.idioma).nombre,
        profesional: c.profesional?.nombre ?? null,
        sedeNombre: c.sede?.nombre ?? null,
      };
      if (porIdioma) otra.servicioPorIdioma = porIdioma;
      if (seCancela != null && c.id === seCancela) {
        otra.seCancelaDespues = true;
      }
      return otra;
    });
    return { citas, mas: filas.length > MAX_OTRAS_CITAS };
  }

  private async prepararReserva(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const hueco = t.ctx.huecos.find((h) => h.ref === str(args.hueco_ref, 8));
    /* Una ref de hueco que no se conoce no dice que la hora esté ocupada
       (FD-08): los que valen ahora o, si no está, que vuelva a buscar con
       esa hora (M7). */
    if (!hueco) {
      return error(
        textoHuecoQueNoVale(
          t,
          args.hueco_ref,
          'vuelve a buscar huecos con esa hora (hora_preferida) y prepara con el hueco_ref nuevo.',
        ),
        'preparar_reserva: hueco_ref desconocido',
      );
    }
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
    /* Con el alta de alguien pendiente, ninguna reserva escrita: la suya va
       cuando la confirme (aún no es cliente) y la de otro haría perder el
       alta (L13). Tocar un hueco sí: eso lo elige él. */
    const altaPendiente = propuestaVigente(t.ctx);
    if (altaPendiente?.tipo === 'ALTA_CLIENTE' && t.mensaje) {
      const quien = altaPendiente.alta?.nombre ?? altaPendiente.clienteNombre;
      return error(
        `Hay un alta pendiente${quien ? ` de ${nombreEntreComillas(quien)}` : ''} (${altaPendiente.ref}): no prepares ninguna reserva ahora, tampoco para otro cliente (el alta se perdería). Su reserva va después de confirmar el alta: dile solo que, cuando la confirme, sigues con lo demás que te pidió.`,
        `preparar_reserva: alta ${altaPendiente.ref} pendiente, la reserva va después`,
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
    /* El cliente no es la persona de la que habla el mensaje («Sí, pero es
       para su hermana», otro nombre, un tocayo, quien llama): no (E1). */
    const noCuadra = await this.personaQueNoCuadra(t, cliente);
    if (noCuadra) {
      return error(
        textoNoCuadra(t, noCuadra, cliente, {
          tipo: 'reserva',
          ref: cliente.ref,
        }),
        `preparar_reserva: el cliente ${cliente.id} no es la persona del mensaje (${noCuadra.tipo})`,
      );
    }
    /* Un hueco que se buscó sin cliente («¿quién está libre…?», «me está
       llamando una señora») solo se prepara para quien nombra o señala
       este mensaje, o lo que contesta; si no, se pregunta para quién es
       (L32). Al tocar el hueco no se llega aquí: lo pregunta un texto
       fijo. */
    if (
      hueco.clienteId == null &&
      typeof t.mensaje === 'string' &&
      !this.esParaElCliente(t, cliente)
    ) {
      return error(
        `El hueco ${hueco.ref} se buscó sin cliente y este mensaje no dice para quién es: no lo prepares a nombre de ${nombreEntreComillas(cliente.nombre)}. Pregúntale de tú «¿Para quién es?» y, cuando te lo diga, búscalo con buscar_cliente (o dalo de alta) y prepara la reserva con ese hueco.`,
        `preparar_reserva: el hueco ${hueco.ref} es sin cliente y el mensaje no dice para quién`,
      );
    }
    /* Para ese cliente el mensaje solo pide huecos («… y busca huecos para
       David Ortiz ese día»): se enseñan y elige; su reserva no se prepara
       y lo pendiente de lo otro que pidió sigue en pie (S4). */
    if (
      t.mensaje &&
      loQuePideParaElCliente(t.ctx, t.mensaje, cliente.id, false)?.soloHuecos
    ) {
      const pendiente = propuestaVigente(t.ctx);
      return error(
        `Para ${nombreEntreComillas(cliente.nombre)} solo te pidió huecos: enséñaselos en su tarjeta y que elija uno; no prepares su reserva.${
          pendiente
            ? ` La propuesta pendiente ${pendiente.ref} (de ${nombreEntreComillas(pendiente.clienteNombre)}) sigue en pie: no la sustituyas.`
            : ''
        }`,
        `preparar_reserva: para el cliente ${cliente.id} solo pidió huecos`,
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
    /* Lo de siempre (undécima ronda): un hueco que se buscó para él trae
       lo que salió de ahí, salvo lo que este mensaje dice ahora (una sede,
       un profesional o un servicio: entonces no se dice «donde suele
       venir» ni «su servicio de siempre»). Uno que no se buscó para él
       (sin cliente), como en buscar_huecos: si el mensaje no dice la sede
       o el servicio, los de siempre; salvo si lo tocó él en su tarjeta (y
       se le preguntó para quién es, R6A-2) o lo elige justo tras
       preguntar «¿quién está libre…?» (R8A-3): eso ya lo eligió. Salvo
       si ahora pide «lo de siempre»: eso manda (revisión R9A-4). */
    let deSiempre: DeSiempre | null = null;
    const loToco =
      hueco.tocado != null &&
      hueco.tocado >= t.turno - 1 &&
      !pideLoDeSiempre(t.mensaje);
    if (loToco) {
      deSiempre = null;
    } else if (hueco.clienteId === cliente.id) {
      deSiempre = hueco.deSiempre ? { ...hueco.deSiempre } : null;
      if (deSiempre && typeof t.mensaje === 'string' && t.mensaje.trim()) {
        const ahora = [t.mensaje];
        const todos = (await this.catalogoDeSusSedes(t)) ?? [];
        if (
          deSiempre.sede &&
          (await this.dicenLaSede(t, ahora, todos, [hueco.profesional]))
        ) {
          delete deSiempre.sede;
        }
        if (
          deSiempre.servicio &&
          (await this.dicenElServicio(t, ahora, todos))
        ) {
          delete deSiempre.servicio;
        }
        if (!deSiempre.sede && !deSiempre.servicio) deSiempre = null;
      }
    } else {
      const siempre = await this.loDeSiempreEnLaReserva(t, cliente, {
        sedeId: hueco.sedeId,
        servicioId: hueco.tramo.servicioId,
        herramienta: 'preparar_reserva',
        profesional: hueco.profesional,
      });
      if ('error' in siempre) return error(siempre.error, siempre.resumen);
      deSiempre = siempre.deSiempre;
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
      /* lo que salió de lo de siempre: el texto fijo lo dice */
      ...(deSiempre ? { deSiempre } : {}),
    };
    /* El nombre de su servicio en cada idioma, si cambia (FD-11). */
    const porIdioma = await this.servicioPorIdioma(tr.servicioId);
    if (porIdioma) propuesta.servicioPorIdioma = porIdioma;
    /* El primer paso de llevar a esta sede una cita suya de otra (M1): la
       de su hueco (se buscó con el «sí» a los dos pasos, en este turno o en
       el anterior) o la de este «sí». Si esa cita sigue en pie, su «Ojo»
       lo dice. */
    const llevaLaCita =
      hueco.clienteId === cliente.id &&
      hueco.llevaLaCita != null &&
      (hueco.turno ?? -1) >= t.turno - 1
        ? hueco.llevaLaCita
        : (this.citaQueLlevaAOtraSede(
            t,
            cliente,
            hueco.sedeId,
            hueco.tramo.servicioId,
          )?.id ??
          (this.rehaceElPrimerPaso(t, cliente, hueco)
            ? (this.suCitaDeOtraSede(
                t,
                cliente,
                hueco.sedeId,
                hueco.tramo.servicioId,
              )?.id ?? null)
            : null));
    /* Si ya tiene citas próximas, la tarjeta y el texto lo dicen: esta
       reserva crea otra cita, no mueve ninguna (salvo la que lleva, que se
       cancela después). */
    const { citas: otrasCitas, mas: masOtras } =
      await this.otrasCitasDelCliente(t, cliente.id, llevaLaCita);
    const seCancela = otrasCitas.find((o) => o.seCancelaDespues);
    if (seCancela && llevaLaCita != null) propuesta.llevaLaCita = llevaLaCita;
    if (otrasCitas.length) propuesta.otrasCitas = otrasCitas;
    if (otrasCitas.length && masOtras) propuesta.masOtrasCitas = true;
    ponerPropuesta(t.ctx, propuesta);
    t.ctx.clienteFoco = cliente.id;
    cliente.turno = t.turno;
    /* Otra cosa: ya no está moviendo una cita. */
    olvidarCitaAMover(t.ctx);
    olvidarMoverPedido(t.ctx);

    const hoy = diaEnZona(new Date(), r.zona);
    /* El primer paso de llevar su cita a esta sede (M1): esa sigue en pie
       y su cancelación va después, con su tarjeta y su «sí». */
    const notaDelPrimerPaso = seCancela
      ? ` Ojo: esta reserva es el primer paso de llevar a ${nombreEntreComillas(r.sede.nombre)} su cita de ${seCancela.servicio}, ${fechaRelativa(seCancela.dia, hoy, t.idioma)} a las ${seCancela.hora}${seCancela.sedeNombre ? ` en ${nombreEntreComillas(seCancela.sedeNombre)}` : ''}: esa sigue en pie. Díselo: cuando confirme esta, le preparas la cancelación de esa, con su tarjeta y su «sí». No la prepares ahora (esta reserva se perdería) ni la canceles.`
      : '';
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
        nota: `Enseñado en una tarjeta con el botón Confirmar.${notaDelPrimerPaso}${
          otrasCitas.length && !seCancela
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
        }${textoReemplaza(propuesta)} Nombra al cliente y pregunta de tú, por ejemplo: «¿Confirmas la reserva?». Espera su respuesta: NO llames a confirmar en esta misma respuesta.`,
        ...datosReemplaza(propuesta),
      },
      tarjetas: [tarjeta],
      resumen: `propuesta ${propuesta.ref}: reserva del servicio ${tramo.servicioId} ${hueco.dia} ${hueco.hora} con el profesional ${tramo.profesionalId} para el cliente ${cliente.id}`,
    };
  }

  /**
   * Tras el «Hecho» que le ofreció preparar la cancelación de una cita
   * (el primer paso de llevarla a otra sede, M1), su «sí» del turno
   * siguiente es a esa: si el modelo prepara la de otra cita, el error,
   * con la ofrecida y su cita_ref (revisión R9C-4). Null si es la
   * ofrecida, si no hay oferta o si el mensaje pide otra cosa que un
   * «sí» («Cancela la de Demo Playa»: lo que dice manda).
   */
  private otraQueLaOfrecida(
    t: TurnoHerramientasNegocio,
    recordada: CitaRecordada,
  ): string | null {
    const o = cancelacionOfrecidaVigente(t.ctx, t.turno);
    if (!o || o.citaId === recordada.id || !t.mensaje) return null;
    const esSuSi =
      esUnSiALaPregunta(t.mensaje) ||
      esSoloUnSiNegocio(t.mensaje, {
        tipo: 'CANCELACION',
        clienteNombre: recordada.clienteNombre,
      });
    if (!esSuSi) return null;
    const suya = t.ctx.citas.find((c) => c.id === o.citaId);
    const zona =
      t.sesion.alcance.sedes.find((s) => s.nombre === o.sedeNombre)?.zona ??
      zonaPrincipal(t.sesion);
    const cual = `su cita de ${o.servicio}, ${fechaRelativa(o.dia, diaEnZona(new Date(), zona), t.idioma)} a las ${o.hora}${o.sedeNombre ? ` en ${nombreEntreComillas(o.sedeNombre)}` : ''}`;
    return `Tras la reserva le ofreciste preparar la cancelación de ${cual}${suya ? ` (cita_ref ${suya.ref})` : ''}, y su «sí» es a eso: la cita_ref ${recordada.ref} es otra cita. ${
      suya
        ? `Prepara la cancelación con cita_ref ${suya.ref}`
        : 'Mira su agenda de ese día y prepara la cancelación de esa'
    }; no prepares la de otra cita.`;
  }

  private async prepararCancelacion(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const recordada = t.ctx.citas.find((c) => c.ref === str(args.cita_ref, 8));
    if (!recordada)
      return error('Esa cita no está en la lista. Usa primero agenda.');
    /* El «sí» a la cancelación que ofreció el «Hecho» del primer paso de
       llevar una cita a otra sede (M1) es a esa cita: nunca prepara la de
       otra, tampoco la nueva a la misma hora en la otra sede (R9C-4). */
    const ofrecida = this.otraQueLaOfrecida(t, recordada);
    if (ofrecida) {
      return error(
        ofrecida,
        `preparar_cancelacion: la cita ${recordada.id} no es la que se ofreció cancelar (la ${t.ctx.cancelacionOfrecida?.citaId})`,
      );
    }
    const deOtro = citaDeOtroCliente(t, recordada);
    if (deOtro) {
      return error(
        deOtro,
        `preparar_cancelacion: la cita ${recordada.id} no es del cliente que nombra el mensaje`,
      );
    }
    const noCuadra = await this.personaQueNoCuadra(t, {
      id: recordada.clienteId,
      nombre: recordada.clienteNombre,
    });
    if (noCuadra) {
      return error(
        textoNoCuadra(
          t,
          noCuadra,
          { id: recordada.clienteId, nombre: recordada.clienteNombre },
          { tipo: 'cita', ref: recordada.ref },
        ),
        `preparar_cancelacion: la cita ${recordada.id} no es de la persona del mensaje (${noCuadra.tipo})`,
      );
    }
    const leida = await this.citaParaCambiar(t, recordada);
    if ('error' in leida) {
      return error(
        leida.error,
        `preparar_cancelacion: cita ${recordada.id}: ${leida.error}`,
      );
    }
    /* «Cancela la del lunes 28 a las 16:00» no es una cita del jueves (E2). */
    const otroDia = this.citaDeOtroDia(t, recordada.ref, leida.cita, true);
    if (otroDia) {
      return error(
        otroDia,
        `preparar_cancelacion: la cita ${recordada.id} no es la del día o la hora del mensaje`,
      );
    }
    const c = leida.cita;
    /* Otra cita suya a esa misma hora en otra sede (tras llevar una a otra
       sede, M1): el texto dice de cuál es (R9B-3). */
    const aLaVez =
      !!recordada.inicio &&
      t.ctx.citas.some(
        (x) =>
          x.id !== recordada.id &&
          x.clienteId === recordada.clienteId &&
          x.sedeId !== recordada.sedeId &&
          x.inicio === recordada.inicio,
      );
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
      ...(c.servicioPorIdioma
        ? { servicioPorIdioma: c.servicioPorIdioma }
        : {}),
      ...(aLaVez ? { conSuSede: true as const } : {}),
    };
    ponerPropuesta(t.ctx, propuesta);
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
        ...datosReemplaza(propuesta),
        nota: `Enseñado en una tarjeta con el botón Confirmar.${textoReemplaza(propuesta)} Nombra al cliente y pregunta de tú, por ejemplo: «¿Confirmas la cancelación?». Espera su respuesta: NO llames a confirmar en esta misma respuesta. Al cancelarla, Bookmy avisa al cliente.`,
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
        textoHuecoQueNoVale(
          t,
          args.hueco_ref,
          'vuelve a buscar huecos con el cita_ref de la cita y esa hora (hora_preferida), y prepara con el hueco_ref nuevo.',
        ),
        'preparar_cambio: hueco_ref desconocido',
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
    const noCuadra = await this.personaQueNoCuadra(t, {
      id: recordada.clienteId,
      nombre: recordada.clienteNombre,
    });
    if (noCuadra) {
      return error(
        textoNoCuadra(
          t,
          noCuadra,
          { id: recordada.clienteId, nombre: recordada.clienteNombre },
          { tipo: 'cita', ref: recordada.ref },
        ),
        `preparar_cambio: la cita ${recordada.id} no es de la persona del mensaje (${noCuadra.tipo})`,
      );
    }
    const leida = await this.citaParaCambiar(t, recordada);
    if ('error' in leida) {
      return error(
        leida.error,
        `preparar_cambio: cita ${recordada.id}: ${leida.error}`,
      );
    }
    /* «La del jueves» no es una cita del lunes (E2). */
    const otroDia = this.citaDeOtroDia(t, recordada.ref, leida.cita, false);
    if (otroDia) {
      return error(
        otroDia,
        `preparar_cambio: la cita ${recordada.id} no es la del día o la hora del mensaje`,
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
      ...(c.servicioPorIdioma
        ? { servicioPorIdioma: c.servicioPorIdioma }
        : {}),
    };
    ponerPropuesta(t.ctx, propuesta);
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
        ...datosReemplaza(propuesta),
        nota: `Enseñado en una tarjeta con el botón Confirmar.${textoReemplaza(propuesta)} Nombra al cliente y pregunta de tú, por ejemplo: «¿Confirmas el cambio?». Espera su respuesta: NO llames a confirmar en esta misma respuesta. Al moverla, Bookmy avisa al cliente.`,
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
      /* Se descartó sin hacerse (otra propuesta la reemplazó, dijo que no
         o se puso a mover una cita): se dice qué pasó, nunca se hace (FD-10). */
      const descartada = propuestaDescartada(t.ctx, ref);
      if (ref && descartada) {
        const d = PROPUESTA_DICHA[descartada.tipo];
        const de = descartada.clienteNombre
          ? ` de ${nombreEntreComillas(descartada.clienteNombre)}`
          : '';
        const porQue =
          descartada.por === 'reemplazada'
            ? 'al preparar otra propuesta'
            : descartada.por === 'rechazada'
              ? 'porque te dijo que no'
              : descartada.por === 'caducada'
                ? 'porque caducó sin confirmarse'
                : 'al ponerse a mover una cita';
        return {
          datos: {
            error: `No hay ninguna propuesta pendiente con esa referencia: ${d.que}${de} (${ref}) quedó ${d.descartada} ${porQue} y no se ha hecho.`,
            ya_no_esta: {
              ref,
              tipo: descartada.tipo,
              cliente: descartada.clienteNombre,
              por: descartada.por,
            },
            nota: 'No se ha hecho nada. Díselo en una frase y, si aún la quiere, vuelve a prepararla (con huecos nuevos si hace falta). No digas que la hora ya no está libre: no se ha mirado.',
          },
          tarjetas: [],
          resumen: `confirmar ${ref}: descartada antes (${descartada.por}), no se hace`,
          descartadaAntes: descartada,
        };
      }
      return error(
        'No hay ninguna propuesta pendiente con esa referencia.',
        `confirmar ${ref ?? '—'}: sin propuesta`,
      );
    }
    if (Date.parse(p.expiraEn) < Date.now()) {
      t.ctx.propuesta = null;
      /* Apuntada: su Confirmar (ahora o luego) dice que caducó (E6). */
      apuntarDescartada(t.ctx, p, 'caducada', t.turno);
      const caducada = propuestaDescartada(t.ctx, p.ref);
      return {
        ...error(
          'La propuesta caducó. Vuelve a prepararla (con huecos nuevos si hace falta) antes de confirmar.',
          `confirmar ${p.ref}: caducada`,
        ),
        ...(caducada ? { descartadaAntes: caducada } : {}),
      };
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
    /* La cita que se mueve, como se recordaba: movida, vuelve con su día
       y su hora nuevos (E2). */
    const citaAntes =
      p.tipo === 'CAMBIO'
        ? (t.ctx.citas.find((c) => c.id === p.citaId) ?? null)
        : null;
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
        return this.ejecutarCambio(p, t, citaAntes);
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
    /* La cita recién hecha se recuerda con su cita_ref: «cancélala» o
       «muévela a las 5» justo después hablan de esta, no de otra (E2). */
    const nombreCliente = p.clienteNombre ?? cliente?.nombre ?? '';
    recordarCitaHecha(t.ctx, {
      id: hecho.citaId,
      sedeId: r.sedeId,
      clienteId: p.clienteId,
      clienteNombre: nombreCliente,
      resumen: `${r.tramo.servicio} de ${nombreCliente} en ${r.sede}, ${r.dia} a las ${r.hora} con ${r.tramo.profesional} (${estadoDeCita(AppointmentStatus.PENDING, t.idioma)})`,
      turno: t.turno,
      modificable: true,
      servicioId: r.tramo.servicioId,
      inicio: r.tramo.inicio,
    });
    await this.recordarEjecutada(t, p, confirmada);
    const hoy = diaEnZona(
      new Date(),
      sedeDelAlcance(t.sesion.alcance, r.sedeId)?.zona ??
        zonaPrincipal(t.sesion),
    );
    /* Era el primer paso de llevar aquí su cita de otra sede (M1): el
       texto le pregunta si le prepara ya la cancelación de esa, si sigue
       en pie (se pudo anular desde la agenda tras su tarjeta, R9B-9). */
    const guardada = p.otrasCitas?.find((o) => o.seCancelaDespues);
    const cancelarDespues =
      guardada &&
      (p.llevaLaCita == null || (await this.sigueEnPie(p.llevaLaCita)))
        ? guardada
        : undefined;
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
        nota: `Reserva hecha a nombre del cliente. Díselo en una frase con el cliente, el día y la hora.${
          cancelarDespues
            ? ` Era el primer paso de llevar a ${nombreEntreComillas(r.sede)} su cita de ${cancelarDespues.servicio}, ${fechaRelativa(cancelarDespues.dia, hoy, t.idioma)} a las ${cancelarDespues.hora}${cancelarDespues.sedeNombre ? ` en ${nombreEntreComillas(cancelarDespues.sedeNombre)}` : ''}: pregúntale de tú si le preparas ahora su cancelación. No la prepares ni la canceles hasta que te diga que sí.`
            : ''
        }`,
      },
      tarjetas: [confirmada],
      resumen: `reserva ${hecho.citaId} para el cliente ${p.clienteId}`,
      citasCreadas: 1,
      ejecutada: {
        tipo: 'RESERVA',
        clienteNombre: p.clienteNombre,
        ...(cancelarDespues ? { cancelarDespues } : {}),
        ...(cancelarDespues && p.llevaLaCita != null
          ? { cancelarDespuesCitaId: p.llevaLaCita }
          : {}),
      },
    };
  }

  /** ¿Sigue en pie esa cita (appointments.id)? Si no se puede leer, no. */
  private async sigueEnPie(citaId: number): Promise<boolean> {
    const c = await this.prisma.appointment
      .findFirst({ where: { id: citaId }, select: { estado: true } })
      .catch(() => null);
    return !!c && !ESTADOS_ANULADOS.includes(c.estado);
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
    /* La cancelada ya no es una cita de esta conversación en pie (H2). */
    const recordada = t.ctx.citas.find((c) => c.id === p.citaId);
    if (recordada) delete recordada.hechaAqui;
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
      ejecutada: {
        tipo: 'CANCELACION',
        clienteNombre: p.clienteNombre,
        ...(p.conSuSede ? { conSuSede: true as const } : {}),
      },
    };
  }

  private async ejecutarCambio(
    p: PropuestaNegocio,
    t: TurnoHerramientasNegocio,
    citaAntes: CitaRecordada | null = null,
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
    /* La cita movida se recuerda con su día y su hora nuevos (la misma
       cita_ref si ya la tenía): así no se toma por la de antes (E2). */
    const clienteId = p.clienteId ?? citaAntes?.clienteId ?? null;
    if (clienteId != null) {
      const nombreCliente = p.clienteNombre ?? citaAntes?.clienteNombre ?? '';
      /* mover no cambia el estado: el que tenía (si se sabe) */
      const estado = /\(([^()]+)\)[^()]*$/.exec(citaAntes?.resumen ?? '')?.[1];
      recordarCitaHecha(t.ctx, {
        ref: citaAntes?.ref ?? null,
        id: p.citaId,
        sedeId: cambio.sedeId,
        clienteId,
        clienteNombre: nombreCliente,
        resumen: `${cambio.servicio} de ${nombreCliente} en ${cambio.sede}, ${n.dia} a las ${n.hora} con ${n.profesional}${estado ? ` (${estado})` : ''}`,
        turno: t.turno,
        modificable: true,
        ...(citaAntes?.servicioId != null
          ? { servicioId: citaAntes.servicioId }
          : {}),
        inicio: n.inicio,
      });
    }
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
    /* Lo demás que pedía con el alta («y le pones el corte el miércoles
       13 a las 17»): el texto del alta prometió seguir con ello al
       confirmarla, así que la nota lo pide, no «qué le reservas» (R6B-3). */
    const loDemas = alta.loDemas?.trim() || null;
    return {
      datos: {
        ok: true,
        cliente: { ref: c.ref, nombre: c.nombre, contacto: c.contacto },
        nota: loDemas
          ? `Cliente dado de alta: ya es el cliente de esta conversación (${c.ref}). Con el alta te pidió además esto (su mensaje, sin los contactos): ${nombreEntreComillas(loDemas, 400)}. Sigue ahora con eso para ${c.ref} con tus herramientas, en esta misma respuesta (por ejemplo, busca con buscar_huecos y prepara la reserva con preparar_reserva y su tarjeta): no le preguntes lo que ya te dijo. No hables de contraseñas: entrará con «¿Olvidaste tu contraseña?».`
          : 'Cliente dado de alta: ya es el cliente de esta conversación. Díselo en una frase y pregunta qué le reservas. No hables de contraseñas: entrará con «¿Olvidaste tu contraseña?».',
      },
      tarjetas: [creado],
      resumen: `cliente ${c.id} dado de alta`,
      ejecutada: {
        tipo: 'ALTA_CLIENTE',
        clienteNombre: c.nombre,
        ...(loDemas ? { loDemas } : {}),
      },
    };
  }
}
