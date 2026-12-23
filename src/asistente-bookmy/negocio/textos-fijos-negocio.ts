/* ============================================================
   Textos fijos de las propuestas y de lo hecho (chat del negocio)
   ------------------------------------------------------------
   Lo que el dueño confirma nunca lo puede contradecir el texto
   del modelo. Cuando una respuesta enseña la tarjeta de una
   propuesta (reserva, cancelación, cambio o alta) o la de algo
   hecho (confirmada, cancelada, cambiada o cliente creado), el
   texto lo escribe el servidor con lo que dice la tarjeta: los
   nombres letra a letra, el día siempre junto a su hora y los
   contactos enmascarados. Es la misma familia que la pregunta
   fija con la que vuelve la tarjeta (textoNegocioRepregunta).
   En español, de tú; en inglés, llano.
============================================================ */
import { fechaRelativa, Idioma } from '../logica/formato';
import {
  DIA_DE_LA_SEMANA,
  diaEnZona,
  diaSemanaDeDia,
  esDiaValido,
  sumarDias,
} from '../logica/tiempo';
import { TarjetaNegocio } from './asistente-negocio.tipos';
import {
  PropuestaNegocio,
  VIGENCIA_PROPUESTA_NEGOCIO_MIN,
} from './memoria-negocio';
import { enmascararEmail, enmascararTelefono } from './privacidad-negocio';

/* ── Fechas ──────────────────────────────────────────────── */

const MESES_ES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const MESES_EN = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

/** Lo que acompaña a una fecha y no dice cuál es: «el», «de», «on». */
const RELLENO = new Set(['el', 'de', 'del', 'on', 'the', 'a', 'al']);

/** Minúsculas, sin tildes y sin signos: «Miércoles, 23 de diciembre» → «miercoles 23 de diciembre». */
const normal = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * El día (AAAA-MM-DD) de una fecha como la escriben las tarjetas,
 * contado desde `hoy`: «hoy», «mañana», «el viernes 25», «el martes 5 de
 * enero», «viernes 25 de diciembre», «today», «Friday 25», «Friday 25
 * December» o el propio AAAA-MM-DD. Null si no se entiende: entonces se
 * usa tal cual.
 */
export function diaDeLaFechaNegocio(
  fecha: string | null | undefined,
  hoy: string,
): string | null {
  if (typeof fecha !== 'string' || !esDiaValido(hoy)) return null;
  const crudo = fecha.trim();
  if (esDiaValido(crudo)) return crudo;
  const t = normal(crudo);
  if (t === 'hoy' || t === 'today') return hoy;
  if (t === 'manana' || t === 'tomorrow') return sumarDias(hoy, 1);
  let semana: number | null = null;
  let dia: number | null = null;
  let mes: number | null = null;
  let anio: number | null = null;
  for (const p of t.split(' ')) {
    if (!p || RELLENO.has(p)) continue;
    const s = DIA_DE_LA_SEMANA.get(p);
    if (s !== undefined) {
      semana = s;
      continue;
    }
    if (/^\d{1,2}$/.test(p)) {
      dia = Number(p);
      continue;
    }
    if (/^\d{4}$/.test(p)) {
      anio = Number(p);
      continue;
    }
    const m = Math.max(MESES_ES.indexOf(p), MESES_EN.indexOf(p));
    if (m < 0) return null;
    mes = m + 1;
  }
  if (dia == null || dia < 1 || dia > 31) return null;
  const casa = (d: string) =>
    Number(d.slice(8, 10)) === dia &&
    (mes == null || Number(d.slice(5, 7)) === mes) &&
    (anio == null || Number(d.slice(0, 4)) === anio) &&
    (semana == null || diaSemanaDeDia(d) === semana);
  /* El más cercano: primero de hoy en adelante (las citas son futuras);
     sin el mes, dentro del mes que viene («el lunes 29» que no existe: null). */
  const hasta = mes == null ? 31 : 400;
  for (let i = 0; i <= hasta; i++) {
    const d = sumarDias(hoy, i);
    if (casa(d)) return d;
  }
  for (let i = 1; i <= 31; i++) {
    const d = sumarDias(hoy, -i);
    if (casa(d)) return d;
  }
  return null;
}

/** El idioma en que está escrita una fecha de tarjeta, si se ve. */
function idiomaDeLaFecha(fecha: string): Idioma | null {
  const t = normal(fecha);
  if (/\b(?:today|tomorrow)\b/.test(t)) return 'en';
  if (/\b(?:hoy|manana)\b/.test(t)) return 'es';
  for (const p of t.split(' ')) {
    if (
      MESES_EN.includes(p) ||
      /^(?:mon|tues|wednes|thurs|fri|satur|sun)day$/.test(p)
    ) {
      return 'en';
    }
    if (MESES_ES.includes(p) || DIA_DE_LA_SEMANA.has(p)) return 'es';
  }
  return null;
}

/** «hoy» y «mañana» en los dos idiomas. */
const PALABRA_DEL_DIA: Record<string, Record<Idioma, string>> = {
  hoy: { es: 'hoy', en: 'today' },
  today: { es: 'hoy', en: 'today' },
  manana: { es: 'mañana', en: 'tomorrow' },
  tomorrow: { es: 'mañana', en: 'tomorrow' },
};

