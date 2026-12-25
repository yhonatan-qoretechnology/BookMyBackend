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

/**
 * Una de estas en la misma frase niega el día o dice que no le va («el
 * lunes no puedo», «el lunes me viene fatal»).
 */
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
  'mal',
  'fatal',
  'peor',
  'complicado',
  'complicada',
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
  'bad',
  'worse',
  'terrible',
  'horrible',
]);

/**
 * Trabajar o estar ocupado quita el día del que habla: el más cercano
 * («Busca el lunes, que el martes trabajo»). Si lo más cercano es una
 * franja suelta («porque trabajo por la tarde», «as I work in the
 * afternoon»), habla de esa franja y no quita ningún día.
 */
const OCUPADO = new Set([
  'trabajo',
  'trabajando',
  'curro',
  'currando',
  'ocupado',
  'ocupada',
  'ocupados',
  'ocupadas',
  'liado',
  'liada',
  'busy',
]);
/**
 * «Work» solo cuenta con quien trabaja delante («I work», «I'm working»,
 * «at work»): en «Would Monday morning work?» quiere decir que le va.
 */
const TRABAJA = new Set(['work', 'working']);
const QUIEN_TRABAJA = new Set([
  'i',
  'we',
  'im',
  'were',
  'am',
  'are',
  'be',
  'have',
  'has',
  'got',
  'at',
  'from',
]);
/** Las franjas: van con un día («el lunes por la mañana») o sueltas. */
const FRANJA = new Set([
  'manana',
  'mananas',
  'tarde',
  'tardes',
  'noche',
  'noches',
  'mediodia',
  'morning',
  'mornings',
  'afternoon',
  'afternoons',
  'evening',
  'evenings',
  'night',
  'nights',
]);
/** «Esta mañana», «this afternoon»: hoy, dicho con su franja. */
const FRANJA_DE_HOY = new Set([
  'manana',
  'tarde',
  'noche',
  'morning',
  'afternoon',
  'evening',
  'night',
]);

/**
 * Un límite. Con un día detrás («antes del viernes», «hasta el lunes», «a
 * partir del lunes», «by Friday», «from Monday») ese día no es el que
 * busca. Sin día detrás, «hasta», «desde», «by» o «from» no son un límite
 * del día: «by Lucía», «from Lucía», «desde casa».
 */
const LIMITE = new Set([
  'antes',
  'despues',
  'hasta',
  'desde',
  'partir',
  'before',
  'after',
  'until',
  'till',
  'by',
  'from',
  'earlier',
  'later',
  'sooner',
]);
/**
 * …pero estas, sin un día detrás, piden otro día que no nombra («¿tienes
 * algo antes?», «something earlier», «el día antes»): entonces no se
 * corrige nada en todo el mensaje.
 */
const LIMITE_SIN_DIA = new Set([
  'antes',
  'despues',
  'before',
  'after',
  'earlier',
  'later',
  'sooner',
]);
/** Adelantar o retrasar sin decir a qué día («¿me la puedes adelantar?»): igual. */
const MUEVE = /^(?:adelant|retras|atras)/;
/** Lo que puede ir entre el límite y su día («antes del próximo lunes»). */
const ANTES_DEL_DIA = new Set([
  'de',
  'del',
  'el',
  'la',
  'al',
  'a',
  'que',
  'este',
  'esta',
  'proximo',
  'proxima',
  'the',
  'this',
  'next',
  'coming',
  'on',
  'of',
  'than',
]);
/**
 * «Antes» o «después» que solo ordenan lo que pide («y después una
 * manicura», «justo antes un lavado») o comparan («como antes»): no son un
 * límite.
 */
const ORDENA_DELANTE = new Set([
  'y',
  'e',
  'justo',
  'luego',
  'inmediatamente',
  'como',
  'que',
  'and',
  'right',
  'just',
  'straight',
  'immediately',
  'then',
  'than',
  'as',
]);
const ORDENA_DETRAS = new Set([
  'un',
  'una',
  'unos',
  'unas',
  'otro',
  'otra',
  'a',
  'an',
]);
/** «Earlier», «later», «sooner»: siempre piden otro momento. */
const COMPARA = new Set(['earlier', 'later', 'sooner']);
/**
 * Lo que sigue a «antes» o «después» cuando piden otro hueco («¿antes o
 * después?», «antes, si puede ser», «después en el día»).
 */
const SIGUE_PIDIENDO = new Set([
  'o',
  'u',
  'y',
  'or',
  'and',
  'no',
  'not',
  'si',
  'if',
  'mejor',
  'better',
  'please',
  'porfa',
  'por',
  'posible',
  'possible',
  'tambien',
  'also',
  'too',
  'que',
  'en',
  'in',
  'on',
]);
/** «antes de eso», «after that»: otro hueco respecto a lo que ya se dijo. */
const ESO = new Set([
  'eso',
  'esa',
  'ese',
  'esto',
  'esta',
  'este',
  'that',
  'this',
  'then',
  'it',
]);
/**
 * Lo que va delante de «antes» o «después» cuando piden otro hueco
 * («¿tienes algo antes?», «un poco después», «¿puede ser antes?»,
 * «anything before?»).
 */
const PIDE_DELANTE = new Set([
  'algo',
  'nada',
  'hueco',
  'huecos',
  'hora',
  'horas',
  'rato',
  'poco',
  'cita',
  'ser',
  'puedes',
  'puede',
  'podeis',
  'pueden',
  'podrias',
  'podria',
  'hay',
  'tienes',
  'teneis',
  'tiene',
  'tienen',
  'mas',
  'something',
  'anything',
  'nothing',
  'slot',
  'slots',
  'time',
  'bit',
  'little',
  'slightly',
  'any',
  'more',
]);
/**
 * Esto no es un límite aunque lo parezca: la hora que prefiere ese día
 * («lo antes posible», «lo más pronto que se pueda», «the earlier the
 * better», «as early as possible»). Se quita antes de mirar.
 */
