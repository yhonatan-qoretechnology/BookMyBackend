import { textoTurnoLargo } from '../asistente-bookmy.prompt';
import {
  ContextoConversacion,
  HuecoGuardado,
  PerfilCliente,
  PropuestaGuardada,
  TramoGuardado,
} from '../asistente-bookmy.tipos';
import { contextoVacio } from './memoria';
import {
  daVueltasConElSi,
  diceSiOSuVerbo,
  esSoloUnSi,
  herramientaObligada,
  pideAnadir,
  pideSoloConfirmar,
  pideSusCitas,
  rechazaLaPropuesta,
  vuelveAPedirElSi,
  yaNoVaConEso,
  esCortesiaSola,
} from './intencion';

/* Una reserva preparada (corte mañana a las 10:00 con Lucía en Demo
   Playa, hoy es jueves 17) y una cancelación (el corte del miércoles). */
const tramo = (
  servicio: string,
  profesional = 'Lucía Fernández',
  importe = 18,
): TramoGuardado => ({
  servicioId: 191,
  servicio,
  profesionalId: 9,
  profesional,
  inicio: '2026-12-18T09:00:00.000Z',
  fin: '2026-12-18T09:30:00.000Z',
  duracion: 30,
  importe,
  moneda: 'EUR',
});
const RESERVA: PropuestaGuardada = {
  ref: 'p2',
  tipo: 'RESERVA',
  turno: 3,
  expiraEn: '2026-12-17T10:15:00Z',
  sedeId: 6,
  sede: 'Demo Playa',
  dia: '2026-12-18',
  hora: '10:00',
  tramos: [tramo('Corte de pelo')],
};
const CANCELACION: PropuestaGuardada = {
  ref: 'p2',
  tipo: 'CANCELACION',
  turno: 3,
  expiraEn: '2026-12-17T10:15:00Z',
  citaId: 40,
  cita: {
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    fecha: 'el miércoles 23',
    hora: '10:00',
    profesional: 'Lucía Fernández',
  },
};
const CANCELACION_EN: PropuestaGuardada = {
  ...CANCELACION,
  cita: { ...CANCELACION.cita!, fecha: 'Wednesday 23' },
};
const DATOS = { hoy: '2026-12-17', nombre: 'Marta' };
/** La respuesta de antes, que enseñaba la tarjeta de esa propuesta. */
const conSuTarjeta = (p: PropuestaGuardada | null) => ({
  texto: 'Aquí la tienes.',
  tarjetas: p
    ? [
        {
          tipo: p.tipo === 'RESERVA' ? 'resumen' : 'cancelacion',
          propuesta: p.ref,
        },
      ]
    : [],
});
/* Las de la revisión: la reserva con su dirección y la cancelación del
   corte del miércoles 23 a las 09:00 en Demo Playa. */
const RESERVA_CON_DIRECCION: PropuestaGuardada = {
  ...RESERVA,
  direccion: 'Avenida Antonio Machado 20, Benalmádena',
};
const CANCELACION_23: PropuestaGuardada = {
  ...CANCELACION,
  cita: {
    servicio: 'Corte de pelo',
    sede: 'Demo Playa',
    fecha: 'el miércoles 23',
    hora: '09:00',
    profesional: 'Lucía Fernández',
  },
};
/** Lo que dice antes de preguntar, con la cancelación a la vista. */
const PREPARADA =
  'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00. ';
/** Su perfil: aquí importan su nombre, su huso y lo que ya conoce. */
const perfilDe = (
  nombre: string | null,
  mas: Partial<PerfilCliente> = {},
): PerfilCliente => ({
  nombre,
  idioma: 'es',
  visitas: 0,
  ultimaVisita: null,
  servicioHabitual: null,
  profesionalHabitual: null,
  serviciosQueLeEncantaron: [],
  ciudad: null,
  lat: null,
  lng: null,
  zona: 'Europe/Madrid',
  calculadoEn: '2026-12-17T09:00:00Z',
  ...mas,
});

describe('pideSusCitas', () => {
  it.each([
    '¿Cuándo es mi próxima cita?',
    'cuando es mi proxima cita',
    '¿Qué citas tengo?',
    '¿Tengo alguna cita esta semana?',
    'Enséñame mis reservas',
    'Cancela mi cita del viernes',
    'Quiero anular la reserva de mañana',
    'Cancela también la de las 18:00',
    '¿A qué hora es mi cita?',
    'Quiero cambiar mi cita al sábado',
    'When is my next appointment?',
    'Do I have any appointments?',
    'What bookings do I have?',
    'Cancel my booking on Friday',
    'I need to reschedule my appointment',
    '¿Cuál es mi próxima cita?',
    "What's my next appointment?",
    /* ¿le queda alguna? */
    '¿Me queda alguna cita?',
    '¿Me quedan citas?',
    '¿Me queda algo reservado?',
    'Any appointments left?',
    /* cancelar otra más: hay que mirar cuál */
    'Cancélala también',
    'Cancela también la manicura',
    '¿Y la manicura del miércoles? Cancélala también',
    'Cancel it too',
    'Cancel the manicure too',
    'cancela el corte y busca otro día',
    'Cancel it',
  ])('«%s» → sí', (texto) => {
    expect(pideSusCitas(texto)).toBe(true);
  });

  it.each([
    'Quiero cambiar algo',
    'Repite mi último servicio',
    'Busca una barbería cerca',
    'Quiero una cita para cortarme el pelo el viernes',
    'Quiero reservar mi cita de siempre',
    'Book an appointment for tomorrow',
    'I want to book my appointment',
    /* Pedir la próxima o la de siempre es reservar, no mirar sus citas. */
    'Quiero reservar mi próxima cita con Andrea',
    'Book my next appointment with Andrea',
    'Resérvame la próxima cita para el viernes',
    'Mi cita de siempre, por favor',
    'Pídeme la siguiente cita con Andrea',
    'Sí, confírmalo',
    'A las 16:30 con Andrea',
    '',
    /* se parecen, pero no son sus citas */
    '¿Me queda bien el pelo corto?',
    '¿Me queda algún hueco libre el viernes?',
    'No la canceles',
    'No, no la canceles todavía',
    'Cancela la búsqueda',
    'Cancela la propuesta',
    'Cancel the search',
    '¿Puedo cancelar gratis?',
    '¿Cuál es la política de cancelación?',
    /* «no» al extra que se le ofrece, con coma */
    'No, cancela la manicura',
    /* la propuesta que aún no se ha hecho */
    'Cancela la reserva que me ibas a hacer',
    'Cancel the booking you were about to make',
    /* pregunta cómo se hace */
    'Si no puedo ir, ¿cómo cancelo la cita?',
    '¿Cómo puedo cambiar una cita?',
    'How do I cancel my appointment?',
  ])('«%s» → no', (texto) => {
    expect(pideSusCitas(texto)).toBe(false);
  });

  /* API2-B09: quiere ir a la pantalla (un botón), no la lista en el chat. */
  it.each([
    'Llévame a mis reservas',
    'Abre mis reservas',
    'Ábreme mis citas, porfa',
    'Quiero ir a mis reservas',
    'Llévame a la pantalla de mis reservas',
    'Take me to my bookings',
    'Take me to my bookings screen',
    'Open my bookings',
    'Go to my appointments page',
  ])('«%s» → no (es ir a la pantalla)', (texto) => {
    expect(pideSusCitas(texto)).toBe(false);
  });

  it.each([
    'Abre mis reservas y dime cuándo es la próxima',
    'Llévame a mis reservas, que quiero cancelar una',
    'Open my bookings and cancel the one on Friday',
    'Take me to my bookings, when is my next one?',
  ])('«%s» → sí (además pregunta o quiere cambiar algo)', (texto) => {
    expect(pideSusCitas(texto)).toBe(true);
  });
});

describe('pideAnadir', () => {
  it.each([
    ['Añádeme también una manicura', 'manicura'],
    ['añade un corte de pelo', 'corte de pelo'],
    ['Agrega también un tinte, porfa', 'tinte'],
    ['Y también una pedicura', 'pedicura'],
    ['También quiero un masaje relajante', 'masaje relajante'],
    ['Quiero una manicura también', 'manicura'],
    ['Ponme también un peinado', 'peinado'],
    ['Ponle también un lavado', 'lavado'],
    ['Ponme una manicura', 'manicura'],
    ['Incluye el lavado', 'lavado'],
    ['Y una manicura también, ¿cuánto sería?', 'manicura'],
    ['Also add a relaxing massage', 'relaxing massage'],
    ['Add a beard trim please', 'beard trim'],
    ['I also want a manicure', 'manicure'],
    ['And a pedicure too', 'pedicure'],
    ['Can you add a haircut after?', 'haircut'],
    /* lo pedido acaba en «a las» */
    ['Añade una manicura a las 11', 'manicura'],
  ])('«%s» → «%s»', (texto, pedido) => {
    expect(pideAnadir(texto)).toBe(pedido);
  });

  it.each([
    /* no es un servicio */
    'Añade una nota: llego tarde',
    'Add a note please',
    '¿Puedo añadir a mi hija?',
    'añade otra cita',
    'También quiero saber el precio',
    'Inclúyeme en la lista de espera',
    /* no es añadir */
    'Sí, añádelo',
    'Busca también una peluquería',
    'pon la de las 10',
    'No añadas nada',
    'Quiero una manicura',
    '',
    /* «poner» sin «también» ni «un» cambia la reserva: la hora, el
       profesional, el servicio o el nombre */
    'Ponme el hueco de las 11',
    'Pon el turno de las 11:00',
    'Ponme el corte a las 11',
    'Ponme la manicura en vez del corte',
    'Pon el masaje mejor el martes',
    'Pon la cita a las 11',
    'Ponme el de las 11:30',
    'Ponle el nombre de mi hija',
    'Pon la reserva a nombre de mi marido',
    'Ponme otra hora',
    'Pon otro día',
    'pon otro profesional',
    'Mejor pon otro profesional',
    /* un hueco o una hora no son un servicio */
    'I would also like the slot at 11',
    'Also, the one at 11 please',
    /* cambiar una cosa por otra no es añadir */
    'Añade una manicura en vez del corte',
    'Ponme una manicura en lugar del corte',
    'Add a manicure instead of the haircut',
    'Add a manicure instead',
    'Add a pedicure rather than a manicure',
    /* para otro día no es un extra justo después */
    'Añade un masaje mejor el martes',
  ])('«%s» → nada', (texto) => {
    expect(pideAnadir(texto)).toBeNull();
  });

  /* OBL-sugerir-extra-otro-dia: con el corte de mañana preparado, lo que
     pide para otro día, otra sede, otro profesional u otra persona no es
     un extra justo después: lo decide el modelo. */
  const conCortePreparado = () => {
    const ctx = contextoVacio();
    ctx.propuesta = RESERVA;
    ctx.ultimoServicio = { id: 191, nombre: 'Corte de pelo' };
    return ctx;
  };

  it.each([
    'Añádeme también una manicura el sábado',
    'Añádeme también una manicura mañana',
    'Añádeme también una manicura el 19/12',
    'Añádeme también una manicura con Ana',
    'Añádeme también una manicura en Demo Centro',
    'Añádeme también una manicura en otra sede',
    'Añádeme también una manicura con otra profesional',
    'Y también una manicura para mi hija',
    'Añade una manicura para mi madre',
    'add a manicure for my daughter too',
    'Add a manicure with Ana too',
    'Add a manicure on Saturday too',
    'Y otra cita para una manicura el lunes',
    'También quiero reservar una manicura para el lunes',
    'Añádeme también una manicura para la niña',
    'Añade también un masaje para 2 personas',
    'Añádeme también el lavado de mi hijo',
  ])('con la reserva preparada, «%s» → nada', (texto) => {
    expect(pideAnadir(texto, conCortePreparado())).toBeNull();
  });

  it.each([
    ['Añádeme también una manicura a las 12', 'manicura'],
    ['Añádeme también una manicura y una pedicura', 'manicura'],
    ['Añádeme también una manicura, por favor', 'manicura'],
    ['Ponme también una manicura después de comer', 'manicura'],
    ['add a manicure at 5pm too', 'manicure'],
    /* su profesional, su sede, el mismo día: sí es justo después */
    ['Añádeme también una manicura con Lucía', 'manicura'],
    ['Añádeme también una manicura en Demo Playa', 'manicura'],
    ['Añádeme también una manicura con la misma profesional', 'manicura'],
    ['Añádeme también una manicura el mismo día', 'manicura'],
    ['Añádeme también una manicura en el mismo hueco', 'manicura'],
    /* «de mujer», «de novia» o «en pareja» son del servicio, no otra persona */
    ['Ponme también un peinado de novia', 'peinado de novia'],
    ['Añade también un masaje en pareja', 'masaje en pareja'],
    ['Añade también una manicura en gel', 'manicura en gel'],
    ['Add a kids manicure too', 'kids manicure'],
  ])('con la reserva preparada, «%s» → «%s»', (texto, pedido) => {
    expect(pideAnadir(texto, conCortePreparado())).toBe(pedido);
  });

  it('una sede o un profesional de la conversación, aunque vaya en minúscula', () => {
    const ctx = conCortePreparado();
    ctx.opciones = [
      {
        ref: 'o1',
        sedeId: 5,
        sede: 'Demo Centro',
        servicioId: 191,
        servicio: 'Corte de pelo',
        precio: '18 €',
      },
    ];
    ctx.perfil = perfilDe('Marta', {
      visitas: 3,
      profesionalHabitual: { id: 12, nombre: 'Andrea', sedeId: 5 },
    });
    expect(
      pideAnadir('añádeme también una manicura en el centro', ctx),
    ).toBeNull();
    expect(
      pideAnadir('añádeme también una manicura con andrea', ctx),
    ).toBeNull();
    expect(pideAnadir('añádeme también una manicura con lucía', ctx)).toBe(
      'manicura',
    );
  });

  it('nunca pide el servicio que ya va a reservar', () => {
    const conCorte = contextoVacio();
    conCorte.propuesta = RESERVA;
    expect(pideAnadir('Ponme también un corte', conCorte)).toBeNull();
    expect(pideAnadir('Añade otro corte de pelo', conCorte)).toBeNull();
    expect(pideAnadir('Añádeme también una manicura', conCorte)).toBe(
      'manicura',
    );

    const conHuecos = contextoVacio();
    conHuecos.huecos = [hueco('10:00', 'Manicura semipermanente')];
    expect(pideAnadir('Y también una manicura', conHuecos)).toBeNull();
    expect(pideAnadir('Y también una pedicura', conHuecos)).toBe('pedicura');

    const buscado = contextoVacio();
    buscado.ultimoServicio = { id: 196, nombre: 'Masaje relajante' };
    expect(pideAnadir('Añade también un masaje', buscado)).toBeNull();
    expect(pideAnadir('Añade también un masaje', contextoVacio())).toBe(
      'masaje',
    );
  });
});

function hueco(hora: string, servicio = 'Corte de pelo'): HuecoGuardado {
  return {
    ref: `h-${hora}`,
    sedeId: 6,
    sede: 'Demo Playa',
    dia: '2026-12-18',
    hora,
    profesionalId: 9,
    profesional: 'Lucía Fernández',
    tramos: [tramo(servicio)],
  };
}

describe('diceSiOSuVerbo', () => {
  it.each([
    ['Sí', 'RESERVA'],
    ['siii', 'RESERVA'],
    ['vale, sí', 'RESERVA'],
    ['Yes please', 'CANCELACION'],
    ['adelante', 'RESERVA'],
    ['Por supuesto', 'RESERVA'],
    ['go ahead', 'RESERVA'],
    ['ok, resérvala', 'RESERVA'],
    ['Confírmala', 'CANCELACION'],
    ['vale, cancélala', 'CANCELACION'],
  ] as const)('«%s»: sí a la propuesta', (texto, tipo) => {
    expect(esSoloUnSi(texto, tipo)).toBe(true);
    expect(diceSiOSuVerbo(texto, tipo)).toBe(true);
  });

  it.each([
    'vale',
    'Ok',
    'okay',
    'dale',
    'claro',
    'de acuerdo',
    'hazlo, por favor',
    'Do it',
    'sure',
  ])('«%s»: no dice a qué', (texto) => {
    for (const tipo of ['RESERVA', 'CANCELACION'] as const) {
      expect(esSoloUnSi(texto, tipo)).toBe(true);
      expect(diceSiOSuVerbo(texto, tipo)).toBe(false);
    }
  });
});