/**
 * El día dicho como se dice en el chat («hoy», «mañana», «el lunes 28»,
 * «tomorrow», «Monday 28»), contado desde `hoy`. «hoy» y «mañana» de una
 * tarjeta se quedan como los dice ella (solo cambian de idioma): la
 * tarjeta se hizo con el mismo «hoy». `desde`: el «hoy» con que se
 * escribió la fecha si no es el de ahora (una fecha guardada en la
 * propuesta); entonces se cuenta otra vez. Si no se entiende, tal cual.
 */
function cuandoDe(
  fecha: string | null | undefined,
  hoy: string,
  idioma: Idioma,
  desde?: string | null,
): string | null {
  if (typeof fecha !== 'string' || !fecha.trim()) return null;
  const palabra = PALABRA_DEL_DIA[normal(fecha)];
  if (palabra && (!desde || desde === hoy)) return palabra[idioma];
  const dia = diaDeLaFechaNegocio(fecha, desde || hoy);
  return dia ? fechaRelativa(dia, hoy, idioma) : fecha.trim();
}

/** El día de un instante ISO en la zona, o null. */
function diaDeInstante(
  iso: string | null | undefined,
  zona: string | null | undefined,
): string | null {
  if (!iso || !zona) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  try {
    return diaEnZona(new Date(ms), zona);
  } catch {
    return null;
  }
}

/** «hoy» el día en que se preparó la propuesta (vale VIGENCIA_PROPUESTA_NEGOCIO_MIN). */
function hoyAlPrepararla(p: PropuestaNegocio, zona: string): string | null {
  const vence = Date.parse(p.expiraEn);
  if (Number.isNaN(vence)) return null;
  return diaDeInstante(
    new Date(vence - VIGENCIA_PROPUESTA_NEGOCIO_MIN * 60_000).toISOString(),
    zona,
  );
}

/* ── La tarjeta de una propuesta con las fechas de hoy (RT-07) ── */

/** La misma fecha relativa, rehecha desde `hoy` si ya no dice lo mismo. */
function fechaAlDia(
  fecha: string,
  dia: string | null,
  antes: string | null,
  hoy: string,
): string {
  if (!dia) return fecha;
  const idioma = idiomaDeLaFecha(fecha) ?? 'es';
  /* Si desde que se hizo la tarjeta no ha cambiado («mañana» sigue
     siendo mañana), se queda tal cual, letra a letra. */
  if (
    antes &&
    fechaRelativa(dia, antes, idioma) === fechaRelativa(dia, hoy, idioma)
  ) {
    return fecha;
  }
  return fechaRelativa(dia, hoy, idioma);
}

/**
 * La tarjeta de una propuesta, con sus fechas relativas («hoy»,
 * «mañana») rehechas para hoy: la de un cambio o una cancelación hecha
 * antes de medianoche y enseñada otra vez después ya no dice «mañana»
 * del día que ya es hoy. Las demás, y las que no cambian, tal cual.
 * `zona`, la de su sede.
 */
export function tarjetaConFechasDeHoy(
  tarjeta: TarjetaNegocio,
  propuesta: PropuestaNegocio,
  zona: string,
  ahora = new Date(),
): TarjetaNegocio {
  if ((tarjeta as { propuesta?: unknown }).propuesta !== propuesta.ref) {
    return tarjeta;
  }
  const hoy = diaDeInstante(ahora.toISOString(), zona);
  if (!hoy) return tarjeta;
  const antes = hoyAlPrepararla(propuesta, zona);
  const base = antes ?? hoy;
  if (tarjeta.tipo === 'cambio') {
    const c = propuesta.cambio;
    const diaAntes =
      diaDeInstante(c?.inicioAnterior, zona) ??
      diaDeLaFechaNegocio(tarjeta.antes?.fecha, base);
    const diaDespues = esDiaValido(c?.nuevo?.dia)
      ? c.nuevo.dia
      : diaDeLaFechaNegocio(tarjeta.despues?.fecha, base);
    if (typeof tarjeta.antes?.fecha !== 'string') return tarjeta;
    if (typeof tarjeta.despues?.fecha !== 'string') return tarjeta;
    const fa = fechaAlDia(tarjeta.antes.fecha, diaAntes, antes, hoy);
    const fd = fechaAlDia(tarjeta.despues.fecha, diaDespues, antes, hoy);
    if (fa === tarjeta.antes.fecha && fd === tarjeta.despues.fecha) {
      return tarjeta;
    }
    return {
      ...tarjeta,
      antes: { ...tarjeta.antes, fecha: fa },
      despues: { ...tarjeta.despues, fecha: fd },
    };
  }
  if (tarjeta.tipo === 'cancelacion') {
    if (typeof tarjeta.cita?.fecha !== 'string') return tarjeta;
    const dia = diaDeLaFechaNegocio(tarjeta.cita.fecha, base);
    const f = fechaAlDia(tarjeta.cita.fecha, dia, antes, hoy);
    return f === tarjeta.cita.fecha
      ? tarjeta
      : { ...tarjeta, cita: { ...tarjeta.cita, fecha: f } };
  }
  return tarjeta;
}

/**
 * La fecha de la cita de una propuesta de cancelación o de cambio
 * (`cita.fecha`, relativa al día en que se preparó: «mañana»), contada
 * desde hoy. Para la tarjeta de la cita cancelada cuando el «sí» llega
 * pasada la medianoche. Null si la propuesta no tiene cita.
 */
