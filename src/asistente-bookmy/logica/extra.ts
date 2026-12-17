/* ============================================================
   Qué extra proponer (o ninguno)
   ------------------------------------------------------------
   «Vende con sentido»: el extra tiene que salir de algo que se
   sepa del cliente o del negocio, nunca al azar.
     1. Lo pidió antes (y mejor si lo valoró con 4 o 5 ★).
     2. En este negocio se suele reservar junto al servicio.
     3. Es de la misma categoría (desempate flojo).
   Las señales se suman: una señal más nunca baja la nota ni deja
   fuera a un candidato que ya entraba. Entra si tiene una señal
   fuerte (historial, o reservado junto varias veces) o si es de
   la misma categoría.
   Y tiene que ser un extra de verdad: corto y no más caro que
   el servicio principal.
============================================================ */

export interface CandidatoExtra {
  servicioId: number;
  nombre: string;
  categoriaId: number | null;
  importe: number;
  duracion: number;
  moneda: string;
}

export interface SenalesExtra {
  principal: { servicioId: number; categoriaId: number | null; importe: number; duracion: number };
  /** servicioId → veces que el usuario lo ha pedido y su último día */
  historial: Map<number, { veces: number; ultimoDia: string }>;
  /** servicios que el usuario valoró con 4 o 5 estrellas */
  encantaron: Set<number>;
  /** servicioId → veces que se reservó el mismo día que el principal en esta sede */
  combinados: Map<number, number>;
}

export type MotivoExtra = 'historial' | 'combinado' | 'similar';

export interface ExtraElegido {
  candidato: CandidatoExtra;
  motivo: MotivoExtra;
  puntos: number;
  /** para el modelo: por qué se propone */
  detalle: string;
  leEncanto: boolean;
}

export const DURACION_MAXIMA_EXTRA = 60;

export function esExtraRazonable(c: CandidatoExtra, principal: SenalesExtra['principal']): boolean {
  if (c.servicioId === principal.servicioId) return false;
  if (c.duracion <= 0 || c.duracion > DURACION_MAXIMA_EXTRA) return false;
  if (principal.duracion > 0 && c.duracion > principal.duracion * 1.5) return false;
  if (principal.importe > 0 && c.importe > principal.importe * 1.2) return false;
  return true;
}

export function elegirExtra(candidatos: CandidatoExtra[], s: SenalesExtra): ExtraElegido | null {
  return ordenarExtras(candidatos, s)[0] ?? null;
}

/**
 * Todos los que entran, del mejor al peor (más puntos; a igualdad, el
 * más barato). Sirve para probar el siguiente si el mejor no cabe justo
 * después en la agenda.
 */
export function ordenarExtras(
  candidatos: CandidatoExtra[],
  s: SenalesExtra,
): ExtraElegido[] {
  const elegidos: ExtraElegido[] = [];
  for (const c of candidatos) {
    if (!esExtraRazonable(c, s.principal)) continue;

    const h = s.historial.get(c.servicioId);
    const leEncanto = s.encantaron.has(c.servicioId);
    const juntos = s.combinados.get(c.servicioId) ?? 0;
    const mismaCategoria =
      s.principal.categoriaId != null &&
      c.categoriaId === s.principal.categoriaId;

    const porHistorial = h
      ? 3 + Math.min(h.veces, 3) * 0.2 + (leEncanto ? 1 : 0)
      : 0;
    const porCombinado = juntos > 0 ? 2 * Math.min(1, juntos / 3) : 0;
    /* Sin una señal fuerte ni la misma categoría, no hay razón. */
    if (porHistorial + porCombinado < 1 && !mismaCategoria) continue;
    const puntos = porHistorial + porCombinado + (mismaCategoria ? 0.3 : 0);

    let motivo: MotivoExtra = 'similar';
    let detalle = 'Es de la misma categoría que el servicio elegido.';
    if (h) {
      motivo = 'historial';
      detalle = `Ya se lo ha hecho ${h.veces === 1 ? 'una vez' : `${h.veces} veces`} (la última, ${h.ultimoDia})${leEncanto ? ' y lo valoró muy bien' : ''}.`;
    } else if (porCombinado >= 1) {
      motivo = 'combinado';
      detalle = `En este negocio se reserva a menudo junto a este servicio (${juntos} veces en los últimos meses).`;
    } else if (juntos > 0) {
      detalle = `Es de la misma categoría y en este negocio se ha reservado junto a este servicio ${juntos === 1 ? 'una vez' : `${juntos} veces`}.`;
    }

    elegidos.push({ candidato: c, motivo, puntos, detalle, leEncanto });
  }
  /* sort es estable: a igualdad de todo, el primero de la lista. */
  return elegidos.sort((a, b) =>
    Math.abs(a.puntos - b.puntos) < 1e-9
      ? a.candidato.importe - b.candidato.importe
      : b.puntos - a.puntos,
  );
}

export function etiquetaExtra(motivo: MotivoExtra, idioma: 'es' | 'en' = 'es'): string {
  if (idioma === 'en') {
    return motivo === 'historial' ? 'Suggested from your history' : motivo === 'combinado' ? 'Often booked together' : 'You might like it';
  }
  return motivo === 'historial' ? 'Sugerencia según tu historial' : motivo === 'combinado' ? 'Se suele reservar junto' : 'Te puede interesar';
}
