import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AppointmentStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../data/email/mail.service';
import { NotificationService } from '../../data/notification/notification.service';
import { DIAS_RETENCION_MINIMO } from '../dto/config-asistente.dto';
import { fechaRelativa, idiomaDe } from '../logica/formato';
import { diaEnZona, minutosEnZona, hhmm, zonaValida } from '../logica/tiempo';
import { traducir } from './catalogo.service';
import { AsistenteConfigService } from './config.service';

const ZONA_POR_DEFECTO = process.env.APP_TIMEZONE || 'Europe/Madrid';
const LOTE = 50;
/** Si el aviso no se pudo guardar, se vuelve a intentar pasado esto. */
export const REINTENTO_RECORDATORIO_MS = 10 * 60_000;

/**
 * Recordatorios de las citas reservadas con el asistente (una
 * notificación en la app y un correo) y limpieza de conversaciones
 * viejas según los días de retención del panel.
 *
 * Cada recordatorio se reclama antes de enviarlo: se marca ENVIADO solo
 * si sigue PENDIENTE (un updateMany condicional). Si hay dos servidores
 * o dos pasadas a la vez, solo uno lo envía.
 *
 * Lo que cuenta como enviado es el aviso en la app. Si no se puede
 * guardar, el recordatorio vuelve a PENDIENTE y se reintenta a los
 * 10 minutos (se aplaza `recordatorioPara`, así no ocupa el lote de cada
 * pasada); cuando la cita ya ha empezado, queda OMITIDO. El correo va
 * después y es best-effort: si falla, queda en el log y no se reintenta,
 * para no repetir el aviso de la app. Si el proceso muere justo mientras
 * envía, queda ENVIADO: puede faltar un recordatorio, pero nunca llega
 * dos veces.
 */
@Injectable()
export class RecordatoriosAsistenteCron {
  private readonly logger = new Logger(RecordatoriosAsistenteCron.name);
  private enCurso = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificaciones: NotificationService,
    private readonly correo: MailService,
    private readonly config: AsistenteConfigService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async enviarPendientes() {
    if (this.enCurso) return;
    this.enCurso = true;
    try {
      await this.enviarLote();
    } catch (e) {
      this.logger.error(`Falló el envío de recordatorios del asistente: ${e instanceof Error ? e.message : e}`);
    } finally {
      this.enCurso = false;
    }
  }

