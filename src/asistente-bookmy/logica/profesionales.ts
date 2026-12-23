/* ============================================================
   ¿A qué profesional nombra un texto?
   ------------------------------------------------------------
   La persona escribe «con Katy Alvarez» o «con Katy» y el modelo
   a veces pasa otro profesional_id (el habitual, que es de otra
   sede). Aquí se mira, sin tildes ni mayúsculas, a quién de una
   lista nombra el mensaje: con su nombre entero o con su nombre
   de pila, si en la lista nadie más se llama igual.
============================================================ */
import { normalizarClave } from './horario';

export interface ProfesionalDeLista {
  id: number;
  nombre: string;
}

/** Una palabra del nombre. Abreviada («D.», «Sa...») vale su principio. */
interface PalabraDelNombre {
  clave: string;
  abreviada: boolean;
}

/** Una palabra del mensaje, sin tildes ni mayúsculas (null si se quitó). */
interface PalabraDelMensaje {
  clave: string;
  mayuscula: boolean;
}

/** Las palabras de un nombre («Francesca D.» → francesca, d abreviada). */
export function palabrasDelNombre(nombre: string): PalabraDelNombre[] {
  return [...nombre.matchAll(/([\p{L}\p{N}]+)(\.+|…)?/gu)].map((m) => ({
    clave: normalizarClave(m[1]),
    abreviada: !!m[2],
  }));
}

/**
 * Lo que va justo delante de un nombre de pila que nombra a alguien:
 * «con Katy», «prefiero a Katy», «la agenda de Katy», «Katy y Andrea»,
 * «with Katy», «by Katy». Sin esto, el nombre de pila solo vale escrito
 * con mayúscula: «uñas color rosa» no nombra a Rosa.
 */
const DELANTE_DEL_NOMBRE = new Set([
  'con',
  'a',
  'por',
  'de',
  'y',
  'e',
  'o',
  'u',
  'with',
  'by',
  'and',
  'or',
]);
/** Esto en su trozo descarta a quien nombra («no con Katy», «Katy no», «not Katy»). */
const NIEGA_EN_EL_TROZO = new Set([
  'no',
  'ni',
  'tampoco',
  'nunca',
  'jamas',
  'not',
  'never',
  'dont',
  'doesnt',
]);
/** Esto justo delante también («menos Katy», «sin Katy», «anyone but Katy»). */
const DESCARTA_DELANTE = new Set([
  'menos',
  'salvo',
  'excepto',
  'sin',
  'quitando',
  'but',
  'except',
  'without',
  'excluding',
]);

/**
 * Dice que le vale cualquiera, o que quiere a otra persona: entonces no
 * se le cambia el profesional al modelo aunque nombre a alguien («con
 * Katy o con quien sea», «antes iba con Katy, ahora quiero probar con
 * otra»). Sobre el texto sin tildes y en minúsculas.
 */
const LE_VALE_OTRO =
  /\b(cualquiera|quien sea|quienquiera|me da igual|da igual|me es igual|no importa quien|otra persona|otro profesional|otra profesional|otra chica|otro chico|con otr[oa]|alguien mas|alguien distint[oa]|alguien diferente|anyone|anybody|whoever|someone else|somebody else|another (person|professional|stylist|one)|with another|any (professional|stylist))\b/;

/** ¿Le vale cualquier profesional, u otro distinto del que nombra? */
export function leValeOtroProfesional(texto: string | null | undefined): boolean {
  return LE_VALE_OTRO.test(normalizarClave(texto ?? ''));
}

/** Los trozos del mensaje (entre signos), cada uno con sus palabras. */
function trozosDelMensaje(
  texto: string,
  quitar: string[],
): Array<Array<PalabraDelMensaje | null>> {
  const fuera = quitar
    .map((q) => palabrasDelNombre(q).map((p) => p.clave))
    .filter((q) => q.length > 0);
  return texto.split(/[.,;:!?¿¡()\n"«»]+/).map((trozo) => {
    const palabras: Array<PalabraDelMensaje | null> = [
      ...trozo.matchAll(/[\p{L}\p{N}]+/gu),
    ].map((m) => ({
      clave: normalizarClave(m[0]),
      mayuscula: /^\p{Lu}/u.test(m[0]),
    }));
    /* El nombre del negocio no nombra a nadie: «Peluquería Lucía». */
    for (const q of fuera) {
      for (let i = 0; i + q.length <= palabras.length; i++) {
        if (q.every((c, j) => palabras[i + j]?.clave === c)) {
          for (let j = 0; j < q.length; j++) palabras[i + j] = null;
        }
      }
    }
    return palabras;
  });
}

