import { HttpException, Injectable, Logger } from '@nestjs/common';
import { PaymentMethod } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AppointmentService } from '../../data/appointment/appointment.service';
import { CreateAppointmentDto } from '../../data/appointment/dto/create-appointment.dto';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { PropuestaGuardada, TramoGuardado } from '../asistente-bookmy.tipos';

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

/**
 * Cuándo avisar: un día antes; si la cita es antes de eso, dos horas
 * antes; si tampoco da tiempo, no se avisa.
 */
export function momentoRecordatorio(inicio: Date, ahora = new Date()): Date | null {
  const margen = ahora.getTime() + 10 * 60_000;
  const diaAntes = inicio.getTime() - 24 * 60 * 60_000;
  if (diaAntes >= margen) return new Date(diaAntes);
  const dosHoras = inicio.getTime() - 2 * 60 * 60_000;
  if (dosHoras >= margen) return new Date(dosHoras);
  return null;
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
        sedeId: propuesta.sedeId,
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
