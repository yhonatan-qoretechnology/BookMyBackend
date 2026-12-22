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

import {
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { AppointmentStatus, PaymentMethod, Role } from '@prisma/client';
import { PASSWORD_REGEX } from '../../auth/common/validators/password.decorator';
import { CreateClientDto } from '../../auth/dto/client-management.dto';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import {
  AccionesNegocioService,
  MOTIVO_CAMBIO_NEGOCIO,
  MOTIVO_CANCELACION_NEGOCIO,
  MOTIVO_DESHACER_CAMBIO,
} from './acciones-negocio.service';
import { SesionNegocio } from './asistente-negocio.tipos';
import { PropuestaNegocio } from './memoria-negocio';

const AHORA = new Date('2026-12-22T09:00:00.000Z');

const DUENO: AuthenticatedUser = {
  userId: 7,
  email: 'dueno@aura.es',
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

const SESION: SesionNegocio = {
  usuario: DUENO,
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
  usuario: ADMIN_SEDE,
  userId: 8,
  rol: 'BRANCH_ADMIN',
  idioma: 'en',
  nombre: 'Luis',
  alcance: {
    empresaId: 5,
    empresa: 'Estudio Aura',
    countryId: 2,
    sedes: [{ id: 3, nombre: 'Centro', zona: 'Europe/Madrid' }],
    sedeFija: 3,
  },
};

const ANA = { id: 40, nombre: 'Ana López', contacto: '…678 · a***@gmail.com' };

const reserva = (
  sedeId = 3,
  inicio = '2026-12-23T09:00:00.000Z',
): PropuestaNegocio => ({
  ref: 'p3',
  tipo: 'RESERVA',
  turno: 1,
  expiraEn: '2026-12-22T09:20:00.000Z',
  clienteId: 40,
  clienteNombre: 'Ana López',
  cliente: ANA,
  reserva: {
    sedeId,
    sede: 'Centro',
    direccion: 'Calle Mayor 1',
    dia: '2026-12-23',
    hora: '10:00',
    notas: null,
    tramo: {
      servicioId: 11,
      servicio: 'Corte',
      profesionalId: 21,
      profesional: 'Lucía',
      inicio,
      fin: '2026-12-23T09:45:00.000Z',
      duracion: 45,
      importe: 25,
      moneda: 'EUR',
    },
  },
});

const cancelacion = (): PropuestaNegocio => ({
  ref: 'p4',
  tipo: 'CANCELACION',
  turno: 1,
  expiraEn: '2026-12-22T09:20:00.000Z',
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
});

const cambio = (
  profesionalId: number,
  inicio = '2026-12-24T16:30:00.000Z',
): PropuestaNegocio => ({
  ...cancelacion(),
  ref: 'p5',
  tipo: 'CAMBIO',
  cambio: {
    sedeId: 3,
    servicio: 'Corte',
    sede: 'Centro',
    profesionalAnteriorId: 21,
    duracion: 45,
    nuevo: {
      dia: '2026-12-24',
      hora: '17:30',
      inicio,
      fin: '2026-12-24T17:15:00.000Z',
      profesionalId,
      profesional: profesionalId === 21 ? 'Lucía' : 'Pablo',
    },
  },
});

const alta = (): PropuestaNegocio => ({
  ref: 'p6',
  tipo: 'ALTA_CLIENTE',
  turno: 1,
  expiraEn: '2026-12-22T09:20:00.000Z',
  clienteId: null,
  clienteNombre: 'Luis Gil',
  cliente: null,
  alta: {
    nombre: 'Luis Gil',
    telefono: '+34600999111',
    email: 'luis.gil@correo.es',
  },
});

/** La cita 77 tal como está guardada: confirmada, mañana, con Lucía (21). */
const CITA_77 = {
  id: 77,
  sedeId: 3,
  userId: 40,
  profesionalId: 21,
  duracion: 45,
  estado: AppointmentStatus.CONFIRMED,
  horaInicio: new Date('2026-12-23T09:00:00.000Z'),
};

function montar() {
  const prisma = {
    users: { findFirst: jest.fn().mockResolvedValue(null) },
    appointment: { findFirst: jest.fn().mockResolvedValue(CITA_77) },
    asistenteReserva: {
      create: jest.fn().mockResolvedValue({ id: 1 }),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const citas = {
    create: jest.fn().mockResolvedValue({ id: 900 }),
    cancel: jest.fn().mockResolvedValue({ id: 77 }),
    reschedule: jest.fn().mockResolvedValue({ id: 77 }),
    reassign: jest.fn().mockResolvedValue({ id: 77 }),
  };
  const acceso = {
    ensureSedeAccessForUser: jest.fn().mockResolvedValue(undefined),
    ensureProfessionalAccessForUser: jest.fn().mockResolvedValue(undefined),
  };
  const clientes = { createClient: jest.fn().mockResolvedValue({ id: 55 }) };
  const actividad = { registrar: jest.fn().mockResolvedValue(undefined) };
  const servicio = new AccionesNegocioService(
    prisma as never,
    citas as never,
    acceso as never,
    clientes as never,
    actividad as never,
  );
  return { servicio, prisma, citas, acceso, clientes, actividad };
}

const orden = (m: jest.Mock, i = 0) => m.mock.invocationCallOrder[i];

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

describe('AccionesNegocioService · reservar', () => {
  it('comprueba la sede y el profesional ANTES de crear y reserva a nombre del cliente, pago en el local', async () => {
    const { servicio, citas, acceso, actividad, prisma } = montar();

    const r = await servicio.reservar({
      sesion: SESION,
      conversacionId: 'conv-1',
      propuesta: reserva(),
    });

    expect(r).toEqual({ ok: true, citaId: 900 });
    expect(acceso.ensureSedeAccessForUser).toHaveBeenCalledWith(3, DUENO);
    expect(acceso.ensureProfessionalAccessForUser).toHaveBeenCalledWith(
      21,
      DUENO,
    );
    expect(orden(acceso.ensureSedeAccessForUser)).toBeLessThan(
      orden(citas.create),
    );
    expect(orden(acceso.ensureProfessionalAccessForUser)).toBeLessThan(
      orden(citas.create),
    );
    expect(citas.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 40,
        sedeId: 3,
        serviceId: 11,
        profesionalId: 21,
        horaInicio: '2026-12-23T09:00:00.000Z',
        horaFin: '2026-12-23T09:45:00.000Z',
        duracion: 45,
        paymentMethod: PaymentMethod.CASH,
        paymentAmount: 25,
      }),
      DUENO,
    );
    expect(actividad.registrar).toHaveBeenCalledWith({
      user: DUENO,
      metodo: 'POST',
      ruta: '/appointments',
      respuesta: { id: 900 },
    });
    expect(prisma.asistenteReserva.create).toHaveBeenCalledWith({
      data: {
        appointmentId: 900,
        conversacionId: 'conv-1',
        userId: 40,
        importe: 25,
        moneda: 'EUR',
        origen: 'NEGOCIO',
        tipo: 'RESERVA',
        creadaPorId: 7,
        empresaId: 5,
        recordatorioEstado: 'OMITIDO',
        recordatorioPara: null,
      },
    });
  });

  it('una sede fuera de su alcance se rechaza antes de crear nada', async () => {
    const { servicio, citas, acceso, actividad, prisma } = montar();

    const r = await servicio.reservar({
      sesion: SESION_SEDE,
      conversacionId: 'conv-1',
      propuesta: reserva(4),
    });

    expect(r).toEqual({
      ok: false,
      motivo: 'Esa sede no es la tuya: solo puedes trabajar con tu sede.',
    });
    expect(acceso.ensureSedeAccessForUser).not.toHaveBeenCalled();
    expect(citas.create).not.toHaveBeenCalled();
    expect(actividad.registrar).not.toHaveBeenCalled();
    expect(prisma.asistenteReserva.create).not.toHaveBeenCalled();
  });

  it('si el panel no le deja usar ese profesional, no se crea la cita', async () => {
    const { servicio, citas, acceso, prisma } = montar();
    acceso.ensureProfessionalAccessForUser.mockRejectedValue(
      new ForbiddenException('No tienes acceso a este profesional'),
    );

    const r = await servicio.reservar({
      sesion: SESION_SEDE,
      conversacionId: 'conv-1',
      propuesta: reserva(),
    });

    expect(r).toEqual({
      ok: false,
      motivo: 'No tienes permiso para hacer eso en esa sede.',
    });
    expect(acceso.ensureProfessionalAccessForUser).toHaveBeenCalledWith(
      21,
      ADMIN_SEDE,
    );
    expect(citas.create).not.toHaveBeenCalled();
    expect(prisma.asistenteReserva.create).not.toHaveBeenCalled();
  });

  it('un fallo de create da un texto fijo y corto (nunca el mensaje interno)', async () => {
    const { servicio, citas } = montar();
    citas.create.mockRejectedValueOnce(
      new BadRequestException(
        'Error al crear la cita: Invalid `prisma.appointment.create()` invocation in /app/dist/x.js:12',
      ),
    );
    const interno = await servicio.reservar({
      sesion: SESION,
      conversacionId: 'c',
      propuesta: reserva(),
    });
    expect(interno).toEqual({ ok: false, motivo: 'No se pudo crear la cita.' });

    citas.create.mockRejectedValueOnce(
      new BadRequestException(
        'El profesional ya tiene una cita programada en ese horario',
      ),
    );
    const ocupado = await servicio.reservar({
      sesion: SESION,
      conversacionId: 'c',
      propuesta: reserva(),
    });
    expect(ocupado).toEqual({
      ok: false,
      motivo: 'El profesional ya tiene una cita a esa hora.',
    });
  });

  it('una hora que ya ha pasado no se reserva', async () => {
    const { servicio, citas } = montar();

    const r = await servicio.reservar({
      sesion: SESION,
      conversacionId: 'c',
      propuesta: reserva(3, '2026-12-22T08:30:00.000Z'),
    });

    expect(r.ok).toBe(false);
    expect(citas.create).not.toHaveBeenCalled();
  });
});

describe('AccionesNegocioService · cancelar', () => {
  it('cancela con la sesión del dueño (avisa como a mano) y deja actividad y su fila', async () => {
    const { servicio, citas, acceso, actividad, prisma } = montar();

    const r = await servicio.cancelar({
      sesion: SESION,
      conversacionId: 'conv-1',
      propuesta: cancelacion(),
    });

    expect(r).toEqual({ ok: true });
    expect(prisma.appointment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 77, sedeId: { in: [3, 4] } } }),
    );
    expect(acceso.ensureSedeAccessForUser).toHaveBeenCalledWith(3, DUENO);
    expect(orden(acceso.ensureSedeAccessForUser)).toBeLessThan(
      orden(citas.cancel),
    );
    expect(citas.cancel).toHaveBeenCalledWith(
      77,
      MOTIVO_CANCELACION_NEGOCIO,
      DUENO,
    );
    expect(actividad.registrar).toHaveBeenCalledWith({
      user: DUENO,
      metodo: 'PATCH',
      ruta: '/appointments/77/cancel',
      respuesta: { id: 77 },
    });
    /* el recordatorio de la app, si lo había, ya no se manda */
    expect(prisma.asistenteReserva.updateMany).toHaveBeenCalledWith({
      where: { appointmentId: 77, recordatorioEstado: 'PENDIENTE' },
      data: { recordatorioEstado: 'OMITIDO' },
    });
    expect(prisma.asistenteReserva.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        appointmentId: null,
        userId: 40,
        importe: 0,
        origen: 'NEGOCIO',
        tipo: 'CANCELACION',
        creadaPorId: 7,
        empresaId: 5,
        recordatorioEstado: 'OMITIDO',
        recordatorioPara: null,
      }) as unknown,
    });
  });

  it('el admin de sede solo ve las citas de su sede: otra no se toca', async () => {
    const { servicio, citas, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValue(null);

    const r = await servicio.cancelar({
      sesion: SESION_SEDE,
      conversacionId: 'conv-1',
      propuesta: cancelacion(),
    });

    expect(prisma.appointment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 77, sedeId: 3 } }),
    );
    expect(r).toEqual({
      ok: false,
      motivo: 'Esa cita ya no está en tu agenda.',
    });
    expect(citas.cancel).not.toHaveBeenCalled();
  });

  it('una cita ya cancelada o pasada no se cancela otra vez', async () => {
    const { servicio, citas, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValueOnce({
      ...CITA_77,
      estado: AppointmentStatus.CANCELLED,
    });
    const cancelada = await servicio.cancelar({
      sesion: SESION,
      conversacionId: 'c',
      propuesta: cancelacion(),
    });
    expect(cancelada.ok).toBe(false);

    prisma.appointment.findFirst.mockResolvedValueOnce({
      ...CITA_77,
      horaInicio: new Date('2026-12-22T08:00:00.000Z'),
    });
    const pasada = await servicio.cancelar({
      sesion: SESION,
      conversacionId: 'c',
      propuesta: cancelacion(),
    });
    expect(pasada.ok).toBe(false);
    expect(citas.cancel).not.toHaveBeenCalled();
  });
});

