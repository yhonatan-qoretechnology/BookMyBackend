/* ============================================================
   Qué dice cada frase junto a «¿La cancelo?»
   ------------------------------------------------------------
   Un «sí» escrito cancela una cita de verdad, sin que el modelo
   pueda preguntar. Para eso, la respuesta de antes solo puede decir
   cosas de aquí: que la cancelación está preparada o aún no está
   hecha, que el asistente no avisa a nadie, que puede escribir el
   mensaje, y UNA pregunta que cancela la cita.

   Son frases ENTERAS, no palabras sueltas: con listas de palabras
   (de las que valen o de las que no) siempre se podía formar una
   frase que quería decir otra cosa. Lo que falte aquí solo cuesta un
   «sí» de más, porque entonces va la pregunta fija con su tarjeta
   (daVueltasConElSi).

   Aquí llega cada parte en minúsculas, sin tildes ni signos, y con
   DATO donde iba el servicio, la sede o el profesional de la cita.
   Las horas y los días ya no están: los mira nombraAlgoMas.
============================================================ */

/** Donde iba un dato de la cita que se cancela. */
export const DATO = 'xdatox';

/** Lo que dice una parte de la respuesta. */
export type QueDice =
  /** cancela la cita, y lo nombra: «¿La cancelo?» */
  | 'pregunta'
  /** «¿Lo confirmas?»: solo se sabe qué por lo de justo antes */
  | 'pregunta suelta'
  /** la cancelación está preparada, o que la va a cancelar */
  | 'preparada'
  /** la cancelación aún no está hecha */
  | 'aun no'
  /** algo de la cita: con «¿La confirmas?» detrás podría ser quedársela */
  | 'de la cita'
  | 'no avisa'
  | 'lo escribe'
  | 'lo mandas'
  | 'sin mas';

/* Lo que une los datos: «de tu cita del … a las … en … con …». Ni «las», ni
   «y», ni «otra», ni «por»: «¿cancelo las de mañana?» son varias. */
const ENLACE = `(?:de|del|en|el|la|a|al|con|para|tu|esta|cita|reserva|dia|hora|${DATO}|(?:de|por) la (?:manana|tarde|noche|madrugada)|al mediodia|at|on|in|for|of|with|the|your|this|appointment|booking|reservation|(?:in|at) the (?:morning|afternoon|evening)|at night)`;
const UNE = `(?: ${ENLACE})*`;
/* «Confirmar la cancelación con Lucía» o «for Lucía» puede ser decírselo. */
const SUYO = `(?! (?:con|with)\\b| (?:a|para|for) ${DATO})${UNE}`;

const entera = (...formas: string[]) => new RegExp(`^(?:${formas.join('|')})$`);

const CLARO =
  '(?:(?:claro|vale|de acuerdo|perfecto|entendido|entonces|pues|bien|por favor|ok|okay|sure|alright|great|got it|so|please) )*';
const AL_FINAL =
  '(?: (?:por favor|ya|ahora|ahora mismo|definitivamente|por ti|de todas formas|de todos modos|please|now|for you|anyway))*';
const LA_CANCELACION =
  '(?:(?:la|tu|esta) (?:cancelacion|anulacion)|(?:the|your|this) cancell?ation)';

