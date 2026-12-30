import { ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { AssistantController } from '../assistant.controller';
import {
  AssistantThrottlerGuard,
  MENSAJES_POR_MINUTO,
  VUELTAS_POR_MINUTO,
} from './assistant-throttler.guard';

const habla = (content: string) => ({ messages: [{ role: 'user', content }] });
const vuelta = (content: string) => ({
  messages: [
    ...habla(content).messages,
    { role: 'assistant', content: null, tool_calls: [] },
    { role: 'tool', tool_call_id: 'a', content: '{}' },
  ],
});
const HABLA = habla('Hola');
const VUELTA = vuelta('Hola');

interface Aviso {
  message: string;
  retryAfterSeconds: number;
}

/** El guard con el almacén de verdad y las rutas de verdad del controlador. */
async function montar(
  almacen: ThrottlerStorage = new ThrottlerStorageService(),
) {
  const guard = new AssistantThrottlerGuard(
    [{ name: 'default', ttl: 60_000, limit: MENSAJES_POR_MINUTO }],
    almacen,
    new Reflector(),
    {
      verify: (token: string) => {
        if (token !== 'de-ana') throw new Error('no vale');
        return { id: 7 };
      },
    } as unknown as JwtService,
  );
  await guard.onModuleInit();

  /** null si pasa; si no, lo que contesta el 429. */
  return async (
    body: unknown,
    {
      ruta = 'chat' as 'chat' | 'chatTest',
      peticion = { user: { userId: 7 } } as Record<string, unknown>,
    } = {},
  ): Promise<(Aviso & { cabecera: unknown }) | null> => {
    const cabeceras = new Map<string, unknown>();
    const poner = (nombre: string, valor: unknown) =>
      cabeceras.set(nombre.toLowerCase(), valor);
    const req = Object.assign(peticion, { body, ip: '10.0.0.1' });
    const contexto = {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => ({ header: poner, setHeader: poner }),
      }),
      getHandler: () =>
        Object.getOwnPropertyDescriptor(AssistantController.prototype, ruta)
          ?.value as unknown,
      getClass: () => AssistantController,
    } as unknown as ExecutionContext;
    try {
      await guard.canActivate(contexto);
      return null;
    } catch (e) {
      const error = e as HttpException;
      expect(error.getStatus()).toBe(429);
      return {
        ...(error.getResponse() as Aviso),
        cabecera: cabeceras.get('retry-after'),
      };
    }
  };
}

