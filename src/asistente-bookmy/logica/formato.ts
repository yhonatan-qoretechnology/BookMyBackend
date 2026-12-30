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

/* Palabras muy corrientes que solo son de un idioma (sin tildes). Ni
   nombres de servicios en español (una respuesta en inglés los copia de
   la tarjeta) ni palabras que salen en nombres de negocios de aquí
   («Nails», «Barber Shop», «Free», «Open»). */
const PALABRAS_ES = new Set(
  [
    'el la los las del de que y en un una unos unas por para con mi mis tu tus su sus es son esta estoy hay tengo quiero queria necesito puedes hola gracias si vale donde cuando cuanto como cual cerca hoy manana tarde noche pelo corte cita citas reserva reservar busca buscame al lo le se nos ya pero muy mas sin desde hasta otra otro',
    'tambien porfa gustaria hacer hacen algo alguna alguno algun ninguna ninguno semana cancela cancelar cambia cambiar anade anademe anadir tienes tiene tienen puedo podria quisiera este eso esa ese aqui ahora luego despues antes mejor bien todo toda nada quien mismo misma hora horas dia dias te yo usted',
    'lunes martes miercoles jueves viernes sabado domingo',
  ]
    .join(' ')
    .split(' '),
);
const PALABRAS_EN = new Set(
  [
    'the an and of to in is are am my your i im ive you it its for with hi hello hey want would need please thanks thank book booking appointment appointments what when where which how can could near find yes today tomorrow evening at on this that next have get there some any time',
    'also add adding added cancel cancelled canceled cancellation reschedule change move available availability slot slots show tell give let know see help sure great perfect right just only too then than without from about after before other another more one do does did dont doesnt didnt cant cannot wont isnt not be will we our us they their was were been should might must got like love work works but or if so here all up out by',
    'morning afternoon tonight night noon day days hour week weekend monday tuesday wednesday thursday friday saturday sunday',
    'massage haircut manicure pedicure relaxing phone number address hours close closes closed price prices cost costs much many cheap cheapest nearest nearby closest dentist beard shave first second last later soon now',
  ]
    .join(' ')
    .split(' '),
);

/* Palabras corrientes del portugués que no se escriben igual en español
   ni en inglés. «Olá, quero marcar um corte de cabelo para amanhã» lleva
   «corte», «de» y «para», que lo harían español. Fuera las que el
   español escribe igual («queria», «marcar», «podemos», «tarde», «dia»,
   «sexta»), las del inglés («sim», «ate») y la de un correo («com»). */
const PALABRAS_PT = new Set(
  [
    'um uma umas uns nao voce voces eu meu minha meus minhas seu sua seus suas essa esse numa ao aos pra tambem obrigado obrigada desculpa desculpe senhor senhora tchau valeu',
    'quero gostaria gostava tenho temos tem posso pode podem poderia estou sou vou vem fazer faz',
    'amanha manha hoje ontem noite feira fim bom boa bem tudo muito muita muitos muitas isso isto onde quando quanto quanta quantos qual quais depois mesmo melhor certo perto longe',
    'cabelo cabeleireiro cabeleireira barbearia unhas sobrancelha sobrancelhas massagem depilacao escova limpeza marcacao agendamento atendimento disponivel disponiveis preco precos custa filho filha',
  ]
    .join(' ')
    .split(' '),
);

/* Palabras corrientes del francés, el italiano, el alemán y el
   neerlandés que no se escriben igual en español, inglés ni portugués:
   lo que delata otro idioma aunque lleve nombres de servicios o palabras
   como «de» o «un». Fuera las que el inglés también usa («pour», «est»). */
const PALABRAS_OTRAS = new Set(
  [
    'bonjour bonsoir je vous nous voudrais voudrait veux peux suis une avec demain matin soir aujourd hui merci beaucoup oui prendre plait rendez coupe cheveux coiffure coiffeur',
    'ciao vorrei prenotare taglio capelli domani oggi grazie buongiorno buonasera appuntamento sono della alle parrucchiere',
    'ich mochte morgen einen einem termin haarschnitt guten bitte danke und nicht heute buchen friseur frisur moglich',
    'ik wil graag afspraak een voor kapper knippen',
  ]
    .join(' ')
    .split(' '),
);