const encaja = (p: PalabraDelMensaje | null, n: PalabraDelNombre) =>
  !!p && (p.clave === n.clave || (n.abreviada && p.clave.startsWith(n.clave)));

/** ¿Nombra el trozo a ese profesional? */
function nombraEnElTrozo(
  trozo: Array<PalabraDelMensaje | null>,
  nombre: PalabraDelNombre[],
  dePilaUnico: boolean,
): boolean {
  if (trozo.some((p) => p && NIEGA_EN_EL_TROZO.has(p.clave))) return false;
  const descartado = (i: number) =>
    DESCARTA_DELANTE.has(trozo[i - 1]?.clave ?? '') ||
    DESCARTA_DELANTE.has(trozo[i - 2]?.clave ?? '');
  for (let i = 0; i < trozo.length; i++) {
    const p = trozo[i];
    if (!p) continue;
    /* El nombre entero, palabra a palabra. */
    if (
      nombre.length > 1 &&
      nombre.every((n, j) => encaja(trozo[i + j], n)) &&
      !descartado(i)
    ) {
      return true;
    }
    /* Solo el nombre de pila: con «con», «with»… delante o con mayúscula. */
    const pila = nombre[0];
    if (
      dePilaUnico &&
      pila &&
      !pila.abreviada &&
      pila.clave.length >= 3 &&
      p.clave === pila.clave &&
      (p.mayuscula || DELANTE_DEL_NOMBRE.has(trozo[i - 1]?.clave ?? '')) &&
      !descartado(i)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Los profesionales de la lista que nombra el texto, sin repetir: con su
 * nombre entero («Katy Alvarez», «katy álvarez») o con el de pila si en la
 * lista nadie más se llama igual («con Katy»). No cuenta el que se niega
 * o se descarta («que no sea Katy», «cualquiera menos Katy», «sin Katy»)
 * ni el nombre de pila que va en `quitar` (el nombre de la sede:
 * «Peluquería Lucía» no nombra a Lucía).
 */
export function profesionalesNombrados(
  texto: string | null | undefined,
  lista: ProfesionalDeLista[],
  quitar: string[] = [],
): ProfesionalDeLista[] {
  if (!texto?.trim() || lista.length === 0) return [];
  const unicos = [...new Map(lista.map((p) => [p.id, p])).values()];
  const nombres = unicos.map((p) => palabrasDelNombre(p.nombre));
  const veces = new Map<string, number>();
  for (const n of nombres) {
    if (n[0]) veces.set(n[0].clave, (veces.get(n[0].clave) ?? 0) + 1);
  }
  const trozos = trozosDelMensaje(texto, quitar);
  return unicos.filter((_, k) => {
    const nombre = nombres[k];
    if (nombre.length === 0) return false;
    const dePilaUnico = veces.get(nombre[0].clave) === 1;
    return trozos.some((trozo) => nombraEnElTrozo(trozo, nombre, dePilaUnico));
  });
}

/** El único profesional de la lista que nombra el texto (ver profesionalesNombrados), o null. */
export function profesionalNombrado(
  texto: string | null | undefined,
  lista: ProfesionalDeLista[],
  quitar: string[] = [],
): ProfesionalDeLista | null {
  const nombrados = profesionalesNombrados(texto, lista, quitar);
  return nombrados.length === 1 ? nombrados[0] : null;
}

/**
 * Cómo puede salir cada nombre en un texto sin tildes ni mayúsculas: el
 * nombre entero («katy alvarez») y el de pila («katy»), cada forma con
 * los nombres a los que puede referirse (dos Lauras: «laura» es las dos).
 */
export function formasDeLosNombres(nombres: string[]): Map<string, string[]> {
  const formas = new Map<string, string[]>();
  const apunta = (forma: string, nombre: string) => {
    const lista = formas.get(forma) ?? [];
    if (!lista.includes(nombre)) lista.push(nombre);
    formas.set(forma, lista);
  };
  for (const nombre of new Set(nombres)) {
    const palabras = palabrasDelNombre(nombre);
    if (palabras.length === 0) continue;
    apunta(palabras.map((p) => p.clave).join(' '), nombre);
    const pila = palabras[0];
    if (palabras.length > 1 && !pila.abreviada && pila.clave.length >= 3) {
      apunta(pila.clave, nombre);
    }
  }
  return formas;
}
