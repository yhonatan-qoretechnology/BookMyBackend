/* ============================================================
   La herramienta que la primera llamada usa sí o sí
   ------------------------------------------------------------
   Con un mensaje escrito (un toque ya dice lo que eligió), la
   primera llamada al modelo puede llevar una herramienta obligada
   (herramientaObligada). Patrones en español y en inglés, sobre el
   texto en minúsculas y sin tildes.

   · confirmar: un «sí» a secas a una respuesta que enseñó la tarjeta
     de la propuesta y solo preguntaba si la confirma, sin nombrar
     nada que no sea de ella (pideSoloConfirmar). Así se reserva o se
     cancela sin que el modelo pueda preguntar: ante la duda, aquí no
     se obliga.
   · sugerir_extra: pide añadir un servicio a la hora ya elegida, sin
     otro día, otra sede, otro profesional ni otra persona
     (pideAnadir).
   · mis_citas: pregunta claramente por SUS citas (cuándo es la
     próxima, cuáles tiene) o quiere cancelar o cambiar una
     (pideSusCitas): así nunca contesta «no tienes citas» de memoria.
     Aquí no se mira si lo niega: «No canceles mi cita» también
     obliga, porque mis_citas solo las lee. «Reserva mi próxima cita»
     o «mi cita de siempre» piden reservar, no mirar sus citas: ahí no
     se obliga. «Llévame a mis reservas» u «open my bookings» piden ir
     a esa pantalla de la app (un botón), no la lista en el chat:
     tampoco, salvo que además pregunte algo de ellas o quiera
     cancelar o cambiar una.
============================================================ */
import {
  ContextoConversacion,
  PropuestaGuardada,
} from '../asistente-bookmy.tipos';
import { fechaLarga, fechaRelativa } from './formato';
import { normalizarClave } from './horario';
import {
  DIA_DE_LA_SEMANA,
  diaEnZona,
  diaSemanaDeDia,
  esDiaValido,
  sumarDias,
  zonaValida,
} from './tiempo';

const CITA = '(citas?|reservas?)';
const APPOINTMENT = '(appointments?|bookings?|reservations?)';

/** Señales claras de que pregunta por las citas que ya tiene. */
const CONSULTA_SUS_CITAS: RegExp[] = [
  /* español */
  new RegExp(`\\bmis\\s+(citas|reservas)\\b`),
  new RegExp(`\\btengo\\s+(\\w+\\s+)?${CITA}\\b`),
  new RegExp(`\\b(que|cuales|cuantas)\\s+${CITA}\\s+(tengo|me quedan)\\b`),
  new RegExp(`\\bcuando\\s+(es|son|era|tengo)\\b.{0,20}\\b${CITA}\\b`),
  /* «¿Me queda alguna cita?», «¿Me quedan citas?», «¿me queda algo reservado?» */
  new RegExp(`\\bme\\s+quedan?\\b.{0,25}\\b${CITA}\\b`),
  /\bme\s+quedan?\s+(algo|alguna?|algun)\s+(reservad\w*|pendiente\w*)\b/,
  /* inglés */
  new RegExp(`\\bmy\\s+(appointments|bookings|reservations)\\b`),
  new RegExp(`\\bdo\\s+i\\s+have\\s+(\\w+\\s+)?${APPOINTMENT}\\b`),
  new RegExp(`\\b${APPOINTMENT}\\s+do\\s+i\\s+have\\b`),
  new RegExp(`\\bwhen\\s+(is|are|was)\\b.{0,20}\\b${APPOINTMENT}\\b`),
  new RegExp(`\\b${APPOINTMENT}\\s+(do\\s+i\\s+have\\s+)?left\\b`),
];

/** Señales claras de que quiere cancelar o cambiar una cita que ya tiene. */
const CAMBIA_SUS_CITAS: RegExp[] = [
  new RegExp(
    `\\b(cancel\\w*|anul\\w*|cambi\\w*|mover|mueve\\w*|aplaz\\w*|retras\\w*|adelant\\w*)\\b.{0,40}\\b${CITA}\\b`,
  ),
  new RegExp(
    `\\b${CITA}\\b.{0,40}\\b(cancelar\\w*|anular\\w*|cambiar\\w*|mover\\w*|aplazar\\w*)\\b`,
  ),
  /\bcancel\w*\s+(tambien\s+)?(la|las|esa|esta)\s+(de|del)\b/,
  new RegExp(
    `\\b(cancel\\w*|reschedul\\w*|postpon\\w*|move|change)\\b.{0,40}\\b${APPOINTMENT}\\b`,
  ),
  new RegExp(`\\b${APPOINTMENT}\\b.{0,40}\\b(cancel\\w*|reschedul\\w*)\\b`),
];

/**
 * Cancelar algo ya dicho, sin la palabra «cita»: «cancélala también»,
 * «cancela también la manicura», «cancel it too», «cancel the manicure».
 * No si lo niega («no la canceles», «No, cancela la manicura» cuando se
 * le acaba de ofrecer, «don't cancel it») ni si habla del extra o de la
 * propuesta (eso no son sus citas).
 */
const CANCELA_ESA: RegExp[] = [
  /\b(cancel|anul)(a|e|ar)(me|te|nos)?(la|lo|las|los)\b/,
  /\b(cancel\w*|anul\w*)\s+(tambien\s+)?(la|el|las|los|mi|mis|esa|ese|esta|este)\s+(?!extra\b|propuesta\b|resumen\b|busqueda\b)[a-z]/,
  /\bcancel\w*\s+(it|that|this|them|those|these)\b/,
  /\bcancel\w*\s+(the|my)\s+(?!extra\b|proposal\b|summary\b|search\b)[a-z]/,
];
const NO_CANCELES =
  /\b(no|nunca|dont|do not|not|never)[\s,]+((la|lo|las|los|me|te)\s+)?(cancel|anul)\w*/;

/**
 * Lo que cancela es la propuesta que aún no se ha hecho («cancela la
 * reserva que me ibas a hacer»), no una de sus citas.
 */
const ES_LA_PROPUESTA =
  /\b(propuesta|proposal|que (me )?(ibas|iba|ibamos|vas|ivas) a|que (me )?(estabas|estas) (preparando|haciendo)|(me )?(has|habias) preparado|preparad[ao]s?|you were (going|about) to)\b/;
/** Pregunta cómo se cancela («si no puedo ir, ¿cómo cancelo la cita?»). */
const COMO_SE_HACE =
  /\b(como|how)\b(\s+\w+){0,4}?\s+(cancel|anul|cambi|mover|mueve|aplaz|reschedul|postpon)\w*/;

/**
 * «la próxima cita», «my next appointment», «mi cita»: solo si no está
 * pidiendo reservar («reserva mi próxima cita con Andrea»).
 */
const SU_PROXIMA_CITA: RegExp[] = [
  new RegExp(`\\b(proxima|proximas|siguiente|siguientes)\\s+${CITA}\\b`),
  new RegExp(`\\b(next|upcoming)\\s+${APPOINTMENT}\\b`),
  /\b(mi|my)\s+(cita|reserva|appointment|booking|reservation)\b/,
];
const QUIERE_RESERVAR =
  /\b(reservar\w*|reservam\w*|reserval[ao]s?|reservo|pedir|pideme|agendar\w*|agendam\w*|sacar|book|make|schedule)\b/;
/** «Mi cita de siempre», «the usual»: repetir lo de siempre es reservar. */
const LO_DE_SIEMPRE =
  /\b(de siempre|como siempre|the usual|my usual|as usual)\b/;

/** «Llévame a mis reservas», «take me to my bookings»: ir a la pantalla. */
const MIS =
  '(mis\\s+(citas|reservas)|my\\s+(appointments|bookings|reservations))';
const IR_A_LA_PANTALLA: RegExp[] = [
  new RegExp(
    `\\b(llevame|llevarme|lleva|abre|abreme|abrir|abrirme|ir|vamos|ve|vete|pasame|mandame|navega)\\b.{0,20}\\b${MIS}\\b`,
  ),
  new RegExp(`\\b(pantalla|seccion|pagina|apartado)\\s+(de\\s+)?${MIS}\\b`),
  new RegExp(`\\b(take|bring|send)\\s+me\\b.{0,15}\\b${MIS}\\b`),
  new RegExp(`\\b(open|go to|navigate to)\\s+(up\\s+)?${MIS}\\b`),
  new RegExp(`\\b${MIS}\\s+(screen|page|section|tab)\\b`),
];
/** …salvo que además pregunte algo de ellas o quiera cancelar o cambiar una. */
const PREGUNTA_O_CAMBIO =
  /\b(cuando|cual|cuales|cuantas|cuantos|que (citas|reservas)|tengo|a que hora|proxima|siguiente|cancel\w*|anul\w*|cambi\w*|mover|mueve\w*|aplaz\w*|when|what|which|how many|do i have|next|reschedul\w*|postpon\w*|move|change)\b/;

