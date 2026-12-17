import {
  Afirmacion,
  afirmacionesDe,
  afirmacionSinRespaldo,
  DatosDeReserva,
  diceQueEsPrueba,
  importesEn,
  notaDeRevision,
  Respaldo,
  textoSinRespaldo,
} from './afirmaciones';
import { formatearPrecio } from './formato';

const nada: Respaldo = {
  tarjetas: new Set(),
  pendiente: null,
  ejecutada: null,
};
const con = (cambios: Partial<Respaldo>): Respaldo => ({ ...nada, ...cambios });

/** Los datos de una reserva: cada servicio a su hora, sus importes y el total. */
const datos = (
  citas: Array<[string, string]>,
  importes: number[],
  otros: Partial<DatosDeReserva> = {},
): DatosDeReserva => ({
  citas: citas.map(([servicio, hora]) => ({ servicio, hora })),
  importes,
  total: null,
  dia: null,
  fecha: null,
  sede: null,
  ...otros,
});
/* El corte de 18 € del viernes 18 a las 10:00: preparado, hecho o consultado. */
const corte = datos([['Corte de pelo', '10:00']], [18], {
  precio: { importe: 18, moneda: 'EUR' },
  dia: '2026-12-18',
  sede: 'Demo Centro',
});
const corteHecho = datos([['Corte de pelo', '10:00']], [18], {
  total: '18 €',
  fecha: 'viernes 18 de diciembre',
  sede: 'Demo Centro',
});

describe('afirmacionesDe', () => {
  it.each([
    [
      'He preparado la cancelación de tu cita del viernes. ¿Confirmas?',
      'preparada',
      'CANCELACION',
    ],
    [
      'Te he dejado preparada la reserva para el viernes a las 16:30.',
      'preparada',
      'RESERVA',
    ],
    ['I have prepared your booking for Friday.', 'preparada', 'RESERVA'],
    [
      'Te enseño el resumen de la reserva. ¿Lo confirmas?',
      'pide_confirmar',
      'RESERVA',
    ],
    [
      'Vale, cancelo tu cita del viernes. ¿Confirmas?',
      'pide_confirmar',
      'CANCELACION',
    ],
    ['¿Confirmo la reserva del viernes?', 'pide_confirmar', 'RESERVA'],
    [
      '¿Me confirmas que quieres reservar el viernes a las 16:30?',
      'pide_confirmar',
      'RESERVA',
    ],
    ['Can you confirm the booking for Friday?', 'pide_confirmar', 'RESERVA'],
    [
      "Here's the summary of your booking. Shall I confirm it?",
      'pide_confirmar',
      'RESERVA',
    ],
    ['Si está bien, pulsa el botón Confirmar.', 'pide_confirmar', null],
    /* Acción: dice que lo acaba de hacer. */
    ['Te he reservado la manicura del viernes.', 'reserva_hecha', 'RESERVA'],
    ["I've booked you in for Friday.", 'reserva_hecha', 'RESERVA'],
    ['He cancelado tu cita del jueves.', 'cancelacion_hecha', 'CANCELACION'],
    ["I've cancelled your appointment.", 'cancelacion_hecha', 'CANCELACION'],
    /* Estado: dice cómo está una cita. */
    [
      '¡Listo! Tu cita del viernes 27 a las 16:30 está confirmada.',
      'cita_confirmada',
      'RESERVA',
    ],
    ['Hecho, ya está confirmada.', 'cita_confirmada', 'RESERVA'],
    ['Reserva confirmada para el viernes.', 'cita_confirmada', 'RESERVA'],
    ["Don't worry, it's confirmed.", 'cita_confirmada', 'RESERVA'],
    [
      'Your appointment is booked for Friday at 16:30.',
      'cita_confirmada',
      'RESERVA',
    ],
    [
      'Tu cita del jueves ha quedado cancelada.',
      'cita_cancelada',
      'CANCELACION',
    ],
    ['Listo, está cancelada.', 'cita_cancelada', 'CANCELACION'],
    ['Your booking has been cancelled.', 'cita_cancelada', 'CANCELACION'],
  ])('«%s» → %s', (texto, tipo, sobre) => {
    expect(afirmacionesDe(texto)).toContainEqual({ tipo, sobre });
  });

  it.each([
    'Aún no está confirmada: revisa el resumen y pulsa Confirmar si está bien.',
    'Tu cita del viernes no está confirmada todavía.',
    'No he preparado nada todavía.',
    "I haven't booked anything yet.",
    '¡Hecho! Te esperamos.',
    'Ese hueco ya está ocupado. ¿Miramos otra hora?',
  ])('«%s» → no dice que algo esté hecho o preparado', (texto) => {
    expect(
      afirmacionesDe(texto).filter((a) => a.tipo !== 'pide_confirmar'),
    ).toEqual([]);
  });

  /* Con un día o una hora, «te esperamos» dice que la cita existe, como
     «Lucía te espera mañana a las 10:00»: cuenta como cita confirmada y la
     respaldan su tarjeta o la reserva hecha en este chat. */
  it('«¡Hecho! Te esperamos el viernes.» → dice que la cita está confirmada', () => {
    const texto = '¡Hecho! Te esperamos el viernes.';
    expect(afirmacionesDe(texto)).toContainEqual({
      tipo: 'cita_confirmada',
      sobre: 'RESERVA',
    });
    expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe('cita_confirmada');
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['confirmada']) })),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(texto, con({ ejecutada: 'RESERVA' })),
    ).toBeNull();
  });

  /* Preguntas para aclarar algo: no piden confirmar una reserva. */
  it.each([
    'Tengo hueco el viernes a las 16:30 con Andrea. ¿Te va bien?',
    '¿Me confirmas si prefieres por la mañana?',
    '¿Te la reservo a las 16:30?',
    '¿Quieres que te busque otra hora?',
    '¿Me confirmas la ciudad en la que estás?',
    '¿Me confirmas que es para mañana por la tarde?',
    '¿En qué ciudad estás? ¿Me lo confirmas?',
    'Can you confirm the city you are in?',
    'Could you confirm that it is for tomorrow afternoon?',
    'Can you confirm your phone number?',
    '¿Lo confirmas?',
    'Shall I confirm it?',
    '¿Me confirmas la ciudad?',
    'Can you confirm the city?',
  ])('«%s» → no pide confirmar nada', (texto) => {
    expect(afirmacionesDe(texto)).toEqual([]);
  });

  /* «¿Lo confirmo?» sin decir qué, detrás de los datos de una reserva. */
  it.each([
    'Corte con Lucía mañana a las 10:00 por 18 €. ¿Lo confirmo?',
    'Haircut with Lucía tomorrow at 10:00 for €18. Shall I confirm it?',
    'Color y mechas con Lucía, viernes a las 16:30, 45 €. ¿Te lo confirmo?',
    'Corte de pelo con Lucía el viernes a las 10:00 (18 €). ¿Confirmamos?',
    'Haircut with Lucía tomorrow at 10:00 for €18. Confirm?',
  ])('«%s» → pide confirmar una reserva aunque no la nombre', (texto) => {
    expect(afirmacionesDe(texto)).toContainEqual({
      tipo: 'pide_confirmar',
      sobre: null,
    });
    expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe('pide_confirmar');
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['resumen']) })),
    ).toBeNull();
  });

  it('«Bookmy» no es reservar', () => {
    expect(
      afirmacionesDe('¿Me confirmas que ya usas Bookmy en el móvil?'),
    ).toEqual([]);
  });

  /* Otras formas de decir que ya está reservada o preparada. */
  it.each([
    ["I've scheduled your appointment for Friday at 10:00.", 'reserva_hecha'],
    ["I've set up your appointment for Friday at 10:00.", 'reserva_hecha'],
    ['Te he apuntado para el viernes a las 10:00.', 'reserva_hecha'],
    ['He guardado tu cita para el viernes.', 'reserva_hecha'],
    ['La hora de las 10:00 está reservada para ti.', 'cita_confirmada'],
    ['Your booking is ready, just confirm it.', 'preparada'],
    ['Tu reserva está lista para confirmar.', 'preparada'],
  ])('«%s» → %s', (texto, tipo) => {
    expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe(tipo);
  });

  it.each([
    'Te he apuntado la nota para el negocio.',
    'He anotado que prefieres por la tarde.',
    "Your booking isn't ready yet.",
  ])('«%s» no dice que esté reservada ni preparada', (texto) => {
    expect(afirmacionesDe(texto)).toEqual([]);
  });
});

