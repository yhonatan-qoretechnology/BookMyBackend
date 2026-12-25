/* @nestjs/schedule solo trae ESM y Jest (CommonJS) no lo carga: el cron
   de festivos no se usa aquí. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));

import { AgendaAsistenteService } from './agenda.service';
import { FestivoService } from '../../data/festivo/festivo.service';
import { PrismaService } from '../../prisma/prisma.service';

/** Una sede de Madrid abierta de lunes a sábado, con una profesional. */
function montar() {
  const prisma = {
    sede: {
      findFirst: jest.fn().mockResolvedValue({
        id: 5,
        nombre: 'Demo Centro',
        direccion: 'Calle Larios 5, Malaga',
        horario: null,
        diasCerrado: null,
        HorarioSede: [1, 2, 3, 4, 5, 6].map((diaSemana) => ({
          diaSemana,
          horaApertura: '09:00',
          horaCierre: '20:00',
          activo: true,
        })),
        DiaCerradoSede: [],
        empresa: { country: { moneda: 'EUR' } },
      }),
      findUnique: jest.fn().mockResolvedValue({
        zonaHoraria: 'Europe/Madrid',
        country: null,
        empresa: null,
      }),
    },
    service: {
      findFirst: jest.fn().mockResolvedValue({
        id: 192,
        translations: [{ language: 'es', name: 'Color y mechas' }],
        prices: [{ amount: 55, duration: 90, currency: 'EUR' }],
      }),
    },
    serviceSedeProfesional: {
      findMany: jest.fn().mockResolvedValue([
        {
          serviceId: 192,
          tiempoAdicionalMinutos: 0,
          profesional: { id: 25, nombre: 'Lucia Fernandez' },
        },
      ]),
    },
    disponibilidadProfesional: { findMany: jest.fn().mockResolvedValue([]) },
    appointment: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const festivos = { findAll: jest.fn().mockResolvedValue([]) };
  const agenda = new AgendaAsistenteService(
    prisma as unknown as PrismaService,
    festivos as unknown as FestivoService,
  );
  return { agenda, prisma };
}

describe('AgendaAsistenteService.buscarHuecos · la fecha pedida', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    /* Miércoles 16 de diciembre de 2026, 10:00 en Madrid. */
    jest.setSystemTime(new Date('2026-12-16T09:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  const pedir = (fecha: string | null) =>
    montar().agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      fecha,
      soloEseDia: true,
      idioma: 'es',
    });

  it.each([
    ['viernes', '2026-12-18'],
    ['Friday', '2026-12-18'],
    ['mañana', '2026-12-17'],
    ['tomorrow', '2026-12-17'],
    ['pasado mañana', '2026-12-18'],
    ['2026-12-21', '2026-12-21'],
    [null, '2026-12-16'],
  ])('«%s» busca el %s, en la hora de la sede', async (fecha, dia) => {
    const r = await pedir(fecha);
    expect(r).toMatchObject({ ok: true, diaPedido: dia, dia });
  });

  it('una fecha que no entiende o que ya pasó no busca hoy en silencio', async () => {
    const motivo = async (fecha: string) => {
      const r = await pedir(fecha);
      return r.ok ? null : r.motivo;
    };
    expect(await motivo('la semana que viene')).toMatch(
      /^No entiendo la fecha «la semana que viene»/,
    );
    expect(await motivo('2025-12-18')).toMatch(
      /^La fecha 2025-12-18 ya ha pasado: hoy es 2026-12-16/,
    );
  });
});

