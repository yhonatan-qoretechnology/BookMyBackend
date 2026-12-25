import { Injectable } from '@nestjs/common';
import { ClientState, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  distanciaKm,
  duracionLegible,
  formatearPrecio,
  Idioma,
  metrosMostrados,
  recortar,
} from '../logica/formato';
import { normalizarClave, resumenSemanal } from '../logica/horario';

type Traduccion = { language: string; name: string; description?: string | null };

/** El nombre en el idioma pedido; si no, en español; si no, el primero. */
export function traducir(traducciones: Traduccion[], idioma: Idioma): { nombre: string; descripcion: string | null } {
  const t =
    traducciones.find((x) => x.language?.toLowerCase().startsWith(idioma)) ??
    traducciones.find((x) => x.language?.toLowerCase().startsWith('es')) ??
    traducciones[0];
  return { nombre: t?.name ?? 'Servicio', descripcion: t?.description ?? null };
}

export interface Tarifa {
  importe: number;
  duracion: number;
  moneda: string;
}

/** Tarifa base (la más corta) y si hay varias. */
export function tarifaBase(precios: Array<{ amount: number; duration: number; currency: string | null }>, monedaPais: string): {
  base: Tarifa | null;
  todas: Tarifa[];
} {
  const todas = precios
    .filter((p) => p.duration > 0 && p.amount >= 0)
    .map((p) => ({ importe: p.amount, duracion: p.duration, moneda: (p.currency || monedaPais || 'EUR').toUpperCase() }))
    .sort((a, b) => a.duracion - b.duracion || a.importe - b.importe);
  return { base: todas[0] ?? null, todas };
}

/** Relación servicio-sede-profesional que de verdad se puede reservar. */
export const RELACION_RESERVABLE: Prisma.ServiceSedeProfesionalWhereInput = {
  profesionalId: { not: null },
  profesional: { is: { state: ClientState.enabled } },
  sede: { is: { empresa: { is: { bloqueada: false } } } },
};

/**
 * Sedes que ofrecen lo buscado que se leen como mucho en una búsqueda,
 * siempre en el mismo orden (por id): de ellas salen las más cercanas o
 * las mejor valoradas, no las primeras que devuelva la base de datos.
 */
export const MAX_SEDES_CANDIDATAS = 2000;
/** Sedes con las que se arman las opciones de una búsqueda. */
export const MAX_SEDES_OPCIONES = 12;
/**
 * Servicios que se leen de CADA una de esas sedes. Se leen sede a sede:
 * una sede con muchos servicios no deja fuera a la más cercana.
 */
export const MAX_SERVICIOS_POR_SEDE = 20;
/** Sedes que se leen para saber si el usuario nombró un negocio. */
export const MAX_SEDES_NOMBRADAS = 200;

interface LugarDeSede {
  nombre: string;
  direccion: string | null;
  provincia: string | null;
  municipio: string | null;
  localidad: string | null;
}

/**
 * ¿Está la sede en esa ciudad? Sin tildes ni mayúsculas en los dos lados
 * («malaga» encuentra «Málaga»), en municipio, localidad, provincia,
 * dirección o nombre.
 */
export function sedeEnCiudad(sede: LugarDeSede, ciudad: string): boolean {
  const buscada = normalizarClave(ciudad).replace(/\s+/g, ' ');
  if (!buscada) return true;
  return [
    sede.municipio,
    sede.localidad,
    sede.provincia,
    sede.direccion,
    sede.nombre,
  ].some(
    (valor) =>
      !!valor && normalizarClave(valor).replace(/\s+/g, ' ').includes(buscada),
  );
}

/** Palabras que no distinguen un negocio de otro. */
const PALABRAS_VACIAS = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'y',
  'en',
  'the',
  'of',
  'and',
  'sede',
  'negocio',
  'local',
  'sitio',
  'tienda',
  'shop',
]);

/**
 * Palabras de sector que la gente añade al nombre de un negocio («la
 * peluquería de María», «el spa de Marbella»): no lo distinguen. «Centro»
 * o «estudio» no están: forman parte de nombres («Demo Centro»).
 */
const PALABRAS_DE_SECTOR = new Set([
  'peluqueria',
  'peluquero',
  'peluquera',
  'barberia',
  'barbero',
  'barber',
  'barbershop',
  'salon',
  'spa',
  'clinica',
  'consulta',
  'veterinaria',
  'veterinario',
  'dentista',
  'gimnasio',
  'gym',
  'estetica',
  'belleza',
  'beauty',
  'unas',
  'manicura',
  'masajes',
  'fisioterapia',
  'hairdresser',
  'hairdressers',
  'salons',
  'clinic',
  'vet',
  'dentist',
  'nails',
]);

/**
 * El mismo tipo de negocio se dice con palabras distintas: «la peluquería
 * de Paco» es Barbería Paco y «el salón de María», Salón María Belleza.
 * Solo las que dicen qué negocio es: «spa», «uñas» o «manicura» también
 * son servicios («masajes relax» no es Spa Relax). Una palabra puede estar
 * en más de una familia.
 */
const FAMILIAS_DE_SECTOR: ReadonlyArray<ReadonlySet<string>> = [
  new Set([
    'peluqueria',
    'peluquero',
    'peluquera',
    'barberia',
    'barbero',
    'barber',
    'barbershop',
    'salon',
    'salons',
    'hairdresser',
    'hairdressers',
  ]),
  new Set(['estetica', 'belleza', 'beauty']),
  new Set(['clinica', 'clinic', 'dentista', 'dentist']),
  new Set(['clinica', 'clinic', 'veterinaria', 'veterinario', 'vet']),
  new Set(['gimnasio', 'gym']),
];

/** ¿Son del mismo sector («peluquería» y «barbería»)? */
const mismoSector = (a: string, b: string) =>
  a === b || FAMILIAS_DE_SECTOR.some((f) => f.has(a) && f.has(b));

/**
 * Palabras de sector que dicen qué negocio es, no qué servicio quiere: en
 * «corte de pelo en la peluquería Demo Playa» lo que pidió es el corte.
 * «Manicura», «spa» o «masajes» no están: también son servicios.
 */
const TIPOS_DE_NEGOCIO = new Set([
  'peluqueria',
  'peluquero',
  'peluquera',
  'barberia',
  'barbero',
  'barber',
  'barbershop',
  'salon',
  'salons',
  'hairdresser',
  'hairdressers',
  'clinica',
  'clinic',
  'dentista',
  'dentist',
  'veterinaria',
  'veterinario',
  'vet',
  'gimnasio',
  'gym',
  'estetica',
  'belleza',
  'beauty',
]);

/**
 * Nombres corrientes de un local. Un negocio que solo se distingue por uno
 * de ellos («Centro de Estética», «Barbería Centro») no se nombra con otra
 * palabra de su sector: «un centro de belleza» o «la peluquería del
 * centro» no son ellos.
 */
const LOCALES_CORRIENTES = new Set([
  'centro',
  'center',
  'centre',
  'estudio',
  'studio',
  'instituto',
  'gabinete',
  'espacio',
  'casa',
  'house',
  'taller',
  'academia',
  'escuela',
  'club',
  'lab',
]);

/**
 * Palabras que dicen a qué se dedica un negocio y no quién es: «dental» en
 * «Clínica Dental», «estética» en «Centro de Estética».
 */
const DE_OFICIO = new Set([
  'dental',
  'dentales',
  'odontologia',
  'estetica',
  'estetico',
  'belleza',
  'beauty',
  'capilar',
  'facial',
  'corporal',
  'bienestar',
  'wellness',
  'masaje',
  'masajes',
  'fisio',
  'fisioterapia',
  'podologia',
  'unas',
  'nails',
  'hair',
  'pelo',
  'depilacion',
  'laser',
  'tatuajes',
  'tattoo',
  'pestanas',
  'cejas',
  'lashes',
  'maquillaje',
  'makeup',
  'yoga',
  'pilates',
  'fitness',
]);

/** ¿Es una palabra corriente de un nombre (sector, oficio o local)? */
const esCorriente = (p: string) =>
  PALABRAS_DE_SECTOR.has(p) ||
  TIPOS_DE_NEGOCIO.has(p) ||
  LOCALES_CORRIENTES.has(p) ||
  DE_OFICIO.has(p);

const palabrasDe = (texto: string) =>
  normalizarClave(texto)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((p) => p.length >= 3 && !PALABRAS_VACIAS.has(p));

/**
 * Las palabras que distinguen un negocio en lo que dijo el usuario: sin
 * las de relleno, las de sector ni las de su ciudad (`lugar`: municipio,
 * localidad, provincia… de la sede).
 */
export function palabrasDistintivas(pedido: string, lugar = ''): string[] {
  const deLaCiudad = new Set(palabrasDe(lugar));
  return palabrasDe(pedido).filter(
    (p) => !PALABRAS_DE_SECTOR.has(p) && !deLaCiudad.has(p),
  );
}

