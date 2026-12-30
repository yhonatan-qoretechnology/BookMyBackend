/* ============================================================
   El resultado de una herramienta, tal como lo reenvía la app
   ------------------------------------------------------------
   Cortar el texto por la mitad dejaba al modelo un JSON roto y
   sin saber que faltaba algo: negaba servicios que sí estaban.
   Aquí se quitan elementos enteros de la lista más larga y se
   le dice cuántos faltan.
============================================================ */

/** De un nombre, una dirección o una biografía no hace falta más. */
const LETRAS_POR_TEXTO = 500;

/** Lo que ocupa el aviso de lo que falta, con su clave. */
const LETRAS_DEL_AVISO = 150;

/** Las listas que se recortan, de la más larga a la más corta. La app manda
    una o dos: con las 60.000 que caben en una petición hecha a mano, el
    servidor se quedaba parado más de 20 segundos. */
const LISTAS_MAXIMO = 20;

const avisoDeLoQueFalta = (faltan: number) =>
  `Lista cortada: faltan ${faltan} que aquí no se ven. No digas que no existe algo que podría estar entre ellos.`;

/** Lo mismo, con cada texto recortado y sin medio emoji al final. */
function conTextosCortos(valor: unknown): unknown {
  if (typeof valor === 'string') {
    return valor.slice(0, LETRAS_POR_TEXTO).replace(/\p{Cs}/gu, '');
  }
  if (Array.isArray(valor)) return valor.map(conTextosCortos);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(
      Object.entries(valor).map(([k, v]) => [k, conTextosCortos(v)]),
    );
  }
  return valor;
}

/** Lo que significan los códigos de la app. A secas, el modelo contaba un «no»
    de la persona como «no se ha podido cancelar», y una cancelación que ha
    fallado como «sigue pendiente», sin saberlo. */
const QUE_SIGNIFICA = new Map([
  [
    'user_declined',
    'La persona ha dicho que no quiere: se queda como estaba, y la app ya se lo ha dicho. No ha fallado nada: no te disculpes, no digas que no has podido ni se lo vuelvas a preguntar. Dile en pocas palabras que lo dejas como está y sigue con lo demás que te haya pedido, si hay algo.',
  ],
  [
    'cancelar_cita execution_failed',
    'La petición ha fallado y no se sabe si se ha cancelado. Mira sus citas antes de decir cómo ha quedado.',
  ],
]);

/** El resultado, con lo que significa si es uno de esos códigos. */
export function explicarResultado(
  herramienta: string | undefined,
  contenido: string | null | undefined,
): string | null | undefined {
  const error = /^\{"error":"(\w+)"\}$/.exec(contenido ?? '')?.[1];
  const message =
    error &&
    (QUE_SIGNIFICA.get(error) ?? QUE_SIGNIFICA.get(`${herramienta} ${error}`));
  return message ? JSON.stringify({ error, message }) : contenido;
}

/** Siempre un JSON válido y nunca más de `maximo` letras. */
export function compactarResultado(
  contenido: string | null | undefined,
  maximo: number,
): string {
  let leido: unknown;
  try {
    leido = JSON.parse(contenido ?? '');
  } catch {
    leido = { resultado: contenido ?? '' }; // la app siempre manda JSON
  }
  const valor = conTextosCortos(leido);
  const entero = JSON.stringify(valor);
  if (entero.length <= maximo) return entero;

  const objeto = (
    valor && typeof valor === 'object' && !Array.isArray(valor)
      ? valor
      : { lista: valor }
  ) as Record<string, unknown>;
  const listas = Object.values(objeto)
    .filter((v): v is unknown[] => Array.isArray(v))
    .map((lista) => ({
      lista,
      letras: lista.map((x) => JSON.stringify(x).length + 1),
      total: 0,
    }));
  for (const l of listas) l.total = l.letras.reduce((a, b) => a + b, 0);
  listas.sort((a, b) => b.total - a.total).splice(LISTAS_MAXIMO);

  let sobran = entero.length + LETRAS_DEL_AVISO - maximo;
  let faltan = 0;
  while (sobran > 0) {
    const larga = listas.reduce<(typeof listas)[number] | null>(
      (a, b) => (b.lista.length && b.total > (a?.total ?? 0) ? b : a),
      null,
    );
    if (!larga) return JSON.stringify({ error: 'demasiado_largo' });
    const letras = larga.letras.pop() ?? 0;
    larga.lista.pop();
    larga.total -= letras;
    sobran -= letras;
    faltan += 1;
  }
  return JSON.stringify({ ...objeto, aviso: avisoDeLoQueFalta(faltan) });
}