export function fechaDeLaCitaAlDia(
  propuesta: PropuestaNegocio,
  zona: string,
  ahora = new Date(),
): string | null {
  const fecha = propuesta.cita?.fecha;
  if (typeof fecha !== 'string') return null;
  const hoy = diaDeInstante(ahora.toISOString(), zona);
  if (!hoy) return fecha;
  const antes = hoyAlPrepararla(propuesta, zona);
  const dia =
    diaDeInstante(propuesta.cambio?.inicioAnterior, zona) ??
    diaDeLaFechaNegocio(fecha, antes ?? hoy);
  return fechaAlDia(fecha, dia, antes, hoy);
}

/* ── Lo que dice cada texto ─────────────────────────────────── */

/** Un momento de una cita: el día (ya dicho como en el chat), la hora y con quién. */
interface Momento {
  cuando: string | null;
  hora: string | null;
  profesional: string | null;
}

/** Otra cita que ya tiene el cliente de una reserva nueva. */
interface OtraCita {
  cuando: string | null;
  hora: string;
  servicio: string;
  sede: string | null;
}

type DatosPropuesta =
  | {
      tipo: 'RESERVA';
      cliente: string | null;
      servicio: string | null;
      momento: Momento;
      sede: string | null;
      otras: OtraCita[];
      /** tiene más otras citas que las de `otras` */
      masOtras: boolean;
    }
  | {
      tipo: 'CAMBIO';
      cliente: string | null;
      servicio: string | null;
      antes: Momento | null;
      despues: Momento | null;
    }
  | {
      tipo: 'CANCELACION';
      cliente: string | null;
      servicio: string | null;
      momento: Momento;
    }
  | {
      tipo: 'ALTA_CLIENTE';
      cliente: string | null;
      telefono: string | null;
      email: string | null;
    };

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

const momento = (
  cuando: string | null,
  hora: unknown,
  profesional: unknown,
): Momento => ({ cuando, hora: texto(hora), profesional: texto(profesional) });

const vacio = (m: Momento | null): boolean =>
  !m || (!m.cuando && !m.hora && !m.profesional);

/**
 * Las otras citas del cliente de una reserva nueva, si la propuesta las
 * trae (`otrasCitas`, opcional: { dia, hora, servicio, profesional,
 * sedeNombre }). Lo que no tiene esa forma no cuenta.
 */
function otrasCitasDe(
  p: PropuestaNegocio | null,
  hoy: string,
  idioma: Idioma,
): OtraCita[] {
  const crudas = (p as { otrasCitas?: unknown } | null)?.otrasCitas;
  if (!Array.isArray(crudas)) return [];
  const otras: OtraCita[] = [];
  for (const c of crudas as unknown[]) {
    if (!c || typeof c !== 'object') continue;
    const x = c as Record<string, unknown>;
    const dia = texto(x.dia);
    const hora = texto(x.hora);
    const servicio = texto(x.servicio);
    if (!dia || !hora || !servicio || !/^\d{1,2}:\d{2}$/.test(hora)) continue;
    if (x.profesional != null && typeof x.profesional !== 'string') continue;
    if (x.sedeNombre != null && typeof x.sedeNombre !== 'string') continue;
    otras.push({
      cuando: esDiaValido(dia)
        ? fechaRelativa(dia, hoy, idioma)
        : cuandoDe(dia, hoy, idioma),
      hora,
      servicio,
      sede: texto(x.sedeNombre),
    });
  }
  return otras;
}

/** La tarjeta con la que se enseña cada propuesta. */
const TARJETA_DE: Record<PropuestaNegocio['tipo'], TarjetaNegocio['tipo']> = {
  RESERVA: 'resumen',
  CANCELACION: 'cancelacion',
  CAMBIO: 'cambio',
  ALTA_CLIENTE: 'alta_cliente',
};

/**
 * Lo que dice el texto de una propuesta: de su tarjeta (los nombres y
 * las horas, letra a letra) y de la propuesta (el día exacto y las otras
 * citas del cliente). Con una sola de las dos, lo que haya.
 */
