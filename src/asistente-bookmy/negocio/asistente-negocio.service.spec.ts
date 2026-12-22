/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. El turno del negocio los trae (agenda, actividad); estas
   pruebas no usan ni el cron ni los eventos. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PlanEmpresa, Prisma, Role } from '@prisma/client';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import {
  AsistenteNegocioService,
  CANAL_NEGOCIO,
  rolNegocio,
  saludoNegocio,
  sugerenciasNegocio,
  textoNegocioNoDisponible,
  textoNegocioTurnoEnCurso,
  topesDe,
  visibleNegocio,
} from './asistente-negocio.service';
import { MotivoNegocio, RespuestaChatNegocio } from './asistente-negocio.tipos';
import { memoriaNegocioVacia } from './memoria-negocio';
import { EntradaTurnoNegocio } from './turno-negocio.service';

const ZONA_POR_DEFECTO = process.env.APP_TIMEZONE || 'Europe/Madrid';

const DUENO: AuthenticatedUser = {
  userId: 7,
  email: 'ana@aura.es',
  role: Role.COMPANY_ADMIN,
  empresaId: 5,
  sedeId: null,
};

const ADMIN_SEDE: AuthenticatedUser = {
  userId: 8,
  email: 'luis@aura.es',
  role: Role.BRANCH_ADMIN,
  empresaId: 5,
  sedeId: 3,
};

/** La empresa 5 con tres sedes: una con el huso de su país, otra con el suyo y otra sin país. */
const EMPRESA = {
  id: 5,
  nombre: 'Estudio Aura',
  bloqueada: false,
  countryId: 2,
  country: { zonaHoraria: 'America/Bogota' },
  sedes: [
    {
      id: 3,
      nombre: 'Centro',
      zonaHoraria: null,
      country: { zonaHoraria: 'Europe/Madrid' },
    },
    {
      id: 4,
      nombre: 'Las Palmas',
      zonaHoraria: 'Atlantic/Canary',
      country: { zonaHoraria: 'Europe/Madrid' },
    },
    { id: 6, nombre: 'Online', zonaHoraria: null, country: null },
  ],
};

/** La sede 3, de la empresa 5. */
const SEDE = {
  id: 3,
  nombre: 'Centro',
  zonaHoraria: null,
  country: { zonaHoraria: 'Europe/Madrid' },
  empresa: {
    id: 5,
    nombre: 'Estudio Aura',
    bloqueada: false,
    countryId: 2,
    country: { zonaHoraria: 'America/Bogota' },
  },
};

/** Una conversación tal como estaría guardada en la base de datos. */
interface FilaConversacion {
  id: string;
  userId: number;
  canal: string;
  empresaId: number | null;
  sedeId: number | null;
  abierta: boolean;
  turnos: number;
  contexto: unknown;
  mensajes: Array<{
    id: number;
    rol: string;
    texto: string | null;
    tarjetas: unknown;
    createdAt: Date;
  }>;
}

const conversacion = (
  datos: Partial<FilaConversacion> & { id: string },
): FilaConversacion => ({
  userId: DUENO.userId,
  canal: CANAL_NEGOCIO,
  empresaId: 5,
  sedeId: null,
  abierta: true,
  turnos: 2,
  contexto: { turnoActual: 2 },
  mensajes: [],
  ...datos,
});

/** Como en la base de datos: cada campo del filtro tiene que coincidir. */
const encaja = (fila: FilaConversacion, where: Record<string, unknown>) =>
  Object.entries(where).every(
    ([campo, valor]) =>
      (fila as unknown as Record<string, unknown>)[campo] === valor,
  );

interface FiltroDeConteo {
  where: {
    rol: string;
    createdAt: { gte: Date };
    herramientas: unknown;
    conversacion: { is: Record<string, unknown> };
  };
}

const RESPUESTA: RespuestaChatNegocio = {
  conversacionId: 'conv-x',
  mensaje: {
    id: 0,
    rol: 'assistant',
    texto: 'Hola',
    tarjetas: [],
    createdAt: '2026-12-22T10:00:00.000Z',
  },
  restantesHoy: null,
};

