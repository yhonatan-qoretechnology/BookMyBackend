/* ============================================================
   ¿Pregunta por sus propias citas?
   ------------------------------------------------------------
   Si el mensaje pregunta claramente por SUS citas (cuándo es la
   próxima, cuáles tiene, cancelar o cambiar una), la primera
   llamada al modelo le obliga a usar mis_citas: así nunca contesta
   «no tienes citas» de memoria. Patrones en español y en inglés,
   sobre el texto en minúsculas y sin tildes. Ante la duda, no
   obliga a nada (el modelo sigue teniendo la regla en el prompt).
   «Reserva mi próxima cita» o «mi cita de siempre» piden reservar,
   no mirar sus citas: ahí no se obliga. «Llévame a mis reservas» u
   «open my bookings» piden ir a esa pantalla de la app (un botón),
   no la lista en el chat: tampoco, salvo que además pregunte algo
   de ellas o quiera cancelar o cambiar una.

   Aquí también se decide si la primera llamada obliga a otra
   herramienta: confirmar con un «sí» a secas justo después del
   resumen, y sugerir_extra si pide añadir un servicio a la hora
   elegida (herramientaObligada).
============================================================ */
import {
  ContextoConversacion,
  PropuestaGuardada,
} from '../asistente-bookmy.tipos';
import { normalizarClave } from './horario';

const CITA = '(citas?|reservas?)';
const APPOINTMENT = '(appointments?|bookings?|reservations?)';

/** Señales claras: consultar, cancelar o cambiar las citas que ya tiene. */
const SUS_CITAS: RegExp[] = [
  /* español */
  new RegExp(`\\bmis\\s+(citas|reservas)\\b`),
  new RegExp(`\\btengo\\s+(\\w+\\s+)?${CITA}\\b`),
  new RegExp(`\\b(que|cuales|cuantas)\\s+${CITA}\\s+(tengo|me quedan)\\b`),
  new RegExp(`\\bcuando\\s+(es|son|era|tengo)\\b.{0,20}\\b${CITA}\\b`),
  new RegExp(
    `\\b(cancel\\w*|anul\\w*|cambi\\w*|mover|mueve\\w*|aplaz\\w*|retras\\w*|adelant\\w*)\\b.{0,40}\\b${CITA}\\b`,
  ),
  new RegExp(
    `\\b${CITA}\\b.{0,40}\\b(cancelar\\w*|anular\\w*|cambiar\\w*|mover\\w*|aplazar\\w*)\\b`,
  ),
  /\bcancel\w*\s+(tambien\s+)?(la|las|esa|esta)\s+(de|del)\b/,
  /* «¿Me queda alguna cita?», «¿Me quedan citas?», «¿me queda algo reservado?» */
  new RegExp(`\\bme\\s+quedan?\\b.{0,25}\\b${CITA}\\b`),
  /\bme\s+quedan?\s+(algo|alguna?|algun)\s+(reservad\w*|pendiente\w*)\b/,
  /* inglés */
  new RegExp(`\\bmy\\s+(appointments|bookings|reservations)\\b`),
  new RegExp(`\\bdo\\s+i\\s+have\\s+(\\w+\\s+)?${APPOINTMENT}\\b`),
  new RegExp(`\\b${APPOINTMENT}\\s+do\\s+i\\s+have\\b`),
  new RegExp(`\\bwhen\\s+(is|are|was)\\b.{0,20}\\b${APPOINTMENT}\\b`),
  new RegExp(
    `\\b(cancel\\w*|reschedul\\w*|postpon\\w*|move|change)\\b.{0,40}\\b${APPOINTMENT}\\b`,
  ),
  new RegExp(`\\b${APPOINTMENT}\\b.{0,40}\\b(cancel\\w*|reschedul\\w*)\\b`),
  new RegExp(`\\b${APPOINTMENT}\\s+(do\\s+i\\s+have\\s+)?left\\b`),
];

/**
 * Cancelar algo ya dicho, sin la palabra «cita»: «cancélala también»,
 * «cancela también la manicura», «cancel it too», «cancel the manicure».
 * No si lo niega («no la canceles», «don't cancel it») ni si habla del
 * extra o de la propuesta (eso no son sus citas).
 */