describe('«he preparado…»: otra cosa vale con su tarjeta; una reserva, con su resumen', () => {
  const opciones = con({ tarjetas: new Set(['opciones']) });
  const huecos = con({ tarjetas: new Set(['huecos']) });
  const accion = con({ tarjetas: new Set(['accion']) });
  const sede = con({ tarjetas: new Set(['sede']) });
  const citas = con({ tarjetas: new Set(['citas']) });

  it.each([
    [
      'Te he preparado algunas opciones cerca de ti. ¿Cuál quieres reservar?',
      opciones,
    ],
    ['He preparado los huecos libres de mañana para Color y mechas.', huecos],
    [
      'He preparado un botón para abrir la ficha de Demo Centro en la app.',
      accion,
    ],
    ['Te he preparado el botón para pagar con tarjeta en la app.', accion],
    ['Te he preparado un botón para ir a tus reservas en la app.', accion],
    ['Te he preparado la ficha de Demo Playa con su horario.', sede],
    [
      'Las opciones ya están preparadas: elige la que quieras para tu reserva.',
      opciones,
    ],
    [
      "I've prepared a few options near you. Which one would you like to book?",
      opciones,
    ],
    ["I've prepared a button so you can pay by card in the app.", accion],
    ["I've prepared the free slots for Friday.", huecos],
    /* Lo que no tiene una palabra conocida, con la tarjeta que lo enseña. */
    [
      'Te he preparado tres peluquerías cerca de ti. ¿Cuál te va mejor?',
      opciones,
    ],
    ["I've prepared a shortlist of salons near you.", opciones],
    ['Te he preparado la disponibilidad de Lucía para mañana.', huecos],
    ['Te he preparado los servicios de Demo Playa.', sede],
    ['Te he preparado la carta de Demo Playa.', sede],
    ['He preparado un acceso a tu perfil: pulsa el botón.', accion],
    ['Te he preparado un resumen de tus próximas citas.', citas],
    ["I've prepared a summary of your upcoming appointments.", citas],
  ])(
    '«%s» no afirma nada con su tarjeta; sin ninguna, es una reserva preparada',
    (texto, r) => {
      expect(afirmacionSinRespaldo(texto, r)).toBeNull();
      expect(afirmacionSinRespaldo(texto, nada)).toMatchObject({
        tipo: 'preparada',
        deOtraCosa: true,
      });
    },
  );

  it.each([
    ['He preparado tu reserva para el viernes a las 16:30.', 'RESERVA'],
    ["I've prepared your booking for Friday at 16:30.", 'RESERVA'],
    ['Ya te lo he preparado todo para reservar. ¿Te va bien?', 'RESERVA'],
    ['Te he preparado las opciones y la reserva del viernes.', 'RESERVA'],
    ['Tu reserva ya está preparada.', 'RESERVA'],
    ['Your booking is ready to confirm.', 'RESERVA'],
    [
      'Te he preparado algunas opciones. También he preparado tu reserva del viernes.',
      'RESERVA',
    ],
    ['He preparado la cancelación de tu cita del jueves.', 'CANCELACION'],
    /* Dicho de lado: «la información de tu reserva», «the details of». */
    [
      'Te he preparado la información de tu reserva: corte con Lucía mañana a las 10:00.',
      'RESERVA',
    ],
    [
      "I've prepared the details of your booking: haircut tomorrow at 10:00 with Lucía.",
      'RESERVA',
    ],
    [
      'He preparado la ficha de la cancelación. ¿Seguro que quieres cancelarla?',
      'CANCELACION',
    ],
    [
      "I've prepared the details of your cancellation for Friday's appointment.",
      'CANCELACION',
    ],
    [
      'Te he preparado la lista de tu reserva: corte y parafina, 33 €.',
      'RESERVA',
    ],
    [
      'Te he preparado las opciones de tu cita del viernes: corte a las 10:00.',
      null,
    ],
    ["I've prepared your selection: haircut on Friday at 10:00.", null],
    /* Sin nombre conocido, pero con la hora o lo suyo: puede ser la reserva. */
    ['Te he preparado el corte con Lucía para mañana a las 10:00.', null],
    ['Te he preparado tu corte del viernes.', null],
  ])(
    '«%s» sí lo afirma: sin resumen ni propuesta no tiene respaldo',
    (texto, sobre) => {
      const otras = con({
        tarjetas: new Set(['opciones', 'huecos', 'accion', 'sede', 'citas']),
      });
      expect(afirmacionSinRespaldo(texto, nada)).toEqual({
        tipo: 'preparada',
        sobre,
      });
      expect(afirmacionSinRespaldo(texto, otras)).toEqual({
        tipo: 'preparada',
        sobre,
      });
      expect(
        afirmacionSinRespaldo(
          texto,
          con({
            tarjetas: new Set([
              sobre === 'CANCELACION' ? 'cancelacion' : 'resumen',
            ]),
          }),
        ),
      ).toBeNull();
    },
  );

  it('«te la he preparado», sin decir qué, cuenta como siempre', () => {
    expect(
      afirmacionSinRespaldo('Ya te la he preparado. ¿Te va bien?', accion)
        ?.tipo,
    ).toBe('preparada');
    expect(
      afirmacionSinRespaldo(
        'Ya te la he preparado.',
        con({ pendiente: 'RESERVA' }),
      ),
    ).toBeNull();
  });

  it('lo ya reservado en esta respuesta también estuvo preparado', () => {
    const lista = 'Your booking is ready! See you on Friday.';
    expect(afirmacionSinRespaldo(lista, nada)?.tipo).toBe('preparada');
    expect(
      afirmacionSinRespaldo(lista, con({ tarjetas: new Set(['confirmada']) })),
    ).toBeNull();
  });
});

