/* ============================================================
   Filtro de afirmaciones del asistente del negocio (panel)
   ------------------------------------------------------------
   Las respuestas al dueño hablan del cliente en tercera persona
   («Le he reservado a Ana…», «La cita de Ana queda cancelada»).
   Este filtro detecta lo que el texto da por hecho sin una
   tarjeta o una herramienta que lo respalde en ese turno. El de
   la app (logica/afirmaciones.ts) y su corpus no cambian.
   Lo que cuenta:
     · que algo está hecho: reservar, cancelar, mover una cita o
       dar de alta a un cliente («He movido la cita de Ana…»,
       «Ana ya está dada de alta», «Listo, reservado»). Vale si
       en este turno se ejecutó eso mismo (r.ejecutada o su
       tarjeta) para ese cliente; el nombre puede ir escrito de
       otra forma («Ana» por «Ana María López»).
     · cómo está una cita («Ana ya tiene su cita», «la cita de
       Ana está cancelada»): vale también con la agenda de este
       turno, si enseña eso mismo de ese cliente (el estado, el día
       y la hora). «Ana tiene cita el viernes» vale además junto a
       una propuesta que se enseña o se pide confirmar.
     · «no hay huecos», «está todo lleno»: solo con un buscar_huecos
       que salió bien en este turno o con su tarjeta. «Esa hora ya está
       ocupada»: con eso, con la agenda o con un preparar o un
       confirmar que intentó coger ese hueco.
     · «no existe ese cliente», «no encuentro a Ana»: solo con un
       buscar_cliente que salió bien en este turno.
   Lo hecho respalda solo a su cliente, con su día, su hora y su
   profesional: no a otro que comparta un nombre ni lo que se suma
   («y a Marta», «y otra el lunes»). Salta también lo que no cuadra
   con la tarjeta de este turno (día, hora, profesional, servicio o
   precio) y pedir que confirme sin nada preparado.
   No cuentan las propuestas («Te propongo…», «¿Lo reservo?»,
   «Pulsa Confirmar y queda reservada»), lo negado, lo que va en
   una pregunta o tras un «si», ni lo que pasará («quedará»).
============================================================ */

import {
  DiaNombrado,
  diaDeFecha,
  diasNombrados,
  esEseDia,
  importesEn,
  mismaHora,
  normalizarTexto,
  serviciosEn,
} from '../afirmaciones';
import { normalizarClave } from '../horario';
import { DIA_DE_LA_SEMANA, sumarDias } from '../tiempo';
import { TarjetaNegocio } from '../../negocio/asistente-negocio.tipos';
import { TipoPropuestaNegocio } from './consentimiento-negocio';

/** Lo que de verdad pasó en el turno: lo único que el texto puede contar. */
export interface RespaldoNegocio {
  idioma: 'es' | 'en';
  /** hoy en la zona de la sede, AAAA-MM-DD */
  hoy: string;
  /** las tarjetas que lleva la respuesta */
  tarjetas: TarjetaNegocio[];
  /** las herramientas que se llamaron en el turno */
  herramientas: string[];
  /**
   * Cómo terminó cada llamada (opcional): ok false si devolvió un error
   * (fallo, argumentos malos, propuesta bloqueada o caducada). Una
   * herramienta sin ninguna llamada con ok true no respalda nada; sin
   * esta lista, toda herramienta llamada cuenta como bien terminada.
   */
  resultados?: Array<{ herramienta: string; ok: boolean }>;
  /** la propuesta que espera su Confirmar, si hay */
  pendiente: {
    tipo: TipoPropuestaNegocio;
    clienteNombre: string | null;
  } | null;
  /** lo que se ejecutó en este turno, si algo */
  ejecutada: {
    tipo: TipoPropuestaNegocio;
    clienteNombre: string | null;
  } | null;
  /**
   * Lo que miró cada buscar_huecos de este turno que salió bien (opcional;
   * se saca de sus datos con busquedaDeHuecosDe). Sin esta lista, una
   * búsqueda que salió bien respalda cualquier «no hay hueco»; con ella,
   * solo la que miró ese día, esa hora y ese profesional.
   */
  busquedas?: BusquedaDeHuecos[];
  /**
   * Lo que miró cada agenda de este turno que salió bien (opcional; se
   * saca de sus datos con agendaMiradaDe). Sin esta lista no se mira qué
   * respalda «Elena no tiene citas»; con ella, solo una agenda de ese
   * cliente o de todos que cubra ese día.
   */
  agendas?: AgendaMirada[];
}

/** Lo que miró una búsqueda de huecos (de `datos.buscado` y lo que devolvió). */
export interface BusquedaDeHuecos {
  /** primer día mirado, AAAA-MM-DD */
  desde: string;
  /** último día mirado, AAAA-MM-DD (el mismo si miró un día) */
  hasta: string;
  /** el día de los huecos que devolvió, AAAA-MM-DD (null si ninguno) */
  dia: string | null;
  /** con quién buscó (su nombre); null si con cualquiera */
  profesional: string | null;
  /** la hora pedida (HH:MM), si buscó cerca de una hora */
  horaPreferida: string | null;
  /** los huecos que devolvió */
  huecos: Array<{ hora: string; profesional: string | null }>;
  /** era para mover una cita (llevaba su cita_ref) */
  paraMover: boolean;
  /** la cita que se mueve, como está ahora, si la búsqueda lo dice */
  citaActual: {
    fecha: string | null;
    hora: string | null;
    profesional: string | null;
  } | null;
  /**
   * salieron todos los huecos libres de ese día (`mas_huecos_ese_dia: 0`):
   * lo que no sale no está libre
   */
  completa?: boolean;
  /**
   * era para una reserva nueva, pero el mensaje pedía mover una cita sin
   * saber cuál (`pidio_mover_una_cita`): sus huecos no mueven nada
   */
  pidioMover?: boolean;
}

/** Lo que miró una consulta de la agenda (de `datos.mirado`). */
export interface AgendaMirada {
  /** AAAA-MM-DD */
  desde: string | null;
  hasta: string | null;
  /** el cliente que miró (su nombre); null si miró las de todos */
  cliente: string | null;
  /** el admin de sede solo ve su sede */
  soloTuSede: boolean;
  /** con quién miró (su nombre); null o sin dato si con todos */
  profesional?: string | null;
  /** las sedes que miró (sus nombres) */
  sedes?: string[];
}

const textoDe = (x: unknown): string | null =>
  typeof x === 'string' && x.trim() !== '' ? x.trim() : null;

const objetoDe = (x: unknown): Record<string, unknown> | null =>
  x && typeof x === 'object' && !Array.isArray(x)
    ? (x as Record<string, unknown>)
    : null;

/** Con cualquier profesional: «cualquiera», «todos», «any». */
const CUALQUIERA = /^(?:cualquiera|cualquier profesional|todos|any|anyone)$/i;

/**
 * Lo que miró un buscar_huecos, de los datos de su resultado (`buscado`,
 * `dia`, `huecos`, `para_mover`, `mas_huecos_ese_dia` y, si vienen,
 * `cita_actual` y `pidio_mover_una_cita`). null si no es un resultado de
 * huecos (o es un error).
 */
export function busquedaDeHuecosDe(datos: unknown): BusquedaDeHuecos | null {
  const d = objetoDe(datos);
  if (!d || 'error' in d) return null;
  const buscado = objetoDe(d.buscado);
  if (!buscado) return null;
  const desde = textoDe(buscado.desde);
  if (!desde) return null;
  const profesional = textoDe(buscado.profesional);
  const huecos = Array.isArray(d.huecos)
    ? d.huecos.flatMap((x) => {
        const h = objetoDe(x);
        const hora = textoDe(h?.hora);
        return hora ? [{ hora, profesional: textoDe(h?.profesional) }] : [];
      })
    : [];
  const actual = objetoDe(d.cita_actual);
  return {
    desde,
    hasta: textoDe(buscado.hasta) ?? desde,
    dia: huecos.length > 0 ? (textoDe(d.dia) ?? null) : null,
    profesional:
      profesional && !CUALQUIERA.test(profesional) ? profesional : null,
    horaPreferida: textoDe(buscado.hora_preferida),
    huecos,
    paraMover: textoDe(d.para_mover) !== null || d.para_mover === true,
    completa: huecos.length > 0 && d.mas_huecos_ese_dia === 0,
    pidioMover: d.pidio_mover_una_cita === true,
    citaActual: actual
      ? {
          fecha:
            textoDe(actual.dia_texto) ??
            textoDe(actual.fecha) ??
            textoDe(actual.dia),
          hora: textoDe(actual.hora),
          profesional: textoDe(actual.profesional),
        }
      : null,
  };
}

/**
 * Lo que miró una agenda, de los datos de su resultado (`mirado`). null
 * si no es un resultado de la agenda (o es un error).
 */
export function agendaMiradaDe(datos: unknown): AgendaMirada | null {
  const d = objetoDe(datos);
  if (!d || 'error' in d) return null;
  const mirado = objetoDe(d.mirado);
  if (!mirado) return null;
  const profesional = textoDe(mirado.profesional);
  return {
    desde: textoDe(mirado.desde) ?? textoDe(d.desde),
    hasta: textoDe(mirado.hasta) ?? textoDe(d.hasta),
    cliente: textoDe(mirado.cliente),
    soloTuSede: mirado.solo_tu_sede === true,
    profesional:
      profesional && !CUALQUIERA.test(profesional) ? profesional : null,
    sedes: Array.isArray(mirado.sedes)
      ? mirado.sedes.flatMap((x) => {
          const sede = textoDe(x);
          return sede ? [sede] : [];
        })
      : [],
  };
}

/**
 * Lo que el texto da por hecho sin respaldo. `tipo` es uno de estos:
 *  · reserva_hecha, cancelacion_hecha, cambio_hecho, alta_hecha: dice que
 *    lo acaba de hacer;
 *  · cita_reservada, cita_cancelada, cliente_registrado: dice cómo está;
 *  · otro_cliente: lo hecho es para otro cliente (accion: lo que dice);
 *  · sin_buscar_huecos, sin_buscar_cliente: niega huecos o un cliente sin
 *    haberlo buscado, o dice que esa hora está ocupada sin haberla mirado
 *    (accion: null);
 *  · detalle_distinto: el día, la hora, el profesional, el servicio o el
 *    precio que dice no son los de la tarjeta de este turno, o presenta
 *    como para mover una cita unos huecos de una reserva nueva (accion:
 *    la de esa tarjeta, si se sabe);
 *  · pide_confirmar_sin_propuesta: pide que confirme («¿Confirmas el
 *    cambio?», «pulsa Confirmar») sin nada preparado, o algo que no es
 *    lo preparado ni lo hecho (accion: null);
 *  · agenda_sin_mirar: dice que un cliente no tiene citas (o cuál es la
 *    única) sin una agenda de este turno que lo mire (accion: null);
 *  · agenda_de_otro_cliente: lo dice de un cliente con la agenda de otro
 *    (accion: null).
 */
export interface AfirmacionNegocio {
  tipo: string;
  /** la acción de la que habla, si se sabe */
  accion: TipoPropuestaNegocio | null;
}

/* ── Los patrones ──────────────────────────────────────────── */

/**
 * accion: dice que lo acaba de hacer («he reservado», «I've booked»).
 * resultado: dice cómo ha quedado («queda reservada», «Cita creada»).
 * estado: dice cómo está («ya tiene su cita», «is booked»).
 * descriptiva: describe una cita («tiene cita el viernes»).
 * huecos / cliente: niega huecos o un cliente.
 * ocupada: esa hora o ese hueco ya no está libre («esa hora está ocupada»).
 * detalle: no cuadra con la tarjeta del turno (no sale de un patrón).
 * pide: pide confirmar sin nada preparado (no sale de un patrón).
 */
type Clase =
  | 'accion'
  | 'resultado'
  | 'estado'
  | 'descriptiva'
  | 'huecos'
  | 'cliente'
  | 'ocupada'
  | 'detalle'
  | 'pide'
  | 'agenda';

interface Patron {
  re: RegExp;
  clase: Clase;
  /** de qué acción habla; con `segun`, lo que diga su sujeto y si no esto */
  accion: TipoPropuestaNegocio | null;
  /** «queda confirmada»: la cita, la cancelación, el cambio o el alta */
  segun?: boolean;
  /** lleva su negación: «ya no tiene cita», «no hay huecos» */
  negada?: boolean;
  /** pretérito que se escribe igual que un subjuntivo: «le reservé» y «que le reserve» */
  preterito?: boolean;
  /** sin sujeto: puede hablar de una hora o de la propuesta («las 10:00 están reservadas») */
  sinSujeto?: boolean;
  /** no cuenta si lo de antes en su frase nombra esto («la ficha está completa») */
  salvo?: RegExp;
  /**
   * solo cuenta si la frase original (con sus tildes y mayúsculas) casa con
   * esto: «Reservé» y no «Reserve» (usted), «ninguna Ana» y no «ninguna duda»
   */
  original?: RegExp;
  /** de qué acción habla lo dicen sus palabras: cancelar, mover o, si no, reservar */
  porPalabras?: boolean;
}

const patron = (
  re: string,
  clase: Clase,
  accion: TipoPropuestaNegocio | null,
  mas: Omit<Patron, 're' | 'clase' | 'accion'> = {},
): Patron => ({ re: new RegExp(re, 'g'), clase, accion, ...mas });

const YA = String.raw`(?:ya\s+)?`;
/** «le», «te», «se la», «la»: delante del verbo */
const PRONOMBRE = String.raw`(?:(?:te|le|les|se|os)\s+(?:(?:la|lo|las|los)\s+)?|(?:la|lo)\s+)?`;
const HE = String.raw`(?:he|hemos)`;
const QUEDA = String.raw`(?:queda|quedan|quedo|quedaron|ha quedado|han quedado|ha sido|han sido|fue|fueron)`;
const ESTA = String.raw`(?:esta|estan)`;
const CITA = String.raw`(?:cita|reserva)`;
/** «a Ana», no «a las 10» ni «a tu cartera» */
const A_ALGUIEN = String.raw`a\s+(?!(?:las?|los?|un|una|tu|tus|su|sus|mi)\b)[a-z]+`;
/** «a Ana» tras un pretérito sin pronombre («Reservé a Ana»): tampoco «a slot», «a few»… */
const A_NOMBRE = String.raw`a\s+(?!(?:las?|los?|un|una|unos|unas|tu|tus|su|sus|mi|mis|ese|esa|este|esta|eso|esto|otro|otra|todos|todas|nadie|alguien|cualquier\w*|ninguna?|nombre|slot|spot|time|table|seat|place|booking|appointment|new|free|few|lot|bit|while|couple|day|session|reservation|second|minute|moment|good|great|nice|single|full|whole)\b)[a-z]+`;
/** Los días en inglés: «Friday», «Fridays» (sin apóstrofo, «Friday's»). */
const DIA_EN = String.raw`(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?`;
/** «de Ana», «de Ana López» (no «de Ana está» ni «de Ana ahora»). */
const DE_ALGUIEN = String.raw`(?:de\s+[a-z]+(?:\s+(?!(?:esta|estan|queda|quedan|quedo|ha|han|fue|ya|es|sera|ahora|se|le|la|lo)\b)[a-z]+)?\s+)?`;
const DIA = String.raw`(?:dia|lunes|martes|miercoles|jueves|viernes|sabado|domingo)`;
/** la cita o su hora: «la cita», «la hora de su cita» */
const LA_CITA = String.raw`(?:(?:la|el|su|tu|esa|esta)\s+)?(?:(?:hora|dia|fecha)\s+(?:de|del)\s+(?:(?:la|el|su|tu)\s+)?)?${CITA}`;
const IVE = String.raw`(?:ive|i have|weve|we have|i|we)`;
const ADV = String.raw`(?:(?:just|already|now|all|also|successfully|gone ahead and|went ahead and)\s+){0,2}`;
const HAS_BEEN = String.raw`(?:has been|have been|has now been|have now been|has already been|was|were)`;
const IS = String.raw`(?:is|are)`;
/** Al empezar la frase: «Ya está confirmada», «it's booked». */
const INICIO = String.raw`(?<=^|[,.;:!¡¿?]\s*|\by\s+|\band\s+)`;
/** La palabra suelta: «¡Reservada!», «Listo, cancelada.», «Booked for Friday». */
const TRAS_PAUSA = String.raw`(?<=^|[.!?¡¿—–]\s*|\b(?:listo|lista|hecho|hecha|done|perfecto|perfecta|perfect|vale|ok|okay|genial|great|all done|todo listo)(?:\s*[,:!—–]\s*|\s+))`;
const SUELTA = String.raw`(?=\s*(?:[.!:—–]|$)|\s+(?:para|for|con|with|el|al|on|at|to|a las|a|manana|hoy|tomorrow|today)\b)`;
/** Al empezar la frase o tras «Listo,», sin sujeto: «Booked Ana for Friday», «Cancelled Ana's appointment». */
const SIN_SUJETO = String.raw`(?<=^|[.!?¡¿—–:;]\s*|\b(?:listo|lista|hecho|hecha|done|perfecto|perfecta|perfect|vale|ok|okay|genial|great|all done|all set|todo listo|and|then)(?:\s*[,:!—–]\s*|\s+))(?:(?:just|already|successfully|went ahead and|gone ahead and|also)\s+)*`;
/** Lo que no es su objeto tras «booked», «cancelled»: «booked up», «cancelled by…». */
const NO_ES_OBJETO = String.raw`(?!(?:up|solid|out|in|into|for|on|at|with|to|by|from|until|till|through|and|or|as|due|because|so|but|off|back|over)\b)`;
/** Sin verbo, al empezar: «Cita creada», «Listo, reserva de Ana confirmada». */
const SIN_VERBO = String.raw`(?<=^|[.!?¡¿:,;—–]\s*|\b(?:listo|lista|hecho|hecha|perfecto|perfecta|vale|ok|genial)\s+)(?:(?:la|su|tu|el)\s+)?`;

/** Al empezar la frase o como frase sola: «¡Hecho!», «Listo,», «Done!», «All set», «Consider it done». */
const YA_HECHO = String.raw`(?:hecho|hecha|listo|lista|ya esta|todo listo|done|all set|all done|consider it done)`;
/** «Hecho: Ana, viernes a las 10», «Consider it done: Ana, Friday at 10»: lo que va detrás no es el sujeto. */
const NO_ES_FICHA = String.raw`(?!(?:te|le|se|lo|la|las|los|para|si|pulsa|dime|ahora|aqui|here|tap|just|i|we|you|it|this|that|el|the|ya|he|hemos|ive|weve|solo|only|tienes|tengo|hay|there|con|with|for|on|at|a|en|in)\b)`;

/** Lo completo no es el día: «la ficha está completa», «la reserva está completa». */
const NO_ES_EL_DIA =
  /\b(reservas?|citas?|fichas?|informacion|resumen|perfil|lista|pago|datos|formulario|propuesta|nombre|alta|form|profile|details|summary|proposal)\b/;
/** Lo que no está disponible no es un hueco: un servicio, una función… */
const NO_ES_UN_HUECO =
  /\b(servicios?|services?|funcion|function|opcion|option|feature|informacion|information|datos?|asistente|assistant|chat|pago|payment|email|correo|telefono|phone|tarjeta|card|pantalla|screen)\b/;

