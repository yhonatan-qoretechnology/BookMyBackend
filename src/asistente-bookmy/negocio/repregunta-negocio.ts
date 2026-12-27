/* ============================================================
   Volver a pedir el «sí» con su tarjeta (chat del negocio)
   ------------------------------------------------------------
   Como en la app (vuelveAPedirElSi y tarjetaQueFalta): un «sí»
   escrito solo vale justo después de la tarjeta de la propuesta,
   y en el panel solo la última respuesta tiene botones. Si tras
   «ok, gracias», un «sí» que no pudo valer o algo que la puerta
   bloqueó sin cambiar la propuesta («Ana confirmó», «Sí, para el
   señor López») el modelo vuelve a pedir el «sí» solo con texto,
   el siguiente «sí» tampoco valdría y el botón de la tarjeta de
   antes ya no está activo. Entonces la respuesta lleva otra vez
   la tarjeta de la propuesta, con una pregunta fija. Tras algo
   que no es un «sí» claro, solo con la lista cerrada de lo que
   no cambia nada (noCambiaNadaNegocio). La puerta del «sí» no
   cambia.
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
  pronombreDeOtroSexoNegocio,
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
import {
  diaDeLaCitaNegocio,
  idiomaDeLaFechaNegocio,
  servicioEnIdiomaNegocio,
  soloInformaJuntoA,
  tarjetaConFechasDeHoy,
} from './textos-fijos-negocio';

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
 * Las horas que nombra un texto normalizado, cada una con lo que puede
 * ser, en minutos del día: «16:00» o «22:00» solo esa; «a las 4» o
 * «4:30», las 4 o las 16; «at 4 pm», las 16.
 */
function horasQueNombra(t: string): number[][] {
  const horas: number[][] = [];
  const apunta = (h: number, m: number, sufijo?: string) => {
    if (h > 24 || m >= 60) return;
    if (sufijo === 'am' || sufijo === 'pm') {
      if (h < 1 || h > 12) return;
      horas.push([((h % 12) + (sufijo === 'pm' ? 12 : 0)) * 60 + m]);
      return;
    }
    const una = (h % 24) * 60 + m;
    horas.push(h >= 1 && h <= 12 ? [una, una + 720] : [una]);
  };
  for (const r of t.matchAll(/\b(\d{1,2})[:.](\d{2})(?:\s*(am|pm))?\b/g)) {
    apunta(Number(r[1]), Number(r[2]), r[3]);
  }
  for (const r of t.matchAll(
    /\b(?:a las|a la|at)\s+(\d{1,2})(?![:.]\d)(?:\s*(am|pm))?\b|\b(\d{1,2})\s*(am|pm)\b/g,
  )) {
    apunta(Number(r[1] ?? r[3]), 0, r[2] ?? r[4]);
  }
  return horas;
}

