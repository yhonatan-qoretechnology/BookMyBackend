/* ============================================================
   Volver a pedir el «sí» con su tarjeta (chat del negocio)
   ------------------------------------------------------------
   Como en la app (vuelveAPedirElSi y tarjetaQueFalta): un «sí»
   escrito solo vale justo después de la tarjeta de la propuesta,
   y en el panel solo la última respuesta tiene botones. Si tras
   «ok, gracias» (o un «sí» que no pudo valer) el modelo vuelve a
   pedir el «sí» solo con texto, el siguiente «sí» tampoco valdría
   y el botón de la tarjeta de antes ya no está activo. Entonces
   la respuesta lleva otra vez la tarjeta de la propuesta, con una
   pregunta fija. La puerta del «sí» no cambia.
============================================================ */
import { normalizarTexto } from '../logica/afirmaciones';
import {
  fechaLarga,
  fechaRelativa,
  formatearPrecio,
  Idioma,
} from '../logica/formato';
import { esCortesiaSola } from '../logica/intencion';
import {
  esSoloUnSiNegocio,
  TipoPropuestaNegocio,
} from '../logica/negocio/consentimiento-negocio';
import {
  DIA_DE_LA_SEMANA,
  diaEnZona,
  diaSemanaDeDia,
  minutosDeHHmm,
} from '../logica/tiempo';
import { TarjetaNegocio } from './asistente-negocio.tipos';
import {
  MemoriaNegocio,
  PropuestaNegocio,
  propuestaVigente,
} from './memoria-negocio';
import { avisoAltaCliente, pagoEnElLocal } from './prompt-negocio';

/** La tarjeta con la que se enseña cada propuesta (lleva Confirmar). */
export const TARJETA_DE_PROPUESTA: Record<
  TipoPropuestaNegocio,
  TarjetaNegocio['tipo']
> = {
  RESERVA: 'resumen',
  CANCELACION: 'cancelacion',
  CAMBIO: 'cambio',
  ALTA_CLIENTE: 'alta_cliente',
};

/* ── Lo que dice la respuesta (texto ya normalizado) ──────── */

/**
 * Las formas de decir el «sí» que la respuesta le propone, entre comillas
 * («dime "sí" o "confírmala"»), y la otra forma de confirmar («o pulsa
 * Confirmar»): esa «o» no da otra cosa a elegir. Como en la app.
 */
const FORMA_DEL_SI = String.raw`["“”«»]\s*(?:si|yes|vale|ok|okay|confirm\w*|reserv\w*|book\w*|cancel\w*|anul\w*|adelante|go ahead)\s*[.!,]?\s*["“”«»]`;
const FORMAS_DEL_SI = new RegExp(
  `${FORMA_DEL_SI}(?:\\s*,?\\s*(?:o|u|or)\\s*${FORMA_DEL_SI})*`,
  'g',
);
const OTRA_FORMA_DE_CONFIRMAR =
  /\s*,?\s*\b(?:o|u|or)\s+(?:que\s+)?(?:(?:me|lo|la|it)\s+)*(?:confirm\w*|puls\w*|toc\w*|tap\w*|press\w*|click\w*)\b/g;
const SI_QUIERES_CONFIRMAR =
  /\b(?:si\s+(?:quieres|deseas|te\s+parece\s+bien)\s+(?:que\s+)?(?:(?:te|la|lo|me)\s+)*(?:confirm|reserv|cancel|anul|proce|finali)\w*|(?:if|whether)\s+you(?:d|\s+would|\s+want|\s+wish)?(?:\s+(?:like|want|wish))?\s+(?:me\s+)?to\s+(?:book|confirm|cancel|proceed|finali[sz]e|go\s+ahead)\w*)/g;
const sinFormasDelSi = (t: string) =>
  t
    .replace(FORMAS_DEL_SI, ' si ')
    .replace(OTRA_FORMA_DE_CONFIRMAR, ' ')
    .replace(SI_QUIERES_CONFIRMAR, ' confirmar ');

/**
 * Pide que confirme, con «?» o sin él: «dime "sí"», «confírmala», «para
 * confirmar…», «please confirm», «¿La reservo?». Como en la app.
 */