function montar(
  op: {
    empresa?: typeof EMPRESA | null;
    sede?: typeof SEDE | null;
    plan?: PlanEmpresa;
    activoNegocios?: boolean;
    negocio?: { activo: boolean } | null;
    clave?: boolean;
    conteos?: Partial<{
      delUsuario: number;
      delNegocio: number;
      dePlataforma: number;
    }>;
    /** user_data.idioma de la cuenta */
    idioma?: string;
    conversaciones?: FilaConversacion[];
  } = {},
) {
  const conversaciones = op.conversaciones ?? [];
  const conteos = {
    delUsuario: 4,
    delNegocio: 30,
    dePlataforma: 900,
    ...op.conteos,
  };
  let creadas = 0;
  const prisma = {
    empresa: {
      findUnique: jest
        .fn()
        .mockResolvedValue(op.empresa === undefined ? EMPRESA : op.empresa),
    },
    sede: {
      findUnique: jest
        .fn()
        .mockResolvedValue(op.sede === undefined ? SEDE : op.sede),
    },
    asistenteNegocio: {
      findUnique: jest.fn().mockResolvedValue(op.negocio ?? null),
    },
    asistenteMensaje: {
      count: jest.fn((q: FiltroDeConteo) => {
        const is = q.where.conversacion.is;
        if ('userId' in is) return Promise.resolve(conteos.delUsuario);
        if (is.canal === CANAL_NEGOCIO) {
          return Promise.resolve(conteos.delNegocio);
        }
        return Promise.resolve(conteos.dePlataforma);
      }),
    },
    asistenteConversacion: {
      findMany: jest.fn((q: { where: Record<string, unknown> }) =>
        Promise.resolve(
          conversaciones
            .filter((f) => encaja(f, q.where))
            .map((f) => ({ id: f.id, turnos: f.turnos, contexto: f.contexto })),
        ),
      ),
      findFirst: jest.fn((q: { where: Record<string, unknown> }) => {
        const fila = conversaciones.filter((f) => encaja(f, q.where)).at(-1);
        return Promise.resolve(
          fila
            ? {
                id: fila.id,
                turnos: fila.turnos,
                contexto: fila.contexto,
                /* Como la consulta: del más nuevo al más viejo. */
                mensajes: [...fila.mensajes].sort((a, b) => b.id - a.id),
              }
            : null,
        );
      }),
      updateMany: jest.fn(
        (q: { where: Record<string, unknown>; data: { abierta: boolean } }) => {
          const filas = conversaciones.filter((f) => encaja(f, q.where));
          for (const f of filas) f.abierta = q.data.abierta;
          return Promise.resolve({ count: filas.length });
        },
      ),
      create: jest.fn(
        (q: {
          data: Omit<
            FilaConversacion,
            'id' | 'abierta' | 'turnos' | 'mensajes'
          >;
        }) => {
          creadas += 1;
          const fila: FilaConversacion = {
            ...q.data,
            id: `nueva-${creadas}`,
            abierta: true,
            turnos: 0,
            mensajes: [],
          };
          conversaciones.push(fila);
          return Promise.resolve({
            id: fila.id,
            turnos: fila.turnos,
            contexto: fila.contexto,
          });
        },
      ),
    },
    users: {
      findUnique: jest.fn().mockResolvedValue({
        UserData: { idioma: op.idioma ?? 'es', name: 'ana lópez' },
        AdminProfile: { firstName: 'Ana', lastName: 'López' },
      }),
    },
  };
  const config = {
    obtener: jest.fn().mockResolvedValue({
      nombre: 'Asistente Bookmy',
      activo: true,
      activoNegocios: op.activoNegocios ?? true,
      topeUsuarioDia: 80,
      topeNegocioDia: 300,
      topeDiario: 5000,
    }),
    proveedor: jest.fn().mockReturnValue({
      nombre: 'openai',
      modelo: 'gpt-4.1-mini',
      claveConfigurada: op.clave ?? true,
    }),
    /* La preferencia de la app del cliente: el panel no la mira. */
    preferencia: jest.fn(),
  };
  const plan = {
    estadoDe: jest.fn().mockResolvedValue({
      plan: op.plan ?? PlanEmpresa.PRO,
      planEfectivo: op.plan ?? PlanEmpresa.PRO,
    }),
  };
  const turnos = { responder: jest.fn().mockResolvedValue(RESPUESTA) };
  const servicio = new AsistenteNegocioService(
    prisma as never,
    config as never,
    plan as never,
    turnos as never,
  );
  return { servicio, prisma, config, plan, turnos, conversaciones };
}

/** Lo que llega a TurnoNegocioService.responder. */
const entradaDe = (turnos: { responder: jest.Mock }) =>
  (turnos.responder.mock.calls as Array<[EntradaTurnoNegocio]>)[0][0];

/** El cuerpo del 403 (o el error, si no es un 403). */
async function prohibido(intento: Promise<unknown>) {
  const error = await intento.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ForbiddenException);
  return (error as ForbiddenException).getResponse() as {
    statusCode: number;
    error: string;
    message: string;
    motivo: MotivoNegocio;
  };
}

/* ── Alcance ───────────────────────────────────────────────── */