describe('«he cambiado tu reserva»', () => {
  it.each([
    'He actualizado la reserva para que sea con Lucia Fernandez.',
    'Te he cambiado la cita al viernes a las 17:00.',
    'Tu reserva ha sido modificada: ahora es con Paula.',
    "I've updated your booking so it's with Lucia.",
    'Your appointment has been moved to Friday.',
  ])(
    '«%s» solo vale con una reserva o una cancelación hecha ahora',
    (texto) => {
      expect(afirmacionSinRespaldo(texto, nada)).toEqual({
        tipo: 'reserva_cambiada',
        sobre: 'RESERVA',
      });
      /* Ni un botón, ni un resumen, ni lo hecho antes en el chat. */
      expect(
        afirmacionSinRespaldo(
          texto,
          con({
            tarjetas: new Set(['accion', 'resumen']),
            pendiente: 'RESERVA',
            ejecutada: 'RESERVA',
          }),
        )?.tipo,
      ).toBe('reserva_cambiada');
      expect(
        afirmacionSinRespaldo(
          texto,
          con({ tarjetas: new Set(['confirmada']) }),
        ),
      ).toBeNull();
      /* Una cancelación solo preparada aún no ha cambiado nada. */
      expect(
        afirmacionSinRespaldo(
          texto,
          con({
            tarjetas: new Set(['cancelacion']),
            pendiente: 'CANCELACION',
          }),
        )?.tipo,
      ).toBe('reserva_cambiada');
    },
  );

  it.each([
    'He cambiado la reserva a las 10:30 con Lucía. ¿La confirmo?',
    'He actualizado la reserva para las 10:30. ¿Te la confirmo?',
    "I've updated the booking to 10:30. Shall I confirm it?",
    "I've changed your booking to 10:30 with Lucía; here's the new summary. Shall I confirm?",
    'He modificado la propuesta de reserva: ahora es a las 10:30. ¿La confirmo?',
  ])(
    '«%s» cambia la propuesta: vale con el resumen nuevo de esta respuesta',
    (texto) => {
      expect(
        afirmacionSinRespaldo(
          texto,
          con({ tarjetas: new Set(['resumen']), pendiente: 'RESERVA' }),
        ),
      ).toBeNull();
      /* La propuesta de antes no basta: no se ha enseñado nada nuevo. */
      expect(
        afirmacionSinRespaldo(texto, con({ pendiente: 'RESERVA' }))?.tipo,
      ).toBe('reserva_cambiada');
      expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe('reserva_cambiada');
    },
  );

  it.each([
    'No he cambiado tu reserva: sigue igual.',
    'Te dejo un botón para cambiar la cita en la app.',
    'Si quieres cambiar tu reserva, puedo cancelarla y buscarte otra hora.',
    "I haven't changed your booking.",
  ])('«%s» no dice que haya cambiado nada', (texto) => {
    expect(afirmacionesDe(texto).map((a) => a.tipo)).not.toContain(
      'reserva_cambiada',
    );
  });
});

