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
   herramienta: confirmar con un «sí» claro a una pregunta que solo
   pedía confirmar la propuesta, y sugerir_extra si pide añadir un
   servicio a la hora elegida (herramientaObligada). Obligar a
   confirmar reserva o cancela sin que el modelo pueda preguntar: por
   eso solo se hace cuando el «sí» no deja ninguna duda.
============================================================ */
import {
  ContextoConversacion,
  PropuestaGuardada,
} from '../asistente-bookmy.tipos';
import { fechaLarga, fechaRelativa } from './formato';
import { normalizarClave } from './horario';
import { diaEnZona, esDiaValido, zonaValida } from './tiempo';

const CITA = '(citas?|reservas?)';
const APPOINTMENT = '(appointments?|bookings?|reservations?)';

/** Señales claras de que pregunta por las citas que ya tiene. */
const CONSULTA_SUS_CITAS: RegExp[] = [
  /* español */
  new RegExp(`\\bmis\\s+(citas|reservas)\\b`),
  new RegExp(`\\btengo\\s+(\\w+\\s+)?${CITA}\\b`),
  new RegExp(`\\b(que|cuales|cuantas)\\s+${CITA}\\s+(tengo|me quedan)\\b`),
  new RegExp(`\\bcuando\\s+(es|son|era|tengo)\\b.{0,20}\\b${CITA}\\b`),
  /* «¿Me queda alguna cita?», «¿Me quedan citas?», «¿me queda algo reservado?» */
  new RegExp(`\\bme\\s+quedan?\\b.{0,25}\\b${CITA}\\b`),
  /\bme\s+quedan?\s+(algo|alguna?|algun)\s+(reservad\w*|pendiente\w*)\b/,
  /* inglés */
  new RegExp(`\\bmy\\s+(appointments|bookings|reservations)\\b`),
  new RegExp(`\\bdo\\s+i\\s+have\\s+(\\w+\\s+)?${APPOINTMENT}\\b`),
  new RegExp(`\\b${APPOINTMENT}\\s+do\\s+i\\s+have\\b`),
  new RegExp(`\\bwhen\\s+(is|are|was)\\b.{0,20}\\b${APPOINTMENT}\\b`),
  new RegExp(`\\b${APPOINTMENT}\\s+(do\\s+i\\s+have\\s+)?left\\b`),
];

/** Señales claras de que quiere cancelar o cambiar una cita que ya tiene. */
const CAMBIA_SUS_CITAS: RegExp[] = [
  new RegExp(
    `\\b(cancel\\w*|anul\\w*|cambi\\w*|mover|mueve\\w*|aplaz\\w*|retras\\w*|adelant\\w*)\\b.{0,40}\\b${CITA}\\b`,
  ),
  new RegExp(
    `\\b${CITA}\\b.{0,40}\\b(cancelar\\w*|anular\\w*|cambiar\\w*|mover\\w*|aplazar\\w*)\\b`,
  ),
  /\bcancel\w*\s+(tambien\s+)?(la|las|esa|esta)\s+(de|del)\b/,
  new RegExp(
    `\\b(cancel\\w*|reschedul\\w*|postpon\\w*|move|change)\\b.{0,40}\\b${APPOINTMENT}\\b`,
  ),
  new RegExp(`\\b${APPOINTMENT}\\b.{0,40}\\b(cancel\\w*|reschedul\\w*)\\b`),
];

/**
 * Cancelar algo ya dicho, sin la palabra «cita»: «cancélala también»,
 * «cancela también la manicura», «cancel it too», «cancel the manicure».
 * No si lo niega («no la canceles», «No, cancela la manicura» cuando se
 * le acaba de ofrecer, «don't cancel it») ni si habla del extra o de la
 * propuesta (eso no son sus citas).
 */
