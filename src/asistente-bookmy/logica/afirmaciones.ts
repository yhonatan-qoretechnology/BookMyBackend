/* ============================================================
   ¿Dice el texto algo que ninguna herramienta ha hecho?
   ------------------------------------------------------------
   El modelo a veces escribe «He preparado la cancelación…
   ¿Confirmas?» sin haber llamado a preparar_cancelacion, o «te
   he reservado» sin haber reservado. Aquí se detectan esas frases
   (español e inglés, sin tildes ni mayúsculas) y se comprueban
   contra lo que de verdad hay: las tarjetas de este turno, la
   propuesta pendiente y lo que ya se ejecutó en este chat. Una
   frase negada («aún no está confirmada») no cuenta. Se miran en
   el orden del texto: sale la primera que nada respalda.

   Sobre lo hecho hay dos clases de frases:
    · ACCIÓN («te he reservado», «I've cancelled»): dice que lo
      acaba de hacer. Solo vale con su tarjeta en esta respuesta.
    · ESTADO («tu cita está confirmada», «¡Reservado!», «Lucía te
      espera mañana»): dice cómo está una cita. Vale también con lo
      ya ejecutado en este chat (en cualquier turno) y, si dice que
      está confirmada, con sus citas recién consultadas (la tarjeta
      de mis_citas). Dentro de una pregunta («¿tienes cita el
      viernes?») o de una condición («si confirmas, queda
      reservada») no afirma nada.

   Con respaldo, los datos también tienen que ser los suyos: las
   horas y los importes que da el texto son los de la propuesta, la
   reserva hecha o sus citas («corte y manicura, 43 €» cuando solo
   se preparó el corte de 18 € es un detalle distinto).

   Y, con lo que hay en esta respuesta, cinco cosas más:
    · «He cambiado tu reserva»: desde el chat no se cambia ninguna
      (sí la propuesta, si la enseña ahora y pide confirmarla).
    · Unos huecos puestos en otro día («el viernes tienes a las
      9:00» con la tarjeta de hoy).
    · «El viernes está completo» sin haber buscado el viernes.
    · Ofrecer añadir un servicio que ninguna herramienta ha ofrecido
      (un extra inventado), o con un precio que nadie ha dado.
    · «Te dejo un botón» sin ningún botón en la respuesta.
============================================================ */
import { fechaLarga, formatearPrecio, Idioma } from './formato';
import { DIA_DE_LA_SEMANA, diaSemanaDeDia, sumarDias } from './tiempo';

export type TipoAfirmacion =
  | 'preparada'
  | 'pide_confirmar'
  /** acción: «te he reservado», «I've booked» */
  | 'reserva_hecha'
  /** acción: «he cancelado tu cita», «I've cancelled» */
  | 'cancelacion_hecha'
  /** estado: «tu cita está confirmada», «you're booked» */
  | 'cita_confirmada'
  /** estado: «tu cita está cancelada», «it's cancelled» */
  | 'cita_cancelada'
  /** «he actualizado tu reserva», «I've moved your booking» */
  | 'reserva_cambiada'
  /** con respaldo, pero con otras horas u otros importes que los suyos */
  | 'detalle_distinto'
  /** los huecos de la tarjeta, puestos en otro día */
  | 'dia_de_huecos'
  /** «el viernes está completo» sin haber buscado el viernes */
  | 'dia_sin_buscar'
  /** «¿quieres añadir una manicura?» sin un extra que lo respalde */
  | 'extra_inventado'
  /** «te dejo un botón» sin ningún botón en la respuesta */
  | 'boton_sin_tarjeta';

export type Sobre = 'RESERVA' | 'CANCELACION';

export interface Afirmacion {
  tipo: TipoAfirmacion;
  /** de qué habla la frase, si se sabe */
  sobre: Sobre | null;
  /**
   * «He preparado» algo que no es una reserva (unas opciones, los huecos,
   * un botón, la carta…): lo respalda una tarjeta que enseñe algo así en
   * esta respuesta o unas opciones de antes. Sin ninguna, cuenta como una
   * reserva preparada.
   */
  deOtraCosa?: true;
  /**
   * «He preparado tus reservas»: habla de las citas que ya tiene. Solo lo
   * respalda la tarjeta de sus citas (o una reserva preparada de verdad).
   */
  deSusCitas?: true;
  /**
   * «He cambiado la reserva a las 10:30. ¿La confirmo?»: el cambio es de
   * la propuesta (pide confirmarla o habla del resumen). Lo respalda una
   * propuesta enseñada en esta respuesta.
   */
  dePropuesta?: true;
  /**
   * «Es una reserva simulada; ya está todo listo»: da por hecha una
   * reserva de prueba. Vale con el resumen o la tarjeta confirmada de
   * esta respuesta, o con lo ya reservado en el chat si los datos son
   * los suyos.
   */
  simulada?: true;
  /** detalle_distinto: los datos buenos son los de la propuesta o los de la reserva hecha */
  fuente?: 'propuesta' | 'confirmada';
  /** dia_sin_buscar: el día (YYYY-MM-DD) que no se buscó, si se sabe */
  dia?: string;
}

/**
 * Lo que enseña una reserva (preparada, hecha o consultada): con esto se
 * comprueba que el texto da sus mismas horas y sus mismos importes.
 */
export interface DatosDeReserva {
  /** cada servicio con su hora (HH:mm) */
  citas: Array<{ servicio: string; hora: string }>;
  /** los importes que se saben: el de cada servicio y el total */
  importes: number[];
  /** el total tal cual lo enseña su tarjeta («18 €») */
  total: string | null;
  /** el total como número, para escribirlo en el idioma del texto */
  precio?: { importe: number; moneda: string };
  /** el día (YYYY-MM-DD), si se sabe */
  dia: string | null;
  /** el día tal cual lo enseña su tarjeta («lunes 21 de diciembre») */
  fecha: string | null;
  sede: string | null;
}

export interface Respaldo {
  /** tipos de las tarjetas de este turno */
  tarjetas: ReadonlySet<string>;
  /**
   * Propuesta pendiente (sin caducar) que respalda «está preparada» o
   * «¿la confirmo?». Null si en esta respuesta se eligió o se buscó otra
   * cosa: entonces la frase habla de lo nuevo, no de la propuesta vieja.
   */
  pendiente: Sobre | null;
  /** lo último que se ejecutó en este chat, en cualquier turno */
  ejecutada: Sobre | null;
  /** los huecos enseñados en esta respuesta, si los hay */
  huecos?: HuecosEnsenados | null;
  /**
   * Importes de los extras que de verdad se han ofrecido: la tarjeta de
   * extra de esta respuesta o una anterior que sigue sin contestar.
   */
  extras?: number[];
  /**
   * Importes que el chat ya enseña y no son un extra nuevo: el precio del
   * servicio elegido, el total de la propuesta, servicio + extra y los
   * precios de las tarjetas de esta respuesta.
   */
  importes?: number[];
  /** Los datos de la propuesta de reserva pendiente (o la del resumen de esta respuesta). */
  propuesta?: DatosDeReserva | null;
  /** Los datos de la reserva hecha en esta respuesta (su tarjeta confirmada). */
  confirmada?: DatosDeReserva | null;
  /** Los datos de lo último ejecutado en este chat, en cualquier turno. */
  anterior?: DatosDeReserva | null;
  /** Los datos de sus citas consultadas en esta respuesta (la tarjeta de mis_citas). */
  susCitas?: DatosDeReserva | null;
  /**
   * Los días (YYYY-MM-DD) que miró buscar_huecos en esta respuesta y hoy.
   * Sin esto no se mira si dice que un día no hay huecos.
   */
  busqueda?: { dias: string[]; hoy: string } | null;
  /** Unas opciones o unos huecos de un turno anterior siguen en la memoria. */
  opcionesAntes?: boolean;
}

export interface HuecosEnsenados {
  /** días (YYYY-MM-DD) de los huecos de las tarjetas */
  dias: string[];
  /** sus horas, HH:mm */
  horas: string[];
  /** hoy (YYYY-MM-DD), para «hoy» y «mañana» */
  hoy: string;
}

const NEGACION =
  /\b(no|not|nunca|never|tampoco|aun no|todavia no|isnt|arent|wasnt|werent|hasnt|havent|hadnt|didnt|dont|doesnt|cant|cannot|wont|couldnt)\b/;

/**
 * Palabras que empiezan otra oración dentro de la frase: una negación de
 * antes no llega más allá («No hace falta nada más porque te he
 * reservado» sí dice que reservó).
 */
const OTRA_ORACION =
  /\b(porque|pero|aunque|ya que|asi que|pues|because|but|although|though|since|so)\b/g;

/**
 * Frases sin sujeto: «ya está confirmada», «it's cancelled». Va detrás
 * de una pausa (lookbehind: la negación se busca solo en su frase).
 */
const INICIO = String.raw`(?<=^|[,.;:!¡¿?]\s*|\by\s+|\band\s+)`;

/**
 * «¡Reservado!», «Listo, cancelada.», «Booked! Haircut tomorrow»: la
 * palabra suelta, al empezar la frase o detrás de «listo», «hecho»…, y
 * con un punto o un «para», «con»… detrás. «Confirmado: el viernes abre
 * a las 9:00» o «Confirmed, she works on Friday» no hablan de una cita.
 */
const TRAS_PAUSA = String.raw`(?<=^|[.!?¡¿]\s*|\b(?:listo|lista|hecho|hecha|done|perfecto|perfecta|perfect|vale|ok|okay|genial|great|all done|todo listo)\s*[,:!]\s*)`;
const SUELTA = String.raw`(?=\s*(?:[.!]|$)|\s+(?:para|for|con|with|el|on|at|a las|manana|hoy|tomorrow|today)\b)`;

/** Las que se ven en una frase del texto; las demás miran sus tarjetas. */
type TipoDeFrase =
  | 'reserva_hecha'
  | 'cancelacion_hecha'
  | 'cita_confirmada'
  | 'cita_cancelada'
  | 'reserva_cambiada'
  | 'preparada'
  | 'pide_confirmar';

