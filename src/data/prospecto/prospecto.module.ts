import { Module } from '@nestjs/common';
import { AccessControlService } from '../../auth/services/access-control/access-control.service';
import { PrismaModule } from '../../prisma/prisma.module';
import { ProspectoController, ProspectoWebhookController } from './prospecto.controller';
import { ProspectoService } from './prospecto.service';

@Module({
  imports: [PrismaModule],
  /* El webhook va primero: su ruta fija no debe chocar con las de :id */
  controllers: [ProspectoWebhookController, ProspectoController],
  /* RolesGuard necesita AccessControlService en el módulo */
  providers: [ProspectoService, AccessControlService],
})
export class ProspectoModule {}
