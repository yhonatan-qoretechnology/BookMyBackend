/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. El servicio lee los canales del asistente del negocio, que
   traen el turno entero (agenda, actividad); estas pruebas no usan ni el
   cron ni los eventos. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  accionesPorTipo,
  AdminAsistenteService,
  costeEstimadoUsd,
  esIdValido,
  precioDelModelo,
  PRECIOS_USD_POR_MILLON,
  sumaDeTokens,
  tokensPorModelo,
} from './admin.service';

const AHORA = new Date('2026-12-22T10:00:00Z');
const HOY = new Date('2026-12-22T00:00:00Z');
const DIA = 86_400_000;

/* Las formas de los filtros que manda el servicio (solo lo que se mira). */
interface FiltroMensajes {
  where: {
    rol?: string;
    error?: boolean;
    createdAt?: { gte: Date };
    herramientas?: unknown;
    conversacion?: { is: { canal: string | { in: string[] } } };
  };
}
interface FiltroReservas {
  where: {
    origen?: string;
    tipo?: string;
    esExtra?: boolean;
    createdAt?: { gte: Date };
  };
  by?: string[];
}
interface FiltroConversaciones {
  by?: string[];
  where: Record<string, unknown> & { canal?: string };
}

const canalDe = (q: FiltroMensajes) => q.where.conversacion?.is.canal;

/** Lo que guardaría la base: cada consulta responde lo suyo y una inesperada falla. */
function montar(
  op: {
    tokensApp?: Array<{
      modelo: string | null;
      _sum: { tokensEntrada: number | null; tokensSalida: number | null };
    }>;
    tokensNegocio?: Array<{
      modelo: string | null;
      _sum: { tokensEntrada: number | null; tokensSalida: number | null };
    }>;
  } = {},
) {
  const prisma = {
    asistenteConversacion: {
      count: jest.fn((q: FiltroConversaciones) => {
        if (q.where.canal === 'APP') return Promise.resolve(40);
        if (q.where.canal === 'NEGOCIO') return Promise.resolve(6);
        throw new Error(`count inesperado: ${JSON.stringify(q)}`);
      }),
      groupBy: jest.fn((q: FiltroConversaciones) => {
        const [por] = q.by ?? [];
        if (q.where.canal === 'APP' && por === 'userId') {
          return Promise.resolve([{ userId: 1 }, { userId: 2 }, { userId: 3 }]);
        }
        if (q.where.canal === 'NEGOCIO' && por === 'userId') {
          return Promise.resolve([{ userId: 7 }, { userId: 8 }]);
        }
        if (q.where.canal === 'NEGOCIO' && por === 'empresaId') {
          return Promise.resolve([{ empresaId: 5 }]);
        }
        throw new Error(`groupBy inesperado: ${JSON.stringify(q)}`);
      }),
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    asistenteMensaje: {
      count: jest.fn((q: FiltroMensajes) => {
        const canal = canalDe(q);
        const hoy = q.where.herramientas !== undefined;
        if (typeof canal === 'object') return Promise.resolve(33);
        if (canal === 'APP' && q.where.rol === 'user' && !hoy) {
          return Promise.resolve(120);
        }
        if (canal === 'APP' && q.where.error) return Promise.resolve(2);
        if (canal === 'NEGOCIO' && q.where.rol === 'user') {
          return Promise.resolve(hoy ? 9 : 50);
        }
        if (canal === 'NEGOCIO' && q.where.error) return Promise.resolve(1);
        throw new Error(`count inesperado: ${JSON.stringify(q)}`);
      }),
      groupBy: jest.fn((q: FiltroMensajes) =>
        Promise.resolve(
          canalDe(q) === 'APP'
            ? (op.tokensApp ?? [
                {
                  modelo: 'gpt-4o-mini-2024-07-18',
                  _sum: { tokensEntrada: 1_000_000, tokensSalida: 100_000 },
                },
                /* Un texto fijo sin modelo ni tokens. */
                {
                  modelo: null,
                  _sum: { tokensEntrada: null, tokensSalida: null },
                },
              ])
            : (op.tokensNegocio ?? [
                {
                  modelo: 'gpt-4.1-mini-2025-04-14',
                  _sum: { tokensEntrada: 200_000, tokensSalida: 10_000 },
                },
              ]),
        ),
      ),
    },
    asistenteReserva: {
      count: jest.fn((q: FiltroReservas) =>
        Promise.resolve(q.where.esExtra ? 3 : 10),
      ),
      groupBy: jest.fn((q: FiltroReservas) => {
        const [por] = q.by ?? [];
        if (por === 'moneda') {
          return Promise.resolve([
            { moneda: 'EUR', _sum: { importe: 250.456 } },
          ]);
        }
        if (por === 'recordatorioEstado') {
          return Promise.resolve([
            { recordatorioEstado: 'ENVIADO', _count: { _all: 8 } },
            { recordatorioEstado: 'PENDIENTE', _count: { _all: 5 } },
          ]);
        }
        if (por === 'tipo') {
          return Promise.resolve([
            { tipo: 'RESERVA', _count: { _all: 4 } },
            { tipo: 'CANCELACION', _count: { _all: 2 } },
            { tipo: 'CAMBIO', _count: { _all: 1 } },
            { tipo: 'ALTA_CLIENTE', _count: { _all: 3 } },
          ]);
        }
        throw new Error(`groupBy inesperado: ${JSON.stringify(q)}`);
      }),
    },
    asistentePreferencia: { count: jest.fn().mockResolvedValue(17) },
    $queryRaw: jest.fn().mockResolvedValue([
      {
        dia: new Date('2026-12-21T00:00:00Z'),
        mensajes: BigInt(30),
        reservas: BigInt(2),
        mensajesNegocio: BigInt(12),
        reservasNegocio: BigInt(1),
      },
      {
        dia: new Date('2026-12-22T00:00:00Z'),
        mensajes: BigInt(0),
        reservas: BigInt(0),
        mensajesNegocio: BigInt(0),
        reservasNegocio: BigInt(0),
      },
    ]),
  };
  const config = {
    obtener: jest.fn().mockResolvedValue({ topeDiario: 5000 }),
    proveedor: jest.fn().mockReturnValue({
      nombre: 'openai',
      modelo: 'gpt-4o-mini',
      claveConfigurada: true,
    }),
  };
  const servicio = new AdminAsistenteService(prisma as never, config as never);
  return { servicio, prisma, config };
}

/** Los filtros con que se llamó a un mock (el primer argumento de cada llamada). */
const filtrosDe = <T>(fn: jest.Mock) =>
  (fn.mock.calls as Array<[T]>).map(([q]) => q);

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  jest.setSystemTime(AHORA);
});