const NO_ES_LIMITE =
  /\b(?:lo|cuanto)\s+(?:mas\s+)?(?:antes|pronto|temprano|tarde)(?:\s+(?:posible|que\s+(?:se\s+)?(?:pueda|puedas|podais|puedan|sea\s+posible)))?\b|\bantes\s+que\s+nada\b|\bas\s+(?:soon|early|late)\s+as\s+(?:possible|you\s+can|i\s+can)\b|\bthe\s+(?:earlier|sooner|later)\s+the\s+better\b|\basap\b/g;
/** «Más tarde», «más pronto»: pide otro momento que no nombra. */
const MAS_TARDE = /\bmas\s+(?:tarde|pronto|temprano)\b/;

/**
 * Un límite de hora: «antes de las 11», «after 5pm», «antes de comer»,
 * «después del trabajo», «después de dejar a los niños», «after dropping
 * the kids». No toca el día y se quita antes de mirar.
 */
const LIMITE_DE_HORA = new RegExp(
  [
    String.raw`\b(?:antes|despues|a\s+partir|desde|hasta)\s+(?:de\s+)?(?:las?\s+)?\d{1,2}(?:[:.h]\d{2})?\s*(?:h|am|pm)?\b`,
    String.raw`\b(?:antes|despues|a\s+partir|desde|hasta)\s+(?:del?\s+)?(?:la\s+|el\s+|mi\s+)?(?:mediodia|comer|comida|cenar|cena|almorzar|almuerzo|desayunar|desayuno|merendar|merienda|siesta|trabajo|trabajar|curro|currar|cole|colegio|clase|clases|escuela|instituto|uni|universidad|facultad|oficina|gimnasio|gym|entreno|entrenar|turno)\b`,
    /* «antes de que cierren», «después de dejar a los niños» */
    String.raw`\b(?:antes|despues)\s+de\s+(?:que\b|[a-z]+(?:ar|er|ir)(?:l[oa]s?|les?|me|te|se|nos)?\b)`,
    String.raw`\b(?:before|after|until|till|from|by)\s+\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|h)?\b`,
    String.raw`\b(?:before|after|until|till|by)\s+(?:noon|midday|lunch|dinner|breakfast|work|school|class|classes|college|uni|the\s+gym|gym|my\s+shift|practice|training)\b`,
    /* «after dropping the kids», «after I finish» */
    String.raw`\b(?:before|after)\s+(?:i|we|you|he|she|they|[a-z]+ing)\b`,
  ].join('|'),
  'g',
);

/**
 * Ya tiene algo ese día («ya tengo cita el lunes», «tengo una boda el
 * sábado», «I have a wedding on Saturday»)… «Tengo que…», «I have to…» o
 * «Can I have…?» no: eso es lo que quiere hacer.
 */
const YA_TIENE =
  /\b(?:tengo|tenemos)\b(?! que)|\b(?<!(?:can|could|may) )(?:i|we) (?:have|had|got)\b(?! to)|\b(?:ive|weve)\b(?! to)/;
/** …salvo que lo tenga libre («tengo libre el lunes», «I have time on Monday»). */
const LO_TIENE_LIBRE =
  /\b(?:libre|libres|disponible|disponibles|tiempo|hueco|huecos|sitio|free|available|time|opening|openings)\b/;
/**
 * El día de otra cosa suya: un evento («mi boda es el sábado», «me voy de
 * viaje el lunes», «me operan el lunes», «my flight is on Monday») o su
 * cita («mi cita es el lunes», «my appointment is on Monday»). Estas son
 * las palabras de un evento; esDiaDeUnEvento mira si ese día es el suyo.
 */
const EVENTO = new Set([
  'boda',
  'bodas',
  'viaje',
  'vuelo',
  'operacion',
  'cirugia',
  'intervencion',
  'examen',
  'entrevista',
  'cumpleanos',
  'cumple',
  'fiesta',
  'evento',
  'comunion',
  'bautizo',
  'graduacion',
  'reunion',
  'juicio',
  'funeral',
  'entierro',
  'vacaciones',
  'concierto',
  'wedding',
  'trip',
  'flight',
  'surgery',
  'operation',
  'exam',
  'interview',
  'birthday',
  'party',
  'event',
  'graduation',
  'meeting',
  'holiday',
  'holidays',
  'vacation',
]);
/** Lo que le pasa ese día dicho con el verbo («me operan el lunes», «I fly on Monday»). */
const LE_PASA = new RegExp(
  [
    String.raw`\b(?:me\s+operan|me\s+opero|me\s+caso|nos\s+casamos|me\s+marcho|me\s+mudo|viajo|im\s+(?:flying|leaving|travell?ing|getting\s+married)|i\s+(?:fly|leave|travel)|(?:having|have)\s+surgery|get(?:ting)?\s+married)\b`,
    /* «me voy el lunes», no «me voy a cortar el pelo el lunes» */
    String.raw`\b(?:me|nos)\s+(?:voy|vamos)\b(?!\s+a\s+[a-z]+(?:ar|er|ir)\b)`,
  ].join('|'),
);
/** «para mi boda», «para la comunión de mi hija», «for my wedding»: para qué lo quiere. */
const PARA = new Set(['para', 'for']);
/**
 * Cuántas palabras puede haber entre «para» y el evento: de quién o de qué
 * es («para mi boda», «para ir a la boda», «for my sister's wedding», «for
 * a job interview»).
 */
const HASTA_EL_PARA = 5;

/**
 * ¿La frase dice que ese día es el de un evento? «Mi boda es el sábado»,
 * «tengo una boda el sábado», «la boda del sábado», «me operan el lunes».
 * Un evento que solo dice para qué lo quiere, sin un día detrás («el
 * sábado por la mañana para mi boda», «para la comunión de mi hija», «for
 * my sister's wedding», «for a job interview»), no: ese día es el que
 * busca. Entre «para» y el evento puede ir de quién o de qué es, pero no
 * un día.
 */
