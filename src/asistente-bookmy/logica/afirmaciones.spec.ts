import {
  Afirmacion,
  afirmacionesDe,
  afirmacionSinRespaldo,
  diceQueEsPrueba,
  importesEn,
  notaDeRevision,
  Respaldo,
  textoSinRespaldo,
} from './afirmaciones';

const nada: Respaldo = {
  tarjetas: new Set(),
  pendiente: null,
  ejecutada: null,
};
const con = (cambios: Partial<Respaldo>): Respaldo => ({ ...nada, ...cambios });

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
    '¡Hecho! Te esperamos el viernes.',
    'Ese hueco ya está ocupado. ¿Miramos otra hora?',
  ])('«%s» → no dice que algo esté hecho o preparado', (texto) => {
    expect(
      afirmacionesDe(texto).filter((a) => a.tipo !== 'pide_confirmar'),
    ).toEqual([]);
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
  ])('«%s» → no pide confirmar nada', (texto) => {
    expect(afirmacionesDe(texto)).toEqual([]);
  });

  it('«Bookmy» no es reservar', () => {
    expect(
      afirmacionesDe('¿Me confirmas que ya usas Bookmy en el móvil?'),
    ).toEqual([]);
  });
});

describe('«he preparado…»: solo cuenta si lo preparado es una reserva o una cancelación', () => {
  const opciones = con({ tarjetas: new Set(['opciones']) });
  const huecos = con({ tarjetas: new Set(['huecos']) });
  const accion = con({ tarjetas: new Set(['accion']) });
  const sede = con({ tarjetas: new Set(['sede']) });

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
  ])('«%s» no afirma nada', (texto, r) => {
    expect(afirmacionesDe(texto)).toEqual([]);
    expect(afirmacionSinRespaldo(texto, r)).toBeNull();
  });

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
  ])(
    '«%s» sí lo afirma: sin resumen ni propuesta no tiene respaldo',
    (texto, sobre) => {
      const otras = con({
        tarjetas: new Set(['opciones', 'huecos', 'accion']),
      });
      expect(afirmacionSinRespaldo(texto, nada)).toEqual({
        tipo: 'preparada',
        sobre,
      });
      expect(afirmacionSinRespaldo(texto, otras)).toEqual({
        tipo: 'preparada',
        sobre,
      });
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
    ];
    for (const a of casos) {
      const nota = notaDeRevision(a, 'texto', con({ pendiente: 'RESERVA' }));
      expect(nota).toContain('No llames a confirmar en esta revisión');
      expect(nota).not.toMatch(/llama ahora a (la herramienta|confirmar)/);
    }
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
  });
});
