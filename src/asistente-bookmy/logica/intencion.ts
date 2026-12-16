/* ============================================================
   ¿Pregunta por sus propias citas?
   ------------------------------------------------------------
   Si el mensaje pregunta claramente por SUS citas (cuándo es la
   próxima, cuáles tiene, cancelar o cambiar una), la primera
   llamada al modelo le obliga a usar mis_citas: así nunca contesta
   «no tienes citas» de memoria. Patrones en español y en inglés,
   sobre el texto en minúsculas y sin tildes. Ante la duda, no
   obliga a nada (el modelo sigue teniendo la regla en el prompt).
============================================================ */
import { normalizarClave } from './horario';

const CITA = '(citas?|reservas?)';
const APPOINTMENT = '(appointments?|bookings?|reservations?)';

/** Señales claras: consultar, cancelar o cambiar las citas que ya tiene. */
const SUS_CITAS: RegExp[] = [
  /* español */
  new RegExp(`\\bmis\\s+(citas|reservas)\\b`),
  new RegExp(`\\b(proxima|proximas|siguiente|siguientes)\\s+${CITA}\\b`),
  new RegExp(`\\btengo\\s+(\\w+\\s+)?${CITA}\\b`),
  new RegExp(`\\b(que|cuales|cuantas)\\s+${CITA}\\s+(tengo|me quedan)\\b`),
  new RegExp(`\\bcuando\\s+(es|son|era|tengo)\\b.{0,20}\\b${CITA}\\b`),
  new RegExp(
    `\\b(cancel\\w*|anul\\w*|cambi\\w*|mover|mueve\\w*|aplaz\\w*|retras\\w*|adelant\\w*)\\b.{0,40}\\b${CITA}\\b`,
  ),
  new RegExp(
    `\\b${CITA}\\b.{0,40}\\b(cancelar\\w*|anular\\w*|cambiar\\w*|mover\\w*|aplazar\\w*)\\b`,
  ),
  /\bcancel\w*\s+(tambien\s+)?(la|las|esa|esta)\s+(de|del)\b/,
  /* inglés */
  new RegExp(`\\bmy\\s+(appointments|bookings|reservations)\\b`),
  new RegExp(`\\b(next|upcoming)\\s+${APPOINTMENT}\\b`),
  new RegExp(`\\bdo\\s+i\\s+have\\s+(\\w+\\s+)?${APPOINTMENT}\\b`),
  new RegExp(`\\b${APPOINTMENT}\\s+do\\s+i\\s+have\\b`),
  new RegExp(`\\bwhen\\s+(is|are|was)\\b.{0,20}\\b${APPOINTMENT}\\b`),
  new RegExp(
    `\\b(cancel\\w*|reschedul\\w*|postpon\\w*|move|change)\\b.{0,40}\\b${APPOINTMENT}\\b`,
  ),
  new RegExp(`\\b${APPOINTMENT}\\b.{0,40}\\b(cancel\\w*|reschedul\\w*)\\b`),
];

/** «mi cita», «my booking»: solo si no está pidiendo reservar. */
const MI_CITA = /\b(mi|my)\s+(cita|reserva|appointment|booking|reservation)\b/;
const QUIERE_RESERVAR =
  /\b(reservar\w*|reservame\w*|pedir|pideme|agendar\w*|agendame|sacar|book|make)\b/;

export function pideSusCitas(texto: string): boolean {
  const t = normalizarClave(texto).replace(/\s+/g, ' ');
  if (!t) return false;
  if (SUS_CITAS.some((r) => r.test(t))) return true;
  return MI_CITA.test(t) && !QUIERE_RESERVAR.test(t);
}
