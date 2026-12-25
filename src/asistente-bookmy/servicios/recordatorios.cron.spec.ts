/* @nestjs/schedule solo trae ESM y Jest (CommonJS) no lo carga. El
   servicio de notificaciones es el de verdad: solo se sustituyen su
   gateway (sockets) y el correo. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('../../data/notification/notification.gateway', () => ({
  NotificationGateway: class {},
}));
jest.mock('../../data/email/mail.service', () => ({
  MailService: class {},
}));

import { AppointmentStatus } from '@prisma/client';
import { MailService } from '../../data/email/mail.service';
import { NotificationGateway } from '../../data/notification/notification.gateway';
import { NotificationService } from '../../data/notification/notification.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AsistenteConfigService } from './config.service';
import {
  PIE_CORREO_RECORDATORIO,
  RecordatoriosAsistenteCron,
  REINTENTO_RECORDATORIO_MS,
} from './recordatorios.cron';

const AHORA = new Date('2099-11-26T15:30:00.000Z');
const HORA_CITA = new Date('2099-11-27T15:30:00.000Z');
const minutosDespues = (base: Date, minutos: number) =>
  new Date(base.getTime() + minutos * 60_000);
const horasDespues = (base: Date, horas: number) =>
  minutosDespues(base, horas * 60);

/** La fila de asistente_reservas (y la hora de su cita), como en la base de datos. */
interface FilaReserva {
  id: number;
  userId: number;
  createdAt: Date;
  recordatorioEstado: string;
  recordatorioEnviadoEn: Date | null;
  recordatorioPara: Date;
  estadoCita: AppointmentStatus;
  horaInicio: Date;
  idioma: string;
}

/** Los filtros que usa el cron, evaluados como lo haría la base de datos. */
interface ConsultaReservas {
  where: {
    id?: { in: number[] };
    recordatorioEstado: string;
    recordatorioPara?: { lte?: Date; gt?: Date };
    appointment?: { is: { horaInicio: { lte: Date } } };
  };
}

function encaja(fila: FilaReserva, q: ConsultaReservas): boolean {
  const { where } = q;
  if (fila.recordatorioEstado !== where.recordatorioEstado) return false;
  if (where.id && !where.id.in.includes(fila.id)) return false;
  const para = fila.recordatorioPara.getTime();
  const { lte, gt } = where.recordatorioPara ?? {};
  if (lte && para > lte.getTime()) return false;
  if (gt && para <= gt.getTime()) return false;
  const inicio = where.appointment?.is.horaInicio.lte;
  if (inicio && fila.horaInicio.getTime() > inicio.getTime()) return false;
  return true;
}

interface FiltroReserva {
  id: number;
  recordatorioEstado: string;
}

interface CambiosReserva {
  recordatorioEstado?: string;
  recordatorioEnviadoEn?: Date | null;
  recordatorioPara?: Date;
}

interface NotificacionGuardada {
  id: number;
  userId: number;
  type: string;
  title: string;
}

