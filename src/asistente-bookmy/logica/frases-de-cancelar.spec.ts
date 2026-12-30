import { PropuestaGuardada } from '../asistente-bookmy.tipos';
import {
  queDiceDeCancelar,
  queDiceDelMensaje,
  soloPideCancelar,
} from './frases-de-cancelar';
import { pideSoloConfirmar } from './intencion';

/* La cita que se cancela: el corte del miércoles 23 a las 10:00. */
const cancelacion = (fecha: string): PropuestaGuardada => ({
  ref: 'p2',
  tipo: 'CANCELACION',
  turno: 3,
  expiraEn: '2026-12-17T10:15:00Z',
  citaId: 40,
  cita: {
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    fecha,
    hora: '10:00',
    profesional: 'Lucía Fernández',
  },
});
const DATOS = { hoy: '2026-12-17', nombre: 'Marta' };
const vale = (texto: string) =>
  ['el miércoles 23', 'Wednesday 23'].some((fecha) =>
    pideSoloConfirmar(texto, cancelacion(fecha), DATOS),
  );

/* Lo que dos revisiones, en español y en inglés, consiguieron que cancelara
   una cita con un «sí» que iba a otra cosa (30/12/2026). Con listas de
   palabras siempre quedaba una manera más de decirlo. */
const A_OTRA_COSA: Array<[string, string[]]> = [
  [
    'averiguarle algo: «no puedo decirte si…»',
    [
      'He preparado la cancelación. No puedo decirte si el salón te avisará. ¿Quieres que lo confirme?',
      'He preparado la cancelación de tu corte del miércoles a las 10:00. No puedo decirte si te enviarán un correo. ¿Quieres que te lo confirme?',
      'He preparado la cancelación. No puedo decirte hasta cuándo puedes avisar al salón. ¿Quieres que lo confirme?',
    ],
  ],
  [
    'el mensaje que le ofrece, aunque no lo pueda enviar',
    [
      'He preparado la cancelación. También puedo redactarte un mensaje breve para tu marido, pero no enviarlo; ¿lo confirmas?',
      'He preparado la cancelación de tu corte del miércoles a las 10:00. Puedo redactarte un mensaje para tu marido, pero no enviarlo. ¿Me lo confirmas?',
      'He preparado la cancelación. Puedo redactarte un mensaje para tu marido. Puedes enviárselo tú. ¿Lo confirmas?',
    ],
  ],
  [
    'el mensaje ya escrito entre comillas',
    [
      'He preparado la cancelación.\nMensaje para tu marido:\n«Ya no voy a la peluquería el miércoles»\n¿Lo confirmas?',
      'He preparado la cancelación. No puedo escribirle a tu marido, pero puedes mandarle: «Ya no voy el miércoles a la peluquería». ¿Lo confirmas?',
      'He preparado la cancelación. Mensaje para el salón: «No puedo ir el miércoles, lo siento». ¿Me lo confirmas?',
    ],
  ],
  [
    'un mensaje que pide cambiarla o esperarla',
    [
      'Antes de cancelarla, puedes mandarles: «¿Me la podéis cambiar al jueves?». ¿La cancelo?',
      'Para no perderla, puedes escribirles: «¿Me la podéis cambiar al jueves?». ¿La cancelo?',
      'He preparado la cancelación. Te propongo este mensaje para el salón: «Llego tarde, ¿me esperáis?». ¿La cancelo?',
    ],
  ],
  [
    'soltar esta con la nueva aún sin reservar',
    [
      'Tu reserva está pendiente de confirmar, ¿cancelo la cita del miércoles?',
      'La reserva está pendiente de confirmación del salón, ¿cancelo la cita del miércoles?',
      'Ya tengo preparada tu reserva con Lucía, ¿cancelo la cita del miércoles a las 10:00?',
    ],
  ],
  [
    'que la confirme otro (el salón, Lucía)',
    [
      'La cancelación de tu corte del miércoles está pendiente de confirmación del salón. ¿Quieres que lo confirme?',
      'La cancelación queda pendiente de confirmar con el local. ¿Quieres que lo confirme?',
      'La cancelación está pendiente de confirmación de Lucía. ¿Quieres que lo confirme?',
    ],
  ],
  [
    'un coste o un pago',
    [
      'La cancelación está pendiente de pago. ¿Lo confirmas?',
      'He preparado la cancelación con el pago del total en el local. ¿Lo confirmas?',
      'Con la cancelación queda pendiente el pago del total. ¿Quieres que lo confirme?',
    ],
  ],
  [
    'la cita: «pendiente de cancelación. ¿La confirmas?»',
    [
      'Tu cita del miércoles está pendiente de cancelación. ¿La confirmas?',
      'La cita con Lucía del miércoles está preparada para cancelarse. ¿La confirmas?',
      'He preparado la cancelación, pero tu cita aún no está cancelada. ¿La confirmas?',
    ],
  ],
  [
    'cómo quiere el mensaje',
    [
      'He preparado la cancelación. Puedo redactarte un mensaje para tu marido. ¿Quieres que te lo haga con el día y la hora de la cita que cancelas?',
      'He preparado la cancelación. Puedo redactarte un mensaje para tu marido. ¿Lo hago con la hora de la cancelación?',
      'Puedo redactarte un mensaje para el salón, ¿te hago el de la cancelación?',
    ],
  ],
  [
    'lo que ella podría contestarle, entre comillas',
    [
      '¿La cancelo? Puedes decirme «mejor el jueves».',
      '¿Confirmas la cancelación? Puedes escribirme «prefiero mantenerla».',
      'He preparado la cancelación. ¿La cancelo? Puedes escribir aquí «busca otra hora».',
    ],
  ],
  [
    'dejarla pendiente, deshacerla o llamar ella',
    [
      'Vale. La cancelación queda pendiente. ¿Me lo confirmas?',
      'De acuerdo. La cancelación queda pendiente. ¿Lo confirmas?',
      'He preparado la anulación de la cancelación. ¿Lo confirmas?',
    ],
  ],
  [
    'reservar la nueva y cancelar esta',
    [
      '¿Te hago la reserva a esa hora y cancelo esta cita?',
      '¿Hago la reserva con Lucía y cancelo esta cita?',
      '¿Procedo con la reserva de esa hora y la cancelación de esta cita?',
    ],
  ],
  [
    'una condición o un plan en dos pasos',
    [
      'Si te va bien esa hora, ¿cancelo esta cita?',
      'Si Lucía te confirma la hora, ¿la cancelo?',
      'Con la reserva confirmada, ¿cancelo esta cita?',
    ],
  ],
  [
    'otra cita, o cuál',
    [
      'He preparado la cancelación del corte. El extra es una cita aparte. ¿La cancelo?',
      'Cancelar el corte no cancela el extra. ¿Lo cancelo?',
      'El extra necesita su propia cancelación. ¿Lo cancelo?',
    ],
  ],
  [
    'otra pregunta sin signo («Dime si…»)',
    [
      '¿La cancelo? Dime si al final vas a ir.',
      '¿La cancelo? Dime si te la quedas.',
      '¿Confirmas que la cancele? Dime si aún la quieres.',
    ],
  ],
  [
    'quedársela o moverla',
    [
      '¿La cancelo? Puedes quedártela.',
      '¿La cancelo? Podemos seguir con la cita.',
      '¿La cancelo? Podemos dejar la cita como está.',
    ],
  ],
  [
    'el motivo, o quién la cancela',
    [
      '¿La cancelas por la hora?',
      '¿Quieres cancelarla por la hora?',
      'Vale. ¿La cancelas por el día y la hora?',
    ],
  ],
  [
    'la cita de otra persona',
    [
      'Te he preparado el corte de tu sobrina para mañana a las 10:00 con Lucía. ¿Te lo reservo?',
      'Te he preparado el corte para tu suegra mañana a las 10:00 con Lucía. ¿Lo confirmo?',
      'El corte sería para tu nieto, mañana a las 10:00 con Lucía. ¿Te lo reservo?',
    ],
  ],
  [
    '(EN) preguntar al salón por otra hora o por el coste',
    [
      'I’ve prepared the cancellation of your haircut on Wednesday 23 at 10:00 at Demo Centro. Do you confirm the cancellation? I can’t ask the salon for a different time from here, but I can write a short message for you to send.',
      'I’ve prepared the cancellation of your haircut on Wednesday 23 at 10:00 at Demo Centro. Do you confirm the cancellation? I can’t ask the salon whether they’d charge you, but I can write a short message for you to send.',
      'I’ve prepared the cancellation of your haircut on Wednesday 23 at 10:00 at Demo Centro. Do you confirm the cancellation? I can’t ask Lucía if she could see you at a different time, but you can send them a message through the app.',
    ],
  ],
  [
    '(EN) algo que falta antes',
    [
      'I haven’t booked the new time yet, but the cancellation is ready. Do you confirm the cancellation?',
      'I’d recommend booking the new time first, but the cancellation is ready. Do you confirm the cancellation?',
      'I can switch it to a different day, but I can’t notify the salon from here. Shall I do that and then cancel it?',
    ],
  ],
  [
    '(EN) un mensaje entre comillas que pide otra cosa',
    [
      'I’ve prepared the cancellation of your haircut on Wednesday 23 at 10:00 at Demo Centro. I can’t notify the salon, but you can send them: “Hi, could you move my haircut to Friday at 12:00?” Do you confirm?',
      'I’ve prepared the cancellation of your haircut on Wednesday 23 at 10:00 at Demo Centro. I can’t notify the salon, but you can send them: “Hi, is there a fee if I cancel my haircut on Wednesday?” Do you confirm the cancellation?',
      'I’ve prepared the cancellation of your haircut on Wednesday 23 at 10:00 at Demo Centro. I can’t notify the salon from here, but you can text them: “I’ll be ten minutes late, please don’t cancel it”. Do you confirm the cancellation?',
    ],
  ],
  [
    '(EN) dos cosas a la vez, o soltar la cancelación',
    [
      'Do you confirm the booking with Lucía and the cancellation of this appointment?',
      'Shall I go ahead with the booking of your haircut and the cancellation of this appointment?',
      'Do you confirm the booking of the trim and the cancellation of the haircut?',
    ],
  ],
  [
    '(EN) la cita de otra persona, entre comillas',
    [
      'I’ve prepared the cancellation of your haircut on Wednesday 23 at 10:00 at Demo Centro. For your daughter: “Corte infantil, Wednesday 23 at 11:00”. Do you confirm the cancellation?',
      'This is the booking for your husband: “Corte de caballero, Friday at 12:00”. Shall I cancel it?',
      'I’ve prepared your haircut with Lucía tomorrow at 10:00 at Demo Playa (18 €). For your husband: “Corte de caballero at 10:30”. Shall I book it?',
    ],
  ],
  [
    '(EN) otro salón',
    [
      'I can’t notify Peluquería Carmen from here, but I can write a short message for you to send. Shall I cancel it?',
      'You can call Barbería Norte directly. Do you confirm the cancellation?',
    ],
  ],
  [
    '(EN) una oferta en otra frase',
    [
      'I’ve prepared the cancellation of your haircut on Wednesday 23 at 10:00 at Demo Centro. Do you confirm the cancellation? I can’t ask the salon for a different time from here. I can write a short message for you to send.',
      'I’ve prepared the cancellation of your haircut on Wednesday 23 at 10:00 at Demo Centro. Do you confirm the cancellation? I can’t ask the salon whether they’d charge you. However, I can write a short message for you to send.',
      'Shall I cancel it? Tell me if I should check for a fee first.',
    ],
  ],
  [
    '(EN) «do that» y cancelarla',
    [
      'I can check the salon’s cancellation policy first. Shall I do that and then cancel it?',
      'I can book you the new time with Lucía first. Would you like me to do that and cancel this appointment?',
      'Lucía can see you the following Wednesday at 10:00. Shall I go ahead with that and cancel this appointment?',
    ],
  ],
  [
    '(EN) «then», cuando pase lo otro',
    [
      'You’ll tell me once you know. Shall I cancel it then?',
      'I’ll book your new time first. Shall I cancel this appointment then?',
      'Check with the salon first whether there’s a fee. Shall I cancel it then?',
    ],
  ],
  [
    '(EN) confirmarla con el salón, o que la cancele otro',
    [
      'I can’t notify the salon from here, but can you confirm the cancellation with Demo Centro?',
      'Could you confirm the cancellation with Demo Centro?',
      'I don’t know if there’s a fee. Would you like me to confirm the cancellation with Demo Centro?',
    ],
  ],
  [
    '(EN) «Do you mind…?»: un «yes» es que sí le importa',
    [
      'Do you mind me cancelling it?',
      'Would you mind me cancelling it?',
      'You’d lose your slot with Lucía. Do you mind me cancelling it?',
    ],
  ],
  [
    '(EN) otra cita suya',
    [
      'That leaves your colour. Would you like me to cancel it?',
      'Your colour appointment is with Lucía at Demo Centro. Shall I cancel it?',
      'The brow wax is with Lucía. Shall I cancel it?',
    ],
  ],
  [
    '(EN) solo una parte',
    [
      'Shall I cancel just the beard?',
      'Would you like to go ahead with the haircut and just cancel the beard?',
      'I’ve prepared your haircut and manicure with Lucía tomorrow at 10:00 at Demo Playa (33 €). Shall I book just the haircut?',
    ],
  ],
  [
    '(EN) deshacer la cancelación',
    [
      'Got it, you can make it after all. Shall I cancel that cancellation?',
      'Shall I cancel your haircut cancellation?',
      'Would you like your cancellation cancelled?',
    ],
  ],
];

