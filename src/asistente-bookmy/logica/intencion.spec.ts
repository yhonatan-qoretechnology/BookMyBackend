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
  esSoloUnSi,
  herramientaObligada,
  pideAnadir,
  pideSoloConfirmar,
  pideSusCitas,
  vuelveAPedirElSi,
  esCortesiaSola,
} from './intencion';

/* Una reserva preparada (corte mañana a las 10:00 con Lucía en Demo
   Playa, hoy es jueves 17) y una cancelación (el corte del miércoles). */
const tramo = (
  servicio: string,
  profesional = 'Lucía Fernández',
): TramoGuardado => ({
  servicioId: 191,
  servicio,
  profesionalId: 9,
  profesional,
  inicio: '2026-12-18T09:00:00.000Z',
  fin: '2026-12-18T09:30:00.000Z',
  duracion: 30,
  importe: 18,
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
    '¿Cancelo tu cita del miércoles por la mañana?',
  ])('cancelación: «%s» → sí', (texto) => {
    expect(pideSoloConfirmar(texto, CANCELACION, DATOS)).toBe(true);
  });

  it('cancelación en inglés: «Shall I cancel your appointment on Wednesday at 10:00?» → sí', () => {
    expect(
      pideSoloConfirmar(
        'Shall I cancel your appointment on Wednesday at 10:00?',
        CANCELACION_EN,
        DATOS,
      ),
    ).toBe(true);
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
            tramos: [tramo('Pedicura', 'Andrea')],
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
      /* la pregunta no nombra la cancelación */
      `${PREPARADA}¿Lo confirmo?`,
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
      profesional = 'Lucia Fernandez',
    ): PropuestaGuardada => ({
      ...RESERVA,
      sedeId: 5,
      sede: 'Demo Centro',
      direccion: 'Calle Larios 5, Málaga',
      hora,
      tramos: [tramo(servicio, profesional)],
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
        enCentro('Masaje relajante', '15:30'),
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
          tramos: [tramo('Gel manicure', 'Paula Gomez')],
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
        ...enCentro('Manicura semipermanente', '12:00'),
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
  ) =>
    vuelveAPedirElSi({
      texto,
      mensaje,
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

  it.each([
    'Necesito que confirmes la cancelación diciendo algo como "sí" o "confírmala". ¿Lo haces?',
    'Necesito que me confirmes de manera explícita para cancelar la cita del miércoles. Por favor, responde con un "sí" o "confírmala". ¿Lo haces?',
  ])('pide confirmar la cancelación: «%s»', (texto) => {
    expect(vuelve(texto, false, CANCELACION)).toBe(true);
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
        ctx: contextoVacio(),
        confirmarBloqueado: true,
        ahora: AHORA,
      }),
    ).toBe(false);
    expect(
      vuelveAPedirElSi({
        texto: 'Dime "sí" para confirmarla.',
        mensaje: 'ok, gracias',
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
