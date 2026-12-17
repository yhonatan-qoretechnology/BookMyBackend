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

   Y, con lo que hay en esta respuesta, tres cosas más:
    · «He cambiado tu reserva»: desde el chat no se cambia ninguna
      (sí la propuesta, si la enseña ahora y pide confirmarla).
    · Unos huecos puestos en otro día («el viernes tienes a las
      9:00» con la tarjeta de hoy).
    · Ofrecer añadir un servicio con su precio sin que ninguna
      herramienta lo haya ofrecido (un extra inventado).
============================================================ */
import { fechaLarga, Idioma } from './formato';
import { DIA_DE_LA_SEMANA, diaSemanaDeDia, sumarDias } from './tiempo';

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
  | 'cita_cancelada'
  /** «he actualizado tu reserva», «I've moved your booking» */
  | 'reserva_cambiada'
  /** los huecos de la tarjeta, puestos en otro día */
  | 'dia_de_huecos'
  /** «¿quieres añadir … por 10 €?» sin un extra que lo respalde */
  | 'extra_inventado';

export type Sobre = 'RESERVA' | 'CANCELACION';

export interface Afirmacion {
  tipo: TipoAfirmacion;
  /** de qué habla la frase, si se sabe */
  sobre: Sobre | null;
  /**
   * «He preparado» algo que no es una reserva (unas opciones, los huecos,
   * un botón, la carta…): lo respalda una tarjeta que enseñe algo así en
   * esta respuesta. Sin ninguna, cuenta como una reserva preparada.
   */
  deOtraCosa?: true;
  /**
   * «He cambiado la reserva a las 10:30. ¿La confirmo?»: el cambio es de
   * la propuesta (pide confirmarla o habla del resumen). Lo respalda una
   * propuesta enseñada en esta respuesta.
   */
  dePropuesta?: true;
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
  /** los huecos enseñados en esta respuesta, si los hay */
  huecos?: HuecosEnsenados | null;
  /**
   * Importes de los extras que de verdad se han ofrecido: la tarjeta de
   * extra de esta respuesta o una anterior que sigue sin contestar.
   */
  extras?: number[];
  /**
   * Importes que el chat ya enseña y no son un extra nuevo: el precio del
   * servicio elegido, el total de la propuesta, servicio + extra y los
   * precios de las tarjetas de esta respuesta.
   */
  importes?: number[];
}

export interface HuecosEnsenados {
  /** días (YYYY-MM-DD) de los huecos de las tarjetas */
  dias: string[];
  /** sus horas, HH:mm */
  horas: string[];
  /** hoy (YYYY-MM-DD), para «hoy» y «mañana» */
  hoy: string;
}

const NEGACION =
  /\b(no|not|nunca|never|tampoco|aun no|todavia no|isnt|arent|wasnt|werent|hasnt|havent|hadnt|didnt|dont|doesnt|cant|cannot|wont|couldnt)\b/;

/**
 * Frases sin sujeto: «ya está confirmada», «it's cancelled». Va detrás
 * de una pausa (lookbehind: la negación se busca solo en su frase).
 */
const INICIO = String.raw`(?<=^|[,.;:!¡¿?]\s*|\by\s+|\band\s+)`;

/** Las que se ven solo en el texto; las otras dos miran sus tarjetas. */
type TipoDeFrase = Exclude<TipoAfirmacion, 'dia_de_huecos' | 'extra_inventado'>;

