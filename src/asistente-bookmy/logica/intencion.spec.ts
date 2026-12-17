import { contextoVacio } from './memoria';
import {
  esSoloUnSi,
  herramientaObligada,
  pideAnadir,
  pideSoloConfirmar,
  pideSusCitas,
} from './intencion';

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
    ['Y una manicura también, ¿cuánto sería?', 'manicura'],
    ['Also add a relaxing massage', 'relaxing massage'],
    ['Add a beard trim please', 'beard trim'],
    ['I also want a manicure', 'manicure'],
    ['And a pedicure too', 'pedicure'],
    ['Can you add a haircut after?', 'haircut'],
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
    /* no es añadir */
    'Sí, añádelo',
    'Busca también una peluquería',
    'pon la de las 10',
    'No añadas nada',
    'Quiero una manicura',
    '',
  ])('«%s» → nada', (texto) => {
    expect(pideAnadir(texto)).toBeNull();
  });
});

describe('esSoloUnSi', () => {
  it.each([
    ['Sí', 'RESERVA'],
    ['sí, confírmala', 'RESERVA'],
    ['Vale, adelante', 'RESERVA'],
    ['ok', 'RESERVA'],
    ['Perfecto, resérvala', 'RESERVA'],
    ['De acuerdo', 'RESERVA'],
    ['Sí, por favor', 'RESERVA'],
    ['Confirmo', 'RESERVA'],
    ['Yes please', 'RESERVA'],
    ['Sure, go ahead', 'RESERVA'],
    ['Sí, cancélala', 'CANCELACION'],
    ['Yes, cancel it', 'CANCELACION'],
  ] as const)('«%s» (%s) → sí', (texto, tipo) => {
    expect(esSoloUnSi(texto, tipo)).toBe(true);
  });

  it.each([
    /* «cancélala» no es un «sí» a una reserva */
    ['Sí, cancélala', 'RESERVA'],
    ['Sí pero a las 11', 'RESERVA'],
    ['Sí, el viernes', 'RESERVA'],
    ['Sí, y añade una manicura', 'RESERVA'],
    ['¿Sí?', 'RESERVA'],
    ['Gracias', 'RESERVA'],
    ['No', 'RESERVA'],
    ['Claro que sí, muchas gracias', 'RESERVA'],
  ] as const)('«%s» (%s) → no', (texto, tipo) => {
    expect(esSoloUnSi(texto, tipo)).toBe(false);
  });
});

describe('pideSoloConfirmar', () => {
  it.each([
    'Te lo dejo preparado: manicura el viernes a las 16:30. ¿Lo confirmo?',
    '¿Confirmas la cancelación?',
    '¿Te la reservo?',
    'Shall I book it?',
    'Is that OK?',
    /* sin pregunta: un «sí» solo puede ir a la propuesta */
    'Aquí tienes el resumen.',
    null,
  ])('«%s» → sí', (texto) => {
    expect(pideSoloConfirmar(texto)).toBe(true);
  });

  it.each([
    '¿Quieres añadir algo más?',
    '¿Lo confirmo o prefieres otra hora?',
    '¿Prefieres otra hora?',
    'Would you like to add anything else?',
    /* una de sus preguntas no es la de confirmar */
    '¿Te va bien? ¿Lo confirmo?',
  ])('«%s» → no', (texto) => {
    expect(pideSoloConfirmar(texto)).toBe(false);
  });
});

describe('herramientaObligada', () => {
  const AHORA = Date.parse('2026-12-17T10:00:00Z');
  const conPropuesta = (tipo: 'RESERVA' | 'CANCELACION' = 'RESERVA') => {
    const ctx = contextoVacio();
    ctx.propuesta = {
      ref: 'p4',
      tipo,
      turno: 3,
      expiraEn: '2026-12-17T10:15:00Z',
    };
    return ctx;
  };
  const resumen = {
    texto: 'Manicura el viernes a las 16:30 con Andrea, 25 €. ¿Lo confirmo?',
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
  });

  it('confirmar no: un toque, otra cosa a la vez, otra tarjeta, otra pregunta o la propuesta caducada', () => {
    expect(obligada('Sí', { toque: true })).toBeNull();
    expect(obligada('Sí, pero a las 11')).toBeNull();
    expect(
      obligada('Sí', {
        anterior: {
          ...resumen,
          tarjetas: [...resumen.tarjetas, { tipo: 'extra' }],
        },
      }),
    ).toBeNull();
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
  });
});
