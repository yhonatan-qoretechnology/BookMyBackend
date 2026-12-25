import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CANAL_NEGOCIO, CANALES_DE_LA_PLATAFORMA } from '../negocio/asistente-negocio.service';
import { TarjetaNegocio } from '../negocio/asistente-negocio.tipos';
import { AsistenteConfigService, ProveedorConfigurado } from './config.service';

const inicioDelDiaUtc = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** El canal de la app del cliente. */
export const CANAL_APP = 'APP';

/**
 * Los canales del filtro de conversaciones. PRUEBA son las del superadmin
 * de antes: ya no se crean y se ven hasta que caducan.
 */
export const CANALES_ADMIN = [CANAL_APP, CANAL_NEGOCIO, 'PRUEBA'] as const;

/** asistente_reservas.origen: el asistente de la app o el del panel. */
export const ORIGEN_APP = 'APP';
export const ORIGEN_NEGOCIO = 'NEGOCIO';

/** asistente_reservas.tipo. Las filas de la app son siempre RESERVA. */
export const TIPO_RESERVA = 'RESERVA';
export const TIPO_CANCELACION = 'CANCELACION';
export const TIPO_CAMBIO = 'CAMBIO';
export const TIPO_ALTA_CLIENTE = 'ALTA_CLIENTE';

/** El mayor id que cabe en un INTEGER de Postgres. */
const ID_MAXIMO = 2_147_483_647;

/** Un id de la base de datos: entero de 1 a 2.147.483.647. */
export const esIdValido = (id: unknown): id is number => typeof id === 'number' && Number.isInteger(id) && id >= 1 && id <= ID_MAXIMO;

/* ── Gasto de IA (estimado) ──────────────────────────────────── */

/**
 * Precio en USD por millón de tokens de cada modelo (entrada / salida),
 * el de la lista de precios de OpenAI. Un modelo que no está aquí no
 * tiene estimación (null). Para añadir uno, una línea más.
 */
export const PRECIOS_USD_POR_MILLON: Readonly<Record<string, { entrada: number; salida: number }>> = {
  'gpt-4o-mini': { entrada: 0.15, salida: 0.6 },
  'gpt-4.1-mini': { entrada: 0.4, salida: 1.6 },
  /* gpt-4o-mini y gpt-4.1-mini se apagan el 14/01/2027; OpenAI propone gpt-6-luna. */
  'gpt-6-luna': { entrada: 0.1, salida: 0.5 },
  'gpt-5.4-mini': { entrada: 0.75, salida: 4.5 },
  'gpt-5.4-nano': { entrada: 0.2, salida: 1.25 },
};

/**
 * El precio del modelo que se guardó en un mensaje. OpenAI devuelve el
 * nombre con la fecha de la versión («gpt-4o-mini-2024-07-18»): vale el
 * nombre tal cual o con esa fecha detrás. null si no está en la tabla.
 */
export function precioDelModelo(modelo: string | null | undefined): { entrada: number; salida: number } | null {
  const nombre = modelo?.trim().toLowerCase().replace(/-\d{4}-\d{2}-\d{2}$/, '');
  return nombre && Object.prototype.hasOwnProperty.call(PRECIOS_USD_POR_MILLON, nombre) ? PRECIOS_USD_POR_MILLON[nombre] : null;
}

/** Tokens guardados de un modelo (null = mensajes sin modelo). */
export interface TokensDeModelo {
  modelo: string | null;
  entrada: number;
  salida: number;
}

/** Tokens del resultado de un groupBy por modelo. */
export function tokensPorModelo(grupos: Array<{ modelo: string | null; _sum: { tokensEntrada: number | null; tokensSalida: number | null } }>): TokensDeModelo[] {
  return grupos.map((g) => ({ modelo: g.modelo, entrada: g._sum.tokensEntrada ?? 0, salida: g._sum.tokensSalida ?? 0 }));
}

/** La suma de los tokens de todos los modelos. */
export function sumaDeTokens(grupos: TokensDeModelo[]): { entrada: number; salida: number } {
  return grupos.reduce((t, g) => ({ entrada: t.entrada + g.entrada, salida: t.salida + g.salida }), { entrada: 0, salida: 0 });
}