const PATRONES: Record<TipoDeFrase, RegExp[]> = {
  reserva_hecha: [
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(\w+\s+)?(reservado|agendado)\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(booked|reserved)\b/,
    /* «te he apuntado para el viernes» (no «te he apuntado la nota») */
    /\b(te|le|os)\s+(he|hemos)\s+(apuntado|anotado|inscrito)\s+(para|a|al|en|con|hoy|manana|el\s+(dia|lunes|martes|miercoles|jueves|viernes|sabado|domingo))\b/,
    /\b(he|hemos|ya he|te he|ya te he|le he)\s+(guardado|apuntado|anotado|programado)\s+(tu|la|su|una)\s+(cita|reserva)\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(scheduled|set up|arranged|secured|made)\s+((your|the|a|an|this|that|new)\s+){0,2}(\w+\s+)?(appointments?|bookings?|reservations?)\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(scheduled|signed)\s+you\s+(in|up)\b/,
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
    /\b(esta|queda|quedo|ha quedado)\s+(reservad[ao]|apartad[ao]|guardad[ao])\s+para\s+(ti|usted|vos)\b/,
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
  /* Desde el chat no se cambia ninguna reserva: solo se cancela una y se
     reserva otra. */
  reserva_cambiada: [
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(\w+\s+)?(actualizado|cambiado|modificado|movido|reprogramado|ajustado)\s+(\w+\s+){0,3}?(reservas?|citas?)\b/,
    /\b(tu|la|su|esa|esta)\s+(reserva|cita)\b[^.!?]{0,60}?\b(esta|queda|quedo|ha quedado|ha sido|fue)\s+(\w+\s+)?(actualizad[ao]|cambiad[ao]|modificad[ao]|movid[ao]|reprogramad[ao])\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(updated|changed|modified|moved|rescheduled|amended)\s+(\w+\s+){0,3}?(bookings?|appointments?|reservations?)\b/,
    /\b(your|the)\s+(booking|appointment|reservation)\b[^.!?]{0,60}?\b(is|has been|was)\s+(now\s+)?(updated|changed|modified|moved|rescheduled)\b/,
  ],
  preparada: [
    /\b(he|hemos|te he|te hemos|le he|ya he|ya te he)\s+(\w+\s+){0,2}preparad[oa]s?\b/,
    /\b(esta|estan|queda|quedan|quedo|tienes|tiene|tengo)\s+(\w+\s+)?preparad[oa]s?\b/,
    /\b(dejo|dejamos|te dejo)\s+(\w+\s+){0,3}preparad[oa]s?\b/,
    /\b(ive|i have|weve|we have|i just)\s+(\w+\s+){0,2}prepared\b/,
    /\b(is|are|its|it is)\s+(now\s+)?(prepared|ready to confirm)\b/,
    /\b(esta|estan|queda|quedan)\s+(ya\s+)?list[ao]s?\s+para\s+(confirmar|reservar|cancelar)\b/,
    /\b(your|the)\s+(booking|appointment|reservation|cancellation)\b[^.!?]{0,40}?\b(is|its)\s+(now\s+|all\s+)?ready\b/,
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

interface Coincidencia {
  indice: number;
  texto: string;
}

/** Las coincidencias del patrón que no están negadas, en orden. */
function* coincidencias(
  texto: string,
  patron: RegExp,
): Generator<Coincidencia> {
  const global = new RegExp(
    patron.source,
    patron.flags.includes('g') ? patron.flags : `${patron.flags}g`,
  );
  for (const m of texto.matchAll(global)) {
    const indice = m.index ?? 0;
    if (NEGACION.test(`${antesEnLaFrase(texto, indice)} ${m[0]}`)) continue;
    yield { indice, texto: m[0] };
  }
}

/** ¿Alguna coincidencia del patrón que no esté negada? */
function coincide(texto: string, patron: RegExp): Coincidencia | null {
  for (const m of coincidencias(texto, patron)) return m;
  return null;
}

/**
 * ¿Acaba la frase en `i`? Un punto entre cifras no («$ 15.000», «9.30»):
 * es parte del número.
 */
function acabaFrase(texto: string, i: number): boolean {
  const c = texto[i];
  if (c === '!' || c === '?') return true;
  if (c !== '.') return false;
  return !(/\d/.test(texto[i - 1] ?? '') && /\d/.test(texto[i + 1] ?? ''));
}

/** Las frases de un texto, cada una con su punto (un «15.000» no corta). */
function frasesDe(texto: string): string[] {
  return texto.match(/(?:[^.!?]|(?<=\d)\.(?=\d))+[.!?]*/g) ?? [];
}

/** Dónde empieza y dónde acaba la frase (entre puntos) de `indice`. */
function limitesDeFrase(texto: string, indice: number): [number, number] {
  let inicio = Math.max(0, indice - 1);
  while (inicio >= 0 && !acabaFrase(texto, inicio)) inicio--;
  let fin = indice;
  while (fin < texto.length && !acabaFrase(texto, fin)) fin++;
  return [inicio + 1, Math.min(fin + 1, texto.length)];
}

/** La frase (entre puntos) que contiene `indice`. */
function fraseEn(texto: string, indice: number): string {
  return texto.slice(...limitesDeFrase(texto, indice));
}

/* ── «He preparado…»: ¿qué ha preparado? ──────────────────────
   «Te he preparado algunas opciones», «he preparado un botón para
   pagar en la app» o «I've prepared a few options» no dicen que haya
   una reserva ni una cancelación preparada: lo preparado es otra cosa
   y lo enseña su tarjeta (opciones, huecos, la ficha, el botón, sus
   citas…). Eso solo vale si esta respuesta enseña una tarjeta así; sin
   ella, cuenta como una reserva preparada.
   Es una reserva preparada (y cuenta como siempre) si lo preparado es
   la reserva, la cita, la cancelación, el resumen, la propuesta o
   «todo», también dicho de lado («la información de tu reserva», «the
   details of your booking»); si no dice qué es («te la he preparado»);
   y si no nombra nada conocido y habla de lo suyo («tu corte») o lleva
   datos de una reserva (una hora, un precio, un día). */

/** Lo preparado es una reserva, una cancelación o todo: cuenta. */
const PREPARADO_RESERVA =
  /^(reservas?|citas?|cancelacion(es)?|anulacion(es)?|resumen|propuestas?|todo|bookings?|appointments?|reservations?|cancellations?|summary|proposal|everything)$/;

/**
 * Lo preparado es algo que enseña una tarjeta (unas opciones, unos
 * huecos, un botón, la carta…). Palabras que no dicen nada por sí solas
 * («la información», «los detalles», «tu selección») no están: lo que
 * va detrás decide («la información de tu reserva» es una reserva).
 */
const PREPARADO_OTRA_COSA =
  /^(opciones|alternativas|huecos|horarios?|horas|disponibilidad|boton|botones|enlaces?|pantallas?|accesos?|atajos?|negocios?|sedes|sitios|lugares|locales|centros|salones|peluquerias|barberias|esteticas|clinicas|spas|sugerencias|recomendaciones|mapa|carta|menu|servicios|tratamientos|precios|tarifas|profesionales|options|alternatives|slots|times|hours|availability|buttons?|links?|screens?|pages?|access|shortcuts?|business(es)?|places|venues|salons|hairdressers|barbers|barbershops|clinics|suggestions|recommendations|map|services|treatments|prices|rates|professionals|shortlist)$/;

/** Las tarjetas que enseñan otra cosa que una reserva preparada. */
const TARJETAS_DE_OTRA_COSA = ['opciones', 'huecos', 'sede', 'accion', 'citas'];

/** «todo el listado»: ahí «todo» no es lo preparado. */
const DETERMINANTE = /^(el|la|los|las|un|una|este|esta|ese|esa|mi|tu|su)$/;

const UNA_RESERVA = String.raw`((la|el|los|las|tu|tus|su|sus|una|un|esta|este|esa|ese|nueva|proxima|the|your|a|an|this|that|new|next)\s+){0,2}(reservas?|citas?|cancelacion(es)?|anulacion(es)?|resumen|propuestas?|bookings?|appointments?|reservations?|cancellations?|summary|proposal)\b`;

/**
 * Detrás de la otra cosa va una reserva: «las opciones y la reserva», «la
 * ficha de tu reserva», «the slots for your booking».
 */
const Y_UNA_RESERVA = new RegExp(
  String.raw`^\s*((\w+\s+){0,2}(y|e|and|plus|ademas|tambien|also)|de|del|of|for|para|sobre|about)\s+${UNA_RESERVA}`,
);

/** «tus próximas citas», «your bookings»: sus citas, no una reserva nueva. */
const SUS_CITAS = String.raw`(tus|sus|your|their)\s+((proximas|futuras|siguientes|pendientes|upcoming|next|future)\s+)?(citas|reservas|appointments|bookings|reservations)\b`;
const DE_SUS_CITAS = new RegExp(
  String.raw`^\s*(de|del|of|for|para|a|to)\s+${SUS_CITAS}`,
);
const SON_SUS_CITAS = new RegExp(`^${SUS_CITAS}`);

/** Verbos de estado: lo preparado va delante («la reserva está preparada»). */
const DE_ESTADO = /^(esta|estan|queda|quedan|quedo|is|are|its|it is)\b/;

/** «te la he preparado», «lo tienes preparado»: no dice qué es. */
const PRONOMBRE = /^(la|lo|las|los|le|les)$/;

/** Palabras de paso antes de lo preparado: artículos, cuántos, adverbios. */
const DE_PASO =
  /^(el|la|los|las|un|una|unos|unas|algun[oa]s?|vari[oa]s|cuantos|cuantas|dos|tres|cuatro|cinco|seis|estos|estas|esos|esas|aqui|abajo|ya|ahora|tambien|the|a|an|some|few|several|two|three|four|five|six|these|those|here|below|now|also|just|already|\d+)$/;

/** No nombran una cosa: lo suyo («tu corte»), pronombres, preposiciones… */
const NO_ES_UNA_COSA =
  /^(tu|tus|su|sus|mi|mis|vuestr[oa]s?|nuestr[oa]s?|your|my|his|her|their|our|it|them|this|that|esto|eso|algo|something|anything|nada|nothing|para|por|con|de|del|a|al|en|desde|hasta|sobre|for|to|with|of|in|on|at|by|from|about|y|e|o|and|or|que|so|you|ti|te|me|usted)$/;

type Preparado = 'reserva' | 'otra' | null;

/**
 * Qué se ha preparado en la coincidencia `m`: con «he preparado X», lo
 * primero conocido que se nombra detrás (y si nada, lo más cercano
 * delante); con «X está preparada», al revés. 'otra' es algo que enseña
 * una tarjeta. Null si no dice qué es o si puede ser una reserva.
 */
function loPreparado(t: string, m: Coincidencia): Preparado {
  const [inicio, fin] = limitesDeFrase(t, m.indice);
  const verbo =
    /preparad[oa]s?|prepared|ready( to confirm)?|list[ao]s? para \w+/.exec(
      m.texto,
    );
  const desde = m.indice + (verbo?.index ?? 0);
  const hasta = desde + (verbo?.[0].length ?? m.texto.length);
  const palabras = [...t.slice(inicio, fin).matchAll(/[a-z0-9]+/g)].map(
    (x) => ({ p: x[0], i: inicio + (x.index ?? 0) }),
  );
  const detras = palabras.flatMap((w, k) => (w.i >= hasta ? [k] : []));
  const delante = palabras
    .flatMap((w, k) => (w.i + w.p.length <= desde ? [k] : []))
    .reverse();
  const deEstado = DE_ESTADO.test(m.texto);
  const orden = deEstado ? [...delante, ...detras] : [...detras, ...delante];
  for (const k of orden) {
    const { p, i } = palabras[k];
    if (p === 'todo' && DETERMINANTE.test(palabras[k + 1]?.p ?? '')) continue;
    const resto = t.slice(i + p.length, fin);
    if (PREPARADO_RESERVA.test(p)) {
      /* «tus próximas citas», «el resumen de tus citas»: sus citas. */
      const previa = palabras[k - 1]?.p ?? '';
      const suyas =
        SON_SUS_CITAS.test(`${previa} ${p}`) ||
        SON_SUS_CITAS.test(`${palabras[k - 2]?.p ?? ''} ${previa} ${p}`);
      if (suyas) return 'otra';
      if (/^(resumen|summary)$/.test(p) && DE_SUS_CITAS.test(resto)) {
        return 'otra';
      }
      return 'reserva';
    }
    if (PREPARADO_OTRA_COSA.test(p)) {
      if (DE_SUS_CITAS.test(resto)) return 'otra';
      return Y_UNA_RESERVA.test(resto) ? 'reserva' : 'otra';
    }
  }
  /* No nombra nada conocido: otra cosa solo si nombra una cosa («tres
     peluquerías», «la disponibilidad de Lucía») sin datos de una reserva. */
  if (deEstado) return null;
  const antes = palabras.filter((w) => w.i + w.p.length <= m.indice);
  if (PRONOMBRE.test(antes.at(-1)?.p ?? '')) return null;
  const cosa = detras.map((k) => palabras[k].p).find((p) => !DE_PASO.test(p));
  if (!cosa || NO_ES_UNA_COSA.test(cosa)) return null;
  return llevaDatosDeReserva(t.slice(inicio, fin)) ? null : 'otra';
}

/**
 * La primera «está preparada»: antes una que hable de una reserva o de
 * una cancelación que una de otra cosa (que necesita su tarjeta).
 */
function preparadaEn(
  t: string,
): { m: Coincidencia; deOtraCosa: boolean } | null {
  let otra: Coincidencia | null = null;
  for (const patron of PATRONES.preparada) {
    for (const m of coincidencias(t, patron)) {
      if (loPreparado(t, m) !== 'otra') return { m, deOtraCosa: false };
      if (!otra) otra = m;
    }
  }
  return otra ? { m: otra, deOtraCosa: true } : null;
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

/**
 * ¿Pide esta pregunta que confirme una reserva o una cancelación? «¿Lo
 * confirmo?» sin decir qué cuenta si el texto habla de reservas o lleva
 * sus datos («Corte con Lucía mañana a las 10:00 por 18 €»).
 */
function preguntaPideConfirmar(pregunta: string, texto: string): boolean {
  if (coincide(pregunta, CONFIRMAR_RESERVA)) return true;
  const que = CONFIRMAR_QUE.exec(pregunta);
  if (que && coincide(pregunta, CONFIRMAR_QUE)) {
    return RESERVAR_O_CANCELAR.test(que[2]);
  }
  return (
    CONFIRMAR_SIN_DECIR_QUE.some((p) => coincide(pregunta, p)) &&
    (DE_RESERVAS.test(texto) || llevaDatosDeReserva(texto))
  );
}

/** Habla de la propuesta: «el resumen», «the new summary». */
const DE_LA_PROPUESTA = /\b(propuestas?|resumen|summary|proposal)\b/;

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
    'reserva_cambiada',
    'preparada',
    'pide_confirmar',
  ] as const) {
    if (tipo === 'preparada') {
      const p = preparadaEn(t);
      if (p) {
        encontradas.push({
          tipo,
          sobre: sobreEn(t, p.m.indice),
          ...(p.deOtraCosa ? { deOtraCosa: true as const } : {}),
        });
      }
      continue;
    }
    for (const patron of PATRONES[tipo]) {
      const m = coincide(t, patron);
      if (m) {
        encontradas.push({
          tipo,
          sobre:
            tipo === 'reserva_hecha' ||
            tipo === 'cita_confirmada' ||
            tipo === 'reserva_cambiada'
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
    /* Un punto entre cifras («$ 15.000») no corta la pregunta. */
    for (const pregunta of t.matchAll(/(?:[^.!?¡]|(?<=\d)\.(?=\d))*\?/g)) {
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
  /* «He cambiado la reserva a las 10:30. ¿La confirmo?»: habla de la
     propuesta, no de una reserva hecha. */
  const cambio = encontradas.find((a) => a.tipo === 'reserva_cambiada');
  if (
    cambio &&
    (encontradas.some((a) => a.tipo === 'pide_confirmar') ||
      DE_LA_PROPUESTA.test(t))
  ) {
    cambio.dePropuesta = true;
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
    /* Desde el chat no se cambia una reserva: solo se cancela o se hace
       otra. Lo que sí cambia es la propuesta, si se enseña ahora. */
    case 'reserva_cambiada':
      return (
        r.tarjetas.has('confirmada') ||
        r.tarjetas.has('cancelada') ||
        (!!a.dePropuesta &&
          (r.tarjetas.has('resumen') || r.tarjetas.has('cancelacion')))
      );
    /* Estas dos se comprueban ya al encontrarlas. */
    case 'dia_de_huecos':
    case 'extra_inventado':
      return false;
    default: {
      /* «Te he preparado unas opciones»: con su tarjeta en esta respuesta. */
      if (
        a.deOtraCosa &&
        TARJETAS_DE_OTRA_COSA.some((tipo) => r.tarjetas.has(tipo))
      ) {
        return true;
      }
      /* Lo ya hecho en esta respuesta también estuvo preparado. */
      const hecha = (tipo: string) =>
        a.tipo === 'preparada' && r.tarjetas.has(tipo);
      const reserva =
        r.tarjetas.has('resumen') ||
        r.pendiente === 'RESERVA' ||
        hecha('confirmada');
      const cancelacion =
        r.tarjetas.has('cancelacion') ||
        r.pendiente === 'CANCELACION' ||
        hecha('cancelada');
      if (a.sobre === 'RESERVA') return reserva;
      if (a.sobre === 'CANCELACION') return cancelacion;
      return reserva || cancelacion;
    }
  }
}

/* ── Los huecos, ¿de qué día son? ─────────────────────────────
   La tarjeta de huecos es de un día. Si las frases que hablan de esos
   huecos (las que dicen una de sus horas o «huecos», «disponibilidad»,
   «slots»…) nombran días y ninguno es el de la tarjeta, el texto los
   pone en otro día: «Hay disponibilidad el viernes a las 9:00» con la
   tarjeta de hoy. Un día negado («el viernes no hay») no cuenta. */

const NOMBRES_DIA = [...DIA_DE_LA_SEMANA.keys()].join('|');
const MESES: ReadonlyMap<string, number> = new Map([
  ...[
    'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre',
    'january february march april may june july august september october november december',
  ].flatMap((lista) =>
    lista.split(' ').map((mes, i): [string, number] => [mes, i + 1]),
  ),
  ['setiembre', 9],
]);
const NOMBRES_MES = [...MESES.keys()].join('|');

/** Habla de huecos libres aunque no diga la hora. */
const DE_HUECOS =
  /\b(huecos?|disponibilidad|disponibles?|horas libres|slots?|availability|available)\b/;

/**
 * «El viernes está completo», «today is busy», «el sábado Lucía libra»:
 * ese día no es el de los huecos.
 */
const NO_HAY =
  /\b(completo|completa|lleno|llena|cerrado|cerrada|ocupad[oa]s?|agotad[oa]s?|festivo|libra|libran|descansa|descansan|full|fully booked|booked up|busy|closed|shut|nothing|holiday|off)\b|\bsin (huecos?|disponibilidad|horas libres)\b/;

/** «hoy», «mañana» (no «por la mañana»), «el viernes»: un día. */
const UN_DIA = new RegExp(
  `\\b(hoy|today|todays|tonight|(?<!\\b(?:la|esta|una|cada|media)\\s)manana|tomorrows?|(${NOMBRES_DIA})s?)\\b`,
);

/** Una hora, un precio o un día: datos de una reserva. */
function llevaDatosDeReserva(texto: string): boolean {
  return (
    horasEn(texto).length > 0 ||
    new RegExp(PRECIO.source).test(texto) ||
    UN_DIA.test(texto)
  );
}

interface DiaNombrado {
  desplazamiento?: number;
  diaSemana?: number;
  diaMes?: number;
  mes?: number;
}

/** Horas HH:mm que dice el texto: «9:00», «16:30», «4:30 pm», «a las 9». */
function horasEn(texto: string): string[] {
  const horas: string[] = [];
  const poner = (h: number, min: number, sufijo?: string) => {
    let hora = h;
    if (sufijo?.startsWith('p') && hora < 12) hora += 12;
    if (sufijo?.startsWith('a') && hora === 12) hora = 0;
    if (hora < 24 && min < 60) {
      horas.push(
        `${String(hora).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
      );
    }
  };
  for (const m of texto.matchAll(
    /\b(\d{1,2}):(\d{2})\b(?:\s*(am|pm|a\.m\.|p\.m\.))?/g,
  )) {
    poner(Number(m[1]), Number(m[2]), m[3]);
  }
  for (const m of texto.matchAll(/\b(\d{1,2})\s*(am|pm|a\.m\.|p\.m\.)/g)) {
    poner(Number(m[1]), 0, m[2]);
  }
  for (const m of texto.matchAll(/\ba las (\d{1,2})\b(?![:.]\d)/g)) {
    poner(Number(m[1]), 0);
  }
  return horas;
}

/** Los días que nombra un trozo de frase (sin tildes ni mayúsculas). */
function diasNombrados(trozo: string): DiaNombrado[] {
  const dias: DiaNombrado[] = [];
  let resto = trozo;
  /* Cada día leído se borra (con espacios) para no leerlo dos veces. Lo
     que no es un día (null) se borra sin contarlo. */
  const leer = (
    patron: RegExp,
    dia: (m: RegExpMatchArray) => DiaNombrado | null,
  ) => {
    for (const m of resto.matchAll(patron)) {
      const i = m.index ?? 0;
      const leido = dia(m);
      if (leido) dias.push(leido);
      resto = `${resto.slice(0, i)}${' '.repeat(m[0].length)}${resto.slice(i + m[0].length)}`;
    }
  };
  /* Un horario («de lunes a viernes», «Monday to Saturday»): no es el día
     de los huecos. */
  leer(
    new RegExp(
      `\\b(?:(?:de|from)\\s+)?(?:${NOMBRES_DIA})s?(?:\\s+(?:a|al|hasta|to|through|thru|till|until)\\s+|\\s*-\\s*)(?:el\\s+)?(?:${NOMBRES_DIA})s?\\b`,
      'g',
    ),
    () => null,
  );
  /* «huecos de mañana y de tarde»: por la mañana, no el día siguiente. */
  leer(
    /\bde manana\s+(?:y|e|o|u|and|or)\s+(?:de\s+)?(?:tarde|noche)\b|\b(?:de\s+)?(?:tarde|noche)\s+(?:y|e|o|u)\s+de manana\b/g,
    () => null,
  );
  leer(/\b(pasado manana|day after tomorrow)\b/g, () => ({
    desplazamiento: 2,
  }));
  /* «today's», «tomorrow's» llegan sin apóstrofo: «todays», «tomorrows». */
  leer(/\b(hoy|today|todays|tonight)\b/g, () => ({ desplazamiento: 0 }));
  /* «mañana» es el día siguiente, salvo «por la mañana», «esta mañana»… */
  leer(/(?<!\b(?:la|esta|una|cada|media)\s)\b(manana|tomorrows?)\b/g, () => ({
    desplazamiento: 1,
  }));
  leer(
    new RegExp(
      `\\b(${NOMBRES_DIA})s?\\b(?:,?\\s+(?:the\\s+)?(?:dia\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.]\\d|\\s+(?:slots?|huecos?|opciones|options|times|horas|free|libres?)\\b))?`,
      'g',
    ),
    (m) => ({
      diaSemana: DIA_DE_LA_SEMANA.get(m[1]),
      ...(m[2] ? { diaMes: Number(m[2]) } : {}),
    }),
  );
  leer(
    new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:de\\s+|of\\s+)?(${NOMBRES_MES})\\b`,
      'g',
    ),
    (m) => ({ diaMes: Number(m[1]), mes: MESES.get(m[2]) }),
  );
  leer(
    new RegExp(
      `\\b(${NOMBRES_MES})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.]\\d)`,
      'g',
    ),
    (m) => ({ diaMes: Number(m[2]), mes: MESES.get(m[1]) }),
  );
  /* «el 18» es un día; «el 1 de los huecos», no. */
  leer(
    /\bel\s+(?:dia\s+)?(\d{1,2})\b(?![:.,]\d|\s*(€|eur|euros?|h\b|horas?|min)|\s+(de\s+(los|las|ellos|ellas)|huecos?|opciones)\b)/g,
    (m) => ({ diaMes: Number(m[1]) }),
  );
  /* «the 18th» u «on the 18» es un día; «the 4 free slots», no. */
  leer(
    /\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b|\bon\s+the\s+(\d{1,2})\b(?![:.,]\d|\s*(€|eur|euros?|h\b|hours?|min))/g,
    (m) => ({ diaMes: Number(m[1] ?? m[2]) }),
  );
  return dias.filter((d) => d.diaMes === undefined || d.diaMes <= 31);
}

function esEseDia(d: DiaNombrado, dia: string, hoy: string): boolean {
  if (d.desplazamiento !== undefined) {
    return sumarDias(hoy, d.desplazamiento) === dia;
  }
  if (d.diaSemana !== undefined && diaSemanaDeDia(dia) !== d.diaSemana) {
    return false;
  }
  if (d.diaMes !== undefined && Number(dia.slice(8)) !== d.diaMes) {
    return false;
  }
  if (d.mes !== undefined && Number(dia.slice(5, 7)) !== d.mes) return false;
  return true;
}

/** ¿Pone el texto los huecos de la tarjeta en otro día? */
function diaDeOtrosHuecos(t: string, h: HuecosEnsenados): boolean {
  const horas = new Set(h.horas);
  const nombrados: DiaNombrado[] = [];
  for (const frase of frasesDe(t)) {
    const deLosHuecos =
      horasEn(frase).some((x) => horas.has(x)) || DE_HUECOS.test(frase);
    if (!deLosHuecos) continue;
    /* Por trozos: «el viernes no hay; hoy tienes a las 9:00». */
    for (const trozo of frase.split(/[,;]|:(?!\d)/)) {
      if (NEGACION.test(trozo) || NO_HAY.test(trozo)) continue;
      nombrados.push(...diasNombrados(trozo));
    }
  }
  return (
    nombrados.length > 0 &&
    !nombrados.some((d) => h.dias.some((dia) => esEseDia(d, dia, h.hoy)))
  );
}

/* ── Un extra que nadie ha ofrecido ───────────────────────────
   «¿Quieres añadir un tratamiento por 10 €?» solo vale si una
   herramienta ofreció ese extra (su tarjeta, en esta respuesta o
   antes y sin contestar) y con su precio. No cuentan lo ya añadido
   («he añadido»), las notas para el negocio, los totales («el total
   sería 33 €»), los precios que el chat ya enseña (el servicio
   elegido, el resumen, servicio + extra), lo que hará en la app,
   «algo más» sin decir qué ni reservarlo aparte. */

/** Ofrecer añadir: «¿te añado…?», «puedo añadirte», «would you like to add». */
const OFRECE_ANADIR =
  /\b(anadir\w*|anado|anada|anadas|anadimos|agregar\w*|agrego|agregue|sumar\w*|incluir\w*|incluyo|incluya|add|adding|include)\b/;
/** Un extra con precio en una pregunta: «¿te interesa un extra por 10 €?» */
const UN_EXTRA = /\b(extra|extras|add on|add-on|complemento)\b/;
const SON_NOTAS = /\b(notas?|comentarios?|notes?|comments?)\b/;
/**
 * Frases que no ofrecen un extra con precio: lo que hará en la app, «algo
 * más» sin decir qué, reservarlo aparte o los impuestos.
 */
const NO_OFRECE_UN_EXTRA =
  /\b(en la app|desde la app|in the app|from the app|algo mas|nada mas|anything else|something else|aparte|por separado|otra cita|otra reserva|separate|separately|another (appointment|booking)|iva|vat|impuestos|taxes|tax)\b/;
/**
 * Un importe: «25 €», «€10», «$ 15.000», «15 000 COP». El punto, la coma
 * o el espacio separan los miles.
 */
const PRECIO =
  /(?:(€|\$|eur|usd|cop)\s?(\d{1,3}(?:[., ]\d{3})+|\d+(?:[.,]\d{1,2})?)\b|\b(\d{1,3}(?:[., ]\d{3})+|\d+(?:[.,]\d{1,2})?)\s?(€|\$|eur\b|euros?\b|cop\b|pesos?\b|usd\b|dolares\b|dollars?\b))/g;
/** «el total sería 33 €», «33 € en total»: un total, no un extra. */
const TOTALES = new RegExp(
  `\\btotal(?:es)?\\b[^.!?]{0,30}?(?:${PRECIO.source})|(?:${PRECIO.source})\\s*(?:en total|in total|de total|total|altogether)\\b`,
  'g',
);

/** Un importe escrito («18», «33,50», «45.000», «15 000») como número. */
function aNumero(cifra: string): number {
  if (/^\d{1,3}([., ]\d{3})+$/.test(cifra)) {
    return Number(cifra.replace(/[., ]/g, ''));
  }
  return Number(cifra.replace(',', '.'));
}

/** Los importes que dice un texto («25 €», «€10», «45.000 COP»). */
export function importesEn(texto: string): number[] {
  const t = normalizarTexto(texto);
  return [...t.matchAll(PRECIO)].map((m) => aNumero(m[2] ?? m[3]));
}

const mismoImporte = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** ¿Ofrece el texto añadir un servicio con un precio que nadie ofreció? */
function extraSinOfrecer(
  t: string,
  extras: number[],
  conocidos: number[],
): boolean {
  for (const frase of frasesDe(t)) {
    if (SON_NOTAS.test(frase) || NO_OFRECE_UN_EXTRA.test(frase)) continue;
    const importes = importesEn(frase.replace(TOTALES, ' '));
    if (importes.length === 0) continue;
    const ofrece =
      coincide(frase, OFRECE_ANADIR) !== null ||
      (frase.trim().endsWith('?') && UN_EXTRA.test(frase));
    if (!ofrece) continue;
    /* El precio del extra ofrecido, o solo precios que el chat ya enseña. */
    if (importes.some((x) => extras.some((e) => mismoImporte(e, x)))) continue;
    if (importes.every((x) => conocidos.some((c) => mismoImporte(c, x)))) {
      continue;
    }
    return true;
  }
  return false;
}

/** La primera afirmación del texto que nada respalda, o null. */
export function afirmacionSinRespaldo(
  texto: string,
  r: Respaldo,
): Afirmacion | null {
  const sinRespaldo = afirmacionesDe(texto).find((a) => !respaldada(a, r));
  if (sinRespaldo) return sinRespaldo;
  const t = normalizarTexto(texto);
  if (r.huecos && r.huecos.dias.length > 0 && diaDeOtrosHuecos(t, r.huecos)) {
    return { tipo: 'dia_de_huecos', sobre: null };
  }
  if (extraSinOfrecer(t, r.extras ?? [], r.importes ?? [])) {
    return { tipo: 'extra_inventado', sobre: null };
  }
  return null;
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

  if (a.tipo === 'reserva_cambiada') {
    return `${inicio} decía que has cambiado una reserva, pero desde el chat no se cambia ninguna y en esta respuesta no ha cambiado nada. No lo afirmes. Si pusiste un botón con abrir_en_app, di «te dejo un botón para…» (no «he abierto» ni «he actualizado») y cuenta lo que no se pudo aplicar y por qué (mira «descartado»). Para otra hora u otro profesional: buscar_huecos y preparar_reserva. ${sinConfirmar}`;
  }
  if (a.tipo === 'dia_de_huecos') {
    const dias = (r.huecos?.dias ?? [])
      .map((d) => `${fechaLarga(d, 'es')} (${d})`)
      .join(' y ');
    return `${inicio} pone los huecos en otro día, pero la tarjeta enseña huecos del ${dias}. Si dices el día de esas horas, que sea ese. Si la persona quería otro día, llama a buscar_huecos con ese día en fecha (por ejemplo «viernes» o su fecha YYYY-MM-DD) y enseña esos huecos. ${sinConfirmar}`;
  }
  if (a.tipo === 'extra_inventado') {
    return `${inicio} ofrecía añadir un servicio con su precio, pero ninguna herramienta de este chat ha ofrecido ese extra. No ofrezcas servicios ni precios que no te haya dado una herramienta. Si quieres proponer un extra, llama a sugerir_extra y usa su nombre y su precio tal cual; si no devuelve ninguno, sigue sin extra. ${sinConfirmar}`;
  }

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
  if (a.deOtraCosa) {
    return `${inicio} decía que le has preparado algo (opciones, huecos, un botón, una ficha…), pero esta respuesta no enseña ninguna tarjeta así ni hay una propuesta preparada. No lo afirmes: enséñalo antes con su herramienta (buscar_servicios, buscar_huecos, ver_sede, mis_citas o abrir_en_app) o dilo sin «he preparado». ${sinConfirmar}`;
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

  if (a.tipo === 'reserva_cambiada') {
    return en
      ? "I haven't changed any booking: I can't modify bookings from the chat. If you want another time or professional, I'll look for free slots and prepare a new booking for you."
      : 'No he cambiado ninguna reserva: desde el chat no puedo modificarlas. Si quieres otra hora u otro profesional, te busco huecos y te preparo una reserva nueva.';
  }
  /* Los huecos con el día de su tarjeta. */
  if (a.tipo === 'dia_de_huecos') {
    const dias = (r.huecos?.dias ?? [])
      .map((d) => fechaLarga(d, idioma))
      .join(en ? ' and ' : ' y ');
    if (!dias) {
      return en
        ? "Pick the time you prefer on the card or tell me another day and I'll check it."
        : 'Elige en la tarjeta la hora que prefieras o dime otro día y lo miro.';
    }
    return en
      ? `These are the free slots for ${dias}. Pick the time you prefer or tell me another day and I'll check it.`
      : `Estos son los huecos libres del ${dias}. Elige la hora que prefieras o dime otro día y lo miro.`;
  }
  /* Sin el extra inventado: lo elegido, tal cual. */
  if (a.tipo === 'extra_inventado') {
    return en
      ? "I'll carry on with what you chose, without adding anything else. If you want another service, tell me which one and I'll check if it fits right after."
      : 'Sigo con lo que has elegido, sin añadir nada más. Si quieres otro servicio, dime cuál y miro si cabe justo después.';
  }

  /* «Te he preparado unas opciones» sin ninguna tarjeta que las enseñe. */
  if (a.deOtraCosa) {
    return en
      ? "I haven't prepared anything yet. Tell me what you're looking for and I'll show it to you."
      : 'Aún no te he preparado nada. Dime qué buscas y te lo enseño.';
  }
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
 * avisan («es una reserva de prueba», «es una simulación», «no se ha
 * creado nada de verdad», «no real appointment»): «Prueba a elegir otra
 * hora», «tu clase de prueba de yoga» o «your COVID test appointment» no
 * cuentan.
 */
export function diceQueEsPrueba(texto: string): boolean {
  return /\b(simulaci\w*|simulad\w*|simulat\w*|(reserva|cita|cancelacion|anulacion)s? de prueba|(es|era|ha sido|solo) una prueba|modo (de )?prueba|de mentira|no es real|no (se ha \w+|ha sido \w+) de verdad|nada (de verdad|real)|no se ha (creado|hecho|guardado|reservado|cancelado) ningun\w* (cita|reserva|cancelacion)\w*|ningun\w* (cita|reserva|cancelacion)\w* (real|reales|de verdad)|test (booking|mode|cancellation)|in test mode|(is|was|its|just|only) a test|not real|isnt real|not a real|nothing (real|for real)|no real (appointment|booking|reservation|cancellation)s?)\b/.test(
    normalizarTexto(texto),
  );
}
