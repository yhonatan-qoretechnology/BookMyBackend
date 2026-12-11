import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import * as fs from 'fs';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { AlmacenPrivadoService } from '../../storage/almacen-privado.service';
import {
  identificarDocumento,
  nombreOriginalLegible,
  normalizarEtiquetas,
} from './archivo-documento';
import {
  DIAS_VENCE_PRONTO,
  DOCUMENTOS_CUOTA_BYTES,
  DOCUMENTOS_DIR,
} from './documentos.constants';
import {
  ActualizarDocumentoDto,
  ListarDocumentosDto,
  SubirDocumentoDto,
} from './dto/documento.dto';

/**
 * Lo que se devuelve de un documento. `archivoRuta` y `sha256` se quedan
 * dentro: la ruta del almacén no le sirve a nadie fuera y no hay por qué
 * enseñarla.
 */
const SELECT_DOCUMENTO = {
  id: true,
  empresaId: true,
  tipo: true,
  titulo: true,
  notas: true,
  tercero: true,
  numero: true,
  importe: true,
  fechaDocumento: true,
  venceEl: true,
  etiquetas: true,
  archivoNombre: true,
  mimeType: true,
  tamano: true,
  eliminadoEn: true,
  createdAt: true,
  updatedAt: true,
  subidoPor: { select: { id: true, email: true } },
} satisfies Prisma.DocumentoContableSelect;

/** Hoy a las 00:00 UTC: las fechas de documento se guardan sin hora. */
export function hoyUtc(ahora = new Date()): Date {
  return new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate()));
}

/** "" o solo espacios cuentan como «sin valor». */
const limpio = (v?: string | null) => (v === null || v === undefined ? v : v.trim() || null);
const fecha = (v?: string | null) => (v === null || v === undefined ? v : new Date(v));

