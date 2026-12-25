/* ============================================================
   La otra hora de un «Sí, pero…» (chat del negocio)
   ------------------------------------------------------------
   Con una reserva o un cambio pendientes y un mensaje que da
   otra hora u otro día («Sí, pero a las 11:30»), la pregunta
   que lo ofrece tal como lo dijo. Vive aquí, sin nada del
   servidor, para que el filtro de lo que afirma el texto
   (afirmaciones-negocio) no tenga que cargar los textos fijos
   (R5F-19); textos-fijos-negocio lo vuelve a exportar.
============================================================ */
import { Idioma } from '../formato';
import { DIA_DE_LA_SEMANA } from '../tiempo';

const DIAS_ES = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
];
const DIAS_EN = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

/** Un texto sin tildes, en minúsculas. */
const plano = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** «HH:MM» o null. */
function enHHmm(h: number, m: number): string | null {
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Lo que corrige lo de antes: «…, mejor a las 11», «pero el jueves», «instead» (R5F-07). */
const LO_QUE_CORRIGE =
  /\b(?:mejor|pero|prefiero|preferiria|prefiere|mas bien|better|instead|rather|but|actually)\b/g;
/** Una hora negada: «no a las 10», «a las 10 no», «not at 10» (R5F-07). */
const HORA_NEGADA =
  /\b(?:no|ni|not|nor)\s+(?:(?:a|sobre|hacia)\s+las?\s+|at\s+|around\s+)?\d{1,2}(?:[:.h]\d{2})?(?:\s*(?:h|am|pm)\b)?|\b(?:(?:a|sobre|hacia)\s+las?\s+|at\s+)\d{1,2}(?:[:.h]\d{2})?(?:\s*h\b)?\s*,?\s+(?:no|not)\b(?!\s*\?)/g;
/** Un día negado: «no el lunes», «not on Monday», «mañana no» (R5F-07). */
const DIA_NEGADO =
  /\b(?:no|ni|not|nor)\s+(?:(?:el|on|the|para el|for)\s+)?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|monday|tuesday|wednesday|thursday|friday|saturday|sunday|manana|hoy|tomorrow|today|\d{1,2}(?:st|nd|rd|th)?)\b(?!\s*[:.h]\d)|\b(?:el\s+)?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana|hoy)\s*,?\s+no\b(?!\s*\?)/g;

const CON_MINUTOS =
  /\b(?:(?:a|sobre|hacia) las?\s+|at\s+|around\s+)?(\d{1,2})[:.h](\d{2})\s*(am|pm)?\b/g;
/** «a las 11», «a las 11h», «at 4 pm», «a las 5 de la tarde» (R5M-13: «11h»). */
const SIN_MINUTOS =
  /\b(?:(?:a|sobre|hacia) las?|at|around)\s+(\d{1,2})(?:\s*h(?:rs?|oras?)?\b)?(?![\d:.])\s*(am|pm|de la manana|de la tarde|de la noche|del mediodia)?\b|\b(\d{1,2})\s*(am|pm)\b/g;

/** Las horas que da un trozo, como las dijo, sin repetir. */
function horasDe(
  t: string,
  en: boolean,
): Array<{ hora: string; enCifras: string | null }> {
  const vistas = new Map<string, { hora: string; enCifras: string | null }>();
  const tapado = t.replace(
    CON_MINUTOS,
    (todo, h: string, m: string, sufijo?: string) => {
      const hh = enHHmm(
        sufijo === 'pm' && Number(h) < 12
          ? Number(h) + 12
          : sufijo === 'am' && Number(h) === 12
            ? 0
            : Number(h),
        Number(m),
      );
      if (hh)
        vistas.set(hh, { hora: en ? `at ${hh}` : `a las ${hh}`, enCifras: hh });
      return ' '.repeat(todo.length);
    },
  );
  for (const m of tapado.matchAll(SIN_MINUTOS)) {
    const h = Number(m[1] ?? m[3]);
    const sufijo = m[2] ?? m[4];
    if (!(h >= 0 && h <= 23)) continue;
    const resto = sufijo
      ? en || sufijo === 'am' || sufijo === 'pm'
        ? ` ${sufijo}`
        : ` ${sufijo.replace('manana', 'mañana').replace('mediodia', 'mediodía')}`
      : '';
    let enCifras: string | null = null;
    if (!sufijo && h >= 13) enCifras = enHHmm(h, 0);
    if (sufijo === 'pm' && h >= 1 && h <= 11) enCifras = enHHmm(h + 12, 0);
    const hora = en
      ? `at ${h}${resto}`
      : `a la${h === 1 ? '' : 's'} ${h}${resto}`;
    vistas.set(enCifras ?? hora, { hora, enCifras });
  }
  return [...vistas.values()];
}