/**
 * ¿El nombre que dijo el usuario es el de esta sede (o su empresa)? Cada
 * palabra que distingue («centro» en «Demo Centro») tiene que estar, sin
 * tildes ni mayúsculas («juan» vale por «Juanito»). No cuentan las
 * palabras de sector («peluquería», «spa»…) ni las de la ciudad de la
 * sede (`lugar`): «Estudio Aura Málaga» es Estudio Aura si está en Málaga.
 * Si solo dijo el sector y la ciudad («el spa de Marbella»), el sector
 * tiene que estar en el nombre: «Glow Spa» sí, «Barbería Paco» no.
 */
export function nombreEncaja(
  pedido: string,
  real: string,
  lugar = '',
): boolean {
  const delReal = palabrasDe(real);
  const esta = (p: string) =>
    delReal.some((r) => r.startsWith(p) || p.startsWith(r));
  const distintivas = palabrasDistintivas(pedido, lugar);
  if (distintivas.length > 0) return distintivas.every(esta);
  const sector = palabrasDe(pedido).filter((p) => PALABRAS_DE_SECTOR.has(p));
  return sector.length === 0 || sector.some(esta);
}

/**
 * Dónde está la sede, para no confundir su ciudad con su nombre:
 * municipio, localidad, provincia y lo último de la dirección (que suele
 * ser la ciudad: «C. Larios 4, Málaga»).
 */
export function lugarDeSede(sede: {
  municipio?: string | null;
  localidad?: string | null;
  provincia?: string | null;
  direccion?: string | null;
}): string {
  const partes = (sede.direccion ?? '').split(',');
  const ultimo = partes.length > 1 ? (partes.pop()?.trim() ?? '') : '';
  return [sede.municipio, sede.localidad, sede.provincia, ultimo]
    .filter(Boolean)
    .join(' ');
}

/** Una sede con lo que hace falta para saber si el usuario la nombró. */
export interface SedeConNombre {
  id: number;
  nombre: string;
  empresa: string | null;
  /** municipio, localidad, provincia… (lugarDeSede) */
  lugar: string;
}

/** ¿Es la misma palabra? «juan» vale por «juanito» (desde 4 letras). */
const mismaPalabra = (a: string, b: string) =>
  a === b ||
  (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));

/** Las que solo unen las palabras de un nombre («Clínica de la Piel»). */
const DE_UNION = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'y',
  'en',
  'the',
  'of',
  'and',
]);

/** Todas las palabras de un nombre, con su sector, su ciudad y «sede». */
const palabrasDelNombre = (nombre: string) =>
  normalizarClave(nombre)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((p) => p.length >= 3 && !DE_UNION.has(p));

/** ¿Dijo el sector `p` del nombre con otra palabra de su familia? */
const sectorDichoDeOtraForma = (p: string, todas: ReadonlySet<string>) =>
  PALABRAS_DE_SECTOR.has(p) &&
  [...todas].some(
    (t) => t !== p && PALABRAS_DE_SECTOR.has(t) && mismoSector(t, p),
  );

/**
 * ¿Nombró el usuario este nombre? Con dos o más palabras que lo distinguen
 * («Demo Playa»), tiene que decirlas todas. Con una sola («Sede prueba»,
 * «Spa Relax», «Demo Centro» en el barrio Centro, «Belle»), esa palabra
 * suele ser corriente («clase de prueba», «masaje relax», «belleza»): tiene
 * que decirla tal cual y, si el nombre tiene más, al menos otra («Sede
 * prueba», «spa relax»). Su sector vale dicho con otra palabra de la misma
 * familia («la peluquería de Paco» es Barbería Paco), salvo si lo que lo
 * distingue es un nombre corriente de local («centro»). `dichas`: las del
 * pedido que distinguen; `todas`: todas las del pedido.
 */
function nombraEsteNombre(
  nombre: string,
  suyas: string[],
  dichas: string[],
  todas: ReadonlySet<string>,
): boolean {
  if (suyas.length === 0) return false;
  if (suyas.length > 1) {
    return suyas.every((p) => dichas.some((d) => mismaPalabra(d, p)));
  }
  if (!todas.has(suyas[0])) return false;
  const delNombre = palabrasDelNombre(nombre);
  const deOtraForma = !LOCALES_CORRIENTES.has(suyas[0]);
  const dichasDelNombre = delNombre.filter(
    (p) => todas.has(p) || (deOtraForma && sectorDichoDeOtraForma(p, todas)),
  ).length;
  return dichasDelNombre >= Math.min(2, delNombre.length);
}

/**
 * Las sedes que el usuario nombró: dijo todas las palabras que distinguen
 * su nombre («demo» y «playa» en Demo Playa, «barbería paco» en Barbería
 * Paco) o las de su empresa (todas sus sedes: «Glow»). Un nombre con una
 * sola palabra que lo distinga pide decirla tal cual y con otra palabra
 * suya (nombraEsteNombre). Si varias encajan, se quedan las que dejan
 * menos palabras sin explicar: «Glow Marbella» es esa sede y no todas las
 * de Glow. Lo que sobra («corte de pelo» en «corte de pelo en Demo
 * Playa») es el servicio.
 */
export function sedesNombradas<T extends SedeConNombre>(
  pedido: string,
  sedes: T[],
): T[] {
  const puntuadas: Array<{ sede: T; sueltas: number; dichas: number }> = [];
  const todas = new Set(palabrasDelNombre(pedido));
  for (const s of sedes) {
    const dichas = palabrasDistintivas(pedido, s.lugar);
    const deSede = palabrasDistintivas(s.nombre, s.lugar);
    const deEmpresa = palabrasDistintivas(s.empresa ?? '', s.lugar);
    const nombrada =
      nombraEsteNombre(s.nombre, deSede, dichas, todas) ||
      nombraEsteNombre(s.empresa ?? '', deEmpresa, dichas, todas);
    if (!nombrada) continue;
    const suyas = [...deSede, ...deEmpresa];
    puntuadas.push({
      sede: s,
      sueltas: dichas.filter((d) => !suyas.some((p) => mismaPalabra(d, p)))
        .length,
      dichas: dichas.length,
    });
  }
  const minimo = Math.min(...puntuadas.map((p) => p.sueltas));
  return puntuadas.filter((p) => p.sueltas === minimo).map((p) => p.sede);
}

/** Lo que dice «uno cualquiera» de un tipo de negocio («una barbería»). */
const INDEFINIDOS = new Set([
  'un',
  'una',
  'unos',
  'unas',
  'algun',
  'alguna',
  'algunos',
  'algunas',
  'cualquier',
  'cualquiera',
  'otro',
  'otra',
  'otros',
  'otras',
  'an',
  'any',
  'some',
  'another',
]);
/** Lo que se pone delante de un tipo de negocio («la mejor barbería»). */
const VALORACIONES = new Set([
  'buen',
  'buena',
  'buenos',
  'buenas',
  'mejor',
  'mejores',
  'barato',
  'barata',
  'baratos',
  'baratas',
  'good',
  'best',
  'nice',
  'cheap',
  'great',
]);
/** Lo que pone una zona («barbería en el centro», «spa cerca de Málaga»). */
const DE_LUGAR = new Set([
  'en',
  'in',
  'at',
  'cerca',
  'near',
  'por',
  'around',
  'junto',
  'zona',
  'barrio',
  'area',
]);
/** Lo que va entre la zona y el sitio («en el», «cerca del»). */
const ARTICULOS = new Set([
  'el',
  'la',
  'los',
  'las',
  'lo',
  'the',
  'de',
  'del',
  'al',
  'a',
]);

/** Las palabras del nombre de una sede y de su empresa. */
const palabrasDeLaSede = (s: SedeConNombre) =>
  new Set(palabrasDelNombre(`${s.nombre} ${s.empresa ?? ''}`));

/** ¿Es `p` una palabra de ese nombre, o su sector dicho de otra forma? */
const esDelNombre = (p: string, suyas: ReadonlySet<string>) =>
  [...suyas].some(
    (n) =>
      mismaPalabra(n, p) ||
      (PALABRAS_DE_SECTOR.has(n) &&
        PALABRAS_DE_SECTOR.has(p) &&
        mismoSector(n, p)),
  );

/**
 * ¿Dijo el nombre como un tipo de negocio y no como ese negocio? «Busco
 * una barbería en el centro» (y existe Barbería Centro), «una clínica
 * dental» (Clínica Dental), «la mejor barbería», «barbería en el centro»:
 * busca ese tipo de negocio, y los demás no se pueden quedar fuera. «La
 * barbería de Paco» o «corte en Clínica Dental» sí son ese negocio.
 * Sin esas pistas, decide nombreCorriente.
 */
