/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. Estas pruebas no usan ni el cron ni los eventos. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

import { Logger } from '@nestjs/common';
import { AppointmentStatus, Role } from '@prisma/client';
import { TarjetaConfirmada } from '../asistente-bookmy.tipos';
import { RELACION_RESERVABLE } from '../servicios/catalogo.service';
import { SesionNegocio, TarjetaNegocio } from './asistente-negocio.tipos';
import { HERRAMIENTAS_NEGOCIO } from './herramientas-negocio';
import {
  diceUnaSedeParaLaReserva,
  encajaServicio,
  esAgendaGeneral,
  HerramientasNegocioService,
  loDeSiempreDe,
  sedeAdondeMoverLaCita,
  sedeDeSiempre,
  sedeQuePideElMensaje,
  sedesNombradasComoUnSitio,
  sedesQueExcluyeElMensaje,
  sinTratamientoDelante,
  TurnoHerramientasNegocio,
} from './herramientas-negocio.service';
import {
  HuecoNegocio,
  MemoriaNegocio,
  memoriaNegocioVacia,
  PropuestaNegocio,
} from './memoria-negocio';

const AHORA = new Date('2026-12-22T09:00:00.000Z');

const SESION: SesionNegocio = {
  usuario: {
    userId: 7,
    email: 'dueno@aura.es',
    role: Role.COMPANY_ADMIN,
    empresaId: 5,
    sedeId: null,
  },
  userId: 7,
  rol: 'COMPANY_ADMIN',
  idioma: 'es',
  nombre: 'Marta',
  alcance: {
    empresaId: 5,
    empresa: 'Estudio Aura',
    countryId: 2,
    sedes: [
      { id: 3, nombre: 'Centro', zona: 'Europe/Madrid' },
      { id: 4, nombre: 'Norte', zona: 'Europe/Madrid' },
    ],
    sedeFija: null,
  },
};

const SESION_SEDE: SesionNegocio = {
  ...SESION,
  usuario: {
    userId: 8,
    email: 'luis@aura.es',
    role: Role.BRANCH_ADMIN,
    empresaId: 5,
    sedeId: 3,
  },
  userId: 8,
  rol: 'BRANCH_ADMIN',
  alcance: { ...SESION.alcance, sedes: [SESION.alcance.sedes[0]], sedeFija: 3 },
};

const ANA = { id: 40, nombre: 'Ana López', contacto: '…678 · a***@gmail.com' };

/** Un hueco del 23/12 en la sede 3 (Madrid, UTC+1). */
const hueco = (
  ref: string,
  hora: string,
  profesionalId = 21,
  citaId: number | null = null,
): HuecoNegocio => {
  const [h, m] = hora.split(':').map(Number);
  const inicio = new Date(Date.UTC(2026, 11, 23, h - 1, m));
  return {
    ref,
    sedeId: 3,
    sede: 'Centro',
    dia: '2026-12-23',
    hora,
    profesionalId,
    profesional: profesionalId === 21 ? 'Lucía' : 'Pablo',
    citaId,
    tramo: {
      servicioId: 11,
      servicio: 'Corte',
      profesionalId,
      profesional: profesionalId === 21 ? 'Lucía' : 'Pablo',
      inicio: inicio.toISOString(),
      fin: new Date(inicio.getTime() + 45 * 60_000).toISOString(),
      duracion: 45,
      importe: 25,
      moneda: 'EUR',
    },
  };
};

/** Lo que devuelve la agenda: huecos del 23/12 (minuto local, profesional). */
const agendaCon = (huecos: Array<[number, number]>, dia = '2026-12-23') => ({
  ok: true as const,
  sede: { id: 3, nombre: 'Centro', direccion: 'Calle Mayor 1' },
  zona: 'Europe/Madrid',
  servicio: {
    id: 11,
    nombre: 'Corte',
    tarifa: { importe: 25, duracion: 45, moneda: 'EUR' },
    tarifas: [{ importe: 25, duracion: 45, moneda: 'EUR' }],
  },
  extra: null,
  diaPedido: dia,
  dia,
  huecos: huecos.map(([inicioMin, profesionalId]) => {
    const inicio = new Date(Date.UTC(2026, 11, 23, 0, inicioMin - 60));
    return {
      dia,
      inicioMin,
      profesionalId,
      profesional: profesionalId === 21 ? 'Lucía' : `Pro ${profesionalId}`,
      tramos: [
        {
          servicioId: 11,
          duracion: 45,
          inicio,
          fin: new Date(inicio.getTime() + 45 * 60_000),
        },
      ],
    };
  }),
  libresEseDia: huecos.length,
  otrosDias: [],
});

/** La cita 77 de Ana, tal como la lee citaParaCambiar. */
const CITA_LEIDA = {
  id: 77,
  sedeId: 3,
  serviceId: 11,
  profesionalId: 21,
  duracion: 45,
  estado: AppointmentStatus.CONFIRMED,
  horaInicio: new Date('2026-12-23T09:00:00.000Z'),
  userId: 40,
  profesional: { nombre: 'Lucía' },
  service: { translations: [{ language: 'es', name: 'Corte' }] },
  sede: { nombre: 'Centro' },
  user: {
    email: 'ana.lopez@gmail.com',
    UserData: { name: 'Ana López', phone: '+34600123678' },
  },
};

/** Una fila del catálogo: un servicio en una sede, con quien lo hace. */
const relacion = (
  profesionalId = 21,
  servicioId = 11,
  nombres: Array<[string, string]> = [['es', 'Corte']],
  sedeId = 3,
) => ({
  sedeId,
  serviceId: servicioId,
  profesional: {
    id: profesionalId,
    nombre: profesionalId === 21 ? 'Lucía' : `Pro ${profesionalId}`,
  },
  service: {
    translations: nombres.map(([language, name]) => ({ language, name })),
    prices: [{ amount: 25, duration: 45, currency: 'EUR' }],
  },
  sede: {
    nombre: sedeId === 3 ? 'Centro' : 'Norte',
    empresa: { country: { moneda: 'EUR' } },
  },
});

/**
 * Lo de siempre de Ana López (40) y Luis Gil (30), por defecto (undécima
 * ronda): sus cortes en Centro. El dueño de estas pruebas tiene dos sedes,
 * y una reserva nueva en que no se dice la sede va a la de siempre del
 * cliente (si no tiene una, pregunta): aquí es Centro, donde ya buscaban.
 * Dos cada uno: con una sola visita no hay «de siempre» (R8A-12).
 */
const CITAS_DE_SIEMPRE = [40, 40, 30, 30].map((userId) => ({
  userId,
  sedeId: 3,
  serviceId: 11,
  profesionalId: 21,
  profesional: { nombre: 'Lucía' },
  service: { translations: [{ language: 'es', name: 'Corte' }] },
}));

/** Las citas que lee appointment.findMany: lo de siempre (userId.in) o nada. */
const citasPorDefecto = (q?: { where?: { userId?: unknown } }) => {
  const u = q?.where?.userId as { in?: unknown } | undefined;
  const ids = Array.isArray(u?.in) ? (u.in as number[]) : null;
  return Promise.resolve(
    ids ? CITAS_DE_SIEMPRE.filter((c) => ids.includes(c.userId)) : [],
  );
};

function montar() {
  const prisma = {
    sede: { findMany: jest.fn().mockResolvedValue([]) },
    profesional: {
      findFirst: jest.fn().mockResolvedValue({ id: 21 }),
      findMany: jest.fn().mockResolvedValue([{ id: 21 }]),
    },
    serviceSedeProfesional: {
      findMany: jest.fn().mockResolvedValue([relacion()]),
    },
    users: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    appointment: {
      findFirst: jest.fn().mockResolvedValue(CITA_LEIDA),
      findMany: jest.fn().mockImplementation(citasPorDefecto),
    },
  };
  const agenda = {
    buscarHuecos: jest.fn().mockResolvedValue(agendaCon([[600, 21]])),
  };
  const acciones = {
    clienteAccesible: jest.fn().mockResolvedValue(true),
    usuarioExistente: jest.fn().mockResolvedValue(null),
    usuarioPorContacto: jest.fn().mockResolvedValue(null),
    reservar: jest.fn().mockResolvedValue({ ok: true, citaId: 900 }),
    cancelar: jest.fn().mockResolvedValue({ ok: true }),
    mover: jest.fn().mockResolvedValue({ ok: true }),
    darDeAlta: jest
      .fn()
      .mockResolvedValue({ ok: true, clienteId: 55, existente: null }),
  };
  const servicio = new HerramientasNegocioService(
    prisma as never,
    agenda as never,
    acciones as never,
  );
  return { servicio, prisma, agenda, acciones };
}

function turnoDe(
  ctx: MemoriaNegocio,
  extra: Partial<TurnoHerramientasNegocio> = {},
): TurnoHerramientasNegocio & { guardarContexto: jest.Mock } {
  return {
    ctx,
    sesion: SESION,
    conversacionId: 'conv-1',
    turno: 4,
    idioma: 'es',
    confirmadaConBoton: null,
    siClaroPara: null,
    enRevision: false,
    guardarContexto: jest.fn().mockResolvedValue(undefined),
    ...extra,
  } as TurnoHerramientasNegocio & { guardarContexto: jest.Mock };
}

/** Memoria con Ana (k1) en foco (elegida en este turno) y el hueco h2 de las 10:00 con Lucía. */
function memoriaConAnaYHueco(): MemoriaNegocio {
  const ctx = memoriaNegocioVacia();
  ctx.contador = 2;
  ctx.clientes = [
    { ref: 'k1', ...ANA, deFuera: false, creadoAqui: false, turno: 4 },
  ];
  ctx.clienteFoco = 40;
  ctx.huecos = [hueco('h2', '10:00')];
  return ctx;
}

/** Memoria con Ana (k1) en foco (elegida en este turno) y su cita 77 (c5) pendiente de mover. */
function memoriaConCitaAMover(): MemoriaNegocio {
  const ctx = memoriaNegocioVacia();
  ctx.contador = 5;
  ctx.clientes = [
    { ref: 'k1', ...ANA, deFuera: false, creadoAqui: false, turno: 4 },
  ];
  ctx.clienteFoco = 40;
  ctx.citas = [
    {
      ref: 'c5',
      id: 77,
      sedeId: 3,
      clienteId: 40,
      clienteNombre: 'Ana López',
      resumen: '…',
    },
  ];
  ctx.citaAMover = 'c5';
  /* la apuntó el botón Mover en este turno (4) */
  ctx.citaAMoverVence = {
    ref: 'c5',
    hasta: '2026-12-22T09:15:00.000Z',
    turno: 4,
  };
  return ctx;
}

const propuestaDeReserva = (
  turno = 3,
  expiraEn = '2026-12-22T09:15:00.000Z',
): PropuestaNegocio => {
  const h = hueco('h2', '10:00');
  return {
    ref: 'p3',
    tipo: 'RESERVA',
    turno,
    expiraEn,
    clienteId: 40,
    clienteNombre: 'Ana López',
    cliente: ANA,
    reserva: {
      sedeId: 3,
      sede: 'Centro',
      direccion: 'Calle Mayor 1',
      dia: h.dia,
      hora: h.hora,
      tramo: h.tramo,
      notas: null,
    },
  };
};

const sinLlamadas = (...mocks: jest.Mock[]) => {
  for (const m of mocks) expect(m).not.toHaveBeenCalled();
};

beforeAll(() => {
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});
beforeEach(() => {
  jest.useFakeTimers({ now: AHORA });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('HerramientasNegocioService · solo las herramientas del negocio', () => {
  it.each([
    'mis_citas',
    'sugerir_extra',
    'buscar_servicios',
    'preparar_reserva_app',
    'borrar_todo',
  ])('rechaza «%s» sin leer ni escribir nada', async (nombre) => {
    const { servicio, prisma, agenda, acciones } = montar();

    const r = await servicio.ejecutar(
      nombre,
      { ref: 'p1' },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(r.datos.error).toEqual(expect.any(String));
    expect(r.resumen).toContain('rechazada');
    expect(r.tarjetas).toEqual([]);
    sinLlamadas(
      prisma.users.findMany,
      prisma.appointment.findFirst,
      prisma.sede.findMany,
      agenda.buscarHuecos,
      acciones.reservar,
      acciones.cancelar,
      acciones.mover,
      acciones.darDeAlta,
    );
  });
});

describe('HerramientasNegocioService · alcance antes de leer', () => {
  it('ver_negocio: una sede ajena se rechaza sin leer nada (y dice cuál es la suya)', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.ejecutar(
      'ver_negocio',
      { sede_id: 4 },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    expect(r.datos.error).toBe(
      'Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede, «Centro». Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede. Su sede: «Centro» = sede_id 3. Usa ese sede_id.',
    );
    sinLlamadas(prisma.sede.findMany, prisma.profesional.findMany);
  });

  it('buscar_huecos: una sede ajena se rechaza antes de mirar la agenda (con las que valen)', async () => {
    const { servicio, agenda, prisma } = montar();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 9, servicio_id: 11 },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(r.datos.error).toBe(
      'Esa sede no es de tu negocio. Sus sedes: «Centro» = sede_id 3; «Norte» = sede_id 4. Usa uno de esos sede_id.',
    );
    sinLlamadas(agenda.buscarHuecos, prisma.serviceSedeProfesional.findMany);
  });

  it('buscar_huecos: un profesional_id que no puede gestionar es un error del id, con los que valen (nunca «no existe»)', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.profesional.findFirst.mockResolvedValue(null);

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, profesional_id: 99 },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    expect(prisma.profesional.findFirst).toHaveBeenCalledWith({
      where: { id: 99, sedeId: 3 },
      select: { id: true, nombre: true },
    });
    expect(r.datos.error).toBe(
      'El profesional_id 99 no es correcto: no es de ningún profesional que puedas gestionar que haga «Corte» en «Centro». Es un error del id, no del profesional: NO le digas que ese profesional no existe, no trabaja ahí o no está disponible. Los que valen: «Lucía» = profesional_id 21. Usa uno de esos (o ninguno, para cualquiera).',
    );
    expect(r.datos.error).not.toContain('no es de tu negocio');
    sinLlamadas(agenda.buscarHuecos);
  });

  it('buscar_huecos: un profesional suyo que no hace ese servicio allí se dice tal cual, con quién lo hace', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.profesional.findFirst.mockResolvedValue({
      id: 26,
      nombre: 'Marco Ruiz',
    });

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, profesional_id: 26 },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(r.datos.error).toBe(
      '«Marco Ruiz» (profesional_id 26) no hace «Corte» en «Centro». Lo hacen: «Lucía» = profesional_id 21. Díselo así y ofrece otro profesional u otra sede.',
    );
    sinLlamadas(agenda.buscarHuecos);
  });

  it('buscar_huecos: un servicio_id que no es de esa sede (u otro negocio) no llega a la agenda ni se nombra', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21, 11),
      relacion(22, 12, [['es', 'Tinte']]),
    ]);

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 1 },
      turnoDe(memoriaNegocioVacia()),
    );

    /* El catálogo de esa sede, solo con quien puede gestionar. */
    expect(prisma.serviceSedeProfesional.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            RELACION_RESERVABLE,
            {
              sedeId: { in: [3] },
              service: { is: { interno: false } },
              profesional: { is: { sede: { empresaId: 5 } } },
            },
          ],
        },
      }),
    );
    expect(r.datos.error).toBe(
      'El servicio_id 1 no es correcto para «Centro» (sede_id 3): no es un servicio que se pueda reservar allí. Es un error del id: NO le digas que ese servicio no existe ni que no se puede reservar. Los de esa sede: «Corte» = servicio_id 11; «Tinte» = servicio_id 12. Usa uno de esos o búscalo con buscar_servicio.',
    );
    /* Ni herramientas de la app ni nombres de otro negocio. */
    expect(JSON.stringify(r)).not.toMatch(/ver_sede|buscar_servicios/);
    sinLlamadas(agenda.buscarHuecos);
  });

  it('agenda: una sede ajena se rechaza sin leer citas', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.ejecutar(
      'agenda',
      { sede_id: 4 },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    expect(r.datos.error).toBe(
      'Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede, «Centro». Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede. Su sede: «Centro» = sede_id 3. Usa ese sede_id.',
    );
    sinLlamadas(prisma.appointment.findMany);
  });

  it('agenda: un profesional_id que no puede gestionar es un error del id, con los que valen', async () => {
    const { servicio, prisma } = montar();
    prisma.profesional.findFirst.mockResolvedValue(null);
    prisma.profesional.findMany.mockResolvedValue([
      { id: 21, nombre: 'Lucía', sedeId: 3 },
      { id: 26, nombre: 'Marco Ruiz', sedeId: 3 },
    ]);

    const r = await servicio.ejecutar(
      'agenda',
      { profesional_id: 2 },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(r.datos.error).toBe(
      'El profesional_id 2 no es correcto: no es de ningún profesional que puedas gestionar en tus sedes. Es un error del id, no del profesional: NO le digas que ese profesional no existe, no trabaja ahí o no está disponible. Los que valen: «Lucía» = profesional_id 21; «Marco Ruiz» = profesional_id 26. Usa uno de esos (o ninguno, para cualquiera).',
    );
    sinLlamadas(prisma.appointment.findMany);
  });
});

describe('HerramientasNegocioService · buscar_huecos', () => {
  it('con antelación 0 y solo con los profesionales que puede gestionar', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(
      agendaCon([
        [600, 21],
        [615, 99],
        [630, 21],
      ]),
    );
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: 'mañana' },
      turnoDe(ctx),
    );

    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({
        sedeId: 3,
        servicioId: 11,
        fecha: 'mañana',
        antelacionMin: 0,
        ignorarCitaId: null,
        /* entre los que puede gestionar; todas las horas del día (se
           enseñan 6 y con el resto se cuentan las que quedan) */
        maximo: 200,
        profesionalesPermitidos: [21],
        /* los textos de la agenda, con las herramientas del negocio */
        nombresHerramientas: {
          verSede: 'ver_negocio',
          buscarServicios: 'buscar_servicio',
        },
      }),
    );
    expect(ctx.huecos.map((h) => [h.hora, h.profesionalId, h.citaId])).toEqual([
      ['10:00', 21, null],
      ['10:30', 21, null],
    ]);
    const tarjeta = r.tarjetas[0] as Extract<
      TarjetaNegocio,
      { tipo: 'huecos' }
    >;
    expect(tarjeta.tipo).toBe('huecos');
    expect(tarjeta.huecos.map((h) => h.hora)).toEqual(['10:00', '10:30']);
  });

  it('con cita_ref: el servicio, la sede y la duración de la cita, sin contarla como ocupada', async () => {
    const { servicio, agenda, prisma } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.contador = 5;
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen: '…',
      },
    ];
    ctx.citaAMover = 'c5';

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', fecha: '2026-12-24' },
      turnoDe(ctx),
    );

    expect(prisma.appointment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 77, sedeId: { in: [3, 4] } } }),
    );
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({
        sedeId: 3,
        servicioId: 11,
        duracion: 45,
        fecha: '2026-12-24',
        profesionalPreferidoId: 21,
        ignorarCitaId: 77,
        antelacionMin: 0,
      }),
    );
    expect(ctx.huecos.every((h) => h.citaId === 77)).toBe(true);
    /* Hasta que prepare el cambio, sigue queriendo moverla (20 min); la
       apuntó una búsqueda, no el botón Mover (R4M-06). */
    expect(ctx.citaAMover).toBe('c5');
    expect(ctx.citaAMoverVence).toEqual({
      ref: 'c5',
      hasta: '2026-12-22T09:20:00.000Z',
      turno: 4,
      porBusqueda: true,
    });
    expect(r.datos.para_mover).toBe('c5');
  });

  it('con hora_preferida a media jornada, la hora pedida sale en la tarjeta (las más cercanas, por hora)', async () => {
    const { servicio, agenda } = montar();
    /* 12 huecos libres seguidos, de 10:30 a 13:15 */
    agenda.buscarHuecos.mockResolvedValue(
      agendaCon(
        Array.from({ length: 12 }, (_, i): [number, number] => [
          630 + i * 15,
          21,
        ]),
      ),
    );
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 3,
        servicio_id: 11,
        fecha: '2026-12-23',
        hora_preferida: '12:00',
      },
      turnoDe(ctx),
    );

    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ horaPreferida: '12:00', maximo: 200 }),
    );
    expect(ctx.huecos.map((h) => h.hora)).toEqual([
      '11:15',
      '11:30',
      '11:45',
      '12:00',
      '12:15',
      '12:30',
    ]);
    const tarjeta = r.tarjetas[0] as Extract<
      TarjetaNegocio,
      { tipo: 'huecos' }
    >;
    expect(tarjeta.huecos.map((h) => h.hora)).toContain('12:00');
    expect(r.datos.nota).toContain('cerca de las 12:00');
  });

  it('sin hora_preferida, repartidos por el día (no solo los primeros)', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(
      agendaCon(
        [540, 555, 570, 585, 600, 615, 690, 780, 870, 960, 1050, 1140].map(
          (m): [number, number] => [m, 21],
        ),
      ),
    );
    const ctx = memoriaNegocioVacia();

    await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-23' },
      turnoDe(ctx),
    );

    expect(ctx.huecos.map((h) => h.hora)).toEqual([
      '09:00',
      '11:30',
      '13:00',
      '14:30',
      '16:00',
      '17:30',
    ]);
  });

  it('al mover, la fecha, la hora y el profesional que pide se usan, y dice qué se buscó', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21),
      relacion(26),
    ]);
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[615, 26]], '2026-12-29'));
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        cita_ref: 'c5',
        fecha: '2026-12-29',
        hora_preferida: '10:15',
        profesional_id: 26,
      },
      turnoDe(ctx),
    );

    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({
        sedeId: 3,
        servicioId: 11,
        fecha: '2026-12-29',
        horaPreferida: '10:15',
        profesionalId: 26,
        profesionalPreferidoId: 21,
        duracion: 45,
        ignorarCitaId: 77,
        profesionalesPermitidos: [21, 26],
      }),
    );
    expect(r.datos.buscado).toEqual({
      desde: '2026-12-29',
      hasta: '2027-01-11',
      profesional: 'Pro 26',
      hora_preferida: '10:15',
    });
    expect(r.datos.nota).toContain(
      'Buscado: del 2026-12-29 al 2027-01-11, con Pro 26, cerca de las 10:15.',
    );
    expect(
      ctx.huecos.map((h) => [h.dia, h.hora, h.profesionalId, h.citaId]),
    ).toEqual([['2026-12-29', '10:15', 26, 77]]);
  });

  it('al mover sin fecha, busca desde el día de la cita, no desde hoy, y lo dice (VN-02)', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[780, 21]], '2026-12-23'));
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5' },
      turnoDe(ctx, { mensaje: 'Mueve la cita de Ana a las 13:00' }),
    );

    /* la cita 77 es del 23 a las 10:00 (Madrid) */
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: '2026-12-23', ignorarCitaId: 77 }),
    );
    expect(r.datos.buscado).toEqual(
      expect.objectContaining({
        desde: '2026-12-23',
        sin_fecha: true,
        desde_el_dia_de_la_cita: true,
      }),
    );
    expect(r.datos.nota).toContain(
      'Sin fecha: se buscó desde el día de la cita (2026-12-23), no desde hoy. Si te dijo otro día, vuelve a buscar con esa fecha.',
    );
    /* la hora del mensaje ya se usa sola (E3): no hace falta volver a buscar */
    expect(r.datos.buscado).toEqual(
      expect.objectContaining({ hora_preferida: '13:00' }),
    );
    expect(r.datos.nota).not.toContain(
      'Si te dijo una hora, vuelve a buscar con su hora_preferida.',
    );

    /* una reserva nueva sin fecha, desde hoy */
    const nueva = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(memoriaNegocioVacia()),
    );
    expect(agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ fecha: null }),
    );
    expect(nueva.datos.nota).toContain('Sin fecha: se buscó desde hoy');
  });

  it('la descripción de buscar_huecos: al mover se pasan la fecha, la hora y el profesional', () => {
    const def = HERRAMIENTAS_NEGOCIO.find((h) => h.name === 'buscar_huecos');
    expect(def?.description).toContain(
      'la fecha, la hora_preferida y el profesional_id que pida se pasan igual que en cualquier búsqueda',
    );
    expect(def?.description).not.toContain('no hace falta pasarlos');
    const props = (def?.parameters as { properties: Record<string, unknown> })
      .properties;
    expect(props.reserva_nueva).toEqual(
      expect.objectContaining({ type: 'boolean' }),
    );
    /* VN-02: la hora nueva va en hora_preferida; sin fecha, el día de la cita */
    expect(
      (props.hora_preferida as { description: string }).description,
    ).toContain('También al mover: en «muévela a las 13:30», 13:30');
    expect((props.fecha as { description: string }).description).toContain(
      'al mover, desde el día de la cita',
    );
  });

  it('con cita_ref de una cita que ya no se puede mover, no busca', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValue({
      ...CITA_LEIDA,
      estado: AppointmentStatus.COMPLETED,
    });
    const ctx = memoriaNegocioVacia();
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen: '…',
      },
    ];

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5' },
      turnoDe(ctx),
    );

    expect(r.datos.error).toBe(
      'Esa cita ya no está pendiente ni confirmada: es la de «Ana López» del 2026-12-23 a las 10:00. Si te pedían otra cita, mira antes la agenda de su día y usa la cita_ref que salga ahí.',
    );
    sinLlamadas(agenda.buscarHuecos);
  });
});

describe('HerramientasNegocioService · buscar_huecos y la cita que quiere mover', () => {
  it('mientras quiere mover una cita, una búsqueda sin cita_ref es para moverla (y lo dice)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-24' },
      turnoDe(ctx),
    );

    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ ignorarCitaId: 77, duracion: 45 }),
    );
    expect(ctx.huecos.length).toBeGreaterThan(0);
    expect(
      ctx.huecos.every((h) => h.citaId === 77 && h.clienteId == null),
    ).toBe(true);
    expect(r.datos.para_mover).toBe('c5');
    expect(r.datos.cita_ref_aplicada).toBe('c5');
    expect(r.datos.nota).toContain(
      'Sigue pendiente mover la cita c5 (de «Ana López»): esta búsqueda es para moverla (se le aplicó su cita_ref).',
    );
    expect(r.datos.nota).toContain('reserva_nueva: true');
    expect(ctx.citaAMover).toBe('c5');
  });

  it('la del botón Mover vale en su turno y en el siguiente; después, la búsqueda es una reserva nueva (VD-01)', async () => {
    const { servicio, agenda } = montar();
    const siguiente = memoriaConCitaAMover();
    const r1 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-24' },
      turnoDe(siguiente, { turno: 5, mensaje: 'el jueves por la mañana' }),
    );
    expect(r1.datos.para_mover).toBe('c5');
    /* aplicada sola a un mensaje que no pide mover: no se renueva, el
       plazo sigue siendo el del botón (turno 4) */
    expect(siguiente.citaAMoverVence?.turno).toBe(4);

    /* con su cita_ref, o si el mensaje pide mover, sí: vale un turno más */
    for (const [args, mensaje] of [
      [{ cita_ref: 'c5', fecha: '2026-12-24' }, 'el jueves por la mañana'],
      [
        { sede_id: 3, servicio_id: 11, fecha: '2026-12-24' },
        'Muévela al jueves por la mañana',
      ],
    ] as Array<[Record<string, unknown>, string]>) {
      const ctx = memoriaConCitaAMover();
      const r = await servicio.ejecutar(
        'buscar_huecos',
        args,
        turnoDe(ctx, { turno: 5, mensaje }),
      );
      expect([mensaje, r.datos.para_mover, ctx.citaAMoverVence?.turno]).toEqual(
        [mensaje, 'c5', 5],
      );
    }

    const tarde = memoriaConCitaAMover();
    const r2 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-24' },
      turnoDe(tarde, {
        turno: 6,
        mensaje: 'busca huecos para un corte el jueves',
      }),
    );
    expect(r2.datos.para_mover).toBeUndefined();
    expect(tarde.citaAMover).toBeNull();
    expect(agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ ignorarCitaId: null }),
    );
  });

  it('si dice que no la mueva o pide reservar, la del botón no se aplica: la búsqueda es una reserva nueva (R4M-01)', async () => {
    const { servicio, agenda } = montar();
    for (const mensaje of [
      'No la muevas, busca huecos el jueves',
      'Déjala. ¿Qué huecos hay el jueves?',
      'Olvida lo de moverla, ¿qué hay el jueves?',
      "Don't move it, what's free on Thursday?",
      'Resérvale otro corte el jueves',
      'Hazle una reserva de corte el jueves',
      'Book her for Thursday too',
    ]) {
      const ctx = memoriaConCitaAMover();
      const r = await servicio.ejecutar(
        'buscar_huecos',
        { sede_id: 3, servicio_id: 11, fecha: '2026-12-24' },
        turnoDe(ctx, { turno: 5, mensaje }),
      );
      expect([
        mensaje,
        r.datos.error,
        r.datos.para_mover,
        ctx.citaAMover,
      ]).toEqual([mensaje, undefined, undefined, null]);
      expect(agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ ignorarCitaId: null }),
      );
    }
  });

  it('la apuntada por una búsqueda con cita_ref no se aplica sola: pide pasar su cita_ref (R4M-06)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConCitaAMover();
    Object.assign(ctx, { citaAMover: null, citaAMoverVence: null });
    /* el modelo busca con su cita_ref en el turno 4 */
    const r1 = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', fecha: '2026-12-24' },
      turnoDe(ctx, { mensaje: 'Mueve la cita de Ana al jueves' }),
    );
    expect(r1.datos.para_mover).toBe('c5');
    expect(ctx.citaAMoverVence?.porBusqueda).toBe(true);
    const llamadas = agenda.buscarHuecos.mock.calls.length;

    /* el turno siguiente, una búsqueda sin cita_ref no la mueve sola */
    const r2 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-25' },
      turnoDe(ctx, { turno: 5, mensaje: '¿Y el viernes?' }),
    );
    expect(r2.datos.error).toBe(
      'Hace poco buscaste huecos para mover la cita c5 («…»), pero esta búsqueda no lleva su cita_ref y no la aplico yo. Si sigue siendo para moverla, vuelve a llamar a buscar_huecos con cita_ref c5; si es una reserva nueva, con reserva_nueva: true; si no lo sabes, pregúntaselo.',
    );
    expect(agenda.buscarHuecos.mock.calls.length).toBe(llamadas);
    expect(ctx.citaAMover).toBe('c5');
    /* y el botón Mover sí se aplica (sin marca de búsqueda) */
    const delBoton = memoriaConCitaAMover();
    const r3 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-25' },
      turnoDe(delBoton, { turno: 5, mensaje: '¿Y el viernes?' }),
    );
    expect(r3.datos.para_mover).toBe('c5');
  });

  it('para un pariente o para otra persona, los huecos no son del cliente en foco (R4M-03)', async () => {
    const { servicio } = montar();
    for (const mensaje of [
      'Ana López quiere una cita para su hermana el jueves',
      'Busca hueco para mi sobrina el jueves',
      'Find a slot for her sister on Thursday',
      'Es para otra persona: ¿qué hay el jueves?',
    ]) {
      const ctx = memoriaConAnaYHueco();
      const r = await servicio.ejecutar(
        'buscar_huecos',
        { sede_id: 3, servicio_id: 11, fecha: '2026-12-24' },
        turnoDe(ctx, { mensaje }),
      );
      expect([mensaje, r.datos.para_cliente]).toEqual([mensaje, null]);
      expect(ctx.huecos.every((h) => h.clienteId === null)).toBe(true);
      expect(r.datos.nota).toContain(
        'Aún no hay cliente elegido para estos huecos: pregunta para quién es. El último elegido fue «Ana López» (k1): no lo des por hecho.',
      );
    }
    /* «con su madre» o «su madre me ha llamado» no cambian para quién es */
    const ctx = memoriaConAnaYHueco();
    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-24' },
      turnoDe(ctx, {
        mensaje: 'Su madre me ha llamado: busca hueco el jueves',
      }),
    );
    expect(r.datos.para_cliente).toBe('k1');
  });

  it('nunca para otro servicio ni para otro cliente: la búsqueda es una reserva nueva y la olvida (VD-01)', async () => {
    const { servicio, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(),
      relacion(21, 12, [['es', 'Masaje']]),
    ]);
    const otroServicio = memoriaConCitaAMover();
    otroServicio.citas[0].servicioId = 11;
    const r1 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 12, fecha: '2026-12-29' },
      turnoDe(otroServicio, {
        mensaje: 'busca huecos para un masaje el martes',
      }),
    );
    expect(r1.datos.para_mover).toBeUndefined();
    expect(otroServicio.citaAMover).toBeNull();

    const otroCliente = memoriaConCitaAMover();
    otroCliente.clientes.push({
      ref: 'k2',
      id: 30,
      nombre: 'Luis Gil',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
      turno: 2,
    });
    const r2 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-29' },
      turnoDe(otroCliente, { mensaje: 'busca hueco para Luis el martes' }),
    );
    expect(r2.datos.para_mover).toBeUndefined();
    expect(otroCliente.citaAMover).toBeNull();
  });

  it('con reserva_nueva: busca para una reserva nueva y deja de mover la cita', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, reserva_nueva: true },
      turnoDe(ctx),
    );

    expect(ctx.citaAMover).toBeNull();
    expect(ctx.citaAMoverVence).toBeNull();
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ ignorarCitaId: null, duracion: null }),
    );
    /* cada hueco, para el cliente que estaba en foco al buscar */
    expect(
      ctx.huecos.every((h) => h.citaId === null && h.clienteId === 40),
    ).toBe(true);
    expect(r.datos.para_cliente).toBe('k1');
    expect(r.datos.para_mover).toBeUndefined();
  });

  it('cita_ref y reserva_nueva a la vez: se queda con la cita_ref y busca para moverla (FL-04)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', reserva_nueva: true },
      turnoDe(ctx, { mensaje: 'Pásaselo al jueves a la misma hora' }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ ignorarCitaId: 77 }),
    );
    expect(ctx.huecos.every((h) => h.citaId === 77)).toBe(true);
    expect(r.datos.nota).toContain(
      'Llegaron cita_ref y reserva_nueva a la vez: me quedé con cita_ref c5 (mover esa cita).',
    );
  });

  it('cita_ref y reserva_nueva a la vez, y el mensaje pide otra cita: busca para una reserva nueva (FL-04)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', reserva_nueva: true, sede_id: 3, servicio_id: 11 },
      turnoDe(ctx, { mensaje: 'Resérvale otra cita el jueves' }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ ignorarCitaId: null }),
    );
    expect(ctx.huecos.every((h) => h.citaId === null)).toBe(true);
  });

  it('la intención de mover caduca: pasados sus 20 minutos, la búsqueda es para una reserva', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConCitaAMover();
    ctx.citaAMoverVence = { ref: 'c5', hasta: '2026-12-22T08:59:00.000Z' };

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(ctx),
    );

    expect(ctx.citaAMover).toBeNull();
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ ignorarCitaId: null }),
    );
    expect(r.datos.cita_ref_aplicada).toBeUndefined();
    expect(ctx.huecos.every((h) => h.citaId === null)).toBe(true);
  });

  it('si la cita que quería mover ya no se puede mover, lo dice y la olvida', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValue({
      ...CITA_LEIDA,
      estado: AppointmentStatus.CANCELLED,
    });
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(ctx),
    );

    expect(r.datos.error).toBe(
      'La cita c5 que quería mover ya no se puede mover: Esa cita ya no está pendiente ni confirmada: es la de «Ana López» del 2026-12-23 a las 10:00. Si te pedían otra cita, mira antes la agenda de su día y usa la cita_ref que salga ahí. Si ahora es una reserva nueva, busca con reserva_nueva: true.',
    );
    expect(ctx.citaAMover).toBeNull();
    sinLlamadas(agenda.buscarHuecos);
  });

  it('cada hueco de reserva guarda para quién es: el cliente en foco al buscar, o ninguno', async () => {
    const { servicio } = montar();
    const sinFoco = memoriaNegocioVacia();

    const r1 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(sinFoco),
    );

    expect(sinFoco.huecos.every((h) => h.clienteId === null)).toBe(true);
    expect(r1.datos.para_cliente).toBeNull();
    expect(r1.datos.nota).toContain(
      'Aún no hay cliente elegido: pregunta para quién es.',
    );

    const conFoco = memoriaConAnaYHueco();
    const r2 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(conFoco),
    );

    expect(conFoco.huecos.every((h) => h.clienteId === 40)).toBe(true);
    expect(r2.datos.para_cliente).toBe('k1');
    expect(r2.datos.nota).toContain(
      'Son para «Ana López» (k1), el cliente de esta conversación.',
    );
  });

  it('preparar otra cosa (una reserva) deja de mover la cita', async () => {
    const { servicio } = montar();
    const ctx = memoriaConCitaAMover();
    ctx.huecos = [hueco('h6', '10:00')];

    await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h6', cliente_ref: 'k1' },
      turnoDe(ctx),
    );

    expect(ctx.propuesta?.tipo).toBe('RESERVA');
    expect(ctx.citaAMover).toBeNull();
    expect(ctx.citaAMoverVence).toBeNull();
  });
});