/** «¿Confirmas que la cancele?», «¿La cancelo?», «Shall I cancel it?». */
const PREGUNTA = entera(
  ...[
    '(?:me )?confirmas (?:que )?(?:(?:quieres|queres|deseas) que )?(?:la )?(?:cancele|anule)',
    '(?:me )?confirmas (?:que (?:quieres|queres|deseas) )?(?:cancelar|anular)(?:la)?',
    '(?:me )?confirmas (?:la|tu|esta) (?:cancelacion|anulacion)',
    '(?:me )?confirmas si (?:la )?(?:cancelo|anulo)',
    '(?:quieres|queres|deseas|te gustaria) (?:que )?(?:te )?(?:la )?(?:cancele|anule)',
    '(?:quieres|queres|deseas|te gustaria) (?:cancelar|anular)(?:la)?',
    '(?:quieres|queres|deseas) confirmar la (?:cancelacion|anulacion)',
    '(?:te )?(?:la )?(?:cancelo|anulo)',
    '(?:puedo |procedo a )(?:cancelar|anular)(?:la)?',
    '(?:procedo con|confirmo) la (?:cancelacion|anulacion)',
    '(?:estas )?segur[oa] (?:de )?que (?:quieres|queres|deseas) (?:cancelar|anular)(?:la)?',
    '(?:(?:do|can|could|would) you (?:please )?)?confirm (?:the|your|this) cancell?ation',
    '(?:(?:do|can|could|would) you (?:please )?)?confirm (?:that )?(?:(?:you (?:want|wish|would like)|youd like) to cancel|cancell?ing)(?: it)?',
    '(?:would you like|do you want|do you wish)(?: me)? to (?:cancel(?: it)?|(?:proceed|go ahead) with the cancell?ation|confirm the cancell?ation)',
    '(?:shall|should|can|may) i (?:now )?(?:cancel(?: it)?|(?:proceed|go ahead) with the cancell?ation|confirm the cancell?ation)',
    '(?:are you )?sure you want to cancel(?: it)?',
  ].map((forma) => `${CLARO}${forma}${SUYO}${AL_FINAL}`),
);
/** «¿La confirmas?», «Do you confirm?»: no dice qué. */
const PREGUNTA_SUELTA = entera(
  ...[
    '(?:me )?(?:lo |la )?confirmas',
    '(?:lo|la) confirmo',
    '(?:quieres|queres|deseas) (?:que (?:lo|la) confirme|confirmar(?:lo|la)?)',
    'do you confirm(?: it| this)?',
    '(?:shall|should) i confirm(?: it)?',
    'would you like (?:me )?to confirm(?: it)?',
    'do you want (?:me )?to confirm(?: it)?',
  ].map((forma) => `${CLARO}${forma}${AL_FINAL}`),
);

/** «He preparado la cancelación de tu cita…», «Puedo cancelarla», «Your cancellation is ready». */
const PREPARADA = entera(
  `(?:ya )?esta (?:preparada|lista) (?:la|tu) (?:cancelacion|anulacion)${UNE}(?: solo falta que la confirmes)?`,
  `(?:(?:quieres|queres|deseas|voy a|puedo|puedo ayudarte a) (?:cancelar|anular)(?:la)?|(?:la )?(?:cancelo|anulo)|puedo preparar la cancelacion)${UNE}`,
  `(?:(?:you want to|i can|i can help you|ill|i will|im going to) cancel(?: it)?|i can prepare the cancell?ation)${UNE}`,
  `(?:the|your|this) appointment${UNE} is (?:now )?(?:ready|prepared) (?:for cancell?ation|to (?:be )?cancel(?:l?ed)?)${UNE}`,
  `(?:ya )?(?:te )?(?:he|hemos|tengo) (?:ya )?(?:vuelto a )?(?:preparad[oa]|preparar|list[oa]) (?:la|tu) (?:cancelacion|anulacion)${UNE}`,
  `(?:ya )?(?:te )?(?:he|hemos) (?:ya )?preparado (?:para )?(?:cancelar|anular)(?:la)?${UNE}`,
  `(?:la|tu) (?:cancelacion|anulacion)${UNE} (?:ya )?(?:esta|queda) (?:preparada|lista)${UNE}(?: para (?:que la confirmes|confirmar(?:la|se)?))?`,
  `(?:la|tu) (?:cancelacion|anulacion)${UNE} (?:sigue|esta|queda) pendiente de (?:tu confirmacion|que (?:la |lo )?confirmes)`,
  `(?:ive|i have|weve|we have) (?:now )?prepared (?:the|your) cancell?ation${UNE}`,
  `(?:the|your) cancell?ation${UNE} (?:is|has been) (?:now )?(?:ready|prepared)${UNE}(?: (?:to (?:be )?confirm(?:ed)?|for (?:you to confirm|your confirmation)))?`,
  `(?:the|your) cancell?ation${UNE} is (?:pending|waiting for|awaiting) your confirmation`,
);
const HECHA =
  '(?:cancelad[oa]|anulad[oa]|hech[oa]|confirmad[oa]|completad[oa]|realizad[oa])';
