import { PrismaService } from '../../prisma/prisma.service';
import {
  CatalogoAsistenteService,
  nombreEncaja,
  ordenarSedes,
  sedeEnCiudad,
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

/**
 * Base de datos de mentira: todas las sedes ofrecen «Corte de pelo»
 * (servicio 1). Devuelve las sedes por id, como la consulta de verdad, y
 * los servicios solo en las sedes que se le piden.
 */
function montar(sedes: SedeFalsa[], valoraciones: Record<number, number> = {}) {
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
          where: {
            serviceSedeProfesional: { some: { sedeId: { in: number[] } } };
          };
        }) => {
          const pedidas = new Set(
            q.where.serviceSedeProfesional.some.sedeId.in,
          );
          return Promise.resolve([
            {
              id: 1,
              imagenes: [],
              translations: [
                { language: 'es', name: 'Corte de pelo', description: null },
              ],
              prices: [{ amount: 15, duration: 30, currency: 'EUR' }],
              category: null,
              serviceSedeProfesional: sedes
                .filter((s) => pedidas.has(s.id))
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
            },
          ]);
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
