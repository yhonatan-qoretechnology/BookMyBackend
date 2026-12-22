/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. El servicio lee el canal del asistente del negocio, que
   trae el turno entero (agenda, actividad); estas pruebas no usan ni el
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
import { PlanEmpresa, Prisma } from '@prisma/client';
import { PlanService } from '../../data/empresa/plan.service';
import {
  AdminNegociosAsistenteService,
  patronDeNombre,
  planDeLaFila,
} from './admin-negocios.service';

const AHORA = new Date('2026-12-22T10:00:00Z');
const DIA = 86_400_000;
const hace = (dias: number) => new Date(AHORA.getTime() - dias * DIA);

/** Los campos del plan de una empresa (los de PlanService). */
const empresa = (id: number, campos: Record<string, unknown> = {}) => ({
  id,
  plan: PlanEmpresa.FREE,
  trialEndsAt: null,
  trialUsed: false,
  proGratisHasta: null,
  mesesProCredito: 0,
  proPagadoHasta: null,
  platino: false,
  platinoHasta: null,
  ...campos,
});

/** Las empresas de la base: una de cada plan. */
const EMPRESAS = [
  /* Platino sin fecha de fin (su plan contratado sigue en FREE). */
  empresa(1, { platino: true }),
  /* Pro contratado. */
  empresa(2, { plan: PlanEmpresa.PRO }),
  /* La prueba ya se acabó. */
  empresa(3, { trialEndsAt: hace(2), trialUsed: true }),
  /* Pro regalado por referidos, aún vigente. */
  empresa(4, { proGratisHasta: new Date(AHORA.getTime() + 10 * DIA) }),
  /* Platino caducado y sin Pro. */
  empresa(5, { platino: true, platinoHasta: hace(1) }),
];

const NOMBRES: Record<number, string> = {
  1: 'Estudio Aura',
  2: 'Barbería Norte',
  3: 'Clínica Sur',
  4: 'Peluquería Luz',
  5: 'Spa Mar',
};

/** Lo que devuelve la consulta de la página (ya ordenada). */
const BASE = [
  { empresaId: 2, nombre: NOMBRES[2], mensajes: BigInt(40) },
  { empresaId: 1, nombre: NOMBRES[1], mensajes: BigInt(12) },
  { empresaId: 3, nombre: NOMBRES[3], mensajes: BigInt(0) },
];

/** Una consulta en SQL, como la recibe Postgres (con $1, $2…) y sus parámetros. */
interface Consulta {
  sql: string;
  values: unknown[];
}

