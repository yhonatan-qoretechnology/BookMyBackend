import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { AuthUser } from '../auth/common/decorators/auth-user.decorator';
import { Roles } from '../auth/common/decorators/roles.decorator';
import { AuthenticatedUser } from '../auth/types/authenticated-user.interface';
import { AsistenteThrottlerGuard } from './asistente-bookmy-throttler.guard';
import { AsistenteBookmyService } from './asistente-bookmy.service';
import { ChatAsistenteDto } from './dto/chat-asistente.dto';
import { ConfigAsistenteDto, PreferenciaAsistenteDto } from './dto/config-asistente.dto';
import { AdminAsistenteService } from './servicios/admin.service';
import { AsistenteConfigService } from './servicios/config.service';

/** 403 de las rutas de la app para quien no es CLIENT (también el SUPER_ADMIN). */
const SOLO_CLIENTES_403 =
  'El rol no es CLIENT: «El Asistente Bookmy es solo para los clientes de la app.» (en inglés si la cuenta está en inglés).';

/**
 * Asistente Bookmy: chatbot de la app para los clientes.
 * Todas las rutas exigen sesión (guard global). Las de /admin, además,
 * SUPER_ADMIN. Por rol:
 *  · CLIENT: lo usa de verdad.
 *  · Cualquier otro rol (también el SUPER_ADMIN, que ya no tiene modo
 *    prueba): `estado` responde motivo `solo_clientes` y el resto de
 *    rutas de la app responden 403. El panel del negocio tiene sus
 *    propias rutas (negocio/asistente-negocio.controller.ts).
 */
@ApiTags('Asistente Bookmy')
@ApiBearerAuth()
@Controller('asistente-bookmy')
export class AsistenteBookmyController {
  constructor(
    private readonly asistente: AsistenteBookmyService,
    private readonly config: AsistenteConfigService,
    private readonly admin: AdminAsistenteService,
  ) {}

  @Get('estado')
  @ApiOperation({
    summary: 'Si la app debe enseñar el asistente a este usuario',
    description:
      '`disponible`: encendido para la plataforma y con proveedor de IA configurado. `activo`: el interruptor del propio usuario. La app lo enseña si los dos son true. Trae también nombre, saludo y botones de arranque. Si el rol no es CLIENT (también el SUPER_ADMIN), los dos son false y `motivo` es `solo_clientes`.',
  })
  estado(@AuthUser() u: AuthenticatedUser) {
    return this.asistente.estado(u);
  }

  @Put('preferencia')
  @ApiOperation({ summary: 'Encender o apagar el asistente en la app de este usuario' })
  @ApiResponse({ status: 403, description: SOLO_CLIENTES_403 })
  preferencia(@AuthUser() u: AuthenticatedUser, @Body() dto: PreferenciaAsistenteDto) {
    return this.asistente.guardarPreferencia(u, dto.activo);
  }

  @Get('conversacion')
  @ApiOperation({ summary: 'La conversación abierta (últimos 60 mensajes con sus tarjetas), para pintar el chat al abrirlo' })
  @ApiResponse({ status: 403, description: SOLO_CLIENTES_403 })
  conversacion(@AuthUser() u: AuthenticatedUser) {
    return this.asistente.conversacionActual(u);
  }

  @Post('conversacion/nueva')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Empezar de cero (el botón ↻ del chat)' })
  @ApiResponse({ status: 403, description: SOLO_CLIENTES_403 })
  nueva(@AuthUser() u: AuthenticatedUser) {
    return this.asistente.nuevaConversacion(u);
  }

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AsistenteThrottlerGuard)
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Mandar un mensaje y recibir la respuesta con sus tarjetas',
    description:
      'El backend ejecuta las herramientas (buscar, huecos reales, extra, reservar, cancelar) con la sesión del usuario. Escribir es siempre en dos pasos: el asistente enseña una tarjeta `resumen` y la reserva solo se crea cuando el usuario la confirma (escribiendo "sí" o con `accion: { tipo: "confirmar", ref }`).',
  })
  @ApiResponse({
    status: 403,
    description:
      'El asistente está apagado (para la plataforma o para este usuario) o el rol no es CLIENT.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Aún se está respondiendo otro mensaje de esta conversación (el mensaje va en el idioma del usuario). Volver a intentarlo a mano; la app nunca lo reenvía sola.',
  })
  @ApiResponse({ status: 429, description: 'Demasiados mensajes por minuto (trae retryAfterSeconds).' })
  chat(@AuthUser() u: AuthenticatedUser, @Body() dto: ChatAsistenteDto) {
    return this.asistente.chat(u, dto);
  }

  /* ── Panel (SUPER_ADMIN) ───────────────────────────────────── */

  @Get('admin/config')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: '[Superadmin] Configuración del asistente y proveedor de IA' })
  async verConfig() {
    const config = await this.config.obtener();
    return { ...config, proveedor: this.config.proveedor() };
  }

  @Put('admin/config')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: '[Superadmin] Cambiar la configuración del asistente' })
  async guardarConfig(@Body() dto: ConfigAsistenteDto) {
    const config = await this.config.actualizar(dto);
    return { ...config, proveedor: this.config.proveedor() };
  }

  @Get('admin/resumen')
  @Roles(Role.SUPER_ADMIN)
  @ApiQuery({ name: 'dias', required: false, example: 7 })
  @ApiOperation({ summary: '[Superadmin] Uso, reservas y gasto del asistente' })
  resumen(@Query('dias') dias?: string) {
    return this.admin.resumen(Number(dias) || 7);
  }

  @Get('admin/conversaciones')
  @Roles(Role.SUPER_ADMIN)
  @ApiQuery({ name: 'pagina', required: false })
  @ApiQuery({ name: 'limite', required: false })
  @ApiQuery({ name: 'canal', required: false, enum: ['APP', 'PRUEBA'] })
  @ApiQuery({ name: 'q', required: false, description: 'Correo, nombre o texto de un mensaje' })
  @ApiOperation({ summary: '[Superadmin] Conversaciones, de la más reciente a la más antigua' })
  conversaciones(
    @Query('pagina') pagina?: string,
    @Query('limite') limite?: string,
    @Query('canal') canal?: string,
    @Query('q') q?: string,
  ) {
    return this.admin.conversaciones({ pagina: Number(pagina) || 1, limite: Number(limite) || 20, canal, q });
  }

  @Get('admin/conversaciones/:id')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: '[Superadmin] Una conversación completa, con tarjetas y herramientas usadas' })
  verConversacion(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.admin.conversacion(id);
  }
}
