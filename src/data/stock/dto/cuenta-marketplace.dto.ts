import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/** Conectar una cuenta de vendedor de Amazon o eBay. */
export class CrearCuentaMarketplaceDto {
  @ApiProperty({ enum: ['AMAZON', 'EBAY'] })
  @IsIn(['AMAZON', 'EBAY'])
  plataforma!: 'AMAZON' | 'EBAY';

  @ApiProperty({ example: 'Amazon España' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  alias!: string;

  @ApiProperty({ example: 'A2XXXXXXXXXXXX', description: 'Seller ID (Amazon) o usuario (eBay)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  vendedorId!: string;

  @ApiProperty({ example: 'A1RKKUPIHCS9HS', description: 'Marketplace ID de Amazon o EBAY_ES, EBAY_US…' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  mercado!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  clientId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  clientSecret!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  refreshToken!: string;

  @ApiPropertyOptional({ description: 'Solo superadmin: de qué empresa' })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  empresaId?: number;
}

/** Editar una cuenta: alias, activa, y si se mandan, credenciales nuevas. */
export class ActualizarCuentaMarketplaceDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  alias?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  activa?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  vendedorId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  mercado?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  clientId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  clientSecret?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  refreshToken?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  empresaId?: number;
}