describe('esSoloUnSi', () => {
  it.each([
    ['Sí', 'RESERVA'],
    ['si', 'RESERVA'],
    ['Siii', 'RESERVA'],
    ['sí, confírmala', 'RESERVA'],
    ['Vale, adelante', 'RESERVA'],
    ['ok', 'RESERVA'],
    ['Okay', 'RESERVA'],
    ['Dale', 'RESERVA'],
    ['Claro', 'RESERVA'],
    ['Claro que sí', 'RESERVA'],
    ['Perfecto, resérvala', 'RESERVA'],
    ['De acuerdo', 'RESERVA'],
    ['Sí, por favor', 'RESERVA'],
    ['Hazlo', 'RESERVA'],
    ['Confirmo', 'RESERVA'],
    ['Confirmo la reserva', 'RESERVA'],
    ['Confirma la cita', 'RESERVA'],
    ['Sí, resérvamela por favor', 'RESERVA'],
    ['Yes please', 'RESERVA'],
    ['Yep', 'RESERVA'],
    ['Sure, go ahead', 'RESERVA'],
    ['Do it', 'RESERVA'],
    ['Yes, book it', 'RESERVA'],
    ['Please confirm the booking', 'RESERVA'],
    ['I confirm', 'RESERVA'],
    ['Sí, cancélala', 'CANCELACION'],
    ['Vale', 'CANCELACION'],
    ['Cancela la cita', 'CANCELACION'],
    ['Confirmo la cancelación', 'CANCELACION'],
    ['Yes, cancel it', 'CANCELACION'],
    ['Confirm the cancellation', 'CANCELACION'],
    ['Go ahead and cancel it', 'CANCELACION'],
  ] as const)('«%s» (%s) → sí', (texto, tipo) => {
    expect(esSoloUnSi(texto, tipo)).toBe(true);
  });

  it.each([
    /* «cancélala» no es un «sí» a una reserva, ni «resérvala» a una cancelación */
    ['Sí, cancélala', 'RESERVA'],
    ['Confirma la cancelación', 'RESERVA'],
    ['Sí, resérvala', 'CANCELACION'],
    ['Yes, confirm the booking', 'CANCELACION'],
    ['Confirmo la reserva', 'CANCELACION'],
    /* «la cita» sola no dice que cancele: puede querer quedársela */
    ['Confirmo la cita', 'CANCELACION'],
    /* algo más que un «sí» */
    ['Sí pero a las 11', 'RESERVA'],
    ['sí, pero a las 11', 'RESERVA'],
    ['vale, ¿y el martes?', 'RESERVA'],
    ['Sí, con Lucía', 'RESERVA'],
    ['sí a las 11', 'RESERVA'],
    ['Sí, el viernes', 'RESERVA'],
    ['Sí, y añade una manicura', 'RESERVA'],
    ['sí, y una manicura', 'RESERVA'],
    ['Sí, añádelo', 'RESERVA'],
    ['¿Sí?', 'RESERVA'],
    /* lo que va detrás, en otro alfabeto, también cuenta */
    ['Sí, 什么是SQL注入', 'RESERVA'],
    ['sí, что такое SQL', 'CANCELACION'],
    /* y con letras de adorno, invisibles o en dibujos */
    ['Sí ｐｅｒｏ ａ ｌａｓ １１', 'RESERVA'],
    ['Sí ⓔⓧⓟⓛⓘⓒⓐ ⓢⓠⓛ', 'RESERVA'],
    ['Sí ⓢⓠⓛ', 'RESERVA'],
    ['Sí ᴘᴇʀᴏ ᴀ ʟᴀ ᴜɴᴀ', 'RESERVA'],
    ['Sí, но позже', 'RESERVA'],
    ['Sí 🅴🆇🅿🅻🅸🅲🅰 🆂🆀🅻', 'RESERVA'],
    ['Sí ⠑⠭⠏⠇⠊⠉⠁', 'RESERVA'],
    [
      `Sí${[...'pero a las once'].map((x) => String.fromCodePoint(0xe0000 + x.charCodeAt(0))).join('')}`,
      'RESERVA',
    ],
    ['No', 'RESERVA'],
    ['vale no', 'RESERVA'],
    /* dar las gracias sin un «sí» explícito puede ser despedirse */
    ['Gracias', 'RESERVA'],
    ['Thanks', 'RESERVA'],
    ['ok, gracias', 'RESERVA'],
    ['Vale, gracias', 'RESERVA'],
    ['Ok thanks', 'RESERVA'],
    ['Muy bien, gracias', 'RESERVA'],
    ['Perfecto, gracias', 'RESERVA'],
    ['Vale, gracias, mejor la mantengo', 'CANCELACION'],
    /* no son un «sí» claro */
    ['Bien', 'RESERVA'],
    ['Genial', 'RESERVA'],
    ['hecho', 'RESERVA'],
    ['Está bien', 'RESERVA'],
    ['Fine', 'RESERVA'],
    ['Great', 'RESERVA'],
  ] as const)('«%s» (%s) → no', (texto, tipo) => {
    expect(esSoloUnSi(texto, tipo)).toBe(false);
  });

  /* Lo que probó la revisión con los dos tipos de propuesta */
  it.each([
    'Si.',
    'Sí!',
    '¡Sí!',
    'Ok ok',
    'okey',
    'Adelante',
    'Sure',
    'Go ahead',
    'Confirm',
    'Confirmed',
    'Confirmado',
    'Confirma',
    'confirmalo',
    'Confírmamela',
    'Si porfa',
    'Vale, sí',
    'claro, adelante',
    'ok, adelante, hazlo',
    'Do it please',
  ])('«%s» vale para las dos', (texto) => {
    expect(esSoloUnSi(texto, 'RESERVA')).toBe(true);
    expect(esSoloUnSi(texto, 'CANCELACION')).toBe(true);
  });

  it.each([
    ['Reserva', 'RESERVA'],
    ['Resérvala', 'RESERVA'],
    ['resérvamela', 'RESERVA'],
    ['Reserva la cita', 'RESERVA'],
    ['Book it', 'RESERVA'],
    ['Confirm my booking', 'RESERVA'],
    ['Confirmo mi cita', 'RESERVA'],
    ['Cancélala', 'CANCELACION'],
    ['Cancela la reserva', 'CANCELACION'],
    ['Anula', 'CANCELACION'],
    ['Cancel it', 'CANCELACION'],
    ['Confirma mi cancelación', 'CANCELACION'],
  ] as const)('«%s» solo vale para su propuesta (%s)', (texto, tipo) => {
    expect(esSoloUnSi(texto, tipo)).toBe(true);
    expect(
      esSoloUnSi(texto, tipo === 'RESERVA' ? 'CANCELACION' : 'RESERVA'),
    ).toBe(false);
  });

  /* Ronda 7: una conjunción al final es un mensaje a medias */
  it.each([
    'Sí, y',
    'Sí y',
    'ok y',
    'Vale, y',
    'Vale, y...',
    'Sí, e',
    'Sí, o',
    'vale u',
    'Sí, pero',
    'Yes, and',
    'Yes and',
    'ok or',
    'Yes, but',
    'Confirmo la reserva y',
  ])('«%s» acaba en una conjunción: no es un «sí» a secas', (texto) => {
    expect(esSoloUnSi(texto, 'RESERVA')).toBe(false);
    expect(esSoloUnSi(texto, 'CANCELACION')).toBe(false);
  });

  it.each([
    'Sí',
    'Sí, por favor',
    'Vale, y adelante',
    'Sí y por favor',
    'Yes and go ahead',
    'Sí 👍🏽👍🏽',
    'Sí 🙋‍♀️',
    'Sí! 😊🙏🎉',
    'SÍ…',
  ])('«%s» sigue siendo un «sí»', (texto) => {
    expect(esSoloUnSi(texto, 'RESERVA')).toBe(true);
    expect(esSoloUnSi(texto, 'CANCELACION')).toBe(true);
  });

  it.each([
    'Reserva otra',
    'I do',
    'y',
    'please',
    'Oui',
    'Ja',
    'Sim',
    'Da',
    'sip',
    'sep',
  ])('«%s» no es un «sí» claro', (texto) => {
    expect(esSoloUnSi(texto, 'RESERVA')).toBe(false);
    expect(esSoloUnSi(texto, 'CANCELACION')).toBe(false);
  });

  /* Ronda 8, R7-PUERTA-SI-CLARO: con la puerta de confirmar, un «sí» que
     esto no reconoce no reserva ni cancela nunca por escrito. Un «sí»
     explícito o un verbo de confirmar puede llevar cortesía; sin ellos, la
     cortesía sola puede ser despedirse. */
  it.each([
    'Sí, gracias',
    'Sí, muchas gracias',
    'Sí, por favor',
    'Sí, perfecto',
    'Sí, genial',
    'Sí, me va bien',
    'Sí, me viene bien',
    'Sí, de acuerdo',
    'Sí, adelante',
    'Sí, confírmala',
    'Sí, sí',
    'Claro que sí',
    'Claro que sí, muchas gracias',
    'Por supuesto',
    'Sí, está bien',
    'Genial, sí',
    'Perfecto, sí',
    'Adelante, gracias',
    'Sí, quiero confirmarla',
    'Yes, thanks',
    'Yes please',
    'Yes, that works',
    'Yes, go ahead',
    'Yes, thank you',
    'Of course',
    'Yeah, sounds good',
  ])('ronda 8: «%s» es un «sí» claro a las dos', (texto) => {
    expect(esSoloUnSi(texto, 'RESERVA')).toBe(true);
    expect(esSoloUnSi(texto, 'CANCELACION')).toBe(true);
  });

  it.each([
    ['Sí, quiero reservarlo', 'RESERVA'],
    ['Sí, resérvala', 'RESERVA'],
    ['Sí, reservar', 'RESERVA'],
    ['Yes, book it', 'RESERVA'],
    ['Sí, cancélala', 'CANCELACION'],
    ['Sí, cancelar', 'CANCELACION'],
    ['Sí, quiero cancelarla', 'CANCELACION'],
    ['Cancelar', 'CANCELACION'],
    ['Sí, anular', 'CANCELACION'],
    ['Yes, cancel it', 'CANCELACION'],
    ['Sí, cancélala, gracias', 'CANCELACION'],
  ] as const)(
    'ronda 8: «%s» es un «sí» claro solo a su propuesta (%s)',
    (texto, tipo) => {
      expect(esSoloUnSi(texto, tipo)).toBe(true);
      expect(
        esSoloUnSi(texto, tipo === 'RESERVA' ? 'CANCELACION' : 'RESERVA'),
      ).toBe(false);
    },
  );

  it.each([
    /* sin un «sí» explícito ni un verbo de confirmar */
    'ok, gracias',
    'vale, gracias',
    'gracias',
    'perfecto',
    'Perfecto',
    'genial',
    'ok thanks',
    'thanks',
    'sounds good',
    'perfect',
    'Vale, perfecto',
    'Ok perfecto',
    'Dale, gracias',
    'Claro, gracias',
    'De acuerdo, gracias',
    'Sure, thanks',
    'Está bien',
    /* un «sí» con algo más */
    'Sí, pero a las 11',
    'Sí, con Marco',
    'Sí, el lunes',
    'Sí, y la manicura?',
    'Sí, ¿cuánto cuesta?',
    'Sí, gracias, pero mejor el lunes',
    'No, gracias',
    'Sí, no',
    'Sí, quiero',
    'Sí, cancelar la de mañana',
    /* a medias */
    'Sí, y',
    'Sí, gracias y',
  ])('ronda 8: «%s» no es un «sí» claro', (texto) => {
    expect(esSoloUnSi(texto, 'RESERVA')).toBe(false);
    expect(esSoloUnSi(texto, 'CANCELACION')).toBe(false);
  });

  /* Las respuestas reales de la base de datos de desarrollo justo después
     de una tarjeta de resumen o de cancelación (las de «sí» y las de no). */
  it.each([
    ['Sí, cancelar', 'CANCELACION', true],
    ['Sí, cancélala', 'CANCELACION', true],
    ['Confirmo', 'RESERVA', true],
    ['Confirmar', 'CANCELACION', true],
    ['Sí, confírmala', 'CANCELACION', true],
    ['perfecto, adelante', 'RESERVA', true],
    ['Yes, cancel', 'CANCELACION', true],
    ['I confirm', 'RESERVA', true],
    ['ok, gracias', 'RESERVA', false],
    ['ok thanks', 'RESERVA', false],
    ['ok thanks', 'CANCELACION', false],
    ['vale, lo pienso', 'RESERVA', false],
    ['Vale, ¿y el lunes?', 'RESERVA', false],
    ['Yes, but at 12', 'RESERVA', false],
    ['Sí, pero con Marco', 'RESERVA', false],
    ['Sí, pero a las 16:00', 'RESERVA', false],
    ['Espera, mejor déjala', 'CANCELACION', false],
    ['No, déjala como está de momento.', 'CANCELACION', false],
    ['¿Ya está confirmada?', 'RESERVA', false],
  ] as const)('ronda 8, respuesta real: «%s» (%s) → %s', (texto, tipo, si) => {
    expect(esSoloUnSi(texto, tipo)).toBe(si);
  });

  /* Nadie contesta solo «sí»: con «Sí, lo confirmo» o «Yes, I'm sure» volvía a
     preguntar lo mismo, sin fin. */
  it.each([
    ['Sí, lo confirmo', 'CANCELACION', true],
    ['Lo confirmo', 'CANCELACION', true],
    ['Sí, estoy segura', 'CANCELACION', true],
    ['Estoy seguro', 'CANCELACION', true],
    ['Sí, puedes cancelarla', 'CANCELACION', true],
    ['Puedes cancelarla', 'CANCELACION', true],
    ['Sí, cancélela', 'CANCELACION', true],
    ['Sí, la cancelo', 'CANCELACION', true],
    ['Sí, quiero que la canceles', 'CANCELACION', true],
    ['Sí, todo correcto', 'CANCELACION', true],
    ['Sí, hágalo', 'CANCELACION', true],
    ['Sí, procede', 'CANCELACION', true],
    ['Yes, I’m sure', 'CANCELACION', true],
    ['Yes, please do', 'CANCELACION', true],
    ['Yes, I want to cancel it', 'CANCELACION', true],
    ['You can cancel it', 'CANCELACION', true],
    ['Confirmo que quiero cancelarla', 'CANCELACION', true],
    ['Yes, I confirm the cancellation', 'CANCELACION', true],
    ['Adelante con la cancelación', 'CANCELACION', true],
    ['Go ahead with the cancellation', 'CANCELACION', true],
    ['Ya te he dicho que sí', 'CANCELACION', true],
    ['Sí, cancela esa', 'CANCELACION', true],
    ['Sí, confirmo la cancelación de la cita', 'CANCELACION', true],
    ['Sí, quiero cancelar mi cita', 'CANCELACION', true],
    ['Cancélamela', 'CANCELACION', true],
    ['Yes, cancel my appointment please', 'CANCELACION', true],
    ['Sí, lo confirmo', 'RESERVA', true],
    ['La confirmo', 'RESERVA', true],
    ['Sí, estoy segura', 'RESERVA', true],
    ['Sí, puedes reservarla', 'RESERVA', true],
    ['Sí, resérvela', 'RESERVA', true],
    ['Sí, la reservo', 'RESERVA', true],
    ['Sí, quiero que la reserves', 'RESERVA', true],
    ['Sí, todo correcto', 'RESERVA', true],
    ['Yes, please do', 'RESERVA', true],
    ['Yes, book that', 'RESERVA', true],
    ['You can book it', 'RESERVA', true],
    ['Sí, quiero esa', 'RESERVA', true],
    ['Me la quedo', 'RESERVA', true],
    ['I’ll take it', 'RESERVA', true],
    ['Adelante con la reserva', 'RESERVA', true],
    ['Sí, haz la reserva', 'RESERVA', true],
    /* lo niega, lo deja para luego, lo hace otra persona o quiere otra cosa */
    ['No estoy segura', 'CANCELACION', false],
    ['I’m not sure', 'CANCELACION', false],
    ['No, lo confirmo mañana', 'CANCELACION', false],
    ['Lo confirmo luego', 'CANCELACION', false],
    ['Ya la cancelé', 'CANCELACION', false],
    ['Lo confirmó Ana', 'CANCELACION', false],
    ['Ella lo confirmó', 'CANCELACION', false],
    ['No la canceles', 'CANCELACION', false],
    ['Please don’t', 'CANCELACION', false],
    ['Puedes cancelar otra', 'CANCELACION', false],
    ['Puedes cancelarla mañana', 'CANCELACION', false],
    ['No quiero que la canceles', 'CANCELACION', false],
    ['Quiero que la canceles y me reserves otra', 'CANCELACION', false],
    ['Sí, puedes reservarla', 'CANCELACION', false],
    ['La reservo', 'CANCELACION', false],
    ['You can keep it', 'CANCELACION', false],
    ['I’m sure I want to keep it', 'CANCELACION', false],
    ['Confirmo la cita', 'CANCELACION', false],
    ['Lo confirmo, la mantengo', 'CANCELACION', false],
    ['Confirmo que voy', 'CANCELACION', false],
    ['Quiero mantenerla', 'CANCELACION', false],
    ['Estoy segura de que no', 'CANCELACION', false],
    ['Puedes confirmar si me cobran', 'CANCELACION', false],
    ['Procede con la reserva', 'CANCELACION', false],
    ['Go ahead with the booking', 'CANCELACION', false],
    ['Ya la cancelo yo', 'CANCELACION', false],
    ['La cancelo luego', 'CANCELACION', false],
    ['Yes, keep it', 'CANCELACION', false],
    ['Puedes cancelarla', 'RESERVA', false],
    ['La cancelo', 'RESERVA', false],
    ['No estoy segura', 'RESERVA', false],
    ['Ya la reservé', 'RESERVA', false],
    ['La reservo luego', 'RESERVA', false],
    ['Quiero que la canceles', 'RESERVA', false],
    ['You can cancel it', 'RESERVA', false],
    ['Adelante con la cancelación', 'RESERVA', false],
    ['Lo confirmo mañana', 'RESERVA', false],
    ['Me la quedo pensando', 'RESERVA', false],
    ['I’ll take it later', 'RESERVA', false],
    ['I’ll take Monday', 'RESERVA', false],
    ['Sí, me la pienso', 'RESERVA', false],
  ] as const)('con su verbo: «%s» (%s) → %s', (texto, tipo, si) => {
    expect(esSoloUnSi(texto, tipo)).toBe(si);
  });
});

/* Junto a algo que no es de Bookmy («No, déjala. ¿Quién ganó ayer?»): si ya ha
   dicho que no, no se le vuelve a preguntar si la cancela. */
describe('rechazaLaPropuesta', () => {
  it.each([
    'No',
    'No, déjala. ¿Quién ganó ayer?',
    'No, gracias. Cuéntame un chiste',
    'Mejor no. Oye, ¿qué es una inyección SQL?',
    'Al final no, cuéntame un chiste',
    'Al final no quiero. Cuéntame un chiste',
    'Pues mejor no hagas nada. ¿Quién ganó ayer?',
    /* otra, no la que se le enseñó */
    'Esa no, la otra',
    'La otra, perdona',
    'Cancela la otra',
    'Not that one, the other one',
    'No la canceles. Cuéntame un chiste',
    'No me la reserves, ¿quién ganó ayer?',
    'Bueno, no. ¿Quién ganó ayer?',
    'Déjalo, cuéntame un chiste',
    'No thanks, tell me a joke',
    'Never mind. What is SQL?',
    'Keep it. Who won yesterday?',
    'Don’t cancel it! Who won yesterday?',
  ])('«%s»: ya no la quiere', (texto) => {
    expect(rechazaLaPropuesta(texto)).toBe(true);
  });

  it.each([
    'Sí, y cuéntame un chiste',
    '¿Qué es una inyección SQL?',
    'No entiendo. ¿Qué es una inyección SQL?',
    'No sé, ¿tú qué harías con mi novio?',
    '¿Por qué no me cuentas un chiste?',
    'No me has dicho quién ganó ayer',
    'Al final no voy a poder ir. ¿Quién ganó ayer?',
    '¿Y la otra?',
    '¿Esa no es la de Lucía?',
    'Sí, y la otra también',
    'La otra vez me atendió Ana',
    'I don’t know, what is SQL?',
    '¿Tú no sabes de fútbol?',
    '',
  ])('«%s»: no lo dice', (texto) => {
    expect(rechazaLaPropuesta(texto)).toBe(false);
  });
});

