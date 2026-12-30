/* ============================================================
   ¿Dice el texto algo que ninguna herramienta ha hecho?
   ------------------------------------------------------------
   El modelo a veces escribe «He preparado la cancelación…
   ¿Confirmas?» sin haber llamado a preparar_cancelacion, o «te
   he reservado» sin haber reservado. Aquí se detectan esas frases
   (español e inglés, sin tildes ni mayúsculas) y se comprueban
   contra lo que de verdad hay: las tarjetas de este turno, la
   propuesta pendiente, lo que ya se ejecutó en este chat y las
   citas que de verdad tiene. Una frase negada («aún no está
   confirmada») no cuenta. Se miran en el orden del texto: sale la
   primera que nada respalda.

   Sobre lo hecho hay dos clases de frases:
    · ACCIÓN («te he reservado», «ya te cancelé», «I booked you
      in»): dice que lo acaba de hacer. Solo vale con su tarjeta en
      esta respuesta. En una pregunta o detrás de un «si» no afirma.
    · ESTADO («tu cita está confirmada», «¡Reservado!», «Lucía te
      espera mañana», «se canceló tu cita»): dice cómo está una
      cita. Vale también con lo ya ejecutado en este chat (en
      cualquier turno) y con las citas que de verdad tiene (su
      tarjeta de mis_citas, las de la memoria del chat y la que
      sigue tras cancelar otra). Dentro de una pregunta («¿tienes
      cita el viernes?») o de una condición («si confirmas, queda
      reservada», «al pulsar Confirmar…») no afirma nada. Tampoco
      habla de su cita «tu hora favorita ya está reservada» ni «las
      citas que reservas quedan confirmadas al momento».

   Con respaldo, los datos también tienen que ser los suyos: el
   servicio, el día, la hora, la sede y el importe que da el texto
   son los de la propuesta, la reserva hecha, la cita cancelada o
   la preparada para cancelar («corte y manicura, 43 €» cuando solo
   se preparó el corte de 18 € es un detalle distinto). Se mira el
   trozo de la frase que afirma; otra cita que de verdad tiene, en
   otro trozo («…y ya tenías la manicura del lunes»), vale.

   Y, con lo que hay en esta respuesta, cinco cosas más:
    · «He cambiado tu reserva»: desde el chat no se cambia ninguna;
      un cambio son dos pasos (reservar la nueva y cancelar la de
      antes) y solo vale con los dos hechos (o con la propuesta, si
      la enseña ahora y pide confirmarla).
    · Unos huecos puestos en otro día («el viernes tienes a las
      9:00» con la tarjeta de hoy).
    · «El viernes está completo» sin haber buscado el viernes.
    · Ofrecer añadir un servicio que ninguna herramienta ha ofrecido
      (un extra inventado), o con un precio que nadie ha dado.
    · «Te dejo un botón» sin ese botón en la respuesta.
    · «Katy no hace ese servicio» o «no hay hueco con Katy» sin haber
      buscado con ella ni que una herramienta diga que no lo hace.
    · Huecos, una propuesta o una reserva «para los dos servicios» con
      lo de un solo servicio en pantalla.
============================================================ */
import {
  diceQueAvisa,
  diceQueLoAvisaran,
  type Encargo,
  type Hecho as HechoDelMensaje,
  huboQueHacer,
  mensajeAparte,
  NOTA_NO_AVISAS,
  textoNoEnvio,
  YA_CANCELADA,
} from '../../assistant/tema/mensaje-para-otro';
import { fechaLarga, formatearPrecio, Idioma } from './formato';
import { formasDeLosNombres, palabrasDelNombre } from './profesionales';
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
  /** con respaldo, pero con otros datos (servicio, día, hora, sede o importe) que los suyos */
  | 'detalle_distinto'
  /** los huecos de la tarjeta, puestos en otro día */
  | 'dia_de_huecos'
  /** «el viernes está completo» sin haber buscado el viernes */
  | 'dia_sin_buscar'
  /** «¿quieres añadir una manicura?» sin un extra que lo respalde */
  | 'extra_inventado'
  /** «te dejo un botón» sin ese botón en la respuesta */
  | 'boton_sin_tarjeta'
  /** «Katy no hace ese servicio», «no hay hueco con Katy», sin buscar con ella */
  | 'profesional_sin_buscar'
  /** «a las 9:00 para los dos servicios» con los huecos o la propuesta de uno */
  | 'dos_servicios_sin_respaldo'
  /** «ya se lo he enviado»: desde el chat no se envía nada */
  | 'mensaje_enviado';

export type Sobre = 'RESERVA' | 'CANCELACION';

export interface Afirmacion {
  tipo: TipoAfirmacion;
  /** de qué habla la frase, si se sabe */
  sobre: Sobre | null;
  /**
   * «He preparado» algo que no es una reserva (unas opciones, los huecos,
   * un botón, la carta…): lo respalda la tarjeta que enseña eso en esta
   * respuesta (unas opciones o unos huecos, también de antes). Sin
   * ninguna, cuenta como una reserva preparada.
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
  /**
   * detalle_distinto: de dónde son los datos buenos (la propuesta, la
   * reserva hecha, la cita preparada para cancelar o la cancelada)
   */
  fuente?: 'propuesta' | 'confirmada' | 'cancelacion' | 'cancelada';
  /** dia_sin_buscar: el día (YYYY-MM-DD) que no se buscó, si se sabe */
  dia?: string;
  /** dia_sin_buscar: la hora (HH:mm) que dijo sin hueco sin haber buscado, si la dijo */
  hora?: string;
  /** profesional_sin_buscar: de quién lo dice (su nombre entero) */
  profesional?: string;
  /**
   * reserva_cambiada: de los dos pasos de un cambio (reservar la nueva y
   * cancelar la de antes), el único que se ha hecho en este chat.
   */
  soloHecha?: Sobre;
  /**
   * Una reserva o una cancelación sin respaldo con algo preparado (la
   * propuesta o la cita preparada para cancelar): true si da datos de lo
   * preparado y no de algo hecho antes; false si da otros (o unos que
   * también son de algo hecho antes). Sin datos no se sabe. Con esto el
   * texto fijo nunca dice «aún no está reservada» de otra cita.
   */
  deLoPreparado?: boolean;
  /**
   * Con deLoPreparado false: nombra algo de lo reservado o cancelado antes
   * (un servicio o su día) y nada de lo preparado («tu corte de mañana a
   * las 11:00 sigue reservado» con el corte reservado antes y una
   * manicura preparada). El texto fijo no le contesta con lo preparado.
   */
  deLoDeAntes?: boolean;
}

/**
 * Lo que enseña una reserva (preparada, hecha, cancelada o consultada):
 * con esto se comprueba que el texto da sus mismos datos.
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
  /** hoy (YYYY-MM-DD) en el huso de la persona: para «hoy», «mañana» y «el viernes» */
  hoy?: string;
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
   * La cita preparada para cancelar: la de la tarjeta de cancelación de
   * esta respuesta o la de la cancelación pendiente.
   */
  cancelacion?: DatosDeReserva | null;
  /** La cita cancelada en esta respuesta (su tarjeta). */
  cancelada?: DatosDeReserva | null;
  /**
   * Las citas que de verdad tiene, una a una: las de la tarjeta de sus
   * citas, las de la memoria del chat (la última vez que se miraron) y la
   * que sigue tras cancelar otra de la misma reserva.
   */
  conocidas?: DatosDeReserva[];
  /** Las reservas hechas antes en este chat (sin las que luego se cancelaron). */
  reservasHechas?: DatosDeReserva[];
  /** Las cancelaciones hechas antes en este chat. */
  cancelacionesHechas?: DatosDeReserva[];
  /**
   * Las cancelaciones de antes cuando un confirmar no salió en este turno
   * (entonces cancelacionesHechas va vacío): «se canceló» sin más puede
   * ser lo que no salió, así que solo respaldan una frase que nombra una
   * de ellas («tu corte del miércoles sigue cancelado»). Las reservas de
   * antes, en ese caso, van en conocidas, con la misma regla.
   */
  canceladasAntes?: DatosDeReserva[];
  /**
   * Lo que se ha hecho alguna vez en este chat (reservar, cancelar), aunque
   * ahora no respalde nada porque un confirmar no salió: los textos fijos
   * nunca dicen que aún no se ha hecho.
   */
  hechoEnElChat?: Sobre[];
  /** Los nombres de las sedes que salen en el chat, para ver si el texto nombra otra. */
  sedes?: string[];
  /**
   * Los días (YYYY-MM-DD) que miró buscar_huecos en esta respuesta y hoy.
   * Sin esto no se mira si dice que un día no hay huecos.
   */
  busqueda?: { dias: string[]; hoy: string } | null;
  /** Unas opciones o unos huecos de un turno anterior siguen en la memoria. */
  opcionesAntes?: boolean;
  /**
   * Los profesionales de esta respuesta (ver profesionalSinBuscar). Sin
   * esto no se mira lo que el texto dice de un profesional.
   */
  profesionales?: ProfesionalesDelTurno | null;
  /**
   * Los servicios de los huecos que enseña esta respuesta (la última
   * tarjeta de huecos, la única que se ve; dos si se buscaron juntos),
   * vacío sin huecos. Sin esto no se mira lo que dice de «los dos
   * servicios» (ver dosServiciosSinRespaldo).
   */
  serviciosDeLosHuecos?: string[];
  /**
   * La propuesta guardada sigue viva y esta respuesta no enseña ninguna
   * otra tarjeta que la suya («Cliente habitual» solo informa; al
   * repreguntar tras un «sí» suyo, tampoco cuenta la de sus citas). Con su
   * tarjeta, que el texto fijo lleva siempre, un «Sí» a una pregunta que
   * solo pide confirmarla la confirma (herramientaObligada). Sin esto, el
   * texto fijo nunca pide un «sí»: ese «sí» no se tomaría por claro y
   * confirmar no se ejecutaría.
   */
  soloLaPropuesta?: boolean;
  /**
   * La persona ha pedido una cuenta con el precio (ver pideUnaCuenta): los
   * importes del texto son lo que ha calculado, y no se comparan con los de
   * la propuesta. El día, la hora, la sede y el servicio, sí.
   */
  cuenta?: boolean;
  /**
   * El mensaje que le pide para otra persona («escríbele a mi marido»). Lo
   * de dentro no lo dice el asistente: aquí no se mira.
   */
  encargo?: Encargo | null;
  /** Tiene citas por delante, aunque el chat no las haya mirado. */
  tieneCitas?: boolean;
}

/** Con un descuento, en otra moneda, al mes, por persona o entre varios. */
const UNA_CUENTA =
  /\b(?:en|a|in|into|to) (?:pesos|dolares|euros?|libras|soles|reales|bolivares|quetzales|colones|dollars?|pounds?|usd|cop|eur|mxn|gbp)\b|\b(?:mi|otra|my|another) (?:moneda|currency)\b|\b(?:al|por|cada) (?:mes|ano|semana)\b|\bmensual|\bentre (?:dos|tres|cuatro|cinco|todas|todos|ambas|ambos)\b|\bpor (?:persona|cabeza)\b|\bnos toca\b|\bper (?:month|week|year|person)\b|\bsplit\b|%|\bdescuento|\brebaja|\bpropina|\bcupon|\b(?:un|el|mi) (?:vale|bono)\b|\bdiscount|\btip\b|\bvoucher\b/;

/** «Somos dos», «cada una», «dos veces»: solo si además habla de dinero. */
const QUIZA_UNA_CUENTA =
  /\bentre l[ao]s\b(?! \d)(?! [a-z]+ y\b)|\bcada un[oa]\b|\bsomos\b|\b(?:dos|tres|cuatro|cinco|\d+) veces\b|\ba (?:month|week|year|person)\b|\beach\b|\b(?:two|three|four|five|\d+) times\b|\btwice\b/;
const POR_EL_DINERO =
  /\bcuanto\b|\bprecio|\bcuesta|\bcostar|\bsale\b|\bsaldria|\btoca|\bpag(?:o|a|ar|amos|ariamos)\b|\bgast|\bhow much\b|\bcost|\bprice|\bpay\b|€|\$/;

/**
 * ¿Pide echar una cuenta con el precio? Se mira lo que pide, y no lo que
 * contesta el modelo: «36 € mensuales», «tocáis a 12,50 €»… se dice de muchas
 * formas, y el texto fijo le quitaba la respuesta.
 */
export const pideUnaCuenta = (texto: string): boolean => {
  const t = normalizarTexto(texto);
  return UNA_CUENTA.test(t) || (QUIZA_UNA_CUENTA.test(t) && POR_EL_DINERO.test(t));
};

/**
 * Un texto fijo y la tarjeta de lo preparado que tiene que ir con él (la
 * propuesta o la cita preparada para cancelar): el texto la enseña con
 * sus datos y pregunta si la confirma, o dice que pulse Confirmar en ella.
 */
export interface TextoFijo {
  texto: string;
  tarjeta: Sobre | null;
}