function montar(
  op: {
    base?: typeof BASE;
    total?: number;
    tokens?: Array<{
      empresaId: number;
      modelo: string | null;
      entrada: bigint | number | null;
      salida: bigint | number | null;
    }>;
    /** el último mensaje del panel de cada empresa (sin fila = nunca) */
    ultimos?: Array<{ empresaId: number; ultimo: Date | null }>;
    /** el interruptor guardado de cada empresa (sin fila = no está) */
    interruptores?: Record<number, boolean>;
    empresaExiste?: boolean;
  } = {},
) {
  const interruptores = new Map(
    Object.entries(op.interruptores ?? { 2: false }).map(([id, activo]) => [
      Number(id),
      activo,
    ]),
  );
  const consultas: Consulta[] = [];
  const prisma = {
    $queryRaw: jest.fn((q: Prisma.Sql) => {
      consultas.push({ sql: q.text, values: q.values });
      if (q.sql.includes('SELECT count(*) AS total FROM empresas')) {
        return Promise.resolve([{ total: BigInt(op.total ?? 5) }]);
      }
      if (q.sql.includes('ORDER BY mensajes DESC')) {
        return Promise.resolve(op.base ?? BASE);
      }
      if (q.sql.includes('"Appointment"')) {
        return Promise.resolve([
          { empresaId: 2, total: BigInt(7) },
          { empresaId: 1, total: BigInt(2) },
        ]);
      }
      if (q.sql.includes('SUM(am.tokens_entrada)')) {
        return Promise.resolve(
          op.tokens ?? [
            {
              empresaId: 2,
              modelo: 'gpt-4o-mini-2024-07-18',
              entrada: BigInt(1_000_000),
              salida: BigInt(100_000),
            },
            /* Respuestas sin modelo (el texto de reserva): sin tokens. */
            {
              empresaId: 2,
              modelo: null,
              entrada: BigInt(0),
              salida: BigInt(0),
            },
            {
              empresaId: 1,
              modelo: 'claude-sonnet-5',
              entrada: BigInt(3000),
              salida: BigInt(100),
            },
          ],
        );
      }
      if (q.sql.includes('LATERAL')) {
        return Promise.resolve(
          op.ultimos ?? [
            { empresaId: 2, ultimo: new Date('2026-12-22T09:30:00Z') },
            { empresaId: 1, ultimo: new Date('2026-12-20T18:00:00Z') },
          ],
        );
      }
      return Promise.reject(new Error(`consulta inesperada: ${q.sql}`));
    }),
    empresa: {
      findMany: jest.fn((q: { where: { id: { in: number[] } } }) =>
        Promise.resolve(EMPRESAS.filter((e) => q.where.id.in.includes(e.id))),
      ),
      findUnique: jest.fn((q: { where: { id: number } }) =>
        Promise.resolve(
          op.empresaExiste === false
            ? null
            : { id: q.where.id, nombre: NOMBRES[q.where.id] ?? 'Otra' },
        ),
      ),
    },
    asistenteNegocio: {
      findMany: jest.fn((q: { where: { empresaId: { in: number[] } } }) =>
        Promise.resolve(
          [...interruptores.entries()]
            .filter(([id]) => q.where.empresaId.in.includes(id))
            .map(([empresaId, activo]) => ({ empresaId, activo })),
        ),
      ),
      upsert: jest.fn(
        (q: { where: { empresaId: number }; update: { activo: boolean } }) => {
          interruptores.set(q.where.empresaId, q.update.activo);
          return Promise.resolve({});
        },
      ),
    },
    asistenteConversacion: {
      groupBy: jest.fn((q: { by: string[] }) =>
        Promise.resolve(
          q.by.length === 1
            ? [
                { empresaId: 2, _count: { _all: 5 } },
                { empresaId: 1, _count: { _all: 1 } },
              ]
            : [
                { empresaId: 2, userId: 7 },
                { empresaId: 2, userId: 8 },
                { empresaId: 1, userId: 9 },
              ],
        ),
      ),
    },
    asistenteReserva: {
      groupBy: jest.fn().mockResolvedValue([
        { empresaId: 2, tipo: 'RESERVA', _count: { _all: 6 } },
        { empresaId: 2, tipo: 'CANCELACION', _count: { _all: 2 } },
        { empresaId: 2, tipo: 'CAMBIO', _count: { _all: 1 } },
        { empresaId: 1, tipo: 'ALTA_CLIENTE', _count: { _all: 3 } },
      ]),
    },
    asistenteMensaje: { count: jest.fn().mockResolvedValue(40) },
  };
  /* El plan se calcula con la regla de verdad (PlanService.estado no lee la base). */
  const plan = new PlanService({} as never);
  const servicio = new AdminNegociosAsistenteService(prisma as never, plan);
  return { servicio, prisma, consultas, interruptores };
}

/** La consulta cuyo SQL contiene un trozo. */
const consulta = (consultas: Consulta[], trozo: string) =>
  consultas.find((c) => c.sql.includes(trozo));

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  jest.setSystemTime(AHORA);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('planDeLaFila', () => {
  it.each([
    [{ planEfectivo: PlanEmpresa.PRO, platino: true }, 'PLATINO'],
    [{ planEfectivo: PlanEmpresa.PRO, platino: false }, 'PRO'],
    [{ planEfectivo: PlanEmpresa.FREE, platino: false }, 'FREE'],
  ] as const)('%j → %s', (estado, plan) => {
    expect(planDeLaFila(estado)).toBe(plan);
  });
});

describe('patronDeNombre', () => {
  it('busca el texto en cualquier parte del nombre', () => {
    expect(patronDeNombre('aura')).toBe('%aura%');
  });

  it('«%», «_» y «\\» valen tal cual, no como comodines', () => {
    expect(patronDeNombre('50%_off\\')).toBe('%50\\%\\_off\\\\%');
  });
});

