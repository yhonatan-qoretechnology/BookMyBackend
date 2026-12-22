/* ============================================================
   Filtro de afirmaciones del asistente del negocio (panel)
   ------------------------------------------------------------
   Las respuestas al dueño hablan del cliente en tercera persona
   («Le he reservado a Ana…», «La cita de Ana queda cancelada»).
   Este filtro detecta lo que el texto da por hecho sin una
   tarjeta o una herramienta que lo respalde en ese turno. El de
   la app (logica/afirmaciones.ts) y su corpus no cambian.
============================================================ */

import { TarjetaNegocio } from '../../negocio/asistente-negocio.tipos';
import { TipoPropuestaNegocio } from './consentimiento-negocio';

/** Lo que de verdad pasó en el turno: lo único que el texto puede contar. */
export interface RespaldoNegocio {
  idioma: 'es' | 'en';
  /** hoy en la zona de la sede, AAAA-MM-DD */
  hoy: string;
  /** las tarjetas que lleva la respuesta */
  tarjetas: TarjetaNegocio[];
  /** las herramientas que se llamaron en el turno */
  herramientas: string[];
  /** la propuesta que espera su Confirmar, si hay */
  pendiente: {
    tipo: TipoPropuestaNegocio;
    clienteNombre: string | null;
  } | null;
  /** lo que se ejecutó en este turno, si algo */
  ejecutada: {
    tipo: TipoPropuestaNegocio;
    clienteNombre: string | null;
  } | null;
}

/** Lo que el texto da por hecho sin respaldo. */
export interface AfirmacionNegocio {
  tipo: string;
  /** la acción de la que habla, si se sabe */
  accion: TipoPropuestaNegocio | null;
}

/** La primera afirmación sin respaldo del texto, o null si no hay. */
export function afirmacionNegocioSinRespaldo(
  texto: string,
  r: RespaldoNegocio,
): AfirmacionNegocio | null {
  // STUB: lo implementa el motor del asistente del negocio. Por ahora no
  // detecta nada.
  void texto;
  void r;
  return null;
}

/**
 * Nota de sistema para que el modelo lo arregle en una llamada más.
 * Nunca le empuja a confirmar.
 */
export function notaDeRevisionNegocio(
  a: AfirmacionNegocio,
  texto: string,
  r: RespaldoNegocio,
): string {
  // STUB: una nota corta y genérica.
  void texto;
  void r;
  return `REVISIÓN DEL SISTEMA: tu respuesta da por hecho algo («${a.tipo}») que ninguna herramienta respalda en este turno. Reescríbela sin afirmarlo. No llames a confirmar en esta revisión.`;
}

/**
 * Texto fijo cuando, aun así, el texto afirma algo sin respaldo: nunca
 * dice que algo está hecho o preparado si no lo está.
 */
export function textoNegocioSinRespaldo(
  a: AfirmacionNegocio,
  r: RespaldoNegocio,
): string {
  // STUB: un texto seguro que no afirma nada.
  void a;
  return r.idioma === 'en'
    ? "So I don't tell you anything wrong, I'd rather check first. Tell me what you need and I'll look it up."
    : 'Para no decirte nada equivocado, prefiero comprobarlo antes. Dime qué necesitas y lo miro.';
}
