import { Injectable, NotFoundException } from '@nestjs/common';
import { PlanEmpresa, Prisma } from '@prisma/client';
import { EstadoPlan, PlanService } from '../../data/empresa/plan.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  BUSQUEDA_NEGOCIO_MAXIMO,
  DIAS_USO_MAXIMO,
  DIAS_USO_MINIMO,
  DIAS_USO_POR_DEFECTO,
  LIMITE_NEGOCIOS_MAXIMO,
  LIMITE_NEGOCIOS_POR_DEFECTO,
  PAGINA_NEGOCIOS_MAXIMA,
} from '../dto/admin-negocios.dto';
import { CANAL_NEGOCIO } from '../negocio/asistente-negocio.service';
import {
  accionesPorTipo,
  costeEstimadoUsd,
  esIdValido,
  FilaNegocioAdmin,
  ListaNegociosAdmin,
  ORIGEN_APP,
  ORIGEN_NEGOCIO,
  sumaDeTokens,
  TIPO_RESERVA,
  TokensDeModelo,
} from './admin.service';

/** Los campos de la empresa que pide PlanService para calcular su plan. */
const CAMPOS_DEL_PLAN = {
  id: true,
  plan: true,
  trialEndsAt: true,
  trialUsed: true,
  proGratisHasta: true,
  mesesProCredito: true,
  proPagadoHasta: true,
  platino: true,
  platinoHasta: true,
} satisfies Prisma.EmpresaSelect;

/** Un número del panel dentro de sus límites; si no es un número (o es 0), el de por defecto. */
function enRango(
  valor: number | undefined,
  minimo: number,
  maximo: number,
  porDefecto: number,
): number {
  const n = Math.trunc(valor ?? Number.NaN) || porDefecto;
  return Math.min(Math.max(minimo, n), maximo);
}

/**
 * Una conversación con mensajes en el periodo se tocó en el periodo: cada
 * turno la actualiza (y el cron de retención borra por esa misma fecha).
 * Un día de margen por un turno que caducó a medias sin volver a tocarla.
 */
const MARGEN_CONVERSACION_MS = 86_400_000;

/** El inicio del periodo: `dias` hacia atrás desde ahora (como el resumen). */
function desdeHace(dias: number | undefined): Date {
  const periodo = enRango(
    dias,
    DIAS_USO_MINIMO,
    DIAS_USO_MAXIMO,
    DIAS_USO_POR_DEFECTO,
  );
  return new Date(Date.now() - periodo * 86_400_000);
}