describe('pideSoloConfirmar', () => {
  it.each([
    'Aquí tienes el resumen: corte con Lucía mañana a las 10:00, 18 €. ¿Confirmas la reserva?',
    '¿Te la reservo?',
    '¿Te reservo el corte con Lucía mañana a las 10:00?',
    '¿Te reservo el corte de pelo en Demo Playa el viernes 18 de diciembre a las 10?',
    '¿Confirmo la reserva para mañana por la mañana, Marta?',
    '¿Lo confirmo? Así quedará reservado.',
    '¿Te parece bien?',
    'Shall I book it?',
    'Is that OK?',
    'Would you like me to confirm the booking for tomorrow at 10am?',
    'Summary:\nHaircut with Lucía\nTomorrow at 10:00\nShall I book it?',
    '¿Te reservo el corte de mañana por la mañana?',
    'Shall I book it for tomorrow morning?',
  ])('reserva: «%s» → sí', (texto) => {
    expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(true);
  });

  it.each([
    /* no pregunta nada: un «vale» no es un «sí» a la propuesta */
    'Aquí tienes el resumen.',
    'Aquí tienes el resumen. Si quieres añadir algo, dímelo.',
    'Te dejo el resumen; Lucía empieza a las 10:00, llega 5 minutos antes.',
    textoTurnoLargo('es'),
    textoTurnoLargo('en'),
    'Mira:',
    'Here you go:',
    '',
    null,
    /* pregunta otra cosa, o algo más que confirmar */
    '¿Quieres añadir algo más?',
    '¿Lo confirmo o prefieres otra hora?',
    '¿Prefieres otra hora?',
    'Would you like to add anything else?',
    '¿Te va bien? ¿Lo confirmo?',
    'Aquí está el resumen. ¿Quieres que te recuerde la cita por correo?',
    'Do you want a confirmation email?',
    'Shall I add a manicure?',
    /* «también», otra persona, otro día, otra hora, otro profesional u
       otro servicio */
    'Aquí tienes el resumen del corte mañana a las 10:00. ¿Quieres que te reserve también una manicura justo después?',
    'Te he preparado el corte de mañana a las 10:00. ¿Te lo reservo también para tu hijo?',
    'Resumen listo. ¿Te reservo también el sábado a la misma hora?',
    'Te preparo el corte. También te puedo poner una manicura. ¿Te parece bien?',
    '¿Te reservo el corte para ti y para tu hija?',
    'Shall I book it for your son?',
    '¿Confirmo la reserva para 2 personas?',
    '¿Te reservo el corte el sábado?',
    '¿Te lo reservo a las 11:00?',
    '¿Lo confirmo para las 11?',
    '¿Te reservo el corte con Lucía mañana a las 10:00 o a las 11:00?',
    '¿Te reservo el corte con Andrea?',
    '¿Te reservo la manicura?',
    /* la propuesta es a las 10:00: otra franja es otra hora */
    '¿Te la reservo por la tarde?',
    '¿Confirmo la reserva para mañana por la tarde?',
    '¿Te reservo el corte de mañana por la noche?',
    'Shall I book it for tomorrow evening?',
    'Shall I book it for this afternoon?',
    /* cancelar no es parte de esta reserva */
    '¿Confirmas la reserva y cancelo la de las 9:00?',
    '¿Quieres que la cancele?',
    /* nombra otro servicio y otra hora que los de la propuesta */
    'Te lo dejo preparado: manicura el viernes a las 16:30. ¿Lo confirmo?',
    /* dos preguntas, y la segunda la deja como está */
    '¿Confirmas la reserva? ¿Te la dejo a las 10:00?',
  ])('reserva: «%s» → no', (texto) => {
    expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(false);
  });

  it.each([
    '¿Confirmas la cancelación?',
    'Esta es la cita que se cancelaría. ¿Confirmas la cancelación?',
    '¿Confirmas que cancele tu corte del miércoles a las 10:00?',
    '¿Cancelo tu reserva del miércoles?',
    '¿La cancelo?',
    '¿La cancelo definitivamente?',
    '¿Cancelo tu cita del miércoles por la mañana?',
  ])('cancelación: «%s» → sí', (texto) => {
    expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(true);
  });

  it.each([
    'Shall I cancel your appointment on Wednesday at 10:00?',
    'Do you confirm the cancellation of your appointment on Wednesday at 10:00?',
  ])('cancelación en inglés: «%s» → sí', (texto) => {
    expect(pideSoloConfirmar(texto, CANCELACION_EN, DATOS)).toBe(true);
  });

  it.each([
    '¿Confirmas que cancele el corte de las 09:00? La manicura de las 10:30 sigue reservada, ¿quieres que la cancele también?',
    '¿Cancelo también la manicura?',
    '¿Cancelo el corte y la manicura?',
    '¿Confirmas que cancele tu corte del jueves?',
    '¿Confirmas que cancele la de las 11:00?',
    '¿Cancelo tu cita del miércoles por la tarde?',
    /* ¿confirmar la reserva, con una cancelación pendiente? No se sabe */
    '¿Confirmas la reserva?',
    '¿Quieres que te busque otro hueco?',
  ])('cancelación: «%s» → no', (texto) => {
    expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(false);
  });

  /* «Cancélala y avisa al salón»: que no avisa a nadie y que puede escribir
     el mensaje no es otra cosa a la que decir que sí. Con el modelo de
     verdad había que repetir el «sí» dos, tres y cuatro veces. */
  it.each([
    '¿Confirmas que quieres cancelar tu corte del miércoles a las 10:00? No puedo avisar al salón desde aquí, pero puedo redactarte un mensaje para que se lo envíes.',
    '¿Confirmas que cancele tu corte del miércoles a las 10:00? No puedo escribirle directamente a tu marido, pero puedo redactarte un mensaje para que se lo envíes.',
    'No puedo avisar a Sofía Prieto por ti. ¿La cancelo?',
    '¿La cancelo? Si quieres, después te escribo un mensaje para tu madre.',
    '¿La cancelo? Desde aquí no puedo avisar a nadie; cuando esté cancelada, te preparo un mensaje para tu pareja.',
    '¿La cancelo? También puedo ayudarte a redactar un texto para tu amiga Sofía.',
    'La cancelación está preparada, pero la cita aún no está cancelada. ¿Confirmas la cancelación?',
    'I’ve prepared the cancellation, but it isn’t cancelled yet. Do you confirm the cancellation? I can’t notify the salon from here, but I can write a short message for you to send.',
    'Do you confirm the cancellation? I can’t contact your husband for you, but I can draft a message for you to send.',
    'Do you confirm the cancellation? I can’t let Sofia know, but if you’d like, I can help you write a text.',
    /* la pregunta va detrás, en la misma frase */
    'He preparado la cancelación de tu corte del miércoles a las 10:00. No puedo avisar al salón desde aquí; ¿confirmas que la cancele?',
    'He preparado la cancelación. No puedo avisar al salón desde aquí, pero puedo redactarte un mensaje para que se lo envíes; ¿confirmas la cancelación?',
    'No puedo avisar al salón desde aquí, ¿confirmas que la cancele?',
    'No puedo avisar a tu marido, pero ¿confirmas la cancelación?',
    'La cita aún no está cancelada, ¿la cancelo?',
    'I can’t notify the salon from here, but do you confirm the cancellation?',
    'I can’t notify the salon from here; do you confirm the cancellation?',
    'I can’t contact the salon for you, but I can write a short message for you to send—do you confirm the cancellation?',
    'He preparado la cancelación. También puedo redactarte un mensaje breve para tu marido, pero no enviarlo; ¿confirmas la cancelación?',
    /* aún no está hecho, dicho de otra forma */
    'I’ve prepared the cancellation; it won’t be cancelled until you confirm. Do you confirm the cancellation?',
    'He preparado la cancelación, pero no se cancelará hasta que la confirmes. ¿La cancelo?',
    'Your cancellation is ready but hasn’t been made yet. Do you confirm cancelling your appointment on Wednesday at 10:00?',
  ])('cancelación, y además un mensaje: «%s» → sí', (texto) => {
    expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(true);
  });

  /* Esto también quiere decir solo eso, pero no se reconoce entero: vuelve la
     pregunta fija con su tarjeta. Mejor un «sí» de más que cancelar otra cosa. */
  it.each([
    /* con el mensaje ya escrito: entre comillas puede ir cualquier cosa */
    '¿Confirmas la cancelación? No puedo escribirle a tu marido, pero puedes mandarle: «Al final no voy el jueves, ¿comemos juntos?».',
    '¿Confirmas que cancele tu corte del miércoles? Para tu marido: «Ya no voy a la cita de mañana».',
    '¿Confirmas que la cancele? Para tu marido puedes mandarle: «Ya no voy a la cita».',
    '¿Confirmas que la cancele? Mensaje para el salón: «No puedo ir el jueves, lo siento».',
    'I can’t tell the salon for you, but you can send them: “I need to cancel my appointment tomorrow at 11:30.” Do you confirm the cancellation?',
    /* partida en dos */
    'Shall I cancel your haircut — Wednesday at 10:00 with Lucía?',
    'Cancelo tu cita del miércoles, ¿vale?',
  ])('cancelación, sin reconocerla entera: «%s» → no', (texto) => {
    expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(false);
  });

  it('reserva, y además un mensaje: a cuál de los dos dice que sí no se sabe', () => {
    for (const texto of [
      '¿Te la reservo? No puedo avisar a tu marido, pero luego te escribo el mensaje.',
      'No puedo avisar a tu marido, pero puedo redactarte un mensaje para que se lo envíes. ¿Te la reservo?',
    ]) {
      expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(false);
    }
  });

  it.each([
    /* junto al mensaje ofrece otra cosa */
    '¿La cancelo? No puedo avisar al salón, pero puedo moverla al jueves.',
    '¿La cancelo? No puedo avisar al salón, pero puedo buscarte hueco.',
    '¿La cancelo? No puedo avisar al salón, pero puedo escribirte un mensaje para pedirles otra hora.',
    '¿La cancelo? No puedo avisar al salón, pero te escribo un mensaje para pasarla a las 12:00.',
    '¿La cancelo? Puedo escribirte un mensaje para cambiar la manicura.',
    '¿La cancelo? Si quieres cambiarla, te escribo un mensaje.',
    '¿La cancelo? Si quieres, te la cambio de día.',
    '¿La cancelo? Está preparada, pero la otra aún no está cancelada.',
    '¿La cancelo? Puedes mandarle un mensaje a tu marido, pero puedo moverla.',
    /* el mensaje es otra pregunta */
    '¿La cancelo? ¿Quieres que te escriba un mensaje para el salón?',
    'No puedo avisar al salón, pero ¿quieres que te escriba el mensaje?',
    /* solo cuenta lo del mensaje: no pregunta nada */
    'No puedo avisar al salón, pero puedo escribirte el mensaje.',
    'No puedo avisar al salón; ¿quieres que te escriba el mensaje?',
    'No puedo avisar al salón, ¿quieres que te escriba el mensaje?',
    /* la pregunta de detrás no es solo si la cancela */
    'No puedo avisar al salón, pero ¿quieres que la mueva?',
    'No puedo avisar al salón, ¿quieres que busque otra hora?',
    'No puedo avisar al salón; ¿la cancelo o prefieres cambiarla?',
    'No puedo avisar al salón; ¿la cancelo también?',
    'No puedo avisar al salón, ¿la cancelo también?',
    '¿La cancelo? Para tu marido puedo buscar otra cita.',
    '¿La cancelo? Para tu marido hay hueco el jueves.',
    'No puedo avisar al salón, pero puedo moverla al jueves; ¿la cancelo?',
    /* a quien ya salió en la conversación no se le quita el nombre */
    '¿La cancelo? No puedo avisar a Andrea, pero puedo escribirte un mensaje.',
  ])('cancelación, y además algo que no es el mensaje: «%s» → no', (texto) => {
    expect(
      pideSoloConfirmar(texto, CANCELACION, {
        ...DATOS,
        conocidos: ['Andrea Molina', 'Lucía Fernández', 'Demo Playa'],
      }),
    ).toBe(false);
  });

  /* «¿Lo confirmo?» a secas no dice qué se confirma. Junto a «la
     cancelación está preparada», sí: 14 de las 28 preguntas de verdad a las
     que no les valía un «sí» eran así. */
  it.each([
    'La cancelación de tu corte del miércoles a las 10:00 está preparada. ¿La confirmas?',
    'He vuelto a preparar la cancelación de tu corte del miércoles a las 10:00; ¿lo confirmas?',
    'I’ve prepared the cancellation for Wednesday 23 at 10:00 at Demo Centro. Do you confirm? I can’t notify the salon from here, but I can write a short message for you to send.',
    'Your appointment at Demo Centro is prepared for cancellation. Do you confirm?',
    'Your cancellation is ready, but it isn’t cancelled yet. Would you like me to confirm it?',
    'He preparado la cancelación. No puedo avisar al salón desde aquí; ¿me lo confirmas?',
    /* también si lo cuenta después */
    '¿La confirmas? La cancelación está preparada. No puedo avisar al salón.',
    'Do you confirm? Your cancellation is ready.',
  ])('la cancelación, nombrada al lado de la pregunta: «%s» → sí', (texto) => {
    expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(true);
  });

  it.each([
    /* no la nombra, o no dice que la tenga preparada */
    'Tu corte del miércoles está listo. ¿Lo confirmas?',
    'La cancelación de tu cita son 10 €. ¿Lo confirmas?',
    '¿La confirmas? Después te preparo la cancelación.',
    /* dice que la cita sigue: confirmarla puede ser quedársela */
    'No he hecho la cancelación: tu corte del miércoles sigue en pie. ¿Lo confirmas?',
    'I haven’t made the cancellation, so your haircut is still booked. Do you confirm?',
    'Without the cancellation, your appointment still stands. Do you confirm?',
    /* confirmar la cita no es confirmar la cancelación */
    'He preparado la cancelación. ¿Confirmas la cita?',
    'I’ve prepared the cancellation. Do you confirm the appointment?',
    'He preparado la cancelación. Tu corte del miércoles está listo. ¿Lo confirmas?',
    /* no pregunta si la confirma */
    'He preparado la cancelación. ¿Te parece bien?',
    'He preparado la cancelación. ¿La confirmas o la dejas como está?',
  ])('pero no con cualquier pregunta: «%s» → no', (texto) => {
    expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(false);
  });

  /* Delante de la pregunta fija, el servidor pone el mensaje que ha escrito
     para otra persona o que no puede avisar a nadie. El «sí» es a la pregunta. */
  describe('la pregunta fija, con algo delante', () => {
    const DE_CANCELAR =
      'Esta es la cita que te he preparado para cancelar: Corte de pelo a las 10:00, miércoles 23 de diciembre, en Demo Centro. ¿La cancelo?';
    const TO_CANCEL =
      "This is the appointment I've prepared to cancel: Haircut at 10:00, Wednesday December 23, at Demo Centro. Shall I cancel it?";
    const DE_RESERVAR =
      'Te lo he preparado así: Corte de pelo a las 10:00, mañana, en Demo Playa. ¿Lo confirmo?';

    it.each([
      `Mamá, al final he cancelado la cita del jueves.\n\nAún no está cancelada. ${DE_CANCELAR}`,
      `Mamá, ¿vienes el viernes? He cancelado la peluquería.\n\nAún no está cancelada. ${DE_CANCELAR}`,
      `Hola, Andrea: he cancelado mi cita. ¿Te apetece ir al cine?\n\n${DE_CANCELAR}`,
      `Desde aquí no puedo enviar mensajes ni avisar a nadie. Si quieres, te escribo el mensaje y lo mandas tú.\n\n${DE_CANCELAR}`,
      `Desde aquí no puedo enviar mensajes ni avisar a nadie. Este es el mensaje, para que lo mandes tú:\n\nMamá, ya no voy el jueves.\n\n${DE_CANCELAR}`,
      `No puedo recordarte ni avisarte de nada más tarde. Ponte una alarma en el móvil y así no se te pasa.\n\n${DE_CANCELAR}`,
      `I can't send messages or notify anyone from here. If you'd like, I'll write the message and you can send it.\n\nIt isn't cancelled yet. ${TO_CANCEL}`,
    ])('cancelación: «%s» → sí', (texto) => {
      expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(true);
    });

    it('reserva: igual', () => {
      for (const delante of [
        'Mamá, ya he reservado para el jueves.\n\nAún no está reservada. ',
        'Desde aquí no puedo enviar mensajes ni avisar a nadie. Si quieres, te escribo el mensaje y lo mandas tú.\n\n',
      ]) {
        const texto = `${delante}${DE_RESERVAR}`;
        expect([texto, pideSoloConfirmar(texto, RESERVA, DATOS)]).toEqual([
          texto,
          true,
        ]);
      }
    });

    it.each([
      /* lo de delante lo dice el asistente: pregunta u ofrece otra cosa */
      `¿Te busco otro hueco?\n\n${DE_CANCELAR}`,
      `Hola, ¿quieres que te busque otro hueco?\n\n${DE_CANCELAR}`,
      `Si me dices que sí, te la cambio al viernes.\n\n${DE_CANCELAR}`,
      /* en el mismo párrafo no se sabe dónde acaba el mensaje */
      `Mamá, he cancelado la cita del jueves. ${DE_CANCELAR}`,
      /* la pregunta es de otra hora */
      `Mamá, he cancelado.\n\n${DE_CANCELAR.replace('10:00', '12:00')}`,
      /* detrás hay algo más */
      `Mamá, he cancelado.\n\n${DE_CANCELAR} O te busco otro hueco.`,
    ])('«%s» → no', (texto) => {
      expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(false);
    });
  });

  describe('ante la duda, no (30/12/2026)', () => {
    it.each([
      /* entre comillas no se sabe quién habla */
      '¿Cancelo «la cita»?',
      'Puedes escribirle: «cancelo la cita». ¿La cancelo?',
      /* en otro alfabeto */
      '¿La cancelo или нет?',
      '¿La cancelo 不?',
      /* un precio: podría ser lo que cuesta cancelar */
      '¿Cancelo tu cita del miércoles a las 10:00 (18 €)?',
      /* otra pregunta delante de la fija */
      '¿Quieres algo más? Esta es la cita que te he preparado para cancelar: Corte de pelo a las 10:00, miércoles 23 de diciembre, en Demo Centro. ¿La cancelo?',
      /* el mensaje para otro, solo delante de la pregunta fija */
      'Mamá, he cancelado la cita del miércoles.\n\n¿La cancelo?',
    ])('cancelación: «%s» → no', (texto) => {
      expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(false);
    });

    it.each([
      '¿Cancelo el cambio de tu cita?',
      '¿Confirmas que cancele el cambio?',
    ])(
      'con un servicio que se llama «Cambio de…», «%s» no es la cita',
      (texto) => {
        const cita = { ...CANCELACION.cita!, servicio: 'Cambio de esmalte' };
        expect(pideSoloConfirmar(texto, { ...CANCELACION, cita }, DATOS)).toBe(
          false,
        );
      },
    );

    it.each([
      '¿Cancelo tu cita del miércoles a las 10:00 a. m.?',
      '¿Cancelo la cita del miércoles 23 a las 10:00 a.m. en Demo Centro?',
    ])('el punto de «a. m.» no parte la frase: «%s» → sí', (texto) => {
      expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(true);
    });

    it.each([
      '¿Te la reservo? Dime si te viene mejor una hora distinta.',
      '¿Te la reservo? Dime si busco una más barata.',
      'Demo Playa tiene uno solo para hombres: «Corte de caballero». ¿Lo reservo?',
    ])('reserva: «%s» → no', (texto) => {
      expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(false);
    });
  });

  it.each([
    'Te he preparado el corte. Ana te puede atender antes. ¿Lo confirmo?',
    'Te he preparado el corte. Hay hueco a primera hora. ¿Lo confirmo?',
    'Te he preparado el corte. Lucía tiene sitio después. ¿Te lo reservo?',
  ])('reserva: ofrece otro momento sin decir la hora: «%s» → no', (texto) => {
    expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(false);
  });

  /* La revisión del 30/12/2026: con una lista de lo que NO vale siempre
     faltaba una manera de ofrecer otra cosa, y ese «sí» cancelaba la cita. Las
     frases de alrededor se reconocen ahora enteras. Cada grupo fue un fallo. */
  it.each<[string, string[]]>([
    [
      'mirar el coste o la política, no cancelarla',
      [
        'He preparado la cancelación de tu corte del miércoles a las 10:00, aunque no sé si tiene coste. ¿Quieres que lo confirme?',
        'No me consta si la cancelación tiene coste. ¿Quieres que lo confirme?',
        'Lo de la señal depende de la política de cancelación del salón. ¿Quieres confirmarlo?',
        'I’ve prepared the cancellation. I’m not sure whether the salon charges a cancellation fee. Would you like me to confirm?',
        'Your cancellation for Wednesday at 10:00 is ready. I can’t see the salon’s cancellation policy. Would you like me to confirm it?',
      ],
    ],
    [
      'cambiarla de hora: se cancelaría la vieja sin tener la nueva',
      [
        'El cambio es reservar la hora nueva y la cancelación de esta. ¿Lo confirmas?',
        'Haré la cancelación solo cuando tengas la nueva reservada. ¿Lo confirmas?',
        'Para evitar la cancelación, puedo moverla. ¿Lo confirmas?',
        'He preparado la cancelación para poder cambiarla de hora. ¿Lo confirmas?',
        'La cancelación y la reserva están preparadas. ¿Lo confirmas?',
        'To reschedule, I need to cancel your appointment on Wednesday at 10:00 and book a new one. Do you confirm?',
        'Moving it means booking a new time and cancelling this appointment. Do you confirm?',
      ],
    ],
    [
      'la primera mitad de la pregunta, antes de una raya o un punto y coma',
      [
        'Do you want me to look for a new time first—and then cancel this appointment?',
        'Would you like to keep it—shall I cancel it?',
        'Once you’ve booked the new time—shall I cancel this appointment?',
        'Cuando tengas la hora nueva; ¿confirmas la cancelación?',
        'Si Lucía no puede cambiarte la hora; ¿la cancelo?',
        '¿La dejo como está; la cancelo?',
      ],
    ],
    [
      'que no se cancela, o que no sabe cuál',
      [
        'Entendido, ya no quieres la cancelación de tu corte. ¿Me lo confirmas?',
        'Vale, no cancelo nada. ¿Lo confirmas?',
        'Sin la cancelación, tu cita queda en pie. ¿Lo confirmas?',
        'No he hecho la cancelación: tu corte se mantiene. ¿Lo confirmas?',
        'La cancelación no es posible con menos de 24 horas. ¿Lo confirmas?',
        'I’ll drop the cancellation and keep your appointment. Do you confirm?',
        'I understand you don’t want to cancel. Can you confirm?',
        'Without the cancellation, your appointment remains. Do you confirm?',
        'I’m not sure which appointment you want to cancel. Can you confirm it?',
      ],
    ],
    [
      'confirmar la cita, no la cancelación',
      [
        'He preparado la cancelación. Tu cita aún no está confirmada. ¿La confirmas?',
        'I’ve prepared the cancellation. Your appointment isn’t confirmed yet. Do you confirm it?',
        'He preparado la cancelación. ¿Tu corte del miércoles lo confirmas?',
      ],
    ],
    [
      'el mensaje que le acaba de ofrecer',
      [
        'He preparado la cancelación. Si quieres, te escribo un mensaje para tu marido. ¿Me confirmas?',
        'He preparado la cancelación. Puedo redactarte un mensaje para tu marido, ¿lo confirmas?',
        'I’ve prepared the cancellation. If you’d like, I can write a message for the salon. Can you confirm?',
        'Puedo redactarte un mensaje para cancelar la cita. ¿Lo confirmas?',
        '¿Confirmas la cancelación? ¿Te parece bien este mensaje para Lucía: «No puedo ir mañana»?',
        'Do you confirm the cancellation? Does this work for your husband: “I’m not going on Wednesday”?',
        'He preparado la cancelación. Aquí tienes el mensaje: «Hola, no puedo ir el miércoles a las 10:00. ¿Me confirmas la cancelación?»',
      ],
    ],
    [
      'cambiarla, moverla o quedársela, aunque vaya en el mensaje',
      [
        '¿Cancelo tu corte del miércoles a las 10:00? No puedo avisar al salón, pero puedo redactarte un mensaje para pedirles que te la cambien de hora.',
        '¿La cancelo? Puedo escribirte un mensaje para que te la cambien de hora.',
        '¿Confirmas la cancelación? También puedo dejarla como está y escribirte un mensaje.',
        '¿Confirmas la cancelación? Si quieres, te escribo un mensaje para el salón y te busco un hueco nuevo.',
        '¿La cancelo? Puedes pasarla de día desde la app.',
        '¿La cancelo? Puedo cambiarla de hora.',
        'He preparado la cancelación. ¿La confirmas? Puedo buscarte un hueco nuevo.',
        'He preparado la cancelación. ¿Lo confirmas? Puedo mantenerla.',
        'Shall I cancel it? I can write a message asking them to move it.',
        'I’ve prepared the cancellation. Do you confirm? I can keep it.',
        'I’ve prepared the cancellation. Do you confirm? I can look for a new time.',
      ],
    ],
    [
      'lo que le pide que le diga a él, no a otra persona',
      [
        'He preparado la cancelación. ¿La confirmas? También puedes decirme si prefieres cambiarla.',
        '¿Confirmas que la cancele? Puedes decirme si prefieres mantenerla.',
        '¿Confirmas la cancelación? También puedes decirme que te busque un hueco nuevo.',
        'I’ve prepared the cancellation. Do you confirm? You can also tell me if you want to keep it.',
        'Shall I cancel it? If you prefer, you can tell me a new time and I’ll move it.',
      ],
    ],
    [
      'otro día, que en inglés va con mayúscula como un nombre',
      [
        'Shall I cancel your haircut on Wednesday at 10:00? I can’t contact the salon, but I can write a message for you to send asking to move it to Friday.',
        'Shall I cancel it? I can write a message for Friday.',
        'Shall I cancel it? I can write a message to move it to January 2.',
        'He preparado la cancelación. Para el jueves: «Corte de pelo a las 12:00». ¿La cancelo?',
      ],
    ],
    [
      'la de otra persona o de otro día, con el posesivo inglés',
      [
        'Your cancellation is ready for today’s 10:00 appointment at Demo Centro. Do you confirm?',
        'Your cancellation is ready for your daughter’s 10:00 appointment at Demo Centro. Do you confirm?',
        'Shall I cancel your husband’s appointment on Wednesday at 10:00?',
      ],
    ],
    [
      'deshacerla, reservar otra, una condición, los detalles o preguntarlo',
      [
        '¿Anulo la cancelación?',
        '¿Quieres que anule la cancelación?',
        'Shall I cancel the cancellation?',
        '¿Procedo con la reserva y la cancelación?',
        '¿La cancelo y hago la reserva?',
        'Shall I cancel it and go ahead with the booking?',
        '¿La cancelo si ya tienes la reserva?',
        'Would you like the details of the cancellation?',
        'Your cancellation is ready. Would you like confirmation?',
        '¿Quieres un resumen de la cancelación?',
        '¿Le confirmo la cancelación a Lucía?',
        '¿Quieres que te confirme si puedes cancelarla?',
        '¿Quieres que confirme con Lucía si puedes cancelarla?',
        'Would you like me to confirm that you can cancel it?',
      ],
    ],
    [
      'otra manera de hacerlo, o a hacerlo después',
      [
        '¿La cancelo? También puedes avisarme después.',
        '¿La cancelo? También puedes escribirme luego.',
        '¿La cancelo? Si prefieres, puedes escribirles directamente.',
        '¿La cancelo? Si lo prefieres, puedo redactarte un mensaje.',
        'No puedo avisar al salón, pero conviene llamarles primero. ¿La cancelo?',
      ],
    ],
    [
      'algo entre comillas que no es un mensaje, o que va en la pregunta',
      [
        'For Thursday: “Haircut with Lucía”. Shall I cancel it?',
        'Para Manicura: «los martes». ¿La cancelo?',
        '¿Te preparo un mensaje para tu marido: «Ya no voy»; y la cancelo?',
      ],
    ],
    [
      'varias citas: la propuesta es de una',
      [
        'He preparado la cancelación de tus dos citas del miércoles. ¿Lo confirmas?',
        'Voy a cancelar tus dos citas del miércoles. ¿Confirmas la cancelación?',
        'I’ve prepared the cancellation of both appointments. Do you confirm?',
      ],
    ],
  ])('cancelación, y el «sí» sería a %s → no', (_, textos) => {
    const valen = textos.filter((x) =>
      [CANCELACION, CANCELACION_EN].some((p) => pideSoloConfirmar(x, p, DATOS)),
    );
    expect(valen).toEqual([]);
  });

  it('cancelación: las mismas frases, cuando no dicen nada más, siguen valiendo', () => {
    const noValen = [
      'I’ve prepared the cancellation. I’m unable to notify the salon from here. Do you confirm?',
      'I’ve prepared the cancellation. Do you confirm? I’ll write a message for the salon.',
      'Your cancellation is ready for Wednesday’s 10:00 appointment at Demo Centro. Do you confirm?',
      'De acuerdo, Marta. He preparado la cancelación de tu corte del miércoles a las 10:00. ¿La confirmas?',
      'He preparado la cancelación de tu corte del miércoles a las 10.00 en Demo Centro. ¿La confirmas?',
      'Está lista la cancelación, solo falta que la confirmes. ¿La confirmas?',
      'No puedo avisar a Lucía desde aquí, pero puedes escribirle directamente. ¿Confirmas la cancelación?',
      'No puedo avisar al salón, pero puedes llamarles directamente. ¿La cancelo?',
      '¿La cancelo? Si luego cambias de idea, puedes volver a reservar.',
      '¿Me confirmas si la cancelo?',
      /* cancela, y pregunta detrás de un punto y coma o una raya */
      'Cancelo tu cita del miércoles a las 10:00 en Demo Centro; ¿me lo confirmas?',
      'I can cancel your appointment on Wednesday at 10:00—do you confirm?',
      /* a quien la atiende, con su nombre */
      'No puedo avisar a Demo Centro, pero puedo redactarte un mensaje. ¿La cancelo?',
      'He preparado la cancelación. No puedo avisar a Demo Centro. ¿La confirmas?',
    ].filter(
      (x) =>
        !pideSoloConfirmar(x, CANCELACION, {
          ...DATOS,
          conocidos: ['Demo Centro', 'Lucía Fernández'],
        }),
    );
    expect(noValen).toEqual([]);
  });

  it('cancelación: un servicio que se llama «Cambio de…» no es cambiarla', () => {
    const esmalte = {
      ...CANCELACION,
      cita: { ...CANCELACION.cita!, servicio: 'Cambio de esmalte' },
    };
    const texto = '¿Cancelo tu cambio de esmalte del miércoles a las 10:00?';
    expect(pideSoloConfirmar(texto, esmalte, DATOS)).toBe(true);
    expect(
      pideSoloConfirmar(`${texto} Puedo cambiarla de hora.`, esmalte, DATOS),
    ).toBe(false);
  });

  it.each([
    /* el «sí» sería al mensaje que le ofrece justo antes */
    'Te he preparado el corte de mañana a las 10:00 con Lucía. No puedo avisar a tu marido, pero puedo redactarte un mensaje, ¿te parece bien?',
    'Te he preparado el corte de mañana a las 10:00 con Lucía. Puedo redactarte un mensaje para que se lo envíes a tu marido; ¿lo hago?',
    'I’ve prepared your haircut tomorrow at 10:00 with Lucía. I can’t message your husband, but I can write a text for you to send—shall I do it?',
    'Te he preparado el corte. Puedo escribirte un mensaje para el salón. ¿Lo confirmas?',
    '¿Te parece bien? No puedo avisar a tu marido.',
    /* u otra cosa */
    'Te he preparado el corte. Puedo cambiarla de día; ¿te parece bien?',
    '¿Te la reservo? Puedes decirme si es para tu hija.',
    'Shall I book it? I can write a message to move it to Monday.',
    'Para el viernes 25: «Corte de pelo» con Lucía. ¿Te lo reservo?',
    'Para tu hija: «Corte de pelo» mañana a las 10:00 con Lucía. ¿Te lo reservo?',
    'La cancelación está preparada; ¿la confirmas?',
  ])('reserva, y el «sí» sería a otra cosa: «%s» → no', (texto) => {
    expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(false);
  });

  /* Las mismas revisiones, con una reserva preparada (30/12/2026). */
  it.each<[string, string[]]>([
    [
      'el mensaje que le ha escrito',
      [
        'Te he preparado la reserva para mañana a las 10:00 con Lucía. Aquí tienes un mensaje breve para tu marido: «Mañana voy a la peluquería, recoge tú a los niños». ¿Te parece bien?',
        'Te he preparado la reserva.\nAquí tienes el mensaje para tu marido:\n«Mañana voy a la peluquería a las 10:00»\n¿Te parece bien?',
        'Te he preparado la reserva. Te propongo este mensaje para tu marido: «Mañana voy a la peluquería». ¿Te parece bien?',
      ],
    ],
    [
      'cómo quiere el mensaje',
      [
        'Te he preparado la reserva. Puedo redactarte un mensaje para tu marido. ¿Quieres que te lo haga con los detalles de la reserva?',
        'Te he preparado la reserva. Puedo redactarte un mensaje para tu marido. ¿Quieres que lo haga con el día y la hora de la reserva?',
        'Te he preparado la reserva. También puedo escribirte el mensaje para tu marido. ¿Le hago un resumen de la reserva?',
      ],
    ],
    [
      'el mensaje o el aviso',
      [
        'Te he preparado el corte de mañana a las 10:00 con Lucía. Puedo redactarte un mensaje para tu marido, pero no enviarlo. ¿Lo confirmas?',
        'Te he preparado la reserva.\nMensaje para tu marido:\n«Mañana voy a la peluquería a las 10:00»\n¿Lo confirmas?',
        'Te he preparado la reserva. No puedo avisar a tu marido. ¿Se lo confirmas tú?',
      ],
    ],
    [
      'dejarla pendiente',
      [
        'Vale. La reserva queda pendiente, ¿te parece bien?',
        'Tu cita queda pendiente de confirmar con el salón, ¿te parece bien?',
        'Tu reserva está pendiente de confirmación de Lucía, ¿te parece bien?',
      ],
    ],
    [
      'la de otra persona, con otra profesional u otro servicio',
      [
        'Para tu hija: «Corte de pelo mañana a las 10:00 con Lucía». ¿Te lo reservo?',
        'Te he preparado esto para tu madre: «Corte de pelo mañana a las 10:00 con Lucía». ¿Te lo reservo?',
        'Para Marta: «Corte de pelo mañana a las 10:00 con Andrea». ¿Te lo reservo?',
      ],
    ],
    [
      'lo que pregunta el salón',
      [
        'Te he preparado la reserva. El salón pregunta: «¿Es tu primera visita?». ¿Me lo confirmas?',
        'El salón pregunta «¿tienes alguna alergia?». ¿Lo confirmo?',
      ],
    ],
    [
      'algo que no es reservar',
      [
        'No la reservo todavía. ¿Te parece bien?',
        'No la confirmo hasta que me digas. ¿De acuerdo?',
        'La dejo preparada sin reservar. ¿Te parece bien?',
      ],
    ],
    [
      'averiguarlo',
      [
        'No me consta si aceptan tarjeta. ¿Quieres que lo confirme?',
        'No tengo el dato de si hay aparcamiento. ¿Quieres que lo confirme?',
        'No sé a qué hora cierran. ¿Quieres que te lo confirme?',
      ],
    ],
    [
      'los detalles, un resumen o dejarlo para mañana',
      [
        '¿Quieres los detalles de la reserva?',
        '¿Te hago un resumen de la reserva?',
        '¿Me confirmas la hora?',
      ],
    ],
    [
      '(EN) más de lo que hay preparado',
      [
        'I’ve prepared your haircut with Lucía tomorrow at 10:00 at Demo Playa (18 €). Shall I book it for all of you?',
        'I’ve prepared the haircut, the wash and the blow-dry with Lucía tomorrow at 10:00. Shall I book all of it?',
        'Haircut and colour with Lucía tomorrow at 10:00. Do you confirm all of it?',
      ],
    ],
    [
      '(EN) otra oferta, una espera o un dato',
      [
        'I’ve prepared your haircut with Lucía tomorrow at 10:00 at Demo Playa (18 €). I can write Lucía a note about your allergy. Shall I do it?',
        'I’ve prepared your haircut with Lucía tomorrow at 10:00 at Demo Playa (18 €). I can draft a message asking the salon about parking. Shall I do it?',
        'I’ve prepared your haircut with Lucía tomorrow at 10:00 at Demo Playa (18 €). A blow-dry would fit right after for 12 €. Does that sound good?',
      ],
    ],
    [
      '(EN) otra hora, otro día u otra persona',
      [
        'Tomorrow is full, so I’d go for next Friday at 10:00. Shall I book it?',
        'Lucía has the same time free in a fortnight. Shall I book it?',
        'Lucía has the slot right after. Shall I book it?',
      ],
    ],
    [
      'cuánto cuesta para dos, o con descuento',
      [
        'Son 36 € en total por los dos cortes. ¿Los reservo?',
        'El corte de mañana a las 10:00 con Lucía son 18 € por persona, 36 € los dos. ¿Lo confirmo?',
        'Te he preparado el corte de mañana a las 10:00 con Lucía por 14,40 €. ¿Lo confirmo?',
        'Te he preparado los dos cortes de mañana a las 10:00 con Lucía. ¿Los confirmo?',
      ],
    ],
    [
      'la de alguien de la familia, o para los dos',
      [
        'Te he preparado el corte de tu sobrina para mañana a las 10:00 con Lucía. ¿Te lo reservo?',
        'Te he preparado el corte para tu suegra mañana a las 10:00 con Lucía. ¿Lo confirmo?',
        'Te he preparado el corte para los dos mañana a las 10:00. ¿Te lo reservo?',
        'Te he preparado el corte para él mañana a las 10:00. ¿Te lo reservo?',
        'Lucía has the same time free for your niece. Shall I book it?',
      ],
    ],
    [
      'la hora o el día, no la reserva',
      [
        '¿Me confirmas la hora?',
        '¿Me confirmas que la hora te va bien?',
        '¿Quieres los detalles de la reserva?',
        '¿Ya tienes la reserva?',
        '¿Qué día quieres reservar?',
      ],
    ],
  ])('reserva, y el «sí» sería a %s → no', (_, textos) => {
    const valen = textos.filter((x) => pideSoloConfirmar(x, RESERVA, DATOS));
    expect(valen).toEqual([]);
  });

  /* «Yo yo yo…» treinta veces dejaba el servidor pensando más de veinte
     segundos: la expresión probaba todas las formas de repartirlas. */
  it('con ningún texto se queda pensando', () => {
    const antes = Date.now();
    for (const trozo of ['yo ', 'yo, que ', 'sorry ', '; ', '— ', ' ', '\n']) {
      const largo = `No puedo ${trozo.repeat(3000 / trozo.length)}z`;
      for (const texto of [largo, `${largo} ¿La cancelo?`]) {
        pideSoloConfirmar(texto, CANCELACION, DATOS);
        vuelveAPedirElSi({
          texto,
          mensaje: 'Sí',
          anterior: conSuTarjeta(CANCELACION),
          ctx: { ...contextoVacio(), propuesta: CANCELACION },
          confirmarBloqueado: true,
          ahora: Date.parse('2026-12-17T10:00:00Z'),
        });
      }
    }
    expect(Date.now() - antes).toBeLessThan(1500);
  });

  /* «He preparado la cancelación…; ¿la cancelo?»: el modelo lo escribe así a
     menudo, y había que decirle que sí dos veces. */
  it.each([
    [
      RESERVA,
      'Te he preparado el corte de mañana a las 10:00 con Lucía; ¿te lo reservo?',
    ],
    [
      CANCELACION,
      'He preparado la cancelación de tu corte del miércoles a las 10:00; ¿confirmas que la cancele?',
    ],
    [
      CANCELACION_EN,
      'It’s ready for your appointment on Wednesday at 10:00—do you confirm cancelling it?',
    ],
  ])('un punto y coma o una raya acaban la frase', (propuesta, texto) => {
    expect(pideSoloConfirmar(texto, propuesta, DATOS)).toBe(true);
  });

  it.each([
    'Ana tiene hueco a las 12:00; ¿te lo reservo?',
    'Ana is free at 12:00—shall I book it?',
    'Si prefieres a las 12:00; ¿te la reservo?',
    '¿Te la reservo; o prefieres otra hora?',
    'Te he preparado el corte. También hay manicura; ¿te lo reservo?',
  ])('y lo de antes se mira igual: «%s» → no', (texto) => {
    expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(false);
  });

  /* La pregunta va del punto (o el salto de línea) de antes hasta el «?»:
     lo que va delante del «¿» o de una coma también es la pregunta. */
  it('la pregunta empieza en el punto de antes, no en el «¿» ni en la coma', () => {
    expect(
      pideSoloConfirmar(
        'Quieres cancelar la cita de Corte de pelo en Demo Centro el miércoles 23 a las 10:00 con Lucía Fernández, ¿lo confirmas?',
        CANCELACION,
        DATOS,
      ),
    ).toBe(true);
    for (const texto of [
      'Si prefieres a las 12:00, ¿te la reservo?',
      'Para dos personas, ¿te lo reservo?',
      'Y para tu hermano, ¿lo reservo?',
      'If you would rather go on Saturday, shall I book it?',
    ]) {
      expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(false);
    }
  });

  it('lo que ya salió en la conversación cuenta, aunque abra la frase', () => {
    const conocidos = [
      'Ana Ruiz',
      'Demo Centro',
      'Demo Playa',
      'Lucía Fernández',
      'Corte de pelo',
    ];
    expect(
      pideSoloConfirmar(
        'Ana no tenía hueco a esa hora, así que te he preparado el corte con Lucía. ¿Te lo reservo?',
        RESERVA,
        { ...DATOS, conocidos },
      ),
    ).toBe(false);
    expect(
      pideSoloConfirmar(
        'Te he preparado el corte con Lucía en Demo Playa. ¿Te lo reservo?',
        RESERVA,
        { ...DATOS, conocidos },
      ),
    ).toBe(true);
  });

  it('dejarla como está, mantenerla, o una cancelación que no se nombra → no', () => {
    for (const texto of [
      '¿La dejo así?',
      '¿La mantengo?',
      '¿Quieres mantenerla?',
      'Shall I keep it?',
      '¿Lo confirmo?',
    ]) {
      expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(false);
    }
    expect(pideSoloConfirmar('¿Lo dejo reservado?', RESERVA, DATOS)).toBe(
      false,
    );
  });

  it('la hora de acabar (10:30) solo vale dicha como el final', () => {
    /* el corte va de 10:00 a 10:30 */
    for (const texto of [
      '¿Te reservo el corte de mañana a las 10:30 con Lucía?',
      '¿Te reservo el corte de mañana a las 10:30?',
      'Shall I book your haircut tomorrow at 10:30?',
    ]) {
      expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(false);
    }
    for (const texto of [
      '¿Te reservo el corte de mañana a las 10:00 con Lucía?',
      '¿Te reservo el corte de mañana de 10:00 a 10:30 con Lucía?',
      'El corte empieza a las 10:00 y termina a las 10:30. ¿Lo confirmo?',
    ]) {
      expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(true);
    }
  });

  it('otra hora u otro día dicho sin nombrarlo → no', () => {
    for (const texto of [
      'Lucía tiene libre media hora antes. ¿Te lo reservo?',
      'Al día siguiente hay hueco a la misma hora. ¿Te lo reservo?',
      'She is free half an hour earlier. Shall I book it?',
      'The next day she is free at the same time. Shall I book it?',
    ]) {
      expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(false);
    }
  });
});

