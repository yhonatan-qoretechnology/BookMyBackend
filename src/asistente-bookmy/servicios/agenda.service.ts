import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FestivoService } from '../../data/festivo/festivo.service';
import { QueryFestivosDto } from '../../data/festivo/dto/query-festivos.dto';
import {
  calcularHuecosDia,
  CitaOcupada,
  DisponibilidadDelDia,
  elegirHuecos,
  HuecoCalculado,
  ProfesionalAgenda,
  TramoPedido,
  ventanaDeFranja,
} from '../logica/huecos';
import { cierresDelDia, tramosDelDia } from '../logica/horario';
import { Idioma } from '../logica/formato';
import { diaEnZona, diaSemanaDeDia, minutosDeHHmm, resolverFecha, sumarDias, zonaValida } from '../logica/tiempo';
import { RELACION_RESERVABLE, Tarifa, tarifaBase, traducir } from './catalogo.service';
import { ESTADOS_ANULADOS } from './perfil.service';

const ZONA_POR_DEFECTO = process.env.APP_TIMEZONE || 'Europe/Madrid';

/** No se ofrece nada que empiece en menos de esto. */
const ANTELACION_MIN = 30;
/** Rejilla de horas de inicio. */
const PASO_MIN = 15;
/** Días que se miran hacia delante cuando el día pedido está lleno. */
const DIAS_ADELANTE = 14;

export interface ServicioDeAgenda {
  id: number;
  nombre: string;
  tarifa: Tarifa;
  tarifas: Tarifa[];
}

export type ResultadoHuecos =
  | { ok: false; motivo: string }
  | {
      ok: true;
      sede: { id: number; nombre: string; direccion: string | null };
      zona: string;
      servicio: ServicioDeAgenda;
      extra: ServicioDeAgenda | null;
      /** día buscado y día en el que se encontró hueco */
      diaPedido: string;
      dia: string | null;
      huecos: HuecoCalculado[];
      libresEseDia: number;
      otrosDias: string[];
      /**
       * Opcional: los días mirados antes de encontrar hueco en los que la
       * sede cierra (festivo, sin horario o cerrado todo el día). Sin él,
       * ninguno. «El 25 cierra» no es «el 25 no queda hueco».
       */
      cerrados?: string[];
    };

export interface ParametrosHuecos {
  sedeId: number;
  servicioId: number;
  extraServicioId?: number | null;
  profesionalId?: number | null;
  /** el que se prueba primero si no se pidió uno */
  profesionalPreferidoId?: number | null;
  /** YYYY-MM-DD, «hoy», «mañana» o un día de la semana (resolverFecha); sin ella, hoy */
  fecha?: string | null;
  soloEseDia?: boolean;
  horaPreferida?: string | null;
  franja?: string | null;
  duracion?: number | null;
  idioma: Idioma;
  maximo?: number;
  /** para validar un único inicio (preparar_reserva con extra) */
  soloInicioMin?: number | null;
  /**
   * Minutos desde ahora antes de los que no se ofrece nada. Sin él, 30
   * (la app). El asistente del negocio pasa 0: vale cualquier inicio que
   * aún no haya llegado.
   */
  antelacionMin?: number | null;
  /**
   * Una cita que no cuenta como ocupada: la que se va a mover. Sin él,
   * cuentan todas (la app).
   */
  ignorarCitaId?: number | null;
  /**
   * Solo estos profesionales pueden salir (los que gestiona quien busca,
   * en el asistente del negocio). Sin él, todos los de la sede (la app).
   */
  profesionalesPermitidos?: readonly number[] | null;
  /**
   * Cómo se llaman, en quien busca, las herramientas que nombran los
   * textos de error. Sin él, las de la app (ver_sede y buscar_servicios).
   */
  nombresHerramientas?: { verSede: string; buscarServicios: string } | null;
}

/**
 * Agenda real de una sede para el asistente: carga de una vez horario,
 * cierres, festivos, disponibilidad y citas de los profesionales, y le
 * pasa el día a logica/huecos.ts.
 */
@Injectable()
export class AgendaAsistenteService {
  private readonly logger = new Logger(AgendaAsistenteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly festivos: FestivoService,
  ) {}

