import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** Lo único que Stripe deja cambiar de una tarjeta guardada. */
export class UpdateStripeCardDto {
  @ApiPropertyOptional({ example: 12, description: 'Mes de caducidad (1-12)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  mesCaducidad?: number;

  @ApiPropertyOptional({ example: 2030, description: 'Año de caducidad (4 cifras)' })
  @IsOptional()
  @IsInt()
  @Min(2024)
  @Max(2100)
  anioCaducidad?: number;

  @ApiPropertyOptional({ example: 'Ana García', description: 'Titular de la tarjeta' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  titular?: string;
}
