import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const recortado = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Cadena vacía = quitar el valor. */
const vacioANull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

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

  @ApiPropertyOptional({ example: 90 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  diasRetencion?: number;

  @ApiPropertyOptional({ example: 'claude-haiku-5-5', description: 'Vacío = el modelo del proveedor (variables de entorno).' })
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(80)
  modelo?: string | null;
}
