import { ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerLimitDetail } from '@nestjs/throttler';

/**
 * Límite por minuto del chat, por USUARIO (las rutas exigen sesión y el
 * guard global ya dejó req.user) y no por IP: varios clientes detrás de
 * la misma red no comparten cupo. El 429 trae los segundos de espera
 * para que la app pueda decirlo y reintentar sola.
 */
@Injectable()
export class AsistenteThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const userId = req.user?.userId;
    return userId ? `asistente-user-${userId}` : `asistente-ip-${req.ip}`;
  }

  protected async throwThrottlingException(
    context: ExecutionContext,
    detalle: ThrottlerLimitDetail,
  ): Promise<void> {
    const segundos = Math.max(1, Math.ceil(detalle.timeToExpire));
    context.switchToHttp().getResponse().setHeader('Retry-After', segundos);
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: 'Too Many Requests',
        message: `Vas muy rápido. Espera ${segundos} segundo${segundos === 1 ? '' : 's'} y vuelve a escribir.`,
        retryAfterSeconds: segundos,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
