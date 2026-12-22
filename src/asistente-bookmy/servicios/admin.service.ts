import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { Tarjeta } from '../asistente-bookmy.tipos';
import { AsistenteConfigService } from './config.service';

const inicioDelDiaUtc = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/* ── Control del asistente del negocio (panel del superadmin) ──
   Las formas que añade el asistente del negocio a estas respuestas.
   Espejo en el panel (src/api/types.ts). Todavía no las devuelve
   ningún método: son el contrato para cuando se amplíen. */

/** Uso del asistente del negocio en el periodo: canal NEGOCIO (mensajes) y origen NEGOCIO (acciones). */
export interface ResumenNegocioAdmin {
  conversaciones: number;
  mensajes: number;
  mensajesHoy: number;
  usuarios: number;
  negociosConUso: number;
  reservas: number;
  cancelaciones: number;
  cambios: number;
  altas: number;
  tokens: { entrada: number; salida: number };
  errores: number;
}

/**
 * Lo que suma el resumen (GET admin/resumen). Los campos de siempre no
 * cambian de significado (canal APP), salvo `hoy`, que pasa a contar APP +
 * NEGOCIO (igual que el tope de toda la plataforma), y `serie`, que suma
 * las columnas del negocio.
 */
export interface ResumenAdminConNegocio {
  negocio: ResumenNegocioAdmin;
  /** coste estimado en USD por los tokens guardados; null si el modelo no tiene precio */
  costeEstimado: { app: number | null; negocio: number | null; moneda: 'USD' };
  hoy: { mensajes: number; tope: number };
  serie: Array<{
    dia: string;
    mensajes: number;
    reservas: number;
    mensajesNegocio: number;
    reservasNegocio: number;
  }>;
}

/** Una empresa en «Uso por negocio» (GET admin/negocios y PUT admin/negocios/:empresaId). */
export interface FilaNegocioAdmin {
  empresaId: number;
  nombre: string;
  plan: 'FREE' | 'PRO' | 'PLATINO';
  /** planEfectivo PRO (Pro, prueba o Platino) */
  conPlan: boolean;
  /** el interruptor de este negocio (sin fila = true) */
  activo: boolean;
  /** canal NEGOCIO en el periodo */
  mensajes: number;
  conversaciones: number;
  usuarios: number;
  /** acciones del panel (origen NEGOCIO) en el periodo */
  reservas: number;
  cancelaciones: number;
  cambios: number;
  altas: number;
  /** citas que el asistente de la APP trajo a este negocio */
  reservasDesdeApp: number;
  tokensEntrada: number;
  tokensSalida: number;
  costeEstimadoUsd: number | null;
  /** ISO del último mensaje NEGOCIO; null si nunca lo usó */
  ultimoUso: string | null;
}

/** GET admin/negocios: todas las empresas, las de más mensajes primero y luego por nombre. */
export interface ListaNegociosAdmin {
  filas: FilaNegocioAdmin[];
  total: number;
  pagina: number;
  limite: number;
}

/**
 * Lo que ve el superadmin del asistente: uso, reservas, gasto en
 * tokens y las conversaciones, para ajustar las indicaciones.
 */
