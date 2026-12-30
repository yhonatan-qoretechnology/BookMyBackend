import { ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  ThrottlerLimitDetail,
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { conRelojesPropios } from '../assistant/guards/relojes-propios';
import { PrismaService } from '../prisma/prisma.service';
import { Idioma } from './logica/formato';
import { idiomaDeCuenta } from './servicios/config.service';

/** El aviso del 429, en el idioma de la cuenta. */
export function textoVasRapido(segundos: number, idioma: Idioma): string {
  if (idioma === 'en') {
    return `You're going too fast. Wait ${segundos} second${segundos === 1 ? '' : 's'} and write again.`;
  }
  return `Vas muy rápido. Espera ${segundos} segundo${segundos === 1 ? '' : 's'} y vuelve a escribir.`;
}

/**
 * Límite por minuto del chat, por USUARIO (las rutas exigen sesión y el
 * guard global ya dejó req.user) y no por IP: varios clientes detrás de
 * la misma red no comparten cupo.
 *
 * El 429 dice cuánto falta de verdad para poder escribir: el bloqueo
 * dura lo que le quede (timeToBlockExpire), no lo que le quede a la
 * ventana del contador. La cabecera Retry-After ya la pone la librería
 * con ese mismo valor; aquí solo se pone si falta. El cuerpo trae los
 * mismos segundos (retryAfterSeconds) y el aviso en el idioma de la
 * cuenta. Ni la app ni el panel reintentan solos: el usuario vuelve a
 * escribir o pulsa «Reintentar» cuando quiere.
 */
@Injectable()
export class AsistenteThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {
    super(options, conRelojesPropios(storageService), reflector);
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const userId = req.user?.userId;
    return userId ? `asistente-user-${userId}` : `asistente-ip-${req.ip}`;
  }

  protected async throwThrottlingException(
    context: ExecutionContext,
    detalle: ThrottlerLimitDetail,
  ): Promise<void> {
    const http = context.switchToHttp();
    const segundos = Math.max(1, Math.ceil(detalle.timeToBlockExpire));
    const res = http.getResponse<{
      getHeader?: (nombre: string) => unknown;
      setHeader: (nombre: string, valor: number) => void;
    }>();
    if (
      typeof res?.getHeader === 'function' &&
      res.getHeader('Retry-After') == null
    ) {
      res.setHeader('Retry-After', segundos);
    }
    const peticion = http.getRequest<{ user?: { userId?: unknown } }>();
    const userId = peticion?.user?.userId;
    const idioma: Idioma =
      typeof userId === 'number'
        ? await idiomaDeCuenta(this.prisma, userId)
        : 'es';
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: 'Too Many Requests',
        message: textoVasRapido(segundos, idioma),
        retryAfterSeconds: segundos,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