/** Sin tildes, en minúsculas y sin apóstrofos («don't» → «dont»). */
const normalizar = (texto: string) =>
  normalizarClave(texto)
    .replace(/[’'`´]/g, '')
    .replace(/\s+/g, ' ');

export function pideSusCitas(texto: string): boolean {
  const t = normalizar(texto);
  if (!t) return false;
  if (IR_A_LA_PANTALLA.some((r) => r.test(t)) && !PREGUNTA_O_CAMBIO.test(t)) {
    return false;
  }
  if (CONSULTA_SUS_CITAS.some((r) => r.test(t))) return true;
  /* Cancelar la propuesta o preguntar cómo se cancela no es cancelar una
     de sus citas: ahí no se obliga (el modelo sigue pudiendo mirarlas). */
  if (ES_LA_PROPUESTA.test(t) || COMO_SE_HACE.test(t)) return false;
  if (CAMBIA_SUS_CITAS.some((r) => r.test(t))) return true;
  if (CANCELA_ESA.some((r) => r.test(t)) && !NO_CANCELES.test(t)) return true;
  if (QUIERE_RESERVAR.test(t) || LO_DE_SIEMPRE.test(t)) return false;
  return SU_PROXIMA_CITA.some((r) => r.test(t));
}

/* ── Añadir un servicio a la hora elegida ─────────────────── */

/**
 * Lo que sigue a «añade un…» o «pon…» y no es un servicio: una nota, una
 * persona, otra cita, o la hora, el profesional o el nombre de la reserva
 * («ponme el hueco de las 11», «pon otro profesional»).
 */
const NO_ES_UN_SERVICIO = new Set([
  'nota',
  'notas',
  'comentario',
  'comentarios',
  'recordatorio',
  'pregunta',
  'duda',
  'consulta',
  'cosa',
  'persona',
  'amigo',
  'amiga',
  'hijo',
  'hija',
  'cita',
  'citas',
  'reserva',
  'reservas',
  'hora',
  'horas',
  'dia',
  'dias',
  'hueco',
  'huecos',
  'turno',
  'turnos',
  'profesional',
  'profesionales',
  'nombre',
  'propina',
  'extra',
  'note',
  'notes',
  'comment',
  'comments',
  'reminder',
  'question',
  'thing',
  'person',
  'friend',
  'son',
  'daughter',
  'appointment',
  'appointments',
  'booking',
  'bookings',
  'reservation',
  'slot',
  'slots',
  'time',
  'day',
  'professional',
  'name',
  'tip',
]);

/**
 * Donde acaba el servicio pedido: «un corte de pelo | justo después»,
 * «una manicura | a las 11», «una manicura | el mismo día». «En» acaba
 * solo delante de un sitio (EN_UN_SITIO).
 */
const FIN_DEL_PEDIDO = new Set([
  'tambien',
  'ademas',
  'justo',
  'despues',
  'luego',
  'a',
  'al',
  'el',
  'para',
  'por',
  'porfa',
  'y',
  'o',
  'con',
  'mejor',
  'too',
  'as',
  'right',
  'after',
  'then',
  'please',
  'and',
  'or',
  'with',
  'for',
  'at',
  'rather',
]);

/**
 * Detrás de «en», lo que dice dónde («una manicura | en el mismo hueco»,
 * «| en Demo Playa»), no lo que es parte del servicio («masaje en
 * pareja», «manicura en gel»).
 */
const EN_UN_SITIO = new Set([
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'mismo',
  'misma',
  'mismos',
  'mismas',
]);

/** Con esto no empieza un servicio («pon la de las 10»). */
const PALABRA_VACIA = new Set([
  'de',
  'del',
  'que',
  'mi',
  'mis',
  'tu',
  'tus',
  'su',
  'sus',
  'las',
  'los',
  'of',
  'to',
  'my',
  'your',
  'one',
]);

const DETERMINANTE_ES = '(un|una|unos|unas|el|la|los|las|otro|otra)';
const DETERMINANTE_EN = '(a|an|the|some|another)';

/**
 * Formas de pedir que se añada un servicio. El grupo «servicio» empieza
 * en lo pedido (se corta luego en FIN_DEL_PEDIDO).
 */
const PIDE_ANADIR: RegExp[] = [
  /* «añádeme también una manicura», «¿me puedes añadir un masaje?», «incluye el lavado» */
  new RegExp(
    `\\b(anad\\w*|agreg\\w*|inclu\\w*)\\s+((tambien|ademas)\\s+)?${DETERMINANTE_ES}\\s+(?<servicio>[a-z].*)$`,
  ),
  /* Con «poner», solo «ponme también…» o «ponme un…»: «ponme el corte a
     las 11» o «pon la manicura en vez del corte» cambian la reserva, no
     añaden nada. */
  new RegExp(
    `\\b(ponme|ponle|pon|ponnos)\\s+(tambien|ademas)\\s+${DETERMINANTE_ES}\\s+(?<servicio>[a-z].*)$`,
  ),
  new RegExp(
    `\\b(ponme|ponle|pon|ponnos)\\s+(un|una|unos|unas)\\s+(?<servicio>[a-z].*)$`,
  ),
  /* «y una manicura también», «una manicura también», «también una manicura» */
  new RegExp(
    `^(y\\s+)?(tambien\\s+|ademas\\s+)?(quiero\\s+|quisiera\\s+)?${DETERMINANTE_ES}\\s+(?<servicio>[a-z].*?)\\s+(tambien|ademas)$`,
  ),
  new RegExp(
    `\\b(tambien|ademas)\\s+((quiero|quisiera|me gustaria)\\s+)?${DETERMINANTE_ES}\\s+(?<servicio>[a-z].*)$`,
  ),
  /* «also add a manicure», «add a massage too», «I'd also like a pedicure» */
  new RegExp(
    `\\b(add|adding)\\s+(also\\s+)?${DETERMINANTE_EN}\\s+(?<servicio>[a-z].*)$`,
  ),
  new RegExp(
    `\\balso\\s+((want|need|like|get|book|have)\\s+)?${DETERMINANTE_EN}\\s+(?<servicio>[a-z].*)$`,
  ),
  new RegExp(
    `^(and\\s+|plus\\s+)?${DETERMINANTE_EN}\\s+(?<servicio>[a-z].*?)\\s+(too|as well)$`,
  ),
];

/** Si busca otra cosa («busca también una peluquería»), no es añadir. */
const BUSCA = /\b(busc\w*|encuentr\w*|find|search\w*|look\w* for)\b/;
/**
 * Cambia una cosa por otra («una manicura en vez del corte», «a manicure
 * instead»): no añade nada. Lo decide el modelo.
 */
const EN_VEZ_DE = /\b(en (vez|lugar)|instead|rather than)\b/;

/** Otra sede o el local: «en otra sede», «en el otro local», «at another branch». */
const UNA_SEDE =
  /\b(?:sede|sedes|local|locales|sucursal|sucursales|salon|location|branch|shop|store)\b/;
/** Otro profesional: «con otra profesional», «with someone else». */
const OTRO_PROFESIONAL =
  /\b(?:con|with)\s+(?:otr[oa]s?|another|other|someone\s+else|alguien\s+mas)\b/;
/**
 * Lo que dice que es para otra persona, una o dos palabras antes: «para
 * mi hija», «el corte de mi hijo», «for my daughter».
 */
const DE_OTRA_PERSONA = new Set([
  'mi',
  'mis',
  'tu',
  'tus',
  'su',
  'sus',
  'para',
  'my',
  'your',
  'his',
  'her',
  'our',
  'their',
  'for',
]);
/** Un nombre con mayúscula detrás de «con», «en», «at» o «with»: «con Ana», «en Demo Centro». */
const CON_UN_NOMBRE =
  /\b(?:[Cc]on|[Ee]n|[Aa]t|[Ww]ith)\s+(?:(?:el|la|los|las|the)\s+)?([A-Z][A-Za-z]*(?:\s+[A-Z][A-Za-z]*)*)/g;

/** Lo que solo une las palabras del nombre de un servicio. */
const UNION_DE_SERVICIO = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'y',
  'e',
  'con',
  'para',
  'en',
  'the',
  'of',
  'and',
  'with',
  'for',
]);
const palabrasDeServicio = (s: string) =>
  normalizar(s)
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 3 && !UNION_DE_SERVICIO.has(p));
/** ¿Es la misma palabra? «cortes» vale por «corte» (desde 4 letras). */
const mismaPalabra = (a: string, b: string) =>
  a === b ||
  (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));

/**
 * Los servicios que ya va a reservar: los de la reserva preparada, los de
 * los huecos que se le enseñaron y el último que buscó.
 */
function serviciosQueYaReserva(ctx: ContextoConversacion): string[] {
  const propuesta = ctx.propuesta?.tipo === 'RESERVA' ? ctx.propuesta : null;
  return [
    ...(propuesta?.tramos ?? []).map((t) => t?.servicio),
    ...(Array.isArray(ctx.huecos) ? ctx.huecos : []).flatMap((h) =>
      (h?.tramos ?? []).map((t) => t?.servicio),
    ),
    ctx.ultimoServicio?.nombre,
  ].filter((s): s is string => typeof s === 'string' && !!s.trim());
}

/**
 * La sede y los profesionales de lo elegido: los de la reserva preparada
 * o, sin ella, los de los huecos que se le enseñaron.
 */
function lugarYProfesionalesElegidos(ctx?: ContextoConversacion | null) {
  const propuesta = ctx?.propuesta?.tipo === 'RESERVA' ? ctx.propuesta : null;
  if (propuesta) {
    return [
      propuesta.sede,
      ...(propuesta.tramos ?? []).map((t) => t?.profesional),
    ];
  }
  return (Array.isArray(ctx?.huecos) ? ctx.huecos : []).flatMap((h) => [
    h?.sede,
    h?.profesional,
  ]);
}

/** Las sedes y los profesionales que ya salieron en la conversación. */
function sedesYProfesionales(ctx?: ContextoConversacion | null) {
  if (!ctx) return [];
  const hecha = ctx.ultimaEjecutada?.tarjeta;
  return [
    ctx.perfil?.profesionalHabitual?.nombre,
    ctx.perfil?.ultimaVisita?.profesional,
    ctx.perfil?.ultimaVisita?.sede,
    ctx.ultimaSede?.nombre,
    ...(Array.isArray(ctx.opciones) ? ctx.opciones : []).map((o) => o?.sede),
    ...(Array.isArray(ctx.huecos) ? ctx.huecos : []).flatMap((h) => [
      h?.sede,
      h?.profesional,
    ]),
    ...(hecha?.tipo === 'confirmada'
      ? [hecha.sede, ...(hecha.citas ?? []).map((c) => c?.profesional)]
      : []),
    hecha?.tipo === 'cancelada' ? hecha.cita?.sede : null,
  ];
}

/**
 * ¿Es para otra persona? «para mi hija», «el corte de mi hijo», «for my
 * daughter», «para 2 personas». En «corte de mujer», «peinado de novia» o
 * «masaje en pareja» es el nombre del servicio, no otra persona.
 */
const paraOtraPersona = (palabras: string[], t: string) =>
  SU_HIJO.test(t) ||
  palabras.some(
    (p, i) =>
      p === 'personas' ||
      p === 'people' ||
      (OTRA_PERSONA.has(p) &&
        palabras
          .slice(Math.max(0, i - 2), i)
          .some((q) => DE_OTRA_PERSONA.has(q))),
  );

/** Las palabras de la sede y los profesionales de lo elegido. */
const palabrasPropias = (ctx?: ContextoConversacion | null) =>
  new Set(lugarYProfesionalesElegidos(ctx).flatMap((x) => palabrasDe(x)));

/**
 * ¿Lo pide para otro día, otra sede, otro profesional u otra persona? «…el
 * sábado», «…en Demo Centro», «…con Ana», «…para mi hija», «for my
 * daughter». Eso no es un extra justo después de lo elegido.
 */
function pideOtraCosa(
  texto: string,
  t: string,
  ctx?: ContextoConversacion | null,
): boolean {
  const { dias, resto } = diasDe(horasDe(t).resto);
  if (dias.length > 0) return true;
  const palabras = resto.split(/[^a-z0-9]+/).filter(Boolean);
  if (paraOtraPersona(palabras, t)) return true;
  if (UNA_SEDE.test(t) || OTRO_PROFESIONAL.test(t)) return true;
  const propias = palabrasPropias(ctx);
  const conMayusculas = texto.normalize('NFD').replace(/\p{Diacritic}/gu, '');
  for (const [, nombre] of conMayusculas.matchAll(CON_UN_NOMBRE)) {
    if (palabrasDe(nombre).some((p) => !propias.has(p))) return true;
  }
  const presentes = new Set(palabras);
  return palabrasDeOtros(sedesYProfesionales(ctx), propias).some((ps) =>
    ps.some((p) => sale(p, presentes)),
  );
}

/** ¿Lo pedido es uno de esos servicios («corte» y «Corte de pelo»)? */
function yaLoReserva(pedido: string, ctx: ContextoConversacion): boolean {
  const pedidas = palabrasDeServicio(pedido);
  return (
    pedidas.length > 0 &&
    serviciosQueYaReserva(ctx).some((nombre) => {
      const suyas = palabrasDeServicio(nombre);
      return pedidas.every((p) => suyas.some((s) => mismaPalabra(p, s)));
    })
  );
}

/**
 * Lo que pide añadir a la hora elegida («añádeme también una manicura» →
 * «manicura»), o null si el mensaje no pide añadir un servicio concreto.
 * Una nota, una persona, otra cita, la hora, el profesional o «sí,
 * añádelo» no lo son. Tampoco si lo pide para otro día, otra sede, otro
 * profesional u otra persona («…el sábado», «…con Ana», «…para mi
 * hija»). Con `ctx`, tampoco el servicio que ya va a reservar («ponme
 * también el corte» con un corte preparado): eso no es un extra.
 */
