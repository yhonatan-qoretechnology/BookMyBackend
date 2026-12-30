import {
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  ThrottlerLimitDetail,
  ThrottlerModuleOptions,
  ThrottlerRequest,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { createHash } from 'crypto';
import { conRelojesPropios } from './relojes-propios';

/** Lo que dice la persona, por minuto: igual que el chat de la app. */
export const MENSAJES_POR_MINUTO = 12;

/** Las vueltas de herramientas, aparte: la app da hasta 3 por mensaje, y
    otras tantas si confirma una cancelación. */
export const VUELTAS_POR_MINUTO = 40;
const VUELTAS_POR_PREGUNTA = 8;
const PERSONAS_MAXIMO = 1_000;

/** Para la ruta donde las vueltas las da el servidor (chat/test): ahí cada
    llamada cuenta como un mensaje, sea cual sea el último de la lista. */
export const SIN_CUPO_DE_VUELTAS = 'assistant:sin-cupo-de-vueltas';

/** Lo que hace falta del cuerpo, que aquí llega sin validar. */
function leerCuerpo(cuerpo: unknown): {
  /** ¿Trae al final el resultado de una herramienta? */
  esVuelta: boolean;
  /** Huella de lo último que dijo la persona; null si no viene. */
  pregunta: string | null;
} {
  const lista = (cuerpo as { messages?: unknown } | null | undefined)?.messages;
  const mensajes = (Array.isArray(lista) ? lista : []) as Array<
    { role?: unknown; content?: unknown } | null | undefined
  >;
  const dicho = mensajes.findLast(
    (m) =>
      m?.role === 'user' && typeof m.content === 'string' && m.content.trim(),
  )?.content as string | undefined;
  return {
    esVuelta: mensajes.at(-1)?.role === 'tool',
    pregunta:
      dicho === undefined
        ? null
        : createHash('sha256').update(dicho).digest('base64'),
  };
}

/**
 * Límite por minuto del asistente de voz, por usuario y no por IP: así un
 * mismo usuario no puede esquivar el límite cambiando de red, y varios
 * usuarios detrás de la misma IP (oficina, NAT) no comparten cupo.
 *
 * Son dos cupos: los mensajes de la persona (el @Throttle de la ruta) y las
 * vueltas de herramientas, que hace la app sola dentro del mismo mensaje.
 */
@Injectable()
export class AssistantThrottlerGuard extends ThrottlerGuard {
  /** La última pregunta de cada persona y las vueltas que lleva. */
  private readonly preguntas = new Map<
    string,
    { pregunta: string | null; vueltas: number }
  >();

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly jwtService: JwtService,
  ) {
    super(options, conRelojesPropios(storageService), reflector);
  }

  protected async handleRequest(p: ThrottlerRequest): Promise<boolean> {
    const req = p.context.switchToHttp().getRequest<{ body?: unknown }>();
    const quien = await p.getTracker(req, p.context);
    const { esVuelta, pregunta } = leerCuerpo(req.body);
    if (
      esVuelta &&
      this.sigueSuPregunta(quien, pregunta) &&
      !this.reflector.get<boolean>(SIN_CUPO_DE_VUELTAS, p.context.getHandler())
    ) {
      return super.handleRequest({
        ...p,
        limit: VUELTAS_POR_MINUTO,
        generateKey: (contexto, persona, nombre) =>
          p.generateKey(contexto, `${persona}-vueltas`, nombre),
      });
    }
    /* Lanza el 429 si no le queda cupo: una pregunta rechazada no se apunta,
       o valdría para mandarla después como si fuera una vuelta. */
    const pasa = await super.handleRequest(p);
    this.apuntarPregunta(quien, pregunta);
    return pasa;
  }

  /**
   * ¿Es de la pregunta que ya contó como mensaje? Si es de otra, o si esa ya
   * lleva demasiadas vueltas, cuenta como un mensaje nuevo. Las apps de antes
   * pueden no mandar la pregunta: vale la que hubiera. No impide preguntar
   * algo distinto en cada vuelta, llamando a mano: el tope de verdad son los
   * dos cupos juntos.
   */
  private sigueSuPregunta(quien: string, pregunta: string | null): boolean {
    const ultima = this.preguntas.get(quien);
    if (
      !ultima ||
      (pregunta !== null && pregunta !== ultima.pregunta) ||
      ultima.vueltas >= VUELTAS_POR_PREGUNTA
    ) {
      return false;
    }
    ultima.vueltas += 1;
    return true;
  }

  private apuntarPregunta(quien: string, pregunta: string | null): void {
    this.preguntas.delete(quien); // al final de la lista: es la más reciente
    if (this.preguntas.size >= PERSONAS_MAXIMO) {
      const primera = this.preguntas.keys().next().value;
      if (primera !== undefined) this.preguntas.delete(primera);
    }
    this.preguntas.set(quien, { pregunta, vueltas: 0 });
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    /* La ruta exige sesión: el guard global ya dejó req.user, venga el token
       en la cabecera o en la cookie. */
    if (req.user?.userId) {
      req.assistantUserId = req.user.userId;
      return `user-${req.user.userId}`;
    }

    const authHeader = req.headers?.authorization as string | undefined;
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length)
      : undefined;

    if (token) {
      try {
        const payload = this.jwtService.verify(token);
        if (payload?.id) {
          req.assistantUserId = payload.id;
          return `user-${payload.id}`;
        }
      } catch {
        // Token inválido/expirado: seguimos por IP, no bloqueamos el endpoint.
      }
    }

    return req.ip;
  }

  /**
   * Respuesta 429 con el tiempo de espera explícito, para que la app pueda
   * mostrar "espera X segundos" en vez de un error genérico. Es lo que le
   * queda al bloqueo (timeToBlockExpire), no a la ventana del contador.
   */
  protected async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil(throttlerLimitDetail.timeToBlockExpire),
    );

    const response = context.switchToHttp().getResponse();
    response.setHeader('Retry-After', retryAfterSeconds);

    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: 'Too Many Requests',
        message: `Estás enviando mensajes muy rápido. Espera ${retryAfterSeconds} segundo${retryAfterSeconds === 1 ? '' : 's'} e inténtalo de nuevo.`,
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