const CANCELA_ESA: RegExp[] = [
  /\b(cancel|anul)(a|e|ar)(me|te|nos)?(la|lo|las|los)\b/,
  /\b(cancel\w*|anul\w*)\s+(tambien\s+)?(la|el|las|los|mi|mis|esa|ese|esta|este)\s+(?!extra\b|propuesta\b|resumen\b|busqueda\b)[a-z]/,
  /\bcancel\w*\s+(it|that|this|them|those|these)\b/,
  /\bcancel\w*\s+(the|my)\s+(?!extra\b|proposal\b|summary\b|search\b)[a-z]/,
];
const NO_CANCELES =
  /\b(no|nunca|dont|do not|not|never)\s+((la|lo|las|los|me|te)\s+)?(cancel|anul)\w*/;

/**
 * «la próxima cita», «my next appointment», «mi cita»: solo si no está
 * pidiendo reservar («reserva mi próxima cita con Andrea»).
 */
const SU_PROXIMA_CITA: RegExp[] = [
  new RegExp(`\\b(proxima|proximas|siguiente|siguientes)\\s+${CITA}\\b`),
  new RegExp(`\\b(next|upcoming)\\s+${APPOINTMENT}\\b`),
  /\b(mi|my)\s+(cita|reserva|appointment|booking|reservation)\b/,
];
const QUIERE_RESERVAR =
  /\b(reservar\w*|reservam\w*|reserval[ao]s?|reservo|pedir|pideme|agendar\w*|agendam\w*|sacar|book|make|schedule)\b/;
/** «Mi cita de siempre», «the usual»: repetir lo de siempre es reservar. */
const LO_DE_SIEMPRE =
  /\b(de siempre|como siempre|the usual|my usual|as usual)\b/;

/** «Llévame a mis reservas», «take me to my bookings»: ir a la pantalla. */
const MIS =
  '(mis\\s+(citas|reservas)|my\\s+(appointments|bookings|reservations))';
const IR_A_LA_PANTALLA: RegExp[] = [
  new RegExp(
    `\\b(llevame|llevarme|lleva|abre|abreme|abrir|abrirme|ir|vamos|ve|vete|pasame|mandame|navega)\\b.{0,20}\\b${MIS}\\b`,
  ),
  new RegExp(`\\b(pantalla|seccion|pagina|apartado)\\s+(de\\s+)?${MIS}\\b`),
  new RegExp(`\\b(take|bring|send)\\s+me\\b.{0,15}\\b${MIS}\\b`),
  new RegExp(`\\b(open|go to|navigate to)\\s+(up\\s+)?${MIS}\\b`),
  new RegExp(`\\b${MIS}\\s+(screen|page|section|tab)\\b`),
];
/** …salvo que además pregunte algo de ellas o quiera cancelar o cambiar una. */
const PREGUNTA_O_CAMBIO =
  /\b(cuando|cual|cuales|cuantas|cuantos|que (citas|reservas)|tengo|a que hora|proxima|siguiente|cancel\w*|anul\w*|cambi\w*|mover|mueve\w*|aplaz\w*|when|what|which|how many|do i have|next|reschedul\w*|postpon\w*|move|change)\b/;

