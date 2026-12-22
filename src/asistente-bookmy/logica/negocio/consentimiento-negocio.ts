/* ============================================================
   Consentimiento del asistente del negocio (panel)
   ------------------------------------------------------------
   Igual de estricto que el de la app, con una diferencia: el
   cliente de la propuesta forma parte de ella. «sí», «sí, para
   Ana» o «confírmalo» confirman; «sí, pero para Marta», «sí, a
   las 11», «ok, gracias», «no» o «espera» no. El corpus de la app
   no cambia.
   Cómo se lee:
     1. Se quita el nombre del cliente de la propuesta (entero o
        una parte: «Ana», «López», «Ana López»), con «para», «a»,
        «de», «for» o «a nombre de» delante y su «señora», «Mr»…
        Otro nombre se queda y el mensaje deja de ser un «sí».
     2. Se quitan los pronombres pegados al verbo: «resérvaselo»
        es «resérvalo» y «cancélale» es «cancela».
     3. Los verbos y las cosas del negocio se dicen como en la
        app: «agéndala» es «resérvala», «muévela» se lee como
        «cancélala» y «créale la ficha» como «resérvale la cita»
        (la gramática es la misma). Antes se descarta lo que es
        de otra acción: «cancélala» a un cambio o «crea la cita»
        a un alta.
     4. Lo que queda lo juzga esSoloUnSi (logica/intencion.ts)
        tal cual: mismas palabras, mismo tope, misma cortesía.
============================================================ */

import { esSoloUnSi } from '../intencion';
import { normalizarClave } from '../horario';
import { DIA_DE_LA_SEMANA } from '../tiempo';

/** Las acciones del negocio que se ejecutan solo con un Confirmar. */
export type TipoPropuestaNegocio =
  | 'RESERVA'
  | 'CANCELACION'
  | 'CAMBIO'
  | 'ALTA_CLIENTE';

/** Lo que hace falta saber de la propuesta pendiente para leer un «sí». */
export interface PropuestaParaConsentimiento {
  tipo: TipoPropuestaNegocio;
  /** el cliente de la propuesta («sí, para Ana» lo nombra); null si no hay */
  clienteNombre: string | null;
}

/* ── Palabras ──────────────────────────────────────────────── */

/** Más palabras que esto (nombre incluido) no es un «sí» a secas. */
const MAX_PALABRAS = 20;