/**
 * Coste ESTIMADO en USD de unos tokens, con el precio de cada modelo y
 * redondeado a 4 decimales. null si algún modelo con tokens no tiene
 * precio: una parte sin precio haría el total engañoso. Sin tokens, 0.
 */
export function costeEstimadoUsd(grupos: TokensDeModelo[]): number | null {
  let total = 0;
  for (const g of grupos) {
    if (!g.entrada && !g.salida) continue;
    const precio = precioDelModelo(g.modelo);
    if (!precio) return null;
    total += (g.entrada * precio.entrada + g.salida * precio.salida) / 1_000_000;
  }
  return Math.round(total * 10_000) / 10_000;
}

/** Las acciones del panel por tipo (de un groupBy de asistente_reservas por tipo). */
export function accionesPorTipo(grupos: Array<{ tipo: string; _count: { _all: number } }>) {
  const de = (tipo: string) => grupos.filter((g) => g.tipo === tipo).reduce((n, g) => n + g._count._all, 0);
  return { reservas: de(TIPO_RESERVA), cancelaciones: de(TIPO_CANCELACION), cambios: de(TIPO_CAMBIO), altas: de(TIPO_ALTA_CLIENTE) };
}

/* ── Formas de las respuestas (espejo en el panel: src/api/types.ts) ── */

/** Uso del asistente del negocio en el periodo: canal NEGOCIO (mensajes) y origen NEGOCIO (acciones). */
export interface ResumenNegocioAdmin {
  /** conversaciones del panel empezadas en el periodo */
  conversaciones: number;
  /** mensajes de los usuarios del panel en el periodo */
  mensajes: number;
  /** los de hoy (día UTC), contados como el tope: sin los Confirmar repetidos */
  mensajesHoy: number;
  /** personas del panel que escribieron en el periodo */
  usuarios: number;
  /** negocios con algún mensaje en el periodo */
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

/** GET admin/resumen completo: los campos de siempre (canal APP) y los del negocio. */
export interface ResumenAdmin extends ResumenAdminConNegocio {
  periodoDias: number;
  conversaciones: number;
  mensajes: number;
  usuarios: number;
  reservas: number;
  extras: number;
  /** reservas por conversación, en % con un decimal */
  conversion: number;
  importes: Array<{ moneda: string; total: number }>;
  tokens: { entrada: number; salida: number };
  errores: number;
  /** usuarios que lo activaron en su app */
  usuariosConAsistenteActivo: number;
  recordatorios: Record<string, number>;
  proveedor: ProveedorConfigurado;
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
 * tokens y las conversaciones, para ajustar las indicaciones. El uso por
 * negocio y su interruptor están en AdminNegociosAsistenteService.
 */
@Injectable()
export class AdminAsistenteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AsistenteConfigService,
  ) {}

