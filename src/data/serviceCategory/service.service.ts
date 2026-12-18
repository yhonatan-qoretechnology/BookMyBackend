import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from 'src/prisma/prisma.service';
import { AccessControlService } from '../../auth/services/access-control/access-control.service';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { SftpStorageService } from '../../storage/sftp-storage.service';
import { PaisService } from '../pais/pais.service';
import { CreateServiceDto } from '../serviceCategory/dto/create-service.dto';
import { UpdateServiceDto } from '../serviceCategory/dto/update-service.dto';

@Injectable()
export class ServiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControlService: AccessControlService,
    private readonly sftpStorage: SftpStorageService,
    private readonly paisService: PaisService,
  ) {}

  /**
   * Comprueba los precios contra los limites del pais del negocio y
   * devuelve la moneda con la que hay que guardarlos. Antes el tope era un
   * `@Max(1000)` con mensaje en euros, asi que un corte de pelo colombiano
   * -unos 45.000 COP- se rechazaba siempre, y el panel guardaba "EUR" en
   * cualquier caso: 45.000 pesos quedaban registrados como 45.000 euros.
   */
  private async monedaDelNegocio(
    user: AuthenticatedUser | undefined,
    precios: Array<{ amount?: number }> | undefined,
  ): Promise<string> {
    const pais = await this.paisService.porSesion(user);
    for (const p of precios ?? []) {
      if (typeof p.amount === 'number') {
        this.paisService.validarPrecio(pais, p.amount);
      }
    }
    return pais.moneda;
  }

  // 🖼️ Almacenamiento de imágenes — mismo patrón que SedeService
  // (SFTP si está habilitado, si no disco local en ./uploads/services/:id)
  private async storeServiceImage(
    serviceId: number,
    file: Express.Multer.File,
  ) {
    const ext = path.extname(file.originalname) || '';
    const finalFileName = `${file.filename}${ext}`;
    const relativePath = path
      .join(
        'uploads',
        'bookmy',
        'services',
        serviceId.toString(),
        finalFileName,
      )
      .replace(/\\/g, '/');

    if (this.sftpStorage.isEnabled()) {
      await this.sftpStorage.uploadLocalFile({
        localPath: file.path,
        remoteRelativePath: relativePath,
        deleteLocalAfter: true,
      });
      return relativePath;
    }

    return this.moveServiceFileToFinalPath(serviceId, file);
  }

  private moveServiceFileToFinalPath(
    serviceId: number,
    file: Express.Multer.File,
  ) {
    const uploadDirAbs = path.join(
      process.cwd(),
      'uploads',
      'services',
      serviceId.toString(),
    );
    if (!fs.existsSync(uploadDirAbs)) {
      fs.mkdirSync(uploadDirAbs, { recursive: true });
    }

    const ext = path.extname(file.originalname) || '';
    const finalFileName = `${file.filename}${ext}`;
    const finalAbsPath = path.join(uploadDirAbs, finalFileName);

    const tempAbsPath = path.isAbsolute(file.path)
      ? file.path
      : path.join(process.cwd(), file.path);

    if (tempAbsPath !== finalAbsPath) {
      fs.renameSync(tempAbsPath, finalAbsPath);
    }

    return path
      .join('uploads', 'services', serviceId.toString(), finalFileName)
      .replace(/\\/g, '/');
  }

  private safeDeleteServiceFile(filePath: string) {
    const absPath = path.isAbsolute(filePath)
      ? filePath
      : path.join(process.cwd(), filePath);
    if (fs.existsSync(absPath)) {
      try {
        fs.unlinkSync(absPath);
      } catch (error) {
        console.error(
          `Error al eliminar archivo de servicio: ${absPath}`,
          error,
        );
      }
    }
  }

  // 🔒 A diferencia de sede/categoría, un servicio no tiene empresaId
  // propio — pero SÍ sedes (y las sedes sí pertenecen a una empresa).
  // Acotamos "duplicado" a: misma categoría + comparte al menos una
  // sede + mismo nombre (por idioma). Así dos empresas distintas
  // pueden tener cada una su propio "Corte de pelo" en "Peluquería"
  // sin chocar entre sí — solo se bloquea el duplicado dentro del
  // mismo negocio, que es el caso real que generaba el bug del doble
  // clic (ver SedeService.findDuplicateSedeName, mismo patrón).
  private async findDuplicateServiceName(
    categoryId: number,
    sedeIds: number[],
    translations: { language: string; name?: string }[],
    excludeId?: number,
  ) {
    if (sedeIds.length === 0) return null;
    for (const t of translations) {
      if (!t.name?.trim()) continue;
      const duplicado = await this.prisma.service.findFirst({
        where: {
          categoryId,
          sedes: { some: { id: { in: sedeIds } } },
          translations: {
            some: {
              language: t.language,
              name: { equals: t.name.trim(), mode: 'insensitive' },
            },
          },
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      });
      if (duplicado) return { name: t.name.trim() };
    }
    return null;
  }

  private async safeDeleteRemoteOrLocal(filePath: string) {
    if (!filePath) return;
    if (this.sftpStorage.isEnabled()) {
      try {
        const normalized = filePath.trim();
        if (/^https?:\/\//i.test(normalized)) {
          await this.sftpStorage.deleteByPublicUrl(normalized);
          return;
        }

        const relative = normalized.replace(/^\/+/, '');
        await this.sftpStorage.deleteByRelativePath(relative);
        return;
      } catch (error) {
        console.error(
          `Error al eliminar archivo remoto de servicio: ${filePath}`,
          error,
        );
      }
    }
    this.safeDeleteServiceFile(filePath);
  }

  // 🟢 Crear servicio con traducciones, precios, sedes e imágenes opcionales
  async create(
    dto: CreateServiceDto,
    user?: AuthenticatedUser,
    files?: Express.Multer.File[],
  ) {
    const sedeIds = dto.sedeIds ? [...dto.sedeIds] : [];
    const moneda = await this.monedaDelNegocio(user, dto.prices);

    if (user?.role === Role.BRANCH_ADMIN) {
      if (!user.sedeId) {
        throw new ForbiddenException(
          'El administrador de sede no tiene una sede asociada.',
        );
      }
      if (sedeIds.length === 0) {
        sedeIds.push(user.sedeId);
      }
      const invalid = sedeIds.some((id) => id !== user.sedeId);
      if (invalid) {
        throw new ForbiddenException(
          'Solo puede asociar el servicio a su propia sede.',
        );
      }
    }

    if (user?.role === Role.COMPANY_ADMIN) {
      if (!user.empresaId) {
        throw new ForbiddenException(
          'El administrador de empresa no tiene empresa asociada.',
        );
      }
      const propias = await this.prisma.sede.findMany({
        where: { empresaId: user.empresaId },
        select: { id: true },
      });
      const idsPropias = new Set(propias.map((sede) => sede.id));
      if (sedeIds.length === 0) {
        /* El panel no manda sedes al dar de alta un servicio, asi que el
           dueno del negocio recibia siempre un 403 al pulsar "Nuevo
           servicio". Se aplica el mismo criterio que con BRANCH_ADMIN:
           sin eleccion explicita, el servicio se ofrece en todas sus
           sedes, que es lo unico que puede querer decir. */
        if (idsPropias.size === 0) {
          throw new BadRequestException(
            'Cree una sede antes de dar de alta servicios.',
          );
        }
        sedeIds.push(...idsPropias);
      } else if (sedeIds.some((id) => !idsPropias.has(id))) {
        throw new ForbiddenException(
          'Solo puede asociar el servicio a sedes de su empresa.',
        );
      }
    }

    const duplicado = await this.findDuplicateServiceName(
      dto.categoryId,
      sedeIds,
      dto.translations,
    );
    if (duplicado) {
      throw new BadRequestException(
        `Ya existe un servicio llamado "${duplicado.name}" en esta categoría para esa sede.`,
      );
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        // Verificar categoría
        const category = await tx.category.findUnique({
          where: { id: dto.categoryId },
        });
        if (!category) {
          throw new NotFoundException('La categoría especificada no existe');
        }

      // Verificar sedes (si se envían)
      let sedeConnect:
        | Prisma.SedeCreateNestedManyWithoutServiceInput
        | undefined;
      if (sedeIds.length) {
        const sedes = await tx.sede.findMany({
          where: { id: { in: sedeIds } },
          select: { id: true, empresaId: true },
        });
        if (sedes.length !== sedeIds.length) {
          throw new NotFoundException('Una o más sedes no existen');
        }

        if (user?.role === Role.COMPANY_ADMIN) {
          const invalid = sedes.some(
            (sede) => sede.empresaId !== user.empresaId,
          );
          if (invalid) {
            throw new ForbiddenException(
              'No puede asociar sedes que no pertenezcan a su empresa.',
            );
          }
        }

        if (user?.role === Role.BRANCH_ADMIN) {
          const invalid = sedes.some((sede) => sede.id !== user.sedeId);
          if (invalid) {
            throw new ForbiddenException(
              'No puede asociar sedes distintas a la suya.',
            );
          }
        }

        sedeConnect = {
          connect: sedeIds.map((id) => ({ id })),
        };
      }

      // Crear el servicio base
      const service = await tx.service.create({
        data: {
          categoryId: dto.categoryId,
          sedes: sedeConnect,
        },
      });

      // Crear traducciones
      await tx.serviceTranslation.createMany({
        data: dto.translations.map((t) => ({
          serviceId: service.id,
          language: t.language as string,
          name: t.name!,
          description: t.description ?? '',
        })),
      });

      // Crear precios, en la moneda del pais del negocio
      await tx.price.createMany({
        data: dto.prices.map((p) => ({
          serviceId: service.id,
          amount: p.amount!,
          duration: p.duration!,
          currency: p.currency || moneda,
        })),
      });

        // Retornar el servicio completo con sus relaciones
        return tx.service.findUnique({
          where: { id: service.id },
          include: {
            translations: true,
            prices: true,
            sedes: true,
          },
        });
      });

      if (!files || files.length === 0 || !created) {
        return created;
      }

      // Subir imágenes fuera de la transacción (igual que SedeService.create)
      const imagenesUrls = await Promise.all(
        files.map((file) => this.storeServiceImage(created.id, file)),
      );

      return await this.prisma.service.update({
        where: { id: created.id },
        data: { imagenes: imagenesUrls },
        include: {
          translations: true,
          prices: true,
          sedes: true,
        },
      });
    } catch (error) {
      if (files && files.length > 0) {
        await Promise.all(
          files.map((file) => this.safeDeleteRemoteOrLocal(file.path)),
        );
      }
      throw error;
    }
  }

  // 🟡 Actualizar servicio
  async update(
    id: number,
    dto: UpdateServiceDto,
    user?: AuthenticatedUser,
    files?: Express.Multer.File[],
  ) {
    await this.accessControlService.ensureServiceAccessForUser(id, user);
    const existing = await this.findOne(id);
    if (!existing) {
      throw new NotFoundException('El servicio no existe');
    }
    const moneda = await this.monedaDelNegocio(user, dto.prices);

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        let sedeIds = dto.sedeIds ? [...dto.sedeIds] : undefined;

      if (sedeIds) {
        if (user?.role === Role.BRANCH_ADMIN) {
          if (!user.sedeId) {
            throw new ForbiddenException(
              'El administrador de sede no tiene una sede asociada.',
            );
          }
          const invalid = sedeIds.some((sedeId) => sedeId !== user.sedeId);
          if (invalid) {
            throw new ForbiddenException(
              'No puede asociar sedes distintas a la suya.',
            );
          }
          sedeIds = [user.sedeId];
        }

        if (user?.role === Role.COMPANY_ADMIN) {
          if (!user.empresaId) {
            throw new ForbiddenException(
              'El administrador de empresa no tiene empresa asociada.',
            );
          }
        }
      }

      // Mismo chequeo que en create(), pero dentro de la transacción
      // (acá sedeIds recién termina de resolverse según el rol) y
      // usando la categoría/sedes actuales como fallback si el
      // request no las manda (no se están cambiando).
      if (dto.translations) {
        const categoriaEfectiva = dto.categoryId ?? existing.categoryId;
        const sedeIdsEfectivos =
          sedeIds ?? existing.sedes.map((s) => s.id);
        for (const t of dto.translations) {
          if (!t.name?.trim() || sedeIdsEfectivos.length === 0) continue;
          const duplicado = await tx.service.findFirst({
            where: {
              categoryId: categoriaEfectiva,
              sedes: { some: { id: { in: sedeIdsEfectivos } } },
              translations: {
                some: {
                  language: t.language,
                  name: { equals: t.name.trim(), mode: 'insensitive' },
                },
              },
              id: { not: id },
            },
          });
          if (duplicado) {
            throw new BadRequestException(
              `Ya existe un servicio llamado "${t.name.trim()}" en esta categoría para esa sede.`,
            );
          }
        }
      }

      // Actualizar traducciones si se envían
      if (dto.translations) {
        await tx.serviceTranslation.deleteMany({ where: { serviceId: id } });
        await tx.serviceTranslation.createMany({
          data: dto.translations.map((t) => ({
            serviceId: id,
            language: t.language as string,
            name: t.name!,
            description: t.description ?? '',
          })),
        });
      }

      // Actualizar precios si se envían
      if (dto.prices) {
        await tx.price.deleteMany({ where: { serviceId: id } });
        await tx.price.createMany({
          data: dto.prices.map((p) => ({
            serviceId: id,
            amount: p.amount!,
            duration: p.duration!,
            currency: p.currency || moneda,
          })),
        });
      }

      // Actualizar relación con sedes
      let sedeConnect:
        | Prisma.SedeUpdateManyWithoutServiceNestedInput
        | undefined;
      if (sedeIds) {
        const sedes = await tx.sede.findMany({
          where: { id: { in: sedeIds } },
          select: { id: true, empresaId: true },
        });

        if (sedes.length !== sedeIds.length) {
          throw new NotFoundException('Una o más sedes no existen');
        }

        if (user?.role === Role.COMPANY_ADMIN) {
          const invalid = sedes.some(
            (sede) => sede.empresaId !== user.empresaId,
          );
          if (invalid) {
            throw new ForbiddenException(
              'No puede asociar sedes que no pertenezcan a su empresa.',
            );
          }
        }

        if (user?.role === Role.BRANCH_ADMIN) {
          const invalid = sedes.some((sede) => sede.id !== user.sedeId);
          if (invalid) {
            throw new ForbiddenException(
              'No puede asociar sedes distintas a la suya.',
            );
          }
        }

        sedeConnect = {
          set: sedeIds.map((id) => ({ id })), // reemplaza todas las sedes previas
        };
      }

        // Actualizar datos del servicio
        return tx.service.update({
          where: { id },
          data: {
            categoryId: dto.categoryId ?? existing.categoryId,
            ...(sedeConnect && { sedes: sedeConnect }),
          },
          include: {
            translations: true,
            prices: true,
            sedes: true,
          },
        });
      });

      if (!files || files.length === 0) {
        return updated;
      }

      // Las imágenes nuevas se agregan a la galería existente (igual que
      // SedeService.addImagesToGaleria) — no reemplazan las que ya había.
      const nuevasImagenes = await Promise.all(
        files.map((file) => this.storeServiceImage(id, file)),
      );

      return await this.prisma.service.update({
        where: { id },
        data: { imagenes: { push: nuevasImagenes } },
        include: {
          translations: true,
          prices: true,
          sedes: true,
        },
      });
    } catch (error) {
      if (files && files.length > 0) {
        await Promise.all(
          files.map((file) => this.safeDeleteRemoteOrLocal(file.path)),
        );
      }
      throw error;
    }
  }

  // 🟠 Obtener un servicio por ID
  /** Para rutas que no pasan por update(): imágenes del servicio. */
  async verificarGestion(id: number, user?: AuthenticatedUser) {
    await this.accessControlService.ensureServiceAccessForUser(id, user);
  }

  async findOne(id: number, language: string = 'es', user?: AuthenticatedUser) {
    /* Panel: un negocio no ve el detalle de los servicios de otros */
    const alcance = this.alcanceDeServicios(user);
    if (alcance && !(await this.prisma.service.count({ where: { id, ...alcance } }))) {
      throw new NotFoundException('Servicio no encontrado.');
    }
    const service = await this.prisma.service.findUnique({
      where: { id },
      include: {
        translations: {
          where: { language },
          take: 1,
        },
        prices: true,
        sedes: true,
        category: {
          include: { translations: { where: { language }, take: 1 } },
        },
      },
    });

    if (!service) {
      throw new NotFoundException('Servicio no encontrado');
    }

    return service;
  }

  /**
   * Alcance del catalogo segun quien pregunta.
   *
   * Sin esto, `GET /services` devolvia la plataforma entera: el panel de un
   * negocio listaba los servicios de todos los demas. SUPER_ADMIN y los
   * clientes de la app siguen viendo el catalogo completo (la app ademas no
   * usa esta ruta: va por /by-sede y /category).
   */
  private alcanceDeServicios(
    user?: AuthenticatedUser,
  ): Prisma.ServiceWhereInput | undefined {
    if (!user) return undefined;
    if (user.role === Role.COMPANY_ADMIN && user.empresaId) {
      return { sedes: { some: { empresaId: user.empresaId } } };
    }
    if (
      (user.role === Role.BRANCH_ADMIN || user.role === Role.EMPLOYEE) &&
      user.sedeId
    ) {
      return { sedes: { some: { id: user.sedeId } } };
    }
    return undefined;
  }

  // 🔵 Listar todos los servicios (con traducción según idioma)
  async findAll(language: string = 'es', user?: AuthenticatedUser) {
    const services = await this.prisma.service.findMany({
      /* «Otro servicio» (interno) no es del catálogo */
      where: { ...this.alcanceDeServicios(user), interno: false },
      include: {
        translations: {
          where: { language },
          take: 1,
        },
        prices: true,
        sedes: true,
        /* La categoría se pedía pero luego no se devolvía, así que el
           panel mostraba todos los servicios como "Sin categoría".
           Hace falta incluir también su traducción: `category: true`
           trae la fila pero no el nombre, que vive en category_translation. */
        category: {
          include: { translations: { where: { language }, take: 1 } },
        },
      },
    });

    return services.map((service) => ({
      id: service.id,
      name: service.translations[0]?.name ?? 'Sin traducción',
      description: service.translations[0]?.description ?? '',
      prices: service.prices,
      sedes: service.sedes,
      imagenes: service.imagenes,
      categoryId: service.categoryId,
      category: service.category
        ? {
            id: service.category.id,
            name: service.category.translations[0]?.name ?? null,
            image: service.category.image,
          }
        : null,
    }));
  }

  // 🔴 Eliminar servicio y dependencias (incluye imágenes en disco/SFTP)
  async remove(id: number, user?: AuthenticatedUser) {
    await this.accessControlService.ensureServiceAccessForUser(id, user);
    const existing = await this.findOne(id);

    if (Array.isArray(existing.imagenes) && existing.imagenes.length) {
      await Promise.all(
        existing.imagenes.map((img) => this.safeDeleteRemoteOrLocal(img)),
      );
    }

    if (!this.sftpStorage.isEnabled()) {
      const serviceDir = path.join('./uploads/services', id.toString());
      if (fs.existsSync(serviceDir)) {
        fs.rmSync(serviceDir, { recursive: true, force: true });
      }
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.serviceTranslation.deleteMany({ where: { serviceId: id } });
      await tx.price.deleteMany({ where: { serviceId: id } });
      return tx.service.delete({ where: { id } });
    });
  }

  // 🔹 Listar servicios por categoría con idioma filtrado
  async findByCategory(categoryId: number, language: string = 'es', user?: AuthenticatedUser) {
    const services = await this.prisma.service.findMany({
      /* Clientes de la app: todos. Panel: solo los de su empresa o sede */
      where: { categoryId, interno: false, ...this.alcanceDeServicios(user) },
      include: {
        translations: {
          where: { language },
          select: {
            id: true,
            name: true,
            description: true,
            language: true,
          },
        },
        prices: {
          select: {
            id: true,
            serviceId: true,
            amount: true,
            duration: true,
            currency: true,
          },
        },
        serviceSedeProfesional: {
          include: {
            sede: {
              select: {
                id: true,
                nombre: true,
                direccion: true,
                telefono: true,
                latitud: true,
                longitud: true,
                provincia: true,
                horario: true,
                diasCerrado: true,
                imagenes: true,
                createdAt: true,
                updatedAt: true,
              },
            },
            profesional: {
              select: {
                id: true,
                nombre: true,
                biografia: true,
                imagen: true,
                phone: true,
                state: true,
                createdAt: true,
                updatedAt: true,
              },
            },
          },
        },
      },
      orderBy: { id: 'asc' },
    });

    if (!services || services.length === 0) {
      throw new NotFoundException(
        `No se encontraron servicios para la categoría ID ${categoryId}`,
      );
    }

    // 🔹 Transformamos para agrupar sedes (sin duplicar servicios)
    return services.map((service) => ({
      id: service.id,
      name: service.translations[0]?.name || 'Sin traducción',
      description: service.translations[0]?.description || '',
      prices: service.prices,
      imagenes: service.imagenes,
      sedes: service.serviceSedeProfesional.map((ssp) => ssp.sede),
      profesionales: service.serviceSedeProfesional
        .map((ssp) => ssp.profesional)
        .filter(Boolean), // elimina nulls
    }));
  }

  // 🔹 Obtener todos los servicios de una sede específica
  async findBySede(sedeId: number, language: string = 'es', user?: AuthenticatedUser) {
    // 1️⃣ Buscar todos los servicios relacionados a la sede
    //    (en el panel, una sede de otra empresa sale vacía)
    const services = await this.prisma.service.findMany({
      where: {
        ...this.alcanceDeServicios(user),
        serviceSedeProfesional: {
          some: { sedeId },
        },
      },
      include: {
        translations: {
          where: { language },
          select: {
            id: true,
            name: true,
            description: true,
            language: true,
          },
        },
        prices: {
          select: {
            id: true,
            amount: true,
            duration: true,
            currency: true,
          },
        },
        category: {
          include: {
            translations: {
              where: { language },
              select: { name: true, description: true },
            },
          },
        },
        serviceSedeProfesional: {
          where: { sedeId },
          include: {
            profesional: {
              select: {
                id: true,
                nombre: true,
                biografia: true,
                imagen: true,
                phone: true,
                state: true,
              },
            },
            sede: {
              select: {
                id: true,
                nombre: true,
                direccion: true,
                telefono: true,
                latitud: true,
                longitud: true,
                provincia: true,
                imagenes: true,
              },
            },
          },
        },
      },
    });

    if (!services || services.length === 0) {
      throw new NotFoundException(
        `No se encontraron servicios para la sede ID ${sedeId}`,
      );
    }

    // 2️⃣ Agrupar la información final
    return services.map((service) => ({
      id: service.id,
      name: service.translations[0]?.name ?? 'Sin traducción',
      description: service.translations[0]?.description ?? '',
      category: service.category?.translations?.[0]?.name ?? 'Sin categoría',
      prices: service.prices,
      imagenes: service.imagenes,
      profesionales: service.serviceSedeProfesional
        .map((ssp) => ssp.profesional)
        .filter(Boolean),
      sede: service.serviceSedeProfesional[0]?.sede,
    }));
  }

  // 🖼️ Añadir una sola imagen a un servicio existente
  async addImageToService(id: number, file: Express.Multer.File) {
    const service = await this.prisma.service.findUnique({ where: { id } });
    if (!service) {
      this.safeDeleteServiceFile(file.path);
      throw new NotFoundException(`Servicio con ID ${id} no encontrado.`);
    }

    const finalPublicPath = await this.storeServiceImage(id, file);

    return this.prisma.service.update({
      where: { id },
      data: {
        imagenes: {
          push: finalPublicPath,
        },
      },
    });
  }

  // 🖼️ Añadir múltiples imágenes (galería) a un servicio existente
  async addImagesToService(id: number, files: Express.Multer.File[]) {
    const service = await this.prisma.service.findUnique({ where: { id } });
    if (!service) {
      files.forEach((f) => this.safeDeleteServiceFile(f.path));
      throw new NotFoundException(`Servicio con ID ${id} no encontrado.`);
    }

    const newImagePaths = await Promise.all(
      files.map((file) => this.storeServiceImage(id, file)),
    );

    return this.prisma.service.update({
      where: { id },
      data: {
        imagenes: {
          push: newImagePaths,
        },
      },
    });
  }

  // 🖼️ Eliminar imágenes específicas de un servicio (BD y almacenamiento)
  async removeImagesFromService(id: number, imagenesParaEliminar: string[]) {
    const service = await this.prisma.service.findUnique({ where: { id } });
    if (!service) {
      throw new NotFoundException(`Servicio con ID ${id} no encontrado.`);
    }

    const imagenesActuales = service.imagenes || [];
    const nuevasImagenes = imagenesActuales.filter(
      (img) => !imagenesParaEliminar.includes(img),
    );

    await Promise.all(
      imagenesParaEliminar
        .filter((imgPath) => imagenesActuales.includes(imgPath))
        .map((imgPath) => this.safeDeleteRemoteOrLocal(imgPath)),
    );

    return this.prisma.service.update({
      where: { id },
      data: {
        imagenes: nuevasImagenes,
      },
    });
  }

  // 🖼️ Reemplazar una imagen específica de un servicio por índice
  async replaceImageByIndex(
    id: number,
    index: number,
    file: Express.Multer.File,
  ) {
    const service = await this.prisma.service.findUnique({ where: { id } });
    if (!service) {
      throw new NotFoundException(`Servicio con ID ${id} no encontrado.`);
    }

    const imagenesActuales = service.imagenes || [];

    if (index < 0 || index >= imagenesActuales.length) {
      throw new BadRequestException(
        `Índice ${index} inválido. El servicio tiene ${imagenesActuales.length} imágenes.`,
      );
    }

    const imagenAntigua = imagenesActuales[index];
    await this.safeDeleteRemoteOrLocal(imagenAntigua);

    const nuevaImagen = await this.storeServiceImage(id, file);

    const nuevasImagenes = [...imagenesActuales];
    nuevasImagenes[index] = nuevaImagen;

    return this.prisma.service.update({
      where: { id },
      data: {
        imagenes: nuevasImagenes,
      },
    });
  }
}
