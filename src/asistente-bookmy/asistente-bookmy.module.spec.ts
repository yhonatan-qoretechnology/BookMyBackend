/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. Aquí no corre ningún cron ni se emite ningún evento: solo
   se monta el módulo. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

/* ============================================================
   El módulo del Asistente Bookmy se monta entero
   ------------------------------------------------------------
   Con sus módulos de verdad (Auth, Empresa, Actividad, Citas…)
   y la base de datos simulada: cada servicio y controlador se
   puede resolver. Si un módulo deja de exportar algo que usa
   el asistente del negocio (ClientManagementService,
   AccessControlService, ActividadService, PlanService…), esta
   prueba falla. No conecta con nada: Prisma es un objeto vacío
   y no se arranca la aplicación.
============================================================ */
import { Global, Module, Type } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test, TestingModule } from '@nestjs/testing';
import { FiltroDeTemaService } from '../assistant/tema/filtro-tema.service';
import { RecaptchaModule } from '../common/recaptcha/recaptcha.module';
import { PaisModule } from '../data/pais/pais.module';
import { PrismaService } from '../prisma/prisma.service';
import { AlmacenPrivadoService } from '../storage/almacen-privado.service';
import { SftpStorageService } from '../storage/sftp-storage.service';
import { AsistenteBookmyController } from './asistente-bookmy.controller';
import { AsistenteBookmyModule } from './asistente-bookmy.module';
import { AsistenteBookmyService } from './asistente-bookmy.service';
import { AccionesNegocioService } from './negocio/acciones-negocio.service';
import { AsistenteNegocioController } from './negocio/asistente-negocio.controller';
import { AsistenteNegocioService } from './negocio/asistente-negocio.service';
import { HerramientasNegocioService } from './negocio/herramientas-negocio.service';
import { TurnoNegocioService } from './negocio/turno-negocio.service';
import { AdminNegociosAsistenteService } from './servicios/admin-negocios.service';
import { AdminAsistenteService } from './servicios/admin.service';
import { AgendaAsistenteService } from './servicios/agenda.service';
import { AsistenteConfigService } from './servicios/config.service';
import { HerramientasService } from './servicios/herramientas.service';
import { RecordatoriosAsistenteCron } from './servicios/recordatorios.cron';
import { ReservasAsistenteService } from './servicios/reservas.service';

/**
 * Lo que AppModule da a todos los módulos y aquí se simula: el emisor de
 * eventos (EventEmitterModule.forRoot) y el almacén SFTP (StorageModule,
 * global), que así no conecta con nada.
 */
@Global()
@Module({
  providers: [
    { provide: EventEmitter2, useValue: { emit: jest.fn() } },
    { provide: SftpStorageService, useValue: {} },
    { provide: AlmacenPrivadoService, useValue: {} },
  ],
  exports: [EventEmitter2, SftpStorageService, AlmacenPrivadoService],
})
class GlobalesDePrueba {}

describe('AsistenteBookmyModule', () => {
  const secretoAntes = process.env.JWT_SECRET_KEY;
  let modulo: TestingModule;

  beforeAll(async () => {
    /* La estrategia JWT de AuthModule pide un secreto al crearse: uno de
       prueba, nunca el de verdad. */
    process.env.JWT_SECRET_KEY = 'secreto-de-prueba';
    modulo = await Test.createTestingModule({
      imports: [
        /* Global como en AppModule, pero sin leer ningún .env. */
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        GlobalesDePrueba,
        /* Los otros dos módulos globales de AppModule, tal cual. */
        RecaptchaModule,
        PaisModule,
        AsistenteBookmyModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
  });

  afterAll(async () => {
    await modulo?.close();
    if (secretoAntes === undefined) delete process.env.JWT_SECRET_KEY;
    else process.env.JWT_SECRET_KEY = secretoAntes;
  });

  it.each<[string, Type<unknown>]>([
    ['AsistenteBookmyController', AsistenteBookmyController],
    ['AsistenteNegocioController', AsistenteNegocioController],
    ['AsistenteBookmyService', AsistenteBookmyService],
    ['AsistenteConfigService', AsistenteConfigService],
    ['AgendaAsistenteService', AgendaAsistenteService],
    ['ReservasAsistenteService', ReservasAsistenteService],
    ['HerramientasService', HerramientasService],
    ['AdminAsistenteService', AdminAsistenteService],
    ['AdminNegociosAsistenteService', AdminNegociosAsistenteService],
    ['RecordatoriosAsistenteCron', RecordatoriosAsistenteCron],
    ['AsistenteNegocioService', AsistenteNegocioService],
    ['TurnoNegocioService', TurnoNegocioService],
    ['HerramientasNegocioService', HerramientasNegocioService],
    ['AccionesNegocioService', AccionesNegocioService],
  ])('resuelve %s', (_nombre, clase) => {
    expect(modulo.get(clase)).toBeInstanceOf(clase);
  });

  it('el chat de la app lleva el filtro de tema de AssistantModule', () => {
    expect(modulo.get(AsistenteBookmyService)['filtro']).toBe(
      modulo.get(FiltroDeTemaService),
    );
  });
});
