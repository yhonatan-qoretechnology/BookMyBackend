import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import { Public } from '../../auth/common/decorators/public.decorator';
import { AuthUser } from '../../auth/common/decorators/auth-user.decorator';
import { Roles } from '../../auth/common/decorators/roles.decorator';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { ESTADOS_PROSPECTO, ORIGENES_PROSPECTO, ProspectoService } from './prospecto.service';

class ProspectoDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() empresaId?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) nombre?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) telefono?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) email?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) nota?: string | null;
  @ApiPropertyOptional({ enum: ORIGENES_PROSPECTO }) @IsOptional() @IsIn(ORIGENES_PROSPECTO as unknown as string[]) origen?: string;
  @ApiPropertyOptional({ enum: ESTADOS_PROSPECTO }) @IsOptional() @IsIn(ESTADOS_PROSPECTO as unknown as string[]) estado?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() orden?: number;
}

/** Webhook de Twilio: sin sesión ni guards (lo protege la firma). */
@ApiTags('Prospectos')
@Controller('prospectos')
export class ProspectoWebhookController {
  constructor(private readonly prospectos: ProspectoService) {}

  @Public()
  @Post('webhook/whatsapp')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mensaje entrante de WhatsApp (Twilio): crea o actualiza el prospecto' })
  async whatsapp(
    @Headers('x-twilio-signature') firma: string | undefined,
    @Req() req: Request,
    @Body() cuerpo: Record<string, string>,
    @Res() res: Response,
  ) {
    const base = (process.env.API_PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    await this.prospectos.desdeWhatsapp(firma, `${base}${req.originalUrl}`, cuerpo);
    /* Respuesta vacía para que Twilio no conteste nada al cliente */
    res.type('text/xml').send('<Response></Response>');
  }
}

@ApiTags('Prospectos')
@Controller('prospectos')
@UseGuards(RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
export class ProspectoController {
  constructor(private readonly prospectos: ProspectoService) {}

  @Get()
  @ApiOperation({ summary: 'Prospectos del negocio (o de Bookmy para el superadmin)' })
  listar(@AuthUser() user: AuthenticatedUser, @Query('empresaId') empresaId?: string) {
    return this.prospectos.listar(user, empresaId ? Number(empresaId) : undefined);
  }

  @Post()
  @ApiOperation({ summary: 'Nuevo prospecto' })
  crear(@AuthUser() user: AuthenticatedUser, @Body() dto: ProspectoDto) {
    const { empresaId, ...datos } = dto;
    return this.prospectos.crear(user, datos, empresaId);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Editar o mover un prospecto (estado y orden en la columna)' })
  actualizar(@AuthUser() user: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ProspectoDto) {
    const { empresaId: _ignorado, ...datos } = dto;
    return this.prospectos.actualizar(user, id, datos);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Borrar un prospecto' })
  borrar(@AuthUser() user: AuthenticatedUser, @Param('id', ParseIntPipe) id: number) {
    return this.prospectos.borrar(user, id);
  }
}
