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

import { BadRequestException, Logger } from '@nestjs/common';
import { AppointmentStatus, ClientState, Role } from '@prisma/client';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { AppointmentService } from './appointment.service';

const DUENO: AuthenticatedUser = {
  userId: 7,
  email: 'dueno@aura.es',
  role: Role.COMPANY_ADMIN,
  empresaId: 5,
  sedeId: null,
};

/** La cita 77: el lunes 4 a las 10:00 (Madrid), 45 minutos con Lucía (21). */
const CITA = {
  id: 77,
  sedeId: 3,
  serviceId: 11,
  profesionalId: 21,
  userId: 40,
  estado: AppointmentStatus.CONFIRMED,
  fecha: new Date('2027-01-04T00:00:00.000Z'),
  horaInicio: new Date('2027-01-04T09:00:00.000Z'),
  horaFin: new Date('2027-01-04T09:45:00.000Z'),
};

/** Adonde se va a mover: el martes 5 a las 12:00 (Madrid). */
const FRANJA_NUEVA = {
  horaInicio: new Date('2027-01-05T11:00:00.000Z'),
  horaFin: new Date('2027-01-05T11:45:00.000Z'),
};

/** Otra cita de Pedro (22): el lunes 4 a las 10:00, la hora de antes. */
const DE_PEDRO_EL_LUNES = {
  id: 90,
  profesionalId: 22,
  estado: AppointmentStatus.CONFIRMED,
  horaInicio: new Date('2027-01-04T09:00:00.000Z'),
  horaFin: new Date('2027-01-04T10:00:00.000Z'),
};

type Donde = {
  where: {
    id?: { not: number };
    profesionalId?: number;
    horaInicio?: { lt: Date };
    horaFin?: { gt: Date };
  };
};

function montar() {
  const prisma = {
    appointment: {
      findUnique: jest.fn().mockResolvedValue(CITA),
      /* Pedro solo está ocupado el lunes a las 10:00 (como la base de
         datos: solape de franjas, sin contar la propia cita). */
      findFirst: jest.fn().mockImplementation(({ where }: Donde) => {
        const c = DE_PEDRO_EL_LUNES;
        const pisa =
          where.profesionalId === c.profesionalId &&
          where.id?.not !== c.id &&
          !!where.horaInicio &&
          !!where.horaFin &&
          c.horaInicio < where.horaInicio.lt &&
          c.horaFin > where.horaFin.gt;
        return Promise.resolve(pisa ? c : null);
      }),
      update: jest
        .fn()
        .mockImplementation(({ data }: { data: object }) =>
          Promise.resolve({ ...CITA, ...data }),
        ),
    },
    profesional: {
      findUnique: jest.fn().mockResolvedValue({
        id: 22,
        nombre: 'Pedro',
        state: ClientState.enabled,
      }),
    },
    serviceSedeProfesional: {
      findFirst: jest.fn().mockResolvedValue({ id: 1 }),
    },
    appointmentHistory: { create: jest.fn().mockResolvedValue({ id: 1 }) },
    service: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ id: 11, translations: [{ name: 'Corte' }] }),
    },
    sede: {
      findUnique: jest.fn().mockResolvedValue({ id: 3, nombre: 'Centro' }),
    },
    users: { findUnique: jest.fn().mockResolvedValue({ id: 40 }) },
  };
  const avisos = {
    notifyAppointmentChanged: jest.fn().mockResolvedValue(undefined),
  };
  const acceso = {
    ensureSedeAccessForUser: jest.fn().mockResolvedValue(undefined),
  };
  const servicio = new AppointmentService(
    prisma as never,
    {} as never,
    avisos as never,
    acceso as never,
    {} as never,
  );
  return { servicio, prisma, avisos, acceso };
}