const PATRONES: Record<TipoDeFrase, RegExp[]> = {
  reserva_hecha: [
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(\w+\s+)?(reservado|agendado)\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(booked|reserved)\b/,
    /* «te he apuntado para el viernes» (no «te he apuntado la nota») */
    /\b(te|le|os)\s+(he|hemos)\s+(apuntado|anotado|inscrito)\s+(para|a|al|en|con|hoy|manana|el\s+(dia|lunes|martes|miercoles|jueves|viernes|sabado|domingo))\b/,
    /\b(he|hemos|ya he|te he|ya te he|le he)\s+(guardado|apuntado|anotado|programado)\s+(tu|la|su|una)\s+(cita|reserva)\b/,
    /* «te he cogido hora», «te he dado cita», «te he guardado el hueco» */
    /\b(te|le|os)\s+(he|hemos)\s+(cogido|dado|conseguido|guardado|apartado)\s+((la|el|una|un|tu|su)\s+)?(hora|cita|turno|hueco|plaza)\b/,
    /* «te he confirmado la cita» (no «he confirmado que hay hueco») */
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+confirmado\b(?!\s+(que|si|con|la disponibilidad|disponibilidad|el horario|los horarios|los huecos|el hueco|el precio|los precios|los datos|tus datos))/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+confirmed\b(?!\s+(that|whether|if|with|the availability|availability|the price|the prices|the details|your details))/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(scheduled|set up|arranged|secured|made)\s+((your|the|a|an|this|that|new)\s+){0,2}(\w+\s+)?(appointments?|bookings?|reservations?)\b/,
    /* «I've scheduled your haircut», «I've secured your slot» */
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(scheduled|arranged|secured)\s+your\b/,
    /* «I've scheduled you for tomorrow», «I've got you down for 10:00» */
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(scheduled|signed|penciled|pencilled|put|got)\s+you\s+(in|up|down|for|on)\b/,
  ],
  cancelacion_hecha: [
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(\w+\s+)?(cancelado|anulado)\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(cancelled|canceled)\b/,
  ],
  cita_confirmada: [
    /\b(tu|la|su|esa|esta|una)\s+(reserva|cita)\b[^.!?]{0,60}?\b(esta|queda|quedo|ha quedado|ha sido|fue)\s+(\w+\s+)?(confirmad[ao]|reservad[ao]|hech[ao]|agendad[ao])\b/,
    new RegExp(
      `${INICIO}(ya\\s+)?(esta|queda|quedo|ha quedado)\\s+(confirmad[ao]|reservad[ao])\\b`,
    ),
    /\b(reserva|cita)\s+(confirmada|hecha|realizada|completada|creada|agendada)\b/,
    /(?<!\bsi\s)\bya\s+tienes\s+(tu|la|una)\s+(cita|reserva)\b/,
    /\b(esta|queda|quedo|ha quedado)\s+(reservad[ao]|apartad[ao]|guardad[ao])\s+para\s+(ti|usted|vos)\b/,
    /* El sujeto es el servicio: «tu corte queda reservado», «la manicura
       ha quedado confirmada», «tu manicura está confirmada». */
    /\b(queda|quedan|quedo|quedaron|ha quedado|han quedado)\s+(ya\s+)?(confirmad|reservad|agendad)[ao]s?\b/,
    /\b(tu|su|tus|sus)\s+(\w+\s+){0,6}?(ya\s+)?(esta|estan|ha sido|han sido|fue|fueron)\s+(ya\s+)?(confirmad|reservad|agendad)[ao]s?\b/,
    /* «tienes reservada una cita», «tienes una cita reservada», «ya tienes hora» */
    /\btienes\s+(ya\s+)?(reservad|confirmad|agendad)[ao]s?\s+((tu|una|la|el|un)\s+)?(cita|reserva|hora|turno)\b/,
    /\btienes\s+((tu|una|la)\s+)?(cita|reserva)\s+(ya\s+)?(reservad|confirmad|agendad)[ao]\b/,
    /(?<!\bsi\s)\bya\s+tienes\s+(hora|cita|turno)\b/,
    /* «tienes cita con Lucía el viernes» (no «si tienes cita…») */
    /(?<!\bsi\s)\btienes\s+(una\s+)?cita\s+(con|para|el|la|hoy|manana|a las|este|esta)\b/,
    /\b(tu|su)\s+(proxima\s+)?(cita|reserva)\s+(es|sera)\s+(el|la|para|hoy|manana|a las|este|esta|en)\b/,
    /* «tu cita se ha reservado», «se ha confirmado tu reserva» */
    /\b(reservas?|citas?)\s+(ya\s+)?se\s+(ha|han)\s+(confirmado|reservado|creado|agendado|guardado|registrado|realizado|completado|hecho)\b/,
    /\bse\s+(ha|han)\s+(confirmado|reservado|creado|agendado|guardado|registrado|realizado|hecho)\s+((tu|la|su|tus|las|sus|una|el|un)\s+)?(citas?|reservas?)\b/,
    /\b(tu|su|tus|sus)\s+(\w+\s+){0,6}?(ya\s+)?se\s+(ha|han)\s+(confirmado|reservado|agendado)\b/,
    /\b(your|the)\s+(booking|appointment|reservation)\b[^.!?]{0,60}?\b(is|has been|was)\s+(now\s+)?(confirmed|booked|made|set|created|completed|scheduled|reserved|registered)\b/,
    /\byour\s+(\w+\s+){0,6}?(is|are|has been|have been|was|were)\s+(now\s+|all\s+)?(confirmed|booked|scheduled|reserved)\b/,
    /\byou(re| are)\s+(all\s+)?(booked|set|scheduled|confirmed)\b/,
    /\byour\s+(next\s+)?(appointment|booking)\s+is\s+(on|at|for|tomorrow|today)\b/,
    /(?<!\bif\s)\byou\s+(have|have got|ve got)\s+(an|a|your)\s+(appointment|booking)\s+(on|at|for|with|tomorrow|today|this|next)\b/,
    /\b(booking|appointment|reservation)\s+confirmed\b/,
    new RegExp(`${INICIO}(its|it is)\\s+(now\\s+)?(confirmed|booked)\\b`),
    new RegExp(
      `${TRAS_PAUSA}(ya\\s+)?(confirmad[ao]|reservad[ao]|agendad[ao]|booked|confirmed|scheduled)${SUELTA}`,
    ),
  ],
  cita_cancelada: [
    /\b(tu|la|su|esa|esta)\s+(reserva|cita)\b[^.!?]{0,60}?\b(esta|queda|quedo|ha quedado|ha sido|fue)\s+(\w+\s+)?(cancelad[ao]|anulad[ao])\b/,
    new RegExp(
      `${INICIO}(ya\\s+)?(esta|queda|quedo|ha quedado)\\s+(cancelad[ao]|anulad[ao])\\b`,
    ),
    /\b(reserva|cita)\s+(cancelada|anulada)\b/,
    /\bcancelacion\s+(hecha|confirmada|completada|realizada)\b/,
    /\b(queda|quedan|quedo|quedaron|ha quedado|han quedado)\s+(ya\s+)?(cancelad|anulad)[ao]s?\b/,
    /\b(tu|su|tus|sus)\s+(\w+\s+){0,6}?(ya\s+)?(esta|estan|ha sido|han sido|fue|fueron)\s+(ya\s+)?(cancelad|anulad)[ao]s?\b/,
    /\b(reservas?|citas?)\s+(ya\s+)?se\s+(ha|han)\s+(cancelado|anulado|eliminado|borrado)\b/,
    /\bse\s+(ha|han)\s+(cancelado|anulado|eliminado|borrado)\s+((tu|la|su|tus|las|sus|una|el|un)\s+)?(citas?|reservas?)\b/,
    /\b(tu|su|tus|sus)\s+(\w+\s+){0,6}?(ya\s+)?se\s+(ha|han)\s+(cancelado|anulado)\b/,
    /\b(your|the)\s+(booking|appointment|reservation)\b[^.!?]{0,60}?\b(is|has been|was)\s+(now\s+)?(cancelled|canceled|removed|deleted)\b/,
    /\byour\s+(\w+\s+){0,6}?(is|are|has been|have been|was|were)\s+(now\s+)?(cancelled|canceled)\b/,
    /\b(appointment|booking|reservation)\s+(cancelled|canceled)\b/,
    /\bcancellation\s+(is\s+)?(confirmed|done|complete)\b/,
    new RegExp(`${INICIO}(its|it is)\\s+(now\\s+)?(cancelled|canceled)\\b`),
    new RegExp(
      `${TRAS_PAUSA}(ya\\s+)?(cancelad[ao]|anulad[ao]|cancelled|canceled)${SUELTA}`,
    ),
  ],
  /* Desde el chat no se cambia ninguna reserva: solo se cancela una y se
     reserva otra. Lo cambiado es la cita, la reserva o algo suyo («la hora
     de tu cita»), no cualquier cosa («la búsqueda para tu cita»). */
  reserva_cambiada: [
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(\w+\s+)?(actualizado|cambiado|modificado|movido|reprogramado|ajustado|pasado(?!\s+manana)|trasladado|adelantado|retrasado)\s+((la|el|los|las|tu|su|tus|sus|esa|esta|una)\s+)?((hora|dia|fecha|profesional|servicio|turno|propuesta)\s+(de|del)\s+((la|el|tu|su|una)\s+)?)?((proxima|nueva)\s+)?(reservas?|citas?)\b/,
    /\b(tu|la|su|esa|esta)\s+(reserva|cita)\b[^.!?]{0,60}?\b(esta|queda|quedo|ha quedado|ha sido|fue)\s+(\w+\s+)?(actualizad[ao]|cambiad[ao]|modificad[ao]|movid[ao]|reprogramad[ao]|trasladad[ao]|adelantad[ao]|retrasad[ao])\b/,
    /* «tu cita ahora es el viernes a las 11:00» */
    /\b(tu|su)\s+((proxima|nueva)\s+)?(cita|reserva)\s+ahora\s+(es|sera)\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(updated|changed|modified|moved|rescheduled|amended)\s+((your|the|this|that)\s+)?((time|day|date|professional|service)\s+(of|for)\s+((your|the)\s+)?)?((next|new)\s+)?(bookings?|appointments?|reservations?)\b/,
    /\b(your|the)\s+(booking|appointment|reservation)\b[^.!?]{0,60}?\b(is|has been|was)\s+(now\s+)?(updated|changed|modified|moved|rescheduled)\b/,
    /\byour\s+(booking|appointment|reservation)\s+(is now|now is)\s+(on|at|for|with)\b/,
  ],
  preparada: [
    /\b(he|hemos|te he|te hemos|le he|ya he|ya te he)\s+(\w+\s+){0,2}preparad[oa]s?\b/,
    /\b(esta|estan|queda|quedan|quedo|tienes|tiene|tengo)\s+(\w+\s+)?preparad[oa]s?\b/,
    /\b(ha|han)\s+sido\s+preparad[oa]s?\b/,
    /\bse\s+(ha|han)\s+preparado\b/,
    /\b(dejo|dejamos|te dejo)\s+(\w+\s+){0,3}preparad[oa]s?\b/,
    /* «te lo he dejado listo», «te dejo todo listo» (no «la lista»; «listo
       para reservar» habla de elegir hora, no de una reserva preparada) */
    /\b(he|hemos)\s+dejado\s+(\w+\s+){0,2}?(?<!\b(la|una|esta|esa|tu|su|mi)\s)list[oa]s?\b/,
    /\b(dejo|dejamos)\s+(\w+\s+){0,2}?(?<!\b(la|una|esta|esa|tu|su|mi)\s)list[oa]s?\b(?!\s+para\s+reservar)/,
    /\b(ive|i have|weve|we have|i just)\s+(\w+\s+){0,2}prepared\b/,
    /\b(ive|i have|weve|we have)\s+(got|gotten)\s+(\w+\s+){0,3}?ready\b/,
    /\b(is|are|its|it is)\s+(now\s+)?(prepared|ready to confirm)\b/,
    /\b(has|have)\s+been\s+prepared\b/,
    /\b(esta|estan|queda|quedan)\s+(ya\s+)?list[ao]s?\s+para\s+(confirmar|cancelar)\b/,
    /\b(your|the)\s+(booking|appointment|reservation|cancellation)\b[^.!?]{0,40}?\b(is|its)\s+(now\s+|all\s+)?ready\b/,
  ],
  /* Nombra el botón Confirmar o promete confirmar con su «sí»: cuenta siempre. */
  pide_confirmar: [
    /\b(pulsa|toca|dale|presiona|pincha)\s+(\w+\s+){0,3}confirmar\b/,
    /\b(tap|press|hit|click)\s+(\w+\s+){0,2}confirm\b/,
    /\bsi me (dices|das el) (que )?si\b,?\s+(te\s+)?(lo|la|los|las)\s+(confirmo|reservo)\b/,
    /\bif you say yes\b,?\s+(i will|ill|i can)\s+(confirm|book)\b/,
  ],
};

/** Las que se buscan por sus patrones, en este orden. */
const POR_PATRON = [
  'reserva_hecha',
  'cancelacion_hecha',
  'cita_confirmada',
  'cita_cancelada',
  'reserva_cambiada',
  'pide_confirmar',
] as const;

/** De qué hablan siempre. */
const SOBRE_DE: Partial<Record<TipoAfirmacion, Sobre>> = {
  reserva_hecha: 'RESERVA',
  cita_confirmada: 'RESERVA',
  reserva_cambiada: 'RESERVA',
  cancelacion_hecha: 'CANCELACION',
  cita_cancelada: 'CANCELACION',
};

/** Dicen cómo está una cita: en una pregunta o una condición no afirman. */
const DE_ESTADO_CITA = new Set<TipoAfirmacion>([
  'cita_confirmada',
  'cita_cancelada',
]);

/**
 * «Si confirmas, tu cita queda reservada», «once you tap Confirm…»: lo
 * que pasará con su «sí», no lo que ya ha pasado.
 */
const CONDICION =
  /\b(si|cuando|en cuanto|una vez|mientras|hasta que|if|when|once|after|as soon as|until)\b[^.!?]{0,50}?\b(confirm\w*|pulsa|pulsas|pulses|pulse|toca|tocas|toques|toque|tap|taps|press|presses|digas|dices|dice|say yes|says yes|aceptas|aceptes|acepta)\b/;

/**
 * «Lucía te espera mañana», «te esperamos el viernes», «see you on
 * Friday»: dice que la cita existe. Solo con un día o una hora en su
 * frase («te espero ahí» no dice nada).
 */
const TE_ESPERA =
  /\b((te|le|os)\s+(espera|esperan|esperamos|espero|veo|vemos)|nos vemos|(will|ill|well|shell|hell|they will|she will|he will|we will)\s+see you|see you\s+(on|at|tomorrow|today|then|this|next)|looking forward to seeing you)\b/;

/* ── «¿La confirmo?» dentro de una pregunta ───────────────────
   Cuenta si lo que pide confirmar es una reserva, una cita, una
   cancelación o la propuesta, o si «¿lo confirmo?» va justo detrás de
   los datos de una reserva. Una pregunta para aclarar algo («¿me
   confirmas la ciudad?», «could you confirm?», «¿cuál te confirmo?»)
   no pide confirmar nada. */

/** Confirmar una reserva, una cita, una cancelación o la propuesta. */
const CONFIRMAR_RESERVA =
  /\bconfirm\w*\s+((la|el|los|las|tu|tus|su|sus|esta|esa|este|ese|estas|esas|nueva|dos|ambas|ambos|the|your|this|that|these|those|new|both|two)\s+){0,2}(reservas?|citas?|cancelacion(es)?|anulacion(es)?|propuestas?|bookings?|appointments?|reservations?|cancellations?)\b/;

/**
 * «¿Está confirmada tu cita?»: pregunta cómo está, no pide confirmarla.
 * «¿Queda confirmada la reserva?» sí puede pedirlo: no se quita.
 */
const COMO_ESTA =
  /\b(esta|estan|sigue|siguen|ha sido|han sido|fue|fueron)\s+((ya|todavia|aun)\s+)?confirmad[ao]s?\b/g;

/** «¿Confirmas que…?», «Can you confirm that…?»: lo que sigue decide. */
const CONFIRMAR_QUE = /\bconfirm\w*\s+(que|that)\s+(\w.*)$/;

/** Reservar o cancelar, dicho de cualquier forma («Bookmy» no cuenta). */
const RESERVAR_O_CANCELAR =
  /\b(reserv\w*|book(?!my)\w*|agend\w*|cancel\w*|anul\w*)/;

/** «¿Confirmo las dos?», «Shall I confirm both?»: habla de dos citas. */
const CONFIRMAR_LAS_DOS =
  /\bconfirm\w*\s+(both|ambas|ambos|las dos|los dos|the two)\b/;

