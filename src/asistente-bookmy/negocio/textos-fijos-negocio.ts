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
import { botonDelPanelNegocio } from '../logica/negocio/botones-negocio';
import { esNombreDeMujerNegocio } from '../logica/negocio/consentimiento-negocio';
import {
  DIA_DE_LA_SEMANA,
  diaEnZona,
  diaSemanaDeDia,
  esDiaValido,
  sumarDias,
} from '../logica/tiempo';
import { TarjetaNegocio } from './asistente-negocio.tipos';
import {
  noQuiereMoverla,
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
export function idiomaDeLaFechaNegocio(fecha: unknown): Idioma | null {
  return typeof fecha === 'string' ? idiomaDeLaFecha(fecha) : null;
}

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

/**
 * El día (AAAA-MM-DD) de la cita de una propuesta de cancelación o de
 * cambio: el de su inicio, si lo guarda, o el de su fecha contada desde
 * el día en que se preparó. Null si no se sabe. Para rehacer su tarjeta
 * en otro idioma (FD-11).
 */
export function diaDeLaCitaNegocio(
  propuesta: PropuestaNegocio,
  zona: string,
  ahora = new Date(),
): string | null {
  const hoy = diaDeInstante(ahora.toISOString(), zona);
  if (!hoy) return null;
  return (
    diaDeInstante(propuesta.cambio?.inicioAnterior, zona) ??
    diaDeLaFechaNegocio(
      propuesta.cita?.fecha,
      hoyAlPrepararla(propuesta, zona) ?? hoy,
    )
  );
}

/**
 * El nombre del servicio en ese idioma, si lo trae (`servicioPorIdioma`,
 * opcional: { es?, en? }, en la propuesta o en una de sus otras citas):
 * la tarjeta y el texto que vuelven en otro idioma lo nombran como él
 * (FD-11). Null si no lo trae.
 */
export function servicioEnIdiomaNegocio(
  conNombres: unknown,
  idioma: Idioma,
): string | null {
  const nombres =
    conNombres && typeof conNombres === 'object'
      ? (conNombres as { servicioPorIdioma?: unknown }).servicioPorIdioma
      : null;
  if (!nombres || typeof nombres !== 'object') return null;
  return texto((nombres as Record<string, unknown>)[idioma]);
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
  /** la que esta reserva lleva a otra sede: se cancela después (M1) */
  seCancela: boolean;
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
      /**
       * La sede y el servicio salieron de lo de siempre del cliente, no
       * del mensaje (undécima ronda): el texto lo dice. Solo de su
       * propuesta (con una tarjeta que no es la suya, nada).
       */
      deSiempre: { sede: boolean; servicio: boolean };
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
      /** su sede, si su propuesta la pide (conSuSede, R9B-3) */
      sede: string | null;
    }
  | {
      tipo: 'ALTA_CLIENTE';
      cliente: string | null;
      telefono: string | null;
      email: string | null;
      /** clientes de la cartera muy parecidos (E4): avisa antes de repetir uno */
      parecidos: string[];
    };

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

/** Lo que trae `parecidos` (nombres o { nombre }), sin repetir y como mucho 3. */
function nombresParecidos(crudos: unknown): string[] {
  if (!Array.isArray(crudos)) return [];
  const nombres: string[] = [];
  for (const c of crudos as unknown[]) {
    const nombre =
      typeof c === 'string'
        ? texto(c)
        : c && typeof c === 'object'
          ? texto((c as { nombre?: unknown }).nombre)
          : null;
    if (nombre && !nombres.some((n) => normal(n) === normal(nombre))) {
      nombres.push(nombre);
    }
  }
  return nombres.slice(0, 3);
}

/**
 * Los clientes de la cartera muy parecidos al del alta (E4): `parecidos`,
 * opcional, en la propuesta, en su `alta` o en su tarjeta, con nombres o
 * { nombre }. Lo que no tiene esa forma no cuenta.
 */
function parecidosDelAlta(
  p: PropuestaNegocio | null,
  tarjeta: TarjetaNegocio | null,
): string[] {
  for (const fuente of [p, p?.alta, tarjeta]) {
    const crudos =
      fuente && typeof fuente === 'object'
        ? (fuente as { parecidos?: unknown }).parecidos
        : undefined;
    const nombres = nombresParecidos(crudos);
    if (nombres.length) return nombres;
  }
  return [];
}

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
      /* En el idioma del texto si la cita lo trae («Corte de pelo», no
         «Haircut», en un texto en español: FD-11). */
      servicio: servicioEnIdiomaNegocio(x, idioma) ?? servicio,
      sede: texto(x.sedeNombre),
      seCancela: x.seCancelaDespues === true,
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
      deSiempre: {
        sede: p?.deSiempre?.sede === true,
        servicio: p?.deSiempre?.servicio === true,
      },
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
      /* con otra cita suya a esa hora en otra sede, de cuál es (R9B-3) */
      sede: p?.conSuSede ? texto(cita?.sede) : null,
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
      parecidos: parecidosDelAlta(p, t),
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
 * crea otra. Si querías moverla, dímelo.» Sin `conPista` (ya contestó a
 * esa pista: la misma reserva rehecha a otra hora, o «no la muevas»), sin
 * «Si querías moverla, dímelo»: el aviso se queda, pero no vuelve a
 * invitar a mover la otra cita (FD-01).
 */
function avisoDeOtras(
  d: Extract<DatosPropuesta, { tipo: 'RESERVA' }>,
  idioma: Idioma,
  conPista = true,
): string | null {
  if (d.otras.length === 0) return null;
  /* El primer paso de llevar una de ellas a esta sede (M1): sin la pista
     de mover, que es justo lo que pidió. */
  const esa = d.otras.find((o) => o.seCancela);
  if (esa) return avisoDelPrimerPaso(d, esa, idioma);
  const n = d.otras.length;
  if (idioma === 'en') {
    const quien = d.cliente ?? 'This client';
    const items = d.otras.map((o) => otraEn(o, d.sede));
    const una = (pista: string) =>
      conPista ? ` If you meant to move ${pista}, tell me.` : '';
    if (d.masOtras) {
      return `Heads up: ${quien} already has more than ${n === 1 ? 'one appointment' : `${n} appointments`}: ${items.join(', ')} and more; this creates another one.${una('one of them')}`;
    }
    if (n === 1) {
      return `Heads up: ${quien} already has an appointment for ${items[0]}; this creates another one.${una('it')}`;
    }
    return `Heads up: ${quien} already has ${n} appointments: ${lista(
      items,
      'and',
      'more',
    )}; this creates another one.${una('one of them')}`;
  }
  const quien = d.cliente ?? 'Este cliente';
  const items = d.otras.map((o) => otraEs(o, d.sede));
  const pista = (cual: string) =>
    conPista ? ` Si querías ${cual}, dímelo.` : '';
  if (d.masOtras) {
    return `Ojo: ${quien} ya tiene más de ${n === 1 ? 'una cita' : `${n} citas`}: ${items.join(', ')} y más; esto crea otra.${pista('mover una')}`;
  }
  if (n === 1) {
    return `Ojo: ${quien} ya tiene cita de ${items[0]}; esto crea otra.${pista('moverla')}`;
  }
  return `Ojo: ${quien} ya tiene ${n} citas: ${lista(
    items,
    'y',
    'más',
  )}; esto crea otra.${pista('mover una')}`;
}

/**
 * El «Ojo» de la reserva que es el primer paso de llevar a su sede una
 * cita del cliente de otra (duodécima ronda, M1; vivo 25/12, 3843): esa
 * no se queda, su cancelación va después, con su tarjeta y su «sí».
 * «Ojo: Irene Prueba Modelo ya tiene cita de Manicura semipermanente el
 * martes 29 a las 10:30 en Demo Centro. Cuando confirmes esta, te preparo
 * la cancelación de esa.» Con más citas, dice cuál.
 */
function avisoDelPrimerPaso(
  d: Extract<DatosPropuesta, { tipo: 'RESERVA' }>,
  esa: OtraCita,
  idioma: Idioma,
): string {
  const n = d.otras.length;
  const solo = n === 1 && !d.masOtras;
  if (idioma === 'en') {
    const items = d.otras.map((o) => otraEn(o, d.sede));
    const tiene = solo
      ? `an appointment for ${items[0]}`
      : d.masOtras
        ? `more than ${n === 1 ? 'one appointment' : `${n} appointments`}: ${items.join(', ')} and more`
        : `${n} appointments: ${lista(items, 'and', 'more')}`;
    return `Heads up: ${d.cliente ?? 'This client'} already has ${tiene}. Once you confirm this one, I'll prepare the cancellation of ${
      solo ? 'that one' : `the one for ${otraEn(esa, d.sede)}`
    }.`;
  }
  const items = d.otras.map((o) => otraEs(o, d.sede));
  const tiene = solo
    ? `cita de ${items[0]}`
    : d.masOtras
      ? `más de ${n === 1 ? 'una cita' : `${n} citas`}: ${items.join(', ')} y más`
      : `${n} citas: ${lista(items, 'y', 'más')}`;
  return `Ojo: ${d.cliente ?? 'Este cliente'} ya tiene ${tiene}. Cuando confirmes esta, te preparo la cancelación de ${
    solo ? 'esa' : `la de ${otraEs(esa, d.sede)}`
  }.`;
}

/** El sexo de alguien por su nombre de pila: 'mujer', 'hombre' o null si no se sabe. */
function sexoDe(nombre: string): 'mujer' | 'hombre' | null {
  const mujer = esNombreDeMujerNegocio(nombre);
  return mujer === null ? null : mujer ? 'mujer' : 'hombre';
}

/**
 * El sexo de los parecidos de un alta, si todos lo dicen igual (y es
 * uno solo); si no, null: el texto no lo da por hecho.
 */
function sexoDeLosParecidos(parecidos: string[]): 'mujer' | 'hombre' | null {
  return parecidos.length === 1 ? sexoDe(parecidos[0]) : null;
}

/**
 * El aviso de un alta con un cliente muy parecido en la cartera (E4):
 * «Ojo: ya hay una clienta parecida: Marta Reyes. Si es ella, dímelo y no
 * la doy de alta.» Con el mismo nombre, «con el mismo nombre»; con
 * varios, todos (como mucho 3).
 */
function avisoDeParecidos(
  d: Extract<DatosPropuesta, { tipo: 'ALTA_CLIENTE' }>,
  idioma: Idioma,
): string | null {
  const n = d.parecidos.length;
  if (n === 0) return null;
  const sexo = sexoDeLosParecidos(d.parecidos);
  const mismo =
    n === 1 && !!d.cliente && normal(d.parecidos[0]) === normal(d.cliente);
  if (idioma === 'en') {
    if (n > 1) {
      return `Heads up: there are already clients with similar names: ${lista(d.parecidos, 'and', 'more')}. If it's one of them, tell me and I won't add a new one.`;
    }
    const como = mismo ? 'with the same name' : 'with a similar name';
    const quien = sexo === 'mujer' ? 'her' : sexo === 'hombre' ? 'him' : null;
    return quien
      ? `Heads up: there's already a client ${como}: ${d.parecidos[0]}. If it's ${quien}, tell me and I won't add ${quien}.`
      : `Heads up: there's already a client ${como}: ${d.parecidos[0]}. If it's that person, tell me and I won't add them.`;
  }
  if (n > 1) {
    return `Ojo: ya hay clientes con un nombre parecido: ${lista(d.parecidos, 'y', 'más')}. Si es una de esas personas, dímelo y no hago el alta.`;
  }
  if (sexo === 'mujer') {
    return `Ojo: ya hay una clienta ${mismo ? 'con el mismo nombre' : 'parecida'}: ${d.parecidos[0]}. Si es ella, dímelo y no la doy de alta.`;
  }
  if (sexo === 'hombre') {
    return `Ojo: ya hay un cliente ${mismo ? 'con el mismo nombre' : 'parecido'}: ${d.parecidos[0]}. Si es él, dímelo y no lo doy de alta.`;
  }
  return `Ojo: ya hay un cliente con ${mismo ? 'el mismo nombre' : 'un nombre parecido'}: ${d.parecidos[0]}. Si es esa persona, dímelo y no hago el alta.`;
}

/** Nueva (se acaba de preparar) o la misma otra vez (vuelve su tarjeta). */
export type ModoTextoPropuesta = 'nueva' | 'otra_vez';

/** Lo que cambia la pregunta del final. */
interface ComoPreguntar {
  /**
   * Al lado hay otra cosa que elegir (huecos, varios clientes…): un «sí»
   * escrito no confirmaría (la puerta del «sí»), solo el botón.
   */
  soloBoton?: boolean;
  /**
   * Al lado hay huecos de los que sale otra propuesta: elegir uno antes
   * descarta esta (una propuesta a la vez, FD-10). Se pide confirmar antes.
   */
  antesDeUnHueco?: boolean;
  /**
   * Un alta con un cliente parecido en la cartera (E4): un «sí» suelto
   * tiene que querer decir «dalo de alta igualmente», nunca «es ella».
   * El sexo, si se sabe.
   */
  parecido?: { sexo: 'mujer' | 'hombre' | null } | null;
  /**
   * El idioma del panel (el de la cuenta): el de los nombres de los
   * botones, como los enseña (V10). Por defecto, el del texto.
   */
  panel?: Idioma;
}

/** «antes de elegir un hueco: al elegirlo, esta se descarta» / «before picking a slot…». */
function antesDeElegir(tipo: DatosPropuesta['tipo'], idioma: Idioma): string {
  if (idioma === 'en') {
    const cual =
      tipo === 'CAMBIO'
        ? 'this change'
        : tipo === 'CANCELACION'
          ? 'this cancellation'
          : tipo === 'ALTA_CLIENTE'
            ? 'this sign-up'
            : 'this booking';
    return ` before picking a slot: picking one drops ${cual}`;
  }
  const cual =
    tipo === 'CAMBIO'
      ? 'este cambio'
      : tipo === 'CANCELACION'
        ? 'esta cancelación'
        : tipo === 'ALTA_CLIENTE'
          ? 'el alta'
          : 'esta reserva';
  return ` antes de elegir un hueco: al elegirlo, ${cual} se descarta`;
}

/**
 * La pregunta del final, con el botón que lleva su tarjeta (ver
 * ComoPreguntar). Con un parecido, la pregunta es «¿la doy de alta
 * igualmente?»: así un «sí» escrito no se confunde con «sí, es ella».
 */
function pregunta(
  tipo: DatosPropuesta['tipo'],
  idioma: Idioma,
  como: ComoPreguntar = {},
): string {
  const en = idioma === 'en';
  const parecido = tipo === 'ALTA_CLIENTE' ? (como.parecido ?? null) : null;
  /* Los botones, con el nombre que les pone el panel (V10, msg 3492). */
  const confirmar = botonDelPanelNegocio('confirmar', idioma, como.panel);
  const siCancelar = botonDelPanelNegocio('siCancelar', idioma, como.panel);
  if (como.soloBoton) {
    const antes = como.antesDeUnHueco ? antesDeElegir(tipo, idioma) : '';
    if (en) {
      if (tipo === 'CANCELACION') {
        return `To cancel it, press ${siCancelar} on its card${antes}.`;
      }
      const que =
        tipo === 'CAMBIO'
          ? 'the change'
          : tipo === 'ALTA_CLIENTE'
            ? 'the sign-up'
            : 'the booking';
      if (parecido) {
        return `If it's someone else and ${que} looks right, press ${confirmar} on its card${antes}.`;
      }
      return `If ${que} looks right, press ${confirmar} on its card${antes}.`;
    }
    if (tipo === 'CANCELACION') {
      return `Para cancelarla, pulsa ${siCancelar} en su tarjeta${antes}.`;
    }
    if (parecido) {
      return `Si es otra persona y el alta está bien, pulsa ${confirmar} en su tarjeta${antes}.`;
    }
    return tipo === 'CAMBIO'
      ? `Si el cambio está bien, pulsa ${confirmar} en su tarjeta${antes}.`
      : tipo === 'ALTA_CLIENTE'
        ? `Si el alta está bien, pulsa ${confirmar} en su tarjeta${antes}.`
        : `Si la reserva está bien, pulsa ${confirmar} en su tarjeta${antes}.`;
  }
  if (parecido) {
    if (en) {
      const quien =
        parecido.sexo === 'mujer'
          ? ['her', 'her']
          : parecido.sexo === 'hombre'
            ? ['him', 'him']
            : null;
      return quien
        ? `If it's not ${quien[0]}, shall I add ${quien[1]} anyway? (or press ${confirmar})`
        : `If it's someone else, shall I add them anyway? (or press ${confirmar})`;
    }
    return parecido.sexo === 'mujer'
      ? `Si no es ella, ¿la doy de alta igualmente? (o pulsa ${confirmar})`
      : parecido.sexo === 'hombre'
        ? `Si no es él, ¿lo doy de alta igualmente? (o pulsa ${confirmar})`
        : `Si es otra persona, ¿hago el alta igualmente? (o pulsa ${confirmar})`;
  }
  if (en) {
    return tipo === 'CANCELACION'
      ? `Shall I cancel it? (or press ${siCancelar})`
      : `Shall I confirm it? (or press ${confirmar})`;
  }
  if (tipo === 'CANCELACION') return `¿La cancelo? (o pulsa ${siCancelar})`;
  return tipo === 'CAMBIO'
    ? `¿Lo confirmo? (o pulsa ${confirmar})`
    : `¿La confirmo? (o pulsa ${confirmar})`;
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
    /* lo de siempre del cliente, dicho (undécima ronda): «de Manicura, su
       servicio de siempre, para David…», «… en Demo Centro, donde suele
       venir» */
    const resto = `${d.cliente ? ` para ${d.cliente}` : ''}${m ? `, ${m}` : ''}${
      d.sede
        ? ` en ${d.sede}${d.deSiempre.sede ? ', donde suele venir' : ''}`
        : ''
    }`;
    const deSiempre =
      d.servicio && d.deSiempre.servicio
        ? `, su servicio de siempre${resto ? ',' : ''}`
        : '';
    return `${yo} la reserva${d.servicio ? ` de ${d.servicio}${deSiempre}` : ''}${resto}.`;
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
    }${m ? ` ${m}` : ''}${d.sede ? ` en ${d.sede}` : ''}.`;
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
      d.servicio ? `${d.deSiempre.servicio ? 'usual ' : ''}${d.servicio} ` : ''
    }booking`;
    const m = momentoEn(d.momento, (f) => f);
    /* «at Demo Centro, where she usually goes» (undécima ronda) */
    const suele = () => {
      const sexo = d.cliente ? sexoDe(d.cliente) : null;
      return sexo === 'mujer'
        ? 'where she usually goes'
        : sexo === 'hombre'
          ? 'where he usually goes'
          : 'where they usually go';
    };
    const donde = `${m ? `${nueva ? ' ' : ', '}for ${m}` : ''}${
      d.sede ? ` at ${d.sede}${d.deSiempre.sede ? `, ${suele()}` : ''}` : ''
    }`;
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
    const sede = d.sede ? ` at ${d.sede}` : '';
    return nueva
      ? `I've prepared ${que}${m ? ` ${m}` : ''}${sede}.`
      : `Here's ${que} again${m ? `, ${m}` : ''}${sede}.`;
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
  /**
   * Al lado hay huecos de los que saldría otra propuesta: la pregunta
   * pide confirmar esta antes de elegir uno (al elegirlo, esta se
   * descarta: FD-10).
   */
  antesDeUnHueco?: boolean;
  /**
   * false: ya contestó a la pista de mover la otra cita (la misma reserva
   * rehecha a otra hora, «no la muevas»): el aviso «Ojo» va sin «Si
   * querías moverla, dímelo» (FD-01). Por defecto, con ella.
   */
  pistaDeMover?: boolean;
  /**
   * Su mensaje pedía además otra cosa que aún no sale (la manicura de un
   * cliente que se da de alta): se dice que se sigue con ello (FL-13).
   */
  restoDelPedido?: boolean;
  /**
   * El idioma del panel (el de la cuenta): el de los nombres de los
   * botones, como los enseña (V10). Por defecto, el del texto.
   */
  panel?: Idioma;
}): string | null {
  const datos = datosDePropuesta(
    p.tarjeta,
    p.propuesta,
    p.hoy,
    p.zona ?? null,
    p.idioma,
  );
  if (!datos) return null;
  const en = p.idioma === 'en';
  const frase = en ? fraseEn(datos, p.modo) : fraseEs(datos, p.modo);
  const aviso =
    datos.tipo === 'RESERVA'
      ? avisoDeOtras(datos, p.idioma, p.pistaDeMover !== false)
      : datos.tipo === 'ALTA_CLIENTE'
        ? avisoDeParecidos(datos, p.idioma)
        : null;
  const alLado = p.alLado ?? [];
  const resto =
    p.restoDelPedido && alLado.length === 0
      ? en
        ? `Once you confirm ${
            {
              RESERVA: 'the booking',
              CAMBIO: 'the change',
              CANCELACION: 'the cancellation',
              ALTA_CLIENTE: 'the sign-up',
            }[datos.tipo]
          }, I'll carry on with the rest of what you asked.`
        : `Cuando confirmes ${
            {
              RESERVA: 'la reserva',
              CAMBIO: 'el cambio',
              CANCELACION: 'la cancelación',
              ALTA_CLIENTE: 'el alta',
            }[datos.tipo]
          }, sigo con lo demás que me pediste.`
      : null;
  const parecido =
    datos.tipo === 'ALTA_CLIENTE' && datos.parecidos.length
      ? { sexo: sexoDeLosParecidos(datos.parecidos) }
      : null;
  return [
    frase,
    aviso,
    ...alLado,
    resto,
    pregunta(datos.tipo, p.idioma, {
      soloBoton: alLado.length > 0,
      antesDeUnHueco: alLado.length > 0 && p.antesDeUnHueco === true,
      parecido,
      panel: p.panel,
    }),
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
 * ella. Null si no es de algo hecho. `conSuSede`: la de una cancelación
 * dice su sede, como su propuesta («… a las 12:00 en Demo Centro.»): el
 * cliente tiene otra cita a esa hora en otra sede (revisión H5).
 */
export function textoDeLoHechoNegocio(
  t: TarjetaNegocio,
  idioma: Idioma,
  hoy: string,
  o: { conSuSede?: boolean } = {},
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
    const sede = o.conSuSede ? texto(t.cita?.sede) : null;
    if (en) {
      const que = `${cliente ? `${de(cliente)} ` : 'the '}${servicio ? `${servicio} ` : ''}appointment`;
      const cuando = momentoEn(m, enLaFecha);
      return `Done: I've cancelled ${que}${cuando ? ` ${cuando}` : ''}${sede ? ` at ${sede}` : ''}.`;
    }
    const cuando = momentoEs(m, deLaFecha, 'de');
    return `Hecho: he cancelado la cita${servicio ? ` de ${servicio}` : ''}${
      cliente ? ` de ${cliente}` : ''
    }${cuando ? ` ${cuando}` : ''}${sede ? ` en ${sede}` : ''}.`;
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

/**
 * Tras confirmar la reserva que era el primer paso de llevar a su sede
 * una cita del cliente de otra (duodécima ronda, M1), la pregunta del
 * segundo paso: «¿Te preparo ahora la cancelación de su cita del martes
 * 29 a las 10:30 en Demo Centro?». Solo pregunta: la cancelación va con
 * su tarjeta y su «sí». `cita`, la que se cancela (dia, hora y
 * sedeNombre); `hoy`, en la zona de su sede. Null si no trae el día y la
 * hora.
 */
export function textoNegocioOfreceCancelar(
  cita: unknown,
  idioma: Idioma,
  hoy: string,
): string | null {
  if (!cita || typeof cita !== 'object') return null;
  const x = cita as Record<string, unknown>;
  const dia = texto(x.dia);
  const hora = texto(x.hora);
  if (!dia || !hora || !esDiaValido(dia)) return null;
  const cuando = fechaRelativa(dia, hoy, idioma);
  const sede = texto(x.sedeNombre);
  if (idioma === 'en') {
    return `Shall I now prepare the cancellation of their appointment ${enLaFecha(cuando)} at ${hora}${sede ? ` at ${sede}` : ''}?`;
  }
  return `¿Te preparo ahora la cancelación de su cita ${deLaFecha(cuando)} a las ${hora}${sede ? ` en ${sede}` : ''}?`;
}

/**
 * «Cancélala y avísala», ya hecho: a quién avisa Bookmy y a quién no. De una
 * cita cancelada o movida desde el panel avisa a su cliente, en la app
 * (AppointmentService.notifyClientAboutChange); de una reserva nueva, solo al
 * equipo (notifyNewReservation). El mensaje se lo escribe si lo quiere: ya se
 * sabe que está hecho.
 */
export function textoNegocioQuienAvisa(
  hecho: 'RESERVA' | 'CANCELACION' | 'CAMBIO',
  idioma: Idioma,
): string {
  if (hecho === 'RESERVA') {
    return idioma === 'en'
      ? "Bookmy doesn't notify the client about a new booking. If you want, I'll write the message for you to send."
      : 'De una reserva nueva, Bookmy no avisa al cliente. Si quieres, te escribo el mensaje para que se lo mandes.';
  }
  return idioma === 'en'
    ? "They'll get a notice in the Bookmy app. If you also want to send them a message, I'll write it for you."
    : 'Le llega un aviso en la app de Bookmy. Si además quieres mandarle un mensaje, te lo escribo.';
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
  /** false: sin «también» (no hay propuesta al lado) */
  tambien = true,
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
      return `I've ${tambien ? 'also ' : ''}left${servicio ? ` ${servicio}` : ''} slots${fecha ? ` ${enLaFecha(fecha)}` : ''}${quien}: pick one on their card.`;
    }
    const quien = para
      ? para.mover
        ? ` para mover la cita de ${para.cliente}`
        : ` para ${para.cliente}`
      : '';
    return `${tambien ? 'También te dejo' : 'Te dejo'} huecos${servicio ? ` de ${servicio}` : ''}${fecha ? ` ${fecha}` : ''}${quien}: elige uno en su tarjeta.`;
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

/** Las refs de los huecos de una tarjeta de huecos. */
function refsDeLosHuecos(t: TarjetaNegocio): string[] {
  if (t.tipo !== 'huecos') return [];
  return (Array.isArray(t.huecos) ? t.huecos : [])
    .map((h) => texto(h?.ref))
    .filter((r): r is string => !!r);
}

/** De qué es cada tarjeta de algo hecho. */
const TIPO_DE_LO_HECHO: Record<string, PropuestaNegocio['tipo']> = {
  confirmada: 'RESERVA',
  cancelada: 'CANCELACION',
  cambiada: 'CAMBIO',
  cliente_creado: 'ALTA_CLIENTE',
};

/** Las tarjetas que llevan Confirmar (las de una propuesta). */
const DE_PROPUESTA = new Set<string>(Object.values(TARJETA_DE));

/** ¿Es la tarjeta de una propuesta (la que lleva Confirmar)? */
export const esTarjetaDePropuestaNegocio = (t: TarjetaNegocio): boolean =>
  DE_PROPUESTA.has(t.tipo);

/** La frase de una tarjeta que se puede elegir al lado (o la genérica). */
function fraseDeLoDeAlLado(
  t: TarjetaNegocio,
  idioma: Idioma,
  paraLosHuecos: (refs: string[]) => ParaLosHuecos | null,
): string {
  return (
    fraseAlLado(t, idioma, paraLosHuecos) ??
    (idioma === 'en'
      ? "I've also left another card to choose from."
      : 'También te dejo otra tarjeta para elegir.')
  );
}

/** Las tarjetas que se eligen o se miran, en el orden en que salen. */
const LO_QUE_SE_ELIGE = ['clientes', 'citas', 'huecos'] as const;

/**
 * Qué es cada tarjeta que se puede elegir o mirar en una respuesta sin
 * propuesta ni nada hecho (la de un turno cortado: prueba en vivo del
 * 23/12, S4 y L08). Una frase por tipo, de su última tarjeta, como las
 * enseña el chat (ordenarTarjetasNegocio): el cliente que encontró (o
 * que elija uno), las citas con sus botones y los huecos con su
 * servicio, su día y para quién («Te dejo huecos de Corte el lunes 28
 * para David Ortiz: elige uno en su tarjeta.»). Vacío si no hay nada.
 */
export function frasesDeLasTarjetasNegocio(
  tarjetas: readonly TarjetaNegocio[],
  idioma: Idioma,
  paraLosHuecos: (refs: string[]) => ParaLosHuecos | null = () => null,
  /** el idioma del panel (el de la cuenta): el de los botones (V10) */
  panel: Idioma = idioma,
): string[] {
  const en = idioma === 'en';
  const frases: string[] = [];
  for (const tipo of LO_QUE_SE_ELIGE) {
    const t = [...tarjetas].reverse().find((x) => x.tipo === tipo);
    if (t?.tipo === 'clientes') {
      const nombres = (Array.isArray(t.clientes) ? t.clientes : [])
        .map((c) => texto(c?.nombre))
        .filter((n): n is string => !!n);
      if (nombres.length === 1) {
        frases.push(
          en ? `I found ${nombres[0]}.` : `He encontrado a ${nombres[0]}.`,
        );
      } else if (nombres.length > 1) {
        frases.push(
          en
            ? 'I found several clients: pick one on their card.'
            : 'He encontrado varios clientes: elige uno en su tarjeta.',
        );
      }
    } else if (t?.tipo === 'citas') {
      const citas: unknown[] = Array.isArray(t.citas) ? t.citas : [];
      /* Como el panel (sePuedeCambiar): Mover y Cancelar, salvo en las que
         no se pueden cambiar, con el nombre que les pone (V10). */
      const conBotones = citas.some(
        (c) => (c as { modificable?: unknown } | null)?.modificable !== false,
      );
      const mover = botonDelPanelNegocio('mover', idioma, panel);
      const cancelar = botonDelPanelNegocio('cancelar', idioma, panel);
      if (citas.length) {
        frases.push(
          en
            ? `I've left the appointments I found on their card${conBotones ? `; the ones that can still be changed have ${mover} and ${cancelar}` : ''}.`
            : `Te dejo las citas que he encontrado en su tarjeta${conBotones ? `; las que se pueden cambiar llevan ${mover} y ${cancelar}` : ''}.`,
        );
      }
    } else if (t?.tipo === 'huecos' && refsDeLosHuecos(t).length) {
      /* La misma de al lado de una propuesta, sin «también». */
      const frase = fraseAlLado(t, idioma, paraLosHuecos, false);
      if (frase) frases.push(frase);
    }
  }
  return frases;
}

/* ── La propuesta que se descarta al preparar otra (E6) ──────── */

/** Una propuesta leída sin fiarse de su forma (la descartada, la que ya no está). */
interface PropuestaLeida {
  ref: string | null;
  tipo: PropuestaNegocio['tipo'] | null;
  turno: number | null;
  clienteId: number | null;
  clienteNombre: string | null;
  servicioId: number | null;
  servicio: string | null;
  /** RESERVA: su día (AAAA-MM-DD) */
  dia: string | null;
  /** CANCELACION y CAMBIO: la cita */
  citaId: number | null;
  /** RESERVA: llevaba el aviso «Ojo» de sus otras citas */
  conAviso: boolean;
}

const TIPOS_DE_PROPUESTA = new Set<string>(Object.keys(TARJETA_DE));

const objeto = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
const numero = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

function leerPropuesta(v: unknown): PropuestaLeida | null {
  const x = objeto(v);
  if (!x) return null;
  const tipo =
    typeof x.tipo === 'string' && TIPOS_DE_PROPUESTA.has(x.tipo)
      ? (x.tipo as PropuestaNegocio['tipo'])
      : null;
  if (!tipo) return null;
  const reserva = objeto(x.reserva);
  const tramo = objeto(reserva?.tramo);
  const cliente = objeto(x.cliente);
  const otras = x.otrasCitas;
  return {
    ref: texto(x.ref),
    tipo,
    turno: numero(x.turno),
    clienteId: numero(x.clienteId) ?? numero(cliente?.id),
    clienteNombre:
      texto(x.clienteNombre) ??
      texto(cliente?.nombre) ??
      texto(objeto(x.alta)?.nombre),
    servicioId: numero(tramo?.servicioId),
    servicio:
      texto(tramo?.servicio) ??
      texto(objeto(x.cambio)?.servicio) ??
      texto(objeto(x.cita)?.servicio) ??
      /* una propuesta descartada o la que la sustituyó, como se apuntan */
      texto(x.servicio),
    dia: texto(reserva?.dia),
    citaId: numero(x.citaId),
    conAviso: Array.isArray(otras) && otras.length > 0,
  };
}

/** ¿Es del mismo cliente? Por su id si los dos lo tienen; si no, por el nombre. */
function mismoCliente(a: PropuestaLeida, b: PropuestaLeida): boolean {
  if (a.clienteId != null && b.clienteId != null) {
    return a.clienteId === b.clienteId;
  }
  if (a.clienteNombre && b.clienteNombre) {
    return normal(a.clienteNombre) === normal(b.clienteNombre);
  }
  return true;
}

/**
 * ¿La propuesta que se descarta es otra cosa que la nueva (otro cliente,
 * otro tipo, otro servicio, otra cita, otra persona que dar de alta, u
 * otro día preparado en el mismo turno)? Entonces el dueño la pidió y la
 * pierde: el texto lo dice. La misma rehecha (otra hora u otro
 * profesional, un alta con el nombre corregido), no.
 */
function esOtraCosa(v: PropuestaLeida, n: PropuestaLeida): boolean {
  if (v.ref && v.ref === n.ref) return false;
  /* Cancelar o mover la misma cita: cambió de idea sobre ella. */
  const deUnaCita = (x: PropuestaLeida) =>
    x.tipo === 'CANCELACION' || x.tipo === 'CAMBIO';
  if (deUnaCita(v) && deUnaCita(n) && v.citaId != null) {
    return v.citaId !== n.citaId;
  }
  if (v.tipo !== n.tipo) return true;
  if (v.tipo === 'ALTA_CLIENTE') {
    /* Con el nombre corregido («Reyez» → «Reyes») es la misma; con otro
       nombre de pila, otra persona. */
    const pila = (x: PropuestaLeida) =>
      normal(x.clienteNombre ?? '').split(' ')[0] ?? '';
    return !!pila(v) && !!pila(n) && pila(v) !== pila(n);
  }
  if (!mismoCliente(v, n)) return true;
  if (v.tipo === 'RESERVA') {
    const otroServicio =
      v.servicioId != null && n.servicioId != null
        ? v.servicioId !== n.servicioId
        : !!v.servicio &&
          !!n.servicio &&
          normal(v.servicio) !== normal(n.servicio);
    if (otroServicio) return true;
    /* Dos días en el mismo turno: le pidió dos reservas. */
    return (
      v.turno != null &&
      v.turno === n.turno &&
      !!v.dia &&
      !!n.dia &&
      v.dia !== n.dia
    );
  }
  return v.citaId != null && n.citaId != null && v.citaId !== n.citaId;
}

/** «la reserva de Ana Molina», «el cambio de la cita de Ana Molina»… (con el servicio, si hace falta distinguirla). */
function queEsLaPropuesta(
  v: PropuestaLeida,
  idioma: Idioma,
  conServicio = false,
): string {
  const cliente = v.clienteNombre;
  const servicio = conServicio ? v.servicio : null;
  if (idioma === 'en') {
    const suya = cliente
      ? `${de(cliente)} ${servicio ? `${servicio} ` : ''}appointment`
      : `the ${servicio ? `${servicio} ` : ''}appointment`;
    switch (v.tipo) {
      case 'CANCELACION':
        return `the cancellation of ${suya}`;
      case 'CAMBIO':
        return `the change to ${suya}`;
      case 'ALTA_CLIENTE':
        return cliente ? `the sign-up for ${cliente}` : 'the sign-up';
      default:
        return `the ${servicio ? `${servicio} ` : ''}booking${cliente ? ` for ${cliente}` : ''}`;
    }
  }
  const deLaCita = `de la cita${servicio ? ` de ${servicio}` : ''}${cliente ? ` de ${cliente}` : ''}`;
  switch (v.tipo) {
    case 'CANCELACION':
      return `la cancelación ${deLaCita}`;
    case 'CAMBIO':
      return `el cambio ${deLaCita}`;
    case 'ALTA_CLIENTE':
      return `el alta${cliente ? ` de ${cliente}` : ''}`;
    default:
      return servicio
        ? `la reserva de ${servicio}${cliente ? ` para ${cliente}` : ''}`
        : `la reserva${cliente ? ` de ${cliente}` : ''}`;
  }
}

const conMayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * «La reserva de Ana Molina que preparé queda descartada; si la quieres,
 * dímelo.» (E6, FD-10): al preparar otra, la que estaba pendiente se
 * pierde (una propuesta a la vez). Del mismo cliente, con el servicio.
 */
function avisoDeDescarte(
  v: PropuestaLeida,
  n: PropuestaLeida,
  idioma: Idioma,
): string {
  const que = queEsLaPropuesta(v, idioma, mismoCliente(v, n));
  if (idioma === 'en') {
    return `${conMayuscula(que)} that I prepared is dropped; if you still want it, tell me.`;
  }
  return v.tipo === 'CAMBIO'
    ? `${conMayuscula(que)} que preparé queda descartado; si lo quieres, dímelo.`
    : `${conMayuscula(que)} que preparé queda descartada; si la quieres, dímelo.`;
}

/**
 * La propuesta que rechazó por escrito en este mensaje («olvida lo de
 * Ana»): «La reserva de Ana Molina queda descartada, como me dijiste.»
 * (R5M-03). Null si no se sabe qué propuesta era.
 */
export function textoNegocioRechazada(
  propuesta: unknown,
  idioma: Idioma,
): string | null {
  const v = leerPropuesta(propuesta);
  if (!v) return null;
  const que = conMayuscula(queEsLaPropuesta(v, idioma));
  if (idioma === 'en') return `${que} is dropped, as you asked.`;
  return v.tipo === 'CAMBIO'
    ? `${que} queda descartado, como me dijiste.`
    : `${que} queda descartada, como me dijiste.`;
}

/**
 * La propuesta de un turno anterior que sigue pendiente, sin su tarjeta
 * en este turno: «La reserva de Ana López sigue pendiente de tu
 * confirmación.» (R6B-4). Null si no se sabe qué propuesta es.
 */
export function textoNegocioSiguePendiente(
  propuesta: unknown,
  idioma: Idioma,
): string | null {
  const v = leerPropuesta(propuesta);
  if (!v) return null;
  const que = conMayuscula(queEsLaPropuesta(v, idioma));
  return idioma === 'en'
    ? `${que} is still waiting for your confirmation.`
    : `${que} sigue pendiente de tu confirmación.`;
}

/** Un texto sin tildes, en minúsculas. */
const plano = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * ¿Ya contestó su mensaje a «Si querías moverla, dímelo»? «No la
 * muevas», o un «sí, pero» con otra hora, otro día u otro profesional
 * («Sí, pero a las 11»): quiere esta reserva con otro dato, no mover la
 * otra cita (FD-01). Con palabras de mover («sí, pero muévela»), no.
 */
function yaContestoALaPista(mensaje: string | null | undefined): boolean {
  if (typeof mensaje !== 'string' || !mensaje.trim()) return false;
  if (noQuiereMoverla(mensaje)) return true;
  const t = plano(mensaje).trim();
  if (
    /\b(?:mueve\w*|muev\w*|mover\w*|cambia(?:la|le|r)?|reprograma\w*|pasa(?:la|le)|move\w*|reschedul\w*)\b/.test(
      t,
    )
  ) {
    return false;
  }
  return /^[^\p{L}\p{N}]*(?:si|vale|ok|okay|dale|venga|claro|yes|yeah|yep|sure)\b[^\p{L}\p{N}]*(?:pero|but|mejor|better|rather)\b/u.test(
    t,
  );
}

/**
 * ¿Pide su mensaje, además del alta, una reserva, huecos, un día o una
 * hora («dala de alta y ponle una manicura el lunes x la tarde»)? Sin sus
 * contactos, que no cuentan. Para decir que se sigue con lo demás (FL-13).
 */
export function pideAlgoMasQueElAlta(
  mensaje: string | null | undefined,
): boolean {
  if (typeof mensaje !== 'string' || !mensaje.trim()) return false;
  const t = plano(mensaje)
    /* sin emails ni teléfonos (sus cifras parecen horas) */
    .replace(/\S+@\S+/g, ' ')
    .replace(/\+?\d[\d\s.-]{5,}\d/g, ' ')
    .replace(/\bmas tarde\b/g, ' ');
  return /\b(?:reserv\w*|cita|citas|hueco|huecos|pon(?:le|la|lo|sela|selo)|apunta(?:le|la|lo)?|agenda(?:le|la|lo|r)|busca(?:le|la|lo)|mira(?:le|la|lo)|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|semana|(?:por|x) la tarde|a las \d{1,2}|\d{1,2}[:.]\d{2}|book(?!my)\w*|appointment\w*|slots?|schedule\w*|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|morning|afternoon|evening|at \d{1,2})\b/.test(
    t,
  );
}

/**
 * La pregunta de lo de siempre a un cliente sin sede o sin servicio de
 * siempre (uno nuevo) cuando el mensaje no los dice: la que se le manda
 * hacer al modelo («¿En qué sede le reservo a Lola Nunez: Demo Centro o
 * Demo Playa?»). Tras confirmar su alta, la hace el texto fijo (R8A-7).
 * Nunca es de sí o no: un «sí» no confirma nada con ella.
 */
export interface PreguntaDeSiempreNegocio {
  nombre: string;
  /** «le reservo» si pidió reservar; si no, «le busco huecos» */
  verbo: 'reservo' | 'busco';
  /** pregunta el servicio (y, con `sedes`, también la sede) */
  servicio: boolean;
  /** las sedes para elegir (vacío si la sede no se pregunta) */
  sedes: readonly string[];
}

export function textoNegocioPreguntaDeSiempre(
  p: PreguntaDeSiempreNegocio,
  idioma: Idioma,
): string {
  const ultima = p.sedes.length - 1;
  const conO = (o: string) =>
    ultima > 0
      ? `${p.sedes.slice(0, ultima).join(', ')} ${o} ${p.sedes[ultima]}`
      : (p.sedes[0] ?? '');
  if (idioma === 'en') {
    const sedes = conO('or');
    /* «busco»: los huecos de un servicio, no un servicio (R9B-8) */
    if (p.servicio && p.verbo === 'busco') {
      return sedes
        ? `For which service and at which location should I look for slots for ${p.nombre}: ${sedes}?`
        : `For which service should I look for slots for ${p.nombre}?`;
    }
    if (p.servicio) {
      return `Which service should I book for ${p.nombre}${sedes ? `, and at which location: ${sedes}` : ''}?`;
    }
    return p.verbo === 'reservo'
      ? `Which location should I book ${p.nombre} at: ${sedes}?`
      : `Which location should I look for slots for ${p.nombre} at: ${sedes}?`;
  }
  const sedes = conO('o');
  if (p.servicio) {
    const pregunta =
      p.verbo === 'reservo'
        ? `¿Qué servicio le reservo a ${p.nombre}`
        : `¿De qué servicio le busco huecos a ${p.nombre}`;
    return `${pregunta}${sedes ? `, y en qué sede: ${sedes}` : ''}?`;
  }
  return p.verbo === 'reservo'
    ? `¿En qué sede le reservo a ${p.nombre}: ${sedes}?`
    : `¿En qué sede le busco huecos a ${p.nombre}: ${sedes}?`;
}

/**
 * Pidió huecos (o una reserva) con alguien de su equipo, que el modelo
 * buscó como cliente, y nadie ha dicho el servicio (prueba en vivo del
 * 25/12 por la noche, H1, 3978-3979): de cuál, sin ofrecer el alta.
 */
export function textoNegocioServicioConElProfesional(
  nombre: string,
  idioma: Idioma,
): string {
  return idioma === 'en'
    ? `For which service should I look for slots with ${nombre}?`
    : `¿De qué servicio te busco huecos con ${nombre}?`;
}

/** Un tratamiento con su punto al final de un trozo: «la Sra.», «el Dr.», «Mr.». */
const TRATAMIENTO_CON_PUNTO =
  /(?:^|[^\p{L}])(?:sr|sra|srta|sres|sras|dr|dra|d|dña|dª|mr|mrs|ms|mx)\.$/iu;

/**
 * Las frases de un texto, sin partirlas en las abreviaturas (revisión
 * R9C-10): tras un punto, la frase sigue si lo que viene empieza en
 * minúscula o con una cifra («p. ej. un corte», «aprox. 30 min», «e.g. a
 * haircut») o si el punto es el de un tratamiento («la Sra. Nunez», «Mr.
 * Ortiz»). Un «etc.» con otra frase detrás («etc. ¿Qué…?») la acaba.
 */
function frasesSinPartirAbreviaturas(texto: string): string[] {
  const frases: string[] = [];
  for (const trozo of texto.trim().split(/(?<=[.!?…])\s+/)) {
    if (!trozo) continue;
    const antes = frases[frases.length - 1];
    if (
      antes?.endsWith('.') &&
      (TRATAMIENTO_CON_PUNTO.test(antes) || /^[\p{Ll}\p{N}]/u.test(trozo))
    ) {
      frases[frases.length - 1] = `${antes} ${trozo}`;
    } else {
      frases.push(trozo);
    }
  }
  return frases;
}

/**
 * El texto del modelo con la pregunta de lo de siempre entera (duodécima
 * ronda, NU2), frase a frase (sin partirlas en las abreviaturas, R9C-10).
 * Se cambian sus preguntas del servicio o de la sede (las que nombran el
 * servicio, una sede o dónde, y las que preguntan qué o cuál reservarle
 * sin ser de otra cosa: el día, la hora, quién…) y sus peticiones de lo
 * mismo («Dime también en qué sede.»), todas: la fija va donde estaba la
 * primera, y lo demás se queda (una frase, un emoji, la pregunta de otro
 * día, la comprobación «¿Es ella?»; revisión R9A-9, R9B-4, R9B-5, R9B-7 y
 * R9C-11). Si una sola pregunta ya pide las dos cosas (dice el servicio y
 * todas sus sedes, sin mirar tildes ni mayúsculas), tal cual; si no
 * pregunta nada de eso, la fija va detrás.
 */
export function conLaPreguntaDeSiempreNegocio(
  texto: string,
  p: PreguntaDeSiempreNegocio,
  idioma: Idioma,
): string {
  const plano = (x: string) =>
    x
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
  const sedes = p.sedes.map(plano);
  const deServicioOSede = (f: string) =>
    /servic|tratamiento|treatment|\bsedes?\b|\blocations?\b|\bbranch(?:es)?\b|\bdonde\b|\bwhere\b/.test(
      f,
    ) || sedes.some((s) => f.includes(s));
  const deOtraCosa = (f: string) =>
    /\b(?:dia|dias|fecha|hora|horas|cuando|semana|mes|day|days|date|time|when|week|month|quien|who|whom|profesional|professional|stylist|telefono|phone|movil|mobile|nombre|name|correo|email|refieres|refer|mean|alta)\b/.test(
      f,
    );
  /* Qué o cuál reservarle (con su tilde: «la que buscas» no pregunta
     nada) o con un verbo de reservar: «¿Qué le reservo a Marina?», «What
     should I book for her?», «¿Le reservo un corte o una manicura?».
     «¿Es ella?» o «Is that her?» no (revisión R9C-11). */
  const queReservar = (x: string, f: string) =>
    /(?<!\p{L})(?:qué|cuál|cuáles)(?!\p{L})/iu.test(x) ||
    /\b(?:what|which)\b/.test(f) ||
    /\b(?:reserv\w*|book\w*|hag[oa]|hagamos|hacemos|hacer\w*|pong[oa]|ponemos|poner\w*|apunt\w*|agend\w*)\b/.test(
      f,
    );
  const pide = (f: string) =>
    /\b(?:dime|dimelo|digame|indicame|indiqueme|cuentame|avisame|tell me|let me know)\b/.test(
      f,
    );
  const frases = frasesSinPartirAbreviaturas(texto);
  const cambia = frases.map((x) => {
    const f = plano(x);
    return /[?¿]/.test(x)
      ? deServicioOSede(f) || (queReservar(x, f) && !deOtraCosa(f))
      : pide(f) && deServicioOSede(f);
  });
  const cambiadas = frases.filter((_, i) => cambia[i]).map(plano);
  if (
    cambiadas.length === 1 &&
    (!p.servicio || /servic/.test(cambiadas[0])) &&
    sedes.every((s) => cambiadas[0].includes(s))
  ) {
    return texto;
  }
  const fija = textoNegocioPreguntaDeSiempre(p, idioma);
  const primera = cambia.indexOf(true);
  if (primera < 0) return frases.length ? `${frases.join(' ')} ${fija}` : fija;
  return frases
    .map((x, i) => {
      if (!cambia[i]) return x;
      if (i !== primera) return '';
      /* lo de antes de su «¿» se queda («He encontrado a Marina, ¿…?») */
      const abre = x.indexOf('¿');
      const antes =
        abre > 0 ? x.slice(0, abre).trim().replace(/[,;]$/, '.') : '';
      return /\p{L}/u.test(antes) ? `${antes} ${fija}` : fija;
    })
    .filter(Boolean)
    .join(' ');
}

/**
 * El texto del modelo sin sus preguntas de qué servicio, cuando aún no se
 * sabe quién es el cliente (prueba en vivo del 25/12 por la noche, S4,
 * 3900-3901): «No encuentro a nadie con ese nombre. ¿Está bien escrito o
 * prefieres que busque por su email o teléfono? ¿Qué servicio le
 * reservo?» se queda en lo del cliente. Solo se quitan las que preguntan
 * qué o cuál servicio; si no queda nada más, tal cual.
 */
export function sinLaPreguntaDelServicioNegocio(texto: string): string {
  const frases = frasesSinPartirAbreviaturas(texto);
  const quedan = frases.filter((x) => {
    const f = plano(x);
    return !(
      /[?¿]/.test(x) &&
      /\b(?:servicios?|services?)\b/.test(f) &&
      /\b(?:que|cual|cuales|what|which)\b/.test(f)
    );
  });
  return quedan.length && quedan.length < frases.length
    ? quedan.join(' ')
    : texto;
}

/**
 * Tras confirmar un alta que pedía algo más, si en ese turno no quedó
 * nada preparado ni huecos para elegir: lo demás no se da por seguido, se
 * dice qué viene ahora (R6B-3).
 */
export function textoNegocioLoDemasSinPreparar(idioma: Idioma): string {
  return idioma === 'en'
    ? "The rest of what you asked isn't prepared yet: write to me and I'll carry on."
    : 'Lo demás que me pediste aún no está preparado: escríbeme y sigo.';
}

/**
 * Lo que el mensaje pedía para otro cliente y el turno no le dio (vivo
 * 24/12, H1: «… y busca huecos para David Ortiz ese día»): que no se
 * pierda. Sin servicio, que diga cuál; si ya se le buscaron y no salió
 * ninguno, que diga otro día. Nunca es una pregunta: va detrás de la de
 * la tarjeta («¿La confirmo?»), y un «sí» a otra pregunta de sí o no
 * confirmaría la reserva del otro (R7B-1). La única pregunta es la suya.
 */
export function textoNegocioLoQueFalta(
  p: { nombre: string; servicio: string | null; sinHuecos: boolean },
  idioma: Idioma,
): string {
  if (idioma === 'en') {
    return p.sinHuecos
      ? `${p.nombre}'s part isn't ready yet: I couldn't find any slots for them; tell me another day and I'll look.`
      : p.servicio
        ? `${p.nombre}'s part isn't ready yet: if you want their ${p.servicio} slots, ask me and I'll look.`
        : `${p.nombre}'s part isn't ready yet: tell me which service to look for.`;
  }
  return p.sinHuecos
    ? `Lo de ${p.nombre} aún no está: no le he encontrado huecos; dime otro día y se los busco.`
    : p.servicio
      ? `Lo de ${p.nombre} aún no está: si quieres sus huecos de ${p.servicio}, pídemelos y se los busco.`
      : `Lo de ${p.nombre} aún no está: dime qué servicio le busco.`;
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
 *  · `descartada` (opcional): la propuesta que estaba pendiente y se
 *    perdió en este turno al preparar la nueva. Si era otra cosa (otro
 *    cliente, otro tipo, otro servicio…), el texto lo dice antes de la
 *    nueva (E6); si era la misma reserva rehecha, el «Ojo» ya no repite
 *    «Si querías moverla, dímelo» (FD-01).
 *  · `mensaje` (opcional): lo que escribió en este turno: «no la muevas»
 *    también quita esa pista, y un alta que pedía algo más dice que se
 *    sigue con ello (FL-13).
 * Tras «Hecho: …» sin propuesta nueva, lo que se puede elegir al lado
 * también se dice, con la misma frase que junto a una propuesta (FL-13).
 */
export function textoFijoNegocio(e: {
  tarjetas: readonly TarjetaNegocio[];
  pendiente: PropuestaNegocio | null;
  idioma: Idioma;
  hoy: string;
  zona: string;
  /** para quién son los huecos de una tarjeta (por sus refs), si se sabe */
  paraLosHuecos?: (refs: string[]) => ParaLosHuecos | null;
  descartada?: unknown;
  /** las que se perdieron en este turno al preparar otras, todas (E6, R5M-05) */
  descartadas?: readonly unknown[];
  /** la que rechazó por escrito en este mensaje (R5M-03) */
  rechazada?: unknown;
  mensaje?: string | null;
  /**
   * El idioma del panel (el de la cuenta): el de los nombres de los
   * botones, como los enseña (V10). Por defecto, el del texto.
   */
  panel?: Idioma;
  /**
   * La cancelación hecha en este turno tenía otra cita del cliente a esa
   * hora en otra sede (conSuSede): su «Hecho» dice la sede (revisión H5).
   */
  conSuSede?: boolean;
}): string | null {
  const partes: string[] = [];
  const hechas = e.tarjetas.filter((t) => DE_LO_HECHO.has(t.tipo));
  for (const t of hechas) {
    const hecho = textoDeLoHechoNegocio(t, e.idioma, e.hoy, {
      conSuSede: e.conSuSede,
    });
    if (hecho) partes.push(hecho);
  }
  const paraLosHuecos = e.paraLosHuecos ?? (() => null);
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
    const otras = e.tarjetas.filter(
      (t) => t !== suya && !soloInformaJuntoA(t, p.tipo),
    );
    const alLado = otras.map((t) =>
      fraseDeLoDeAlLado(t, e.idioma, paraLosHuecos),
    );
    /* Unos huecos con su cliente al lado: elegir uno prepara otra
       propuesta y esta se pierde. Se pide confirmar esta antes (FD-10). */
    const antesDeUnHueco = otras.some(
      (t) =>
        t.tipo === 'huecos' &&
        refsDeLosHuecos(t).length > 0 &&
        paraLosHuecos(refsDeLosHuecos(t)) !== null,
    );
    const nueva = leerPropuesta(p);
    /* Todas las que se perdieron en el turno (Ana, luego Marta, luego
       otra vez Ana: la de Marta se dice), una vez cada una (R5M-05). */
    const viejas: PropuestaLeida[] = [];
    for (const v of [...(e.descartadas ?? []), e.descartada]) {
      const x = leerPropuesta(v);
      if (!x || (x.ref && x.ref === nueva?.ref)) continue;
      if (x.ref && viejas.some((y) => y.ref === x.ref)) continue;
      viejas.push(x);
    }
    const avisos = new Set<string>();
    for (const vieja of viejas) {
      if (!nueva || !esOtraCosa(vieja, nueva)) continue;
      const aviso = avisoDeDescarte(vieja, nueva, e.idioma);
      if (!avisos.has(aviso)) {
        avisos.add(aviso);
        partes.push(aviso);
      }
    }
    /* La misma reserva rehecha (ya vio su «Ojo» en un turno anterior) o
       «no la muevas»: el aviso se queda, sin volver a invitar a mover. */
    const rehecha =
      !!nueva &&
      viejas.some(
        (vieja) =>
          !esOtraCosa(vieja, nueva) &&
          vieja.ref !== nueva.ref &&
          vieja.tipo === 'RESERVA' &&
          vieja.conAviso &&
          vieja.turno != null &&
          nueva.turno != null &&
          vieja.turno < nueva.turno,
      );
    const propuesta = textoDePropuestaNegocio({
      tarjeta: suya,
      propuesta: p,
      idioma: e.idioma,
      hoy: e.hoy,
      zona: e.zona,
      modo: 'nueva',
      alLado,
      antesDeUnHueco,
      pistaDeMover: !rehecha && !yaContestoALaPista(e.mensaje),
      restoDelPedido:
        p.tipo === 'ALTA_CLIENTE' && pideAlgoMasQueElAlta(e.mensaje),
      panel: e.panel,
    });
    if (propuesta) partes.push(propuesta);
  } else if (hechas.length) {
    /* Lo hecho y, al lado, otra cosa que elegir (los huecos de lo que
       también pidió): que no se pierda (FL-13). Lo que solo informa, no;
       una tarjeta sin frase suya, tampoco (no se sabe si es para elegir). */
    const tipo = TIPO_DE_LO_HECHO[hechas[0].tipo];
    for (const t of e.tarjetas) {
      if (DE_LO_HECHO.has(t.tipo) || DE_PROPUESTA.has(t.tipo)) continue;
      if (soloInformaJuntoA(t, tipo)) continue;
      const frase = fraseAlLado(t, e.idioma, paraLosHuecos);
      if (frase) partes.push(frase);
    }
  }
  /* Lo que rechazó por escrito en este mensaje, delante (R5M-03). */
  const rechazo = partes.length
    ? textoNegocioRechazada(e.rechazada, e.idioma)
    : null;
  if (rechazo) partes.unshift(rechazo);
  return partes.length ? partes.join(' ') : null;
}

/**
 * Pulsó Confirmar (o dijo «sí») sobre una propuesta que ya no existe: un
 * texto fijo corto en vez del que escriba el modelo (E6). «Esa propuesta
 * ya no está: quedó descartada al preparar la reserva de Marta Reyes, así
 * que no he hecho nada. Si aún quieres la reserva de Ana Molina, dímelo y
 * la preparo de nuevo.»
 *  · `propuesta` (opcional): la que pidió confirmar, si se sabe (su tipo y
 *    su cliente).
 *  · `motivo` (opcional): «sustituida» (se preparó otra), «caducada»,
 *    «rechazada» o «mover» (se puso a mover una cita); sin él, «se
 *    descartó o caducó».
 *  · `por` (opcional): la propuesta que la sustituyó.
 */
export function textoNegocioPropuestaQueYaNoEsta(p: {
  idioma: Idioma;
  propuesta?: unknown;
  motivo?: unknown;
  por?: unknown;
}): string {
  const en = p.idioma === 'en';
  const vieja = leerPropuesta(p.propuesta);
  const por = leerPropuesta(p.por);
  const motivo =
    typeof p.motivo === 'string' ? normal(p.motivo).split(' ')[0] : '';
  const sustituida =
    /^(?:sustituid|reemplazad|descartad|replaced|dropped)/.test(motivo);
  const caducada = /^(?:caducad|expirad|vencid|expired)/.test(motivo);
  const rechazada = /^(?:rechazad|rejected|declined)/.test(motivo);
  const mover = /^(?:mover|move|moving)/.test(motivo);
  const conServicio = !!vieja && !!por && mismoCliente(vieja, por);
  let porQue: string;
  if (en) {
    porQue =
      sustituida && por
        ? `it was dropped when I prepared ${queEsLaPropuesta(por, 'en', conServicio)}`
        : sustituida
          ? 'it was dropped when I prepared another one'
          : caducada
            ? 'it expired before it was confirmed'
            : rechazada
              ? "you told me you didn't want it"
              : mover
                ? 'it was dropped when we started moving an appointment'
                : 'it was dropped or expired before it was confirmed';
    const otraVez = vieja
      ? `If you still want ${queEsLaPropuesta(vieja, 'en', conServicio)}, tell me and I'll prepare it again.`
      : "If you still want it, tell me and I'll prepare it again.";
    return `That proposal is no longer there: ${porQue}, so I haven't done anything. ${otraVez}`;
  }
  porQue =
    sustituida && por
      ? `quedó descartada al preparar ${queEsLaPropuesta(por, 'es', conServicio)}`
      : sustituida
        ? 'quedó descartada al preparar otra'
        : caducada
          ? 'caducó sin confirmarse'
          : rechazada
            ? 'me dijiste que no la querías'
            : mover
              ? 'quedó descartada al ponernos a mover una cita'
              : 'se descartó o caducó sin confirmarse';
  const otraVez = vieja
    ? `Si aún quieres ${queEsLaPropuesta(vieja, 'es', conServicio)}, dímelo y ${vieja.tipo === 'CAMBIO' ? 'lo' : 'la'} preparo de nuevo.`
    : 'Si aún la quieres, dímelo y la preparo de nuevo.';
  return `Esa propuesta ya no está: ${porQue}, así que no he hecho nada. ${otraVez}`;
}

/* ── «Sí, pero a las 11:30» con algo pendiente (FS-09) ────────── */

/* La otra hora de un «Sí, pero…» vive en logica/negocio, para que el
   filtro de lo que afirma el texto no cargue estos textos (R5F-19). */
export { textoDeOtraHoraNegocio } from '../logica/negocio/otra-hora-negocio';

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