afterEach(() => {
  jest.useRealTimers();
});

/* ── Gasto de IA ───────────────────────────────────────────── */

describe('precio de cada modelo', () => {
  it('trae los modelos de OpenAI con su precio por millón de tokens', () => {
    expect(PRECIOS_USD_POR_MILLON).toEqual({
      'gpt-4o-mini': { entrada: 0.15, salida: 0.6 },
      'gpt-4.1-mini': { entrada: 0.4, salida: 1.6 },
      'gpt-6-luna': { entrada: 0.1, salida: 0.5 },
      'gpt-5.4-mini': { entrada: 0.75, salida: 4.5 },
      'gpt-5.4-nano': { entrada: 0.2, salida: 1.25 },
    });
  });

  it.each([
    ['gpt-4o-mini', 0.15],
    ['gpt-4o-mini-2024-07-18', 0.15],
    [' GPT-4o-Mini ', 0.15],
    ['gpt-4.1-mini', 0.4],
    ['gpt-4.1-mini-2025-04-14', 0.4],
    ['gpt-6-luna', 0.1],
    ['gpt-6-luna-2026-10-14', 0.1],
    ['gpt-5.4-mini', 0.75],
    ['gpt-5.4-nano', 0.2],
  ])('%j tiene precio (entrada %d)', (modelo, entrada) => {
    expect(precioDelModelo(modelo)?.entrada).toBe(entrada);
  });

  it.each([
    'gpt-4o',
    'gpt-4o-mini-audio-preview',
    'gpt-4.1',
    'claude-sonnet-5',
    'constructor',
    'toString',
    '',
    null,
    undefined,
  ])('%j no tiene precio', (modelo) => {
    expect(precioDelModelo(modelo)).toBeNull();
  });
});