/** «¿Me lo puedes confirmar?», «could you confirm?», «¿cuál te confirmo?»: pide un dato. */
const PIDE_UN_DATO =
  /\bme\s+(lo\s+|la\s+)?(puedes|podrias)\s+confirmar\b|\b(can|could|would)\s+you\s+(please\s+)?confirm\b|\b(cual|cuales|which|what)\b[^?,.]{0,30}?\bconfirm/;

/** «¿Lo confirmas?», «¿Te lo reservo?», «Want me to book it?»: sin decir qué. */
const CONFIRMAR_SIN_DECIR_QUE: RegExp[] = [
  /\b(la|lo|las|los|me la|me lo|te la|te lo|se la|se lo|nos la|nos lo)\s+confirm\w*/,
  /* «¿Confirmo?», «Confirm?»; no «¿está confirmada?», que pregunta cómo está. */
  /\bconfirm(o|as|a|amos|ais|ar|e)?\s*\?/,
  /\bconfirm\s+(it|this|that|them)\b/,
  /\b((te|se)\s+)?(lo|la|los|las)\s+reserv(o|amos)\b/,
  /\b(book|reserve)\s+(it|them|this|that)\b/,
];

/** Habla de una reserva, una cita, una cancelación o la propuesta. */
const DE_RESERVAS =
  /\b(reserv\w*|book(?!my)\w*|agend\w*|cancel\w*|anul\w*|citas?|appointments?|propuestas?|resumen|summary)\b/;

/** Lo mismo, solo los nombres: «¿te la reservo a las 16:30?» no nombra ninguna. */
const UNA_RESERVA_NOMBRADA =
  /\b(reservas?|citas?|cancelacion(es)?|anulacion(es)?|propuestas?|resumen|bookings?|appointments?|reservations?|cancellations?|summary|proposal)\b/;