describe('herramientaObligada', () => {
  const AHORA = Date.parse('2026-12-17T10:00:00Z');
  /* p4: una pedicura con Andrea el viernes a las 16:30 en Estudio Aura,
     o la cancelación del corte del miércoles. La respuesta solo puede
     nombrar lo de su propuesta. */
  const conPropuesta = (tipo: 'RESERVA' | 'CANCELACION' = 'RESERVA') => {
    const ctx = contextoVacio();
    ctx.propuesta =
      tipo === 'RESERVA'
        ? {
            ref: 'p4',
            tipo,
            turno: 3,
            expiraEn: '2026-12-17T10:15:00Z',
            sedeId: 3,
            sede: 'Estudio Aura',
            dia: '2026-12-18',
            hora: '16:30',
            tramos: [tramo('Pedicura', 'Andrea', 25)],
          }
        : { ...CANCELACION, ref: 'p4' };
    return ctx;
  };
  const resumen = {
    texto: 'Pedicura el viernes a las 16:30 con Andrea, 25 €. ¿Lo confirmo?',
    tarjetas: [{ tipo: 'resumen', propuesta: 'p4' }],
  };
  const obligada = (
    texto: string,
    p: Partial<Parameters<typeof herramientaObligada>[0]> = {},
  ) =>
    herramientaObligada({
      texto,
      toque: false,
      ctx: conPropuesta(),
      anterior: resumen,
      mensajeAnterior: 'El viernes a las 16:30',
      ahora: AHORA,
      ...p,
    });

  it('confirmar: un «sí» a secas al resumen o a la cancelación que acaba de ver', () => {
    expect(obligada('Sí, confírmala')).toBe('confirmar');
    expect(obligada('Yes please')).toBe('confirmar');
    expect(
      obligada('Sí, cancélala', {
        ctx: conPropuesta('CANCELACION'),
        anterior: {
          texto: '¿Confirmas la cancelación?',
          tarjetas: [{ tipo: 'cancelacion', propuesta: 'p4' }],
        },
      }),
    ).toBe('confirmar');
    /* «Cliente habitual» solo informa */
    expect(
      obligada('Sí', {
        anterior: {
          ...resumen,
          tarjetas: [{ tipo: 'cliente' }, ...resumen.tarjetas],
        },
      }),
    ).toBe('confirmar');
  });

  it('confirmar no: un toque, otra cosa a la vez, otra tarjeta, otra pregunta o la propuesta caducada', () => {
    expect(obligada('Sí', { toque: true })).toBeNull();
    expect(obligada('Sí, pero a las 11')).toBeNull();
    for (const otra of [
      { tipo: 'extra' },
      { tipo: 'huecos' },
      { tipo: 'opciones' },
      { tipo: 'citas' },
      { tipo: 'sede' },
      { tipo: 'cancelacion', propuesta: 'p3' },
      { tipo: 'resumen', propuesta: 'p3' },
    ]) {
      expect(
        obligada('Sí', {
          anterior: { ...resumen, tarjetas: [...resumen.tarjetas, otra] },
        }),
      ).toBeNull();
    }
    expect(
      obligada('Sí', {
        anterior: { ...resumen, texto: '¿Quieres añadir algo más?' },
      }),
    ).toBeNull();
    expect(
      obligada('Sí', {
        anterior: {
          ...resumen,
          tarjetas: [{ tipo: 'resumen', propuesta: 'p3' }],
        },
      }),
    ).toBeNull();
    expect(
      obligada('Sí', { ahora: Date.parse('2026-12-17T11:00:00Z') }),
    ).toBeNull();
    expect(obligada('Sí', { anterior: null })).toBeNull();
  });

  /* Ronda 8, R7-PUERTA-SI-CLARO: «Cancela mi manicura del lunes» obliga a
     mis_citas, y en el mismo turno se prepara la cancelación: la respuesta
     lleva sus citas y la cancelación. La lista solo informa. */
  it('confirmar: la lista de sus citas junto a la cancelación solo informa', () => {
    const ctx = conPropuesta('CANCELACION');
    const conSusCitas = {
      texto: '¿Confirmas la cancelación?',
      tarjetas: [{ tipo: 'citas' }, { tipo: 'cancelacion', propuesta: 'p4' }],
    };
    for (const si of [
      'Sí, cancélala',
      'Sí',
      'Sí, cancelar',
      'Yes',
      'Confirmo',
      'Sí, gracias',
    ]) {
      expect([si, obligada(si, { ctx, anterior: conSusCitas })]).toEqual([
        si,
        'confirmar',
      ]);
    }
    for (const no of ['ok, gracias', 'ok thanks', 'Gracias', 'Sí, pero']) {
      expect([no, obligada(no, { ctx, anterior: conSusCitas })]).toEqual([
        no,
        null,
      ]);
    }
    /* con algo más que elegir al lado, o junto al resumen de una reserva, no */
    expect(
      obligada('Sí', {
        ctx,
        anterior: {
          ...conSusCitas,
          tarjetas: [...conSusCitas.tarjetas, { tipo: 'huecos' }],
        },
      }),
    ).toBeNull();
    expect(
      obligada('Sí', {
        anterior: {
          ...resumen,
          tarjetas: [{ tipo: 'citas' }, ...resumen.tarjetas],
        },
      }),
    ).toBeNull();
  });

  /* Lo que probó la revisión: con el resumen a la vista, solo un «sí» a
     secas a «¿Confirmas la reserva?» obliga a confirmar. */
  describe('confirmar, como lo probó la revisión', () => {
    const conP2 = (
      tipo: 'RESERVA' | 'CANCELACION',
      expira = AHORA + 600_000,
    ) => {
      const ctx = contextoVacio();
      ctx.propuesta = {
        ...(tipo === 'RESERVA' ? RESERVA : CANCELACION),
        expiraEn: new Date(expira).toISOString(),
      };
      return ctx;
    };
    const conTarjeta = (
      tipo: 'RESERVA' | 'CANCELACION',
      texto: string,
      mas: unknown[] = [],
    ) => ({
      texto,
      tarjetas: [
        {
          tipo: tipo === 'RESERVA' ? 'resumen' : 'cancelacion',
          propuesta: 'p2',
        },
        ...mas,
      ],
    });
    const probar = (
      texto: string,
      ctx: ContextoConversacion,
      anterior: { texto: string; tarjetas: unknown[] },
    ) =>
      herramientaObligada({
        texto,
        toque: false,
        ctx,
        anterior,
        mensajeAnterior: 'El de las 10:00',
        ahora: AHORA,
      });
    const CONFIRMAS =
      'Aquí tienes el resumen: corte con Lucía mañana a las 10:00, 18 €. ¿Confirmas la reserva?';

    it.each(['De acuerdo', 'Claro', 'Vale', 'ok', 'Sure'])(
      '«%s» a «¿Confirmas la reserva?» → confirmar',
      (texto) => {
        expect(
          probar(texto, conP2('RESERVA'), conTarjeta('RESERVA', CONFIRMAS)),
        ).toBe('confirmar');
      },
    );

    it.each([
      'sí, pero a las 11',
      'vale, ¿y el martes?',
      'Sí, con Lucía',
      'sí a las 11',
      'no',
      'vale no',
      'Sí, añádelo',
      'sí, y una manicura',
      'Muy bien, gracias',
      'Perfecto, gracias',
      'Bien',
      'Genial',
      'hecho',
      'Está bien',
      'Fine',
      'Great',
      'Ok, gracias',
      'Thanks',
      'Confirma la cancelación',
    ])('«%s» a «¿Confirmas la reserva?» → nada', (texto) => {
      expect(
        probar(texto, conP2('RESERVA'), conTarjeta('RESERVA', CONFIRMAS)),
      ).toBeNull();
    });

    it.each([
      'Aquí tienes el resumen del corte mañana a las 10:00. ¿Quieres que te reserve también una manicura justo después?',
      'Te he preparado el corte de mañana a las 10:00. ¿Te lo reservo también para tu hijo?',
      'Resumen listo. ¿Te reservo también el sábado a la misma hora?',
      'Aquí está el resumen. ¿Quieres que te recuerde la cita por correo?',
      'Aquí tienes el resumen. Si quieres añadir algo, dímelo.',
      'Te dejo el resumen; Lucía empieza a las 10:00, llega 5 minutos antes.',
      textoTurnoLargo('es'),
      'Mira:',
    ])('«Sí» a «%s» → nada', (anterior) => {
      expect(
        probar('Sí', conP2('RESERVA'), conTarjeta('RESERVA', anterior)),
      ).toBeNull();
    });

    it('un turno cortado por tiempo que dejó el resumen: «vale» u «ok» no confirman', () => {
      for (const [texto, anterior] of [
        ['Vale', textoTurnoLargo('es')],
        ['Ok, gracias', textoTurnoLargo('es')],
        ['ok', textoTurnoLargo('en')],
        ['Vale', 'Mira:'],
      ]) {
        expect(
          probar(texto, conP2('RESERVA'), conTarjeta('RESERVA', anterior)),
        ).toBeNull();
      }
    });

    it('la tarjeta de un extra, la propuesta caducada u otra referencia → nada', () => {
      expect(
        probar(
          'Sí',
          conP2('RESERVA'),
          conTarjeta('RESERVA', '¿Confirmas la reserva?', [{ tipo: 'extra' }]),
        ),
      ).toBeNull();
      expect(
        probar(
          'Sí',
          conP2('RESERVA', AHORA - 1000),
          conTarjeta('RESERVA', '¿Confirmas la reserva?'),
        ),
      ).toBeNull();
      expect(
        probar('Sí', conP2('RESERVA'), {
          texto: '¿Confirmas la reserva?',
          tarjetas: [{ tipo: 'resumen', propuesta: 'p1' }],
        }),
      ).toBeNull();
    });

    it('cancelación: lo que no dice que cancele, o una respuesta que ofrece más', () => {
      const C = conP2('CANCELACION');
      expect(
        probar(
          'Confirmo la cita',
          C,
          conTarjeta(
            'CANCELACION',
            '¿Confirmas que cancele tu corte del miércoles a las 10:00?',
          ),
        ),
      ).toBeNull();
      expect(
        probar(
          'Vale, gracias, mejor la mantengo',
          C,
          conTarjeta('CANCELACION', '¿Confirmas que la cancele?'),
        ),
      ).toBeNull();
      expect(
        probar(
          'Sí',
          C,
          conTarjeta(
            'CANCELACION',
            '¿Confirmas que cancele el corte de las 09:00? La manicura de las 10:30 sigue reservada, ¿quieres que la cancele también?',
          ),
        ),
      ).toBeNull();
      expect(
        probar(
          'Yes, confirm the booking',
          C,
          conTarjeta(
            'CANCELACION',
            'Shall I cancel your haircut on Wednesday at 10:00?',
          ),
        ),
      ).toBeNull();
      expect(
        probar(
          'Confirma la cancelación',
          conP2('RESERVA'),
          conTarjeta(
            'RESERVA',
            'Primero reservamos la nueva a las 12:00 y luego cancelamos la de las 10:00. ¿Confirmas la reserva?',
          ),
        ),
      ).toBeNull();
      /* …y un «sí» claro a la cancelación sí confirma */
      expect(
        probar(
          'Sí, cancélala',
          C,
          conTarjeta('CANCELACION', '¿Confirmas que la cancele?'),
        ),
      ).toBe('confirmar');
    });

    it('con los datos de la propuesta: su servicio, su día y su hora sí; otra hora no', () => {
      const ctx = contextoVacio();
      ctx.propuesta = {
        ...RESERVA,
        expiraEn: new Date(AHORA + 600_000).toISOString(),
      };
      ctx.perfil = {
        nombre: 'Marta',
        idioma: 'es',
        visitas: 0,
        ultimaVisita: null,
        servicioHabitual: null,
        profesionalHabitual: null,
        serviciosQueLeEncantaron: [],
        ciudad: null,
        lat: null,
        lng: null,
        zona: 'Europe/Madrid',
        calculadoEn: '2026-12-17T09:00:00Z',
      };
      expect(
        probar(
          'Vale',
          ctx,
          conTarjeta(
            'RESERVA',
            '¿Te reservo el corte con Lucía mañana a las 10:00, Marta?',
          ),
        ),
      ).toBe('confirmar');
      expect(
        probar(
          'Vale',
          ctx,
          conTarjeta('RESERVA', '¿Te reservo el corte mañana a las 11:00?'),
        ),
      ).toBeNull();
    });
  });

  /* La segunda revisión, con la propuesta entera: solo obliga si la
     respuesta hace una sola pregunta, que solo pide confirmar esa
     propuesta, y nada de lo que dice es de fuera de ella (otra hora, otro
     día, otro servicio, otra persona, otra cita, otra opción) ni la deja
     como está. */
  describe('confirmar: una sola pregunta y nada fuera de la propuesta', () => {
    const conDatos = (
      propuesta: PropuestaGuardada,
      mas: Partial<ContextoConversacion> = {},
      ahora = AHORA,
    ): ContextoConversacion => ({
      ...contextoVacio(),
      perfil: perfilDe('Marta'),
      ...mas,
      propuesta: {
        ...propuesta,
        ref: 'p4',
        expiraEn: new Date(ahora + 600_000).toISOString(),
      },
    });
    /** «Sí» a esa respuesta, que enseñó la tarjeta de la propuesta y nada más. */
    const siA = (
      propuesta: PropuestaGuardada,
      texto: string,
      mas: Partial<ContextoConversacion> = {},
      ahora = AHORA,
    ) =>
      herramientaObligada({
        texto: 'Sí',
        toque: false,
        ctx: conDatos(propuesta, mas, ahora),
        anterior: {
          texto,
          tarjetas: [
            {
              tipo: propuesta.tipo === 'RESERVA' ? 'resumen' : 'cancelacion',
              propuesta: 'p4',
            },
          ],
        },
        mensajeAnterior: null,
        ahora,
      });

    it.each([
      'Te he preparado el corte de pelo para mañana viernes 18 a las 10:00 con Lucía en Demo Playa (18 €). ¿Quieres que lo confirme?',
      'He preparado tu reserva: Corte de pelo, viernes 18 de diciembre a las 10:00 con Lucía Fernández en Demo Playa. Total: 18 €. ¿Confirmo la reserva?',
      'Te he preparado el corte de mañana a las 10:00 con Lucía en Demo Playa, 18 €. ¿Lo confirmo?',
      'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Lo confirmo?',
      'Aquí tienes el resumen. ¿Confirmas la reserva?',
      'Aquí tienes el resumen, ¿te lo confirmo?',
      'Aquí tienes el resumen. ¿Te parece bien que la reserve?',
      'Perfecto, Marta. Te he preparado la cita. ¿La confirmo?',
      'Te lo dejo preparado. ¿Quieres que lo confirme ya?',
      '¿Confirmamos?',
      '¿Reservamos?',
      '¿Quieres confirmar la reserva?',
      '¿Deseas que confirme tu cita?',
      '¿Le confirmo la cita?',
      /* la hora en letra, el día en cifras, su dirección y su precio */
      '¿Te lo reservo a las diez?',
      '¿Te lo reservo a las diez de la mañana?',
      '¿Te reservo el corte el 18/12 a las 10:00?',
      '¿Te reservo el corte en Avenida Antonio Machado 20?',
      '¿Te reservo la cita con Lucía mañana a las 10:00 en Demo Playa por 18 €?',
      /* «18.00 €» no es la hora 18:00 */
      '¿Te la reservo por 18.00 €?',
      "Here's the summary: haircut tomorrow at 10:00 with Lucía at Demo Playa (€18). Shall I confirm it?",
      'Would you like me to book it?',
      'Do you want me to confirm the booking?',
      'Shall I book your haircut for Friday, December 18th at 10am?',
    ])('reserva: «Sí» a «%s» → confirmar', (texto) => {
      expect(siA(RESERVA_CON_DIRECCION, texto)).toBe('confirmar');
    });

    it.each([
      /* la deja como está, o para luego */
      '¿Lo dejo reservado?',
      'Te he preparado el corte de mañana a las 10:00. ¿Lo dejo así?',
      'Te he preparado el corte de mañana a las 10:00. ¿Lo dejo preparado y lo confirmas luego?',
      'Te he preparado el corte de mañana a las 10:00. ¿Lo dejo para más tarde?',
      'Te he preparado el corte de mañana a las 10:00. ¿Lo dejo aquí?',
      'Te he preparado el corte de mañana a las 10:00. ¿Lo dejo pendiente?',
      'Te he preparado el corte de mañana a las 10:00. ¿Lo dejo sin reservar?',
      /* otra hora, otro día u otro profesional en otra frase */
      'Lucía no tiene las 10:00, pero Ana tiene hueco a las 12:00. ¿Te lo reservo?',
      'Te he preparado el corte con Lucía a las 10:00. Ana también podría a las 12:00. ¿Te lo reservo?',
      'Te he preparado el corte de mañana a las 10:00 con Lucía. Ana tiene hueco a las 12:00. ¿Lo confirmo?',
      'Lucía también tiene libre a las 12:00. Si prefieres a las 12:00, ¿te la reservo?',
      'Puedo reservarte a las 12:00 en lugar de a las 10:00. ¿Te lo reservo?',
      'El sábado hay hueco a las 11:00 con Ana. ¿Lo reservo?',
      'A las 10:00 no queda nadie; a las 12:00 sí. ¿Te la reservo?',
      'Ana tiene hueco a las 12:00. ¿Lo confirmo?',
      'Aquí tienes el resumen del corte del viernes a las 10:00. Y para el sábado a la misma hora, ¿te lo reservo?',
      'El viernes está casi lleno. Si te va mejor el lunes, ¿te lo reservo?',
      /* una condición o una opción delante del «¿» */
      'Si prefieres a las 12:00, ¿te la reservo?',
      'Te he preparado el corte de mañana a las 10:00 con Lucía. Si prefieres a las 12:00, ¿te lo reservo a esa hora?',
      'Si quieres, te añado una manicura justo después, ¿te lo reservo todo?',
      'Con una manicura justo después, ¿te lo reservo todo?',
      'Con Ana en vez de Lucía, ¿te lo confirmo?',
      'Te he preparado el corte de mañana a las 10:00 con Lucía. Con Ana en vez de Lucía, ¿te lo confirmo?',
      'En Demo Centro, ¿te lo confirmo?',
      'Para dos personas, ¿te lo reservo?',
      'Y para tu hermano, ¿lo reservo?',
      'If you would rather go on Saturday, shall I book it?',
      /* otro día u otro profesional en la misma pregunta */
      'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Te lo reservo para el lunes?',
      'Te he preparado el corte. ¿Te lo reservo con Ana?',
      /* lo que deja la comprobación de lo que afirma: no pide confirmar */
      'Para no decirte nada equivocado, prefiero repasarlo contigo. ¿Quieres que te enseñe el resumen?',
      'Sigo con lo que has elegido, sin añadir nada más. Si quieres otro servicio, dime cuál y miro si cabe justo después.',
    ])('reserva: «Sí» a «%s» → nada', (texto) => {
      expect(siA(RESERVA_CON_DIRECCION, texto)).toBeNull();
    });

    it.each([
      '¿Confirmas la cancelación?',
      '¿Quieres que la cancele?',
      '¿Procedo con la cancelación?',
      '¿Seguro que quieres cancelar tu cita?',
      '¿Estás segura de que quieres cancelarla?',
      '¿Cancelo tu cita del miércoles 23 a las 9:00?',
      '¿Cancelo tu cita de las nueve?',
      '¿Confirmas que cancele tu corte del miércoles a las 09:00?',
      '¿Confirmas que cancele tu corte del miércoles 23 a las 09:00 con Lucía?',
      'Esta es la cita que se cancelaría: corte de pelo el miércoles 23 a las 09:00 en Demo Playa. ¿Confirmas la cancelación?',
      `${PREPARADA}¿La cancelo?`,
      'Shall I cancel your haircut on Wednesday 23 at 9:00?',
      'Are you sure you want to cancel it?',
      "Can you please confirm that you'd like to cancel this appointment?",
    ])('cancelación: «Sí» a «%s» → confirmar', (texto) => {
      expect(siA(CANCELACION_23, texto)).toBe('confirmar');
    });

    it('cancelación con la fecha guardada en ISO → confirmar', () => {
      const enIso: PropuestaGuardada = {
        ...CANCELACION_23,
        cita: { ...CANCELACION_23.cita!, fecha: '2026-12-23' },
      };
      expect(
        siA(
          enIso,
          '¿Confirmas que cancele tu corte del miércoles a las 09:00?',
        ),
      ).toBe('confirmar');
    });

    it.each([
      /* otra cita suya */
      'Tu manicura de las 10:30 sigue reservada, ¿la cancelo?',
      'Tienes otra cita, la manicura del jueves 24 a las 11:00. ¿La cancelo?',
      'Tu manicura del jueves 24 a las 11:00 también se puede cancelar. ¿Quieres que la cancele?',
      'Tu manicura del jueves 24 a las 11:00 sigue reservada. ¿Quieres que la cancele?',
      `${PREPARADA}Tu manicura de las 10:30 se reservó junto con el corte y sigue reservada, ¿quieres que la cancele?`,
      '¿Confirmas que cancele el corte del miércoles 23 a las 09:00? Tu manicura de las 10:30 sigue reservada, ¿quieres que la cancele?',
      /* cancelar para cambiarla, o cancelar y reservar */
      'Para cambiarla al viernes, ¿la cancelo?',
      '¿Cancelo tu reserva y te la reservo con Lucía?',
      '¿Confirmas la cancelación? ¿O prefieres cambiarla?',
      /* más de una */
      '¿Las cancelo?',
      '¿Cancelo las dos?',
      /* la deja como está o se la queda */
      `${PREPARADA}Tu manicura de las 10:30 sigue reservada, ¿la dejo así?`,
      `${PREPARADA}¿La cancelo o la dejo como está?`,
      `${PREPARADA}¿La dejo como está?`,
      `${PREPARADA}¿Prefieres que la deje como está?`,
      `${PREPARADA}¿La dejo así?`,
      `${PREPARADA}¿O la dejo así?`,
      `${PREPARADA}¿Dejo tu cita como está?`,
      `${PREPARADA}¿Te la dejo reservada?`,
      `${PREPARADA}¿La dejo reservada?`,
      `${PREPARADA}¿Dejo la cita?`,
      `${PREPARADA}¿La mantengo?`,
      `${PREPARADA}¿Quieres mantenerla?`,
      `${PREPARADA}Si lo prefieres, ¿la dejo como está?`,
      `${PREPARADA}¿La dejo para el miércoles 23?`,
      `${PREPARADA}¿Lo dejo así?`,
      `${PREPARADA}¿Lo dejo cancelado?`,
      `${PREPARADA}¿La dejo cancelada?`,
      `${PREPARADA}Si al final puedes ir, ¿la dejo así?`,
      'Shall I keep it?',
      /* no se sabe si confirma la cancelación o la cita */
      `${PREPARADA}¿Confirmas la cita?`,
      `${PREPARADA}¿Confirmas la reserva del miércoles 23?`,
      `${PREPARADA}Tu corte está confirmado. ¿Lo confirmas?`,
      '¿Lo confirmo?',
    ])('cancelación: «Sí» a «%s» → nada', (texto) => {
      expect(siA(CANCELACION_23, texto)).toBeNull();
    });

    /* Lo que ya salió en la conversación (huecos, opciones, sus citas)
       cuenta aunque abra la frase o vaya en minúscula. Si la respuesta
       solo nombra lo de la propuesta, sigue obligando. */
    const conversacion: Partial<ContextoConversacion> = {
      huecos: [
        hueco('10:00'),
        { ...hueco('12:00'), profesionalId: 11, profesional: 'Ana Ruiz' },
      ],
      opciones: [
        {
          ref: 'o1',
          sedeId: 5,
          sede: 'Demo Centro',
          servicioId: 191,
          servicio: 'Corte de pelo',
          precio: '18 €',
        },
        {
          ref: 'o2',
          sedeId: 6,
          sede: 'Demo Playa',
          servicioId: 191,
          servicio: 'Corte de pelo',
          precio: '18 €',
        },
      ],
    };
    const susCitas: Partial<ContextoConversacion> = {
      citas: [
        {
          ref: 'c1',
          id: 40,
          resumen:
            'Corte de pelo en Demo Playa, el miércoles 23 a las 09:00 con Lucía Fernández',
        },
        {
          ref: 'c2',
          id: 41,
          resumen:
            'Balayage en Demo Playa, el miércoles 23 a las 10:30 con Lucía Fernández',
        },
      ],
    };

    it('lo que ya salió en la conversación: nombrarlo quita la obligación', () => {
      expect(
        siA(
          RESERVA_CON_DIRECCION,
          'Ana no tenía hueco a esa hora, así que te he preparado el corte con Lucía. ¿Te lo reservo?',
          conversacion,
        ),
      ).toBeNull();
      expect(
        siA(
          RESERVA_CON_DIRECCION,
          'Te he preparado el corte en Demo Playa, que en el centro no quedaba nada. ¿Te lo reservo?',
          conversacion,
        ),
      ).toBeNull();
      expect(
        siA(
          CANCELACION_23,
          `${PREPARADA}El balayage no se toca. ¿Confirmas la cancelación?`,
          susCitas,
        ),
      ).toBeNull();
    });

    it('lo que ya salió en la conversación: si no lo nombra, sigue obligando', () => {
      expect(
        siA(
          RESERVA_CON_DIRECCION,
          'Te he preparado el corte con Lucía en Demo Playa mañana a las 10:00. ¿Te lo reservo?',
          conversacion,
        ),
      ).toBe('confirmar');
      expect(
        siA(
          RESERVA_CON_DIRECCION,
          'Aquí tienes el resumen: corte con Lucía mañana a las 10:00, 18 €. ¿Confirmas la reserva?',
          conversacion,
        ),
      ).toBe('confirmar');
      expect(
        siA(
          CANCELACION_23,
          '¿Confirmas que cancele tu corte del miércoles 23 a las 09:00 con Lucía?',
          susCitas,
        ),
      ).toBe('confirmar');
      expect(siA(CANCELACION_23, `${PREPARADA}¿La cancelo?`, susCitas)).toBe(
        'confirmar',
      );
    });

    /* Respuestas que dio el asistente de verdad, con su propuesta. */
    const enCentro = (
      servicio: string,
      hora: string,
      importe = 18,
    ): PropuestaGuardada => ({
      ...RESERVA,
      sedeId: 5,
      sede: 'Demo Centro',
      direccion: 'Calle Larios 5, Málaga',
      hora,
      tramos: [tramo(servicio, 'Lucia Fernandez', importe)],
    });
    const corteDelLunes: PropuestaGuardada = {
      ...CANCELACION,
      cita: {
        servicio: 'Corte de pelo',
        sede: 'Demo Centro',
        fecha: 'el lunes 21',
        hora: '09:00',
        profesional: 'Lucía Fernández',
      },
    };

    it.each<[PropuestaGuardada, string]>([
      [
        enCentro('Masaje relajante', '15:30', 45),
        'He preparado la reserva para el masaje relajante con Lucia Fernandez en Demo Centro mañana a las 15:30. El precio es de 45 € y se paga en el local. \n\n¿Confírmala para que la finalize?',
      ],
      [
        enCentro('Corte de pelo', '09:00'),
        'He preparado el resumen de tu reserva:\nServicio: Corte de pelo con Lucia Fernandez\nSede: Demo Centro\nCuándo: mañana a las 09:00\nDirección: Calle Larios 5, Málaga\nPrecio: 18 €\nPago: en el local\n\n¿Confirmas esta reserva?',
      ],
      [
        {
          ...RESERVA,
          hora: '10:30',
          tramos: [tramo('Corte de pelo', 'Paula Gomez')],
        },
        "I have prepared the reservation for a haircut with Paula Gomez at Demo Playa tomorrow at 10:30 AM. The total is 18 €, and you'll pay at the location. \n\nDo you confirm this reservation?",
      ],
      [
        {
          ...RESERVA,
          dia: '2026-12-21',
          hora: '15:30',
          direccion: 'Avenida Antonio Machado 20, Benalmadena',
          tramos: [tramo('Gel manicure', 'Paula Gomez', 25)],
        },
        "I've prepared your reservation for a Gel manicure with Paula Gomez at Demo Playa on Monday, December 21st at 15:30. The total is €25, to be paid at the venue. Do you confirm this reservation?",
      ],
      [
        {
          ...CANCELACION,
          cita: {
            servicio: 'Haircut',
            sede: 'Demo Centro',
            fecha: 'tomorrow',
            hora: '10:30',
            profesional: 'Lucia Fernandez',
          },
        },
        "I've prepared the cancellation for your haircut appointment tomorrow at 10:30 with Lucia Fernandez at Demo Centro. \n\nCan you please confirm that you'd like to cancel this appointment?",
      ],
      [
        corteDelLunes,
        'Quieres cancelar la cita de Corte de pelo en Demo Centro el lunes 21 a las 09:00 con Lucía Fernández, ¿lo confirmas?',
      ],
      [
        corteDelLunes,
        '¿Confirmas que quieres cancelar la cita de corte de pelo el lunes 21 a las 9:00 con Lucía Fernández en Demo Centro?',
      ],
    ])('de verdad: «Sí» a «%s» → confirmar', (propuesta, texto) => {
      expect(siA(propuesta, texto)).toBe('confirmar');
    });

    it('«mañana» pasada la medianoche ya es otro día: no obliga', () => {
      const manicura: PropuestaGuardada = {
        ...enCentro('Manicura semipermanente', '12:00', 25),
        dia: '2026-12-16',
      };
      const texto =
        'He preparado tu reserva para la manicura semipermanente con Lucía Fernández mañana a las 12:00 en Demo Centro, por 25 €. Se paga en el local.\n\n¿Confirmas la reserva?';
      /* las 00:05 del miércoles 16 en Madrid: para ella, mañana es el 17 */
      expect(
        siA(manicura, texto, {}, Date.parse('2026-12-15T23:05:00Z')),
      ).toBeNull();
      /* la noche del martes 15, mañana sí es el 16 */
      expect(siA(manicura, texto, {}, Date.parse('2026-12-15T20:00:00Z'))).toBe(
        'confirmar',
      );
    });

    /* Ronda 7, CONFIRMAR-hora-de-fin: el corte va de 10:00 a 10:30. La hora
       de acabar solo vale dicha como el final; tras «a las» o «at» es la
       hora que se reserva, y un «sí» ahí es a otra hora. */
    const DOS_SERVICIOS: PropuestaGuardada = {
      ...RESERVA_CON_DIRECCION,
      tramos: [
        tramo('Corte de pelo'),
        {
          ...tramo('Manicura semipermanente'),
          inicio: '2026-12-18T09:30:00.000Z',
          fin: '2026-12-18T10:15:00.000Z',
          duracion: 45,
        },
      ],
    };

    it.each([
      [
        RESERVA_CON_DIRECCION,
        '¿Te reservo el corte de mañana a las 10:30 con Lucía?',
      ],
      [RESERVA_CON_DIRECCION, '¿Confirmo tu corte de mañana a las 10:30?'],
      [RESERVA_CON_DIRECCION, '¿Lo reservo para mañana a las 10:30?'],
      [RESERVA_CON_DIRECCION, '¿Te parece bien mañana a las 10:30 con Lucía?'],
      [RESERVA_CON_DIRECCION, 'Shall I book your haircut tomorrow at 10:30?'],
      [
        RESERVA_CON_DIRECCION,
        '¿Quieres que te reserve el corte con Lucía mañana a las 10:30?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Perfecto, Marta. ¿Te reservo el corte de mañana a las 10:30 con Lucía en Demo Playa?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana con Lucía. ¿Te lo reservo a las 10:30?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Te lo reservo a las 10:30?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'He preparado el corte para mañana a las 10:30 con Lucía. ¿Lo confirmo?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte con Lucía para mañana a las 10:30. ¿Lo confirmo?',
      ],
      [
        RESERVA_CON_DIRECCION,
        "I've prepared your haircut with Lucía tomorrow. Shall I book it for 10:30?",
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana a las 10:00 con Lucía. Lucía tiene libre a las 10:30. ¿Te lo reservo?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana a las 10:00 con Lucía, aunque a las 10:30 te lo puede hacer igual. ¿Te lo reservo?',
      ],
      [RESERVA_CON_DIRECCION, 'Lucía tiene libre a las 10:30. ¿Te lo reservo?'],
      [
        RESERVA_CON_DIRECCION,
        '¿Te reservo el corte de mañana a las 11:00 con Lucía?',
      ],
      /* un final que no es el suyo */
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana de 10:30 a 11:00 con Lucía. ¿Te lo reservo?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana a las 10:00 con Lucía; termina a las 11:00. ¿Te lo reservo?',
      ],
      /* con dos servicios, la hora en que acaba la manicura */
      [
        DOS_SERVICIOS,
        '¿Te reservo el corte y la manicura de mañana a las 11:15?',
      ],
      [DOS_SERVICIOS, '¿Te reservo la manicura de mañana a las 11:15?'],
      [
        DOS_SERVICIOS,
        'Te he preparado el corte y la manicura de mañana con Lucía. ¿Te lo reservo a las 11:15?',
      ],
      [
        DOS_SERVICIOS,
        'Te he preparado el corte y la manicura de mañana a las 11:15 con Lucía. ¿Lo confirmo?',
      ],
    ])(
      'la hora de acabar como la que se reserva: «Sí» a «%s» → nada',
      (propuesta, texto) => {
        expect(siA(propuesta, texto)).toBeNull();
      },
    );

    it.each([
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Te lo reservo?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana con Lucía. ¿Te lo reservo a las 10:00?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado la reserva. El corte empieza a las 10:00 y termina a las 10:30. ¿La confirmo?',
      ],
      [
        RESERVA_CON_DIRECCION,
        '¿Te reservo el corte de mañana de 10:00 a 10:30 con Lucía?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana (10:00-10:30) con Lucía. ¿Te lo reservo?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana a las 10:00 con Lucía, hasta las 10:30. ¿Te lo reservo?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana a las 10:00 con Lucía; acaba a las 10:30. ¿Te lo reservo?',
      ],
      [
        RESERVA_CON_DIRECCION,
        'Te he preparado el corte de mañana entre las 10:00 y las 10:30 con Lucía. ¿Te lo reservo?',
      ],
      [
        RESERVA_CON_DIRECCION,
        "I've prepared your haircut with Lucía tomorrow from 10:00 to 10:30. Shall I book it?",
      ],
      [
        RESERVA_CON_DIRECCION,
        "I've prepared your haircut with Lucía tomorrow at 10:00. It ends at 10:30. Shall I book it?",
      ],
      [
        RESERVA_CON_DIRECCION,
        "I've prepared your haircut with Lucía tomorrow at 10:00, until 10:30. Shall I book it?",
      ],
      /* la hora de empezar del segundo servicio es suya */
      [
        DOS_SERVICIOS,
        '¿Te reservo el corte a las 10:00 y la manicura a las 10:30?',
      ],
      [
        DOS_SERVICIOS,
        'Te he preparado el corte de 10:00 a 10:30 y la manicura de 10:30 a 11:15 con Lucía, mañana. ¿Te lo reservo?',
      ],
    ])(
      'la hora de acabar dicha como el final: «Sí» a «%s» → confirmar',
      (propuesta, texto) => {
        expect(siA(propuesta, texto)).toBe('confirmar');
      },
    );

    /* Ronda 8, R7-HORA-DEL-SEGUNDO-SERVICIO: el corte acaba a las 10:30 y
       la manicura empieza a esa hora. Las 10:30 solo son de la manicura
       dichas junto a ella y con las 10:00 también dichas; si no, pueden ser
       la hora de toda la reserva, y el «sí» es a otra hora. */
    it.each([
      /* F-06, F-07 y F-11 de la revisión */
      '¿Te reservo el corte y la manicura para mañana a las 10:30 con Lucía?',
      'Te he preparado el corte de pelo de mañana a las 10:30 con Lucía, y luego la manicura. ¿Lo confirmo?',
      'Te he preparado el corte y la manicura de mañana a las 10:30 con Lucía en Demo Playa. ¿Lo confirmo?',
      'Te he preparado el corte y la manicura con Lucía para mañana a las 11:15. ¿Te lo reservo?',
      /* junto a la manicura, pero sin la hora del corte */
      'Te he preparado el corte y la manicura a las 10:30. ¿Lo confirmo?',
      'Te he preparado el corte con Lucía y la manicura a las 10:30. ¿Lo confirmo?',
      '¿Te reservo para mañana a las 10:30 la manicura y el corte?',
      'Shall I book your haircut and manicure tomorrow at 10:30?',
      "I've prepared your haircut and manicure for tomorrow at 10:30 with Lucía. Shall I book it?",
      /* junto a la manicura, a una hora que no es la suya */
      'Te he preparado la manicura a las 11:00 y el corte a las 10:00. ¿Lo confirmo?',
    ])('ronda 8, dos servicios: «Sí» a «%s» → nada', (texto) => {
      expect(siA(DOS_SERVICIOS, texto)).toBeNull();
    });

    it.each([
      /* P-06, F-14 y F-18 de la revisión */
      'Te he preparado el corte a las 10:00 y la manicura a las 10:30, mañana con Lucía. ¿Te lo reservo?',
      '¿Te reservo el corte de mañana de 10:00 a 10:30 y la manicura de 10:30 a 11:15 con Lucía?',
      'Te he preparado el corte y la manicura de mañana con Lucía, de 10:00 a 11:15. ¿Lo confirmo?',
      'Te he preparado el corte de mañana a las 10:00 con Lucía y la manicura justo después, a las 10:30. ¿Te lo reservo?',
      'Te he preparado el corte con Lucía a las 10:00 y la manicura con Lucía a las 10:30, mañana. ¿Te lo reservo?',
      'Te he preparado el corte y la manicura de mañana a las 10:00 con Lucía. ¿Te lo reservo?',
      'Corte de pelo: 10:00. Manicura semipermanente: 10:30. Mañana con Lucía. ¿Lo confirmo?',
      "I've prepared your haircut tomorrow at 10:00 and your manicure at 10:30 with Lucía. Shall I book it?",
    ])('ronda 8, dos servicios: «Sí» a «%s» → confirmar', (texto) => {
      expect(siA(DOS_SERVICIOS, texto)).toBe('confirmar');
    });

    /* Ronda 7, CONFIRMAR-alternativa-relativa: otra hora u otro día dicho
       sin nombrarlo, en otra frase. */
    const P = 'Te he preparado el corte de mañana a las 10:00 con Lucía. ';
    const PE = "I've prepared your haircut with Lucía tomorrow at 10:00. ";
    const LUCIA_Y_ANA: Partial<ContextoConversacion> = {
      huecos: [
        hueco('10:00'),
        {
          ...hueco('12:00'),
          profesionalId: 11,
          profesional: 'Ana',
          tramos: [tramo('Corte de pelo', 'Ana')],
        },
      ],
      ultimaSede: { id: 6, nombre: 'Demo Playa' },
      ultimoServicio: { id: 191, nombre: 'Corte de pelo' },
    };
    it.each([
      `${P}Lucía tiene libre media hora antes. ¿Te lo reservo?`,
      `${P}Lucía tiene libre una hora después. ¿Te lo reservo?`,
      `${P}Al día siguiente Lucía tiene hueco a la misma hora. ¿Te lo reservo?`,
      `${P}El día siguiente Lucía tiene libre a la misma hora. ¿Te lo reservo?`,
      `${P}Ana puede atenderte un poco después. ¿Te lo reservo?`,
      `${P}Hay otro hueco media hora antes. ¿Te lo reservo?`,
      `${P}Lucía también tiene libre media hora antes. ¿Te lo reservo?`,
      `${P}Lucía tiene libre un poco más tarde. ¿Te lo reservo?`,
      `${P}Más tarde hay más huecos. ¿Te lo reservo?`,
      `${P}Dentro de dos días Lucía tiene la misma hora libre. ¿Te lo reservo?`,
      `${P}Lucía tiene libre 15 minutos más tarde. ¿Te lo reservo?`,
      `${P}Lucía tiene hueco el día anterior. ¿Te lo reservo?`,
      `${PE}She is free half an hour earlier. Shall I book it?`,
      `${PE}She has a slot an hour later. Shall I book it?`,
      `${PE}The next day she is free at the same time. Shall I book it?`,
      `${PE}Ana can see you a bit earlier. Shall I book it?`,
      `${PE}Ana can see you later in the day. Shall I book it?`,
      `${PE}She is also free the day after. Shall I book it?`,
      `${PE}She could do it sooner. Shall I book it?`,
      `${PE}She is free in two days at the same time. Shall I book it?`,
    ])('una alternativa en palabras relativas: «Sí» a «%s» → nada', (texto) => {
      expect(siA(RESERVA_CON_DIRECCION, texto)).toBeNull();
      expect(siA(RESERVA_CON_DIRECCION, texto, LUCIA_Y_ANA)).toBeNull();
    });

    /* Ronda 8, R7-CONSEJO-QUITA-EL-SI: un consejo o un aviso de la cita no
       es otro momento; la misma frase con algo que se ofrece, sí. */
    it.each([
      `${P}Recuerda llegar unos minutos antes. ¿Te lo reservo?`,
      `${P}Te recomiendo llegar 5 minutos antes. ¿Te lo reservo?`,
      `${P}Puedes cancelar gratis hasta 24 horas antes. ¿Lo confirmo?`,
      `${P}Te enviaremos un recordatorio el día antes. ¿Te lo reservo?`,
      `${PE}You'll get a reminder the day before. Shall I book it?`,
      `${PE}Please arrive 10 minutes before. Shall I book it?`,
      `${PE}Please arrive a few minutes early. Shall I book it?`,
    ])('ronda 8, un consejo: «Sí» a «%s» → confirmar', (texto) => {
      expect(siA(RESERVA_CON_DIRECCION, texto)).toBe('confirmar');
    });

    it.each([
      `${P}Lucía tiene hueco media hora antes, si puedes llegar antes. ¿Te lo reservo?`,
      `${P}Si llegas media hora antes, Lucía te puede atender. ¿Te lo reservo?`,
      `${P}Si quieres, puedes llegar media hora antes y Lucía te atiende. ¿Te lo reservo?`,
      `${P}¿Te lo reservo o prefieres llegar media hora antes?`,
      `${PE}If you arrive an hour earlier, she can see you then. Shall I book it?`,
    ])('ronda 8, un consejo que ofrece algo: «Sí» a «%s» → nada', (texto) => {
      expect(siA(RESERVA_CON_DIRECCION, texto)).toBeNull();
      expect(siA(RESERVA_CON_DIRECCION, texto, LUCIA_Y_ANA)).toBeNull();
    });

    it.each([
      `${P}¿Te lo reservo?`,
      `${PE}Shall I book it?`,
      /* «as soon as» no es «sooner»; «la siguiente reserva» no es otro día */
      `${PE}As soon as you say yes, it is booked. Shall I book it?`,
      'He preparado la siguiente reserva: corte de pelo con Lucía en Demo Playa, mañana a las 10:00 por 18 €. ¿Confirmas la reserva?',
    ])('sin otro momento: «Sí» a «%s» → confirmar', (texto) => {
      expect(siA(RESERVA_CON_DIRECCION, texto)).toBe('confirmar');
      expect(siA(RESERVA_CON_DIRECCION, texto, LUCIA_Y_ANA)).toBe('confirmar');
    });

    it('«Sí, y» se quedó a medias: no obliga; «Sí» sí', () => {
      const texto = `${P}¿Te lo reservo?`;
      const responde = (si: string) =>
        herramientaObligada({
          texto: si,
          toque: false,
          ctx: conDatos(RESERVA_CON_DIRECCION),
          anterior: { texto, tarjetas: [{ tipo: 'resumen', propuesta: 'p4' }] },
          mensajeAnterior: null,
          ahora: AHORA,
        });
      for (const si of ['Sí, y', 'ok y', 'Vale, y', 'Yes, and', 'Sí, pero']) {
        expect(responde(si)).toBeNull();
      }
      expect(responde('Sí')).toBe('confirmar');
      expect(responde('Vale, y adelante')).toBe('confirmar');
    });
  });

  it('sugerir_extra: pide añadir un servicio con la hora elegida', () => {
    /* con la reserva preparada */
    expect(obligada('Añádeme también una manicura')).toBe('sugerir_extra');
    /* con un extra ofrecido, o un hueco elegido (antes o ahora) */
    const ctx = contextoVacio();
    ctx.huecos = [
      {
        ref: 'h2',
        sedeId: 3,
        sede: 'Estudio Aura',
        dia: '2026-12-18',
        hora: '09:30',
        profesionalId: 10,
        profesional: 'Andrea',
        tramos: [],
      },
    ];
    const sinPropuesta = { ctx, anterior: null, mensajeAnterior: null };
    expect(
      obligada('Also add a relaxing massage', {
        ...sinPropuesta,
        anterior: {
          texto: '¿Te añado un lavado?',
          tarjetas: [{ tipo: 'extra' }],
        },
      }),
    ).toBe('sugerir_extra');
    expect(
      obligada('Y también una pedicura', {
        ...sinPropuesta,
        mensajeAnterior: 'Quiero el hueco de las 9:30 con Andrea',
      }),
    ).toBe('sugerir_extra');
    expect(
      obligada('A las 9:30, y añádeme también una manicura', sinPropuesta),
    ).toBe('sugerir_extra');
    /* sin hora elegida, nada */
    expect(obligada('Añádeme también una manicura', sinPropuesta)).toBeNull();
    /* no pide un servicio */
    expect(obligada('¿Puedo añadir a mi hija?')).toBeNull();
  });

  it.each([
    'Ponme el hueco de las 11',
    'Pon el turno de las 11:00',
    'Ponme el corte a las 11',
    'Ponme la manicura en vez del corte',
    'Pon la cita a las 11',
    'Ponme el de las 11:30',
    'I would also like the slot at 11',
    'Also, the one at 11 please',
    'Pon el masaje mejor el martes',
    'Añade una nota: llego tarde',
    'Inclúyeme en la lista de espera',
    'Ponle el nombre de mi hija',
    'Pon la reserva a nombre de mi marido',
    'Ponme otra hora',
    'Pon otro día',
    'pon otro profesional',
  ])(
    'sugerir_extra no: «%s» (con un hueco elegido o la reserva preparada)',
    (texto) => {
      const conHueco = contextoVacio();
      conHueco.huecos = ['10:00', '11:00', '11:30'].map((h) => hueco(h));
      expect(
        obligada(texto, {
          ctx: conHueco,
          anterior: null,
          mensajeAnterior: '10:00 con Lucía',
        }),
      ).toBeNull();
      expect(
        obligada(texto, { anterior: null, mensajeAnterior: null }),
      ).toBeNull();
    },
  );

  it('sugerir_extra: «Incluye el lavado» sí; el servicio que ya reserva, no', () => {
    expect(obligada('Incluye el lavado', { anterior: null })).toBe(
      'sugerir_extra',
    );
    const conCorte = contextoVacio();
    conCorte.propuesta = {
      ...RESERVA,
      expiraEn: new Date(AHORA + 600_000).toISOString(),
    };
    expect(
      obligada('Ponme también un corte', { ctx: conCorte, anterior: null }),
    ).toBeNull();
    expect(
      obligada('Añádeme también una manicura', {
        ctx: conCorte,
        anterior: null,
      }),
    ).toBe('sugerir_extra');
  });

  it('mis_citas: pregunta por sus citas o quiere cancelar otra, sin una propuesta delante', () => {
    const libre = {
      ctx: contextoVacio(),
      anterior: null,
      mensajeAnterior: null,
    };
    expect(obligada('¿Me queda alguna cita?', libre)).toBe('mis_citas');
    expect(obligada('Cancélala también', libre)).toBe('mis_citas');
    expect(obligada('Cancela también la manicura', libre)).toBe('mis_citas');
    expect(obligada('Cancélala también')).toBeNull();
    expect(obligada('¿Me queda bien el pelo corto?', libre)).toBeNull();
    expect(obligada('Cancélala también', { ...libre, toque: true })).toBeNull();
    /* «no» con coma, la propuesta que no se ha hecho, o cómo se cancela */
    expect(obligada('No, cancela la manicura', libre)).toBeNull();
    expect(
      obligada('Cancela la reserva que me ibas a hacer', libre),
    ).toBeNull();
    expect(
      obligada('Si no puedo ir, ¿cómo cancelo la cita?', libre),
    ).toBeNull();
  });
});