export function dichoComoTipo(
  pedido: string,
  nombradas: SedeConNombre[],
): boolean {
  const fichas = normalizarClave(pedido)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return nombradas.some((s) => {
    const suyas = palabrasDeLaSede(s);
    const primera = fichas.findIndex((f) => esDelNombre(f, suyas));
    if (primera < 0) return false;
    /* «una barbería», «una buena barbería», «la mejor barbería» */
    let antes = primera - 1;
    while (antes >= 0 && VALORACIONES.has(fichas[antes])) antes--;
    if (antes < primera - 1) return true;
    if (antes >= 0 && INDEFINIDOS.has(fichas[antes])) return true;
    /* «barbería en el centro»: el sector y, tras «en», lo que lo distingue */
    if (!PALABRAS_DE_SECTOR.has(fichas[primera])) return false;
    const distintivas = palabrasDistintivas(
      `${s.nombre} ${s.empresa ?? ''}`,
      s.lugar,
    );
    const otra = fichas.findIndex(
      (f, i) => i > primera && distintivas.some((d) => mismaPalabra(d, f)),
    );
    if (otra < 0) return false;
    const entre = fichas.slice(primera + 1, otra);
    return (
      entre.some((f) => DE_LUGAR.has(f)) &&
      entre.every((f) => DE_LUGAR.has(f) || ARTICULOS.has(f))
    );
  });
}

/**
 * ¿Lo que dijo de su nombre son solo palabras corrientes (de sector, de
 * oficio, de local o de su ciudad), y no lo escribió como un nombre
 * propio? «clínica dental» (y existe Clínica Dental), «centro de
 * estética», «barbería centro»: es un tipo de negocio. Así lo pasa el
 * modelo cuando el usuario busca «una clínica dental en Málaga» (texto
 * «clínica dental», ciudad «Málaga»). «Clínica Dental», con mayúsculas, o
 * con una palabra que distingue («Barbería Paco», «Demo Playa»), es ese
 * negocio.
 */
export function nombreCorriente(
  pedido: string,
  nombradas: SedeConNombre[],
): boolean {
  const fichas = pedido
    .split(/[^\p{L}\p{N}]+/u)
    .map((tal) => ({ tal, p: normalizarClave(tal) }))
    .filter(({ p }) => p.length >= 3 && !DE_UNION.has(p));
  return (
    nombradas.length > 0 &&
    nombradas.every((s) => {
      const suyas = palabrasDeLaSede(s);
      const deSuCiudad = new Set(palabrasDe(s.lugar));
      const dichas = fichas.filter(({ p }) => esDelNombre(p, suyas));
      return (
        dichas.length > 0 &&
        dichas.every(({ p }) => esCorriente(p) || deSuCiudad.has(p)) &&
        dichas.some(({ tal }) => !/^\p{Lu}/u.test(tal))
      );
    })
  );
}

/** ¿Lo dijo como un tipo de negocio? (dichoComoTipo o nombreCorriente) */
const comoUnTipo = (pedido: string, nombradas: SedeConNombre[]) =>
  dichoComoTipo(pedido, nombradas) || nombreCorriente(pedido, nombradas);

/**
 * El tipo de negocio que pidió («una barbería», «una clínica dental»): las
 * palabras de sector («barbería», que vale también por «peluquería» o
 * «salón», de su familia) y las de oficio («dental»).
 */
export interface TipoPedido {
  sectores: string[];
  oficios: string[];
}

export function tipoPedido(texto: string): TipoPedido {
  const dichas = palabrasDelNombre(texto);
  return {
    sectores: dichas.filter(
      (p) => PALABRAS_DE_SECTOR.has(p) || TIPOS_DE_NEGOCIO.has(p),
    ),
    oficios: dichas.filter((p) => DE_OFICIO.has(p)),
  };
}

/**
 * ¿Es de ese tipo? Por el nombre de la sede o de su empresa (su sector o
 * su oficio: «Barbería Juan», «Salón María Belleza», «Clínica Dental») o
 * por un servicio con su oficio («Limpieza dental» en Sonrisas Málaga).
 */
export function esDelTipo(
  tipo: TipoPedido,
  nombre: string,
  servicios: string[] = [],
): boolean {
  const conOficio = (p: string) => tipo.oficios.some((o) => mismaPalabra(o, p));
  return (
    palabrasDelNombre(nombre).some(
      (p) => tipo.sectores.some((s) => mismoSector(s, p)) || conOficio(p),
    ) || servicios.some((x) => palabrasDelNombre(x).some(conOficio))
  );
}

/**
 * Primero las de ese tipo, sin cambiar nada más: la ciudad pedida sigue
 * delante (como en ordenarSedes) y, dentro, el orden que traían.
 */
function primeroDelTipo<T extends { enCiudad: boolean }>(
  lista: T[],
  delTipo: (x: T) => boolean,
): T[] {
  return [...lista].sort(
    (a, b) =>
      Number(!a.enCiudad) - Number(!b.enCiudad) ||
      Number(!delTipo(a)) - Number(!delTipo(b)),
  );
}

/** El negocio que nombró, si nombró alguno (leerNegocio). */
export interface NegocioLeido<T> {
  /** sus sedes (ninguna si no nombró un negocio) */
  sedes: T[];
  /** lo dijo como un tipo de negocio (comoUnTipo): no es solo ese */
  comoTipo: boolean;
  /** la ciudad era parte del nombre («tinte» y «Demo Playa»): no ordena */
  enLaCiudad: boolean;
}

/**
 * El negocio que nombró: en el texto o, si el modelo lo puso ahí, en la
 * ciudad («tinte» y «Demo Playa») o entre los dos («Demo» y «Playa»). Con
 * el nombre en el texto, la ciudad sigue siendo la ciudad. Una ciudad de
 * verdad («Málaga», «Benalmádena») no nombra ningún negocio: una palabra
 * corriente sola no basta (nombraEsteNombre). Si entre los dos es un tipo
 * de negocio («barbería» y «centro»), la ciudad es la zona, aunque exista
 * Barbería Centro.
 */
export function leerNegocio<T extends SedeConNombre>(
  texto: string,
  ciudad: string | null,
  sedes: T[],
): NegocioLeido<T> {
  const enTexto = sedesNombradas(texto, sedes);
  if (enTexto.length > 0) {
    return {
      sedes: enTexto,
      comoTipo: comoUnTipo(texto, enTexto),
      enLaCiudad: false,
    };
  }
  const ninguno: NegocioLeido<T> = {
    sedes: [],
    comoTipo: false,
    enLaCiudad: false,
  };
  if (!ciudad) return ninguno;
  const enCiudad = sedesNombradas(ciudad, sedes);
  if (enCiudad.length > 0) {
    return {
      sedes: enCiudad,
      comoTipo: comoUnTipo(ciudad, enCiudad),
      enLaCiudad: true,
    };
  }
  const juntos = `${texto} ${ciudad}`;
  const enLosDos = sedesNombradas(juntos, sedes);
  if (enLosDos.length === 0) return ninguno;
  const comoTipo = comoUnTipo(juntos, enLosDos);
  return { sedes: enLosDos, comoTipo, enLaCiudad: !comoTipo };
}

/**
 * Palabras de la pregunta que no dicen qué servicio («¿qué servicios
 * tiene…?», «quiero una cita en…», «horario de…», «enséñame lo que
 * tiene…»).
 */
const RELLENO_DE_PREGUNTA = new Set([
  'que',
  'cual',
  'cuales',
  'servicio',
  'servicios',
  'tiene',
  'tienen',
  'tienes',
  'teneis',
  'hay',
  'ofrece',
  'ofrecen',
  'hace',
  'hacen',
  'hacer',
  'hacerme',
  'hacerse',
  'hago',
  'carta',
  'precio',
  'precios',
  'tarifa',
  'tarifas',
  'vale',
  'valen',
  'lista',
  'todo',
  'todos',
  'todas',
  'cita',
  'citas',
  'reservar',
  'reserva',
  'reservas',
  'hueco',
  'huecos',
  'turno',
  'turnos',
  'disponible',
  'disponibles',
  'disponibilidad',
  'libre',
  'libres',
  'opcion',
  'opciones',
  'quiero',
  'quisiera',
  'busco',
  'buscar',
  'pedir',
  'necesito',
  'puedo',
  'puedes',
  'podria',
  'podrias',
  'gustaria',
  'ver',
  'mira',
  'mirar',
  'saber',
  'dime',
  'ensename',
  'ensenar',
  'muestrame',
  'mostrar',
  'informacion',
  'info',
  'algo',
  'cosa',
  'cosas',
  'igual',
  'da',
  'me',
  'te',
  'se',
  'le',
  'lo',
  'nos',
  'mi',
  'mis',
  'tu',
  'tus',
  'su',
  'sus',
  'otro',
  'otra',
  'mas',
  'tambien',
  'este',
  'estos',
  'estas',
  'hola',
  'buenas',
  'oye',
  'favor',
  'porfa',
  'gracias',
  /* «una buena clínica dental»: buena no es parte del servicio */
  'buen',
  'buena',
  'buenos',
  'persona',
  'personas',
  'gente',
  'mejor',
  'mejores',
  'barato',
  'barata',
  'baratos',
  'baratas',
  'economico',
  'economica',
  'horario',
  'horarios',
  'abre',
  'abren',
  'abrir',
  'abierto',
  'abierta',
  'cierra',
  'cierran',
  'cerrado',
  'direccion',
  'ubicacion',
  'llegar',
  'telefono',
  'resenas',
  'opiniones',
  'valoracion',
  'sede',
  'es',
  'son',
  'esta',
  'estan',
  'cuando',
  'donde',
  'como',
  'cuanto',
  'cuanta',
  'cuesta',
  'cuestan',
  'what',
  'which',
  'service',
  'services',
  'do',
  'does',
  'did',
  'have',
  'has',
  'get',
  'offer',
  'offers',
  'list',
  'price',
  'prices',
  'menu',
  'all',
  'appointment',
  'appointments',
  'book',
  'booking',
  'want',
  'need',
  'like',
  'can',
  'could',
  'would',
  'show',
  'tell',
  'see',
  'something',
  'anything',
  'my',
  'your',
  'you',
  'please',
  'person',
  'people',
  'best',
  'cheap',
  'cheapest',
  'good',
  'nice',
  'great',
  'thanks',
  'hi',
  'hello',
  'also',
  'more',
  'available',
  'availability',
  'slot',
  'slots',
  'option',
  'options',
  'hours',
  'opening',
  'open',
  'closed',
  'address',
  'phone',
  'reviews',
  'is',
  'are',
  'there',
  'when',
  'where',
  'how',
  'much',
  'cost',
  'costs',
]);
/**
 * Cuándo, no qué servicio: días, meses, momentos y horas dichas con
 * palabras («el viernes», «pasado mañana», «a las cinco», «next Friday»).
 */