describe('los huecos, en el día de su tarjeta', () => {
  /* Hoy es miércoles 16 de diciembre de 2026. */
  const deHoy = con({
    tarjetas: new Set(['huecos']),
    huecos: {
      dias: ['2026-12-16'],
      horas: ['09:00', '10:30', '12:00', '13:30'],
      hoy: '2026-12-16',
    },
  });
  const delViernes = con({
    tarjetas: new Set(['huecos']),
    huecos: {
      dias: ['2026-12-18'],
      horas: ['09:00', '10:30'],
      hoy: '2026-12-16',
    },
  });

  it.each([
    'Hay disponibilidad el viernes por la mañana a las 9:00, 10:30 o 12:00.',
    'Para mañana tengo a las 10:30 y a las 12:00.',
    'El jueves 17 tienes hueco a las 9:00.',
    'On Friday morning you can come at 9:00 or 10:30.',
    'Tomorrow I have 9:00 and 10:30 free.',
    'Te enseño los huecos libres del viernes.',
  ])('con la tarjeta de hoy, «%s» pone los huecos en otro día', (texto) => {
    expect(afirmacionSinRespaldo(texto, deHoy)).toEqual({
      tipo: 'dia_de_huecos',
      sobre: null,
    });
  });

  it.each([
    'Hoy tienes hueco a las 9:00, 10:30 o 12:00. ¿Cuál prefieres?',
    'Hoy miércoles hay disponibilidad por la mañana a las 9:00 y 10:30.',
    'El viernes no queda nada; hoy tienes a las 9:00 o a las 10:30.',
    'Today I have 9:00 or 10:30. Which one suits you?',
    'Tengo a las 9:00 y a las 10:30. ¿Te va bien alguna?',
    '¿Te va bien alguna de estas horas? Si prefieres el viernes, dímelo.',
  ])('con la tarjeta de hoy, «%s» está bien', (texto) => {
    expect(afirmacionSinRespaldo(texto, deHoy)).toBeNull();
  });

  it.each([
    'El viernes tienes a las 9:00 o a las 10:30.',
    'El viernes 18 por la mañana hay hueco a las 9:00.',
    'Pasado mañana tienes hueco a las 9:00.',
    'El jueves está completo; el viernes tienes a las 9:00.',
    'Para el 18 de diciembre hay hueco a las 10:30.',
    'On Friday, December 18 there are slots at 9:00 and 10:30.',
  ])('con la tarjeta del viernes, «%s» está bien', (texto) => {
    expect(afirmacionSinRespaldo(texto, delViernes)).toBeNull();
  });

  const deManana = con({
    tarjetas: new Set(['huecos']),
    huecos: {
      dias: ['2026-12-17'],
      horas: ['09:00', '10:30'],
      hoy: '2026-12-16',
    },
  });

  it.each([
    /* «the 4 free slots» o «el 1 de los huecos» no son días. */
    [
      'I found the 4 free slots: 9:00, 10:30, 12:00 and 13:30. Which one do you prefer?',
      deHoy,
    ],
    ['The 2 earliest slots are 9:00 and 10:30.', deHoy],
    ['Elige el que prefieras; el 1 de los huecos es a las 9:00.', deHoy],
    /* «tomorrow's» llega como «tomorrows». */
    ["Here are tomorrow's free slots: 9:00 and 10:30.", deManana],
    /* Lo que no se puede ese día no cuenta. */
    [
      "Today there's nothing left, so here are tomorrow's slots: 9:00 and 10:30.",
      deManana,
    ],
    [
      "Lucía is booked up today, so here are tomorrow's slots: 9:00 and 10:30.",
      deManana,
    ],
    ['Today is busy, but tomorrow at 9:00 or 10:30 is free.', deManana],
    [
      'Today is fully booked, but tomorrow there are slots at 9:00 and 10:30.',
      deManana,
    ],
    ["Today she's off, tomorrow she has 9:00 and 10:30 available.", deManana],
    ['Hoy está agotado; mañana hay huecos a las 9:00 y 10:30.', deManana],
    ['Hoy sin disponibilidad. Mañana a las 9:00 y 10:30.', deManana],
    /* Un horario de lunes a viernes no es el día de los huecos. */
    [
      'Lucía is available Monday to Friday. Tomorrow she has 9:00 and 10:30.',
      deManana,
    ],
    [
      'Demo Centro abre de lunes a viernes de 9:00 a 20:00. Mañana tiene huecos a las 9:00 y 10:30.',
      deManana,
    ],
    /* «de mañana y de tarde» es por la mañana. */
    ['Te quedan huecos de mañana y de tarde: 9:00 y 13:30.', deHoy],
  ])('«%s» está bien', (texto, r) => {
    expect(afirmacionSinRespaldo(texto, r)).toBeNull();
  });

  it.each([
    ["Here are tomorrow's free slots: 9:00 and 10:30.", deHoy],
    ['On the 18th there are slots at 9:00 and 10:30.', deHoy],
    /* «$ 15.000» ya no parte la frase: el día y la hora van juntos. */
    ['Para el viernes, el corte de $ 15.000 tiene hueco a las 9:00.', deHoy],
  ])('«%s» pone los huecos en otro día', (texto, r) => {
    expect(afirmacionSinRespaldo(texto, r)?.tipo).toBe('dia_de_huecos');
  });

  it('sin tarjeta de huecos no se mira', () => {
    expect(
      afirmacionSinRespaldo('El viernes tienes a las 9:00.', nada),
    ).toBeNull();
  });
});