/** Las horas (minutos del día, también la del fin) y los días de la semana de la propuesta. */
function loDeLaPropuesta(p: PropuestaNegocio): {
  horas: Set<number>;
  dias: Set<number>;
} {
  const horas = new Set<number>();
  const dias = new Set<number>();
  const hora = (h: string, duracion = 0) => {
    const m = minutosDeHHmm(h);
    if (Number.isNaN(m)) return;
    horas.add(m % 1440);
    if (duracion > 0) horas.add((m + duracion) % 1440);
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

/**
 * ¿Nombra una hora o un día de la semana que no son los de la propuesta?
 * «a las 22:00» no es la de las 10:00 (antes se comparaba sin las 12 h).
 */
function nombraOtraCosa(t: string, p: PropuestaNegocio): boolean {
  const suyo = loDeLaPropuesta(p);
  for (const puede of horasQueNombra(t)) {
    if (!puede.some((h) => suyo.horas.has(h))) return true;
  }
  for (const d of diasQueNombra(t)) if (!suyo.dias.has(d)) return true;
  return false;
}

/* ── Lo que escribió: la lista cerrada de lo que no cambia nada ── */

/** Un signo de pregunta de cualquier escritura («?», «？», «؟»…). */
const SIGNO_DE_PREGUNTA =
  /[?¿\u037E\u055E\u061F\u1367\u203D\u2047-\u2049\u2753-\u2755\u2E2E\uFE16\uFE56\uFF1F]/u;

/** Un «sí» y nada más (la palabra sola, sin tildes). */
const SI = String.raw`(?:si|ok|okay|okey|vale|yes|yep|yeah|sure|dale|venga|claro)`;

/** «Sí 👍», «Sí！», «Sí 👎», «¿Sí?», «sí...»: un «sí» con solo signos o emojis. */
const SI_CON_SIGNOS = new RegExp(
  String.raw`^[^\p{L}\p{N}]*${SI}(?![\p{L}\p{N}])[^\p{L}\p{N}]*$`,
  'u',
);

/**
 * El «sí» o la orden de quien escribe que puede ir con lo que hizo otro
 * (octava ronda): «Marta dice que sí, confírmalo», «Confírmalo, que dice
 * que sí». Solo esto: «reserva otra», «cancélala» o «para el jueves»
 * pueden ser otra cosa.
 */
const SI_DEL_DUENO = String.raw`(?:si|ok|okay|okey|vale|yes|yep|yeah|sure|dale|venga|claro|adelante|hazlo|go\s+ahead|do\s+it|confirm\w*(?:\s+it)?)`;

/**
 * Lo que hizo o dijo otro, sin nada detrás que cambie algo: «confirmó»,
 * «ya lo ha confirmado», «dice que sí», «está de acuerdo», «dio el visto
 * bueno», «confirmed», «says yes»; con su objeto («la cita»), por dónde
 * («por WhatsApp») y un «gracias», si los lleva, y un «sí» o una orden de
 * quien escribe detrás (octava ronda), también tras un «y» («Carlos dice
 * que sí y confirma»: la puerta no lo toma por un «sí», R6B-1).
 */
const LO_QUE_HIZO_OTRO =
  String.raw`(?:ya\s+)?(?:(?:me|nos|te|lo|la|le|les)\s+){0,2}(?:(?:ha|han|habia|habian)\s+)?(?:(?:me|nos|lo|la)\s+)?` +
  String.raw`(?:confirmo|confirmaron|confirmado|confirma|confirman|acepto|aceptaron|aceptado|acepta|aceptan` +
  String.raw`|(?:dice|dicen|dijo|dijeron|dicho)\s+que\s+(?:si|vale|ok|bien|le\s+va\s+bien)|esta\s+de\s+acuerdo|estan\s+de\s+acuerdo` +
  String.raw`|(?:da|dio|dado|dan|dieron)\s+(?:el\s+)?(?:ok|visto\s+bueno)` +
  String.raw`|(?:(?:has|have)\s+)?(?:already\s+)?(?:confirmed|accepted|agreed|approved|confirms|accepts|agrees|approves)` +
  String.raw`|(?:says|said)\s+yes|(?:is|was)\s+(?:ok|okay|fine)\s+with\s+it)` +
  String.raw`(?:\s+(?:(?:la|el|lo|the)\s+(?:cita|reserva|cambio|cancelacion|alta|hora|appointment|booking|reservation|change|cancellation|time)|it|to\s+it))?` +
  String.raw`(?:\s+(?:por|by|via|over|on)\s+(?:whatsapp|telefono|email|mail|correo|sms|mensaje|instagram|phone|text|message))?` +
  String.raw`(?:\s+(?:muchas\s+)?(?:gracias|thanks|thank\s+you))?` +
  String.raw`(?:\s+(?:y|e|and))?(?:\s+${SI_DEL_DUENO}){0,2}$`;

/** …con quién lo hizo delante («Ana confirmó», «Marta dice que sí»)… */
const CONFIRMO_OTRO = new RegExp(String.raw`^(.+?)\s+` + LO_QUE_HIZO_OTRO);
/** …o sin decirlo («dice que sí», «ya lo ha confirmado»): octava ronda, L22. */
const CONFIRMO_SIN_DECIR_QUIEN = new RegExp('^' + LO_QUE_HIZO_OTRO);

/** Su «sí» o su orden delante de lo que hizo otro: «Confírmalo, que …». */
const SI_DEL_DUENO_DELANTE = new RegExp(
  String.raw`^(?:${SI_DEL_DUENO}\s+){1,2}(?:(?:que|porque|pues|ya\s+que|since|because|as)\s+)?(?=\S+\s)`,
);

/** «sí, para …» / «yes, for …». */
const SI_PARA = new RegExp(String.raw`^${SI}\s+(?:para|for)\s+(.+)$`);

/** Delante de un nombre: «la clienta», «el señor», «mi clienta». */
const ARTICULOS = new Set(
  'el la los las mi mis su sus tu the my our your'.split(' '),
);
const TRATAMIENTOS = new Set(
  'senor senora senorita sr sra srta don dona mr mrs ms miss dr dra doctor doctora cliente clienta clientes client customer'.split(
    ' ',
  ),
);
/** Quien hizo algo sin decir su nombre: «ella», «él», «she», «her». */
const PRONOMBRES = new Set(
  'el ella ellos ellas she he they her him them'.split(' '),
);
/** Lo que une las partes de un nombre: «María de la Fuente», «Ana y Luis». */
const UNEN_NOMBRES = new Set('de del la las los y e'.split(' '));
/**
 * Lo que nunca es parte de un nombre: preposiciones, negaciones, días,
 * momentos y lo que pide otra cosa («con pedro», «en la sede norte», «a
 * las once», «una hora antes», «otra», «también»).
 */
const NO_ES_NOMBRE = new Set([
  ...'si ok okay okey vale yes yep yeah sure dale venga claro'.split(' '),
  ...'con en a al de del para por pero no ni y e o u que sin otra otro otras otros mejor tambien ademas solo hoy manana pasado tarde noche semana mes antes despues hora horas una uno un unos unas las los sede cita reserva nadie ninguno ninguna nunca jamas tampoco todavia aun'.split(
    ' ',
  ),
  ...'with at on in for to from but not no nor and or another other others instead also too only today tomorrow morning afternoon evening night week month earlier later hour hours branch an a nobody none never yet still'.split(
    ' ',
  ),
]);

/** Las palabras de un texto normalizado, solo letras y cifras. */
const palabrasDe = (t: string): string[] =>
  t.split(/[^a-z0-9]+/).filter((w) => w.length > 0);

/** Lo que escribió sin signos, emojis ni tildes: «¡Sí, para Ana! 👍» → «si para ana». */
const sinSignos = (mensaje: string): string =>
  palabrasDe(normalizarTexto(mensaje.normalize('NFKC'))).join(' ');

/** ¿Son las palabras de alguien («Marta», «la clienta», «María de la Fuente», «ella»)? */
function esAlguien(palabras: string[]): boolean {
  const n = palabras.length;
  if (n === 1 && PRONOMBRES.has(palabras[0])) return true;
  if (n === 0 || n > 5) return false;
  return palabras.every((w, i) => {
    if (!/^[a-z]+$/.test(w)) return false;
    if (ARTICULOS.has(w) && i === 0 && n > 1) return true;
    if (TRATAMIENTOS.has(w)) return true;
    if (UNEN_NOMBRES.has(w) && i > 0 && i < n - 1) return true;
    return !NO_ES_NOMBRE.has(w) && !ARTICULOS.has(w);
  });
}

/** ¿Es su cliente? «Ana», «Ana López», «la señora López», «José» (de María José), «ella». */
function esSuCliente(
  palabras: string[],
  clienteNombre: string | null,
): boolean {
  const suyas = new Set(palabrasDe(normalizarTexto(clienteNombre ?? '')));
  let i = 0;
  while (
    i < palabras.length - 1 &&
    (ARTICULOS.has(palabras[i]) || TRATAMIENTOS.has(palabras[i]))
  ) {
    i += 1;
  }
  const nombre = palabras.slice(i);
  /* «Sí, para ella», «Yes, for her»: su cliente, salvo que sea de otro
     sexo («for him» con Ana). */
  if (nombre.length === 1 && PRONOMBRES.has(nombre[0])) {
    return !pronombreDeOtroSexoNegocio(nombre[0], clienteNombre);
  }
  return (
    suyas.size > 0 &&
    nombre.length > 0 &&
    nombre.length <= 5 &&
    nombre.every((w) => suyas.has(w)) &&
    !nombre.every((w) => UNEN_NOMBRES.has(w))
  );
}

/* ── Lo que solo repite lo de la propuesta (revisión S1) ──── */

/** Lo de la propuesta con que se puede repetir: lo que dice su tarjeta. */
type LoQueSeRepite = Pick<PropuestaNegocio, 'clienteNombre'> &
  Partial<
    Pick<
      PropuestaNegocio,
      'tipo' | 'reserva' | 'cita' | 'cambio' | 'alta' | 'servicioPorIdioma'
    >
  >;

/**
 * Lo que va entre los datos de la propuesta al repetirla («el de las 10
 * con Lucia», «the one at 10 with Lucia»): artículos, preposiciones, el
 * «sí» y el «por favor». Nada que pueda pedir otra cosa («otro», «pero»,
 * «y», «este», «mañana», «sede»…).
 */
const RELLENO_DE_LA_PROPUESTA = new Set(
  [
    'si ok okay okey vale yes yep yeah sure dale venga claro',
    'el la lo los las de del a al con en para por favor',
    'the at with on in for of one please',
  ]
    .join(' ')
    .split(' '),
);

/** Los meses por su nombre entero, sin tildes (1 = enero). */
const MES_DEL_NOMBRE: ReadonlyMap<string, number> = new Map(
  [
    'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre',
    'january february march april may june july august september october november december',
  ].flatMap((meses) =>
    meses.split(' ').map((m, i): [string, number] => [m, i + 1]),
  ),
);

/**
 * Una hora en lo que escribió (ya normalizado): «10:00», «10.30»,
 * «10h30», «10 am», «10h», «las 10», «a la 1», «at 10 pm».
 */
const HORA_QUE_DICE =
  /\b(\d{1,2})[:.h](\d{2})(?:\s*(am|pm))?\b|\b(\d{1,2})\s*(am|pm|h)\b|\b(?:las|la|at)\s+(\d{1,2})(?![:.]?\d)(?:\s*(am|pm|h)\b)?/g;

/** Lo que puede ser esa hora, en minutos del día (como horasQueNombra); nada si no es una hora. */
function minutosDeLaHora(h: number, m: number, sufijo?: string): number[] {
  if (h > 24 || m >= 60) return [];
  if (sufijo === 'am' || sufijo === 'pm') {
    if (h < 1 || h > 12) return [];
    return [((h % 12) + (sufijo === 'pm' ? 12 : 0)) * 60 + m];
  }
  const una = (h % 24) * 60 + m;
  return h >= 1 && h <= 12 ? [una, una + 720] : [una];
}

/**
 * Lo que dice la tarjeta de la propuesta: la hora a la que empieza (en
 * minutos), su día (de la semana, del mes y su mes) y las palabras de su
 * cliente, su servicio, su sede y su profesional. En un cambio, solo los
 * de la hora nueva: la de antes puede querer decir que no se mueva. En un
 * alta, solo su nombre.
 */
function loQueDiceLaPropuesta(p: LoQueSeRepite): {
  inicio: number | null;
  semana: number | null;
  diaDelMes: number | null;
  mes: number | null;
  palabras: Set<string>;
} {
  const palabras = new Set<string>();
  const nombres = (...v: Array<string | null | undefined>) => {
    for (const x of v) {
      if (x) for (const w of palabrasDe(normalizarTexto(x))) palabras.add(w);
    }
  };
  let hora: string | null = null;
  let dia: string | null = null;
  let fecha: string | null = null;
  nombres(p.clienteNombre);
  if (p.tipo === 'RESERVA' && p.reserva) {
    hora = p.reserva.hora;
    dia = p.reserva.dia;
    nombres(
      p.reserva.sede,
      p.reserva.tramo?.servicio,
      p.reserva.tramo?.profesional,
    );
  } else if (p.tipo === 'CAMBIO' && p.cambio) {
    hora = p.cambio.nuevo.hora;
    dia = p.cambio.nuevo.dia;
    nombres(p.cambio.sede, p.cambio.servicio, p.cambio.nuevo.profesional);
  } else if (p.tipo === 'CANCELACION' && p.cita) {
    /* su fecha como se enseña: «el martes 29», «el jueves 14 de enero» */
    hora = p.cita.hora;
    fecha = p.cita.fecha;
    nombres(p.cita.sede, p.cita.servicio, p.cita.profesional);
  } else if (p.tipo === 'ALTA_CLIENTE' && p.alta) {
    nombres(p.alta.nombre);
  }
  if (p.tipo !== 'ALTA_CLIENTE' && p.servicioPorIdioma) {
    nombres(p.servicioPorIdioma.es, p.servicioPorIdioma.en);
  }
  const inicio = hora ? minutosDeHHmm(hora) : NaN;
  let semana: number | null = null;
  let diaDelMes: number | null = null;
  let mes: number | null = null;
  if (dia && /^\d{4}-\d{2}-\d{2}$/.test(dia)) {
    semana = diaSemanaDeDia(dia);
    diaDelMes = Number(dia.slice(8, 10));
    mes = Number(dia.slice(5, 7));
  } else if (fecha) {
    for (const w of palabrasDe(normalizarTexto(fecha))) {
      semana = DIA_DE_LA_SEMANA.get(w) ?? semana;
      mes = MES_DEL_NOMBRE.get(w) ?? mes;
      if (diaDelMes === null && /^\d{1,2}$/.test(w)) diaDelMes = Number(w);
    }
  }
  return {
    inicio: Number.isNaN(inicio) ? null : inicio % 1440,
    semana,
    diaDelMes,
    mes,
    palabras,
  };
}

/**
 * ¿Lo que escribió solo repite lo de la propuesta (revisión S1; vivo
 * 25/12, 3874)? «El de las 10 con Lucia» con el corte de las 10:00 con
 * Lucia Fernandez, «Sí, el miércoles a las 10», «la de las 10 en Demo
 * Centro», «the one at 10 with Lucia». Cada palabra es de relleno o un
 * dato de su tarjeta: su hora (la de empezar, en cifras), su día de la
 * semana, su día del mes, su mes, o una palabra de su cliente, su
 * servicio, su sede o su profesional; y dice al menos un dato. Otra hora
 * u otro día, otro nombre, «otro», «pero», «este», «mañana», «diez», «una
 * hora antes» o cualquier otra palabra la dejan fuera (RT-01).
 */
function soloRepiteLaPropuesta(mensaje: string, p: LoQueSeRepite): boolean {
  const suyo = loQueDiceLaPropuesta(p);
  let datos = 0;
  let otraHora = false;
  const sinHoras = normalizarTexto(mensaje.normalize('NFKC')).replace(
    HORA_QUE_DICE,
    (...g: Array<string | undefined>) => {
      const puede = g[1]
        ? minutosDeLaHora(Number(g[1]), Number(g[2]), g[3])
        : g[4]
          ? minutosDeLaHora(Number(g[4]), 0, g[5])
          : minutosDeLaHora(Number(g[6]), 0, g[7]);
      if (suyo.inicio !== null && puede.includes(suyo.inicio)) datos += 1;
      else otraHora = true;
      return ' ';
    },
  );
  if (otraHora) return false;
  for (const w of palabrasDe(sinHoras)) {
    if (RELLENO_DE_LA_PROPUESTA.has(w)) continue;
    const esSuyo = suyo.palabras.has(w)
      ? true
      : /^\d+$/.test(w)
        ? Number(w) === suyo.diaDelMes
        : DIA_DE_LA_SEMANA.has(w)
          ? DIA_DE_LA_SEMANA.get(w) === suyo.semana
          : MES_DEL_NOMBRE.has(w)
            ? MES_DEL_NOMBRE.get(w) === suyo.mes
            : false;
    if (!esSuyo) return false;
    datos += 1;
  }
  return datos > 0;
}

/**
 * La lista cerrada de lo que escribió que no cambia nada de la propuesta
 * (D3): que otro lo confirmó, con cualquier nombre o sin decir quién
 * («Ana confirmó», «Marta dice que sí», «la clienta aceptó», «Ana
 * confirmed», «dice que sí»), también con un «sí» o un «confírmalo» de
 * quien escribe al lado («Marta dice que sí, confírmalo», octava ronda);
 * un «sí» con solo un emoji o un signo («Sí 👍», «Sí！», «¿Sí?»); «sí,
 * para» su cliente («Sí, para Ana», «Sí, para la señora López», «yes, for
 * Ana»); o lo que solo repite lo de la propuesta («El de las 10 con
 * Lucia», revisión S1). Todo lo demás («sí, con pedro», «sí, en la sede
 * norte», «sí, a las 22:00», «sí, una hora antes», «sí, su email es …»,
 * «Ana confirmó. Dime la dirección», «Sí, para el señor Martínez» con
 * otro apellido, «dice que sí, pero a las 11») puede cambiarla: ahí vale
 * la respuesta del modelo.
 */
export function noCambiaNadaNegocio(
  mensaje: string,
  propuesta: LoQueSeRepite,
): boolean {
  if (SI_CON_SIGNOS.test(normalizarTexto(mensaje.normalize('NFKC')))) {
    return true;
  }
  if (SIGNO_DE_PREGUNTA.test(mensaje.normalize('NFKC'))) return false;
  const t = sinSignos(mensaje).replace(SI_DEL_DUENO_DELANTE, '');
  if (CONFIRMO_SIN_DECIR_QUIEN.test(t)) return true;
  const otro = CONFIRMO_OTRO.exec(t);
  if (otro && esAlguien(otro[1].split(' '))) return true;
  const para = SI_PARA.exec(sinSignos(mensaje));
  if (para && esSuCliente(para[1].split(' '), propuesta.clienteNombre)) {
    return true;
  }
  return soloRepiteLaPropuesta(mensaje, propuesta);
}

/** Un «sí» con solo signos o emojis detrás: «Sí, confírmala…», «Sí 👍», «vale.». */
const SI_SUELTO = new RegExp(
  String.raw`(?:^|[^\p{L}\p{N}])${SI}(?=\s*(?:[^\p{L}\p{N}\s]|$))`,
  'u',
);
/** «que sí» de lo contado: «Marta dice que sí y confirma». */
const QUE_SI = /\bque\s+(?:si|vale|ok)\b/;
/** Una orden de que salga: «confírmala», «adelante», «hazlo», «go ahead». */
const ORDEN_DE_CONFIRMAR =
  /\b(?:confirm\w*|adelante|hazlo|go\s+ahead|do\s+it)\b/;
/**
 * Otro «sí» claro (R8B-5): «Sí por favor…», o al empezar «De acuerdo, …»
 * o «Perfecto, …» («No estoy de acuerdo» no empieza así).
 */
const SI_DE_OTRA_MANERA = new RegExp(
  String.raw`(?:^|[^\p{L}\p{N}])${SI}\s+(?:por\s+favor|porfa|porfi|please)(?![\p{L}\p{N}])|^[^\p{L}\p{N}]*(?:de\s+acuerdo|perfect[oa]?)(?![\p{L}\p{N}])`,
  'u',
);
/** Que salga una reserva: «resérvala», «resérvasela», «book it» (no «resérvale otra a Luis», R8B-5). */
const ORDEN_DE_RESERVARLA = /\b(?:reservala|reservasela|book\s+it)\b/;

/**
 * ¿Lo que escribió quería que la propuesta saliera? Un «sí» claro para
 * la puerta, un «sí» con solo signos detrás («Sí, confírmala. Y dime…»,
 * «Sí 👍»), «Sí por favor», «De acuerdo, …» o «Perfecto, …» al empezar,
 * «que sí» («Marta dice que sí y confirma») o una orden que no niega
 * («confírmala», «adelante»; «resérvala» o «book it» en una reserva,
 * R8B-5; «cancélala» en una cancelación). «Si puedes…», «no la
 * confirmes» o «reserva otra», no. Solo para decirlo
 * cuando su tarjeta vuelve («Aún no la he confirmado.», undécima ronda,
 * 3699 y 3727): la puerta del «sí» no lo mira.
 */
export function quiereConfirmarNegocio(
  mensaje: string | null,
  propuesta: Pick<PropuestaNegocio, 'tipo' | 'clienteNombre'>,
): boolean {
  if (!mensaje) return false;
  if (
    esSoloUnSiNegocio(mensaje, {
      tipo: propuesta.tipo,
      clienteNombre: propuesta.clienteNombre,
    })
  ) {
    return true;
  }
  const t = normalizarTexto(mensaje.normalize('NFKC')).replace(
    NIEGA_CONFIRMAR,
    ' ',
  );
  return (
    SI_SUELTO.test(t) ||
    SI_DE_OTRA_MANERA.test(t) ||
    QUE_SI.test(t) ||
    ORDEN_DE_CONFIRMAR.test(t) ||
    (propuesta.tipo === 'RESERVA' && ORDEN_DE_RESERVARLA.test(t)) ||
    (propuesta.tipo === 'CANCELACION' && PALABRAS_DE_CANCELAR.test(t))
  );
}

/** ¿La respuesta hace una pregunta abierta («¿Para cuándo quieres el tinte?»)? */
const preguntaAbierta = (normal: string): boolean =>
  (normal.match(PREGUNTA) ?? []).some((q) => ABIERTA.test(q));

/**
 * ¿Hay que volver a enseñar la tarjeta de la propuesta pendiente? Solo si
 * lo que escribió en este turno (no un botón) es:
 *  · cortesía sola («ok, gracias», «perfecto») y la respuesta pide
 *    confirmar algo de su tipo (o confirmar se bloqueó y la respuesta
 *    pide el «sí»);
 *  · un «sí» claro a la propuesta que no pudo valer: confirmar se bloqueó
 *    (la respuesta de antes no traía su tarjeta) o la respuesta pide
 *    confirmar algo de su tipo;
 *  · algo de la lista cerrada que no cambia nada (noCambiaNadaNegocio:
 *    «Ana confirmó», «Sí 👎», «Sí, para el señor López» con Ana López) y
 *    el modelo llamó a confirmar y la puerta lo bloqueó, o la respuesta
 *    pide el «sí» de su tipo (RT-02); y la respuesta no pregunta otra
 *    cosa («¿Para cuándo…?»). Sin la tarjeta, el botón desaparece y su
 *    siguiente «sí» tampoco valdría. Lo que no está en la lista («sí, con
 *    pedro», «sí, a las 22:00») deja la respuesta del modelo (RT-01).
 * Y la respuesta no lleva ninguna tarjeta, no lo deja para luego («cuando
 * quieras») ni nombra otra hora u otro día («no la confirmo» no cuenta
 * como pedir el «sí»). Un «no», un cambio o una pregunta suya nunca: ahí
 * la respuesta se queda como está. La puerta no cambia: el «sí» que vale
 * sigue siendo uno claro justo después de la tarjeta.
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
  if (!p.mensaje) return false;
  /* Con otra cosa que elegir al lado (huecos, varios clientes, la propia
     tarjeta), no. Lo que solo informa (lo hecho, un cliente, la agenda de
     la que sale la cita) no lo corta, como en siClaroParaNegocio (FD-09). */
  if (p.tarjetas.some((t) => !soloInformaJuntoA(t, propuesta.tipo))) {
    return false;
  }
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
  if (esCortesiaSola(p.mensaje) && pide && (deSuTipo || p.confirmarBloqueado)) {
    return true;
  }
  /* Solo lo de la lista cerrada («Ana confirmó», «Sí 👍», «Sí, para Ana»):
     vuelve su tarjeta si confirmar se bloqueó o si la respuesta pide el
     «sí» de esta propuesta aunque no se llamara a confirmar (RT-02). Lo
     demás puede cambiar la propuesta: vale la respuesta del modelo. */
  if (!noCambiaNadaNegocio(p.mensaje, propuesta)) return false;
  if (preguntaAbierta(normal)) return false;
  return p.confirmarBloqueado || deSuTipo;
}

/** Una tarjeta guardada, leída sin fiarse de su forma. */
type TarjetaLeida = { tipo?: unknown; propuesta?: unknown };

/**
 * El idioma en que está escrita una tarjeta de propuesta guardada, si se
 * ve: por su fecha («martes 29 de diciembre» / «Tuesday 29 December»),
 * por su pago («Se paga en el local» / «At the venue») o, en un alta, por
 * su aviso. Null si no se ve (entonces se usa tal cual).
 */
export function idiomaDeLaTarjetaNegocio(t: unknown): Idioma | null {
  if (!t || typeof t !== 'object') return null;
  const x = t as Record<string, unknown>;
  const fechaDe = (v: unknown) =>
    v && typeof v === 'object'
      ? idiomaDeLaFechaNegocio((v as { fecha?: unknown }).fecha)
      : null;
  switch (x.tipo) {
    case 'resumen': {
      const porFecha = idiomaDeLaFechaNegocio(x.fecha);
      if (porFecha) return porFecha;
      for (const idioma of ['es', 'en'] as const) {
        if (x.pago === pagoEnElLocal(idioma)) return idioma;
      }
      return null;
    }
    case 'cambio':
      return fechaDe(x.despues) ?? fechaDe(x.antes);
    case 'cancelacion':
      return fechaDe(x.cita);
    case 'alta_cliente':
      for (const idioma of ['es', 'en'] as const) {
        if (x.aviso === avisoAltaCliente(idioma)) return idioma;
      }
      return null;
    default:
      return null;
  }
}

/**
 * La tarjeta de la propuesta: la última que se enseñó en la conversación
 * (de la más nueva a la más vieja) o, si ya no está, rehecha con lo que
 * guarda la propuesta, como la hacen las herramientas. Sus fechas
 * relativas («hoy», «mañana») se cuentan otra vez desde hoy: pasada la
 * medianoche, la de un cambio no sigue diciendo «mañana» (RT-07).
 * `idioma`, el del turno (el del texto que la acompaña): si la enseñada
 * está en otro, se rehace en el del turno (FD-11); si no se puede, va la
 * enseñada. `zona`, la de su sede.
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
    if (hallada) {
      const suIdioma = idiomaDeLaTarjetaNegocio(hallada);
      const enElDelTurno =
        suIdioma && suIdioma !== p.idioma
          ? tarjetaDeLaPropuesta(propuesta, p.idioma, p.zona, p.ahora)
          : null;
      return tarjetaConFechasDeHoy(
        enElDelTurno ?? (hallada as unknown as TarjetaNegocio),
        propuesta,
        p.zona,
        p.ahora,
      );
    }
  }
  const rehecha = tarjetaDeLaPropuesta(propuesta, p.idioma, p.zona, p.ahora);
  return rehecha && tarjetaConFechasDeHoy(rehecha, propuesta, p.zona, p.ahora);
}

/**
 * La fecha de la cita de una cancelación o de un cambio en ese idioma:
 * la guardada si ya está en él (o no se ve en cuál está); si no, contada
 * otra vez desde hoy con su día. Si el día no se sabe, la guardada.
 */
function fechaDeLaCitaEn(
  p: PropuestaNegocio,
  fecha: string,
  idioma: Idioma,
  zona: string,
  ahora: Date,
): string {
  const suya = idiomaDeLaFechaNegocio(fecha);
  if (!suya || suya === idioma) return fecha;
  const dia = diaDeLaCitaNegocio(p, zona, ahora);
  return dia ? fechaRelativa(dia, diaEnZona(ahora, zona), idioma) : fecha;
}

/** La tarjeta rehecha con los datos de la propuesta (null si le faltan). */
function tarjetaDeLaPropuesta(
  p: PropuestaNegocio,
  idioma: Idioma,
  zona: string,
  ahora = new Date(),
): TarjetaNegocio | null {
  /* El servicio en el idioma de la tarjeta, si la propuesta lo trae (FD-11). */
  const servicio = (guardado: string) =>
    servicioEnIdiomaNegocio(p, idioma) ?? guardado;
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
          servicio: servicio(r.tramo.servicio),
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
      cita: {
        ...p.cita,
        servicio: servicio(p.cita.servicio),
        fecha: fechaDeLaCitaEn(p, p.cita.fecha, idioma, zona, ahora),
      },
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
      servicio: servicio(p.cambio.servicio),
      sede: p.cambio.sede,
      antes: {
        fecha: fechaDeLaCitaEn(p, p.cita.fecha, idioma, zona, ahora),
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