describe('AccionesNegocioService · mover', () => {
  it('sin cambiar de profesional: solo reschedule, con la fecha y la hora UTC del nuevo inicio', async () => {
    const { servicio, citas, acceso, actividad, prisma } = montar();

    const r = await servicio.mover({
      sesion: SESION,
      conversacionId: 'conv-1',
      propuesta: cambio(21),
    });

    expect(r).toEqual({ ok: true });
    expect(acceso.ensureSedeAccessForUser).toHaveBeenCalledWith(3, DUENO);
    expect(citas.reassign).not.toHaveBeenCalled();
    expect(citas.reschedule).toHaveBeenCalledWith(
      77,
      {
        fecha: '2026-12-24',
        horaInicio: '16:30:00',
        motivo: MOTIVO_CAMBIO_NEGOCIO,
      },
      DUENO,
    );
    /* sin horaFin: reschedule conserva la duración de la cita */
    expect((citas.reschedule.mock.calls[0] as unknown[])[1]).not.toHaveProperty(
      'horaFin',
    );
    expect(actividad.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        metodo: 'PATCH',
        ruta: '/appointments/77/reschedule',
      }),
    );
    expect(prisma.asistenteReserva.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        appointmentId: null,
        userId: 40,
        tipo: 'CAMBIO',
        origen: 'NEGOCIO',
        recordatorioEstado: 'OMITIDO',
      }) as unknown,
    });
  });

  it('cambiando de profesional: lo comprueba, reassign y luego reschedule', async () => {
    const { servicio, citas, acceso, actividad } = montar();

    const r = await servicio.mover({
      sesion: SESION,
      conversacionId: 'conv-1',
      propuesta: cambio(22),
    });

    expect(r).toEqual({ ok: true });
    expect(acceso.ensureProfessionalAccessForUser).toHaveBeenCalledWith(
      22,
      DUENO,
    );
    expect(orden(acceso.ensureProfessionalAccessForUser)).toBeLessThan(
      orden(citas.reassign),
    );
    expect(citas.reassign).toHaveBeenCalledWith(
      77,
      { nuevoProfesionalId: 22, motivo: MOTIVO_CAMBIO_NEGOCIO },
      DUENO,
    );
    expect(orden(citas.reassign)).toBeLessThan(orden(citas.reschedule));
    expect(
      (actividad.registrar.mock.calls as unknown[][]).map(
        (c) => (c[0] as { ruta: string }).ruta,
      ),
    ).toEqual(['/appointments/77/reassign', '/appointments/77/reschedule']);
  });

  it('si reschedule falla después de reassign, se deshace el reassign', async () => {
    const { servicio, citas, prisma } = montar();
    citas.reschedule.mockRejectedValue(
      new BadRequestException(
        'El profesional no está disponible en el horario solicitado',
      ),
    );

    const r = await servicio.mover({
      sesion: SESION,
      conversacionId: 'conv-1',
      propuesta: cambio(22),
    });

    expect(r).toEqual({
      ok: false,
      motivo: 'El profesional no está disponible a esa hora.',
    });
    expect(citas.reassign).toHaveBeenCalledTimes(2);
    expect(citas.reassign).toHaveBeenLastCalledWith(
      77,
      { nuevoProfesionalId: 21, motivo: MOTIVO_DESHACER_CAMBIO },
      DUENO,
    );
    expect(prisma.asistenteReserva.create).not.toHaveBeenCalled();
  });

  it('si reschedule falla sin cambio de profesional, no hay nada que deshacer', async () => {
    const { servicio, citas } = montar();
    citas.reschedule.mockRejectedValue(new BadRequestException('Algo interno'));

    const r = await servicio.mover({
      sesion: SESION,
      conversacionId: 'c',
      propuesta: cambio(21),
    });

    expect(r).toEqual({ ok: false, motivo: 'No se pudo mover la cita.' });
    expect(citas.reassign).not.toHaveBeenCalled();
  });

  it('si la cita ya no dura lo mismo, no se mueve', async () => {
    const { servicio, citas, prisma } = montar();
    prisma.appointment.findFirst.mockResolvedValue({
      ...CITA_77,
      duracion: 60,
    });

    const r = await servicio.mover({
      sesion: SESION,
      conversacionId: 'c',
      propuesta: cambio(22),
    });

    expect(r.ok).toBe(false);
    expect(citas.reassign).not.toHaveBeenCalled();
    expect(citas.reschedule).not.toHaveBeenCalled();
  });
});

