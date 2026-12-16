/* ============================================================
   ¿Dice el texto algo que ninguna herramienta ha hecho?
   ------------------------------------------------------------
   El modelo a veces escribe «He preparado la cancelación…
   ¿Confirmas?» sin haber llamado a preparar_cancelacion, o «tu
   cita está confirmada» sin haber reservado. Aquí se detectan esas
   frases (español e inglés, sin tildes ni mayúsculas) y se
   comprueban contra lo que de verdad hay: las tarjetas de este
   turno, la propuesta pendiente y lo que se ejecutó hace poco.
   Una frase negada («aún no está confirmada») no cuenta.
============================================================ */
import { Idioma } from './formato';

export type TipoAfirmacion =
  | 'preparada'
  | 'pide_confirmar'
  | 'reserva_hecha'
  | 'cancelacion_hecha';

export type Sobre = 'RESERVA' | 'CANCELACION';

export interface Afirmacion {
  tipo: TipoAfirmacion;
  /** de qué habla la frase, si se sabe */
  sobre: Sobre | null;
}

export interface Respaldo {
  /** tipos de las tarjetas de este turno */
  tarjetas: ReadonlySet<string>;
  /** propuesta pendiente (sin caducar) al acabar el turno */
  pendiente: Sobre | null;
  /** propuesta ejecutada en este turno o en los dos anteriores */
  recienEjecutada: Sobre | null;
}

const NEGACION =
  /\b(no|not|nunca|never|tampoco|aun no|todavia no|isnt|arent|wasnt|werent|hasnt|havent|hadnt|didnt|dont|doesnt|cant|cannot|wont|couldnt)\b/;

/**
 * Frases sin sujeto: «ya está confirmada», «it's cancelled». Va detrás
 * de una pausa (lookbehind: la negación se busca solo en su frase).
 */
const INICIO = String.raw`(?<=^|[,.;:!¡¿?]\s*|\by\s+|\band\s+)`;

const PATRONES: Record<TipoAfirmacion, RegExp[]> = {
  reserva_hecha: [
    /\b(tu|la|su|esa|esta|una)\s+(reserva|cita)\b[^.!?]{0,60}?\b(esta|queda|quedo|ha quedado|ha sido|fue)\s+(\w+\s+)?(confirmad[ao]|reservad[ao]|hech[ao]|agendad[ao])\b/,
    new RegExp(
      `${INICIO}(ya\\s+)?(esta|queda|quedo|ha quedado)\\s+(confirmad[ao]|reservad[ao])\\b`,
    ),
    /\b(reserva|cita)\s+(confirmada|hecha|realizada|completada|creada|agendada)\b/,
    /\b(he|hemos|te he|te hemos|ya he|ya te he)\s+(\w+\s+)?(reservado|agendado)\b/,
    /\bya\s+tienes\s+(tu|la|una)\s+(cita|reserva)\b/,
    /\b(your|the)\s+(booking|appointment|reservation)\b[^.!?]{0,60}?\b(is|has been|was)\s+(now\s+)?(confirmed|booked|made|set)\b/,
    /\b(ive|i have|weve|we have)\s+(\w+\s+)?(booked|reserved)\b/,
    /\byou(re| are)\s+(all\s+)?(booked|set)\b/,
    /\b(booking|appointment|reservation)\s+confirmed\b/,
    new RegExp(`${INICIO}(its|it is)\\s+(now\\s+)?(confirmed|booked)\\b`),
  ],
  cancelacion_hecha: [
    /\b(tu|la|su|esa|esta)\s+(reserva|cita)\b[^.!?]{0,60}?\b(esta|queda|quedo|ha quedado|ha sido|fue)\s+(\w+\s+)?(cancelad[ao]|anulad[ao])\b/,
    new RegExp(
      `${INICIO}(ya\\s+)?(esta|queda|quedo|ha quedado)\\s+(cancelad[ao]|anulad[ao])\\b`,
    ),
    /\b(reserva|cita)\s+(cancelada|anulada)\b/,
    /\bcancelacion\s+(hecha|confirmada|completada|realizada)\b/,
    /\b(he|hemos|te he|te hemos|ya he|ya te he)\s+(\w+\s+)?(cancelado|anulado)\b/,
    /\b(your|the)\s+(booking|appointment|reservation)\b[^.!?]{0,60}?\b(is|has been|was)\s+(now\s+)?(cancelled|canceled)\b/,
    /\b(ive|i have|weve|we have)\s+(\w+\s+)?(cancelled|canceled)\b/,
    /\b(appointment|booking|reservation)\s+(cancelled|canceled)\b/,
    /\bcancellation\s+(is\s+)?(confirmed|done|complete)\b/,
    new RegExp(`${INICIO}(its|it is)\\s+(now\\s+)?(cancelled|canceled)\\b`),
  ],
  preparada: [
    /\b(he|hemos|te he|te hemos|le he|ya he|ya te he)\s+(\w+\s+){0,2}preparad[oa]s?\b/,
    /\b(esta|estan|queda|quedan|quedo|tienes|tiene|tengo)\s+(\w+\s+)?preparad[oa]s?\b/,
    /\b(dejo|dejamos|te dejo)\s+(\w+\s+){0,3}preparad[oa]s?\b/,
    /\b(ive|i have|weve|we have|i just)\s+(\w+\s+){0,2}prepared\b/,
    /\b(is|are|its|it is)\s+(now\s+)?(prepared|ready to confirm)\b/,
  ],
  pide_confirmar: [
    /\b(pulsa|toca|dale|presiona|pincha)\s+(\w+\s+){0,3}confirmar\b/,
    /\b(tap|press|hit|click)\s+(\w+\s+){0,2}confirm\b/,
  ],
};

