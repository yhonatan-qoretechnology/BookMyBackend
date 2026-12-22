import { Injectable } from '@nestjs/common';
import { AsistenteBookmyConfig, Prisma } from '@prisma/client';
import { Idioma } from '../logica/formato';
import {
  RespuestaChatNegocio,
  SesionNegocio,
  TopesNegocio,
} from './asistente-negocio.tipos';
import { ChatNegocioDto } from './dto/chat-negocio.dto';

/** Lo que contesta el turno mientras el motor del negocio no está hecho. */
export function textoNegocioNoListo(idioma: Idioma): string {
  return idioma === 'en'
    ? 'The business assistant is not ready yet.'
    : 'El asistente del negocio aún no está listo.';
}

/**
 * La conversación del turno tal como se leyó: del usuario, de su empresa,
 * de su sede (admin de sede) y del canal NEGOCIO (ya comprobado).
 */
export interface ConversacionDelTurno {
  id: string;
  /** `turnos` leído: el cerrojo del turno se reclama sobre este valor */
  turnos: number;
  /** `contexto` tal como vino de la base de datos, sin normalizar */
  contexto: Prisma.JsonValue;
  /** todavía sin mensajes */
  nueva: boolean;
}

/** Todo lo que necesita un turno del chat del negocio. */
export interface EntradaTurnoNegocio {
  /** quién escribe, con su alcance, idioma y nombre ya resueltos */
  sesion: SesionNegocio;
  conversacion: ConversacionDelTurno;
  dto: ChatNegocioDto;
  /** la configuración global (nombre, topes, modelo, indicaciones…) */
  config: AsistenteBookmyConfig;
  /** Date.now() al llegar el mensaje (para el presupuesto de 45 s) */
  inicio: number;
  /**
   * Cuenta los topes de hoy de este usuario y de su empresa. Como en la
   * app: llamarla DESPUÉS de guardar el mensaje del usuario, y si
   * `pasado` no es null, contestar con un texto fijo sin el modelo.
   */
  topes: () => Promise<TopesNegocio>;
}

/**
 * Un turno del chat del negocio: el cerrojo del turno (409 si hay otro en
 * curso), guardar el mensaje, los topes, el modelo con las herramientas
 * del negocio, la puerta de consentimiento, el filtro de afirmaciones y
 * guardar la respuesta soltando el turno.
 */
@Injectable()
export class TurnoNegocioService {
  responder(entrada: EntradaTurnoNegocio): Promise<RespuestaChatNegocio> {
    // STUB: lo implementa el motor del asistente del negocio. Por ahora
    // no guarda nada (ni mensajes ni memoria), no gasta topes y contesta
    // un texto fijo.
    return Promise.resolve({
      conversacionId: entrada.conversacion.id,
      mensaje: {
        id: 0,
        rol: 'assistant',
        texto: textoNegocioNoListo(entrada.sesion.idioma),
        tarjetas: [],
        createdAt: new Date().toISOString(),
      },
      restantesHoy: null,
    });
  }
}
