import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AssistantModule } from '../assistant/assistant.module';
import { AppointmentModule } from '../data/appointment/appointment.module';
import { MailModule } from '../data/email/mail.module';
import { FestivoModule } from '../data/festivo/festivo.module';
import { NotificationModule } from '../data/notification/notification.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AsistenteThrottlerGuard } from './asistente-bookmy-throttler.guard';
import { AsistenteBookmyController } from './asistente-bookmy.controller';
import { AsistenteBookmyService } from './asistente-bookmy.service';
import { AdminAsistenteService } from './servicios/admin.service';
import { AgendaAsistenteService } from './servicios/agenda.service';
import { CatalogoAsistenteService } from './servicios/catalogo.service';
import { AsistenteConfigService } from './servicios/config.service';
import { HerramientasService } from './servicios/herramientas.service';
import { PerfilClienteService } from './servicios/perfil.service';
import { RecordatoriosAsistenteCron } from './servicios/recordatorios.cron';
import { ReservasAsistenteService } from './servicios/reservas.service';

/**
 * Asistente Bookmy — el chatbot de la app.
 *
 *  · Reutiliza los proveedores de IA del asistente de voz (AssistantModule).
 *  · Reserva y cancela a través de AppointmentService: mismas reglas,
 *    pagos y avisos al negocio que una reserva hecha a mano en la app.
 *  · Recordatorios y limpieza de conversaciones por cron.
 */
@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    AssistantModule,
    AppointmentModule,
    FestivoModule,
    NotificationModule,
    MailModule,
    /* Límite por minuto propio de este módulo (no toca el resto de la API). */
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 12 }]),
  ],
  controllers: [AsistenteBookmyController],
  providers: [
    AsistenteBookmyService,
    AsistenteConfigService,
    CatalogoAsistenteService,
    PerfilClienteService,
    AgendaAsistenteService,
    ReservasAsistenteService,
    HerramientasService,
    AdminAsistenteService,
    RecordatoriosAsistenteCron,
    AsistenteThrottlerGuard,
  ],
})
export class AsistenteBookmyModule {}
