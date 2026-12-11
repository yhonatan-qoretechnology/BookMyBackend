import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { TipoDocumentoContable } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { normalizarEtiquetas } from '../archivo-documento';
import { MAX_ETIQUETAS, MAX_LARGO_ETIQUETA } from '../documentos.constants';

/*
 * La subida llega como multipart: todos los campos son texto, y un campo
 * que el formulario deja vacío llega como "". Estos dos transformadores lo
 * convierten en «no vino» para que @IsOptional lo deje pasar, en vez de
 * guardar un importe 0 o rechazar una fecha vacía.
 */
const vacioANada = ({ value }: { value: unknown }) =>
  value === '' ? undefined : value;
const aNumero = ({ value }: { value: unknown }) =>
  value === '' || value === undefined ? undefined : value === null ? null : Number(value);
const aEtiquetas = ({ value }: { value: unknown }) =>
  value === undefined || value === null ? value : normalizarEtiquetas(value);
const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Campos que describen el documento; los comparten el alta y la edición. */
class DatosDocumentoDto {
  @ApiPropertyOptional({ enum: TipoDocumentoContable, default: TipoDocumentoContable.OTRO })
  @IsOptional()
  @Transform(vacioANada)
  @IsEnum(TipoDocumentoContable)
  tipo?: TipoDocumentoContable;

  @ApiPropertyOptional({ example: 'Renovación anual, firmado por las dos partes' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notas?: string | null;

  @ApiPropertyOptional({ example: 'Distribuciones Belleza SL', description: 'Cliente, proveedor o entidad' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  tercero?: string | null;

  @ApiPropertyOptional({ example: 'F-2026-0142', description: 'Número de factura, contrato…' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  numero?: string | null;

  @ApiPropertyOptional({ example: 1250.5, description: 'En la moneda del país del negocio' })
  @IsOptional()
  @Transform(aNumero)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000_000_000)
  importe?: number | null;

  @ApiPropertyOptional({ example: '2026-11-25' })
  @IsOptional()
  @Transform(vacioANada)
  @IsDateString()
  fechaDocumento?: string | null;

  @ApiPropertyOptional({ example: '2027-11-25', description: 'Vencimiento: con él se avisa' })
  @IsOptional()
  @Transform(vacioANada)
  @IsDateString()
  venceEl?: string | null;

  @ApiPropertyOptional({
    example: ['alquiler', '2026'],
    description: 'Lista, o texto separado por comas en multipart',
  })
  @IsOptional()
  @Transform(aEtiquetas)
  @IsArray()
  @ArrayMaxSize(MAX_ETIQUETAS)
  @IsString({ each: true })
  @MaxLength(MAX_LARGO_ETIQUETA, { each: true })
  etiquetas?: string[];
}

export class SubirDocumentoDto extends DatosDocumentoDto {
  @ApiProperty({ example: 'Contrato de alquiler del local' })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  titulo: string;

  @ApiPropertyOptional({ description: 'Solo SUPER_ADMIN: a qué empresa pertenece' })
  @IsOptional()
  @Transform(aNumero)
  @IsInt()
  empresaId?: number;
}

export class ActualizarDocumentoDto extends DatosDocumentoDto {
  @ApiPropertyOptional({ example: 'Contrato de alquiler del local' })
  @IsOptional()
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  titulo?: string;
}

export class ListarDocumentosDto {
  @ApiPropertyOptional({ description: 'Título, tercero, número, nombre de archivo o etiqueta' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: TipoDocumentoContable })
  @IsOptional()
  @Transform(vacioANada)
  @IsEnum(TipoDocumentoContable)
  tipo?: TipoDocumentoContable;

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Fecha del documento, desde' })
  @IsOptional()
  @Transform(vacioANada)
  @IsDateString()
  desde?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Fecha del documento, hasta' })
  @IsOptional()
  @Transform(vacioANada)
  @IsDateString()
  hasta?: string;

  @ApiPropertyOptional({ enum: ['PRONTO', 'VENCIDOS'], description: 'Por vencimiento' })
  @IsOptional()
  @Transform(vacioANada)
  @IsIn(['PRONTO', 'VENCIDOS'])
  vence?: 'PRONTO' | 'VENCIDOS';

  @ApiPropertyOptional({ description: '1 para ver la papelera' })
  @IsOptional()
  @Transform(vacioANada)
  @IsIn(['0', '1'])
  papelera?: '0' | '1';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limite?: number;

  @ApiPropertyOptional({ description: 'Solo SUPER_ADMIN: de qué empresa' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  empresaId?: number;
}
