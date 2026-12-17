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
