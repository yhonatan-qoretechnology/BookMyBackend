/* ============================================================
   ¿Pregunta por sus propias citas?
   ------------------------------------------------------------
   Si el mensaje pregunta claramente por SUS citas (cuándo es la
   próxima, cuáles tiene, cancelar o cambiar una), la primera
   llamada al modelo le obliga a usar mis_citas: así nunca contesta
   «no tienes citas» de memoria. Patrones en español y en inglés,
   sobre el texto en minúsculas y sin tildes. Ante la duda, no
   obliga a nada (el modelo sigue teniendo la regla en el prompt).
   «Reserva mi próxima cita» o «mi cita de siempre» piden reservar,
   no mirar sus citas: ahí no se obliga. «Llévame a mis reservas» u
   «open my bookings» piden ir a esa pantalla de la app (un botón),
   no la lista en el chat: tampoco, salvo que además pregunte algo
   de ellas o quiera cancelar o cambiar una.
============================================================ */
import { normalizarClave } from './horario';

const CITA = '(citas?|reservas?)';
const APPOINTMENT = '(appointments?|bookings?|reservations?)';

/** Señales claras: consultar, cancelar o cambiar las citas que ya tiene. */
const SUS_CITAS: RegExp[] = [
  /* español */
  new RegExp(`\\bmis\\s+(citas|reservas)\\b`),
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
  new RegExp(`\\bdo\\s+i\\s+have\\s+(\\w+\\s+)?${APPOINTMENT}\\b`),
  new RegExp(`\\b${APPOINTMENT}\\s+do\\s+i\\s+have\\b`),
  new RegExp(`\\bwhen\\s+(is|are|was)\\b.{0,20}\\b${APPOINTMENT}\\b`),
  new RegExp(
    `\\b(cancel\\w*|reschedul\\w*|postpon\\w*|move|change)\\b.{0,40}\\b${APPOINTMENT}\\b`,
  ),
  new RegExp(`\\b${APPOINTMENT}\\b.{0,40}\\b(cancel\\w*|reschedul\\w*)\\b`),
];

/**
 * «la próxima cita», «my next appointment», «mi cita»: solo si no está
 * pidiendo reservar («reserva mi próxima cita con Andrea»).
 */
const SU_PROXIMA_CITA: RegExp[] = [
  new RegExp(`\\b(proxima|proximas|siguiente|siguientes)\\s+${CITA}\\b`),
  new RegExp(`\\b(next|upcoming)\\s+${APPOINTMENT}\\b`),
  /\b(mi|my)\s+(cita|reserva|appointment|booking|reservation)\b/,
];
const QUIERE_RESERVAR =
  /\b(reservar\w*|reservam\w*|reserval[ao]s?|reservo|pedir|pideme|agendar\w*|agendam\w*|sacar|book|make|schedule)\b/;
/** «Mi cita de siempre», «the usual»: repetir lo de siempre es reservar. */
const LO_DE_SIEMPRE =
  /\b(de siempre|como siempre|the usual|my usual|as usual)\b/;

/** «Llévame a mis reservas», «take me to my bookings»: ir a la pantalla. */
const MIS =
  '(mis\\s+(citas|reservas)|my\\s+(appointments|bookings|reservations))';
const IR_A_LA_PANTALLA: RegExp[] = [
  new RegExp(
    `\\b(llevame|llevarme|lleva|abre|abreme|abrir|abrirme|ir|vamos|ve|vete|pasame|mandame|navega)\\b.{0,20}\\b${MIS}\\b`,
  ),
  new RegExp(`\\b(pantalla|seccion|pagina|apartado)\\s+(de\\s+)?${MIS}\\b`),
  new RegExp(`\\b(take|bring|send)\\s+me\\b.{0,15}\\b${MIS}\\b`),
  new RegExp(`\\b(open|go to|navigate to)\\s+(up\\s+)?${MIS}\\b`),
  new RegExp(`\\b${MIS}\\s+(screen|page|section|tab)\\b`),
];
/** …salvo que además pregunte algo de ellas o quiera cancelar o cambiar una. */
const PREGUNTA_O_CAMBIO =
  /\b(cuando|cual|cuales|cuantas|cuantos|que (citas|reservas)|tengo|a que hora|proxima|siguiente|cancel\w*|anul\w*|cambi\w*|mover|mueve\w*|aplaz\w*|when|what|which|how many|do i have|next|reschedul\w*|postpon\w*|move|change)\b/;

export function pideSusCitas(texto: string): boolean {
  const t = normalizarClave(texto).replace(/\s+/g, ' ');
  if (!t) return false;
  if (IR_A_LA_PANTALLA.some((r) => r.test(t)) && !PREGUNTA_O_CAMBIO.test(t)) {
    return false;
  }
  if (SUS_CITAS.some((r) => r.test(t))) return true;
  if (QUIERE_RESERVAR.test(t) || LO_DE_SIEMPRE.test(t)) return false;
  return SU_PROXIMA_CITA.some((r) => r.test(t));
}