/** Las palabras de un texto, en minúscula y sin tildes. */
function palabrasDe(texto: string | null | undefined): string[] {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/** Cuántas palabras de cada idioma tiene un texto. */
function contarIdiomas(texto: string | null | undefined): {
  es: number;
  en: number;
} {
  let es = 0;
  let en = 0;
  for (const p of palabrasDe(texto)) {
    if (PALABRAS_ES.has(p)) es += 1;
    if (PALABRAS_EN.has(p)) en += 1;
  }
  return { es, en };
}

/**
 * ¿Está en portugués? Dos palabras o más que solo son del portugués
 * («Olá, quero marcar um corte amanhã»). Una sola no basta: un «um» en
 * inglés, un nombre.
 */
export function pareceEnPortugues(texto: string | null | undefined): boolean {
  return palabrasDe(texto).filter((p) => PALABRAS_PT.has(p)).length >= 2;
}

/**
 * ¿Está en francés, italiano, alemán o neerlandés? Dos palabras distintas
 * o más que solo son de esos idiomas («Je voudrais un rendez-vous»). Una
 * sola no basta: un «Merci», un «Ciao», el nombre de un salón.
 */
export function pareceDeOtroIdioma(texto: string | null | undefined): boolean {
  return (
    new Set(palabrasDe(texto).filter((p) => PALABRAS_OTRAS.has(p))).size >= 2
  );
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
 * «Hola, can you?» no). Para cambiar el idioma de la conversación. Lo
 * escrito en portugués, francés, italiano, alemán o neerlandés no es de
 * ninguno de los dos, aunque comparta palabras con el español («Je
 * voudrais un rendez-vous de coiffure» lleva «un» y «de»).
 */
export function idiomaClaro(texto: string | null | undefined): Idioma | null {
  if (pareceEnPortugues(texto) || pareceDeOtroIdioma(texto)) return null;
  const { es, en } = contarIdiomas(texto);
  if (es - en >= 2) return 'es';
  if (en - es >= 2) return 'en';
  return null;
}

/**
 * Lo que no se ve o rompe la línea: controles (saltos, tabuladores),
 * formato (bidi, ancho cero) y separadores de línea o de párrafo.
 */
export const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** En una línea, sin «» dentro y como mucho `max` caracteres (con «…»). */
export function enUnaLinea(valor: string, max: number): string {
  const limpio = valor
    .replace(INVISIBLE, ' ')
    .replace(/[«»]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
  const letras = [...limpio];
  return letras.length > max
    ? `${letras
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`
    : limpio;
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

/**
 * Los asteriscos de un contacto enmascarado («e***@x.es»): nunca son
 * marcas de negrita, aunque vaya en negrita o haya dos. Se guardan con
 * una marca (de uso privado) mientras se quita la negrita.
 */
const MASCARA = /([^\s*])\*\*\*(?=@)/g;
const MARCA_DE_MASCARA = /\uE010/g;
/** La negrita «**…**» en una línea, pegada a lo que sea («Total:**25 €**», «**Listo**✅»). */
const NEGRITA = /\*\*([^*\n]+?)\*\*/g;
/** La negrita que cruza un salto de línea («**Ana\nLópez**»), pegada a su texto. */
const NEGRITA_EN_DOS_LINEAS = /\*\*(?=\S)([^*\n]+\n[^*\n]+?)(?<=\S)\*\*/g;
/** Sin los espacios de dentro: «** Ana **» → «Ana». */
const sinEspaciosDentro = (_todo: string, dentro: string) =>
  dentro.replace(/^[ \t]+|[ \t]+$/g, '');

/** Quita markdown que se le escape al modelo: la app pinta texto plano. */
export function textoPlano(texto: string): string {
  return unirListas(
    texto
      .replace(MASCARA, '$1\uE010')
      .replace(NEGRITA, sinEspaciosDentro)
      .replace(NEGRITA_EN_DOS_LINEAS, sinEspaciosDentro)
      .replace(MARCA_DE_MASCARA, '***')
      .replace(/__(.+?)__/g, '$1')
      .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|$|[.,;:!?])/g, '$1$2')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^\s*[-*•]\s+/gm, '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  );
}

/* ── Listas en una frase ──────────────────────────────────── */

/** Mínimo de líneas seguidas para ser una lista. */
const MIN_LINEAS_LISTA = 3;
/** Más que esto ya no es una línea de lista. */
const MAX_LARGO_LINEA = 80;
const MAX_LINEAS_LISTA = 12;
/** Una dirección: esa lista se deja como está. */
const DIRECCION =
  /(^|\s)(calle|c\/|c\.|avda?\.?|avenida|plaza|pza\.?|paseo|carrera|cra\.?|carretera|ctra\.?|camino|ronda|v[ií]a|direcci[oó]n:?|address:?|street|st\.|road|rd\.|avenue|ave\.)(\s|$)/i;
/** «1. Corte», «2) Tinte»: la numeración se quita al unirlas. */
const NUMERADA = /^\d{1,2}[.)]\s+/;

/** ¿Es una línea de lista (corta, sin pregunta, sin dos puntos al final)? */
function esLineaDeLista(linea: string): boolean {
  const l = linea.trim();
  return (
    l.length > 0 &&
    l.length <= MAX_LARGO_LINEA &&
    !/[?!:]$/.test(l) &&
    !/[¿¡]/.test(l)
  );
}

/** ¿Lleva una coma fuera de los paréntesis («18 €, 30 min»)? */
function comaFuera(item: string): boolean {
  return item.replace(/\([^)]*\)/g, '').includes(',');
}