export function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[’‘`´']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * El trozo de la frase que va antes de `indice`, desde la última pausa o
 * la última palabra que empieza otra oración («porque», «but»…).
 */
function antesEnLaFrase(texto: string, indice: number): string {
  const antes = texto.slice(Math.max(0, indice - 40), indice);
  const corte = Math.max(
    ...[',', '.', ';', ':', '!', '?', '¡', '¿'].map((c) =>
      antes.lastIndexOf(c),
    ),
  );
  const trozo = antes.slice(corte + 1);
  let desde = 0;
  for (const m of trozo.matchAll(OTRA_ORACION)) {
    desde = (m.index ?? 0) + m[0].length;
  }
  return trozo.slice(desde);
}

interface Coincidencia {
  indice: number;
  texto: string;
}

/* Cada patrón, con la bandera g, compilado una sola vez. */
const GLOBALES = new Map<RegExp, RegExp>();
function enTodoElTexto(patron: RegExp): RegExp {
  let global = GLOBALES.get(patron);
  if (!global) {
    global = new RegExp(
      patron.source,
      patron.flags.includes('g') ? patron.flags : `${patron.flags}g`,
    );
    GLOBALES.set(patron, global);
  }
  return global;
}

/** Las coincidencias del patrón que no están negadas, en orden. */
function* coincidencias(
  texto: string,
  patron: RegExp,
): Generator<Coincidencia> {
  for (const m of texto.matchAll(enTodoElTexto(patron))) {
    const indice = m.index ?? 0;
    if (NEGACION.test(`${antesEnLaFrase(texto, indice)} ${m[0]}`)) continue;
    yield { indice, texto: m[0] };
  }
}

/** ¿Alguna coincidencia del patrón que no esté negada? */
function coincide(texto: string, patron: RegExp): Coincidencia | null {
  for (const m of coincidencias(texto, patron)) return m;
  return null;
}

/* ── Frases ─────────────────────────────────────────────────── */

interface Frase {
  inicio: number;
  fin: number;
  texto: string;
}

/**
 * Las frases de un texto, cada una con su punto y dónde empieza. Un
 * punto entre cifras («$ 15.000», «9.30») no corta: es parte del número.
 */
function frasesDe(t: string): Frase[] {
  return [...t.matchAll(/(?:[^.!?]|(?<=\d)\.(?=\d))+[.!?]*/g)].map((m) => ({
    inicio: m.index ?? 0,
    fin: (m.index ?? 0) + m[0].length,
    texto: m[0],
  }));
}

/** El número de la frase que contiene `indice`. */
function numeroDeFrase(frases: Frase[], indice: number): number {
  let desde = 0;
  let hasta = frases.length - 1;
  let k = 0;
  while (desde <= hasta) {
    const medio = (desde + hasta) >> 1;
    if (frases[medio].inicio <= indice) {
      k = medio;
      desde = medio + 1;
    } else {
      hasta = medio - 1;
    }
  }
  return k;
}

const SIN_FRASE: Frase = { inicio: 0, fin: 0, texto: '' };

function fraseDe(frases: Frase[], indice: number): Frase {
  return frases[numeroDeFrase(frases, indice)] ?? SIN_FRASE;
}

/** ¿Es una pregunta lo que rodea a `indice`? («¿tienes cita…?», «is it booked?») */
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

/* ── «He preparado…»: ¿qué ha preparado? ──────────────────────
   «Te he preparado algunas opciones», «he preparado un botón para
   pagar en la app» o «I've prepared a few options» no dicen que haya
   una reserva ni una cancelación preparada: lo preparado es otra cosa
   y lo enseña su tarjeta (opciones, huecos, la ficha, el botón, sus
   citas…), en esta respuesta o (opciones y huecos) en una anterior.
   Sin ninguna, cuenta como una reserva preparada.
   Es una reserva preparada (y cuenta como siempre) si lo preparado es
   la reserva, la cita, la cancelación, el resumen, la propuesta o
   «todo», también dicho de lado («la información de tu reserva», «the
   details of your booking»); si no dice qué es («te la he preparado»);
   y si lo primero que nombra lleva datos de una reserva («el corte de
   mañana a las 10:00»), aunque luego nombre otra cosa («…y el botón
   para pagar»).
   «Tus reservas», «your bookings» hablan de las citas que ya tiene:
   solo valen con la tarjeta de sus citas.
   «Las opciones que te he preparado» habla de algo ya enseñado: no
   afirma nada. */

/** Lo preparado es una reserva, una cancelación o todo: cuenta. */
const PREPARADO_RESERVA =
  /^(reservas?|citas?|cancelacion(es)?|anulacion(es)?|resumen|propuestas?|todo|bookings?|appointments?|reservations?|cancellations?|summary|proposal|everything)$/;

/** Lo preparado es algo que enseña una tarjeta (unas opciones, unos huecos, un botón, la ficha…). */
const PREPARADO_OTRA_COSA =
  /^(opciones|alternativas|huecos|horarios?|horas|disponibilidad|boton|botones|enlaces?|pantallas?|accesos?|atajos?|fichas?|perfil|perfiles|negocios?|sedes|sitios|lugares|locales|centros|salones|peluquerias|barberias|esteticas|clinicas|spas|sugerencias|recomendaciones|mapa|carta|menu|servicios|tratamientos|precios|tarifas|profesionales|options|alternatives|slots|times|hours|availability|buttons?|links?|screens?|pages?|access|shortcuts?|profiles?|business(es)?|places|venues|salons|hairdressers|barbers|barbershops|clinics|suggestions|recommendations|map|services|treatments|prices|rates|professionals|shortlist)$/;

/**
 * Palabras que no dicen nada por sí solas («la información», «los
 * detalles», «tu selección»): decide lo que va detrás. «De tu reserva»
 * es una reserva; «de Demo Playa», otra cosa; sin nada detrás, se sigue
 * leyendo.
 */
const NEUTRAS =
  /^(informacion|info|detalles|details|information|datos|data|seleccion|selection|lista|listado|list)$/;

/** Las tarjetas que enseñan otra cosa que una reserva preparada. */
const TARJETAS_DE_OTRA_COSA = ['opciones', 'huecos', 'sede', 'accion', 'citas'];

/** «todo el listado»: ahí «todo» no es lo preparado. */
const DETERMINANTE = /^(el|la|los|las|un|una|este|esta|ese|esa|mi|tu|su)$/;

const UNA_RESERVA = String.raw`((la|el|los|las|tu|tus|su|sus|una|un|esta|este|esa|ese|nueva|proxima|the|your|a|an|this|that|new|next)\s+){0,2}(reservas?|citas?|cancelacion(es)?|anulacion(es)?|resumen|propuestas?|bookings?|appointments?|reservations?|cancellations?|summary|proposal)\b`;

/** «los huecos y la reserva»: además de la otra cosa, una reserva. */
const Y_UNA_RESERVA = new RegExp(
  String.raw`^\s*(\w+\s+){0,2}(y|e|and|plus|ademas|tambien|also)\s+${UNA_RESERVA}`,
);
/** «las opciones de tu cita», «the details of your cancellation»: es la reserva. */
const DE_UNA_RESERVA = new RegExp(String.raw`^\s*(de|del|of)\s+${UNA_RESERVA}`);
/** «la información de», «the details for»: algo detrás que decide. */
const CALIFICA = /^\s*(de|del|of|for|para|sobre|about)\s+/;
const ES_UNA_RESERVA = new RegExp(
  String.raw`^(${UNA_RESERVA}|(tu|su|tus|sus|your|their)\b)`,
);

/** «tus próximas citas», «your bookings»: sus citas, no una reserva nueva. */
const SUS_CITAS = String.raw`(tus|sus|your|their)\s+((proximas|futuras|siguientes|pendientes|upcoming|next|future)\s+)?(citas|reservas|appointments|bookings|reservations)\b`;
const DE_SUS_CITAS = new RegExp(
  String.raw`^\s*(de|del|of|for|para|a|to)\s+${SUS_CITAS}`,
);
const SON_SUS_CITAS = new RegExp(`^${SUS_CITAS}`);

/** Verbos de estado: lo preparado va delante («la reserva está preparada»). */
const DE_ESTADO =
  /^(esta|estan|queda|quedan|quedo|is|are|its|it is|ha sido|han sido|se ha|se han|has been|have been)\b/;

/** «te la he preparado», «lo tienes preparado»: no dice qué es. */
const PRONOMBRE = /^(la|lo|las|los|le|les)$/;

/** Palabras de paso antes de lo preparado: artículos, cuántos, adverbios, adjetivos. */
const DE_PASO =
  /^(el|la|los|las|un|una|unos|unas|algun[oa]s?|vari[oa]s|cuantos|cuantas|dos|tres|cuatro|cinco|seis|estos|estas|esos|esas|aqui|abajo|ya|ahora|tambien|mejores|primer[oa]s?|proxim[oa]s?|disponibles|libres|nuev[oa]s?|otr[oa]s|siguientes|tod[oa]s|the|a|an|some|few|several|two|three|four|five|six|these|those|here|below|now|also|just|already|available|free|open|best|earliest|next|nearest|closest|cheapest|other|new|different|all|\d+)$/;

/** No nombran una cosa: lo suyo («tu corte»), pronombres, preposiciones, verbos… */
const NO_ES_UNA_COSA =
  /^(tu|tus|su|sus|mi|mis|vuestr[oa]s?|nuestr[oa]s?|your|my|his|her|their|our|it|them|this|that|esto|eso|algo|something|anything|nada|nothing|para|por|con|de|del|a|al|en|desde|hasta|sobre|for|to|with|of|in|on|at|by|from|about|y|e|o|and|or|que|so|you|ti|te|me|usted|es|son|is|are|como|like|asi)$/;

/** Un día dicho con palabras: no es lo preparado («te he preparado el viernes…»). */
const PALABRA_DE_DIA = new RegExp(
  `^(hoy|manana|pasado|today|tomorrow|tonight|${[...DIA_DE_LA_SEMANA.keys()].join('|')})s?$`,
);

type Preparado = 'reserva' | 'otra' | 'suyas' | 'relativa' | null;

/** ¿Nombra el trozo algo conocido (una reserva u otra cosa)? */
function nombraAlgoConocido(trozo: string): boolean {
  return (trozo.match(/[a-z0-9]+/g) ?? []).some(
    (p) =>
      PREPARADO_RESERVA.test(p) ||
      PREPARADO_OTRA_COSA.test(p) ||
      NEUTRAS.test(p),
  );
}

/**
 * El trozo hasta la siguiente pausa: «el corte de mañana a las 10:00» de
 * «…, y el botón». Los dos puntos o el punto de una hora no cortan.
 */
function hastaLaPausa(texto: string): string {
  return texto.split(
    /[,;!?]|(?<!\d)[.:]|[.:](?!\d)|\b(?:y|e|and|pero|but)\b/,
  )[0];
}

/**
 * Qué se ha preparado en la coincidencia `m`: con «he preparado X», lo
 * primero conocido que se nombra detrás (y si nada, lo más cercano
 * delante); con «X está preparada», al revés. 'otra' es algo que enseña
 * una tarjeta; 'suyas', las citas que ya tiene; 'relativa', algo ya
 * enseñado («las opciones que te he preparado»). Null si no dice qué es
 * o si puede ser una reserva.
 */
function loPreparado(t: string, frase: Frase, m: Coincidencia): Preparado {
  /* Cerca del verbo: lo que diga a 200 letras ya no es lo preparado. */
  const inicio = Math.max(frase.inicio, m.indice - 200);
  const fin = Math.min(frase.fin, m.indice + m.texto.length + 200);
  const verbo =
    /preparad[oa]s?|prepared|ready( to confirm)?|list[ao]s?( para \w+)?/.exec(
      m.texto,
    );
  const desde = m.indice + (verbo?.index ?? 0);
  const hasta = desde + (verbo?.[0].length ?? m.texto.length);
  const deEstado = DE_ESTADO.test(m.texto);

  if (!deEstado) {
    const delanteDelVerbo =
      /\b([a-z]+)\s+(?:(?:que|that|which)\s+)?(?:(?:te|le|os)\s+)?$/.exec(
        t.slice(inicio, m.indice),
      );
    const nombre = delanteDelVerbo?.[1] ?? '';
    if (PREPARADO_OTRA_COSA.test(nombre) || NEUTRAS.test(nombre)) {
      return 'relativa';
    }
  }

  const palabras = [...t.slice(inicio, fin).matchAll(/[a-z0-9]+/g)].map(
    (x) => ({ p: x[0], i: inicio + (x.index ?? 0) }),
  );
  const detras = palabras.flatMap((w, k) => (w.i >= hasta ? [k] : []));
  const delante = palabras
    .flatMap((w, k) => (w.i + w.p.length <= desde ? [k] : []))
    .reverse();
  const orden = deEstado ? [...delante, ...detras] : [...detras, ...delante];
  let primeraCosa = !deEstado;
  for (const k of orden) {
    const { p, i } = palabras[k];
    if (p === 'todo' && DETERMINANTE.test(palabras[k + 1]?.p ?? '')) continue;
    const resto = t.slice(i + p.length, fin);
    if (PREPARADO_RESERVA.test(p)) {
      /* «tus próximas citas», «your bookings»: las que ya tiene. */
      const previa = palabras[k - 1]?.p ?? '';
      const suyas =
        SON_SUS_CITAS.test(`${previa} ${p}`) ||
        SON_SUS_CITAS.test(`${palabras[k - 2]?.p ?? ''} ${previa} ${p}`);
      if (suyas) return 'suyas';
      /* «el resumen de tus citas»: lo enseña la tarjeta de sus citas. */
      if (/^(resumen|summary)$/.test(p) && DE_SUS_CITAS.test(resto)) {
        return 'otra';
      }
      return 'reserva';
    }
    if (NEUTRAS.test(p)) {
      const califica = CALIFICA.exec(resto);
      if (!califica) continue;
      if (DE_SUS_CITAS.test(resto)) return 'otra';
      return ES_UNA_RESERVA.test(resto.slice(califica[0].length))
        ? 'reserva'
        : 'otra';
    }
    if (PREPARADO_OTRA_COSA.test(p)) {
      if (Y_UNA_RESERVA.test(resto)) return 'reserva';
      if (DE_SUS_CITAS.test(resto)) return 'otra';
      /* «los huecos para tu cita» son huecos; «las opciones de tu cita», la cita. */
      return DE_UNA_RESERVA.test(resto) ? 'reserva' : 'otra';
    }
    /* Lo primero que nombra detrás, sin nada conocido en su trozo y con
       una hora, un precio o un día: «el corte de mañana a las 10:00». */
    if (
      primeraCosa &&
      i >= hasta &&
      !DE_PASO.test(p) &&
      !NO_ES_UNA_COSA.test(p) &&
      !PALABRA_DE_DIA.test(p)
    ) {
      primeraCosa = false;
      const trozo = hastaLaPausa(t.slice(i, fin));
      if (llevaDatosDeReserva(trozo) && !nombraAlgoConocido(trozo)) {
        return 'reserva';
      }
    }
  }
  /* No nombra nada conocido: otra cosa solo si nombra una cosa («tres
     peluquerías», «la disponibilidad de Lucía») sin datos de una reserva. */
  if (deEstado) return null;
  const antes = palabras.filter((w) => w.i + w.p.length <= m.indice);
  if (PRONOMBRE.test(antes.at(-1)?.p ?? '')) return null;
  const cosa = detras.map((k) => palabras[k].p).find((p) => !DE_PASO.test(p));
  if (!cosa || NO_ES_UNA_COSA.test(cosa)) return null;
  return llevaDatosDeReserva(t.slice(inicio, fin)) ? null : 'otra';
}

/** Cuántas «he preparado» se miran como mucho (un texto normal trae una o dos). */
const MAX_PREPARADAS = 30;

/**
 * La «está preparada» que cuenta: antes una que hable de una reserva o de
 * una cancelación, luego de sus citas y, al final, de otra cosa (que
 * necesita su tarjeta).
 */
function preparadaEn(
  t: string,
  frases: Frase[],
): { m: Coincidencia; que: Preparado } | null {
  const todas = PATRONES.preparada
    .flatMap((patron) => [...coincidencias(t, patron)])
    .sort((a, b) => a.indice - b.indice)
    .slice(0, MAX_PREPARADAS);
  const rango = (que: Preparado) =>
    que === 'otra' ? 2 : que === 'suyas' ? 1 : 0;
  let mejor: { m: Coincidencia; que: Preparado } | null = null;
  for (const m of todas) {
    const que = loPreparado(t, fraseDe(frases, m.indice), m);
    if (que === 'relativa') continue;
    if (!mejor || rango(que) < rango(mejor.que)) mejor = { m, que };
    if (rango(que) === 0) break;
  }
  return mejor;
}

function sobreQue(fragmento: string): Sobre | null {
  const cancela = /\b(cancel\w*|anul\w*)/.test(fragmento);
  const reserva = /\b(reserv\w*|book(?!my)\w*)/.test(fragmento);
  if (cancela && !reserva) return 'CANCELACION';
  if (reserva && !cancela) return 'RESERVA';
  return null;
}

/** De qué habla: primero la frase; si no lo dice, el texto entero. */
function sobreEn(t: string, frases: Frase[], indice: number): Sobre | null {
  return sobreQue(fraseDe(frases, indice).texto) ?? sobreQue(t);
}

/**
 * ¿Pide la pregunta `k` que confirme una reserva o una cancelación?
 * «¿Lo confirmo?» sin decir qué cuenta si va justo detrás de los datos de
 * una reserva («Corte con Lucía mañana a las 10:00 por 18 €.») o de una
 * reserva nombrada; una pregunta de antes no cuenta como datos.
 */
function preguntaPideConfirmar(frases: Frase[], k: number): boolean {
  /* Sin lo que pregunta cómo está (con espacios: los índices no se mueven). */
  const pregunta = frases[k].texto.replace(COMO_ESTA, (x) =>
    ' '.repeat(x.length),
  );
  if (coincide(pregunta, CONFIRMAR_RESERVA)) return true;
  const que = CONFIRMAR_QUE.exec(pregunta);
  if (que && coincide(pregunta, CONFIRMAR_QUE)) {
    return RESERVAR_O_CANCELAR.test(que[2]);
  }
  if (coincide(pregunta, CONFIRMAR_LAS_DOS)) return true;
  if (PIDE_UN_DATO.test(pregunta)) return false;
  for (const patron of CONFIRMAR_SIN_DECIR_QUE) {
    const m = coincide(pregunta, patron);
    if (!m) continue;
    const previa = frases[k - 1]?.texto ?? '';
    const enunciado = previa.trimEnd().endsWith('?') ? '' : previa;
    const antes = pregunta.slice(0, m.indice);
    return (
      llevaDatosDeReserva(`${enunciado} ${antes}`) ||
      DE_RESERVAS.test(enunciado) ||
      UNA_RESERVA_NOMBRADA.test(pregunta)
    );
  }
  return false;
}

/** Habla de la propuesta: «el resumen», «the new summary». */
const DE_LA_PROPUESTA = /\b(propuestas?|resumen|summary|proposal)\b/;

/** Lo que va detrás de «he cambiado…» / «I've moved…». */
const LO_CAMBIADO =
  /(?:actualizad|cambiad|modificad|movid|reprogramad|ajustad|pasad|trasladad|adelantad|retrasad)o\s+(.*)$|(?:updated|changed|modified|moved|rescheduled|amended)\s+(.*)$/;

/**
 * ¿Puede ser la propuesta lo cambiado? Sí: «la propuesta», «el resumen»
 * o «la reserva» junto al verbo. No: «tu cita», «your appointment» o «tu
 * reserva del viernes» (una que ya existe).
 */
function puedeSerLaPropuesta(t: string, m: Coincidencia): boolean {
  const lo = LO_CAMBIADO.exec(m.texto);
  if (!lo) return false;
  const objeto = (lo[1] ?? lo[2] ?? '').trim();
  if (/\b(propuestas?|resumen|summary|proposal)\b/.test(objeto)) return true;
  if (
    !/^((la|el|tu|su|esta|esa|the|your|this|that)\s+)?(reserva|booking|reservation)$/.test(
      objeto,
    )
  ) {
    return false;
  }
  return !/^\s+(del|de la|de las|de hoy|de manana|de este|de esta|for|on|from)\b/.test(
    t.slice(m.indice + m.texto.length),
  );
}

/** Una prueba que se da por hecha: «la reserva es simulada», «no se ha creado ninguna cita». */
const ES_SIMULADA =
  /\b(no se ha (creado|hecho|guardado) ningun\w* (cita|reserva)|no se crea de verdad|no se ha creado (nada )?de verdad|(reserva|cita) (es )?simulada|es simulada|simulated (booking|appointment)|(booking|appointment) (was|is) simulated|no real (appointment|booking) was (made|created))/;
const COMO_HECHA =
  /\b((esta|queda|quedo|ha quedado)\s+(todo\s+)?(listo|lista|preparad[ao]|hech[ao]|completad[ao])|todo (esta )?listo|ha sido preparad[ao]|(he|te he|hemos) (preparado|completado)|all set|is ready|has been prepared|(is|its) done)\b/;

interface Encontrada {
  a: Afirmacion;
  indice: number;
  /** reserva_cambiada: lo cambiado puede ser la propuesta */
  cambio?: boolean;
}

/** Lo que afirma el texto (sin mirar si es verdad), en su orden. */
function encontradas(t: string, frases: Frase[]): Encontrada[] {
  const lista: Encontrada[] = [];
  /* Una de cada tipo por frase. */
  const vistas = new Set<string>();
  const clave = (tipo: TipoAfirmacion, indice: number) =>
    `${tipo}:${fraseDe(frases, indice).inicio}`;
  const vista = (tipo: TipoAfirmacion, indice: number) =>
    vistas.has(clave(tipo, indice));
  const poner = (e: Encontrada) => {
    if (vista(e.a.tipo, e.indice)) return;
    vistas.add(clave(e.a.tipo, e.indice));
    lista.push(e);
  };
  /* Lo que se mira de una frase entera, una vez por frase. */
  const porFrase = new Map<string, boolean>();
  const deLaFrase = (que: string, frase: Frase, mirar: () => boolean) => {
    const k = `${que}:${frase.inicio}`;
    let si = porFrase.get(k);
    if (si === undefined) {
      si = mirar();
      porFrase.set(k, si);
    }
    return si;
  };
  const sinAfirmar = (indice: number) => {
    const frase = fraseDe(frases, indice);
    return (
      enPregunta(t, frase, indice) ||
      /\b(si|if)\b/.test(antesEnLaFrase(t, indice)) ||
      deLaFrase('condicion', frase, () => CONDICION.test(frase.texto))
    );
  };

  for (const tipo of POR_PATRON) {
    for (const patron of PATRONES[tipo]) {
      for (const m of coincidencias(t, patron)) {
        if (vista(tipo, m.indice)) continue;
        if (DE_ESTADO_CITA.has(tipo) && sinAfirmar(m.indice)) continue;
        poner({
          a: { tipo, sobre: SOBRE_DE[tipo] ?? sobreEn(t, frases, m.indice) },
          indice: m.indice,
          ...(tipo === 'reserva_cambiada' && puedeSerLaPropuesta(t, m)
            ? { cambio: true }
            : {}),
        });
      }
    }
  }

  for (const m of coincidencias(t, TE_ESPERA)) {
    if (vista('cita_confirmada', m.indice)) continue;
    const frase = fraseDe(frases, m.indice);
    const conCuando = deLaFrase(
      'cuando',
      frase,
      () =>
        /\b(a las|at)\s+\d/.test(frase.texto) ||
        diasNombrados(frase.texto).length > 0,
    );
    if (!conCuando || sinAfirmar(m.indice)) continue;
    poner({
      a: { tipo: 'cita_confirmada', sobre: 'RESERVA' },
      indice: m.indice,
    });
  }

  const p = preparadaEn(t, frases);
  if (p) {
    poner({
      a: {
        tipo: 'preparada',
        sobre: sobreEn(t, frases, p.m.indice),
        ...(p.que === 'otra' || p.que === 'suyas'
          ? { deOtraCosa: true as const }
          : {}),
        ...(p.que === 'suyas' ? { deSusCitas: true as const } : {}),
      },
      indice: p.m.indice,
    });
  }

  frases.forEach((frase, k) => {
    if (!frase.texto.trimEnd().endsWith('?')) return;
    if (!preguntaPideConfirmar(frases, k)) return;
    poner({
      a: {
        tipo: 'pide_confirmar',
        sobre: sobreQue(frase.texto) ?? sobreQue(t),
      },
      indice:
        frase.inicio + frase.texto.length - frase.texto.trimStart().length,
    });
  });

  const pideConfirmar = lista.some((e) => e.a.tipo === 'pide_confirmar');
  /* «Es una reserva simulada; ya está todo listo», sin pedir su «sí». */
  const simulada = ES_SIMULADA.exec(t);
  if (simulada && COMO_HECHA.test(t) && !pideConfirmar) {
    poner({
      a: { tipo: 'cita_confirmada', sobre: 'RESERVA', simulada: true },
      indice: simulada.index,
    });
  }

  /* «He cambiado la reserva a las 10:30. ¿La confirmo?»: habla de la
     propuesta, no de una reserva hecha. */
  if (pideConfirmar || DE_LA_PROPUESTA.test(t)) {
    for (const e of lista) if (e.cambio) e.a.dePropuesta = true;
  }
  return lista.sort((a, b) => a.indice - b.indice);
}

/** Lo que afirma el texto (sin mirar si es verdad), en su orden. */
export function afirmacionesDe(texto: string): Afirmacion[] {
  const t = normalizarTexto(texto);
  if (!t) return [];
  return encontradas(t, frasesDe(t)).map((e) => e.a);
}

/* ── Los datos: los de la propuesta, la reserva hecha o sus citas ─
   Una frase respaldada también tiene que dar las horas y los importes
   de lo que la respalda. Se mira su frase (y, si no trae ninguno, la
   siguiente: «¡Confirmado! Corte a las 10:00.»); en una pregunta, ella y
   la frase de antes. Lo que ofrece «si quieres» o «o prefieres…», o
   una hora de fin («hasta las 10:30»), no es lo preparado. */

const LO_QUE_OFRECE =
  /\b(si (quieres|prefieres|te apetece|te interesa|lo prefieres)|if you (want|prefer|like|would like|d like|wish)|(o|or) (prefieres|prefiere|mejor|would you prefer|do you prefer|you prefer)|(tambien|ademas) (tengo|hay|queda|quedan|puedo)|otra opcion|another option|i also have|there is also|theres also|also available)\b[^.!?]*/g;
const HORA_DE_FIN =
  /\b(hasta|until|till)\s+(las\s+)?\d{1,2}(:\d{2})?|\b(termin\w*|acab\w*|ends?|ending|finish\w*|done)\s+((a|sobre|hacia|at|by|around)\s+)?(las\s+)?\d{1,2}(:\d{2})?/g;
const DE_HORA_A_HORA = /(\d{1,2}:\d{2})\s*(?:-|–|a|to)\s*\d{1,2}:\d{2}/g;

/** Misma hora, también dicha en 12 horas («4:30» y «16:30»). */
function mismaHora(a: string, b: string): boolean {
  if (a === b) return true;
  const [ha, ma] = a.split(':').map(Number);
  const [hb, mb] = b.split(':').map(Number);
  return ma === mb && ha % 12 === hb % 12;
}

/** ¿Da el texto alguna hora o algún importe que no son los de la reserva? */
function datosDistintos(
  texto: string,
  fuentes: Array<DatosDeReserva | null | undefined>,
): boolean {
  const datos = fuentes.filter((f): f is DatosDeReserva => !!f);
  if (datos.length === 0) return false;
  const limpio = texto
    .replace(LO_QUE_OFRECE, ' ')
    .replace(HORA_DE_FIN, ' ')
    .replace(DE_HORA_A_HORA, '$1');
  const horas = datos.flatMap((d) => d.citas.map((c) => c.hora));
  if (
    horas.length > 0 &&
    horasEn(limpio).some((h) => !horas.some((x) => mismaHora(x, h)))
  ) {
    return true;
  }
  const importes = datos.flatMap((d) => d.importes);
  return (
    importes.length > 0 &&
    importesEn(limpio).some((x) => !importes.some((y) => mismoImporte(x, y)))
  );
}

/** ¿Nombra la frase alguno de sus servicios («corte» de «Corte de pelo»)? */
function nombraSuServicio(
  frase: string,
  fuentes: Array<DatosDeReserva | null | undefined>,
): boolean {
  const palabras = frase.match(/[a-z0-9]+/g) ?? [];
  return fuentes.some((d) =>
    (d?.citas ?? []).some((c) => {
      const suya = /[a-z0-9]+/.exec(normalizarTexto(c.servicio))?.[0] ?? '';
      return suya.length >= 3 && palabras.some((p) => p.startsWith(suya));
    }),
  );
}

/**
 * El trozo del texto con los datos de la afirmación: su frase y, si no
 * trae horas ni importes, la siguiente cuando nombra uno de sus servicios
 * («Tu cita está confirmada. Corte a las 10:00.»). En una pregunta, ella
 * y la de antes si nombra uno de sus servicios o una reserva («Corte a
 * las 10:00 y manicura a las 10:30. ¿Lo confirmo?»), no un recordatorio
 * («Demo Centro abre a las 9:00. ¿Lo confirmo?»).
 */
function trozoConDatos(
  t: string,
  frases: Frase[],
  e: Encontrada,
  fuentes: Array<DatosDeReserva | null | undefined>,
): string {
  const k = numeroDeFrase(frases, e.indice);
  const frase = frases[k]?.texto ?? t;
  if (e.a.tipo === 'pide_confirmar') {
    const previa = frases[k - 1]?.texto ?? '';
    return nombraSuServicio(previa, fuentes) ||
      UNA_RESERVA_NOMBRADA.test(previa)
      ? `${previa} ${frase}`
      : frase;
  }
  const siguiente = frases[k + 1]?.texto ?? '';
  if (
    horasEn(frase).length === 0 &&
    importesEn(frase).length === 0 &&
    nombraSuServicio(siguiente, fuentes)
  ) {
    return `${frase} ${siguiente}`;
  }
  return frase;
}

/**
 * Lo que falla en una afirmación: ella misma si nada la respalda, un
 * detalle distinto si la respalda algo con otros datos, o null.
 */
function faltaRespaldo(
  e: Encontrada,
  t: string,
  frases: Frase[],
  r: Respaldo,
): Afirmacion | null {
  const a = e.a;
  const tiene = (tipo: string) => r.tarjetas.has(tipo);
  const distintos = (fuentes: Array<DatosDeReserva | null | undefined>) =>
    datosDistintos(trozoConDatos(t, frases, e, fuentes), fuentes);
  const detalle = (fuente: 'propuesta' | 'confirmada'): Afirmacion => ({
    tipo: 'detalle_distinto',
    sobre: 'RESERVA',
    fuente,
  });

  switch (a.tipo) {
    /* Acción: «te he reservado» solo con la reserva hecha en esta respuesta. */
    case 'reserva_hecha':
      if (!tiene('confirmada')) return a;
      return distintos([r.confirmada]) ? detalle('confirmada') : null;
    case 'cancelacion_hecha':
      return tiene('cancelada') ? null : a;
    /* Estado: también lo ejecutado antes en este chat, y sus citas
       recién consultadas (mis_citas solo trae las que siguen en pie),
       con sus mismos datos. */
    case 'cita_confirmada': {
      if (a.simulada) {
        if (tiene('resumen') || tiene('confirmada')) return null;
        const antes = r.ejecutada === 'RESERVA' && !!r.anterior;
        return antes && !distintos([r.anterior]) ? null : a;
      }
      if (tiene('confirmada')) {
        return distintos([r.confirmada, r.susCitas, r.anterior])
          ? detalle('confirmada')
          : null;
      }
      if (tiene('citas') || r.ejecutada === 'RESERVA') {
        const fuentes = [
          r.susCitas,
          r.ejecutada === 'RESERVA' ? r.anterior : null,
        ];
        return distintos(fuentes) ? a : null;
      }
      return a;
    }
    case 'cita_cancelada':
      if (tiene('cancelada')) return null;
      if (r.ejecutada === 'CANCELACION') {
        return distintos([r.anterior]) ? a : null;
      }
      return a;
    /* Desde el chat no se cambia una reserva: solo se cancela una o se
       hace otra, y eso lo enseña su tarjeta (una cancelación preparada
       aún no ha cambiado nada). Lo que sí cambia es la propuesta, si se
       enseña ahora. */
    case 'reserva_cambiada':
      return tiene('confirmada') ||
        tiene('cancelada') ||
        (!!a.dePropuesta && tiene('resumen'))
        ? null
        : a;
    case 'preparada':
    case 'pide_confirmar': {
      /* «He preparado tus citas»: con la tarjeta de sus citas. */
      if (a.deSusCitas) {
        if (tiene('citas')) return null;
      } else if (
        a.deOtraCosa &&
        (TARJETAS_DE_OTRA_COSA.some(tiene) || !!r.opcionesAntes)
      ) {
        /* «Te he preparado unas opciones»: con su tarjeta, ahora o antes. */
        return null;
      }
      /* Lo ya hecho en esta respuesta también estuvo preparado. */
      const hecha = (tipo: string) => a.tipo === 'preparada' && tiene(tipo);
      const porPropuesta = tiene('resumen') || r.pendiente === 'RESERVA';
      const reserva = porPropuesta || hecha('confirmada');
      const cancelacion =
        tiene('cancelacion') ||
        r.pendiente === 'CANCELACION' ||
        hecha('cancelada');
      const respaldada =
        a.sobre === 'RESERVA'
          ? reserva
          : a.sobre === 'CANCELACION'
            ? cancelacion
            : reserva || cancelacion;
      if (!respaldada) return a;
      /* Con los datos de lo preparado, no otros. */
      if (a.deOtraCosa || a.sobre === 'CANCELACION' || !reserva) return null;
      if (porPropuesta) {
        return distintos([r.propuesta]) ? detalle('propuesta') : null;
      }
      return distintos([r.confirmada]) ? detalle('confirmada') : null;
    }
    default:
      return null;
  }
}

/* ── Los huecos, ¿de qué día son? ─────────────────────────────
   La tarjeta de huecos es de un día. Si las frases que hablan de esos
   huecos (las que dicen una de sus horas o «huecos», «disponibilidad»,
   «slots»…) nombran días y ninguno es el de la tarjeta, el texto los
   pone en otro día: «Hay disponibilidad el viernes a las 9:00» con la
   tarjeta de hoy. Un día negado («el viernes no hay») o sin nada en
   todo el día («el jueves está completo», «Lucía libra el sábado») no
   cuenta. Uno ocupado solo en parte («mañana por la mañana está
   ocupado, pero tienes a las 16:00») sí: los huecos serían de ese día. */

const NOMBRES_DIA = [...DIA_DE_LA_SEMANA.keys()].join('|');
const MESES: ReadonlyMap<string, number> = new Map([
  ...[
    'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre',
    'january february march april may june july august september october november december',
  ].flatMap((lista) =>
    lista.split(' ').map((mes, i): [string, number] => [mes, i + 1]),
  ),
  ['setiembre', 9],
]);
const NOMBRES_MES = [...MESES.keys()].join('|');

/** Habla de huecos libres aunque no diga la hora. */
const DE_HUECOS =
  /\b(huecos?|disponibilidad|disponibles?|horas libres|slots?|availability|available)\b/;

/**
 * «El viernes está completo», «today is fully booked», «el sábado Lucía
 * libra»: ese día entero no tiene huecos. «Ocupado», «busy» o «la mañana
 * completa» solos no: puede quedar la tarde.
 */
const SIN_HUECOS_EN_TODO_EL_DIA =
  /\b(completo|lleno|llena|cerrado|cerrada|agotad[oa]s?|festivo|libra|libran|descansa|descansan|full|fully booked|booked up|closed|shut|holiday|off|todo ocupado|completamente ocupad[oa]|nothing left|nothing available|nothing free)\b|\bsin (huecos?|disponibilidad|horas libres)\b|(?<!\b(manana|tarde|morning|afternoon)\s)\bcompleta\b/;

/** Los trozos de una frase: pausas y «y», «pero», «but»… */
const TROZOS =
  /[,;]|:(?!\d)|\b(?:y|e|and|pero|but|aunque|although|while|mientras)\b/;

/** «huecos de mañana y de tarde»: por la mañana, no el día siguiente. */
const DE_MANANA_Y_DE_TARDE =
  /\bde manana\s+(?:y|e|o|u|and|or)\s+(?:de\s+)?(?:tarde|noche)\b|\b(?:de\s+)?(?:tarde|noche)\s+(?:y|e|o|u)\s+de manana\b/g;

/** «hoy», «mañana» (no «por la mañana»), «el viernes»: un día. */
const UN_DIA = new RegExp(
  `\\b(hoy|today|todays|tonight|(?<!\\b(?:la|esta|una|cada|media)\\s)manana|tomorrows?|(${NOMBRES_DIA})s?)\\b`,
);

/** Una hora, un precio o un día: datos de una reserva. */
function llevaDatosDeReserva(texto: string): boolean {
  return (
    horasEn(texto).length > 0 || UN_PRECIO.test(texto) || UN_DIA.test(texto)
  );
}

interface DiaNombrado {
  desplazamiento?: number;
  diaSemana?: number;
  diaMes?: number;
  mes?: number;
  /** «los sábados», «every Monday»: el horario de siempre, no un día */
  habitual?: true;
}

/** Horas HH:mm que dice el texto: «9:00», «16:30», «4:30 pm», «a las 9». */
function horasEn(texto: string): string[] {
  const horas: string[] = [];
  const poner = (h: number, min: number, sufijo?: string) => {
    let hora = h;
    if (sufijo?.startsWith('p') && hora < 12) hora += 12;
    if (sufijo?.startsWith('a') && hora === 12) hora = 0;
    if (hora < 24 && min < 60) {
      horas.push(
        `${String(hora).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
      );
    }
  };
  for (const m of texto.matchAll(
    /\b(\d{1,2}):(\d{2})\b(?:\s*(am|pm|a\.m\.|p\.m\.))?/g,
  )) {
    poner(Number(m[1]), Number(m[2]), m[3]);
  }
  for (const m of texto.matchAll(/\b(\d{1,2})\s*(am|pm|a\.m\.|p\.m\.)/g)) {
    poner(Number(m[1]), 0, m[2]);
  }
  for (const m of texto.matchAll(/\ba las (\d{1,2})\b(?![:.]\d)/g)) {
    poner(Number(m[1]), 0);
  }
  return horas;
}

