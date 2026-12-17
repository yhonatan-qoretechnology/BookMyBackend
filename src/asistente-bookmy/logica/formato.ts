/* ============================================================
   Cómo se escriben precios, fechas y distancias en el chat
============================================================ */
import { diaSemanaDeDia, diasEntre, hhmm } from './tiempo';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type Idioma = 'es' | 'en';

/** «miércoles» o «Wednesday» de una fecha YYYY-MM-DD. */
export function diaDeLaSemana(dia: string, idioma: Idioma = 'es'): string {
  return (idioma === 'en' ? DAYS : DIAS)[diaSemanaDeDia(dia)];
}

export function idiomaDe(valor: string | null | undefined): Idioma {
  return (valor ?? '').toLowerCase().startsWith('en') ? 'en' : 'es';
}

/* Palabras muy corrientes que solo son de un idioma (sin tildes). */
const PALABRAS_ES = new Set(
  'el la los las del de que y en un una unos unas por para con mi mis tu tus su sus es son esta estoy hay tengo quiero queria necesito puedes hola gracias si vale donde cuando cuanto como cual cerca hoy manana tarde noche pelo corte cita citas reserva reservar busca buscame al lo le se nos ya pero muy mas sin desde hasta otra otro'.split(
    ' ',
  ),
);
const PALABRAS_EN = new Set(
  'the an and of to in is are am my your i im ive you it its for with hi hello hey want would need please thanks thank book booking appointment appointments what when where which how can could near find yes today tomorrow evening at on this that next have get there some any time'.split(
    ' ',
  ),
);

/** Cuántas palabras de cada idioma tiene un texto. */
function contarIdiomas(texto: string | null | undefined): {
  es: number;
  en: number;
} {
  const palabras = (texto ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    .split(/[^a-z]+/)
    .filter(Boolean);
  let es = 0;
  let en = 0;
  for (const p of palabras) {
    if (PALABRAS_ES.has(p)) es += 1;
    if (PALABRAS_EN.has(p)) en += 1;
  }
  return { es, en };
}

/**
 * El idioma en que está escrito un texto, si se ve claro (español o
 * inglés); si no (un «ok», «Confirmar», un nombre), null.
 */
export function idiomaDelTexto(
  texto: string | null | undefined,
): Idioma | null {
  const { es, en } = contarIdiomas(texto);
  if (es > en) return 'es';
  if (en > es) return 'en';
  return null;
}

/**
 * Como idiomaDelTexto, pero solo si no hay duda: al menos dos palabras de
 * un idioma más que del otro («Can you find me a haircut?» sí; «yes»,
 * «Hola, can you?» no). Para cambiar el idioma de la conversación.
 */
export function idiomaClaro(texto: string | null | undefined): Idioma | null {
  const { es, en } = contarIdiomas(texto);
  if (es - en >= 2) return 'es';
  if (en - es >= 2) return 'en';
  return null;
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

/**
 * La distancia redondeada como se enseña, en metros: de 50 en 50 por
 * debajo de 1 km, de 100 en 100 hasta 10 km y luego de km en km. Con
 * ella se escribe y se ordena: así «350 m» nunca va detrás de «400 m».
 */
export function metrosMostrados(km: number): number {
  if (km < 1) return Math.max(50, Math.round((km * 1000) / 50) * 50);
  if (km >= 10) return Math.round(km) * 1000;
  return Math.round(km * 10) * 100;
}

/** "350 m", "2,4 km" ("2.4 km" en inglés), "15 km". */
export function distanciaLegible(km: number, idioma: Idioma = 'es'): string {
  const metros = metrosMostrados(km);
  if (km < 1) return `${metros} m`;
  if (km >= 10) return `${metros / 1000} km`;
  const texto = (metros / 1000).toFixed(1);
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