const PIDE_EL_SI =
  /\b(?:dime|di|digas|diciendo|responde\w*|contesta\w*|escribe\w*|say|reply|type|answer|let me know|tell me)\b[^.!?\n]*\b(?:si|yes|confirm\w*|reserv\w*|book\w*|cancel\w*|anul\w*|proce\w*)\b|\b(?:confirma|confirmala|confirmalo|confirmame\w*|confirmes|confirmas|confirmamos|confirmo|para confirmar\w*|please confirm|confirm it|confirm the|confirm your|confirm if|confirm that|to confirm)\b|\b(?:confirm\w*|reserv\w*|book\w*|cancel\w*|anul\w*|proce\w*)[^.!?\n]*\?/;

/** Lo deja para luego: «cuando quieras», «tómate tu tiempo», «take your time». */
const PARA_LUEGO =
  /\b(?:cuando (?:quieras|lo tengas|lo decidas|decidas|estes list[oa])|tomate (?:tu|el) tiempo|piensalo|mas tarde|si (?:lo )?decides|si cambias de (?:idea|opinion)|take your time|when(?:ever)? you(?:re| are)? ready|whenever you (?:want|like)|if you decide|if you change your mind|let me know if you(?:d| would)? like|later)\b/;

/** Dice que no lo hace: «no la confirmo», «I won't book it». */
const NIEGA_CONFIRMAR =
  /\b(?:no|ni|nunca)\s+(?:(?:te|se|me|la|lo|las|los|le|les|nada|aun|todavia)\s+)*(?:confirm|reserv|cancel|anul|book)\w*|\b(?:wont|will not|dont|do not|didnt|did not|cant|cannot|can not|not)\s+(?:\w+\s+){0,2}?(?:confirm|book|reserv|cancel|proceed)\w*/g;

/** Palabras de cancelar: lo que pide confirmar es una cancelación. */
const PALABRAS_DE_CANCELAR = /\b(?:cancel|anul)\w*/;

/**
 * Una pregunta abierta («¿Qué quieres cambiar de la reserva?», «¿A qué
 * hora la prefieres?», «What time suits you?»): no pide el «sí». Se quita
 * antes de buscarlo.
 */
const PREGUNTA = /¿[^?¿]*\?|[^.!?¿]+\?/g;
const ABIERTA =
  /^\s*¿?\s*(?:(?:y|e|o|pero|vale|ok|okay|perfecto|entonces|and|but|so|or)\b[\s,]*)*(?:(?:a|de|con|para|en|desde|hasta|por|at|for|with|on|in|from|to|by)\s+)?(?:que|cual|cuales|cuando|donde|adonde|como|cuanto|cuanta|cuantos|cuantas|quien|quienes|por que|what|which|when|where|how|who|whom|whose|why)\b/;
const sinPreguntasAbiertas = (t: string) =>
  t.replace(PREGUNTA, (q) => (ABIERTA.test(q) ? ' ' : q));

/* ── Otra hora u otro día que no son los de la propuesta ──── */

/** Los días de la semana que nombra un texto normalizado (0 = domingo). */
function diasQueNombra(t: string): Set<number> {
  const dias = new Set<number>();
  for (const palabra of t.split(/[^a-z]+/)) {
    const dia = DIA_DE_LA_SEMANA.get(palabra);
    if (dia !== undefined) dias.add(dia);
  }
  return dias;
}

/**
 * Las horas que nombra un texto normalizado, en minutos módulo 12 h
 * («a las 4» y «16:00» son la misma): «10:30», «a las 10», «at 4 pm».
 */
function horasQueNombra(t: string): Set<number> {
  const horas = new Set<number>();
  const apunta = (h: number, m: number) => {
    if (h <= 24 && m < 60) horas.add((h * 60 + m) % 720);
  };
  for (const r of t.matchAll(/\b(\d{1,2})[:.](\d{2})\b/g)) {
    apunta(Number(r[1]), Number(r[2]));
  }
  for (const r of t.matchAll(
    /\b(?:a las|a la|at)\s+(\d{1,2})(?![:.]\d)\b|\b(\d{1,2})\s*(?:am|pm)\b/g,
  )) {
    apunta(Number(r[1] ?? r[2]), 0);
  }
  return horas;
}