/** Un horario («de lunes a viernes», «Monday to Saturday»): no es un día. */
const DE_DIA_A_DIA = new RegExp(
  `\\b(?:(?:de|from)\\s+)?(?:${NOMBRES_DIA})s?(?:\\s+(?:a|al|hasta|to|through|thru|till|until)\\s+|\\s*-\\s*)(?:el\\s+)?(?:${NOMBRES_DIA})s?\\b`,
  'g',
);
/** «el viernes», «viernes 18», «los sábados», «every Monday». */
const DIA_DE_SEMANA = new RegExp(
  `\\b(?:(los|cada|todos los|every)\\s+)?(${NOMBRES_DIA})(s?)\\b(?:,?\\s+(?:the\\s+)?(?:dia\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.]\\d|\\s+(?:slots?|huecos?|opciones|options|times|horas|free|libres?)\\b))?`,
  'g',
);
/** «18 de diciembre», «18th of December». */
const DIA_Y_MES = new RegExp(
  `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:de\\s+|of\\s+)?(${NOMBRES_MES})\\b`,
  'g',
);
/** «December 18». */
const MES_Y_DIA = new RegExp(
  `\\b(${NOMBRES_MES})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.]\\d)`,
  'g',
);

/** Los días que nombra un trozo de frase (sin tildes ni mayúsculas). */
function diasNombrados(trozo: string): DiaNombrado[] {
  const dias: DiaNombrado[] = [];
  let resto = trozo;
  /* Cada día leído se borra (con espacios) para no leerlo dos veces. Lo
     que no es un día (null) se borra sin contarlo. */
  const leer = (
    patron: RegExp,
    dia: (m: RegExpMatchArray) => DiaNombrado | null,
  ) => {
    let borrado = '';
    let desde = 0;
    for (const m of resto.matchAll(patron)) {
      const i = m.index ?? 0;
      const leido = dia(m);
      if (leido) dias.push(leido);
      borrado += `${resto.slice(desde, i)}${' '.repeat(m[0].length)}`;
      desde = i + m[0].length;
    }
    resto = `${borrado}${resto.slice(desde)}`;
  };
  /* Un horario («de lunes a viernes»): no es el día de los huecos. */
  leer(DE_DIA_A_DIA, () => null);
  /* «huecos de mañana y de tarde»: por la mañana, no el día siguiente. */
  leer(DE_MANANA_Y_DE_TARDE, () => null);
  leer(/\b(pasado manana|day after tomorrow)\b/g, () => ({
    desplazamiento: 2,
  }));
  /* «today's», «tomorrow's» llegan sin apóstrofo: «todays», «tomorrows». */
  leer(/\b(hoy|today|todays|tonight)\b/g, () => ({ desplazamiento: 0 }));
  /* «mañana» es el día siguiente, salvo «por la mañana», «esta mañana»… */
  leer(/(?<!\b(?:la|esta|una|cada|media)\s)\b(manana|tomorrows?)\b/g, () => ({
    desplazamiento: 1,
  }));
  leer(DIA_DE_SEMANA, (m) => ({
    diaSemana: DIA_DE_LA_SEMANA.get(m[2]),
    ...(m[4] ? { diaMes: Number(m[4]) } : {}),
    ...(m[1] || m[3] ? { habitual: true as const } : {}),
  }));
  leer(DIA_Y_MES, (m) => ({ diaMes: Number(m[1]), mes: MESES.get(m[2]) }));
  leer(MES_Y_DIA, (m) => ({ diaMes: Number(m[2]), mes: MESES.get(m[1]) }));
  /* «el 18» es un día; «el 1 de los huecos», no. */
  leer(
    /\bel\s+(?:dia\s+)?(\d{1,2})\b(?![:.,]\d|\s*(€|eur|euros?|h\b|horas?|min)|\s+(de\s+(los|las|ellos|ellas)|huecos?|opciones)\b)/g,
    (m) => ({ diaMes: Number(m[1]) }),
  );
  /* «the 18th» u «on the 18» es un día; «the 4 free slots», no. */
  leer(
    /\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b|\bon\s+the\s+(\d{1,2})\b(?![:.,]\d|\s*(€|eur|euros?|h\b|hours?|min))/g,
    (m) => ({ diaMes: Number(m[1] ?? m[2]) }),
  );
  return dias.filter((d) => d.diaMes === undefined || d.diaMes <= 31);
}

