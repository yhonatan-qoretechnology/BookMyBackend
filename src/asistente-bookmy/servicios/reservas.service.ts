import { HttpException, Injectable, Logger } from '@nestjs/common';
import { PaymentMethod } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AppointmentService } from '../../data/appointment/appointment.service';
import { CreateAppointmentDto } from '../../data/appointment/dto/create-appointment.dto';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { PropuestaGuardada, TramoGuardado } from '../asistente-bookmy.tipos';
import { momentoRecordatorio } from '../logica/recordatorio';
import { ESTADOS_ANULADOS } from './perfil.service';

/**
 * Las dos citas de una reserva con extra se crean en el mismo confirmar,
 * una detrás de otra: sus filas de asistente_reservas salen con segundos
 * de diferencia. Con este margen sobra.
 */
const MISMA_RESERVA_MS = 2 * 60_000;
/** El extra empieza justo al acabar (más el tiempo de limpieza, si lo hay). */
const HUECO_ENTRE_CITAS_MS = 2 * 60 * 60_000;

/**
 * Solo las filas con cita: las del panel sin cita (un alta, una
 * cancelación o un cambio) no son parte de ninguna reserva.
 */
function conCita<
  T extends { appointmentId: number | null; appointment: unknown },
>(
  fila: T,
): fila is T & {
  appointmentId: number;
  appointment: NonNullable<T['appointment']>;
} {
  return fila.appointmentId !== null && fila.appointment !== null;
}

/** Mensaje legible de un error de Nest (o de cualquier otro). */
export function mensajeDeError(e: unknown): string {
  if (e instanceof HttpException) {
    const r = e.getResponse();
    if (typeof r === 'string') return r;
    const m = (r as { message?: string | string[] })?.message;
    if (Array.isArray(m)) return m.join('. ');
    if (typeof m === 'string') return m;
  }
  return e instanceof Error ? e.message : 'Error desconocido';
}

export interface ResultadoReserva {
  creadas: Array<{ id: number | null; tramo: TramoGuardado }>;
  fallidas: Array<{ tramo: TramoGuardado; motivo: string }>;
  recordatorio: Date | null;
}

/**
 * Lo único que ESCRIBE en la agenda. Pasa siempre por
 * AppointmentService (las mismas validaciones, pagos y avisos al
 * negocio que una reserva hecha desde la app) y con la sesión del
 * propio cliente: nunca reserva ni cancela a nombre de otro.
 */
@Injectable()
export class ReservasAsistenteService {
  private readonly logger = new Logger(ReservasAsistenteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly citas: AppointmentService,
  ) {}

  async reservar(params: {
    propuesta: PropuestaGuardada;
    sesion: AuthenticatedUser;
    conversacionId: string;
    modoPrueba: boolean;
    notas?: string | null;
  }): Promise<ResultadoReserva> {
    const { propuesta, sesion } = params;
    const tramos = propuesta.tramos ?? [];
    const resultado: ResultadoReserva = { creadas: [], fallidas: [], recordatorio: null };
    if (!propuesta.sedeId || tramos.length === 0) {
      resultado.fallidas.push({ tramo: tramos[0], motivo: 'La propuesta está incompleta.' });
      return resultado;
    }
    const sedeId = propuesta.sedeId;
    /* La empresa de la sede, para las filas de asistente_reservas. Se lee
       una vez, al apuntar la primera cita (undefined = aún sin leer). */
    let empresaId: number | null | undefined;

    for (const [i, tramo] of tramos.entries()) {
      if (params.modoPrueba) {
        resultado.creadas.push({ id: null, tramo });
        continue;
      }
      const notas = [
        i === 0 ? 'Reservada con el Asistente Bookmy' : 'Extra añadido con el Asistente Bookmy',
        params.notas?.trim() ? params.notas.trim().slice(0, 300) : null,
      ]
        .filter(Boolean)
        .join(' · ');

      const dto: CreateAppointmentDto = {
        fecha: tramo.inicio,
        horaInicio: tramo.inicio,
        horaFin: tramo.fin,
        duracion: tramo.duracion,
        sedeId,
        serviceId: tramo.servicioId,
        profesionalId: tramo.profesionalId,
        userId: sesion.userId,
        paymentMethod: PaymentMethod.CASH,
        paymentAmount: tramo.importe,
        notas,
      };

      try {
        const cita = await this.citas.create(dto, sesion);
        const id = cita?.id ?? null;
        resultado.creadas.push({ id, tramo });

        if (id != null) {
          const recordatorio = i === 0 ? momentoRecordatorio(new Date(tramo.inicio)) : null;
          if (i === 0) resultado.recordatorio = recordatorio;
          if (empresaId === undefined) empresaId = await this.empresaDeLaSede(sedeId);
          await this.prisma.asistenteReserva
            .create({
              data: {
                appointmentId: id,
                conversacionId: params.conversacionId,
                userId: sesion.userId,
                importe: tramo.importe,
                moneda: tramo.moneda,
                esExtra: i > 0,
                recordatorioPara: recordatorio,
                recordatorioEstado: recordatorio ? 'PENDIENTE' : 'OMITIDO',
                empresaId,
              },
            })
            .catch((e) => this.logger.error(`No se pudo registrar la reserva ${id} del asistente: ${mensajeDeError(e)}`));
        }
      } catch (e) {
        const motivo = mensajeDeError(e);
        this.logger.warn(`El asistente no pudo crear la cita (tramo ${i + 1}) del usuario ${sesion.userId}: ${motivo}`);
        resultado.fallidas.push({ tramo, motivo });
        /* Sin el servicio principal no tiene sentido reservar el extra. */
        if (i === 0) break;
      }
    }
    return resultado;
  }