describe('HerramientasNegocioService · buscar_cliente', () => {
  const fila = (
    id: number,
    nombre: string,
    phone: string,
    email: string,
    visitas = 2,
  ) => ({
    id,
    email,
    UserData: { name: nombre, phone },
    _count: { Appointment: visitas },
  });

  it('busca en su cartera (también por trozos) y al modelo solo le da el contacto enmascarado', async () => {
    const { servicio, prisma } = montar();
    prisma.users.findMany.mockResolvedValue([
      fila(40, 'Ana López', '+34600123678', 'ana.lopez@gmail.com'),
      fila(41, 'Ana Ruiz', '+34611222333', 'ana.ruiz@correo.es', 0),
    ]);
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'Ana' },
      turnoDe(ctx),
    );

    const llamada = (prisma.users.findMany.mock.calls[0] as unknown[])[0] as {
      where: { AND: unknown[] };
      take: number;
    };
    expect(llamada.take).toBe(8);
    expect(llamada.where.AND[0]).toEqual({
      role: Role.CLIENT,
      OR: [
        { Appointment: { some: { sede: { empresaId: 5 } } } },
        { clientesEmpresa: { some: { empresaId: 5 } } },
      ],
    });
    /* un nombre no es un email ni un teléfono enteros: nada fuera de su cartera */
    sinLlamadas(prisma.users.findFirst);
    const paraElModelo = JSON.stringify(r.datos);
    expect(paraElModelo).not.toContain('600123678');
    expect(paraElModelo).not.toContain('ana.lopez@gmail.com');
    expect(paraElModelo).toContain('…678 · a***@gmail.com');
    expect(paraElModelo).not.toMatch(/"id":40/);
    expect(r.tarjetas[0]).toEqual({
      tipo: 'clientes',
      titulo: 'Clientes encontrados',
      clientes: [
        {
          ref: 'k1',
          id: 40,
          nombre: 'Ana López',
          contacto: '…678 · a***@gmail.com',
          visitas: 2,
          deFuera: false,
        },
        {
          ref: 'k2',
          id: 41,
          nombre: 'Ana Ruiz',
          contacto: '…333 · a***@correo.es',
          visitas: 0,
          deFuera: false,
        },
      ],
    });
    /* dos: no hay cliente en foco hasta que elija */
    expect(ctx.clienteFoco).toBeNull();
  });

  it('el admin de sede busca en la cartera de su sede', async () => {
    const { servicio, prisma } = montar();

    await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'Ana' },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    const llamada = (prisma.users.findMany.mock.calls[0] as unknown[])[0] as {
      where: { AND: unknown[] };
    };
    expect(llamada.where.AND[0]).toEqual({
      role: Role.CLIENT,
      OR: [
        { Appointment: { some: { sedeId: 3 } } },
        { clientesEmpresa: { some: { sedeId: 3 } } },
      ],
    });
  });

  it('un email entero que no está en su cartera se busca fuera, EXACTO, y queda marcado de fuera', async () => {
    const { servicio, prisma, acciones } = montar();
    acciones.usuarioPorContacto.mockResolvedValue({
      id: 60,
      esCliente: true,
      nombre: 'Pedro Gil',
      telefono: '+34600111222',
      email: 'Pedro@Correo.es',
      coincide: 'email',
    });
    prisma.users.findFirst.mockResolvedValue(
      fila(60, 'Pedro Gil', '+34600111222', 'Pedro@Correo.es', 0),
    );
    acciones.clienteAccesible.mockResolvedValue(false);
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'pedro@correo.es' },
      turnoDe(ctx),
    );

    /* Igualdad exacta (sin comodines), en acciones; aquí solo se lee a esa persona. */
    expect(acciones.usuarioPorContacto).toHaveBeenCalledWith({
      email: 'pedro@correo.es',
      telefono: null,
      countryId: 2,
      soloClientes: true,
    });
    expect(prisma.users.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 60, role: Role.CLIENT } }),
    );
    expect(ctx.clientes).toEqual([
      {
        ref: 'k1',
        id: 60,
        nombre: 'Pedro Gil',
        contacto: '…222 · P***@Correo.es',
        deFuera: true,
        creadoAqui: false,
        /* se buscó en este turno */
        turno: 4,
      },
    ]);
    /* uno solo: queda en foco */
    expect(ctx.clienteFoco).toBe(60);
    expect(r.datos.clientes).toEqual([
      {
        ref: 'k1',
        nombre: 'Pedro Gil',
        contacto: '…222 · P***@Correo.es',
        visitas: null,
        de_fuera: true,
      },
    ]);
  });

  it('un teléfono entero busca fuera por el número entero (con y sin prefijo, en acciones)', async () => {
    const { servicio, prisma, acciones } = montar();

    const r = await servicio.ejecutar(
      'buscar_cliente',
      { texto: '+34 600 111 222' },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(acciones.usuarioPorContacto).toHaveBeenCalledWith({
      email: null,
      telefono: '+34 600 111 222',
      countryId: 2,
      soloClientes: true,
    });
    sinLlamadas(prisma.users.findFirst);
    expect(r.datos.nota).toBe(
      'Nadie en Bookmy tiene ese teléfono. Si es un cliente nuevo, ofrece darlo de alta: necesitas su nombre, su teléfono y su email.',
    );
  });

  it.each(['%@ejemplo.com', 'a_b@ejemplo.com'])(
    '«%s»: «%» y «_» son letras: fuera de la cartera solo la igualdad exacta',
    async (texto) => {
      const { servicio, prisma, acciones } = montar();

      const r = await servicio.ejecutar(
        'buscar_cliente',
        { texto },
        turnoDe(memoriaNegocioVacia()),
      );

      /* Nunca equals + mode insensitive: en PostgreSQL es un ILIKE, con comodines. */
      expect(JSON.stringify(prisma.users.findFirst.mock.calls)).not.toContain(
        'insensitive',
      );
      for (const [p] of acciones.usuarioPorContacto.mock.calls as Array<
        [Record<string, unknown>]
      >) {
        expect(p).toEqual({
          email: texto,
          telefono: null,
          countryId: 2,
          soloClientes: true,
        });
      }
      expect(r.datos.clientes).toEqual([]);
    },
  );

  it('«a_b@ejemplo.com» es un email entero: se busca fuera tal cual', async () => {
    const { servicio, acciones } = montar();

    await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'a_b@ejemplo.com' },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(acciones.usuarioPorContacto).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'a_b@ejemplo.com', soloClientes: true }),
    );
  });

  it('de fuera, para el admin de sede: ya tiene cuenta, «aún no tiene citas en tu sede», y nada de alta', async () => {
    const { servicio, prisma, acciones } = montar();
    acciones.usuarioPorContacto.mockResolvedValue({
      id: 44,
      esCliente: true,
      nombre: 'Clara Núñez',
      telefono: '+34600555444',
      email: 'clara@correo.es',
      coincide: 'telefono',
    });
    prisma.users.findFirst.mockResolvedValue(
      fila(44, 'Clara Núñez', '+34600555444', 'clara@correo.es', 0),
    );
    acciones.clienteAccesible.mockResolvedValue(false);

    const r = await servicio.ejecutar(
      'buscar_cliente',
      { texto: '600 555 444' },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    expect(r.datos.encontrado_por).toBe('telefono');
    expect(r.datos.nota).toBe(
      'Un cliente: ya es el cliente de esta conversación. Nómbralo y sigue. Salió por su teléfono completo: ya tiene cuenta en Bookmy, pero aún no tiene citas en tu sede. Se puede reservar para él tal cual: NO hace falta darlo de alta (no lo ofrezcas) y no digas que no es cliente. Solo ves tu sede «Centro»: de las otras sedes del negocio no sabes nada. No digas que no hay nada en ellas ni cuántas sedes tiene el negocio; si te preguntan por otra, di que desde aquí solo ves la tuya.',
    );
  });

  it('de fuera, para el dueño: «aún no tiene citas en tu negocio»', async () => {
    const { servicio, prisma, acciones } = montar();
    acciones.usuarioPorContacto.mockResolvedValue({
      id: 60,
      esCliente: true,
      nombre: 'Pedro Gil',
      telefono: '+34600111222',
      email: 'pedro@correo.es',
      coincide: 'email',
    });
    prisma.users.findFirst.mockResolvedValue(
      fila(60, 'Pedro Gil', '+34600111222', 'pedro@correo.es', 0),
    );
    acciones.clienteAccesible.mockResolvedValue(false);

    const r = await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'pedro@correo.es' },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(r.datos.nota).toContain(
      'Salió por su email completo: ya tiene cuenta en Bookmy, pero aún no tiene citas en tu negocio.',
    );
    expect(r.datos.nota).not.toMatch(/no es cliente de tu negocio/i);
  });

  it.each(['pedro@', 'pedro@correo', '600 111', '+34 6001'])(
    'un trozo («%s») nunca busca fuera de su cartera',
    async (texto) => {
      const { servicio, prisma } = montar();

      await servicio.ejecutar(
        'buscar_cliente',
        { texto },
        turnoDe(memoriaNegocioVacia()),
      );

      expect(prisma.users.findMany).toHaveBeenCalled();
      sinLlamadas(prisma.users.findFirst);
    },
  );
});

describe('HerramientasNegocioService · preparar_alta_cliente', () => {
  const ALTA = {
    nombre: 'Luis Gil',
    telefono: '+34 600 999 111',
    email: 'Luis.Gil@correo.es',
  };

  it('si ya hay un cliente con ese email o teléfono, lo devuelve como encontrado y no propone alta', async () => {
    const { servicio, acciones } = montar();
    acciones.usuarioExistente.mockResolvedValue({
      id: 40,
      esCliente: true,
      nombre: 'Luis Gil',
      telefono: '+34600999111',
      email: 'luis.gil@correo.es',
      coincide: 'email',
    });
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'preparar_alta_cliente',
      ALTA,
      turnoDe(ctx),
    );

    /* El teléfono como lo escribió y el país de la empresa (para su prefijo). */
    expect(acciones.usuarioExistente).toHaveBeenCalledWith(
      'luis.gil@correo.es',
      '+34 600 999 111',
      2,
    );
    expect(r.datos.ya_existe).toBe(true);
    expect(r.datos.coincide).toBe('email');
    expect(r.datos.nota).toBe(
      'Ya existe: hay un cliente en Bookmy con ese email (coincide el email). El teléfono que te dio no es el suyo: no se guarda. No hace falta darlo de alta: díselo así, con el dato que coincidió, y sigue con él (ya es el cliente de esta conversación).',
    );
    expect(ctx.propuesta).toBeNull();
    expect(ctx.clienteFoco).toBe(40);
    expect(r.tarjetas[0]?.tipo).toBe('clientes');
    expect(JSON.stringify(r.datos)).not.toContain('600999111');
  });

  it('si ese email o teléfono es de una cuenta que no es de cliente, no hay alta (y dice cuál)', async () => {
    const { servicio, acciones } = montar();
    acciones.usuarioExistente.mockResolvedValue({
      id: 9,
      esCliente: false,
      nombre: '',
      telefono: null,
      email: 'x@y.es',
      coincide: 'telefono',
    });
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'preparar_alta_cliente',
      ALTA,
      turnoDe(ctx),
    );

    expect(r.datos.error).toBe(
      'Ese teléfono ya es de una cuenta de Bookmy que no es de cliente: con él no se puede dar de alta. Pide otro.',
    );
    expect(ctx.propuesta).toBeNull();
  });

  it('ya existe por el teléfono (escrito sin prefijo): lo dice, no guarda el email que dio y, si es de fuera, se puede reservar', async () => {
    const { servicio, acciones } = montar();
    acciones.usuarioExistente.mockResolvedValue({
      id: 107,
      esCliente: true,
      nombre: 'Carmen Díaz',
      telefono: '+34611000105',
      email: 'carmen.diaz@example.com',
      coincide: 'telefono',
    });
    acciones.clienteAccesible.mockResolvedValue(false);
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'preparar_alta_cliente',
      {
        nombre: 'Carmen Díaz',
        telefono: '611 000 105',
        email: 'carmen.diaz.nueva@example.com',
      },
      turnoDe(ctx, { sesion: SESION_SEDE }),
    );

    expect(acciones.usuarioExistente).toHaveBeenCalledWith(
      'carmen.diaz.nueva@example.com',
      '611 000 105',
      2,
    );
    expect(ctx.propuesta).toBeNull();
    expect(ctx.clienteFoco).toBe(107);
    expect(r.datos.nota).toBe(
      'Ya existe: hay un cliente en Bookmy con ese teléfono (coincide el teléfono). El email que te dio no es el suyo: no se guarda. Aún no tiene citas en tu sede, pero se puede reservar para él. No hace falta darlo de alta: díselo así, con el dato que coincidió, y sigue con él (ya es el cliente de esta conversación).',
    );
  });

  it('propone el alta con su tarjeta y el texto de consentimiento del panel', async () => {
    const { servicio } = montar();
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'preparar_alta_cliente',
      ALTA,
      turnoDe(ctx),
    );

    /* El teléfono, como lo guarda el alta a mano del panel: tal cual se escribió. */
    expect(ctx.propuesta).toEqual(
      expect.objectContaining({
        tipo: 'ALTA_CLIENTE',
        turno: 4,
        clienteId: null,
        clienteNombre: 'Luis Gil',
        alta: {
          nombre: 'Luis Gil',
          telefono: '+34 600 999 111',
          email: 'luis.gil@correo.es',
        },
      }),
    );
    expect(r.tarjetas).toEqual([
      {
        tipo: 'alta_cliente',
        propuesta: ctx.propuesta?.ref,
        nombre: 'Luis Gil',
        telefono: '+34 600 999 111',
        email: 'luis.gil@correo.es',
        aviso:
          'El cliente acepta los términos y condiciones y la política de privacidad de Bookmy.',
      },
    ]);
    /* al modelo, el contacto enmascarado; nunca una contraseña */
    const paraElModelo = JSON.stringify(r.datos);
    expect(paraElModelo).not.toContain('luis.gil@correo.es');
    expect(paraElModelo).not.toContain('600999111');
    expect(paraElModelo).not.toContain('600 999 111');
    expect(paraElModelo).not.toMatch(/password/i);
  });

  it('en inglés, el aviso del panel en inglés', async () => {
    const { servicio } = montar();

    const r = await servicio.ejecutar(
      'preparar_alta_cliente',
      ALTA,
      turnoDe(memoriaNegocioVacia(), { idioma: 'en' }),
    );

    expect(r.tarjetas[0]).toEqual(
      expect.objectContaining({
        aviso:
          "The client accepts Bookmy's terms and conditions and privacy policy.",
      }),
    );
  });

  it.each([
    [{ ...ALTA, telefono: '600 12' }, 'teléfono'],
    [{ ...ALTA, email: 'luis@correo' }, 'email'],
    [{ ...ALTA, nombre: 'L' }, 'nombre'],
  ])('datos incompletos: no hay propuesta (%j)', async (args, falta) => {
    const { servicio, acciones } = montar();
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'preparar_alta_cliente',
      args,
      turnoDe(ctx),
    );

    expect(r.datos.error).toEqual(expect.stringContaining(falta));
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(acciones.usuarioExistente);
  });
});

describe('HerramientasNegocioService · preparar_reserva', () => {
  it('sin cliente elegido no se prepara', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2' },
      turnoDe(ctx),
    );

    expect(r.datos.error).toEqual(
      expect.stringContaining('Sin cliente elegido'),
    );
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(agenda.buscarHuecos);
  });

  it('un cliente que no es de su cartera (ni de fuera ni dado de alta aquí) no se prepara', async () => {
    const { servicio, agenda, acciones } = montar();
    acciones.clienteAccesible.mockResolvedValue(false);
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(ctx),
    );

    expect(acciones.clienteAccesible).toHaveBeenCalledWith(
      SESION,
      expect.objectContaining({ id: 40 }),
    );
    expect(r.datos.error).toEqual(
      expect.stringContaining('no es de tu negocio'),
    );
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(agenda.buscarHuecos);
  });

  it('revalida el hueco y prepara la propuesta a nombre del cliente, pago en el local', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1', notas: 'Primera vez' },
      turnoDe(ctx),
    );

    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({
        sedeId: 3,
        servicioId: 11,
        profesionalId: 21,
        fecha: '2026-12-23',
        soloEseDia: true,
        soloInicioMin: 600,
        duracion: 45,
        antelacionMin: 0,
      }),
    );
    expect(ctx.propuesta).toEqual(
      expect.objectContaining({
        tipo: 'RESERVA',
        turno: 4,
        clienteId: 40,
        clienteNombre: 'Ana López',
        expiraEn: '2026-12-22T09:20:00.000Z',
      }),
    );
    expect(ctx.propuesta?.reserva?.notas).toBe('Primera vez');
    expect(r.tarjetas[0]).toEqual(
      expect.objectContaining({
        tipo: 'resumen',
        propuesta: ctx.propuesta?.ref,
        pago: 'En el local',
        total: expect.stringContaining('25') as unknown,
        prueba: false,
        cliente: ANA,
      }),
    );
  });

  it('un hueco que ya no está libre no se prepara', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaCon([]));
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(ctx),
    );

    expect(r.datos.error).toEqual(expect.stringContaining('ya no está libre'));
    expect(ctx.propuesta).toBeNull();
  });

  it('un hueco buscado para mover una cita no sirve para reservar', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.huecos = [hueco('h2', '10:00', 21, 77)];

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(ctx),
    );

    expect(r.datos.error).toEqual(expect.stringContaining('preparar_cambio'));
    sinLlamadas(agenda.buscarHuecos);
  });
});

describe('HerramientasNegocioService · cancelar y mover (propuestas)', () => {
  it('preparar_cancelacion: la cita de su alcance, con su cliente en la tarjeta', async () => {
    const { servicio } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen: '…',
      },
    ];

    const r = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c5' },
      turnoDe(ctx),
    );

    expect(ctx.propuesta).toEqual(
      expect.objectContaining({
        tipo: 'CANCELACION',
        citaId: 77,
        clienteId: 40,
      }),
    );
    expect(r.tarjetas[0]).toEqual({
      tipo: 'cancelacion',
      propuesta: ctx.propuesta?.ref,
      cita: {
        servicio: 'Corte',
        sede: 'Centro',
        fecha: 'mañana',
        hora: '10:00',
        profesional: 'Lucía',
      },
      prueba: false,
      cliente: {
        id: 40,
        nombre: 'Ana López',
        contacto: '…678 · a***@gmail.com',
      },
    });
  });

  it('preparar_cambio: el hueco tiene que salir de buscar_huecos con esa cita', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen: '…',
      },
    ];
    ctx.huecos = [hueco('h6', '12:00')];

    const r = await servicio.ejecutar(
      'preparar_cambio',
      { cita_ref: 'c5', hueco_ref: 'h6' },
      turnoDe(ctx),
    );

    expect(r.datos.error).toEqual(
      expect.stringContaining('no se buscó para esta cita'),
    );
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(agenda.buscarHuecos);
  });

  it('preparar_cambio: revalida sin contar la propia cita y enseña el antes y el después', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[720, 22]], '2026-12-23'));
    const ctx = memoriaNegocioVacia();
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen: '…',
      },
    ];
    ctx.huecos = [hueco('h6', '12:00', 22, 77)];

    const r = await servicio.ejecutar(
      'preparar_cambio',
      { cita_ref: 'c5', hueco_ref: 'h6' },
      turnoDe(ctx),
    );

    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({
        ignorarCitaId: 77,
        profesionalId: 22,
        soloInicioMin: 720,
        duracion: 45,
      }),
    );
    expect(ctx.propuesta?.cambio).toEqual(
      expect.objectContaining({ profesionalAnteriorId: 21, duracion: 45 }),
    );
    expect(ctx.propuesta?.cambio?.nuevo.profesionalId).toBe(22);
    expect(r.tarjetas[0]).toEqual(
      expect.objectContaining({
        tipo: 'cambio',
        antes: { fecha: 'mañana', hora: '10:00', profesional: 'Lucía' },
        despues: { fecha: 'mañana', hora: '12:00', profesional: 'Pro 22' },
      }),
    );
  });

  it('preparar_cambio guarda cuándo empieza ahora la cita: con el inicio nuevo, la puerta del «sí» sabe si se adelanta o se retrasa', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[720, 22]], '2026-12-23'));
    const ctx = memoriaNegocioVacia();
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen: '…',
      },
    ];
    ctx.huecos = [hueco('h6', '12:00', 22, 77)];

    await servicio.ejecutar(
      'preparar_cambio',
      { cita_ref: 'c5', hueco_ref: 'h6' },
      turnoDe(ctx),
    );

    /* mañana a las 10:00 (Madrid) → a las 12:00: se retrasa */
    expect(ctx.propuesta?.cambio?.inicioAnterior).toBe(
      '2026-12-23T09:00:00.000Z',
    );
    expect(ctx.propuesta?.cambio?.nuevo.inicio).toBe(
      '2026-12-23T11:00:00.000Z',
    );
  });

  /* Pedían «la cita de Jorge de mañana a las 10» y el modelo usó la de
     otra agenda (una de septiembre): el error dice qué cita era, para que
     vea que no es la pedida y mire la agenda de ese día. */
  it('preparar_cancelacion de una cita que ya pasó: el error dice de quién, qué día y a qué hora era', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValue({
      ...CITA_LEIDA,
      id: 521,
      horaInicio: new Date('2026-09-30T08:00:00.000Z'),
      userId: 39,
      user: {
        email: 'jorge@correo.es',
        UserData: { name: 'Jorge Pena', phone: '+34 611 000 105' },
      },
    });
    const ctx = memoriaNegocioVacia();
    ctx.citas = [
      {
        ref: 'c4',
        id: 521,
        sedeId: 3,
        clienteId: 39,
        clienteNombre: 'Jorge Pena',
        resumen: '…',
      },
    ];

    const r = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c4' },
      turnoDe(ctx),
    );

    expect(r.datos.error).toBe(
      'Esa cita ya ha empezado o ha pasado: es la de «Jorge Pena» del 2026-09-30 a las 10:00. Si te pedían otra cita, mira antes la agenda de su día y usa la cita_ref que salga ahí.',
    );
    expect(ctx.propuesta).toBeNull();
    expect(r.tarjetas).toEqual([]);
  });

  it('preparar_cambio de una cita que ya no se puede mover o ya no está en su agenda: el error dice qué cita era', async () => {
    const { servicio, prisma, agenda } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen:
          'Corte de Ana López en Centro, 2026-12-23 a las 10:00 con Lucía (confirmada)',
      },
    ];
    ctx.huecos = [hueco('h6', '12:00', 21, 77)];

    prisma.appointment.findFirst.mockResolvedValueOnce({
      ...CITA_LEIDA,
      estado: AppointmentStatus.CANCELLED,
    });
    const cancelada = await servicio.ejecutar(
      'preparar_cambio',
      { cita_ref: 'c5', hueco_ref: 'h6' },
      turnoDe(ctx),
    );
    prisma.appointment.findFirst.mockResolvedValueOnce(null);
    const fuera = await servicio.ejecutar(
      'preparar_cambio',
      { cita_ref: 'c5', hueco_ref: 'h6' },
      turnoDe(ctx),
    );

    expect(cancelada.datos.error).toBe(
      'Esa cita ya no está pendiente ni confirmada: es la de «Ana López» del 2026-12-23 a las 10:00. Si te pedían otra cita, mira antes la agenda de su día y usa la cita_ref que salga ahí.',
    );
    /* Ya no se puede leer: lo que se vio de ella en la agenda. */
    expect(fuera.datos.error).toBe(
      'Esa cita ya no está en tu agenda. Era «Corte de Ana López en Centro, 2026-12-23 a las 10:00 con Lucía (confirmada)». Si te pedían otra cita, mira antes la agenda de su día y usa la cita_ref que salga ahí.',
    );
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(agenda.buscarHuecos);
  });
});

describe('HerramientasNegocioService · confirmar (la puerta)', () => {
  it('nunca en el mismo turno en que se enseñó la propuesta (sin el botón)', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva(4);

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p3' },
      turnoDe(ctx, { siClaroPara: 'p3' }),
    );

    expect(r.resumen).toContain('bloqueado (mismo turno)');
    expect(ctx.propuesta?.ref).toBe('p3');
    sinLlamadas(acciones.reservar);
  });

  it('sin el botón ni un «sí» claro a esa tarjeta, no confirma', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva();
    const t = turnoDe(ctx);

    const r = await servicio.ejecutar('confirmar', { ref: 'p3' }, t);

    expect(r.resumen).toContain('bloqueado (sin un «sí» claro)');
    expect(ctx.propuesta?.ref).toBe('p3');
    sinLlamadas(acciones.reservar, t.guardarContexto);
  });

  it('con un «sí» claro: gasta la propuesta y la guarda ANTES de reservar, y no se repite', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva();
    const t = turnoDe(ctx, { siClaroPara: 'p3' });
    let propuestaAlGuardar: unknown = 'sin guardar';
    t.guardarContexto.mockImplementation(() => {
      propuestaAlGuardar = ctx.propuesta;
      return Promise.resolve();
    });

    const r = await servicio.ejecutar('confirmar', { ref: 'p3' }, t);

    expect(propuestaAlGuardar).toBeNull();
    expect(t.guardarContexto.mock.invocationCallOrder[0]).toBeLessThan(
      acciones.reservar.mock.invocationCallOrder[0],
    );
    expect(acciones.clienteAccesible).toHaveBeenCalledWith(SESION, {
      id: 40,
      deFuera: false,
      creadoAqui: false,
    });
    expect(acciones.reservar).toHaveBeenCalledWith({
      sesion: SESION,
      conversacionId: 'conv-1',
      propuesta: expect.objectContaining({
        ref: 'p3',
        clienteId: 40,
      }) as unknown,
    });
    const confirmada = r.tarjetas[0] as TarjetaConfirmada;
    expect(confirmada).toEqual(
      expect.objectContaining({
        tipo: 'confirmada',
        citas: [
          { id: 900, servicio: 'Corte', profesional: 'Lucía', hora: '10:00' },
        ],
        pago: 'En el local',
        prueba: false,
        cliente: ANA,
      }),
    );
    expect(r.citasCreadas).toBe(1);
    expect(r.ejecutada).toEqual({
      tipo: 'RESERVA',
      clienteNombre: 'Ana López',
    });
    expect(ctx.ultimaEjecutada).toEqual(
      expect.objectContaining({ ref: 'p3', tipo: 'RESERVA' }),
    );

    /* la misma referencia otra vez: ya hecha, sin volver a reservar */
    const otra = await servicio.ejecutar(
      'confirmar',
      { ref: 'p3' },
      turnoDe(ctx, { siClaroPara: 'p3', turno: 5 }),
    );
    expect(otra.datos.ya_hecha).toBe(true);
    expect(otra.tarjetas).toEqual([confirmada]);
    expect(acciones.reservar).toHaveBeenCalledTimes(1);
  });

  it('con el botón, confirma (también en una revisión)', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva();

    await servicio.ejecutar(
      'confirmar',
      { ref: 'p3' },
      turnoDe(ctx, { confirmadaConBoton: 'p3', enRevision: true }),
    );

    expect(acciones.reservar).toHaveBeenCalledTimes(1);
  });

  it('en una revisión, un «sí» escrito no confirma', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva();

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p3' },
      turnoDe(ctx, { siClaroPara: 'p3', enRevision: true }),
    );

    expect(r.resumen).toContain('bloqueado (revisión)');
    sinLlamadas(acciones.reservar);
  });

  it('una propuesta caducada (20 min) no se ejecuta y se olvida', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva(3, '2026-12-22T08:59:00.000Z');

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p3' },
      turnoDe(ctx, { confirmadaConBoton: 'p3' }),
    );

    expect(r.resumen).toContain('caducada');
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(acciones.reservar);
  });

  it('otra referencia que no es la pendiente no hace nada', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva();

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p9' },
      turnoDe(ctx, { confirmadaConBoton: 'p9' }),
    );

    expect(r.datos.error).toEqual(
      expect.stringContaining('No hay ninguna propuesta pendiente'),
    );
    expect(ctx.propuesta?.ref).toBe('p3');
    sinLlamadas(acciones.reservar);
  });

  it('si la memoria no se puede guardar, no se ejecuta', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva();
    const t = turnoDe(ctx, { confirmadaConBoton: 'p3' });
    t.guardarContexto.mockRejectedValue(
      new Error('El turno 4 ya no está activo.'),
    );

    const r = await servicio.ejecutar('confirmar', { ref: 'p3' }, t);

    expect(r.datos.error).toEqual(expect.any(String));
    expect(JSON.stringify(r.datos)).not.toContain('turno 4');
    sinLlamadas(acciones.reservar);
  });

  it('reserva: el cliente se vuelve a comprobar antes de crear', async () => {
    const { servicio, acciones } = montar();
    acciones.clienteAccesible.mockResolvedValue(false);
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva();

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p3' },
      turnoDe(ctx, { confirmadaConBoton: 'p3' }),
    );

    expect(r.resumen).toContain('fuera del alcance');
    sinLlamadas(acciones.reservar);
  });

  it('reserva que no sale: texto fijo y sin tarjeta de hecho', async () => {
    const { servicio, acciones } = montar();
    acciones.reservar.mockResolvedValue({
      ok: false,
      motivo: 'El profesional ya tiene una cita a esa hora.',
    });
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva();

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p3' },
      turnoDe(ctx, { confirmadaConBoton: 'p3' }),
    );

    expect(r.datos.error).toBe(
      'No se pudo reservar: El profesional ya tiene una cita a esa hora. Busca huecos de nuevo y ofrece otra hora.',
    );
    expect(r.tarjetas).toEqual([]);
    expect(r.ejecutada).toBeUndefined();
    expect(ctx.ultimaEjecutada).toBeNull();
  });

  it('cancelación: cancela y quita la cita de la memoria', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen: '…',
      },
    ];
    ctx.propuesta = {
      ref: 'p6',
      tipo: 'CANCELACION',
      turno: 3,
      expiraEn: '2026-12-22T09:15:00.000Z',
      clienteId: 40,
      clienteNombre: 'Ana López',
      cliente: ANA,
      citaId: 77,
      cita: {
        servicio: 'Corte',
        sede: 'Centro',
        fecha: 'mañana',
        hora: '10:00',
        profesional: 'Lucía',
      },
    };

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p6' },
      turnoDe(ctx, { siClaroPara: 'p6' }),
    );

    expect(acciones.cancelar).toHaveBeenCalledTimes(1);
    expect(r.tarjetas[0]).toEqual({
      tipo: 'cancelada',
      cita: {
        servicio: 'Corte',
        sede: 'Centro',
        fecha: 'mañana',
        hora: '10:00',
      },
      prueba: false,
      cliente: ANA,
    });
    expect(ctx.citas).toEqual([]);
    expect(r.ejecutada).toEqual({
      tipo: 'CANCELACION',
      clienteNombre: 'Ana López',
    });
  });

  it('cambio: mueve la cita y enseña dónde queda', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.propuesta = {
      ref: 'p7',
      tipo: 'CAMBIO',
      turno: 3,
      expiraEn: '2026-12-22T09:15:00.000Z',
      clienteId: 40,
      clienteNombre: 'Ana López',
      cliente: ANA,
      citaId: 77,
      cita: {
        servicio: 'Corte',
        sede: 'Centro',
        fecha: 'mañana',
        hora: '10:00',
        profesional: 'Lucía',
      },
      cambio: {
        sedeId: 3,
        servicio: 'Corte',
        sede: 'Centro',
        profesionalAnteriorId: 21,
        duracion: 45,
        nuevo: {
          dia: '2026-12-23',
          hora: '12:00',
          inicio: '2026-12-23T11:00:00.000Z',
          fin: '2026-12-23T11:45:00.000Z',
          profesionalId: 22,
          profesional: 'Pablo',
        },
      },
    };

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p7' },
      turnoDe(ctx, { confirmadaConBoton: 'p7' }),
    );

    expect(acciones.mover).toHaveBeenCalledTimes(1);
    expect(r.tarjetas[0]).toEqual(
      expect.objectContaining({
        tipo: 'cambiada',
        citaId: 77,
        hora: '12:00',
        profesional: 'Pablo',
        cliente: ANA,
      }),
    );
    expect(r.ejecutada).toEqual({ tipo: 'CAMBIO', clienteNombre: 'Ana López' });
  });

  it('cambio a medias (no se pudo deshacer): el dueño sabe cómo quedó la cita y no se reintenta', async () => {
    const { servicio, acciones } = montar();
    const motivo =
      'No se pudo mover la cita y tampoco se pudo dejar como estaba: ahora la atiende Pablo, a la hora de antes (mañana a las 10:00). Revísala en el panel.';
    acciones.mover.mockResolvedValue({ ok: false, aMedias: true, motivo });
    const ctx = memoriaNegocioVacia();
    ctx.propuesta = {
      ref: 'p7',
      tipo: 'CAMBIO',
      turno: 3,
      expiraEn: '2026-12-22T09:15:00.000Z',
      clienteId: 40,
      clienteNombre: 'Ana López',
      cliente: ANA,
      citaId: 77,
      cita: {
        servicio: 'Corte',
        sede: 'Centro',
        fecha: 'mañana',
        hora: '10:00',
        profesional: 'Lucía',
      },
      cambio: {
        sedeId: 3,
        servicio: 'Corte',
        sede: 'Centro',
        profesionalAnteriorId: 21,
        duracion: 45,
        nuevo: {
          dia: '2026-12-23',
          hora: '12:00',
          inicio: '2026-12-23T11:00:00.000Z',
          fin: '2026-12-23T11:45:00.000Z',
          profesionalId: 22,
          profesional: 'Pablo',
        },
      },
    };

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p7' },
      turnoDe(ctx, { confirmadaConBoton: 'p7' }),
    );

    expect(r.datos.error).toBe(
      `${motivo} Díselo así, tal cual, y no lo vuelvas a intentar desde aquí.`,
    );
    expect(r.datos.error).not.toContain('Busca huecos de nuevo');
    expect(r.tarjetas).toEqual([]);
    expect(r.ejecutada).toBeUndefined();
  });

  it('alta: el cliente nuevo queda en foco y se puede reservar para él', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.propuesta = {
      ref: 'p8',
      tipo: 'ALTA_CLIENTE',
      turno: 3,
      expiraEn: '2026-12-22T09:15:00.000Z',
      clienteId: null,
      clienteNombre: 'Luis Gil',
      cliente: null,
      alta: {
        nombre: 'Luis Gil',
        telefono: '+34600999111',
        email: 'luis.gil@correo.es',
      },
    };

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p8' },
      turnoDe(ctx, { confirmadaConBoton: 'p8' }),
    );

    expect(acciones.darDeAlta).toHaveBeenCalledTimes(1);
    expect(ctx.clientes).toEqual([
      expect.objectContaining({
        id: 55,
        nombre: 'Luis Gil',
        deFuera: false,
        creadoAqui: true,
      }),
    ]);
    expect(ctx.clienteFoco).toBe(55);
    expect(r.tarjetas[0]).toEqual({
      tipo: 'cliente_creado',
      cliente: {
        id: 55,
        nombre: 'Luis Gil',
        contacto: '…111 · l***@correo.es',
      },
      texto:
        'Cliente dado de alta. Puede entrar en la app con «¿Olvidaste tu contraseña?».',
    });
    expect(r.ejecutada).toEqual({
      tipo: 'ALTA_CLIENTE',
      clienteNombre: 'Luis Gil',
    });
    expect(JSON.stringify(r.datos)).not.toContain('luis.gil@correo.es');
  });

  it('alta de alguien que apareció entre medias: no se crea otro y no es un fallo', async () => {
    const { servicio, acciones } = montar();
    acciones.darDeAlta.mockResolvedValue({
      ok: true,
      clienteId: 40,
      existente: {
        id: 40,
        esCliente: true,
        nombre: 'Luis Gil',
        telefono: '+34600999111',
        email: 'luis.gil@correo.es',
        coincide: 'ambos',
      },
    });
    const ctx = memoriaNegocioVacia();
    ctx.propuesta = {
      ref: 'p8',
      tipo: 'ALTA_CLIENTE',
      turno: 3,
      expiraEn: '2026-12-22T09:15:00.000Z',
      clienteId: null,
      clienteNombre: 'Luis Gil',
      cliente: null,
      alta: {
        nombre: 'Luis Gil',
        telefono: '+34600999111',
        email: 'luis.gil@correo.es',
      },
    };

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p8' },
      turnoDe(ctx, { confirmadaConBoton: 'p8' }),
    );

    expect(r.yaExistia).toBe(true);
    expect(r.ejecutada).toBeUndefined();
    expect(r.tarjetas[0]?.tipo).toBe('clientes');
    expect(ctx.clienteFoco).toBe(40);
    expect(r.datos.coincide).toBe('ambos');
    expect(r.datos.nota).toBe(
      'No se ha creado nada. Ya existe: hay un cliente en Bookmy con ese email y ese teléfono (coincide el email y el teléfono). No hace falta darlo de alta: díselo así, con el dato que coincidió, y sigue con él (ya es el cliente de esta conversación).',
    );
  });
});