function sha256DeArchivo(ruta: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    fs.createReadStream(ruta)
      .on('error', reject)
      .on('data', (trozo) => hash.update(trozo))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Centro documental de Contabilidad (Bookmy Platino).
 *
 * Los documentos son de la EMPRESA, no de una sede: un contrato o un
 * extracto no pertenecen a un local. Por eso solo entran el dueño
 * (COMPANY_ADMIN) y el superadmin, y todo se filtra por `empresaId`.
 */
@Injectable()
export class DocumentosService {
  private readonly logger = new Logger(DocumentosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacen: AlmacenPrivadoService,
  ) {}

  /**
   * De qué empresa son los documentos de esta petición. El dueño trabaja
   * siempre sobre la suya, pida lo que pida; el superadmin tiene que decir
   * cuál.
   */
  resolverEmpresa(user: AuthenticatedUser, empresaId?: number): number {
    if (user.role === Role.SUPER_ADMIN) {
      if (!empresaId) {
        throw new BadRequestException('Indica de qué empresa (empresaId).');
      }
      return empresaId;
    }
    if (user.role !== Role.COMPANY_ADMIN || !user.empresaId) {
      throw new ForbiddenException('La contabilidad la gestiona el dueño del negocio.');
    }
    return user.empresaId;
  }

  /** El documento, comprobando que quien lo pide puede verlo. */
  private async propio(id: number, user: AuthenticatedUser) {
    const doc = await this.prisma.documentoContable.findUnique({ where: { id } });
    /* Mismo 404 si no existe que si es de otra empresa: no se confirma a
       nadie qué ids hay. */
    if (!doc) throw new NotFoundException('Documento no encontrado.');
    if (user.role !== Role.SUPER_ADMIN) {
      if (user.role !== Role.COMPANY_ADMIN || doc.empresaId !== user.empresaId) {
        throw new NotFoundException('Documento no encontrado.');
      }
    }
    return doc;
  }

  async listar(user: AuthenticatedUser, f: ListarDocumentosDto) {
    const empresaId = this.resolverEmpresa(user, f.empresaId);
    const pagina = f.pagina ?? 1;
    const limite = f.limite ?? 20;
    const hoy = hoyUtc();

    const where: Prisma.DocumentoContableWhereInput = {
      empresaId,
      eliminadoEn: f.papelera === '1' ? { not: null } : null,
      ...(f.tipo && { tipo: f.tipo }),
    };

    const q = f.q?.trim();
    if (q) {
      where.OR = [
        { titulo: { contains: q, mode: 'insensitive' } },
        { tercero: { contains: q, mode: 'insensitive' } },
        { numero: { contains: q, mode: 'insensitive' } },
        { archivoNombre: { contains: q, mode: 'insensitive' } },
        { etiquetas: { has: q.toLowerCase() } },
      ];
    }

    if (f.desde || f.hasta) {
      where.fechaDocumento = {
        ...(f.desde && { gte: new Date(f.desde) }),
        ...(f.hasta && { lte: new Date(f.hasta) }),
      };
    }

    if (f.vence === 'VENCIDOS') {
      where.venceEl = { lt: hoy };
    } else if (f.vence === 'PRONTO') {
      const limiteVence = new Date(hoy);
      limiteVence.setUTCDate(limiteVence.getUTCDate() + DIAS_VENCE_PRONTO);
      where.venceEl = { gte: hoy, lte: limiteVence };
    }

    const [total, items] = await this.prisma.$transaction([
      this.prisma.documentoContable.count({ where }),
      this.prisma.documentoContable.findMany({
        where,
        select: SELECT_DOCUMENTO,
        /* Con filtro de vencimiento interesa lo que vence antes; si no,
           lo último que se subió. */
        orderBy: f.vence ? [{ venceEl: 'asc' }, { id: 'desc' }] : [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (pagina - 1) * limite,
        take: limite,
      }),
    ]);

    return { items, total, pagina, limite };
  }

  /** Cifras de cabecera: cuántos hay, cuánto ocupan y qué vence. */
  async resumen(user: AuthenticatedUser, empresaIdPedida?: number) {
    const empresaId = this.resolverEmpresa(user, empresaIdPedida);
    const hoy = hoyUtc();
    const limiteVence = new Date(hoy);
    limiteVence.setUTCDate(limiteVence.getUTCDate() + DIAS_VENCE_PRONTO);
    const activos = { empresaId, eliminadoEn: null };

    const [porTipo, ocupado, vencenPronto, vencidos, enPapelera] = await this.prisma.$transaction([
      this.prisma.documentoContable.groupBy({
        by: ['tipo'],
        where: activos,
        orderBy: { tipo: 'asc' },
        _count: { _all: true },
      }),
      /* La papelera también ocupa: cuenta para la cuota hasta que se vacía. */
      this.prisma.documentoContable.aggregate({ where: { empresaId }, _sum: { tamano: true } }),
      this.prisma.documentoContable.count({
        where: { ...activos, venceEl: { gte: hoy, lte: limiteVence } },
      }),
      this.prisma.documentoContable.count({ where: { ...activos, venceEl: { lt: hoy } } }),
      this.prisma.documentoContable.count({ where: { empresaId, eliminadoEn: { not: null } } }),
    ]);

    const conteos = porTipo.map((g) => ({
      tipo: g.tipo,
      total: (g._count as { _all: number })._all,
    }));

    return {
      total: conteos.reduce((suma, g) => suma + g.total, 0),
      porTipo: conteos,
      bytesUsados: ocupado._sum.tamano ?? 0,
      bytesCuota: DOCUMENTOS_CUOTA_BYTES,
      vencenPronto,
      vencidos,
      enPapelera,
      diasVencePronto: DIAS_VENCE_PRONTO,
    };
  }

  async subir(user: AuthenticatedUser, file: Express.Multer.File, dto: SubirDocumentoDto) {
    let guardadoEn: string | null = null;
    try {
      const empresaId = this.resolverEmpresa(user, dto.empresaId);
      const empresa = await this.prisma.empresa.findUnique({
        where: { id: empresaId },
        select: { id: true },
      });
      if (!empresa) throw new NotFoundException('La empresa no existe.');

      const archivoNombre = nombreOriginalLegible(file.originalname);
      const { extension, mime } = identificarDocumento(file.path, archivoNombre);

      const ocupado = await this.prisma.documentoContable.aggregate({
        where: { empresaId },
        _sum: { tamano: true },
      });
      if ((ocupado._sum.tamano ?? 0) + file.size > DOCUMENTOS_CUOTA_BYTES) {
        throw new PayloadTooLargeException(
          'No queda espacio en el centro documental. Vacía la papelera o borra documentos que ya no necesites.',
        );
      }

      const sha256 = await sha256DeArchivo(file.path);
      const repetido = await this.prisma.documentoContable.findFirst({
        where: { empresaId, sha256, eliminadoEn: null },
        select: { titulo: true },
      });
      if (repetido) {
        throw new ConflictException(
          `Ese archivo ya está guardado como «${repetido.titulo}».`,
        );
      }

      const ruta = `${DOCUMENTOS_DIR}/empresa-${empresaId}/${new Date().getUTCFullYear()}/${randomUUID()}${extension}`;
      await this.almacen.guardar(file.path, ruta);
      guardadoEn = ruta;

      return await this.prisma.documentoContable.create({
        data: {
          empresaId,
          tipo: dto.tipo,
          titulo: dto.titulo,
          notas: limpio(dto.notas),
          tercero: limpio(dto.tercero),
          numero: limpio(dto.numero),
          importe: dto.importe ?? null,
          fechaDocumento: fecha(dto.fechaDocumento),
          venceEl: fecha(dto.venceEl),
          etiquetas: normalizarEtiquetas(dto.etiquetas),
          archivoRuta: ruta,
          archivoNombre,
          mimeType: mime,
          tamano: file.size,
          sha256,
          subidoPorId: user.userId,
        },
        select: SELECT_DOCUMENTO,
      });
    } catch (error) {
      /* Nada a medias: ni el temporal de multer ni un archivo en el almacén
         sin su fila en la base. */
      fs.unlink(file.path, () => undefined);
      if (guardadoEn) {
        await this.almacen.borrar(guardadoEn).catch((e) =>
          this.logger.warn(`No se pudo retirar ${guardadoEn} tras un alta fallida: ${e?.message}`),
        );
      }
      throw error;
    }
  }

  async actualizar(id: number, user: AuthenticatedUser, dto: ActualizarDocumentoDto) {
    const doc = await this.propio(id, user);
    if (doc.eliminadoEn) {
      throw new BadRequestException('Recupera el documento de la papelera antes de editarlo.');
    }
    return this.prisma.documentoContable.update({
      where: { id },
      data: {
        ...(dto.titulo !== undefined && { titulo: dto.titulo }),
        ...(dto.tipo !== undefined && { tipo: dto.tipo }),
        ...(dto.notas !== undefined && { notas: limpio(dto.notas) }),
        ...(dto.tercero !== undefined && { tercero: limpio(dto.tercero) }),
        ...(dto.numero !== undefined && { numero: limpio(dto.numero) }),
        ...(dto.importe !== undefined && { importe: dto.importe }),
        ...(dto.fechaDocumento !== undefined && { fechaDocumento: fecha(dto.fechaDocumento) }),
        ...(dto.venceEl !== undefined && { venceEl: fecha(dto.venceEl) }),
        ...(dto.etiquetas !== undefined && { etiquetas: normalizarEtiquetas(dto.etiquetas) }),
      },
      select: SELECT_DOCUMENTO,
    });
  }

  /** A la papelera: no se borra nada, se puede recuperar. */
  async aPapelera(id: number, user: AuthenticatedUser) {
    const doc = await this.propio(id, user);
    if (doc.eliminadoEn) return { id, eliminadoEn: doc.eliminadoEn };
    const actualizado = await this.prisma.documentoContable.update({
      where: { id },
      data: { eliminadoEn: new Date() },
      select: { id: true, eliminadoEn: true },
    });
    return actualizado;
  }

  async restaurar(id: number, user: AuthenticatedUser) {
    const doc = await this.propio(id, user);
    if (!doc.eliminadoEn) {
      return this.prisma.documentoContable.findUnique({ where: { id }, select: SELECT_DOCUMENTO });
    }
    /* Mientras estaba en la papelera pudo subirse otra vez el mismo
       archivo: recuperarlo dejaría dos copias. */
    const repetido = await this.prisma.documentoContable.findFirst({
      where: { empresaId: doc.empresaId, sha256: doc.sha256, eliminadoEn: null },
      select: { titulo: true },
    });
    if (repetido) {
      throw new ConflictException(
        `Ese archivo ya está guardado como «${repetido.titulo}».`,
      );
    }
    return this.prisma.documentoContable.update({
      where: { id },
      data: { eliminadoEn: null },
      select: SELECT_DOCUMENTO,
    });
  }

  /**
   * Borrado sin vuelta atrás. Solo desde la papelera, para que haga falta
   * equivocarse dos veces.
   */
  async eliminarDefinitivo(id: number, user: AuthenticatedUser) {
    const doc = await this.propio(id, user);
    if (!doc.eliminadoEn) {
      throw new BadRequestException('Envía antes el documento a la papelera.');
    }
    /* Primero la fila: si luego falla el borrado del archivo, queda un
       fichero huérfano que nadie puede abrir. Al revés quedaría un
       documento en la lista que ya no se puede descargar. */
    await this.prisma.documentoContable.delete({ where: { id } });
    await this.almacen.borrar(doc.archivoRuta).catch((e) =>
      this.logger.warn(`Archivo huérfano en el almacén (${doc.archivoRuta}): ${e?.message}`),
    );
    return { id, eliminado: true };
  }

  /** El archivo y lo necesario para entregarlo. */
  async archivo(id: number, user: AuthenticatedUser) {
    const doc = await this.propio(id, user);
    const contenido = await this.almacen.leer(doc.archivoRuta);
    if (!contenido) {
      this.logger.error(`Documento ${id}: su archivo no está en el almacén (${doc.archivoRuta}).`);
      throw new NotFoundException('No se encuentra el archivo de este documento. Avisa a soporte.');
    }
    return { contenido, nombre: doc.archivoNombre, mime: doc.mimeType };
  }
}
