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

import { ESTADOS_ANULADOS } from './perfil.service';
import { ReservasAsistenteService } from './reservas.service';

/** El corte de pelo (cita 876) y su extra (877), creados en el mismo «sí». */
const CREADA = new Date('2026-12-16T10:00:00.000Z');
const principal = {
  conversacionId: 'conv-1',
  userId: 7,
  esExtra: false,
  createdAt: CREADA,
  appointment: {
    sedeId: 3,
    profesionalId: 10,
    horaInicio: new Date('2026-12-23T09:00:00.000Z'),
    horaFin: new Date('2026-12-23T09:30:00.000Z'),
  },
};
const extra = (appointmentId: number, empieza: string, acaba: string) => ({
  appointmentId,
  appointment: { horaInicio: new Date(empieza), horaFin: new Date(acaba) },
});

function montar(propia: unknown, otras: unknown[]) {
  const prisma = {
    asistenteReserva: {
      findUnique: jest.fn().mockResolvedValue(propia),
      findMany: jest.fn().mockResolvedValue(otras),
    },
  };
  const servicio = new ReservasAsistenteService(prisma as any, {} as any);
  return { servicio, prisma };
}

describe('ReservasAsistenteService.reservadasJunto', () => {
  it('el extra que empieza al acabar la principal, aunque haya otros', async () => {
    const { servicio, prisma } = montar(principal, [
      extra(880, '2026-12-23T10:45:00.000Z', '2026-12-23T11:00:00.000Z'),
      extra(877, '2026-12-23T09:30:00.000Z', '2026-12-23T10:15:00.000Z'),
    ]);

    expect(await servicio.reservadasJunto(876, 7)).toEqual([877]);

    /* Misma conversación y usuario, la otra mitad, creada a la vez, activa,
       en la misma sede y con el mismo profesional. */
    expect(prisma.asistenteReserva.findMany).toHaveBeenCalledWith({
      where: {
        conversacionId: 'conv-1',
        userId: 7,
        esExtra: true,
        appointmentId: { not: 876 },
        createdAt: {
          gte: new Date(CREADA.getTime() - 2 * 60_000),
          lte: new Date(CREADA.getTime() + 2 * 60_000),
        },
        appointment: {
          is: {
            estado: { notIn: ESTADOS_ANULADOS },
            sedeId: 3,
            profesionalId: 10,
          },
        },
      },
      select: {
        appointmentId: true,
        appointment: { select: { horaInicio: true, horaFin: true } },
      },
    });
  });

  it('desde el extra, la principal que acaba justo antes', async () => {
    const { servicio, prisma } = montar(
      {
        ...principal,
        esExtra: true,
        appointment: {
          ...principal.appointment,
          horaInicio: new Date('2026-12-23T09:30:00.000Z'),
          horaFin: new Date('2026-12-23T10:15:00.000Z'),
        },
      },
      [extra(876, '2026-12-23T09:00:00.000Z', '2026-12-23T09:30:00.000Z')],
    );
    expect(await servicio.reservadasJunto(877, 7)).toEqual([876]);
    /* Desde el extra, la otra mitad es la principal. */
    const [consulta] = prisma.asistenteReserva.findMany.mock.calls[0] as [
      { where: { esExtra: boolean } },
    ];
    expect(consulta.where.esExtra).toBe(false);
  });

  it('una cita que no va pegada (antes, o más de dos horas después) no es de la misma reserva', async () => {
    const { servicio } = montar(principal, [
      extra(890, '2026-12-23T08:00:00.000Z', '2026-12-23T08:30:00.000Z'),
      extra(891, '2026-12-23T12:00:00.000Z', '2026-12-23T12:30:00.000Z'),
    ]);
    expect(await servicio.reservadasJunto(876, 7)).toEqual([]);
  });

  it('sin fila del asistente, de otro usuario o sin conversación: ninguna', async () => {
    expect(await montar(null, []).servicio.reservadasJunto(876, 7)).toEqual([]);
    const otro = montar(principal, [
      extra(877, '2026-12-23T09:30:00.000Z', '2026-12-23T10:15:00.000Z'),
    ]);
    expect(await otro.servicio.reservadasJunto(876, 8)).toEqual([]);
    expect(otro.prisma.asistenteReserva.findMany).not.toHaveBeenCalled();
    expect(
      await montar(
        { ...principal, conversacionId: null },
        [],
      ).servicio.reservadasJunto(876, 7),
    ).toEqual([]);
  });
});