/** Los días que da un trozo, como los dijo, sin repetir («el 30», «the 30th»: R5M-13). */
function diasDe(t: string, en: boolean): string[] {
  const sinLaManana = t.replace(/\b(?:de|por) la manana\b/g, ' ');
  const dias = new Set<string>();
  /* «mañana jueves» es un día: el relativo, como siempre, antes que el de la semana. */
  if (/\b(?:pasado manana|day after tomorrow)\b/.test(sinLaManana)) {
    dias.add(en ? 'the day after tomorrow' : 'pasado mañana');
  } else if (/\b(?:manana|tomorrow)\b/.test(sinLaManana)) {
    dias.add(en ? 'tomorrow' : 'mañana');
  } else if (/\b(?:hoy|today)\b/.test(sinLaManana)) {
    dias.add(en ? 'today' : 'hoy');
  } else {
    for (const palabra of sinLaManana.split(/[^a-z]+/)) {
      const n = DIA_DE_LA_SEMANA.get(palabra);
      if (n === undefined) continue;
      dias.add(en ? `on ${DIAS_EN[n]}` : `el ${DIAS_ES[n]}`);
    }
  }
  /* El número solo, si no lleva su día de la semana: «el 30», «the 30th». */
  if (dias.size === 0) {
    const numero = en
      ? /\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b/.exec(sinLaManana)
      : /\b(?:el|para el|al)\s+(\d{1,2})(?![\d:.h])(?!\s*(?:am|pm|de la|del)\b)/.exec(
          sinLaManana,
        );
    const n = numero ? Number(numero[1]) : 0;
    if (n >= 1 && n <= 31) {
      const orden =
        n % 10 === 1 && n !== 11
          ? 'st'
          : n % 10 === 2 && n !== 12
            ? 'nd'
            : n % 10 === 3 && n !== 13
              ? 'rd'
              : 'th';
      dias.add(en ? `on the ${n}${orden}` : `el ${n}`);
    }
  }
  return [...dias];
}

/** La franja que da: «por la tarde», «in the morning», «Thursday afternoon» (R5M-13). */
function franjaDe(t: string, en: boolean): string | null {
  if (/\b(?:por|de|en)\s+la\s+tarde\b|\bafternoon\b/.test(t)) {
    return en ? 'in the afternoon' : 'por la tarde';
  }
  if (/\b(?:por|en)\s+la\s+manana\b|\bmorning\b/.test(t)) {
    return en ? 'in the morning' : 'por la mañana';
  }
  if (/\b(?:por|de|en)\s+la\s+noche\b|\bevening\b/.test(t)) {
    return en ? 'in the evening' : 'por la noche';
  }
  return null;
}

/** Lo que va tras lo último que corrige («…, mejor a las 11»), o null. */
function loCorregido(t: string): string | null {
  let ultimo = -1;
  for (const m of t.matchAll(LO_QUE_CORRIGE))
    ultimo = (m.index ?? 0) + m[0].length;
  return ultimo < 0 ? null : t.slice(ultimo);
}

/** De varios, el único que queda tras lo que corrige; null si siguen siendo varios. */
function elQueQueda<T>(
  todos: T[],
  corregidos: T[] | null,
): { valor: T | null; varios: boolean } {
  if (todos.length <= 1) return { valor: todos[0] ?? null, varios: false };
  if (corregidos && corregidos.length === 1) {
    return { valor: corregidos[0], varios: false };
  }
  return { valor: null, varios: true };
}