const CANCELA_ESA: RegExp[] = [
  /\b(cancel|anul)(a|e|ar)(me|te|nos)?(la|lo|las|los)\b/,
  /\b(cancel\w*|anul\w*)\s+(tambien\s+)?(la|el|las|los|mi|mis|esa|ese|esta|este)\s+(?!extra\b|propuesta\b|resumen\b|busqueda\b)[a-z]/,
  /\bcancel\w*\s+(it|that|this|them|those|these)\b/,
  /\bcancel\w*\s+(the|my)\s+(?!extra\b|proposal\b|summary\b|search\b)[a-z]/,
];
const NO_CANCELES =
  /\b(no|nunca|dont|do not|not|never)[\s,]+((la|lo|las|los|me|te)\s+)?(cancel|anul)\w*/;

/**
 * Lo que cancela es la propuesta que aún no se ha hecho («cancela la
 * reserva que me ibas a hacer»), no una de sus citas.
 */
const ES_LA_PROPUESTA =
  /\b(propuesta|proposal|que (me )?(ibas|iba|ibamos|vas|ivas) a|que (me )?(estabas|estas) (preparando|haciendo)|(me )?(has|habias) preparado|preparad[ao]s?|you were (going|about) to)\b/;
/** Pregunta cómo se cancela («si no puedo ir, ¿cómo cancelo la cita?»). */
const COMO_SE_HACE =
  /\b(como|how)\b(\s+\w+){0,4}?\s+(cancel|anul|cambi|mover|mueve|aplaz|reschedul|postpon)\w*/;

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
  if (CONSULTA_SUS_CITAS.some((r) => r.test(t))) return true;
  /* Cancelar la propuesta o preguntar cómo se cancela no es cancelar una
     de sus citas: ahí no se obliga (el modelo sigue pudiendo mirarlas). */
  if (ES_LA_PROPUESTA.test(t) || COMO_SE_HACE.test(t)) return false;
  if (CAMBIA_SUS_CITAS.some((r) => r.test(t))) return true;
  if (CANCELA_ESA.some((r) => r.test(t)) && !NO_CANCELES.test(t)) return true;
  if (QUIERE_RESERVAR.test(t) || LO_DE_SIEMPRE.test(t)) return false;
  return SU_PROXIMA_CITA.some((r) => r.test(t));
}

/* ── Añadir un servicio a la hora elegida ─────────────────── */

/**
 * Lo que sigue a «añade un…» o «pon…» y no es un servicio: una nota, una
 * persona, otra cita, o la hora, el profesional o el nombre de la reserva
 * («ponme el hueco de las 11», «pon otro profesional»).
 */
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
  'horas',
  'dia',
  'dias',
  'hueco',
  'huecos',
  'turno',
  'turnos',
  'profesional',
  'profesionales',
  'nombre',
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
  'slot',
  'slots',
  'time',
  'day',
  'professional',
  'name',
  'tip',
]);

/**
 * Donde acaba el servicio pedido: «un corte de pelo | justo después»,
 * «el masaje | mejor el martes», «la manicura | en vez del corte».
 */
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
  'mejor',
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
  'instead',
  'rather',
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
  /* «añádeme también una manicura», «¿me puedes añadir un masaje?», «incluye el lavado» */
  new RegExp(
    `\\b(anad\\w*|agreg\\w*|inclu\\w*)\\s+((tambien|ademas)\\s+)?${DETERMINANTE_ES}\\s+(?<servicio>[a-z].*)$`,
  ),
  /* Con «poner», solo «ponme también…» o «ponme un…»: «ponme el corte a
     las 11» o «pon la manicura en vez del corte» cambian la reserva, no
     añaden nada. */
  new RegExp(
    `\\b(ponme|ponle|pon|ponnos)\\s+(tambien|ademas)\\s+${DETERMINANTE_ES}\\s+(?<servicio>[a-z].*)$`,
  ),
  new RegExp(
    `\\b(ponme|ponle|pon|ponnos)\\s+(un|una|unos|unas)\\s+(?<servicio>[a-z].*)$`,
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

/** Lo que solo une las palabras del nombre de un servicio. */
const UNION_DE_SERVICIO = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'y',
  'e',
  'con',
  'para',
  'en',
  'the',
  'of',
  'and',
  'with',
  'for',
]);
const palabrasDeServicio = (s: string) =>
  normalizar(s)
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 3 && !UNION_DE_SERVICIO.has(p));
/** ¿Es la misma palabra? «cortes» vale por «corte» (desde 4 letras). */
const mismaPalabra = (a: string, b: string) =>
  a === b ||
  (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));

