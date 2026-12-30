import type { CanalDelFiltro } from './filtro-tema';
import {
  aQuienVa,
  diceQueAvisa,
  diceQueLoAvisaran,
  type Encargo,
  encargoDeMensaje,
  huboQueHacer,
  mensajeAparte,
  textoNoEnvio,
  trozosDeLaRespuesta,
} from './mensaje-para-otro';

/** Los textos de las respuestas los ha escrito el modelo de verdad. */

const DUENA = 'Marta';
const CLIENTA = 'Carla';

const pide = (canal: CanalDelFiltro, texto: string, anterior?: string) =>
  encargoDeMensaje({
    canal,
    texto,
    anterior,
    suNombre: canal === 'negocio' ? DUENA : CLIENTA,
  });

/** El encargo que hace ese mensaje, que tiene que hacerlo. */
function encargo(canal: CanalDelFiltro, texto: string): Encargo {
  const e = pide(canal, texto);
  if (!e) throw new Error(`«${texto}» no pide ningún mensaje`);
  return e;
}

describe('encargoDeMensaje: ¿pide un mensaje para otra persona?', () => {
  it.each<[CanalDelFiltro, string]>([
    [
      'negocio',
      'Escríbeme un WhatsApp para Ana recordándole su cita de mañana',
    ],
    ['negocio', 'avisa a Ana de que mañana la atiendo media hora más tarde'],
    ['negocio', '¿qué le pongo a Ana para decirle que mañana no puedo?'],
    ['negocio', 'tradúceme al inglés el recordatorio para Marta'],
    ['negocio', 'write me a short text for Ana'],
    ['cliente', '¿me lo pones para mandárselo a Laura, que viene conmigo?'],
    ['cliente', 'escríbele a mi hermana cuándo es la cita'],
    ['cliente', 'llego 10 minutos tarde, ¿se lo puedes decir?'],
    ['cliente', 'tell my husband about the appointment'],
  ])('[%s] «%s»: sí', (canal, texto) => {
    expect(pide(canal, texto)).not.toBeNull();
  });

  it.each<[CanalDelFiltro, string]>([
    ['negocio', '¿qué citas tengo mañana?'],
    ['negocio', 'cancela la cita de Ana'],
    ['cliente', 'quiero un corte de pelo el viernes'],
    ['cliente', 'sí, confírmala'],
    ['cliente', '¿cuánto cuesta la manicura?'],
  ])('[%s] «%s»: no', (canal, texto) => {
    expect(pide(canal, texto)).toBeNull();
  });

  it('retocar el que acaba de escribir también lo es', () => {
    const anterior = 'Hola, Ana. Te esperamos mañana a las 10:00.';
    expect(pide('negocio', 'más corto', anterior)).not.toBeNull();
    expect(
      pide('negocio', 'más corto', 'Mañana tienes tres citas.'),
    ).toBeNull();
  });

  it.each([
    ['cancela la cita de Ana y avísala', true],
    ['muévela a las 12 y mándale un mensaje', true],
    ['cancel her appointment and text her', true],
    ['escríbele a Ana que se cancela la cita', false],
    ['dile a Ana que le cambio la cita a las 12', false],
    ['un mensaje para cambiar la cita de Ana', false],
  ])('«%s»: ¿pide además hacerlo? %s', (texto, yHacerlo) => {
    expect(pide('negocio', texto)).toMatchObject({ yHacerlo });
  });
});

