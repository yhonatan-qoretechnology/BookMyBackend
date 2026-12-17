import { PrismaService } from '../../prisma/prisma.service';
import {
  CatalogoAsistenteService,
  lugarDeSede,
  MAX_SERVICIOS_POR_SEDE,
  nombreEncaja,
  ordenarSedes,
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
    km: number;
    servicios: Array<{ id: number; nombre: string; descripcion: string }>;
  }
  type Texto = { contains: string };
  type FiltroServicio = {
    OR?: Array<{
      translations: {
        some: { OR: Array<{ name?: Texto; description?: Texto }> };
      };
    }>;
    translations?: { some: { name: Texto } };
  };
  const tiene = (valor: string, f?: Texto) =>
    !!f && valor.toLowerCase().includes(f.contains.toLowerCase());
  const cumple = (
    s: { nombre: string; descripcion: string },
    f: FiltroServicio,
  ) =>
    (!f.OR ||
      f.OR.some((t) =>
        t.translations.some.OR.some(
          (c) => tiene(s.nombre, c.name) || tiene(s.descripcion, c.description),
        ),
      )) &&
    (!f.translations || tiene(s.nombre, f.translations.some.name));

  /** Base de datos de mentira que aplica los filtros de texto de verdad. */
  function montarNegocios(negocios: Negocio[]) {
    const fila = (n: Negocio) => ({
      id: n.id,
      nombre: n.nombre,
      direccion: `Calle ${n.id}, ${n.municipio}`,
      provincia: null,
      municipio: n.municipio,
      localidad: null,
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
          }) => {
            const { serviceSedeProfesional, OR } = q.where;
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
    };
    return new CatalogoAsistenteService(prisma as unknown as PrismaService);
  }

  /* Como en la base de datos de pruebas: las descripciones llevan el
     nombre de la empresa («… en Bookmy Free Demo»). */
  const carta = [
    'Corte de pelo',
    'Color y mechas',
    'Manicura semipermanente',
    'Pedicura spa',
    'Tratamiento facial',
    'Masaje relajante',
  ];
  const demo = (id: number, nombre: string, municipio: string, km: number) => ({
    id,
    nombre,
    empresa: 'Bookmy Free Demo',
    municipio,
    km,
    servicios: carta.map((s, i) => ({
      id: 191 + i,
      nombre: s,
      descripcion: `${s} en Bookmy Free Demo`,
    })),
  });
  const demos = [
    demo(5, 'Demo Centro', 'Malaga', 0.05),
    demo(6, 'Demo Playa', 'Benalmadena', 9),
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
  const buscar = (negocios: Negocio[], texto: string) =>
    montarNegocios(negocios).buscarServicios({
      texto,
      idioma: 'es',
      ...USUARIO,
    });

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
});