describe('AsistenteNegocioService · alcance', () => {
  it('el dueño: todas las sedes de su empresa, cada una con su huso', async () => {
    const { servicio, prisma } = montar();

    const alcance = await servicio.alcance(DUENO);

    expect(prisma.empresa.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 5 } }),
    );
    expect(prisma.sede.findUnique).not.toHaveBeenCalled();
    expect(alcance).toEqual({
      empresaId: 5,
      empresa: 'Estudio Aura',
      countryId: 2,
      /* La suya, la de su país o, sin país, la de la empresa. */
      sedes: [
        { id: 3, nombre: 'Centro', zona: 'Europe/Madrid' },
        { id: 4, nombre: 'Las Palmas', zona: 'Atlantic/Canary' },
        { id: 6, nombre: 'Online', zona: 'America/Bogota' },
      ],
      sedeFija: null,
    });
  });

  it('un huso que no existe usa el de por defecto', async () => {
    const { servicio } = montar({
      empresa: {
        ...EMPRESA,
        sedes: [
          {
            id: 3,
            nombre: 'Centro',
            zonaHoraria: 'Marte/Olimpo',
            country: null,
          },
        ],
      } as unknown as typeof EMPRESA,
    });
    const alcance = await servicio.alcance(DUENO);
    expect(alcance?.sedes).toEqual([
      { id: 3, nombre: 'Centro', zona: ZONA_POR_DEFECTO },
    ]);
  });

  it('el dueño sin empresa en la sesión, con la empresa bloqueada, sin sedes o sin empresa: sin alcance', async () => {
    const sinEmpresa = montar();
    expect(
      await sinEmpresa.servicio.alcance({ ...DUENO, empresaId: null }),
    ).toBeNull();
    expect(sinEmpresa.prisma.empresa.findUnique).not.toHaveBeenCalled();

    for (const empresa of [
      { ...EMPRESA, bloqueada: true },
      { ...EMPRESA, sedes: [] },
      null,
    ]) {
      const { servicio } = montar({ empresa });
      expect(await servicio.alcance(DUENO)).toBeNull();
    }
  });

  it('el admin de sede: solo su sede, y la empresa sale de la sede (no de la sesión)', async () => {
    const { servicio, prisma } = montar();

    const alcance = await servicio.alcance({ ...ADMIN_SEDE, empresaId: null });

    expect(prisma.sede.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 3 } }),
    );
    expect(prisma.empresa.findUnique).not.toHaveBeenCalled();
    expect(alcance).toEqual({
      empresaId: 5,
      empresa: 'Estudio Aura',
      countryId: 2,
      sedes: [{ id: 3, nombre: 'Centro', zona: 'Europe/Madrid' }],
      sedeFija: 3,
    });
  });

  it('el admin de sede cuya sesión trae otra empresa: sin alcance', async () => {
    const { servicio } = montar();
    expect(await servicio.alcance({ ...ADMIN_SEDE, empresaId: 99 })).toBeNull();
  });

  it('el admin de sede sin sede en la sesión, con la sede borrada o con la empresa bloqueada: sin alcance', async () => {
    const sinSede = montar();
    expect(
      await sinSede.servicio.alcance({ ...ADMIN_SEDE, sedeId: null }),
    ).toBeNull();
    expect(sinSede.prisma.sede.findUnique).not.toHaveBeenCalled();

    for (const sede of [
      null,
      { ...SEDE, empresa: { ...SEDE.empresa, bloqueada: true } },
    ]) {
      const { servicio } = montar({ sede });
      expect(await servicio.alcance(ADMIN_SEDE)).toBeNull();
    }
  });

  it.each([Role.EMPLOYEE, Role.CLIENT, Role.SUPER_ADMIN])(
    '%s: sin alcance, sin mirar la base de datos',
    async (role) => {
      const { servicio, prisma } = montar();
      expect(await servicio.alcance({ ...DUENO, role, sedeId: 3 })).toBeNull();
      expect(prisma.empresa.findUnique).not.toHaveBeenCalled();
      expect(prisma.sede.findUnique).not.toHaveBeenCalled();
    },
  );

  it('rolNegocio: solo el dueño y el admin de sede', () => {
    expect(rolNegocio(Role.COMPANY_ADMIN)).toBe('COMPANY_ADMIN');
    expect(rolNegocio(Role.BRANCH_ADMIN)).toBe('BRANCH_ADMIN');
    for (const role of [Role.EMPLOYEE, Role.CLIENT, Role.SUPER_ADMIN]) {
      expect(rolNegocio(role)).toBeNull();
    }
  });
});

/* ── Estado y puertas ──────────────────────────────────────── */

