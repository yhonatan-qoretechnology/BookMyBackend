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
       turno. «Ana tiene cita el viernes» vale además junto a una
       propuesta que se enseña o se pide confirmar.
     · «no hay huecos», «está todo lleno»: solo con buscar_huecos
       en este turno (o lo que revalida el hueco).
     · «no existe ese cliente», «no encuentro a Ana»: solo con
       buscar_cliente en este turno.
   No cuentan las propuestas («Te propongo…», «¿Lo reservo?»,
   «Pulsa Confirmar y queda reservada»), lo negado, lo que va en
   una pregunta o tras un «si», ni lo que pasará («quedará»).
============================================================ */

import { normalizarTexto } from '../afirmaciones';
import { normalizarClave } from '../horario';
import { DIA_DE_LA_SEMANA } from '../tiempo';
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
 *    haberlo buscado (accion: null).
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
 */
type Clase =
  | 'accion'
  | 'resultado'
  | 'estado'
  | 'descriptiva'
  | 'huecos'
  | 'cliente';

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
const SUELTA = String.raw`(?=\s*(?:[.!:—–]|$)|\s+(?:para|for|con|with|el|on|at|to|a las|a|manana|hoy|tomorrow|today)\b)`;
/** Sin verbo, al empezar: «Cita creada», «Listo, reserva de Ana confirmada». */
const SIN_VERBO = String.raw`(?<=^|[.!?¡¿:,;—–]\s*|\b(?:listo|lista|hecho|hecha|perfecto|perfecta|vale|ok|genial)\s+)(?:(?:la|su|tu|el)\s+)?`;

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
];

/* ── Lo que no afirma ──────────────────────────────────────── */

const NEGACION =
  /\b(no|not|nunca|never|tampoco|aun no|todavia no|nada|nothing|isnt|arent|wasnt|werent|hasnt|havent|hadnt|didnt|dont|doesnt|cant|cannot|wont|couldnt)\b/;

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

/** Delante de un pretérito que también es subjuntivo: «¿quieres que le reserve…?». */
const SUBJUNTIVO =
  /\b(que|si|cuando|quieres|prefieres|quieras|prefieras|puedo|podria|antes de|hasta|en cuanto)\b/;

/** El sujeto no es una cita: una hora, un hueco, la agenda, la propuesta… */
const SUJETO_AJENO =
  /\b(hueco|huecos|slot|slots|spot|spots|agenda|calendario|horario|schedule|calendar|propuesta|resumen|proposal|summary|pago|payment|correo|email|telefono|phone|recordatorio|reminder|aviso|notificacion|notification|busqueda|search|precio|price)\b|^\s*(?:(?:las|la|the)\s+)?\d{1,2}(?::\d{2})?\s|^\s*(?:la|esa|esta|that|this|the)\s+(?:hora|time)\b/;

/** Habla de las citas en general: «las citas que reservas quedan confirmadas». */
const GENERICO =
  /\b((las|los|todas las)\s+(citas|reservas)\s+que|(bookings|appointments)\s+(that|you make)|normalmente|siempre|generalmente|usually|always|normally)\b/;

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
 * Lo que va antes de `indice` en su frase, desde la última pausa o la
 * última palabra que empieza otra oración («porque», «but»…).
 */