function datosDePropuesta(
  tarjeta: TarjetaNegocio | null,
  propuesta: PropuestaNegocio | null,
  hoy: string,
  zona: string | null,
  idioma: Idioma,
): DatosPropuesta | null {
  /* La propuesta solo cuenta si la tarjeta es suya. */
  const suya =
    !tarjeta ||
    !propuesta ||
    (tarjeta as { propuesta?: unknown }).propuesta === propuesta.ref;
  const p = suya ? propuesta : null;
  const tipo = tarjeta ? null : (p?.tipo ?? null);
  /* El «hoy» con que se escribieron las fechas guardadas en la propuesta. */
  const alPrepararla = p && zona ? hoyAlPrepararla(p, zona) : null;
  if (tarjeta?.tipo === 'resumen' || tipo === 'RESERVA') {
    const t = tarjeta?.tipo === 'resumen' ? tarjeta : null;
    const r = p?.reserva;
    const linea = t?.lineas?.[0];
    const cuando =
      r && esDiaValido(r.dia)
        ? fechaRelativa(r.dia, hoy, idioma)
        : cuandoDe(t?.fecha, hoy, idioma);
    return {
      tipo: 'RESERVA',
      cliente: texto(t?.cliente?.nombre) ?? texto(p?.clienteNombre),
      servicio: texto(linea?.servicio) ?? texto(r?.tramo?.servicio),
      momento: momento(
        cuando,
        linea?.hora ?? r?.hora,
        linea?.profesional ?? r?.tramo?.profesional,
      ),
      sede: texto(t?.sede) ?? texto(r?.sede),
      otras: otrasCitasDe(p, hoy, idioma),
      masOtras:
        (p as { masOtrasCitas?: unknown } | null)?.masOtrasCitas === true,
    };
  }
  if (tarjeta?.tipo === 'cambio' || tipo === 'CAMBIO') {
    const t = tarjeta?.tipo === 'cambio' ? tarjeta : null;
    const c = p?.cambio;
    /* El día exacto, si la propuesta lo sabe; si no, el de la tarjeta. */
    const diaAntes = diaDeInstante(c?.inicioAnterior, zona);
    const cuandoAntes = diaAntes
      ? fechaRelativa(diaAntes, hoy, idioma)
      : t
        ? cuandoDe(t.antes?.fecha, hoy, idioma)
        : cuandoDe(p?.cita?.fecha, hoy, idioma, alPrepararla);
    const cuandoDespues =
      c?.nuevo && esDiaValido(c.nuevo.dia)
        ? fechaRelativa(c.nuevo.dia, hoy, idioma)
        : cuandoDe(t?.despues?.fecha, hoy, idioma);
    const antes = t?.antes
      ? momento(cuandoAntes, t.antes.hora, t.antes.profesional)
      : p?.cita
        ? momento(cuandoAntes, p.cita.hora, p.cita.profesional)
        : null;
    const despues = t?.despues
      ? momento(cuandoDespues, t.despues.hora, t.despues.profesional)
      : c?.nuevo
        ? momento(cuandoDespues, c.nuevo.hora, c.nuevo.profesional)
        : null;
    return {
      tipo: 'CAMBIO',
      cliente: texto(t?.cliente?.nombre) ?? texto(p?.clienteNombre),
      servicio:
        texto(t?.servicio) ?? texto(c?.servicio) ?? texto(p?.cita?.servicio),
      antes: vacio(antes) ? null : antes,
      despues: vacio(despues) ? null : despues,
    };
  }
  if (tarjeta?.tipo === 'cancelacion' || tipo === 'CANCELACION') {
    const t = tarjeta?.tipo === 'cancelacion' ? tarjeta : null;
    const cita = t ? t.cita : p?.cita;
    const cuando = t
      ? cuandoDe(t.cita?.fecha, hoy, idioma)
      : cuandoDe(p?.cita?.fecha, hoy, idioma, alPrepararla);
    return {
      tipo: 'CANCELACION',
      cliente: texto(t?.cliente?.nombre) ?? texto(p?.clienteNombre),
      servicio: texto(cita?.servicio),
      momento: momento(cuando, cita?.hora, null),
    };
  }
  if (tarjeta?.tipo === 'alta_cliente' || tipo === 'ALTA_CLIENTE') {
    const t = tarjeta?.tipo === 'alta_cliente' ? tarjeta : null;
    const a = t ?? p?.alta;
    return {
      tipo: 'ALTA_CLIENTE',
      cliente: texto(a?.nombre) ?? texto(p?.clienteNombre),
      telefono: enmascararTelefono(a?.telefono),
      email: enmascararEmail(a?.email),
    };
  }
  return null;
}

/* ── Cómo se escribe ────────────────────────────────────────── */

/** «mañana» → «de mañana»; «el lunes 28» → «del lunes 28». */
const deLaFecha = (f: string) =>
  f.startsWith('el ') ? `del ${f.slice(3)}` : `de ${f}`;
/** «mañana» → «a mañana»; «el lunes 28» → «al lunes 28» (nunca «a el»). */
const aLaFecha = (f: string) =>
  f.startsWith('el ') ? `al ${f.slice(3)}` : `a ${f}`;
/** «mañana» → «para mañana»; «el lunes 28» → «para el lunes 28». */
const paraLaFecha = (f: string) => `para ${f}`;
/** «today», «tomorrow» tal cual; «Monday 28» → «on Monday 28». */
const enLaFecha = (f: string) =>
  f === 'today' || f === 'tomorrow' ? f : `on ${f}`;

/** «Ana López's» (la posesión en inglés). */
const de = (nombre: string) => `${nombre}'s`;

/** El día junto a su hora y el profesional: «mañana a las 10:00 con Lucia» / «tomorrow at 10:00 with Lucia». */
function momentoEs(
  m: Momento,
  dia: (f: string) => string,
  sinDia: string,
): string {
  const partes: string[] = [];
  if (m.cuando) partes.push(dia(m.cuando));
  if (m.hora)
    partes.push(m.cuando ? `a las ${m.hora}` : `${sinDia} las ${m.hora}`);
  if (m.profesional) partes.push(`con ${m.profesional}`);
  return partes.join(' ');
}

function momentoEn(m: Momento, dia: (f: string) => string): string {
  const partes: string[] = [];
  if (m.cuando) partes.push(dia(m.cuando));
  if (m.hora) partes.push(`at ${m.hora}`);
  if (m.profesional) partes.push(`with ${m.profesional}`);
  return partes.join(' ');
}

/** «Corte de pelo el lunes 28 a las 10:00» / «Haircut on Monday 28 at 10:00». */
function otraEs(o: OtraCita, sede: string | null): string {
  const donde = o.sede && o.sede !== sede ? ` en ${o.sede}` : '';
  return `${o.servicio}${o.cuando ? ` ${o.cuando}` : ''} a las ${o.hora}${donde}`;
}