describe('AsistenteNegocioService · estado', () => {
  it('con todo en orden: disponible, con su negocio, el saludo y lo que le queda hoy', async () => {
    const { servicio, config } = montar({
      conteos: { delUsuario: 4, delNegocio: 30 },
    });

    const estado = await servicio.estado(DUENO);

    expect(estado).toEqual({
      disponible: true,
      nombre: 'Asistente Bookmy',
      saludo: saludoNegocio('es'),
      sugerencias: sugerenciasNegocio('es'),
      negocio: {
        empresaId: 5,
        nombre: 'Estudio Aura',
        sedes: [
          { id: 3, nombre: 'Centro' },
          { id: 4, nombre: 'Las Palmas' },
          { id: 6, nombre: 'Online' },
        ],
      },
      rol: 'COMPANY_ADMIN',
      motivo: null,
      /* 80 − 4 = 76 suyos; 300 − 30 = 270 del negocio. */
      restantesHoy: 76,
    });
    expect(config.preferencia).not.toHaveBeenCalled();
  });

  it('el admin de sede ve solo su sede y su rol', async () => {
    const { servicio } = montar();
    const estado = await servicio.estado(ADMIN_SEDE);
    expect(estado.rol).toBe('BRANCH_ADMIN');
    expect(estado.negocio?.sedes).toEqual([{ id: 3, nombre: 'Centro' }]);
  });

  it('lo que le queda hoy es lo que quede en su tope o en el del negocio, lo que sea menos', async () => {
    const { servicio, prisma } = montar({
      conteos: { delUsuario: 10, delNegocio: 295 },
    });
    expect((await servicio.estado(DUENO)).restantesHoy).toBe(5);
    /* Para esto no hace falta contar toda la plataforma. */
    expect(prisma.asistenteMensaje.count).toHaveBeenCalledTimes(2);
  });

  it('una cuenta en inglés recibe el saludo y los botones en inglés', async () => {
    const { servicio } = montar({ idioma: 'en-GB' });
    const estado = await servicio.estado(DUENO);
    expect(estado.saludo).toBe(
      "Hi! I'm your Bookmy Assistant. Tell me which client you want to book, cancel or move an appointment for and I'll set it up. I'll ask you to confirm before changing anything.",
    );
    expect(estado.sugerencias).toEqual([
      'What appointments are there today?',
      'Book an appointment for a client',
      'Move an appointment to another day',
      'Add a new client',
    ]);
  });

  it('saludo y sugerencias fijos en español (4 botones)', () => {
    expect(saludoNegocio('es')).toBe(
      '¡Hola! Soy tu Asistente Bookmy. Dime para qué cliente quieres reservar, cancelar o mover una cita y lo preparo. Antes de cambiar nada, te pido que lo confirmes.',
    );
    expect(sugerenciasNegocio('es')).toEqual([
      '¿Qué citas hay hoy?',
      'Reserva una cita para un cliente',
      'Mueve una cita a otro día',
      'Da de alta un cliente nuevo',
    ]);
    /* Cada llamada da una copia: nadie cambia los de fábrica. */
    sugerenciasNegocio('es').pop();
    expect(sugerenciasNegocio('es')).toHaveLength(4);
  });

  it('sin alcance: 200 con el motivo, sin negocio y sin mirar el plan', async () => {
    const { servicio, plan, prisma } = montar({ empresa: null });

    const estado = await servicio.estado(DUENO);

    expect(estado).toMatchObject({
      disponible: false,
      negocio: null,
      rol: 'COMPANY_ADMIN',
      motivo: 'sin_alcance',
      restantesHoy: null,
    });
    expect(plan.estadoDe).not.toHaveBeenCalled();
    expect(prisma.asistenteMensaje.count).not.toHaveBeenCalled();
  });

  it('el admin de sede con otra empresa en la sesión: sin alcance', async () => {
    const { servicio } = montar();
    const estado = await servicio.estado({ ...ADMIN_SEDE, empresaId: 99 });
    expect(estado.motivo).toBe('sin_alcance');
    expect(estado.negocio).toBeNull();
  });

  it.each<[Exclude<MotivoNegocio, null>, Parameters<typeof montar>[0]]>([
    ['sin_plan', { plan: PlanEmpresa.FREE }],
    ['apagado', { activoNegocios: false }],
    ['negocio_apagado', { negocio: { activo: false } }],
    ['sin_proveedor', { clave: false }],
  ])(
    '%s: 200 con el motivo y el negocio, sin restantes',
    async (motivo, op) => {
      const { servicio, prisma } = montar(op);

      const estado = await servicio.estado(DUENO);

      expect(estado).toMatchObject({
        disponible: false,
        motivo,
        restantesHoy: null,
      });
      expect(estado.negocio?.empresaId).toBe(5);
      expect(prisma.asistenteMensaje.count).not.toHaveBeenCalled();
    },
  );

  it('las puertas van en orden: alcance → plan → todos los negocios → este negocio → proveedor', async () => {
    const todoMal = {
      plan: PlanEmpresa.FREE,
      activoNegocios: false,
      negocio: { activo: false },
      clave: false,
    };
    const pasos: Array<[Parameters<typeof montar>[0], MotivoNegocio]> = [
      [{ ...todoMal, empresa: null }, 'sin_alcance'],
      [todoMal, 'sin_plan'],
      [{ ...todoMal, plan: PlanEmpresa.PRO }, 'apagado'],
      [
        { ...todoMal, plan: PlanEmpresa.PRO, activoNegocios: true },
        'negocio_apagado',
      ],
      [
        {
          ...todoMal,
          plan: PlanEmpresa.PRO,
          activoNegocios: true,
          negocio: { activo: true },
        },
        'sin_proveedor',
      ],
      [
        {
          plan: PlanEmpresa.PRO,
          activoNegocios: true,
          negocio: { activo: true },
          clave: true,
        },
        null,
      ],
    ];
    for (const [op, motivo] of pasos) {
      const { servicio } = montar(op);
      expect((await servicio.estado(DUENO)).motivo).toBe(motivo);
    }
  });

  it('cada puerta cerrada no mira las de detrás', async () => {
    const sinPlan = montar({ plan: PlanEmpresa.FREE });
    await sinPlan.servicio.estado(DUENO);
    expect(sinPlan.plan.estadoDe).toHaveBeenCalledWith(5);
    expect(sinPlan.prisma.asistenteNegocio.findUnique).not.toHaveBeenCalled();
    expect(sinPlan.config.proveedor).not.toHaveBeenCalled();

    const apagado = montar({ activoNegocios: false });
    await apagado.servicio.estado(DUENO);
    expect(apagado.prisma.asistenteNegocio.findUnique).not.toHaveBeenCalled();

    const negocioApagado = montar({ negocio: { activo: false } });
    await negocioApagado.servicio.estado(DUENO);
    expect(
      negocioApagado.prisma.asistenteNegocio.findUnique,
    ).toHaveBeenCalledWith({
      where: { empresaId: 5 },
      select: { activo: true },
    });
    expect(negocioApagado.config.proveedor).not.toHaveBeenCalled();
  });

  it('sin fila del negocio, encendido', async () => {
    const { servicio } = montar({ negocio: null });
    expect((await servicio.estado(DUENO)).motivo).toBeNull();
  });

  it('un rol que no es del panel recibe 403 (si el RolesGuard no lo paró antes)', async () => {
    const { servicio, plan } = montar();
    const cuerpo = await prohibido(
      servicio.estado({ ...DUENO, role: Role.EMPLOYEE }),
    );
    expect(cuerpo.motivo).toBe('sin_alcance');
    expect(plan.estadoDe).not.toHaveBeenCalled();
  });
});