describe('costeEstimadoUsd', () => {
  it('suma entrada y salida de cada modelo con su precio', () => {
    expect(
      costeEstimadoUsd([
        {
          modelo: 'gpt-4o-mini-2024-07-18',
          entrada: 1_000_000,
          salida: 100_000,
        },
        { modelo: 'gpt-4.1-mini', entrada: 200_000, salida: 10_000 },
      ]),
      /* 0,15 + 0,06 + 0,08 + 0,016 */
    ).toBe(0.306);
  });

  it('sin tokens cuesta 0', () => {
    expect(costeEstimadoUsd([])).toBe(0);
    expect(
      costeEstimadoUsd([{ modelo: 'claude-sonnet-5', entrada: 0, salida: 0 }]),
    ).toBe(0);
  });

  it('un modelo sin precio con tokens deja todo sin estimación (null)', () => {
    expect(
      costeEstimadoUsd([
        { modelo: 'gpt-4o-mini', entrada: 1000, salida: 10 },
        { modelo: 'claude-sonnet-5', entrada: 1000, salida: 10 },
      ]),
    ).toBeNull();
    expect(
      costeEstimadoUsd([{ modelo: null, entrada: 5, salida: 0 }]),
    ).toBeNull();
  });

  it('se redondea a 4 decimales', () => {
    /* 1234 × 0,15 / 1e6 = 0,0001851 */
    expect(
      costeEstimadoUsd([{ modelo: 'gpt-4o-mini', entrada: 1234, salida: 0 }]),
    ).toBe(0.0002);
  });
});

describe('ayudas del resumen', () => {
  it('tokensPorModelo y sumaDeTokens: los null cuentan como 0', () => {
    const grupos = tokensPorModelo([
      { modelo: 'a', _sum: { tokensEntrada: 10, tokensSalida: null } },
      { modelo: null, _sum: { tokensEntrada: null, tokensSalida: 4 } },
    ]);
    expect(grupos).toEqual([
      { modelo: 'a', entrada: 10, salida: 0 },
      { modelo: null, entrada: 0, salida: 4 },
    ]);
    expect(sumaDeTokens(grupos)).toEqual({ entrada: 10, salida: 4 });
  });

  it('accionesPorTipo reparte por tipo y no cuenta lo que no conoce', () => {
    expect(
      accionesPorTipo([
        { tipo: 'RESERVA', _count: { _all: 4 } },
        { tipo: 'ALTA_CLIENTE', _count: { _all: 1 } },
        { tipo: 'RESERVA', _count: { _all: 2 } },
        { tipo: 'OTRA', _count: { _all: 9 } },
      ]),
    ).toEqual({ reservas: 6, cancelaciones: 0, cambios: 0, altas: 1 });
  });

  it.each([
    [1, true],
    [2_147_483_647, true],
    [0, false],
    [-3, false],
    [1.5, false],
    [2_147_483_648, false],
    [Number.NaN, false],
    ['5', false],
    [undefined, false],
  ])('esIdValido(%j) = %s', (id, valido) => {
    expect(esIdValido(id)).toBe(valido);
  });
});

/* ── Resumen ───────────────────────────────────────────────── */

