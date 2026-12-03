import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ClientState, PaymentStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { calcularNomina } from './nomina.reglas';

const PERIODO_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const ESTADOS_NOMINA = ['PENDIENTE', 'PAGADO', 'FALLIDO'] as const;

export interface ConfigNominaDto {
  salarioBase?: number | null;
  comisionPct?: number;
  departamento?: string | null;
  cargo?: string | null;
  metodoPagoNomina?: string;
  pagasAnuales?: number;
  retencionIrpf?: number;
}

@Injectable()
export class NominaService {
  constructor(private readonly prisma: PrismaService) {}

  /** Profesionales que el usuario administra (todo, su negocio o su sede). */
  private alcance(user: AuthenticatedUser, filtros: { empresaId?: number; sedeId?: number } = {}): Prisma.ProfesionalWhereInput {
    const and: Prisma.ProfesionalWhereInput[] = [];
    if (user.role === Role.SUPER_ADMIN) {
      if (filtros.empresaId) and.push({ sede: { empresaId: filtros.empresaId } });
    } else if (user.role === Role.COMPANY_ADMIN && user.empresaId) {
      and.push({ sede: { empresaId: user.empresaId } });
    } else if (user.role === Role.BRANCH_ADMIN && user.sedeId) {
      and.push({ sedeId: user.sedeId });
    } else {
      throw new ForbiddenException('No tienes acceso a la nómina.');
    }
    if (filtros.sedeId) and.push({ sedeId: filtros.sedeId });
    return { AND: and };
  }

  private validarPeriodo(periodo: string) {
    if (!PERIODO_RE.test(periodo || '')) throw new BadRequestException('El mes debe ir como AAAA-MM.');
  }

  private rangoMes(periodo: string) {
    const [y, m] = periodo.split('-').map(Number);
    return { desde: new Date(Date.UTC(y, m - 1, 1)), hasta: new Date(Date.UTC(y, m, 1)) };
  }

  /** Empleados del alcance con su configuración y el pago del mes (si ya se procesó). */
  async listar(user: AuthenticatedUser, periodo: string, filtros: { empresaId?: number; sedeId?: number } = {}) {
    this.validarPeriodo(periodo);
    const profesionales = await this.prisma.profesional.findMany({
      where: {
        AND: [
          this.alcance(user, filtros),
          { OR: [{ state: ClientState.enabled }, { nominaPagos: { some: { periodo } } }] },
        ],
      },
      orderBy: { nombre: 'asc' },
      include: {
        sede: { select: { id: true, nombre: true, empresaId: true, empresa: { select: { nombre: true, country: { select: { isoCode: true, moneda: true, decimalesMoneda: true } } } } } },
        nominaPagos: { where: { periodo } },
      },
    });
    return {
      periodo,
      empleados: profesionales.map((p) => {
        const pago = p.nominaPagos[0] ?? null;
        return {
          profesionalId: p.id,
          nombre: p.nombre,
          imagen: p.imagen,
          activo: p.state === ClientState.enabled,
          sedeId: p.sedeId,
          sedeNombre: p.sede?.nombre ?? null,
          empresaId: p.sede?.empresaId ?? null,
          empresaNombre: p.sede?.empresa?.nombre ?? null,
          pais: p.sede?.empresa?.country?.isoCode ?? 'ES',
          moneda: p.sede?.empresa?.country?.moneda ?? 'EUR',
          decimales: p.sede?.empresa?.country?.decimalesMoneda ?? 2,
          departamento: p.departamento,
          cargo: p.cargo,
          salarioBase: p.salarioBase,
          comisionPct: p.comisionPct,
          metodoPagoNomina: p.metodoPagoNomina,
          pagasAnuales: p.pagasAnuales,
          retencionIrpf: p.retencionIrpf,
          pago,
        };
      }),
    };
  }