describe('AccionesNegocioService · dar de alta', () => {
  it('lo crea como el panel, con una contraseña fuerte que no sale de aquí', async () => {
    const { servicio, clientes, actividad, prisma } = montar();

    const r = await servicio.darDeAlta({
      sesion: SESION,
      conversacionId: 'conv-1',
      propuesta: alta(),
    });

    expect(r).toEqual({ ok: true, clienteId: 55, existente: null });
    const [dto, usuario] = clientes.createClient.mock.calls[0] as [
      CreateClientDto,
      AuthenticatedUser,
    ];
    expect(dto).toBeInstanceOf(CreateClientDto);
    expect(usuario).toBe(DUENO);
    expect(dto).toEqual(
      expect.objectContaining({
        name: 'Luis Gil',
        email: 'luis.gil@correo.es',
        phone: '+34600999111',
        idioma: 'es',
        countryId: 2,
      }),
    );
    expect(PASSWORD_REGEX.test(dto.password)).toBe(true);
    expect(dto.password.length).toBeGreaterThanOrEqual(12);
    expect(actividad.registrar).toHaveBeenCalledWith({
      user: DUENO,
      metodo: 'POST',
      ruta: '/clients',
      respuesta: { id: 55 },
    });
    expect(prisma.asistenteReserva.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        appointmentId: null,
        userId: 55,
        tipo: 'ALTA_CLIENTE',
        origen: 'NEGOCIO',
        creadaPorId: 7,
        empresaId: 5,
        recordatorioEstado: 'OMITIDO',
        recordatorioPara: null,
      }) as unknown,
    });
    /* La contraseña no vuelve, no se apunta y no va a la actividad. */
    const todo = JSON.stringify([
      r,
      actividad.registrar.mock.calls,
      prisma.asistenteReserva.create.mock.calls,
    ]);
    expect(todo).not.toContain(dto.password);
  });

  it('el idioma es el de la cuenta de quien da el alta', async () => {
    const { servicio, clientes } = montar();

    await servicio.darDeAlta({
      sesion: SESION_SEDE,
      conversacionId: 'c',
      propuesta: alta(),
    });

    expect(clientes.createClient).toHaveBeenCalledWith(
      expect.objectContaining({ idioma: 'en', countryId: 2 }),
      ADMIN_SEDE,
    );
  });

  it('si ya hay un cliente con ese email o ese teléfono, no se crea otro', async () => {
    const { servicio, clientes, prisma } = montar();
    prisma.users.findFirst.mockResolvedValue({
      id: 40,
      role: Role.CLIENT,
      email: 'Luis.Gil@correo.es',
      UserData: { name: 'Luis Gil', phone: '+34600999111' },
    });

    const r = await servicio.darDeAlta({
      sesion: SESION,
      conversacionId: 'c',
      propuesta: alta(),
    });

    expect(r).toEqual({
      ok: true,
      clienteId: 40,
      existente: {
        id: 40,
        esCliente: true,
        nombre: 'Luis Gil',
        telefono: '+34600999111',
        email: 'Luis.Gil@correo.es',
      },
    });
    expect(clientes.createClient).not.toHaveBeenCalled();
    /* email entero (sin mirar mayúsculas) o teléfono entero, nunca un trozo */
    expect(prisma.users.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { email: { equals: 'luis.gil@correo.es', mode: 'insensitive' } },
            {
              UserData: {
                email: { equals: 'luis.gil@correo.es', mode: 'insensitive' },
              },
            },
            { UserData: { phone: { in: ['+34600999111', '34600999111'] } } },
          ],
        },
      }),
    );
  });

  it('si ese email es de una cuenta que no es de cliente, no hay alta', async () => {
    const { servicio, clientes, prisma } = montar();
    prisma.users.findFirst.mockResolvedValue({
      id: 9,
      role: Role.COMPANY_ADMIN,
      email: 'luis.gil@correo.es',
      UserData: null,
    });

    const r = await servicio.darDeAlta({
      sesion: SESION,
      conversacionId: 'c',
      propuesta: alta(),
    });

    expect(r.ok).toBe(false);
    expect(clientes.createClient).not.toHaveBeenCalled();
  });
});