const PALABRAS_DE_CUANDO = new Set([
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
  /* en plural: «los sábados» */
  'sabados',
  'domingos',
  'mondays',
  'tuesdays',
  'wednesdays',
  'thursdays',
  'fridays',
  'saturdays',
  'sundays',
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'setiembre',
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
  'hoy',
  'manana',
  'mananas',
  'pasado',
  'ayer',
  'semana',
  'semanas',
  'finde',
  'fin',
  'mes',
  'dia',
  'dias',
  'fecha',
  'proximo',
  'proxima',
  'siguiente',
  'viene',
  'ahora',
  'luego',
  'pronto',
  'temprano',
  'antes',
  'despues',
  'mediodia',
  'madrugada',
  'medianoche',
  'tarde',
  'tardes',
  'noche',
  'noches',
  'hora',
  'horas',
  'minuto',
  'minutos',
  'min',
  'mins',
  'today',
  'tomorrow',
  'tonight',
  'yesterday',
  'week',
  'weeks',
  'weekend',
  'month',
  'day',
  'days',
  'date',
  'next',
  'this',
  'coming',
  'now',
  'later',
  'soon',
  'before',
  'after',
  'morning',
  'afternoon',
  'evening',
  'night',
  'noon',
  'midday',
  'am',
  'pm',
  'oclock',
  'hour',
  'hours',
  'minute',
  'minutes',
  'dos',
  'tres',
  'cuatro',
  'cinco',
  'seis',
  'siete',
  'ocho',
  'nueve',
  'diez',
  'once',
  'doce',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
]);
/** Una hora, una fecha o un número: «10», «17:00», «10h», «5pm», «21/12», «1º». */
const HORA_O_FECHA =
  /^\d{1,4}(?:[:.,/h-]\d{1,4}){0,2}(?:h|hs|hrs|am|pm|st|nd|rd|th|º|ª)?$/i;
/** Lo que une el servicio y el negocio («corte de pelo en Demo Playa»). */
const CONECTORES = new Set([
  'en',
  'de',
  'del',
  'al',
  'la',
  'el',
  'los',
  'las',
  'y',
  'o',
  'con',
  'sin',
  'para',
  'por',
  'sobre',
  'hacia',
  'eso',
  'cerca',
  'desde',
  'hasta',
  'entre',
  'at',
  'in',
  'on',
  'to',
  'by',
  'near',
  'around',
  'about',
  'the',
  'of',
  'from',
  'for',
  'and',
  'or',
  'with',
  'un',
  'una',
  'unos',
  'unas',
  'a',
  'an',
]);

/** Una palabra sin los signos de alrededor («¿Tiene» → «Tiene», «5?» → «5»). */
const sinSignos = (p: string) =>
  p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** Una palabra para compararla: sin tildes, mayúsculas ni signos. */
const clave = (p: string) => normalizarClave(p).replace(/[^\p{L}\p{N}]+/gu, '');

/** ¿Es un conector? Con su eñe: «uñas» no es «unas». */
const esConector = (p: string) => CONECTORES.has(p.toLowerCase());

/** ¿Puede ser parte del nombre de un servicio? Un conector, la pregunta o cuándo, no. */
const esPalabraDeServicio = (p: string) =>
  !esConector(p) &&
  !RELLENO_DE_PREGUNTA.has(clave(p)) &&
  !PALABRAS_DE_CUANDO.has(clave(p));

/**
 * Lo que pidió sin el nombre de los negocios nombrados, su ciudad, su
 * sector («peluquería» si es Barbería Paco), las palabras de la pregunta
 * ni cuándo («el viernes», «a las 5», «el 21», «next Friday»): el servicio
 * («corte de pelo»), o '' si solo dijo el negocio («horario de Demo
 * Playa», «quiero una cita en Demo Playa el viernes»). Lo que se quita
 * parte la frase: de «manicura en Demo Playa a las 10» quedan «manicura
 * en» y «a las», y sin sus conectores, «manicura».
 */
export function servicioSinNegocio(
  pedido: string,
  nombradas: SedeConNombre[],
): string {
  const fichas = pedido.split(/\s+/).map(sinSignos).filter(Boolean);
  const claves = fichas.map(clave);
  const dichas = new Set(claves);
  const delNegocio = new Set(
    nombradas.flatMap((s) =>
      palabrasDe(`${s.nombre} ${s.empresa ?? ''} ${s.lugar}`),
    ),
  );
  /* Su sector dicho con otra palabra («la peluquería de Paco»). */
  for (const s of nombradas) {
    const sector = [...palabrasDeLaSede(s)].filter((p) =>
      PALABRAS_DE_SECTOR.has(p),
    );
    for (const c of dichas) {
      if (
        PALABRAS_DE_SECTOR.has(c) &&
        sector.some((p) => !dichas.has(p) && mismoSector(c, p))
      ) {
        delNegocio.add(c);
      }
    }
  }
  const cuando = fichas.map(
    (f, i) => PALABRAS_DE_CUANDO.has(claves[i]) || HORA_O_FECHA.test(f),
  );
  for (let i = 0; i < claves.length; i++) {
    /* «a primera hora», «a última hora» */
    if (
      /^(primera|ultima|primer|ultimo)$/.test(claves[i]) &&
      /^horas?$/.test(claves[i + 1] ?? '')
    ) {
      cuando[i] = true;
    }
    /* «lo antes posible», «lo más pronto posible» */
    if (claves[i] === 'posible' && cuando[i - 1]) cuando[i] = true;
    /* «as soon as possible» */
    if (claves.slice(i, i + 4).join(' ') === 'as soon as possible') {
      cuando.fill(true, i, i + 4);
    }
  }
  /* «a las cinco y media», «a las 5 en punto» */
  for (let i = 2; i < claves.length; i++) {
    const tras = claves[i - 1];
    if (
      cuando[i - 2] &&
      (((tras === 'y' || tras === 'menos') &&
        (claves[i] === 'media' || claves[i] === 'cuarto')) ||
        (tras === 'en' && claves[i] === 'punto'))
    ) {
      cuando[i] = true;
    }
  }
  const fuera = claves.map(
    (c, i) =>
      !c ||
      cuando[i] ||
      RELLENO_DE_PREGUNTA.has(c) ||
      TIPOS_DE_NEGOCIO.has(c) ||
      [...delNegocio].some((n) => mismaPalabra(n, c)),
  );
  const trozos: string[][] = [[]];
  fichas.forEach((f, i) => {
    if (fuera[i]) trozos.push([]);
    else trozos[trozos.length - 1].push(f);
  });
  const servicio = trozos
    .map((t) => {
      let desde = 0;
      let hasta = t.length;
      while (desde < hasta && esConector(t[desde])) desde++;
      while (hasta > desde && esConector(t[hasta - 1])) hasta--;
      return t.slice(desde, hasta).join(' ');
    })
    .filter(Boolean)
    .join(' ');
  /* Sin ninguna palabra de verdad («a las 5», «ok»), no pidió un servicio. */
  return /\p{L}{3}/u.test(servicio) ? servicio : '';
}

/**
 * Lo que pidió, para buscarlo palabra a palabra: las de 4 letras o más y,
 * si acaban en «s», también sin ella («manicuras» → «manicura», «colores»
 * → «color»). Sin las que nunca son un servicio («para», «busco», «tarde»).
 */
export function palabrasSueltas(servicio: string): string[] {
  const sueltas = new Set<string>();
  for (const p of servicio.split(/\s+/).map(sinSignos)) {
    if (p.length < 4 || !esPalabraDeServicio(p)) continue;
    sueltas.add(p);
    if (/s$/i.test(p) && p.length >= 5) sueltas.add(p.slice(0, -1));
    if (/es$/i.test(p) && p.length >= 6) sueltas.add(p.slice(0, -2));
  }
  return [...sueltas];
}

