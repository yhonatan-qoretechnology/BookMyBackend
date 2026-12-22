/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. Estas pruebas no usan ni el cron ni los eventos. */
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
  ParseIntPipe,
  RequestMethod,
} from '@nestjs/common';
import {
  METHOD_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AccessControlService } from '../auth/services/access-control/access-control.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user.interface';
import { AsistenteBookmyController } from './asistente-bookmy.controller';
import { AsistenteBookmyService } from './asistente-bookmy.service';
import { AdminNegociosAsistenteService } from './servicios/admin-negocios.service';
import { AdminAsistenteService } from './servicios/admin.service';
import { AsistenteConfigService } from './servicios/config.service';

type Ruta = (...args: never[]) => unknown;

/** El método de una ruta, sin llamarlo (lo que guardan los decoradores). */
function ruta(nombre: keyof AsistenteBookmyController): Ruta {
  return Object.getOwnPropertyDescriptor(
    AsistenteBookmyController.prototype,
    nombre,
  )?.value as Ruta;
}

/** Las rutas del superadmin: solo control (sin chat de prueba). */
const RUTAS_ADMIN: Array<
  [keyof AsistenteBookmyController, RequestMethod, string]
> = [
  ['verConfig', RequestMethod.GET, 'admin/config'],
  ['guardarConfig', RequestMethod.PUT, 'admin/config'],
  ['resumen', RequestMethod.GET, 'admin/resumen'],
  ['conversaciones', RequestMethod.GET, 'admin/conversaciones'],
  ['verConversacion', RequestMethod.GET, 'admin/conversaciones/:id'],
  ['negocios', RequestMethod.GET, 'admin/negocios'],
  ['guardarNegocio', RequestMethod.PUT, 'admin/negocios/:empresaId'],
];

/** El contexto que ve el RolesGuard global en una ruta de este controlador. */
function contexto(role: Role, handler: Ruta): ExecutionContext {
  const user: AuthenticatedUser = { userId: 1, email: 'x@bookmy.es', role };
  return {
    getHandler: () => handler,
    getClass: () => AsistenteBookmyController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

function montar() {
  const admin = {
    resumen: jest.fn().mockResolvedValue('resumen'),
    conversaciones: jest.fn().mockResolvedValue('conversaciones'),
    conversacion: jest.fn().mockResolvedValue('conversacion'),
  };
  const usoPorNegocio = {
    lista: jest.fn().mockResolvedValue('lista'),
    cambiarInterruptor: jest.fn().mockResolvedValue('fila'),
  };
  const controlador = new AsistenteBookmyController(
    {} as AsistenteBookmyService,
    {} as AsistenteConfigService,
    admin as unknown as AdminAsistenteService,
    usoPorNegocio as unknown as AdminNegociosAsistenteService,
  );
  return { controlador, admin, usoPorNegocio };
}

const SUPER: AuthenticatedUser = {
  userId: 42,
  email: 'super@bookmy.es',
  role: Role.SUPER_ADMIN,
};

describe('AsistenteBookmyController · rutas del superadmin', () => {
  const guard = new RolesGuard(
    new Reflector(),
    new AccessControlService({} as never),
  );

  it.each(RUTAS_ADMIN)(
    '%s: %s asistente-bookmy/%s',
    (nombre, metodo, camino) => {
      const handler = ruta(nombre);
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(metodo);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(camino);
    },
  );

  it.each(RUTAS_ADMIN)('%s: solo el superadmin', (nombre) => {
    const handler = ruta(nombre);
    expect(guard.canActivate(contexto(Role.SUPER_ADMIN, handler))).toBe(true);
    for (const role of [
      Role.COMPANY_ADMIN,
      Role.BRANCH_ADMIN,
      Role.EMPLOYEE,
      Role.CLIENT,
    ]) {
      expect(() => guard.canActivate(contexto(role, handler))).toThrow(
        ForbiddenException,
      );
    }
  });

  it('conversaciones: pasa el canal, la búsqueda y el negocio', async () => {
    const { controlador, admin } = montar();

    expect(
      await controlador.conversaciones('2', '30', 'NEGOCIO', 'ana', '5'),
    ).toBe('conversaciones');
    expect(admin.conversaciones).toHaveBeenCalledWith({
      pagina: 2,
      limite: 30,
      canal: 'NEGOCIO',
      q: 'ana',
      empresaId: 5,
    });
  });

  it('conversaciones: sin negocio (o uno que no es un número), no filtra', async () => {
    const { controlador, admin } = montar();

    await controlador.conversaciones();
    await controlador.conversaciones(
      undefined,
      undefined,
      undefined,
      undefined,
      'abc',
    );

    for (const [params] of admin.conversaciones.mock.calls as Array<
      [{ empresaId?: number; pagina: number; limite: number }]
    >) {
      expect(params).toMatchObject({ pagina: 1, limite: 20 });
      expect(params.empresaId).toBeUndefined();
    }
  });

  it('negocios: pasa el filtro tal cual (ya validado)', async () => {
    const { controlador, usoPorNegocio } = montar();
    const filtro = { dias: 30, q: 'aura', pagina: 2, limite: 50 };

    expect(await controlador.negocios(filtro)).toBe('lista');
    expect(usoPorNegocio.lista).toHaveBeenCalledWith(filtro);
  });

  it('guardarNegocio: el negocio de la ruta, el interruptor y quién lo cambia (de la sesión)', async () => {
    const { controlador, usoPorNegocio } = montar();

    expect(
      await controlador.guardarNegocio(
        SUPER,
        5,
        { activo: false },
        { dias: 30 },
      ),
    ).toBe('fila');
    expect(usoPorNegocio.cambiarInterruptor).toHaveBeenCalledWith(
      5,
      false,
      42,
      30,
    );

    await controlador.guardarNegocio(SUPER, 6, { activo: true }, {});
    expect(usoPorNegocio.cambiarInterruptor).toHaveBeenLastCalledWith(
      6,
      true,
      42,
      undefined,
    );
  });

  it('guardarNegocio: el id de la empresa pasa por ParseIntPipe (400 si no es un número)', () => {
    const argumentos = Reflect.getMetadata(
      ROUTE_ARGS_METADATA,
      AsistenteBookmyController,
      'guardarNegocio',
    ) as Record<string, { data?: unknown; pipes?: unknown[] }>;
    const empresaId = Object.values(argumentos).find(
      (a) => a.data === 'empresaId',
    );
    expect(empresaId?.pipes?.[0]).toBeInstanceOf(ParseIntPipe);
  });

  it('resumen: 7 días si no se dice', async () => {
    const { controlador, admin } = montar();

    await controlador.resumen();
    await controlador.resumen('30');

    expect(admin.resumen.mock.calls).toEqual([[7], [30]]);
  });
});
