import { PrismaService } from '../../prisma/prisma.service';
import {
  CatalogoAsistenteService,
  leerNegocio,
  lugarDeSede,
  MAX_SERVICIOS_POR_SEDE,
  nombreCorriente,
  nombreEncaja,
  ordenarSedes,
  palabrasSueltas,
  repartirPorSede,
  sedeEnCiudad,
  sedesNombradas,
  servicioSinNegocio,
} from './catalogo.service';

/** El usuario, en el centro de Málaga. */
const USUARIO = { lat: 36.7213, lng: -4.4214 };

interface SedeFalsa {
  id: number;
  nombre: string;
  municipio: string | null;
  latitud: number | null;
  longitud: number | null;
}

/** Una sede a `km` kilómetros al norte del usuario (aprox.). */
const sede = (id: number, municipio: string, km: number): SedeFalsa => ({
  id,
  nombre: `Barbería ${id}`,
  municipio,
  latitud: USUARIO.lat + km / 111,
  longitud: USUARIO.lng,
});

interface ServicioFalso {
  id: number;
  nombre: string;
  /** sedes que lo ofrecen */
  sedes: number[];
}

/**
 * Base de datos de mentira: si no se dice otra cosa, todas las sedes
 * ofrecen «Corte de pelo» (servicio 1). Devuelve las sedes por id, como
 * la consulta de verdad, y los servicios de la sede que se le pide, por
 * id y con su tope (`take`).
 */
function montar(
  sedes: SedeFalsa[],
  valoraciones: Record<number, number> = {},
  servicios: ServicioFalso[] = [
    { id: 1, nombre: 'Corte de pelo', sedes: sedes.map((s) => s.id) },
  ],
) {
  const fila = (s: SedeFalsa) => ({
    id: s.id,
    nombre: s.nombre,
    direccion: `Calle ${s.id}`,
    provincia: null,
    municipio: s.municipio,
    localidad: null,
    latitud: s.latitud,
    longitud: s.longitud,
  });
  const prisma = {
    sede: {
      findMany: jest.fn((q: { where: Record<string, unknown>; take: number }) =>
        Promise.resolve(
          q.where.serviceSedeProfesional
            ? [...sedes]
                .sort((a, b) => a.id - b.id)
                .slice(0, q.take)
                .map(fila)
            : [],
        ),
      ),
    },
    service: {
      findMany: jest.fn(
        (q: {
          where: { serviceSedeProfesional: { some: { sedeId: number } } };
          take: number;
        }) => {
          const pedida = q.where.serviceSedeProfesional.some.sedeId;
          return Promise.resolve(
            servicios
              .filter((x) => x.sedes.includes(pedida))
              .sort((a, b) => a.id - b.id)
              .slice(0, q.take)
              .map((x) => ({
                id: x.id,
                imagenes: [],
                translations: [
                  { language: 'es', name: x.nombre, description: null },
                ],
                prices: [{ amount: 15, duration: 30, currency: 'EUR' }],
                category: null,
                serviceSedeProfesional: sedes
                  .filter((s) => s.id === pedida)
                  .map((s) => ({
                    sede: {
                      ...fila(s),
                      imagenes: [],
                      empresa: {
                        nombre: `Empresa ${s.id}`,
                        logo: null,
                        country: { moneda: 'EUR' },
                      },
                    },
                  })),
              })),
          );
        },
      ),
    },
    resena: {
      groupBy: jest.fn((q: { where: { sedeId: { in: number[] } } }) =>
        Promise.resolve(
          q.where.sedeId.in
            .filter((id) => valoraciones[id] != null)
            .map((id) => ({
              sedeId: id,
              _avg: { calificacion: valoraciones[id] },
            })),
        ),
      ),
    },
  };
  return {
    servicio: new CatalogoAsistenteService(prisma as unknown as PrismaService),
    prisma,
  };
}

describe('sedeEnCiudad', () => {
  const lugar = {
    nombre: 'Barbería Paco',
    direccion: 'Calle Larios 4',
    provincia: 'Málaga',
    municipio: 'Málaga',
    localidad: null,
  };

  it('sin tildes ni mayúsculas en los dos lados', () => {
    expect(sedeEnCiudad(lugar, 'malaga')).toBe(true);
    expect(sedeEnCiudad(lugar, 'MÁLAGA')).toBe(true);
    expect(
      sedeEnCiudad(
        { ...lugar, municipio: 'Malaga', provincia: null },
        'Málaga',
      ),
    ).toBe(true);
    expect(sedeEnCiudad(lugar, 'Sevilla')).toBe(false);
  });
});

describe('nombreEncaja', () => {
  it('cada palabra que distingue tiene que estar, sin tildes', () => {
    expect(nombreEncaja('barberia paco', 'Barbería Paco Málaga')).toBe(true);
    expect(nombreEncaja('Demo Centro', 'Demo Norte')).toBe(false);
    expect(nombreEncaja('la de Juan', 'Peluquería Juanito')).toBe(true);
  });

  it('no cuentan las palabras de sector ni la ciudad de la sede', () => {
    expect(
      nombreEncaja('la peluquería de María', 'Salón María Belleza María'),
    ).toBe(true);
    expect(
      nombreEncaja('Estudio Aura Málaga', 'Estudio Aura Aura Beauty', 'Málaga'),
    ).toBe(true);
    /* Otra ciudad sí distingue: es otra sede. */
    expect(
      nombreEncaja(
        'Estudio Aura Málaga',
        'Estudio Aura Aura Beauty',
        'Sevilla',
      ),
    ).toBe(false);
    expect(nombreEncaja('la peluquería de Ana', 'Salón María Belleza')).toBe(
      false,
    );
  });

  it('si solo dice el sector y la ciudad, el sector tiene que estar en el nombre', () => {
    expect(
      nombreEncaja('el spa de Marbella', 'Glow Spa Glow', 'Marbella'),
    ).toBe(true);
    expect(
      nombreEncaja('el spa de Marbella', 'Barbería Paco', 'Marbella'),
    ).toBe(false);
  });

  it('la ciudad de la sede sale de sus campos y de lo último de la dirección', () => {
    expect(
      lugarDeSede({ municipio: 'Marbella', direccion: 'Av. del Mar 2' }),
    ).toBe('Marbella');
    expect(lugarDeSede({ direccion: 'C. Larios 4, Málaga' })).toBe('Málaga');
  });
});

describe('ordenarSedes', () => {
  const s = (
    id: number,
    distanciaKm: number | null,
    enCiudad: boolean,
    valoracion: number | null = null,
  ) => ({
    id,
    distanciaKm,
    enCiudad,
    valoracion,
  });

  it('con ubicación, la ciudad es preferencia: primero las de la ciudad por cercanía, luego las demás', () => {
    const orden = ordenarSedes(
      [
        s(1, 0.5, false),
        s(2, 9, true),
        s(3, 2, true),
        s(4, 0.1, false),
        s(5, null, true),
      ],
      true,
    );
    expect(orden.map((x) => x.id)).toEqual([3, 2, 5, 4, 1]);
  });

  it('sin ubicación, la ciudad filtra y manda la valoración (y el id desempata)', () => {
    const orden = ordenarSedes(
      [
        s(1, null, true, 4),
        s(2, null, false, 5),
        s(3, null, true, 4.8),
        s(4, null, true, 4),
      ],
      false,
    );
    expect(orden.map((x) => x.id)).toEqual([3, 1, 4]);
  });
});