function esDiaDeUnEvento(palabras: string[], dias: DiaDeLaFrase[]): boolean {
  if (LE_PASA.test(palabras.join(' '))) return true;
  const esUnDia = (pos: number) => dias.some((d) => d.pos === pos);
  return palabras.some((p, i) => {
    if (!EVENTO.has(p)) return false;
    let j = i - 1;
    while (
      j > i - HASTA_EL_PARA &&
      j > 0 &&
      !PARA.has(palabras[j]) &&
      !esUnDia(j)
    ) {
      j--;
    }
    const soloParaQue =
      PARA.has(palabras[j] ?? '') && !dias.some((d) => d.pos > i);
    return !soloParaQue;
  });
}
const ES_SU_CITA =
  /\b(?:mi|mis|tu|tus|su|sus|la|el|my|our|your|the)\s+(?:cita|citas|reserva|reservas|appointment|appointments|booking|bookings|reservation|reservations)\s+(?:es|son|sera|seran|esta|estan|era|eran|is|are|was|were|will)\b/;

/** Una cita o una reserva: la que ya tiene, si va con «mi», «la… del»… */
const CITA_O_RESERVA = new Set([
  'cita',
  'citas',
  'reserva',
  'reservas',
  'appointment',
  'appointments',
  'booking',
  'bookings',
  'reservation',
  'reservations',
]);
/** Lo que dice que esa cita ya es suya («mi cita», «my appointment», «the booking»). */
const SUYA = new Set([
  'mi',
  'mis',
  'su',
  'sus',
  'my',
  'our',
  'his',
  'her',
  'their',
  'the',
  'that',
  'this',
]);
/** Cambiar o cancelar una cita: el día «del» que habla es el de esa cita. */
const CAMBIA =
  /\b(?:cambi\w*|mover|mueve\w*|muev\w*|aplaz\w*|retras\w*|adelant\w*|cancel\w*|anul\w*|reschedul\w*|postpon\w*|move|moving|change|changing)\b/;
/** Lo que puede ir entre la preposición y el día («del próximo lunes»). */
const ARTICULO_DEL_DIA = new Set([
  'el',
  'la',
  'este',
  'esta',
  'proximo',
  'proxima',
  'the',
  'this',
  'next',
  'coming',
]);

/**
 * ¿La frase no busca su día? Lo niega o no le va, ya tiene algo ese día,
 * o es el día de un evento o de una cita suya.
 */
function fraseQueNoBusca(palabras: string[], dias: DiaDeLaFrase[]): boolean {
  const frase = palabras.join(' ');
  return (
    palabras.some((p) => NIEGA.has(p)) ||
    (YA_TIENE.test(frase) && !LO_TIENE_LIBRE.test(frase)) ||
    esDiaDeUnEvento(palabras, dias) ||
    ES_SU_CITA.test(frase)
  );
}

/**
 * ¿Es el día de una cita que ya tiene? «mi cita del miércoles», «la
 * reserva de mañana», «my appointment on Monday», «my Monday
 * appointment», o el día «del» que habla al cambiar o cancelar una
 * («quiero cambiar la del lunes»; «al miércoles» sí es el que busca).
 */
function esDeOtraCita(
  palabras: string[],
  pos: number,
  cambia: boolean,
): boolean {
  if (
    SUYA.has(palabras[pos - 1] ?? '') &&
    CITA_O_RESERVA.has(palabras[pos + 1] ?? '')
  ) {
    return true;
  }
  let i = pos - 1;
  while (i >= 0 && ARTICULO_DEL_DIA.has(palabras[i])) i--;
  const prep = palabras[i] ?? '';
  const de = prep === 'del' || prep === 'de' || prep === 'from';
  if (cambia && de) return true;
  if (!de && prep !== 'on' && prep !== 'for') return false;
  if (!CITA_O_RESERVA.has(palabras[i - 1] ?? '')) return false;
  /* «la cita del lunes» es una que ya tiene; «an appointment on Monday»
     no, «my appointment on Monday» sí. */
  return prep === 'del' || prep === 'de' || SUYA.has(palabras[i - 2] ?? '');
}

/** Un día que nombra la frase, y dónde (el índice de su primera palabra). */
interface DiaDeLaFrase {
  dia: string;
  pos: number;
  /** «esta mañana», «tonight»: hoy, dicho solo con la franja */
  franja?: boolean;
}

/** Los días que nombra una frase (sin signos), o null si alguno no está claro. */
function diasDeLaFrase(palabras: string[], hoy: string): DiaDeLaFrase[] | null {
  const dias: DiaDeLaFrase[] = [];
  const apunta = (dia: string, pos: number) => dias.push({ dia, pos });
  for (let i = 0; i < palabras.length; i++) {
    const p = palabras[i];
    const antes = palabras[i - 1] ?? '';
    const despues = palabras[i + 1] ?? '';
    if (p === 'pasado' && despues === 'manana') {
      apunta(sumarDias(hoy, 2), i);
      i += 1;
    } else if (
      p === 'day' &&
      despues === 'after' &&
      palabras[i + 2] === 'tomorrow'
    ) {
      apunta(sumarDias(hoy, 2), i);
      i += 2;
    } else if ((p === 'esta' || p === 'this') && FRANJA_DE_HOY.has(despues)) {
      dias.push({ dia: hoy, pos: i, franja: true });
      i += 1;
    } else if (p === 'tonight') {
      dias.push({ dia: hoy, pos: i, franja: true });
    } else if (p === 'hoy' || p === 'today') {
      apunta(hoy, i);
    } else if (p === 'tomorrow') {
      apunta(sumarDias(hoy, 1), i);
    } else if (p === 'manana') {
      if (!ANTES_DE_LA_FRANJA.has(antes)) apunta(sumarDias(hoy, 1), i);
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
      apunta(dia, i);
      if (numero) i += 1;
    } else if (p === 'dia' && /^\d{1,2}$/.test(despues)) {
      /* «el día 18» (un número solo, «el 2», puede ser la opción 2) */
      const dia = resolverFecha(despues, hoy);
      if (!dia) return null;
      apunta(dia, i);
      i += 1;
    }
  }
  return dias;
}