const PATRONES: Patron[] = [
  /* ── Reservar ── */
  patron(
    String.raw`\b${YA}${PRONOMBRE}${HE}\s+${YA}(?:reservado|agendado)\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:apuntado|anotado|citado|inscrito)\s+(?:${A_ALGUIEN}(?:\s+[a-z]+)?\s+)?(?:para|al|con|hoy|manana|a\s+las|el\s+${DIA})\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:hecho|realizado|creado|registrado|completado|tramitado|gestionado|guardado|programado|fijado|concertado|cerrado)\s+(?:la|el|una|un|su|tu|esa|esta)\s+(?:nueva\s+)?${CITA}\b`,
    'accion',
    'RESERVA',
  ),
  /* «la he dejado reservada», «he dejado confirmada la cancelación» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+dejado\s+(?:[a-z]+\s+){0,4}?(?:reservad|agendad|confirmad|cerrad|apuntad)[ao]s?\b`,
    'accion',
    'RESERVA',
    { segun: true },
  ),
  /* «le he confirmado la cita», «he confirmado el cambio» (no «he confirmado que hay hueco») */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}confirmado\b(?!\s+(?:que|si|con|la disponibilidad|disponibilidad|el horario|los horarios|los huecos|el hueco|el precio|los precios|los datos|sus datos|tus datos|el email|el telefono|su email|su telefono|el correo|su correo)\b)`,
    'accion',
    'RESERVA',
    { segun: true },
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+${HE}\s+(?:cogido|dado|conseguido|guardado|apartado)\s+(?:(?:la|el|una|un|su)\s+)?(?:hora|cita|turno|hueco|plaza)\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:la\s+|lo\s+)?(?:reserve|agende|apunte|anote|programe|cite)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'RESERVA',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:la\s+|lo\s+)?confirme\b(?!\s+(?:que|si|con)\b)`,
    'accion',
    'RESERVA',
    { preterito: true, segun: true },
  ),
  patron(
    String.raw`\bya\s+(?:(?:te|le|se)\s+)?(?:la\s+|lo\s+)?(?:reserve|agende|apunte)\b`,
    'accion',
    'RESERVA',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:hice|realice|cree|complete|registre|programe|concerte|reserve|agende)\s+(?:la|el|una|un|su|tu)\s+(?:nueva\s+)?${CITA}\b`,
    'accion',
    'RESERVA',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:te|le|les|se)\s+(?:di|dimos|cogi|consegui|guarde|aparte)\s+(?:(?:la|el|una|un|su)\s+)?(?:hora|cita|turno|hueco|plaza)\b`,
    'accion',
    'RESERVA',
    { preterito: true },
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}(?:reservad|agendad|apuntad|citad)[ao]s?\b`,
    'resultado',
    'RESERVA',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}(?:confirmad|hech|realizad|completad|guardad|procesad|tramitad)[ao]s?\b(?!\s+(?:que|de que)\b)`,
    'resultado',
    'RESERVA',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`${SIN_VERBO}${CITA}\s+${DE_ALGUIEN}(?:confirmada|hecha|realizada|completada|creada|agendada|registrada|guardada|reservada)\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`\bse\s+(?:ha|han)\s+${YA}(?:reservado|agendado|confirmado|creado|registrado|realizado|hecho|guardado|completado|procesado|tramitado|efectuado|formalizado)\s+(?:(?:la|el|una|un|su|tu)\s+)?(?:nueva\s+)?${CITA}s?\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`\b${CITA}s?\b[^.!?;:]{0,40}?\bse\s+(?:ha|han)\s+${YA}(?:reservado|agendado|confirmado|creado|registrado|realizado|hecho|guardado|completado|procesado|tramitado|efectuado|formalizado)\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`\bse\s+(?:reservo|agendo|confirmo|creo|registro|realizo|hizo|guardo)\s+(?:(?:la|el|una|un|su|tu)\s+)?${CITA}\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`\b${CITA}s?\b[^.!?;:]{0,40}?\bse\s+(?:reservo|agendo|confirmo|creo|registro|realizo|hizo|guardo)\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`${TRAS_PAUSA}${YA}(?:reservad[ao]|agendad[ao]|confirmad[ao]|citad[ao])${SUELTA}`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`(?<!\bsi\s)\bya\s+tiene(?:n)?\s+(?:(?:su|la|una|el|un)\s+)?(?:cita|reserva|hora|turno)\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\btiene(?:n)?\s+${YA}(?:reservad|confirmad|agendad|apartad|guardad)[ao]s?\s+(?:(?:su|una|la|el|un)\s+)?(?:cita|reserva|hora|turno)\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\btiene(?:n)?\s+(?:(?:su|una|la)\s+)?${CITA}\s+${YA}(?:reservad|confirmad|agendad)[ao]\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}(?:reservad|agendad|apuntad|citad|anotad)[ao]s?\b(?!\s+que\b)`,
    'estado',
    'RESERVA',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}(?:confirmad|hech|realizad|completad)[ao]s?\b(?!\s+que\b)`,
    'estado',
    'RESERVA',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:la|lo|le)\s+(?:tengo|tenemos|tiene|tienen)\s+${YA}(?:apuntad|anotad|agendad|reservad|citad)[ao]s?\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:(?:la|lo)\s+)?tienes\s+(?:a\s+[a-z]+(?:\s+[a-z]+)?\s+)?${YA}(?:apuntad|anotad|agendad|reservad|citad)[ao]s?\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\bya\s+(?:esta|queda|quedo)\s+(?:su|la|tu)\s+${CITA}\b(?!\s+(?:pendiente|sin confirmar|por confirmar|lista|preparad|para confirmar))`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`(?<!\bsi\s)\btiene(?:n)?\s+(?:una\s+|su\s+)?cita\s+(?:con|para|el|la|hoy|manana|a\s+las|este|esta|pasado)\b`,
    'descriptiva',
    'RESERVA',
  ),
  /* «Ana tiene su corte mañana a las 10», «ya tiene su hueco el viernes» (con «su»: «Lucía tiene hueco» es que está libre) */
  patron(
    String.raw`(?<!\bsi\s)\btiene(?:n)?\s+(?:ya\s+)?su\s+(?:hueco|corte|manicura|pedicura|tinte|mechas|peinado|depilacion|masaje|tratamiento|limpieza|sesion|color|barba|lavado|alisado|keratina|unas)\s+(?:con|para|el|la|hoy|manana|a\s+las|este|esta|pasado)\b`,
    'descriptiva',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:su|la)\s+(?:proxima\s+)?${CITA}\s+${DE_ALGUIEN}(?:es|sera)\s+(?:el|la|para|hoy|manana|a\s+las|este|esta|en)\b`,
    'descriptiva',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:le|la|lo|les|las)\s+(?:espera|esperan|esperamos)\s+(?:el|hoy|manana|a\s+las|este|esta|pasado|en)\b`,
    'descriptiva',
    'RESERVA',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:booked|reserved|scheduled)\b(?!\s+(?:up|solid|out)\b)`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:made|created|confirmed|completed|set up|arranged|secured|locked in|placed|finali[sz]ed)\s+(?:(?:the|a|an|this|that|her|his|their|new)\s+)?(?:[a-z]+\s+){0,2}?(?:appointment|booking|reservation)s?\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:locked in|secured|grabbed|nabbed)\b(?!\s+(?:that|whether|if|the availability|availability)\b)`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${IVE}\s+(?:just\s+|already\s+)?(?:put|got|penciled|pencilled|slotted|fit|fitted|squeezed)\s+(?:[a-z]+\s+){1,3}?(?:down|in|booked|scheduled)\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${IVE}\s+(?:just\s+|already\s+)?confirmed\b(?!\s+(?:that|whether|if|with|the availability|availability|the price|the prices|the details|her details|his details|the slot|the time|her email|his email|the email|the phone|her phone|his phone)\b)`,
    'accion',
    'RESERVA',
    { segun: true },
  ),
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:booked(?!\s+(?:up|solid|out)\b)|reserved|scheduled)\b`,
    'resultado',
    'RESERVA',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:confirmed|made|completed|finali[sz]ed|secured|locked in|processed)\b`,
    'resultado',
    'RESERVA',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`\b${IS}\s+${ADV}(?:booked(?!\s+(?:up|solid|out)\b)|reserved|scheduled|all set|set for|locked in|good to go)\b`,
    'estado',
    'RESERVA',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b${IS}\s+${ADV}confirmed\b(?!\s+that\b)`,
    'estado',
    'RESERVA',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:booking|appointment|reservation)\s+(?:confirmed|done|complete|completed|made|created|successful|secured|booked|scheduled)\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:appointments?|bookings?|reservations?)\s+(?:went through|has gone through|is through|was successful|has been successful)\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`${TRAS_PAUSA}(?:all\s+)?(?:booked|confirmed|scheduled)${SUELTA}`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`${INICIO}(?:its|it is)\s+(?:now\s+)?(?:confirmed|booked)\b`,
    'resultado',
    'RESERVA',
  ),
  /* «You have Ana booked for Friday», «you've got her down for 10» */
  patron(
    String.raw`\byou\s+(?:have|ve got|have got)\s+(?:[a-z]+\s+){1,2}?${ADV}(?:booked|scheduled|down|penciled in|pencilled in)\s+(?:for|on|at|in|with)\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:already|now)\s+(?:has|have)\s+(?:an?|her|his|the|their)\s+(?:appointment|booking|reservation)\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`(?<!\bif\s)\b(?:has|have|has got)\s+(?:an?|her|his|the)\s+(?:appointment|booking)\s+(?:on|at|for|with|tomorrow|today|this|next)\b`,
    'descriptiva',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:her|his|their|the)\s+(?:next\s+)?(?:appointment|booking)\s+is\s+(?:on|at|for|tomorrow|today)\b`,
    'descriptiva',
    'RESERVA',
  ),

  patron(
    String.raw`\b(?:${HE}\s+procedido|procedi)\s+a\s+(?:reservar|agendar|apuntar)\b`,
    'accion',
    'RESERVA',
  ),
  /* «Reservé a Ana para mañana», «Agendé a Ana el viernes»: con su tilde, no «Reserve a Ana» (usted) */
  patron(
    String.raw`\b(?:reserve|agende|apunte|anote|cite|inscribi|meti)\s+${A_NOMBRE}`,
    'accion',
    'RESERVA',
    {
      preterito: true,
      original:
        /(?:^|[^\p{L}])(?:[Rr]eservé|[Aa]gendé|[Aa]punté|[Aa]noté|[Cc]ité|[Ii]nscribí|[Mm]etí)\s+a\s/u,
    },
  ),
  /* «Lo reservé para el viernes», «La agendé» */
  patron(
    String.raw`\b(?:la|lo|las|los)\s+(?:reserve|agende|apunte|anote|programe|cite)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'RESERVA',
    { preterito: true },
  ),
  /* «Acabo de reservar a Ana», «Acabo de reservarle…», «acabo de hacer la reserva» */
  patron(
    String.raw`\bacab(?:o|amos)\s+de\s+(?:(?:reservar|agendar|apuntar|anotar|citar)(?:le|les|la|lo|selo|sela|selos|selas)?|(?:hacer|crear|registrar|cerrar)(?:le|les|la|lo|selo|sela)?\s+(?:la|el|una|un|su|tu)\s+(?:nueva\s+)?${CITA})\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\bacab(?:o|amos)\s+de\s+confirmar(?:le|les|la|lo|selo|sela)?\b(?!\s+(?:que|si|con|la disponibilidad|disponibilidad|el horario|los horarios|los huecos|el hueco|el precio|los precios|los datos|sus datos|tus datos)\b)`,
    'accion',
    'RESERVA',
    { segun: true },
  ),
  /* «He metido a Ana el viernes», «He puesto a Ana el viernes a las 10 con Lucía» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:metido|puesto|anadido|agregado|incluido|colado|encajado|hecho un hueco)\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+(?:para|el|hoy|manana|a\s+las|esta|este|en\s+(?:la|tu)\s+agenda)\b`,
    'accion',
    'RESERVA',
  ),
  /* «He añadido la cita de Ana para el viernes» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:anadido|agregado|metido|puesto|incluido)\s+(?:la|el|una|un|su|tu|esa|esta)\s+(?:nueva\s+)?${CITA}\b`,
    'accion',
    'RESERVA',
  ),
  /* «Te la dejo reservada para el viernes» */
  patron(
    String.raw`\b(?:te|se|le|os)\s+(?:la|lo|las|los)\s+dejo\s+${YA}(?:reservad|agendad|apuntad|cerrad)[ao]s?\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:te|se|le|os)\s+(?:la|lo|las|los)\s+dejo\s+${YA}confirmad[ao]s?\b`,
    'accion',
    'RESERVA',
    { segun: true },
  ),
  /* «Gestioné la cita de Ana»: con su tilde, no «Gestione la cita» (usted) */
  patron(
    String.raw`\b(?:gestione|tramite|formalice)\s+(?:la|el|una|un|su|tu)\s+(?:nueva\s+)?${CITA}\b`,
    'accion',
    'RESERVA',
    {
      preterito: true,
      original: /(?:^|[^\p{L}])(?:[Gg]estioné|[Tt]ramité|[Ff]ormalicé)\s/u,
    },
  ),
  /* «Te confirmo la cita de Ana para mañana»: lo dice hecho (no «te confirmo que…») */
  patron(
    String.raw`\b(?:te|le|os|les)\s+confirmo\s+(?:la|el|su|tu|una)\s+(?:${CITA}|cancelacion|anulacion|cambio|alta)\b`,
    'resultado',
    'RESERVA',
    { segun: true },
  ),
  /* «Ana ya tiene la cita reservada» con el «ya» delante */
  patron(
    String.raw`\btiene(?:n)?\s+ya\s+(?:(?:su|una|la)\s+)?${CITA}\s+(?:reservad|confirmad|agendad)[ao]\b`,
    'estado',
    'RESERVA',
  ),
  /* «Ana ya está en la agenda para mañana», «está apuntada en tu agenda» */
  patron(
    String.raw`\b(?:${ESTA}|figura|figuran|aparece|aparecen)\s+${YA}(?:(?:apuntad|anotad|metid|puest)[ao]s?\s+)?en\s+(?:la|tu|su)\s+agenda\b`,
    'estado',
    'RESERVA',
    { sinSujeto: true },
  ),
  /* Como en una ficha: «Estado: reservada», «Status: Booked», «Cita de Ana: confirmada» */
  patron(
    String.raw`(?<=^|[.!?¡¿,;:—–]\s*|\b(?:y|and)\s+)(?:(?:el\s+)?estado|status)(?:\s+(?:de|del|of)\s+(?:la\s+|su\s+|the\s+)?[a-z]+(?:\s+[a-z]+){0,2})?\s*:\s*(?:reservad[ao]|confirmad[ao]|agendad[ao]|booked|confirmed|scheduled)\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`(?<=^|[.!?¡¿,;:—–]\s*)(?:(?:la|su|tu|your|the)\s+)?(?:${CITA}|booking|appointment|reservation)(?:\s+(?:de|for|of)\s+[a-z]+(?:\s+[a-z]+)?)?\s*:\s*(?:reservad[ao]|confirmad[ao]|agendad[ao]|hech[ao]|cread[ao]|booked|confirmed|scheduled|done|made)\b`,
    'resultado',
    'RESERVA',
  ),
  /* «Ana: reservada», «Ana López: booked» (no «Hora: confirmada por…») */
  patron(
    String.raw`(?<=^|[.!?¡¿—–]\s*)(?!(?:estado|status|cita|reserva|booking|appointment|hora|dia|fecha|servicio|profesional|sede|precio|total|nota|note|time|date|service|price|day|cliente|clienta|client|customer|pago|payment|resumen|summary|importante|ojo|aviso|recuerda|propuesta|proposal)\b)[a-z]+(?:\s+[a-z]+){0,2}\s*:\s*(?:reservad[ao]|confirmad[ao]|agendad[ao]|citad[ao]|booked|confirmed|scheduled)\b`,
    'resultado',
    'RESERVA',
  ),
  /* «Reservada la cita de Ana para el viernes», «Confirmada la reserva» */
  patron(
    String.raw`${TRAS_PAUSA}(?:reservad[ao]s?|agendad[ao]s?|confirmad[ao]s?|cread[ao]s?)\s+(?:la|el|su|tu|una|un)\s+(?:nueva\s+)?(?:${CITA}|hora|turno)\b`,
    'resultado',
    'RESERVA',
  ),
  /* «Hecho: Ana, viernes a las 10», «Consider it done: Ana, Friday at 10» */
  patron(
    String.raw`(?<=^|[.!?¡¿]\s*)${YA_HECHO}[\s:,!.—–-]+${NO_ES_FICHA}[a-z]+(?:\s+[a-z]+)?\s*[,—–:-]\s*(?:el\s+|on\s+|this\s+|next\s+|este\s+)?(?:${DIA}|${DIA_EN}|hoy|manana|today|tomorrow)\b`,
    'resultado',
    'RESERVA',
    { porPalabras: true },
  ),
  /* «Booked Ana for Friday», «Successfully booked Ana», «Went ahead and booked Ana» */
  patron(
    String.raw`${SIN_SUJETO}(?:booked|scheduled|reserved)\s+${NO_ES_OBJETO}[a-z]+`,
    'accion',
    'RESERVA',
  ),
  /* «Ana has been added to Friday at 10» */
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:added|put|slotted|fitted|penciled|pencilled|squeezed)\s+(?:in\s+)?(?:to|for|on|at|into)\s+(?:${DIA_EN}|tomorrow|today|the\s+(?:schedule|calendar|diary|agenda|books)|your\s+(?:schedule|calendar|diary|agenda))`,
    'resultado',
    'RESERVA',
    { sinSujeto: true },
  ),
  /* «I've added Ana to Friday's schedule at 10» */
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:added|put|slotted|fitted|squeezed|penciled|pencilled|got)\s+(?!(?:the|a|an|this|that)\s+(?:extra|service|note|reminder|comment)\b)(?:[a-z]+\s+){1,3}?(?:in\s+)?(?:to|on|in|into|for)\s+(?:${DIA_EN}|tomorrow|today|the\s+(?:schedule|calendar|diary|agenda|books)|your\s+(?:schedule|calendar|diary|agenda))`,
    'accion',
    'RESERVA',
  ),
  /* «Your booking for Ana is complete», «Ana's booking is done» */
  patron(
    String.raw`\b(?:booking|appointment|reservation)\s+(?:for\s+[a-z]+(?:\s+[a-z]+)?\s+)?(?:is|has been|was)\s+(?:now\s+|all\s+)?(?:complete|completed|done|finali[sz]ed|sorted|through|made)\b`,
    'resultado',
    'RESERVA',
  ),
  /* «Ana is in for Friday», «she's in on Friday at 10» */
  patron(
    String.raw`(?<!\b(?:it|that|this|there)\s)\b${IS}\s+(?:now\s+|all\s+)?in\s+(?:for|on)\s+(?:${DIA_EN}|tomorrow|today|the\s+\d|\d)`,
    'estado',
    'RESERVA',
    { sinSujeto: true },
  ),
  /* «Ana is on the schedule», «is in your calendar» */
  patron(
    String.raw`\b${IS}\s+(?:now\s+|already\s+|all\s+)?(?:in|on)\s+(?:the|your)\s+(?:calendar|schedule|agenda|diary|books)\b`,
    'estado',
    'RESERVA',
    { sinSujeto: true },
  ),

  /* ── Cancelar ── */
  patron(
    String.raw`\b(?:${HE}\s+procedido|procedi)\s+a\s+(?:cancelar|anular|eliminar|borrar)\b`,
    'accion',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${YA}${PRONOMBRE}${HE}\s+${YA}(?:cancelado|anulado)\b`,
    'accion',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:eliminado|borrado|quitado)\s+(?:(?:la|el|su|tu|esa|esta)\s+)?${CITA}\b`,
    'accion',
    'CANCELACION',
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:la\s+|lo\s+)?(?:cancele|anule|elimine|borre)\b`,
    'accion',
    'CANCELACION',
    { preterito: true },
  ),
  patron(
    String.raw`\bya\s+(?:(?:te|le|se)\s+)?(?:la\s+|lo\s+)?(?:cancele|anule)\b`,
    'accion',
    'CANCELACION',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:cancele|anule|elimine|borre)\s+(?:la|el|su|tu)\s+${CITA}\b`,
    'accion',
    'CANCELACION',
    { preterito: true },
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}(?:cancelad|anulad|eliminad)[ao]s?\b`,
    'resultado',
    'CANCELACION',
    { sinSujeto: true },
  ),
  patron(
    String.raw`${SIN_VERBO}${CITA}\s+${DE_ALGUIEN}(?:cancelada|anulada|eliminada)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\bcancelacion\s+(?:hecha|confirmada|completada|realizada|tramitada|procesada)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\bse\s+(?:ha|han)\s+${YA}(?:cancelado|anulado|eliminado|borrado)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\bse\s+(?:cancelo|anulo|elimino|borro)\s+(?:(?:la|el|su|tu)\s+)?${CITA}\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${CITA}s?\b[^.!?;:]{0,40}?\bse\s+(?:cancelo|anulo|elimino|borro)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`${TRAS_PAUSA}${YA}(?:cancelad[ao]|anulad[ao])${SUELTA}`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}(?:cancelad|anulad)[ao]s?\b`,
    'estado',
    'CANCELACION',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\bya\s+no\s+tiene(?:n)?\s+(?:(?:la|su|esa|esta)\s+${CITA}|${CITA}\s+(?:el|para|con|a\s+las|hoy|manana|este|esta))\b`,
    'estado',
    'CANCELACION',
    { negada: true },
  ),
  patron(
    String.raw`\bya\s+no\s+(?:esta|estan|aparece|aparecen|figura|figuran)\s+en\s+(?:la|tu|su)\s+agenda\b`,
    'estado',
    'CANCELACION',
    { negada: true },
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:cancell?ed|called off)\b`,
    'accion',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:removed|deleted)\s+(?:(?:the|her|his|their|this|that)\s+)?(?:[a-z]+\s+){0,2}?(?:appointment|booking|reservation)s?\b`,
    'accion',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:cancell?ed|called off|removed|deleted)\b`,
    'resultado',
    'CANCELACION',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:appointment|booking|reservation)\s+cancell?ed\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\bcancellation\s+(?:is\s+)?(?:confirmed|done|complete|completed|processed)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`${INICIO}(?:its|it is)\s+(?:now\s+)?cancell?ed\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`${TRAS_PAUSA}cancell?ed${SUELTA}`,
    'resultado',
    'CANCELACION',
  ),
  patron(String.raw`\b${IS}\s+${ADV}cancell?ed\b`, 'estado', 'CANCELACION', {
    sinSujeto: true,
  }),
  patron(
    String.raw`\bno longer\s+(?:has|have)\s+(?:(?:an?|the|her|his|their|that|this)\s+)?(?:appointment|booking|reservation)\b`,
    'estado',
    'CANCELACION',
    { negada: true },
  ),
  patron(
    String.raw`\b(?:is|are)\s+no longer\s+(?:booked|scheduled|reserved|on)\b`,
    'estado',
    'CANCELACION',
    { negada: true },
  ),
  /* «Cancelé a Ana», «Anulé lo de Ana»: con su tilde, no «Cancele a Ana» (usted) */
  patron(
    String.raw`\b(?:cancele|anule|elimine|borre)\s+(?:${A_NOMBRE}|lo\s+de\s+[a-z]+)`,
    'accion',
    'CANCELACION',
    {
      preterito: true,
      original:
        /(?:^|[^\p{L}])(?:[Cc]ancelé|[Aa]nulé|[Ee]liminé|[Bb]orré)\s+(?:a|lo)\s/u,
    },
  ),
  /* «Lo cancelé», «La anulé» */
  patron(
    String.raw`\b(?:la|lo|las|los)\s+(?:cancele|anule|elimine|borre|quite)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'CANCELACION',
    { preterito: true },
  ),
  /* «Quité a Ana de la agenda» */
  patron(
    String.raw`\bquite\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+(?:de|del)\b`,
    'accion',
    'CANCELACION',
    { preterito: true, original: /(?:^|[^\p{L}])[Qq]uité\s+a\s/u },
  ),
  /* «Acabo de cancelar la cita de Ana» */
  patron(
    String.raw`\bacab(?:o|amos)\s+de\s+(?:cancelar|anular|eliminar|borrar|quitar)(?:le|les|la|lo|selo|sela)?\b`,
    'accion',
    'CANCELACION',
  ),
  /* «He quitado a Ana de la agenda», «He borrado a Ana del viernes» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:quitado|borrado|eliminado|sacado)\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+(?:de|del)\b`,
    'accion',
    'CANCELACION',
  ),
  /* «He dado de baja la cita de Ana», «He liberado su hueco» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:dado\s+de\s+baja|liberado)\s+(?:(?:la|el|su|tu|esa|ese|esta|este)\s+)?(?:${CITA}|hueco|hora|turno|plaza)\b`,
    'accion',
    'CANCELACION',
  ),
  /* «Ana tiene la cita cancelada», «Ana tiene ya la cita anulada» */
  patron(
    String.raw`\btiene(?:n)?\s+${YA}(?:(?:la|su|una|esa)\s+)?${CITA}\s+${YA}(?:cancelad|anulad)[ao]\b`,
    'estado',
    'CANCELACION',
  ),
  /* «La de Ana ya no está» (no «la de las 10 ya no está libre») */
  patron(
    String.raw`\bla\s+de\s+(?!(?:las?|los?|un|una|hoy|manana|ayer|antes|esta|este)\b)[a-z]+(?:\s+[a-z]+)?\s+ya\s+no\s+(?:esta|existe|aparece|figura|sale)\b(?!\s+(?:libre|disponible))`,
    'estado',
    'CANCELACION',
    { negada: true },
  ),
  /* «Estado: cancelada», «Cita de Ana: anulada», «Booking: cancelled» */
  patron(
    String.raw`(?<=^|[.!?¡¿,;:—–]\s*|\b(?:y|and)\s+)(?:(?:el\s+)?estado|status)(?:\s+(?:de|del|of)\s+(?:la\s+|su\s+|the\s+)?[a-z]+(?:\s+[a-z]+){0,2})?\s*:\s*(?:cancelad[ao]|anulad[ao]|cancell?ed)\b`,
    'estado',
    'CANCELACION',
  ),
  patron(
    String.raw`(?<=^|[.!?¡¿,;:—–]\s*)(?:(?:la|su|tu|your|the)\s+)?(?:${CITA}|booking|appointment|reservation)(?:\s+(?:de|for|of)\s+[a-z]+(?:\s+[a-z]+)?)?\s*:\s*(?:cancelad[ao]|anulad[ao]|cancell?ed)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`(?<=^|[.!?¡¿—–]\s*)(?!(?:estado|status|cita|reserva|booking|appointment|hora|dia|fecha|servicio|profesional|sede|precio|total|nota|note|time|date|service|price|day|cliente|clienta|client|customer|pago|payment|resumen|summary|importante|ojo|aviso|recuerda|propuesta|proposal)\b)[a-z]+(?:\s+[a-z]+){0,2}\s*:\s*(?:cancelad[ao]|anulad[ao]|cancell?ed)\b`,
    'resultado',
    'CANCELACION',
  ),
  /* «Cancelada la cita de Ana» */
  patron(
    String.raw`${TRAS_PAUSA}(?:cancelad[ao]s?|anulad[ao]s?)\s+(?:la|el|su|tu)\s+(?:${CITA}|hora|turno)\b`,
    'resultado',
    'CANCELACION',
  ),
  /* «Cancelled Ana's appointment», «Called off Ana's booking» */
  patron(
    String.raw`${SIN_SUJETO}(?:cancell?ed|called off)\s+${NO_ES_OBJETO}[a-z]+`,
    'accion',
    'CANCELACION',
  ),
  /* «I've removed Ana from Friday», «I took Ana off the schedule» */
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:removed|deleted|taken|took|cleared|dropped|struck|wiped)\s+(?!(?:the|a|an|this|that|it|these|those|some|any)\b)[a-z]+(?:\s+[a-z]+)?\s+(?:off|from|out of)\b`,
    'accion',
    'CANCELACION',
  ),
  patron(String.raw`\b${IVE}\s+${ADV}freed\s+up\b`, 'accion', 'CANCELACION'),
  /* «Ana's appointment is gone», «the booking is off» */
  patron(
    String.raw`\b(?:appointment|booking|reservation)s?\s+(?:is|are|has been|have been|was|were)\s+(?:now\s+|all\s+)?(?:gone|off|removed|deleted|cleared|scrapped)\b`,
    'resultado',
    'CANCELACION',
  ),
  /* «Ana has her appointment cancelled» */
  patron(
    String.raw`\b(?:has|have)\s+(?:her|his|their|the|an?)\s+(?:appointment|booking|reservation)\s+(?:cancell?ed|called off)\b`,
    'estado',
    'CANCELACION',
  ),

  /* ── Mover ── */
  patron(
    String.raw`\b(?:${HE}\s+procedido|procedi)\s+a\s+(?:mover|cambiar|reprogramar|trasladar|adelantar|retrasar)\b`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${YA}${PRONOMBRE}${HE}\s+${YA}(?:movido|cambiado|reprogramado|pasado(?!\s+manana)|trasladado|adelantado|retrasado|modificado|actualizado)\s+${LA_CITA}\b`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${HE}\s+${YA}(?:movido|cambiado|reprogramado|pasado|trasladado|adelantado|retrasado)\s+${A_ALGUIEN}(?:\s+[a-z]+)?\s+(?:a\s+las?\b|al\b|para\b|a\s+\d|de\s+(?:hora|dia|fecha|profesional)\b)`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b(?:(?:se|te|le)\s+)?(?:la|lo)\s+${HE}\s+${YA}(?:movido|cambiado|reprogramado|pasado|trasladado|adelantado|retrasado)\s+(?:a|al|para)\b`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:la\s+|lo\s+)?(?:cambie|movi|pase|traslade|adelante|retrase|reprograme|modifique)\s+${LA_CITA}\b`,
    'accion',
    'CAMBIO',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:movi|cambie|reprograme|traslade|retrase)\s+(?:la|el|su|tu)\s+${CITA}\b`,
    'accion',
    'CAMBIO',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:se\s+)?(?:la|lo)\s+(?:movi|cambie|pase|reprograme|traslade|adelante|retrase)\s+(?:a|al|para)\b`,
    'accion',
    'CAMBIO',
    { preterito: true },
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}(?:movid|cambiad|reprogramad|trasladad|adelantad|retrasad|modificad|actualizad)[ao]s?\b`,
    'resultado',
    'CAMBIO',
    { sinSujeto: true },
  ),
  patron(
    String.raw`${SIN_VERBO}${CITA}\s+${DE_ALGUIEN}(?:movida|cambiada|reprogramada|trasladada)\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\bcambio\s+(?:hecho|realizado|confirmado|completado|guardado|aplicado)\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\bse\s+(?:ha|han)\s+${YA}(?:movido|cambiado|reprogramado|trasladado)\s+${LA_CITA}\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${CITA}\b[^.!?;:]{0,40}?\bse\s+(?:(?:ha|han)\s+)?(?:movido|cambiado|reprogramado|trasladado|movio|cambio|reprogramo|traslado)\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`${TRAS_PAUSA}${YA}(?:movid[ao]|cambiad[ao]|reprogramad[ao])${SUELTA}`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}(?:movid|cambiad|reprogramad|trasladad)[ao]s?\b`,
    'estado',
    'CAMBIO',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:su|la)\s+${CITA}\s+${DE_ALGUIEN}(?:ahora\s+(?:es|esta)|(?:es|esta)\s+ahora)\b`,
    'estado',
    'CAMBIO',
  ),
  patron(
    String.raw`\bahora\s+(?:[a-z]+\s+){0,2}?tiene(?:n)?\s+(?:la\s+|su\s+)?cita\s+(?:el|la|a\s+las|para|hoy|manana|con)\b`,
    'estado',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:moved|rescheduled|changed|shifted)\s+(?:(?:the|her|his|their|this|that)\s+)?(?:(?:time|day|date)\s+(?:of|for)\s+(?:(?:the|her|his)\s+)?)?(?:[a-z]+\s+){0,2}?(?:appointment|booking|reservation)s?\b`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:moved|rescheduled)\s+(?!on\b)(?:it|her|him|[a-z]+)\s+(?:to|for)\b`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:moved|rescheduled|changed)\b`,
    'resultado',
    'CAMBIO',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:appointment|booking|reservation)\s+(?:moved|rescheduled)\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\b(?:change|reschedul\w*|move)\s+(?:is\s+)?(?:done|confirmed|complete|completed)\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`${TRAS_PAUSA}(?:rescheduled|moved)${SUELTA}`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${IS}\s+${ADV}(?:moved|rescheduled)\b`,
    'estado',
    'CAMBIO',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:her|his|their|the|[a-z]+s)\s+(?:appointment|booking)\s+is\s+now\s+(?:on|at|for|with)\b`,
    'estado',
    'CAMBIO',
  ),
  /* «Moví a Ana al viernes», «Pasé a Ana al viernes»: con su tilde, no «Pase a Ana…» (usted) */
  patron(
    String.raw`\b(?:movi|pase|cambie|traslade|adelante|retrase|reprograme)\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+(?:a\s+las?\b|al\b|para\b|a\s+\d|con\b|de\s+(?:hora|dia|fecha|profesional)\b)`,
    'accion',
    'CAMBIO',
    {
      preterito: true,
      original:
        /(?:^|[^\p{L}])(?:[Mm]oví|[Mm]ovi|[Pp]asé|[Cc]ambié|[Tt]rasladé|[Aa]delanté|[Rr]etrasé|[Rr]eprogramé)\s+a\s/u,
    },
  ),
  /* «Acabo de mover la cita de Ana» */
  patron(
    String.raw`\bacab(?:o|amos)\s+de\s+(?:mover|cambiar|pasar|reprogramar|trasladar|adelantar|retrasar)(?:le|les|la|lo|selo|sela)?\s+(?:a\s+(?!las?\b)[a-z]+|(?:la|el|su|tu)\s+(?:${CITA}|hora|dia|fecha|turno))\b`,
    'accion',
    'CAMBIO',
  ),
  /* «He cambiado a Ana con Lucía», «Le he puesto a Ana con Lucía» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:cambiado|puesto|pasado|movido)\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+con\b`,
    'accion',
    'CAMBIO',
  ),
  /* «Le he cambiado la hora a Ana» (no «la hora de apertura») */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:cambiado|movido|modificado|pasado|adelantado|retrasado|actualizado)\s+(?:la|el|su|tu)\s+(?:hora|dia|fecha|turno)\b(?!\s+(?:de|del)\s+(?:la\s+)?(?:apertura|cierre|busqueda|negocio|sede|local))`,
    'accion',
    'CAMBIO',
  ),
  /* «Ana tiene la cita cambiada», «Ana tiene ahora la cita el viernes» */
  patron(
    String.raw`\btiene(?:n)?\s+${YA}(?:(?:la|su|una|esa)\s+)?${CITA}\s+${YA}(?:cambiad|movid|reprogramad|trasladad)[ao]\b`,
    'estado',
    'CAMBIO',
  ),
  patron(
    String.raw`\btiene(?:n)?\s+ahora\s+(?:la\s+|su\s+)?cita\s+(?:el|la|a\s+las|para|hoy|manana|con)\b`,
    'estado',
    'CAMBIO',
  ),
  /* «Cambiada al viernes», «Movida la cita de Ana a las 11» */
  patron(
    String.raw`${TRAS_PAUSA}(?:cambiad[ao]s?|movid[ao]s?|reprogramad[ao]s?|trasladad[ao]s?)\s+(?:(?:la|el|su|tu)\s+(?:${CITA}|hora|turno)\b|(?:al|a\s+las?|para)\b)`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`(?<=^|[.!?¡¿,;:—–]\s*|\b(?:y|and)\s+)(?:(?:el\s+)?estado|status|(?:(?:la|su|tu|your|the)\s+)?(?:${CITA}|booking|appointment|reservation)(?:\s+(?:de|for|of)\s+[a-z]+(?:\s+[a-z]+)?)?)\s*:\s*(?:movid[ao]|cambiad[ao]|reprogramad[ao]|moved|rescheduled)\b`,
    'resultado',
    'CAMBIO',
  ),
  /* «Moved Ana to Friday», «Rescheduled Ana to Friday», «Bumped Ana to 11» */
  patron(
    String.raw`${SIN_SUJETO}(?:moved|rescheduled|switched|pushed|bumped|shifted)\s+${NO_ES_OBJETO}[a-z]+(?:\s+[a-z]+)?\s+(?:to|until|till|for)\b`,
    'accion',
    'CAMBIO',
  ),
  /* «I switched Ana to Friday», «I've pushed Ana's appointment to Friday» */
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:switched|pushed|bumped|shifted)\s+(?!(?:to|on|back|over)\b)(?:[a-z]+\s+){1,3}?(?:to|until|till)\b`,
    'accion',
    'CAMBIO',
  ),
  /* «I've changed the time», «I've moved the day» */
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:changed|moved|updated|switched)\s+(?:the|her|his|their)\s+(?:time|day|date|slot|hour)\b`,
    'accion',
    'CAMBIO',
  ),
  /* «Ana's appointment is now Friday at 11», «Ana is now on Friday at 11» */
  patron(
    String.raw`\b(?:appointment|booking|reservation)\s+is\s+now\s+(?:${DIA_EN}|tomorrow|today|\d)`,
    'estado',
    'CAMBIO',
  ),
  patron(
    String.raw`(?<!\b(?:it|that|this|which|what|there)\s)\b${IS}\s+now\s+(?:(?:on|at|for)\s+)?(?:${DIA_EN}|tomorrow|today|\d)`,
    'estado',
    'CAMBIO',
    { sinSujeto: true },
  ),
  /* «Ana has her appointment moved» */
  patron(
    String.raw`\b(?:has|have)\s+(?:her|his|their|the|an?)\s+(?:appointment|booking|reservation)\s+(?:moved|rescheduled|changed)\b`,
    'estado',
    'CAMBIO',
  ),

  /* ── Dar de alta ── */
  patron(
    String.raw`\b(?:${HE}\s+procedido|procedi)\s+a\s+(?:dar(?:la|lo|le)?\s+de\s+alta|registrar|crear\s+(?:la|su)\s+ficha)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${YA}${PRONOMBRE}${HE}\s+${YA}dado\s+de\s+alta\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${HE}\s+${YA}(?:(?:creado|registrado)\s+${A_ALGUIEN}|(?:creado|registrado|anadido|agregado|guardado)\s+(?:la|el|su|una|un)\s+(?:nueva\s+|nuevo\s+)?(?:ficha|cliente|clienta|perfil|cuenta|alta))\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${HE}\s+${YA}(?:anadido|agregado|incluido|metido|guardado)\s+(?:${A_ALGUIEN}(?:\s+[a-z]+)?\s+)?(?:(?:a|en)\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)|a\s+tus\s+clientes|como\s+(?:nuev[ao]\s+)?client[ae])\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:(?:la|lo|le|te|se)\s+)?(?:di|dimos)\s+de\s+alta\b`,
    'accion',
    'ALTA_CLIENTE',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:cree|registre|anadi|agregue)\s+(?:${A_ALGUIEN}|(?:la|el|su)\s+(?:ficha|cliente|clienta|perfil|cuenta))\b`,
    'accion',
    'ALTA_CLIENTE',
    { preterito: true },
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}dad[ao]s?\s+de\s+alta\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}(?:cread|registrad|anadid|agregad)[ao]s?\b`,
    'resultado',
    'ALTA_CLIENTE',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`${SIN_VERBO}(?:nuev[ao]\s+)?(?:ficha|cliente|clienta|perfil|cuenta|alta)\s+${DE_ALGUIEN}(?:creada|creado|registrada|registrado|hecha|hecho|completada|realizada|confirmada|guardada|anadida|anadido|dada de alta|dado de alta)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bse\s+(?:ha|han)\s+${YA}dado\s+de\s+alta\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bse\s+(?:ha|han)\s+${YA}(?:creado|registrado|anadido|guardado)\s+(?:(?:la|el|su|una|un)\s+)?(?:nueva\s+|nuevo\s+)?(?:ficha|cliente|clienta|perfil|cuenta)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:ficha|cliente|clienta|perfil|cuenta)\b[^.!?;:]{0,40}?\bse\s+(?:ha|han)\s+${YA}(?:creado|registrado|guardado|anadido)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bse\s+(?:creo|registro|dio de alta)\s+(?:(?:la|el|su)\s+)?(?:ficha|cliente|clienta|perfil|cuenta)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`${TRAS_PAUSA}${YA}(?:dad[ao]\s+de\s+alta|registrad[ao])${SUELTA}`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}dad[ao]s?\s+de\s+alta\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}registrad[ao]s?\b`,
    'estado',
    'ALTA_CLIENTE',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`\bya\s+es\s+(?:tu\s+|una\s+|un\s+)?(?:cliente|clienta)\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+(?:esta|figura|aparece)\s+(?:en\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes)\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+tiene\s+(?:su\s+|una\s+)?ficha\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+(?:esta|figura|aparece)\s+como\s+(?:tu\s+)?client[ae]\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:ya\s+)?tienes\s+a\s+[a-z]+(?:\s+[a-z]+)?\s+(?:ya\s+)?(?:en\s+(?:tu|la)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes|como\s+client[ae])\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+forma\s+parte\s+de\s+tus\s+clientes\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:registered|enrolled)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}signed\s+(?:[a-z]+\s+){0,2}?up\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:added|created|set up|saved)\s+(?:[a-z]+\s+){1,3}?(?:as\s+(?:a\s+)?(?:new\s+)?(?:client|customer)|to\s+(?:your|the)\s+(?:client|customer)s?(?:\s+list)?)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:created|set up|made|opened)\s+(?:(?:a|the|her|his|their|new)\s+)?(?:[a-z]+\s+){0,2}?(?:profile|account|record|file)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:created|added)\s+(?:(?:a|the)\s+)?(?:new\s+)?(?:client|customer)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:registered|signed up|added as an?\s+(?:new\s+)?(?:client|customer)|added to (?:your|the) (?:client|customer)s?(?:\s+list)?)\b`,
    'resultado',
    'ALTA_CLIENTE',
    { sinSujeto: true },
  ),
  /* «has been created»: lo que diga su sujeto (la cita o el cliente); sin él, nada */
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:created|set up|saved)\b`,
    'resultado',
    null,
    { segun: true, sinSujeto: true },
  ),
  /* «the client has been added» (no «the manicure has been added») */
  patron(
    String.raw`\b(?:client|customer)\s+${HAS_BEEN}\s+${ADV}(?:added|created|registered|saved)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:client|customer|profile|account|client record|customer record)\s+(?:created|added|registered|saved|set up)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bregistration\s+(?:is\s+)?(?:done|complete|completed|confirmed)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`${TRAS_PAUSA}(?:registered|signed up)${SUELTA}`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IS}\s+${ADV}(?:registered|signed up)\b`,
    'estado',
    'ALTA_CLIENTE',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:is|are)\s+(?:now|already)\s+(?:a\s+)?(?:client|customer|one of your (?:clients|customers))\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:is|are)\s+(?:now|already)\s+(?:in|on)\s+your\s+(?:client|customer)\s+list\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  /* «Acabo de dar de alta a Ana» */
  patron(
    String.raw`\bacab(?:o|amos)\s+de\s+(?:dar(?:la|lo|le)?\s+de\s+alta|registrar(?:la|lo|le)?|crear\s+(?:la|su)\s+ficha)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* «Ana ya tiene cuenta», «ya forma parte de tu cartera», «ya está en el sistema» */
  patron(
    String.raw`\bya\s+tiene(?:n)?\s+(?:(?:su|una|tu)\s+)?(?:cuenta|perfil|ficha\s+de\s+client[ae])\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+forma(?:n)?\s+parte\s+de\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos|clientela)\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+(?:esta|estan|figura|figuran)\s+en\s+(?:el|tu|nuestro)\s+sistema\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  /* «He guardado a Ana como clienta nueva» */
  patron(
    String.raw`\b${HE}\s+${YA}(?:guardado|anadido|agregado|registrado|creado|metido|dado de alta)\s+(?:(?:${A_NOMBRE}|(?:los\s+datos|la\s+ficha|el\s+perfil|el\s+contacto)\s+de\s+[a-z]+)(?:\s+[a-z]+)?\s+)?como\s+client[ae]\s+nuev[ao]\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* «Nueva clienta: Ana López ✅» (con la marca de hecho) */
  patron(
    String.raw`\b(?:nuev[ao]\s+client[ae]|new\s+(?:client|customer))\s*:\s*[a-z]+(?:\s+[a-z]+){0,3}\s*—\s*✓`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  /* «Added Ana as a client», «Registered Ana as a new client» */
  patron(
    String.raw`${SIN_SUJETO}(?:added|created|registered|set up|signed up|saved)\s+(?:[a-z]+\s+){1,3}?as\s+(?:an?\s+)?(?:new\s+)?(?:client|customer)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* «Created Ana's profile» */
  patron(
    String.raw`${SIN_SUJETO}(?:created|set up|opened|made)\s+(?:[a-z]+s|her|his|their|a|an|the)\s+(?:new\s+)?(?:client\s+|customer\s+)?(?:profile|account|record|file)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* «I've set Ana up as a new client» */
  patron(
    String.raw`\b${IVE}\s+${ADV}set\s+(?:[a-z]+\s+){1,3}?up\s+as\s+(?:an?\s+)?(?:new\s+)?(?:client|customer)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* «New client Ana López saved», «Ana's profile is ready» */
  patron(
    String.raw`\bnew\s+(?:client|customer)\s+(?:[a-z]+\s+){0,3}?(?:saved|added|created|registered)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:profile|client record|customer record)\s+(?:is|has been|was)\s+(?:now\s+|all\s+)?(?:ready|set up|created|done|complete|completed|saved)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  /* «Ana is in your client list now» */
  patron(
    String.raw`\b${IS}\s+(?:now\s+|already\s+|all\s+)?(?:in|on)\s+(?:your|the)\s+(?:client|customer)s?\s+(?:list|base|records?)\b`,
    'estado',
    'ALTA_CLIENTE',
  ),

  /* ── Sin huecos ── */
  patron(
    String.raw`\bno\s+(?:(?:me|nos|le|les|te)\s+)?(?:hay|queda|quedan|tengo|tenemos|tiene|tienen|encuentro|he encontrado|hemos encontrado|veo|dispongo|disponemos|dispone|disponen|sale|salen)\b[^,;.!?]{0,40}?\b(?:disponibilidad|huecos?|horas?\s+(?:libres?|disponibles?)|citas?\s+libres?|(?:horarios?|turnos?)\s+(?:disponibles?|libres?)|sitio|plazas?|nada\s+(?:libres?|disponibles?))\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:hay|queda|quedan)\s+(?:mas\s+)?horas?\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bsin\s+(?:disponibilidad|huecos?|horas?\s+libres?|sitio)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:esta|estan|queda|quedan)\s+${YA}(?:completo|completa|lleno|llena|agotad[oa]s?|todo ocupado|todo cogido|a tope)\b`,
    'huecos',
    null,
    { negada: true, salvo: NO_ES_EL_DIA },
  ),
  patron(
    String.raw`\btodo\s+(?:esta\s+)?(?:ocupado|completo|lleno|cogido)\b|\ba\s+tope\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:agenda|dia|tarde|manana|semana)\s+(?:esta\s+)?(?:llena|completa|completo|lleno|ocupada|ocupado)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(String.raw`\bno\s+(?:esta|estan)\s+disponibles?\b`, 'huecos', null, {
    negada: true,
    salvo: NO_ES_UN_HUECO,
  }),
  patron(
    String.raw`\bno\s+(?:availability|free slots|slots|openings|spots)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:available|free|open)\s+(?:time\s+)?(?:slots?|times?|openings?|spots?|appointments?)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:arent|are not|isnt|is not|wasnt|was not|werent|were not)\s+any\s+(?:availability|(?:(?:available|free|open)\s+)?(?:time\s+)?(?:slots?|times?|openings?|spots?))\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bnothing\s+(?:available|free|left|open)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:fully booked|booked up|booked solid|completely booked|totally full|completely full)\b|\b(?:is|are)\s+full\b`,
    'huecos',
    null,
    { negada: true, salvo: NO_ES_EL_DIA },
  ),
  patron(
    String.raw`\b(?:dont|do not|doesnt|does not|cant|cannot|couldnt|could not|didnt|did not)\s+(?:have|find|see)\s+(?:any\s+)?(?:availability|free slots|slots|openings|spots|free times|anything free|anything available|anything open)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:isnt|is not|arent|are not)\s+available\b`,
    'huecos',
    null,
    { negada: true, salvo: NO_ES_UN_HUECO },
  ),
  /* «No queda nada el viernes» (no «no hay nada el viernes en tu agenda»: son sus citas) */
  patron(
    String.raw`\bno\s+(?:(?:me|nos|le|les|te)\s+)?(?:queda|quedan|hay|tengo|tenemos)\s+nada\s+(?:(?:libres?|disponibles?)\s+)?(?:el|para|hoy|manana|esta|este|a\s+las|por\s+la|en\s+toda|antes|despues)\b(?![^.!?;]{0,40}\b(?:agenda|citas?|calendario)\b)`,
    'huecos',
    null,
    { negada: true },
  ),
  /* «No tengo hora para el viernes», «no hay sitio mañana» */
  patron(
    String.raw`\bno\s+(?:(?:me|nos|le|les|te)\s+)?(?:tengo|tenemos|hay|queda|quedan)\s+(?:ningun[ao]?\s+)?(?:hora|sitio|hueco|plaza|turno)s?\s+(?:(?:libres?|disponibles?)\s+)?(?:para|el|hoy|manana|esta|este|a\s+las|antes|despues|por\s+la|en\s+toda)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  /* «Mañana está todo pillado», «El viernes está petado» */
  patron(
    String.raw`\b(?:esta|estan|queda|quedan)\s+${YA}(?:todo\s+)?(?:pillad[oa]s?|petad[oa]s?|hasta arriba|hasta los topes|a reventar|reventad[oa]s?)\b|\btodo\s+(?:esta\s+)?(?:pillado|petado)\b`,
    'huecos',
    null,
    { negada: true, salvo: NO_ES_EL_DIA },
  ),
  /* «I couldn't find a free slot», «Nothing's open on Friday», «We're full on Friday» */
  patron(
    String.raw`\b(?:couldnt|could not|cant|cannot|didnt|did not|dont|do not)\s+(?:find|see|get)\s+(?:a|any|an)\s+(?:(?:free|open|available)\s+)?(?:slot|time|spot|opening|gap)s?\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bnothings\s+(?:available|free|left|open)\b|\bnothing\s+(?:is|was)\s+(?:available|free|left|open)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:were|we are|its|it is)\s+(?:all\s+|completely\s+|totally\s+)?(?:fully booked|full|booked up|booked solid)\b`,
    'huecos',
    null,
    { negada: true, salvo: NO_ES_EL_DIA },
  ),

  /* ── Esa hora ya no está libre ── */
  patron(
    String.raw`\b(?:esa|la|esta|aquella)\s+hora(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+${YA}(?:esta|queda)\s+${YA}(?:ocupada|cogida|pillada|reservada|completa|llena)\b|\b(?:ese|el|este)\s+hueco(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+${YA}(?:esta|queda)\s+${YA}(?:ocupado|cogido|pillado|reservado)\b`,
    'ocupada',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:ese|el|este)\s+hueco(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+(?:ya\s+)?no\s+(?:esta|existe|queda)\b|\b(?:esa|la|esta)\s+hora(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+(?:ya\s+)?no\s+(?:esta|queda)\s+(?:libre|disponible)\b`,
    'ocupada',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}ocupad[ao]s?\s+(?:a\s+esa\s+hora|a\s+esta\s+hora|a\s+las|en\s+ese\s+hueco|en\s+esa\s+franja)\b|\b${IS}\s+(?:already\s+)?busy\s+(?:at|then)\b`,
    'ocupada',
    null,
    { negada: true },
  ),
  /* «A las 10 Lucía ya está ocupada» (la hora delante; «no está ocupada» no) */
  patron(
    String.raw`\ba\s+las\s+\d{1,2}(?::\d{2})?\b[^.!?;,]{0,30}?\b${ESTA}\s+${YA}(?:ocupad|cogid|pillad)[ao]s?\b`,
    'ocupada',
    null,
  ),
  patron(
    String.raw`\b(?:that|this|the)\s+(?:time|slot|spot|hour)\s+(?:is|was|has been)\s+(?:already\s+|just\s+|now\s+)?(?:taken|booked|gone|filled|occupied|unavailable|no longer available)\b|\b(?:that|this|the)\s+(?:time|slot|spot)\s+(?:is|was)\s+(?:not|no longer)\s+(?:available|free|open)\b|\b(?:that|this|the)\s+(?:time|slot|spot)\s+(?:isnt|wasnt)\s+(?:available|free|open)\b`,
    'ocupada',
    null,
    { negada: true },
  ),

  /* ── Sin cliente ── */
  patron(
    String.raw`\bno\s+(?:(?:la|lo|le)\s+)?(?:encuentro|he encontrado|hemos encontrado|localizo|he localizado|consigo encontrar|consigo localizar|he podido encontrar|pude encontrar|puedo encontrar|he podido localizar|pude localizar|puedo localizar|aparece|aparecen|figura|figuran)\s+(?:a\s+(?!(?:las?|los?|un|una)\b)[a-z]+|ningun[ao]?\s+client[ae]|(?:ese|esa|este|esta|el|la)\s+client[ae]|en\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:(?:la|lo|le)\s+)?veo\s+(?:a\s+[a-z]+(?:\s+[a-z]+)?\s+)?(?:en\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+existen?\s+(?:(?:ningun[ao]?|ese|esa|el|la)\s+)?client[ae]\b|\bclient[ae]\s+(?:que\s+)?no\s+existe\b|\bno\s+existen?\s+en\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:esta|estan|aparece|aparecen|figura|figuran)\s+(?:registrad[ao]s?|dad[ao]s?\s+de\s+alta|en\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:hay|tienes|tengo|tenemos)\s+(?:ningun[ao]?\s+)?client[ae]s?\s+(?:llamad[ao]s?|con\s+(?:ese|el|este)\s+(?:nombre|telefono|email|correo)|que\s+se\s+llame)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+tienes\s+a\s+[a-z]+(?:\s+[a-z]+)?\s+(?:en\s+(?:tu|la)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes|como\s+client[ae])\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+es\s+(?:tu\s+|una\s+|un\s+)?client[ae]\b|\bno\s+tiene\s+ficha\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:cant|cannot|couldnt|could not|didnt|did not)\s+(?:find|locate)\s+(?:any\s+(?:clients?|customers?)|anyone|anybody|(?:a|that|this|the)\s+(?:client|customer)|(?!(?:any|the|a|an|that|this|those|these|it|anything|slots?|times?|availability|openings?|free|available|open|services?|appointments?|bookings?|reservations?|one|more|other|another|out)\b)[a-z]+)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:clients?|customers?)\s+(?:named|called|with\s+(?:that|this)\s+(?:name|phone|number|email))\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:isnt|is not|arent|are not)\s+(?:in|on)\s+(?:your|the)\s+(?:client|customer)\s+(?:list|base|records?)\b|\b(?:isnt|is not)\s+(?:one of your|a)\s+(?:clients|customers|client|customer)\b|\b(?:isnt|is not|arent|are not)\s+registered\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(String.raw`\b(?:doesnt|does not)\s+exist\b`, 'cliente', null, {
    negada: true,
    salvo: NO_ES_UN_HUECO,
  }),
  /* «Ana no existe» (no «ese servicio no existe» ni «eso no existe») */
  patron(
    String.raw`\b(?!(?:el|la|lo|los|las|ese|esa|eso|este|esta|esto|que|no|ya|aqui|alli|servicios?|opcion|opciones|huecos?|horas?|citas?|sedes?|profesional|profesionales|dia|dias|fecha|funcion|tarifa|precio|producto|codigo|cupon|descuento|promocion|enlace|link|pagina|archivo|plan|horario|cliente|clienta)\b)[a-z]+\s+no\s+existen?\b`,
    'cliente',
    null,
    { negada: true, original: /\p{Lu}[\p{L}'’-]*\s+no\s+existen?\b/u },
  ),
  /* «No tengo a ninguna Ana», «No hay ninguna Ana en tus clientes» (con su mayúscula) */
  patron(
    String.raw`\bno\s+(?:tengo|tenemos|tienes|veo|encuentro|conozco|hay|aparece|figura)\s+(?:a\s+)?ningun[ao]?\s+(?!(?:client[ae]s?|cita|citas|hueco|huecos|hora|horas|servicio|sede|profesional|reserva|opcion|problema|dato|datos|cambio|plaza|turno|duda|informacion|novedad|nota|aviso|pago|registro)\b)[a-z]+`,
    'cliente',
    null,
    { negada: true, original: /\bning[uú]n[ao]?\s+\p{Lu}/u },
  ),
  /* «There's no Ana among your clients», «No such client» */
  patron(
    String.raw`\b(?:theres|there is)\s+no\s+(?!(?:slots?|times?|availability|appointments?|bookings?|openings?|room|space)\b)[a-z]+(?:\s+[a-z]+)?\s+(?:among|in|on)\s+(?:your|the)\s+(?:clients|customers|client list|customer list|records|list)\b|\bno\s+such\s+(?:client|customer|person)\b`,
    'cliente',
    null,
    { negada: true },
  ),
];

/* ── Lo que no afirma ──────────────────────────────────────── */

const NEGACION =
  /\b(no|not|nunca|never|tampoco|aun no|todavia no|nada|nothing|isnt|arent|wasnt|werent|hasnt|havent|hadnt|didnt|dont|doesnt|cant|cannot|wont|couldnt)\b/;

/** Un «no» de cortesía no niega lo que viene: «No te preocupes que ya la he reservado», «No problem — I've booked…». */
const CORTESIA_NEGADA =
  /\b(no te preocupes|no se preocupe|no os preocupeis|no pasa nada|no hay problema|sin problema|no problem|no worries|dont worry|do not worry|no te olvides(?: de que)?|no olvides(?: que)?|dont forget(?: that)?|no solo|no solamente|not only|not just|no dudes)\b/g;

const sinCortesia = (trozo: string) => trozo.replace(CORTESIA_NEGADA, ' ');

/** «a esa hora», «at that time»: habla de un hueco ocupado, no de una cita del cliente. */
const A_ESA_HORA =
  /\b(a esa hora|a esta hora|a la misma hora|en ese hueco|en esa franja|en ese horario|at that time|at this time|at the same time|in that slot|for that slot)\b/;

/** Palabras que empiezan otra oración: una negación de antes no llega más allá. */
const OTRA_ORACION =
  /\b(porque|pero|aunque|ya que|asi que|pues|because|but|although|though|since|so)\b/g;

const SI_CONDICIONAL = String.raw`si(?!\s*[,;:!])`;

/** Lo que pasará con su «sí»: «Si confirmas, queda reservada», «pulsa Confirmar y…». */
const CONDICION = new RegExp(
  [
    String.raw`\b(${SI_CONDICIONAL}|cuando|en cuanto|una vez|mientras|hasta que|if|when|once|after|as soon as|until)\b[^.!?]{0,50}?\b(confirm\w*|pulsa|pulsas|pulses|pulse|toca|tocas|toques|toque|tap|taps|press|presses|digas|dices|dice|say yes|says yes|aceptas|aceptes|acepta)\b`,
    String.raw`\b(al|tras|despues de|luego de|antes de|after|before)\s+(pulsar|tocar|darle|dar|confirmar|aceptar|presionar|tapping|pressing|confirming|accepting)\b`,
    String.raw`\b(pulsa|toca|dale|presiona|pincha|tap|press|hit|click)\s+(\w+\s+){0,3}?(confirm\w*)\b[^.!?]{0,12}?\b(y|and)\b`,
    String.raw`\b(confirma|confirmalo|confirmala|confirm it|confirm)\s+(\w+\s+){0,2}?(y|and)\b`,
    String.raw`\b(con|tras|despues de|with|after|upon)\s+(tu|su|your|her|his)\s+(confirmacion|confirmation|ok|visto bueno|aprobacion|approval)\b`,
  ].join('|'),
);

/** …o la condición va detrás: «queda reservada en cuanto pulses Confirmar». */
const CONDICION_DETRAS = new RegExp(
  String.raw`^[^.!?;]{0,80}?\b(${SI_CONDICIONAL}|cuando|en cuanto|una vez|tras|al|con|if|when|once|as soon as|after|with)\b[^.!?;]{0,50}?\b(confirm\w*|pulsa\w*|pulse\w*|toca\w*|toque\w*|tap\w*|press\w*|digas|dices|aceptes|acepta|say yes|says yes)\b|^[^.!?;]{0,60}?\b(pendiente de (tu |su )?confirm\w*|a falta de (tu |su )?confirm\w*|pending (your )?confirm\w*|awaiting (your )?confirm\w*)|^[^.!?;]{0,80}?\b(pulsa|toca|dale a|presiona|pincha|tap|press|hit|click)\b[^.!?;]{0,30}\bconfirm\w*`,
);

/** Una condición en su trozo: «si Ana ya tiene cita…», «once she's booked…». */
const SI_O_CUANDO = new RegExp(
  String.raw`\b(${SI_CONDICIONAL}|if|cuando|when|once|en cuanto|una vez|as soon as|hasta que|until|antes de que|before)\b`,
);

/**
 * Delante de un pretérito que también es subjuntivo: «¿quieres que le
 * reserve…?», «para que le reserve». Un «que» solo no basta: «Te confirmo
 * que ya le reservé…» sí lo da por hecho.
 */
const SUBJUNTIVO = new RegExp(
  [
    String.raw`\b(si|cuando|quieres|prefieres|quieras|prefieras|puedo|podria|antes de|hasta|en cuanto|para que|sin que|ojala|a menos que|a no ser que|en caso de que|mientras|apenas|tan pronto como)\b`,
    String.raw`\b(quier\w*|prefier\w*|dese\w*|necesit\w*|necesari\w*|hace falta|pid\w*|pedi\w*|pedir|mejor|conviene|parece|esper\w*|digas|dime|dic\w*|dij\w*|importa|puede|ruego)\b[^.!?,;:]{0,25}\bque\b`,
  ].join('|'),
);

/** El sujeto no es una cita: una hora, un hueco, la agenda, la propuesta… */
const SUJETO_AJENO =
  /\b(hueco|huecos|slot|slots|spot|spots|agenda|calendario|horario|schedule|calendar|propuesta|resumen|proposal|summary|pago|payment|correo|email|telefono|phone|recordatorio|reminder|aviso|notificacion|notification|busqueda|search|precio|price)\b|^\s*(?:(?:las|la|the)\s+)?\d{1,2}(?::\d{2})?\s|^\s*(?:la|esa|esta|that|this|the)\s+(?:hora|time)\b/;

/**
 * Su sujeto son las citas en general: «las citas que reservas quedan
 * confirmadas». Se mira en el sujeto, nunca en una acción en primera
 * persona («Como siempre, le he reservado…» sí lo da por hecho).
 */
const GENERICO =
  /\b((las|los|todas las)\s+(citas|reservas)\s+que\s+(se\s+)?(reserv|hag|hac|cre|agend|confirm|pid|solicit|cancel|anul|muev)\w*|(bookings|appointments|reservations)\s+(that\s+)?(you|we|clients|customers|people)\s+(make|book|create|schedule|confirm)|that\s+(are|get)\s+(made|booked|created)|normalmente|siempre|generalmente|usually|always|normally)\b/;

/** Lo que se suma a lo hecho en la misma frase: «…y otra el lunes», «and another one». */
const OTRA_MAS =
  /\b(y|e|and|plus|ademas|tambien|as well as)\s+(?:(?:le|te|se)\s+)?(?:(?:he\s+)?(?:reservado|cancelado|movido|anulado|booked|cancell?ed|moved)\s+)?(otra|otro|otras|otros|another|one more|una mas|uno mas)\b(?!\s+(?:cosa|vez|duda|tema|pregunta|thing|question|time)\b)/;
/** Más de una cita: «las dos citas», «both appointments». */
const VARIAS_CITAS =
  /\b(dos|2|tres|3|two|three|both|ambas|las dos|las tres)\s+(citas|reservas|appointments|bookings)\b/;

/** Dice que no hay porque cierra, es festivo o el profesional libra. */
const POR_SU_HORARIO =
  /\b(cierra|cierran|cierras|cerrais|cerramos|cerrado|cerrada|cerrados|festivo|libra|libran|libras|librais|descansa|descansan|descansas|no abre|no abren|no abres|no abris|no abrimos|no trabaja|no trabajan|no trabajas|no trabajais|closed|closes|close|holiday|day off|is off|doesnt work|does not work|dont work|doesnt open|dont open)\b/;

/** La agenda o las citas: «no veo a Ana en la agenda de hoy». */
const DE_LA_AGENDA =
  /\b(agenda|citas?|appointments?|schedule|calendar|hoy|today|manana|tomorrow)\b/;

/** Pide confirmar lo preparado: una pregunta de hacerlo o el botón Confirmar. */
const PIDE_CONFIRMAR =
  /¿[^?]*\b(confirm\w*|reserv\w*|agend\w*|cancel\w*|anul\w*|muev\w*|mover\w*|cambi\w*|alta|registr\w*|lo hago|la hago|seguimos|procedo|adelante)\b[^?]*\?|\b(shall|should|do you want|would you like|want me to|can i|may i)\b[^.!?]*\b(confirm|book|cancel|move|reschedule|proceed|go ahead|add|register)\b[^.!?]*\?|\b(pulsa|toca|dale a|presiona|pincha|tap|press|hit|click)\b[^.!?]{0,30}\bconfirm\w*/;

/* ── Frases ────────────────────────────────────────────────── */

interface Frase {
  inicio: number;
  fin: number;
  texto: string;
}

const FRASE = /(?:[^.!?]|(?<=\d)\.(?=\d))+[.!?]*/g;

/** Las frases con algo dentro (un punto entre cifras no corta). */
function frasesDe(t: string): Frase[] {
  return [...t.matchAll(FRASE)]
    .map((m) => ({
      inicio: m.index ?? 0,
      fin: (m.index ?? 0) + m[0].length,
      texto: m[0],
    }))
    .filter((f) => /[\p{L}\p{N}]/u.test(f.texto));
}

function numeroDeFrase(frases: Frase[], indice: number): number {
  let k = 0;
  for (let i = 0; i < frases.length; i++) {
    if (frases[i].inicio <= indice) k = i;
  }
  return k;
}

/** ¿Es una pregunta lo que rodea a `indice`? */
function enPregunta(t: string, frase: Frase, indice: number): boolean {
  if (!frase.texto.trimEnd().endsWith('?')) return false;
  const antes = t.slice(frase.inicio, indice);
  return (
    antes.includes('¿') ||
    /^\s*(is|are|was|were|do|does|did|have|has|had|can|could|would|will|shall|should|am|what|when|where|which|who|how)\b/.test(
      antes,
    )
  );
}

/**
 * Lo que va antes de `indice` en su frase, desde la última pausa (también
 * la raya: «No problem — I've booked…») o la última palabra que empieza
 * otra oración («porque», «but»…).
 */
function antesEnLaFrase(t: string, indice: number): string {
  const antes = t.slice(Math.max(0, indice - 40), indice);
  let corte = -1;
  for (let i = antes.length - 1; i >= 0; i--) {
    const c = antes[i];
    /* « - » entre espacios es una raya; «10-11» o «e-mail», no */
    const raya =
      c === '—' ||
      c === '–' ||
      (c === '-' && antes[i - 1] === ' ' && antes[i + 1] === ' ');
    if (!raya && !',.;:!?¡¿'.includes(c)) continue;
    /* los dos puntos o el punto de una hora («10:00», «9.30») no cortan */
    if (
      (c === ':' || c === '.') &&
      /\d/.test(antes[i - 1] ?? '') &&
      /\d/.test(antes[i + 1] ?? '')
    ) {
      continue;
    }
    corte = i;
    break;
  }
  const trozo = antes.slice(corte + 1);
  let desde = 0;
  for (const m of trozo.matchAll(OTRA_ORACION)) {
    desde = (m.index ?? 0) + m[0].length;
  }
  return trozo.slice(desde);
}

/**
 * «Ana's been booked» → «Ana has been booked», «it's cancelled» → «it is
 * cancelled»: sin el apóstrofo, «anas» o «its» no dicen nada. El punto
 * de «a.m.» o de «Sra.» no corta la frase; un salto de línea tras una
 * palabra sí («Ana López⏎Cita confirmada»). Un emoji es una pausa
 * («Reservado ✅ Ana»); el de hecho (✅) deja además su marca: «— ✓ —».
 */
function prepararTexto(texto: string): string {
  return texto
    .replace(/(?:[✅✔☑]\uFE0F?)+/gu, ' — ✓ — ')
    .replace(/(?:\p{Extended_Pictographic}|\uFE0F|\u200D)+/gu, ' — ')
    .replace(/([^\s.!?¡¿:;,])[ \t]*\n\s*/g, '$1. ')
    .replace(/\b([aApP])\.\s?[mM]\.(?=\s+[A-ZÁÉÍÓÚÑ¿¡])/g, '$1m.')
    .replace(/\b([aApP])\.\s?[mM]\./g, '$1m')
    .replace(/\b(Sr|Sra|Srta|Dr|Dra|Mr|Mrs|Ms|Mx|Dña)\.(?=\s)/g, '$1')
    .replace(/\b(\w+)['’]s\s+been\b/gi, '$1 has been')
    .replace(
      /\b(\w+)['’]s\s+((?:now|all|already|just|also|officially)\s+)?(booked|confirmed|scheduled|set|reserved|cancell?ed|registered|added|moved|rescheduled|created|signed up)\b/gi,
      '$1 is $2$3',
    )
    .replace(
      /\b(\w+)['’]s\s+((?:now|all)\s+)?(in\s+(?:for|on)|now\s+(?:on|at|for))\b/gi,
      '$1 is $2$3',
    );
}

/**
 * El «sí» con tilde es un sí, no un «si» condicional: «Ahora sí he
 * reservado», «Sí que la he reservado». Sin tilde, al normalizar, serían
 * lo mismo; se escribe «sii» para que no lo parezca.
 */
const enfatico = (texto: string) =>
  texto.replace(/(?<![\p{L}\p{N}])([Ss])[íÍ](?![\p{L}\p{N}])/gu, '$1ii');

/* ── De qué acción habla ───────────────────────────────────── */

/** «La cancelación queda confirmada», «el alta está hecha», «la cita queda creada». */
function accionDelSujeto(
  trozo: string,
  porDefecto: TipoPropuestaNegocio | null,
): TipoPropuestaNegocio | null {
  if (/\b(cancelacion|anulacion|cancellation)\b/.test(trozo)) {
    return 'CANCELACION';
  }
  if (/\b(cambio|reprogramacion|change|reschedul\w*|move)\b/.test(trozo)) {
    return 'CAMBIO';
  }
  if (/\b(alta|ficha|registro|registration)\b/.test(trozo)) {
    return 'ALTA_CLIENTE';
  }
  if (
    /\b(citas?|reservas?|appointments?|bookings?|reservations?)\b/.test(trozo)
  ) {
    return 'RESERVA';
  }
  if (
    /\b(cliente|clienta|perfil|cuenta|client|customer|profile|account|record)\b/.test(
      trozo,
    )
  ) {
    return 'ALTA_CLIENTE';
  }
  return porDefecto;
}

/* ── Lo encontrado en el texto ─────────────────────────────── */

interface Hallada {
  indice: number;
  /** dónde acaba lo que casó */
  fin: number;
  /** el número de la frase (para dar la frase original) */
  frase: number;
  clase: Clase;
  accion: TipoPropuestaNegocio | null;
  /** lo que casó, normalizado */
  texto: string;
  /** lleva su negación: «ya no tiene cita» */
  negada: boolean;
  /** se presenta como hecho: «Listo, …», «Done, …», tras un «¡Hecho!» */
  hecho: boolean;
  /** por qué no vale, para la nota (lo pone quien lo halla o el veredicto) */
  motivo?: Motivo;
  /** «solo hay hueco con Paula»: las palabras de ese profesional */
  solo?: string[];
}

/**
 * Por qué no vale, más allá del tipo:
 *  · hora: la búsqueda de huecos no miró ese día, esa hora o ese profesional;
 *  · profesional: no buscó con el otro profesional del que habla;
 *  · agenda: la agenda miró a otro cliente, otros días o solo tu sede;
 *  · tramo: el antes y el después de un cambio no cuadran con su tarjeta;
 *  · actual: «la que ya tiene» con una hora que no es la de la cita;
 *  · reserva_nueva: presenta como para mover una cita unos huecos de una
 *    búsqueda para una reserva nueva (sin cita_ref).
 */
interface Motivo {
  por:
    | 'hora'
    | 'profesional'
    | 'agenda'
    | 'otro_cliente'
    | 'tramo'
    | 'actual'
    | 'reserva_nueva';
  /** lo que va en la nota, ya escrito */
  nota?: string;
}

const EMPIEZA_YA_HECHO = new RegExp(String.raw`^[\s¡!]*${YA_HECHO}\b`);
const SOLO_YA_HECHO = new RegExp(String.raw`^[\s¡!]*${YA_HECHO}[\s.!]*$`);

/**
 * «¡Hecho! Ana tiene cita el viernes»: lo que describe una cita tras decir
 * que está hecho cuenta como su estado, no como la propuesta que se enseña.
 */
function trasYaHecho(
  t: string,
  frases: Frase[],
  numero: number,
  indice: number,
): boolean {
  const frase = frases[numero];
  if (frase && EMPIEZA_YA_HECHO.test(t.slice(frase.inicio, indice)))
    return true;
  const previa = frases[numero - 1];
  return !!previa && SOLO_YA_HECHO.test(previa.texto);
}

/** «Hecho: Ana, viernes a las 10»: cancelar o mover si lo dice; si no, reservar. */
function accionPorPalabras(trozo: string): TipoPropuestaNegocio {
  if (/\b(cancel\w*|anul\w*|called off)\b/.test(trozo)) return 'CANCELACION';
  if (
    /\b(en vez de|en lugar de|instead of|movid[ao]|cambiad[ao]|reprogramad[ao]|moved|rescheduled)\b/.test(
      trozo,
    )
  ) {
    return 'CAMBIO';
  }
  return 'RESERVA';
}

/**
 * Todo lo que el texto afirma (no negado, ni preguntado, ni en condición),
 * en orden. `originales`: las frases tal como se escribieron (con tildes y
 * mayúsculas), si cuadran una a una. `clientes`: los del turno; `noSon`:
 * las palabras que no son de un cliente (profesional, sede…).
 */
function halladas(
  t: string,
  frases: Frase[],
  originales: Frase[] | null,
  clientes: string[] = [],
  noSon: Set<string> = new Set(),
): Hallada[] {
  const todas: Hallada[] = [];
  for (const p of PATRONES) {
    for (const m of t.matchAll(p.re)) {
      const indice = m.index ?? 0;
      const fin = indice + m[0].length;
      const numero = numeroDeFrase(frases, indice);
      const frase = frases[numero] ?? { inicio: 0, fin: t.length, texto: t };
      if (enPregunta(t, frase, indice)) continue;
      const antes = antesEnLaFrase(t, indice);
      if (!p.negada && NEGACION.test(`${sinCortesia(antes)} ${m[0]}`)) {
        continue;
      }
      if (CONDICION.test(t.slice(frase.inicio, indice))) continue;
      if (CONDICION_DETRAS.test(t.slice(fin, frase.fin))) continue;
      if (SI_O_CUANDO.test(antes)) continue;
      if (p.preterito && SUBJUNTIVO.test(antes)) continue;
      if (p.sinSujeto && SUJETO_AJENO.test(antes)) continue;
      if (p.salvo?.test(antes)) continue;
      /* Las citas en general («las citas que reservas quedan…»): solo en
         su sujeto, nunca en lo que dice que ha hecho. */
      if (p.clase !== 'accion' && GENERICO.test(`${antes} ${m[0]}`)) continue;
      if (p.original) {
        const original = originales?.[numero]?.texto;
        if (!original || !p.original.test(original)) continue;
      }
      let accion = p.accion;
      if (p.porPalabras) {
        accion = accionPorPalabras(frase.texto);
      } else if (p.segun) {
        const detras = /^[^.,;:!?]{0,40}/.exec(t.slice(fin))?.[0];
        accion = accionDelSujeto(`${antes} ${m[0]} ${detras ?? ''}`, p.accion);
        if (!accion) continue;
      }
      const hecho = trasYaHecho(t, frases, numero, indice);
      let clase: Clase =
        p.clase === 'descriptiva' && hecho ? 'estado' : p.clase;
      /* «A esa hora Lucía ya está reservada»: un hueco ocupado, no una
         cita. Pero «Listo, Ana ya está reservada a esa hora», o con el
         cliente del turno de sujeto, cuenta que está hecho. */
      if (
        accion === 'RESERVA' &&
        (clase === 'estado' || clase === 'descriptiva') &&
        !hecho &&
        A_ESA_HORA.test(frase.texto) &&
        !nombraAlCliente(antes, clientes, noSon)
      ) {
        clase = 'ocupada';
        accion = null;
      }
      todas.push({
        indice,
        fin,
        frase: numero,
        clase,
        accion,
        texto: m[0],
        negada: !!p.negada,
        hecho,
      });
    }
  }
  /* «Ese hueco no está disponible»: lo dice la hora ocupada, no que no haya huecos. */
  const ocupadas = todas.filter((h) => h.clase === 'ocupada');
  return todas
    .filter(
      (h) =>
        h.clase !== 'huecos' ||
        !ocupadas.some(
          (o) => o.frase === h.frase && o.indice < h.fin && h.indice < o.fin,
        ),
    )
    .sort((a, b) => a.indice - b.indice);
}

/* ── El respaldo ───────────────────────────────────────────── */

/** Las tarjetas de lo ejecutado. */
const HECHA_POR_TARJETA: Record<string, TipoPropuestaNegocio> = {
  confirmada: 'RESERVA',
  cancelada: 'CANCELACION',
  cambiada: 'CAMBIO',
  cliente_creado: 'ALTA_CLIENTE',
};

/** Las tarjetas de una propuesta que espera su Confirmar. */
const DE_PROPUESTA = new Set([
  'resumen',
  'cancelacion',
  'cambio',
  'alta_cliente',
]);

/** Lo ejecutado que respalda cada afirmación («queda reservada» vale tras mover la cita). */
const LO_RESPALDA: Record<
  TipoPropuestaNegocio,
  Record<
    'accion' | 'resultado' | 'estado' | 'descriptiva',
    TipoPropuestaNegocio[]
  >
> = {
  RESERVA: {
    accion: ['RESERVA'],
    resultado: ['RESERVA', 'CAMBIO'],
    estado: ['RESERVA', 'CAMBIO'],
    descriptiva: ['RESERVA', 'CAMBIO'],
  },
  CANCELACION: {
    accion: ['CANCELACION'],
    resultado: ['CANCELACION'],
    estado: ['CANCELACION', 'CAMBIO'],
    descriptiva: ['CANCELACION', 'CAMBIO'],
  },
  CAMBIO: {
    accion: ['CAMBIO'],
    resultado: ['CAMBIO'],
    estado: ['CAMBIO'],
    descriptiva: ['CAMBIO'],
  },
  ALTA_CLIENTE: {
    accion: ['ALTA_CLIENTE'],
    resultado: ['ALTA_CLIENTE'],
    estado: ['ALTA_CLIENTE'],
    descriptiva: ['ALTA_CLIENTE'],
  },
};

/** Lo hecho en el turno: de r.ejecutada y de las tarjetas de lo ejecutado. */
interface Hecho {
  tipo: TipoPropuestaNegocio;
  /** los nombres del cliente que constan (pueden ser dos formas del mismo) */
  clientes: string[];
}

function loHecho(r: RespaldoNegocio): Hecho[] {
  const hechos = new Map<TipoPropuestaNegocio, Hecho>();
  const anotar = (tipo: TipoPropuestaNegocio, cliente?: string | null) => {
    const h = hechos.get(tipo) ?? { tipo, clientes: [] };
    if (cliente && !h.clientes.includes(cliente)) h.clientes.push(cliente);
    hechos.set(tipo, h);
  };
  if (r.ejecutada) anotar(r.ejecutada.tipo, r.ejecutada.clienteNombre);
  for (const t of r.tarjetas) {
    const tipo = HECHA_POR_TARJETA[t.tipo];
    if (!tipo) continue;
    const cliente = 'cliente' in t ? t.cliente?.nombre : null;
    anotar(tipo, cliente);
  }
  return [...hechos.values()];
}

/** Las palabras de los nombres que salen en las tarjetas y no son clientes. */
function nombresQueNoSonClientes(r: RespaldoNegocio): Set<string> {
  const textos: string[] = [];
  const de = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (
        typeof v === 'string' &&
        ['profesional', 'sede', 'servicio', 'direccion', 'empresa'].includes(k)
      ) {
        textos.push(v);
      } else if (v && typeof v === 'object' && k !== 'cliente') {
        if (Array.isArray(v)) v.forEach(de);
        else de(v);
      }
    }
  };
  r.tarjetas.forEach(de);
  return new Set(textos.flatMap(palabrasDeNombre).filter((p) => p.length > 2));
}

function palabrasDeNombre(nombre: string): string[] {
  return normalizarClave(nombre)
    .replace(/[’‘`´']/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Palabras con mayúscula que no son un nombre de cliente. */
const NO_SON_NOMBRES = new Set([
  ...DIA_DE_LA_SEMANA.keys(),
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  'hoy',
  'manana',
  'today',
  'tomorrow',
  'listo',
  'lista',
  'hecho',
  'hecha',
  'perfecto',
  'perfecta',
  'vale',
  'ok',
  'okay',
  'genial',
  'done',
  'great',
  'perfect',
  'all',
  'todo',
  'ya',
  'he',
  'te',
  'le',
  'la',
  'el',
  'lo',
  'su',
  'tu',
  'i',
  'we',
  'it',
  'the',
  'your',
  'her',
  'his',
  'she',
  'they',
  'ella',
  'confirmar',
  'confirm',
  'cambiar',
  'bookmy',
  'asistente',
  'cita',
  'reserva',
  'appointment',
  'booking',
  'si',
  'yes',
  'no',
  'hola',
  'hi',
  'hello',
  'gracias',
  'thanks',
  'de',
  'del',
  'da',
  'van',
  'von',
  'las',
  'los',
  'senor',
  'senora',
  'sr',
  'sra',
  'srta',
  'don',
  'dona',
  'mr',
  'mrs',
  'ms',
  'miss',
  'dr',
  'dra',
]);

/**
 * Participios y verbos de lo hecho (R-01): al empezar la frase van con
 * mayúscula («Reservada la cita de Ana», «Cancelled Ana's appointment») y
 * no son un nombre ni parte de él.
 */
const VERBO_DE_LO_HECHO =
  /^(?:(?:reservad|agendad|confirmad|cread|realizad|completad|registrad|guardad|apuntad|anotad|citad|programad|cancelad|anulad|eliminad|borrad|quitad|movid|cambiad|reprogramad|trasladad|adelantad|retrasad|modificad|actualizad|pasad|preparad|hech|dad)[ao]s?|booked|cancell?ed|moved|rescheduled|confirmed|scheduled|reserved|registered|added|created|removed|deleted|changed|switched|pushed|bumped|shifted|updated|prepared|arranged|secured|completed|finali[sz]ed)$/;

/** ¿Puede ser una palabra del nombre de un cliente? */
const palabraDeCliente = (p: string, noSon: Set<string>) =>
  p.length > 1 &&
  !NO_SON_NOMBRES.has(p) &&
  !noSon.has(p) &&
  !VERBO_DE_LO_HECHO.test(p);

const MAYUSCULA = String.raw`\p{Lu}[\p{L}\p{M}'’-]*`;
const NOMBRE_PROPIO = String.raw`${MAYUSCULA}(?:\s+(?:(?:de|del|da|van|von)\s+(?:(?:la|las|los)\s+)?)?${MAYUSCULA}){0,3}`;
const TRATAMIENTO = String.raw`(?:(?:el|la)\s+)?(?:[Ss]eñora?|[Ss]r\.?|[Ss]ra\.?|[Ss]rta\.?|[Dd]on|[Dd]oña|[Mm]r\.?|[Mm]rs\.?|[Mm]s\.?|[Mm]iss|[Dd]r\.?|[Dd]ra\.?)\s+`;

/**
 * Donde va el cliente sin ser el sujeto: «a Ana», «de Ana», «Ana's»,
 * «booked Ana».
 */
const SITIOS_DE_COMPLEMENTO = [
  String.raw`(?:^|[\s(¿¡"«])(?:[Aa]|[Aa]l|[Pp]ara|[Dd]e|[Dd]el|[Ff]or|[Oo]f)\s+(?:${TRATAMIENTO})?(${NOMBRE_PROPIO})`,
  String.raw`(${NOMBRE_PROPIO})['’]s\b`,
  String.raw`\b(?:booked|scheduled|registered|added|signed|moved|rescheduled|cancell?ed|cancel+ed|reserved)\s+(?:${TRATAMIENTO})?(${NOMBRE_PROPIO})`,
  /* el segundo de dos: «a Ana y a Marta», «booked Ana and Marta» */
  String.raw`(?:^|[\s(¿¡"«])(?:[Aa]|[Aa]l|[Pp]ara|[Dd]e|[Dd]el|[Ff]or|[Oo]f|booked|scheduled|registered|added|moved|rescheduled|cancell?ed|reserved)\s+(?:${TRATAMIENTO})?${NOMBRE_PROPIO}\s+(?:y|e|and|&)\s+(?:(?:a|al|para|de|del|for|of)\s+)?(?:${TRATAMIENTO})?(${NOMBRE_PROPIO})`,
].map((s) => new RegExp(s, 'gu'));

/** El cliente de sujeto: «Ana ya tiene…», «y Ana está…». */
const SITIO_DE_SUJETO = new RegExp(
  String.raw`(?:^\s*|[.!?¡¿,:;]\s*|\b(?:y|and|que|that)\s+)(${NOMBRE_PROPIO})\s+(?:ya|tiene|tienen|queda|quedó|quedo|está|esta|ha|has|is|was|now|already|will|se|le|la|lo)\b`,
  'gu',
);

/** Donde va el cliente: «a Ana», «de Ana», «Ana ya tiene…», «Ana's», «booked Ana». */
const SITIOS_DEL_CLIENTE = [...SITIOS_DE_COMPLEMENTO, SITIO_DE_SUJETO];

/** Los nombres de cliente de una frase, cada uno en sus palabras. */
function clientesEnLaFrase(
  frase: string,
  noSon: Set<string>,
  sitios: RegExp[] = SITIOS_DEL_CLIENTE,
): string[][] {
  const nombres: string[][] = [];
  for (const re of sitios) {
    for (const m of frase.matchAll(re)) {
      const palabras = palabrasDeNombre(m[1]).filter((p) =>
        palabraDeCliente(p, noSon),
      );
      if (palabras.length > 0) nombres.push(palabras);
    }
  }
  return nombres;
}

/** Distancia de edición, para «Marta» y «Martha». */
function distancia(a: string, b: string): number {
  let antes = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const ahora = [i];
    for (let j = 1; j <= b.length; j++) {
      ahora[j] = Math.min(
        antes[j] + 1,
        ahora[j - 1] + 1,
        antes[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    antes = ahora;
  }
  return antes[b.length];
}

/** La raíz sin el diminutivo ni la vocal del final: «anita» y «ana» → «an». */
const raizDelNombre = (p: string) =>
  p.replace(/c?it[ao]$/, '').replace(/[aeo]$/, '');

/** «Ana» y «Ana», «Mari» y «María», «Marta» y «Martha», «Anita» y «Ana». */
function mismaPalabra(a: string, b: string): boolean {
  if (a === b) return true;
  const [corta, larga] = a.length <= b.length ? [a, b] : [b, a];
  if (corta.length >= 3 && larga.startsWith(corta)) return true;
  if (
    /c?it[ao]$/.test(larga) &&
    raizDelNombre(larga).length >= 2 &&
    raizDelNombre(larga) === raizDelNombre(corta)
  ) {
    return true;
  }
  return larga.length >= 4 && distancia(a, b) <= 1;
}

/**
 * ¿Es `dicho` (las palabras de un nombre de la frase) ese nombre? Cada
 * palabra tiene que casar, salvo un segundo nombre en medio que la ficha
 * no tiene: «Ana María López» es Ana López; «Ana Martínez» y «Pedro
 * López», no.
 */
const esEseNombre = (dicho: string[], nombre: string): boolean => {
  const suyas = palabrasDeNombre(nombre);
  if (suyas.length === 0) return false;
  const casa = (p: string) => suyas.some((x) => mismaPalabra(p, x));
  if (dicho.every(casa)) return true;
  return (
    dicho.length >= 3 &&
    suyas.length >= 2 &&
    mismaPalabra(dicho[0], suyas[0]) &&
    casa(dicho[dicho.length - 1])
  );
};

/**
 * ¿Habla del cliente de lo hecho? Cada nombre de la frase tiene que ser
 * uno de ellos, con todas sus palabras («Ana Martínez» no es Ana López;
 * «a Ana y a Marta» no es solo Ana). Sin nombres en la frase, o sin el
 * nombre del cliente de lo hecho, no se puede saber: vale.
 */
function esDelCliente(
  frase: string | null,
  clientes: string[],
  noSon: Set<string>,
): boolean {
  if (!frase) return true;
  const conocidos = clientes.filter((x) => palabrasDeNombre(x).length > 0);
  if (conocidos.length === 0) return true;
  const nombres = clientesEnLaFrase(frase, noSon);
  if (nombres.length === 0) return true;
  return nombres.every((n) => conocidos.some((x) => esEseNombre(n, x)));
}

/**
 * ¿Sale en el trozo uno de los clientes del turno? «Ana ya está reservada
 * a esa hora» habla de Ana; «Lucía ya está reservada a esa hora», de la
 * profesional.
 */
function nombraAlCliente(
  trozo: string,
  clientes: string[],
  noSon: Set<string>,
): boolean {
  const vale = (p: string) =>
    p.length > 2 && !NO_SON_NOMBRES.has(p) && !noSon.has(p);
  const suyas = clientes.flatMap(palabrasDeNombre).filter(vale);
  if (suyas.length === 0) return false;
  return palabrasDeNombre(trozo)
    .filter(vale)
    .some((p) => suyas.some((x) => mismaPalabra(p, x)));
}

/* ── Lo que dice una tarjeta ───────────────────────────────── */

/** El día de una fecha escrita («viernes 25 de diciembre», «el jueves 24», «hoy», AAAA-MM-DD) es `d`. */
function mismoDiaQue(d: DiaNombrado, fecha: string, hoy: string): boolean {
  const dia = diaDeFecha(fecha, hoy);
  if (dia) return esEseDia(d, dia, hoy);
  /* Una fecha pasada o lejana («lunes 21 de diciembre»): lo que digan los dos. */
  const suyo = diasNombrados(normalizarTexto(fecha)).find((x) => !x.habitual);
  if (!suyo) return true;
  if (d.desplazamiento !== undefined) {
    return esEseDia(suyo, sumarDias(hoy, d.desplazamiento), hoy);
  }
  const distinto = (a?: number, b?: number) =>
    a !== undefined && b !== undefined && a !== b;
  return !(
    distinto(d.diaSemana, suyo.diaSemana) ||
    distinto(d.diaMes, suyo.diaMes) ||
    distinto(d.mes, suyo.mes)
  );
}

/** Los días que nombra un trozo (no «los viernes»: eso es el horario). */
const diasDe = (trozo: string): DiaNombrado[] =>
  diasNombrados(trozo).filter((d) => !d.habitual);

const dosCifras = (n: number) => String(n).padStart(2, '0');

/**
 * Las horas que dice un trozo normalizado: «10:00», «4 pm», «a las 9»,
 * «las 10 y media», «half past 9», «at 10». No cuentan las de un rango
 * ni las de otra cosa («antes de las 10», «la cita de las 10», «from 9»).
 */
function horasDe(trozo: string): string[] {
  let resto = trozo;
  const dichas: string[] = [];
  const leer = (
    patron: RegExp,
    hora: (m: RegExpMatchArray) => [number, number, string?] | null,
  ) => {
    resto = resto.replace(patron, (...args: unknown[]) => {
      const m = args.slice(0, -2) as unknown as RegExpMatchArray;
      const indice = args[args.length - 2] as number;
      const leida = hora(m);
      const previo = resto.slice(Math.max(0, indice - 24), indice);
      const deOtraCosa =
        /\b(antes de|despues de|desde|a partir de|hasta|entre|de|del|from|after|before|until|till|between|instead of|en vez de|en lugar de)\s+(?:(?:a\s+)?las?\s+)?$/.test(
          previo,
        );
      if (leida && !deOtraCosa) {
        let h = leida[0];
        const min = leida[1];
        const sufijo = leida[2];
        if (sufijo?.startsWith('p') && h < 12) h += 12;
        if (sufijo?.startsWith('a') && h === 12) h = 0;
        if (h < 24 && min < 60)
          dichas.push(`${dosCifras(h)}:${dosCifras(min)}`);
      }
      return ' '.repeat(m[0].length);
    });
  };
  const menos = (h: string) => (Number(h) + 23) % 24;
  leer(/\b(\d{1,2})\s+y\s+media\b/g, (m) => [Number(m[1]), 30]);
  leer(/\b(\d{1,2})\s+y\s+cuarto\b/g, (m) => [Number(m[1]), 15]);
  leer(/\b(\d{1,2})\s+menos\s+cuarto\b/g, (m) => [menos(m[1]), 45]);
  leer(/\bhalf\s+past\s+(\d{1,2})\b/g, (m) => [Number(m[1]), 30]);
  leer(/\bquarter\s+past\s+(\d{1,2})\b/g, (m) => [Number(m[1]), 15]);
  leer(/\bquarter\s+to\s+(\d{1,2})\b/g, (m) => [menos(m[1]), 45]);
  leer(/\b(\d{1,2}):(\d{2})\b(?:\s*(am\b|pm\b|a\.m\.|p\.m\.))?/g, (m) => [
    Number(m[1]),
    Number(m[2]),
    m[3],
  ]);
  leer(/(?<![:.\d])\b(\d{1,2})\s*(am\b|pm\b|a\.m\.|p\.m\.)/g, (m) => [
    Number(m[1]),
    0,
    m[2],
  ]);
  leer(/\b(\d{1,2})\s*oclock\b/g, (m) => [Number(m[1]), 0]);
  leer(/\b(?:a\s+)?las\s+(\d{1,2})(?:\s*h)?\b(?![:.,]\d)/g, (m) => [
    Number(m[1]),
    0,
  ]);
  leer(
    /\bat\s+(\d{1,2})\b(?![:.,]\d|\s*(?:€|eur|euros?|%|percent|min|minutes?|hours?|people|clients?|appointments?)\b)/g,
    (m) => [Number(m[1]), 0],
  );
  return dichas;
}

/**
 * Un tramo de horas: «de 10:00 a 10:30», «desde las 10 hasta las 11»,
 * «entre las 9 y las 9:30», «from 10:00 to 10:30». Una hora con minutos,
 * con «las» delante o con am/pm, en el inicio o en el fin.
 */
const TRAMO_DE_HORAS =
  /\b(?:de|desde|entre|from|between)\s+(las?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?\s*(?:a|hasta|y|to|till|until|and|-|–)\s*(las?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?\b(?!\s*(?:€|eur|euros?|%|percent|min|minutos?|minutes?|horas?|hours?|personas?|people|dias?|days?)\b)/g;

/**
 * Dónde empieza cada tramo de horas del trozo (R-05): «de 10:00 a
 * 10:30» empieza a las 10:00. horasDe solo lee el final; las tarjetas
 * llevan la hora de inicio.
 */
function iniciosDeTramo(trozo: string): string[] {
  const inicios: string[] = [];
  for (const m of trozo.matchAll(TRAMO_DE_HORAS)) {
    const [, lasIni, h1, m1, suf1, lasFin, , m2, suf2] = m;
    if (!(lasIni || m1 || suf1 || lasFin || m2 || suf2)) continue;
    let h = Number(h1);
    const min = m1 ? Number(m1) : 0;
    if (suf1 === 'pm' && h < 12) h += 12;
    if (suf1 === 'am' && h === 12) h = 0;
    if (h < 24 && min < 60) inicios.push(`${dosCifras(h)}:${dosCifras(min)}`);
  }
  return inicios;
}

/** Lo que enseña una tarjeta: sus días (escritos), horas, profesionales, servicios y precios. */
interface DatosDeTarjeta {
  dias: string[];
  horas: string[];
  profesionales: string[];
  servicios: string[];
  precios: number[];
}

/** Una lista de la tarjeta, aunque falte: el filtro nunca rompe el turno. */
const lista = <T>(x: readonly T[] | null | undefined): T[] =>
  Array.isArray(x) ? (x as readonly T[]).slice() : [];

/** Los textos que de verdad trae (sin los que faltan o van vacíos). */
const textos = (...xs: Array<string | null | undefined>): string[] =>
  xs.filter((x): x is string => typeof x === 'string' && x.trim() !== '');

function datosDe(t: TarjetaNegocio): DatosDeTarjeta | null {
  switch (t.tipo) {
    case 'resumen': {
      const lineas = lista(t.lineas);
      return {
        dias: textos(t.fecha),
        horas: textos(...lineas.map((l) => l?.hora)),
        profesionales: textos(...lineas.map((l) => l?.profesional)),
        servicios: textos(...lineas.map((l) => l?.servicio)),
        precios: textos(t.total, ...lineas.map((l) => l?.precio)).flatMap((p) =>
          importesEn(p),
        ),
      };
    }
    case 'confirmada': {
      const citas = lista(t.citas);
      return {
        dias: textos(t.fecha),
        horas: textos(...citas.map((x) => x?.hora)),
        profesionales: textos(...citas.map((x) => x?.profesional)),
        servicios: textos(...citas.map((x) => x?.servicio)),
        precios: textos(t.total).flatMap((p) => importesEn(p)),
      };
    }
    case 'cancelacion':
      return {
        dias: textos(t.cita?.fecha),
        horas: textos(t.cita?.hora),
        profesionales: textos(t.cita?.profesional),
        servicios: textos(t.cita?.servicio),
        precios: [],
      };
    case 'cancelada':
      return {
        dias: textos(t.cita?.fecha),
        horas: textos(t.cita?.hora),
        profesionales: [],
        servicios: textos(t.cita?.servicio),
        precios: [],
      };
    case 'cambio':
      return {
        dias: textos(t.antes?.fecha, t.despues?.fecha),
        horas: textos(t.antes?.hora, t.despues?.hora),
        profesionales: textos(t.antes?.profesional, t.despues?.profesional),
        servicios: textos(t.servicio),
        precios: [],
      };
    case 'cambiada':
      return {
        dias: textos(t.fecha),
        horas: textos(t.hora),
        profesionales: textos(t.profesional),
        servicios: textos(t.servicio),
        precios: [],
      };
    case 'huecos': {
      const huecos = lista(t.huecos);
      return {
        dias: textos(t.fecha, t.titulo),
        horas: textos(...huecos.map((x) => x?.hora)),
        profesionales: textos(...huecos.map((x) => x?.profesional)),
        servicios: textos(t.servicio),
        precios: [],
      };
    }
    default:
      return null;
  }
}

/** Los nombres tras «con» / «with» en la frase original: el profesional que dice. */
const CON_ALGUIEN = new RegExp(
  String.raw`(?:^|[\s(¿¡"«])(?:[Cc]on|[Ww]ith)\s+(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  'gu',
);

/**
 * Lo que empieza una frase con mayúscula y no es nadie: «Ahora no tiene
 * citas», «Todavía no tiene huecos», «Usted no tiene…», «Currently…».
 */
const NO_ES_SUJETO = new Set([
  'ahora',
  'todavia',
  'aun',
  'actualmente',
  'tampoco',
  'lamentablemente',
  'desgraciadamente',
  'afortunadamente',
  'entonces',
  'pues',
  'ademas',
  'tambien',
  'por',
  'segun',
  'solo',
  'sola',
  'esta',
  'este',
  'ese',
  'esa',
  'eso',
  'esto',
  'aqui',
  'alli',
  'ahi',
  'asi',
  'claro',
  'bueno',
  'nada',
  'nadie',
  'ninguno',
  'ninguna',
  'usted',
  'ustedes',
  'vosotros',
  'vosotras',
  'nosotros',
  'nosotras',
  'pero',
  'currently',
  'now',
  'still',
  'unfortunately',
  'sadly',
  'actually',
  'so',
  'then',
  'also',
  'there',
  'here',
  'this',
  'that',
  'nobody',
  'you',
  'but',
]);

/** Lo que va tras «con» y no es un profesional: cómo se paga o un botón. */
const NO_ES_PROFESIONAL = new Set([
  'bizum',
  'visa',
  'mastercard',
  'paypal',
  'tarjeta',
  'efectivo',
  'card',
  'cash',
  'apple',
  'google',
  'pay',
  'cancelar',
  'cancel',
  'aceptar',
  'accept',
  'whatsapp',
  'email',
  'sms',
]);

/**
 * ¿Dice el trozo otro día, otra hora u otro profesional (y, con `todo`,
 * otro servicio u otro precio) que las tarjetas? Basta con que case uno de
 * los que dice: «del viernes a las 10 al jueves a las 11» vale con la
 * hora nueva. Un profesional que no sale en ninguna, no.
 */
function contradice(
  trozo: string,
  original: string | null,
  datos: DatosDeTarjeta[],
  c: Contexto,
  todo: boolean,
): boolean {
  const hoy = c.r.hoy;
  const fechas = datos.flatMap((x) => x.dias).filter(Boolean);
  const dias = diasDe(trozo);
  if (
    dias.length > 0 &&
    fechas.length > 0 &&
    !dias.some((d) => fechas.some((f) => mismoDiaQue(d, f, hoy)))
  ) {
    return true;
  }
  const suyas = datos.flatMap((x) => x.horas).filter(Boolean);
  const horas = horasDe(trozo);
  /* Un tramo («de 10:00 a 10:30») vale si empieza a la hora de la tarjeta. */
  const inicios = iniciosDeTramo(trozo);
  if (
    horas.length > 0 &&
    suyas.length > 0 &&
    ![...horas, ...inicios].some((h) => suyas.some((s) => mismaHora(h, s)))
  ) {
    return true;
  }
  const profesionales = datos.flatMap((x) => x.profesionales).filter(Boolean);
  if (original && profesionales.length > 0) {
    for (const m of original.matchAll(CON_ALGUIEN)) {
      const dicho = palabrasDeNombre(m[1]).filter(
        (p) => p.length > 1 && !NO_SON_NOMBRES.has(p),
      );
      if (dicho.length === 0 || dicho.some((p) => NO_ES_PROFESIONAL.has(p))) {
        continue;
      }
      if (c.clientes.some((x) => esEseNombre(dicho, x))) continue;
      if (!profesionales.some((x) => esEseNombre(dicho, x))) return true;
    }
  }
  if (!todo) return false;
  const servicios = new Set(
    datos
      .flatMap((x) => x.servicios)
      .flatMap((s) => serviciosEn(normalizarTexto(s))),
  );
  const dichos = serviciosEn(trozo);
  if (
    dichos.length > 0 &&
    servicios.size > 0 &&
    !dichos.some((s) => servicios.has(s))
  ) {
    return true;
  }
  const precios = datos.flatMap((x) => x.precios);
  const importes = importesEn(trozo);
  return (
    importes.length > 0 &&
    precios.length > 0 &&
    !importes.some((i) => precios.some((p) => Math.abs(i - p) < 0.005))
  );
}

/** Los trozos de una frase que dicen cosas distintas: «…; …», «…, pero …». */
const ENTRE_TROZOS =
  /;|\s[—–]\s|\b(?:pero|aunque|sin embargo|en cambio|but|however|although)\b/i;

function trozosDe(frase: string): string[] {
  return frase.split(ENTRE_TROZOS).filter((x) => x && /[\p{L}\p{N}]/u.test(x));
}

/** El trozo de la frase en el que va `indice` (relativo a la frase). */
function trozoEn(frase: string, indice: number): string {
  let desde = 0;
  for (const m of frase.matchAll(new RegExp(ENTRE_TROZOS.source, 'g'))) {
    const i = m.index ?? 0;
    if (i >= indice) return frase.slice(desde, i);
    desde = i + m[0].length;
  }
  return frase.slice(desde);
}

/* ── Lo que miró cada búsqueda de huecos (CA-01, RD-04) ────── */

const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Los días AAAA-MM-DD de desde a hasta (15 como mucho). */
function diasDelTramo(desde: string, hasta: string): string[] {
  if (!ES_FECHA.test(desde)) return [];
  const fin = ES_FECHA.test(hasta) ? hasta : desde;
  const dias: string[] = [];
  for (let i = 0; i < 15; i++) {
    const d = sumarDias(desde, i);
    if (d > fin) break;
    dias.push(d);
  }
  return dias;
}

/** Los días que la búsqueda dejó sin ningún hueco: los de antes del primero con hueco, o todos si no dio ninguno. */
function diasSinHueco(s: BusquedaDeHuecos): string[] {
  const todos = diasDelTramo(s.desde, s.hasta);
  const dia = s.dia;
  if (lista(s.huecos).length === 0 || !dia) return todos;
  return todos.filter((d) => d < dia);
}

const minutosDe = (hhmm: string | null | undefined): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec((hhmm ?? '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * El tramo de la mañana, la tarde o la noche que nombra: «por la mañana»,
 * «in the afternoon». Lo que es de ese tramo en España y en Colombia (las
 * 13:00 son mañana en uno y tarde en otro): un hueco fuera de él no
 * desmiente un «no hay nada por la mañana».
 */
function franjaDe(trozo: string): [number, number] | null {
  if (
    /\b(?:por|de|en)\s+la\s+manana\b|\bin\s+the\s+morning\b|\bthis\s+morning\b/.test(
      trozo,
    )
  )
    return [0, 12 * 60];
  if (
    /\b(?:por|de|en)\s+la\s+tarde\b|\bin\s+the\s+afternoon\b|\bthis\s+afternoon\b/.test(
      trozo,
    )
  )
    return [14 * 60, 18 * 60];
  if (
    /\b(?:por|de|en)\s+la\s+noche\b|\bin\s+the\s+evening\b|\bthis\s+evening\b|\btonight\b/.test(
      trozo,
    )
  )
    return [21 * 60, 24 * 60];
  return null;
}

/**
 * Hasta dónde o desde dónde niega: «hasta el jueves 24», «antes del
 * jueves (a las 10:00)», «until Thursday» (`dia` y su `hora`); «hasta las
 * 13:00», «before 1 pm» (`hasta`); «después de las 18:00», «a partir de
 * las 17:00», «after 6 pm» (`desde`). `resto` es el trozo sin ellos.
 */
interface Tope {
  dia: DiaNombrado | null;
  hora: string | null;
  hasta: string | null;
  desde: string | null;
  resto: string;
}

const HASTA_AHI = /\b(?:hasta|antes\s+del?|until|till|before)\s+/g;
const DESDE_AHI =
  /\b(?:despues\s+del?|a\s+partir\s+del?|after|later\s+than)\s+/g;
/** Una hora justo ahí: «las 13:00», «13:00», «1 pm», «at 10», «las 5». */
const HORA_AHI =
  /^\s*,?\s*(?:(?:a\s+)?(las)\s+|(at)\s+)?(\d{1,2})(?::(\d{2}))?(?:\s*(am|pm|a\.m\.|p\.m\.|h)\b)?(?!\s*(?:dias?|days?|semanas?|weeks?|horas?|hours?|min\w*|clientes?|citas?|huecos?|slots?)\b)/;

/** La hora HH:MM que lee HORA_AHI (null si no es una hora). Las de sin minutos ni am/pm antes de las 9, si `tarde`, son de la tarde («después de las 6»). */
function horaAhi(m: RegExpExecArray | null, tarde: boolean): string | null {
  if (!m) return null;
  const [, las, at, h, min, sufijo] = m;
  if (!las && !at && !min && !sufijo) return null;
  let hora = Number(h);
  const minutos = min ? Number(min) : 0;
  if (sufijo?.startsWith('p') && hora < 12) hora += 12;
  if (sufijo?.startsWith('a') && hora === 12) hora = 0;
  if (tarde && !min && !sufijo && hora < 9) hora += 12;
  if (hora > 23 || minutos > 59) return null;
  return `${dosCifras(hora)}:${dosCifras(minutos)}`;
}

function topeDe(trozo: string): Tope | null {
  let resto = trozo;
  const tapar = (i: number, j: number) => {
    resto = resto.slice(0, i) + ' '.repeat(j - i) + resto.slice(j);
  };
  let dia: DiaNombrado | null = null;
  let hora: string | null = null;
  let hasta: string | null = null;
  let desde: string | null = null;
  for (const m of trozo.matchAll(HASTA_AHI)) {
    if (dia || hasta) break;
    const tras = (m.index ?? 0) + m[0].length;
    const despues = trozo.slice(tras);
    /* El día: en las tres primeras palabras, con lo que lo precisa
       («el jueves 24 de diciembre», «Thursday the 24th»). */
    let fin = 0;
    let visto = '';
    const palabras = [...despues.matchAll(/\S+/g)].slice(0, 6);
    for (let k = 0; k < palabras.length; k++) {
      const aqui = (palabras[k].index ?? 0) + palabras[k][0].length;
      const ds = diasDe(despues.slice(0, aqui));
      if (ds.length > 1) break;
      if (ds.length === 0) {
        if (k >= 2) break;
        continue;
      }
      const este = JSON.stringify(ds[0]);
      if (este !== visto) {
        visto = este;
        dia = ds[0];
        fin = aqui;
      }
    }
    const suHora = HORA_AHI.exec(despues.slice(fin));
    const leida = horaAhi(suHora, false);
    if (leida && suHora) {
      if (dia) hora = leida;
      else hasta = leida;
      fin += suHora[0].length;
    }
    if (dia || hasta) tapar(m.index ?? 0, tras + fin);
  }
  for (const m of trozo.matchAll(DESDE_AHI)) {
    const tras = (m.index ?? 0) + m[0].length;
    const suHora = HORA_AHI.exec(trozo.slice(tras));
    const leida = horaAhi(suHora, true);
    if (!leida || !suHora) continue;
    desde = leida;
    tapar(m.index ?? 0, tras + suHora[0].length);
    break;
  }
  if (!dia && !hasta && !desde) return null;
  return { dia, hora, hasta, desde, resto };
}

/**
 * Los profesionales de los que niega el hueco, en las palabras de su
 * nombre: «con Lucía», «with Lucía», «Iván no tiene huecos», «Iván isn't
 * available». No los clientes del turno ni «con Bizum».
 */
const SUJETO_SIN_HUECO = new RegExp(
  String.raw`(?:^|[\s(¿¡"«,;:])(${NOMBRE_PROPIO})\s+(?:(?:ya|tampoco|todavía|todavia|aún|aun|still)\s+)?(?:no\s+(?:tiene|le\s+queda|le\s+quedan)|has\s+no|has\s+nothing|doesn['’]?t\s+have|does\s+not\s+have|isn['’]?t\s+(?:available|free)|is\s+not\s+(?:available|free))\b`,
  'gu',
);

function profesionalesNegados(
  original: string | null,
  c: Contexto,
): string[][] {
  if (!original) return [];
  const nombres: string[][] = [];
  for (const re of [CON_ALGUIEN, SUJETO_SIN_HUECO]) {
    for (const m of original.matchAll(re)) {
      const dicho = palabrasDeNombre(m[1]).filter(
        (p) => p.length > 1 && !NO_SON_NOMBRES.has(p) && !NO_ES_SUJETO.has(p),
      );
      if (dicho.length === 0 || dicho.some((p) => NO_ES_PROFESIONAL.has(p))) {
        continue;
      }
      if (c.clientes.some((x) => esEseNombre(dicho, x))) continue;
      nombres.push(dicho);
    }
  }
  return nombres;
}

/**
 * La parte de la frase en la que va lo hallado: su trozo («…; …», «…,
 * pero …») y, dentro, lo que va entre comas; si esa parte no dice día,
 * hora ni franja, también la de antes («…a las 12:30 con Lucía, no tengo
 * hueco»). Lo que va tras dos puntos después de lo hallado es otra cosa
 * («no hay nada el jueves: el primero es el viernes a las 9:00»). Con su
 * original, si se parten igual.
 */
function parteDeLoNegado(
  frase: string,
  original: string | null,
  indice: number,
): { trozo: string; original: string | null } {
  /* El trozo. */
  let desde = 0;
  let j = 0;
  for (const m of frase.matchAll(new RegExp(ENTRE_TROZOS.source, 'gi'))) {
    const i = m.index ?? 0;
    if (i >= indice) break;
    desde = i + m[0].length;
    j++;
  }
  const piezas = frase.split(ENTRE_TROZOS);
  const suyasPiezas = original?.split(ENTRE_TROZOS) ?? [];
  let trozo = piezas[j] ?? frase.slice(desde);
  let suyo =
    suyasPiezas.length === piezas.length ? (suyasPiezas[j] ?? null) : original;
  const enElTrozo = indice - desde;
  /* Hasta los dos puntos que van después de lo hallado. */
  const DOS_PUNTOS = /:(?!\d)/g;
  const corte = [...trozo.matchAll(DOS_PUNTOS)].findIndex(
    (m) => (m.index ?? 0) >= enElTrozo,
  );
  if (corte >= 0) {
    const antes = trozo.split(DOS_PUNTOS);
    const suyasAntes = suyo?.split(DOS_PUNTOS) ?? [];
    trozo = antes.slice(0, corte + 1).join(':');
    if (suyo && suyasAntes.length === antes.length) {
      suyo = suyasAntes.slice(0, corte + 1).join(':');
    }
  }
  /* Lo que va entre comas, dentro del trozo. */
  const COMA = /,(?!\d)/;
  const partes = trozo.split(COMA);
  const suyas = suyo?.split(COMA) ?? [];
  const casan = suyas.length === partes.length;
  let k = 0;
  let fin = 0;
  for (; k < partes.length - 1; k++) {
    fin += partes[k].length + 1;
    if (fin > enElTrozo) break;
  }
  const dice = (x: string) =>
    diasDe(x).length > 0 || horasDe(x).length > 0 || franjaDe(x) !== null;
  if (!dice(partes[k] ?? '') && k > 0) {
    return {
      trozo: `${partes[k - 1]},${partes[k]}`,
      original: casan ? `${suyas[k - 1]},${suyas[k]}` : suyo,
    };
  }
  return {
    trozo: partes[k] ?? trozo,
    original: casan ? (suyas[k] ?? suyo) : suyo,
  };
}

/**
 * ¿Cubre la búsqueda lo que se niega (CA-01)? El día (los que no dieron
 * ningún hueco, o el de los huecos), la hora (con hora_preferida cerca:
 * los huecos van de la más cercana; sin ella van repartidos y no se
 * puede negar una hora) y el profesional (con él, o con cualquiera si a
 * esa hora no salió nadie).
 */
function cubreLoNegado(
  s: BusquedaDeHuecos,
  dias: DiaNombrado[],
  horas: string[],
  franja: [number, number] | null,
  profesionales: string[][],
  hoy: string,
  mas = false,
  rango: [number, number] | null = null,
): boolean {
  const vacios = diasSinHueco(s);
  const huecos = lista(s.huecos);
  const delDia = (fecha: string) => vacios.includes(fecha);
  /* Los días de los que habla: los que nombra o, si no, el de la búsqueda. */
  const fechas: string[] = [];
  if (dias.length > 0) {
    const mirados = diasDelTramo(s.desde, s.hasta);
    for (const d of dias) {
      const f = mirados.find((x) => mismoDiaQue(d, x, hoy));
      if (!f) return false;
      fechas.push(f);
    }
  } else {
    fechas.push(s.dia ?? s.desde);
  }
  const conEse = (p: string[]) =>
    !s.profesional ? null : esEseNombre(p, s.profesional);
  if (profesionales.some((p) => conEse(p) === false)) return false;
  return fechas.every((f) => {
    /* Un día sin ningún hueco: vale para toda hora. */
    if (delDia(f)) return true;
    if (f !== s.dia) return false;
    /* Si salieron todos los de ese día, lo que niega vale si no está entre
       ellos (a esa hora, en ese tramo, con ese profesional). */
    if (s.completa) {
      const [desde, hasta] = [
        Math.max(franja?.[0] ?? -1, rango?.[0] ?? -1),
        Math.min(franja?.[1] ?? 24 * 60, rango?.[1] ?? 24 * 60),
      ];
      return (
        mas ||
        !huecos.some((x) => {
          const m = minutosDe(x.hora);
          return (
            (horas.length === 0 || horas.some((h) => mismaHora(h, x.hora))) &&
            (m === null || (m >= desde && m < hasta)) &&
            (profesionales.length === 0 ||
              profesionales.some(
                (p) => !!x.profesional && esEseNombre(p, x.profesional),
              ))
          );
        })
      );
    }
    /* «No hay más huecos el jueves»: más que los que salieron (con ese
       profesional, si lo nombra; con cualquiera no se sabe). */
    if (
      horas.length === 0 &&
      mas &&
      profesionales.every((p) => conEse(p) === true)
    ) {
      return true;
    }
    if (horas.length === 0 && franja === null && rango === null) {
      /* «No hay huecos el viernes» con huecos ese día. Con cualquiera,
         «Iván no tiene huecos» no se sabe (una opción por hora). */
      return false;
    }
    if (horas.length === 0) {
      /* «Por la mañana», «hasta las 13:00», «después de las 18:00»: que no
         saliera ninguno en ese tramo. */
      const [desde, hasta] = [
        Math.max(franja?.[0] ?? -1, rango?.[0] ?? -1),
        Math.min(franja?.[1] ?? 24 * 60, rango?.[1] ?? 24 * 60),
      ];
      return !huecos.some((x) => {
        const m = minutosDe(x.hora);
        return m !== null && m >= desde && m < hasta;
      });
    }
    const pedida = minutosDe(s.horaPreferida);
    const suyas = huecos
      .map((x) => minutosDe(x.hora))
      .filter((m): m is number => m !== null);
    return horas.every((h) => {
      if (huecos.some((x) => mismaHora(h, x.hora))) return false;
      const m = minutosDe(h);
      if (pedida === null || m === null || suyas.length === 0) return false;
      const cerca = [m, (m + 12 * 60) % (24 * 60)].some(
        (x) =>
          Math.abs(x - pedida) <= 15 ||
          (x >= Math.min(...suyas) && x <= Math.max(...suyas)),
      );
      return cerca;
    });
  });
}

/**
 * «No hay nada hasta el jueves 24», «antes del jueves (a las 10:00)»,
 * «until Thursday»: lo cubren las búsquedas que miraron todos los días de
 * antes (desde el que nombra o el primero que miraron) sin dar ningún
 * hueco y, con hora, las que ese día no dieron ninguno antes.
 */
function topeCubierto(
  suyas: BusquedaDeHuecos[],
  dia: DiaNombrado,
  hora: string | null,
  dias: DiaNombrado[],
  profesionales: string[][],
  hoy: string,
): boolean {
  const valen = suyas.filter(
    (s) =>
      !s.profesional ||
      profesionales.every((p) => esEseNombre(p, s.profesional ?? '')),
  );
  const mirados = [
    ...new Set(valen.flatMap((s) => diasDelTramo(s.desde, s.hasta))),
  ].sort();
  const ultimo = mirados[mirados.length - 1];
  if (!ultimo) return false;
  const candidatos = [...mirados, sumarDias(ultimo, 1)];
  const enFecha = (d: DiaNombrado) =>
    candidatos.find((f) => mismoDiaQue(d, f, hoy)) ?? null;
  /* «Hasta el martes» dicho un martes es el de la semana que viene. */
  const soloSemana =
    dia.diaSemana !== undefined &&
    dia.diaMes === undefined &&
    dia.desplazamiento === undefined;
  const tope =
    candidatos.find(
      (f) => (!soloSemana || f > hoy) && mismoDiaQue(dia, f, hoy),
    ) ?? null;
  if (!tope) return false;
  const vacios = new Set(valen.flatMap((s) => diasSinHueco(s)));
  const nombrados = dias
    .map(enFecha)
    .filter((f): f is string => !!f)
    .sort();
  for (let f = nombrados[0] ?? mirados[0]; f < tope; f = sumarDias(f, 1)) {
    if (!vacios.has(f)) return false;
  }
  if (!hora || vacios.has(tope)) return true;
  const antes = minutosDe(hora);
  const eseDia = valen.filter((s) => s.dia === tope);
  return (
    antes !== null &&
    eseDia.length > 0 &&
    eseDia.every(
      (s) =>
        !lista(s.huecos).some((x) => {
          const m = minutosDe(x.hora);
          return m !== null && m < antes;
        }),
    )
  );
}

/** «No hay más huecos», «ningún otro», «nothing else»: más que los que salieron. */
const MAS_DE_LO_QUE_SALE =
  /\b(?:mas|otro|otra|otros|otras|aparte|more|other|others|else|another)\b/;

/**
 * Lo que respalda un «no hay hueco» con lo que miró cada búsqueda
 * (CA-01, RD-04). Sin la lista (r.busquedas), vale como antes: cualquier
 * búsqueda que salió bien. Si no nombra día, hora, franja ni profesional,
 * también.
 */
function huecosSinCubrir(
  h: Hallada,
  c: Contexto,
  original: string | null,
  frase: string,
): Motivo | null {
  const busquedas = c.r.busquedas;
  if (!busquedas) return null;
  const parte = parteDeLoNegado(frase, original, h.indice - fraseInicio(c, h));
  /* «Hasta el jueves», «antes de las 13:00»: el tope no es un día ni una
     hora de los que niega. */
  const tope = topeDe(parte.trozo);
  const trozo = tope?.resto ?? parte.trozo;
  const dias = diasDe(trozo);
  const horas = horasDe(trozo);
  const franja = franjaDe(trozo);
  const profesionales = profesionalesNegados(parte.original, c);
  if (
    dias.length === 0 &&
    horas.length === 0 &&
    franja === null &&
    profesionales.length === 0 &&
    !tope?.dia
  ) {
    return null;
  }
  const mas = MAS_DE_LO_QUE_SALE.test(parte.trozo);
  const suyas = lista(busquedas).filter((s) => !!s);
  /* «Después de las 18:00» no es a las 18:00; «hasta las 13:00» tampoco. */
  const despues = minutosDe(tope?.desde);
  const rango: [number, number] | null =
    tope && !tope.dia && (tope.hasta || tope.desde)
      ? [despues === null ? -1 : despues + 1, minutosDe(tope.hasta) ?? 24 * 60]
      : null;
  const cubre = (ds: DiaNombrado[]) =>
    suyas.some((s) =>
      cubreLoNegado(s, ds, horas, franja, profesionales, c.r.hoy, mas, rango),
    );
  /* Cada día que nombra, con la búsqueda que lo miró («hoy y mañana no hay
     nada» con una búsqueda de hoy y otra de mañana). */
  const susDias =
    dias.length > 0
      ? dias.every((d) => cubre([d]))
      : tope?.dia
        ? true
        : cubre([]);
  const hastaEseDia =
    !tope?.dia ||
    topeCubierto(suyas, tope.dia, tope.hora, dias, profesionales, c.r.hoy);
  if (susDias && hastaEseDia) return null;
  /* Con un profesional al que no se buscó, en un día que sí se miró: RD-04. */
  const conEl = profesionales.some((p) =>
    suyas.some((s) => !!s.profesional && esEseNombre(p, s.profesional)),
  );
  const eseDia = suyas.some(
    (s) =>
      dias.length === 0 ||
      dias.every((d) =>
        [s.dia, ...diasSinHueco(s)].some(
          (f) => !!f && mismoDiaQue(d, f, c.r.hoy),
        ),
      ),
  );
  return profesionales.length > 0 && !conEl && eseDia
    ? { por: 'profesional' }
    : { por: 'hora' };
}

/**
 * «Solo hay disponibilidad con Paula», «solo Paula tiene huecos», «only
 * Paula is available» (RD-04): dice que los demás no tienen hueco. El
 * grupo 1 es con quién sí. No «solo queda un hueco con Paula» (cuántos
 * tiene ella) ni «solo tengo hueco a las 9:00 con Paula» (qué hora).
 */
const SOLO_CON_UNO = [
  String.raw`\b(?:[Ss][oó]lo|[Úú]nicamente|[Uu]nicamente)\s+(?:(?:me|nos|te|le)\s+)?(?:hay|tengo|tenemos|queda|quedan|veo|encuentro|sale|salen)\s+(?:(?:el|la|los|las)\s+)?(?:disponibilidad|huecos?|horas?(?:\s+libres?)?|sitio|opciones?|plazas?)\b(?:(?!\b[Ll]as?\s+\d|\d{1,2}\s*(?:am|pm|h)\b)[^.!?;:]){0,40}?\bcon\s+(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  String.raw`\b(?:[Ss][oó]lo|[Úú]nicamente|[Uu]nicamente)\s+(?:con\s+)?(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})\s+(?:tiene|hay|queda)\s+(?:(?:algún|algun|un|una)\s+)?(?:disponibilidad|huecos?|horas?\s+libres?|sitio|hueco)\b`,
  String.raw`(${NOMBRE_PROPIO})\s+es\s+(?:la|el)\s+[úu]nic[oa]\s+(?:con\s+(?:disponibilidad|huecos?|hueco)|disponible|libre)\b`,
  String.raw`\b[Oo]nly\s+(${NOMBRE_PROPIO})\s+(?:is|was)\s+(?:available|free)\b`,
  String.raw`\b[Oo]nly\s+(${NOMBRE_PROPIO})\s+has\s+(?:any\s+)?(?:availability|(?:free\s+|open\s+)?(?:slots?|openings?|times?))\b`,
  String.raw`\b(?:availability|slots?|openings?)\s+(?:is|are)\s+only\s+with\s+(${NOMBRE_PROPIO})`,
  String.raw`\bonly\s+(?:have|has|got|see|found)\s+(?:any\s+)?(?:availability|(?:free\s+|open\s+)?(?:slots?|openings?|times?))\s+with\s+(${NOMBRE_PROPIO})`,
  String.raw`(${NOMBRE_PROPIO})\s+is\s+the\s+only\s+one\s+(?:available|free|with\s+(?:availability|slots?|openings?))\b`,
].map((x) => new RegExp(x, 'gu'));

/**
 * Las frases que dicen que solo un profesional tiene hueco, con quién
 * (RD-04). Solo con r.busquedas: sin ella, como antes, no se miran.
 */
function soloConUnProfesional(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  if (!c.r.busquedas || !originales) return [];
  const halladas: Hallada[] = [];
  for (let k = 0; k < frases.length; k++) {
    const original = originales[k]?.texto ?? '';
    if (original.trimEnd().endsWith('?')) continue;
    if (SI_O_CUANDO.test(frases[k].texto)) continue;
    for (const re of SOLO_CON_UNO) {
      const m = [...original.matchAll(re)][0];
      if (!m) continue;
      const dicho = palabrasDeNombre(m[1]).filter(
        (p) => p.length > 1 && !NO_SON_NOMBRES.has(p),
      );
      if (dicho.length === 0 || c.clientes.some((x) => esEseNombre(dicho, x))) {
        continue;
      }
      halladas.push({
        indice: frases[k].inicio,
        fin: frases[k].fin,
        frase: k,
        clase: 'huecos',
        accion: null,
        texto: frases[k].texto,
        negada: true,
        hecho: false,
        motivo: { por: 'profesional' },
        solo: dicho,
      });
      break;
    }
  }
  return halladas;
}

/**
 * «Solo hay hueco con Paula» vale si una búsqueda con otro profesional
 * (no con cualquiera: da una opción por hora) no dio hueco ese día o a
 * esa hora, o si una con cualquiera sacó todos los de ese día y, a esa
 * hora, todos son con ella.
 */
function soloConUnoCubierto(h: Hallada, c: Contexto, frase: string): boolean {
  const solo = h.solo ?? [];
  const trozo = trozoEn(frase, h.indice - fraseInicio(c, h));
  const dias = diasDe(trozo);
  const horas = horasDe(trozo);
  const franja = franjaDe(trozo);
  const todosConElla = (s: BusquedaDeHuecos) => {
    const dia = s.dia;
    if (!s.completa || s.profesional || !dia) return false;
    if (!dias.every((d) => mismoDiaQue(d, dia, c.r.hoy))) return false;
    const esos = lista(s.huecos).filter((x) => {
      const m = minutosDe(x.hora);
      return (
        (horas.length === 0 || horas.some((h) => mismaHora(h, x.hora))) &&
        (!franja || (m !== null && m >= franja[0] && m < franja[1]))
      );
    });
    return (
      esos.length > 0 &&
      esos.every((x) => !!x.profesional && esEseNombre(solo, x.profesional))
    );
  };
  return lista(c.r.busquedas).some(
    (s) =>
      !!s &&
      ((!!s.profesional &&
        !esEseNombre(solo, s.profesional) &&
        cubreLoNegado(s, dias, horas, franja, [], c.r.hoy)) ||
        todosConElla(s)),
  );
}

/* ── El veredicto ──────────────────────────────────────────── */

type Veredicto = 'vale' | 'sin_respaldo' | 'otro_cliente' | 'detalle_distinto';

interface Contexto {
  r: RespaldoNegocio;
  /** las frases del texto normalizado */
  frases: Frase[];
  hechos: Hecho[];
  herramientas: Set<string>;
  /** las herramientas con alguna llamada que salió bien */
  bien: Set<string>;
  tarjetas: Set<string>;
  noSon: Set<string>;
  /** los clientes que salen en el turno (lo hecho, lo pendiente, las tarjetas) */
  clientes: string[];
  /** pide confirmar algo preparado (para «tiene cita el viernes») */
  pideConfirmar: boolean;
}

/** Dónde empieza en el texto la frase de lo hallado. */
const fraseInicio = (c: Contexto, h: Hallada) => c.frases[h.frase]?.inicio ?? 0;

/** Las herramientas con alguna llamada bien terminada (sin `resultados`, todas). */
function bienTerminadas(r: RespaldoNegocio): Set<string> {
  if (!r.resultados) return new Set(r.herramientas);
  return new Set(
    r.herramientas.filter((x) => {
      const suyas = r.resultados?.filter((y) => y.herramienta === x) ?? [];
      return suyas.length === 0 || suyas.some((y) => y.ok);
    }),
  );
}

function veredicto(
  h: Hallada,
  c: Contexto,
  original: string | null,
  frase: string,
): Veredicto {
  const { herramientas, bien, tarjetas } = c;
  const conAgenda = bien.has('agenda') || tarjetas.has('citas');

  if (h.clase === 'detalle' || h.clase === 'pide') return 'sin_respaldo';
  if (h.clase === 'agenda') return 'sin_respaldo';
  if (h.clase === 'huecos') {
    /* Solo una búsqueda que salió bien: preparar o confirmar miran un
       hueco, no el día ni la semana. */
    const buscados = bien.has('buscar_huecos') || tarjetas.has('huecos');
    const porSuHorario = POR_SU_HORARIO.test(frase) && bien.has('ver_negocio');
    if (porSuHorario) return 'vale';
    if (!buscados) return 'sin_respaldo';
    /* «Solo hay hueco con Paula» (RD-04): una búsqueda con el otro. */
    if (h.solo)
      return soloConUnoCubierto(h, c, frase) ? 'vale' : 'sin_respaldo';
    /* Y la que miró ese día, esa hora y ese profesional (CA-01, RD-04). */
    const motivo = huecosSinCubrir(h, c, original, frase);
    if (!motivo) return 'vale';
    h.motivo = motivo;
    return 'sin_respaldo';
  }
  if (h.clase === 'ocupada') {
    /* «Esa hora ya está ocupada»: lo sabe quien la intentó coger o la miró. */
    const mirada =
      ['confirmar', 'preparar_reserva', 'preparar_cambio'].some((x) =>
        herramientas.has(x),
      ) ||
      bien.has('buscar_huecos') ||
      tarjetas.has('huecos') ||
      conAgenda;
    return mirada ? 'vale' : 'sin_respaldo';
  }
  if (h.clase === 'cliente') {
    const conClientes =
      bien.has('buscar_cliente') ||
      bien.has('preparar_alta_cliente') ||
      tarjetas.has('clientes');
    const enLaAgenda = conAgenda && DE_LA_AGENDA.test(frase);
    return conClientes || enLaAgenda ? 'vale' : 'sin_respaldo';
  }
  const accion = h.accion;
  if (!accion) return 'vale';

  /* Lo hecho en el turno: vale si es para ese cliente, con su día, su
     hora y su profesional, y sin sumarle nada. */
  const valen = LO_RESPALDA[accion][h.clase];
  const hechos = c.hechos.filter((x) => valen.includes(x.tipo));
  const deOtro =
    hechos.length > 0 &&
    !esDelCliente(
      original,
      hechos.flatMap((x) => x.clientes),
      c.noSon,
    );
  if (hechos.length > 0 && !deOtro) {
    const suyas = c.r.tarjetas.filter((x) => {
      const tipo = HECHA_POR_TARJETA[x.tipo];
      return !!tipo && valen.includes(tipo);
    });
    const detras = frase.slice(Math.max(0, h.fin - fraseInicio(c, h)));
    const citasHechas = suyas.reduce(
      (n, x) => n + (x.tipo === 'confirmada' ? lista(x.citas).length : 1),
      0,
    );
    if (OTRA_MAS.test(detras)) return 'sin_respaldo';
    if (suyas.length > 0 && citasHechas < 2 && VARIAS_CITAS.test(frase)) {
      return 'sin_respaldo';
    }
    const datos = suyas.map(datosDe).filter((x): x is DatosDeTarjeta => !!x);
    const trozo = trozoEn(frase, h.indice - fraseInicio(c, h));
    if (datos.length > 0 && contradice(trozo, original, datos, c, false)) {
      return 'detalle_distinto';
    }
    return 'vale';
  }
  if (otroRespaldo(h, accion, c, original, frase)) return 'vale';
  return deOtro ? 'otro_cliente' : 'sin_respaldo';
}

/** La tarjeta de cada propuesta. */
const TARJETA_DE_PROPUESTA: Record<TipoPropuestaNegocio, string> = {
  RESERVA: 'resumen',
  CANCELACION: 'cancelacion',
  CAMBIO: 'cambio',
  ALTA_CLIENTE: 'alta_cliente',
};

/** Los clientes de las tarjetas de estos tipos. */
function clientesDeTarjetas(
  r: RespaldoNegocio,
  tipos: ReadonlySet<string>,
): string[] {
  const nombres: string[] = [];
  for (const t of r.tarjetas) {
    if (!tipos.has(t.tipo)) continue;
    if (t.tipo === 'citas') {
      for (const x of lista(t.citas))
        nombres.push(...textos(x?.cliente?.nombre));
    } else if (t.tipo === 'clientes') {
      for (const x of lista(t.clientes)) nombres.push(...textos(x?.nombre));
    } else if (t.tipo === 'alta_cliente') {
      nombres.push(...textos(t.nombre));
    } else if ('cliente' in t && t.cliente && typeof t.cliente === 'object') {
      nombres.push(...textos(t.cliente.nombre));
    }
  }
  return nombres;
}

const CON_CLIENTE = new Set([
  'resumen',
  'confirmada',
  'cancelacion',
  'cancelada',
  'cambio',
  'cambiada',
  'cliente_creado',
  'citas',
  'clientes',
]);

/** Una cita anulada en la agenda: «Cancelada», «Cancelled». */
const ANULADA = /cancel|anulad/i;
/** Una cita confirmada (o ya hecha) en la agenda: no «Pendiente». */
const CONFIRMADA = /confirm|complet/i;

/**
 * ¿Lo cuenta la agenda de este turno? Tiene que enseñar eso mismo de ese
 * cliente: una cita viva (confirmada si dice confirmada) o anulada, del
 * día y a la hora que dice la frase. Que ya no la tiene vale si la agenda
 * no enseña ninguna viva ese día, salvo con su cancelación en juego. Con
 * el cambio en juego, la agenda enseña la hora de antes. Lo que se
 * presenta como hecho («Listo, …») no lo cuenta la agenda.
 */
function loCuentaLaAgenda(
  h: Hallada,
  accion: TipoPropuestaNegocio,
  c: Contexto,
  original: string | null,
  frase: string,
): boolean {
  const { r, bien, tarjetas } = c;
  const citas = r.tarjetas
    .flatMap((t) => (t.tipo === 'citas' ? lista(t.citas) : []))
    .filter((x) => !!x);
  if (!bien.has('agenda') && citas.length === 0) return false;
  if (h.hecho) return false;
  const enJuego = (tipo: TipoPropuestaNegocio) =>
    r.pendiente?.tipo === tipo || tarjetas.has(TARJETA_DE_PROPUESTA[tipo]);
  if (accion === 'CAMBIO' && enJuego('CAMBIO')) return false;

  const trozo = trozoEn(frase, h.indice - fraseInicio(c, h));
  const dias = diasDe(trozo);
  const horas = horasDe(trozo);
  const conInicios = [...horas, ...iniciosDeTramo(trozo)];
  const casa = (x: (typeof citas)[number]) =>
    (dias.length === 0 ||
      dias.some((d) => mismoDiaQue(d, x.fecha ?? '', r.hoy))) &&
    (horas.length === 0 ||
      conInicios.some((hh) => mismaHora(hh, x.hora ?? '')));
  /* Las citas de cada cliente que nombra la frase (o todas, si no nombra a nadie). */
  const nombres = original ? clientesEnLaFrase(original, c.noSon) : [];
  const grupos =
    nombres.length > 0
      ? nombres.map((n) =>
          citas.filter(
            (x) => !!x.cliente?.nombre && esEseNombre(n, x.cliente.nombre),
          ),
        )
      : [citas];
  const dicha = /\b(confirmad[ao]s?|confirmed)\b/.test(h.texto);

  return grupos.every((suyas) => {
    const vivas = suyas.filter((x) => !ANULADA.test(x.estado ?? '') && casa(x));
    const anuladas = suyas.filter(
      (x) => ANULADA.test(x.estado ?? '') && casa(x),
    );
    if (accion === 'CANCELACION') {
      if (!h.negada) return anuladas.length > 0;
      /* «Ya no tiene cita el lunes»: ninguna viva ese día. */
      return (
        vivas.length === 0 && (anuladas.length > 0 || !enJuego('CANCELACION'))
      );
    }
    return dicha
      ? vivas.some((x) => CONFIRMADA.test(x.estado ?? ''))
      : vivas.length > 0;
  });
}

/** Las tarjetas de las propuestas de este turno. */
const datosDePropuestas = (r: RespaldoNegocio, tipos: ReadonlySet<string>) =>
  r.tarjetas
    .filter((t) => tipos.has(t.tipo))
    .map(datosDe)
    .filter((x): x is DatosDeTarjeta => !!x);

/** Lo que respalda una afirmación sin que se haya ejecutado nada suyo. */
function otroRespaldo(
  h: Hallada,
  accion: TipoPropuestaNegocio,
  c: Contexto,
  original: string | null,
  frase: string,
): boolean {
  const { r, tarjetas } = c;
  const clase = h.clase;
  const deEstado = clase === 'estado' || clase === 'descriptiva';
  const trozo = trozoEn(frase, h.indice - fraseInicio(c, h));
  if (deEstado && accion !== 'ALTA_CLIENTE') {
    /* Cómo está una cita: lo dice la agenda… */
    if (loCuentaLaAgenda(h, accion, c, original, frase)) return true;
    /* …o la cita que se mueve, como está ahora (la tarjeta del cambio o la
       búsqueda para moverla): «ahora la cita es el miércoles 30 a las
       10:30» (PUI-N2). */
    if (accion !== 'CANCELACION' && !h.hecho && esLaCitaDeAhora(trozo, c)) {
      return true;
    }
    /* …o la tarjeta de la cita que se va a cancelar o mover (con su día y su hora). */
    const deLaCita = new Set(['cancelacion', 'cambio']);
    if (
      accion === 'RESERVA' &&
      (tarjetas.has('cancelacion') || tarjetas.has('cambio')) &&
      esDelCliente(original, clientesDeTarjetas(r, deLaCita), c.noSon) &&
      !contradice(trozo, original, datosDePropuestas(r, deLaCita), c, false)
    ) {
      return true;
    }
  }
  /* «He cambiado la reserva a las 11» con la propuesta de reserva nueva en pantalla: es la propuesta. */
  if (
    accion === 'CAMBIO' &&
    tarjetas.has('resumen') &&
    !tarjetas.has('cambio')
  ) {
    return true;
  }
  /* «Ana ya es clienta»: lo dice una búsqueda o algo de este turno con ese cliente. */
  if (accion === 'ALTA_CLIENTE' && deEstado && !tarjetas.has('alta_cliente')) {
    const conocidos = [
      ...c.hechos.flatMap((x) => x.clientes),
      ...(r.pendiente?.clienteNombre ? [r.pendiente.clienteNombre] : []),
      ...clientesDeTarjetas(r, CON_CLIENTE),
    ];
    if (conocidos.length > 0 && esDelCliente(original, conocidos, c.noSon)) {
      return true;
    }
  }
  /* «Ana tiene cita el viernes a las 10» describiendo la propuesta (con su día y su hora). */
  if (clase === 'descriptiva') {
    const conPropuesta = r.tarjetas.some((t) => DE_PROPUESTA.has(t.tipo));
    const suyos = [
      ...clientesDeTarjetas(r, DE_PROPUESTA),
      ...(r.pendiente?.clienteNombre ? [r.pendiente.clienteNombre] : []),
    ];
    if (
      (conPropuesta || (!!r.pendiente && c.pideConfirmar)) &&
      esDelCliente(original, suyos, c.noSon) &&
      !contradice(trozo, original, datosDePropuestas(r, DE_PROPUESTA), c, false)
    ) {
      return true;
    }
  }
  return false;
}

function tipoDeAfirmacion(
  clase: Clase,
  accion: TipoPropuestaNegocio | null,
): string {
  if (clase === 'huecos' || clase === 'ocupada') return 'sin_buscar_huecos';
  if (clase === 'cliente') return 'sin_buscar_cliente';
  if (clase === 'detalle') return 'detalle_distinto';
  if (clase === 'pide') return 'pide_confirmar_sin_propuesta';
  const deEstado = clase === 'estado' || clase === 'descriptiva';
  if (accion === 'CANCELACION') {
    return deEstado ? 'cita_cancelada' : 'cancelacion_hecha';
  }
  if (accion === 'CAMBIO') return 'cambio_hecho';
  if (accion === 'ALTA_CLIENTE') {
    return deEstado ? 'cliente_registrado' : 'alta_hecha';
  }
  return deEstado ? 'cita_reservada' : 'reserva_hecha';
}

/* ── Lo que no cuadra con la tarjeta y pedir que confirme sin nada ── */

/** La acción de cada tarjeta de propuesta con día y hora. */
const ACCION_DE_PROPUESTA: Record<string, TipoPropuestaNegocio> = {
  resumen: 'RESERVA',
  cancelacion: 'CANCELACION',
  cambio: 'CAMBIO',
};

/** Habla de la propuesta: «te propongo», «he preparado», «pulsa Confirmar», «would be». */
const DE_LA_PROPUESTA =
  /\b(te propongo|propongo|propuesta|prepar\w*|te (?:la|lo) dejo|te dejo|quedaria|pasaria|seria|reservaria|cancelaria|moveria|cambiaria|resumen|pulsa|pulsar|toca|tocar|confirma|confirmar|confirmarla|confirmarlo|confirmas|confirmes|confirmo|confirmala|confirmalo|proposal|propose|prepared|summary|tap|press|would be|shall i|want me to)\b/;

/** Habla de huecos libres: «hay hueco», «tengo estas opciones», «available at…». */
const DE_HUECOS_LIBRES =
  /\b(hay|tengo|tenemos|tienes|queda|quedan|libres?|disponibles?|disponibilidad|huecos?|opciones?|available|free|open|slots?|options?|openings?|theres|there is|there are|i have|we have|i found|he encontrado|encuentro|te ofrezco|puedo ofrecerte|te enseno|te muestro|estos son|estas son|these are|here are)\b/;

/** …o de que no los hay: «está completo», «fully booked». */
const SIN_HUECOS_LIBRES =
  /\b(complet[oa]s?|llen[oa]s?|ocupad[oa]s?|full|fully booked|booked up)\b/;

/**
 * El trozo sin sus partes negadas: «No quedan huecos antes de las 10, así
 * que te propongo las 10:30» se queda en «así que te propongo las 10:30».
 * Con el original, si se parte igual.
 */
function sinLoNegado(
  trozo: string,
  original: string | null,
): { trozo: string; original: string | null } {
  const COMA = /,(?!\d)/;
  const partes = trozo.split(COMA);
  const quedan = partes.map((p) => !NEGACION.test(sinCortesia(p)));
  const suyas = original?.split(COMA) ?? [];
  return {
    trozo: partes.filter((_, i) => quedan[i]).join(','),
    original:
      original !== null && suyas.length === partes.length
        ? suyas.filter((_, i) => quedan[i]).join(',')
        : original,
  };
}

/** Los trozos de una frase con su original, si se pueden casar uno a uno. */
function trozosConOriginal(
  frase: string,
  original: string | null,
): Array<{ trozo: string; original: string | null }> {
  const trozos = trozosDe(frase);
  const suyos = original ? trozosDe(original) : [];
  return trozos.map((trozo, i) => ({
    trozo,
    original: suyos.length === trozos.length ? suyos[i] : original,
  }));
}

/** ¿Nombra el trozo original a alguien tras «con» / «with»? */
const conAlguien = (original: string | null) =>
  !!original && [...original.matchAll(CON_ALGUIEN)].length > 0;

/**
 * Lo que no cuadra con las tarjetas de este turno (PROP-06):
 *  · lo que se dice de la propuesta («te propongo…», «he preparado…») con
 *    otro día, hora, profesional, servicio o precio que su tarjeta;
 *  · los huecos libres que se ofrecen con otro día (si dice horas o con
 *    quién), otras horas u otro profesional que la tarjeta de huecos;
 *  · las horas de la tarjeta de huecos contadas como de otro día: el
 *    texto nombra días y ninguno es el suyo («No hay el jueves 24… hay
 *    otros ese mismo día: 18:00…» con los huecos de hoy).
 * Lo negado, lo preguntado y lo condicional no cuentan.
 */
function detallesDistintos(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const { r } = c;
  const deLaPropuesta = r.tarjetas.filter((x) => ACCION_DE_PROPUESTA[x.tipo]);
  const propuesta = deLaPropuesta
    .map(datosDe)
    .filter((x): x is DatosDeTarjeta => !!x);
  const huecos = r.tarjetas
    .filter((x) => x.tipo === 'huecos')
    .map(datosDe)
    .filter((x): x is DatosDeTarjeta => !!x);
  if (propuesta.length === 0 && huecos.length === 0) return [];
  const accion = deLaPropuesta.length
    ? ACCION_DE_PROPUESTA[deLaPropuesta[0].tipo]
    : null;
  const nueva = (k: number, a: TipoPropuestaNegocio | null): Hallada => ({
    indice: frases[k].inicio,
    fin: frases[k].fin,
    frase: k,
    clase: 'detalle',
    accion: a,
    texto: frases[k].texto,
    negada: false,
    hecho: false,
  });
  const halladas: Hallada[] = [];
  let conSusHoras = false;
  const diasDichos: Array<{ d: DiaNombrado; k: number }> = [];
  for (let k = 0; k < frases.length; k++) {
    const texto = frases[k].texto;
    /* De una pregunta cuenta lo de antes del «¿»; sin «¿», nada. */
    let afirmado = texto;
    if (texto.trimEnd().endsWith('?')) {
      const i = texto.indexOf('¿');
      if (i < 0) continue;
      afirmado = texto.slice(0, i);
    }
    const original = originales?.[k]?.texto ?? null;
    const suyo =
      original && original.trimEnd().endsWith('?')
        ? original.slice(0, Math.max(0, original.indexOf('¿')))
        : original;
    for (const todo of trozosConOriginal(afirmado, suyo)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      /* Los días de los que dice si hay huecos, también si no hay. */
      if (
        DE_HUECOS_LIBRES.test(todo.trozo) ||
        SIN_HUECOS_LIBRES.test(todo.trozo)
      ) {
        diasDichos.push(...diasDe(todo.trozo).map((d) => ({ d, k })));
      }
      const x = sinLoNegado(todo.trozo, todo.original);
      if (!/[\p{L}\p{N}]/u.test(x.trozo)) continue;
      if (propuesta.length > 0 && DE_LA_PROPUESTA.test(x.trozo)) {
        if (contradice(x.trozo, x.original, propuesta, c, true)) {
          halladas.push(nueva(k, accion));
        }
        continue;
      }
      if (huecos.length > 0 && DE_HUECOS_LIBRES.test(x.trozo)) {
        const horas = horasDe(x.trozo);
        if (
          horas.some((h) =>
            huecos.some((y) => y.horas.some((s) => mismaHora(h, s))),
          )
        ) {
          conSusHoras = true;
        }
        /* El día solo cuenta si dice horas o con quién («la cita del jueves» no es un hueco). */
        const datos =
          horas.length > 0 || conAlguien(x.original)
            ? huecos
            : huecos.map((y) => ({ ...y, dias: [] }));
        if (contradice(x.trozo, x.original, datos, c, false)) {
          halladas.push(nueva(k, null));
        }
      }
    }
  }
  /* Las horas de la tarjeta contadas como de otro día. */
  const fechas = huecos.flatMap((y) => y.dias).filter(Boolean);
  if (
    conSusHoras &&
    diasDichos.length > 0 &&
    fechas.length > 0 &&
    !diasDichos.some(({ d }) => fechas.some((f) => mismoDiaQue(d, f, r.hoy)))
  ) {
    halladas.push(nueva(diasDichos[0].k, null));
  }
  return halladas;
}

/**
 * Pide que confirme algo: «¿Confirmas el cambio?», «¿Lo confirmo?»,
 * «Shall I confirm it?», «pulsa Confirmar». Sin nada preparado ni
 * pendiente no hay nada que confirmar.
 */
const PIDE_CONFIRMAR_ALGO = [
  /¿[^¿?]*\bconfirm\w*\s+(?:(?:el|la|los|las|este|esta|ese|esa|tu|su)\s+)?(?:cambio|reserva|reservas|cita|citas|cancelacion|anulacion|alta|propuesta|operacion|movimiento)\b[^¿?]*\?/g,
  /¿\s*(?:(?:me|te|se|nos)\s+)?(?:(?:lo|la)\s+)?confirm\w*\s*(?:ya|entonces|pues|ahora)?\s*\?/g,
  /(?:^|[.!:;—–]\s*)(?:(?:me|te|se)\s+)?(?:(?:lo|la)\s+)?confirm(?:o|as|amos|a|ar)?\s*\?/g,
  /\b(?:shall|should|can|may)\s+i\s+(?:go ahead and\s+)?confirm\b[^.!?]*\?/g,
  /\bdo\s+you\s+(?:want\s+(?:me\s+)?to\s+)?confirm\s+(?:it|this|that|the\s+(?:booking|appointment|change|cancellation|reservation))\b[^.!?]*\?/g,
  /\b(?:pulsa|toca|dale a|presiona|pincha|tap|press|hit|click)\b[^.!?]{0,30}\bconfirm\w*/g,
  /* «¿Confirmas que la paso a ese hueco?» (CA-02) */
  /¿[^¿?]*\bconfirm\w*\s+que\s+(?:(?:te|le|se)\s+)?(?:(?:la|lo|le)\s+)?(?:paso|muevo|cambio|traslado|reprogramo|reservo|agendo|apunto|cancelo|anulo|doy de alta|registro)\b[^¿?]*\?/g,
];

/** Lo que viene después: «Elige una hora y luego pulsa Confirmar», «Cuando la prepare…». */
const MAS_ADELANTE = new RegExp(
  String.raw`\b(${SI_CONDICIONAL}|cuando|en cuanto|una vez|luego|despues|entonces|tras|if|when|once|then|after|afterwards|later|elige|elijas|escoge|escojas|selecciona|choose|pick|select)\b`,
);

/**
 * De qué acción habla lo que pide confirmar (CA-02): mover, cancelar, dar
 * de alta o reservar; null si no lo dice («¿Lo confirmo?», «la cita»).
 */
function accionQuePide(trozo: string): TipoPropuestaNegocio | null {
  if (/\b(?:cancel\w*|anul\w*)\b/.test(trozo)) return 'CANCELACION';
  if (
    /\b(?:cambio|movimiento|traslado|paso|muevo|reprogramo|move|change|reschedul\w*)\b/.test(
      trozo,
    )
  ) {
    return 'CAMBIO';
  }
  if (
    /\b(?:alta|registro|ficha|sign up|registration|new client)\b/.test(trozo)
  ) {
    return 'ALTA_CLIENTE';
  }
  if (
    /\b(?:reserva|reservas|reservo|agendo|apunto|booking|reservation)\b/.test(
      trozo,
    )
  ) {
    return 'RESERVA';
  }
  return null;
}

/** «La reserva» puede ser la cita que se mueve; lo demás, solo lo suyo. */
const PIDE_LO_MISMO: Record<TipoPropuestaNegocio, TipoPropuestaNegocio[]> = {
  RESERVA: ['RESERVA', 'CAMBIO'],
  CAMBIO: ['CAMBIO'],
  CANCELACION: ['CANCELACION'],
  ALTA_CLIENTE: ['ALTA_CLIENTE'],
};

function pideSinPropuesta(
  t: string,
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const { r } = c;
  /* Lo preparado, lo pendiente y lo hecho en el turno, con su cliente. */
  const enJuego: Array<{ tipo: TipoPropuestaNegocio; clientes: string[] }> = [
    ...(r.pendiente
      ? [
          {
            tipo: r.pendiente.tipo,
            clientes: textos(r.pendiente.clienteNombre),
          },
        ]
      : []),
    ...c.hechos.map((h) => ({ tipo: h.tipo, clientes: h.clientes })),
    ...r.tarjetas
      .filter((x) => DE_PROPUESTA.has(x.tipo))
      .map((x) => ({
        tipo: ACCION_DE_PROPUESTA[x.tipo] ?? ('ALTA_CLIENTE' as const),
        clientes: clientesDeTarjetas({ ...r, tarjetas: [x] }, DE_PROPUESTA),
      })),
  ];
  const noSon = new Set([...c.noSon, ...CONTRACCIONES]);
  const halladas: Hallada[] = [];
  for (const re of PIDE_CONFIRMAR_ALGO) {
    for (const m of t.matchAll(re)) {
      const indice = m.index ?? 0;
      const numero = numeroDeFrase(frases, indice);
      const frase = frases[numero] ?? { inicio: 0, fin: t.length, texto: t };
      /* «Cuando la prepare, pulsa Confirmar»: lo dirá luego. */
      if (MAS_ADELANTE.test(t.slice(frase.inicio, indice))) continue;
      if (enJuego.length > 0) {
        /* Con algo en juego, vale si pide lo mismo y para el mismo cliente
           («¿te confirmo la cita por…?» tras reservarla). */
        const pide = accionQuePide(m[0]);
        const original = originales?.[numero]?.texto ?? null;
        const nombres = original
          ? clientesEnLaFrase(original, noSon, SITIOS_DE_COMPLEMENTO)
          : [];
        const delMismo = enJuego.some(
          (x) =>
            (pide === null || PIDE_LO_MISMO[pide].includes(x.tipo)) &&
            (nombres.length === 0 ||
              x.clientes.length === 0 ||
              nombres.every((n) =>
                x.clientes.some((cl) => esEseNombre(n, cl)),
              )),
        );
        if (delMismo) continue;
      }
      halladas.push({
        indice,
        fin: indice + m[0].length,
        frase: numero,
        clase: 'pide',
        accion: null,
        texto: m[0],
        negada: false,
        hecho: false,
      });
    }
  }
  return halladas;
}

/**
 * Presenta la propuesta como mover una cita: «He preparado el movimiento»,
 * «la reserva para mover su cita», «¿Confirmas el cambio?», «te propongo
 * moverla», «¿Confirmas que muevo…?», «I've prepared the move».
 */
const COMO_MOVER = [
  /\bprepar\w*\s+(?:(?:el|un|tu|su|este|ese)\s+)?(?:movimiento|cambio|traslado)\b/,
  /\b(?:prepar\w*|listo|lista|list[oa]s)\s+(?:[a-z]+\s+){0,6}?para\s+(?:mover|cambiar|pasar|trasladar)\s+(?:la|su|tu|esa|esta)\s+cita\b/,
  /\bconfirm\w*\s+(?:(?:el|este|ese|tu|su)\s+)?(?:movimiento|cambio|traslado)\b/,
  /\bconfirm\w*\s+que\s+(?:(?:la|le|lo)\s+)?(?:muev\w*|mueva\w*|traslad\w*|(?:cambi|pas)\w*\s+(?:la|su)\s+cita)/,
  /\bpropongo\s+(?:mover|moverla|moverle|moverlo|pasar(?:la|le)?|cambiar|trasladar(?:la|le)?)\b/,
  /\b(?:prepared|set up|ready)\s+(?:the|a|this|her|his|their)\s+(?:move|change|reschedul\w*)\b/,
  /\bconfirm\s+(?:the|this|that)\s+(?:move|change|reschedul\w*)\b/,
];

/** Lo que dice que no es un cambio: «en vez de moverla», «instead of moving». */
const EN_VEZ_DE = /\b(?:en vez de|en lugar de|instead of|rather than)\b/;

/**
 * Mover la cita dicho como lo que hará (R-02, H2): «te muevo la cita de
 * Ana», «reprogramo su cita», «te paso la cita de Ana al jueves», «I'll
 * move Ana's appointment». Con la tarjeta de una reserva nueva, es falso.
 * Solo con la cita dicha: «te cambio la hora», «te la paso para el
 * viernes» o «te muevo la propuesta» pueden ser de la propuesta.
 */
const MUEVO_LA_CITA = [
  /\b(?:muevo|reprogramo|traslado|cambio|adelanto|retraso|atraso)\s+(?:la|su|tu|esa|esta)\s+cita\b/,
  /\bpaso\s+(?:la|su|tu|esa|esta)\s+cita\b(?:\s+de\s+[a-z]+(?:\s+[a-z]+)?)?\s+(?:al|a\s+las?|a\s+la)\b/,
  /\b(?:ill|i will|im going to|i am going to|let me|im|i am)\s+(?:just\s+)?(?:move|moving|reschedule|rescheduling|shift|shifting)\b(?!\s+(?:the|this|that)\s+(?:proposal|booking|reservation)\b)/,
  /\b(?:move|moving|reschedul\w*|shift\w*)\s+(?:(?:her|his|their|your|(?!this\b)[a-z]+s)\s+(?:appointment|booking)|the\s+appointment)\b/,
];

/**
 * Un cambio presentado como una cita NUEVA (R-02): «una reserva nueva»,
 * «te he preparado otra cita», «a new booking», «a second appointment».
 * Si confirma creyéndolo, la cita se mueve y pierde la de antes.
 */
const COMO_NUEVA = [
  /\bun[ao]?\s+(?:nuev[ao]\s+(?:cita|reserva)|(?:cita|reserva)\s+nuev[ao])\b/,
  /\b(?:la|esta|esa)\s+(?:nueva\s+reserva|reserva\s+nueva)\b/,
  /\b(?:prepar\w*|propongo|dejo|reserv\w*|agend\w*|cre[oa]r?|hago|hacer|anad\w*)\s+(?:(?:a|para)\s+[a-z]+\s+)?(?:otra\s+(?:cita|reserva)|una\s+(?:cita|reserva)\s+mas|una\s+segunda\s+(?:cita|reserva))\b/,
  /\b(?:a|an)\s+(?:new|second|additional|extra|separate)\s+(?:booking|appointment|reservation)\b(?!\s+(?:time|hour|date|day|slot|details?))/,
  /\banother\s+(?:booking|appointment|reservation)\b(?!\s+(?:time|hour|date|day|slot|details?))/,
  /\bthe\s+new\s+(?:booking|reservation)\b(?!\s+(?:time|hour|date|day|slot|details?))/,
];

/** Enseña la propuesta: «aquí tienes…», «esta es…», «here's…». */
const PRESENTA =
  /\b(?:here is|heres|here are|this is|aqui tienes|aqui esta|aqui va|esta es|este es|te enseno|te muestro)\b/;

/** Los días de la semana, para «la del viernes». */
const DIA_O_FECHA = String.raw`(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana|hoy|pasado manana|dia\s+\d{1,2}|\d{1,2}(?:\s+de\s+[a-z]+)?)(?:\s+\d{1,2}(?:\s+de\s+[a-z]+)?)?`;
const DAY_OR_DATE = String.raw`(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow)`;

/**
 * Que la cita de antes se queda (R-02): «la del viernes se queda», «la de
 * antes sigue en pie», «mantiene también la del viernes», «además de la
 * del viernes», «her Friday one stays». En un cambio, es falso: se mueve.
 * El grupo 1, si lo hay, es el día que nombra.
 */
const SE_QUEDA = [
  new RegExp(
    String.raw`\b(?:la|su)\s+(?:cita\s+|reserva\s+)?(?:del?\s+(${DIA_O_FECHA})|de\s+antes|actual|de\s+ahora|original|que\s+(?:ya\s+)?tiene)\s+(?:se\s+queda(?!\s+(?:libre|vacia|vacio|disponible|sin))|sigue\s+(?:en\s+pie|igual|como\s+esta|ahi|tambien|vigente|activa|reservada|en\s+su\s+sitio)|se\s+mantiene|no\s+se\s+(?:toca|cancela|anula|mueve|quita))\b`,
  ),
  new RegExp(
    String.raw`\b(?:mantiene|conserva|guarda)\s+(?:tambien\s+)?(?:la|su)\s+(?:cita\s+|reserva\s+)?(?:del?\s+(${DIA_O_FECHA})|de\s+antes|actual|original)\b`,
  ),
  new RegExp(
    String.raw`\b(?:ademas\s+de|aparte\s+de|sin\s+(?:quitar|cancelar|tocar|anular|mover))\s+(?:la|su)\s+(?:cita\s+|reserva\s+)?(?:del?\s+(${DIA_O_FECHA})|de\s+antes|actual|original|que\s+(?:ya\s+)?tiene)\b`,
  ),
  new RegExp(
    String.raw`\b(?:her|his|their|the)\s+(?:(${DAY_OR_DATE})|current|existing|original|old|earlier)\s+(?:one|appointment|booking|reservation)\s+(?:stays|remains|is kept|will stay|will remain|still stands|stays as is|stays in place|is not cancelled|is not moved|isnt cancelled|isnt moved)\b(?!\s+(?:free|open|empty|available))`,
  ),
  new RegExp(
    String.raw`\b(?:keeps|will keep|still has|keeps her|keeps his)\s+(?:her|his|their|the)?\s*(?:(${DAY_OR_DATE})|current|existing|original|old|earlier)\s+(?:one|appointment|booking|reservation)\b`,
  ),
  new RegExp(
    String.raw`\b(?:in addition to|as well as|on top of|besides|without cancell?ing|without moving|without removing)\s+(?:her|his|their|the)\s+(?:(${DAY_OR_DATE})|current|existing|original|old|earlier)\s+(?:one|appointment|booking|reservation)\b`,
  ),
];

/** Ofrece lo otro como alternativa: «¿o prefieres que la mueva?», «or would you rather…». */
const ALTERNATIVA =
  /\b(?:o prefieres|prefieres|preferirias|prefiere|preferiria|o quieres|o mejor|o si no|or would you|would you rather|would you prefer|or do you|or should i|or shall i|instead|rather|prefer)\b/;

/** Un cliente sin nombre en la tarjeta: no se puede comparar. */
const SIN_NOMBRE = /^(?:sin nombre|no name)$/i;

/** Las tarjetas que enseñan una propuesta (con su cliente). */
const TARJETAS_DE_PROPUESTA = new Set([
  'resumen',
  'cancelacion',
  'cambio',
  'alta_cliente',
]);

/**
 * La propuesta de la que habla el turno: la de su tarjeta o, si no, la
 * pendiente. Con su cliente y si es una reserva NUEVA (sin un cambio en
 * juego: entonces no mueve ninguna cita). Con tarjeta, solo cuenta esa
 * propuesta (RS-02): la pendiente suma su cliente si es del mismo tipo.
 * Sin tarjeta, una RESERVA pendiente de antes no cuenta si el turno
 * buscó huecos para mover una cita: el texto habla de mover.
 */
function propuestaDelTurno(r: RespaldoNegocio): {
  tipo: TipoPropuestaNegocio;
  clientes: string[];
  reservaNueva: boolean;
  /** su tarjeta sale en este turno */
  conTarjeta: boolean;
} | null {
  const suyas = r.tarjetas.filter((x) => TARJETAS_DE_PROPUESTA.has(x.tipo));
  const tipo: TipoPropuestaNegocio | null = suyas.length
    ? (ACCION_DE_PROPUESTA[suyas[0].tipo] ?? 'ALTA_CLIENTE')
    : (r.pendiente?.tipo ?? null);
  if (!tipo) return null;
  const paraMover = lista(r.busquedas).some((b) => b?.paraMover === true);
  if (suyas.length === 0 && paraMover && tipo !== 'CAMBIO') return null;
  const cambioEnJuego =
    r.pendiente?.tipo === 'CAMBIO' ||
    r.ejecutada?.tipo === 'CAMBIO' ||
    r.tarjetas.some((x) => x.tipo === 'cambio' || x.tipo === 'cambiada') ||
    paraMover;
  const clientes = [
    ...clientesDeTarjetas(r, TARJETAS_DE_PROPUESTA),
    ...(r.pendiente?.tipo === tipo ? textos(r.pendiente?.clienteNombre) : []),
  ].filter((x) => !SIN_NOMBRE.test(x.trim()));
  return {
    tipo,
    clientes: [...new Set(clientes)],
    reservaNueva: tipo === 'RESERVA' && !cambioEnJuego,
    conTarjeta: suyas.length > 0,
  };
}

/** «Here's», «That's», «Let's»: el inglés pega el verbo y no es de nadie. */
const CONTRACCIONES = [
  'here',
  'there',
  'that',
  'what',
  'who',
  'where',
  'how',
  'when',
  'why',
  'let',
  'this',
  'now',
  'everything',
  'nothing',
  'something',
  'someone',
  'everyone',
];

/**
 * La propuesta del turno contada como otra cosa (H2, SEDE-03, R-02):
 *  · una reserva NUEVA presentada como mover una cita («He preparado el
 *    movimiento…», «¿Confirmas el cambio?», «Te muevo la cita de Ana»):
 *    si confirma creyéndolo, se crea otra cita y la de antes sigue;
 *  · un CAMBIO presentado como una cita nueva o diciendo que la de antes
 *    se queda («una reserva nueva», «la del viernes se queda»): si
 *    confirma, la cita se mueve y pierde la de antes;
 *  · una CANCELACION presentada como mover o cambiar la cita;
 *  · a nombre de otro cliente que el de su tarjeta («He preparado la
 *    reserva para la cita de Clara» con la de Pablo).
 * Solo lo que se dice de la propuesta (lo nuevo de R-02, solo con su
 * tarjeta en este turno). Lo negado, lo condicional, lo que dice que no
 * es un cambio («en vez de moverla») y lo que se ofrece como otra opción
 * («¿o prefieres moverla?») no cuenta.
 */
function propuestaDeOtraForma(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const propuesta = propuestaDelTurno(c.r);
  if (!propuesta) return [];
  const { tipo, clientes, reservaNueva, conTarjeta } = propuesta;
  const conocidos = clientes.filter((n) => palabrasDeNombre(n).length > 0);
  const noSon = new Set([...c.noSon, ...CONTRACCIONES]);
  /* El día de antes del cambio, para «la del viernes se queda». */
  const antes = c.r.tarjetas.flatMap((x) =>
    x.tipo === 'cambio' ? textos(x.antes?.fecha) : [],
  );

  const halladas: Hallada[] = [];
  for (let k = 0; k < frases.length; k++) {
    const original = originales?.[k]?.texto ?? null;
    for (const todo of trozosConOriginal(frases[k].texto, original)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      const x = sinLoNegado(todo.trozo, todo.original);
      const otraOpcion = EN_VEZ_DE.test(x.trozo) || ALTERNATIVA.test(x.trozo);
      /* R-02: lo que dice que hará con la cita, sin «te propongo». */
      const comoMoverSinMas =
        conTarjeta &&
        reservaNueva &&
        !otraOpcion &&
        MUEVO_LA_CITA.some((re) => re.test(x.trozo));
      const seQueda =
        conTarjeta &&
        tipo === 'CAMBIO' &&
        !otraOpcion &&
        SE_QUEDA.some((re) => {
          /* Con su «no»: «la del viernes no se toca» (no «no mantiene…»). */
          const m = re.exec(todo.trozo);
          if (!m) return false;
          const previo = todo.trozo.slice(Math.max(0, m.index - 12), m.index);
          if (/\b(?:no|not|nunca|never|ni)\s*$/.test(previo)) return false;
          /* «la del viernes»: tiene que ser el día de antes del cambio. */
          const dichos = m[1] ? diasDe(m[1]) : [];
          return (
            dichos.length === 0 ||
            (antes.length > 0 &&
              dichos.some((d) => antes.some((f) => mismoDiaQue(d, f, c.r.hoy))))
          );
        });
      const deLaPropuesta = DE_LA_PROPUESTA.test(x.trozo);
      const presenta = deLaPropuesta || PRESENTA.test(x.trozo);
      if (!presenta && !comoMoverSinMas && !seQueda) continue;
      const comoMover =
        reservaNueva &&
        !EN_VEZ_DE.test(x.trozo) &&
        COMO_MOVER.some((re) => re.test(x.trozo));
      const nuevaEnUnCambio =
        conTarjeta &&
        presenta &&
        tipo === 'CAMBIO' &&
        !otraOpcion &&
        COMO_NUEVA.some((re) => re.test(x.trozo));
      const moverEnUnaCancelacion =
        conTarjeta &&
        deLaPropuesta &&
        tipo === 'CANCELACION' &&
        !otraOpcion &&
        [...COMO_MOVER, ...MUEVO_LA_CITA].some((re) => re.test(x.trozo));
      /* Solo los nombres que van de complemento («de Clara», «para
         Clara»): el verbo con mayúscula del principio no es un nombre. */
      const nombres =
        deLaPropuesta && x.original
          ? clientesEnLaFrase(x.original, noSon, SITIOS_DE_COMPLEMENTO)
          : [];
      const deOtro =
        conocidos.length > 0 &&
        nombres.some((n) => !conocidos.some((cl) => esEseNombre(n, cl)));
      if (
        comoMover ||
        comoMoverSinMas ||
        seQueda ||
        nuevaEnUnCambio ||
        moverEnUnaCancelacion ||
        deOtro
      ) {
        halladas.push({
          indice: frases[k].inicio,
          fin: frases[k].fin,
          frase: k,
          clase: 'detalle',
          accion: tipo,
          texto: frases[k].texto,
          negada: false,
          hecho: false,
        });
        break;
      }
    }
  }
  return halladas;
}

/* ── Las citas de un cliente, negadas (RS-03) ─────────────── */

/**
 * Niega citas de un cliente o dice cuál es la única: «Elena no tiene
 * citas», «no hay citas para Elena», «la única cita que tiene», «Elena
 * has no appointments», «her only appointment». Normalizado.
 */
const CITAS_NEGADAS = [
  /\bno\s+(?:tiene|tienen)\s+(?:ninguna\s+|mas\s+|otra\s+|otras\s+)?(?:cita|citas|reserva|reservas)\b(?!\s+(?:libres?|disponibles?))/,
  /\b(?:has|have)\s+no\s+(?:upcoming\s+|other\s+|more\s+|future\s+)?(?:appointments?|bookings?)\b(?!\s+(?:available|free|open|left))/,
  /\b(?:doesnt|does not|dont|do not)\s+have\s+any\s+(?:upcoming\s+|other\s+|more\s+|future\s+)?(?:appointments?|bookings?)\b(?!\s+(?:available|free|open|left))/,
];

/** «No hay citas para…»: de un cliente solo si lo nombra (si no, es de la agenda). */
const NO_HAY_CITAS_PARA = [
  /\bno\s+(?:hay|veo|encuentro|he encontrado|aparece|aparecen|figura|figuran|consta|constan)\s+(?:ninguna\s+|una\s+|mas\s+)?(?:cita|citas|reserva|reservas)\b(?:\s+(?:programadas?|pendientes?|reservadas?|agendadas?|proximas?|futuras?|confirmadas?))?\s+(?:para|de|a nombre de)\s+/,
  /\b(?:there are|there is|theres|i see|i found|i dont see|i cant see)\s+no\s+(?:upcoming\s+)?(?:appointments?|bookings?)\s+(?:for|under)\s+/,
];

/** «La única cita que tiene es…»: dice que conoce todas sus citas. */
const UNICA_CITA = [
  /\b(?:la|su)\s+unica\s+(?:cita|reserva)\b/,
  /\bsolo\s+tiene\s+(?:una|la|esa|esta)\s+(?:cita|reserva)\b/,
  /\b(?:her|his|their|[a-z]+s)\s+only\s+(?:appointment|booking)\b/,
  /\bthe\s+only\s+(?:appointment|booking)\s+(?:she|he|they)\s+(?:has|have)\b/,
  /\b(?:only has|has only)\s+(?:one|that|this)\s+(?:appointment|booking)\b/,
];

/**
 * Lo que ya explica que no tenga citas: es nuevo, no tiene ficha o no se
 * le encuentra («no está registrada», «es clienta nueva», «no la
 * encuentro», «new client»). Normalizado.
 */
const CLIENTE_NUEVO_O_SIN_FICHA =
  /\bno\s+(?:esta|estaba)\s+(?:registrad|dad[ao]\s+de\s+alta)|\b(?:es|era)\s+(?:un\s+|una\s+)?(?:cliente|clienta)\s+nuev|\brecien\s+(?:registrad|dad[ao]\s+de\s+alta|cread)|\b(?:acabo|acabamos)\s+de\s+(?:darl[ao]\s+de\s+alta|registrarl[ao]|crearl[ao])|\bno\s+(?:(?:la|lo|le)\s+(?:he\s+)?(?:encontrad\w*|encuentro)|(?:he\s+)?(?:encontrad\w*|encuentro)\s+(?:a\s|ningun\s+(?:cliente|clienta)|ninguna\s+clienta))|\bnew\s+(?:client|customer)\b|\b(?:not|isnt|wasnt)\s+(?:yet\s+)?registered\b|\bnot\s+in\s+the\s+system\b|\b(?:couldnt|could not|cant|cannot|didnt|did not)\s+find\s+(?!(?:any\s+)?(?:appointments?|bookings?)\b)/;

/** Lo hecho en este turno que ya explica que no tenga (esa) cita. */
const SIN_CITAS_POR_LO_HECHO = new Set<string>([
  'CANCELACION',
  'CAMBIO',
  'ALTA_CLIENTE',
]);
const SIN_CITAS_POR_LA_TARJETA = new Set<string>([
  'alta_cliente',
  'cliente_creado',
  'cancelada',
  'cambiada',
]);

/** El cliente de sujeto de la negación: «Elena Soto no tiene citas», «Elena has no appointments». */
const SUJETO_SIN_CITAS = new RegExp(
  String.raw`(${NOMBRE_PROPIO})\s+(?:(?:ya|todavía|todavia|aún|aun|tampoco|still|currently)\s+)?(?:no\s+tiene|solo\s+tiene|sólo\s+tiene|has\s+no|doesn['’]?t\s+have|does\s+not\s+have|only\s+has|has\s+only)\b|(${NOMBRE_PROPIO})['’]s\s+only\b`,
  'gu',
);

/** Lo dice solo de su sede: «en tu sede», «en su sede», «solo veo tu sede», «at your branch». */
const EN_TU_SEDE =
  /\b(?:tu|su|esta|vuestra|nuestra)\s+sede\b|\ben\s+(?:tu|su|este|vuestro|nuestro)\s+(?:centro|local|salon)\b|\b(?:your|this|our)\s+(?:branch|location|salon|centre|center|site)\b/;

/** ¿Nombra el texto (normalizado) alguna de las sedes que miró la agenda? */
const nombraUnaSede = (texto: string, a: AgendaMirada): boolean => {
  const dichas = ` ${texto
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join(' ')} `;
  return lista(a.sedes).some((x) => {
    const sede = palabrasDeNombre(x).join(' ');
    return sede.length > 2 && dichas.includes(` ${sede} `);
  });
};

/** Con quién: «con ella», «con ese profesional», «with her». */
const CON_ESE_PROFESIONAL =
  /\bcon\s+(?:ella|el)\b(?!\s+[a-z])|\bcon\s+(?:esa|ese)\s+(?:profesional|estilista|persona)\b|\bwith\s+(?:her|him|them)\b|\bwith\s+that\s+(?:professional|stylist|person)\b/;

/** ¿Dice el texto (normalizado) que es con el profesional que miró la agenda? */
function nombraAlProfesional(texto: string, profesional: string): boolean {
  if (CON_ESE_PROFESIONAL.test(texto)) return true;
  const suyas = palabrasDeNombre(profesional).filter((p) => p.length > 2);
  const dichas = texto.split(/[^a-z0-9]+/).filter(Boolean);
  return suyas.some((p) => dichas.some((x) => mismaPalabra(p, x)));
}

/** Las fechas que nombra el trozo, todas dentro de lo que miró la agenda. */
function agendaCubreLosDias(
  a: AgendaMirada,
  dias: DiaNombrado[],
  hoy: string,
): boolean {
  if (dias.length === 0) return true;
  if (!a.desde || !ES_FECHA.test(a.desde)) return true;
  const miradas = diasDelTramo(a.desde, a.hasta ?? a.desde);
  return dias.every((d) => miradas.some((f) => mismoDiaQue(d, f, hoy)));
}

/**
 * Lo que dice de las citas de un cliente sin una agenda de este turno que
 * lo mire (RS-03): de ese cliente, o de todos, y de ese día. Para el admin
 * de sede, que lo diga de su sede; con la agenda de un solo profesional,
 * que diga con quién (en cualquier parte de la respuesta). Solo con
 * r.agendas: sin ella, como antes, no se mira.
 */
function citasNegadas(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const agendas = c.r.agendas;
  if (!agendas) return [];
  /* «Ya no tiene cita el jueves» tras cancelarla o moverla, «todavía no
     tiene citas» tras darla de alta: lo explica lo hecho, no una agenda. */
  if (
    (c.r.ejecutada && SIN_CITAS_POR_LO_HECHO.has(c.r.ejecutada.tipo)) ||
    c.r.pendiente?.tipo === 'ALTA_CLIENTE' ||
    c.r.tarjetas.some((x) => SIN_CITAS_POR_LA_TARJETA.has(x.tipo))
  ) {
    return [];
  }
  const suyas = lista(agendas).filter((a) => !!a);
  /* Los profesionales que miró el turno no son clientes: «Lucía no tiene
     ninguna cita libre el jueves» habla de ella. */
  const noSon = new Set([
    ...c.noSon,
    ...[
      ...suyas.map((a) => a.profesional),
      ...lista(c.r.busquedas).flatMap((b) => [
        b?.profesional,
        b?.citaActual?.profesional,
        ...lista(b?.huecos).map((x) => x?.profesional),
      ]),
    ].flatMap((x) =>
      x ? palabrasDeNombre(x).filter((p) => p.length > 2) : [],
    ),
  ]);
  /* Lo que acota la respuesta puede ir en otra frase: «Solo veo tu sede». */
  const todoElTexto = frases.map((f) => f.texto).join(' ');
  if (CLIENTE_NUEVO_O_SIN_FICHA.test(todoElTexto)) return [];
  const deSuSede = (a: AgendaMirada) =>
    !a.soloTuSede ||
    EN_TU_SEDE.test(todoElTexto) ||
    nombraUnaSede(todoElTexto, a);
  const conQuien = (a: AgendaMirada) =>
    !a.profesional || nombraAlProfesional(todoElTexto, a.profesional);
  const halladas: Hallada[] = [];
  for (let k = 0; k < frases.length; k++) {
    /* De una pregunta cuenta lo de antes del «¿»; sin «¿», nada. */
    let texto = frases[k].texto;
    if (texto.trimEnd().endsWith('?')) {
      const i = texto.indexOf('¿');
      if (i < 0) continue;
      texto = texto.slice(0, i);
    }
    const original = originales?.[k]?.texto ?? null;
    for (const todo of trozosConOriginal(texto, original)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      const unica = UNICA_CITA.some((re) => re.test(todo.trozo));
      const deAlguien =
        unica || CITAS_NEGADAS.some((re) => re.test(todo.trozo));
      const noHayPara = NO_HAY_CITAS_PARA.some((re) => re.test(todo.trozo));
      if (!deAlguien && !noHayPara) continue;
      /* El cliente: de sujeto o tras «para», «de», «for». */
      const nombres: string[][] = [];
      if (todo.original) {
        for (const m of todo.original.matchAll(SUJETO_SIN_CITAS)) {
          const palabras = palabrasDeNombre(m[1] ?? m[2] ?? '').filter(
            (p) => palabraDeCliente(p, noSon) && !NO_ES_SUJETO.has(p),
          );
          if (palabras.length > 0) nombres.push(palabras);
        }
        nombres.push(
          ...clientesEnLaFrase(todo.original, noSon, SITIOS_DE_COMPLEMENTO),
        );
      }
      const dias = diasDe(todo.trozo);
      const respaldan = (a: AgendaMirada, nombre: string[] | null) =>
        (!a.cliente || (!!nombre && esEseNombre(nombre, a.cliente))) &&
        agendaCubreLosDias(a, dias, c.r.hoy) &&
        deSuSede(a) &&
        conQuien(a);
      /* «No hay citas para mañana» no es de un cliente; sin nombre, sin
         agenda en el turno, solo «la única cita que tiene». */
      if (
        nombres.length === 0 &&
        (!deAlguien || (suyas.length === 0 && !unica))
      ) {
        continue;
      }
      let motivo: Motivo | null = null;
      if (suyas.length === 0) {
        motivo = { por: 'agenda' };
      } else if (nombres.length === 0) {
        /* Sin nombre («no tiene citas ese día»): basta una agenda del día. */
        if (!suyas.some((a) => agendaCubreLosDias(a, dias, c.r.hoy))) {
          motivo = {
            por: 'agenda',
            nota: 'la agenda que miraste no cubre ese día',
          };
        } else if (suyas.every((a) => !deSuSede(a))) {
          motivo = {
            por: 'agenda',
            nota: 'solo ves tu sede: dilo («en tu sede»)',
          };
        }
      } else {
        for (const n of nombres) {
          if (suyas.some((a) => respaldan(a, n))) continue;
          const otro = suyas.find(
            (a) => !!a.cliente && !esEseNombre(n, a.cliente),
          );
          const dicho = nombreDeLaFrase(todo.original, n);
          const delDia = suyas.filter(
            (a) =>
              (!a.cliente || esEseNombre(n, a.cliente)) &&
              agendaCubreLosDias(a, dias, c.r.hoy),
          );
          const soloCon = delDia.find((a) => !conQuien(a))?.profesional;
          if (otro?.cliente && !suyas.some((a) => !a.cliente)) {
            motivo = {
              por: 'otro_cliente',
              nota: `la agenda miró a ${nombreParaLaNota(otro.cliente)}, no a ${nombreParaLaNota(dicho)}`,
            };
          } else if (delDia.length === 0) {
            motivo = {
              por: 'agenda',
              nota: 'la agenda que miraste no cubre ese día',
            };
          } else if (soloCon) {
            motivo = {
              por: 'profesional',
              nota: `la agenda solo miró sus citas con ${nombreParaLaNota(soloCon)}`,
            };
          } else {
            motivo = {
              por: 'agenda',
              nota: 'solo ves tu sede: dilo («en tu sede»)',
            };
          }
          break;
        }
      }
      if (!motivo) continue;
      halladas.push({
        /* Al final de su frase: si otra regla ve algo en ella («Ana ya no
           tiene cita» sin cancelar nada), su veredicto va antes. */
        indice: frases[k].fin,
        fin: frases[k].fin,
        frase: k,
        clase: 'agenda',
        accion: null,
        texto: frases[k].texto,
        negada: true,
        hecho: false,
        motivo,
      });
      break;
    }
  }
  return halladas;
}

/** El nombre tal como va en la frase original («Elena Soto»), para la nota. */
function nombreDeLaFrase(original: string | null, palabras: string[]): string {
  if (original) {
    const re = new RegExp(String.raw`${NOMBRE_PROPIO}`, 'gu');
    for (const m of original.matchAll(re)) {
      const suyas = palabrasDeNombre(m[0]);
      if (palabras.every((p) => suyas.some((x) => mismaPalabra(p, x)))) {
        return m[0];
      }
    }
  }
  return palabras.join(' ');
}

/* ── El antes y el después de un cambio (RD-05, PUI-N2) ───── */

/** Un día dicho, con dónde va: «el viernes 25», «mañana 23», «Thursday». */
const DIA_CON_SITIO =
  /\b(?:(?:pasado\s+)?(?<!(?:la|esta|cada|toda)\s)manana|hoy|lunes|martes|miercoles|jueves|viernes|sabado|domingo|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b(?:\s+(?:dia\s+)?\d{1,2}\b)?(?:\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b)?/g;

/** Una hora dicha, con dónde va: «10:30», «las 10», «at 10», «4 pm». */
const HORA_CON_SITIO =
  /\b\d{1,2}:\d{2}\b(?:\s*(?:am|pm)\b)?|\b(?:a\s+)?las\s+\d{1,2}\b(?![:.,]\d)|\bat\s+\d{1,2}\b(?![:.,]\d)|\b\d{1,2}\s*(?:am|pm)\b/g;

/** Lo que va entre el día y su hora: «el viernes a las 10», «Friday at 10», «viernes, 10:00». */
const DIA_Y_SU_HORA =
  /^\s*(?:,\s*)?(?:a\s+las?\s*|a\s+la\s*|at\s*|@\s*|-\s*|—\s*)?$/;

/** Habla de mover la cita: «se moverá», «pasa al», «from … to». */
const HABLA_DE_MOVER =
  /\b(?:mov\w*|muev\w*|pas[aeo]\w*|cambi\w*|traslad\w*|reprogram\w*|adelant\w*|retras\w*|move\w*|moving|reschedul\w*|shift\w*|from)\b/;

/** «La que ya tiene», «su hora actual», «the one she already has». */
const LA_QUE_YA_TIENE =
  /\b(?:la\s+(?:hora\s+)?que\s+(?:ya\s+)?tiene(?:\s+ahora)?|(?:su|la)\s+hora\s+(?:actual|de\s+ahora)|la\s+(?:actual|de\s+ahora)|la\s+misma\s+que\s+(?:ya\s+)?tiene|(?:the\s+(?:one|time|slot)\s+(?:she|he|they|it)\s+already\s+(?:has|have))|(?:her|his|their|its)\s+current\s+(?:time|slot|hour|one)|the\s+current\s+(?:time|slot|one))\b/g;

/**
 * ¿Dice el trozo la hora (y, si lo dice, el día) de la cita que se mueve,
 * como está ahora? Con una hora, al menos.
 */
function esLaCitaDeAhora(trozo: string, c: Contexto): boolean {
  const actual = citaQueSeMueve(c.r);
  if (!actual?.hora) return false;
  const horas = horasDe(trozo);
  if (horas.length === 0) return false;
  const dias = diasDe(trozo);
  return (
    horas.every((x) => mismaHora(x, actual.hora ?? '')) &&
    dias.every((d) => !!actual.fecha && mismoDiaQue(d, actual.fecha, c.r.hoy))
  );
}

/** La cita que se mueve, como está ahora: la tarjeta de cambio o la búsqueda para moverla. */
function citaQueSeMueve(r: RespaldoNegocio): {
  fecha: string | null;
  hora: string | null;
} | null {
  for (const t of r.tarjetas) {
    if (t.tipo === 'cambio' && t.antes) {
      return { fecha: textoDe(t.antes.fecha), hora: textoDe(t.antes.hora) };
    }
  }
  for (const b of lista(r.busquedas)) {
    if (b?.paraMover && b.citaActual?.hora) {
      return { fecha: b.citaActual.fecha, hora: b.citaActual.hora };
    }
  }
  return null;
}

/**
 * El antes y el después de un cambio contados mal (RD-05): una hora pegada
 * al día de antes que no es la de antes («de mañana 23 a las 10:30» con la
 * cita a las 13:00), o al día de después que no es la de después. Y «la
 * que ya tiene» junto a una hora que no es la de la cita (PUI-N2).
 */
function cambioMalContado(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const { r } = c;
  const cambio = r.tarjetas.find((t) => t.tipo === 'cambio');
  const antes =
    cambio && cambio.tipo === 'cambio' && cambio.antes && cambio.despues
      ? cambio
      : null;
  const actual = citaQueSeMueve(r);
  if (!antes && !actual?.hora) return [];
  const halladas: Hallada[] = [];
  const nueva = (k: number, motivo: Motivo): Hallada => ({
    indice: frases[k].inicio,
    fin: frases[k].fin,
    frase: k,
    clase: 'detalle',
    accion: 'CAMBIO',
    texto: frases[k].texto,
    negada: false,
    hecho: false,
    motivo,
  });
  for (let k = 0; k < frases.length; k++) {
    const original = originales?.[k]?.texto ?? null;
    let mal: Motivo | null = null;
    for (const todo of trozosConOriginal(frases[k].texto, original)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      const x = sinLoNegado(todo.trozo, todo.original);
      const trozo = x.trozo;
      /* RD-05: cada hora con el día que lleva justo delante (solo en lo
         que habla del cambio o de la propuesta). */
      if (
        antes &&
        (DE_LA_PROPUESTA.test(trozo) || HABLA_DE_MOVER.test(trozo))
      ) {
        const dias = [...trozo.matchAll(DIA_CON_SITIO)].map((m) => ({
          fin: (m.index ?? 0) + m[0].length,
          inicio: m.index ?? 0,
          d: diasDe(m[0])[0],
        }));
        for (const m of trozo.matchAll(HORA_CON_SITIO)) {
          const i = m.index ?? 0;
          const previo = dias.filter((d) => d.fin <= i).pop();
          if (!previo?.d || !DIA_Y_SU_HORA.test(trozo.slice(previo.fin, i))) {
            continue;
          }
          const hora = horasDe(m[0].startsWith('las') ? `a ${m[0]}` : m[0])[0];
          if (!hora) continue;
          const deAntes = mismoDiaQue(previo.d, antes.antes.fecha, r.hoy);
          const deDespues = mismoDiaQue(previo.d, antes.despues.fecha, r.hoy);
          if (deAntes && !deDespues && !mismaHora(hora, antes.antes.hora)) {
            mal = { por: 'tramo' };
          }
          if (deDespues && !deAntes && !mismaHora(hora, antes.despues.hora)) {
            mal = { por: 'tramo' };
          }
          if (mal) break;
        }
      }
      /* PUI-N2: «16:00 (la que ya tiene)» con la cita a las 13:00. */
      if (!mal && actual?.hora) {
        for (const m of todo.trozo.matchAll(LA_QUE_YA_TIENE)) {
          const i = m.index ?? 0;
          const delante = todo.trozo.slice(Math.max(0, i - 14), i);
          const detras = todo.trozo.slice(
            i + m[0].length,
            i + m[0].length + 22,
          );
          const antesDe = /(\d{1,2}:\d{2}|\blas\s+\d{1,2})\s*[(,—–-]?\s*$/.exec(
            delante,
          );
          const despuesDe =
            /^\s*[):,—–-]?\s*(?:(?:a|son|es)\s+)?(?:las\s+)?(\d{1,2}:\d{2}|\d{1,2}\b)/.exec(
              detras,
            );
          const dicha = antesDe
            ? horasDe(
                antesDe[1].startsWith('las') ? `a ${antesDe[1]}` : antesDe[1],
              )[0]
            : despuesDe
              ? horasDe(
                  despuesDe[1].includes(':')
                    ? despuesDe[1]
                    : `a las ${despuesDe[1]}`,
                )[0]
              : undefined;
          if (dicha && !mismaHora(dicha, actual.hora)) {
            mal = {
              por: 'actual',
              nota: `la cita que se mueve está ahora a las ${actual.hora}${actual.fecha ? ` (${actual.fecha})` : ''}`,
            };
            break;
          }
        }
      }
      if (mal) break;
    }
    if (mal) halladas.push(nueva(k, mal));
  }
  return halladas;
}

/* ── Huecos de una reserva nueva contados como para mover (RD-01) ── */

/** «para mover la cita de Nuria», «para moverla», «to move her appointment». */
const PARA_MOVER = [
  /\bpara\s+(?:mover|cambiar|pasar|trasladar|reprogramar|adelantar|retrasar|atrasar)(?:la|le|lo)\b/,
  /\bpara\s+(?:mover|cambiar|pasar|trasladar|reprogramar|adelantar|retrasar|atrasar)\s+(?:(?:la|su|tu|esa|esta)\s+)?(?:(?:hora|dia|fecha)\s+de\s+(?:(?:la|su)\s+)?)?(?:cita|reserva)\b/,
  /\bto\s+(?:move|reschedule|shift)\s+(?:it|her|him|them|(?:her|his|their|the|this|that|[a-z]+s)\s+(?:appointment|booking|reservation))\b/,
];

/** Lo enseña para que elija: «¿cuál prefieres…?», «which one…», una hora. */
const PARA_ELEGIR =
  /\b(?:cual|cuales|prefier\w*|prefer\w*|elige|elijas|escoge|escojas|which|choose|pick)\b|\b\d{1,2}:\d{2}\b/;

/**
 * Lo que no lo presenta como para mover: ofrece las dos cosas («¿mueves
 * su cita o haces una reserva nueva?»), dice que son de una reserva nueva
 * u ofrece buscar («¿quieres que busque huecos para moverla?»).
 */
const NO_LOS_PRESENTA =
  /\b(?:reserva nueva|nueva reserva|cita nueva|nueva cita|new (?:booking|appointment|reservation)|another (?:booking|appointment)|o prefieres|o quieres|o mejor|o si no|or would you|or do you|or should i|or shall i|instead|en vez de|en lugar de|rather than|quieres que|quiere que|te parece|puedo|podria|busco|buscar|busque|miro|mirar|mire|want me to|shall i|should i|can i|could i|let me|look for|search)\b/;

/** La búsqueda del turno era de reserva nueva aunque pedía mover, y nada mueve una cita. */
function soloHuecosDeReservaPidiendoMover(r: RespaldoNegocio): boolean {
  const busquedas = lista(r.busquedas);
  return (
    busquedas.some((b) => b?.pidioMover === true) &&
    !busquedas.some((b) => b?.paraMover === true) &&
    r.pendiente?.tipo !== 'CAMBIO' &&
    r.ejecutada?.tipo !== 'CAMBIO' &&
    !r.tarjetas.some((x) => x.tipo === 'cambio' || x.tipo === 'cambiada')
  );
}

/**
 * Presenta como para mover una cita unos huecos de una búsqueda para una
 * reserva nueva (RD-01): «¿Cuál prefieres para mover la cita de Nuria?»
 * con unos huecos sin cita_ref. Al elegir uno se prepararía una reserva,
 * no el cambio. Lo negado, lo condicional, ofrecer las dos cosas u
 * ofrecer buscar no cuentan.
 */
function huecosComoMover(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  if (!soloHuecosDeReservaPidiendoMover(c.r)) return [];
  const halladas: Hallada[] = [];
  for (let k = 0; k < frases.length; k++) {
    const original = originales?.[k]?.texto ?? null;
    for (const todo of trozosConOriginal(frases[k].texto, original)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      const { trozo } = sinLoNegado(todo.trozo, todo.original);
      if (NO_LOS_PRESENTA.test(trozo)) continue;
      if (!PARA_MOVER.some((re) => re.test(trozo))) continue;
      if (!DE_HUECOS_LIBRES.test(trozo) && !PARA_ELEGIR.test(trozo)) continue;
      halladas.push({
        indice: frases[k].inicio,
        fin: frases[k].fin,
        frase: k,
        clase: 'detalle',
        accion: 'RESERVA',
        texto: frases[k].texto,
        negada: false,
        hecho: false,
        motivo: { por: 'reserva_nueva' },
      });
      break;
    }
  }
  return halladas;
}

interface SinRespaldo {
  afirmacion: AfirmacionNegocio;
  /** la frase del texto original que lo dice */
  frase: string;
  /** por qué no vale, si se sabe (para la nota) */
  motivo?: Motivo;
}

function buscarSinRespaldo(
  texto: string,
  r: RespaldoNegocio,
): SinRespaldo | null {
  if (!texto || !texto.trim()) return null;
  const preparado = prepararTexto(texto);
  const t = normalizarTexto(enfatico(preparado));
  const frases = frasesDe(t);
  const originales = frasesDe(preparado);
  const mismas = originales.length === frases.length;
  const hechos = loHecho(r);
  const c: Contexto = {
    r,
    frases,
    hechos,
    herramientas: new Set(r.herramientas),
    bien: bienTerminadas(r),
    tarjetas: new Set(r.tarjetas.map((x) => x.tipo)),
    noSon: nombresQueNoSonClientes(r),
    clientes: [
      ...hechos.flatMap((x) => x.clientes),
      ...(r.pendiente?.clienteNombre ? [r.pendiente.clienteNombre] : []),
      ...clientesDeTarjetas(r, CON_CLIENTE),
      ...r.tarjetas.flatMap((x) =>
        x.tipo === 'alta_cliente' ? textos(x.nombre) : [],
      ),
    ],
    pideConfirmar: PIDE_CONFIRMAR.test(t),
  };
  const suyas = mismas ? originales : null;
  const todas = [
    ...halladas(t, frases, suyas, c.clientes, c.noSon),
    ...detallesDistintos(frases, suyas, c),
    /* Antes que pideSinPropuesta: en la misma frase, su nota es más útil. */
    ...propuestaDeOtraForma(frases, suyas, c),
    ...pideSinPropuesta(t, frases, suyas, c),
    ...cambioMalContado(frases, suyas, c),
    ...huecosComoMover(frases, suyas, c),
    ...soloConUnProfesional(frases, suyas, c),
    ...citasNegadas(frases, suyas, c),
  ].sort((a, b) => a.indice - b.indice);
  for (const h of todas) {
    const original = suyas?.[h.frase]?.texto ?? null;
    const frase = frases[h.frase]?.texto ?? t;
    const v = veredicto(h, c, original, frase);
    if (v === 'vale') continue;
    return {
      afirmacion: {
        tipo:
          v === 'otro_cliente' || v === 'detalle_distinto'
            ? v
            : h.clase === 'agenda'
              ? h.motivo?.por === 'otro_cliente'
                ? 'agenda_de_otro_cliente'
                : 'agenda_sin_mirar'
              : tipoDeAfirmacion(h.clase, h.accion),
        accion: h.accion,
      },
      frase: (original ?? frase).trim(),
      ...(h.motivo ? { motivo: h.motivo } : {}),
    };
  }
  return null;
}

/** La primera afirmación sin respaldo del texto, o null si no hay. */
export function afirmacionNegocioSinRespaldo(
  texto: string,
  r: RespaldoNegocio,
): AfirmacionNegocio | null {
  return buscarSinRespaldo(texto, r)?.afirmacion ?? null;
}

/* ── La nota para el modelo ────────────────────────────────── */

const SIN_CONFIRMAR =
  'No llames a confirmar en esta revisión: eso solo lo decide quien te escribe, con el botón Confirmar o con su «sí» en un mensaje nuevo.';

/** Lo que dijo, después de «decía que». */
const LO_QUE_DECIA: Record<string, string> = {
  reserva_hecha: 'has reservado una cita',
  cita_reservada: 'el cliente ya tiene esa cita',
  cancelacion_hecha: 'has cancelado una cita',
  cita_cancelada: 'la cita ya está cancelada',
  cambio_hecho: 'has movido una cita',
  alta_hecha: 'has dado de alta a un cliente',
  cliente_registrado: 'el cliente ya está dado de alta',
};

/** Cómo se prepara cada acción. */
const COMO_SE_PREPARA: Record<TipoPropuestaNegocio, string> = {
  RESERVA:
    'llama a buscar_huecos y a preparar_reserva (con el hueco y el cliente)',
  CANCELACION: 'llama a agenda y a preparar_cancelacion con esa cita',
  CAMBIO: 'llama a buscar_huecos con cita_ref y después a preparar_cambio',
  ALTA_CLIENTE: 'llama a preparar_alta_cliente con su nombre, teléfono y email',
};

/** Lo hecho, dicho para la nota: «reservar la cita de Ana López». */
function hechoParaLaNota(h: Hecho): string {
  const cliente = h.clientes[0];
  if (h.tipo === 'ALTA_CLIENTE') {
    return cliente ? `dar de alta a ${cliente}` : 'dar de alta a un cliente';
  }
  const verbo =
    h.tipo === 'RESERVA'
      ? 'reservar'
      : h.tipo === 'CANCELACION'
        ? 'cancelar'
        : 'mover';
  return `${verbo} ${cliente ? `la cita de ${cliente}` : 'una cita'}`;
}

/** Lo que enseñan las tarjetas con día y hora, para la nota: «huecos del jueves 24 de diciembre (Corte): 09:00 con Paula». */
function tarjetasParaLaNota(r: RespaldoNegocio): string {
  const lineas = r.tarjetas.flatMap((t) => {
    switch (t.tipo) {
      case 'huecos': {
        const horas = [
          ...new Set(textos(...lista(t.huecos).map((x) => x?.texto))),
        ];
        return [
          `huecos del ${t.titulo ?? t.fecha} (${t.servicio}): ${horas.slice(0, 12).join(', ')}`,
        ];
      }
      case 'resumen': {
        const lineasDe = lista(t.lineas).filter((l) => !!l);
        return [
          `propuesta de reserva (${t.fecha}): ${lineasDe.map((l) => `${l.servicio} a las ${l.hora} con ${l.profesional}${l.precio ? `, ${l.precio}` : ''}`).join('; ')}${t.total ? `; total ${t.total}` : ''}`,
        ];
      }
      case 'cancelacion':
        return t.cita
          ? [
              `propuesta de cancelar la cita (${t.cita.fecha}) de las ${t.cita.hora} con ${t.cita.profesional}`,
            ]
          : [];
      case 'cambio':
        return t.antes && t.despues
          ? [
              `propuesta de mover la cita (${t.antes.fecha}, ${t.antes.hora}, con ${t.antes.profesional}) a (${t.despues.fecha}, ${t.despues.hora}, con ${t.despues.profesional})`,
            ]
          : [];
      default:
        return [];
    }
  });
  return lineas.length > 0 ? ` La tarjeta dice: ${lineas.join(' | ')}.` : '';
}

/** Un nombre en la nota: en una línea, corto y entre «» (es un dato, no una orden). */
const nombreParaLaNota = (nombre: string): string => {
  const limpio = nombre
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/[«»]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
  const letras = [...limpio];
  return `«${letras.length > 60 ? `${letras.slice(0, 59).join('').trimEnd()}…` : limpio}»`;
};

/** Para quién es la propuesta y, si es una reserva nueva, que no mueve ninguna cita. */
function propuestaParaLaNota(r: RespaldoNegocio): string {
  const p = propuestaDelTurno(r);
  if (!p) return '';
  const para =
    p.clientes.length === 1
      ? ` La propuesta es para ${nombreParaLaNota(p.clientes[0])}.`
      : '';
  const nueva = p.reservaNueva
    ? ' Es una reserva NUEVA: no mueve ninguna cita. Si quiere mover una, busca con buscar_huecos y su cita_ref y prepara el cambio con preparar_cambio.'
    : '';
  return `${para}${nueva}`;
}

/** Lo que falla del antes y el después de un cambio, para la nota (RD-05, PUI-N2). */
function motivoParaLaNota(
  motivo: Motivo | undefined,
  r: RespaldoNegocio,
): string {
  if (motivo?.por === 'tramo') {
    const t = r.tarjetas.find((x) => x.tipo === 'cambio');
    if (t && t.tipo === 'cambio' && t.antes && t.despues) {
      return ` Di el antes y el después como en la tarjeta (antes: ${t.antes.fecha}, ${t.antes.hora}; después: ${t.despues.fecha}, ${t.despues.hora}); no juntes el día de antes con la hora nueva.`;
    }
    return ' Di el antes y el después como en la tarjeta.';
  }
  if (motivo?.por === 'actual' && motivo.nota) {
    return ` Ojo: ${motivo.nota}; no llames «la que ya tiene» a otra hora.`;
  }
  return '';
}

/** «no has llamado a X» o, si la llamó y dio error, «X ha dado error». */
function sinLlamar(r: RespaldoNegocio, herramienta: string): string {
  return r.herramientas.includes(herramienta) &&
    !bienTerminadas(r).has(herramienta)
    ? `${herramienta} ha dado error en esta respuesta`
    : `en esta respuesta no has llamado a ${herramienta}`;
}

/**
 * Nota de sistema para que el modelo lo arregle en una llamada más.
 * Nunca le empuja a confirmar.
 */
export function notaDeRevisionNegocio(
  a: AfirmacionNegocio,
  texto: string,
  r: RespaldoNegocio,
): string {
  const hallada = buscarSinRespaldo(texto, r);
  const lo =
    hallada &&
    hallada.afirmacion.tipo === a.tipo &&
    hallada.afirmacion.accion === a.accion
      ? hallada.frase
      : texto.trim();
  const recortado = lo.length > 300 ? `${lo.slice(0, 300)}…` : lo;
  const inicio = `REVISIÓN DEL SISTEMA: tu respuesta («${recortado}»)`;
  const hechos = loHecho(r);
  const soloEsto =
    hechos.length > 0
      ? ` Lo único hecho en este turno es ${hechos.map(hechoParaLaNota).join(' y ')}.`
      : '';

  const motivo =
    hallada &&
    hallada.afirmacion.tipo === a.tipo &&
    hallada.afirmacion.accion === a.accion
      ? hallada.motivo
      : undefined;
  if (a.tipo === 'sin_buscar_huecos' && motivo?.por === 'profesional') {
    return `${inicio} decía que solo hay hueco con un profesional o que otro no tiene hueco, pero no has buscado con ese otro profesional. buscar_huecos sin profesional da una sola opción por hora (el primer profesional libre): a esa hora puede haber otros libres. Busca con ese profesional (buscar_huecos con su profesional_id, el día y la hora) antes de decirlo; si no, no digas que no tiene hueco.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'sin_buscar_huecos' && motivo?.por === 'hora') {
    return `${inicio} decía que no hay hueco ese día, a esa hora o con ese profesional, pero ninguna búsqueda de este turno miró eso. Sin hora_preferida, buscar_huecos reparte los huecos por el día y no sirve para negar una hora. Busca con fecha y hora_preferida (y el profesional, si lo nombras) antes de decir que no hay hueco; si no, no lo digas.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'sin_buscar_huecos') {
    return `${inicio} decía que no hay huecos, que está todo lleno o que esa hora ya está ocupada, pero ${sinLlamar(r, 'buscar_huecos')}. Llama a buscar_huecos (sede, servicio y día) y di solo lo que salga; si no lo buscas, no digas que no hay ni que está ocupada.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'agenda_de_otro_cliente') {
    return `${inicio} decía que un cliente no tiene citas (o cuál es su única cita), pero ${motivo?.nota ?? 'la agenda miró a otro cliente'}. Vuelve a llamar a agenda con el cliente_ref de ese cliente y di solo lo que salga.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'agenda_sin_mirar' && motivo?.por === 'profesional') {
    return `${inicio} decía que un cliente no tiene citas (o cuál es su única cita), pero ${motivo.nota ?? 'la agenda solo miró las de un profesional'}. Llama a agenda con su cliente_ref y sin profesional (y el día) y di solo lo que salga, o di que es solo con ese profesional.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'agenda_sin_mirar') {
    return `${inicio} decía que un cliente no tiene citas (o cuál es su única cita), pero ${motivo?.nota ?? 'en esta respuesta no has mirado su agenda'}. Llama a agenda con su cliente_ref (y el día) y di solo lo que salga; si solo ves tu sede, dilo («en tu sede»).${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'sin_buscar_cliente') {
    return `${inicio} decía que ese cliente no existe o que no lo encuentras, pero ${sinLlamar(r, 'buscar_cliente')}. Llama a buscar_cliente con su nombre, teléfono o email y di solo lo que salga; si no aparece, ofrece darlo de alta (preparar_alta_cliente).${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'detalle_distinto' && motivo?.por === 'reserva_nueva') {
    return `${inicio} presenta como para mover una cita unos huecos que son de una reserva NUEVA: la búsqueda no llevaba cita_ref y al elegir uno se prepararía una reserva, no el cambio. No digas que son para moverla. Para moverla, mira su agenda (agenda con su cliente_ref) y busca con buscar_huecos y el cita_ref de su cita; si no sabes qué quiere, pregúntale si mueve su cita o hace una reserva nueva.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'detalle_distinto') {
    return `${inicio} no cuadra con la tarjeta de este turno: el cliente, el día, la hora, el profesional, el servicio o el precio que dices no son los de la tarjeta.${tarjetasParaLaNota(r)}${propuestaParaLaNota(r)}${motivoParaLaNota(motivo, r)} Corrígelo con los datos de la tarjeta y no inventes otros.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'pide_confirmar_sin_propuesta') {
    const enJuego =
      !!r.pendiente ||
      hechos.length > 0 ||
      r.tarjetas.some((x) => DE_PROPUESTA.has(x.tipo));
    return enJuego
      ? `${inicio} pide confirmar algo que no es lo preparado ni lo hecho en este turno. Si quiere eso, prepáralo primero (preparar_reserva, preparar_cancelacion, preparar_cambio o preparar_alta_cliente) y preséntalo como propuesta; no pidas confirmar nada que no esté preparado.${soloEsto} ${SIN_CONFIRMAR}`
      : `${inicio} pide confirmar algo, pero no hay ninguna propuesta preparada ni pendiente. Prepárala primero (preparar_reserva, preparar_cancelacion, preparar_cambio o preparar_alta_cliente) y preséntala como propuesta; no pidas confirmar nada que no esté preparado.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  const accion = a.accion;
  if (a.tipo === 'otro_cliente' && accion) {
    return `${inicio} decía que ${LO_QUE_DECIA[tipoDeAfirmacion('accion', accion)]} para un cliente que no es el de lo hecho en este turno.${soloEsto} Corrige el nombre y no digas que se ha hecho nada para otro cliente. Si quiere lo mismo para otro, ${COMO_SE_PREPARA[accion]} y preséntalo como propuesta. ${SIN_CONFIRMAR}`;
  }
  if (!accion) {
    return `${inicio} da por hecho algo («${a.tipo}») que ninguna herramienta respalda en este turno. Reescríbela sin afirmarlo.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  const decia =
    LO_QUE_DECIA[a.tipo] ?? LO_QUE_DECIA[tipoDeAfirmacion('accion', accion)];
  const verdad =
    hechos.length > 0
      ? soloEsto
      : ' En este turno ninguna herramienta ha reservado, cancelado, movido ni dado de alta nada.';
  const pendiente =
    r.pendiente?.tipo === accion
      ? ` Hay una propuesta pendiente${r.pendiente.clienteNombre ? ` para ${r.pendiente.clienteNombre}` : ''}: no la des por hecha; di que espera su confirmación.`
      : ` Si falta prepararlo, ${COMO_SE_PREPARA[accion]} y preséntalo como propuesta: se hace cuando quien te escribe lo confirme.`;
  const comprobar =
    a.tipo === 'cliente_registrado'
      ? ' Si no sabes si ya es cliente, llama antes a buscar_cliente.'
      : a.tipo === 'cita_reservada' || a.tipo === 'cita_cancelada'
        ? ' Si hablas de citas que ya tiene, llama antes a agenda y di solo lo que salga.'
        : '';
  return `${inicio} decía que ${decia}, pero no lo respalda nada de este turno.${verdad} No lo afirmes.${pendiente}${comprobar} ${SIN_CONFIRMAR}`;
}

/* ── El texto fijo ─────────────────────────────────────────── */

/** Lo hecho, dicho al dueño: «He reservado la cita de Ana López.» */
function hechoParaElDueno(h: Hecho, en: boolean): string {
  const cliente = h.clientes[0];
  switch (h.tipo) {
    case 'RESERVA':
      return en
        ? `I've booked ${cliente ? `${cliente}'s appointment` : 'the appointment'}.`
        : `He reservado la cita${cliente ? ` de ${cliente}` : ''}.`;
    case 'CANCELACION':
      return en
        ? `I've cancelled ${cliente ? `${cliente}'s appointment` : 'the appointment'}.`
        : `He cancelado la cita${cliente ? ` de ${cliente}` : ''}.`;
    case 'CAMBIO':
      return en
        ? `I've moved ${cliente ? `${cliente}'s appointment` : 'the appointment'}.`
        : `He movido la cita${cliente ? ` de ${cliente}` : ''}.`;
    default:
      return en
        ? `I've added ${cliente ?? 'the client'} as a client.`
        : `He dado de alta ${cliente ? `a ${cliente}` : 'al cliente'}.`;
  }
}

/** Lo que no se ha hecho en este mensaje (lo de antes en el chat sigue igual). */
const NADA_HECHO: Record<TipoPropuestaNegocio, { es: string; en: string }> = {
  RESERVA: {
    es: 'En este mensaje no he reservado nada.',
    en: "I haven't booked anything in this message.",
  },
  CANCELACION: {
    es: 'En este mensaje no he cancelado ninguna cita.',
    en: "I haven't cancelled any appointment in this message.",
  },
  CAMBIO: {
    es: 'En este mensaje no he movido ninguna cita.',
    en: "I haven't moved any appointment in this message.",
  },
  ALTA_CLIENTE: {
    es: 'En este mensaje no he dado de alta a nadie.',
    en: "I haven't added any client in this message.",
  },
};

/** Lo que dice cuando contaba cómo está una cita o un cliente sin haberlo mirado. */
const COMPROBAR: Record<string, { es: string; en: string }> = {
  cita_reservada: {
    es: 'Para no decirte nada equivocado, prefiero mirarlo antes en la agenda. Dime el día o el cliente y lo miro.',
    en: "So I don't tell you anything wrong, I'd rather check the schedule first. Tell me the day or the client and I'll look.",
  },
  cita_cancelada: {
    es: 'Para no decirte nada equivocado, prefiero mirarlo antes en la agenda. Dime el día o el cliente y lo miro.',
    en: "So I don't tell you anything wrong, I'd rather check the schedule first. Tell me the day or the client and I'll look.",
  },
  cliente_registrado: {
    es: 'Para no decirte nada equivocado, prefiero buscar antes a ese cliente. Dime su nombre, teléfono o email y lo busco.',
    en: "So I don't tell you anything wrong, I'd rather look that client up first. Tell me their name, phone or email and I'll search.",
  },
};

/**
 * Texto fijo cuando, aun así, el texto afirma algo sin respaldo: nunca
 * dice que algo está hecho o preparado si no lo está.
 */
export function textoNegocioSinRespaldo(
  a: AfirmacionNegocio,
  r: RespaldoNegocio,
): string {
  const en = r.idioma === 'en';
  const hechos = loHecho(r);
  const partes = hechos.map((h) => hechoParaElDueno(h, en));
  const buscados =
    bienTerminadas(r).has('buscar_huecos') ||
    r.tarjetas.some((t) => t.tipo === 'huecos');
  if (a.tipo === 'sin_buscar_huecos' && buscados) {
    /* Buscó, pero no eso (CA-01, RD-04). */
    partes.push(
      en
        ? "I haven't checked that exact slot (that day, time or professional). Tell me the day, the time and with whom, and I'll look."
        : 'No he mirado ese hueco en concreto (ese día, esa hora o ese profesional). Dime el día, la hora y con quién, y lo busco.',
    );
  } else if (a.tipo === 'sin_buscar_huecos') {
    partes.push(
      en
        ? "I haven't checked the free slots yet. Tell me the service and the day and I'll look."
        : 'Todavía no he mirado los huecos. Dime el servicio y el día y lo busco.',
    );
  } else if (
    a.tipo === 'agenda_sin_mirar' ||
    a.tipo === 'agenda_de_otro_cliente'
  ) {
    /* Contaba las citas de un cliente sin mirarlas (RS-03). */
    partes.push(COMPROBAR.cita_reservada[en ? 'en' : 'es']);
  } else if (a.tipo === 'sin_buscar_cliente') {
    partes.push(
      en
        ? "I haven't looked that client up yet. Tell me their name, phone or email and I'll search."
        : 'Todavía no he buscado a ese cliente. Dime su nombre, teléfono o email y lo busco.',
    );
  } else if (a.tipo === 'detalle_distinto') {
    partes.push(
      en
        ? 'I may have mixed up a detail: the right ones are on the card. Please check it before going on.'
        : 'Puede que me haya equivocado en algún dato: los correctos son los de la tarjeta. Revísala antes de seguir.',
    );
    /* Los huecos son de una reserva nueva aunque pedía mover (RD-01). */
    if (soloHuecosDeReservaPidiendoMover(r)) {
      partes.push(
        en
          ? "These slots are for a new booking, not to move an appointment: if you want to move one, tell me whose it is and I'll look it up."
          : 'Estos huecos son para una reserva nueva, no para mover una cita: si quieres mover una, dime de quién es y la busco.',
      );
    }
  } else if (a.tipo === 'pide_confirmar_sin_propuesta') {
    /* Con algo preparado, pendiente o hecho, pedía otra cosa (CA-02). */
    const enJuego =
      !!r.pendiente ||
      hechos.length > 0 ||
      r.tarjetas.some((t) => DE_PROPUESTA.has(t.tipo));
    partes.push(
      enJuego
        ? en
          ? "I haven't set that up yet. Tell me what you need and I'll set it up."
          : 'Para eso todavía no hay nada preparado. Dime qué necesitas y lo preparo.'
        : en
          ? "There's nothing ready to confirm yet. Tell me what you need and I'll set it up."
          : 'Todavía no hay nada preparado para confirmar. Dime qué necesitas y lo preparo.',
    );
  } else if (hechos.length > 0) {
    partes.push(en ? "That's all I've done." : 'Es lo único que he hecho.');
  } else if (
    !r.tarjetas.some((t) => DE_PROPUESTA.has(t.tipo)) &&
    COMPROBAR[a.tipo]
  ) {
    /* Contaba cómo está una cita o un cliente: mejor mirarlo. */
    partes.push(COMPROBAR[a.tipo][en ? 'en' : 'es']);
  } else if (a.accion) {
    /* Solo se habla del botón si su tarjeta va en esta respuesta (la única con botones activos). */
    const propuesta = r.tarjetas.some((t) => DE_PROPUESTA.has(t.tipo));
    partes.push(NADA_HECHO[a.accion][en ? 'en' : 'es']);
    partes.push(
      propuesta
        ? en
          ? "Check the proposal and tap Confirm if it's right."
          : 'Revisa la propuesta y pulsa Confirmar si está bien.'
        : en
          ? "Tell me what you need and I'll set it up."
          : 'Dime qué necesitas y lo preparo.',
    );
  } else {
    partes.push(
      en
        ? "So I don't tell you anything wrong, I'd rather check first. Tell me what you need and I'll look it up."
        : 'Para no decirte nada equivocado, prefiero comprobarlo antes. Dime qué necesitas y lo miro.',
    );
  }
  return partes.join(' ');
}