describe('AdminAsistenteService · resumen', () => {
  it('los campos de siempre cuentan solo la app', async () => {
    const { servicio } = montar();

    const r = await servicio.resumen(7);

    expect(r).toMatchObject({
      periodoDias: 7,
      conversaciones: 40,
      mensajes: 120,
      usuarios: 3,
      reservas: 10,
      extras: 3,
      conversion: 25,
      importes: [{ moneda: 'EUR', total: 250.46 }],
      tokens: { entrada: 1_000_000, salida: 100_000 },
      errores: 2,
      usuariosConAsistenteActivo: 17,
      recordatorios: { ENVIADO: 8, PENDIENTE: 5 },
      proveedor: {
        nombre: 'openai',
        modelo: 'gpt-4o-mini',
        claveConfigurada: true,
      },
    });
  });

  it('cada consulta de la app filtra el canal APP y las reservas de origen APP (tipo RESERVA)', async () => {
    const { servicio, prisma } = montar();
    const desde = new Date(AHORA.getTime() - 7 * DIA);

    await servicio.resumen(7);

    expect(prisma.asistenteConversacion.count).toHaveBeenCalledWith({
      where: { canal: 'APP', createdAt: { gte: desde } },
    });
    expect(prisma.asistenteConversacion.groupBy).toHaveBeenCalledWith({
      by: ['userId'],
      where: { canal: 'APP', updatedAt: { gte: desde } },
    });
    expect(prisma.asistenteMensaje.count).toHaveBeenCalledWith({
      where: {
        conversacion: { is: { canal: 'APP' } },
        rol: 'user',
        createdAt: { gte: desde },
      },
    });
    expect(prisma.asistenteMensaje.count).toHaveBeenCalledWith({
      where: {
        conversacion: { is: { canal: 'APP' } },
        rol: 'assistant',
        error: true,
        createdAt: { gte: desde },
      },
    });
    expect(prisma.asistenteMensaje.groupBy).toHaveBeenCalledWith({
      by: ['modelo'],
      where: {
        conversacion: { is: { canal: 'APP' } },
        rol: 'assistant',
        createdAt: { gte: desde },
      },
      _sum: { tokensEntrada: true, tokensSalida: true },
    });
    /* Reservas, extras, importes y recordatorios: solo lo de la app. */
    const deLaApp = {
      origen: 'APP',
      tipo: 'RESERVA',
      createdAt: { gte: desde },
    };
    expect(prisma.asistenteReserva.count).toHaveBeenCalledWith({
      where: { ...deLaApp, esExtra: false },
    });
    expect(prisma.asistenteReserva.count).toHaveBeenCalledWith({
      where: { ...deLaApp, esExtra: true },
    });
    expect(prisma.asistenteReserva.groupBy).toHaveBeenCalledWith({
      by: ['moneda'],
      where: deLaApp,
      _sum: { importe: true },
    });
    expect(prisma.asistenteReserva.groupBy).toHaveBeenCalledWith({
      by: ['recordatorioEstado'],
      where: deLaApp,
      _count: { _all: true },
    });
    /* Ninguna consulta de mensajes mezcla las pruebas viejas. */
    for (const q of filtrosDe<FiltroMensajes>(prisma.asistenteMensaje.count)) {
      expect(JSON.stringify(q)).not.toContain('PRUEBA');
    }
  });

  it('hoy suma la app y el panel, contado como el tope de la plataforma', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.resumen(7);

    expect(r.hoy).toEqual({ mensajes: 33, tope: 5000 });
    expect(prisma.asistenteMensaje.count).toHaveBeenCalledWith({
      where: {
        rol: 'user',
        createdAt: { gte: HOY },
        /* Sin los Confirmar repetidos, como los topes. */
        herramientas: { equals: Prisma.DbNull },
        conversacion: { is: { canal: { in: ['APP', 'NEGOCIO'] } } },
      },
    });
  });

  it('negocio: el uso del panel (canal NEGOCIO) y lo que hizo (origen NEGOCIO)', async () => {
    const { servicio, prisma } = montar();
    const desde = new Date(AHORA.getTime() - 30 * DIA);

    const r = await servicio.resumen(30);

    expect(r.negocio).toEqual({
      conversaciones: 6,
      mensajes: 50,
      mensajesHoy: 9,
      usuarios: 2,
      negociosConUso: 1,
      reservas: 4,
      cancelaciones: 2,
      cambios: 1,
      altas: 3,
      tokens: { entrada: 200_000, salida: 10_000 },
      errores: 1,
    });
    expect(prisma.asistenteConversacion.count).toHaveBeenCalledWith({
      where: { canal: 'NEGOCIO', createdAt: { gte: desde } },
    });
    expect(prisma.asistenteMensaje.count).toHaveBeenCalledWith({
      where: {
        conversacion: { is: { canal: 'NEGOCIO' } },
        rol: 'user',
        createdAt: { gte: HOY },
        herramientas: { equals: Prisma.DbNull },
      },
    });
    /* Personas y negocios con algún mensaje en el periodo. */
    const conUso = {
      canal: 'NEGOCIO',
      mensajes: { some: { rol: 'user', createdAt: { gte: desde } } },
    };
    expect(prisma.asistenteConversacion.groupBy).toHaveBeenCalledWith({
      by: ['userId'],
      where: conUso,
    });
    expect(prisma.asistenteConversacion.groupBy).toHaveBeenCalledWith({
      by: ['empresaId'],
      where: { ...conUso, empresaId: { not: null } },
    });
    expect(prisma.asistenteReserva.groupBy).toHaveBeenCalledWith({
      by: ['tipo'],
      where: { origen: 'NEGOCIO', createdAt: { gte: desde } },
      _count: { _all: true },
    });
  });

  it('el coste estimado de la app y del panel, en USD', async () => {
    const { servicio } = montar();

    const r = await servicio.resumen(7);

    /* App: 1M × 0,15 + 100k × 0,60. Panel: 200k × 0,40 + 10k × 1,60. */
    expect(r.costeEstimado).toEqual({
      app: 0.21,
      negocio: 0.096,
      moneda: 'USD',
    });
  });

  it('un modelo sin precio deja ese coste sin estimación; el otro sigue', async () => {
    const { servicio } = montar({
      tokensNegocio: [
        {
          modelo: 'claude-sonnet-5',
          _sum: { tokensEntrada: 5000, tokensSalida: 200 },
        },
      ],
    });

    const r = await servicio.resumen(7);

    expect(r.costeEstimado).toEqual({
      app: 0.21,
      negocio: null,
      moneda: 'USD',
    });
    /* Los tokens se cuentan igual. */
    expect(r.negocio.tokens).toEqual({ entrada: 5000, salida: 200 });
  });

  it('la serie trae por día la app y el panel', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.resumen(7);

    expect(r.serie).toEqual([
      {
        dia: '2026-12-21',
        mensajes: 30,
        reservas: 2,
        mensajesNegocio: 12,
        reservasNegocio: 1,
      },
      {
        dia: '2026-12-22',
        mensajes: 0,
        reservas: 0,
        mensajesNegocio: 0,
        reservasNegocio: 0,
      },
    ]);
    const [sql] = (prisma.$queryRaw.mock.calls as Array<[Prisma.Sql]>)[0];
    /* Los canales, los orígenes y el tipo van como parámetros. */
    expect(sql.values).toEqual(
      expect.arrayContaining(['APP', 'NEGOCIO', 'RESERVA']),
    );
    expect(sql.sql).toContain('es_extra = false');
    expect(sql.sql).toContain('"mensajesNegocio"');
    expect(sql.sql).toContain('"reservasNegocio"');
  });

  it('el periodo sigue de 1 a 90 días (7 si no vale)', async () => {
    const { servicio } = montar();
    expect((await servicio.resumen(500)).periodoDias).toBe(90);
    expect((await servicio.resumen(0)).periodoDias).toBe(7);
    expect((await servicio.resumen(-4)).periodoDias).toBe(1);
  });
});