  async enviarLote(ahora = new Date()): Promise<number> {
    const pendientes = await this.prisma.asistenteReserva.findMany({
      where: { recordatorioEstado: 'PENDIENTE', recordatorioPara: { lte: ahora } },
      orderBy: { recordatorioPara: 'asc' },
      take: LOTE,
      select: {
        id: true,
        userId: true,
        appointment: {
          select: {
            id: true,
            estado: true,
            horaInicio: true,
            service: { select: { translations: { select: { language: true, name: true } } } },
            profesional: { select: { nombre: true } },
            sede: {
              select: {
                nombre: true,
                direccion: true,
                zonaHoraria: true,
                country: { select: { zonaHoraria: true } },
              },
            },
            user: { select: { email: true, UserData: { select: { name: true, idioma: true, email: true } } } },
          },
        },
      },
    });

    let enviados = 0;
    for (const r of pendientes) {
      const cita = r.appointment;
      const sigueEnPie =
        (cita.estado === AppointmentStatus.PENDING || cita.estado === AppointmentStatus.CONFIRMED) &&
        cita.horaInicio.getTime() > ahora.getTime();
      if (!sigueEnPie) {
        await this.prisma.asistenteReserva.updateMany({
          where: { id: r.id, recordatorioEstado: 'PENDIENTE' },
          data: { recordatorioEstado: 'OMITIDO' },
        });
        continue;
      }

      /* Reclamarlo: si otra pasada ya lo tomó, no se envía. */
      const { count } = await this.prisma.asistenteReserva.updateMany({
        where: { id: r.id, recordatorioEstado: 'PENDIENTE' },
        data: {
          recordatorioEstado: 'ENVIADO',
          recordatorioEnviadoEn: new Date(),
        },
      });
      if (count !== 1) continue;

      try {
        const idioma = idiomaDe(cita.user?.UserData?.idioma);
        const zc = cita.sede.zonaHoraria || cita.sede.country?.zonaHoraria;
        const zona = zonaValida(zc) ? zc : ZONA_POR_DEFECTO;
        const dia = diaEnZona(cita.horaInicio, zona);
        const cuando = `${fechaRelativa(dia, diaEnZona(ahora, zona), idioma)} a las ${hhmm(minutosEnZona(cita.horaInicio, zona))}`;
        const servicio = traducir(cita.service.translations, idioma).nombre;
        const titulo = idioma === 'en' ? 'Appointment reminder' : 'Recordatorio de tu cita';
        const cuerpo =
          idioma === 'en'
            ? `${servicio} at ${cita.sede.nombre}, ${cuando} with ${cita.profesional.nombre}.`
            : `${servicio} en ${cita.sede.nombre}, ${cuando} con ${cita.profesional.nombre}.`;

        /* Si el aviso no se puede guardar, lanza: se suelta más abajo. */
        await this.notificaciones.notificarUsuario(r.userId, {
          tipo: 'asistente.recordatorio',
          titulo,
          cuerpo,
          datos: { appointmentId: cita.id },
        });
        /* El correo, best-effort: el aviso de la app ya está guardado. */
        const destino = cita.user?.UserData?.email || cita.user?.email;
        if (destino) {
          await this.correo
            .sendGenerico({
              to: destino,
              asunto: titulo,
              titulo,
              mensaje: `${cuerpo}\n\n${cita.sede.direccion ?? ''}\n\n${
                idioma === 'en'
                  ? 'If you cannot make it, cancel it from the app so someone else can take the slot.'
                  : 'Si no puedes ir, cancélala desde la app para que otra persona aproveche el hueco.'
              }`,
            })
            .catch((e) => this.logger.warn(`Recordatorio ${r.id}: no se pudo enviar el correo: ${e instanceof Error ? e.message : e}`));
        }
        enviados++;
      } catch (e) {
        this.logger.error(
          `Recordatorio ${r.id} fallido, se reintentará: ${e instanceof Error ? e.message : e}`,
        );
        await this.soltar(
          r.id,
          new Date(ahora.getTime() + REINTENTO_RECORDATORIO_MS),
        );
      }
    }
    return enviados;
  }

  /**
   * El aviso no se pudo guardar: vuelve a PENDIENTE y se aplaza hasta
   * `reintentarEn`, para que no ocupe el lote de las pasadas siguientes.
   */
  private async soltar(id: number, reintentarEn: Date): Promise<void> {
    try {
      await this.prisma.asistenteReserva.updateMany({
        where: { id, recordatorioEstado: 'ENVIADO' },
        data: {
          recordatorioEstado: 'PENDIENTE',
          recordatorioEnviadoEn: null,
          recordatorioPara: reintentarEn,
        },
      });
    } catch (e) {
      this.logger.error(
        `Recordatorio ${id}: no se pudo dejar pendiente otra vez: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /**
   * Cada noche borra las conversaciones más viejas que la retención.
   * Nunca menos de 7 días, aunque la fila tenga otra cosa (por ejemplo,
   * editada a mano en la base de datos).
   */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async limpiarConversaciones() {
    try {
      const { diasRetencion } = await this.config.obtener();
      const dias = Math.max(DIAS_RETENCION_MINIMO, diasRetencion);
      const limite = new Date(Date.now() - dias * 86_400_000);
      const { count } = await this.prisma.asistenteConversacion.deleteMany({ where: { updatedAt: { lt: limite } } });
      if (count) this.logger.log(`Asistente: ${count} conversaciones borradas por antigüedad (${dias} días).`);
    } catch (e) {
      this.logger.error(`Falló la limpieza de conversaciones del asistente: ${e instanceof Error ? e.message : e}`);
    }
  }
}