/**
 * La hora, el día, la franja y el profesional que da un mensaje, como los
 * dijo: «a las 11:30», «a las 5 de la tarde», «el miércoles», «mañana»
 * (no «de la mañana»), «el 30», «por la tarde», «con Marco»; «at 11:30»,
 * «on Wednesday», «tomorrow». Sin sus emails ni teléfonos. Lo negado
 * («no a las 10») no cuenta; con dos horas o dos días, el de detrás de
 * «mejor», «pero»… y si siguen siendo dos, `varios` (R5F-07).
 */
export function horaYDiaDelMensaje(
  mensaje: string,
  idioma: Idioma,
): {
  hora: string | null;
  enCifras: string | null;
  dia: string | null;
  franja: string | null;
  con: string | null;
  varios: boolean;
} {
  const en = idioma === 'en';
  const limpio = plano(mensaje)
    .replace(/\S+@\S+/g, ' ')
    .replace(/\+?\d[\d\s.-]{6,}\d/g, ' ');
  const t = limpio.replace(HORA_NEGADA, ' ').replace(DIA_NEGADO, ' ');
  const corregido = loCorregido(t);
  const horas = elQueQueda(
    horasDe(t, en),
    corregido === null ? null : horasDe(corregido, en),
  );
  const dias = elQueQueda(
    diasDe(t, en),
    corregido === null ? null : diasDe(corregido, en),
  );
  /* «con Marco», «with Marco»: el nombre con su mayúscula, como lo escribió. */
  const con =
    /\b(?:[Cc]on|[Ww]ith)\s+(\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?)/u.exec(
      mensaje.replace(/\S+@\S+/g, ' '),
    )?.[1] ?? null;
  return {
    hora: horas.valor?.hora ?? null,
    enCifras: horas.valor?.enCifras ?? null,
    dia: dias.valor,
    franja: franjaDe(t, en),
    con,
    varios: horas.varios || dias.varios,
  };
}

/**
 * Con una reserva o un cambio pendientes y un mensaje que da otra hora u
 * otro día («Sí, pero a las 11:30»), la pregunta que lo ofrece tal como
 * lo dijo, en vez de pedir una hora que ya dio (FS-09): «¿Te preparo el
 * cambio a las 11:30?», «¿Te preparo la reserva el miércoles a las 11?»;
 * «Shall I set up the change for 11:30?». Con la franja y el profesional
 * que diga («el jueves por la tarde con Marco», R5M-13). Null si no
 * nombra ninguna hora ni ningún día, si es la misma hora de lo pendiente
 * (`hora`, HH:MM), si da dos horas o dos días sin decir cuál (R5F-07) o si
 * lo pendiente es una cancelación o un alta. Para el texto que sustituye
 * al del modelo cuando hay algo pendiente.
 */
export function textoDeOtraHoraNegocio(p: {
  /** el tipo de lo pendiente (RESERVA, CAMBIO…; lo demás da null) */
  tipo: string;
  mensaje: string | null | undefined;
  idioma: Idioma;
  hora?: string | null;
}): string | null {
  if (p.tipo !== 'RESERVA' && p.tipo !== 'CAMBIO') return null;
  if (typeof p.mensaje !== 'string' || !p.mensaje.trim()) return null;
  const { hora, enCifras, dia, franja, con, varios } = horaYDiaDelMensaje(
    p.mensaje,
    p.idioma,
  );
  if (varios) return null;
  if (!hora && !dia) return null;
  if (!dia && enCifras && typeof p.hora === 'string' && p.hora === enCifras) {
    return null;
  }
  /* «por la tarde» con su hora ya lo dice la hora («a las 5 de la tarde»). */
  const tramo =
    franja && !(hora && /\b(?:tarde|manana|mañana|noche|am|pm)\b/.test(hora))
      ? franja
      : null;
  if (p.idioma === 'en') {
    const que = p.tipo === 'CAMBIO' ? 'the change' : 'the booking';
    const cuando = [
      dia
        ? dia.startsWith('on ')
          ? `for ${dia.slice(3)}`
          : `for ${dia}`
        : null,
      tramo,
      hora,
      con ? `with ${con}` : null,
    ]
      .filter(Boolean)
      .join(' ');
    return `Shall I set up ${que} ${cuando}?`;
  }
  const que = p.tipo === 'CAMBIO' ? 'el cambio' : 'la reserva';
  return `¿Te preparo ${que} ${[dia, tramo, hora, con ? `con ${con}` : null].filter(Boolean).join(' ')}?`;
}