describe('AgendaAsistenteService.buscarHuecos · un servicio que nadie hace en la sede', () => {
  const sinNadie = () => {
    const m = montar();
    m.prisma.serviceSedeProfesional.findMany.mockResolvedValue([]);
    return m;
  };

  it('nombra el servicio y la sede (nombres e ids) y manda a volver a buscarlo', async () => {
    const r = await sinNadie().agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      fecha: null,
      idioma: 'es',
    });
    expect(r).toEqual({
      ok: false,
      motivo:
        '«Color y mechas» (servicio_id 192) no se puede reservar en Demo Centro (sede_id 5). Puede que esos ids no vayan juntos: vuelve a buscar el servicio con buscar_servicios y usa el sede_id y el servicio_id de la misma opción.',
    });
  });

  it('con un profesional, dice cuál no lo hace y dónde', async () => {
    const r = await sinNadie().agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      profesionalId: 31,
      fecha: null,
      idioma: 'es',
    });
    expect(r.ok ? null : r.motivo).toBe(
      'El profesional_id 31 no hace «Color y mechas» (servicio_id 192) en Demo Centro (sede_id 5). Búscalo sin profesional_id o mira con ver_sede quién lo hace.',
    );
  });
});

describe('AgendaAsistenteService.buscarHuecos · antelación y cita que se mueve (panel del negocio)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    /* Miércoles 16 de diciembre de 2026, 10:05 en Madrid. */
    jest.setSystemTime(new Date('2026-12-16T09:05:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  /** Las 10:15 de hoy en Madrid, en minutos. */
  const A_LAS_10_15 = 10 * 60 + 15;

  const probar = (
    m: ReturnType<typeof montar>,
    extra: { antelacionMin?: number | null; ignorarCitaId?: number | null },
  ) =>
    m.agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      fecha: '2026-12-16',
      soloEseDia: true,
      soloInicioMin: A_LAS_10_15,
      idioma: 'es',
      ...extra,
    });

  it('sin antelación (la app): las 10:15 están a menos de 30 min y no se ofrecen', async () => {
    const r = await probar(montar(), {});
    expect(r.ok && r.huecos).toEqual([]);
  });

  it('con antelación 0 (el negocio): las 10:15 se ofrecen, con su instante en la hora de Madrid', async () => {
    const r = await probar(montar(), { antelacionMin: 0 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.huecos).toHaveLength(1);
    expect(r.huecos[0].tramos[0].inicio.toISOString()).toBe(
      '2026-12-16T09:15:00.000Z',
    );
  });

  it('con antelación 0 tampoco se ofrece lo que ya empezó (las 10:00)', async () => {
    const m = montar();
    const r = await m.agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      fecha: '2026-12-16',
      soloEseDia: true,
      soloInicioMin: 10 * 60,
      idioma: 'es',
      antelacionMin: 0,
    });
    expect(r.ok && r.huecos).toEqual([]);
  });

  it('una antelación negativa cuenta como 0: nunca ofrece el pasado', async () => {
    const m = montar();
    const r = await m.agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      fecha: '2026-12-16',
      soloEseDia: true,
      soloInicioMin: 9 * 60 + 30,
      idioma: 'es',
      antelacionMin: -120,
    });
    expect(r.ok && r.huecos).toEqual([]);
  });

  /** Lucía tiene la cita 77 de 10:15 a 11:45 (hora de Madrid). */
  const conLaCita77 = () => {
    const m = montar();
    const cita = {
      id: 77,
      profesionalId: 25,
      sedeId: 5,
      serviceId: 192,
      horaInicio: new Date('2026-12-16T09:15:00Z'),
      horaFin: new Date('2026-12-16T10:45:00Z'),
    };
    m.prisma.appointment.findMany.mockImplementation(
      (args: { where: { id?: { not: number } } }) =>
        Promise.resolve(args.where.id?.not === cita.id ? [] : [cita]),
    );
    return m;
  };

  /** Lo que se le pidió a la base de datos al leer las citas. */
  const consultaDeCitas = (m: ReturnType<typeof montar>) =>
    (m.prisma.appointment.findMany.mock.calls[0] as unknown[])[0] as {
      where: Record<string, unknown>;
    };

  it('sin cita que ignorar, la cita 77 ocupa las 10:15 y la consulta no filtra por id', async () => {
    const m = conLaCita77();
    const r = await probar(m, { antelacionMin: 0 });
    expect(r.ok && r.huecos).toEqual([]);
    expect(consultaDeCitas(m).where).not.toHaveProperty('id');
  });

  it('ignorando la cita 77 (se va a mover), las 10:15 quedan libres', async () => {
    const m = conLaCita77();
    const r = await probar(m, { antelacionMin: 0, ignorarCitaId: 77 });
    expect(r.ok && r.huecos).toHaveLength(1);
    expect(consultaDeCitas(m).where).toMatchObject({ id: { not: 77 } });
  });
});