/** Sin tildes, en minúsculas y sin apóstrofos («don't» → «dont»). */
const normalizar = (texto: string) =>
  normalizarClave(texto)
    .replace(/[’'`´]/g, '')
    .replace(/\s+/g, ' ');

export function pideSusCitas(texto: string): boolean {
  const t = normalizar(texto);
  if (!t) return false;
  if (IR_A_LA_PANTALLA.some((r) => r.test(t)) && !PREGUNTA_O_CAMBIO.test(t)) {
    return false;
  }
  if (SUS_CITAS.some((r) => r.test(t))) return true;
  if (CANCELA_ESA.some((r) => r.test(t)) && !NO_CANCELES.test(t)) return true;
  if (QUIERE_RESERVAR.test(t) || LO_DE_SIEMPRE.test(t)) return false;
  return SU_PROXIMA_CITA.some((r) => r.test(t));
}

/* ── Añadir un servicio a la hora elegida ─────────────────── */

/** Lo que sigue a «añade un…» y no es un servicio. */
const NO_ES_UN_SERVICIO = new Set([
  'nota',
  'notas',
  'comentario',
  'comentarios',
  'recordatorio',
  'pregunta',
  'duda',
  'consulta',
  'cosa',
  'persona',
  'amigo',
  'amiga',
  'hijo',
  'hija',
  'cita',
  'citas',
  'reserva',
  'reservas',
  'hora',
  'dia',
  'propina',
  'extra',
  'note',
  'notes',
  'comment',
  'comments',
  'reminder',
  'question',
  'thing',
  'person',
  'friend',
  'son',
  'daughter',
  'appointment',
  'appointments',
  'booking',
  'bookings',
  'reservation',
  'tip',
]);

/** Donde acaba el servicio pedido: «un corte de pelo | justo después». */
const FIN_DEL_PEDIDO = new Set([
  'tambien',
  'ademas',
  'justo',
  'despues',
  'luego',
  'a',
  'al',
  'para',
  'por',
  'porfa',
  'y',
  'o',
  'con',
  'too',
  'as',
  'right',
  'after',
  'then',
  'please',
  'and',
  'or',
  'with',
  'for',
  'at',
]);

/** Con esto no empieza un servicio («pon la de las 10»). */
const PALABRA_VACIA = new Set([
  'de',
  'del',
  'que',
  'mi',
  'mis',
  'tu',
  'tus',
  'su',
  'sus',
  'las',
  'los',
  'of',
  'to',
  'my',
  'your',
  'one',
]);

const DETERMINANTE_ES = '(un|una|unos|unas|el|la|los|las|otro|otra)';
const DETERMINANTE_EN = '(a|an|the|some|another)';

/**
 * Formas de pedir que se añada un servicio. El grupo «servicio» empieza
 * en lo pedido (se corta luego en FIN_DEL_PEDIDO).
 */
const PIDE_ANADIR: RegExp[] = [
  /* «añádeme también una manicura», «¿me puedes añadir un masaje?», «ponme también un corte» */
  new RegExp(
    `\\b(anad\\w*|agreg\\w*|inclu\\w*|ponme|ponle|pon)\\s+((tambien|ademas)\\s+)?${DETERMINANTE_ES}\\s+(?<servicio>[a-z].*)$`,
  ),
  /* «y una manicura también», «una manicura también», «también una manicura» */
  new RegExp(
    `^(y\\s+)?(tambien\\s+|ademas\\s+)?(quiero\\s+|quisiera\\s+)?${DETERMINANTE_ES}\\s+(?<servicio>[a-z].*?)\\s+(tambien|ademas)$`,
  ),
  new RegExp(
    `\\b(tambien|ademas)\\s+((quiero|quisiera|me gustaria)\\s+)?${DETERMINANTE_ES}\\s+(?<servicio>[a-z].*)$`,
  ),
  /* «also add a manicure», «add a massage too», «I'd also like a pedicure» */
  new RegExp(
    `\\b(add|adding)\\s+(also\\s+)?${DETERMINANTE_EN}\\s+(?<servicio>[a-z].*)$`,
  ),
  new RegExp(
    `\\balso\\s+((want|need|like|get|book|have)\\s+)?${DETERMINANTE_EN}\\s+(?<servicio>[a-z].*)$`,
  ),
  new RegExp(
    `^(and\\s+|plus\\s+)?${DETERMINANTE_EN}\\s+(?<servicio>[a-z].*?)\\s+(too|as well)$`,
  ),
];

/** Si busca otra cosa («busca también una peluquería»), no es añadir. */
const BUSCA = /\b(busc\w*|encuentr\w*|find|search\w*|look\w* for)\b/;

/**
 * Lo que pide añadir a la hora elegida («añádeme también una manicura» →
 * «manicura»), o null si el mensaje no pide añadir un servicio concreto.
 * Una nota, una persona, otra cita o «sí, añádelo» no lo son.
 */
export function pideAnadir(texto: string): string | null {
  const t = normalizar(texto);
  if (!t || BUSCA.test(t) || /\b(no|dont|not)\b/.test(t)) return null;
  /* Frase a frase: «Y una manicura también, ¿cuánto sería?» */
  for (const frase of t.split(/[¿?¡!.,;:()"«»]+/)) {
    const limpia = frase.replace(/\s+/g, ' ').trim();
    for (const patron of PIDE_ANADIR) {
      const pedido = patron.exec(limpia)?.groups?.servicio;
      if (!pedido) continue;
      const palabras: string[] = [];
      for (const p of pedido.split(' ')) {
        if (FIN_DEL_PEDIDO.has(p) || palabras.length >= 5) break;
        palabras.push(p);
      }
      const primera = palabras[0] ?? '';
      if (
        !primera ||
        NO_ES_UN_SERVICIO.has(primera) ||
        PALABRA_VACIA.has(primera)
      ) {
        continue;
      }
      return palabras.join(' ');
    }
  }
  return null;
}

/* ── Un «sí» a secas al resumen ───────────────────────────── */

/** Lo que dice que sí. */
const SI = new Set([
  'si',
  'vale',
  'ok',
  'okay',
  'okey',
  'oki',
  'confirmo',
  'confirma',
  'confirmala',
  'confirmalo',
  'confirmamela',
  'confirmamelo',
  'confirmar',
  'confirmado',
  'confirmada',
  'adelante',
  'perfecto',
  'perfecta',
  'acuerdo',
  'dale',
  'venga',
  'claro',
  'genial',
  'estupendo',
  'correcto',
  'exacto',
  'hazlo',
  'hecho',
  'bien',
  'procede',
  'yes',
  'yeah',
  'yep',
  'yup',
  'confirm',
  'confirmed',
  'sure',
  'perfect',
  'great',
  'fine',
  'alright',
  'absolutely',
  'correct',
  'ahead',
  'proceed',
]);
/** Lo que dice que sí a esa propuesta en concreto. */
const SI_A: Record<PropuestaGuardada['tipo'], Set<string>> = {
  RESERVA: new Set([
    'reservala',
    'reservalo',
    'reservamela',
    'reservamelo',
    'reserva',
    'book',
  ]),
  CANCELACION: new Set([
    'cancelala',
    'cancelalo',
    'cancelamela',
    'cancelamelo',
    'cancela',
    'anulala',
    'anulalo',
    'cancel',
  ]),
};
/** Lo que puede acompañar al «sí» sin pedir nada nuevo. */
const DE_RELLENO = new Set([
  'por',
  'favor',
  'porfa',
  'porfavor',
  'gracias',
  'mil',
  'muchas',
  'please',
  'thanks',
  'thank',
  'you',
  'it',
  'go',
  'do',
  'de',
  'eso',
  'es',
  'esta',
  'todo',
  'muy',
  'y',
  'la',
  'lo',
  'el',
  'me',
  'that',
  'the',
  'lets',
  'cita',
  'appointment',
  'booking',
  'cancelacion',
  'cancellation',
]);

/**
 * ¿Es solo un «sí» a la propuesta (sí, vale, ok, confirmo, adelante, de
 * acuerdo, yes, go ahead, sure…, con «por favor» o «gracias» si quiere)?
 * Con cualquier otra cosa (un día, una hora, un servicio, «pero», «no» o
 * una pregunta) no: entonces lo decide el modelo.
 */
export function esSoloUnSi(
  texto: string,
  tipo: PropuestaGuardada['tipo'],
): boolean {
  const t = normalizar(texto);
  if (!t || t.includes('?')) return false;
  const palabras = t.split(/[^a-z0-9]+/).filter(Boolean);
  if (palabras.length === 0 || palabras.length > 8) return false;
  let dice = false;
  for (const p of palabras) {
    if (SI.has(p) || SI_A[tipo].has(p)) dice = true;
    else if (!DE_RELLENO.has(p)) return false;
  }
  return dice;
}

/** Una pregunta que pide confirmar la propuesta («¿Confirmas la reserva?»). */
const PIDE_CONFIRMAR =
  /\b(confirm\w*|reserv\w*|book\w*|cancel\w*|anul\w*|procedo|proceed|adelante|go ahead|te parece bien|todo (bien|correcto)|is that (ok|okay|right|correct|alright)|sounds? good|de acuerdo|shall i|do it)\b/;
/** …sin dar a elegir otra cosa («¿o prefieres otra hora?»). */
const DA_A_ELEGIR =
  /\b(o|u|or|prefieres|prefer|otra|otro|another|other|anadir|add|extra|algo mas|anything else|cambiar|change)\b/;

/**
 * ¿El texto pide confirmar la propuesta o no pregunta nada? Si pregunta
 * otra cosa («¿quieres añadir algo más?»), un «sí» no se sabe a qué va.
 */
export function pideSoloConfirmar(texto: string | null | undefined): boolean {
  const t = normalizar(texto ?? '');
  const preguntas = t.match(/[^.!?¿¡]*\?/g) ?? [];
  return preguntas.every((p) => PIDE_CONFIRMAR.test(p) && !DA_A_ELEGIR.test(p));
}

/* ── La herramienta de la primera llamada ─────────────────── */

/** La última respuesta del asistente: su texto y sus tarjetas tal cual se guardaron. */
export interface RespuestaAnterior {
  texto: string | null;
  tarjetas: unknown;
}

const tarjetasDe = (r: RespuestaAnterior | null) =>
  Array.isArray(r?.tarjetas)
    ? (r.tarjetas as Array<{ tipo?: unknown; propuesta?: unknown }>)
    : [];

/**
 * ¿Acaba de elegir un hueco de la lista? Su mensaje anterior lleva la hora
 * de uno («09:00 con Lucia Fernandez», «a las 9:00 con Lucía»).
 */
function eligioUnHueco(
  texto: string | null,
  huecos: ContextoConversacion['huecos'],
): boolean {
  const t = normalizar(texto ?? '');
  if (!t || !Array.isArray(huecos)) return false;
  return huecos.some((h) => {
    const hora = typeof h?.hora === 'string' ? h.hora : '';
    const sinCero = hora.replace(/^0/, '');
    return (
      !!hora &&
      (new RegExp(`(^|[^0-9])${hora}\\b`).test(t) ||
        new RegExp(`(^|[^0-9])${sinCero}\\b`).test(t))
    );
  });
}

/**
 * La herramienta que la primera llamada al modelo usa sí o sí, o null.
 * Solo con un mensaje escrito (un toque ya dice lo que eligió):
 *  · confirmar: un «sí» a secas justo después de enseñar el resumen (o la
 *    cancelación) de la propuesta pendiente, si esa respuesta no
 *    enseñaba nada más que se pueda elegir y solo preguntaba si confirma.
 *    confirmar sigue comprobando la referencia.
 *  · sugerir_extra: pide añadir un servicio con una hora elegida (un
 *    hueco de la lista, antes o en este mismo mensaje) o una reserva
 *    preparada.
 *  · mis_citas: pregunta por sus citas o quiere cancelar una, si no hay
 *    una propuesta esperando su respuesta.
 */
export function herramientaObligada(p: {
  texto: string;
  /** tocó una tarjeta (lo que manda la app, no lo que escribe) */
  toque: boolean;
  ctx: ContextoConversacion;
  /** la última respuesta del asistente, si la hay */
  anterior: RespuestaAnterior | null;
  /** el mensaje del usuario de antes de esa respuesta */
  mensajeAnterior: string | null;
  ahora?: number;
}): 'confirmar' | 'sugerir_extra' | 'mis_citas' | null {
  if (p.toque) return null;
  const propuesta = p.ctx.propuesta;
  const viva =
    !!propuesta &&
    new Date(propuesta.expiraEn).getTime() > (p.ahora ?? Date.now());
  const tarjetas = tarjetasDe(p.anterior);

  if (viva && propuesta) {
    const suTarjeta = propuesta.tipo === 'RESERVA' ? 'resumen' : 'cancelacion';
    const laEnseno = tarjetas.some(
      (t) => t?.tipo === suTarjeta && t?.propuesta === propuesta.ref,
    );
    const otraEleccion = tarjetas.some(
      (t) =>
        t?.tipo === 'extra' || t?.tipo === 'huecos' || t?.tipo === 'opciones',
    );
    if (
      laEnseno &&
      !otraEleccion &&
      pideSoloConfirmar(p.anterior?.texto) &&
      esSoloUnSi(p.texto, propuesta.tipo)
    ) {
      return 'confirmar';
    }
  }

  /* La hora ya está elegida: hay una reserva preparada, se le ofreció un
     extra para ella, o eligió un hueco de la lista (antes o ahora mismo). */
  const horaElegida =
    (viva && propuesta?.tipo === 'RESERVA') ||
    tarjetas.some((t) => t?.tipo === 'extra') ||
    eligioUnHueco(p.mensajeAnterior, p.ctx.huecos) ||
    eligioUnHueco(p.texto, p.ctx.huecos);
  if (horaElegida && pideAnadir(p.texto)) return 'sugerir_extra';

  if (!viva && pideSusCitas(p.texto)) return 'mis_citas';
  return null;
}