/**
 * ¿Pide otro hueco este «antes», «después», «before» o «after» sin día?
 * Sí al final de la frase («¿tienes algo antes?»), con «o», «si» o «de
 * eso» detrás, o con «algo», «un poco» o «¿puede ser…?» delante.
 * «Earlier», «later» y «sooner», siempre. No si habla de otra cosa: lo que
 * hacía («antes iba con Lucía») o lo que hará después de la cita
 * («después del médico», «después tengo que trabajar», «after my yoga
 * class»).
 */
function pideOtroHueco(palabras: string[], i: number): boolean {
  if (COMPARA.has(palabras[i]) || respectoAEso(palabras, i)) return true;
  const detras = palabras[i + 1];
  if (detras === undefined || SIGUE_PIDIENDO.has(detras)) return true;
  return PIDE_DELANTE.has(palabras[i - 1] ?? '');
}

/** «antes de eso», «después de esa», «earlier than that», «after that». */
function respectoAEso(palabras: string[], i: number): boolean {
  const detras = palabras[i + 1] ?? '';
  if (ESO.has(detras)) return true;
  return (
    (detras === 'de' ||
      detras === 'del' ||
      detras === 'que' ||
      detras === 'than') &&
    ESO.has(palabras[i + 2] ?? '')
  );
}

/**
 * ¿Hay un límite en la frase? 'del-dia' si va con uno de sus días
 * («antes del viernes»): esa frase no busca su día. 'sin-dia' si pide otro
 * día que no nombra («¿tienes algo antes?», «¿me la puedes adelantar?»):
 * entonces no se corrige nada en todo el mensaje. Un «antes» o «después»
 * que habla de otra cosa («antes iba con Lucía», «después del médico») no
 * es un límite.
 */
function limiteDeLaFrase(
  palabras: string[],
  dias: DiaDeLaFrase[],
): 'del-dia' | 'sin-dia' | null {
  const empiezaUnDia = new Set(dias.map((d) => d.pos));
  let delDia = false;
  for (let i = 0; i < palabras.length; i++) {
    const p = palabras[i];
    if (MUEVE.test(p)) {
      /* «adelántala al lunes» dice adónde va; «adelántala» sola, no */
      if (!dias.some((d) => d.pos > i)) return 'sin-dia';
      continue;
    }
    if (!LIMITE.has(p)) continue;
    /* «the day after tomorrow» es un día, no un límite */
    if (
      p === 'after' &&
      palabras[i - 1] === 'day' &&
      palabras[i + 1] === 'tomorrow'
    ) {
      continue;
    }
    let j = i + 1;
    while (j < palabras.length && ANTES_DEL_DIA.has(palabras[j])) j++;
    if (empiezaUnDia.has(j)) {
      delDia = true;
    } else if (
      LIMITE_SIN_DIA.has(p) &&
      /* «¿y antes de eso?» pide otro hueco aunque lleve «y» delante */
      (respectoAEso(palabras, i) ||
        (!ORDENA_DELANTE.has(palabras[i - 1] ?? '') &&
          !ORDENA_DETRAS.has(palabras[i + 1] ?? '') &&
          pideOtroHueco(palabras, i)))
    ) {
      return 'sin-dia';
    }
  }
  return delDia ? 'del-dia' : null;
}

/**
 * Los días (por su posición) que quita «trabajo», «ocupado» o «busy»: el
 * más cercano, salvo que una franja suelta esté más cerca («trabajo por la
 * tarde» habla de la tarde).
 */
function diasOcupados(palabras: string[], dias: DiaDeLaFrase[]): Set<number> {
  const fuera = new Set<number>();
  if (dias.length === 0) return fuera;
  /* Una franja va con su día si el día está justo antes («el lunes por la
     mañana», «Monday morning»); «mañana» sin «la» delante es el día. */
  const sueltas = palabras.flatMap((p, i) => {
    if (!FRANJA.has(p)) return [];
    if (
      /^mananas?$/.test(p) &&
      !ANTES_DE_LA_FRANJA.has(palabras[i - 1] ?? '')
    ) {
      return [];
    }
    return dias.some((d) => d.pos < i && i - d.pos <= 4) ? [] : [i];
  });
  palabras.forEach((p, i) => {
    /* «una entrevista de trabajo», «la reunión de trabajo»: de qué es el
       evento, no que ese día trabaje */
    const deUnEvento =
      palabras[i - 1] === 'de' && EVENTO.has(palabras[i - 2] ?? '');
    const ocupado =
      (OCUPADO.has(p) && !deUnEvento) ||
      (TRABAJA.has(p) && QUIEN_TRABAJA.has(palabras[i - 1] ?? ''));
    if (!ocupado) return;
    const lejos = (pos: number) => Math.abs(pos - i);
    const cercano = dias.reduce((a, b) =>
      lejos(b.pos) < lejos(a.pos) ? b : a,
    );
    if (sueltas.some((f) => lejos(f) < lejos(cercano.pos))) return;
    fuera.add(cercano.pos);
  });
  return fuera;
}

