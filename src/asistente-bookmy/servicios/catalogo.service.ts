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

/**
 * ¿Nombró el usuario este nombre? Con dos o más palabras que lo distinguen
 * («Demo Playa»), tiene que decirlas todas. Con una sola («Sede prueba»,
 * «Spa Relax», «Demo Centro» en el barrio Centro, «Belle»), esa palabra
 * suele ser corriente («clase de prueba», «masaje relax», «belleza»): tiene
 * que decirla tal cual y, si el nombre tiene más, al menos otra («Sede
 * prueba», «spa relax»). `dichas`: las del pedido que distinguen;
 * `todas`: todas las del pedido.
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
  const dichasDelNombre = delNombre.filter((p) => todas.has(p)).length;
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

/**
 * Palabras de la pregunta que no dicen qué servicio («¿qué servicios
 * tiene…?», «quiero una cita en…», «horario de…», «mañana por la tarde»).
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
  'hay',
  'ofrece',
  'ofrecen',
  'hace',
  'hacen',
  'carta',
  'precio',
  'precios',
  'lista',
  'todo',
  'todos',
  'todas',
  'cita',
  'citas',
  'reservar',
  'reserva',
  'reservas',
  'quiero',
  'quisiera',
  'busco',
  'buscar',
  'pedir',
  'hora',
  'hoy',
  'manana',
  'tarde',
  'noche',
  'horario',
  'horarios',
  'abre',
  'abren',
  'direccion',
  'telefono',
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
  'does',
  'have',
  'has',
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
  'today',
  'tomorrow',
  'morning',
  'afternoon',
  'evening',
  'hours',
  'opening',
  'open',
  'address',
  'phone',
  'is',
  'are',
  'when',
  'where',
  'how',
  'much',
  'cost',
  'costs',
]);
/** Lo que une el servicio y el negocio («corte de pelo en Demo Playa»). */
const CONECTORES = new Set([
  'en',
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'y',
  'o',
  'con',
  'para',
  'at',
  'in',
  'on',
  'the',
  'of',
  'from',
  'for',
  'and',
  'or',
  'with',
  'por',
  'un',
  'una',
  'unos',
  'unas',
  'a',
  'an',
]);

/**
 * Lo que pidió sin el nombre de los negocios nombrados, su ciudad ni las
 * palabras de la pregunta: el servicio («corte de pelo»), o '' si solo
 * dijo el negocio («horario de Demo Playa», «quiero una cita en Demo
 * Playa mañana»).
 */