export function pideAnadir(
  texto: string,
  ctx?: ContextoConversacion | null,
): string | null {
  const t = normalizar(texto);
  if (!t || BUSCA.test(t) || EN_VEZ_DE.test(t) || /\b(no|dont|not)\b/.test(t)) {
    return null;
  }
  if (pideOtraCosa(texto, t, ctx)) return null;
  const propias = palabrasPropias(ctx);
  /* Frase a frase: «Y una manicura también, ¿cuánto sería?» */
  for (const frase of t.split(/[¿?¡!.,;:()"«»]+/)) {
    const limpia = frase.replace(/\s+/g, ' ').trim();
    for (const patron of PIDE_ANADIR) {
      const pedido = patron.exec(limpia)?.groups?.servicio;
      if (!pedido) continue;
      const partes = pedido.split(' ');
      const palabras: string[] = [];
      for (const [i, p] of partes.entries()) {
        if (FIN_DEL_PEDIDO.has(p) || palabras.length >= 5) break;
        const detras = partes[i + 1] ?? '';
        if (p === 'en' && (EN_UN_SITIO.has(detras) || propias.has(detras))) {
          break;
        }
        palabras.push(p);
      }
      const primera = palabras[0] ?? '';
      if (
        !primera ||
        NO_ES_UN_SERVICIO.has(primera) ||
        PALABRA_VACIA.has(primera)
      ) {
        continue;
      }
      const servicio = palabras.join(' ');
      if (ctx && yaLoReserva(servicio, ctx)) return null;
      return servicio;
    }
  }
  return null;
}

/* ── Un «sí» claro a la propuesta ─────────────────────────── */

type TipoPropuesta = PropuestaGuardada['tipo'];

/**
 * Un «sí» explícito, o dar paso a hacerlo («adelante», «go ahead»). Con
 * esto (o con un verbo de confirmar) el mensaje puede llevar además
 * cortesía: «Sí, gracias», «Adelante, perfecto».
 */
const SI_EXPLICITO = new Set(['si', 'yes', 'yep', 'yeah', 'adelante', 'hazlo']);
/** …o en varias palabras. */
const SI_EXPLICITO_EN_VARIAS = [
  ['claro', 'que', 'si'],
  ['por', 'supuesto'],
  ['of', 'course'],
  ['go', 'ahead'],
  ['do', 'it'],
];
/**
 * Un «sí» a secas que no es explícito: vale solo, o con otro «sí», pero no
 * con cortesía. «Ok, gracias» o «Vale, perfecto» pueden ser despedirse.
 */
const SI_A_SECAS = new Set([
  'vale',
  'ok',
  'okay',
  'okey',
  'dale',
  'claro',
  'sure',
]);
const SI_A_SECAS_EN_VARIAS = [['de', 'acuerdo']];
/**
 * Cortesía o acuerdo: solo junto a un «sí» explícito o a un verbo de
 * confirmar («Sí, gracias», «Sí, me va bien», «Yes, that works»). Solos
 * («Gracias», «Perfecto», «Sounds good») no son un «sí».
 */
const CORTESIA = [
  ['muchisimas', 'gracias'],
  ['muchas', 'gracias'],
  ['mil', 'gracias'],
  ['gracias'],
  ['perfecto'],
  ['perfecta'],
  ['genial'],
  ['estupendo'],
  ['me', 'va', 'bien'],
  ['me', 'viene', 'bien'],
  ['me', 'parece', 'bien'],
  ['esta', 'bien'],
  ['muy', 'bien'],
  ['correcto'],
  ['eso', 'es'],
  ['asi', 'es'],
  ['thank', 'you'],
  ['thanks', 'a', 'lot'],
  ['many', 'thanks'],
  ['thanks'],
  ['perfect'],
  ['great'],
  ['sounds', 'good'],
  ['that', 'works'],
  ['works', 'for', 'me'],
  ['thats', 'fine'],
  ['correct'],
];
/** Lo que puede ir con cualquier «sí»: «por favor» y lo que une. */
const CON_EL_SI = [
  ['por', 'favor'],
  ['porfa'],
  ['porfavor'],
  ['please'],
  ['y'],
  ['and'],
];
/** Lo que puede ir delante del verbo: «I confirm», «quiero reservarlo». */
const ANTES_DEL_VERBO = new Set(['i', 'quiero']);
/**
 * Una conjunción al final («Sí, y», «Vale, pero», «Yes, and»): el mensaje
 * se quedó a medias y no es un «sí» a secas.
 */
const A_MEDIAS = new Set(['y', 'e', 'o', 'u', 'pero', 'and', 'or', 'but']);
/** Confirmar sin decir qué: vale para las dos («confirmo», «confírmala»). */
const CONFIRMAR = new Set([
  'confirmo',
  'confirma',
  'confirmar',
  'confirmarla',
  'confirmarlo',
  'confirmado',
  'confirmada',
  'confirmala',
  'confirmalo',
  'confirmamela',
  'confirmamelo',
  'confirm',
  'confirmed',
]);
/** Reservar no vale para una cancelación, ni cancelar para una reserva. */
const VERBOS_DE: Record<TipoPropuesta, Set<string>> = {
  RESERVA: new Set([
    'reserva',
    'reservala',
    'reservalo',
    'reservamela',
    'reservamelo',
    'reservar',
    'reservarla',
    'reservarlo',
    'book',
  ]),
  CANCELACION: new Set([
    'cancela',
    'cancelala',
    'cancelalo',
    'cancelamela',
    'cancelamelo',
    'cancelar',
    'cancelarla',
    'cancelarlo',
    'anula',
    'anulala',
    'anulalo',
    'anular',
    'anularla',
    'anularlo',
    'cancel',
  ]),
};
/**
 * Lo que puede confirmar («confirmo la reserva»): lo de su propuesta.
 * «La cita» sola no vale para una cancelación: «confirmo la cita» puede
 * querer decir que se la queda.
 */
const LO_QUE_CONFIRMA: Record<TipoPropuesta, Set<string>> = {
  RESERVA: new Set([
    'reserva',
    'booking',
    'reservation',
    'cita',
    'appointment',
    'it',
  ]),
  CANCELACION: new Set(['cancelacion', 'cancellation', 'it']),
};
/** Lo que se reserva o se cancela («cancela la cita», «book it»). */
const LO_QUE_RESERVA_O_CANCELA = new Set([
  'cita',
  'appointment',
  'reserva',
  'booking',
  'reservation',
  'it',
]);
/** Todo lo que puede ir detrás del verbo, sea de la propuesta que sea. */
const ALGO_DETRAS = new Set([
  ...LO_QUE_RESERVA_O_CANCELA,
  'cancelacion',
  'cancellation',
]);
/** Lo que va delante («la reserva», «my booking»). */
const DELANTE = new Set([
  'la',
  'el',
  'mi',
  'esa',
  'esta',
  'the',
  'my',
  'that',
  'this',
]);

/**
 * ¿Dice que sí a la propuesta, sin nada más? Vale:
 *  · un «sí» explícito (sí, claro que sí, por supuesto, yes, yep, yeah,
 *    of course) o dar paso a hacerlo (adelante, hazlo, go ahead, do it);
 *  · confirmar lo que es de esa propuesta: «confirmo», «resérvala»,
 *    «quiero reservarlo» o «confirmo la reserva» a una reserva;
 *    «cancélala», «cancelar» o «confirmo la cancelación» a una
 *    cancelación;
 *  · un «sí» a secas que no es explícito (vale, ok, dale, claro, de
 *    acuerdo, sure), solo o con los de arriba.
 * Con un «sí» explícito o un verbo de confirmar, puede llevar además
 * cortesía o acuerdo: «Sí, gracias», «Sí, me va bien», «Yes, that works».
 * Sin ellos no: «ok, gracias», «Perfecto» o «Sounds good» pueden ser
 * despedirse. Todo puede ir con «por favor». Con cualquier otra cosa (un
 * día, una hora, otra persona, «pero», «no», una pregunta) no, ni si acaba
 * en «y», «o», «pero», «and», «or» o «but» («Sí, y»): se envió a medias.
 * Entonces decide el modelo, que tiene que preguntar.
 */
export function esSoloUnSi(texto: string, tipo: TipoPropuesta): boolean {
  const t = normalizar(texto);
  if (!t || /[?¿]/.test(t)) return false;
  const p = t.split(/[^a-z0-9]+/).filter(Boolean);
  if (p.length === 0 || p.length > 8) return false;
  /* «Sí, y», «ok y», «Yes, and»: se envió a medias, falta lo que venía */
  if (A_MEDIAS.has(p[p.length - 1])) return false;
  const empiezaAqui = (frase: string[], i: number) =>
    frase.every((palabra, k) => p[i + k] === palabra);
  const frase = (frases: string[][], i: number) =>
    frases.find((f) => empiezaAqui(f, i));
  /* dice: algún «sí»; explicito: un «sí» explícito o un verbo de
     confirmar; cortes: cortesía, que solo vale con lo explícito */
  let dice = false;
  let explicito = false;
  let cortes = false;
  for (let i = 0; i < p.length; i++) {
    const varias =
      frase(SI_EXPLICITO_EN_VARIAS, i) ?? frase(SI_A_SECAS_EN_VARIAS, i);
    if (varias) {
      dice = true;
      if (SI_EXPLICITO_EN_VARIAS.includes(varias)) explicito = true;
      i += varias.length - 1;
      continue;
    }
    const cortesia = frase(CORTESIA, i);
    if (cortesia) {
      cortes = true;
      i += cortesia.length - 1;
      continue;
    }
    const acompana = frase(CON_EL_SI, i);
    if (acompana) {
      i += acompana.length - 1;
      continue;
    }
    if (SI_EXPLICITO.has(p[i]) || /^si+$/.test(p[i])) {
      dice = true;
      explicito = true;
      continue;
    }
    if (SI_A_SECAS.has(p[i])) {
      dice = true;
      continue;
    }
    /* «I confirm», «quiero reservarlo» */
    if (ANTES_DEL_VERBO.has(p[i])) i += 1;
    const verbo = p[i] ?? '';
    const confirma = CONFIRMAR.has(verbo);
    if (!confirma && !VERBOS_DE[tipo].has(verbo)) return false;
    dice = true;
    explicito = true;
    /* Si dice qué confirma, tiene que ser lo de esta propuesta. */
    let j = i + 1;
    if (DELANTE.has(p[j] ?? '')) j += 1;
    if (j > i + 1 || ALGO_DETRAS.has(p[j] ?? '')) {
      const valen = confirma ? LO_QUE_CONFIRMA[tipo] : LO_QUE_RESERVA_O_CANCELA;
      if (!valen.has(p[j] ?? '')) return false;
      i = j;
    }
  }
  return dice && (explicito || !cortes);
}

/* ── ¿La respuesta de antes solo pedía confirmar? ─────────── */

/**
 * Las palabras que puede llevar la pregunta, además de las de la
 * propuesta (sus servicios, sus profesionales, su sede, su dirección, su
 * día y su hora) y de su verbo. Nada que añada, dé a elegir, cambie algo o
 * lo deje como está: ni «también», «otra», «o», «añadir», ni «dejo».
 */
const PREGUNTA_DE_CONFIRMAR = new Set([
  /* español */
  'lo',
  'la',
  'los',
  'las',
  'le',
  'les',
  'te',
  'me',
  'se',
  'nos',
  'ti',
  'el',
  'del',
  'de',
  'a',
  'al',
  'en',
  'con',
  'para',
  'por',
  'que',
  'si',
  'y',
  'tu',
  'tus',
  'su',
  'sus',
  'mi',
  'mis',
  'un',
  'una',
  'ya',
  'entonces',
  'pues',
  'asi',
  'ahora',
  'todo',
  'toda',
  'esta',
  'este',
  'esto',
  'eso',
  'ese',
  'esa',
  'bien',
  'correcto',
  'ok',
  'vale',
  'perfecto',
  'listo',
  'lista',
  'quieres',
  'quiere',
  'deseas',
  'desea',
  'gustaria',
  'puedo',
  'podemos',
  'procedo',
  'procedemos',
  'proceda',
  'procedamos',
  'adelante',
  'parece',
  'acuerdo',
  'hago',
  'hacemos',
  'haga',
  'cierro',
  'cerramos',
  'seguimos',
  'sigo',
  'continuo',
  'continuamos',
  'cita',
  'dia',
  'hora',
  'va',
  'viene',
  'final',
  'definitiva',
  'definitivo',
  'seguro',
  'segura',
  'seguros',
  'seguras',
  'estas',
  'verdad',
  'aqui',
  'tienes',
  'resumen',
  'detalles',
  /* cortesía: «¿Confírmala, por favor?», «¿Puedes confirmarla?» */
  'favor',
  'porfa',
  'porfavor',
  'puedes',
  'podrias',
  /* inglés */
  'i',
  'you',
  'we',
  'it',
  'this',
  'that',
  'the',
  'an',
  'your',
  'my',
  'our',
  'for',
  'at',
  'on',
  'in',
  'with',
  'to',
  'so',
  'then',
  'now',
  'just',
  'and',
  'do',
  'does',
  'shall',
  'should',
  'can',
  'could',
  'may',
  'would',
  'want',
  'like',
  'go',
  'ahead',
  'proceed',
  'is',
  'are',
  'okay',
  'alright',
  'right',
  'correct',
  'fine',
  'good',
  'sounds',
  'sound',
  'everything',
  'all',
  'set',
  'ready',
  'let',
  'lets',
  'us',
  'please',
  'appointment',
  'sure',
  'youd',
  'youre',
  'here',
  'heres',
  'summary',
  'details',
  /* cortesía: «Could you kindly confirm it?», «Would you mind confirming?» */
  'kindly',
  'mind',
]);
/** Lo que pide confirmar: sin esto (o su verbo), la pregunta es de otra cosa. */
const PIDE_CONFIRMAR =
  /\b(confirm\w*|procedo|procedemos|proceed|adelante|go ahead|parece bien|todo (bien|correcto|listo)|esta bien|de acuerdo|is (that|it|everything) (ok|okay|right|correct|alright|fine)|sounds? good|shall i|should i|do it|lo hago|hago la|cierro)\b/;
/** El verbo de cada propuesta («¿te la reservo?», «shall I cancel it?»). */
const VERBO_DE: Record<TipoPropuesta, RegExp> = {
  RESERVA: /^(reserv|book|agend)/,
  CANCELACION: /^(cancel|anul)/,
};
/** En una cancelación, «¿Cancelo tu reserva?»: la reserva es la cita que se cancela. */
const LA_CITA_QUE_SE_CANCELA = new Set(['reserva', 'booking', 'reservation']);
/**
 * Dejarla como está, mantenerla o quedársela: con un «sí» a «¿La dejo
 * así?» quiere que siga, no que se cancele ni que se reserve otra cosa.
 */
const LA_DEJA =
  /\b(?:dej\w*|manten\w*|mantien\w*|mantuv\w*|conserv\w*|qued\w*\s+con|quedar(?:te|se|me|nos)\w*|(?:te|se|me|nos)\s+(?:la|lo|las|los)\s+qued\w*|keep\w*|kept|leav\w*|left|stay\w*)\b/;
/** Lo que nombra la cancelación («¿La cancelo?», «¿Confirmas la cancelación?»). */
const NOMBRA_LA_CANCELACION = /\b(?:cancel|anul)\w*/;
/** Más de una cita, o todas: una cancelación es de una sola. */
const VARIAS = new Set([
  'las',
  'los',
  'les',
  'todo',
  'toda',
  'todas',
  'todos',
  'ambas',
  'ambos',
  'dos',
  'them',
  'both',
  'all',
  'everything',
]);
/** «Mañana» detrás de esto es la franja («por la mañana»), no el día. */
const ANTES_DE_LA_FRANJA = new Set(['la', 'esta', 'cada', 'toda', 'media']);
/**
 * Las franjas del día, en minutos (desde, hasta): «¿te la reservo por la
 * tarde?» pregunta por otra hora si la propuesta es a las 10:00.
 */
const FRANJAS: Record<string, [number, number]> = {
  manana: [0, 14 * 60],
  morning: [0, 12 * 60],
  mediodia: [11 * 60, 16 * 60],
  tarde: [12 * 60, 21 * 60],
  afternoon: [12 * 60, 18 * 60],
  noche: [19 * 60, 24 * 60],
  evening: [17 * 60, 24 * 60],
  night: [19 * 60, 24 * 60],
  madrugada: [0, 7 * 60],
};
/**
 * Algo más a lo que decir que sí: otra opción, una condición o algo que se
 * añade («si prefieres…», «con Ana en vez de Lucía», «o a las 12:00»,
 * «también», «instead», «if you want»).
 */
const OTRA_OPCION = new RegExp(
  String.raw`\b(?:o|u|otra|otro|otras|otros|alternativas?|opcion|opciones|pero|sino|tambien|ademas|prefier\w*|prefer\w*|si\s+quieres|si\s+lo\s+deseas|si\s+deseas|si\s+no|en\s+vez|en\s+lugar|instead|alternativ\w*|another|other|others|or|but|otherwise|rather|also|too|plus|options?|as\s+well|if\s+you\s+(?:want|wish|like|would|need|prefer)|if\s+youd|if\s+not)\b`,
);
/** Otra cita suya que sigue ahí («sigue reservada», «your other appointment», «still booked»). */
const OTRA_CITA =
  /\b(?:sigue|siguen|seguira|seguiran|continua|continuan)\s+(?:\w+\s+)?(?:reservad\w*|activ\w*|en pie|confirmad\w*|programad\w*|agendad\w*|vigente\w*|pendiente\w*)|\bstill\s+(?:booked|on|active|reserved|scheduled|confirmed|there|in\s+place|pending)\b|\b(?:la\s+otra|el\s+otro|las\s+otras|los\s+otros)\b|\bother\s+(?:appointment|booking|reservation)s?\b/;
/** Otra persona: la propuesta es solo para quien escribe. */
const OTRA_PERSONA = new Set([
  'hijo',
  'hija',
  'hijos',
  'hijas',
  'nino',
  'nina',
  'ninos',
  'ninas',
  'marido',
  'mujer',
  'esposo',
  'esposa',
  'pareja',
  'novio',
  'novia',
  'amigo',
  'amiga',
  'amigos',
  'amigas',
  'madre',
  'padre',
  'mama',
  'papa',
  'hermano',
  'hermana',
  'abuelo',
  'abuela',
  'personas',
  'daughter',
  'kid',
  'kids',
  'child',
  'children',
  'husband',
  'wife',
  'partner',
  'boyfriend',
  'girlfriend',
  'friend',
  'friends',
  'mother',
  'father',
  'mum',
  'mom',
  'dad',
  'brother',
  'sister',
  'people',
]);
/** «son» en inglés es «hijo»; en español, «son las 10:00». */
const SU_HIJO = /\b(?:your|my|his|her|their|our|for)\s+sons?\b/;
/**
 * Servicios de siempre: si la respuesta nombra uno que no es de la
 * propuesta, habla de otra cosa («¿Te añado una manicura?»). Ni «pelo» ni
 * «uñas» («unas» es también «unas»).
 */
const SERVICIOS = new Set([
  'corte',
  'cortes',
  'manicura',
  'manicuras',
  'pedicura',
  'pedicuras',
  'tinte',
  'tintes',
  'mechas',
  'masaje',
  'masajes',
  'depilacion',
  'peinado',
  'peinados',
  'lavado',
  'barba',
  'afeitado',
  'cejas',
  'pestanas',
  'maquillaje',
  'limpieza',
  'tratamiento',
  'keratina',
  'alisado',
  'extensiones',
  'haircut',
  'haircuts',
  'manicure',
  'manicures',
  'pedicure',
  'pedicures',
  'highlights',
  'massage',
  'massages',
  'waxing',
  'blowdry',
  'beard',
  'shave',
  'eyebrows',
  'brows',
  'lashes',
  'eyelashes',
  'makeup',
  'keratin',
  'extensions',
  'facial',
  'nails',
]);
/**
 * El mismo servicio dicho en el otro idioma o de otra forma: la propuesta
 * guarda «Corte de pelo» y la respuesta en inglés dice «haircut».
 */
const GLOSARIO: string[][] = [
  [
    'corte',
    'cortes',
    'cortar',
    'cortarte',
    'cortarse',
    'cortarme',
    'haircut',
    'haircuts',
    'cut',
    'trim',
  ],
  ['pelo', 'cabello', 'hair'],
  ['manicura', 'manicuras', 'manicure', 'manicures', 'nails', 'unas'],
  ['pedicura', 'pedicuras', 'pedicure', 'pedicures'],
  ['masaje', 'masajes', 'massage', 'massages'],
  ['relajante', 'relaxing'],
  ['tinte', 'tintes', 'color', 'colour', 'dye', 'coloracion'],
  ['mechas', 'highlights', 'balayage'],
  ['semipermanente', 'semipermanent', 'gel', 'shellac'],
  ['barba', 'beard'],
  ['afeitado', 'shave', 'shaving'],
  ['depilacion', 'cera', 'waxing', 'wax'],
  ['peinado', 'peinados', 'styling', 'blowdry', 'blow', 'dry'],
  ['lavado', 'wash', 'lavar'],
  ['cejas', 'eyebrows', 'eyebrow', 'brows'],
  ['pestanas', 'eyelashes', 'lashes'],
  ['maquillaje', 'makeup'],
  ['facial', 'faciales'],
  ['limpieza', 'cleaning', 'cleansing'],
  ['tratamiento', 'treatment'],
  ['keratina', 'keratin'],
  ['alisado', 'straightening'],
  ['extensiones', 'extensions'],
];
/**
 * Lo que puede ir con mayúscula en mitad de una frase sin ser un nombre:
 * «I», «AM», «OK», la moneda, el IVA.
 */
const MAYUSCULA_SIN_NOMBRE = new Set([
  'i',
  'ive',
  'im',
  'ill',
  'id',
  'am',
  'pm',
  'ok',
  'okay',
  'eur',
  'usd',
  'cop',
  'iva',
  'vat',
  'bookmy',
  'app',
]);
/** Lo que no distingue un nombre de otro («Demo Centro» y «Demo Playa» se distinguen por «centro»). */
const VACIA = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'y',
  'e',
  'o',
  'u',
  'con',
  'en',
  'para',
  'por',
  'a',
  'al',
  'un',
  'una',
  'unos',
  'unas',
  'mi',
  'tu',
  'su',
  'the',
  'of',
  'and',
  'with',
  'for',
  'at',
  'on',
  'in',
  'an',
  'to',
  'my',
  'your',
]);
/** Los meses, para leer «18 de diciembre» o «December 21st». */
const MES: ReadonlyMap<string, number> = new Map([
  ['enero', 1],
  ['febrero', 2],
  ['marzo', 3],
  ['abril', 4],
  ['mayo', 5],
  ['junio', 6],
  ['julio', 7],
  ['agosto', 8],
  ['septiembre', 9],
  ['setiembre', 9],
  ['octubre', 10],
  ['noviembre', 11],
  ['diciembre', 12],
  ['january', 1],
  ['february', 2],
  ['march', 3],
  ['april', 4],
  ['may', 5],
  ['june', 6],
  ['july', 7],
  ['august', 8],
  ['september', 9],
  ['october', 10],
  ['november', 11],
  ['december', 12],
]);
/** Las horas en letra («a las diez», «at ten»). */
const NUMERO: Record<string, number> = {
  una: 1,
  uno: 1,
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
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};
/** Los minutos en letra («y media», «y cuarto», «menos diez», «ten thirty»). */
const MINUTOS: Record<string, number> = {
  media: 30,
  cuarto: 15,
  cinco: 5,
  diez: 10,
  veinte: 20,
  veinticinco: 25,
  thirty: 30,
  fifteen: 15,
  'forty five': 45,
};
const HORA_EN_LETRA =
  'una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce';