  /**
   * La empresa de la sede de la cita: la fila de la app la guarda igual
   * que las del panel. Nunca lanza: si no se puede leer, null, y la fila
   * se apunta igual, sin empresa (la cita ya está hecha).
   */
  private async empresaDeLaSede(sedeId: number): Promise<number | null> {
    try {
      const sede = await this.prisma.sede.findUnique({
        where: { id: sedeId },
        select: { empresaId: true },
      });
      return sede?.empresaId ?? null;
    } catch (e) {
      this.logger.warn(`No se pudo leer la empresa de la sede ${sedeId} para la reserva del asistente: ${mensajeDeError(e)}`);
      return null;
    }
  }

  /**
   * Las citas todavía activas que se reservaron junto con esta: el servicio
   * y el extra que el asistente reservó en el mismo «sí» son dos citas
   * (no hay un enlace entre ellas). Se reconocen por su fila en
   * asistente_reservas: misma conversación y mismo usuario, una principal
   * y otra extra creadas a la vez, en la misma sede, con el mismo
   * profesional y una justo detrás de la otra. Ninguna si la cita no la
   * reservó el asistente.
   */
  async reservadasJunto(citaId: number, userId: number): Promise<number[]> {
    const propia = await this.prisma.asistenteReserva.findUnique({
      where: { appointmentId: citaId },
      select: {
        conversacionId: true,
        userId: true,
        esExtra: true,
        createdAt: true,
        appointment: {
          select: {
            sedeId: true,
            profesionalId: true,
            horaInicio: true,
            horaFin: true,
          },
        },
      },
    });
    const cita = propia?.appointment;
    if (!propia?.conversacionId || !cita || propia.userId !== userId) return [];
    const creada = propia.createdAt.getTime();
    const otras = (
      await this.prisma.asistenteReserva.findMany({
        where: {
          conversacionId: propia.conversacionId,
          userId,
          esExtra: !propia.esExtra,
          appointmentId: { not: citaId },
          createdAt: {
            gte: new Date(creada - MISMA_RESERVA_MS),
            lte: new Date(creada + MISMA_RESERVA_MS),
          },
          appointment: {
            is: {
              estado: { notIn: ESTADOS_ANULADOS },
              sedeId: cita.sedeId,
              profesionalId: cita.profesionalId,
            },
          },
        },
        select: {
          appointmentId: true,
          appointment: { select: { horaInicio: true, horaFin: true } },
        },
      })
    ).filter(conCita);
    /* La principal acaba y el extra empieza justo después. */
    const separacion = (o: (typeof otras)[number]) => {
      const [antes, despues] = propia.esExtra
        ? [o.appointment, cita]
        : [cita, o.appointment];
      return despues.horaInicio.getTime() - antes.horaFin.getTime();
    };
    const pegada = otras
      .filter((o) => {
        const ms = separacion(o);
        return ms >= 0 && ms <= HUECO_ENTRE_CITAS_MS;
      })
      .sort((a, b) => separacion(a) - separacion(b))[0];
    return pegada ? [pegada.appointmentId] : [];
  }

  async cancelar(params: { citaId: number; sesion: AuthenticatedUser; modoPrueba: boolean }): Promise<{ ok: boolean; motivo?: string }> {
    const cita = await this.prisma.appointment.findUnique({
      where: { id: params.citaId },
      select: { userId: true },
    });
    if (!cita || cita.userId !== params.sesion.userId) {
      return { ok: false, motivo: 'Esa cita no es tuya o ya no existe.' };
    }
    if (params.modoPrueba) return { ok: true };
    try {
      await this.citas.cancel(params.citaId, 'Cancelada por el cliente con el Asistente Bookmy', params.sesion);
      await this.prisma.asistenteReserva.updateMany({
        where: { appointmentId: params.citaId, recordatorioEstado: 'PENDIENTE' },
        data: { recordatorioEstado: 'OMITIDO' },
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, motivo: mensajeDeError(e) };
    }
  }
}