function antesEnLaFrase(t: string, indice: number): string {
  const antes = t.slice(Math.max(0, indice - 40), indice);
  let corte = -1;
  for (let i = antes.length - 1; i >= 0; i--) {
    const c = antes[i];
    if (!',.;:!?¡¿'.includes(c)) continue;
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
 * de «a.m.» no corta la frase; un salto de línea tras una palabra sí
 * («Ana López⏎Cita confirmada»). Un emoji es un espacio («✅ Reservado»).
 */
function prepararTexto(texto: string): string {
  return texto
    .replace(/(?:\p{Extended_Pictographic}|\uFE0F|\u200D)+/gu, ' ')
    .replace(/([^\s.!?¡¿:;,])[ \t]*\n\s*/g, '$1. ')
    .replace(/\b([aApP])\.\s?[mM]\.(?=\s+[A-ZÁÉÍÓÚÑ¿¡])/g, '$1m.')
    .replace(/\b([aApP])\.\s?[mM]\./g, '$1m')
    .replace(/\b(\w+)['’]s\s+been\b/gi, '$1 has been')
    .replace(
      /\b(\w+)['’]s\s+((?:now|all|already|just|also|officially)\s+)?(booked|confirmed|scheduled|set|reserved|cancell?ed|registered|added|moved|rescheduled|created|signed up)\b/gi,
      '$1 is $2$3',
    );
}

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
  /** el número de la frase (para dar la frase original) */
  frase: number;
  clase: Clase;
  accion: TipoPropuestaNegocio | null;
}

/** Al empezar la frase o como frase sola: «¡Hecho!», «Listo,», «Done!», «All set». */
const YA_HECHO = String.raw`(?:hecho|hecha|listo|lista|ya esta|todo listo|done|all set|all done)`;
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

/** Todo lo que el texto afirma (no negado, ni preguntado, ni en condición), en orden. */
function halladas(t: string, frases: Frase[]): Hallada[] {
  const todas: Hallada[] = [];
  for (const p of PATRONES) {
    for (const m of t.matchAll(p.re)) {
      const indice = m.index ?? 0;
      const numero = numeroDeFrase(frases, indice);
      const frase = frases[numero] ?? { inicio: 0, fin: t.length, texto: t };
      if (enPregunta(t, frase, indice)) continue;
      const antes = antesEnLaFrase(t, indice);
      if (!p.negada && NEGACION.test(`${antes} ${m[0]}`)) continue;
      if (CONDICION.test(t.slice(frase.inicio, indice))) continue;
      if (CONDICION_DETRAS.test(t.slice(indice + m[0].length, frase.fin))) {
        continue;
      }
      if (SI_O_CUANDO.test(antes)) continue;
      if (p.preterito && SUBJUNTIVO.test(antes)) continue;
      if (p.sinSujeto && SUJETO_AJENO.test(antes)) continue;
      if (p.salvo?.test(antes)) continue;
      if (GENERICO.test(frase.texto)) continue;
      let accion = p.accion;
      if (p.segun) {
        const detras = /^[^.,;:!?]{0,40}/.exec(
          t.slice(indice + m[0].length),
        )?.[0];
        accion = accionDelSujeto(`${antes} ${m[0]} ${detras ?? ''}`, p.accion);
        if (!accion) continue;
      }
      const clase =
        p.clase === 'descriptiva' && trasYaHecho(t, frases, numero, indice)
          ? 'estado'
          : p.clase;
      todas.push({ indice, frase: numero, clase, accion });
    }
  }
  return todas.sort((a, b) => a.indice - b.indice);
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

/** Donde va el cliente: «a Ana», «de Ana», «Ana ya tiene…», «Ana's», «booked Ana». */
const SITIOS_DEL_CLIENTE = [
  String.raw`(?:^|[\s(¿¡"«])(?:[Aa]|[Aa]l|[Pp]ara|[Dd]e|[Dd]el|[Ff]or|[Oo]f)\s+(?:${TRATAMIENTO})?(${NOMBRE_PROPIO})`,
  String.raw`(?:^\s*|[.!?¡¿,:;]\s*|\b(?:y|and|que|that)\s+)(${NOMBRE_PROPIO})\s+(?:ya|tiene|tienen|queda|quedó|quedo|está|esta|ha|has|is|was|now|already|will|se|le|la|lo)\b`,
  String.raw`(${NOMBRE_PROPIO})['’]s\b`,
  String.raw`\b(?:booked|scheduled|registered|added|signed|moved|rescheduled|cancell?ed|cancel+ed|reserved)\s+(?:${TRATAMIENTO})?(${NOMBRE_PROPIO})`,
].map((s) => new RegExp(s, 'gu'));

/** Los nombres de cliente de una frase, cada uno en sus palabras. */
function clientesEnLaFrase(frase: string, noSon: Set<string>): string[][] {
  const nombres: string[][] = [];
  for (const re of SITIOS_DEL_CLIENTE) {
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
 * ¿Habla del cliente de lo hecho? Sin nombres en la frase, o sin el nombre
 * del cliente de lo hecho, no se puede saber: vale.
 */
function esDelCliente(
  frase: string | null,
  clientes: string[],
  noSon: Set<string>,
): boolean {
  if (!frase) return true;
  const conocidas = clientes.flatMap(palabrasDeNombre);
  if (conocidas.length === 0) return true;
  const nombres = clientesEnLaFrase(frase, noSon);
  if (nombres.length === 0) return true;
  return nombres.some((n) =>
    n.some((p) => conocidas.some((c) => mismaPalabra(p, c))),
  );
}

type Veredicto = 'vale' | 'sin_respaldo' | 'otro_cliente';

interface Contexto {
  r: RespaldoNegocio;
  hechos: Hecho[];
  herramientas: Set<string>;
  tarjetas: Set<string>;
  noSon: Set<string>;
  /** pide confirmar algo preparado (para «tiene cita el viernes») */
  pideConfirmar: boolean;
}

function veredicto(
  h: Hallada,
  c: Contexto,
  original: string | null,
  frase: string,
): Veredicto {
  const { herramientas, tarjetas } = c;
  const conAgenda = herramientas.has('agenda') || tarjetas.has('citas');
  const conClientes =
    herramientas.has('buscar_cliente') ||
    herramientas.has('preparar_alta_cliente') ||
    tarjetas.has('clientes');

  if (h.clase === 'huecos') {
    const buscados =
      [
        'buscar_huecos',
        'preparar_reserva',
        'preparar_cambio',
        'confirmar',
      ].some((x) => herramientas.has(x)) || tarjetas.has('huecos');
    const porSuHorario =
      POR_SU_HORARIO.test(frase) && herramientas.has('ver_negocio');
    return buscados || porSuHorario ? 'vale' : 'sin_respaldo';
  }
  if (h.clase === 'cliente') {
    const enLaAgenda = conAgenda && DE_LA_AGENDA.test(frase);
    return conClientes || enLaAgenda ? 'vale' : 'sin_respaldo';
  }
  const accion = h.accion;
  if (!accion) return 'vale';

  /* Lo hecho en el turno: vale si es para ese cliente. */
  const valen = LO_RESPALDA[accion][h.clase];
  const hechos = c.hechos.filter((x) => valen.includes(x.tipo));
  const deOtro =
    hechos.length > 0 &&
    !esDelCliente(
      original,
      hechos.flatMap((x) => x.clientes),
      c.noSon,
    );
  if (hechos.length > 0 && !deOtro) return 'vale';
  if (otroRespaldo(h.clase, accion, c, original)) return 'vale';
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
      for (const x of t.citas) if (x.cliente) nombres.push(x.cliente.nombre);
    } else if (t.tipo === 'clientes') {
      for (const x of t.clientes) nombres.push(x.nombre);
    } else if (t.tipo === 'alta_cliente') {
      nombres.push(t.nombre);
    } else if ('cliente' in t && t.cliente && typeof t.cliente === 'object') {
      nombres.push(t.cliente.nombre);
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

/**
 * ¿Lo cuenta la agenda de este turno? Una cita que tiene (o que ahora es
 * a otra hora) tiene que salir en la agenda, con ese cliente. Que ya no la
 * tiene vale con haberla mirado, salvo con su cancelación en juego: ahí la
 * agenda enseña la cita aún viva. Con el cambio en juego, la agenda enseña
 * la hora de antes.
 */
function loCuentaLaAgenda(
  accion: TipoPropuestaNegocio,
  c: Contexto,
  original: string | null,
): boolean {
  const { r, herramientas, tarjetas } = c;
  const citas = r.tarjetas.flatMap((t) => (t.tipo === 'citas' ? t.citas : []));
  if (!herramientas.has('agenda') && citas.length === 0) return false;
  const enJuego = (tipo: TipoPropuestaNegocio) =>
    r.pendiente?.tipo === tipo || tarjetas.has(TARJETA_DE_PROPUESTA[tipo]);
  const nombres = (lista: typeof citas) =>
    lista.flatMap((x) => (x.cliente ? [x.cliente.nombre] : []));
  if (accion === 'CANCELACION') {
    if (!enJuego('CANCELACION')) return true;
    const anuladas = citas.filter((x) => /cancel|anulad/i.test(x.estado));
    return (
      anuladas.length > 0 && esDelCliente(original, nombres(anuladas), c.noSon)
    );
  }
  if (accion === 'CAMBIO' && enJuego('CAMBIO')) return false;
  return citas.length > 0 && esDelCliente(original, nombres(citas), c.noSon);
}

/** Lo que respalda una afirmación sin que se haya ejecutado nada suyo. */
function otroRespaldo(
  clase: Clase,
  accion: TipoPropuestaNegocio,
  c: Contexto,
  original: string | null,
): boolean {
  const { r, tarjetas } = c;
  const deEstado = clase === 'estado' || clase === 'descriptiva';
  if (deEstado && accion !== 'ALTA_CLIENTE') {
    /* Cómo está una cita: lo dice la agenda… */
    if (loCuentaLaAgenda(accion, c, original)) return true;
    /* …o la tarjeta de la cita que se va a cancelar o mover. */
    if (
      accion === 'RESERVA' &&
      (tarjetas.has('cancelacion') || tarjetas.has('cambio')) &&
      esDelCliente(
        original,
        clientesDeTarjetas(r, new Set(['cancelacion', 'cambio'])),
        c.noSon,
      )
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
  /* «Ana tiene cita el viernes a las 10» describiendo la propuesta. */
  if (clase === 'descriptiva') {
    const conPropuesta = r.tarjetas.some((t) => DE_PROPUESTA.has(t.tipo));
    const suyos = [
      ...clientesDeTarjetas(r, DE_PROPUESTA),
      ...(r.pendiente?.clienteNombre ? [r.pendiente.clienteNombre] : []),
    ];
    if (
      (conPropuesta || (!!r.pendiente && c.pideConfirmar)) &&
      esDelCliente(original, suyos, c.noSon)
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
  if (clase === 'huecos') return 'sin_buscar_huecos';
  if (clase === 'cliente') return 'sin_buscar_cliente';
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
  const t = normalizarTexto(preparado);
  const frases = frasesDe(t);
  const originales = frasesDe(preparado);
  const mismas = originales.length === frases.length;
  const c: Contexto = {
    r,
    hechos: loHecho(r),
    herramientas: new Set(r.herramientas),
    tarjetas: new Set(r.tarjetas.map((x) => x.tipo)),
    noSon: nombresQueNoSonClientes(r),
    pideConfirmar: PIDE_CONFIRMAR.test(t),
  };
  for (const h of halladas(t, frases)) {
    const original = mismas ? (originales[h.frase]?.texto ?? null) : null;
    const frase = frases[h.frase]?.texto ?? t;
    const v = veredicto(h, c, original, frase);
    if (v === 'vale') continue;
    return {
      afirmacion: {
        tipo:
          v === 'otro_cliente'
            ? 'otro_cliente'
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
    return `${inicio} decía que no hay huecos o que está todo lleno, pero en esta respuesta no has llamado a buscar_huecos. Llama a buscar_huecos (sede, servicio y día) y di solo lo que salga; si no lo buscas, no digas que no hay.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'sin_buscar_cliente') {
    return `${inicio} decía que ese cliente no existe o que no lo encuentras, pero en esta respuesta no has llamado a buscar_cliente. Llama a buscar_cliente con su nombre, teléfono o email y di solo lo que salga; si no aparece, ofrece darlo de alta (preparar_alta_cliente).${soloEsto} ${SIN_CONFIRMAR}`;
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