describe('AsistenteNegocioService · las demás rutas con una puerta cerrada', () => {
  const casos: Array<
    [Exclude<MotivoNegocio, null>, Parameters<typeof montar>[0]]
  > = [
    ['sin_alcance', { empresa: null }],
    ['sin_plan', { plan: PlanEmpresa.FREE }],
    ['apagado', { activoNegocios: false }],
    ['negocio_apagado', { negocio: { activo: false } }],
    ['sin_proveedor', { clave: false }],
  ];

  it.each(casos)(
    '%s: 403 con el texto y el motivo en conversación, nueva y chat, sin tocar nada',
    async (motivo, op) => {
      const { servicio, prisma, turnos } = montar({
        ...op,
        conversaciones: [conversacion({ id: 'conv-1' })],
      });
      const intentos = [
        () => servicio.conversacionActual(DUENO),
        () => servicio.nuevaConversacion(DUENO),
        () => servicio.chat(DUENO, { texto: 'Hola', conversacionId: 'conv-1' }),
      ];
      for (const intento of intentos) {
        expect(await prohibido(intento())).toEqual({
          statusCode: 403,
          error: 'Forbidden',
          message: textoNegocioNoDisponible(motivo, 'es'),
          motivo,
        });
      }
      for (const fn of Object.values(prisma.asistenteConversacion)) {
        expect(fn).not.toHaveBeenCalled();
      }
      expect(prisma.asistenteMensaje.count).not.toHaveBeenCalled();
      expect(turnos.responder).not.toHaveBeenCalled();
    },
  );

  it('el 403 va en el idioma de la cuenta y, si no se puede leer, en español', async () => {
    const ingles = montar({ plan: PlanEmpresa.FREE, idioma: 'en' });
    expect(
      (await prohibido(ingles.servicio.chat(DUENO, { texto: 'Hi' }))).message,
    ).toBe(
      'The Bookmy Assistant is for businesses with Bookmy CRM Pro or Bookmy Platinum.',
    );

    const sinCuenta = montar({ plan: PlanEmpresa.FREE });
    sinCuenta.prisma.users.findUnique.mockRejectedValue(
      new Error('sin conexión'),
    );
    expect(
      (await prohibido(sinCuenta.servicio.chat(DUENO, { texto: 'Hola' })))
        .message,
    ).toBe(
      'El Asistente Bookmy es para negocios con Bookmy CRM Pro o Bookmy Platino.',
    );
  });

  it('cada motivo tiene su texto en español y en inglés', () => {
    const motivos: Array<Exclude<MotivoNegocio, null>> = [
      'sin_alcance',
      'sin_plan',
      'apagado',
      'negocio_apagado',
      'sin_proveedor',
    ];
    for (const motivo of motivos) {
      const es = textoNegocioNoDisponible(motivo, 'es');
      const en = textoNegocioNoDisponible(motivo, 'en');
      expect(es.length).toBeGreaterThan(10);
      expect(en.length).toBeGreaterThan(10);
      expect(es).not.toBe(en);
    }
  });

  it('el admin de sede con otra empresa en la sesión: 403 antes de crear nada', async () => {
    const { servicio, prisma, turnos } = montar();
    const cuerpo = await prohibido(
      servicio.chat({ ...ADMIN_SEDE, empresaId: 99 }, { texto: 'Hola' }),
    );
    expect(cuerpo.motivo).toBe('sin_alcance');
    expect(prisma.asistenteConversacion.create).not.toHaveBeenCalled();
    expect(prisma.asistenteConversacion.updateMany).not.toHaveBeenCalled();
    expect(turnos.responder).not.toHaveBeenCalled();
  });
});

/* ── Topes ─────────────────────────────────────────────────── */