describe('HerramientasNegocioService · agenda', () => {
  it('las citas de su alcance, sin canceladas, 14 días como mucho y con el contacto enmascarado', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findMany.mockResolvedValue([
      {
        id: 77,
        sedeId: 3,
        estado: AppointmentStatus.CONFIRMED,
        horaInicio: new Date('2026-12-23T09:00:00.000Z'),
        userId: 40,
        profesional: { nombre: 'Lucía' },
        service: { translations: [{ language: 'es', name: 'Corte' }] },
        user: {
          email: 'ana.lopez@gmail.com',
          UserData: { name: 'Ana López', phone: '+34600123678' },
        },
      },
    ]);
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'agenda',
      { fecha: '2026-12-22', hasta: '2027-02-01' },
      turnoDe(ctx),
    );

    const where = (
      (prisma.appointment.findMany.mock.calls[0] as unknown[])[0] as {
        where: Record<string, unknown>;
      }
    ).where;
    expect(where).toEqual({
      sedeId: { in: [3, 4] },
      horaInicio: {
        gte: new Date('2026-12-21T23:00:00.000Z'),
        lt: new Date('2027-01-04T23:00:00.000Z'),
      },
      estado: { not: AppointmentStatus.CANCELLED },
    });
    expect(r.datos.recortado_a_14_dias).toBe(true);
    expect(ctx.citas).toEqual([
      expect.objectContaining({ id: 77, clienteId: 40 }),
    ]);
    const paraElModelo = JSON.stringify(r.datos);
    expect(paraElModelo).not.toContain('600123678');
    expect(paraElModelo).not.toContain('ana.lopez@gmail.com');
    expect(r.tarjetas[0]).toEqual({
      tipo: 'citas',
      citas: [
        {
          ref: ctx.citas[0].ref,
          id: 77,
          servicio: 'Corte',
          sede: 'Centro',
          fecha: 'mañana',
          hora: '10:00',
          profesional: 'Lucía',
          estado: 'Confirmada',
          cliente: {
            id: 40,
            nombre: 'Ana López',
            contacto: '…678 · a***@gmail.com',
          },
          modificable: true,
        },
      ],
    });
  });

  it('cada cita dice si aún se puede cambiar (para los botones del panel)', async () => {
    const { servicio, prisma } = montar();
    const cita = (id: number, estado: AppointmentStatus, inicio: string) => ({
      id,
      sedeId: 3,
      estado,
      horaInicio: new Date(inicio),
      userId: 40,
      profesional: { nombre: 'Lucía' },
      service: { translations: [{ language: 'es', name: 'Corte' }] },
      user: {
        email: 'ana.lopez@gmail.com',
        UserData: { name: 'Ana López', phone: '+34600123678' },
      },
    });
    prisma.appointment.findMany.mockResolvedValue([
      cita(70, AppointmentStatus.COMPLETED, '2026-12-22T08:00:00.000Z'),
      cita(71, AppointmentStatus.CONFIRMED, '2026-12-22T08:30:00.000Z'),
      cita(72, AppointmentStatus.PENDING, '2026-12-22T10:00:00.000Z'),
      cita(73, AppointmentStatus.CANCELLED, '2026-12-22T11:00:00.000Z'),
      cita(74, AppointmentStatus.NO_SHOW, '2026-12-22T12:00:00.000Z'),
      cita(75, AppointmentStatus.CONFIRMED, '2026-12-22T13:00:00.000Z'),
    ]);

    const r = await servicio.ejecutar(
      'agenda',
      { incluir_canceladas: true },
      turnoDe(memoriaNegocioVacia()),
    );

    const tarjeta = r.tarjetas[0] as Extract<TarjetaNegocio, { tipo: 'citas' }>;
    expect(tarjeta.citas.map((c) => [c.id, c.modificable])).toEqual([
      [70, false],
      [71, false],
      [72, true],
      [73, false],
      [74, false],
      [75, true],
    ]);
    expect(
      (r.datos.citas as Array<{ se_puede_cambiar: boolean }>).map(
        (c) => c.se_puede_cambiar,
      ),
    ).toEqual([false, false, true, false, false, true]);
  });

  it('con cliente_ref y sin fecha, mira los próximos 14 días y lo dice', async () => {
    const { servicio, prisma } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.contador = 1;
    ctx.clientes = [{ ref: 'k1', ...ANA, deFuera: false, creadoAqui: false }];

    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1' },
      turnoDe(ctx),
    );

    expect(prisma.appointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          sedeId: { in: [3, 4] },
          horaInicio: {
            gte: new Date('2026-12-21T23:00:00.000Z'),
            lt: new Date('2027-01-04T23:00:00.000Z'),
          },
          estado: { not: AppointmentStatus.CANCELLED },
          userId: 40,
        },
      }),
    );
    expect(r.datos.mirado).toEqual({
      sedes: ['Centro', 'Norte'],
      profesional: 'todos',
      cliente: 'Ana López',
      desde: '2026-12-22',
      hasta: '2027-01-04',
      sin_fecha: 'los próximos 14 días',
      canceladas: 'no',
    });
    expect(r.datos.nota).toBe(
      'No hay citas en lo mirado: tus 2 sedes, del 2026-12-22 al 2027-01-04, con todos los profesionales, solo las de «Ana López». Sin fecha: se miraron los próximos 14 días. Si te habla de una cita que no sale aquí, NO digas que no existe: di qué has mirado y ofrece mirar otras fechas, otra sede u otro profesional.',
    );
  });

  it('dice qué sede, qué profesional y qué fechas miró (admin de sede: la suya)', async () => {
    const { servicio, prisma } = montar();
    prisma.profesional.findFirst.mockResolvedValue({ id: 21, nombre: 'Lucía' });

    const r = await servicio.ejecutar(
      'agenda',
      { fecha: '2026-12-23', profesional_id: 21 },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    expect(prisma.appointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          sedeId: { in: [3] },
          profesionalId: 21,
        }) as unknown,
      }),
    );
    expect(r.datos.mirado).toEqual({
      sedes: ['Centro'],
      solo_tu_sede: true,
      profesional: 'Lucía',
      desde: '2026-12-23',
      hasta: '2026-12-23',
      canceladas: 'no',
    });
    expect(r.datos.nota).toEqual(
      expect.stringContaining(
        'No hay citas en lo mirado: la sede «Centro» (la tuya), el 2026-12-23, solo con «Lucía».',
      ),
    );
  });

  it('admin de sede: lo mirado es solo su sede; de las otras no sabe nada (ni le ofrece mirarlas)', async () => {
    const { servicio, prisma } = montar();

    const sinCitas = await servicio.ejecutar(
      'agenda',
      { fecha: '2026-12-23' },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );
    prisma.appointment.findMany.mockResolvedValueOnce([
      {
        id: 77,
        sedeId: 3,
        estado: 'CONFIRMED',
        horaInicio: new Date('2026-12-23T09:00:00.000Z'),
        userId: 40,
        profesional: { nombre: 'Lucía' },
        service: { translations: [{ language: 'es', name: 'Corte' }] },
        user: {
          email: 'ana@gmail.com',
          UserData: { name: 'Ana López', phone: '+34 611 222 678' },
        },
      },
    ]);
    const conCitas = await servicio.ejecutar(
      'agenda',
      { fecha: '2026-12-23' },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    for (const r of [sinCitas, conCitas]) {
      expect(r.datos.nota).toEqual(
        expect.stringContaining(
          'Solo ves tu sede «Centro»: de las otras sedes del negocio no sabes nada.',
        ),
      );
      expect(r.datos.nota).not.toContain('otra sede');
    }
    expect(conCitas.tarjetas).toHaveLength(1);
  });

  it('conserva la cita que se está moviendo aunque mire otro día', async () => {
    const { servicio } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen: '…',
      },
    ];
    ctx.huecos = [hueco('h6', '12:00', 22, 77)];

    await servicio.ejecutar('agenda', { fecha: '2026-12-28' }, turnoDe(ctx));

    expect(ctx.citas.map((c) => c.ref)).toEqual(['c5']);
  });
});

describe('HerramientasNegocioService · buscar_servicio y ver_negocio', () => {
  /* Prueba en vivo del 24/12 (3638-3641): «Busca huecos para David Ortiz
     el lunes 11 de enero por la tarde y se lo reservas a las 17» no dice
     servicio; buscar_servicio no encontró lo que buscó el modelo y la
     respuesta fue «No encuentro un servicio con ese nombre». */
  const SIN_SERVICIO =
    'Busca huecos para David Ortiz el lunes 11 de enero por la tarde y se lo reservas a las 17';
  const conDavid = () => {
    const ctx = memoriaNegocioVacia();
    ctx.clientes = [
      {
        ref: 'k1',
        id: 43,
        nombre: 'David Ortiz',
        contacto: '…202',
        deFuera: false,
        creadoAqui: false,
        turno: 4,
      },
    ];
    return ctx;
  };

  it.each(['tarde', 'David Ortiz', 'tinte'])(
    'vivo 24/12 (3641) · el mensaje no dice servicio y busca «%s»: la nota lleva a preguntar qué servicio, no a «no hay ningún servicio así»',
    async (buscado) => {
      const { servicio, prisma } = montar();
      prisma.serviceSedeProfesional.findMany.mockResolvedValue([
        relacion(21, 11),
        relacion(21, 15, [['es', 'Pedicura spa']]),
      ]);

      const r = await servicio.ejecutar(
        'buscar_servicio',
        { texto: buscado },
        turnoDe(conDavid(), { mensaje: SIN_SERVICIO }),
      );

      expect(r.datos.servicios).toEqual([]);
      expect(r.datos.sin_servicio_en_el_mensaje).toBe(true);
      expect(r.datos.nota).toContain('El mensaje no dice qué servicio');
      /* aquí David no tiene citas, como uno nuevo: tampoco hay sede de
         siempre, así que va en la misma pregunta (duodécima ronda, NU2) */
      expect(r.datos.nota).toContain(
        '«¿Qué servicio le reservo a David Ortiz, y en qué sede: Centro o Norte?»',
      );
      expect(r.datos.nota).not.toContain('No hay ningún servicio así');
      expect(r.datos.hay_en_tus_sedes).toEqual(['Corte', 'Pedicura spa']);
    },
  );

  it('vivo 24/12 (3641) · si el mensaje sí nombra un servicio que no hay, se dice que no lo hay, como siempre', async () => {
    const { servicio, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21, 11),
    ]);

    const r = await servicio.ejecutar(
      'buscar_servicio',
      { texto: 'depilación láser' },
      turnoDe(conDavid(), {
        mensaje: 'Resérvale a David Ortiz una depilación láser el lunes',
      }),
    );

    expect(r.datos.sin_servicio_en_el_mensaje).toBeUndefined();
    expect(r.datos.nota).toBe(
      'No hay ningún servicio así en tus sedes. Dile cuáles hay (en hay_en_tus_sedes) y pregunta cuál quiere.',
    );
  });

  it('encuentra un servicio por cualquiera de sus nombres (también su traducción)', async () => {
    const { servicio, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21, 15, [
        ['es', 'Pedicura spa'],
        ['en', 'Spa pedicure'],
      ]),
      relacion(21, 11),
    ]);

    const r = await servicio.ejecutar(
      'buscar_servicio',
      { texto: 'pedicure' },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(r.datos.servicios).toEqual([
      expect.objectContaining({
        servicio_id: 15,
        nombre: 'Pedicura spa',
        sede_id: 3,
      }),
    ]);
    expect(r.datos.nota).toBeUndefined();
  });

  it('deja en la memoria los servicio_id y profesional_id que vio (para no inventarlos luego)', async () => {
    const { servicio, prisma } = montar();
    prisma.sede.findMany.mockResolvedValue([
      {
        id: 3,
        nombre: 'Centro',
        direccion: null,
        horario: null,
        HorarioSede: [],
      },
    ]);
    prisma.profesional.findMany.mockResolvedValue([
      {
        id: 21,
        nombre: 'Lucía',
        sedeId: 3,
        _count: { serviceSedeProfesional: 2 },
      },
      {
        id: 26,
        nombre: 'Pro 26',
        sedeId: 3,
        _count: { serviceSedeProfesional: 1 },
      },
    ]);
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21),
      relacion(26),
    ]);
    const ctx = memoriaNegocioVacia();

    await servicio.ejecutar('ver_negocio', {}, turnoDe(ctx));
    await servicio.ejecutar(
      'buscar_servicio',
      { texto: 'corte' },
      turnoDe(ctx),
    );

    expect(ctx.profesionales).toEqual([
      { id: 21, nombre: 'Lucía', sedeId: 3 },
      { id: 26, nombre: 'Pro 26', sedeId: 3 },
    ]);
    expect(ctx.servicios).toEqual([{ id: 11, nombre: 'Corte', sedes: [3] }]);
  });

  it('ver_negocio del admin de sede: solo su sede, sin contar las del negocio', async () => {
    const { servicio, prisma } = montar();
    prisma.sede.findMany.mockResolvedValue([
      {
        id: 3,
        nombre: 'Centro',
        direccion: null,
        horario: null,
        HorarioSede: [],
      },
    ]);
    prisma.profesional.findMany.mockResolvedValue([]);

    const deSede = await servicio.ejecutar(
      'ver_negocio',
      {},
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );
    const delDueno = await servicio.ejecutar(
      'ver_negocio',
      {},
      turnoDe(memoriaNegocioVacia()),
    );

    expect(deSede.datos.nota).toBe(
      'Solo ves tu sede «Centro»: de las otras sedes del negocio no sabes nada. No digas que no hay nada en ellas ni cuántas sedes tiene el negocio; si te preguntan por otra, di que desde aquí solo ves la tuya.',
    );
    expect(delDueno.datos).not.toHaveProperty('nota');
  });
});

describe('HerramientasNegocioService · buscar_cliente del admin de sede', () => {
  it('sin nadie así en la cartera de su sede: no dice nada de las otras sedes', async () => {
    const { servicio } = montar();

    const r = await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'Jorge Pena' },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    expect(r.datos.clientes).toEqual([]);
    expect(r.datos.nota).toEqual(
      expect.stringContaining('No hay ningún cliente así en tu cartera.'),
    );
    expect(r.datos.nota).toEqual(
      expect.stringContaining(
        'Solo ves tu sede «Centro»: de las otras sedes del negocio no sabes nada.',
      ),
    );
  });

  it('con clientes en su cartera: la nota dice que es solo su sede (las visitas también); al dueño, nada', async () => {
    const { servicio, prisma } = montar();
    const ana = {
      id: 40,
      email: 'ana.lopez@gmail.com',
      UserData: { name: 'Ana López', phone: '+34600123678' },
      _count: { Appointment: 2 },
    };
    prisma.users.findMany.mockResolvedValue([ana]);
    /* sin sus citas de siempre: aquí solo se mira la nota de la sede */
    prisma.appointment.findMany.mockResolvedValue([]);

    const deSede = await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'Ana' },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );
    const delDueno = await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'Ana' },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(deSede.datos.nota).toBe(
      'Un cliente: ya es el cliente de esta conversación. Nómbralo y sigue. Solo ves tu sede «Centro»: de las otras sedes del negocio no sabes nada. No digas que no hay nada en ellas ni cuántas sedes tiene el negocio; si te preguntan por otra, di que desde aquí solo ves la tuya.',
    );
    expect(delDueno.datos.nota).toBe(
      'Un cliente: ya es el cliente de esta conversación. Nómbralo y sigue.',
    );
  });
});

describe('encajaServicio', () => {
  it('todas las palabras, sin tildes ni plurales; o alguna de 4 letras o más', () => {
    expect(encajaServicio('corte de pelo', 'Corte de pelo mujer')).toBe(true);
    expect(encajaServicio('cortes', 'Corte caballero')).toBe(true);
    expect(encajaServicio('depilación láser', 'Depilacion laser piernas')).toBe(
      true,
    );
    expect(encajaServicio('manicura', 'Corte caballero')).toBe(false);
    expect(encajaServicio('corte señora', 'Corte caballero')).toBe(false);
    expect(encajaServicio('corte señora', 'Corte caballero', true)).toBe(true);
  });
});

/* ── Segunda ronda: mover con palabras, el cliente de ahora, la agenda ── */

/** Luis (k1, elegido hace rato y en foco) y Ana (k2, conocida). */
function memoriaConLuisDeAntes(): MemoriaNegocio {
  const ctx = memoriaNegocioVacia();
  ctx.contador = 4;
  ctx.clientes = [
    {
      ref: 'k1',
      id: 30,
      nombre: 'Luis Gil',
      contacto: '…111',
      deFuera: false,
      creadoAqui: false,
      turno: 1,
    },
    { ref: 'k2', ...ANA, deFuera: false, creadoAqui: false, turno: 1 },
  ];
  ctx.clienteFoco = 30;
  return ctx;
}

/** La cita 77 de Ana (c5) tal como la dejó una agenda de este turno (4). */
const citaDeAna = (
  ref = 'c5',
  id = 77,
  extra: Partial<MemoriaNegocio['citas'][number]> = {},
): MemoriaNegocio['citas'][number] => ({
  ref,
  id,
  sedeId: 3,
  clienteId: 40,
  clienteNombre: 'Ana López',
  resumen: `Corte de Ana López en Centro, 2026-12-23 a las 10:00 con Lucía (Confirmada) [${id}]`,
  turno: 4,
  modificable: true,
  servicioId: 11,
  inicio: '2026-12-23T09:00:00.000Z',
  ...extra,
});

/** Una fila de appointment.findMany de la agenda. */
const filaDeAgenda = (
  id: number,
  userId: number,
  nombre: string,
  horaInicio: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  sedeId: 3,
  serviceId: 11,
  estado: AppointmentStatus.CONFIRMED,
  horaInicio: new Date(horaInicio),
  userId,
  profesional: { nombre: 'Lucía' },
  service: { translations: [{ language: 'es', name: 'Corte' }] },
  user: {
    email: 'x@correo.es',
    UserData: { name: nombre, phone: '+34600000111' },
  },
  ...extra,
});

describe('HerramientasNegocioService · mover una cita pedida con palabras (sin cita_ref): el servidor no la elige', () => {
  it('nombra a Ana y la agenda dejó una sola suya: no busca, le da su cita_ref y luego mueve la que elige el modelo (RM-01)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConLuisDeAntes();
    ctx.citas = [citaDeAna()];
    const mensaje = 'Mueve la cita de Ana López al martes a las 12';

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 3,
        servicio_id: 11,
        fecha: '2026-12-29',
        hora_preferida: '12:00',
      },
      turnoDe(ctx, { mensaje }),
    );

    expect(r.datos.error).toBe(
      'Te pide mover una cita de «Ana López», pero no me has pasado su cita_ref (no la elijo yo). La que conozco: c5 = «Corte de Ana López en Centro, 2026-12-23 a las 10:00 con Lucía (Confirmada) [77]». Si es esa, vuelve a llamar a buscar_huecos con su cita_ref. Si no es esa, mira su agenda (agenda con su cliente_ref, sin fecha). Si en realidad es una reserva nueva, busca con reserva_nueva: true.',
    );
    expect(r.resumen).toBe(
      'huecos: pide mover una cita sin cita_ref (posibles c5)',
    );
    sinLlamadas(agenda.buscarHuecos);
    expect(ctx.citaAMover).toBeNull();
    expect(ctx.huecos).toEqual([]);
    expect(ctx.moverPedido).toEqual({
      turno: 4,
      clientes: [40],
      citas: ['c5'],
    });

    /* el modelo pasa el cita_ref: ahora sí, para moverla */
    const r2 = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', fecha: '2026-12-29', hora_preferida: '12:00' },
      turnoDe(ctx, { mensaje }),
    );
    expect(r2.datos.para_mover).toBe('c5');
    expect(r2.datos.cita_ref_aplicada).toBeUndefined();
    expect(
      ctx.huecos.every((h) => h.citaId === 77 && h.clienteId === null),
    ).toBe(true);
    expect(ctx.moverPedido).toBeNull();
    /* Ana pasa a ser la clienta de esta conversación */
    expect(ctx.clienteFoco).toBe(40);
  });

  it('dos suyas que se pueden mover: no busca y las da para que pregunte cuál (VD-03)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConLuisDeAntes();
    ctx.citas = [citaDeAna('c5', 77), citaDeAna('c6', 78)];

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-29' },
      turnoDe(ctx, { mensaje: 'Mueve la cita de Ana al martes' }),
    );

    expect(r.datos.error).toBe(
      'Te pide mover una cita de «Ana López», pero no me has pasado su cita_ref (no la elijo yo). Las que conozco: c5 = «Corte de Ana López en Centro, 2026-12-23 a las 10:00 con Lucía (Confirmada) [77]»; c6 = «Corte de Ana López en Centro, 2026-12-23 a las 10:00 con Lucía (Confirmada) [78]». Si es una de estas, vuelve a llamar a buscar_huecos con su cita_ref; si puede ser más de una, pregúntale cuál. Si no es ninguna, mira su agenda (agenda con su cliente_ref, sin fecha). Si en realidad es una reserva nueva, busca con reserva_nueva: true.',
    );
    sinLlamadas(agenda.buscarHuecos);
    expect(ctx.huecos).toEqual([]);
    expect(ctx.citaAMover).toBeNull();
    expect(ctx.moverPedido?.citas).toEqual(['c5', 'c6']);
  });

  it('ninguna suya conocida: no busca y dice que mire su agenda sin fecha (VS-01)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConLuisDeAntes();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-29' },
      turnoDe(ctx, { mensaje: 'Mueve la cita de Ana al martes a las 12' }),
    );

    expect(r.datos.error).toBe(
      'Te pide mover una cita de «Ana López», pero no me has pasado su cita_ref (no la elijo yo). Aún no conozco sus citas: mira su agenda con agenda, cliente_ref k2 y SIN fecha (el día que te dice puede ser el nuevo, no el de la cita), y luego vuelve a llamar a buscar_huecos con el cita_ref de esa cita. Si en realidad es una reserva nueva, busca con reserva_nueva: true.',
    );
    sinLlamadas(agenda.buscarHuecos);
    expect(ctx.moverPedido).toEqual({ turno: 4, clientes: [40], citas: [] });

    /* alguien que el chat no conoce: que lo busque */
    const r2 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(memoriaConLuisDeAntes(), {
        mensaje: 'Mueve la cita de Marta al jueves',
      }),
    );
    expect(r2.datos.error).toBe(
      'Te pide mover una cita, pero no me has pasado su cita_ref (no la elijo yo). Habla de alguien que aún no conozco: si no te ha dicho claro de quién es la cita, pregúntaselo; si te dio su nombre, búscalo con buscar_cliente. Luego mira su agenda (agenda con su cliente_ref y SIN fecha) y vuelve a llamar a buscar_huecos con el cita_ref de esa cita. Si en realidad es una reserva nueva, busca con reserva_nueva: true.',
    );
  });

  it('otra persona al lado de un cliente conocido («Marta, la hermana de Ana López»): ninguna de las de Ana (R4M-05)', async () => {
    const { servicio, agenda } = montar();
    for (const mensaje of [
      'Mueve la cita de Marta, la hermana de Ana López, al jueves',
      'Ana López ha llamado: mueve la cita de su hija al jueves',
    ]) {
      const ctx = memoriaConLuisDeAntes();
      ctx.citas = [citaDeAna()];
      const r = await servicio.ejecutar(
        'buscar_huecos',
        { sede_id: 3, servicio_id: 11 },
        turnoDe(ctx, { mensaje }),
      );
      expect([mensaje, r.datos.error]).toEqual([
        mensaje,
        expect.stringContaining('Habla de alguien que aún no conozco'),
      ]);
      expect(r.datos.error).not.toContain('c5');
      expect(ctx.moverPedido).toEqual({ turno: 4, clientes: [], citas: [] });
    }
    sinLlamadas(agenda.buscarHuecos);
  });

  it('el texto sin cita_ref no se contradice: con nombre pide buscarlo; sin nombre, preguntar de quién es (R4M-13)', async () => {
    const { servicio } = montar();
    /* Bea solo se conoce por una cita que ya no se puede mover */
    const conBea = memoriaNegocioVacia();
    conBea.contador = 4;
    conBea.citas = [
      {
        ...citaDeAna('c3', 70),
        clienteId: 41,
        clienteNombre: 'Bea López',
        modificable: false,
      },
    ];
    const r1 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(conBea, { mensaje: 'Mueve la cita de Bea López al jueves' }),
    );
    expect(r1.datos.error).toBe(
      'Te pide mover una cita de «Bea López», pero no me has pasado su cita_ref (no la elijo yo). Aún no conozco citas suyas que se puedan mover: búscalo con buscar_cliente, mira su agenda (agenda con su cliente_ref y SIN fecha) y vuelve a llamar a buscar_huecos con el cita_ref de esa cita. Si en realidad es una reserva nueva, busca con reserva_nueva: true.',
    );
    /* sin nombre ni nadie en el chat: que pregunte de quién es */
    const r2 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(memoriaNegocioVacia(), {
        mensaje: 'Move her appointment to Friday',
      }),
    );
    expect(r2.datos.error).toBe(
      'Te pide mover una cita, pero no me has pasado su cita_ref (no la elijo yo). No sé de quién es: pregúntale de quién es la cita; luego búscalo con buscar_cliente, mira su agenda (agenda con su cliente_ref y SIN fecha) y vuelve a llamar a buscar_huecos con el cita_ref de esa cita. Si en realidad es una reserva nueva, busca con reserva_nueva: true.',
    );
  });

  it('con reserva_nueva cuando pide mover: huecos de reserva nueva marcados y la nota no deja decir que son para moverla', async () => {
    const { servicio } = montar();
    const ctx = memoriaConLuisDeAntes();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-29', reserva_nueva: true },
      turnoDe(ctx, { mensaje: 'Mueve la cita de Ana al martes a las 12' }),
    );

    expect(r.datos.para_mover).toBeUndefined();
    expect(r.datos.pidio_mover_una_cita).toBe(true);
    expect(r.datos.para_cliente).toBeNull();
    expect(
      ctx.huecos.every(
        (h) =>
          h.citaId === null &&
          h.clienteId === null &&
          h.pidioMover?.clienteId === 40,
      ),
    ).toBe(true);
    expect(r.datos.nota).toContain(
      'Ojo: te pidió mover una cita de «Ana López», pero esta búsqueda no lleva cita_ref: estos huecos son para una reserva nueva. No digas que son para moverla.',
    );
    expect(r.datos.nota).toContain(
      'pregúntale de tú: «¿Quieres mover su cita o hacer una reserva nueva?».',
    );
  });

  it('con reserva_nueva y una reserva nueva pedida: reserva sin marca', async () => {
    const { servicio } = montar();
    const ctx = memoriaConLuisDeAntes();
    ctx.citas = [citaDeAna()];

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, reserva_nueva: true },
      turnoDe(ctx, {
        mensaje: 'No la muevas: mueve mejor a Ana a una reserva nueva',
      }),
    );

    expect(r.datos.para_mover).toBeUndefined();
    expect(ctx.huecos.every((h) => h.citaId === null && !h.pidioMover)).toBe(
      true,
    );
  });

  it.each([
    "Let's move on: book a haircut for Ana on Thursday",
    'Cambia el teléfono de Ana al 612345678 y búscale hueco el jueves',
    'Ana has moved, her new phone is 600111222: find her a slot on Thursday',
    'Resérvale otro corte a Ana el jueves a las 11',
  ])(
    '«%s»: no pide mover su cita aunque la agenda la dejó; es una búsqueda de reserva para Ana (RM-02)',
    async (mensaje) => {
      const { servicio, agenda } = montar();
      const ctx = memoriaConLuisDeAntes();
      /* acaba de mirar la agenda de Ana: es la clienta de ahora */
      ctx.clienteFoco = 40;
      ctx.clientes[1].turno = 4;
      ctx.citas = [citaDeAna()];

      const r = await servicio.ejecutar(
        'buscar_huecos',
        { sede_id: 3, servicio_id: 11, fecha: '2026-12-24' },
        turnoDe(ctx, { mensaje }),
      );

      expect(r.datos.error).toBeUndefined();
      expect(r.datos.pidio_mover_una_cita).toBeUndefined();
      expect(r.datos.para_mover).toBeUndefined();
      expect(agenda.buscarHuecos).toHaveBeenCalledTimes(1);
      expect(ctx.citaAMover).toBeNull();
      expect(ctx.moverPedido ?? null).toBeNull();
      expect(
        ctx.huecos.every(
          (h) => h.citaId === null && h.clienteId === 40 && !h.pidioMover,
        ),
      ).toBe(true);
    },
  );

  it.each([
    '¿La puedes pasar al jueves a las 11?',
    '¿No la puedes poner el jueves?',
    'Que venga el jueves en vez del miércoles',
  ])(
    '«%s» tras su agenda: pide mover aunque no diga «mover»; no busca y le da su cita (RM-03)',
    async (mensaje) => {
      const { servicio, agenda } = montar();
      const ctx = memoriaConLuisDeAntes();
      ctx.clienteFoco = 40;
      ctx.clientes[1].turno = 4;
      ctx.citas = [citaDeAna()];

      const r = await servicio.ejecutar(
        'buscar_huecos',
        { sede_id: 3, servicio_id: 11, fecha: '2026-12-24' },
        turnoDe(ctx, { mensaje }),
      );

      expect(r.datos.error).toEqual(
        expect.stringContaining(
          'no me has pasado su cita_ref (no la elijo yo). La que conozco: c5',
        ),
      );
      expect(agenda.buscarHuecos).not.toHaveBeenCalled();
      expect(ctx.moverPedido?.citas).toEqual(['c5']);
    },
  );

  it('un cita_ref de otro cliente que el que nombra el mensaje: no busca (RM-01, RM-04)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConLuisDeAntes();
    ctx.citas = [citaDeAna()];

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', fecha: '2026-12-24' },
      turnoDe(ctx, { mensaje: 'Mueve la cita de Luis al jueves' }),
    );

    expect(r.datos.error).toBe(
      'La cita c5 es de «Ana López», pero te habla de «Luis Gil» (k1): no cuadra. Si es una cita de «Luis Gil», mira su agenda (agenda con su cliente_ref y sin fecha) y usa el cita_ref de esa cita; si de verdad es la de «Ana López», pregúntale para confirmarlo.',
    );
    sinLlamadas(agenda.buscarHuecos);
    /* si nombra a los dos, la elige el modelo */
    const r2 = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', fecha: '2026-12-24' },
      turnoDe(ctx, {
        mensaje: 'Mueve la cita de Ana a la hora de la de Luis Gil',
      }),
    );
    expect(r2.datos.para_mover).toBe('c5');
  });

  it('quien llama por otro o habla de un pariente: el cita_ref de otro cliente sí vale (R4M-04)', async () => {
    const { servicio } = montar();
    for (const mensaje of [
      'Luis Gil ha llamado: mueve la cita de su hija al jueves',
      'Ha llamado Luis Gil, que muevas la cita al jueves',
      'Luis Gil called, move his daughter to Thursday',
      'Su madre Luis Gil dice que la pases al jueves',
    ]) {
      const ctx = memoriaConLuisDeAntes();
      ctx.citas = [citaDeAna()];
      const r = await servicio.ejecutar(
        'buscar_huecos',
        { cita_ref: 'c5', fecha: '2026-12-24' },
        turnoDe(ctx, { mensaje }),
      );
      expect([mensaje, r.datos.error, r.datos.para_mover]).toEqual([
        mensaje,
        undefined,
        'c5',
      ]);
    }
  });

  it('el «muévela» sin cita sigue en el mensaje siguiente («sí»), salvo que hable de otro cliente o de otro servicio (VS-02)', async () => {
    const { servicio, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(),
      relacion(21, 12, [['es', 'Masaje']]),
    ]);
    const conPedido = () => {
      const ctx = memoriaConLuisDeAntes();
      ctx.citas = [citaDeAna('c5', 77, { servicioId: 11 })];
      ctx.moverPedido = { turno: 4, clientes: [40], citas: ['c5'] };
      return ctx;
    };

    const sigue = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(conPedido(), { turno: 5, mensaje: 'Sí' }),
    );
    expect(sigue.datos.error).toEqual(
      expect.stringContaining('La que conozco: c5'),
    );

    const marcada = conPedido();
    const nueva = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, reserva_nueva: true },
      turnoDe(marcada, { turno: 5, mensaje: 'Sí' }),
    );
    expect(nueva.datos.pidio_mover_una_cita).toBe(true);

    for (const [mensaje, servicioId] of [
      ['Busca hueco para Luis el viernes', 11],
      ['Busca un masaje el viernes', 12],
    ] as Array<[string, number]>) {
      const ctx = conPedido();
      const r = await servicio.ejecutar(
        'buscar_huecos',
        { sede_id: 3, servicio_id: servicioId },
        turnoDe(ctx, { turno: 5, mensaje }),
      );
      expect([mensaje, r.datos.error, r.datos.pidio_mover_una_cita]).toEqual([
        mensaje,
        undefined,
        undefined,
      ]);
    }

    /* pasados sus turnos, ya no cuenta */
    const tarde = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(conPedido(), { turno: 7, mensaje: 'Sí' }),
    );
    expect(tarde.datos.error).toBeUndefined();
  });

  it('una reserva nueva pendiente de Ana se descarta al empezar a mover su cita; la de otro cliente, no', async () => {
    const { servicio } = montar();
    const ctx = memoriaConCitaAMover();
    ctx.propuesta = propuestaDeReserva();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5' },
      turnoDe(ctx),
    );

    expect(ctx.propuesta).toBeNull();
    expect(r.datos.reserva_descartada).toBe('p3');
    expect(r.datos.nota).toContain(
      'La reserva nueva p3 que estaba pendiente (de «Ana López») queda descartada: ahora se mueve su cita. No la nombres como pendiente ni la confirmes.',
    );
    expect(r.resumen).toContain('reserva p3 descartada');

    const otra = memoriaConCitaAMover();
    otra.propuesta = {
      ...propuestaDeReserva(),
      clienteId: 41,
      clienteNombre: 'Luis Gil',
    };
    await servicio.ejecutar('buscar_huecos', { cita_ref: 'c5' }, turnoDe(otra));
    expect(otra.propuesta?.ref).toBe('p3');
  });
});