/** ¿La misma palabra, con o sin la «s» o «es» del plural («masaje», «masajes»)? */
const conOSinPlural = (a: string, b: string) =>
  a === b || a === `${b}s` || b === `${a}s` || a === `${b}es` || b === `${a}es`;

/**
 * ¿Lo que pidió es el nombre de esta categoría? Cada palabra que dice qué
 * servicio (sin «una», «busco», «barata» ni cuándo) tiene que estar en
 * él, sin tildes y con o sin plural: «peluquería» y «una peluquería» son
 * Peluquería, y «masajes», Masajes corporales; «peluquería canina» no es
 * Peluquería.
 */
function esDeLaCategoria(pedido: string, categoria: string): boolean {
  const suyas = palabrasDelNombre(categoria);
  const dichas = pedido
    .split(/\s+/)
    .map(sinSignos)
    .filter((p) => p && esPalabraDeServicio(p) && !HORA_O_FECHA.test(p))
    .map(clave);
  return (
    dichas.length > 0 &&
    dichas.every((d) => suyas.some((s) => conOSinPlural(d, s)))
  );
}

/**
 * Las `maximo` opciones de la tarjeta, con todas las sedes que quepan: se
 * eligen de una en una por sede (primero las de `primero`) y se enseñan en
 * el orden que traían. Así una empresa con varias sedes (Bookmy Free Demo:
 * Demo Centro y Demo Playa) no llena la tarjeta con la primera.
 */
export function repartirPorSede<T extends { sedeId: number }>(
  opciones: T[],
  maximo: number,
  primero: number[] = [],
): T[] {
  const porSede = new Map<number, number[]>();
  opciones.forEach((o, i) => {
    porSede.set(o.sedeId, [...(porSede.get(o.sedeId) ?? []), i]);
  });
  const sedes = [...porSede.keys()].sort(
    (a, b) => Number(primero.includes(b)) - Number(primero.includes(a)),
  );
  const elegidas = new Set<number>();
  const tope = Math.min(maximo, opciones.length);
  for (let vuelta = 0; elegidas.size < tope; vuelta++) {
    for (const sede of sedes) {
      const i = porSede.get(sede)?.[vuelta];
      if (i !== undefined && elegidas.size < tope) elegidas.add(i);
    }
  }
  return opciones.filter((_, i) => elegidas.has(i));
}

/** Las `n` primeras sin dejar fuera a las de `fijas` (que entran en su orden). */
function primerasCon<T extends { id: number }>(
  lista: T[],
  fijas: ReadonlySet<number>,
  n: number,
): T[] {
  const dentro = lista.slice(0, n);
  for (const s of lista.slice(n)) {
    if (!fijas.has(s.id)) continue;
    const sobra = dentro.map((x) => fijas.has(x.id)).lastIndexOf(false);
    if (sobra < 0) break;
    dentro.splice(sobra, 1);
    dentro.push(s);
  }
  return dentro;
}

export interface SedeOrdenable {
  id: number;
  distanciaKm: number | null;
  enCiudad: boolean;
  valoracion?: number | null;
}

/**
 * Orden de las sedes de una búsqueda.
 *  · Con la ubicación del usuario, la ciudad es una preferencia: primero
 *    las de esa ciudad, por cercanía, y luego las demás, por cercanía.
 *  · Sin ubicación, la ciudad filtra: solo las de esa ciudad, por
 *    valoración.
 * Desempata el id: la misma búsqueda da siempre lo mismo.
 */
export function ordenarSedes<T extends SedeOrdenable>(
  sedes: T[],
  conUbicacion: boolean,
): T[] {
  const lista = conUbicacion ? [...sedes] : sedes.filter((s) => s.enCiudad);
  return lista.sort((a, b) => {
    if (a.enCiudad !== b.enCiudad) return a.enCiudad ? -1 : 1;
    if (conUbicacion) {
      if (
        a.distanciaKm != null &&
        b.distanciaKm != null &&
        a.distanciaKm !== b.distanciaKm
      ) {
        return a.distanciaKm - b.distanciaKm;
      }
      if (a.distanciaKm != null && b.distanciaKm == null) return -1;
      if (a.distanciaKm == null && b.distanciaKm != null) return 1;
    }
    return (b.valoracion ?? 0) - (a.valoracion ?? 0) || a.id - b.id;
  });
}

export interface OpcionBuscada {
  sedeId: number;
  sede: string;
  empresa: string | null;
  direccion: string | null;
  ciudad: string | null;
  /** está en la ciudad pedida (true si no se pidió ninguna) */
  enCiudad: boolean;
  distanciaKm: number | null;
  imagen: string | null;
  valoracion: number | null;
  servicioId: number;
  servicio: string;
  descripcion: string | null;
  categoria: string | null;
  tarifa: Tarifa;
  variasTarifas: boolean;
  /**
   * Pidió un tipo de negocio («una barbería»): esta sede es de ese tipo
   * (esDelTipo). Las del tipo van primero. Sin tipo pedido, no viene.
   */
  delTipo?: boolean;
}

/** Lo que se pasa a una búsqueda, además del texto. */
export interface ParametrosDeBusqueda {
  ciudad?: string | null;
  idioma: Idioma;
  lat?: number | null;
  lng?: number | null;
  maximo?: number;
}

export interface ResultadoDeBusqueda {
  opciones: OpcionBuscada[];
  sedesPorNombre: Array<{
    sedeId: number;
    sede: string;
    empresa: string | null;
    direccion: string | null;
  }>;
  /** se pidió una ciudad y ninguna sede que lo ofrece está en ella */
  ciudadSinResultados: boolean;
  /**
   * nombró un negocio: las opciones son solo suyas (y qué servicio pidió).
   * `noEncontrado`: lo que pidió no sale en su carta y las opciones son
   * su carta entera.
   */
  negocioNombrado?: { servicio: string | null; noEncontrado?: true };
}

/** Una sede nombrada, con dónde está (sedesConEsasPalabras). */
type SedeConLugar = SedeConNombre & {
  direccion: string | null;
  provincia: string | null;
  municipio: string | null;
  localidad: string | null;
  latitud: number | null;
  longitud: number | null;
};

@Injectable()
export class CatalogoAsistenteService {
  constructor(private readonly prisma: PrismaService) {}

  /** Valoración media (reseñas aprobadas) de varias sedes a la vez. */
  async valoraciones(sedeIds: number[]): Promise<Map<number, number>> {
    if (sedeIds.length === 0) return new Map();
    const filas = await this.prisma.resena.groupBy({
      by: ['sedeId'],
      where: { sedeId: { in: sedeIds }, aprobado: true },
      _avg: { calificacion: true },
    });
    const mapa = new Map<number, number>();
    for (const f of filas) {
      if (f.sedeId != null && f._avg.calificacion != null) {
        mapa.set(f.sedeId, Math.round(f._avg.calificacion * 10) / 10);
      }
    }
    return mapa;
  }

  /**
   * Servicios que coinciden con alguno de los términos (nombre o
   * descripción). Los de `soloNombre` (palabras del nombre de un negocio)
   * solo en el nombre: «Demo» no vale por estar en «… en Bookmy Free Demo».
   * Con `categorias` (lo pedido es el nombre de una categoría y ningún
   * servicio coincide), los de esas categorías. Sin términos, todos los
   * servicios.
   */
  private filtroTexto(
    terminos: string[] | null,
    soloNombre: ReadonlySet<string> = new Set(),
    categorias: number[] = [],
  ): Prisma.ServiceWhereInput {
    if (categorias.length > 0) {
      return { interno: false, categoryId: { in: categorias } };
    }
    if (!terminos) return { interno: false };
    return {
      interno: false,
      OR: terminos.map((t) => ({
        translations: {
          some: {
            OR: [
              { name: { contains: t, mode: 'insensitive' as const } },
              ...(soloNombre.has(t)
                ? []
                : [
                    {
                      description: {
                        contains: t,
                        mode: 'insensitive' as const,
                      },
                    },
                  ]),
            ],
          },
        },
      })),
    };
  }

  /**
   * Las sedes cuyo nombre o el de su empresa lleva alguna de las palabras
   * que distinguen lo pedido (como la escribió y sin tildes): de ellas
   * salen los negocios que nombró y las palabras que son de un nombre.
   * Las de sector («Belleza» en Salón María Belleza) no distinguen, pero
   * también son nombres: cuentan si las escribió con mayúscula («Salon
   * Maria Belleza») o si con las otras no sale ningún nombre (en la base
   * de datos las tildes cuentan: «maria» no encuentra «María»).
   */
  private async sedesConEsasPalabras(texto: string) {
    const fichas = texto.split(/[^\p{L}\p{N}]+/u).filter((p) => p.length >= 3);
    const formas = (lista: string[]) => [
      ...new Set(lista.flatMap((p) => [p.toLowerCase(), normalizarClave(p)])),
    ];
    const distintivas = formas(fichas).filter(
      (p) => palabrasDistintivas(p).length > 0,
    );
    const deSector = fichas.filter((p) =>
      PALABRAS_DE_SECTOR.has(normalizarClave(p)),
    );
    const conMayuscula = formas(deSector.filter((p) => /^\p{Lu}/u.test(p)));
    const primeras = [...new Set([...distintivas, ...conMayuscula])];
    const sedes = primeras.length > 0 ? await this.sedesLlamadas(primeras) : [];
    if (sedes.length > 0 || distintivas.length === 0 || deSector.length === 0) {
      return sedes;
    }
    return this.sedesLlamadas(formas(deSector));
  }

