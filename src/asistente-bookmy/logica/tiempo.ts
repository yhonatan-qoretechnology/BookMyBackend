/* ============================================================
   Horas de pared ⇄ instantes, por zona horaria y sin librerías.
   ------------------------------------------------------------
   Una sede de Madrid y una de Bogotá abren "a las 9:00", pero
   son instantes distintos. El asistente piensa en horas de pared
   de la sede (lo que ve el cliente) y manda a AppointmentService
   instantes reales en UTC, que es lo que este valida.
============================================================ */

const DIAS_SEMANA_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const formateadores = new Map<string, Intl.DateTimeFormat>();

function formateador(tz: string): Intl.DateTimeFormat {
  let f = formateadores.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    formateadores.set(tz, f);
  }
  return f;
}

export interface PartesLocales {
  anio: number;
  /** 1–12 */
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  segundo: number;
  /** 0 = domingo … 6 = sábado */
  diaSemana: number;
}

/** ¿Es una zona IANA que entiende este Node? */
export function zonaValida(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    formateador(tz);
    return true;
  } catch {
    return false;
  }
}

export function partesEnZona(instante: Date, tz: string): PartesLocales {
  const partes = formateador(tz).formatToParts(instante);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? '0';
  return {
    anio: Number(valor('year')),
    mes: Number(valor('month')),
    dia: Number(valor('day')),
    hora: Number(valor('hour')) % 24,
    minuto: Number(valor('minute')),
    segundo: Number(valor('second')),
    diaSemana: DIAS_SEMANA_EN.indexOf(valor('weekday')),
  };
}

const dos = (n: number) => String(n).padStart(2, '0');

/** "YYYY-MM-DD" del instante en la zona. */
export function diaEnZona(instante: Date, tz: string): string {
  const p = partesEnZona(instante, tz);
  return `${p.anio}-${dos(p.mes)}-${dos(p.dia)}`;
}

/** Minutos desde la medianoche de la zona. */
export function minutosEnZona(instante: Date, tz: string): number {
  const p = partesEnZona(instante, tz);
  return p.hora * 60 + p.minuto;
}

/**
 * Cuánto va la zona por delante de UTC en ese instante, en ms
 * (Madrid en invierno: +3.600.000; Bogotá: −18.000.000).
 */
export function desfaseZona(instante: Date, tz: string): number {
  const ms = Math.floor(instante.getTime() / 1000) * 1000;
  const p = partesEnZona(new Date(ms), tz);
  const comoUtc = Date.UTC(p.anio, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
  return comoUtc - ms;
}

/**
 * El instante real de una hora de pared de la zona.
 * Dos pasadas para acertar también los días de cambio de hora.
 */
export function horaLocalAInstante(dia: string, minutos: number, tz: string): Date {
  const [anio, mes, d] = dia.split('-').map(Number);
  const supuesto = Date.UTC(anio, mes - 1, d, Math.floor(minutos / 60), minutos % 60);
  const desfase1 = desfaseZona(new Date(supuesto), tz);
  let instante = supuesto - desfase1;
  const desfase2 = desfaseZona(new Date(instante), tz);
  if (desfase2 !== desfase1) instante = supuesto - desfase2;
  return new Date(instante);
}

/** "YYYY-MM-DD" + n días (n puede ser negativo). */
export function sumarDias(dia: string, n: number): string {
  const [anio, mes, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, d + n)).toISOString().slice(0, 10);
}

/** Día de la semana de una fecha de calendario (0 = domingo). */
export function diaSemanaDeDia(dia: string): number {
  const [anio, mes, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, d)).getUTCDay();
}

/** "YYYY-MM-DD" válido (y que existe en el calendario). */
export function esDiaValido(dia: unknown): dia is string {
  if (typeof dia !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return false;
  const [anio, mes, d] = dia.split('-').map(Number);
  const fecha = new Date(Date.UTC(anio, mes - 1, d));
  return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === d;
}

/** "HH:mm" → minutos. NaN si no se entiende. */
export function minutosDeHHmm(hhmm: string | null | undefined): number {
  if (!hhmm) return NaN;
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!m) return NaN;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59) return NaN;
  return h * 60 + min;
}

/** minutos → "HH:mm" */
export function hhmm(minutos: number): string {
  return `${dos(Math.floor(minutos / 60))}:${dos(minutos % 60)}`;
}

/** Días naturales entre dos fechas "YYYY-MM-DD" (b − a). */
export function diasEntre(a: string, b: string): number {
  const [a1, a2, a3] = a.split('-').map(Number);
  const [b1, b2, b3] = b.split('-').map(Number);
  return Math.round((Date.UTC(b1, b2 - 1, b3) - Date.UTC(a1, a2 - 1, a3)) / 86_400_000);
}

/** Días de la semana, sin tildes y en minúsculas (0 = domingo). */
export const DIA_DE_LA_SEMANA: ReadonlyMap<string, number> = new Map([
  ['domingo', 0],
  ['lunes', 1],
  ['martes', 2],
  ['miercoles', 3],
  ['jueves', 4],
  ['viernes', 5],
  ['sabado', 6],
  ['sunday', 0],
  ['monday', 1],
  ['tuesday', 2],
  ['wednesday', 3],
  ['thursday', 4],
  ['friday', 5],
  ['saturday', 6],
]);