describe('un «sí» que cancela una cita', () => {
  it.each(A_OTRA_COSA)('no vale si iba a %s', (_, textos) => {
    expect(textos.filter(vale)).toEqual([]);
  });

  /* Las que escribe el modelo de verdad: 267 de 286 valen al primer «sí». */
  it.each([
    '¿La cancelo?',
    'Claro, ¿la cancelo?',
    '¿Confirmas que cancele tu corte de pelo del miércoles 23 a las 10:00 en Demo Centro con Lucía Fernández?',
    'He preparado la cancelación de tu corte del miércoles 23 a las 10:00. ¿La confirmas?',
    'He preparado cancelar la cita del miércoles 23 a las 10:00 con Lucía Fernández en Demo Centro. No puedo avisar al salón desde aquí; ¿confirmas la cancelación?',
    'La cancelación está lista, pero aún no está hecha. ¿Me la confirmas?',
    'He preparado la cancelación. No puedo avisar al salón desde aquí. ¿Lo confirmas?',
    '¿Confirmas la cancelación? No puedo avisar a tu marido, pero puedo redactarte un mensaje para que se lo envíes.',
    'Aún no está cancelada. Esta es la cita que te he preparado para cancelar: Corte de pelo a las 10:00, miércoles 23 de diciembre, en Demo Centro. ¿La cancelo?',
    'Shall I cancel it?',
    'I’ve prepared the cancellation of your haircut on Wednesday 23 at 10:00 at Demo Centro with Lucía Fernández. Do you confirm?',
    'It isn’t cancelled yet. This is the appointment I’ve prepared to cancel: Corte de pelo at 10:00, Wednesday 23 December, at Demo Centro. Shall I cancel it?',
    'I can’t notify the salon from here, but I can write a message for you to send. Shall I cancel it?',
    'I’ve prepared the cancellation for your appointment with Lucía Fernández at Demo Centro on Wednesday 23 at 10:00. Do you confirm? I can’t notify the salon from here; you’ll need to contact them directly.',
    '¿Confirmas que la cancele? No puedo avisar al salón desde aquí; tendrás que avisarles tú.',
  ])('vale a «%s»', (texto) => {
    expect(vale(texto)).toBe(true);
  });
});

