/* ============================================================
   Privacidad del asistente del negocio (panel)
   ------------------------------------------------------------
   Al modelo solo le llega el nombre del cliente y su contacto
   ENMASCARADO («…678», «a***@gmail.com»). Las contraseñas de las
   altas se generan aquí, fuertes y al azar, y no se enseñan, no
   se guardan en el chat y no salen en ningún registro.
============================================================ */
import { randomInt } from 'node:crypto';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_REGEX,
} from '../../auth/common/validators/password.decorator';
import { formasEnCifras } from './telefono-negocio';

/** Las cifras de un texto, sin nada más. */
export function soloDigitos(texto: string | null | undefined): string {
  return (texto ?? '').replace(/\D/g, '');
}

/** «…678»: solo las tres últimas cifras. Null si no hay un teléfono. */
export function enmascararTelefono(
  telefono: string | null | undefined,
): string | null {
  const cifras = soloDigitos(telefono);
  return cifras.length >= 4 ? `…${cifras.slice(-3)}` : null;
}

/** «a***@gmail.com»: la primera letra y el dominio. Null si no es un email. */
export function enmascararEmail(
  email: string | null | undefined,
): string | null {
  const e = (email ?? '').trim();
  const arroba = e.lastIndexOf('@');
  if (arroba < 1 || arroba === e.length - 1) return null;
  return `${e[0]}***${e.slice(arroba)}`;
}

/** El contacto que se enseña: teléfono y email enmascarados, los que haya. */
export function contactoEnmascarado(
  telefono: string | null | undefined,
  email: string | null | undefined,
): string | null {
  const partes = [enmascararTelefono(telefono), enmascararEmail(email)].filter(
    (p): p is string => !!p,
  );
  return partes.length ? partes.join(' · ') : null;
}

/** Un email entero (no un trozo): algo@dominio.tld, sin espacios. */
const EMAIL_COMPLETO = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;

/** El email en minúsculas si el texto es un email completo; si no, null. */
export function emailCompleto(texto: string | null | undefined): string | null {
  const e = (texto ?? '').trim().toLowerCase();
  return e.length <= 100 && EMAIL_COMPLETO.test(e) ? e : null;
}

/**
 * El teléfono tal como se guarda (sin espacios, guiones, puntos ni
 * paréntesis, con su «+» si lo lleva) si el texto es un teléfono
 * completo: solo signos de teléfono y de 7 a 15 cifras. Si no, null.
 */
export function telefonoCompleto(
  texto: string | null | undefined,
): string | null {
  const t = (texto ?? '').trim();
  if (!/^\+?[\d\s().-]+$/.test(t)) return null;
  const cifras = soloDigitos(t);
  if (cifras.length < 7 || cifras.length > 15) return null;
  return `${t.startsWith('+') ? '+' : ''}${cifras}`;
}

/**
 * Las formas en que puede estar guardado un teléfono completo: tal cual
 * lo escribió, sin separadores y solo las cifras. Todas enteras: nunca
 * una búsqueda parcial fuera de la cartera.
 */
export function formasDelTelefono(texto: string): string[] {
  const normal = telefonoCompleto(texto);
  if (!normal) return [];
  return [...new Set([texto.trim(), normal, soloDigitos(normal)])].filter(
    (f) => f.length > 0 && f.length <= 20,
  );
}

/* ── Contactos completos en el texto que lee el dueño ──────── */

/** Un teléfono o un email completos de un cliente que salió en la conversación. */
export interface ContactoConocido {
  telefono?: string | null;
  email?: string | null;
}

/** Prefijos de país que pueden ir delante sin «+» (los que conoce telefono-negocio). */
const PREFIJOS_SIN_MAS = ['34', '57'];

const paraPatron = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Lo que puede ir entre dos grupos de cifras de un mismo teléfono
 * escrito: de 1 a 3 espacios, puntos, guiones, rayas, barras o
 * paréntesis («611  000  105», «611 – 000 – 105», «611/000/105», «(611)
 * 000 105», «+57 (300) 123 4567»), o un salto de línea.
 */
const ENTRE_CIFRAS =
  /^(?:[ \t\u00A0\u2009\u202F.\-–—/()]{1,3}|[ \t\u00A0]*\n[ \t\u00A0]*)$/u;

