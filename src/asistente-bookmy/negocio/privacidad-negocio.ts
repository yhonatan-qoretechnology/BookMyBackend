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

/** Lo que puede separar las cifras de un teléfono escrito: espacio, punto o guion. */
const SEPARADOR = String.raw`[ .\-\u00A0\u2009\u202F]?`;

/** Prefijos de país que pueden ir delante sin «+» (los que conoce telefono-negocio). */
const PREFIJOS_SIN_MAS = ['34', '57'];

const paraPatron = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * El patrón de un teléfono conocido tal como puede salir escrito: sus
 * cifras con o sin separadores entre ellas y, delante o no, el prefijo
 * del país («+34 », «0034», «34», «(+34)»). Nunca un trozo de otro número.
 */
function patronDelTelefono(
  telefono: string,
  prefijoEmpresa: string | null,
): RegExp | null {
  const formas = formasEnCifras(telefono, prefijoEmpresa);
  if (formas.length === 0) return null;
  /* El número sin prefijo: la forma más corta (todas acaban en él). */
  const nacional = formas.reduce((a, b) => (b.length < a.length ? b : a));
  const prefijos = new Set<string>(PREFIJOS_SIN_MAS);
  if (prefijoEmpresa) prefijos.add(prefijoEmpresa);
  for (const f of formas) {
    const p = f.slice(0, f.length - nacional.length).replace(/^00/, '');
    if (p && f.endsWith(nacional)) prefijos.add(p);
  }
  const cifras = [...nacional].join(SEPARADOR);
  const conocidos = [...prefijos].map(paraPatron).join('|');
  /* «+34», «0034», «34» o lo mismo entre paréntesis («(+34)»). */
  const codigo = String.raw`(?:(?:\+|00)${SEPARADOR}\d{1,4}|${conocidos})`;
  const prefijo = String.raw`(?:\(${codigo}\)|${codigo})${SEPARADOR}`;
  return new RegExp(String.raw`(?<![\d+])(?:${prefijo})?${cifras}(?!\d)`, 'gu');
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
 * «i***@example.com»). El teléfono se reconoce con o sin espacios, puntos,
 * guiones y prefijo del país; el email, sin mirar mayúsculas. Ningún otro
 * número cambia (precios como 1.500.000, horas, fechas). Sus datos se
 * revisan en la tarjeta del alta, no en el texto.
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
  for (const tel of telefonos) {
    const patron = patronDelTelefono(tel, prefijoEmpresa);
    if (patron) t = t.replace(patron, (m) => enmascararTelefono(m) ?? m);
  }
  return t;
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

/**
 * Los contactos completos que escribió alguien en un texto (el dueño en
 * su mensaje): los emails enteros y los teléfonos que lo parecen de
 * verdad: con prefijo («+34…», «0034…»), con una palabra de teléfono
 * delante («teléfono», «móvil», «phone»…) o de 9 cifras o más que no
 * son un importe. Así un precio, una fecha o una hora nunca cuentan.
 */
export function contactosEnElTexto(
  texto: string | null | undefined,
): ContactoConocido[] {
  const t = texto ?? '';
  const contactos: ContactoConocido[] = [];
  for (const m of t.matchAll(EMAIL_EN_TEXTO)) {
    const email = emailCompleto(m[0].replace(/[.!?…]+$/u, ''));
    if (email) contactos.push({ email });
  }
  for (const m of t.matchAll(TELEFONO_EN_TEXTO)) {
    const crudo = m[0];
    const cifras = soloDigitos(crudo);
    if (cifras.length < 7 || cifras.length > 15) continue;
    const inicio = m.index ?? 0;
    const delante = t.slice(Math.max(0, inicio - 30), inicio);
    const detras = t.slice(inicio + crudo.length);
    /* Con una moneda detrás nunca es un teléfono; con puntos de miles,
       solo si lo dice la palabra de delante («teléfono 600.431.201»). */
    if (MONEDA.test(detras)) continue;
    const dicho = DICE_TELEFONO.test(delante);
    const conPrefijo = /^(?:\+|00)/.test(crudo);
    if (dicho || (!IMPORTE.test(crudo) && (conPrefijo || cifras.length >= 9))) {
      contactos.push({ telefono: crudo });
    }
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
