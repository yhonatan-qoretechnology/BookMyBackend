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
import { Role } from '@prisma/client';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { PropuestaGuardada, TramoGuardado } from '../asistente-bookmy.tipos';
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

/* ── reservar: la fila de asistente_reservas de cada cita ───────── */

const AHORA = new Date('2026-12-22T10:00:00.000Z');

const tramo = (
  servicioId: number,
  servicio: string,
  inicio: string,
  fin: string,
  importe: number,
): TramoGuardado => ({
  servicioId,
  servicio,
  profesionalId: 10,
  profesional: 'Lucía',
  inicio,
  fin,
  duracion: 30,
  importe,
  moneda: 'EUR',
});

/** Un corte con su extra en Demo Playa (sede 6, de la empresa 3). */
const CORTE = tramo(
  1,
  'Corte',
  '2026-12-30T09:00:00.000Z',
  '2026-12-30T09:30:00.000Z',
  20,
);
const BARBA = tramo(
  2,
  'Barba',
  '2026-12-30T09:30:00.000Z',
  '2026-12-30T10:00:00.000Z',
  8,
);
const propuesta: PropuestaGuardada = {
  ref: 'p-1',
  tipo: 'RESERVA',
  turno: 2,
  expiraEn: '2026-12-22T10:30:00.000Z',
  sedeId: 6,
  sede: 'Demo Playa',
  tramos: [CORTE, BARBA],
};
const cliente: AuthenticatedUser = {
  userId: 109,
  email: 'cliente@bookmy.test',
  role: Role.CLIENT,
};

/** Las citas salen con los ids 916, 917…; la sede 6 es de la empresa 3. */
function montarReserva() {
  let siguiente = 916;
  const citas = {
    create: jest.fn(() => Promise.resolve({ id: siguiente++ })),
  };
  const prisma = {
    sede: { findUnique: jest.fn().mockResolvedValue({ empresaId: 3 }) },
    asistenteReserva: { create: jest.fn().mockResolvedValue({}) },
  };
  const servicio = new ReservasAsistenteService(
    prisma as never,
    citas as never,
  );
  const reservar = (modoPrueba = false) =>
    servicio.reservar({
      propuesta,
      sesion: cliente,
      conversacionId: 'conv-1',
      modoPrueba,
    });
  return { reservar, prisma, citas };
}

/** Lo que devuelve reservar con las dos citas hechas (lo que ve la app). */
const RESERVADA = {
  creadas: [
    { id: 916, tramo: CORTE },
    { id: 917, tramo: BARBA },
  ],
  fallidas: [],
  /* Un día antes del corte. */
  recordatorio: new Date('2026-12-29T09:00:00.000Z'),
};

/** La fila de una cita de la app, con la empresa que se le pase. */
const filas = (empresaId: number | null) => [
  {
    data: {
      appointmentId: 916,
      conversacionId: 'conv-1',
      userId: 109,
      importe: 20,
      moneda: 'EUR',
      esExtra: false,
      recordatorioPara: new Date('2026-12-29T09:00:00.000Z'),
      recordatorioEstado: 'PENDIENTE',
      empresaId,
    },
  },
  {
    data: {
      appointmentId: 917,
      conversacionId: 'conv-1',
      userId: 109,
      importe: 8,
      moneda: 'EUR',
      esExtra: true,
      recordatorioPara: null,
      recordatorioEstado: 'OMITIDO',
      empresaId,
    },
  },
];

describe('ReservasAsistenteService.reservar · la empresa de cada fila de la app', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(AHORA);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('cada fila lleva la empresa de la sede de la cita, leída una sola vez', async () => {
    const { reservar, prisma, citas } = montarReserva();

    expect(await reservar()).toEqual(RESERVADA);

    /* Las dos citas son de la sede de la propuesta… */
    expect(citas.create).toHaveBeenCalledTimes(2);
    for (const [dto] of citas.create.mock.calls as unknown as Array<
      [{ sedeId: number }]
    >) {
      expect(dto.sedeId).toBe(6);
    }
    /* …y su empresa se lee una vez, por la sede. */
    expect(prisma.sede.findUnique).toHaveBeenCalledTimes(1);
    expect(prisma.sede.findUnique).toHaveBeenCalledWith({
      where: { id: 6 },
      select: { empresaId: true },
    });
    const [principal, extra] = filas(3);
    expect(prisma.asistenteReserva.create.mock.calls).toEqual([
      [principal],
      [extra],
    ]);
  });

  it.each([
    ['la sede ya no existe', () => Promise.resolve(null)],
    [
      'la base no responde',
      () => Promise.reject(new Error('la base no responde')),
    ],
  ])(
    'si no se puede saber la empresa (%s), la reserva sale igual y la fila va sin empresa',
    async (_caso, lectura) => {
      const { reservar, prisma } = montarReserva();
      prisma.sede.findUnique.mockImplementation(lectura);

      expect(await reservar()).toEqual(RESERVADA);

      const [principal, extra] = filas(null);
      expect(prisma.asistenteReserva.create.mock.calls).toEqual([
        [principal],
        [extra],
      ]);
    },
  );

  it('en modo prueba no crea citas ni filas ni pregunta la empresa', async () => {
    const { reservar, prisma, citas } = montarReserva();

    expect(await reservar(true)).toEqual({
      creadas: [
        { id: null, tramo: CORTE },
        { id: null, tramo: BARBA },
      ],
      fallidas: [],
      recordatorio: null,
    });

    expect(citas.create).not.toHaveBeenCalled();
    expect(prisma.sede.findUnique).not.toHaveBeenCalled();
    expect(prisma.asistenteReserva.create).not.toHaveBeenCalled();
  });

  it('si la cita principal falla, no pregunta la empresa ni apunta nada', async () => {
    const { reservar, prisma, citas } = montarReserva();
    citas.create.mockRejectedValueOnce(
      new Error('El profesional ya tiene una cita en ese horario'),
    );

    expect(await reservar()).toEqual({
      creadas: [],
      fallidas: [
        {
          tramo: CORTE,
          motivo: 'El profesional ya tiene una cita en ese horario',
        },
      ],
      recordatorio: null,
    });

    expect(citas.create).toHaveBeenCalledTimes(1);
    expect(prisma.sede.findUnique).not.toHaveBeenCalled();
    expect(prisma.asistenteReserva.create).not.toHaveBeenCalled();
  });
});