/** Cómo se reconoce un teléfono conocido, en cifras. */
interface CifrasDeUnTelefono {
  /** todas sus formas enteras (con y sin prefijo, sin el «00») */
  enteras: Set<string>;
  /** el número sin prefijo (o lo que puede serlo, si no se sabe su país) */
  nacionales: Set<string>;
}

/**
 * Las cifras con que puede salir escrito un teléfono conocido. Si es de
 * un país que no se conoce («+44 7700 900123»), también el número entero
 * y lo que queda sin 1, 2 o 3 cifras de prefijo.
 */
function cifrasDelTelefono(
  telefono: string,
  prefijoEmpresa: string | null,
): CifrasDeUnTelefono | null {
  const formas = formasEnCifras(telefono, prefijoEmpresa);
  if (formas.length === 0) return null;
  const enteras = new Set(formas.map((f) => f.replace(/^00/, '')));
  /* El número sin prefijo: la forma más corta (todas acaban en él). */
  const nacional = [...enteras].reduce((a, b) => (b.length < a.length ? b : a));
  const nacionales = new Set([nacional]);
  const internacional = /^\s*(?:\+|00)/.test(telefono);
  if (internacional && nacional.length >= 10) {
    for (let k = 1; k <= 3; k++) {
      if (nacional.length - k >= 7) nacionales.add(nacional.slice(k));
    }
  }
  return { enteras, nacionales };
}

/**
 * ¿Son esas cifras (escritas como `escrito`) el teléfono? Enteras, o el
 * número sin prefijo con un prefijo de 1 a 4 cifras delante si lleva
 * «+» o «00», o si el prefijo es uno de los que se escriben sin «+» (34,
 * 57 o el de la empresa). Nunca un trozo: «1600431201» no es «600431201».
 */
function sonSusCifras(
  cifras: string,
  escrito: string,
  t: CifrasDeUnTelefono,
  prefijoEmpresa: string | null,
): boolean {
  const conDosCeros = cifras.startsWith('00');
  const sinCeros = conDosCeros ? cifras.slice(2) : cifras;
  if (sinCeros.length < 7) return false;
  if (t.enteras.has(sinCeros)) return true;
  const marcado = conDosCeros || escrito.includes('+');
  for (const nacional of t.nacionales) {
    if (sinCeros === nacional) return true;
    if (!sinCeros.endsWith(nacional)) continue;
    const prefijo = sinCeros.slice(0, sinCeros.length - nacional.length);
    if (prefijo.length < 1 || prefijo.length > 4) continue;
    if (
      marcado ||
      PREFIJOS_SIN_MAS.includes(prefijo) ||
      prefijo === prefijoEmpresa
    ) {
      return true;
    }
  }
  return false;
}

/**
 * El texto con los teléfonos conocidos enmascarados («…105»), mirando
 * las cifras: cada tramo de grupos de cifras unidos por separadores
 * (ENTRE_CIFRAS), de izquierda a derecha y el más largo primero, con el
 * «+» o el «(» de delante si son suyos.
 */
function sinTelefonos(
  texto: string,
  telefonos: CifrasDeUnTelefono[],
  prefijoEmpresa: string | null,
): string {
  if (telefonos.length === 0) return texto;
  const grupos = [...texto.matchAll(/\d+/g)].map((m) => ({
    inicio: m.index ?? 0,
    fin: (m.index ?? 0) + m[0].length,
    cifras: m[0],
  }));
  const cambios: Array<{ inicio: number; fin: number }> = [];
  let i = 0;
  while (i < grupos.length) {
    /* La cadena de grupos unidos que empieza en i. */
    let ultimo = i;
    while (
      ultimo + 1 < grupos.length &&
      ENTRE_CIFRAS.test(
        texto.slice(grupos[ultimo].fin, grupos[ultimo + 1].inicio),
      )
    ) {
      ultimo += 1;
    }
    let hallado = false;
    for (let j = ultimo; j >= i && !hallado; j--) {
      const cifras = grupos
        .slice(i, j + 1)
        .map((g) => g.cifras)
        .join('');
      if (cifras.length > 17) continue;
      let inicio = grupos[i].inicio;
      if (texto[inicio - 1] === '+') inicio -= 1;
      if (texto[inicio - 1] === '(') inicio -= 1;
      const fin = grupos[j].fin;
      let escrito = texto.slice(inicio, fin);
      /* El «(» de delante solo si su «)» va dentro: «(…105)» se queda. */
      if (
        escrito.startsWith('(') &&
        (escrito.match(/\(/g) ?? []).length >
          (escrito.match(/\)/g) ?? []).length
      ) {
        inicio += 1;
        escrito = escrito.slice(1);
      }
      if (
        telefonos.some((t) => sonSusCifras(cifras, escrito, t, prefijoEmpresa))
      ) {
        cambios.push({ inicio, fin });
        hallado = true;
        i = j + 1;
      }
    }
    if (!hallado) i += 1;
  }
  let t = texto;
  for (const c of cambios.reverse()) {
    const escrito = t.slice(c.inicio, c.fin);
    t = `${t.slice(0, c.inicio)}${enmascararTelefono(escrito) ?? escrito}${t.slice(c.fin)}`;
  }
  return t;
}