const HOUR_IN_WORDS =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve';
/** Lo que la pregunta necesita saber de fuera de la propuesta. */
export interface DatosDeLaPregunta {
  /** hoy (YYYY-MM-DD), para leer «mañana» u «hoy» en la respuesta */
  hoy?: string | null;
  /** su nombre de pila: «¿Te la reservo, Lucía?» */
  nombre?: string | null;
  /**
   * Las sedes, servicios y profesionales que ya salieron en la
   * conversación: si la respuesta nombra uno que no es de la propuesta,
   * habla de otra cosa.
   */
  conocidos?: ReadonlyArray<string | null | undefined>;
}

/** Una hora de la respuesta, en minutos; exacta si dice am/pm o la franja («de la tarde»). */
interface HoraDicha {
  minutos: number;
  exacta: boolean;
}

/** Un día de la respuesta, por partes: lo que dice tiene que ser del día de la propuesta. */
interface DiaDicho {
  /** hoy 0, mañana 1, pasado mañana 2, ayer -1 */
  desplazamiento?: number;
  /** 0 = domingo */
  diaSemana?: number;
  diaMes?: number;
  mes?: number;
  anio?: number;
  /** «la semana que viene», «el finde», «este mes»: no es un día */
  otro?: boolean;
}

/** Un precio («18 €», «45.000 COP», «$ 25.000»): no cambia lo que se confirma. */
const PRECIO =
  /(?:[$€]\s*\d[\d.,]*)|(?:\b\d[\d.,]*\s*(?:€|eur\b|euros?\b|usd\b|cop\b|pesos?\b|dolares\b|dollars?\b))/g;

/**
 * Como normalizar, pero sin juntar las líneas (una lista sin puntos no es
 * parte de la pregunta) y sin los precios, que no cambian lo que se
 * confirma. «10.30» es una hora, y «a.m.» se queda en «am»: que sus
 * puntos no partan la frase.
 */