describe('AsistenteNegocioService · topes', () => {
  const config = { topeUsuarioDia: 80, topeNegocioDia: 300, topeDiario: 5000 };

  it('lo que queda: el mínimo entre su tope y el del negocio, nunca negativo', () => {
    expect(
      topesDe({ delUsuario: 4, delNegocio: 30, dePlataforma: 0 }, config)
        .restantesHoy,
    ).toBe(76);
    expect(
      topesDe({ delUsuario: 4, delNegocio: 290, dePlataforma: 0 }, config)
        .restantesHoy,
    ).toBe(10);
    expect(
      topesDe({ delUsuario: 95, delNegocio: 30, dePlataforma: 0 }, config)
        .restantesHoy,
    ).toBe(0);
  });

  it('se pasa al superarlo (el mensaje que lo iguala aún se contesta), mirando usuario → negocio → plataforma', () => {
    const pasado = (
      delUsuario: number,
      delNegocio: number,
      dePlataforma: number,
    ) => topesDe({ delUsuario, delNegocio, dePlataforma }, config).pasado;
    expect(pasado(80, 300, 5000)).toBeNull();
    expect(pasado(81, 301, 5001)).toBe('usuario');
    expect(pasado(80, 301, 5001)).toBe('negocio');
    expect(pasado(80, 300, 5001)).toBe('plataforma');
  });

  it('cuenta lo de hoy (UTC): los suyos en todos los canales, los de su empresa en el panel y APP + NEGOCIO de toda la plataforma', async () => {
    const { servicio, prisma } = montar({
      conteos: { delUsuario: 81, delNegocio: 12, dePlataforma: 4000 },
    });
    const sesion = {
      userId: 7,
      alcance: { empresaId: 5 },
    } as unknown as EntradaTurnoNegocio['sesion'];

    const topes = await servicio.topes(sesion, {
      ...config,
    } as never);

    expect(topes).toEqual({
      delUsuario: 81,
      delNegocio: 12,
      dePlataforma: 4000,
      restantesHoy: 0,
      pasado: 'usuario',
    });
    const filtros = (
      prisma.asistenteMensaje.count.mock.calls as Array<[FiltroDeConteo]>
    ).map(([q]) => q.where);
    expect(filtros.map((w) => w.conversacion)).toEqual([
      { is: { userId: 7 } },
      { is: { canal: 'NEGOCIO', empresaId: 5 } },
      { is: { canal: { in: ['APP', 'NEGOCIO'] } } },
    ]);
    for (const w of filtros) {
      expect(w.rol).toBe('user');
      /* Los Confirmar repetidos (con herramientas) no cuentan. */
      expect(w.herramientas).toEqual({ equals: Prisma.DbNull });
      const desde = w.createdAt.gte;
      expect(desde.toISOString()).toMatch(/T00:00:00\.000Z$/);
      expect(Date.now() - desde.getTime()).toBeLessThan(86_400_000);
    }
  });
});

/* ── Conversaciones ────────────────────────────────────────── */

describe('AsistenteNegocioService · conversaciones', () => {
  it('pinta la suya abierta, en orden, con sus tarjetas y lo que le queda hoy', async () => {
    const { servicio, prisma } = montar({
      conversaciones: [
        conversacion({
          id: 'conv-1',
          mensajes: [
            {
              id: 11,
              rol: 'user',
              texto: '¿Qué citas hay hoy?',
              tarjetas: null,
              createdAt: new Date('2026-12-22T09:00:00Z'),
            },
            {
              id: 12,
              rol: 'assistant',
              texto: 'Hoy tienes dos.',
              tarjetas: [{ tipo: 'aviso', texto: 'Dos citas' }],
              createdAt: new Date('2026-12-22T09:00:05Z'),
            },
          ],
        }),
      ],
    });

    const r = await servicio.conversacionActual(DUENO);

    expect(prisma.asistenteConversacion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 7,
          canal: 'NEGOCIO',
          empresaId: 5,
          sedeId: null,
          abierta: true,
        },
      }),
    );
    expect(r).toEqual({
      conversacionId: 'conv-1',
      mensajes: [
        {
          id: 11,
          rol: 'user',
          texto: '¿Qué citas hay hoy?',
          tarjetas: [],
          createdAt: '2026-12-22T09:00:00.000Z',
        },
        {
          id: 12,
          rol: 'assistant',
          texto: 'Hoy tienes dos.',
          tarjetas: [{ tipo: 'aviso', texto: 'Dos citas' }],
          createdAt: '2026-12-22T09:00:05.000Z',
        },
      ],
      restantesHoy: 76,
    });
  });

  it('no enseña conversaciones de otro usuario, de otro alcance, de la app ni cerradas', async () => {
    const { servicio } = montar({
      conversaciones: [
        conversacion({ id: 'de-otro', userId: 99 }),
        conversacion({ id: 'otra-empresa', empresaId: 6 }),
        conversacion({ id: 'de-una-sede', sedeId: 3 }),
        conversacion({ id: 'de-la-app', canal: 'APP', empresaId: null }),
        conversacion({ id: 'cerrada', abierta: false }),
      ],
    });
    expect(await servicio.conversacionActual(DUENO)).toEqual({
      conversacionId: null,
      mensajes: [],
      restantesHoy: 76,
    });
  });

  it('el admin de sede lee y crea las de su sede', async () => {
    const { servicio, prisma, conversaciones } = montar({
      conversaciones: [
        conversacion({ id: 'sin-sede', userId: 8 }),
        conversacion({ id: 'de-su-sede', userId: 8, sedeId: 3 }),
      ],
    });
    expect((await servicio.conversacionActual(ADMIN_SEDE)).conversacionId).toBe(
      'de-su-sede',
    );

    await servicio.chat(ADMIN_SEDE, { texto: 'Hola' });
    expect(prisma.asistenteConversacion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 8,
          canal: 'NEGOCIO',
          empresaId: 5,
          sedeId: 3,
        }) as unknown,
      }),
    );
    expect(conversaciones.at(-1)?.sedeId).toBe(3);
  });

  it('nueva: cierra las suyas del panel (no las de la app) y devuelve la conversación vacía', async () => {
    const { servicio, conversaciones } = montar({
      conversaciones: [
        conversacion({ id: 'conv-1' }),
        conversacion({ id: 'de-la-app', canal: 'APP', empresaId: null }),
        conversacion({ id: 'de-otro', userId: 99 }),
      ],
    });

    expect(await servicio.nuevaConversacion(DUENO)).toEqual({
      conversacionId: null,
      mensajes: [],
      restantesHoy: 76,
    });
    expect(conversaciones.map((c) => [c.id, c.abierta])).toEqual([
      ['conv-1', false],
      ['de-la-app', true],
      ['de-otro', true],
    ]);
  });
});