/** El patrón de un email conocido, sin mirar mayúsculas y nunca dentro de otro email. */
function patronDelEmail(email: string): RegExp | null {
  const e = emailCompleto(email);
  if (!e) return null;
  return new RegExp(
    String.raw`(?<![\w.+%-])${paraPatron(e)}(?![\w-]|\.[\w-])`,
    'gi',
  );
}

/**
 * El texto con los teléfonos y los emails COMPLETOS de los clientes que
 * salieron en la conversación enmascarados como en las tarjetas («…201»,
 * «i***@example.com»). El teléfono se reconoce por sus cifras: con o sin
 * espacios (también varios), puntos, guiones, barras, paréntesis o un
 * salto de línea, y con o sin el prefijo del país (también de países que
 * no se conocen: «+44 7700 900123»); el email, sin mirar mayúsculas.
 * Ningún otro número cambia (precios como 1.500.000, horas, fechas). Sus
 * datos se revisan en la tarjeta del alta, no en el texto.
 * `prefijoEmpresa`: el del país de la empresa («34»), si se sabe.
 */
export function sinContactosCompletos(
  texto: string,
  contactos: ReadonlyArray<ContactoConocido | null | undefined>,
  prefijoEmpresa: string | null = null,
): string {
  if (!texto) return texto;
  const emails = new Set<string>();
  const telefonos = new Set<string>();
  for (const c of contactos) {
    const e = emailCompleto(c?.email);
    if (e) emails.add(e);
    const t = telefonoCompleto(c?.telefono);
    if (t) telefonos.add(t);
  }
  let t = texto;
  for (const e of emails) {
    const patron = patronDelEmail(e);
    if (patron) t = t.replace(patron, (m) => enmascararEmail(m) ?? m);
  }
  const prefijo = prefijoEmpresa?.replace(/\D/g, '').replace(/^00/, '') || null;
  return sinTelefonos(
    t,
    [...telefonos]
      .map((tel) => cifrasDelTelefono(tel, prefijo))
      .filter((x): x is CifrasDeUnTelefono => !!x),
    prefijo,
  );
}