describe('CatalogoAsistenteService.buscarServicios', () => {
  it('con más de 40 sedes, la más cercana sale primera aunque vaya la 50 por id', async () => {
    const sedes = Array.from({ length: 49 }, (_, i) =>
      sede(i + 1, 'Málaga', 10 + i),
    );
    sedes.push(sede(50, 'Málaga', 0.2));
    const { servicio } = montar(sedes);

    const r = await servicio.buscarServicios({
      texto: 'corte de pelo',
      idioma: 'es',
      ...USUARIO,
    });

    expect(r.opciones[0].sedeId).toBe(50);
    expect(r.opciones[0].distanciaKm).toBeLessThan(0.5);
    /* Luego las siguientes más cercanas, en orden. */
    expect(r.opciones.slice(1, 4).map((o) => o.sedeId)).toEqual([1, 2, 3]);
  });

  it('la misma búsqueda da siempre lo mismo', async () => {
    const sedes = Array.from({ length: 60 }, (_, i) =>
      sede(60 - i, 'Málaga', (i * 7) % 13),
    );
    const { servicio } = montar(sedes);
    const a = await servicio.buscarServicios({
      texto: 'corte',
      idioma: 'es',
      ...USUARIO,
    });
    const b = await servicio.buscarServicios({
      texto: 'corte',
      idioma: 'es',
      ...USUARIO,
    });
    expect(a.opciones.map((o) => o.sedeId)).toEqual(
      b.opciones.map((o) => o.sedeId),
    );
  });

  it('sin ubicación, «malaga» encuentra las de «Málaga» y solo esas', async () => {
    const { servicio } = montar(
      [sede(1, 'Sevilla', 200), sede(2, 'Málaga', 1), sede(3, 'Málaga', 3)],
      { 3: 4.9, 2: 4.1 },
    );

    const r = await servicio.buscarServicios({
      texto: 'corte',
      ciudad: 'malaga',
      idioma: 'es',
    });

    expect(r.opciones.map((o) => o.sedeId)).toEqual([3, 2]);
    expect(r.opciones.every((o) => o.enCiudad)).toBe(true);
    expect(r.ciudadSinResultados).toBe(false);
  });

  it('con ubicación, primero las de la ciudad pedida (por cercanía) y luego las más cercanas de fuera', async () => {
    const { servicio } = montar([
      sede(1, 'Málaga', 0.3),
      sede(2, 'Torremolinos', 12),
      sede(3, 'Torremolinos', 14),
      sede(4, 'Málaga', 2),
    ]);

    const r = await servicio.buscarServicios({
      texto: 'corte',
      ciudad: 'torremolinos',
      idioma: 'es',
      ...USUARIO,
    });

    expect(r.opciones.map((o) => o.sedeId)).toEqual([2, 3, 1, 4]);
    expect(r.opciones.map((o) => o.enCiudad)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it('ordena con la distancia que se enseña: «350 m» nunca va detrás de «450 m»', async () => {
    /* 360 m (se ve «350 m») y 440 m (se ve «450 m»): antes, en tramos de
       100 m, las dos contaban igual y ganaba la mejor valorada. */
    const { servicio } = montar(
      [sede(1, 'Málaga', 0.36), sede(2, 'Málaga', 0.44)],
      { 1: 4, 2: 5 },
    );

    const r = await servicio.buscarServicios({
      texto: 'corte',
      idioma: 'es',
      ...USUARIO,
    });

    expect(r.opciones.map((o) => o.sedeId)).toEqual([1, 2]);
  });

  it('a la misma distancia que se enseña, la mejor valorada', async () => {
    /* 340 m y 360 m se ven igual («350 m»). */
    const { servicio } = montar(
      [sede(1, 'Málaga', 0.34), sede(2, 'Málaga', 0.36)],
      { 1: 4, 2: 5 },
    );

    const r = await servicio.buscarServicios({
      texto: 'corte',
      idioma: 'es',
      ...USUARIO,
    });

    expect(r.opciones.map((o) => o.sedeId)).toEqual([2, 1]);
  });

  it('lee los servicios sede a sede: los de otras sedes no dejan fuera a la más cercana', async () => {
    /* 11 sedes con 25 servicios cada una (ids bajos) y la más cercana
       con el suyo de id alto: leyendo todo junto, por id, se perdía. */
    const sedes = Array.from({ length: 11 }, (_, i) =>
      sede(i + 1, 'Málaga', 5 + i),
    );
    sedes.push(sede(50, 'Málaga', 0.2));
    const servicios: ServicioFalso[] = [
      ...Array.from({ length: 25 * 11 }, (_, i) => ({
        id: i + 1,
        nombre: `Corte ${i + 1}`,
        sedes: [Math.floor(i / 25) + 1],
      })),
      { id: 500, nombre: 'Corte de pelo', sedes: [50] },
    ];
    const { servicio, prisma } = montar(sedes, {}, servicios);

    const r = await servicio.buscarServicios({
      texto: 'corte',
      idioma: 'es',
      ...USUARIO,
    });

    expect(r.opciones[0]).toMatchObject({ sedeId: 50, servicioId: 500 });
    /* Una consulta por sede, cada una con su tope. */
    expect(prisma.service.findMany).toHaveBeenCalledTimes(12);
    for (const [q] of prisma.service.findMany.mock.calls) {
      expect(q.take).toBe(MAX_SERVICIOS_POR_SEDE);
    }
  });

  it('si en esa ciudad no hay ninguna, lo dice', async () => {
    const { servicio } = montar([sede(1, 'Málaga', 1)]);

    const r = await servicio.buscarServicios({
      texto: 'corte',
      ciudad: 'Cádiz',
      idioma: 'es',
    });

    expect(r.opciones).toEqual([]);
    expect(r.ciudadSinResultados).toBe(true);
  });
});

describe('sedesNombradas y servicioSinNegocio', () => {
  const glow = [
    {
      id: 1,
      nombre: 'Glow Benalmádena',
      empresa: 'Glow',
      lugar: 'Benalmádena España',
    },
    {
      id: 2,
      nombre: 'Glow Fuengirola',
      empresa: 'Glow',
      lugar: 'Fuengirola España',
    },
    { id: 3, nombre: 'Glow Marbella', empresa: 'Glow', lugar: 'Málaga España' },
    { id: 4, nombre: 'Lash By Glow', empresa: 'Glow', lugar: 'Málaga' },
  ];
  const ids = (pedido: string) => sedesNombradas(pedido, glow).map((s) => s.id);

  it('la empresa nombra todas sus sedes; la sede, solo esa', () => {
    expect(ids('Glow')).toEqual([1, 2, 3, 4]);
    expect(ids('Glow Marbella')).toEqual([3]);
    expect(ids('Glow Benalmádena')).toEqual([1]);
    expect(ids('glow benalmadena')).toEqual([1]);
    expect(ids('Lash by Glow')).toEqual([4]);
  });

  it('un servicio o un sector solos no nombran ningún negocio', () => {
    expect(ids('corte de pelo')).toEqual([]);
    expect(ids('barbería en Marbella')).toEqual([]);
  });

  it('lo que sobra del nombre es el servicio', () => {
    const playa = [
      {
        id: 6,
        nombre: 'Demo Playa',
        empresa: 'Bookmy Free Demo',
        lugar: 'Benalmadena',
      },
    ];
    expect(servicioSinNegocio('corte de pelo en Demo Playa', playa)).toBe(
      'corte de pelo',
    );
    expect(servicioSinNegocio('¿Qué servicios tiene Demo Playa?', playa)).toBe(
      '',
    );
    expect(
      servicioSinNegocio('What services does Demo Playa have?', playa),
    ).toBe('');
    expect(
      servicioSinNegocio('¿Tiene Barbería Paco arreglo de barba?', [
        { id: 30, nombre: 'Barbería Paco', empresa: null, lugar: 'Málaga' },
      ]),
    ).toBe('arreglo de barba');
  });

  it('pedir cita, el horario o la dirección no es un servicio, ni la ciudad de la sede', () => {
    const playa = [
      {
        id: 6,
        nombre: 'Demo Playa',
        empresa: 'Bookmy Free Demo',
        lugar: 'Benalmadena',
      },
    ];
    for (const pedido of [
      'horario de Demo Playa',
      'quiero una cita en Demo Playa mañana',
      'reservar en Demo Playa por la tarde',
      '¿Cuál es la dirección de Demo Playa?',
      '¿Cuándo abre Demo Playa?',
      'Demo Playa phone',
      'What are the opening hours of Demo Playa?',
      'Demo Playa en Benalmádena',
    ]) {
      expect(servicioSinNegocio(pedido, playa)).toBe('');
    }
    expect(
      servicioSinNegocio('corte de pelo en Demo Playa por la tarde', playa),
    ).toBe('corte de pelo');
    expect(
      servicioSinNegocio(
        '¿Cuánto cuesta un corte de pelo en Demo Playa?',
        playa,
      ),
    ).toBe('corte de pelo');
    expect(servicioSinNegocio('Glow en Málaga', [glow[2]])).toBe('');
  });

  it('sin días, horas ni números: «el viernes», «a las 5», «el 21», «next Friday»', () => {
    const playa = [
      {
        id: 6,
        nombre: 'Demo Playa',
        empresa: 'Bookmy Free Demo',
        lugar: lugarDeSede({
          municipio: 'Benalmadena',
          localidad: 'Arroyo de la Miel',
          provincia: 'Malaga',
          direccion: 'Avenida Antonio Machado 20, Benalmadena',
        }),
      },
    ];
    for (const [pedido, servicio] of [
      ['quiero una cita en Demo Playa el viernes', ''],
      ['cita en Demo Playa para el lunes', ''],
      ['Demo Playa el 21', ''],
      ['Demo Playa next Friday', ''],
      ['quiero reservar en Demo Playa pasado mañana', ''],
      ['Demo Playa esta semana', ''],
      ['¿A qué hora abre Demo Playa el sábado?', ''],
      ['Demo Playa a las 10:30h', ''],
      ['¿Tiene Demo Playa pedicura a las 5?', 'pedicura'],
      ['manicura en Demo Playa a las 10', 'manicura'],
      ['pedicura en Demo Playa el sábado por la mañana', 'pedicura'],
      ['masaje en Demo Playa sobre las 6', 'masaje'],
      ['What does a haircut cost at Demo Playa?', 'haircut'],
      ['corte de pelo en Demo Playa a las cinco y media', 'corte de pelo'],
      /* «uñas» no es el artículo «unas» */
      ['uñas de gel en Demo Playa', 'uñas de gel'],
      /* a primera o última hora, lo antes posible, los sábados */
      ['masaje relajante en Demo Playa a primera hora', 'masaje relajante'],
      ['masaje relajante en Demo Playa a última hora', 'masaje relajante'],
      ['corte de pelo en Demo Playa lo antes posible', 'corte de pelo'],
      ['haircut at Demo Playa as soon as possible', 'haircut'],
      ['manicura en Demo Playa los sábados', 'manicura'],
      /* «buena» no es parte del servicio */
      ['una buena manicura en Demo Playa', 'manicura'],
    ]) {
      expect({ pedido, servicio: servicioSinNegocio(pedido, playa) }).toEqual({
        pedido,
        servicio,
      });
    }
    /* Su sector dicho de otra forma tampoco es el servicio. */
    expect(
      servicioSinNegocio('corte de pelo en la peluquería de Paco', [
        { id: 30, nombre: 'Barbería Paco', empresa: null, lugar: 'Málaga' },
      ]),
    ).toBe('corte de pelo');
  });

  it('el tipo de negocio dicho de otra forma nombra; un servicio parecido, no', () => {
    const paco = {
      id: 30,
      nombre: 'Barbería Paco',
      empresa: null,
      lugar: 'Málaga',
    };
    const relax = {
      id: 50,
      nombre: 'Spa Relax',
      empresa: null,
      lugar: 'Málaga',
    };
    const centro = {
      id: 45,
      nombre: 'Barbería Centro',
      empresa: null,
      lugar: 'Málaga',
    };
    const de = (pedido: string, sedes: Array<typeof paco>) =>
      sedesNombradas(pedido, sedes).map((s) => s.id);
    expect(de('la peluquería de Paco', [paco])).toEqual([30]);
    expect(de('el salón de Paco', [paco])).toEqual([30]);
    expect(de('Paco', [paco])).toEqual([]);
    /* «masajes» también es un servicio: no vale por «spa». */
    expect(de('masajes relax', [relax])).toEqual([]);
    /* Lo que distingue a Barbería Centro es un nombre corriente de local. */
    expect(de('la peluquería del centro', [centro])).toEqual([]);
  });

  it('un nombre con una sola palabra que lo distinga no se lleva una búsqueda corriente', () => {
    const negocio = (
      id: number,
      nombre: string,
      empresa: string | null,
      lugar: string,
    ) => ({ id, nombre, empresa, lugar });
    const de = (pedido: string, sedes: ReturnType<typeof negocio>[]) =>
      sedesNombradas(pedido, sedes).map((s) => s.id);

    /* Como en la base de datos de pruebas. */
    const prueba = negocio(
      19,
      'Sede prueba',
      'QORE Import Test bf32d9e0',
      lugarDeSede({ direccion: 'Calle Prueba 1, Torremolinos' }),
    );
    expect(de('clase de prueba', [prueba])).toEqual([]);
    expect(de('Sede prueba', [prueba])).toEqual([19]);
    const demos = [
      negocio(
        5,
        'Demo Centro',
        'Bookmy Free Demo',
        lugarDeSede({
          municipio: 'Malaga',
          localidad: 'Centro',
          provincia: 'Malaga',
          direccion: 'Calle Larios 5, Malaga',
        }),
      ),
      negocio(
        6,
        'Demo Playa',
        'Bookmy Free Demo',
        lugarDeSede({
          municipio: 'Benalmadena',
          localidad: 'Arroyo de la Miel',
          provincia: 'Malaga',
          direccion: 'Avenida Antonio Machado 20, Benalmadena',
        }),
      ),
    ];
    expect(de('masaje demo', demos)).toEqual([]);
    expect(de('demo', demos)).toEqual([]);
    expect(de('Demo Centro', demos)).toEqual([5]);
    expect(de('Demo Playa', demos)).toEqual([6]);
    expect(de('Bookmy Free Demo', demos)).toEqual([5, 6]);

    for (const [nombre, empresa, pedido] of [
      ['Peluquería Infantil', null, 'corte de pelo infantil'],
      ['Spa Relax', null, 'masaje relax'],
      ['Clínica Dental', null, 'limpieza dental'],
      ['Belle', 'Belle Beauty', 'tratamiento de belleza'],
    ] as const) {
      const una = [negocio(40, nombre, empresa, 'Málaga')];
      expect(de(pedido, una)).toEqual([]);
      expect(de(nombre, una)).toEqual([40]);
    }
  });
});

describe('CatalogoAsistenteService.buscarServicios · un negocio por su nombre', () => {
  interface Negocio {
    id: number;
    nombre: string;
    empresa: string;
    municipio: string;
    localidad?: string;
    provincia?: string;
    direccion?: string;
    km: number;
    servicios: Array<{
      id: number;
      nombre: string;
      descripcion: string;
      /** su nombre en inglés, si lo tiene */
      en?: string;
      /** su categoría (category_id), si la tiene */
      categoria?: number;
    }>;
  }
  type Texto = { contains: string };
  type FiltroServicio = {
    OR?: Array<{
      translations: {
        some: { OR: Array<{ name?: Texto; description?: Texto }> };
      };
    }>;
    translations?: { some: { name: Texto } };
    categoryId?: { in: number[] };
  };
  const tiene = (valor: string, f?: Texto) =>
    !!f && valor.toLowerCase().includes(f.contains.toLowerCase());
  const cumple = (
    s: { nombre: string; descripcion: string; en?: string; categoria?: number },
    f: FiltroServicio,
  ) => {
    /* El nombre vale en cualquiera de sus idiomas, como en la base de datos. */
    const nombre = (c?: Texto) => tiene(s.nombre, c) || tiene(s.en ?? '', c);
    return (
      (!f.OR ||
        f.OR.some((t) =>
          t.translations.some.OR.some(
            (c) => nombre(c.name) || tiene(s.descripcion, c.description),
          ),
        )) &&
      (!f.translations || nombre(f.translations.some.name)) &&
      (!f.categoryId ||
        (s.categoria !== undefined && f.categoryId.in.includes(s.categoria)))
    );
  };
  /* Las categorías de la base de datos de pruebas (category_translation)
     de los servicios de Bookmy Free Demo. */
  const CATEGORIAS = [
    { categoryId: 11, language: 'es', name: 'Manicura' },
    { categoryId: 11, language: 'en', name: 'Manicure' },
    { categoryId: 12, language: 'es', name: 'Masajes corporales' },
    { categoryId: 12, language: 'en', name: 'Body Massages' },
    { categoryId: 13, language: 'es', name: 'Pedicura' },
    { categoryId: 13, language: 'en', name: 'Pedicure' },
    { categoryId: 14, language: 'es', name: 'Peluquería' },
    { categoryId: 14, language: 'en', name: 'Hair Salon' },
    { categoryId: 17, language: 'es', name: 'Tratamientos faciales' },
    { categoryId: 17, language: 'en', name: 'Facial Treatments' },
  ];

  /** Base de datos de mentira que aplica los filtros de texto de verdad. */
  function montarNegocios(negocios: Negocio[]) {
    const fila = (n: Negocio) => ({
      id: n.id,
      nombre: n.nombre,
      direccion: n.direccion ?? `Calle ${n.id}, ${n.municipio}`,
      provincia: n.provincia ?? null,
      municipio: n.municipio,
      localidad: n.localidad ?? null,
      latitud: USUARIO.lat + n.km / 111,
      longitud: USUARIO.lng,
      empresa: { nombre: n.empresa },
    });
    const prisma = {
      sede: {
        findMany: jest.fn(
          (q: {
            where: {
              serviceSedeProfesional?: {
                some: { service: { is: FiltroServicio } };
              };
              OR?: Array<{
                nombre?: Texto;
                empresa?: { is: { nombre: Texto } };
              }>;
            };
            take: number;
          }) => {
            const { serviceSedeProfesional, OR } = q.where;
            /* Como la consulta de verdad: por id y con su tope. */
            return Promise.resolve(
              negocios
                .filter((n) =>
                  serviceSedeProfesional
                    ? n.servicios.some((s) =>
                        cumple(s, serviceSedeProfesional.some.service.is),
                      )
                    : (OR ?? []).some(
                        (c) =>
                          tiene(n.nombre, c.nombre) ||
                          tiene(n.empresa, c.empresa?.is.nombre),
                      ),
                )
                .sort((a, b) => a.id - b.id)
                .slice(0, q.take)
                .map(fila),
            );
          },
        ),
      },
      service: {
        findMany: jest.fn(
          (
            q: {
              where: { serviceSedeProfesional: { some: { sedeId: number } } };
            } & { where: FiltroServicio },
          ) => {
            const n = negocios.find(
              (x) => x.id === q.where.serviceSedeProfesional.some.sedeId,
            );
            return Promise.resolve(
              (n?.servicios ?? [])
                .filter((s) => cumple(s, q.where))
                .map((s) => ({
                  id: s.id,
                  imagenes: [],
                  translations: [
                    {
                      language: 'es',
                      name: s.nombre,
                      description: s.descripcion,
                    },
                    ...(s.en
                      ? [{ language: 'en', name: s.en, description: null }]
                      : []),
                  ],
                  prices: [{ amount: 18, duration: 30, currency: 'EUR' }],
                  category: null,
                  serviceSedeProfesional: [
                    {
                      sede: {
                        ...fila(n!),
                        imagenes: [],
                        empresa: {
                          nombre: n!.empresa,
                          logo: null,
                          country: { moneda: 'EUR' },
                        },
                      },
                    },
                  ],
                })),
            );
          },
        ),
        findFirst: jest.fn((q: { where: FiltroServicio }) =>
          Promise.resolve(
            negocios
              .flatMap((n) => n.servicios)
              .find((s) => cumple(s, q.where)) ?? null,
          ),
        ),
      },
      resena: { groupBy: jest.fn().mockResolvedValue([]) },
      categoryTranslation: {
        findMany: jest.fn().mockResolvedValue(CATEGORIAS),
      },
    };
    return new CatalogoAsistenteService(prisma as unknown as PrismaService);
  }

  /* Como en la base de datos de pruebas: las descripciones llevan el
     nombre de la empresa («… en Bookmy Free Demo»), los nombres están
     también en inglés y cada uno tiene su categoría. */
  const carta: Array<[string, string, number]> = [
    ['Corte de pelo', 'Haircut', 14],
    ['Color y mechas', 'Color and highlights', 14],
    ['Manicura semipermanente', 'Gel manicure', 11],
    ['Pedicura spa', 'Spa pedicure', 13],
    ['Tratamiento facial', 'Facial treatment', 17],
    ['Masaje relajante', 'Relaxing massage', 12],
  ];
  const demo = (
    id: number,
    nombre: string,
    municipio: string,
    km: number,
    lugar: Pick<Negocio, 'localidad' | 'provincia' | 'direccion'>,
  ): Negocio => ({
    id,
    nombre,
    empresa: 'Bookmy Free Demo',
    municipio,
    km,
    ...lugar,
    servicios: carta.map(([es, en, categoria], i) => ({
      id: 191 + i,
      nombre: es,
      descripcion: `${es} en Bookmy Free Demo`,
      en,
      categoria,
    })),
  });
  const demos = [
    demo(5, 'Demo Centro', 'Malaga', 0.05, {
      localidad: 'Centro',
      provincia: 'Malaga',
      direccion: 'Calle Larios 5, Malaga',
    }),
    demo(6, 'Demo Playa', 'Benalmadena', 9, {
      localidad: 'Arroyo de la Miel',
      provincia: 'Malaga',
      direccion: 'Avenida Antonio Machado 20, Benalmadena',
    }),
  ];
  const barberia = (id: number, nombre: string, km: number) => ({
    id,
    nombre,
    empresa: `${nombre} SL`,
    municipio: 'Malaga',
    km,
    servicios: [
      {
        id: id * 10,
        nombre: 'Corte de pelo',
        descripcion: `Corte clásico en ${nombre}`,
      },
      {
        id: id * 10 + 1,
        nombre: 'Arreglo de barba',
        descripcion: `Barba en ${nombre}`,
      },
    ],
  });
  const barberias = [
    barberia(31, 'Barbería Juan', 0.2),
    barberia(32, 'Barbería El Puerto', 0.4),
    barberia(30, 'Barbería Paco', 3),
    barberia(33, 'Barbería Corte', 0.3),
  ];
  /* Los de la revisión: nombres que también son un tipo de negocio. */
  const negocio = (
    id: number,
    nombre: string,
    empresa: string,
    servicios: string[],
    km: number,
  ): Negocio => ({
    id,
    nombre,
    empresa,
    municipio: 'Malaga',
    km,
    servicios: servicios.map((s, i) => ({
      id: id * 10 + i,
      nombre: s,
      descripcion: `${s} en ${nombre}`,
    })),
  });
  const corteYBarba = ['Corte de pelo', 'Arreglo de barba'];
  const otros = [
    negocio(30, 'Barbería Paco', 'Barbería Paco SL', corteYBarba, 3),
    negocio(31, 'Barbería Juan', 'Barbería Juan SL', corteYBarba, 0.2),
    negocio(
      40,
      'Clínica Dental',
      'Clínica Dental SL',
      ['Limpieza dental', 'Blanqueamiento'],
      2,
    ),
    negocio(
      41,
      'Sonrisas Málaga',
      'Sonrisas SL',
      ['Limpieza dental', 'Ortodoncia'],
      1,
    ),
    negocio(
      42,
      'Centro de Estética',
      'Estética Global SL',
      ['Limpieza facial', 'Depilación láser'],
      2,
    ),
    negocio(
      43,
      'Glow Beauty',
      'Glow SL',
      ['Limpieza facial', 'Depilación láser'],
      1,
    ),
    negocio(
      44,
      'Salón María Belleza',
      'María Belleza SL',
      ['Corte de pelo', 'Peinado'],
      4,
    ),
    negocio(45, 'Barbería Centro', 'Barbería Centro SL', corteYBarba, 5),
  ];
  const todos = [...demos, ...otros];

  const buscar = (
    negocios: Negocio[],
    texto: string,
    extra: { ciudad?: string; lat?: number | null; lng?: number | null } = {},
  ) =>
    montarNegocios(negocios).buscarServicios({
      texto,
      idioma: 'es',
      ...USUARIO,
      ...extra,
    });
  type Resultado = Awaited<ReturnType<typeof buscar>>;
  /** Las sedes de las opciones, en el orden en que salen. */
  const sedesDe = (r: Resultado) => [
    ...new Set(r.opciones.map((o) => o.sedeId)),
  ];
  /** [sede, servicio] de cada opción. */
  const pares = (r: Resultado) => r.opciones.map((o) => [o.sedeId, o.servicio]);

  it('«¿Qué servicios tiene Demo Playa?» enseña solo los de Demo Playa (es y en)', async () => {
    for (const texto of [
      '¿Qué servicios tiene Demo Playa?',
      'Demo Playa',
      'What services does Demo Playa have?',
    ]) {
      const r = await buscar(demos, texto);
      expect(r.opciones).toHaveLength(6);
      expect(new Set(r.opciones.map((o) => o.sedeId))).toEqual(new Set([6]));
      expect(r.sedesPorNombre.map((s) => s.sedeId)).toEqual([6]);
      expect(r.negocioNombrado).toEqual({ servicio: null });
    }
  });

  it('«corte de pelo en Demo Playa» es ese servicio en ese negocio', async () => {
    const r = await buscar(demos, 'corte de pelo en Demo Playa');
    expect(r.opciones.map((o) => [o.sedeId, o.servicio])).toEqual([
      [6, 'Corte de pelo'],
    ]);
    expect(r.negocioNombrado).toEqual({ servicio: 'corte de pelo' });
  });

  it('el horario o una cita en Demo Playa enseñan su carta; lo que no tiene, también (marcado)', async () => {
    for (const texto of [
      'horario de Demo Playa',
      'quiero una cita en Demo Playa mañana',
    ]) {
      const r = await buscar(demos, texto);
      expect(r.opciones).toHaveLength(6);
      expect(new Set(r.opciones.map((o) => o.sedeId))).toEqual(new Set([6]));
      expect(r.negocioNombrado).toEqual({ servicio: null });
    }
    const tinte = await buscar(demos, '¿Tiene Demo Playa tinte?');
    expect(tinte.opciones).toHaveLength(6);
    expect(new Set(tinte.opciones.map((o) => o.sedeId))).toEqual(new Set([6]));
    expect(tinte.negocioNombrado).toEqual({
      servicio: 'tinte',
      noEncontrado: true,
    });
  });

  it('la empresa nombra todas sus sedes (y ningún otro negocio)', async () => {
    const r = await buscar([...demos, ...barberias], 'Bookmy Free Demo');
    expect(r.sedesPorNombre.map((x) => x.sedeId)).toEqual([5, 6]);
    expect(r.opciones.every((o) => [5, 6].includes(o.sedeId))).toBe(true);
    const corte = await buscar(
      [...demos, ...barberias],
      'corte de pelo en Bookmy Free Demo',
    );
    expect(corte.opciones.map((o) => o.sedeId)).toEqual([5, 6]);
  });

  it('«Barbería Paco» entre otras barberías: solo Barbería Paco, aunque esté más lejos', async () => {
    const r = await buscar(barberias, 'Barbería Paco');
    expect(new Set(r.opciones.map((o) => o.sedeId))).toEqual(new Set([30]));
    const barba = await buscar(
      barberias,
      '¿Tiene Barbería Paco arreglo de barba?',
    );
    expect(barba.opciones.map((o) => [o.sedeId, o.servicio])).toEqual([
      [30, 'Arreglo de barba'],
    ]);
  });

  it('un servicio que se llama así gana a un negocio con esa palabra', async () => {
    const r = await buscar(barberias, 'corte de pelo');
    expect(r.negocioNombrado).toBeUndefined();
    expect(new Set(r.opciones.map((o) => o.sedeId))).toEqual(
      new Set([30, 31, 32, 33]),
    );
  });

  it('palabra a palabra, la del nombre de un negocio no vale en la descripción', async () => {
    /* «Demo» está en todas las descripciones, pero no nombra ningún negocio. */
    const r = await buscar(demos, 'masaje Demo');
    expect(r.negocioNombrado).toBeUndefined();
    expect(r.opciones.map((o) => o.servicio)).toEqual([
      'Masaje relajante',
      'Masaje relajante',
    ]);
  });

  /* Los casos de la revisión de la ronda 3 (F-J, F-K) y de la prueba con
     el modelo de verdad (API109-01, API109-09). */

  describe('el día, la hora o el relleno no son el servicio', () => {
    it('«Demo Playa el viernes», «el 21», «next Friday»: su carta, sin «no lo tiene»', async () => {
      for (const texto of [
        'Demo Playa viernes',
        'Demo Playa sábado',
        'Demo Playa mañana',
        'Demo Playa hoy',
        'Demo Playa el 21',
        'Demo Playa 21/12',
        'Demo Playa next Friday',
        'Demo Playa esta semana',
        'Demo Playa el fin de semana',
        'quiero una cita en Demo Playa el viernes',
        'cita en Demo Playa para el lunes',
        'quiero reservar en Demo Playa pasado mañana',
        '¿A qué hora abre Demo Playa el sábado?',
        'Demo Playa horario',
        'Demo Playa precios',
        'Demo Playa dirección',
        'cita para dos personas en Demo Playa',
        'lo más barato de Demo Playa',
      ]) {
        const r = await buscar(demos, texto);
        expect({ texto, nombrado: r.negocioNombrado }).toEqual({
          texto,
          nombrado: { servicio: null },
        });
        expect(r.opciones).toHaveLength(6);
        expect(sedesDe(r)).toEqual([6]);
      }
    });

    it('el servicio dicho con un día o una hora sí se encuentra', async () => {
      for (const [texto, servicio, encontrado] of [
        ['manicura Demo Playa a las 10', 'manicura', 'Manicura semipermanente'],
        [
          'manicura en Demo Playa a las 10',
          'manicura',
          'Manicura semipermanente',
        ],
        ['manicura Demo Playa 10:00', 'manicura', 'Manicura semipermanente'],
        [
          'manicura en Demo Playa a las cinco y media',
          'manicura',
          'Manicura semipermanente',
        ],
        ['¿Tiene Demo Playa pedicura a las 5?', 'pedicura', 'Pedicura spa'],
        ['pedicura Demo Playa 17:00', 'pedicura', 'Pedicura spa'],
        [
          'pedicura en Demo Playa el sábado por la mañana',
          'pedicura',
          'Pedicura spa',
        ],
        ['masaje en Demo Playa sobre las 6', 'masaje', 'Masaje relajante'],
        ['el mejor masaje de Demo Playa', 'masaje', 'Masaje relajante'],
        /* Palabra a palabra y sin la «s»: «manicuras» encuentra «manicura». */
        ['manicuras en Demo Playa', 'manicuras', 'Manicura semipermanente'],
        /* El nombre en inglés también cuenta. */
        ['What does a haircut cost at Demo Playa?', 'haircut', 'Corte de pelo'],
      ]) {
        const r = await buscar(demos, texto);
        expect({
          texto,
          nombrado: r.negocioNombrado,
          opciones: pares(r),
        }).toEqual({
          texto,
          nombrado: { servicio },
          opciones: [[6, encontrado]],
        });
      }
    });

    /* CAT-1: con dos palabras o más que la frase no encuentra, se busca
       palabra a palabra (antes no, si todas tenían 4 letras o más). */
    it('lo que la frase no encuentra se busca palabra a palabra', async () => {
      for (const [texto, servicios] of [
        ['corte para mi hijo en Demo Playa', ['Corte de pelo']],
        ['color rubio en Demo Playa', ['Color y mechas']],
        [
          'masaje facial en Demo Playa',
          ['Tratamiento facial', 'Masaje relajante'],
        ],
        ['masaje relajante en Demo Playa a primera hora', ['Masaje relajante']],
        ['masaje relajante en Demo Playa a última hora', ['Masaje relajante']],
        [
          'manicura semipermanente francesa en Demo Playa',
          ['Manicura semipermanente'],
        ],
        ['pedicura completa en Demo Playa', ['Pedicura spa']],
        ['masaje relajante para regalar en Demo Playa', ['Masaje relajante']],
        ['corte de pelo en Demo Playa lo antes posible', ['Corte de pelo']],
      ] as const) {
        const r = await buscar(demos, texto);
        expect({
          texto,
          noEncontrado: r.negocioNombrado?.noEncontrado,
          servicios: r.opciones.map((o) => o.servicio),
        }).toEqual({ texto, servicios });
      }
      const paco = await buscar(todos, 'corte degradado en Barbería Paco');
      expect(paco.negocioNombrado?.noEncontrado).toBeUndefined();
      expect(pares(paco)).toEqual([[30, 'Corte de pelo']]);
    });

    it('lo que de verdad no tiene sigue marcado', async () => {
      const r = await buscar(demos, 'uñas de gel en Demo Playa');
      expect(r.negocioNombrado).toEqual({
        servicio: 'uñas de gel',
        noEncontrado: true,
      });
      expect(r.opciones).toHaveLength(6);
      expect(sedesDe(r)).toEqual([6]);
    });
  });

  describe('su tipo de negocio dicho de otra forma', () => {
    it('«la peluquería de Paco» es Barbería Paco', async () => {
      for (const texto of [
        'la peluquería de Paco',
        'peluquería de Paco',
        'la barbería de Paco',
        'el salón de Paco',
      ]) {
        const r = await buscar(todos, texto);
        expect({
          texto,
          nombrado: r.negocioNombrado,
          sedes: sedesDe(r),
        }).toEqual({ texto, nombrado: { servicio: null }, sedes: [30] });
      }
      for (const texto of [
        'corte de pelo en la peluquería de Paco',
        'corte peluquería Paco',
      ]) {
        const r = await buscar(todos, texto);
        expect({ texto, opciones: pares(r) }).toEqual({
          texto,
          opciones: [[30, 'Corte de pelo']],
        });
      }
      const maria = await buscar(todos, 'peluquería de María');
      expect(sedesDe(maria)).toEqual([44]);
    });

    it('una palabra corriente sola sigue sin nombrar un negocio', async () => {
      const r = await buscar(todos, 'Paco');
      expect(r.negocioNombrado).toBeUndefined();
    });
  });

  describe('un tipo de negocio que también es el nombre de uno', () => {
    it('«Busco una barbería en el centro»: las barberías, con Barbería Centro entre ellas', async () => {
      for (const [texto, ciudad] of [
        ['Busco una barbería en el centro', undefined],
        ['barbería en el centro', undefined],
        ['barbería centro', undefined],
        /* como lo pasa el modelo */
        ['barbería', 'centro'],
      ] as const) {
        const r = await buscar(todos, texto, { ciudad });
        expect({ texto, ciudad, nombrado: r.negocioNombrado }).toEqual({
          texto,
          ciudad,
        });
        expect(sedesDe(r)).toEqual(expect.arrayContaining([45, 31, 30]));
      }
      /* Primero las de ese tipo: las barberías y el salón (su misma
         familia), de la más cercana a la más lejana; detrás, Demo Centro
         y Demo Playa, que también cortan el pelo. */
      const tipo = await buscar(todos, 'Busco una barbería en el centro');
      expect(sedesDe(tipo)).toEqual([31, 30, 44, 45, 5, 6]);
      expect(tipo.opciones.map((o) => [o.sedeId, o.delTipo])).toEqual([
        [31, true],
        [30, true],
        [44, true],
        [45, true],
        [5, false],
        [6, false],
      ]);
      /* Con la zona en la ciudad, primero las de esa zona; dentro de cada
         grupo, primero las barberías. */
      const zona = await buscar(todos, 'barbería', { ciudad: 'centro' });
      expect(sedesDe(zona)).toEqual([45, 5, 31, 30, 44, 6]);
    });

    it('«una buena clínica dental», «a good dental clinic»: la valoración no es el servicio', async () => {
      for (const texto of [
        'busco una buena clínica dental',
        'una buena clínica dental en Málaga',
        'a good dental clinic',
        'una clínica dental buena',
      ]) {
        const r = await buscar(todos, texto);
        expect({
          texto,
          nombrado: r.negocioNombrado,
          sedes: sedesDe(r),
        }).toEqual({ texto, sedes: [41, 40] });
      }
      const barberia = await buscar(todos, 'una barbería buena en el centro');
      expect(sedesDe(barberia).slice(0, 4)).toEqual([31, 30, 44, 45]);
      const estetica = await buscar(todos, 'un buen centro de estética');
      expect(sedesDe(estetica)).toEqual([43, 42]);
    });

    it('«Busco una clínica dental en Málaga» no esconde Sonrisas Málaga, que está más cerca', async () => {
      for (const [texto, ciudad] of [
        ['Busco una clínica dental en Málaga', undefined],
        ['clínica dental', 'Málaga'],
        ['clínica dental', undefined],
      ] as const) {
        const r = await buscar(todos, texto, { ciudad });
        expect({
          texto,
          ciudad,
          nombrado: r.negocioNombrado,
          sedes: sedesDe(r),
        }).toEqual({ texto, ciudad, sedes: [41, 40] });
      }
    });

    it('«un centro de estética en Málaga» no esconde Glow Beauty', async () => {
      for (const [texto, ciudad] of [
        ['un centro de estética en Málaga', undefined],
        ['centro de estética', 'Málaga'],
      ] as const) {
        const r = await buscar(todos, texto, { ciudad });
        expect({
          texto,
          ciudad,
          nombrado: r.negocioNombrado,
          sedes: sedesDe(r),
        }).toEqual({ texto, ciudad, sedes: [43, 42] });
      }
    });

    it('con un servicio, ese servicio en los de ese tipo', async () => {
      const limpieza = await buscar(todos, 'limpieza en una clínica dental');
      expect(pares(limpieza)).toEqual([
        [41, 'Limpieza dental'],
        [40, 'Limpieza dental'],
      ]);
      const orto = await buscar(todos, 'ortodoncia en clínica dental');
      expect(pares(orto)).toEqual([[41, 'Ortodoncia']]);
      /* El que se llama así va el primero de los negocios por su nombre. */
      expect(orto.sedesPorNombre[0].sedeId).toBe(40);
    });

    it('escrito como su nombre, o con lo que lo distingue, es ese negocio', async () => {
      for (const [texto, id] of [
        ['Clínica Dental', 40],
        ['¿Qué servicios tiene Clínica Dental?', 40],
        ['Centro de Estética', 42],
        ['Estética Global', 42],
        ['Barbería Centro', 45],
        ['Barbería Paco', 30],
      ] as const) {
        const r = await buscar(todos, texto);
        expect({
          texto,
          nombrado: r.negocioNombrado,
          sedes: sedesDe(r),
        }).toEqual({ texto, nombrado: { servicio: null }, sedes: [id] });
      }
    });
  });

  describe('el nombre en la ciudad (el modelo a veces lo pone ahí)', () => {
    it('«tinte» y la ciudad «Demo Playa»: su carta y que no lo tiene, como con el nombre en el texto', async () => {
      for (const [texto, ciudad, id] of [
        ['depilación láser', 'Demo Centro', 5],
        ['tinte', 'Demo Playa', 6],
      ] as const) {
        const r = await buscar(todos, texto, { ciudad });
        expect(r.negocioNombrado).toEqual({
          servicio: texto,
          noEncontrado: true,
        });
        expect(r.opciones).toHaveLength(6);
        expect(sedesDe(r)).toEqual([id]);
        expect(r.ciudadSinResultados).toBe(false);
      }
    });

    it('lo que sí tiene, o solo el nombre, aunque venga partido', async () => {
      const corte = await buscar(todos, 'corte de pelo', {
        ciudad: 'Demo Playa',
      });
      expect(corte.negocioNombrado).toEqual({ servicio: 'corte de pelo' });
      expect(pares(corte)).toEqual([[6, 'Corte de pelo']]);
      for (const [texto, ciudad, sedes] of [
        ['Demo', 'Playa', [6]],
        ['peluquería', 'Paco', [30]],
        ['servicio', 'Bookmy Free Demo', [5, 6]],
      ] as const) {
        const r = await buscar(todos, texto, { ciudad });
        expect({
          texto,
          ciudad,
          nombrado: r.negocioNombrado,
          sedes: sedesDe(r),
        }).toEqual({ texto, ciudad, nombrado: { servicio: null }, sedes });
      }
    });

    it('una ciudad de verdad sigue siendo una ciudad', async () => {
      const malaga = await buscar(todos, 'corte de pelo', { ciudad: 'Málaga' });
      expect(malaga.negocioNombrado).toBeUndefined();
      expect(sedesDe(malaga).length).toBeGreaterThan(1);
      /* «Málaga» no nombra Sonrisas Málaga. */
      const limpieza = await buscar(todos, 'limpieza dental', {
        ciudad: 'Málaga',
      });
      expect(limpieza.negocioNombrado).toBeUndefined();
      expect(sedesDe(limpieza)).toEqual([41, 40]);
      const benalmadena = await buscar(todos, 'manicura', {
        ciudad: 'Benalmádena',
      });
      expect(benalmadena.negocioNombrado).toBeUndefined();
      expect(benalmadena.opciones[0]).toMatchObject({
        sedeId: 6,
        enCiudad: true,
      });
      expect(benalmadena.ciudadSinResultados).toBe(false);
    });
  });

  it('una empresa con varias sedes: la tarjeta tiene sitio para todas', async () => {
    for (const [texto, ubicacion] of [
      ['Bookmy Free Demo', USUARIO],
      ['Bookmy Free Demo', { lat: null, lng: null }],
      [
        'Me da igual el servicio, enséñame lo que tiene Bookmy Free Demo',
        USUARIO,
      ],
    ] as const) {
      const r = await buscar(todos, texto, ubicacion);
      expect(r.negocioNombrado).toEqual({ servicio: null });
      expect(r.opciones).toHaveLength(6);
      expect(r.opciones.filter((o) => o.sedeId === 5)).toHaveLength(3);
      expect(r.opciones.filter((o) => o.sedeId === 6)).toHaveLength(3);
    }
  });

  it('las sedes con la ciudad en el nombre no dejan fuera al negocio que nombró', async () => {
    /* Más sedes «… Málaga» que el tope, y todas con un id más bajo. */
    const muchas = Array.from({ length: 210 }, (_, i) =>
      negocio(
        i + 1,
        `Estudio ${i + 1} Málaga`,
        `Estudio ${i + 1}`,
        ['Peinado'],
        1,
      ),
    );
    const paco = negocio(
      900,
      'Barbería Paco',
      'Barbería Paco SL',
      corteYBarba,
      3,
    );
    const r = await buscar([...muchas, paco], 'Barbería Paco', {
      ciudad: 'Málaga',
    });
    expect(r.negocioNombrado).toEqual({ servicio: null });
    expect(sedesDe(r)).toEqual([900]);
  });

  /* CAT-3: «Belleza» es de sector, pero también es parte de un nombre. */
  it('«Salon Maria Belleza» sin tildes: con mayúsculas o si nada más encuentra un nombre', async () => {
    for (const texto of [
      'Salon Maria Belleza',
      'salon maria belleza',
      '¿Qué servicios tiene Salon Maria Belleza?',
    ]) {
      const r = await buscar(todos, texto);
      expect({
        texto,
        nombrado: r.negocioNombrado,
        sedes: sedesDe(r),
      }).toEqual({ texto, nombrado: { servicio: null }, sedes: [44] });
    }
    const peinado = await buscar(todos, 'peinado en Salon Maria Belleza');
    expect(pares(peinado)).toEqual([[44, 'Peinado']]);
    /* Una palabra de sector sola sigue sin nombrar ningún negocio. */
    const belleza = await buscar(todos, 'algo de belleza');
    expect(belleza.negocioNombrado).toBeUndefined();
  });

  it('el nombre, sin tildes ni mayúsculas en los dos lados', async () => {
    for (const [texto, id] of [
      ['DEMO PLAYA', 6],
      ['Démo Plàya', 6],
      ['demo playa', 6],
      /* «Malaga» sin tilde es «Sonrisas Málaga», y al revés. */
      ['Sonrisas Malaga', 41],
      ['SONRISAS MÁLAGA', 41],
    ] as const) {
      const r = await buscar(todos, texto);
      expect({ texto, sedes: sedesDe(r) }).toEqual({ texto, sedes: [id] });
    }
  });

  /* APP-5 (mensajes 3216-3217 y 3252-3253): ningún servicio se llama
     «peluquería», pero es la categoría del corte y del color. Salía vacío
     y el modelo decía «todavía no hay peluquerías en Bookmy». */
  describe('lo que pidió es una categoría y ningún servicio se llama así', () => {
    it('«Busco una peluquería en Benalmádena»: los de Peluquería, primero Demo Playa', async () => {
      for (const texto of [
        'peluquería',
        'Peluquería',
        'peluqueria',
        'peluquerías',
        'una peluquería',
      ]) {
        const r = await buscar(todos, texto, { ciudad: 'Benalmádena' });
        expect({
          texto,
          nombrado: r.negocioNombrado,
          opciones: r.opciones.map((o) => [o.sedeId, o.servicioId, o.enCiudad]),
          ciudadSinResultados: r.ciudadSinResultados,
        }).toEqual({
          texto,
          opciones: [
            [6, 191, true],
            [6, 192, true],
            [5, 191, false],
            [5, 192, false],
          ],
          ciudadSinResultados: false,
        });
      }
    });

    it('«masajes» o «manicuras», que ningún servicio dice así: los de su categoría', async () => {
      const masajes = await buscar(todos, 'masajes');
      expect(pares(masajes)).toEqual([
        [5, 'Masaje relajante'],
        [6, 'Masaje relajante'],
      ]);
      const manicuras = await buscar(todos, 'manicuras');
      expect(pares(manicuras)).toEqual([
        [5, 'Manicura semipermanente'],
        [6, 'Manicura semipermanente'],
      ]);
    });

    it('cada palabra tiene que estar en la categoría: «peluquería canina» no es Peluquería', async () => {
      for (const texto of ['peluquería canina', 'peluquería para perros']) {
        const r = await buscar(todos, texto);
        expect({ texto, opciones: pares(r) }).toEqual({ texto, opciones: [] });
      }
    });

    it('la categoría solo cuenta si nada coincide: un servicio que lo dice gana', async () => {
      const rizos: Negocio = {
        ...negocio(46, 'Estudio Rizos', 'Rizos SL', [], 1),
        servicios: [
          {
            id: 460,
            nombre: 'Peinado',
            descripcion: 'Peinado de peluquería para eventos',
          },
        ],
      };
      const r = await buscar([...demos, rizos], 'peluquería');
      expect(pares(r)).toEqual([[46, 'Peinado']]);
    });
  });
});

describe('leerNegocio', () => {
  const sede = (
    id: number,
    nombre: string,
    empresa: string | null,
    lugar: string,
  ) => ({ id, nombre, empresa, lugar });
  const demos = [
    sede(
      5,
      'Demo Centro',
      'Bookmy Free Demo',
      lugarDeSede({
        municipio: 'Malaga',
        localidad: 'Centro',
        provincia: 'Malaga',
        direccion: 'Calle Larios 5, Malaga',
      }),
    ),
    sede(
      6,
      'Demo Playa',
      'Bookmy Free Demo',
      lugarDeSede({
        municipio: 'Benalmadena',
        localidad: 'Arroyo de la Miel',
        provincia: 'Malaga',
        direccion: 'Avenida Antonio Machado 20, Benalmadena',
      }),
    ),
  ];
  const centro = sede(45, 'Barbería Centro', 'Barbería Centro SL', 'Malaga');
  const dental = sede(40, 'Clínica Dental', 'Clínica Dental SL', 'Malaga');
  const sonrisas = sede(41, 'Sonrisas Málaga', 'Sonrisas SL', 'Malaga');
  const leer = (texto: string, ciudad: string | null) => {
    const r = leerNegocio(texto, ciudad, [...demos, centro, dental, sonrisas]);
    return {
      ids: r.sedes.map((s) => s.id),
      comoTipo: r.comoTipo,
      enLaCiudad: r.enLaCiudad,
    };
  };

  it('el nombre en el texto, en la ciudad o entre los dos', () => {
    expect(leer('corte de pelo en Demo Playa', 'Benalmádena')).toEqual({
      ids: [6],
      comoTipo: false,
      enLaCiudad: false,
    });
    for (const [texto, ciudad, ids] of [
      ['tinte', 'Demo Playa', [6]],
      ['depilación láser', 'demo centro', [5]],
      ['Demo', 'Playa', [6]],
      ['servicios', 'Bookmy Free Demo', [5, 6]],
    ] as const) {
      expect({ texto, ciudad, ...leer(texto, ciudad) }).toEqual({
        texto,
        ciudad,
        ids,
        comoTipo: false,
        enLaCiudad: true,
      });
    }
  });

  it('una ciudad o una zona de verdad no nombran ningún negocio', () => {
    for (const ciudad of [
      'Málaga',
      'MALAGA',
      'Benalmádena',
      'benalmadena',
      'Arroyo de la Miel',
      'centro',
    ]) {
      expect({ ciudad, ...leer('corte de pelo', ciudad) }).toEqual({
        ciudad,
        ids: [],
        comoTipo: false,
        enLaCiudad: false,
      });
    }
  });

  it('un tipo de negocio que también es un nombre', () => {
    for (const [texto, ciudad, ids] of [
      ['clínica dental', 'Málaga', [40]],
      ['Clínica dental', null, [40]],
      ['Busco una clínica dental en Málaga', null, [40]],
      ['barbería', 'centro', [45]],
      ['barbería en el centro', null, [45]],
      ['la mejor barbería del centro', null, [45]],
    ] as const) {
      expect({ texto, ciudad, ...leer(texto, ciudad) }).toEqual({
        texto,
        ciudad,
        ids,
        comoTipo: true,
        enLaCiudad: false,
      });
    }
    /* Escrito como un nombre propio, o con lo que lo distingue, es ese. */
    for (const [texto, ciudad, ids] of [
      ['Clínica Dental', 'Málaga', [40]],
      ['Barbería Centro', null, [45]],
      ['demo centro', null, [5]],
      ['sonrisas málaga', null, [41]],
    ] as const) {
      expect({ texto, ciudad, ...leer(texto, ciudad) }).toEqual({
        texto,
        ciudad,
        ids,
        comoTipo: false,
        enLaCiudad: false,
      });
    }
  });

  it('nombreCorriente: solo palabras corrientes y no escrito como un nombre propio', () => {
    expect(nombreCorriente('clínica dental', [dental])).toBe(true);
    expect(nombreCorriente('CLINICA dental', [dental])).toBe(true);
    expect(nombreCorriente('Clínica Dental', [dental])).toBe(false);
    expect(nombreCorriente('barbería del centro', [centro])).toBe(true);
    expect(nombreCorriente('demo centro', [demos[0]])).toBe(false);
    expect(nombreCorriente('clínica dental', [])).toBe(false);
  });
});

describe('palabrasSueltas y repartirPorSede', () => {
  it('palabra a palabra, también sin la «s» del plural', () => {
    expect(palabrasSueltas('manicuras')).toEqual(['manicuras', 'manicura']);
    expect(palabrasSueltas('colores')).toEqual(['colores', 'colore', 'color']);
    expect(palabrasSueltas('pedicura')).toEqual(['pedicura']);
    expect(palabrasSueltas('¿uñas de gel?')).toEqual(['uñas']);
    /* sin lo que nunca es un servicio */
    expect(palabrasSueltas('masaje relajante para regalar')).toEqual([
      'masaje',
      'relajante',
      'regalar',
    ]);
    expect(palabrasSueltas('busco una buena manicura')).toEqual(['manicura']);
  });

  it('la tarjeta se reparte entre las sedes y no cambia el orden', () => {
    const o = (sedeId: number, n: number) => ({ sedeId, n });
    const opciones = [
      o(5, 1),
      o(5, 2),
      o(5, 3),
      o(5, 4),
      o(6, 1),
      o(6, 2),
      o(7, 1),
    ];
    expect(repartirPorSede(opciones, 4)).toEqual([
      o(5, 1),
      o(5, 2),
      o(6, 1),
      o(7, 1),
    ]);
    expect(repartirPorSede(opciones, 2)).toEqual([o(5, 1), o(6, 1)]);
    /* Las de `primero` entran antes. */
    expect(repartirPorSede(opciones, 2, [7])).toEqual([o(5, 1), o(7, 1)]);
    expect(repartirPorSede(opciones, 10)).toEqual(opciones);
    expect(repartirPorSede([], 6)).toEqual([]);
  });
});
