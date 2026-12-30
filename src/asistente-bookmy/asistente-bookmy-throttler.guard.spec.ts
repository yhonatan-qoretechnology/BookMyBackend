import { ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ThrottlerModuleOptions,
  ThrottlerStorage,
  ThrottlerStorageService,
} from '@nestjs/throttler';
import { conRelojesPropios } from '../assistant/guards/relojes-propios';
import { PrismaService } from '../prisma/prisma.service';
import { AsistenteThrottlerGuard } from './asistente-bookmy-throttler.guard';

class ControladorDePrueba {}

function chat(): null {
  return null;
}

/** Respuesta al estilo Express: la librería usa header(); nosotros setHeader(). */
function respuesta() {
  const cabeceras = new Map<string, unknown>();
  return {
    cabeceras,
    header: jest.fn((nombre: string, valor: unknown) =>
      cabeceras.set(nombre.toLowerCase(), valor),
    ),
    setHeader: jest.fn((nombre: string, valor: unknown) =>
      cabeceras.set(nombre.toLowerCase(), valor),
    ),
    getHeader: (nombre: string) => cabeceras.get(nombre.toLowerCase()),
  };
}

async function bloquear(
  opciones: {
    idioma?: string | null;
    userId?: number | null;
    setHeaders?: boolean;
  } = {},
) {
  const storage = {
    increment: jest.fn().mockResolvedValue({
      totalHits: 13,
      /* A la ventana del contador le quedan 40 s, pero el bloqueo dura 61. */
      timeToExpire: 40,
      isBlocked: true,
      timeToBlockExpire: 61,
    }),
  };
  const prisma = {
    users: {
      findUnique: jest
        .fn()
        .mockResolvedValue(
          opciones.idioma === undefined
            ? null
            : { UserData: { idioma: opciones.idioma } },
        ),
    },
  };
  const throttlers = [{ name: 'default', ttl: 60_000, limit: 12 }];
  const options: ThrottlerModuleOptions =
    opciones.setHeaders === false
      ? { throttlers, setHeaders: false }
      : throttlers;
  const guard = new AsistenteThrottlerGuard(
    options,
    storage as unknown as ThrottlerStorage,
    new Reflector(),
    prisma as unknown as PrismaService,
  );
  await guard.onModuleInit();

  const res = respuesta();
  const req = {
    ip: '10.0.0.1',
    headers: {},
    user:
      opciones.userId === null ? undefined : { userId: opciones.userId ?? 7 },
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    getHandler: () => chat,
    getClass: () => ControladorDePrueba,
  } as unknown as ExecutionContext;

  let error: HttpException | null = null;
  try {
    await guard.canActivate(context);
  } catch (e) {
    error = e as HttpException;
  }
  return { error, res, prisma, storage };
}

describe('AsistenteThrottlerGuard', () => {
  it('cuenta por usuario y no por IP', async () => {
    const { storage } = await bloquear({ idioma: 'es' });
    const clave = (storage.increment.mock.calls as unknown[][])[0][0];
    const { storage: otra } = await bloquear({ idioma: 'es', userId: 8 });
    expect((otra.increment.mock.calls as unknown[][])[0][0]).not.toBe(clave);
  });

  it('dice lo que queda de bloqueo, no lo que queda de la ventana', async () => {
    const { error, res } = await bloquear({ idioma: 'es' });
    expect(error?.getStatus()).toBe(429);
    const cuerpo = error?.getResponse() as {
      retryAfterSeconds: number;
      message: string;
    };
    expect(cuerpo.retryAfterSeconds).toBe(61);
    expect(cuerpo.message).toBe(
      'Vas muy rápido. Espera 61 segundos y vuelve a escribir.',
    );
    expect(res.getHeader('Retry-After')).toBe(61);
  });

  it('no pisa la cabecera Retry-After que ya puso la librería', async () => {
    const { res } = await bloquear({ idioma: 'es' });
    expect(res.header).toHaveBeenCalledWith('Retry-After', 61);
    expect(res.setHeader).not.toHaveBeenCalled();
  });

  it('la pone él si la librería no pone cabeceras', async () => {
    const { res } = await bloquear({ idioma: 'es', setHeaders: false });
    expect(res.header).not.toHaveBeenCalled();
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', 61);
  });

  it('avisa en inglés a una cuenta en inglés', async () => {
    const { error } = await bloquear({ idioma: 'en' });
    const cuerpo = error?.getResponse() as { message: string };
    expect(cuerpo.message).toBe(
      "You're going too fast. Wait 61 seconds and write again.",
    );
  });

  it('sin usuario o sin idioma guardado, en español', async () => {
    const sinUsuario = await bloquear({ userId: null });
    expect(
      (sinUsuario.error?.getResponse() as { message: string }).message,
    ).toContain('Vas muy rápido');
    expect(sinUsuario.prisma.users.findUnique).not.toHaveBeenCalled();
    const sinIdioma = await bloquear({});
    expect(
      (sinIdioma.error?.getResponse() as { message: string }).message,
    ).toContain('Vas muy rápido');
  });

  it('cada persona lleva sus propios relojes', async () => {
    const { storage } = await bloquear({ idioma: 'es' });
    const [clave, , , , nombre] = (
      storage.increment.mock.calls as unknown[][]
    )[0];
    expect(nombre).toBe(clave);
  });
});

/* Con el almacén de verdad: el bloqueo de Ana no puede tocar la cuenta de Luis. */
describe('conRelojesPropios', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /** Los mensajes que lleva Luis tras descansar, con Ana bloqueada por medio. */
  async function luisDescansado(almacen: ThrottlerStorage) {
    const escribe = (quien: string) =>
      almacen.increment(quien, 60_000, 3, 60_000, 'default');
    for (let i = 0; i < 4; i += 1) await escribe('ana');
    jest.advanceTimersByTime(30_000);
    for (let i = 0; i < 2; i += 1) await escribe('luis');
    jest.advanceTimersByTime(35_000);
    await escribe('ana'); // se le acabó el bloqueo y vuelve
    jest.advanceTimersByTime(90_000);
    return (await escribe('luis')).totalHits;
  }

  it('la librería sola congela la cuenta de los demás', async () => {
    expect(await luisDescansado(new ThrottlerStorageService())).toBe(3);
  });

  it('con relojes propios, Luis empieza de cero', async () => {
    expect(
      await luisDescansado(conRelojesPropios(new ThrottlerStorageService())),
    ).toBe(1);
  });
});