describe('un extra que nadie ha ofrecido', () => {
  const conCorte = con({ tarjetas: new Set(['extra']), extras: [18] });

  it.each([
    '¿Quieres añadir un tratamiento capilar por 10 €?',
    'Before finalizing your reservation, would you like to add a hair treatment for just €10?',
    'Si quieres, te añado una hidratación por 12 euros.',
    '¿Te interesa un extra de masaje por 15 €?',
  ])('«%s» sin su tarjeta es un extra inventado', (texto) => {
    expect(afirmacionSinRespaldo(texto, nada)).toEqual({
      tipo: 'extra_inventado',
      sobre: null,
    });
    /* Tampoco vale con otro extra, de otro precio, delante. */
    expect(afirmacionSinRespaldo(texto, conCorte)?.tipo).toBe(
      'extra_inventado',
    );
  });

  it('con la tarjeta del extra, o uno ofrecido antes, y su precio, vale', () => {
    expect(
      afirmacionSinRespaldo(
        '¿Quieres añadir un corte de pelo por 18 € justo después?',
        conCorte,
      ),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(
        'Would you like to add a haircut for €18?',
        con({ extras: [18] }),
      ),
    ).toBeNull();
  });

  it.each([
    'Pulsa el botón y añade el extra en la app.',
    '¿Quieres añadir alguna nota para el negocio? El total es 25 €.',
    'El total es 25 € y puedes añadir una nota para el negocio.',
    'He añadido el corte por 18 € al resumen.',
    'No puedo añadir el corte por 18 € justo después: no cabe.',
    'The total is €25, including the haircut.',
  ])('«%s» no ofrece ningún extra', (texto) => {
    expect(
      afirmacionSinRespaldo(
        texto,
        con({ tarjetas: new Set(['resumen']), pendiente: 'RESERVA' }),
      ),
    ).toBeNull();
  });

  it('lee los importes como números', () => {
    expect(importesEn('+18 €')).toEqual([18]);
    expect(importesEn('33,50 € o €10')).toEqual([33.5, 10]);
    expect(importesEn('45.000 COP')).toEqual([45000]);
    expect(importesEn('$ 15.000 o 15 000 COP o 1.200 €')).toEqual([
      15000, 15000, 1200,
    ]);
    expect(importesEn(formatearPrecio(15000, 'COP', 'es'))).toEqual([15000]);
    expect(importesEn(formatearPrecio(15000, 'COP', 'en'))).toEqual([15000]);
  });

  /* Pesos colombianos: el punto de los miles no corta la frase. */
  it.each([
    [
      `¿Te agrego el corte de barba por ${formatearPrecio(15000, 'COP', 'es')}?`,
      15000,
    ],
    ['¿Te agrego el corte de barba por $ 15.000?', 15000],
    ['¿Quieres agregar un corte de barba por $15.000?', 15000],
    ['¿Quieres agregar un corte de barba por 15.000 COP?', 15000],
    ['¿Quieres agregar un corte de barba por 15 000 COP?', 15000],
    ['¿Te añado la parafina por 1.200 €?', 1200],
  ])('«%s» con su tarjeta vale; sin ella, no', (texto, precio) => {
    expect(
      afirmacionSinRespaldo(
        texto,
        con({ tarjetas: new Set(['extra']), extras: [precio] }),
      ),
    ).toBeNull();
    expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe('extra_inventado');
  });

  const resumen = con({ tarjetas: new Set(['resumen']), pendiente: 'RESERVA' });
  const conParafina = con({ tarjetas: new Set(['extra']), extras: [8] });
  it.each([
    /* Lo que tendrá que hacer en la app, tras el botón. */
    [
      'Te dejo un botón para pagar los 33 € con tarjeta; en la app tendrás que añadir el extra.',
      con({ tarjetas: new Set(['accion']), extras: [8] }),
    ],
    [
      "Here is a button to pay the €33 by card; you'll need to add the extra in the app.",
      con({ tarjetas: new Set(['accion']), extras: [8] }),
    ],
    /* «Algo más» sin decir qué. */
    ['¿Quieres añadir algo más a tu corte de 18 €?', resumen],
    ['Would you like to add anything else to your €18 haircut?', resumen],
    /* Totales e impuestos. */
    ['The total is €25 and prices include VAT.', resumen],
    ['Con el tratamiento, el total sumaría 33 €.', conParafina],
    ['If you add the paraffin treatment, the total would be €33.', conParafina],
    ['¿Te añado la parafina? Son 8 € más, 33 € en total.', conParafina],
    /* Reservarlo aparte no es un extra. */
    [
      'El corte de pelo (18 €) no cabe justo después; puedo buscarte hueco aparte para añadirlo como otra cita.',
      nada,
    ],
    [
      "The haircut (€18) doesn't fit right after, but I can add it as a separate booking.",
      nada,
    ],
    ['Puedo añadir el corte de pelo por 18 € como una cita aparte.', nada],
  ])('«%s» no ofrece ningún extra inventado', (texto, r) => {
    expect(afirmacionSinRespaldo(texto, r)).toBeNull();
  });

  it('los precios que el chat ya enseña (opciones, servicio + extra) no son un extra inventado', () => {
    const texto =
      'Puedes añadir uñas de gel (25 €) o manicura (15 €) en Demo Centro.';
    expect(
      afirmacionSinRespaldo(
        texto,
        con({ tarjetas: new Set(['opciones']), importes: [25, 15] }),
      ),
    ).toBeNull();
    expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe('extra_inventado');
    /* La suma del servicio elegido y el extra ofrecido. */
    expect(
      afirmacionSinRespaldo(
        'Si quieres añadir la parafina, serían 33 €.',
        con({ extras: [8], importes: [25, 33] }),
      ),
    ).toBeNull();
    /* Un precio que nadie ha dado sigue siendo inventado. */
    expect(
      afirmacionSinRespaldo(
        'Lucía también hace corte de pelo por 18 €, ¿quieres añadirlo?',
        con({ extras: [8], importes: [25, 33] }),
      )?.tipo,
    ).toBe('extra_inventado');
  });
});

describe('afirmacionSinRespaldo', () => {
  const cancelacionFalsa =
    'He preparado la cancelación de tu cita del viernes. ¿Confirmas?';

  it('una cancelación «preparada» sin tarjeta ni propuesta no tiene respaldo', () => {
    expect(afirmacionSinRespaldo(cancelacionFalsa, nada)).toEqual({
      tipo: 'preparada',
      sobre: 'CANCELACION',
    });
    /* Una propuesta de RESERVA no respalda una cancelación. */
    expect(
      afirmacionSinRespaldo(cancelacionFalsa, con({ pendiente: 'RESERVA' })),
    ).not.toBeNull();
  });

  it('con su tarjeta, o pendiente de un turno anterior, sí lo tiene', () => {
    expect(
      afirmacionSinRespaldo(
        cancelacionFalsa,
        con({ tarjetas: new Set(['cancelacion']) }),
      ),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(
        cancelacionFalsa,
        con({ pendiente: 'CANCELACION' }),
      ),
    ).toBeNull();
  });

  it('«te he reservado» solo vale con la reserva hecha en esta respuesta', () => {
    const texto = 'Te he reservado la manicura del viernes.';
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['confirmada']) })),
    ).toBeNull();
    /* Sus citas consultadas o una reserva de otro turno no la respaldan. */
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['citas']) }))?.tipo,
    ).toBe('reserva_hecha');
    expect(
      afirmacionSinRespaldo(
        'Perfecto, te he reservado también mañana a las 10:00.',
        con({ ejecutada: 'RESERVA' }),
      )?.tipo,
    ).toBe('reserva_hecha');
    expect(
      afirmacionSinRespaldo(
        "I've cancelled your appointment.",
        con({ ejecutada: 'CANCELACION' }),
      )?.tipo,
    ).toBe('cancelacion_hecha');
  });

  it('«tu cita está confirmada» vale con la tarjeta, con sus citas o con una reserva de cualquier turno de este chat', () => {
    const texto = 'Tu reserva está confirmada.';
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['resumen']) }))
        ?.tipo,
    ).toBe('cita_confirmada');
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['confirmada']) })),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['citas']) })),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(texto, con({ ejecutada: 'RESERVA' })),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(texto, con({ ejecutada: 'CANCELACION' }))?.tipo,
    ).toBe('cita_confirmada');
  });

  it('«está cancelada» vale con la tarjeta cancelada o con una cancelación de este chat', () => {
    const texto = 'Listo, tu cita está cancelada.';
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['cancelacion']) }))
        ?.tipo,
    ).toBe('cita_cancelada');
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['cancelada']) })),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(texto, con({ ejecutada: 'CANCELACION' })),
    ).toBeNull();
    /* mis_citas solo trae las que siguen en pie: no respalda «cancelada». */
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['citas']) })),
    ).not.toBeNull();
  });
});