/** ¿Lleva su propia «y» («Confirmas y listo», «Color y mechas»)? */
const LLEVA_Y = /(^|\s)(y|e|and)(\s|$)/i;

/* Palabras que, al empezar una línea de la lista, van en minúscula dentro
   de la frase: artículos, pronombres y preposiciones, y los verbos de los
   pasos («Eliges el servicio» → «eliges el servicio»). Sin tildes. No hay
   nombres de servicios ni días: esos llevan la mayúscula de la ficha
   («Corte de pelo», «Lunes a Viernes»). Tampoco «I» ni «Mira» (un nombre). */
const PALABRAS_CORRIENTES = new Set(
  [
    'el la los las lo un una unos unas al del este esta estos estas ese esa esos esas mi mis tu tus su sus nuestro nuestra nuestros nuestras otro otra otros otras cada todo toda todos todas algun alguna algunos algunas',
    'yo te me se le les nos os usted ustedes a con de desde en entre hacia hasta para por sin sobre tras que si no cuando como donde o y pero solo tambien luego despues antes primero hay es son',
    'the a an this that these those my your his her its our their each every all some any another other you we he she it they me us them',
    'at on in for with from to by of and or but if when then also just only not no first next after before there here',
  ]
    .join(' ')
    .split(' '),
);
const VERBOS_CORRIENTES = new Set(
  [
    'eliges elige elegir escoges escoge escoger buscas busca buscar encuentras encuentra encontrar reservas reserva reservar confirmas confirma confirmar cancelas cancela cancelar cambias cambia cambiar mueves mueve mover',
    'recibes recibe recibir puedes puede tienes tiene vas va pagas paga pagar ves ver miras mirar consultas consulta consultar pides pide pedir preguntas pregunta preguntar llegas llega llegar vienes ven traes trae traer',
    'dime dices decir escribes escribe escribir tocas toca tocar pulsas pulsa pulsar abres abre abrir entras entra entrar seleccionas selecciona seleccionar indicas indica indicar anades anade anadir apuntas apunta apuntar',
    'gestionas gestiona gestionar revisas revisa revisar guardas guarda guardar recuerdas recuerda recordar comparas compara comparar',
    'choose pick select find search browse look book reserve confirm cancel change move reschedule check see view get receive pay tap click press open enter tell ask add manage come arrive bring call write type go use keep save compare review remember show send let make take wait',
  ]
    .join(' ')
    .split(' '),
);
/** Los pronombres que van pegados detrás del verbo («cambiarla», «dímelo»). */
const PRONOMBRE_DETRAS = /(me|te|se|nos|os|lo|la|los|las|le|les)$/;