/** Palabras que acompañan al día y no cambian cuál es. */
const RELLENO_FECHA = new Set([
  'el',
  'la',
  'este',
  'esta',
  'dia',
  'que',
  'viene',
  'this',
  'on',
  'the',
  'day',
  'coming',
]);

/**
 * Lo que va detrás del día y solo dice la franja o la hora: «el lunes por
 * la mañana», «monday morning», «mañana tarde», «el viernes a las 10». No
 * cambia el día. Solo detrás de algo: «por la mañana» sola no es mañana.
 * Sobre la frase ya sin signos («10:30» es «10 30»).
 */
const FRANJA_DETRAS = new RegExp(
  String.raw`\s+(?:` +
    [
      String.raw`(?:por|de|en|a|durante|toda) la (?:manana|tarde|noche)`,
      String.raw`(?:a )?(?:primera|ultima) hora(?: de la (?:manana|tarde))?`,
      String.raw`a mediodia`,
      String.raw`(?:tarde|noche|mediodia|temprano|pronto)`,
      String.raw`(?:a las?|sobre las?|hacia las?|at|around|by) \d{1,2}(?: \d{2})? ?(?:h|am|pm)?`,
      String.raw`(?:in the )?(?:morning|afternoon|evening|night)`,
      String.raw`(?:at )?(?:noon|midday)`,
      String.raw`(?:early|late)(?: (?:morning|afternoon|evening))?`,
    ].join('|') +
    String.raw`)$`,
);

/**
 * El día (YYYY-MM-DD) que nombra `texto`, contando desde `hoy` (el día de
 * hoy en la zona del negocio): una fecha YYYY-MM-DD, «hoy», «mañana»,
 * «pasado mañana», «today», «tomorrow», «day after tomorrow» o un día de
 * la semana («viernes», «el próximo lunes», «next Friday»), que es el
 * siguiente con ese nombre (hoy incluido; con «próximo», «que viene» o
 * «next», desde mañana). Con un número («viernes 18», «el 18»), el
 * siguiente día 18; con dos («18/12») no se adivina: null. La franja o la
 * hora de detrás no lo cambian («monday morning» es el lunes).
 * Null si no se entiende. Una fecha pasada se devuelve tal cual.
 */
