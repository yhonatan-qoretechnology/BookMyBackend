/* ============================================================
   ¿Dice el texto algo que ninguna herramienta ha hecho?
   ------------------------------------------------------------
   El modelo a veces escribe «He preparado la cancelación…
   ¿Confirmas?» sin haber llamado a preparar_cancelacion, o «te
   he reservado» sin haber reservado. Aquí se detectan esas frases
   (español e inglés, sin tildes ni mayúsculas) y se comprueban
   contra lo que de verdad hay: las tarjetas de este turno, la
   propuesta pendiente y lo que ya se ejecutó en este chat. Una
   frase negada («aún no está confirmada») no cuenta.

   Sobre lo hecho hay dos clases de frases:
    · ACCIÓN («te he reservado», «I've cancelled»): dice que lo
      acaba de hacer. Solo vale con su tarjeta en esta respuesta.
    · ESTADO («tu cita está confirmada», «it's cancelled»): dice
      cómo está una cita. Vale también con lo ya ejecutado en este
      chat (en cualquier turno) y, si dice que está confirmada, con
      sus citas recién consultadas (la tarjeta de mis_citas).
============================================================ */
import { Idioma } from './formato';

export type TipoAfirmacion =
  | 'preparada'
  | 'pide_confirmar'
  /** acción: «te he reservado», «I've booked» */
  | 'reserva_hecha'
  /** acción: «he cancelado tu cita», «I've cancelled» */
  | 'cancelacion_hecha'
  /** estado: «tu cita está confirmada», «you're booked» */
  | 'cita_confirmada'
  /** estado: «tu cita está cancelada», «it's cancelled» */
  | 'cita_cancelada';

export type Sobre = 'RESERVA' | 'CANCELACION';

export interface Afirmacion {
  tipo: TipoAfirmacion;
  /** de qué habla la frase, si se sabe */
  sobre: Sobre | null;
}

export interface Respaldo {
  /** tipos de las tarjetas de este turno */
  tarjetas: ReadonlySet<string>;
  /**
   * Propuesta pendiente (sin caducar) que respalda «está preparada» o
   * «¿la confirmo?». Null si en esta respuesta se eligió o se buscó otra
   * cosa: entonces la frase habla de lo nuevo, no de la propuesta vieja.
   */
  pendiente: Sobre | null;
  /** lo último que se ejecutó en este chat, en cualquier turno */
  ejecutada: Sobre | null;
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
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(\w+\s+)?(reservado|agendado)\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(booked|reserved)\b/,
  ],
  cancelacion_hecha: [
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(\w+\s+)?(cancelado|anulado)\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(cancelled|canceled)\b/,
  ],
  cita_confirmada: [
    /\b(tu|la|su|esa|esta|una)\s+(reserva|cita)\b[^.!?]{0,60}?\b(esta|queda|quedo|ha quedado|ha sido|fue)\s+(\w+\s+)?(confirmad[ao]|reservad[ao]|hech[ao]|agendad[ao])\b/,
    new RegExp(
      `${INICIO}(ya\\s+)?(esta|queda|quedo|ha quedado)\\s+(confirmad[ao]|reservad[ao])\\b`,
    ),
    /\b(reserva|cita)\s+(confirmada|hecha|realizada|completada|creada|agendada)\b/,
    /\bya\s+tienes\s+(tu|la|una)\s+(cita|reserva)\b/,
    /\b(your|the)\s+(booking|appointment|reservation)\b[^.!?]{0,60}?\b(is|has been|was)\s+(now\s+)?(confirmed|booked|made|set)\b/,
    /\byou(re| are)\s+(all\s+)?(booked|set)\b/,
    /\b(booking|appointment|reservation)\s+confirmed\b/,
    new RegExp(`${INICIO}(its|it is)\\s+(now\\s+)?(confirmed|booked)\\b`),
  ],
  cita_cancelada: [
    /\b(tu|la|su|esa|esta)\s+(reserva|cita)\b[^.!?]{0,60}?\b(esta|queda|quedo|ha quedado|ha sido|fue)\s+(\w+\s+)?(cancelad[ao]|anulad[ao])\b/,
    new RegExp(
      `${INICIO}(ya\\s+)?(esta|queda|quedo|ha quedado)\\s+(cancelad[ao]|anulad[ao])\\b`,
    ),
    /\b(reserva|cita)\s+(cancelada|anulada)\b/,
    /\bcancelacion\s+(hecha|confirmada|completada|realizada)\b/,
    /\b(your|the)\s+(booking|appointment|reservation)\b[^.!?]{0,60}?\b(is|has been|was)\s+(now\s+)?(cancelled|canceled)\b/,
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
  /* Nombra el botón Confirmar: cuenta siempre. */
  pide_confirmar: [
    /\b(pulsa|toca|dale|presiona|pincha)\s+(\w+\s+){0,3}confirmar\b/,
    /\b(tap|press|hit|click)\s+(\w+\s+){0,2}confirm\b/,
  ],
};