describe('AgendaAsistenteService.buscarHuecos · el panel del negocio: quién puede salir y sus herramientas', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    /* Miércoles 16 de diciembre de 2026, 10:00 en Madrid. */
    jest.setSystemTime(new Date('2026-12-16T09:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  const NEGOCIO = {
    verSede: 'ver_negocio',
    buscarServicios: 'buscar_servicio',
  };

  /** Lucía (25) y Marco (26) hacen el servicio en la sede. */
  const conDos = () => {
    const m = montar();
    m.prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      {
        serviceId: 192,
        tiempoAdicionalMinutos: 0,
        profesional: { id: 25, nombre: 'Lucia Fernandez' },
      },
      {
        serviceId: 192,
        tiempoAdicionalMinutos: 0,
        profesional: { id: 26, nombre: 'Marco Ruiz' },
      },
    ]);
    return m;
  };

  it('con las herramientas del negocio, los textos mandan a ellas (la app sigue con las suyas)', async () => {
    const m = montar();
    m.prisma.serviceSedeProfesional.findMany.mockResolvedValue([]);

    const r = await m.agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      fecha: null,
      idioma: 'es',
      nombresHerramientas: NEGOCIO,
    });
    const r2 = await m.agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      profesionalId: 31,
      fecha: null,
      idioma: 'es',
      nombresHerramientas: NEGOCIO,
    });

    expect(r.ok ? null : r.motivo).toBe(
      '«Color y mechas» (servicio_id 192) no se puede reservar en Demo Centro (sede_id 5). Puede que esos ids no vayan juntos: vuelve a buscar el servicio con buscar_servicio y usa el sede_id y el servicio_id de la misma opción.',
    );
    expect(r2.ok ? null : r2.motivo).toBe(
      'El profesional_id 31 no hace «Color y mechas» (servicio_id 192) en Demo Centro (sede_id 5). Búscalo sin profesional_id o mira con ver_negocio quién lo hace.',
    );
  });

  it('solo salen los profesionales que puede gestionar (y solo de ellos se leen las citas)', async () => {
    const m = conDos();

    const r = await m.agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      fecha: '2026-12-17',
      soloEseDia: true,
      idioma: 'es',
      antelacionMin: 0,
      maximo: 20,
      profesionalesPermitidos: [26],
    });

    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.huecos.length).toBeGreaterThan(0);
    expect([...new Set(r.huecos.map((h) => h.profesionalId))]).toEqual([26]);
    expect(m.prisma.appointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          profesionalId: { in: [26] },
        }) as unknown,
      }),
    );
  });

  it('si solo lo hacen profesionales que no puede gestionar, lo dice sin nombrarlos', async () => {
    const r = await conDos().agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      fecha: null,
      idioma: 'es',
      profesionalesPermitidos: [99],
    });

    expect(r).toEqual({
      ok: false,
      motivo:
        'Ese servicio, en esa sede, solo lo hacen profesionales que no puedes gestionar.',
    });
  });

  it('sin la lista (la app), cuentan todos los que lo hacen', async () => {
    const m = conDos();

    const r = await m.agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      fecha: '2026-12-17',
      soloEseDia: true,
      idioma: 'es',
    });

    expect(r.ok).toBe(true);
    expect(m.prisma.appointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          profesionalId: { in: [25, 26] },
        }) as unknown,
      }),
    );
  });

  it('con hora preferida a media jornada y 6 como máximo, la hora pedida sale', async () => {
    const r = await montar().agenda.buscarHuecos({
      sedeId: 5,
      servicioId: 192,
      fecha: '2026-12-17',
      soloEseDia: true,
      horaPreferida: '12:00',
      idioma: 'es',
      antelacionMin: 0,
      maximo: 6,
    });

    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.huecos.map((h) => h.inicioMin)).toEqual([
      675, 690, 705, 720, 735, 750,
    ]);
  });
});