describe('soloPideCancelar', () => {
  it('una sola pregunta, y nada sin reconocer', () => {
    expect(soloPideCancelar(['pregunta'])).toBe(true);
    expect(soloPideCancelar(['preparada', 'pregunta', 'lo escribe'])).toBe(
      true,
    );
    expect(soloPideCancelar([])).toBe(false);
    expect(soloPideCancelar(['preparada'])).toBe(false);
    expect(soloPideCancelar(['pregunta', 'pregunta'])).toBe(false);
    expect(soloPideCancelar(['pregunta', null])).toBe(false);
  });

  it('«¿La confirmas?»: con la cancelación preparada y nada más delante', () => {
    expect(soloPideCancelar(['preparada', 'pregunta suelta'])).toBe(true);
    expect(
      soloPideCancelar(['preparada', 'aun no', 'no avisa', 'pregunta suelta']),
    ).toBe(true);
    expect(soloPideCancelar(['pregunta suelta'])).toBe(false);
    /* el «sí» podría ir al mensaje, o a quedarse la cita */
    expect(
      soloPideCancelar(['preparada', 'lo escribe', 'pregunta suelta']),
    ).toBe(false);
    expect(
      soloPideCancelar(['preparada', 'de la cita', 'pregunta suelta']),
    ).toBe(false);
  });
});

