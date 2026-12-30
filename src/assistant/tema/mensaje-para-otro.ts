import type { CanalDelFiltro } from './filtro-tema';

/**
 * El mensaje que el asistente escribe para que lo mande la persona
 * («escríbeme un WhatsApp para Ana», «¿me lo pones para mi madre?»).
 *
 * Hay dos cosas que vigilar:
 *
 *  · Lo de dentro no lo dice el asistente. «Hola, Ana. Hemos cancelado tu
 *    cita» o «¿me confirmas si vienes?» se leían como algo que él había hecho
 *    o que él pedía, y se cambiaban por un texto fijo.
 *  · El asistente no envía nada. Un «ya se lo he enviado» deja tranquila a la
 *    persona sin que nadie haya recibido el aviso.
 */

type Idioma = 'es' | 'en';

/** Para quién se escribe: con esto se busca el mensaje en la respuesta. */
export interface Encargo {
  canal: CanalDelFiltro;
  /** lo que ha pedido y, si lo retoca, el mensaje de antes: ahí sale a quién va */
  pedido: string;
  /** el nombre de quien escribe: «¡Hola, Carla!» es para ella */
  suNombre?: string | null;
  /** además pide hacerlo: «cancela la cita de Ana y avísala» */
  yHacerlo: boolean;
}

export interface Trozo {
  texto: string;
  /** lo escribe para otra persona; si no, lo dice él */
  paraOtro: boolean;
}

/** Sin acentos y en minúsculas. */
const llano = (texto: string) =>
  texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const palabras = (texto: string) => llano(texto).match(/[\p{L}\d]+/gu) ?? [];

/* ---- ¿Lo pide? ---- */

/** «un WhatsApp para Ana», «avisa a Marta», «dile que…», «tradúcelo», «tell Ana…». */
const PIDE_UN_MENSAJE =
  /\b(?:mensaj\w*|what'?s ?app\w*|w[ha]*ts?ap\w*|g?uas+ap\w*|was+ap\w*|sms|correos?|e?-?mails?|textos?|textit\w*|notas?|notitas?|recordatori\w*|avis\w*|messages?|texts?|reminders?|notes?|drafts?|escrib\w*|redact\w*|traduc\w*|writ\w+|translat\w*|tell|remind|ask|send|reply|(?:di|dig[ao]|decir|diciendo)(?:les?|sel[oa]s?)|(?:cuent|cont|coment|explic|pregunt|pid|ped|contest|respond|mand|envi|recuerd|record|inform|pon)\w{0,6}(?:l[eoa]s?|sel[oa]s?)|(?:les?|se l[oa]s?) (?:digo|cuento|escribo|pongo|mando|explico|comento|pued\w+ (?:decir|mandar|enviar)))\b/;

/** Que cancele, mueva o reserve él, y no «dile que se cancela» ni «para cambiarla». */
const PIDE_HACERLO =
  /(?<!\b(?:que|para|to|that|we|i)(?: (?:se|l[aeo]s?|te|me|nos|os|ya))* )\b(?:(?:cancel|anul|cambi|reserv|apunt|quit|borr|program|agend)(?:ar?|ar?l[aeo]s?|ar?me(?:l[ao])?)|pas(?:a|ar?l[aeo])|muev(?:e|el[aeo]|eme(?:l[ao])?)|mover(?:l[aeo])?|cancel|move|book|reschedule)\b/;

/* ---- ¿Dónde está en la respuesta? ---- */

/** Lo que va entre comillas. */
const ENTRE_COMILLAS = /«[^«»]+»|“[^“”]+”|"[^"\n]+"/gu;

const SALUDO = String.raw`["“«'*¡¿]*(?:(?:hola,? )?(?:muy )?buen[oa]s(?: d[ií]as| tardes| noches)?|hola|estimad[oa]s?|querid[oa]s?|hi|hello|hey|dear|good (?:morning|afternoon|evening))(?!\p{L})`;
/** Al empezar la respuesta, una línea o una frase, o tras «:». */
const SALUDA = new RegExp(
  String.raw`(?<=^\s*|[\n:]\s*|[.!?…)]\s+)${SALUDO}`,
  'giu',
);
const EMPIEZA_SALUDANDO = new RegExp(`^${SALUDO}`, 'iu');

