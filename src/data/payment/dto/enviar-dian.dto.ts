import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsInt } from 'class-validator';

/** Facturas (ids de pago) que se mandan juntas a la DIAN. */
export class EnviarDianDto {
  @ApiProperty({ type: [Number], example: [124, 125, 126] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @Type(() => Number)
  @IsInt({ each: true })
  paymentIds!: number[];
}