describe('AdminNegociosAsistenteService · lista', () => {
  it('todas las empresas de la página, en el orden de la consulta, con su uso', async () => {
    const { servicio } = montar();

    const r = await servicio.lista({ dias: 7 });

    expect(r).toMatchObject({ total: 5, pagina: 1, limite: 20 });
    expect(r.filas).toEqual([
      {
        empresaId: 2,
        nombre: 'Barbería Norte',
        plan: 'PRO',
        conPlan: true,
        activo: false,
        mensajes: 40,
        conversaciones: 5,
        usuarios: 2,
        reservas: 6,
        cancelaciones: 2,
        cambios: 1,
        altas: 0,
        reservasDesdeApp: 7,
        tokensEntrada: 1_000_000,
        tokensSalida: 100_000,
        /* 1M × 0,15 + 100k × 0,60 */
        costeEstimadoUsd: 0.21,
        ultimoUso: '2026-12-22T09:30:00.000Z',
      },
      {
        empresaId: 1,
        nombre: 'Estudio Aura',
        plan: 'PLATINO',
        conPlan: true,
        /* Sin fila guardada: encendido. */
        activo: true,
        mensajes: 12,
        conversaciones: 1,
        usuarios: 1,
        reservas: 0,
        cancelaciones: 0,
        cambios: 0,
        altas: 3,
        reservasDesdeApp: 2,
        tokensEntrada: 3000,
        tokensSalida: 100,
        /* Un modelo sin precio: sin estimación. */
        costeEstimadoUsd: null,
        ultimoUso: '2026-12-20T18:00:00.000Z',
      },
      {
        empresaId: 3,
        nombre: 'Clínica Sur',
        plan: 'FREE',
        conPlan: false,
        activo: true,
        mensajes: 0,
        conversaciones: 0,
        usuarios: 0,
        reservas: 0,
        cancelaciones: 0,
        cambios: 0,
        altas: 0,
        reservasDesdeApp: 0,
        tokensEntrada: 0,
        tokensSalida: 0,
        costeEstimadoUsd: 0,
        /* Nunca lo usó. */
        ultimoUso: null,
      },
    ]);
  });

  it('el plan: Pro regalado cuenta como PRO y un Platino caducado, como FREE', async () => {
    const { servicio } = montar({
      base: [
        { empresaId: 4, nombre: NOMBRES[4], mensajes: BigInt(0) },
        { empresaId: 5, nombre: NOMBRES[5], mensajes: BigInt(0) },
      ],
    });

    const r = await servicio.lista({});

    expect(r.filas.map((f) => [f.empresaId, f.plan, f.conPlan])).toEqual([
      [4, 'PRO', true],
      [5, 'FREE', false],
    ]);
  });

  it('ordena en SQL: más mensajes del panel en el periodo y luego por nombre, con su página', async () => {
    const { servicio, consultas } = montar();

    await servicio.lista({ dias: 30, pagina: 3, limite: 10 });

    const orden = consulta(consultas, 'ORDER BY mensajes DESC');
    expect(orden?.sql).toContain(
      'ORDER BY mensajes DESC, e.nombre ASC, e.id ASC',
    );
    expect(orden?.sql).toContain('LEFT JOIN');
    expect(orden?.sql).not.toContain('ILIKE');
    /* El canal, el periodo, el límite y el salto van como parámetros. */
    expect(orden?.values).toEqual(['NEGOCIO', hace(30), 10, 20]);
  });

  it('q busca por nombre como parámetro, sin comodines suyos', async () => {
    const { servicio, consultas } = montar();

    await servicio.lista({ q: ' 50%_off ' });

    const patron = '%50\\%\\_off%';
    const cuenta = consulta(
      consultas,
      'SELECT count(*) AS total FROM empresas',
    );
    expect(cuenta?.sql).toContain('WHERE e.nombre ILIKE $1');
    expect(cuenta?.values).toEqual([patron]);
    const orden = consulta(consultas, 'ORDER BY mensajes DESC');
    expect(orden?.sql).toContain('ILIKE');
    expect(orden?.values).toContain(patron);
  });

  it('los límites: de 1 a 365 días, de 1 a 100 filas y q de 80 caracteres', async () => {
    const { servicio, consultas } = montar();

    const r = await servicio.lista({
      dias: 1000,
      pagina: 0,
      limite: 500,
      q: 'a'.repeat(90),
    });

    expect(r).toMatchObject({ pagina: 1, limite: 100 });
    const orden = consulta(consultas, 'ORDER BY mensajes DESC');
    expect(orden?.values).toEqual([
      'NEGOCIO',
      hace(365),
      `%${'a'.repeat(80)}%`,
      100,
      0,
    ]);
  });

  it('sin nada que decir: 7 días, página 1 y 20 filas', async () => {
    const { servicio, consultas } = montar();

    const r = await servicio.lista();

    expect(r).toMatchObject({ pagina: 1, limite: 20 });
    expect(consulta(consultas, 'ORDER BY mensajes DESC')?.values).toEqual([
      'NEGOCIO',
      hace(7),
      20,
      0,
    ]);
  });

  it('el uso se cuenta solo para las empresas de la página y del periodo', async () => {
    const { servicio, prisma, consultas } = montar();

    await servicio.lista({ dias: 7 });

    const ids = [2, 1, 3];
    const desde = hace(7);
    expect(prisma.empresa.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ids } } }),
    );
    expect(prisma.asistenteConversacion.groupBy).toHaveBeenCalledWith({
      by: ['empresaId'],
      where: {
        canal: 'NEGOCIO',
        empresaId: { in: ids },
        createdAt: { gte: desde },
      },
      _count: { _all: true },
    });
    /* Personas que escribieron en el periodo. */
    expect(prisma.asistenteConversacion.groupBy).toHaveBeenCalledWith({
      by: ['empresaId', 'userId'],
      where: {
        canal: 'NEGOCIO',
        empresaId: { in: ids },
        mensajes: { some: { rol: 'user', createdAt: { gte: desde } } },
      },
    });
    expect(prisma.asistenteReserva.groupBy).toHaveBeenCalledWith({
      by: ['empresaId', 'tipo'],
      where: {
        origen: 'NEGOCIO',
        empresaId: { in: ids },
        createdAt: { gte: desde },
      },
      _count: { _all: true },
    });
    /* Las citas de la app: origen APP, tipo RESERVA, por la sede de la cita. */
    const app = consulta(consultas, '"Appointment"');
    expect(app?.sql).toContain('JOIN sedes s ON s.id = a."sedeId"');
    expect(app?.values).toEqual(['APP', 'RESERVA', desde, ...ids]);
    /* Los tokens: las respuestas del asistente en el periodo, de las
       conversaciones tocadas desde un día antes. */
    const tokens = consulta(consultas, 'SUM(am.tokens_entrada)');
    expect(tokens?.values).toEqual(['NEGOCIO', ...ids, hace(8), desde]);
    /* El último uso: de siempre, por las conversaciones del panel. */
    const ultimo = consulta(consultas, 'LATERAL');
    expect(ultimo?.values).toEqual(['NEGOCIO', ...ids]);
  });

  it('los tokens y el último uso no leen todos los mensajes guardados', async () => {
    const { servicio, consultas } = montar();

    await servicio.lista({ dias: 7 });

    /* Tokens: el periodo y el rol van en el WHERE (así sirve el índice
       de created_at), no solo dentro de un FILTER, y también acota las
       conversaciones (índice empresa_id, updated_at). */
    const tokens = consulta(consultas, 'SUM(am.tokens_entrada)')!;
    const donde = tokens.sql.slice(tokens.sql.indexOf('WHERE'));
    expect(donde).toMatch(/am\.rol = 'assistant'/);
    expect(donde).toMatch(/am\.created_at >= \$\d+::timestamp/);
    expect(donde).toMatch(/ac\.updated_at >= \$\d+::timestamp/);
    expect(tokens.sql).not.toContain('FILTER');
    expect(tokens.sql).not.toContain('MAX(');
    /* Último uso: solo el último mensaje de cada conversación del panel
       de esas empresas (índice conversacion_id, id). */
    const ultimo = consulta(consultas, 'LATERAL')!;
    expect(ultimo.sql).toMatch(
      /WHERE am\.conversacion_id = ac\.id\s+ORDER BY am\.id DESC\s+LIMIT 1/,
    );
    expect(ultimo.sql).toMatch(
      /WHERE ac\.canal = \$1 AND ac\.empresa_id IN \(\$2,\$3,\$4\)/,
    );
  });

  it('el último uso es el de siempre, aunque en el periodo no gastara tokens', async () => {
    const { servicio } = montar({
      tokens: [],
      ultimos: [{ empresaId: 1, ultimo: new Date('2026-11-02T08:15:00Z') }],
    });

    const r = await servicio.lista({ dias: 7 });

    expect(
      r.filas.map((f) => [
        f.empresaId,
        f.tokensEntrada,
        f.costeEstimadoUsd,
        f.ultimoUso,
      ]),
    ).toEqual([
      [2, 0, 0, null],
      [1, 0, 0, '2026-11-02T08:15:00.000Z'],
      [3, 0, 0, null],
    ]);
  });

  it('una página vacía no pregunta nada más', async () => {
    const { servicio, prisma, consultas } = montar({ base: [], total: 5 });

    const r = await servicio.lista({ pagina: 9 });

    expect(r).toEqual({ filas: [], total: 5, pagina: 9, limite: 20 });
    expect(consultas).toHaveLength(2);
    expect(prisma.empresa.findMany).not.toHaveBeenCalled();
    expect(prisma.asistenteConversacion.groupBy).not.toHaveBeenCalled();
  });
});

