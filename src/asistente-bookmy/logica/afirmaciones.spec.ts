import {
  Afirmacion,
  afirmacionesDe,
  afirmacionSinRespaldo,
  diceQueEsPrueba,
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
    ];
    const respaldos: Respaldo[] = [
      nada,
      con({ tarjetas: new Set(['resumen']) }),
      con({ tarjetas: new Set(['cancelacion']) }),
      con({ pendiente: 'RESERVA' }),
      con({ pendiente: 'CANCELACION' }),
      con({ ejecutada: 'RESERVA' }),
      con({ ejecutada: 'CANCELACION' }),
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