  /** Igual que AppointmentService.zonaDeSede(). */
  async zonaDeSede(sedeId: number): Promise<string> {
    const sede = await this.prisma.sede.findUnique({
      where: { id: sedeId },
      select: {
        zonaHoraria: true,
        country: { select: { zonaHoraria: true } },
        empresa: { select: { country: { select: { zonaHoraria: true } } } },
      },
    });
    const z = sede?.zonaHoraria || sede?.country?.zonaHoraria || sede?.empresa?.country?.zonaHoraria;
    return zonaValida(z) ? z : ZONA_POR_DEFECTO;
  }

  private async servicio(id: number, idioma: Idioma, moneda: string, duracion?: number | null): Promise<ServicioDeAgenda | null> {
    const s = await this.prisma.service.findFirst({
      where: { id, interno: false },
      select: {
        id: true,
        translations: { select: { language: true, name: true } },
        prices: { select: { amount: true, duration: true, currency: true } },
      },
    });
    if (!s) return null;
    const { base, todas } = tarifaBase(s.prices, moneda);
    if (!base) return null;
    const tarifa = (duracion ? todas.find((t) => t.duracion === duracion) : null) ?? base;
    return { id: s.id, nombre: traducir(s.translations, idioma).nombre, tarifa, tarifas: todas };
  }

  /** Festivos de la sede de un año, como conjunto de "YYYY-MM-DD". */
  private async festivosDelAnio(sedeId: number, anio: number): Promise<Set<string>> {
    try {
      const consulta: QueryFestivosDto = Object.assign(new QueryFestivosDto(), { sedeId, anio });
      const lista = await this.festivos.findAll(consulta);
      return new Set(lista.map((f) => new Date(f.fecha).toISOString().slice(0, 10)));
    } catch (e) {
      this.logger.warn(`No se pudieron leer los festivos de la sede ${sedeId}: ${e instanceof Error ? e.message : e}`);
      return new Set();
    }
  }