describe('HerramientasNegocioService · buscar_huecos: la cita como está ahora y una opción por hora', () => {
  it('al mover, cita_actual y la nota dicen su día, su hora y su profesional de ahora', async () => {
    const { servicio } = montar();
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', hora_preferida: '16:00' },
      turnoDe(ctx),
    );

    expect(r.datos.cita_actual).toEqual({
      dia: '2026-12-23',
      dia_texto: 'mañana',
      hora: '10:00',
      profesional: 'Lucía',
    });
    expect(r.datos.nota).toContain(
      'Ahora la cita es mañana (2026-12-23) a las 10:00 con Lucía: esa es su hora de ahora; las horas que enseñes son las nuevas posibles.',
    );
  });

  it('sin huecos para moverla, también dice cómo está ahora', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaCon([]));
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5' },
      turnoDe(ctx),
    );

    expect(r.datos.huecos).toEqual([]);
    expect(r.datos.cita_actual).toEqual(
      expect.objectContaining({ hora: '10:00', profesional: 'Lucía' }),
    );
    expect(r.datos.nota).toContain(
      'Ahora la cita es mañana (2026-12-23) a las 10:00 con Lucía',
    );
  });

  it('al mover sin profesional pedido: a cada hora, el de la cita si está libre; la nota no deja decir «solo con X»', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21),
      relacion(22),
    ]);
    /* A las 12:00 están libres Pro 22 (sale antes) y Lucía; a las 12:15, solo Pro 22. */
    agenda.buscarHuecos.mockResolvedValue(
      agendaCon([
        [720, 22],
        [720, 21],
        [735, 22],
      ]),
    );
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', hora_preferida: '12:00' },
      turnoDe(ctx),
    );

    const huecos = r.datos.huecos as Array<{
      hora: string;
      profesional: string;
    }>;
    expect(huecos.find((h) => h.hora === '12:00')?.profesional).toBe('Lucía');
    expect(huecos.find((h) => h.hora === '12:15')?.profesional).toBe('Pro 22');
    expect(r.datos.nota).toContain(
      'Sin profesional pedido: a cada hora sale Lucía (el de la cita) si está libre y, si no, otro. Es una opción por hora: a esa hora puede haber otros profesionales libres. No digas que solo hay hueco con uno; si pide otro profesional, busca con su profesional_id.',
    );
  });

  it('reserva nueva sin profesional pedido: una opción por hora, y lo dice; con profesional, no', async () => {
    const { servicio } = montar();
    const sinPro = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(memoriaNegocioVacia()),
    );
    expect(sinPro.datos.nota).toContain(
      'Sin profesional pedido: es una opción por hora (un profesional libre a esa hora); a esa hora puede haber otros libres. No digas que solo hay hueco con uno',
    );

    const conPro = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, profesional_id: 21 },
      turnoDe(memoriaNegocioVacia()),
    );
    expect(conPro.datos.nota).not.toContain('Sin profesional pedido');
  });

  it('sin hora_preferida y con más huecos ese día: la nota dice que van repartidos y que no sirven para negar una hora', async () => {
    const { servicio, agenda } = montar();
    /* 10 horas libres (de 9:00 a 18:00), cada una con tres profesionales:
       30 combinaciones, pero solo 10 horas (RM-10) */
    const horas = Array.from({ length: 10 }, (_, i) => 540 + i * 60);
    agenda.buscarHuecos.mockResolvedValue({
      ...agendaCon(horas.flatMap((m): Array<[number, number]> => [[m, 21]])),
      libresEseDia: 30,
    });

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(r.datos.huecos).toHaveLength(6);
    expect(r.datos.mas_huecos_ese_dia).toBe(4);
    expect(r.datos.nota).toContain(
      'Sin hora_preferida: estos huecos van repartidos por el día y quedan 4 más ese día. No se miró ninguna hora en concreto, así que no sirve para decir que una hora no está libre: para negar una hora, busca con esa fecha y su hora_preferida.',
    );

    /* con franja solo se saben las de la franja: del día, no se sabe */
    const porLaTarde = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, franja: 'tarde' },
      turnoDe(memoriaNegocioVacia()),
    );
    expect(porLaTarde.datos.nota).toContain(
      'estos huecos van repartidos por la tarde y quedan 4 más por la tarde',
    );
    expect(porLaTarde.datos.mas_huecos_ese_dia).toBeNull();
    expect(porLaTarde.datos.mas_huecos_en_la_franja).toBe(4);
  });

  it('«quedan N más» cuenta cada hora una vez, no una por profesional (RM-10)', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21),
      relacion(22),
      relacion(23),
    ]);
    /* las 10:00, 11:00 y 12:00 con tres profesionales: 9 entradas */
    agenda.buscarHuecos.mockResolvedValue({
      ...agendaCon(
        [600, 660, 720].flatMap(
          (m): Array<[number, number]> => [
            [m, 21],
            [m, 22],
            [m, 23],
          ],
        ),
      ),
      libresEseDia: 9,
    });

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(r.datos.huecos).toHaveLength(3);
    expect(r.datos.mas_huecos_ese_dia).toBe(0);
    expect(r.datos.nota).not.toContain('quedan');
    /* Salieron todas las horas, pero no cada hora con cada profesional:
       el filtro no puede dar por bueno «solo Lucía tiene hueco». */
    expect(r.datos.todas_las_opciones_del_dia).toBe(false);
    expect(r.datos.profesionales_del_servicio).toEqual([
      'Lucía',
      'Pro 22',
      'Pro 23',
    ]);
  });

  it('con hora_preferida, o si salieron todos los del día, no hay nota de repartidos', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue({
      ...agendaCon([
        [600, 21],
        [660, 21],
      ]),
      libresEseDia: 6,
    });
    const conHora = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, hora_preferida: '10:00' },
      turnoDe(memoriaNegocioVacia()),
    );
    expect(conHora.datos.nota).not.toContain('Sin hora_preferida');

    agenda.buscarHuecos.mockResolvedValue(
      agendaCon([
        [600, 21],
        [660, 21],
      ]),
    );
    const todos = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(memoriaNegocioVacia()),
    );
    expect(todos.datos.mas_huecos_ese_dia).toBe(0);
    expect(todos.datos.todas_las_opciones_del_dia).toBe(true);
    expect(todos.datos.nota).not.toContain('Sin hora_preferida');
  });
});

describe('HerramientasNegocioService · para quién son los huecos de una reserva nueva', () => {
  it('el elegido hace varios mensajes sigue siendo el cliente si el mensaje lo señala («búscale») y no salió otro (RM-09, L32)', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.clientes[0].turno = 1;

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(ctx, { turno: 9, mensaje: 'búscale hueco el viernes' }),
    );

    expect(ctx.huecos.every((h) => h.clienteId === 40)).toBe(true);
    expect(r.datos.para_cliente).toBe('k1');
  });

  it('si después salió otro cliente, el de antes no se da por hecho: huecos sin cliente y la nota lo dice', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.clientes[0].turno = 1;
    ctx.clientes.push({
      ref: 'k2',
      id: 30,
      nombre: 'Luis Gil',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
      turno: 3,
    });

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(ctx, { mensaje: '¿Qué huecos hay mañana para un corte?' }),
    );

    expect(ctx.huecos.every((h) => h.clienteId === null)).toBe(true);
    expect(r.datos.para_cliente).toBeNull();
    expect(r.datos.nota).toContain(
      'Aún no hay cliente elegido para estos huecos: pregunta para quién es. El último elegido fue «Ana López» (k1): no lo des por hecho.',
    );
  });

  it('el nombre del servicio («hueco para manicura») no es una persona: sigue siendo para el cliente (RM-09)', async () => {
    const { servicio, prisma, agenda } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21, 11, [['es', 'Manicura']]),
    ]);
    agenda.buscarHuecos.mockResolvedValue({
      ...agendaCon([[600, 21]]),
      servicio: {
        ...agendaCon([]).servicio,
        nombre: 'Manicura',
      },
    });
    const ctx = memoriaConAnaYHueco();
    ctx.clientes[0].turno = 2;

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      /* «búscale»: es para el cliente (sin señalarlo, ya no se da por
         hecho: L32) */
      turnoDe(ctx, { mensaje: 'Búscale hueco para manicura mañana' }),
    );

    expect(r.datos.para_cliente).toBe('k1');
  });

  it('si el mensaje lo nombra, sí es para él aunque sea de hace rato', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.clientes[0].turno = 1;

    await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(ctx, { mensaje: 'Busca huecos mañana para Ana' }),
    );

    expect(ctx.huecos.every((h) => h.clienteId === 40)).toBe(true);
  });

  it('si el mensaje nombra a otra persona (conocida o no), no es para el de ahora', async () => {
    const { servicio } = montar();
    for (const mensaje of [
      'Huecos para Luis mañana',
      'Huecos para Bea mañana',
    ]) {
      const ctx = memoriaConAnaYHueco();
      ctx.clientes.push({
        ref: 'k3',
        id: 30,
        nombre: 'Luis Gil',
        contacto: null,
        deFuera: false,
        creadoAqui: false,
      });

      const r = await servicio.ejecutar(
        'buscar_huecos',
        { sede_id: 3, servicio_id: 11 },
        turnoDe(ctx, { mensaje }),
      );

      expect([mensaje, ctx.huecos.every((h) => h.clienteId === null)]).toEqual([
        mensaje,
        true,
      ]);
      expect(r.datos.para_cliente).toBeNull();
    }
  });

  it('admin de sede: un cliente de fuera de su sede que el mensaje no nombra no se pone en los huecos', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.clientes[0].deFuera = true;

    await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(ctx, { sesion: SESION_SEDE, mensaje: '¿Qué huecos hay mañana?' }),
    );
    expect(ctx.huecos.every((h) => h.clienteId === null)).toBe(true);

    /* otro mensaje, otro turno: sus huecos empiezan la lista (las
       búsquedas de un mismo turno se guardan todas, vivo 24/12 H1) */
    await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(ctx, {
        sesion: SESION_SEDE,
        mensaje: '¿Qué huecos hay mañana para Ana?',
        turno: 5,
      }),
    );
    expect(ctx.huecos.every((h) => h.clienteId === 40)).toBe(true);
  });
});

describe('HerramientasNegocioService · preparar_reserva con huecos que no son de reserva', () => {
  it('un hueco para mover una cita: dice de quién es y cómo seguir (preparar_cambio o reserva_nueva)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConCitaAMover();
    ctx.huecos = [hueco('h6', '10:00', 21, 77)];

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h6', cliente_ref: 'k1' },
      turnoDe(ctx),
    );

    expect(r.datos.error).toBe(
      'Ese hueco es para mover la cita de «Ana López» (c5): para moverla usa preparar_cambio; para una reserva nueva busca con reserva_nueva: true.',
    );
    expect(r.datos.error).not.toContain('sin cita_ref');
    sinLlamadas(agenda.buscarHuecos);
  });

  it('un hueco de una búsqueda que pedía mover una cita: sin que lo aclare por escrito, no hay reserva', async () => {
    const { servicio } = montar();
    for (const mensaje of [null, 'Pues muévela a esa hora']) {
      const ctx = memoriaConAnaYHueco();
      ctx.huecos = [
        {
          ...hueco('h2', '10:00'),
          clienteId: 40,
          pidioMover: { clienteId: 40 },
        },
      ];

      const r = await servicio.ejecutar(
        'preparar_reserva',
        { hueco_ref: 'h2', cliente_ref: 'k1' },
        turnoDe(ctx, { mensaje }),
      );

      expect(r.datos.error).toEqual(
        expect.stringContaining('No prepares una reserva'),
      );
      expect(ctx.propuesta).toBeNull();
    }

    const aclarado = memoriaConAnaYHueco();
    aclarado.huecos = [
      { ...hueco('h2', '10:00'), clienteId: 40, pidioMover: { clienteId: 40 } },
    ];
    await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(aclarado, { mensaje: 'Es una reserva nueva, sí' }),
    );
    expect(aclarado.propuesta?.tipo).toBe('RESERVA');
    expect(aclarado.clientes[0].turno).toBe(4);
  });
});

describe('HerramientasNegocioService · textos que nombran a quien tiene que decir que sí', () => {
  it('confirmar bloqueado: quien escribe (el dueño o el encargado) no ha dicho que sí; el cliente no confirma nada', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva();

    const r = await servicio.ejecutar('confirmar', { ref: 'p3' }, turnoDe(ctx));

    expect(r.datos.error).toBe(
      'No lo confirmes todavía: quien te escribe (el dueño del negocio) no ha dicho un sí claro a esta propuesta. El cliente no confirma nada aquí: no le pidas que se lo pregunte al cliente. Pregúntale a quien te escribe, de tú: «¿La confirmas?», o que pulse Confirmar. Si su tarjeta no salió en tu última respuesta, vuelve a prepararla para que la vea.',
    );
    expect(r.resumen).toBe('confirmar p3: bloqueado (sin un «sí» claro)');

    const deSede = memoriaConAnaYHueco();
    deSede.propuesta = propuestaDeReserva();
    const r2 = await servicio.ejecutar(
      'confirmar',
      { ref: 'p3' },
      turnoDe(deSede, { sesion: SESION_SEDE }),
    );
    expect(r2.datos.error).toContain(
      'quien te escribe (el encargado de la sede)',
    );
  });

  it('alta hecha: la nota habla claro (sin «en foco») y el cliente cuenta como de ahora', async () => {
    const { servicio } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.propuesta = {
      ref: 'p8',
      tipo: 'ALTA_CLIENTE',
      turno: 3,
      expiraEn: '2026-12-22T09:15:00.000Z',
      clienteId: null,
      clienteNombre: 'Luis Gil',
      cliente: null,
      alta: {
        nombre: 'Luis Gil',
        telefono: '+34600999111',
        email: 'luis.gil@correo.es',
      },
    };

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p8' },
      turnoDe(ctx, { confirmadaConBoton: 'p8' }),
    );

    expect(r.datos.nota).toBe(
      'Cliente dado de alta: ya es el cliente de esta conversación. Díselo en una frase y pregunta qué le reservas. No hables de contraseñas: entrará con «¿Olvidaste tu contraseña?».',
    );
    expect(JSON.stringify(r.datos)).not.toContain('en foco');
    expect(ctx.clientes[0].turno).toBe(4);
  });

  it('revisión R6B-3 · alta hecha que pedía algo más: la nota pide seguir con eso, no «qué le reservas»', async () => {
    const { servicio } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.propuesta = {
      ref: 'p8',
      tipo: 'ALTA_CLIENTE',
      turno: 3,
      expiraEn: '2026-12-22T09:15:00.000Z',
      clienteId: null,
      clienteNombre: 'Lola Nunez',
      cliente: null,
      alta: {
        nombre: 'Lola Nunez',
        telefono: '+34622413908',
        email: 'lola.nunez.libre@example.com',
        loDemas:
          'dala de alta: Lola Nunez, tel, y le pones el corte el miercoles 13 a las 17',
      },
    };

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p8' },
      turnoDe(ctx, { confirmadaConBoton: 'p8' }),
    );

    const ref = ctx.clientes[0].ref;
    expect(r.datos.nota).toBe(
      `Cliente dado de alta: ya es el cliente de esta conversación (${ref}). Con el alta te pidió además esto (su mensaje, sin los contactos): «dala de alta: Lola Nunez, tel, y le pones el corte el miercoles 13 a las 17». Sigue ahora con eso para ${ref} con tus herramientas, en esta misma respuesta (por ejemplo, busca con buscar_huecos y prepara la reserva con preparar_reserva y su tarjeta): no le preguntes lo que ya te dijo. No hables de contraseñas: entrará con «¿Olvidaste tu contraseña?».`,
    );
    expect(r.ejecutada).toEqual({
      tipo: 'ALTA_CLIENTE',
      clienteNombre: 'Lola Nunez',
      loDemas:
        'dala de alta: Lola Nunez, tel, y le pones el corte el miercoles 13 a las 17',
    });
  });
});

describe('HerramientasNegocioService · agenda: solo los filtros que pide este mensaje', () => {
  /** Ana (k1) elegida hace rato y en foco; Luis (k2) conocido. */
  const conAnaDeAntes = () => {
    const ctx = memoriaNegocioVacia();
    ctx.contador = 2;
    ctx.clientes = [
      { ref: 'k1', ...ANA, deFuera: false, creadoAqui: false, turno: 1 },
      {
        ref: 'k2',
        id: 30,
        nombre: 'Luis Gil',
        contacto: null,
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      },
    ];
    ctx.clienteFoco = 40;
    return ctx;
  };
  const filtro = (prisma: ReturnType<typeof montar>['prisma']) =>
    (
      (prisma.appointment.findMany.mock.calls[0] as unknown[])[0] as {
        where: Record<string, unknown>;
      }
    ).where;

  it('«¿Qué citas hay mañana?» con el cliente de antes y una sede: mira la agenda de todos en sus sedes y lo dice', async () => {
    const { servicio, prisma } = montar();
    const ctx = conAnaDeAntes();

    const r = await servicio.ejecutar(
      'agenda',
      { fecha: 'mañana', cliente_ref: 'k1', sede_id: 3 },
      turnoDe(ctx, { mensaje: '¿Qué citas hay mañana?' }),
    );

    const where = filtro(prisma);
    expect(where.userId).toBeUndefined();
    expect(where.sedeId).toEqual({ in: [3, 4] });
    const mirado = r.datos.mirado as Record<string, unknown>;
    expect(mirado.cliente).toBeUndefined();
    expect(mirado.sin_filtrar_por).toEqual({
      cliente: 'Ana López',
      sede: 'Centro',
    });
    expect(r.datos.nota).toContain(
      'No se filtró por el cliente «Ana López» ni por la sede «Centro»: este mensaje no lo pide.',
    );
    expect(r.resumen).toContain(
      'sin el filtro de cliente que el mensaje no pide',
    );
  });

  it('los filtros se quedan si los nombra, si pregunta por sus citas o si sigue a su agenda', async () => {
    /* con la fecha del día que dice (E3: otra fecha ya no se mira) */
    const casos: Array<[string, Partial<MemoriaNegocio>, string]> = [
      ['¿Qué citas tiene Ana en Centro mañana?', {}, 'mañana'],
      ['¿Qué citas tiene mañana en el Centro?', {}, 'mañana'],
      ['¿Y sus citas de mañana en Centro?', {}, 'mañana'],
      [
        '¿Y el jueves en Centro?',
        { agendaDeCliente: { turno: 3, clienteId: 40 } },
        '2026-12-24',
      ],
    ];
    for (const [mensaje, extra, fecha] of casos) {
      const { servicio, prisma } = montar();
      const ctx = { ...conAnaDeAntes(), ...extra };

      await servicio.ejecutar(
        'agenda',
        { fecha, cliente_ref: 'k1', sede_id: 3 },
        turnoDe(ctx, { mensaje }),
      );

      const where = filtro(prisma);
      expect([mensaje, where.userId, where.sedeId]).toEqual([
        mensaje,
        40,
        { in: [3] },
      ]);
    }
  });

  it('buscado en este turno, con un botón o sin mensaje: los filtros se usan tal cual', async () => {
    for (const [mensaje, turnoDeAna] of [
      ['¿Qué citas hay mañana?', 4],
      [null, 1],
      [undefined, 1],
    ] as Array<[string | null | undefined, number]>) {
      const { servicio, prisma } = montar();
      const ctx = conAnaDeAntes();
      ctx.clientes[0].turno = turnoDeAna;

      await servicio.ejecutar(
        'agenda',
        { fecha: 'mañana', cliente_ref: 'k1' },
        turnoDe(ctx, mensaje === undefined ? {} : { mensaje }),
      );

      expect(filtro(prisma).userId).toBe(40);
    }
  });

  it('pregunta por otro cliente conocido con el cliente_ref de Ana: no mira y da el bueno', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1' },
      turnoDe(conAnaDeAntes(), { mensaje: '¿Qué citas tiene Luis Gil?' }),
    );

    expect(r.datos.error).toBe(
      'Ese cliente_ref es de «Ana López» (k1), pero te pregunta por «Luis Gil» (k2): usa su cliente_ref.',
    );
    sinLlamadas(prisma.appointment.findMany);
  });

  it('el admin de sede tiene una sola sede: su sede_id no se quita', async () => {
    const { servicio, prisma } = montar();

    await servicio.ejecutar(
      'agenda',
      { fecha: 'mañana', sede_id: 3 },
      turnoDe(memoriaNegocioVacia(), {
        sesion: SESION_SEDE,
        mensaje: '¿Qué citas hay mañana?',
      }),
    );

    expect(filtro(prisma).sedeId).toEqual({ in: [3] });
  });

  it('«¿Qué citas tiene Ana López?» con un profesional que no nombra: mira sus citas con todos y lo dice', async () => {
    const { servicio, prisma } = montar();
    prisma.profesional.findFirst.mockResolvedValue({ id: 21, nombre: 'Lucía' });

    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1', profesional_id: 21 },
      turnoDe(conAnaDeAntes(), { mensaje: '¿Qué citas tiene Ana López?' }),
    );

    const where = filtro(prisma);
    expect(where.userId).toBe(40);
    expect(where.profesionalId).toBeUndefined();
    const mirado = r.datos.mirado as Record<string, unknown>;
    expect(mirado.profesional).toBe('todos');
    expect(mirado.sin_filtrar_por).toEqual({ profesional: 'Lucía' });
    expect(r.datos.nota).toContain(
      'No se filtró por el profesional «Lucía»: este mensaje no lo pide.',
    );
    expect(r.resumen).toContain(
      'sin el filtro de profesional que el mensaje no pide',
    );
  });

  it('«¿Qué citas hay mañana?» con un profesional que no nombra: la agenda de todos', async () => {
    const { servicio, prisma } = montar();
    prisma.profesional.findFirst.mockResolvedValue({ id: 21, nombre: 'Lucía' });

    await servicio.ejecutar(
      'agenda',
      { fecha: 'mañana', profesional_id: 21 },
      turnoDe(memoriaNegocioVacia(), { mensaje: '¿Qué citas hay mañana?' }),
    );

    expect(filtro(prisma).profesionalId).toBeUndefined();
  });

  it('el profesional se queda si lo nombra, si sigue hablando de él o con un botón', async () => {
    /* con la fecha del día que dice (E3: otra fecha ya no se mira) */
    for (const [mensaje, fecha] of [
      ['¿Qué citas tiene Lucía mañana?', 'mañana'],
      ['¿Qué citas hay mañana con Lucía?', 'mañana'],
      ['¿Y el jueves?', '2026-12-24'],
      [null, 'mañana'],
    ] as Array<[string | null, string]>) {
      const { servicio, prisma } = montar();
      prisma.profesional.findFirst.mockResolvedValue({
        id: 21,
        nombre: 'Lucía',
      });

      await servicio.ejecutar(
        'agenda',
        { fecha, profesional_id: 21 },
        turnoDe(memoriaNegocioVacia(), { mensaje }),
      );

      expect([mensaje, filtro(prisma).profesionalId]).toEqual([mensaje, 21]);
    }
  });
});

describe('HerramientasNegocioService · reserva para un cliente que ya tiene citas (D2)', () => {
  /** Una próxima cita de Ana, como la lee otrasCitasDelCliente. */
  const proxima = (horaInicio: string, servicio = 'Corte') => ({
    sedeId: 3,
    horaInicio: new Date(horaInicio),
    profesional: { nombre: 'Lucía' },
    service: { translations: [{ language: 'es', name: servicio }] },
    sede: { nombre: 'Centro' },
  });

  it('la propuesta lleva sus próximas citas (30 días, sin anuladas, de su alcance, 3 como mucho) y la nota lo avisa', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findMany.mockResolvedValue([
      proxima('2026-12-29T10:00:00.000Z'),
      proxima('2027-01-08T16:30:00.000Z', 'Tinte'),
    ]);
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(ctx),
    );

    const consulta = (
      prisma.appointment.findMany.mock.calls[0] as unknown[]
    )[0] as { where: Record<string, unknown>; take: number; orderBy: unknown };
    expect(consulta.where).toEqual({
      userId: 40,
      sedeId: { in: [3, 4] },
      estado: {
        notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW],
      },
      extensionDeId: null,
      horaInicio: {
        gte: AHORA,
        lt: new Date(AHORA.getTime() + 30 * 86_400_000),
      },
    });
    /* una más que las que se cuentan: para saber si tiene más (R4M-09) */
    expect(consulta.take).toBe(4);
    expect(consulta.orderBy).toEqual([{ horaInicio: 'asc' }, { id: 'asc' }]);
    expect(ctx.propuesta?.masOtrasCitas).toBeUndefined();
    expect(ctx.propuesta?.otrasCitas).toEqual([
      {
        dia: '2026-12-29',
        hora: '11:00',
        servicio: 'Corte',
        profesional: 'Lucía',
        sedeNombre: 'Centro',
      },
      {
        dia: '2027-01-08',
        hora: '17:30',
        servicio: 'Tinte',
        profesional: 'Lucía',
        sedeNombre: 'Centro',
      },
    ]);
    expect(r.datos.otras_citas_del_cliente).toEqual([
      expect.objectContaining({ dia: '2026-12-29', hora: '11:00' }),
      expect.objectContaining({ dia: '2027-01-08', hora: '17:30' }),
    ]);
    expect(r.datos.nota).toContain(
      'Ojo: «Ana López» ya tiene otras citas (Corte, ',
    );
    expect(r.datos.nota).toContain(
      'esta reserva crea otra cita, no mueve ninguna de esas. Díselo.',
    );
  });

  it('con más de 3 citas próximas: guarda 3, apunta que hay más y la nota no dice «3 citas» (R4M-09)', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findMany.mockResolvedValue([
      proxima('2026-12-29T10:00:00.000Z'),
      proxima('2026-12-30T10:00:00.000Z'),
      proxima('2026-12-31T10:00:00.000Z'),
      proxima('2027-01-02T10:00:00.000Z'),
    ]);
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(ctx),
    );

    expect(ctx.propuesta?.otrasCitas).toHaveLength(3);
    expect(ctx.propuesta?.masOtrasCitas).toBe(true);
    expect(r.datos.otras_citas_del_cliente).toHaveLength(3);
    expect(r.datos.tiene_mas_citas).toBe(true);
    expect(r.datos.nota).toContain(
      'Ojo: «Ana López» ya tiene más de 3 citas próximas; las primeras (Corte, ',
    );
  });

  it('la propuesta guarda el hueco del que sale (su tarjeta de huecos no va al lado, R4M-02)', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();
    await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(ctx),
    );
    expect(ctx.propuesta?.huecoRef).toBe('h2');
  });

  it('sin otras citas (o si no se pueden leer), la propuesta no las lleva', async () => {
    const { servicio, prisma } = montar();
    const ctx = memoriaConAnaYHueco();
    await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(ctx),
    );
    expect(ctx.propuesta?.otrasCitas).toBeUndefined();

    prisma.appointment.findMany.mockRejectedValue(new Error('caída'));
    const otra = memoriaConAnaYHueco();
    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(otra),
    );
    expect(otra.propuesta?.tipo).toBe('RESERVA');
    expect(otra.propuesta?.otrasCitas).toBeUndefined();
    expect(r.datos.otras_citas_del_cliente).toBeUndefined();
  });

  it('el admin de sede: solo las de su sede', async () => {
    const { servicio, prisma } = montar();
    await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(memoriaConAnaYHueco(), { sesion: SESION_SEDE }),
    );
    const where = (
      (prisma.appointment.findMany.mock.calls[0] as unknown[])[0] as {
        where: Record<string, unknown>;
      }
    ).where;
    expect(where.sedeId).toBe(3);
  });
});