function otraEn(o: OtraCita, sede: string | null): string {
  const donde = o.sede && o.sede !== sede ? ` at ${o.sede}` : '';
  return `${o.servicio}${o.cuando ? ` ${enLaFecha(o.cuando)}` : ''} at ${o.hora}${donde}`;
}

/** «a, b y c» / «a, b and c»; con más de 3, «a, b, c y 2 más». */
function lista(items: string[], y: string, mas: string): string {
  const vistos = items.slice(0, 3);
  const resto = items.length - vistos.length;
  if (resto > 0) return `${vistos.join(', ')} ${y} ${resto} ${mas}`;
  if (vistos.length === 1) return vistos[0];
  return `${vistos.slice(0, -1).join(', ')} ${y} ${vistos[vistos.length - 1]}`;
}

/**
 * El aviso de que el cliente ya tiene citas: esta reserva crea otra.
 * «Ojo: Ana ya tiene cita de Corte de pelo el lunes 28 a las 10:00; esto
 * crea otra. Si querías moverla, dímelo.»
 */
function avisoDeOtras(
  d: Extract<DatosPropuesta, { tipo: 'RESERVA' }>,
  idioma: Idioma,
): string | null {
  if (d.otras.length === 0) return null;
  const n = d.otras.length;
  if (idioma === 'en') {
    const quien = d.cliente ?? 'This client';
    const items = d.otras.map((o) => otraEn(o, d.sede));
    if (d.masOtras) {
      return `Heads up: ${quien} already has more than ${n === 1 ? 'one appointment' : `${n} appointments`}: ${items.join(', ')} and more; this creates another one. If you meant to move one of them, tell me.`;
    }
    if (n === 1) {
      return `Heads up: ${quien} already has an appointment for ${items[0]}; this creates another one. If you meant to move it, tell me.`;
    }
    return `Heads up: ${quien} already has ${n} appointments: ${lista(
      items,
      'and',
      'more',
    )}; this creates another one. If you meant to move one of them, tell me.`;
  }
  const quien = d.cliente ?? 'Este cliente';
  const items = d.otras.map((o) => otraEs(o, d.sede));
  if (d.masOtras) {
    return `Ojo: ${quien} ya tiene más de ${n === 1 ? 'una cita' : `${n} citas`}: ${items.join(', ')} y más; esto crea otra. Si querías mover una, dímelo.`;
  }
  if (n === 1) {
    return `Ojo: ${quien} ya tiene cita de ${items[0]}; esto crea otra. Si querías moverla, dímelo.`;
  }
  return `Ojo: ${quien} ya tiene ${n} citas: ${lista(
    items,
    'y',
    'más',
  )}; esto crea otra. Si querías mover una, dímelo.`;
}

/** Nueva (se acaba de preparar) o la misma otra vez (vuelve su tarjeta). */
export type ModoTextoPropuesta = 'nueva' | 'otra_vez';

/**
 * La pregunta del final, con el botón que lleva su tarjeta. soloBoton: al
 * lado hay otra cosa que elegir (huecos, varios clientes…), así que un
 * «sí» escrito no confirmaría (la puerta del «sí»): solo el botón.
 */
function pregunta(
  tipo: DatosPropuesta['tipo'],
  idioma: Idioma,
  soloBoton = false,
): string {
  if (soloBoton) {
    if (idioma === 'en') {
      if (tipo === 'CANCELACION') {
        return 'To cancel it, press "Yes, cancel" on its card.';
      }
      const que =
        tipo === 'CAMBIO'
          ? 'the change'
          : tipo === 'ALTA_CLIENTE'
            ? 'the sign-up'
            : 'the booking';
      return `If ${que} looks right, press Confirm on its card.`;
    }
    if (tipo === 'CANCELACION') {
      return 'Para cancelarla, pulsa «Sí, cancelar» en su tarjeta.';
    }
    return tipo === 'CAMBIO'
      ? 'Si el cambio está bien, pulsa Confirmar en su tarjeta.'
      : tipo === 'ALTA_CLIENTE'
        ? 'Si el alta está bien, pulsa Confirmar en su tarjeta.'
        : 'Si la reserva está bien, pulsa Confirmar en su tarjeta.';
  }
  if (idioma === 'en') {
    return tipo === 'CANCELACION'
      ? 'Shall I cancel it? (or press "Yes, cancel")'
      : 'Shall I confirm it? (or press Confirm)';
  }
  if (tipo === 'CANCELACION') return '¿La cancelo? (o pulsa «Sí, cancelar»)';
  return tipo === 'CAMBIO'
    ? '¿Lo confirmo? (o pulsa Confirmar)'
    : '¿La confirmo? (o pulsa Confirmar)';
}

/** «con el teléfono …222 y el email l***@x.es» / «with phone …222 and email l***@x.es». */
function contactos(
  telefono: string | null,
  email: string | null,
  idioma: Idioma,
): string {
  const partes =
    idioma === 'en'
      ? [telefono && `phone ${telefono}`, email && `email ${email}`]
      : [telefono && `el teléfono ${telefono}`, email && `el email ${email}`];
  const hay = partes.filter((x): x is string => !!x);
  if (hay.length === 0) return '';
  return idioma === 'en'
    ? `, with ${hay.join(' and ')}`
    : ` con ${hay.join(' y ')}`;
}

