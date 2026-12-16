/* ============================================================
   Horario y cierres de una sede para un día concreto
   ------------------------------------------------------------
   Misma precedencia que AppointmentService.create():
     · horario: fila activa de horario_sede para ese día de la
       semana; si no hay, el JSON sede.horario buscando la clave
       por nombre de día sin tildes ni mayúsculas.
     · cierres: filas de dias_cerrados_sede; si no hay ninguna,
       el JSON sede.diasCerrado (fechas sueltas, día completo).
============================================================ */
import { CierreDelDia, Rango } from './huecos';
import { diaEnZona, minutosDeHHmm } from './tiempo';

const NOMBRES_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export const normalizarClave = (s: string) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

export interface FilaHorario {
  diaSemana: number;
  horaApertura: string;
  horaCierre: string;
  activo: boolean;
}

export interface FilaCierre {
  fecha: Date | string;
  todoElDia: boolean | null;
  horaInicio: string | null;
  horaFin: string | null;
}

/** "09:00-14:00 16:00-20:00" → tramos. "Cerrado" o vacío → ninguno. */
export function parsearTramos(entrada?: string | null): Rango[] {
  if (!entrada) return [];
  const limpio = entrada.replace(/\s+/g, ' ').trim();
  if (!limpio || limpio.toLowerCase() === 'cerrado') return [];
  const tramos: Rango[] = [];
  for (const parte of limpio.split(' ')) {
    const [a, b] = parte.split('-');
    const inicio = minutosDeHHmm(a);
    const fin = minutosDeHHmm(b);
    if (Number.isNaN(inicio) || Number.isNaN(fin) || fin <= inicio) continue;
    tramos.push({ inicio, fin });
  }
  return tramos;
}

/** Tramos de apertura de la sede ese día de la semana (0 = domingo). */
export function tramosDelDia(diaSemana: number, filas: FilaHorario[], json: unknown): Rango[] {
  const fila = filas.find((f) => f.diaSemana === diaSemana && f.activo);
  if (fila) {
    const inicio = minutosDeHHmm(fila.horaApertura);
    const fin = minutosDeHHmm(fila.horaCierre);
    return Number.isNaN(inicio) || Number.isNaN(fin) || fin <= inicio ? [] : [{ inicio, fin }];
  }
  if (json && typeof json === 'object' && !Array.isArray(json)) {
    const objetivo = normalizarClave(NOMBRES_DIA[diaSemana]);
    const entrada = Object.entries(json as Record<string, unknown>).find(
      ([clave]) => normalizarClave(clave) === objetivo,
    )?.[1];
    return typeof entrada === 'string' ? parsearTramos(entrada) : [];
  }
  return [];
}

/**
 * Cierres que afectan a `dia` (hora de la sede).
 *
 * Una fecha guardada a medianoche UTC cae, en hora de Bogotá, la tarde
 * del día anterior: create() la compara en la zona de la sede y por eso
 * cerraría el día equivocado. Aquí se aplica en los DOS días (el que
 * calcula create() y el de la fecha tal cual), para no ofrecer nunca un
 * hueco que create() rechace ni un día que el negocio quiso cerrar.
 */
export function cierresDelDia(dia: string, filas: FilaCierre[], json: unknown, tz: string): CierreDelDia[] {
  const registros: FilaCierre[] = filas.length
    ? filas
    : Array.isArray(json)
      ? (json as unknown[])
          .filter((v): v is string => typeof v === 'string')
          .map((v) => ({ fecha: `${v}T00:00:00Z`, todoElDia: true, horaInicio: null, horaFin: null }))
      : [];

  const cierres: CierreDelDia[] = [];
  for (const r of registros) {
    const fecha = new Date(r.fecha);
    if (Number.isNaN(fecha.getTime())) continue;
    const comoCreate = diaEnZona(fecha, tz);
    const literal = fecha.toISOString().slice(0, 10);
    if (comoCreate !== dia && literal !== dia) continue;
    const inicio = r.horaInicio ? minutosDeHHmm(r.horaInicio) : NaN;
    const fin = r.horaFin ? minutosDeHHmm(r.horaFin) : NaN;
    cierres.push({
      todoElDia: r.todoElDia ?? true,
      inicio: Number.isNaN(inicio) ? null : inicio,
      fin: Number.isNaN(fin) ? null : fin,
    });
  }
  return cierres;
}

const CORTO = {
  es: ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

/**
 * "lun 09:00–20:00 · mar 09:00–20:00 · dom cerrado" (en inglés,
 * "Mon 09:00–20:00 · … · Sun closed"). Va en la tarjeta de la sede.
 */
export function resumenSemanal(
  filas: FilaHorario[],
  json: unknown,
  idioma: 'es' | 'en' = 'es',
): string {
  const corto = CORTO[idioma];
  const orden = [1, 2, 3, 4, 5, 6, 0];
  return orden
    .map((d) => {
      const tramos = tramosDelDia(d, filas, json);
      if (tramos.length === 0)
        return `${corto[d]} ${idioma === 'en' ? 'closed' : 'cerrado'}`;
      const texto = tramos
        .map((t) => `${String(Math.floor(t.inicio / 60)).padStart(2, '0')}:${String(t.inicio % 60).padStart(2, '0')}–${String(Math.floor(t.fin / 60)).padStart(2, '0')}:${String(t.fin % 60).padStart(2, '0')}`)
        .join(idioma === 'en' ? ' and ' : ' y ');
      return `${corto[d]} ${texto}`;
    })
    .join(' · ');
}
