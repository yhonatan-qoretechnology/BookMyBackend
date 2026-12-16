/* ============================================================
   Cuándo sale el recordatorio de una cita reservada con el asistente
============================================================ */

const HORA_MS = 60 * 60_000;
/** Lo mínimo que tiene que faltar para programar un recordatorio. */
const MARGEN_MS = 10 * 60_000;

/**
 * Cuándo avisar: un día antes; si la cita es antes de eso, dos horas
 * antes; si tampoco da tiempo, no se avisa.
 */
export function momentoRecordatorio(
  inicio: Date,
  ahora = new Date(),
): Date | null {
  const margen = ahora.getTime() + MARGEN_MS;
  const diaAntes = inicio.getTime() - 24 * HORA_MS;
  if (diaAntes >= margen) return new Date(diaAntes);
  const dosHoras = inicio.getTime() - 2 * HORA_MS;
  if (dosHoras >= margen) return new Date(dosHoras);
  return null;
}

/**
 * Cuándo toca el recordatorio según la hora que la cita tiene AHORA.
 * Si la cita no se ha movido, vale lo guardado (un día antes, o dos
 * horas antes). Si se ha movido (antes o después), la misma regla que
 * al reservar, contada desde el momento de la reserva; si ni las dos
 * horas caben, dos horas antes (o sea, en la siguiente pasada).
 */
export function recordatorioDebido(
  inicio: Date,
  reservadaEn: Date,
  guardado: Date | null,
): Date {
  const t = inicio.getTime();
  const g = guardado?.getTime();
  if (guardado && (g === t - 24 * HORA_MS || g === t - 2 * HORA_MS))
    return guardado;
  return momentoRecordatorio(inicio, reservadaEn) ?? new Date(t - 2 * HORA_MS);
}