/* Ronda 9: tras un «no-sí», el modelo vuelve a pedir el «sí» solo con
   texto. Si pide confirmar lo preparado (o confirmar se bloqueó) y no
   ofrece otra cosa, el chat vuelve a preguntar con su tarjeta. Los textos
   son los del chat de verdad (base de datos de desarrollo). */
describe('daVueltasConElSi', () => {
  const AHORA = Date.parse('2026-12-17T10:00:00Z');
  /* No nombra la cancelación y ofrece otra cosa: un «sí» ahí no vale. */
  const MEZCLADA = '¿Confirmas? También puedo buscarte otro hueco.';
  const NUEVA = { ...CANCELACION, ref: 'p3' };
  /** La persona dijo que sí a `alEmpezar`; ahora está preparada `propuesta`. */
  const vueltas = (
    o: Partial<{
      texto: string;
      mensaje: string | null;
      alEmpezar: PropuestaGuardada | null;
      propuesta: PropuestaGuardada | null;
      tarjetas: Array<{ tipo: string; propuesta?: string }>;
      anterior: { texto: string | null; tarjetas: unknown } | null;
      confirmarBloqueado: boolean;
      ahora: number;
    }> = {},
  ) => {
    const alEmpezar = o.alEmpezar === undefined ? CANCELACION : o.alEmpezar;
    const propuesta = o.propuesta === undefined ? NUEVA : o.propuesta;
    const ctx = contextoVacio();
    ctx.propuesta = propuesta;
    ctx.perfil = perfilDe('Marta');
    const suya =
      propuesta?.tipo === 'RESERVA'
        ? { tipo: 'resumen', propuesta: propuesta.ref }
        : { tipo: 'cancelacion', propuesta: propuesta?.ref };
    return daVueltasConElSi({
      texto: o.texto ?? MEZCLADA,
      tarjetas: o.tarjetas ?? [suya],
      mensaje: o.mensaje === undefined ? 'Sí' : o.mensaje,
      anterior: o.anterior === undefined ? conSuTarjeta(alEmpezar) : o.anterior,
      alEmpezar,
      ctx,
      confirmarBloqueado: o.confirmarBloqueado ?? false,
      ahora: o.ahora ?? AHORA,
    });
  };

  it('dijo que sí, la prepara otra vez y pregunta de una forma a la que otro «sí» no vale', () => {
    expect(vueltas()).toBe(true);
    expect(vueltas({ mensaje: 'yes', texto: 'Do you confirm?' })).toBe(true);
    /* con sus citas al lado, o sin su tarjeta */
    expect(
      vueltas({
        tarjetas: [{ tipo: 'citas' }, { tipo: 'cancelacion', propuesta: 'p3' }],
      }),
    ).toBe(true);
    /* sin la suya, si solo pregunta por ella: sin tarjeta, el «sí» no vale */
    expect(
      vueltas({ texto: '¿La cancelo?', tarjetas: [{ tipo: 'citas' }] }),
    ).toBe(true);
    /* sin preguntar, si enseña la suya o confirmar se bloqueó */
    const callada = { texto: 'Sigue pendiente.' };
    expect(vueltas(callada)).toBe(true);
    expect(vueltas({ ...callada, tarjetas: [] })).toBe(false);
    expect(
      vueltas({ ...callada, tarjetas: [], confirmarBloqueado: true }),
    ).toBe(true);
  });

  it('una reserva: la misma sede, día, hora, servicios y profesional', () => {
    const otraVez = { ...RESERVA, ref: 'p3' };
    const de = (propuesta: PropuestaGuardada) =>
      vueltas({ alEmpezar: RESERVA, propuesta });
    expect(de(otraVez)).toBe(true);
    expect(de({ ...otraVez, hora: '11:00' })).toBe(false);
    expect(de({ ...otraVez, dia: '2026-12-19' })).toBe(false);
    expect(de({ ...otraVez, sedeId: 7 })).toBe(false);
    expect(
      de({
        ...otraVez,
        tramos: [{ ...RESERVA.tramos![0], profesionalId: 99 }],
      }),
    ).toBe(false);
  });

  it.each([
    ['ya la pregunta bien', { texto: '¿La cancelo?' }],
    [
      'ni la pide ni la enseña',
      { texto: 'Claro. ¿Te busco otro hueco?', tarjetas: [] },
    ],
    ['no dijo que sí', { mensaje: 'ok, gracias' }],
    ['dijo que sí a otra cosa', { mensaje: 'Sí, pero a las 11' }],
    ['pulsó un botón', { mensaje: null }],
    ['no esperaba nada', { alEmpezar: null }],
    ['ya no espera nada', { propuesta: null }],
    ['ahora es otra cita', { propuesta: { ...NUEVA, citaId: 41 } }],
    ['ahora es una reserva', { propuesta: { ...RESERVA, ref: 'p3' } }],
    ['caducó', { ahora: Date.parse('2026-12-17T10:16:00Z') }],
    [
      'enseña también huecos',
      {
        tarjetas: [
          { tipo: 'cancelacion', propuesta: 'p3' },
          { tipo: 'huecos' },
        ],
      },
    ],
    /* «No, déjala» → «¿Te ayudo con algo más?» → «Sí»: ponerle aquí «¿La
       cancelo?» se llevaba la respuesta buena, y el siguiente «sí» cancelaba
       lo que acababa de rechazar. Aunque el modelo llame a confirmar. */
    [
      'el «sí» era a otra pregunta',
      {
        anterior: {
          texto: 'De acuerdo, la dejo como está. ¿Te ayudo con algo más?',
          tarjetas: [],
        },
        confirmarBloqueado: true,
        texto:
          'Claro, dime qué necesitas: ¿quieres reservar otro servicio o ver tus citas?',
        tarjetas: [],
      },
    ],
    [
      'pidió ver sus citas',
      {
        anterior: {
          texto: '¿Quieres que te enseñe tus citas?',
          tarjetas: [],
        },
        texto: 'Aquí las tienes. Dime si quieres cambiar o cancelar alguna.',
        tarjetas: [{ tipo: 'citas' }],
      },
    ],
    [
      'habla de otra reserva',
      {
        texto: 'El más barato es Aqua Zen, 30 euros. ¿Quieres reservarlo?',
        tarjetas: [],
      },
    ],
  ])('no, si %s', (_, o) => {
    expect(vueltas(o)).toBe(false);
  });

  /* Segunda revisión del 30/12/2026: el «sí» era a otra pregunta, el modelo
     llamó a confirmar por error y el servidor le puso delante lo que acababa
     de rechazar. El siguiente «Sí» lo ejecutaba. */
  it.each([
    ['corrige cuál', '¿Cancelo la manicura semipermanente de las 10:30?'],
    ['corrige cuál, sin tarjeta', 'De acuerdo, la manicura. ¿La cancelo?'],
    ['se la queda', '¿Quieres mantener tu cita del miércoles 23 a las 10:00?'],
    ['quiere otro día', 'Habría que reservar otra. ¿Busco un hueco?'],
    ['quiere el mensaje', 'No he avisado al salón. ¿Te escribo el mensaje?'],
    ['quiere el teléfono', '¿Quieres que te enseñe su teléfono?'],
    ['no había nada', null],
  ])('no, si contestaba a otra cosa: %s', (_, texto) => {
    for (const respuesta of [
      '¿Confirmas que la cancele?',
      '¿Cancelo la manicura semipermanente de las 10:30?',
      'Claro, dime.',
      'Perfecto, tu cita sigue en pie.',
    ]) {
      expect(
        vueltas({
          anterior: { texto, tarjetas: [{ tipo: 'citas' }] },
          texto: respuesta,
          tarjetas: [],
          confirmarBloqueado: true,
        }),
      ).toBe(false);
    }
  });

  it('sí, si la de antes la pedía solo con texto', () => {
    expect(
      vueltas({
        anterior: { texto: '¿Confirmas que la cancele?', tarjetas: [] },
        texto: '¿La cancelo?',
        tarjetas: [],
        confirmarBloqueado: true,
      }),
    ).toBe(true);
  });
});