const normalizarRespuesta = (texto: string) =>
  normalizarClave(texto)
    .replace(/[’'`´]/g, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(PRECIO, ' ')
    .replace(/\b(\d{1,2})\.(\d{2})\b/g, '$1:$2')
    .replace(/\b([ap])\.\s?m\b\.?/g, '$1m');

/**
 * Las horas de un texto ya normalizado («10:00», «10:30h», «5pm», «a las
 * 10», «a las diez y media», «a las 4 de la tarde», «at ten», «half past
 * nine», «noon»), y el texto sin ellas.
 */
function horasDe(texto: string): { horas: HoraDicha[]; resto: string } {
  const horas: HoraDicha[] = [];
  const apunta = (
    hora: number,
    minutos: number,
    sufijo?: string,
    franja?: string,
  ) => {
    let h = hora;
    let exacta = h >= 13;
    if (sufijo === 'pm' && h < 12) h += 12;
    if (sufijo === 'am' && h === 12) h = 0;
    if (sufijo === 'am' || sufijo === 'pm') exacta = true;
    if ((franja === 'tarde' || franja === 'noche') && h < 12) h += 12;
    if (franja === 'mediodia' && h <= 4) h += 12;
    if (franja) exacta = true;
    horas.push({
      minutos: (((h * 60 + minutos) % 1440) + 1440) % 1440,
      exacta,
    });
    return ' ';
  };
  const numero = (n: string) => NUMERO[n] ?? Number(n);
  const minutos = (n?: string) =>
    n === undefined ? 0 : (MINUTOS[n.replace(/[\s-]+/g, ' ')] ?? Number(n));
  const FRANJA_DETRAS = String.raw`(?:\s+(?:de\s+la|por\s+la|en\s+la)\s+(manana|tarde|noche|madrugada)\b|\s+(?:del\s+)?(mediodia)\b)?`;
  const resto = texto
    .replace(
      new RegExp(
        String.raw`\b(?:las?\s+)?(\d{1,2})[:h](\d{2})(?:\s*(am|pm|h|hrs?)\b)?` +
          FRANJA_DETRAS,
        'g',
      ),
      (_, h: string, m: string, s?: string, f1?: string, f2?: string) =>
        apunta(Number(h), Number(m), s, f1 ?? f2),
    )
    .replace(
      /\b(?:las?\s+)?(\d{1,2})\s*(am|pm)\b/g,
      (_, h: string, s: string) => apunta(Number(h), 0, s),
    )
    .replace(/\b(?:las?\s+)?(\d{1,2})h\b/g, (_, h: string) =>
      apunta(Number(h), 0),
    )
    .replace(/\b(\d{1,2})\s*oclock\b/g, (_, h: string) => apunta(Number(h), 0))
    /* «a las 10», «la una y media», «las diez menos cuarto de la noche» */
    .replace(
      new RegExp(
        String.raw`\blas?\s+(\d{1,2}|${HORA_EN_LETRA})\b(?!\s*(?:citas|opciones|reservas|sesiones|personas|servicios|veces|propuestas|alternativas|huecos|horas|semanas|dias|primeras|ultimas)\b)` +
          String.raw`(?:\s+y\s+(media|cuarto|\d{1,2}|cinco|diez|veinte|veinticinco)\b)?` +
          String.raw`(?:\s+menos\s+(cuarto|\d{1,2}|cinco|diez|veinte|veinticinco)\b)?` +
          String.raw`(?:\s+en\s+punto\b)?` +
          FRANJA_DETRAS,
        'g',
      ),
      (_, h: string, y?: string, menos?: string, f1?: string, f2?: string) => {
        const base = numero(h);
        return menos !== undefined
          ? apunta(base - 1, 60 - minutos(menos), undefined, f1 ?? f2)
          : apunta(base, minutos(y), undefined, f1 ?? f2);
      },
    )
    /* «at 10», «at ten thirty», «around 9 am» (no «at one of…», «the 21st») */
    .replace(
      new RegExp(
        String.raw`\b(?:at|around|by|from|until|till|before|after)\s+(\d{1,2}|${HOUR_IN_WORDS})(?:\s+(thirty|fifteen|forty[\s-]*five|oclock))?(?:\s*(am|pm))?\b(?!\s*(?:st|nd|rd|th|of)\b)`,
        'g',
      ),
      (_, h: string, m?: string, s?: string) =>
        apunta(numero(h), m === 'oclock' ? 0 : minutos(m), s),
    )
    .replace(
      new RegExp(
        String.raw`\b(half|quarter)\s+(past|to)\s+(\d{1,2}|${HOUR_IN_WORDS})\b`,
        'g',
      ),
      (_, cuanto: string, sentido: string, h: string) => {
        const m = cuanto === 'half' ? 30 : 15;
        return sentido === 'past'
          ? apunta(numero(h), m)
          : apunta(numero(h) - 1, 60 - m);
      },
    )
    .replace(/\b(?:noon|midday)\b/g, () => apunta(12, 0, 'pm'))
    .replace(/\bmidnight\b/g, () => apunta(0, 0, 'am'));
  return { horas, resto };
}

/**
 * Los días de un texto ya normalizado y sin horas («mañana», «el viernes
 * 18 de diciembre», «18/12», «Monday the 21st», «this afternoon», «la
 * semana que viene»), y el texto sin ellos. «Por la mañana» es la franja:
 * se queda.
 */
function diasDe(texto: string): { dias: DiaDicho[]; resto: string } {
  const dias: DiaDicho[] = [];
  const apunta = (d: DiaDicho, cambio = ' ') => {
    dias.push(d);
    return cambio;
  };
  const numeroDeDia = (n?: string) =>
    n === undefined ? undefined : parseInt(n, 10);
  const meses = [...MES.keys()].filter((m) => m !== 'may').join('|');
  const semana = [...DIA_DE_LA_SEMANA.keys()].join('|');
  const resto = texto
    .replace(
      /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g,
      (_, a: string, m: string, d: string) =>
        apunta({ anio: Number(a), mes: Number(m), diaMes: Number(d) }),
    )
    .replace(
      /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/g,
      (_, d: string, m: string, a?: string) =>
        apunta({
          diaMes: Number(d),
          mes: Number(m),
          ...(a ? { anio: a.length === 2 ? 2000 + Number(a) : Number(a) } : {}),
        }),
    )
    .replace(/\b(?:pasado\s+manana|(?:the\s+)?day\s+after\s+tomorrow)\b/g, () =>
      apunta({ desplazamiento: 2 }),
    )
    /* «esta mañana»: hoy, y la franja se queda para mirarla */
    .replace(
      /\b(?:esta|this)\s+(manana|tarde|noche|morning|afternoon|evening|night)\b/g,
      (_, franja: string) => apunta({ desplazamiento: 0 }, ` la ${franja} `),
    )
    .replace(/\btonight\b/g, () => apunta({ desplazamiento: 0 }, ' noche '))
    .replace(/\b(?:hoy|today)\b/g, () => apunta({ desplazamiento: 0 }))
    .replace(/\b(?:ayer|yesterday)\b/g, () => apunta({ desplazamiento: -1 }))
    .replace(
      /(?<!\b(?:la|las|esta|una|cada|toda|media|por)\s+)\bmanana\b/g,
      () => apunta({ desplazamiento: 1 }),
    )
    .replace(/\btomorrow\b/g, () => apunta({ desplazamiento: 1 }))
    /* «el lunes 21», «Monday the 21st», «Saturday, 19th» */
    .replace(
      new RegExp(
        String.raw`\b(${semana})\b(?:,?\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b)?`,
        'g',
      ),
      (_, dia: string, n?: string) =>
        apunta({
          diaSemana: DIA_DE_LA_SEMANA.get(dia),
          ...(n ? { diaMes: numeroDeDia(n) } : {}),
        }),
    )
    /* «18 de diciembre», «21st December», «December 21st, 2026»; «may» solo con número */
    .replace(
      new RegExp(
        String.raw`\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+(?:de\s+|of\s+)?)?(${meses})\b(?:\s+(\d{1,2})(?:st|nd|rd|th)?\b)?(?:,?\s+(?:de\s+|del\s+)?(\d{4})\b)?`,
        'g',
      ),
      (_, d1?: string, mes?: string, d2?: string, a?: string) =>
        apunta({
          mes: MES.get(mes ?? ''),
          ...(d1 || d2 ? { diaMes: numeroDeDia(d1 ?? d2) } : {}),
          ...(a ? { anio: Number(a) } : {}),
        }),
    )
    .replace(
      /\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?may|may\s+(\d{1,2})(?:st|nd|rd|th)?)\b/g,
      (_, d1?: string, d2?: string) =>
        apunta({ mes: 5, diaMes: numeroDeDia(d1 ?? d2) }),
    )
    /* «el 18», «del 23», «día 18», «the 21st» */
    .replace(
      /\b(?:el|del|al|dia|day|the|on)\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*(?:%|personas|people|minutos|minutes|min|horas|hours)\b)/g,
      (m: string, n: string) =>
        apunta({ diaMes: numeroDeDia(n) }, ` ${m.split(/\s+/)[0]} `),
    )
    .replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/g, (_, n: string) =>
      apunta({ diaMes: numeroDeDia(n) }),
    )
    .replace(/\b(20\d{2})\b/g, (_, a: string) => apunta({ anio: Number(a) }))
    .replace(
      /\b(?:semana|semanas|finde|findes|weekend|weekends|week|weeks|mes|meses|month|months)\b/g,
      () => apunta({ otro: true }),
    );
  return { dias, resto };
}

/** ¿Es este día del texto el día de la propuesta (YYYY-MM-DD)? */
function esSuDia(d: DiaDicho, dia: string | null, hoy: string | null): boolean {
  if (d.otro || !dia) return false;
  if (d.desplazamiento !== undefined) {
    return !!hoy && sumarDias(hoy, d.desplazamiento) === dia;
  }
  if (d.diaSemana !== undefined && diaSemanaDeDia(dia) !== d.diaSemana) {
    return false;
  }
  if (d.diaMes !== undefined && Number(dia.slice(8, 10)) !== d.diaMes) {
    return false;
  }
  if (d.mes !== undefined && Number(dia.slice(5, 7)) !== d.mes) return false;
  if (d.anio !== undefined && Number(dia.slice(0, 4)) !== d.anio) return false;
  return true;
}

/**
 * El día de la propuesta: el de la reserva, o el de la cita que se cancela
 * (su tarjeta lo dice como «mañana» o «el miércoles 23»). Null si no se
 * sabe: entonces ningún día dicho puede ser el suyo.
 */
function diaDeLaPropuesta(
  propuesta: PropuestaGuardada,
  hoy: string | null,
): string | null {
  if (propuesta.tipo === 'RESERVA') {
    return esDiaValido(propuesta.dia) ? propuesta.dia : null;
  }
  if (!hoy || !propuesta.cita?.fecha) return null;
  const { dias } = diasDe(
    horasDe(normalizarRespuesta(propuesta.cita.fecha)).resto,
  );
  if (dias.length === 0) return null;
  for (let n = 0; n <= 62; n++) {
    const dia = sumarDias(hoy, n);
    if (dias.every((d) => esSuDia(d, dia, hoy))) return dia;
  }
  return null;
}