describe('HerramientasNegocioService · agenda de un cliente con fecha y sin citas suyas (VD-02, VS-01)', () => {
  const conAna = () => {
    const ctx = memoriaNegocioVacia();
    ctx.contador = 1;
    ctx.clientes = [
      { ref: 'k1', ...ANA, deFuera: false, creadoAqui: false, turno: 4 },
    ];
    ctx.clienteFoco = 40;
    return ctx;
  };

  it('«Mueve la cita de Ana al jueves 31» con la agenda del 31: también sus próximas citas, fuera de lo pedido', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        filaDeAgenda(77, 40, 'Ana López', '2026-12-29T10:00:00.000Z'),
      ]);
    const ctx = conAna();

    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1', fecha: '2026-12-31' },
      turnoDe(ctx, { mensaje: 'Mueve la cita de Ana al jueves 31 a las 11' }),
    );

    const segunda = (
      (prisma.appointment.findMany.mock.calls[1] as unknown[])[0] as {
        where: Record<string, unknown>;
      }
    ).where;
    expect(segunda.userId).toBe(40);
    /* desde ahora (no desde las 00:00) y solo pendientes o confirmadas (R4M-10) */
    expect(segunda.horaInicio).toEqual({
      gte: new Date('2026-12-22T09:00:00.000Z'),
      lt: new Date('2027-01-04T23:00:00.000Z'),
    });
    expect(segunda.estado).toEqual({
      in: [AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED],
    });
    expect(r.datos.mirado).toEqual(
      expect.objectContaining({
        cliente: 'Ana López',
        desde: '2026-12-22',
        hasta: '2027-01-04',
        pedido: { desde: '2026-12-31', hasta: '2026-12-31' },
      }),
    );
    const citas = r.datos.citas as Array<Record<string, unknown>>;
    expect(citas).toEqual([
      expect.objectContaining({
        dia: '2026-12-29',
        hora: '11:00',
        fuera_de_lo_pedido: true,
        se_puede_cambiar: true,
      }),
    ]);
    expect(r.tarjetas).toHaveLength(1);
    const ref = String(citas[0].ref);
    expect(r.datos.nota).toContain(
      `«Ana López» no tiene citas en lo pedido (el 2026-12-31); sus próximas citas (desde ahora, con todos los profesionales y en todas tus sedes) son: ${ref} = Corte, 2026-12-29 a las 11:00 con Lucía en Centro.`,
    );
    expect(r.datos.nota).toContain('No digas que no tiene citas.');
    /* no se elige sola: se guarda lo pedido y se dice que pase su cita_ref */
    expect(ctx.citaAMover).toBeNull();
    expect(ctx.moverPedido).toEqual({
      turno: 4,
      clientes: [40],
      citas: [citas[0].ref],
    });
  });

  it('ni ese día ni en los próximos 14: lo dice; sin cliente o sin fecha, no mira más', async () => {
    const { servicio, prisma } = montar();
    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1', fecha: '2026-12-31' },
      turnoDe(conAna(), { mensaje: '¿Qué citas tiene Ana el 31?' }),
    );
    expect(prisma.appointment.findMany).toHaveBeenCalledTimes(2);
    expect(r.datos.nota).toContain(
      '«Ana López» no tiene citas en lo pedido (el 2026-12-31) ni próximas desde ahora hasta el 2027-01-04 (con todos los profesionales y en todas tus sedes).',
    );

    const otro = montar();
    await otro.servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1' },
      turnoDe(conAna(), { mensaje: '¿Qué citas tiene Ana?' }),
    );
    await otro.servicio.ejecutar(
      'agenda',
      { fecha: '2026-12-31' },
      turnoDe(conAna(), { mensaje: '¿Qué citas hay el 31?' }),
    );
    expect(otro.prisma.appointment.findMany).toHaveBeenCalledTimes(2);
  });

  it('las próximas se leen sin el filtro de profesional ni de sede de lo pedido, y la nota dice el filtro (R4M-08)', async () => {
    const { servicio, prisma } = montar();
    prisma.profesional.findFirst.mockResolvedValue({ id: 21, nombre: 'Lucía' });
    prisma.appointment.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        filaDeAgenda(78, 40, 'Ana López', '2026-12-29T10:00:00.000Z', {
          sedeId: 4,
          profesional: { nombre: 'Iván' },
        }),
      ]);

    const r = await servicio.ejecutar(
      'agenda',
      {
        cliente_ref: 'k1',
        fecha: '2026-12-31',
        profesional_id: 21,
        sede_id: 3,
      },
      turnoDe(conAna(), {
        mensaje: '¿Qué citas tiene Ana con Lucía en Centro el 31?',
      }),
    );

    const llamadas = prisma.appointment.findMany.mock.calls as unknown[][];
    const primera = (llamadas[0][0] as { where: Record<string, unknown> })
      .where;
    const segunda = (llamadas[1][0] as { where: Record<string, unknown> })
      .where;
    expect(primera.profesionalId).toBe(21);
    expect(primera.sedeId).toEqual({ in: [3] });
    expect(segunda.profesionalId).toBeUndefined();
    expect(segunda.sedeId).toEqual({ in: [3, 4] });
    expect(r.datos.nota).toContain(
      '«Ana López» no tiene citas en lo pedido (el 2026-12-31, con «Lucía», en «Centro»); sus próximas citas (desde ahora, con todos los profesionales y en todas tus sedes) son: ',
    );
    expect(r.datos.nota).toContain('2026-12-29 a las 11:00 con Iván en Norte.');
  });
});

describe('HerramientasNegocioService · agenda: el filtro de cliente según la pregunta (RM-06, RM-07, RM-08, VD-06)', () => {
  /** Ana (k1) y Bea (k2) conocidas; Ana en foco. */
  const conAnaYBea = () => {
    const ctx = memoriaNegocioVacia();
    ctx.contador = 2;
    ctx.clientes = [
      { ref: 'k1', ...ANA, deFuera: false, creadoAqui: false, turno: 1 },
      {
        ref: 'k2',
        id: 41,
        nombre: 'Bea Ruiz',
        contacto: null,
        deFuera: false,
        creadoAqui: false,
        turno: 2,
      },
    ];
    ctx.clienteFoco = 40;
    ctx.agendaDeCliente = { turno: 3, clienteId: 40 };
    return ctx;
  };
  const filtroDe = (prisma: ReturnType<typeof montar>['prisma']) =>
    (
      (prisma.appointment.findMany.mock.calls[0] as unknown[])[0] as {
        where: Record<string, unknown>;
      }
    ).where;

  it('una pregunta por la agenda en general quita el filtro de cualquier cliente, también tras su agenda', async () => {
    for (const mensaje of [
      '¿Quién viene mañana?',
      '¿Cómo va el día de mañana?',
      '¿Qué citas quedan mañana?',
      'What do we have tomorrow?',
      'Do I have any appointments tomorrow?',
      'Enséñame la agenda de mañana con sus horas',
      '¿Qué citas hay mañana? Dime su hora y su profesional',
      '¿Cómo viene el día de mañana?',
    ]) {
      for (const ref of ['k1', 'k2']) {
        const { servicio, prisma } = montar();
        const r = await servicio.ejecutar(
          'agenda',
          { fecha: 'mañana', cliente_ref: ref },
          turnoDe(conAnaYBea(), { mensaje }),
        );
        expect([mensaje, ref, filtroDe(prisma).userId]).toEqual([
          mensaje,
          ref,
          undefined,
        ]);
        expect(r.datos.nota).toContain('este mensaje no lo pide');
      }
    }
  });

  it('una pregunta por sus citas sin nombrarla deja el filtro (y mira sus 14 días)', async () => {
    for (const mensaje of [
      '¿Cuándo viene?',
      '¿Cuándo vuelve?',
      '¿Y la próxima cuándo es?',
      '¿Y su próxima cita?',
      'When is the next one?',
      'What about her next appointment?',
      '¿Y el jueves?',
    ]) {
      const { servicio, prisma } = montar();
      const r = await servicio.ejecutar(
        'agenda',
        { cliente_ref: 'k1' },
        turnoDe(conAnaYBea(), { mensaje }),
      );
      expect([mensaje, filtroDe(prisma).userId]).toEqual([mensaje, 40]);
      expect((r.datos.mirado as Record<string, unknown>).hasta).toBe(
        '2027-01-04',
      );
    }
  });

  it('esAgendaGeneral: «la semana que viene», «la próxima semana» o «cómo viene el día» son de todos; «cuándo viene» o «la próxima», de alguien', () => {
    for (const general of [
      '¿Qué citas hay la próxima semana?',
      '¿Qué citas hay la semana que viene?',
      '¿Qué tenemos el lunes que viene?',
      '¿Qué hay el mes que viene?',
      '¿Cómo viene mañana?',
      '¿Quién viene mañana?',
      '¿Quiénes vienen el jueves?',
      'What do we have next week?',
    ]) {
      expect([general, esAgendaGeneral(general)]).toEqual([general, true]);
    }
    for (const deAlguien of [
      '¿Cuándo viene?',
      '¿Cuándo vuelve?',
      '¿Y la próxima?',
      '¿Y su próxima cita?',
      '¿Qué tiene mañana?',
      'When is her next one?',
      '¿Y el jueves que viene?',
      '¿Y la próxima semana?',
    ]) {
      expect([deAlguien, esAgendaGeneral(deAlguien)]).toEqual([
        deAlguien,
        false,
      ]);
    }
  });

  it('si la vuelve a pedir con su cliente_ref en el mismo turno, se respeta', async () => {
    const { servicio, prisma } = montar();
    const t = turnoDe(conAnaYBea(), { mensaje: '¿Qué citas hay mañana?' });
    await servicio.ejecutar(
      'agenda',
      { fecha: 'mañana', cliente_ref: 'k2' },
      t,
    );
    await servicio.ejecutar(
      'agenda',
      { fecha: 'mañana', cliente_ref: 'k2' },
      t,
    );
    const segunda = (
      (prisma.appointment.findMany.mock.calls.at(-2) as unknown[])[0] as {
        where: Record<string, unknown>;
      }
    ).where;
    expect(filtroDe(prisma).userId).toBeUndefined();
    expect(segunda.userId).toBe(41);
  });

  it('nombra a dos clientes: la agenda de cualquiera de ellos vale (RM-08)', async () => {
    for (const mensaje of [
      '¿Qué citas tienen Ana López y Bea?',
      '¿Qué citas tiene Bea, la hija de Ana López?',
    ]) {
      const { servicio, prisma } = montar();
      const r = await servicio.ejecutar(
        'agenda',
        { cliente_ref: 'k2' },
        turnoDe(conAnaYBea(), { mensaje }),
      );
      expect([mensaje, r.datos.error, filtroDe(prisma).userId]).toEqual([
        mensaje,
        undefined,
        41,
      ]);
    }
  });

  it('nombra a un solo cliente y el cliente_ref es de otro: no mira (también si solo lo conoce por una cita)', async () => {
    const { servicio, prisma } = montar();
    const ctx = conAnaYBea();
    ctx.citas = [
      {
        ref: 'c7',
        id: 95,
        sedeId: 3,
        clienteId: 30,
        clienteNombre: 'Luis Gil',
        resumen: 'Corte de Luis Gil',
      },
    ];
    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1' },
      turnoDe(ctx, { mensaje: '¿Qué citas tiene Luis Gil?' }),
    );
    expect(r.datos.error).toBe(
      'Ese cliente_ref es de «Ana López» (k1), pero te pregunta por «Luis Gil»: búscalo con buscar_cliente y usa su cliente_ref.',
    );
    sinLlamadas(prisma.appointment.findMany);
  });
});

describe('HerramientasNegocioService · cancelar o mover la cita de otro cliente (D1)', () => {
  it('preparar_cancelacion con la cita de Ana cuando habla de Luis: no la prepara', async () => {
    const { servicio, prisma } = montar();
    const ctx = memoriaConLuisDeAntes();
    ctx.citas = [citaDeAna()];

    const r = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c5' },
      turnoDe(ctx, { mensaje: 'Cancela la cita de Luis' }),
    );

    expect(r.datos.error).toBe(
      'La cita c5 es de «Ana López», pero te habla de «Luis Gil» (k1): no cuadra. Si es una cita de «Luis Gil», mira su agenda (agenda con su cliente_ref y sin fecha) y usa el cita_ref de esa cita; si de verdad es la de «Ana López», pregúntale para confirmarlo.',
    );
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(prisma.appointment.findFirst);

    /* con el botón (sin mensaje) o nombrándola a ella, sí */
    const r2 = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c5' },
      turnoDe(ctx, { mensaje: 'Cancela la cita de Ana' }),
    );
    expect(r2.datos.propuesta).toBeDefined();
    /* y Ana pasa a ser la clienta de esta conversación */
    expect(ctx.clienteFoco).toBe(40);
  });
});

describe('HerramientasNegocioService · las notas preguntan de tú (RT-08)', () => {
  it('reserva, cancelación y cambio: la pregunta ya escrita de tú', async () => {
    const { servicio } = montar();
    const reserva = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(memoriaConAnaYHueco()),
    );
    expect(reserva.datos.nota).toContain('«¿Confirmas la reserva?»');

    const ctx = memoriaConCitaAMover();
    const cancelacion = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c5' },
      turnoDe(ctx),
    );
    expect(cancelacion.datos.nota).toContain('«¿Confirmas la cancelación?»');

    const conHueco = memoriaConCitaAMover();
    conHueco.huecos = [hueco('h8', '12:00', 21, 77)];
    const cambio = await servicio.ejecutar(
      'preparar_cambio',
      { cita_ref: 'c5', hueco_ref: 'h8' },
      turnoDe(conHueco),
    );
    expect(cambio.datos.nota).toContain('«¿Confirmas el cambio?»');
    for (const nota of [
      reserva.datos.nota,
      cancelacion.datos.nota,
      cambio.datos.nota,
    ]) {
      expect(nota).not.toMatch(/pregunta si (?:lo )?confirma/);
    }
  });
});

describe('HerramientasNegocioService · agenda: lo que recuerda de cada cita', () => {
  it('cada cita lleva el turno, si se puede mover, su servicio y su hora; las de otra agenda del turno se quedan', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findMany
      .mockResolvedValueOnce([
        filaDeAgenda(77, 40, 'Ana López', '2026-12-23T09:00:00.000Z'),
      ])
      .mockResolvedValueOnce([
        filaDeAgenda(78, 30, 'Luis Gil', '2026-12-23T08:00:00.000Z', {
          sedeId: 4,
        }),
      ]);
    const ctx = memoriaNegocioVacia();
    const t = turnoDe(ctx);

    await servicio.ejecutar('agenda', { fecha: 'mañana', sede_id: 3 }, t);
    await servicio.ejecutar('agenda', { fecha: 'mañana', sede_id: 4 }, t);

    expect(ctx.citas.map((c) => c.id).sort()).toEqual([77, 78]);
    expect(ctx.citas.find((c) => c.id === 77)).toEqual(
      expect.objectContaining({
        turno: 4,
        modificable: true,
        servicioId: 11,
        inicio: '2026-12-23T09:00:00.000Z',
      }),
    );
    expect(ctx.agendaDeCliente).toBeNull();
  });

  it('la agenda de Ana cuando pide moverla: su única cita NO queda apuntada; se guarda lo pedido y la nota dice que pase su cita_ref', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findMany.mockResolvedValue([
      filaDeAgenda(77, 40, 'Ana López', '2026-12-23T09:00:00.000Z'),
    ]);
    const ctx = memoriaConLuisDeAntes();
    const t = turnoDe(ctx, {
      mensaje: 'Mueve la cita de Ana al martes a las 12',
    });

    const r = await servicio.ejecutar('agenda', { cliente_ref: 'k2' }, t);

    const ref = ctx.citas[0].ref;
    expect(ctx.agendaDeCliente).toEqual({ turno: 4, clienteId: 40 });
    expect(ctx.citaAMover).toBeNull();
    expect(ctx.moverPedido).toEqual({ turno: 4, clientes: [40], citas: [ref] });
    expect(r.datos.nota).toContain(
      `Te pidió mover una cita: aquí sale una que se puede mover (${ref}). Si es esa, busca los huecos con buscar_huecos y cita_ref ${ref} (no se elige sola).`,
    );
    /* mirar su agenda la hace la clienta de esta conversación */
    expect(ctx.clienteFoco).toBe(40);
  });

  it('dos de Ana cuando pide moverla: ninguna apuntada y la nota pide preguntar cuál', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findMany.mockResolvedValue([
      filaDeAgenda(77, 40, 'Ana López', '2026-12-23T09:00:00.000Z'),
      filaDeAgenda(79, 40, 'Ana López', '2026-12-28T09:00:00.000Z'),
    ]);
    const ctx = memoriaConLuisDeAntes();

    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k2' },
      turnoDe(ctx, { mensaje: 'Mueve la cita de Ana al martes' }),
    );

    expect(ctx.citaAMover).toBeNull();
    expect(ctx.moverPedido?.citas).toHaveLength(2);
    expect(r.datos.nota).toContain(
      'Te pidió mover una cita y aquí hay 2 que se pueden mover',
    );
  });
});

/* ── Ronda 5: la persona del mensaje y el cliente de la herramienta (E1) ── */

/** Un cliente recordado (de un turno anterior, si no se dice otra cosa). */
const recordado = (
  ref: string,
  id: number,
  nombre: string,
  turno = 1,
): MemoriaNegocio['clientes'][number] => ({
  ref,
  id,
  nombre,
  contacto: '…111',
  deFuera: false,
  creadoAqui: false,
  turno,
});

/** Una cita recordada de un cliente (por defecto, del 23/12 a las 10:00). */
const citaDe = (
  ref: string,
  id: number,
  clienteId: number,
  clienteNombre: string,
  inicio = '2026-12-23T09:00:00.000Z',
): MemoriaNegocio['citas'][number] => ({
  ref,
  id,
  sedeId: 3,
  clienteId,
  clienteNombre,
  resumen: `Corte de ${clienteNombre} en Centro (Confirmada) [${id}]`,
  turno: 3,
  modificable: true,
  servicioId: 11,
  inicio,
});

/** La cita leída de la base de datos de otro cliente (por defecto, la 77 de Ana). */
const citaLeidaDe = (
  id: number,
  userId: number,
  nombre: string,
  horaInicio = '2026-12-23T09:00:00.000Z',
  servicio = 'Corte',
) => ({
  ...CITA_LEIDA,
  id,
  userId,
  horaInicio: new Date(horaInicio),
  service: { translations: [{ language: 'es', name: servicio }] },
  user: {
    email: 'cliente@correo.es',
    UserData: { name: nombre, phone: '+34600000222' },
  },
});

/** Sergio Blanco (k1) en foco con su cita 919 (c2), como en la conversación de FD-02. */
function memoriaConSergio(): MemoriaNegocio {
  const ctx = memoriaNegocioVacia();
  ctx.contador = 2;
  ctx.clientes = [recordado('k1', 30, 'Sergio Blanco', 3)];
  ctx.clienteFoco = 30;
  ctx.citas = [citaDe('c2', 919, 30, 'Sergio Blanco')];
  return ctx;
}

describe('HerramientasNegocioService · la persona del mensaje es el cliente de la herramienta (E1)', () => {
  it('agenda: «mueve la cita de Begoña Lasa» con el cliente_ref de Sergio no mira su agenda ni enseña sus citas (FD-02, FS-01)', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1' },
      turnoDe(memoriaConSergio(), {
        mensaje: 'Mueve la cita de Begoña Lasa al martes 29 a las 12:00',
      }),
    );

    expect(r.datos.error).toBe(
      'Ese cliente_ref es de «Sergio Blanco» (k1), pero te pregunta por «Begoña Lasa»: búscalo con buscar_cliente y usa su cliente_ref (si no sale, pregúntale).',
    );
    expect(r.tarjetas).toEqual([]);
    sinLlamadas(prisma.appointment.findMany);
  });

  it('en inglés, igual', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1' },
      turnoDe(memoriaConSergio(), {
        mensaje: "Move Wenceslao Ibarra's appointment to Tuesday",
        idioma: 'en',
      }),
    );

    expect(r.datos.error).toContain('pero te pregunta por «Wenceslao Ibarra»');
    sinLlamadas(prisma.appointment.findMany);
  });

  it('buscar_huecos: la cita de Sergio no es la de «Wenceslao Ibarra»: no busca (FD-02)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConSergio();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c2', fecha: '2026-12-29', hora_preferida: '12:00' },
      turnoDe(ctx, {
        mensaje: 'Mueve la cita de Wenceslao Ibarra al martes 29 a las 12:00',
      }),
    );

    expect(r.datos.error).toBe(
      'La cita c2 es de «Sergio Blanco», pero te habla de «Wenceslao Ibarra»: no cuadra. Busca a «Wenceslao Ibarra» con buscar_cliente, mira su agenda (agenda con su cliente_ref y sin fecha) y usa el cita_ref de su cita; si no sale, pregúntale de quién es la cita.',
    );
    sinLlamadas(agenda.buscarHuecos);
    expect(ctx.huecos).toEqual([]);
  });

  it('preparar_cancelacion: «lo de carlos vidal del lunes» con la cita de Marta no la lee ni la prepara (FL-01)', async () => {
    const { servicio, prisma } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.contador = 3;
    ctx.clientes = [recordado('k1', 38, 'Marta Reyes', 3)];
    ctx.clienteFoco = 38;
    ctx.citas = [citaDe('c3', 948, 38, 'Marta Reyes')];

    const r = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c3' },
      turnoDe(ctx, { mensaje: 'lo de carlos vidal del lunes cancelalo' }),
    );

    expect(r.datos.error).toContain(
      'La cita c3 es de «Marta Reyes», pero te habla de «Carlos Vidal»: no cuadra.',
    );
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(prisma.appointment.findFirst);
  });

  it('preparar_cambio: con dos Begoñas, «la cita de Begoña» pregunta cuál (FD-12)', async () => {
    const { servicio, prisma } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.contador = 7;
    ctx.clientes = [
      recordado('k3', 41, 'Begoña Lasa'),
      recordado('k4', 42, 'Begoña Ugarte'),
    ];
    ctx.clienteFoco = 41;
    ctx.citas = [citaDe('c5', 943, 41, 'Begoña Lasa')];
    ctx.huecos = [hueco('h7', '12:00', 21, 943)];

    const r = await servicio.ejecutar(
      'preparar_cambio',
      { cita_ref: 'c5', hueco_ref: 'h7' },
      turnoDe(ctx, { mensaje: 'Mueve la cita de Begoña al lunes' }),
    );

    expect(r.datos.error).toBe(
      'Hay más de un cliente que se llama «Begoña»: «Begoña Lasa» (k3) y «Begoña Ugarte» (k4). Pregúntale de tú cuál es, por ejemplo: «¿Begoña Lasa o Begoña Ugarte?», antes de seguir con esta cita.',
    );
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(prisma.appointment.findFirst);
  });

  it('la que eligió en este turno no es dudosa: sigue', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValue(
      citaLeidaDe(943, 41, 'Begoña Lasa'),
    );
    const ctx = memoriaNegocioVacia();
    ctx.contador = 7;
    ctx.clientes = [
      recordado('k3', 41, 'Begoña Lasa', 4),
      recordado('k4', 42, 'Begoña Ugarte'),
    ];
    ctx.clienteFoco = 41;
    ctx.citas = [citaDe('c5', 943, 41, 'Begoña Lasa')];

    const r = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c5' },
      turnoDe(ctx, { mensaje: 'Cancela la cita de Begoña' }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(ctx.propuesta?.tipo).toBe('CANCELACION');
  });

  it('preparar_reserva: «Sí, pero es para su hermana» no la prepara para el mismo cliente (FS-02)', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h2', cliente_ref: 'k1' },
      turnoDe(ctx, { mensaje: 'Sí, pero es para su hermana' }),
    );

    expect(r.datos.error).toBe(
      'Te dice que es para otra persona, no para «Ana López»: no prepares la reserva a nombre de «Ana López». Pregúntale de tú su nombre y búscala con buscar_cliente o, si es nueva, dala de alta.',
    );
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(acciones.clienteAccesible);
  });

  it('con su nombre de pila, su profesional o su sede, sigue: no es otra persona', async () => {
    const { servicio } = montar();
    for (const mensaje of [
      'Resérvale a Ana a las 10 con Lucía',
      'Sí, para Ana en Centro',
      'Vale, el de Ana López',
    ]) {
      const ctx = memoriaConAnaYHueco();

      const r = await servicio.ejecutar(
        'preparar_reserva',
        { hueco_ref: 'h2', cliente_ref: 'k1' },
        turnoDe(ctx, { mensaje }),
      );

      expect([mensaje, r.datos.error]).toEqual([mensaje, undefined]);
      expect(ctx.propuesta?.tipo).toBe('RESERVA');
    }
  });

  it('agenda: «Tomás ha llamado: mueve la cita de su hija» enseña sus citas, pero avisa de que no son de ella y no las ofrece para mover (FS-08)', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findMany.mockResolvedValue([
      filaDeAgenda(945, 123, 'Tomás Ferreira', '2026-12-26T10:00:00.000Z'),
    ]);
    const ctx = memoriaNegocioVacia();
    ctx.contador = 1;
    ctx.clientes = [recordado('k1', 123, 'Tomás Ferreira', 4)];
    ctx.clienteFoco = 123;

    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1' },
      turnoDe(ctx, {
        mensaje:
          'Tomás Ferreira ha llamado: mueve la cita de su hija al lunes 28 a las 17:00',
      }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(r.datos.nota).toContain(
      'Ojo: te habla de otra persona, no de «Tomás Ferreira»: estas son las citas de «Tomás Ferreira». No le ofrezcas moverlas ni busques huecos para ninguna sin saber de quién es la cita: pregúntale de tú de quién es (su nombre, o si está a nombre de «Tomás Ferreira»).',
    );
    /* ninguna cita suya queda como «la que puede querer mover» */
    expect(ctx.moverPedido).toEqual({ turno: 4, clientes: [], citas: [] });
  });

  it('buscar_huecos de reserva con dos Begoñas: los huecos no son de la del foco hasta que diga cuál (FD-12)', async () => {
    const { servicio } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.contador = 4;
    ctx.clientes = [
      recordado('k3', 41, 'Begoña Lasa'),
      recordado('k4', 42, 'Begoña Ugarte'),
    ];
    ctx.clienteFoco = 41;

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-23' },
      turnoDe(ctx, { mensaje: 'Busca hueco para Begoña mañana' }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(r.datos.para_cliente).toBeNull();
    expect(ctx.huecos.every((h) => h.clienteId === null)).toBe(true);
    expect(r.datos.nota).toContain(
      'Hay más de un cliente que se llama «Begoña»: «Begoña Lasa» (k3) y «Begoña Ugarte» (k4).',
    );
    expect(r.datos.nota).toContain('Estos huecos no son para «Begoña Lasa».');
  });
});

/* ── Ronda 5: la cita del día y la hora que dice el mensaje (E2) ── */

/** Tomás Ferreira (k1) en foco con dos citas: la 940 (jueves 31, 12:00) y la 950 (lunes 28, 16:00). */
function memoriaConTomas(): MemoriaNegocio {
  const ctx = memoriaNegocioVacia();
  ctx.contador = 5;
  ctx.clientes = [recordado('k1', 123, 'Tomás Ferreira', 3)];
  ctx.clienteFoco = 123;
  ctx.citas = [
    citaDe('c4', 940, 123, 'Tomás Ferreira', '2026-12-31T11:00:00.000Z'),
    citaDe('c5', 950, 123, 'Tomás Ferreira', '2026-12-28T15:00:00.000Z'),
  ];
  return ctx;
}

describe('HerramientasNegocioService · la cita es la del día y la hora del mensaje (E2)', () => {
  it('«cancela la de Tomás del lunes 28 a las 16:00» con la cita del jueves 31: no la prepara y dice cuál cuadra (FS-07)', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValue(
      citaLeidaDe(940, 123, 'Tomás Ferreira', '2026-12-31T11:00:00.000Z'),
    );
    const ctx = memoriaConTomas();

    const r = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c4' },
      turnoDe(ctx, {
        mensaje:
          'Me he equivocado: cancela la cita de Tomás Ferreira del lunes 28 a las 16:00',
      }),
    );

    expect(r.datos.error).toContain(
      'La cita c4 de «Tomás Ferreira» es del jueves 31 (2026-12-31) a las 12:00, pero te habla de la de lunes 28 a las 16:00: no es esa.',
    );
    expect(r.datos.error).toContain('La que cuadra es c5');
    expect(ctx.propuesta).toBeNull();
  });

  it('la del día y la hora que dice sí se prepara', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValue(
      citaLeidaDe(950, 123, 'Tomás Ferreira', '2026-12-28T15:00:00.000Z'),
    );
    const ctx = memoriaConTomas();

    const r = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c5' },
      turnoDe(ctx, {
        mensaje: 'Cancela la cita de Tomás Ferreira del lunes 28 a las 16:00',
      }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(ctx.propuesta?.citaId).toBe(950);
  });

  it('«la manicura de Irene del jueves 31 a las 10:15» con su cita del martes 29: no es esa; que mire la agenda de ese día (FN-02)', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValue(
      citaLeidaDe(
        926,
        119,
        'Irene Prueba',
        '2026-12-29T09:30:00.000Z',
        'Manicura',
      ),
    );
    const ctx = memoriaNegocioVacia();
    ctx.contador = 3;
    ctx.clientes = [recordado('k1', 119, 'Irene Prueba', 3)];
    ctx.clienteFoco = 119;
    ctx.citas = [
      citaDe('c3', 926, 119, 'Irene Prueba', '2026-12-29T09:30:00.000Z'),
    ];

    const r = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c3' },
      turnoDe(ctx, {
        mensaje: 'Cancela la manicura de Irene del jueves 31 a las 10:15',
      }),
    );

    expect(r.datos.error).toContain(
      'La cita c3 de «Irene Prueba» es del martes 29 (2026-12-29) a las 10:30, pero te habla de la de jueves 31 a las 10:15: no es esa.',
    );
    expect(r.datos.error).toContain('Mira la agenda de ese día');
    expect(ctx.propuesta).toBeNull();
  });

  it('mover: «la del jueves» no es la cita del miércoles 23: no busca huecos', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5' },
      turnoDe(ctx, { mensaje: 'Mueve la del jueves al viernes' }),
    );

    expect(r.datos.error).toContain(
      'La cita c5 de «Ana López» es del miércoles 23 (2026-12-23) a las 10:00, pero te habla de la de jueves: no es esa.',
    );
    sinLlamadas(agenda.buscarHuecos);
  });

  it('después de reservar, la cita nueva queda en la memoria con su cita_ref, su día y su hora', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.propuesta = propuestaDeReserva();

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p3' },
      turnoDe(ctx, { confirmadaConBoton: 'p3' }),
    );

    expect(r.ejecutada?.tipo).toBe('RESERVA');
    expect(ctx.citas[0]).toEqual({
      ref: 'c3',
      id: 900,
      sedeId: 3,
      clienteId: 40,
      clienteNombre: 'Ana López',
      resumen:
        'Corte de Ana López en Centro, 2026-12-23 a las 10:00 con Lucía (Pendiente)',
      turno: 4,
      modificable: true,
      servicioId: 11,
      inicio: '2026-12-23T09:00:00.000Z',
      /* reservada aquí: sigue con su cita_ref aunque otra agenda no la enseñe (H2) */
      hechaAqui: true,
    });
  });

  it('después de mover, la cita vuelve con su día y su hora nuevos y su misma cita_ref', async () => {
    const { servicio } = montar();
    const ctx = memoriaConCitaAMover();
    ctx.citas = [citaDeAna('c5', 77)];
    ctx.propuesta = {
      ref: 'p6',
      tipo: 'CAMBIO',
      turno: 3,
      expiraEn: '2026-12-22T09:15:00.000Z',
      clienteId: 40,
      clienteNombre: 'Ana López',
      cliente: ANA,
      citaId: 77,
      cambio: {
        sedeId: 3,
        servicio: 'Corte',
        sede: 'Centro',
        profesionalAnteriorId: 21,
        duracion: 45,
        nuevo: {
          dia: '2026-12-24',
          hora: '12:00',
          inicio: '2026-12-24T11:00:00.000Z',
          fin: '2026-12-24T11:45:00.000Z',
          profesionalId: 21,
          profesional: 'Lucía',
        },
      },
    };

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p6' },
      turnoDe(ctx, { confirmadaConBoton: 'p6' }),
    );

    expect(r.ejecutada?.tipo).toBe('CAMBIO');
    expect(ctx.citas).toEqual([
      expect.objectContaining({
        ref: 'c5',
        id: 77,
        resumen:
          'Corte de Ana López en Centro, 2026-12-24 a las 12:00 con Lucía (Confirmada)',
        inicio: '2026-12-24T11:00:00.000Z',
        servicioId: 11,
        turno: 4,
      }),
    ]);
  });
});

/* ── Ronda 5: el día y la hora del mensaje al buscar (E3) ── */

