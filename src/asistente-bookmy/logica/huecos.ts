/* ============================================================
   Motor de huecos libres (sin base de datos: datos en mano)
   ------------------------------------------------------------
   Repite, regla por regla, lo que AppointmentService.create()
   comprueba antes de crear una cita, para que el asistente solo
   ofrezca horas que luego se puedan reservar de verdad:

     1. Horario de la sede de ese día (tabla horario_sede o JSON).
        La cita más su tiempo adicional tiene que acabar antes del
        cierre del tramo en el que empieza.
     2. Festivo de la sede → ese día no hay huecos.
     3. Cierre de todo el día → sin huecos. Cierre parcial → la
        cita (sin el tiempo adicional) no puede pisarlo.
     4. Disponibilidad del profesional, buscada por la FECHA UTC
        del inicio, igual que create() (normalizeToDay).
     5. Solape con sus otras citas, contando el tiempo adicional
        de la nueva y el de cada cita existente.

   Con un extra, se busca la secuencia completa: el extra empieza
   justo cuando acaba el servicio principal más su tiempo
   adicional, con el mismo profesional, y cada tramo tiene que
   pasar las mismas reglas por su cuenta (create() se llama una
   vez por tramo).
============================================================ */
import { horaLocalAInstante } from './tiempo';

export interface Rango {
  /** minutos desde medianoche, hora de la sede */
  inicio: number;
  fin: number;
}

export interface CierreDelDia {
  todoElDia: boolean;
  inicio: number | null;
  fin: number | null;
}

export interface DisponibilidadDelDia {
  disponible: boolean;
  inicio: number | null;
  fin: number | null;
}

export interface CitaOcupada {
  inicioMs: number;
  finMs: number;
  /** tiempo adicional de ESA cita (su servicio en su sede) */
  bufferMin: number;
}

export interface ProfesionalAgenda {
  id: number;
  nombre: string;
  /** clave: "YYYY-MM-DD" (fecha UTC, como la guarda el panel) */
  disponibilidad: Map<string, DisponibilidadDelDia>;
  citas: CitaOcupada[];
  /** servicioId → tiempo adicional en esta sede con este profesional */
  buffers: Map<number, number>;
  /** servicioIds que este profesional hace en esta sede */
  servicios: Set<number>;
}

export interface TramoPedido {
  servicioId: number;
  duracion: number;
}

export interface EntradaDia {
  /** "YYYY-MM-DD" en la zona de la sede */
  dia: string;
  tz: string;
  horario: Rango[];
  festivo: boolean;
  cierres: CierreDelDia[];
  profesionales: ProfesionalAgenda[];
  /** servicio principal y, si hay, el extra que va justo detrás */
  secuencia: TramoPedido[];
  ahoraMs: number;
  /** no se ofrece nada que empiece antes de ahora + antelación */
  antelacionMin: number;
  /** rejilla de horas de inicio (múltiplos desde medianoche) */
  pasoMin: number;
}

export interface TramoCalculado {
  servicioId: number;
  duracion: number;
  inicio: Date;
  fin: Date;
}

export interface HuecoCalculado {
  dia: string;
  /** minuto de inicio del primer tramo, hora de la sede */
  inicioMin: number;
  profesionalId: number;
  profesional: string;
  tramos: TramoCalculado[];
}

const solapan = (a1: number, a2: number, b1: number, b2: number) => a1 < b2 && a2 > b1;

/** Fecha UTC ("YYYY-MM-DD") del instante: la clave que usa create() para la disponibilidad. */
export function claveDisponibilidad(instante: Date): string {
  return instante.toISOString().slice(0, 10);
}

/**
 * ¿Cabe un tramo que empieza en `inicioMin` (hora de pared) con este
 * profesional? Devuelve el tramo con sus instantes, o null.
 */
function tramoValido(
  e: EntradaDia,
  pro: ProfesionalAgenda,
  servicioId: number,
  duracion: number,
  inicioMin: number,
): TramoCalculado | null {
  const finMin = inicioMin + duracion;
  const buffer = pro.buffers.get(servicioId) ?? 0;

  /* 1. Horario: empieza dentro de un tramo y acaba (con el tiempo
        adicional) antes de su cierre. */
  const cabe = e.horario.some(
    (r) => inicioMin >= r.inicio && inicioMin <= r.fin && finMin + buffer <= r.fin,
  );
  if (!cabe) return null;

  /* 3. Cierre parcial: la cita sin el tiempo adicional no lo pisa. */
  const pisaCierre = e.cierres.some(
    (c) => !c.todoElDia && c.inicio != null && c.fin != null && solapan(inicioMin, finMin, c.inicio, c.fin),
  );
  if (pisaCierre) return null;

  const inicio = horaLocalAInstante(e.dia, inicioMin, e.tz);
  const fin = horaLocalAInstante(e.dia, finMin, e.tz);

  /* 4. Disponibilidad del profesional (por fecha UTC del inicio). */
  const dispo = pro.disponibilidad.get(claveDisponibilidad(inicio));
  if (dispo) {
    if (!dispo.disponible) return null;
    if (dispo.inicio != null && dispo.fin != null && (inicioMin < dispo.inicio || finMin > dispo.fin)) {
      return null;
    }
  }

  /* 5. Solape con sus citas, cada una con su tiempo adicional. */
  const finConBuffer = fin.getTime() + buffer * 60_000;
  const choca = pro.citas.some((c) =>
    solapan(inicio.getTime(), finConBuffer, c.inicioMs, c.finMs + c.bufferMin * 60_000),
  );
  if (choca) return null;

  return { servicioId, duracion, inicio, fin };
}