describe('AssistantThrottlerGuard', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('12 mensajes con sus 3 vueltas caben en un minuto; el 13 no', async () => {
    const llamar = await montar();
    for (let n = 0; n < 12; n += 1) {
      expect(await llamar(HABLA)).toBeNull();
      for (let v = 0; v < 3; v += 1) expect(await llamar(VUELTA)).toBeNull();
      jest.advanceTimersByTime(4_000);
    }
    expect(await llamar(HABLA)).not.toBeNull();
    /* la vuelta que quedaba por dar no se corta: es otro cupo */
    expect(await llamar(VUELTA)).toBeNull();
  });

  it('las vueltas tienen su propio cupo: 40, y no gastan el de los mensajes', async () => {
    const llamar = await montar();
    for (let n = 0; n < VUELTAS_POR_MINUTO; n += 1) {
      const texto = `Mensaje ${Math.floor(n / 8)}`;
      if (n % 8 === 0) expect(await llamar(habla(texto))).toBeNull();
      expect(await llamar(vuelta(texto))).toBeNull();
    }
    expect(await llamar(habla('Otro'))).toBeNull(); // el sexto de 12
    expect(await llamar(vuelta('Otro'))).not.toBeNull();
    expect(await llamar(HABLA)).toBeNull();
  });

  describe('solo es una vuelta si sigue la última pregunta', () => {
    it('preguntas distintas con un «tool» detrás cuentan como mensajes', async () => {
      const llamar = await montar();
      for (let n = 0; n < 12; n += 1) {
        expect(await llamar(vuelta(`Pregunta ${n}`))).toBeNull();
      }
      expect(await llamar(vuelta('Pregunta 12'))).not.toBeNull();
    });

    it('la que se rechazó por exceso no se cuela después como vuelta', async () => {
      const llamar = await montar();
      for (let n = 0; n < 12; n += 1) await llamar(habla(`Pregunta ${n}`));
      expect(await llamar(habla('Una más'))).not.toBeNull();
      expect(await llamar(vuelta('Una más'))).not.toBeNull();
      /* las de la última que sí pasó, sí */
      expect(await llamar(vuelta('Pregunta 11'))).toBeNull();
    });

    it('con 8 vueltas, la siguiente cuenta como otro mensaje', async () => {
      const llamar = await montar();
      await llamar(HABLA);
      for (let v = 0; v < 9; v += 1) {
        expect(await llamar(VUELTA)).toBeNull();
      }
      /* van 2 mensajes: caben 10 más */
      for (let n = 0; n < 10; n += 1) expect(await llamar(HABLA)).toBeNull();
      expect(await llamar(HABLA)).not.toBeNull();
    });

    it('si la app no manda la pregunta, vale la última', async () => {
      const llamar = await montar();
      const sinPregunta = { messages: VUELTA.messages.slice(1) };
      expect(await llamar(HABLA)).toBeNull();
      for (let v = 0; v < 8; v += 1) {
        expect(await llamar(sinPregunta)).toBeNull();
      }
      for (let n = 1; n < 12; n += 1) expect(await llamar(HABLA)).toBeNull();
      expect(await llamar(HABLA)).not.toBeNull();
    });

    it('la de otra persona no vale', async () => {
      const llamar = await montar();
      const ana = { peticion: { user: { userId: 7 } } };
      const luis = { peticion: { user: { userId: 8 } } };
      await llamar(HABLA, ana);
      for (let n = 0; n < 12; n += 1) {
        expect(await llamar(vuelta(`Hola ${n}`), luis)).toBeNull();
      }
      expect(await llamar(vuelta('Hola 12'), luis)).not.toBeNull();
    });
  });

  it('dice los segundos que quedan de bloqueo, no los de la ventana', async () => {
    const llamar = await montar();
    for (let n = 0; n < 12; n += 1) await llamar(HABLA);
    jest.advanceTimersByTime(50_000);
    /* a la ventana le quedan 10 s; el bloqueo empieza ahora y dura 60 */
    expect(await llamar(HABLA)).toMatchObject({
      retryAfterSeconds: 60,
      cabecera: 60,
      message:
        'Estás enviando mensajes muy rápido. Espera 60 segundos e inténtalo de nuevo.',
    });
    jest.advanceTimersByTime(59_000);
    expect(await llamar(HABLA)).toMatchObject({
      retryAfterSeconds: 1,
      message:
        'Estás enviando mensajes muy rápido. Espera 1 segundo e inténtalo de nuevo.',
    });
    /* y pasado ese tiempo, de verdad deja escribir */
    jest.advanceTimersByTime(1_000);
    expect(await llamar(HABLA)).toBeNull();
  });

  it('cada persona tiene sus cupos, aunque compartan la IP', async () => {
    const llamar = await montar();
    const ana = { peticion: { user: { userId: 7 } } };
    const luis = { peticion: { user: { userId: 8 } } };
    for (let n = 0; n < 13; n += 1) await llamar(HABLA, ana);
    expect(await llamar(HABLA, ana)).not.toBeNull();
    expect(await llamar(HABLA, luis)).toBeNull();
  });

  it('que a uno se le acabe el bloqueo no deja sin cupo a los demás', async () => {
    const llamar = await montar();
    const ana = { peticion: { user: { userId: 7 } } };
    const luis = { peticion: { user: { userId: 8 } } };
    for (let n = 0; n < 13; n += 1) await llamar(HABLA, ana);
    jest.advanceTimersByTime(50_000);
    for (let n = 0; n < 12; n += 1) await llamar(HABLA, luis);
    jest.advanceTimersByTime(10_000);
    expect(await llamar(HABLA, ana)).toBeNull(); // acaba su bloqueo
    /* el minuto de Luis ya pasó: su cuenta vuelve a cero */
    jest.advanceTimersByTime(60_000);
    expect(await llamar(HABLA, luis)).toBeNull();
  });

  it('en la ruta de pruebas todo cuenta como mensaje: las vueltas las da el servidor', async () => {
    const llamar = await montar();
    const pruebas = { ruta: 'chatTest' as const };
    for (let n = 0; n < 8; n += 1) {
      expect(await llamar(VUELTA, pruebas)).toBeNull();
    }
    expect(await llamar(VUELTA, pruebas)).not.toBeNull();
    expect(await llamar(HABLA, pruebas)).not.toBeNull();
  });

  it.each([
    ['sin cuerpo', undefined],
    ['null', null],
    ['un texto', 'tool'],
    ['sin lista', { messages: 'tool' }],
    ['una lista vacía', { messages: [] }],
    ['un objeto que parece una lista', { messages: { length: 1, 0: 'tool' } }],
    ['un null al final', { messages: [{ role: 'tool' }, null] }],
    ['un texto al final', { messages: ['tool'] }],
  ])(
    'el cuerpo llega sin validar: %s cuenta como mensaje',
    async (_n, body) => {
      const llamar = await montar();
      for (let n = 0; n < 12; n += 1) expect(await llamar(body)).toBeNull();
      expect(await llamar(body)).not.toBeNull();
    },
  );

  it('sabe quién es por la sesión y, si no, por el token de la cabecera', async () => {
    const increment = jest.fn().mockResolvedValue({
      totalHits: 1,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
    const llamar = await montar({ increment });
    const clave = async (peticion: Record<string, unknown>) => {
      await llamar(HABLA, { peticion });
      return (increment.mock.lastCall as unknown[])[0];
    };
    const porCookie = { user: { userId: 7 }, assistantUserId: null };
    const porCabecera = {
      headers: { authorization: 'Bearer de-ana' },
      assistantUserId: null,
    };
    expect(await clave(porCookie)).toBe(await clave(porCabecera));
    /* el controlador lo lee de aquí */
    expect(porCookie.assistantUserId).toBe(7);
    expect(porCabecera.assistantUserId).toBe(7);
    expect(
      await clave({ headers: { authorization: 'Bearer caducado' } }),
    ).not.toBe(await clave(porCookie));
  });
});