function fraseEs(d: DatosPropuesta, modo: ModoTextoPropuesta): string {
  const yo = modo === 'nueva' ? 'He preparado' : 'Aquí tienes otra vez';
  if (d.tipo === 'RESERVA') {
    const m = momentoEs(d.momento, (f) => f, 'a');
    return `${yo} la reserva${d.servicio ? ` de ${d.servicio}` : ''}${
      d.cliente ? ` para ${d.cliente}` : ''
    }${m ? `, ${m}` : ''}${d.sede ? ` en ${d.sede}` : ''}.`;
  }
  if (d.tipo === 'CAMBIO') {
    const desde = d.antes ? momentoEs(d.antes, deLaFecha, 'de') : '';
    const hasta = d.despues ? momentoEs(d.despues, aLaFecha, 'a') : '';
    const pasa =
      desde || hasta
        ? `: pasa${desde ? ` ${desde}` : ''}${hasta ? ` ${hasta}` : ''}`
        : '';
    return `${yo} el cambio de la cita${d.servicio ? ` de ${d.servicio}` : ''}${
      d.cliente ? ` de ${d.cliente}` : ''
    }${pasa}.`;
  }
  if (d.tipo === 'CANCELACION') {
    const m = momentoEs(d.momento, deLaFecha, 'de');
    return `${yo} la cancelación de la cita${d.servicio ? ` de ${d.servicio}` : ''}${
      d.cliente ? ` de ${d.cliente}` : ''
    }${m ? ` ${m}` : ''}.`;
  }
  return `${yo} el alta${d.cliente ? ` de ${d.cliente}` : ' del cliente'}${contactos(
    d.telefono,
    d.email,
    'es',
  )}.`;
}

function fraseEn(d: DatosPropuesta, modo: ModoTextoPropuesta): string {
  const nueva = modo === 'nueva';
  if (d.tipo === 'RESERVA') {
    const que = `${d.cliente ? `${de(d.cliente)} ` : nueva ? 'the ' : 'the '}${
      d.servicio ? `${d.servicio} ` : ''
    }booking`;
    const m = momentoEn(d.momento, (f) => f);
    const donde = `${m ? `${nueva ? ' ' : ', '}for ${m}` : ''}${d.sede ? ` at ${d.sede}` : ''}`;
    return nueva
      ? `I've prepared ${que}${donde}.`
      : `Here's ${que} again${donde}.`;
  }
  if (d.tipo === 'CAMBIO') {
    const que = `the change to ${d.cliente ? `${de(d.cliente)} ` : 'the '}${
      d.servicio ? `${d.servicio} ` : ''
    }appointment`;
    const desde = d.antes ? momentoEn(d.antes, (f) => f) : '';
    const hasta = d.despues ? momentoEn(d.despues, (f) => f) : '';
    const pasa =
      desde || hasta
        ? `: ${desde ? `from ${desde}` : ''}${desde && hasta ? ' ' : ''}${hasta ? `to ${hasta}` : ''}`
        : '';
    return nueva
      ? `I've prepared ${que}${pasa}.`
      : `Here's ${que} again${pasa}.`;
  }
  if (d.tipo === 'CANCELACION') {
    const que = `the cancellation of ${d.cliente ? `${de(d.cliente)} ` : 'the '}${
      d.servicio ? `${d.servicio} ` : ''
    }appointment`;
    const m = momentoEn(d.momento, enLaFecha);
    return nueva
      ? `I've prepared ${que}${m ? ` ${m}` : ''}.`
      : `Here's ${que} again${m ? `, ${m}` : ''}.`;
  }
  const que = d.cliente
    ? `${de(d.cliente)} sign-up as a client`
    : "the new client's sign-up";
  const con = contactos(d.telefono, d.email, 'en');
  return nueva ? `I've prepared ${que}${con}.` : `Here's ${que} again${con}.`;
}

/**
 * El texto fijo de una propuesta: lo que enseña su tarjeta (el cliente,
 * el servicio, el día junto a su hora, el profesional y la sede; en un
 * cambio, el antes y el después; en un alta, solo contactos
 * enmascarados), el aviso si el cliente ya tiene otras citas y la
 * pregunta con el botón. `hoy`, en la zona de su sede (la misma de la
 * tarjeta); `zona`, esa zona.
 */
export function textoDePropuestaNegocio(p: {
  tarjeta: TarjetaNegocio | null;
  propuesta: PropuestaNegocio | null;
  idioma: Idioma;
  hoy: string;
  zona?: string | null;
  modo: ModoTextoPropuesta;
  /**
   * Lo que hay al lado que se puede elegir, ya dicho (una frase por
   * tarjeta): con algo, la pregunta pide pulsar el botón de la tarjeta.
   */
  alLado?: readonly string[];
}): string | null {
  const datos = datosDePropuesta(
    p.tarjeta,
    p.propuesta,
    p.hoy,
    p.zona ?? null,
    p.idioma,
  );
  if (!datos) return null;
  const frase =
    p.idioma === 'en' ? fraseEn(datos, p.modo) : fraseEs(datos, p.modo);
  const aviso = datos.tipo === 'RESERVA' ? avisoDeOtras(datos, p.idioma) : null;
  const alLado = p.alLado ?? [];
  return [
    frase,
    aviso,
    ...alLado,
    pregunta(datos.tipo, p.idioma, alLado.length > 0),
  ]
    .filter(Boolean)
    .join(' ');
}

