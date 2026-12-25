/* ============================================================
   Teléfonos en el asistente del negocio
   ------------------------------------------------------------
   El panel y la app guardan el teléfono tal cual se escribe: el
   mismo número puede estar como «+34 611 000 105», «611000105» o
   «0034611000105». Para no dar de alta dos veces a la misma
   persona ni perder a un cliente que ya existe, se comparan solo
   las cifras, con y sin el prefijo del país. Siempre el número
   entero: nunca por trozos.
============================================================ */

/** Cifras del número nacional de los prefijos que se conocen. */
const CIFRAS_NACIONALES: Readonly<Record<string, number>> = {
  /* España: 9 cifras (6xx xxx xxx, 9xx xxx xxx…) */
  '34': 9,
  /* Colombia: 10 cifras (3xx xxx xxxx, 60x xxx xxxx…) */
  '57': 10,
};

/** Cifras de un teléfono entero: ni menos de 7 ni más de 15 (E.164). */
const CIFRAS_MIN = 7;
const CIFRAS_MAX = 15;
/**
 * Escrito sin prefijo, con al menos estas cifras se busca también con el
 * de la empresa aunque no mida lo que mide un número de su país: hay
 * teléfonos guardados así («+34 600 100 4009», 10 cifras tras el 34).
 */
const CIFRAS_SIN_PREFIJO_MIN = 9;

/** «+34», «34» o «0034» → «34». Null si no hay un prefijo de 1 a 4 cifras. */
export function prefijoEnCifras(
  codigo: string | null | undefined,
): string | null {
  const cifras = (codigo ?? '').replace(/\D/g, '').replace(/^00/, '');
  return cifras.length >= 1 && cifras.length <= 4 ? cifras : null;
}

/**
 * Las formas, solo en cifras, en que puede estar guardado un teléfono
 * entero: con el prefijo del país (también con «00» delante) y sin él.
 * `prefijoEmpresa` es el del país de la empresa («34»): un número escrito
 * sin prefijo se busca también con él. Lista vacía si no es un teléfono
 * entero.
 */
export function formasEnCifras(
  texto: string,
  prefijoEmpresa: string | null,
): string[] {
  const limpio = texto.trim();
  let cifras = limpio.replace(/\D/g, '');
  const conPrefijo = limpio.startsWith('+') || cifras.startsWith('00');
  if (cifras.startsWith('00')) cifras = cifras.slice(2);
  if (cifras.length < CIFRAS_MIN || cifras.length > CIFRAS_MAX) return [];

  let internacional: string | null = null;
  let nacional: string | null = null;
  /* ¿Empieza por un prefijo conocido y el resto es un número de ese país? */
  const conocido = Object.entries(CIFRAS_NACIONALES).find(
    ([codigo, largo]) =>
      cifras.length === codigo.length + largo && cifras.startsWith(codigo),
  );
  if (conocido) {
    internacional = cifras;
    nacional = cifras.slice(conocido[0].length);
  } else if (conPrefijo) {
    internacional = cifras;
    /* El prefijo de la empresa, aunque no sepamos cuántas cifras tiene su país. */
    if (
      prefijoEmpresa &&
      cifras.startsWith(prefijoEmpresa) &&
      cifras.length - prefijoEmpresa.length >= CIFRAS_MIN
    ) {
      nacional = cifras.slice(prefijoEmpresa.length);
    }
  } else if (
    prefijoEmpresa &&
    cifras.startsWith(prefijoEmpresa) &&
    cifras.length - prefijoEmpresa.length >= CIFRAS_SIN_PREFIJO_MIN
  ) {
    /* El prefijo de la empresa sin «+» («34 600 100 4009»): también sin él. */
    internacional = cifras;
    nacional = cifras.slice(prefijoEmpresa.length);
  } else {
    nacional = cifras;
    const largo = prefijoEmpresa ? CIFRAS_NACIONALES[prefijoEmpresa] : null;
    if (
      prefijoEmpresa &&
      prefijoEmpresa.length + cifras.length <= CIFRAS_MAX &&
      (largo == null ||
        largo === cifras.length ||
        cifras.length >= CIFRAS_SIN_PREFIJO_MIN)
    ) {
      internacional = `${prefijoEmpresa}${cifras}`;
    }
  }

  const formas = new Set<string>([cifras]);
  if (nacional) formas.add(nacional);
  if (internacional) {
    formas.add(internacional);
    formas.add(`00${internacional}`);
  }
  return [...formas].filter(
    (f) => f.length >= CIFRAS_MIN && f.length <= CIFRAS_MAX + 2,
  );
}

/**
 * El teléfono como lo guarda el alta a mano del panel: tal cual se
 * escribió (sin espacios de más). Si así no cabe en la columna (20), sin
 * separadores. Null si no es un teléfono entero.
 */
export function telefonoParaGuardar(texto: string): string | null {
  const escrito = texto.trim().replace(/\s+/g, ' ');
  if (!/^\+?[\d\s().-]+$/.test(escrito)) return null;
  const cifras = escrito.replace(/\D/g, '');
  if (cifras.length < CIFRAS_MIN || cifras.length > CIFRAS_MAX) return null;
  if (escrito.length <= 20) return escrito;
  return `${escrito.startsWith('+') ? '+' : ''}${cifras}`;
}