/** ¿Es una palabra corriente (sin tildes, en minúscula)? */
function esPalabraCorriente(clave: string): boolean {
  if (PALABRAS_CORRIENTES.has(clave) || VERBOS_CORRIENTES.has(clave)) {
    return true;
  }
  /* El verbo con uno o dos pronombres detrás: «resérvamela» → «reserva».
     Solo verbos: «Lola» no es «lo» con «la». */
  let raiz = clave;
  for (let i = 0; i < 2; i += 1) {
    const sin = raiz.replace(PRONOMBRE_DETRAS, '');
    if (sin === raiz || sin.length < 2) return false;
    raiz = sin;
    if (VERBOS_CORRIENTES.has(raiz)) return true;
  }
  return false;
}

/**
 * La línea con la primera letra en minúscula si empieza por una palabra
 * corriente. No si va en mayúsculas («SPA») ni si la siguiente palabra
 * también lleva mayúscula: es un nombre («El Rincón de Ana», «Entre
 * Tijeras») o un título.
 */
function enMinuscula(item: string): string {
  const m = /^(\p{L}+)(?:[’']\p{L}+)?(\s+(\S))?/u.exec(item);
  if (!m) return item;
  const palabra = m[1];
  if (palabra.length > 1 && palabra === palabra.toUpperCase()) return item;
  const siguiente = m[3];
  if (siguiente && /\p{Lu}/u.test(siguiente)) return item;
  const clave = palabra
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  if (!esPalabraCorriente(clave)) return item;
  return `${item.charAt(0).toLowerCase()}${item.slice(1)}`;
}

/** Las líneas de una lista en una sola frase, como se diría hablando. */
function enUnaFrase(items: string[], y: string): string {
  const limpios = items.map((i) =>
    i
      .trim()
      .replace(NUMERADA, '')
      .replace(/[.;,]+$/, ''),
  );
  /* Si son frases, llevan comas dentro o su propia «y», una frase detrás
     de otra: «la hora y Confirmas y listo» se lee mal. */
  const sonFrases =
    items.some((i) => /\.$/.test(i.trim())) ||
    limpios.some(comaFuera) ||
    limpios.some((i) => LLEVA_Y.test(i));
  if (sonFrases) return limpios.map((i) => `${i}.`).join(' ');
  const enFrase = limpios.map(enMinuscula);
  return `${enFrase.slice(0, -1).join(', ')} ${y} ${enFrase[enFrase.length - 1]}.`;
}

/**
 * Junta en una frase las listas de 3 líneas o más que van detrás de dos
 * puntos («Los horarios son:\n09:00\n10:30\n12:00» → «Los horarios son:
 * 09:00, 10:30 y 12:00.»): la app pinta texto plano y el prompt pide
 * frases. No toca los párrafos normales (sin los dos puntos delante, o
 * con líneas largas, preguntas o exclamaciones) ni una lista con una
 * dirección dentro.
 */
export function unirListas(texto: string): string {
  if (!texto.includes('\n')) return texto;
  const y = idiomaDelTexto(texto) === 'en' ? 'and' : 'y';
  const lineas = texto.split('\n');
  const salida: string[] = [];
  let i = 0;
  while (i < lineas.length) {
    const intro = lineas[i];
    salida.push(intro);
    i += 1;
    if (!/:\s*$/.test(intro)) continue;
    /* La lista puede ir tras una línea en blanco. */
    let desde = i;
    if (desde < lineas.length && !lineas[desde].trim()) desde += 1;
    let hasta = desde;
    while (hasta < lineas.length && esLineaDeLista(lineas[hasta])) hasta += 1;
    const items = lineas.slice(desde, hasta);
    const numeradas = items.filter((l) => NUMERADA.test(l.trim())).length;
    if (
      items.length < MIN_LINEAS_LISTA ||
      items.length > MAX_LINEAS_LISTA ||
      items.some((l) => DIRECCION.test(l)) ||
      (numeradas > 0 && numeradas < items.length)
    ) {
      continue;
    }
    salida[salida.length - 1] = `${intro.trimEnd()} ${enUnaFrase(items, y)}`;
    i = hasta;
  }
  return salida.join('\n');
}