describe('AsistenteNegocioService · chat', () => {
  it('con la suya: se la pasa al turno con su sesión, su alcance y sus topes', async () => {
    const { servicio, prisma, turnos } = montar({
      conversaciones: [
        conversacion({
          id: 'conv-1',
          turnos: 4,
          contexto: { turnoActual: 4 },
          mensajes: [
            {
              id: 1,
              rol: 'user',
              texto: 'Hola',
              tarjetas: null,
              createdAt: new Date(),
            },
          ],
        }),
      ],
    });
    const dto = { texto: 'Reserva a Ana', conversacionId: 'conv-1' };

    const r = await servicio.chat(DUENO, dto);

    expect(r).toBe(RESPUESTA);
    expect(prisma.asistenteConversacion.create).not.toHaveBeenCalled();
    expect(prisma.asistenteConversacion.updateMany).not.toHaveBeenCalled();
    const entrada = entradaDe(turnos);
    expect(entrada.conversacion).toEqual({
      id: 'conv-1',
      turnos: 4,
      contexto: { turnoActual: 4 },
      nueva: false,
    });
    expect(entrada.dto).toBe(dto);
    expect(entrada.config).toMatchObject({ topeNegocioDia: 300 });
    expect(entrada.inicio).toBeLessThanOrEqual(Date.now());
    expect(entrada.sesion).toEqual({
      usuario: DUENO,
      userId: 7,
      rol: 'COMPANY_ADMIN',
      idioma: 'es',
      nombre: 'Ana López',
      alcance: expect.objectContaining({
        empresaId: 5,
        sedeFija: null,
      }) as unknown,
    });
    /* Los topes se cuentan cuando el turno los pide, no antes. */
    expect(prisma.asistenteMensaje.count).not.toHaveBeenCalled();
    expect(await entrada.topes()).toMatchObject({
      delUsuario: 4,
      delNegocio: 30,
      dePlataforma: 900,
      restantesHoy: 76,
      pasado: null,
    });
  });

  it('con una de otro usuario: no la toca, cierra las suyas y empieza otra', async () => {
    const { servicio, prisma, turnos, conversaciones } = montar({
      conversaciones: [
        conversacion({ id: 'suya' }),
        conversacion({ id: 'ajena', userId: 99 }),
      ],
    });

    await servicio.chat(DUENO, { texto: 'Hola', conversacionId: 'ajena' });

    expect(prisma.asistenteConversacion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 7,
          canal: 'NEGOCIO',
          empresaId: 5,
          sedeId: null,
          abierta: true,
          id: 'ajena',
        },
      }),
    );
    /* Cada una sobre los turnos que se leyeron: si empezó otro turno entre
       medias, no se cierra. */
    expect(prisma.asistenteConversacion.updateMany).toHaveBeenCalledWith({
      where: { id: 'suya', turnos: 2, abierta: true },
      data: { abierta: false },
    });
    const ajena = conversaciones.find((c) => c.id === 'ajena');
    expect(ajena).toMatchObject({ userId: 99, abierta: true, turnos: 2 });
    expect(entradaDe(turnos).conversacion).toMatchObject({
      id: 'nueva-1',
      nueva: true,
    });
    expect(conversaciones.find((c) => c.id === 'suya')?.abierta).toBe(false);
  });

  it('con una de otra empresa, de la app o ya cerrada: empieza otra', async () => {
    for (const fila of [
      conversacion({ id: 'conv-1', empresaId: 6 }),
      conversacion({ id: 'conv-1', canal: 'APP', empresaId: null }),
      conversacion({ id: 'conv-1', abierta: false }),
    ]) {
      const { servicio, turnos } = montar({ conversaciones: [fila] });
      await servicio.chat(DUENO, { texto: 'Hola', conversacionId: 'conv-1' });
      expect(entradaDe(turnos).conversacion.id).toBe('nueva-1');
    }
  });

  it('sin conversación: crea una del panel con su empresa y la memoria vacía', async () => {
    const { servicio, prisma, turnos } = montar();

    await servicio.chat(DUENO, { texto: 'Hola' });

    expect(prisma.asistenteConversacion.findFirst).not.toHaveBeenCalled();
    const creada = prisma.asistenteConversacion.create.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(creada.data).toMatchObject({
      userId: 7,
      canal: 'NEGOCIO',
      empresaId: 5,
      sedeId: null,
    });
    expect(creada.data.contexto).toEqual(expect.any(Object));
    expect(entradaDe(turnos).conversacion).toMatchObject({
      id: 'nueva-1',
      turnos: 0,
      nueva: true,
    });
  });

  it('el idioma y el nombre del turno salen de la cuenta (perfil de admin o user_data)', async () => {
    const { servicio, prisma, turnos } = montar({ idioma: 'en' });
    prisma.users.findUnique.mockResolvedValue({
      UserData: { idioma: 'en', name: '  Luis Pérez ' },
      AdminProfile: null,
    });

    await servicio.chat(ADMIN_SEDE, { texto: 'Hi' });

    expect(entradaDe(turnos).sesion).toMatchObject({
      rol: 'BRANCH_ADMIN',
      idioma: 'en',
      nombre: 'Luis Pérez',
    });
  });
});