const DONE = '(?:cancell?ed|confirmed|done|made|completed)';
/** «Aún no está hecha», «it won't be cancelled until you confirm». */
const AUN_NO = entera(
  `(?:(?:la|tu) (?:cancelacion|anulacion) )?(?:(?:aun|todavia) no (?:esta|se ha|ha sido) ${HECHA}|no (?:esta|se ha|ha sido) ${HECHA}(?: (?:aun|todavia))?)`,
  'no (?:se cancela(?:ra)?|(?:quedara|estara|sera) cancelada) hasta que (?:la |lo |me lo )?confirmes',
  `(?:(?:it|${LA_CANCELACION}) )?(?:isnt|is not|hasnt been|has not been)(?: yet)? ${DONE}(?: yet)?`,
  `(?:(?:lo siento|(?:im )?sorry) )?(?:(?:it|${LA_CANCELACION}) )?(?:hasnt|has not) gone through(?: yet)?`,
  '(?:it )?(?:wont|will not) be cancell?ed until you confirm(?: it)?',
);
/** Lo mismo, pero hablando de la cita. */
const DE_LA_CITA = entera(
  `(?:la|tu|esta) cita${UNE} (?:(?:aun|todavia) no (?:esta|se ha|ha sido) (?:cancelad[oa]|anulad[oa])|no (?:esta|se ha|ha sido) (?:cancelad[oa]|anulad[oa])(?: (?:aun|todavia))?)`,
  `(?:the|your|this) appointment${UNE} (?:isnt|is not|hasnt been|has not been)(?: yet)? cancell?ed(?: yet)?`,
  `(?:la|tu|esta) cita${UNE} (?:esta|queda) (?:preparada|lista) para (?:cancelar(?:la|se)?|su cancelacion)${UNE}`,
  `its ready${UNE}`,
  `(?:esta es la|esta es tu|aqui (?:tienes|esta) (?:la|tu)|(?:veo|he encontrado) (?:la|tu)|tienes una) cita(?: que (?:te he preparado para cancelar|se cancelaria|(?:voy|vas|vamos) a cancelar))?${UNE}`,
  `(?:la|tu)(?: proxima)? (?:cita|reserva)${UNE} es${UNE}`,
  `(?:this is|here is|heres|i found|i see|you have) (?:the|your|an) appointment(?: (?:ive prepared to cancel|that would be cancell?ed|to be cancell?ed))?${UNE}`,
  `(?:the|your)(?: next)? (?:${DATO} )*(?:appointment|booking)${UNE} is${UNE}`,
);

const AL_SALON = `(?:(?:al|con el|a tu|con tu) (?:salon|centro|local|negocio|equipo|estudio)|(?:a|con) la (?:peluqueria|barberia|clinica)|(?:a|con) ${DATO}|a nadie|a otras personas)`;
const AVISAR = `(?:(?:avisar|escribir|contactar|llamar|notificar)(?:l[eoa]s?)?|(?:enviar|mandar)(?:les?)? (?:(?:un|el|ningun) )?(?:mensajes?|avisos?)|(?:avisar|comunicar|decir|notificar)selo)`;
const DESDE_AQUI =
  '(?:directamente|desde (?:aqui|bookmy|la app|el chat|este chat)|por ti)';
const THE_SALON = `(?:the (?:salon|shop|venue|studio|business|team)|them|him|her|anyone|${DATO})`;
const NOTIFY = `(?:(?:notify|contact|message|text|tell|reach|call|email|let)(?: ${THE_SALON})?(?: know)?|send (?:(?:a|any) )?messages?(?: to ${THE_SALON})?)`;
const FROM_HERE =
  '(?:directly|for you|on your behalf|from (?:here|bookmy|chat|the chat|this chat|the app))';
