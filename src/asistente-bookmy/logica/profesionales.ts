/* ============================================================
   ¿A qué profesional nombra un texto?
   ------------------------------------------------------------
   La persona escribe «con Katy Alvarez» o «con Katy» y el modelo
   a veces pasa otro profesional_id (el habitual, que es de otra
   sede). Aquí se mira, sin tildes ni mayúsculas, a quién de una
   lista nombra el mensaje: con su nombre entero o con su nombre
   de pila, si en la lista (y entre los otros que conoce el chat)
   nadie más se llama igual. En la duda, nadie: buscar_huecos
   fuerza con quien sale de aquí.
============================================================ */
import { normalizarClave } from './horario';

export interface ProfesionalDeLista {
  id: number;
  nombre: string;
}

/** Lo que el chat sabe además de la lista (ver profesionalesNombrados). */
export interface DelChat {
  /**
   * Profesionales que conoce el chat y no van en la lista (la habitual,
   * de otra sede): su nombre entero no nombra a nadie de la lista, y si
   * comparten nombre de pila con alguien de ella, ese nombre solo ya no
   * dice de quién es («con Paula» con la habitual Paula Flecha).
   */
  otros?: ProfesionalDeLista[];
  /**
   * El nombre de quien escribe: su nombre de pila solo cuenta con «con»,
   * «with» o «a» delante («Gracias, Laura» lo firma ella).
   */
  suNombre?: string | null;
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

/** Con esto delante, su propio nombre sí nombra a un profesional («con Laura»). */
const DELANTE_CLARO = new Set(['con', 'a', 'por', 'with', 'by']);
/**
 * El nombre de otra persona, no el de un profesional: un familiar o un
 * amigo («para mi hija Laura», «my friend Katy»), para quién es («para
 * Laura», «for Katy») o un saludo y una despedida («Hola Laura»,
 * «Gracias Laura»). Justo delante del nombre de pila.
 */
const OTRA_PERSONA_DELANTE = new Set([
  'para',
  'for',
  'hija',
  'hijo',
  'madre',
  'mama',
  'padre',
  'papa',
  'hermana',
  'hermano',
  'amiga',
  'amigo',
  'novia',
  'novio',
  'mujer',
  'esposa',
  'esposo',
  'marido',
  'pareja',
  'sobrina',
  'sobrino',
  'prima',
  'primo',
  'tia',
  'tio',
  'abuela',
  'abuelo',
  'nieta',
  'nieto',
  'suegra',
  'suegro',
  'cunada',
  'cunado',
  'nuera',
  'companera',
  'companero',
  'vecina',
  'vecino',
  'jefa',
  'jefe',
  'daughter',
  'son',
  'mother',
  'mom',
  'mum',
  'father',
  'dad',
  'sister',
  'brother',
  'friend',
  'girlfriend',
  'boyfriend',
  'wife',
  'husband',
  'partner',
  'niece',
  'nephew',
  'cousin',
  'aunt',
  'uncle',
  'grandma',
  'grandmother',
  'granddaughter',
  'colleague',
  'neighbour',
  'neighbor',
  'boss',
  ...['hola', 'buenas', 'hi', 'hello', 'hey', 'dear', 'querida', 'querido'],
  ...['gracias', 'saludos', 'besos', 'abrazos', 'thanks', 'cheers', 'regards', 'bye', 'adios', 'chao'],
]);
/** Una despedida al final del trozo de antes: el nombre solo de detrás la firma («Gracias, Laura»). */
const DESPEDIDA = new Set(['gracias', 'saludos', 'saludo', 'besos', 'abrazos', 'thanks', 'you', 'cheers', 'regards', 'bye', 'adios', 'chao']);
/**
 * Nombres de pila que también son palabras («con luz pulsada», «uñas en
 * rosa», «with grace»): en minúscula no nombran a nadie, ni con «con».
 */
const NOMBRE_QUE_ES_PALABRA = new Set([
  'luz',
  'rosa',
  'paz',
  'sol',
  'mar',
  'cruz',
  'flor',
  'pilar',
  'rocio',
  'nieves',
  'alba',
  'aurora',
  'blanca',
  'clara',
  'estrella',
  'esperanza',
  'gloria',
  'victoria',
  'reyes',
  'dolores',
  'soledad',
  'consuelo',
  'amparo',
  'mercedes',
  'angeles',
  'salud',
  'iris',
  'jade',
  'violeta',
  'margarita',
  'perla',
  'coral',
  'cielo',
  'grace',
  'joy',
  'hope',
  'faith',
  'rose',
  'ruby',
  'amber',
  'lily',
  'daisy',
  'violet',
  'pearl',
  'dawn',
  'honey',
  'crystal',
  'ivy',
  'holly',
  'olive',
  'hazel',
  'summer',
  'april',
  'june',
]);
/**
 * Una palabra con mayúscula detrás del nombre de pila que no es de su
 * nombre es otro apellido («con Paula Flecha» no es Paula Gomez); estas
 * no lo son: los días y los meses (en inglés van con mayúscula).
 */
const NO_ES_APELLIDO = new Set([
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]);
/**
 * Lo que ya pasó, delante del nombre en su trozo: habla de otra vez, no
 * de con quién quiere ir ahora («La última vez fui con Katy»).
 */
const PASADO = new Set([
  'fui',
  'fue',
  'fuimos',
  'fueron',
  'estuve',
  'estuvo',
  'estuvimos',
  'iba',
  'ibamos',
  'iban',
  'atendio',
  'atendieron',
  'hizo',
  'hicieron',
  'went',
  'used',
]);

/**
 * Dice que le vale cualquiera, que quiere a otra persona, que no quedó
 * contenta o que la que nombra no está: entonces no se le cambia el
 * profesional al modelo aunque nombre a alguien («con Katy o con quien
 * sea», «antes iba con Katy, ahora quiero probar con otra», «no me gustó
 * cómo me dejó las uñas», «Katy está de vacaciones, ¿quién más…?», «no
 * quiero repetir»). Sobre el texto sin tildes y en minúsculas.
 */
const LE_VALE_OTRO =
  /\b(cualquiera|quien sea|quienquiera|me da igual|da igual|me es igual|no importa quien|otra persona|otro profesional|otra profesional|otra chica|otro chico|con otr[oa]|alguien mas|alguien distint[oa]|alguien diferente|quien mas|quienes mas|anyone|anybody|whoever|who else|someone else|somebody else|another (person|professional|stylist|one)|with another|any (professional|stylist)|no me gusto|no me gustaron|no me convencio|no me convencieron|no quede content[oa]|no quede satisfech[oa]|didnt like|did not like|wasnt happy|was not happy|(esta|estara|estaba) de (vacaciones|baja)|is (on (holiday|vacation|leave)|away|off sick)|no (quiero|voy a|pienso) (repetir|volver)|no (repetiria|volveria)|nunca mas|never again)\b/;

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

/** Cómo se lee su nombre de pila suelto (ver nombraEnElTrozo). */
interface ReglasDelNombre {
  /** en la lista, y entre los otros que conoce el chat, nadie más se llama igual */
  dePilaUnico: boolean;
  /** es también el nombre de pila de quien escribe */
  esElSuyo: boolean;
}

/**
 * ¿Nombra el trozo a ese profesional? `antes` es la última palabra del
 * trozo de antes (para una firma: «Gracias, Laura»).
 */
function nombraEnElTrozo(
  trozo: Array<PalabraDelMensaje | null>,
  nombre: PalabraDelNombre[],
  reglas: ReglasDelNombre,
  antes: string | null,
): boolean {
  if (trozo.some((p) => p && NIEGA_EN_EL_TROZO.has(p.clave))) return false;
  const clave = (i: number) => trozo[i]?.clave ?? '';
  const descartado = (i: number) =>
    DESCARTA_DELANTE.has(clave(i - 1)) || DESCARTA_DELANTE.has(clave(i - 2));
  /* «La última vez fui con Katy»: habla de otra vez, no de ahora. */
  const yaPaso = (i: number) =>
    trozo.slice(0, i).some(
      (p, k) =>
        !!p &&
        (PASADO.has(p.clave) ||
          (p.clave === 'vez' && /^(ultima|otra)$/.test(clave(k - 1))) ||
          (p.clave === 'time' && clave(k - 1) === 'last')),
    );
  /* Otra persona: un familiar, para quién es, un saludo, o se presenta
     quien escribe («soy Laura», «my name is Laura», «I'm Laura»). */
  const deOtraPersona = (i: number) => {
    const d1 = clave(i - 1);
    const d2 = clave(i - 2);
    return (
      OTRA_PERSONA_DELANTE.has(d1) ||
      d1 === 'soy' ||
      d1 === 'llamo' ||
      d1 === 'im' ||
      (d1 === 'm' && d2 === 'i') ||
      ((d1 === 'es' || d1 === 'is' || d1 === 'am') &&
        (d2 === 'nombre' || d2 === 'name' || d2 === 'i' || d2 === 'this'))
    );
  };
  for (let i = 0; i < trozo.length; i++) {
    const p = trozo[i];
    if (!p || descartado(i) || yaPaso(i) || deOtraPersona(i)) continue;
    /* El nombre entero, palabra a palabra. */
    if (nombre.length > 1 && nombre.every((n, j) => encaja(trozo[i + j], n))) {
      return true;
    }
    /* Solo el nombre de pila: con mayúscula, o con «con», «with»… delante
       si no es también una palabra («con luz pulsada»). */
    const pila = nombre[0];
    if (
      !reglas.dePilaUnico ||
      !pila ||
      pila.abreviada ||
      pila.clave.length < 3 ||
      p.clave !== pila.clave
    ) {
      continue;
    }
    const delante = clave(i - 1);
    if (
      !p.mayuscula &&
      (!DELANTE_DEL_NOMBRE.has(delante) || NOMBRE_QUE_ES_PALABRA.has(p.clave))
    ) {
      continue;
    }
    /* Con otro apellido detrás es otra persona («con Paula Flecha» no es
       Paula Gomez, aunque sea la única Paula de la lista). */
    const detras = trozo[i + 1];
    if (
      detras &&
      detras.mayuscula &&
      detras.clave.length >= 2 &&
      !NO_ES_APELLIDO.has(detras.clave) &&
      !nombre.slice(1).some((n) => encaja(detras, n))
    ) {
      continue;
    }
    /* El nombre solo tras una despedida la firma («Gracias, Laura»). */
    const soloElNombre = trozo.every((x, k) => !x || k === i);
    if (soloElNombre && antes !== null && DESPEDIDA.has(antes)) continue;
    /* Su propio nombre, solo con «con», «with» o «a» delante. */
    if (reglas.esElSuyo && !DELANTE_CLARO.has(delante)) continue;
    return true;
  }
  return false;
}

/**
 * Los profesionales de la lista que nombra el texto, sin repetir: con su
 * nombre entero («Katy Alvarez», «katy álvarez») o con el de pila si en la
 * lista, y entre los otros que conoce el chat (`delChat.otros`), nadie más
 * se llama igual («con Katy»). No cuenta el que se niega o se descarta
 * («que no sea Katy», «cualquiera menos Katy», «sin Katy»), el de otra vez
 * («la última vez fui con Katy»), el de otra persona («para mi hija
 * Laura», «soy Laura», «Gracias, Laura»), el nombre de pila con otro
 * apellido detrás («con Paula Flecha» no es Paula Gomez), el nombre entero
 * de uno de los otros, ni lo que va en `quitar` (el nombre de la sede:
 * «Peluquería Lucía» no nombra a Lucía).
 */
export function profesionalesNombrados(
  texto: string | null | undefined,
  lista: ProfesionalDeLista[],
  quitar: string[] = [],
  delChat: DelChat = {},
): ProfesionalDeLista[] {
  if (!texto?.trim() || lista.length === 0) return [];
  const unicos = [...new Map(lista.map((p) => [p.id, p])).values()];
  const otros = (delChat.otros ?? []).filter(
    (o) => !!o?.nombre?.trim() && !unicos.some((u) => u.id === o.id),
  );
  const nombres = unicos.map((p) => palabrasDelNombre(p.nombre));
  const veces = new Map<string, number>();
  for (const n of [...nombres, ...otros.map((o) => palabrasDelNombre(o.nombre))]) {
    if (n[0]) veces.set(n[0].clave, (veces.get(n[0].clave) ?? 0) + 1);
  }
  /* El nombre entero de uno de los otros no nombra a nadie de la lista. */
  const trozos = trozosDelMensaje(texto, [
    ...quitar,
    ...otros
      .map((o) => o.nombre)
      .filter((n) => palabrasDelNombre(n).length > 1),
  ]);
  const suPila = palabrasDelNombre(delChat.suNombre ?? '')[0]?.clave ?? null;
  return unicos.filter((_, k) => {
    const nombre = nombres[k];
    if (nombre.length === 0) return false;
    const reglas: ReglasDelNombre = {
      dePilaUnico: veces.get(nombre[0].clave) === 1,
      esElSuyo: nombre[0].clave === suPila,
    };
    let antes: string | null = null;
    return trozos.some((trozo) => {
      if (nombraEnElTrozo(trozo, nombre, reglas, antes)) return true;
      const ultima = [...trozo].reverse().find((p) => p);
      if (ultima) antes = ultima.clave;
      return false;
    });
  });
}

/** El único profesional de la lista que nombra el texto (ver profesionalesNombrados), o null. */
export function profesionalNombrado(
  texto: string | null | undefined,
  lista: ProfesionalDeLista[],
  quitar: string[] = [],
  delChat: DelChat = {},
): ProfesionalDeLista | null {
  const nombrados = profesionalesNombrados(texto, lista, quitar, delChat);
  return nombrados.length === 1 ? nombrados[0] : null;
}

/**
 * Cómo puede salir cada nombre en un texto sin tildes ni mayúsculas: el
 * nombre entero («katy alvarez») y el de pila («katy»), cada forma con
 * los nombres a los que puede referirse (dos Lauras: «laura» es las dos).
 * Con tres palabras o más, también las dos primeras («maria jose» de
 * María José López Ruiz) y el de pila con cada apellido («maria lopez»).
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
    if (palabras.length > 2 && !pila.abreviada) {
      for (const otra of palabras.slice(1)) {
        if (!otra.abreviada) apunta(`${pila.clave} ${otra.clave}`, nombre);
      }
    }
  }
  return formas;
}
