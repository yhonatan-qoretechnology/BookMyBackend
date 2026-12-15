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