function montar(estadoCita: AppointmentStatus = AppointmentStatus.CONFIRMED) {
  /* Reservada tres días antes; el recordatorio, un día antes de la cita. */
  const fila: FilaReserva = {
    id: 1,
    userId: 7,
    createdAt: horasDespues(AHORA, -72),
    recordatorioEstado: 'PENDIENTE',
    recordatorioEnviadoEn: null,
    recordatorioPara: AHORA,
    estadoCita,
    horaInicio: HORA_CITA,
    idioma: 'es',
  };
  const cita = () => ({
    id: 501,
    estado: fila.estadoCita,
    horaInicio: fila.horaInicio,
    service: {
      translations: [
        { language: 'es', name: 'Manicura semipermanente' },
        { language: 'en', name: 'Gel manicure' },
      ],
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
      UserData: {
        name: 'Lucía',
        idioma: fila.idioma,
        email: 'lucia@ejemplo.es',
      },
    },
  });
  /* Las notificaciones que quedan guardadas (lo que ve el usuario). */
  const avisos: NotificacionGuardada[] = [];
  const prisma = {
    asistenteReserva: {
      findMany: jest.fn((q: ConsultaReservas) =>
        Promise.resolve(
          encaja(fila, q)
            ? [
                {
                  id: fila.id,
                  userId: fila.userId,
                  createdAt: fila.createdAt,
                  recordatorioPara: fila.recordatorioPara,
                  appointment: cita(),
                },
              ]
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
          if (q.data.recordatorioEstado !== undefined) {
            fila.recordatorioEstado = q.data.recordatorioEstado;
          }
          if (q.data.recordatorioEnviadoEn !== undefined) {
            fila.recordatorioEnviadoEn = q.data.recordatorioEnviadoEn;
          }
          if (q.data.recordatorioPara !== undefined) {
            fila.recordatorioPara = q.data.recordatorioPara;
          }
          return Promise.resolve({ count: 1 });
        },
      ),
    },
    notification: {
      create: jest.fn(
        (q: { data: { userId: number; type: string; title: string } }) => {
          const guardada = { id: avisos.length + 1, ...q.data };
          avisos.push(guardada);
          return Promise.resolve(guardada);
        },
      ),
    },
    asistenteConversacion: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    /* La consulta SQL de los que ya no encajan con la hora de su cita:
       pendiente, sin reintento en curso, cita a más de un día y el aviso
       ni un día ni dos horas antes. */
    $queryRaw: jest.fn((q: { values: unknown[] }) => {
      const [reintento, unDia] = q.values as [Date, Date];
      const inicio = fila.horaInicio.getTime();
      const para = fila.recordatorioPara.getTime();
      const desfasada =
        fila.recordatorioEstado === 'PENDIENTE' &&
        para > reintento.getTime() &&
        inicio > unDia.getTime() &&
        para !== horasDespues(fila.horaInicio, -24).getTime() &&
        para !== horasDespues(fila.horaInicio, -2).getTime();
      return Promise.resolve(desfasada ? [{ id: fila.id }] : []);
    }),
  };
  const gateway = { emitToUser: jest.fn().mockReturnValue(true) };
  const notificaciones = new NotificationService(
    prisma as unknown as PrismaService,
    gateway as unknown as NotificationGateway,
  );
  const correo = { sendGenerico: jest.fn().mockResolvedValue(undefined) };
  const config = { obtener: jest.fn() };
  /* Dos servidores con el mismo cron y la misma base de datos. */
  const nuevoCron = () =>
    new RecordatoriosAsistenteCron(
      prisma as unknown as PrismaService,
      notificaciones,
      correo as unknown as MailService,
      config as unknown as AsistenteConfigService,
    );
  return { fila, prisma, avisos, gateway, correo, config, nuevoCron };
}

