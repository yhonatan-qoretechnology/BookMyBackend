import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { AuthUser } from '../../auth/common/decorators/auth-user.decorator';
import { Roles } from '../../auth/common/decorators/roles.decorator';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { ModuloPro, PlanProGuard } from '../empresa/plan-pro.guard';
import { ESTADOS_NOMINA, NominaService } from './nomina.service';

class ProcesarNominaDto {
  @ApiProperty({ example: '2026-11' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  periodo!: string;

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() empresaId?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() sedeId?: number;

  @ApiPropertyOptional({ type: [Number] })
  @IsOptional() @IsArray() @ArrayMaxSize(500) @Type(() => Number) @IsInt({ each: true })
  profesionalIds?: number[];
}

class MarcarPagadosDto {
  @ApiProperty({ type: [Number] })
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @Type(() => Number) @IsInt({ each: true })
  ids!: number[];

  @ApiPropertyOptional({ example: '2026-11-15' }) @IsOptional() @IsString() fechaPago?: string;
}

class EstadoNominaDto {
  @ApiProperty({ enum: ESTADOS_NOMINA }) @IsIn(ESTADOS_NOMINA as unknown as string[]) estado!: string;
}

class ConfigNominaBody {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) salarioBase?: number | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) comisionPct?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) departamento?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) cargo?: string | null;
  @ApiPropertyOptional({ enum: ['TRANSFERENCIA', 'EFECTIVO'] }) @IsOptional() @IsIn(['TRANSFERENCIA', 'EFECTIVO']) metodoPagoNomina?: string;
  @ApiPropertyOptional({ enum: [12, 14] }) @IsOptional() @Type(() => Number) @IsIn([12, 14]) pagasAnuales?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) retencionIrpf?: number;
}

const num = (v?: string) => (v ? Number(v) : undefined);

@ApiTags('Nómina')
@Controller('nomina')
@UseGuards(RolesGuard, PlanProGuard)
@Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN, Role.BRANCH_ADMIN)
@ModuloPro('La nómina')
export class NominaController {
  constructor(private readonly nomina: NominaService) {}

  @Get()
  @ApiOperation({ summary: 'Empleados con su configuración y el pago del mes' })
  listar(
    @AuthUser() user: AuthenticatedUser,
    @Query('periodo') periodo: string,
    @Query('empresaId') empresaId?: string,
    @Query('sedeId') sedeId?: string,
  ) {
    return this.nomina.listar(user, periodo, { empresaId: num(empresaId), sedeId: num(sedeId) });
  }

  @Get('historico')
  @ApiOperation({ summary: 'Total de nómina de los últimos meses' })
  historico(
    @AuthUser() user: AuthenticatedUser,
    @Query('hasta') hasta: string,
    @Query('meses') meses?: string,
    @Query('empresaId') empresaId?: string,
    @Query('sedeId') sedeId?: string,
  ) {
    return this.nomina.historico(user, hasta, num(meses) ?? 6, { empresaId: num(empresaId), sedeId: num(sedeId) });
  }

  @Post('procesar')
  @ApiOperation({ summary: 'Procesar la nómina del mes (crea los pagos pendientes)' })
  procesar(@AuthUser() user: AuthenticatedUser, @Body() dto: ProcesarNominaDto) {
    return this.nomina.procesar(user, dto.periodo, { empresaId: dto.empresaId, sedeId: dto.sedeId, profesionalIds: dto.profesionalIds });
  }

  @Post('pagar')
  @ApiOperation({ summary: 'Marcar pagos como pagados' })
  pagar(@AuthUser() user: AuthenticatedUser, @Body() dto: MarcarPagadosDto) {
    return this.nomina.marcarPagados(user, dto.ids, dto.fechaPago);
  }

  @Patch('empleado/:profesionalId')
  @ApiOperation({ summary: 'Salario, comisión, cargo y método de pago de un empleado' })
  configurar(
    @AuthUser() user: AuthenticatedUser,
    @Param('profesionalId', ParseIntPipe) profesionalId: number,
    @Body() dto: ConfigNominaBody,
  ) {
    return this.nomina.configurar(user, profesionalId, dto);
  }

  @Patch(':id/estado')
  @ApiOperation({ summary: 'Cambiar el estado de un pago (pendiente, pagado, fallido)' })
  estado(@AuthUser() user: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Body() dto: EstadoNominaDto) {
    return this.nomina.cambiarEstado(user, id, dto.estado);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Borrar un pago no pagado (para recalcularlo)' })
  borrar(@AuthUser() user: AuthenticatedUser, @Param('id', ParseIntPipe) id: number) {
    return this.nomina.borrar(user, id);
  }
}
