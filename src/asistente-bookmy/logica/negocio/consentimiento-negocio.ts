/* ============================================================
   Consentimiento del asistente del negocio (panel)
   ------------------------------------------------------------
   Igual de estricto que el de la app, con una diferencia: el
   cliente de la propuesta forma parte de ella. «sí», «sí, para
   Ana» o «confírmalo» confirman; «sí, pero para Marta», «sí, a
   las 11», «ok, gracias», «no» o «espera» no. El corpus de la app
   no cambia.
============================================================ */

/** Las acciones del negocio que se ejecutan solo con un Confirmar. */
export type TipoPropuestaNegocio =
  | 'RESERVA'
  | 'CANCELACION'
  | 'CAMBIO'
  | 'ALTA_CLIENTE';

/** Lo que hace falta saber de la propuesta pendiente para leer un «sí». */
export interface PropuestaParaConsentimiento {
  tipo: TipoPropuestaNegocio;
  /** el cliente de la propuesta («sí, para Ana» lo nombra); null si no hay */
  clienteNombre: string | null;
}

/**
 * true si el mensaje es un «sí» claro a la propuesta pendiente y nada
 * más (puede nombrar a su cliente). Cualquier duda, cambio o petición
 * nueva da false: entonces no se ejecuta nada.
 */
export function esSoloUnSiNegocio(
  texto: string,
  p: PropuestaParaConsentimiento,
): boolean {
  // STUB: lo implementa el motor del asistente del negocio. Mientras
  // tanto ningún texto confirma (solo el botón), que es lo más seguro.
  void texto;
  void p;
  return false;
}