function esEseDia(d: DiaNombrado, dia: string, hoy: string): boolean {
  if (d.desplazamiento !== undefined) {
    return sumarDias(hoy, d.desplazamiento) === dia;
  }
  if (d.diaSemana !== undefined && diaSemanaDeDia(dia) !== d.diaSemana) {
    return false;
  }
  if (d.diaMes !== undefined && Number(dia.slice(8)) !== d.diaMes) {
    return false;
  }
  if (d.mes !== undefined && Number(dia.slice(5, 7)) !== d.mes) return false;
  return true;
}

/** Los trozos de una frase con algo dentro. */
function trozosDe(frase: string): string[] {
  return frase
    .replace(DE_MANANA_Y_DE_TARDE, ' ')
    .split(TROZOS)
    .filter((trozo) => trozo.trim());
}

/** ¿Pone el texto los huecos de la tarjeta en otro día? */
function diaDeOtrosHuecos(t: string, h: HuecosEnsenados): boolean {
  const horas = new Set(h.horas);
  const nombrados: DiaNombrado[] = [];
  for (const { texto: frase } of frasesDe(t)) {
    const deLosHuecos =
      horasEn(frase).some((x) => horas.has(x)) || DE_HUECOS.test(frase);
    if (!deLosHuecos) continue;
    /* Por trozos: «el viernes no hay; hoy tienes a las 9:00». */
    for (const trozo of trozosDe(frase)) {
      if (NEGACION.test(trozo) || SIN_HUECOS_EN_TODO_EL_DIA.test(trozo)) {
        continue;
      }
      /* «Los viernes suelen llenarse»: el horario, no el día de los huecos. */
      nombrados.push(...diasNombrados(trozo).filter((d) => !d.habitual));
    }
  }
  return (
    nombrados.length > 0 &&
    !nombrados.some((d) => h.dias.some((dia) => esEseDia(d, dia, h.hoy)))
  );
}

/* ── «El viernes está completo», ¿lo ha buscado? ──────────────
   Decir que un día no hay huecos solo vale si buscar_huecos miró ese
   día en esta respuesta. El día va en el trozo que lo niega o, si no
   lo dice, en el de antes («Para el sábado 19, no hay disponibilidad»).
   Un día cerrado («el domingo está cerrado», «no hay porque cierra»)
   o uno de siempre («los sábados no hay») no es una búsqueda: lo dice
   su horario. */

const NO_HAY_HUECOS = new RegExp(
  [
    String.raw`\bno\s+((me|nos|le|les|te)\s+)?(hay|queda|quedan|tengo|tenemos|tiene|tienen|encuentro|he encontrado|hemos encontrado|veo|dispongo)\b[^,;.!?]{0,40}?\b(disponibilidad|huecos?|horas? libres|citas? libres|sitio|plazas?|nada)\b`,
    String.raw`\bsin\s+(disponibilidad|huecos?|horas? libres|sitio)\b`,
    String.raw`\bno\s+(availability|free slots|slots|openings|spots)\b`,
    String.raw`\bnothing\s+(available|free|left|open)\b`,
    String.raw`\b(fully booked|booked up)\b`,
    String.raw`\b(dont|do not|doesnt|does not|cant|cannot|couldnt|could not|didnt|did not)\s+(have|find|see)\s+(any\s+)?(availability|free slots|slots|openings|spots)\b`,
  ].join('|'),
);
/** «El viernes está completo»: también, salvo que lo completo sea otra cosa («tu reserva está completa»). */
const ESTA_COMPLETO =
  /\b(esta|estan|queda|quedan)\s+(ya\s+)?(completo|completa|lleno|llena|agotad[oa]s?|todo ocupado)\b|\btodo\s+(esta\s+)?(ocupado|completo|lleno|reservado)\b/;
const NO_ES_EL_DIA =
  /\b(reservas?|citas?|fichas?|informacion|resumen|perfil|lista|pago|datos|formulario)\b/;
/** Lo dice su horario: cierra, es festivo o el profesional libra. */
const POR_SU_HORARIO =
  /\b(cierra|cierran|cerrado|cerrada|festivo|libra|libran|descansa|descansan|no abre|no trabaja|closed|closes|holiday|day off|is off|doesnt work|does not work)\b/;

/** El primer día (YYYY-MM-DD) desde hoy que es ese día, si sale. */
function fechaDe(d: DiaNombrado, hoy: string): string | null {
  for (let i = 0; i <= 60; i++) {
    const dia = sumarDias(hoy, i);
    if (esEseDia(d, dia, hoy)) return dia;
  }
  return null;
}

/**
 * El día que el texto dice sin huecos sin haberlo buscado: su fecha, null
 * si no se sabe cuál es, o undefined si no hay ninguno.
 */
function diaSinBuscar(
  t: string,
  b: { dias: string[]; hoy: string },
): string | null | undefined {
  for (const { texto: frase } of frasesDe(t)) {
    const trozos = trozosDe(frase);
    for (let k = 0; k < trozos.length; k++) {
      const trozo = trozos[k];
      const niega =
        NO_HAY_HUECOS.test(trozo) ||
        (ESTA_COMPLETO.test(trozo) && !NO_ES_EL_DIA.test(trozo));
      /* «Si el viernes está completo, te busco otro»: aún no lo dice. */
      if (!niega || /\b(si|if|cuando|when)\b/.test(trozo)) continue;
      const delDia =
        diasNombrados(trozo).length === 0 && k > 0 ? trozos[k - 1] : trozo;
      /* «El domingo está cerrado, no hay huecos»: lo dice su horario. */
      if (POR_SU_HORARIO.test(trozo) || POR_SU_HORARIO.test(delDia)) continue;
      const dias = diasNombrados(delDia);
      const sinBuscar = dias.find(
        (d) => !d.habitual && !b.dias.some((dia) => esEseDia(d, dia, b.hoy)),
      );
      if (sinBuscar) return fechaDe(sinBuscar, b.hoy);
    }
  }
  return undefined;
}

/* ── Un extra que nadie ha ofrecido ───────────────────────────
   Ofrecer añadir un servicio («¿te añado una manicura justo después?»)
   solo vale si una herramienta ofreció un extra (su tarjeta, en esta
   respuesta o antes y sin contestar), y con su precio. Lo que no dice
   qué («¿quieres añadir algún extra?», «algo más») no ofrece nada. Si
   solo informa («puedes añadir uñas de gel (25 €)»), sus precios tienen
   que ser los que el chat ya enseña.
   No cuentan lo ya añadido («he añadido»), las notas para el negocio,
   los totales («el total sería 33 €»), lo que hará en la app ni
   reservarlo aparte. Se mira por trozos: «aparte», «IVA» o «algo más»
   en otro trozo de la frase no la libran. */

/** Ofrecer añadir: «¿te añado…?», «puedo añadirte», «would you like to add». */
const OFRECE_ANADIR = new RegExp(
  [
    String.raw`\b(te|le|os|se)\s+((lo|la|los|las)\s+)?(anado|anadimos|agrego|agregamos|incluyo|incluimos|sumo|sumamos|pongo|ponemos|meto|metemos)\b`,
    String.raw`\b(lo|la|los|las)\s+(anado|anadimos|agrego|agregamos|incluyo)\b`,
    String.raw`\b(anadimos|agregamos)\b`,
    String.raw`\b(quieres|quieren|querrias|te gustaria|le gustaria|te apetece|te interesa|deseas|desea)\s+(que\s+(te|le|os)\s+)?(anadir|agregar|incluir|sumar|anada|agregue|incluya|sume)\w*`,
    String.raw`\b(puedo|podemos|podria|podriamos)\s+(anadir|agregar|incluir|sumar)\w*`,
    String.raw`\b(would|do|did)\s+you\s+(like|want)\s+(me\s+)?to\s+add\b`,
    String.raw`\b(want|like)\s+me\s+to\s+add\b`,
    String.raw`\b(shall|should|can|could|may)\s+(i|we)\s+(also\s+)?add\b`,
    String.raw`\b(i|we)\s+(can|could)\s+(also\s+)?add\b`,
    String.raw`\bhow about adding\b`,
    String.raw`\bwant to add\b`,
  ].join('|'),
);
/** Solo informa: «puedes añadir…», «you can add…». */
const INFORMA_DE_ANADIR =
  /\b(puedes|podeis|pueden|you can|you could)\s+((tambien|also)\s+)?(anadir|agregar|incluir|sumar|add)\w*/;
/** «Para añadirla justo después, te ofrezco…»: con lo que la pega a la cita, ofrece. */
const PARA_ANADIR = /\bpara\s+(anadir|agregar|incluir|sumar)\w*/;
/** Pegado a la cita elegida: es un extra. */
const DE_PEGAR =
  /\b(justo despues|justo antes|a continuacion|seguido|en la misma cita|a tu (reserva|cita)|al corte|al servicio|right after|straight after|to your (booking|appointment|reservation)|in the same (appointment|booking)|como extra|as an extra)\b/;