  /** Las sedes cuyo nombre o el de su empresa lleva alguna de esas palabras. */
  private async sedesLlamadas(palabras: string[]) {
    const sedes = await this.prisma.sede.findMany({
      where: {
        empresa: { is: { bloqueada: false } },
        OR: palabras.flatMap((p) => [
          { nombre: { contains: p, mode: 'insensitive' as const } },
          {
            empresa: {
              is: { nombre: { contains: p, mode: 'insensitive' as const } },
            },
          },
        ]),
      },
      orderBy: { id: 'asc' },
      take: MAX_SEDES_NOMBRADAS,
      select: {
        id: true,
        nombre: true,
        direccion: true,
        provincia: true,
        municipio: true,
        localidad: true,
        latitud: true,
        longitud: true,
        empresa: { select: { nombre: true } },
      },
    });
    return sedes.map((s) => ({
      ...s,
      empresa: s.empresa?.nombre ?? null,
      lugar: lugarDeSede(s),
    }));
  }

  /** ¿Algún servicio reservable se llama así (la frase entera, en su nombre)? */
  private async hayServicioLlamado(texto: string): Promise<boolean> {
    const uno = await this.prisma.service.findFirst({
      where: {
        interno: false,
        translations: {
          some: { name: { contains: texto, mode: 'insensitive' } },
        },
        serviceSedeProfesional: { some: RELACION_RESERVABLE },
      },
      select: { id: true },
    });
    return !!uno;
  }

  /**
   * Las categorías que se llaman como lo pedido (esDeLaCategoria), en
   * cualquiera de sus idiomas. Son pocas: se leen todas.
   */
  private async categoriasLlamadas(texto: string): Promise<number[]> {
    const filas = await this.prisma.categoryTranslation.findMany({
      select: { categoryId: true, name: true },
      orderBy: { categoryId: 'asc' },
    });
    return [
      ...new Set(
        filas
          .filter((f) => esDeLaCategoria(texto, f.name))
          .map((f) => f.categoryId),
      ),
    ];
  }

  /**
   * Todas las sedes (hasta MAX_SEDES_CANDIDATAS, por id) que ofrecen de
   * forma reservable algo que coincide. Primero las `frases` que se den (la
   * carta de un negocio que sirve de modelo) y luego la frase entera; si no
   * hay nada, palabra a palabra, y si tampoco, los servicios de la
   * categoría que se llame así.
   */
  private async sedesCandidatas(
    texto: string,
    palabrasDeNegocio: ReadonlySet<string> = new Set(),
    frases: string[] = [],
  ) {
    let soloNombre = new Set<string>();
    let categorias: number[] = [];
    const buscar = (terminos: string[]) =>
      this.prisma.sede.findMany({
        where: {
          empresa: { is: { bloqueada: false } },
          serviceSedeProfesional: {
            some: {
              ...RELACION_RESERVABLE,
              service: {
                is: this.filtroTexto(terminos, soloNombre, categorias),
              },
            },
          },
        },
        orderBy: { id: 'asc' },
        take: MAX_SEDES_CANDIDATAS,
        select: {
          id: true,
          nombre: true,
          direccion: true,
          provincia: true,
          municipio: true,
          localidad: true,
          latitud: true,
          longitud: true,
          empresa: { select: { nombre: true } },
        },
      });

    let terminos = frases.length > 0 ? frases : [texto];
    let sedes = await buscar(terminos);
    if (sedes.length === 0 && frases.length > 0) {
      terminos = [texto];
      sedes = await buscar(terminos);
    }
    if (sedes.length === 0) {
      /* Palabra a palabra, con dos o más o con una que no es la frase
         («masaje» de «un masaje»). Sin las que nunca son un servicio
         («busco», «buena», «para»). */
      const palabras = [
        ...new Set(
          texto
            .split(/\s+/)
            .map(sinSignos)
            .filter((p) => p.length >= 4 && esPalabraDeServicio(p)),
        ),
      ];
      if (
        palabras.length > 1 ||
        (palabras.length === 1 && palabras[0] !== texto)
      ) {
        terminos = palabras;
        /* Una palabra del nombre de un negocio solo vale en el nombre del
           servicio, no en su descripción. */
        soloNombre = new Set(
          palabras.filter((p) => palabrasDeNegocio.has(normalizarClave(p))),
        );
        sedes = await buscar(terminos);
      }
    }
    if (sedes.length === 0) {
      /* Ningún servicio se llama así, pero puede ser una categoría:
         «peluquería» es la del corte de pelo y el color, y «masajes», la
         de Masajes corporales. Sin esto salía vacío y el modelo decía que
         no hay peluquerías en Bookmy. */
      categorias = await this.categoriasLlamadas(texto);
      if (categorias.length > 0) sedes = await buscar(terminos);
    }
    return { sedes, terminos, soloNombre, categorias };
  }

