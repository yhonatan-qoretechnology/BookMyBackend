import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const recortado = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Cadena vacía = quitar el valor. */
const vacioANull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

/** Días mínimos que se guardan las conversaciones. */
export const DIAS_RETENCION_MINIMO = 7;
/** Días máximos que se guardan las conversaciones (10 años). */
export const DIAS_RETENCION_MAXIMO = 3650;

/**
 * Id de un modelo: empieza por letra o número y sigue con letras,
 * números o . _ : / - (sin espacios), 80 caracteres como mucho.
 */
export const MODELO_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;

export class PreferenciaAsistenteDto {
  @ApiProperty({ example: true, description: 'Encender o apagar el Asistente Bookmy en la app de este usuario.' })
  @IsBoolean()
  activo: boolean;
}

/** Lo que el superadmin puede cambiar desde el panel. Todo opcional. */
export class ConfigAsistenteDto {
  @ApiPropertyOptional({ description: 'Interruptor general: apagado, nadie lo ve en la app.' })
  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @ApiPropertyOptional({ example: 'Asistente Bookmy' })
  @IsOptional()
  @Transform(recortado)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  nombre?: string;

  @ApiPropertyOptional({ description: 'Primer mensaje del chat.' })
  @IsOptional()
  @Transform(recortado)
  @IsString()
  @MinLength(2)
  @MaxLength(400)
  saludo?: string;

  @ApiPropertyOptional({ type: [String], description: 'Botones de arranque (máximo 4).' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  @Transform(({ value }) => (Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)).filter(Boolean) : value))
  sugerencias?: string[];

  @ApiPropertyOptional({ description: 'Indicaciones que se suman a las instrucciones (promos, tono, avisos). Vacío = ninguna.' })
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(1500)
  indicaciones?: string | null;

  @ApiPropertyOptional({ example: 80 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  topeUsuarioDia?: number;

  @ApiPropertyOptional({ example: 5000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  topeDiario?: number;

  @ApiPropertyOptional({
    example: 90,
    minimum: DIAS_RETENCION_MINIMO,
    maximum: DIAS_RETENCION_MAXIMO,
    description: 'Días que se guardan las conversaciones: de 7 a 3650.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(DIAS_RETENCION_MINIMO)
  @Max(DIAS_RETENCION_MAXIMO)
  diasRetencion?: number;

  @ApiPropertyOptional({
    example: 'claude-haiku-5-5',
    description:
      'Vacío o null = el modelo del proveedor (variables de entorno). Si no, el id del modelo: empieza por letra o número y sigue con letras, números o . _ : / - (sin espacios, 80 como mucho).',
  })
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(80)
  @Matches(MODELO_VALIDO, {
    message:
      'modelo: empieza por letra o número y sigue con letras, números o . _ : / - (sin espacios).',
  })
  modelo?: string | null;
}