describe('AccionesNegocioService · cliente accesible', () => {
  it('el dueño: su cartera es la de su empresa', async () => {
    const { servicio, prisma } = montar();
    prisma.users.findFirst.mockResolvedValue({ id: 40 });

    await expect(
      servicio.clienteAccesible(SESION, {
        id: 40,
        deFuera: false,
        creadoAqui: false,
      }),
    ).resolves.toBe(true);
    expect(prisma.users.findFirst).toHaveBeenCalledWith({
      where: {
        id: 40,
        role: Role.CLIENT,
        OR: [
          { Appointment: { some: { sede: { empresaId: 5 } } } },
          { clientesEmpresa: { some: { empresaId: 5 } } },
        ],
      },
      select: { id: true },
    });
  });

  it('el admin de sede: solo la cartera de su sede', async () => {
    const { servicio, prisma } = montar();

    await expect(
      servicio.clienteAccesible(SESION_SEDE, {
        id: 40,
        deFuera: false,
        creadoAqui: false,
      }),
    ).resolves.toBe(false);
    expect(prisma.users.findFirst).toHaveBeenCalledWith({
      where: {
        id: 40,
        role: Role.CLIENT,
        OR: [
          { Appointment: { some: { sedeId: 3 } } },
          { clientesEmpresa: { some: { sedeId: 3 } } },
        ],
      },
      select: { id: true },
    });
  });

  it('encontrado por búsqueda exacta o dado de alta aquí: basta con que sea cliente', async () => {
    const { servicio, prisma } = montar();
    prisma.users.findFirst.mockResolvedValue({ id: 41 });

    await servicio.clienteAccesible(SESION_SEDE, {
      id: 41,
      deFuera: true,
      creadoAqui: false,
    });
    await servicio.clienteAccesible(SESION_SEDE, {
      id: 41,
      deFuera: false,
      creadoAqui: true,
    });

    for (const llamada of prisma.users.findFirst.mock.calls as unknown[][]) {
      expect(llamada[0]).toEqual({
        where: { id: 41, role: Role.CLIENT },
        select: { id: true },
      });
    }
  });
});