/* ── Lo hecho ─────────────────────────────────────────────── */

/** «…222 · l***@x.es» → el teléfono y el email enmascarados, por separado. */
function partesDelContacto(contacto: unknown): {
  telefono: string | null;
  email: string | null;
} {
  const partes = (texto(contacto) ?? '').split('·').map((x) => x.trim());
  return {
    telefono: partes.find((x) => x.startsWith('…')) ?? null,
    email: partes.find((x) => x.includes('@')) ?? null,
  };
}

/**
 * «Hecho: …» de una tarjeta de algo hecho en este turno, con lo que dice
 * ella. Null si no es de algo hecho.
 */
export function textoDeLoHechoNegocio(
  t: TarjetaNegocio,
  idioma: Idioma,
  hoy: string,
): string | null {
  const en = idioma === 'en';
  if (t.tipo === 'confirmada') {
    const c = t.citas?.[0];
    const cliente = texto(t.cliente?.nombre);
    const servicio = texto(c?.servicio);
    const m = momento(cuandoDe(t.fecha, hoy, idioma), c?.hora, c?.profesional);
    const sede = texto(t.sede);
    if (en) {
      const que = `${cliente ? `${de(cliente)} ` : 'the '}${servicio ? `${servicio} ` : ''}appointment`;
      const cuando = momentoEn(m, (f) => f);
      return `Done: I've booked ${que}${cuando ? ` for ${cuando}` : ''}${sede ? ` at ${sede}` : ''}.`;
    }
    const cuando = momentoEs(m, paraLaFecha, 'a');
    return `Hecho: he reservado la cita${servicio ? ` de ${servicio}` : ''}${
      cliente ? ` de ${cliente}` : ''
    }${cuando ? ` ${cuando}` : ''}${sede ? ` en ${sede}` : ''}.`;
  }
  if (t.tipo === 'cancelada') {
    const cliente = texto(t.cliente?.nombre);
    const servicio = texto(t.cita?.servicio);
    const m = momento(cuandoDe(t.cita?.fecha, hoy, idioma), t.cita?.hora, null);
    if (en) {
      const que = `${cliente ? `${de(cliente)} ` : 'the '}${servicio ? `${servicio} ` : ''}appointment`;
      const cuando = momentoEn(m, enLaFecha);
      return `Done: I've cancelled ${que}${cuando ? ` ${cuando}` : ''}.`;
    }
    const cuando = momentoEs(m, deLaFecha, 'de');
    return `Hecho: he cancelado la cita${servicio ? ` de ${servicio}` : ''}${
      cliente ? ` de ${cliente}` : ''
    }${cuando ? ` ${cuando}` : ''}.`;
  }
  if (t.tipo === 'cambiada') {
    const cliente = texto(t.cliente?.nombre);
    const servicio = texto(t.servicio);
    const m = momento(cuandoDe(t.fecha, hoy, idioma), t.hora, t.profesional);
    if (en) {
      const que = `${cliente ? `${de(cliente)} ` : 'the '}${servicio ? `${servicio} ` : ''}appointment`;
      const cuando = momentoEn(m, (f) => f);
      return `Done: I've moved ${que}${cuando ? ` to ${cuando}` : ''}.`;
    }
    const cuando = momentoEs(m, aLaFecha, 'a');
    return `Hecho: he movido la cita${servicio ? ` de ${servicio}` : ''}${
      cliente ? ` de ${cliente}` : ''
    }${cuando ? ` ${cuando}` : ''}.`;
  }
  if (t.tipo === 'cliente_creado') {
    const cliente = texto(t.cliente?.nombre);
    const { telefono, email } = partesDelContacto(t.cliente?.contacto);
    if (en) {
      return `Done: I've added ${cliente ?? 'the client'} as a client${contactos(telefono, email, 'en')}.`;
    }
    return `Hecho: he dado de alta a ${cliente ?? 'el cliente'}${contactos(telefono, email, 'es')}.`;
  }
  return null;
}

/* ── El texto del turno ───────────────────────────────────── */

/** Las tarjetas de algo hecho. */
const DE_LO_HECHO = new Set<string>([
  'confirmada',
  'cancelada',
  'cambiada',
  'cliente_creado',
]);

/** Una tarjeta, leída sin fiarse de su forma. */
type TarjetaAlLado = { tipo?: unknown; clientes?: unknown };

/**
 * ¿Solo informa esta tarjeta al lado de la de una propuesta de ese tipo?
 * Lo ya hecho, un aviso, un único cliente y, al cancelar o mover, la
 * lista de citas de la que sale la cita. Lo demás (huecos, varios
 * clientes, citas al lado de una reserva…) es otra cosa que elegir: con
 * ella al lado, un «sí» escrito no confirma (la puerta del «sí») y el
 * texto fijo pide pulsar el botón de la tarjeta.
 */
export function soloInformaJuntoA(
  t: TarjetaAlLado,
  tipo: PropuestaNegocio['tipo'],
): boolean {
  return (
    DE_LO_HECHO.has(t.tipo as string) ||
    t.tipo === 'aviso' ||
    (t.tipo === 'clientes' &&
      Array.isArray(t.clientes) &&
      t.clientes.length <= 1) ||
    (t.tipo === 'citas' && (tipo === 'CANCELACION' || tipo === 'CAMBIO'))
  );
}