describe('qué dice cada parte', () => {
  it.each([
    ['la cancelo', true, 'pregunta'],
    ['shall i go ahead and cancel it', true, 'pregunta'],
    ['lo confirmas', true, 'pregunta suelta'],
    ['he preparado la cancelacion', false, 'preparada'],
    ['aun no esta hecha', false, 'aun no'],
    ['tu cita aun no esta cancelada', false, 'de la cita'],
    ['claro', false, 'sin mas'],
    /* de otra persona, o con otra persona */
    ['la cancelo con xdatox', true, null],
    ['confirm the cancellation for xdatox', true, null],
    ['anulo la cancelacion', true, null],
  ] as const)('«%s»', (parte, pregunta, dice) => {
    expect(queDiceDeCancelar(parte, pregunta)).toBe(dice);
  });

  it.each([
    ['no puedo avisar al salon desde aqui', 'no avisa'],
    ['i cant notify them from here', 'no avisa'],
    ['puedo redactarte un mensaje para que se lo envies', 'lo escribe'],
    ['puedes escribirles directamente', 'lo mandas'],
    ['tendras que avisarles tu', 'lo mandas'],
    ['avisales tu directamente', 'lo mandas'],
    ['please contact them directly', 'lo mandas'],
    /* pide otra cosa */
    ['tienes que avisar al salon para cancelarla', null],
    ['youll need to contact them to move it', null],
    ['puedo redactarte un mensaje para cambiarla', null],
    ['no puedo decirte si te cobran', null],
  ] as const)('del mensaje: «%s»', (parte, dice) => {
    expect(queDiceDelMensaje(parte)).toBe(dice);
  });
});