  /**
   * Los servicios que coinciden en UNA sede (como mucho
   * MAX_SERVICIOS_POR_SEDE, por id), con su relación reservable en ella.
   * Con `categorias`, los de esas categorías (filtroTexto).
   */
  private serviciosEnSede(
    terminos: string[] | null,
    sedeId: number,
    soloNombre: ReadonlySet<string> = new Set(),
    categorias: number[] = [],
  ) {
    const relacion: Prisma.ServiceSedeProfesionalWhereInput = {
      ...RELACION_RESERVABLE,
      sedeId,
    };
    return this.prisma.service.findMany({
      where: {
        ...this.filtroTexto(terminos, soloNombre, categorias),
        serviceSedeProfesional: { some: relacion },
      },
      orderBy: { id: 'asc' },
      take: MAX_SERVICIOS_POR_SEDE,
      select: {
        id: true,
        imagenes: true,
        translations: {
          select: { language: true, name: true, description: true },
        },
        prices: { select: { amount: true, duration: true, currency: true } },
        category: {
          select: { translations: { select: { language: true, name: true } } },
        },
        serviceSedeProfesional: {
          where: relacion,
          select: {
            sede: {
              select: {
                id: true,
                nombre: true,
                direccion: true,
                provincia: true,
                municipio: true,
                localidad: true,
                latitud: true,
                longitud: true,
                imagenes: true,
                empresa: {
                  select: {
                    nombre: true,
                    logo: true,
                    country: { select: { moneda: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  /**
   * Opciones (servicio + sede) para lo que busca el usuario.
   *
   * Si nombra un negocio («Demo Playa», «corte de pelo en Barbería Paco»)
   * y ningún servicio se llama así, las opciones son SOLO de ese negocio
   * (de sus sedes, si dijo la empresa): las de lo que pidió o, si solo
   * dijo el nombre, su carta. Nunca otro negocio bajo su nombre. El nombre
   * vale también en la ciudad: el modelo a veces lo pone ahí («tinte» en
   * la ciudad «Demo Playa»).
   *
   * Si lo dijo como un tipo de negocio («una barbería en el centro», y
   * existe Barbería Centro), salen los de ese tipo, con él entre ellos.
   *
   * Si no, de cualquier negocio (opcionesGenerales).
   */
  async buscarServicios(
    params: ParametrosDeBusqueda & { texto: string },
  ): Promise<ResultadoDeBusqueda> {
    const texto = recortar(params.texto, 80);
    if (!texto)
      return { opciones: [], sedesPorNombre: [], ciudadSinResultados: false };
    const ciudad = params.ciudad?.trim() || null;

    /* El texto y la ciudad se leen por separado, cada uno con su tope: las
       sedes que llevan la ciudad en el nombre («… Málaga») no dejan fuera
       al negocio que nombró en el texto. */
    const [delTexto, deLaCiudad] = await Promise.all([
      this.sedesConEsasPalabras(texto),
      ciudad ? this.sedesConEsasPalabras(ciudad) : [],
    ]);
    const conEsasPalabras = [
      ...new Map([...delTexto, ...deLaCiudad].map((s) => [s.id, s])).values(),
    ].sort((a, b) => a.id - b.id);
    const negocio = leerNegocio(texto, ciudad, conEsasPalabras);
    const palabrasDeNegocio = new Set(
      conEsasPalabras.flatMap((s) =>
        palabrasDe(`${s.nombre} ${s.empresa ?? ''}`),
      ),
    );
    const dicho = negocio.enLaCiudad ? `${texto} ${ciudad}` : texto;
    if (negocio.sedes.length > 0 && !(await this.hayServicioLlamado(dicho))) {
      /* La ciudad era su nombre: no es una ciudad que ordene. */
      const donde = { ...params, ciudad: negocio.enLaCiudad ? null : ciudad };
      if (negocio.comoTipo) {
        return this.opcionesDelTipo(
          texto,
          negocio.sedes,
          palabrasDeNegocio,
          donde,
        );
      }
      return this.opcionesDelNegocio(texto, negocio.sedes, donde);
    }
    return this.opcionesGenerales({
      texto,
      palabrasDeNegocio,
      params: { ...params, ciudad },
    });
  }

  /**
   * Opciones de cualquier negocio. Se eligen primero las sedes, entre
   * TODAS las que lo ofrecen: con la ubicación del usuario, las más
   * cercanas (y antes las de la ciudad que diga, si dice una); sin ella,
   * las de esa ciudad, por valoración. Las tildes de la ciudad no importan.
   * `frases` se buscan antes que `texto` (opcionesDelTipo); las sedes de
   * `fijas` no se quedan fuera y entonces la tarjeta se reparte por sede.
   * Con `tipo` (pidió un tipo de negocio), dentro de la ciudad pedida y
   * de las de fuera, primero las de ese tipo.
   */
  private async opcionesGenerales(b: {
    texto: string;
    palabrasDeNegocio: ReadonlySet<string>;
    params: ParametrosDeBusqueda;
    frases?: string[];
    fijas?: SedeConLugar[];
    /** con qué se buscan negocios por su nombre (por defecto, `texto`) */
    porNombre?: string;
    tipo?: TipoPedido;
  }): Promise<ResultadoDeBusqueda> {
    const { texto, params } = b;
    const ciudad = params.ciudad?.trim() || null;
    const lat = params.lat ?? null;
    const lng = params.lng ?? null;
    const conUbicacion = lat != null && lng != null;
    const distanciaA = (s: {
      latitud: number | null;
      longitud: number | null;
    }) =>
      lat != null && lng != null && s.latitud != null && s.longitud != null
        ? distanciaKm(lat, lng, s.latitud, s.longitud)
        : null;
    const nombreBuscado = b.porNombre ?? texto;

    const [{ sedes, terminos, soloNombre, categorias }, porNombre] = await Promise.all([
      this.sedesCandidatas(texto, b.palabrasDeNegocio, b.frases),
      this.prisma.sede.findMany({
        where: {
          empresa: { is: { bloqueada: false } },
          OR: [
            { nombre: { contains: nombreBuscado, mode: 'insensitive' } },
            {
              empresa: {
                is: {
                  nombre: { contains: nombreBuscado, mode: 'insensitive' },
                },
              },
            },
          ],
        },
        orderBy: { id: 'asc' },
        take: 50,
        select: {
          id: true,
          nombre: true,
          direccion: true,
          provincia: true,
          municipio: true,
          localidad: true,
          latitud: true,
          longitud: true,
          empresa: { select: { nombre: true } },
        },
      }),
    ]);

    const candidatas = sedes.map((s) => ({
      ...s,
      distanciaKm: distanciaA(s),
      enCiudad: ciudad ? sedeEnCiudad(s, ciudad) : true,
      valoracion: null as number | null,
    }));
    const ciudadSinResultados =
      !!ciudad && candidatas.length > 0 && !candidatas.some((c) => c.enCiudad);

    /* Sin ubicación, el orden es por valoración: hace falta la de todas. */
    if (!conUbicacion) {
      const valoraciones = await this.valoraciones(
        candidatas.filter((c) => c.enCiudad).map((c) => c.id),
      );
      for (const c of candidatas) c.valoracion = valoraciones.get(c.id) ?? null;
    }
    const fijas = b.fijas ?? [];
    const tipo = b.tipo;
    let ordenadas = ordenarSedes(candidatas, conUbicacion);
    if (tipo) {
      ordenadas = primeroDelTipo(ordenadas, (s) =>
        esDelTipo(tipo, `${s.nombre} ${s.empresa?.nombre ?? ''}`),
      );
    }
    const elegidas = primerasCon(
      ordenadas,
      new Set(fijas.map((s) => s.id)),
      MAX_SEDES_OPCIONES,
    );
    const enCiudadPorSede = new Map(elegidas.map((s) => [s.id, s.enCiudad]));

    /* Sede a sede: los servicios de una no dejan sin sitio a los de otra. */
    const servicios = (
      await Promise.all(
        elegidas.map((s) =>
          this.serviciosEnSede(terminos, s.id, soloNombre, categorias),
        ),
      )
    ).flat();
    let opciones = await this.armarOpciones(
      servicios,
      enCiudadPorSede,
      params.idioma,
      distanciaA,
    );
    if (tipo) {
      /* De ese tipo por su nombre o por un servicio con su oficio. */
      const delTipo = new Set(
        opciones
          .filter((o) =>
            esDelTipo(
              tipo,
              `${o.sede} ${o.empresa ?? ''}`,
              opciones
                .filter((x) => x.sedeId === o.sedeId)
                .map((x) => x.servicio),
            ),
          )
          .map((o) => o.sedeId),
      );
      for (const o of opciones) o.delTipo = delTipo.has(o.sedeId);
      opciones = primeroDelTipo(opciones, (o) => !!o.delTipo);
    }

    const negocios = ordenarSedes(
      porNombre.map((s) => ({
        ...s,
        distanciaKm: distanciaA(s),
        enCiudad: ciudad ? sedeEnCiudad(s, ciudad) : true,
      })),
      conUbicacion,
    );
    const sedesPorNombre = [
      ...fijas.map((s) => ({
        sedeId: s.id,
        sede: s.nombre,
        empresa: s.empresa,
        direccion: s.direccion ?? null,
      })),
      ...negocios.map((s) => ({
        sedeId: s.id,
        sede: s.nombre,
        empresa: s.empresa?.nombre ?? null,
        direccion: s.direccion ?? null,
      })),
    ]
      .filter(
        (s, i, todas) => todas.findIndex((x) => x.sedeId === s.sedeId) === i,
      )
      .slice(0, 5);

    const maximo = params.maximo ?? 6;
    return {
      opciones:
        fijas.length > 0
          ? repartirPorSede(
              opciones,
              maximo,
              fijas.map((s) => s.id),
            )
          : opciones.slice(0, maximo),
      sedesPorNombre,
      ciudadSinResultados,
    };
  }

  /**
   * Dijo un tipo de negocio que también es el nombre de uno («una barbería
   * en el centro» y Barbería Centro, «una clínica dental» y Clínica
   * Dental): no es solo ese. Si pidió un servicio, se busca en todos (antes
   * con lo que distingue al tipo: «limpieza en una clínica dental» es
   * «limpieza dental»); si no, se buscan los que hacen lo mismo que él (su
   * carta). Él no se queda fuera, y la tarjeta se reparte entre las sedes.
   * Van primero los de ese tipo (esDelTipo): las barberías (y peluquerías
   * o salones) antes que Demo Centro, que también corta el pelo.
   */
  private async opcionesDelTipo(
    texto: string,
    modelos: SedeConLugar[],
    palabrasDeNegocio: ReadonlySet<string>,
    params: ParametrosDeBusqueda,
  ): Promise<ResultadoDeBusqueda> {
    const servicio = servicioSinNegocio(texto, modelos);
    let frases: string[] = [];
    if (servicio) {
      const suyas = new Set(
        modelos
          .flatMap((s) =>
            palabrasDistintivas(`${s.nombre} ${s.empresa ?? ''}`, s.lugar),
          )
          .filter((p) => !LOCALES_CORRIENTES.has(p)),
      );
      const delTipo = [
        ...new Set(
          texto
            .split(/\s+/)
            .map(sinSignos)
            .filter((p) => suyas.has(clave(p))),
        ),
      ];
      if (delTipo.length > 0) frases = [`${servicio} ${delTipo.join(' ')}`];
    } else {
      const carta = (
        await Promise.all(
          modelos
            .slice(0, MAX_SEDES_OPCIONES)
            .map((s) => this.serviciosEnSede(null, s.id)),
        )
      ).flat();
      const nombres = new Map<string, string>();
      for (const s of carta) {
        const { nombre } = traducir(s.translations, 'es');
        if (!nombres.has(clave(nombre))) nombres.set(clave(nombre), nombre);
      }
      frases = [...nombres.values()].slice(0, MAX_SERVICIOS_POR_SEDE);
    }
    return this.opcionesGenerales({
      texto: servicio || texto,
      palabrasDeNegocio,
      params,
      frases,
      fijas: modelos,
      porNombre: texto,
      tipo: tipoPedido(texto),
    });
  }

  /**
   * Las opciones de los negocios que nombró: los servicios de lo que pidió
   * (la frase y, si nada, palabra a palabra) o, si solo dijo el nombre, su
   * carta. Si lo que pidió no sale (una palabra que no era un servicio, o
   * algo que no tienen), también su carta, marcada con `noEncontrado`. La
   * ciudad no los quita (los nombró él): solo ordena. Con varias sedes, la
   * tarjeta se reparte entre ellas.
   */
  private async opcionesDelNegocio(
    texto: string,
    nombradas: SedeConLugar[],
    params: ParametrosDeBusqueda,
  ): Promise<ResultadoDeBusqueda> {
    const ciudad = params.ciudad?.trim() || null;
    const lat = params.lat ?? null;
    const lng = params.lng ?? null;
    const distanciaA = (s: {
      latitud: number | null;
      longitud: number | null;
    }) =>
      lat != null && lng != null && s.latitud != null && s.longitud != null
        ? distanciaKm(lat, lng, s.latitud, s.longitud)
        : null;
    const elegidas = ordenarSedes(
      nombradas.map((s) => ({
        ...s,
        distanciaKm: distanciaA(s),
        enCiudad: ciudad ? sedeEnCiudad(s, ciudad) : true,
      })),
      true,
    ).slice(0, MAX_SEDES_OPCIONES);
    const enCiudadPorSede = new Map(elegidas.map((s) => [s.id, s.enCiudad]));

    const servicio = servicioSinNegocio(texto, nombradas);
    const leer = async (terminos: string[] | null) =>
      (
        await Promise.all(
          elegidas.map((s) => this.serviciosEnSede(terminos, s.id)),
        )
      ).flat();
    let servicios = await leer(servicio ? [servicio] : null);
    if (servicio && servicios.length === 0) {
      /* Palabra a palabra si eso cambia algo: con dos o más («color
         rubio» encuentra Color y mechas) o con una que no es la frase
         («manicura» de «manicuras», «uñas» de «uñas de gel»). */
      const sueltas = palabrasSueltas(servicio);
      if (
        sueltas.length > 1 ||
        (sueltas.length === 1 && sueltas[0] !== servicio)
      ) {
        servicios = await leer(sueltas);
      }
    }
    /* Lo que pidió no sale: su carta, para que vea lo que sí tienen. */
    const noEncontrado = !!servicio && servicios.length === 0;
    if (noEncontrado) servicios = await leer(null);
    const opciones = await this.armarOpciones(
      servicios,
      enCiudadPorSede,
      params.idioma,
      distanciaA,
    );
    return {
      opciones: repartirPorSede(opciones, params.maximo ?? 6),
      sedesPorNombre: elegidas.slice(0, 5).map((s) => ({
        sedeId: s.id,
        sede: s.nombre,
        empresa: s.empresa,
        direccion: s.direccion ?? null,
      })),
      ciudadSinResultados: false,
      negocioNombrado: {
        servicio: servicio || null,
        ...(noEncontrado ? { noEncontrado: true as const } : {}),
      },
    };
  }

  /** Las opciones (servicio + sede) de unos servicios ya leídos, ordenadas. */
  private async armarOpciones(
    servicios: Awaited<ReturnType<CatalogoAsistenteService['serviciosEnSede']>>,
    enCiudadPorSede: Map<number, boolean>,
    idioma: Idioma,
    distanciaA: (s: {
      latitud: number | null;
      longitud: number | null;
    }) => number | null,
  ): Promise<OpcionBuscada[]> {
    const opciones: OpcionBuscada[] = [];
    const vistos = new Set<string>();
    for (const s of servicios) {
      const { nombre, descripcion } = traducir(s.translations, idioma);
      const categoria = s.category ? traducir(s.category.translations, idioma).nombre : null;
      for (const rel of s.serviceSedeProfesional) {
        const sede = rel.sede;
        if (!enCiudadPorSede.has(sede.id)) continue;
        const clave = `${sede.id}-${s.id}`;
        if (vistos.has(clave)) continue;
        vistos.add(clave);
        const { base, todas } = tarifaBase(s.prices, sede.empresa?.country?.moneda ?? 'EUR');
        if (!base) continue;
        opciones.push({
          sedeId: sede.id,
          sede: sede.nombre,
          empresa: sede.empresa?.nombre ?? null,
          direccion: sede.direccion ?? null,
          ciudad: sede.localidad || sede.municipio || sede.provincia || null,
          enCiudad: enCiudadPorSede.get(sede.id) ?? true,
          distanciaKm: distanciaA(sede),
          imagen: s.imagenes?.[0] ?? sede.imagenes?.[0] ?? sede.empresa?.logo ?? null,
          valoracion: null,
          servicioId: s.id,
          servicio: nombre,
          descripcion: descripcion ? recortar(descripcion, 140) : null,
          categoria,
          tarifa: base,
          variasTarifas: todas.length > 1,
        });
      }
    }

    const valoraciones = await this.valoraciones([...new Set(opciones.map((o) => o.sedeId))]);
    for (const o of opciones) o.valoracion = valoraciones.get(o.sedeId) ?? null;

    /* La distancia cuenta como se enseña en la tarjeta (de 50 en 50 m
       por debajo de 1 km; luego de 100 en 100 m y, desde 10 km, por km):
       a la misma distancia, la mejor valorada y la más barata. */
    const tramo = (km: number | null) =>
      km == null ? null : metrosMostrados(km);
    opciones.sort((a, b) => {
      if (a.enCiudad !== b.enCiudad) return a.enCiudad ? -1 : 1;
      const da = tramo(a.distanciaKm);
      const db = tramo(b.distanciaKm);
      if (da != null && db != null && da !== db) return da - db;
      if (da != null && db == null) return -1;
      if (da == null && db != null) return 1;
      return (
        (b.valoracion ?? 0) - (a.valoracion ?? 0) ||
        a.tarifa.importe - b.tarifa.importe ||
        a.sedeId - b.sedeId ||
        a.servicioId - b.servicioId
      );
    });
    return opciones;
  }

  /** Ficha de una sede con su carta de servicios reservables. */
  async verSede(sedeId: number, idioma: Idioma) {
    const sede = await this.prisma.sede.findFirst({
      where: { id: sedeId, empresa: { is: { bloqueada: false } } },
      select: {
        id: true,
        nombre: true,
        direccion: true,
        provincia: true,
        municipio: true,
        localidad: true,
        telefono: true,
        imagenes: true,
        horario: true,
        HorarioSede: { select: { diaSemana: true, horaApertura: true, horaCierre: true, activo: true } },
        empresa: { select: { nombre: true, descripcion: true, logo: true, country: { select: { moneda: true } } } },
      },
    });
    if (!sede) return null;

    const relaciones = await this.prisma.serviceSedeProfesional.findMany({
      where: { ...RELACION_RESERVABLE, sedeId, service: { is: { interno: false } } },
      select: {
        profesional: { select: { id: true, nombre: true } },
        service: {
          select: {
            id: true,
            translations: { select: { language: true, name: true, description: true } },
            prices: { select: { amount: true, duration: true, currency: true } },
            category: { select: { translations: { select: { language: true, name: true } } } },
          },
        },
      },
    });

    const moneda = sede.empresa?.country?.moneda ?? 'EUR';
    const servicios = new Map<number, { servicioId: number; nombre: string; categoria: string | null; tarifa: Tarifa; variasTarifas: boolean; profesionales: string[] }>();
    const profesionales = new Map<number, string>();
    for (const r of relaciones) {
      if (r.profesional) profesionales.set(r.profesional.id, r.profesional.nombre);
      const s = r.service;
      const ya = servicios.get(s.id);
      if (ya) {
        if (r.profesional && !ya.profesionales.includes(r.profesional.nombre)) ya.profesionales.push(r.profesional.nombre);
        continue;
      }
      const { base, todas } = tarifaBase(s.prices, moneda);
      if (!base) continue;
      servicios.set(s.id, {
        servicioId: s.id,
        nombre: traducir(s.translations, idioma).nombre,
        categoria: s.category ? traducir(s.category.translations, idioma).nombre : null,
        tarifa: base,
        variasTarifas: todas.length > 1,
        profesionales: r.profesional ? [r.profesional.nombre] : [],
      });
    }

    const valoracion = (await this.valoraciones([sede.id])).get(sede.id) ?? null;
    const lista = [...servicios.values()].sort((a, b) => (a.categoria ?? '').localeCompare(b.categoria ?? '') || a.nombre.localeCompare(b.nombre));

    return {
      sedeId: sede.id,
      nombre: sede.nombre,
      empresa: sede.empresa?.nombre ?? null,
      descripcion: sede.empresa?.descripcion ? recortar(sede.empresa.descripcion, 200) : null,
      direccion: sede.direccion ?? null,
      /** municipio, localidad, provincia… (para comprobar el nombre) */
      lugar: lugarDeSede(sede),
      telefono: sede.telefono ?? null,
      imagen: sede.imagenes?.[0] ?? sede.empresa?.logo ?? null,
      valoracion,
      horario: resumenSemanal(sede.HorarioSede, sede.horario, idioma),
      profesionales: [...profesionales.entries()].map(([id, nombre]) => ({ id, nombre })),
      servicios: lista.map((s) => ({
        ...s,
        precio: `${s.variasTarifas ? (idioma === 'en' ? 'from ' : 'desde ') : ''}${formatearPrecio(s.tarifa.importe, s.tarifa.moneda, idioma)}`,
        duracion: duracionLegible(s.tarifa.duracion),
      })),
    };
  }

}
