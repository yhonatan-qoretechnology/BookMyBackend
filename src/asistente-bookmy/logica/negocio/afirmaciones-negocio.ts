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
 *    precio que dice no son los de la tarjeta de este turno (accion: la
 *    de esa tarjeta, si se sabe);
 *  · pide_confirmar_sin_propuesta: pide que confirme («¿Confirmas el
 *    cambio?», «pulsa Confirmar») sin nada preparado (accion: null).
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
  | 'pide';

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
      const palabras = palabrasDeNombre(m[1]).filter(
        (p) => p.length > 1 && !NO_SON_NOMBRES.has(p) && !noSon.has(p),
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
  if (
    horas.length > 0 &&
    suyas.length > 0 &&
    !horas.some((h) => suyas.some((s) => mismaHora(h, s)))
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
  if (h.clase === 'huecos') {
    /* Solo una búsqueda que salió bien: preparar o confirmar miran un
       hueco, no el día ni la semana. */
    const buscados = bien.has('buscar_huecos') || tarjetas.has('huecos');
    const porSuHorario = POR_SU_HORARIO.test(frase) && bien.has('ver_negocio');
    return buscados || porSuHorario ? 'vale' : 'sin_respaldo';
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
  const casa = (x: (typeof citas)[number]) =>
    (dias.length === 0 ||
      dias.some((d) => mismoDiaQue(d, x.fecha ?? '', r.hoy))) &&
    (horas.length === 0 || horas.some((hh) => mismaHora(hh, x.hora ?? '')));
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
];

/** Lo que viene después: «Elige una hora y luego pulsa Confirmar», «Cuando la prepare…». */
const MAS_ADELANTE = new RegExp(
  String.raw`\b(${SI_CONDICIONAL}|cuando|en cuanto|una vez|luego|despues|entonces|tras|if|when|once|then|after|afterwards|later|elige|elijas|escoge|escojas|selecciona|choose|pick|select)\b`,
);

function pideSinPropuesta(t: string, frases: Frase[], c: Contexto): Hallada[] {
  const { r } = c;
  /* Con algo hecho en este turno, «¿te confirmo la cita por…?» habla de otra cosa. */
  if (
    r.pendiente ||
    c.hechos.length > 0 ||
    r.tarjetas.some((x) => DE_PROPUESTA.has(x.tipo))
  ) {
    return [];
  }
  const halladas: Hallada[] = [];
  for (const re of PIDE_CONFIRMAR_ALGO) {
    for (const m of t.matchAll(re)) {
      const indice = m.index ?? 0;
      const numero = numeroDeFrase(frases, indice);
      const frase = frases[numero] ?? { inicio: 0, fin: t.length, texto: t };
      /* «Cuando la prepare, pulsa Confirmar»: lo dirá luego. */
      if (MAS_ADELANTE.test(t.slice(frase.inicio, indice))) continue;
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
 * juego: entonces no mueve ninguna cita).
 */
function propuestaDelTurno(r: RespaldoNegocio): {
  tipo: TipoPropuestaNegocio;
  clientes: string[];
  reservaNueva: boolean;
} | null {
  const suyas = r.tarjetas.filter((x) => TARJETAS_DE_PROPUESTA.has(x.tipo));
  const tipo: TipoPropuestaNegocio | null = suyas.length
    ? (ACCION_DE_PROPUESTA[suyas[0].tipo] ?? 'ALTA_CLIENTE')
    : (r.pendiente?.tipo ?? null);
  if (!tipo) return null;
  const cambioEnJuego =
    r.pendiente?.tipo === 'CAMBIO' ||
    r.ejecutada?.tipo === 'CAMBIO' ||
    r.tarjetas.some((x) => x.tipo === 'cambio' || x.tipo === 'cambiada');
  const clientes = [
    ...clientesDeTarjetas(r, TARJETAS_DE_PROPUESTA),
    ...textos(r.pendiente?.clienteNombre),
  ].filter((x) => !SIN_NOMBRE.test(x.trim()));
  return {
    tipo,
    clientes: [...new Set(clientes)],
    reservaNueva: tipo === 'RESERVA' && !cambioEnJuego,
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
 * La propuesta del turno contada como otra cosa (H2, SEDE-03):
 *  · una reserva NUEVA presentada como mover una cita («He preparado el
 *    movimiento…», «¿Confirmas el cambio?»): si confirma creyéndolo, se
 *    crea otra cita y la de antes sigue;
 *  · a nombre de otro cliente que el de su tarjeta («He preparado la
 *    reserva para la cita de Clara» con la de Pablo).
 * Solo lo que se dice de la propuesta. Lo negado, lo condicional y lo
 * que dice que no es un cambio («en vez de moverla») no cuenta.
 */
function propuestaDeOtraForma(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const propuesta = propuestaDelTurno(c.r);
  if (!propuesta) return [];
  const { tipo, clientes, reservaNueva } = propuesta;
  const conocidos = clientes.filter((n) => palabrasDeNombre(n).length > 0);
  const noSon = new Set([...c.noSon, ...CONTRACCIONES]);

  const halladas: Hallada[] = [];
  for (let k = 0; k < frases.length; k++) {
    const original = originales?.[k]?.texto ?? null;
    for (const todo of trozosConOriginal(frases[k].texto, original)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      const x = sinLoNegado(todo.trozo, todo.original);
      if (!DE_LA_PROPUESTA.test(x.trozo)) continue;
      const comoMover =
        reservaNueva &&
        !EN_VEZ_DE.test(x.trozo) &&
        COMO_MOVER.some((re) => re.test(x.trozo));
      /* Solo los nombres que van de complemento («de Clara», «para
         Clara»): el verbo con mayúscula del principio no es un nombre. */
      const nombres = x.original
        ? clientesEnLaFrase(x.original, noSon, SITIOS_DE_COMPLEMENTO)
        : [];
      const deOtro =
        conocidos.length > 0 &&
        nombres.some((n) => !conocidos.some((cl) => esEseNombre(n, cl)));
      if (comoMover || deOtro) {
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

interface SinRespaldo {
  afirmacion: AfirmacionNegocio;
  /** la frase del texto original que lo dice */
  frase: string;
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
    ...pideSinPropuesta(t, frases, c),
    ...propuestaDeOtraForma(frases, suyas, c),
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
            : tipoDeAfirmacion(h.clase, h.accion),
        accion: h.accion,
      },
      frase: (original ?? frase).trim(),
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

  if (a.tipo === 'sin_buscar_huecos') {
    return `${inicio} decía que no hay huecos, que está todo lleno o que esa hora ya está ocupada, pero ${sinLlamar(r, 'buscar_huecos')}. Llama a buscar_huecos (sede, servicio y día) y di solo lo que salga; si no lo buscas, no digas que no hay ni que está ocupada.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'sin_buscar_cliente') {
    return `${inicio} decía que ese cliente no existe o que no lo encuentras, pero ${sinLlamar(r, 'buscar_cliente')}. Llama a buscar_cliente con su nombre, teléfono o email y di solo lo que salga; si no aparece, ofrece darlo de alta (preparar_alta_cliente).${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'detalle_distinto') {
    return `${inicio} no cuadra con la tarjeta de este turno: el cliente, el día, la hora, el profesional, el servicio o el precio que dices no son los de la tarjeta.${tarjetasParaLaNota(r)}${propuestaParaLaNota(r)} Corrígelo con los datos de la tarjeta y no inventes otros.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'pide_confirmar_sin_propuesta') {
    return `${inicio} pide confirmar algo, pero no hay ninguna propuesta preparada ni pendiente. Prepárala primero (preparar_reserva, preparar_cancelacion, preparar_cambio o preparar_alta_cliente) y preséntala como propuesta; no pidas confirmar nada que no esté preparado.${soloEsto} ${SIN_CONFIRMAR}`;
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
  if (a.tipo === 'sin_buscar_huecos') {
    partes.push(
      en
        ? "I haven't checked the free slots yet. Tell me the service and the day and I'll look."
        : 'Todavía no he mirado los huecos. Dime el servicio y el día y lo busco.',
    );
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
  } else if (a.tipo === 'pide_confirmar_sin_propuesta') {
    partes.push(
      en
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