@Injectable()
export class AdminAsistenteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AsistenteConfigService,
  ) {}

  async resumen(dias = 7) {
    const periodo = Math.min(Math.max(1, Math.trunc(dias) || 7), 90);
    const desde = new Date(Date.now() - periodo * 86_400_000);
    const hoy = inicioDelDiaUtc();
    const soloApp: Prisma.AsistenteMensajeWhereInput = { conversacion: { is: { canal: 'APP' } } };

    const [
      config,
      conversaciones,
      mensajes,
      mensajesHoy,
      usuarios,
      reservas,
      extras,
      importes,
      tokens,
      errores,
      activados,
      recordatorios,
      serie,
    ] = await Promise.all([
      this.config.obtener(),
      this.prisma.asistenteConversacion.count({ where: { canal: 'APP', createdAt: { gte: desde } } }),
      this.prisma.asistenteMensaje.count({ where: { ...soloApp, rol: 'user', createdAt: { gte: desde } } }),
      this.prisma.asistenteMensaje.count({ where: { ...soloApp, rol: 'user', createdAt: { gte: hoy } } }),
      this.prisma.asistenteConversacion.groupBy({ by: ['userId'], where: { canal: 'APP', updatedAt: { gte: desde } } }),
      this.prisma.asistenteReserva.count({ where: { esExtra: false, createdAt: { gte: desde } } }),
      this.prisma.asistenteReserva.count({ where: { esExtra: true, createdAt: { gte: desde } } }),
      this.prisma.asistenteReserva.groupBy({ by: ['moneda'], where: { createdAt: { gte: desde } }, _sum: { importe: true } }),
      this.prisma.asistenteMensaje.aggregate({
        where: { rol: 'assistant', createdAt: { gte: desde } },
        _sum: { tokensEntrada: true, tokensSalida: true },
      }),
      this.prisma.asistenteMensaje.count({ where: { rol: 'assistant', error: true, createdAt: { gte: desde } } }),
      this.prisma.asistentePreferencia.count({ where: { activo: true } }),
      this.prisma.asistenteReserva.groupBy({ by: ['recordatorioEstado'], where: { createdAt: { gte: desde } }, _count: { _all: true } }),
      this.prisma.$queryRaw<Array<{ dia: Date; mensajes: bigint; reservas: bigint }>>(Prisma.sql`
        SELECT d.dia,
               COALESCE(m.total, 0) AS mensajes,
               COALESCE(r.total, 0) AS reservas
        FROM generate_series(date_trunc('day', ${desde}::timestamp), date_trunc('day', now() AT TIME ZONE 'UTC'), interval '1 day') AS d(dia)
        LEFT JOIN (
          SELECT date_trunc('day', am.created_at) AS dia, count(*) AS total
          FROM asistente_mensajes am
          JOIN asistente_conversaciones ac ON ac.id = am.conversacion_id
          WHERE am.rol = 'user' AND ac.canal = 'APP' AND am.created_at >= ${desde}::timestamp
          GROUP BY 1
        ) m ON m.dia = d.dia
        LEFT JOIN (
          SELECT date_trunc('day', created_at) AS dia, count(*) AS total
          FROM asistente_reservas
          WHERE es_extra = false AND created_at >= ${desde}::timestamp
          GROUP BY 1
        ) r ON r.dia = d.dia
        ORDER BY d.dia`),
    ]);

    const proveedor = this.config.proveedor();
    return {
      periodoDias: periodo,
      conversaciones,
      mensajes,
      usuarios: usuarios.length,
      reservas,
      extras,
      /** reservas por conversación */
      conversion: conversaciones ? Math.round((reservas / conversaciones) * 1000) / 10 : 0,
      importes: importes.map((i) => ({ moneda: i.moneda, total: Math.round((i._sum.importe ?? 0) * 100) / 100 })),
      tokens: { entrada: tokens._sum.tokensEntrada ?? 0, salida: tokens._sum.tokensSalida ?? 0 },
      errores,
      usuariosConAsistenteActivo: activados,
      recordatorios: Object.fromEntries(recordatorios.map((r) => [r.recordatorioEstado, r._count._all])),
      hoy: { mensajes: mensajesHoy, tope: config.topeDiario },
      serie: serie.map((s) => ({ dia: new Date(s.dia).toISOString().slice(0, 10), mensajes: Number(s.mensajes), reservas: Number(s.reservas) })),
      proveedor,
    };
  }

  async conversaciones(params: { pagina?: number; limite?: number; canal?: string; q?: string }) {
    const pagina = Math.max(1, Math.trunc(params.pagina ?? 1) || 1);
    const limite = Math.min(50, Math.max(5, Math.trunc(params.limite ?? 20) || 20));
    const canal = params.canal === 'PRUEBA' || params.canal === 'APP' ? params.canal : undefined;
    const q = params.q?.trim();
    const where: Prisma.AsistenteConversacionWhereInput = {
      ...(canal ? { canal } : {}),
      ...(q
        ? {
            OR: [
              { user: { is: { email: { contains: q, mode: 'insensitive' } } } },
              { user: { is: { UserData: { is: { name: { contains: q, mode: 'insensitive' } } } } } },
              { mensajes: { some: { texto: { contains: q, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const [total, filas] = await Promise.all([
      this.prisma.asistenteConversacion.count({ where }),
      this.prisma.asistenteConversacion.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (pagina - 1) * limite,
        take: limite,
        select: {
          id: true,
          canal: true,
          turnos: true,
          reservas: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { id: true, email: true, UserData: { select: { name: true } } } },
          mensajes: { orderBy: { id: 'desc' }, take: 1, select: { rol: true, texto: true, error: true } },
        },
      }),
    ]);

    return {
      total,
      pagina,
      limite,
      items: filas.map((c) => ({
        id: c.id,
        canal: c.canal,
        turnos: c.turnos,
        reservas: c.reservas,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        usuario: { id: c.user.id, email: c.user.email, nombre: c.user.UserData?.name ?? null },
        ultimo: c.mensajes[0] ? { rol: c.mensajes[0].rol, texto: c.mensajes[0].texto, error: c.mensajes[0].error } : null,
      })),
    };
  }

  async conversacion(id: string) {
    const c = await this.prisma.asistenteConversacion.findUnique({
      where: { id },
      select: {
        id: true,
        canal: true,
        turnos: true,
        reservas: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { id: true, email: true, UserData: { select: { name: true } } } },
        mensajes: {
          orderBy: { id: 'asc' },
          take: 300,
          select: {
            id: true,
            rol: true,
            texto: true,
            tarjetas: true,
            herramientas: true,
            modelo: true,
            tokensEntrada: true,
            tokensSalida: true,
            error: true,
            createdAt: true,
          },
        },
      },
    });
    if (!c) throw new NotFoundException('Conversación no encontrada');
    return {
      ...c,
      usuario: { id: c.user.id, email: c.user.email, nombre: c.user.UserData?.name ?? null },
      user: undefined,
      mensajes: c.mensajes.map((m) => ({ ...m, tarjetas: (m.tarjetas as Tarjeta[] | null) ?? [] })),
    };
  }
}