/**
 * El único día que la persona nombra en su mensaje, contando desde `hoy`:
 * «el miércoles por la tarde», «mañana por la mañana», «Monday morning»,
 * «el día 18». «Por la mañana», «de la tarde» o «this morning» son la
 * franja, no un día. No cuenta el día que no busca: uno negado o que no
 * le va («el lunes no puedo», «el lunes me viene fatal», «que el martes
 * trabajo»), un límite («antes del viernes», «hasta el lunes», «after
 * Monday»), algo que ya tiene («ya tengo cita el lunes», «tengo una boda
 * el sábado»), el día de un evento o de una cita suya («mi boda es el
 * sábado», «me operan el lunes», «mi cita es el lunes», «mi cita del
 * miércoles», «quiero cambiar la del lunes»). «Para mi boda» sin un día
 * detrás solo dice para qué lo quiere: ese día sí cuenta. Cada frase va
 * por su lado, también tras «porque» o «because». Null si nombra dos días
 * distintos, ninguno, algo que no está claro (un mes, «la semana que
 * viene», «los lunes») o, en cualquier frase, un límite sin día que pide
 * otro hueco («¿tienes algo antes?», «something earlier», «¿me la puedes
 * adelantar?»): entonces no se corrige nada. «Lo más pronto posible»,
 * «antes iba con Lucía» o «después del médico» no piden otro día.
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
    .replace(NO_ES_LIMITE, ' ')
    /* Un límite de hora no es un límite del día: «el viernes antes de
       las 11» busca el viernes. */
    .replace(LIMITE_DE_HORA, ' ')
    /* Las horas fuera: «el viernes 10:30» no es el viernes 10. */
    .replace(/\b\d{1,2}[:.h]\d{2}\b/g, ' ')
    .replace(
      /\b(?:a las?|sobre las?|hacia las?|at|around|by)\s+\d{1,2}\b/g,
      ' ',
    )
    .replace(/\b\d{1,2}\s*(?:am|pm|h)\b/g, ' ');
  if (!t.trim() || DIA_DUDOSO.test(t) || MAS_TARDE.test(t)) return null;
  /* cada día, y si solo se dijo como «esta mañana» */
  const nombrados = new Map<string, boolean>();
  /* Cada frase por su lado: «no» niega el día de su frase, no el de la otra. */
  for (const frase of t.split(
    /[.,;:!?¿¡()\n]+|\s(?:pero|but|aunque|although|sino|porque|because|ya que)\s/,
  )) {
    const palabras = frase.split(/[^a-z0-9]+/).filter(Boolean);
    const dias = diasDeLaFrase(palabras, hoy);
    if (dias === null) return null;
    const limite = limiteDeLaFrase(palabras, dias);
    if (limite === 'sin-dia') return null;
    if (dias.length === 0 || limite === 'del-dia') continue;
    if (fraseQueNoBusca(palabras, dias)) continue;
    const ocupados = diasOcupados(palabras, dias);
    const cambia = CAMBIA.test(palabras.join(' '));
    for (const { dia, pos, franja } of dias) {
      if (ocupados.has(pos) || esDeOtraCita(palabras, pos, cambia)) continue;
      nombrados.set(dia, (nombrados.get(dia) ?? true) && !!franja);
    }
  }
  if (nombrados.size !== 1) return null;
  const [[dia, soloConLaFranja]] = [...nombrados];
  /* «this morning» sola no nombra un día (y con otro día ya eran dos) */
  return soloConLaFranja ? null : dia;
}

/* ── El día con su número («el jueves 7», «el 4 de enero») ─────
   En directo el modelo leía «el jueves 7 por la mañana» como el jueves
   de esta semana («jueves», que es el 24/12) o como el 7 de este mes, ya
   pasado («2026-12-07»), y «el lunes 4 de enero» como «2026-01-04». El
   número manda: es el siguiente día (hoy incluido) con ese número, en su
   mes si lo nombra y en su día de la semana si lo nombra. */

/** Los meses, sin tildes y en minúsculas (1 = enero), también abreviados. */
const MES_DEL_ANIO: ReadonlyMap<string, number> = new Map([
  ['enero', 1],
  ['febrero', 2],
  ['marzo', 3],
  ['abril', 4],
  ['mayo', 5],
  ['junio', 6],
  ['julio', 7],
  ['agosto', 8],
  ['septiembre', 9],
  ['setiembre', 9],
  ['octubre', 10],
  ['noviembre', 11],
  ['diciembre', 12],
  ['january', 1],
  ['february', 2],
  ['march', 3],
  ['april', 4],
  ['may', 5],
  ['june', 6],
  ['july', 7],
  ['august', 8],
  ['september', 9],
  ['october', 10],
  ['november', 11],
  ['december', 12],
  ['ene', 1],
  ['jan', 1],
  ['feb', 2],
  ['mar', 3],
  ['abr', 4],
  ['apr', 4],
  ['jun', 6],
  ['jul', 7],
  ['aug', 8],
  ['sep', 9],
  ['sept', 9],
  ['oct', 10],
  ['nov', 11],
  ['dic', 12],
  ['dec', 12],
]);

/**
 * Con esto no se sabe qué día con número es: una semana o una costumbre,
 * «18/12», los lunes (todos) o dos números («del 7 al 9», «el 7 u 8»,
 * «between the 7th and the 9th»). Sobre el texto ya sin horas.
 */
const NUMERO_DUDOSO = new RegExp(
  [
    String.raw`\b(semana|semanas|finde|week|weeks|weekend|cada|every)\b`,
    String.raw`\d{1,2}\s*[/-]\s*\d{1,2}`,
    String.raw`\b(sabados|domingos|mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays)\b`,
    String.raw`\b\d{1,2}(st|nd|rd|th)?\s+(al?|y|e|o|u|hasta|to|and|or|till|until|through)\s+(el\s+|the\s+)?\d{1,2}(st|nd|rd|th)?\b`,
  ].join('|'),
);
/**
 * Una franja de horas («de 9 a 13», «entre las 10 y las 12», «from 9 to
 * 1»), que no son días; «del 7 al 9 de enero» sí lo son y se queda.
 */
const RANGO_DE_HORAS = new RegExp(
  String.raw`\b(?:de|entre|from|between)\s+(?:las?\s+)?\d{1,2}(?:\s*(?:h|am|pm))?\s+(?:a|y|hasta|to|and|till|until)\s+(?:las?\s+)?\d{1,2}(?:\s*(?:h|am|pm))?\b(?!\s+(?:de\s+|of\s+)?(?:` +
    [...MES_DEL_ANIO.keys()].join('|') +
    String.raw`)\b)`,
  'g',
);
/**
 * Una hora dicha con palabras («a las 5 de la tarde», «10 y media», «7
 * en punto», «5:30 de la mañana»): queda en «5h» para quitarla como las
 * demás. «El jueves 7 por la mañana» es el día con su franja y se queda.
 */
