import { Module } from '@nestjs/common';
import { EmpresaModule } from '../data/empresa/empresa.module';
import { PrismaModule } from '../prisma/prisma.module';
import { DocumentosController } from './documentos/documentos.controller';
import { DocumentosService } from './documentos/documentos.service';

/**
 * Contabilidad — el módulo de Bookmy Platino.
 *
 * Va creciendo por secciones; cada una en su carpeta. Hoy: el centro
 * documental. Ver README.md para lo que viene y cómo encaja.
 *
 *  · EmpresaModule: de ahí sale PlanPlatinoGuard (y el PlanService que usa).
 *  · El almacén privado (AlmacenPrivadoService) llega por StorageModule,
 *    que es global.
 */
@Module({
  imports: [PrismaModule, EmpresaModule],
  controllers: [DocumentosController],
  providers: [DocumentosService],
})
export class ContabilidadModule {}
