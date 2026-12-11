import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsDateString, IsOptional } from 'class-validator';

export class CambiarPlatinoDto {
  @ApiProperty({ example: true, description: 'true lo activa, false lo quita' })
  @IsBoolean()
  activo: boolean;

  @ApiPropertyOptional({
    example: '2027-11-25',
    description: 'Hasta cuándo vale. Sin fecha, hasta que se apague a mano.',
  })
  @IsOptional()
  @IsDateString()
  hasta?: string | null;
}
