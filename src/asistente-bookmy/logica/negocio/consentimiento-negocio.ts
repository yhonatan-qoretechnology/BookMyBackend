/* ============================================================
   Consentimiento del asistente del negocio (panel)
   ------------------------------------------------------------
   Igual de estricto que el de la app, con una diferencia: el
   cliente de la propuesta forma parte de ella. «sí», «sí, para
   Ana» o «confírmalo» confirman; «sí, pero para Marta», «sí, a
   las 11», «ok, gracias», «no» o «espera» no. El corpus de la app
   no cambia.
   Cómo se lee:
     0. Lo que no cabe en un «sí» lo descarta de entrada: un signo
        de pregunta de cualquier escritura («？», «؟»), letras que
        no son latinas («нет», «明天») o un emoji que no sea de
        decir que sí (los de sí: 👍 👌 ✅ ✔ 🙏 😊). Tampoco es un
        «sí» lo que cuenta lo que hizo el cliente («Ana confirmó»,
        «Ana confirmed», «Ana: confirmado»).
     1. Se quita el nombre del cliente de la propuesta (entero o
        una parte: «Ana», «López», «Ana López»), con «para», «a»,
        «de», «for», «a nombre de» o «la de» delante y su «señora»,
        «Mr» o su artículo («la Ana») si son de su sexo. Otro nombre
        se queda y el mensaje deja de ser un «sí»; un tratamiento
        de otro sexo («el señor López» con Ana López) o el segundo
        nombre de pila suelto si es de otro sexo («José» con María
        José) no son el cliente.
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
     5. Lo que dijo el cliente, contado («dice que sí», «Elena ya
        lo confirmó»), nunca es el «sí» de quien escribe; con una
        orden suya al lado («dice que sí, confírmalo», «hazlo, que
        ya me lo confirmó») vale la orden (octava ronda, 23/12).
============================================================ */

import { diceSiOSuVerbo, esSoloUnSi } from '../intencion';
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
  /**
   * Solo en un CAMBIO, opcional: si la cita pasa a una hora anterior
   * ('antes') o posterior ('despues'). Con él, «adelántala» o «retrásala»
   * confirman si van en ese sentido. Sin él, no confirman.
   */
  sentido?: 'antes' | 'despues' | null;
  /**
   * Solo en un CAMBIO, opcional: true si cambia el profesional. Con él,
   * «confirmo el cambio de profesional» confirma. Sin él, no.
   */
  cambiaProfesional?: boolean;
}

/* ── Lo que no cabe en un «sí» ─────────────────────────────── */

/** Un signo de pregunta de cualquier escritura («？», «؟», «﹖», «⸮», «❓»…). */
const PREGUNTA =
  /[?¿\u037E\u055E\u061F\u1367\u203D\u2047-\u2049\u2753-\u2755\u2E2E\uFE16\uFE56\uFF1F]/u;

/**
 * Los emojis de decir que sí y cómo se leen: 👍 es «ok» y 🙏, «por favor».
 * Las caras contentas, 🙌, 👏, 💪, ❤️ y 💯 solo acompañan (FL-06): «Sí 🙂»
 * confirma y «🙂» solo, no. Las de risa o duda (😂, 🤔, 😉) no van aquí.
 */
const EMOJIS_DEL_SI: Array<[RegExp, string]> = [
  [
    /(?:\u{1F44D}|\u{1F44C}|\u2705|\u2714|\u2713)(?:[\u{1F3FB}-\u{1F3FF}]|\uFE0F)*/gu,
    ' ok ',
  ],
  [/\u{1F64F}(?:[\u{1F3FB}-\u{1F3FF}]|\uFE0F)*/gu, ' por favor '],
  [
    /(?:\u{1F60A}|\u{1F642}|\u263A|\u{1F600}|\u{1F603}|\u{1F604}|\u{1F601}|\u{1F64C}|\u{1F44F}|\u{1F4AA}|\u2764|\u{1F4AF})(?:[\u{1F3FB}-\u{1F3FF}]|\uFE0F)*/gu,
    ' ',
  ],
];

/**
 * Lo único que puede llevar un «sí»: letras latinas (con sus tildes),
 * cifras, espacios y la puntuación de siempre. Nada de otra escritura,
 * de otros emojis ni de caracteres invisibles.
 */
const SOLO_LO_DE_UN_SI =
  /^[\p{Script=Latin}\u0300-\u036F0-9\s\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E¡«»“”‘’‚„‹›–—―…·•]*$/u;

/**
 * El mensaje listo para leer, o null si lleva algo que no cabe en un «sí».
 * NFKC antes de nada: «？» es «?» y «Ｍａｒｔａ» es «Marta».
 */
function textoDelSi(texto: string): string | null {
  if (!texto || PREGUNTA.test(texto)) return null;
  let t = texto.normalize('NFKC');
  if (PREGUNTA.test(t)) return null;
  for (const [emoji, como] of EMOJIS_DEL_SI) t = t.replace(emoji, como);
  return SOLO_LO_DE_UN_SI.test(t) ? t : null;
}

/** «Ana confirmó», «canceló»: el pretérito de otro cuenta lo que hizo otro. */
const LO_QUE_HIZO_OTRO =
  /(?<![\p{L}\p{N}])(?:confirm|acept|reserv|agend|apunt|anot|cancel|anul|cambi|reprogram|registr|aprob|elimin|borr|adelant|retras)ó(?![\p{L}\p{N}])/iu;

/**
 * Verbos que también cuentan lo que hace otro: con el nombre del cliente
 * suelto al lado («Ana confirma», «Ana cancela», «Confirmed, Ana») pueden
 * contar lo que hizo o quiere el cliente. Las formas con pronombre
 * («confírmala», «cancélala») son de quien escribe.
 */