/* ── Conversaciones ────────────────────────────────────────── */

describe('AdminAsistenteService · conversaciones', () => {
  const fila = (
    id: string,
    canal: string,
    empresa: { id: number; nombre: string } | null,
  ) => ({
    id,
    canal,
    turnos: 3,
    reservas: 1,
    createdAt: AHORA,
    updatedAt: AHORA,
    user: { id: 7, email: 'ana@aura.es', UserData: { name: 'Ana' } },
    empresa,
    mensajes: [{ rol: 'assistant', texto: 'Hecho', error: false }],
  });

  function conFilas() {
    const m = montar();
    m.prisma.asistenteConversacion.count.mockImplementation(() =>
      Promise.resolve(2),
    );
    m.prisma.asistenteConversacion.findMany.mockResolvedValue([
      fila('c-1', 'NEGOCIO', { id: 5, nombre: 'Estudio Aura' }),
      fila('c-2', 'APP', null),
    ]);
    return m;
  }

  it.each(['APP', 'NEGOCIO', 'PRUEBA'])(
    'filtra por el canal %s',
    async (canal) => {
      const { servicio, prisma } = conFilas();

      await servicio.conversaciones({ canal });

      expect(prisma.asistenteConversacion.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { canal } }),
      );
    },
  );

  it('otro canal no filtra', async () => {
    const { servicio, prisma } = conFilas();

    await servicio.conversaciones({ canal: 'OTRO' });

    expect(prisma.asistenteConversacion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });

  it('filtra por negocio, también junto al canal', async () => {
    const { servicio, prisma } = conFilas();

    await servicio.conversaciones({ canal: 'NEGOCIO', empresaId: 5 });

    expect(prisma.asistenteConversacion.count).toHaveBeenCalledWith({
      where: { canal: 'NEGOCIO', empresaId: 5 },
    });
    expect(prisma.asistenteConversacion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { canal: 'NEGOCIO', empresaId: 5 } }),
    );
  });

  it.each([0, -1, 1.5, Number.NaN, 3_000_000_000])(
    'un empresaId que no vale (%j) no filtra',
    async (empresaId) => {
      const { servicio, prisma } = conFilas();

      await servicio.conversaciones({ empresaId });

      expect(prisma.asistenteConversacion.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: {} }),
      );
    },
  );

  it('cada fila trae su negocio (null en la app)', async () => {
    const { servicio, prisma } = conFilas();

    const r = await servicio.conversaciones({});

    expect(r.items.map((i) => [i.id, i.canal, i.empresa])).toEqual([
      ['c-1', 'NEGOCIO', { id: 5, nombre: 'Estudio Aura' }],
      ['c-2', 'APP', null],
    ]);
    expect(r.items[0].usuario).toEqual({
      id: 7,
      email: 'ana@aura.es',
      nombre: 'Ana',
    });
    expect(prisma.asistenteConversacion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          empresa: { select: { id: true, nombre: true } },
        }) as unknown,
      }),
    );
  });

  it('la búsqueda y la paginación siguen igual', async () => {
    const { servicio, prisma } = conFilas();

    const r = await servicio.conversaciones({
      pagina: 3,
      limite: 500,
      q: ' ana ',
    });

    expect(r).toMatchObject({ total: 2, pagina: 3, limite: 50 });
    expect(prisma.asistenteConversacion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 100,
        take: 50,
        where: {
          OR: [
            {
              user: { is: { email: { contains: 'ana', mode: 'insensitive' } } },
            },
            {
              user: {
                is: {
                  UserData: {
                    is: { name: { contains: 'ana', mode: 'insensitive' } },
                  },
                },
              },
            },
            {
              mensajes: {
                some: { texto: { contains: 'ana', mode: 'insensitive' } },
              },
            },
          ],
        },
      }),
    );
  });
});