describe('HerramientasNegocioService · el día y la hora del mensaje al buscar (E3)', () => {
  it('«¿La puedes pasar al jueves?» sin fecha: busca el jueves 24, no el día de la cita, y lo dice (FD-06)', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[600, 21]], '2026-12-24'));
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5' },
      turnoDe(ctx, { mensaje: '¿La puedes pasar al jueves?' }),
    );

    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: '2026-12-24', ignorarCitaId: 77 }),
    );
    expect(r.datos.dia_del_mensaje).toBe('2026-12-24');
    expect(r.datos.nota).toContain('No me pasaste fecha: busqué el');
  });

  it('«Pásaselo al lunes a la misma hora»: el lunes 28 a las 10:00, la hora de su cita (FL-04)', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[600, 21]], '2026-12-28'));
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5' },
      turnoDe(ctx, { mensaje: 'Pásaselo al lunes a la misma hora' }),
    );

    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: '2026-12-28' }),
    );
    expect(r.datos.buscado).toEqual(
      expect.objectContaining({ hora_preferida: '10:00' }),
    );
  });

  it('«¿Y si fuera con Marco a la misma hora?» con un cambio pendiente: el día y la hora de ese cambio (FS-03)', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.profesional.findFirst.mockResolvedValue({ id: 26, nombre: 'Marco' });
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21),
      relacion(26),
    ]);
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[720, 26]], '2026-12-31'));
    const ctx = memoriaConCitaAMover();
    ctx.propuesta = {
      ref: 'p21',
      tipo: 'CAMBIO',
      turno: 3,
      expiraEn: '2026-12-22T09:15:00.000Z',
      clienteId: 40,
      clienteNombre: 'Ana López',
      cliente: ANA,
      citaId: 77,
      cambio: {
        sedeId: 3,
        servicio: 'Corte',
        sede: 'Centro',
        profesionalAnteriorId: 21,
        duracion: 45,
        nuevo: {
          dia: '2026-12-31',
          hora: '12:00',
          inicio: '2026-12-31T11:00:00.000Z',
          fin: '2026-12-31T11:45:00.000Z',
          profesionalId: 21,
          profesional: 'Lucía',
        },
      },
    };

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', profesional_id: 26 },
      turnoDe(ctx, { mensaje: '¿Y si fuera con Marco a la misma hora?' }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: '2026-12-31', ignorarCitaId: 77 }),
    );
    expect(r.datos.buscado).toEqual(
      expect.objectContaining({ hora_preferida: '12:00' }),
    );
  });

  it('«el lunes» con la cita del miércoles 30: no adivina si es el 28 o el 4, pregunta (con fecha o sin ella), salvo «adelántala» (E3, M5)', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValue(
      citaLeidaDe(77, 40, 'Ana López', '2026-12-30T11:00:00.000Z'),
    );
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[600, 21]], '2027-01-04'));
    const ctx = memoriaConCitaAMover();
    ctx.citas = [citaDeAna('c5', 77, { inicio: '2026-12-30T11:00:00.000Z' })];

    for (const mensaje of ['Muévela al lunes', 'Move it to Monday']) {
      for (const fecha of [undefined, '2026-12-28', '2027-01-04']) {
        const r = await servicio.ejecutar(
          'buscar_huecos',
          { cita_ref: 'c5', ...(fecha ? { fecha } : {}) },
          turnoDe(ctx, { mensaje }),
        );

        expect([mensaje, fecha, String(r.datos.error)]).toEqual([
          mensaje,
          fecha,
          expect.stringContaining('«¿El lunes 28 o el lunes 4 de enero?»'),
        ]);
      }
    }
    sinLlamadas(agenda.buscarHuecos);

    /* «adelántala al lunes»: el lunes 28 */
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[600, 21]], '2026-12-28'));
    const adelantada = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5' },
      turnoDe(ctx, { mensaje: 'Adelántala al lunes' }),
    );
    expect(adelantada.datos.error).toBeUndefined();
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: '2026-12-28' }),
    );
  });

  it('«el jueves 31» con la fecha de otro día: no busca y da la buena (FN-04)', async () => {
    const { servicio, agenda } = montar();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-30' },
      turnoDe(memoriaConAnaYHueco(), {
        mensaje: 'Resérvale a Ana un corte el jueves 31',
      }),
    );

    expect(r.datos.error).toContain('2026-12-31');
    sinLlamadas(agenda.buscarHuecos);
  });

  it('«el jueves 30» (el 30 es miércoles): pregunta cuál de los dos', async () => {
    const { servicio, agenda } = montar();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(memoriaConAnaYHueco(), {
        mensaje: 'Resérvale a Ana un corte el jueves 30',
      }),
    );

    expect(r.datos.error).toContain('¿El miércoles 30 o el jueves 31?');
    sinLlamadas(agenda.buscarHuecos);
  });

  it('agenda: con una fecha que no es el día que dice el mensaje, no la mira', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.ejecutar(
      'agenda',
      { fecha: 'mañana' },
      turnoDe(memoriaNegocioVacia(), { mensaje: '¿Qué citas hay el jueves?' }),
    );

    expect(r.datos.error).toContain('Pediste la agenda del');
    expect(r.datos.error).toContain('jueves');
    sinLlamadas(prisma.appointment.findMany);
  });
});

/* ── Ronda 5: lo pendiente al buscar (FD-01, FS-03) ── */

/** El cambio pendiente p21 de la cita 77 de Ana (al jueves 31 a las 12:00). */
const cambioPendiente = (): PropuestaNegocio => ({
  ref: 'p21',
  tipo: 'CAMBIO',
  turno: 3,
  expiraEn: '2026-12-22T09:15:00.000Z',
  clienteId: 40,
  clienteNombre: 'Ana López',
  cliente: ANA,
  citaId: 77,
  cambio: {
    sedeId: 3,
    servicio: 'Corte',
    sede: 'Centro',
    profesionalAnteriorId: 21,
    duracion: 45,
    nuevo: {
      dia: '2026-12-31',
      hora: '12:00',
      inicio: '2026-12-31T11:00:00.000Z',
      fin: '2026-12-31T11:45:00.000Z',
      profesionalId: 21,
      profesional: 'Lucía',
    },
  },
});

describe('HerramientasNegocioService · buscar con algo pendiente (FD-01, FS-03)', () => {
  it('«Sí, pero a las 11» con una reserva pendiente: no busca para mover otra cita (FD-01)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.citas = [citaDeAna('c5', 77)];
    ctx.propuesta = propuestaDeReserva();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', hora_preferida: '11:00' },
      turnoDe(ctx, { mensaje: 'Sí, pero a las 11' }),
    );

    expect(r.datos.error).toBe(
      'Hay una reserva pendiente (p3) para «Ana López» y este mensaje no pide mover ninguna cita: no busques con cita_ref. Si quiere otra hora u otro día para esa reserva, busca con reserva_nueva: true, su fecha y su hora_preferida, y vuelve a prepararla con preparar_reserva. Si de verdad quiere mover una cita, pregúntaselo antes.',
    );
    sinLlamadas(agenda.buscarHuecos);
    expect(ctx.propuesta?.ref).toBe('p3');
  });

  it('un hueco no es una cita: «h12» como cita_ref no busca', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.huecos = [hueco('h12', '11:00')];

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'h12' },
      turnoDe(ctx, { mensaje: 'Mejor a las 11' }),
    );

    expect(r.datos.error).toContain('h12 es un hueco, no una cita');
    sinLlamadas(agenda.buscarHuecos);
  });

  it('con un cambio pendiente de Ana, otra búsqueda suya sin cita_ref no da huecos de reserva nueva (FS-03)', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.citas = [citaDeAna('c5', 77)];
    ctx.propuesta = cambioPendiente();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, profesional_id: 21, fecha: '2026-12-31' },
      turnoDe(ctx, { mensaje: '¿Y si fuera con Lucía a otra hora?' }),
    );

    expect(r.datos.error).toContain(
      'Hay un cambio pendiente (p21) de la cita c5 de «Ana López» y esta búsqueda no lleva cita_ref: sus huecos serían de una reserva nueva.',
    );
    expect(r.datos.error).toContain('cita_ref c5');
    sinLlamadas(agenda.buscarHuecos);
  });

  it('con reserva_nueva o pidiendo otra cita, sí busca (y el hueco lo lleva apuntado)', async () => {
    const { servicio, agenda } = montar();
    for (const [args, mensaje] of [
      [{ reserva_nueva: true }, '¿Y si fuera con Lucía a otra hora?'],
      [{}, 'Resérvale también otra cita el jueves 31'],
    ] as Array<[Record<string, unknown>, string]>) {
      const ctx = memoriaConAnaYHueco();
      ctx.citas = [citaDeAna('c5', 77)];
      ctx.propuesta = cambioPendiente();

      const r = await servicio.ejecutar(
        'buscar_huecos',
        { sede_id: 3, servicio_id: 11, fecha: '2026-12-31', ...args },
        turnoDe(ctx, { mensaje }),
      );

      expect([mensaje, r.datos.error]).toEqual([mensaje, undefined]);
    }
    expect(agenda.buscarHuecos).toHaveBeenCalledTimes(2);
  });
});

/* ── Ronda 5: para nadie, quién está libre y la hora pedida (FL-08, FL-09, FL-10) ── */

describe('HerramientasNegocioService · para quién son los huecos y la hora pedida (FL-08, FL-09, FL-10)', () => {
  it('«x si llama alguien»: los huecos no son del cliente de antes y lo dice (FL-08)', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-23' },
      turnoDe(ctx, {
        mensaje: 'mañana a las 10 hay hueco? x si llama alguien',
      }),
    );

    expect(r.datos.para_cliente).toBeNull();
    expect(r.datos.sin_cliente).toBe(true);
    expect(ctx.huecos.every((h) => h.clienteId === null)).toBe(true);
    expect(r.datos.nota).toContain(
      'Son huecos sin cliente (los pide por si llama alguien): no son de nadie todavía. Cuando elija uno, pregúntale para quién es.',
    );
  });

  it('«¿Quién está libre mañana a las 5?»: todos los libres a esa hora, en todas sus sedes (FL-09)', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21),
      relacion(26),
      relacion(30, 11, [['es', 'Corte']], 4),
    ]);
    agenda.buscarHuecos.mockImplementation(({ sedeId }: { sedeId: number }) =>
      Promise.resolve(
        sedeId === 3
          ? agendaCon([
              [1020, 21],
              [1020, 26],
            ])
          : {
              ...agendaCon([[1020, 30]]),
              sede: { id: 4, nombre: 'Norte', direccion: null },
            },
      ),
    );
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 3,
        servicio_id: 11,
        fecha: '2026-12-23',
        hora_preferida: '17:00',
      },
      turnoDe(ctx, {
        mensaje: '¿Quién está libre mañana a las 5 de la tarde?',
      }),
    );

    expect(agenda.buscarHuecos).toHaveBeenCalledTimes(2);
    expect(r.datos.libres_a_las).toBe('17:00');
    expect(
      (r.datos.huecos as Array<{ profesional: string; sede: string }>).map(
        (h) => [h.profesional, h.sede],
      ),
    ).toEqual([
      ['Lucía', 'Centro'],
      ['Pro 26', 'Centro'],
      ['Pro 30', 'Norte'],
    ]);
    expect(r.tarjetas).toHaveLength(2);
    expect(ctx.huecos).toHaveLength(3);
    expect(r.datos.nota).toContain('Nómbralos a todos');
  });

  it('con la hora pedida libre, la nota pide preparar ya, sin preguntar cuál (FL-10)', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 3,
        servicio_id: 11,
        fecha: '2026-12-23',
        hora_preferida: '10:00',
      },
      turnoDe(ctx, { mensaje: 'Resérvale a Ana mañana a las 10' }),
    );

    const libre = r.datos.hora_pedida_libre as Record<string, string>;
    expect(libre).toEqual(
      expect.objectContaining({ hora: '10:00', profesional: 'Lucía' }),
    );
    expect(r.datos.nota).toContain(
      `La hora pedida (10:00) está libre con Lucía (${libre.ref})`,
    );
    expect(r.datos.nota).not.toContain('Menciona una o dos horas');
  });

  it('si la hora pedida no está libre, como siempre: que elija', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[660, 21]]));

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 3,
        servicio_id: 11,
        fecha: '2026-12-23',
        hora_preferida: '10:00',
      },
      turnoDe(memoriaConAnaYHueco(), {
        mensaje: 'Resérvale a Ana mañana a las 10',
      }),
    );

    expect(r.datos.hora_pedida_libre).toBeUndefined();
    expect(r.datos.nota).toContain('Menciona una o dos horas');
  });
});

/* ── Ronda 5: clientes con una errata y lo de siempre (FL-03, FL-12) ── */

describe('HerramientasNegocioService · buscar_cliente con una errata y lo de siempre (FL-03, FL-12)', () => {
  const marta = {
    id: 38,
    email: 'marta.reyes@correo.es',
    UserData: { name: 'Marta Reyes', phone: '+34600000338' },
    _count: { Appointment: 4 },
  };

  it('«marta reyez»: sin nadie exacto, enseña a Marta Reyes como «¿Te refieres a…?» y no ofrece el alta (FL-03)', async () => {
    const { servicio, prisma } = montar();
    const sql = jest
      .fn()
      .mockResolvedValue([{ id: 38, nombre: 'Marta Reyes' }]);
    Object.assign(prisma, { $queryRaw: sql });
    prisma.users.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([marta]);
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'marta reyez' },
      turnoDe(ctx),
    );

    expect(sql).toHaveBeenCalledTimes(1);
    /* la segunda lectura, otra vez por su cartera */
    const segunda = (prisma.users.findMany.mock.calls[1] as unknown[])[0] as {
      where: { AND: unknown[] };
    };
    expect(segunda.where.AND[1]).toEqual({ id: { in: [38] } });
    expect(r.tarjetas[0]).toEqual(
      expect.objectContaining({ tipo: 'clientes', titulo: '¿Te refieres a…?' }),
    );
    expect(r.datos.aproximados).toBe(true);
    expect(r.datos.clientes).toEqual([
      expect.objectContaining({
        ref: 'k1',
        nombre: 'Marta Reyes',
        aproximado: true,
      }),
    ]);
    expect(r.datos.nota).toContain('«¿Te refieres a Marta Reyes?»');
    expect(r.datos.nota).toContain('no ofrezcas darlo de alta');
    /* aún no es el cliente de la conversación */
    expect(ctx.clienteFoco).toBeNull();
    expect(JSON.stringify(r.datos)).not.toContain('600000338');
  });

  it('el admin de sede: la búsqueda parecida va por su sede', async () => {
    const { servicio, prisma } = montar();
    const sql = jest
      .fn<Promise<unknown[]>, [{ values: unknown[] }]>()
      .mockResolvedValue([]);
    Object.assign(prisma, { $queryRaw: sql });

    const r = await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'hugo serano' },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    const consulta = sql.mock.calls[0][0];
    expect(consulta.values).toContain(3);
    expect(consulta.values).not.toContain(5);
    expect(r.datos.clientes).toEqual([]);
    expect(r.datos.nota).toContain('No hay ningún cliente así en tu cartera.');
    expect(r.datos.nota).toContain('puede ser una errata');
  });

  it('con un email o un teléfono no se busca por parecido', async () => {
    const { servicio, prisma } = montar();
    const sql = jest.fn().mockResolvedValue([]);
    Object.assign(prisma, { $queryRaw: sql });

    for (const texto of ['marta@correo.es', '600 111 222', 'marta@']) {
      await servicio.ejecutar(
        'buscar_cliente',
        { texto },
        turnoDe(memoriaNegocioVacia()),
      );
    }

    sinLlamadas(sql);
  });

  it('el alta de alguien que se parece a un cliente lo avisa (y la propuesta lo lleva)', async () => {
    const { servicio, prisma } = montar();
    Object.assign(prisma, {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ id: 38, nombre: 'Marta Reyes' }]),
    });
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'preparar_alta_cliente',
      {
        nombre: 'Marta Reyez',
        telefono: '+34 600 999 111',
        email: 'marta.r@correo.es',
      },
      turnoDe(ctx),
    );

    expect(ctx.propuesta?.alta?.parecidos).toEqual(['Marta Reyes']);
    expect(r.datos.parecidos).toEqual(['Marta Reyes']);
    expect(r.datos.nota).toContain(
      'Ojo: en tu cartera ya hay un cliente con un nombre parecido («Marta Reyes»)',
    );
  });

  it('un cliente encontrado lleva lo que más se hace (servicio, profesional y sede, con sus ids) (FL-12)', async () => {
    const { servicio, prisma } = montar();
    prisma.users.findMany.mockResolvedValue([
      {
        ...marta,
        id: 37,
        UserData: { name: 'Carlos Vidal', phone: '+34600000337' },
      },
    ]);
    const cita = (serviceId: number, servicio: string, sedeId = 3) => ({
      userId: 37,
      sedeId,
      serviceId,
      profesionalId: 21,
      profesional: { nombre: 'Lucía' },
      service: { translations: [{ language: 'es', name: servicio }] },
    });
    prisma.appointment.findMany.mockResolvedValue([
      cita(11, 'Corte'),
      cita(12, 'Manicura', 4),
      cita(11, 'Corte'),
      cita(11, 'Corte'),
    ]);

    const r = await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'Carlos Vidal' },
      turnoDe(memoriaNegocioVacia()),
    );

    const [carlos] = r.datos.clientes as Array<Record<string, unknown>>;
    expect(carlos.lo_habitual).toEqual({
      citas_miradas: 4,
      servicios: [
        { servicio_id: 11, nombre: 'Corte', veces: 3 },
        { servicio_id: 12, nombre: 'Manicura', veces: 1 },
      ],
      profesionales: [{ profesional_id: 21, nombre: 'Lucía', veces: 4 }],
      sedes: [
        { sede_id: 3, nombre: 'Centro', veces: 3 },
        { sede_id: 4, nombre: 'Norte', veces: 1 },
      ],
      /* junto: el servicio, la sede donde más se lo hace y con quien (R8A-9) */
      lo_de_siempre: {
        servicio_id: 11,
        servicio: 'Corte',
        sede_id: 3,
        sede: 'Centro',
        profesional_id: 21,
        profesional: 'Lucía',
      },
    });
    expect(r.datos.nota).toContain('Si te pide «lo de siempre»');
    expect(r.datos.nota).toContain('Úsalo junto, no el primero de cada lista');
    /* de su alcance y sin las anuladas */
    const lectura = (
      prisma.appointment.findMany.mock.calls[0] as unknown[]
    )[0] as { where: Record<string, unknown> };
    expect(lectura.where.userId).toEqual({ in: [37] });
    expect(lectura.where).toHaveProperty('estado.notIn');
  });
});

/* ── Ronda 5: la propuesta que se reemplaza y la que ya no está (FD-10) ── */

describe('HerramientasNegocioService · la propuesta que se reemplaza y la que ya no está (FD-10)', () => {
  it('preparar la reserva de Marta con la de Ana pendiente: la de Ana queda descartada y la nota lo dice', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.clientes.push({
      ref: 'k3',
      id: 38,
      nombre: 'Marta Reyes',
      contacto: '…338',
      deFuera: false,
      creadoAqui: false,
      turno: 4,
    });
    ctx.huecos.push({ ...hueco('h20', '10:30'), clienteId: 38 });
    ctx.propuesta = propuestaDeReserva();
    /* las referencias ya dadas (h20, p3): la nueva es otra */
    ctx.contador = 20;

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h20', cliente_ref: 'k3' },
      turnoDe(ctx, { confirmadaConBoton: null }),
    );

    expect(ctx.propuesta?.clienteId).toBe(38);
    expect(ctx.propuesta?.reemplaza).toEqual({
      ref: 'p3',
      tipo: 'RESERVA',
      clienteNombre: 'Ana López',
    });
    expect(r.datos.descarta).toEqual({
      propuesta: 'p3',
      tipo: 'RESERVA',
      cliente: 'Ana López',
    });
    expect(r.datos.nota).toContain(
      'Ojo: la reserva de «Ana López» que estaba preparada (p3) queda descartada: su botón Confirmar ya no vale. Díselo en una frase.',
    );
    expect(ctx.descartadas).toEqual([
      {
        ref: 'p3',
        tipo: 'RESERVA',
        clienteNombre: 'Ana López',
        turno: 4,
        por: 'reemplazada',
        clienteId: 40,
        servicio: 'Corte',
        sustituta: {
          tipo: 'RESERVA',
          clienteId: 38,
          clienteNombre: 'Marta Reyes',
          servicio: 'Corte',
        },
      },
    ]);
  });

  it('su Confirmar después: no se hace y se dice qué pasó (nunca «esa hora ya no está»)', async () => {
    const { servicio, acciones } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.descartadas = [
      {
        ref: 'p3',
        tipo: 'RESERVA',
        clienteNombre: 'Ana López',
        turno: 4,
        por: 'reemplazada',
      },
    ];

    const r = await servicio.ejecutar(
      'confirmar',
      { ref: 'p3' },
      turnoDe(ctx, { confirmadaConBoton: 'p3' }),
    );

    expect(r.datos.error).toBe(
      'No hay ninguna propuesta pendiente con esa referencia: la reserva de «Ana López» (p3) quedó descartada al preparar otra propuesta y no se ha hecho.',
    );
    expect(r.datos.ya_no_esta).toEqual({
      ref: 'p3',
      tipo: 'RESERVA',
      cliente: 'Ana López',
      por: 'reemplazada',
    });
    expect(r.descartadaAntes?.por).toBe('reemplazada');
    sinLlamadas(acciones.reservar);
  });

  it('rehacer la misma reserva (mismo cliente y tipo) no avisa de nada', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.huecos.push(hueco('h4', '11:00'));
    ctx.huecos[1].clienteId = 40;
    ctx.propuesta = propuestaDeReserva();
    ctx.contador = 20;

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h4', cliente_ref: 'k1' },
      turnoDe(ctx),
    );

    expect(ctx.propuesta?.reemplaza).toBeUndefined();
    expect(r.datos.descarta).toBeUndefined();
    expect(r.datos.nota).not.toContain('queda descartada');
  });
});

/* ── Ronda 5: el botón de elegir cliente no hereda filtros (FN-06) ── */

describe('HerramientasNegocioService · agenda tras el botón de elegir cliente (FN-06)', () => {
  it('sin mensaje y con el botón elegir_cliente: no filtra por una sede ni un profesional que nadie pidió', async () => {
    const { servicio, prisma } = montar();
    prisma.profesional.findFirst.mockResolvedValue({ id: 21, nombre: 'Lucía' });
    const ctx = memoriaNegocioVacia();
    ctx.contador = 1;
    ctx.clientes = [recordado('k1', 119, 'Irene Prueba', 4)];
    ctx.clienteFoco = 119;

    const r = await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1', sede_id: 4, profesional_id: 21 },
      turnoDe(ctx, { mensaje: null, boton: 'elegir_cliente' }),
    );

    const where = (
      (prisma.appointment.findMany.mock.calls[0] as unknown[])[0] as {
        where: Record<string, unknown>;
      }
    ).where;
    expect(where.userId).toBe(119);
    expect(where.sedeId).toEqual({ in: [3, 4] });
    expect(where.profesionalId).toBeUndefined();
    expect((r.datos.mirado as Record<string, unknown>).sin_filtrar_por).toEqual(
      {
        sede: 'Norte',
        profesional: 'Lucía',
      },
    );
  });

  it('con otro botón (o sin decir cuál), los filtros se quedan como antes', async () => {
    const { servicio, prisma } = montar();
    const ctx = memoriaNegocioVacia();
    ctx.contador = 1;
    ctx.clientes = [recordado('k1', 119, 'Irene Prueba', 4)];
    ctx.clienteFoco = 119;

    await servicio.ejecutar(
      'agenda',
      { cliente_ref: 'k1', sede_id: 4 },
      turnoDe(ctx, { mensaje: null, boton: 'mover_cita' }),
    );

    const where = (
      (prisma.appointment.findMany.mock.calls[0] as unknown[])[0] as {
        where: Record<string, unknown>;
      }
    ).where;
    expect(where.sedeId).toEqual({ in: [4] });
  });
});

/* ── Séptima ronda (23/12) ── */

describe('HerramientasNegocioService · séptima ronda: el apodo que acaba de buscar y los días con «que viene»', () => {
  it('R5M-07: «Chiqui» vale para la clienta que acaba de dar buscar_cliente por esa palabra; en otro turno, no', async () => {
    const { servicio, prisma } = montar();
    prisma.users.findMany.mockResolvedValue([
      {
        id: 56,
        email: 'chiqui.gil@x.es',
        UserData: { name: 'Rosario Gil', phone: '+34600111222' },
        _count: { Appointment: 3 },
      },
    ]);
    const ctx = memoriaNegocioVacia();
    const turno = turnoDe(ctx, { mensaje: '¿Qué citas tiene Chiqui?' });

    const buscado = await servicio.ejecutar(
      'buscar_cliente',
      { texto: 'Chiqui' },
      turno,
    );
    expect(buscado.datos.error).toBeUndefined();
    expect(ctx.clienteFoco).toBe(56);
    const ref = ctx.clientes.find((c) => c.id === 56)?.ref;

    const r = await servicio.ejecutar('agenda', { cliente_ref: ref }, turno);
    expect(r.datos.error).toBeUndefined();
    expect(prisma.appointment.findMany).toHaveBeenCalled();

    /* En un turno nuevo, sin esa búsqueda, «Chiqui» no sale de su nombre. */
    prisma.appointment.findMany.mockClear();
    const otro = await servicio.ejecutar(
      'agenda',
      { cliente_ref: ref },
      turnoDe(ctx, { turno: 5, mensaje: '¿Qué citas tiene Chiqui?' }),
    );
    expect(otro.datos.error).toContain('pero te pregunta por «Chiqui»');
    sinLlamadas(prisma.appointment.findMany);
  });

  it('R5M-09: «Hoy ha llamado Ana: cancela su cita» no toma «hoy» por el día de la cita', async () => {
    const { servicio } = montar();
    const ctx = memoriaConCitaAMover();

    const r = await servicio.ejecutar(
      'preparar_cancelacion',
      { cita_ref: 'c5' },
      turnoDe(ctx, { mensaje: 'Hoy ha llamado Ana: cancela su cita' }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(ctx.propuesta?.tipo).toBe('CANCELACION');
  });

  it('R5M-10: «el lunes que viene» es el lunes 28 y «el jueves de la semana que viene» el 31; otra fecha da la buena', async () => {
    const { servicio, agenda } = montar();

    const mal = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2027-01-04' },
      turnoDe(memoriaConAnaYHueco(), {
        mensaje: 'Resérvale a Ana un corte el lunes que viene',
      }),
    );
    expect(mal.datos.error).toContain('2026-12-28');
    expect(mal.datos.error).toContain('lunes que viene');
    sinLlamadas(agenda.buscarHuecos);

    const otraSemana = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-24' },
      turnoDe(memoriaConAnaYHueco(), {
        mensaje: 'Resérvale a Ana un corte el jueves de la semana que viene',
      }),
    );
    expect(otraSemana.datos.error).toContain('2026-12-31');
    expect(otraSemana.datos.error).toContain('de la semana que viene');
    sinLlamadas(agenda.buscarHuecos);

    agenda.buscarHuecos.mockResolvedValue(agendaCon([[600, 21]], '2026-12-28'));
    const bien = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-28' },
      turnoDe(memoriaConAnaYHueco(), {
        mensaje: 'Resérvale a Ana un corte el lunes que viene',
      }),
    );
    expect(bien.datos.error).toBeUndefined();
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: '2026-12-28' }),
    );
  });
});

/* ── Octava ronda (23/12): dos pedidos en un mensaje (S4) ── */

describe('HerramientasNegocioService · reservar a uno y huecos para otro en el mismo mensaje (S4)', () => {
  /* El mensaje 3427 de la prueba en vivo: en la 3429 los huecos de David
     empujaron a reservarle la hora de Ana y la reserva de Ana se perdió. */
  const MENSAJE =
    'Resérvale a Ana Molina un corte el lunes 28 a las 16:00 en Demo Centro y busca huecos para David Ortiz ese día';
  const ANA_MOLINA = { id: 36, nombre: 'Ana Molina', contacto: '…201' };
  const DAVID = { id: 43, nombre: 'David Ortiz', contacto: '…202' };

  /** Ana (k1) y David (k2) buscados en este turno; Ana en foco y con su reserva de las 16:00 preparada (p3). */
  function memoriaConLosDos(): MemoriaNegocio {
    const ctx = memoriaNegocioVacia();
    ctx.contador = 4;
    ctx.clientes = [
      { ref: 'k1', ...ANA_MOLINA, deFuera: false, creadoAqui: false, turno: 4 },
      { ref: 'k2', ...DAVID, deFuera: false, creadoAqui: false, turno: 4 },
    ];
    ctx.clienteFoco = 36;
    const p = propuestaDeReserva(4);
    ctx.propuesta = {
      ...p,
      clienteId: 36,
      clienteNombre: 'Ana Molina',
      cliente: ANA_MOLINA,
      reserva: { ...p.reserva!, dia: '2026-12-28', hora: '16:00' },
    };
    return ctx;
  }

  it('los huecos de David no empujan a reservarle la hora de Ana: se enseñan, son suyos y dicen que para él solo pidió huecos', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(
      agendaCon(
        [
          [960, 21],
          [990, 21],
        ],
        '2026-12-28',
      ),
    );
    const ctx = memoriaConLosDos();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 3,
        servicio_id: 11,
        fecha: '2026-12-28',
        hora_preferida: '16:00',
      },
      turnoDe(ctx, { mensaje: MENSAJE }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(r.tarjetas).toHaveLength(1);
    expect(r.datos.hora_pedida_libre).toBeUndefined();
    expect(r.datos.nota).not.toContain('prepara ya');
    expect(r.datos.nota).toContain(
      'Para «David Ortiz» (k2) solo te pidió huecos: enséñaselos y que elija uno; no le prepares la reserva.',
    );
    /* la reserva de Ana ya está preparada: esta búsqueda es la de David,
       y sus huecos, suyos (vivo 24/12, H1); nunca de Ana */
    expect(r.datos.para_cliente).toBe('k2');
    expect(ctx.huecos.every((h) => h.clienteId === 43)).toBe(true);
    expect(ctx.propuesta?.ref).toBe('p3');
  });

  it('preparar la reserva de David, que solo pidió huecos, no se hace y la de Ana sigue pendiente', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConLosDos();
    ctx.huecos = [{ ...hueco('h5', '16:30'), dia: '2026-12-28' }];

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h5', cliente_ref: 'k2' },
      turnoDe(ctx, { mensaje: MENSAJE }),
    );

    expect(r.datos.error).toContain(
      'Para «David Ortiz» solo te pidió huecos: enséñaselos en su tarjeta y que elija uno; no prepares su reserva. La propuesta pendiente p3 (de «Ana Molina») sigue en pie: no la sustituyas.',
    );
    expect(r.resumen).toBe(
      'preparar_reserva: para el cliente 43 solo pidió huecos',
    );
    expect(ctx.propuesta?.ref).toBe('p3');
    expect(ctx.propuesta?.clienteId).toBe(36);
    sinLlamadas(agenda.buscarHuecos);
  });

  it('la hora de Ana sí se prepara ya: es la que pide para ella (y en inglés igual)', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaCon([[960, 21]], '2026-12-28'));
    for (const mensaje of [
      MENSAJE,
      'Book Ana Molina a haircut on Monday 28 at 4pm and find slots for David Ortiz that day',
    ]) {
      const ctx = memoriaConLosDos();
      ctx.propuesta = null;

      const r = await servicio.ejecutar(
        'buscar_huecos',
        {
          sede_id: 3,
          servicio_id: 11,
          fecha: '2026-12-28',
          hora_preferida: '16:00',
        },
        turnoDe(ctx, { mensaje }),
      );

      const libre = r.datos.hora_pedida_libre as Record<string, string>;
      expect(libre).toEqual(expect.objectContaining({ hora: '16:00' }));
      expect(r.datos.nota).toContain(
        `y es la que pide para «Ana Molina» (k1): si no falta nada, prepara ya su reserva con preparar_reserva, ese hueco y k1`,
      );
      expect(r.datos.nota).toContain(
        'Para «David Ortiz» (k2) solo te pidió huecos',
      );
    }
  });

  /* Revisión de la octava ronda (R6A-5): la hora de Ana solo es «su
     reserva» con el día, la sede y el servicio que pide para ella. La
     búsqueda de David a las 16:00 del martes 29 (o en otra sede, o de
     otro servicio) no empuja a rehacerla allí. */
  it('revisión R6A-5 · la búsqueda de David a la hora de Ana pero otro día no empuja a preparar la de Ana', async () => {
    const { servicio, agenda } = montar();
    agenda.buscarHuecos.mockResolvedValue(
      agendaCon(
        [
          [960, 21],
          [1020, 21],
        ],
        '2026-12-29',
      ),
    );
    const ctx = memoriaConLosDos();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 3,
        servicio_id: 11,
        fecha: '2026-12-29',
        hora_preferida: '16:00',
      },
      turnoDe(ctx, {
        mensaje:
          'Resérvale a Ana Molina un corte el lunes 28 a las 16:00 en Demo Centro y busca huecos para David Ortiz el martes 29',
      }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(r.datos.hora_pedida_libre).toBeUndefined();
    expect(r.datos.nota).not.toContain('prepara ya');
    expect(r.datos.nota).toContain(
      'Para «David Ortiz» (k2) solo te pidió huecos',
    );
  });

  it('revisión R6A-5 · ni en otra sede ni de otro servicio', async () => {
    const mensajes: Array<[string, number, number]> = [
      /* Ana en Centro; los de David, en Norte (dicho para él: una sede
         que nadie pidió para él no se busca, vivo 24/12 3633) */
      [
        'Resérvale a Ana Molina un corte el lunes 28 a las 16:00 en Centro y busca huecos para David Ortiz ese día en Norte',
        4,
        11,
      ],
      /* Ana un corte; David, manicura */
      [
        'Resérvale a Ana Molina un corte el lunes 28 a las 16:00 y busca huecos de manicura para David Ortiz ese día',
        3,
        12,
      ],
    ];
    for (const [mensaje, sedeId, servicioId] of mensajes) {
      const { servicio, agenda, prisma } = montar();
      prisma.serviceSedeProfesional.findMany.mockResolvedValue([
        relacion(21, 11, [['es', 'Corte']], 3),
        relacion(21, 11, [['es', 'Corte']], 4),
        relacion(21, 12, [['es', 'Manicura']], 3),
      ]);
      const base = agendaCon([[960, 21]], '2026-12-28');
      agenda.buscarHuecos.mockResolvedValue({
        ...base,
        sede: {
          id: sedeId,
          nombre: sedeId === 3 ? 'Centro' : 'Norte',
          direccion: null,
        },
        servicio: {
          ...base.servicio,
          id: servicioId,
          nombre: servicioId === 11 ? 'Corte' : 'Manicura',
        },
        huecos: base.huecos.map((h) => ({
          ...h,
          tramos: h.tramos.map((x) => ({ ...x, servicioId })),
        })),
      });
      const ctx = memoriaConLosDos();
      /* la de Ana aún no está preparada */
      ctx.propuesta = null;
      ctx.servicios = [{ id: 11, nombre: 'Corte', sedes: [3, 4] }];

      const r = await servicio.ejecutar(
        'buscar_huecos',
        {
          sede_id: sedeId,
          servicio_id: servicioId,
          fecha: '2026-12-28',
          hora_preferida: '16:00',
        },
        turnoDe(ctx, { mensaje }),
      );

      expect([mensaje, r.datos.error]).toEqual([mensaje, undefined]);
      expect([mensaje, r.datos.hora_pedida_libre]).toEqual([
        mensaje,
        undefined,
      ]);
      expect(r.datos.nota).not.toContain('prepara ya');
    }
  });

  /* Undécima ronda, 4a (3768): la sede de la reserva de Ana solo cuenta
     nombrada como un sitio. «La del centro» sí lo es: la búsqueda de David
     a esa hora en Norte no es la de Ana (como R6A-5 con «en Centro»). */
  it('undécima ronda · «… en la del centro y busca huecos para David… en Norte»: la búsqueda de David a la hora de Ana no empuja a preparar la de Ana', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21, 11, [['es', 'Corte']], 3),
      relacion(30, 11, [['es', 'Corte']], 4),
    ]);
    const base = agendaCon([[960, 30]], '2026-12-28');
    agenda.buscarHuecos.mockResolvedValue({
      ...base,
      sede: { id: 4, nombre: 'Norte', direccion: null },
    });
    const ctx = memoriaConLosDos();
    ctx.propuesta = null;

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 4,
        servicio_id: 11,
        fecha: '2026-12-28',
        hora_preferida: '16:00',
      },
      turnoDe(ctx, {
        mensaje:
          'Resérvale a Ana Molina un corte el lunes 28 a las 16:00 en la del centro y busca huecos para David Ortiz ese día en Norte',
      }),
    );

    expect(r.datos.error).toBeUndefined();
    expect(r.datos.hora_pedida_libre).toBeUndefined();
    expect(r.datos.nota).not.toContain('prepara ya');
  });

  it('«¿Hay hueco el viernes a las 10 para Ana?» solo pide huecos: no empuja a preparar (S4)', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 3,
        servicio_id: 11,
        fecha: '2026-12-23',
        hora_preferida: '10:00',
      },
      turnoDe(ctx, { mensaje: '¿Hay hueco mañana a las 10 para Ana?' }),
    );

    expect(r.datos.hora_pedida_libre).toBeUndefined();
    expect(r.datos.nota).not.toContain('prepara ya');
    expect(r.datos.nota).toContain('Menciona una o dos horas');
    expect(r.datos.para_cliente).toBe('k1');
  });

  /* Revisión de la octava ronda (R6A-6): con su reserva de mañana a las
     10:00 con Lucía en Centro pendiente, la misma hora con otro
     profesional o en otra sede ya es otra reserva y se empuja a
     prepararla; con Lucía, o sin pedir a nadie, es la que ya está
     preparada. */
  it.each([
    ['con otro profesional', 'Mejor con Pablo, a la misma hora', 3, 22, true],
    ['en otra sede', 'Mejor en Norte, a la misma hora', 4, null, true],
    ['con el mismo', 'Con Lucía, a la misma hora', 3, 21, false],
    ['sin pedir a nadie', 'Mira otra vez a la misma hora', 3, null, false],
  ])(
    'revisión R6A-6 · su reserva de las 10:00 con Lucía pendiente y la misma hora %s («%s»)',
    async (_cual, mensaje, sedeId, profesionalId, empuja) => {
      const { servicio, agenda, prisma } = montar();
      prisma.serviceSedeProfesional.findMany.mockResolvedValue([
        relacion(21, 11, [['es', 'Corte']], sedeId),
        relacion(22, 11, [['es', 'Corte']], sedeId),
      ]);
      const libres: Array<[number, number]> =
        profesionalId != null
          ? [[600, profesionalId]]
          : [
              [600, 21],
              [600, 22],
            ];
      agenda.buscarHuecos.mockResolvedValue({
        ...agendaCon(libres),
        sede: {
          id: sedeId,
          nombre: sedeId === 3 ? 'Centro' : 'Norte',
          direccion: null,
        },
      });
      const ctx = memoriaConAnaYHueco();
      ctx.propuesta = propuestaDeReserva(3);

      const r = await servicio.ejecutar(
        'buscar_huecos',
        {
          sede_id: sedeId,
          servicio_id: 11,
          fecha: '2026-12-23',
          hora_preferida: '10:00',
          ...(profesionalId != null ? { profesional_id: profesionalId } : {}),
        },
        turnoDe(ctx, { mensaje }),
      );

      expect(r.datos.error).toBeUndefined();
      expect(r.datos.para_cliente).toBe('k1');
      if (empuja) {
        expect(r.datos.hora_pedida_libre).toEqual(
          expect.objectContaining({ hora: '10:00' }),
        );
        expect(r.datos.nota).toContain(
          'prepara ya la reserva con preparar_reserva, ese hueco y k1',
        );
      } else {
        expect(r.datos.hora_pedida_libre).toBeUndefined();
        expect(r.datos.nota).not.toContain('prepara ya');
      }
      expect(ctx.propuesta?.ref).toBe('p3');
    },
  );

  it('revisión R6A-6 · los huecos de David en otra sede a la hora de la reserva preparada de Ana no empujan a rehacerla allí (S4)', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(22, 11, [['es', 'Corte']], 4),
    ]);
    agenda.buscarHuecos.mockResolvedValue({
      ...agendaCon([[960, 22]], '2026-12-28'),
      sede: { id: 4, nombre: 'Norte', direccion: null },
    });
    const ctx = memoriaConLosDos();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 4,
        servicio_id: 11,
        fecha: '2026-12-28',
        hora_preferida: '16:00',
      },
      turnoDe(ctx, {
        mensaje:
          'Resérvale a Ana Molina un corte el lunes 28 a las 16:00 y busca huecos para David Ortiz ese día en Norte',
      }),
    );

    expect(r.datos.error).toBeUndefined();
    /* los de David, suyos (vivo 24/12, H1), no de Ana */
    expect(r.datos.para_cliente).toBe('k2');
    expect(r.datos.hora_pedida_libre).toBeUndefined();
    expect(r.datos.nota).not.toContain('prepara ya');
    expect(ctx.propuesta?.ref).toBe('p3');
  });
});