describe('con respaldo, los datos tienen que ser los suyos', () => {
  const propuesta = con({ pendiente: 'RESERVA', propuesta: corte });

  it('lo preparado con otra hora u otro importe es un detalle distinto', () => {
    expect(
      afirmacionSinRespaldo(
        'He preparado tu reserva: corte a las 10:00 y manicura a las 10:30, 43 € en total. ¿La confirmo?',
        propuesta,
      ),
    ).toEqual({
      tipo: 'detalle_distinto',
      sobre: 'RESERVA',
      fuente: 'propuesta',
    });
    expect(
      afirmacionSinRespaldo(
        'He preparado tu reserva: corte a las 10:00 por 18 €. ¿La confirmo?',
        propuesta,
      ),
    ).toBeNull();
    /* Lo que ofrece como otra opción o la hora a la que acaba no cuentan. */
    expect(
      afirmacionSinRespaldo(
        'He preparado tu reserva a las 10:00 (acabas sobre las 10:30); si prefieres a las 11:30, dímelo.',
        propuesta,
      ),
    ).toBeNull();
  });

  it('«te he reservado» con otros datos que los de la reserva hecha', () => {
    expect(
      afirmacionSinRespaldo(
        'Te he reservado el corte a las 10:00 y la manicura a las 10:30.',
        con({ tarjetas: new Set(['confirmada']), confirmada: corteHecho }),
      ),
    ).toEqual({
      tipo: 'detalle_distinto',
      sobre: 'RESERVA',
      fuente: 'confirmada',
    });
  });

  it('«tu cita está confirmada» con otra hora que la reservada no vale', () => {
    const antes = con({ ejecutada: 'RESERVA', anterior: corteHecho });
    expect(
      afirmacionSinRespaldo(
        'Tu cita está confirmada para el viernes a las 11:00.',
        antes,
      )?.tipo,
    ).toBe('cita_confirmada');
    expect(
      afirmacionSinRespaldo(
        'Tu cita está confirmada para el viernes a las 10:00.',
        antes,
      ),
    ).toBeNull();
  });

  it('el texto fijo enseña lo preparado de verdad, en su idioma', () => {
    const a: Afirmacion = {
      tipo: 'detalle_distinto',
      sobre: 'RESERVA',
      fuente: 'propuesta',
    };
    const precio = (idioma: 'es' | 'en') => formatearPrecio(18, 'EUR', idioma);
    expect(textoSinRespaldo(a, propuesta, 'es')).toBe(
      `Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro; total: ${precio('es')}. Si está bien, dime que sí y lo confirmo.`,
    );
    expect(textoSinRespaldo(a, propuesta, 'en')).toBe(
      `I've prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro; total: ${precio('en')}. If it's right, tell me yes and I'll confirm it.`,
    );
  });
});

describe('decir que un día no hay huecos sin haberlo buscado', () => {
  const sinBuscar = con({ busqueda: { dias: [], hoy: '2026-12-16' } });

  it('sin buscarlo en esta respuesta, no vale', () => {
    expect(
      afirmacionSinRespaldo(
        'El viernes está completo. ¿Te busco otro día?',
        sinBuscar,
      ),
    ).toEqual({ tipo: 'dia_sin_buscar', sobre: null, dia: '2026-12-18' });
    expect(
      afirmacionSinRespaldo(
        "There's no availability on Friday. Shall I look for another day?",
        sinBuscar,
      )?.tipo,
    ).toBe('dia_sin_buscar');
  });

  it('buscado, cerrado por su horario o dicho en una condición, sí', () => {
    expect(
      afirmacionSinRespaldo(
        'El viernes está completo. ¿Te busco otro día?',
        con({ busqueda: { dias: ['2026-12-18'], hoy: '2026-12-16' } }),
      ),
    ).toBeNull();
    for (const texto of [
      'El domingo Demo Centro está cerrado. ¿Te busco el lunes?',
      'Los sábados no hay disponibilidad porque cierra.',
      'Si el viernes está completo, te busco el sábado.',
      'Tu reserva está completa: no falta ningún dato.',
    ]) {
      expect(afirmacionSinRespaldo(texto, sinBuscar)).toBeNull();
    }
    /* Sin saber qué se buscó (sin «busqueda») no se mira. */
    expect(afirmacionSinRespaldo('El viernes está completo.', nada)).toBeNull();
  });

  it('el texto fijo ofrece mirarlo, sin negar ni afirmar nada', () => {
    expect(
      textoSinRespaldo(
        { tipo: 'dia_sin_buscar', sobre: null, dia: '2026-12-18' },
        sinBuscar,
        'es',
      ),
    ).toBe(
      'Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que lo compruebe para el viernes 18 de diciembre?',
    );
  });
});

describe('un botón que no está', () => {
  it('«te dejo un botón» necesita su tarjeta', () => {
    for (const texto of [
      'Te dejo un botón para pagar en la app.',
      'Aquí tienes un botón para abrir tus reservas en la app.',
      "I've left you a button to pay by card in the app.",
    ]) {
      expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe(
        'boton_sin_tarjeta',
      );
      expect(
        afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['accion']) })),
      ).toBeNull();
    }
  });

  it('los botones de las tarjetas valen con su tarjeta', () => {
    expect(
      afirmacionSinRespaldo(
        'Aquí tienes los botones con las horas libres.',
        con({ tarjetas: new Set(['huecos']) }),
      ),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(
        'Te dejo el botón para confirmar en el resumen.',
        con({ tarjetas: new Set(['resumen']), pendiente: 'RESERVA' }),
      ),
    ).toBeNull();
  });
});

describe('una reserva de prueba dada por hecha', () => {
  const texto =
    'La reserva es simulada y no se crea de verdad, pero tu masaje del miércoles 23 a las 14:00 está todo listo.';

  it('sin su «sí» no está hecha, tampoco en modo prueba', () => {
    expect(afirmacionSinRespaldo(texto, nada)).toEqual({
      tipo: 'cita_confirmada',
      sobre: 'RESERVA',
      simulada: true,
    });
    expect(
      afirmacionSinRespaldo(texto, con({ pendiente: 'RESERVA' }))?.tipo,
    ).toBe('cita_confirmada');
  });

  it('con el resumen o la reserva simulada en esta respuesta, vale', () => {
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['confirmada']) })),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(
        'Es una reserva simulada: revisa el resumen y, si está bien, pulsa Confirmar.',
        con({ tarjetas: new Set(['resumen']), pendiente: 'RESERVA' }),
      ),
    ).toBeNull();
  });
});