describe('AsistenteNegocioService · nueva conversación con un turno en marcha', () => {
  /** La memoria de una conversación con la marca de su turno. */
  const conMarca = (turno: number, minutos: number, idiomaEscrito?: 'en') => ({
    ...memoriaNegocioVacia(),
    ...(idiomaEscrito ? { idiomaEscrito } : {}),
    enCurso: {
      turno,
      hasta: new Date(Date.now() + minutos * 60_000).toISOString(),
    },
  });

  /** El 409 (o el error, si no es un 409). */
  async function ocupada(intento: Promise<unknown>) {
    const error = await intento.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ConflictException);
    return (error as ConflictException).message;
  }

  it('nueva mientras la abierta tiene un turno en marcha: 409 con un texto claro, y sigue abierta', async () => {
    const { servicio, prisma, conversaciones } = montar({
      conversaciones: [
        conversacion({ id: 'conv-1', turnos: 3, contexto: conMarca(3, 1) }),
      ],
    });

    expect(await ocupada(servicio.nuevaConversacion(DUENO))).toBe(
      textoNegocioTurnoEnCurso('es'),
    );
    expect(conversaciones[0].abierta).toBe(true);
    expect(prisma.asistenteConversacion.updateMany).not.toHaveBeenCalled();
  });

  it('el texto va en el idioma en que escribe', async () => {
    const { servicio } = montar({
      conversaciones: [
        conversacion({
          id: 'conv-1',
          turnos: 3,
          contexto: conMarca(3, 1, 'en'),
        }),
      ],
    });

    expect(await ocupada(servicio.nuevaConversacion(DUENO))).toBe(
      textoNegocioTurnoEnCurso('en'),
    );
    expect(textoNegocioTurnoEnCurso('es')).not.toBe(
      textoNegocioTurnoEnCurso('en'),
    );
  });

  it('una marca caducada o de un turno anterior no la retiene: se cierra', async () => {
    for (const contexto of [conMarca(3, -1), conMarca(2, 1)]) {
      const { servicio, conversaciones } = montar({
        conversaciones: [conversacion({ id: 'conv-1', turnos: 3, contexto })],
      });

      await servicio.nuevaConversacion(DUENO);

      expect(conversaciones[0].abierta).toBe(false);
    }
  });

  it('un turno que empieza mientras se cierra: 409 y sigue abierta', async () => {
    const { servicio, prisma, conversaciones } = montar({
      conversaciones: [
        conversacion({ id: 'conv-1', turnos: 3, contexto: conMarca(3, 1) }),
      ],
    });
    /* Se leyó con 2 turnos y sin marca; al ir a cerrarla ya va por el 3. */
    prisma.asistenteConversacion.findMany.mockResolvedValueOnce([
      { id: 'conv-1', turnos: 2, contexto: {} },
    ]);

    expect(await ocupada(servicio.nuevaConversacion(DUENO))).toBe(
      textoNegocioTurnoEnCurso('es'),
    );
    expect(conversaciones[0].abierta).toBe(true);
  });

  it('un turno que empezó y acabó mientras se cierra: se vuelve a leer y se cierra', async () => {
    const { servicio, prisma, conversaciones } = montar({
      conversaciones: [conversacion({ id: 'conv-1', turnos: 3 })],
    });
    prisma.asistenteConversacion.findMany.mockResolvedValueOnce([
      { id: 'conv-1', turnos: 2, contexto: {} },
    ]);

    await servicio.nuevaConversacion(DUENO);

    expect(conversaciones[0].abierta).toBe(false);
  });

  it('un mensaje con una conversación que ya no vale mientras la abierta tiene un turno en marcha: 409, sin crear otra', async () => {
    const { servicio, prisma, turnos, conversaciones } = montar({
      conversaciones: [
        conversacion({ id: 'conv-1', turnos: 3, contexto: conMarca(3, 1) }),
      ],
    });

    expect(
      await ocupada(
        servicio.chat(DUENO, { texto: 'Hola', conversacionId: 'vieja' }),
      ),
    ).toBe(textoNegocioTurnoEnCurso('es'));
    expect(prisma.asistenteConversacion.create).not.toHaveBeenCalled();
    expect(turnos.responder).not.toHaveBeenCalled();
    expect(conversaciones[0].abierta).toBe(true);
  });
});

describe('visibleNegocio', () => {
  it('lo que no es del usuario se pinta como del asistente; sin tarjetas, lista vacía', () => {
    expect(
      visibleNegocio({
        id: 3,
        rol: 'tool',
        texto: null,
        tarjetas: { tipo: 'aviso' },
        createdAt: new Date('2026-12-22T10:00:00Z'),
      }),
    ).toEqual({
      id: 3,
      rol: 'assistant',
      texto: null,
      tarjetas: [],
      createdAt: '2026-12-22T10:00:00.000Z',
    });
  });
});