/**
 * Los servicios que ya va a reservar: los de la reserva preparada, los de
 * los huecos que se le enseñaron y el último que buscó.
 */
function serviciosQueYaReserva(ctx: ContextoConversacion): string[] {
  const propuesta = ctx.propuesta?.tipo === 'RESERVA' ? ctx.propuesta : null;
  return [
    ...(propuesta?.tramos ?? []).map((t) => t?.servicio),
    ...(Array.isArray(ctx.huecos) ? ctx.huecos : []).flatMap((h) =>
      (h?.tramos ?? []).map((t) => t?.servicio),
    ),
    ctx.ultimoServicio?.nombre,
  ].filter((s): s is string => typeof s === 'string' && !!s.trim());
}

/** ¿Lo pedido es uno de esos servicios («corte» y «Corte de pelo»)? */
function yaLoReserva(pedido: string, ctx: ContextoConversacion): boolean {
  const pedidas = palabrasDeServicio(pedido);
  return (
    pedidas.length > 0 &&
    serviciosQueYaReserva(ctx).some((nombre) => {
      const suyas = palabrasDeServicio(nombre);
      return pedidas.every((p) => suyas.some((s) => mismaPalabra(p, s)));
    })
  );
}

/**
 * Lo que pide añadir a la hora elegida («añádeme también una manicura» →
 * «manicura»), o null si el mensaje no pide añadir un servicio concreto.
 * Una nota, una persona, otra cita, la hora, el profesional o «sí,
 * añádelo» no lo son. Con `ctx`, tampoco el servicio que ya va a reservar
 * («ponme también el corte» con un corte preparado): eso no es un extra.
 */