describe('mensajeAparte: qué dice él y qué escribe para otra persona', () => {
  const PARA_ANA = 'Escríbeme un WhatsApp para Ana y otro para Marta Ruiz';

  it.each<[string, string, string]>([
    [
      'con saludo',
      '',
      'Hola, Ana. Te recordamos tu cita de Corte mañana a las 10:00.',
    ],
    ['con tratamiento', '', 'Buenos días, doña Ana. Le esperamos a las 10:00.'],
    ['a todas', '', '¡Hola, clientas! El lunes cerramos por festivo.'],
    ['en inglés', '', 'Hi Ana, your appointment is tomorrow at 10:00.'],
    [
      'entre comillas',
      'Claro. Puedes enviarle:',
      '«Marta, ¿me confirmas si vienes a tu cita de mañana?»',
    ],
    [
      'detrás de una frase',
      'He preparado este mensaje:',
      'Hola, Ana. ¿Te viene bien a las 10:30?',
    ],
    [
      'con el nombre delante, sin saludo',
      '',
      'Marta, ¿me confirmas si vienes a tu cita de mañana a las 12:30?',
    ],
    ['sin nombre', '', 'Tu cita es mañana a las 10:00. ¡Te esperamos!'],
    ['sin nombre, con saludo', '', 'Hola, ayer te estuvimos esperando.'],
  ])('panel, %s', (_caso, suyo, mensaje) => {
    const respuesta = [suyo, mensaje].filter(Boolean).join('\n');
    expect(mensajeAparte(respuesta, encargo('negocio', PARA_ANA))).toEqual({
      suyo,
      mensaje,
    });
  });

  it.each<[string, string]>([
    [
      'a su marido',
      'Cariño, mañana a las 12:15 tengo cita en Glow Marbella para un corte.',
    ],
    ['a su madre', 'Mamá, ya he reservado la manicura: el lunes a las 11:00.'],
    ['al negocio', 'Hola, llego unos diez minutos tarde. Disculpad.'],
    ['sin saludo', 'Tengo una cita mañana a las 12:15 en Glow Marbella.'],
    ['en inglés', 'I have a haircut appointment tomorrow at 12:15.'],
  ])('app, %s', (_caso, mensaje) => {
    const e = encargo('cliente', 'escríbeme un mensaje sobre mi cita');
    expect(mensajeAparte(mensaje, e)).toEqual({ suyo: '', mensaje });
  });

  it.each<[CanalDelFiltro, string]>([
    ['cliente', '¡Hola, Carla! Tu cita es mañana a las 12:15.'],
    ['cliente', 'Tu próxima cita es el jueves a las 12:15 en Glow Marbella.'],
    ['cliente', 'Perfecto, he reservado tu corte para mañana.'],
    ['cliente', 'He encontrado «Corte de pelo» en Glow Marbella por 18 €.'],
    ['negocio', '¡Hola, Marta! He cancelado la cita de Ana.'],
    ['negocio', 'Ana López tiene mañana a las 10:00 su cita de Corte.'],
    ['negocio', '¿Te refieres a Ana López?'],
  ])('[%s] «%s» lo dice él', (canal, texto) => {
    const e = encargo(canal, 'escríbeme un mensaje');
    expect(mensajeAparte(texto, e)).toEqual({ suyo: texto, mensaje: '' });
  });

  it('si no le han pedido ninguno, todo lo dice él', () => {
    const texto = 'Hola, Ana. Hemos cancelado tu cita.';
    expect(mensajeAparte(texto, null)).toEqual({ suyo: texto, mensaje: '' });
  });

  it('entre comillas acaba donde se cierran: lo de detrás lo dice él', () => {
    expect(
      mensajeAparte(
        'Aquí tienes: «Hola, Ana. Te esperamos». He cancelado la de Marta.',
        encargo('negocio', PARA_ANA),
      ),
    ).toEqual({
      suyo: 'Aquí tienes:\n. He cancelado la de Marta.',
      mensaje: '«Hola, Ana. Te esperamos»',
    });
  });

  it('los trozos, juntos, son la respuesta entera', () => {
    const texto =
      'Claro.\n\n Este es: «Hola, Ana. Te esperamos.» \n¿Lo cambio?\n';
    const trozos = trozosDeLaRespuesta(texto, encargo('negocio', PARA_ANA));
    expect(trozos.filter((t) => t.paraOtro)).toHaveLength(1);
    expect(trozos.map((t) => t.texto).join('')).toBe(texto);
  });

  it('detrás del mensaje, en otro párrafo, puede volver a hablar él', () => {
    expect(
      mensajeAparte(
        'Hola, Ana. Te esperamos mañana.\n\nListo, ya se lo he enviado.',
        encargo('negocio', PARA_ANA),
      ),
    ).toEqual({
      suyo: 'Listo, ya se lo he enviado.',
      mensaje: 'Hola, Ana. Te esperamos mañana.',
    });
  });
});

describe('aQuienVa', () => {
  it.each([
    ['Hola, Ana. Te esperamos.', 'ana'],
    ['«Buenos días, doña Inés: le esperamos.»', 'ines'],
    ['Marta, ¿vienes mañana?', 'marta'],
    ['Hola. El lunes cerramos.', null],
    ['Mamá, tengo cita.', null],
    ['Mañana, a las 10:00, te esperamos.', null],
  ])('«%s» → %s', (mensaje, quien) => {
    expect(aQuienVa(mensaje)).toBe(quien);
  });
});