export function servicioSinNegocio(
  pedido: string,
  nombradas: SedeConNombre[],
): string {
  const delNegocio = new Set(
    nombradas.flatMap((s) =>
      palabrasDe(`${s.nombre} ${s.empresa ?? ''} ${s.lugar}`),
    ),
  );
  const limpia = (p: string) =>
    normalizarClave(p).replace(/[^\p{L}\p{N}]+/gu, '');
  const quedan = pedido
    .split(/\s+/)
    .map((p) => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((p) => {
      const clave = limpia(p);
      return (
        !!clave &&
        !RELLENO_DE_PREGUNTA.has(clave) &&
        ![...delNegocio].some((n) => mismaPalabra(n, clave))
      );
    });
  while (quedan.length && CONECTORES.has(limpia(quedan[0]))) quedan.shift();
  while (quedan.length && CONECTORES.has(limpia(quedan[quedan.length - 1]))) {
    quedan.pop();
  }
  return quedan.join(' ');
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
}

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
   * Sin términos, todos los servicios.
   */
  private filtroTexto(
    terminos: string[] | null,
    soloNombre: ReadonlySet<string> = new Set(),
  ): Prisma.ServiceWhereInput {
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
   */
  private async sedesConEsasPalabras(texto: string) {
    const palabras = [
      ...new Set(
        texto
          .split(/[^\p{L}\p{N}]+/u)
          .filter((p) => p.length >= 3)
          .flatMap((p) => [p.toLowerCase(), normalizarClave(p)])
          .filter((p) => palabrasDistintivas(p).length > 0),
      ),
    ];
    if (palabras.length === 0) return [];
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
   * Todas las sedes (hasta MAX_SEDES_CANDIDATAS, por id) que ofrecen de
   * forma reservable algo que coincide. Primero la frase entera; si no hay
   * nada, palabra a palabra.
   */
  private async sedesCandidatas(
    texto: string,
    palabrasDeNegocio: ReadonlySet<string> = new Set(),
  ) {
    let soloNombre = new Set<string>();
    const buscar = (terminos: string[]) =>
      this.prisma.sede.findMany({
        where: {
          empresa: { is: { bloqueada: false } },
          serviceSedeProfesional: {
            some: {
              ...RELACION_RESERVABLE,
              service: { is: this.filtroTexto(terminos, soloNombre) },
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
        },
      });

    let terminos = [texto];
    let sedes = await buscar(terminos);
    if (sedes.length === 0) {
      const palabras = texto
        .split(/\s+/)
        .map((p) => p.trim())
        .filter((p) => p.length >= 4);
      if (palabras.length > 1) {
        terminos = palabras;
        /* Una palabra del nombre de un negocio solo vale en el nombre del
           servicio, no en su descripción. */
        soloNombre = new Set(
          palabras.filter((p) => palabrasDeNegocio.has(normalizarClave(p))),
        );
        sedes = await buscar(terminos);
      }
    }
    return { sedes, terminos, soloNombre };
  }

  /**
   * Los servicios que coinciden en UNA sede (como mucho
   * MAX_SERVICIOS_POR_SEDE, por id), con su relación reservable en ella.
   */
  private serviciosEnSede(
    terminos: string[] | null,
    sedeId: number,
    soloNombre: ReadonlySet<string> = new Set(),
  ) {
    const relacion: Prisma.ServiceSedeProfesionalWhereInput = {
      ...RELACION_RESERVABLE,
      sedeId,
    };
    return this.prisma.service.findMany({
      where: {
        ...this.filtroTexto(terminos, soloNombre),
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
   * Opciones (servicio + sede) para lo que busca el usuario. Se eligen
   * primero las sedes, entre TODAS las que lo ofrecen: con su ubicación,
   * las más cercanas (y antes las de la ciudad que diga, si dice una); sin
   * ella, las de esa ciudad, por valoración. Las tildes de la ciudad no
   * importan.
   *
   * Si nombra un negocio («Demo Playa», «corte de pelo en Barbería Paco»)
   * y ningún servicio se llama así, las opciones son SOLO de ese negocio
   * (de sus sedes, si dijo la empresa): las de lo que pidió o, si solo
   * dijo el nombre, su carta. Nunca otro negocio bajo su nombre.
   */
  async buscarServicios(params: {
    texto: string;
    ciudad?: string | null;
    idioma: Idioma;
    lat?: number | null;
    lng?: number | null;
    maximo?: number;
  }): Promise<{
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
  }> {
    const texto = recortar(params.texto, 80);
    if (!texto)
      return { opciones: [], sedesPorNombre: [], ciudadSinResultados: false };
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

    /* ¿Nombra un negocio? Si ningún servicio se llama así, sus opciones
       son solo las de ese negocio. */
    const conEsasPalabras = await this.sedesConEsasPalabras(texto);
    const nombradas = sedesNombradas(texto, conEsasPalabras);
    if (nombradas.length > 0 && !(await this.hayServicioLlamado(texto))) {
      return this.opcionesDelNegocio(texto, nombradas, params);
    }
    const palabrasDeNegocio = new Set(
      conEsasPalabras.flatMap((s) =>
        palabrasDe(`${s.nombre} ${s.empresa ?? ''}`),
      ),
    );

    const [{ sedes, terminos, soloNombre }, porNombre] = await Promise.all([
      this.sedesCandidatas(texto, palabrasDeNegocio),
      this.prisma.sede.findMany({
        where: {
          empresa: { is: { bloqueada: false } },
          OR: [
            { nombre: { contains: texto, mode: 'insensitive' } },
            { empresa: { is: { nombre: { contains: texto, mode: 'insensitive' } } } },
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
    const elegidas = ordenarSedes(candidatas, conUbicacion).slice(
      0,
      MAX_SEDES_OPCIONES,
    );
    const enCiudadPorSede = new Map(elegidas.map((s) => [s.id, s.enCiudad]));

    /* Sede a sede: los servicios de una no dejan sin sitio a los de otra. */
    const servicios = (
      await Promise.all(
        elegidas.map((s) => this.serviciosEnSede(terminos, s.id, soloNombre)),
      )
    ).flat();
    const opciones = await this.armarOpciones(
      servicios,
      enCiudadPorSede,
      params.idioma,
      distanciaA,
    );

    const negocios = ordenarSedes(
      porNombre.map((s) => ({
        ...s,
        distanciaKm: distanciaA(s),
        enCiudad: ciudad ? sedeEnCiudad(s, ciudad) : true,
      })),
      conUbicacion,
    ).slice(0, 5);

    return {
      opciones: opciones.slice(0, params.maximo ?? 6),
      sedesPorNombre: negocios.map((s) => ({
        sedeId: s.id,
        sede: s.nombre,
        empresa: s.empresa?.nombre ?? null,
        direccion: s.direccion ?? null,
      })),
      ciudadSinResultados,
    };
  }

  /**
   * Las opciones de los negocios que nombró: los servicios de lo que pidió
   * (la frase y, si nada, palabra a palabra) o, si solo dijo el nombre, su
   * carta. Si lo que pidió no sale (una palabra que no era un servicio, o
   * algo que no tienen), también su carta, marcada con `noEncontrado`. La
   * ciudad no los quita (los nombró él): solo ordena.
   */
  private async opcionesDelNegocio(
    texto: string,
    nombradas: Array<
      SedeConNombre & {
        direccion: string | null;
        provincia: string | null;
        municipio: string | null;
        localidad: string | null;
        latitud: number | null;
        longitud: number | null;
      }
    >,
    params: {
      ciudad?: string | null;
      idioma: Idioma;
      lat?: number | null;
      lng?: number | null;
      maximo?: number;
    },
  ) {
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
      const palabras = servicio.split(/\s+/).filter((p) => p.length >= 4);
      if (palabras.length > 1) servicios = await leer(palabras);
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
      opciones: opciones.slice(0, params.maximo ?? 6),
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