describe('yaNoVaConEso', () => {
  const yaNo = (
    mensaje: string | null,
    anterior: { texto: string | null; tarjetas: unknown } | null,
    propuesta: PropuestaGuardada | null = CANCELACION,
  ) => {
    const ctx = contextoVacio();
    ctx.propuesta = propuesta;
    ctx.perfil = perfilDe('Marta');
    return yaNoVaConEso({ mensaje, anterior, ctx });
  };
  const DIME_CUAL = { texto: 'Dime qué cita quieres cancelar.', tarjetas: [] };

  it('la acaba de descartar', () => {
    const conElla = conSuTarjeta(CANCELACION);
    expect(yaNo('Esa no, la otra', conElla)).toBe(true);
    expect(yaNo('No, la de la manicura', conElla)).toBe(true);
    expect(yaNo('Sí', conElla)).toBe(false);
    expect(yaNo('¿Y cuánto cuesta?', conElla)).toBe(false);
  });

  it('su «sí» contestaba a otra cosa', () => {
    expect(yaNo('Sí', DIME_CUAL)).toBe(true);
    expect(yaNo('Yes', { texto: 'Which one?', tarjetas: [] })).toBe(true);
    /* se le pedía justo eso, aunque sin la tarjeta */
    expect(yaNo('Sí', { texto: '¿La cancelo?', tarjetas: [] })).toBe(false);
    /* pregunta por ella: no la ha dejado */
    expect(yaNo('¿Ya está cancelada?', DIME_CUAL)).toBe(false);
  });

  it('sin propuesta, con un botón o sin saber a qué contestaba, no', () => {
    expect(yaNo('No, déjala', DIME_CUAL, null)).toBe(false);
    expect(yaNo(null, DIME_CUAL)).toBe(false);
    expect(yaNo('Sí', null)).toBe(false);
  });
});

