import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/* ── Uso por negocio (panel del superadmin) ──────────────────── */

/** Días hacia atrás de «Uso por negocio»: de 1… */
export const DIAS_USO_MINIMO = 1;
/** …a 365… */
export const DIAS_USO_MAXIMO = 365;
/** …y 7 si no se dice. */
export const DIAS_USO_POR_DEFECTO = 7;

/** Filas por página: de 1 a 100; 20 si no se dice. */
export const LIMITE_NEGOCIOS_MAXIMO = 100;
export const LIMITE_NEGOCIOS_POR_DEFECTO = 20;

/** La página más alta que se acepta (con 100 filas, diez millones de negocios). */
export const PAGINA_NEGOCIOS_MAXIMA = 100_000;

/** Lo que se busca por nombre: 80 caracteres como mucho. */
export const BUSQUEDA_NEGOCIO_MAXIMO = 80;

const recortado = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** El periodo de una fila de «Uso por negocio». */
export class PeriodoNegocioAdminDto {
  @ApiPropertyOptional({
    example: DIAS_USO_POR_DEFECTO,
    description: `Días hacia atrás, de ${DIAS_USO_MINIMO} a ${DIAS_USO_MAXIMO} (${DIAS_USO_POR_DEFECTO} si no se dice).`,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(DIAS_USO_MINIMO)
  @Max(DIAS_USO_MAXIMO)
  dias?: number;
}

/** GET admin/negocios: el periodo, lo que busca y la página. */
export class ListaNegociosAdminDto extends PeriodoNegocioAdminDto {
  @ApiPropertyOptional({
    description: `Parte del nombre del negocio (sin distinguir mayúsculas), hasta ${BUSQUEDA_NEGOCIO_MAXIMO} caracteres.`,
  })
  @IsOptional()
  @Transform(recortado)
  @IsString()
  @MaxLength(BUSQUEDA_NEGOCIO_MAXIMO)
  q?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PAGINA_NEGOCIOS_MAXIMA)
  pagina?: number;

  @ApiPropertyOptional({
    example: LIMITE_NEGOCIOS_POR_DEFECTO,
    description: `Filas por página, de 1 a ${LIMITE_NEGOCIOS_MAXIMO}.`,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LIMITE_NEGOCIOS_MAXIMO)
  limite?: number;
}

/** PUT admin/negocios/:empresaId: el interruptor del asistente de ese negocio. */
export class InterruptorNegocioDto {
  @ApiProperty({
    example: false,
    description:
      'Encender o apagar el asistente del panel de este negocio. Sin fila guardada, está encendido.',
  })
  @IsBoolean()
  activo: boolean;
}