  /**
   * Los campos de siempre cuentan solo la app (canal APP; reservas de
   * origen APP). `negocio` y las columnas `…Negocio` de la serie, el panel
   * de los negocios. `hoy` suma los dos, como el tope de la plataforma.
   */
  async resumen(dias = 7): Promise<ResumenAdmin> {
    const periodo = Math.min(Math.max(1, Math.trunc(dias) || 7), 90);
    const desde = new Date(Date.now() - periodo * 86_400_000);
    const soloApp: Prisma.AsistenteMensajeWhereInput = { conversacion: { is: { canal: CANAL_APP } } };
    const soloNegocio: Prisma.AsistenteMensajeWhereInput = { conversacion: { is: { canal: CANAL_NEGOCIO } } };
    /* Las reservas que trajo el asistente de la app (las acciones del panel van aparte). */
    const deLaApp: Prisma.AsistenteReservaWhereInput = { origen: ORIGEN_APP, tipo: TIPO_RESERVA, createdAt: { gte: desde } };
    /* Las conversaciones del panel con algún mensaje del usuario en el periodo. */
    const conUsoDelPanel: Prisma.AsistenteConversacionWhereInput = {
      canal: CANAL_NEGOCIO,
      mensajes: { some: { rol: 'user', createdAt: { gte: desde } } },
    };
    /* Hoy (día UTC), contado como los topes: no cuentan los Confirmar
       repetidos (los únicos mensajes del usuario con herramientas). */
    const cuentanHoy: Prisma.AsistenteMensajeWhereInput = {
      rol: 'user',
      createdAt: { gte: inicioDelDiaUtc() },
      herramientas: { equals: Prisma.DbNull },
    };

    const [
      config,
      conversaciones,
      mensajes,
      usuarios,
      reservas,
      extras,
      importes,
      tokensApp,
      errores,
      activados,
      recordatorios,
      serie,
      hoyEnLaPlataforma,
      conversacionesNegocio,
      mensajesNegocio,
      mensajesNegocioHoy,
      usuariosNegocio,
      negociosConUso,
      accionesNegocio,
      tokensNegocio,
      erroresNegocio,
    ] = await Promise.all([
      this.config.obtener(),
      this.prisma.asistenteConversacion.count({ where: { canal: CANAL_APP, createdAt: { gte: desde } } }),
      this.prisma.asistenteMensaje.count({ where: { ...soloApp, rol: 'user', createdAt: { gte: desde } } }),
      this.prisma.asistenteConversacion.groupBy({ by: ['userId'], where: { canal: CANAL_APP, updatedAt: { gte: desde } } }),
      this.prisma.asistenteReserva.count({ where: { ...deLaApp, esExtra: false } }),
      this.prisma.asistenteReserva.count({ where: { ...deLaApp, esExtra: true } }),
      this.prisma.asistenteReserva.groupBy({ by: ['moneda'], where: deLaApp, _sum: { importe: true } }),
      this.prisma.asistenteMensaje.groupBy({
        by: ['modelo'],
        where: { ...soloApp, rol: 'assistant', createdAt: { gte: desde } },
        _sum: { tokensEntrada: true, tokensSalida: true },
      }),
      this.prisma.asistenteMensaje.count({ where: { ...soloApp, rol: 'assistant', error: true, createdAt: { gte: desde } } }),
      this.prisma.asistentePreferencia.count({ where: { activo: true } }),
      this.prisma.asistenteReserva.groupBy({ by: ['recordatorioEstado'], where: deLaApp, _count: { _all: true } }),
      this.prisma.$queryRaw<Array<{ dia: Date; mensajes: bigint; reservas: bigint; mensajesNegocio: bigint; reservasNegocio: bigint }>>(Prisma.sql`
        SELECT d.dia,
               COALESCE(m.app, 0) AS mensajes,
               COALESCE(r.app, 0) AS reservas,
               COALESCE(m.negocio, 0) AS "mensajesNegocio",
               COALESCE(r.negocio, 0) AS "reservasNegocio"
        FROM generate_series(date_trunc('day', ${desde}::timestamp), date_trunc('day', now() AT TIME ZONE 'UTC'), interval '1 day') AS d(dia)
        LEFT JOIN (
          SELECT date_trunc('day', am.created_at) AS dia,
                 count(*) FILTER (WHERE ac.canal = ${CANAL_APP}) AS app,
                 count(*) FILTER (WHERE ac.canal = ${CANAL_NEGOCIO}) AS negocio
          FROM asistente_mensajes am
          JOIN asistente_conversaciones ac ON ac.id = am.conversacion_id
          WHERE am.rol = 'user' AND ac.canal IN (${CANAL_APP}, ${CANAL_NEGOCIO}) AND am.created_at >= ${desde}::timestamp
          GROUP BY 1
        ) m ON m.dia = d.dia
        LEFT JOIN (
          SELECT date_trunc('day', created_at) AS dia,
                 count(*) FILTER (WHERE origen = ${ORIGEN_APP} AND es_extra = false) AS app,
                 count(*) FILTER (WHERE origen = ${ORIGEN_NEGOCIO}) AS negocio
          FROM asistente_reservas
          WHERE tipo = ${TIPO_RESERVA} AND created_at >= ${desde}::timestamp
          GROUP BY 1
        ) r ON r.dia = d.dia
        ORDER BY d.dia`),
      this.prisma.asistenteMensaje.count({ where: { ...cuentanHoy, conversacion: { is: { canal: { in: CANALES_DE_LA_PLATAFORMA } } } } }),
      this.prisma.asistenteConversacion.count({ where: { canal: CANAL_NEGOCIO, createdAt: { gte: desde } } }),
      this.prisma.asistenteMensaje.count({ where: { ...soloNegocio, rol: 'user', createdAt: { gte: desde } } }),
      this.prisma.asistenteMensaje.count({ where: { ...soloNegocio, ...cuentanHoy } }),
      this.prisma.asistenteConversacion.groupBy({ by: ['userId'], where: conUsoDelPanel }),
      this.prisma.asistenteConversacion.groupBy({ by: ['empresaId'], where: { ...conUsoDelPanel, empresaId: { not: null } } }),
      this.prisma.asistenteReserva.groupBy({ by: ['tipo'], where: { origen: ORIGEN_NEGOCIO, createdAt: { gte: desde } }, _count: { _all: true } }),
      this.prisma.asistenteMensaje.groupBy({
        by: ['modelo'],
        where: { ...soloNegocio, rol: 'assistant', createdAt: { gte: desde } },
        _sum: { tokensEntrada: true, tokensSalida: true },
      }),
      this.prisma.asistenteMensaje.count({ where: { ...soloNegocio, rol: 'assistant', error: true, createdAt: { gte: desde } } }),
    ]);

    const proveedor = this.config.proveedor();
    const app = tokensPorModelo(tokensApp);
    const negocio = tokensPorModelo(tokensNegocio);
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
      tokens: sumaDeTokens(app),
      errores,
      usuariosConAsistenteActivo: activados,
      recordatorios: Object.fromEntries(recordatorios.map((r) => [r.recordatorioEstado, r._count._all])),
      hoy: { mensajes: hoyEnLaPlataforma, tope: config.topeDiario },
      serie: serie.map((s) => ({
        dia: new Date(s.dia).toISOString().slice(0, 10),
        mensajes: Number(s.mensajes),
        reservas: Number(s.reservas),
        mensajesNegocio: Number(s.mensajesNegocio),
        reservasNegocio: Number(s.reservasNegocio),
      })),
      proveedor,
      negocio: {
        conversaciones: conversacionesNegocio,
        mensajes: mensajesNegocio,
        mensajesHoy: mensajesNegocioHoy,
        usuarios: usuariosNegocio.length,
        negociosConUso: negociosConUso.length,
        ...accionesPorTipo(accionesNegocio),
        tokens: sumaDeTokens(negocio),
        errores: erroresNegocio,
      },
      costeEstimado: { app: costeEstimadoUsd(app), negocio: costeEstimadoUsd(negocio), moneda: 'USD' },
    };
  }

  /**
   * Las conversaciones, de la más reciente a la más antigua. `canal`:
   * APP, NEGOCIO o PRUEBA (otro valor, todas). `empresaId`: solo las del
   * panel de ese negocio (un id no válido no filtra).
   */
  async conversaciones(params: { pagina?: number; limite?: number; canal?: string; q?: string; empresaId?: number }) {
    const pagina = Math.max(1, Math.trunc(params.pagina ?? 1) || 1);
    const limite = Math.min(50, Math.max(5, Math.trunc(params.limite ?? 20) || 20));
    const canal = CANALES_ADMIN.find((c) => c === params.canal);
    const empresaId = esIdValido(params.empresaId) ? params.empresaId : undefined;
    const q = params.q?.trim();
    const where: Prisma.AsistenteConversacionWhereInput = {
      ...(canal ? { canal } : {}),
      ...(empresaId ? { empresaId } : {}),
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
          empresa: { select: { id: true, nombre: true } },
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
        /** el negocio de una conversación del panel; null en las de la app */
        empresa: c.empresa ? { id: c.empresa.id, nombre: c.empresa.nombre } : null,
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
        empresa: { select: { id: true, nombre: true } },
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
      /** el negocio de una conversación del panel; null en las de la app */
      empresa: c.empresa ? { id: c.empresa.id, nombre: c.empresa.nombre } : null,
      /* En el canal NEGOCIO, también las tarjetas del negocio. */
      mensajes: c.mensajes.map((m) => ({ ...m, tarjetas: (m.tarjetas as TarjetaNegocio[] | null) ?? [] })),
    };
  }
}