/** «No puedo avisar al salón desde aquí». A quién iba, si es una persona, ya no está. */
const NO_AVISA = entera(
  `(?:(?:eso si|ten en cuenta que|recuerda que|lo siento|por ahora|de momento|desde aqui) )?(?:yo )?(?:no|tampoco) (?:les? )?(?:puedo|podre) (?:directamente )?${AVISAR}(?: ni ${AVISAR})*(?: ${AL_SALON})?(?: ni ${AVISAR})*(?: ${DESDE_AQUI})*`,
  `(?:(?:unfortunately|sorry|im sorry|please note(?: that)?|note that) )?(?:i (?:cant|cannot|can not|wont be able to|am unable to|am not able to)|im (?:unable|not able) to)(?: directly)?(?: (?:${NOTIFY}|know))?(?: (?:or|nor) ${NOTIFY})*(?: ${FROM_HERE})*`,
  /* «puedo redactarte el mensaje, pero no enviarlo» */
  '(?:no|not) (?:puedo )?(?:(?:enviar|mandar)l[oa]s?|send it)(?: por ti| for you)?',
  'i (?:cant|cannot|can not) send (?:it|them)(?: for you)?',
);

const SI_QUIERES =
  '(?:(?:si (?:lo )?(?:quieres|deseas)|tambien|luego|despues|cuando este cancelada|if you(?:d| would)? (?:like|want)|also|afterwards|once its cancell?ed) )*';
const PARA_QUE_LO_MANDES =
  '(?:para (?:que (?:se lo|les|le|lo) (?:envies|mandes|pases|reenvies)(?: tu(?: mism[oa])?)?|(?:enviar|mandar|contar|decir)selo|(?:enviar|mandar|avisar)(?:l[eoa]s?)?))';
const CUANDO_ACABEMOS =
  '(?:(?:cuando|una vez que|en cuanto) (?:confirmes|terminemos con) la cancelacion|(?:once|after) (?:its cancell?ed|you confirm(?: the cancell?ation)?))';
/** «Puedo redactarte un mensaje para que se lo envíes», «I can write a message for you to send». */
const LO_ESCRIBE = entera(
  `${SI_QUIERES}(?:si )?(?:(?:te )?(?:puedo|podria) (?:tambien )?(?:ayudarte a )?(?:redactar|escribir|preparar)(?:te|les?)?|te (?:redacto|escribo|preparo)|(?:redactar|escribir)te) (?:un|el) (?:mensaje|texto)(?: (?:breve|corto))?(?: (?:para el salon|para ${DATO}))?(?: (?:breve|corto))?(?: ${PARA_QUE_LO_MANDES})?(?: ${CUANDO_ACABEMOS})?`,
  `${SI_QUIERES}(?:i (?:can|could)|ill|id be happy to|im happy to) (?:also |still )?(?:help you (?:to )?)?(?:draft|write|prepare)(?: you)? (?:a|the) (?:(?:short|brief|quick) )?(?:message|text|note)(?: for ${THE_SALON})?(?: for you)?(?: to send(?: (?:it|them|him|her|to ${THE_SALON}))?)?(?: to ${THE_SALON})?(?: ${CUANDO_ACABEMOS})?`,
);
const DESDE_LA_APP =
  '(?:directamente|tu|tu mism[oa]|despues|luego|desde (?:la app|bookmy|el chat|el chat de la app))';
const FROM_THE_APP =
  '(?:directly|yourself|afterwards|(?:through|from|in|via) (?:the app|bookmy|the chat))';