/** Solo dentro de una pregunta: «¿lo confirmas?», «shall I confirm it?». */
const PIDE_CONFIRMAR_EN_PREGUNTA: RegExp[] = [
  /\b(la|lo|las|los|me la|me lo|te la|te lo|se la|se lo|nos la|nos lo)\s+confirm\w*/,
  /\bconfirm\w*\s+(la|tu|esta|esa|el|su)\s+(\w+\s+)?(reserva|cita|cancelacion|anulacion|propuesta)\b/,
  /\bconfirm(as|amos|o|ame)\s+que\b/,
  /¿\s*(me\s+)?confirm(as|amos|o)\s*\?/,
  /\b(do|can|would|will|shall|should)\s+(you|i|we)\s+(\w+\s+){0,2}confirm\b/,
  /\bconfirm\s+(it|this|that|the\s+\w+|your\s+\w+)\b/,
  /(^|[.!¡])\s*confirm\s*\?/,
];

export function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[’‘`´']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** El trozo de la frase que va antes de `indice`, desde la última pausa. */
function antesEnLaFrase(texto: string, indice: number): string {
  const antes = texto.slice(Math.max(0, indice - 40), indice);
  const corte = Math.max(
    ...[',', '.', ';', ':', '!', '?', '¡', '¿'].map((c) =>
      antes.lastIndexOf(c),
    ),
  );
  return antes.slice(corte + 1);
}

/** ¿Alguna coincidencia del patrón que no esté negada? */
function coincide(texto: string, patron: RegExp): { indice: number } | null {
  const global = new RegExp(
    patron.source,
    patron.flags.includes('g') ? patron.flags : `${patron.flags}g`,
  );
  for (const m of texto.matchAll(global)) {
    const indice = m.index ?? 0;
    if (NEGACION.test(`${antesEnLaFrase(texto, indice)} ${m[0]}`)) continue;
    return { indice };
  }
  return null;
}

/** La frase (entre puntos) que contiene `indice`. */
function fraseEn(texto: string, indice: number): string {
  const inicio = Math.max(
    ...['.', '!', '?'].map((c) =>
      texto.lastIndexOf(c, Math.max(0, indice - 1)),
    ),
  );
  const fines = ['.', '!', '?']
    .map((c) => texto.indexOf(c, indice))
    .filter((i) => i >= 0);
  return texto.slice(
    inicio + 1,
    fines.length ? Math.min(...fines) + 1 : texto.length,
  );
}

function sobreQue(fragmento: string): Sobre | null {
  const cancela = /\b(cancel\w*|anul\w*)/.test(fragmento);
  const reserva = /\b(reserv\w*|book\w*)/.test(fragmento);
  if (cancela && !reserva) return 'CANCELACION';
  if (reserva && !cancela) return 'RESERVA';
  return null;
}

/** De qué habla: primero la frase; si no lo dice, el texto entero. */
function sobreEn(texto: string, indice: number): Sobre | null {
  return sobreQue(fraseEn(texto, indice)) ?? sobreQue(texto);
}

/** Lo que afirma el texto (sin mirar si es verdad). */
export function afirmacionesDe(texto: string): Afirmacion[] {
  const t = normalizarTexto(texto);
  if (!t) return [];
  const encontradas: Afirmacion[] = [];
  for (const tipo of [
    'reserva_hecha',
    'cancelacion_hecha',
    'preparada',
    'pide_confirmar',
  ] as const) {
    for (const patron of PATRONES[tipo]) {
      const m = coincide(t, patron);
      if (m) {
        encontradas.push({
          tipo,
          sobre:
            tipo === 'reserva_hecha'
              ? 'RESERVA'
              : tipo === 'cancelacion_hecha'
                ? 'CANCELACION'
                : sobreEn(t, m.indice),
        });
        break;
      }
    }
  }
  if (!encontradas.some((a) => a.tipo === 'pide_confirmar')) {
    for (const pregunta of t.matchAll(/[^.!?¡]*\?/g)) {
      const frase = pregunta[0];
      const m = PIDE_CONFIRMAR_EN_PREGUNTA.map((p) => coincide(frase, p)).find(
        Boolean,
      );
      if (m) {
        encontradas.push({
          tipo: 'pide_confirmar',
          sobre: sobreQue(frase) ?? sobreQue(t),
        });
        break;
      }
    }
  }
  return encontradas;
}

function respaldada(a: Afirmacion, r: Respaldo): boolean {
  switch (a.tipo) {
    case 'reserva_hecha':
      /* Una reserva hecha en este turno, sus citas recién consultadas o
         una reserva de hace un momento. */
      return (
        r.tarjetas.has('confirmada') ||
        r.tarjetas.has('citas') ||
        r.recienEjecutada === 'RESERVA'
      );
    case 'cancelacion_hecha':
      return r.tarjetas.has('cancelada') || r.recienEjecutada === 'CANCELACION';
    default: {
      const reserva = r.tarjetas.has('resumen') || r.pendiente === 'RESERVA';
      const cancelacion =
        r.tarjetas.has('cancelacion') || r.pendiente === 'CANCELACION';
      if (a.sobre === 'RESERVA') return reserva;
      if (a.sobre === 'CANCELACION') return cancelacion;
      return reserva || cancelacion;
    }
  }
}

/** La primera afirmación del texto que nada respalda, o null. */
export function afirmacionSinRespaldo(
  texto: string,
  r: Respaldo,
): Afirmacion | null {
  return afirmacionesDe(texto).find((a) => !respaldada(a, r)) ?? null;
}

/** Nota de sistema para que el modelo lo arregle en una llamada más. */
export function notaDeRevision(a: Afirmacion, texto: string): string {
  const cancelacion =
    a.sobre === 'CANCELACION' || a.tipo === 'cancelacion_hecha';
  const que: Record<TipoAfirmacion, string> = {
    preparada: cancelacion
      ? 'que la cancelación está preparada'
      : 'que la reserva está preparada',
    pide_confirmar: cancelacion
      ? 'que confirmara una cancelación'
      : 'que confirmara una reserva',
    reserva_hecha: 'que la reserva está hecha',
    cancelacion_hecha: 'que la cita está cancelada',
  };
  const como = cancelacion
    ? 'Para cancelar hace falta mis_citas → preparar_cancelacion (enseña la tarjeta) → su confirmación → confirmar.'
    : 'Para reservar hace falta buscar_huecos → preparar_reserva (enseña la tarjeta) → su confirmación → confirmar.';
  const recortado = texto.length > 300 ? `${texto.slice(0, 300)}…` : texto;
  return `REVISIÓN DEL SISTEMA: tu respuesta («${recortado}») decía ${que[a.tipo]}, pero en esta respuesta ninguna herramienta lo ha hecho y no hay tarjeta que lo enseñe. No lo afirmes. ${como} Si el usuario ya ha dicho lo que quiere, llama ahora a la herramienta que toca; si falta algo, pregúntaselo sin dar nada por hecho.`;
}

/**
 * Texto fijo cuando, aun así, el texto afirma algo sin respaldo: nunca
 * se le dice al usuario que algo está hecho o preparado si no lo está.
 */
export function textoSinRespaldo(
  a: Afirmacion,
  r: Respaldo,
  idioma: Idioma,
): string {
  const en = idioma === 'en';
  if (a.tipo === 'reserva_hecha') {
    if (r.tarjetas.has('resumen')) {
      return en
        ? "It isn't booked yet: check the summary and tap Confirm if it's right."
        : 'Aún no está reservada: revisa el resumen y pulsa Confirmar si está bien.';
    }
    return en
      ? "I haven't made any booking yet. Choose the service and the time again and I'll show you the summary to confirm."
      : 'Todavía no he hecho ninguna reserva. Elige de nuevo el servicio y la hora y te enseño el resumen para que lo confirmes.';
  }
  if (a.tipo === 'cancelacion_hecha') {
    if (r.tarjetas.has('cancelacion')) {
      return en
        ? "It isn't cancelled yet: check the appointment and tap Confirm if you want to cancel it."
        : 'Aún no está cancelada: revisa la cita y pulsa Confirmar si quieres cancelarla.';
    }
    return en
      ? "I haven't cancelled any appointment yet. Tell me again which one you want to cancel and I'll show it to you to confirm."
      : 'Todavía no he cancelado ninguna cita. Dime otra vez cuál quieres cancelar y te la enseño para que lo confirmes.';
  }
  if (a.sobre === 'CANCELACION') {
    return en
      ? "I haven't prepared the cancellation yet. Tell me again which appointment you want to cancel and I'll show it to you to confirm."
      : 'Todavía no he preparado la cancelación. Dime otra vez qué cita quieres cancelar y te la enseño para que lo confirmes.';
  }
  return en
    ? "I haven't prepared anything to confirm yet. Choose the service and the time again and I'll show you the summary."
    : 'Todavía no he preparado nada para confirmar. Elige de nuevo el servicio y la hora y te enseño el resumen.';
}

/** ¿Dice el texto que es una prueba o algo simulado? */
export function diceQueEsPrueba(texto: string): boolean {
  return /\b(simulad\w*|prueba|de mentira|simulat\w*|test|not real|no real)\b/.test(
    normalizarTexto(texto),
  );
}