/* ── «¿La confirmo?» dentro de una pregunta ───────────────────
   Solo cuenta si lo que pide confirmar es una reserva, una cita, una
   cancelación o la propuesta. Una pregunta para aclarar algo («¿me
   confirmas la ciudad?», «can you confirm the date?», «¿me confirmas
   que es para mañana?») no pide confirmar nada. */

/** Confirmar una reserva, una cita, una cancelación o la propuesta. */
const CONFIRMAR_RESERVA =
  /\bconfirm\w*\s+((la|el|los|las|tu|tus|su|sus|esta|esa|este|ese|nueva|the|your|this|that|new)\s+){0,2}(reservas?|citas?|cancelacion|anulacion|propuestas?|bookings?|appointments?|reservations?|cancellation)\b/;

/** «¿Confirmas que…?», «Can you confirm that…?»: lo que sigue decide. */
const CONFIRMAR_QUE = /\bconfirm\w*\s+(que|that)\s+(\w.*)$/;

/** Reservar o cancelar, dicho de cualquier forma («Bookmy» no cuenta). */
const RESERVAR_O_CANCELAR =
  /\b(reserv\w*|book(?!my)\w*|agend\w*|cancel\w*|anul\w*)/;

/** «¿Lo confirmas?», «¿Confirmas?», «Shall I confirm it?»: sin decir qué. */
const CONFIRMAR_SIN_DECIR_QUE: RegExp[] = [
  /\b(la|lo|las|los|me la|me lo|te la|te lo|se la|se lo|nos la|nos lo)\s+confirm\w*/,
  /\bconfirm\w*\s*\?/,
  /\bconfirm\s+(it|this|that)\b/,
];

/** El texto habla de una reserva, una cita, una cancelación o la propuesta. */
const DE_RESERVAS =
  /\b(reserv\w*|book(?!my)\w*|agend\w*|cancel\w*|anul\w*|citas?|appointments?|propuestas?|resumen|summary)\b/;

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
  const reserva = /\b(reserv\w*|book(?!my)\w*)/.test(fragmento);
  if (cancela && !reserva) return 'CANCELACION';
  if (reserva && !cancela) return 'RESERVA';
  return null;
}

/** De qué habla: primero la frase; si no lo dice, el texto entero. */
function sobreEn(texto: string, indice: number): Sobre | null {
  return sobreQue(fraseEn(texto, indice)) ?? sobreQue(texto);
}

/** ¿Pide esta pregunta que confirme una reserva o una cancelación? */
function preguntaPideConfirmar(pregunta: string, texto: string): boolean {
  if (coincide(pregunta, CONFIRMAR_RESERVA)) return true;
  const que = CONFIRMAR_QUE.exec(pregunta);
  if (que && coincide(pregunta, CONFIRMAR_QUE)) {
    return RESERVAR_O_CANCELAR.test(que[2]);
  }
  return (
    CONFIRMAR_SIN_DECIR_QUE.some((p) => coincide(pregunta, p)) &&
    DE_RESERVAS.test(texto)
  );
}

