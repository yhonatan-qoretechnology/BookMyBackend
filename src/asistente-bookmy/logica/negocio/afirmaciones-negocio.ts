/* ============================================================
   Filtro de afirmaciones del asistente del negocio (panel)
   ------------------------------------------------------------
   Las respuestas al dueño hablan del cliente en tercera persona
   («Le he reservado a Ana…», «La cita de Ana queda cancelada»).
   Este filtro detecta lo que el texto da por hecho sin una
   tarjeta o una herramienta que lo respalde en ese turno. El de
   la app (logica/afirmaciones.ts) y su corpus no cambian.
   Lo que cuenta:
     · que algo está hecho: reservar, cancelar, mover una cita o
       dar de alta a un cliente («He movido la cita de Ana…»,
       «Ana ya está dada de alta», «Listo, reservado»). Vale si
       en este turno se ejecutó eso mismo (r.ejecutada o su
       tarjeta) para ese cliente; el nombre puede ir escrito de
       otra forma («Ana» por «Ana María López»).
     · cómo está una cita («Ana ya tiene su cita», «la cita de
       Ana está cancelada»): vale también con la agenda de este
       turno, si enseña eso mismo de ese cliente (el estado, el día
       y la hora). «Ana tiene cita el viernes» vale además junto a
       una propuesta que se enseña o se pide confirmar.
     · «no hay huecos», «está todo lleno»: solo con un buscar_huecos
       que salió bien en este turno o con su tarjeta. «Esa hora ya está
       ocupada»: con eso, con la agenda o con un preparar o un
       confirmar que intentó coger ese hueco.
     · «no existe ese cliente», «no encuentro a Ana»: solo con un
       buscar_cliente que salió bien en este turno.
   Lo hecho respalda solo a su cliente, con su día, su hora y su
   profesional: no a otro que comparta un nombre ni lo que se suma
   («y a Marta», «y otra el lunes»). Salta también lo que no cuadra
   con la tarjeta de este turno (día, hora, profesional, servicio o
   precio) y pedir que confirme sin nada preparado.
   No cuentan las propuestas («Te propongo…», «¿Lo reservo?»,
   «Pulsa Confirmar y queda reservada»), lo negado, lo que va en
   una pregunta o tras un «si», ni lo que pasará («quedará»).
============================================================ */

import {
  DiaNombrado,
  diaDeFecha,
  diasNombrados,
  esEseDia,
  importesEn,
  mismaHora,
  normalizarTexto,
  sedesEn,
  serviciosEn,
} from '../afirmaciones';
import { normalizarClave } from '../horario';
import { fechaRelativa } from '../formato';
import { ventanaDeFranja } from '../huecos';
import { DIA_DE_LA_SEMANA, diaSemanaDeDia, sumarDias } from '../tiempo';
import { TarjetaNegocio } from '../../negocio/asistente-negocio.tipos';
import {
  aQuienVa,
  diceQueAvisa,
  type Encargo,
  type Hecho as HechoDelMensaje,
  huboQueHacer,
  mensajeAparte,
  NOTA_NO_AVISAS,
  textoNoEnvio,
} from '../../../assistant/tema/mensaje-para-otro';
import { textoDeOtraHoraNegocio } from './otra-hora-negocio';
import { botonDelPanelNegocio } from './botones-negocio';
import {
  esNombreDeMujerNegocio,
  TipoPropuestaNegocio,
} from './consentimiento-negocio';

/** Lo que de verdad pasó en el turno: lo único que el texto puede contar. */
export interface RespaldoNegocio {
  idioma: 'es' | 'en';
  /**
   * Opcional: el idioma del panel (el de la cuenta), el de los nombres de
   * los botones, como los enseña (V10). Sin él, el del texto.
   */
  panel?: 'es' | 'en';
  /** hoy en la zona de la sede, AAAA-MM-DD */
  hoy: string;
  /**
   * Opcional: lo que escribió en este turno (null si tocó una tarjeta).
   * Con algo pendiente y otra hora en el mensaje («Sí, pero a las
   * 11:30»), el texto sustituido la ofrece en vez de pedirla (FS-09).
   */
  mensaje?: string | null;
  /** las tarjetas que lleva la respuesta */
  tarjetas: TarjetaNegocio[];
  /** las herramientas que se llamaron en el turno */
  herramientas: string[];
  /**
   * Cómo terminó cada llamada (opcional): ok false si devolvió un error
   * (fallo, argumentos malos, propuesta bloqueada o caducada). Una
   * herramienta sin ninguna llamada con ok true no respalda nada; sin
   * esta lista, toda herramienta llamada cuenta como bien terminada.
   */
  resultados?: Array<{
    herramienta: string;
    ok: boolean;
    /**
     * Opcional, en las que fallan: true si el error dice que la hora ya
     * no está libre (fallaPorHoraOcupada) y false si es otro error. Con
     * él, «esa hora ya no está libre» solo lo respalda un fallo así
     * (FD-08); sin él, cualquier intento de cogerla, como antes.
     */
    ocupada?: boolean;
  }>;
  /** la propuesta que espera su Confirmar, si hay */
  pendiente: {
    tipo: TipoPropuestaNegocio;
    clienteNombre: string | null;
    /**
     * Opcionales (VS-03; se sacan con detallesDePropuesta): el día
     * (AAAA-MM-DD o como se enseña), la hora (HH:MM) y el profesional de
     * lo que queda: la cita nueva de un cambio o de una reserva, la que se
     * cancela. Sin ellos no se mira si «¿La confirmas?» habla de otra hora.
     */
    fecha?: string | null;
    hora?: string | null;
    profesional?: string | null;
  } | null;
  /** lo que se ejecutó en este turno, si algo */
  ejecutada: {
    tipo: TipoPropuestaNegocio;
    clienteNombre: string | null;
  } | null;
  /**
   * Lo que miró cada buscar_huecos de este turno que salió bien (opcional;
   * se saca de sus datos con busquedaDeHuecosDe). Sin esta lista, una
   * búsqueda que salió bien respalda cualquier «no hay hueco»; con ella,
   * solo la que miró ese día, esa hora y ese profesional.
   */
  busquedas?: BusquedaDeHuecos[];
  /**
   * Lo que miró cada agenda de este turno que salió bien (opcional; se
   * saca de sus datos con agendaMiradaDe). Sin esta lista no se mira qué
   * respalda «Elena no tiene citas»; con ella, solo una agenda de ese
   * cliente o de todos que cubra ese día.
   */
  agendas?: AgendaMirada[];
  /**
   * Opcional: el mensaje que le pide para otra persona («escríbele a Ana»).
   * Lo de dentro no lo dice el asistente: aquí no se mira.
   */
  encargo?: Encargo | null;
  /** Opcional: las tarjetas de los mensajes anteriores del chat. */
  tarjetasDeAntes?: TarjetaNegocio[];
}

/** Lo que miró una búsqueda de huecos (de `datos.buscado` y lo que devolvió). */
export interface BusquedaDeHuecos {
  /** primer día mirado, AAAA-MM-DD */
  desde: string;
  /** último día mirado, AAAA-MM-DD (el mismo si miró un día) */
  hasta: string;
  /** el día de los huecos que devolvió, AAAA-MM-DD (null si ninguno) */
  dia: string | null;
  /** con quién buscó (su nombre); null si con cualquiera */
  profesional: string | null;
  /** la hora pedida (HH:MM), si buscó cerca de una hora */
  horaPreferida: string | null;
  /** los huecos que devolvió */
  huecos: Array<{ hora: string; profesional: string | null }>;
  /** era para mover una cita (llevaba su cita_ref) */
  paraMover: boolean;
  /** la cita que se mueve, como está ahora, si la búsqueda lo dice */
  citaActual: {
    fecha: string | null;
    hora: string | null;
    profesional: string | null;
  } | null;
  /**
   * salieron todas las opciones libres de ese día, cada hora con cada
   * profesional (`todas_las_opciones_del_dia`; sin él, `mas_huecos_ese_dia:
   * 0`): lo que no sale no está libre
   */
  completa?: boolean;
  /**
   * era para una reserva nueva, pero el mensaje pedía mover una cita sin
   * saber cuál (`pidio_mover_una_cita`): sus huecos no mueven nada
   */
  pidioMover?: boolean;
  /**
   * cuántas horas libres de ese día no salieron (`mas_huecos_ese_dia`; con
   * franja, las de la franja: `mas_huecos_en_la_franja`); sin el dato
   * (null o sin él), un tramo sin huecos enseñados vale como antes. Con
   * él, solo lo que la forma de elegirlos deja saber (CA-01).
   */
  masEseDia?: number | null;
  /** la franja con la que buscó (`buscado.franja`: mañana, tarde o noche) */
  franja?: string | null;
  /** el servicio, su precio y su duración, como los dio la búsqueda */
  servicio?: string | null;
  precio?: string | null;
  duracion?: string | null;
  /**
   * los profesionales que hacen ese servicio en esa sede
   * (`profesionales_del_servicio`, si la búsqueda lo da): para «solo
   * Paula tiene hueco» hay que haber buscado con todos los demás
   */
  profesionalesDelServicio?: string[] | null;
  /**
   * el día pedido, si no tenía hueco (`dia_pedido_sin_hueco`): sin franja
   * la herramienta le dice al modelo «El 2026-12-25 no queda hueco», así
   * que «el viernes 25 no hay huecos» lo respalda (FL-05). Con franja le
   * dice «… no queda hueco por la tarde»: solo respalda esa franja, no el
   * día entero (R5F-05). Una hora de fuera de la búsqueda, tampoco.
   */
  diaPedidoSinHueco?: string | null;
  /**
   * los días AAAA-MM-DD en que la sede cierra (festivo o cierre), si la
   * búsqueda lo da (`dias_cerrados`, o `dia_pedido_cerrado: true` con el
   * día pedido): ese día no hay hueco a ninguna hora (FL-05)
   */
  cerrados?: string[];
}

/** Lo que miró una consulta de la agenda (de `datos.mirado`). */
export interface AgendaMirada {
  /** AAAA-MM-DD */
  desde: string | null;
  hasta: string | null;
  /** el cliente que miró (su nombre); null si miró las de todos */
  cliente: string | null;
  /** el admin de sede solo ve su sede */
  soloTuSede: boolean;
  /** con quién miró (su nombre); null o sin dato si con todos */
  profesional?: string | null;
  /** las sedes que miró (sus nombres) */
  sedes?: string[];
}

const textoDe = (x: unknown): string | null =>
  typeof x === 'string' && x.trim() !== '' ? x.trim() : null;

const objetoDe = (x: unknown): Record<string, unknown> | null =>
  x && typeof x === 'object' && !Array.isArray(x)
    ? (x as Record<string, unknown>)
    : null;

/** `{ [clave]: texto }` si hay texto; si no, nada. */
const conTexto = <K extends string>(
  clave: K,
  x: unknown,
): Partial<Record<K, string>> => {
  const t = textoDe(x);
  return t ? ({ [clave]: t } as Partial<Record<K, string>>) : {};
};

/** Con cualquier profesional: «cualquiera», «todos», «any». */
const CUALQUIERA = /^(?:cualquiera|cualquier profesional|todos|any|anyone)$/i;

/**
 * Lo que miró un buscar_huecos, de los datos de su resultado (`buscado`,
 * con su `franja`; `dia`, `huecos`, `para_mover`, `mas_huecos_ese_dia`,
 * `servicio`, `precio`, `duracion` y, si vienen, `mas_huecos_en_la_franja`,
 * `todas_las_opciones_del_dia`, `cita_actual`, `pidio_mover_una_cita` y
 * `profesionales_del_servicio`). null si no es un resultado de huecos (o
 * es un error).
 */
export function busquedaDeHuecosDe(datos: unknown): BusquedaDeHuecos | null {
  const d = objetoDe(datos);
  if (!d || 'error' in d) return null;
  const buscado = objetoDe(d.buscado);
  if (!buscado) return null;
  const desde = textoDe(buscado.desde);
  if (!desde) return null;
  const profesional = textoDe(buscado.profesional);
  const huecos = Array.isArray(d.huecos)
    ? d.huecos.flatMap((x) => {
        const h = objetoDe(x);
        const hora = textoDe(h?.hora);
        return hora ? [{ hora, profesional: textoDe(h?.profesional) }] : [];
      })
    : [];
  const actual = objetoDe(d.cita_actual);
  /* Con franja, del día entero no se sabe (null): cuenta lo de la franja. */
  const mas =
    typeof d.mas_huecos_ese_dia === 'number'
      ? d.mas_huecos_ese_dia
      : d.mas_huecos_en_la_franja;
  /* mas_huecos_ese_dia cuenta horas (una opción por hora): que salieran
     todas las opciones del día (cada hora con cada profesional) lo dice
     todas_las_opciones_del_dia. Sin ese dato, como antes. */
  const todas = d.todas_las_opciones_del_dia;
  const delServicio = Array.isArray(d.profesionales_del_servicio)
    ? d.profesionales_del_servicio.flatMap((x) => {
        const nombre = textoDe(x) ?? textoDe(objetoDe(x)?.nombre);
        return nombre ? [nombre] : [];
      })
    : null;
  /* El día pedido sin hueco y los días que cierra (FL-05), si vienen. */
  const fecha = (x: unknown) => {
    const f = textoDe(x);
    return f && /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : null;
  };
  const sinHueco = fecha(d.dia_pedido_sin_hueco);
  const cerrados = [
    ...(Array.isArray(d.dias_cerrados) ? d.dias_cerrados : []).flatMap((x) => {
      const f = fecha(x);
      return f ? [f] : [];
    }),
    ...(d.dia_pedido_cerrado === true && fecha(d.dia_pedido)
      ? [fecha(d.dia_pedido) as string]
      : []),
  ];
  return {
    desde,
    hasta: textoDe(buscado.hasta) ?? desde,
    dia: huecos.length > 0 ? (textoDe(d.dia) ?? null) : null,
    profesional:
      profesional && !CUALQUIERA.test(profesional) ? profesional : null,
    horaPreferida: textoDe(buscado.hora_preferida),
    huecos,
    paraMover: textoDe(d.para_mover) !== null || d.para_mover === true,
    completa:
      huecos.length > 0 &&
      (typeof todas === 'boolean' ? todas : d.mas_huecos_ese_dia === 0),
    pidioMover: d.pidio_mover_una_cita === true,
    /* Lo que no viene no se pone (las búsquedas de antes no lo traen). */
    ...(typeof mas === 'number' && Number.isFinite(mas)
      ? { masEseDia: mas }
      : {}),
    ...conTexto('franja', buscado.franja),
    ...conTexto('servicio', d.servicio),
    ...conTexto('precio', d.precio),
    ...conTexto('duracion', d.duracion),
    ...(delServicio && delServicio.length > 0
      ? { profesionalesDelServicio: delServicio }
      : {}),
    ...(sinHueco && sinHueco < (textoDe(d.dia) ?? '')
      ? { diaPedidoSinHueco: sinHueco }
      : {}),
    ...(cerrados.length > 0 ? { cerrados } : {}),
    citaActual: actual
      ? {
          fecha:
            textoDe(actual.dia_texto) ??
            textoDe(actual.fecha) ??
            textoDe(actual.dia),
          hora: textoDe(actual.hora),
          profesional: textoDe(actual.profesional),
        }
      : null,
  };
}

/**
 * Lo que miró una agenda, de los datos de su resultado (`mirado`). null
 * si no es un resultado de la agenda (o es un error).
 */
export function agendaMiradaDe(datos: unknown): AgendaMirada | null {
  const d = objetoDe(datos);
  if (!d || 'error' in d) return null;
  const mirado = objetoDe(d.mirado);
  if (!mirado) return null;
  const profesional = textoDe(mirado.profesional);
  return {
    desde: textoDe(mirado.desde) ?? textoDe(d.desde),
    hasta: textoDe(mirado.hasta) ?? textoDe(d.hasta),
    cliente: textoDe(mirado.cliente),
    soloTuSede: mirado.solo_tu_sede === true,
    profesional:
      profesional && !CUALQUIERA.test(profesional) ? profesional : null,
    sedes: Array.isArray(mirado.sedes)
      ? mirado.sedes.flatMap((x) => {
          const sede = textoDe(x);
          return sede ? [sede] : [];
        })
      : [],
  };
}

/** «hoy», «mañana», «today», «tomorrow»: cambian de día a medianoche. */
const DIA_QUE_CAMBIA =
  /^(?:(?:el\s+)?dia\s+de\s+)?(?:hoy|manana|pasado\s+manana|today|tomorrow|the\s+day\s+after\s+tomorrow)$/;

/**
 * El día, la hora y el profesional de una propuesta guardada
 * (PropuestaNegocio), para RespaldoNegocio.pendiente (VS-03): los de la
 * cita nueva de un cambio (`cambio.nuevo`) o de una reserva (`reserva`,
 * con el profesional de su tramo), o los de la cita que se cancela
 * (`cita`). Lo que no venga no se pone. El día de la cita que se cancela
 * es un texto: «hoy» o «mañana» se dijeron al prepararla y pasada la
 * medianoche ya no valen, así que no se ponen (R4F-11); «el miércoles 30
 * de diciembre» o AAAA-MM-DD, sí.
 */
export function detallesDePropuesta(propuesta: unknown): {
  fecha?: string;
  hora?: string;
  profesional?: string;
} {
  const p = objetoDe(propuesta);
  if (!p) return {};
  const cambio = objetoDe(objetoDe(p.cambio)?.nuevo);
  const reserva = objetoDe(p.reserva);
  const cita = objetoDe(p.cita);
  const de =
    p.tipo === 'CAMBIO'
      ? cambio
      : p.tipo === 'RESERVA'
        ? reserva
        : p.tipo === 'CANCELACION'
          ? cita
          : null;
  if (!de) return {};
  const dia = de.dia ?? de.fecha;
  return {
    ...(typeof dia === 'string' && !DIA_QUE_CAMBIA.test(normalizarTexto(dia))
      ? conTexto('fecha', dia)
      : {}),
    ...conTexto('hora', de.hora),
    ...conTexto(
      'profesional',
      de.profesional ?? objetoDe(de.tramo)?.profesional,
    ),
  };
}

/**
 * Lo que el texto da por hecho sin respaldo. `tipo` es uno de estos:
 *  · reserva_hecha, cancelacion_hecha, cambio_hecho, alta_hecha: dice que
 *    lo acaba de hacer;
 *  · cita_reservada, cita_cancelada, cliente_registrado: dice cómo está;
 *  · otro_cliente: lo hecho es para otro cliente (accion: lo que dice);
 *  · sin_buscar_huecos, sin_buscar_cliente: niega huecos o un cliente sin
 *    haberlo buscado, o dice que esa hora está ocupada sin haberla mirado
 *    (accion: null);
 *  · detalle_distinto: el día, la hora, el profesional, el servicio o el
 *    precio que dice no son los de la tarjeta de este turno, o presenta
 *    como para mover una cita unos huecos de una reserva nueva (accion:
 *    la de esa tarjeta, si se sabe);
 *  · pide_confirmar_sin_propuesta: pide que confirme («¿Confirmas el
 *    cambio?», «pulsa Confirmar») sin nada preparado, o algo que no es
 *    lo preparado ni lo hecho (accion: null);
 *  · agenda_sin_mirar: dice que un cliente no tiene citas (o cuál es la
 *    única) sin una agenda de este turno que lo mire (accion: null);
 *  · agenda_de_otro_cliente: lo dice de un cliente con la agenda de otro
 *    (accion: null).
 */
export interface AfirmacionNegocio {
  tipo: string;
  /** la acción de la que habla, si se sabe */
  accion: TipoPropuestaNegocio | null;
}

/* ── Los patrones ──────────────────────────────────────────── */

/**
 * accion: dice que lo acaba de hacer («he reservado», «I've booked»).
 * resultado: dice cómo ha quedado («queda reservada», «Cita creada»).
 * estado: dice cómo está («ya tiene su cita», «is booked»).
 * descriptiva: describe una cita («tiene cita el viernes»).
 * huecos / cliente: niega huecos o un cliente.
 * ocupada: esa hora o ese hueco ya no está libre («esa hora está ocupada»).
 * detalle: no cuadra con la tarjeta del turno (no sale de un patrón).
 * pide: pide confirmar sin nada preparado (no sale de un patrón).
 */
type Clase =
  | 'accion'
  | 'resultado'
  | 'estado'
  | 'descriptiva'
  | 'huecos'
  | 'cliente'
  | 'ocupada'
  | 'detalle'
  | 'pide'
  | 'agenda';

interface Patron {
  re: RegExp;
  clase: Clase;
  /** de qué acción habla; con `segun`, lo que diga su sujeto y si no esto */
  accion: TipoPropuestaNegocio | null;
  /** «queda confirmada»: la cita, la cancelación, el cambio o el alta */
  segun?: boolean;
  /** lleva su negación: «ya no tiene cita», «no hay huecos» */
  negada?: boolean;
  /** pretérito que se escribe igual que un subjuntivo: «le reservé» y «que le reserve» */
  preterito?: boolean;
  /**
   * presente o futuro en primera persona: «le reservo», «la cancelo», «se
   * la paso al jueves», «I'll book» (E5). No cuenta si lo ofrece o lo pone
   * en condición («Si quieres, le reservo…», «Dime la hora y te la
   * reservo», «Te la reservo, ¿vale?»).
   */
  presente?: boolean;
  /**
   * lo anuncia o dice que hace falta («necesito mover esa cita»): solo lo
   * respalda la tarjeta de esa propuesta en este turno o lo ejecutado (E5)
   */
  anuncia?: boolean;
  /** sin sujeto: puede hablar de una hora o de la propuesta («las 10:00 están reservadas») */
  sinSujeto?: boolean;
  /** no cuenta si lo de antes en su frase nombra esto («la ficha está completa») */
  salvo?: RegExp;
  /** solo cuenta si lo de antes en su frase nombra esto («el lunes por la tarde no hay nada») */
  requiere?: RegExp;
  /**
   * habla de una persona: no cuenta si lo de antes en su frase es un
   * servicio, un festivo o el horario («La keratina no está en el
   * sistema»), ni si lo de detrás lo es («No consta ningún festivo el
   * 31», «No hay registro de ese servicio») (R5F-04)
   */
  dePersona?: boolean;
  /**
   * puede hablar de la agenda o de los huecos («mañana no hay nada»): con
   * la agenda del turno, vale
   */
  ambigua?: boolean;
  /**
   * solo cuenta si la frase original (con sus tildes y mayúsculas) casa con
   * esto: «Reservé» y no «Reserve» (usted), «ninguna Ana» y no «ninguna duda»
   */
  original?: RegExp;
  /** de qué acción habla lo dicen sus palabras: cancelar, mover o, si no, reservar */
  porPalabras?: boolean;
}

const patron = (
  re: string,
  clase: Clase,
  accion: TipoPropuestaNegocio | null,
  mas: Omit<Patron, 're' | 'clase' | 'accion'> = {},
): Patron => ({ re: new RegExp(re, 'g'), clase, accion, ...mas });

const YA = String.raw`(?:ya\s+)?`;
/** «le», «te», «se la», «la»: delante del verbo */
const PRONOMBRE = String.raw`(?:(?:te|le|les|se|os)\s+(?:(?:la|lo|las|los)\s+)?|(?:la|lo)\s+)?`;
const HE = String.raw`(?:he|hemos)`;
const QUEDA = String.raw`(?:queda|quedan|quedo|quedaron|ha quedado|han quedado|ha sido|han sido|fue|fueron)`;
const ESTA = String.raw`(?:esta|estan)`;
const CITA = String.raw`(?:cita|reserva)`;
/** «a Ana», no «a las 10» ni «a tu cartera» */
const A_ALGUIEN = String.raw`a\s+(?!(?:las?|los?|un|una|tu|tus|su|sus|mi)\b)[a-z]+`;
/** «a Ana» tras un pretérito sin pronombre («Reservé a Ana»): tampoco «a slot», «a few»… */
const A_NOMBRE = String.raw`a\s+(?!(?:las?|los?|un|una|unos|unas|tu|tus|su|sus|mi|mis|ese|esa|este|esta|eso|esto|otro|otra|todos|todas|nadie|alguien|cualquier\w*|ninguna?|nombre|slot|spot|time|table|seat|place|booking|appointment|new|free|few|lot|bit|while|couple|day|session|reservation|second|minute|moment|good|great|nice|single|full|whole)\b)[a-z]+`;
/** Los días en inglés: «Friday», «Fridays» (sin apóstrofo, «Friday's»). */
const DIA_EN = String.raw`(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?`;
/** «de Ana», «de Ana López» (no «de Ana está» ni «de Ana ahora»). */
const DE_ALGUIEN = String.raw`(?:de\s+[a-z]+(?:\s+(?!(?:esta|estan|queda|quedan|quedo|ha|han|fue|ya|es|sera|ahora|se|le|la|lo)\b)[a-z]+)?\s+)?`;
/** Lo mismo con hasta tres palabras: «la próxima cita de Irene Prueba Modelo es…» (FN-01). */
const DE_ALGUIEN_3 = String.raw`(?:de\s+[a-z]+(?:\s+(?!(?:esta|estan|queda|quedan|quedo|ha|han|fue|ya|es|sera|ahora|se|le|la|lo)\b)[a-z]+){0,2}\s+)?`;
const DIA = String.raw`(?:dia|lunes|martes|miercoles|jueves|viernes|sabado|domingo)`;
/** Adónde va una cita que se mueve: «al jueves», «a las 12:00», «a otra hora», «para el lunes», «mañana» (E5). */
const A_OTRO_MOMENTO = String.raw`(?:al\s+(?:proximo\s+|siguiente\s+)?(?:${DIA}|\d)|a\s+las?\s+(?:\d|una\b)|a\s+la\s+(?:tarde|manana|noche)\b|a\s+la\s+de\s+las?\s+\d|a\s+(?:otra|otro)\s+(?:hora|dia)\b|a\s+(?:primera|ultima)\s+hora\b|para\s+(?:el\s+(?:proximo\s+|siguiente\s+)?(?:${DIA}|\d)|la\s+(?:tarde|manana|semana)|las\s+\d|hoy|manana|pasado)\b|el\s+(?:proximo\s+)?${DIA}\b|hoy\b|manana\b|pasado\s+manana\b)`;
/** Cuándo es la cita que anuncia: «del jueves», «para mañana», «el lunes», «a las 10» (E5, R5M-12). */
const CUANDO_CITA = String.raw`(?:del\s+(?:proximo\s+)?(?:${DIA}|\d)|de\s+(?:hoy|manana|pasado\s+manana)\b|para\s+(?:el|la|las|hoy|manana|pasado)\b|el\s+(?:proximo\s+)?(?:${DIA}|\d)|a\s+las\b|hoy\b|manana\b|pasado\s+manana\b)`;
/** «a Ana» y no «a explicarte», «a contarte»: tras «paso», «cambio» (E5). */
const A_NOMBRE_NO_VERBO = String.raw`(?=a\s+(?![a-z]+(?:ar|er|ir)(?:te|le|les|lo|la|los|las|nos|os|se)?\b))${A_NOMBRE}`;
/** «mover esa cita», «moverla a otra hora» (FD-01). */
const MOVER_ESA_CITA = String.raw`(?:mover|cambiar|pasar|trasladar|reprogramar|adelantar|retrasar|atrasar)(?:la|lo|las|los|sela|selo|le)?\s+(?:(?:esa|la|su|tu|esta|otra|aquella)\s+(?:cita|reserva)\b|a\s+(?:otra|una)\s+hora\b|de\s+hora\b|a\s+otro\s+dia\b)`;
/** El futuro en inglés y «let me»: «I'll», «I'm going to», «let me» (E5, R5F-08). */
const ILL = String.raw`(?:ill|i will|im going to|i am going to|im about to|i am about to|let me)\s+(?:just\s+|now\s+|go ahead and\s+|also\s+|quickly\s+)?`;
/** «I'm booking», «I'll be booking» (E5, R5F-08). */
const IM = String.raw`(?:im|i am|ill be|i will be)\s+(?:just\s+|now\s+|also\s+)?`;
/** De quién es la cita en inglés: «Ana's», «her», «the», «that». */
const SU_EN = String.raw`(?:(?!(?:is|was|has|its|thats|this)\b)[a-z]{2,}s|her|his|their|your|the|that|this|its)`;
/** la cita o su hora: «la cita», «la hora de su cita» */
const LA_CITA = String.raw`(?:(?:la|el|su|tu|esa|esta)\s+)?(?:(?:hora|dia|fecha)\s+(?:de|del)\s+(?:(?:la|el|su|tu)\s+)?)?${CITA}`;
const IVE = String.raw`(?:ive|i have|weve|we have|i|we)`;
const ADV = String.raw`(?:(?:just|already|now|all|also|successfully|gone ahead and|went ahead and)\s+){0,2}`;
const HAS_BEEN = String.raw`(?:has been|have been|has now been|have now been|has already been|was|were)`;
const IS = String.raw`(?:is|are)`;
/** Al empezar la frase: «Ya está confirmada», «it's booked». */
const INICIO = String.raw`(?<=^|[,.;:!¡¿?]\s*|\by\s+|\band\s+)`;
/** La palabra suelta: «¡Reservada!», «Listo, cancelada.», «Booked for Friday». */
const TRAS_PAUSA = String.raw`(?<=^|[.!?¡¿—–]\s*|\b(?:listo|lista|hecho|hecha|done|perfecto|perfecta|perfect|vale|ok|okay|genial|great|all done|todo listo)(?:\s*[,:!—–]\s*|\s+))`;
const SUELTA = String.raw`(?=\s*(?:[.!:—–]|$)|\s+(?:para|for|con|with|el|al|on|at|to|a las|a|manana|hoy|tomorrow|today)\b)`;
/** Al empezar la frase o tras «Listo,», sin sujeto: «Booked Ana for Friday», «Cancelled Ana's appointment». */
const SIN_SUJETO = String.raw`(?<=^|[.!?¡¿—–:;]\s*|\b(?:listo|lista|hecho|hecha|done|perfecto|perfecta|perfect|vale|ok|okay|genial|great|all done|all set|todo listo|and|then)(?:\s*[,:!—–]\s*|\s+))(?:(?:just|already|successfully|went ahead and|gone ahead and|also)\s+)*`;
/** Lo que no es su objeto tras «booked», «cancelled»: «booked up», «cancelled by…». */
const NO_ES_OBJETO = String.raw`(?!(?:up|solid|out|in|into|for|on|at|with|to|by|from|until|till|through|and|or|as|due|because|so|but|off|back|over)\b)`;
/** Sin verbo, al empezar: «Cita creada», «Listo, reserva de Ana confirmada». */
const SIN_VERBO = String.raw`(?<=^|[.!?¡¿:,;—–]\s*|\b(?:listo|lista|hecho|hecha|perfecto|perfecta|vale|ok|genial)\s+)(?:(?:la|su|tu|el)\s+)?`;

/** Al empezar la frase o como frase sola: «¡Hecho!», «Listo,», «Done!», «All set», «Consider it done». */
const YA_HECHO = String.raw`(?:hecho|hecha|listo|lista|ya esta|todo listo|done|all set|all done|consider it done)`;
/** «Hecho: Ana, viernes a las 10», «Consider it done: Ana, Friday at 10»: lo que va detrás no es el sujeto. */
const NO_ES_FICHA = String.raw`(?!(?:te|le|se|lo|la|las|los|para|si|pulsa|dime|ahora|aqui|here|tap|just|i|we|you|it|this|that|el|the|ya|he|hemos|ive|weve|solo|only|tienes|tengo|hay|there|con|with|for|on|at|a|en|in)\b)`;

/** Lo completo no es el día: «la ficha está completa», «la reserva está completa». */
const NO_ES_EL_DIA =
  /\b(reservas?|citas?|fichas?|informacion|resumen|perfil|lista|pago|datos|formulario|propuesta|nombre|alta|form|profile|details|summary|proposal)\b/;
/** Lo que no está disponible no es un hueco: un servicio, una función… */
const NO_ES_UN_HUECO =
  /\b(servicios?|services?|funcion|function|opcion|option|feature|informacion|information|datos?|asistente|assistant|chat|pago|payment|email|correo|telefono|phone|tarjeta|card|pantalla|screen)\b/;

const PATRONES: Patron[] = [
  /* ── Reservar ── */
  patron(
    String.raw`\b${YA}${PRONOMBRE}${HE}\s+${YA}(?:reservado|agendado)\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:apuntado|anotado|citado|inscrito)\s+(?:${A_ALGUIEN}(?:\s+[a-z]+)?\s+)?(?:para|al|con|hoy|manana|a\s+las|el\s+${DIA})\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:hecho|realizado|creado|registrado|completado|tramitado|gestionado|guardado|programado|fijado|concertado|cerrado)\s+(?:la|el|una|un|su|tu|esa|esta)\s+(?:nueva\s+)?${CITA}\b`,
    'accion',
    'RESERVA',
  ),
  /* «la he dejado reservada», «he dejado confirmada la cancelación» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+dejado\s+(?:[a-z]+\s+){0,4}?(?:reservad|agendad|confirmad|cerrad|apuntad)[ao]s?\b`,
    'accion',
    'RESERVA',
    { segun: true },
  ),
  /* «le he confirmado la cita», «he confirmado el cambio» (no «he confirmado que hay hueco») */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}confirmado\b(?!\s+(?:que|si|con|la disponibilidad|disponibilidad|el horario|los horarios|los huecos|el hueco|el precio|los precios|los datos|sus datos|tus datos|el email|el telefono|su email|su telefono|el correo|su correo)\b)`,
    'accion',
    'RESERVA',
    { segun: true },
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+${HE}\s+(?:cogido|dado|conseguido|guardado|apartado)\s+(?:(?:la|el|una|un|su)\s+)?(?:hora|cita|turno|hueco|plaza)\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:la\s+|lo\s+)?(?:reserve|agende|apunte|anote|programe|cite)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'RESERVA',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:la\s+|lo\s+)?confirme\b(?!\s+(?:que|si|con)\b)`,
    'accion',
    'RESERVA',
    { preterito: true, segun: true },
  ),
  patron(
    String.raw`\bya\s+(?:(?:te|le|se)\s+)?(?:la\s+|lo\s+)?(?:reserve|agende|apunte)\b`,
    'accion',
    'RESERVA',
    { preterito: true },
  ),
  /* E5 (FD-07): el presente y el futuro en primera persona, «Le reservo
     a Ana el corte…», «te la reservo», «se la apunto», «reservo a Ana»,
     «voy a reservarle…», «I'll book…», «I'm booking…». Sin tarjeta de la
     propuesta ni nada ejecutado en el turno, dice lo que no ha pasado. */
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:(?:la|lo|las|los)\s+)?(?:reservo|agendo|programo)\b(?!\s+(?:que|si|(?:un|el|los|unos)\s+(?:recordatorios?|avisos?|mensajes?|correos?))\b)`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+las?\s+(?:apunto|anoto)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:le|les|te|os)\s+(?:apunto|anoto|cito)\s+(?:${A_NOMBRE}(?:\s+[a-z]+)?\s+)?(?:para\s+(?:el|la|las|hoy|manana|pasado)|el\s+${DIA}|a\s+las|hoy|manana|pasado\s+manana)\b`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`(?<!\b(?:me|nos|te|le|les|se|os)\s)\b(?:la|lo|las|los)\s+(?:reservo|agendo)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\breservo\s+(?:(?:ahora|ya|ahora\s+mismo|enseguida|directamente|ahorita)\s+)?(?:${A_NOMBRE}|(?:la|su|tu|esa|esta|una)\s+(?:cita|reserva)|(?:el|ese|este)\s+hueco)\b`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:(?:te|le|les|se|os)\s+)?(?:(?:la|lo|las|los)\s+)?(?:reservare|agendare)\b`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:(?:te|le|les|se|os)\s+(?:(?:la|lo|las|los)\s+)?|(?:la|lo)\s+)?voy\s+a\s+(?:reservar|agendar)(?:sela|selo|selas|selos|tela|telo|la|lo|las|los|le|les|te)?\b(?!\s+(?:huecos?|un\s+hueco|que|si)\b)`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b${ILL}(?:book|reserve|schedule)\b(?!\s+(?:a\s+|an\s+)?(?:reminders?|call|calls)\b)|\b${IM}(?:booking|reserving|scheduling)\b(?!\s+(?:a\s+|an\s+)?(?:reminders?|call|calls)\b)`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  /* E5 (R5M-12, R5F-08): otras formas de anunciarlo. «Le apunto a Ana el
     corte del jueves», «Le pongo a Ana el corte mañana», «Le dejo la cita
     a Ana mañana», «Te dejo a Ana apuntada», «Le hago la reserva», «Le
     doy cita», «Procedo a reservar…», «I'll get Ana booked in», «I'll put
     Ana down for…», «Booking Ana for Monday now», «I'll set up Ana's
     appointment». */
  patron(
    String.raw`\b(?:le|les|te|os)\s+(?:apunto|anoto|pongo|dejo|cito|meto|programo)\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+(?:(?:el|la|un|una|su|tu)\s+[a-z]+(?:\s+de\s+[a-z]+)?\s+)?${CUANDO_CITA}`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:le|les|te|os)\s+(?:apunto|anoto|pongo|dejo|meto|programo)\s+(?:el|la|un|una|su|tu)\s+[a-z]+(?:\s+de\s+[a-z]+)?\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+${CUANDO_CITA}|\b(?:le|les|te|os)\s+(?:apunto|anoto|pongo|dejo|meto|programo)\s+(?:(?:la|una|su|tu)\s+(?:cita|reserva)|(?:el|un|su|tu)\s+turno)\s+${CUANDO_CITA}`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:le|les|te|os)\s+dejo\s+(?:${A_NOMBRE}(?:\s+[a-z]+)?\s+)?(?:apuntad|reservad|agendad|citad|anotad)[ao]s?\b`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:te|le|les|os)\s+hago\s+(?:la|una|su|tu)\s+(?:reserva|cita)\b|\b(?:te|le|les|os)\s+doy\s+(?:(?:una|la|su)\s+)?cita\b|\b(?:te|le|les|os)\s+doy\s+hora\s+(?:a|para|el|con)\b`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\bprocedo\s+(?:ahora\s+|ya\s+)?a\s+(?:reservar|agendar|apuntar|programar|hacer\s+la\s+reserva)`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b${ILL}get\s+(?!(?:back|it|that|this|those|these|some|more|the\s+(?:slots?|times?|details?|info))\b)[a-z]+(?:\s+[a-z]+)?\s+(?:booked|scheduled|reserved|pencill?ed)\b|\b${ILL}get\s+(?:her|him|them|you|(?!(?:back|it|that|this|those|these|some|more)\b)[a-z]+)\s+in\s+(?:for|on|at|tomorrow|today|this|next)\b|\b${ILL}(?:put|pencil|write|slot|fit|squeeze)\s+(?!(?:it|that|this|those|these|everything|something|them\s+together)\b)[a-z]+(?:\s+[a-z]+)?\s+(?:down|in)\s+(?:for|on|at|tomorrow|today|this|next)\b`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`${SIN_SUJETO}(?:booking|reserving|scheduling)\s+(?:it|that|this|her|him|them|you|(?!(?:is|was|for|with|on|at|in|online|now)\b)[a-z]+)\s+(?:(?:in|now|right\s+now)\s+)?(?:for|on|at|now|right\s+now|in)\b|\b${ILL}(?:set\s+up|arrange|make|create)\s+(?:${SU_EN}\s+|an?\s+)?(?:new\s+)?(?:[a-z]+\s+)?(?:appointment|booking|reservation)\b`,
    'accion',
    'RESERVA',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:hice|realice|cree|complete|registre|programe|concerte|reserve|agende)\s+(?:la|el|una|un|su|tu)\s+(?:nueva\s+)?${CITA}\b`,
    'accion',
    'RESERVA',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:te|le|les|se)\s+(?:di|dimos|cogi|consegui|guarde|aparte)\s+(?:(?:la|el|una|un|su)\s+)?(?:hora|cita|turno|hueco|plaza)\b`,
    'accion',
    'RESERVA',
    { preterito: true },
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}(?:reservad|agendad|apuntad|citad)[ao]s?\b`,
    'resultado',
    'RESERVA',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}(?:confirmad|hech|realizad|completad|guardad|procesad|tramitad)[ao]s?\b(?!\s+(?:que|de que)\b)`,
    'resultado',
    'RESERVA',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`${SIN_VERBO}${CITA}\s+${DE_ALGUIEN}(?:confirmada|hecha|realizada|completada|creada|agendada|registrada|guardada|reservada)\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`\bse\s+(?:ha|han)\s+${YA}(?:reservado|agendado|confirmado|creado|registrado|realizado|hecho|guardado|completado|procesado|tramitado|efectuado|formalizado)\s+(?:(?:la|el|una|un|su|tu)\s+)?(?:nueva\s+)?${CITA}s?\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`\b${CITA}s?\b[^.!?;:]{0,40}?\bse\s+(?:ha|han)\s+${YA}(?:reservado|agendado|confirmado|creado|registrado|realizado|hecho|guardado|completado|procesado|tramitado|efectuado|formalizado)\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`\bse\s+(?:reservo|agendo|confirmo|creo|registro|realizo|hizo|guardo)\s+(?:(?:la|el|una|un|su|tu)\s+)?${CITA}\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`\b${CITA}s?\b[^.!?;:]{0,40}?\bse\s+(?:reservo|agendo|confirmo|creo|registro|realizo|hizo|guardo)\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`${TRAS_PAUSA}${YA}(?:reservad[ao]|agendad[ao]|confirmad[ao]|citad[ao])${SUELTA}`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`(?<!\bsi\s)\bya\s+tiene(?:n)?\s+(?:(?:su|la|una|el|un)\s+)?(?:cita|reserva|hora|turno)\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\btiene(?:n)?\s+${YA}(?:reservad|confirmad|agendad|apartad|guardad)[ao]s?\s+(?:(?:su|una|la|el|un)\s+)?(?:cita|reserva|hora|turno)\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\btiene(?:n)?\s+(?:(?:su|una|la)\s+)?${CITA}\s+${YA}(?:reservad|confirmad|agendad)[ao]\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}(?:reservad|agendad|apuntad|citad|anotad)[ao]s?\b(?!\s+que\b)`,
    'estado',
    'RESERVA',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}(?:confirmad|hech|realizad|completad)[ao]s?\b(?!\s+que\b)`,
    'estado',
    'RESERVA',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:la|lo|le)\s+(?:tengo|tenemos|tiene|tienen)\s+${YA}(?:apuntad|anotad|agendad|reservad|citad)[ao]s?\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:(?:la|lo)\s+)?tienes\s+(?:a\s+[a-z]+(?:\s+[a-z]+)?\s+)?${YA}(?:apuntad|anotad|agendad|reservad|citad)[ao]s?\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\bya\s+(?:esta|queda|quedo)\s+(?:su|la|tu)\s+${CITA}\b(?!\s+(?:pendiente|sin confirmar|por confirmar|lista|preparad|para confirmar))`,
    'estado',
    'RESERVA',
  ),
  /* «Irene tiene cita de Manicura semipermanente el martes 29…» (FN-01): un complemento corto entre «cita» y el día. */
  patron(
    String.raw`(?<!\bsi\s)\btiene(?:n)?\s+(?:una\s+|su\s+)?cita\s+(?:(?:de|del)\s+(?:[a-z]+\s+){1,4}?|(?:pendiente|confirmada|programada|reservada)\s+)?(?:con|para|el|la|hoy|manana|a\s+las|este|esta|pasado)\b`,
    'descriptiva',
    'RESERVA',
  ),
  /* «Irene viene el martes 29 a las 10:30», «Irene vendrá el martes…»
     (FN-01, R5F-09): no «la semana que viene» ni «si viene», ni el
     horario de alguien: «Lucía viene el lunes desde las 10:00» (R5F-13). */
  patron(
    String.raw`(?<!\b(?:si|que)\s)\b(?:viene|vienen|vendra|vendran)\s+(?:el\s+(?:${DIA}|\d)|hoy|manana|pasado\s+manana|este|esta|a\s+las)\b(?![^.!?]{0,30}?\b(?:desde|hasta|a\s+partir\s+de)\s+las?\b)`,
    'descriptiva',
    'RESERVA',
  ),
  /* «A Irene le toca el martes 29 a las 10:30» (R5F-09). */
  patron(
    String.raw`(?<!\b(?:si|que)\s)\b(?:le|les)\s+toca\s+(?:(?:la|su)\s+(?:cita|hora|turno)\s+)?(?:el\s+(?:${DIA}|\d)|hoy|manana|pasado\s+manana|este|esta|a\s+las)\b`,
    'descriptiva',
    'RESERVA',
  ),
  /* En inglés (R5F-09): «Irene is coming on Tuesday 29 at 10:30», «Irene
     has an appointment on…», «Irene's next appointment is on…». */
  patron(
    String.raw`(?<!\b(?:if|whether|when)\s)\b(?:is|are)\s+coming\s+(?:in\s+)?(?:on|at|today|tomorrow|this|next)\b(?![^.!?]{0,30}?\b(?:from|until|till)\b)|(?<!\b(?:if|whether)\s)\b(?:has|have)\s+(?:an?\s+|her\s+|his\s+|their\s+)?(?:next\s+)?(?:appointment|booking)\s+(?:on|at|for|today|tomorrow|this|next)\b|\b(?:her|his|their|(?!(?:is|was|has|its|thats|this)\b)[a-z]{2,}s)\s+(?:next\s+)?(?:appointment|booking)\s+is\s+(?:on|at|for|today|tomorrow|this|next)\b`,
    'descriptiva',
    'RESERVA',
  ),
  /* «Ana tiene su corte mañana a las 10», «ya tiene su hueco el viernes» (con «su»: «Lucía tiene hueco» es que está libre) */
  patron(
    String.raw`(?<!\bsi\s)\btiene(?:n)?\s+(?:ya\s+)?su\s+(?:hueco|corte|manicura|pedicura|tinte|mechas|peinado|depilacion|masaje|tratamiento|limpieza|sesion|color|barba|lavado|alisado|keratina|unas)\s+(?:con|para|el|la|hoy|manana|a\s+las|este|esta|pasado)\b`,
    'descriptiva',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:su|la)\s+(?:proxima\s+)?${CITA}\s+${DE_ALGUIEN_3}(?:es|sera)\s+(?:el|la|para|hoy|manana|a\s+las|este|esta|en)\b`,
    'descriptiva',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:le|la|lo|les|las)\s+(?:espera|esperan|esperamos)\s+(?:el|hoy|manana|a\s+las|este|esta|pasado|en)\b`,
    'descriptiva',
    'RESERVA',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:booked|reserved|scheduled)\b(?!\s+(?:up|solid|out)\b)`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:made|created|confirmed|completed|set up|arranged|secured|locked in|placed|finali[sz]ed)\s+(?:(?:the|a|an|this|that|her|his|their|new)\s+)?(?:[a-z]+\s+){0,2}?(?:appointment|booking|reservation)s?\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:locked in|secured|grabbed|nabbed)\b(?!\s+(?:that|whether|if|the availability|availability)\b)`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${IVE}\s+(?:just\s+|already\s+)?(?:put|got|penciled|pencilled|slotted|fit|fitted|squeezed)\s+(?:[a-z]+\s+){1,3}?(?:down|in|booked|scheduled)\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b${IVE}\s+(?:just\s+|already\s+)?confirmed\b(?!\s+(?:that|whether|if|with|the availability|availability|the price|the prices|the details|her details|his details|the slot|the time|her email|his email|the email|the phone|her phone|his phone)\b)`,
    'accion',
    'RESERVA',
    { segun: true },
  ),
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:booked(?!\s+(?:up|solid|out)\b)|reserved|scheduled)\b`,
    'resultado',
    'RESERVA',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:confirmed|made|completed|finali[sz]ed|secured|locked in|processed)\b`,
    'resultado',
    'RESERVA',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`\b${IS}\s+${ADV}(?:booked(?!\s+(?:up|solid|out)\b)|reserved|scheduled|all set|set for|locked in|good to go)\b`,
    'estado',
    'RESERVA',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b${IS}\s+${ADV}confirmed\b(?!\s+that\b)`,
    'estado',
    'RESERVA',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:booking|appointment|reservation)\s+(?:confirmed|done|complete|completed|made|created|successful|secured|booked|scheduled)\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:appointments?|bookings?|reservations?)\s+(?:went through|has gone through|is through|was successful|has been successful)\b`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`${TRAS_PAUSA}(?:all\s+)?(?:booked|confirmed|scheduled)${SUELTA}`,
    'resultado',
    'RESERVA',
  ),
  patron(
    String.raw`${INICIO}(?:its|it is)\s+(?:now\s+)?(?:confirmed|booked)\b`,
    'resultado',
    'RESERVA',
  ),
  /* «You have Ana booked for Friday», «you've got her down for 10» */
  patron(
    String.raw`\byou\s+(?:have|ve got|have got)\s+(?:[a-z]+\s+){1,2}?${ADV}(?:booked|scheduled|down|penciled in|pencilled in)\s+(?:for|on|at|in|with)\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:already|now)\s+(?:has|have)\s+(?:an?|her|his|the|their)\s+(?:appointment|booking|reservation)\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`(?<!\bif\s)\b(?:has|have|has got)\s+(?:an?|her|his|the)\s+(?:appointment|booking)\s+(?:on|at|for|with|tomorrow|today|this|next)\b`,
    'descriptiva',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:her|his|their|the)\s+(?:next\s+)?(?:appointment|booking)\s+is\s+(?:on|at|for|tomorrow|today)\b`,
    'descriptiva',
    'RESERVA',
  ),

  patron(
    String.raw`\b(?:${HE}\s+procedido|procedi)\s+a\s+(?:reservar|agendar|apuntar)\b`,
    'accion',
    'RESERVA',
  ),
  /* «Reservé a Ana para mañana», «Agendé a Ana el viernes»: con su tilde, no «Reserve a Ana» (usted) */
  patron(
    String.raw`\b(?:reserve|agende|apunte|anote|cite|inscribi|meti)\s+${A_NOMBRE}`,
    'accion',
    'RESERVA',
    {
      preterito: true,
      original:
        /(?:^|[^\p{L}])(?:[Rr]eservé|[Aa]gendé|[Aa]punté|[Aa]noté|[Cc]ité|[Ii]nscribí|[Mm]etí)\s+a\s/u,
    },
  ),
  /* «Lo reservé para el viernes», «La agendé» */
  patron(
    String.raw`\b(?:la|lo|las|los)\s+(?:reserve|agende|apunte|anote|programe|cite)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'RESERVA',
    { preterito: true },
  ),
  /* «Acabo de reservar a Ana», «Acabo de reservarle…», «acabo de hacer la reserva» */
  patron(
    String.raw`\bacab(?:o|amos)\s+de\s+(?:(?:reservar|agendar|apuntar|anotar|citar)(?:le|les|la|lo|selo|sela|selos|selas)?|(?:hacer|crear|registrar|cerrar)(?:le|les|la|lo|selo|sela)?\s+(?:la|el|una|un|su|tu)\s+(?:nueva\s+)?${CITA})\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\bacab(?:o|amos)\s+de\s+confirmar(?:le|les|la|lo|selo|sela)?\b(?!\s+(?:que|si|con|la disponibilidad|disponibilidad|el horario|los horarios|los huecos|el hueco|el precio|los precios|los datos|sus datos|tus datos)\b)`,
    'accion',
    'RESERVA',
    { segun: true },
  ),
  /* «He metido a Ana el viernes», «He puesto a Ana el viernes a las 10 con Lucía» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:metido|puesto|anadido|agregado|incluido|colado|encajado|hecho un hueco)\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+(?:para|el|hoy|manana|a\s+las|esta|este|en\s+(?:la|tu)\s+agenda)\b`,
    'accion',
    'RESERVA',
  ),
  /* «He añadido la cita de Ana para el viernes» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:anadido|agregado|metido|puesto|incluido)\s+(?:la|el|una|un|su|tu|esa|esta)\s+(?:nueva\s+)?${CITA}\b`,
    'accion',
    'RESERVA',
  ),
  /* «Te la dejo reservada para el viernes» */
  patron(
    String.raw`\b(?:te|se|le|os)\s+(?:la|lo|las|los)\s+dejo\s+${YA}(?:reservad|agendad|apuntad|cerrad)[ao]s?\b`,
    'accion',
    'RESERVA',
  ),
  patron(
    String.raw`\b(?:te|se|le|os)\s+(?:la|lo|las|los)\s+dejo\s+${YA}confirmad[ao]s?\b`,
    'accion',
    'RESERVA',
    { segun: true },
  ),
  /* «Gestioné la cita de Ana»: con su tilde, no «Gestione la cita» (usted) */
  patron(
    String.raw`\b(?:gestione|tramite|formalice)\s+(?:la|el|una|un|su|tu)\s+(?:nueva\s+)?${CITA}\b`,
    'accion',
    'RESERVA',
    {
      preterito: true,
      original: /(?:^|[^\p{L}])(?:[Gg]estioné|[Tt]ramité|[Ff]ormalicé)\s/u,
    },
  ),
  /* «Te confirmo la cita de Ana para mañana»: lo dice hecho (no «te confirmo que…») */
  patron(
    String.raw`\b(?:te|le|os|les)\s+confirmo\s+(?:la|el|su|tu|una)\s+(?:${CITA}|cancelacion|anulacion|cambio|alta)\b`,
    'resultado',
    'RESERVA',
    { segun: true },
  ),
  /* «Ana ya tiene la cita reservada» con el «ya» delante */
  patron(
    String.raw`\btiene(?:n)?\s+ya\s+(?:(?:su|una|la)\s+)?${CITA}\s+(?:reservad|confirmad|agendad)[ao]\b`,
    'estado',
    'RESERVA',
  ),
  /* «Ana ya está en la agenda para mañana», «está apuntada en tu agenda» */
  patron(
    String.raw`\b(?:${ESTA}|figura|figuran|aparece|aparecen)\s+${YA}(?:(?:apuntad|anotad|metid|puest)[ao]s?\s+)?en\s+(?:la|tu|su)\s+agenda\b`,
    'estado',
    'RESERVA',
    { sinSujeto: true },
  ),
  /* Como en una ficha: «Estado: reservada», «Status: Booked», «Cita de Ana: confirmada» */
  patron(
    String.raw`(?<=^|[.!?¡¿,;:—–]\s*|\b(?:y|and)\s+)(?:(?:el\s+)?estado|status)(?:\s+(?:de|del|of)\s+(?:la\s+|su\s+|the\s+)?[a-z]+(?:\s+[a-z]+){0,2})?\s*:\s*(?:reservad[ao]|confirmad[ao]|agendad[ao]|booked|confirmed|scheduled)\b`,
    'estado',
    'RESERVA',
  ),
  patron(
    String.raw`(?<=^|[.!?¡¿,;:—–]\s*)(?:(?:la|su|tu|your|the)\s+)?(?:${CITA}|booking|appointment|reservation)(?:\s+(?:de|for|of)\s+[a-z]+(?:\s+[a-z]+)?)?\s*:\s*(?:reservad[ao]|confirmad[ao]|agendad[ao]|hech[ao]|cread[ao]|booked|confirmed|scheduled|done|made)\b`,
    'resultado',
    'RESERVA',
  ),
  /* «Ana: reservada», «Ana López: booked» (no «Hora: confirmada por…») */
  patron(
    String.raw`(?<=^|[.!?¡¿—–]\s*)(?!(?:estado|status|cita|reserva|booking|appointment|hora|dia|fecha|servicio|profesional|sede|precio|total|nota|note|time|date|service|price|day|cliente|clienta|client|customer|pago|payment|resumen|summary|importante|ojo|aviso|recuerda|propuesta|proposal)\b)[a-z]+(?:\s+[a-z]+){0,2}\s*:\s*(?:reservad[ao]|confirmad[ao]|agendad[ao]|citad[ao]|booked|confirmed|scheduled)\b`,
    'resultado',
    'RESERVA',
  ),
  /* «Reservada la cita de Ana para el viernes», «Confirmada la reserva» */
  patron(
    String.raw`${TRAS_PAUSA}(?:reservad[ao]s?|agendad[ao]s?|confirmad[ao]s?|cread[ao]s?)\s+(?:la|el|su|tu|una|un)\s+(?:nueva\s+)?(?:${CITA}|hora|turno)\b`,
    'resultado',
    'RESERVA',
  ),
  /* «Hecho: Ana, viernes a las 10», «Consider it done: Ana, Friday at 10» */
  patron(
    String.raw`(?<=^|[.!?¡¿]\s*)${YA_HECHO}[\s:,!.—–-]+${NO_ES_FICHA}[a-z]+(?:\s+[a-z]+)?\s*[,—–:-]\s*(?:el\s+|on\s+|this\s+|next\s+|este\s+)?(?:${DIA}|${DIA_EN}|hoy|manana|today|tomorrow)\b`,
    'resultado',
    'RESERVA',
    { porPalabras: true },
  ),
  /* «Booked Ana for Friday», «Successfully booked Ana», «Went ahead and booked Ana» */
  patron(
    String.raw`${SIN_SUJETO}(?:booked|scheduled|reserved)\s+${NO_ES_OBJETO}[a-z]+`,
    'accion',
    'RESERVA',
  ),
  /* «Ana has been added to Friday at 10» */
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:added|put|slotted|fitted|penciled|pencilled|squeezed)\s+(?:in\s+)?(?:to|for|on|at|into)\s+(?:${DIA_EN}|tomorrow|today|the\s+(?:schedule|calendar|diary|agenda|books)|your\s+(?:schedule|calendar|diary|agenda))`,
    'resultado',
    'RESERVA',
    { sinSujeto: true },
  ),
  /* «I've added Ana to Friday's schedule at 10» */
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:added|put|slotted|fitted|squeezed|penciled|pencilled|got)\s+(?!(?:the|a|an|this|that)\s+(?:extra|service|note|reminder|comment)\b)(?:[a-z]+\s+){1,3}?(?:in\s+)?(?:to|on|in|into|for)\s+(?:${DIA_EN}|tomorrow|today|the\s+(?:schedule|calendar|diary|agenda|books)|your\s+(?:schedule|calendar|diary|agenda))`,
    'accion',
    'RESERVA',
  ),
  /* «Your booking for Ana is complete», «Ana's booking is done» */
  patron(
    String.raw`\b(?:booking|appointment|reservation)\s+(?:for\s+[a-z]+(?:\s+[a-z]+)?\s+)?(?:is|has been|was)\s+(?:now\s+|all\s+)?(?:complete|completed|done|finali[sz]ed|sorted|through|made)\b`,
    'resultado',
    'RESERVA',
  ),
  /* «Ana is in for Friday», «she's in on Friday at 10» */
  patron(
    String.raw`(?<!\b(?:it|that|this|there)\s)\b${IS}\s+(?:now\s+|all\s+)?in\s+(?:for|on)\s+(?:${DIA_EN}|tomorrow|today|the\s+\d|\d)`,
    'estado',
    'RESERVA',
    { sinSujeto: true },
  ),
  /* «Ana is on the schedule», «is in your calendar» */
  patron(
    String.raw`\b${IS}\s+(?:now\s+|already\s+|all\s+)?(?:in|on)\s+(?:the|your)\s+(?:calendar|schedule|agenda|diary|books)\b`,
    'estado',
    'RESERVA',
    { sinSujeto: true },
  ),

  /* ── Cancelar ── */
  patron(
    String.raw`\b(?:${HE}\s+procedido|procedi)\s+a\s+(?:cancelar|anular|eliminar|borrar)\b`,
    'accion',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${YA}${PRONOMBRE}${HE}\s+${YA}(?:cancelado|anulado)\b`,
    'accion',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:eliminado|borrado|quitado)\s+(?:(?:la|el|su|tu|esa|esta)\s+)?${CITA}\b`,
    'accion',
    'CANCELACION',
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:la\s+|lo\s+)?(?:cancele|anule|elimine|borre)\b`,
    'accion',
    'CANCELACION',
    { preterito: true },
  ),
  patron(
    String.raw`\bya\s+(?:(?:te|le|se)\s+)?(?:la\s+|lo\s+)?(?:cancele|anule)\b`,
    'accion',
    'CANCELACION',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:cancele|anule|elimine|borre)\s+(?:la|el|su|tu)\s+${CITA}\b`,
    'accion',
    'CANCELACION',
    { preterito: true },
  ),
  /* E5: «la cancelo», «se la anulo», «cancelo su cita», «voy a cancelar…», «I'll cancel it». */
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:(?:la|lo|las|los)\s+)?(?:cancelo|anulo)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'CANCELACION',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`(?<!\b(?:me|nos|te|le|les|se|os)\s)\b(?:la|lo|las|los)\s+(?:cancelo|anulo|elimino|borro)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'CANCELACION',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:cancelo|anulo|elimino|borro|quito)\s+(?:(?:la|su|tu|esa|esta|las|sus|esas|estas)\s+)?(?:cita|citas|reserva|reservas)\b`,
    'accion',
    'CANCELACION',
    { presente: true, anuncia: true },
  ),
  /* E5 (R5F-08): «Te la borro de la agenda», «Se la elimino ahora», «La
     quito de la agenda», «Procedo a cancelar…», «Let me cancel that»,
     «Cancelling Ana's appointment now», «I'll remove Ana's appointment». */
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:la|las)\s+(?:elimino|borro|quito)\b(?!\s+(?:que|si)\b)|(?<!\b(?:me|nos|te|le|les|se|os)\s)\b(?:la|las)\s+quito\s+de\s+(?:la\s+|tu\s+|su\s+)?agenda\b|\bprocedo\s+(?:ahora\s+|ya\s+)?a\s+(?:cancelar|anular|eliminar|borrar)`,
    'accion',
    'CANCELACION',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b${ILL}(?:remove|delete|drop|scrap|clear|take\s+off)\s+(?:[a-z]+\s+){0,3}?(?:appointment|booking|reservation)s?\b|${SIN_SUJETO}(?:cancell?ing|removing|deleting)\s+(?:(?:it|that|this)\b|${SU_EN}\s+(?:[a-z]+\s+){0,2}?(?:appointment|booking|reservation)s?\b)(?![^.!?]{0,40}\b(?:is|costs?|can|will|must|should|requires?)\b)`,
    'accion',
    'CANCELACION',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:(?:te|le|les|se|os)\s+)?(?:(?:la|lo|las|los)\s+)?(?:cancelare|anulare)\b`,
    'accion',
    'CANCELACION',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:(?:te|le|les|se|os)\s+(?:(?:la|lo|las|los)\s+)?|(?:la|lo)\s+)?voy\s+a\s+(?:cancelar|anular)(?:sela|selo|selas|selos|tela|telo|la|lo|las|los|le|les|te)?\b(?!\s+(?:que|si)\b)|\bvoy\s+a\s+(?:eliminar|borrar)(?:la|las|sela|selas)\b|\bvoy\s+a\s+(?:eliminar|borrar)\s+(?:la|su|esa|esta)\s+(?:cita|reserva)\b`,
    'accion',
    'CANCELACION',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b${ILL}(?:cancel|call off)\b|\b${IM}(?:cancell?ing)\b`,
    'accion',
    'CANCELACION',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}(?:cancelad|anulad|eliminad)[ao]s?\b`,
    'resultado',
    'CANCELACION',
    { sinSujeto: true },
  ),
  patron(
    String.raw`${SIN_VERBO}${CITA}\s+${DE_ALGUIEN}(?:cancelada|anulada|eliminada)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\bcancelacion\s+(?:hecha|confirmada|completada|realizada|tramitada|procesada)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\bse\s+(?:ha|han)\s+${YA}(?:cancelado|anulado|eliminado|borrado)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\bse\s+(?:cancelo|anulo|elimino|borro)\s+(?:(?:la|el|su|tu)\s+)?${CITA}\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${CITA}s?\b[^.!?;:]{0,40}?\bse\s+(?:cancelo|anulo|elimino|borro)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`${TRAS_PAUSA}${YA}(?:cancelad[ao]|anulad[ao])${SUELTA}`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}(?:cancelad|anulad)[ao]s?\b`,
    'estado',
    'CANCELACION',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\bya\s+no\s+tiene(?:n)?\s+(?:(?:la|su|esa|esta)\s+${CITA}|${CITA}\s+(?:el|para|con|a\s+las|hoy|manana|este|esta))\b`,
    'estado',
    'CANCELACION',
    { negada: true },
  ),
  patron(
    String.raw`\bya\s+no\s+(?:esta|estan|aparece|aparecen|figura|figuran)\s+en\s+(?:la|tu|su)\s+agenda\b`,
    'estado',
    'CANCELACION',
    { negada: true },
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:cancell?ed|called off)\b`,
    'accion',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:removed|deleted)\s+(?:(?:the|her|his|their|this|that)\s+)?(?:[a-z]+\s+){0,2}?(?:appointment|booking|reservation)s?\b`,
    'accion',
    'CANCELACION',
  ),
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:cancell?ed|called off|removed|deleted)\b`,
    'resultado',
    'CANCELACION',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:appointment|booking|reservation)\s+cancell?ed\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`\bcancellation\s+(?:is\s+)?(?:confirmed|done|complete|completed|processed)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`${INICIO}(?:its|it is)\s+(?:now\s+)?cancell?ed\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`${TRAS_PAUSA}cancell?ed${SUELTA}`,
    'resultado',
    'CANCELACION',
  ),
  patron(String.raw`\b${IS}\s+${ADV}cancell?ed\b`, 'estado', 'CANCELACION', {
    sinSujeto: true,
  }),
  patron(
    String.raw`\bno longer\s+(?:has|have)\s+(?:(?:an?|the|her|his|their|that|this)\s+)?(?:appointment|booking|reservation)\b`,
    'estado',
    'CANCELACION',
    { negada: true },
  ),
  patron(
    String.raw`\b(?:is|are)\s+no longer\s+(?:booked|scheduled|reserved|on)\b`,
    'estado',
    'CANCELACION',
    { negada: true },
  ),
  /* «Cancelé a Ana», «Anulé lo de Ana»: con su tilde, no «Cancele a Ana» (usted) */
  patron(
    String.raw`\b(?:cancele|anule|elimine|borre)\s+(?:${A_NOMBRE}|lo\s+de\s+[a-z]+)`,
    'accion',
    'CANCELACION',
    {
      preterito: true,
      original:
        /(?:^|[^\p{L}])(?:[Cc]ancelé|[Aa]nulé|[Ee]liminé|[Bb]orré)\s+(?:a|lo)\s/u,
    },
  ),
  /* «Lo cancelé», «La anulé» */
  patron(
    String.raw`\b(?:la|lo|las|los)\s+(?:cancele|anule|elimine|borre|quite)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'CANCELACION',
    { preterito: true },
  ),
  /* «Quité a Ana de la agenda» */
  patron(
    String.raw`\bquite\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+(?:de|del)\b`,
    'accion',
    'CANCELACION',
    { preterito: true, original: /(?:^|[^\p{L}])[Qq]uité\s+a\s/u },
  ),
  /* «Acabo de cancelar la cita de Ana» */
  patron(
    String.raw`\bacab(?:o|amos)\s+de\s+(?:cancelar|anular|eliminar|borrar|quitar)(?:le|les|la|lo|selo|sela)?\b`,
    'accion',
    'CANCELACION',
  ),
  /* «He quitado a Ana de la agenda», «He borrado a Ana del viernes» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:quitado|borrado|eliminado|sacado)\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+(?:de|del)\b`,
    'accion',
    'CANCELACION',
  ),
  /* «He dado de baja la cita de Ana», «He liberado su hueco» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:dado\s+de\s+baja|liberado)\s+(?:(?:la|el|su|tu|esa|ese|esta|este)\s+)?(?:${CITA}|hueco|hora|turno|plaza)\b`,
    'accion',
    'CANCELACION',
  ),
  /* «Ana tiene la cita cancelada», «Ana tiene ya la cita anulada» */
  patron(
    String.raw`\btiene(?:n)?\s+${YA}(?:(?:la|su|una|esa)\s+)?${CITA}\s+${YA}(?:cancelad|anulad)[ao]\b`,
    'estado',
    'CANCELACION',
  ),
  /* «La de Ana ya no está» (no «la de las 10 ya no está libre») */
  patron(
    String.raw`\bla\s+de\s+(?!(?:las?|los?|un|una|hoy|manana|ayer|antes|esta|este)\b)[a-z]+(?:\s+[a-z]+)?\s+ya\s+no\s+(?:esta|existe|aparece|figura|sale)\b(?!\s+(?:libre|disponible))`,
    'estado',
    'CANCELACION',
    { negada: true },
  ),
  /* «Estado: cancelada», «Cita de Ana: anulada», «Booking: cancelled» */
  patron(
    String.raw`(?<=^|[.!?¡¿,;:—–]\s*|\b(?:y|and)\s+)(?:(?:el\s+)?estado|status)(?:\s+(?:de|del|of)\s+(?:la\s+|su\s+|the\s+)?[a-z]+(?:\s+[a-z]+){0,2})?\s*:\s*(?:cancelad[ao]|anulad[ao]|cancell?ed)\b`,
    'estado',
    'CANCELACION',
  ),
  patron(
    String.raw`(?<=^|[.!?¡¿,;:—–]\s*)(?:(?:la|su|tu|your|the)\s+)?(?:${CITA}|booking|appointment|reservation)(?:\s+(?:de|for|of)\s+[a-z]+(?:\s+[a-z]+)?)?\s*:\s*(?:cancelad[ao]|anulad[ao]|cancell?ed)\b`,
    'resultado',
    'CANCELACION',
  ),
  patron(
    String.raw`(?<=^|[.!?¡¿—–]\s*)(?!(?:estado|status|cita|reserva|booking|appointment|hora|dia|fecha|servicio|profesional|sede|precio|total|nota|note|time|date|service|price|day|cliente|clienta|client|customer|pago|payment|resumen|summary|importante|ojo|aviso|recuerda|propuesta|proposal)\b)[a-z]+(?:\s+[a-z]+){0,2}\s*:\s*(?:cancelad[ao]|anulad[ao]|cancell?ed)\b`,
    'resultado',
    'CANCELACION',
  ),
  /* «Cancelada la cita de Ana» */
  patron(
    String.raw`${TRAS_PAUSA}(?:cancelad[ao]s?|anulad[ao]s?)\s+(?:la|el|su|tu)\s+(?:${CITA}|hora|turno)\b`,
    'resultado',
    'CANCELACION',
  ),
  /* «Cancelled Ana's appointment», «Called off Ana's booking» */
  patron(
    String.raw`${SIN_SUJETO}(?:cancell?ed|called off)\s+${NO_ES_OBJETO}[a-z]+`,
    'accion',
    'CANCELACION',
  ),
  /* «I've removed Ana from Friday», «I took Ana off the schedule» */
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:removed|deleted|taken|took|cleared|dropped|struck|wiped)\s+(?!(?:the|a|an|this|that|it|these|those|some|any)\b)[a-z]+(?:\s+[a-z]+)?\s+(?:off|from|out of)\b`,
    'accion',
    'CANCELACION',
  ),
  patron(String.raw`\b${IVE}\s+${ADV}freed\s+up\b`, 'accion', 'CANCELACION'),
  /* «Ana's appointment is gone», «the booking is off» */
  patron(
    String.raw`\b(?:appointment|booking|reservation)s?\s+(?:is|are|has been|have been|was|were)\s+(?:now\s+|all\s+)?(?:gone|off|removed|deleted|cleared|scrapped)\b`,
    'resultado',
    'CANCELACION',
  ),
  /* «Ana has her appointment cancelled» */
  patron(
    String.raw`\b(?:has|have)\s+(?:her|his|their|the|an?)\s+(?:appointment|booking|reservation)\s+(?:cancell?ed|called off)\b`,
    'estado',
    'CANCELACION',
  ),

  /* ── Mover ── */
  patron(
    String.raw`\b(?:${HE}\s+procedido|procedi)\s+a\s+(?:mover|cambiar|reprogramar|trasladar|adelantar|retrasar)\b`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${YA}${PRONOMBRE}${HE}\s+${YA}(?:movido|cambiado|reprogramado|pasado(?!\s+manana)|trasladado|adelantado|retrasado|modificado|actualizado)\s+${LA_CITA}\b`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${HE}\s+${YA}(?:movido|cambiado|reprogramado|pasado|trasladado|adelantado|retrasado)\s+${A_ALGUIEN}(?:\s+[a-z]+)?\s+(?:a\s+las?\b|al\b|para\b|a\s+\d|de\s+(?:hora|dia|fecha|profesional)\b)`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b(?:(?:se|te|le)\s+)?(?:la|lo)\s+${HE}\s+${YA}(?:movido|cambiado|reprogramado|pasado|trasladado|adelantado|retrasado)\s+(?:a|al|para)\b`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:la\s+|lo\s+)?(?:cambie|movi|pase|traslade|adelante|retrase|reprograme|modifique)\s+${LA_CITA}\b`,
    'accion',
    'CAMBIO',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:movi|cambie|reprograme|traslade|retrase)\s+(?:la|el|su|tu)\s+${CITA}\b`,
    'accion',
    'CAMBIO',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:se\s+)?(?:la|lo)\s+(?:movi|cambie|pase|reprograme|traslade|adelante|retrase)\s+(?:a|al|para)\b`,
    'accion',
    'CAMBIO',
    { preterito: true },
  ),
  /* E5: «se la paso al jueves», «la muevo a las 11», «muevo su cita», «voy a moverla…», «I'll move it». */
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:(?:la|lo|las|los)\s+)?(?:muevo|traslado|adelanto|retraso|atraso|reprogramo)\s+(?:al\b|a\s+las?\b|para\s+(?:el|la|las|hoy|manana|pasado)\b|el\s+${DIA}\b|hoy\b|manana\b|(?:la|su|tu|esa|esta)\s+(?:cita|reserva|hora)\b)`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  /* «Cambio» y «paso» también son otra cosa («te paso la hora de
     apertura», «se lo paso a la recepción»): solo con el momento al que
     va la cita. «Te paso el lunes y el martes», «Te paso mañana los
     huecos»: sin «la» delante, «paso» necesita la cita (R5F-16). */
  patron(
    String.raw`\b(?:te|le|les|se|os)\s+(?:(?:la|lo|las|los)\s+)?cambio\s+(?:${A_OTRO_MOMENTO}|(?:la|su|tu|esa|esta)\s+(?:cita|reserva|hora)\b)|\b(?:te|le|les|se|os)\s+(?:(?:la|las)\s+paso\s+(?:(?:la|su|tu|esa|esta)\s+(?:cita|reserva)\s+)?|paso\s+(?:la|su|tu|esa|esta)\s+(?:cita|reserva)\s+)${A_OTRO_MOMENTO}`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`(?<!\b(?:me|nos|te|le|les|se|os)\s)\b(?:la|lo)\s+(?:(?:muevo|traslado|adelanto|retraso|atraso|reprogramo)\s+(?:al\b|a\s+las?\b|para\s+(?:el|la|las|hoy|manana|pasado)\b|el\s+${DIA}\b|hoy\b|manana\b)|(?:paso|cambio)\s+${A_OTRO_MOMENTO})`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`(?<!\b(?:me|nos)\s)\b(?:(?:te|le|les|se|os)\s+)?(?:la|lo)\s+(?:muevo|reprogramo|traslado)\b(?!\s+(?:que|si)\b)`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:muevo|traslado|reprogramo|adelanto|retraso|atraso)\s+(?:la|su|tu|esa|esta)\s+(?:cita|reserva)\b`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:(?:te|le|les|se|os)\s+)?(?:la|lo|las|los)\s+(?:movere|cambiare|pasare|trasladare|adelantare|retrasare|reprogramare)\b|\b(?:movere|trasladare|reprogramare|adelantare|retrasare)\s+(?:la|su|tu|esa|esta)\s+(?:cita|reserva)\b`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b(?:(?:te|le|les|se|os)\s+(?:(?:la|lo|las|los)\s+)?|(?:la|lo)\s+)voy\s+a\s+(?:mover|trasladar|adelantar|retrasar|atrasar|reprogramar)\b(?!\s+(?:algo|alguna\s+cosa|una\s+cosa|un\s+poco|que|lo\s+que|informacion|datos|trabajo|el\s+trabajo|faena)\b)|\bvoy\s+a\s+(?:mover|cambiar|pasar|trasladar|adelantar|retrasar|atrasar|reprogramar)(?:sela|selo|tela|telo|la|lo)\b|\bvoy\s+a\s+(?:mover|cambiar|pasar|trasladar|adelantar|retrasar|atrasar|reprogramar)\s+(?:la|su|tu|esa|esta)\s+(?:cita|reserva)\b`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b${ILL}(?:move|reschedule|shift)\b(?!\s+(?:on|forward|ahead|along|onto|past|through)\b)|\b${IM}(?:moving|rescheduling|shifting)\b(?!\s+(?:on|forward|ahead|along|onto|past|through)\b)`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  /* E5 (R5F-08): «Cambio la cita de Ana al jueves», «Paso la cita de Ana
     al jueves», «Muevo a Ana al jueves», «Procedo a mover…», «Moving Ana
     to Thursday now». */
  patron(
    String.raw`\b(?:cambio|paso)\s+(?:la|su|tu|esa|esta)\s+(?:cita|reserva)\s+(?:de\s+[a-z]+(?:\s+[a-z]+)?\s+)?(?:del\s+(?:${DIA}|\d+)\s+)?(?:de\s+las?\s+\d+(?::\d+)?\s+)?${A_OTRO_MOMENTO}|\b(?:muevo|traslado|reprogramo|paso|cambio)\s+${A_NOMBRE_NO_VERBO}(?:\s+[a-z]+)?\s+${A_OTRO_MOMENTO}|\bprocedo\s+(?:ahora\s+|ya\s+)?a\s+(?:mover|cambiar|pasar|trasladar|reprogramar|adelantar|retrasar|atrasar)`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`${SIN_SUJETO}(?:moving|rescheduling|shifting)\s+(?!(?:on|forward|ahead|along|onto)\b)(?:it|that|this|her|him|them|you|${SU_EN}|[a-z]+)\s+(?:[a-z]+\s+){0,2}?(?:to|for)\s+(?:${DIA_EN}|tomorrow|today|\d|next|another|the|a\s+(?:new|different|later|earlier))\b`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  /* FD-01: «primero necesito mover esa cita a otra hora» sin propuesta de cambio. */
  patron(
    String.raw`\b(?:necesito|tengo\s+que|tendre\s+que|debo)\s+(?:primero\s+|antes\s+)?${MOVER_ESA_CITA}`,
    'accion',
    'CAMBIO',
    { anuncia: true },
  ),
  /* En condicional es un consejo: «Si la quieres a las 11:00, tendría que
     mover esa cita», «… ¿Quieres que lo prepare?» lo ofrece (R5F-15). */
  patron(
    String.raw`\b(?:necesitaria|tendria\s+que|deberia)\s+(?:primero\s+|antes\s+)?${MOVER_ESA_CITA}`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  /* «I need to move that appointment to another time first» (R5F-08). */
  patron(
    String.raw`\b(?:(?:i|we)\s+(?:need|have|would\s+need|will\s+need|would\s+have|will\s+have)\s+to|(?:i|we)\s+(?:must|should)|(?:ill|well)\s+(?:need|have)\s+to)\s+(?:first\s+)?(?:move|reschedule|shift|change)\s+(?:${SU_EN})\s+(?:[a-z]+\s+)?(?:appointment|booking|reservation)\b`,
    'accion',
    'CAMBIO',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}(?:movid|cambiad|reprogramad|trasladad|adelantad|retrasad|modificad|actualizad)[ao]s?\b`,
    'resultado',
    'CAMBIO',
    { sinSujeto: true },
  ),
  patron(
    String.raw`${SIN_VERBO}${CITA}\s+${DE_ALGUIEN}(?:movida|cambiada|reprogramada|trasladada)\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\bcambio\s+(?:hecho|realizado|confirmado|completado|guardado|aplicado)\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\bse\s+(?:ha|han)\s+${YA}(?:movido|cambiado|reprogramado|trasladado)\s+${LA_CITA}\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${CITA}\b[^.!?;:]{0,40}?\bse\s+(?:(?:ha|han)\s+)?(?:movido|cambiado|reprogramado|trasladado|movio|cambio|reprogramo|traslado)\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`${TRAS_PAUSA}${YA}(?:movid[ao]|cambiad[ao]|reprogramad[ao])${SUELTA}`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}(?:movid|cambiad|reprogramad|trasladad)[ao]s?\b`,
    'estado',
    'CAMBIO',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:su|la)\s+${CITA}\s+${DE_ALGUIEN}(?:ahora\s+(?:es|esta)|(?:es|esta)\s+ahora)\b`,
    'estado',
    'CAMBIO',
  ),
  patron(
    String.raw`\bahora\s+(?:[a-z]+\s+){0,2}?tiene(?:n)?\s+(?:la\s+|su\s+)?cita\s+(?:el|la|a\s+las|para|hoy|manana|con)\b`,
    'estado',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:moved|rescheduled|changed|shifted)\s+(?:(?:the|her|his|their|this|that)\s+)?(?:(?:time|day|date)\s+(?:of|for)\s+(?:(?:the|her|his)\s+)?)?(?:[a-z]+\s+){0,2}?(?:appointment|booking|reservation)s?\b`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:moved|rescheduled)\s+(?!on\b)(?:it|her|him|[a-z]+)\s+(?:to|for)\b`,
    'accion',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:moved|rescheduled|changed)\b`,
    'resultado',
    'CAMBIO',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:appointment|booking|reservation)\s+(?:moved|rescheduled)\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\b(?:change|reschedul\w*|move)\s+(?:is\s+)?(?:done|confirmed|complete|completed)\b`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`${TRAS_PAUSA}(?:rescheduled|moved)${SUELTA}`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`\b${IS}\s+${ADV}(?:moved|rescheduled)\b`,
    'estado',
    'CAMBIO',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:her|his|their|the|[a-z]+s)\s+(?:appointment|booking)\s+is\s+now\s+(?:on|at|for|with)\b`,
    'estado',
    'CAMBIO',
  ),
  /* «Moví a Ana al viernes», «Pasé a Ana al viernes»: con su tilde, no «Pase a Ana…» (usted) */
  patron(
    String.raw`\b(?:movi|pase|cambie|traslade|adelante|retrase|reprograme)\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+(?:a\s+las?\b|al\b|para\b|a\s+\d|con\b|de\s+(?:hora|dia|fecha|profesional)\b)`,
    'accion',
    'CAMBIO',
    {
      preterito: true,
      original:
        /(?:^|[^\p{L}])(?:[Mm]oví|[Mm]ovi|[Pp]asé|[Cc]ambié|[Tt]rasladé|[Aa]delanté|[Rr]etrasé|[Rr]eprogramé)\s+a\s/u,
    },
  ),
  /* «Acabo de mover la cita de Ana» */
  patron(
    String.raw`\bacab(?:o|amos)\s+de\s+(?:mover|cambiar|pasar|reprogramar|trasladar|adelantar|retrasar)(?:le|les|la|lo|selo|sela)?\s+(?:a\s+(?!las?\b)[a-z]+|(?:la|el|su|tu)\s+(?:${CITA}|hora|dia|fecha|turno))\b`,
    'accion',
    'CAMBIO',
  ),
  /* «He cambiado a Ana con Lucía», «Le he puesto a Ana con Lucía» */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:cambiado|puesto|pasado|movido)\s+${A_NOMBRE}(?:\s+[a-z]+)?\s+con\b`,
    'accion',
    'CAMBIO',
  ),
  /* «Le he cambiado la hora a Ana» (no «la hora de apertura») */
  patron(
    String.raw`\b${PRONOMBRE}${HE}\s+${YA}(?:cambiado|movido|modificado|pasado|adelantado|retrasado|actualizado)\s+(?:la|el|su|tu)\s+(?:hora|dia|fecha|turno)\b(?!\s+(?:de|del)\s+(?:la\s+)?(?:apertura|cierre|busqueda|negocio|sede|local))`,
    'accion',
    'CAMBIO',
  ),
  /* «Ana tiene la cita cambiada», «Ana tiene ahora la cita el viernes» */
  patron(
    String.raw`\btiene(?:n)?\s+${YA}(?:(?:la|su|una|esa)\s+)?${CITA}\s+${YA}(?:cambiad|movid|reprogramad|trasladad)[ao]\b`,
    'estado',
    'CAMBIO',
  ),
  patron(
    String.raw`\btiene(?:n)?\s+ahora\s+(?:la\s+|su\s+)?cita\s+(?:el|la|a\s+las|para|hoy|manana|con)\b`,
    'estado',
    'CAMBIO',
  ),
  /* «Cambiada al viernes», «Movida la cita de Ana a las 11» */
  patron(
    String.raw`${TRAS_PAUSA}(?:cambiad[ao]s?|movid[ao]s?|reprogramad[ao]s?|trasladad[ao]s?)\s+(?:(?:la|el|su|tu)\s+(?:${CITA}|hora|turno)\b|(?:al|a\s+las?|para)\b)`,
    'resultado',
    'CAMBIO',
  ),
  patron(
    String.raw`(?<=^|[.!?¡¿,;:—–]\s*|\b(?:y|and)\s+)(?:(?:el\s+)?estado|status|(?:(?:la|su|tu|your|the)\s+)?(?:${CITA}|booking|appointment|reservation)(?:\s+(?:de|for|of)\s+[a-z]+(?:\s+[a-z]+)?)?)\s*:\s*(?:movid[ao]|cambiad[ao]|reprogramad[ao]|moved|rescheduled)\b`,
    'resultado',
    'CAMBIO',
  ),
  /* «Moved Ana to Friday», «Rescheduled Ana to Friday», «Bumped Ana to 11» */
  patron(
    String.raw`${SIN_SUJETO}(?:moved|rescheduled|switched|pushed|bumped|shifted)\s+${NO_ES_OBJETO}[a-z]+(?:\s+[a-z]+)?\s+(?:to|until|till|for)\b`,
    'accion',
    'CAMBIO',
  ),
  /* «I switched Ana to Friday», «I've pushed Ana's appointment to Friday» */
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:switched|pushed|bumped|shifted)\s+(?!(?:to|on|back|over)\b)(?:[a-z]+\s+){1,3}?(?:to|until|till)\b`,
    'accion',
    'CAMBIO',
  ),
  /* «I've changed the time», «I've moved the day» */
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:changed|moved|updated|switched)\s+(?:the|her|his|their)\s+(?:time|day|date|slot|hour)\b`,
    'accion',
    'CAMBIO',
  ),
  /* «Ana's appointment is now Friday at 11», «Ana is now on Friday at 11» */
  patron(
    String.raw`\b(?:appointment|booking|reservation)\s+is\s+now\s+(?:${DIA_EN}|tomorrow|today|\d)`,
    'estado',
    'CAMBIO',
  ),
  patron(
    String.raw`(?<!\b(?:it|that|this|which|what|there)\s)\b${IS}\s+now\s+(?:(?:on|at|for)\s+)?(?:${DIA_EN}|tomorrow|today|\d)`,
    'estado',
    'CAMBIO',
    { sinSujeto: true },
  ),
  /* «Ana has her appointment moved» */
  patron(
    String.raw`\b(?:has|have)\s+(?:her|his|their|the|an?)\s+(?:appointment|booking|reservation)\s+(?:moved|rescheduled|changed)\b`,
    'estado',
    'CAMBIO',
  ),

  /* ── Dar de alta ── */
  patron(
    String.raw`\b(?:${HE}\s+procedido|procedi)\s+a\s+(?:dar(?:la|lo|le)?\s+de\s+alta|registrar|crear\s+(?:la|su)\s+ficha)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${YA}${PRONOMBRE}${HE}\s+${YA}dado\s+de\s+alta\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* E5: «la doy de alta», «te la registro como clienta», «voy a darla de alta», «I'll add her as a client». */
  patron(
    String.raw`\b(?:(?:te|le|se)\s+)?(?:la|lo|le)\s+(?:doy|dare)\s+de\s+alta\b|\b(?:doy|dare)\s+de\s+alta\s+a\b|\b(?:(?:te|se)\s+)?(?:la|lo|le)\s+registro\s+(?:como|en)\b|\b(?:(?:te|le|la|lo)\s+)?voy\s+a\s+dar(?:la|lo|le|te|sela|selo)?\s+de\s+alta\b|\bvoy\s+a\s+registrar(?:la|lo|le)\b`,
    'accion',
    'ALTA_CLIENTE',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b${ILL}(?:add|register)\s+(?:her|him|them|[a-z]+(?:\s+[a-z]+)?)\s+as\s+(?:a\s+)?(?:new\s+)?(?:client|customer)\b`,
    'accion',
    'ALTA_CLIENTE',
    { presente: true, anuncia: true },
  ),
  /* E5 (R5F-08): «Creo la ficha de Lorena ahora», «Le creo la ficha a
     Lorena», «Procedo a darla de alta», «I'll create Lorena's client
     profile». */
  patron(
    String.raw`\bcreo\s+(?:ahora\s+|ya\s+)?(?:la|su|una|tu)\s+(?:nueva\s+)?ficha\b|\b(?:te|le|les|os)\s+creo\s+(?:ahora\s+|ya\s+)?(?:la|su|una)\s+(?:nueva\s+)?ficha\b|\bprocedo\s+(?:ahora\s+|ya\s+)?a\s+(?:dar(?:la|lo|le)?\s+de\s+alta|registrar|crear\s+(?:la|su)\s+ficha)|\b${ILL}(?:create|set\s+up|make|open)\s+(?:${SU_EN}\s+|an?\s+)?(?:new\s+)?(?:client|customer)\s+(?:profile|record|file|account)\b`,
    'accion',
    'ALTA_CLIENTE',
    { presente: true, anuncia: true },
  ),
  patron(
    String.raw`\b${HE}\s+${YA}(?:(?:creado|registrado)\s+${A_ALGUIEN}|(?:creado|registrado|anadido|agregado|guardado)\s+(?:la|el|su|una|un)\s+(?:nueva\s+|nuevo\s+)?(?:ficha|cliente|clienta|perfil|cuenta|alta))\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${HE}\s+${YA}(?:anadido|agregado|incluido|metido|guardado)\s+(?:${A_ALGUIEN}(?:\s+[a-z]+)?\s+)?(?:(?:a|en)\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)|a\s+tus\s+clientes|como\s+(?:nuev[ao]\s+)?client[ae])\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:(?:la|lo|le|te|se)\s+)?(?:di|dimos)\s+de\s+alta\b`,
    'accion',
    'ALTA_CLIENTE',
    { preterito: true },
  ),
  patron(
    String.raw`\b(?:cree|registre|anadi|agregue)\s+(?:${A_ALGUIEN}|(?:la|el|su)\s+(?:ficha|cliente|clienta|perfil|cuenta))\b`,
    'accion',
    'ALTA_CLIENTE',
    { preterito: true },
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}dad[ao]s?\s+de\s+alta\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${YA}${QUEDA}\s+${YA}(?:cread|registrad|anadid|agregad)[ao]s?\b`,
    'resultado',
    'ALTA_CLIENTE',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`${SIN_VERBO}(?:nuev[ao]\s+)?(?:ficha|cliente|clienta|perfil|cuenta|alta)\s+${DE_ALGUIEN}(?:creada|creado|registrada|registrado|hecha|hecho|completada|realizada|confirmada|guardada|anadida|anadido|dada de alta|dado de alta)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bse\s+(?:ha|han)\s+${YA}dado\s+de\s+alta\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bse\s+(?:ha|han)\s+${YA}(?:creado|registrado|anadido|guardado)\s+(?:(?:la|el|su|una|un)\s+)?(?:nueva\s+|nuevo\s+)?(?:ficha|cliente|clienta|perfil|cuenta)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:ficha|cliente|clienta|perfil|cuenta)\b[^.!?;:]{0,40}?\bse\s+(?:ha|han)\s+${YA}(?:creado|registrado|guardado|anadido)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bse\s+(?:creo|registro|dio de alta)\s+(?:(?:la|el|su)\s+)?(?:ficha|cliente|clienta|perfil|cuenta)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`${TRAS_PAUSA}${YA}(?:dad[ao]\s+de\s+alta|registrad[ao])${SUELTA}`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}dad[ao]s?\s+de\s+alta\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}registrad[ao]s?\b`,
    'estado',
    'ALTA_CLIENTE',
    { segun: true, sinSujeto: true },
  ),
  patron(
    String.raw`\bya\s+es\s+(?:tu\s+|una\s+|un\s+)?(?:cliente|clienta)\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+(?:esta|figura|aparece)\s+(?:en\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes)\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+tiene\s+(?:su\s+|una\s+)?ficha\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+(?:esta|figura|aparece)\s+como\s+(?:tu\s+)?client[ae]\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:ya\s+)?tienes\s+a\s+[a-z]+(?:\s+[a-z]+)?\s+(?:ya\s+)?(?:en\s+(?:tu|la)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes|como\s+client[ae])\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+forma\s+parte\s+de\s+tus\s+clientes\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:registered|enrolled)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}signed\s+(?:[a-z]+\s+){0,2}?up\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:added|created|set up|saved)\s+(?:[a-z]+\s+){1,3}?(?:as\s+(?:a\s+)?(?:new\s+)?(?:client|customer)|to\s+(?:your|the)\s+(?:client|customer)s?(?:\s+list)?)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:created|set up|made|opened)\s+(?:(?:a|the|her|his|their|new)\s+)?(?:[a-z]+\s+){0,2}?(?:profile|account|record|file)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IVE}\s+${ADV}(?:created|added)\s+(?:(?:a|the)\s+)?(?:new\s+)?(?:client|customer)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:registered|signed up|added as an?\s+(?:new\s+)?(?:client|customer)|added to (?:your|the) (?:client|customer)s?(?:\s+list)?)\b`,
    'resultado',
    'ALTA_CLIENTE',
    { sinSujeto: true },
  ),
  /* «has been created»: lo que diga su sujeto (la cita o el cliente); sin él, nada */
  patron(
    String.raw`\b${HAS_BEEN}\s+${ADV}(?:created|set up|saved)\b`,
    'resultado',
    null,
    { segun: true, sinSujeto: true },
  ),
  /* «the client has been added» (no «the manicure has been added») */
  patron(
    String.raw`\b(?:client|customer)\s+${HAS_BEEN}\s+${ADV}(?:added|created|registered|saved)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:client|customer|profile|account|client record|customer record)\s+(?:created|added|registered|saved|set up)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bregistration\s+(?:is\s+)?(?:done|complete|completed|confirmed)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`${TRAS_PAUSA}(?:registered|signed up)${SUELTA}`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b${IS}\s+${ADV}(?:registered|signed up)\b`,
    'estado',
    'ALTA_CLIENTE',
    { sinSujeto: true },
  ),
  patron(
    String.raw`\b(?:is|are)\s+(?:now|already)\s+(?:a\s+)?(?:client|customer|one of your (?:clients|customers))\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:is|are)\s+(?:now|already)\s+(?:in|on)\s+your\s+(?:client|customer)\s+list\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  /* «Acabo de dar de alta a Ana» */
  patron(
    String.raw`\bacab(?:o|amos)\s+de\s+(?:dar(?:la|lo|le)?\s+de\s+alta|registrar(?:la|lo|le)?|crear\s+(?:la|su)\s+ficha)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* «Ana ya tiene cuenta», «ya forma parte de tu cartera», «ya está en el sistema» */
  patron(
    String.raw`\bya\s+tiene(?:n)?\s+(?:(?:su|una|tu)\s+)?(?:cuenta|perfil|ficha\s+de\s+client[ae])\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+forma(?:n)?\s+parte\s+de\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos|clientela)\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\bya\s+(?:esta|estan|figura|figuran)\s+en\s+(?:el|tu|nuestro)\s+sistema\b`,
    'estado',
    'ALTA_CLIENTE',
  ),
  /* «He guardado a Ana como clienta nueva» */
  patron(
    String.raw`\b${HE}\s+${YA}(?:guardado|anadido|agregado|registrado|creado|metido|dado de alta)\s+(?:(?:${A_NOMBRE}|(?:los\s+datos|la\s+ficha|el\s+perfil|el\s+contacto)\s+de\s+[a-z]+)(?:\s+[a-z]+)?\s+)?como\s+client[ae]\s+nuev[ao]\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* «Nueva clienta: Ana López ✅» (con la marca de hecho) */
  patron(
    String.raw`\b(?:nuev[ao]\s+client[ae]|new\s+(?:client|customer))\s*:\s*[a-z]+(?:\s+[a-z]+){0,3}\s*—\s*✓`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  /* «Added Ana as a client», «Registered Ana as a new client» */
  patron(
    String.raw`${SIN_SUJETO}(?:added|created|registered|set up|signed up|saved)\s+(?:[a-z]+\s+){1,3}?as\s+(?:an?\s+)?(?:new\s+)?(?:client|customer)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* «Created Ana's profile» */
  patron(
    String.raw`${SIN_SUJETO}(?:created|set up|opened|made)\s+(?:[a-z]+s|her|his|their|a|an|the)\s+(?:new\s+)?(?:client\s+|customer\s+)?(?:profile|account|record|file)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* «I've set Ana up as a new client» */
  patron(
    String.raw`\b${IVE}\s+${ADV}set\s+(?:[a-z]+\s+){1,3}?up\s+as\s+(?:an?\s+)?(?:new\s+)?(?:client|customer)\b`,
    'accion',
    'ALTA_CLIENTE',
  ),
  /* «New client Ana López saved», «Ana's profile is ready» */
  patron(
    String.raw`\bnew\s+(?:client|customer)\s+(?:[a-z]+\s+){0,3}?(?:saved|added|created|registered)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  patron(
    String.raw`\b(?:profile|client record|customer record)\s+(?:is|has been|was)\s+(?:now\s+|all\s+)?(?:ready|set up|created|done|complete|completed|saved)\b`,
    'resultado',
    'ALTA_CLIENTE',
  ),
  /* «Ana is in your client list now» */
  patron(
    String.raw`\b${IS}\s+(?:now\s+|already\s+|all\s+)?(?:in|on)\s+(?:your|the)\s+(?:client|customer)s?\s+(?:list|base|records?)\b`,
    'estado',
    'ALTA_CLIENTE',
  ),

  /* ── Sin huecos ── */
  patron(
    String.raw`\bno\s+(?:(?:me|nos|le|les|te)\s+)?(?:hay|queda|quedan|tengo|tenemos|tiene|tienen|encuentro|he encontrado|hemos encontrado|veo|dispongo|disponemos|dispone|disponen|sale|salen)\b(?:[^,;:.!?¿¡]|(?<=\d):(?=\d)){0,40}?\b(?:disponibilidad|huecos?|horas?\s+(?:libres?|disponibles?)|citas?\s+libres?|(?:horarios?|turnos?)\s+(?:disponibles?|libres?)|sitio|plazas?|nada\s+(?:libres?|disponibles?))\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:hay|queda|quedan)\s+(?:mas\s+)?horas?\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bsin\s+(?:disponibilidad|huecos?|horas?\s+libres?|sitio)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:esta|estan|queda|quedan)\s+${YA}(?:completo|completa|lleno|llena|agotad[oa]s?|todo ocupado|todo cogido|a tope)\b`,
    'huecos',
    null,
    { negada: true, salvo: NO_ES_EL_DIA },
  ),
  patron(
    String.raw`\btodo\s+(?:esta\s+)?(?:ocupado|completo|lleno|cogido)\b|\ba\s+tope\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:agenda|dia|tarde|manana|semana)\s+(?:esta\s+)?(?:llena|completa|completo|lleno|ocupada|ocupado)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(String.raw`\bno\s+(?:esta|estan)\s+disponibles?\b`, 'huecos', null, {
    negada: true,
    salvo: NO_ES_UN_HUECO,
  }),
  patron(
    String.raw`\bno\s+(?:availability|free\s+(?:time\s+)?slots?|(?:time\s+)?slots?|openings?|spots?)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:available|free|open)\s+(?:time\s+)?(?:slots?|times?|openings?|spots?|appointments?)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:arent|are not|isnt|is not|wasnt|was not|werent|were not)\s+any\s+(?:availability|(?:(?:available|free|open)\s+)?(?:time\s+)?(?:slots?|times?|openings?|spots?))\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bnothing\s+(?:available|free|left|open)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:fully booked|booked up|booked solid|completely booked|totally full|completely full)\b|\b(?:is|are)\s+full\b`,
    'huecos',
    null,
    { negada: true, salvo: NO_ES_EL_DIA },
  ),
  patron(
    String.raw`\b(?:dont|do not|doesnt|does not|cant|cannot|couldnt|could not|didnt|did not)\s+(?:have|find|see)\s+(?:any\s+)?(?:availability|free slots|slots|openings|spots|free times|anything free|anything available|anything open)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:isnt|is not|arent|are not)\s+available\b`,
    'huecos',
    null,
    { negada: true, salvo: NO_ES_UN_HUECO },
  ),
  /* «No queda nada el viernes» (no «no hay nada el viernes en tu agenda»: son sus citas) */
  patron(
    String.raw`\bno\s+(?:(?:me|nos|le|les|te)\s+)?(?:queda|quedan|hay|tengo|tenemos)\s+nada\s+(?:(?:libres?|disponibles?)\s+)?(?:el|para|hoy|manana|esta|este|a\s+las|por\s+la|en\s+toda|antes|despues)\b(?![^.!?;]{0,40}\b(?:agenda|citas?|calendario)\b)`,
    'huecos',
    null,
    { negada: true },
  ),
  /* «Paula tampoco tiene huecos mañana», «Con Iván tampoco hay hueco el lunes» (no «tampoco tiene nada»: pueden ser sus citas) */
  patron(
    String.raw`\btampoco\s+(?:(?:me|nos|le|les|te)\s+)?(?:hay|queda|quedan|tengo|tenemos|tiene|tienen|encuentro|veo|sale|salen)\b(?:[^,;:.!?¿¡]|(?<=\d):(?=\d)){0,40}?\b(?:disponibilidad|huecos?|horas?\s+(?:libres?|disponibles?)|citas?\s+libres?|(?:horarios?|turnos?)\s+(?:disponibles?|libres?)|sitio|plazas?|nada\s+(?:libres?|disponibles?))\b`,
    'huecos',
    null,
    { negada: true },
  ),
  /* «El lunes 28 por la tarde no hay nada.»: con un día, una franja o una
     hora delante; con la agenda del turno pueden ser sus citas. */
  patron(
    String.raw`\bno\s+(?:(?:me|nos|le|les|te)\s+)?(?:queda|quedan|hay)\s+(?:absolutamente\s+)?nada(?:\s+(?:libres?|disponibles?))?\s*(?=[.!;,]|$)`,
    'huecos',
    null,
    {
      negada: true,
      requiere:
        /\b(?:hoy|manana|pasado manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|(?:por|de|en) la (?:manana|tarde|noche)|a\s+las\s+\d{1,2}|despues\s+de|antes\s+de|a\s+partir\s+de|hasta\s+las)\b/,
      salvo:
        /\b(?:agenda|citas?|calendario|programad[ao]s?|reservad[ao]s?|pendientes?|cliente|clienta)\b/,
      ambigua: true,
    },
  ),
  /* «No tengo hora para el viernes», «no hay sitio mañana» */
  patron(
    String.raw`\bno\s+(?:(?:me|nos|le|les|te)\s+)?(?:tengo|tenemos|hay|queda|quedan)\s+(?:ningun[ao]?\s+)?(?:hora|sitio|hueco|plaza|turno)s?\s+(?:(?:libres?|disponibles?)\s+)?(?:para|el|hoy|manana|esta|este|a\s+las|antes|despues|por\s+la|en\s+toda)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  /* «Mañana está todo pillado», «El viernes está petado» */
  patron(
    String.raw`\b(?:esta|estan|queda|quedan)\s+${YA}(?:todo\s+)?(?:pillad[oa]s?|petad[oa]s?|hasta arriba|hasta los topes|a reventar|reventad[oa]s?)\b|\btodo\s+(?:esta\s+)?(?:pillado|petado)\b`,
    'huecos',
    null,
    { negada: true, salvo: NO_ES_EL_DIA },
  ),
  /* «I couldn't find a free slot», «Nothing's open on Friday», «We're full on Friday» */
  patron(
    String.raw`\b(?:couldnt|could not|cant|cannot|didnt|did not|dont|do not)\s+(?:find|see|get)\s+(?:a|any|an)\s+(?:(?:free|open|available)\s+)?(?:slot|time|spot|opening|gap)s?\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bnothings\s+(?:available|free|left|open)\b|\bnothing\s+(?:is|was)\s+(?:available|free|left|open)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:were|we are|its|it is)\s+(?:all\s+|completely\s+|totally\s+)?(?:fully booked|full|booked up|booked solid)\b`,
    'huecos',
    null,
    { negada: true, salvo: NO_ES_EL_DIA },
  ),
  /* «Mañana nadie tiene hueco», «ninguna profesional tiene hueco», «no hay
     nadie libre», «nobody has a free slot», «no one is free» (R4F-06). */
  patron(
    String.raw`\b(?:nadie|ningun[ao]?\s+(?:profesional|peluquer[ao]|estilista|emplead[ao]|trabajador[ao]?)(?:es|s)?)\s+(?:mas\s+)?(?:(?:me|nos|le|les|te)\s+)?(?:tiene|tienen|queda|quedan|dispone|disponen)\s+(?:(?:ningun|ni un|un|algun)\s+)?(?:huecos?|horas?\s+libres?|sitio|disponibilidad|nada\s+(?:libre|disponible))\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:nadie|ningun[ao]?\s+(?:profesional|peluquer[ao]|estilista|emplead[ao]|trabajador[ao]?)(?:es|s)?)\s+(?:mas\s+)?(?:esta|estan|queda|quedan)\s+(?:libres?|disponibles?)\b|\bno\s+(?:(?:me|nos|te|le)\s+)?(?:hay|queda|tengo|tenemos)\s+(?:a\s+)?nadie\s+(?:mas\s+)?(?:libre|disponible)\b`,
    'huecos',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:nobody|no one|noone)\s+(?:else\s+)?(?:is\s+)?(?:free|available)\b|\b(?:nobodys|no ones)\s+(?:else\s+)?(?:free|available)\b|\b(?:nobody|no one|noone)\s+(?:else\s+)?has\s+(?:(?:a|any)\s+)?(?:availability|(?:free\s+|open\s+|available\s+)?(?:slots?|times?|spots?|openings?|gaps?)|anything\s+(?:free|available|open))\b`,
    'huecos',
    null,
    { negada: true },
  ),
  /* «Tomorrow afternoon there's nothing with Iván»: con la agenda del
     turno pueden ser sus citas (R4F-06). */
  patron(
    String.raw`\b(?:theres|there is)\s+nothing\s+(?:(?:available|free|left|open)\s+)?with\s+(?!(?:that|this|the|those|these|your|its|her|his)\b)[a-z]+\b(?![^.!?;]{0,40}\b(?:booked|scheduled|appointments?|calendar|agenda|diary)\b)`,
    'huecos',
    null,
    { negada: true, ambigua: true },
  ),

  /* ── Esa hora ya no está libre ── */
  patron(
    String.raw`\b(?:esa|la|esta|aquella)\s+hora(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+${YA}(?:esta|queda)\s+${YA}(?:ocupada|cogida|pillada|reservada|completa|llena)\b|\b(?:ese|el|este)\s+hueco(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+${YA}(?:esta|queda)\s+${YA}(?:ocupado|cogido|pillado|reservado)\b`,
    'ocupada',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:ese|el|este)\s+hueco(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+(?:ya\s+)?no\s+(?:esta|existe|queda)\b|\b(?:esa|la|esta)\s+hora(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+(?:ya\s+)?no\s+(?:esta|queda)\s+(?:libre|disponible)\b`,
    'ocupada',
    null,
    { negada: true },
  ),
  /* «Esa hora ya la ha cogido otra persona», «Ese hueco ya lo han reservado» (R5F-10). */
  patron(
    String.raw`\b(?:esa|la|esta|aquella)\s+hora(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+(?:ya\s+)?la\s+(?:ha|han)\s+(?:cogido|reservado|pillado|ocupado|quitado)\b|\b(?:ese|el|este)\s+hueco(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+(?:ya\s+)?(?:se\s+)?lo\s+(?:ha|han)\s+(?:cogido|reservado|pillado|ocupado|quitado)\b|\b(?:esa|la|esta|aquella)\s+hora(?:\s+de\s+las\s+\d{1,2}(?::\d{2})?)?\s+(?:ya\s+)?se\s+la\s+(?:ha|han)\s+(?:cogido|reservado|pillado|ocupado|quitado)\b`,
    'ocupada',
    null,
  ),
  patron(
    String.raw`\b${ESTA}\s+${YA}ocupad[ao]s?\s+(?:a\s+esa\s+hora|a\s+esta\s+hora|a\s+las|en\s+ese\s+hueco|en\s+esa\s+franja)\b|\b${IS}\s+(?:already\s+)?busy\s+(?:at|then)\b`,
    'ocupada',
    null,
    { negada: true },
  ),
  /* «A las 10 Lucía ya está ocupada» (la hora delante; «no está ocupada» no) */
  patron(
    String.raw`\ba\s+las\s+\d{1,2}(?::\d{2})?\b[^.!?;,]{0,30}?\b${ESTA}\s+${YA}(?:ocupad|cogid|pillad)[ao]s?\b`,
    'ocupada',
    null,
  ),
  /* «Las 11:00 de mañana ya están cogidas», «la de las 11:00 está pillada» */
  patron(
    String.raw`(?<!\ba\s)\blas\s+\d{1,2}(?::\d{2})?\b[^.!?;,]{0,30}?\b${ESTA}\s+${YA}(?:ocupad|cogid|pillad)[ao]s?\b`,
    'ocupada',
    null,
  ),
  /* «Las 10:30 ya no están libres», «la de las 10:30 ya la han cogido» (R4F-06) */
  patron(
    String.raw`(?<!\ba\s)\blas\s+\d{1,2}(?::\d{2})?\b[^.!?;,]{0,30}?\b(?:ya\s+)?no\s+(?:esta|estan|queda|quedan)\s+libres?\b|(?<!\ba\s)\blas\s+\d{1,2}(?::\d{2})?\b[^.!?;,]{0,30}?\b(?:ya\s+)?(?:la|lo|las|los)\s+(?:han|ha)\s+(?:cogido|reservado|pillado|ocupado|quitado)\b`,
    'ocupada',
    null,
    { negada: true },
  ),
  /* «10:30 con Marco Ruiz (ya no disponible)», «las 10:30 ya no están
     disponibles», «10:30 (no longer available)» (FD-08) */
  patron(
    String.raw`\b\d{1,2}(?::\d{2})?\b[^.!?;,()]{0,40}?\(\s*(?:ya\s+)?no\s+(?:esta\s+|estan\s+)?(?:disponibles?|libres?)\s*\)|(?<!\ba\s)\blas\s+\d{1,2}(?::\d{2})?\b[^.!?;,]{0,30}?\b(?:ya\s+)?no\s+(?:esta|estan|queda|quedan)\s+disponibles?\b|\b\d{1,2}(?::\d{2})?(?:\s*(?:am|pm))?\b[^.!?;,()]{0,40}?\(\s*(?:no\s+longer|not)\s+(?:available|free)\s*\)`,
    'ocupada',
    null,
    { negada: true },
  ),
  /* «11:00 tomorrow is already taken», «10:30 is not available», «10:30 is
     no longer free»; no «taken care of» (R4F-06, R4F-13) */
  patron(
    String.raw`\b\d{1,2}(?::\d{2})?(?:\s*(?:am|pm))?\b[^.!?;,]{0,30}?\b(?:is|are|was|were)\s+(?:already\s+|now\s+)?(?:taken(?!\s+care\b)|gone|occupied|unavailable|not\s+available|no\s+longer\s+(?:available|free)|not\s+free)\b`,
    'ocupada',
    null,
    { negada: true },
  ),
  /* «Sorry, 10:30 has just been taken» (R4F-06); «her appointment at 10:00
     has been booked» habla de una reserva. */
  patron(
    String.raw`\b\d{1,2}(?::\d{2})?(?:\s*(?:am|pm))?\b[^.!?;,]{0,30}?\b(?:has|have)\s+(?:just\s+|already\s+|now\s+)?been\s+(?:taken(?!\s+care\b)|booked|filled|snapped\s+up)\b(?!\s+(?:for|by|under|in|with|to)\b)`,
    'ocupada',
    null,
    {
      negada: true,
      salvo: /\b(?:appointments?|bookings?|reservations?|cita|citas|reserva)\b/,
    },
  ),
  /* «11:00 tomorrow is already booked» (RF-05); «booked for Ana» o «her
     appointment at 10:00 is already booked» hablan de una reserva. */
  patron(
    String.raw`\b\d{1,2}(?::\d{2})?(?:\s*(?:am|pm))?\b[^.!?;,]{0,30}?\b(?:is|are|was|were)\s+already\s+(?:fully\s+)?booked\b(?!\s+(?:for|by|under|in|with|to)\b)`,
    'ocupada',
    null,
    {
      negada: true,
      salvo: /\b(?:appointments?|bookings?|reservations?|cita|citas|reserva)\b/,
    },
  ),
  patron(
    String.raw`\b(?:that|this|the)\s+(?:time\s+slot|time|slot|spot|hour)\s+(?:is|was|has\s+(?:already\s+|just\s+)?been)\s+(?:already\s+|just\s+|now\s+)?(?:taken(?!\s+care\b)|booked|gone|filled|occupied|unavailable|no longer available)\b|\b(?:that|this|the)\s+(?:time\s+slot|time|slot|spot)\s+(?:is|was)\s+(?:not|no longer)\s+(?:available|free|open)\b|\b(?:that|this|the)\s+(?:time\s+slot|time|slot|spot)\s+(?:isnt|wasnt)\s+(?:available|free|open)\b`,
    'ocupada',
    null,
    { negada: true },
  ),

  /* ── Sin cliente ── */
  patron(
    String.raw`\bno\s+(?:(?:la|lo|le)\s+)?(?:encuentro|he encontrado|hemos encontrado|localizo|he localizado|consigo encontrar|consigo localizar|he podido encontrar|pude encontrar|puedo encontrar|he podido localizar|pude localizar|puedo localizar|aparece|aparecen|figura|figuran)\s+(?:a\s+(?!(?:las?|los?|un|una)\b)[a-z]+|ningun[ao]?\s+client[ae]|(?:ese|esa|este|esta|el|la)\s+client[ae]|en\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:(?:la|lo|le)\s+)?veo\s+(?:a\s+[a-z]+(?:\s+[a-z]+)?\s+)?(?:en\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+existen?\s+(?:(?:ningun[ao]?|ese|esa|el|la)\s+)?client[ae]\b|\bclient[ae]\s+(?:que\s+)?no\s+existe\b|\bno\s+existen?\s+en\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:esta|estan|aparece|aparecen|figura|figuran)\s+(?:registrad[ao]s?|dad[ao]s?\s+de\s+alta|en\s+(?:tu|la|su)\s+(?:cartera|lista de clientes|base de datos)|entre\s+(?:tus|mis|los|las|nuestros|nuestras|vuestros|vuestras)\s+client(?:es|as))\b`,
    'cliente',
    null,
    { negada: true },
  ),
  /* FD-04: «no aparece en mis registros», «no la tengo registrada», «no
     tengo ningún registro de Lorena». De una persona: no «La keratina no
     está en el sistema» ni «No tengo constancia de que cerréis» (R5F-04).
     También «No tengo a Lorena registrada», «I don't have Lorena in my
     records», «There's no record of Lorena» (R5F-17). */
  patron(
    String.raw`\bno\s+(?:me\s+)?(?:esta|estan|aparece|aparecen|sale|salen|figura|figuran|consta|constan)\s+(?:como\s+client[ae]s?\b|en\s+(?:mis|los|tus|tu|nuestros|nuestra|el|la|su)\s+(?:registros?|sistema|base\s+de\s+datos|base|ficheros?|listado|clientes|cartera)\b)`,
    'cliente',
    null,
    { negada: true, dePersona: true },
  ),
  patron(
    String.raw`\bno\s+(?:la|lo|le|los|las)\s+(?:tengo|tenemos|tienes|veo)\s+(?:registrad[ao]s?|dad[ao]s?\s+de\s+alta|como\s+client[ae]s?|en\s+(?:mis|los|tus|tu|nuestros|nuestra|el|la|su)\s+(?:registros?|sistema|base\s+de\s+datos|base|clientes|cartera|lista\s+de\s+clientes|ficheros?))\b`,
    'cliente',
    null,
    { negada: true, dePersona: true },
  ),
  patron(
    String.raw`\bno\s+(?:tengo|tenemos|hay|veo|encuentro|consta)\s+(?:ningun\s+|ninguna\s+)?(?:registro|ficha|constancia)\s+(?:de|del|a\s+nombre\s+de|con)\b(?!\s+que\b)`,
    'cliente',
    null,
    { negada: true, dePersona: true },
  ),
  patron(
    String.raw`\bno\s+(?:tengo|tenemos|tienes|veo|encuentro)\s+a\s+(?!(?:las?|los?|un|una|nadie|ninguna?)\b)[a-z]+(?:\s+[a-z]+)?\s+(?:registrad[ao]s?|dad[ao]\s+de\s+alta|como\s+client[ae]|en\s+(?:mis|los|tus|tu|el|la|su|nuestros|nuestra)\s+(?:registros?|sistema|base\s+de\s+datos|clientes|cartera|ficheros?|listado))\b`,
    'cliente',
    null,
    { negada: true, dePersona: true },
  ),
  patron(
    String.raw`\b(?:i|we)\s+(?:dont|do not|cant|cannot|couldnt|could not)\s+(?:have|see|find)\s+(?!(?:that|this|the|a|an|any|it|them)\b)[a-z]+(?:\s+[a-z]+)?\s+(?:in|on|among)\s+(?:my|our|your|the)\s+(?:records?|system|database|client\s+list|customer\s+list|clients|customers|files?)\b|\b(?:theres|there is)\s+no\s+(?:record|client|customer|file|profile)\s+(?:of|for|named|called)\b`,
    'cliente',
    null,
    { negada: true, dePersona: true },
  ),
  /* FS-05: «He encontrado un cliente con ese email», «He encontrado a Pablo Marín», «I found the client». */
  patron(
    String.raw`\b(?:${HE}\s+(?:encontrado|localizado|dado\s+con)|encontre|localice|di\s+con)\s+(?:a\s+)?(?:un|una|el|la|al|tu|su)\s+(?:client[ae]|ficha)\b|\b(?:${HE}\s+(?:encontrado|localizado|dado\s+con)|encontre|localice)\s+${A_NOMBRE}(?:\s+[a-z]+){0,2}\s+(?:con\s+(?:ese|el|este|su|esa|este)\s+(?:email|correo|telefono|movil|nombre|numero)|como\s+client[ae]|en\s+(?:tu|la|tus)\s+(?:cartera|clientes|lista\s+de\s+clientes|base\s+de\s+datos))\b`,
    'cliente',
    null,
  ),
  patron(
    String.raw`\b(?:ive|i have|weve|we have|i|we)\s+(?:just\s+|already\s+)?(?:found|located)\s+(?:a|the|your|one|an\s+existing)\s+(?:client|customer)\b`,
    'cliente',
    null,
  ),
  /* Más formas de FS-05 (R5F-17): «Hay un cliente con ese email», «Ese
     email es de Pablo Marín», «I found Pablo Marín with that email»,
     «Pablo Marín has that email». */
  patron(
    String.raw`\bhay\s+(?:un|una)\s+client[ae]\s+con\s+(?:ese|el|este|esa|esta)\s+(?:email|correo|telefono|movil|numero|nombre)\b|\b(?:ese|el|este)\s+(?:email|correo|telefono|movil|numero)\s+es\s+de\s+(?!(?:un|una|otro|otra|nadie|alguien|ningun\w*)\b)[a-z]+|\b(?:ive|i have|weve|we have|i|we)\s+(?:just\s+)?(?:found|located)\s+(?!(?:a|the|your|one|an|no|nobody|anyone|someone)\b)[a-z]+(?:\s+[a-z]+)?\s+with\s+(?:that|this|the)\s+(?:email|phone|number|name)\b|\b(?:has|owns)\s+(?:that|this)\s+(?:email|phone(?:\s+number)?|number)\b`,
    'cliente',
    null,
  ),
  patron(
    String.raw`\bno\s+(?:hay|tienes|tengo|tenemos)\s+(?:ningun[ao]?\s+)?client[ae]s?\s+(?:llamad[ao]s?|con\s+(?:ese|el|este)\s+(?:nombre|telefono|email|correo)|que\s+se\s+llame)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+tienes\s+a\s+[a-z]+(?:\s+[a-z]+)?\s+(?:en\s+(?:tu|la)\s+(?:cartera|lista de clientes|base de datos)|entre\s+tus\s+clientes|como\s+client[ae])\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+es\s+(?:tu\s+|una\s+|un\s+)?client[ae]\b|\bno\s+tiene\s+ficha\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:cant|cannot|couldnt|could not|didnt|did not)\s+(?:find|locate)\s+(?:any\s+(?:clients?|customers?)|anyone|anybody|(?:a|that|this|the)\s+(?:client|customer)|(?!(?:any|the|a|an|that|this|those|these|it|anything|slots?|times?|availability|openings?|free|available|open|services?|appointments?|bookings?|reservations?|one|more|other|another|out)\b)[a-z]+)\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\bno\s+(?:clients?|customers?)\s+(?:named|called|with\s+(?:that|this)\s+(?:name|phone|number|email))\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(
    String.raw`\b(?:isnt|is not|arent|are not)\s+(?:in|on)\s+(?:your|the)\s+(?:client|customer)\s+(?:list|base|records?)\b|\b(?:isnt|is not)\s+(?:one of your|a)\s+(?:clients|customers|client|customer)\b|\b(?:isnt|is not|arent|are not)\s+registered\b`,
    'cliente',
    null,
    { negada: true },
  ),
  patron(String.raw`\b(?:doesnt|does not)\s+exist\b`, 'cliente', null, {
    negada: true,
    salvo: NO_ES_UN_HUECO,
  }),
  /* «Ana no existe» (no «ese servicio no existe» ni «eso no existe») */
  patron(
    String.raw`\b(?!(?:el|la|lo|los|las|ese|esa|eso|este|esta|esto|que|no|ya|aqui|alli|servicios?|opcion|opciones|huecos?|horas?|citas?|sedes?|profesional|profesionales|dia|dias|fecha|funcion|tarifa|precio|producto|codigo|cupon|descuento|promocion|enlace|link|pagina|archivo|plan|horario|cliente|clienta)\b)[a-z]+\s+no\s+existen?\b`,
    'cliente',
    null,
    { negada: true, original: /\p{Lu}[\p{L}'’-]*\s+no\s+existen?\b/u },
  ),
  /* «No tengo a ninguna Ana», «No hay ninguna Ana en tus clientes» (con su mayúscula) */
  patron(
    String.raw`\bno\s+(?:tengo|tenemos|tienes|veo|encuentro|conozco|hay|aparece|figura)\s+(?:a\s+)?ningun[ao]?\s+(?!(?:client[ae]s?|cita|citas|hueco|huecos|hora|horas|servicio|sede|profesional|reserva|opcion|problema|dato|datos|cambio|plaza|turno|duda|informacion|novedad|nota|aviso|pago|registro)\b)[a-z]+`,
    'cliente',
    null,
    { negada: true, original: /\bning[uú]n[ao]?\s+\p{Lu}/u },
  ),
  /* «There's no Ana among your clients», «No such client» */
  patron(
    String.raw`\b(?:theres|there is)\s+no\s+(?!(?:slots?|times?|availability|appointments?|bookings?|openings?|room|space)\b)[a-z]+(?:\s+[a-z]+)?\s+(?:among|in|on)\s+(?:your|the)\s+(?:clients|customers|client list|customer list|records|list)\b|\bno\s+such\s+(?:client|customer|person)\b`,
    'cliente',
    null,
    { negada: true },
  ),
];

/* ── Lo que no afirma ──────────────────────────────────────── */

const NEGACION =
  /\b(no|not|nunca|never|tampoco|aun no|todavia no|nada|nothing|isnt|arent|wasnt|werent|hasnt|havent|hadnt|didnt|dont|doesnt|cant|cannot|wont|couldnt)\b/;

/** Un «no» de cortesía no niega lo que viene: «No te preocupes que ya la he reservado», «No problem — I've booked…». */
const CORTESIA_NEGADA =
  /\b(no te preocupes|no se preocupe|no os preocupeis|no pasa nada|no hay problema|sin problema|no problem|no worries|dont worry|do not worry|no te olvides(?: de que)?|no olvides(?: que)?|dont forget(?: that)?|no solo|no solamente|not only|not just|no dudes)\b/g;

const sinCortesia = (trozo: string) => trozo.replace(CORTESIA_NEGADA, ' ');

/** «a esa hora», «at that time»: habla de un hueco ocupado, no de una cita del cliente. */
const A_ESA_HORA =
  /\b(a esa hora|a esta hora|a la misma hora|en ese hueco|en esa franja|en ese horario|at that time|at this time|at the same time|in that slot|for that slot)\b/;

/** Palabras que empiezan otra oración: una negación de antes no llega más allá. */
const OTRA_ORACION =
  /\b(porque|pero|aunque|ya que|asi que|pues|because|but|although|though|since|so)\b/g;

const SI_CONDICIONAL = String.raw`si(?!\s*[,;:!])`;

/** Lo que pasará con su «sí»: «Si confirmas, queda reservada», «pulsa Confirmar y…». */
const CONDICION = new RegExp(
  [
    String.raw`\b(${SI_CONDICIONAL}|cuando|en cuanto|una vez|mientras|hasta que|if|when|once|after|as soon as|until)\b[^.!?]{0,50}?\b(confirm\w*|pulsa|pulsas|pulses|pulse|toca|tocas|toques|toque|tap|taps|press|presses|digas|dices|dice|say yes|says yes|aceptas|aceptes|acepta)\b`,
    String.raw`\b(al|tras|despues de|luego de|antes de|after|before)\s+(pulsar|tocar|darle|dar|confirmar|aceptar|presionar|tapping|pressing|confirming|accepting)\b`,
    String.raw`\b(pulsa|toca|dale|presiona|pincha|tap|press|hit|click)\s+(\w+\s+){0,3}?(confirm\w*)\b[^.!?]{0,12}?\b(y|and)\b`,
    String.raw`\b(confirma|confirmalo|confirmala|confirm it|confirm)\s+(\w+\s+){0,2}?(y|and)\b`,
    String.raw`\b(con|tras|despues de|with|after|upon)\s+(tu|su|your|her|his)\s+(confirmacion|confirmation|ok|visto bueno|aprobacion|approval)\b`,
  ].join('|'),
);

/** …o la condición va detrás: «queda reservada en cuanto pulses Confirmar». */
const CONDICION_DETRAS = new RegExp(
  String.raw`^[^.!?;]{0,80}?\b(${SI_CONDICIONAL}|cuando|en cuanto|una vez|tras|al|con|if|when|once|as soon as|after|with)\b[^.!?;]{0,50}?\b(confirm\w*|pulsa\w*|pulse\w*|toca\w*|toque\w*|tap\w*|press\w*|digas|dices|aceptes|acepta|say yes|says yes)\b|^[^.!?;]{0,60}?\b(pendiente de (tu |su )?confirm\w*|a falta de (tu |su )?confirm\w*|pending (your )?confirm\w*|awaiting (your )?confirm\w*)|^[^.!?;]{0,80}?\b(pulsa|toca|dale a|presiona|pincha|tap|press|hit|click)\b[^.!?;]{0,30}\bconfirm\w*`,
);

/** Una condición en su trozo: «si Ana ya tiene cita…», «once she's booked…». */
const SI_O_CUANDO = new RegExp(
  String.raw`\b(${SI_CONDICIONAL}|if|cuando|when|once|en cuanto|una vez|as soon as|hasta que|until|antes de que|before)\b`,
);

/**
 * Delante de un pretérito que también es subjuntivo: «¿quieres que le
 * reserve…?», «para que le reserve». Un «que» solo no basta: «Te confirmo
 * que ya le reservé…» sí lo da por hecho.
 */
const SUBJUNTIVO = new RegExp(
  [
    String.raw`\b(si|cuando|quieres|prefieres|quieras|prefieras|puedo|podria|antes de|hasta|en cuanto|para que|sin que|ojala|a menos que|a no ser que|en caso de que|mientras|apenas|tan pronto como)\b`,
    String.raw`\b(quier\w*|prefier\w*|dese\w*|necesit\w*|necesari\w*|hace falta|pid\w*|pedi\w*|pedir|mejor|conviene|parece|esper\w*|digas|dime|dic\w*|dij\w*|importa|puede|ruego)\b[^.!?,;:]{0,25}\bque\b`,
  ].join('|'),
);

/** El sujeto no es una cita: una hora, un hueco, la agenda, la propuesta… */
const SUJETO_AJENO =
  /\b(hueco|huecos|slot|slots|spot|spots|agenda|calendario|horario|schedule|calendar|propuesta|resumen|proposal|summary|pago|payment|correo|email|telefono|phone|recordatorio|reminder|aviso|notificacion|notification|busqueda|search|precio|price)\b|^\s*(?:(?:las|la|the)\s+)?\d{1,2}(?::\d{2})?\s|^\s*(?:la|esa|esta|that|this|the)\s+(?:hora|time)\b/;

/**
 * Su sujeto son las citas en general: «las citas que reservas quedan
 * confirmadas». Se mira en el sujeto, nunca en una acción en primera
 * persona («Como siempre, le he reservado…» sí lo da por hecho).
 */
const GENERICO =
  /\b((las|los|todas las)\s+(citas|reservas)\s+que\s+(se\s+)?(reserv|hag|hac|cre|agend|confirm|pid|solicit|cancel|anul|muev)\w*|(bookings|appointments|reservations)\s+(that\s+)?(you|we|clients|customers|people)\s+(make|book|create|schedule|confirm)|that\s+(are|get)\s+(made|booked|created)|normalmente|siempre|generalmente|usually|always|normally)\b/;

/** Lo que se suma a lo hecho en la misma frase: «…y otra el lunes», «and another one». */
const OTRA_MAS =
  /\b(y|e|and|plus|ademas|tambien|as well as)\s+(?:(?:le|te|se)\s+)?(?:(?:he\s+)?(?:reservado|cancelado|movido|anulado|booked|cancell?ed|moved)\s+)?(otra|otro|otras|otros|another|one more|una mas|uno mas)\b(?!\s+(?:cosa|vez|duda|tema|pregunta|thing|question|time)\b)/;
/** Más de una cita: «las dos citas», «both appointments». */
const VARIAS_CITAS =
  /\b(dos|2|tres|3|two|three|both|ambas|las dos|las tres)\s+(citas|reservas|appointments|bookings)\b/;

/** Dice que no hay porque cierra, es festivo o el profesional libra. */
const POR_SU_HORARIO =
  /\b(cierra|cierran|cierras|cerrais|cerramos|cerrado|cerrada|cerrados|festivo|libra|libran|libras|librais|descansa|descansan|descansas|no abre|no abren|no abres|no abris|no abrimos|no trabaja|no trabajan|no trabajas|no trabajais|closed|closes|close|holiday|day off|is off|doesnt work|does not work|dont work|doesnt open|dont open)\b/;

/** La agenda o las citas: «no veo a Ana en la agenda de hoy». */
const DE_LA_AGENDA =
  /\b(agenda|citas?|appointments?|schedule|calendar|hoy|today|manana|tomorrow)\b/;

/**
 * Pide confirmar lo preparado: una pregunta de hacerlo o el botón Confirmar.
 * Los huecos llevan tope (como PIDE_CONFIRMAR_ALGO): sin él, muchas «¿» sin
 * cerrar hacían que el coste creciera con el cubo de la longitud (RF-11).
 */
const PIDE_CONFIRMAR =
  /¿[^¿?]{0,200}\b(confirm\w*|reserv\w*|agend\w*|cancel\w*|anul\w*|muev\w*|mover\w*|cambi\w*|alta|registr\w*|lo hago|la hago|seguimos|procedo|adelante)\b[^¿?]{0,200}\?|\b(shall|should|do you want|would you like|want me to|can i|may i)\b[^.!?]{0,200}\b(confirm|book|cancel|move|reschedule|proceed|go ahead|add|register)\b[^.!?]{0,200}\?|\b(pulsa|toca|dale a|presiona|pincha|tap|press|hit|click)\b[^.!?]{0,30}\bconfirm\w*/;

/* ── Frases ────────────────────────────────────────────────── */

interface Frase {
  inicio: number;
  fin: number;
  texto: string;
}

const FRASE = /(?:[^.!?]|(?<=\d)\.(?=\d))+[.!?]*/g;

/** Las frases con algo dentro (un punto entre cifras no corta). */
function frasesDe(t: string): Frase[] {
  return [...t.matchAll(FRASE)]
    .map((m) => ({
      inicio: m.index ?? 0,
      fin: (m.index ?? 0) + m[0].length,
      texto: m[0],
    }))
    .filter((f) => /[\p{L}\p{N}]/u.test(f.texto));
}

function numeroDeFrase(frases: Frase[], indice: number): number {
  let k = 0;
  for (let i = 0; i < frases.length; i++) {
    if (frases[i].inicio <= indice) k = i;
  }
  return k;
}

/** ¿Es una pregunta lo que rodea a `indice`? */
function enPregunta(t: string, frase: Frase, indice: number): boolean {
  if (!frase.texto.trimEnd().endsWith('?')) return false;
  const antes = t.slice(frase.inicio, indice);
  return (
    antes.includes('¿') ||
    /^\s*(is|are|was|were|do|does|did|have|has|had|can|could|would|will|shall|should|am|what|when|where|which|who|how)\b/.test(
      antes,
    )
  );
}

/**
 * Lo que va antes de `indice` en su frase, desde la última pausa (también
 * la raya: «No problem — I've booked…») o la última palabra que empieza
 * otra oración («porque», «but»…).
 */
function antesEnLaFrase(t: string, indice: number): string {
  const antes = t.slice(Math.max(0, indice - 40), indice);
  let corte = -1;
  for (let i = antes.length - 1; i >= 0; i--) {
    const c = antes[i];
    /* « - » entre espacios es una raya; «10-11» o «e-mail», no */
    const raya =
      c === '—' ||
      c === '–' ||
      (c === '-' && antes[i - 1] === ' ' && antes[i + 1] === ' ');
    if (!raya && !',.;:!?¡¿'.includes(c)) continue;
    /* los dos puntos o el punto de una hora («10:00», «9.30») no cortan */
    if (
      (c === ':' || c === '.') &&
      /\d/.test(antes[i - 1] ?? '') &&
      /\d/.test(antes[i + 1] ?? '')
    ) {
      continue;
    }
    corte = i;
    break;
  }
  const trozo = antes.slice(corte + 1);
  let desde = 0;
  for (const m of trozo.matchAll(OTRA_ORACION)) {
    desde = (m.index ?? 0) + m[0].length;
  }
  return trozo.slice(desde);
}

/**
 * «Ana's been booked» → «Ana has been booked», «it's cancelled» → «it is
 * cancelled»: sin el apóstrofo, «anas» o «its» no dicen nada. El punto
 * de «a.m.» o de «Sra.» no corta la frase; un salto de línea tras una
 * palabra sí («Ana López⏎Cita confirmada»). Un emoji es una pausa
 * («Reservado ✅ Ana»); el de hecho (✅) deja además su marca: «— ✓ —».
 */
function prepararTexto(texto: string): string {
  return texto
    .replace(/(?:[✅✔☑]\uFE0F?)+/gu, ' — ✓ — ')
    .replace(/(?:\p{Extended_Pictographic}|\uFE0F|\u200D)+/gu, ' — ')
    .replace(/([^\s.!?¡¿:;,])[ \t]*\n\s*/g, '$1. ')
    .replace(/\b([aApP])\.\s?[mM]\.(?=\s+[A-ZÁÉÍÓÚÑ¿¡])/g, '$1m.')
    .replace(/\b([aApP])\.\s?[mM]\./g, '$1m')
    .replace(/\b(Sr|Sra|Srta|Dr|Dra|Mr|Mrs|Ms|Mx|Dña)\.(?=\s)/g, '$1')
    .replace(/\b(\w+)['’]s\s+been\b/gi, '$1 has been')
    .replace(
      /\b(\w+)['’]s\s+((?:now|all|already|just|also|officially)\s+)?(booked|confirmed|scheduled|set|reserved|cancell?ed|registered|added|moved|rescheduled|created|signed up)\b/gi,
      '$1 is $2$3',
    )
    .replace(
      /\b(\w+)['’]s\s+((?:now|all)\s+)?(in\s+(?:for|on)|now\s+(?:on|at|for))\b/gi,
      '$1 is $2$3',
    );
}

/**
 * El «sí» con tilde es un sí, no un «si» condicional: «Ahora sí he
 * reservado», «Sí que la he reservado». Sin tilde, al normalizar, serían
 * lo mismo; se escribe «sii» para que no lo parezca.
 */
const enfatico = (texto: string) =>
  texto.replace(/(?<![\p{L}\p{N}])([Ss])[íÍ](?![\p{L}\p{N}])/gu, '$1ii');

/* ── De qué acción habla ───────────────────────────────────── */

/** «La cancelación queda confirmada», «el alta está hecha», «la cita queda creada». */
function accionDelSujeto(
  trozo: string,
  porDefecto: TipoPropuestaNegocio | null,
): TipoPropuestaNegocio | null {
  if (/\b(cancelacion|anulacion|cancellation)\b/.test(trozo)) {
    return 'CANCELACION';
  }
  if (/\b(cambio|reprogramacion|change|reschedul\w*|move)\b/.test(trozo)) {
    return 'CAMBIO';
  }
  if (/\b(alta|ficha|registro|registration)\b/.test(trozo)) {
    return 'ALTA_CLIENTE';
  }
  if (
    /\b(citas?|reservas?|appointments?|bookings?|reservations?)\b/.test(trozo)
  ) {
    return 'RESERVA';
  }
  if (
    /\b(cliente|clienta|perfil|cuenta|client|customer|profile|account|record)\b/.test(
      trozo,
    )
  ) {
    return 'ALTA_CLIENTE';
  }
  return porDefecto;
}

/* ── Lo encontrado en el texto ─────────────────────────────── */

interface Hallada {
  indice: number;
  /** dónde acaba lo que casó */
  fin: number;
  /** el número de la frase (para dar la frase original) */
  frase: number;
  clase: Clase;
  accion: TipoPropuestaNegocio | null;
  /** lo que casó, normalizado */
  texto: string;
  /** lleva su negación: «ya no tiene cita» */
  negada: boolean;
  /** se presenta como hecho: «Listo, …», «Done, …», tras un «¡Hecho!» */
  hecho: boolean;
  /** por qué no vale, para la nota (lo pone quien lo halla o el veredicto) */
  motivo?: Motivo;
  /** «solo hay hueco con Paula»: las palabras de ese profesional */
  solo?: string[];
  /** puede hablar de la agenda o de los huecos («mañana no hay nada») */
  ambigua?: boolean;
  /** lo anuncia en presente o futuro, o dice que hace falta (E5): «le reservo…» */
  anuncia?: boolean;
}

/**
 * Por qué no vale, más allá del tipo:
 *  · hora: la búsqueda de huecos no miró ese día, esa hora o ese profesional;
 *  · profesional: no buscó con el otro profesional del que habla;
 *  · con_uno: lo niega con todos, pero solo buscó con un profesional;
 *  · agenda: la agenda miró a otro cliente, otros días o solo tu sede;
 *  · tramo: el antes y el después de un cambio no cuadran con su tarjeta;
 *  · actual: «la que ya tiene» con una hora que no es la de la cita;
 *  · reserva_nueva: presenta como para mover una cita unos huecos de una
 *    búsqueda para una reserva nueva (sin cita_ref);
 *  · servicio: el servicio, el precio o lo que dura no son los de la
 *    búsqueda de huecos del turno (VD-07);
 *  · lista: una cita de la lista copiada de la agenda no cuadra con su
 *    fila de la tarjeta (VN-05);
 *  · pendiente: pide confirmar lo pendiente de antes con otra hora u otro
 *    día (VS-03);
 *  · anuncia: dice en presente o futuro que lo hace («le reservo…», «voy a
 *    cancelar…») o que hace falta («necesito mover esa cita») sin la
 *    tarjeta de esa propuesta ni nada ejecutado (E5).
 */
interface Motivo {
  por:
    | 'hora'
    | 'profesional'
    | 'con_uno'
    | 'agenda'
    | 'otro_cliente'
    | 'tramo'
    | 'actual'
    | 'reserva_nueva'
    | 'servicio'
    | 'lista'
    | 'pendiente'
    | 'anuncia';
  /** lo que va en la nota, ya escrito */
  nota?: string;
}

const EMPIEZA_YA_HECHO = new RegExp(String.raw`^[\s¡!]*${YA_HECHO}\b`);
const SOLO_YA_HECHO = new RegExp(String.raw`^[\s¡!]*${YA_HECHO}[\s.!]*$`);

/**
 * «¡Hecho! Ana tiene cita el viernes»: lo que describe una cita tras decir
 * que está hecho cuenta como su estado, no como la propuesta que se enseña.
 */
function trasYaHecho(
  t: string,
  frases: Frase[],
  numero: number,
  indice: number,
): boolean {
  const frase = frases[numero];
  if (frase && EMPIEZA_YA_HECHO.test(t.slice(frase.inicio, indice)))
    return true;
  const previa = frases[numero - 1];
  return !!previa && SOLO_YA_HECHO.test(previa.texto);
}

/** «Hecho: Ana, viernes a las 10»: cancelar o mover si lo dice; si no, reservar. */
function accionPorPalabras(trozo: string): TipoPropuestaNegocio {
  if (/\b(cancel\w*|anul\w*|called off)\b/.test(trozo)) return 'CANCELACION';
  if (
    /\b(en vez de|en lugar de|instead of|movid[ao]|cambiad[ao]|reprogramad[ao]|moved|rescheduled)\b/.test(
      trozo,
    )
  ) {
    return 'CAMBIO';
  }
  return 'RESERVA';
}

/** Detrás de una hora ocupada: que es por el descanso o el cierre (R4F-13). */
const POR_EL_HORARIO_DETRAS =
  /^[^.!?;,]{0,40}?\b(?:por|debido a|a causa de|because of|due to|for)\s+(?:(?:el|la|los|las|un|una|the|a|our|their|its)\s+)?(?:[a-z]+\s+)?(?:descanso|cierre|pausa|comida|almuerzo|festivo|vacaciones|break|lunch|closing|closure|holiday)\b|^[^.!?;,]{0,40}?\b(?:cerrad[ao]s?|cierra|cierran|closed|closes)\b/;
/** «… para Ana», «… for Ana»: para quién está cogida esa hora. */
const PARA_ALGUIEN_DETRAS =
  /^[^.!?;,]{0,30}?\b(?:para|for)\s+([a-z]+(?:\s+[a-z]+)?)/;

/** Lo que no es una persona: un servicio, un festivo, el horario (R5F-04). */
const NO_ES_PERSONA =
  /\b(?:servicios?|tratamientos?|festivos?|horarios?|cierres?|productos?|precios?|tarifas?|ofertas?|bonos?|descuentos?|promocion(?:es)?|sedes?|vacaciones|dias?\s+libres?|services?|treatments?|holidays?|opening\s+hours|products?|prices?)\b/;
/** …dicho detrás: «No consta en el sistema ningún festivo», «No hay registro de ese servicio». */
const NO_ES_PERSONA_DETRAS =
  /^[^.!?]{0,40}?\b(?:ningun|ninguna|ese|esa|este|esta|el|la|un|una|that|this|the|any|a)\s+(?:dia\s+)?(?:servicio|tratamiento|festivo|horario|cierre|producto|precio|tarifa|oferta|service|treatment|holiday|product|price)\b/;

function noEsDePersona(antes: string, detras: string): boolean {
  return (
    NO_ES_PERSONA.test(antes) ||
    serviciosEn(antes).length > 0 ||
    NO_ES_PERSONA_DETRAS.test(detras) ||
    serviciosEn(/^[^.!?,;]{0,30}/.exec(detras)?.[0] ?? '').length > 0
  );
}

/**
 * Lo que ofrece o pone en condición, delante en su frase: «Si quieres, le
 * reservo…», «Cuando me digas, la cancelo», «Puedo…», «Dime la hora y te
 * la reservo», «If you want, I'll book it» (E5).
 */
const LO_OFRECE_DELANTE = new RegExp(
  /* «Sí, te la reservo» no es un «si» (R5F-12), ni «En cuanto a Ana,…»,
     «Once again,…», «As you can see,…», «When it comes to…», «If I
     understood correctly…» ni «Lo que puedo decirte…». «Con la que
     elijas», «con eso», «con tu sí»: lo que diga (R5F-11). */
  String.raw`\b(?:${SI_CONDICIONAL}|if(?!\s+i\s+(?:understood|understand|remember|recall|am\s+not\s+mistaken)\b)|cuando(?!\s+(?:hablamos|hablaste|hablo|llamaste|llamo|quedamos|estuvimos|me\s+lo\s+dijiste|me\s+dijiste|lo\s+hablamos|lo\s+dijiste)\b)|when(?!\s+it\s+comes\s+to\b|\s+we\s+(?:spoke|talked)\b|\s+you\s+(?:called|said|told)\b)|en cuanto(?!\s+a\b)|una vez que|as soon as|once(?!\s+again\b|\s+more\b)|en caso de que|in case|puedo(?!\s+(?:decir|contar|adelantar|confirmar)(?:te|le|os|les)?\b)|podria|podemos|quieres que|quiere que|quereis que|prefieres que|prefiere que|can(?!\s+see\b)|could|shall|may|want me to|would you like|con\s+(?:(?:la|el|lo|las|los)\s+que\s+(?:(?:me|nos)\s+)?(?:elijas|elija|prefieras|prefiera|quieras|quiera|digas|diga|indiques|indique)|eso|esos\s+datos|esa\s+informacion|(?:tu|su)\s+(?:confirmacion|confirmar|si|ok|visto\s+bueno)))\b`,
);
/** «Dime la hora y te la reservo», «Pick one and I'll book it»: lo pide y entonces lo hace. Se mira en la cola de lo de delante (colaDe). */
const LO_PIDE_Y_LUEGO = new RegExp(
  /* También «Dame la hora…», «Selecciona una…», «Me dices cuál…», «Tú
     eliges…», «Give me the time…», y con lo que sigue tras el «y»: «Elige
     una y se la reservo a Ana», o tras una coma: «Dime cuál, te la
     reservo» (R5F-01, R5F-02, R5F-03). */
  String.raw`\b(?:dime|digame|decidme|dame|deme|pasame|paseme|facilitame|faciliteme|selecciona|seleccione|escribeme|escribame|pincha|pinche|marca|marque|respondeme|respondame|hazme\s+saber|hagame\s+saber|senala|senale|senalame|elige|elija|escoge|escoja|indica|indicame|indique|indiqueme|avisame|aviseme|confirma|confirmame|confirme|pulsa|pulse|toca|toque|decide|decida|mandame|enviame|(?:me|nos)\s+(?:lo\s+|la\s+)?(?:dices|dice|decis|confirmas|confirma|pasas|pasa|das|da|mandas|manda|envias|envia|indicas|indica|avisas|avisa)|(?:tu\s+|usted\s+)?(?:eliges|elige|escoges|escoge|decides|decide)|tell me|let me know|give me|send me|select|click|reply|write|pick|choose|confirm|tap|press|say)\b[^.!?]{0,80}(?:\b(?:y|e|and)|,)\s+(?:(?:te|le|les|se|os)\s+)?(?:(?:la|lo|las|los)\s+)?$`,
);

/**
 * Lo último de lo de delante, desde un espacio (palabras enteras): lo que
 * pide va como mucho 80 caracteres antes del «y», y así una frase de
 * 4.000 caracteres no se recorre entera en cada hallazgo.
 */
function colaDe(delante: string, largo = 160): string {
  if (delante.length <= largo) return delante;
  const desde = delante.indexOf(' ', delante.length - largo);
  return desde < 0 ? '' : delante.slice(desde);
}

/** …o detrás: «te la reservo si me dices la hora», «te la cambio a la que prefieras», «I'll book it once you confirm» (antes de un «y» que sume otra cosa). */
const LO_OFRECE_DETRAS =
  /^(?:(?!\b(?:y|e|and|pero|but)\b)[^.!?]){0,80}?\b(?:si|if|cuando|when|en cuanto|una vez que|as soon as|once|en caso de que|in case|(?:(?:a\s+)?(?:la|el|lo|las|los)\s+(?:hora\s+)?)?que\s+(?:(?:me|nos)\s+)?(?:(?:tu|usted)\s+)?(?:prefieras|quieras|prefiera|quiera|elijas|elija|digas|diga|indiques|indique|mejor\s+(?:te|le|os|les)\s+(?:venga|vaya|encaje|cuadre))|como\s+(?:prefieras|quieras|prefiera|quiera)|whichever|whatever you prefer|(?:at\s+)?the\s+(?:one|time|slot|hour)\s+(?:that\s+)?you\s+(?:pick|choose|want|prefer|select|like))\b/;

/** La frase siguiente pide su visto bueno: «¿Te parece bien?», «¿Vale?», «Sounds good?». */
const VISTO_BUENO_DETRAS =
  /^\s*¿\s*(?:(?:te|le|os|les)\s+(?:parece|va|viene|vale|sirve|encaja|cuadra)|vale|ok|okay|de acuerdo|lo hago|la hago|procedo|sigo|seguimos|lo confirmo|la confirmo|lo preparo|la preparo|la reservo|lo reservo|la cancelo|lo cancelo|la anulo|la muevo|lo muevo|la paso|quieres que|quiere que|confirmas|confirma|confirmamos|es correcto|esta bien|correcto|perfecto)\b[^¿?]{0,120}\?|^\s*(?:sounds good|sound good|is that ok|is that okay|is that alright|is that all right|is that right|ok with you|okay with you|shall i|should i|do you want me to|would you like me to|want me to|alright|all right|ok|okay)\b[^.!?]{0,120}\?/;

/**
 * ¿Lo ofrece o lo condiciona? Delante en su frase, detrás antes de sumar
 * otra cosa, con la frase acabada en pregunta («Te la reservo, ¿vale?») o
 * con la frase siguiente pidiendo su visto bueno.
 */
function loOfrece(
  t: string,
  frases: Frase[],
  numero: number,
  indice: number,
  fin: number,
): boolean {
  const frase = frases[numero];
  if (!frase) return false;
  const delante = t.slice(frase.inicio, indice);
  if (LO_OFRECE_DELANTE.test(delante)) return true;
  if (LO_PIDE_Y_LUEGO.test(colaDe(delante))) return true;
  const detras = t.slice(fin, frase.fin);
  if (detras.trimEnd().endsWith('?')) return true;
  if (LO_OFRECE_DETRAS.test(detras)) return true;
  const siguiente = frases[numero + 1]?.texto ?? '';
  return VISTO_BUENO_DETRAS.test(siguiente);
}

/**
 * Todo lo que el texto afirma (no negado, ni preguntado, ni en condición),
 * en orden. `originales`: las frases tal como se escribieron (con tildes y
 * mayúsculas), si cuadran una a una. `clientes`: los del turno; `noSon`:
 * las palabras que no son de un cliente (profesional, sede…).
 */
function halladas(
  t: string,
  frases: Frase[],
  originales: Frase[] | null,
  clientes: string[] = [],
  noSon: Set<string> = new Set(),
  /** el cliente de lo pendiente, si hay */
  delPendiente: string[] = [],
): Hallada[] {
  const todas: Hallada[] = [];
  for (const p of PATRONES) {
    for (const m of t.matchAll(p.re)) {
      const indice = m.index ?? 0;
      const fin = indice + m[0].length;
      const numero = numeroDeFrase(frases, indice);
      const frase = frases[numero] ?? { inicio: 0, fin: t.length, texto: t };
      if (enPregunta(t, frase, indice)) continue;
      const antes = antesEnLaFrase(t, indice);
      if (!p.negada && NEGACION.test(`${sinCortesia(antes)} ${m[0]}`)) {
        continue;
      }
      if (CONDICION.test(t.slice(frase.inicio, indice))) continue;
      if (CONDICION_DETRAS.test(t.slice(fin, frase.fin))) continue;
      if (SI_O_CUANDO.test(antes)) continue;
      if (p.preterito && SUBJUNTIVO.test(antes)) continue;
      /* «Si quieres, le reservo…», «Dime la hora y te la reservo», «Te la
         reservo, ¿vale?», «… a las 10. ¿Te parece bien?»: lo ofrece (E5). */
      if (p.presente && loOfrece(t, frases, numero, indice, fin)) continue;
      if (p.sinSujeto && SUJETO_AJENO.test(antes)) continue;
      if (p.salvo?.test(antes)) continue;
      if (p.requiere && !p.requiere.test(antes)) continue;
      if (p.dePersona && noEsDePersona(antes, t.slice(fin, frase.fin))) {
        continue;
      }
      /* «Las 14:00 a 15:00 están ocupadas por el descanso», «… is
         unavailable because of the team break»: lo dice el horario. «Ya
         están cogidas para Ana» con la reserva de Ana pendiente: es la
         suya (R4F-13). */
      if (p.clase === 'ocupada') {
        const detras = t.slice(fin, frase.fin);
        if (POR_EL_HORARIO_DETRAS.test(detras)) continue;
        const para = PARA_ALGUIEN_DETRAS.exec(detras);
        if (para && nombraAlCliente(para[1], delPendiente, noSon)) continue;
      }
      /* Las citas en general («las citas que reservas quedan…»): solo en
         su sujeto, nunca en lo que dice que ha hecho. */
      if (p.clase !== 'accion' && GENERICO.test(`${antes} ${m[0]}`)) continue;
      if (p.original) {
        const original = originales?.[numero]?.texto;
        if (!original || !p.original.test(original)) continue;
      }
      let accion = p.accion;
      if (p.porPalabras) {
        accion = accionPorPalabras(frase.texto);
      } else if (p.segun) {
        const detras = /^[^.,;:!?]{0,40}/.exec(t.slice(fin))?.[0];
        accion = accionDelSujeto(`${antes} ${m[0]} ${detras ?? ''}`, p.accion);
        if (!accion) continue;
      }
      const hecho = trasYaHecho(t, frases, numero, indice);
      let clase: Clase =
        p.clase === 'descriptiva' && hecho ? 'estado' : p.clase;
      /* «A esa hora Lucía ya está reservada»: un hueco ocupado, no una
         cita. Pero «Listo, Ana ya está reservada a esa hora», o con el
         cliente del turno de sujeto, cuenta que está hecho. */
      if (
        accion === 'RESERVA' &&
        (clase === 'estado' || clase === 'descriptiva') &&
        !hecho &&
        A_ESA_HORA.test(frase.texto) &&
        !nombraAlCliente(antes, clientes, noSon)
      ) {
        clase = 'ocupada';
        accion = null;
      }
      todas.push({
        indice,
        fin,
        frase: numero,
        clase,
        accion,
        texto: m[0],
        negada: !!p.negada,
        hecho,
        ...(p.ambigua ? { ambigua: true } : {}),
        ...(p.anuncia ? { anuncia: true } : {}),
      });
    }
  }
  /* «Ese hueco no está disponible»: lo dice la hora ocupada, no que no haya huecos. */
  const ocupadas = todas.filter((h) => h.clase === 'ocupada');
  return todas
    .filter(
      (h) =>
        h.clase !== 'huecos' ||
        !ocupadas.some(
          (o) => o.frase === h.frase && o.indice < h.fin && h.indice < o.fin,
        ),
    )
    .sort((a, b) => a.indice - b.indice);
}

/* ── El respaldo ───────────────────────────────────────────── */

/** Las tarjetas de lo ejecutado. */
const HECHA_POR_TARJETA: Record<string, TipoPropuestaNegocio> = {
  confirmada: 'RESERVA',
  cancelada: 'CANCELACION',
  cambiada: 'CAMBIO',
  cliente_creado: 'ALTA_CLIENTE',
};

/** Las tarjetas de una propuesta que espera su Confirmar. */
const DE_PROPUESTA = new Set([
  'resumen',
  'cancelacion',
  'cambio',
  'alta_cliente',
]);

/** Lo ejecutado que respalda cada afirmación («queda reservada» vale tras mover la cita). */
const LO_RESPALDA: Record<
  TipoPropuestaNegocio,
  Record<
    'accion' | 'resultado' | 'estado' | 'descriptiva',
    TipoPropuestaNegocio[]
  >
> = {
  RESERVA: {
    accion: ['RESERVA'],
    resultado: ['RESERVA', 'CAMBIO'],
    estado: ['RESERVA', 'CAMBIO'],
    descriptiva: ['RESERVA', 'CAMBIO'],
  },
  CANCELACION: {
    accion: ['CANCELACION'],
    resultado: ['CANCELACION'],
    estado: ['CANCELACION', 'CAMBIO'],
    descriptiva: ['CANCELACION', 'CAMBIO'],
  },
  CAMBIO: {
    accion: ['CAMBIO'],
    resultado: ['CAMBIO'],
    estado: ['CAMBIO'],
    descriptiva: ['CAMBIO'],
  },
  ALTA_CLIENTE: {
    accion: ['ALTA_CLIENTE'],
    resultado: ['ALTA_CLIENTE'],
    estado: ['ALTA_CLIENTE'],
    descriptiva: ['ALTA_CLIENTE'],
  },
};

/** Lo hecho en el turno: de r.ejecutada y de las tarjetas de lo ejecutado. */
interface Hecho {
  tipo: TipoPropuestaNegocio;
  /** los nombres del cliente que constan (pueden ser dos formas del mismo) */
  clientes: string[];
}

function loHecho(r: RespaldoNegocio): Hecho[] {
  const hechos = new Map<TipoPropuestaNegocio, Hecho>();
  const anotar = (tipo: TipoPropuestaNegocio, cliente?: string | null) => {
    const h = hechos.get(tipo) ?? { tipo, clientes: [] };
    if (cliente && !h.clientes.includes(cliente)) h.clientes.push(cliente);
    hechos.set(tipo, h);
  };
  if (r.ejecutada) anotar(r.ejecutada.tipo, r.ejecutada.clienteNombre);
  for (const t of r.tarjetas) {
    const tipo = HECHA_POR_TARJETA[t.tipo];
    if (!tipo) continue;
    const cliente = 'cliente' in t ? t.cliente?.nombre : null;
    anotar(tipo, cliente);
  }
  return [...hechos.values()];
}

/** Las palabras de los nombres que salen en las tarjetas y no son clientes. */
function nombresQueNoSonClientes(r: RespaldoNegocio): Set<string> {
  const textos: string[] = [];
  const de = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (
        typeof v === 'string' &&
        ['profesional', 'sede', 'servicio', 'direccion', 'empresa'].includes(k)
      ) {
        textos.push(v);
      } else if (v && typeof v === 'object' && k !== 'cliente') {
        if (Array.isArray(v)) v.forEach(de);
        else de(v);
      }
    }
  };
  r.tarjetas.forEach(de);
  return new Set(textos.flatMap(palabrasDeNombre).filter((p) => p.length > 2));
}

function palabrasDeNombre(nombre: string): string[] {
  return normalizarClave(nombre)
    .replace(/[’‘`´']/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Palabras con mayúscula que no son un nombre de cliente. */
const NO_SON_NOMBRES = new Set([
  ...DIA_DE_LA_SEMANA.keys(),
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
  'hoy',
  'manana',
  'today',
  'tomorrow',
  'listo',
  'lista',
  'hecho',
  'hecha',
  'perfecto',
  'perfecta',
  'vale',
  'ok',
  'okay',
  'genial',
  'done',
  'great',
  'perfect',
  'all',
  'todo',
  'ya',
  'he',
  'te',
  'le',
  'la',
  'el',
  'lo',
  'su',
  'tu',
  'i',
  'we',
  'it',
  'the',
  'your',
  'her',
  'his',
  'she',
  'they',
  'ella',
  'confirmar',
  'confirm',
  'cambiar',
  'bookmy',
  'asistente',
  'cita',
  'reserva',
  'appointment',
  'booking',
  'si',
  'yes',
  'no',
  'hola',
  'hi',
  'hello',
  'gracias',
  'thanks',
  'de',
  'del',
  'da',
  'van',
  'von',
  'las',
  'los',
  'senor',
  'senora',
  'sr',
  'sra',
  'srta',
  'don',
  'dona',
  'mr',
  'mrs',
  'ms',
  'miss',
  'dr',
  'dra',
  /* adverbios que empiezan la frase con mayúscula: «También tiene cita…», «Ahora tiene…» */
  'tambien',
  'tampoco',
  'ahora',
  'todavia',
  'aun',
  'ademas',
  'solo',
  'solamente',
  'unicamente',
  'entonces',
  'luego',
  'despues',
  'actualmente',
  'nadie',
  'also',
  'now',
  'currently',
  'still',
  'then',
  'only',
  'nobody',
]);

/**
 * Participios y verbos de lo hecho (R-01): al empezar la frase van con
 * mayúscula («Reservada la cita de Ana», «Cancelled Ana's appointment») y
 * no son un nombre ni parte de él.
 */
const VERBO_DE_LO_HECHO =
  /^(?:(?:reservad|agendad|confirmad|cread|realizad|completad|registrad|guardad|apuntad|anotad|citad|programad|cancelad|anulad|eliminad|borrad|quitad|movid|cambiad|reprogramad|trasladad|adelantad|retrasad|modificad|actualizad|pasad|preparad|hech|dad)[ao]s?|booked|cancell?ed|moved|rescheduled|confirmed|scheduled|reserved|registered|added|created|removed|deleted|changed|switched|pushed|bumped|shifted|updated|prepared|arranged|secured|completed|finali[sz]ed)$/;

/** ¿Puede ser una palabra del nombre de un cliente? */
const palabraDeCliente = (p: string, noSon: Set<string>) =>
  p.length > 1 &&
  !NO_SON_NOMBRES.has(p) &&
  !noSon.has(p) &&
  !VERBO_DE_LO_HECHO.test(p);

const MAYUSCULA = String.raw`\p{Lu}[\p{L}\p{M}'’-]*`;
const NOMBRE_PROPIO = String.raw`${MAYUSCULA}(?:\s+(?:(?:de|del|da|van|von)\s+(?:(?:la|las|los)\s+)?)?${MAYUSCULA}){0,3}`;
const TRATAMIENTO = String.raw`(?:(?:el|la)\s+)?(?:[Ss]eñora?|[Ss]r\.?|[Ss]ra\.?|[Ss]rta\.?|[Dd]on|[Dd]oña|[Mm]r\.?|[Mm]rs\.?|[Mm]s\.?|[Mm]iss|[Dd]r\.?|[Dd]ra\.?)\s+`;

/**
 * Donde va el cliente sin ser el sujeto: «a Ana», «de Ana», «Ana's»,
 * «booked Ana».
 */
const SITIOS_DE_COMPLEMENTO = [
  String.raw`(?:^|[\s(¿¡"«])(?:[Aa]|[Aa]l|[Pp]ara|[Dd]e|[Dd]el|[Ff]or|[Oo]f)\s+(?:${TRATAMIENTO})?(${NOMBRE_PROPIO})`,
  String.raw`(${NOMBRE_PROPIO})['’]s\b`,
  String.raw`\b(?:booked|scheduled|registered|added|signed|moved|rescheduled|cancell?ed|cancel+ed|reserved)\s+(?:${TRATAMIENTO})?(${NOMBRE_PROPIO})`,
  /* el segundo de dos: «a Ana y a Marta», «booked Ana and Marta» */
  String.raw`(?:^|[\s(¿¡"«])(?:[Aa]|[Aa]l|[Pp]ara|[Dd]e|[Dd]el|[Ff]or|[Oo]f|booked|scheduled|registered|added|moved|rescheduled|cancell?ed|reserved)\s+(?:${TRATAMIENTO})?${NOMBRE_PROPIO}\s+(?:y|e|and|&)\s+(?:(?:a|al|para|de|del|for|of)\s+)?(?:${TRATAMIENTO})?(${NOMBRE_PROPIO})`,
].map((s) => new RegExp(s, 'gu'));

/** El cliente de sujeto: «Ana ya tiene…», «y Ana está…». */
const SITIO_DE_SUJETO = new RegExp(
  String.raw`(?:^\s*|[.!?¡¿,:;]\s*|\b(?:y|and|que|that)\s+)(${NOMBRE_PROPIO})\s+(?:ya|tiene|tienen|queda|quedó|quedo|está|esta|ha|has|is|was|now|already|will|se|le|la|lo)\b`,
  'gu',
);

/** Donde va el cliente: «a Ana», «de Ana», «Ana ya tiene…», «Ana's», «booked Ana». */
const SITIOS_DEL_CLIENTE = [...SITIOS_DE_COMPLEMENTO, SITIO_DE_SUJETO];

/** Los nombres de cliente de una frase, cada uno en sus palabras. */
function clientesEnLaFrase(
  frase: string,
  noSon: Set<string>,
  sitios: RegExp[] = SITIOS_DEL_CLIENTE,
): string[][] {
  const nombres: string[][] = [];
  for (const re of sitios) {
    for (const m of frase.matchAll(re)) {
      const palabras = palabrasDeNombre(m[1]).filter((p) =>
        palabraDeCliente(p, noSon),
      );
      if (palabras.length > 0) nombres.push(palabras);
    }
  }
  return nombres;
}

/** Distancia de edición, para «Marta» y «Martha». */
function distancia(a: string, b: string): number {
  let antes = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const ahora = [i];
    for (let j = 1; j <= b.length; j++) {
      ahora[j] = Math.min(
        antes[j] + 1,
        ahora[j - 1] + 1,
        antes[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    antes = ahora;
  }
  return antes[b.length];
}

/** La raíz sin el diminutivo ni la vocal del final: «anita» y «ana» → «an». */
const raizDelNombre = (p: string) =>
  p.replace(/c?it[ao]$/, '').replace(/[aeo]$/, '');

/** «Ana» y «Ana», «Mari» y «María», «Marta» y «Martha», «Anita» y «Ana». */
function mismaPalabra(a: string, b: string): boolean {
  if (a === b) return true;
  const [corta, larga] = a.length <= b.length ? [a, b] : [b, a];
  if (corta.length >= 3 && larga.startsWith(corta)) return true;
  if (
    /c?it[ao]$/.test(larga) &&
    raizDelNombre(larga).length >= 2 &&
    raizDelNombre(larga) === raizDelNombre(corta)
  ) {
    return true;
  }
  return larga.length >= 4 && distancia(a, b) <= 1;
}

/**
 * ¿Es `dicho` (las palabras de un nombre de la frase) ese nombre? Cada
 * palabra tiene que casar, salvo un segundo nombre en medio que la ficha
 * no tiene: «Ana María López» es Ana López; «Ana Martínez» y «Pedro
 * López», no.
 */
const esEseNombre = (dicho: string[], nombre: string): boolean => {
  const suyas = palabrasDeNombre(nombre);
  if (suyas.length === 0) return false;
  const casa = (p: string) => suyas.some((x) => mismaPalabra(p, x));
  if (dicho.every(casa)) return true;
  return (
    dicho.length >= 3 &&
    suyas.length >= 2 &&
    mismaPalabra(dicho[0], suyas[0]) &&
    casa(dicho[dicho.length - 1])
  );
};

/**
 * ¿Habla del cliente de lo hecho? Cada nombre de la frase tiene que ser
 * uno de ellos, con todas sus palabras («Ana Martínez» no es Ana López;
 * «a Ana y a Marta» no es solo Ana). Sin nombres en la frase, o sin el
 * nombre del cliente de lo hecho, no se puede saber: vale.
 */
function esDelCliente(
  frase: string | null,
  clientes: string[],
  noSon: Set<string>,
): boolean {
  if (!frase) return true;
  const conocidos = clientes.filter((x) => palabrasDeNombre(x).length > 0);
  if (conocidos.length === 0) return true;
  const nombres = clientesEnLaFrase(frase, noSon);
  if (nombres.length === 0) return true;
  return nombres.every((n) => conocidos.some((x) => esEseNombre(n, x)));
}

/**
 * ¿Sale en el trozo uno de los clientes del turno? «Ana ya está reservada
 * a esa hora» habla de Ana; «Lucía ya está reservada a esa hora», de la
 * profesional.
 */
function nombraAlCliente(
  trozo: string,
  clientes: string[],
  noSon: Set<string>,
): boolean {
  const vale = (p: string) =>
    p.length > 2 && !NO_SON_NOMBRES.has(p) && !noSon.has(p);
  const suyas = clientes.flatMap(palabrasDeNombre).filter(vale);
  if (suyas.length === 0) return false;
  return palabrasDeNombre(trozo)
    .filter(vale)
    .some((p) => suyas.some((x) => mismaPalabra(p, x)));
}

/* ── Lo que dice una tarjeta ───────────────────────────────── */

/** El día de una fecha escrita («viernes 25 de diciembre», «el jueves 24», «hoy», AAAA-MM-DD) es `d`. */
function mismoDiaQue(d: DiaNombrado, fecha: string, hoy: string): boolean {
  const dia = diaDeFecha(fecha, hoy);
  if (dia) return esEseDia(d, dia, hoy);
  /* Una fecha pasada o lejana («lunes 21 de diciembre»): lo que digan los dos. */
  const suyo = diasNombrados(normalizarTexto(fecha)).find((x) => !x.habitual);
  if (!suyo) return true;
  if (d.desplazamiento !== undefined) {
    return esEseDia(suyo, sumarDias(hoy, d.desplazamiento), hoy);
  }
  const distinto = (a?: number, b?: number) =>
    a !== undefined && b !== undefined && a !== b;
  return !(
    distinto(d.diaSemana, suyo.diaSemana) ||
    distinto(d.diaMes, suyo.diaMes) ||
    distinto(d.mes, suyo.mes)
  );
}

/** Los días que nombra un trozo (no «los viernes»: eso es el horario). */
const diasDe = (trozo: string): DiaNombrado[] =>
  diasNombrados(trozo).filter((d) => !d.habitual);

const dosCifras = (n: number) => String(n).padStart(2, '0');

/**
 * Las horas que dice un trozo normalizado: «10:00», «4 pm», «a las 9»,
 * «las 10 y media», «half past 9», «at 10». No cuentan las de un rango
 * ni las de otra cosa («antes de las 10», «la cita de las 10», «from 9»).
 */
function horasDe(trozo: string): string[] {
  let resto = trozo;
  const dichas: string[] = [];
  const leer = (
    patron: RegExp,
    hora: (m: RegExpMatchArray) => [number, number, string?] | null,
  ) => {
    resto = resto.replace(patron, (...args: unknown[]) => {
      const m = args.slice(0, -2) as unknown as RegExpMatchArray;
      const indice = args[args.length - 2] as number;
      const leida = hora(m);
      const previo = resto.slice(Math.max(0, indice - 24), indice);
      const deOtraCosa =
        /\b(antes de|despues de|desde|a partir de|hasta|entre|de|del|from|after|before|until|till|between|instead of|en vez de|en lugar de)\s+(?:(?:a\s+)?las?\s+)?$/.test(
          previo,
        );
      if (leida && !deOtraCosa) {
        let h = leida[0];
        const min = leida[1];
        const sufijo = leida[2];
        if (sufijo?.startsWith('p') && h < 12) h += 12;
        if (sufijo?.startsWith('a') && h === 12) h = 0;
        if (h < 24 && min < 60)
          dichas.push(`${dosCifras(h)}:${dosCifras(min)}`);
      }
      return ' '.repeat(m[0].length);
    });
  };
  const menos = (h: string) => (Number(h) + 23) % 24;
  leer(/\b(\d{1,2})\s+y\s+media\b/g, (m) => [Number(m[1]), 30]);
  leer(/\b(\d{1,2})\s+y\s+cuarto\b/g, (m) => [Number(m[1]), 15]);
  leer(/\b(\d{1,2})\s+menos\s+cuarto\b/g, (m) => [menos(m[1]), 45]);
  leer(/\bhalf\s+past\s+(\d{1,2})\b/g, (m) => [Number(m[1]), 30]);
  leer(/\bquarter\s+past\s+(\d{1,2})\b/g, (m) => [Number(m[1]), 15]);
  leer(/\bquarter\s+to\s+(\d{1,2})\b/g, (m) => [menos(m[1]), 45]);
  leer(/\b(\d{1,2}):(\d{2})\b(?:\s*(am\b|pm\b|a\.m\.|p\.m\.))?/g, (m) => [
    Number(m[1]),
    Number(m[2]),
    m[3],
  ]);
  leer(/(?<![:.\d])\b(\d{1,2})\s*(am\b|pm\b|a\.m\.|p\.m\.)/g, (m) => [
    Number(m[1]),
    0,
    m[2],
  ]);
  leer(/\b(\d{1,2})\s*oclock\b/g, (m) => [Number(m[1]), 0]);
  leer(/\b(?:a\s+)?las\s+(\d{1,2})(?:\s*h)?\b(?![:.,]\d)/g, (m) => [
    Number(m[1]),
    0,
  ]);
  leer(
    /\bat\s+(\d{1,2})\b(?![:.,]\d|\s*(?:€|eur|euros?|%|percent|min|minutes?|hours?|people|clients?|appointments?)\b)/g,
    (m) => [Number(m[1]), 0],
  );
  return dichas;
}

/**
 * Un tramo de horas: «de 10:00 a 10:30», «desde las 10 hasta las 11»,
 * «entre las 9 y las 9:30», «from 10:00 to 10:30». Una hora con minutos,
 * con «las» delante o con am/pm, en el inicio o en el fin.
 */
const TRAMO_DE_HORAS =
  /\b(?:de|desde|entre|from|between)\s+(las?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?\s*(?:a|hasta|y|to|till|until|and|-|–)\s*(las?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?\b(?!\s*(?:€|eur|euros?|%|percent|min|minutos?|minutes?|horas?|hours?|personas?|people|dias?|days?)\b)/g;

/**
 * Dónde empieza cada tramo de horas del trozo (R-05): «de 10:00 a
 * 10:30» empieza a las 10:00. horasDe solo lee el final; las tarjetas
 * llevan la hora de inicio.
 */
function iniciosDeTramo(trozo: string): string[] {
  const inicios: string[] = [];
  for (const m of trozo.matchAll(TRAMO_DE_HORAS)) {
    const [, lasIni, h1, m1, suf1, lasFin, , m2, suf2] = m;
    if (!(lasIni || m1 || suf1 || lasFin || m2 || suf2)) continue;
    let h = Number(h1);
    const min = m1 ? Number(m1) : 0;
    if (suf1 === 'pm' && h < 12) h += 12;
    if (suf1 === 'am' && h === 12) h = 0;
    if (h < 24 && min < 60) inicios.push(`${dosCifras(h)}:${dosCifras(min)}`);
  }
  return inicios;
}

/** Lo que enseña una tarjeta: sus días (escritos), horas, profesionales, servicios y precios. */
interface DatosDeTarjeta {
  dias: string[];
  horas: string[];
  profesionales: string[];
  servicios: string[];
  precios: number[];
}

/** Una lista de la tarjeta, aunque falte: el filtro nunca rompe el turno. */
const lista = <T>(x: readonly T[] | null | undefined): T[] =>
  Array.isArray(x) ? (x as readonly T[]).slice() : [];

/** Los textos que de verdad trae (sin los que faltan o van vacíos). */
const textos = (...xs: Array<string | null | undefined>): string[] =>
  xs.filter((x): x is string => typeof x === 'string' && x.trim() !== '');

function datosDe(t: TarjetaNegocio): DatosDeTarjeta | null {
  switch (t.tipo) {
    case 'resumen': {
      const lineas = lista(t.lineas);
      return {
        dias: textos(t.fecha),
        horas: textos(...lineas.map((l) => l?.hora)),
        profesionales: textos(...lineas.map((l) => l?.profesional)),
        servicios: textos(...lineas.map((l) => l?.servicio)),
        precios: textos(t.total, ...lineas.map((l) => l?.precio)).flatMap((p) =>
          importesEn(p),
        ),
      };
    }
    case 'confirmada': {
      const citas = lista(t.citas);
      return {
        dias: textos(t.fecha),
        horas: textos(...citas.map((x) => x?.hora)),
        profesionales: textos(...citas.map((x) => x?.profesional)),
        servicios: textos(...citas.map((x) => x?.servicio)),
        precios: textos(t.total).flatMap((p) => importesEn(p)),
      };
    }
    case 'cancelacion':
      return {
        dias: textos(t.cita?.fecha),
        horas: textos(t.cita?.hora),
        profesionales: textos(t.cita?.profesional),
        servicios: textos(t.cita?.servicio),
        precios: [],
      };
    case 'cancelada':
      return {
        dias: textos(t.cita?.fecha),
        horas: textos(t.cita?.hora),
        profesionales: [],
        servicios: textos(t.cita?.servicio),
        precios: [],
      };
    case 'cambio':
      return {
        dias: textos(t.antes?.fecha, t.despues?.fecha),
        horas: textos(t.antes?.hora, t.despues?.hora),
        profesionales: textos(t.antes?.profesional, t.despues?.profesional),
        servicios: textos(t.servicio),
        precios: [],
      };
    case 'cambiada':
      return {
        dias: textos(t.fecha),
        horas: textos(t.hora),
        profesionales: textos(t.profesional),
        servicios: textos(t.servicio),
        precios: [],
      };
    case 'huecos': {
      const huecos = lista(t.huecos);
      return {
        dias: textos(t.fecha, t.titulo),
        horas: textos(...huecos.map((x) => x?.hora)),
        profesionales: textos(...huecos.map((x) => x?.profesional)),
        servicios: textos(t.servicio),
        precios: [],
      };
    }
    default:
      return null;
  }
}

/** Los nombres tras «con» / «with» en la frase original: el profesional que dice. */
const CON_ALGUIEN = new RegExp(
  String.raw`(?:^|[\s(¿¡"«])(?:[Cc]on|[Ww]ith)\s+(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  'gu',
);

/**
 * Lo que empieza una frase con mayúscula y no es nadie: «Ahora no tiene
 * citas», «Todavía no tiene huecos», «Usted no tiene…», «Currently…».
 */
const NO_ES_SUJETO = new Set([
  'ahora',
  'todavia',
  'aun',
  'actualmente',
  'tampoco',
  'lamentablemente',
  'desgraciadamente',
  'afortunadamente',
  'entonces',
  'pues',
  'ademas',
  'tambien',
  'por',
  'segun',
  'solo',
  'sola',
  'esta',
  'este',
  'ese',
  'esa',
  'eso',
  'esto',
  'aqui',
  'alli',
  'ahi',
  'asi',
  'claro',
  'bueno',
  'nada',
  'nadie',
  'ninguno',
  'ninguna',
  'usted',
  'ustedes',
  'vosotros',
  'vosotras',
  'nosotros',
  'nosotras',
  'pero',
  'currently',
  'now',
  'still',
  'unfortunately',
  'sadly',
  'actually',
  'so',
  'then',
  'also',
  'there',
  'here',
  'this',
  'that',
  'nobody',
  'you',
  'but',
]);

/** Lo que va tras «con» y no es un profesional: cómo se paga o un botón. */
const NO_ES_PROFESIONAL = new Set([
  'bizum',
  'visa',
  'mastercard',
  'paypal',
  'tarjeta',
  'efectivo',
  'card',
  'cash',
  'apple',
  'google',
  'pay',
  'cancelar',
  'cancel',
  'aceptar',
  'accept',
  'whatsapp',
  'email',
  'sms',
]);

/**
 * ¿Dice el trozo otro día, otra hora u otro profesional (y, con `todo`,
 * otro servicio u otro precio) que las tarjetas? Basta con que case uno de
 * los que dice: «del viernes a las 10 al jueves a las 11» vale con la
 * hora nueva. Un profesional que no sale en ninguna, no.
 */
function contradice(
  trozo: string,
  original: string | null,
  datos: DatosDeTarjeta[],
  c: Contexto,
  todo: boolean,
): boolean {
  const hoy = c.r.hoy;
  const fechas = datos.flatMap((x) => x.dias).filter(Boolean);
  const dias = diasDe(trozo);
  if (
    dias.length > 0 &&
    fechas.length > 0 &&
    !dias.some((d) => fechas.some((f) => mismoDiaQue(d, f, hoy)))
  ) {
    return true;
  }
  const suyas = datos.flatMap((x) => x.horas).filter(Boolean);
  const horas = horasDe(trozo);
  /* Un tramo («de 10:00 a 10:30») vale si empieza a la hora de la tarjeta. */
  const inicios = iniciosDeTramo(trozo);
  if (
    horas.length > 0 &&
    suyas.length > 0 &&
    ![...horas, ...inicios].some((h) => suyas.some((s) => mismaHora(h, s)))
  ) {
    return true;
  }
  const profesionales = datos.flatMap((x) => x.profesionales).filter(Boolean);
  if (original && profesionales.length > 0) {
    for (const m of original.matchAll(CON_ALGUIEN)) {
      const dicho = palabrasDeNombre(m[1]).filter(
        (p) => p.length > 1 && !NO_SON_NOMBRES.has(p),
      );
      if (dicho.length === 0 || dicho.some((p) => NO_ES_PROFESIONAL.has(p))) {
        continue;
      }
      if (c.clientes.some((x) => esEseNombre(dicho, x))) continue;
      if (!profesionales.some((x) => esEseNombre(dicho, x))) return true;
    }
  }
  if (!todo) return false;
  const servicios = new Set(
    datos
      .flatMap((x) => x.servicios)
      .flatMap((s) => serviciosEn(normalizarTexto(s))),
  );
  const dichos = serviciosEn(trozo);
  if (
    dichos.length > 0 &&
    servicios.size > 0 &&
    !dichos.some((s) => servicios.has(s))
  ) {
    return true;
  }
  const precios = datos.flatMap((x) => x.precios);
  const importes = importesEn(trozo);
  return (
    importes.length > 0 &&
    precios.length > 0 &&
    !importes.some((i) => precios.some((p) => Math.abs(i - p) < 0.005))
  );
}

/** Los trozos de una frase que dicen cosas distintas: «…; …», «…, pero …». */
const ENTRE_TROZOS =
  /;|\s[—–]\s|\b(?:pero|aunque|sin embargo|en cambio|but|however|although)\b/i;

function trozosDe(frase: string): string[] {
  return frase.split(ENTRE_TROZOS).filter((x) => x && /[\p{L}\p{N}]/u.test(x));
}

/** El trozo de la frase en el que va `indice` (relativo a la frase). */
function trozoEn(frase: string, indice: number): string {
  let desde = 0;
  for (const m of frase.matchAll(new RegExp(ENTRE_TROZOS.source, 'g'))) {
    const i = m.index ?? 0;
    if (i >= indice) return frase.slice(desde, i);
    desde = i + m[0].length;
  }
  return frase.slice(desde);
}

/* ── Lo que miró cada búsqueda de huecos (CA-01, RD-04) ────── */

const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Los días AAAA-MM-DD de desde a hasta (15 como mucho). */
function diasDelTramo(desde: string, hasta: string): string[] {
  if (!ES_FECHA.test(desde)) return [];
  const fin = ES_FECHA.test(hasta) ? hasta : desde;
  const dias: string[] = [];
  for (let i = 0; i < 15; i++) {
    const d = sumarDias(desde, i);
    if (d > fin) break;
    dias.push(d);
  }
  return dias;
}

/** Los días que la búsqueda dejó sin ningún hueco: los de antes del primero con hueco, o todos si no dio ninguno. */
function diasSinHueco(s: BusquedaDeHuecos): string[] {
  const todos = diasDelTramo(s.desde, s.hasta);
  const dia = s.dia;
  if (lista(s.huecos).length === 0 || !dia) return todos;
  return todos.filter((d) => d < dia);
}

const minutosDe = (hhmm: string | null | undefined): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec((hhmm ?? '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * El tramo de la mañana, la tarde o la noche que nombra: «por la mañana»,
 * «in the afternoon». Lo que es de ese tramo en España y en Colombia (las
 * 13:00 son mañana en uno y tarde en otro): un hueco fuera de él no
 * desmiente un «no hay nada por la mañana».
 */
function franjaDe(trozo: string): [number, number] | null {
  if (
    /\b(?:por|de|en)\s+la\s+manana\b|\bin\s+the\s+morning\b|\bthis\s+morning\b/.test(
      trozo,
    )
  )
    return [0, 12 * 60];
  if (
    /\b(?:por|de|en)\s+la\s+tarde\b|\bin\s+the\s+afternoon\b|\bthis\s+afternoon\b/.test(
      trozo,
    )
  )
    return [14 * 60, 18 * 60];
  if (
    /\b(?:por|de|en)\s+la\s+noche\b|\bin\s+the\s+evening\b|\bthis\s+evening\b|\btonight\b/.test(
      trozo,
    )
  )
    return [21 * 60, 24 * 60];
  return null;
}

/**
 * Hasta dónde o desde dónde niega: «hasta el jueves 24», «antes del
 * jueves (a las 10:00)», «until Thursday» (`dia` y su `hora`); «hasta las
 * 13:00», «before 1 pm» (`hasta`); «después de las 18:00», «a partir de
 * las 17:00», «after 6 pm» (`desde`). `resto` es el trozo sin ellos.
 */
interface Tope {
  dia: DiaNombrado | null;
  hora: string | null;
  hasta: string | null;
  desde: string | null;
  resto: string;
}

const HASTA_AHI = /\b(?:hasta|antes\s+del?|until|till|before)\s+/g;
const DESDE_AHI =
  /\b(?:despues\s+del?|a\s+partir\s+del?|after|later\s+than)\s+/g;
/** Una hora justo ahí: «las 13:00», «13:00», «1 pm», «at 10», «las 5». */
const HORA_AHI =
  /^\s*,?\s*(?:(?:a\s+)?(las)\s+|(at)\s+)?(\d{1,2})(?::(\d{2}))?(?:\s*(am|pm|a\.m\.|p\.m\.|h)\b)?(?!\s*(?:dias?|days?|semanas?|weeks?|horas?|hours?|min\w*|clientes?|citas?|huecos?|slots?)\b)/;

/** La hora HH:MM que lee HORA_AHI (null si no es una hora). Las de sin minutos ni am/pm antes de las 9, si `tarde`, son de la tarde («después de las 6»). */
function horaAhi(m: RegExpExecArray | null, tarde: boolean): string | null {
  if (!m) return null;
  const [, las, at, h, min, sufijo] = m;
  if (!las && !at && !min && !sufijo) return null;
  let hora = Number(h);
  const minutos = min ? Number(min) : 0;
  if (sufijo?.startsWith('p') && hora < 12) hora += 12;
  if (sufijo?.startsWith('a') && hora === 12) hora = 0;
  if (tarde && !min && !sufijo && hora < 9) hora += 12;
  if (hora > 23 || minutos > 59) return null;
  return `${dosCifras(hora)}:${dosCifras(minutos)}`;
}

function topeDe(trozo: string): Tope | null {
  let resto = trozo;
  const tapar = (i: number, j: number) => {
    resto = resto.slice(0, i) + ' '.repeat(j - i) + resto.slice(j);
  };
  let dia: DiaNombrado | null = null;
  let hora: string | null = null;
  let hasta: string | null = null;
  let desde: string | null = null;
  for (const m of trozo.matchAll(HASTA_AHI)) {
    if (dia || hasta) break;
    const tras = (m.index ?? 0) + m[0].length;
    const despues = trozo.slice(tras);
    /* El día: en las tres primeras palabras, con lo que lo precisa
       («el jueves 24 de diciembre», «Thursday the 24th»). */
    let fin = 0;
    let visto = '';
    const palabras = [...despues.matchAll(/\S+/g)].slice(0, 6);
    for (let k = 0; k < palabras.length; k++) {
      const aqui = (palabras[k].index ?? 0) + palabras[k][0].length;
      const ds = diasDe(despues.slice(0, aqui));
      if (ds.length > 1) break;
      if (ds.length === 0) {
        if (k >= 2) break;
        continue;
      }
      const este = JSON.stringify(ds[0]);
      if (este !== visto) {
        visto = este;
        dia = ds[0];
        fin = aqui;
      }
    }
    const suHora = HORA_AHI.exec(despues.slice(fin));
    const leida = horaAhi(suHora, false);
    if (leida && suHora) {
      if (dia) hora = leida;
      else hasta = leida;
      fin += suHora[0].length;
    }
    if (dia || hasta) tapar(m.index ?? 0, tras + fin);
  }
  for (const m of trozo.matchAll(DESDE_AHI)) {
    const tras = (m.index ?? 0) + m[0].length;
    const suHora = HORA_AHI.exec(trozo.slice(tras));
    const leida = horaAhi(suHora, true);
    if (!leida || !suHora) continue;
    desde = leida;
    tapar(m.index ?? 0, tras + suHora[0].length);
    break;
  }
  if (!dia && !hasta && !desde) return null;
  return { dia, hora, hasta, desde, resto };
}

/**
 * Los profesionales de los que niega el hueco, en las palabras de su
 * nombre: «con Lucía», «with Lucía», «Iván no tiene huecos», «Iván isn't
 * available». No los clientes del turno ni «con Bizum».
 */
const SUJETO_SIN_HUECO = new RegExp(
  String.raw`(?:^|[\s(¿¡"«,;:])(${NOMBRE_PROPIO})\s+(?:(?:ya|tampoco|todavía|todavia|aún|aun|still)\s+)?(?:(?:no|tampoco)\s+(?:tiene|le\s+queda|le\s+quedan)|has\s+no|has\s+nothing|doesn['’]?t\s+have|does\s+not\s+have|isn['’]?t\s+(?:available|free)|is\s+not\s+(?:available|free))\b`,
  'gu',
);

function profesionalesNegados(
  original: string | null,
  c: Contexto,
): string[][] {
  if (!original) return [];
  const nombres: string[][] = [];
  for (const re of [CON_ALGUIEN, SUJETO_SIN_HUECO]) {
    for (const m of original.matchAll(re)) {
      const dicho = palabrasDeNombre(m[1]).filter(
        (p) => p.length > 1 && !NO_SON_NOMBRES.has(p) && !NO_ES_SUJETO.has(p),
      );
      if (dicho.length === 0 || dicho.some((p) => NO_ES_PROFESIONAL.has(p))) {
        continue;
      }
      if (c.clientes.some((x) => esEseNombre(dicho, x))) continue;
      nombres.push(dicho);
    }
  }
  return nombres;
}

/** Dónde se parte una frase en trozos («;», « — », «pero»), y sus piezas (y las del original). */
interface CortesDeLaFrase {
  /** inicio y fin de cada separador */
  separadores: Array<[number, number]>;
  piezas: string[];
  suyasPiezas: string[];
}

function cortesDeLaFrase(
  frase: string,
  original: string | null,
): CortesDeLaFrase {
  return {
    separadores: [...frase.matchAll(new RegExp(ENTRE_TROZOS.source, 'gi'))].map(
      (m): [number, number] => [m.index ?? 0, (m.index ?? 0) + m[0].length],
    ),
    piezas: frase.split(ENTRE_TROZOS),
    suyasPiezas: original?.split(ENTRE_TROZOS) ?? [],
  };
}

/**
 * Lo ya mirado en esta revisión: los cortes de cada frase y lo que
 * respondió huecosSinCubrir con cada parte. Una frase de 4.000 caracteres
 * con cientos de «no hay huecos» se lee una vez, no una por cada uno.
 */
interface MiradoDeLosHuecos {
  cortes: Map<string, CortesDeLaFrase>;
  motivos: Map<string, Motivo | null>;
}
const MIRADOS = new WeakMap<Contexto, MiradoDeLosHuecos>();

/**
 * La parte de la frase en la que va lo hallado: su trozo («…; …», «…,
 * pero …») y, dentro, lo que va entre comas; si esa parte no dice día,
 * hora ni franja, también la de antes («…a las 12:30 con Lucía, no tengo
 * hueco»). Lo que va tras dos puntos después de lo hallado es otra cosa
 * («no hay nada el jueves: el primero es el viernes a las 9:00»). Con su
 * original, si se parten igual.
 */
function parteDeLoNegado(
  frase: string,
  original: string | null,
  indice: number,
  /** los cortes de la frase, si ya se sacaron (cortesDeLaFrase) */
  cortes: CortesDeLaFrase = cortesDeLaFrase(frase, original),
): { trozo: string; original: string | null } {
  /* El trozo. */
  let desde = 0;
  let j = 0;
  for (const [i, fin] of cortes.separadores) {
    if (i >= indice) break;
    desde = fin;
    j++;
  }
  const { piezas, suyasPiezas } = cortes;
  let trozo = piezas[j] ?? frase.slice(desde);
  let suyo =
    suyasPiezas.length === piezas.length ? (suyasPiezas[j] ?? null) : original;
  const enElTrozo = indice - desde;
  /* Hasta los dos puntos que van después de lo hallado. */
  const DOS_PUNTOS = /:(?!\d)/g;
  const corte = [...trozo.matchAll(DOS_PUNTOS)].findIndex(
    (m) => (m.index ?? 0) >= enElTrozo,
  );
  if (corte >= 0) {
    const antes = trozo.split(DOS_PUNTOS);
    const suyasAntes = suyo?.split(DOS_PUNTOS) ?? [];
    trozo = antes.slice(0, corte + 1).join(':');
    if (suyo && suyasAntes.length === antes.length) {
      suyo = suyasAntes.slice(0, corte + 1).join(':');
    }
  }
  /* Lo que va entre comas, dentro del trozo. */
  const COMA = /,(?!\d)/;
  const partes = trozo.split(COMA);
  const suyas = suyo?.split(COMA) ?? [];
  const casan = suyas.length === partes.length;
  let k = 0;
  let fin = 0;
  for (; k < partes.length - 1; k++) {
    fin += partes[k].length + 1;
    if (fin > enElTrozo) break;
  }
  const dice = (x: string) =>
    diasDe(x).length > 0 || horasDe(x).length > 0 || franjaDe(x) !== null;
  if (k > 0 && !dice(partes[k] ?? '')) {
    return {
      trozo: `${partes[k - 1]},${partes[k]}`,
      original: casan ? `${suyas[k - 1]},${suyas[k]}` : suyo,
    };
  }
  return {
    trozo: partes[k] ?? trozo,
    original: casan ? (suyas[k] ?? suyo) : suyo,
  };
}

/**
 * ¿Cubre la búsqueda lo que se niega (CA-01)? El día (los que no dieron
 * ningún hueco, o el de los huecos), la hora (con hora_preferida cerca:
 * los huecos van de la más cercana; sin ella van repartidos y no se
 * puede negar una hora) y el profesional (con él, o con cualquiera si a
 * esa hora no salió nadie).
 */
function cubreLoNegado(
  s: BusquedaDeHuecos,
  dias: DiaNombrado[],
  horas: string[],
  franja: [number, number] | null,
  profesionales: string[][],
  hoy: string,
  mas = false,
  rango: [number, number] | null = null,
): boolean {
  const vacios = diasSinHueco(s);
  const huecos = lista(s.huecos);
  const cerrados = lista(s.cerrados);
  const delDia = (fecha: string) =>
    vacios.includes(fecha) || cerrados.includes(fecha);
  /* Los días de los que habla: los que nombra o, si no, el de la búsqueda. */
  const mirados = diasDelTramo(s.desde, s.hasta);
  const nombrados =
    dias.length > 0
      ? dias.map((d) => mirados.find((x) => mismoDiaQue(d, x, hoy)) ?? null)
      : [];
  /* «El viernes 25 no hay huecos»: la sede cierra ese día, o el día
     pedido sin hueco lo dijo la herramienta buscando el día entero («El
     2026-12-25 no queda hueco»). Si buscó en una franja («… no queda hueco
     por la tarde»), el día entero no (R5F-05); una hora o una franja de lo
     dicho, tampoco (FL-05). */
  const todoElDiaSinHueco =
    nombrados.length > 0 &&
    (nombrados.every((f) => !!f && cerrados.includes(f)) ||
      (horas.length === 0 &&
        franja === null &&
        rango === null &&
        !mas &&
        !normalizarTexto(s.franja ?? '') &&
        nombrados.every(
          (f) => !!f && f === s.diaPedidoSinHueco && vacios.includes(f),
        )));
  /* Buscó solo en una franja («por la tarde»): lo de fuera no lo miró,
     ni siquiera en los días sin ningún hueco. */
  const ventana = todoElDiaSinHueco ? null : ventanaDeLaBusqueda(s);
  if (ventana) {
    const dentro = (m: number | null) =>
      m !== null && m >= ventana[0] && m < ventana[1];
    const desdeNegado = Math.max(franja?.[0] ?? -1, rango?.[0] ?? -1);
    const hastaNegado = Math.min(franja?.[1] ?? 24 * 60, rango?.[1] ?? 24 * 60);
    const enLaVentana =
      horas.length > 0
        ? horas.every((h) => dentro(minutosDe(h)))
        : desdeNegado >= ventana[0] && hastaNegado <= ventana[1];
    if (!enLaVentana) return false;
  }
  const fechas: string[] = [];
  if (dias.length > 0) {
    for (const f of nombrados) {
      if (!f) return false;
      fechas.push(f);
    }
  } else {
    fechas.push(s.dia ?? s.desde);
  }
  const conEse = (p: string[]) =>
    !s.profesional ? null : esEseNombre(p, s.profesional);
  if (profesionales.some((p) => conEse(p) === false)) return false;
  return fechas.every((f) => {
    /* Un día sin ningún hueco: vale para toda hora. */
    if (delDia(f)) return true;
    if (f !== s.dia) return false;
    /* Si salieron todos los de ese día, lo que niega vale si no está entre
       ellos (a esa hora, en ese tramo, con ese profesional). */
    if (s.completa) {
      const [desde, hasta] = [
        Math.max(franja?.[0] ?? -1, rango?.[0] ?? -1),
        Math.min(franja?.[1] ?? 24 * 60, rango?.[1] ?? 24 * 60),
      ];
      return (
        mas ||
        !huecos.some((x) => {
          const m = minutosDe(x.hora);
          return (
            (horas.length === 0 || horas.some((h) => mismaHora(h, x.hora))) &&
            (m === null || (m >= desde && m < hasta)) &&
            (profesionales.length === 0 ||
              profesionales.some(
                (p) => !!x.profesional && esEseNombre(p, x.profesional),
              ))
          );
        })
      );
    }
    /* «No hay más huecos el jueves»: más que los que salieron (con ese
       profesional, si lo nombra; con cualquiera no se sabe). */
    if (
      horas.length === 0 &&
      mas &&
      profesionales.every((p) => conEse(p) === true)
    ) {
      return true;
    }
    if (horas.length === 0 && franja === null && rango === null) {
      /* «No hay huecos el viernes» con huecos ese día. Con cualquiera,
         «Iván no tiene huecos» no se sabe (una opción por hora). */
      return false;
    }
    if (horas.length === 0) {
      /* «Por la mañana», «hasta las 13:00», «después de las 18:00»: que no
         saliera ninguno en ese tramo y, si se sabe que quedaron más ese
         día, que la forma de elegirlos deje saber que ahí no hay (RF-05). */
      const [desde, hasta] = [
        Math.max(franja?.[0] ?? -1, rango?.[0] ?? -1),
        Math.min(franja?.[1] ?? 24 * 60, rango?.[1] ?? 24 * 60),
      ];
      const enElTramo = huecos.some((x) => {
        const m = minutosDe(x.hora);
        return m !== null && m >= desde && m < hasta;
      });
      if (enElTramo) return false;
      return typeof s.masEseDia !== 'number' || tramoSinHuecos(s, desde, hasta);
    }
    const pedida = minutosDe(s.horaPreferida);
    const suyas = huecos
      .map((x) => minutosDe(x.hora))
      .filter((m): m is number => m !== null);
    return horas.every((h) => {
      if (huecos.some((x) => mismaHora(h, x.hora))) return false;
      const m = minutosDe(h);
      if (m === null || suyas.length === 0) return false;
      if (pedida === null) {
        /* Repartidos: solo lo que deja saber cómo se eligen. */
        return [m, (m + 12 * 60) % (24 * 60)].some((x) =>
          tramoSinHuecos(s, x, x + 1),
        );
      }
      const cerca = [m, (m + 12 * 60) % (24 * 60)].some(
        (x) =>
          Math.abs(x - pedida) <= 15 ||
          (x >= Math.min(...suyas) && x <= Math.max(...suyas)),
      );
      return cerca;
    });
  });
}

/** La ventana (en minutos, [desde, hasta)) de la franja con la que buscó, si buscó con una. */
function ventanaDeLaBusqueda(s: BusquedaDeHuecos): [number, number] | null {
  const v = ventanaDeFranja(normalizarTexto(s.franja ?? '').trim());
  return v ? [v.desde, v.hasta + 1] : null;
}

/**
 * ¿Deja saber la búsqueda que de `desde` a `hasta` (minutos, sin incluir
 * `hasta`) no hay ningún hueco libre, aunque quedaran más sin enseñar?
 * Lo dice cómo se eligen (elegirHuecos, en logica/huecos.ts):
 *  · cerca de una hora (hora_preferida): salen los más cercanos, así que
 *    no hay ninguno libre más cerca que el más lejano que salió;
 *  · repartidos: el primero libre siempre sale; entre dos que salen (A y
 *    B) no hay ninguno desde A + 90 min; y tras el último, desde él + 90,
 *    si no se cortó en el máximo (alguno sale a menos de 90 del de antes).
 */
function tramoSinHuecos(
  s: BusquedaDeHuecos,
  desde: number,
  hasta: number,
): boolean {
  const ms = lista(s.huecos)
    .map((x) => minutosDe(x.hora))
    .filter((m): m is number => m !== null)
    .sort((a, b) => a - b);
  if (ms.length === 0) return false;
  if (ms.some((m) => m >= desde && m < hasta)) return false;
  const pedida = minutosDe(s.horaPreferida);
  if (pedida !== null) {
    const lejos = Math.max(...ms.map((m) => Math.abs(m - pedida)));
    return desde > pedida - lejos && hasta <= pedida + lejos;
  }
  if (hasta <= ms[0]) return true;
  for (let i = 0; i + 1 < ms.length; i++) {
    if (desde >= ms[i] + 90 && hasta <= ms[i + 1]) return true;
  }
  const sinCortar = ms.some((m, i) => i > 0 && m - ms[i - 1] < 90);
  return sinCortar && desde >= ms[ms.length - 1] + 90;
}

/**
 * «No hay nada hasta el jueves 24», «antes del jueves (a las 10:00)»,
 * «until Thursday»: lo cubren las búsquedas que miraron todos los días de
 * antes (desde el que nombra o el primero que miraron) sin dar ningún
 * hueco y, con hora, las que ese día no dieron ninguno antes.
 */
function topeCubierto(
  suyas: BusquedaDeHuecos[],
  dia: DiaNombrado,
  hora: string | null,
  dias: DiaNombrado[],
  profesionales: string[][],
  hoy: string,
): boolean {
  const valen = suyas.filter(
    (s) =>
      !s.profesional ||
      profesionales.every((p) => esEseNombre(p, s.profesional ?? '')),
  );
  const mirados = [
    ...new Set(valen.flatMap((s) => diasDelTramo(s.desde, s.hasta))),
  ].sort();
  const ultimo = mirados[mirados.length - 1];
  if (!ultimo) return false;
  const candidatos = [...mirados, sumarDias(ultimo, 1)];
  const enFecha = (d: DiaNombrado) =>
    candidatos.find((f) => mismoDiaQue(d, f, hoy)) ?? null;
  /* «Hasta el martes» dicho un martes es el de la semana que viene. */
  const soloSemana =
    dia.diaSemana !== undefined &&
    dia.diaMes === undefined &&
    dia.desplazamiento === undefined;
  const tope =
    candidatos.find(
      (f) => (!soloSemana || f > hoy) && mismoDiaQue(dia, f, hoy),
    ) ?? null;
  if (!tope) return false;
  const vacios = new Set(valen.flatMap((s) => diasSinHueco(s)));
  const nombrados = dias
    .map(enFecha)
    .filter((f): f is string => !!f)
    .sort();
  for (let f = nombrados[0] ?? mirados[0]; f < tope; f = sumarDias(f, 1)) {
    if (!vacios.has(f)) return false;
  }
  if (!hora || vacios.has(tope)) return true;
  const antes = minutosDe(hora);
  const eseDia = valen.filter((s) => s.dia === tope);
  return (
    antes !== null &&
    eseDia.length > 0 &&
    eseDia.every(
      (s) =>
        !lista(s.huecos).some((x) => {
          const m = minutosDe(x.hora);
          return m !== null && m < antes;
        }),
    )
  );
}

/** «No hay más huecos», «ningún otro», «nothing else»: más que los que salieron. */
const MAS_DE_LO_QUE_SALE =
  /\b(?:mas|otro|otra|otros|otras|aparte|more|other|others|else|another)\b/;

/**
 * Lo que respalda un «no hay hueco» con lo que miró cada búsqueda
 * (CA-01, RD-04). Sin la lista (r.busquedas), vale como antes: cualquier
 * búsqueda que salió bien. Si no nombra día, hora, franja ni profesional,
 * también.
 */
function huecosSinCubrir(
  h: Hallada,
  c: Contexto,
  original: string | null,
  frase: string,
): Motivo | null {
  const busquedas = c.r.busquedas;
  if (!busquedas) return null;
  let mirado = MIRADOS.get(c);
  if (!mirado) {
    mirado = { cortes: new Map(), motivos: new Map() };
    MIRADOS.set(c, mirado);
  }
  const deLaFrase = `${original ?? ''}\u0000${frase}`;
  let cortes = mirado.cortes.get(deLaFrase);
  if (!cortes) {
    cortes = cortesDeLaFrase(frase, original);
    mirado.cortes.set(deLaFrase, cortes);
  }
  const parte = parteDeLoNegado(
    frase,
    original,
    h.indice - fraseInicio(c, h),
    cortes,
  );
  /* Lo demás depende de la clase, de esa parte y de la frase: lo mismo
     ya mirado da lo mismo (una copia, que el motivo va al hallazgo). */
  const clave = `${h.clase}\u0000${parte.trozo}\u0000${parte.original ?? ''}\u0000${deLaFrase}`;
  if (mirado.motivos.has(clave)) {
    const visto = mirado.motivos.get(clave) ?? null;
    return visto ? { ...visto } : null;
  }
  const motivo = motivoSinCubrir(h, c, original, frase, parte, busquedas);
  mirado.motivos.set(clave, motivo ? { ...motivo } : null);
  return motivo;
}

/** huecosSinCubrir, con la parte de lo negado ya sacada. */
function motivoSinCubrir(
  h: Hallada,
  c: Contexto,
  original: string | null,
  frase: string,
  parte: { trozo: string; original: string | null },
  busquedas: NonNullable<RespaldoNegocio['busquedas']>,
): Motivo | null {
  /* «Hasta el jueves», «antes de las 13:00»: el tope no es un día ni una
     hora de los que niega. */
  const tope = topeDe(parte.trozo);
  const trozo = tope?.resto ?? parte.trozo;
  const dias = diasDe(trozo);
  /* «La de las 10:30 ya la han cogido»: esa hora es la que dice ocupada
     (horasDe no lee las de «de las») (R4F-06). */
  const horas = [
    ...horasDe(trozo),
    ...(h.clase === 'ocupada'
      ? [...trozo.matchAll(LA_DE_LAS)].map(
          (m) => `${dosCifras(Number(m[1]))}:${m[2] ?? '00'}`,
        )
      : []),
  ];
  const franja = franjaDe(trozo);
  const profesionales = [
    ...profesionalesNegados(parte.original, c),
    ...(h.clase === 'ocupada' ? profesionalesOcupados(parte.original, c) : []),
  ];
  const suyas = lista(busquedas).filter((s) => !!s);
  /* «Mañana a las 10:30 está ocupado» con las 10:30 libres en una búsqueda
     de ese día (con ese profesional, si lo nombra): RF-05. */
  if (h.clase === 'ocupada') {
    for (const s of suyas) {
      const libre = horaQueSalioLibre(s, dias, horas, profesionales, c.r.hoy);
      if (libre) {
        return {
          por: 'hora',
          nota: `las ${libre} salieron libres en la búsqueda de este turno`,
        };
      }
    }
  }
  if (
    dias.length === 0 &&
    horas.length === 0 &&
    franja === null &&
    profesionales.length === 0 &&
    !tope?.dia
  ) {
    return null;
  }
  const mas = MAS_DE_LO_QUE_SALE.test(parte.trozo);
  /* «Después de las 18:00» no es a las 18:00; «hasta las 13:00» tampoco. */
  const despues = minutosDe(tope?.desde);
  const rango: [number, number] | null =
    tope && !tope.dia && (tope.hasta || tope.desde)
      ? [despues === null ? -1 : despues + 1, minutosDe(tope.hasta) ?? 24 * 60]
      : null;
  /* Cada día una vez: un texto largo que repite «mañana» no repite las
     búsquedas, que dan lo mismo para el mismo día. */
  const diasUnicos = [
    ...new Map(
      dias.map((d) => [
        `${d.desplazamiento}|${d.diaSemana}|${d.diaMes}|${d.mes}`,
        d,
      ]),
    ).values(),
  ];
  const cubiertoCon = (bs: BusquedaDeHuecos[]) => {
    const cubre = (ds: DiaNombrado[]) =>
      bs.some((s) =>
        cubreLoNegado(s, ds, horas, franja, profesionales, c.r.hoy, mas, rango),
      );
    /* Cada día que nombra, con la búsqueda que lo miró («hoy y mañana no
       hay nada» con una búsqueda de hoy y otra de mañana). */
    const susDias =
      diasUnicos.length > 0
        ? diasUnicos.every((d) => cubre([d]))
        : tope?.dia
          ? true
          : cubre([]);
    const hastaEseDia =
      !tope?.dia ||
      topeCubierto(bs, tope.dia, tope.hora, dias, profesionales, c.r.hoy);
    return susDias && hastaEseDia;
  };
  /* «Mañana no hay ningún hueco», «no hay hueco con nadie», «There are no
     slots at all»: sin nombrar a nadie, niega todo el día (o una franja)
     con todos. No lo cubre una búsqueda con un solo profesional, salvo que
     el texto hable de él: que lo nombre o que lo diga de alguien («no
     tiene», «con ella») (RF-05). Una hora, o «a otra hora» tras dar las
     suyas, es de lo que se buscó. */
  /* De alguien, en toda la frase: «Mañana está completa, no le queda
     ningún hueco», «She's fully booked tomorrow», «Ella mañana está
     completa»; «está completa» tras buscar solo con profesionales mujeres
     (R4F-04). */
  const conProfesional = suyas.filter((s) => !!s.profesional);
  const deEllas =
    conProfesional.length > 0 &&
    conProfesional.every(
      (s) => esNombreDeMujerNegocio(s.profesional ?? null) === true,
    );
  const deTodos =
    h.clase === 'huecos' &&
    profesionales.length === 0 &&
    horas.length === 0 &&
    !mas &&
    /* «nadie», «ninguna profesional», «nobody»: de todos (R4F-06). */
    (DE_NADIE.test(frase) ||
      (!LO_DICE_DE_ALGUIEN.test(frase) &&
        !(deEllas && COMPLETA_EN_FEMENINO.test(frase)) &&
        !CON_EL_O_ELLA.test(original ?? parte.original ?? parte.trozo)));
  const valen = deTodos
    ? suyas.filter(
        (s) => !s.profesional || nombraAlProfesional(c.texto, s.profesional),
      )
    : suyas;
  if (cubiertoCon(valen)) return null;
  if (valen.length < suyas.length && cubiertoCon(suyas)) {
    const con = suyas.find((s) => !!s.profesional && !valen.includes(s));
    return {
      por: 'con_uno',
      ...(con?.profesional
        ? { nota: `solo has buscado con ${nombreParaLaNota(con.profesional)}` }
        : {}),
    };
  }
  /* Con un profesional al que no se buscó, en un día que sí se miró: RD-04. */
  const conEl = profesionales.some((p) =>
    suyas.some((s) => !!s.profesional && esEseNombre(p, s.profesional)),
  );
  const eseDia = suyas.some(
    (s) =>
      dias.length === 0 ||
      dias.every((d) =>
        [s.dia, ...diasSinHueco(s)].some(
          (f) => !!f && mismoDiaQue(d, f, c.r.hoy),
        ),
      ),
  );
  return profesionales.length > 0 && !conEl && eseDia
    ? { por: 'profesional' }
    : { por: 'hora' };
}

/**
 * Lo dice de alguien, no de todos: «no tiene», «no le queda», «lo tiene
 * todo completo», «tiene la agenda llena», «ella», «she has no», «she's
 * fully booked», «her calendar is full» (R4F-04).
 */
const LO_DICE_DE_ALGUIEN =
  /\b(?:no|tampoco)\s+(?:tiene|tienen|(?:le|les)\s+(?:queda|quedan))\b|\blo\s+tiene\s+(?:ya\s+)?(?:todo\s+)?(?:complet[ao]|llen[ao]|ocupad[ao]|cogid[ao]|pillad[ao])\b|\btiene\s+(?:ya\s+)?(?:la\s+agenda|el\s+dia|la\s+tarde|la\s+manana|todo)\s+(?:complet[ao]|llen[ao]|ocupad[ao]|cogid[ao]|pillad[ao])\b|\bella\b|\b(?:she|he)\s+(?:has\s+no|has\s+nothing|doesnt\s+have|does\s+not\s+have|isnt|is\s+not)\b|\b(?:shes|hes|she\s+is|he\s+is|she\s+was|he\s+was)\s+(?:already\s+|completely\s+|totally\s+|all\s+)?(?:fully\s+booked|booked\s+up|booked\s+solid|completely\s+booked|full|busy)\b|\b(?:her|his)\s+(?:calendar|schedule|diary|agenda|day|book)s?\s+(?:is\s+|was\s+)?(?:already\s+|completely\s+|totally\s+)?(?:full|fully\s+booked|booked\s+up|booked\s+solid)\b/;
/** De todos: «nadie», «ninguna profesional», «nobody», «no one». */
const DE_NADIE =
  /\bnadie\b|\bningun[ao]?\s+(?:profesional|peluquer[ao]|estilista|emplead[ao]|trabajador[ao]?)(?:es|s)?\b|\b(?:nobody|nobodys|no one|noone)\b/;
/**
 * «Mañana está completa» (en femenino, sin «la agenda», «la tarde»… de
 * sujeto): de una profesional, si solo se buscó con profesionales mujeres.
 */
const COMPLETA_EN_FEMENINO =
  /(?<!\b(?:la|esa|esta|toda\s+la|su|tu)\s+(?:agenda|tarde|manana|noche|semana|franja|sede|peluqueria|ficha|lista|hora|clinica|tienda)\s+(?:ya\s+)?)\b(?:esta|queda)\s+(?:ya\s+)?(?:completa|llena|ocupada|completita)\b/;
/** «con ella», «con él», «with her»: de quien se hablaba. */
const CON_EL_O_ELLA =
  /\bcon\s+(?:ella|él|ellas|ellos)\b|\bwith\s+(?:her|him|them)\b/i;

/** «Lucía ya está ocupada», «Lucía is busy»: quién está ocupado. */
const SUJETO_OCUPADO = new RegExp(
  String.raw`(?:^|[\s(¿¡"«,;:])(${NOMBRE_PROPIO})\s+(?:(?:ya|también|tambien)\s+)?(?:está|esta|están|estan|is|was)\s+(?:(?:ya|already)\s+)?(?:ocupad[oa]s?|cogid[oa]s?|pillad[oa]s?|reservad[oa]s?|busy|booked|taken)\b`,
  'gu',
);

function profesionalesOcupados(
  original: string | null,
  c: Contexto,
): string[][] {
  if (!original) return [];
  const nombres: string[][] = [];
  for (const m of original.matchAll(SUJETO_OCUPADO)) {
    const dicho = palabrasDeNombre(m[1]).filter(
      (p) => p.length > 1 && !NO_SON_NOMBRES.has(p) && !NO_ES_SUJETO.has(p),
    );
    if (dicho.length === 0) continue;
    if (c.clientes.some((x) => esEseNombre(dicho, x))) continue;
    nombres.push(dicho);
  }
  return nombres;
}

/**
 * La hora que dice ocupada y salió libre en esa búsqueda, ese día (el
 * que nombra o el de la búsqueda) y con ese profesional, si lo nombra.
 */
function horaQueSalioLibre(
  s: BusquedaDeHuecos,
  dias: DiaNombrado[],
  horas: string[],
  profesionales: string[][],
  hoy: string,
): string | null {
  const dia = s.dia;
  if (!dia || horas.length === 0) return null;
  if (!dias.every((d) => mismoDiaQue(d, dia, hoy))) return null;
  const libre = lista(s.huecos).find(
    (x) =>
      horas.some((h) => mismaHora(h, x.hora)) &&
      (profesionales.length === 0 ||
        profesionales.some(
          (p) => !!x.profesional && esEseNombre(p, x.profesional),
        )),
  );
  return libre?.hora ?? null;
}

/**
 * «Solo hay disponibilidad con Paula», «solo Paula tiene huecos», «only
 * Paula is available» (RD-04): dice que los demás no tienen hueco. El
 * grupo 1 es con quién sí. No «solo queda un hueco con Paula» (cuántos
 * tiene ella) ni «solo tengo hueco a las 9:00 con Paula» (qué hora).
 */
const SOLO_CON_UNO = [
  String.raw`(?<![\p{L}\p{N}])(?:[Ss][oó]lo|[Úú]nicamente|[Uu]nicamente)\s+(?:(?:me|nos|te|le)\s+)?(?:hay|tengo|tenemos|queda|quedan|veo|encuentro|sale|salen)\s+(?:(?:el|la|los|las)\s+)?(?:disponibilidad|huecos?|horas?(?:\s+libres?)?|sitio|opciones?|plazas?)\b(?:(?!\b[Ll]as?\s+\d|\d{1,2}\s*(?:am|pm|h)\b)[^.!?;:]){0,40}?\bcon\s+(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  String.raw`(?<![\p{L}\p{N}])(?:[Ss][oó]lo|[Úú]nicamente|[Uu]nicamente)\s+(?:con\s+)?(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})\s+(?:tiene|hay|queda)\s+(?:(?:algún|algun|un|una)\s+)?(?:disponibilidad|huecos?|horas?\s+libres?|sitio|hueco)\b`,
  String.raw`(${NOMBRE_PROPIO})\s+es\s+(?:la|el)\s+[úu]nic[oa]\s+(?:con\s+(?:disponibilidad|huecos?|hueco)|disponible|libre)\b`,
  String.raw`\b[Oo]nly\s+(${NOMBRE_PROPIO})\s+(?:is|was)\s+(?:available|free)\b`,
  String.raw`\b[Oo]nly\s+(${NOMBRE_PROPIO})\s+has\s+(?:(?:any|a|an)\s+)?(?:availability|(?:free\s+|open\s+|available\s+)?(?:slots?|openings?|times?|spots?))\b`,
  String.raw`\b(?:availability|slots?|openings?)\s+(?:is|are)\s+only\s+with\s+(${NOMBRE_PROPIO})`,
  String.raw`\bonly\s+(?:have|has|got|see|found)\s+(?:any\s+)?(?:availability|(?:free\s+|open\s+)?(?:slots?|openings?|times?))\s+with\s+(${NOMBRE_PROPIO})`,
  String.raw`(${NOMBRE_PROPIO})\s+is\s+the\s+only\s+one\s+(?:available|free|(?:with|who\s+has|that\s+has)\s+(?:(?:any|a|an)\s+)?(?:free\s+|open\s+|available\s+)?(?:availability|slots?|openings?|times?|spots?))\b`,
  /* RF-07: «solo está libre Paula», «solo Paula está libre», «solo puede (atenderla) Paula» */
  String.raw`(?<![\p{L}\p{N}])(?:[Ss][oó]lo|[Úú]nicamente|[Uu]nicamente)\s+(?:est[áa]|queda|sale)\s+(?:libre|disponible)\s+(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  String.raw`(?<![\p{L}\p{N}])(?:[Ss][oó]lo|[Úú]nicamente|[Uu]nicamente)\s+(${NOMBRE_PROPIO})\s+(?:est[áa]\s+(?:libre|disponible)|puede\s+atender\w*|podr[íi]a\s+atender\w*)`,
  String.raw`(?<![\p{L}\p{N}])(?:[Ss][oó]lo|[Úú]nicamente|[Uu]nicamente)\s+(?:puede|podr[íi]a)\s+(?:atender(?:la|le|lo|las|los)?\s+|cogerl[ao]\s+|hac[ée]rsel[ao]\s+)?(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  /* «la única con huecos (mañana por la mañana) es Paula» */
  String.raw`\b(?:[Ll]a|[Ee]l)\s+[úu]nic[oa]\s+(?:con\s+(?:disponibilidad|huecos?|sitio)|disponible|libre|que\s+(?:tiene|le\s+queda|queda)\s+(?:algún\s+|algun\s+)?(?:huecos?|disponibilidad|sitio))\b(?:[^.!?;:]|(?<=\d):(?=\d)){0,40}?\bes\s+(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  /* «nadie más que Paula», «nadie salvo Paula», «nobody but Paula» */
  String.raw`\b[Nn]adie\s+(?:m[áa]s\s+)?(?:que|salvo|excepto|menos|aparte\s+de)\s+(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  String.raw`\b(?:[Nn]obody|[Nn]o\s+one)\s+(?:else\s+)?(?:but|except|other\s+than|apart\s+from)\s+(${NOMBRE_PROPIO})`,
  /* R4F-14: «solo puede ser con Paula», «solo (te) tengo a Paula», «solo
     queda Paula», «only Paula can take her» */
  String.raw`(?<![\p{L}\p{N}])(?:[Ss][oó]lo|[Úú]nicamente|[Uu]nicamente)\s+(?:puede|podr[íi]a)\s+ser\s+con\s+(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  String.raw`(?<![\p{L}\p{N}])(?:[Ss][oó]lo|[Úú]nicamente|[Uu]nicamente)\s+(?:(?:te|le|os|les)\s+)?(?:tengo|tenemos)\s+(?:libre\s+|disponible\s+)?a\s+(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  String.raw`(?<![\p{L}\p{N}])(?:[Ss][oó]lo|[Úú]nicamente|[Uu]nicamente)\s+(?:(?:me|nos|te|le)\s+)?queda(?:\s+(?:libre|disponible))?\s+(?:(?:el|la)\s+)?(${NOMBRE_PROPIO})`,
  String.raw`\b[Oo]nly\s+(${NOMBRE_PROPIO})\s+(?:can|could)\s+(?:take|see|fit|attend|squeeze)\s+(?:her|him|them|you|it|in)\b`,
].map((x) => new RegExp(x, 'gu'));

/** La frase habla de huecos o de una hora (no de quién hace un servicio). */
const DE_HUECO_U_HORA =
  /hueco|disponib|libre|sitio|\d{1,2}:\d{2}|\ba\s+las\s+\d|slot|available|free|opening|\bat\s+\d/i;

/**
 * Las frases que dicen que solo un profesional tiene hueco, con quién
 * (RD-04). Solo con r.busquedas: sin ella, como antes, no se miran.
 */
function soloConUnProfesional(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  if (!c.r.busquedas || !originales) return [];
  const halladas: Hallada[] = [];
  for (let k = 0; k < frases.length; k++) {
    const original = originales[k]?.texto ?? '';
    if (original.trimEnd().endsWith('?')) continue;
    if (SI_O_CUANDO.test(frases[k].texto)) continue;
    if (!DE_HUECO_U_HORA.test(original)) continue;
    for (const re of SOLO_CON_UNO) {
      const m = [...original.matchAll(re)][0];
      if (!m) continue;
      const dicho = palabrasDeNombre(m[1]).filter(
        (p) => p.length > 1 && !NO_SON_NOMBRES.has(p),
      );
      if (dicho.length === 0 || c.clientes.some((x) => esEseNombre(dicho, x))) {
        continue;
      }
      halladas.push({
        indice: frases[k].inicio,
        fin: frases[k].fin,
        frase: k,
        clase: 'huecos',
        accion: null,
        texto: frases[k].texto,
        negada: true,
        hecho: false,
        motivo: { por: 'profesional' },
        solo: dicho,
      });
      break;
    }
  }
  return halladas;
}

/**
 * «Solo hay hueco con Paula» vale si una búsqueda con cualquiera sacó
 * todos los de ese día y, ahí, todos son con ella; o si se buscó con cada
 * uno de los demás profesionales del servicio (la búsqueda dice quiénes
 * son) y ninguno tiene hueco ahí. Una búsqueda con un solo compañero no
 * basta: a otro no se le buscó (RF-07).
 */
function soloConUnoCubierto(h: Hallada, c: Contexto, frase: string): boolean {
  const solo = h.solo ?? [];
  const trozo = trozoEn(frase, h.indice - fraseInicio(c, h));
  const dias = diasDe(trozo);
  const horas = horasDe(trozo);
  const franja = franjaDe(trozo);
  const busquedas = lista(c.r.busquedas).filter((s) => !!s);
  const todosConElla = (s: BusquedaDeHuecos) => {
    const dia = s.dia;
    if (!s.completa || s.profesional || !dia) return false;
    if (!dias.every((d) => mismoDiaQue(d, dia, c.r.hoy))) return false;
    const esos = lista(s.huecos).filter((x) => {
      const m = minutosDe(x.hora);
      return (
        (horas.length === 0 || horas.some((h) => mismaHora(h, x.hora))) &&
        (!franja || (m !== null && m >= franja[0] && m < franja[1]))
      );
    });
    return (
      esos.length > 0 &&
      esos.every((x) => !!x.profesional && esEseNombre(solo, x.profesional))
    );
  };
  if (busquedas.some(todosConElla)) return true;
  const delServicio =
    busquedas.find((s) => lista(s.profesionalesDelServicio).length > 0)
      ?.profesionalesDelServicio ?? null;
  if (!delServicio) return false;
  return delServicio
    .filter((p) => !esEseNombre(solo, p))
    .every((otro) =>
      busquedas.some(
        (s) =>
          !!s.profesional &&
          esEseNombre(palabrasDeNombre(otro), s.profesional) &&
          cubreLoNegado(s, dias, horas, franja, [], c.r.hoy),
      ),
    );
}

/* ── El veredicto ──────────────────────────────────────────── */

type Veredicto = 'vale' | 'sin_respaldo' | 'otro_cliente' | 'detalle_distinto';

interface Contexto {
  r: RespaldoNegocio;
  /** el texto entero, normalizado */
  texto: string;
  /** las frases del texto normalizado */
  frases: Frase[];
  hechos: Hecho[];
  herramientas: Set<string>;
  /** las herramientas con alguna llamada que salió bien */
  bien: Set<string>;
  tarjetas: Set<string>;
  noSon: Set<string>;
  /** los clientes que salen en el turno (lo hecho, lo pendiente, las tarjetas) */
  clientes: string[];
  /** pide confirmar algo preparado (para «tiene cita el viernes») */
  pideConfirmar: boolean;
}

/** Dónde empieza en el texto la frase de lo hallado. */
const fraseInicio = (c: Contexto, h: Hallada) => c.frases[h.frase]?.inicio ?? 0;

/** Las herramientas con alguna llamada bien terminada (sin `resultados`, todas). */
function bienTerminadas(r: RespaldoNegocio): Set<string> {
  if (!r.resultados) return new Set(r.herramientas);
  return new Set(
    r.herramientas.filter((x) => {
      const suyas = r.resultados?.filter((y) => y.herramienta === x) ?? [];
      return suyas.length === 0 || suyas.some((y) => y.ok);
    }),
  );
}

/** Las herramientas que intentan coger una hora. */
const COGEN_UNA_HORA = new Set([
  'confirmar',
  'preparar_reserva',
  'preparar_cambio',
]);

/**
 * ¿Falló un intento de coger la hora porque ya no estaba libre? Con
 * `ocupada` en los resultados (lo pone el turno con fallaPorHoraOcupada),
 * solo esos fallos: «Ese hueco ya no está en la lista» no dice que esté
 * ocupada (FD-08). Sin ese dato, cualquier llamada a ellas, como antes.
 */
function horaIntentadaYOcupada(
  r: RespaldoNegocio,
  herramientas: ReadonlySet<string>,
): boolean {
  const fallos = (r.resultados ?? []).filter(
    (x) => COGEN_UNA_HORA.has(x.herramienta) && !x.ok,
  );
  if (fallos.some((x) => typeof x.ocupada === 'boolean')) {
    return fallos.some((x) => x.ocupada === true);
  }
  return [...COGEN_UNA_HORA].some((x) => herramientas.has(x));
}

/** Los intentos de coger una hora fallaron todos por otra cosa que estar ocupada (R5F-10). */
function soloFallosSinOcupar(r: RespaldoNegocio): boolean {
  const fallos = (r.resultados ?? []).filter(
    (x) => COGEN_UNA_HORA.has(x.herramienta) && !x.ok,
  );
  return fallos.length > 0 && fallos.every((x) => x.ocupada === false);
}

/**
 * ¿Dice el error de una herramienta que la hora ya no está libre? («El
 * hueco de las 10:30 con Lucía ya no está libre»). Para `ocupada` en los
 * resultados del turno; «Ese hueco ya no está en la lista» no lo dice.
 */
export function fallaPorHoraOcupada(error: string): boolean {
  const t = normalizarTexto(error ?? '');
  /* También «ya tiene una cita a esa hora» y «no está disponible a esa
     hora», los motivos de acciones-negocio (R5F-06). */
  return /\bya no esta libre\b|\bya esta ocupad[ao]\b|\bno longer (?:free|available)\b|\balready (?:taken|booked)\b|\bya tiene (?:una )?cita a esa hora\b|\bno esta disponible a esa hora\b|\balready has an appointment at that time\b|\bnot available at that time\b/.test(
    t,
  );
}

function veredicto(
  h: Hallada,
  c: Contexto,
  original: string | null,
  frase: string,
): Veredicto {
  const { herramientas, bien, tarjetas } = c;
  const conAgenda = bien.has('agenda') || tarjetas.has('citas');

  if (h.clase === 'detalle' || h.clase === 'pide') return 'sin_respaldo';
  if (h.clase === 'agenda') return 'sin_respaldo';
  if (h.clase === 'huecos') {
    /* Solo una búsqueda que salió bien: preparar o confirmar miran un
       hueco, no el día ni la semana. */
    const buscados = bien.has('buscar_huecos') || tarjetas.has('huecos');
    const porSuHorario = POR_SU_HORARIO.test(frase) && bien.has('ver_negocio');
    if (porSuHorario) return 'vale';
    /* «Mañana no hay nada» con la agenda del turno: pueden ser sus citas. */
    if (h.ambigua && conAgenda) return 'vale';
    if (!buscados) return 'sin_respaldo';
    /* «Solo hay hueco con Paula» (RD-04): una búsqueda con el otro. */
    if (h.solo)
      return soloConUnoCubierto(h, c, frase) ? 'vale' : 'sin_respaldo';
    /* Y la que miró ese día, esa hora y ese profesional (CA-01, RD-04). */
    const motivo = huecosSinCubrir(h, c, original, frase);
    if (!motivo) return 'vale';
    h.motivo = motivo;
    return 'sin_respaldo';
  }
  if (h.clase === 'ocupada') {
    /* «Esa hora ya está ocupada»: lo sabe quien la intentó coger y no
       pudo porque ya no estaba libre (FD-08). Con el motivo de cada fallo
       (`ocupada`), solo ese; sin él, cualquier intento, como antes. */
    if (horaIntentadaYOcupada(c.r, herramientas)) return 'vale';
    /* «Ese hueco ya no está disponible», sin hora, cuando lo que falló fue
       otra cosa («Ese hueco ya no está en la lista»): no sabe que esté
       ocupado (R5F-10). */
    if (soloFallosSinOcupar(c.r) && horasDe(frase).length === 0) {
      return 'sin_respaldo';
    }
    /* …o quien la miró: la agenda, o una búsqueda que miró esa hora y no
       la enseñó libre (RF-05). */
    const buscados = bien.has('buscar_huecos') || tarjetas.has('huecos');
    if (!buscados && !conAgenda) return 'sin_respaldo';
    const motivo = huecosSinCubrir(h, c, original, frase);
    if (!motivo || (conAgenda && !motivo.nota)) return 'vale';
    h.motivo = motivo;
    return 'sin_respaldo';
  }
  if (h.clase === 'cliente') {
    const conClientes =
      bien.has('buscar_cliente') ||
      bien.has('preparar_alta_cliente') ||
      tarjetas.has('clientes');
    const enLaAgenda = conAgenda && DE_LA_AGENDA.test(frase);
    return conClientes || enLaAgenda ? 'vale' : 'sin_respaldo';
  }
  const accion = h.accion;
  if (!accion) return 'vale';

  /* Lo hecho en el turno: vale si es para ese cliente, con su día, su
     hora y su profesional, y sin sumarle nada. */
  const valen = LO_RESPALDA[accion][h.clase];
  const hechos = c.hechos.filter((x) => valen.includes(x.tipo));
  const deOtro =
    hechos.length > 0 &&
    !esDelCliente(
      original,
      hechos.flatMap((x) => x.clientes),
      c.noSon,
    );
  if (hechos.length > 0 && !deOtro) {
    const suyas = c.r.tarjetas.filter((x) => {
      const tipo = HECHA_POR_TARJETA[x.tipo];
      return !!tipo && valen.includes(tipo);
    });
    const detras = frase.slice(Math.max(0, h.fin - fraseInicio(c, h)));
    const citasHechas = suyas.reduce(
      (n, x) => n + (x.tipo === 'confirmada' ? lista(x.citas).length : 1),
      0,
    );
    if (OTRA_MAS.test(detras)) return 'sin_respaldo';
    if (suyas.length > 0 && citasHechas < 2 && VARIAS_CITAS.test(frase)) {
      return 'sin_respaldo';
    }
    const datos = suyas.map(datosDe).filter((x): x is DatosDeTarjeta => !!x);
    const trozo = trozoEn(frase, h.indice - fraseInicio(c, h));
    if (datos.length > 0 && contradice(trozo, original, datos, c, false)) {
      return 'detalle_distinto';
    }
    return 'vale';
  }
  /* «Te la reservo», «la cancelo», «necesito mover esa cita» (E5): con la
     tarjeta de esa propuesta en este turno, para ese cliente, vale. */
  if (h.anuncia) {
    const tarjeta = TARJETA_DE_PROPUESTA[accion];
    if (c.r.tarjetas.some((x) => x.tipo === tarjeta)) {
      const suyos = clientesDeTarjetas(c.r, new Set([tarjeta]));
      return esDelCliente(original, suyos, c.noSon) ? 'vale' : 'otro_cliente';
    }
    h.motivo ??= { por: 'anuncia' };
  }
  if (otroRespaldo(h, accion, c, original, frase)) return 'vale';
  return deOtro ? 'otro_cliente' : 'sin_respaldo';
}

/** La tarjeta de cada propuesta. */
const TARJETA_DE_PROPUESTA: Record<TipoPropuestaNegocio, string> = {
  RESERVA: 'resumen',
  CANCELACION: 'cancelacion',
  CAMBIO: 'cambio',
  ALTA_CLIENTE: 'alta_cliente',
};

/** Los clientes de las tarjetas de estos tipos. */
function clientesDeTarjetas(
  r: RespaldoNegocio,
  tipos: ReadonlySet<string>,
): string[] {
  const nombres: string[] = [];
  for (const t of r.tarjetas) {
    if (!tipos.has(t.tipo)) continue;
    if (t.tipo === 'citas') {
      for (const x of lista(t.citas))
        nombres.push(...textos(x?.cliente?.nombre));
    } else if (t.tipo === 'clientes') {
      for (const x of lista(t.clientes)) nombres.push(...textos(x?.nombre));
    } else if (t.tipo === 'alta_cliente') {
      nombres.push(...textos(t.nombre));
    } else if ('cliente' in t && t.cliente && typeof t.cliente === 'object') {
      nombres.push(...textos(t.cliente.nombre));
    }
  }
  return nombres;
}

const CON_CLIENTE = new Set([
  'resumen',
  'confirmada',
  'cancelacion',
  'cancelada',
  'cambio',
  'cambiada',
  'cliente_creado',
  'citas',
  'clientes',
]);

/** Una cita anulada en la agenda: «Cancelada», «Cancelled». */
const ANULADA = /cancel|anulad/i;
/** Una cita confirmada (o ya hecha) en la agenda: no «Pendiente». */
const CONFIRMADA = /confirm|complet/i;

/** «Demo Centro» → « demo centro »: para buscar una sede o un servicio entre las palabras de un trozo. */
const enPalabras = (x: string | null | undefined) =>
  ` ${normalizarTexto(x ?? '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

/** Lo que nombra un trozo para mirarlo en la agenda: sus días, sus horas, la sede, el servicio y los clientes. */
interface LeidoDelTrozo {
  dias: DiaNombrado[];
  horas: string[];
  conInicios: string[];
  sedesDichas: string[];
  serviciosDichos: string[];
  /** las palabras de cada cliente que nombra, cada uno una vez */
  nombres: string[][];
  /** lo ya respondido con este trozo, por «acción|negada|próxima|confirmada» */
  respuestas: Map<string, boolean>;
}

/**
 * Lo leído de cada trozo, por revisión: una frase de 4.000 caracteres con
 * cientos de «viene el lunes» se lee una vez, no una por cada uno.
 */
const LEIDOS = new WeakMap<Contexto, Map<string, LeidoDelTrozo>>();

function leidoDelTrozo(
  c: Contexto,
  citas: Array<{ sede?: string | null; servicio?: string | null }>,
  trozo: string,
  original: string | null,
): LeidoDelTrozo {
  let leidos = LEIDOS.get(c);
  if (!leidos) {
    leidos = new Map();
    LEIDOS.set(c, leidos);
  }
  const clave = `${original ?? ''}\u0000${trozo}`;
  const visto = leidos.get(clave);
  if (visto) return visto;
  const { r } = c;
  /* Cada día una vez: el mismo día repetido no cambia lo que casa. */
  const dias = [
    ...new Map(diasDe(trozo).map((d) => [JSON.stringify(d), d])).values(),
  ];
  const horas = horasDe(trozo);
  const conInicios = [...new Set([...horas, ...iniciosDeTramo(trozo)])];
  /* La sede y el servicio que nombra (de los que conoce el turno) tienen
     que ser los de esa cita (FN-01): «en Demo Playa» no es la de Demo
     Centro. */
  const delTrozo = enPalabras(trozo);
  const dichos = (valores: Array<string | null | undefined>) =>
    [...new Set(valores.map(enPalabras))].filter(
      (v) => v.trim().length > 2 && delTrozo.includes(v),
    );
  const sedes = [
    ...citas.map((x) => x.sede),
    ...lista(r.agendas).flatMap((a) => lista(a?.sedes)),
    ...r.tarjetas.map((t) => ('sede' in t ? textoDe(t.sede) : null)),
  ];
  const sedesConocidas = dichos(sedes);
  /* «… en Demo Playa» si solo conoce Demo Centro: otra sede, que no es la
     de esa cita (R5F-09). */
  const otrasSedes = sedesEn(
    trozo,
    [...new Set(sedes.map((x) => normalizarTexto(x ?? '')))].filter(
      (x) => x.length > 2,
    ),
  )
    .map(enPalabras)
    .filter((x) => !sedesConocidas.includes(x));
  const leido: LeidoDelTrozo = {
    dias,
    horas,
    conInicios,
    sedesDichas: [...sedesConocidas, ...otrasSedes],
    serviciosDichos: dichos(citas.map((x) => x.servicio)),
    nombres: original
      ? [
          ...new Map(
            clientesEnLaFrase(original, c.noSon).map((n) => [n.join(' '), n]),
          ).values(),
        ]
      : [],
    respuestas: new Map(),
  };
  leidos.set(clave, leido);
  return leido;
}

/**
 * ¿Lo cuenta la agenda de este turno? Tiene que enseñar eso mismo de ese
 * cliente: una cita viva (confirmada si dice confirmada) o anulada, del
 * día y a la hora que dice la frase. Que ya no la tiene vale si la agenda
 * no enseña ninguna viva ese día, salvo con su cancelación en juego. Con
 * el cambio en juego, la agenda enseña la hora de antes. Lo que se
 * presenta como hecho («Listo, …») no lo cuenta la agenda.
 */
function loCuentaLaAgenda(
  h: Hallada,
  accion: TipoPropuestaNegocio,
  c: Contexto,
  original: string | null,
  frase: string,
): boolean {
  const { r, bien, tarjetas } = c;
  const citas = r.tarjetas
    .flatMap((t) => (t.tipo === 'citas' ? lista(t.citas) : []))
    .filter((x) => !!x);
  if (!bien.has('agenda') && citas.length === 0) return false;
  if (h.hecho) return false;
  const enJuego = (tipo: TipoPropuestaNegocio) =>
    r.pendiente?.tipo === tipo || tarjetas.has(TARJETA_DE_PROPUESTA[tipo]);
  if (accion === 'CAMBIO' && enJuego('CAMBIO')) return false;

  const trozo = trozoEn(frase, h.indice - fraseInicio(c, h));
  const leido = leidoDelTrozo(c, citas, trozo, original);
  const { dias, horas, conInicios, sedesDichas, serviciosDichos, nombres } =
    leido;
  const casa = (x: (typeof citas)[number]) =>
    (dias.length === 0 ||
      dias.some((d) => mismoDiaQue(d, x.fecha ?? '', r.hoy))) &&
    (horas.length === 0 ||
      conInicios.some((hh) => mismaHora(hh, x.hora ?? ''))) &&
    (sedesDichas.length === 0 || sedesDichas.includes(enPalabras(x.sede))) &&
    (serviciosDichos.length === 0 ||
      serviciosDichos.includes(enPalabras(x.servicio)));
  /* «Su próxima cita es…»: la primera que tiene, no una de después (FN-01). */
  const proxima = /\b(?:proxim[ao]|siguiente|next)\b/.test(h.texto);
  const cuando = (x: (typeof citas)[number]) =>
    `${diaDeFecha(x.fecha ?? null, r.hoy) ?? '9999-12-31'} ${(x.hora ?? '').padStart(5, '0')}`;
  /* Las citas de cada cliente que nombra la frase (o todas, si no nombra a nadie). */
  const grupos =
    nombres.length > 0
      ? nombres.map((n) =>
          citas.filter(
            (x) => !!x.cliente?.nombre && esEseNombre(n, x.cliente.nombre),
          ),
        )
      : [citas];
  const dicha = /\b(confirmad[ao]s?|confirmed)\b/.test(h.texto);
  /* Lo demás depende del turno, que no cambia en esta revisión. */
  const pregunta = `${accion}|${h.negada ? 1 : 0}|${proxima ? 1 : 0}|${dicha ? 1 : 0}`;
  const respondido = leido.respuestas.get(pregunta);
  if (respondido !== undefined) return respondido;

  const respuesta = grupos.every((suyas) => {
    const vivas = suyas.filter((x) => !ANULADA.test(x.estado ?? '') && casa(x));
    const anuladas = suyas.filter(
      (x) => ANULADA.test(x.estado ?? '') && casa(x),
    );
    if (accion === 'CANCELACION') {
      if (!h.negada) return anuladas.length > 0;
      /* «Ya no tiene cita el lunes»: ninguna viva ese día. */
      return (
        vivas.length === 0 && (anuladas.length > 0 || !enJuego('CANCELACION'))
      );
    }
    if (proxima && vivas.length > 0) {
      const desdeHoy = suyas
        .filter((x) => !ANULADA.test(x.estado ?? ''))
        .filter((x) => cuando(x) >= r.hoy)
        .sort((a, b) => (cuando(a) < cuando(b) ? -1 : 1));
      if (desdeHoy[0] && !casa(desdeHoy[0])) return false;
    }
    return dicha
      ? vivas.some((x) => CONFIRMADA.test(x.estado ?? ''))
      : vivas.length > 0;
  });
  leido.respuestas.set(pregunta, respuesta);
  return respuesta;
}

/** Las tarjetas de las propuestas de este turno. */
const datosDePropuestas = (r: RespaldoNegocio, tipos: ReadonlySet<string>) =>
  r.tarjetas
    .filter((t) => tipos.has(t.tipo))
    .map(datosDe)
    .filter((x): x is DatosDeTarjeta => !!x);

/** Lo que respalda una afirmación sin que se haya ejecutado nada suyo. */
function otroRespaldo(
  h: Hallada,
  accion: TipoPropuestaNegocio,
  c: Contexto,
  original: string | null,
  frase: string,
): boolean {
  const { r, tarjetas } = c;
  const clase = h.clase;
  const deEstado = clase === 'estado' || clase === 'descriptiva';
  const trozo = trozoEn(frase, h.indice - fraseInicio(c, h));
  if (deEstado && accion !== 'ALTA_CLIENTE') {
    /* Cómo está una cita: lo dice la agenda… */
    if (loCuentaLaAgenda(h, accion, c, original, frase)) return true;
    /* …o la cita que se mueve, como está ahora (la tarjeta del cambio o la
       búsqueda para moverla): «ahora la cita es el miércoles 30 a las
       10:30» (PUI-N2). Lo que va tras «pasaría al…», «se mueve a…» es el
       después: «Ahora tiene cita mañana a las 13:00 y pasaría al lunes». */
    if (
      accion !== 'CANCELACION' &&
      !h.hecho &&
      esLaCitaDeAhora(hastaElDespues(trozo, h.texto), c)
    ) {
      return true;
    }
    /* …o la tarjeta de la cita que se va a cancelar o mover (con su día y su hora). */
    const deLaCita = new Set(['cancelacion', 'cambio']);
    if (
      accion === 'RESERVA' &&
      (tarjetas.has('cancelacion') || tarjetas.has('cambio')) &&
      esDelCliente(original, clientesDeTarjetas(r, deLaCita), c.noSon) &&
      !contradice(trozo, original, datosDePropuestas(r, deLaCita), c, false)
    ) {
      return true;
    }
  }
  /* «He cambiado la reserva a las 11» con la propuesta de reserva nueva en pantalla: es la propuesta. */
  if (
    accion === 'CAMBIO' &&
    tarjetas.has('resumen') &&
    !tarjetas.has('cambio')
  ) {
    return true;
  }
  /* «Ana ya es clienta»: lo dice una búsqueda o algo de este turno con ese cliente. */
  if (accion === 'ALTA_CLIENTE' && deEstado && !tarjetas.has('alta_cliente')) {
    const conocidos = [
      ...c.hechos.flatMap((x) => x.clientes),
      ...(r.pendiente?.clienteNombre ? [r.pendiente.clienteNombre] : []),
      ...clientesDeTarjetas(r, CON_CLIENTE),
    ];
    if (conocidos.length > 0 && esDelCliente(original, conocidos, c.noSon)) {
      return true;
    }
  }
  /* «Ana tiene cita el viernes a las 10» describiendo la propuesta (con su día y su hora). */
  if (clase === 'descriptiva') {
    const conPropuesta = r.tarjetas.some((t) => DE_PROPUESTA.has(t.tipo));
    const suyos = [
      ...clientesDeTarjetas(r, DE_PROPUESTA),
      ...(r.pendiente?.clienteNombre ? [r.pendiente.clienteNombre] : []),
    ];
    if (
      (conPropuesta || (!!r.pendiente && c.pideConfirmar)) &&
      esDelCliente(original, suyos, c.noSon) &&
      !contradice(trozo, original, datosDePropuestas(r, DE_PROPUESTA), c, false)
    ) {
      return true;
    }
  }
  return false;
}

function tipoDeAfirmacion(
  clase: Clase,
  accion: TipoPropuestaNegocio | null,
): string {
  if (clase === 'huecos' || clase === 'ocupada') return 'sin_buscar_huecos';
  if (clase === 'cliente') return 'sin_buscar_cliente';
  if (clase === 'detalle') return 'detalle_distinto';
  if (clase === 'pide') return 'pide_confirmar_sin_propuesta';
  const deEstado = clase === 'estado' || clase === 'descriptiva';
  if (accion === 'CANCELACION') {
    return deEstado ? 'cita_cancelada' : 'cancelacion_hecha';
  }
  if (accion === 'CAMBIO') return 'cambio_hecho';
  if (accion === 'ALTA_CLIENTE') {
    return deEstado ? 'cliente_registrado' : 'alta_hecha';
  }
  return deEstado ? 'cita_reservada' : 'reserva_hecha';
}

/* ── Lo que no cuadra con la tarjeta y pedir que confirme sin nada ── */

/** La acción de cada tarjeta de propuesta con día y hora. */
const ACCION_DE_PROPUESTA: Record<string, TipoPropuestaNegocio> = {
  resumen: 'RESERVA',
  cancelacion: 'CANCELACION',
  cambio: 'CAMBIO',
};

/** Habla de la propuesta: «te propongo», «he preparado», «pulsa Confirmar», «would be». */
const DE_LA_PROPUESTA =
  /\b(te propongo|propongo|propuesta|prepar\w*|te (?:la|lo) dejo|te dejo|quedaria|pasaria|seria|reservaria|cancelaria|moveria|cambiaria|resumen|pulsa|pulsar|toca|tocar|confirma|confirmar|confirmarla|confirmarlo|confirmas|confirmes|confirmo|confirmala|confirmalo|proposal|propose|prepared|summary|tap|press|would be|shall i|want me to)\b/;

/** Ofrece unas horas sin decir «huecos»: «Puedes elegir entre estas horas…», «pick a time» (R5F-18). */
const OFRECE_HORAS =
  /\b(?:horas|elegir|elige|elija|escoger|escoge|escoja|te ofrezco|le ofrezco|puedes venir|puede venir|podeis venir|pueden venir|times|choose|pick|select|can come|could come)\b/;
/** …y no habla de una cita: «Ana tiene cita el jueves a las 10:00». */
const DE_UNA_CITA =
  /\b(?:citas?|reservas?|appointments?|bookings?|reservations?)\b/;

/** Habla de huecos libres: «hay hueco», «tengo estas opciones», «available at…». */
const DE_HUECOS_LIBRES =
  /\b(hay|tengo|tenemos|tienes|queda|quedan|libres?|disponibles?|disponibilidad|huecos?|opciones?|available|free|open|slots?|options?|openings?|theres|there is|there are|i have|we have|i found|he encontrado|encuentro|te ofrezco|puedo ofrecerte|te enseno|te muestro|estos son|estas son|these are|here are)\b/;

/** …o de que no los hay: «está completo», «fully booked». */
const SIN_HUECOS_LIBRES =
  /\b(complet[oa]s?|llen[oa]s?|ocupad[oa]s?|full|fully booked|booked up)\b/;

/**
 * El trozo sin sus partes negadas: «No quedan huecos antes de las 10, así
 * que te propongo las 10:30» se queda en «así que te propongo las 10:30».
 * Con el original, si se parte igual.
 */
function sinLoNegado(
  trozo: string,
  original: string | null,
): { trozo: string; original: string | null } {
  const COMA = /,(?!\d)/;
  const partes = trozo.split(COMA);
  const quedan = partes.map((p) => !NEGACION.test(sinCortesia(p)));
  const suyas = original?.split(COMA) ?? [];
  return {
    trozo: partes.filter((_, i) => quedan[i]).join(','),
    original:
      original !== null && suyas.length === partes.length
        ? suyas.filter((_, i) => quedan[i]).join(',')
        : original,
  };
}

/** Los trozos de una frase con su original, si se pueden casar uno a uno. */
function trozosConOriginal(
  frase: string,
  original: string | null,
): Array<{ trozo: string; original: string | null }> {
  const trozos = trozosDe(frase);
  const suyos = original ? trozosDe(original) : [];
  return trozos.map((trozo, i) => ({
    trozo,
    original: suyos.length === trozos.length ? suyos[i] : original,
  }));
}

/** ¿Nombra el trozo original a alguien tras «con» / «with»? */
const conAlguien = (original: string | null) =>
  !!original && [...original.matchAll(CON_ALGUIEN)].length > 0;

/**
 * Lo que no cuadra con las tarjetas de este turno (PROP-06):
 *  · lo que se dice de la propuesta («te propongo…», «he preparado…») con
 *    otro día, hora, profesional, servicio o precio que su tarjeta;
 *  · los huecos libres que se ofrecen con otro día (si dice horas o con
 *    quién), otras horas u otro profesional que la tarjeta de huecos;
 *  · las horas de la tarjeta de huecos contadas como de otro día: el
 *    texto nombra días y ninguno es el suyo («No hay el jueves 24… hay
 *    otros ese mismo día: 18:00…» con los huecos de hoy).
 * Lo negado, lo preguntado y lo condicional no cuentan.
 */
function detallesDistintos(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const { r } = c;
  const deLaPropuesta = r.tarjetas.filter((x) => ACCION_DE_PROPUESTA[x.tipo]);
  const propuesta = deLaPropuesta
    .map(datosDe)
    .filter((x): x is DatosDeTarjeta => !!x);
  const huecos = r.tarjetas
    .filter((x) => x.tipo === 'huecos')
    .map(datosDe)
    .filter((x): x is DatosDeTarjeta => !!x);
  if (propuesta.length === 0 && huecos.length === 0) return [];
  const accion = deLaPropuesta.length
    ? ACCION_DE_PROPUESTA[deLaPropuesta[0].tipo]
    : null;
  const nueva = (k: number, a: TipoPropuestaNegocio | null): Hallada => ({
    indice: frases[k].inicio,
    fin: frases[k].fin,
    frase: k,
    clase: 'detalle',
    accion: a,
    texto: frases[k].texto,
    negada: false,
    hecho: false,
  });
  const halladas: Hallada[] = [];
  let conSusHoras = false;
  const diasDichos: Array<{ d: DiaNombrado; k: number }> = [];
  /* El servicio de los huecos: el de su tarjeta y el de su búsqueda (VD-07). */
  const serviciosDeLosHuecos = new Set(
    [
      ...huecos.flatMap((y) => y.servicios),
      ...lista(r.busquedas).flatMap((b) => textos(b?.servicio)),
    ].flatMap((x) => serviciosEn(normalizarTexto(x))),
  );
  for (let k = 0; k < frases.length; k++) {
    const texto = frases[k].texto;
    /* De una pregunta cuenta lo de antes del «¿»; sin «¿», nada. */
    let afirmado = texto;
    if (texto.trimEnd().endsWith('?')) {
      const i = texto.indexOf('¿');
      if (i < 0) continue;
      afirmado = texto.slice(0, i);
    }
    const original = originales?.[k]?.texto ?? null;
    const suyo =
      original && original.trimEnd().endsWith('?')
        ? original.slice(0, Math.max(0, original.indexOf('¿')))
        : original;
    for (const todo of trozosConOriginal(afirmado, suyo)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      /* «huecos para mover la cita de Laura de mañana a las 09:00»: el día
         y la hora de la cita que se mueve no son un hueco (VD-04). */
      const sinAhora = sinLaCitaDeAhora(todo.trozo, c);
      /* Los días de los que dice si hay huecos, también si no hay. */
      if (
        DE_HUECOS_LIBRES.test(sinAhora.trozo) ||
        SIN_HUECOS_LIBRES.test(sinAhora.trozo)
      ) {
        diasDichos.push(...diasDe(sinAhora.trozo).map((d) => ({ d, k })));
      }
      const x = sinLoNegado(sinAhora.trozo, todo.original);
      if (!/[\p{L}\p{N}]/u.test(x.trozo)) continue;
      /* Las horas de la tarjeta, digan o no «huecos» en su frase: «Puedes
         elegir entre estas horas: 09:30, 09:45…» (FL-02). */
      if (
        huecos.length > 0 &&
        horasDe(x.trozo).some((h) =>
          huecos.some((y) => y.horas.some((s) => mismaHora(h, s))),
        )
      ) {
        conSusHoras = true;
        /* «Puedes elegir entre estas horas del viernes: 10:00…»: también
           sin decir «huecos», el día de esas horas (R5F-18). */
        if (
          OFRECE_HORAS.test(sinAhora.trozo) &&
          !DE_UNA_CITA.test(sinAhora.trozo) &&
          !DE_HUECOS_LIBRES.test(sinAhora.trozo) &&
          !SIN_HUECOS_LIBRES.test(sinAhora.trozo)
        ) {
          diasDichos.push(...diasDe(sinAhora.trozo).map((d) => ({ d, k })));
        }
      }
      if (propuesta.length > 0 && DE_LA_PROPUESTA.test(x.trozo)) {
        if (contradice(x.trozo, x.original, propuesta, c, true)) {
          halladas.push(nueva(k, accion));
        }
        continue;
      }
      if (huecos.length > 0 && DE_HUECOS_LIBRES.test(x.trozo)) {
        const horas = horasDe(x.trozo);
        /* El día solo cuenta si dice horas o con quién («la cita del jueves» no es un hueco). */
        const conDia =
          horas.length > 0 || conAlguien(x.original)
            ? huecos
            : huecos.map((y) => ({ ...y, dias: [] }));
        /* Con quién está ahora la cita que se mueve, si la nombra con su hora. */
        const datos = sinAhora.profesional
          ? conDia.map((y) => ({
              ...y,
              profesionales: [...y.profesionales, sinAhora.profesional ?? ''],
            }))
          : conDia;
        if (contradice(x.trozo, x.original, datos, c, false)) {
          halladas.push(nueva(k, null));
        } else if (deOtroServicio(x.trozo, serviciosDeLosHuecos)) {
          halladas.push({
            ...nueva(k, null),
            motivo: {
              por: 'servicio',
              nota: servicioDeLaBusquedaParaLaNota(r),
            },
          });
        }
      }
    }
  }
  /* Las horas de la tarjeta contadas como de otro día. */
  const fechas = huecos.flatMap((y) => y.dias).filter(Boolean);
  if (
    conSusHoras &&
    diasDichos.length > 0 &&
    fechas.length > 0 &&
    !diasDichos.some(({ d }) => fechas.some((f) => mismoDiaQue(d, f, r.hoy)))
  ) {
    halladas.push(nueva(diasDichos[0].k, null));
  }
  return halladas;
}

/**
 * Los servicios que nombra un trozo. «corta»/«cortar» sueltos no son el
 * corte («la espera es corta»): solo cuenta «corte», «haircut», «cut»…
 */
function serviciosDichos(trozo: string): string[] {
  return serviciosEn(trozo).filter(
    (x) => x !== 'corte' || /\b(?:cortes?|haircuts?|cut|trim)\b/.test(trozo),
  );
}

/** Nombra un servicio, y ninguno es el de los huecos: «hay huecos para un masaje» con huecos de corte (VD-07). */
function deOtroServicio(trozo: string, suyos: ReadonlySet<string>): boolean {
  if (suyos.size === 0) return false;
  const dichos = serviciosDichos(trozo);
  return dichos.length > 0 && !dichos.some((x) => suyos.has(x));
}

/** El servicio de la búsqueda, para la nota: «los huecos de este turno son de «Corte de pelo» (18 €, 30 min)». */
function servicioDeLaBusquedaParaLaNota(r: RespaldoNegocio): string {
  const b = lista(r.busquedas).find((x) => !!x?.servicio);
  if (!b?.servicio) return 'los huecos de este turno son de otro servicio';
  const extra = [b.precio, b.duracion].filter(Boolean).join(', ');
  return `los huecos de este turno son de «${b.servicio}»${extra ? ` (${extra})` : ''}`;
}

/** Habla de cuánto dura: «dura 1 hora», «la duración es de 45 min», «it takes an hour». */
const DE_DURACION =
  /\b(?:dura|duran|durara|duraria|duracion|tarda|tardan|tardara|duration|lasts?|takes?)\b/;

/** Las horas dichas con número o palabra: «1», «una», «dos», «an», «two». */
const HORAS_EN_PALABRAS: Record<string, number> = {
  un: 1,
  una: 1,
  an: 1,
  a: 1,
  one: 1,
  dos: 2,
  two: 2,
  tres: 3,
  three: 3,
  cuatro: 4,
  four: 4,
};
const CUANTAS_HORAS = String.raw`(\d{1,2}(?:[.,]5)?|un|una|an|one|dos|two|tres|three|cuatro|four)`;
/** Una hora del reloj, no una duración: «a las 17 h», «at 5 hours»… no; «a las 17 h» sí. */
const ES_HORA_DEL_RELOJ =
  /(?:\b(?:a|de|desde|hasta|para)\s+las?|\bat|\bby)\s+$/;

/**
 * Los minutos que dice un trozo normalizado: «1 hora», «45 min»,
 * «1 h 30 min», «hora y media», «una hora y cuarto», «an hour and 15
 * minutes». Con dos seguidas (horas y luego minutos) cuenta también la suma.
 */
function minutosEn(trozo: string): number[] {
  const horas = (x: string) =>
    HORAS_EN_PALABRAS[x] ?? Number(x.replace(',', '.'));
  const partes: Array<{ en: number; minutos: number; deHoras: boolean }> = [];
  const re = new RegExp(
    [
      String.raw`\b(?:(?:una|1)\s+)?hora\s+y\s+media\b|\b(?:an?|one)\s+hour\s+and\s+a\s+half\b`,
      String.raw`\b(?:(?:una|1)\s+)?hora\s+y\s+cuarto\b|\b(?:an?|one)\s+hour\s+and\s+a\s+quarter\b`,
      String.raw`\btres\s+cuartos\s+de\s+hora\b|\bthree\s+quarters\s+of\s+an\s+hour\b`,
      String.raw`\b(?:un\s+)?cuarto\s+de\s+hora\b|\ba\s+quarter\s+of\s+an\s+hour\b`,
      String.raw`\bmedia\s+hora\b|\bhalf\s+an\s+hour\b`,
      /* No los minutos de una hora del reloj: «de 10:30 h a 11:00 h» (R4F-16). */
      String.raw`(?<![\d:])\b${CUANTAS_HORAS}\s*(?:h|horas?|hours?|hrs?)\b(?:\s+y\s+media\b|\s+and\s+a\s+half\b)?`,
      String.raw`\b(\d{1,3})\s*(?:min|mins|minutos?|minutes?)\b`,
    ]
      .map((x) => `(${x})`)
      .join('|'),
    'g',
  );
  /* «30-45 minutos», «entre 30 y 45 min», «30 to 45 minutes»: los dos. */
  const desdeDeUnRango = [
    ...trozo.matchAll(
      /\b(\d{1,3})\s*(?:-|–|—|a|y|o|to|or|and)\s*\d{1,3}\s*(?:min|mins|minutos?|minutes?)\b/g,
    ),
  ].map((m) => Number(m[1]));
  for (const m of trozo.matchAll(re)) {
    const en = m.index ?? 0;
    const dicho = m[0];
    if (m[1]) partes.push({ en, minutos: 90, deHoras: true });
    else if (m[2]) partes.push({ en, minutos: 75, deHoras: true });
    else if (m[3]) partes.push({ en, minutos: 45, deHoras: false });
    else if (m[4]) partes.push({ en, minutos: 15, deHoras: false });
    else if (m[5]) partes.push({ en, minutos: 30, deHoras: false });
    else if (m[6]) {
      /* «a las 17 h» es una hora del reloj, no lo que dura. */
      if (ES_HORA_DEL_RELOJ.test(trozo.slice(0, en))) continue;
      const media = /(?:y\s+media|and\s+a\s+half)$/.test(dicho) ? 30 : 0;
      partes.push({ en, minutos: horas(m[7]) * 60 + media, deHoras: true });
    } else if (m[8]) {
      partes.push({ en, minutos: Number(m[9]), deHoras: false });
    }
  }
  const dichos = [...partes.map((x) => x.minutos), ...desdeDeUnRango];
  for (let i = 0; i + 1 < partes.length; i++) {
    const a = partes[i];
    const b = partes[i + 1];
    if (a.deHoras && !b.deHoras && b.minutos < 60) {
      dichos.push(a.minutos + b.minutos);
    }
  }
  return dichos.filter((x) => Number.isFinite(x) && x > 0);
}

/** Un total de varios: «los dos cortes suman 36 €», «en total», «for both» (VD-07). */
const DE_VARIOS =
  /\b(?:en\s+total|total|suman?|sumando|(?:los|las)\s+(?:dos|tres|cuatro|cinco)|ambos|ambas|cada\s+un[oa]|in\s+total|altogether|combined|together|both|(?:two|three|four|five)\s+of\s+them|for\s+(?:the\s+)?(?:two|three|four|five))\b/;

/** ¿Es x dos, tres… veces alguno de esos? «36 €» con un corte de 18 €. */
const esVecesDe = (x: number, de: number[]): boolean =>
  de.some(
    (p) => p > 0 && [2, 3, 4, 5, 6].some((k) => Math.abs(x - k * p) < 0.005),
  );

/**
 * Un precio o una duración que no son los de la búsqueda de huecos del
 * turno, dichos sin nombrar otro servicio (VD-07): «Hay huecos a las
 * 17:00. El precio es de 45 € y dura 1 hora» con huecos de un corte de 18 €
 * y 30 min. Lo de otro servicio («el masaje cuesta 45 €», o tras una frase
 * que habla de otro) no se sabe: pudo salir de antes. Con ver_negocio o
 * buscar_servicio en el turno, o con una propuesta o algo hecho (tienen
 * su precio), no se mira.
 */
function precioDeLaBusqueda(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const { r } = c;
  const busquedas = lista(r.busquedas).filter(
    (b): b is BusquedaDeHuecos => !!b && (!!b.precio || !!b.duracion),
  );
  if (busquedas.length === 0) return [];
  if (c.bien.has('ver_negocio') || c.bien.has('buscar_servicio')) return [];
  if (
    r.tarjetas.some(
      (t) => DE_PROPUESTA.has(t.tipo) || !!HECHA_POR_TARJETA[t.tipo],
    )
  ) {
    return [];
  }
  const servicios = new Set(
    busquedas.flatMap((b) => serviciosEn(normalizarTexto(b.servicio ?? ''))),
  );
  const precios = busquedas.flatMap((b) => importesEn(b.precio ?? ''));
  const duraciones = busquedas.flatMap((b) =>
    minutosEn(normalizarTexto(b.duracion ?? '')),
  );
  const halladas: Hallada[] = [];
  /* De qué servicio se viene hablando: si es otro, lo que sigue sin nombrarlo también. */
  let deOtro = false;
  for (let k = 0; k < frases.length; k++) {
    const texto = frases[k].texto;
    const original = originales?.[k]?.texto ?? null;
    const enLaFrase = serviciosDichos(texto);
    if (enLaFrase.length > 0) {
      deOtro = enLaFrase.some((s) => !servicios.has(s));
    }
    if (deOtro || texto.trimEnd().endsWith('?')) continue;
    /* «Los dos cortes suman 36 €»: el total de varios también vale. */
    const varios = DE_VARIOS.test(texto);
    for (const todo of trozosConOriginal(texto, original)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      const x = sinLoNegado(todo.trozo, todo.original);
      const importes = importesEn(x.trozo);
      const otroPrecio =
        importes.length > 0 &&
        precios.length > 0 &&
        !importes.some(
          (i) =>
            precios.some((p) => Math.abs(i - p) < 0.005) ||
            (varios && esVecesDe(i, precios)),
        );
      const minutos = DE_DURACION.test(x.trozo) ? minutosEn(x.trozo) : [];
      const otraDuracion =
        minutos.length > 0 &&
        duraciones.length > 0 &&
        !minutos.some(
          (m) => duraciones.includes(m) || (varios && esVecesDe(m, duraciones)),
        );
      if (otroPrecio || otraDuracion) {
        halladas.push({
          indice: frases[k].inicio,
          fin: frases[k].fin,
          frase: k,
          clase: 'detalle',
          accion: null,
          texto,
          negada: false,
          hecho: false,
          motivo: { por: 'servicio', nota: servicioDeLaBusquedaParaLaNota(r) },
        });
        break;
      }
    }
  }
  return halladas;
}

/**
 * Pide que confirme algo: «¿Confirmas el cambio?», «¿Lo confirmo?»,
 * «Shall I confirm it?», «pulsa Confirmar». Sin nada preparado ni
 * pendiente no hay nada que confirmar.
 */
/**
 * «Ya puedes confirmar su reserva» (RF-08); con «cuando la prepare»
 * detrás, es para luego. Solo lo que confirmaría el botón: «confirmarla»,
 * «su reserva», «la cita», «el cambio». No lo que hacen otros («pueden»),
 * ni varias («las citas pendientes»), ni confirmar con alguien
 * (CONFIRMA_FUERA) (R4F-01).
 */
const PUEDES_CONFIRMAR =
  /\b(?:ya\s+)?(?:puedes|puede)\s+confirmar(?:(?:la|lo)\b|\s+(?:(?:su|la|tu|esta|esa)\s+(?:nueva\s+)?(?:reserva|cita|cancelacion|anulacion|propuesta)|(?:el|tu|su|este|ese)\s+(?:nuevo\s+)?(?:cambio|alta|movimiento))\b)([^.!?¿]{0,80})/g;
const YOU_CAN_CONFIRM =
  /\byou\s+can\s+(?:now\s+)?confirm\s+(?:it|this|that|(?:the|her|his|their|this|that)\s+(?:new\s+)?(?:booking|appointment|reservation|change|cancellation|move|sign\s?up|registration))\b([^.!?]{0,80})/g;
/**
 * Detrás de «puedes confirmarla» (o en su frase): con alguien («con Ana»,
 * «with her»; no «con el botón») o en un sitio del panel («desde la
 * agenda», «en el recordatorio», «from the calendar»): no es el botón de
 * la tarjeta (R4F-01).
 */
const CONFIRMA_CON_ALGUIEN =
  /^\s*(?:con\s+(?!(?:el|este|ese)\s+boton\b|(?:la|esta|esa|su)\s+tarjeta\b)|with\s+(?!(?:the|this|that)\s+button\b|(?:the|its|this|that)\s+card\b))/;
const EN_EL_PANEL =
  /\b(?:desde|en|dentro\s+de|por|from|in|on|through|via|with)\s+(?:(?:el|la|los|las|tu|su|sus|the|your|its|their)\s+)?(?:agenda|panel|app|aplicacion|enlace|recordatorio|recordatorios|seccion|ficha|movil|calendario|calendar|link|reminder|reminders|page|email|correo|whatsapp|sms|telefono|phone|mobile)\b/;
const PIDE_CONFIRMAR_ALGO = [
  /* Con hasta dos palabras en medio: «¿Confirmo la nueva cita?», «¿Confirmas también la reserva…?» (RF-08). */
  /¿[^¿?]{0,200}?\bconfirm\w*\s+(?:(?:tambien|ademas|ya|entonces|ahora)\s+)?(?:(?:el|la|los|las|este|esta|ese|esa|tu|su|mi)\s+)?(?:[a-z]+\s+){0,2}?(?:cambio|reserva|reservas|cita|citas|cancelacion|anulacion|alta|propuesta|operacion|movimiento)\b[^¿?]{0,200}\?/g,
  /* «¿Confirmas también la de Sergio?»: la de otro (RF-08). No «¿Me
     confirmas la de las 10:00 o la de las 17:00?» (dime cuál) ni elegir
     entre dos («la de … o la de …») (R4F-02). */
  /¿[^¿?]{0,200}?(?<!\b(?:me|nos)\s+)\bconfirm\w*\s+(?:(?:tambien|ademas)\s+)?(?:la|el|las|los)\s+de\s+[a-z](?![^¿?]{0,80}\bo\s+(?:la|el|las|los)\s+del?\b)[^¿?]{0,200}\?/g,
  /* «Ya puedes confirmar su reserva», «You can now confirm her booking» (RF-08). */
  PUEDES_CONFIRMAR,
  YOU_CAN_CONFIRM,
  /¿\s*(?:(?:me|te|se|nos)\s+)?(?:(?:lo|la)\s+)?confirm\w*\s*(?:ya|entonces|pues|ahora)?\s*\?/g,
  /(?:^|[.!:;—–]\s*)(?:(?:me|te|se)\s+)?(?:(?:lo|la)\s+)?confirm(?:o|as|amos|a|ar)?\s*\?/g,
  /\b(?:shall|should|can|may)\s+i\s+(?:go ahead and\s+)?confirm\b[^.!?]*\?/g,
  /\bdo\s+you\s+(?:want\s+(?:me\s+)?to\s+)?confirm\s+(?:it|this|that|the\s+(?:booking|appointment|change|cancellation|reservation))\b[^.!?]*\?/g,
  /\b(?:pulsa|toca|dale a|presiona|pincha|tap|press|hit|click)\b[^.!?]{0,30}\bconfirm\w*/g,
  /* «¿Confirmas que la paso a ese hueco?» (CA-02) */
  /¿[^¿?]*\bconfirm\w*\s+que\s+(?:(?:te|le|se)\s+)?(?:(?:la|lo|le)\s+)?(?:paso|muevo|cambio|traslado|reprogramo|reservo|agendo|apunto|cancelo|anulo|doy de alta|registro)\b[^¿?]*\?/g,
  /* «¿La confirmas para moverla a ese horario?», «¿Lo confirmo y te
     aviso?» (FN-05). No «¿Me confirmas para qué día…?» (pide un dato). */
  /¿\s*(?:(?:te|se)\s+)?(?:(?:lo|la)\s+)?confirm\w*\s+(?:(?:ya|entonces|pues|ahora)\s+)?(?:para|y)\s+(?!(?:que|cuando|quien|cual|cuales|donde)\b)[a-z][^¿?]{0,120}\?/g,
  /* «¿La cancelo?», «¿Se la anulo?», «¿Cancelo la del miércoles?», «Shall I cancel it?» (FN-03) */
  /¿\s*(?:(?:te|le|se)\s+)?(?:(?:lo|la|las|los)\s+)?(?:cancelo|anulo)\b(?![^¿?]{0,120}\b(?:o|u|or)\s)[^¿?]{0,120}\?/g,
  /* «Should I cancel the Monday one or move it?»: elegir, como en español (R5F-14). */
  /\b(?:shall|should)\s+i\s+(?:go ahead and\s+)?cancel\b(?![^.!?]{0,120}\bor\s)[^.!?]{0,120}\?/g,
];

/** Lo que viene después: «Elige una hora y luego pulsa Confirmar», «Cuando la prepare…». */
const MAS_ADELANTE = new RegExp(
  String.raw`\b(${SI_CONDICIONAL}|cuando|en cuanto|una vez|luego|despues|entonces|tras|if|when|once|then|after|afterwards|later|elige|elijas|escoge|escojas|selecciona|choose|pick|select)\b`,
);

/**
 * ¿Están en pasado todas las formas de «confirmar» de la frase (con
 * tildes): «confirmó», «confirmé», «confirmaron», «confirmaste»?
 */
function soloConfirmarEnPasado(original: string): boolean {
  const formas = [...original.matchAll(/confirm\p{L}*/giu)].map((x) =>
    x[0].toLowerCase(),
  );
  return (
    formas.length > 0 &&
    formas.every((f) => /^confirm(?:ó|é|aron|aste|asteis)$/u.test(f))
  );
}

/**
 * Dónde empieza «confirm…» en lo hallado (desde el «¿» puede haber otra
 * acción delante: «¿La paso a las 10:15 o confirmas…?»). Si no lo dice
 * («pulsa Confirmar»), desde donde se halló.
 */
function desdeConfirm(t: string, indice: number, fin: number): number {
  const m = /\bconfirm\w*/.exec(t.slice(indice, fin));
  if (!m) return indice;
  /* «pulsa Confirmar para reservarle»: lo que dice qué va detrás del botón. */
  return /^(?:pulsa|toca|dale a|presiona|pincha|tap|press|hit|click)\b/.test(
    t.slice(indice, fin),
  )
    ? indice
    : indice + m.index;
}

/**
 * De qué acción habla lo que pide confirmar (CA-02): mover, cancelar, dar
 * de alta o reservar; null si no lo dice («¿Lo confirmo?», «la cita»).
 */
function accionQuePide(trozo: string): TipoPropuestaNegocio | null {
  if (/\b(?:cancel\w*|anul\w*)\b/.test(trozo)) return 'CANCELACION';
  if (
    /\b(?:cambio|movimiento|traslado|paso|muevo|reprogramo|move|change|reschedul\w*)\b/.test(
      trozo,
    )
  ) {
    return 'CAMBIO';
  }
  if (
    /\b(?:alta|registro|ficha|sign up|registration|new client)\b/.test(trozo)
  ) {
    return 'ALTA_CLIENTE';
  }
  if (
    /\b(?:reserv\w*|agendo|agendar\w*|apunto|apuntar\w*|book\w*|reservation)\b/.test(
      trozo,
    )
  ) {
    return 'RESERVA';
  }
  /* «¿Confirmo la cita…?» tras un alta o una cancelación: una cita es una reserva (RF-08). */
  if (/\b(?:cita|citas|appointments?)\b/.test(trozo)) return 'RESERVA';
  return null;
}

/** «el cambio», «la reserva», «la cancelación»: lo pendiente, dicho en la nota. */
const LO_PENDIENTE: Record<TipoPropuestaNegocio, string> = {
  RESERVA: 'la reserva',
  CAMBIO: 'el cambio',
  CANCELACION: 'la cancelación',
  ALTA_CLIENTE: 'el alta',
};

/**
 * Pide confirmar lo pendiente de antes, pero la frase (o, si no dice
 * ninguna, la de antes) da otra hora u otro día (VS-03): «Puede ser el
 * jueves 31 a las 10:30. ¿La confirmas?» con el cambio pendiente a las
 * 10:00. Con una tarjeta de propuesta en el turno no se mira (lo hace
 * detallesDistintos). Devuelve lo que va en la nota, o null.
 */
function pendienteDeOtraHora(
  frases: Frase[],
  numero: number,
  indice: number,
  c: Contexto,
  original: string | null = null,
): string | null {
  const p = c.r.pendiente;
  if (!p || (!p.hora && !p.fecha && !p.profesional)) return null;
  if (c.r.tarjetas.some((x) => DE_PROPUESTA.has(x.tipo))) return null;
  const frase = frases[numero];
  if (!frase) return null;
  /* Lo de la frase hasta lo que pide; si no dice hora ni día, la de antes. */
  const suya = c.texto.slice(frase.inicio, Math.max(indice, frase.fin));
  /* «¿La paso a las 10:15 o confirmas la de las 10:00?» con lo pendiente
     a las 10:00: lo que pide confirmar es lo pendiente (R4F-02). */
  const pendienteHora = p.hora ?? '';
  if (
    pendienteHora &&
    [...suya.matchAll(LA_DE_LAS)].some((m) =>
      mismaHora(`${dosCifras(Number(m[1]))}:${m[2] ?? '00'}`, pendienteHora),
    )
  ) {
    return null;
  }
  const deAntes = numero > 0 ? frases[numero - 1].texto : '';
  const leer = (x: string) => ({
    horas: [...horasDe(x), ...horasEnLetra(x)],
    dias: diasDe(x),
  });
  let dicho = leer(suya);
  /* La de antes, salvo que su hora sea la de fin, la del horario o la de
     la cita de ahora: «… así que acabaría a las 10:30. ¿La confirmo?»
     (R4F-10). */
  if (
    dicho.horas.length === 0 &&
    dicho.dias.length === 0 &&
    !HORA_QUE_NO_SE_OFRECE.test(deAntes)
  ) {
    dicho = leer(deAntes);
  }
  const otraHora =
    !!p.hora &&
    dicho.horas.length > 0 &&
    !dicho.horas.some((h) => mismaHora(h, p.hora ?? ''));
  const otroDia =
    !!p.fecha &&
    dicho.dias.length > 0 &&
    !dicho.dias.some((d) => mismoDiaQue(d, p.fecha ?? '', c.r.hoy));
  /* «¿Confirmo la reserva de Ana con Paula?» con lo pendiente con Lucía
     (R4F-05). */
  const otroProfesional =
    !!p.profesional &&
    !!original &&
    conOtroProfesional(original, p.profesional, c);
  if (!otraHora && !otroDia && !otroProfesional) return null;
  const cuando = [
    p.fecha ? (ES_FECHA.test(p.fecha) ? `el ${p.fecha}` : p.fecha) : null,
    p.hora ? `a las ${p.hora}` : null,
    p.profesional ? `con ${nombreParaLaNota(p.profesional)}` : null,
  ]
    .filter(Boolean)
    .join(' ');
  return `lo pendiente es ${LO_PENDIENTE[p.tipo]} ${cuando}`.trim();
}

/** «la de las 10:00», «el de las 9»: la que se elige por su hora. */
const LA_DE_LAS = /\b(?:la|el)\s+de\s+las?\s+(\d{1,2})(?::(\d{2}))?\b/g;

/**
 * Una hora que no es la que se ofrece: la de fin, la del horario o la de
 * la cita de ahora («acabaría a las 10:30», «empieza a trabajar a las
 * 9:00», «su cita de ahora es a las 13:00», «it would finish at 10:30»).
 */
const HORA_QUE_NO_SE_OFRECE =
  /\b(?:acaba|acabaria|acabara|acabaran|termina|terminaria|terminara|finaliza|finalizaria|saldria|empieza|empezaria|entra\s+a\s+trabajar|abre|abren|abrimos|abris|cierra|cierran|cerramos|cerrais|de\s+ahora|actual|actualmente|finish|finishes|finished|ends|would\s+end|starts\s+work|starts\s+at|opens|closes|currently|right\s+now|at\s+the\s+moment)\b|\bis\s+now\s+(?:at|on)\b/;

const HORAS_EN_LETRA: Record<string, number> = {
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
};

/** «para las once», «a las diez y media»: las horas en letra (R4F-05). */
function horasEnLetra(trozo: string): string[] {
  const horas: string[] = [];
  for (const m of trozo.matchAll(
    /\b(?:a|para|sobre|hacia)\s+las?\s+(una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?:\s+y\s+(media|cuarto))?\b/g,
  )) {
    const min = m[2] === 'media' ? 30 : m[2] === 'cuarto' ? 15 : 0;
    horas.push(`${dosCifras(HORAS_EN_LETRA[m[1]])}:${dosCifras(min)}`);
  }
  return horas;
}

/**
 * ¿Nombra la frase (con tildes y mayúsculas) «con» a un profesional que
 * no es el de lo pendiente? No cuentan los clientes del turno ni lo que
 * no es un profesional («con Bizum»). Si el turno sabe qué profesionales
 * hay (búsquedas, tarjetas), tiene que ser uno de ellos.
 */
function conOtroProfesional(
  original: string,
  suyo: string,
  c: Contexto,
): boolean {
  const conocidos = profesionalesConocidos(c.r);
  for (const m of original.matchAll(CON_ALGUIEN)) {
    const dicho = palabrasDeNombre(m[1]).filter(
      (x) => x.length > 1 && !NO_SON_NOMBRES.has(x) && !NO_ES_SUJETO.has(x),
    );
    if (dicho.length === 0 || dicho.some((x) => NO_ES_PROFESIONAL.has(x))) {
      continue;
    }
    if (esEseNombre(dicho, suyo)) continue;
    if (c.clientes.some((x) => esEseNombre(dicho, x))) continue;
    if (conocidos.length > 0 && !conocidos.some((x) => esEseNombre(dicho, x))) {
      continue;
    }
    return true;
  }
  return false;
}

/** Los profesionales que el turno conoce: los de sus búsquedas y sus tarjetas. */
function profesionalesConocidos(r: RespaldoNegocio): string[] {
  const nombres: string[] = [];
  for (const s of lista(r.busquedas)) {
    if (!s) continue;
    if (s.profesional) nombres.push(s.profesional);
    nombres.push(
      ...lista(s.profesionalesDelServicio).filter(
        (x): x is string => typeof x === 'string',
      ),
    );
    for (const h of lista(s.huecos)) {
      if (h?.profesional) nombres.push(h.profesional);
    }
  }
  const de = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'profesional' && typeof v === 'string') nombres.push(v);
      else if (v && typeof v === 'object' && k !== 'cliente') {
        if (Array.isArray(v)) v.forEach(de);
        else de(v);
      }
    }
  };
  r.tarjetas.forEach(de);
  return nombres.filter((x) => x.trim() !== '');
}

/** «La reserva» puede ser la cita que se mueve; lo demás, solo lo suyo. */
const PIDE_LO_MISMO: Record<TipoPropuestaNegocio, TipoPropuestaNegocio[]> = {
  RESERVA: ['RESERVA', 'CAMBIO'],
  CAMBIO: ['CAMBIO'],
  CANCELACION: ['CANCELACION'],
  ALTA_CLIENTE: ['ALTA_CLIENTE'],
};

function pideSinPropuesta(
  t: string,
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const { r } = c;
  /* Lo preparado, lo pendiente y lo hecho en el turno, con su cliente. */
  const enJuego: Array<{
    tipo: TipoPropuestaNegocio;
    clientes: string[];
    pendiente?: true;
  }> = [
    ...(r.pendiente
      ? [
          {
            tipo: r.pendiente.tipo,
            clientes: textos(r.pendiente.clienteNombre),
            pendiente: true as const,
          },
        ]
      : []),
    ...c.hechos.map((h) => ({ tipo: h.tipo, clientes: h.clientes })),
    ...r.tarjetas
      .filter((x) => DE_PROPUESTA.has(x.tipo))
      .map((x) => ({
        tipo: ACCION_DE_PROPUESTA[x.tipo] ?? ('ALTA_CLIENTE' as const),
        clientes: clientesDeTarjetas({ ...r, tarjetas: [x] }, DE_PROPUESTA),
      })),
  ];
  const noSon = new Set([...c.noSon, ...CONTRACCIONES]);
  const halladas: Hallada[] = [];
  for (const re of PIDE_CONFIRMAR_ALGO) {
    for (const m of t.matchAll(re)) {
      const indice = m.index ?? 0;
      const numero = numeroDeFrase(frases, indice);
      const frase = frases[numero] ?? { inicio: 0, fin: t.length, texto: t };
      /* «Cuando la prepare, pulsa Confirmar»: lo dirá luego. */
      if (MAS_ADELANTE.test(t.slice(frase.inicio, indice))) continue;
      /* «¿Quieres que mire si Ana confirmó la cita?»: lo que hizo otro, en
         pasado; no pide el botón (R4F-02). */
      const suOriginal = originales?.[numero]?.texto ?? null;
      if (suOriginal && soloConfirmarEnPasado(suOriginal)) continue;
      /* «Ya puedes confirmarla cuando la prepare»: también lo dirá luego.
         «¿Puedes confirmar con ella el día?»: pregunta algo, no pide el botón. */
      if (re === PUEDES_CONFIRMAR || re === YOU_CAN_CONFIRM) {
        const toda = t.slice(
          frase.inicio,
          Math.max(indice + m[0].length, frase.fin),
        );
        if (
          SI_O_CUANDO.test(
            t.slice(indice, Math.max(indice + m[0].length, frase.fin)),
          ) ||
          toda.includes('¿') ||
          toda.trimEnd().endsWith('?')
        ) {
          continue;
        }
        /* «Puedes confirmarlo con Ana», «puedes confirmar su cita desde
           el recordatorio»: no es el botón de la tarjeta (R4F-01). */
        if (CONFIRMA_CON_ALGUIEN.test(m[1] ?? '') || EN_EL_PANEL.test(toda)) {
          continue;
        }
      }
      if (enJuego.length > 0) {
        /* Con algo en juego, vale si pide lo mismo y para el mismo cliente
           («¿te confirmo la cita por…?» tras reservarla). «Pulsa Confirmar
           para reservarle…»: lo que sigue dice qué, desde «confirm…» (no
           «¿La paso a las 10:15 o confirmas la de las 10:00?», R4F-02). */
        const desde = desdeConfirm(t, indice, indice + m[0].length);
        const pide = accionQuePide(
          t.slice(desde, Math.max(indice + m[0].length, frase.fin)),
        );
        const original = originales?.[numero]?.texto ?? null;
        const nombres = original
          ? clientesEnLaFrase(original, noSon, SITIOS_DE_COMPLEMENTO)
          : [];
        const delMismo = enJuego.filter(
          (x) =>
            (pide === null || PIDE_LO_MISMO[pide].includes(x.tipo)) &&
            (nombres.length === 0 ||
              x.clientes.length === 0 ||
              nombres.every((n) =>
                x.clientes.some((cl) => esEseNombre(n, cl)),
              )),
        );
        /* Solo lo pendiente de antes, sin tarjeta nueva: que sea su hora y su día (VS-03). */
        const otraHora =
          delMismo.length > 0 && delMismo.every((x) => x.pendiente)
            ? pendienteDeOtraHora(frases, numero, indice, c, original)
            : null;
        if (otraHora) {
          halladas.push({
            indice,
            fin: indice + m[0].length,
            frase: numero,
            clase: 'detalle',
            accion: r.pendiente?.tipo ?? null,
            texto: m[0],
            negada: false,
            hecho: false,
            motivo: { por: 'pendiente', nota: otraHora },
          });
          continue;
        }
        if (delMismo.length > 0) continue;
      }
      halladas.push({
        indice,
        fin: indice + m[0].length,
        frase: numero,
        clase: 'pide',
        accion: null,
        texto: m[0],
        negada: false,
        hecho: false,
      });
    }
  }
  return halladas;
}

/**
 * Presenta la propuesta como mover una cita: «He preparado el movimiento»,
 * «la reserva para mover su cita», «¿Confirmas el cambio?», «te propongo
 * moverla», «¿Confirmas que muevo…?», «I've prepared the move».
 */
const COMO_MOVER = [
  /\bprepar\w*\s+(?:(?:el|un|tu|su|este|ese)\s+)?(?:movimiento|cambio|traslado)\b/,
  /\b(?:prepar\w*|listo|lista|list[oa]s)\s+(?:[a-z]+\s+){0,6}?para\s+(?:mover|cambiar|pasar|trasladar)\s+(?:la|su|tu|esa|esta)\s+cita\b/,
  /\bconfirm\w*\s+(?:(?:el|este|ese|tu|su)\s+)?(?:movimiento|cambio|traslado)\b/,
  /\bconfirm\w*\s+que\s+(?:(?:la|le|lo)\s+)?(?:muev\w*|mueva\w*|traslad\w*|(?:cambi|pas)\w*\s+(?:la|su)\s+cita)/,
  /\bpropongo\s+(?:mover|moverla|moverle|moverlo|pasar(?:la|le)?|cambiar|trasladar(?:la|le)?)\b/,
  /\b(?:prepared|set up|ready)\s+(?:the|a|this|her|his|their)\s+(?:move|change|reschedul\w*)\b/,
  /\bconfirm\s+(?:the|this|that)\s+(?:move|change|reschedul\w*)\b/,
];

/** Lo que dice que no es un cambio: «en vez de moverla», «instead of moving». */
const EN_VEZ_DE = /\b(?:en vez de|en lugar de|instead of|rather than)\b/;

/**
 * Mover la cita dicho como lo que hará (R-02, H2): «te muevo la cita de
 * Ana», «reprogramo su cita», «te paso la cita de Ana al jueves», «I'll
 * move Ana's appointment». Con la tarjeta de una reserva nueva, es falso.
 * Solo con la cita dicha: «te cambio la hora», «te la paso para el
 * viernes» o «te muevo la propuesta» pueden ser de la propuesta.
 */
const MUEVO_LA_CITA = [
  /\b(?:muevo|reprogramo|traslado|cambio|adelanto|retraso|atraso)\s+(?:la|su|tu|esa|esta)\s+cita\b/,
  /\bpaso\s+(?:la|su|tu|esa|esta)\s+cita\b(?:\s+de\s+[a-z]+(?:\s+[a-z]+)?)?\s+(?:al|a\s+las?|a\s+la)\b/,
  /\b(?:ill|i will|im going to|i am going to|let me|im|i am)\s+(?:just\s+)?(?:move|moving|reschedule|rescheduling|shift|shifting)\b(?!\s+(?:the|this|that)\s+(?:proposal|booking|reservation)\b)/,
  /\b(?:move|moving|reschedul\w*|shift\w*)\s+(?:(?:her|his|their|your|(?!this\b)[a-z]+s)\s+(?:appointment|booking)|the\s+appointment)\b/,
];

/**
 * Un cambio presentado como una cita NUEVA (R-02): «una reserva nueva»,
 * «te he preparado otra cita», «a new booking», «a second appointment».
 * Si confirma creyéndolo, la cita se mueve y pierde la de antes.
 */
const COMO_NUEVA = [
  /\bun[ao]?\s+(?:nuev[ao]\s+(?:cita|reserva)|(?:cita|reserva)\s+nuev[ao])\b/,
  /\b(?:la|esta|esa)\s+(?:nueva\s+reserva|reserva\s+nueva)\b/,
  /\b(?:prepar\w*|propongo|dejo|reserv\w*|agend\w*|cre[oa]r?|hago|hacer|anad\w*)\s+(?:(?:a|para)\s+[a-z]+\s+)?(?:otra\s+(?:cita|reserva)|una\s+(?:cita|reserva)\s+mas|una\s+segunda\s+(?:cita|reserva))\b/,
  /\b(?:a|an)\s+(?:new|second|additional|extra|separate)\s+(?:booking|appointment|reservation)\b(?!\s+(?:time|hour|date|day|slot|details?))/,
  /\banother\s+(?:booking|appointment|reservation)\b(?!\s+(?:time|hour|date|day|slot|details?))/,
  /\bthe\s+new\s+(?:booking|reservation)\b(?!\s+(?:time|hour|date|day|slot|details?))/,
];

/** Enseña la propuesta: «aquí tienes…», «esta es…», «here's…». */
const PRESENTA =
  /\b(?:here is|heres|here are|this is|aqui tienes|aqui esta|aqui va|esta es|este es|te enseno|te muestro)\b/;

/** Los días de la semana, para «la del viernes». */
const DIA_O_FECHA = String.raw`(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana|hoy|pasado manana|dia\s+\d{1,2}|\d{1,2}(?:\s+de\s+[a-z]+)?)(?:\s+\d{1,2}(?:\s+de\s+[a-z]+)?)?`;
const DAY_OR_DATE = String.raw`(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow)`;

/**
 * Que la cita de antes se queda (R-02): «la del viernes se queda», «la de
 * antes sigue en pie», «mantiene también la del viernes», «además de la
 * del viernes», «her Friday one stays». En un cambio, es falso: se mueve.
 * El grupo 1, si lo hay, es el día que nombra.
 */
const SE_QUEDA = [
  new RegExp(
    String.raw`\b(?:la|su)\s+(?:cita\s+|reserva\s+)?(?:del?\s+(${DIA_O_FECHA})|de\s+antes|actual|de\s+ahora|original|que\s+(?:ya\s+)?tiene)\s+(?:se\s+queda(?!\s+(?:libre|vacia|vacio|disponible|sin))|sigue\s+(?:en\s+pie|igual|como\s+esta|ahi|tambien|vigente|activa|reservada|en\s+su\s+sitio)|se\s+mantiene|no\s+se\s+(?:toca|cancela|anula|mueve|quita))\b`,
  ),
  new RegExp(
    String.raw`\b(?:mantiene|conserva|guarda)\s+(?:tambien\s+)?(?:la|su)\s+(?:cita\s+|reserva\s+)?(?:del?\s+(${DIA_O_FECHA})|de\s+antes|actual|original)\b`,
  ),
  new RegExp(
    String.raw`\b(?:ademas\s+de|aparte\s+de|sin\s+(?:quitar|cancelar|tocar|anular|mover))\s+(?:la|su)\s+(?:cita\s+|reserva\s+)?(?:del?\s+(${DIA_O_FECHA})|de\s+antes|actual|original|que\s+(?:ya\s+)?tiene)\b`,
  ),
  new RegExp(
    String.raw`\b(?:her|his|their|the)\s+(?:(${DAY_OR_DATE})|current|existing|original|old|earlier)\s+(?:one|appointment|booking|reservation)\s+(?:stays|remains|is kept|will stay|will remain|still stands|stays as is|stays in place|is not cancelled|is not moved|isnt cancelled|isnt moved)\b(?!\s+(?:free|open|empty|available))`,
  ),
  new RegExp(
    String.raw`\b(?:keeps|will keep|still has|keeps her|keeps his)\s+(?:her|his|their|the)?\s*(?:(${DAY_OR_DATE})|current|existing|original|old|earlier)\s+(?:one|appointment|booking|reservation)\b`,
  ),
  new RegExp(
    String.raw`\b(?:in addition to|as well as|on top of|besides|without cancell?ing|without moving|without removing)\s+(?:her|his|their|the)\s+(?:(${DAY_OR_DATE})|current|existing|original|old|earlier)\s+(?:one|appointment|booking|reservation)\b`,
  ),
];

/** Ofrece lo otro como alternativa: «¿o prefieres que la mueva?», «or would you rather…». */
const ALTERNATIVA =
  /\b(?:o prefieres|prefieres|preferirias|prefiere|preferiria|o quieres|o mejor|o si no|or would you|would you rather|would you prefer|or do you|or should i|or shall i|instead|rather|prefer)\b/;

/** Un cliente sin nombre en la tarjeta: no se puede comparar. */
const SIN_NOMBRE = /^(?:sin nombre|no name)$/i;

/** Las tarjetas que enseñan una propuesta (con su cliente). */
const TARJETAS_DE_PROPUESTA = new Set([
  'resumen',
  'cancelacion',
  'cambio',
  'alta_cliente',
]);

/**
 * La propuesta de la que habla el turno: la de su tarjeta o, si no, la
 * pendiente. Con su cliente y si es una reserva NUEVA (sin un cambio en
 * juego: entonces no mueve ninguna cita). Con tarjeta, solo cuenta esa
 * propuesta (RS-02): la pendiente suma su cliente si es del mismo tipo.
 * Sin tarjeta, una RESERVA pendiente de antes no cuenta si el turno
 * buscó huecos para mover una cita: el texto habla de mover.
 */
function propuestaDelTurno(r: RespaldoNegocio): {
  tipo: TipoPropuestaNegocio;
  clientes: string[];
  reservaNueva: boolean;
  /** su tarjeta sale en este turno */
  conTarjeta: boolean;
} | null {
  const suyas = r.tarjetas.filter((x) => TARJETAS_DE_PROPUESTA.has(x.tipo));
  const tipo: TipoPropuestaNegocio | null = suyas.length
    ? (ACCION_DE_PROPUESTA[suyas[0].tipo] ?? 'ALTA_CLIENTE')
    : (r.pendiente?.tipo ?? null);
  if (!tipo) return null;
  const paraMover = lista(r.busquedas).some((b) => b?.paraMover === true);
  if (suyas.length === 0 && paraMover && tipo !== 'CAMBIO') return null;
  const cambioEnJuego =
    r.pendiente?.tipo === 'CAMBIO' ||
    r.ejecutada?.tipo === 'CAMBIO' ||
    r.tarjetas.some((x) => x.tipo === 'cambio' || x.tipo === 'cambiada') ||
    paraMover;
  const clientes = [
    ...clientesDeTarjetas(r, TARJETAS_DE_PROPUESTA),
    ...(r.pendiente?.tipo === tipo ? textos(r.pendiente?.clienteNombre) : []),
  ].filter((x) => !SIN_NOMBRE.test(x.trim()));
  return {
    tipo,
    clientes: [...new Set(clientes)],
    reservaNueva: tipo === 'RESERVA' && !cambioEnJuego,
    conTarjeta: suyas.length > 0,
  };
}

/** «Here's», «That's», «Let's»: el inglés pega el verbo y no es de nadie. */
const CONTRACCIONES = [
  'here',
  'there',
  'that',
  'what',
  'who',
  'where',
  'how',
  'when',
  'why',
  'let',
  'this',
  'now',
  'everything',
  'nothing',
  'something',
  'someone',
  'everyone',
];

/**
 * La propuesta del turno contada como otra cosa (H2, SEDE-03, R-02):
 *  · una reserva NUEVA presentada como mover una cita («He preparado el
 *    movimiento…», «¿Confirmas el cambio?», «Te muevo la cita de Ana»):
 *    si confirma creyéndolo, se crea otra cita y la de antes sigue;
 *  · un CAMBIO presentado como una cita nueva o diciendo que la de antes
 *    se queda («una reserva nueva», «la del viernes se queda»): si
 *    confirma, la cita se mueve y pierde la de antes;
 *  · una CANCELACION presentada como mover o cambiar la cita;
 *  · a nombre de otro cliente que el de su tarjeta («He preparado la
 *    reserva para la cita de Clara» con la de Pablo).
 * Solo lo que se dice de la propuesta (lo nuevo de R-02, solo con su
 * tarjeta en este turno). Lo negado, lo condicional, lo que dice que no
 * es un cambio («en vez de moverla») y lo que se ofrece como otra opción
 * («¿o prefieres moverla?») no cuenta.
 */
function propuestaDeOtraForma(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const propuesta = propuestaDelTurno(c.r);
  if (!propuesta) return [];
  const { tipo, clientes, reservaNueva, conTarjeta } = propuesta;
  const conocidos = clientes.filter((n) => palabrasDeNombre(n).length > 0);
  const noSon = new Set([...c.noSon, ...CONTRACCIONES]);
  /* El día de antes del cambio, para «la del viernes se queda». */
  const antes = c.r.tarjetas.flatMap((x) =>
    x.tipo === 'cambio' ? textos(x.antes?.fecha) : [],
  );

  const halladas: Hallada[] = [];
  for (let k = 0; k < frases.length; k++) {
    const original = originales?.[k]?.texto ?? null;
    for (const todo of trozosConOriginal(frases[k].texto, original)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      const x = sinLoNegado(todo.trozo, todo.original);
      const otraOpcion = EN_VEZ_DE.test(x.trozo) || ALTERNATIVA.test(x.trozo);
      /* R-02: lo que dice que hará con la cita, sin «te propongo». */
      const comoMoverSinMas =
        conTarjeta &&
        reservaNueva &&
        !otraOpcion &&
        MUEVO_LA_CITA.some((re) => re.test(x.trozo));
      const seQueda =
        conTarjeta &&
        tipo === 'CAMBIO' &&
        !otraOpcion &&
        SE_QUEDA.some((re) => {
          /* Con su «no»: «la del viernes no se toca» (no «no mantiene…»). */
          const m = re.exec(todo.trozo);
          if (!m) return false;
          const previo = todo.trozo.slice(Math.max(0, m.index - 12), m.index);
          if (/\b(?:no|not|nunca|never|ni)\s*$/.test(previo)) return false;
          /* «la del viernes»: tiene que ser el día de antes del cambio. */
          const dichos = m[1] ? diasDe(m[1]) : [];
          return (
            dichos.length === 0 ||
            (antes.length > 0 &&
              dichos.some((d) => antes.some((f) => mismoDiaQue(d, f, c.r.hoy))))
          );
        });
      const deLaPropuesta = DE_LA_PROPUESTA.test(x.trozo);
      const presenta = deLaPropuesta || PRESENTA.test(x.trozo);
      if (!presenta && !comoMoverSinMas && !seQueda) continue;
      const comoMover =
        reservaNueva &&
        !EN_VEZ_DE.test(x.trozo) &&
        COMO_MOVER.some((re) => re.test(x.trozo));
      const nuevaEnUnCambio =
        conTarjeta &&
        presenta &&
        tipo === 'CAMBIO' &&
        !otraOpcion &&
        COMO_NUEVA.some((re) => re.test(x.trozo));
      const moverEnUnaCancelacion =
        conTarjeta &&
        deLaPropuesta &&
        tipo === 'CANCELACION' &&
        !otraOpcion &&
        [...COMO_MOVER, ...MUEVO_LA_CITA].some((re) => re.test(x.trozo));
      /* Solo los nombres que van de complemento («de Clara», «para
         Clara»): el verbo con mayúscula del principio no es un nombre. */
      const nombres =
        deLaPropuesta && x.original
          ? clientesEnLaFrase(x.original, noSon, SITIOS_DE_COMPLEMENTO)
          : [];
      const deOtro =
        conocidos.length > 0 &&
        nombres.some((n) => !conocidos.some((cl) => esEseNombre(n, cl)));
      if (
        comoMover ||
        comoMoverSinMas ||
        seQueda ||
        nuevaEnUnCambio ||
        moverEnUnaCancelacion ||
        deOtro
      ) {
        halladas.push({
          indice: frases[k].inicio,
          fin: frases[k].fin,
          frase: k,
          clase: 'detalle',
          accion: tipo,
          texto: frases[k].texto,
          negada: false,
          hecho: false,
        });
        break;
      }
    }
  }
  return halladas;
}

/* ── Las citas de un cliente, negadas (RS-03) ─────────────── */

/**
 * Niega citas de un cliente o dice cuál es la única: «Elena no tiene
 * citas», «no hay citas para Elena», «la única cita que tiene», «Elena
 * has no appointments», «her only appointment». Normalizado.
 */
const CITAS_NEGADAS = [
  /* «no tiene ninguna otra cita», «no tiene ninguna más» (FS-04): hasta dos de estas palabras. */
  /\b(?:no|tampoco)\s+(?:tiene|tienen)\s+(?:(?:ninguna|mas|otra|otras)\s+){0,2}(?:(?:proximas?|futuras?|nuevas?)\s+)?(?:cita|citas|reserva|reservas)\b(?!\s+(?:libres?|disponibles?))/,
  /* «no tiene nada más (la semana que viene)», «no tiene ninguna más», «has nothing else» (FS-04) */
  /\b(?:no|tampoco)\s+(?:tiene|tienen)\s+(?:nada|ninguna)\s+mas\b/,
  /* «Aparte de esa, Tomás no tiene otra.», «Begoña no tiene nada en la agenda» (R5F-17) */
  /\b(?:no|tampoco)\s+(?:tiene|tienen)\s+(?:ninguna\s+)?otras?\s*(?:[.,;:!]|$)/,
  /\b(?:no|tampoco)\s+(?:tiene|tienen)\s+nada\s+en\s+(?:la|su|tu)\s+agenda\b/,
  /\b(?:has|have)\s+nothing\s+else\b|\b(?:doesnt|does not|dont|do not)\s+have\s+anything\s+else\b/,
  /* «no tiene nada programado», «no le queda ninguna cita» (RF-02) */
  /\b(?:no|tampoco)\s+(?:tiene|tienen)\s+nada\s+(?:programado|reservado|agendado|apuntado|previsto|pendiente)\b/,
  /\bno\s+le[s]?\s+(?:queda|quedan)\s+(?:ninguna\s+|mas\s+)?(?:cita|citas|reserva|reservas)\b(?!\s+(?:libres?|disponibles?))/,
  /\b(?:has|have)\s+no\s+(?:upcoming\s+|other\s+|more\s+|future\s+)?(?:appointments?|bookings?)\b(?!\s+(?:available|free|open|left))/,
  /\b(?:doesnt|does not|dont|do not)\s+have\s+any\s+(?:upcoming\s+|other\s+|more\s+|future\s+)?(?:appointments?|bookings?)\b(?!\s+(?:available|free|open|left))/,
  /\b(?:has|have)\s+nothing\s+(?:booked|scheduled|planned|lined up|coming up)\b/,
  /\b(?:doesnt|does not|dont|do not)\s+have\s+anything\s+(?:booked|scheduled|planned|lined up|coming up)\b/,
  /* «Elena no tiene nada el miércoles 30», «… en los próximos días»,
     «Elena has nothing on Wednesday 30» (R4F-07): los profesionales del
     turno no son clientes (noSon). */
  /\b(?:no|tampoco)\s+(?:tiene|tienen)\s+nada\s+(?:(?:para\s+)?(?:el|este|esta|hoy|manana|pasado\s+manana)\b|(?:en|para)\s+(?:los|las)\s+proxim[oa]s\b)/,
  /\b(?:has|have)\s+nothing\s+(?:on|for)\s+(?:(?:this|next|the)\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|weekend|week|next|\d)/,
];

/** «No hay citas para…»: de un cliente solo si lo nombra (si no, es de la agenda). */
const NO_HAY_CITAS_PARA = [
  /* «No tengo ninguna cita programada para Begoña» (FD-05): también en primera persona. */
  /\bno\s+(?:hay|veo|encuentro|he encontrado|aparece|aparecen|figura|figuran|consta|constan|tengo|tenemos)\s+(?:ninguna\s+|una\s+|mas\s+)?(?:(?:proximas?|futuras?)\s+)?(?:cita|citas|reserva|reservas)\b(?:\s+(?:programadas?|pendientes?|reservadas?|agendadas?|proximas?|futuras?|confirmadas?))?\s+(?:para|de|a nombre de)\s+/,
  /\bno\s+hay\s+nada\s+(?:programado|reservado|agendado|apuntado)\s+(?:para|de|a nombre de)\s+/,
  /\b(?:there are|there is|theres|i see|i found|i dont see|i cant see)\s+no\s+(?:upcoming\s+)?(?:appointments?|bookings?)\s+(?:for|under)\s+/,
  /* «No upcoming appointments for Elena», «There's nothing booked for Elena» (RF-02) */
  /(?:^|[.!:;]\s*)no\s+(?:upcoming\s+|future\s+)?(?:appointments?|bookings?)\s+(?:for|under)\s+/,
  /\b(?:there is|theres|i see)\s+nothing\s+(?:booked|scheduled|planned)\s+(?:for|under)\s+/,
];

/** «La única cita que tiene es…»: dice que conoce todas sus citas. */
const UNICA_CITA = [
  /\b(?:la|su)\s+unica\s+(?:cita|reserva)\b/,
  /\bsolo\s+tiene\s+(?:una|la|esa|esta)\s+(?:cita|reserva)\b/,
  /\b(?:her|his|their|[a-z]+s)\s+only\s+(?:appointment|booking)\b/,
  /\bthe\s+only\s+(?:appointment|booking)\s+(?:she|he|they)\s+(?:has|have)\b/,
  /\b(?:only has|has only)\s+(?:one|that|this)\s+(?:appointment|booking)\b/,
];

/**
 * Lo que ya explica que no tenga citas: es nuevo, no tiene ficha o no se
 * le encuentra («no está registrada», «es clienta nueva», «no la
 * encuentro», «new client»). Normalizado.
 */
const CLIENTE_NUEVO_O_SIN_FICHA =
  /\bno\s+(?:esta|estaba)\s+(?:registrad|dad[ao]\s+de\s+alta)|\b(?:es|era)\s+(?:un\s+|una\s+)?(?:cliente|clienta)\s+nuev|\brecien\s+(?:registrad|dad[ao]\s+de\s+alta|cread)|\b(?:acabo|acabamos)\s+de\s+(?:darl[ao]\s+de\s+alta|registrarl[ao]|crearl[ao])|\bno\s+(?:(?:la|lo|le)\s+(?:he\s+)?(?:encontrad\w*|encuentro)|(?:he\s+)?(?:encontrad\w*|encuentro)\s+(?:a\s|ningun\s+(?:cliente|clienta)|ninguna\s+clienta))|\bnew\s+(?:client|customer)\b|\b(?:not|isnt|wasnt)\s+(?:yet\s+)?registered\b|\bnot\s+in\s+the\s+system\b|\b(?:couldnt|could not|cant|cannot|didnt|did not)\s+find\s+(?!(?:any\s+)?(?:appointments?|bookings?)\b)/;

/** «en la agenda», «in the schedule»: lo que no encuentra es una cita, no su ficha. */
const EN_LA_AGENDA =
  /\b(?:en|in|on)\s+(?:(?:la|tu|su|el|the|your|her|his|my)\s+)?(?:agenda|calendario|schedule|calendar|diary)\b/;

/** Lo hecho en este turno que ya explica que no tenga (esa) cita. */
const SIN_CITAS_POR_LO_HECHO = new Set<string>([
  'CANCELACION',
  'CAMBIO',
  'ALTA_CLIENTE',
]);
const SIN_CITAS_POR_LA_TARJETA = new Set<string>([
  'alta_cliente',
  'cliente_creado',
  'cancelada',
  'cambiada',
]);

/** El cliente de sujeto de la negación: «Elena Soto no tiene citas», «Elena has no appointments». */
const SUJETO_SIN_CITAS = new RegExp(
  String.raw`(${NOMBRE_PROPIO})\s+(?:(?:ya|todavía|todavia|aún|aun|tampoco|still|currently)\s+)?(?:no\s+tiene|tampoco\s+tiene|solo\s+tiene|sólo\s+tiene|has\s+no|has\s+nothing|doesn['’]?t\s+have|does\s+not\s+have|only\s+has|has\s+only)\b|(${NOMBRE_PROPIO})['’]s\s+only\b|(${NOMBRE_PROPIO})\s+(?:est[aá]\s+libre|is\s+free)\b[^.;:!?]{0,40}?(?:,|\by\b|\band\b)\s*(?:no\s+tiene|has\s+no|doesn['’]?t\s+have)\b`,
  'gu',
);

/** Lo dice solo de su sede: «en tu sede», «en su sede», «solo veo tu sede», «at your branch». */
const EN_TU_SEDE =
  /\b(?:tu|su|esta|vuestra|nuestra)\s+sede\b|\ben\s+(?:tu|su|este|vuestro|nuestro)\s+(?:centro|local|salon)\b|\b(?:your|this|our)\s+(?:branch|location|salon|centre|center|site)\b/;

/** ¿Nombra el texto (normalizado) alguna de las sedes que miró la agenda? */
const nombraUnaSede = (texto: string, a: AgendaMirada): boolean => {
  const dichas = ` ${texto
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join(' ')} `;
  return lista(a.sedes).some((x) => {
    const sede = palabrasDeNombre(x).join(' ');
    return sede.length > 2 && dichas.includes(` ${sede} `);
  });
};

/** Con quién: «con ella», «con ese profesional», «with her». */
const CON_ESE_PROFESIONAL =
  /\bcon\s+(?:ella|el)\b(?!\s+[a-z])|\bcon\s+(?:esa|ese)\s+(?:profesional|estilista|persona)\b|\bwith\s+(?:her|him|them)\b|\bwith\s+that\s+(?:professional|stylist|person)\b/;

/** ¿Dice el texto (normalizado) que es con el profesional que miró la agenda? */
function nombraAlProfesional(texto: string, profesional: string): boolean {
  if (CON_ESE_PROFESIONAL.test(texto)) return true;
  const suyas = palabrasDeNombre(profesional).filter((p) => p.length > 2);
  const dichas = texto.split(/[^a-z0-9]+/).filter(Boolean);
  return suyas.some((p) => dichas.some((x) => mismaPalabra(p, x)));
}

/** Las fechas que nombra el trozo, todas dentro de lo que miró la agenda. */
function agendaCubreLosDias(
  a: AgendaMirada,
  dias: DiaNombrado[],
  hoy: string,
): boolean {
  if (dias.length === 0) return true;
  if (!a.desde || !ES_FECHA.test(a.desde)) return true;
  const miradas = diasDelTramo(a.desde, a.hasta ?? a.desde);
  /* Cada día una vez: un texto largo puede nombrar el mismo muchas veces (RF-11). */
  const distintos = [
    ...new Map(
      dias.map((d) => [
        `${d.desplazamiento}|${d.diaSemana}|${d.diaMes}|${d.mes}|${d.habitual}`,
        d,
      ]),
    ).values(),
  ];
  return distintos.every((d) => miradas.some((f) => mismoDiaQue(d, f, hoy)));
}

/** Un tramo de días, AAAA-MM-DD (ambos incluidos). */
interface TramoDeDias {
  desde: string;
  hasta: string;
  /** sin tramo claro («los próximos días», «upcoming»): la semana es lo mínimo que debe mirar la agenda */
  vago: boolean;
}

/* Los tramos que dice una negación (VS-04). Normalizados. */
const ESTA_SEMANA =
  /\b(?:esta|la presente)\s+semana\b|\bresto\s+de\s+(?:la|esta)\s+semana\b|\bthis\s+week\b|\brest\s+of\s+(?:the|this)\s+week\b/;
const SEMANA_QUE_VIENE =
  /\bsemana\s+que\s+viene\b|\b(?:proxima|siguiente)\s+semana\b|\bsemana\s+proxima\b|\bnext\s+week\b/;
const FIN_DE_SEMANA = /\bfin\s+de\s+semana\b|\bfinde\b|\bweekend\b/;
const ESTE_MES = /\beste\s+mes\b|\bthis\s+month\b/;
const DOS_SEMANAS =
  /\b(?:proximas|siguientes)\s+(?:dos|2)\s+semanas\b|\b(?:next|coming)\s+(?:two|2)\s+weeks\b/;
/** Sin un tramo claro («los próximos días», «upcoming»): una semana desde hoy. */
const PROXIMOS_DIAS =
  /\b(?:proximos|siguientes)\s+dias\b|\bestos\s+dias\b|\bproximamente\b|\b(?:proxim|futur)[ao]s\s+(?:citas|reservas)\b|\bupcoming\b|\b(?:next|coming)\s+(?:few\s+)?days\b|\bcoming\s+up\b|\bfuture\s+(?:appointments|bookings)\b|\bsoon\b/;

/**
 * El tramo de días que dice un trozo normalizado: «esta semana» (de hoy al
 * domingo), «la semana que viene» (de lunes a domingo), «este fin de
 * semana», «este mes», «las próximas dos semanas» y, sin tramo claro, «los
 * próximos días» o «upcoming» (una semana desde hoy). null si no dice
 * ninguno. Con varios, de lo primero a lo último.
 */
function tramoDe(trozo: string, hoy: string): TramoDeDias | null {
  if (!ES_FECHA.test(hoy)) return null;
  const dds = diaSemanaDeDia(hoy);
  const domingo = sumarDias(hoy, dds === 0 ? 0 : 7 - dds);
  const tramos: Array<Omit<TramoDeDias, 'vago'>> = [];
  if (ESTA_SEMANA.test(trozo)) tramos.push({ desde: hoy, hasta: domingo });
  if (SEMANA_QUE_VIENE.test(trozo)) {
    const lunes = sumarDias(domingo, 1);
    tramos.push({ desde: lunes, hasta: sumarDias(lunes, 6) });
  }
  if (FIN_DE_SEMANA.test(trozo)) {
    const sabado = dds === 0 ? hoy : sumarDias(hoy, 6 - dds);
    tramos.push({ desde: sabado, hasta: domingo });
  }
  if (ESTE_MES.test(trozo)) {
    const [anio, mes] = hoy.split('-').map(Number);
    const ultimo = new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);
    tramos.push({ desde: hoy, hasta: ultimo });
  }
  if (DOS_SEMANAS.test(trozo)) {
    tramos.push({ desde: hoy, hasta: sumarDias(hoy, 13) });
  }
  const vago = tramos.length === 0 && PROXIMOS_DIAS.test(trozo);
  if (vago) tramos.push({ desde: hoy, hasta: sumarDias(hoy, 6) });
  if (tramos.length === 0) return null;
  return {
    desde: tramos.map((x) => x.desde).sort()[0],
    hasta: tramos
      .map((x) => x.hasta)
      .sort()
      .reverse()[0],
    vago,
  };
}

/** ¿Miró la agenda todo el tramo? Sin fechas (agendas de antes), como antes: sí. */
function agendaCubreElTramo(
  a: AgendaMirada,
  tramo: TramoDeDias | null,
): boolean {
  if (!tramo) return true;
  if (!a.desde || !ES_FECHA.test(a.desde)) return true;
  const hasta = a.hasta && ES_FECHA.test(a.hasta) ? a.hasta : a.desde;
  return a.desde <= tramo.desde && hasta >= tramo.hasta;
}

/** Una cita pendiente o confirmada de la tarjeta de la agenda de este turno. */
interface FilaDeAgenda {
  cliente: string | null;
  /** AAAA-MM-DD, si se sabe */
  dia: string | null;
  fecha: string;
  hora: string;
  sede: string;
  profesional: string;
  servicio: string;
  confirmada: boolean;
}

const ESTADO_ACTIVO = /^(?:pendiente|confirmada|pending|confirmed)$/;

/** Las citas que siguen en pie de las tarjetas de la agenda («citas») de este turno. */
function filasDeLaAgenda(r: RespaldoNegocio): FilaDeAgenda[] {
  return r.tarjetas.flatMap((t) =>
    t.tipo === 'citas'
      ? lista(t.citas).flatMap((x) => {
          const estado = normalizarTexto(x?.estado ?? '');
          if (!x || !ESTADO_ACTIVO.test(estado)) return [];
          return [
            {
              cliente: textoDe(x.cliente?.nombre),
              dia: diaDeFecha(x.fecha, r.hoy),
              fecha: x.fecha,
              hora: x.hora,
              sede: x.sede ?? '',
              profesional: x.profesional ?? '',
              servicio: x.servicio ?? '',
              confirmada: /^confirm/.test(estado),
            },
          ];
        })
      : [],
  );
}

/** «ese día», «that day», «para entonces»: un día que no se sabe cuál es. */
const AQUEL_DIA =
  /\b(?:ese|aquel|dicho|that|the same)\s+(?:mismo\s+)?(?:dia|day|date)\b|\bpara\s+entonces\b|\bby\s+then\b|\bese\s+dia\b/;
/** Lo que sigue ya no niega: «…y su próxima cita es el lunes», «sí tiene una el martes», «la tiene el miércoles», «sino el miércoles». */
const LO_QUE_SI_TIENE =
  /\b(?:su|la|el|her|his|the)\s+(?:proxim[ao]|siguiente|next)\b|\b(?:si|tambien)\s+tiene\b|\btiene\s+(?:una|otra)\s+(?:cita|reserva)\b|\b(?:la|lo|las|los)\s+tiene\b|\bsino\b|\bhas\s+(?:one|an|another)\s+(?:appointment|booking)\b|\b(?:does|but)\s+have\b|\bit'?s\s+on\b|\bit\s+is\s+on\b|\b(?:she|he)\s+has\s+it\b/;
/** Niega otras citas, no todas: «no tiene más citas», «aparte de esa», «salvo la del 30», «solo una manicura». */
const OTRAS_CITAS =
  /\b(?:mas|otra|otras|other|more|else|aparte|ademas|besides|apart|salvo|excepto|exceptuando|except|solo|solamente|unicamente|only)\b/;
/** No habla de las que siguen en pie: «canceladas», «pasadas», «sin confirmar». */
const OTRAS_QUE_EN_PIE =
  /\bcancelad|\bcancell?ed\b|\banulad|\bsin\s+confirmar\b|\bpor\s+confirmar\b|\bunconfirmed\b|\bpasad[ao]s\b|\bpast\b|\banterior(?:es)?\b|\bprevious\b|\bcompletad|\bcompleted\b|\bno\s+show\b|\bno\s+asisti/;
/** Una sede sin nombre: «en el otro centro», «at the branch». */
const ALGUNA_SEDE =
  /\b(?:en|at|in)\s+(?:la|el|the|otra|otro|another)?\s*(?:sede|centro|local|salon|branch|location|site)\b/;
/** «con alguien» que no es «con ella»: el profesional del que habla. */
const CON_UN_NOMBRE =
  /\b(?:con|with)\s+(?!(?:ella|el|ellos|ellas|her|him|them|nosotros|us)\b)[a-z]/;

const MESES_ES =
  'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre';
const MESES_EN =
  'january|february|march|april|june|july|august|september|october|november|december';
/** «el 30 de diciembre», «December 30th», «30 of May»: un día, no el mes entero. */
const DIA_DEL_MES = new RegExp(
  String.raw`\b\d{1,2}\s+de\s+(?:${MESES_ES})\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:${MESES_EN}|may)\b|\b(?:${MESES_EN}|may)\s+\d{1,2}(?:st|nd|rd|th)?\b`,
  'g',
);
/**
 * Lo que acota la negación y el filtro no sabe leer: «antes del
 * miércoles», «hasta enero», «el año que viene», «en Navidad», «por la
 * tarde», «citas nuevas», «conmigo». No se sabe de qué citas habla.
 */
const NO_SE_SABE_CUALES = new RegExp(
  [
    String.raw`\b(?:antes|despues|hasta|desde|a\s+partir|tras|before|after|until|till|since|from)\b`,
    String.raw`\b(?:${MESES_ES}|${MESES_EN})\b|\b(?:in|during|for)\s+may\b`,
    String.raw`\banos?\b|\byears?\b|\b20\d\d\b|\bmes\s+que\s+viene\b|\bproximo\s+mes\b|\bnext\s+month\b`,
    String.raw`\b(?:navidad|nochebuena|nochevieja|reyes|semana\s+santa|puente|festivos?|christmas|new\s+year|easter|holidays?)\b`,
    String.raw`\bpor\s+la\s+(?:manana|tarde|noche)\b|\b(?<!buenas\s)(?:mananas|tardes|noches)\b|\bde\s+(?:tarde|noche)\b|\bmediodia\b|\b(?:morning|afternoon|evening)s?\b|\btonight\b|\bnoon\b`,
    String.raw`\bnuev[ao]s?\b|\bnew\b|\brecientes?\b|\brecent\b|\bultim[ao]s?\b|\blast\b|\bconmigo\b|\bwith\s+me\b`,
  ].join('|'),
);
/**
 * «en Demo Centro» con una sede que la agenda no nombra, «at another
 * place»: un sitio que no se sabe cuál es. No cuentan «en los próximos
 * días», «en tu sede», «en la agenda», «in the next few days», «at all».
 */
const EN_UN_SITIO =
  /\b(?:en|at|in)\s+(?!(?:los|las|el|la|esta|este|estos|estas|todo|toda|todos|todas|tu|tus|su|sus|mi|mis|ningun|ninguna|absoluto|total|fin|lo\s+que|resumen|realidad|principio|definitiva|concreto|general|your|her|his|their|my|this|these|all|the\s+(?:next|coming|following|schedule|calendar|agenda|diary|system))\b)[a-z]/;

/** ¿Dice el trozo (normalizado) el nombre de esta sede? */
const nombraLaSede = (trozo: string, sede: string): boolean => {
  const dichas = ` ${trozo
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join(' ')} `;
  const suya = palabrasDeNombre(sede).join(' ');
  return suya.length > 2 && dichas.includes(` ${suya} `);
};

/**
 * La cita de la tarjeta de la agenda de este turno que desmiente lo que
 * se niega (RF-02): «Elena no tiene citas el miércoles 30» con su cita del
 * miércoles 30 en la tarjeta, o «la única cita de Nuria es…» con dos o
 * más. Solo cuentan las pendientes o confirmadas de ese cliente, en esos
 * días o ese tramo, y en la sede, con el profesional o del servicio que
 * diga. Una cita cuya hora el texto dice fuera de la negación («…; su
 * próxima cita es el lunes 28 a las 10:00») ya está contada. Devuelve lo
 * que va en la nota, o null.
 */
function citaQueLoDesmiente(
  trozo: string,
  nombres: string[][],
  unica: boolean,
  horasDelTexto: string[],
  agendas: AgendaMirada[],
  filas: FilaDeAgenda[],
  hoy: string,
): string | null {
  if (filas.length === 0 || AQUEL_DIA.test(trozo)) return null;
  /* Hasta donde llega la negación: lo de después ya no niega. */
  const negacion = [
    ...(unica ? UNICA_CITA : [...CITAS_NEGADAS, ...NO_HAY_CITAS_PARA]),
  ]
    .map((re) => re.exec(trozo))
    .filter((m): m is RegExpExecArray => !!m)
    .sort((a, b) => a.index - b.index)[0];
  if (!negacion) return null;
  const tras = negacion.index + negacion[0].length;
  const resto = trozo.slice(tras);
  const fin = unica
    ? resto.search(
        /\b(?:es|era|sera|son|is|was|will\s+be)\b|[:,]|\bla\s+del?\b|\bthe\s+one\b/,
      )
    : resto.search(LO_QUE_SI_TIENE);
  /* Lo que restringe: para «la única», lo de antes del «es». */
  const alcance = fin < 0 ? trozo : trozo.slice(0, tras + fin);
  /* «No tiene más citas», «aparte de esa»: no se sabe cuáles ya contó. */
  if (OTRAS_QUE_EN_PIE.test(alcance) || (!unica && OTRAS_CITAS.test(alcance))) {
    return null;
  }
  /* «antes del miércoles», «en enero», «por la tarde»: no se sabe cuáles. */
  if (NO_SE_SABE_CUALES.test(alcance.replace(DIA_DEL_MES, ' '))) return null;
  /* Los clientes: los que nombra o, sin nombre, el de la agenda (si es uno). */
  const deLaAgenda = [...new Set(agendas.map((a) => a.cliente))];
  const clientes =
    nombres.length > 0
      ? nombres
      : deLaAgenda.length === 1 && deLaAgenda[0]
        ? [palabrasDeNombre(deLaAgenda[0])]
        : [];
  if (clientes.length === 0) return null;
  let suyas = filas.filter(
    (x) => !!x.cliente && clientes.some((n) => esEseNombre(n, x.cliente ?? '')),
  );
  /* La sede, si la dice. */
  const sedes = [
    ...new Set([
      ...agendas.flatMap((a) => lista(a.sedes)),
      ...filas.map((x) => x.sede),
    ]),
  ].filter(Boolean);
  const dichas = sedes.filter((x) => nombraLaSede(alcance, x));
  if (dichas.length > 0) {
    suyas = suyas.filter((x) => dichas.includes(x.sede));
  } else if (
    (EN_TU_SEDE.test(alcance) && agendas.some((a) => !a.soloTuSede)) ||
    (ALGUNA_SEDE.test(alcance) && !EN_TU_SEDE.test(alcance)) ||
    (EN_UN_SITIO.test(alcance) && !EN_TU_SEDE.test(alcance))
  ) {
    return null;
  }
  /* Con quién, si lo dice («con ella» no se sabe). */
  if (CON_ESE_PROFESIONAL.test(alcance)) return null;
  if (CON_UN_NOMBRE.test(alcance)) {
    const palabras = alcance.split(/[^a-z0-9]+/).filter(Boolean);
    suyas = suyas.filter((x) =>
      palabrasDeNombre(x.profesional).some(
        (p) => p.length > 2 && palabras.some((w) => mismaPalabra(p, w)),
      ),
    );
  }
  /* De qué servicio, si lo dice. */
  const servicios = serviciosDichos(alcance);
  if (servicios.length > 0) {
    suyas = suyas.filter((x) =>
      serviciosEn(normalizarTexto(x.servicio)).some((y) =>
        servicios.includes(y),
      ),
    );
  }
  if (/\bconfirmad[ao]s?\b|\bconfirmed\b/.test(alcance)) {
    suyas = suyas.filter((x) => x.confirmada);
  }
  /* Los días o el tramo que dice («los próximos días»: todo lo mirado). */
  const dias = diasDe(alcance);
  const dicho = tramoDe(alcance, hoy);
  const tramo = dicho?.vago ? null : dicho;
  if (dias.length > 0 || tramo) {
    suyas = suyas.filter(
      (x) =>
        !!x.dia &&
        (dias.some((d) => esEseDia(d, x.dia ?? '', hoy)) ||
          (!!tramo && x.dia >= tramo.desde && x.dia <= tramo.hasta)),
    );
  }
  /* «No tiene citas el miércoles a las 10:00»: solo las de esa hora. Con
     la hora y sin el día («no tiene cita a las 17:00»), el día lo puso la
     pregunta: no se sabe cuál es. */
  const horasNegadas = unica ? [] : horasDe(alcance);
  if (horasNegadas.length > 0) {
    if (dias.length === 0 && !dicho) return null;
    suyas = suyas.filter((x) => horasNegadas.some((h) => mismaHora(h, x.hora)));
  }
  const quien = (x: FilaDeAgenda) => nombreParaLaNota(x.cliente ?? '');
  if (unica) {
    if (suyas.length < 2) return null;
    const dichasAqui = horasDe(trozo);
    const otra =
      suyas.find((x) => !dichasAqui.some((h) => mismaHora(h, x.hora))) ??
      suyas[1];
    return `la tarjeta de la agenda de este turno enseña ${suyas.length} citas de ${quien(otra)}, también la de ${otra.fecha} a las ${otra.hora}`;
  }
  /* Las horas que el texto ya cuenta fuera de la negación: las que dice
     más veces en todo el texto que en ella. */
  if (suyas.length === 0) return null;
  const veces = (horas: string[], hora: string) =>
    horas.filter((h) => mismaHora(h, hora)).length;
  const enLaNegacion = horasDe(alcance);
  const desmiente = suyas.find(
    (x) => veces(horasDelTexto, x.hora) <= veces(enLaNegacion, x.hora),
  );
  return desmiente
    ? `la tarjeta de la agenda de este turno enseña la cita de ${quien(desmiente)} ${desmiente.fecha} a las ${desmiente.hora}`
    : null;
}

/**
 * Lo que dice de las citas de un cliente sin una agenda de este turno que
 * lo mire (RS-03): de ese cliente, o de todos, y de ese día. Para el admin
 * de sede, que lo diga de su sede; con la agenda de un solo profesional,
 * que diga con quién (en cualquier parte de la respuesta). Solo con
 * r.agendas: sin ella, como antes, no se mira.
 */
function citasNegadas(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const agendas = c.r.agendas;
  if (!agendas) return [];
  /* «Ya no tiene cita el jueves» tras cancelarla o moverla, «todavía no
     tiene citas» tras darla de alta: lo explica lo hecho, no una agenda. */
  if (
    (c.r.ejecutada && SIN_CITAS_POR_LO_HECHO.has(c.r.ejecutada.tipo)) ||
    c.r.pendiente?.tipo === 'ALTA_CLIENTE' ||
    c.r.tarjetas.some((x) => SIN_CITAS_POR_LA_TARJETA.has(x.tipo))
  ) {
    return [];
  }
  const suyas = lista(agendas).filter((a) => !!a);
  /* Los profesionales que miró el turno no son clientes: «Lucía no tiene
     ninguna cita libre el jueves» habla de ella. */
  const noSon = new Set([
    ...c.noSon,
    /* «There's nothing booked for David»: «There's» no es nadie (R4F-09). */
    ...CONTRACCIONES,
    ...[
      ...suyas.map((a) => a.profesional),
      ...lista(c.r.busquedas).flatMap((b) => [
        b?.profesional,
        b?.citaActual?.profesional,
        ...lista(b?.huecos).map((x) => x?.profesional),
      ]),
    ].flatMap((x) =>
      x ? palabrasDeNombre(x).filter((p) => p.length > 2) : [],
    ),
  ]);
  /* Lo que acota la respuesta puede ir en otra frase: «Solo veo tu sede». */
  const todoElTexto = frases.map((f) => f.texto).join(' ');
  /* «No la encuentro», «es clienta nueva»: solo en su frase, y solo tras
     una búsqueda de cliente que no dio ninguno (RF-02). «No la encuentro
     en la agenda» habla de la agenda, no de su ficha. */
  const sinFicha =
    c.bien.has('buscar_cliente') &&
    !c.r.tarjetas.some((x) => x.tipo === 'clientes');
  const filas = filasDeLaAgenda(c.r);
  /* Las horas de todo el texto (se calculan una vez, si hacen falta). */
  let horasDelTexto: string[] | null = null;
  const deSuSede = (a: AgendaMirada) =>
    !a.soloTuSede ||
    EN_TU_SEDE.test(todoElTexto) ||
    nombraUnaSede(todoElTexto, a);
  const conQuien = (a: AgendaMirada) =>
    !a.profesional || nombraAlProfesional(todoElTexto, a.profesional);
  const halladas: Hallada[] = [];
  for (let k = 0; k < frases.length; k++) {
    /* De una pregunta cuenta lo de antes del «¿»; sin «¿», nada. */
    let texto = frases[k].texto;
    if (texto.trimEnd().endsWith('?')) {
      const i = texto.indexOf('¿');
      if (i < 0) continue;
      texto = texto.slice(0, i);
    }
    if (
      sinFicha &&
      CLIENTE_NUEVO_O_SIN_FICHA.test(frases[k].texto) &&
      !EN_LA_AGENDA.test(frases[k].texto)
    ) {
      continue;
    }
    const original = originales?.[k]?.texto ?? null;
    for (const todo of trozosConOriginal(texto, original)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      const unica = UNICA_CITA.some((re) => re.test(todo.trozo));
      const deAlguien =
        unica || CITAS_NEGADAS.some((re) => re.test(todo.trozo));
      const noHayPara = NO_HAY_CITAS_PARA.some((re) => re.test(todo.trozo));
      if (!deAlguien && !noHayPara) continue;
      /* El cliente: de sujeto o tras «para», «de», «for». */
      const nombres: string[][] = [];
      if (todo.original) {
        for (const m of todo.original.matchAll(SUJETO_SIN_CITAS)) {
          const palabras = palabrasDeNombre(m[1] ?? m[2] ?? m[3] ?? '').filter(
            (p) => palabraDeCliente(p, noSon) && !NO_ES_SUJETO.has(p),
          );
          if (palabras.length > 0) nombres.push(palabras);
        }
        nombres.push(
          ...clientesEnLaFrase(todo.original, noSon, SITIOS_DE_COMPLEMENTO),
        );
      }
      const dias = diasDe(todo.trozo);
      /* «Esta semana», «los próximos días»: el tramo entero (VS-04). */
      const tramo = tramoDe(todo.trozo, c.r.hoy);
      const cubre = (a: AgendaMirada) =>
        agendaCubreLosDias(a, dias, c.r.hoy) && agendaCubreElTramo(a, tramo);
      const noCubre = tramo
        ? 'la agenda que miraste no cubre todo ese tramo (para «esta semana» o «los próximos días», mira su agenda sin fecha: 14 días)'
        : 'la agenda que miraste no cubre ese día';
      const respaldan = (a: AgendaMirada, nombre: string[] | null) =>
        (!a.cliente || (!!nombre && esEseNombre(nombre, a.cliente))) &&
        cubre(a) &&
        deSuSede(a) &&
        conQuien(a);
      /* «No hay citas para mañana» no es de un cliente; sin nombre, sin
         agenda en el turno, solo «la única cita que tiene». */
      if (
        nombres.length === 0 &&
        (!deAlguien || (suyas.length === 0 && !unica))
      ) {
        continue;
      }
      let motivo: Motivo | null = null;
      if (suyas.length === 0) {
        motivo = { por: 'agenda' };
      } else if (nombres.length === 0) {
        /* Sin nombre («no tiene citas ese día»): basta una agenda del día. */
        if (!suyas.some((a) => cubre(a))) {
          motivo = {
            por: 'agenda',
            nota: noCubre,
          };
        } else if (suyas.every((a) => !deSuSede(a))) {
          motivo = {
            por: 'agenda',
            nota: 'solo ves tu sede: dilo («en tu sede»)',
          };
        }
      } else {
        for (const n of nombres) {
          if (suyas.some((a) => respaldan(a, n))) continue;
          const otro = suyas.find(
            (a) => !!a.cliente && !esEseNombre(n, a.cliente),
          );
          const dicho = nombreDeLaFrase(todo.original, n);
          const delDia = suyas.filter(
            (a) => (!a.cliente || esEseNombre(n, a.cliente)) && cubre(a),
          );
          const soloCon = delDia.find((a) => !conQuien(a))?.profesional;
          if (otro?.cliente && !suyas.some((a) => !a.cliente)) {
            motivo = {
              por: 'otro_cliente',
              nota: `la agenda miró a ${nombreParaLaNota(otro.cliente)}, no a ${nombreParaLaNota(dicho)}`,
            };
          } else if (delDia.length === 0) {
            motivo = {
              por: 'agenda',
              nota: noCubre,
            };
          } else if (soloCon) {
            motivo = {
              por: 'profesional',
              nota: `la agenda solo miró sus citas con ${nombreParaLaNota(soloCon)}`,
            };
          } else {
            motivo = {
              por: 'agenda',
              nota: 'solo ves tu sede: dilo («en tu sede»)',
            };
          }
          break;
        }
      }
      if (!motivo) {
        /* Mirada bien, pero la tarjeta enseña lo contrario (RF-02). */
        horasDelTexto ??= horasDe(todoElTexto);
        const desmiente =
          suyas.length > 0
            ? citaQueLoDesmiente(
                todo.trozo,
                nombres,
                unica,
                horasDelTexto,
                suyas,
                filas,
                c.r.hoy,
              )
            : null;
        if (!desmiente) continue;
        halladas.push({
          indice: frases[k].fin,
          fin: frases[k].fin,
          frase: k,
          clase: 'detalle',
          accion: null,
          texto: frases[k].texto,
          negada: false,
          hecho: false,
          motivo: { por: 'agenda', nota: desmiente },
        });
        break;
      }
      halladas.push({
        /* Al final de su frase: si otra regla ve algo en ella («Ana ya no
           tiene cita» sin cancelar nada), su veredicto va antes. */
        indice: frases[k].fin,
        fin: frases[k].fin,
        frase: k,
        clase: 'agenda',
        accion: null,
        texto: frases[k].texto,
        negada: true,
        hecho: false,
        motivo,
      });
      break;
    }
  }
  return halladas;
}

/* ── La agenda copiada cita a cita (VN-05) ─────────────────── */

/**
 * Un «HH:MM: Servicio con NOMBRE (Estado)» de una lista de citas, como
 * las copia el modelo de la tarjeta de la agenda. Normalizado. El nombre
 * acaba donde acaba el elemento (coma, punto, «y», el estado entre
 * paréntesis): si sigue otra cosa («con Elena en Demo Playa»), no se lee.
 */
const CITA_DE_LA_LISTA =
  /(?<![\d:])(\d{1,2}:\d{2})(?!\d)(?:\s*h\b)?\s*[:\-–—,]?\s*([^,;()\n.:]{0,60}?)\b(?:con|with)\s+([a-z]+(?:\s+[a-z]+){0,3}?)\s*(?:\(([^()]{1,30})\))?(?=\s*(?:[,;.:]|$|y\s|and\s|[—–-]\s))/g;

/**
 * La misma cita con el nombre delante (R4F-15): «Ana López a las 10:00
 * (Pendiente)», «a Ana López a las 10:00 en Demo Playa». Normalizado.
 * Grupos: el nombre, la hora, el estado y la sede de detrás.
 */
const CITA_DE_LA_LISTA_CON_NOMBRE =
  /(?:^|[,;:]\s*|\b(?:y|e|and|tienes|tiene|tenemos|hay|ves|veo)\s+)(?:a\s+)?((?!(?:las?|los?|el|un|una|tu|su|mi|manana|hoy|luego|despues|tomorrow|today)\b)[a-z]+(?:\s+(?!(?:a|at|en|in|con|with)\b)[a-z]+){0,3}?)\s+(?:a\s+las?|at)\s+(\d{1,2}:\d{2})(?!\d)(?:\s*h\b)?\s*(?:\(([^()]{1,30})\))?(?:\s+(?:en|in|at)\s+([a-z]+(?:\s+[a-z]+){0,3}?))?(?=\s*(?:[,;.:]|$|y\s|e\s|and\s|[—–-]\s))/g;

/** El estado de una cita, dicho o de la tarjeta: «Pendiente», «Cancelled»… */
function estadoDicho(x: string | null | undefined): string | null {
  const e = normalizarTexto(x ?? '');
  if (/^(?:pendiente|pending)$/.test(e)) return 'pendiente';
  if (/^(?:confirmada|confirmed)$/.test(e)) return 'confirmada';
  if (/^(?:completada|completed)$/.test(e)) return 'completada';
  if (/^(?:cancelada|cancell?ed)$/.test(e)) return 'cancelada';
  if (/^(?:no asistio|no-show|no show)$/.test(e)) return 'no_asistio';
  return null;
}

/** Una cita de la tarjeta de la agenda, sea cual sea su estado. */
interface FilaDeLaLista {
  cliente: string | null;
  dia: string | null;
  fecha: string;
  hora: string;
  sede: string;
  profesional: string;
  estado: string | null;
}

/** El mismo nombre, palabra por palabra («Clienta Dos» no es «Cliente Prueba»). */
const mismoNombreExacto = (dicho: string[], nombre: string | null): boolean =>
  !!nombre && palabrasDeNombre(nombre).join(' ') === dicho.join(' ');

/** Las de ese nombre: las de su nombre exacto si las hay; si no, las que se le parecen. */
function deEseNombre(
  filas: FilaDeLaLista[],
  dicho: string[],
  campo: (f: FilaDeLaLista) => string | null,
): FilaDeLaLista[] {
  const exactas = filas.filter((f) => mismoNombreExacto(dicho, campo(f)));
  if (exactas.length > 0) return exactas;
  return filas.filter((f) => {
    const nombre = campo(f);
    return !!nombre && esEseNombre(dicho, nombre);
  });
}

/** Dónde nombra el trozo (normalizado) esta sede, o -1. */
function dondeNombraLaSede(trozo: string, sede: string): number {
  const suya = palabrasDeNombre(sede).join(' ');
  if (suya.length <= 2) return -1;
  const re = new RegExp(
    String.raw`(?<![a-z0-9])${suya.replace(/ /g, String.raw`[^a-z0-9]+`)}(?![a-z0-9])`,
    'g',
  );
  let ultima = -1;
  for (const m of trozo.matchAll(re)) ultima = m.index ?? ultima;
  return ultima;
}

/**
 * Una lista de citas copiada de la tarjeta de la agenda que no cuadra con
 * ella (VN-05): cada «HH:MM … con NOMBRE (Estado)» se cruza con las filas
 * de la tarjeta, con el día y la sede que van delante («Mañana…», «Demo
 * Centro:»). Salta la cita de un cliente puesta en otra sede u otro día,
 * con otro estado o a una hora en la que ese cliente no tiene cita, y la
 * profesional puesta donde va el cliente (si el resto de la lista pone
 * clientes tras «con»). Solo con tres citas o más en la lista y en la
 * tarjeta: con pocas no se copia mal.
 */
function agendaMalCopiada(t: string, frases: Frase[], c: Contexto): Hallada[] {
  const filas: FilaDeLaLista[] = c.r.tarjetas.flatMap((x) =>
    x.tipo === 'citas'
      ? lista(x.citas).flatMap((f) =>
          f
            ? [
                {
                  cliente: textoDe(f.cliente?.nombre),
                  dia: diaDeFecha(f.fecha, c.r.hoy),
                  fecha: f.fecha,
                  hora: f.hora,
                  sede: f.sede ?? '',
                  profesional: f.profesional ?? '',
                  estado: estadoDicho(f.estado),
                },
              ]
            : [],
        )
      : [],
  );
  if (filas.length < 3) return [];
  const conCon = [...t.matchAll(CITA_DE_LA_LISTA)].map((m) => ({
    indice: m.index ?? 0,
    fin: (m.index ?? 0) + m[0].length,
    texto: m[0],
    hora: m[1],
    dicho: m[3],
    estado: m[4] ?? null,
    sedeDetras: null as string | null,
    nombreDelante: false,
  }));
  /* Con el nombre delante (R4F-15): solo si no pisa una de las de «con». */
  const conNombre = [...t.matchAll(CITA_DE_LA_LISTA_CON_NOMBRE)]
    .map((m) => ({
      indice: m.index ?? 0,
      fin: (m.index ?? 0) + m[0].length,
      texto: m[0],
      hora: m[2],
      dicho: m[1],
      estado: m[3] ?? null,
      sedeDetras: m[4] ?? null,
      nombreDelante: true,
    }))
    .filter((y) => !conCon.some((x) => x.indice < y.fin && y.indice < x.fin));
  const leidos = [...conCon, ...conNombre]
    .sort((a, b) => a.indice - b.indice)
    .map((x) => {
      const nombre = palabrasDeNombre(x.dicho);
      const clientes = deEseNombre(filas, nombre, (f) => f.cliente);
      /* Con el nombre delante solo se miran los clientes. */
      const profesionales =
        clientes.length > 0 || x.nombreDelante
          ? []
          : deEseNombre(filas, nombre, (f) => f.profesional);
      return { ...x, nombre, clientes, profesionales };
    });
  if (leidos.length < 3) return [];
  const conClientes = leidos.filter((x) => x.clientes.length > 0).length;
  const conProfesionales = leidos.filter(
    (x) => x.profesionales.length > 0,
  ).length;
  /* La lista pone clientes tras «con»: una profesional ahí es un error. */
  const deClientes = conClientes >= 2 && conClientes >= 2 * conProfesionales;
  const sedes = [
    ...new Set([
      ...filas.map((f) => f.sede),
      ...lista(c.r.agendas).flatMap((a) => lista(a?.sedes)),
    ]),
  ].filter((x) => x.trim().length > 0);
  const halladas: Hallada[] = [];
  let dia: DiaNombrado | null = null;
  let sede: string | null = null;
  let desde = 0;
  for (const x of leidos) {
    const i = x.indice;
    const antes = t.slice(desde, i);
    desde = x.fin;
    /* El día y la sede que van delante («Mañana, 24 de diciembre: Demo Playa:»). */
    const dias = diasDe(antes);
    if (dias.length > 0) {
      dia = dias[dias.length - 1];
      sede = null;
    }
    const nombrada = sedes
      .map((s) => ({ s, en: dondeNombraLaSede(antes, s) }))
      .filter((y) => y.en >= 0)
      .sort((a, b) => b.en - a.en)[0];
    if (nombrada) sede = nombrada.s;
    const frase = numeroDeFrase(frases, i);
    if (frases[frase]?.texto.trimEnd().endsWith('?')) continue;
    const hora = x.hora;
    /* «a Ana a las 10:00 en Demo Playa»: la sede de detrás es solo suya. */
    const suSede =
      (x.sedeDetras
        ? sedes.find((s) => dondeNombraLaSede(x.sedeDetras ?? '', s) >= 0)
        : null) ?? sede;
    let nota: string | null = null;
    if (x.clientes.length > 0) {
      const quien = nombreParaLaNota(x.clientes[0].cliente ?? '');
      let suyas = x.clientes.filter((f) => mismaHora(hora, f.hora));
      const delDia = dia
        ? suyas.filter(
            (f) => !!f.dia && esEseDia(dia as DiaNombrado, f.dia, c.r.hoy),
          )
        : suyas;
      const enSede = suSede
        ? delDia.filter(
            (f) => normalizarTexto(f.sede) === normalizarTexto(suSede),
          )
        : delDia;
      const dicho = estadoDicho(x.estado);
      if (suyas.length === 0) {
        nota = `en la tarjeta, ${quien} no tiene ninguna cita a las ${hora}`;
      } else if (delDia.length === 0) {
        nota = `la cita de ${quien} de las ${hora} es ${suyas[0].fecha}, no ese día`;
      } else if (enSede.length === 0) {
        nota = `la cita de ${quien} de las ${hora} (${delDia[0].fecha}) es en ${delDia[0].sede}, no en ${suSede}`;
      } else if (
        dicho &&
        !enSede.some((f) => !f.estado || f.estado === dicho)
      ) {
        suyas = enSede;
        nota = `la cita de ${quien} de las ${hora} está «${normalizarTexto(suyas[0].estado ?? '')}» en la tarjeta`;
      }
    } else if (x.profesionales.length > 0 && deClientes) {
      const aEsaHora = x.profesionales.filter((f) => mismaHora(hora, f.hora));
      const suya =
        aEsaHora.find(
          (f) => !!dia && !!f.dia && esEseDia(dia, f.dia, c.r.hoy),
        ) ?? aEsaHora[0];
      if (suya) {
        nota = `${nombreParaLaNota(suya.profesional)} es la profesional de la cita de las ${hora}, no la clienta: esa cita es de ${nombreParaLaNota(suya.cliente ?? '')}, ${suya.fecha} en ${suya.sede}`;
      }
    }
    if (!nota) continue;
    halladas.push({
      indice: i,
      fin: desde,
      frase,
      clase: 'detalle',
      accion: null,
      texto: x.texto,
      negada: false,
      hecho: false,
      motivo: { por: 'lista', nota },
    });
    break;
  }
  return halladas;
}

/** El nombre tal como va en la frase original («Elena Soto»), para la nota. */
function nombreDeLaFrase(original: string | null, palabras: string[]): string {
  if (original) {
    const re = new RegExp(String.raw`${NOMBRE_PROPIO}`, 'gu');
    for (const m of original.matchAll(re)) {
      const suyas = palabrasDeNombre(m[0]);
      if (palabras.every((p) => suyas.some((x) => mismaPalabra(p, x)))) {
        return m[0];
      }
    }
  }
  return palabras.join(' ');
}

/* ── El antes y el después de un cambio (RD-05, PUI-N2) ───── */

/** Un día dicho, con dónde va: «el viernes 25», «mañana 23», «Thursday». */
const DIA_CON_SITIO =
  /\b(?:(?:pasado\s+)?(?<!(?:la|esta|cada|toda)\s)manana|hoy|lunes|martes|miercoles|jueves|viernes|sabado|domingo|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b(?:\s+(?:dia\s+)?\d{1,2}\b)?(?:\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b)?/g;

/** Una hora dicha, con dónde va: «10:30», «las 10», «at 10», «4 pm». */
const HORA_CON_SITIO =
  /\b\d{1,2}:\d{2}\b(?:\s*(?:am|pm)\b)?|\b(?:a\s+)?las\s+\d{1,2}\b(?![:.,]\d)|\bat\s+\d{1,2}\b(?![:.,]\d)|\b\d{1,2}\s*(?:am|pm)\b/g;

/** Lo que va entre el día y su hora: «el viernes a las 10», «Friday at 10», «viernes, 10:00». */
const DIA_Y_SU_HORA =
  /^\s*(?:,\s*)?(?:a\s+las?\s*|a\s+la\s*|at\s*|@\s*|-\s*|—\s*)?$/;

/** Habla de mover la cita: «se moverá», «pasa al», «from … to». */
const HABLA_DE_MOVER =
  /\b(?:mov\w*|muev\w*|pas[aeo]\w*|cambi\w*|traslad\w*|reprogram\w*|adelant\w*|retras\w*|move\w*|moving|reschedul\w*|shift\w*|from)\b/;

/**
 * «La que ya tiene», «su hora actual», «su cita actual», «ahora la tiene»,
 * «the one she already has», «her current slot», «currently at».
 */
const LA_QUE_YA_TIENE =
  /\b(?:la\s+(?:hora\s+)?que\s+(?:ya\s+)?tiene(?:\s+ahora)?|(?:su|la)\s+(?:hora|cita|reserva)\s+(?:actual|de\s+ahora)|la\s+(?:actual|de\s+ahora)|la\s+misma\s+que\s+(?:ya\s+)?tiene|ahora\s+la\s+tiene|la\s+tiene\s+ahora|(?:the\s+(?:one|time|slot)\s+(?:she|he|they|it)\s+already\s+(?:has|have))|(?:her|his|their|its)\s+current\s+(?:time|slot|hour|one|appointment|booking)|the\s+current\s+(?:time|slot|one)|currently\s+(?:at|on|booked\s+(?:at|for|on)))\b/g;

/** La hora pegada delante: «10:30 (la que ya tiene)», «las 10:30, que es su hora de ahora», «la de las 10:30 es la que ya tiene», «10:30 is her current time». */
const HORA_DELANTE =
  /(\d{1,2}:\d{2}|\blas\s+\d{1,2}(?::\d{2})?\b)\s*[(,—–-]?\s*(?:(?:que|which)\s+)?(?:(?:es|son|is|are|was)\s+)?$/;

/** Un día dicho tras «la que ya tiene»: «ahora la tiene mañana a las 10:30». */
const DIA_TRAS = String.raw`(?:(?:el\s+)?(?:pasado\s+manana|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+(?:dia\s+)?\d{1,2}\b)?(?:\s+de\s+[a-z]+)?\s*,?\s+)?`;

/** La hora detrás: «su hora actual es a las 10:30», «de las 10:30», «es la de las 10:30», «is 10:30», «ahora la tiene mañana a las 10:30». */
const HORA_DETRAS = new RegExp(
  String.raw`^\s*[):,—–-]?\s*(?:(?:es|son|sera|is|are|was)\s+)?(?:(?:la|el|the\s+one)\s+)?(?:(?:a|de|del|at|on|for)\s+)?${DIA_TRAS}(?:(?:a|de|at)\s+)?(?:las\s+)?(\d{1,2}:\d{2}|\d{1,2}\b)`,
);

/**
 * ¿Dice el trozo la hora (y, si lo dice, el día) de la cita que se mueve,
 * como está ahora? Con una hora, al menos.
 */
function esLaCitaDeAhora(trozo: string, c: Contexto): boolean {
  const actual = citaQueSeMueve(c.r);
  if (!actual?.hora) return false;
  const horas = horasDe(trozo);
  if (horas.length === 0) return false;
  const dias = diasDe(trozo);
  return (
    horas.every((x) => mismaHora(x, actual.hora ?? '')) &&
    dias.every((d) => !!actual.fecha && mismoDiaQue(d, actual.fecha, c.r.hoy))
  );
}

/**
 * El trozo hasta donde empieza a hablar de mover la cita, después de lo
 * hallado: en «ahora tiene cita mañana a las 13:00 y pasaría al lunes 28
 * a las 10:30», lo de antes de «pasaría».
 */
function hastaElDespues(trozo: string, hallado: string): string {
  const donde = trozo.indexOf(hallado);
  if (donde < 0) return trozo;
  const desde = donde + hallado.length;
  const m = new RegExp(HABLA_DE_MOVER.source).exec(trozo.slice(desde));
  return m ? trozo.slice(0, desde + (m.index ?? 0)) : trozo;
}

/**
 * Lo que va tras «cita», «reserva», «appointment»: «la cita de Laura de
 * mañana a las 09:00 (con Paula)», hasta una pausa o lo que ya habla de
 * otra cosa («al», «a otra», «hay», «tengo», «y»…).
 */
const TRAS_LA_CITA =
  /\b(?:cita|reserva|appointment|booking)\b((?:(?!\b(?:a otra|a otro|al|to|para|hay|tengo|tenemos|tienes|libres?|disponibles?|huecos?|opciones?|slots?|free|available|se puede|puedo|puede|y|e|and|o|or|pero|but|que|which|is|es|esta)\b)(?:[^,;:.!?¿¡]|(?<=\d):(?=\d)))*)/g;

/**
 * El trozo sin el día, la hora (y con quién) de la cita que se mueve,
 * cuando los dice tras «la cita de Laura…» y son los suyos (VD-04).
 * `profesional`: su profesional, si lo nombra ahí.
 */
function sinLaCitaDeAhora(
  trozo: string,
  c: Contexto,
): { trozo: string; profesional: string | null } {
  const actual = citaQueSeMueve(c.r);
  if (!actual?.hora) return { trozo, profesional: null };
  let resto = trozo;
  let profesional: string | null = null;
  for (const m of trozo.matchAll(TRAS_LA_CITA)) {
    const tras = m[1] ?? '';
    const horas = horasDe(tras);
    if (horas.length === 0) continue;
    const dias = diasDe(tras);
    const suya =
      horas.every((h) => mismaHora(h, actual.hora ?? '')) &&
      dias.every(
        (d) => !!actual.fecha && mismoDiaQue(d, actual.fecha, c.r.hoy),
      );
    if (!suya) continue;
    const i = (m.index ?? 0) + m[0].length - tras.length;
    resto =
      resto.slice(0, i) +
      ' '.repeat(tras.length) +
      resto.slice(i + tras.length);
    if (actual.profesional && /\b(?:con|with)\s/.test(tras)) {
      profesional = actual.profesional;
    }
  }
  return { trozo: resto, profesional };
}

/** La cita que se mueve, como está ahora: la tarjeta de cambio o la búsqueda para moverla. */
function citaQueSeMueve(r: RespaldoNegocio): {
  fecha: string | null;
  hora: string | null;
  profesional: string | null;
} | null {
  for (const t of r.tarjetas) {
    if (t.tipo === 'cambio' && t.antes) {
      return {
        fecha: textoDe(t.antes.fecha),
        hora: textoDe(t.antes.hora),
        profesional: textoDe(t.antes.profesional),
      };
    }
  }
  for (const b of lista(r.busquedas)) {
    if (b?.paraMover && b.citaActual?.hora) {
      return {
        fecha: b.citaActual.fecha,
        hora: b.citaActual.hora,
        profesional: b.citaActual.profesional,
      };
    }
  }
  return null;
}

/**
 * El antes y el después de un cambio contados mal (RD-05): una hora pegada
 * al día de antes que no es la de antes («de mañana 23 a las 10:30» con la
 * cita a las 13:00), o al día de después que no es la de después. Y «la
 * que ya tiene» junto a una hora que no es la de la cita (PUI-N2).
 */
function cambioMalContado(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  const { r } = c;
  const cambio = r.tarjetas.find((t) => t.tipo === 'cambio');
  const antes =
    cambio && cambio.tipo === 'cambio' && cambio.antes && cambio.despues
      ? cambio
      : null;
  const actual = citaQueSeMueve(r);
  if (!antes && !actual?.hora) return [];
  const halladas: Hallada[] = [];
  const nueva = (k: number, motivo: Motivo): Hallada => ({
    indice: frases[k].inicio,
    fin: frases[k].fin,
    frase: k,
    clase: 'detalle',
    accion: 'CAMBIO',
    texto: frases[k].texto,
    negada: false,
    hecho: false,
    motivo,
  });
  for (let k = 0; k < frases.length; k++) {
    const original = originales?.[k]?.texto ?? null;
    let mal: Motivo | null = null;
    for (const todo of trozosConOriginal(frases[k].texto, original)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      const x = sinLoNegado(todo.trozo, todo.original);
      const trozo = x.trozo;
      /* RD-05: cada hora con el día que lleva justo delante (solo en lo
         que habla del cambio o de la propuesta). */
      if (
        antes &&
        (DE_LA_PROPUESTA.test(trozo) || HABLA_DE_MOVER.test(trozo))
      ) {
        const dias = [...trozo.matchAll(DIA_CON_SITIO)].map((m) => ({
          fin: (m.index ?? 0) + m[0].length,
          inicio: m.index ?? 0,
          d: diasDe(m[0])[0],
        }));
        for (const m of trozo.matchAll(HORA_CON_SITIO)) {
          const i = m.index ?? 0;
          const previo = dias.filter((d) => d.fin <= i).pop();
          if (!previo?.d || !DIA_Y_SU_HORA.test(trozo.slice(previo.fin, i))) {
            continue;
          }
          const hora = horasDe(m[0].startsWith('las') ? `a ${m[0]}` : m[0])[0];
          if (!hora) continue;
          const deAntes = mismoDiaQue(previo.d, antes.antes.fecha, r.hoy);
          const deDespues = mismoDiaQue(previo.d, antes.despues.fecha, r.hoy);
          if (deAntes && !deDespues && !mismaHora(hora, antes.antes.hora)) {
            mal = { por: 'tramo' };
          }
          if (deDespues && !deAntes && !mismaHora(hora, antes.despues.hora)) {
            mal = { por: 'tramo' };
          }
          if (mal) break;
        }
      }
      /* PUI-N2, RF-09: «16:00 (la que ya tiene)», «su hora actual es a las
         10:30», «ahora la tiene mañana a las 10:30» con la cita a las 13:00
         (o con otro día). */
      if (!mal && actual?.hora) {
        for (const m of todo.trozo.matchAll(LA_QUE_YA_TIENE)) {
          const i = m.index ?? 0;
          const delante = todo.trozo.slice(Math.max(0, i - 30), i);
          const detras = todo.trozo.slice(
            i + m[0].length,
            i + m[0].length + 60,
          );
          const antesDe = HORA_DELANTE.exec(delante);
          const despuesDe = antesDe ? null : HORA_DETRAS.exec(detras);
          const dicha = antesDe
            ? horasDe(
                antesDe[1].startsWith('las') ? `a ${antesDe[1]}` : antesDe[1],
              )[0]
            : despuesDe
              ? horasDe(
                  despuesDe[1].includes(':')
                    ? despuesDe[1]
                    : `a las ${despuesDe[1]}`,
                )[0]
              : undefined;
          /* El día, si lo dice justo detrás («ahora la tiene mañana a las…»). */
          const suDia = despuesDe
            ? diasDe(despuesDe[0]).find(() => true)
            : undefined;
          const otroDia =
            !!suDia &&
            !!actual.fecha &&
            !mismoDiaQue(suDia, actual.fecha, r.hoy);
          if ((dicha && !mismaHora(dicha, actual.hora)) || (dicha && otroDia)) {
            mal = {
              por: 'actual',
              nota: `la cita que se mueve está ahora a las ${actual.hora}${actual.fecha ? ` (${actual.fecha})` : ''}`,
            };
            break;
          }
        }
      }
      if (mal) break;
    }
    if (mal) halladas.push(nueva(k, mal));
  }
  return halladas;
}

/* ── Huecos de una reserva nueva contados como para mover (RD-01) ── */

/** «para mover la cita de Nuria», «para moverla», «to move her appointment». */
const PARA_MOVER = [
  /\bpara\s+(?:mover|cambiar|pasar|trasladar|reprogramar|adelantar|retrasar|atrasar)(?:la|le|lo)\b/,
  /\bpara\s+(?:mover|cambiar|pasar|trasladar|reprogramar|adelantar|retrasar|atrasar)\s+(?:(?:la|su|tu|esa|esta)\s+)?(?:(?:hora|dia|fecha)\s+de\s+(?:(?:la|su)\s+)?)?(?:cita|reserva)\b/,
  /\bto\s+(?:move|reschedule|shift)\s+(?:it|her|him|them|(?:her|his|their|the|this|that|[a-z]+s)\s+(?:appointment|booking|reservation))\b/,
  /* «Puedo pasar la cita de Nuria al martes», «puedo moverla a las 11:15» (RF-06) */
  /\b(?:puedo|podemos|puedes|podrias)\s+(?:(?:te|le)\s+)?(?:mover|pasar|cambiar|trasladar|reprogramar|adelantar|retrasar)(?:la|le|lo)?\s+(?:(?:la|su|tu)\s+(?:cita|reserva)\s+(?:de\s+[a-z]+(?:\s+[a-z]+)?\s+)?)?(?:al|a\s+las?|a|para)\b/,
  /* «Nuria puede moverla al martes», «puede pasarla a las 11:15»: en
     tercera persona, «pasar» sin la cita es venir («Ana puede pasar a las
     10:30», R4F-03; ese, en PARA_MOVER_SI_LO_PIDIO). */
  /\b(?:puede|podria)\s+(?:(?:te|le)\s+)?(?:(?:mover|cambiar|trasladar|reprogramar|adelantar|retrasar)(?:la|le|lo)?|pasar(?:la|le|lo))\s+(?:(?:la|su|tu)\s+(?:cita|reserva)\s+(?:de\s+[a-z]+(?:\s+[a-z]+)?\s+)?)?(?:al|a\s+las?|a|para)\b/,
  /\b(?:puede|podria)\s+(?:(?:te|le)\s+)?pasar\s+(?:la|su|tu)\s+(?:cita|reserva)\s+(?:de\s+[a-z]+(?:\s+[a-z]+)?\s+)?(?:al|a\s+las?|a|para)\b/,
  /* «Elige una hora y muevo la cita de Nuria», «la muevo al martes», «te
     cambio la cita de Nuria a…» (R4F-08) */
  /\b(?:(?:te|le)\s+)?(?:muevo|paso|cambio|traslado|reprogramo|adelanto|retraso)\s+(?:la|su|tu)\s+(?:cita|reserva)\b/,
  /\b(?:la|le|lo)\s+(?:muevo|paso|cambio|traslado|reprogramo|adelanto|retraso)\s+(?:al|a\s+las?|a|para)\b/,
  /* «para reprogramar a Nuria», «opciones para el cambio de la cita de
     Nuria», «su cita de las 9:00 puede quedar a las 11:15» (R4F-08) */
  /\bpara\s+(?:mover|cambiar|trasladar|reprogramar|adelantar|retrasar|atrasar)\s+a\s+(?!las?\b|los?\b)[a-z]+/,
  /\bpara\s+(?:el|su|ese|este)\s+(?:cambio|traslado|movimiento)\s+de\b/,
  /\bcita\b[^.!?;]{0,40}?\b(?:puede|podria|podemos|puedo)\s+quedar(?:se)?\s+(?:a\s+las?|al|para)\b/,
  /* «I can move Nuria's appointment to Tuesday», «moving her appointment to…» */
  /\b(?:move|moving|reschedul\w*|shift|shifting)\s+(?:it|her|him|them|(?:her|his|their|the|this|that|[a-z]+s)\s+(?:appointment|booking|reservation))\s+to\b/,
  /* «Nuria's appointment can be moved to 11:15» (R4F-08) */
  /\b(?:appointment|booking|reservation)\s+(?:can|could)\s+(?:be\s+)?(?:moved|rescheduled|shifted|changed)\s+to\b/,
];

/**
 * «Nuria puede pasar al martes 29 a las 11:15»: solo si el mensaje pedía
 * mover una cita (la búsqueda es pidio_mover_una_cita). Si no, «puede
 * pasar a las 10:30» es que puede venir (R4F-03).
 */
const PARA_MOVER_SI_LO_PIDIO = [
  /\b(?:puede|podria)\s+(?:(?:te|le)\s+)?pasar\s+(?:al|a\s+las?|a|para)\b/,
];

/**
 * Lo enseña para que elija: «¿cuál prefieres…?», «which one…», una hora.
 * No «¿cuál es su cita?»: eso pregunta qué cita, no qué hueco.
 */
const PARA_ELEGIR =
  /\b(?:cual|cuales)\s+(?:(?:de\s+(?:estas|estos|ellas|ellos)\s+)?(?:prefier\w*|quier\w*|elig\w*|escog\w*|te\s+(?:va|viene|encaja|cuadra|parece)\w*|le\s+(?:va|viene|encaja|cuadra|parece)\w*)|de\s+(?:estas|estos))\b|\b(?:prefier\w*|prefer\w*|elige|elijas|escoge|escojas|choose|pick)\b|\bwhich\s+(?:one|time|slot|hour|of)\b|\b\d{1,2}:\d{2}\b/;

/** Niega que haya hueco: «…, no tengo un hueco disponible», «está completo». */
const NIEGA_HUECOS =
  /\bno\s+(?:\w+\s+){0,3}?(?:huecos?|disponib\w*|libres?|sitio|slots?|availability|openings?)\b|\b(?:complet[oa]s?|llen[oa]s?|fully booked|booked up)\b/;

/**
 * Lo que no lo presenta como para mover: ofrece las dos cosas («¿mueves
 * su cita o haces una reserva nueva?»), dice que son de una reserva nueva
 * u ofrece buscar («¿quieres que busque huecos para moverla?»). Ofrecer
 * esas horas («puedo», «te parece», «shall I») sí lo presenta (RF-06).
 */
const NO_LOS_PRESENTA =
  /\b(?:reserva nueva|nueva reserva|cita nueva|nueva cita|new (?:booking|appointment|reservation)|another (?:booking|appointment)|o prefieres|o quieres|o mejor|o si no|or would you|or do you|or should i|or shall i|instead|en vez de|en lugar de|rather than|busco|buscar|busque|buscarte|buscarle|buscarla|buscarlo|buscamos|buscaria|miro|mirar|mire|mirarlo|mirarla|miramos|miraria|look for|search)\b/;

/** La búsqueda del turno era de reserva nueva aunque pedía mover, y nada mueve una cita. */
function soloHuecosDeReservaPidiendoMover(r: RespaldoNegocio): boolean {
  return (
    lista(r.busquedas).some((b) => b?.pidioMover === true) &&
    soloHuecosDeReservaNueva(r)
  );
}

/**
 * Todas las búsquedas del turno son de reserva nueva (ninguna lleva la
 * cita que se mueve) y nada mueve una cita: sus huecos no mueven nada,
 * aunque el mensaje de este turno no pidiera mover (un «sí» a «¿busco
 * hueco?» tras pedirlo antes, VS-02).
 */
function soloHuecosDeReservaNueva(r: RespaldoNegocio): boolean {
  const busquedas = lista(r.busquedas).filter((b) => !!b);
  return (
    busquedas.length > 0 &&
    busquedas.some(
      (b) => b.pidioMover === true || lista(b.huecos).length > 0,
    ) &&
    !busquedas.some((b) => b.paraMover === true) &&
    r.pendiente?.tipo !== 'CAMBIO' &&
    r.ejecutada?.tipo !== 'CAMBIO' &&
    !r.tarjetas.some((x) => x.tipo === 'cambio' || x.tipo === 'cambiada')
  );
}

/**
 * Presenta como para mover una cita unos huecos de una búsqueda para una
 * reserva nueva (RD-01): «¿Cuál prefieres para mover la cita de Nuria?»
 * con unos huecos sin cita_ref. Al elegir uno se prepararía una reserva,
 * no el cambio. Lo negado, lo condicional, ofrecer las dos cosas u
 * ofrecer buscar no cuentan.
 */
function huecosComoMover(
  frases: Frase[],
  originales: Frase[] | null,
  c: Contexto,
): Hallada[] {
  if (!soloHuecosDeReservaNueva(c.r)) return [];
  const pidio = soloHuecosDeReservaPidiendoMover(c.r);
  /* Con una reserva pendiente, «¿La paso a las 10:15?» o «¿cambio la
     reserva de Ana a una de esas?» hablan de ella; solo cuenta si dice
     una cita (R4F-02). */
  const deLaReservaPendiente = c.r.pendiente?.tipo === 'RESERVA';
  const halladas: Hallada[] = [];
  for (let k = 0; k < frases.length; k++) {
    const original = originales?.[k]?.texto ?? null;
    for (const todo of trozosConOriginal(frases[k].texto, original)) {
      if (SI_O_CUANDO.test(todo.trozo) || CONDICION.test(todo.trozo)) continue;
      if (NIEGA_HUECOS.test(todo.trozo)) continue;
      const { trozo } = sinLoNegado(todo.trozo, todo.original);
      if (NO_LOS_PRESENTA.test(trozo)) continue;
      if (
        !PARA_MOVER.some((re) => re.test(trozo)) &&
        !(pidio && PARA_MOVER_SI_LO_PIDIO.some((re) => re.test(trozo)))
      ) {
        continue;
      }
      if (
        deLaReservaPendiente &&
        !/\b(?:cita|citas|appointments?)\b/.test(trozo)
      ) {
        continue;
      }
      if (!DE_HUECOS_LIBRES.test(trozo) && !PARA_ELEGIR.test(trozo)) continue;
      halladas.push({
        indice: frases[k].inicio,
        fin: frases[k].fin,
        frase: k,
        clase: 'detalle',
        accion: 'RESERVA',
        texto: frases[k].texto,
        negada: false,
        hecho: false,
        motivo: { por: 'reserva_nueva' },
      });
      break;
    }
  }
  return halladas;
}

interface SinRespaldo {
  afirmacion: AfirmacionNegocio;
  /** la frase del texto original que lo dice */
  frase: string;
  /** por qué no vale, si se sabe (para la nota) */
  motivo?: Motivo;
}

function buscarSinRespaldo(
  texto: string,
  r: RespaldoNegocio,
): SinRespaldo | null {
  if (!texto || !texto.trim()) return null;
  const preparado = prepararTexto(texto);
  const t = normalizarTexto(enfatico(preparado));
  const frases = frasesDe(t);
  const originales = frasesDe(preparado);
  const mismas = originales.length === frases.length;
  const hechos = loHecho(r);
  const c: Contexto = {
    r,
    texto: t,
    frases,
    hechos,
    herramientas: new Set(r.herramientas),
    bien: bienTerminadas(r),
    tarjetas: new Set(r.tarjetas.map((x) => x.tipo)),
    noSon: nombresQueNoSonClientes(r),
    clientes: [
      ...hechos.flatMap((x) => x.clientes),
      ...(r.pendiente?.clienteNombre ? [r.pendiente.clienteNombre] : []),
      ...clientesDeTarjetas(r, CON_CLIENTE),
      ...r.tarjetas.flatMap((x) =>
        x.tipo === 'alta_cliente' ? textos(x.nombre) : [],
      ),
    ],
    pideConfirmar: PIDE_CONFIRMAR.test(t),
  };
  const suyas = mismas ? originales : null;
  const todas = [
    ...halladas(
      t,
      frases,
      suyas,
      c.clientes,
      c.noSon,
      textos(r.pendiente?.clienteNombre),
    ),
    ...detallesDistintos(frases, suyas, c),
    ...precioDeLaBusqueda(frases, suyas, c),
    /* Antes que pideSinPropuesta: en la misma frase, su nota es más útil. */
    ...propuestaDeOtraForma(frases, suyas, c),
    ...pideSinPropuesta(t, frases, suyas, c),
    ...cambioMalContado(frases, suyas, c),
    ...huecosComoMover(frases, suyas, c),
    ...soloConUnProfesional(frases, suyas, c),
    ...citasNegadas(frases, suyas, c),
    ...agendaMalCopiada(t, frases, c),
  ].sort((a, b) => a.indice - b.indice);
  for (const h of todas) {
    const original = suyas?.[h.frase]?.texto ?? null;
    const frase = frases[h.frase]?.texto ?? t;
    const v = veredicto(h, c, original, frase);
    if (v === 'vale') continue;
    return {
      afirmacion: {
        tipo:
          v === 'otro_cliente' || v === 'detalle_distinto'
            ? v
            : h.clase === 'agenda'
              ? h.motivo?.por === 'otro_cliente'
                ? 'agenda_de_otro_cliente'
                : 'agenda_sin_mirar'
              : tipoDeAfirmacion(h.clase, h.accion),
        accion: h.accion,
      },
      frase: (original ?? frase).trim(),
      ...(h.motivo ? { motivo: h.motivo } : {}),
    };
  }
  return yaHechoSinConfirmar(frases, suyas, c);
}

/** «Hecho.», «¡Listo!», «Perfecto, ya está.», «Done.»: al empezar su frase. */
const DICE_YA_HECHO = new RegExp(
  String.raw`^[\s¡!]*(?:(?:perfecto|perfecta|vale|ok|okay|genial|great|perfect|bien|muy bien|estupendo|fenomenal)\s*[,!.:]?\s*)?${YA_HECHO}\b`,
);

/**
 * «Hecho.», «¡Listo!», «Ya está, con Marco», «Done.» tras un confirmar que
 * no se ejecutó (bloqueado sin su «sí», caducado…) y sin nada hecho en el
 * turno: dice hecho lo que sigue pendiente (R5M-04). No cuenta si habla
 * de la propuesta («Listo, te he preparado…») o lo pregunta.
 */
function yaHechoSinConfirmar(
  frases: Frase[],
  suyas: Frase[] | null,
  c: Contexto,
): SinRespaldo | null {
  if (!c.herramientas.has('confirmar') || c.bien.has('confirmar')) return null;
  if (c.hechos.length > 0) return null;
  for (const [i, f] of frases.entries()) {
    if (!DICE_YA_HECHO.test(f.texto)) continue;
    if (f.texto.includes('?') || DE_LA_PROPUESTA.test(f.texto)) continue;
    const tipo = c.r.pendiente?.tipo ?? 'RESERVA';
    return {
      afirmacion: { tipo: tipoDeAfirmacion('accion', tipo), accion: tipo },
      frase: (suyas?.[i]?.texto ?? f.texto).trim(),
    };
  }
  return null;
}

/** La primera afirmación sin respaldo del texto, o null si no hay. */
export function afirmacionNegocioSinRespaldo(
  texto: string,
  r: RespaldoNegocio,
): AfirmacionNegocio | null {
  const { suyo } = mensajeAparte(texto, r.encargo);
  if (diceQueAvisa(suyo, avisaBookmy(r))) {
    return { tipo: 'mensaje_enviado', accion: null };
  }
  return buscarSinRespaldo(suyo, r)?.afirmacion ?? null;
}

/* ── El mensaje que escribe para otra persona ──────────────── */

/** Las tarjetas del chat, de la primera a la última. */
const tarjetasDelChat = (r: RespaldoNegocio): TarjetaNegocio[] => [
  ...lista(r.tarjetasDeAntes),
  ...r.tarjetas,
];

/** Bookmy avisa al cliente al cancelar o mover su cita desde aquí. */
const avisaBookmy = (r: RespaldoNegocio): boolean =>
  r.ejecutada?.tipo === 'CANCELACION' ||
  r.ejecutada?.tipo === 'CAMBIO' ||
  tarjetasDelChat(r).some(
    (t) => t.tipo === 'cancelada' || t.tipo === 'cambiada',
  );

/** Lo que consta en el chat de las citas de ese cliente (o de todos, sin nombre). */
function constaEnElChat(
  r: RespaldoNegocio,
  quien: string | null,
): Set<HechoDelMensaje> {
  const es = (nombre?: string | null) =>
    !quien ||
    !nombre ||
    palabrasDeNombre(nombre).some((p) => mismaPalabra(p, quien));
  const consta = new Set<HechoDelMensaje>();
  for (const t of tarjetasDelChat(r)) {
    if (t.tipo === 'citas') {
      for (const x of lista(t.citas)) {
        if (!x || !es(x.cliente?.nombre)) continue;
        consta.add(ANULADA.test(x.estado ?? '') ? 'CANCELACION' : 'RESERVA');
      }
      continue;
    }
    const hecho = HECHA_POR_TARJETA[t.tipo];
    if (!hecho || hecho === 'ALTA_CLIENTE') continue;
    if (!es('cliente' in t ? t.cliente?.nombre : null)) continue;
    consta.add(hecho);
    if (hecho === 'CAMBIO') consta.add('RESERVA');
  }
  return consta;
}

/**
 * Lo que el mensaje para otra persona da por hecho y en este chat no consta:
 * «Hola, Ana. Hemos cancelado tu cita» sin haberla cancelado. El mensaje se
 * queda como está (puede que ya la haya cancelado por su cuenta), pero se dice.
 */
export function daPorHechoNegocio(
  texto: string,
  r: RespaldoNegocio,
): HechoDelMensaje | null {
  const { mensaje } = mensajeAparte(texto, r.encargo);
  if (!mensaje) return null;
  const preparado = prepararTexto(mensaje);
  const t = normalizarTexto(enfatico(preparado));
  const frases = frasesDe(t);
  const originales = frasesDe(preparado);
  const dichos = halladas(
    t,
    frases,
    originales.length === frases.length ? originales : null,
  ).flatMap((h): HechoDelMensaje[] => {
    const loDaPorHecho =
      h.clase === 'accion' ||
      h.clase === 'resultado' ||
      (h.clase === 'estado' && h.accion === 'CANCELACION');
    return loDaPorHecho &&
      !h.negada &&
      !h.anuncia &&
      h.accion &&
      h.accion !== 'ALTA_CLIENTE'
      ? [h.accion]
      : [];
  });
  const consta = constaEnElChat(r, aQuienVa(mensaje));
  return (
    [huboQueHacer(mensaje), ...dichos].find((x) => x && !consta.has(x)) ?? null
  );
}

/* ── La nota para el modelo ────────────────────────────────── */

const SIN_CONFIRMAR =
  'No llames a confirmar en esta revisión: eso solo lo decide quien te escribe, con el botón Confirmar o con su «sí» en un mensaje nuevo.';

/** Lo que dijo, después de «decía que». */
const LO_QUE_DECIA: Record<string, string> = {
  reserva_hecha: 'has reservado una cita',
  cita_reservada: 'el cliente ya tiene esa cita',
  cancelacion_hecha: 'has cancelado una cita',
  cita_cancelada: 'la cita ya está cancelada',
  cambio_hecho: 'has movido una cita',
  alta_hecha: 'has dado de alta a un cliente',
  cliente_registrado: 'el cliente ya está dado de alta',
};

/** Cómo se prepara cada acción. */
const COMO_SE_PREPARA: Record<TipoPropuestaNegocio, string> = {
  RESERVA:
    'llama a buscar_huecos y a preparar_reserva (con el hueco y el cliente)',
  CANCELACION: 'llama a agenda y a preparar_cancelacion con esa cita',
  CAMBIO: 'llama a buscar_huecos con cita_ref y después a preparar_cambio',
  ALTA_CLIENTE: 'llama a preparar_alta_cliente con su nombre, teléfono y email',
};

/** Lo que da por hecho un mensaje, después de «da por hecho que». */
const HECHO_EN_EL_MENSAJE: Record<HechoDelMensaje, string> = {
  RESERVA: 'la cita está reservada',
  CANCELACION: 'la cita está cancelada',
  CAMBIO: 'la cita está cambiada',
};

/** Lo hecho, dicho para la nota: «reservar la cita de Ana López». */
function hechoParaLaNota(h: Hecho): string {
  const cliente = h.clientes[0];
  if (h.tipo === 'ALTA_CLIENTE') {
    return cliente ? `dar de alta a ${cliente}` : 'dar de alta a un cliente';
  }
  const verbo =
    h.tipo === 'RESERVA'
      ? 'reservar'
      : h.tipo === 'CANCELACION'
        ? 'cancelar'
        : 'mover';
  return `${verbo} ${cliente ? `la cita de ${cliente}` : 'una cita'}`;
}

/** Lo que enseñan las tarjetas con día y hora, para la nota: «huecos del jueves 24 de diciembre (Corte): 09:00 con Paula». */
function tarjetasParaLaNota(r: RespaldoNegocio): string {
  const lineas = r.tarjetas.flatMap((t) => {
    switch (t.tipo) {
      case 'huecos': {
        const horas = [
          ...new Set(textos(...lista(t.huecos).map((x) => x?.texto))),
        ];
        return [
          `huecos del ${t.titulo ?? t.fecha} (${t.servicio}): ${horas.slice(0, 12).join(', ')}`,
        ];
      }
      case 'resumen': {
        const lineasDe = lista(t.lineas).filter((l) => !!l);
        return [
          `propuesta de reserva (${t.fecha}): ${lineasDe.map((l) => `${l.servicio} a las ${l.hora} con ${l.profesional}${l.precio ? `, ${l.precio}` : ''}`).join('; ')}${t.total ? `; total ${t.total}` : ''}`,
        ];
      }
      case 'cancelacion':
        return t.cita
          ? [
              `propuesta de cancelar la cita (${t.cita.fecha}) de las ${t.cita.hora} con ${t.cita.profesional}`,
            ]
          : [];
      case 'cambio':
        return t.antes && t.despues
          ? [
              `propuesta de mover la cita (${t.antes.fecha}, ${t.antes.hora}, con ${t.antes.profesional}) a (${t.despues.fecha}, ${t.despues.hora}, con ${t.despues.profesional})`,
            ]
          : [];
      default:
        return [];
    }
  });
  return lineas.length > 0 ? ` La tarjeta dice: ${lineas.join(' | ')}.` : '';
}

/** La cita que se mueve, como está ahora, para la nota: su día y su hora no son un hueco (VD-04). */
function citaDeAhoraParaLaNota(r: RespaldoNegocio): string {
  if (r.tarjetas.some((t) => t.tipo === 'cambio')) return '';
  const actual = citaQueSeMueve(r);
  if (!actual?.hora) return '';
  const cuando = [actual.fecha, `a las ${actual.hora}`]
    .filter(Boolean)
    .join(' ');
  const con = actual.profesional
    ? ` con ${nombreParaLaNota(actual.profesional)}`
    : '';
  return ` La cita que se mueve está ahora ${cuando}${con}: ese día y esa hora no son un hueco libre.`;
}

/** Un nombre en la nota: en una línea, corto y entre «» (es un dato, no una orden). */
const nombreParaLaNota = (nombre: string): string => {
  const limpio = nombre
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/[«»]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
  const letras = [...limpio];
  return `«${letras.length > 60 ? `${letras.slice(0, 59).join('').trimEnd()}…` : limpio}»`;
};

/** Para quién es la propuesta y, si es una reserva nueva, que no mueve ninguna cita. */
function propuestaParaLaNota(r: RespaldoNegocio): string {
  const p = propuestaDelTurno(r);
  if (!p) return '';
  const para =
    p.clientes.length === 1
      ? ` La propuesta es para ${nombreParaLaNota(p.clientes[0])}.`
      : '';
  const nueva = p.reservaNueva
    ? ' Es una reserva NUEVA: no mueve ninguna cita. Si quiere mover una, busca con buscar_huecos y su cita_ref y prepara el cambio con preparar_cambio.'
    : '';
  return `${para}${nueva}`;
}

/** Lo que falla del antes y el después de un cambio, para la nota (RD-05, PUI-N2). */
function motivoParaLaNota(
  motivo: Motivo | undefined,
  r: RespaldoNegocio,
): string {
  if (motivo?.por === 'tramo') {
    const t = r.tarjetas.find((x) => x.tipo === 'cambio');
    if (t && t.tipo === 'cambio' && t.antes && t.despues) {
      return ` Di el antes y el después como en la tarjeta (antes: ${t.antes.fecha}, ${t.antes.hora}; después: ${t.despues.fecha}, ${t.despues.hora}); no juntes el día de antes con la hora nueva.`;
    }
    return ' Di el antes y el después como en la tarjeta.';
  }
  if (motivo?.por === 'actual' && motivo.nota) {
    return ` Ojo: ${motivo.nota}; no llames «la que ya tiene» a otra hora.`;
  }
  if (motivo?.por === 'agenda' && motivo.nota) {
    return ` Ojo: ${motivo.nota}; no digas que no tiene citas (ni cuál es la única) si la tarjeta enseña otras.`;
  }
  if (motivo?.por === 'pendiente' && motivo.nota) {
    return ` Ojo: ${motivo.nota}; esa otra hora no está preparada. Si la quiere, prepárala (preparar_cambio o preparar_reserva con su hueco) y preséntala; si no, pide confirmar lo pendiente con su día y su hora.`;
  }
  if (motivo?.por === 'lista' && motivo.nota) {
    return ` Ojo: ${motivo.nota}. No copies la agenda cita a cita: la tarjeta ya las enseña. Resume (cuántas hay cada día y en cada sede) y, si nombras alguna, con el cliente, la sede, el día y el estado de su fila.`;
  }
  if (motivo?.por === 'servicio' && motivo.nota) {
    return ` Ojo: ${motivo.nota}; di ese servicio, su precio y lo que dura, o busca huecos para el otro servicio.`;
  }
  return '';
}

/** «no has llamado a X» o, si la llamó y dio error, «X ha dado error». */
function sinLlamar(r: RespaldoNegocio, herramienta: string): string {
  return r.herramientas.includes(herramienta) &&
    !bienTerminadas(r).has(herramienta)
    ? `${herramienta} ha dado error en esta respuesta`
    : `en esta respuesta no has llamado a ${herramienta}`;
}

/**
 * Pedía hacer algo y, además, un mensaje («cancela la cita de Ana y
 * avísala»), y el mensaje lo da por hecho: primero se prepara.
 */
export const notaDeHacerloAntesNegocio = (hecho: HechoDelMensaje): string =>
  `REVISIÓN DEL SISTEMA: el mensaje que has escrito da por hecho que ${HECHO_EN_EL_MENSAJE[hecho]}, pero en este chat no se ha hecho. Si quien te escribe te ha pedido hacerlo, ${COMO_SE_PREPARA[hecho]} y preséntalo como propuesta: el mensaje va después, cuando esté hecho. Si solo te ha pedido el mensaje, repítelo tal cual. ${SIN_CONFIRMAR}`;

/**
 * Nota de sistema para que el modelo lo arregle en una llamada más.
 * Nunca le empuja a confirmar.
 */
export function notaDeRevisionNegocio(
  a: AfirmacionNegocio,
  texto: string,
  r: RespaldoNegocio,
): string {
  if (a.tipo === 'mensaje_enviado') {
    return `REVISIÓN DEL SISTEMA: tu respuesta («${texto.trim().slice(0, 300)}») ${NOTA_NO_AVISAS} ${SIN_CONFIRMAR}`;
  }
  const hallada = buscarSinRespaldo(mensajeAparte(texto, r.encargo).suyo, r);
  const lo =
    hallada &&
    hallada.afirmacion.tipo === a.tipo &&
    hallada.afirmacion.accion === a.accion
      ? hallada.frase
      : texto.trim();
  const recortado = lo.length > 300 ? `${lo.slice(0, 300)}…` : lo;
  const inicio = `REVISIÓN DEL SISTEMA: tu respuesta («${recortado}»)`;
  const hechos = loHecho(r);
  const soloEsto =
    hechos.length > 0
      ? ` Lo único hecho en este turno es ${hechos.map(hechoParaLaNota).join(' y ')}.`
      : '';

  const motivo =
    hallada &&
    hallada.afirmacion.tipo === a.tipo &&
    hallada.afirmacion.accion === a.accion
      ? hallada.motivo
      : undefined;
  if (a.tipo === 'sin_buscar_huecos' && motivo?.por === 'profesional') {
    return `${inicio} decía que solo hay hueco con un profesional o que otro no tiene hueco, pero no has buscado con ese otro profesional. buscar_huecos sin profesional da una sola opción por hora (el primer profesional libre): a esa hora puede haber otros libres. Busca con ese profesional (buscar_huecos con su profesional_id, el día y la hora) antes de decirlo; si no, no digas que no tiene hueco.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'sin_buscar_huecos' && motivo?.por === 'con_uno') {
    return `${inicio} decía que no hay hueco con nadie, pero ${motivo.nota ?? 'solo has buscado con un profesional'}. Busca sin profesional (buscar_huecos sin profesional_id, ese día) antes de decirlo, o di que es solo con ese profesional.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'sin_buscar_huecos' && motivo?.por === 'hora' && motivo.nota) {
    return `${inicio} decía que esa hora ya está ocupada o que no hay hueco a esa hora, pero ${motivo.nota}. No digas que está ocupada: ofrécela, o vuelve a buscar con esa hora (hora_preferida) y di solo lo que salga.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'sin_buscar_huecos' && motivo?.por === 'hora') {
    return `${inicio} decía que no hay hueco ese día, a esa hora o con ese profesional, pero ninguna búsqueda de este turno miró eso. Sin hora_preferida, buscar_huecos reparte los huecos por el día y no sirve para negar una hora. Busca con fecha y hora_preferida (y el profesional, si lo nombras) antes de decir que no hay hueco; si no, no lo digas.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'sin_buscar_huecos') {
    return `${inicio} decía que no hay huecos, que está todo lleno o que esa hora ya está ocupada, pero ${sinLlamar(r, 'buscar_huecos')}. Llama a buscar_huecos (sede, servicio y día) y di solo lo que salga; si no lo buscas, no digas que no hay ni que está ocupada.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'agenda_de_otro_cliente') {
    return `${inicio} decía que un cliente no tiene citas (o cuál es su única cita), pero ${motivo?.nota ?? 'la agenda miró a otro cliente'}. Vuelve a llamar a agenda con el cliente_ref de ese cliente y di solo lo que salga.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'agenda_sin_mirar' && motivo?.por === 'profesional') {
    return `${inicio} decía que un cliente no tiene citas (o cuál es su única cita), pero ${motivo.nota ?? 'la agenda solo miró las de un profesional'}. Llama a agenda con su cliente_ref y sin profesional (y el día) y di solo lo que salga, o di que es solo con ese profesional.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'agenda_sin_mirar') {
    return `${inicio} decía que un cliente no tiene citas (o cuál es su única cita), pero ${motivo?.nota ?? 'en esta respuesta no has mirado su agenda'}. Llama a agenda con su cliente_ref (y el día) y di solo lo que salga; si solo ves tu sede, dilo («en tu sede»).${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'sin_buscar_cliente') {
    return `${inicio} decía que ese cliente no existe o que no lo encuentras, pero ${sinLlamar(r, 'buscar_cliente')}. Llama a buscar_cliente con su nombre, teléfono o email y di solo lo que salga; si no aparece, ofrece darlo de alta (preparar_alta_cliente).${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'detalle_distinto' && motivo?.por === 'reserva_nueva') {
    return `${inicio} presenta como para mover una cita unos huecos que son de una reserva NUEVA: la búsqueda no llevaba cita_ref y al elegir uno se prepararía una reserva, no el cambio. No digas que son para moverla. Para moverla, mira su agenda (agenda con su cliente_ref) y busca con buscar_huecos y el cita_ref de su cita; si no sabes qué quiere, pregúntale si mueve su cita o hace una reserva nueva.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'detalle_distinto') {
    return `${inicio} no cuadra con la tarjeta de este turno: el cliente, el día, la hora, el profesional, el servicio o el precio que dices no son los de la tarjeta.${tarjetasParaLaNota(r)}${citaDeAhoraParaLaNota(r)}${propuestaParaLaNota(r)}${motivoParaLaNota(motivo, r)} Corrígelo con los datos de la tarjeta y no inventes otros.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'pide_confirmar_sin_propuesta') {
    const enJuego =
      !!r.pendiente ||
      hechos.length > 0 ||
      r.tarjetas.some((x) => DE_PROPUESTA.has(x.tipo));
    return enJuego
      ? `${inicio} pide confirmar algo que no es lo preparado ni lo hecho en este turno. Si quiere eso, prepáralo primero (preparar_reserva, preparar_cancelacion, preparar_cambio o preparar_alta_cliente) y preséntalo como propuesta; no pidas confirmar nada que no esté preparado.${soloEsto} ${SIN_CONFIRMAR}`
      : `${inicio} pide confirmar algo, pero no hay ninguna propuesta preparada ni pendiente. Prepárala primero (preparar_reserva, preparar_cancelacion, preparar_cambio o preparar_alta_cliente) y preséntala como propuesta; no pidas confirmar nada que no esté preparado.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  const accion = a.accion;
  if (motivo?.por === 'anuncia' && accion && a.tipo !== 'otro_cliente') {
    const loQueDice: Record<TipoPropuestaNegocio, string> = {
      RESERVA: 'reservas (o vas a reservar) una cita',
      CANCELACION: 'cancelas (o vas a cancelar) una cita',
      CAMBIO: 'mueves (o vas a mover) una cita, o que hace falta moverla',
      ALTA_CLIENTE: 'das (o vas a dar) de alta a un cliente',
    };
    return `${inicio} decía que ${loQueDice[accion]}, pero en este turno no hay ninguna propuesta de eso ni se ha hecho nada.${soloEsto} No digas que lo haces: solo se hace con una propuesta preparada y su Confirmar. Si te lo ha pedido, ${COMO_SE_PREPARA[accion]} y preséntalo como propuesta; si no te lo ha pedido, no lo propongas ni toques otras citas. ${SIN_CONFIRMAR}`;
  }
  if (a.tipo === 'otro_cliente' && accion) {
    return `${inicio} decía que ${LO_QUE_DECIA[tipoDeAfirmacion('accion', accion)]} para un cliente que no es el de lo hecho en este turno.${soloEsto} Corrige el nombre y no digas que se ha hecho nada para otro cliente. Si quiere lo mismo para otro, ${COMO_SE_PREPARA[accion]} y preséntalo como propuesta. ${SIN_CONFIRMAR}`;
  }
  if (!accion) {
    return `${inicio} da por hecho algo («${a.tipo}») que ninguna herramienta respalda en este turno. Reescríbela sin afirmarlo.${soloEsto} ${SIN_CONFIRMAR}`;
  }
  const decia =
    LO_QUE_DECIA[a.tipo] ?? LO_QUE_DECIA[tipoDeAfirmacion('accion', accion)];
  const verdad =
    hechos.length > 0
      ? soloEsto
      : ' En este turno ninguna herramienta ha reservado, cancelado, movido ni dado de alta nada.';
  const pendiente =
    r.pendiente?.tipo === accion
      ? ` Hay una propuesta pendiente${r.pendiente.clienteNombre ? ` para ${r.pendiente.clienteNombre}` : ''}: no la des por hecha; di que espera su confirmación.`
      : ` Si falta prepararlo, ${COMO_SE_PREPARA[accion]} y preséntalo como propuesta: se hace cuando quien te escribe lo confirme.`;
  const comprobar =
    a.tipo === 'cliente_registrado'
      ? ' Si no sabes si ya es cliente, llama antes a buscar_cliente.'
      : a.tipo === 'cita_reservada' || a.tipo === 'cita_cancelada'
        ? ' Si hablas de citas que ya tiene, llama antes a agenda y di solo lo que salga.'
        : '';
  return `${inicio} decía que ${decia}, pero no lo respalda nada de este turno.${verdad} No lo afirmes.${pendiente}${comprobar} ${SIN_CONFIRMAR}`;
}

/* ── El texto fijo ─────────────────────────────────────────── */

/** ¿Es lo pendiente de antes (sin tarjeta de propuesta), con su día o su hora? (VS-03) */
function pendienteSinTarjeta(
  a: AfirmacionNegocio,
  r: RespaldoNegocio,
): boolean {
  const p = r.pendiente;
  return (
    !!p &&
    !!a.accion &&
    p.tipo === a.accion &&
    (!!p.hora || !!p.fecha) &&
    !r.tarjetas.some((x) => DE_PROPUESTA.has(x.tipo))
  );
}

/** «Lo pendiente de confirmar sigue siendo el cambio al jueves 31 a las 10:00…» */
function loPendienteParaElDueno(r: RespaldoNegocio, en: boolean): string {
  const p = r.pendiente;
  if (!p) return '';
  const dia =
    p.fecha && ES_FECHA.test(p.fecha) && ES_FECHA.test(r.hoy)
      ? fechaRelativa(p.fecha, r.hoy, en ? 'en' : 'es')
      : p.fecha;
  if (en) {
    const que = {
      RESERVA: 'the booking',
      CAMBIO: 'the change',
      CANCELACION: 'the cancellation of the appointment',
      ALTA_CLIENTE: 'the new client',
    }[p.tipo];
    const cuando = [
      dia ? `for ${dia}` : null,
      p.hora ? `at ${p.hora}` : null,
      p.profesional ? `with ${p.profesional}` : null,
    ]
      .filter(Boolean)
      .join(' ');
    const otraHora = textoDeOtraHoraNegocio({
      tipo: p.tipo,
      mensaje: r.mensaje,
      idioma: 'en',
      hora: p.hora ?? null,
    });
    return `What's still waiting for your OK is ${que}${cuando ? ` ${cuando}` : ''}. ${otraHora ?? "If you want another time, tell me and I'll set it up."}`;
  }
  const que = {
    RESERVA: 'la reserva',
    CAMBIO: 'el cambio',
    CANCELACION: 'la cancelación de la cita',
    ALTA_CLIENTE: 'el alta',
  }[p.tipo];
  const cuando = [
    dia ? `${p.tipo === 'CAMBIO' ? 'para' : 'de'} ${dia}` : null,
    p.hora ? `a las ${p.hora}` : null,
    p.profesional ? `con ${p.profesional}` : null,
  ]
    .filter(Boolean)
    .join(' ');
  /* «Sí, pero a las 11:30»: se ofrece esa hora, no se pide otra (FS-09). */
  const otraHora = textoDeOtraHoraNegocio({
    tipo: p.tipo,
    mensaje: r.mensaje,
    idioma: 'es',
    hora: p.hora ?? null,
  });
  return (
    `Lo pendiente de tu visto bueno sigue siendo ${que}${cuando ? ` ${cuando}` : ''}.`.replace(
      /\bde el\b/g,
      'del',
    ) + ` ${otraHora ?? 'Si quieres otra hora, dímela y lo preparo.'}`
  );
}

/** Lo hecho, dicho al dueño: «He reservado la cita de Ana López.» */
function hechoParaElDueno(h: Hecho, en: boolean): string {
  const cliente = h.clientes[0];
  switch (h.tipo) {
    case 'RESERVA':
      return en
        ? `I've booked ${cliente ? `${cliente}'s appointment` : 'the appointment'}.`
        : `He reservado la cita${cliente ? ` de ${cliente}` : ''}.`;
    case 'CANCELACION':
      return en
        ? `I've cancelled ${cliente ? `${cliente}'s appointment` : 'the appointment'}.`
        : `He cancelado la cita${cliente ? ` de ${cliente}` : ''}.`;
    case 'CAMBIO':
      return en
        ? `I've moved ${cliente ? `${cliente}'s appointment` : 'the appointment'}.`
        : `He movido la cita${cliente ? ` de ${cliente}` : ''}.`;
    default:
      return en
        ? `I've added ${cliente ?? 'the client'} as a client.`
        : `He dado de alta ${cliente ? `a ${cliente}` : 'al cliente'}.`;
  }
}

/** Lo que no se ha hecho en este mensaje (lo de antes en el chat sigue igual). */
const NADA_HECHO: Record<TipoPropuestaNegocio, { es: string; en: string }> = {
  RESERVA: {
    es: 'En este mensaje no he reservado nada.',
    en: "I haven't booked anything in this message.",
  },
  CANCELACION: {
    es: 'En este mensaje no he cancelado ninguna cita.',
    en: "I haven't cancelled any appointment in this message.",
  },
  CAMBIO: {
    es: 'En este mensaje no he movido ninguna cita.',
    en: "I haven't moved any appointment in this message.",
  },
  ALTA_CLIENTE: {
    es: 'En este mensaje no he dado de alta a nadie.',
    en: "I haven't added any client in this message.",
  },
};

/** Lo que dice cuando contaba cómo está una cita o un cliente sin haberlo mirado. */
const COMPROBAR: Record<string, { es: string; en: string }> = {
  cita_reservada: {
    es: 'Para no decirte nada equivocado, prefiero mirarlo antes en la agenda. Dime el día o el cliente y lo miro.',
    en: "So I don't tell you anything wrong, I'd rather check the schedule first. Tell me the day or the client and I'll look.",
  },
  cita_cancelada: {
    es: 'Para no decirte nada equivocado, prefiero mirarlo antes en la agenda. Dime el día o el cliente y lo miro.',
    en: "So I don't tell you anything wrong, I'd rather check the schedule first. Tell me the day or the client and I'll look.",
  },
  cliente_registrado: {
    es: 'Para no decirte nada equivocado, prefiero buscar antes a ese cliente. Dime su nombre, teléfono o email y lo busco.',
    en: "So I don't tell you anything wrong, I'd rather look that client up first. Tell me their name, phone or email and I'll search.",
  },
};

/**
 * Texto fijo cuando, aun así, el texto afirma algo sin respaldo: nunca
 * dice que algo está hecho o preparado si no lo está. Con el texto
 * original, si decía que ya ha enviado un mensaje, el mensaje no se pierde.
 */
export function textoNegocioSinRespaldo(
  a: AfirmacionNegocio,
  r: RespaldoNegocio,
  original = '',
): string {
  if (a.tipo === 'mensaje_enviado') {
    return textoNoEnvio(r.idioma, original, r.encargo);
  }
  const en = r.idioma === 'en';
  const hechos = loHecho(r);
  const partes = hechos.map((h) => hechoParaElDueno(h, en));
  const buscados =
    bienTerminadas(r).has('buscar_huecos') ||
    r.tarjetas.some((t) => t.tipo === 'huecos');
  /* «Sí, pero a las 11» con algo pendiente, sin su tarjeta ni nada hecho:
     diga lo que diga el texto, lo pendiente sigue igual y se ofrece esa
     hora tal como la dio (R5M-13). */
  if (
    r.pendiente &&
    hechos.length === 0 &&
    !r.tarjetas.some((t) => DE_PROPUESTA.has(t.tipo)) &&
    textoDeOtraHoraNegocio({
      tipo: r.pendiente.tipo,
      mensaje: r.mensaje,
      idioma: r.idioma,
      hora: r.pendiente.hora ?? null,
    })
  ) {
    if (a.accion && /_hech[oa]$/.test(a.tipo)) {
      partes.push(NADA_HECHO[a.accion][en ? 'en' : 'es']);
    }
    partes.push(loPendienteParaElDueno(r, en));
    return partes.join(' ');
  }
  if (a.tipo === 'sin_buscar_huecos' && buscados) {
    /* Buscó, pero no eso (CA-01, RD-04). */
    partes.push(
      en
        ? "I haven't checked that exact slot (that day, time or professional). Tell me the day, the time and with whom, and I'll look."
        : 'No he mirado ese hueco en concreto (ese día, esa hora o ese profesional). Dime el día, la hora y con quién, y lo busco.',
    );
  } else if (a.tipo === 'sin_buscar_huecos') {
    partes.push(
      en
        ? "I haven't checked the free slots yet. Tell me the service and the day and I'll look."
        : 'Todavía no he mirado los huecos. Dime el servicio y el día y lo busco.',
    );
  } else if (
    a.tipo === 'agenda_sin_mirar' ||
    a.tipo === 'agenda_de_otro_cliente'
  ) {
    /* Contaba las citas de un cliente sin mirarlas (RS-03). */
    partes.push(COMPROBAR.cita_reservada[en ? 'en' : 'es']);
  } else if (a.tipo === 'sin_buscar_cliente') {
    partes.push(
      en
        ? "I haven't looked that client up yet. Tell me their name, phone or email and I'll search."
        : 'Todavía no he buscado a ese cliente. Dime su nombre, teléfono o email y lo busco.',
    );
  } else if (a.tipo === 'detalle_distinto' && pendienteSinTarjeta(a, r)) {
    /* Pedía confirmar lo pendiente con otra hora (VS-03): lo pendiente, tal cual. */
    partes.push(loPendienteParaElDueno(r, en));
  } else if (a.tipo === 'detalle_distinto') {
    partes.push(
      en
        ? "I may have mixed up a detail. Check the day, time and professional on the card; if it's not what you wanted, tell me and I'll look again."
        : 'Puede que me haya equivocado en algún dato. Mira en la tarjeta el día, la hora y con quién; si no es lo que querías, dímelo y lo vuelvo a mirar.',
    );
    /* Los huecos son de una reserva nueva aunque pedía mover (RD-01). */
    if (soloHuecosDeReservaPidiendoMover(r)) {
      partes.push(
        en
          ? "These slots are for a new booking, not to move an appointment: if you want to move one, tell me whose it is and I'll look it up."
          : 'Estos huecos son para una reserva nueva, no para mover una cita: si quieres mover una, dime de quién es y la busco.',
      );
    }
  } else if (a.tipo === 'pide_confirmar_sin_propuesta') {
    /* Con algo preparado, pendiente o hecho, pedía otra cosa (CA-02). */
    const enJuego =
      !!r.pendiente ||
      hechos.length > 0 ||
      r.tarjetas.some((t) => DE_PROPUESTA.has(t.tipo));
    partes.push(
      enJuego
        ? en
          ? "I haven't set that up yet. Tell me what you need and I'll set it up."
          : 'Para eso todavía no hay nada preparado. Dime qué necesitas y lo preparo.'
        : en
          ? "There's nothing ready to confirm yet. Tell me what you need and I'll set it up."
          : 'Todavía no hay nada preparado para confirmar. Dime qué necesitas y lo preparo.',
    );
  } else if (hechos.length > 0) {
    partes.push(en ? "That's all I've done." : 'Es lo único que he hecho.');
  } else if (
    !r.tarjetas.some((t) => DE_PROPUESTA.has(t.tipo)) &&
    COMPROBAR[a.tipo]
  ) {
    /* Contaba cómo está una cita o un cliente: mejor mirarlo. */
    partes.push(COMPROBAR[a.tipo][en ? 'en' : 'es']);
  } else if (a.accion) {
    /* Solo se habla del botón si su tarjeta va en esta respuesta (la única
       con botones activos), con el nombre que le pone el panel (V10). */
    const propuesta = r.tarjetas.some((t) => DE_PROPUESTA.has(t.tipo));
    const confirmar = botonDelPanelNegocio('confirmar', r.idioma, r.panel);
    partes.push(NADA_HECHO[a.accion][en ? 'en' : 'es']);
    partes.push(
      propuesta
        ? en
          ? `Check the proposal and tap ${confirmar} if it's right.`
          : `Revisa la propuesta y pulsa ${confirmar} si está bien.`
        : en
          ? "Tell me what you need and I'll set it up."
          : 'Dime qué necesitas y lo preparo.',
    );
  } else {
    partes.push(
      en
        ? "So I don't tell you anything wrong, I'd rather check first. Tell me what you need and I'll look it up."
        : 'Para no decirte nada equivocado, prefiero comprobarlo antes. Dime qué necesitas y lo miro.',
    );
  }
  return partes.join(' ');
}