  async buscarHuecos(p: ParametrosHuecos): Promise<ResultadoHuecos> {
    const sede = await this.prisma.sede.findFirst({
      where: { id: p.sedeId, empresa: { is: { bloqueada: false } } },
      select: {
        id: true,
        nombre: true,
        direccion: true,
        horario: true,
        diasCerrado: true,
        HorarioSede: { select: { diaSemana: true, horaApertura: true, horaCierre: true, activo: true } },
        DiaCerradoSede: { select: { fecha: true, todoElDia: true, horaInicio: true, horaFin: true } },
        empresa: { select: { country: { select: { moneda: true } } } },
      },
    });
    if (!sede) return { ok: false, motivo: 'Esa sede no existe o no acepta reservas ahora mismo.' };

    const zona = await this.zonaDeSede(sede.id);
    const moneda = sede.empresa?.country?.moneda ?? 'EUR';

    const [servicio, extra] = await Promise.all([
      this.servicio(p.servicioId, p.idioma, moneda, p.duracion),
      p.extraServicioId ? this.servicio(p.extraServicioId, p.idioma, moneda) : Promise.resolve(null),
    ]);
    if (!servicio) return { ok: false, motivo: 'Ese servicio no existe o no tiene precio.' };
    if (p.extraServicioId && !extra) return { ok: false, motivo: 'El extra no existe o no tiene precio.' };

    const ids = extra ? [servicio.id, extra.id] : [servicio.id];
    const relaciones = await this.prisma.serviceSedeProfesional.findMany({
      where: {
        ...RELACION_RESERVABLE,
        sedeId: sede.id,
        serviceId: { in: ids },
        ...(p.profesionalId ? { profesionalId: p.profesionalId } : {}),
      },
      select: {
        serviceId: true,
        tiempoAdicionalMinutos: true,
        profesional: { select: { id: true, nombre: true } },
      },
    });

    const pros = new Map<number, ProfesionalAgenda>();
    for (const r of relaciones) {
      if (!r.profesional) continue;
      let pro = pros.get(r.profesional.id);
      if (!pro) {
        pro = { id: r.profesional.id, nombre: r.profesional.nombre, disponibilidad: new Map(), citas: [], buffers: new Map(), servicios: new Set() };
        pros.set(pro.id, pro);
      }
      pro.servicios.add(r.serviceId);
      pro.buffers.set(r.serviceId, r.tiempoAdicionalMinutos ?? 0);
    }
    const todosLosAptos = [...pros.values()].filter((x) => ids.every((id) => x.servicios.has(id)));
    const permitidos = p.profesionalesPermitidos ? new Set(p.profesionalesPermitidos) : null;
    const aptos = permitidos ? todosLosAptos.filter((x) => permitidos.has(x.id)) : todosLosAptos;
    if (aptos.length === 0 && todosLosAptos.length > 0) {
      /* Lo hacen, pero nadie que pueda gestionar quien busca. */
      return { ok: false, motivo: 'Ese servicio, en esa sede, solo lo hacen profesionales que no puedes gestionar.' };
    }
    if (aptos.length === 0) {
      /* Con los nombres y los ids que llegaron: si el modelo mezcló el
         servicio de una sede con otra, lo ve y lo vuelve a buscar (y el
         panel lo enseña en el registro). */
      const elServicio = `«${servicio.nombre}» (servicio_id ${servicio.id})`;
      const laSede = `${sede.nombre} (sede_id ${sede.id})`;
      const verSede = p.nombresHerramientas?.verSede ?? 'ver_sede';
      const buscarServicios = p.nombresHerramientas?.buscarServicios ?? 'buscar_servicios';
      return {
        ok: false,
        motivo: p.profesionalId
          ? `El profesional_id ${p.profesionalId} no hace ${elServicio} en ${laSede}. Búscalo sin profesional_id o mira con ${verSede} quién lo hace.`
          : extra
            ? `En ${laSede} nadie hace ${elServicio} y «${extra.nombre}» (servicio_id ${extra.id}) seguidos.`
            : `${elServicio} no se puede reservar en ${laSede}. Puede que esos ids no vayan juntos: vuelve a buscar el servicio con ${buscarServicios} y usa el sede_id y el servicio_id de la misma opción.`,
      };
    }

    /* Ventana de días a mirar, en la hora de la sede. La fecha puede ser
       YYYY-MM-DD, «hoy», «mañana» o un día de la semana («viernes»). Si
       no se entiende o ya pasó, se dice: nunca se busca hoy en silencio. */
    const hoy = diaEnZona(new Date(), zona);
    const diaPedido = p.fecha?.trim() ? resolverFecha(p.fecha, hoy) : hoy;
    if (!diaPedido) {
      return {
        ok: false,
        motivo: `No entiendo la fecha «${p.fecha}». Usa YYYY-MM-DD, «hoy», «mañana», «pasado mañana» o un día de la semana («viernes»).`,
      };
    }
    if (diaPedido < hoy) {
      return {
        ok: false,
        motivo: `La fecha ${diaPedido} ya ha pasado: hoy es ${hoy}. Busca desde hoy o un día posterior.`,
      };
    }
    const ultimoDia = p.soloEseDia ? diaPedido : sumarDias(diaPedido, DIAS_ADELANTE - 1);

    const proIds = aptos.map((x) => x.id);
    const desdeUtc = new Date(`${sumarDias(diaPedido, -1)}T00:00:00Z`);
    const hastaUtc = new Date(`${sumarDias(ultimoDia, 2)}T00:00:00Z`);

    const [disponibilidades, citas] = await Promise.all([
      this.prisma.disponibilidadProfesional.findMany({
        where: { profesionalId: { in: proIds }, fecha: { gte: desdeUtc, lt: hastaUtc } },
        select: { profesionalId: true, fecha: true, disponible: true, horaInicio: true, horaFin: true },
      }),
      this.prisma.appointment.findMany({
        where: {
          profesionalId: { in: proIds },
          estado: { notIn: ESTADOS_ANULADOS },
          horaInicio: { lt: hastaUtc },
          horaFin: { gt: desdeUtc },
          ...(p.ignorarCitaId ? { id: { not: p.ignorarCitaId } } : {}),
        },
        select: { profesionalId: true, sedeId: true, serviceId: true, horaInicio: true, horaFin: true },
      }),
    ]);

    /* Tiempo adicional de cada cita existente (su servicio en su sede). */
    const combos = [...new Map(citas.map((c) => [`${c.sedeId}-${c.serviceId}-${c.profesionalId}`, c])).values()];
    const buffers = combos.length
      ? await this.prisma.serviceSedeProfesional.findMany({
          where: { OR: combos.map((c) => ({ sedeId: c.sedeId, serviceId: c.serviceId, profesionalId: c.profesionalId })) },
          select: { sedeId: true, serviceId: true, profesionalId: true, tiempoAdicionalMinutos: true },
        })
      : [];
    const bufferDe = new Map(buffers.map((b) => [`${b.sedeId}-${b.serviceId}-${b.profesionalId}`, b.tiempoAdicionalMinutos ?? 0]));

    for (const pro of aptos) {
      pro.citas = citas
        .filter((c) => c.profesionalId === pro.id)
        .map<CitaOcupada>((c) => ({
          inicioMs: c.horaInicio.getTime(),
          finMs: c.horaFin.getTime(),
          bufferMin: bufferDe.get(`${c.sedeId}-${c.serviceId}-${c.profesionalId}`) ?? 0,
        }));
      for (const d of disponibilidades.filter((x) => x.profesionalId === pro.id)) {
        const inicio = minutosDeHHmm(d.horaInicio);
        const fin = minutosDeHHmm(d.horaFin);
        const fila: DisponibilidadDelDia = {
          disponible: d.disponible,
          inicio: Number.isNaN(inicio) ? null : inicio,
          fin: Number.isNaN(fin) ? null : fin,
        };
        pro.disponibilidad.set(new Date(d.fecha).toISOString().slice(0, 10), fila);
      }
    }

    const secuencia: TramoPedido[] = [{ servicioId: servicio.id, duracion: servicio.tarifa.duracion }];
    if (extra) secuencia.push({ servicioId: extra.id, duracion: extra.tarifa.duracion });

    const ventana = ventanaDeFranja(p.franja);
    const preferida = minutosDeHHmm(p.horaPreferida);
    const festivosPorAnio = new Map<number, Set<string>>();
    const ahoraMs = Date.now();

    let diaEncontrado: string | null = null;
    let elegidos: HuecoCalculado[] = [];
    let libresEseDia = 0;
    const otrosDias: string[] = [];
    const cerrados: string[] = [];

    for (let dia = diaPedido; dia <= ultimoDia; dia = sumarDias(dia, 1)) {
      const anio = Number(dia.slice(0, 4));
      if (!festivosPorAnio.has(anio)) festivosPorAnio.set(anio, await this.festivosDelAnio(sede.id, anio));

      const horario = tramosDelDia(diaSemanaDeDia(dia), sede.HorarioSede, sede.horario);
      const festivo = festivosPorAnio.get(anio)!.has(dia);
      const cierres = cierresDelDia(dia, sede.DiaCerradoSede, sede.diasCerrado, zona);
      if (!diaEncontrado && (festivo || horario.length === 0 || cierres.some((c) => c.todoElDia))) {
        cerrados.push(dia);
      }

      const huecos = calcularHuecosDia({
        dia,
        tz: zona,
        horario,
        festivo,
        cierres,
        profesionales: aptos,
        secuencia,
        ahoraMs,
        antelacionMin: Math.max(0, p.antelacionMin ?? ANTELACION_MIN),
        pasoMin: PASO_MIN,
      });

      if (p.soloInicioMin != null) {
        return {
          ok: true,
          sede: { id: sede.id, nombre: sede.nombre, direccion: sede.direccion ?? null },
          zona,
          servicio,
          extra,
          diaPedido,
          dia,
          huecos: huecos.filter((h) => h.inicioMin === p.soloInicioMin),
          libresEseDia: huecos.length,
          otrosDias: [],
        };
      }

      const enVentana = elegirHuecos(huecos, {
        preferidaMin: Number.isNaN(preferida) ? null : preferida,
        desdeMin: ventana?.desde ?? null,
        hastaMin: ventana?.hasta ?? null,
        profesionalPreferidoId: p.profesionalId ?? p.profesionalPreferidoId ?? null,
        maximo: p.maximo ?? 4,
      });

      if (!diaEncontrado) {
        if (enVentana.length > 0) {
          diaEncontrado = dia;
          elegidos = enVentana;
          libresEseDia = huecos.length;
        }
      } else if (enVentana.length > 0) {
        otrosDias.push(dia);
      }
      if (diaEncontrado && (otrosDias.length >= 3 || p.soloEseDia)) break;
      /* Encontrado el primero, no se mira más allá de una semana. */
      if (diaEncontrado && sumarDias(diaEncontrado, 7) <= dia) break;
    }

    return {
      ok: true,
      sede: { id: sede.id, nombre: sede.nombre, direccion: sede.direccion ?? null },
      zona,
      servicio,
      extra,
      diaPedido,
      dia: diaEncontrado,
      huecos: elegidos,
      libresEseDia,
      otrosDias,
      ...(cerrados.length ? { cerrados } : {}),
    };
  }
}