  /** Total neto por mes de los últimos `meses` (incluido `hasta`). */
  async historico(user: AuthenticatedUser, hasta: string, meses = 6, filtros: { empresaId?: number; sedeId?: number } = {}) {
    this.validarPeriodo(hasta);
    const n = Math.min(Math.max(meses, 1), 24);
    const [y, m] = hasta.split('-').map(Number);
    const periodos: string[] = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(y, m - 1 - i, 1));
      periodos.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    }
    const pagos = await this.prisma.nominaPago.findMany({
      where: { periodo: { in: periodos }, profesional: this.alcance(user, filtros) },
      select: { periodo: true, neto: true, estado: true },
    });
    return periodos.map((periodo) => {
      const delMes = pagos.filter((p) => p.periodo === periodo);
      return {
        periodo,
        total: delMes.reduce((s, p) => s + p.neto, 0),
        pagados: delMes.filter((p) => p.estado === 'PAGADO').length,
        empleados: delMes.length,
      };
    });
  }

  /**
   * Procesa la nómina del mes: un pago PENDIENTE por cada empleado activo con
   * salario o comisión configurados que aún no lo tenga. No toca los ya
   * creados (para recalcular uno, se borra y se vuelve a procesar).
   */
  async procesar(
    user: AuthenticatedUser,
    periodo: string,
    filtros: { empresaId?: number; sedeId?: number; profesionalIds?: number[] } = {},
  ) {
    this.validarPeriodo(periodo);
    const { desde, hasta } = this.rangoMes(periodo);
    const profesionales = await this.prisma.profesional.findMany({
      where: {
        AND: [
          this.alcance(user, filtros),
          { state: ClientState.enabled },
          { OR: [{ salarioBase: { gt: 0 } }, { comisionPct: { gt: 0 } }] },
          { nominaPagos: { none: { periodo } } },
          filtros.profesionalIds?.length ? { id: { in: filtros.profesionalIds } } : {},
        ],
      },
      include: { sede: { select: { empresaId: true, empresa: { select: { country: { select: { isoCode: true, moneda: true, decimalesMoneda: true } } } } } } },
    });
    if (!profesionales.length) {
      throw new BadRequestException(
        'No hay empleados por procesar este mes: ya están todos o falta ponerles el salario.',
      );
    }

    /* Ventas cobradas por profesional en el mes (para las comisiones) */
    const conComision = profesionales.filter((p) => p.comisionPct > 0).map((p) => p.id);
    const ventas = new Map<number, number>();
    if (conComision.length) {
      const pagos = await this.prisma.payment.findMany({
        where: {
          status: PaymentStatus.PAID,
          appointment: { profesionalId: { in: conComision }, fecha: { gte: desde, lt: hasta } },
        },
        select: { totalAmount: true, appointment: { select: { profesionalId: true } } },
      });
      for (const p of pagos) {
        const id = p.appointment?.profesionalId;
        if (id) ventas.set(id, (ventas.get(id) ?? 0) + Number(p.totalAmount || 0));
      }
    }

    for (const p of profesionales) {
      const empresaId = p.sede?.empresaId;
      if (!empresaId) continue;
      const pais = p.sede?.empresa?.country?.isoCode ?? 'ES';
      const moneda = p.sede?.empresa?.country?.moneda ?? 'EUR';
      const decimales = p.sede?.empresa?.country?.decimalesMoneda ?? 2;
      const calc = calcularNomina(
        pais,
        periodo,
        { salarioBase: p.salarioBase ?? 0, comisionPct: p.comisionPct, pagasAnuales: p.pagasAnuales, retencionIrpf: p.retencionIrpf },
        ventas.get(p.id) ?? 0,
        decimales,
      );
      for (let intento = 0; intento < 6; intento++) {
        try {
          await this.prisma.$transaction(async (tx) => {
            const n = await tx.nominaPago.count({ where: { empresaId, periodo } });
            await tx.nominaPago.create({
              data: {
                empresaId,
                sedeId: p.sedeId,
                profesionalId: p.id,
                periodo,
                comprobante: `NP-${periodo}-${String(n + 1 + intento).padStart(3, '0')}`,
                pais,
                moneda,
                salarioBase: calc.salarioBase,
                comisiones: calc.comisiones,
                otrosDevengos: calc.otrosDevengos,
                devengado: calc.devengado,
                deducciones: calc.deducciones,
                neto: calc.neto,
                detalle: calc.detalle as unknown as Prisma.InputJsonValue,
                metodo: p.metodoPagoNomina,
                procesadoPor: user.userId,
              },
            });
          });
          break;
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            /* Ya tenía pago este mes (otra sesión): no se duplica */
            const ya = await this.prisma.nominaPago.findUnique({ where: { profesionalId_periodo: { profesionalId: p.id, periodo } } });
            if (ya) break;
            continue;
          }
          throw error;
        }
      }
    }
    return this.listar(user, periodo, filtros);
  }

  private async pagosEnAlcance(user: AuthenticatedUser, ids: number[]) {
    const pagos = await this.prisma.nominaPago.findMany({
      where: { id: { in: ids }, profesional: this.alcance(user) },
      select: { id: true, estado: true },
    });
    if (pagos.length !== new Set(ids).size) throw new ForbiddenException('Alguno de los pagos no es de tu negocio.');
    return pagos;
  }

  /** Marca pagos como PAGADO (el negocio ya transfirió por su banco). */
  async marcarPagados(user: AuthenticatedUser, ids: number[], fechaPago?: string) {
    if (!ids?.length) throw new BadRequestException('Elige al menos un pago.');
    await this.pagosEnAlcance(user, ids);
    const fecha = fechaPago ? new Date(fechaPago) : new Date();
    if (Number.isNaN(fecha.getTime())) throw new BadRequestException('Fecha de pago no válida.');
    const { count } = await this.prisma.nominaPago.updateMany({
      where: { id: { in: ids } },
      data: { estado: 'PAGADO', fechaPago: fecha },
    });
    return { actualizados: count };
  }

  async cambiarEstado(user: AuthenticatedUser, id: number, estado: string) {
    if (!(ESTADOS_NOMINA as readonly string[]).includes(estado)) throw new BadRequestException('Estado no válido.');
    await this.pagosEnAlcance(user, [id]);
    return this.prisma.nominaPago.update({
      where: { id },
      data: { estado, fechaPago: estado === 'PAGADO' ? new Date() : null },
    });
  }

  /** Borra un pago no pagado (para recalcularlo con la configuración nueva). */
  async borrar(user: AuthenticatedUser, id: number) {
    const [pago] = await this.pagosEnAlcance(user, [id]);
    if (pago.estado === 'PAGADO') throw new BadRequestException('Un pago ya hecho no se borra.');
    await this.prisma.nominaPago.delete({ where: { id } });
    return { borrado: true };
  }

  /** Guarda salario, comisión, cargo… de un empleado. */
  async configurar(user: AuthenticatedUser, profesionalId: number, dto: ConfigNominaDto) {
    const prof = await this.prisma.profesional.findFirst({ where: { AND: [{ id: profesionalId }, this.alcance(user)] }, select: { id: true } });
    if (!prof) throw new NotFoundException('El empleado no existe o no es de tu negocio.');
    const data: Prisma.ProfesionalUpdateInput = {};
    if (dto.salarioBase !== undefined) data.salarioBase = dto.salarioBase == null ? null : Math.max(0, Number(dto.salarioBase));
    if (dto.comisionPct !== undefined) data.comisionPct = Math.min(100, Math.max(0, Number(dto.comisionPct)));
    if (dto.departamento !== undefined) data.departamento = dto.departamento?.trim() || null;
    if (dto.cargo !== undefined) data.cargo = dto.cargo?.trim() || null;
    if (dto.metodoPagoNomina !== undefined) {
      if (!['TRANSFERENCIA', 'EFECTIVO'].includes(dto.metodoPagoNomina)) throw new BadRequestException('Método de pago no válido.');
      data.metodoPagoNomina = dto.metodoPagoNomina;
    }
    if (dto.pagasAnuales !== undefined) {
      if (![12, 14].includes(Number(dto.pagasAnuales))) throw new BadRequestException('Las pagas son 12 o 14.');
      data.pagasAnuales = Number(dto.pagasAnuales);
    }
    if (dto.retencionIrpf !== undefined) data.retencionIrpf = Math.min(60, Math.max(0, Number(dto.retencionIrpf)));
    await this.prisma.profesional.update({ where: { id: profesionalId }, data });
    return { ok: true };
  }
}
