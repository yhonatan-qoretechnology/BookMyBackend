import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Response } from 'express';
import { AuthUser } from '../../auth/common/decorators/auth-user.decorator';
import { Roles } from '../../auth/common/decorators/roles.decorator';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { ModuloPlatino, PlanPlatinoGuard } from '../../data/empresa/plan-platino.guard';
import { contentDisposition } from './archivo-documento';
import { DOCUMENTO_MAX_BYTES, DOCUMENTO_TEMP_DIR } from './documentos.constants';
import { DocumentosService } from './documentos.service';
import {
  ActualizarDocumentoDto,
  ListarDocumentosDto,
  SubirDocumentoDto,
} from './dto/documento.dto';

/**
 * Contabilidad · Centro documental (Bookmy Platino).
 *
 * Sesión y rol los ponen los guards globales (JwtAuthGuard, RolesGuard);
 * aquí se suma el del plan. Es del negocio entero, no de una sede: entra
 * el dueño y el superadmin, no los administradores de sede.
 */
@ApiTags('Contabilidad · Centro documental')
@ApiBearerAuth()
@ModuloPlatino('El centro documental')
@UseGuards(PlanPlatinoGuard)
@Roles(Role.SUPER_ADMIN, Role.COMPANY_ADMIN)
@Controller('contabilidad/documentos')
export class DocumentosController {
  constructor(private readonly documentos: DocumentosService) {}

  @Get()
  @ApiOperation({ summary: 'Documentos de la empresa, con búsqueda y filtros' })
  listar(@AuthUser() user: AuthenticatedUser, @Query() filtros: ListarDocumentosDto) {
    return this.documentos.listar(user, filtros);
  }

  /* Antes de las rutas con :id, o "resumen" se tomaría por un id. */
  @Get('resumen')
  @ApiOperation({ summary: 'Cuántos hay, cuánto ocupan y qué vence pronto' })
  @ApiQuery({ name: 'empresaId', required: false, description: 'Solo SUPER_ADMIN' })
  resumen(@AuthUser() user: AuthenticatedUser, @Query('empresaId') empresaId?: string) {
    return this.documentos.resumen(user, empresaId ? Number(empresaId) : undefined);
  }

  @Post()
  @ApiOperation({
    summary: 'Subir un documento',
    description:
      'PDF, imágenes, Word, Excel, CSV, XML, TXT o ZIP, hasta 20 MB. El archivo se guarda en el almacén privado: no tiene URL pública.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['archivo', 'titulo'],
      properties: {
        archivo: { type: 'string', format: 'binary' },
        titulo: { type: 'string' },
        tipo: { type: 'string' },
        tercero: { type: 'string' },
        numero: { type: 'string' },
        importe: { type: 'number' },
        fechaDocumento: { type: 'string', format: 'date' },
        venceEl: { type: 'string', format: 'date' },
        etiquetas: { type: 'string', description: 'Separadas por comas' },
        notas: { type: 'string' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('archivo', {
      dest: DOCUMENTO_TEMP_DIR,
      limits: { fileSize: DOCUMENTO_MAX_BYTES, files: 1 },
    }),
  )
  subir(
    @AuthUser() user: AuthenticatedUser,
    @Body() dto: SubirDocumentoDto,
    @UploadedFile() archivo?: Express.Multer.File,
  ) {
    if (!archivo) throw new BadRequestException('Falta el archivo.');
    return this.documentos.subir(user, archivo, dto);
  }

  @Get(':id/archivo')
  @ApiOperation({
    summary: 'Descargar el archivo de un documento',
    description: 'Siempre como descarga, con el nombre con el que se subió.',
  })
  async archivo(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const { contenido, nombre, mime } = await this.documentos.archivo(id, user);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', contenido.length);
    res.setHeader('Content-Disposition', contentDisposition(nombre));
    /* El panel está en otro origen: sin esto no puede leer el nombre. */
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    /* Papeles privados: que no se queden en cachés intermedias, y que el
       navegador no intente adivinar el tipo ni ejecutar nada. */
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.end(contenido);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Editar los datos de un documento (no su archivo)' })
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @AuthUser() user: AuthenticatedUser,
    @Body() dto: ActualizarDocumentoDto,
  ) {
    return this.documentos.actualizar(id, user, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Enviar un documento a la papelera (se puede recuperar)' })
  aPapelera(@Param('id', ParseIntPipe) id: number, @AuthUser() user: AuthenticatedUser) {
    return this.documentos.aPapelera(id, user);
  }

  @Post(':id/restaurar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Recuperar un documento de la papelera' })
  restaurar(@Param('id', ParseIntPipe) id: number, @AuthUser() user: AuthenticatedUser) {
    return this.documentos.restaurar(id, user);
  }

  @Delete(':id/definitivo')
  @ApiOperation({
    summary: 'Borrar para siempre un documento que ya está en la papelera',
    description: 'No se puede deshacer: borra la ficha y el archivo.',
  })
  eliminarDefinitivo(@Param('id', ParseIntPipe) id: number, @AuthUser() user: AuthenticatedUser) {
    return this.documentos.eliminarDefinitivo(id, user);
  }
}
