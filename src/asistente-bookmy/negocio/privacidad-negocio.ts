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