describe('AdminAsistenteService · conversacion', () => {
  it('trae el negocio de la conversación', async () => {
    const { servicio, prisma } = montar();
    prisma.asistenteConversacion.findUnique.mockResolvedValue({
      id: 'c-1',
      canal: 'NEGOCIO',
      turnos: 2,
      reservas: 1,
      createdAt: AHORA,
      updatedAt: AHORA,
      user: { id: 7, email: 'ana@aura.es', UserData: null },
      empresa: { id: 5, nombre: 'Estudio Aura' },
      mensajes: [
        {
          id: 1,
          rol: 'assistant',
          texto: 'Hola',
          tarjetas: null,
          herramientas: null,
          modelo: null,
          tokensEntrada: null,
          tokensSalida: null,
          error: false,
          createdAt: AHORA,
        },
      ],
    });

    const c = await servicio.conversacion('c-1');

    expect(c.empresa).toEqual({ id: 5, nombre: 'Estudio Aura' });
    expect(c.usuario).toEqual({ id: 7, email: 'ana@aura.es', nombre: null });
    expect(c.user).toBeUndefined();
    expect(c.mensajes[0].tarjetas).toEqual([]);
  });

  it('una de la app trae empresa null', async () => {
    const { servicio, prisma } = montar();
    prisma.asistenteConversacion.findUnique.mockResolvedValue({
      id: 'c-2',
      canal: 'APP',
      turnos: 1,
      reservas: 0,
      createdAt: AHORA,
      updatedAt: AHORA,
      user: { id: 9, email: 'luis@correo.es', UserData: { name: 'Luis' } },
      empresa: null,
      mensajes: [],
    });

    expect((await servicio.conversacion('c-2')).empresa).toBeNull();
  });

  it('404 si no existe', async () => {
    const { servicio, prisma } = montar();
    prisma.asistenteConversacion.findUnique.mockResolvedValue(null);

    await expect(servicio.conversacion('no-esta')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
