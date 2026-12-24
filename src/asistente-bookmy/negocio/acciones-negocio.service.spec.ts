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
import { AppointmentStatus, PaymentMethod, Prisma, Role } from '@prisma/client';
import { PASSWORD_REGEX } from '../../auth/common/validators/password.decorator';
import { CreateClientDto } from '../../auth/dto/client-management.dto';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import {
  AccionesNegocioService,
  MOTIVO_CAMBIO_NEGOCIO,
  MOTIVO_CANCELACION_NEGOCIO,
  MOTIVO_DESHACER_CAMBIO,
} from './acciones-negocio.service';
import { textoSedeAjena } from './alcance-negocio';
import { AlcanceNegocio, SesionNegocio } from './asistente-negocio.tipos';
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
    country: {
      findUnique: jest.fn().mockResolvedValue({ dialingCode: '+34' }),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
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

/** Una fila de la búsqueda exacta por email o teléfono. */
const fila = (
  f: Partial<{
    id: number;
    email: string;
    rol: string;
    nombre: string | null;
    telefono: string | null;
    por_email: boolean;
    por_telefono: boolean;
  }> = {},
) => ({
  id: 40,
  email: 'Luis.Gil@correo.es',
  rol: 'CLIENT',
  nombre: 'Luis Gil',
  telefono: '+34600999111',
  por_email: true,
  por_telefono: true,
  ...f,
});

/** La consulta que se mandó a la base (la última). */
const consulta = (prisma: { $queryRaw: jest.Mock }): Prisma.Sql => {
  const llamadas = prisma.$queryRaw.mock.calls as unknown[][];
  return llamadas[llamadas.length - 1][0] as Prisma.Sql;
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
      motivo:
        'Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede, «Centro». Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede.',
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
    /* libre en la franja NUEVA y sin aviso: el único es el de reschedule */
    expect(citas.reassign).toHaveBeenCalledWith(
      77,
      { nuevoProfesionalId: 22, motivo: MOTIVO_CAMBIO_NEGOCIO },
      DUENO,
      {
        franja: {
          horaInicio: new Date('2026-12-24T16:30:00.000Z'),
          horaFin: new Date('2026-12-24T17:15:00.000Z'),
        },
        avisar: false,
      },
    );
    expect(orden(citas.reassign)).toBeLessThan(orden(citas.reschedule));
    expect(
      (actividad.registrar.mock.calls as unknown[][]).map(
        (c) => (c[0] as { ruta: string }).ruta,
      ),
    ).toEqual(['/appointments/77/reassign', '/appointments/77/reschedule']);
  });

  it('si reschedule falla después de reassign, se deshace el reassign', async () => {
    const { servicio, citas, prisma, actividad } = montar();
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
    /* la vuelta, en la franja de siempre y sin avisar a nadie */
    expect(citas.reassign).toHaveBeenLastCalledWith(
      77,
      { nuevoProfesionalId: 21, motivo: MOTIVO_DESHACER_CAMBIO },
      DUENO,
      { avisar: false },
    );
    expect(prisma.asistenteReserva.create).not.toHaveBeenCalled();
    /* no cambió nada: nada en la actividad */
    expect(actividad.registrar).not.toHaveBeenCalled();
  });

  it('si tampoco se puede deshacer, el dueño sabe cómo ha quedado la cita de verdad', async () => {
    const { servicio, citas } = montar();
    citas.reschedule.mockRejectedValue(
      new BadRequestException('La sede está cerrada ese día'),
    );
    citas.reassign
      .mockResolvedValueOnce({ id: 77 })
      .mockRejectedValueOnce(
        new BadRequestException(
          'El nuevo profesional ya tiene una cita en ese horario',
        ),
      );

    const r = await servicio.mover({
      sesion: SESION,
      conversacionId: 'conv-1',
      propuesta: cambio(22),
    });

    expect(r).toEqual({
      ok: false,
      aMedias: true,
      motivo:
        'No se pudo mover la cita y tampoco se pudo dejar como estaba: ahora la atiende Pablo, a la hora de antes (mañana a las 10:00). Revísala en el panel.',
    });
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

  it('si ya hay un cliente con ese email o ese teléfono, no se crea otro (y se sabe qué coincidió)', async () => {
    const { servicio, clientes, prisma } = montar();
    prisma.$queryRaw.mockResolvedValue([
      fila({ por_email: true, por_telefono: false }),
    ]);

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
        coincide: 'email',
      },
    });
    expect(clientes.createClient).not.toHaveBeenCalled();
    /* Nada de equals + mode insensitive (en PostgreSQL es un ILIKE). */
    expect(prisma.users.findFirst).not.toHaveBeenCalled();
  });

  it('el email se compara entero: «%» y «_» son letras, nunca comodines', async () => {
    const { servicio, prisma } = montar();

    for (const email of ['%@ejemplo.com', 'a_b@ejemplo.com']) {
      prisma.$queryRaw.mockClear();
      await expect(
        servicio.usuarioPorContacto({
          email,
          telefono: null,
          countryId: 2,
          soloClientes: true,
        }),
      ).resolves.toBeNull();

      const sql = consulta(prisma);
      expect(sql.text).toContain('LOWER(u.email) = LOWER($1)');
      expect(sql.text).toContain('LOWER(ud.email) = LOWER($2)');
      expect(sql.text).not.toMatch(/LIKE|SIMILAR|~/i);
      /* El valor va como parámetro, tal cual: sin escapar ni recortar. */
      expect(sql.values.slice(0, 2)).toEqual([email, email]);
      expect(sql.values).toContain(Role.CLIENT);
    }
  });

  it('en el alta, un email con «_» no choca con la cuenta de otro', async () => {
    const { servicio, clientes, prisma } = montar();
    const propuesta = alta();
    propuesta.alta!.email = 'luis_gil@correo.es';

    const r = await servicio.darDeAlta({
      sesion: SESION,
      conversacionId: 'c',
      propuesta,
    });

    expect(r).toEqual({ ok: true, clienteId: 55, existente: null });
    expect(clientes.createClient).toHaveBeenCalledTimes(1);
    const sql = consulta(prisma);
    expect(sql.text).toContain('LOWER(u.email) = LOWER($1)');
    expect(sql.text).not.toMatch(/LIKE/i);
    expect(sql.values).toContain('luis_gil@correo.es');
    /* En el alta se mira toda la base, no solo a los clientes. */
    expect(sql.values).not.toContain(Role.CLIENT);
  });

  it('el mismo teléfono con o sin prefijo es el mismo: «611 000 105» encuentra «+34611000105»', async () => {
    const { servicio, clientes, prisma } = montar();
    prisma.$queryRaw.mockResolvedValue([
      fila({
        id: 107,
        email: 'carmen.diaz@example.com',
        nombre: 'Carmen Díaz',
        telefono: '+34611000105',
        por_email: false,
        por_telefono: true,
      }),
    ]);
    const propuesta = alta();
    propuesta.alta = {
      nombre: 'Carmen Díaz',
      telefono: '611 000 105',
      email: 'carmen.diaz.nueva@example.com',
    };

    const r = await servicio.darDeAlta({
      sesion: SESION,
      conversacionId: 'c',
      propuesta,
    });

    expect(r).toEqual(
      expect.objectContaining({
        ok: true,
        clienteId: 107,
        existente: expect.objectContaining({ coincide: 'telefono' }) as unknown,
      }),
    );
    expect(clientes.createClient).not.toHaveBeenCalled();
    /* El prefijo, del país de la empresa (countryId 2 → +34). */
    expect(prisma.country.findUnique).toHaveBeenCalledWith({
      where: { id: 2 },
      select: { dialingCode: true },
    });
    const sql = consulta(prisma);
    expect(sql.text).toContain(
      "regexp_replace(COALESCE(ud.phone, ''), '[^0-9]', '', 'g') IN (",
    );
    expect(sql.values).toEqual(
      expect.arrayContaining(['611000105', '34611000105', '0034611000105']),
    );
  });

  it('y al revés: «+34 612 345 678» encuentra al que se guardó como «612345678»', async () => {
    const { servicio, prisma } = montar();

    await servicio.usuarioPorContacto({
      email: null,
      telefono: '+34 612 345 678',
      countryId: 2,
      soloClientes: false,
    });

    const sql = consulta(prisma);
    expect(sql.values).toEqual(
      expect.arrayContaining(['612345678', '34612345678']),
    );
    /* Sin email no se compara ningún email. */
    expect(sql.text).not.toContain('LOWER(u.email)');
  });

  it('VS-06: «600 100 4009» encuentra al que se guardó como «+346001004009» (10 cifras tras el +34)', async () => {
    const { servicio, prisma } = montar();

    await servicio.usuarioPorContacto({
      email: null,
      telefono: '600 100 4009',
      countryId: 2,
      soloClientes: true,
    });

    expect(consulta(prisma).values).toEqual(
      expect.arrayContaining(['6001004009', '346001004009']),
    );
  });

  it('un trozo de teléfono no busca nada', async () => {
    const { servicio, prisma } = montar();

    await expect(
      servicio.usuarioPorContacto({
        email: null,
        telefono: '105',
        countryId: 2,
        soloClientes: true,
      }),
    ).resolves.toBeNull();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('si salen varios, gana quien coincide en los dos datos; luego el email; luego los clientes', async () => {
    const { servicio, prisma } = montar();
    prisma.$queryRaw.mockResolvedValue([
      fila({ id: 3, rol: 'CLIENT', por_email: false, por_telefono: true }),
      fila({
        id: 9,
        rol: 'COMPANY_ADMIN',
        por_email: true,
        por_telefono: false,
      }),
      fila({ id: 12, rol: 'CLIENT', por_email: true, por_telefono: true }),
    ]);

    const r = await servicio.usuarioExistente(
      'luis.gil@correo.es',
      '+34600999111',
      2,
    );

    expect(r).toEqual(expect.objectContaining({ id: 12, coincide: 'ambos' }));

    prisma.$queryRaw.mockResolvedValue([
      fila({ id: 3, rol: 'CLIENT', por_email: false, por_telefono: true }),
      fila({
        id: 9,
        rol: 'COMPANY_ADMIN',
        por_email: true,
        por_telefono: false,
      }),
    ]);
    await expect(
      servicio.usuarioExistente('luis.gil@correo.es', '+34600999111', 2),
    ).resolves.toEqual(
      expect.objectContaining({ id: 9, esCliente: false, coincide: 'email' }),
    );
  });

  /* R-06: con muchas cuentas con el mismo teléfono, el LIMIT no puede
     dejar fuera a la mejor: se ordena en la base, antes de cortar. */
  it('ordena por la mejor coincidencia en la base, antes del LIMIT, y con los valores como parámetros', async () => {
    const { servicio, prisma } = montar();

    await servicio.usuarioExistente('Luis.Gil@correo.es', '+34 600 999 111', 2);

    const sql = consulta(prisma);
    const texto = sql.text.replace(/\s+/g, ' ');
    expect(texto).not.toContain('ORDER BY u.id');
    expect(texto).toContain(
      "ORDER BY (COALESCE(c.por_email, FALSE) AND COALESCE(c.por_telefono, FALSE)) DESC, COALESCE(c.por_email, FALSE) DESC, (c.rol = 'CLIENT') DESC, COALESCE(c.tel_exacto, FALSE) DESC, c.id ASC LIMIT 10",
    );
    /* el orden va antes del corte */
    expect(texto.indexOf('ORDER BY')).toBeLessThan(texto.indexOf('LIMIT 10'));
    /* nada de lo que escribió va en el texto de la consulta */
    expect(sql.text).not.toContain('Luis.Gil');
    expect(sql.text).not.toMatch(/600999111|34600999111/);
    expect(sql.values).toEqual(
      expect.arrayContaining([
        'Luis.Gil@correo.es',
        '34600999111',
        '600999111',
        '0034600999111',
      ]),
    );
    /* en el alta se mira toda la base: el rol no va como filtro */
    expect(sql.values).not.toContain(Role.CLIENT);
  });

  it('entre dos que solo coinciden en el teléfono, gana el guardado tal cual lo escribió', async () => {
    const { servicio, prisma } = montar();
    const telefono = (id: number, tel_exacto: boolean) => ({
      ...fila({ id, por_email: false, por_telefono: true }),
      tel_exacto,
    });

    prisma.$queryRaw.mockResolvedValue([telefono(3, false), telefono(9, true)]);
    await expect(
      servicio.usuarioPorContacto({
        email: null,
        telefono: '600 999 111',
        countryId: 2,
        soloClientes: true,
      }),
    ).resolves.toEqual(
      expect.objectContaining({ id: 9, coincide: 'telefono' }),
    );
    /* el que escribió: sus cifras (sin prefijo, tal cual) */
    expect(consulta(prisma).values).toEqual(
      expect.arrayContaining(['600999111']),
    );

    /* el cliente sigue ganando a otra cuenta, aunque esa sea exacta */
    prisma.$queryRaw.mockResolvedValue([
      { ...telefono(2, true), rol: 'COMPANY_ADMIN' },
      telefono(7, false),
    ]);
    await expect(
      servicio.usuarioExistente('otro@correo.es', '600 999 111', 2),
    ).resolves.toEqual(expect.objectContaining({ id: 7, esCliente: true }));
  });

  it('si ese email es de una cuenta que no es de cliente, no hay alta (y dice qué dato es)', async () => {
    const { servicio, clientes, prisma } = montar();
    prisma.$queryRaw.mockResolvedValue([
      fila({
        id: 9,
        rol: 'COMPANY_ADMIN',
        email: 'luis.gil@correo.es',
        nombre: null,
        telefono: null,
        por_email: true,
        por_telefono: false,
      }),
    ]);

    const r = await servicio.darDeAlta({
      sesion: SESION,
      conversacionId: 'c',
      propuesta: alta(),
    });

    expect(r).toEqual({
      ok: false,
      motivo:
        'Ese email ya es de una cuenta de Bookmy que no es de cliente: con él no se puede dar de alta. Pide otro.',
    });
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

/* Prueba en vivo del 23/12, sede-H1 (msgs 3472 y 3488): el admin de Demo
   Centro pidió reservas en Demo Playa. Lo que se le dice: que solo
   gestiona su sede (con su nombre) y quién lleva lo de la otra, sin nada
   de ella. */
describe('textoSedeAjena', () => {
  const DEMO: AlcanceNegocio = {
    empresaId: 3,
    empresa: 'Bookmy Free Demo',
    countryId: 1,
    sedes: [{ id: 5, nombre: 'Demo Centro', zona: 'Europe/Madrid' }],
    sedeFija: 5,
  };

  it('al admin de sede: solo la suya, con su nombre, y que la otra la llevan el dueño o su administrador', () => {
    const texto = textoSedeAjena(DEMO);

    expect(texto).toBe(
      'Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede, «Demo Centro». Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede.',
    );
    expect(texto).not.toContain('Playa');
  });

  it('en inglés (el texto fijo de una conversación en inglés), lo mismo, con el nombre entre las comillas del inglés', () => {
    const texto = textoSedeAjena(DEMO, 'en');

    expect(texto).toBe(
      'That location isn\'t yours: from here you can only manage your own location, "Demo Centro". Bookings and appointments at another location are handled by the business owner or that location\'s admin.',
    );
    expect(texto).not.toContain('Playa');
    expect(textoSedeAjena({ ...DEMO, sedes: [] }, 'en')).toBe(
      'That location isn\'t yours: from here you can only manage your own location. Bookings and appointments at another location are handled by the business owner or that location\'s admin.',
    );
    expect(textoSedeAjena({ ...DEMO, sedeFija: null }, 'en')).toBe(
      "That location isn't part of your business.",
    );
  });

  it('sin el nombre de su sede, sin nombre; al dueño, que no es de su negocio', () => {
    expect(textoSedeAjena({ ...DEMO, sedes: [] })).toBe(
      'Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede. Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede.',
    );
    expect(
      textoSedeAjena({
        ...DEMO,
        sedes: [
          { id: 5, nombre: 'Demo Centro', zona: 'Europe/Madrid' },
          { id: 6, nombre: 'Demo Playa', zona: 'Europe/Madrid' },
        ],
        sedeFija: null,
      }),
    ).toBe('Esa sede no es de tu negocio.');
  });
});