const HORA_CON_PALABRAS =
  /\b(\d{1,2})(?:[:.h]\d{2})?(?:(?:\s+(?:y\s+(?:media|cuarto)|menos\s+cuarto|en\s+punto)|\s*o\s?clock)(?:\s+(?:de\s+la\s+(?:manana|tarde|noche|madrugada)|del\s+mediodia))?|\s+(?:de\s+la\s+(?:manana|tarde|noche|madrugada)|del\s+mediodia))\b/g;
/**
 * Un rato de horas con su unidad («17-19h», «5-7pm», «10 a 12h», «9 to
 * 11am»): son horas, no el día 17 ni el 5. Se quita antes que la hora
 * suelta, que dejaba «el jueves 17» de «el jueves 17-19h».
 */
const RATO_DE_HORAS =
  /\b(?:(?:de|entre|from|between)\s+(?:las?\s+)?)?\d{1,2}(?:[:.h]\d{2})?\s*(?:h|am|pm)?\s*(?:-|–|—|a|to|till|until|hasta)\s*\d{1,2}(?:[:.h]\d{2}(?:\s*(?:h|am|pm))?|\s*(?:h|am|pm))\b/g;
/** Un número que no es un día: un precio, un descuento, un rato o una edad. */
const NUMERO_CON_UNIDAD =
  /\b\d+(?:[.,]\d+)?\s*(?:%|€|\$|euros?\b|eur\b|pesos?\b|cop\b|usd\b|dolares\b|dollars?\b|min\b|mins\b|minutos?\b|minutes?\b|horas?\b|hours?\b|hrs?\b|personas?\b|people\b|anos\b|years?\b)/g;
/** Detrás del número dicen que es una opción («the 2nd option», «el 2 hueco»). */
const OPCION = new Set([
  'opcion',
  'opciones',
  'hueco',
  'huecos',
  'option',
  'options',
  'one',
  'ones',
  'slot',
  'slots',
  'choice',
  'time',
  'times',
]);

/** El día con su número que nombra un mensaje (ver diaConNumero). */
export interface DiaConNumero {
  /** el día (YYYY-MM-DD), contando desde hoy */
  dia: string;
  /** su número («el jueves 7» → 7) */
  numero: number;
  /** el mes que nombra (1 = enero), o null */
  mes: number | null;
  /** el día de la semana que nombra (0 = domingo), o null */
  diaSemana: number | null;
  /**
   * Nombra un día de la semana que no cae en ese número (y mes): casi
   * siempre un despiste. `dia` sigue siendo el de ese número, sin saltar
   * de mes para que cuadre («el miércoles 7» no es el 7 de abril).
   */
  noCuadra: boolean;
  /**
   * Con noCuadra, el día de la semana que nombra más cerca de `dia` (como
   * mucho a 3 días y desde hoy): «el miércoles 7» → el miércoles 6. Si
   * no, null.
   */
  cercano: string | null;
  /** «el 7» o «the 7th» a secas: con opciones en pantalla puede ser la 7 */
  soloElNumero: boolean;
}