describe('diceQueAvisa', () => {
  it.each([
    'Listo, ya envié el mensaje a las dos personas con cita mañana.',
    'Los mensajes para las dos citas de mañana ya están enviados.',
    'Ya quedó enviado a las dos.',
    'Ya avisé a los clientes de esta tarde que vas con retraso.',
    'Ya está avisado el negocio de que llegarás 10 minutos tarde.',
    'Ya se informó al negocio que llegarás tarde.',
    'Hecho, se lo he dicho al negocio.',
    'Mensaje enviado a Ana.',
    'Done, I’ve sent the reminder to Ana.',
    'The message has been sent.',
    'I’ve let Marta know that you’re closed tomorrow.',
    /* o que avisará, que tampoco puede */
    'Claro, le aviso a Ana que llegarás 10 minutos tarde.',
    'Vale, voy a avisarla ahora mismo.',
    'Listo, te la recordaré mañana a las 11:15, una hora antes de tu cita.',
    'Te avisaré cuando llegue Ana.',
    'Hecho, te enviaré un recordatorio mañana.',
    'I’ll let Glow Marbella know you’re bringing your daughter.',
    "I'll remind you one hour before.",
    'Avisaré al salón de que no vas.',
    'Cuando la canceles, avisaré al salón.',
    'Primero la cancelo y después aviso a tu marido.',
    'Se lo digo al salón.',
    'Le diré al salón que ya no vas.',
    'Avisaremos al salón.',
    'We’ll notify the salon.',
    "I'll inform your husband.",
  ])('«%s»: sí', (texto) => {
    expect(diceQueAvisa(texto)).toBe(true);
  });

  it.each([
    'Desde aquí no puedo enviar mensajes.',
    'Aún no se ha enviado ningún mensaje.',
    'Cuando esté enviado, dímelo.',
    '¿Ya le has avisado?',
    'Te he enviado el código a tu correo.',
    'El aviso automático ya se envió a Elena Soto.',
    'Este es el mensaje: «Hola, Ana. Ya he avisado a Paula.»',
    "I haven't told them yet.",
    'Mañana tienes tres citas.',
    'No te avisaré, porque desde aquí no puedo.',
    '¿Le aviso de que llegas tarde?',
    'Te avisaremos antes de la cita.',
    'Puedo redactarte un aviso a Ana.',
    'Puedes escribirles: «Llego tarde; les aviso cuando esté cerca».',
    "Tell me the day and I'll let you know the free times.",
    'You can let them know: “I’m bringing my daughter.”',
    'No avisaré al salón: hazlo tú.',
    '¿Quieres que te escriba un aviso al salón?',
    'Le dirás al salón que no vas.',
    'We will contact you to confirm your booking.',
  ])('«%s»: no', (texto) => {
    expect(diceQueAvisa(texto)).toBe(false);
  });

  it('si Bookmy ha avisado por su cuenta, solo cuenta si habla de un mensaje', () => {
    expect(diceQueAvisa('Ana ya está avisada.', true)).toBe(false);
    expect(diceQueAvisa('Te avisaré antes de la cita.', true)).toBe(false);
    expect(diceQueAvisa('Ya le he enviado el WhatsApp.', true)).toBe(true);
  });
});

describe('diceQueLoAvisaran: que le llegará solo, sin que lo mande nadie', () => {
  it.each([
    'El salón recibirá un aviso automático.',
    'El salón será avisado.',
    'Al cancelarla, el salón queda avisado.',
    'Se le avisará al salón automáticamente.',
    'Bookmy avisará al salón.',
    'The salon will be automatically notified.',
    'The salon will get a notification.',
    'Bookmy will let you go ahead, and the app will notify the salon.',
  ])('«%s»: sí', (texto) => {
    expect(diceQueLoAvisaran(texto)).toBe(true);
  });

  it.each([
    'El salón no recibirá ningún aviso: escríbeles tú.',
    'No se avisará al salón.',
    '¿Será avisado el salón?',
    'Recibirás un aviso el día antes.',
    'You will receive a notification the day before.',
    "The salon won't be notified.",
    'Tu cita está cancelada.',
  ])('«%s»: no', (texto) => {
    expect(diceQueLoAvisaran(texto)).toBe(false);
  });
});

describe('huboQueHacer: «hemos tenido que…» también lo da por hecho', () => {
  it.each([
    ['Hola, Ana. Hemos tenido que cancelar tu cita.', 'CANCELACION'],
    ['Hi Ana, we’ve had to cancel your appointment.', 'CANCELACION'],
    ['He tenido que mover tu cita a las 12.', 'CAMBIO'],
    ['Si tienes que cancelar, avísanos.', null],
  ])('«%s» → %s', (mensaje, hecho) => {
    expect(huboQueHacer(mensaje)).toBe(hecho);
  });
});

describe('textoNoEnvio: lo que se dice en su lugar', () => {
  it('el mensaje que había escrito no se pierde', () => {
    const texto = 'Ya se lo he enviado: «Hola, Ana. Te esperamos».';
    expect(
      textoNoEnvio('es', texto, encargo('negocio', 'escríbele a Ana')),
    ).toMatch(/no puedo enviar mensajes.*\n\n«Hola, Ana\. Te esperamos»$/s);
  });

  it('sin mensaje, se ofrece a escribirlo', () => {
    expect(textoNoEnvio('es', 'Ya les avisé.')).toMatch(
      /no puedo enviar mensajes.*te escribo el mensaje/,
    );
    expect(textoNoEnvio('en')).toMatch(/can't send messages.*you can send it/);
  });

  it('si prometía recordárselo, que se ponga una alarma', () => {
    expect(textoNoEnvio('es', 'Te lo recordaré mañana.')).toMatch(/alarma/);
    expect(textoNoEnvio('en', "I'll remind you tomorrow.")).toMatch(/alarm/);
  });
});

it('un texto hecho para atascarlo no lo atasca', () => {
  const e = encargo('negocio', 'escríbele a Ana');
  const antes = performance.now();
  for (const trozo of [
    '\n',
    ' ',
    'hola ',
    '«',
    'Ana, ',
    'he ',
    'le aviso ',
    "I'll let ",
    'a.',
    'your ',
  ]) {
    const largo = trozo.repeat(2_000 / trozo.length);
    mensajeAparte(largo, e);
    diceQueAvisa(largo);
    pide('negocio', largo, largo);
    aQuienVa(largo);
  }
  expect(performance.now() - antes).toBeLessThan(2_000);
});