/** Un email escrito en un texto (lo de alrededor no cuenta). */
const EMAIL_EN_TEXTO =
  /[^\s@<>()[\]{}«»"“”'‘’,;:]+@[^\s@<>()[\]{}«»"“”'‘’,;:]+/gu;
/** Algo que puede ser un teléfono: cifras con espacios, puntos, guiones o paréntesis. */
const TELEFONO_EN_TEXTO =
  /(?<![\d\p{L}])(?:\+|00)?\(?\d[\d \t.\-()\u00A0]{5,}\d(?![\d\p{L}])/gu;
/** Lo de delante dice que es un teléfono («teléfono 611…», «tel: …», «móvil …»). */
const DICE_TELEFONO =
  /(?<!\p{L})(?:tel[eé]fono|tel|tlf|tfno|m[oó]vil|celular|cel|whatsapp|wasap|n[uú]mero|phone|mobile|cell|number)(?!\p{L})[^\d\n]{0,12}$/iu;
/** Un importe con puntos o comas de miles («1.500.000»). */
const IMPORTE = /^\d{1,3}(?:[.,]\d{3})+$/;
/** Una moneda justo detrás («25 €», «150000 COP»). */
const MONEDA = /^\s?(?:€|\$|eur|euros?|cop|pesos?|usd)(?!\p{L})/iu;
/** Lo de delante dice que NO es un teléfono: un documento, un pedido, un código. */
const NO_ES_TELEFONO =
  /(?<!\p{L})(?:c[eé]dula|cc|nit|dni|nie|nif|cif|rut|pasaporte|documento|pedido|factura|c[oó]digo|referencia|ref|cuenta|iban|tarjeta|ticket|expediente|matr[ií]cula|licencia|order|invoice|code|id|account|card|passport)(?!\p{L})[^\d\n]{0,20}$/iu;
/** Lo de delante dice que es el teléfono del negocio o el de quien escribe, no el de un cliente. */
const DEL_NEGOCIO =
  /(?<!\p{L})(?:(?:del|de la|de mi|de nuestr[oa])\s+(?:local|negocio|tienda|peluquer[ií]a|sal[oó]n|centro|empresa|oficina|sede|cl[ií]nica|estudio|barber[ií]a)|(?:mi|our|my)\s+(?:tel[eé]fono|m[oó]vil|n[uú]mero|whatsapp|celular|phone|number|mobile))(?!\p{L})[^\d\n]{0,25}$/iu;
/** Lo de delante habla de un cliente o de buscarlo («busca a la clienta …»). */
const DE_UN_CLIENTE =
  /(?<!\p{L})(?:busca\w*|encuentra\w*|clientes?|clientas?|contacto|ll[aá]ma\w*|search\w*|find|clients?|customers?|contact)(?!\p{L})[^\d\n]{0,30}$/iu;
/** Una fecha o una hora dentro («2026-12-23 10», «23/12»). */
const FECHA_DENTRO = /\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}/;
/** Una hora pegada detrás («…23 10:30», «10h»). */
const HORA_DETRAS = /^(?:[:h]\d|\s?(?:h|hrs?|am|pm)(?!\p{L}))/iu;

/**
 * ¿Tiene forma de móvil o de fijo de España (9 cifras que empiezan por 6,
 * 7, 8 o 9) o de Colombia (10 cifras que empiezan por 3 o por 60), con o
 * sin su prefijo?
 */
function conFormaDeTelefono(cifras: string): boolean {
  let n = cifras.replace(/^00/, '');
  if (n.length === 11 && n.startsWith('34')) n = n.slice(2);
  else if (n.length === 12 && n.startsWith('57')) n = n.slice(2);
  return /^[6-9]\d{8}$/.test(n) || /^(?:3\d{9}|60\d{8})$/.test(n);
}

/** Un email sin lo que lo rodea: «*ana@x.es*», «_ana@x.es_», «`ana@x.es`», «ana@x.es.» → «ana@x.es». */
function emailSinAdornos(crudo: string): string {
  let e = crudo.replace(/[.!?…]+$/u, '');
  const envuelto = /^([*_`~]+)(.+?)\1$/u.exec(e);
  if (envuelto) e = envuelto[2];
  return e.replace(/^[*`~]+|[*`~]+$/gu, '').replace(/[.!?…]+$/u, '');
}

/**
 * Los contactos completos que escribió alguien en un texto (el dueño en
 * su mensaje): los emails enteros (sin los asteriscos o las comillas de
 * alrededor) y los teléfonos que lo parecen de verdad: con prefijo
 * («+34…», «0034…»), con una palabra de teléfono delante («teléfono»,
 * «móvil», «phone»…) o con forma de móvil o fijo de España o de Colombia
 * (con puntos de miles, solo si habla de un cliente: «busca a la clienta
 * 611.000.105»). Nunca lo que va tras «cédula», «NIT», «pedido»,
 * «factura» o «código», el teléfono del local o el suyo, una fecha, una
 * hora, un precio ni una lista de horas.
 */
export function contactosEnElTexto(
  texto: string | null | undefined,
): ContactoConocido[] {
  const t = texto ?? '';
  const contactos: ContactoConocido[] = [];
  for (const m of t.matchAll(EMAIL_EN_TEXTO)) {
    const email = emailCompleto(emailSinAdornos(m[0]));
    if (email) contactos.push({ email });
  }
  for (const m of t.matchAll(TELEFONO_EN_TEXTO)) {
    const crudo = m[0];
    const cifras = soloDigitos(crudo);
    if (cifras.length < 7 || cifras.length > 15) continue;
    const inicio = m.index ?? 0;
    const delante = t.slice(Math.max(0, inicio - 40), inicio);
    const detras = t.slice(inicio + crudo.length);
    /* Con una moneda detrás nunca es un teléfono; tampoco un documento,
       el teléfono del local, una fecha o una hora. */
    if (MONEDA.test(detras)) continue;
    if (NO_ES_TELEFONO.test(delante) || DEL_NEGOCIO.test(delante)) continue;
    if (FECHA_DENTRO.test(crudo) || HORA_DETRAS.test(detras)) continue;
    const dicho = DICE_TELEFONO.test(delante);
    const conPrefijo = /^(?:\+|00)/.test(crudo);
    const conForma =
      conFormaDeTelefono(cifras) &&
      (!IMPORTE.test(crudo) || DE_UN_CLIENTE.test(delante));
    if (dicho || conPrefijo || conForma) contactos.push({ telefono: crudo });
  }
  return contactos;
}

/** Los argumentos de herramientas que llevan un contacto escrito por el dueño. */
const ARGUMENTOS_DE_CONTACTO = ['telefono', 'email', 'texto'];

/**
 * Los contactos completos que salieron en la conversación, para
 * sinContactosCompletos: los que escribió el dueño en sus mensajes, los de
 * las altas (la propuesta, al empezar y al acabar el turno) y los que el
 * modelo pasó a las herramientas (buscar_cliente, preparar_alta_cliente).
 */
export function contactosConocidosNegocio(p: {
  mensajes?: ReadonlyArray<string | null | undefined>;
  altas?: ReadonlyArray<ContactoConocido | null | undefined>;
  argumentos?: ReadonlyArray<Record<string, unknown> | null | undefined>;
}): ContactoConocido[] {
  const contactos: ContactoConocido[] = [];
  for (const m of p.mensajes ?? []) contactos.push(...contactosEnElTexto(m));
  for (const a of p.altas ?? []) {
    if (a) contactos.push({ telefono: a.telefono, email: a.email });
  }
  for (const args of p.argumentos ?? []) {
    for (const clave of ARGUMENTOS_DE_CONTACTO) {
      const v = args?.[clave];
      if (typeof v !== 'string') continue;
      const email = emailCompleto(v);
      const telefono = telefonoCompleto(v);
      if (email || telefono) contactos.push({ email, telefono });
    }
  }
  return contactos;
}

const MAYUSCULAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MINUSCULAS = 'abcdefghijkmnopqrstuvwxyz';
const CIFRAS = '23456789';
const SIMBOLOS = '!@#$%*?-_+=';

const unaDe = (letras: string) => letras[randomInt(letras.length)];

/**
 * Una contraseña aleatoria que cumple la política de Bookmy (mayúscula,
 * minúscula, cifra y símbolo; de 7 a 72 caracteres), con node:crypto.
 * Nadie la ve: el cliente entra con «¿Olvidaste tu contraseña?».
 */
export function contrasenaFuerte(largo = 20): string {
  const n = Math.min(Math.max(largo, 12), PASSWORD_MAX_LENGTH);
  const todas = MAYUSCULAS + MINUSCULAS + CIFRAS + SIMBOLOS;
  const letras = [
    unaDe(MAYUSCULAS),
    unaDe(MINUSCULAS),
    unaDe(CIFRAS),
    unaDe(SIMBOLOS),
  ];
  while (letras.length < n) letras.push(unaDe(todas));
  /* Fisher-Yates: las cuatro obligadas no van siempre delante. */
  for (let i = letras.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [letras[i], letras[j]] = [letras[j], letras[i]];
  }
  const contrasena = letras.join('');
  /* Nunca debería pasar; si pasa, otra (sin decir cuál salió). */
  return PASSWORD_REGEX.test(contrasena) ? contrasena : contrasenaFuerte(n);
}