describe('RecordatoriosAsistenteCron.enviarLote', () => {
  it('dos pasadas a la vez: el recordatorio sale una sola vez', async () => {
    const { fila, avisos, correo, nuevoCron } = montar();

    const enviados = await Promise.all([
      nuevoCron().enviarLote(AHORA),
      nuevoCron().enviarLote(AHORA),
    ]);

    expect(enviados.sort()).toEqual([0, 1]);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({
      userId: 7,
      type: 'asistente.recordatorio',
      title: 'Recordatorio de tu cita',
    });
    expect(correo.sendGenerico).toHaveBeenCalledTimes(1);
    expect(fila.recordatorioEstado).toBe('ENVIADO');
    expect(fila.recordatorioEnviadoEn).toBeInstanceOf(Date);
  });

  it('si el aviso no se puede guardar, vuelve a pendiente y se reintenta a los 10 minutos', async () => {
    const { fila, prisma, avisos, correo, nuevoCron } = montar();
    /* Falla de verdad: la base de datos no guarda la notificación. */
    prisma.notification.create.mockRejectedValueOnce(new Error('sin conexión'));
    const cron = nuevoCron();

    expect(await cron.enviarLote(AHORA)).toBe(0);
    expect(fila.recordatorioEstado).toBe('PENDIENTE');
    expect(fila.recordatorioEnviadoEn).toBeNull();
    expect(fila.recordatorioPara).toEqual(
      new Date(AHORA.getTime() + REINTENTO_RECORDATORIO_MS),
    );
    /* Sin aviso en la app tampoco sale el correo. */
    expect(correo.sendGenerico).not.toHaveBeenCalled();

    /* La pasada de 5 minutos después aún no lo toca. */
    expect(await cron.enviarLote(minutosDespues(AHORA, 5))).toBe(0);
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);

    expect(await cron.enviarLote(minutosDespues(AHORA, 10))).toBe(1);
    expect(fila.recordatorioEstado).toBe('ENVIADO');
    expect(avisos).toHaveLength(1);
    expect(correo.sendGenerico).toHaveBeenCalledTimes(1);
  });

  it('si la cita empieza antes de reintentarlo, queda omitido', async () => {
    const { fila, prisma, avisos, nuevoCron } = montar();
    prisma.notification.create.mockRejectedValueOnce(new Error('sin conexión'));
    const cron = nuevoCron();

    expect(await cron.enviarLote(AHORA)).toBe(0);
    expect(await cron.enviarLote(minutosDespues(HORA_CITA, 1))).toBe(0);

    expect(fila.recordatorioEstado).toBe('OMITIDO');
    expect(avisos).toHaveLength(0);
  });

  it('si falla el correo, el aviso de la app cuenta y no se repite', async () => {
    const { fila, avisos, correo, nuevoCron } = montar();
    correo.sendGenerico.mockRejectedValueOnce(new Error('SMTP caído'));
    const cron = nuevoCron();

    expect(await cron.enviarLote(AHORA)).toBe(1);
    expect(fila.recordatorioEstado).toBe('ENVIADO');

    expect(await cron.enviarLote(minutosDespues(AHORA, 10))).toBe(0);
    expect(avisos).toHaveLength(1);
    expect(correo.sendGenerico).toHaveBeenCalledTimes(1);
  });

  it('si el aviso se guarda pero no se puede empujar por el socket, no se duplica', async () => {
    const { fila, avisos, gateway, nuevoCron } = montar();
    gateway.emitToUser.mockImplementation(() => {
      throw new Error('socket cerrado');
    });
    const cron = nuevoCron();

    expect(await cron.enviarLote(AHORA)).toBe(1);
    expect(await cron.enviarLote(minutosDespues(AHORA, 10))).toBe(0);

    expect(fila.recordatorioEstado).toBe('ENVIADO');
    expect(avisos).toHaveLength(1);
  });

  it('una cita cancelada no recibe recordatorio', async () => {
    const { fila, avisos, nuevoCron } = montar(AppointmentStatus.CANCELLED);

    expect(await nuevoCron().enviarLote(AHORA)).toBe(0);
    expect(fila.recordatorioEstado).toBe('OMITIDO');
    expect(avisos).toHaveLength(0);
  });

  it('si la cita se mueve a más tarde, no avisa a la hora vieja sino un día antes de la nueva', async () => {
    const { fila, avisos, nuevoCron } = montar();
    fila.horaInicio = horasDespues(HORA_CITA, 72);
    const cron = nuevoCron();

    expect(await cron.enviarLote(AHORA)).toBe(0);
    expect(avisos).toHaveLength(0);
    expect(fila.recordatorioEstado).toBe('PENDIENTE');
    expect(fila.recordatorioPara).toEqual(horasDespues(AHORA, 72));

    expect(await cron.enviarLote(horasDespues(AHORA, 71))).toBe(0);
    expect(await cron.enviarLote(horasDespues(AHORA, 72))).toBe(1);
    expect(avisos).toHaveLength(1);
    expect(fila.recordatorioEstado).toBe('ENVIADO');
  });

  it('si la cita se mueve a antes y ya toca, avisa en la siguiente pasada', async () => {
    const { fila, avisos, nuevoCron } = montar();
    /* Era para dentro de tres días (aviso dentro de dos); ahora es dentro de 5 horas. */
    fila.recordatorioPara = horasDespues(AHORA, 48);
    fila.horaInicio = horasDespues(AHORA, 5);

    expect(await nuevoCron().enviarLote(AHORA)).toBe(1);
    expect(avisos).toHaveLength(1);
    expect(fila.recordatorioEstado).toBe('ENVIADO');
  });

  it('si la cita se mueve a antes pero aún no toca, avisa un día antes de la nueva hora', async () => {
    const { fila, avisos, nuevoCron } = montar();
    fila.recordatorioPara = horasDespues(AHORA, 48);
    fila.horaInicio = horasDespues(AHORA, 30);
    const cron = nuevoCron();

    expect(await cron.enviarLote(AHORA)).toBe(0);
    expect(await cron.enviarLote(horasDespues(AHORA, 5))).toBe(0);
    expect(avisos).toHaveLength(0);
    expect(await cron.enviarLote(horasDespues(AHORA, 6))).toBe(1);
    expect(avisos).toHaveLength(1);
  });

  it('si la cita se mueve a más de un día después, la siguiente pasada ya guarda la hora nueva', async () => {
    const { fila, prisma, avisos, nuevoCron } = montar();
    /* Era para dentro de tres días (aviso dentro de dos); se mueve cinco días más tarde. */
    fila.recordatorioPara = horasDespues(AHORA, 48);
    fila.horaInicio = horasDespues(AHORA, 192);
    const cron = nuevoCron();

    expect(await cron.enviarLote(AHORA)).toBe(0);
    expect(fila.recordatorioEstado).toBe('PENDIENTE');
    expect(fila.recordatorioPara).toEqual(horasDespues(AHORA, 168));
    /* Ya encaja: las pasadas siguientes no la vuelven a tocar. */
    expect(await cron.enviarLote(minutosDespues(AHORA, 5))).toBe(0);
    expect(prisma.asistenteReserva.updateMany).toHaveBeenCalledTimes(1);
    /* A la hora vieja no sale nada; un día antes de la nueva, sí. */
    expect(await cron.enviarLote(horasDespues(AHORA, 48))).toBe(0);
    expect(avisos).toHaveLength(0);
    expect(await cron.enviarLote(horasDespues(AHORA, 168))).toBe(1);
    expect(avisos).toHaveLength(1);
  });

  it('si la cita se mueve a antes pero a más de un día, guarda ya la hora nueva', async () => {
    const { fila, avisos, nuevoCron } = montar();
    /* Era para dentro de siete días; ahora es dentro de dos. */
    fila.recordatorioPara = horasDespues(AHORA, 144);
    fila.horaInicio = horasDespues(AHORA, 48);
    const cron = nuevoCron();

    expect(await cron.enviarLote(AHORA)).toBe(0);
    expect(fila.recordatorioPara).toEqual(horasDespues(AHORA, 24));
    expect(await cron.enviarLote(horasDespues(AHORA, 24))).toBe(1);
    expect(avisos).toHaveLength(1);
  });

  it('una cita reservada con menos de un día sale dos horas antes, sin tocar la fila antes', async () => {
    const { fila, prisma, avisos, nuevoCron } = montar();
    fila.createdAt = AHORA;
    fila.horaInicio = horasDespues(AHORA, 10);
    fila.recordatorioPara = horasDespues(AHORA, 8);
    const cron = nuevoCron();

    expect(await cron.enviarLote(horasDespues(AHORA, 1))).toBe(0);
    expect(prisma.asistenteReserva.updateMany).not.toHaveBeenCalled();
    expect(await cron.enviarLote(horasDespues(AHORA, 8))).toBe(1);
    expect(avisos).toHaveLength(1);
  });

  it('el correo del recordatorio dice que lo reservó con el asistente, en su idioma', async () => {
    const { fila, correo, nuevoCron } = montar();
    fila.idioma = 'en';

    expect(await nuevoCron().enviarLote(AHORA)).toBe(1);
    const enviado = (correo.sendGenerico.mock.calls as unknown[][])[0][0] as {
      asunto: string;
      mensaje: string;
      pie: string;
      idioma: string;
    };
    expect(enviado.asunto).toBe('Appointment reminder');
    expect(enviado.mensaje).toContain(
      'Gel manicure at Estudio Aura, tomorrow at ',
    );
    expect(enviado.pie).toBe(PIE_CORREO_RECORDATORIO.en);
    expect(enviado.idioma).toBe('en');
  });

  it('en español, el pie en español', async () => {
    const { correo, nuevoCron } = montar();

    expect(await nuevoCron().enviarLote(AHORA)).toBe(1);
    const enviado = (correo.sendGenerico.mock.calls as unknown[][])[0][0] as {
      mensaje: string;
      pie: string;
      idioma: string;
    };
    expect(enviado.mensaje).toContain(
      'Manicura semipermanente en Estudio Aura, mañana a las ',
    );
    expect(enviado.pie).toBe(PIE_CORREO_RECORDATORIO.es);
    expect(enviado.idioma).toBe('es');
  });
});

describe('RecordatoriosAsistenteCron.limpiarConversaciones', () => {
  afterEach(() => jest.restoreAllMocks());

  it('nunca borra conversaciones de menos de 7 días, diga lo que diga la fila', async () => {
    const { prisma, config, nuevoCron } = montar();
    const ahora = AHORA.getTime();
    jest.spyOn(Date, 'now').mockReturnValue(ahora);

    config.obtener.mockResolvedValue({ diasRetencion: 1 });
    await nuevoCron().limpiarConversaciones();
    config.obtener.mockResolvedValue({ diasRetencion: 90 });
    await nuevoCron().limpiarConversaciones();

    expect(prisma.asistenteConversacion.deleteMany.mock.calls).toEqual([
      [{ where: { updatedAt: { lt: new Date(ahora - 7 * 86_400_000) } } }],
      [{ where: { updatedAt: { lt: new Date(ahora - 90 * 86_400_000) } } }],
    ]);
  });
});
