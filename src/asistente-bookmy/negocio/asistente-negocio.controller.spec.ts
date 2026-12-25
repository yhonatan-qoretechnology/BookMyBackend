/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. El turno del negocio los trae (agenda, actividad); estas
   pruebas no usan ni el cron ni los eventos. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

import {
  ExecutionContext,
  ForbiddenException,
  RequestMethod,
} from '@nestjs/common';
import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { AccessControlService } from '../../auth/services/access-control/access-control.service';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { AsistenteThrottlerGuard } from '../asistente-bookmy-throttler.guard';
import { AsistenteNegocioController } from './asistente-negocio.controller';
import { AsistenteNegocioService } from './asistente-negocio.service';

/* Las claves que guarda @Throttle (no las exporta la librería). */
const LIMITE = 'THROTTLER:LIMITdefault';
const VENTANA = 'THROTTLER:TTLdefault';

type Ruta = (...args: never[]) => unknown;

/** El método de una ruta, sin llamarlo (lo que guarda los decoradores). */
function ruta(nombre: keyof AsistenteNegocioController): Ruta {
  return Object.getOwnPropertyDescriptor(
    AsistenteNegocioController.prototype,
    nombre,
  )?.value as Ruta;
}

const RUTAS: Array<[string, Ruta, RequestMethod, string]> = [
  ['estado', ruta('estado'), RequestMethod.GET, 'estado'],
  ['conversacion', ruta('conversacion'), RequestMethod.GET, 'conversacion'],
  ['nueva', ruta('nueva'), RequestMethod.POST, 'conversacion/nueva'],
  ['chat', ruta('chat'), RequestMethod.POST, 'chat'],
];

/** El contexto que ve el RolesGuard global en una ruta de este controlador. */
function contexto(role: Role, handler: Ruta): ExecutionContext {
  const user: AuthenticatedUser = { userId: 9, email: 'x@negocio.es', role };
  return {
    getHandler: () => handler,
    getClass: () => AsistenteNegocioController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('AsistenteNegocioController · rutas y roles', () => {
  const guard = new RolesGuard(
    new Reflector(),
    new AccessControlService({} as never),
  );

  it('cuelga de asistente-bookmy/negocio con sus cuatro rutas', () => {
    expect(Reflect.getMetadata(PATH_METADATA, AsistenteNegocioController)).toBe(
      'asistente-bookmy/negocio',
    );
    for (const [, handler, metodo, ruta] of RUTAS) {
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(metodo);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(ruta);
    }
  });

  it.each(RUTAS)('%s: solo el dueño y el admin de sede', (_nombre, handler) => {
    for (const role of [Role.COMPANY_ADMIN, Role.BRANCH_ADMIN]) {
      expect(guard.canActivate(contexto(role, handler))).toBe(true);
    }
    for (const role of [Role.SUPER_ADMIN, Role.EMPLOYEE, Role.CLIENT]) {
      expect(() => guard.canActivate(contexto(role, handler))).toThrow(
        ForbiddenException,
      );
    }
  });

  it('el chat lleva el límite por minuto del asistente (12 por usuario)', () => {
    const chat = ruta('chat');
    expect(Reflect.getMetadata(GUARDS_METADATA, chat)).toEqual([
      AsistenteThrottlerGuard,
    ]);
    expect(Reflect.getMetadata(LIMITE, chat)).toBe(12);
    expect(Reflect.getMetadata(VENTANA, chat)).toBe(60_000);
    /* Leer o empezar de cero no gasta el cupo del chat. */
    for (const nombre of ['estado', 'conversacion', 'nueva'] as const) {
      expect(
        Reflect.getMetadata(GUARDS_METADATA, ruta(nombre)),
      ).toBeUndefined();
    }
  });

  it('los POST responden 200, como en la app', () => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, ruta('nueva'))).toBe(200);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, ruta('chat'))).toBe(200);
  });

  it('pasa la sesión tal cual al servicio (el negocio nunca sale del cuerpo)', async () => {
    const negocio = {
      estado: jest.fn().mockResolvedValue('estado'),
      conversacionActual: jest.fn().mockResolvedValue('conversacion'),
      nuevaConversacion: jest.fn().mockResolvedValue('nueva'),
      chat: jest.fn().mockResolvedValue('chat'),
    };
    const controlador = new AsistenteNegocioController(
      negocio as unknown as AsistenteNegocioService,
    );
    const u: AuthenticatedUser = {
      userId: 9,
      email: 'x@negocio.es',
      role: Role.BRANCH_ADMIN,
      empresaId: 5,
      sedeId: 3,
    };
    const dto = { texto: 'Hola' };

    expect(await controlador.estado(u)).toBe('estado');
    expect(await controlador.conversacion(u)).toBe('conversacion');
    expect(await controlador.nueva(u)).toBe('nueva');
    expect(await controlador.chat(u, dto)).toBe('chat');
    expect(negocio.estado).toHaveBeenCalledWith(u);
    expect(negocio.conversacionActual).toHaveBeenCalledWith(u);
    expect(negocio.nuevaConversacion).toHaveBeenCalledWith(u);
    expect(negocio.chat).toHaveBeenCalledWith(u, dto);
  });
});
