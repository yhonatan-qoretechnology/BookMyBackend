import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { AuthUser } from '../../auth/common/decorators/auth-user.decorator';
import { Roles } from '../../auth/common/decorators/roles.decorator';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { AsistenteThrottlerGuard } from '../asistente-bookmy-throttler.guard';
import { AsistenteNegocioService } from './asistente-negocio.service';
import {
  ConversacionNegocio,
  EstadoNegocio,
  RespuestaChatNegocio,
} from './asistente-negocio.tipos';
import { ChatNegocioDto } from './dto/chat-negocio.dto';

/** 403 de las rutas del negocio (menos `estado`, que siempre responde 200). */
const NO_DISPONIBLE_403 =
  'No pasa una puerta: sin alcance, sin Pro ni Platino, apagado para todos los negocios o para este, o sin proveedor de IA. El cuerpo trae `message` (en el idioma de la cuenta) y `motivo`. Otros roles: 403 del RolesGuard.';

/**
 * Asistente Bookmy en el panel del negocio: el dueño (COMPANY_ADMIN), para
 * todo su negocio, y el admin de sede (BRANCH_ADMIN), solo para su sede.
 * Con Pro o Platino. Reserva, cancela y mueve citas de sus clientes y da
 * de alta clientes, siempre con un Confirmar. El negocio y las sedes salen
 * de la sesión, nunca del cuerpo. Ni el superadmin ni los empleados lo
 * usan (403 del RolesGuard).
 */
@ApiTags('Asistente Bookmy · negocio')
@ApiBearerAuth()
@Roles(Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
@Controller('asistente-bookmy/negocio')
export class AsistenteNegocioController {
  constructor(private readonly negocio: AsistenteNegocioService) {}

  @Get('estado')
  @ApiOperation({
    summary: 'Si el panel puede enseñar el chat del asistente a este usuario',
    description:
      'Siempre 200 para el dueño y el admin de sede. `disponible` si pasa todas las puertas; si no, `motivo`: sin_alcance, sin_plan, apagado, negocio_apagado o sin_proveedor (en ese orden). Trae el saludo y los botones de arranque en el idioma de la cuenta, el negocio con sus sedes y los mensajes que le quedan hoy.',
  })
  estado(@AuthUser() u: AuthenticatedUser): Promise<EstadoNegocio> {
    return this.negocio.estado(u);
  }

  @Get('conversacion')
  @ApiOperation({
    summary:
      'La conversación abierta (últimos 60 mensajes con sus tarjetas), para pintar el chat al abrirlo',
  })
  @ApiResponse({ status: 403, description: NO_DISPONIBLE_403 })
  conversacion(@AuthUser() u: AuthenticatedUser): Promise<ConversacionNegocio> {
    return this.negocio.conversacionActual(u);
  }

  @Post('conversacion/nueva')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Empezar de cero (devuelve la conversación vacía)' })
  @ApiResponse({ status: 403, description: NO_DISPONIBLE_403 })
  nueva(@AuthUser() u: AuthenticatedUser): Promise<ConversacionNegocio> {
    return this.negocio.nuevaConversacion(u);
  }

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AsistenteThrottlerGuard)
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Mandar un mensaje y recibir la respuesta con sus tarjetas',
    description:
      'Escribir es siempre en dos pasos: el asistente enseña una tarjeta con la propuesta y solo la ejecuta con el botón Confirmar (`accion: { tipo: "confirmar", ref }`) o con un «sí» claro justo después.',
  })
  @ApiResponse({ status: 403, description: NO_DISPONIBLE_403 })
  @ApiResponse({
    status: 409,
    description:
      'Aún se está respondiendo otro mensaje de esta conversación. El panel nunca lo reenvía solo.',
  })
  @ApiResponse({
    status: 429,
    description: 'Demasiados mensajes por minuto (trae retryAfterSeconds).',
  })
  chat(
    @AuthUser() u: AuthenticatedUser,
    @Body() dto: ChatNegocioDto,
  ): Promise<RespuestaChatNegocio> {
    return this.negocio.chat(u, dto);
  }
}