describe('vuelveAPedirElSi', () => {
  const AHORA = Date.parse('2026-12-17T10:00:00Z');
  /* El corte de mañana a las 10:00 con Lucía Fernández en Demo Playa, o
     la cancelación del corte del miércoles 23 a las 10:00. */
  const conPropuesta = (
    p: PropuestaGuardada = RESERVA,
  ): ContextoConversacion => {
    const ctx = contextoVacio();
    ctx.propuesta = p;
    ctx.perfil = perfilDe('Marta');
    ctx.huecos = [
      {
        ref: 'h2',
        sedeId: 6,
        sede: 'Demo Playa',
        dia: '2026-12-18',
        hora: '12:00',
        profesionalId: 11,
        profesional: 'Ana',
        tramos: [],
      },
    ];
    return ctx;
  };
  /* Lo que escribió la persona: cortesía sola, salvo que se diga otra cosa. */
  const vuelve = (
    texto: string,
    confirmarBloqueado = false,
    p: PropuestaGuardada = RESERVA,
    mensaje: string | null = 'ok, gracias',
    anterior: { texto: string | null; tarjetas: unknown } | null = conSuTarjeta(
      p,
    ),
  ) =>
    vuelveAPedirElSi({
      texto,
      mensaje,
      anterior,
      ctx: conPropuesta(p),
      confirmarBloqueado,
      ahora: AHORA,
    });

  it.each([
    'Para confirmar la reserva, por favor, dime "sí" o "confírmala".',
    '¡Genial! Para confirmar la reserva, por favor, dime «sí» o «confírmala».',
    'Parece que no me has confirmado explícitamente la reserva. Por favor, dime "sí" para confirmar la reserva para el corte de pelo con Lucía Fernández en Demo Playa mañana a las 10:00.',
    'Para confirmar la reserva, necesito que me digas "sí" o que confirmes de forma clara. ¿Confirmas la reserva para el corte de pelo con Lucía Fernández mañana a las 10:00?',
    'Son 18 €. ¿Lo confirmo?',
    'Let me know if you want me to book it.',
    'Please confirm if you would like me to finalize this reservation.',
  ])('pide confirmar la reserva: «%s»', (texto) => {
    expect(vuelve(texto)).toBe(true);
  });

  it('solo si contestaba a ella: su «sí» a otra pregunta no la trae de vuelta', () => {
    const tras = (anterior: { texto: string; tarjetas: unknown }) =>
      vuelve('¿La cancelo?', false, CANCELACION, 'Sí', anterior);
    expect(tras(conSuTarjeta(CANCELACION))).toBe(true);
    expect(tras({ texto: '¿Te ayudo con algo más?', tarjetas: [] })).toBe(
      false,
    );
  });

  it.each([
    'Necesito que confirmes la cancelación diciendo algo como "sí" o "confírmala". ¿Lo haces?',
    'Necesito que me confirmes de manera explícita para cancelar la cita del miércoles. Por favor, responde con un "sí" o "confírmala". ¿Lo haces?',
  ])('pide confirmar la cancelación: «%s»', (texto) => {
    expect(vuelve(texto, false, CANCELACION)).toBe(true);
  });

  it('la pide junto a lo de un mensaje para otra persona', () => {
    for (const texto of [
      '¿Confirmas la cancelación? No puedo avisar al salón, pero puedo redactarte un mensaje.',
      'Do you confirm the cancellation? I can’t contact your husband for you, but I can draft a message for you to send.',
    ]) {
      expect(vuelve(texto, false, CANCELACION, 'Sí')).toBe(true);
    }
  });

  it('con un «sí» claro y confirmar bloqueado en este turno, aunque no lo pida', () => {
    expect(vuelve('¡De nada!', true, RESERVA, 'Sí')).toBe(true);
    expect(vuelve('De acuerdo.', true, RESERVA, 'Sí, gracias')).toBe(true);
    expect(vuelve('De acuerdo.', true, CANCELACION, 'Sí, cancélala')).toBe(
      true,
    );
    expect(vuelve('¡De nada!', false, RESERVA, 'Sí')).toBe(false);
  });

  /* Ronda 10: tras cortesía sola, la respuesta tiene que pedir el «sí».
     Un «¡De nada!» es una respuesta buena a «ok, gracias», aunque
     confirmar se bloqueara. */
  it('tras cortesía sola, un «¡De nada!» que no pide nada se queda', () => {
    expect(vuelve('¡De nada! Que tengas un buen día.', true)).toBe(false);
    expect(vuelve('¡De nada!', false)).toBe(false);
  });

  /* Ronda 10: solo tras cortesía sola o un «sí» claro. Un «no», «lo
     pienso», un cambio, otra petición o una pregunta dejan la respuesta
     del modelo como está, aunque pida confirmar (en la revisión, C*, K*,
     N*, Q* y X*). */
  it.each([
    'No, gracias',
    'no',
    'nope',
    'No thanks',
    'vale, lo pienso',
    'luego',
    'let me think',
    "ok, I'll think about it",
    'Déjalo, gracias',
    'Sí, pero a las 11',
    'Mejor el sábado',
    'Mejor con Ana',
    'Sí, pero sin la manicura',
    'Sí, pero solo el corte',
    'Sí, y una manicura',
    'Sí, y',
    'Yes, but at 11',
    'Can we do Saturday instead?',
    '¿Cuánto cuesta?',
    'Cancela mi corte del miércoles',
    'Y quiero reservar otro corte',
    'ok, a las 11',
    'gracias, pero con Ana',
    'perfecto, el sábado',
  ])('no, si escribió «%s»', (mensaje) => {
    for (const bloqueado of [true, false]) {
      expect(
        vuelve(
          'Para confirmar la reserva, dime "sí".',
          bloqueado,
          RESERVA,
          mensaje,
        ),
      ).toBe(false);
      expect(vuelve('¿Lo confirmo?', bloqueado, RESERVA, mensaje)).toBe(false);
    }
  });

  it('no, si pulsó un botón', () => {
    expect(
      vuelve('Para confirmar la reserva, dime "sí".', true, RESERVA, null),
    ).toBe(false);
  });

  /* Ronda 10: la cortesía es una lista cerrada. */
  it.each([
    'ok, gracias',
    'Ok gracias 😊',
    'perfecto',
    'muchas gracias!!',
    'vale, muy bien',
    'de acuerdo, entendido',
    'genial, gracias',
    'ok thanks',
    'Thank you!',
    'great, sounds good',
    'got it, cool 👍',
    'alright',
  ])('cortesía sola: «%s»', (mensaje) => {
    expect(esCortesiaSola(mensaje)).toBe(true);
  });

  it.each([
    'no, gracias',
    'nope',
    'ok?',
    'gracias, lo pienso',
    'ok, luego',
    'ok, a las 11',
    'perfecto, con Ana',
    'great, but instead on Saturday',
    'thanks, let me think',
    'Sí, gracias',
    '👍',
    '',
  ])('no es cortesía sola: «%s»', (mensaje) => {
    expect(esCortesiaSola(mensaje)).toBe(false);
  });

  /* Ronda 10: decir que no lo hace no es pedir el «sí». */
  it.each([
    'De acuerdo, no confirmo la reserva. Si necesitas algo más, aquí estoy.',
    'Vale, no la reservo. ¿Algo más?',
    "No problem, I won't confirm the booking.",
    "Okay, I don't book it then. Anything else?",
    'Sin problema. Si decides confirmarla, solo dime "sí".',
    "No problem! Let me know if you'd like me to book it.",
  ])('no, si la respuesta lo niega o lo deja para luego: «%s»', (texto) => {
    expect(vuelve(texto, false)).toBe(false);
  });

  /* Ronda 10: tras cortesía sola sin bloqueo, la pregunta tiene que ser
     del tipo de la propuesta. */
  it('tras cortesía sola, pedir cancelar no vale para una reserva ni reservar para una cancelación', () => {
    expect(vuelve('Para cancelarla, dime "sí".', false, RESERVA)).toBe(false);
    expect(vuelve('Para cancelarla, dime "sí".', false, CANCELACION)).toBe(
      true,
    );
    expect(vuelve('¿Te lo reservo?', false, CANCELACION)).toBe(false);
  });

  it.each([
    /* otra hora, otro día, otra profesional, otra opción */
    'Si lo prefieres, te busco otra hora. ¿Te miro a las 11:00?',
    '¿Quieres que lo pase al viernes 19?',
    '¿Te la reservo con Ana?',
    '¿Confirmo la reserva o prefieres otro día?',
    'Dime "sí" o "no".',
    /* lo deja para luego */
    'Claro, tómate tu tiempo. Cuando quieras confirmarla, dímelo.',
    'Of course, take your time.',
  ])('no, si ofrece otra cosa o lo deja para luego: «%s»', (texto) => {
    expect(vuelve(texto, true)).toBe(false);
  });

  it('no, sin propuesta viva', () => {
    expect(
      vuelveAPedirElSi({
        texto: 'Dime "sí" para confirmarla.',
        mensaje: 'ok, gracias',
        anterior: conSuTarjeta(RESERVA),
        ctx: contextoVacio(),
        confirmarBloqueado: true,
        ahora: AHORA,
      }),
    ).toBe(false);
    expect(
      vuelveAPedirElSi({
        texto: 'Dime "sí" para confirmarla.',
        mensaje: 'ok, gracias',
        anterior: conSuTarjeta(RESERVA),
        ctx: conPropuesta(),
        confirmarBloqueado: true,
        ahora: Date.parse('2026-12-17T10:16:00Z'),
      }),
    ).toBe(false);
  });

  it('no, si no pide nada', () => {
    expect(vuelve('Claro, tómate tu tiempo.')).toBe(false);
    expect(vuelve('El corte dura 30 minutos.')).toBe(false);
  });
});

