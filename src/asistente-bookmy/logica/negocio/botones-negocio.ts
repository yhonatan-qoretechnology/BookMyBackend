/* ============================================================
   Los botones de las tarjetas, como los enseña el panel
   ------------------------------------------------------------
   Los textos fijos nombran botones de las tarjetas («o pulsa
   Confirmar», «llevan Mover y Cancelar»). El panel los pone en
   el idioma de la cuenta, no en el de la conversación: escrito
   en inglés con la cuenta en español, el botón pone «Confirmar»
   (prueba en vivo del 23/12, V10, msg 3492: el texto decía
   «(or press Confirm)»). Vive aquí, sin nada del servidor, para
   que el filtro de lo que afirma el texto (afirmaciones-negocio)
   no tenga que cargar los textos fijos, como otra-hora-negocio.
============================================================ */
import { Idioma } from '../formato';

/**
 * El texto que les pone el panel en cada idioma (TarjetaAsistente.tsx y
 * sus diccionarios: asistente.confirmar, asistente.siCancelar,
 * asistenteNegocio.mover y asistente.cancelarCita).
 */
const BOTONES_DEL_PANEL = {
  confirmar: { es: 'Confirmar', en: 'Confirm' },
  siCancelar: { es: 'Sí, cancelar', en: 'Yes, cancel' },
  mover: { es: 'Mover', en: 'Move' },
  cancelar: { es: 'Cancelar', en: 'Cancel' },
} as const;

export type BotonDelPanelNegocio = keyof typeof BOTONES_DEL_PANEL;

/**
 * El nombre de un botón dentro de un texto en `idioma`, como lo enseña el
 * panel en `panel` (el idioma de la cuenta; sin él, el del texto). En el
 * mismo idioma, como siempre: a secas, salvo «Sí, cancelar» / "Yes,
 * cancel", entre comillas. En otro, entre las comillas del texto: (or
 * press "Confirmar"), (o pulsa «Confirm»).
 */
export function botonDelPanelNegocio(
  boton: BotonDelPanelNegocio,
  idioma: Idioma,
  panel: Idioma = idioma,
): string {
  const nombre = BOTONES_DEL_PANEL[boton][panel];
  if (panel === idioma && boton !== 'siCancelar') return nombre;
  return idioma === 'en' ? `"${nombre}"` : `«${nombre}»`;
}