/** Lo ofrecido no dice qué: «algún extra», «algo más», «anything else», el IVA. */
const NADA_CONCRETO =
  /^\s*((te|le|me|nos|lo|la|que|tambien|also)\s+)*(algo|alguna cosa|algun\w*\s+(extra|servicio|complemento|otro servicio)|otro servicio|otra cosa|el extra|un extra|extras?|anything|something|an extra|any extras?|another service|more services|other services|mas servicios|otros servicios|el iva|iva|vat|impuestos|tax)\b/;
/** «algún extra, como un tratamiento capilar»: sí dice qué. */
const CON_EJEMPLO =
  /\b(algo|algun\w*|extras?|anything|something|another service)\b[^.!?]*\b(como|tal como|por ejemplo|such as|for example|like)\s+(un|una|el|la|a|an|the)\b/;
/** Un extra con precio en una pregunta: «¿te interesa un extra por 10 €?» */
const UN_EXTRA = /\b(extra|extras|add on|add-on|complemento)\b/;
const SON_NOTAS = /\b(notas?|comentarios?|notes?|comments?)\b/;
/** Trozos que no ofrecen un extra: lo que hará en la app o reservarlo aparte. */
const NO_ES_UN_EXTRA =
  /\b(en la app|desde la app|in the app|from the app|otra cita|otra reserva|nueva cita|nueva reserva|(cita|reserva|hueco) aparte|por separado|separate|separately|another (appointment|booking))\b/;
const TROZOS_DE_OFERTA = /[,;]|\b(?:o|u|or|pero|but|si no|if not|y|e|and)\b/;
/**
 * Un importe: «25 €», «€10», «$ 15.000», «15 000 COP». El punto, la coma
 * o el espacio separan los miles.
 */
const PRECIO =
  /(?:(€|\$|eur|usd|cop)\s?(\d{1,3}(?:[., ]\d{3})+|\d+(?:[.,]\d{1,2})?)\b|\b(\d{1,3}(?:[., ]\d{3})+|\d+(?:[.,]\d{1,2})?)\s?(€|\$|eur\b|euros?\b|cop\b|pesos?\b|usd\b|dolares\b|dollars?\b))/g;
/** El mismo, sin la g: para preguntar si hay alguno. */
const UN_PRECIO = new RegExp(PRECIO.source);
/** «el total sería 33 €», «33 € en total»: un total, no un extra. */
const TOTALES = new RegExp(
  `\\btotal(?:es)?\\b[^.!?]{0,30}?(?:${PRECIO.source})|(?:${PRECIO.source})\\s*(?:en total|in total|de total|total|altogether)\\b`,
  'g',
);

/** Un importe escrito («18», «33,50», «45.000», «15 000») como número. */
function aNumero(cifra: string): number {
  if (/^\d{1,3}([., ]\d{3})+$/.test(cifra)) {
    return Number(cifra.replace(/[., ]/g, ''));
  }
  return Number(cifra.replace(',', '.'));
}

/** Los importes que dice un texto («25 €», «€10», «45.000 COP»). */
export function importesEn(texto: string): number[] {
  const t = normalizarTexto(texto);
  return [...t.matchAll(PRECIO)].map((m) => aNumero(m[2] ?? m[3]));
}

const mismoImporte = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** ¿Ofrece el texto un servicio que nadie ofreció, o con un precio que nadie dio? */
function extraSinOfrecer(t: string, r: Respaldo): boolean {
  const extras = r.extras ?? [];
  const conocidos = r.importes ?? [];
  const ofrecido = extras.length > 0 || r.tarjetas.has('extra');
  for (const { texto: frase } of frasesDe(t)) {
    if (SON_NOTAS.test(frase)) continue;
    const trozos = frase
      .split(TROZOS_DE_OFERTA)
      .filter((trozo) => trozo.trim() && !NO_ES_UN_EXTRA.test(trozo));
    const importes = importesEn(trozos.join(' , ').replace(TOTALES, ' '));
    const pegado = DE_PEGAR.test(frase);
    let ofrece = false;
    let informa = false;
    for (const trozo of trozos) {
      for (const m of coincidencias(trozo, OFRECE_ANADIR)) {
        const loOfrecido = trozo.slice(m.indice + m.texto.length);
        if (!NADA_CONCRETO.test(loOfrecido) || CON_EJEMPLO.test(frase)) {
          ofrece = true;
        }
      }
      if (PARA_ANADIR.test(trozo) && pegado) ofrece = true;
      if (coincide(trozo, INFORMA_DE_ANADIR)) {
        if (pegado) ofrece = true;
        else informa = true;
      }
    }
    if (
      !ofrece &&
      !informa &&
      frase.trimEnd().endsWith('?') &&
      UN_EXTRA.test(trozos.join(' ')) &&
      importes.length > 0
    ) {
      ofrece = true;
    }
    if (!ofrece && !informa) continue;
    /* Un servicio ofrecido sin que ninguna herramienta ofreciera un extra. */
    if (ofrece && !ofrecido) return true;
    /* El precio del extra ofrecido, o solo precios que el chat ya enseña. */
    if (importes.length === 0) continue;
    if (importes.some((x) => extras.some((e) => mismoImporte(e, x)))) continue;
    if (importes.every((x) => conocidos.some((c) => mismoImporte(c, x)))) {
      continue;
    }
    return true;
  }
  return false;
}

/* ── «Te dejo un botón» ───────────────────────────────────────
   El botón que abre la app lo pone abrir_en_app (la tarjeta de
   acción). Los de las tarjetas (Confirmar, Cancelar, las horas, las
   opciones, añadir el extra) valen con su tarjeta. */

const DEJA_UN_BOTON =
  /\b(te dejo|te he dejado|le dejo|le he dejado|os dejo|aqui tienes|aqui te dejo|ahi tienes|abajo tienes|tienes abajo|debajo tienes|here is|heres|here are|ive left you|i have left you|ive added|i have added|below is|youll find|you will find)\s+(\w+\s+){0,2}?(botones|boton|enlaces?|links?|buttons?|acceso directo)\b/;

const BOTONES_DE_TARJETA: Array<[RegExp, string[]]> = [
  [/\b(confirm\w*|cancel\w*|anul\w*)/, ['resumen', 'cancelacion', 'citas']],
  [/\b(horas?|huecos?|slots?|times?)\b/, ['huecos']],
  [/\b(opcion\w*|options?)\b/, ['opciones', 'sede']],
  [/\b(anad\w*|agreg\w*|add\w*|extra)\b/, ['extra']],
];

function botonSinTarjeta(t: string, r: Respaldo, frases: Frase[]): boolean {
  if (r.tarjetas.has('accion')) return false;
  for (const m of coincidencias(t, DEJA_UN_BOTON)) {
    const frase = fraseDe(frases, m.indice).texto;
    const deTarjeta = BOTONES_DE_TARJETA.some(
      ([palabras, tipos]) =>
        palabras.test(frase) && tipos.some((tipo) => r.tarjetas.has(tipo)),
    );
    if (!deTarjeta) return true;
  }
  return false;
}

/** La primera afirmación del texto que nada respalda, o null. */
export function afirmacionSinRespaldo(
  texto: string,
  r: Respaldo,
): Afirmacion | null {
  const t = normalizarTexto(texto);
  if (!t) return null;
  const frases = frasesDe(t);
  for (const e of encontradas(t, frases)) {
    const falla = faltaRespaldo(e, t, frases, r);
    if (falla) return falla;
  }
  if (r.huecos && r.huecos.dias.length > 0 && diaDeOtrosHuecos(t, r.huecos)) {
    return { tipo: 'dia_de_huecos', sobre: null };
  }
  if (r.busqueda) {
    const dia = diaSinBuscar(t, r.busqueda);
    if (dia !== undefined) {
      return { tipo: 'dia_sin_buscar', sobre: null, ...(dia ? { dia } : {}) };
    }
  }
  if (extraSinOfrecer(t, r)) {
    return { tipo: 'extra_inventado', sobre: null };
  }
  if (botonSinTarjeta(t, r, frases)) {
    return { tipo: 'boton_sin_tarjeta', sobre: null };
  }
  return null;
}

/** «Corte de pelo a las 10:00 y Manicura a las 10:30, viernes 18 de diciembre, en Demo Centro; total: 33 €» */
function describir(d: DatosDeReserva, idioma: Idioma): string {
  const en = idioma === 'en';
  const citas = d.citas
    .map((c) => `${c.servicio} ${en ? 'at' : 'a las'} ${c.hora}`.trim())
    .join(en ? ' and ' : ' y ');
  const fecha = d.dia ? fechaLarga(d.dia, idioma) : d.fecha;
  const total = d.precio
    ? formatearPrecio(d.precio.importe, d.precio.moneda, idioma)
    : d.total;
  return [citas, fecha, d.sede ? `${en ? 'at' : 'en'} ${d.sede}` : null]
    .filter((x) => !!x)
    .join(', ')
    .concat(total ? `; total: ${total}` : '');
}

/**
 * Nota de sistema para que el modelo lo arregle en una llamada más. Nunca
 * le empuja a confirmar: en la revisión, confirmar no se ejecuta (solo
 * con el «sí» de la persona en un mensaje nuevo o con el botón).
 */
export function notaDeRevision(
  a: Afirmacion,
  texto: string,
  r: Respaldo,
): string {
  const recortado = texto.length > 300 ? `${texto.slice(0, 300)}…` : texto;
  const inicio = `REVISIÓN DEL SISTEMA: tu respuesta («${recortado}»)`;
  const sinConfirmar =
    'No llames a confirmar en esta revisión: eso solo lo decide la persona, con su «sí» en un mensaje nuevo o con el botón Confirmar.';
  const cancelacion =
    a.sobre === 'CANCELACION' ||
    a.tipo === 'cancelacion_hecha' ||
    a.tipo === 'cita_cancelada';

  if (a.tipo === 'detalle_distinto') {
    const d = a.fuente === 'confirmada' ? r.confirmada : r.propuesta;
    const datos =
      d && d.citas.length > 0 ? ` Lo de verdad es: ${describir(d, 'es')}.` : '';
    return a.fuente === 'confirmada'
      ? `${inicio} daba datos (servicios, horas o importes) que no son los de la reserva hecha.${datos} Di solo eso: lo demás no está reservado. Si quería algo más, dile que no está reservado y ofrécele buscarlo (sugerir_extra, o buscar_huecos y preparar_reserva). ${sinConfirmar}`
      : `${inicio} daba datos (servicios, horas o importes) que no son los de la propuesta preparada.${datos} Usa solo esos. Si quiere otro servicio u otra hora, llama a sugerir_extra o a buscar_huecos y después a preparar_reserva; hasta entonces no lo des por preparado. ${sinConfirmar}`;
  }
  if (a.tipo === 'dia_sin_buscar') {
    const dia = a.dia ? `el ${fechaLarga(a.dia, 'es')} (${a.dia})` : 'ese día';
    const fecha = a.dia ?? 'la fecha de ese día (YYYY-MM-DD)';
    return `${inicio} decía que ${dia} no hay huecos, pero en esta respuesta no has buscado ese día. Llama a buscar_huecos con fecha ${fecha} y di solo lo que salga; si no lo buscas, no digas que no hay. ${sinConfirmar}`;
  }
  if (a.tipo === 'boton_sin_tarjeta') {
    return `${inicio} decía que le dejas un botón, pero esta respuesta no enseña ninguno. Si hace falta, llama a abrir_en_app con la pantalla que toca; si no, no lo prometas. ${sinConfirmar}`;
  }
  if (a.tipo === 'reserva_cambiada') {
    return `${inicio} decía que has cambiado una reserva, pero desde el chat no se cambia ninguna y en esta respuesta no ha cambiado nada. No lo afirmes. Si pusiste un botón con abrir_en_app, di «te dejo un botón para…» (no «he abierto» ni «he actualizado») y cuenta lo que no se pudo aplicar y por qué (mira «descartado»). Para otra hora u otro profesional: buscar_huecos y preparar_reserva. ${sinConfirmar}`;
  }
  if (a.tipo === 'dia_de_huecos') {
    const dias = (r.huecos?.dias ?? [])
      .map((d) => `${fechaLarga(d, 'es')} (${d})`)
      .join(' y ');
    return `${inicio} pone los huecos en otro día, pero la tarjeta enseña huecos del ${dias}. Si dices el día de esas horas, que sea ese. Si la persona quería otro día, llama a buscar_huecos con ese día en fecha (por ejemplo «viernes» o su fecha YYYY-MM-DD) y enseña esos huecos. ${sinConfirmar}`;
  }
  if (a.tipo === 'extra_inventado') {
    return `${inicio} ofrecía añadir un servicio (o un precio) que ninguna herramienta de este chat ha ofrecido. No ofrezcas servicios ni precios que no te haya dado una herramienta. Si quieres proponer un extra, llama a sugerir_extra y usa su nombre y su precio tal cual; si no devuelve ninguno, sigue sin extra. ${sinConfirmar}`;
  }

  if (a.tipo === 'reserva_hecha' || a.tipo === 'cancelacion_hecha') {
    const hecho = a.tipo === 'reserva_hecha' ? 'reservado' : 'cancelado';
    const antes =
      r.ejecutada === (cancelacion ? 'CANCELACION' : 'RESERVA')
        ? ` Si hablabas de ${cancelacion ? 'la cancelación' : 'la reserva'} que ya se hizo antes en este chat, dilo como algo ya hecho, sin decir que lo acabas de hacer.`
        : '';
    const pendiente =
      r.pendiente === (cancelacion ? 'CANCELACION' : 'RESERVA')
        ? ' Hay una propuesta pendiente: pregúntale si la confirma.'
        : '';
    return `${inicio} decía que acabas de dejarlo ${hecho}, pero en esta respuesta no se ha ${hecho} nada. No lo afirmes.${antes}${pendiente} ${sinConfirmar}`;
  }
  if (a.tipo === 'cita_confirmada' && a.simulada) {
    const falta =
      r.pendiente === 'RESERVA'
        ? 'la propuesta sigue pendiente de su «sí»'
        : 'no hay ninguna reserva hecha ni preparada';
    return `${inicio} daba la reserva por hecha (en modo prueba), pero no se ha confirmado nada: ${falta}. En modo prueba también hace falta su «sí» (o el botón Confirmar) para simularla. Dilo así, sin darla por hecha. ${sinConfirmar}`;
  }
  if (a.tipo === 'cita_confirmada' || a.tipo === 'cita_cancelada') {
    const estado = a.tipo === 'cita_confirmada' ? 'confirmada' : 'cancelada';
    const suya = a.tipo === 'cita_confirmada' ? 'RESERVA' : 'CANCELACION';
    const antes =
      r.ejecutada === suya && r.anterior && r.anterior.citas.length > 0
        ? ` Lo último ${a.tipo === 'cita_confirmada' ? 'reservado' : 'cancelado'} en este chat es: ${describir(r.anterior, 'es')}. Si hablabas de eso, da exactamente esos datos.`
        : '';
    return `${inicio} decía que una cita está ${estado}, pero no lo respalda ninguna tarjeta de esta respuesta ni nada de lo ejecutado en este chat (o daba otros datos).${antes} Si habla de sus citas, míralas antes con mis_citas y di solo lo que salga (mis_citas solo trae las que siguen en pie). Si no, no lo afirmes. ${sinConfirmar}`;
  }
  if (a.deSusCitas) {
    return `${inicio} decía que le has preparado sus citas o sus reservas, pero esta respuesta no enseña sus citas ni hay una reserva preparada. Si habla de las que ya tiene, llama a mis_citas y di solo lo que salga; si es una reserva nueva, prepárala antes con preparar_reserva. ${sinConfirmar}`;
  }
  if (a.deOtraCosa) {
    return `${inicio} decía que le has preparado algo (opciones, huecos, un botón, una ficha…), pero esta respuesta no enseña ninguna tarjeta así ni hay una propuesta preparada. No lo afirmes: enséñalo antes con su herramienta (buscar_servicios, buscar_huecos, ver_sede, mis_citas o abrir_en_app) o dilo sin «he preparado». ${sinConfirmar}`;
  }
  const que: Record<'preparada' | 'pide_confirmar', string> = {
    preparada: cancelacion
      ? 'que la cancelación está preparada'
      : 'que la reserva está preparada',
    pide_confirmar: cancelacion
      ? 'que confirmara una cancelación'
      : 'que confirmara una reserva',
  };
  const como = cancelacion
    ? 'Para cancelar: mis_citas → preparar_cancelacion (enseña la tarjeta) → su «sí» en un mensaje nuevo → confirmar. Si ya ha dicho qué cita, llama ahora a mis_citas o a preparar_cancelacion.'
    : 'Para reservar: buscar_huecos → preparar_reserva (enseña la tarjeta) → su «sí» en un mensaje nuevo → confirmar. Si ya ha elegido la hora, llama ahora a preparar_reserva.';
  const tipo = a.tipo === 'pide_confirmar' ? 'pide_confirmar' : 'preparada';
  return `${inicio} decía ${que[tipo]}, pero en esta respuesta no hay ninguna propuesta preparada ni tarjeta que la enseñe. No lo afirmes. ${como} Si falta algo, pregúntaselo sin dar nada por hecho. ${sinConfirmar}`;
}

