import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsNumber, IsOptional, Matches, Min } from 'class-validator';

export const METODOS_COBRO_PRO = ['TRANSFERENCIA', 'TARJETA', 'EFECTIVO', 'WISE', 'STRIPE', 'OTRO'] as const;

/** Alta manual de un cobro de Bookmy CRM Pro. No hay cobro automático
    todavía: el SUPER_ADMIN carga el monto y la fecha de vencimiento. */
export class CrearEmpresaPlanPagoDto {
  @ApiProperty({ example: 49.0 })
  @Type(() => Number) @IsNumber() @Min(0.01)
  monto: number;

  @ApiProperty({ example: '2026-11-19' })
  @IsDateString()
  vence: string;

  @ApiPropertyOptional({ example: 'COP', description: 'Moneda ISO 4217; por defecto la del país de la empresa' })
  @IsOptional() @Matches(/^[A-Z]{3}$/)
  moneda?: string;

  @ApiPropertyOptional({ enum: METODOS_COBRO_PRO })
  @IsOptional() @IsIn(METODOS_COBRO_PRO as unknown as string[])
  metodo?: string;
}

/** Al marcar como pagado se puede indicar cómo se pagó. */
export class MarcarPagoProDto {
  @ApiPropertyOptional({ enum: METODOS_COBRO_PRO })
  @IsOptional() @IsIn(METODOS_COBRO_PRO as unknown as string[])
  metodo?: string;
}