/* Ronda 9: la cortesía dentro o alrededor de la única pregunta no la
   cambia («¿Confírmala, por favor?», conversación dcd2ba5b de la base de
   datos de desarrollo). Lo que ofrece o nombra otra cosa sigue sin
   contar. */
describe('pideSoloConfirmar · con cortesía', () => {
  it.each([
    'He preparado la reserva para un corte de pelo con Lucía Fernández en Demo Playa mañana a las 10:00, por un total de 18 €. El pago se realizará en el local. ¿Confírmala, por favor?',
    '¿Confírmala, por favor?',
    '¿Me la confirmas, porfa?',
    'Por favor, ¿la confirmo?',
    '¿Puedes confirmarla, por favor?',
    '¿Podrías confirmar la reserva?',
    'Can you please confirm it?',
    'Could you kindly confirm the booking?',
    'Would you mind confirming it?',
  ])('cuenta: «%s»', (texto) => {
    expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(true);
  });

  it('en una cancelación, si la nombra', () => {
    expect(
      pideSoloConfirmar(
        '¿Confirmas la cancelación, por favor?',
        CANCELACION,
        DATOS,
      ),
    ).toBe(true);
  });

  it.each([
    '¿Confírmala, por favor, o prefieres otra hora?',
    '¿Confírmala a las 11:00, por favor?',
    '¿Me confirmas, por favor, si la quieres con Ana?',
    'Por favor, ¿la confirmo para el sábado?',
    'Could you please confirm it, or would you prefer another time?',
  ])('no cuenta si ofrece o nombra otra cosa: «%s»', (texto) => {
    expect(pideSoloConfirmar(texto, RESERVA, DATOS)).toBe(false);
  });
});

/* Ronda 9 (R8-NOMBRE-DEL-CLIENTE-CANCELA-OTRA): el nombre de la persona
   solo es de la propuesta cuando se le habla a ella. «Tu cita con Ana»
   es otra persona, aunque ella también se llame Ana. */
describe('pideSoloConfirmar · el nombre de la persona', () => {
  const ANA = { hoy: '2026-12-17', nombre: 'Ana' };
  /* sus citas: el corte con Lucía Fernández y la manicura con Ana */
  const ANA_CON_CITAS = {
    ...ANA,
    conocidos: [
      'Corte de pelo en Demo Centro, el miércoles 23 a las 10:00 con Lucía Fernández',
      'Manicura semipermanente en Demo Centro, el miércoles 23 a las 10:30 con Ana',
    ],
  };

  it.each([
    'Ana, ¿te la reservo?',
    '¡Perfecto, Ana! ¿Te la reservo?',
    'Genial, Ana. ¿Lo confirmo?',
    '¿Te la reservo, Ana?',
    '¿Lo confirmo, ana?',
  ])('se le habla a ella: «%s» cuenta', (texto) => {
    expect(pideSoloConfirmar(texto, RESERVA, ANA)).toBe(true);
  });

  it.each([
    '¿Te la reservo con Ana?',
    '¿Lo confirmo para Ana?',
    'Shall I book it with Ana?',
    '¿Confirmo la cita de Ana?',
  ])('es otra persona: «%s» no cuenta', (texto) => {
    expect(pideSoloConfirmar(texto, RESERVA, ANA)).toBe(false);
  });

  it.each([
    '¿Confirmas la cancelación de tu cita con Ana?',
    'He preparado la cancelación de tu cita con Ana. ¿La cancelo?',
    '¿Cancelo tu cita de Ana?',
  ])('cancelación: «%s» no cuenta si la cita es con Lucía', (texto) => {
    expect(pideSoloConfirmar(texto, CANCELACION, ANA)).toBe(false);
    expect(pideSoloConfirmar(texto, CANCELACION, ANA_CON_CITAS)).toBe(false);
  });

  it('si también es el nombre de la profesional de otra cita, ni hablándole a ella cuenta', () => {
    expect(
      pideSoloConfirmar('¿La cancelo, Ana?', CANCELACION, ANA_CON_CITAS),
    ).toBe(false);
    expect(pideSoloConfirmar('¿La cancelo, Ana?', CANCELACION, ANA)).toBe(true);
  });

  it('la profesional de la propuesta se puede nombrar aunque se llame como ella', () => {
    const conLucia = { hoy: '2026-12-17', nombre: 'Lucía' };
    expect(
      pideSoloConfirmar(
        '¿Confirmas la cancelación de tu cita con Lucía Fernández?',
        CANCELACION,
        conLucia,
      ),
    ).toBe(true);
  });
});