/** «Puedes escribirles directamente», «tendrás que avisarles tú», «please contact them directly». */
const LO_MANDAS = entera(
  `${SI_QUIERES}(?:para (?:avisar(?:l[eoa]s?)?|contarselo) )?(?:(?:(?:si )?puedes (?:tambien )?|(?:tendras|tienes) que )(?:(?:escribir|avisar|llamar|contactar)(?:l[eoa]s?)?|(?:enviar|mandar)(?:les?)? (?:un|el) mensaje)|(?:escribe|avisa|llama|contacta)l[eoa]s?)(?: ${DESDE_LA_APP})*(?: ${AL_SALON})?(?: ${DESDE_LA_APP})*(?: para (?:avisar(?:l[eoa]s?)?|(?:contar|decir)selo))?`,
  `${SI_QUIERES}(?:you can (?:also |still )?|(?:youll|you will) (?:need|have) to |please )(?:(?:message|text|call|contact|notify|tell|write to|write)(?: ${THE_SALON})?|let ${THE_SALON} know|send(?: ${THE_SALON})? (?:a|the) (?:short )?message(?: to ${THE_SALON})?)(?: ${FROM_THE_APP})*`,
);

/** «Claro.», «Lo siento.», o solo los datos de la cita. */
const SIN_MAS = entera(
  '(?:claro|vale|de acuerdo|perfecto|entendido|muy bien|por supuesto|sin problema|lo siento|ok|okay|sure|of course|got it|no problem|understood|perfect|alright|great|(?:im )?sorry|please confirm)(?: (?:claro|vale|de acuerdo|perfecto|entendido|sin problema|sure|no problem))?',
  'si (?:luego |despues )?cambias de (?:idea|opinion) (?:siempre )?puedes (?:volver a reservar(?:la)?|reservar(?:la)? (?:otra vez|de nuevo))(?: cuando quieras)?',
  'if you change your mind(?: later)? you can (?:always )?(?:rebook|book (?:it )?again)(?: anytime| later)?',
  `${ENLACE}${UNE}`,
);

/** Las que hablan del mensaje: se miran con todo, también horas y días. */
export function queDiceDelMensaje(parte: string): QueDice | null {
  if (NO_AVISA.test(parte)) return 'no avisa';
  if (LO_ESCRIBE.test(parte)) return 'lo escribe';
  return LO_MANDAS.test(parte) ? 'lo mandas' : null;
}

/** Las que hablan de la cancelación, ya sin horas ni días. */
export function queDiceDeCancelar(
  parte: string,
  pregunta: boolean,
): QueDice | null {
  /* «Shall I go ahead and cancel it?» */
  const p = parte.replace(/\bgo ahead and (?=cancel)/, '');
  if (pregunta) {
    if (PREGUNTA.test(p)) return 'pregunta';
    return PREGUNTA_SUELTA.test(p) ? 'pregunta suelta' : null;
  }
  if (PREPARADA.test(p)) return 'preparada';
  if (AUN_NO.test(p)) return 'aun no';
  if (DE_LA_CITA.test(p)) return 'de la cita';
  return SIN_MAS.test(p) ? 'sin mas' : null;
}

/** Delante de «¿la confirmas?», solo esto. */
const NO_ESTORBA: ReadonlySet<QueDice | null> = new Set<QueDice | null>([
  'preparada',
  'aun no',
  'no avisa',
  'sin mas',
]);

/**
 * ¿Todo lo que dice la respuesta se reconoce, y pregunta una sola vez si se
 * cancela? «¿La confirmas?» no dice qué: vale si cuenta que la cancelación
 * está preparada y delante no hay nada más a lo que se pueda ir ese «sí», como
 * el mensaje que ofrece o la cita («Tu cita no está cancelada. ¿La confirmas?»
 * puede ser quedársela).
 */
export function soloPideCancelar(dicho: Array<QueDice | null>): boolean {
  if (dicho.includes(null)) return false;
  const preguntas = dicho.filter(
    (x) => x === 'pregunta' || x === 'pregunta suelta',
  );
  if (preguntas.length !== 1) return false;
  if (preguntas[0] === 'pregunta') return true;
  const antes = dicho.slice(0, dicho.indexOf('pregunta suelta'));
  return dicho.includes('preparada') && antes.every((x) => NO_ESTORBA.has(x));
}
