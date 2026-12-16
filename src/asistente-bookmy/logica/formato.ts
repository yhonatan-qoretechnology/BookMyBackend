/* ============================================================
   Cómo se escriben precios, fechas y distancias en el chat
============================================================ */
import { diaSemanaDeDia, diasEntre, hhmm } from './tiempo';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type Idioma = 'es' | 'en';

export function idiomaDe(valor: string | null | undefined): Idioma {
  return (valor ?? '').toLowerCase().startsWith('en') ? 'en' : 'es';
}

/**
 * 25 € · 33,50 € · 45.000 COP. Sin decimales cuando el importe es
 * redondo o la moneda no los usa (peso colombiano).
 */
export function formatearPrecio(importe: number, moneda = 'EUR', idioma: Idioma = 'es'): string {
  const codigo = (moneda || 'EUR').toUpperCase();
  const sinDecimales = codigo === 'COP' || Number.isInteger(Math.round(importe * 100) / 100);
  try {
    return new Intl.NumberFormat(idioma === 'en' ? 'en-GB' : codigo === 'COP' ? 'es-CO' : 'es-ES', {
      style: 'currency',
      currency: codigo,
      minimumFractionDigits: sinDecimales ? 0 : 2,
      maximumFractionDigits: codigo === 'COP' ? 0 : 2,
    }).format(importe);
  } catch {
    return `${sinDecimales ? Math.round(importe) : importe.toFixed(2)} ${codigo}`;
  }
}

/** "viernes 27 de noviembre" / "Friday 27 November" */
export function fechaLarga(dia: string, idioma: Idioma = 'es'): string {
  const [, mes, d] = dia.split('-').map(Number);
  const ds = diaSemanaDeDia(dia);
  return idioma === 'en' ? `${DAYS[ds]} ${d} ${MONTHS[mes - 1]}` : `${DIAS[ds]} ${d} de ${MESES[mes - 1]}`;
}

/** "hoy", "mañana", "el viernes 27" o la fecha larga si está lejos. */
export function fechaRelativa(dia: string, hoy: string, idioma: Idioma = 'es'): string {
  const diff = diasEntre(hoy, dia);
  const [, mes, d] = dia.split('-').map(Number);
  const ds = diaSemanaDeDia(dia);
  if (idioma === 'en') {
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    if (diff > 1 && diff < 7) return `${DAYS[ds]} ${d}`;
    return `${DAYS[ds]} ${d} ${MONTHS[mes - 1]}`;
  }
  if (diff === 0) return 'hoy';
  if (diff === 1) return 'mañana';
  if (diff > 1 && diff < 7) return `el ${DIAS[ds]} ${d}`;
  return `el ${DIAS[ds]} ${d} de ${MESES[mes - 1]}`;
}

/** "lunes 23 de noviembre de 2026, 15:30" */
export function ahoraLegible(dia: string, minutos: number, idioma: Idioma = 'es'): string {
  const anio = dia.slice(0, 4);
  return idioma === 'en'
    ? `${fechaLarga(dia, 'en')} ${anio}, ${hhmm(minutos)}`
    : `${fechaLarga(dia, 'es')} de ${anio}, ${hhmm(minutos)}`;
}

export function duracionLegible(minutos: number): string {
  if (minutos < 60) return `${minutos} min`;
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Distancia en km entre dos coordenadas (fórmula del haversine). */
export function distanciaKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** "350 m", "2,4 km" ("2.4 km" en inglés), "15 km". */
export function distanciaLegible(km: number, idioma: Idioma = 'es'): string {
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  if (km >= 10) return `${Math.round(km)} km`;
  const texto = km.toFixed(1);
  return `${idioma === 'en' ? texto : texto.replace('.', ',')} km`;
}

const ESTADOS_CITA: Record<string, { es: string; en: string }> = {
  PENDING: { es: 'Pendiente', en: 'Pending' },
  CONFIRMED: { es: 'Confirmada', en: 'Confirmed' },
  COMPLETED: { es: 'Completada', en: 'Completed' },
  CANCELLED: { es: 'Cancelada', en: 'Cancelled' },
  NO_SHOW: { es: 'No asistió', en: 'No-show' },
};

/** «Confirmada» / «Confirmed» en vez del enum CONFIRMED. */
export function estadoDeCita(estado: string, idioma: Idioma = 'es'): string {
  return ESTADOS_CITA[estado]?.[idioma] ?? estado;
}

/** Recorta un texto largo sin partir palabras. */
export function recortar(texto: string | null | undefined, max: number): string {
  const t = (texto ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const corte = t.slice(0, max);
  const espacio = corte.lastIndexOf(' ');
  return `${(espacio > max * 0.6 ? corte.slice(0, espacio) : corte).trim()}…`;
}

/** Quita markdown que se le escape al modelo: la app pinta texto plano. */
export function textoPlano(texto: string): string {
  return texto
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|$|[.,;:!?])/g, '$1$2')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
