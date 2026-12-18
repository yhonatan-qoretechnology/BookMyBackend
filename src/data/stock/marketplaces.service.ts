import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Role } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { cifrar, descifrar } from '../marketing/whatsapp-conexion';
import {
  ActualizarCuentaMarketplaceDto,
  CrearCuentaMarketplaceDto,
} from './dto/cuenta-marketplace.dto';
import {
  CredencialesMarketplace,
  LineaStock,
  MERCADOS_AMAZON,
  MERCADOS_EBAY,
  Plataforma,
  sincronizarCuenta,
  verificarCuenta,
} from './marketplaces';

/** Lo que el panel ve de una cuenta: nunca las credenciales. */
const VISIBLE = {
  id: true,
  plataforma: true,
  alias: true,
  vendedorId: true,
  mercado: true,
  activa: true,
  ultimaSincronizacion: true,
  ultimoResultado: true,
  ultimoOk: true,
  createdAt: true,
} as const;

@Injectable()
export class MarketplacesService {
  private readonly logger = new Logger(MarketplacesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private get secreto(): string {
    const s =
      this.config.get<string>('CREDENTIALS_KEY') ||
      this.config.get<string>('JWT_SECRET_KEY');
    if (!s) throw new Error('Falta CREDENTIALS_KEY (o JWT_SECRET_KEY) para cifrar las credenciales.');
    return s;
  }

  private empresaDe(user: AuthenticatedUser, empresaId?: number): number {
    if (user.role === Role.SUPER_ADMIN) {
      if (!empresaId) throw new BadRequestException('Indica la empresa (empresaId).');
      return empresaId;
    }
    if (!user.empresaId) throw new ForbiddenException('Tu sesión no pertenece a ningún negocio.');
    return user.empresaId;
  }

  private async cuentaDe(id: number, empresaId: number) {
    const c = await this.prisma.cuentaMarketplace.findFirst({ where: { id, empresaId } });
    if (!c) throw new NotFoundException('Esa cuenta no existe.');
    return c;
  }

  private validarMercado(plataforma: string, mercado: string) {
    const ok = plataforma === 'AMAZON' ? !!MERCADOS_AMAZON[mercado] : !!MERCADOS_EBAY[mercado];
    if (!ok) throw new BadRequestException('Ese marketplace no es de esta plataforma.');
  }

  /** Marketplaces que se pueden elegir al conectar una cuenta. */
  mercados() {
    return {
      AMAZON: Object.entries(MERCADOS_AMAZON).map(([id, m]) => ({ id, nombre: m.nombre })),
      EBAY: Object.entries(MERCADOS_EBAY).map(([id, nombre]) => ({ id, nombre })),
    };
  }

  async listar(user: AuthenticatedUser, empresaId?: number) {
    const emp = this.empresaDe(user, empresaId);
    const [cuentas, conSku, sinSku] = await Promise.all([
      this.prisma.cuentaMarketplace.findMany({
        where: { empresaId: emp },
        select: VISIBLE,
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.insumo.count({ where: { empresaId: emp, activo: true, sku: { not: null } } }),
      this.prisma.insumo.count({ where: { empresaId: emp, activo: true, sku: null } }),
    ]);
    return { cuentas, productosConSku: conSku, productosSinSku: sinSku };
  }

  async crear(user: AuthenticatedUser, dto: CrearCuentaMarketplaceDto) {
    const empresaId = this.empresaDe(user, dto.empresaId);
    this.validarMercado(dto.plataforma, dto.mercado);
    const cred: CredencialesMarketplace = {
      clientId: dto.clientId.trim(),
      clientSecret: dto.clientSecret.trim(),
      refreshToken: dto.refreshToken.trim(),
    };
    /* Antes de guardar, se comprueba que de verdad abren la cuenta */
    await this.verificar(dto.plataforma, cred);
    return this.prisma.cuentaMarketplace.create({
      data: {
        empresaId,
        plataforma: dto.plataforma,
        alias: dto.alias.trim(),
        vendedorId: dto.vendedorId.trim(),
        mercado: dto.mercado,
        credenciales: cifrar(cred, this.secreto),
      },
      select: VISIBLE,
    });
  }

  async actualizar(user: AuthenticatedUser, id: number, dto: ActualizarCuentaMarketplaceDto) {
    const empresaId = this.empresaDe(user, dto.empresaId);
    const actual = await this.cuentaDe(id, empresaId);
    if (dto.mercado) this.validarMercado(actual.plataforma, dto.mercado);

    let credenciales: string | undefined;
    if (dto.clientId || dto.clientSecret || dto.refreshToken) {
      const previas = descifrar<CredencialesMarketplace>(actual.credenciales, this.secreto);
      const cred: CredencialesMarketplace = {
        clientId: dto.clientId?.trim() || previas.clientId,
        clientSecret: dto.clientSecret?.trim() || previas.clientSecret,
        refreshToken: dto.refreshToken?.trim() || previas.refreshToken,
      };
      await this.verificar(actual.plataforma as Plataforma, cred);
      credenciales = cifrar(cred, this.secreto);
    }
    return this.prisma.cuentaMarketplace.update({
      where: { id },
      data: {
        ...(dto.alias ? { alias: dto.alias.trim() } : {}),
        ...(dto.vendedorId ? { vendedorId: dto.vendedorId.trim() } : {}),
        ...(dto.mercado ? { mercado: dto.mercado } : {}),
        ...(dto.activa != null ? { activa: dto.activa } : {}),
        ...(credenciales ? { credenciales } : {}),
      },
      select: VISIBLE,
    });
  }

  async borrar(user: AuthenticatedUser, id: number, empresaId?: number) {
    const emp = this.empresaDe(user, empresaId);
    await this.cuentaDe(id, emp);
    await this.prisma.cuentaMarketplace.delete({ where: { id } });
    return { ok: true };
  }

  private async verificar(plataforma: Plataforma, cred: CredencialesMarketplace) {
    try {
      await verificarCuenta(plataforma, cred);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  /**
   * Manda a cada cuenta activa (o solo a una) la cantidad de cada producto
   * con SKU: la suma de lo que hay en todas las sedes.
   */
  async sincronizar(user: AuthenticatedUser, empresaId?: number, cuentaId?: number) {
    const emp = this.empresaDe(user, empresaId);
    const cuentas = await this.prisma.cuentaMarketplace.findMany({
      where: { empresaId: emp, activa: true, ...(cuentaId ? { id: cuentaId } : {}) },
    });
    if (!cuentas.length) {
      throw new BadRequestException('No hay ninguna tienda online conectada y activa.');
    }

    const insumos = await this.prisma.insumo.findMany({
      where: { empresaId: emp, activo: true, sku: { not: null } },
      select: { sku: true, existencias: { select: { stock: true } } },
    });
    const lineas: LineaStock[] = insumos
      .filter((i) => i.sku?.trim())
      .map((i) => ({
        sku: i.sku!.trim(),
        cantidad: Math.max(0, Math.floor(i.existencias.reduce((t, e) => t + e.stock, 0))),
      }));
    if (!lineas.length) {
      throw new BadRequestException(
        'Ningún producto tiene SKU: añádelo en el catálogo para poder sincronizarlo.',
      );
    }

    const resultados: {
      cuentaId: number;
      alias: string;
      ok: boolean;
      enviados: number;
      fallidos: { sku: string; error: string }[];
      error?: string;
    }[] = [];
    for (const c of cuentas) {
      let fila: (typeof resultados)[number];
      try {
        const cred = descifrar<CredencialesMarketplace>(c.credenciales, this.secreto);
        const r = await sincronizarCuenta(c, cred, lineas);
        fila = { cuentaId: c.id, alias: c.alias, ok: r.fallidos.length === 0, ...r };
      } catch (e) {
        fila = {
          cuentaId: c.id,
          alias: c.alias,
          ok: false,
          enviados: 0,
          fallidos: [],
          error: (e as Error).message,
        };
        this.logger.warn(`Sincronización de la cuenta ${c.id} fallida: ${fila.error}`);
      }
      const resumen = fila.error
        ? fila.error
        : `${fila.enviados} de ${lineas.length} productos actualizados` +
          (fila.fallidos.length
            ? `; ${fila.fallidos.length} con error (${fila.fallidos[0].sku}: ${fila.fallidos[0].error})`
            : '');
      await this.prisma.cuentaMarketplace.update({
        where: { id: c.id },
        data: {
          ultimaSincronizacion: new Date(),
          ultimoResultado: resumen.slice(0, 500),
          ultimoOk: fila.ok,
        },
      });
      resultados.push(fila);
    }
    return { productos: lineas.length, resultados };
  }
}