const LO_DICE_DE_OTRO = new Set([
  'reserva',
  'agenda',
  'apunta',
  'anota',
  'cancela',
  'anula',
  'elimina',
  'borra',
  'mueve',
  'cambia',
  'pasa',
  'adelanta',
  'retrasa',
  'atrasa',
  'reprograma',
  'crea',
  'registra',
  'anade',
  'agrega',
  'reservo',
  'cancelo',
  'anulo',
  'confirmo',
  'confirma',
  'confirman',
  'confirmaron',
  'confirmado',
  'confirmada',
  'confirmar',
  'confirm',
  'confirms',
  'confirmed',
  'acepta',
  'acepto',
  'aceptado',
  'aceptada',
  'accept',
  'accepts',
  'accepted',
  'agree',
  'agrees',
  'agreed',
]);

/* ── Palabras ──────────────────────────────────────────────── */

/** Más palabras que esto (nombre incluido) no es un «sí» a secas. */
const MAX_PALABRAS = 20;

const APOSTROFOS = /[’‘`´']/g;

/** Una palabra del mensaje y el trozo (entre comas, puntos…) en que va. */
interface Palabra {
  p: string;
  trozo: number;
  /** llevaba «'s» y es del cliente («Ana's») */
  pos?: boolean;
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
 * «Ana's» es «Ana» si Ana es el cliente (y se apunta que era «de Ana»).
 */
function palabrasDelMensaje(texto: string, delCliente: Set<string>): Palabra[] {
  const t = normalizarClave(texto)
    .replace(/\b(sr|sra|srta|mr|mrs|ms|mx|dr|dra|st)\./g, '$1')
    .replace(APOSTROFOS, "'");
  const palabras: Palabra[] = [];
  t.split(/[,;:.!¡]+/).forEach((parte, trozo) => {
    for (const [palabra] of parte.matchAll(/[a-z0-9']+/g)) {
      const suya = /^(.+)'s$/.exec(palabra);
      const raiz = suya ? suya[1].replace(/'/g, '') : '';
      if (suya && delCliente.has(raiz)) {
        palabras.push({ p: raiz, trozo, pos: true });
        continue;
      }
      const p = palabra.replace(/'/g, '');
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

/** Tratamientos de hombre y de mujer («el señor López», «Mrs López»). */
const TRATAMIENTOS_DE_HOMBRE = new Set(['senor', 'sr', 'don', 'mr']);
const TRATAMIENTOS_DE_MUJER = new Set([
  'senora',
  'sra',
  'srta',
  'senorita',
  'dona',
  'mrs',
  'ms',
  'miss',
  'dra',
  'doctora',
]);
/**
 * Sin sexo: «Mx», y «Dr» o «doctor» si no lleva artículo («Dr López»).
 * Con artículo, el sexo es el del artículo («el Dr. López»).
 */
const TRATAMIENTOS_NEUTROS = new Set(['dr', 'doctor', 'mx']);

/** Tratamientos que pueden ir delante del nombre («la señora López»). */
const TRATAMIENTOS = new Set([
  ...TRATAMIENTOS_DE_HOMBRE,
  ...TRATAMIENTOS_DE_MUJER,
  ...TRATAMIENTOS_NEUTROS,
]);

/** El artículo delante del nombre o del tratamiento dice el sexo («la Ana», «al señor»). */
const ARTICULOS_DE_HOMBRE = new Set(['el', 'al', 'del']);
const ARTICULOS_DE_MUJER = new Set(['la']);
const ARTICULOS = new Set([...ARTICULOS_DE_HOMBRE, ...ARTICULOS_DE_MUJER]);

type Sexo = 'mujer' | 'hombre';

/**
 * Nombres de pila corrientes (España, Colombia y en inglés), para saber el
 * sexo del cliente por su primer nombre. Los que valen para los dos
 * (Cruz, Reyes, Alex…) no están: de esos no se sabe.
 */
const NOMBRES_DE_MUJER = new Set(
  (
    'ana maria marta lucia laura paula elena carmen isabel sofia sara andrea ' +
    'julia claudia cristina patricia beatriz rosa pilar raquel silvia monica ' +
    'alicia irene nuria eva ines natalia alba noelia rocio rosario consuelo ' +
    'amparo mercedes dolores lola lourdes nerea ainhoa lorena sandra veronica ' +
    'susana yolanda gloria teresa angela angeles victoria valentina valeria ' +
    'camila daniela gabriela mariana juliana catalina manuela luisa adriana ' +
    'carolina diana paola alejandra ximena jimena tatiana lina yuliana viviana ' +
    'liliana marcela sonia olga esperanza emma olivia mia martina carla lidia ' +
    'miriam rebeca celia belen macarena inmaculada inma encarna encarnacion ' +
    'josefa antonia francisca juana montserrat montse esther ester vanesa ' +
    'vanessa jessica jennifer sarah emily elizabeth mary anna anne linda susan ' +
    'karen nancy lisa kate katherine catherine jane sophia sophie chloe lucy ' +
    'amy rachel hannah megan isabella ava grace alice marisol maribel mari ' +
    'marina aurora margarita estefania estela fatima gema gemma helena joana ' +
    'judith julieta leticia luz magdalena maite marisa milagros nieves noemi ' +
    'pamela ruth salome sheila soledad tamara virginia xiomara yesenia zoe ' +
    'angelica karina luciana antonella emilia renata fernanda lupe charo ' +
    'blanca clara ariadna aitana lara iris nora elisa eugenia graciela ingrid ' +
    'irma jacqueline jazmin juanita lizeth luna mayra melissa nathalia oriana ' +
    'rosalia sabrina samanta silvana violeta wendy yadira yaneth paloma ' +
    'concepcion concha asuncion purificacion remedios trinidad'
  ).split(' '),
);
const NOMBRES_DE_HOMBRE = new Set(
  (
    'pedro juan jose luis carlos javier miguel antonio manuel francisco paco ' +
    'pepe david daniel jorge alejandro pablo sergio fernando alberto raul ' +
    'rafael andres diego enrique ramon vicente alvaro adrian ivan ruben oscar ' +
    'mario victor jesus angel joaquin ignacio nacho santiago sebastian mateo ' +
    'nicolas samuel felipe julian camilo cristian christian esteban gabriel ' +
    'hugo marcos martin gonzalo guillermo eduardo emilio hector ricardo ' +
    'roberto rodrigo tomas agustin alfonso alfredo arturo benjamin cesar ' +
    'domingo emiliano ernesto federico gerardo gregorio gustavo hernan ismael ' +
    'jaime jairo jhon john james michael william richard thomas charles ' +
    'robert joseph mark paul steven kevin brian george edward peter leonardo ' +
    'lorenzo lucas luciano marco mauricio nestor orlando osvaldo patricio ' +
    'ramiro rogelio salvador saul simon teodoro ulises valentin xavier javi ' +
    'anderson brayan duvan edwin fabian fredy freddy harold jhonatan ' +
    'jonathan jefferson julio nelson wilson yeison yesid hernando alonso ' +
    'borja iker unai aitor asier jon mikel xabier inigo marc jordi oriol ' +
    'sergi xavi toni quique chema juanjo bruno dario elias ezequiel fabio ' +
    'franco gael gaspar german gilberto horacio jacobo jeronimo leandro leon ' +
    'matias maximiliano moises octavio omar renato rolando tobias tristan'
  ).split(' '),
);

/**
 * Nombres de pila que también son apellidos corrientes («Ana Martín»):
 * de segundos no dicen que el nombre sea compuesto.
 */
const TAMBIEN_APELLIDOS = new Set(
  (
    'martin gil lorenzo roman marcos domingo vicente benito esteban simon ' +
    'tomas andres nicolas salvador manuel leon pascual cruz reyes gabriel ' +
    'miguel lucas mateo santiago felipe julian jaime angel rafael ramon ' +
    'german alonso cesar diego rosa luna vega paz nieves gracia blanca clara'
  ).split(' '),
);

const sexoDe = (p: string | undefined): Sexo | null =>
  !p
    ? null
    : NOMBRES_DE_MUJER.has(p)
      ? 'mujer'
      : NOMBRES_DE_HOMBRE.has(p)
        ? 'hombre'
        : null;

/**
 * ¿Es el segundo nombre de pila de otro sexo («María José», «José
 * María»)? Entonces, suelto, nombra a otra persona.
 */
function segundoNombreDeOtroSexo(nombre: string[]): boolean {
  if (nombre.length < 2 || TAMBIEN_APELLIDOS.has(nombre[1])) return false;
  const primero = sexoDe(nombre[0]);
  const segundo = sexoDe(nombre[1]);
  return !!primero && !!segundo && primero !== segundo;
}

/** Los pronombres ingleses que, con un cliente de sexo conocido, son de otra persona. */
const DE_OTRO_SEXO: Record<string, Set<string>> = {
  mujer: new Set(['him', 'his', 'he']),
  hombre: new Set(['her', 'hers', 'she']),
};

/**
 * ¿Es el pronombre (sin tildes ni mayúsculas: «el», «ella», «him»,
 * «her»…) de otro sexo que el cliente, por su primer nombre («him» o «él»
 * con Ana)? false si no se sabe.
 */
export function pronombreDeOtroSexoNegocio(
  pronombre: string,
  clienteNombre: string | null,
): boolean {
  const sexo = sexoDe(
    clienteNombre ? palabrasDelNombre(clienteNombre)[0] : undefined,
  );
  if (!sexo) return false;
  const otro = sexo === 'mujer' ? 'el' : 'ella';
  return pronombre === otro || DE_OTRO_SEXO[sexo].has(pronombre);
}

/**
 * ¿Es de mujer el nombre, por su primer nombre de pila («Lucía
 * Fernández»: sí; «Iván Torres»: no)? null si no se sabe. Para el filtro
 * de afirmaciones: «mañana está completa» tras buscar con una profesional.
 */
export function esNombreDeMujerNegocio(
  nombre: string | null | undefined,
): boolean | null {
  const sexo = sexoDe(nombre ? palabrasDelNombre(nombre)[0] : undefined);
  return sexo === null ? null : sexo === 'mujer';
}

/**
 * El sexo que dice un tratamiento escrito («Sra.», «Don», «Mrs»), con su
 * artículo si lo lleva («la», «el»); null si no lo dice («Dr López»). Para
 * buscar_cliente: «la Sra. Soto» nunca es David Soto (revisión REV-F-2).
 */
export function sexoDelTratamientoNegocio(
  tratamiento: string,
  articulo?: string,
): Sexo | null {
  return sexoDelTratamiento(
    normalizarClave(tratamiento).replace(/[.\s]+$/, ''),
    articulo ? normalizarClave(articulo) : undefined,
  );
}

/** El sexo de un tratamiento, con el artículo de delante si lo lleva; null si no lo dice. */
function sexoDelTratamiento(
  tratamiento: string,
  articulo: string | undefined,
): Sexo | null {
  if (TRATAMIENTOS_DE_HOMBRE.has(tratamiento)) return 'hombre';
  if (TRATAMIENTOS_DE_MUJER.has(tratamiento)) return 'mujer';
  return sexoDelArticulo(articulo);
}

function sexoDelArticulo(articulo: string | undefined): Sexo | null {
  if (articulo && ARTICULOS_DE_HOMBRE.has(articulo)) return 'hombre';
  if (articulo && ARTICULOS_DE_MUJER.has(articulo)) return 'mujer';
  return null;
}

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
  'estoy',
  'seguro',
  'segura',
  'todo',
  'exacto',
  'puedes',
  'podes',
  'hagalo',
  'hacelo',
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
  'elimina',
  'borra',
  'pasa',
  'anota',
  'anade',
  'agrega',
  'adelanta',
  'retrasa',
  'atrasa',
  'venga',
  'sip',
  'afirmativo',
  'procede',
  'proceed',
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
 * Tiene que llevar alguna palabra que lo nombre por sí sola. Con
 * `vetado`, no empieza en el segundo nombre de pila: «José», con María
 * José, es otra persona.
 */
function largoDelNombre(
  m: Palabra[],
  i: number,
  nombre: string[],
  vetado: boolean,
): number {
  let largo = 0;
  let entero = false;
  nombre.forEach((palabra, k) => {
    if (palabra !== m[i].p || (vetado && k === 1)) return;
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

/** Donde iba el nombre del cliente: algún verbo cambia con él («agenda a Ana»). */
const CLIENTE = '<cliente>';

interface SinElCliente {
  palabras: string[];
  /** el nombre iba suelto, sin «para», «a», «de», «for» ni «'s» («Ana confirma») */
  suelto: boolean;
}

/**
 * El mensaje sin el nombre del cliente ni lo que lo nombra con él: «para»,
 * «a», «de», «for», «a nombre de», «la de» y el tratamiento o el artículo
 * («la señora López», «al señor López», «Mrs López», «la Ana»). Siempre
 * dentro del mismo trozo. En su sitio queda CLIENTE. null si el
 * tratamiento o el artículo son de otro sexo que el cliente, o si no se
 * sabe el sexo del cliente y el tratamiento lo dice: entonces es otra
 * persona.
 */
function sinElCliente(m: Palabra[], nombre: string[]): SinElCliente | null {
  if (nombre.length === 0)
    return { palabras: m.map((x) => x.p), suelto: false };
  const sexo = sexoDe(nombre[0]);
  const vetado = segundoNombreDeOtroSexo(nombre);
  const fuera = new Array<boolean>(m.length).fill(false);
  const aqui = new Array<boolean>(m.length).fill(false);
  let suelto = false;
  let i = 0;
  while (i < m.length) {
    const largo = largoDelNombre(m, i, nombre, vetado);
    if (largo === 0) {
      i++;
      continue;
    }
    const delTrozo = (k: number) =>
      k >= 0 && k < m.length && m[k].trozo === m[i].trozo;
    const antes = (k: number) => (delTrozo(k) ? m[k].p : '');
    let desde = i;
    /* lo nombra algo más que el nombre: «para», «al señor», «la de»… */
    let nombrado = false;
    if (TRATAMIENTOS.has(antes(desde - 1))) {
      /* «la señora López», «al señor López», «Mrs López» */
      const tratamiento = antes(desde - 1);
      desde--;
      const articulo = ARTICULOS.has(antes(desde - 1))
        ? antes(desde - 1)
        : undefined;
      const suyo = sexoDelTratamiento(tratamiento, articulo);
      if (suyo && suyo !== sexo) return null;
      if (articulo) {
        desde--;
        nombrado = articulo === 'al' || articulo === 'del';
      }
    } else if (
      antes(desde - 1) === 'de' &&
      ['la', 'el', 'lo'].includes(antes(desde - 2))
    ) {
      /* «la de Ana»: la cita de Ana */
      desde -= 2;
      nombrado = true;
    } else if (ARTICULOS.has(antes(desde - 1))) {
      /* «la Ana», «el López»: el artículo tiene que ser de su sexo */
      if (sexoDelArticulo(antes(desde - 1)) !== sexo) return null;
      desde--;
      nombrado = m[desde].p === 'al' || m[desde].p === 'del';
    }
    /* «para Ana», «a Ana», «de Ana», «for Ana», «a nombre de Ana» */
    if (!nombrado) {
      if (
        antes(desde - 3) === 'a' &&
        antes(desde - 2) === 'nombre' &&
        antes(desde - 1) === 'de'
      ) {
        desde -= 3;
        nombrado = true;
      } else if (ANTES_DEL_NOMBRE.has(antes(desde - 1))) {
        desde--;
        nombrado = true;
      }
    }
    /* «Ana's» con nada detrás o con su cita detrás es «de Ana» */
    const detras = antes(i + largo);
    const deAna =
      !!m[i + largo - 1].pos && (!detras || LO_DE_LA_PROPUESTA_EN.has(detras));
    if (!nombrado && !deAna) suelto = true;
    for (let k = desde; k < i + largo; k++) fuera[k] = true;
    aqui[desde] = true;
    i += largo;
  }
  const palabras: string[] = [];
  m.forEach((x, k) => {
    if (aqui[k]) palabras.push(CLIENTE);
    if (!fuera[k]) palabras.push(x.p);
  });
  return { palabras, suelto };
}

/**
 * Los verbos que, con el cliente detrás, son los de la propuesta: «agenda
 * a Ana» es «agéndala» y «add Ana» es «add it». Se dicen con el pronombre
 * para que la traducción los lea como siempre.
 */
const CON_EL_CLIENTE: Partial<
  Record<TipoPropuestaNegocio, Map<string, string[]>>
> = {
  RESERVA: new Map([
    ['agenda', ['agendala']],
    ['agendar', ['agendarla']],
    ['apunta', ['apuntala']],
    ['apuntar', ['apuntarla']],
    ['anota', ['anotala']],
    ['anotar', ['anotarla']],
  ]),
  ALTA_CLIENTE: new Map([
    ['add', ['add', 'it']],
    ['anade', ['anadela']],
    ['anadir', ['anadirla']],
    ['agrega', ['agregala']],
    ['agregar', ['agregarla']],
  ]),
};

/** Borrar al cliente no es cancelar su cita («borra a Ana»). */
const BORRAR = new Set([
  'elimina',
  'eliminar',
  'borra',
  'borrar',
  'quita',
  'quitar',
  'delete',
  'remove',
]);

/** Sin CLIENTE: el verbo de delante, si cambia con él, ya cambiado. null si es borrarlo. */
function conElCliente(
  p: string[],
  tipo: TipoPropuestaNegocio,
): string[] | null {
  const mapa = CON_EL_CLIENTE[tipo];
  const fuera: string[] = [];
  for (const w of p) {
    if (w !== CLIENTE) {
      fuera.push(w);
      continue;
    }
    const verbo = fuera[fuera.length - 1] ?? '';
    if (BORRAR.has(verbo)) return null;
    const como = mapa?.get(verbo);
    if (como) fuera.splice(fuera.length - 1, 1, ...como);
  }
  return fuera;
}

/* ── Formas de decir «sí» que la app no lee ────────────────── */

/**
 * Una palabra y cómo la lee la app: «sip» es «sí» y «procede», «adelante».
 * «Venga» acompaña a un «sí» como «por favor»: sola no basta («Venga, sí»
 * confirma; «Venga» o «Venga, gracias», no).
 */
const COLOQUIAL = new Map<string, string[]>([
  ['venga', ['porfa']],
  ['sip', ['si']],
  ['sipi', ['si']],
  ['afirmativo', ['si']],
  ['yup', ['yep']],
  ['yeap', ['yep']],
  ['yea', ['yep']],
  ['oki', ['ok']],
  ['okis', ['ok']],
  ['okii', ['ok']],
  ['procede', ['adelante']],
  ['proceda', ['adelante']],
  ['proceed', ['go', 'ahead']],
  ['comfirmo', ['confirmo']],
  ['confimo', ['confirmo']],
  ['confrimo', ['confirmo']],
  ['cofirmo', ['confirmo']],
  /* «yes pls», «sí porfi», «sí xfa» (FL-06): el «por favor» de siempre */
  ['pls', ['please']],
  ['plz', ['please']],
  ['plis', ['please']],
  ['pliz', ['please']],
  ['porfi', ['porfa']],
  ['porfis', ['porfa']],
  ['xfa', ['porfa']],
  ['xfavor', ['por', 'favor']],
]);

/** …y en varias palabras. */
const COLOQUIAL_EN_VARIAS: Array<[string[], string[]]> = [
  [
    ['go', 'for', 'it'],
    ['go', 'ahead'],
  ],
  [['dale', 'pues'], ['dale']],
  [['venga', 'va'], ['vale']],
];

/**
 * Las palabras de un «sí» que se pueden estirar («daleee», «yeees»,
 * «siiip», «okaaay», «vaaale», «pleaseee»). Solo estas: otra palabra
 * estirada sigue siendo otra cosa.
 */
const SE_ESTIRAN = new Set([
  'si',
  'sip',
  'sipi',
  'yes',
  'yep',
  'yup',
  'yeah',
  'yea',
  'ok',
  'oki',
  'okis',
  'okay',
  'okey',
  'vale',
  'dale',
  'claro',
  'sure',
  'please',
  'pls',
  'plz',
  'plis',
  'porfa',
  'porfi',
  'adelante',
  'hazlo',
  'perfecto',
  'genial',
  'gracias',
  'thanks',
  'venga',
]);

/**
 * La palabra sin las letras de más, si así es una de SE_ESTIRAN: las
 * vocales repetidas y las consonantes de tres o más, o dobles al final
 * («sipp», «yess»). Una doble de dentro no se toca: «Valle» no es «vale».
 */
function sinLetrasDeMas(w: string): string {
  if (w.length > 24 || SE_ESTIRAN.has(w)) return w;
  const corta = w
    .replace(/([aeiou])\1+/g, '$1')
    .replace(/([a-z])\1{2,}/g, '$1')
    .replace(/([a-z])\1$/, '$1');
  return SE_ESTIRAN.has(corta) ? corta : w;
}

/** «q», «que», «ke»: delante de un «sí» es el «¡que sí!» de insistir. */
const QUE_DEL_SI = new Set(['q', 'que', 'ke']);

/**
 * «Yesss», «Okk» o «Valee» son «yes», «ok» y «vale»; «sisi», «sí, sí»;
 * y «q sí», «que sí» o «sí que sí», un «sí» (FL-06). El «que» solo se
 * quita al principio o tras otro «sí» y con un «sí» detrás: «creo que
 * sí», «dice que sí» o «que sí qué» siguen sin confirmar.
 */
function coloquial(p: string[]): string[] {
  const estiradas = p.map(sinLetrasDeMas);
  const leidas: string[] = [];
  for (const w of conFrases(estiradas, COLOQUIAL_EN_VARIAS)) {
    if (/^yes{2,}$/.test(w)) leidas.push('yes');
    else if (/^ok{2,}$/.test(w)) leidas.push('ok');
    else if (/^vale{2,}$/.test(w)) leidas.push('vale');
    else if (/^(?:si){2,4}$/.test(w)) {
      leidas.push(...Array.from({ length: w.length / 2 }, () => 'si'));
    } else leidas.push(...(COLOQUIAL.get(w) ?? [w]));
  }
  return leidas.filter(
    (w, i) =>
      !(
        QUE_DEL_SI.has(w) &&
        leidas[i + 1] === 'si' &&
        (i === 0 || leidas[i - 1] === 'si')
      ),
  );
}

/* ── Pronombres pegados al verbo ───────────────────────────── */

/**
 * «resérvaselo» → «resérvalo», «cancélasela» → «cancélala», «resérvale» →
 * «reserva». Solo con los verbos de las propuestas y en singular: «dale»
 * es el «sí» de siempre y «resérvaselas» (varias) no se toca.
 */
const CON_PRONOMBRE =
  /^(reserva|reservar|agenda|agendar|apunta|apuntar|anota|anotar|cancela|cancelar|anula|anular|elimina|eliminar|borra|borrar|confirma|confirmar|mueve|mover|cambia|cambiar|pasa|pasar|adelanta|adelantar|retrasa|retrasar|atrasa|atrasar|reprograma|reprogramar|crea|crear|registra|registrar|anade|anadir|agrega|agregar)(sela|selo|le)$/;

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
  /* «book Ana in», «book her in» */
  RESERVA: [
    [
      ['book', CLIENTE, 'in'],
      ['book', 'it'],
    ],
    [
      ['book', 'her', 'in'],
      ['book', 'it'],
    ],
    [
      ['book', 'him', 'in'],
      ['book', 'it'],
    ],
    [
      ['book', 'it', 'in'],
      ['book', 'it'],
    ],
  ],
};

/** «El cambio de profesional» es el cambio solo si cambia el profesional. */
const CAMBIO_DE_PROFESIONAL: Frase = [
  ['cambio', 'de', 'profesional'],
  ['cambio'],
];

function frasesDe(p: PropuestaParaConsentimiento): Frase[] {
  const frases = FRASES[p.tipo] ?? [];
  return p.tipo === 'CAMBIO' && p.cambiaProfesional
    ? [...frases, CAMBIO_DE_PROFESIONAL]
    : frases;
}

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
  /* como los lee esSoloUnSi: «la reservo», «resérvela», «me la quedo» */
  'reservo',
  'reserves',
  'reservela',
  'reservelo',
  'reservemela',
  'reservemelo',
  'quedo',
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
  'elimina',
  'eliminala',
  'eliminalo',
  'eliminar',
  'borra',
  'borrala',
  'borralo',
  'borrar',
  'cancelo',
  'canceles',
  'cancele',
  'cancelela',
  'cancelelo',
  'cancelemela',
  'cancelemelo',
  'anulo',
  'anules',
  'anule',
  'anulela',
  'anulelo',
  'anulemela',
  'anulemelo',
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

/**
 * Las formas de un verbo con su pronombre, dichas con otro: «elimínala»
 * es «cancélala» y «eliminarla», «cancelarla». El infinitivo solo, si se da.
 */
function formas(
  de: string,
  a: string,
  infinitivo?: [string, string],
): Array<[string, string]> {
  const lista: Array<[string, string]> = ['la', 'lo', 'mela', 'melo'].map(
    (f) => [de + f, a + f],
  );
  if (infinitivo) {
    const [deInf, aInf] = infinitivo;
    lista.push(
      [deInf, aInf],
      [deInf + 'la', aInf + 'la'],
      [deInf + 'lo', aInf + 'lo'],
    );
  }
  return lista;
}

const TRADUCCION: Record<TipoPropuestaNegocio, Map<string, string>> = {
  RESERVA: new Map([
    ...formas('anota', 'reserva', ['anotar', 'reservar']),
    ...formas('reserba', 'reserva', ['reserbar', 'reservar']),
    ['reserba', 'reserva'],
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
  CANCELACION: new Map([
    ...formas('elimina', 'cancela', ['eliminar', 'cancelar']),
    ...formas('borra', 'cancela', ['borrar', 'cancelar']),
  ]),
  CAMBIO: new Map([
    ...formas('pasa', 'cancela'),
    ['pasarla', 'cancelarla'],
    ['pasarlo', 'cancelarlo'],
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
    ...formas('anade', 'reserva', ['anadir', 'reservar']),
    ...formas('agrega', 'reserva', ['agregar', 'reservar']),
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

/** Adelantar o retrasar la cita es moverla solo si va en ese sentido. */
const HACIA: Record<
  'antes' | 'despues',
  { verbos: Set<string>; mapa: Map<string, string> }
> = {
  antes: {
    verbos: new Set(['adelanta']),
    mapa: new Map(formas('adelanta', 'cancela', ['adelantar', 'cancelar'])),
  },
  despues: {
    verbos: new Set(['retrasa', 'atrasa']),
    mapa: new Map([
      ...formas('retrasa', 'cancela', ['retrasar', 'cancelar']),
      ...formas('atrasa', 'cancela', ['atrasar', 'cancelar']),
    ]),
  },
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
 * solos son el botón Cambiar (cambiar la propuesta), «add» sin decir qué
 * no dice nada y «elimina», «borra», «pasa» o «añade» solos tampoco.
 * «Confirm the change»: ahí «change» es la cosa.
 */
function traducir(
  p: string[],
  propuesta: PropuestaParaConsentimiento,
): string[] {
  const { tipo } = propuesta;
  const mapa = TRADUCCION[tipo];
  const hacia =
    tipo === 'CAMBIO' && propuesta.sentido ? HACIA[propuesta.sentido] : null;
  return p.map((w, i) => {
    const antes = p[i - 1] ?? '';
    const despues = p[i + 1] ?? '';
    const conAlgoDetras = DELANTE.has(despues) || despues === 'it';
    if (tipo === 'RESERVA' && w === 'agenda') {
      return conAlgoDetras ? 'reserva' : w;
    }
    if (tipo === 'CANCELACION' && (w === 'elimina' || w === 'borra')) {
      return conAlgoDetras ? 'cancela' : w;
    }
    if (tipo === 'CAMBIO') {
      if (w === 'cambia' || w === 'cambiar') {
        return conAlgoDetras ? w.replace('cambia', 'cancela') : w;
      }
      if (w === 'pasa' || hacia?.verbos.has(w)) {
        return conAlgoDetras ? 'cancela' : w;
      }
      const segun = hacia?.mapa.get(w);
      if (segun) return segun;
      if (w === 'move' || w === 'reschedule' || w === 'change') {
        if (antes === 'confirm' || DELANTE.has(antes)) return 'cancellation';
        if (w === 'change' && !conAlgoDetras) return w;
        return 'cancel';
      }
    }
    if (tipo === 'ALTA_CLIENTE') {
      if (w === 'add') return conAlgoDetras ? 'book' : w;
      if (w === 'anade' || w === 'agrega') return conAlgoDetras ? 'reserva' : w;
    }
    return mapa.get(w) ?? w;
  });
}

/* ── Lo que dijo el cliente, contado (octava ronda) ────────── */

/*
 * Octava ronda (23/12, L22 msg 3542): «dice que sí, confírmalo» es la
 * orden de quien escribe justo después de la tarjeta; lo contado del
 * cliente solo dice por qué. Vale si lo contado es de esta lista cerrada,
 * lo dice el cliente de la propuesta (o nadie: «dice que sí») y lo demás
 * es un «sí» con una orden suya: confirmar, reservar, cancelar o mover,
 * «hazlo», «adelante», «dale», «go ahead». Lo contado solo («Ana dice que
 * sí», «Elena ya lo confirmó»), con un «sí» a secas («dice que sí,
 * vale»), de otra persona («Marta dice que sí, confírmalo») o con algo
 * más sigue sin valer. Se lee sobre el texto en minúsculas, con sus
 * tildes: «confirmó» es lo que hizo otro; «confirmo», lo que hace él.
 */

/** Lo que va antes de lo contado: «ya», «me», «me lo», «already». */
const ANTES_DE_LO_CONTADO = String.raw`(?:(?:ya|tambi[eé]n|already|also)\s+)?(?:(?:me|nos|se|lo|la|le)\s+){0,2}`;

/** «que sí», «que vale», «que le va bien». */
const QUE_SI = String.raw`que\s+(?:s[ií]|vale|ok|okay|okey|bien|perfecto|de\s+acuerdo|adelante|le\s+(?:va|viene|parece)\s+bien)`;

/** Lo contado que nunca es de quien escribe: puede ir sin decir quién. */
const CONTADO = [
  String.raw`(?:(?:ha|han|hab[ií]an?)\s+dicho|dice|dicen|dijo|dijeron)\s+${QUE_SI}`,
  String.raw`(?:ha|han|hab[ií]an?)\s+(?:confirmado|aceptado|dado\s+el\s+(?:ok|visto\s+bueno))`,
  String.raw`confirmó|aceptó|confirmaron|aceptaron`,
  String.raw`(?:dio|dieron)\s+el\s+(?:ok|visto\s+bueno)`,
  String.raw`est[aá]n?\s+(?:de\s+acuerdo|conformes?)`,
  String.raw`le\s+(?:va|viene|parece)\s+bien`,
  String.raw`(?:says|said|(?:has|have)\s+said)\s+(?:yes|ok|okay)`,
  String.raw`(?:has|have)\s+(?:already\s+)?(?:confirmed|agreed|accepted|approved)`,
  String.raw`(?:is|are|was|were)\s+(?:ok|okay|fine|happy)\s+with\s+(?:it|that)`,
].join('|');

/** Lo contado que, sin decir quién, es lo que dice él: «confirma», «confirmo», «confirmed». */
const CONTADO_CON_QUIEN = String.raw`confirma|confirman|acepta|aceptan|confirmo|acepto|confirmed|agreed|accepted|approved|confirms|agrees|accepts|approves`;

/** Lo que puede ir detrás: la cita, por dónde lo dijo y un «ya». */
const DETRAS_DE_LO_CONTADO = String.raw`(?:\s+(?:(?:la|el|su|the|her|his)\s+(?:cita|reserva|cambio|cancelaci[oó]n|alta|hora|appointment|booking|reservation|change|cancellation|time)|it|to\s+it))?(?:\s+(?:por|by|via|over|on)\s+(?:(?:el|the)\s+)?(?:whatsapp|tel[eé]fono|e-?mail|mail|correo|sms|mensaje|instagram|phone|text|message))?(?:\s+(?:ya|already))?`;

/** Quién lo dijo: hasta cinco palabras («la señora López», «Ana», «she»). */
const QUIEN = String.raw`(?<quien>(?:[\p{L}\p{M}'’.]+\s+){0,5}?)`;

const LO_CONTADO = String.raw`${ANTES_DE_LO_CONTADO}(?:(?<contado>${CONTADO})|(?:${CONTADO_CON_QUIEN}))${DETRAS_DE_LO_CONTADO}`;

/** Lo contado delante: «Ana dice que sí, confírmala». */
const CONTADO_DELANTE = new RegExp(
  String.raw`^\s*${QUIEN}${LO_CONTADO}(?![\p{L}\p{N}])`,
  'u',
);

/** …o detrás, tras una coma o un «que»: «Confírmalo, que dice que sí». */
const CONTADO_DETRAS = new RegExp(
  String.raw`(?:[,;:.!…]+\s*|\s+)(?:(?:que|porque|pues|ya\s+que|since|because|as)\s+)?${QUIEN}${LO_CONTADO}[\s,;:.!…]*$`,
  'u',
);

/** Lo más largo que se mira así: un «sí» con lo contado es corto. */
const MAX_LARGO_CONTADO = 400;

/** Los pronombres con los que se nombra al cliente, y su sexo. */
const PRONOMBRES_DEL_CLIENTE = new Map<string, Sexo>([
  ['ella', 'mujer'],
  ['she', 'mujer'],
  ['el', 'hombre'],
  ['he', 'hombre'],
]);

/** «la clienta», «el cliente», «the client»: el cliente sin su nombre. */
const CLIENTE_SIN_NOMBRE = new Set([
  'cliente',
  'clienta',
  'client',
  'customer',
]);
const DELANTE_DEL_CLIENTE = new Set(['el', 'la', 'mi', 'the', 'my']);

/**
 * ¿Es quien lo dijo el cliente de la propuesta? Su nombre (o parte), con
 * su tratamiento si es de su sexo («la señora López»), «la clienta», «el
 * cliente», «ella» o «she» (si no es de otro sexo). Sin nadie delante, solo
 * con lo contado que nunca es de quien escribe.
 */
function loDiceSuCliente(
  quien: string,
  nombre: string[],
  sinQuien: boolean,
): boolean {
  const palabras = palabrasDelMensaje(quien, new Set(nombre));
  if (palabras.length === 0) return sinQuien;
  const p = palabras.map((x) => x.p);
  const sexo = sexoDe(nombre[0]);
  const pronombre = p.length === 1 ? PRONOMBRES_DEL_CLIENTE.get(p[0]) : null;
  if (pronombre) return !sexo || pronombre === sexo;
  const ultima = p[p.length - 1];
  if (
    CLIENTE_SIN_NOMBRE.has(ultima) &&
    (p.length === 1 || (p.length === 2 && DELANTE_DEL_CLIENTE.has(p[0])))
  ) {
    const deMujer = ultima === 'clienta' || p[0] === 'la';
    return !(deMujer && sexo === 'hombre');
  }
  if (nombre.length === 0) return false;
  const sin = sinElCliente(palabras, nombre);
  return !!sin && sin.palabras.length === 1 && sin.palabras[0] === CLIENTE;
}

/**
 * Lo que queda al quitar lo que el cliente dijo, contado, si es de la
 * lista cerrada y lo dice su cliente (o nadie), y si lo contado iba
 * delante («Ana dice que sí, …»). null si no lo hay: el mensaje se lee
 * entero, como siempre.
 */
function sinLoQueDijoElCliente(
  limpio: string,
  p: PropuestaParaConsentimiento,
): { resto: string; delante: boolean } | null {
  if (limpio.length > MAX_LARGO_CONTADO) return null;
  const texto = limpio.toLowerCase();
  const nombre = p.clienteNombre ? palabrasDelNombre(p.clienteNombre) : [];
  const delante = CONTADO_DELANTE.exec(texto);
  if (
    delante &&
    loDiceSuCliente(
      delante.groups?.quien ?? '',
      nombre,
      !!delante.groups?.contado,
    )
  ) {
    return { resto: texto.slice(delante[0].length), delante: true };
  }
  const detras = CONTADO_DETRAS.exec(texto);
  if (
    detras &&
    loDiceSuCliente(
      detras.groups?.quien ?? '',
      nombre,
      !!detras.groups?.contado,
    )
  ) {
    return { resto: texto.slice(0, detras.index), delante: false };
  }
  return null;
}

/**
 * Las órdenes que, sueltas, se escriben igual que lo que hace otro: «él
 * confirma», «ella reserva», «Ana cancela». Detrás de lo contado («Carlos
 * dice que sí y confirma», «Ana acepta, cancela») pueden seguir contando
 * lo que hizo el cliente: no son la orden de quien escribe (revisión de la
 * octava ronda, R6B-1). Con su pronombre («confírmalo», «y cancélala»),
 * «hazlo», «adelante» o «dale», sí lo son.
 */
const ORDENES_QUE_TAMBIEN_CUENTA_OTRO = new Set([
  'confirma',
  'reserva',
  'cancela',
  'anula',
  'mueve',
  'pasa',
  'cambia',
  'adelanta',
  'retrasa',
  'borra',
  'elimina',
  'quita',
  'apunta',
  'anade',
  'agrega',
]);

/** El texto sin esas órdenes sueltas (cada una, por un espacio). */
const sinLasQueTambienCuentaOtro = (texto: string): string =>
  texto.replace(/[\p{L}\p{M}]+/gu, (w) =>
    ORDENES_QUE_TAMBIEN_CUENTA_OTRO.has(
      w.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(),
    )
      ? ' '
      : w,
  );

/**
 * Las órdenes de quien escribe: confirmar, reservar, cancelar (mover se
 * lee así), «hazlo», «adelante», «dale», «go ahead», «do it». Un «sí», un
 * «vale», un «ok» o un «confirmado» solos pueden ser lo que dijo el
 * cliente: con lo contado al lado, no bastan.
 */
const ORDENES = new Set([
  'confirma',
  'confirmala',
  'confirmalo',
  'confirmamela',
  'confirmamelo',
  'confirmar',
  'confirmarla',
  'confirmarlo',
  'confirmo',
  'confirm',
  'reserva',
  'reservala',
  'reservalo',
  'reservamela',
  'reservamelo',
  'reservar',
  'reservarla',
  'reservarlo',
  'book',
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
  'adelante',
  'hazlo',
  'dale',
]);

const esUnaOrden = (p: string[]): boolean =>
  p.some(
    (w, i) =>
      ORDENES.has(w) ||
      (w === 'go' && p[i + 1] === 'ahead') ||
      (w === 'do' && p[i + 1] === 'it'),
  );

/* ── El «sí» ───────────────────────────────────────────────── */

/**
 * Las palabras del mensaje como las lee la app, si es un «sí» claro a la
 * propuesta y nada más; null si no lo es.
 */
function palabrasDelSi(
  limpio: string,
  p: PropuestaParaConsentimiento,
): string[] | null {
  if (LO_QUE_HIZO_OTRO.test(limpio)) return null;
  const nombre = p.clienteNombre ? palabrasDelNombre(p.clienteNombre) : [];
  const mensaje = palabrasDelMensaje(limpio, new Set(nombre));
  if (mensaje.length === 0 || mensaje.length > MAX_PALABRAS) return null;
  const sin = sinElCliente(mensaje, nombre);
  if (!sin) return null;
  /* «Ana confirma», «Confirmed, Ana»: lo cuenta del cliente */
  if (sin.suelto && sin.palabras.some((w) => LO_DICE_DE_OTRO.has(w))) {
    return null;
  }
  /* «his appointment» con Ana o «book her» con Pedro: es otra persona */
  const otroSexo = DE_OTRO_SEXO[sexoDe(nombre[0]) ?? ''];
  if (otroSexo && sin.palabras.some((w) => otroSexo.has(w))) return null;
  let palabras = coloquial(sin.palabras).map(sinPronombre);
  palabras = conFrases(palabras, frasesDe(p));
  const conCliente = conElCliente(palabras, p.tipo);
  if (!conCliente) return null;
  palabras = conDeterminantes(conCliente);
  const deOtra = DE_OTRA_ACCION[p.tipo];
  if (deOtra && palabras.some((w) => deOtra.has(w))) return null;
  palabras = traducir(palabras, p);
  if (palabras.length === 0) return null;
  return esSoloUnSi(palabras.join(' '), COMO_EN_LA_APP[p.tipo])
    ? palabras
    : null;
}

/**
 * true si el mensaje es un «sí» claro a la propuesta pendiente y nada
 * más (puede nombrar a su cliente). Cualquier duda, cambio o petición
 * nueva da false: entonces no se ejecuta nada. Con lo que dijo el
 * cliente, contado, solo vale si lo demás es una orden suya (octava
 * ronda): «dice que sí, confírmalo» sí; «dice que sí» o «dice que sí,
 * vale», no. Detrás de lo contado, «confirma» o «cancela» sueltos siguen
 * contando lo que hizo el cliente («Carlos dice que sí y confirma»): no
 * valen (R6B-1).
 */
export function esSoloUnSiNegocio(
  texto: string,
  p: PropuestaParaConsentimiento,
): boolean {
  const limpio = textoDelSi(texto);
  if (limpio === null) return false;
  const contado = sinLoQueDijoElCliente(limpio, p);
  if (contado !== null) {
    const resto = contado.delante
      ? sinLasQueTambienCuentaOtro(contado.resto)
      : contado.resto;
    const palabras = palabrasDelSi(resto, p);
    return !!palabras && esUnaOrden(palabras);
  }
  return palabrasDelSi(limpio, p) !== null;
}

/** diceSiOSuVerbo, de un «sí» claro en el panel (esSoloUnSiNegocio). */
export function diceSiOSuVerboNegocio(
  texto: string,
  p: PropuestaParaConsentimiento,
): boolean {
  const limpio = textoDelSi(texto);
  const palabras = limpio === null ? null : palabrasDelSi(limpio, p);
  return (
    !palabras || diceSiOSuVerbo(palabras.join(' '), COMO_EN_LA_APP[p.tipo])
  );
}
