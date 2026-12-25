import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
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
  ValidateIf,
} from 'class-validator';

const recortado = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Cadena vacía = quitar el valor. */
const vacioANull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);
/**
 * Un número, o un texto con un número («300» → 300). Lo demás (true,
 * null, una lista…) llega tal cual y no pasa @IsInt: true no se vuelve 1.
 */
const aNumero = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : value);
/** Una lista sin espacios alrededor ni textos vacíos. Lo que no es texto se queda y no pasa @IsString. */
const listaRecortada = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value) ? (value as unknown[]).map((v) => (typeof v === 'string' ? v.trim() : v)).filter(Boolean) : value;

/**
 * Opcional, pero si viene se valida, también null: su columna no admite
 * null y Prisma respondería 500. Con esto, 400. @IsOptional se queda solo
 * en los campos que sí se pueden quitar con null (indicaciones y modelo).
 */
const SiViene = () => ValidateIf((_objeto: object, valor: unknown) => valor !== undefined);

/** Días mínimos que se guardan las conversaciones. */
export const DIAS_RETENCION_MINIMO = 7;
/** Días máximos que se guardan las conversaciones (10 años). */
export const DIAS_RETENCION_MAXIMO = 3650;

/** Tope de mensajes por negocio y día en el panel: de 1… */
export const TOPE_NEGOCIO_DIA_MINIMO = 1;
/** …a 10.000. */
export const TOPE_NEGOCIO_DIA_MAXIMO = 10_000;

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

/**
 * Lo que el superadmin puede cambiar desde el panel. Todo opcional; null
 * solo vale en indicaciones y modelo (quita el valor).
 */
export class ConfigAsistenteDto {
  @ApiPropertyOptional({ description: 'Interruptor general: apagado, nadie lo ve en la app.' })
  @SiViene()
  @IsBoolean()
  activo?: boolean;

  @ApiPropertyOptional({
    description:
      'Interruptor del asistente en el panel de TODOS los negocios. El de un negocio concreto va aparte.',
  })
  @SiViene()
  @IsBoolean()
  activoNegocios?: boolean;

  @ApiPropertyOptional({ example: 'Asistente Bookmy' })
  @SiViene()
  @Transform(recortado)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  nombre?: string;

  @ApiPropertyOptional({ description: 'Primer mensaje del chat.' })
  @SiViene()
  @Transform(recortado)
  @IsString()
  @MinLength(2)
  @MaxLength(400)
  saludo?: string;

  @ApiPropertyOptional({ type: [String], description: 'Botones de arranque (máximo 4).' })
  @SiViene()
  @IsArray()
  @ArrayMaxSize(4)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  @Transform(listaRecortada)
  sugerencias?: string[];

  @ApiPropertyOptional({ description: 'Indicaciones que se suman a las instrucciones (promos, tono, avisos). Vacío = ninguna.' })
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(1500)
  indicaciones?: string | null;

  @ApiPropertyOptional({
    example: 80,
    description: 'Mensajes por usuario y día, en la app y en el panel juntos.',
  })
  @SiViene()
  @Transform(aNumero)
  @IsInt()
  @Min(1)
  @Max(1000)
  topeUsuarioDia?: number;

  @ApiPropertyOptional({
    example: 5000,
    description: 'Mensajes por día en toda la plataforma: la app y el panel de los negocios.',
  })
  @SiViene()
  @Transform(aNumero)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  topeDiario?: number;

  @ApiPropertyOptional({
    example: 300,
    minimum: TOPE_NEGOCIO_DIA_MINIMO,
    maximum: TOPE_NEGOCIO_DIA_MAXIMO,
    description:
      'Mensajes por negocio y día en el panel (todos sus usuarios juntos): de 1 a 10.000.',
  })
  @SiViene()
  @Transform(aNumero)
  @IsInt()
  @Min(TOPE_NEGOCIO_DIA_MINIMO)
  @Max(TOPE_NEGOCIO_DIA_MAXIMO)
  topeNegocioDia?: number;

  @ApiPropertyOptional({
    example: 90,
    minimum: DIAS_RETENCION_MINIMO,
    maximum: DIAS_RETENCION_MAXIMO,
    description: 'Días que se guardan las conversaciones: de 7 a 3650.',
  })
  @SiViene()
  @Transform(aNumero)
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