/** Las horas (módulo 12 h) y los días de la semana de la propuesta. */
function loDeLaPropuesta(p: PropuestaNegocio): {
  horas: Set<number>;
  dias: Set<number>;
} {
  const horas = new Set<number>();
  const dias = new Set<number>();
  const hora = (h: string, duracion = 0) => {
    const m = minutosDeHHmm(h);
    if (Number.isNaN(m)) return;
    horas.add(m % 720);
    if (duracion > 0) horas.add((m + duracion) % 720);
  };
  if (p.reserva) {
    hora(p.reserva.hora, p.reserva.tramo?.duracion ?? 0);
    dias.add(diaSemanaDeDia(p.reserva.dia));
  }
  if (p.cita) {
    hora(p.cita.hora, p.cambio?.duracion ?? 0);
    for (const d of diasQueNombra(normalizarTexto(p.cita.fecha))) dias.add(d);
  }
  if (p.cambio) {
    hora(p.cambio.nuevo.hora, p.cambio.duracion);
    dias.add(diaSemanaDeDia(p.cambio.nuevo.dia));
  }
  return { horas, dias };
}

/** ¿Nombra una hora o un día de la semana que no son los de la propuesta? */
function nombraOtraCosa(t: string, p: PropuestaNegocio): boolean {
  const suyo = loDeLaPropuesta(p);
  for (const h of horasQueNombra(t)) if (!suyo.horas.has(h)) return true;
  for (const d of diasQueNombra(t)) if (!suyo.dias.has(d)) return true;
  return false;
}

/**
 * ¿Hay que volver a enseñar la tarjeta de la propuesta pendiente? Solo si
 * lo que escribió en este turno (no un botón) es:
 *  · cortesía sola («ok, gracias», «perfecto») y la respuesta pide
 *    confirmar algo de su tipo (o confirmar se bloqueó y la respuesta
 *    pide el «sí»);
 *  · un «sí» claro a la propuesta que no pudo valer: confirmar se bloqueó
 *    (la respuesta de antes no traía su tarjeta) o la respuesta pide
 *    confirmar algo de su tipo.
 * Y la respuesta no lleva ninguna tarjeta, no lo niega («no la confirmo»),
 * no lo deja para luego («cuando quieras»), no es una pregunta abierta
 * («¿A qué hora…?») ni nombra otra hora u otro día. Un «no», un cambio o
 * una pregunta suya nunca: ahí la respuesta se queda como está.
 */
export function vuelveAPedirElSiNegocio(p: {
  /** el texto de la respuesta, ya limpio */
  texto: string;
  /** lo que escribió en este turno; null si tocó un botón */
  mensaje: string | null;
  ctx: MemoriaNegocio;
  turno: number;
  /** las tarjetas que lleva la respuesta */
  tarjetas: TarjetaNegocio[];
  /** el modelo llamó a confirmar, no salió y la propuesta sigue pendiente */
  confirmarBloqueado: boolean;
  ahora?: number;
}): boolean {
  const propuesta = propuestaVigente(p.ctx, p.ahora);
  if (!propuesta || propuesta.turno >= p.turno) return false;
  if (!p.mensaje || p.tarjetas.length > 0) return false;
  /* Primero la respuesta: si no pide el «sí» ni se bloqueó confirmar,
     no hay nada que mirar en lo que escribió. */
  const normal = normalizarTexto(p.texto);
  if (!normal) return false;
  const t = sinFormasDelSi(
    sinPreguntasAbiertas(normal.replace(NIEGA_CONFIRMAR, ' ')),
  );
  if (PARA_LUEGO.test(normal) || PARA_LUEGO.test(t)) return false;
  const pide = PIDE_EL_SI.test(t);
  if (!pide && !p.confirmarBloqueado) return false;
  if (nombraOtraCosa(t, propuesta)) return false;
  /* Pide confirmar algo de su tipo: palabras de cancelar para una
     cancelación, ninguna para lo demás. */
  const deSuTipo =
    pide && (propuesta.tipo === 'CANCELACION') === PALABRAS_DE_CANCELAR.test(t);
  const siClaro = esSoloUnSiNegocio(p.mensaje, {
    tipo: propuesta.tipo,
    clienteNombre: propuesta.clienteNombre,
  });
  if (siClaro) return deSuTipo || p.confirmarBloqueado;
  return (
    esCortesiaSola(p.mensaje) && pide && (deSuTipo || p.confirmarBloqueado)
  );
}

