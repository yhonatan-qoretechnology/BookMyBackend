// src/empresa/empresa.module.ts
import { forwardRef, Module } from '@nestjs/common';
import { UsoProCron } from './uso-pro.cron';
import { UsoProService } from './uso-pro.service';
import { AuthModule } from '../../auth/auth.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { MailModule } from '../email/mail.module';
import { NotificationModule } from '../notification/notification.module';
import { WiseModule } from '../wise/wise.module';
import { EmpresaController } from './empresa.controller';
import { EmpresaCuentaPagoService } from './empresa-cuenta-pago.service';
import { EmpresaPlanPagoCron } from './empresa-plan-pago.cron';
import { EmpresaPlanPagoService } from './empresa-plan-pago.service';
import { EmpresaService } from './empresa.service';
import { KycService } from './kyc.service';
import { PlanPlatinoGuard } from './plan-platino.guard';
import { PlanProGuard } from './plan-pro.guard';
import { PlanService } from './plan.service';
import { RegistroNegocioService } from './registro-negocio.service';

@Module({
  /* forwardRef: el alta de un negocio devuelve la sesión iniciada, así que
     necesita AuthService, y auth a su vez usa este módulo para resolver el
     plan de la empresa al iniciar sesión. */
  // WiseModule: al guardar la cuenta de cobro se valida creando el
  // destinatario en Wise.
  // NotificationModule: los avisos de Pro llegan también a la campana del panel.
  imports: [PrismaModule, forwardRef(() => AuthModule), MailModule, WiseModule, NotificationModule],
  controllers: [EmpresaController],
  providers: [
    EmpresaService,
    KycService,
    PlanService,
    RegistroNegocioService,
    PlanProGuard,
    PlanPlatinoGuard,
    EmpresaPlanPagoService,
    EmpresaPlanPagoCron,
    EmpresaCuentaPagoService,
    UsoProService,
    UsoProCron,
  ],
  exports: [PlanService, PlanProGuard, PlanPlatinoGuard],
})
export class EmpresaModule {}