/** Para quién son unos huecos (el cliente, o la cita de quién se mueve). */
export interface ParaLosHuecos {
  cliente: string;
  mover: boolean;
}

/**
 * Una frase fija por cada tarjeta que se puede elegir al lado de la
 * propuesta: que no se pierda lo otro que pidió («También te dejo huecos
 * de Corte el viernes 26 para Bea Ruiz: elige uno en su tarjeta.»).
 */
function fraseAlLado(
  t: TarjetaNegocio,
  idioma: Idioma,
  paraLosHuecos: (refs: string[]) => ParaLosHuecos | null,
): string | null {
  const en = idioma === 'en';
  if (t.tipo === 'huecos') {
    const servicio = texto(t.servicio);
    const fecha = texto(t.fecha);
    const refs = (Array.isArray(t.huecos) ? t.huecos : [])
      .map((h) => texto(h?.ref))
      .filter((r): r is string => !!r);
    const para = refs.length ? paraLosHuecos(refs) : null;
    if (en) {
      const quien = para
        ? para.mover
          ? ` to move ${de(para.cliente)} appointment`
          : ` for ${para.cliente}`
        : '';
      return `I've also left${servicio ? ` ${servicio}` : ''} slots${fecha ? ` ${enLaFecha(fecha)}` : ''}${quien}: pick one on their card.`;
    }
    const quien = para
      ? para.mover
        ? ` para mover la cita de ${para.cliente}`
        : ` para ${para.cliente}`
      : '';
    return `También te dejo huecos${servicio ? ` de ${servicio}` : ''}${fecha ? ` ${fecha}` : ''}${quien}: elige uno en su tarjeta.`;
  }
  if (t.tipo === 'clientes') {
    return en
      ? "I've also listed several clients: pick one on their card."
      : 'También te dejo varios clientes: elige uno en su tarjeta.';
  }
  if (t.tipo === 'citas') {
    return en
      ? "I've also listed the appointments on their card."
      : 'También te dejo las citas en su tarjeta.';
  }
  return null;
}

/**
 * El texto fijo de una respuesta que enseña la tarjeta de una propuesta
 * o la de algo hecho en este turno; null si no enseña ninguna (entonces
 * vale el texto del modelo, con el filtro de siempre). Si hay las dos,
 * primero lo hecho y luego la propuesta nueva. Lo que el dueño confirma
 * nunca lo contradice el texto: sale de la tarjeta.
 *  · `tarjetas`: las que enseña la respuesta, sin las de algo hecho en un
 *    mensaje anterior (un Confirmar repetido).
 *  · `pendiente`: la propuesta que sigue pendiente al acabar el turno; su
 *    tarjeta es la única de propuesta que cuenta.
 *  · `hoy` y `zona`: los de la sede de la propuesta.
 */
export function textoFijoNegocio(e: {
  tarjetas: readonly TarjetaNegocio[];
  pendiente: PropuestaNegocio | null;
  idioma: Idioma;
  hoy: string;
  zona: string;
  /** para quién son los huecos de una tarjeta (por sus refs), si se sabe */
  paraLosHuecos?: (refs: string[]) => ParaLosHuecos | null;
}): string | null {
  const partes: string[] = [];
  for (const t of e.tarjetas) {
    if (!DE_LO_HECHO.has(t.tipo)) continue;
    const hecho = textoDeLoHechoNegocio(t, e.idioma, e.hoy);
    if (hecho) partes.push(hecho);
  }
  const p = e.pendiente;
  const suya = p
    ? e.tarjetas.find(
        (t) =>
          t.tipo === TARJETA_DE[p.tipo] &&
          (t as { propuesta?: unknown }).propuesta === p.ref,
      )
    : undefined;
  if (p && suya) {
    /* Lo otro que se puede elegir al lado: se dice, y entonces solo vale
       su botón (un «sí» escrito no confirmaría). */
    const alLado = e.tarjetas
      .filter((t) => t !== suya && !soloInformaJuntoA(t, p.tipo))
      .map(
        (t) =>
          fraseAlLado(t, e.idioma, e.paraLosHuecos ?? (() => null)) ??
          (e.idioma === 'en'
            ? "I've also left another card to choose from."
            : 'También te dejo otra tarjeta para elegir.'),
      );
    const propuesta = textoDePropuestaNegocio({
      tarjeta: suya,
      propuesta: p,
      idioma: e.idioma,
      hoy: e.hoy,
      zona: e.zona,
      modo: 'nueva',
      alLado,
    });
    if (propuesta) partes.push(propuesta);
  }
  return partes.length ? partes.join(' ') : null;
}

/**
 * Las tarjetas sin la de los huecos de la que sale la propuesta pendiente
 * (su huecoRef): ya está elegido. Con ella al lado, un «sí» escrito no
 * confirmaría.
 */
export function sinLosHuecosDeLaPropuesta(
  tarjetas: readonly TarjetaNegocio[],
  pendiente: PropuestaNegocio | null,
): TarjetaNegocio[] {
  const ref = pendiente?.huecoRef;
  if (!ref) return [...tarjetas];
  return tarjetas.filter(
    (t) =>
      t.tipo !== 'huecos' ||
      !(Array.isArray(t.huecos) ? t.huecos : []).some((h) => h?.ref === ref),
  );
}