/** «7», «7th»: el número de un día (1 a 31), o null. */
function numeroDeDia(palabra: string | undefined): number | null {
  const m = /^(\d{1,2})(?:st|nd|rd|th)?$/.exec(palabra ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 31 ? n : null;
}
/**
 * El número del día en `palabras[i]`; también «primero de enero» o
 * «first of January» (solos, «el primero» es la primera opción).
 */
function numeroEn(palabras: string[], i: number): number | null {
  const n = numeroDeDia(palabras[i]);
  if (n !== null) return n;
  return /^(primero|first)$/.test(palabras[i] ?? '') &&
    /^(de|of)$/.test(palabras[i + 1] ?? '') &&
    MES_DEL_ANIO.has(palabras[i + 2] ?? '')
    ? 1
    : null;
}
const conSufijo = (palabra: string | undefined) =>
  /^\d{1,2}(?:st|nd|rd|th)$/.test(palabra ?? '');
const anioDe = (palabra: string | undefined) =>
  /^20\d{2}$/.test(palabra ?? '') ? Number(palabra) : null;

/** Una fecha con número en las palabras de una frase, y dónde acaba. */
interface FechaConNumero {
  numero: number;
  mes: number | null;
  anio: number | null;
  /** índice de su última palabra */
  fin: number;
}

/**
 * La fecha con número que empieza en `i`: «7», «7 de enero», «7th of
 * January», «7 January», «January 7th», con su año si lo lleva. 'no' si
 * ese número no es un día («el 2 de la lista»).
 */
function fechaConNumeroDesde(
  palabras: string[],
  i: number,
): FechaConNumero | 'no' | null {
  const mesDelante = MES_DEL_ANIO.get(palabras[i] ?? '');
  if (mesDelante !== undefined) {
    const j = palabras[i + 1] === 'the' ? i + 2 : i + 1;
    const numero = numeroDeDia(palabras[j]);
    if (numero === null) return null;
    const anio = anioDe(palabras[j + 1]);
    return { numero, mes: mesDelante, anio, fin: anio ? j + 1 : j };
  }
  const numero = numeroEn(palabras, i);
  if (numero === null) return null;
  let mes: number | null = null;
  let fin = i;
  if (palabras[i + 1] === 'de' || palabras[i + 1] === 'of') {
    const m = MES_DEL_ANIO.get(palabras[i + 2] ?? '');
    if (m === undefined) return 'no';
    mes = m;
    fin = i + 2;
  } else if (MES_DEL_ANIO.has(palabras[i + 1] ?? '')) {
    mes = MES_DEL_ANIO.get(palabras[i + 1])!;
    fin = i + 1;
  }
  let anio: number | null = null;
  if (mes !== null) {
    const k = /^(de|del|of)$/.test(palabras[fin + 1] ?? '') ? fin + 2 : fin + 1;
    anio = anioDe(palabras[k]);
    if (anio) fin = k;
  }
  return { numero, mes, anio, fin };
}

/** Un día con número de una frase: dónde está y cómo se dijo. */
interface ConNumeroDeLaFrase extends FechaConNumero {
  /** índice de su primera palabra que no es artículo (para los límites) */
  pos: number;
  diaSemana: number | null;
  soloElNumero: boolean;
}

/**
 * Los días con número de una frase (sin signos): «el jueves 7», «jueves
 * día 7», «el día 7», «el 7», «el 4 de enero», «Thursday the 7th», «on
 * the 7th», «January 7th», «7th of January». Null si alguno no está claro
 * («last Thursday the 7th», «el jueves 7 pasado»).
 */
function conNumeroDeLaFrase(palabras: string[]): ConNumeroDeLaFrase[] | null {
  const encontrados: ConNumeroDeLaFrase[] = [];
  for (let i = 0; i < palabras.length; i++) {
    const p = palabras[i];
    let desde: number | null = null;
    let pos = i;
    let diaSemana: number | null = null;
    let suelto = false;
    if (DIA_DE_LA_SEMANA.has(p)) {
      diaSemana = DIA_DE_LA_SEMANA.get(p)!;
      desde = i + 1;
      while (/^(el|the|dia)$/.test(palabras[desde] ?? '')) desde++;
    } else if (p === 'dia') {
      desde = i + 1;
    } else if (p === 'el' && numeroEn(palabras, i + 1) !== null) {
      desde = i + 1;
      pos = i + 1;
      suelto = true;
    } else if (
      (p === 'the' || p === 'on') &&
      numeroEn(palabras, i + 1) !== null
    ) {
      /* «the 7th», «on the 7th», «on 7th»; «the 7» a secas no */
      desde = i + 1;
      pos = i + 1;
      suelto = p === 'the' && palabras[i - 1] !== 'on';
      if (!conSufijo(palabras[i + 1]) && palabras[i - 1] !== 'on') {
        const f = fechaConNumeroDesde(palabras, i + 1);
        if (!f || f === 'no' || f.mes === null) continue;
      }
    } else if (
      MES_DEL_ANIO.has(p) ||
      (numeroEn(palabras, i) !== null && palabras[i - 1] !== 'el')
    ) {
      /* «4 de enero», «January 7th», «7 January»: con el mes */
      const f = fechaConNumeroDesde(palabras, i);
      if (!f || f === 'no' || f.mes === null) continue;
      desde = i;
    }
    if (desde === null) continue;
    const f = fechaConNumeroDesde(palabras, desde);
    if (!f || f === 'no') continue;
    if (OPCION.has(palabras[f.fin + 1] ?? '')) continue;
    if (palabras[i - 1] === 'last' || palabras[f.fin + 1] === 'pasado') {
      return null;
    }
    encontrados.push({
      ...f,
      pos,
      diaSemana,
      soloElNumero: suelto && f.mes === null,
    });
    i = f.fin;
  }
  return encontrados;
}

/**
 * El día de un número (y su mes y su año si los nombra): el primero desde
 * hoy, en los próximos 12 meses. Si nombra un día de la semana que no cae
 * en él, se queda ese día (noCuadra) con el de la semana más cercano: un
 * despiste no lleva a otro mes (antes, «el miércoles 7» era el 7 de abril).
 */
function resolverConNumero(
  f: ConNumeroDeLaFrase,
  hoy: string,
): Pick<DiaConNumero, 'dia' | 'noCuadra' | 'cercano'> | null {
  for (let n = 0; n <= 366; n++) {
    const dia = sumarDias(hoy, n);
    if (Number(dia.slice(8)) !== f.numero) continue;
    if (f.mes !== null && Number(dia.slice(5, 7)) !== f.mes) continue;
    if (f.anio !== null && Number(dia.slice(0, 4)) !== f.anio) continue;
    if (f.diaSemana === null || diaSemanaDeDia(dia) === f.diaSemana) {
      return { dia, noCuadra: false, cercano: null };
    }
    /* de 3 días antes a 3 después hay uno solo con ese día de la semana */
    const adelante = (f.diaSemana - diaSemanaDeDia(dia) + 7) % 7;
    const cercano = sumarDias(dia, adelante <= 3 ? adelante : adelante - 7);
    return { dia, noCuadra: true, cercano: cercano >= hoy ? cercano : null };
  }
  return null;
}

/**
 * El único día con número que la persona nombra en su mensaje, contando
 * desde `hoy`: «el jueves 7 por la mañana», «viernes 8», «el día 7», «el
 * 7», «el 4 de enero», «lunes, 4 de enero», «Thursday 7th», «on the 7th».
 * Es el siguiente día (hoy incluido) con ese número, en su mes si lo
 * nombra; si nombra un día de la semana que no cae en él, ese mismo día
 * con noCuadra (y en `cercano` el de la semana más cerca). Las horas no
 * son días («a las 5 de la tarde», «17-19h», «7 p. m.», «10 y media»).
 * Con diaNombrado comparte lo que no cuenta: un día
 * negado o que no le va, un límite («antes del 7», «hasta el jueves 7»),
 * algo que ya tiene, un evento o una cita suya («mi cita del jueves 7»).
 * Null si no nombra ninguno, si nombra dos días distintos (también uno
 * sin número: «mañana o el jueves 7»), una semana, «18/12», dos números
 * («del 7 al 9») o un límite sin día que pide otro hueco. Un día de la
 * semana sin número (o con «por la mañana») es cosa de diaNombrado.
 */
export function diaConNumero(
  texto: string | null | undefined,
  hoy: string,
): DiaConNumero | null {
  /* lo mismo que quita diaNombrado, y además lo que lleva un número que
     no es un día */
  const t = (texto ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    /* «7 p. m.», «7 a.m.»: como «7pm» */
    .replace(/\b([ap])\.\s?m\b\.?/g, '$1m')
    .replace(HORA_CON_PALABRAS, ' $1h ')
    .replace(RATO_DE_HORAS, ' ')
    .replace(NO_ES_LIMITE, ' ')
    .replace(LIMITE_DE_HORA, ' ')
    .replace(/\b\d{1,2}[:.h]\d{2}\b/g, ' ')
    /* con su «pm», que si no se pegaba al día («el jueves 7 a las 7 pm») */
    .replace(
      /\b(?:a las?|sobre las?|hacia las?|at|around|by)\s+\d{1,2}(?:\s*(?:am|pm|h)\b)?\b/g,
      ' ',
    )
    .replace(/\b\d{1,2}\s*(?:am|pm|h)\b/g, ' ')
    .replace(RANGO_DE_HORAS, ' ')
    .replace(NUMERO_CON_UNIDAD, ' ')
    /* «el lunes, 4 de enero»: la coma no parte la fecha */
    .replace(
      new RegExp(
        String.raw`\b(${[...DIA_DE_LA_SEMANA.keys()].join('|')})\s*,\s*(?=(?:\d|el\b|the\b|(?:${[...MES_DEL_ANIO.keys()].join('|')})\b))`,
        'g',
      ),
      '$1 ',
    );
  if (!/\d|\b(?:primero|first)\s+(?:de|of)\b/.test(t)) return null;
  if (NUMERO_DUDOSO.test(t) || MAS_TARDE.test(t)) return null;
  const conNumero = new Map<string, DiaConNumero>();
  const otros: Array<{ dia: string; diaSemana: number | null }> = [];
  for (const frase of t.split(
    /[.,;:!?¿¡()\n]+|\s(?:pero|but|aunque|although|sino|porque|because|ya que)\s/,
  )) {
    const palabras = frase.split(/[^a-z0-9]+/).filter(Boolean);
    const numerados = conNumeroDeLaFrase(palabras);
    if (numerados === null) return null;
    /* los demás días de la frase, sin los que llevan número */
    const resto = [...palabras];
    for (const f of numerados) {
      for (let k = f.pos; k <= f.fin; k++) resto[k] = '_';
    }
    const sinNumero = diasDeLaFrase(resto, hoy);
    if (sinNumero === null) return null;
    const resueltos = numerados.map((f) => ({ f, r: resolverConNumero(f, hoy) }));
    const dias: DiaDeLaFrase[] = [
      ...resueltos.flatMap(({ f, r }) => (r ? [{ dia: r.dia, pos: f.pos }] : [])),
      ...sinNumero,
    ];
    const limite = limiteDeLaFrase(palabras, dias);
    if (limite === 'sin-dia') return null;
    if (dias.length === 0 || limite === 'del-dia') continue;
    if (fraseQueNoBusca(palabras, dias)) continue;
    const ocupados = diasOcupados(palabras, dias);
    const cambia = CAMBIA.test(palabras.join(' '));
    const fuera = (pos: number) =>
      ocupados.has(pos) || esDeOtraCita(palabras, pos, cambia);
    for (const { f, r } of resueltos) {
      if (!r || fuera(f.pos)) continue;
      const antes = conNumero.get(r.dia);
      conNumero.set(r.dia, {
        ...r,
        numero: f.numero,
        mes: f.mes ?? antes?.mes ?? null,
        diaSemana: f.diaSemana ?? antes?.diaSemana ?? null,
        /* dicho una vez con algo más, ya no es solo el número */
        soloElNumero: f.soloElNumero && (antes?.soloElNumero ?? true),
      });
    }
    for (const d of sinNumero) {
      if (fuera(d.pos)) continue;
      otros.push({ dia: d.dia, diaSemana: DIA_DE_LA_SEMANA.get(palabras[d.pos]) ?? null });
    }
  }
  if (conNumero.size !== 1) return null;
  const [elDia] = [...conNumero.values()];
  /* Otro día sin número es otro día, salvo que sea el mismo o su mismo
     día de la semana («el jueves… el 7 de enero»). */
  const otroDia = otros.some(
    (o) =>
      o.dia !== elDia.dia &&
      (o.diaSemana === null || o.diaSemana !== diaSemanaDeDia(elDia.dia)),
  );
  return otroDia ? null : elDia;
}

/** ¿Es un día de la semana sin número («jueves», «el próximo jueves», «Thursday morning»)? */
function esSoloUnDiaDeLaSemana(fecha: string): boolean {
  let frase = fecha
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  for (let i = 0; i < 3 && FRANJA_DETRAS.test(frase); i++) {
    frase = frase.replace(FRANJA_DETRAS, '');
  }
  const palabras = frase.split(' ').filter(Boolean);
  return (
    palabras.some((p) => DIA_DE_LA_SEMANA.has(p)) &&
    palabras.every(
      (p) =>
        DIA_DE_LA_SEMANA.has(p) ||
        RELLENO_FECHA.has(p) ||
        /^(proximo|proxima|next)$/.test(p),
    )
  );
}

/**
 * ¿La fecha que mandó el modelo (`fechaDada`, tal cual) no es el día con
 * número de su mensaje? Sí si no manda ninguna (se buscaría hoy), si no se
 * entiende, si ya ha pasado, si es un día de la semana sin número
 * («jueves»: lo calculó él) o si no cae en su número, en su mes (si lo
 * nombra) o en su día de la semana (si lo nombra y cuadra con el número).
 * Una fecha que cae en todo eso, aunque sea otro mes, la eligió él: no.
 * Si el día de la semana no cuadra, valen su número y el de la semana más
 * cercano (`cercano`), y nada más: solo se avisa.
 */
export function fechaFueraDelNumero(
  fechaDada: string | null,
  n: DiaConNumero,
  hoy: string,
): boolean {
  const pedida = fechaDada ? resolverFecha(fechaDada, hoy) : hoy;
  if (pedida === n.dia) return false;
  if (!fechaDada || !pedida || pedida < hoy) return true;
  /* «el miércoles 7» y el 7 es jueves: vale el 7 o el miércoles 6, no
     otro miércoles 7 meses después */
  if (n.noCuadra) return pedida !== n.cercano;
  if (esSoloUnDiaDeLaSemana(fechaDada)) return true;
  if (Number(pedida.slice(8)) !== n.numero) return true;
  if (n.mes !== null && Number(pedida.slice(5, 7)) !== n.mes) return true;
  return (
    n.diaSemana !== null &&
    !n.noCuadra &&
    diaSemanaDeDia(pedida) !== n.diaSemana
  );
}
