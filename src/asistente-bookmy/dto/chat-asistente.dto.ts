import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export const TIPOS_ACCION = [
  'elegir_hueco',
  'elegir_opcion',
  'aceptar_extra',
  'rechazar_extra',
  'confirmar',
  'cancelar_cita',
] as const;
export type TipoAccion = (typeof TIPOS_ACCION)[number];

/** Lo que el usuario tocó en una tarjeta (además del texto que se ve en el chat). */
export class AccionChatDto {
  @ApiProperty({ enum: TIPOS_ACCION, example: 'elegir_hueco' })
  @IsIn(TIPOS_ACCION as unknown as string[])
  tipo: TipoAccion;

  @ApiPropertyOptional({ example: 'h2', description: 'Referencia de la tarjeta: h1, o2, p3, c1…' })
  @IsOptional()
  @IsString()
  @Matches(/^[hopc]\d{1,4}$/)
  ref?: string;

  @ApiPropertyOptional({ example: 41, description: 'Solo en aceptar_extra: el servicio extra.' })
  @IsOptional()
  @IsInt()
  servicioId?: number;
}

export class UbicacionDto {
  @ApiProperty({ example: 36.7213 })
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat: number;

  @ApiProperty({ example: -4.4214 })
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng: number;
}

export class ChatAsistenteDto {
  @ApiProperty({ example: '¡Hola! ¿Tenéis hueco para manicura este viernes por la tarde?' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  texto: string;

  @ApiPropertyOptional({ description: 'La que devolvió el mensaje anterior. Sin ella, empieza una conversación nueva.' })
  @IsOptional()
  @IsUUID()
  conversacionId?: string;

  @ApiPropertyOptional({ type: AccionChatDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AccionChatDto)
  accion?: AccionChatDto;

  @ApiPropertyOptional({ type: UbicacionDto, description: 'Posición del móvil, si el usuario la dio: ordena los negocios por cercanía.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => UbicacionDto)
  ubicacion?: UbicacionDto;
}