/** Lo que afirma el texto (sin mirar si es verdad). */
export function afirmacionesDe(texto: string): Afirmacion[] {
  const t = normalizarTexto(texto);
  if (!t) return [];
  const encontradas: Afirmacion[] = [];
  for (const tipo of [
    'reserva_hecha',
    'cancelacion_hecha',
    'cita_confirmada',
    'cita_cancelada',
    'preparada',
    'pide_confirmar',
  ] as const) {
    for (const patron of PATRONES[tipo]) {
      const m = coincide(t, patron);
      if (m) {
        encontradas.push({
          tipo,
          sobre:
            tipo === 'reserva_hecha' || tipo === 'cita_confirmada'
              ? 'RESERVA'
              : tipo === 'cancelacion_hecha' || tipo === 'cita_cancelada'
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
      if (preguntaPideConfirmar(frase, t)) {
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
    /* Acción: «te he reservado» solo con la reserva hecha en esta respuesta. */
    case 'reserva_hecha':
      return r.tarjetas.has('confirmada');
    case 'cancelacion_hecha':
      return r.tarjetas.has('cancelada');
    /* Estado: también lo ejecutado antes en este chat, y sus citas
       recién consultadas (mis_citas solo trae las que siguen en pie). */
    case 'cita_confirmada':
      return (
        r.tarjetas.has('confirmada') ||
        r.tarjetas.has('citas') ||
        r.ejecutada === 'RESERVA'
      );
    case 'cita_cancelada':
      return r.tarjetas.has('cancelada') || r.ejecutada === 'CANCELACION';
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

/**
 * Nota de sistema para que el modelo lo arregle en una llamada más. Nunca
 * le empuja a confirmar: en la revisión, confirmar no se ejecuta (solo
 * con el «sí» de la persona en un mensaje nuevo o con el botón).
 */
export function notaDeRevision(
  a: Afirmacion,
  texto: string,
  r: Respaldo,
): string {
  const recortado = texto.length > 300 ? `${texto.slice(0, 300)}…` : texto;
  const inicio = `REVISIÓN DEL SISTEMA: tu respuesta («${recortado}»)`;
  const sinConfirmar =
    'No llames a confirmar en esta revisión: eso solo lo decide la persona, con su «sí» en un mensaje nuevo o con el botón Confirmar.';
  const cancelacion =
    a.sobre === 'CANCELACION' ||
    a.tipo === 'cancelacion_hecha' ||
    a.tipo === 'cita_cancelada';

  if (a.tipo === 'reserva_hecha' || a.tipo === 'cancelacion_hecha') {
    const hecho = a.tipo === 'reserva_hecha' ? 'reservado' : 'cancelado';
    const antes =
      r.ejecutada === (cancelacion ? 'CANCELACION' : 'RESERVA')
        ? ` Si hablabas de ${cancelacion ? 'la cancelación' : 'la reserva'} que ya se hizo antes en este chat, dilo como algo ya hecho, sin decir que lo acabas de hacer.`
        : '';
    const pendiente =
      r.pendiente === (cancelacion ? 'CANCELACION' : 'RESERVA')
        ? ' Hay una propuesta pendiente: pregúntale si la confirma.'
        : '';
    return `${inicio} decía que acabas de dejarlo ${hecho}, pero en esta respuesta no se ha ${hecho} nada. No lo afirmes.${antes}${pendiente} ${sinConfirmar}`;
  }
  if (a.tipo === 'cita_confirmada' || a.tipo === 'cita_cancelada') {
    const estado = a.tipo === 'cita_confirmada' ? 'confirmada' : 'cancelada';
    return `${inicio} decía que una cita está ${estado}, pero no lo respalda ninguna tarjeta de esta respuesta ni nada de lo ejecutado en este chat. Si habla de sus citas, míralas antes con mis_citas y di solo lo que salga (mis_citas solo trae las que siguen en pie). Si no, no lo afirmes. ${sinConfirmar}`;
  }
  const que: Record<'preparada' | 'pide_confirmar', string> = {
    preparada: cancelacion
      ? 'que la cancelación está preparada'
      : 'que la reserva está preparada',
    pide_confirmar: cancelacion
      ? 'que confirmara una cancelación'
      : 'que confirmara una reserva',
  };
  const como = cancelacion
    ? 'Para cancelar: mis_citas → preparar_cancelacion (enseña la tarjeta) → su «sí» en un mensaje nuevo → confirmar. Si ya ha dicho qué cita, llama ahora a mis_citas o a preparar_cancelacion.'
    : 'Para reservar: buscar_huecos → preparar_reserva (enseña la tarjeta) → su «sí» en un mensaje nuevo → confirmar. Si ya ha elegido la hora, llama ahora a preparar_reserva.';
  return `${inicio} decía ${que[a.tipo]}, pero en esta respuesta no hay ninguna propuesta preparada ni tarjeta que la enseñe. No lo afirmes. ${como} Si falta algo, pregúntaselo sin dar nada por hecho. ${sinConfirmar}`;
}

/**
 * Texto fijo cuando, aun así, el texto afirma algo sin respaldo: nunca se
 * le dice al usuario que algo está hecho o preparado si no lo está, y
 * nunca se le niega una reserva o una cancelación que sí se hizo.
 */
export function textoSinRespaldo(
  a: Afirmacion,
  r: Respaldo,
  idioma: Idioma,
): string {
  const en = idioma === 'en';
  const cancelacion = a.sobre === 'CANCELACION';

  if (a.tipo === 'preparada' || a.tipo === 'pide_confirmar') {
    if (cancelacion) {
      return en
        ? "I haven't prepared that cancellation yet. Tell me which appointment you want to cancel and I'll show it to you to confirm."
        : 'Aún no he preparado esa cancelación. Dime qué cita quieres cancelar y te la enseño para que lo confirmes.';
    }
    return en
      ? "I haven't prepared that booking yet. Choose the service and the time and I'll show you the summary to confirm."
      : 'Aún no he preparado esa reserva. Elige el servicio y la hora y te enseño el resumen para que lo confirmes.';
  }

  /* Hay algo preparado en pantalla o pendiente: aún no está hecho. */
  if (!cancelacion && r.tarjetas.has('resumen')) {
    return en
      ? "It isn't booked yet: check the summary and tap Confirm if it's right."
      : 'Aún no está reservada: revisa el resumen y pulsa Confirmar si está bien.';
  }
  if (cancelacion && r.tarjetas.has('cancelacion')) {
    return en
      ? "It isn't cancelled yet: check the appointment and tap Confirm if you want to cancel it."
      : 'Aún no está cancelada: revisa la cita y pulsa Confirmar si quieres cancelarla.';
  }
  if (!cancelacion && r.pendiente === 'RESERVA') {
    return en
      ? "It isn't booked yet. If the summary is right, tell me yes and I'll confirm it."
      : 'Aún no está reservada. Si el resumen está bien, dime que sí y la confirmo.';
  }
  if (cancelacion && r.pendiente === 'CANCELACION') {
    return en
      ? "It isn't cancelled yet. If it's that appointment, tell me yes and I'll cancel it."
      : 'Aún no está cancelada. Si es esa cita, dime que sí y la cancelo.';
  }

  /* Cómo está una cita: sin negar nada, se ofrece mirarlo. */
  if (a.tipo === 'cita_confirmada' || a.tipo === 'cita_cancelada') {
    return en
      ? "So I don't tell you anything wrong, I'd rather check first. Shall I show you your appointments?"
      : 'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?';
  }

  /* «Te he reservado» sin reserva en este mensaje. Si este chat ya hizo
     algo antes, solo se habla de este mensaje: lo de antes sigue igual. */
  if (a.tipo === 'reserva_hecha') {
    if (r.ejecutada === 'RESERVA') {
      return en
        ? "I haven't made any new booking in this message; what you booked before stays as it was. If you want to book something else, tell me what and when."
        : 'En este mensaje no he hecho ninguna reserva nueva; lo que ya reservaste sigue igual. Si quieres reservar algo más, dime qué y cuándo.';
    }
    if (r.ejecutada) {
      return en
        ? "I haven't made any booking in this message. Tell me the service and the time and I'll show you the summary to confirm."
        : 'En este mensaje no he hecho ninguna reserva. Dime el servicio y la hora y te enseño el resumen para que lo confirmes.';
    }
    return en
      ? "I haven't made any booking yet. Tell me the service and the time and I'll show you the summary to confirm."
      : 'Todavía no he hecho ninguna reserva. Dime el servicio y la hora y te enseño el resumen para que lo confirmes.';
  }
  if (r.ejecutada === 'CANCELACION') {
    return en
      ? "I haven't cancelled anything in this message; what you cancelled before stays cancelled. If you want to cancel another appointment, tell me which one."
      : 'En este mensaje no he cancelado ninguna cita; lo que ya cancelaste sigue cancelado. Si quieres cancelar otra, dime cuál.';
  }
  if (r.ejecutada) {
    return en
      ? "I haven't cancelled any appointment in this message. Tell me which one you want to cancel and I'll show it to you to confirm."
      : 'En este mensaje no he cancelado ninguna cita. Dime cuál quieres cancelar y te la enseño para que lo confirmes.';
  }
  return en
    ? "I haven't cancelled any appointment yet. Tell me which one you want to cancel and I'll show it to you to confirm."
    : 'Todavía no he cancelado ninguna cita. Dime cuál quieres cancelar y te la enseño para que lo confirmes.';
}

/**
 * ¿Dice el texto que es una prueba o algo simulado? Solo frases que lo
 * dicen de verdad: «Prueba a elegir otra hora» o «your COVID test
 * appointment» no cuentan.
 */
export function diceQueEsPrueba(texto: string): boolean {
  return /\b(simulad\w*|simulat\w*|de prueba|es una prueba|era una prueba|en (el )?modo prueba|de mentira|no es real|no (se ha \w+|ha sido \w+) de verdad|test (booking|mode|cancellation)|in test mode|(is|was|its|just|only) a test|not real|isnt real)\b/.test(
    normalizarTexto(texto),
  );
}
