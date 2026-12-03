import { Module } from '@nestjs/common';
import { AccessControlService } from '../../auth/services/access-control/access-control.service';
import { PrismaModule } from '../../prisma/prisma.module';
import { EmpresaModule } from '../empresa/empresa.module';
import { NominaController } from './nomina.controller';
import { NominaService } from './nomina.service';

@Module({
  /* EmpresaModule: PlanService/PlanProGuard (la nómina es de Bookmy CRM Pro) */
  imports: [PrismaModule, EmpresaModule],
  controllers: [NominaController],
  /* RolesGuard necesita AccessControlService en el módulo */
  providers: [NominaService, AccessControlService],
})
export class NominaModule {}