/**
 * Todas las combinaciones (hora de inicio × profesional) en las que
 * cabe la secuencia pedida ese día.
 */
export function calcularHuecosDia(e: EntradaDia): HuecoCalculado[] {
  if (e.festivo || e.horario.length === 0 || e.secuencia.length === 0) return [];
  if (e.cierres.some((c) => c.todoElDia)) return [];

  const minimoMs = e.ahoraMs + e.antelacionMin * 60_000;
  const paso = Math.max(5, e.pasoMin);
  const resultado: HuecoCalculado[] = [];

  for (const pro of e.profesionales) {
    if (!e.secuencia.every((t) => pro.servicios.has(t.servicioId))) continue;

    const vistos = new Set<number>();
    for (const rango of e.horario) {
      let inicioMin = Math.ceil(rango.inicio / paso) * paso;
      for (; inicioMin <= rango.fin; inicioMin += paso) {
        if (vistos.has(inicioMin)) continue;

        const tramos: TramoCalculado[] = [];
        let cursor = inicioMin;
        let ok = true;
        for (const pedido of e.secuencia) {
          const tramo = tramoValido(e, pro, pedido.servicioId, pedido.duracion, cursor);
          if (!tramo) {
            ok = false;
            break;
          }
          tramos.push(tramo);
          /* El siguiente tramo empieza tras este y su tiempo adicional. */
          cursor += pedido.duracion + (pro.buffers.get(pedido.servicioId) ?? 0);
        }
        if (!ok) continue;
        if (tramos[0].inicio.getTime() < minimoMs) continue;

        vistos.add(inicioMin);
        resultado.push({
          dia: e.dia,
          inicioMin,
          profesionalId: pro.id,
          profesional: pro.nombre,
          tramos,
        });
      }
    }
  }

  return resultado.sort((a, b) => a.inicioMin - b.inicioMin || a.profesionalId - b.profesionalId);
}

export interface PreferenciasEleccion {
  /** minuto ideal ("hacia las 16:00") */
  preferidaMin?: number | null;
  /** ventana de inicio aceptable */
  desdeMin?: number | null;
  hastaMin?: number | null;
  /** profesional que se prueba primero (el habitual o el pedido) */
  profesionalPreferidoId?: number | null;
  maximo?: number;
}

/**
 * De todos los huecos de un día, los pocos que se enseñan en el chat:
 * horas distintas, repartidas por el día y, a igualdad, con el
 * profesional preferido. Con una hora ideal, los más cercanos a ella.
 */
export function elegirHuecos(huecos: HuecoCalculado[], pref: PreferenciasEleccion = {}): HuecoCalculado[] {
  const maximo = Math.max(1, pref.maximo ?? 4);
  let candidatos = huecos.filter(
    (h) =>
      (pref.desdeMin == null || h.inicioMin >= pref.desdeMin) &&
      (pref.hastaMin == null || h.inicioMin <= pref.hastaMin),
  );
  if (candidatos.length === 0) return [];

  /* Una sola opción por hora: la del profesional preferido si está
     libre; si no, la del primero que lo esté. */
  const porHora = new Map<number, HuecoCalculado>();
  for (const h of candidatos) {
    const ya = porHora.get(h.inicioMin);
    if (!ya || (pref.profesionalPreferidoId != null && h.profesionalId === pref.profesionalPreferidoId)) {
      porHora.set(h.inicioMin, h);
    }
  }
  candidatos = [...porHora.values()];

  if (pref.preferidaMin != null) {
    const ideal = pref.preferidaMin;
    return candidatos
      .sort((a, b) => Math.abs(a.inicioMin - ideal) - Math.abs(b.inicioMin - ideal) || a.inicioMin - b.inicioMin)
      .slice(0, maximo)
      .sort((a, b) => a.inicioMin - b.inicioMin);
  }

  /* Repartidos: primero huecos separados al menos 90 minutos; si no
     llegan, se completa con los más tempranos que falten. */
  const orden = candidatos.sort((a, b) => a.inicioMin - b.inicioMin);
  const elegidos: HuecoCalculado[] = [];
  for (const h of orden) {
    if (elegidos.length >= maximo) break;
    if (elegidos.every((e) => Math.abs(e.inicioMin - h.inicioMin) >= 90)) elegidos.push(h);
  }
  for (const h of orden) {
    if (elegidos.length >= maximo) break;
    if (!elegidos.includes(h)) elegidos.push(h);
  }
  return elegidos.sort((a, b) => a.inicioMin - b.inicioMin);
}

/** Franja con nombre → ventana de minutos. */
export function ventanaDeFranja(franja: string | null | undefined): { desde: number; hasta: number } | null {
  switch ((franja ?? '').toLowerCase()) {
    case 'manana':
    case 'mañana':
      return { desde: 0, hasta: 13 * 60 + 59 };
    case 'tarde':
      return { desde: 14 * 60, hasta: 19 * 60 + 59 };
    case 'noche':
      return { desde: 19 * 60, hasta: 24 * 60 };
    default:
      return null;
  }
}
