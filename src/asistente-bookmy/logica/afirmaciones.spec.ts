import {
  afirmacionesDe,
  afirmacionSinRespaldo,
  diceQueEsPrueba,
  Respaldo,
  textoSinRespaldo,
} from './afirmaciones';

const nada: Respaldo = {
  tarjetas: new Set(),
  pendiente: null,
  recienEjecutada: null,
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
    ['¿Lo confirmas?', 'pide_confirmar', null],
    [
      'Vale, cancelo tu cita del viernes. ¿Confirmas?',
      'pide_confirmar',
      'CANCELACION',
    ],
    ['Si está bien, pulsa el botón Confirmar.', 'pide_confirmar', null],
    ['Shall I confirm it?', 'pide_confirmar', null],
    [
      '¡Listo! Tu cita del viernes 27 a las 16:30 está confirmada.',
      'reserva_hecha',
      'RESERVA',
    ],
    ['Hecho, ya está confirmada.', 'reserva_hecha', 'RESERVA'],
    ['Reserva confirmada para el viernes.', 'reserva_hecha', 'RESERVA'],
    ["Don't worry, it's confirmed.", 'reserva_hecha', 'RESERVA'],
    [
      'Your appointment is booked for Friday at 16:30.',
      'reserva_hecha',
      'RESERVA',
    ],
    [
      'Tu cita del jueves ha quedado cancelada.',
      'cancelacion_hecha',
      'CANCELACION',
    ],
    ['Listo, está cancelada.', 'cancelacion_hecha', 'CANCELACION'],
    ["I've cancelled your appointment.", 'cancelacion_hecha', 'CANCELACION'],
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

  it.each([
    'Tengo hueco el viernes a las 16:30 con Andrea. ¿Te va bien?',
    '¿Me confirmas si prefieres por la mañana?',
    '¿Te la reservo a las 16:30?',
    '¿Quieres que te busque otra hora?',
  ])('«%s» → no pide confirmar nada', (texto) => {
    expect(afirmacionesDe(texto)).toEqual([]);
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

  it('«está confirmada» necesita la tarjeta confirmada (o sus citas, o una reserva de hace un momento)', () => {
    const texto = 'Tu reserva está confirmada.';
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['resumen']) }))
        ?.tipo,
    ).toBe('reserva_hecha');
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['confirmada']) })),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['citas']) })),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(texto, con({ recienEjecutada: 'RESERVA' })),
    ).toBeNull();
  });

  it('«está cancelada» necesita la tarjeta cancelada', () => {
    const texto = 'Listo, tu cita está cancelada.';
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['cancelacion']) }))
        ?.tipo,
    ).toBe('cancelacion_hecha');
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['cancelada']) })),
    ).toBeNull();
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

  it('sin nada preparado, pide elegir de nuevo, en el idioma del usuario', () => {
    expect(
      textoSinRespaldo({ tipo: 'preparada', sobre: 'CANCELACION' }, nada, 'es'),
    ).toMatch(/^Todavía no he preparado la cancelación\./);
    expect(
      textoSinRespaldo({ tipo: 'pide_confirmar', sobre: null }, nada, 'en'),
    ).toMatch(/^I haven't prepared anything to confirm yet\./);
  });

  it('ninguno de los textos fijos vuelve a afirmar nada', () => {
    const casos = [
      { tipo: 'reserva_hecha', sobre: 'RESERVA' },
      { tipo: 'cancelacion_hecha', sobre: 'CANCELACION' },
      { tipo: 'preparada', sobre: 'CANCELACION' },
      { tipo: 'preparada', sobre: 'RESERVA' },
    ] as const;
    for (const a of casos) {
      for (const idioma of ['es', 'en'] as const) {
        for (const r of [
          nada,
          con({ tarjetas: new Set(['resumen', 'cancelacion']) }),
        ]) {
          const texto = textoSinRespaldo(a, r, idioma);
          expect(
            afirmacionesDe(texto).filter((x) => x.tipo !== 'pide_confirmar'),
          ).toEqual([]);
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
    expect(diceQueEsPrueba('¡Hecho! Te esperamos el viernes.')).toBe(false);
  });
});
