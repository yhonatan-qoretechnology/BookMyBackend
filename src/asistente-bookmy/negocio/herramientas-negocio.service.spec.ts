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
import { SesionNegocio, TarjetaNegocio } from './asistente-negocio.tipos';
import {
  encajaServicio,
  HerramientasNegocioService,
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

function montar() {
  const prisma = {
    sede: { findMany: jest.fn().mockResolvedValue([]) },
    profesional: {
      findFirst: jest.fn().mockResolvedValue({ id: 21 }),
      findMany: jest.fn().mockResolvedValue([{ id: 21 }]),
    },
    serviceSedeProfesional: { findMany: jest.fn().mockResolvedValue([]) },
    users: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    appointment: {
      findFirst: jest.fn().mockResolvedValue(CITA_LEIDA),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const agenda = {
    buscarHuecos: jest.fn().mockResolvedValue(agendaCon([[600, 21]])),
  };
  const acciones = {
    clienteAccesible: jest.fn().mockResolvedValue(true),
    usuarioExistente: jest.fn().mockResolvedValue(null),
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

/** Memoria con Ana (k1) en foco y el hueco h2 de las 10:00 con Lucía. */
function memoriaConAnaYHueco(): MemoriaNegocio {
  const ctx = memoriaNegocioVacia();
  ctx.contador = 2;
  ctx.clientes = [{ ref: 'k1', ...ANA, deFuera: false, creadoAqui: false }];
  ctx.clienteFoco = 40;
  ctx.huecos = [hueco('h2', '10:00')];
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
  it('ver_negocio: una sede ajena se rechaza sin leer nada', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.ejecutar(
      'ver_negocio',
      { sede_id: 4 },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    expect(r.datos.error).toBe(
      'Esa sede no es la tuya: solo puedes trabajar con tu sede.',
    );
    sinLlamadas(prisma.sede.findMany, prisma.profesional.findMany);
  });

  it('buscar_huecos: una sede ajena se rechaza antes de mirar la agenda', async () => {
    const { servicio, agenda } = montar();

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 9, servicio_id: 11 },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(r.datos.error).toBe('Esa sede no es de tu negocio.');
    sinLlamadas(agenda.buscarHuecos);
  });

  it('buscar_huecos: un profesional que no puede gestionar se rechaza (admin de sede: los de su sede)', async () => {
    const { servicio, agenda, prisma } = montar();
    prisma.profesional.findFirst.mockResolvedValue(null);

    const r = await servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 11, profesional_id: 99 },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    expect(prisma.profesional.findFirst).toHaveBeenCalledWith({
      where: { id: 99, sedeId: 3 },
      select: { id: true },
    });
    expect(r.datos.error).toEqual(
      expect.stringContaining('no es de tu negocio'),
    );
    sinLlamadas(agenda.buscarHuecos);
  });

  it('agenda: una sede ajena se rechaza sin leer citas', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.ejecutar(
      'agenda',
      { sede_id: 4 },
      turnoDe(memoriaNegocioVacia(), { sesion: SESION_SEDE }),
    );

    expect(r.datos.error).toEqual(expect.any(String));
    sinLlamadas(prisma.appointment.findMany);
  });
});

describe('HerramientasNegocioService · buscar_huecos', () => {
  it('con antelación 0 y solo con los profesionales que puede gestionar', async () => {
    const { servicio, agenda, prisma } = montar();
    agenda.buscarHuecos.mockResolvedValue(
      agendaCon([
        [600, 21],
        [615, 99],
        [630, 21],
      ]),
    );
    prisma.profesional.findMany.mockResolvedValue([{ id: 21 }]);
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
      }),
    );
    expect(prisma.profesional.findMany).toHaveBeenCalledWith({
      where: { id: { in: [21, 99] }, sede: { empresaId: 5 } },
      select: { id: true },
    });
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
    expect(ctx.citaAMover).toBeNull();
    expect(r.datos.para_mover).toBe('c5');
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

    expect(r.datos.error).toBe('Esa cita ya no está pendiente ni confirmada.');
    sinLlamadas(agenda.buscarHuecos);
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

    expect(prisma.users.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          role: Role.CLIENT,
          OR: [
            { email: { equals: 'pedro@correo.es', mode: 'insensitive' } },
            {
              UserData: {
                email: { equals: 'pedro@correo.es', mode: 'insensitive' },
              },
            },
          ],
        },
      }),
    );
    expect(ctx.clientes).toEqual([
      {
        ref: 'k1',
        id: 60,
        nombre: 'Pedro Gil',
        contacto: '…222 · P***@Correo.es',
        deFuera: true,
        creadoAqui: false,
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

  it('un teléfono entero busca fuera por sus formas exactas', async () => {
    const { servicio, prisma } = montar();

    await servicio.ejecutar(
      'buscar_cliente',
      { texto: '+34 600 111 222' },
      turnoDe(memoriaNegocioVacia()),
    );

    expect(prisma.users.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          role: Role.CLIENT,
          OR: [
            {
              UserData: {
                phone: {
                  in: ['+34 600 111 222', '+34600111222', '34600111222'],
                },
              },
            },
          ],
        },
      }),
    );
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
    });
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'preparar_alta_cliente',
      ALTA,
      turnoDe(ctx),
    );

    expect(acciones.usuarioExistente).toHaveBeenCalledWith(
      'luis.gil@correo.es',
      '+34600999111',
    );
    expect(r.datos.ya_existe).toBe(true);
    expect(ctx.propuesta).toBeNull();
    expect(ctx.clienteFoco).toBe(40);
    expect(r.tarjetas[0]?.tipo).toBe('clientes');
    expect(JSON.stringify(r.datos)).not.toContain('600999111');
  });

  it('si ese email o teléfono es de una cuenta que no es de cliente, no hay alta', async () => {
    const { servicio, acciones } = montar();
    acciones.usuarioExistente.mockResolvedValue({
      id: 9,
      esCliente: false,
      nombre: '',
      telefono: null,
      email: 'x@y.es',
    });
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'preparar_alta_cliente',
      ALTA,
      turnoDe(ctx),
    );

    expect(r.datos.error).toEqual(expect.stringContaining('no es de cliente'));
    expect(ctx.propuesta).toBeNull();
  });

  it('propone el alta con su tarjeta y el texto de consentimiento del panel', async () => {
    const { servicio } = montar();
    const ctx = memoriaNegocioVacia();

    const r = await servicio.ejecutar(
      'preparar_alta_cliente',
      ALTA,
      turnoDe(ctx),
    );

    expect(ctx.propuesta).toEqual(
      expect.objectContaining({
        tipo: 'ALTA_CLIENTE',
        turno: 4,
        clienteId: null,
        clienteNombre: 'Luis Gil',
        alta: {
          nombre: 'Luis Gil',
          telefono: '+34600999111',
          email: 'luis.gil@correo.es',
        },
      }),
    );
    expect(r.tarjetas).toEqual([
      {
        tipo: 'alta_cliente',
        propuesta: ctx.propuesta?.ref,
        nombre: 'Luis Gil',
        telefono: '+34600999111',
        email: 'luis.gil@correo.es',
        aviso:
          'El cliente acepta los términos y condiciones y la política de privacidad de Bookmy.',
      },
    ]);
    /* al modelo, el contacto enmascarado; nunca una contraseña */
    const paraElModelo = JSON.stringify(r.datos);
    expect(paraElModelo).not.toContain('luis.gil@correo.es');
    expect(paraElModelo).not.toContain('600999111');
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
        },
      ],
    });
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