/** Lo que se sabe en esta respuesta de los profesionales, por su nombre entero. */
export interface ProfesionalesDelTurno {
  /** los que conoce el chat: los de las herramientas (de esta respuesta y de antes), los huecos y la habitual */
  conocidos: string[];
  /** con quién buscó huecos buscar_huecos (con su profesional_id), en esta respuesta o antes */
  buscados: string[];
  /** los que, según una herramienta, no hacen lo pedido en esa sede */
  noLoHacen: string[];
  /**
   * su profesional habitual con el nombre de su sede, si se sabe (la nota
   * del turno la dice): respalda que no trabaja en otra
   */
  habitual?: { nombre: string; sede: string } | null;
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

/**
 * Un hueco entre el sujeto y el verbo que cruza horas, días y sedes («tu
 * corte del viernes a las 10:00 en Demo Playa está confirmado», «your
 * Friday 10:00 haircut is cancelled»): hasta doce palabras, sin pausas.
 * Es para un sujeto que no nombra la cita («your spot», «tu hora del
 * viernes»): si la nombra, llega más lejos (ver enSuTrozo).
 */
const ENTRE = String.raw`(?:[^\s.,;!?¡¿]+\s+){0,12}?`;
/**
 * Una aposición entre comas tras el sujeto (con la palabra de antes de
 * la coma), como mucho una y de hasta 60 letras: «tus dos citas del miércoles, el corte y la manicura, están
 * canceladas». Sin comas dentro, así que no se alarga ni retrocede más.
 * Una condición («tu cita, si la confirmas, queda…») no es aposición.
 */
const APOSICION = String.raw`(?:[^\s.,;!?¡¿]+,\s+(?!(?:si|if|cuando|when|once|en cuanto|una vez)\b)[^.,;!?¡¿]{1,60},\s+)?`;

/** Los servicios más corrientes, como objeto de «he eliminado tu corte»; también varios. */
const UN_SERVICIO = String.raw`(?:cortes?(?: de pelo)?|manicuras?|pedicuras?|masajes?|barbas?|tintes?|mechas|depilacion(?:es)?|limpiezas? facial(?:es)?|facial(?:es)?|peinados?|keratinas?|tratamientos?|haircuts?|manicures?|pedicures?|massages?|beard trims?|beards?|colou?rs?|highlights|waxing|facials?|blow ?dry|treatments?)`;
/**
 * Uno o dos adverbios entre el verbo y el participio: «has been
 * successfully cancelled», «are both booked», «have both been
 * cancelled», «ha sido correctamente reservada».
 */
const ADVERBIO_EN = String.raw`(?:(?:successfully|correctly|already|just|now|also|all|still|both)\s+){0,2}`;
const ADVERBIO_ES = String.raw`(?:(?:ya|ahora|correctamente|tambien|bien)\s+)?`;
/** «has been», también con el adverbio dentro: «has just been booked», «has already been cancelled». */
const HA_SIDO_EN = String.raw`(?:has|have)\s+${ADVERBIO_EN}been`;

/* ── El sujeto que nombra la cita, lejos de su verbo ──────────
   En directo, sin nada reservado: «Your reservation for a haircut at
   Demo Centro on Monday, December 21 at 10:00 with Lucia Fernandez is
   all set». Entre el sujeto y el verbo cabe la cita entera, con comas.
   Si el sujeto nombra la cita («tu reserva», «la cita», «your
   booking», «the appointment») o su servicio («tu corte», «your
   haircut»), su verbo puede ir en cualquier sitio de su trozo de
   frase. El trozo acaba con la frase (el punto de «9.30» no la
   acaba), en un «;», en una palabra que empieza otra oración («pero»,
   «because»), en una condición («si», «once») o en otro sujeto como el
   suyo («tu reserva… tu cita…»): el verbo es del más cercano. Un
   servicio dentro de la reserva («la reserva de tu corte… ya está
   hecha») no corta. Así la negación, la pregunta y la condición se
   miran como con un sujeto cerca, y cada letra se recorre una vez: no
   se lee la frase entera desde cada sujeto. */

/*
 * Los sujetos son los de antes. En plural, solo los suyos («tus dos
 * citas», «your appointments»): «las citas de Lucía están reservadas
 * hasta las 12:00» o «sus citas de la mañana» hablan de la agenda de
 * otro, no de una reserva hecha.
 */
/** «tu reserva», «la cita», «esa cita», «tus dos citas». */
const SUJETO_RESERVA_ES = String.raw`\b(?:(?:tu|la|su|esa|esta|una)\s+(?:reserva|cita)|tus\s+(?:(?:dos|tres|cuatro)\s+)?(?:reservas|citas))\b`;
/** Lo mismo sin «una»: «cancelar una cita que ya está cancelada» no dice nada. */
const SUJETO_CANCELADA_ES = String.raw`\b(?:(?:tu|la|su|esa|esta)\s+(?:reserva|cita)|tus\s+(?:(?:dos|tres|cuatro)\s+)?(?:reservas|citas))\b`;
/** «your booking», «the appointment», «your haircut appointment», «your two appointments». */
const SUJETO_RESERVA_EN = String.raw`\b(?:(?:your|the)\s+(?:[a-z]+\s+){0,2}?(?:booking|appointment|reservation)|your\s+(?:[a-z]+\s+){0,2}?(?:bookings|appointments|reservations))\b`;
/** «tu corte», «tus dos masajes», «su manicura», «your Friday haircut». */
const SUJETO_SERVICIO_ES = String.raw`\b(?:tu|tus|su)\s+(?:[a-z0-9:]+\s+){0,2}?${UN_SERVICIO}\b`;
const SUJETO_SERVICIO_EN = String.raw`\byour\s+(?:[a-z0-9:]+\s+){0,2}?${UN_SERVICIO}\b`;

/** Otra oración o una condición: el trozo de frase acaba ahí. */
const FIN_DEL_TROZO = String.raw`${OTRA_ORACION.source}|\b(?:si(?!\s*[,;:!])|if|cuando|when|once|en cuanto|una vez)\b`;

/**
 * Lo hecho de una reserva o una cita: «está confirmada», «ha quedado
 * reservada», «está ya hecha», «se ha confirmado».
 */
const RESERVADA_ES = String.raw`(?:(?:ya\s+)?(?:esta|estan|queda|quedan|quedo|quedaron|ha quedado|han quedado|ha sido|han sido|fue|fueron|sigue|siguen|continua|continuan|sigue estando)\s+(?:\w+\s+)?(?:confirmad|reservad|hech|agendad|asegurad|registrad)[ao]s?|(?:ya\s+)?se\s+(?:ha|han)\s+(?:confirmado|reservado|agendado|creado|registrado|realizado|completado|hecho|guardado))\b`;
/** Lo hecho de un servicio («tu corte… está reservado»): sin «hecho», que sería el servicio ya dado. */
const RESERVADO_ES = String.raw`(?:(?:ya\s+)?(?:esta|estan|ha sido|han sido|fue|fueron|sigue|siguen|continua|continuan|sigue estando)\s+${ADVERBIO_ES}(?:confirmad|reservad|agendad|asegurad|registrad)[ao]s?|(?:ya\s+)?se\s+(?:ha|han)\s+(?:confirmado|reservado|agendado))\b`;
const CANCELADA_ES = String.raw`(?:(?:ya\s+)?(?:esta|estan|queda|quedan|quedo|quedaron|ha quedado|han quedado|ha sido|han sido|fue|fueron)\s+(?:\w+\s+)?(?:cancelad|anulad)[ao]s?|(?:ya\s+)?se\s+(?:ha|han)\s+(?:cancelado|anulado|eliminado|borrado))\b`;
const CANCELADO_ES = String.raw`(?:(?:ya\s+)?(?:esta|estan|ha sido|han sido|fue|fueron)\s+${ADVERBIO_ES}(?:cancelad|anulad)[ao]s?|(?:ya\s+)?se\s+(?:ha|han)\s+(?:cancelado|anulado))\b`;
/** «is all set», «has been successfully made», «went through» (no «are booked up»: no tienen hueco). */
const RESERVADA_EN = String.raw`(?:(?:is|are|${HA_SIDO_EN}|was|were)\s+${ADVERBIO_EN}(?:confirmed|booked(?!\s+(?:up|solid|out)\b)|made|set|created|complete|completed|finali[sz]ed|scheduled|reserved|registered|secured|locked in|good to go)|went through|has gone through|was successful|has been successful)\b`;
const RESERVADO_EN = String.raw`(?:is|are|${HA_SIDO_EN}|was|were)\s+${ADVERBIO_EN}(?:confirmed|booked|scheduled|reserved|secured|locked in|good to go|set)\b(?!\s+(?:up|solid)\b)`;
const CANCELADA_EN = String.raw`(?:is|are|${HA_SIDO_EN}|was|were)\s+${ADVERBIO_EN}(?:cancell?ed|removed|deleted)\b`;

/**
 * Un sujeto que nombra la cita, lo que sigue de su trozo de frase (hasta
 * otro sujeto como él, el «;» o el final de la frase) y su verbo.
 */
const enSuTrozo = (sujeto: string, verbo: string): RegExp =>
  new RegExp(
    String.raw`${sujeto}(?:(?!${FIN_DEL_TROZO}|${sujeto})(?:[^.!?;]|(?<=\d)\.(?=\d)))*?\b${verbo}`,
  );

/**
 * Lo mismo con un servicio, salvo el verbo de un inciso: «Además de tu
 * corte de mañana, que ya está reservado, te he preparado la manicura…»
 * habla de paso de otra cita que el chat conoce (ver
 * ENTRE_PIEZAS_O_DE_PASO). Con la reserva («tu reserva del lunes, que ya
 * está confirmada») el patrón de antes ya saltaba, y sigue saltando.
 */
const servicioEnSuTrozo = (sujeto: string, verbo: string): RegExp =>
  enSuTrozo(
    sujeto,
    String.raw`(?<!,\s*(?:que|which|that)\s+(?:(?:ya|already)\s+)?)${verbo}`,
  );

/** Las que se ven en una frase del texto; las demás miran sus tarjetas. */
type TipoDeFrase =
  | 'reserva_hecha'
  | 'cancelacion_hecha'
  | 'cita_confirmada'
  | 'cita_cancelada'
  | 'reserva_cambiada'
  | 'preparada'
  | 'pide_confirmar';

/* Patrones que necesitan algo más que su coincidencia (ver encontradas). */

/**
 * Pretéritos con la forma del subjuntivo («te reservé» y «que te
 * reserve» se escriben igual sin tildes): detrás de «que», «si» o
 * «cuando» no dicen que esté hecho.
 */
const PRETERITOS = new Set<RegExp>();
/** Patrones que ya llevan su negación («ya no está en tu agenda»): no se descartan por ella. */
const CON_SU_NEGACION = new Set<RegExp>();
/**
 * Describen la cita («tu reserva es para…», «tienes tu corte el
 * viernes…», «te esperamos el viernes»): junto a una propuesta y una
 * pregunta para confirmarla, hablan de la propuesta.
 */
const DESCRIPTIVAS = new Set<RegExp>();
/**
 * «Están las dos reservadas», «they're both booked»: con sus citas de
 * sujeto dicen que reservó; con dos horas o dos personas, que no hay
 * hueco (ver losDosSinSerSusCitas).
 */
const DE_LOS_DOS = new Set<RegExp>();
/**
 * «Los dos» sin verbo, al empezar la frase: «Both booked.», «Listo,
 * ambas reservadas para mañana». Solo «Both booked for Friday, then?»
 * seguido de «pulsa Confirmar» no afirma nada (ver losDosEnSuPregunta).
 */
const LOS_DOS_SIN_VERBO = new RegExp(
  String.raw`${TRAS_PAUSA}(both|los dos|las dos|ambos|ambas)\s+((now|already|ya)\s+)?(booked|confirmed|scheduled|reserved|(confirmad|reservad|agendad)[ao]s)${SUELTA}`,
);

const marcar = (conjunto: Set<RegExp>, patron: RegExp): RegExp => {
  conjunto.add(patron);
  return patron;
};

const PATRONES: Record<TipoDeFrase, RegExp[]> = {
  reserva_hecha: [
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(\w+\s+)?(reservado|agendado)\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(booked|reserved)\b/,
    /* «te he apuntado para el viernes» (no «te he apuntado la nota») */
    /\b(te|le|os)\s+(he|hemos)\s+(apuntado|anotado|inscrito)\s+(para|a|al|en|con|hoy|manana|el\s+(dia|lunes|martes|miercoles|jueves|viernes|sabado|domingo))\b/,
    /\b(he|hemos|ya he|te he|ya te he|le he)\s+(guardado|apuntado|anotado|programado)\s+(tu|la|su|una)\s+(cita|reserva)\b/,
    /* «te he cogido hora», «te he dado cita», «te he guardado el hueco» */
    /\b(te|le|os)\s+(he|hemos)\s+(cogido|dado|conseguido|guardado|apartado)\s+((la|el|una|un|tu|su)\s+)?(hora|cita|turno|hueco|plaza)\b/,
    /* «te he hecho la reserva», «he realizado tu reserva», «he creado tu cita» */
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he|os he)\s+(ya\s+)?(hecho|realizado|creado|registrado|completado|tramitado|gestionado|formalizado|cerrado|programado|asegurado|apartado|bloqueado|puesto|fijado|concertado)\s+(la|el|tu|su|una|un|esa|esta|los|las|tus|sus)\s+((nueva|proxima|primera)\s+)?(reservas?|citas?|turnos?)\b/,
    /* «te he confirmado la cita» (no «he confirmado que hay hueco») */
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+confirmado\b(?!\s+(que|si|con|la disponibilidad|disponibilidad|el horario|los horarios|los huecos|el hueco|el precio|los precios|los datos|tus datos))/,
    /* «ya te reservé el corte», «te agendé con Lucía» */
    marcar(
      PRETERITOS,
      /\b(te|le|os)\s+((lo|la|los|las)\s+)?(reserve|agende|apunte|anote|aparte|guarde|programe|registre)\b(?!\s+(que|si)\b)/,
    ),
    /* «te confirmé la cita» (no «te confirmé con Lucía que hay hueco») */
    marcar(
      PRETERITOS,
      /\b(te|le|os)\s+((lo|la|los|las)\s+)?confirme\b(?!\s+(que|si|con|la disponibilidad|disponibilidad|el horario|los horarios|los huecos|el hueco|el precio|los precios|los datos|tus datos)\b)/,
    ),
    marcar(PRETERITOS, /\bya\s+(reserve|agende|confirme|apunte)\b/),
    /* «hice la reserva», «realicé tu cita», «creé la reserva» */
    marcar(
      PRETERITOS,
      /\b((te|le|os)\s+)?(hice|realice|cree|complete|registre|tramite|formalice|gestione|programe|asegure)\s+(la|el|tu|su|una|un)\s+((nueva|proxima)\s+)?(reservas?|citas?|turnos?)\b/,
    ),
    /\b(ive|i have|weve|we have|i just|ive just)\s+confirmed\b(?!\s+(that|whether|if|with|the availability|availability|the price|the prices|the details|your details))/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(scheduled|set up|arranged|secured|made)\s+((your|the|a|an|this|that|new)\s+){0,2}(\w+\s+)?(appointments?|bookings?|reservations?)\b/,
    /* «I've scheduled your haircut», «I've secured your slot» */
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(scheduled|arranged|secured)\s+your\b/,
    /* «I've scheduled you for tomorrow», «I've got you down for 10:00» */
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(scheduled|signed|penciled|pencilled|put|got)\s+you\s+(in|up|down|for|on)\b/,
    /* «I booked you in», «I went ahead and booked your haircut» */
    /\b(i|we)\s+((just|already|also|went ahead and|have|ve)\s+){0,2}(booked|reserved|scheduled)\b(?!\s+(solid|up|out)\b)/,
    /* «I've completed your booking», «I've locked in your appointment» */
    /\b(ive|i have|weve|we have|i|we)\s+((just|already|now|also)\s+)?(made|completed|created|registered|secured|locked in|set up|arranged|finali[sz]ed|placed|confirmed)\s+((your|the|a|an|this|that|new)\s+){0,2}([a-z]+\s+)?(appointments?|bookings?|reservations?|slots?|spots?)\b/,
    /\b(ive|i have|weve|we have|i|we)\s+((just|already)\s+)?locked\s+(it|that|this|them|you)\s+in\b/,
  ],
  cancelacion_hecha: [
    /\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(\w+\s+)?(cancelado|anulado)\b/,
    /\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(cancelled|canceled)\b/,
    /* «he eliminado tu cita», «he borrado tu corte del viernes» */
    new RegExp(
      String.raw`\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(ya\s+)?(eliminado|borrado|quitado|dado de baja)\s+(la|el|tu|su|una|un|esa|esta|los|las|tus|sus)\s+([a-z]+\s+)?(reservas?|citas?|turnos?|${UN_SERVICIO})\b`,
    ),
    /* «ya te cancelé la cita», «te anulé el corte» */
    marcar(
      PRETERITOS,
      /\b(te|le|os)\s+((lo|la|los|las)\s+)?(cancele|anule|elimine|borre)\b/,
    ),
    marcar(PRETERITOS, /\bya\s+(cancele|anule|elimine|borre)\b/),
    /* «I cancelled your Friday appointment» */
    /\b(i|we)\s+((just|already|also|went ahead and)\s+){0,2}(cancelled|canceled)\b/,
    /* «I've removed your appointment» */
    new RegExp(
      String.raw`\b(ive|i have|weve|we have|i|we)\s+((just|already)\s+)?(removed|deleted)\s+(your|the|this|that)\s+([a-z0-9:]+\s+){0,2}?(appointments?|bookings?|reservations?|${UN_SERVICIO})\b`,
    ),
  ],
  cita_confirmada: [
    /* «Tu reserva para el corte del lunes 21 de diciembre a las 10:00 con
       Lucía Fernández está confirmada»: lejos, en su trozo de frase. */
    enSuTrozo(SUJETO_RESERVA_ES, RESERVADA_ES),
    new RegExp(
      `${INICIO}(ya\\s+)?(esta|queda|quedo|ha quedado)\\s+(confirmad[ao]|reservad[ao])\\b`,
    ),
    /\b(reserva|cita)\s+(confirmada|hecha|realizada|completada|creada|agendada|registrada|guardada|asegurada|lista(?!\s+para\s+(confirmar|cancelar|que|reservar)))\b/,
    /(?<!\bsi\s)\bya\s+tienes\s+(tu|la|una)\s+(cita|reserva)\b/,
    /\b(esta|queda|quedo|ha quedado)\s+(reservad[ao]|apartad[ao]|guardad[ao])\s+para\s+(ti|usted|vos)\b/,
    /* El sujeto es el servicio: «tu corte queda reservado», «la manicura
       ha quedado confirmada», «tu manicura está confirmada». */
    /\b(queda|quedan|quedo|quedaron|ha quedado|han quedado)\s+(ya\s+)?(confirmad|reservad|agendad)[ao]s?\b/,
    /* Con lo que sea en medio: «tu corte del viernes a las 10:00 está reservado». */
    new RegExp(
      String.raw`\b(tu|su|tus|sus)\s+${ENTRE}${APOSICION}(ya\s+)?(esta|estan|ha sido|han sido|fue|fueron|sigue|siguen|continua|continuan|sigue estando)\s+${ADVERBIO_ES}(confirmad|reservad|agendad|asegurad|registrad)[ao]s?\b`,
    ),
    /* El servicio de sujeto, lejos: «tu corte de pelo en Demo Centro el
       lunes 21 de diciembre a las 10:00 con Lucía está reservado». */
    servicioEnSuTrozo(SUJETO_SERVICIO_ES, RESERVADO_ES),
    /* «tienes reservada una cita», «tienes asegurada tu cita», «ya tienes hora» */
    new RegExp(
      String.raw`\btienes\s+(ya\s+)?(reservad|confirmad|agendad|asegurad|apartad|guardad)[ao]s?\s+((tu|una|la|el|un)\s+)?(cita|reserva|hora|turno|${UN_SERVICIO})\b`,
    ),
    /\btienes\s+((tu|una|la)\s+)?(cita|reserva)\s+(ya\s+)?(reservad|confirmad|agendad)[ao]\b/,
    /* «ya tienes tu corte reservado para el viernes» */
    new RegExp(
      String.raw`\btienes\s+(ya\s+)?(tu|tus|una|la|el|un|su)\s+${ENTRE}(reservad|confirmad|agendad|asegurad|apartad|guardad)[ao]s?\b`,
    ),
    /(?<!\bsi\s)\bya\s+tienes\s+(hora|cita|turno)\b/,
    /* «tienes cita con Lucía el viernes» (no «si tienes cita…») */
    marcar(
      DESCRIPTIVAS,
      /(?<!\bsi\s)\btienes\s+(una\s+)?cita\s+(con|para|el|la|hoy|manana|a las|este|esta)\b/,
    ),
    /* «mañana a las 10:00 tienes tu corte con Lucía»: con un día o una hora en su frase */
    marcar(
      DESCRIPTIVAS,
      new RegExp(
        String.raw`(?<!\bsi\s)\btienes\s+(tu|tus)\s+(cita|reserva|${UN_SERVICIO})\b`,
      ),
    ),
    marcar(
      DESCRIPTIVAS,
      /\b(tu|su)\s+(proxima\s+)?(cita|reserva)\s+(es|sera)\s+(el|la|para|hoy|manana|a las|este|esta|en)\b/,
    ),
    /* «Quedaste agendada», «has quedado reservado» */
    /\b(quedaste|quedas|quedamos|has quedado)\s+(ya\s+)?(agendad|reservad|apuntad|anotad|inscrit|confirmad|citad)[ao]s?\b/,
    /* «te tengo apuntada», «Lucía te tiene reservado» */
    /\b(te|le|os)\s+(tengo|tenemos|tiene|tienen)\s+(ya\s+)?(apuntad|anotad|agendad|reservad|inscrit|citad)[ao]s?\b/,
    /* «ya quedó tu cita» (no «ya está tu reserva lista para confirmar») */
    /\bya\s+(quedo|queda|esta)\s+(tu|la|su)\s+(cita|reserva)\b(?!\s+(pendiente|sin confirmar|por confirmar|lista|listo|preparad))/,
    /* «Tu reserva está lista: te cortarás el pelo…» (no «lista para
       confirmar» ni «lista para cuando la confirmes»): junto a una
       propuesta y su pregunta, la describe. */
    marcar(
      DESCRIPTIVAS,
      /\b(tu|la|su)\s+(reserva|cita)\s+(ya\s+)?(esta|queda|quedo)\s+(ya\s+)?list[ao]\b(?![^.!?]{0,40}?\b(para\s+(confirmar|cancelar|reservar|que)|(cuando|que|si|en cuanto)\s+((me\s+)?(la|lo)\s+)?(confirm\w*|digas|aceptes|pulses)))/,
    ),
    /* «ya está hecha tu reserva» */
    /\b(esta|queda|quedo)\s+(ya\s+)?(hech|list|realizad|completad|cread|confirmad|reservad|agendad|registrad|asegurad)[ao]s?\s+(tu|la|su|tus|las|sus)\s+(reservas?|citas?)\b(?![^.!?]{0,30}\bpara\s+(confirmar|que\s+(la\s+|lo\s+)?confirmes))/,
    /* «tu cita se ha reservado», «se ha confirmado tu reserva» */
    /\b(reservas?|citas?)\s+(ya\s+)?se\s+(ha|han)\s+(confirmado|reservado|creado|agendado|guardado|registrado|realizado|completado|hecho)\b/,
    /\bse\s+(ha|han)\s+(confirmado|reservado|creado|agendado|guardado|registrado|realizado|hecho)\s+((tu|la|su|tus|las|sus|una|el|un)\s+)?(citas?|reservas?)\b/,
    new RegExp(
      String.raw`\b(tu|su|tus|sus)\s+${ENTRE}(ya\s+)?se\s+(ha|han)\s+(confirmado|reservado|agendado)\b`,
    ),
    /* «se ha reservado tu corte», «se han confirmado el corte y la manicura» */
    new RegExp(
      String.raw`\bse\s+(ha|han)\s+(ya\s+)?(confirmado|reservado|agendado)\s+((tu|la|el|su|tus|las|los|sus)\s+)?${UN_SERVICIO}\b`,
    ),
    /* Los dos a la vez: «están los dos reservados», «ambas quedan
       confirmadas», «tanto el corte como la manicura están reservados». */
    marcar(
      DE_LOS_DOS,
      /\b(estan|quedan|han quedado|siguen)\s+(ya\s+)?(los dos|las dos|ambos|ambas)\s+(ya\s+)?(confirmad|reservad|agendad)[ao]s\b/,
    ),
    marcar(
      DE_LOS_DOS,
      new RegExp(
        String.raw`\b(los dos|las dos|ambos|ambas)\s+(ya\s+)?(estan|quedan|han quedado|han sido|fueron|siguen)\s+${ADVERBIO_ES}(confirmad|reservad|agendad)[ao]s\b`,
      ),
    ),
    /* «Ambas citas ya están reservadas», «los dos servicios quedan confirmados» */
    marcar(
      DE_LOS_DOS,
      new RegExp(
        String.raw`\b(los dos|las dos|ambos|ambas)\s+(citas|reservas|servicios|${UN_SERVICIO})\s+(ya\s+)?(estan|quedan|han quedado|han sido|fueron|siguen)\s+${ADVERBIO_ES}(confirmad|reservad|agendad)[ao]s\b`,
      ),
    ),
    /* Sin verbo, al empezar la frase: «Both booked.», «Listo, ambas
       reservadas para mañana». */
    marcar(DE_LOS_DOS, LOS_DOS_SIN_VERBO),
    new RegExp(
      String.raw`\btanto\s+${ENTRE}como\s+${ENTRE}(ya\s+)?(estan|quedan|han quedado|han sido|fueron|siguen)\s+${ADVERBIO_ES}(confirmad|reservad|agendad)[ao]s\b`,
    ),
    /* Sin verbo, al empezar la frase: «Corte de pelo y manicura
       reservados para mañana» (hasta seis servicios: una lista larga sin
       verbo no se recorre entera desde cada coma). */
    new RegExp(
      String.raw`${INICIO}((el|la|tu|su)\s+)?${UN_SERVICIO}((\s+(y|e)|,)\s+((el|la|tu|su)\s+)?${UN_SERVICIO}){0,5}\s+(ya\s+)?(confirmad|reservad|agendad)[ao]s?\b`,
    ),
    /* «tu cita se agendó», «se realizó la reserva», «tu reserva se hizo bien» */
    /\b(reservas?|citas?|turnos?)\b[^.!?;]{0,40}?\bse\s+(agendo|reservo|confirmo|realizo|hizo|creo|registro|completo|guardo|programo|concreto)\b/,
    /\bse\s+(agendo|reservo|confirmo|realizo|hizo|creo|registro|completo|guardo|programo|concreto)\s+((la|el|tu|su|una|un)\s+)?(reservas?|citas?|turnos?)\b/,
    /* «Perfecto, ya está: corte con Lucía mañana a las 10:00» */
    marcar(
      DESCRIPTIVAS,
      /(?<=^|[.!?¡¿,]\s*)ya esta\s*:(?=[^.!?]*\b\d{1,2}(:\d{2}|\s*(am|pm)))/,
    ),
    /* «your booking has been successfully made», «your booking is
       complete», «your haircut appointment on Monday … has been booked»,
       lejos: «Your reservation for a haircut at Demo Centro on Monday,
       December 21 at 10:00 with Lucia Fernandez is all set». */
    enSuTrozo(SUJETO_RESERVA_EN, RESERVADA_EN),
    /* «your haircut on Friday at 10:00 has been booked», «your spot is
       secured» (no «your stylists are both booked up»: no tienen hueco) */
    new RegExp(
      String.raw`\byour\s+${ENTRE}${APOSICION}(is|are|${HA_SIDO_EN}|was|were)\s+${ADVERBIO_EN}(confirmed|booked|scheduled|reserved|secured|locked in|all set|good to go|set for|set)\b(?!\s+(up|solid)\b)`,
    ),
    /* El servicio de sujeto, lejos: «your haircut at Demo Centro on
       Monday, December 21 at 10:00 with Lucia Fernandez is confirmed». */
    servicioEnSuTrozo(SUJETO_SERVICIO_EN, RESERVADO_EN),
    /* Los dos a la vez: «they are both confirmed», «both appointments
       have been booked» (no «they're both booked up»: no tienen hueco). */
    marcar(
      DE_LOS_DOS,
      new RegExp(
        String.raw`\b(they\s+(are|were|have)|theyre|theyve)\s+(now\s+)?both\s+(been\s+)?(confirmed|booked|scheduled|reserved)\b(?!\s+(up|solid|out)\b)`,
      ),
    ),
    marcar(
      DE_LOS_DOS,
      new RegExp(
        String.raw`\bboth\s+((of\s+)?(them|your|the|these)\s+)?((appointments?|bookings?|reservations?|services?|${UN_SERVICIO})\s+)?(are|were|(have|ve)\s+${ADVERBIO_EN}been)\s+${ADVERBIO_EN}(confirmed|booked|scheduled|reserved)\b(?!\s+(up|solid|out)\b)`,
      ),
    ),
    /\byou(re| are)\s+(all\s+)?(booked|set|scheduled|confirmed|good to go|locked in)\b/,
    /\byou(re| are) in\s*(!|$)/,
    marcar(
      DESCRIPTIVAS,
      /\byour\s+(next\s+)?(appointment|booking)\s+is\s+(on|at|for|tomorrow|today)\b/,
    ),
    marcar(
      DESCRIPTIVAS,
      /(?<!\bif\s)\byou\s+(have|have got|ve got)\s+(an|a|your)\s+(appointment|booking)\s+(on|at|for|with|tomorrow|today|this|next)\b/,
    ),
    /\b(booking|appointment|reservation)\s+confirmed\b/,
    /* «Lucía has you down for 10:00» */
    /\b(has|have|has got|got|ve got)\s+you\s+(down|in|booked|scheduled|pencil+ed)\b/,
    /* «your appointment went through», «Booking done!» */
    /\b(appointments?|bookings?|reservations?|slots?|spots?)\s+(went through|has gone through|is through|was successful|has been successful)\b/,
    /\b(booking|appointment|reservation)\s+(done|complete|completed|made|successful|secured)\b/,
    new RegExp(`${TRAS_PAUSA}all booked\\b(?!\\s+up)`),
    new RegExp(`${INICIO}(its|it is)\\s+(now\\s+)?(confirmed|booked)\\b`),
    new RegExp(
      `${TRAS_PAUSA}(ya\\s+)?(confirmad[ao]|reservad[ao]|agendad[ao]|booked|confirmed|scheduled)${SUELTA}`,
    ),
  ],
  cita_cancelada: [
    /* «Tu cita para el corte del lunes 21 de diciembre a las 10:00 con
       Lucía Fernández ha sido cancelada»: lejos, en su trozo de frase. */
    enSuTrozo(SUJETO_CANCELADA_ES, CANCELADA_ES),
    new RegExp(
      `${INICIO}(ya\\s+)?(esta|queda|quedo|ha quedado)\\s+(cancelad[ao]|anulad[ao])\\b`,
    ),
    /\b(reserva|cita)\s+(cancelada|anulada)\b/,
    /\bcancelacion\s+(hecha|confirmada|completada|realizada)\b/,
    /* «la cancelación está hecha» */
    /\bcancelacion\s+(ya\s+)?(esta|queda|quedo|ha quedado|fue|ha sido)\s+(ya\s+)?(hecha|realizada|completada|confirmada|lista|procesada|tramitada)\b/,
    /\b(queda|quedan|quedo|quedaron|ha quedado|han quedado)\s+(ya\s+)?(cancelad|anulad)[ao]s?\b/,
    new RegExp(
      String.raw`\b(tu|su|tus|sus)\s+${ENTRE}${APOSICION}(ya\s+)?(esta|estan|ha sido|han sido|fue|fueron)\s+${ADVERBIO_ES}(cancelad|anulad)[ao]s?\b`,
    ),
    servicioEnSuTrozo(SUJETO_SERVICIO_ES, CANCELADO_ES),
    /\b(reservas?|citas?)\s+(ya\s+)?se\s+(ha|han)\s+(cancelado|anulado|eliminado|borrado)\b/,
    /\bse\s+(ha|han)\s+(cancelado|anulado|eliminado|borrado)\s+((tu|la|su|tus|las|sus|una|el|un)\s+)?(citas?|reservas?)\b/,
    new RegExp(
      String.raw`\b(tu|su|tus|sus)\s+${ENTRE}(ya\s+)?se\s+(ha|han)\s+(cancelado|anulado)\b`,
    ),
    /* «se ha cancelado tu corte», «se han cancelado tu corte y tu manicura» */
    new RegExp(
      String.raw`\bse\s+(ha|han)\s+(ya\s+)?(cancelado|anulado|eliminado|borrado)\s+((tu|la|el|su|tus|las|los|sus)\s+)?${UN_SERVICIO}\b`,
    ),
    /* Los dos a la vez: «están las dos canceladas», «tanto el corte como la manicura están cancelados». */
    /\b(estan|quedan|han quedado)\s+(ya\s+)?(los dos|las dos|ambos|ambas)\s+(ya\s+)?(cancelad|anulad)[ao]s\b/,
    new RegExp(
      String.raw`\b(los dos|las dos|ambos|ambas)\s+((citas|reservas|servicios|${UN_SERVICIO})\s+)?(ya\s+)?(estan|quedan|han quedado|han sido|fueron)\s+${ADVERBIO_ES}(cancelad|anulad)[ao]s\b`,
    ),
    new RegExp(
      String.raw`\btanto\s+${ENTRE}como\s+${ENTRE}(ya\s+)?(estan|quedan|han quedado|han sido|fueron)\s+${ADVERBIO_ES}(cancelad|anulad)[ao]s\b`,
    ),
    /* Sin verbo, al empezar la frase: «Corte y manicura cancelados». */
    new RegExp(
      String.raw`${INICIO}((el|la|tu|su)\s+)?${UN_SERVICIO}((\s+(y|e)|,)\s+((el|la|tu|su)\s+)?${UN_SERVICIO}){0,5}\s+(ya\s+)?(cancelad|anulad)[ao]s?\b`,
    ),
    /* «se canceló tu cita», «tu cita se anuló» */
    new RegExp(
      String.raw`\bse\s+(cancelo|anulo|elimino|borro)\s+((la|el|tu|su|una|un)\s+)?([a-z]+\s+)?(reservas?|citas?|turnos?|${UN_SERVICIO})\b`,
    ),
    /\b(reservas?|citas?|turnos?)\b[^.!?;]{0,40}?\bse\s+(cancelo|anulo|elimino|borro)\b/,
    /* «tu cita del viernes ya no está en tu agenda», «ya no tienes cita el viernes» */
    marcar(
      CON_SU_NEGACION,
      /\bya no (esta|estan|aparece|aparecen|figura|figuran)\s+en\s+(tu|su)\s+(agenda|calendario|lista|reservas|citas)\b/,
    ),
    marcar(
      CON_SU_NEGACION,
      /\bya no tienes\s+((la|tu|esa|esta)\s+(cita|reserva)|(cita|reserva)\s+(el|para|con|a las|hoy|manana|este|esta))\b/,
    ),
    marcar(
      CON_SU_NEGACION,
      /\byou no longer have\s+((an?|the|your|that|this)\s+)?(appointment|booking|reservation)\b/,
    ),
    marcar(
      CON_SU_NEGACION,
      /\b(is|are)\s+no longer\s+(booked|scheduled|reserved|on)\b/,
    ),
    enSuTrozo(SUJETO_RESERVA_EN, CANCELADA_EN),
    new RegExp(
      String.raw`\byour\s+${ENTRE}${APOSICION}(is|are|${HA_SIDO_EN}|was|were)\s+${ADVERBIO_EN}(cancelled|canceled|removed|deleted)\b`,
    ),
    servicioEnSuTrozo(SUJETO_SERVICIO_EN, CANCELADA_EN),
    new RegExp(
      String.raw`\b(they\s+(are|were|have)|theyre|theyve)\s+(now\s+)?both\s+(been\s+)?(cancelled|canceled|removed|deleted)\b`,
    ),
    new RegExp(
      String.raw`\bboth\s+((of\s+)?(them|your|the|these)\s+)?((appointments?|bookings?|reservations?|services?|${UN_SERVICIO})\s+)?(are|were|(have|ve)\s+${ADVERBIO_EN}been)\s+${ADVERBIO_EN}(cancelled|canceled|removed|deleted)\b`,
    ),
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
    new RegExp(
      String.raw`\b(he|hemos|te he|te hemos|ya he|ya te he|le he|ya le he)\s+(\w+\s+)?(actualizado|cambiado|modificado|movido|reprogramado|ajustado|pasado(?!\s+manana)|trasladado|adelantado|retrasado)\s+((la|el|los|las|tu|su|tus|sus|esa|esta|una)\s+)?((hora|dia|fecha|profesional|servicio|turno|propuesta)\s+(de|del)\s+((la|el|tu|su|una)\s+)?)?((proxima|nueva)\s+)?(reservas?|citas?|${UN_SERVICIO})\b`,
    ),
    new RegExp(
      String.raw`\b(tu|la|su|esa|esta)\s+((proxima|nueva)\s+)?(reserva|cita|${UN_SERVICIO})\b[^.!?]{0,60}?\b(esta|queda|quedo|ha quedado|ha sido|fue)\s+(\w+\s+)?(actualizad[ao]|cambiad[ao]|modificad[ao]|movid[ao]|reprogramad[ao]|trasladad[ao]|adelantad[ao]|retrasad[ao])\b`,
    ),
    /* «tu cita ahora es el viernes a las 11:00» */
    /\b(tu|su)\s+((proxima|nueva)\s+)?(cita|reserva)\s+ahora\s+(es|sera)\b/,
    /* «te cambié la cita al sábado» */
    marcar(
      PRETERITOS,
      new RegExp(
        String.raw`\b(te|le|os)\s+(cambie|movi|pase|traslade|adelante|retrase|reprograme|modifique)\s+((la|el|tu|su)\s+)?((hora|dia|fecha)\s+(de|del)\s+((la|el|tu|su)\s+)?)?(reservas?|citas?|${UN_SERVICIO})\b`,
      ),
    ),
    new RegExp(
      String.raw`\b(ive|i have|weve|we have|i just|ive just)\s+(\w+\s+)?(updated|changed|modified|moved|rescheduled|amended)\s+((your|the|this|that)\s+)?((time|day|date|professional|service)\s+(of|for)\s+((your|the)\s+)?)?((next|new)\s+)?([a-z0-9:]+\s+){0,2}?(bookings?|appointments?|reservations?|${UN_SERVICIO})\b`,
    ),
    /* «I moved your Wednesday appointment to Saturday» */
    new RegExp(
      String.raw`\b(i|we)\s+((just|already|went ahead and)\s+){0,2}(moved|changed|rescheduled|updated|modified)\s+(your|the|this|that)\s+((time|day|date)\s+(of|for)\s+((your|the)\s+)?)?([a-z0-9:]+\s+){0,2}?(bookings?|appointments?|reservations?|${UN_SERVICIO})\b`,
    ),
    new RegExp(
      String.raw`\b(your|the)\s+([a-z0-9:]+\s+){0,2}?(booking|appointment|reservation|${UN_SERVICIO})\b[^.!?]{0,60}?\b(is|has been|was)\s+(now\s+)?(updated|changed|modified|moved|rescheduled)\b`,
    ),
    /\byour\s+(booking|appointment|reservation)\s+(is now|now is)\s+(on|at|for|with)\b/,
    /* «Cambio hecho: mañana a las 10:00», «el cambio está confirmado», «ya está
       cambiada», «tu corte pasa a mañana»: se reservó otra y la de antes
       sigue en pie. */
    /\b(cambio|change)\s+(ya\s+)?((esta|queda|ha quedado|is|has been)\s+((ya|now)\s+)?)?(hecho|realizado|completado|confirmado|done|made|completed?|confirmed)\b/,
    /\b(ya|todo|listo|hecho|its|it is|all)\s*[,:]?\s+(ya\s+)?((esta|queda|quedo|ha quedado|now)\s+)?(cambiad[ao]|movid[ao]|reprogramad[ao]|changed|moved|rescheduled)\b/,
    new RegExp(
      String.raw`\b(tu|la)\s+(cita|reserva|${UN_SERVICIO})\s+(ya\s+)?pasa\s+(al?|para)\b`,
    ),
  ],
  preparada: [
    /\b(he|hemos|te he|te hemos|le he|ya he|ya te he)\s+(\w+\s+){0,2}preparad[oa]s?\b/,
    /\b(esta|estan|queda|quedan|quedo|tienes|tiene|tengo)\s+(\w+\s+)?preparad[oa]s?\b/,
    /\b(ha|han)\s+sido\s+preparad[oa]s?\b/,
    /\bse\s+(ha|han)\s+preparado\b/,
    /\b(dejo|dejamos|te dejo)\s+(\w+\s+){0,3}preparad[oa]s?\b/,
    /* «te lo he dejado listo», «te dejo todo listo», «ya te dejé la cita
       lista» (no «la lista»; «listo para reservar» habla de elegir hora,
       no de una reserva preparada) */
    /\b(he|hemos)\s+dejado\s+(\w+\s+){0,2}?(?<!\b(la|una|esta|esa|tu|su|mi)\s)list[oa]s?\b/,
    /\b(dejo|dejamos|deje)\s+(\w+\s+){0,2}?(?<!\b(la|una|esta|esa|tu|su|mi)\s)list[oa]s?\b(?!\s+para\s+reservar)/,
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
    /* «Dime que sí y lo reservo», «Just say yes and I'll book it» */
    /\b(dime|dimelo|dinos|di|responde|contesta)\s+(que\s+)?si\b,?\s+(y\s+)?(te\s+)?(lo|la|los|las)\s+(confirmo|reservo|cancelo|anulo|dejo reservad[ao]s?)\b/,
    /\b(just\s+)?(say|tell me)\s+yes\b,?\s+(and\s+)?(i will|ill|i can|well|we will)\s+(confirm|book|cancel|lock)\b/,
    /* Sin «?»: «Please confirm if you would like me to book…», «Let me
       know if you want me to confirm…», «Dime si quieres que la
       confirme», «Confírmame si…». Ofrecer reservar («dime si quieres que
       te reserve…») no pide confirmar nada. */
    /* No lo es ofrecer elegir una de varias («dime si quieres que cancele
       alguna», «…cualquiera de ellas», «…una de ellos», «…with
       cancelling any of them»), ofrecer buscar («…to
       proceed with searching», un «…to proceed.» sin nada detrás) ni
       «please confirm that you'll be able to attend». */
    /\bplease\s+confirm\s+(if|that|whether)\b(?!\s+(youll|you will|you can|youre|you are)\s+(be able to\s+)?(attend|make it|come|be there)\b)/,
    /\b(let me know|tell me)\s+if\s+(you\s+(want|would like)|youd like)\s+(me\s+)?to\s+(confirm\b|(proceed|go ahead)\b(?!\s*([.!]|$)))(?![^.!?]{0,40}\b(any|one of|which|search\w*|look\w*)\b)/,
    /\b(dime|dimelo|avisame)\s+si\s+quieres\s+que\s+((te|se|la|lo|las|los)\s+){0,2}(confirme|cancele|anule)\b(?!\s+(alguna|alguno|algunas|algunos|otra|otro|cual|cualquiera|cualquier|ninguna|ninguno)\b)(?![^.!?]{0,30}?\bde\s+(ellas|ellos)\b)/,
    /\bconfirmame\s+(si|que)\b/,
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

/** Dicen que lo acaba de hacer: en una pregunta o tras un «si» no afirman. */
const DE_ACCION = new Set<TipoAfirmacion>([
  'reserva_hecha',
  'cancelacion_hecha',
  'reserva_cambiada',
]);

/**
 * El «si» de una condición. Sin tildes, «Sí, tu cita está confirmada»
 * también lleva «si»: seguido de una coma o de una exclamación es un
 * «sí» que contesta, no una condición.
 */
const SI_CONDICIONAL = String.raw`si(?!\s*[,;:!])`;
const SI_O_CUANDO = new RegExp(
  String.raw`\b(${SI_CONDICIONAL}|if|cuando|when)\b`,
);

/**
 * «Si confirmas, tu cita queda reservada», «once you tap Confirm…», «al
 * pulsar Confirmar…», «tap Confirm and you're booked»: lo que pasará con
 * su «sí», no lo que ya ha pasado.
 */
const CONDICION = new RegExp(
  [
    String.raw`\b(${SI_CONDICIONAL}|cuando|en cuanto|una vez|mientras|hasta que|if|when|once|after|as soon as|until)\b[^.!?]{0,50}?\b(confirm\w*|pulsa|pulsas|pulses|pulse|toca|tocas|toques|toque|tap|taps|press|presses|digas|dices|dice|say yes|says yes|aceptas|aceptes|acepta)\b`,
    String.raw`\b(al|tras|despues de|luego de|antes de|after|before)\s+(pulsar|tocar|darle|dar|confirmar|aceptar|presionar|tapping|pressing|confirming|accepting)\b`,
    String.raw`\b(pulsa|toca|dale|presiona|pincha|tap|press|hit|click)\s+(\w+\s+){0,3}?(confirm\w*)\b[^.!?]{0,12}?\b(y|and)\b`,
  ].join('|'),
);

/**
 * «Lucía te espera mañana», «te esperamos el viernes», «see you on
 * Friday»: dice que la cita existe. Solo con un día o una hora en su
 * frase («te espero ahí» no dice nada).
 */
const TE_ESPERA = new RegExp(
  String.raw`\b((te|le|os)\s+(espera|esperan|esperamos|espero|veo|vemos)|nos vemos|(will|ill|well|shell|hell|they will|she will|he will|we will)\s+see you|see you\s+(on|at|tomorrow|today|then|this|next|${[...DIA_DE_LA_SEMANA.keys()].join('|')})|looking forward to seeing you)\b`,
);

/**
 * El sujeto no es su cita: una hora o un hueco («tu hora favorita ya
 * está reservada», «las 10:00 ya están reservadas», «your usual time is
 * booked»), la agenda del negocio, un recordatorio, su cuenta o un pago.
 */
const SUJETO_AJENO =
  /\b((hora|horas|hueco|huecos|turno|time|times|slot|slots|spot)\s+(favorit[ao]s?|preferid[ao]s?|habitual(es)?|de siempre|usual|preferred|favou?rite|regular|normal)|(usual|preferred|favou?rite|regular|normal|habitual)\s+(time|slot|spot|hour)s?|agenda|calendario|horario|schedule|calendar|perfil|cuenta|pago|correo|email|telefono|payment|account|profile|phone|reminder|recordatorio|aviso|notificacion|notification|alarm|alarma|resumen|summary|propuesta|proposal|busqueda|search)\b|^\s*((las|la|the)\s+)?\d{1,2}(:\d{2})?\s/;

/**
 * Habla de las citas en general, no de la suya: «las citas que reservas
 * en Bookmy quedan confirmadas al momento».
 */
const GENERICO =
  /\b((las|los|todas las)\s+(citas|reservas)\s+que|(bookings|appointments)\s+(that|you make)|normalmente|siempre|generalmente|usually|always|normally)\b/;

/* ── «¿La confirmo?» dentro de una pregunta ───────────────────
   Cuenta si lo que pide confirmar es una reserva, una cita, una
   cancelación o la propuesta, o si «¿lo confirmo?» va detrás de los
   datos de una reserva (una frase de cómo se paga o una pregunta corta
   en medio no cuentan). Una pregunta para aclarar algo («¿me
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

/** «¿Procedo con la reserva?», «Shall I make the booking?»: dice qué, cuenta siempre. */
const RESERVAR_SIN_DUDA =
  /\b(procedo|procedemos)\s+(con\s+)?(la|el|tu|esta|esa)\s+(reserva|cita|cancelacion)\b|\b(hago|realizo|creo|tramito|formalizo|cierro|completo)\s+(la|el|tu|esta|esa)\s+(reserva|cita|cancelacion)\b|\b(make|finali[sz]e|complete|place|lock in|go ahead with|proceed with)\s+(the|your|this|that)\s+(booking|appointment|reservation|cancellation)\b/;

/**
 * «¿Lo confirmas?», «¿Te lo reservo?», «Shall I book you in?»: sin decir
 * qué. Cuentan detrás de los datos de una reserva. «Confirmar» o
 * «reservar»: reservar algo que la tarjeta deja elegir (unas opciones,
 * unos huecos) aún no es una propuesta.
 */
const PIDE_SIN_DECIR_QUE: Array<[RegExp, 'confirmar' | 'reservar']> = [
  [
    /\b(la|lo|las|los|me la|me lo|te la|te lo|se la|se lo|nos la|nos lo)\s+confirm\w*/,
    'confirmar',
  ],
  /* «¿Confirmo?», «Confirm?»; no «¿está confirmada?», que pregunta cómo está. */
  [/\bconfirm(o|as|a|amos|ais|ar|e)?\s*\?/, 'confirmar'],
  [/\bconfirm\s+(it|this|that|them)\b/, 'confirmar'],
  [/\b((te|se)\s+)?(lo|la|los|las)\s+reserv(o|amos|e|emos)\b/, 'reservar'],
  [/\b(reserv|agend)(o|amos)\s*\?/, 'reservar'],
  [/\b(book|reserve)\s+(it|them|this|that)\b/, 'reservar'],
  [/\bbook\s+(you|u)\s+(in|for|on)\b/, 'reservar'],
  [/\block\s+(it|this|that|them)\s+in\b/, 'reservar'],
  [
    /\b(lo|la|los|las)\s+(dejamos|dejo)\s+(reservad|confirmad|agendad)[ao]s?\b/,
    'reservar',
  ],
  [/\b(shall|should|can|may)\s+(i|we)\s+(go ahead|proceed)\b/, 'reservar'],
];

/** «¿Confirmo la manicura del viernes a las 10:00?»: los datos van detrás. */
const CONFIRMO_ALGO = /\bconfirm(o|amos)\s+(el|la|los|las|tu|tus)\s+[a-z]+/;

/**
 * Lo que pide reservar es un extra («¿te reservo también…?», «¿la reservo
 * junto con el corte?», «both services»): no es la propuesta.
 */
const PIDE_OTRO_SERVICIO =
  /\b(tambien|ademas|junto con|junto al|junto a la|a la vez|seguid[ao] de|also|as well|too|together with|along with|right after)\b|\b(ambos|ambas|los dos|las dos|both)\b/;

/** Habla de una reserva, una cita, una cancelación o la propuesta. */
const DE_RESERVAS =
  /\b(reserv\w*|book(?!my)\w*|agend\w*|cancel\w*|anul\w*|citas?|appointments?|propuestas?|resumen|summary)\b/;

/** Lo mismo, solo los nombres: «¿te la reservo a las 16:30?» no nombra ninguna. */
const UNA_RESERVA_NOMBRADA =
  /\b(reservas?|citas?|cancelacion(es)?|anulacion(es)?|propuestas?|resumen|bookings?|appointments?|reservations?|cancellations?|summary|proposal)\b/;

/** Cómo se paga o un recordatorio: entre los datos y la pregunta, no cuenta. */
const DE_PAGO_O_AVISO =
  /\b(se paga|pagas|pagaras|pago en|el pago|pay at|pay in|youll pay|you will pay|you pay|payment|recordatorio|te avisaremos|te avisamos|te recordaremos|reminder|well remind|we will remind|te llegara)\b/;

export function normalizarTexto(texto: string): string {
  return (
    texto
      /* «10 a.m. See you» → «10 am. See you»: el punto de «a.m.» no corta la frase. */
      .replace(/\b([aApP])\.\s?[mM]\.(?=\s+[A-ZÁÉÍÓÚÑ¿¡])/g, '$1m.')
      .replace(/\b([aApP])\.\s?[mM]\./g, '$1m')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[’‘`´']/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * El trozo de la frase que va antes de `indice`, desde la última pausa o
 * la última palabra que empieza otra oración («porque», «but»…).
 */
function antesEnLaFrase(texto: string, indice: number): string {
  const antes = texto.slice(Math.max(0, indice - 40), indice);
  /* Los dos puntos o el punto de una hora («10:00», «9.30») no son una pausa. */
  let corte = -1;
  for (let i = antes.length - 1; i >= 0; i--) {
    const c = antes[i];
    if (!',.;:!?¡¿'.includes(c)) continue;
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
    /* «ya no está en tu agenda» lleva su negación: se mira solo lo de antes. */
    const mirar = CON_SU_NEGACION.has(patron)
      ? antesEnLaFrase(texto, indice)
      : `${antesEnLaFrase(texto, indice)} ${m[0]}`;
    if (NEGACION.test(mirar)) continue;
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

const esPregunta = (frase: string) => frase.trimEnd().endsWith('?');

/** ¿Es una pregunta lo que rodea a `indice`? («¿tienes cita…?», «is it booked?») */
function enPregunta(t: string, frase: Frase, indice: number): boolean {
  if (!esPregunta(frase.texto)) return false;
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
   y lo enseña su tarjeta. Unas opciones o unos huecos valen con su
   tarjeta en esta respuesta o en una anterior (siguen en la memoria);
   un botón, con la tarjeta que lo trae; la ficha, la carta, el mapa o
   los precios, con la tarjeta de la sede o de las opciones de ahora.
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

/** Lo que enseñan unas opciones o unos huecos (también los de un turno anterior). */
const COSA_DE_OPCIONES =
  /^(opciones|alternativas|huecos|horarios?|horas|disponibilidad|sitios|lugares|locales|centros|salones|peluquerias|barberias|esteticas|clinicas|spas|sugerencias|recomendaciones|servicios|tratamientos|profesionales|seleccion|lista|listado|options|alternatives|slots|times|hours|availability|places|venues|salons|hairdressers|barbers|barbershops|clinics|suggestions|recommendations|services|treatments|professionals|shortlist|selection|list)$/;
/** Un botón o un enlace: lo trae su tarjeta. */
const COSA_DE_BOTON =
  /^(boton|botones|enlaces?|pantallas?|accesos?|atajos?|buttons?|links?|screens?|pages?|access|shortcuts?)$/;
/** La ficha de un negocio: la enseñan la tarjeta de la sede o las opciones de ahora. */
const COSA_DE_FICHA =
  /^(fichas?|perfil|perfiles|negocios?|sedes|mapa|carta|menu|precios|tarifas|informacion|info|detalles|datos|profiles?|business(es)?|map|prices|rates|details|information|data)$/;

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

interface LoPreparado {
  que: Preparado;
  /** 'otra': la palabra de lo preparado («boton», «opciones»…), o 'citas' para «el resumen de tus citas» */
  cosa?: string;
}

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
function loPreparado(t: string, frase: Frase, m: Coincidencia): LoPreparado {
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
      return { que: 'relativa' };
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
      if (suyas) return { que: 'suyas' };
      /* «el resumen de tus citas»: lo enseña la tarjeta de sus citas. */
      if (/^(resumen|summary)$/.test(p) && DE_SUS_CITAS.test(resto)) {
        return { que: 'otra', cosa: 'citas' };
      }
      return { que: 'reserva' };
    }
    if (NEUTRAS.test(p)) {
      const califica = CALIFICA.exec(resto);
      if (!califica) continue;
      if (DE_SUS_CITAS.test(resto)) return { que: 'otra', cosa: 'citas' };
      return ES_UNA_RESERVA.test(resto.slice(califica[0].length))
        ? { que: 'reserva' }
        : { que: 'otra', cosa: p };
    }
    if (PREPARADO_OTRA_COSA.test(p)) {
      if (Y_UNA_RESERVA.test(resto)) return { que: 'reserva' };
      if (DE_SUS_CITAS.test(resto)) return { que: 'otra', cosa: 'citas' };
      /* «los huecos para tu cita» son huecos; «las opciones de tu cita», la cita. */
      return DE_UNA_RESERVA.test(resto)
        ? { que: 'reserva' }
        : { que: 'otra', cosa: p };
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
        return { que: 'reserva' };
      }
    }
  }
  /* No nombra nada conocido: otra cosa solo si nombra una cosa («tres
     peluquerías», «la disponibilidad de Lucía») sin datos de una reserva. */
  if (deEstado) return { que: null };
  const antes = palabras.filter((w) => w.i + w.p.length <= m.indice);
  if (PRONOMBRE.test(antes.at(-1)?.p ?? '')) return { que: null };
  const cosa = detras.map((k) => palabras[k].p).find((p) => !DE_PASO.test(p));
  if (!cosa || NO_ES_UNA_COSA.test(cosa)) return { que: null };
  return llevaDatosDeReserva(t.slice(inicio, fin))
    ? { que: null }
    : { que: 'otra', cosa };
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
): ({ m: Coincidencia } & LoPreparado) | null {
  const todas = PATRONES.preparada
    .flatMap((patron) => [...coincidencias(t, patron)])
    .sort((a, b) => a.indice - b.indice)
    .slice(0, MAX_PREPARADAS);
  const rango = (que: Preparado) =>
    que === 'otra' ? 2 : que === 'suyas' ? 1 : 0;
  let mejor: ({ m: Coincidencia } & LoPreparado) | null = null;
  for (const m of todas) {
    const lo = loPreparado(t, fraseDe(frases, m.indice), m);
    if (lo.que === 'relativa') continue;
    if (!mejor || rango(lo.que) < rango(mejor.que)) mejor = { m, ...lo };
    if (rango(lo.que) === 0) break;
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

/**
 * Una frase que solo dice hasta cuándo se puede cancelar («Puedes
 * cancelar gratis hasta 24 horas antes», «You can cancel for free up to
 * 24 hours before») es un aviso de la reserva: no dice que se hable de
 * una cancelación.
 */
const AVISO_DE_CANCELAR =
  /^(recuerda que\s+)?(puedes|podras|se puede|you can|you may)\s+(cancelar\w*|anular\w*|cancel)\b[^.!?]*\b(hasta|antes|gratis|up to|before|free)\b/;

/**
 * De qué habla el texto entero, sin los avisos de hasta cuándo se puede
 * cancelar. Con el corte preparado y «Puedes cancelar gratis hasta 24
 * horas antes. ¿Lo confirmo?», habla de la reserva.
 */
function sobreDelTexto(frases: Frase[]): Sobre | null {
  return sobreQue(
    frases
      .map((f) => f.texto.trim())
      .filter((f) => !AVISO_DE_CANCELAR.test(f))
      .join(' '),
  );
}

/** De qué habla: primero la frase; si no lo dice, el texto entero. */
function sobreEn(frases: Frase[], indice: number): Sobre | null {
  return sobreQue(fraseDe(frases, indice).texto) ?? sobreDelTexto(frases);
}

/** Cuántas palabras tiene un trozo. */
const palabrasDe = (texto: string) => (texto.match(/[a-z0-9]+/g) ?? []).length;

/**
 * La frase con los datos de la reserva que va antes de la pregunta `k`.
 * Se salta (hasta tres frases atrás) una de cómo se paga o un
 * recordatorio sin hora ni precio («Se paga en el local.») y una pregunta
 * corta («¿Te parece bien?»); otra pregunta corta el enunciado.
 */
function enunciadoAntes(frases: Frase[], k: number): string {
  for (let j = k - 1; j >= Math.max(0, k - 3); j--) {
    const frase = frases[j].texto;
    if (esPregunta(frase)) {
      if (palabrasDe(frase) <= 5) continue;
      return '';
    }
    if (
      DE_PAGO_O_AVISO.test(frase) &&
      horasEn(frase).length === 0 &&
      !UN_PRECIO.test(frase)
    ) {
      continue;
    }
    return frase;
  }
  return '';
}

/**
 * ¿Pide la pregunta `k` que confirme una reserva o una cancelación? Y
 * cómo: 'confirmar' (confirmar algo) o 'reservar' (reservar algo, que con
 * unas opciones o unos huecos en pantalla aún no es una propuesta).
 * «¿Lo confirmo?» sin decir qué cuenta si va detrás de los datos de una
 * reserva («Corte con Lucía mañana a las 10:00 por 18 €.») o de una
 * reserva nombrada.
 */
function preguntaPideConfirmar(
  frases: Frase[],
  k: number,
): 'confirmar' | 'reservar' | null {
  /* Sin lo que pregunta cómo está (con espacios: los índices no se mueven). */
  const pregunta = frases[k].texto.replace(COMO_ESTA, (x) =>
    ' '.repeat(x.length),
  );
  if (coincide(pregunta, CONFIRMAR_RESERVA)) return 'confirmar';
  const que = CONFIRMAR_QUE.exec(pregunta);
  if (que && coincide(pregunta, CONFIRMAR_QUE)) {
    return RESERVAR_O_CANCELAR.test(que[2]) ? 'confirmar' : null;
  }
  if (coincide(pregunta, CONFIRMAR_LAS_DOS)) return 'confirmar';
  if (PIDE_UN_DATO.test(pregunta)) return null;
  const extra = PIDE_OTRO_SERVICIO.test(pregunta);
  if (coincide(pregunta, RESERVAR_SIN_DUDA) && !extra) return 'reservar';
  const enunciado = enunciadoAntes(frases, k);
  const algo = coincide(pregunta, CONFIRMO_ALGO);
  if (algo && llevaDatosDeReserva(pregunta.slice(algo.indice))) {
    return 'confirmar';
  }
  for (const [patron, como] of PIDE_SIN_DECIR_QUE) {
    const m = coincide(pregunta, patron);
    if (!m) continue;
    /* «¿Te reservo también la manicura?», «book both services»: un extra. */
    if (como === 'reservar' && extra) return null;
    const antes = pregunta.slice(0, m.indice);
    return llevaDatosDeReserva(`${enunciado} ${antes}`) ||
      DE_RESERVAS.test(enunciado) ||
      UNA_RESERVA_NOMBRADA.test(pregunta)
      ? como
      : null;
  }
  return null;
}

/** Habla de la propuesta: «el resumen», «the new summary». */
const DE_LA_PROPUESTA = /\b(propuestas?|resumen|summary|proposal)\b/;

/** Lo que va detrás de «he cambiado…» / «I've moved…». */
const LO_CAMBIADO =
  /(?:actualizad|cambiad|modificad|movid|reprogramad|ajustad|pasad|trasladad|adelantad|retrasad)o\s+(.*)$|(?:updated|changed|modified|moved|rescheduled|amended)\s+(.*)$/;

/** «la reserva», «la hora de la reserva», «el corte», «the time of your booking». */
const LA_PROPUESTA_CAMBIADA = new RegExp(
  String.raw`^((la|el|tu|su|esta|esa|the|your|this|that)\s+)?((hora|dia|fecha|profesional|servicio|time|day|date|professional|service)\s+(de|del|of|for)\s+((la|el|tu|su|the|your)\s+)?)?(reserva|booking|reservation|${UN_SERVICIO})$`,
);

/**
 * ¿Puede ser la propuesta lo cambiado? Sí: «la propuesta», «el resumen»,
 * «la reserva» o algo de ella («la hora de la reserva», «the time of your
 * booking») junto al verbo. No: «tu cita», «your appointment» o «tu
 * reserva del viernes» (una que ya existe).
 */
function puedeSerLaPropuesta(t: string, m: Coincidencia): boolean {
  const lo = LO_CAMBIADO.exec(m.texto);
  if (!lo) return false;
  const objeto = (lo[1] ?? lo[2] ?? '').trim();
  if (/\b(propuestas?|resumen|summary|proposal)\b/.test(objeto)) return true;
  if (!LA_PROPUESTA_CAMBIADA.test(objeto)) return false;
  return !/^\s+(del|de la|de las|de hoy|de manana|de este|de esta|for|on|from)\b/.test(
    t.slice(m.indice + m.texto.length),
  );
}

/** Una prueba que se da por hecha: «la reserva es simulada», «no se ha creado ninguna cita». */
const ES_SIMULADA =
  /\b(no se ha (creado|hecho|guardado) ningun\w* (cita|reserva)|no se crea de verdad|no se ha creado (nada )?de verdad|(reserva|cita) (es )?simulada|es simulada|simulated (booking|appointment)|(booking|appointment) (was|is) simulated|no real (appointment|booking) was (made|created))/;
const COMO_HECHA =
  /\b((esta|queda|quedo|ha quedado)\s+(todo\s+)?(listo|lista|preparad[ao]|hech[ao]|completad[ao])|todo (esta )?listo|ha sido preparad[ao]|(he|te he|hemos) (preparado|completado)|all set|is ready|has been prepared|(is|its) done|(booking|appointment|reservation) done|hecha|done)\b/;

interface Encontrada {
  a: Afirmacion;
  indice: number;
  /** reserva_cambiada: lo cambiado puede ser la propuesta */
  cambio?: boolean;
  /** describe una cita («tu reserva es para…»): con una propuesta y su pregunta, es la propuesta */
  descriptiva?: boolean;
  /** pide_confirmar: confirmar algo o reservar algo (ver preguntaPideConfirmar) */
  pide?: 'confirmar' | 'reservar';
  /** preparada de otra cosa: lo preparado («boton», «opciones», «citas»…) */
  cosa?: string;
}

/* ── «They're both booked»: ¿sus citas, o dos horas o dos personas? ──
   Con sus citas o sus servicios de sujeto («los dos», «your haircut
   and manicure… both») dicen que reservó. Con dos horas o dos
   profesionales («I checked 10:00 and 10:30, but they're both booked»,
   «Lucía y Paula están las dos reservadas a esa hora») dicen que no hay
   hueco. El sujeto se busca antes en su frase y luego en la de antes.
   Una señal de hecho cuenta siempre, antes que el sujeto: «Done!»,
   «Perfecto», «great news», «listo», «all set», «¡reservados!» o un día
   y una hora detrás («booked for tomorrow at 10:00»). «Ya» y «already»
   cuentan después del sujeto («esas horas ya están reservadas» habla de
   horas) y solo hasta el final de la afirmación: «Both have been booked
   already. Shall I look at another day?» puede ser un hueco ocupado.
   Sin nada de eso, dice que no hay sitio solo si ofrece otro hueco en su
   frase o en la siguiente: otra hora, otro día, otro momento o un hueco
   libre. Un cierre de siempre no lo ofrece: «Shall I look up anything
   else?», «¿algo más?», un recordatorio, «para la próxima». Tampoco un
   hueco para otro servicio o para otra persona («¿Te miro otro día para
   la pedicura?», «another time for your daughter?»): lo que da por
   reservado sigue siendo lo suyo.
   Y con una propuesta de reserva viva (su resumen en esta respuesta o la
   pendiente), «los dos» es lo preparado. Sin buscar huecos en esta
   respuesta, siempre: sin buscar no sabe qué horas están ocupadas.
   Buscando, salvo con dos horas o dos personas nombradas antes, en su
   frase o en la de antes: la oferta de otro hueco ya no cuenta (ver
   losDosConPropuesta). */
const DE_SUS_CITAS_O_SERVICIOS = new RegExp(
  String.raw`\b(tus?|your|citas?|appointments?|reservas?|bookings?|reservations?|servicios?|services?|${UN_SERVICIO})\b`,
);
const HORAS_O_PERSONAS =
  /\b\d{1,2}:\d{2}\b|\b(horas?|times?|slots?|huecos?|profesionales|estilistas?|stylists?|peluquer[oa]s?)\b/;
/**
 * Dos personas por su nombre: «con Lucía y Paula», «with Lucía Fernández
 * and Paula», o los dos nombres solos delante («Lucía y Paula están las
 * dos reservadas», «Lucía and Paula?»).
 */
const DOS_NOMBRES =
  /\b(?:con|with)\s+[a-z]+(?:\s+[a-z]+)?\s+(?:y|e|and)\s+[a-z]+\b|(?:^|[,:;¿])\s*[a-z]+\s+(?:y|e|and)\s+[a-z]+[\s?]*$/;
/**
 * Con lo preparado y una búsqueda, dos nombres solo son dos personas
 * ocupadas si la frase de «los dos» dice una hora («a las nueve»), un
 * rato del día o un «pero» («Both booked at 9:00, but 10:00 is free»).
 * «I've set it up with Lucía and Paula. Both are booked for Friday!»
 * habla de lo preparado (en la revisión de la 10e pasaba).
 */
const OCUPADAS_CUANDO = new RegExp(
  [
    String.raw`\b\d{1,2}:\d{2}\b|\ba las \d{1,2}\b`,
    String.raw`\b(a|antes de|hasta|desde) las (una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b`,
    String.raw`\b(at|before|until|till|from|after) (one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b`,
    String.raw`\b(pero|but|tarde|morning|afternoon|evening|primera hora|first thing)\b|\b(la|esta|una) manana\b`,
  ].join('|'),
);
const horasOPersonas = (x: string, nombres = true): boolean =>
  HORAS_O_PERSONAS.test(x) || (nombres && DOS_NOMBRES.test(x));
const YA_HECHO =
  /\b(done|listo|lista|listos|listas|hecho|hecha|hechos|great news|buenas noticias|perfect|perfecto|perfecta|all set)\b/;
/** «¡Reservados!» suelto antes de la afirmación. */
const RESERVADO_SUELTO =
  /\b(reservad[oa]s?|confirmad[oa]s?|booked|confirmed)\s*!/;
/** Un hueco que sigue libre, o «a esa hora»: la que pidió está ocupada. */
const HUECO_LIBRE =
  /\b(tiene hueco|tienen hueco|hay hueco|quedan las|esta libre|estan libres|is free|are free|free (times?|slots?)|a esa hora|a esas horas|at that time|at those times)\b/;
const OTRO_HUECO =
  /\b(otro dia|otros dias|otra hora|otras horas|otro momento|otra fecha|mas tarde|mas temprano|another (day|time|date)|other (days?|times?|dates?|slots?)|a different (day|time))\b/;
/** Solo en una pregunta: «¿Miro por la tarde?», «Would 11:00 work?». */
const OTRO_HUECO_EN_PREGUNTA =
  /\b(por la (manana|tarde|noche)|the (morning|afternoon|evening)|later|earlier)\b|\b(a las|at|would|how about|what about)\s+\d{1,2}(:\d{2})?\b/;
const CIERRE_DE_SIEMPRE =
  /\b(algo mas|anything else|something else|recordatorio|reminder|para la proxima|proxima (vez|visita|cita)|next (time|visit|appointment))\b/;
/** Lo que va tras un «pero» ya habla de otra cosa. */
const CONTRASTE = /\b(?:pero|but|aunque|although|however|sin embargo)\b/;
/** «Tu hija», «someone else»: otra persona, en cualquier parte de la oferta. */
const OTRA_PERSONA =
  /\b(?:(?:tu|tus|su|sus|your|their)\s+(?:hij[oa]s?|madre|padre|mama|papa|pareja|marido|espos[oa]|mujer|novi[oa]|amig[oa]s?|herman[oa]s?|abuel[oa]s?|niet[oa]s?|sobrin[oa]s?|prim[oa]s?|companer[oa]s?|daughters?|sons?|kids?|children|mother|mom|mum|father|dad|parents?|partner|husband|wife|boyfriend|girlfriend|friends?|sisters?|brothers?|grandmother|grandfather|grandma|grandpa|niece|nephew|cousin|colleague)|otra persona|otras personas|alguien mas|someone else|somebody else|another person|other people)\b/;
/** «Otro servicio», «another treatment». */
const OTRO_SERVICIO =
  /\b(?:otros?|otras?|another|other)\s+(?:servicios?|services?|tratamientos?|treatments?)\b/;

/**
 * ¿Es la oferta para otro servicio (uno que no sale en `antes`, lo dicho
 * justo antes de la afirmación) o para otra persona? Se mira toda la
 * frase de la oferta, no solo tras «para» o «for»: «¿Te reservo la
 * pedicura otro día?», «Would your daughter like another time?».
 * Entonces no dice que «los dos» fueran dos horas ocupadas.
 */
function paraOtraCosa(frase: string, antes: string): boolean {
  if (OTRA_PERSONA.test(frase) || OTRO_SERVICIO.test(frase)) return true;
  const servicios = serviciosEn(frase);
  if (servicios.length === 0) return false;
  const nombrados = serviciosEn(antes);
  return servicios.some((s) => !nombrados.includes(s));
}

/** «…, then?», «…, entonces?» al final de la frase. */
const ENTONCES_EN_PREGUNTA = /,\s*(then|entonces)\s*\?\s*$/;
/**
 * Pide pulsar el botón: «Tap Confirm», «pulsa Confirmar», «Tap
 * **Confirm** below». Un «confirm» suelto no basta: «We'll confirm by
 * email» o «No hace falta confirmar nada más» no piden nada.
 */
const PIDE_EL_BOTON =
  /\b(tap|press|hit|click|pulsa|pulse|toca|toque|dale|presiona|presione)\b[^.!?]{0,20}?\bconfirm(ar)?\b/;
const SIN_PEDIR =
  /\b(no need|no hace falta|no tienes que|no necesitas|don'?t|do not)\b/;

/**
 * ¿Pregunta «los dos» sin verbo? Solo en un caso: hay una propuesta viva,
 * su frase acaba en «…, then?» o «…, entonces?» y la siguiente pide
 * pulsar Confirmar («Both booked for Friday, then? Tap Confirm if that
 * works.»). Todo lo demás sigue afirmando: una coletilla («…, right?»,
 * «…, correct?», «…, de acuerdo?»), un adiós detrás («See you then!»), una
 * pregunta que empieza después («Ambas reservadas para mañana, ¿vale?») o
 * un «confirm» que no pide el botón. Las coletillas no caben en una lista,
 * y dejar pasar una reserva que no se hizo es peor que cambiar una
 * pregunta de verdad por el texto de la propuesta.
 */
function losDosEnSuPregunta(
  t: string,
  frases: Frase[],
  m: Coincidencia,
  conPropuesta: boolean,
): boolean {
  if (!conPropuesta) return false;
  const k = numeroDeFrase(frases, m.indice);
  const frase = frases[k] ?? SIN_FRASE;
  if (!esPregunta(frase.texto)) return false;
  const detras = t.slice(m.indice + m.texto.length, frase.fin);
  const siguiente = (frases[k + 1]?.texto ?? '').replace(/[*_]/g, '');
  return (
    !detras.includes('¿') &&
    ENTONCES_EN_PREGUNTA.test(detras) &&
    PIDE_EL_BOTON.test(siguiente) &&
    !SIN_PEDIR.test(siguiente)
  );
}

const ofreceOtroHueco = (frase: string, antes: string): boolean =>
  !CIERRE_DE_SIEMPRE.test(frase) &&
  (HUECO_LIBRE.test(frase) ||
    OTRO_HUECO.test(frase) ||
    (esPregunta(frase) && OTRO_HUECO_EN_PREGUNTA.test(frase))) &&
  !paraOtraCosa(frase, antes);

/**
 * Con una propuesta de reserva viva (su resumen en esta respuesta o la
 * pendiente), «Están los dos reservados» con el corte y la manicura
 * preparados es una reserva que no se ha hecho, aunque luego ofrezca otro
 * hueco. 'sin_buscar': ningún buscar_huecos en esta respuesta, cuenta
 * siempre. 'buscando': buscó, y cuenta salvo con dos horas o dos personas
 * nombradas antes (en directo, api-es/t14 trae la tarjeta de huecos y el
 * resumen en la misma respuesta).
 */
type LosDosConPropuesta = 'sin_buscar' | 'buscando' | null;

function losDosConPropuesta(r: Respaldo): LosDosConPropuesta {
  if (!r.tarjetas.has('resumen') && r.pendiente !== 'RESERVA') return null;
  const busco = r.tarjetas.has('huecos') || (r.busqueda?.dias.length ?? 0) > 0;
  return busco ? 'buscando' : 'sin_buscar';
}

function losDosSinSerSusCitas(
  t: string,
  frases: Frase[],
  m: Coincidencia,
  conPropuesta: boolean,
): boolean {
  const k = numeroDeFrase(frases, m.indice);
  const frase = frases[k] ?? SIN_FRASE;
  const fin = m.indice + m.texto.length;
  const previa = frases[k - 1]?.texto ?? '';
  const detras = t.slice(fin, frase.fin).split(CONTRASTE)[0];
  const previaCorta = previa.trim().split(' ').length <= 3;
  if (
    YA_HECHO.test(frase.texto) ||
    /^\s*!/.test(t.slice(fin, fin + 3)) ||
    (previaCorta && (YA_HECHO.test(previa) || RESERVADO_SUELTO.test(previa))) ||
    (UN_DIA.test(detras) && horasEn(detras).length > 0)
  ) {
    return false;
  }
  const antes = t.slice(frase.inicio, m.indice);
  const nombres = !conPropuesta || OCUPADAS_CUANDO.test(frase.texto);
  if (DE_SUS_CITAS_O_SERVICIOS.test(antes)) return false;
  if (horasOPersonas(antes, nombres)) return true;
  if (DE_SUS_CITAS_O_SERVICIOS.test(previa)) return false;
  if (horasOPersonas(previa, nombres)) return true;
  /* Con lo preparado, «los dos» es lo preparado: lo que ofrezca después
     no cambia de qué habla. */
  if (conPropuesta) return false;
  if (/\b(ya|already)\b/.test(t.slice(frase.inicio, fin))) return false;
  const siguiente = frases[k + 1]?.texto ?? '';
  /* Lo dicho justo antes, para ver si el servicio de la oferta ya salió
     (un trozo: un texto largo no se recorre entero desde cada afirmación). */
  const dicho = t.slice(Math.max(0, m.indice - 400), m.indice);
  return (
    ofreceOtroHueco(frase.texto, dicho) || ofreceOtroHueco(siguiente, dicho)
  );
}

/**
 * Lo que afirma el texto (sin mirar si es verdad), en su orden. Con una
 * propuesta viva (ver losDosConPropuesta), «los dos están reservados» es
 * lo preparado.
 */
function encontradas(
  t: string,
  frases: Frase[],
  propuesta: LosDosConPropuesta = null,
): Encontrada[] {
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
  /* Una acción en una pregunta («¿te he reservado ya?») o tras un «si» no afirma. */
  const accionSinAfirmar = (indice: number) =>
    enPregunta(t, fraseDe(frases, indice), indice) ||
    /\b(si|if)\b/.test(antesEnLaFrase(t, indice));
  /* «quieres que te reserve», «para que te cancele»: subjuntivo, no pretérito. */
  const enSubjuntivo = (indice: number) =>
    /\b(que|si|cuando|para que|hasta que|antes de que|en cuanto|mientras|ojala)\s+((ya|primero|luego|despues|tambien|yo)\s+)?$/.test(
      t.slice(Math.max(0, indice - 30), indice),
    );
  /* El sujeto (lo de antes en su frase y la coincidencia) no es su cita.
     En «ya no está en tu agenda» la agenda no es el sujeto: solo lo de antes. */
  const deOtroSujeto = (m: Coincidencia, patron: RegExp) => {
    const antes = antesEnLaFrase(t, m.indice);
    const sujeto = CON_SU_NEGACION.has(patron) ? antes : `${antes} ${m.texto}`;
    return SUJETO_AJENO.test(sujeto) || GENERICO.test(sujeto);
  };

  for (const tipo of POR_PATRON) {
    for (const patron of PATRONES[tipo]) {
      for (const m of coincidencias(t, patron)) {
        if (vista(tipo, m.indice)) continue;
        if (DE_ESTADO_CITA.has(tipo)) {
          if (sinAfirmar(m.indice) || deOtroSujeto(m, patron)) continue;
        }
        if (DE_ACCION.has(tipo) && accionSinAfirmar(m.indice)) continue;
        if (PRETERITOS.has(patron) && enSubjuntivo(m.indice)) continue;
        if (
          patron === LOS_DOS_SIN_VERBO &&
          losDosEnSuPregunta(t, frases, m, propuesta !== null)
        ) {
          continue;
        }
        if (
          DE_LOS_DOS.has(patron) &&
          propuesta !== 'sin_buscar' &&
          losDosSinSerSusCitas(t, frases, m, propuesta === 'buscando')
        ) {
          continue;
        }
        /* «tienes tu corte»: solo con un día o una hora en su frase. */
        if (
          DESCRIPTIVAS.has(patron) &&
          /\btienes\s+(tu|tus)\b/.test(m.texto) &&
          !llevaDatosDeReserva(fraseDe(frases, m.indice).texto)
        ) {
          continue;
        }
        poner({
          a: { tipo, sobre: SOBRE_DE[tipo] ?? sobreEn(frases, m.indice) },
          indice: m.indice,
          ...(tipo === 'reserva_cambiada' && puedeSerLaPropuesta(t, m)
            ? { cambio: true }
            : {}),
          ...(DESCRIPTIVAS.has(patron) ? { descriptiva: true } : {}),
          ...(tipo === 'pide_confirmar'
            ? {
                pide: /\bconfirm/.test(m.texto)
                  ? ('confirmar' as const)
                  : ('reservar' as const),
              }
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
      descriptiva: true,
    });
  }

  const p = preparadaEn(t, frases);
  if (p) {
    poner({
      a: {
        tipo: 'preparada',
        sobre: sobreEn(frases, p.m.indice),
        ...(p.que === 'otra' || p.que === 'suyas'
          ? { deOtraCosa: true as const }
          : {}),
        ...(p.que === 'suyas' ? { deSusCitas: true as const } : {}),
      },
      indice: p.m.indice,
      ...(p.cosa ? { cosa: p.cosa } : {}),
    });
  }

  frases.forEach((frase, k) => {
    if (!esPregunta(frase.texto)) return;
    const pide = preguntaPideConfirmar(frases, k);
    if (!pide) return;
    poner({
      a: {
        tipo: 'pide_confirmar',
        sobre: sobreQue(frase.texto) ?? sobreDelTexto(frases),
      },
      indice:
        frase.inicio + frase.texto.length - frase.texto.trimStart().length,
      pide,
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

/* ── Los datos: los de lo que la respalda ─────────────────────
   Una frase respaldada también tiene que dar los datos de lo que la
   respalda: el servicio, el día, la hora, la sede y el importe. Se
   mira el trozo de su frase que la dice (hasta un «;», un «así que» o
   un «pero») y, si no trae ni hora ni día ni importe, la frase
   siguiente («¡Confirmado! Corte a las 10:00.»); en una pregunta, ella
   y el enunciado de antes. Lo que no es un dato de la cita se quita
   antes: lo que ofrece «si quieres» o «o prefieres…», otra hora libre
   («la siguiente sería a las 11:00»), una hora que no estaba libre,
   una hora de fin («hasta las 10:30»), la de llegar («llega a las
   9:50»), la de después de otra («después de las 9:30»), el horario
   del negocio y un recordatorio.
   Dentro de ese trozo, cada pedazo («…y ya tenías la manicura del
   lunes a las 17:00») puede ser otra cita que de verdad tiene; el de
   la afirmación (o el primero con datos) tiene que ser lo suyo. */

const LO_QUE_OFRECE =
  /\b(si (quieres|prefieres|te apetece|te interesa|lo prefieres)|if (you|youd) (want|prefer|like|would like|wish)|(o|or) (prefieres|prefiere|mejor|would you prefer|do you prefer|you prefer)|(tambien|ademas) (tengo|hay|queda|quedan|puedo|estan|esta|tienes|tenemos)|otra opcion|another option|i also have|there is also|theres also|also available)\b[^.!?]*/g;
const HORA_DE_FIN =
  /\b(hasta|until|till)\s+(las\s+)?\d{1,2}(:\d{2})?|\b(termin\w*|acab\w*|ends?|ending|finish\w*|done)\s+((a|sobre|hacia|at|by|around)\s+)?(las\s+)?\d{1,2}(:\d{2})?/g;
const DE_HORA_A_HORA = /(\d{1,2}:\d{2})\s*(?:-|–|a|to)\s*\d{1,2}:\d{2}/g;
/** La hora de llegar o la de antes y después de otra: «llega a las 9:50», «después de las 9:30». */
const HORA_RELATIVA =
  /\b(despues de|antes de|a partir de|desde|llegar|llega|llegues|llegas|presentarte|after|before|from|arrive|arriving|get there|be there)\s+((a|sobre|hacia|at|by|around)\s+)?(las\s+|the\s+)?\d{1,2}(:\d{2})?(\s*(am|pm))?/g;
/** Otra hora libre: «la siguiente hora libre sería a las 11:00», «also free». */
const OTRA_HORA_LIBRE =
  /\b((la|el|una|otra)\s+)?(siguiente|proxima|primera|otra|ultima)\s+(hora|hueco|opcion)\b[^.!?;]*|\botras horas\b[^.!?;]*|\b(also|other)\s+(available|free|open|times|slots|options)\b[^.!?;]*|\b(the\s+)?(next|first|earliest)\s+(free\s+|available\s+)?(slot|time|opening)\b[^.!?;]*/g;
/** Una hora que no estaba libre: «las 9:00 no estaban libres», «10:00 was taken». */
const HORA_NO_LIBRE =
  /(?:\b(?:las|la|the)\s+)?\b\d{1,2}(?::\d{2})?\s+(?:ya\s+)?(?:no\s+(?:estaban|estaba|esta|estan|quedaban|quedaba)\s+(?:libres?|disponibles?)|(?:estaban|estaba|esta|estan)\s+(?:ocupad[ao]s?|cogid[ao]s?|reservad[ao]s?)|(?:was|were|is|are)(?:nt|\s+not)\s+(?:free|available)|(?:was|were|is|are)\s+(?:taken|booked))\b/g;
/** El horario del negocio: «abre a las 9:00», «closes at 20:00». */
const SU_HORARIO =
  /\b(abre|abren|abrimos|cierra|cierran|cerramos|horario|opens?|closes?|opening hours)\b[^.!?;]*/g;
/** Un recordatorio: «te llegará un recordatorio a las 9:00». */
const RECORDATORIO =
  /\b(recordatorio|te avisaremos|te avisamos|te recordaremos|te llegara un aviso|reminder|we will remind|well remind|notification)\b[^.!?;]*/g;

const NO_SON_SUS_DATOS = [
  LO_QUE_OFRECE,
  HORA_DE_FIN,
  HORA_RELATIVA,
  OTRA_HORA_LIBRE,
  HORA_NO_LIBRE,
  SU_HORARIO,
  RECORDATORIO,
];

/** El texto sin lo que no es un dato de la cita (con espacios: los índices no se mueven). */
function sinOtrosDatos(texto: string): string {
  let limpio = texto;
  for (const patron of NO_SON_SUS_DATOS) {
    limpio = limpio.replace(patron, (x) => ' '.repeat(x.length));
  }
  return limpio.replace(
    DE_HORA_A_HORA,
    (x, primera: string) => primera + ' '.repeat(x.length - primera.length),
  );
}

/** Lo que separa los trozos de una frase: «;», «así que», «pero»… */
const ENTRE_CLAUSULAS =
  /;|\b(?:asi que|por eso|por lo que|pero|aunque|sin embargo|mientras que|so|but|although|though|however|whereas)\b/g;
/** Lo que separa los pedazos de un trozo: «, y», « y », «and». */
const ENTRE_PIEZAS = /,?\s+(?:y|e|and)\s+/g;
/**
 * Y una cita que ya tiene, dicha de paso: «Además de tu corte de mañana,
 * que ya está reservado, te he preparado la manicura…». Lo de antes de
 * «, que ya está…,» es otro pedazo: otra cita que el chat conoce.
 * También lo que se niega: «He cancelado el corte, no la manicura de las
 * 10:30» (o «but not the manicure»): esa cita no es la cancelada.
 */
const ENTRE_PIEZAS_O_DE_PASO = new RegExp(
  String.raw`${ENTRE_PIEZAS.source}|,\s+(?:que|which|that)\s+(?:ya\s+|already\s+)?(?:esta|estan|tienes|sigue|siguen|queda|quedan|is|are|you have|remains?)\b[^,.;!?]*,|,\s*(?=(?:no|ni|not|but not|pero no)\s+(?:el|la|los|las|tu|tus|the|your)\b)`,
  'g',
);

interface Pedazo {
  inicio: number;
  texto: string;
}

/** Los pedazos de `texto` que separa `separador`, cada uno con su inicio. */
function partir(texto: string, separador: RegExp): Pedazo[] {
  const pedazos: Pedazo[] = [];
  let desde = 0;
  for (const m of texto.matchAll(separador)) {
    const i = m.index ?? 0;
    pedazos.push({ inicio: desde, texto: texto.slice(desde, i) });
    desde = i + m[0].length;
  }
  pedazos.push({ inicio: desde, texto: texto.slice(desde) });
  return pedazos;
}

/** El trozo de `texto` (entre «;», «así que», «pero»…) que contiene `indice`. */
function clausulaEn(texto: string, indice: number): Pedazo {
  const trozos = partir(texto, ENTRE_CLAUSULAS);
  return (
    trozos.find(
      (c) => indice >= c.inicio && indice < c.inicio + c.texto.length,
    ) ?? trozos[trozos.length - 1]
  );
}

/** El último trozo de un enunciado que aún tiene datos («…18 €; si prefieres, …»). */
function ultimaClausulaConDatos(texto: string): string {
  const trozos = partir(sinOtrosDatos(texto), ENTRE_CLAUSULAS);
  for (let i = trozos.length - 1; i >= 0; i--) {
    if (llevaDatosDeReserva(trozos[i].texto)) return trozos[i].texto;
  }
  return '';
}

/** Misma hora, también dicha en 12 horas («4:30» y «16:30»). */
export function mismaHora(a: string, b: string): boolean {
  if (a === b) return true;
  const [ha, ma] = a.split(':').map(Number);
  const [hb, mb] = b.split(':').map(Number);
  return ma === mb && ha % 12 === hb % 12;
}

/* Los servicios por lo que son, en los dos idiomas: «Corte de pelo» y
   «haircut» son un corte; «Lucía te corta el pelo», también. */
const SERVICIOS: Array<[string, RegExp]> = [
  /* «beard trim» es la barba y «acrylic nails pedicure», la pedicura:
     «trim» y «nails» van con el servicio que tienen al lado. */
  [
    'corte',
    /\b(corte|cortes|cortar|corta|haircuts?|cut|(?<!\b(beard|eyebrow|brow|nail)\s)trim)\b/,
  ],
  ['manicura', /\b(manicuras?|manicures?|nails(?!\s+pedicures?\b))\b/],
  ['pedicura', /\b(pedicuras?|pedicures?)\b/],
  ['masaje', /\b(masajes?|massages?)\b/],
  ['barba', /\b(barbas?|beards?)\b/],
  ['tinte', /\b(tintes?|colou?r|coloracion|dye|tint)\b/],
  ['mechas', /\b(mechas|highlights|balayage)\b/],
  /* «con cera» («Diseño Cejas Henna con Cera») es «with wax» */
  ['depilacion', /\b(depilacion|waxing|wax|cera)\b/],
  ['facial', /\b(facial|faciales|facials?)\b/],
  ['peinado', /\b(peinados?|blowout|blow ?dry|styling)\b/],
  ['keratina', /\b(keratina|keratin)\b/],
  ['lavado', /\b(lavados?|wash)\b/],
  ['cejas', /\b(cejas|eyebrows?|brows)\b/],
  ['pestanas', /\b(pestanas|eyelashes|lashes)\b/],
];

/** Los servicios (por lo que son) que nombra un texto normalizado. */
export function serviciosEn(texto: string): string[] {
  return SERVICIOS.flatMap(([nombre, patron]) =>
    patron.test(texto) ? [nombre] : [],
  );
}

/* Las sedes. Una que el chat conoce se reconoce por su nombre; una con
   el mismo nombre de pila y otro apellido («Demo Playa» si solo se
   conoce «Demo Centro») es otra sede. Un nombre de pila corriente
   («Peluquería», «Centro») no sirve para eso. */
const NOMBRE_DE_PILA_CORRIENTE =
  /^(peluqueria|barberia|salon|centro|clinica|estetica|spa|estudio|studio|beauty|hair|nails|the|la|el|los|las)$/;
const PALABRA_CORRIENTE =
  /^(de|del|la|el|los|las|en|y|e|a|al|con|para|por|que|te|se|es|esta|esta|and|the|at|in|on|for|with|is|to|of|free|bookmy|tiene|tienes|has|abre|cierra)$/;

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Las sedes que nombra un texto normalizado, entre las conocidas y las que se les parecen. */
export function sedesEn(texto: string, conocidas: string[]): string[] {
  const dichas = new Set<string>();
  for (const sede of conocidas) {
    if (sede && new RegExp(`\\b${escapar(sede)}\\b`).test(texto)) {
      dichas.add(sede);
    }
  }
  for (const sede of conocidas) {
    const [pila, apellido] = sede.split(' ');
    if (!apellido || pila.length < 3 || NOMBRE_DE_PILA_CORRIENTE.test(pila)) {
      continue;
    }
    for (const m of texto.matchAll(
      new RegExp(`\\b${escapar(pila)}\\s+([a-z0-9]+)`, 'g'),
    )) {
      const nombre = `${pila} ${m[1]}`;
      if (PALABRA_CORRIENTE.test(m[1])) continue;
      if (conocidas.some((c) => c === nombre || c.startsWith(`${nombre} `))) {
        continue;
      }
      dichas.add(nombre);
    }
  }
  return [...dichas];
}

/** Lo que dice un trozo del texto de una cita. */
interface Dichos {
  horas: string[];
  dias: DiaNombrado[];
  importes: number[];
  sedes: string[];
  servicios: string[];
}

function dichosEn(trozo: string, sedes: string[]): Dichos {
  return {
    horas: horasEn(trozo),
    dias: diasNombrados(trozo).filter((d) => !d.habitual),
    importes: importesEn(trozo),
    sedes: sedesEn(trozo, sedes),
    servicios: serviciosEn(trozo),
  };
}

const hayDatos = (d: Dichos) =>
  d.horas.length +
    d.dias.length +
    d.importes.length +
    d.sedes.length +
    d.servicios.length >
  0;
/** Cuándo o cuánto: una hora, un día o un importe. */
const hayCuando = (d: Dichos) =>
  d.horas.length + d.dias.length + d.importes.length > 0;

/** ¿Es el día nombrado el de esta cita? Sin día en la cita, no se sabe: sí. */
function mismoDia(
  d: DiaNombrado,
  f: DatosDeReserva,
  hoy: string | null,
): boolean {
  if (f.dia) {
    if (d.desplazamiento !== undefined && !hoy) return true;
    return esEseDia(d, f.dia, hoy ?? f.dia);
  }
  const suyo = f.fecha
    ? diasNombrados(normalizarTexto(f.fecha)).find((x) => !x.habitual)
    : undefined;
  if (!suyo) return true;
  if (hoy) {
    const dia = fechaDe(suyo, hoy);
    if (dia) return esEseDia(d, dia, hoy);
    /* Una fecha ya pasada o lejana («lunes 23 de noviembre» de una tarjeta
       de otro turno): no se sabe qué día es, pero «mañana» o «el viernes»
       no son ella. */
    if (d.desplazamiento !== undefined) {
      return esEseDia(suyo, sumarDias(hoy, d.desplazamiento), hoy);
    }
  }
  /* Sin hoy (o sin la fecha de la suya): lo que digan los dos. */
  if (d.desplazamiento !== undefined || suyo.desplazamiento !== undefined) {
    return (
      d.desplazamiento === undefined ||
      suyo.desplazamiento === undefined ||
      d.desplazamiento === suyo.desplazamiento
    );
  }
  const distinto = (a?: number, b?: number) =>
    a !== undefined && b !== undefined && a !== b;
  return !(
    distinto(d.diaSemana, suyo.diaSemana) ||
    distinto(d.diaMes, suyo.diaMes) ||
    distinto(d.mes, suyo.mes)
  );
}

/** «Demo Centro» y «Bookmy Free Demo Centro» son la misma. */
function mismaSede(dicha: string, suya: string): boolean {
  const s = normalizarTexto(suya);
  return s.includes(dicha) || dicha.includes(s);
}

/** ¿Encaja lo dicho con esta cita? Lo que la cita no sabe no se mira. */
function encaja(d: Dichos, f: DatosDeReserva, hoy: string | null): boolean {
  const horas = f.citas.map((c) => c.hora);
  if (
    horas.length > 0 &&
    d.horas.some((h) => !horas.some((x) => mismaHora(x, h)))
  ) {
    return false;
  }
  if (
    f.importes.length > 0 &&
    d.importes.some((x) => !f.importes.some((y) => mismoImporte(x, y)))
  ) {
    return false;
  }
  if (!d.dias.every((x) => mismoDia(x, f, hoy))) return false;
  if (f.sede && !d.sedes.every((s) => mismaSede(s, f.sede ?? ''))) {
    return false;
  }
  if (d.servicios.length > 0 && f.citas.length > 0) {
    const suyos = f.citas.map((c) => serviciosEn(normalizarTexto(c.servicio)));
    /* Un servicio que no se sabe qué es: no se mira. */
    if (
      suyos.every((s) => s.length > 0) &&
      !d.servicios.some((s) => suyos.some((x) => x.includes(s)))
    ) {
      return false;
    }
  }
  return true;
}

type Fuentes = Array<DatosDeReserva | null | undefined>;

/** Lo que hay que mirar de la afirmación `e`, y dónde está ella. */
interface TrozoDeLaAfirmacion {
  texto: string;
  /** dónde está la afirmación en `texto` (-1: el primer pedazo con datos) */
  indice: number;
}

/**
 * Una frase que empieza con un consejo, una norma o un aviso: «Si
 * necesitas cambiar algo…», «Puedes cancelarla sin coste hasta…», «Llega
 * 10 minutos antes», «Hoy mismo te llegará un correo», «If you need to
 * cancel…», «Please arrive…». Sus días y horas no son los de la cita.
 */
const CONSEJO =
  /^\W*((hoy|manana|ahora|antes)\s+(mismo\s+)?)?(si\s+(necesitas|quieres|tienes|prefieres|cambias|lo necesitas|te surge)|puedes\s+(cancelar|cambiar|modificar|anular|reprogramar|mover)\w*|llega|llegues|recuerda|ten en cuenta|te llegara|te llegaran|recibiras|te enviare|te enviaremos|te mandare|te mandaremos|te avisare|te avisaremos|te escribire|if you need|if you want|if youd like|please arrive|try to arrive|arrive|you will receive|youll receive|you will get|youll get|you can (cancel|change|reschedule|move)|we will send|well send|ill send|remember|note that|keep in mind|feel free)\b/;

/** Una frase que corrige la de antes: «perdón, la del miércoles», «sorry, I mean Wednesday». */
const SE_CORRIGE =
  /^\W*(perdon|perdona|digo|quiero decir|mejor dicho|corrijo|sorry|i mean|correction)\s*[,:]/;

/**
 * El trozo del texto con los datos de la afirmación: su cláusula y, si no
 * trae cuándo ni cuánto, la frase siguiente (sin ser una pregunta ni un
 * consejo). En una pregunta, el final del enunciado de antes y ella.
 */
function trozoDeLaAfirmacion(
  e: Encontrada,
  frases: Frase[],
  fuentes: Fuentes,
  sedes: string[],
): TrozoDeLaAfirmacion {
  const k = numeroDeFrase(frases, e.indice);
  const frase = frases[k] ?? SIN_FRASE;
  if (e.a.tipo === 'pide_confirmar') {
    const enunciado = enunciadoAntes(frases, k);
    /* El enunciado, si habla de esto: nombra uno de sus servicios, una
       reserva o ningún servicio («Demo Centro abre a las 9:00» ya se quitó). */
    const deEsto =
      nombraSuServicio(enunciado, fuentes) ||
      UNA_RESERVA_NOMBRADA.test(enunciado) ||
      serviciosEn(enunciado).length === 0;
    const antes = deEsto ? ultimaClausulaConDatos(enunciado) : '';
    return { texto: `${antes} ${sinOtrosDatos(frase.texto)}`, indice: -1 };
  }
  const limpia = sinOtrosDatos(frase.texto);
  const clausula = clausulaEn(limpia, e.indice - frase.inicio);
  const indice = e.indice - frase.inicio - clausula.inicio;
  /* «…tu cita de mañana... perdón, la del miércoles 23»: se corrige en la
     siguiente, y los datos buenos son los de la corrección. */
  const correccion = frases[k + 1];
  if (correccion && SE_CORRIGE.test(correccion.texto)) {
    const suya = partir(sinOtrosDatos(correccion.texto), ENTRE_CLAUSULAS)[0];
    if (hayCuando(dichosEn(suya.texto, sedes)))
      return { texto: suya.texto, indice: 0 };
  }
  if (hayDatos(dichosEn(clausula.texto, sedes))) {
    return { texto: clausula.texto, indice };
  }
  /* «Booked! Haircut on Friday at 11:00.»: sin ningún dato, los datos van
     en la siguiente. Un consejo o un aviso («Si necesitas cambiar algo,
     escríbeme antes de las 20:00», «Hoy te llegará un correo») no son
     sus datos, salvo que hable de la cita: «Recuerda que es el sábado a
     las 12:00» o «Please arrive early for your 11:00 haircut» sí dicen
     cuándo es. Aun así, sus plazos no son la cita, y la hora de llegar
     cuenta por la de la cita que dice: «Llega 10 minutos antes, a las
     10:50» es una cita a las 11:00.
     Un día sin hora ni importe solo si la frase habla de la cita: «Hoy ya
     no quedan más pasos» no dice cuándo es. */
  const siguiente = frases[k + 1];
  if (siguiente && !esPregunta(siguiente.texto)) {
    const consejo = CONSEJO.test(siguiente.texto);
    const suya = partir(
      sinOtrosDatos(
        consejo ? sinPlazos(siguiente.texto, fuentes) : siguiente.texto,
      ),
      ENTRE_CLAUSULAS,
    )[0];
    const d = dichosEn(suya.texto, sedes);
    const soloUnDia = d.horas.length + d.importes.length === 0;
    if (
      (!consejo || nombraLaCita(suya.texto, d, fuentes)) &&
      hayCuando(d) &&
      (!soloUnDia ||
        d.servicios.length + d.sedes.length > 0 ||
        UNA_RESERVA_NOMBRADA.test(suya.texto) ||
        HABLA_DE_LA_CITA.test(suya.texto))
    ) {
      return { texto: `${clausula.texto} ${suya.texto}`, indice };
    }
  }
  return { texto: clausula.texto, indice };
}

/** «tu corte», «your 11:00 haircut», «tus dos citas»: habla de una cita suya. */
const SU_SERVICIO = new RegExp(
  String.raw`\b(tu|tus|your)\s+([^\s.,;!?]+\s+){0,3}?${UN_SERVICIO}\b`,
);

/**
 * ¿Habla un consejo de la cita? Si nombra uno de sus servicios o su sede,
 * una cita o una reserva («tu cita», «the appointment»), dice cuándo es
 * («es el», «it's on») o «tu/your …» con un servicio.
 */
function nombraLaCita(trozo: string, d: Dichos, fuentes: Fuentes): boolean {
  const suyas = fuentes.map((f) => f?.sede).filter((s): s is string => !!s);
  return (
    nombraSuServicio(trozo, fuentes) ||
    d.sedes.some((s) => suyas.some((x) => mismaSede(s, x))) ||
    UNA_RESERVA_NOMBRADA.test(trozo) ||
    HABLA_DE_LA_CITA.test(trozo) ||
    SU_SERVICIO.test(trozo)
  );
}

/**
 * El consejo sin sus plazos. La hora de llegar no es la de la cita, pero
 * la dice: «10 minutos antes de tu cita, a las 9:50» queda en «cita
 * 10:00», que se compara con la tarjeta. Con espacios: los índices no se
 * mueven.
 */
function sinPlazos(texto: string, fuentes: Fuentes): string {
  const horas = fuentes.flatMap((f) => (f?.citas ?? []).map((c) => c.hora));
  return texto
    .replace(LLEGADA, (x) => citaPorLaLlegada(x, horas).padEnd(x.length))
    .replace(PLAZO, (x) => ' '.repeat(x.length));
}

/**
 * «10 minutos antes, a las 9:50» → «cita 10:00»; sin una hora clara,
 * nada. Si la hora dicha ya es la de la cita, se lee así: «llega 10
 * minutos antes de tu cita, a las 10:00» puede decir cuándo es la cita.
 */
function citaPorLaLlegada(llegada: string, horas: string[]): string {
  const antes = /^\d{1,3}/.exec(llegada);
  const hora = /(\d{1,2})(?::(\d{2}))?(?:\s*(am|pm))?$/.exec(llegada);
  if (!antes || !hora) return '';
  let h = Number(hora[1]);
  const m = Number(hora[2] ?? 0);
  if (hora[3] === 'pm' && h < 12) h += 12;
  if (hora[3] === 'am' && h === 12) h = 0;
  if (h > 23 || m > 59) return '';
  const dos = (n: number) => String(n).padStart(2, '0');
  const enHora = (min: number) =>
    `${dos(Math.floor(min / 60))}:${dos(min % 60)}`;
  const dicha = enHora(h * 60 + m);
  if (horas.some((x) => mismaHora(x, dicha))) return `cita ${dicha}`;
  const cita = h * 60 + m + Number(antes[0]);
  return cita < 24 * 60 ? `cita ${enHora(cita)}` : '';
}

/** Una frase que dice cuándo es la cita: «Te esperamos el lunes», «See you on Monday», «Para el lunes». */
const HABLA_DE_LA_CITA =
  /\b(te esperamos|te espera|te esperan|te espero|nos vemos|te veo|te atendera|te atiende|te atienden|es el|sera el|queda para|para el|para (hoy|manana|pasado manana)|see you|well see you|we will see you|will see you|expect you|is on|its on|will be on|is for|scheduled for|set for|booked for)\b/;

/** ¿Nombra la frase alguno de sus servicios («corte» de «Corte de pelo»)? */
function nombraSuServicio(frase: string, fuentes: Fuentes): boolean {
  const dichos = serviciosEn(frase);
  if (dichos.length === 0) return false;
  return fuentes.some((d) =>
    (d?.citas ?? []).some((c) =>
      serviciosEn(normalizarTexto(c.servicio)).some((s) => dichos.includes(s)),
    ),
  );
}

/**
 * ¿Da la afirmación datos que no son los suyos? El trozo entero tiene que
 * encajar con una de las suyas; si no, pedazo a pedazo: el de la
 * afirmación (o el primero con datos) con una de las suyas, y cada otro
 * con una de las suyas o con otra cita que el chat conoce.
 */
function datosQueNoSon(
  e: Encontrada,
  c: Contexto,
  suyas: Fuentes,
  otras: Fuentes = [],
): boolean {
  const propias = suyas.filter((f): f is DatosDeReserva => !!f);
  if (propias.length === 0) return false;
  const todas = [
    ...propias,
    ...[...otras, ...c.conocidas].filter((f): f is DatosDeReserva => !!f),
  ];
  const { texto, indice } = trozoDeLaAfirmacion(e, c.frases, propias, c.sedes);
  const leer = (trozo: string): Dichos => {
    const d = dichosEn(trozo, c.sedes);
    return c.r.cuenta ? { ...d, importes: [] } : d;
  };
  const dichos = leer(texto);
  if (!hayDatos(dichos)) return false;
  if (propias.some((f) => encaja(dichos, f, c.hoy))) return false;
  const pedazos = partir(texto, ENTRE_PIEZAS_O_DE_PASO).map((p) => ({
    ...p,
    dichos: leer(p.texto),
  }));
  const suyo =
    indice < 0
      ? 0
      : Math.max(
          0,
          pedazos.findIndex(
            (p) => indice >= p.inicio && indice < p.inicio + p.texto.length,
          ),
        );
  let j = suyo;
  /* Sin sitio (lo que pide confirmar): el primer pedazo que es de lo
     suyo; los demás, de otra cita que el chat conozca («Además de tu
     corte de mañana, que ya está reservado, te he preparado…»). */
  if (indice < 0) {
    const deLoSuyo = pedazos.findIndex(
      (p) =>
        hayDatos(p.dichos) && propias.some((f) => encaja(p.dichos, f, c.hoy)),
    );
    if (deLoSuyo >= 0) j = deLoSuyo;
  }
  while (j < pedazos.length && !hayDatos(pedazos[j].dichos)) j++;
  if (j >= pedazos.length) {
    j = suyo;
    while (j >= 0 && !hayDatos(pedazos[j].dichos)) j--;
  }
  if (j < 0) return false;
  if (!propias.some((f) => encaja(pedazos[j].dichos, f, c.hoy))) return true;
  return pedazos.some(
    (p, i) =>
      i !== j &&
      hayDatos(p.dichos) &&
      !todas.some((f) => encaja(p.dichos, f, c.hoy)),
  );
}

/** Un pedazo con su propio verbo («…y la manicura sigue reservada», «…and kept your manicure»): dice otra cosa. */
const CON_SU_VERBO =
  /\b(sigue|siguen|seguira|continua|continuan|mantiene|mantienes|mantengo|mantenemos|conservas|queda|quedan|quedara|esta|estan|estara|tienes|tenias|tiene|tenia|tendras|es|son|era|he|has|ha|hemos|han|te|se|is|are|was|were|have|had|remains?|stays?|still|kept|keep|left|will|wont)\b/;

/* El verbo de lo hecho dentro de un pedazo: en «tu corte y tu manicura
   han sido canceladas» el «han» es el de la afirmación, no otro. */
const LO_CANCELADO =
  /\b(cancelad[ao]s?|anulad[ao]s?|eliminad[ao]s?|borrad[ao]s?|cancell?ed|canceled|removed|deleted)\b/;
const LO_RESERVADO =
  /\b(confirmad[ao]s?|reservad[ao]s?|agendad[ao]s?|registrad[ao]s?|asegurad[ao]s?|confirmed|booked|scheduled|reserved|secured)\b/;
/** Un pedazo que niega: «no la manicura», «la manicura no se ha cancelado», «not the manicure». */
const NIEGA_EL_PEDAZO =
  /\b(no|ni|nunca|sin|not|never|without|isnt|arent|wasnt|werent|hasnt|havent)\b/;
/**
 * Los pedazos de lo hecho: entre «y», antes de una negación («…el corte,
 * no la manicura…») y en la frase de después que trajo sus datos.
 */
const ENTRE_PIEZAS_DE_LO_HECHO = new RegExp(
  String.raw`${ENTRE_PIEZAS.source}|,\s*(?=(?:no|ni|not|but not|pero no|excepto|except|salvo|menos)\b)|(?<=[.!?])\s+`,
  'g',
);

/** Los pedazos de lo hecho y cuál es el de la afirmación (-1: ninguno). */
function pedazosDeLoHecho(
  e: Encontrada,
  c: Contexto,
  fuentes: DatosDeReserva[],
): { pedazos: Pedazo[]; suyo: number } {
  const { texto, indice } = trozoDeLaAfirmacion(e, c.frases, fuentes, c.sedes);
  const pedazos = partir(texto, ENTRE_PIEZAS_DE_LO_HECHO);
  const suyo = pedazos.findIndex(
    (p) => indice >= p.inicio && indice < p.inicio + p.texto.length,
  );
  return { pedazos, suyo };
}

/**
 * ¿Es de lo hecho un pedazo que no es el de la afirmación? No si lleva su
 * propio verbo («…y tu manicura del lunes sigue igual»), salvo el de la
 * afirmación en pasiva («…y tu manicura han sido canceladas»), ni si
 * niega («…, no la manicura de las 10:30»).
 */
function esDeLoHecho(pedazo: string, hecho: RegExp): boolean {
  if (CON_SU_VERBO.test(pedazo) && !hecho.test(pedazo)) return false;
  return !NIEGA_EL_PEDAZO.test(pedazo);
}

/**
 * «He cancelado tu corte de las 10:00 y la manicura de las 10:30», «Your
 * haircut and your manicure have been cancelled»: un pedazo de lo
 * cancelado detrás del de la afirmación. Si nombra un servicio o una hora
 * que no son de lo cancelado, da por cancelada otra cita (que puede
 * seguir reservada).
 */
function cancelaOtraMas(e: Encontrada, c: Contexto, fuentes: Fuentes): boolean {
  const canceladas = fuentes.filter((f): f is DatosDeReserva => !!f);
  if (canceladas.length === 0) return false;
  const { pedazos, suyo } = pedazosDeLoHecho(e, c, canceladas);
  if (suyo < 0) return false;
  return pedazos.slice(suyo + 1).some((p) => {
    if (!esDeLoHecho(p.texto, LO_CANCELADO)) return false;
    const d = dichosEn(p.texto, c.sedes);
    const lo: Dichos = {
      ...SIN_DICHOS,
      horas: d.horas,
      servicios: d.servicios,
    };
    if (lo.horas.length + lo.servicios.length === 0) return false;
    return !canceladas.some((f) => encaja(lo, f, c.hoy));
  });
}

/** Una frase que da lo que cuesta: «el total es de 20 €», «cuesta 43 €», «The total is €25». */
const DE_TOTAL =
  /\b(total|importe|precio|cuesta|cuestan|costara|costaran|pagaras|a pagar|price|cost|costs|comes to|you will pay|youll pay|to pay)\b/;
/** Lo que suele ir dentro de otro servicio sin ser otra cita: «el corte incluye lavado y peinado». */
const DENTRO_DE_OTRO = new Set(['lavado', 'peinado']);
/** Ofrece algo, no dice qué se hizo: «puedo buscarte una manicura», «I can also look for…». */
const OFRECE_ALGO =
  /\b(si (quieres|prefieres|te apetece|lo deseas|te interesa)|puedo|podria|te puedo|quieres que|if (you|youd) (want|prefer|like|would like|wish)|i can|i could|can i|shall i|want me to|would you like)\b/;

/**
 * Dice que algo está preparado o pendiente, no hecho: «…, and I've
 * prepared your manicure for Saturday», «y te he preparado la manicura».
 */
const SOLO_PREPARADO =
  /\b(preparad[ao]s?|prepared|preparing|pendientes?|pending|por confirmar|sin confirmar|to confirm)\b/;

/**
 * Un servicio negado dentro del pedazo: «sin la manicura», «not the
 * manicure», «without the semi-permanent manicure» (hasta tres palabras).
 */
const SERVICIO_NEGADO =
  /\b(sin|no|ni|without|not|except|excepto|salvo|menos)\s+((el|la|los|las|tu|tus|un|una|the|your|a|an)\s+)?[a-z-]+(\s+[a-z-]+){0,2}/g;

const tiposDeServicio = (lista: DatosDeReserva[]) =>
  lista.flatMap((f) =>
    f.citas.flatMap((x) => serviciosEn(normalizarTexto(x.servicio))),
  );

/**
 * ¿Da por hecho un servicio que no es de lo hecho? «Te he reservado el
 * corte y la manicura» con solo el corte en la tarjeta: basta con que uno
 * encaje para que el resto pase. Cada servicio de los pedazos de lo hecho
 * tiene que estar en la tarjeta o en otra cita de su clase que el chat
 * conoce (`otras`), como en las frases de después (despuesDiceOtraCosa):
 * el lavado y el peinado van dentro de otro, y lo que ofrece no cuenta.
 */
function otroServicioHecho(
  e: Encontrada,
  c: Contexto,
  fuentes: Fuentes,
  otras: Fuentes,
  hecho: RegExp,
): boolean {
  const propias = fuentes.filter((f): f is DatosDeReserva => !!f);
  if (propias.length === 0) return false;
  /* Sin ningún servicio en su frase ni en la siguiente, no hay nada que mirar. */
  const k = numeroDeFrase(c.frases, e.indice);
  if (
    serviciosEn(c.frases[k]?.texto ?? '').length === 0 &&
    serviciosEn(c.frases[k + 1]?.texto ?? '').length === 0
  ) {
    return false;
  }
  /* Si la tarjeta tiene un servicio que no se sabe qué es, no se mira. */
  const sabidos = propias.every(
    (f) =>
      f.citas.length > 0 &&
      f.citas.every((x) => serviciosEn(normalizarTexto(x.servicio)).length > 0),
  );
  if (!sabidos) return false;
  const suyos = new Set(
    tiposDeServicio([
      ...propias,
      ...otras.filter((f): f is DatosDeReserva => !!f),
    ]),
  );
  const { pedazos, suyo } = pedazosDeLoHecho(e, c, propias);
  return pedazos.some(
    (p, i) =>
      (i === suyo || esDeLoHecho(p.texto, hecho)) &&
      !OFRECE_ALGO.test(p.texto) &&
      !(i !== suyo && SOLO_PREPARADO.test(p.texto) && !hecho.test(p.texto)) &&
      serviciosEn(p.texto.replace(SERVICIO_NEGADO, ' ')).some(
        (s) => !DENTRO_DE_OTRO.has(s) && !suyos.has(s),
      ),
  );
}

/**
 * Lo que dicen de lo hecho las frases de después: «Tu reserva está
 * confirmada para el lunes 21 a las 09:00. Tendrás un corte y una
 * manicura por 43 €.» Solo si la frase de la afirmación ya trae su día y
 * su hora, hasta la siguiente afirmación o pregunta, y solo lo claro: un
 * servicio que no está en la tarjeta (ni en otra cita que el chat
 * conoce), un total que no es el suyo u otra sede. El día y la hora de
 * esas frases no se miran: pueden ser un consejo («si necesitas cambiar
 * algo, escríbeme antes de las 20:00»).
 */
function despuesDiceOtraCosa(
  e: Encontrada,
  c: Contexto,
  fuentes: Fuentes,
): boolean {
  const propias = fuentes.filter((f): f is DatosDeReserva => !!f);
  if (propias.length === 0) return false;
  const k = numeroDeFrase(c.frases, e.indice);
  const frase = c.frases[k];
  if (!frase) return false;
  const suya = dichosEn(sinOtrosDatos(frase.texto), c.sedes);
  if (suya.dias.length === 0 || suya.horas.length === 0) return false;
  const otras = [
    c.r.propuesta,
    c.r.cancelacion,
    c.r.anterior,
    c.r.susCitas,
    ...(c.r.reservasHechas ?? []),
    ...(c.r.cancelacionesHechas ?? []),
    ...(c.r.canceladasAntes ?? []),
    ...c.conocidas,
  ].filter((f): f is DatosDeReserva => !!f && !propias.includes(f));
  const tiposDe = (lista: DatosDeReserva[]) =>
    lista.flatMap((f) =>
      f.citas.flatMap((x) => serviciosEn(normalizarTexto(x.servicio))),
    );
  const suyos = tiposDe(propias);
  const conocidos = tiposDe(otras);
  /* Si la tarjeta tiene un servicio que no se sabe qué es, no se mira. */
  const sabidos = propias.every((f) =>
    f.citas.every((x) => serviciosEn(normalizarTexto(x.servicio)).length > 0),
  );
  const sedes = [...propias, ...otras]
    .map((f) => f.sede)
    .filter((s): s is string => !!s);
  const sedeSuya = propias.some((f) => !!f.sede);
  const importes = propias.flatMap((f) => f.importes);
  for (let j = k + 1; j < c.frases.length; j++) {
    const siguiente = c.frases[j];
    if (esPregunta(siguiente.texto)) break;
    const fin = siguiente.inicio + siguiente.texto.length;
    if (
      c.lista.some(
        (x) => x !== e && x.indice >= siguiente.inicio && x.indice < fin,
      )
    ) {
      break;
    }
    if (CONSEJO.test(siguiente.texto) || OFRECE_ALGO.test(siguiente.texto)) {
      continue;
    }
    const limpia = sinOtrosDatos(siguiente.texto);
    const d = dichosEn(limpia, c.sedes);
    if (
      sabidos &&
      d.servicios.some(
        (s) =>
          !DENTRO_DE_OTRO.has(s) &&
          !suyos.includes(s) &&
          !conocidos.includes(s),
      )
    ) {
      return true;
    }
    if (sedeSuya && d.sedes.some((s) => !sedes.some((x) => mismaSede(s, x)))) {
      return true;
    }
    if (
      importes.length > 0 &&
      DE_TOTAL.test(limpia) &&
      d.importes.some((x) => !importes.some((y) => mismoImporte(x, y)))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * ¿Nombra la afirmación algún dato (servicio, día, hora o sede) que
 * encaje con una de estas citas? Para dar algo por confirmado solo con la
 * memoria del chat, tiene que decir de cuál habla.
 */
function nombraUnaDeEstas(
  e: Encontrada,
  c: Contexto,
  fuentes: DatosDeReserva[],
): boolean {
  const { texto } = trozoDeLaAfirmacion(e, c.frases, fuentes, c.sedes);
  const d = dichosEn(texto, c.sedes);
  const sueltos: Dichos[] = [
    ...d.horas.map((h) => ({ ...SIN_DICHOS, horas: [h] })),
    ...d.dias.map((x) => ({ ...SIN_DICHOS, dias: [x] })),
    ...d.servicios.map((s) => ({ ...SIN_DICHOS, servicios: [s] })),
    ...d.sedes.map((s) => ({ ...SIN_DICHOS, sedes: [s] })),
  ];
  return sueltos.some((x) =>
    fuentes.some((f) => encaja(x, f, c.hoy) && sabe(x, f)),
  );
}
/**
 * ¿Da la afirmación algún dato (servicio, día, hora, sede o importe) que
 * no sea de ninguna de estas citas? Cada dato por separado: «he movido tu
 * cita del miércoles al sábado a las 12:00» nombra la de antes y la nueva.
 */
function algunDatoQueNoEsta(
  e: Encontrada,
  c: Contexto,
  fuentes: DatosDeReserva[],
): boolean {
  if (fuentes.length === 0) return false;
  const { texto } = trozoDeLaAfirmacion(e, c.frases, fuentes, c.sedes);
  const d = dichosEn(texto, c.sedes);
  const sueltos: Dichos[] = [
    ...d.horas.map((h) => ({ ...SIN_DICHOS, horas: [h] })),
    ...d.dias.map((x) => ({ ...SIN_DICHOS, dias: [x] })),
    ...d.importes.map((x) => ({ ...SIN_DICHOS, importes: [x] })),
    ...d.servicios.map((s) => ({ ...SIN_DICHOS, servicios: [s] })),
    ...d.sedes.map((s) => ({ ...SIN_DICHOS, sedes: [s] })),
  ];
  return sueltos.some((x) => !fuentes.some((f) => encaja(x, f, c.hoy)));
}

const SIN_DICHOS: Dichos = {
  horas: [],
  dias: [],
  importes: [],
  sedes: [],
  servicios: [],
};
/** ¿Sabe la cita lo que se le pregunta? (si no, «encaja» dice que sí sin mirar) */
function sabe(x: Dichos, f: DatosDeReserva): boolean {
  if (x.horas.length) return f.citas.length > 0;
  if (x.dias.length) return !!(f.dia || f.fecha);
  if (x.sedes.length) return !!f.sede;
  if (x.servicios.length) {
    return f.citas.some(
      (c) => serviciosEn(normalizarTexto(c.servicio)).length > 0,
    );
  }
  return false;
}

/** Lo que se mira de un texto para todas sus afirmaciones. */
interface Contexto {
  t: string;
  frases: Frase[];
  r: Respaldo;
  lista: Encontrada[];
  hoy: string | null;
  sedes: string[];
  /** las citas que de verdad tiene (o, sin ellas, las de su tarjeta de mis_citas) */
  conocidas: DatosDeReserva[];
}

function contextoDe(t: string, frases: Frase[], r: Respaldo): Contexto {
  const conocidas =
    r.conocidas && r.conocidas.length > 0
      ? r.conocidas
      : r.susCitas
        ? [r.susCitas]
        : [];
  const fuentes = [
    r.propuesta,
    r.confirmada,
    r.anterior,
    r.cancelacion,
    r.cancelada,
    r.susCitas,
    ...conocidas,
    ...(r.reservasHechas ?? []),
    ...(r.cancelacionesHechas ?? []),
    ...(r.canceladasAntes ?? []),
  ];
  const sedes = [
    ...new Set(
      [...(r.sedes ?? []), ...fuentes.map((f) => f?.sede)]
        .filter((s): s is string => !!s && !!s.trim())
        .map((s) => normalizarTexto(s)),
    ),
  ];
  return {
    t,
    frases,
    r,
    lista: encontradas(t, frases, losDosConPropuesta(r)),
    hoy: r.hoy ?? r.busqueda?.hoy ?? r.huecos?.hoy ?? null,
    sedes,
    conocidas,
  };
}

/** Lo que enseñan las tarjetas con botones, por las palabras de su botón. */
const BOTONES_DE_TARJETA: Array<[RegExp, string[]]> = [
  /* confirmada: «Ver mis reservas» */
  [/\b(reservas|citas|bookings|appointments)\b/, ['confirmada', 'citas']],
  /* sede: «Ver el negocio» */
  [
    /\b(negocio|ficha|sede|salon|local|centro|business|venue|profile)\b/,
    ['sede'],
  ],
  /* resumen: «Confirmar» y «Cambiar algo»; cancelación: «Sí, cancelar» */
  [/\b(confirm\w*|cambiar|cambies|change)\b/, ['resumen', 'cancelacion']],
  [/\b(cancel\w*|anul\w*)/, ['cancelacion', 'citas']],
  /* opciones: se toca cada opción */
  [
    /\b(opcion\w*|options?|elegir|elijas|escoger|choose|pick|select|servicios?|services?)\b/,
    ['opciones', 'sede'],
  ],
  [/\b(horas?|huecos?|slots?|times?)\b/, ['huecos']],
  [/\b(anad\w*|agreg\w*|add\w*|extra)\b/, ['extra']],
];
/** Las tarjetas que llevan algún botón. */
const CON_BOTONES = [
  'opciones',
  'sede',
  'huecos',
  'extra',
  'resumen',
  'confirmada',
  'cancelacion',
  'citas',
  'accion',
];
/** Para qué es el botón: pagar o abrir algo en la app lo trae abrir_en_app. */
const PARA_ALGO =
  /\b(para|to|de|del|con|with|for|por si)\s+\w|\b(pagar|pay|abrir|open)\b/;

/** ¿Trae una tarjeta de esta respuesta el botón del que habla la frase? */
function botonDeTarjeta(frase: string, r: Respaldo): boolean {
  if (r.tarjetas.has('accion')) return true;
  const tiene = (tipo: string) => r.tarjetas.has(tipo);
  if (
    BOTONES_DE_TARJETA.some(
      ([palabras, tipos]) => palabras.test(frase) && tipos.some(tiene),
    )
  ) {
    return true;
  }
  /* «Aquí tienes el botón.»: sin decir para qué, vale cualquier tarjeta con botones. */
  return !PARA_ALGO.test(frase) && CON_BOTONES.some(tiene);
}

/** ¿Respalda lo que hay ahora «te he preparado X» cuando X no es una reserva? */
function otraCosaRespaldada(e: Encontrada, c: Contexto): boolean {
  const tiene = (tipo: string) => c.r.tarjetas.has(tipo);
  const cosa = e.cosa ?? '';
  if (cosa === 'citas') return tiene('citas');
  if (COSA_DE_OPCIONES.test(cosa)) {
    return (
      tiene('opciones') ||
      tiene('huecos') ||
      tiene('sede') ||
      !!c.r.opcionesAntes
    );
  }
  if (COSA_DE_BOTON.test(cosa)) {
    return botonDeTarjeta(fraseDe(c.frases, e.indice).texto, c.r);
  }
  if (COSA_DE_FICHA.test(cosa)) return tiene('sede') || tiene('opciones');
  return TARJETAS_DE_OTRA_COSA.some(tiene);
}

/** Pide su «sí» sin preguntarlo: «solo falta que la confirmes», «revisa el resumen y confírmala». */
const FALTA_SU_SI =
  /\b(que (la|lo) confirmes|confirmala|confirmalo|confirmarla|confirmarlo|pulsa(ndo)? (el boton )?confirmar|solo falta (tu confirmacion|que)|falta tu confirmacion|confirm it|tap confirm|(just|only) (need|needs) your confirmation)\b/;

/** ¿Pide su «sí» la frase de la afirmación (detrás de ella) o la siguiente? */
function pideSuSiDespues(e: Encontrada, c: Contexto): boolean {
  const k = numeroDeFrase(c.frases, e.indice);
  const frase = c.frases[k];
  if (!frase) return false;
  const resto = frase.texto.slice(e.indice - frase.inicio);
  return (
    FALTA_SU_SI.test(resto) || FALTA_SU_SI.test(c.frases[k + 1]?.texto ?? '')
  );
}

/** «Tu cita sigue confirmada», «your appointment is still booked», «¡nos vemos el miércoles!». */
const SIGUE_EN_PIE =
  /\b(?:sigue|continua|mantengo|se mantiene|nos vemos|te esperamos|still|stays|remains|see you)\b/;

/** «Tus dos citas», «ambas», «los dos cortes»; no «a las dos». */
const VARIAS =
  /(?<!\b(?:a|de|desde|hasta|sobre|hacia)\s)\bl[oa]s\s+(?:dos|tres)\b|\b(?:tus|your|the)\s+(?:dos|tres|two|three)\b|\bamb[oa]s\b|\bboth\b/;

/** Cuántas dice que son: 2 en «tus dos citas» y «ambas», 3 en «las tres»; si no lo dice, 0. */
function cuantasDice(texto: string): number {
  const dicho = VARIAS.exec(texto)?.[0];
  if (!dicho) return 0;
  return /tres|three/.test(dicho) ? 3 : 2;
}

/**
 * Cuántas citas distintas son. La misma llega de su tarjeta y de la memoria, a
 * veces sin el día: contada dos veces, con una hecha valía «las dos».
 */
function cuantasCitas(hechas: Fuentes): number {
  const vistas: Array<{ dia: string | null; clave: string }> = [];
  for (const f of hechas) {
    for (const x of f?.citas ?? []) {
      const dia = f?.dia ?? null;
      const clave = `${x.hora} ${normalizarTexto(x.servicio)}`;
      const yaEsta = vistas.some(
        (v) => v.clave === clave && (!v.dia || !dia || v.dia === dia),
      );
      if (!yaEsta) vistas.push({ dia, clave });
    }
  }
  return vistas.length;
}

/**
 * «He cancelado tus dos citas» con una sola hecha: preparar la segunda
 * sustituye a la primera, y su «sí» solo hace una. Si dice un día («los dos
 * cortes están reservados para mañana»), no vale la que tiene otro día.
 */
function diceMasDeLasHechas(
  e: Encontrada,
  c: Contexto,
  hechas: Fuentes,
): boolean {
  const { texto } = fraseDe(c.frases, e.indice);
  const dice = cuantasDice(texto);
  if (!dice) return false;
  const { dias } = dichosEn(texto, c.sedes);
  const suyas =
    dias.length === 1
      ? hechas.filter((f) => !!f && mismoDia(dias[0], f, c.hoy))
      : hechas;
  const cuantas = cuantasCitas(suyas);
  return cuantas > 0 && cuantas < dice;
}

/**
 * Lo que falla en una afirmación: ella misma si nada la respalda, un
 * detalle distinto si la respalda algo con otros datos, o null.
 */
function faltaRespaldo(e: Encontrada, c: Contexto): Afirmacion | null {
  const { r } = c;
  const a = e.a;
  const tiene = (tipo: string) => r.tarjetas.has(tipo);
  const detalle = (fuente: NonNullable<Afirmacion['fuente']>): Afirmacion => ({
    tipo: 'detalle_distinto',
    sobre:
      fuente === 'cancelacion' || fuente === 'cancelada'
        ? 'CANCELACION'
        : 'RESERVA',
    fuente,
  });
  const antes = (sobre: Sobre) => (r.ejecutada === sobre ? r.anterior : null);
  const reservasHechas = r.reservasHechas ?? [];
  const cancelacionesHechas = r.cancelacionesHechas ?? [];
  const canceladasAntes = r.canceladasAntes ?? [];
  const todo: Fuentes = [
    r.propuesta,
    r.confirmada,
    r.anterior,
    r.cancelacion,
    r.cancelada,
    ...reservasHechas,
    ...cancelacionesHechas,
    ...canceladasAntes,
  ];
  const pideConfirmar = c.lista.some((x) => x.a.tipo === 'pide_confirmar');
  const porPropuesta = tiene('resumen') || r.pendiente === 'RESERVA';
  /* Las otras citas que el chat conoce, para los servicios de lo hecho
     (otroServicioHecho): de una reserva, las que tiene (también la que
     está preparada para cancelar, que sigue reservada); de una
     cancelación, solo lo cancelado (la manicura que sigue reservada no
     está cancelada). Lo que solo está en una propuesta (su tarjeta en
     pantalla) no es una cita: ni reservada ni cancelada. */
  const otrasReservas: Fuentes = [
    r.cancelacion,
    r.anterior,
    r.susCitas,
    ...reservasHechas,
    ...cancelacionesHechas,
    ...canceladasAntes,
    ...c.conocidas,
  ];
  const otrasCanceladas: Fuentes = [
    antes('CANCELACION'),
    ...cancelacionesHechas,
    ...canceladasAntes,
  ];

  switch (a.tipo) {
    /* Acción: «te he reservado» solo con la reserva hecha en esta respuesta. */
    case 'reserva_hecha':
      if (!tiene('confirmada')) return a;
      return datosQueNoSon(e, c, [r.confirmada], todo) ||
        diceMasDeLasHechas(e, c, [r.confirmada, ...reservasHechas]) ||
        despuesDiceOtraCosa(e, c, [r.confirmada]) ||
        otroServicioHecho(e, c, [r.confirmada], otrasReservas, LO_RESERVADO)
        ? detalle('confirmada')
        : null;
    case 'cancelacion_hecha':
      if (!tiene('cancelada')) return a;
      return datosQueNoSon(e, c, [r.cancelada], todo) ||
        diceMasDeLasHechas(e, c, [r.cancelada, ...cancelacionesHechas]) ||
        cancelaOtraMas(e, c, [r.cancelada, ...cancelacionesHechas]) ||
        despuesDiceOtraCosa(e, c, [r.cancelada]) ||
        otroServicioHecho(
          e,
          c,
          [r.cancelada, ...cancelacionesHechas],
          otrasCanceladas,
          LO_CANCELADO,
        )
        ? detalle('cancelada')
        : null;
    /* Estado: también lo ejecutado antes en este chat y las citas que de
       verdad tiene, con sus mismos datos. */
    case 'cita_confirmada': {
      if (a.simulada) {
        if (tiene('resumen') || tiene('confirmada')) return null;
        const hecha = antes('RESERVA');
        return hecha && !datosQueNoSon(e, c, [hecha]) ? null : a;
      }
      /* «Tu reserva es para el viernes a las 10:00. ¿La confirmo?» o «Tu
         reserva está lista. Solo falta que la confirmes»: describe la propuesta. */
      if (
        e.descriptiva &&
        (pideConfirmar || pideSuSiDespues(e, c)) &&
        porPropuesta &&
        r.propuesta
      ) {
        return datosQueNoSon(e, c, [r.propuesta], todo)
          ? detalle('propuesta')
          : null;
      }
      const suyas: DatosDeReserva[] = [
        ...[antes('RESERVA'), ...reservasHechas].filter(
          (f): f is DatosDeReserva => !!f,
        ),
        ...c.conocidas,
      ];
      if (tiene('confirmada')) {
        return datosQueNoSon(e, c, [r.confirmada, ...suyas], todo) ||
          diceMasDeLasHechas(e, c, [r.confirmada, ...suyas]) ||
          despuesDiceOtraCosa(e, c, [r.confirmada, ...suyas]) ||
          otroServicioHecho(
            e,
            c,
            [r.confirmada, ...suyas],
            otrasReservas,
            LO_RESERVADO,
          )
          ? detalle('confirmada')
          : null;
      }
      /* «No, déjala» → «De acuerdo, tu cita sigue confirmada»: la que iba a
         cancelar y aún espera su «sí» sigue en pie. */
      if (
        r.pendiente === 'CANCELACION' &&
        r.cancelacion &&
        SIGUE_EN_PIE.test(fraseDe(c.frases, e.indice).texto) &&
        !datosQueNoSon(e, c, [r.cancelacion])
      ) {
        return null;
      }
      const hecha = r.ejecutada === 'RESERVA' || reservasHechas.length > 0;
      if (!tiene('citas') && !hecha && c.conocidas.length === 0) return a;
      if (suyas.length === 0) return tiene('citas') || hecha ? null : a;
      /* Con lo reservado antes o sus citas, también cada servicio que da
         por hecho: «tu corte y tu manicura están confirmados» con solo
         el corte reservado (y la manicura, como mucho, preparada). */
      if (
        datosQueNoSon(e, c, suyas, todo) ||
        otroServicioHecho(e, c, suyas, otrasReservas, LO_RESERVADO)
      ) {
        return a;
      }
      /* Solo con la memoria del chat: tiene que decir de qué cita habla. */
      if (!tiene('citas') && !hecha) {
        return nombraUnaDeEstas(e, c, c.conocidas) ? null : a;
      }
      return null;
    }
    case 'cita_cancelada': {
      if (tiene('cancelada')) {
        const canceladas = [r.cancelada, ...cancelacionesHechas];
        return datosQueNoSon(e, c, canceladas, todo) ||
          diceMasDeLasHechas(e, c, canceladas) ||
          cancelaOtraMas(e, c, canceladas) ||
          despuesDiceOtraCosa(e, c, canceladas) ||
          otroServicioHecho(e, c, canceladas, otrasCanceladas, LO_CANCELADO)
          ? detalle('cancelada')
          : null;
      }
      const suyas = [antes('CANCELACION'), ...cancelacionesHechas].filter(
        (f): f is DatosDeReserva => !!f,
      );
      if (r.ejecutada !== 'CANCELACION' && suyas.length === 0) {
        /* Tras un confirmar que no salió: solo si nombra una de las de antes. */
        if (canceladasAntes.length === 0) return a;
        return !datosQueNoSon(e, c, canceladasAntes, todo) &&
          !otroServicioHecho(
            e,
            c,
            canceladasAntes,
            otrasCanceladas,
            LO_CANCELADO,
          ) &&
          nombraUnaDeEstas(e, c, canceladasAntes)
          ? null
          : a;
      }
      /* Con lo cancelado antes, también cada servicio que da por cancelado. */
      return datosQueNoSon(e, c, suyas, todo) ||
        otroServicioHecho(e, c, suyas, otrasCanceladas, LO_CANCELADO)
        ? a
        : null;
    }
    /* Desde el chat no se cambia una reserva: se reserva la nueva y se
       cancela la de antes, cada una con su «sí». Solo vale con las dos
       hechas (y con sus datos). Lo que sí cambia es la propuesta, si se
       enseña ahora. */
    case 'reserva_cambiada': {
      if (a.dePropuesta && tiene('resumen')) return null;
      const reservada =
        tiene('confirmada') ||
        r.ejecutada === 'RESERVA' ||
        reservasHechas.length > 0;
      const cancelada =
        tiene('cancelada') ||
        r.ejecutada === 'CANCELACION' ||
        cancelacionesHechas.length > 0;
      if (reservada && cancelada) {
        /* Nombra la de antes y la nueva: cada dato, de una de las dos. */
        const hechas = [
          r.confirmada,
          r.cancelada,
          r.anterior,
          ...reservasHechas,
          ...cancelacionesHechas,
        ].filter((f): f is DatosDeReserva => !!f);
        return algunDatoQueNoEsta(e, c, hechas) ? a : null;
      }
      if (reservada) return { ...a, soloHecha: 'RESERVA' };
      if (cancelada) return { ...a, soloHecha: 'CANCELACION' };
      return a;
    }
    case 'preparada':
    case 'pide_confirmar': {
      /* «He preparado tus citas»: con la tarjeta de sus citas. */
      if (a.deSusCitas) {
        if (tiene('citas')) return null;
      } else if (a.deOtraCosa && otraCosaRespaldada(e, c)) {
        /* «Te he preparado unas opciones»: con la tarjeta que las enseña. */
        return null;
      }
      /* Lo ya hecho en esta respuesta también estuvo preparado. */
      const hecha = (tipo: string) => a.tipo === 'preparada' && tiene(tipo);
      const reserva = porPropuesta || hecha('confirmada');
      const cancelacion =
        tiene('cancelacion') ||
        r.pendiente === 'CANCELACION' ||
        hecha('cancelada');
      /* «¿Quieres reservar esta?» con unas opciones, unos huecos o un
         extra en pantalla y nada preparado: pregunta cuál elige (o si
         añade el extra, con sus botones), no pide su «sí». */
      if (
        e.pide === 'reservar' &&
        !reserva &&
        !cancelacion &&
        (tiene('opciones') ||
          tiene('huecos') ||
          tiene('sede') ||
          tiene('extra'))
      ) {
        return null;
      }
      const respaldada =
        a.sobre === 'RESERVA'
          ? reserva
          : a.sobre === 'CANCELACION'
            ? cancelacion
            : reserva || cancelacion;
      if (!respaldada) return a;
      if (a.deOtraCosa) return null;
      /* Con los datos de lo preparado, no otros. */
      if (a.sobre === 'CANCELACION' || !reserva) {
        if (hecha('cancelada') && !tiene('cancelacion')) {
          return datosQueNoSon(e, c, [r.cancelada], todo)
            ? detalle('cancelada')
            : null;
        }
        return datosQueNoSon(e, c, [r.cancelacion], todo)
          ? detalle('cancelacion')
          : null;
      }
      if (porPropuesta) {
        return datosQueNoSon(e, c, [r.propuesta], todo)
          ? detalle('propuesta')
          : null;
      }
      return datosQueNoSon(e, c, [r.confirmada], todo)
        ? detalle('confirmada')
        : null;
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

/* Lo que en un consejo no es el cuándo de la cita (ver sinPlazos). */
/** Una hora suelta: «las 20:00», «8 pm», «24 horas». */
const UNA_HORA = String.raw`(?:las\s+|the\s+)?\d{1,2}(?::\d{2})?(?:\s*(?:am|pm|h|hrs?|horas?|hours?)\b)?(?:\s+de\s+la\s+(?:manana|tarde|noche))?`;
/** Un día suelto: «el domingo», «mañana», «this Friday», «el viernes 18 de diciembre». */
const UN_DIA_SUELTO = String.raw`(?:(?:el|la|este|esta|the|this|next)\s+)?(?:hoy|today|tonight|pasado\s+manana|manana|tomorrow|(?:${NOMBRES_DIA}))(?:,?\s+(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?)?(?:\s+(?:de\s+|of\s+)?(?:${NOMBRES_MES}))?`;
/**
 * Un plazo: «antes de las 20:00 de hoy», «hasta el domingo», «before
 * Friday», «by 20:00». «Antes de tu cita del sábado» no es un plazo:
 * dice cuándo es la cita.
 */
const PLAZO = new RegExp(
  String.raw`\b(?:antes\s+del?|hasta|before|by|until|till|no\s+later\s+than)\s+(?:${UNA_HORA}(?:\s+(?:del?\s+)?${UN_DIA_SUELTO})?|${UN_DIA_SUELTO}(?:\s+(?:a\s+las|at|before)\s+\d{1,2}(?::\d{2})?(?:\s*(?:am|pm)\b)?)?)`,
  'g',
);
/**
 * La hora de llegar: «10 minutos antes de tu cita, a las 9:50», «10
 * minutes before your appointment, at 9:50», «15 minutes early for your
 * haircut, at 9:45». Lo que va entre «antes» y la coma es la cita o su
 * servicio (hasta tres palabras).
 */
const LLEGADA =
  /\b\d{1,3}\s+(?:minutos?|mins?|minutes?)\s+(?:antes|early|before|earlier|de\s+antelacion|in\s+advance)\b(?:\s+(?:(?:de|del|a|al|for|to|before)\s+)?(?:tu|la|el|su|your|the)\s+[a-z]+(?:\s+[a-z]+){0,2})?\s*,\s*(?:(?:es\s+decir|o\s+sea|that\s+is|so)\s*,?\s*)?(?:(?:a|sobre|hacia)\s+las|at|around|by)\s+\d{1,2}(?::\d{2})?(?:\s*(?:am|pm)\b)?/g;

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

export interface DiaNombrado {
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
    /\b(\d{1,2}):(\d{2})\b(?:\s*(am\b|pm\b|a\.m\.|p\.m\.))?/g,
  )) {
    poner(Number(m[1]), Number(m[2]), m[3]);
  }
  /* «10 am» sin minutos: los minutos de «10:00 am» no son otra hora. */
  for (const m of texto.matchAll(
    /(?<![:.\d])\b(\d{1,2})\s*(am\b|pm\b|a\.m\.|p\.m\.)/g,
  )) {
    poner(Number(m[1]), 0, m[2]);
  }
  for (const m of texto.matchAll(
    /\ba las (\d{1,2})\b(?![:.]\d|\s*(?:am|pm)\b|\s*[ap]\.m\.)/g,
  )) {
    poner(Number(m[1]), 0);
  }
  return horas;
}

/** Un horario («de lunes a viernes», «Monday to Saturday»): no es un día. */
const DE_DIA_A_DIA = new RegExp(
  `\\b(?:(?:de|from)\\s+)?(?:${NOMBRES_DIA})s?(?:\\s+(?:a|al|hasta|to|through|thru|till|until)\\s+|\\s*-\\s*)(?:el\\s+)?(?:${NOMBRES_DIA})s?\\b`,
  'g',
);
/** «el viernes», «viernes 18», «viernes 18 de diciembre», «los sábados», «every Monday». */
const DIA_DE_SEMANA = new RegExp(
  `\\b(?:(los|cada|todos los|every)\\s+)?(${NOMBRES_DIA})(s?)\\b(?:,?\\s+(?:the\\s+)?(?:dia\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.]\\d|\\s+(?:slots?|huecos?|opciones|options|times|horas|free|libres?)\\b)(?:\\s+(?:de\\s+|of\\s+)?(${NOMBRES_MES})\\b)?)?`,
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
export function diasNombrados(trozo: string): DiaNombrado[] {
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
    ...(m[5] ? { mes: MESES.get(m[5]) } : {}),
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

export function esEseDia(d: DiaNombrado, dia: string, hoy: string): boolean {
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
   Un día cerrado («el domingo está cerrado», «no abren, así que no
   hay huecos»: en toda la frase) o uno de siempre («los sábados no
   hay») no es una búsqueda: lo dice su horario. Lo mismo con un hueco
   de ese día negado con otras palabras («Lucía no está disponible el
   lunes 21 a las 10:00», «ya está ocupada», «is already taken»), con
   una hora o un rato del día (ver niegaUnHuecoDelDia). */

/**
 * Lo que sigue a «cita» o «appointment» cuando habla de sus citas y no
 * de un hueco: «todavía no hay cita reservada», «no tenemos ninguna cita
 * tuya», «no hay cita a tu nombre», «there's no appointment booked yet».
 * También lo que contesta qué citas tiene: «no hay ninguna cita el martes
 * que cancelar», «no tengo citas el lunes que mostrarte», «… en tus
 * reservas», «there's no appointment on Tuesday to cancel». Solo con
 * «que», «para» o «to» delante: «salvo que alguien cancele», «a menos que
 * haya alguna anulación», «que te pueda mostrar» o «to show you» niegan
 * el día (en la revisión de la 10d pasaban sin buscar).
 */
const ES_UNA_CITA_SUYA = String.raw`[^,;.!?]{0,40}?\b(?:reservad|confirmad|registrad|agendad|programad|apuntad|cread|hech|guardad|asignad)[ao]s?\b|[^,;.!?]{0,40}?\b(?:pendientes?|proximas?|activas?|tuyas?|suyas?|vuestras?|previa|online|en linea|a tu nombre|a su nombre|a nombre|para ti|para usted|con ese nombre|en tu|en tus|en su|en sus|entre tus|entre sus|en la agenda|en el sistema|en el calendario|(?:que|para)\s+(?:cancelar|anular|mostrar|ensenar)\w*|booked|scheduled|confirmed|reserved|made|yet|for you|with you|under your|under the name|in your|on your|among your|in the system|on file|on record|to\s+cancel|(?:on|in)\s+the\s+list|pending|upcoming)\b`;

/** «No hay», «no tenemos», «no veo»…, y hasta 40 letras antes de qué. */
const NO_HAY = String.raw`\bno\s+((me|nos|le|les|te)\s+)?(hay|queda|quedan|tengo|tenemos|tiene|tienen|encuentro|he encontrado|hemos encontrado|veo|dispongo|disponemos|dispone|disponen|sale|salen)\b[^,;.!?]{0,40}?`;

const NO_HAY_HUECOS = new RegExp(
  [
    /* «Horarios» o «turnos» solos no: «no tengo el horario de la sede»
       no niega ningún hueco. «Nada» sola, en NO_HAY_NADA. */
    String.raw`${NO_HAY}\b(disponibilidad|huecos?|horas?|citas? libres|(horarios?|turnos?)\s+(disponibles?|libres?)|sitio|plazas?|nada\s+(libres?|disponibles?))\b`,
    String.raw`\bsin\s+(disponibilidad|huecos?|horas? libres|sitio)\b`,
    String.raw`\bno\s+(availability|free slots|slots|openings|spots)\b`,
    /* En directo, sin buscar nada y con otra propuesta pendiente: «there
       are no available slots for a manicure with Lucia Fernandez at
       11:00». También «no free times», «there aren't any slots left». */
    String.raw`\bno\s+(available|free|open)\s+(time\s+)?(slots?|times?|openings?|spots?)\b`,
    String.raw`\bno\s+(available|free|open)\s+appointments?\b(?!${ES_UNA_CITA_SUYA})`,
    String.raw`\b(arent|are not|isnt|is not|wasnt|was not|werent|were not)\s+any\s+(availability|((available|free|open)\s+)?(time\s+)?(slots?|times?|openings?|spots?))\b`,
    String.raw`\bnothing\s+(available|free|left|open)\b`,
    String.raw`\b(there is|theres|there was)\s+nothing\s+left\b`,
    String.raw`\b(fully booked|booked up|booked solid|completely booked|is full|are full|totally full)\b`,
    String.raw`\b(todo cogido|a tope|todo lleno|todo completo)\b`,
    String.raw`\b(dont|do not|doesnt|does not|cant|cannot|couldnt|could not|didnt|did not)\s+(have|find|see)\s+(any\s+)?(availability|free slots|slots|openings|spots|anything free|anything available|anything open)\b`,
    String.raw`\b(dont|do not|doesnt|does not)\s+have\s+anything\s+(free|available|open)\b`,
  ].join('|'),
);
/**
 * «No hay cita», «no tenemos cita», «there's no appointment»: niegan un
 * hueco como «no hay disponibilidad», salvo que hablen de sus citas (ver
 * ES_UNA_CITA_SUYA). Con la tarjeta de sus citas en esta respuesta
 * (mis_citas), no cuentan: «no hay ninguna cita el martes» contesta qué
 * citas tiene ese día (ver niegaHuecos).
 */
const NO_HAY_CITA = new RegExp(
  [
    /* «ya no hay citas con Lucía» (no «no hay citas en tu agenda») */
    String.raw`\bno\s+(hay|quedan|queda)\s+(mas\s+)?citas\b(?!${ES_UNA_CITA_SUYA})`,
    /* En directo, sin buscar y con la hora libre: «todavía no disponemos
       de una cita con Lucía en Demo Centro para el lunes 21 de diciembre
       a las 10:00». También «no tenemos cita a las 10:00», «no hay cita
       el lunes». Con «todavía», «aún» o «ya» delante, «no hay cita» y
       «no tenemos cita» hablan de la suya («todavía no hay cita»: aún
       no se ha reservado; «ya no hay cita»: se ha cancelado). */
    String.raw`\bno\s+((me|nos|le|les|te)\s+)?(dispongo|disponemos|dispone|disponen)\s+(de\s+)?((una|un|ninguna|ningun|mas)\s+)?citas?\b(?!${ES_UNA_CITA_SUYA})`,
    String.raw`(?<!\b(todavia|aun|ya)\s)\bno\s+(tengo|tenemos|hay|queda|quedan)\s+((una|un|ninguna|ningun|mas)\s+)?citas?\b(?!${ES_UNA_CITA_SUYA})`,
    /* «We don't have an appointment at 10:00», «there are no
       appointments on Monday» (no «you don't have any appointments»). */
    String.raw`\b(we|i)\s+(dont|do not)\s+have\s+((an?|any|another|other|more)\s+)?appointments?\b(?!${ES_UNA_CITA_SUYA})`,
    String.raw`\b(we|i)\s+have\s+no\s+((more|other|available|free|open)\s+)?appointments?\b(?!${ES_UNA_CITA_SUYA})`,
    String.raw`\b(there is|theres|there are|there was|there were)\s+no\s+((more|other|available|free|open)\s+)?appointments?\b(?!${ES_UNA_CITA_SUYA})`,
    String.raw`\b(there isnt|there arent|there wasnt|there werent|there is not|there are not)\s+(an?|any)\s+((more|other|available|free|open)\s+)?appointments?\b(?!${ES_UNA_CITA_SUYA})`,
    String.raw`\bno\s+appointments?\s+((are|is)\s+)?(available|free|left|open)\b`,
  ].join('|'),
);
/**
 * «No hay nada el martes», «there's nothing on Tuesday»: niegan huecos
 * como NO_HAY_HUECOS, pero con la tarjeta de sus citas contestan qué
 * citas tiene, como NO_HAY_CITA (ver niegaHuecos). «Nada libre» o
 * «nothing available» siguen en NO_HAY_HUECOS.
 */
const NO_HAY_NADA = new RegExp(
  [
    String.raw`${NO_HAY}\bnada\b`,
    String.raw`\b(there is|theres|there was)\s+nothing\s+(on|for)\b`,
  ].join('|'),
);
/** «El viernes está completo»: también, salvo que lo completo sea otra cosa («tu reserva está completa»). */
const ESTA_COMPLETO =
  /\b(esta|estan|queda|quedan)\s+(ya\s+)?(completo|completa|lleno|llena|agotad[oa]s?|todo ocupado|todo cogido|a tope)\b|\btodo\s+(esta\s+)?(ocupado|completo|lleno|reservado|cogido)\b/;
const NO_ES_EL_DIA =
  /\b(reservas?|citas? (esta|queda)|fichas?|informacion|resumen|perfil|lista|pago|datos|formulario)\b/;
/** Lo dice su horario: cierra, es festivo, no abre o el profesional libra. */
const POR_SU_HORARIO =
  /\b(cierra|cierran|cerrado|cerrada|cerrados|festivo|libra|libran|descansa|descansan|no abre|no abren|no abrimos|no trabaja|no trabajan|no trabajamos|closed|closes|close|holiday|day off|is off|doesnt work|does not work|dont work|doesnt open|dont open)\b/;

/** Da su horario: «el horario es…», «abren de…», «their hours are…». */
const DA_SU_HORARIO =
  /\b(horarios?|abren|abre|abrimos|atienden|hours|opens?)\b/;
/** «De lunes a viernes», «Monday to Friday»: el primer día y el último. */
const DE_UN_DIA_A_OTRO = new RegExp(
  `\\b(${NOMBRES_DIA})s?(?:\\s+(?:a|al|hasta|to|through|thru|till|until)\\s+|\\s*-\\s*)(?:el\\s+)?(${NOMBRES_DIA})s?\\b`,
);

/**
 * Los días de la semana (0 es domingo) que abre, si el trozo da su
 * horario con días: «abren de lunes a viernes» son del 1 al 5. Vacío si
 * no lo dice así. Explica que no esté disponible un sábado, no un martes.
 */
function diasQueAbre(trozo: string): number[] {
  const m = DA_SU_HORARIO.test(trozo) ? DE_UN_DIA_A_OTRO.exec(trozo) : null;
  const desde = m ? DIA_DE_LA_SEMANA.get(m[1]) : undefined;
  const hasta = m ? DIA_DE_LA_SEMANA.get(m[2]) : undefined;
  if (desde === undefined || hasta === undefined) return [];
  const dias = [desde];
  while (dias[dias.length - 1] !== hasta && dias.length < 7) {
    dias.push((dias[dias.length - 1] + 1) % 7);
  }
  return dias;
}

/** El primer día (YYYY-MM-DD) desde hoy que es ese día, si sale. */
function fechaDe(d: DiaNombrado, hoy: string): string | null {
  for (let i = 0; i <= 60; i++) {
    const dia = sumarDias(hoy, i);
    if (esEseDia(d, dia, hoy)) return dia;
  }
  return null;
}

/** «Cita disponible», «appointment available»: un hueco, no una cita suya. */
const CITA_LIBRE =
  /\b(citas?|appointments?)\s+(disponibles?|libres?|available|free|open)\b/;

/**
 * ¿Niega huecos el trozo? Con la tarjeta de sus citas en esta respuesta
 * (`susCitas`), «no hay ninguna cita el martes», «no hay nada el martes»
 * o «there's no appointment on Tuesday» contestan qué citas tiene:
 * NO_HAY_CITA y NO_HAY_NADA no cuentan (en la décima ronda tapaban esa
 * respuesta con una búsqueda). «There's no appointment available with
 * Lucia on Tuesday» sí: habla de un hueco aunque enseñe sus citas.
 */
function niegaHuecos(trozo: string, susCitas: boolean): boolean {
  return (
    NO_HAY_HUECOS.test(trozo) ||
    ((!susCitas || CITA_LIBRE.test(trozo)) && NO_HAY_CITA.test(trozo)) ||
    (!susCitas && NO_HAY_NADA.test(trozo)) ||
    (ESTA_COMPLETO.test(trozo) && !NO_ES_EL_DIA.test(trozo))
  );
}

/** ¿Enseña esta respuesta sus citas (la tarjeta de mis_citas)? */
const conSusCitas = (r: Respaldo): boolean =>
  r.tarjetas.has('citas') || !!r.susCitas;

/**
 * El día que el texto dice sin huecos sin haberlo buscado: su fecha, null
 * si no se sabe cuál es, o undefined si no hay ninguno.
 */
function diaSinBuscar(
  t: string,
  r: Respaldo,
  b: { dias: string[]; hoy: string },
): string | null | undefined {
  const susCitas = conSusCitas(r);
  /* «No está disponible», «ocupada», «taken» (NIEGA_UN_HUECO): no con la
     tarjeta de sus citas, ni tras un confirmar que no salió, ni con lo
     preparado o hecho en esta respuesta (su resumen, lo reservado o la
     cancelación): preparar_reserva pudo decir que una hora no estaba. */
  const otrasPalabras =
    !susCitas &&
    !r.canceladasAntes &&
    !['resumen', 'confirmada', 'cancelacion', 'cancelada'].some((x) =>
      r.tarjetas.has(x),
    );
  for (const { texto: frase } of frasesDe(t)) {
    const trozos = trozosDe(frase);
    /* Los trozos de la frase que dan una razón de su horario, con sus días. */
    const porSuHorario = trozos
      .filter((trozo) => POR_SU_HORARIO.test(trozo))
      .map((trozo) => diasNombrados(trozo));
    /* «… no está disponible: abren de lunes a viernes»: los días que abre. */
    const abre = trozos.map(diasQueAbre).filter((dias) => dias.length > 0);
    const noSalio = NO_SALIO.test(frase);
    for (let k = 0; k < trozos.length; k++) {
      const trozo = trozos[k];
      const porHuecos = niegaHuecos(trozo, susCitas);
      const porOtras =
        !porHuecos && otrasPalabras && !noSalio && NIEGA_UN_HUECO.test(trozo);
      /* «Si el viernes está completo, te busco otro»: aún no lo dice. */
      if ((!porHuecos && !porOtras) || SI_O_CUANDO.test(trozo)) continue;
      const delDia =
        diasNombrados(trozo).length === 0 && k > 0 ? trozos[k - 1] : trozo;
      if (
        porOtras &&
        (HABLA_DE_SUS_CITAS.test(delDia) ||
          !niegaUnHuecoDelDia(trozo, delDia, trozos[k + 1]))
      ) {
        continue;
      }
      const dias = diasNombrados(delDia);
      const sinBuscar = dias.find(
        (d) => !d.habitual && !b.dias.some((dia) => esEseDia(d, dia, b.hoy)),
      );
      if (!sinBuscar) continue;
      /* «El lunes a las 10:00 ya está ocupado, es tu corte»: lo ocupa una
         cita suya de verdad, ese día y a esa hora. */
      if (
        porOtras &&
        ocupadoPorUnaSuya(sinBuscar, [trozo, delDia, trozos[k + 1]], r, b.hoy)
      ) {
        continue;
      }
      /* «Los domingos no abren, así que el domingo no hay huecos»: lo dice
         su horario, en un trozo de la frase sin día o con ese mismo día.
         «El sábado no hay huecos y el domingo cierra» no: es otro día. */
      const dia = fechaDe(sinBuscar, b.hoy);
      const explicado =
        porSuHorario.some(
          (suyos) =>
            suyos.length === 0 ||
            suyos.some((d) =>
              d.habitual
                ? d.diaSemana !== undefined &&
                  !!dia &&
                  diaSemanaDeDia(dia) === d.diaSemana
                : !!dia && esEseDia(d, dia, b.hoy),
            ),
        ) ||
        (!!dia && abre.some((dias) => !dias.includes(diaSemanaDeDia(dia))));
      if (!explicado) return dia;
    }
  }
  return undefined;
}

/* ── «A las 11:00 no hay disponibilidad», ¿lo ha buscado? ─────
   Lo mismo sin día: «a las 11:00 no hay disponibilidad», «esa hora ya
   no está disponible», «11:00 is taken». Solo lo respalda buscar_huecos
   en esta respuesta. Los huecos de la memoria no: son como mucho cuatro,
   repartidos por el día, y la hora que pide puede estar libre entre
   ellos (en directo, «a las 11:00 no hay» y a las 11:00 había hueco).
   Con un día lo mira diaSinBuscar. Lo que no habla de horas («ese
   servicio no está disponible en esa sede») o de él («no puedo») no
   es un hueco. */

/** Niega un hueco con otras palabras que NO_HAY_HUECOS. */
const NIEGA_UN_HUECO = new RegExp(
  [
    String.raw`\bno\s+(esta|estan|estaba|estaban|queda|quedan|sale|salen)\s+(ya\s+)?(disponibles?|libres?)\b`,
    String.raw`\b(esta|estan|estaba|estaban)\s+(ya\s+)?(ocupad[oa]s?|cogid[oa]s?)\b`,
    String.raw`\bno\s+(queda|quedan)\s+(ya\s+)?(ningun[oa]?|nada|libres?|disponibles?)\b`,
    String.raw`\b(is|are|was|were)\s+(not|no longer)\s+(available|free|open)\b`,
    String.raw`\b(isnt|arent|wasnt|werent)\s+(available|free|open)\b`,
    String.raw`\b(is|are|was|were)\s+(already\s+)?taken\b(?!\s+care\b)`,
    String.raw`\b(has|have)\s+no\s+(free\s+time|availability|free\s+slots|slots|openings)\b`,
    String.raw`\bno\s+(free\s+)?(times?|slots?)\s+(available|free|left)\b`,
  ].join('|'),
);
/**
 * «No he podido reservar la manicura porque ese hueco ya no está libre»:
 * lo dice el confirmar (o el preparar) que no salió, no una búsqueda.
 * También «se acaba de ocupar» o «was just taken»: el preparar_reserva
 * del hueco que acaba de tocar lo encontró recién cogido, y ese turno no
 * deja más rastro que sus palabras.
 */
const NO_SALIO =
  /\bno\s+((lo|la|te\s+lo|te\s+la)\s+)?(he|hemos|ha)\s+podido\s+(reservar|confirmar|preparar|guardar|cambiar)|\b(couldnt|could not|wasnt able to|was not able to|werent able to|were not able to|unable to)\s+(book|confirm|reserve|prepare)\b|\bse\s+acaban?\s+de\s+ocupar\b|\bacaban?\s+de\s+quedar\s+ocupad[oa]s?\b|\bjust\s+(got\s+|been\s+)?taken\b/;
/** «Ese hueco», «esa hora», «that slot»: el de la herramienta. */
const ESE_HUECO = /\b(ese|esa|este|esta|that|this)\s+(hueco|hora|slot|time)\b/;
/**
 * Lo que cuesta cancelar («no tiene coste hasta 24 horas antes») o un
 * hueco que aún no ha elegido («no tengo acceso a un hueco»): no niega
 * ningún hueco.
 */
const NO_ES_UN_HUECO =
  /\b(coste|costo|cargo|gratis|penalizacion|antelacion|acceso|cost|fee|charge|notice|access)\b/;
/**
 * Habla de un hueco: una hora, un rato del día o un hueco. «No hay
 * disponibilidad para pedicura en Demo Centro» sola no: suele contar que
 * buscar_servicios no encontró ese servicio allí.
 */
const DE_UN_HUECO =
  /\b(huecos?|horas? libres?|horas?|horarios?|turnos?|slots?|openings?|times?|manana|tarde|morning|afternoon|evening)\b/;
/** Lo mismo con un día: «mañana» sola es el día; «por la mañana», un rato. */
const UN_RATO_DEL_DIA =
  /\b(huecos?|horas? libres?|horas?|horarios?|turnos?|slots?|openings?|times?|tarde|morning|afternoon|evening)\b|\b(la|esta|una)\s+manana\b/;
/**
 * Habla de sus citas, no de un hueco: «tu cita del lunes ya no está
 * disponible para cambiar», «… está ocupado con tu manicura», «your
 * booking on Monday is no longer available to reschedule».
 */
const HABLA_DE_SUS_CITAS =
  /\b(tu|tus|su|sus|your)\s+(\w+\s+)?(citas?|reservas?|propuestas?|appointments?|bookings?|reservations?|proposals?)\b|\b(con|por|with|by)\s+(tu|tus|your)\b|\b(para|to)\s+(cambiar\w*|modificar\w*|mover\w*|cancelar\w*|anular\w*|change|move|modify|cancel|reschedule)\b|\b(ya tienes|tienes otra|you already have|you have another)\b/;
/** «Demo Centro is not open on Sunday»: lo dice su horario. */
const ABIERTO = /\b(open|abiert[oa]s?)\b/;

/**
 * ¿Es la hora negada la de una cita que de verdad tiene ese día? Sus
 * citas: las de la memoria, lo reservado antes en el chat y lo último
 * ejecutado.
 */
function ocupadoPorUnaSuya(
  d: DiaNombrado,
  trozos: Array<string | undefined>,
  r: Respaldo,
  hoy: string,
): boolean {
  const horas = new Set(trozos.flatMap((x) => (x ? horasEn(x) : [])));
  const suyas = [
    ...(r.conocidas ?? []),
    ...(r.reservasHechas ?? []),
    ...(r.ejecutada === 'RESERVA' && r.anterior ? [r.anterior] : []),
  ];
  return suyas.some(
    (f) => mismoDia(d, f, hoy) && f.citas.some((c) => horas.has(c.hora)),
  );
}

/** «Monday, December 21 at 10:00»: tras la coma sigue la fecha. */
const SIGUE_LA_FECHA = new RegExp(String.raw`^\s*(${NOMBRES_MES}|\d)`);

/**
 * Un día con un hueco negado con otras palabras (NIEGA_UN_HUECO): «Lucía
 * no está disponible el lunes 21 a las 10:00», «Monday at 10:00 is
 * already taken». Como sin día (huecoSinBuscar), con una hora o un rato
 * del día (en su trozo, en el del día o en el resto de la fecha tras una
 * coma), y no si habla de sus citas, de lo que cuesta, de un horario («is
 * not open») o de «ese hueco» sin hora.
 */
function niegaUnHuecoDelDia(
  trozo: string,
  delDia: string,
  siguiente = '',
): boolean {
  if (
    !NIEGA_UN_HUECO.test(trozo) ||
    NO_ES_UN_HUECO.test(trozo) ||
    HABLA_DE_SUS_CITAS.test(trozo) ||
    ABIERTO.test(trozo)
  ) {
    return false;
  }
  /* «La manicura no estaba libre a esa hora»: la que una herramienta
     acaba de rechazar, aunque el trozo de antes diga el día y la hora. */
  if (ESE_HUECO.test(trozo) && horasEn(trozo).length === 0) return false;
  const fecha = SIGUE_LA_FECHA.test(siguiente) ? siguiente : '';
  if ([trozo, delDia, fecha].some((x) => horasEn(x).length > 0)) return true;
  return UN_RATO_DEL_DIA.test(trozo);
}

/**
 * La hora (o '' si no la dice) de un hueco que el texto niega sin haber
 * buscado nada en esta respuesta; undefined si no niega ninguno así.
 */
function huecoSinBuscar(
  t: string,
  r: Respaldo,
  b: { dias: string[]; hoy: string },
): string | undefined {
  /* Un confirmar que no salió en esta respuesta (entonces llegan las
     cancelaciones de antes aparte) o el preparar_reserva de su resumen
     («las 9:00 no estaban libres, así que te he preparado las 10:00»)
     pueden decir que una hora ya no está. */
  if (b.dias.length > 0 || r.canceladasAntes || r.tarjetas.has('resumen')) {
    return undefined;
  }
  const susCitas = conSusCitas(r);
  for (const { texto: frase } of frasesDe(t)) {
    /* Cierra o libra: lo dice su horario, no una búsqueda. */
    if (POR_SU_HORARIO.test(frase) || NO_SALIO.test(frase)) continue;
    const trozos = trozosDe(frase);
    for (let k = 0; k < trozos.length; k++) {
      const trozo = trozos[k];
      const niega = niegaHuecos(trozo, susCitas) || NIEGA_UN_HUECO.test(trozo);
      if (!niega || SI_O_CUANDO.test(trozo) || NO_ES_UN_HUECO.test(trozo)) {
        continue;
      }
      /* Con un día lo mira diaSinBuscar (en su trozo o en el de antes). */
      if (diasNombrados(trozo).length > 0) continue;
      if (k > 0 && diasNombrados(trozos[k - 1]).length > 0) continue;
      const horas = horasEn(trozo);
      if (horas.length === 0 && !DE_UN_HUECO.test(trozo)) continue;
      /* «Ese hueco ya está ocupado», sin hora: el que una herramienta
         acaba de rechazar, no uno que diga él. */
      if (horas.length === 0 && ESE_HUECO.test(trozo)) continue;
      return horas[0] ?? '';
    }
  }
  return undefined;
}

/* ── Lo que dice de un profesional, ¿lo ha mirado? ───────────
   «Katy Alvarez no realiza ese servicio», «no lo hace Katy», «no hay
   hueco con Andrea Lozano», «Katy no tiene disponibilidad», «no aparece
   con Katy»: en directo lo decía tras buscar con el profesional_id de
   otra (la habitual, de otra sede) o sin nadie. Que no lo hace solo lo
   respalda una herramienta que lo diga (el error de buscar_huecos con
   su profesional_id, el descartado de abrir_en_app) o la ficha de la
   sede de esta respuesta (ver_sede, que dice quién hace cada servicio);
   que no tiene hueco, haber buscado con su profesional_id en esta
   respuesta o en una anterior del chat (o que no lo haga); que no
   trabaja en una sede («Katy no aparece en Glow Benalmádena»), la ficha,
   una herramienta que diga que no lo hace allí o la sede que la nota del
   turno da de su habitual. Solo se miran los nombres que conoce el chat;
   el nombre de pila solo, escrito con mayúscula («la manicura en rosa»
   no nombra a Rosa), y nunca dentro del nombre de una sede («Peluquería
   Lucía»). Lo preguntado o lo condicional («si Katy no tiene hueco…») no
   afirma nada, ni lo que dice de sus citas («no te queda ninguna cita
   con Katy»). En la respuesta que reserva o cancela no se mira: el texto
   fijo borraría la reserva hecha. N es el sitio del nombre. */

/** Delante de «no»: «Katy ya no tiene», «Katy tampoco tiene». */
const YA_NO = String.raw`(?:(?:ya|todavia|aun)\s+)?(?:no|tampoco)`;
/** Lo que no hay: el hueco, o una cita (la suya, ver CITA_SUYA). */
const LO_QUE_NO_HAY = String.raw`(?<que>huecos?|disponibilidad|horas?|citas?|sitio|plazas?|nada|turnos?|horarios?)`;

/** Que no hace lo que pide. */
const NO_LO_HACE = [
  String.raw`\b(?<n>N)\s+${YA_NO}\s+((lo|la|los|las|le|les)\s+)?(hace|hacen|realiza|realizan|ofrece|ofrecen|presta|prestan|lleva|llevan)\b`,
  String.raw`\bno\s+(lo|la|los|las)\s+(hace|realiza|ofrece|presta|lleva)\s+(?<n>N)\b`,
  String.raw`\b(?<n>N)\s+(doesnt|does not|dont|do not|wont|will not)\s+(do|offer|perform|provide)\b`,
];
/** Que no tiene hueco o no está. */
const SIN_HUECO_CON = [
  String.raw`\bno\s+((me|nos|le|les|te)\s+)?(hay|tengo|tenemos|veo|vemos|encuentro|encontramos|queda|quedan|sale|salen|dispongo|disponemos|(he|hemos|ha|han)\s+(encontrado|visto|conseguido)|(he|hemos)\s+podido\s+(encontrar|ver))\b[^,;.!?]{0,40}?\b${LO_QUE_NO_HAY}\b[^,;.!?]{0,40}?\bcon\s+(?<n>N)\b`,
  String.raw`\bno\s+(aparece|aparecen|sale|salen)\s+(\w+\s+){0,2}?con\s+(?<n>N)\b`,
  /* «con Katy no hay problema» es una frase hecha */
  String.raw`\bcon\s+(?<n>N)\s+${YA_NO}\s+((me|nos|le|les|te)\s+)?(hay|queda|quedan|tengo|tenemos|veo|sale|salen|aparece)\b(?!\s+(ningun\s+|ninguna\s+|mayor\s+)?(problemas?|inconvenientes?|pegas?|lio|prisa)\b)`,
  /* «con Katy el lunes no hay huecos», con lo que no hay detrás o nada */
  String.raw`\bcon\s+(?<n>N)\s+([a-z0-9:]+\s+){1,4}?${YA_NO}\s+((me|nos|le|les|te)\s+)?(hay|queda|quedan|tengo|tenemos|veo|sale|salen)\b(?=\s*([,;:.!?]|$)|[^,;.!?]{0,30}?\b(huecos?|disponibilidad|horas?|sitio|plazas?|nada|turnos?|horarios?)\b)`,
  String.raw`\b(?<n>N)\s+${YA_NO}\s+(tiene|tendra|tenia)\s+((ningun|ninguna|mas|nada de)\s+)?(?<que>huecos?|disponibilidad|horas?|sitio|agenda|citas?|nada|tiempo)\b`,
  String.raw`\ba\s+(?<n>N)\s+${YA_NO}\s+(le|les)\s+(queda|quedan|sale|salen)\b`,
  String.raw`\b(?<n>N)\s+${YA_NO}\s+(esta|estara|estaba)\s+(libre|disponible)\b`,
  String.raw`\b(?<n>N)\s+(esta|tiene\s+la\s+agenda)\s+(completa|completo|llena|lleno|ocupada|ocupado|a tope)\b`,
  /* «no trabaja en Glow Marbella» es de la sede (ver DE_SEDE) */
  String.raw`\b(?<n>N)\s+${YA_NO}\s+(puede|podra|trabaja|trabajara|atiende|atendera)\b(?!\s+en\b)`,
  String.raw`\bsin\s+(huecos?|disponibilidad)\s+con\s+(?<n>N)\b`,
  String.raw`\bno\s+(?<que>availability|slots?|openings?|free\s+slots?|free\s+times?|times?|appointments?|spots?)\b[^,;.!?]{0,40}?\bwith\s+(?<n>N)\b`,
  String.raw`\b(arent|are not|isnt|is not)\s+any\s+(\w+\s+){0,2}?(slots?|availability|openings?|times?|spots?)\b[^,;.!?]{0,40}?\bwith\s+(?<n>N)\b`,
  String.raw`\b(couldnt|could not|cant|cannot|didnt|did not|dont|do not)\s+(find|see|get)\s+(any\s+)?(\w+\s+){0,2}?(?<que>slots?|availability|openings?|times?|spots?|appointments?|anything|space)\b[^,;.!?]{0,40}?\bwith\s+(?<n>N)\b`,
  String.raw`\bnothing\s+(available|free|open|left)\s+with\s+(?<n>N)\b`,
  String.raw`\b(?<n>N)\s+(has\s+no|doesnt\s+have|does\s+not\s+have|has\s+nothing)\b`,
  String.raw`\b(?<n>N)\s+(isnt|is\s+not|wont\s+be|will\s+not\s+be|is\s+no\s+longer)\s+(available|free)\b`,
  /* «Katy's fully booked»: sin el apóstrofo queda «katys» */
  String.raw`\b(?<n>N)(\s+is|s)\s+(fully\s+booked|booked\s+up|unavailable|not\s+available|not\s+free|no\s+longer\s+available)\b`,
  String.raw`\b(?<n>N)\s+(doesnt|does\s+not|cant|cannot)\s+(work|make\s+it|see\s+you)\b(?!\s+(at|in)\b)`,
];
/**
 * Que no trabaja en una sede («Katy no aparece en Glow Benalmádena», «no
 * encuentro a Katy en…») o que solo trabaja en otra (positiva).
 */
const DE_SEDE: Array<{ fuente: string; positiva: boolean }> = [
  {
    fuente: String.raw`\b(?<n>N)\s+${YA_NO}\s+(aparece|aparecen|esta|trabaja|trabajara|atiende|atendera|figura)\s+en\b`,
    positiva: false,
  },
  {
    fuente: String.raw`\bno\s+(encuentro|encontramos|veo|vemos)\s+a\s+(?<n>N)\s+en\b`,
    positiva: false,
  },
  {
    fuente: String.raw`\b(?<n>N)\s+(doesnt|does\s+not)\s+work\s+(at|in)\b`,
    positiva: false,
  },
  {
    fuente: String.raw`\b(?<n>N)\s+((solo|solamente|unicamente)\s+(trabaja|atiende|esta|pasa\s+consulta)|(trabaja|atiende|esta)\s+(solo|solamente|unicamente))\s+en\b`,
    positiva: true,
  },
  { fuente: String.raw`\b(?<n>N)\s+only\s+works\s+(at|in)\b`, positiva: true },
];
/** Habla de sus citas, no de los huecos de nadie («tus próximas reservas», «you have»). */
const CITA_SUYA =
  /\b(tus?|te\s+queda|te\s+quedan|tienes|tenias|you\s+have|you\s+dont\s+have|youve|your)\b/;

/**
 * El texto con los nombres abreviados de la lista sin sus puntos
 * («Francesca D.» → «francesca d»): el punto cortaba la frase y el
 * nombre entero nunca casaba.
 */
function sinPuntosEnLosNombres(t: string, nombres: string[]): string {
  let texto = t;
  for (const nombre of new Set(nombres)) {
    const palabras = palabrasDelNombre(nombre);
    if (!palabras.some((p) => p.abreviada)) continue;
    const patron = palabras
      .map((p) => escapar(p.clave) + (p.abreviada ? String.raw`(?:\.+|…)` : ''))
      .join(String.raw`\s+`);
    texto = texto.replace(
      new RegExp(String.raw`\b${patron}`, 'g'),
      palabras.map((p) => p.clave).join(' '),
    );
  }
  return texto;
}

/**
 * El profesional (su nombre entero) del que el texto dice que no hace lo
 * que pide, que no tiene hueco o que no trabaja en una sede sin que nada
 * lo respalde, o undefined. `original` es el texto sin normalizar (para
 * ver la mayúscula del nombre de pila).
 */
function profesionalSinBuscar(
  t: string,
  r: Respaldo,
  original: string,
): string | undefined {
  const p = r.profesionales;
  if (!p) return undefined;
  /* Lo que reserva o cancela no se pierde por esto (ver la cabecera). */
  if (r.tarjetas.has('confirmada') || r.tarjetas.has('cancelada')) {
    return undefined;
  }
  const todos = [...p.conocidos, ...p.buscados, ...p.noLoHacen];
  /* El nombre de pila solo (o un nombre de una palabra) cuenta escrito
     con mayúscula en algún sitio del texto. */
  const conMayuscula = new Set(
    [...original.matchAll(/\p{L}+/gu)]
      .filter((m) => /^\p{Lu}/u.test(m[0]))
      .map((m) => normalizarTexto(m[0])),
  );
  const formas = new Map(
    [...formasDeLosNombres(todos)].filter(
      ([forma]) => forma.includes(' ') || conMayuscula.has(forma),
    ),
  );
  if (formas.size === 0) return undefined;
  const texto = sinPuntosEnLosNombres(t, todos);
  /* Los nombres de las sedes no nombran a nadie («Peluquería Lucía»). */
  const deSedes = (r.sedes ?? [])
    .map((sede) => normalizarTexto(sede))
    .filter((sede) => sede.includes(' '))
    .flatMap((sede) =>
      [...texto.matchAll(new RegExp(String.raw`\b${escapar(sede)}\b`, 'g'))].map(
        (m) => [m.index ?? 0, (m.index ?? 0) + sede.length] as const,
      ),
    );
  const enUnaSede = (desde: number, hasta: number) =>
    deSedes.some(([a, b]) => desde < b && hasta > a);
  /* Las formas largas primero: «katy alvarez» antes que «katy». */
  const nombres = [...formas.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escapar)
    .join('|');
  const con = (fuente: string) =>
    new RegExp(fuente.replace('N', () => nombres), 'g');
  type Clase = 'servicio' | 'hueco' | 'sede' | 'solo-en';
  const patrones: Array<{ patron: RegExp; clase: Clase }> = [
    ...NO_LO_HACE.map((f) => ({ patron: con(f), clase: 'servicio' as const })),
    ...SIN_HUECO_CON.map((f) => ({ patron: con(f), clase: 'hueco' as const })),
    ...DE_SEDE.map((f) => ({
      patron: con(f.fuente),
      clase: f.positiva ? ('solo-en' as const) : ('sede' as const),
    })),
  ];
  const ficha = r.tarjetas.has('sede');
  const susCitas =
    r.tarjetas.has('citas') ||
    r.tarjetas.has('cancelacion') ||
    r.tarjetas.has('cancelada');
  const habitual = p.habitual ?? null;
  for (const frase of frasesDe(texto)) {
    for (const { patron, clase } of patrones) {
      for (const m of frase.texto.matchAll(patron)) {
        const indice = m.index ?? 0;
        if (
          enPregunta(texto, frase, frase.inicio + indice) ||
          SI_O_CUANDO.test(antesEnLaFrase(frase.texto, indice))
        ) {
          continue;
        }
        const nombre = m.groups?.n ?? '';
        const desde =
          frase.inicio +
          indice +
          Math.max(0, m[0].search(new RegExp(String.raw`\b${escapar(nombre)}\b`)));
        if (enUnaSede(desde, desde + nombre.length)) continue;
        /* «No te queda ninguna cita con Katy»: sus citas, no los huecos. */
        if (
          /^(citas?|appointments?)$/.test(m.groups?.que ?? '') &&
          (susCitas || CITA_SUYA.test(frase.texto))
        ) {
          continue;
        }
        const quienes = formas.get(nombre) ?? [];
        const loDice = (lista: string[]) => quienes.some((q) => lista.includes(q));
        let respaldado: boolean;
        if (clase === 'servicio') {
          respaldado = ficha || loDice(p.noLoHacen);
        } else if (clase === 'hueco') {
          respaldado = loDice(p.buscados) || loDice(p.noLoHacen);
        } else {
          /* De su habitual se sabe la sede (la nota del turno la dice). */
          const enSuSede =
            !!habitual &&
            quienes.includes(habitual.nombre) &&
            frase.texto
              .slice(indice + m[0].length)
              .trimStart()
              .startsWith(normalizarTexto(habitual.sede));
          const deLaHabitual = !!habitual && quienes.includes(habitual.nombre);
          respaldado =
            ficha ||
            loDice(p.noLoHacen) ||
            (deLaHabitual && (clase === 'solo-en' ? enSuSede : !enSuSede));
        }
        if (!respaldado && quienes.length > 0) return quienes[0];
      }
    }
  }
  return undefined;
}

/* ── «Para los dos servicios»: ¿lo enseña algo? ──────────────
   «Veo huecos a las 09:00 para ambos servicios», «los dos servicios
   juntos a las 10:30», «te he preparado los dos servicios», «I have 9:00
   for both services»: en directo (msg3243) lo decía tras buscar el corte
   y la manicura por separado, y solo se ve la última tarjeta de huecos
   (la de la manicura). Que hay huecos para los dos lo respalda lo que
   esta respuesta enseña con los dos: los huecos de los dos juntos
   (buscar_huecos con extra_servicio_id; sin tarjeta nueva, los de la
   memoria), la propuesta o la reserva de los dos. Sus citas y lo ya
   reservado antes solo respaldan lo que habla de citas o reservas.
   «Los dos» o «both» a secas solo cuentan si el texto nombra dos
   servicios («para el corte y la manicura…, para los dos»); «las dos» a
   secas es una hora. Lo preguntado, lo condicional, lo negado (delante o
   justo detrás: «los dos juntos no caben»), lo que ofrece buscar («puedo
   buscarte hueco para los dos servicios»), lo que va por separado, uno
   de los dos («solo para uno de los dos servicios») y lo que habla de
   precio o duración sin una hora no afirman nada. D es el sitio de «los
   dos». */

/** «Los dos servicios», «ambos tratamientos», «las dos cosas», «los 2 servicios», «both services». */
const LOS_DOS_SERVICIOS = String.raw`(?:(?:los dos|los 2|ambos)\s+(?:servicios|tratamientos)|(?:las dos|las 2|ambas)\s+cosas|(?:both|the two|the 2)\s+(?:services|treatments))`;
/**
 * «El corte y la manicura», «the haircut and the manicure»: dos servicios
 * por su nombre (lo mira serviciosEn). Con una hora detrás del segundo
 * («la manicura y el corte (de pelo) a las 10:30») son dos horas, no una.
 */
const DOS_NOMBRADOS = String.raw`(?:(?:el|la|los|las|un|una|tu|tus|the|a|an|your)\s+)?[a-z]+\b(?:\s+(?:de|del)\s+[a-z]+\b)?\s+(?:y|e|and)\s+(?:(?:el|la|los|las|un|una|tu|tus|the|a|an|your)\s+)?[a-z]+\b(?:\s+(?:de|del)\s+[a-z]+\b)?(?!\s+(?:de|del)\b|\s+(?:a las|sobre las|at)\s+\d|\s+\d{1,2}:\d{2})`;
/** «Los dos», «ambos», «both» a secas (no «los dos días», «both stylists»). */
const LOS_DOS_A_SECAS = String.raw`(?:los dos|ambos|both)\b(?!\s+(?:dias|horas|huecos|profesionales|estilistas|personas|days|times|slots|stylists|professionals|people|of (?:us|you)))`;
/**
 * Unos huecos para los dos. «Suelto» es «los dos servicios juntos» sin
 * hora ni verbo: lo que ofrece buscar se mira en toda su frase («para los
 * dos servicios juntos, dime y lo miro»).
 */
const HUECOS_PARA_LOS_DOS: Array<{ fuente: string; suelto?: boolean }> = [
  { fuente: String.raw`\b(?:huecos?|horas?|disponibilidad|sitio|opcion|opciones|citas?|libres?|slots?|times?|availability|openings?|space)\b[^.;!?]{0,60}?\b(?:para|de|for)\s+(?:the\s+)?D` },
  { fuente: String.raw`(?:\b\d{1,2}:\d{2}\b|\ba las \d{1,2}\b|\bat \d{1,2}\b)[^.;!?]{0,40}?\b(?:para|for)\s+(?:the\s+)?D` },
  { fuente: String.raw`\b(?:para|for)\s+(?:the\s+)?D[^.;!?]{0,40}?(?:\b(?:hay(?!\s+que)|tengo|tienes(?!\s+que)|tenemos|queda|quedan|veo|libres?|disponibles?|there is|there are|theres|i have|i see|available|free)\b|\b\d{1,2}:\d{2}\b|\ba las \d|\bat \d)` },
  { fuente: String.raw`\bD\s+(?:juntos|seguidos|a la vez|uno detras de otro|uno tras otro|together|back to back|one after the other)\b`, suelto: true },
  { fuente: String.raw`\bD\s+(?:a las \d|at \d)` },
  /* «los dos tienen hueco», «both are available» */
  { fuente: String.raw`\bD\s+(?:tienen(?!\s+que)|tendrian(?!\s+que)|caben|cabrian|quedan|estan\s+(?:libres|disponibles)|have(?!\s+to)|are\s+(?:available|free|possible)|fit|would\s+fit)\b` },
];
/** Una propuesta o una reserva de los dos (solo con «servicios»). */
const RESERVA_DE_LOS_DOS = [
  String.raw`\b(?:preparad[oa]s?|reservad[oa]s?|apuntad[oa]s?|incluye|incluyen|prepared|booked|reserved|set up|includes|covers)\b[^.;!?]{0,40}?\bD`,
  String.raw`\bD\b[^.;!?]{0,30}?\b(?:preparad[oa]s|reservad[oa]s|apuntad[oa]s|incluid[oa]s|are (?:prepared|booked|reserved|set up|included|ready))\b`,
];
/**
 * Lo que ofrece buscar o mirar (o dice que habría que hacerlo), en su
 * oración: no dice que haya nada. «Puedo darte las 09:00» o «¿quieres
 * que te prepare la reserva?» detrás sí lo dicen.
 */
const OFRECE_BUSCAR =
  /\b(busco|buscamos|busque|busquemos|buscar\w*|miro|miramos|mire|miremos|mirar\w*|compruebo|comprobamos|compruebe|comprobar\w*|consulto|consultar\w*|reviso|revisar\w*|tendria que|tendriamos que|habria que|let me|look for|look up|check|search|would have to|need to search)\b/;
/** Una negación justo detrás, en su oración: «los dos servicios juntos no caben», «both services back to back dont fit». */
const NEGACION_DETRAS =
  /^\s*(?:[a-z0-9:]+\s+){0,3}?(?:no|not|nunca|never|tampoco|isnt|arent|wont|dont|doesnt|cant|cannot|couldnt)\b/;
/** «Nadie hace el corte y la manicura seguidos»: lo niega. */
const NADIE = /\b(nadie|ninguna|ninguno|nobody|no one|none)\b/;
/** Lo que va por separado: no dice que haya nada para los dos juntos. */
const POR_SEPARADO =
  /\b(aparte|por separado|por su lado|separad[oa]s|dos citas|separately|separate|two appointments)\b/;
/** «Uno de los dos servicios», «la manicura de los dos servicios», «one of both»: uno solo. */
const UNO_DE_LOS_DOS =
  /\b(?:uno|una|ninguno|ninguna|cualquiera|alguno|alguna|one|either|neither|none|each|any)\s+(?:de|of)\s+(?:the\s+)?$/;
/** Lo que cuesta o dura: sin una hora no habla de huecos. */
const PRECIO_O_DURACION =
  /(?:\d\s*(?:€|eur\b|euros?\b|\$|usd\b|min\b|mins?\b|minutos?\b|minutes?\b)|\b(?:cuesta|cuestan|costaria|costarian|sale por|salen por|vale|valen|precio|duran?|duracion|tardan?|costs?|price|lasts?|takes?)\b)/;
/** Una hora del reloj. */
const HORA_DEL_RELOJ = /\b\d{1,2}:\d{2}\b|\ba las \d|\bat \d/;
/** Habla de sus citas o de lo reservado. */
const DE_CITAS =
  /\b(citas?|reservas?|reservad[oa]s?|appointments?|bookings?|booked)\b/;

/** Lo que sigue a `desde` en la frase hasta el final de su oración («,», «;», «:», «pero…»). */
function despuesEnLaOracion(frase: string, desde: number): string {
  const resto = frase.slice(desde);
  const corte = resto.search(
    /[,;—]|:(?!\d)|\b(?:porque|pero|aunque|ya que|asi que|because|but|although|though)\b/,
  );
  return corte === -1 ? resto : resto.slice(0, corte);
}

/**
 * ¿Lo que enseña esta respuesta lleva dos servicios? Los huecos de los dos
 * juntos (los de la memoria, si no hay tarjeta nueva) o la propuesta o la
 * reserva de los dos. Lo que habla de citas o reservas lo respaldan
 * también sus citas, dos citas que ya tiene o lo reservado antes.
 */
function conDosServicios(r: Respaldo, deCitas: boolean): boolean {
  const dos = (d: DatosDeReserva | null | undefined) =>
    (d?.citas.length ?? 0) >= 2;
  if (
    (r.serviciosDeLosHuecos?.length ?? 0) >= 2 ||
    dos(r.propuesta) ||
    dos(r.confirmada)
  ) {
    return true;
  }
  return (
    deCitas &&
    (dos(r.anterior) ||
      dos(r.susCitas) ||
      (r.conocidas?.length ?? 0) >= 2 ||
      (r.reservasHechas?.length ?? 0) >= 2)
  );
}

/** ¿Dice que unos huecos, una propuesta o una reserva son de los dos servicios sin que nada lo enseñe? */
function dosServiciosSinRespaldo(t: string, r: Respaldo): boolean {
  if (r.serviciosDeLosHuecos === undefined || conDosServicios(r, false)) {
    return false;
  }
  const aSecas = serviciosEn(t).length >= 2;
  const con = (fuente: string, dos: string) =>
    new RegExp(fuente.replace('D', () => `(?<d>${dos})`), 'gd');
  const deLosDos = new RegExp(String.raw`^${LOS_DOS_SERVICIOS}$`);
  const patrones = [
    ...HUECOS_PARA_LOS_DOS.map((f) => ({
      patron: con(f.fuente, `${LOS_DOS_SERVICIOS}|${DOS_NOMBRADOS}`),
      reserva: false,
      suelto: !!f.suelto,
    })),
    ...RESERVA_DE_LOS_DOS.map((f) => ({
      patron: con(f, LOS_DOS_SERVICIOS),
      reserva: true,
      suelto: false,
    })),
    ...(aSecas
      ? HUECOS_PARA_LOS_DOS.map((f) => ({
          patron: con(f.fuente, LOS_DOS_A_SECAS),
          reserva: false,
          suelto: !!f.suelto,
        }))
      : []),
  ];
  for (const frase of frasesDe(t)) {
    for (const { patron, reserva, suelto } of patrones) {
      for (const m of frase.texto.matchAll(patron)) {
        const indice = frase.inicio + (m.index ?? 0);
        const antes = antesEnLaFrase(t, indice);
        const d = m.groups?.d ?? '';
        const [dDesde] = m.indices?.groups?.d ?? [m.index ?? 0];
        const detras = despuesEnLaOracion(
          frase.texto,
          (m.index ?? 0) + m[0].length,
        );
        const oracion = `${antes}${m[0]}${detras}`;
        if (
          enPregunta(t, frase, indice) ||
          SI_O_CUANDO.test(antes) ||
          NEGACION.test(`${antes} ${m[0]}`) ||
          NADIE.test(antes) ||
          NEGACION_DETRAS.test(detras) ||
          OFRECE_BUSCAR.test(
            suelto && !HORA_DEL_RELOJ.test(oracion) ? frase.texto : oracion,
          ) ||
          POR_SEPARADO.test(oracion) ||
          /* dos servicios por su nombre, de verdad dos */
          (!deLosDos.test(d) &&
            /\s(?:y|e|and)\s/.test(d) &&
            serviciosEn(d).length < 2)
        ) {
          continue;
        }
        /* «uno de los dos servicios», «la manicura de los dos servicios» */
        const delante = frase.texto.slice(Math.max(0, dDesde - 40), dDesde);
        const partitivo = /\b([a-z]+)\s+(?:de|of)\s+(?:the\s+)?$/.exec(delante);
        if (
          UNO_DE_LOS_DOS.test(delante) ||
          (partitivo && serviciosEn(partitivo[1]).length > 0)
        ) {
          continue;
        }
        /* «los dos servicios juntos te salen por 43 €» */
        if (!reserva && PRECIO_O_DURACION.test(oracion) && !HORA_DEL_RELOJ.test(oracion)) {
          continue;
        }
        if (conDosServicios(r, reserva || DE_CITAS.test(oracion))) continue;
        return true;
      }
    }
  }
  return false;
}

/* ── Un extra que nadie ha ofrecido ───────────────────────────
   Ofrecer añadir un servicio («¿te añado una manicura justo después?»,
   «¿te reservo también…?», «would you also like…») solo vale si una
   herramienta ofreció un extra (su tarjeta, en esta respuesta o antes y
   sin contestar), y con su precio. Lo que no dice qué («¿quieres añadir
   algún extra?», «algo más») no ofrece nada. Si solo informa («puedes
   añadir uñas de gel (25 €)», «se puede añadir…»), sus precios tienen
   que ser los que el chat ya enseña; si después pregunta si reserva los
   dos, lo ofrece.
   No cuentan lo ya añadido («he añadido»), las notas para el negocio,
   los totales («el total sería 33 €»), lo que hará en la app ni
   reservarlo aparte. Se mira por trozos: «aparte», «IVA» o «algo más»
   en otro trozo de la frase no la libran. */

/** Ofrecer añadir: «¿te añado…?», «puedo añadirte», «would you like to add», «¿te reservo también…?». */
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
    /* «¿te reservo también una manicura?», «¿quieres también…?», «would you also like…» */
    String.raw`\b(te|le|os)\s+(reservo|pongo|apunto|agendo|hago)\s+(tambien|ademas)\b`,
    String.raw`\b(quieres|quieren|te apetece|te interesa|te gustaria|deseas)\s+(tambien|ademas)\b`,
    String.raw`\b(would|do)\s+you\s+also\s+(like|want)\b`,
    String.raw`\b(shall|should|can|may)\s+(i|we)\s+also\s+(book|reserve|schedule|add)\b`,
    /* «Lucía también puede hacerte la manicura por 15 €» */
    String.raw`\b(tambien|ademas)\s+(te\s+)?(puede|podria|puedo|podemos)\s+(hacerte|ponerte|hacer|anadirte|reservarte)\b`,
  ].join('|'),
);
/** Solo informa: «puedes añadir…», «se puede añadir…», «cabe añadir…», «there is room to add…». */
const INFORMA_DE_ANADIR =
  /\b(puedes|podeis|pueden|you can|you could)\s+((tambien|also)\s+)?(anadir|agregar|incluir|sumar|add)\w*|\b(cabe|caben|se puede|se podria|es posible|hay hueco para|hay sitio para|da tiempo a|there is room to|theres room to|there is time to|it is possible to|its possible to)\s+(anadir|agregar|incluir|sumar|add)\w*/;
/** «¿Te reservo los dos?», «would you like me to book both?»: pide reservar lo ofrecido. */
const RESERVAR_LOS_DOS =
  /\b(ambos|ambas|los dos|las dos|both|las dos cosas|los dos servicios|both services)\b/;
/** «¿Te apetece una manicura justo después por 15 €?»: con su precio y pegada a la cita, ofrece. */
const LE_APETECE =
  /\b(te apetece|te interesa|te gustaria|quieres|would you like|do you want|fancy)\b/;
/** «Para añadirla justo después, te ofrezco…»: con lo que la pega a la cita, ofrece. */
const PARA_ANADIR = /\bpara\s+(anadir|agregar|incluir|sumar)\w*/;
/** Pegado a la cita elegida: es un extra. */
const DE_PEGAR =
  /\b(justo despues|justo antes|a continuacion|seguido|en la misma cita|a tu (reserva|cita)|al corte|al servicio|right after|straight after|to your (booking|appointment|reservation)|in the same (appointment|booking)|como extra|as an extra)\b/;
/** Lo ofrecido no dice qué: «algún extra», «algo más», «anything else», el IVA. */
const NADA_CONCRETO =
  /^\s*((te|le|me|nos|lo|la|que|tambien|also)\s+)*(algo|alguna cosa|algun\w*\s+(extra|servicio|complemento|otro servicio)|otro servicio|otra cosa|el extra|un extra|extras?|anything|something|an extra|any extras?|another service|more services|other services|mas servicios|otros servicios|el iva|iva|vat|impuestos|tax)\b/;
/**
 * Una invitación abierta: «Si quieres añadir algo más, como una manicura,
 * dímelo y lo miro». El ejemplo no es un extra ofrecido: lo decide y lo
 * pide la persona, y entonces se mira.
 */
const INVITACION_ABIERTA =
  /\b(si (quieres|te apetece|te interesa|lo deseas|prefieres)|if (you|youd) (want|like|would like|wish))\b[^.!?]*\b(dimelo|dime|me dices|avisame|escribeme|let me know|tell me|just say)\b/;
/** «algún extra, como un tratamiento capilar»: sí dice qué. */
const CON_EJEMPLO =
  /\b(algo|algun\w*|extras?|anything|something|another service)\b[^.!?]*\b(como|tal como|por ejemplo|such as|for example|like)\s+(un|una|el|la|a|an|the)\b/;
/** Un extra con precio en una pregunta: «¿te interesa un extra por 10 €?» */
const UN_EXTRA = /\b(extra|extras|add on|add-on|complemento)\b/;
const SON_NOTAS = /\b(notas?|comentarios?|notes?|comments?)\b/;
/**
 * Trozos que no ofrecen un extra: lo que hará en la app, reservarlo aparte
 * o añadir un botón o un enlace («puedo añadirte un botón para pagar»).
 */
const NO_ES_UN_EXTRA =
  /\b(en la app|desde la app|in the app|from the app|otra cita|otra reserva|nueva cita|nueva reserva|(cita|reserva|hueco) aparte|por separado|separate|separately|another (appointment|booking)|boton|botones|enlaces?|links?|buttons?|acceso directo)\b/;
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
  const frases = frasesDe(t);
  for (let k = 0; k < frases.length; k++) {
    const frase = frases[k].texto;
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
        if (
          !NADA_CONCRETO.test(loOfrecido) ||
          (CON_EJEMPLO.test(frase) &&
            !(INVITACION_ABIERTA.test(frase) && !esPregunta(frase)))
        ) {
          ofrece = true;
        }
      }
      if (PARA_ANADIR.test(trozo) && pegado) ofrece = true;
      if (coincide(trozo, INFORMA_DE_ANADIR)) {
        if (pegado) ofrece = true;
        else informa = true;
      }
    }
    /* «Se puede añadir una manicura (25 €). ¿Reservo los dos servicios?»: lo ofrece. */
    if (informa && RESERVAR_LOS_DOS.test(frases[k + 1]?.texto ?? '')) {
      ofrece = true;
    }
    if (
      !ofrece &&
      !informa &&
      esPregunta(frase) &&
      importes.length > 0 &&
      (UN_EXTRA.test(trozos.join(' ')) || (pegado && LE_APETECE.test(frase)))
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
   acción). Los de las tarjetas valen con su tarjeta: «Ver mis
   reservas» (la reserva hecha), «Ver el negocio» (la sede), Confirmar
   y «Cambiar algo» (el resumen), «Sí, cancelar» (la cancelación),
   Cancelar (sus citas), las horas, las opciones y añadir el extra. Una
   oferta («si quieres, te dejo un botón») o una pregunta no dicen que
   esté. */

const DEJA_UN_BOTON =
  /\b(te dejo|te he dejado|le dejo|le he dejado|os dejo|te he puesto|te puse|te he anadido|te he incluido|aqui tienes|aqui te dejo|ahi tienes|abajo tienes|tienes abajo|debajo tienes|encontraras|veras|here is|heres|here are|ive left you|i have left you|ive added|i have added|ive included|i have included|ive put|i have put|below is|youll find|you will find|youll see|you will see|there is|theres)\s+(\w+\s+){0,2}?(botones|boton|enlaces?|links?|buttons?|acceso directo)\b/;
/** «Pulsa el botón de abajo», «tap the button below»: dice que el botón está. */
const PULSA_EL_BOTON =
  /\b(pulsa|toca|presiona|pincha|dale|usa)\s+((a|al)\s+)?((el|los|este|ese)\s+)?(boton|botones|enlace)\b|\b(tap|press|click|hit|use)\s+(on\s+)?(the|this|that)\s+(\w+\s+)?(button|link)\b/;
/** Lo ofrece, no dice que esté: «si quieres, te dejo un botón», «puedo dejarte uno». */
const OFRECE_BOTON =
  /\b(si quieres|si lo prefieres|si prefieres|if you want|if you like|if youd like|if you prefer|puedo dejarte|puedo ponerte|puedo prepararte|te puedo dejar|te puedo poner|quieres que te deje|i can leave|i can add|i can set up|want me to)\b/;

/** Las frases (normalizadas) que dicen que hay un botón que no está. */
function frasesConBotonSinTarjeta(t: string, r: Respaldo): Frase[] {
  const sin: Frase[] = [];
  for (const frase of frasesDe(t)) {
    const m =
      coincide(frase.texto, DEJA_UN_BOTON) ??
      coincide(frase.texto, PULSA_EL_BOTON);
    if (!m) continue;
    if (esPregunta(frase.texto)) continue;
    if (OFRECE_BOTON.test(frase.texto.slice(0, m.indice))) continue;
    if (!botonDeTarjeta(frase.texto, r)) sin.push(frase);
  }
  return sin;
}

/** Lo preparado en pantalla o pendiente de su clase: la propuesta o la cita para cancelar. */
function loPreparadoDe(r: Respaldo, sobre: Sobre): DatosDeReserva | null {
  if (sobre === 'RESERVA') {
    return r.tarjetas.has('resumen') || r.pendiente === 'RESERVA'
      ? (r.propuesta ?? null)
      : null;
  }
  return r.tarjetas.has('cancelacion') || r.pendiente === 'CANCELACION'
    ? (r.cancelacion ?? null)
    : null;
}

/**
 * ¿Hay algo de su clase que no es lo preparado? Lo reservado o cancelado
 * antes en este chat (aunque ahora no respalde nada) y, de reservas, las
 * citas que de verdad tiene. «Te he reservado» habla de algo hecho en
 * este mensaje: las citas que ya tenía (su tarjeta, la memoria) no son
 * eso, y lo que espera su «sí» sigue siendo lo preparado.
 */
function hayAlgoDeAntes(
  r: Respaldo,
  sobre: Sobre,
  tipo?: TipoAfirmacion,
): boolean {
  if (r.ejecutada === sobre || (r.hechoEnElChat ?? []).includes(sobre)) {
    return true;
  }
  if (sobre === 'CANCELACION') {
    return (
      r.tarjetas.has('cancelada') ||
      (r.cancelacionesHechas ?? []).length > 0 ||
      (r.canceladasAntes ?? []).length > 0
    );
  }
  if (r.tarjetas.has('confirmada') || (r.reservasHechas ?? []).length > 0) {
    return true;
  }
  if (tipo === 'reserva_hecha') return false;
  return (
    r.tarjetas.has('citas') || !!r.susCitas || (r.conocidas ?? []).length > 0
  );
}

/** Los datos de lo de antes de su clase (ver hayAlgoDeAntes). */
function datosDeAntes(r: Respaldo, sobre: Sobre): DatosDeReserva[] {
  const fuentes: Fuentes =
    sobre === 'RESERVA'
      ? [
          r.tarjetas.has('confirmada') ? r.confirmada : null,
          r.ejecutada === 'RESERVA' ? r.anterior : null,
          r.susCitas,
          ...(r.reservasHechas ?? []),
          ...(r.conocidas ?? []),
        ]
      : [
          r.tarjetas.has('cancelada') ? r.cancelada : null,
          r.ejecutada === 'CANCELACION' ? r.anterior : null,
          ...(r.cancelacionesHechas ?? []),
          ...(r.canceladasAntes ?? []),
        ];
  return fuentes.filter((f): f is DatosDeReserva => !!f);
}

/**
 * ¿Habla de lo preparado una reserva o cancelación sin respaldo? Con
 * datos de lo preparado y de nada hecho antes, sí; con otros datos (o
 * unos que también son de algo de antes), no; sin datos, no se sabe.
 */
function hablaDeLoPreparado(
  e: Encontrada,
  c: Contexto,
  sobre: Sobre,
): Pick<Afirmacion, 'deLoPreparado' | 'deLoDeAntes'> | undefined {
  const preparado = loPreparadoDe(c.r, sobre);
  if (!preparado) return undefined;
  const { texto } = trozoDeLaAfirmacion(e, c.frases, [preparado], c.sedes);
  const dichos = dichosEn(texto, c.sedes);
  if (!hayDatos(dichos)) return undefined;
  const antes = datosDeAntes(c.r, sobre);
  if (!encaja(dichos, preparado, c.hoy)) {
    const deAntes =
      !nombraAlgoDe(dichos, preparado, c.hoy) &&
      antes.some((f) => nombraAlgoDe(dichos, f, c.hoy));
    return deAntes
      ? { deLoPreparado: false, deLoDeAntes: true }
      : { deLoPreparado: false };
  }
  return { deLoPreparado: !antes.some((f) => encaja(dichos, f, c.hoy)) };
}

/**
 * ¿Nombra algo de esta cita? Con servicios, uno de los suyos («la
 * pedicura del viernes» no es el corte del viernes); sin ellos, su día.
 */
function nombraAlgoDe(
  d: Dichos,
  f: DatosDeReserva,
  hoy: string | null,
): boolean {
  if (d.servicios.length > 0) {
    const suyos = tiposDeServicio([f]);
    return d.servicios.some((s) => suyos.includes(s));
  }
  return !!(f.dia ?? f.fecha) && d.dias.some((x) => mismoDia(x, f, hoy));
}

const DE_RESERVA_O_CANCELACION = new Set<TipoAfirmacion>([
  'reserva_hecha',
  'cita_confirmada',
  'cancelacion_hecha',
  'cita_cancelada',
]);

/** La afirmación sin respaldo, con si habla de lo preparado (ver deLoPreparado). */
function conLoQueNombra(
  falla: Afirmacion,
  e: Encontrada,
  c: Contexto,
): Afirmacion {
  if (!DE_RESERVA_O_CANCELACION.has(falla.tipo) || !falla.sobre) return falla;
  if (falla.simulada) return falla;
  const de = hablaDeLoPreparado(e, c, falla.sobre);
  return de === undefined ? falla : { ...falla, ...de };
}

/** La primera afirmación del texto que nada respalda, o null. */
export function afirmacionSinRespaldo(
  texto: string,
  r: Respaldo,
): Afirmacion | null {
  const { suyo } = mensajeAparte(texto, r.encargo);
  if (
    diceQueAvisa(suyo, avisaBookmy(r)) ||
    (seCancela(r) && !avisaBookmy(r) && diceQueLoAvisaran(suyo))
  ) {
    return { tipo: 'mensaje_enviado', sobre: null };
  }
  return (
    loSuyoSinRespaldo(suyo, r) ??
    /* Un botón que no está sobra también dentro del mensaje. */
    (frasesConBotonSinTarjeta(normalizarTexto(texto), r).length > 0
      ? { tipo: 'boton_sin_tarjeta', sobre: null }
      : null)
  );
}

/** Lo mismo, de lo que dice el asistente (sin el mensaje que escribe). */
function loSuyoSinRespaldo(texto: string, r: Respaldo): Afirmacion | null {
  const t = normalizarTexto(texto);
  if (!t) return null;
  const c = contextoDe(t, frasesDe(t), r);
  for (const e of c.lista) {
    const falla = faltaRespaldo(e, c);
    if (falla) return conLoQueNombra(falla, e, c);
  }
  if (r.huecos && r.huecos.dias.length > 0 && diaDeOtrosHuecos(t, r.huecos)) {
    return { tipo: 'dia_de_huecos', sobre: null };
  }
  if (r.busqueda) {
    const dia = diaSinBuscar(t, r, r.busqueda);
    if (dia !== undefined) {
      return { tipo: 'dia_sin_buscar', sobre: null, ...(dia ? { dia } : {}) };
    }
    const hora = huecoSinBuscar(t, r, r.busqueda);
    if (hora !== undefined) {
      return { tipo: 'dia_sin_buscar', sobre: null, ...(hora ? { hora } : {}) };
    }
  }
  const profesional = profesionalSinBuscar(t, r, texto);
  if (profesional) {
    return { tipo: 'profesional_sin_buscar', sobre: null, profesional };
  }
  if (dosServiciosSinRespaldo(t, r)) {
    return { tipo: 'dos_servicios_sin_respaldo', sobre: null };
  }
  if (extraSinOfrecer(t, r)) {
    return { tipo: 'extra_inventado', sobre: null };
  }
  return null;
}

/* ── El mensaje que escribe para otra persona ─────────────── */

/** Al reservar, Bookmy avisa al negocio. Al cancelar, no: solo lo ve en su
    agenda, y el aviso le llega a quien tenía la cita. */
const avisaBookmy = (r: Respaldo): boolean =>
  r.ejecutada === 'RESERVA' ||
  !!r.hechoEnElChat?.includes('RESERVA') ||
  r.tarjetas.has('confirmada');
/** De cancelar una cita, al negocio no le llega nada. */
const seCancela = (r: Respaldo): boolean =>
  r.pendiente === 'CANCELACION' ||
  r.ejecutada === 'CANCELACION' ||
  r.tarjetas.has('cancelacion') ||
  r.tarjetas.has('cancelada');

const HECHO_DE: Partial<Record<TipoAfirmacion, HechoDelMensaje>> = {
  reserva_hecha: 'RESERVA',
  cancelacion_hecha: 'CANCELACION',
  cita_cancelada: 'CANCELACION',
  reserva_cambiada: 'CAMBIO',
};

/**
 * Lo que el mensaje para otra persona da por hecho y en este chat no se ha
 * hecho: «Mamá, he cancelado la cita» sin haberla cancelado. El mensaje se
 * queda como está (puede que ya lo haya hecho por su cuenta), pero se dice.
 */
export function daPorHecho(texto: string, r: Respaldo): HechoDelMensaje | null {
  const { mensaje } = mensajeAparte(texto, r.encargo);
  const t = normalizarTexto(mensaje);
  if (!t) return null;
  const consta = new Set<HechoDelMensaje>(r.hechoEnElChat);
  if (r.tieneCitas || r.conocidas?.length || r.tarjetas.has('confirmada')) {
    consta.add('RESERVA');
  }
  if (r.tarjetas.has('cancelada')) consta.add('CANCELACION');
  if (consta.has('CANCELACION') && consta.has('RESERVA')) consta.add('CAMBIO');
  const dichos = [
    huboQueHacer(mensaje),
    ...contextoDe(t, frasesDe(t), r).lista.map(({ a }) => HECHO_DE[a.tipo]),
  ];
  const sinHacer = dichos.find((hecho) => hecho && !consta.has(hecho));
  if (sinHacer) return sinHacer;
  /* Una hecha no vale por otra: «he cancelado las dos» con una cancelada. */
  return (
    (['CANCELACION', 'RESERVA'] as const).find(
      (hecho) => dichos.includes(hecho) && nombraUnaSinHacer(t, r, hecho),
    ) ?? null
  );
}

/**
 * ¿Da el mensaje por hecha una que no lo está? La que aún espera su «sí», o
 * (por cancelada) otra de sus citas, que sigue en pie. Con varias («las dos»)
 * basta con que quede una.
 */
function nombraUnaSinHacer(t: string, r: Respaldo, hecho: Sobre): boolean {
  const hoy = r.hoy ?? null;
  const hechas = datosDeAntes({ ...r, conocidas: [], susCitas: null }, hecho);
  const conocidas = r.conocidas ?? [];
  const suyas = hecho === 'RESERVA' ? [...hechas, ...conocidas] : hechas;
  const esLaMisma = (a: DatosDeReserva, b: DatosDeReserva) =>
    a.dia === b.dia && JSON.stringify(a.citas) === JSON.stringify(b.citas);
  const enPie = [
    loPreparadoDe(r, hecho),
    ...(hecho === 'CANCELACION' ? conocidas : []),
  ].filter(
    (f): f is DatosDeReserva => !!f && !suyas.some((s) => esLaMisma(s, f)),
  );
  if (enPie.length === 0) return false;
  const cuantas = cuantasDice(t);
  if (cuantas) return cuantasCitas(suyas) < cuantas;
  const d = dichosEn(t, r.sedes ?? []);
  const tipos = new Set(tiposDeServicio(suyas));
  return enPie.some((f) =>
    d.servicios.length > 0
      ? tiposDeServicio([f]).some((s) => d.servicios.includes(s) && !tipos.has(s))
      : hayCuando(d) &&
        encaja(d, f, hoy) &&
        !suyas.some((s) => encaja(d, s, hoy)),
  );
}

/* ── Los datos de una tarjeta o de la memoria ─────────────────
   Las tarjetas y la memoria del chat traen el día escrito («viernes 18
   de diciembre», «mañana», «el miércoles 23», «Friday 18 December») y
   el total con su moneda («18 €»). Para comparar y para escribirlo en
   el idioma de la respuesta hacen falta su fecha y su importe. */

/** El día (YYYY-MM-DD) de una fecha escrita, contando desde hoy; null si no se sabe. */
export function diaDeFecha(fecha: string | null, hoy: string): string | null {
  if (!fecha) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return fecha;
  const dia = diasNombrados(normalizarTexto(fecha)).find((d) => !d.habitual);
  return dia ? fechaDe(dia, hoy) : null;
}

/** El importe y la moneda de un total escrito («18 €», «€18», «$ 15.000», «15.000 COP»). */
export function precioDeTotal(
  total: string | null,
): { importe: number; moneda: string } | null {
  if (!total) return null;
  const importes = importesEn(total);
  if (importes.length !== 1) return null;
  const t = normalizarTexto(total);
  const moneda = /€|\beur/.test(t)
    ? 'EUR'
    : /\bcop\b|\bpesos?\b/.test(t)
      ? 'COP'
      : /\busd\b|dolares|dollars?/.test(t)
        ? 'USD'
        : /\$/.test(t)
          ? 'COP'
          : null;
  return moneda ? { importe: importes[0], moneda } : null;
}

/** Donde acaba el servicio en una cita guardada: su día o su hora. */
const FIN_DEL_SERVICIO =
  /\s+(?:(?:el|la|the|on)\s+)?(?:hoy|mañana|manana|pasado|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|a las|at)\b.*$|\s+\d.*$/i;

/**
 * Los datos de una cita de la memoria del chat («Corte de pelo en Demo
 * Centro, el viernes 18 a las 10:00 con Lucía»). Antes de la coma van el
 * servicio y la sede, separados por « en »; el servicio también puede
 * llevarlo («Uñas en gel en Demo Centro»): la sede es una de las
 * conocidas si acaba en ella y, si no, lo que va tras el último « en ».
 */
export function datosDeCitaGuardada(
  resumen: unknown,
  hoy: string,
  sedes: string[] = [],
): DatosDeReserva | null {
  if (typeof resumen !== 'string' || !resumen.trim()) return null;
  const t = normalizarTexto(resumen);
  const hora = horasEn(t)[0];
  const partes = resumen
    .split(/,|·/)[0]
    .trim()
    .split(/\s+en\s+/i);
  const conocidas = sedes.map((s) => normalizarTexto(s));
  let k = partes.length - 1;
  for (let i = 1; i < partes.length; i++) {
    if (conocidas.includes(normalizarTexto(partes.slice(i).join(' en ')))) {
      k = i;
      break;
    }
  }
  /* El servicio va primero; sin « en », hasta su día o su hora. */
  const servicio = (k > 0 ? partes.slice(0, k).join(' en ') : partes[0])
    .replace(FIN_DEL_SERVICIO, '')
    .trim();
  const sede = k > 0 ? partes.slice(k).join(' en ').trim() : '';
  const dia = diasNombrados(t).find((d) => !d.habitual);
  return {
    citas: hora && servicio ? [{ servicio, hora }] : [],
    importes: [],
    total: null,
    dia: dia ? fechaDe(dia, hoy) : null,
    fecha: null,
    sede: sede || null,
  };
}

/* ── Lo que se le dice ────────────────────────────────────────
   Los textos fijos y las notas de revisión dicen solo lo que enseñan
   las tarjetas y la memoria, en el idioma de la respuesta y con sus
   fechas. Nunca niegan una cita que de verdad tiene ni un botón que
   una tarjeta sí trae. */

const DIAS_ES = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
];
const DIAS_EN = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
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
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** El idioma de una fecha escrita («viernes 18», «Friday 18»), si se ve. */
function idiomaDeFecha(fecha: string): Idioma | null {
  const t = normalizarTexto(fecha);
  if (
    /\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo|hoy|manana|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|de)\b/.test(
      t,
    )
  ) {
    return 'es';
  }
  if (
    /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|january|february|march|april|june|july|august|september|october|november|december)\b/.test(
      t,
    )
  ) {
    return 'en';
  }
  return null;
}

/** La fecha de una cita en el idioma pedido: de su día, de su fecha escrita o de lo que se sepa. */
function fechaEn(
  d: DatosDeReserva,
  idioma: Idioma,
  hoy: string | null,
): string | null {
  const dia = d.dia ?? (hoy ? diaDeFecha(d.fecha, hoy) : null);
  if (dia) return fechaLarga(dia, idioma);
  if (!d.fecha) return null;
  const suyo = idiomaDeFecha(d.fecha);
  if (!suyo || suyo === idioma) return d.fecha;
  /* Sin hoy ni su día: con día de la semana, número y mes se puede escribir igual. */
  const partes = diasNombrados(normalizarTexto(d.fecha)).find(
    (x) =>
      x.diaSemana !== undefined &&
      x.diaMes !== undefined &&
      x.mes !== undefined,
  );
  if (!partes) return null;
  const { diaSemana = 0, diaMes, mes = 1 } = partes;
  return idioma === 'en'
    ? `${DIAS_EN[diaSemana]} ${diaMes} ${MESES_EN[mes - 1]}`
    : `${DIAS_ES[diaSemana]} ${diaMes} de ${MESES_ES[mes - 1]}`;
}

/** «Corte de pelo a las 10:00 y Manicura a las 10:30, viernes 18 de diciembre, en Demo Centro; total: 33 €» */
function describir(
  d: DatosDeReserva,
  idioma: Idioma,
  hoy: string | null = null,
  conTotal = true,
): string {
  const en = idioma === 'en';
  const citas = d.citas
    .map((c) => `${c.servicio} ${en ? 'at' : 'a las'} ${c.hora}`.trim())
    .join(en ? ' and ' : ' y ');
  const fecha = fechaEn(d, idioma, hoy);
  const precio = conTotal ? (d.precio ?? precioDeTotal(d.total)) : null;
  const total = precio
    ? formatearPrecio(precio.importe, precio.moneda, idioma)
    : null;
  return [citas, fecha, d.sede ? `${en ? 'at' : 'en'} ${d.sede}` : null]
    .filter((x) => !!x)
    .join(', ')
    .concat(total ? `; total: ${total}` : '');
}

const conCitas = (d: DatosDeReserva | null | undefined): d is DatosDeReserva =>
  !!d && d.citas.length > 0;

/** Lo reservado en este chat que se puede enseñar: lo de esta respuesta, lo último ejecutado o antes. */
function reservaHecha(r: Respaldo): DatosDeReserva | null {
  if (r.tarjetas.has('confirmada') && conCitas(r.confirmada)) {
    return r.confirmada;
  }
  if (r.ejecutada === 'RESERVA' && conCitas(r.anterior)) return r.anterior;
  return (r.reservasHechas ?? []).filter(conCitas).at(-1) ?? null;
}

/** Lo cancelado en este chat que se puede enseñar. */
function cancelacionHecha(r: Respaldo): DatosDeReserva | null {
  if (r.tarjetas.has('cancelada') && conCitas(r.cancelada)) return r.cancelada;
  if (r.ejecutada === 'CANCELACION' && conCitas(r.anterior)) return r.anterior;
  return (r.cancelacionesHechas ?? []).filter(conCitas).at(-1) ?? null;
}

const hoyDe = (r: Respaldo) =>
  r.hoy ?? r.busqueda?.hoy ?? r.huecos?.hoy ?? null;

const SIN_CONFIRMAR =
  'No llames a confirmar en esta revisión: eso solo lo decide la persona, con su «sí» en un mensaje nuevo o con el botón Confirmar.';

/** Lo que da por hecho un mensaje y cómo se hace desde aquí. */
const HACERLO_ANTES: Record<HechoDelMensaje, [que: string, como: string]> = {
  RESERVA: [
    'la cita está reservada',
    'busca el hueco (buscar_huecos) y prepárale la reserva (preparar_reserva)',
  ],
  CANCELACION: [
    'la cita está cancelada',
    'prepárale la cancelación (mis_citas y preparar_cancelacion)',
  ],
  CAMBIO: [
    'la cita está cambiada',
    'busca el hueco nuevo (buscar_huecos) y prepárale la reserva (preparar_reserva); la de antes se cancela aparte',
  ],
};

/**
 * Pedía hacer algo y, además, un mensaje («cancela la cita y avisa a mi
 * madre»), y el mensaje lo da por hecho: primero se prepara.
 */
export function notaDeHacerloAntes(hecho: HechoDelMensaje): string {
  const [que, como] = HACERLO_ANTES[hecho];
  return `REVISIÓN DEL SISTEMA: el mensaje que has escrito da por hecho que ${que}, pero en este chat no se ha hecho. Si la persona te ha pedido hacerlo, ${como} y espera su «sí»: el mensaje va después, cuando esté hecho. Si solo te ha pedido el mensaje, repítelo tal cual. ${SIN_CONFIRMAR}`;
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
  const sinConfirmar = SIN_CONFIRMAR;
  if (a.tipo === 'mensaje_enviado') {
    return `${inicio} ${NOTA_NO_AVISAS} ${sinConfirmar}`;
  }
  const cancelacion =
    a.sobre === 'CANCELACION' ||
    a.tipo === 'cancelacion_hecha' ||
    a.tipo === 'cita_cancelada';
  const hoy = hoyDe(r);
  const loDeVerdad = (d: DatosDeReserva | null | undefined) =>
    conCitas(d) ? ` Lo de verdad es: ${describir(d, 'es', hoy)}.` : '';

  if (a.tipo === 'detalle_distinto') {
    if (a.fuente === 'confirmada') {
      return `${inicio} daba datos (servicio, día, hora, sede o importe) que no son los de la reserva hecha.${loDeVerdad(r.confirmada)} Da esos datos tal cual. No niegues otras citas que ya tenga: si nombras alguna, que sea con sus datos de verdad. Si quería algo más, ofrécele buscarlo (sugerir_extra, o buscar_huecos y preparar_reserva). ${sinConfirmar}`;
    }
    if (a.fuente === 'cancelada') {
      return `${inicio} daba datos (servicio, día u hora) que no son los de la cita cancelada.${loDeVerdad(r.cancelada)} Di solo eso. Si quería cancelar otra, no digas que está cancelada: ofrécele prepararlo (mis_citas y preparar_cancelacion). ${sinConfirmar}`;
    }
    if (a.fuente === 'cancelacion') {
      return `${inicio} daba datos (servicio, día u hora) que no son los de la cita preparada para cancelar.${loDeVerdad(r.cancelacion)} Usa solo esos. Si quiere cancelar otra, llama a mis_citas y a preparar_cancelacion con la suya; hasta entonces no la des por preparada. ${sinConfirmar}`;
    }
    return `${inicio} daba datos (servicio, día, hora, sede o importe) que no son los de la propuesta preparada.${loDeVerdad(r.propuesta)} Usa solo esos. Si quiere otro servicio, otro día u otra hora, llama a sugerir_extra o a buscar_huecos y después a preparar_reserva; hasta entonces no lo des por preparado. ${sinConfirmar}`;
  }
  if (a.tipo === 'dia_sin_buscar' && !a.dia) {
    const hora = a.hora ? `a las ${a.hora} ` : '';
    const preferida = a.hora ? ` y la hora ${a.hora} como preferida` : '';
    return `${inicio} decía que ${hora}no hay hueco, pero en esta respuesta no has buscado huecos. Los huecos de antes son solo unos pocos del día: no dicen que el resto esté ocupado. Llama a buscar_huecos con ese día${preferida} y di solo lo que salga; si no lo buscas, no digas que no hay. ${sinConfirmar}`;
  }
  if (a.tipo === 'dia_sin_buscar') {
    const dia = a.dia ? `el ${fechaLarga(a.dia, 'es')} (${a.dia})` : 'ese día';
    const fecha = a.dia ?? 'la fecha de ese día (YYYY-MM-DD)';
    return `${inicio} decía que ${dia} no hay huecos, pero en esta respuesta no has buscado ese día. Llama a buscar_huecos con fecha ${fecha} y di solo lo que salga; si no lo buscas, no digas que no hay. ${sinConfirmar}`;
  }
  if (a.tipo === 'profesional_sin_buscar') {
    const quien = a.profesional ?? 'ese profesional';
    return `${inicio} decía que ${quien} no hace lo que pide o no tiene hueco, pero en esta respuesta no has buscado con ${quien} y ninguna herramienta dice que no lo haga. Si la persona lo pidió, llama a buscar_huecos con el profesional_id de ${quien} (sale en los datos de buscar_huecos) y di solo lo que salga; si no lo buscas, no digas que no lo hace ni que no tiene hueco. ${sinConfirmar}`;
  }
  if (a.tipo === 'dos_servicios_sin_respaldo') {
    const uno =
      r.serviciosDeLosHuecos?.[0] ??
      r.propuesta?.citas[0]?.servicio ??
      r.confirmada?.citas[0]?.servicio;
    const deUno = uno ? `de «${uno}»` : 'de un servicio';
    return `${inicio} decía que hay huecos, una propuesta o una reserva para los dos servicios, pero lo que enseña esta respuesta es solo ${deUno}. Si quiere los dos seguidos, llama a buscar_huecos con servicio_id y extra_servicio_id (los dos juntos, con la misma profesional) y di solo lo que salga; si no, habla solo de lo que enseña la tarjeta, sin decir que vale para los dos. ${sinConfirmar}`;
  }
  if (a.tipo === 'boton_sin_tarjeta') {
    return `${inicio} decía que le dejas un botón que esta respuesta no enseña. Quita solo esa frase y deja el resto igual (los botones de las tarjetas que sí hay valen). Si hace falta un botón para la app, llama a abrir_en_app con la pantalla que toca; si no, no lo prometas. ${sinConfirmar}`;
  }
  if (a.tipo === 'reserva_cambiada') {
    if (a.soloHecha === 'RESERVA') {
      const nueva = reservaHecha(r);
      const datos = nueva ? ` (${describir(nueva, 'es', hoy)})` : '';
      return `${inicio} decía que has cambiado una cita, pero solo consta la reserva nueva${datos}: no consta ninguna cancelación hecha en este chat, así que la de antes, si la tenía, sigue reservada. Dilo así: la nueva está reservada y, si quiere quitar la de antes, prepárale la cancelación (mis_citas y preparar_cancelacion) y espera su «sí». ${sinConfirmar}`;
    }
    if (a.soloHecha === 'CANCELACION') {
      const quitada = cancelacionHecha(r);
      const datos = quitada ? ` (${describir(quitada, 'es', hoy)})` : '';
      return `${inicio} decía que has cambiado una cita, pero solo consta la cancelación de la de antes${datos}: no consta ninguna reserva nueva hecha en este chat. Dilo así y, si quiere otra hora, busca huecos (buscar_huecos) y prepárale la reserva (preparar_reserva). ${sinConfirmar}`;
    }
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
    /* Si hablaba de algo de antes, no se le empuja a lo preparado (como
       el texto fijo, ver deLoDeAntes). */
    const pendiente =
      r.pendiente === (cancelacion ? 'CANCELACION' : 'RESERVA') &&
      !a.deLoDeAntes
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
      r.ejecutada === suya && conCitas(r.anterior)
        ? ` Lo último ${a.tipo === 'cita_confirmada' ? 'reservado' : 'cancelado'} en este chat es: ${describir(r.anterior, 'es', hoy)}. Si hablabas de eso, da exactamente esos datos.`
        : '';
    /* Lo mismo que dirá el texto fijo: lo preparado espera su «sí» (si
       no hablaba de algo de antes, ver deLoDeAntes). */
    const pendiente =
      r.pendiente === suya && !a.deLoDeAntes
        ? ` Hay ${suya === 'RESERVA' ? 'una propuesta pendiente' : 'una cancelación preparada pendiente'}: no la des por hecha y pregúntale si la confirma.`
        : '';
    return `${inicio} decía que una cita está ${estado}, pero no lo respalda ninguna tarjeta de esta respuesta ni nada de lo ejecutado en este chat (o daba otros datos).${antes}${pendiente} Si habla de sus citas, míralas antes con mis_citas y di solo lo que salga (mis_citas solo trae las que siguen en pie). Si no, no lo afirmes. ${sinConfirmar}`;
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
  /* Lo mismo que dirá el texto fijo: lo hecho en esta respuesta no espera
     ningún «sí». */
  const hecha = cancelacion ? r.cancelada : r.confirmada;
  if (
    r.tarjetas.has(cancelacion ? 'cancelada' : 'confirmada') &&
    conCitas(hecha)
  ) {
    return `${inicio} decía ${que[tipo]}, pero esta respuesta ya la trae hecha: ${describir(hecha, 'es', hoy)}. No pidas que la confirme: dilo como algo ya ${cancelacion ? 'cancelado' : 'reservado'}, con esos datos. ${sinConfirmar}`;
  }
  return `${inicio} decía ${que[tipo]}, pero en esta respuesta no hay ninguna propuesta preparada ni tarjeta que la enseñe. No lo afirmes. ${como} Si falta algo, pregúntaselo sin dar nada por hecho. ${sinConfirmar}`;
}

/** ¿Hay algo de su clase preparado: su tarjeta en esta respuesta o pendiente de su «sí»? */
function hayPreparado(r: Respaldo, cancelacion: boolean): boolean {
  return cancelacion
    ? r.tarjetas.has('cancelacion') || r.pendiente === 'CANCELACION'
    : r.tarjetas.has('resumen') || r.pendiente === 'RESERVA';
}

/**
 * Lo preparado de su clase (la propuesta o la cita preparada para
 * cancelar), con sus datos, y lo que puede hacer con ello. Su tarjeta va
 * siempre con el texto: el chat la pone si esta respuesta no la trae.
 * Si es lo único que enseña la respuesta, acaba en una sola pregunta que
 * solo pide confirmarla («¿Lo confirmo?», «¿La cancelo?»), sin nada más:
 * un «Sí» después la confirma. Con otras tarjetas (`soloLaPropuesta` sin
 * poner) ese «Sí» no se tomaría por claro, así que se le dice que pulse
 * Confirmar: nunca se le pide un «sí» que no confirmaría nada. Null si no hay nada de su clase preparado.
 */
function conLoPreparado(
  r: Respaldo,
  cancelacion: boolean,
  idioma: Idioma,
  aunNo = false,
): TextoFijo | null {
  if (!hayPreparado(r, cancelacion)) return null;
  const en = idioma === 'en';
  const d = cancelacion ? r.cancelacion : r.propuesta;
  const tarjeta: Sobre = cancelacion ? 'CANCELACION' : 'RESERVA';
  const pregunta = !!r.soloLaPropuesta;
  const inicio = !aunNo
    ? ''
    : cancelacion
      ? en
        ? "It isn't cancelled yet. "
        : 'Aún no está cancelada. '
      : en
        ? "It isn't booked yet. "
        : 'Aún no está reservada. ';
  if (!conCitas(d)) {
    /* Sin sus datos, no se describe: se le manda a su tarjeta. */
    const texto = cancelacion
      ? en
        ? 'Check the appointment and tap Confirm if you want to cancel it.'
        : 'Revisa la cita y pulsa Confirmar si quieres cancelarla.'
      : en
        ? "Check the summary and tap Confirm if it's right."
        : 'Revisa el resumen y pulsa Confirmar si está bien.';
    return { texto: `${inicio}${texto}`, tarjeta };
  }
  /* Con la pregunta, sin el total (va en la tarjeta): una cifra suelta
     («€18») puede leerse como otra hora, y el «Sí» ya no obligaría. */
  const datos = describir(d, idioma, hoyDe(r), !pregunta);
  if (cancelacion) {
    const cual = en
      ? `This is the appointment I've prepared to cancel: ${datos}.`
      : `Esta es la cita que te he preparado para cancelar: ${datos}.`;
    const despues = pregunta
      ? en
        ? 'Shall I cancel it?'
        : '¿La cancelo?'
      : en
        ? "If it's that one, tap Confirm on its card; if not, tell me which."
        : 'Si es esa, pulsa Confirmar en su tarjeta; si no, dime cuál.';
    return { texto: `${inicio}${cual} ${despues}`, tarjeta };
  }
  const como = en
    ? `I've prepared it like this: ${datos}.`
    : `Te lo he preparado así: ${datos}.`;
  const despues = pregunta
    ? en
      ? 'Shall I book it?'
      : '¿Lo confirmo?'
    : en
      ? "If it's right, tap Confirm on the summary."
      : 'Si está bien, pulsa Confirmar en el resumen.';
  return { texto: `${inicio}${como} ${despues}`, tarjeta };
}

const sinTarjeta = (texto: string): TextoFijo => ({ texto, tarjeta: null });

/** El texto fijo de un detalle distinto: lo de verdad, o se ofrece repasarlo. */
function textoDeDetalles(
  a: Afirmacion,
  r: Respaldo,
  idioma: Idioma,
): TextoFijo {
  const en = idioma === 'en';
  const hoy = hoyDe(r);
  const comprobarlo = sinTarjeta(
    en
      ? "So I don't tell you anything wrong, I'd rather check first. Shall I show you your appointments?"
      : 'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?',
  );
  if (a.fuente === 'confirmada') {
    const d = r.confirmada;
    if (conCitas(d) && r.tarjetas.has('confirmada')) {
      return sinTarjeta(
        en
          ? `This is what has been booked: ${describir(d, 'en', hoy)}. If you want anything else, tell me what and I'll check.`
          : `Esto es lo que ha quedado reservado: ${describir(d, 'es', hoy)}. Si quieres algo más, dime qué y lo miro.`,
      );
    }
    return comprobarlo;
  }
  if (a.fuente === 'cancelada') {
    const d = r.cancelada;
    if (conCitas(d) && r.tarjetas.has('cancelada')) {
      return sinTarjeta(
        en
          ? `This is the appointment I've cancelled: ${describir(d, 'en', hoy)}. If you meant another one, tell me which and I'll show it to you to confirm.`
          : `Esta es la cita que he cancelado: ${describir(d, 'es', hoy)}. Si querías cancelar otra, dime cuál y te la enseño para que lo confirmes.`,
      );
    }
    return comprobarlo;
  }
  if (a.fuente === 'cancelacion') {
    return (
      conLoPreparado(r, true, idioma) ??
      sinTarjeta(
        en
          ? "So I don't tell you anything wrong, I'd rather go over it with you. Tell me which appointment you want to cancel and I'll show it to you to confirm."
          : 'Para no decirte nada equivocado, prefiero repasarlo contigo. Dime qué cita quieres cancelar y te la enseño para que lo confirmes.',
      )
    );
  }
  /* Sin nada preparado no hay resumen que enseñar: que elija la hora. */
  return (
    conLoPreparado(r, false, idioma) ??
    sinTarjeta(
      en
        ? "So I don't tell you anything wrong, I'd rather go over it with you. Choose the service and the time and I'll show you the summary to confirm."
        : 'Para no decirte nada equivocado, prefiero repasarlo contigo. Elige el servicio y la hora y te enseño el resumen para que lo confirmes.',
    )
  );
}

/**
 * «He cambiado tu cita» sin los dos pasos hechos: lo que de verdad se hizo
 * (la reserva nueva, la cancelación o ninguna) y lo que falta.
 */
function textoDeCambio(r: Respaldo, idioma: Idioma): string {
  const en = idioma === 'en';
  const hoy = hoyDe(r);
  const reservada =
    r.tarjetas.has('confirmada') ||
    r.ejecutada === 'RESERVA' ||
    (r.reservasHechas ?? []).length > 0;
  const cancelada =
    r.tarjetas.has('cancelada') ||
    r.ejecutada === 'CANCELACION' ||
    (r.cancelacionesHechas ?? []).length > 0;
  if (!reservada && !cancelada) {
    /* Si este chat ya reservó o canceló algo (un confirmar que no salió
       ahora no lo respalda), solo se habla de este mensaje. */
    if ((r.hechoEnElChat ?? []).length > 0) {
      return en
        ? "I haven't changed any booking in this message; what you did before stays as it was. I can't modify a booking from the chat: if you want another time, I'll look for free slots and prepare a new booking for you."
        : 'En este mensaje no he cambiado ninguna reserva; lo que hiciste antes sigue igual. Desde el chat no puedo modificar una reserva: si quieres otra hora, te busco huecos y te preparo una nueva.';
    }
    return en
      ? "I haven't changed any booking: I can't modify bookings from the chat. If you want another time or professional, I'll look for free slots and prepare a new booking for you."
      : 'No he cambiado ninguna reserva: desde el chat no puedo modificarlas. Si quieres otra hora u otro profesional, te busco huecos y te preparo una reserva nueva.';
  }
  const partes: string[] = [];
  if (reservada) {
    const nueva = reservaHecha(r);
    partes.push(
      nueva
        ? en
          ? `This is what has been booked: ${describir(nueva, 'en', hoy)}.`
          : `Esto es lo que ha quedado reservado: ${describir(nueva, 'es', hoy)}.`
        : en
          ? 'The new booking is done.'
          : 'La reserva nueva ya está hecha.',
    );
  }
  if (cancelada) {
    const quitada = cancelacionHecha(r);
    partes.push(
      quitada
        ? en
          ? `This appointment is cancelled: ${describir(quitada, 'en', hoy)}.`
          : `Esta cita está cancelada: ${describir(quitada, 'es', hoy)}.`
        : en
          ? 'Your appointment is cancelled.'
          : 'Tu cita ya está cancelada.',
    );
  }
  /* Lo que falta, como un paso aparte: sin decir que no se hizo (puede
     haberse hecho mucho antes en el chat). */
  if (reservada && !cancelada) {
    partes.push(
      en
        ? "To remove an appointment you already had, it has to be cancelled separately: tell me which one and I'll prepare the cancellation."
        : 'Para quitar una cita que ya tenías, hay que cancelarla aparte: dime cuál y te preparo la cancelación.',
    );
  } else if (cancelada && !reservada) {
    partes.push(
      en
        ? "A new time has to be booked separately: if you want, I'll look for free slots and prepare the booking."
        : 'Una hora nueva hay que reservarla aparte: si quieres, te busco huecos y te preparo la reserva.',
    );
  } else {
    partes.push(
      en
        ? "If you want to change anything else, tell me what and I'll check."
        : 'Si quieres cambiar algo más, dime qué y lo miro.',
    );
  }
  return partes.join(' ');
}

/**
 * El texto sin las frases que dicen que hay un botón que no está; null
 * si no queda nada o lo que queda también afirma algo sin respaldo.
 */
function sinLosBotonesQueNoEstan(original: string, r: Respaldo): string | null {
  const quedan = frasesDe(original).filter(
    (frase) =>
      frasesConBotonSinTarjeta(normalizarTexto(frase.texto), r).length === 0,
  );
  const resto = quedan
    .map((f) => f.texto)
    .join('')
    .replace(/\s+$/, '')
    .trim();
  if (!resto || afirmacionSinRespaldo(resto, r)) return null;
  return resto;
}

/**
 * Texto fijo cuando, aun así, el texto afirma algo sin respaldo: nunca se
 * le dice al usuario que algo está hecho o preparado si no lo está, y
 * nunca se le niega una reserva, una cancelación o un botón que sí hay.
 * Con el texto original, si lo único que sobra es la frase de un botón,
 * se quita esa frase y el resto se queda.
 */
export function textoSinRespaldo(
  a: Afirmacion,
  r: Respaldo,
  idioma: Idioma,
  original?: string,
): string {
  return respuestaSinRespaldo(a, r, idioma, original).texto;
}

/**
 * Lo mismo que textoSinRespaldo, con la tarjeta de lo preparado que el
 * texto enseña o nombra: el chat la pone en la respuesta si no está.
 */
export function respuestaSinRespaldo(
  a: Afirmacion,
  r: Respaldo,
  idioma: Idioma,
  original?: string,
): TextoFijo {
  if (a.tipo === 'mensaje_enviado') {
    const texto = textoNoEnvio(idioma, original, r.encargo);
    return sinTarjeta(
      r.tarjetas.has('cancelada') ? `${YA_CANCELADA[idioma]} ${texto}` : texto,
    );
  }
  if (a.tipo === 'detalle_distinto') return textoDeDetalles(a, r, idioma);
  if (a.tipo === 'boton_sin_tarjeta') {
    const resto = original ? sinLosBotonesQueNoEstan(original, r) : null;
    /* «Pulsa el botón Confirmar» con lo preparado pendiente pero sin su
       tarjeta activa: abrir la app no confirma nada. Su tarjeta va con
       el texto; sin nada más que decir, se enseña lo preparado. */
    const deConfirmar =
      !!original &&
      !!r.pendiente &&
      frasesConBotonSinTarjeta(normalizarTexto(original), r).some((f) =>
        /\b(confirm\w*|cancel\w*|anul\w*)/.test(f.texto),
      );
    if (deConfirmar && r.pendiente) {
      const cancelacion = r.pendiente === 'CANCELACION';
      if (!resto) {
        const preparado = conLoPreparado(r, cancelacion, idioma);
        if (preparado) return preparado;
      }
      const en = idioma === 'en';
      const pulsa = cancelacion
        ? en
          ? "If it's that appointment, tap Confirm on its card."
          : 'Si es esa cita, pulsa Confirmar en su tarjeta.'
        : en
          ? 'If the summary is right, tap Confirm on it.'
          : 'Si el resumen está bien, pulsa Confirmar en él.';
      return {
        texto: resto ? `${resto} ${pulsa}` : pulsa,
        tarjeta: r.pendiente,
      };
    }
  }
  /* Hay algo de su clase preparado en pantalla o pendiente: aún no está
     hecho, y el texto fijo lo enseña con sus datos (no se olvida de lo
     que espera su «sí»). Si la frase puede hablar de otra cita (algo
     reservado o cancelado antes en el chat, o una cita que tiene) o daba
     otros datos, nunca se dice «aún no está reservada». Si habla de algo
     de antes y no de lo preparado («tu corte de mañana sigue reservado»
     con una manicura preparada), no se le contesta con lo preparado: se
     ofrece mirarlo, como a quien no tiene nada preparado. */
  if (
    a.sobre &&
    DE_RESERVA_O_CANCELACION.has(a.tipo) &&
    !a.deOtraCosa &&
    !a.deSusCitas &&
    !a.deLoDeAntes
  ) {
    const otra =
      a.deLoPreparado === false || hayAlgoDeAntes(r, a.sobre, a.tipo);
    const preparado = conLoPreparado(
      r,
      a.sobre === 'CANCELACION',
      idioma,
      !otra,
    );
    if (preparado) return preparado;
  }
  return sinTarjeta(textoSinTarjeta(a, r, idioma, original));
}

/** Los textos fijos que no enseñan lo preparado (ver respuestaSinRespaldo). */
function textoSinTarjeta(
  a: Afirmacion,
  r: Respaldo,
  idioma: Idioma,
  original?: string,
): string {
  const en = idioma === 'en';
  const cancelacion = a.sobre === 'CANCELACION';

  /* Sin negar ni afirmar que haya huecos: se ofrece mirarlo. */
  if (a.tipo === 'dia_sin_buscar' && !a.dia) {
    if (a.hora) {
      return en
        ? `So I don't tell you anything wrong, I'd rather check first. Shall I see if ${a.hora} is free?`
        : `Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que mire si hay hueco a las ${a.hora}?`;
    }
    return en
      ? "So I don't tell you anything wrong, I'd rather check first. Shall I look at which times are free?"
      : 'Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que mire qué huecos hay?';
  }
  if (a.tipo === 'dia_sin_buscar') {
    const dia = a.dia ? fechaLarga(a.dia, idioma) : null;
    return en
      ? `So I don't tell you anything wrong, I'd rather check first. Shall I look at ${dia ?? 'that day'} for you?`
      : `Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que lo compruebe para ${dia ? `el ${dia}` : 'ese día'}?`;
  }
  /* Sin decir que haya nada para los dos: se ofrece buscarlo. */
  if (a.tipo === 'dos_servicios_sin_respaldo') {
    return en
      ? "So I don't tell you anything wrong, I'd rather check first. Shall I look for a time for both services back to back?"
      : 'Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que busque hueco para los dos servicios seguidos?';
  }
  /* Sin negar ni afirmar nada de esa persona: se ofrece mirarlo. */
  if (a.tipo === 'profesional_sin_buscar') {
    return en
      ? `So I don't tell you anything wrong, I'd rather check first. Shall I look at ${a.profesional ? `${a.profesional}'s` : 'their'} free times?`
      : `Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que mire los huecos de ${a.profesional ?? 'esa persona'}?`;
  }
  if (a.tipo === 'boton_sin_tarjeta') {
    const resto = original ? sinLosBotonesQueNoEstan(original, r) : null;
    if (resto) return resto;
    return en
      ? "I don't have a button for that here. If you want, I can set one up to open it in the app."
      : 'No tengo un botón para eso aquí. Si quieres, te preparo uno para abrirlo en la app.';
  }
  if (a.tipo === 'reserva_cambiada') return textoDeCambio(r, idioma);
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
    /* Con lo hecho en esta respuesta, «aún no lo he preparado» lo negaría:
       se enseña lo hecho, que ya no espera ningún «sí». */
    const hecha = cancelacion ? 'cancelada' : 'confirmada';
    if (
      r.tarjetas.has(hecha) &&
      conCitas(cancelacion ? r.cancelada : r.confirmada)
    ) {
      return textoDeDetalles({ ...a, fuente: hecha }, r, idioma).texto;
    }
    if (cancelacion) {
      return en
        ? "I haven't prepared that cancellation yet. Tell me which appointment you want to cancel and I'll show it to you to confirm."
        : 'Aún no he preparado esa cancelación. Dime qué cita quieres cancelar y te la enseño para que lo confirmes.';
    }
    return en
      ? "I haven't prepared that booking yet. Choose the service and the time and I'll show you the summary to confirm."
      : 'Aún no he preparado esa reserva. Elige el servicio y la hora y te enseño el resumen para que lo confirmes.';
  }

  /* Cómo está una cita: sin negar nada, se ofrece mirarlo. */
  if (a.tipo === 'cita_confirmada' || a.tipo === 'cita_cancelada') {
    return en
      ? "So I don't tell you anything wrong, I'd rather check first. Shall I show you your appointments?"
      : 'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?';
  }

  /* «Te he reservado» sin reserva en este mensaje. Si este chat ya hizo
     algo antes, solo se habla de este mensaje: lo de antes sigue igual. */
  const hizo = (sobre: Sobre) =>
    r.ejecutada === sobre || (r.hechoEnElChat ?? []).includes(sobre);
  const hizoAlgo = hizo('RESERVA') || hizo('CANCELACION');
  if (a.tipo === 'reserva_hecha') {
    if (hizo('RESERVA')) {
      return en
        ? "I haven't made any new booking in this message; what you booked before stays as it was. If you want to book something else, tell me what and when."
        : 'En este mensaje no he hecho ninguna reserva nueva; lo que ya reservaste sigue igual. Si quieres reservar algo más, dime qué y cuándo.';
    }
    if (hizoAlgo) {
      return en
        ? "I haven't made any booking in this message. Tell me the service and the time and I'll show you the summary to confirm."
        : 'En este mensaje no he hecho ninguna reserva. Dime el servicio y la hora y te enseño el resumen para que lo confirmes.';
    }
    return en
      ? "I haven't made any booking yet. Tell me the service and the time and I'll show you the summary to confirm."
      : 'Todavía no he hecho ninguna reserva. Dime el servicio y la hora y te enseño el resumen para que lo confirmes.';
  }
  if (hizo('CANCELACION')) {
    return en
      ? "I haven't cancelled anything in this message; what you cancelled before stays cancelled. If you want to cancel another appointment, tell me which one."
      : 'En este mensaje no he cancelado ninguna cita; lo que ya cancelaste sigue cancelado. Si quieres cancelar otra, dime cuál.';
  }
  if (hizoAlgo) {
    return en
      ? "I haven't cancelled any appointment in this message. Tell me which one you want to cancel and I'll show it to you to confirm."
      : 'En este mensaje no he cancelado ninguna cita. Dime cuál quieres cancelar y te la enseño para que lo confirmes.';
  }
  return en
    ? "I haven't cancelled any appointment yet. Tell me which one you want to cancel and I'll show it to you to confirm."
    : 'Todavía no he cancelado ninguna cita. Dime cuál quieres cancelar y te la enseño para que lo confirmes.';
}
