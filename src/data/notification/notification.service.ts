import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationGateway } from './notification.gateway';

export interface NewReservationNotificationInput {
  appointmentId: number;
  sedeId: number;
  sedeNombre: string;
  serviceId: number;
  serviceNombre: string;
  profesionalId: number;
  profesionalNombre: string;
  clienteNombre: string;
  fecha: Date;
  horaInicio: Date;
}

export type AppointmentChangeType =
  | 'REASSIGNED'
  | 'RESCHEDULED'
  | 'CANCELLED';

export interface AppointmentChangedNotificationInput {
  appointmentId: number;
  clienteUserId: number;
  changeType: AppointmentChangeType;
  serviceNombre: string;
  sedeNombre: string;
  fecha: Date;
  horaInicio: Date;
  profesionalNombre?: string | null;
}

/** Un aviso con el mismo texto para uno o varios usuarios. */
export interface AvisoUsuario {
  tipo: string;
  titulo: string;
  cuerpo: string;
  datos?: Record<string, unknown>;
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: NotificationGateway,
  ) {}

  /** Solo la guarda en la base de datos. */
  private guardar(
    userId: number,
    type: string,
    title: string,
    body: string,
    data?: Record<string, unknown>,
  ) {
    return this.prisma.notification.create({
      data: {
        userId,
        type,
        title,
        body,
        data: (data ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }

  private async create(
    userId: number,
    type: string,
    title: string,
    body: string,
    data?: Record<string, unknown>,
  ) {
    const notification = await this.guardar(userId, type, title, body, data);

    // Push en tiempo real si el destinatario está conectado. Si no lo
    // está, igual queda persistida y la va a ver la próxima vez que
    // consulte /notifications.
    this.gateway.emitToUser(userId, notification);

    return notification;
  }

  /**
   * Un aviso a un solo usuario cuando quien llama necesita saber si llegó
   * (por ejemplo, los recordatorios del Asistente Bookmy, que se
   * reintentan). A diferencia de notificarActividad, si no se puede
   * guardar lanza el error. El push en tiempo real es best-effort: la
   * notificación ya está guardada y reintentarla la duplicaría.
   */
  async notificarUsuario(userId: number, aviso: AvisoUsuario): Promise<void> {
    const notification = await this.guardar(
      userId,
      aviso.tipo.slice(0, 50),
      aviso.titulo,
      aviso.cuerpo,
      aviso.datos,
    );
    try {
      this.gateway.emitToUser(userId, notification);
    } catch (e) {
      this.logger.warn(
        `Notificación ${notification.id} guardada, pero no se pudo empujar al usuario ${userId}: ${e instanceof Error ? e.message : e}`,
      );
    }
  }

  /**
   * Aviso genérico de actividad del panel (ActividadListener) o de una
   * automatización: el mismo texto a varios usuarios. Best-effort.
   */
  async notificarActividad(
    userIds: number[],
    aviso: AvisoUsuario,
  ): Promise<void> {
    await Promise.all(
      userIds.map((id) =>
        this.create(id, aviso.tipo.slice(0, 50), aviso.titulo, aviso.cuerpo, aviso.datos).catch((e) =>
          this.logger.warn(`No se pudo notificar al usuario ${id}: ${e instanceof Error ? e.message : e}`),
        ),
      ),
    );
  }

  /**
   * El mismo aviso a los dueños (COMPANY_ADMIN) de una empresa: la campana
   * del panel. Lo usan los avisos de Bookmy CRM Pro (pago vencido, prueba
   * por terminar, uso inusual o bajo) además del correo. Best-effort.
   */
  async notificarDuenosEmpresa(
    empresaId: number,
    aviso: { tipo: string; titulo: string; cuerpo: string; datos?: Record<string, unknown> },
  ): Promise<void> {
    try {
      const duenos = await this.prisma.adminProfile.findMany({
        where: { empresaId, user: { role: Role.COMPANY_ADMIN } },
        select: { userId: true },
      });
      const ids = [...new Set(duenos.map((d) => d.userId))];
      if (ids.length) await this.notificarActividad(ids, aviso);
    } catch (e) {
      this.logger.warn(`No se pudo notificar a la empresa ${empresaId}: ${e instanceof Error ? e.message : e}`);
    }
  }

  /**
   * Notifica al/los BRANCH_ADMIN de la sede donde se hizo una reserva, a
   * todos los SUPER_ADMIN de la plataforma, y al profesional asignado (si
   * ya tiene acceso vinculado — ver profesional.service.ts vincular-acceso).
   * Best-effort: si algo falla acá, nunca debe tumbar la creación de la
   * cita (el llamador debe atrapar el error, no dejar que se propague).
   */
  async notifyNewReservation(
    input: NewReservationNotificationInput,
  ): Promise<void> {
    const [branchAdmins, superAdmins, profesional] = await Promise.all([
      this.prisma.adminProfile.findMany({
        where: { sedeId: input.sedeId },
        select: { userId: true },
      }),
      this.prisma.users.findMany({
        where: { role: 'SUPER_ADMIN' },
        select: { id: true },
      }),
      this.prisma.profesional.findUnique({
        where: { id: input.profesionalId },
        select: { user_id: true },
      }),
    ]);

    const adminIds = new Set<number>([
      ...branchAdmins.map((a) => a.userId),
      ...superAdmins.map((u) => u.id),
    ]);
    const profesionalUserId = profesional?.user_id ?? null;

    if (adminIds.size === 0 && !profesionalUserId) {
      this.logger.warn(
        `No hay BRANCH_ADMIN, SUPER_ADMIN ni profesional con acceso a quien notificar la reserva ${input.appointmentId} (sedeId=${input.sedeId}).`,
      );
      return;
    }

    const horaLabel = input.horaInicio.toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Madrid',
    });
    const fechaLabel = input.fecha.toLocaleDateString('es-ES', {
      timeZone: 'Europe/Madrid',
    });
    const sedeNombre = input.sedeNombre.trim();

    const title = 'Nueva reserva';
    const data = {
      appointmentId: input.appointmentId,
      sedeId: input.sedeId,
      sedeNombre,
      serviceId: input.serviceId,
      serviceNombre: input.serviceNombre,
      profesionalId: input.profesionalId,
      profesionalNombre: input.profesionalNombre,
      clienteNombre: input.clienteNombre,
      fecha: input.fecha.toISOString(),
      horaInicio: input.horaInicio.toISOString(),
    };

    const notifications: Promise<unknown>[] = [];

    // Admins: mensaje con el nombre del profesional (no es obvio para ellos).
    const adminBody = `${input.clienteNombre} reservó ${input.serviceNombre} con ${input.profesionalNombre} el ${fechaLabel} a las ${horaLabel} en ${sedeNombre}.`;
    for (const userId of adminIds) {
      if (userId === profesionalUserId) continue; // evita duplicar si coincidiera
      notifications.push(this.create(userId, 'NEW_RESERVATION', title, adminBody, data));
    }

    // Profesional: mensaje en segunda persona, sin repetir su propio nombre.
    if (profesionalUserId) {
      const profesionalBody = `${input.clienteNombre} te reservó ${input.serviceNombre} el ${fechaLabel} a las ${horaLabel} en ${sedeNombre}.`;
      notifications.push(
        this.create(profesionalUserId, 'NEW_RESERVATION', title, profesionalBody, data),
      );
    }

    await Promise.all(notifications);
  }

  /**
   * Avisa al cliente cuando SU cita cambia por una acción de otra persona
   * (se reasigna a otro especialista, se reprograma, o se cancela) — por
   * ejemplo cuando resuelve un choque generado por AppointmentService.extend().
   * Best-effort, igual que notifyNewReservation: nunca debe tumbar la
   * operación que la disparó.
   */
  async notifyAppointmentChanged(
    input: AppointmentChangedNotificationInput,
  ): Promise<void> {
    const horaLabel = input.horaInicio.toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Madrid',
    });
    const fechaLabel = input.fecha.toLocaleDateString('es-ES', {
      timeZone: 'Europe/Madrid',
    });
    const sedeNombre = input.sedeNombre.trim();

    const titles: Record<AppointmentChangeType, string> = {
      REASSIGNED: 'Cambio de especialista',
      RESCHEDULED: 'Tu cita fue reprogramada',
      CANCELLED: 'Tu cita fue cancelada',
    };

    const bodies: Record<AppointmentChangeType, string> = {
      REASSIGNED: `Tu cita de ${input.serviceNombre} el ${fechaLabel} a las ${horaLabel} en ${sedeNombre} ahora la atiende ${input.profesionalNombre ?? 'otro especialista'}.`,
      RESCHEDULED: `Tu cita de ${input.serviceNombre} en ${sedeNombre} se reprogramó para el ${fechaLabel} a las ${horaLabel}.`,
      CANCELLED: `Tu cita de ${input.serviceNombre} el ${fechaLabel} a las ${horaLabel} en ${sedeNombre} fue cancelada.`,
    };

    const data = {
      appointmentId: input.appointmentId,
      changeType: input.changeType,
      sedeNombre,
      serviceNombre: input.serviceNombre,
      profesionalNombre: input.profesionalNombre ?? null,
      fecha: input.fecha.toISOString(),
      horaInicio: input.horaInicio.toISOString(),
    };

    await this.create(
      input.clienteUserId,
      `APPOINTMENT_${input.changeType}`,
      titles[input.changeType],
      bodies[input.changeType],
      data,
    );
  }

  async findForUser(
    userId: number,
    params: { onlyUnread?: boolean; page?: number; limit?: number },
  ) {
    const page = params.page && params.page > 0 ? params.page : 1;
    const limit = params.limit && params.limit > 0 ? params.limit : 20;

    const where = {
      userId,
      ...(params.onlyUnread ? { read: false } : {}),
    };

    const [items, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, read: false } }),
    ]);

    return {
      items,
      unreadCount,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async countUnread(userId: number): Promise<number> {
    return this.prisma.notification.count({ where: { userId, read: false } });
  }

  async markAsRead(id: number, userId: number) {
    const notification = await this.prisma.notification.findUnique({
      where: { id },
    });
    if (!notification || notification.userId !== userId) {
      throw new NotFoundException('Notificación no encontrada.');
    }
    if (notification.read) return notification;

    return this.prisma.notification.update({
      where: { id },
      data: { read: true, readAt: new Date() },
    });
  }

  async markAllAsRead(userId: number): Promise<{ actualizadas: number }> {
    const result = await this.prisma.notification.updateMany({
      where: { userId, read: false },
      data: { read: true, readAt: new Date() },
    });
    return { actualizadas: result.count };
  }
}