/** El texto fijo de un detalle distinto: lo de verdad, o se ofrece repasarlo. */
function textoDeDetalles(a: Afirmacion, r: Respaldo, idioma: Idioma): string {
  const en = idioma === 'en';
  if (a.fuente === 'confirmada') {
    const d = r.confirmada;
    if (d && d.citas.length > 0 && r.tarjetas.has('confirmada')) {
      return en
        ? `This is what has been booked: ${describir(d, 'en')}. Nothing else is booked; if you want anything else, tell me what and I'll check.`
        : `Esto es lo que ha quedado reservado: ${describir(d, 'es')}. Lo demás no está reservado; si quieres algo más, dime qué y lo miro.`;
    }
    return en
      ? "So I don't tell you anything wrong, I'd rather check first. Shall I show you your appointments?"
      : 'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?';
  }
  const d = r.propuesta;
  if (
    d &&
    d.citas.length > 0 &&
    (r.pendiente === 'RESERVA' || r.tarjetas.has('resumen'))
  ) {
    return en
      ? `I've prepared it like this: ${describir(d, 'en')}. If it's right, tell me yes and I'll confirm it.`
      : `Te lo he preparado así: ${describir(d, 'es')}. Si está bien, dime que sí y lo confirmo.`;
  }
  return en
    ? "So I don't tell you anything wrong, I'd rather go over it with you. Shall I show you the summary?"
    : 'Para no decirte nada equivocado, prefiero repasarlo contigo. ¿Quieres que te enseñe el resumen?';
}

/**
 * Texto fijo cuando, aun así, el texto afirma algo sin respaldo: nunca se
 * le dice al usuario que algo está hecho o preparado si no lo está, y
 * nunca se le niega una reserva o una cancelación que sí se hizo.
 */
export function textoSinRespaldo(
  a: Afirmacion,
  r: Respaldo,
  idioma: Idioma,
): string {
  const en = idioma === 'en';
  const cancelacion = a.sobre === 'CANCELACION';

  if (a.tipo === 'detalle_distinto') return textoDeDetalles(a, r, idioma);
  /* Sin negar ni afirmar que haya huecos: se ofrece mirarlo. */
  if (a.tipo === 'dia_sin_buscar') {
    const dia = a.dia ? fechaLarga(a.dia, idioma) : null;
    return en
      ? `So I don't tell you anything wrong, I'd rather check first. Shall I look at ${dia ?? 'that day'} for you?`
      : `Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que lo compruebe para ${dia ? `el ${dia}` : 'ese día'}?`;
  }
  if (a.tipo === 'boton_sin_tarjeta') {
    return en
      ? "I haven't left you any button yet. If you want, I can set one up to open it in the app."
      : 'Aún no te he dejado ningún botón. Si quieres, te preparo uno para abrirlo en la app.';
  }
  if (a.tipo === 'reserva_cambiada') {
    return en
      ? "I haven't changed any booking: I can't modify bookings from the chat. If you want another time or professional, I'll look for free slots and prepare a new booking for you."
      : 'No he cambiado ninguna reserva: desde el chat no puedo modificarlas. Si quieres otra hora u otro profesional, te busco huecos y te preparo una reserva nueva.';
  }
  /* Los huecos con el día de su tarjeta. */
  if (a.tipo === 'dia_de_huecos') {
    const dias = (r.huecos?.dias ?? [])
      .map((d) => fechaLarga(d, idioma))
      .join(en ? ' and ' : ' y ');
    if (!dias) {
      return en
        ? "Pick the time you prefer on the card or tell me another day and I'll check it."
        : 'Elige en la tarjeta la hora que prefieras o dime otro día y lo miro.';
    }
    return en
      ? `These are the free slots for ${dias}. Pick the time you prefer or tell me another day and I'll check it.`
      : `Estos son los huecos libres del ${dias}. Elige la hora que prefieras o dime otro día y lo miro.`;
  }
  /* Sin el extra inventado: lo elegido, tal cual. */
  if (a.tipo === 'extra_inventado') {
    return en
      ? "I'll carry on with what you chose, without adding anything else. If you want another service, tell me which one and I'll check if it fits right after."
      : 'Sigo con lo que has elegido, sin añadir nada más. Si quieres otro servicio, dime cuál y miro si cabe justo después.';
  }

  /* «Te he preparado unas opciones» sin ninguna tarjeta que las enseñe. */
  if (a.deOtraCosa) {
    return en
      ? "I haven't prepared anything yet. Tell me what you're looking for and I'll show it to you."
      : 'Aún no te he preparado nada. Dime qué buscas y te lo enseño.';
  }
  if (a.tipo === 'preparada' || a.tipo === 'pide_confirmar') {
    if (cancelacion) {
      return en
        ? "I haven't prepared that cancellation yet. Tell me which appointment you want to cancel and I'll show it to you to confirm."
        : 'Aún no he preparado esa cancelación. Dime qué cita quieres cancelar y te la enseño para que lo confirmes.';
    }
    return en
      ? "I haven't prepared that booking yet. Choose the service and the time and I'll show you the summary to confirm."
      : 'Aún no he preparado esa reserva. Elige el servicio y la hora y te enseño el resumen para que lo confirmes.';
  }

  /* Hay algo preparado en pantalla o pendiente: aún no está hecho. */
  if (!cancelacion && r.tarjetas.has('resumen')) {
    return en
      ? "It isn't booked yet: check the summary and tap Confirm if it's right."
      : 'Aún no está reservada: revisa el resumen y pulsa Confirmar si está bien.';
  }
  if (cancelacion && r.tarjetas.has('cancelacion')) {
    return en
      ? "It isn't cancelled yet: check the appointment and tap Confirm if you want to cancel it."
      : 'Aún no está cancelada: revisa la cita y pulsa Confirmar si quieres cancelarla.';
  }
  if (!cancelacion && r.pendiente === 'RESERVA') {
    return en
      ? "It isn't booked yet. If the summary is right, tell me yes and I'll confirm it."
      : 'Aún no está reservada. Si el resumen está bien, dime que sí y la confirmo.';
  }
  if (cancelacion && r.pendiente === 'CANCELACION') {
    return en
      ? "It isn't cancelled yet. If it's that appointment, tell me yes and I'll cancel it."
      : 'Aún no está cancelada. Si es esa cita, dime que sí y la cancelo.';
  }

  /* Cómo está una cita: sin negar nada, se ofrece mirarlo. */
  if (a.tipo === 'cita_confirmada' || a.tipo === 'cita_cancelada') {
    return en
      ? "So I don't tell you anything wrong, I'd rather check first. Shall I show you your appointments?"
      : 'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?';
  }

  /* «Te he reservado» sin reserva en este mensaje. Si este chat ya hizo
     algo antes, solo se habla de este mensaje: lo de antes sigue igual. */
  if (a.tipo === 'reserva_hecha') {
    if (r.ejecutada === 'RESERVA') {
      return en
        ? "I haven't made any new booking in this message; what you booked before stays as it was. If you want to book something else, tell me what and when."
        : 'En este mensaje no he hecho ninguna reserva nueva; lo que ya reservaste sigue igual. Si quieres reservar algo más, dime qué y cuándo.';
    }
    if (r.ejecutada) {
      return en
        ? "I haven't made any booking in this message. Tell me the service and the time and I'll show you the summary to confirm."
        : 'En este mensaje no he hecho ninguna reserva. Dime el servicio y la hora y te enseño el resumen para que lo confirmes.';
    }
    return en
      ? "I haven't made any booking yet. Tell me the service and the time and I'll show you the summary to confirm."
      : 'Todavía no he hecho ninguna reserva. Dime el servicio y la hora y te enseño el resumen para que lo confirmes.';
  }
  if (r.ejecutada === 'CANCELACION') {
    return en
      ? "I haven't cancelled anything in this message; what you cancelled before stays cancelled. If you want to cancel another appointment, tell me which one."
      : 'En este mensaje no he cancelado ninguna cita; lo que ya cancelaste sigue cancelado. Si quieres cancelar otra, dime cuál.';
  }
  if (r.ejecutada) {
    return en
      ? "I haven't cancelled any appointment in this message. Tell me which one you want to cancel and I'll show it to you to confirm."
      : 'En este mensaje no he cancelado ninguna cita. Dime cuál quieres cancelar y te la enseño para que lo confirmes.';
  }
  return en
    ? "I haven't cancelled any appointment yet. Tell me which one you want to cancel and I'll show it to you to confirm."
    : 'Todavía no he cancelado ninguna cita. Dime cuál quieres cancelar y te la enseño para que lo confirmes.';
}

/**
 * ¿Dice el texto que es una prueba o algo simulado? Solo frases que lo
 * avisan («es una reserva de prueba», «es una simulación», «no se ha
 * creado nada de verdad», «no real appointment»): «Prueba a elegir otra
 * hora», «tu clase de prueba de yoga» o «your COVID test appointment» no
 * cuentan.
 */
export function diceQueEsPrueba(texto: string): boolean {
  return /\b(simulaci\w*|simulad\w*|simulat\w*|(reserva|cita|cancelacion|anulacion)s? de prueba|(es|era|ha sido|solo) una prueba|modo (de )?prueba|de mentira|no es real|no (se ha \w+|ha sido \w+) de verdad|nada (de verdad|real)|no se ha (creado|hecho|guardado|reservado|cancelado) ningun\w* (cita|reserva|cancelacion)\w*|ningun\w* (cita|reserva|cancelacion)\w* (real|reales|de verdad)|test (booking|mode|cancellation)|in test mode|(is|was|its|just|only) a test|not real|isnt real|not a real|nothing (real|for real)|no real (appointment|booking|reservation|cancellation)s?)\b/.test(
    normalizarTexto(texto),
  );
}