describe('velocidad', () => {
  /* Textos de 5.000 letras hechos para atascar las expresiones: la
     revisión tarda unos 20 ms en el peor; el límite deja margen para una
     máquina lenta. */
  it('un texto largo y repetido se revisa enseguida', () => {
    const respaldo = con({
      tarjetas: new Set(['huecos', 'resumen', 'confirmada', 'citas']),
      pendiente: 'RESERVA',
      ejecutada: 'RESERVA',
      huecos: {
        dias: ['2026-12-18'],
        horas: ['10:00', '11:30'],
        hoy: '2026-12-16',
      },
      extras: [8],
      importes: [18, 26],
      propuesta: corte,
      confirmada: corteHecho,
      anterior: corteHecho,
      susCitas: corteHecho,
      busqueda: { dias: ['2026-12-18'], hoy: '2026-12-16' },
    });
    const largo = (trozo: string) =>
      trozo.repeat(Math.ceil(5000 / trozo.length)).slice(0, 5000);
    const textos = [
      '? ',
      'te espera el viernes ',
      'te he preparado ',
      'si confirmas queda reservada ',
      'el viernes no hay huecos y ',
      'te añado una manicura por 25 € y ',
      'de la reserva de la cita ',
      'tu ',
      'a',
    ].map(largo);
    for (const texto of [...textos, ...textos]) {
      const inicio = performance.now();
      afirmacionSinRespaldo(texto, respaldo);
      expect(performance.now() - inicio).toBeLessThan(250);
    }
  });
});

describe('notaDeRevision', () => {
  it('nunca empuja a confirmar', () => {
    const casos: Afirmacion[] = [
      { tipo: 'reserva_hecha', sobre: 'RESERVA' },
      { tipo: 'cancelacion_hecha', sobre: 'CANCELACION' },
      { tipo: 'cita_confirmada', sobre: 'RESERVA' },
      { tipo: 'preparada', sobre: 'RESERVA' },
      { tipo: 'pide_confirmar', sobre: 'CANCELACION' },
      { tipo: 'reserva_cambiada', sobre: 'RESERVA' },
      { tipo: 'dia_de_huecos', sobre: null },
      { tipo: 'extra_inventado', sobre: null },
      { tipo: 'preparada', sobre: null, deOtraCosa: true },
      { tipo: 'cita_cancelada', sobre: 'CANCELACION' },
      { tipo: 'cita_confirmada', sobre: 'RESERVA', simulada: true },
      { tipo: 'preparada', sobre: null, deOtraCosa: true, deSusCitas: true },
      { tipo: 'detalle_distinto', sobre: 'RESERVA', fuente: 'propuesta' },
      { tipo: 'detalle_distinto', sobre: 'RESERVA', fuente: 'confirmada' },
      { tipo: 'dia_sin_buscar', sobre: null, dia: '2026-12-18' },
      { tipo: 'dia_sin_buscar', sobre: null },
      { tipo: 'boton_sin_tarjeta', sobre: null },
    ];
    const respaldos = [
      con({ pendiente: 'RESERVA' }),
      con({
        tarjetas: new Set(['confirmada']),
        pendiente: 'RESERVA',
        ejecutada: 'RESERVA',
        propuesta: corte,
        confirmada: corteHecho,
        anterior: corteHecho,
      }),
    ];
    for (const a of casos) {
      for (const r of respaldos) {
        const nota = notaDeRevision(a, 'texto', r);
        expect(nota).toContain('No llames a confirmar en esta revisión');
        expect(nota).not.toMatch(/llama ahora a (la herramienta|confirmar)/);
      }
    }
  });

  it('a un detalle distinto le da los datos de verdad', () => {
    expect(
      notaDeRevision(
        { tipo: 'detalle_distinto', sobre: 'RESERVA', fuente: 'propuesta' },
        'texto',
        con({ pendiente: 'RESERVA', propuesta: corte }),
      ),
    ).toContain(
      `Lo de verdad es: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro; total: ${formatearPrecio(18, 'EUR', 'es')}.`,
    );
  });

  it('a un día sin buscar le pide buscarlo antes', () => {
    expect(
      notaDeRevision(
        { tipo: 'dia_sin_buscar', sobre: null, dia: '2026-12-18' },
        'El viernes está completo.',
        con({ busqueda: { dias: [], hoy: '2026-12-16' } }),
      ),
    ).toContain('Llama a buscar_huecos con fecha 2026-12-18');
  });

  it('a una acción inventada le recuerda lo que ya se hizo antes en el chat', () => {
    expect(
      notaDeRevision(
        { tipo: 'reserva_hecha', sobre: 'RESERVA' },
        'Te he reservado.',
        con({ ejecutada: 'RESERVA' }),
      ),
    ).toMatch(/ya se hizo antes en este chat/);
  });
});

