import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

/**
 * Lo que se puede tocar en una tarjeta del chat del panel. Cada una lleva
 * su referencia: h (hueco), k (cliente), p (propuesta) o c (cita).
 */
export const TIPOS_ACCION_NEGOCIO = [
  'elegir_hueco',
  'elegir_cliente',
  'confirmar',
  'cancelar_cita',
  'mover_cita',
] as const;
export type TipoAccionNegocio = (typeof TIPOS_ACCION_NEGOCIO)[number];

/** h1, k2, p3, c4…: una letra y de 1 a 4 cifras. */
export const REF_NEGOCIO = /^[hpck]\d{1,4}$/;

/** Lo que el usuario tocó en una tarjeta (además del texto que se ve en el chat). */
export class AccionNegocioDto {
  @ApiProperty({ enum: TIPOS_ACCION_NEGOCIO, example: 'elegir_cliente' })
  @IsIn(TIPOS_ACCION_NEGOCIO as unknown as string[])
  tipo: TipoAccionNegocio;

  @ApiProperty({
    example: 'k1',
    description:
      'Referencia de la tarjeta: h1 (hueco), k1 (cliente), p1 (propuesta) o c1 (cita).',
  })
  @IsString()
  @Matches(REF_NEGOCIO)
  ref: string;
}

/**
 * Un mensaje del chat del negocio. Sin `ubicacion` (la de la app): el
 * negocio y sus sedes salen de la sesión, nunca de aquí.
 */
export class ChatNegocioDto {
  @ApiProperty({
    example: 'Reserva a Ana López un corte mañana a las 10 con Lucía',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  texto: string;

  @ApiPropertyOptional({
    description:
      'La que devolvió el mensaje anterior. Sin ella, empieza una conversación nueva.',
  })
  @IsOptional()
  @IsUUID()
  conversacionId?: string;

  @ApiPropertyOptional({ type: AccionNegocioDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AccionNegocioDto)
  accion?: AccionNegocioDto;
}