export function pideAnadir(
  texto: string,
  ctx?: ContextoConversacion | null,
): string | null {
  const t = normalizar(texto);
  if (!t || BUSCA.test(t) || /\b(no|dont|not)\b/.test(t)) return null;
  /* Frase a frase: «Y una manicura también, ¿cuánto sería?» */
  for (const frase of t.split(/[¿?¡!.,;:()"«»]+/)) {
    const limpia = frase.replace(/\s+/g, ' ').trim();
    for (const patron of PIDE_ANADIR) {
      const pedido = patron.exec(limpia)?.groups?.servicio;
      if (!pedido) continue;
      const palabras: string[] = [];
      const sueltas = pedido.split(' ');
      for (let i = 0; i < sueltas.length; i++) {
        const p = sueltas[i];
        if (FIN_DEL_PEDIDO.has(p) || palabras.length >= 5) break;
        /* «en vez del corte», «en lugar de»: ahí acaba lo pedido */
        if (p === 'en' && /^(vez|lugar)$/.test(sueltas[i + 1] ?? '')) break;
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
      const servicio = palabras.join(' ');
      if (ctx && yaLoReserva(servicio, ctx)) return null;
      return servicio;
    }
  }
  return null;
}

/* ── Un «sí» claro a la propuesta ─────────────────────────── */

type TipoPropuesta = PropuestaGuardada['tipo'];

/** Un «sí» a secas, en español o en inglés. */
const SI_A_SECAS = new Set([
  'si',
  'vale',
  'ok',
  'okay',
  'okey',
  'dale',
  'claro',
  'perfecto',
  'adelante',
  'hazlo',
  'yes',
  'yep',
  'sure',
]);
/** …o en varias palabras. */
const SI_EN_VARIAS = [
  ['de', 'acuerdo'],
  ['claro', 'que', 'si'],
  ['go', 'ahead'],
  ['do', 'it'],
];
/** Lo único que puede ir con el «sí»: «por favor» y lo que une. */
const CON_EL_SI = [
  ['por', 'favor'],
  ['porfa'],
  ['porfavor'],
  ['please'],
  ['y'],
  ['and'],
];
/** Confirmar sin decir qué: vale para las dos («confirmo», «confírmala»). */
const CONFIRMAR = new Set([
  'confirmo',
  'confirma',
  'confirmar',
  'confirmado',
  'confirmada',
  'confirmala',
  'confirmalo',
  'confirmamela',
  'confirmamelo',
  'confirm',
  'confirmed',
]);
/** Reservar no vale para una cancelación, ni cancelar para una reserva. */
const VERBOS_DE: Record<TipoPropuesta, Set<string>> = {
  RESERVA: new Set([
    'reserva',
    'reservala',
    'reservalo',
    'reservamela',
    'reservamelo',
    'book',
  ]),
  CANCELACION: new Set([
    'cancela',
    'cancelala',
    'cancelalo',
    'cancelamela',
    'cancelamelo',
    'anula',
    'anulala',
    'anulalo',
    'cancel',
  ]),
};
/**
 * Lo que puede confirmar («confirmo la reserva»): lo de su propuesta.
 * «La cita» sola no vale para una cancelación: «confirmo la cita» puede
 * querer decir que se la queda.
 */
const LO_QUE_CONFIRMA: Record<TipoPropuesta, Set<string>> = {
  RESERVA: new Set([
    'reserva',
    'booking',
    'reservation',
    'cita',
    'appointment',
    'it',
  ]),
  CANCELACION: new Set(['cancelacion', 'cancellation', 'it']),
};
/** Lo que se reserva o se cancela («cancela la cita», «book it»). */
const LO_QUE_RESERVA_O_CANCELA = new Set([
  'cita',
  'appointment',
  'reserva',
  'booking',
  'reservation',
  'it',
]);
/** Todo lo que puede ir detrás del verbo, sea de la propuesta que sea. */
const ALGO_DETRAS = new Set([
  ...LO_QUE_RESERVA_O_CANCELA,
  'cancelacion',
  'cancellation',
]);
/** Lo que va delante («la reserva», «my booking»). */
const DELANTE = new Set([
  'la',
  'el',
  'mi',
  'esa',
  'esta',
  'the',
  'my',
  'that',
  'this',
]);

/**
 * ¿Dice que sí a la propuesta, sin nada más? Un «sí» a secas (sí, vale,
 * ok, dale, claro, perfecto, de acuerdo, adelante, hazlo, yes, yep, sure,
 * go ahead, do it), si quiere con «por favor», o confirmar lo que es de
 * esa propuesta: «confirmo», «resérvala» o «confirmo la reserva» a una
 * reserva; «cancélala» o «confirmo la cancelación» a una cancelación.
 * Con cualquier otra cosa (un día, una hora, otra persona, «pero», «no»,
 * una pregunta) no, y tampoco con «gracias»: «ok, gracias» puede ser
 * despedirse. Entonces decide el modelo, que tiene que preguntar.
 */
export function esSoloUnSi(texto: string, tipo: TipoPropuesta): boolean {
  const t = normalizar(texto);
  if (!t || /[?¿]/.test(t)) return false;
  const p = t.split(/[^a-z0-9]+/).filter(Boolean);
  if (p.length === 0 || p.length > 8) return false;
  const empiezaAqui = (frase: string[], i: number) =>
    frase.every((palabra, k) => p[i + k] === palabra);
  let dice = false;
  for (let i = 0; i < p.length; i++) {
    const varias = SI_EN_VARIAS.find((f) => empiezaAqui(f, i));
    if (varias) {
      dice = true;
      i += varias.length - 1;
      continue;
    }
    const acompana = CON_EL_SI.find((f) => empiezaAqui(f, i));
    if (acompana) {
      i += acompana.length - 1;
      continue;
    }
    if (SI_A_SECAS.has(p[i]) || /^si+$/.test(p[i])) {
      dice = true;
      continue;
    }
    /* «I confirm» */
    if (p[i] === 'i') i += 1;
    const verbo = p[i] ?? '';
    const confirma = CONFIRMAR.has(verbo);
    if (!confirma && !VERBOS_DE[tipo].has(verbo)) return false;
    dice = true;
    /* Si dice qué confirma, tiene que ser lo de esta propuesta. */
    let j = i + 1;
    if (DELANTE.has(p[j] ?? '')) j += 1;
    if (j > i + 1 || ALGO_DETRAS.has(p[j] ?? '')) {
      const valen = confirma ? LO_QUE_CONFIRMA[tipo] : LO_QUE_RESERVA_O_CANCELA;
      if (!valen.has(p[j] ?? '')) return false;
      i = j;
    }
  }
  return dice;
}

/* ── ¿La respuesta de antes solo pedía confirmar? ─────────── */

/**
 * Las palabras que puede llevar una pregunta que solo pide confirmar,
 * además de las de la propuesta (sus servicios, su profesional, su sede,
 * su día y su hora). Nada que añada, dé a elegir o cambie algo: ni
 * «también», «otra», «o», «añadir», ni otro día, otra hora u otra persona.
 */
const PREGUNTA_DE_CONFIRMAR = new Set([
  /* español */
  'lo',
  'la',
  'los',
  'las',
  'le',
  'les',
  'te',
  'me',
  'se',
  'nos',
  'ti',
  'el',
  'del',
  'de',
  'a',
  'al',
  'en',
  'con',
  'para',
  'por',
  'que',
  'si',
  'y',
  'tu',
  'tus',
  'su',
  'sus',
  'mi',
  'mis',
  'un',
  'una',
  'ya',
  'entonces',
  'pues',
  'asi',
  'ahora',
  'todo',
  'toda',
  'esta',
  'este',
  'esto',
  'eso',
  'ese',
  'esa',
  'bien',
  'correcto',
  'ok',
  'vale',
  'perfecto',
  'listo',
  'lista',
  'quieres',
  'quiere',
  'deseas',
  'desea',
  'puedo',
  'podemos',
  'procedo',
  'procedemos',
  'proceda',
  'procedamos',
  'adelante',
  'parece',
  'acuerdo',
  'hago',
  'hacemos',
  'haga',
  'dejo',
  'dejamos',
  'cierro',
  'cerramos',
  'seguimos',
  'sigo',
  'continuo',
  'continuamos',
  'cita',
  'citas',
  'dia',
  'hora',
  'va',
  'viene',
  'final',
  'definitiva',
  'definitivo',
  /* inglés */
  'i',
  'you',
  'we',
  'it',
  'this',
  'that',
  'the',
  'an',
  'your',
  'my',
  'our',
  'for',
  'at',
  'on',
  'in',
  'with',
  'to',
  'so',
  'then',
  'now',
  'just',
  'and',
  'do',
  'does',
  'shall',
  'should',
  'can',
  'may',
  'would',
  'want',
  'like',
  'go',
  'ahead',
  'proceed',
  'is',
  'are',
  'okay',
  'alright',
  'right',
  'correct',
  'fine',
  'good',
  'sounds',
  'sound',
  'everything',
  'all',
  'set',
  'ready',
  'let',
  'lets',
  'us',
  'please',
  'appointment',
]);
/** Lo que pide confirmar: sin esto (o su verbo), la pregunta es de otra cosa. */
const PIDE_CONFIRMAR =
  /\b(confirm\w*|procedo|procedemos|proceed|adelante|go ahead|parece bien|todo (bien|correcto|listo)|esta bien|de acuerdo|is (that|it|everything) (ok|okay|right|correct|alright|fine)|sounds? good|shall i|should i|do it|lo hago|hago la|cierro|dejo)\b/;
/** El verbo de cada propuesta («¿te la reservo?», «shall I cancel it?»). */
const VERBO_DE: Record<TipoPropuesta, RegExp> = {
  RESERVA: /^(reserv|book|agend)/,
  CANCELACION: /^(cancel|anul)/,
};
/** «Mañana» detrás de esto es la franja («por la mañana»), no el día. */
const ANTES_DE_LA_FRANJA = new Set(['la', 'esta', 'cada', 'toda', 'media']);
/**
 * Las franjas del día, en minutos (desde, hasta): «¿te la reservo por la
 * tarde?» pregunta por otra hora si la propuesta es a las 10:00.
 */
const FRANJAS: Record<string, [number, number]> = {
  manana: [0, 14 * 60],
  morning: [0, 12 * 60],
  mediodia: [11 * 60, 16 * 60],
  tarde: [12 * 60, 21 * 60],
  afternoon: [12 * 60, 18 * 60],
  noche: [19 * 60, 24 * 60],
  evening: [17 * 60, 24 * 60],
};
/**
 * Lo que, aunque vaya en otra frase de la respuesta, añade algo a la
 * propuesta: el «sí» puede ir también a eso («Te preparo el corte y
 * también te puedo poner una manicura. ¿Te parece bien?»).
 */
const ANADE_ALGO = new Set(['tambien', 'ademas', 'also', 'too', 'plus']);
/** Otra persona: la propuesta es solo para quien escribe. */
const OTRA_PERSONA = new Set([
  'hijo',
  'hija',
  'hijos',
  'hijas',
  'nino',
  'nina',
  'ninos',
  'ninas',
  'marido',
  'mujer',
  'esposo',
  'esposa',
  'pareja',
  'novio',
  'novia',
  'amigo',
  'amiga',
  'amigos',
  'amigas',
  'madre',
  'padre',
  'mama',
  'papa',
  'hermano',
  'hermana',
  'abuelo',
  'abuela',
  'personas',
  'daughter',
  'kid',
  'kids',
  'child',
  'children',
  'husband',
  'wife',
  'partner',
  'boyfriend',
  'girlfriend',
  'friend',
  'friends',
  'mother',
  'father',
  'mum',
  'mom',
  'dad',
  'brother',
  'sister',
  'people',
]);
/** Un precio («18 €», «45.000 COP», «$ 25.000»): no cambia lo que se confirma. */
const PRECIO =
  /(?:[$€]\s*\d[\d.,]*)|(?:\b\d[\d.,]*\s*(?:€|eur\b|euros?\b|usd\b|cop\b|pesos?\b|dolares\b|dollars?\b))/g;

/** Lo que la pregunta necesita saber de fuera de la propuesta. */
export interface DatosDeLaPregunta {
  /** hoy (YYYY-MM-DD), para leer «mañana» u «hoy» en la pregunta */
  hoy?: string | null;
  /** su nombre de pila: «¿Te la reservo, Lucía?» */
  nombre?: string | null;
}

/** Las palabras que explica la propuesta: servicios, profesionales, sede y día. */
function palabrasDeLaPropuesta(
  propuesta: PropuestaGuardada,
  datos: DatosDeLaPregunta,
): Set<string> {
  const textos: Array<string | null | undefined> = [
    propuesta.sede,
    ...(propuesta.tramos ?? []).flatMap((t) => [t?.servicio, t?.profesional]),
    propuesta.cita?.servicio,
    propuesta.cita?.sede,
    propuesta.cita?.profesional,
    propuesta.cita?.fecha,
    datos.nombre,
  ];
  if (esDiaValido(propuesta.dia)) {
    textos.push(
      fechaLarga(propuesta.dia, 'es'),
      fechaLarga(propuesta.dia, 'en'),
      propuesta.dia.slice(0, 4),
    );
    if (esDiaValido(datos.hoy)) {
      textos.push(
        fechaRelativa(propuesta.dia, datos.hoy, 'es'),
        fechaRelativa(propuesta.dia, datos.hoy, 'en'),
      );
    }
  }
  return new Set(
    textos
      .filter((x): x is string => typeof x === 'string')
      .flatMap((x) => normalizar(x).split(/[^a-z0-9]+/))
      .filter(Boolean),
  );
}

/**
 * Las horas de una pregunta («10:00», «10:30h», «5pm», «a las 10», «at
 * 9»), en minutos, y la pregunta sin ellas.
 */
function horasDe(pregunta: string): { horas: number[]; resto: string } {
  const horas: number[] = [];
  const apunta = (h: string, m?: string, sufijo?: string) => {
    let hora = Number(h);
    if (sufijo === 'pm' && hora < 12) hora += 12;
    if (sufijo === 'am' && hora === 12) hora = 0;
    horas.push(hora * 60 + Number(m ?? 0));
    return ' ';
  };
  const resto = pregunta
    .replace(/\b(\d{1,2}):(\d{2})\s*(am|pm|h)?\b/g, (_, h, m, s) =>
      apunta(h, m, s),
    )
    .replace(/\b(\d{1,2})\s*(am|pm|h)\b/g, (_, h, s) => apunta(h, undefined, s))
    /* «a las 11», «para las 11», «la 1»: con «la» o «las» es la hora */
    .replace(/\b(?:las?|at|around|by)\s+(\d{1,2})\b/g, (_, h) => apunta(h));
  return { horas, resto };
}

/** ¿Es la hora de la propuesta? «A las 4» vale por las 16:00. */
const esSuHora = (minutos: number, suya: number | null) =>
  suya !== null &&
  (minutos === suya || (minutos < 13 * 60 && minutos + 12 * 60 === suya));

/** La hora de la propuesta («10:00»), en minutos; null si no la lleva. */
function horaDeLaPropuesta(propuesta: PropuestaGuardada): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(
    propuesta.hora ?? propuesta.cita?.hora ?? '',
  );
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** ¿Esta pregunta solo pide confirmar esa propuesta? */
function preguntaSoloConfirma(
  pregunta: string,
  propuesta: PropuestaGuardada,
  suyas: ReadonlySet<string>,
): boolean {
  const { horas, resto } = horasDe(pregunta);
  const suHora = horaDeLaPropuesta(propuesta);
  if (horas.some((m) => !esSuHora(m, suHora))) return false;
  const palabras = resto.split(/[^a-z0-9]+/).filter(Boolean);
  const suVerbo = VERBO_DE[propuesta.tipo];
  const otroVerbo =
    VERBO_DE[propuesta.tipo === 'RESERVA' ? 'CANCELACION' : 'RESERVA'];
  const diceSuVerbo = palabras.some((p) => suVerbo.test(p));
  if (!diceSuVerbo && !PIDE_CONFIRMAR.test(resto)) return false;
  return palabras.every((p, i) => {
    /* «por la tarde», «evening»: vale si la propuesta cae en esa franja.
       «Mañana» sin «la» delante es el día («el corte de mañana»). */
    const franja = FRANJAS[p];
    if (
      franja &&
      (p !== 'manana' || ANTES_DE_LA_FRANJA.has(palabras[i - 1] ?? ''))
    ) {
      return suHora !== null && suHora >= franja[0] && suHora < franja[1];
    }
    if (PREGUNTA_DE_CONFIRMAR.has(p) || suyas.has(p)) return true;
    if (/^confirm/.test(p) || suVerbo.test(p)) return true;
    /* «¿Cancelo tu reserva del lunes?»: en una cancelación, «reserva» es
       la cita que se cancela. En una reserva, cancelar es otra cosa. */
    return otroVerbo.test(p) && propuesta.tipo === 'CANCELACION' && diceSuVerbo;
  });
}

/**
 * ¿La respuesta anterior preguntaba, y solo si confirma ESTA propuesta?
 * Tiene que haber al menos una pregunta, y todas tienen que pedir
 * confirmarla («¿Lo confirmo?», «¿Te la reservo?», «¿Confirmas que
 * cancele tu corte del miércoles a las 10:00?») sin nada que la propuesta
 * no lleve: ni «también», ni otra persona, otro día, otra hora u otro
 * servicio, ni dar a elegir. Y en toda la respuesta, nada que añada algo
 * («también», «además», otra persona). Un texto que no preguntaba nada
 * (un aviso, el texto fijo de un turno cortado) no cuenta: un «vale» ahí
 * no es un «sí» a la propuesta.
 */
export function pideSoloConfirmar(
  texto: string | null | undefined,
  propuesta: PropuestaGuardada,
  datos: DatosDeLaPregunta = {},
): boolean {
  /* Como normalizar, pero sin juntar las líneas: una lista sin puntos
     («Resumen:\n- Corte…\nShall I book it?») no es parte de la pregunta. */
  const t = normalizarClave(texto ?? '')
    .replace(/[’'`´]/g, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(PRECIO, ' ')
    /* «10.30» es una hora: que el punto no parta la pregunta */
    .replace(/\b(\d{1,2})\.(\d{2})\b/g, '$1:$2');
  const preguntas = t.match(/[^.!?¿¡\n]*\?/g) ?? [];
  if (preguntas.length === 0) return false;
  const suyas = palabrasDeLaPropuesta(propuesta, datos);
  const anade = t
    .split(/[^a-z0-9]+/)
    .some((p) => (ANADE_ALGO.has(p) || OTRA_PERSONA.has(p)) && !suyas.has(p));
  /* «son» en inglés es «hijo»; en español, «son las 10:00». */
  if (anade || /\b(as well|(your|my|his|her|their|our|for) sons?)\b/.test(t)) {
    return false;
  }
  return preguntas.every((p) => preguntaSoloConfirma(p, propuesta, suyas));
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

/** Hoy para el cliente (su huso, o el de España si no se sabe). */
function hoyDelCliente(ctx: ContextoConversacion, ahora?: number): string {
  const zona = ctx.perfil?.zona;
  return diaEnZona(
    new Date(ahora ?? Date.now()),
    zonaValida(zona) ? zona : 'Europe/Madrid',
  );
}

/**
 * La herramienta que la primera llamada al modelo usa sí o sí, o null.
 * Solo con un mensaje escrito (un toque ya dice lo que eligió):
 *  · confirmar: solo si el «sí» no deja ninguna duda, porque así se
 *    reserva o se cancela sin que el modelo pueda preguntar. Hace falta
 *    todo esto: la respuesta anterior enseñó el resumen (o la
 *    cancelación) de la propuesta pendiente y nada más que se pueda
 *    elegir; preguntaba, y solo si confirma esa propuesta
 *    (pideSoloConfirmar); y el mensaje es un «sí» a secas o confirma lo
 *    de esa propuesta (esSoloUnSi). confirmar sigue comprobando la
 *    referencia.
 *  · sugerir_extra: pide añadir un servicio con una hora elegida (un
 *    hueco de la lista, antes o en este mismo mensaje) o una reserva
 *    preparada, y no es el servicio que ya va a reservar.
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
    /* Cualquier otra tarjeta (un extra, huecos, opciones, sus citas, otra
       propuesta…) da algo más a lo que decir que sí. «Cliente habitual»
       solo informa. */
    const otraEleccion = tarjetas.some(
      (t) =>
        t?.tipo !== 'cliente' &&
        !(t?.tipo === suTarjeta && t?.propuesta === propuesta.ref),
    );
    if (
      laEnseno &&
      !otraEleccion &&
      esSoloUnSi(p.texto, propuesta.tipo) &&
      pideSoloConfirmar(p.anterior?.texto, propuesta, {
        hoy: hoyDelCliente(p.ctx, p.ahora),
        nombre: p.ctx.perfil?.nombre,
      })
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
  if (horaElegida && pideAnadir(p.texto, p.ctx)) return 'sugerir_extra';

  if (!viva && pideSusCitas(p.texto)) return 'mis_citas';
  return null;
}