/** Una tarjeta guardada, leída sin fiarse de su forma. */
type TarjetaLeida = { tipo?: unknown; propuesta?: unknown };

/**
 * La tarjeta de la propuesta: la última que se enseñó en la conversación
 * (de la más nueva a la más vieja) o, si ya no está, rehecha con lo que
 * guarda la propuesta, como la hacen las herramientas. `idioma`, el de la
 * cuenta (el de las tarjetas); `zona`, la de su sede.
 */
export function tarjetaQueFaltaNegocio(p: {
  propuesta: PropuestaNegocio;
  /** los mensajes anteriores, del más viejo al más nuevo */
  anteriores: Array<{ rol: string; tarjetas: unknown }>;
  idioma: Idioma;
  zona: string;
  ahora?: Date;
}): TarjetaNegocio | null {
  const { propuesta } = p;
  const suya = TARJETA_DE_PROPUESTA[propuesta.tipo];
  for (let i = p.anteriores.length - 1; i >= 0; i--) {
    const m = p.anteriores[i];
    if (m.rol !== 'assistant' || !Array.isArray(m.tarjetas)) continue;
    const hallada = (m.tarjetas as TarjetaLeida[]).find(
      (t) =>
        !!t &&
        typeof t === 'object' &&
        t.tipo === suya &&
        t.propuesta === propuesta.ref,
    );
    if (hallada) return hallada as unknown as TarjetaNegocio;
  }
  return tarjetaDeLaPropuesta(propuesta, p.idioma, p.zona, p.ahora);
}

/** La tarjeta rehecha con los datos de la propuesta (null si le faltan). */
function tarjetaDeLaPropuesta(
  p: PropuestaNegocio,
  idioma: Idioma,
  zona: string,
  ahora = new Date(),
): TarjetaNegocio | null {
  if (p.tipo === 'RESERVA' && p.reserva) {
    const r = p.reserva;
    const precio = formatearPrecio(r.tramo.importe, r.tramo.moneda, idioma);
    return {
      tipo: 'resumen',
      propuesta: p.ref,
      sede: r.sede,
      direccion: r.direccion,
      fecha: fechaLarga(r.dia, idioma),
      lineas: [
        {
          servicio: r.tramo.servicio,
          profesional: r.tramo.profesional,
          hora: r.hora,
          precio,
        },
      ],
      total: precio,
      pago: pagoEnElLocal(idioma),
      prueba: false,
      ...(p.cliente ? { cliente: p.cliente } : {}),
    };
  }
  if (p.tipo === 'CANCELACION' && p.cita) {
    return {
      tipo: 'cancelacion',
      propuesta: p.ref,
      cita: p.cita,
      prueba: false,
      ...(p.cliente ? { cliente: p.cliente } : {}),
    };
  }
  if (p.tipo === 'CAMBIO' && p.cita && p.cambio) {
    const n = p.cambio.nuevo;
    const hoy = diaEnZona(ahora, zona);
    return {
      tipo: 'cambio',
      propuesta: p.ref,
      cliente: p.cliente,
      servicio: p.cambio.servicio,
      sede: p.cambio.sede,
      antes: {
        fecha: p.cita.fecha,
        hora: p.cita.hora,
        profesional: p.cita.profesional,
      },
      despues: {
        fecha: fechaRelativa(n.dia, hoy, idioma),
        hora: n.hora,
        profesional: n.profesional,
      },
    };
  }
  if (p.tipo === 'ALTA_CLIENTE' && p.alta) {
    return {
      tipo: 'alta_cliente',
      propuesta: p.ref,
      nombre: p.alta.nombre,
      telefono: p.alta.telefono,
      email: p.alta.email,
      aviso: avisoAltaCliente(idioma),
    };
  }
  return null;
}