/** Lo que se busca, como patrón de ILIKE: sus «%», «_» y «\» valen tal cual. */
export function patronDeNombre(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * El plan de la fila: PLATINO si Platino sigue activo, PRO si puede usar
 * Pro (contratado, en prueba, regalado o pagado) y FREE si no. Es la
 * misma regla que el asistente del negocio (planEfectivo de PlanService).
 */
export function planDeLaFila(
  estado: Pick<EstadoPlan, 'planEfectivo' | 'platino'>,
): FilaNegocioAdmin['plan'] {
  if (estado.platino) return 'PLATINO';
  return estado.planEfectivo === PlanEmpresa.PRO ? 'PRO' : 'FREE';
}

/** Lo que trae la consulta de la página: la empresa y sus mensajes del periodo. */
interface BaseDeLaFila {
  empresaId: number;
  nombre: string;
  mensajes: number;
}

/**
 * «Uso por negocio» en el panel del superadmin: el asistente del panel de
 * cada empresa (canal NEGOCIO y acciones de origen NEGOCIO), las citas
 * que le trajo el asistente de la app y el interruptor que se lo apaga a
 * ese negocio (tabla asistente_negocios; sin fila = encendido).
 *
 * Salen todas las empresas, con o sin uso. La página se ordena en SQL
 * (más mensajes primero, luego por nombre) y lo demás se cuenta solo
 * para las empresas de esa página, con consultas agrupadas.
 */
@Injectable()
export class AdminNegociosAsistenteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plan: PlanService,
  ) {}

  async lista(
    params: {
      dias?: number;
      q?: string;
      pagina?: number;
      limite?: number;
    } = {},
  ): Promise<ListaNegociosAdmin> {
    const desde = desdeHace(params.dias);
    const pagina = enRango(params.pagina, 1, PAGINA_NEGOCIOS_MAXIMA, 1);
    const limite = enRango(
      params.limite,
      1,
      LIMITE_NEGOCIOS_MAXIMO,
      LIMITE_NEGOCIOS_POR_DEFECTO,
    );
    const q = params.q?.trim().slice(0, BUSQUEDA_NEGOCIO_MAXIMO);
    const porNombre = q
      ? Prisma.sql`WHERE e.nombre ILIKE ${patronDeNombre(q)}`
      : Prisma.empty;

    const [cuenta, base] = await Promise.all([
      this.prisma.$queryRaw<Array<{ total: bigint | number }>>(
        Prisma.sql`SELECT count(*) AS total FROM empresas e ${porNombre}`,
      ),
      this.prisma.$queryRaw<
        Array<{ empresaId: number; nombre: string; mensajes: bigint | number }>
      >(Prisma.sql`
        SELECT e.id AS "empresaId", e.nombre AS nombre, COALESCE(m.total, 0) AS mensajes
        FROM empresas e
        LEFT JOIN (
          SELECT ac.empresa_id, count(*) AS total
          FROM asistente_mensajes am
          JOIN asistente_conversaciones ac ON ac.id = am.conversacion_id
          WHERE ac.canal = ${CANAL_NEGOCIO} AND am.rol = 'user' AND am.created_at >= ${desde}::timestamp
          GROUP BY ac.empresa_id
        ) m ON m.empresa_id = e.id
        ${porNombre}
        ORDER BY mensajes DESC, e.nombre ASC, e.id ASC
        LIMIT ${limite} OFFSET ${(pagina - 1) * limite}`),
    ]);

    return {
      filas: await this.filas(
        base.map((b) => ({
          empresaId: b.empresaId,
          nombre: b.nombre,
          mensajes: Number(b.mensajes),
        })),
        desde,
      ),
      total: Number(cuenta[0]?.total ?? 0),
      pagina,
      limite,
    };
  }

  /**
   * Enciende o apaga el asistente del panel de un negocio y devuelve su
   * fila (del periodo `dias`, 7 si no se dice). Guarda quién lo cambió.
   * 404 si la empresa no existe.
   */
  async cambiarInterruptor(
    empresaId: number,
    activo: boolean,
    actualizadoPorId: number,
    dias?: number,
  ): Promise<FilaNegocioAdmin> {
    const empresa = esIdValido(empresaId)
      ? await this.prisma.empresa.findUnique({
          where: { id: empresaId },
          select: { id: true, nombre: true },
        })
      : null;
    if (!empresa) throw new NotFoundException('La empresa no existe.');

    try {
      await this.prisma.asistenteNegocio.upsert({
        where: { empresaId: empresa.id },
        update: { activo, actualizadoPorId },
        create: { empresaId: empresa.id, activo, actualizadoPorId },
      });
    } catch (e) {
      /* La empresa se borró justo entre medias. */
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2003'
      ) {
        throw new NotFoundException('La empresa no existe.');
      }
      throw e;
    }

    const desde = desdeHace(dias);
    const mensajes = await this.prisma.asistenteMensaje.count({
      where: {
        rol: 'user',
        createdAt: { gte: desde },
        conversacion: { is: { canal: CANAL_NEGOCIO, empresaId: empresa.id } },
      },
    });
    const [fila] = await this.filas(
      [{ empresaId: empresa.id, nombre: empresa.nombre, mensajes }],
      desde,
    );
    return fila;
  }

  /** Las filas de unas empresas: su plan, su interruptor y su uso del periodo. */
  private async filas(
    base: BaseDeLaFila[],
    desde: Date,
  ): Promise<FilaNegocioAdmin[]> {
    if (base.length === 0) return [];
    const ids = base.map((b) => b.empresaId);
    const enLaPagina = Prisma.join(ids);
    const activasDesde = new Date(desde.getTime() - MARGEN_CONVERSACION_MS);

    const [
      empresas,
      interruptores,
      conversaciones,
      usuarios,
      acciones,
      desdeLaApp,
      tokens,
      ultimos,
    ] = await Promise.all([
      this.prisma.empresa.findMany({
        where: { id: { in: ids } },
        select: CAMPOS_DEL_PLAN,
      }),
      this.prisma.asistenteNegocio.findMany({
        where: { empresaId: { in: ids } },
        select: { empresaId: true, activo: true },
      }),
      /* Conversaciones del panel empezadas en el periodo. */
      this.prisma.asistenteConversacion.groupBy({
        by: ['empresaId'],
        where: {
          canal: CANAL_NEGOCIO,
          empresaId: { in: ids },
          createdAt: { gte: desde },
        },
        _count: { _all: true },
      }),
      /* Quién escribió en el panel en el periodo (una fila por persona y empresa). */
      this.prisma.asistenteConversacion.groupBy({
        by: ['empresaId', 'userId'],
        where: {
          canal: CANAL_NEGOCIO,
          empresaId: { in: ids },
          mensajes: { some: { rol: 'user', createdAt: { gte: desde } } },
        },
      }),
      /* Lo que hizo su asistente: reservas, cancelaciones, cambios y altas. */
      this.prisma.asistenteReserva.groupBy({
        by: ['empresaId', 'tipo'],
        where: {
          origen: ORIGEN_NEGOCIO,
          empresaId: { in: ids },
          createdAt: { gte: desde },
        },
        _count: { _all: true },
      }),
      /* Citas que reservó el asistente de la app en sus sedes (con los extras). */
      this.prisma.$queryRaw<
        Array<{ empresaId: number; total: bigint | number }>
      >(
        Prisma.sql`
        SELECT s."empresaId" AS "empresaId", count(*) AS total
        FROM asistente_reservas ar
        JOIN "Appointment" a ON a.id = ar.appointment_id
        JOIN sedes s ON s.id = a."sedeId"
        WHERE ar.origen = ${ORIGEN_APP} AND ar.tipo = ${TIPO_RESERVA} AND ar.created_at >= ${desde}::timestamp
          AND s."empresaId" IN (${enLaPagina})
        GROUP BY s."empresaId"`,
      ),
      /* Tokens del periodo por modelo: solo las respuestas del asistente
         del periodo, no todos los mensajes guardados. El periodo va en el
         WHERE, en los mensajes (índice created_at, rol) y en las
         conversaciones tocadas desde entonces (índice empresa_id,
         updated_at): cualquiera de los dos caminos queda acotado. */
      this.prisma.$queryRaw<
        Array<{
          empresaId: number;
          modelo: string | null;
          entrada: bigint | number | null;
          salida: bigint | number | null;
        }>
      >(Prisma.sql`
        SELECT ac.empresa_id AS "empresaId", am.modelo AS modelo,
               COALESCE(SUM(am.tokens_entrada), 0) AS entrada,
               COALESCE(SUM(am.tokens_salida), 0) AS salida
        FROM asistente_mensajes am
        JOIN asistente_conversaciones ac ON ac.id = am.conversacion_id
        WHERE ac.canal = ${CANAL_NEGOCIO} AND ac.empresa_id IN (${enLaPagina})
          AND ac.updated_at >= ${activasDesde}::timestamp
          AND am.rol = 'assistant' AND am.created_at >= ${desde}::timestamp
        GROUP BY ac.empresa_id, am.modelo`),
      /* El último mensaje de siempre: el último de cada conversación del
         panel (índice conversacion_id, id), sin leer los demás. */
      this.prisma.$queryRaw<
        Array<{ empresaId: number; ultimo: Date | null }>
      >(Prisma.sql`
        SELECT ac.empresa_id AS "empresaId", MAX(u.created_at) AS ultimo
        FROM asistente_conversaciones ac
        CROSS JOIN LATERAL (
          SELECT am.created_at
          FROM asistente_mensajes am
          WHERE am.conversacion_id = ac.id
          ORDER BY am.id DESC
          LIMIT 1
        ) u
        WHERE ac.canal = ${CANAL_NEGOCIO} AND ac.empresa_id IN (${enLaPagina})
        GROUP BY ac.empresa_id`),
    ]);

    const planes = new Map(empresas.map((e) => [e.id, this.plan.estado(e)]));
    const activos = new Map(interruptores.map((i) => [i.empresaId, i.activo]));
    const empezadas = new Map(
      conversaciones.map((c) => [c.empresaId, c._count._all]),
    );
    const traidas = new Map(
      desdeLaApp.map((r) => [Number(r.empresaId), Number(r.total)]),
    );
    const ultimoPorEmpresa = new Map(
      ultimos.map((u) => [
        Number(u.empresaId),
        u.ultimo ? new Date(u.ultimo).getTime() : Number.NaN,
      ]),
    );

    return base.map((b) => {
      const plan = planes.get(b.empresaId);
      const suyos = tokens.filter((t) => Number(t.empresaId) === b.empresaId);
      const porModelo: TokensDeModelo[] = suyos.map((t) => ({
        modelo: t.modelo,
        entrada: Number(t.entrada ?? 0),
        salida: Number(t.salida ?? 0),
      }));
      const suma = sumaDeTokens(porModelo);
      const ultimo = ultimoPorEmpresa.get(b.empresaId) ?? Number.NaN;
      return {
        empresaId: b.empresaId,
        nombre: b.nombre,
        /* Sin la empresa (se borró entre medias), FREE. */
        plan: plan ? planDeLaFila(plan) : 'FREE',
        conPlan: plan?.planEfectivo === PlanEmpresa.PRO,
        activo: activos.get(b.empresaId) ?? true,
        mensajes: b.mensajes,
        conversaciones: empezadas.get(b.empresaId) ?? 0,
        usuarios: usuarios.filter((u) => u.empresaId === b.empresaId).length,
        ...accionesPorTipo(acciones.filter((a) => a.empresaId === b.empresaId)),
        reservasDesdeApp: traidas.get(b.empresaId) ?? 0,
        tokensEntrada: suma.entrada,
        tokensSalida: suma.salida,
        costeEstimadoUsd: costeEstimadoUsd(porModelo),
        ultimoUso: Number.isNaN(ultimo) ? null : new Date(ultimo).toISOString(),
      };
    });
  }
}