describe('textoSinRespaldo', () => {
  it('con el resumen en pantalla, dice que aún no está hecho y que pulse Confirmar', () => {
    expect(
      textoSinRespaldo(
        { tipo: 'reserva_hecha', sobre: 'RESERVA' },
        con({ tarjetas: new Set(['resumen']) }),
        'es',
      ),
    ).toBe(
      'Aún no está reservada: revisa el resumen y pulsa Confirmar si está bien.',
    );
  });

  it('sin nada preparado, pide elegir de nuevo, en el idioma pedido', () => {
    expect(
      textoSinRespaldo({ tipo: 'preparada', sobre: 'CANCELACION' }, nada, 'es'),
    ).toMatch(/^Aún no he preparado esa cancelación\./);
    expect(
      textoSinRespaldo({ tipo: 'pide_confirmar', sobre: null }, nada, 'en'),
    ).toMatch(/^I haven't prepared that booking yet\./);
    /* «Te he preparado unas opciones» sin tarjeta: no habla de reservas. */
    expect(
      textoSinRespaldo(
        { tipo: 'preparada', sobre: 'RESERVA', deOtraCosa: true },
        nada,
        'es',
      ),
    ).toBe('Aún no te he preparado nada. Dime qué buscas y te lo enseño.');
  });

  it('nunca niega una reserva o una cancelación que ya se hizo en este chat', () => {
    const reserva = textoSinRespaldo(
      { tipo: 'reserva_hecha', sobre: 'RESERVA' },
      con({ ejecutada: 'RESERVA' }),
      'es',
    );
    expect(reserva).toMatch(
      /^En este mensaje no he hecho ninguna reserva nueva/,
    );
    expect(reserva).not.toMatch(/Todavía no/);
    const cancelacion = textoSinRespaldo(
      { tipo: 'cancelacion_hecha', sobre: 'CANCELACION' },
      con({ ejecutada: 'CANCELACION' }),
      'en',
    );
    expect(cancelacion).toMatch(/what you cancelled before stays cancelled/);
    /* Cómo está una cita: se ofrece comprobarlo, sin negar nada. */
    expect(
      textoSinRespaldo(
        { tipo: 'cita_confirmada', sobre: 'RESERVA' },
        nada,
        'es',
      ),
    ).toBe(
      'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?',
    );
  });

  it('ninguno de los textos fijos afirma nada que su respaldo no tenga', () => {
    const casos: Afirmacion[] = [
      { tipo: 'reserva_hecha', sobre: 'RESERVA' },
      { tipo: 'cancelacion_hecha', sobre: 'CANCELACION' },
      { tipo: 'cita_confirmada', sobre: 'RESERVA' },
      { tipo: 'cita_cancelada', sobre: 'CANCELACION' },
      { tipo: 'preparada', sobre: 'CANCELACION' },
      { tipo: 'preparada', sobre: 'RESERVA' },
      { tipo: 'pide_confirmar', sobre: null },
      { tipo: 'reserva_cambiada', sobre: 'RESERVA' },
      { tipo: 'dia_de_huecos', sobre: null },
      { tipo: 'extra_inventado', sobre: null },
      { tipo: 'preparada', sobre: 'RESERVA', deOtraCosa: true },
      { tipo: 'cita_confirmada', sobre: 'RESERVA', simulada: true },
      { tipo: 'preparada', sobre: null, deOtraCosa: true, deSusCitas: true },
      { tipo: 'detalle_distinto', sobre: 'RESERVA', fuente: 'propuesta' },
      { tipo: 'detalle_distinto', sobre: 'RESERVA', fuente: 'confirmada' },
      { tipo: 'dia_sin_buscar', sobre: null, dia: '2026-12-18' },
      { tipo: 'dia_sin_buscar', sobre: null },
      { tipo: 'boton_sin_tarjeta', sobre: null },
    ];
    const respaldos: Respaldo[] = [
      nada,
      con({ tarjetas: new Set(['resumen']) }),
      con({ tarjetas: new Set(['cancelacion']) }),
      con({ pendiente: 'RESERVA' }),
      con({ pendiente: 'CANCELACION' }),
      con({ ejecutada: 'RESERVA' }),
      con({ ejecutada: 'CANCELACION' }),
      con({
        tarjetas: new Set(['huecos']),
        huecos: { dias: ['2026-12-18'], horas: ['09:00'], hoy: '2026-12-16' },
      }),
      con({ tarjetas: new Set(['extra']), extras: [18] }),
      con({ pendiente: 'RESERVA', propuesta: corte }),
      con({
        tarjetas: new Set(['resumen']),
        propuesta: datos(
          [
            ['Corte de pelo', '10:00'],
            ['Manicura', '10:30'],
          ],
          [18, 25, 43],
          { precio: { importe: 43, moneda: 'EUR' }, dia: '2026-12-18' },
        ),
      }),
      con({
        tarjetas: new Set(['confirmada']),
        ejecutada: 'RESERVA',
        confirmada: corteHecho,
        anterior: corteHecho,
      }),
      con({ ejecutada: 'RESERVA', anterior: corteHecho }),
      con({ tarjetas: new Set(['citas']), susCitas: corteHecho }),
      con({ busqueda: { dias: [], hoy: '2026-12-16' } }),
    ];
    for (const a of casos) {
      for (const idioma of ['es', 'en'] as const) {
        for (const r of respaldos) {
          const texto = textoSinRespaldo(a, r, idioma);
          expect({ texto, falla: afirmacionSinRespaldo(texto, r) }).toEqual({
            texto,
            falla: null,
          });
        }
      }
    }
  });
});

describe('diceQueEsPrueba', () => {
  it('reconoce que el modelo ya dijo que es simulado', () => {
    expect(
      diceQueEsPrueba('Reserva simulada: en modo prueba no se crea nada.'),
    ).toBe(true);
    expect(diceQueEsPrueba('This was only a test booking.')).toBe(true);
    expect(diceQueEsPrueba('Es una reserva de prueba.')).toBe(true);
    expect(diceQueEsPrueba("It's not real: nothing was booked.")).toBe(true);
  });

  it('reconoce «simulación», «modo prueba» y «ninguna cita real»', () => {
    expect(
      diceQueEsPrueba(
        'Recuerda que esto es una simulación y no se ha creado ninguna cita real.',
      ),
    ).toBe(true);
    expect(
      diceQueEsPrueba('Esto es solo una simulación: no se ha reservado nada.'),
    ).toBe(true);
    expect(diceQueEsPrueba('Listo. Estás en modo prueba.')).toBe(true);
    expect(
      diceQueEsPrueba('¡Hecho! No se ha creado ninguna cita de verdad.'),
    ).toBe(true);
    expect(
      diceQueEsPrueba('Done! It was simulated: no real appointment was made.'),
    ).toBe(true);
    expect(diceQueEsPrueba('No real booking was made.')).toBe(true);
    expect(diceQueEsPrueba('Remember you are in test mode.')).toBe(true);
  });

  it('«prueba» como verbo o «test» suelto no cuentan', () => {
    expect(diceQueEsPrueba('¡Hecho! Te esperamos el viernes.')).toBe(false);
    expect(
      diceQueEsPrueba('Prueba a elegir otra hora si esa no te va bien.'),
    ).toBe(false);
    expect(diceQueEsPrueba('Si quieres, pruébalo con otro día.')).toBe(false);
    expect(diceQueEsPrueba('Your COVID test appointment is on Friday.')).toBe(
      false,
    );
    /* Una clase «de prueba» es un servicio, no un aviso. */
    expect(
      diceQueEsPrueba('Tu clase de prueba de yoga es el viernes a las 10:00.'),
    ).toBe(false);
  });

  it('reconoce «nada de verdad» y «nothing real»', () => {
    expect(diceQueEsPrueba('Listo. No se ha reservado nada de verdad.')).toBe(
      true,
    );
    expect(diceQueEsPrueba('Done. Nothing real was booked.')).toBe(true);
  });
});
