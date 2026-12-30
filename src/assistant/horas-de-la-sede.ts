/* ============================================================
   Qué hora es para la persona, y a qué hora son sus citas
   ------------------------------------------------------------
   El modelo cree saber qué día es, pero va en UTC y a veces se
   equivoca («pasado mañana» llegó a ser en julio): se le dice.

   Hasta la 1.3.0, la app reenvía sus citas con la hora en UTC
   («2026-12-31T11:15:00.000Z») y el asistente la leía tal cual:
   «a las 11:15» en vez de «a las 12:15». Aquí se pone la hora de
   la sede. Las apps de después ya la mandan bien.
============================================================ */
import { ahoraLegible, fechaLarga } from '../asistente-bookmy/logica/formato';
import { proximosDias } from '../asistente-bookmy/logica/memoria';
import {
  diaEnZona,
  hhmm,
  minutosEnZona,
  zonaValida,
} from '../asistente-bookmy/logica/tiempo';

const ZONA_POR_DEFECTO = process.env.APP_TIMEZONE || 'Europe/Madrid';

/** Lo que hay que leer de la sede para saber su zona. */
export const ZONA_DE_LA_SEDE = {
  zonaHoraria: true,
  country: { select: { zonaHoraria: true } },
  empresa: { select: { country: { select: { zonaHoraria: true } } } },
} as const;

interface Pais {
  zonaHoraria: string | null;
}

/** La de su país; si no lo ha dicho, la de siempre. */
export function zonaDeLaPersona(pais?: Pais | null): string {
  const zona = pais?.zonaHoraria;
  return zonaValida(zona) ? zona : ZONA_POR_DEFECTO;
}

/** Lo que se le cuenta al modelo, al final de sus instrucciones. */
export function queHoraEs(ahora: Date, zona: string): string {
  const hoy = diaEnZona(ahora, zona);
  return `

Ahora es ${ahoraLegible(hoy, minutosEnZona(ahora, zona))} para el usuario (huso horario ${zona}: es una zona horaria, no su ciudad).
Próximos días: ${proximosDias(hoy)}. Para «mañana» o «el viernes» usá estas fechas.`;
}

export function zonaDeLaSede(sede: {
  zonaHoraria: string | null;
  country: Pais | null;
  empresa: { country: Pais | null } | null;
}): string {
  const zona =
    sede.zonaHoraria ||
    sede.country?.zonaHoraria ||
    sede.empresa?.country?.zonaHoraria;
  return zonaValida(zona) ? zona : ZONA_POR_DEFECTO;
}

interface Cita {
  appointmentId?: unknown;
  horaInicio?: unknown;
}

/** Cuándo empieza, si la hora viene en UTC. */
function inicioEnUtc(cita: Cita | null): Date | null {
  const hora = cita?.horaInicio;
  if (typeof hora !== 'string' || !hora.endsWith('Z')) return null;
  const inicio = new Date(hora);
  return Number.isNaN(inicio.getTime()) ? null : inicio;
}

/** El resultado de «consultar_mis_citas», ya en JSON (compactarResultado). */
function leerCitas(contenido: string): { citas: Array<Cita | null> } | null {
  const leido = JSON.parse(contenido) as { citas?: unknown } | null;
  return Array.isArray(leido?.citas)
    ? (leido as { citas: Array<Cita | null> })
    : null;
}

/** Los ids de las citas que traen la hora en UTC. */
export function citasEnUtc(contenido: string): number[] {
  return (leerCitas(contenido)?.citas ?? [])
    .filter(inicioEnUtc)
    .map((c) => Number(c?.appointmentId))
    .filter((id) => Number.isInteger(id));
}

/** Esas citas, con el día y la hora de su sede. Las que el negocio no marcó
    como hechas siguen «pendientes» aunque ya pasaran: se dice. */
export function conHorasDeLaSede(
  contenido: string,
  zonas: Map<number, string>,
  ahora = new Date(),
): string {
  const leido = leerCitas(contenido);
  if (!leido) return contenido;
  const citas = leido.citas.map((cita) => {
    const inicio = inicioEnUtc(cita);
    if (!cita || !inicio) return cita;
    const zona = zonas.get(Number(cita.appointmentId)) ?? ZONA_POR_DEFECTO;
    const fecha = diaEnZona(inicio, zona);
    return {
      ...cita,
      horaInicio: undefined,
      fecha,
      dia: fechaLarga(fecha),
      hora: hhmm(minutosEnZona(inicio, zona)),
      ...(inicio < ahora && { pasada: true }),
    };
  });
  return JSON.stringify({ ...leido, citas });
}