export function resolverFecha(
  texto: string | null | undefined,
  hoy: string,
): string | null {
  const t = (texto ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
  if (!t) return null;
  const iso = /^(\d{4}-\d{2}-\d{2})(?:[t ][\d:.]+z?)?$/.exec(t);
  if (iso) return esDiaValido(iso[1]) ? iso[1] : null;

  let frase = t.replace(/[^a-z0-9]+/g, ' ').trim();
  /* «el lunes por la mañana a las 10»: primero la hora, luego la franja. */
  for (let i = 0; i < 3 && FRANJA_DETRAS.test(frase); i++) {
    frase = frase.replace(FRANJA_DETRAS, '');
  }
  if (/^(pasado manana|(the )?day after tomorrow)$/.test(frase)) {
    return sumarDias(hoy, 2);
  }
  /* «el viernes que viene» es el próximo viernes, no el de hoy. */
  let proximo = /\bque viene\b/.test(frase);
  let desplazamiento: number | null = null;
  let diaSemana: number | null = null;
  let numero: number | null = null;
  for (const palabra of frase.split(' ')) {
    if (RELLENO_FECHA.has(palabra)) continue;
    if (/^(proximo|proxima|next)$/.test(palabra)) proximo = true;
    else if (palabra === 'hoy' || palabra === 'today') desplazamiento = 0;
    else if (palabra === 'manana' || palabra === 'tomorrow') desplazamiento = 1;
    else if (DIA_DE_LA_SEMANA.has(palabra)) {
      diaSemana = DIA_DE_LA_SEMANA.get(palabra)!;
    } else if (/^\d{1,2}(st|nd|rd|th)?$/.test(palabra)) {
      /* Dos números («18/12», «18 12»): no se adivina cuál es el día. */
      if (numero !== null) return null;
      numero = parseInt(palabra, 10);
    } else return null;
  }
  if (desplazamiento !== null) {
    return diaSemana === null && numero === null
      ? sumarDias(hoy, desplazamiento)
      : null;
  }
  if (diaSemana === null && numero === null) return null;
  for (let n = proximo ? 1 : 0; n <= 62; n++) {
    const dia = sumarDias(hoy, n);
    if (diaSemana !== null && diaSemanaDeDia(dia) !== diaSemana) continue;
    if (numero !== null && Number(dia.slice(8)) !== numero) continue;
    return dia;
  }
  return null;
}

/* ── El día que nombra un mensaje ──────────────────────────── */

/** Con esto el día no está claro y no se nombra ninguno. */
const DIA_DUDOSO = new RegExp(
  [
    /* un mes («el 5 de marzo»): el número solo no basta */
    String.raw`\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|january|february|march|april|june|july|august|september|october|november|december)\b`,
    /* «May 22» sí; «May I book…?» no */
    String.raw`\bmay \d`,
    /* una semana entera, un fin de semana o una costumbre */
    String.raw`\b(semana|semanas|finde|week|weeks|weekend|cada|every)\b`,
    /* «18/12», «18-12» */
    String.raw`\d{1,2}\s*[/-]\s*\d{1,2}`,
    /* en plural: los sábados, los domingos, on mondays */
    String.raw`\b(sabados|domingos|mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays)\b`,
  ].join('|'),
);

/** «mañana» detrás de esto es la franja («por la mañana»), no el día. */
const ANTES_DE_LA_FRANJA = new Set([
  'la',
  'las',
  'esta',
  'una',
  'cada',
  'toda',
  'media',
]);

/** Una de estas en la misma frase niega el día («el lunes no puedo»). */
const NIEGA = new Set([
  'no',
  'ni',
  'nunca',
  'jamas',
  'tampoco',
  'menos',
  'salvo',
  'excepto',
  'imposible',
  'not',
  'never',
  'cant',
  'cannot',
  'dont',
  'doesnt',
  'wont',
  'isnt',
  'arent',
  'except',
  'unless',
  'impossible',
]);

/** Los días que nombra una frase (sin signos), o null si alguno no está claro. */
function diasDeLaFrase(palabras: string[], hoy: string): string[] | null {
  const dias: string[] = [];
  for (let i = 0; i < palabras.length; i++) {
    const p = palabras[i];
    const antes = palabras[i - 1] ?? '';
    const despues = palabras[i + 1] ?? '';
    if (p === 'pasado' && despues === 'manana') {
      dias.push(sumarDias(hoy, 2));
      i += 1;
    } else if (
      p === 'day' &&
      despues === 'after' &&
      palabras[i + 2] === 'tomorrow'
    ) {
      dias.push(sumarDias(hoy, 2));
      i += 2;
    } else if (p === 'hoy' || p === 'today') {
      dias.push(hoy);
    } else if (p === 'tomorrow') {
      dias.push(sumarDias(hoy, 1));
    } else if (p === 'manana') {
      if (!ANTES_DE_LA_FRANJA.has(antes)) dias.push(sumarDias(hoy, 1));
    } else if (DIA_DE_LA_SEMANA.has(p)) {
      /* «los lunes» (todos), «el lunes pasado» o «last Monday»: no es un día por venir. */
      if (antes === 'los' || antes === 'last' || despues === 'pasado') {
        return null;
      }
      const proximo =
        /^(proximo|proxima|next)$/.test(antes) ||
        (despues === 'que' && palabras[i + 2] === 'viene');
      const numero = /^\d{1,2}(st|nd|rd|th)?$/.test(despues) ? despues : '';
      const dia = resolverFecha(
        [proximo ? 'proximo' : '', p, numero].filter(Boolean).join(' '),
        hoy,
      );
      if (!dia) return null;
      dias.push(dia);
      if (numero) i += 1;
    } else if (p === 'dia' && /^\d{1,2}$/.test(despues)) {
      /* «el día 18» (un número solo, «el 2», puede ser la opción 2) */
      const dia = resolverFecha(despues, hoy);
      if (!dia) return null;
      dias.push(dia);
      i += 1;
    }
  }
  return dias;
}

/**
 * El único día que la persona nombra en su mensaje, contando desde `hoy`:
 * «el miércoles por la tarde», «mañana por la mañana», «Monday morning»,
 * «el día 18». «Por la mañana», «de la tarde» o «this morning» son la
 * franja, no un día. Un día negado («el lunes no puedo», «no el lunes»)
 * no cuenta. Si nombra dos días distintos, ninguno, o algo que no está
 * claro (un mes, «la semana que viene», «los lunes»), null: entonces
 * no se corrige nada.
 */
export function diaNombrado(
  texto: string | null | undefined,
  hoy: string,
): string | null {
  const t = (texto ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    /* Las horas fuera: «el viernes 10:30» no es el viernes 10. */
    .replace(/\b\d{1,2}[:.h]\d{2}\b/g, ' ')
    .replace(
      /\b(?:a las?|sobre las?|hacia las?|at|around|by)\s+\d{1,2}\b/g,
      ' ',
    )
    .replace(/\b\d{1,2}\s*(?:am|pm|h)\b/g, ' ');
  if (!t.trim() || DIA_DUDOSO.test(t)) return null;
  const nombrados = new Set<string>();
  /* Cada frase por su lado: «no» niega el día de su frase, no el de la otra. */
  for (const frase of t.split(
    /[.,;:!?¿¡()\n]+|\s(?:pero|but|aunque|although|sino)\s/,
  )) {
    const palabras = frase.split(/[^a-z0-9]+/).filter(Boolean);
    const dias = diasDeLaFrase(palabras, hoy);
    if (dias === null) return null;
    if (dias.length === 0 || palabras.some((p) => NIEGA.has(p))) continue;
    for (const dia of dias) nombrados.add(dia);
  }
  return nombrados.size === 1 ? [...nombrados][0] : null;
}