describe('AdminNegociosAsistenteService · interruptor', () => {
  it('lo apaga, guarda quién fue y devuelve su fila', async () => {
    const { servicio, prisma, interruptores } = montar({ interruptores: {} });

    const fila = await servicio.cambiarInterruptor(1, false, 99);

    expect(prisma.asistenteNegocio.upsert).toHaveBeenCalledWith({
      where: { empresaId: 1 },
      update: { activo: false, actualizadoPorId: 99 },
      create: { empresaId: 1, activo: false, actualizadoPorId: 99 },
    });
    expect(interruptores.get(1)).toBe(false);
    expect(fila).toMatchObject({
      empresaId: 1,
      nombre: 'Estudio Aura',
      plan: 'PLATINO',
      activo: false,
      mensajes: 40,
      altas: 3,
    });
  });

  it('lo vuelve a encender', async () => {
    const { servicio } = montar({ interruptores: { 2: false } });

    const fila = await servicio.cambiarInterruptor(2, true, 99);

    expect(fila.activo).toBe(true);
  });

  it('los mensajes de la fila son los del panel de esa empresa en el periodo pedido', async () => {
    const { servicio, prisma } = montar();

    await servicio.cambiarInterruptor(2, true, 99, 30);

    expect(prisma.asistenteMensaje.count).toHaveBeenCalledWith({
      where: {
        rol: 'user',
        createdAt: { gte: hace(30) },
        conversacion: { is: { canal: 'NEGOCIO', empresaId: 2 } },
      },
    });
  });

  it('404 si la empresa no existe, sin guardar nada', async () => {
    const { servicio, prisma } = montar({ empresaExiste: false });

    await expect(
      servicio.cambiarInterruptor(77, false, 99),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.asistenteNegocio.upsert).not.toHaveBeenCalled();
  });

  it.each([0, -3, 1.5, 2_147_483_648])(
    '404 con un id que no vale (%j), sin preguntar a la base',
    async (id) => {
      const { servicio, prisma } = montar();

      await expect(
        servicio.cambiarInterruptor(id, false, 99),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.empresa.findUnique).not.toHaveBeenCalled();
      expect(prisma.asistenteNegocio.upsert).not.toHaveBeenCalled();
    },
  );

  it('404 si la empresa se borra justo entre medias', async () => {
    const { servicio, prisma } = montar();
    prisma.asistenteNegocio.upsert.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('FK', {
        code: 'P2003',
        clientVersion: '6',
      }),
    );

    await expect(
      servicio.cambiarInterruptor(2, false, 99),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('otro error de la base sigue su camino', async () => {
    const { servicio, prisma } = montar();
    const caida = new Error('la base no responde');
    prisma.asistenteNegocio.upsert.mockRejectedValueOnce(caida);

    await expect(servicio.cambiarInterruptor(2, false, 99)).rejects.toBe(caida);
  });
});