/* ── Octava ronda (24/12): los huecos son de quien dice el mensaje (L32, L10) ── */

describe('HerramientasNegocioService · los huecos solo son del cliente si el mensaje (o lo que contesta) es para él (L32)', () => {
  /* Los mensajes 3598-3603 de la prueba en vivo: tras «¿cuándo viene Ana
     Molina?», «¿quién está libre el martes 12 a las 10? me está llamando
     una señora»; los cuatro huecos se guardaron para Ana y, al tocar uno,
     salió su reserva. En L10 (3457-3459) pasó igual con la clienta de un
     cambio ya hecho. Aquí se busca «mañana» (el 23) para que cuadre con el
     reloj fijo de las pruebas. */
  const SENORA =
    'vale. oye y quien esta libre mañana a las 10 para un corte? me esta llamando una señora';
  const QUIEN = 'quien esta libre mañana a las 10 para un corte?';

  /* Ana (k1) en foco desde el turno 1; ahora es el 2 */
  const conAnaDeAntes = (): MemoriaNegocio => {
    const ctx = memoriaConAnaYHueco();
    ctx.clientes[0].turno = 1;
    ctx.huecos = [];
    return ctx;
  };

  /* Lucía y Pro 26 en Centro, Pro 30 en Norte: libres a las 10 */
  function montarDosSedes() {
    const m = montar();
    m.prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      relacion(21),
      relacion(26),
      relacion(30, 11, [['es', 'Corte']], 4),
    ]);
    m.agenda.buscarHuecos.mockImplementation(({ sedeId }: { sedeId: number }) =>
      Promise.resolve(
        sedeId === 3
          ? agendaCon([
              [600, 21],
              [600, 26],
            ])
          : {
              ...agendaCon([[600, 30]]),
              sede: { id: 4, nombre: 'Norte', direccion: null },
            },
      ),
    );
    return m;
  }

  const buscarALas10 = {
    sede_id: 3,
    servicio_id: 11,
    fecha: '2026-12-23',
    hora_preferida: '10:00',
  };

  it('«me está llamando una señora»: los huecos no son de Ana y la nota pide su nombre (3600)', async () => {
    const { servicio } = montarDosSedes();
    const ctx = conAnaDeAntes();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      buscarALas10,
      turnoDe(ctx, { turno: 2, mensaje: SENORA }),
    );

    expect(r.datos.libres_a_las).toBe('10:00');
    expect(ctx.huecos).toHaveLength(3);
    expect(ctx.huecos.every((h) => h.clienteId === null)).toBe(true);
    expect(r.datos.para_cliente).toBeNull();
    expect(r.datos.sin_cliente).toBe(true);
    expect(r.datos.nota).toContain(
      'Son para una persona que el chat no conoce (te llama o te escribe alguien, o es un cliente nuevo): no son de «Ana López» (k1) ni de ningún cliente del chat. Si el mensaje no dice quién es, pregúntale de tú su nombre o su teléfono; búscala con buscar_cliente (o dala de alta) y no prepares la reserva hasta tenerla.',
    );
  });

  it('«¿quién está libre…?» sin nombrar a nadie: tampoco son de la clienta de antes (3457)', async () => {
    const { servicio } = montarDosSedes();
    const ctx = conAnaDeAntes();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      buscarALas10,
      turnoDe(ctx, {
        turno: 3,
        mensaje: QUIEN,
        mensajeAnterior: 'cuando viene ana lopez?',
      }),
    );

    expect(ctx.huecos.every((h) => h.clienteId === null)).toBe(true);
    expect(r.datos.para_cliente).toBeNull();
    expect(r.datos.nota).toContain(
      'Aún no hay cliente elegido para estos huecos: pregunta para quién es. El último elegido fue «Ana López» (k1): no lo des por hecho.',
    );
  });

  it('sí son de Ana si el mensaje la nombra o la señala, o si se buscó en este mismo turno', async () => {
    for (const [mensaje, turnoDeAna] of [
      ['¿quién está libre mañana a las 10 para Ana?', 1],
      ['¿quién está libre a las 10 para atenderla?', 1],
      [QUIEN, 2],
    ] as const) {
      const { servicio } = montarDosSedes();
      const ctx = conAnaDeAntes();
      ctx.clientes[0].turno = turnoDeAna;

      const r = await servicio.ejecutar(
        'buscar_huecos',
        buscarALas10,
        turnoDe(ctx, { turno: 2, mensaje }),
      );

      expect([mensaje, r.datos.para_cliente]).toEqual([mensaje, 'k1']);
      expect(ctx.huecos.every((h) => h.clienteId === 40)).toBe(true);
    }
  });

  it('lo que contesta: tras «Resérvale a Ana un corte» o tras elegirla en su botón, «mañana a las 10» es para Ana', async () => {
    for (const mensajeAnterior of [
      'Resérvale a Ana un corte',
      '¿Hay hueco esta semana para Ana López?',
      'Ana López (…678 · a***@gmail.com)',
      'Busca a Ana López',
    ]) {
      const { servicio } = montar();
      const ctx = conAnaDeAntes();

      const r = await servicio.ejecutar(
        'buscar_huecos',
        buscarALas10,
        turnoDe(ctx, { turno: 2, mensaje: 'mañana a las 10', mensajeAnterior }),
      );

      expect([mensajeAnterior, r.datos.para_cliente]).toEqual([
        mensajeAnterior,
        'k1',
      ]);
    }
  });

  it('tras «¿cuándo viene Ana?», unos huecos sin nombrarla no son suyos', async () => {
    const { servicio } = montar();
    const ctx = conAnaDeAntes();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      buscarALas10,
      turnoDe(ctx, {
        turno: 2,
        mensaje: '¿hay hueco mañana a las 10 para un corte?',
        mensajeAnterior: 'cuando viene ana lopez?',
      }),
    );

    expect(r.datos.para_cliente).toBeNull();
    expect(ctx.huecos.every((h) => h.clienteId === null)).toBe(true);
  });

  it('sigue con lo de Ana: con su reserva pendiente o tras buscarle huecos («¿y a las 11?», «¿y el jueves?»)', async () => {
    const { servicio } = montar();
    const conReserva = conAnaDeAntes();
    conReserva.propuesta = propuestaDeReserva(1);
    const r1 = await servicio.ejecutar(
      'buscar_huecos',
      { ...buscarALas10, hora_preferida: '11:00', reserva_nueva: true },
      turnoDe(conReserva, { turno: 2, mensaje: '¿y a las 11?' }),
    );
    expect(r1.datos.para_cliente).toBe('k1');

    /* sus huecos, buscados en el turno anterior (R6A-4: los de hace rato,
       o sin turno, ya no cuentan) */
    const trasSusHuecos = conAnaDeAntes();
    trasSusHuecos.huecos = [
      { ...hueco('h2', '10:00'), clienteId: 40, turno: 1 },
    ];
    const r2 = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11 },
      turnoDe(trasSusHuecos, { turno: 2, mensaje: '¿y el jueves?' }),
    );
    expect(r2.datos.para_cliente).toBe('k1');
  });

  it('revisión R6A-4 · los huecos de Ana de hace varios turnos (o sin turno) no hacen suyos los de ahora', async () => {
    const { servicio } = montar();
    for (const turno of [undefined, 1, 2]) {
      const ctx = conAnaDeAntes();
      ctx.huecos = [
        {
          ...hueco('h2', '10:00'),
          clienteId: 40,
          ...(turno != null ? { turno } : {}),
        },
      ];
      const r = await servicio.ejecutar(
        'buscar_huecos',
        { ...buscarALas10 },
        turnoDe(ctx, {
          turno: 5,
          mensaje: '¿Quién está libre mañana a las 10 para un corte?',
        }),
      );
      expect([turno, r.datos.para_cliente]).toEqual([turno, null]);
      expect(ctx.huecos.every((h) => h.clienteId == null)).toBe(true);
    }
  });

  it('preparar_reserva con un hueco sin cliente para quien el mensaje no dice: no, pregunta para quién es', async () => {
    const { servicio, agenda } = montar();
    const ctx = conAnaDeAntes();
    ctx.huecos = [hueco('h4', '10:00')];

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h4', cliente_ref: 'k1' },
      turnoDe(ctx, { turno: 3, mensaje: 'A las 10:00 con Lucía' }),
    );

    expect(r.datos.error).toBe(
      'El hueco h4 se buscó sin cliente y este mensaje no dice para quién es: no lo prepares a nombre de «Ana López». Pregúntale de tú «¿Para quién es?» y, cuando te lo diga, búscalo con buscar_cliente (o dalo de alta) y prepara la reserva con ese hueco.',
    );
    expect(r.resumen).toBe(
      'preparar_reserva: el hueco h4 es sin cliente y el mensaje no dice para quién',
    );
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(agenda.buscarHuecos);

    /* nombrándola, sí */
    const bien = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h4', cliente_ref: 'k1' },
      turnoDe(ctx, { turno: 3, mensaje: 'para Ana López, la de las 10:00' }),
    );
    expect(bien.datos.propuesta).toBeDefined();
    expect(ctx.propuesta?.clienteId).toBe(40);
  });
});

describe('HerramientasNegocioService · sedeAjenaDelMensaje: el admin de sede nombra otra sede de su empresa (sede-H1)', () => {
  /* Los mensajes 3472 y 3488 de la prueba en vivo: el admin de Demo Centro
     pidió reservas «en Demo Playa» y salieron en Demo Centro. */
  const DEMO: SesionNegocio = {
    ...SESION_SEDE,
    alcance: {
      ...SESION_SEDE.alcance,
      sedes: [{ id: 3, nombre: 'Demo Centro', zona: 'Europe/Madrid' }],
    },
  };
  const montarDemo = () => {
    const m = montar();
    m.prisma.sede.findMany.mockResolvedValue([
      { id: 3, nombre: 'Demo Centro' },
      { id: 4, nombre: 'Demo Playa' },
    ]);
    return m;
  };

  it.each([
    'Resérvale a Elena Soto un masaje relajante en Demo Playa el viernes 15 de enero a las 12',
    'Book Elena Soto a facial at Demo Playa on Friday January 15 at 1pm',
    '¿qué citas hay mañana en demo PLAYA?',
    'y en Démo Pláya?',
    'mira la agenda de Playa',
  ])('«%s»: Demo Playa', async (mensaje) => {
    const { servicio, prisma } = montarDemo();

    await expect(servicio.sedeAjenaDelMensaje(DEMO, mensaje)).resolves.toEqual({
      id: 4,
      nombre: 'Demo Playa',
    });
    expect(prisma.sede.findMany).toHaveBeenCalledWith({
      where: { empresaId: 5 },
      select: { id: true, nombre: true },
    });
  });

  it.each([
    'Resérvale a Elena Soto un masaje en Demo Centro el viernes',
    'mira la agenda de mañana',
    '¿qué citas hay en demo?',
  ])('«%s»: ninguna (la suya, o ninguna en concreto)', async (mensaje) => {
    const { servicio } = montarDemo();

    await expect(servicio.sedeAjenaDelMensaje(DEMO, mensaje)).resolves.toBeNull();
  });

  /* Revisión de la octava ronda (R6A-8): una palabra suelta del nombre de
     otra sede, usada como palabra común, no es esa sede. */
  it.each([
    'Resérvale a Ana Molina un corte mañana a las 10, que luego se va a la playa',
    'que luego se va al playa, no sé',
    'ponle a las 10 que viene de la playa con prisa',
  ])('revisión R6A-8 · «%s»: ninguna', async (mensaje) => {
    const { servicio } = montarDemo();

    await expect(
      servicio.sedeAjenaDelMensaje(DEMO, mensaje),
    ).resolves.toBeNull();
  });

  it.each([
    '¿qué citas hay mañana en playa?',
    'Playa, ¿qué hay mañana?',
    'pásala a Playa',
    'muévela a la Playa',
  ])(
    'revisión R6A-8 · «%s»: escrita como un sitio (tras «en», «de», «a»… o con mayúscula), Demo Playa',
    async (mensaje) => {
      const { servicio } = montarDemo();

      await expect(
        servicio.sedeAjenaDelMensaje(DEMO, mensaje),
      ).resolves.toEqual({ id: 4, nombre: 'Demo Playa' });
    },
  );

  it('la suya contiene el nombre de otra («Centro Norte» frente a «Centro»): no es la otra', async () => {
    const { servicio, prisma } = montar();
    prisma.sede.findMany.mockResolvedValue([
      { id: 3, nombre: 'Centro Norte' },
      { id: 4, nombre: 'Centro' },
    ]);
    const suya: SesionNegocio = {
      ...SESION_SEDE,
      alcance: {
        ...SESION_SEDE.alcance,
        sedes: [{ id: 3, nombre: 'Centro Norte', zona: 'Europe/Madrid' }],
      },
    };

    await expect(
      servicio.sedeAjenaDelMensaje(suya, 'Resérvale un corte en Centro Norte'),
    ).resolves.toBeNull();
    await expect(
      servicio.sedeAjenaDelMensaje(suya, 'Resérvale un corte en Centro'),
    ).resolves.toEqual({ id: 4, nombre: 'Centro' });
  });

  it('revisión R6B-2 · una palabra de la otra sede dentro del nombre de un cliente conocido («Marta Toledo») no es esa sede', async () => {
    const { servicio, prisma } = montar();
    prisma.sede.findMany.mockResolvedValue([
      { id: 3, nombre: 'Bookmy Salamanca' },
      { id: 4, nombre: 'Bookmy Toledo' },
    ]);
    const suya: SesionNegocio = {
      ...SESION_SEDE,
      alcance: {
        ...SESION_SEDE.alcance,
        sedes: [{ id: 3, nombre: 'Bookmy Salamanca', zona: 'Europe/Madrid' }],
      },
    };
    const conocidos = ['Marta Toledo', 'Ana'];

    for (const mensaje of [
      'Sí, para Marta Toledo',
      'Confirma la de Marta Toledo',
      'Resérvale otra a Marta Toledo el jueves a las 10',
    ]) {
      await expect(
        servicio.sedeAjenaDelMensaje(suya, mensaje, conocidos),
      ).resolves.toBeNull();
    }
    /* la sede, aparte del nombre, sí */
    for (const mensaje of [
      'Resérvale a Marta Toledo en Bookmy Toledo',
      'Resérvale a Marta Toledo un corte en Toledo',
    ]) {
      await expect(
        servicio.sedeAjenaDelMensaje(suya, mensaje, conocidos),
      ).resolves.toEqual({ id: 4, nombre: 'Bookmy Toledo' });
    }
  });

  it('el dueño (todas sus sedes) o sin mensaje: ninguna, sin leer las sedes', async () => {
    const { servicio, prisma } = montarDemo();

    await expect(
      servicio.sedeAjenaDelMensaje(SESION, 'Resérvale un corte en Demo Playa'),
    ).resolves.toBeNull();
    await expect(servicio.sedeAjenaDelMensaje(DEMO, null)).resolves.toBeNull();
    sinLlamadas(prisma.sede.findMany);
  });

  /* Prueba en vivo del 24/12 (X1 y X2, msgs 3658 y 3663): el admin de Demo
     Centro dijo «en la de la playa», en minúsculas, y el turno siguió con el
     modelo (la reserva y la agenda salieron en Demo Centro). Las formas de
     siempre de señalar una sede por una palabra suya la nombran. */
  it.each([
    'Resérvale a Elena Soto un masaje relajante en la de la playa el viernes 15 de enero a las 12',
    '¿qué citas hay en la de la playa el lunes 28?',
    'pásala a la de playa',
    '¿y el de la playa?',
    'mira las de la PLAYA',
    'resérvale en la sede de la playa',
    'resérvale en la sede playa',
    'la sede de playa, ¿qué tiene mañana?',
    'en el local de la playa',
    'en el salón de la playa',
    'en la tienda de la playa',
    'en la peluquería de la playa',
    'en el centro de la playa',
    '¿cómo va la agenda de la playa el lunes?',
    'Book her in at the playa one on Friday',
    'what about the playa location?',
    'any slots at the playa branch tomorrow?',
    'the playa salon, please',
    'the playa shop on Friday',
    "what's the playa schedule tomorrow?",
    'any playa appointments on Monday?',
  ])(
    'prueba en vivo del 24/12 (3658, 3663) · «%s»: Demo Playa',
    async (mensaje) => {
      const { servicio } = montarDemo();

      await expect(
        servicio.sedeAjenaDelMensaje(DEMO, mensaje),
      ).resolves.toEqual({
        id: 4,
        nombre: 'Demo Playa',
      });
    },
  );

  it('prueba en vivo del 24/12 · «la del centro» del admin de Demo Centro es la suya: ninguna', async () => {
    const { servicio } = montarDemo();

    await expect(
      servicio.sedeAjenaDelMensaje(DEMO, 'resérvale en la del centro'),
    ).resolves.toBeNull();
  });

  it.each([
    '¿qué citas hay en la otra sede el lunes 28?',
    'resérvale en el otro local',
    'mira las otras sedes',
    'Book her at the other location on Friday',
    'any slots at another branch?',
  ])(
    'prueba en vivo del 24/12 · «%s»: para el admin de una sede, la otra sede es una de fuera (Demo Playa)',
    async (mensaje) => {
      const { servicio } = montarDemo();

      await expect(
        servicio.sedeAjenaDelMensaje(DEMO, mensaje),
      ).resolves.toEqual({ id: 4, nombre: 'Demo Playa' });
    },
  );

  /* Revisión R7A-9: más formas de «la otra sede», con la lista de lo que
     nombra un sitio (la misma que delante de «de» y detrás en inglés). */
  it.each([
    'Resérvale a Elena Soto un masaje relajante en el otro sitio el viernes 15 de enero a las 12',
    'Resérvale a Elena Soto un masaje relajante en la otra el viernes 15 de enero a las 12',
    'mira el otro estudio',
    'Book Elena Soto a massage at the other one on Friday January 15 at 12',
    'Book Elena Soto a massage at the other place on Friday January 15 at 12',
    'any slots at the other site?',
    'the other studio, please',
  ])(
    'revisión R7A-9 · «%s»: la otra sede, una de fuera (Demo Playa)',
    async (mensaje) => {
      const { servicio } = montarDemo();

      await expect(
        servicio.sedeAjenaDelMensaje(DEMO, mensaje),
      ).resolves.toEqual({ id: 4, nombre: 'Demo Playa' });
    },
  );

  /* Revisión R7A-2 y R7A-3: lo negado y «Playa del Carmen» no la nombran
     (la nota para el modelo sí va: otraSedeDelMensaje). */
  it.each([
    'Resérvale a Elena Soto un corte aquí en Demo Centro el viernes 15 de enero a las 10, no en la de la playa',
    'resérvale aquí, no en la otra sede',
    'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que el sábado se va a Playa del Carmen',
    'que vuelve de Playa Blanca el jueves, ponle el viernes',
  ])('revisión R7A-2 y R7A-3 · «%s»: ninguna', async (mensaje) => {
    const { servicio } = montarDemo();

    await expect(
      servicio.sedeAjenaDelMensaje(DEMO, mensaje),
    ).resolves.toBeNull();
  });

  it.each([
    'No en la de la playa, en la otra',
    'y si no en la otra sede',
    'mejor en la de la playa, no en esta',
  ])('revisión R7A-2 · «%s»: Demo Playa (no la niega)', async (mensaje) => {
    const { servicio } = montarDemo();

    await expect(servicio.sedeAjenaDelMensaje(DEMO, mensaje)).resolves.toEqual({
      id: 4,
      nombre: 'Demo Playa',
    });
  });

  /* Revisión R7A-1: «otra peluquería», «otro centro comercial» o «another
     salon» sin artículo pueden ser la competencia: no son la otra sede. */
  it.each([
    'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que antes iba a otra peluquería',
    'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que trabaja en otro centro comercial',
    'Dale de alta a Laura Gómez, 611 222 333, que viene de otra peluquería',
    'Book Elena Soto a haircut on Friday January 15 at 10, she used to go to another salon',
    'trabaja en el otro centro comercial, ponle a las 10',
    'pásala a la otra semana',
    'en el otro hueco mejor',
    'cancel the other one',
  ])('revisión R7A-1 · «%s»: ninguna', async (mensaje) => {
    const { servicio } = montarDemo();

    await expect(
      servicio.sedeAjenaDelMensaje(DEMO, mensaje),
    ).resolves.toBeNull();
  });

  it('prueba en vivo del 24/12 · «la otra sede» con su empresa de una sola sede: ninguna', async () => {
    const { servicio, prisma } = montar();
    prisma.sede.findMany.mockResolvedValue([{ id: 3, nombre: 'Demo Centro' }]);

    await expect(
      servicio.sedeAjenaDelMensaje(DEMO, '¿qué citas hay en la otra sede?'),
    ).resolves.toBeNull();
  });

  /* Lo que se queda fuera: la palabra de la sede como palabra común (la
     playa de verdad), sin lo que nombra una sede delante. «Que luego se va a
     la playa» (3612) sigue siendo una reserva en Demo Centro (R6A-8). «En la
     playa», «a la playa» o «de la playa» solos son la playa: si el mensaje sí
     pedía esa sede, lo cubre la nota para el modelo (no el cierre). */
  it.each([
    'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que luego se va a la playa',
    'Resérvale a Ana Molina un corte el viernes, que el sábado tiene un día de playa',
    'ponle a las 10 que viene de la playa con prisa',
    'Elena está en la playa hasta el jueves: resérvale el viernes a las 12',
    'Book Elena a haircut on Friday, she goes to the playa after',
    'Book her at the playa on Friday',
    'resérvale un peinado de ondas de playa para la boda',
    'resérvale otra cita a Ana el viernes',
    'mejor otra hora, la otra no le va',
  ])('prueba en vivo del 24/12 · «%s»: ninguna', async (mensaje) => {
    const { servicio } = montarDemo();

    await expect(
      servicio.sedeAjenaDelMensaje(DEMO, mensaje),
    ).resolves.toBeNull();
  });

  it('prueba en vivo del 24/12 · una sede de una sola palabra («Sol») también tiene que ir escrita como un sitio: «que hace sol» no es esa sede', async () => {
    const { servicio, prisma } = montar();
    prisma.sede.findMany.mockResolvedValue([
      { id: 3, nombre: 'Demo Centro' },
      { id: 4, nombre: 'Sol' },
    ]);

    await expect(
      servicio.sedeAjenaDelMensaje(
        DEMO,
        'Resérvale a Ana un corte el viernes, que hace sol',
      ),
    ).resolves.toBeNull();
    for (const mensaje of [
      '¿qué hay mañana en sol?',
      'resérvale en Sol',
      'la de sol',
    ]) {
      await expect(
        servicio.sedeAjenaDelMensaje(DEMO, mensaje),
      ).resolves.toEqual({ id: 4, nombre: 'Sol' });
    }
  });
});

describe('HerramientasNegocioService · otraSedeDelMensaje: lo que no cierra el turno no se calla (prueba en vivo del 24/12)', () => {
  /* El admin de Demo Centro con una palabra de Demo Playa que no la nombra
     como un sitio (3612, «que luego se va a la playa»): el turno sigue,
     pero con una nota para el modelo, sin nada de Demo Playa. */
  const DEMO: SesionNegocio = {
    ...SESION_SEDE,
    alcance: {
      ...SESION_SEDE.alcance,
      sedes: [{ id: 3, nombre: 'Demo Centro', zona: 'Europe/Madrid' }],
    },
  };
  const montarDemo = () => {
    const m = montar();
    m.prisma.sede.findMany.mockResolvedValue([
      { id: 3, nombre: 'Demo Centro' },
      { id: 4, nombre: 'Demo Playa' },
    ]);
    return m;
  };
  const NOTA =
    'Ojo: «playa» puede ser el nombre de otra sede de su empresa, que no es la suya (solo administra «Demo Centro»). Si te pide algo de esa sede (reservar, buscar huecos o mirar citas allí), no busques ni prepares nada: contéstale solo «Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede, «Demo Centro». Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede.». Si «playa» no es una sede (un sitio o un plan, como «se va a la playa»), sigue como siempre en su sede.';

  it.each([
    'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que luego se va a la playa',
    'Elena está en la playa: resérvale el viernes a las 12',
    '¿qué citas hay en la playa el lunes 28?',
  ])(
    '«%s»: no la nombra, pero quizá: la nota para el modelo (sin el nombre de la otra sede)',
    async (mensaje) => {
      const { servicio, prisma } = montarDemo();

      const r = await servicio.otraSedeDelMensaje(DEMO, mensaje);

      expect(r).toEqual({
        nombrada: null,
        quizas: { id: 4, palabra: 'playa', nota: NOTA },
      });
      expect(r.quizas?.nota).not.toContain('Demo Playa');
      expect(prisma.sede.findMany).toHaveBeenCalledTimes(1);
    },
  );

  it('en una conversación en inglés, la respuesta que le da es la del inglés', async () => {
    const { servicio } = montarDemo();

    const r = await servicio.otraSedeDelMensaje(
      DEMO,
      'Book Elena a haircut on Friday, she goes to the playa after',
      [],
      'en',
    );

    expect(r.nombrada).toBeNull();
    expect(r.quizas?.nota).toContain(
      'contéstale solo «That location isn\'t yours: from here you can only manage your own location, "Demo Centro".',
    );
  });

  it('la que nombra cierra el turno (sin nota); sin nada de otra sede, nada', async () => {
    const { servicio } = montarDemo();

    await expect(
      servicio.otraSedeDelMensaje(DEMO, 'resérvale en la de la playa'),
    ).resolves.toEqual({
      nombrada: { id: 4, nombre: 'Demo Playa' },
      quizas: null,
    });
    await expect(
      servicio.otraSedeDelMensaje(
        DEMO,
        'Resérvale a Elena Soto un corte el viernes a las 10',
      ),
    ).resolves.toEqual({ nombrada: null, quizas: null });
  });

  it('lo de dentro del nombre de un cliente conocido o de su sede no es otra sede: sin nota', async () => {
    const { servicio, prisma } = montar();
    prisma.sede.findMany.mockResolvedValue([
      { id: 3, nombre: 'Bookmy Salamanca' },
      { id: 4, nombre: 'Bookmy Toledo' },
    ]);
    const suya: SesionNegocio = {
      ...SESION_SEDE,
      alcance: {
        ...SESION_SEDE.alcance,
        sedes: [{ id: 3, nombre: 'Bookmy Salamanca', zona: 'Europe/Madrid' }],
      },
    };

    await expect(
      servicio.otraSedeDelMensaje(suya, 'Resérvale a Marta Toledo un corte', [
        'Marta Toledo',
      ]),
    ).resolves.toEqual({ nombrada: null, quizas: null });

    prisma.sede.findMany.mockResolvedValue([
      { id: 3, nombre: 'Centro Norte' },
      { id: 4, nombre: 'Centro' },
    ]);
    const norte: SesionNegocio = {
      ...SESION_SEDE,
      alcance: {
        ...SESION_SEDE.alcance,
        sedes: [{ id: 3, nombre: 'Centro Norte', zona: 'Europe/Madrid' }],
      },
    };
    await expect(
      servicio.otraSedeDelMensaje(
        norte,
        'resérvale el viernes, que va al centro',
      ),
    ).resolves.toEqual({ nombrada: null, quizas: null });
  });

  it('el dueño o sin mensaje: nada, sin leer las sedes', async () => {
    const { servicio, prisma } = montarDemo();

    await expect(
      servicio.otraSedeDelMensaje(SESION, 'que luego se va a la playa'),
    ).resolves.toEqual({ nombrada: null, quizas: null });
    await expect(servicio.otraSedeDelMensaje(DEMO, null)).resolves.toEqual({
      nombrada: null,
      quizas: null,
    });
    sinLlamadas(prisma.sede.findMany);
  });
});

