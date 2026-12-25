import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AssistantModule } from '../assistant/assistant.module';
import { AuthModule } from '../auth/auth.module';
import { ActividadModule } from '../data/actividad/actividad.module';
import { AppointmentModule } from '../data/appointment/appointment.module';
import { MailModule } from '../data/email/mail.module';
import { EmpresaModule } from '../data/empresa/empresa.module';
import { FestivoModule } from '../data/festivo/festivo.module';
import { NotificationModule } from '../data/notification/notification.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AsistenteThrottlerGuard } from './asistente-bookmy-throttler.guard';
import { AsistenteBookmyController } from './asistente-bookmy.controller';
import { AsistenteBookmyService } from './asistente-bookmy.service';
import { AccionesNegocioService } from './negocio/acciones-negocio.service';
import { AsistenteNegocioController } from './negocio/asistente-negocio.controller';
import { AsistenteNegocioService } from './negocio/asistente-negocio.service';
import { HerramientasNegocioService } from './negocio/herramientas-negocio.service';
import { TurnoNegocioService } from './negocio/turno-negocio.service';
import { AdminNegociosAsistenteService } from './servicios/admin-negocios.service';
import { AdminAsistenteService } from './servicios/admin.service';
import { AgendaAsistenteService } from './servicios/agenda.service';
import { CatalogoAsistenteService } from './servicios/catalogo.service';
import { AsistenteConfigService } from './servicios/config.service';
import { HerramientasService } from './servicios/herramientas.service';
import { PerfilClienteService } from './servicios/perfil.service';
import { RecordatoriosAsistenteCron } from './servicios/recordatorios.cron';
import { ReservasAsistenteService } from './servicios/reservas.service';

/**
 * Asistente Bookmy — el chatbot de la app y el del panel del negocio.
 *
 *  · App: el cliente reserva y cancela sus citas.
 *  · Panel (negocio/): el dueño y el admin de sede, con Pro o Platino
 *    (PlanService, de EmpresaModule), reservan, cancelan y mueven citas
 *    de sus clientes y dan de alta clientes.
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
    EmpresaModule,
    /* El asistente del negocio da de alta clientes y comprueba el alcance
       como el panel (AuthModule) y deja el registro de actividad de cada
       acción (ActividadModule). */
    AuthModule,
    ActividadModule,
    /* Límite por minuto propio de este módulo (no toca el resto de la API). */
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 12 }]),
  ],
  controllers: [AsistenteBookmyController, AsistenteNegocioController],
  providers: [
    AsistenteBookmyService,
    AsistenteConfigService,
    CatalogoAsistenteService,
    PerfilClienteService,
    AgendaAsistenteService,
    ReservasAsistenteService,
    HerramientasService,
    AdminAsistenteService,
    AdminNegociosAsistenteService,
    RecordatoriosAsistenteCron,
    AsistenteThrottlerGuard,
    AsistenteNegocioService,
    TurnoNegocioService,
    HerramientasNegocioService,
    AccionesNegocioService,
  ],
})
export class AsistenteBookmyModule {}