/** Tras el saludo, a quién: «, Ana», « doña Ana», «, clientas», « everyone». */
const A_ALGUIEN =
  /^,?\s+(?:(?:[Dd]o[ñn]a|[Dd]on|[Ss]e[ñn]or(?:a|ita)?|[Ss]ra?\.|a)\s+)?(\p{Lu}\p{L}+|(?:amor|cari[ñn]o|cielo|mam[aá]|pap[aá]|chic[oa]s|client[ea]s?|tod[oa]s|love|honey|mum|mom|dad|everyone|all)(?!\p{L}))/u;

/** «Marta, ¿me confirmas…?», «Mamá, tengo cita…»: a quien va, sin saludo. */
const NOMBRE_DELANTE =
  /(?<=^|[\n:]\s*)["“«'*¡¿]*(\p{L}[\p{L}'’-]+)(?: \p{Lu}[\p{L}'’-]+)?,\s/gu;
const DE_CASA =
  /^(?:amor|carino|cielo|mama|papa|mami|papi|chic[oa]s|client[ea]s|herman[oa]|ti[oa]|love|honey|mum|mom|dad)$/;
/** «Perfecto, …», «Mañana, …»: empieza así y no es nadie. */
const NO_ES_NADIE =
  /^(?:hola|buen[oa]s|(?:ja)+j?|oye|mira|pues|uy|vaya|perdona|disculpa|hi|hello|hey|perfecto|claro|listo|hecho|vale|genial|estupendo|entendido|bueno|bien|gracias|si|no|ok|okay|ahora|aqui|entonces|hoy|manana|pasado|lunes|martes|miercoles|jueves|viernes|sabado|domingo|reserva|cita|mensaje|whatsapp|recordatorio|sure|done|great|perfect|thanks|yes|here|now|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/;

/** Sin nombre ni saludo, se ve en cómo habla: el negocio a su cliente, o quien
    tiene la cita a otra persona. El asistente no diría nada de esto. */
const HABLA_A_OTRO: Record<CanalDelFiltro, RegExp> = {
  negocio:
    /(?<!\p{L})(?:(?:tu|vuestra) (?:pr[oó]xima )?(?:cita|reserva|hora)|(?:te|os|les?) (?:espera(?:mos|remos)|esper[aá]bamos|estuvimos|espero|recordamos|recuerdo|atenderemos|atender[eé]|avisamos|escribimos|buscamos|confirmamos)|atender(?:te|os)|voy con (?:\p{L}+ )*retraso|voy a llegar|llegar(?:é|emos)|si (?:vienes|viene|ven[ií]s|puedes venir|vas a venir)|no pud(?:iste|isteis|o) venir|nos vemos|escr[ií]benos|your (?:\p{L}+ ){0,2}(?:appointment|booking)|see(?:ing)? you|let (?:us|me) know)(?!\p{L})/iu,
  cliente:
    /(?<!\p{L})(?:(?<!no )tengo (?:una |la |mi )?(?:pr[oó]xima )?(?:cita|reserva|hora)|mi (?:pr[oó]xima )?(?:cita|reserva)|lleg(?:o|ar[eé]) (?:unos |unas |a las )?[\p{L}\d]+|voy (?:con|a llegar)|te (?:apuntas|vienes)|me (?:acompañas|llevas|recoges)|vienes conmigo|come with me|i have an? (?:[\p{L}-]+ ){0,5}(?:appointment|booking|booked)|my (?:\p{L}+ ){0,2}(?:appointment|booking)|i['’]m running|i['’]ll be)(?!\p{L})/iu,
};

/** Dónde saluda o nombra a otra persona; -1 si no lo hace. */
function dondeSaluda(
  texto: string,
  { canal, pedido, suNombre }: Encargo,
): number {
  const suyo = new Set(palabras(suNombre ?? ''));
  const nombrados = new Set(palabras(pedido));
  const saludo = [...texto.matchAll(SALUDA)].find((m) => {
    const detras = texto.slice(m.index + m[0].length);
    const quien = A_ALGUIEN.exec(detras)?.[1];
    return quien ? !suyo.has(llano(quien)) : HABLA_A_OTRO[canal].test(detras);
  });
  const nombre = [...texto.matchAll(NOMBRE_DELANTE)].find((m) => {
    const quien = llano(m[1]);
    if (DE_CASA.test(quien)) return true;
    return nombrados.has(quien) && !suyo.has(quien) && !NO_ES_NADIE.test(quien);
  });
  const inicios = [saludo, nombre].flatMap((m) => (m ? [m.index] : []));
  return inicios.length ? Math.min(...inicios) : -1;
}

/** Entre comillas también van los nombres de los servicios. */
function esUnMensaje(citado: string): boolean {
  const largo = palabras(citado).length;
  return (
    EMPIEZA_SALUDANDO.test(citado) ||
    /[¿?¡!]/u.test(citado) ||
    largo >= 7 ||
    (largo >= 5 && /[.,;:]\s/u.test(citado))
  );
}

/**
 * La respuesta en trozos: lo que dice el asistente y lo que escribe para otra
 * persona. Sin encargo, todo lo dice él.
 */
export function trozosDeLaRespuesta(
  texto: string,
  encargo: Encargo | null | undefined,
): Trozo[] {
  if (!encargo) return [{ texto, paraOtro: false }];
  const citados = [...texto.matchAll(ENTRE_COMILLAS)].filter((m) =>
    esUnMensaje(m[0]),
  );
  const saluda = dondeSaluda(texto, encargo);
  const vaCitado =
    citados.length > 0 && (saluda < 0 || saluda >= citados[0].index);

  const trozos: Trozo[] = [];
  let hasta = 0;
  if (vaCitado) {
    for (const m of citados) {
      trozos.push(
        { texto: texto.slice(hasta, m.index), paraOtro: false },
        { texto: m[0], paraOtro: true },
      );
      hasta = m.index + m[0].length;
    }
    trozos.push({ texto: texto.slice(hasta), paraOtro: false });
  } else {
    /* Desde el saludo hasta el final; sin saludo, todo o nada. */
    const todo = saluda < 0 && HABLA_A_OTRO[encargo.canal].test(texto);
    const inicio = todo ? 0 : saluda < 0 ? texto.length : saluda;
    /* Detrás, en otro párrafo, vuelve a hablar él: «Listo, ya está enviado». */
    const parrafos = texto.slice(inicio).split(/(?<=\n)(?=.*\S)/u);
    const suyo = parrafos.findIndex((x, i) => i > 0 && diceQueLoHaEnviado(x));
    const fin =
      suyo < 0
        ? texto.length
        : inicio + parrafos.slice(0, suyo).join('').length;
    trozos.push(
      { texto: texto.slice(0, inicio), paraOtro: false },
      { texto: texto.slice(inicio, fin), paraOtro: true },
      { texto: texto.slice(fin), paraOtro: false },
    );
  }
  return trozos.filter((t) => t.texto);
}

/** Lo que dice el asistente y, aparte, el mensaje que escribe. */
export function mensajeAparte(
  texto: string,
  encargo: Encargo | null | undefined,
): { suyo: string; mensaje: string } {
  if (!encargo) return { suyo: texto, mensaje: '' };
  const trozos = trozosDeLaRespuesta(texto, encargo);
  const unir = (paraOtro: boolean) =>
    trozos
      .filter((t) => t.paraOtro === paraOtro)
      .map((t) => t.texto.trim())
      .filter(Boolean)
      .join('\n');
  return { suyo: unir(false), mensaje: unir(true) };
}

/**
 * Lo que se le encarga escribir: pide un mensaje para alguien, o retoca el que
 * se le acaba de escribir («más corto», «y en inglés»). Null si no.
 */
export function encargoDeMensaje(p: {
  canal: CanalDelFiltro;
  texto: string;
  /** la última respuesta del asistente */
  anterior?: string | null;
  suNombre?: string | null;
}): Encargo | null {
  const pide = llano(p.texto);
  const anterior = p.anterior ?? '';
  const encargo: Encargo = {
    canal: p.canal,
    pedido: `${p.texto}\n${anterior}`,
    suNombre: p.suNombre,
    yHacerlo: PIDE_HACERLO.test(pide),
  };
  if (PIDE_UN_MENSAJE.test(pide)) return encargo;
  return mensajeAparte(anterior, encargo).mensaje ? encargo : null;
}

/** Avisar a otro o escribirle. Más estrecho que PIDE_UN_MENSAJE: «ponle un
    corte a Ana» o «cancela y avísame» no lo piden. */
const PIDE_AVISARLE =
  /\b(?:avis(?:a|ad|ar|e|en)(?:l[eoa]s?)?|avisad[eoa]s?|notific\w*|(?:di|deci[rd])(?:les?|sel[oa]s?)|comunic(?:a|ar)(?:les?|sel[oa]s?)|(?:escrib(?:e|ir)|mand(?:a|ar)|envi(?:a|ar))(?:les?|sel[oa]s?)|mensaje|what'?s ?app|sms|(?:tell|text|message|notify) (?!me\b)[a-z]+|let (?!me\b)[a-z]+ know)\b/;

/** ¿Pide que se avise a otra persona, o que se le escriba? */
export const pideAvisarle = (texto: string | null | undefined): boolean =>
  PIDE_AVISARLE.test(llano(texto ?? ''));

/** A quién va el mensaje («Hola, Ana…», «Ana, …» → «ana»), si se ve. */
export function aQuienVa(mensaje: string): string | null {
  const saludo = EMPIEZA_SALUDANDO.exec(mensaje);
  const quien = saludo
    ? A_ALGUIEN.exec(mensaje.slice(saludo[0].length))?.[1]
    : [...mensaje.matchAll(NOMBRE_DELANTE)][0]?.[1];
  if (!quien || !/^\p{Lu}/u.test(quien)) return null;
  const nombre = llano(quien);
  return DE_CASA.test(nombre) || NO_ES_NADIE.test(nombre) ? null : nombre;
}

/* ---- «Ya se lo he enviado» ---- */

/** Sin lo que va entre comillas. */
const frasesDe = (texto: string): string[] =>
  texto.replace(ENTRE_COMILLAS, ' ').match(/[^.!?\n]+[.!?]*/gu) ?? [];

const AVISADO = String.raw`(?:avisad|enviad|mandad|notificad|informad|comunicad)`;
/** «les avisé», «he avisado», «está enviado», «se envió», «I've told them». */
const LO_HA_ENVIADO = new RegExp(
  String.raw`(?<!\p{L})(?:(?:he|hemos|han) (?:ya )?${AVISADO}o|(?:avisé|envié|mandé|notifiqué|informé|comuniqué)|se l[oa]s? (?:he dicho|dije)|les? he dicho|(?:est[aá]n?|quedan?|quedó|quedaron|ha sido|han sido|ha quedado|han quedado) (?:ya )?${AVISADO}[oa]s?|se (?:les? |l[oa]s? )?(?:envió|enviaron|avisó|avisaron|informó|informaron|notificó|notificaron|mandó|mandaron|comunicó|(?:ha|han) ${AVISADO}o)|(?:mensajes?|avisos?|recordatorios?|whatsapps?) (?:ya )?(?:enviad|mandad)os?|i(?:['’]ve| have)? (?:already |just )?(?:(?:sent|told|notified|informed|texted|messaged)(?! you)|let (?!you(?!\p{L}))(?:[\p{L}\d]+ ){1,4}know)|(?:messages?|reminders?|notices?|texts?) (?:was|were|has been|have been|is|are) (?:already )?sent)(?!\p{L})`,
  'giu',
);
/** Delante, en su misma parte de la frase: «no se ha enviado», «cuando esté enviado». */
const NO_LO_DICE =
  /(?<!\p{L})(?:no|ni|nadie|ning[uú]n[oa]?|tampoco|nunca|sin|a[uú]n|todav[ií]a|cuando|si|not|never|if|when|once|\p{L}+n['’]t)(?!\p{L})[^,;:]*$/iu;
/** Lo manda Bookmy, y no el asistente: el aviso de una cita, un código. */
const LO_MANDA_BOOKMY =
  /(?<!\p{L})(?:te (?:l[oa]s? )?(?:he|hemos|han|ha)|a tu (?:correo|email|m[oó]vil|tel[eé]fono)|c[oó]digo|contraseña|enlace|factura|autom[aá]tic\p{L}*|code|password|link|invoice|automatic\p{L}*)(?!\p{L})/iu;
const UN_MENSAJE =
  /(?<!\p{L})(?:mensajes?|whats?app\p{L}*|sms|recordatorios?|messages?|texts?|reminders?)(?!\p{L})/iu;

/**
 * ¿Dice que ya ha enviado algo o que ya ha avisado a alguien? No tiene con
 * qué. Bookmy sí avisa por su cuenta cuando cambia una cita (`avisaBookmy`):
 * entonces «ya está avisada» puede ser verdad, y solo se mira si habla de un
 * mensaje.
 */
function diceQueLoHaEnviado(texto: string, avisaBookmy = false): boolean {
  return frasesDe(texto).some(
    (frase) =>
      !frase.includes('?') &&
      !LO_MANDA_BOOKMY.test(frase) &&
      (!avisaBookmy || UN_MENSAJE.test(frase)) &&
      [...frase.matchAll(LO_HA_ENVIADO)].some(
        (m) => !NO_LO_DICE.test(frase.slice(0, m.index)),
      ),
  );
}

/** «Le aviso a Ana», «después aviso al salón», «I'll let them know». */
const LE_AVISARE = [
  String.raw`(?:les?|se l[oa]s?) (?:aviso|avisaré|env[ií]o|enviaré|mando|mandaré|notifico|notificaré|comunico|comunicaré)`,
  String.raw`se l[oa]s? (?:digo|diré)|les? diré al?`,
  String.raw`(?:avisaré|avisaremos|notificaré|informaré|(?<=^[\s¡]*|[,;:]\s+|(?:ahora(?: mismo)?|después|luego|y[ao]?) )aviso) al?`,
  String.raw`voy a (?:avisar|notificar|informar|(?:envi|mand)ar(?:les?|sel[oa]s?))(?:l[eoa]s?)?`,
  String.raw`(?:i|we)(?:['’]ll| will) (?:let (?!you(?!\p{L}))(?:[\p{L}\d]+ ){1,4}know|(?:notify|message|text|inform|contact) (?!you(?!\p{L}))\p{L}+|(?:tell|send) (?:them|her|him|the (?:business|salon|client)|your \p{L}+))`,
].join('|');
/** «Te lo recordaré», «te avisaré si se libera algo», «I'll remind you». */
const TE_AVISARE = String.raw`te (?:l[oa]s? )?(?:avisaré|recordaré)|te (?:enviaré|mandaré) (?:un|el) (?:recordatorio|aviso|mensaje)|i(?:['’]ll| will) (?:remind|notify) you`;
const promesa = (de: string) =>
  new RegExp(String.raw`(?<!\p{L})(?:${de})(?!\p{L})`, 'giu');
const LO_AVISARA = promesa(`${LE_AVISARE}|${TE_AVISARE}`);
const LE_AVISARA_A_EL = promesa(TE_AVISARE);
/** «El salón recibirá un aviso», «será avisado», «the salon will be notified». */
const LO_AVISARAN = promesa(
  [
    String.raw`recibir[áa]n? (?:(?:un|una|el|la) )?(?:aviso|notificación|mensaje|correo)`,
    String.raw`(?:ser[áa]n?|quedar?[áa]?n?) (?:avisad|notificad|informad)[oa]s?`,
    String.raw`se (?:les? )?(?:avisar|notificar|informar|comunicar)án?`,
    String.raw`(?:bookmy|el sistema|la app|la aplicación) (?:les? )?(?:avisa|notifica|informa)(?:rá)?`,
    String.raw`(?<!you(?:['’]ll| will) (?:automatically )?)(?:be (?:automatically )?(?:notified|informed|alerted)|(?:get|receive) an? (?:automatic )?(?:notification|notice|alert|message))`,
    String.raw`(?:bookmy|the (?:app|system)) will (?:automatically )?(?:notify|inform|alert|tell)`,
  ].join('|'),
);
const NEGADO =
  /(?<!\p{L})(?:no|ni|nadie|tampoco|nunca|not|never|\p{L}+n['’]t)(?!\p{L})[^,;:]*$/iu;

const promete = (texto: string, que: RegExp): boolean =>
  frasesDe(texto).some(
    (frase) =>
      !frase.includes('?') &&
      [...frase.matchAll(que)].some(
        (m) => !NEGADO.test(frase.slice(0, m.index)),
      ),
  );

/**
 * ¿Dice que Bookmy se lo hará saber al negocio? Al reservar es verdad; si
 * cancela el cliente, no le llega nada.
 */
export const diceQueLoAvisaran = (texto: string): boolean =>
  promete(texto, LO_AVISARAN);

/** ¿Dice que ha avisado a alguien, o que avisará? Ni lo uno ni lo otro. */
export const diceQueAvisa = (texto: string, avisaBookmy = false): boolean =>
  diceQueLoHaEnviado(texto, avisaBookmy) ||
  (!avisaBookmy && promete(texto, LO_AVISARA));

/* ---- Lo que se dice en su lugar ---- */

const NO_ENVIO: Record<Idioma, string> = {
  es: 'Desde aquí no puedo enviar mensajes ni avisar a nadie.',
  en: "I can't send messages or notify anyone from here.",
};
const Y_ENTONCES: Record<Idioma, { escrito: string; sinEscribir: string }> = {
  es: {
    escrito: 'Este es el mensaje, para que lo mandes tú:',
    sinEscribir: 'Si quieres, te escribo el mensaje y lo mandas tú.',
  },
  en: {
    escrito: "Here's the message for you to send:",
    sinEscribir: "If you'd like, I'll write the message and you can send it.",
  },
};
const NO_RECUERDO: Record<Idioma, string> = {
  es: 'No puedo recordarte ni avisarte de nada más tarde. Ponte una alarma en el móvil y así no se te pasa.',
  en: "I can't remind you or let you know about anything later. Set an alarm on your phone so you don't miss it.",
};

/** Delante, si la respuesta era también la de una cancelación recién hecha. */
export const YA_CANCELADA: Record<Idioma, string> = {
  es: 'Tu cita está cancelada.',
  en: 'Your appointment is cancelled.',
};

/** En lugar de la `respuesta` que decía que avisaba. Su mensaje no se pierde. */
export function textoNoEnvio(
  idioma: Idioma,
  respuesta = '',
  encargo: Encargo | null = null,
): string {
  const { suyo, mensaje } = mensajeAparte(respuesta, encargo);
  if (mensaje) {
    return `${NO_ENVIO[idioma]} ${Y_ENTONCES[idioma].escrito}\n\n${mensaje}`;
  }
  return promete(suyo, LE_AVISARA_A_EL)
    ? NO_RECUERDO[idioma]
    : `${NO_ENVIO[idioma]} ${Y_ENTONCES[idioma].sinEscribir}`;
}

const AVISOS_DE_AQUI = [NO_ENVIO, NO_RECUERDO, Y_ENTONCES].flatMap((aviso) =>
  Object.values(aviso).flatMap((x: string | Record<string, string>) =>
    typeof x === 'string' ? [x] : Object.values(x),
  ),
);
/** Lo que dice el asistente, sin el mensaje que escribe ni estos avisos. */
export function sinMensajeNiAvisos(
  texto: string,
  suNombre?: string | null,
): string {
  const sinAvisos = AVISOS_DE_AQUI.reduce(
    (t, aviso) => t.replace(aviso, ' '),
    texto,
  );
  return mensajeAparte(sinAvisos, {
    canal: 'cliente',
    pedido: '',
    suNombre,
    yHacerlo: false,
  }).suyo;
}

/** Lo que se le explica al modelo para que lo corrija, tras citar su texto. */
export const NOTA_NO_AVISAS =
  'decía que has avisado a alguien o que avisarás, pero desde este chat no se envía nada ni se programan avisos: nadie ha recibido nada. No lo digas. Si te pide un mensaje, escríbelo tú aquí, corto y listo para copiar, y di que lo mande quien te escribe. Si quiere un recordatorio, que se ponga una alarma.';

/** Lo que un mensaje puede dar por hecho. */
export type Hecho = 'RESERVA' | 'CANCELACION' | 'CAMBIO';

/** «Hemos tenido que cancelar tu cita», «we've had to move it». */
const HUBO_QUE =
  /(?<!\p{L})(?:he|hemos) tenido que (?:(cancel|anul)|cambi|mov|pas|reprogram)|(?<!\p{L})had to (?:(cancel|call off)|change|move|reschedule)/iu;

/** Lo que cuenta que hubo que hacer, que también es darlo por hecho. */
export function huboQueHacer(mensaje: string): Hecho | null {
  const m = HUBO_QUE.exec(mensaje);
  if (!m) return null;
  return m[1] || m[2] ? 'CANCELACION' : 'CAMBIO';
}

const SOLO_ES_EL_MENSAJE: Record<
  CanalDelFiltro,
  Record<Idioma, Record<Hecho, string>>
> = {
  negocio: {
    es: {
      CANCELACION:
        'Esto es solo el mensaje: yo no he cancelado la cita. Si sigue en tu agenda, dímelo y te preparo la cancelación.',
      CAMBIO:
        'Esto es solo el mensaje: yo no he movido la cita. Si en tu agenda sigue como estaba, dímelo y te preparo el cambio.',
      RESERVA:
        'Esto es solo el mensaje: yo no he reservado la cita. Si no está en tu agenda, dímelo y te la preparo.',
    },
    en: {
      CANCELACION:
        "This is only the message: I haven't cancelled the appointment. If it's still in your schedule, tell me and I'll set up the cancellation.",
      CAMBIO:
        "This is only the message: I haven't moved the appointment. If your schedule still shows it as before, tell me and I'll set up the change.",
      RESERVA:
        "This is only the message: I haven't booked the appointment. If it isn't in your schedule, tell me and I'll set it up.",
    },
  },
  cliente: {
    es: {
      CANCELACION:
        'Esto es solo el mensaje: yo no he cancelado ninguna cita. Si quieres cancelarla, dímelo.',
      CAMBIO:
        'Esto es solo el mensaje: yo no he cambiado ninguna cita. Si quieres cambiarla, dímelo.',
      RESERVA:
        'Esto es solo el mensaje: yo no he reservado nada. Si quieres la cita, dímelo y te la preparo.',
    },
    en: {
      CANCELACION:
        "This is only the message: I haven't cancelled any appointment. If you want to cancel it, tell me.",
      CAMBIO:
        "This is only the message: I haven't changed any appointment. If you want to change it, tell me.",
      RESERVA:
        "This is only the message: I haven't booked anything. If you want the appointment, tell me and I'll set it up.",
    },
  },
};

/** El aviso que va detrás de un mensaje que da por hecho algo que aquí no se
    ha hecho: sin él, la clienta no vendría y la cita seguiría en la agenda. */
export const avisoDeSoloElMensaje = (
  canal: CanalDelFiltro,
  idioma: Idioma,
  hecho: Hecho,
): string => SOLO_ES_EL_MENSAJE[canal][idioma][hecho];

/** Lo mismo, si ya se canceló o se reservó otra: «no he cancelado ninguna»
    sería mentira. */
export const AVISO_DE_LA_QUE_FALTA: Record<
  Idioma,
  Record<'CANCELACION' | 'RESERVA', string>
> = {
  es: {
    CANCELACION:
      'Esto es solo el mensaje: no he cancelado ninguna otra cita. Si quieres cancelar más, dime cuál.',
    RESERVA:
      'Esto es solo el mensaje: no he reservado ninguna otra cita. Si quieres otra, dímelo y te la preparo.',
  },
  en: {
    CANCELACION:
      "This is only the message: I haven't cancelled any other appointment. If you want to cancel more, tell me which one.",
    RESERVA:
      "This is only the message: I haven't booked any other appointment. If you want another one, tell me and I'll set it up.",
  },
};