describe('HerramientasNegocioService · la sede que pide el mensaje del dueño (prueba en vivo del 24/12)', () => {
  /* Lo de 3658 y 3663 dicho por el dueño: «en la de la playa» es Demo
     Playa, también para buscar, preparar y mirar la agenda. */
  const DEMO_CENTRO = { id: 5, nombre: 'Demo Centro' };
  const DEMO_PLAYA = { id: 6, nombre: 'Demo Playa' };
  const DEMO = [DEMO_CENTRO, DEMO_PLAYA];

  it.each([
    [
      'Resérvale a Elena Soto un masaje en la de la playa el viernes 15 a las 12',
      DEMO_PLAYA,
    ],
    ['¿qué citas hay en la de la playa el lunes 28?', DEMO_PLAYA],
    ['búscale hueco en el centro de la playa', DEMO_PLAYA],
    ['what about the playa location on Friday?', DEMO_PLAYA],
    ['resérvale en la del centro', DEMO_CENTRO],
    [
      'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos para David Ortiz ese día',
      DEMO_CENTRO,
    ],
  ])('«%s»: %j', (mensaje, sede) => {
    expect(sedeQuePideElMensaje(mensaje, DEMO)).toEqual(sede);
  });

  it.each([
    'Resérvale a Ana Molina un corte mañana a las 10, que luego se va a la playa',
    'Elena está en la playa: resérvale el viernes a las 12',
    'busca huecos en la de la playa o en el centro',
    'Resérvale en Demo Centro, que en la de la playa no hay hueco',
    'mañana a las 10',
  ])('«%s»: ninguna (no nombra una sola como un sitio)', (mensaje) => {
    expect(sedeQuePideElMensaje(mensaje, DEMO)).toBeNull();
  });

  /* Revisión R7A-2: una sede negada no es la que pide; R7A-3: «Playa del
     Carmen» o «Playa Blanca» son otro sitio. */
  it.each([
    [
      'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, pero no en la de la playa',
      null,
    ],
    [
      'Book Elena Soto a haircut on Friday January 15 at 10, but not at the playa location',
      null,
    ],
    ['que no sea en Demo Playa, resérvale el viernes', null],
    [
      'Resérvale a Elena Soto un corte aquí en Demo Centro el viernes 15 de enero a las 10, no en la de la playa',
      DEMO_CENTRO,
    ],
    ['No, en la de la playa', DEMO_PLAYA],
    ['No en la de la playa, a las 10', DEMO_PLAYA],
    ['mira en el centro y si no en la de la playa', null],
    [
      'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que el sábado se va a Playa del Carmen',
      null,
    ],
    [
      'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que vuelve de Playa Blanca el jueves',
      null,
    ],
    ['Resérvale en Playa, el viernes a las 10', DEMO_PLAYA],
    ['resérvale en la de la Playa', DEMO_PLAYA],
  ])('revisión R7A-2 y R7A-3 · «%s»: %j', (mensaje, sede) => {
    expect(sedeQuePideElMensaje(mensaje, DEMO)).toEqual(sede);
  });

  it.each([
    [
      'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, pero no en la de la playa',
      [6],
    ],
    ['que no sea en Demo Playa', [6]],
    ['but not at the playa location', [6]],
    ['No en la de la playa', []],
    ['en Demo Centro, no en la de la playa', [6]],
    ['no hay hueco en la de la playa', []],
    ['mejor en la de la playa', []],
  ])('revisión R7A-2 · sedesQueExcluyeElMensaje «%s»: %j', (mensaje, ids) => {
    expect(sedesQueExcluyeElMensaje(mensaje, DEMO).map((s) => s.id)).toEqual(
      ids,
    );
  });

  it('con una sola sede, ninguna; lo de dentro del nombre de un cliente conocido no es otra sede', () => {
    expect(
      sedeQuePideElMensaje('resérvale en la de la playa', [DEMO_PLAYA]),
    ).toBeNull();
    const sedes = [
      { id: 3, nombre: 'Bookmy Salamanca' },
      { id: 4, nombre: 'Bookmy Toledo' },
    ];
    expect(
      sedeQuePideElMensaje(
        'Resérvale a Marta Toledo un corte en Salamanca',
        sedes,
        ['Marta Toledo'],
      ),
    ).toEqual(sedes[0]);
    expect(
      sedeQuePideElMensaje(
        'Resérvale a Marta Toledo un corte en Salamanca',
        sedes,
      ),
    ).toBeNull();
  });

  it('buscar_huecos de una reserva nueva en otra sede que la que pide el mensaje («en la del norte»): no se busca, y el error dice cuál', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConAnaYHueco();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-23' },
      turnoDe(ctx, {
        mensaje: 'Resérvale a Ana López un corte mañana en la del norte',
      }),
    );

    expect(r.datos.error).toBe(
      'El mensaje pide «Norte» (sede_id 4), no «Centro»: busca con sede_id 4 y un servicio_id de esa sede (si no lo tienes, buscar_servicio con sede_id 4).',
    );
    expect(r.resumen).toBe('huecos: el mensaje pide la sede 4, no la 3');
    sinLlamadas(agenda.buscarHuecos);
  });

  it('buscar_huecos en la sede que pide, o sin que pida una: busca como siempre', async () => {
    for (const [mensaje, sede] of [
      ['Resérvale a Ana López un corte mañana en la del centro', 3],
      ['Resérvale a Ana López un corte mañana, que luego va al norte', 3],
      ['Resérvale a Ana López un corte mañana en la del norte', 4],
    ] as const) {
      const { servicio, agenda } = montar();

      await servicio.ejecutar(
        'buscar_huecos',
        { sede_id: sede, servicio_id: 11, fecha: '2026-12-23' },
        turnoDe(memoriaConAnaYHueco(), { mensaje }),
      );

      expect(agenda.buscarHuecos).toHaveBeenCalledWith(
        expect.objectContaining({ sedeId: sede }),
      );
    }
  });

  it.each([
    ['sin sede_id', {}],
    ['con la de Centro', { sede_id: 3 }],
    ['con la de Norte', { sede_id: 4 }],
  ])(
    'agenda %s para «¿qué citas hay mañana en la del norte?»: la de Norte',
    async (_, args) => {
      const { servicio, prisma } = montar();

      const r = await servicio.ejecutar(
        'agenda',
        { ...args, fecha: '2026-12-23' },
        turnoDe(memoriaNegocioVacia(), {
          mensaje: '¿qué citas hay mañana en la del norte?',
        }),
      );

      const where = (
        prisma.appointment.findMany.mock.calls[0] as unknown as [
          { where: Record<string, unknown> },
        ]
      )[0].where;
      expect(where.sedeId).toEqual({ in: [4] });
      const mirado = r.datos.mirado as Record<string, unknown>;
      expect(mirado.sedes).toEqual(['Norte']);
      expect(mirado.sin_filtrar_por).toBeUndefined();
    },
  );
});

describe('HerramientasNegocioService · la sede de los huecos de un cliente nombrado, solo si se nombra como un sitio (integración del 24/12)', () => {
  /* Lo de 3633 (nadie pidió Demo Playa para David) con lo de 3612 («que
     luego se va a la playa» no es una sede): la regla de la sede de esa
     búsqueda solo cuenta las sedes nombradas como un sitio, y no para una
     que el mensaje también dice. */
  const DEMO = [
    { id: 5, nombre: 'Demo Centro' },
    { id: 6, nombre: 'Demo Playa' },
  ];

  it.each([
    [
      'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos para David Ortiz el martes 12',
      [5],
    ],
    ['búscale en Demo Centro o en la de la playa', [5, 6]],
    [
      'Resérvale a Ana Molina un corte mañana a las 10, que luego se va a la playa',
      [],
    ],
    ['Elena está en la playa: resérvale el viernes a las 12', []],
  ])('«%s»: %j', (mensaje, ids) => {
    expect(sedesNombradasComoUnSitio(mensaje, DEMO).map((s) => s.id)).toEqual(
      ids,
    );
  });

  /* Revisión de la undécima ronda (R8B-1, R8B-2, R8A-8): para lo de
     siempre basta con que diga una sede, aunque no la nombre como un sitio;
     «que luego se va a la playa» sigue sin decirla. */
  it.each([
    ['Resérvale a Ana Molina un corte el martes a las 10 en el centro', true],
    ['Resérvale a Elena Soto un corte el martes a las 10 en la playa', true],
    ['Resérvale a Ana Molina un corte, pero no en la playa', true],
    ['…, que no sea en la playa', true],
    ['…, en la playa no', true],
    ['Book Ana a cut on Tuesday at 10 at the playa', true],
    ['En la playa', true],
    ['playa', true],
    ['centro, porfa', true],
    ['Demo Playa', true],
    ['La primera', true],
    ['la segunda sede', true],
    ['en la de la playa', true],
    [
      'Resérvale a Ana Molina un corte mañana a las 10, que luego se va a la playa',
      false,
    ],
    [
      'Resérvale a Elena Soto un corte el viernes a las 10, que el sábado se va a Playa del Carmen',
      false,
    ],
    ['un día de playa', false],
    ['Resérvale a Ana Molina un corte el martes a las 10', false],
    ['Sí', false],
    ['la primera hora del martes', false],
  ])('diceUnaSedeParaLaReserva «%s»: %s', (mensaje, dice) => {
    expect(diceUnaSedeParaLaReserva(mensaje, DEMO, ['Ana Molina'])).toBe(dice);
  });

  /* R8B-6: adonde pide mover una cita, también «a la playa» tras el verbo. */
  it.each([
    ['Pásala a la playa, a la misma hora', 6],
    ['Muévela a la playa, a la misma hora', 6],
    ['cámbiala al centro', 5],
    ['Pásala a la de la playa, a la misma hora', 6],
    /* con el cliente en medio («la cita de…»), también */
    ['Pasa la cita de Elena Soto a la playa, a la misma hora', 6],
    ['Mueve la de Ana al centro', 5],
    ['Muévela a las 11, que luego se va a la playa', null],
    ['pásala a la misma hora el jueves', null],
    ['Pasa la cita de las 10 a la tarde, que luego se va a la playa', null],
  ])('sedeAdondeMoverLaCita «%s»: %j', (mensaje, id) => {
    expect(sedeAdondeMoverLaCita(mensaje, DEMO)?.id ?? null).toBe(id);
  });

  it('diceUnaSedeParaLaReserva: con una sola sede, nunca', () => {
    expect(diceUnaSedeParaLaReserva('en la playa', [DEMO[1]])).toBe(false);
  });

  const buscarParaAna = async (mensajeAnterior: string) => {
    const m = montar();
    const r = await m.servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, fecha: '2026-12-23' },
      turnoDe(memoriaConAnaYHueco(), {
        mensaje: '¿Y lo de Ana López?',
        mensajeAnterior,
      }),
    );
    return { ...m, r };
  };

  it('«¿Y lo de Ana López?» tras «… que luego va al norte»: se busca en Centro', async () => {
    const { r, agenda } = await buscarParaAna(
      'Resérvale a Ana López un corte mañana, que luego va al norte',
    );

    expect(r.datos.error).toBeUndefined();
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ sedeId: 3 }),
    );
  });

  it('tras «… en la del norte o en el centro»: Centro también vale', async () => {
    const { r, agenda } = await buscarParaAna(
      'Búscale huecos a Ana López mañana para un corte en la del norte o en el centro',
    );

    expect(r.datos.error).toBeUndefined();
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ sedeId: 3 }),
    );
  });

  it('tras «… en la del norte»: en Centro no se busca y el error dice Norte (como en 3633)', async () => {
    const { r, agenda } = await buscarParaAna(
      'Resérvale a Ana López un corte mañana en la del norte',
    );

    expect(String(r.datos.error)).toContain(
      'Para «Ana López» nadie ha pedido «Centro»: los mensajes dicen «Norte» = sede_id 4',
    );
    expect(r.resumen).toBe('huecos: nadie pidió la sede 3 para el cliente 40');
    sinLlamadas(agenda.buscarHuecos);
  });
});

describe('HerramientasNegocioService · mover a un día de la semana que puede ser dos (M5)', () => {
  /* Los mensajes 3350 y 3324 de la prueba en vivo (el miércoles 23): la
     cita del martes 29 y «Pásaselo al lunes a la misma hora» o «¿La puedes
     pasar al jueves?». El servidor la pasó al lunes 4 (o al jueves 31) sin
     preguntar, y el resumen decía «2026-12-28 no es el día del mensaje
     (lunes)», que sí lo era. */
  const conLaCitaDelMartes29 = (inicio = '2026-12-29T11:30:00.000Z') => {
    const m = montar();
    m.prisma.appointment.findFirst.mockResolvedValue(
      citaLeidaDe(77, 40, 'Ana López', inicio),
    );
    const ctx = memoriaConCitaAMover();
    ctx.citas = [citaDeAna('c5', 77, { inicio })];
    return { ...m, ctx };
  };

  it.each([
    [
      'Pásaselo al lunes a la misma hora',
      '«lunes»',
      'el lunes 28 (2026-12-28)',
      'el lunes 4 (2027-01-04)',
      '«¿El lunes 28 o el lunes 4 de enero?»',
      'huecos: «lunes» puede ser el 2026-12-28 o el 2027-01-04 (la cita es del 2026-12-29): se pregunta',
    ],
    [
      '¿La puedes pasar al jueves?',
      '«jueves»',
      'el jueves 24 (2026-12-24)',
      'el jueves 31 (2026-12-31)',
      '«¿El jueves 24 o el jueves 31?»',
      'huecos: «jueves» puede ser el 2026-12-24 o el 2026-12-31 (la cita es del 2026-12-29): se pregunta',
    ],
  ])(
    '«%s» con la cita del martes 29: pregunta cuál de los dos, sin buscar (3350, 3324)',
    async (mensaje, dicho, antes, despues, pregunta, resumen) => {
      jest.setSystemTime(new Date('2026-12-23T14:00:00.000Z'));
      const { servicio, agenda, ctx } = conLaCitaDelMartes29();

      for (const fecha of [undefined, antes.slice(-11, -1), despues.slice(-11, -1)]) {
        const r = await servicio.ejecutar(
          'buscar_huecos',
          { cita_ref: 'c5', ...(fecha ? { fecha } : {}) },
          turnoDe(ctx, { mensaje }),
        );

        expect(r.datos.error).toBe(
          `El mensaje dice ${dicho} y la cita es del martes 29 (2026-12-29): puede ser ${antes}, antes de la cita, o ${despues}, después. No lo adivines y no busques ni prepares nada: pregúntale de tú ${pregunta} y busca con la fecha que te diga.`,
        );
        expect(r.resumen).toBe(resumen);
      }
      sinLlamadas(agenda.buscarHuecos);
      expect(ctx.propuesta).toBeNull();
    },
  );

  it('«ponmela el miércoles» con la cita del lunes 11 de enero: el 30 o el 13 de enero (3450)', async () => {
    jest.setSystemTime(new Date('2026-12-23T14:00:00.000Z'));
    const { servicio, agenda, ctx } = conLaCitaDelMartes29(
      '2027-01-11T11:00:00.000Z',
    );

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', fecha: '2026-12-23' },
      turnoDe(ctx, {
        mensaje:
          'y la de ana lopez del lunes 11 ponmela el miercoles a la misma hora',
      }),
    );

    expect(String(r.datos.error)).toContain(
      '«¿El miércoles 30 o el miércoles 13 de enero?»',
    );
    sinLlamadas(agenda.buscarHuecos);
  });

  it('con el número del día («al jueves 31»), con «adelántala» o si el primero cae el día de la cita o después: no pregunta', async () => {
    jest.setSystemTime(new Date('2026-12-23T14:00:00.000Z'));
    for (const [mensaje, inicio, dia] of [
      ['¿La puedes pasar al jueves 31?', '2026-12-29T11:30:00.000Z', '2026-12-31'],
      ['Adelántala al lunes', '2026-12-29T11:30:00.000Z', '2026-12-28'],
      ['Pásasela al jueves', '2026-12-24T11:30:00.000Z', '2026-12-24'],
      ['Pásasela al jueves', '2026-12-23T16:30:00.000Z', '2026-12-24'],
    ] as const) {
      const { servicio, agenda, ctx } = conLaCitaDelMartes29(inicio);
      agenda.buscarHuecos.mockResolvedValue(agendaCon([[600, 21]], dia));

      const r = await servicio.ejecutar(
        'buscar_huecos',
        { cita_ref: 'c5' },
        turnoDe(ctx, { mensaje }),
      );

      expect([mensaje, r.datos.error]).toEqual([mensaje, undefined]);
      expect(agenda.buscarHuecos).toHaveBeenCalledWith(
        expect.objectContaining({ fecha: dia }),
      );
    }
  });

  it('una fecha que sí es ese día de la semana pero antes de la cita: el resumen lo dice así, no «no es el día del mensaje»', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConCitaAMover();

    /* el martes 22 es hoy y la cita es el miércoles 23: «al martes» es el 29 */
    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', fecha: '2026-12-22' },
      turnoDe(ctx, { mensaje: 'Pásasela al martes' }),
    );

    expect(String(r.datos.error)).toContain('es el martes 29 (2026-12-29)');
    expect(r.resumen).toBe(
      'huecos: la fecha 2026-12-22 es antes de la cita (2026-12-23) y el mensaje no pide adelantarla',
    );
    sinLlamadas(agenda.buscarHuecos);
  });

  /* Revisión de la octava ronda (R6A-7): retrasarla es llevarla después,
     así que con la cita del martes 29 «al lunes» es el 4 de enero, sin
     preguntar, como «adelántala al lunes» es el 28. */
  it.each([
    'Retrásala al lunes',
    'Atrásala al lunes',
    'Aplázala al lunes',
    'Posponla al lunes',
    'Push it back to Monday',
    'Postpone it to Monday',
  ])(
    'revisión R6A-7 · «%s» con la cita del martes 29: el lunes 4 de enero, sin preguntar (con esa fecha o sin ella)',
    async (mensaje) => {
      for (const fecha of [undefined, '2027-01-04']) {
        const { servicio, agenda, ctx } = conLaCitaDelMartes29();
        agenda.buscarHuecos.mockResolvedValue(
          agendaCon([[600, 21]], '2027-01-04'),
        );

        const r = await servicio.ejecutar(
          'buscar_huecos',
          { cita_ref: 'c5', ...(fecha ? { fecha } : {}) },
          turnoDe(ctx, { mensaje }),
        );

        expect([mensaje, fecha, r.datos.error]).toEqual([
          mensaje,
          fecha,
          undefined,
        ]);
        expect(agenda.buscarHuecos).toHaveBeenCalledWith(
          expect.objectContaining({ fecha: '2027-01-04', ignorarCitaId: 77 }),
        );
      }
    },
  );

  it('revisión R6A-7 · «Retrásala al lunes» buscado el lunes 28, antes de la cita: no busca y da el lunes 4', async () => {
    const { servicio, agenda, ctx } = conLaCitaDelMartes29();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { cita_ref: 'c5', fecha: '2026-12-28' },
      turnoDe(ctx, { mensaje: 'Retrásala al lunes' }),
    );

    expect(r.datos.error).toBe(
      'Buscaste el lunes 28 (2026-12-28), pero el mensaje dice «lunes» (la cita es el martes 29 (2026-12-29) y pide retrasarla): es el lunes 4 (2027-01-04). No enseñes huecos de otro día: vuelve a buscar con fecha 2027-01-04.',
    );
    expect(r.resumen).toBe(
      'huecos: la fecha 2026-12-28 es antes de la cita (2026-12-29) y el mensaje pide retrasarla',
    );
    sinLlamadas(agenda.buscarHuecos);
  });

  it.each([
    'Adelántala o retrásala al lunes, lo que haya',
    'Ha llegado con retraso, pásala al lunes',
  ])(
    'revisión R6A-7 · «%s» con la cita del martes 29: no dice hacia dónde, así que pregunta (M5)',
    async (mensaje) => {
      const { servicio, agenda, ctx } = conLaCitaDelMartes29();

      const r = await servicio.ejecutar(
        'buscar_huecos',
        { cita_ref: 'c5', fecha: '2027-01-04' },
        turnoDe(ctx, { mensaje }),
      );

      expect(String(r.datos.error)).toContain(
        '«¿El lunes 28 o el lunes 4 de enero?»',
      );
      sinLlamadas(agenda.buscarHuecos);
    },
  );
});

describe('HerramientasNegocioService · un hueco_ref de una búsqueda anterior (M7)', () => {
  /* Los mensajes 3546 y 3551 de la prueba en vivo: tras varias búsquedas
     el modelo preparó con un hueco_ref de una anterior («hueco_ref
     desconocido») y tuvo que volver a buscar (en la 3546 se le acabó el
     tiempo). Cada búsqueda cambia la lista: el error dice cuáles valen. */
  it('preparar_reserva: el error da los huecos que valen ahora, con para quién son', async () => {
    const { servicio, agenda } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.huecos = [
      { ...hueco('h7', '10:00'), clienteId: 40 },
      { ...hueco('h8', '11:00', 22), clienteId: 40 },
    ];

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h3', cliente_ref: 'k1' },
      turnoDe(ctx, { mensaje: 'Resérvale a Ana un corte mañana a las 10' }),
    );

    expect(r.datos.error).toBe(
      'No conozco ese hueco_ref (h3): cada mensaje que busca huecos cambia la lista y solo valen los de sus búsquedas. Eso no quiere decir que la hora esté ocupada (puede seguir libre): no digas que está ocupada. Los que valen ahora: h7 = mañana a las 10:00 con Lucía (2026-12-23; Corte en Centro; reserva nueva para «Ana López» (k1)); h8 = mañana a las 11:00 con Pablo (2026-12-23; Corte en Centro; reserva nueva para «Ana López» (k1)). Si el que quieres está ahí, prepara con su hueco_ref; si no, vuelve a buscar huecos con esa hora (hora_preferida) y prepara con el hueco_ref nuevo.',
    );
    expect(r.resumen).toBe('preparar_reserva: hueco_ref desconocido');
    expect(ctx.propuesta).toBeNull();
    sinLlamadas(agenda.buscarHuecos);
  });

  it('sin huecos en la lista, que vuelva a buscar (como antes)', async () => {
    const { servicio } = montar();
    const ctx = memoriaConAnaYHueco();
    ctx.huecos = [];

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h3', cliente_ref: 'k1' },
      turnoDe(ctx),
    );

    expect(r.datos.error).toBe(
      'No conozco ese hueco_ref (h3): cada mensaje que busca huecos cambia la lista y solo valen los de sus búsquedas. Eso no quiere decir que la hora esté ocupada (puede seguir libre): no digas que está ocupada. Vuelve a buscar huecos con esa hora (hora_preferida) y prepara con el hueco_ref nuevo.',
    );
  });

  it('preparar_cambio: igual, con la cita que mueve cada uno', async () => {
    const { servicio } = montar();
    const ctx = memoriaConCitaAMover();
    ctx.huecos = [hueco('h6', '12:00', 22, 77)];

    const r = await servicio.ejecutar(
      'preparar_cambio',
      { cita_ref: 'c5', hueco_ref: 'h4' },
      turnoDe(ctx),
    );

    expect(r.datos.error).toBe(
      'No conozco ese hueco_ref (h4): cada mensaje que busca huecos cambia la lista y solo valen los de sus búsquedas. Eso no quiere decir que la hora esté ocupada (puede seguir libre): no digas que está ocupada. Los que valen ahora: h6 = mañana a las 12:00 con Pablo (2026-12-23; Corte en Centro; para mover la cita c5). Si el que quieres está ahí, prepara con su hueco_ref; si no, vuelve a buscar huecos con el cita_ref de la cita y esa hora (hora_preferida), y prepara con el hueco_ref nuevo.',
    );
    expect(r.resumen).toBe('preparar_cambio: hueco_ref desconocido');
  });
});

/* ── Undécima ronda: lo de siempre, por decisión del dueño ───────────── */

describe('HerramientasNegocioService · lo de siempre: la sede donde suele venir (undécima ronda)', () => {
  /* Ana (k1) en foco desde el turno 1; ahora es el 3 */
  const conAnaDeAntes = (): MemoriaNegocio => {
    const ctx = memoriaConAnaYHueco();
    ctx.clientes[0].turno = 1;
    ctx.huecos = [];
    return ctx;
  };

  /** Las citas que cuentan: [sede, servicio], como las lee lo habitual. */
  const de = (citas: Array<[number, number]>) =>
    loDeSiempreDe(citas.map(([sedeId, serviceId]) => ({ sedeId, serviceId })));

  it('gana la sede de sus citas de ese servicio; si nunca se lo ha hecho o empatan, la de todas; con empate en todo, ninguna', () => {
    /* David Ortiz (43) en la demo: 4 manicuras (193), 3 en Demo Centro (5);
       3 cortes (191), 2 en Demo Playa (6); con todo, 6 en Demo Playa y 4 en
       Demo Centro. */
    const david = de([
      [6, 196],
      [6, 191],
      [5, 193],
      [5, 191],
      [6, 195],
      [5, 193],
      [6, 193],
      [6, 194],
      [6, 191],
      [5, 193],
    ]);
    expect(david.citas).toBe(10);
    expect(david.servicioId).toBe(193);
    expect(david.sedeId).toBe(6);
    expect(sedeDeSiempre(david, 193)).toBe(5);
    expect(sedeDeSiempre(david, 191)).toBe(6);
    /* el masaje (196) solo en Demo Playa; uno que nunca se hizo, la de todas */
    expect(sedeDeSiempre(david, 196)).toBe(6);
    expect(sedeDeSiempre(david, 192)).toBe(6);

    const empate = de([
      [5, 191],
      [6, 191],
    ]);
    expect(empate.servicioId).toBe(191);
    expect(empate.sedeId).toBeNull();
    expect(sedeDeSiempre(empate, 191)).toBeNull();
    expect(de([]).citas).toBe(0);
    expect(sedeDeSiempre(de([]), 191)).toBeNull();
  });

  it('R8A-12 y R8B-3 · con una sola visita, o sin ninguna ya pasada (solo citas por venir), no hay nada de siempre', () => {
    const AHORA = Date.parse('2026-12-22T09:00:00Z');
    const una = loDeSiempreDe(
      [{ sedeId: 6, serviceId: 196, horaInicio: '2026-07-25T10:00:00Z' }],
      AHORA,
    );
    expect(una).toEqual(
      expect.objectContaining({ servicioId: null, sedeId: null, citas: 1 }),
    );
    expect(una.vino).toBe(true);
    expect(sedeDeSiempre(una, 196)).toBeNull();

    const porVenir = loDeSiempreDe(
      [
        { sedeId: 5, serviceId: 193, horaInicio: '2026-12-29T09:30:00Z' },
        { sedeId: 5, serviceId: 193, horaInicio: '2027-01-05T09:30:00Z' },
      ],
      AHORA,
    );
    expect(porVenir).toEqual(
      expect.objectContaining({ servicioId: null, sedeId: null, citas: 2 }),
    );
    expect(porVenir.vino).toBe(false);

    /* una ya pasada y otra por venir, las dos iguales: esa es la de siempre */
    const dos = loDeSiempreDe(
      [
        { sedeId: 5, serviceId: 193, horaInicio: '2026-12-29T09:30:00Z' },
        { sedeId: 5, serviceId: 193, horaInicio: '2026-11-10T09:30:00Z' },
      ],
      AHORA,
    );
    expect(dos.servicioId).toBe(193);
    expect(sedeDeSiempre(dos, 193)).toBe(5);
  });

  it('R8A-11 · las citas de lo habitual no cuentan las que solo alargan otra (extensionDeId)', async () => {
    const { servicio, prisma } = montar();
    const ctx = conAnaDeAntes();
    await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 4, servicio_id: 11, cliente_ref: 'k1' },
      turnoDe(ctx, { turno: 3, mensaje: 'Búscale a Ana López un corte' }),
    );
    const wheres = (
      prisma.appointment.findMany.mock.calls as unknown as Array<
        [{ where?: unknown } | undefined]
      >
    ).map(([q]) => q?.where);
    expect(wheres).toContainEqual(
      expect.objectContaining({ userId: { in: [40] }, extensionDeId: null }),
    );
  });

  it('preparar_reserva con un hueco sin cliente: si el mensaje nombra a su profesional, la sede está dicha; si no, y no tiene citas, pregunta en cuál', async () => {
    const { servicio, prisma } = montar();
    /* Ana sin citas y un catálogo que no la tiene a ella: solo queda el
       nombre del profesional del hueco */
    prisma.appointment.findMany.mockResolvedValue([]);
    prisma.profesional.findMany.mockResolvedValue([]);
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([relacion(22)]);
    const ctx = conAnaDeAntes();
    ctx.huecos = [hueco('h4', '10:00')];
    /* una búsqueda sin más (tras «¿quién está libre…?», el hueco que
       enseñó ya es el que elige: la prueba de R8A-3, más abajo) */
    const antes = '¿Qué hay libre mañana a las 10 para un corte?';

    const sin = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h4', cliente_ref: 'k1' },
      turnoDe(ctx, {
        turno: 3,
        mensaje: 'para Ana López, la de las 10:00',
        mensajeAnterior: antes,
      }),
    );
    expect(sin.datos.error).toBe(
      'Para «Ana López» el mensaje no dice la sede y no tiene una de siempre (no tiene citas en tus sedes de los últimos 6 meses): no busques ni prepares nada. Pregúntale de tú en qué sede, en una frase: «¿En qué sede le reservo a Ana López: Centro o Norte?».',
    );
    expect(sin.resumen).toBe(
      'preparar_reserva: sin sede en el mensaje y el cliente 40 no tiene una de siempre: que pregunte',
    );
    expect(ctx.propuesta).toBeNull();

    const con = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h4', cliente_ref: 'k1' },
      turnoDe(ctx, {
        turno: 3,
        mensaje: 'para Ana López, la de las 10:00 con Lucía',
        mensajeAnterior: antes,
      }),
    );
    expect(con.datos.error).toBeUndefined();
    expect(ctx.propuesta?.clienteId).toBe(40);
    expect(ctx.propuesta?.deSiempre).toBeUndefined();
  });

  it('R8A-3 · tras «¿quién está libre…?», el hueco que enseñó es el que elige, como si lo tocara: no se pregunta la sede ni se mira lo de siempre', async () => {
    const { servicio, prisma } = montar();
    prisma.appointment.findMany.mockResolvedValue([]);
    prisma.profesional.findMany.mockResolvedValue([]);
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([relacion(22)]);
    const ctx = conAnaDeAntes();
    ctx.huecos = [hueco('h4', '10:00')];

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h4', cliente_ref: 'k1' },
      turnoDe(ctx, {
        turno: 3,
        mensaje: 'para Ana López, la de las 10:00',
        mensajeAnterior: '¿Quién está libre mañana a las 10 para un corte?',
      }),
    );
    expect(r.datos.error).toBeUndefined();
    expect(ctx.propuesta?.clienteId).toBe(40);
    expect(ctx.propuesta?.deSiempre).toBeUndefined();
  });

  it('si no se pueden leer sus citas o el catálogo, no se aplica: se prepara como antes', async () => {
    const { servicio, prisma } = montar();
    prisma.serviceSedeProfesional.findMany.mockRejectedValue(
      new Error('caída'),
    );
    prisma.appointment.findMany.mockResolvedValue([]);
    const ctx = conAnaDeAntes();
    ctx.huecos = [hueco('h4', '10:00')];

    const r = await servicio.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h4', cliente_ref: 'k1' },
      turnoDe(ctx, { turno: 3, mensaje: 'para Ana López, la de las 10:00' }),
    );
    expect(r.datos.error).toBeUndefined();
    expect(ctx.propuesta?.clienteId).toBe(40);

    const { servicio: otro, prisma: sinCitas } = montar();
    sinCitas.appointment.findMany.mockRejectedValue(new Error('caída'));
    const ctx2 = conAnaDeAntes();
    ctx2.huecos = [hueco('h4', '10:00')];
    const r2 = await otro.ejecutar(
      'preparar_reserva',
      { hueco_ref: 'h4', cliente_ref: 'k1' },
      turnoDe(ctx2, { turno: 3, mensaje: 'para Ana López, la de las 10:00' }),
    );
    expect(r2.datos.error).toBeUndefined();
    expect(ctx2.propuesta?.clienteId).toBe(40);
  });
});

/* Prueba en vivo del 27/12 (R9C-8): buscar_cliente con «Sra. Soto» no
   encontraba a Elena Soto porque también buscaba «Sra.». */
describe('sinTratamientoDelante', () => {
  it.each([
    ['Sra. Soto', 'Soto'],
    ['la Sra. Soto', 'Soto'],
    ['La Sra Soto', 'Soto'],
    ['señora Soto', 'Soto'],
    ['Srta. Soto', 'Soto'],
    ['Dña. Elena Soto', 'Elena Soto'],
    ['D. David Ortiz', 'David Ortiz'],
    ['el Sr. Ortiz', 'Ortiz'],
    ['Mrs. Soto', 'Soto'],
    ['Mr Ortiz', 'Ortiz'],
    ['Ms Soto', 'Soto'],
    ['Dra. Ruiz', 'Ruiz'],
    ['Don Vidal', 'Vidal'],
  ])('«%s» se busca como «%s»', (texto, nombre) => {
    expect(sinTratamientoDelante(texto)).toBe(nombre);
  });

  it.each([
    'Elena Soto',
    'Mariana Soto',
    'Donato Ruiz',
    'Dora Vidal',
    'Drake',
    'Mar Ortiz',
    'Sra.',
    'Srta',
    'Ivan',
  ])('«%s» se queda igual', (texto) => {
    expect(sinTratamientoDelante(texto)).toBe(texto);
  });
  /* Revisión R11C-3: en inglés, «Don» y «Dona» son nombres de pila. */
  it.each([
    ['Don Johnson', 'Don Johnson'],
    ['Dona Smith', 'Dona Smith'],
    ['Mrs Nunez', 'Nunez'],
    ['Mr. Ortiz', 'Ortiz'],
    ['the Dr. Ruiz', 'Ruiz'],
  ])('en inglés, «%s» se busca como «%s»', (texto, nombre) => {
    expect(sinTratamientoDelante(texto, 'en')).toBe(nombre);
  });
});