beforeAll(() => {
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

describe('AppointmentService.reassign · sin opciones (como siempre)', () => {
  it('mira la franja que la cita tiene ahora y avisa al cliente', async () => {
    const { servicio, prisma, avisos } = montar();

    await expect(
      servicio.reassign(77, { nuevoProfesionalId: 22 }, DUENO),
    ).rejects.toThrow(
      new BadRequestException(
        'El nuevo profesional ya tiene una cita en ese horario',
      ),
    );
    expect(prisma.appointment.findFirst).toHaveBeenCalledWith({
      where: {
        id: { not: 77 },
        profesionalId: 22,
        estado: {
          notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW],
        },
        horaInicio: { lt: CITA.horaFin },
        horaFin: { gt: CITA.horaInicio },
      },
    });
    expect(prisma.appointment.update).not.toHaveBeenCalled();
    expect(avisos.notifyAppointmentChanged).not.toHaveBeenCalled();
  });

  it('si el nuevo profesional está libre, reasigna, lo apunta y avisa (REASSIGNED)', async () => {
    const { servicio, prisma, avisos } = montar();
    prisma.appointment.findFirst.mockResolvedValue(null);

    await servicio.reassign(77, { nuevoProfesionalId: 22 }, DUENO);

    expect(prisma.appointment.update).toHaveBeenCalledWith({
      where: { id: 77 },
      data: { profesionalId: 22 },
    });
    expect(prisma.appointmentHistory.create).toHaveBeenCalledTimes(1);
    expect(avisos.notifyAppointmentChanged).toHaveBeenCalledWith(
      expect.objectContaining({
        appointmentId: 77,
        changeType: 'REASSIGNED',
        profesionalNombre: 'Pedro',
      }),
    );
  });
});

describe('AppointmentService.reassign · con la franja nueva y sin aviso', () => {
  it('con franja, el nuevo profesional tiene que estar libre en la NUEVA (aunque esté ocupado a la hora de antes)', async () => {
    const { servicio, prisma } = montar();

    const r = await servicio.reassign(77, { nuevoProfesionalId: 22 }, DUENO, {
      franja: FRANJA_NUEVA,
    });

    expect(r).toEqual(expect.objectContaining({ id: 77, profesionalId: 22 }));
    expect(prisma.appointment.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: { not: 77 },
        profesionalId: 22,
        horaInicio: { lt: FRANJA_NUEVA.horaFin },
        horaFin: { gt: FRANJA_NUEVA.horaInicio },
      }) as unknown,
    });
  });

  it('con franja, si está ocupado en la nueva, no se reasigna', async () => {
    const { servicio, prisma } = montar();

    await expect(
      servicio.reassign(77, { nuevoProfesionalId: 22 }, DUENO, {
        /* la de Pedro del lunes: ahí no cabe */
        franja: {
          horaInicio: DE_PEDRO_EL_LUNES.horaInicio,
          horaFin: DE_PEDRO_EL_LUNES.horaFin,
        },
      }),
    ).rejects.toThrow('El nuevo profesional ya tiene una cita en ese horario');
    expect(prisma.appointment.update).not.toHaveBeenCalled();
  });

  it('con avisar: false, reasigna y lo apunta, pero no avisa al cliente', async () => {
    const { servicio, prisma, avisos } = montar();
    prisma.appointment.findFirst.mockResolvedValue(null);

    await servicio.reassign(77, { nuevoProfesionalId: 22 }, DUENO, {
      avisar: false,
    });

    expect(prisma.appointment.update).toHaveBeenCalledTimes(1);
    expect(prisma.appointmentHistory.create).toHaveBeenCalledTimes(1);
    expect(avisos.notifyAppointmentChanged).not.toHaveBeenCalled();
  });

  it('las mismas comprobaciones de siempre: el servicio en la sede y el permiso', async () => {
    const { servicio, prisma, acceso } = montar();
    prisma.serviceSedeProfesional.findFirst.mockResolvedValue(null);

    await expect(
      servicio.reassign(77, { nuevoProfesionalId: 22 }, DUENO, {
        franja: FRANJA_NUEVA,
        avisar: false,
      }),
    ).rejects.toThrow(
      'El nuevo profesional no ofrece este servicio en esta sede',
    );
    expect(acceso.ensureSedeAccessForUser).toHaveBeenCalledWith(3, DUENO);
    expect(prisma.appointment.update).not.toHaveBeenCalled();
  });
});
