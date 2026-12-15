/* @nestjs/schedule solo trae ESM y Jest (CommonJS) no lo carga. Los
   servicios de avisos y correo se sustituyen: aquí solo importa cuántas
   veces se llaman. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('../../data/notification/notification.service', () => ({
  NotificationService: class {},
}));
jest.mock('../../data/email/mail.service', () => ({
  MailService: class {},
}));

import { AppointmentStatus } from '@prisma/client';
import { MailService } from '../../data/email/mail.service';
import { NotificationService } from '../../data/notification/notification.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AsistenteConfigService } from './config.service';
import { RecordatoriosAsistenteCron } from './recordatorios.cron';

const AHORA = new Date('2099-11-26T15:30:00.000Z');

/** La fila de asistente_reservas, como la tendría la base de datos. */
interface FilaReserva {
  id: number;
  userId: number;
  recordatorioEstado: string;
  recordatorioEnviadoEn: Date | null;
  estadoCita: AppointmentStatus;
}

interface FiltroReserva {
  id: number;
  recordatorioEstado: string;
}

interface CambiosReserva {
  recordatorioEstado: string;
  recordatorioEnviadoEn?: Date | null;
}

function montar(estadoCita: AppointmentStatus = AppointmentStatus.CONFIRMED) {
  const fila: FilaReserva = {
    id: 1,
    userId: 7,
    recordatorioEstado: 'PENDIENTE',
    recordatorioEnviadoEn: null,
    estadoCita,
  };
  const cita = () => ({
    id: 501,
    estado: fila.estadoCita,
    horaInicio: new Date('2099-11-27T15:30:00.000Z'),
    service: {
      translations: [{ language: 'es', name: 'Manicura semipermanente' }],
    },
    profesional: { nombre: 'Andrea' },
    sede: {
      nombre: 'Estudio Aura',
      direccion: 'C. Larios 4, Málaga',
      zonaHoraria: 'Europe/Madrid',
      country: null,
    },
    user: {
      email: 'lucia@ejemplo.es',
      UserData: { name: 'Lucía', idioma: 'es', email: 'lucia@ejemplo.es' },
    },
  });
  const prisma = {
    asistenteReserva: {
      findMany: jest.fn(() =>
        Promise.resolve(
          fila.recordatorioEstado === 'PENDIENTE'
            ? [{ id: fila.id, userId: fila.userId, appointment: cita() }]
            : [],
        ),
      ),
      /* Solo cambia la fila si sigue en el estado del filtro. */
      updateMany: jest.fn(
        (q: { where: FiltroReserva; data: CambiosReserva }) => {
          if (
            q.where.id !== fila.id ||
            q.where.recordatorioEstado !== fila.recordatorioEstado
          ) {
            return Promise.resolve({ count: 0 });
          }
          fila.recordatorioEstado = q.data.recordatorioEstado;
          if (q.data.recordatorioEnviadoEn !== undefined) {
            fila.recordatorioEnviadoEn = q.data.recordatorioEnviadoEn;
          }
          return Promise.resolve({ count: 1 });
        },
      ),
    },
  };
  const notificaciones = {
    notificarActividad: jest.fn<Promise<void>, unknown[]>(),
  };
  notificaciones.notificarActividad.mockResolvedValue();
  const correo = { sendGenerico: jest.fn().mockResolvedValue(undefined) };
  /* Dos servidores con el mismo cron y la misma base de datos. */
  const nuevoCron = () =>
    new RecordatoriosAsistenteCron(
      prisma as unknown as PrismaService,
      notificaciones as unknown as NotificationService,
      correo as unknown as MailService,
      {} as AsistenteConfigService,
    );
  return { fila, prisma, notificaciones, correo, nuevoCron };
}

describe('RecordatoriosAsistenteCron.enviarLote', () => {
  it('dos pasadas a la vez: el recordatorio sale una sola vez', async () => {
    const { fila, notificaciones, correo, nuevoCron } = montar();

    const enviados = await Promise.all([
      nuevoCron().enviarLote(AHORA),
      nuevoCron().enviarLote(AHORA),
    ]);

    expect(enviados.sort()).toEqual([0, 1]);
    expect(notificaciones.notificarActividad).toHaveBeenCalledTimes(1);
    expect(correo.sendGenerico).toHaveBeenCalledTimes(1);
    expect(fila.recordatorioEstado).toBe('ENVIADO');
    expect(fila.recordatorioEnviadoEn).toBeInstanceOf(Date);
  });

  it('si el envío falla, vuelve a pendiente y la pasada siguiente lo reintenta', async () => {
    const { fila, notificaciones, nuevoCron } = montar();
    notificaciones.notificarActividad.mockRejectedValueOnce(
      new Error('sin conexión'),
    );
    const cron = nuevoCron();

    expect(await cron.enviarLote(AHORA)).toBe(0);
    expect(fila.recordatorioEstado).toBe('PENDIENTE');
    expect(fila.recordatorioEnviadoEn).toBeNull();

    expect(await cron.enviarLote(AHORA)).toBe(1);
    expect(fila.recordatorioEstado).toBe('ENVIADO');
    expect(notificaciones.notificarActividad).toHaveBeenCalledTimes(2);
  });

  it('una cita cancelada no recibe recordatorio', async () => {
    const { fila, notificaciones, nuevoCron } = montar(
      AppointmentStatus.CANCELLED,
    );

    expect(await nuevoCron().enviarLote(AHORA)).toBe(0);
    expect(fila.recordatorioEstado).toBe('OMITIDO');
    expect(notificaciones.notificarActividad).not.toHaveBeenCalled();
  });
});