const APOSTROFOS = /[’‘`´']/g;

/** Una palabra del mensaje y el trozo (entre comas, puntos…) en que va. */
interface Palabra {
  p: string;
  trozo: number;
}

/** Las palabras de un nombre, escritas como las lee esSoloUnSi. */
function palabrasDelNombre(nombre: string): string[] {
  return normalizarClave(nombre)
    .replace(APOSTROFOS, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Las palabras del mensaje, sin tildes ni mayúsculas, con el trozo en que
 * va cada una: un nombre no se junta por encima de una coma («Sí, domingo,
 * Pérez» no es «Domingo Pérez»). El punto de «Sra.» o «Mrs.» no corta.
 * «Ana's» es «Ana» si Ana es el cliente.
 */
function palabrasDelMensaje(texto: string, delCliente: Set<string>): Palabra[] {
  const t = normalizarClave(texto)
    .replace(/\b(sr|sra|srta|mr|mrs|ms|dr|dra|st)\./g, '$1')
    .replace(APOSTROFOS, "'")
    .replace(/([a-z0-9']+)'s\b/g, (todo: string, raiz: string) => {
      const limpia = raiz.replace(/'/g, '');
      return delCliente.has(limpia) ? limpia : todo;
    })
    .replace(/'/g, '');
  const palabras: Palabra[] = [];
  t.split(/[,;:.!¡]+/).forEach((parte, trozo) => {
    for (const p of parte.split(/[^a-z0-9]+/)) {
      if (p) palabras.push({ p, trozo });
    }
  });
  return palabras;
}

/* ── El nombre del cliente ─────────────────────────────────── */

/** Lo que une nombres: nunca se quita con ellos («Sí, para Ana y Luis»). */
const NUNCA_DEL_NOMBRE = new Set([
  'y',
  'e',
  'o',
  'u',
  'i',
  'ni',
  'and',
  'or',
  'pero',
  'but',
  'no',
  'not',
]);

/** Partículas de apellido («de la Cruz», «van Dijk»): no bastan solas. */
const PARTICULAS = new Set([
  'de',
  'del',
  'la',
  'las',
  'los',
  'el',
  'da',
  'das',
  'do',
  'dos',
  'di',
  'du',
  'van',
  'von',
  'der',
  'den',
  'le',
  'lo',
  'al',
  'san',
  'santa',
  'st',
]);

/** Tratamientos que pueden ir delante del nombre («la señora López»). */
const TRATAMIENTOS = new Set([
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
]);

/** Lo que va delante del nombre y es parte de nombrarlo. */
const ANTES_DEL_NOMBRE = new Set(['para', 'a', 'de', 'for']);

/**
 * Palabras que, aunque estén en el nombre, dicen algo más: un «sí», un
 * verbo, una negación, un día, una hora, un número, una persona… Un nombre
 * que sea solo esto («Domingo», «Abril») no se quita: «Sí, para domingo»
 * puede ser cambiar el día. Con un apellido al lado sí («Abril Gómez»).
 */
const AMBIGUAS = new Set([
  /* el «sí», la cortesía y lo que lee esSoloUnSi */
  'si',
  'yes',
  'yep',
  'yeah',
  'adelante',
  'hazlo',
  'claro',
  'que',
  'por',
  'supuesto',
  'of',
  'course',
  'go',
  'ahead',
  'do',
  'it',
  'vale',
  'ok',
  'okay',
  'okey',
  'dale',
  'sure',
  'acuerdo',
  'gracias',
  'muchas',
  'muchisimas',
  'mil',
  'perfecto',
  'perfecta',
  'genial',
  'estupendo',
  'me',
  'va',
  'viene',
  'parece',
  'bien',
  'muy',
  'correcto',
  'eso',
  'es',
  'asi',
  'thank',
  'thanks',
  'you',
  'lot',
  'many',
  'perfect',
  'great',
  'sounds',
  'good',
  'works',
  'thats',
  'fine',
  'correct',
  'favor',
  'porfa',
  'porfavor',
  'please',
  'quiero',
  /* las acciones y sus cosas */
  'confirmo',
  'confirma',
  'confirmar',
  'confirm',
  'confirmed',
  'reserva',
  'reservar',
  'book',
  'booking',
  'reservation',
  'cita',
  'citas',
  'appointment',
  'cancela',
  'cancelar',
  'cancel',
  'anula',
  'anular',
  'cancelacion',
  'cancellation',
  'agenda',
  'agendar',
  'apunta',
  'apuntar',
  'schedule',
  'reserve',
  'mueve',
  'mover',
  'move',
  'cambia',
  'cambiar',
  'cambio',
  'change',
  'reprograma',
  'reschedule',
  'crea',
  'crear',
  'create',
  'registra',
  'registrar',
  'register',
  'registro',
  'registration',
  'alta',
  'ficha',
  'cliente',
  'clienta',
  'client',
  'customer',
  'perfil',
  'profile',
  'cuenta',
  'account',
  'add',
  'sign',
  'up',
  /* negar, dudar o pedir otra cosa */
  'nunca',
  'never',
  'espera',
  'wait',
  'mejor',
  'otra',
  'otro',
  'otras',
  'otros',
  'other',
  'another',
  'tambien',
  'also',
  'too',
  'nada',
  'nothing',
  'solo',
  'only',
  'mas',
  'more',
  'menos',
  'less',
  'aunque',
  'sino',
  /* cuándo */
  'hoy',
  'manana',
  'tarde',
  'noche',
  'ayer',
  'pasado',
  'mediodia',
  'today',
  'tomorrow',
  'morning',
  'afternoon',
  'evening',
  'night',
  'tonight',
  'noon',
  'hora',
  'horas',
  'hour',
  'hours',
  'am',
  'pm',
  'semana',
  'week',
  'mes',
  'month',
  'dia',
  'dias',
  'day',
  'days',
  'proxima',
  'proximo',
  'next',
  'siguiente',
  'luego',
  'later',
  'ahora',
  'now',
  'antes',
  'despues',
  'before',
  'after',
  'primera',
  'primero',
  'first',
  'ultima',
  'ultimo',
  'last',
  'temprano',
  'early',
  'pronto',
  'soon',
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
  'setiembre',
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
  /* números */
  'un',
  'una',
  'uno',
  'dos',
  'tres',
  'cuatro',
  'cinco',
  'seis',
  'siete',
  'ocho',
  'nueve',
  'diez',
  'once',
  'doce',
  'media',
  'cuarto',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'half',
  'quarter',
  /* con quién, dónde y para quién */
  'para',
  'con',
  'sin',
  'en',
  'a',
  'desde',
  'hasta',
  'entre',
  'sobre',
  'with',
  'without',
  'at',
  'on',
  'in',
  'to',
  'by',
  'from',
  'under',
  'for',
  'ella',
  'ellos',
  'ellas',
  'yo',
  'tu',
  'usted',
  'su',
  'sus',
  'mi',
  'mis',
  'les',
  'se',
  'her',
  'him',
  'his',
  'she',
  'he',
  'they',
  'them',
  'their',
  'my',
  'the',
  'this',
  'that',
  'esa',
  'ese',
  'esta',
  'este',
  'esto',
  'aqui',
  'alli',
  'ahi',
  'here',
  'there',
  'sede',
  'local',
  'salon',
  'centro',
  'profesional',
  ...TRATAMIENTOS,
]);

/** Una palabra que por sí sola nombra al cliente. */
const esFuerte = (p: string) =>
  /^[a-z]{2,}$/.test(p) && !PARTICULAS.has(p) && !AMBIGUAS.has(p);

/**
 * Cuántas palabras desde `i` son el nombre del cliente (seguidas, en su
 * orden y en el mismo trozo), o 0. Si no es el nombre entero, no acaba en
 * una partícula ni en una palabra ambigua («Ana mañana» deja «mañana»).
 * Tiene que llevar alguna palabra que lo nombre por sí sola.
 */
function largoDelNombre(m: Palabra[], i: number, nombre: string[]): number {
  let largo = 0;
  let entero = false;
  nombre.forEach((palabra, k) => {
    if (palabra !== m[i].p) return;
    let n = 0;
    while (
      i + n < m.length &&
      k + n < nombre.length &&
      m[i + n].trozo === m[i].trozo &&
      m[i + n].p === nombre[k + n] &&
      !NUNCA_DEL_NOMBRE.has(nombre[k + n])
    ) {
      n++;
    }
    if (n > largo) {
      largo = n;
      entero = k === 0 && n === nombre.length;
    }
  });
  if (!entero) {
    while (
      largo > 0 &&
      (PARTICULAS.has(m[i + largo - 1].p) || AMBIGUAS.has(m[i + largo - 1].p))
    ) {
      largo--;
    }
  }
  for (let k = 0; k < largo; k++) if (esFuerte(m[i + k].p)) return largo;
  return 0;
}

/**
 * El mensaje sin el nombre del cliente ni lo que lo nombra con él: «para»,
 * «a», «de», «for», «a nombre de» y el tratamiento («la señora López», «al
 * señor López», «Mrs López»). Siempre dentro del mismo trozo.
 */
function sinElCliente(m: Palabra[], nombre: string[]): string[] {
  if (nombre.length === 0) return m.map((x) => x.p);
  const fuera = new Array<boolean>(m.length).fill(false);
  let i = 0;
  while (i < m.length) {
    const largo = largoDelNombre(m, i, nombre);
    if (largo === 0) {
      i++;
      continue;
    }
    const delTrozo = (k: number) => k >= 0 && m[k].trozo === m[i].trozo;
    let desde = i;
    /* «la señora López», «al señor López», «Mrs López» */
    let conContraccion = false;
    if (delTrozo(desde - 1) && TRATAMIENTOS.has(m[desde - 1].p)) {
      desde--;
      if (delTrozo(desde - 1) && ['el', 'la'].includes(m[desde - 1].p)) {
        desde--;
      } else if (
        delTrozo(desde - 1) &&
        ['al', 'del'].includes(m[desde - 1].p)
      ) {
        desde--;
        conContraccion = true;
      }
    }
    /* «para Ana», «a Ana», «de Ana», «for Ana», «a nombre de Ana» */
    if (!conContraccion) {
      const aNombreDe =
        delTrozo(desde - 3) &&
        m[desde - 3].p === 'a' &&
        m[desde - 2].p === 'nombre' &&
        m[desde - 1].p === 'de';
      if (aNombreDe) desde -= 3;
      else if (delTrozo(desde - 1) && ANTES_DEL_NOMBRE.has(m[desde - 1].p)) {
        desde--;
      }
    }
    for (let k = desde; k < i + largo; k++) fuera[k] = true;
    i += largo;
  }
  return m.filter((_, k) => !fuera[k]).map((x) => x.p);
}

/* ── Pronombres pegados al verbo ───────────────────────────── */

/**
 * «resérvaselo» → «resérvalo», «cancélasela» → «cancélala», «resérvale» →
 * «reserva». Solo con los verbos de las propuestas y en singular: «dale»
 * es el «sí» de siempre y «resérvaselas» (varias) no se toca.
 */
const CON_PRONOMBRE =
  /^(reserva|reservar|agenda|agendar|apunta|apuntar|cancela|cancelar|anula|anular|confirma|confirmar|mueve|mover|cambia|cambiar|reprograma|reprogramar|crea|crear|registra|registrar)(sela|selo|le)$/;

const sinPronombre = (p: string): string =>
  p.replace(CON_PRONOMBRE, (_todo: string, base: string, resto: string) =>
    resto === 'sela' ? `${base}la` : resto === 'selo' ? `${base}lo` : base,
  );

/* ── Frases de varias palabras ─────────────────────────────── */

/**
 * [lo que dice, cómo se lee]. «dadealta», «dardealta» y «signup» son
 * palabras de paso: se traducen al final, después de descartar lo que es de
 * otra acción.
 */
type Frase = [string[], string[]];

const FRASES: Partial<Record<TipoPropuestaNegocio, Frase[]>> = {
  ALTA_CLIENTE: [
    [['da', 'de', 'alta'], ['dadealta']],
    [['dale', 'de', 'alta'], ['dadealta']],
    [['dala', 'de', 'alta'], ['dadealta']],
    [['dalo', 'de', 'alta'], ['dadealta']],
    [['dar', 'de', 'alta'], ['dardealta']],
    [['darle', 'de', 'alta'], ['dardealta']],
    [['darla', 'de', 'alta'], ['dardealta']],
    [['darlo', 'de', 'alta'], ['dardealta']],
    [
      ['sign', 'her', 'up'],
      ['signup', 'it'],
    ],
    [
      ['sign', 'him', 'up'],
      ['signup', 'it'],
    ],
    [['sign', 'up'], ['signup']],
    [['como', 'nuevo', 'cliente'], []],
    [['como', 'nueva', 'clienta'], []],
    [['como', 'cliente', 'nuevo'], []],
    [['como', 'clienta', 'nueva'], []],
    [['como', 'cliente'], []],
    [['como', 'clienta'], []],
    [['as', 'a', 'new', 'client'], []],
    [['as', 'a', 'new', 'customer'], []],
    [['as', 'a', 'client'], []],
    [['as', 'a', 'customer'], []],
    [['alta', 'del', 'cliente'], ['alta']],
    [['alta', 'de', 'la', 'clienta'], ['alta']],
    [['alta', 'de', 'la', 'cliente'], ['alta']],
    [['ficha', 'del', 'cliente'], ['ficha']],
    [['ficha', 'de', 'la', 'clienta'], ['ficha']],
    [['ficha', 'de', 'la', 'cliente'], ['ficha']],
    [
      ['a', 'la', 'clienta'],
      ['la', 'clienta'],
    ],
    [
      ['a', 'la', 'cliente'],
      ['la', 'cliente'],
    ],
    [
      ['al', 'cliente'],
      ['el', 'cliente'],
    ],
    [['nuevo', 'cliente'], ['cliente']],
    [['nueva', 'clienta'], ['clienta']],
    [['nueva', 'ficha'], ['ficha']],
    [['new', 'client'], ['client']],
    [['new', 'customer'], ['customer']],
  ],
  CAMBIO: [
    [['cambio', 'de', 'la', 'cita'], ['cambio']],
    [['cambio', 'de', 'cita'], ['cambio']],
    [['cambio', 'de', 'hora'], ['cambio']],
    [['cambio', 'de', 'dia'], ['cambio']],
  ],
};

function conFrases(p: string[], frases: Frase[] = []): string[] {
  const fuera: string[] = [];
  for (let i = 0; i < p.length; ) {
    const f = frases.find(([dice]) => dice.every((w, k) => p[i + k] === w));
    if (f) {
      fuera.push(...f[1]);
      i += f[0].length;
    } else {
      fuera.push(p[i]);
      i++;
    }
  }
  return fuera;
}

/* ── «Su cita», «her appointment», «book her» ──────────────── */

const LO_DE_LA_PROPUESTA_ES = new Set([
  'cita',
  'reserva',
  'cancelacion',
  'anulacion',
  'cambio',
  'alta',
  'ficha',
  'registro',
  'cuenta',
  'perfil',
]);
const LO_DE_LA_PROPUESTA_EN = new Set([
  'appointment',
  'booking',
  'reservation',
  'cancellation',
  'change',
  'move',
  'registration',
  'profile',
  'account',
  'record',
]);
const VERBOS_EN = new Set([
  'book',
  'schedule',
  'reserve',
  'cancel',
  'move',
  'reschedule',
  'change',
  'register',
  'add',
  'create',
]);

/** «su cita» → «la cita», «her booking» → «the booking», «book her» → «book it». */
function conDeterminantes(p: string[]): string[] {
  return p.map((w, i) => {
    const siguiente = p[i + 1] ?? '';
    if (w === 'su' && LO_DE_LA_PROPUESTA_ES.has(siguiente)) return 'la';
    if ((w === 'her' || w === 'his') && LO_DE_LA_PROPUESTA_EN.has(siguiente)) {
      return 'the';
    }
    if ((w === 'her' || w === 'him') && VERBOS_EN.has(p[i - 1] ?? '')) {
      return 'it';
    }
    return w;
  });
}

/* ── Lo que es de otra acción ──────────────────────────────── */

const VERBOS_DE_RESERVAR = [
  'reserva',
  'reservala',
  'reservalo',
  'reservamela',
  'reservamelo',
  'reservar',
  'reservarla',
  'reservarlo',
  'agenda',
  'agendala',
  'agendalo',
  'agendamela',
  'agendamelo',
  'agendar',
  'agendarla',
  'agendarlo',
  'apunta',
  'apuntala',
  'apuntalo',
  'apuntamela',
  'apuntamelo',
  'apuntar',
  'apuntarla',
  'apuntarlo',
  'book',
  'schedule',
  'reserve',
];
const VERBOS_DE_CANCELAR = [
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
  'anulamela',
  'anulamelo',
  'anular',
  'anularla',
  'anularlo',
  'cancel',
];

/**
 * Lo que habla de otra acción y la gramática de la app dejaría pasar: un
 * cambio se lee con la de cancelar («cancélala» no vale para moverla) y un
 * alta con la de reservar («crea la cita» no es dar de alta).
 */
const DE_OTRA_ACCION: Partial<Record<TipoPropuestaNegocio, Set<string>>> = {
  CAMBIO: new Set([
    ...VERBOS_DE_CANCELAR,
    'cancelacion',
    'cancellation',
    'anulacion',
  ]),
  ALTA_CLIENTE: new Set([
    ...VERBOS_DE_RESERVAR,
    'reservas',
    'cita',
    'citas',
    'booking',
    'bookings',
    'reservation',
    'reservations',
    'appointment',
    'appointments',
  ]),
};

/* ── Al vocabulario de la app ──────────────────────────────── */

/** Lo que va delante de la cosa («la reserva», «my booking»), como en la app. */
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

const TRADUCCION: Record<TipoPropuestaNegocio, Map<string, string>> = {
  RESERVA: new Map([
    ['agendala', 'reservala'],
    ['agendalo', 'reservalo'],
    ['agendamela', 'reservamela'],
    ['agendamelo', 'reservamelo'],
    ['agendar', 'reservar'],
    ['agendarla', 'reservarla'],
    ['agendarlo', 'reservarlo'],
    ['apuntala', 'reservala'],
    ['apuntalo', 'reservalo'],
    ['apuntamela', 'reservamela'],
    ['apuntamelo', 'reservamelo'],
    ['apuntarla', 'reservarla'],
    ['apuntarlo', 'reservarlo'],
    ['schedule', 'book'],
    ['reserve', 'book'],
  ]),
  CANCELACION: new Map(),
  CAMBIO: new Map([
    ['mueve', 'cancela'],
    ['muevela', 'cancelala'],
    ['muevelo', 'cancelalo'],
    ['muevemela', 'cancelamela'],
    ['muevemelo', 'cancelamelo'],
    ['mover', 'cancelar'],
    ['moverla', 'cancelarla'],
    ['moverlo', 'cancelarlo'],
    ['cambiala', 'cancelala'],
    ['cambialo', 'cancelalo'],
    ['cambiamela', 'cancelamela'],
    ['cambiamelo', 'cancelamelo'],
    ['cambiarla', 'cancelarla'],
    ['cambiarlo', 'cancelarlo'],
    ['reprograma', 'cancela'],
    ['reprogramala', 'cancelala'],
    ['reprogramalo', 'cancelalo'],
    ['reprogramar', 'cancelar'],
    ['reprogramarla', 'cancelarla'],
    ['reprogramarlo', 'cancelarlo'],
    ['cambio', 'cancelacion'],
    ['reprogramacion', 'cancelacion'],
    ['rescheduling', 'cancellation'],
  ]),
  ALTA_CLIENTE: new Map([
    ['crea', 'reserva'],
    ['creala', 'reservala'],
    ['crealo', 'reservalo'],
    ['crear', 'reservar'],
    ['crearla', 'reservarla'],
    ['crearlo', 'reservarlo'],
    ['registra', 'reserva'],
    ['registrala', 'reservala'],
    ['registralo', 'reservalo'],
    ['registrar', 'reservar'],
    ['registrarla', 'reservarla'],
    ['registrarlo', 'reservarlo'],
    ['dadealta', 'reserva'],
    ['dardealta', 'reservar'],
    ['alta', 'reserva'],
    ['registro', 'reserva'],
    ['ficha', 'cita'],
    ['cliente', 'cita'],
    ['clienta', 'cita'],
    ['cuenta', 'cita'],
    ['perfil', 'cita'],
    ['create', 'book'],
    ['register', 'book'],
    ['signup', 'book'],
    ['registration', 'booking'],
    ['client', 'appointment'],
    ['customer', 'appointment'],
    ['profile', 'appointment'],
    ['account', 'appointment'],
    ['record', 'appointment'],
  ]),
};

/** Con qué gramática de la app se lee cada propuesta. */
const COMO_EN_LA_APP: Record<TipoPropuestaNegocio, 'RESERVA' | 'CANCELACION'> =
  {
    RESERVA: 'RESERVA',
    CANCELACION: 'CANCELACION',
    CAMBIO: 'CANCELACION',
    ALTA_CLIENTE: 'RESERVA',
  };

/**
 * Las palabras del negocio dichas como en la app. Algunas solo con algo
 * detrás: «agenda» sola puede ser la agenda, «cambia», «cambiar» o «change»
 * solos son el botón Cambiar (cambiar la propuesta) y «add» sin decir qué
 * no dice nada. «Confirm the change»: ahí «change» es la cosa.
 */
function traducir(p: string[], tipo: TipoPropuestaNegocio): string[] {
  const mapa = TRADUCCION[tipo];
  return p.map((w, i) => {
    const antes = p[i - 1] ?? '';
    const despues = p[i + 1] ?? '';
    const conAlgoDetras = DELANTE.has(despues) || despues === 'it';
    if (tipo === 'RESERVA' && w === 'agenda') {
      return conAlgoDetras ? 'reserva' : w;
    }
    if (tipo === 'CAMBIO') {
      if (w === 'cambia' || w === 'cambiar') {
        return conAlgoDetras ? w.replace('cambia', 'cancela') : w;
      }
      if (w === 'move' || w === 'reschedule' || w === 'change') {
        if (antes === 'confirm' || DELANTE.has(antes)) return 'cancellation';
        if (w === 'change' && !conAlgoDetras) return w;
        return 'cancel';
      }
    }
    if (tipo === 'ALTA_CLIENTE' && w === 'add') {
      return conAlgoDetras ? 'book' : w;
    }
    return mapa.get(w) ?? w;
  });
}

/* ── El «sí» ───────────────────────────────────────────────── */

/**
 * true si el mensaje es un «sí» claro a la propuesta pendiente y nada
 * más (puede nombrar a su cliente). Cualquier duda, cambio o petición
 * nueva da false: entonces no se ejecuta nada.
 */
export function esSoloUnSiNegocio(
  texto: string,
  p: PropuestaParaConsentimiento,
): boolean {
  if (!texto || /[?¿]/.test(texto)) return false;
  const nombre = p.clienteNombre ? palabrasDelNombre(p.clienteNombre) : [];
  const mensaje = palabrasDelMensaje(texto, new Set(nombre));
  if (mensaje.length === 0 || mensaje.length > MAX_PALABRAS) return false;
  let palabras = sinElCliente(mensaje, nombre).map(sinPronombre);
  palabras = conFrases(palabras, FRASES[p.tipo]);
  palabras = conDeterminantes(palabras);
  const deOtra = DE_OTRA_ACCION[p.tipo];
  if (deOtra && palabras.some((w) => deOtra.has(w))) return false;
  palabras = traducir(palabras, p.tipo);
  if (palabras.length === 0) return false;
  return esSoloUnSi(palabras.join(' '), COMO_EN_LA_APP[p.tipo]);
}