/** Minutos de «HH:mm», o null. */
function minutosDe(hhmm: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * La hora, en minutos, de empezar (`inicio`) o de acabar (`fin`) cada
 * servicio de una reserva, en su orden; null la que no se sabe. Con la
 * hora de la propuesta para leer las que vienen en ISO.
 */
function horasDeCadaTramo(
  propuesta: PropuestaGuardada,
  cual: 'inicio' | 'fin',
): Array<number | null> {
  const base = minutosDe(propuesta.hora ?? propuesta.cita?.hora);
  if (base === null) return [];
  const tramos =
    propuesta.tipo === 'RESERVA' && Array.isArray(propuesta.tramos)
      ? propuesta.tramos
      : [];
  const empieza = Date.parse(tramos[0]?.inicio ?? '');
  return tramos.map((tramo) => {
    const instante = tramo?.[cual];
    const hhmm = minutosDe(instante);
    if (hhmm !== null) return hhmm;
    const ms = Date.parse(instante ?? '');
    if (!Number.isFinite(ms) || !Number.isFinite(empieza)) return null;
    const minutos = base + Math.round((ms - empieza) / 60_000);
    return ((minutos % 1440) + 1440) % 1440;
  });
}

/**
 * Las horas de la propuesta, en minutos, de empezar (`inicio`) o de acabar
 * (`fin`) cada servicio de una reserva. Las de empezar llevan además la de
 * la propuesta, que va la primera.
 */
function horasDeLosTramos(
  propuesta: PropuestaGuardada,
  cual: 'inicio' | 'fin',
): number[] {
  const base = minutosDe(propuesta.hora ?? propuesta.cita?.hora);
  if (base === null) return [];
  const horas = new Set<number>(cual === 'inicio' ? [base] : []);
  for (const hora of horasDeCadaTramo(propuesta, cual)) {
    if (hora !== null) horas.add(hora);
  }
  return [...horas];
}

/**
 * Las horas de la propuesta, en minutos: la de empezar y la de empezar
 * cada servicio («el corte a las 10:00 y la manicura a las 10:30»). La
 * primera es la de empezar. La de acabar no es una de ellas: «¿Te reservo
 * el corte a las 10:30?» pide otra hora aunque el corte acabe a las 10:30.
 */
function horasDeLaPropuesta(propuesta: PropuestaGuardada): number[] {
  return horasDeLosTramos(propuesta, 'inicio');
}

/**
 * Una hora suelta, para leerla dicha como el final de algo: «10:30»,
 * «10», «10:30 am», «diez y media», «ten thirty». No «24 horas» ni «2
 * personas», ni la primera cifra de un número («hasta 24 horas» no es
 * «hasta las 2»).
 */
const UNA_HORA =
  String.raw`(?:\d{1,2}(?::\d{2})?(?!\d)(?:\s*(?:am|pm|h|hrs?)\b)?(?!\s*(?:horas?|minutos?|mins?|dias?|semanas?|meses|personas?|euros?|hours?|minutes?|days?|weeks?|months?|people|persons?)\b)` +
  String.raw`|(?:${HORA_EN_LETRA})\b(?:\s+y\s+(?:media|cuarto)\b)?` +
  String.raw`|(?:${HOUR_IN_WORDS})\b(?:\s+(?:thirty|fifteen|forty[\s-]*five)\b)?(?:\s*(?:am|pm)\b)?)`;
/** «termina a las 10:30», «hasta las 10:30», «until 10:30», «ends at 10:30». */
const HORA_DE_ACABAR = new RegExp(
  [
    String.raw`\b(?:termin|acab|finaliz)\w*\s+(?:a|sobre|hacia)\s+las?\s+(${UNA_HORA})`,
    String.raw`\b(?:ends?|ending|finish\w*|done|over)\s+(?:at|by|around)\s+(${UNA_HORA})`,
    String.raw`\b(?:hasta|until|till|til)\s+(?:las?\s+)?(${UNA_HORA})`,
  ].join('|'),
  'g',
);
/**
 * «de 10:00 a 10:30», «entre las 10:00 y las 10:30», «from 10:00 to
 * 10:30», «10:00-10:30»: la primera es la de empezar y se queda; la
 * segunda es la de acabar.
 */
const DE_UNA_HORA_A_OTRA = new RegExp(
  [
    String.raw`(\b(?:de|desde|from)\s+(?:las?\s+)?${UNA_HORA}\s*(?:a|hasta|to|until|till|-|–|—)\s*)(?:las?\s+)?(${UNA_HORA})`,
    String.raw`(\b(?:entre|between)\s+(?:las?\s+)?${UNA_HORA}\s*(?:y|and|-|–|—)\s*)(?:las?\s+)?(${UNA_HORA})`,
    String.raw`(\b\d{1,2}:\d{2}(?:\s*(?:am|pm|h)\b)?\s*[-–—]\s*)(\d{1,2}:\d{2}(?:\s*(?:am|pm|h)\b)?)`,
  ].join('|'),
  'g',
);

/**
 * Las horas dichas como el final de algo («termina a las 10:30», «de 10:00
 * a 10:30», «until 10:30»), y el texto sin ellas. Solo así cuenta la hora
 * de acabar de un servicio; tras «a las» o «at» es la hora que se reserva.
 */
function horasDeAcabar(texto: string): { horas: HoraDicha[]; resto: string } {
  const horas: HoraDicha[] = [];
  const lee = (hora: string) => {
    const dichas = horasDe(`las ${hora}`).horas;
    horas.push(...(dichas.length > 0 ? dichas : horasDe(`at ${hora}`).horas));
  };
  const resto = texto
    .replace(
      DE_UNA_HORA_A_OTRA,
      (
        _,
        d1?: string,
        h1?: string,
        d2?: string,
        h2?: string,
        d3?: string,
        h3?: string,
      ) => {
        lee(h1 ?? h2 ?? h3 ?? '');
        return `${d1 ?? d2 ?? d3 ?? ''} `;
      },
    )
    .replace(HORA_DE_ACABAR, (_, h1?: string, h2?: string, h3?: string) => {
      lee(h1 ?? h2 ?? h3 ?? '');
      return ' ';
    });
  return { horas, resto };
}

/**
 * Otra hora u otro día dicho sin nombrarlo: «media hora antes», «una hora
 * después», «un poco más tarde», «al día siguiente», «dentro de dos días»,
 * «earlier», «later», «the next day», «half an hour earlier». Una
 * alternativa dicha así también es algo más a lo que decir que sí. «As
 * soon as» no («sooner» sí).
 */
const OTRO_MOMENTO = new RegExp(
  [
    String.raw`\b(?:horas?|minutos?|mins?|dias?|semanas?|rato)\s+(?:antes|despues|mas\s+tarde|mas\s+temprano|mas\s+pronto)\b`,
    String.raw`\b(?:poco|poquito|algo)\s+(?:antes|despues)\b`,
    String.raw`\bmas\s+(?:tarde|temprano|pronto)\b`,
    String.raw`\bdias?\s+(?:siguientes?|anterior(?:es)?|de\s+antes|de\s+despues|antes|despues)\b`,
    String.raw`\bdentro\s+de\s+(?:[a-z0-9]+\s+){0,2}(?:horas?|minutos?|dias?|semanas?)\b`,
    String.raw`\b(?:earlier|later|sooner)\b`,
    String.raw`\bthe\s+(?:next|following|previous|other)\s+day\b|\bthe\s+day\s+(?:after|before)\b|\bnext\s+day\b`,
    String.raw`\b(?:hours?|minutes?|mins?|days?|weeks?)\s+(?:before|after)\b`,
    String.raw`\bin\s+(?:a|an|one|two|three|four|five|a\s+couple\s+of|a\s+few|\d+)\s+(?:hours?|days?|weeks?)\b`,
  ].join('|'),
);

/**
 * Un consejo o un aviso sobre la cita, en una frase que no pregunta:
 * «Recuerda llegar unos minutos antes», «Te enviaremos un recordatorio el
 * día antes», «You'll get a reminder the day before», «Puedes cancelar
 * gratis hasta 24 horas antes». Su «antes» no es otro momento.
 */
const CONSEJO =
  /\b(?:lleg(?:ar|a|ue|ues)|arriv(?:e|ing)|be\s+there|get\s+there|recordatorios?|recordaremos|reminders?|remind|avisaremos|(?:cancel|anul)\w*\s+(?:\w+\s+){0,2}(?:hasta|up\s+to))\b/;
/**
 * …salvo que esa frase ofrezca algo: «Lucía tiene hueco media hora antes,
 * si llegas antes» sí es otro momento.
 */
const OFRECE =
  /\b(?:hueco|huecos|libre|libres|disponible|disponibles|atender\w*|atiende|tiene|tienen|hay|otro|otra|otros|otras|cambiar\w*|mover\w*|prefieres|quieres|slot|slots|free|available|opening|openings|another|other|instead|prefer|fit\s+you\s+in|see\s+you)\b/;

/** El texto sin las frases que solo aconsejan o avisan (CONSEJO). */
const sinConsejos = (texto: string) =>
  (texto.match(/[^.!?\n]+[.!?]*|\n/g) ?? [])
    .filter((f) => /\?/.test(f) || !CONSEJO.test(f) || OFRECE.test(f))
    .join(' ');

/** ¿Es una de las horas de la propuesta? «A las 4» vale por las 16:00. */
const esSuHora = (h: HoraDicha, suyas: number[]) =>
  suyas.some(
    (s) =>
      h.minutos === s ||
      (!h.exacta && h.minutos < 13 * 60 && h.minutos + 12 * 60 === s),
  );

/** Las palabras de un servicio, también en el otro idioma («manicure»). */
function palabrasDeUnServicio(servicio: string | null | undefined): string[] {
  const suyas = new Set(palabrasDeServicio(servicio ?? ''));
  for (const grupo of GLOSARIO) {
    if (grupo.some((p) => suyas.has(p))) grupo.forEach((p) => suyas.add(p));
  }
  return [...suyas];
}

/**
 * Lo que puede ir entre un servicio y su hora: «justo después», «a
 * continuación», «right after».
 */
const DETRAS_DEL_OTRO = String.raw`(?:\s*,?\s*(?:justo\s+)?(?:despues|a\s+continuacion|(?:right|straight)\s+after(?:wards)?|afterwards))?`;
/** «a las», «sobre las», «de», «desde», «at», «from»: lo que lleva a su hora. */
const HACIA_SU_HORA = String.raw`(?:(?:(?:a|sobre|hacia)\s+las?|de|desde|at|around|from)\s+)?(?:las?\s+)?`;

/**
 * Las horas de empezar de los servicios que no son el primero, dichas
 * justo detrás de su servicio: «la manicura a las 10:30», «la manicura de
 * 10:30 a 11:15», «la manicura con Lucía a las 10:30», «manicure at
 * 10:30». Solo así son suyas. Dichas sueltas pueden ser la hora de toda la
 * reserva («el corte y la manicura a las 10:30»). Devuelve cuántas hay y
 * el texto sin ellas.
 */
function horasDeLosOtrosServicios(
  texto: string,
  propuesta: PropuestaGuardada,
): { cuantas: number; resto: string } {
  const tramos =
    propuesta.tipo === 'RESERVA' && Array.isArray(propuesta.tramos)
      ? propuesta.tramos
      : [];
  const inicios = horasDeCadaTramo(propuesta, 'inicio');
  const delPrimero = new Set(palabrasDeUnServicio(tramos[0]?.servicio));
  let cuantas = 0;
  let resto = texto;
  tramos.forEach((tramo, i) => {
    const inicio = inicios[i];
    /* las palabras que comparte con el primero no dicen cuál es */
    const suyas = palabrasDeUnServicio(tramo?.servicio).filter(
      (p) => !delPrimero.has(p),
    );
    if (i === 0 || inicio === null || inicio === undefined) return;
    if (suyas.length === 0) return;
    const quien = palabrasDe(tramo?.profesional).filter((p) => p.length >= 3);
    const conQuien =
      quien.length > 0
        ? String.raw`(?:\s+(?:con|with)\s+(?:${quien.join('|')})(?:\s+(?:${quien.join('|')}))?)?`
        : '';
    const junto = new RegExp(
      String.raw`\b(?:${suyas.join('|')})\b${conQuien}${DETRAS_DEL_OTRO}\s*[,:]?\s*${HACIA_SU_HORA}(${UNA_HORA})(?![\d:])`,
      'g',
    );
    resto = resto.replace(junto, (todo: string, hora: string) => {
      const dichas = horasDe(`las ${hora}`).horas;
      const leidas = dichas.length > 0 ? dichas : horasDe(`at ${hora}`).horas;
      if (leidas.length !== 1 || !esSuHora(leidas[0], [inicio])) return todo;
      cuantas += 1;
      return ' ';
    });
  });
  return { cuantas, resto };
}

/** Las palabras de un texto, sin signos ni números de más. */
const palabrasDe = (texto: string | null | undefined) =>
  normalizar(texto ?? '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** ¿Es un día de la semana o un mes? Eso lo mira el día, no los nombres. */
const esDiaOMes = (p: string) => DIA_DE_LA_SEMANA.has(p) || MES.has(p);

/**
 * Las palabras que explica la propuesta: servicios (también en el otro
 * idioma), profesionales, sede, dirección y día. El nombre de la persona
 * no: solo vale cuando se le habla a ella (sinSuNombre).
 */
function palabrasDeLaPropuesta(
  propuesta: PropuestaGuardada,
  datos: DatosDeLaPregunta,
): Set<string> {
  const textos: Array<string | null | undefined> = [
    propuesta.sede,
    propuesta.direccion,
    ...(propuesta.tramos ?? []).flatMap((t) => [t?.servicio, t?.profesional]),
    propuesta.cita?.servicio,
    propuesta.cita?.sede,
    propuesta.cita?.profesional,
    propuesta.cita?.fecha,
  ];
  const hoy = esDiaValido(datos.hoy) ? datos.hoy : null;
  const dia = diaDeLaPropuesta(propuesta, hoy);
  if (dia) {
    textos.push(fechaLarga(dia, 'es'), fechaLarga(dia, 'en'), dia.slice(0, 4));
    if (hoy) {
      textos.push(fechaRelativa(dia, hoy, 'es'), fechaRelativa(dia, hoy, 'en'));
    }
  }
  const suyas = new Set(textos.flatMap((x) => palabrasDe(x)));
  for (const grupo of GLOSARIO) {
    if (grupo.some((p) => suyas.has(p))) grupo.forEach((p) => suyas.add(p));
  }
  return suyas;
}

/**
 * Las palabras con mayúscula en mitad de una frase («con Ana», «en Demo
 * Centro»): nombres. La primera palabra de cada frase o línea no cuenta.
 */
function nombresPropios(texto: string): string[] {
  const nombres: string[] = [];
  const limpio = texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[’'`´]/g, '')
    .replace(/\b([AaPp])\.\s?[Mm]\b\.?/g, '$1M');
  for (const frase of limpio.split(/[.!?:\n]+/)) {
    const palabras = frase.match(/[A-Za-z0-9]+/g) ?? [];
    const primera = palabras.findIndex((p) => /[A-Za-z]/.test(p));
    palabras.forEach((p, i) => {
      if (i > primera && /^[A-Z]/.test(p)) nombres.push(p.toLowerCase());
    });
  }
  return nombres;
}

/**
 * Los nombres de la conversación (sedes, servicios, profesionales) que no
 * son de la propuesta: sus palabras que la propuesta no lleva («Demo
 * Centro» frente a «Demo Playa» es «centro»).
 */
function palabrasDeOtros(
  conocidos: ReadonlyArray<string | null | undefined>,
  suyas: ReadonlySet<string>,
): string[][] {
  return conocidos.map((c) =>
    palabrasDe(c).filter(
      (p) =>
        p.length >= 3 &&
        !/^\d+$/.test(p) &&
        !VACIA.has(p) &&
        !esDiaOMes(p) &&
        !suyas.has(p),
    ),
  );
}

/** Lo que se dice antes de hablarle por su nombre: «¡Perfecto, Ana!». */
const SALUDO_O_EXCLAMACION = String.raw`(?:hola|hey|hi|hello|perfecto|perfecta|perfect|genial|great|vale|ok|okay|claro|listo|lista|estupendo|bueno|bien|muy bien|de acuerdo|gracias|thanks|thank you|sure|done|good|nice|alright)`;

/**
 * El texto sin el nombre de la persona cuando se le habla a ella: al
 * empezar el texto o una frase, seguido de coma («Ana, ¿te la reservo?»),
 * tras una exclamación («¡Perfecto, Ana!») o al final de la pregunta
 * («¿Te la reservo, Ana?»). Dicho de otra forma («tu cita con Ana», «with
 * Ana», «de Ana», «para Ana») se queda: es otra persona, y la respuesta
 * no solo pide confirmar. Si su nombre es también el de una profesional
 * de otra cita o de los huecos que no es de la propuesta, nunca se quita.
 */
function sinSuNombre(
  texto: string,
  propuesta: PropuestaGuardada,
  datos: DatosDeLaPregunta,
): string {
  const nombre = (datos.nombre ?? '').trim().split(/\s+/)[0] ?? '';
  const clave = normalizarClave(nombre);
  if (clave.length < 2 || !/^[a-z]+$/.test(clave)) return texto;
  const suyas = palabrasDeLaPropuesta(propuesta, datos);
  if (
    !suyas.has(clave) &&
    (datos.conocidos ?? []).some((c) => palabrasDe(c).includes(clave))
  ) {
    return texto;
  }
  const escapar = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const n = `(?:${escapar(nombre)}|${escapar(clave)})`;
  return texto
    .replace(new RegExp(`(^|[.!?¿¡\\n]\\s*)${n}\\s*,\\s*`, 'giu'), '$1')
    .replace(
      new RegExp(
        `(\\b${SALUDO_O_EXCLAMACION}\\s*,?\\s+)${n}(?![\\p{L}\\p{N}])\\s*(?=[!.,?]|$)`,
        'giu',
      ),
      '$1',
    )
    .replace(
      new RegExp(`\\s*,\\s*${n}(?![\\p{L}\\p{N}])\\s*(?=[?!.]|$)`, 'giu'),
      '',
    );
}

/** ¿Sale la palabra (o su plural)? */
const sale = (p: string, palabras: ReadonlySet<string>) =>
  palabras.has(p) || palabras.has(`${p}s`) || palabras.has(`${p}es`);

/**
 * ¿Nombra la respuesta algo que no es de la propuesta, en cualquiera de
 * sus frases? Otra hora (también la de acabar dicha como la que se
 * reserva, o una dicha sin nombrarla: «media hora antes», «earlier»), otra
 * franja, otro día (también «al día siguiente», «the next day»), otra
 * opción o condición, otra cita, otra persona, otro servicio, o una sede,
 * servicio o profesional de la conversación (o un nombre con mayúscula)
 * que la propuesta no lleva. Entonces el «sí» puede ir a eso.
 */
function nombraAlgoMas(
  t: string,
  original: string,
  propuesta: PropuestaGuardada,
  datos: DatosDeLaPregunta,
  suyas: ReadonlySet<string>,
): boolean {
  const horasSuyas = horasDeLaPropuesta(propuesta);
  /* La hora de acabar solo vale dicha como el final («termina a las
     10:30», «de 10:00 a 10:30»); las demás son horas de empezar. */
  const acaba = horasDeAcabar(t);
  const finesSuyos = horasDeLosTramos(propuesta, 'fin');
  if (acaba.horas.some((h) => !esSuHora(h, finesSuyos))) return true;
  /* La de empezar otro servicio solo es suya dicha junto a él («la
     manicura a las 10:30») y con la de la propuesta también dicha. Si no,
     puede ser la de toda la reserva («el corte y la manicura a las
     10:30»): un «sí» ahí es a otra hora. Las demás, la de la propuesta. */
  const deOtros = horasDeLosOtrosServicios(acaba.resto, propuesta);
  const { horas, resto: sinHoras } = horasDe(deOtros.resto);
  const laSuya = horasSuyas.slice(0, 1);
  if (horas.some((h) => !esSuHora(h, laSuya))) return true;
  if (deOtros.cuantas > 0 && !horas.some((h) => esSuHora(h, laSuya))) {
    return true;
  }
  const hoy = esDiaValido(datos.hoy) ? datos.hoy : null;
  const suDia = diaDeLaPropuesta(propuesta, hoy);
  const { dias, resto } = diasDe(sinHoras);
  if (dias.some((d) => !esSuDia(d, suDia, hoy))) return true;
  /* «media hora antes», «al día siguiente», «earlier»: otra hora u otro
     día. No el de un consejo («Recuerda llegar unos minutos antes»). */
  if (OTRO_MOMENTO.test(sinConsejos(resto))) return true;
  const palabras = resto.split(/[^a-z0-9]+/).filter(Boolean);
  /* «por la tarde», «evening»: tiene que caer ahí la hora de empezar */
  const empieza = horasSuyas[0] ?? null;
  const otraFranja = palabras.some((p, i) => {
    const franja = FRANJAS[p];
    if (!franja) return false;
    if (p === 'manana' && !ANTES_DE_LA_FRANJA.has(palabras[i - 1] ?? '')) {
      return false;
    }
    return empieza === null || empieza < franja[0] || empieza >= franja[1];
  });
  if (otraFranja) return true;
  if (OTRA_OPCION.test(t) || OTRA_CITA.test(t) || SU_HIJO.test(t)) return true;
  const presentes = new Set(palabras);
  if (palabras.some((p) => OTRA_PERSONA.has(p) && !suyas.has(p))) return true;
  if (palabras.some((p) => SERVICIOS.has(p) && !suyas.has(p))) return true;
  const otros = palabrasDeOtros(datos.conocidos ?? [], suyas);
  if (otros.some((ps) => ps.some((p) => sale(p, presentes)))) return true;
  const suVerbo = VERBO_DE[propuesta.tipo];
  return nombresPropios(original).some(
    (n) =>
      !suyas.has(n) &&
      !PREGUNTA_DE_CONFIRMAR.has(n) &&
      !MAYUSCULA_SIN_NOMBRE.has(n) &&
      !esDiaOMes(n) &&
      !/^confirm/.test(n) &&
      !suVerbo.test(n),
  );
}

/** ¿Esta pregunta solo pide confirmar esa propuesta? Sus horas y días ya están mirados. */
function preguntaSoloConfirma(
  pregunta: string,
  propuesta: PropuestaGuardada,
  suyas: ReadonlySet<string>,
): boolean {
  const resto = diasDe(horasDe(pregunta).resto).resto;
  const palabras = resto.split(/[^a-z0-9]+/).filter(Boolean);
  /* «¿La dejo así?», «¿La mantengo?»: un «sí» ahí es que siga como está */
  if (LA_DEJA.test(resto)) return false;
  const cancela = propuesta.tipo === 'CANCELACION';
  /* Una cancelación se nombra en la pregunta, y es de una sola cita:
     «¿Lo confirmo?» a secas no dice qué se confirma. */
  if (
    cancela &&
    (!NOMBRA_LA_CANCELACION.test(resto) || palabras.some((p) => VARIAS.has(p)))
  ) {
    return false;
  }
  const suVerbo = VERBO_DE[propuesta.tipo];
  if (!palabras.some((p) => suVerbo.test(p)) && !PIDE_CONFIRMAR.test(resto)) {
    return false;
  }
  return palabras.every((p, i) => {
    /* la franja ya está mirada en toda la respuesta */
    if (
      FRANJAS[p] &&
      (p !== 'manana' || ANTES_DE_LA_FRANJA.has(palabras[i - 1] ?? ''))
    ) {
      return true;
    }
    if (PREGUNTA_DE_CONFIRMAR.has(p) || suyas.has(p)) return true;
    if (/^confirm/.test(p) || /^finali[sz]/.test(p) || suVerbo.test(p)) {
      return true;
    }
    return cancela && LA_CITA_QUE_SE_CANCELA.has(p);
  });
}

/**
 * ¿La respuesta anterior solo preguntaba si confirma ESTA propuesta?
 * Tiene que hacer una sola pregunta: desde el punto, la exclamación, la
 * interrogación o el salto de línea de antes hasta «?» (la parte de antes
 * de «¿» y de una coma es de la pregunta). Esa pregunta pide confirmarla
 * («¿Lo confirmo?», «¿Te la reservo?», «¿Confirmas que cancele tu corte
 * del miércoles a las 10:00?») sin nada más, sin dejarla como está («¿La
 * dejo así?») y, si es una cancelación, nombrándola («¿La cancelo?»). Y en
 * toda la respuesta no sale nada que no sea de la propuesta: ni otra
 * hora, día, sede, servicio o profesional, ni otra cita, ni otra persona,
 * ni una opción o una condición («si prefieres», «o», «también»). Un texto
 * que no preguntaba nada (un aviso, el texto fijo de un turno cortado) no
 * cuenta: un «vale» ahí no es un «sí» a la propuesta. Ante la duda, no.
 */
export function pideSoloConfirmar(
  texto: string | null | undefined,
  propuesta: PropuestaGuardada,
  datos: DatosDeLaPregunta = {},
): boolean {
  const original = sinSuNombre(texto ?? '', propuesta, datos);
  const t = normalizarRespuesta(original);
  const preguntas = (t.match(/[^.!?\n]+[.!?]*/g) ?? []).filter(
    (f) => /\?/.test(/[.!?]*$/.exec(f)?.[0] ?? '') && /[a-z0-9]/.test(f),
  );
  if (preguntas.length !== 1) return false;
  const suyas = palabrasDeLaPropuesta(propuesta, datos);
  if (nombraAlgoMas(t, original, propuesta, datos, suyas)) return false;
  return preguntaSoloConfirma(preguntas[0], propuesta, suyas);
}

/* ── La herramienta de la primera llamada ─────────────────── */

/** La última respuesta del asistente: su texto y sus tarjetas tal cual se guardaron. */
export interface RespuestaAnterior {
  texto: string | null;
  tarjetas: unknown;
}

const tarjetasDe = (r: RespuestaAnterior | null) =>
  Array.isArray(r?.tarjetas)
    ? (r.tarjetas as Array<{ tipo?: unknown; propuesta?: unknown }>)
    : [];

/**
 * ¿Acaba de elegir un hueco de la lista? Su mensaje anterior lleva la hora
 * de uno («09:00 con Lucia Fernandez», «a las 9:00 con Lucía»).
 */
function eligioUnHueco(
  texto: string | null,
  huecos: ContextoConversacion['huecos'],
): boolean {
  const t = normalizar(texto ?? '');
  if (!t || !Array.isArray(huecos)) return false;
  return huecos.some((h) => {
    const hora = typeof h?.hora === 'string' ? h.hora : '';
    const sinCero = hora.replace(/^0/, '');
    return (
      !!hora &&
      (new RegExp(`(^|[^0-9])${hora}\\b`).test(t) ||
        new RegExp(`(^|[^0-9])${sinCero}\\b`).test(t))
    );
  });
}

/**
 * Las sedes, servicios y profesionales que ya salieron en la
 * conversación: huecos, opciones, sus citas, lo último que se reservó o
 * canceló, su perfil y lo último que buscó.
 */
function lugaresYNombres(ctx: ContextoConversacion): string[] {
  const textos: Array<string | null | undefined> = [];
  for (const h of Array.isArray(ctx.huecos) ? ctx.huecos : []) {
    textos.push(h?.sede, h?.profesional);
    for (const t of h?.tramos ?? []) textos.push(t?.servicio, t?.profesional);
  }
  for (const o of Array.isArray(ctx.opciones) ? ctx.opciones : []) {
    textos.push(o?.sede, o?.servicio);
  }
  for (const c of Array.isArray(ctx.citas) ? ctx.citas : []) {
    textos.push(c?.resumen);
  }
  const hecha = ctx.ultimaEjecutada?.tarjeta;
  if (hecha?.tipo === 'confirmada') {
    textos.push(hecha.sede);
    for (const c of hecha.citas ?? []) textos.push(c?.servicio, c?.profesional);
  } else if (hecha?.tipo === 'cancelada') {
    textos.push(hecha.cita?.servicio, hecha.cita?.sede);
  }
  const perfil = ctx.perfil;
  textos.push(
    perfil?.ultimaVisita?.servicio,
    perfil?.ultimaVisita?.sede,
    perfil?.ultimaVisita?.profesional,
    perfil?.servicioHabitual?.nombre,
    perfil?.profesionalHabitual?.nombre,
    ctx.ultimaSede?.nombre,
    ctx.ultimoServicio?.nombre,
  );
  return textos.filter((x): x is string => typeof x === 'string');
}

/** Hoy para el cliente (su huso, o el de España si no se sabe). */
function hoyDelCliente(ctx: ContextoConversacion, ahora?: number): string {
  const zona = ctx.perfil?.zona;
  return diaEnZona(
    new Date(ahora ?? Date.now()),
    zonaValida(zona) ? zona : 'Europe/Madrid',
  );
}

/**
 * La herramienta que la primera llamada al modelo usa sí o sí, o null.
 * Solo con un mensaje escrito (un toque ya dice lo que eligió):
 *  · confirmar: solo si el «sí» no deja ninguna duda, porque así se
 *    reserva o se cancela sin que el modelo pueda preguntar. Hace falta
 *    todo esto: la respuesta anterior enseñó el resumen (o la
 *    cancelación) de la propuesta pendiente y nada más que se pueda
 *    elegir; hacía una sola pregunta, que solo pide confirmar esa
 *    propuesta, y no nombraba nada que no sea de ella: ni lo que ya
 *    salió en la conversación (pideSoloConfirmar); y el mensaje es un
 *    «sí» a secas o confirma lo de esa propuesta (esSoloUnSi).
 *    confirmar sigue comprobando la referencia.
 *  · sugerir_extra: pide añadir un servicio con una hora elegida (un
 *    hueco de la lista, antes o en este mismo mensaje) o una reserva
 *    preparada, no es el servicio que ya va a reservar y no es para otro
 *    día, sede, profesional o persona (pideAnadir).
 *  · mis_citas: pregunta por sus citas o quiere cancelar una, si no hay
 *    una propuesta esperando su respuesta.
 */
export function herramientaObligada(p: {
  texto: string;
  /** tocó una tarjeta (lo que manda la app, no lo que escribe) */
  toque: boolean;
  ctx: ContextoConversacion;
  /** la última respuesta del asistente, si la hay */
  anterior: RespuestaAnterior | null;
  /** el mensaje del usuario de antes de esa respuesta */
  mensajeAnterior: string | null;
  ahora?: number;
}): 'confirmar' | 'sugerir_extra' | 'mis_citas' | null {
  if (p.toque) return null;
  const propuesta = p.ctx.propuesta;
  const viva =
    !!propuesta &&
    new Date(propuesta.expiraEn).getTime() > (p.ahora ?? Date.now());
  const tarjetas = tarjetasDe(p.anterior);

  if (viva && propuesta) {
    const suTarjeta = propuesta.tipo === 'RESERVA' ? 'resumen' : 'cancelacion';
    const laEnseno = tarjetas.some(
      (t) => t?.tipo === suTarjeta && t?.propuesta === propuesta.ref,
    );
    /* Cualquier otra tarjeta (un extra, huecos, opciones, otra
       propuesta…) da algo más a lo que decir que sí. «Cliente habitual»
       solo informa, y la lista de sus citas junto a la cancelación
       también: de ahí sale la cita que se cancela («Cancela mi manicura
       del lunes» obliga a mis_citas, y en el mismo turno se prepara la
       cancelación). Lo que diga la respuesta de otra cita lo mira
       pideSoloConfirmar con sus citas. */
    const soloInforma = (tipo: unknown) =>
      tipo === 'cliente' ||
      (tipo === 'citas' && propuesta.tipo === 'CANCELACION');
    const otraEleccion = tarjetas.some(
      (t) =>
        !soloInforma(t?.tipo) &&
        !(t?.tipo === suTarjeta && t?.propuesta === propuesta.ref),
    );
    if (
      laEnseno &&
      !otraEleccion &&
      esSoloUnSi(p.texto, propuesta.tipo) &&
      pideSoloConfirmar(p.anterior?.texto, propuesta, {
        hoy: hoyDelCliente(p.ctx, p.ahora),
        nombre: p.ctx.perfil?.nombre,
        conocidos: lugaresYNombres(p.ctx),
      })
    ) {
      return 'confirmar';
    }
  }

  /* La hora ya está elegida: hay una reserva preparada, se le ofreció un
     extra para ella, o eligió un hueco de la lista (antes o ahora mismo). */
  const horaElegida =
    (viva && propuesta?.tipo === 'RESERVA') ||
    tarjetas.some((t) => t?.tipo === 'extra') ||
    eligioUnHueco(p.mensajeAnterior, p.ctx.huecos) ||
    eligioUnHueco(p.texto, p.ctx.huecos);
  if (horaElegida && pideAnadir(p.texto, p.ctx)) return 'sugerir_extra';

  if (!viva && pideSusCitas(p.texto)) return 'mis_citas';
  return null;
}

/* ── Volver a preguntar con su tarjeta ────────────────────── */

/**
 * Las formas de decir el «sí» que la respuesta le propone, entre comillas
 * («dime "sí" o "confírmala"», «say "yes" or "confirm"»), y la otra forma
 * de confirmar («o que confirmes», «o pulsa Confirmar»): esa «o» no da
 * otra cosa a elegir.
 */
const FORMA_DEL_SI = String.raw`["“”«»]\s*(?:si|yes|vale|ok|okay|confirm\w*|reserv\w*|book\w*|cancel\w*|anul\w*|adelante|go ahead)\s*[.!,]?\s*["“”«»]`;
const FORMAS_DEL_SI = new RegExp(
  `${FORMA_DEL_SI}(?:\\s*,?\\s*(?:o|u|or)\\s*${FORMA_DEL_SI})*`,
  'g',
);
const OTRA_FORMA_DE_CONFIRMAR =
  /\s*,?\s*\b(?:o|u|or)\s+(?:que\s+)?(?:(?:me|lo|la|it)\s+)*(?:confirm\w*|puls\w*|toc\w*|tap\w*|press\w*|click\w*)\b/g;
/* «si quieres que la confirme», «if you want me to book it»: la condición
   es la de confirmar lo preparado, no otra opción. */
const SI_QUIERES_CONFIRMAR =
  /\b(?:si\s+(?:quieres|deseas|te\s+parece\s+bien)\s+(?:que\s+)?(?:(?:te|la|lo|me)\s+)*(?:confirm|reserv|cancel|anul|proce|finali)\w*|(?:if|whether)\s+you(?:d|\s+would|\s+want|\s+wish)?(?:\s+(?:like|want|wish))?\s+(?:me\s+)?to\s+(?:book|confirm|cancel|proceed|finali[sz]e|go\s+ahead)\w*)/g;
const sinFormasDelSi = (t: string) =>
  t
    .replace(FORMAS_DEL_SI, ' si ')
    .replace(OTRA_FORMA_DE_CONFIRMAR, ' ')
    .replace(SI_QUIERES_CONFIRMAR, ' confirmar ');

/**
 * Pide que confirme, con «?» o sin él: «dime "sí"», «confírmala», «para
 * confirmar…», «por favor, confirma», «let me know if you want me to book
 * it», «¿La reservo?».
 */
const PIDE_EL_SI =
  /\b(?:dime|di|digas|diciendo|responde\w*|contesta\w*|escribe\w*|say|reply|type|answer|let me know|tell me)\b[^.!?\n]*\b(?:si|yes|confirm\w*|reserv\w*|book\w*|cancel\w*|anul\w*|proce\w*)\b|\b(?:confirma|confirmala|confirmalo|confirmame\w*|confirmes|confirmas|confirmamos|confirmo|para confirmar\w*|please confirm|confirm it|confirm the|confirm your|confirm if|confirm that|to confirm)\b|\b(?:confirm\w*|reserv\w*|book\w*|cancel\w*|anul\w*|proce\w*)[^.!?\n]*\?/;

/**
 * Lo deja para luego: «tómate tu tiempo», «cuando quieras», «si decides
 * confirmarla», «take your time», «let me know if you'd like».
 */
const PARA_LUEGO =
  /\b(?:cuando (?:quieras|lo tengas|lo decidas|decidas|estes list[oa])|tomate (?:tu|el) tiempo|piensalo|mas tarde|si (?:lo )?decides|si cambias de (?:idea|opinion)|take your time|when(?:ever)? you(?:re| are)? ready|whenever you (?:want|like)|if you decide|if you change your mind|let me know if you(?:d| would)? like|later)\b/;

/**
 * Dice que no lo hace, no pide el «sí»: «no confirmo la reserva», «no la
 * reservo», «I won't confirm the booking», «I don't book it».
 */
const NIEGA_CONFIRMAR =
  /\b(?:no|ni|nunca)\s+(?:(?:te|se|me|la|lo|las|los|le|les|nada|aun|todavia)\s+)*(?:confirm|reserv|cancel|anul|book)\w*|\b(?:wont|will not|dont|do not|didnt|did not|cant|cannot|can not|not)\s+(?:\w+\s+){0,2}?(?:confirm|book|reserv|cancel|proceed)\w*/g;

/** Palabras de cancelar: lo que pide confirmar es una cancelación. */
const PALABRAS_DE_CANCELAR = /\b(?:cancel|anul)\w*/;

/**
 * Cortesía o acuse de recibo, sin nada más: «ok, gracias», «perfecto»,
 * «great, thanks». Es una lista cerrada: cualquier otra palabra («no»,
 * «lo pienso», una hora, «pero») y ya no lo es. Emojis y signos dan
 * igual; una pregunta, no.
 */
const CORTESIA_SOLA = new Set([
  'ok',
  'okay',
  'vale',
  'gracias',
  'perfecto',
  'genial',
  'estupendo',
  'bien',
  'entendido',
  'claro',
  'dale',
  'thanks',
  'great',
  'perfect',
  'cool',
  'fine',
  'nice',
  'alright',
]);
const CORTESIA_SOLA_EN_VARIAS = [
  ['muchas', 'gracias'],
  ['muy', 'bien'],
  ['de', 'acuerdo'],
  ['thank', 'you'],
  ['sounds', 'good'],
  ['got', 'it'],
];
export function esCortesiaSola(texto: string | null | undefined): boolean {
  if (!texto || /[?¿]/.test(texto)) return false;
  const p = normalizar(texto)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (p.length === 0) return false;
  for (let i = 0; i < p.length; i++) {
    const varias = CORTESIA_SOLA_EN_VARIAS.find((f) =>
      f.every((palabra, k) => p[i + k] === palabra),
    );
    if (varias) {
      i += varias.length - 1;
      continue;
    }
    if (!CORTESIA_SOLA.has(p[i])) return false;
  }
  return true;
}

/**
 * ¿Hay que volver a preguntar por la propuesta viva con su tarjeta? Tras
 * un «no-sí» («ok, gracias»), confirmar se bloquea y el modelo vuelve a
 * pedir el «sí» solo con texto («Para confirmar la reserva, dime "sí" o
 * "confírmala"»). Sin la tarjeta en esa respuesta, el «Sí» de después
 * tampoco valdría y la persona daría vueltas. Solo si lo que escribió en
 * este turno (no un botón) es:
 *  · cortesía sola («ok, gracias», «perfecto»), y la respuesta pide
 *    confirmar algo de su tipo (o confirmar se bloqueó y la respuesta
 *    pide el «sí»). Un «¡De nada!» sin preguntar se queda tal cual.
 *  · un «sí» claro a la propuesta (esSoloUnSi) que no se pudo cumplir:
 *    confirmar se bloqueó (la respuesta de antes no traía su tarjeta) o
 *    la respuesta pide confirmar algo de su tipo.
 * Un «no», «lo pienso», un cambio («Sí, pero a las 11», «mejor el
 * sábado») o una pregunta nunca: ahí la respuesta del modelo se queda
 * como está, aunque diga «¿Lo confirmo?». Tampoco si la respuesta lo
 * niega («no la confirmo», «I won't book it»), nombra algo que no es de
 * la propuesta (otra hora, día, profesional, servicio u opción) o lo deja
 * para luego («tómate tu tiempo», «si decides confirmarla»). Las tarjetas
 * de la respuesta las mira el chat: con cualquiera, no.
 */
export function vuelveAPedirElSi(p: {
  texto: string | null | undefined;
  /** Lo que escribió en este turno; null si pulsó un botón. */
  mensaje: string | null | undefined;
  ctx: ContextoConversacion;
  confirmarBloqueado: boolean;
  ahora?: number;
}): boolean {
  const propuesta = p.ctx.propuesta;
  if (
    !propuesta ||
    !(new Date(propuesta.expiraEn).getTime() > (p.ahora ?? Date.now()))
  ) {
    return false;
  }
  if (!p.mensaje) return false;
  const siClaro = esSoloUnSi(p.mensaje, propuesta.tipo);
  if (!siClaro && !esCortesiaSola(p.mensaje)) return false;
  const datos: DatosDeLaPregunta = {
    hoy: hoyDelCliente(p.ctx, p.ahora),
    nombre: p.ctx.perfil?.nombre,
    conocidos: lugaresYNombres(p.ctx),
  };
  const original = sinSuNombre(p.texto ?? '', propuesta, datos);
  const normal = normalizarRespuesta(original);
  const t = sinFormasDelSi(normal.replace(NIEGA_CONFIRMAR, ' '));
  if (PARA_LUEGO.test(normal) || PARA_LUEGO.test(t)) return false;
  const pide = PIDE_EL_SI.test(t);
  /* Pide confirmar algo de su tipo: palabras de cancelar para una
     cancelación, ninguna para una reserva. */
  const deSuTipo =
    pide && (propuesta.tipo === 'CANCELACION') === PALABRAS_DE_CANCELAR.test(t);
  const toca = siClaro
    ? deSuTipo || p.confirmarBloqueado
    : pide && (deSuTipo || p.confirmarBloqueado);
  if (!toca) return false;
  const suyas = palabrasDeLaPropuesta(propuesta, datos);
  return !nombraAlgoMas(
    t,
    original.replace(/["“”«»][^"“”«»\n]{1,20}["“”«»]/g, ' '),
    propuesta,
    datos,
    suyas,
  );
}
