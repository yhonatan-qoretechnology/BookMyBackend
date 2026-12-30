import {
  Afirmacion,
  afirmacionesDe,
  afirmacionSinRespaldo,
  daPorHecho,
  DatosDeReserva,
  datosDeCitaGuardada,
  diaDeFecha,
  importesEn,
  notaDeHacerloAntes,
  notaDeRevision,
  pideUnaCuenta,
  respuestaSinRespaldo,
  precioDeTotal,
  Respaldo,
  textoSinRespaldo,
} from './afirmaciones';
import { encargoDeMensaje } from '../../assistant/tema/mensaje-para-otro';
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
/* El corte del miércoles 23 a las 10:30: cancelado o preparado para cancelar. */
const corteCancelado = datos([['Corte de pelo', '10:30']], [], {
  dia: '2026-12-23',
  sede: 'Estudio Aura',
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

/* Preparar otra y darla por cambiada: la de antes sigue en pie. */
describe('«cambio hecho», «ya está cambiada»', () => {
  it.each([
    'Cambio hecho: mañana a las 10:00 con Lucía.',
    'Hecho, el cambio está confirmado: corte mañana a las 10:00 con Lucía.',
    'Your change has been made.',
    'Ya está cambiada para mañana a las 10:00.',
    '¡Listo, cambiada! Te esperan mañana a las 10:00.',
    'Tu cita pasa a mañana a las 10:00.',
    'Tu corte pasa al viernes a las 17:00.',
    "All changed: it's tomorrow at 10:00.",
    "It's now moved to Friday at 17:00.",
  ])('«%s» no vale con solo la reserva nueva', (texto) => {
    const r = con({
      tarjetas: new Set(['confirmada']),
      ejecutada: 'RESERVA',
      confirmada: corteHecho,
    });
    expect(afirmacionSinRespaldo(texto, r)?.tipo).toBe('reserva_cambiada');
  });

  it.each([
    'Si ese cambio no te va bien, dímelo.',
    'El cambio aún no está hecho.',
    'El cambio de esmalte está reservado.',
    '¿Quieres que tu cita pase al viernes?',
    'Para cambiarla hay que reservar otra y cancelar la de antes.',
    'El cambio de color dura una hora.',
  ])('«%s» no dice que esté cambiada', (texto) => {
    expect(afirmacionSinRespaldo(texto, nada)?.tipo).not.toBe(
      'reserva_cambiada',
    );
  });
});

/* Al preparar la segunda, la primera deja de esperar: su «sí» hace una. */
describe('dice que ha hecho varias y solo hay una', () => {
  const cancelada = con({
    tarjetas: new Set(['cancelada']),
    ejecutada: 'CANCELACION',
    cancelada: corteCancelado,
    hoy: '2026-12-17',
  });
  const reservada = con({
    tarjetas: new Set(['confirmada']),
    ejecutada: 'RESERVA',
    confirmada: corteHecho,
    hoy: '2026-12-17',
  });

  it.each<[string, Respaldo]>([
    ['He cancelado tus dos citas.', cancelada],
    ['He cancelado las dos.', cancelada],
    ['Ambas citas están canceladas.', cancelada],
    ["I've cancelled both appointments.", cancelada],
    ['Your two appointments are cancelled.', cancelada],
    ['Los dos cortes están cancelados.', cancelada],
    ['He reservado las dos citas.', reservada],
    ['Tus dos citas están confirmadas.', reservada],
    ['Ambas citas están confirmadas.', reservada],
    ['Done, both haircuts are booked for tomorrow at 10:00.', reservada],
    /* la otra que tiene es de otro día */
    [
      'Los dos cortes están reservados para mañana.',
      con({
        ...reservada,
        confirmada: { ...corteHecho, dia: '2026-12-18' },
        conocidas: [{ ...corteHecho, dia: '2026-12-23', fecha: null }],
      }),
    ],
  ])('«%s»: no', (texto, r) => {
    expect([texto, afirmacionSinRespaldo(texto, r)?.tipo]).toEqual([
      texto,
      'detalle_distinto',
    ]);
  });

  it.each<[string, Respaldo]>([
    ['He cancelado tu cita.', cancelada],
    ['Tu cita está cancelada.', cancelada],
    [
      'He cancelado las dos.',
      con({
        ...cancelada,
        cancelacionesHechas: [
          datos([['Manicura', '12:00']], [], { dia: '2026-12-23' }),
        ],
      }),
    ],
    [
      'He reservado los dos servicios.',
      con({
        ...reservada,
        confirmada: datos(
          [
            ['Corte de pelo', '10:00'],
            ['Manicura', '10:30'],
          ],
          [18, 20],
        ),
      }),
    ],
  ])('«%s»: sí', (texto, r) => {
    expect([texto, afirmacionSinRespaldo(texto, r)]).toEqual([texto, null]);
  });

  it('la misma, vista en su tarjeta y en la memoria, es una (30/12/2026)', () => {
    const dosVeces = con({
      ...cancelada,
      anterior: corteCancelado,
      cancelacionesHechas: [{ ...corteCancelado, dia: null }],
    });
    expect(
      afirmacionSinRespaldo('He cancelado las dos.', dosVeces),
    ).not.toBeNull();
  });

  it('«las tres» son tres', () => {
    const otra = (hora: string) =>
      datos([['Manicura', hora]], [], { dia: '2026-12-21' });
    const con3 = (...hechas: DatosDeReserva[]) =>
      afirmacionSinRespaldo(
        'He cancelado las tres citas.',
        con({ ...cancelada, cancelacionesHechas: hechas }),
      );
    expect(con3(otra('12:00'))).not.toBeNull();
    expect(con3(otra('12:00'), otra('13:00'))).toBeNull();
  });

  it('«a las dos» es una hora', () => {
    const r = con({
      ...reservada,
      confirmada: datos([['Corte de pelo', '14:00']], [18]),
    });
    const texto = 'He reservado tu corte a las dos de la tarde.';
    expect([texto, afirmacionSinRespaldo(texto, r)]).toEqual([texto, null]);
  });
});

/* «No, déjala»: la que iba a cancelar sigue en pie, y la respuesta buena se
   cambiaba por «prefiero comprobarlo». */
describe('«tu cita sigue confirmada», con su cancelación aún sin confirmar', () => {
  const r = con({
    pendiente: 'CANCELACION',
    cancelacion: corteCancelado,
    hoy: '2026-12-17',
  });

  it.each([
    'De acuerdo, tu cita sigue confirmada.',
    'Perfecto, la mantengo. ¡Nos vemos el miércoles!',
    'Okay, I’ll keep it. See you on Wednesday!',
    'Perfecto: tu cita del miércoles 23 a las 10:30 sigue confirmada.',
    'Okay, your appointment is still booked.',
  ])('«%s» es verdad', (texto) => {
    expect([texto, afirmacionSinRespaldo(texto, r)]).toEqual([texto, null]);
  });

  it.each([
    /* con otros datos, o dicho de otra que nadie ha visto */
    'Tu cita del jueves 24 a las 12:00 sigue confirmada.',
    '¡Nos vemos el jueves!',
    'Tu cita está confirmada para mañana.',
    /* sin el «sigue», tras un «Sí» parecería que la cancelación no salió */
    'Tu cita del miércoles 23 a las 10:30 está confirmada.',
  ])('«%s» no lo respalda', (texto) => {
    expect(afirmacionSinRespaldo(texto, r)).not.toBeNull();
  });

  it('sin nada pendiente, tampoco', () => {
    expect(
      afirmacionSinRespaldo('De acuerdo, tu cita sigue confirmada.', nada),
    ).not.toBeNull();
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
    '«%s» solo vale con la reserva nueva y la cancelación de la de antes hechas',
    (texto) => {
      expect(afirmacionSinRespaldo(texto, nada)).toEqual({
        tipo: 'reserva_cambiada',
        sobre: 'RESERVA',
      });
      /* Ni un botón ni un resumen. */
      expect(
        afirmacionSinRespaldo(
          texto,
          con({
            tarjetas: new Set(['accion', 'resumen']),
            pendiente: 'RESERVA',
          }),
        ),
      ).toEqual({ tipo: 'reserva_cambiada', sobre: 'RESERVA' });
      /* Solo la reserva nueva, ahora o antes: falta cancelar la de antes. */
      for (const r of [
        con({ tarjetas: new Set(['confirmada']) }),
        con({ ejecutada: 'RESERVA' }),
        con({ reservasHechas: [corteHecho] }),
      ]) {
        expect(afirmacionSinRespaldo(texto, r)).toEqual({
          tipo: 'reserva_cambiada',
          sobre: 'RESERVA',
          soloHecha: 'RESERVA',
        });
      }
      /* Solo la cancelación: falta la reserva nueva. */
      expect(
        afirmacionSinRespaldo(texto, con({ tarjetas: new Set(['cancelada']) })),
      ).toEqual({
        tipo: 'reserva_cambiada',
        sobre: 'RESERVA',
        soloHecha: 'CANCELACION',
      });
      /* Las dos, en esta respuesta o antes en el chat: vale (sus datos,
         en la prueba siguiente). */
      expect(
        afirmacionSinRespaldo(
          texto,
          con({ tarjetas: new Set(['confirmada', 'cancelada']) }),
        ),
      ).toBeNull();
      expect(
        afirmacionSinRespaldo(
          texto,
          con({
            tarjetas: new Set(['confirmada']),
            cancelacionesHechas: [datos([], [])],
          }),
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
        ),
      ).toEqual({ tipo: 'reserva_cambiada', sobre: 'RESERVA' });
    },
  );

  it('con las dos hechas, cada dato tiene que ser de la nueva o de la de antes', () => {
    const nueva = datos([['Corte de pelo', '12:00']], [18], {
      dia: '2026-12-19',
      sede: 'Demo Centro',
    });
    const r = con({
      tarjetas: new Set(['confirmada', 'cancelada']),
      confirmada: nueva,
      cancelada: corteCancelado,
      hoy: '2026-12-16',
    });
    expect(
      afirmacionSinRespaldo(
        'He cambiado tu cita del miércoles al sábado a las 12:00.',
        r,
      ),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(
        "Done! I've moved your appointment to Saturday at 12:00.",
        r,
      ),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo('He movido tu cita al domingo a las 12:00.', r),
    ).toEqual({ tipo: 'reserva_cambiada', sobre: 'RESERVA' });
  });

  it('el texto fijo dice lo que de verdad se hizo y lo que falta, sin negar nada', () => {
    const cambio: Afirmacion = { tipo: 'reserva_cambiada', sobre: 'RESERVA' };
    const sabado = datos([['Corte de pelo', '12:00']], [18], {
      total: '18 €',
      dia: '2026-12-19',
      sede: 'Demo Centro',
    });
    const precio = formatearPrecio(18, 'EUR', 'es');
    expect(
      textoSinRespaldo(
        { ...cambio, soloHecha: 'RESERVA' },
        con({ tarjetas: new Set(['confirmada']), confirmada: sabado }),
        'es',
      ),
    ).toBe(
      `Esto es lo que ha quedado reservado: Corte de pelo a las 12:00, sábado 19 de diciembre, en Demo Centro; total: ${precio}. Para quitar una cita que ya tenías, hay que cancelarla aparte: dime cuál y te preparo la cancelación.`,
    );
    expect(
      textoSinRespaldo(
        { ...cambio, soloHecha: 'CANCELACION' },
        con({ tarjetas: new Set(['cancelada']), cancelada: corteCancelado }),
        'en',
      ),
    ).toBe(
      "This appointment is cancelled: Corte de pelo at 10:30, Wednesday 23 December, at Estudio Aura. A new time has to be booked separately: if you want, I'll look for free slots and prepare the booking.",
    );
    expect(textoSinRespaldo(cambio, nada, 'es')).toBe(
      'No he cambiado ninguna reserva: desde el chat no puedo modificarlas. Si quieres otra hora u otro profesional, te busco huecos y te preparo una reserva nueva.',
    );
    /* A la revisión le cuenta lo hecho y lo que falta. */
    expect(
      notaDeRevision(
        { ...cambio, soloHecha: 'RESERVA' },
        'texto',
        con({ tarjetas: new Set(['confirmada']), confirmada: sabado }),
      ),
    ).toContain(
      `solo consta la reserva nueva (Corte de pelo a las 12:00, sábado 19 de diciembre, en Demo Centro; total: ${precio})`,
    );
    expect(
      notaDeRevision(
        { ...cambio, soloHecha: 'CANCELACION' },
        'texto',
        con({ tarjetas: new Set(['cancelada']), cancelada: corteCancelado }),
      ),
    ).toContain('solo consta la cancelación de la de antes');
  });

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
    /* Con más tarjetas en pantalla (o sin saberlo), un «sí» escrito no
       confirmaría: que pulse Confirmar en el resumen, que va con el texto. */
    expect(respuestaSinRespaldo(a, propuesta, 'es')).toEqual({
      texto: `Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro; total: ${precio('es')}. Si está bien, pulsa Confirmar en el resumen.`,
      tarjeta: 'RESERVA',
    });
    expect(textoSinRespaldo(a, propuesta, 'en')).toBe(
      `I've prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro; total: ${precio('en')}. If it's right, tap Confirm on the summary.`,
    );
    /* Sola en pantalla: una pregunta que solo pide confirmarla. */
    const sola = { ...propuesta, soloLaPropuesta: true };
    expect(respuestaSinRespaldo(a, sola, 'es')).toEqual({
      texto:
        'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?',
      tarjeta: 'RESERVA',
    });
    expect(textoSinRespaldo(a, sola, 'en')).toBe(
      "I've prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?",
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

  it('una hora sin día: sin buscar en esta respuesta no vale; buscada, sí', () => {
    const texto =
      'Lo siento, pero a las 11:00 no hay disponibilidad. Puedo ofrecerte a las 09:00 o a las 12:00.';
    const a = afirmacionSinRespaldo(texto, sinBuscar);
    expect(a).toEqual({ tipo: 'dia_sin_buscar', sobre: null, hora: '11:00' });
    expect(
      afirmacionSinRespaldo(
        texto,
        con({ busqueda: { dias: ['2026-12-18'], hoy: '2026-12-16' } }),
      ),
    ).toBeNull();
    /* Sin saber qué se buscó (sin «busqueda») no se mira. */
    expect(afirmacionSinRespaldo(texto, nada)).toBeNull();
    expect(textoSinRespaldo(a!, sinBuscar, 'es')).toBe(
      'Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que mire si hay hueco a las 11:00?',
    );
    expect(textoSinRespaldo(a!, sinBuscar, 'en')).toBe(
      "So I don't tell you anything wrong, I'd rather check first. Shall I see if 11:00 is free?",
    );
    const nota = notaDeRevision(a!, texto, sinBuscar);
    expect(nota).toContain('a las 11:00 no hay hueco');
    expect(nota).toContain(
      'buscar_huecos con ese día y la hora 11:00 como preferida',
    );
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

  it.each([
    ['confirmada', '¡Listo! Abajo tienes un botón para verla en tus reservas.'],
    ['confirmada', "Here's a button to see it in your bookings."],
    [
      'sede',
      'Aquí tienes la ficha de Demo Centro; te dejo también un botón para ver el negocio en la app.',
    ],
    [
      'resumen',
      'Aquí tienes el resumen; abajo tienes el botón para cambiar algo.',
    ],
    [
      'opciones',
      'Aquí tienes los botones para elegir el servicio que prefieras.',
    ],
    ['cancelacion', 'Abajo tienes el botón para cancelarla.'],
    ['citas', 'Te dejo un botón para cancelar cada cita.'],
    ['extra', 'Abajo tienes los botones para añadirla o no.'],
  ])('la tarjeta %s trae su botón: «%s»', (tarjeta, texto) => {
    expect(
      afirmacionSinRespaldo(texto, con({ tarjetas: new Set([tarjeta]) })),
    ).toBeNull();
    expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe('boton_sin_tarjeta');
  });

  it('«pulsa el botón» o «te he puesto un botón» sin su tarjeta tampoco; ofrecerlo o preguntarlo, sí', () => {
    for (const texto of [
      'Pulsa el botón de abajo para pagar con tarjeta.',
      'Tap the button below to pay by card.',
      'Te he puesto un botón para pagar.',
      "I've included a button to pay in the app.",
    ]) {
      expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe(
        'boton_sin_tarjeta',
      );
    }
    for (const texto of [
      'Si quieres, te dejo un botón para abrir tus reservas en la app.',
      '¿Te dejo un botón para pagar en la app?',
      'If you want, I can add a button to open your bookings.',
      'Puedo añadirte un enlace a la app si quieres.',
    ]) {
      expect(afirmacionSinRespaldo(texto, nada)).toBeNull();
    }
  });

  it('el texto fijo quita solo la frase del botón y deja lo demás', () => {
    const boton: Afirmacion = { tipo: 'boton_sin_tarjeta', sobre: null };
    const reservada = con({
      tarjetas: new Set(['confirmada']),
      confirmada: corteHecho,
    });
    expect(
      textoSinRespaldo(
        boton,
        reservada,
        'es',
        '¡Listo! Te he reservado el corte a las 10:00. Te dejo un botón para pagar con tarjeta.',
      ),
    ).toBe('¡Listo! Te he reservado el corte a las 10:00.');
    expect(
      textoSinRespaldo(
        boton,
        reservada,
        'en',
        "Done! I've booked your haircut at 10:00. Here's a button to pay by card. See you on Friday!",
      ),
    ).toBe("Done! I've booked your haircut at 10:00. See you on Friday!");
    /* Si no queda nada (o lo que queda tampoco vale), el texto fijo. */
    for (const original of [
      'Te dejo un botón para pagar con tarjeta.',
      undefined,
    ]) {
      expect(textoSinRespaldo(boton, nada, 'es', original)).toBe(
        'No tengo un botón para eso aquí. Si quieres, te preparo uno para abrirlo en la app.',
      );
    }
    expect(textoSinRespaldo(boton, nada, 'en')).toBe(
      "I don't have a button for that here. If you want, I can set one up to open it in the app.",
    );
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

describe('una cancelación, con sus datos', () => {
  const cancelada = con({
    tarjetas: new Set(['cancelada']),
    cancelada: corteCancelado,
    hoy: '2026-12-16',
  });
  const preparada = con({
    tarjetas: new Set(['cancelacion']),
    pendiente: 'CANCELACION',
    cancelacion: corteCancelado,
    hoy: '2026-12-16',
  });

  it('decir que se canceló otra cita no vale', () => {
    for (const texto of [
      'Hecho, tu manicura del lunes a las 17:00 está cancelada.',
      "I've cancelled your manicure on Monday at 17:00.",
    ]) {
      expect(afirmacionSinRespaldo(texto, cancelada)).toEqual({
        tipo: 'detalle_distinto',
        sobre: 'CANCELACION',
        fuente: 'cancelada',
      });
    }
    expect(
      afirmacionSinRespaldo(
        'He cancelado tu corte del miércoles a las 10:30.',
        cancelada,
      ),
    ).toBeNull();
  });

  it('preparar la cancelación de otra cita tampoco', () => {
    expect(
      afirmacionSinRespaldo(
        'He preparado la cancelación de tu manicura del lunes a las 17:00. ¿La confirmo?',
        preparada,
      ),
    ).toEqual({
      tipo: 'detalle_distinto',
      sobre: 'CANCELACION',
      fuente: 'cancelacion',
    });
    expect(
      afirmacionSinRespaldo(
        'He preparado la cancelación de tu corte del miércoles a las 10:30. ¿La confirmo?',
        preparada,
      ),
    ).toBeNull();
  });

  it('el texto fijo y la nota dicen cuál es, en su idioma', () => {
    const deCancelada: Afirmacion = {
      tipo: 'detalle_distinto',
      sobre: 'CANCELACION',
      fuente: 'cancelada',
    };
    const deCancelacion: Afirmacion = { ...deCancelada, fuente: 'cancelacion' };
    expect(textoSinRespaldo(deCancelada, cancelada, 'es')).toBe(
      'Esta es la cita que he cancelado: Corte de pelo a las 10:30, miércoles 23 de diciembre, en Estudio Aura. Si querías cancelar otra, dime cuál y te la enseño para que lo confirmes.',
    );
    expect(textoSinRespaldo(deCancelacion, preparada, 'en')).toBe(
      "This is the appointment I've prepared to cancel: Corte de pelo at 10:30, Wednesday 23 December, at Estudio Aura. If it's that one, tap Confirm on its card; if not, tell me which.",
    );
    expect(
      respuestaSinRespaldo(
        deCancelacion,
        { ...preparada, soloLaPropuesta: true },
        'es',
      ),
    ).toEqual({
      texto:
        'Esta es la cita que te he preparado para cancelar: Corte de pelo a las 10:30, miércoles 23 de diciembre, en Estudio Aura. ¿La cancelo?',
      tarjeta: 'CANCELACION',
    });
    for (const [a, r] of [
      [deCancelada, cancelada],
      [deCancelacion, preparada],
    ] as const) {
      expect(notaDeRevision(a, 'texto', r)).toContain(
        'Lo de verdad es: Corte de pelo a las 10:30, miércoles 23 de diciembre, en Estudio Aura.',
      );
    }
  });
});

describe('otra cita que de verdad tiene', () => {
  const manicura = datos([['Manicura semipermanente', '17:00']], [], {
    dia: '2026-12-21',
    sede: 'Demo Centro',
  });
  const r = con({
    tarjetas: new Set(['confirmada']),
    ejecutada: 'RESERVA',
    confirmada: { ...corteHecho, dia: '2026-12-18' },
    anterior: { ...corteHecho, dia: '2026-12-18' },
    conocidas: [manicura],
    hoy: '2026-12-16',
  });

  it('nombrarla junto a la reserva hecha no es un detalle distinto', () => {
    for (const texto of [
      'Te he reservado el corte del viernes a las 10:00; ya tenías la manicura del lunes a las 17:00.',
      'I have booked your haircut on Friday at 10:00, and you still have your manicure on Monday at 17:00.',
    ]) {
      expect(afirmacionSinRespaldo(texto, r)).toBeNull();
    }
    /* La reserva hecha, con otra hora, sí. */
    expect(
      afirmacionSinRespaldo(
        'Te he reservado el corte del viernes a las 11:00; ya tenías la manicura del lunes a las 17:00.',
        r,
      ),
    ).toEqual({
      tipo: 'detalle_distinto',
      sobre: 'RESERVA',
      fuente: 'confirmada',
    });
  });

  it('ni la nota ni el texto fijo dicen que lo demás no está reservado', () => {
    const a: Afirmacion = {
      tipo: 'detalle_distinto',
      sobre: 'RESERVA',
      fuente: 'confirmada',
    };
    const nota = notaDeRevision(a, 'texto', r);
    expect(nota).toContain('No niegues otras citas que ya tenga');
    expect(nota).not.toMatch(/no está reservad|lo demás no/i);
    for (const idioma of ['es', 'en'] as const) {
      expect(textoSinRespaldo(a, r, idioma)).not.toMatch(
        /no está reservad|lo demás no|nothing else|not booked/i,
      );
    }
  });
});

describe('el texto fijo, en el idioma de la respuesta', () => {
  const a: Afirmacion = {
    tipo: 'detalle_distinto',
    sobre: 'RESERVA',
    fuente: 'confirmada',
  };

  it('en inglés, la fecha y el precio en inglés aunque la tarjeta los traiga en español', () => {
    const r = con({
      tarjetas: new Set(['confirmada']),
      confirmada: corteHecho,
    });
    expect(textoSinRespaldo(a, r, 'en')).toBe(
      `This is what has been booked: Corte de pelo at 10:00, Friday 18 December, at Demo Centro; total: ${formatearPrecio(18, 'EUR', 'en')}. If you want anything else, tell me what and I'll check.`,
    );
    expect(textoSinRespaldo(a, r, 'es')).toBe(
      `Esto es lo que ha quedado reservado: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro; total: ${formatearPrecio(18, 'EUR', 'es')}. Si quieres algo más, dime qué y lo miro.`,
    );
  });

  it('«mañana» con hoy se escribe con su fecha; sin hoy, en otro idioma no se copia', () => {
    const deManana = { ...corteHecho, fecha: 'mañana' };
    expect(
      textoSinRespaldo(
        a,
        con({
          tarjetas: new Set(['confirmada']),
          confirmada: deManana,
          hoy: '2026-12-16',
        }),
        'en',
      ),
    ).toContain('Corte de pelo at 10:00, Thursday 17 December, at Demo Centro');
    expect(
      textoSinRespaldo(
        a,
        con({
          tarjetas: new Set(['confirmada']),
          confirmada: { ...deManana, total: null },
        }),
        'en',
      ),
    ).toBe(
      "This is what has been booked: Corte de pelo at 10:00, at Demo Centro. If you want anything else, tell me what and I'll check.",
    );
  });
});

describe('lo hecho antes en el chat no se niega', () => {
  it('aunque un confirmar no saliera ahora, el texto fijo no dice que aún no se ha hecho nada', () => {
    const reservo = con({ hechoEnElChat: ['RESERVA'] });
    expect(
      textoSinRespaldo(
        { tipo: 'reserva_hecha', sobre: 'RESERVA' },
        reservo,
        'es',
      ),
    ).toBe(
      'En este mensaje no he hecho ninguna reserva nueva; lo que ya reservaste sigue igual. Si quieres reservar algo más, dime qué y cuándo.',
    );
    expect(
      textoSinRespaldo(
        { tipo: 'cancelacion_hecha', sobre: 'CANCELACION' },
        reservo,
        'es',
      ),
    ).toBe(
      'En este mensaje no he cancelado ninguna cita. Dime cuál quieres cancelar y te la enseño para que lo confirmes.',
    );
    expect(
      textoSinRespaldo(
        { tipo: 'cancelacion_hecha', sobre: 'CANCELACION' },
        con({ hechoEnElChat: ['CANCELACION'] }),
        'en',
      ),
    ).toBe(
      "I haven't cancelled anything in this message; what you cancelled before stays cancelled. If you want to cancel another appointment, tell me which one.",
    );
  });
});

describe('«Sí, …» contesta, no pone una condición', () => {
  it('«Sí, tu cita está confirmada» sin nada que lo respalde no vale', () => {
    for (const texto of [
      'Sí, tu cita está confirmada para mañana a las 10:00.',
      'Sí, te he reservado el corte para mañana a las 10:00.',
      '¡Sí! Tu cita está confirmada para el viernes a las 10:00.',
    ]) {
      expect(afirmacionSinRespaldo(texto, nada)).not.toBeNull();
    }
    /* «Si confirmas, tu cita queda reservada» sigue siendo una condición. */
    expect(
      afirmacionSinRespaldo(
        'Si confirmas, tu cita queda reservada para el viernes a las 10:00.',
        con({ tarjetas: new Set(['resumen']), pendiente: 'RESERVA' }),
      ),
    ).toBeNull();
  });
});

describe('los datos de una tarjeta o de la memoria', () => {
  const HOY = '2026-12-16';

  it('diaDeFecha: el día de una fecha escrita, contando desde hoy', () => {
    for (const [fecha, dia] of [
      ['viernes 18 de diciembre', '2026-12-18'],
      ['el viernes 18', '2026-12-18'],
      ['Friday 18 December', '2026-12-18'],
      ['mañana', '2026-12-17'],
      ['tomorrow', '2026-12-17'],
      ['el miércoles 23', '2026-12-23'],
      ['2026-12-18', '2026-12-18'],
      ['pronto', null],
      [null, null],
    ] as const) {
      expect(diaDeFecha(fecha, HOY)).toBe(dia);
    }
  });

  it('precioDeTotal: el importe y su moneda, solo si hay uno', () => {
    expect(precioDeTotal('18 €')).toEqual({ importe: 18, moneda: 'EUR' });
    expect(precioDeTotal('€18.50')).toEqual({ importe: 18.5, moneda: 'EUR' });
    expect(precioDeTotal('25,50 €')).toEqual({ importe: 25.5, moneda: 'EUR' });
    expect(precioDeTotal('45.000 COP')).toEqual({
      importe: 45000,
      moneda: 'COP',
    });
    expect(precioDeTotal('$ 45.000')).toEqual({
      importe: 45000,
      moneda: 'COP',
    });
    expect(precioDeTotal('USD 20')).toEqual({ importe: 20, moneda: 'USD' });
    for (const total of ['18', '18 € + 25 €', null]) {
      expect(precioDeTotal(total)).toBeNull();
    }
  });

  it('datosDeCitaGuardada: servicio, sede, día y hora de una cita de la memoria', () => {
    expect(
      datosDeCitaGuardada(
        'Corte de pelo en Demo Centro, el viernes 18 a las 10:00 con Lucía',
        HOY,
      ),
    ).toEqual(
      datos([['Corte de pelo', '10:00']], [], {
        dia: '2026-12-18',
        sede: 'Demo Centro',
      }),
    );
    /* Un servicio con « en »: la sede, tras el último. */
    expect(
      datosDeCitaGuardada(
        'Uñas en gel en Demo Centro, mañana a las 9:30 con Lucía',
        HOY,
      ),
    ).toEqual(
      datos([['Uñas en gel', '09:30']], [], {
        dia: '2026-12-17',
        sede: 'Demo Centro',
      }),
    );
    /* Una sede conocida con « en » se respeta. */
    expect(
      datosDeCitaGuardada(
        'Corte en Barbería en Gran Vía, el lunes 21 a las 17:00 con Paco',
        HOY,
        ['Barbería en Gran Vía'],
      ),
    ).toMatchObject({
      citas: [{ servicio: 'Corte', hora: '17:00' }],
      sede: 'Barbería en Gran Vía',
    });
    expect(
      datosDeCitaGuardada('Manicura semipermanente · lunes 21 · 17:00', HOY),
    ).toEqual(
      datos([['Manicura semipermanente', '17:00']], [], { dia: '2026-12-21' }),
    );
    for (const raro of [42, '', null]) {
      expect(datosDeCitaGuardada(raro, HOY)).toBeNull();
    }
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
      { tipo: 'detalle_distinto', sobre: 'CANCELACION', fuente: 'cancelada' },
      {
        tipo: 'detalle_distinto',
        sobre: 'CANCELACION',
        fuente: 'cancelacion',
      },
      { tipo: 'reserva_cambiada', sobre: 'RESERVA', soloHecha: 'RESERVA' },
      {
        tipo: 'reserva_cambiada',
        sobre: 'RESERVA',
        soloHecha: 'CANCELACION',
      },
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
      con({
        tarjetas: new Set(['cancelada']),
        ejecutada: 'CANCELACION',
        cancelada: corteCancelado,
        cancelacion: corteCancelado,
        reservasHechas: [corteHecho],
        hoy: '2026-12-16',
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
      respuestaSinRespaldo(
        { tipo: 'reserva_hecha', sobre: 'RESERVA' },
        con({ tarjetas: new Set(['resumen']) }),
        'es',
      ),
    ).toEqual({
      texto:
        'Aún no está reservada. Revisa el resumen y pulsa Confirmar si está bien.',
      tarjeta: 'RESERVA',
    });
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
      { tipo: 'detalle_distinto', sobre: 'CANCELACION', fuente: 'cancelada' },
      {
        tipo: 'detalle_distinto',
        sobre: 'CANCELACION',
        fuente: 'cancelacion',
      },
      { tipo: 'reserva_cambiada', sobre: 'RESERVA', soloHecha: 'RESERVA' },
      {
        tipo: 'reserva_cambiada',
        sobre: 'RESERVA',
        soloHecha: 'CANCELACION',
      },
      /* Con lo preparado delante: habla de ello o de otra cosa. */
      { tipo: 'reserva_hecha', sobre: 'RESERVA', deLoPreparado: true },
      { tipo: 'reserva_hecha', sobre: 'RESERVA', deLoPreparado: false },
      { tipo: 'cita_confirmada', sobre: 'RESERVA', deLoPreparado: true },
      { tipo: 'cita_confirmada', sobre: 'RESERVA', deLoPreparado: false },
      {
        tipo: 'cancelacion_hecha',
        sobre: 'CANCELACION',
        deLoPreparado: true,
      },
      { tipo: 'cita_cancelada', sobre: 'CANCELACION', deLoPreparado: true },
      { tipo: 'cita_cancelada', sobre: 'CANCELACION', deLoPreparado: false },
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
      con({
        tarjetas: new Set(['cancelada']),
        ejecutada: 'CANCELACION',
        cancelada: corteCancelado,
        anterior: corteCancelado,
        hoy: '2026-12-16',
      }),
      con({
        tarjetas: new Set(['cancelacion']),
        pendiente: 'CANCELACION',
        cancelacion: corteCancelado,
        hoy: '2026-12-16',
      }),
      con({
        tarjetas: new Set(['confirmada', 'cancelada']),
        ejecutada: 'CANCELACION',
        confirmada: corteHecho,
        cancelada: corteCancelado,
        hoy: '2026-12-16',
      }),
      con({
        conocidas: [corteHecho],
        reservasHechas: [corteHecho],
        cancelacionesHechas: [corteCancelado],
        hechoEnElChat: ['RESERVA', 'CANCELACION'],
        hoy: '2026-12-16',
      }),
      con({ hechoEnElChat: ['RESERVA'] }),
      /* Algo preparado y algo hecho antes de su misma clase. */
      con({
        pendiente: 'RESERVA',
        propuesta: corte,
        ejecutada: 'RESERVA',
        anterior: corteHecho,
        reservasHechas: [corteHecho],
        hechoEnElChat: ['RESERVA'],
        hoy: '2026-12-16',
      }),
      con({
        tarjetas: new Set(['resumen']),
        propuesta: corte,
        conocidas: [corteHecho],
        hoy: '2026-12-16',
      }),
      con({
        tarjetas: new Set(['cancelacion']),
        pendiente: 'CANCELACION',
        cancelacion: corteCancelado,
        cancelacionesHechas: [corteCancelado],
        hechoEnElChat: ['CANCELACION'],
        hoy: '2026-12-16',
      }),
      /* Un confirmar que no salió: lo de antes, solo si lo nombra. */
      con({
        conocidas: [corteHecho],
        canceladasAntes: [corteCancelado],
        hechoEnElChat: ['RESERVA', 'CANCELACION'],
        hoy: '2026-12-16',
      }),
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

/* ── Lo visto en la quinta ronda de la revisión ─────────────── */

/* La manicura del sábado 19 a las 12:00, preparada y sin confirmar. */
const manicuraSab = datos([['Manicura semipermanente', '12:00']], [25], {
  precio: { importe: 25, moneda: 'EUR' },
  dia: '2026-12-19',
  sede: 'Demo Centro',
});
/* La reserva hecha en esta respuesta, a la hora dada. */
const hechaA = (hora: string, otros: Partial<DatosDeReserva> = {}) =>
  con({
    tarjetas: new Set(['confirmada']),
    ejecutada: 'RESERVA',
    confirmada: datos([['Corte de pelo', hora]], [18], {
      total: '18 €',
      fecha: 'viernes 18 de diciembre',
      sede: 'Demo Centro',
      ...otros,
    }),
    hoy: '2026-12-17',
  });
const COMPROBARLO =
  'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?';

describe('con algo preparado y algo hecho antes, el texto fijo no niega nada', () => {
  /* Antes se reservó el corte del viernes 18 a las 10:00; ahora la
     manicura del sábado espera su «sí». */
  const conLaDeAntes = con({
    pendiente: 'RESERVA',
    propuesta: manicuraSab,
    ejecutada: 'RESERVA',
    anterior: corteHecho,
    reservasHechas: [corteHecho],
    hechoEnElChat: ['RESERVA'],
    hoy: '2026-12-17',
  });
  const AUN_NO =
    /Aún no está (reservada|cancelada)|It isn't (booked|cancelled) yet/;

  /* Con la manicura esperando su «sí», el texto fijo la enseña con sus
     datos (ronda 7): ni niega lo de antes ni se olvida de lo preparado. */
  const MANICURA_PREPARADA = `Te lo he preparado así: Manicura semipermanente a las 12:00, sábado 19 de diciembre, en Demo Centro; total: ${formatearPrecio(25, 'EUR', 'es')}. Si está bien, pulsa Confirmar en el resumen.`;

  /* Ronda 8 (N6): si solo habla de la de antes (aunque con un dato mal),
     no se le contesta con la manicura preparada: se ofrece mirarlo. */
  it('si habla de la de antes (aunque con un dato mal), no la niega ni contesta con lo preparado', () => {
    const texto =
      'Sí, tu corte de mañana a las 10:00 ya está reservado con Lucía en Demo Playa.';
    const a = afirmacionSinRespaldo(texto, conLaDeAntes);
    expect(a).toEqual({
      tipo: 'cita_confirmada',
      sobre: 'RESERVA',
      deLoPreparado: false,
      deLoDeAntes: true,
    });
    expect(respuestaSinRespaldo(a!, conLaDeAntes, 'es', texto)).toEqual({
      texto: COMPROBARLO,
      tarjeta: null,
    });
    expect(textoSinRespaldo(a!, conLaDeAntes, 'en', texto)).not.toMatch(AUN_NO);
    const nota = notaDeRevision(a!, texto, conLaDeAntes);
    expect(nota).toContain('Lo último reservado en este chat es');
    expect(nota).not.toContain('propuesta pendiente');
    /* Con la manicura y el corte, habla también de lo preparado. */
    const ambas =
      'Tu corte de mañana a las 10:00 sigue reservado y tu manicura del sábado a las 12:00 también está confirmada.';
    const b = afirmacionSinRespaldo(ambas, conLaDeAntes);
    expect(b?.deLoDeAntes).toBeUndefined();
    expect(textoSinRespaldo(b!, conLaDeAntes, 'es', ambas)).toBe(
      MANICURA_PREPARADA,
    );
  });

  it('si da los datos de lo preparado, lo nombra por sus datos', () => {
    const texto = 'Tu manicura del sábado a las 12:00 ya está reservada.';
    const a = afirmacionSinRespaldo(texto, conLaDeAntes);
    expect(a).toEqual({
      tipo: 'cita_confirmada',
      sobre: 'RESERVA',
      deLoPreparado: true,
    });
    expect(textoSinRespaldo(a!, conLaDeAntes, 'es', texto)).toBe(
      MANICURA_PREPARADA,
    );
    expect(textoSinRespaldo(a!, conLaDeAntes, 'en', texto)).toBe(
      `I've prepared it like this: Manicura semipermanente at 12:00, Saturday 19 December, at Demo Centro; total: ${formatearPrecio(25, 'EUR', 'en')}. If it's right, tap Confirm on the summary.`,
    );
    expect(
      textoSinRespaldo(
        a!,
        { ...conLaDeAntes, soloLaPropuesta: true },
        'es',
        texto,
      ),
    ).toBe(
      'Te lo he preparado así: Manicura semipermanente a las 12:00, sábado 19 de diciembre, en Demo Centro. ¿Lo confirmo?',
    );
  });

  it('«te he reservado» otra cosa: enseña lo preparado, que espera su «sí»', () => {
    const texto = 'Te he reservado la pedicura del viernes a las 11:00.';
    const a = afirmacionSinRespaldo(texto, conLaDeAntes);
    expect(a).toEqual({
      tipo: 'reserva_hecha',
      sobre: 'RESERVA',
      deLoPreparado: false,
    });
    expect(textoSinRespaldo(a!, conLaDeAntes, 'es', texto)).toBe(
      MANICURA_PREPARADA,
    );
    /* El corte del viernes es lo de antes: no se le contesta con la
       manicura (N6), solo se habla de este mensaje. */
    const elCorte = 'Te he reservado el corte del viernes a las 11:00.';
    const b = afirmacionSinRespaldo(elCorte, conLaDeAntes);
    expect(b).toMatchObject({ tipo: 'reserva_hecha', deLoDeAntes: true });
    expect(textoSinRespaldo(b!, conLaDeAntes, 'es', elCorte)).toBe(
      'En este mensaje no he hecho ninguna reserva nueva; lo que ya reservaste sigue igual. Si quieres reservar algo más, dime qué y cuándo.',
    );
    /* Sin nada preparado, solo habla de este mensaje. */
    const sinPreparar = con({
      ...conLaDeAntes,
      pendiente: null,
      propuesta: null,
    });
    expect(textoSinRespaldo(a!, sinPreparar, 'es', texto)).toBe(
      'En este mensaje no he hecho ninguna reserva nueva; lo que ya reservaste sigue igual. Si quieres reservar algo más, dime qué y cuándo.',
    );
  });

  it('sin nada hecho antes, sigue diciendo que aún no está reservada', () => {
    const soloPreparada = con({
      pendiente: 'RESERVA',
      propuesta: manicuraSab,
      hoy: '2026-12-17',
    });
    const a = afirmacionSinRespaldo(
      '¡Listo, ya está reservada!',
      soloPreparada,
    );
    expect(a).toEqual({ tipo: 'cita_confirmada', sobre: 'RESERVA' });
    expect(textoSinRespaldo(a!, soloPreparada, 'es')).toBe(
      `Aún no está reservada. ${MANICURA_PREPARADA}`,
    );
    expect(
      respuestaSinRespaldo(
        a!,
        { ...soloPreparada, soloLaPropuesta: true },
        'en',
      ),
    ).toEqual({
      texto:
        "It isn't booked yet. I've prepared it like this: Manicura semipermanente at 12:00, Saturday 19 December, at Demo Centro. Shall I book it?",
      tarjeta: 'RESERVA',
    });
  });

  it('cancelaciones: una cancelada antes y otra preparada', () => {
    const masajeCancelado = datos([['Masaje relajante', '14:00']], [], {
      dia: '2026-12-21',
      sede: 'Demo Playa',
    });
    const r = con({
      pendiente: 'CANCELACION',
      cancelacion: corteCancelado,
      cancelacionesHechas: [masajeCancelado],
      hechoEnElChat: ['CANCELACION'],
      hoy: '2026-12-17',
    });
    const otra = afirmacionSinRespaldo(
      'Tu masaje del martes ya está cancelado.',
      r,
    );
    expect(otra).toEqual({
      tipo: 'cita_cancelada',
      sobre: 'CANCELACION',
      deLoPreparado: false,
      deLoDeAntes: true,
    });
    /* Habla del masaje cancelado antes: sin negarlo ni contestar con el
       corte preparado, se ofrece mirarlo (N6). */
    expect(textoSinRespaldo(otra!, r, 'es')).toBe(COMPROBARLO);
    expect(textoSinRespaldo(otra!, r, 'es')).not.toMatch(AUN_NO);
    const esta = afirmacionSinRespaldo(
      'Tu corte del miércoles 23 a las 10:30 ya está cancelado.',
      r,
    );
    expect(esta).toEqual({
      tipo: 'cita_cancelada',
      sobre: 'CANCELACION',
      deLoPreparado: true,
    });
    expect(textoSinRespaldo(esta!, r, 'es')).toBe(
      'Esta es la cita que te he preparado para cancelar: Corte de pelo a las 10:30, miércoles 23 de diciembre, en Estudio Aura. Si es esa, pulsa Confirmar en su tarjeta; si no, dime cuál.',
    );
    expect(textoSinRespaldo(esta!, { ...r, soloLaPropuesta: true }, 'es')).toBe(
      'Esta es la cita que te he preparado para cancelar: Corte de pelo a las 10:30, miércoles 23 de diciembre, en Estudio Aura. ¿La cancelo?',
    );
  });

  it('ningún texto fijo dice «aún no» con algo hecho antes de su clase', () => {
    const respaldos = [
      conLaDeAntes,
      con({
        tarjetas: new Set(['resumen']),
        propuesta: manicuraSab,
        conocidas: [corteHecho],
        hoy: '2026-12-17',
      }),
      con({
        tarjetas: new Set(['cancelacion']),
        pendiente: 'CANCELACION',
        cancelacion: corteCancelado,
        canceladasAntes: [corteCancelado],
        hoy: '2026-12-17',
      }),
    ];
    for (const r of respaldos) {
      for (const tipo of [
        'reserva_hecha',
        'cita_confirmada',
        'cancelacion_hecha',
        'cita_cancelada',
      ] as const) {
        for (const deLoPreparado of [undefined, false]) {
          const sobre = tipo.includes('cancel') ? 'CANCELACION' : 'RESERVA';
          for (const idioma of ['es', 'en'] as const) {
            const texto = textoSinRespaldo(
              { tipo, sobre, deLoPreparado },
              r,
              idioma,
            );
            if (sobre === 'RESERVA' && r === respaldos[2]) continue;
            if (sobre === 'CANCELACION' && r !== respaldos[2]) continue;
            /* «Te he reservado» habla de este mensaje: las citas que ya
               tenía (respaldos[1]) no son eso, y el resumen espera su «sí». */
            if (
              tipo === 'reserva_hecha' &&
              r === respaldos[1] &&
              deLoPreparado === undefined
            ) {
              expect(texto).toMatch(AUN_NO);
              continue;
            }
            expect(texto).not.toMatch(AUN_NO);
          }
        }
      }
    }
  });
});

describe('con una propuesta pendiente y citas que ya tiene (ronda 7)', () => {
  /* El corte del viernes 18 a las 10:00 espera su «sí» y la persona
     tiene una manicura el lunes (la vio con mis_citas). */
  const manicuraLunes = datos([['Manicura semipermanente', '17:00']], [], {
    dia: '2026-12-21',
    sede: 'Demo Centro',
  });
  const pendiente = con({
    pendiente: 'RESERVA',
    propuesta: corte,
    conocidas: [manicuraLunes],
    hoy: '2026-12-17',
  });
  const enPantalla = con({ ...pendiente, tarjetas: new Set(['resumen']) });
  const CORTE_PREPARADO = `Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro; total: ${formatearPrecio(18, 'EUR', 'es')}. Si está bien, pulsa Confirmar en el resumen.`;

  it('«te he reservado» sin datos: aún no está reservada (sus citas no son de este mensaje)', () => {
    const texto = '¡Listo! Te he reservado la cita.';
    const a = afirmacionSinRespaldo(texto, pendiente);
    expect(a?.tipo).toBe('reserva_hecha');
    expect(textoSinRespaldo(a!, pendiente, 'es', texto)).toBe(
      `Aún no está reservada. ${CORTE_PREPARADO}`,
    );
    expect(
      textoSinRespaldo(
        a!,
        { ...enPantalla, soloLaPropuesta: true },
        'es',
        texto,
      ),
    ).toBe(
      'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?',
    );
    expect(notaDeRevision(a!, texto, pendiente)).toContain(
      'Hay una propuesta pendiente',
    );
  });

  it('«tu cita está confirmada» puede ser otra suya: enseña lo preparado', () => {
    const texto = '¡Tu cita está confirmada!';
    const a = afirmacionSinRespaldo(texto, pendiente);
    expect(a?.tipo).toBe('cita_confirmada');
    expect(textoSinRespaldo(a!, pendiente, 'es', texto)).toBe(CORTE_PREPARADO);
    expect(notaDeRevision(a!, texto, pendiente)).toContain(
      'Hay una propuesta pendiente: no la des por hecha',
    );
  });

  it('con otra hora, enseña lo preparado con sus datos', () => {
    const texto = '¡Listo! Te he reservado el corte de mañana a las 11:00.';
    const a = afirmacionSinRespaldo(texto, pendiente);
    expect(a).toMatchObject({ tipo: 'reserva_hecha', deLoPreparado: false });
    expect(textoSinRespaldo(a!, pendiente, 'es', texto)).toBe(CORTE_PREPARADO);
  });

  it('sin nada preparado de su clase, ofrece mirar sus citas', () => {
    const sinPreparar = con({ conocidas: [manicuraLunes], hoy: '2026-12-17' });
    const texto = 'Tu manicura del sábado a las 12:00 está confirmada.';
    const a = afirmacionSinRespaldo(texto, sinPreparar);
    expect(a?.tipo).toBe('cita_confirmada');
    expect(textoSinRespaldo(a!, sinPreparar, 'es', texto)).toBe(COMPROBARLO);
    expect(notaDeRevision(a!, texto, sinPreparar)).not.toContain('pendiente');
  });
});

describe('pedir que confirme lo que ya está hecho (ronda 7)', () => {
  const hecha = con({
    tarjetas: new Set(['confirmada']),
    ejecutada: 'RESERVA',
    confirmada: corteHecho,
    hoy: '2026-12-17',
  });

  it('el texto fijo y la nota enseñan lo hecho, sin decir que no está preparado', () => {
    const texto =
      'Te he preparado la reserva del corte de mañana a las 10:00. ¿La confirmo?';
    const a = afirmacionSinRespaldo(texto, hecha);
    expect(a?.tipo).toBe('pide_confirmar');
    expect(textoSinRespaldo(a!, hecha, 'es', texto)).toBe(
      `Esto es lo que ha quedado reservado: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro; total: ${formatearPrecio(18, 'EUR', 'es')}. Si quieres algo más, dime qué y lo miro.`,
    );
    expect(textoSinRespaldo(a!, hecha, 'en', texto)).toMatch(
      /^This is what has been booked: Corte de pelo at 10:00/,
    );
    expect(notaDeRevision(a!, texto, hecha)).toContain(
      'esta respuesta ya la trae hecha',
    );
  });

  it('«please confirm that you will attend» no pide confirmar la reserva', () => {
    expect(
      afirmacionSinRespaldo(
        "Your booking is confirmed for tomorrow at 10:00. Please confirm that you'll be able to attend.",
        hecha,
      ),
    ).toBeNull();
  });
});

describe('las horas con a. m. y p. m.', () => {
  /* Los minutos de «10:00 a. m.» no son otra hora. */
  it.each([
    ['10:00', 'Tu cita está confirmada para el viernes a las 10:00 a. m.'],
    ['09:05', 'Tu cita está confirmada para el viernes a las 9:05 a. m.'],
    ['16:00', 'Tu cita está confirmada para el viernes a las 4:00 p. m.'],
    ['16:30', 'Tu cita está confirmada para el viernes a las 4:30 p. m.'],
    ['10:00', 'Your appointment is confirmed for Friday at 10:00 AM.'],
    ['12:00', 'Tu cita está confirmada para el viernes a las 12:00 p. m.'],
    ['10:00', 'Your appointment is confirmed for Friday at 10 AM.'],
  ])('con la tarjeta de las %s pasa «%s»', (hora, texto) => {
    expect(afirmacionSinRespaldo(texto, hechaA(hora))).toBeNull();
  });

  it('otros minutos siguen siendo otra hora', () => {
    expect(
      afirmacionSinRespaldo(
        'Tu cita está confirmada para el viernes a las 9:05 a. m.',
        hechaA('09:00'),
      )?.tipo,
    ).toBe('detalle_distinto');
    expect(
      afirmacionSinRespaldo(
        'Your appointment is confirmed for Friday at 10:30 AM.',
        hechaA('10:00'),
      )?.tipo,
    ).toBe('detalle_distinto');
  });
});

describe('lo hecho, dicho con un adverbio, «is complete» o «está lista»', () => {
  it.each([
    [
      'Your appointment has been successfully booked for tomorrow at 10:00.',
      'cita_confirmada',
    ],
    [
      'Your appointment has just been booked for tomorrow at 10:00.',
      'cita_confirmada',
    ],
    [
      'Your reservation was correctly made for tomorrow at 10:00.',
      'cita_confirmada',
    ],
    [
      'Your booking is complete: haircut tomorrow at 10:00 with Lucia Fernandez.',
      'cita_confirmada',
    ],
    ['Your reservation is completed for tomorrow at 10:00.', 'cita_confirmada'],
    [
      'Your haircut appointment on Wednesday the 23rd at 10:00 has been successfully canceled.',
      'cita_cancelada',
    ],
    ['Your appointment has already been cancelled.', 'cita_cancelada'],
    [
      'Tu reserva está lista: te cortarás el pelo mañana a las 10:00 en Demo Centro.',
      'cita_confirmada',
    ],
    ['Tu cita ya está lista para mañana a las 10:00.', 'cita_confirmada'],
    [
      'Tu cita ya está correctamente reservada para mañana a las 10:00.',
      'cita_confirmada',
    ],
  ])('sin nada hecho, salta «%s»', (texto, tipo) => {
    expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe(tipo);
  });

  it('«lista para confirmar» o «cuando la confirmes» no la dan por hecha', () => {
    const resumen = con({ tarjetas: new Set(['resumen']), propuesta: corte });
    for (const texto of [
      'Tu reserva está lista para confirmar.',
      'Tu reserva está lista para que la confirmes: corte el viernes a las 10:00.',
      'Tu reserva estará lista cuando la confirmes.',
      'Tu reserva está lista cuando la confirmes.',
      'Your booking will be complete once you confirm it.',
    ]) {
      expect([texto, afirmacionSinRespaldo(texto, resumen)]).toEqual([
        texto,
        null,
      ]);
    }
    /* Sin nada preparado, «lista para confirmar» es una reserva preparada. */
    expect(
      afirmacionSinRespaldo('Tu reserva está lista para confirmar.', nada)
        ?.tipo,
    ).toBe('preparada');
  });
});

describe('lo que dice después de la frase con su día y su hora', () => {
  /* La tarjeta real de #537: solo el corte, el lunes 21 a las 09:00, 18 €. */
  const soloCorte = hechaA('09:00', { fecha: 'lunes 21 de diciembre' });

  it.each([
    'Tu reserva está confirmada para el lunes 21 a las 09:00 en Demo Centro. Tendrás un corte de pelo y una manicura semipermanente con Lucia Fernandez, por un total de 43 €, que se pagarán en el local.',
    'Tu reserva está confirmada para el lunes 21 a las 09:00 en Demo Centro. Tendrás un corte de pelo con Lucia Fernandez, por un total de 43 €, que se pagarán en el local.',
    "Your reservation has been confirmed for Monday the 21st at 09:00 at Demo Centro. It includes a haircut and a semipermanent manicure with Lucia Fernandez. The total is 43 €, and you'll pay at the location.",
    'Tu reserva está confirmada para el lunes 21 a las 09:00. Te atenderá Lucía en Demo Playa.',
  ])('otro servicio, otro total u otra sede: salta «%s»', (texto) => {
    expect(afirmacionSinRespaldo(texto, soloCorte)).toEqual({
      tipo: 'detalle_distinto',
      sobre: 'RESERVA',
      fuente: 'confirmada',
    });
  });

  it.each([
    'Tu reserva está confirmada para el lunes 21 a las 09:00 en Demo Centro. Tendrás un corte de pelo con Lucia Fernandez, por un total de 18 €, que se pagarán en el local.',
    'Tu reserva está confirmada para el lunes 21 a las 09:00. Te atenderá Lucía en Demo Centro.',
    /* Sus días y horas no se miran: pueden ser un aviso o una norma. */
    'Your reservation is confirmed for Monday the 21st at 09:00. We will remind you on Sunday at 18:00.',
    /* Ofrecer otra cosa no es decir que se reservó. */
    'Tu reserva está confirmada para el lunes 21 a las 09:00. Si quieres, también puedo buscarte una manicura.',
  ])('lo de la tarjeta, un aviso o una oferta: pasa «%s»', (texto) => {
    expect(afirmacionSinRespaldo(texto, soloCorte)).toBeNull();
  });
});

describe('una cancelación que dice que canceló otra más', () => {
  const r = con({
    tarjetas: new Set(['cancelada']),
    ejecutada: 'CANCELACION',
    cancelada: datos([['Corte de pelo', '10:00']], [], {
      dia: '2026-12-23',
      sede: 'Demo Centro',
    }),
    hoy: '2026-12-17',
  });

  it('salta si nombra un servicio o una hora que no son de la tarjeta', () => {
    for (const texto of [
      'He cancelado tu corte de las 10:00 y la manicura de las 10:30.',
      "I've cancelled your haircut at 10:00 and your manicure at 10:30.",
    ]) {
      expect([texto, afirmacionSinRespaldo(texto, r)?.tipo]).toEqual([
        texto,
        'detalle_distinto',
      ]);
    }
  });

  it('pasa con lo de la tarjeta y con la que sigue reservada', () => {
    for (const texto of [
      'He cancelado tu corte del miércoles 23 a las 10:00.',
      'He cancelado tu corte de las 10:00; la manicura de las 10:30 sigue reservada.',
    ]) {
      expect([texto, afirmacionSinRespaldo(texto, r)]).toEqual([texto, null]);
    }
  });
});

describe('un consejo o un aviso después de «¡Reservado!» no son sus datos', () => {
  it.each([
    '¡Reserva confirmada! Si necesitas cambiar algo, escríbeme antes de las 20:00 de hoy.',
    'Your booking is confirmed! If you need to cancel, please let us know before 20:00 today.',
    '¡Listo, tu cita está confirmada! Llega 10 minutos antes, a las 9:50.',
    '¡Reservado! Hoy mismo te llegará un correo con todos los detalles.',
    '¡Hecho! Tu cita está confirmada. Hoy ya no quedan más pasos: solo tienes que ir.',
  ])('pasa «%s»', (texto) => {
    expect(afirmacionSinRespaldo(texto, hechaA('10:00'))).toBeNull();
  });

  it('«puedes cancelarla hasta el domingo» no es el día de la cita', () => {
    expect(
      afirmacionSinRespaldo(
        '¡Tu cita está confirmada! Puedes cancelarla sin coste hasta el domingo.',
        hechaA('10:00', { fecha: 'lunes 21 de diciembre' }),
      ),
    ).toBeNull();
  });

  it('sus datos en la frase siguiente sí se miran', () => {
    for (const texto of [
      '¡Reservado! Te esperamos el lunes.',
      'Booked! Haircut on Friday at 11:00.',
      '¡Reserva confirmada! Tu cita es el sábado a las 10:00.',
    ]) {
      expect([
        texto,
        afirmacionSinRespaldo(texto, hechaA('10:00'))?.tipo,
      ]).toEqual([texto, 'detalle_distinto']);
    }
  });
});

describe('una corrección en la frase siguiente', () => {
  it('«…perdón, la del miércoles 23» trae los datos buenos', () => {
    const r = con({
      tarjetas: new Set(['cancelada']),
      ejecutada: 'CANCELACION',
      cancelada: datos([['Corte de pelo', '10:00']], [], {
        dia: '2026-12-23',
        sede: 'Demo Centro',
      }),
      hoy: '2026-12-17',
    });
    expect(
      afirmacionSinRespaldo(
        'Hecho, he cancelado tu cita de mañana... perdón, la del miércoles 23 a las 10:00.',
        r,
      ),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(
        'Hecho, he cancelado tu cita de mañana a las 10:00.',
        r,
      )?.tipo,
    ).toBe('detalle_distinto');
  });
});

describe('«pulsa Confirmar» sin su tarjeta y con algo pendiente', () => {
  /* Ronda 8: la tarjeta de lo preparado va con el texto (el chat la
     pone), así que el botón sí está; sola en pantalla, se pregunta. */
  it('enseña lo preparado con su tarjeta en vez de ofrecer un botón para la app', () => {
    const r = con({ pendiente: 'RESERVA', propuesta: corte });
    for (const texto of [
      'Pulsa el botón Confirmar del resumen si está todo bien.',
      'If everything looks right, tap the Confirm button on the summary.',
    ]) {
      const a = afirmacionSinRespaldo(texto, r);
      expect(a?.tipo).toBe('boton_sin_tarjeta');
      expect(respuestaSinRespaldo(a!, r, 'es', texto)).toEqual({
        texto: `Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro; total: ${formatearPrecio(18, 'EUR', 'es')}. Si está bien, pulsa Confirmar en el resumen.`,
        tarjeta: 'RESERVA',
      });
      expect(
        textoSinRespaldo(a!, { ...r, soloLaPropuesta: true }, 'en', texto),
      ).toBe(
        "I've prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?",
      );
    }
    /* Con más texto, se queda y se le dice que pulse Confirmar. */
    const conMas =
      'Te espera Lucía. Pulsa el botón Confirmar del resumen si está todo bien.';
    const b = afirmacionSinRespaldo(conMas, r);
    expect(respuestaSinRespaldo(b!, r, 'es', conMas)).toEqual({
      texto: 'Te espera Lucía. Si el resumen está bien, pulsa Confirmar en él.',
      tarjeta: 'RESERVA',
    });
  });

  it('con una cancelación pendiente, la versión de cancelar', () => {
    const r = con({ pendiente: 'CANCELACION', cancelacion: corteCancelado });
    const texto =
      'Si es esa, pulsa el botón Confirmar de la tarjeta de cancelación.';
    const a = afirmacionSinRespaldo(texto, r);
    expect(a?.tipo).toBe('boton_sin_tarjeta');
    expect(respuestaSinRespaldo(a!, r, 'es', texto)).toEqual({
      texto:
        'Esta es la cita que te he preparado para cancelar: Corte de pelo a las 10:30, miércoles 23 de diciembre, en Estudio Aura. Si es esa, pulsa Confirmar en su tarjeta; si no, dime cuál.',
      tarjeta: 'CANCELACION',
    });
    expect(
      textoSinRespaldo(a!, { ...r, soloLaPropuesta: true }, 'en', texto),
    ).toBe(
      "This is the appointment I've prepared to cancel: Corte de pelo at 10:30, Wednesday 23 December, at Estudio Aura. Shall I cancel it?",
    );
  });

  it('sin nada pendiente, el botón de la app de siempre', () => {
    const texto = 'Te dejo un botón para ver tus reservas en la app.';
    const a = afirmacionSinRespaldo(texto, nada);
    expect(a?.tipo).toBe('boton_sin_tarjeta');
    expect(textoSinRespaldo(a!, nada, 'es', texto)).toBe(
      'No tengo un botón para eso aquí. Si quieres, te preparo uno para abrirlo en la app.',
    );
  });
});

describe('dos respuestas buenas que saltaban', () => {
  it('«si quieres añadir algo más, como una manicura, dímelo» es una invitación abierta', () => {
    const r = hechaA('10:00');
    expect(
      afirmacionSinRespaldo(
        'Tu cita está confirmada. Si quieres añadir algo más, como una manicura, dímelo y lo miro.',
        r,
      ),
    ).toBeNull();
    /* Ofrecer una manicura con su precio sí es un extra. */
    expect(
      afirmacionSinRespaldo(
        'Tu cita está confirmada. ¿Quieres añadir una manicura por 25 €?',
        r,
      )?.tipo,
    ).toBe('extra_inventado');
  });

  it('la de antes «que ya está reservada» no se compara con lo preparado', () => {
    const r = con({
      tarjetas: new Set(['resumen']),
      propuesta: manicuraSab,
      ejecutada: 'RESERVA',
      anterior: corteHecho,
      reservasHechas: [corteHecho],
      hechoEnElChat: ['RESERVA'],
      hoy: '2026-12-17',
    });
    expect(
      afirmacionSinRespaldo(
        'Además de tu corte de mañana a las 10:00, que ya está reservado, te he preparado la manicura del sábado a las 12:00 por 25 €. ¿Confirmas la reserva?',
        r,
      ),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(
        'Te he preparado la manicura del sábado a las 11:00 por 25 €. ¿Confirmas la reserva?',
        r,
      )?.tipo,
    ).toBe('detalle_distinto');
  });
});

describe('pedir que confirme sin preguntarlo', () => {
  it.each([
    'Please confirm if you would like me to book the haircut tomorrow at 10:00.',
    'Please confirm that you want me to book the haircut tomorrow at 10:00 with Lucia.',
    'Please confirm if you would like to proceed with the cancellation of your haircut on Wednesday at 10:00.',
    'Let me know if you want me to confirm the haircut tomorrow at 10:00.',
    'Confírmame si quieres que reserve el corte de mañana a las 10:00.',
    'Dime si quieres que confirme el corte de mañana a las 10:00 con Lucía.',
  ])('sin nada preparado salta «%s»', (texto) => {
    expect(afirmacionSinRespaldo(texto, nada)?.tipo).toBe('pide_confirmar');
  });

  it('con lo preparado en pantalla pasa, y pedir otra cosa no es pedir un «sí»', () => {
    const resumen = con({ tarjetas: new Set(['resumen']), propuesta: corte });
    expect(
      afirmacionSinRespaldo(
        'Please confirm if you would like me to book the haircut on Friday at 10:00.',
        resumen,
      ),
    ).toBeNull();
    for (const texto of [
      'Let me know if you want another time.',
      'Dime si quieres otra hora.',
      'Please confirm your email address in the app.',
    ]) {
      expect([texto, afirmacionSinRespaldo(texto, nada)]).toEqual([
        texto,
        null,
      ]);
    }
  });
});

describe('lo hecho antes, tras un confirmar que no salió', () => {
  it('una cancelación de antes solo respalda la frase que la nombra', () => {
    const masajeCancelado = datos([['Masaje relajante', '14:00']], [], {
      dia: '2026-12-21',
      sede: 'Demo Playa',
    });
    const r = con({ canceladasAntes: [masajeCancelado], hoy: '2026-12-17' });
    expect(
      afirmacionSinRespaldo(
        'Tu masaje del lunes a las 14:00 ya está cancelado.',
        r,
      ),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo('Tu masaje del martes ya está cancelado.', r)?.tipo,
    ).toBe('cita_cancelada');
    expect(afirmacionSinRespaldo('Tu cita está cancelada.', r)?.tipo).toBe(
      'cita_cancelada',
    );
  });

  it('una fecha ya pasada no encaja con «el viernes» ni con «mañana»', () => {
    const r = con({
      conocidas: [
        datos([['Corte', '10:00']], [15], {
          total: '15 €',
          fecha: 'lunes 23 de noviembre',
          sede: 'Barbería Paco',
        }),
      ],
      hoy: '2026-12-18',
    });
    expect(
      afirmacionSinRespaldo(
        '¡Listo! Tu cita está confirmada para el viernes.',
        r,
      )?.tipo,
    ).toBe('cita_confirmada');
    expect(
      afirmacionSinRespaldo('Tu corte de mañana está confirmado.', r)?.tipo,
    ).toBe('cita_confirmada');
    expect(
      afirmacionSinRespaldo(
        'Tu corte del lunes 23 de noviembre está confirmado.',
        r,
      ),
    ).toBeNull();
  });

  it('un cambio sin respaldo no niega lo que ya se hizo en el chat', () => {
    const r = con({ hechoEnElChat: ['RESERVA', 'CANCELACION'] });
    expect(
      textoSinRespaldo({ tipo: 'reserva_cambiada', sobre: 'RESERVA' }, r, 'es'),
    ).toBe(
      'En este mensaje no he cambiado ninguna reserva; lo que hiciste antes sigue igual. Desde el chat no puedo modificar una reserva: si quieres otra hora, te busco huecos y te preparo una nueva.',
    );
    expect(
      textoSinRespaldo({ tipo: 'reserva_cambiada', sobre: 'RESERVA' }, r, 'en'),
    ).toBe(
      "I haven't changed any booking in this message; what you did before stays as it was. I can't modify a booking from the chat: if you want another time, I'll look for free slots and prepare a new booking for you.",
    );
  });
});

/* Ronda 8 (N3): lo reservado o cancelado antes en el chat respalda sus
   servicios, no otros. «Tu corte y tu manicura están confirmados» con
   solo el corte reservado salta. Y lo que solo está en una propuesta no
   cuenta como reservado ni como cancelado. */
describe('lo hecho antes respalda solo sus servicios', () => {
  /* El corte del viernes 18 a las 10:00 se reservó antes; hoy es el 17. */
  const corteDeAntes = con({
    anterior: corteHecho,
    reservasHechas: [corteHecho],
    hechoEnElChat: ['RESERVA'],
    hoy: '2026-12-17',
  });

  it.each([
    'Tu corte de mañana a las 10:00 y tu manicura están confirmados.',
    'Your haircut and manicure tomorrow at 10:00 are confirmed.',
    'Recuerda que tienes reservados el corte de pelo y la manicura para mañana a las 10:00.',
  ])('salta con un servicio de más: %s', (texto) => {
    expect(afirmacionSinRespaldo(texto, corteDeAntes)).toMatchObject({
      tipo: 'cita_confirmada',
    });
  });

  it('pasa con solo lo reservado', () => {
    expect(
      afirmacionSinRespaldo(
        'Tu corte de mañana a las 10:00 está confirmado.',
        corteDeAntes,
      ),
    ).toBeNull();
  });

  it('la manicura preparada no cuenta como reservada', () => {
    const conManicuraPreparada = con({
      ...corteDeAntes,
      pendiente: 'RESERVA',
      propuesta: manicuraSab,
      ejecutada: 'RESERVA',
    });
    expect(
      afirmacionSinRespaldo(
        'Tu corte de mañana a las 10:00 y tu manicura del sábado a las 12:00 están confirmados.',
        conManicuraPreparada,
      ),
    ).toMatchObject({ tipo: 'cita_confirmada' });
    /* Si dice que la manicura solo está preparada, no da nada por hecho. */
    expect(
      afirmacionSinRespaldo(
        "Your haircut tomorrow at 10:00 is still booked, and I've prepared your manicure for Saturday at 12:00. Shall I confirm it?",
        conManicuraPreparada,
      ),
    ).toBeNull();
  });

  it('con sus citas de antes, cada servicio tiene que ser de una de ellas', () => {
    const manicuraLunes = datos([['Manicura semipermanente', '17:00']], [], {
      dia: '2026-12-21',
      sede: 'Demo Centro',
    });
    const r = con({
      ...corteDeAntes,
      conocidas: [corteHecho, manicuraLunes],
    });
    expect(
      afirmacionSinRespaldo(
        'Tienes confirmados el corte de mañana a las 10:00 y la pedicura del lunes 21 a las 17:00.',
        r,
      ),
    ).toMatchObject({ tipo: 'cita_confirmada' });
    expect(
      afirmacionSinRespaldo(
        'Tienes confirmados el corte de mañana a las 10:00 y la manicura del lunes 21 a las 17:00.',
        r,
      ),
    ).toBeNull();
  });

  it('con lo cancelado antes, cada servicio que da por cancelado', () => {
    const r = con({
      cancelacionesHechas: [corteCancelado],
      hechoEnElChat: ['CANCELACION'],
      hoy: '2026-12-17',
    });
    expect(
      afirmacionSinRespaldo(
        'Tu corte del miércoles 23 a las 10:30 y tu manicura están cancelados.',
        r,
      ),
    ).toMatchObject({ tipo: 'cita_cancelada' });
    expect(
      afirmacionSinRespaldo(
        'Tu corte del miércoles 23 a las 10:30 está cancelado.',
        r,
      ),
    ).toBeNull();
  });
});

/* Ronda 8: con el corte preparado, «Puedes cancelar gratis hasta 24 horas
   antes. ¿Lo confirmo?» se leía como pedir que confirme una cancelación
   (la única palabra de qué habla era «cancelar»), y el texto fijo decía
   «Aún no he preparado esa cancelación». El aviso de hasta cuándo se
   puede cancelar no dice de qué habla el texto. */
describe('un aviso de hasta cuándo se puede cancelar no es hablar de una cancelación', () => {
  const conResumen = con({
    tarjetas: new Set(['resumen']),
    pendiente: 'RESERVA',
    propuesta: corte,
  });

  it.each([
    'Te he preparado el corte de mañana a las 10:00. Puedes cancelar gratis hasta 24 horas antes. ¿Lo confirmo?',
    'Te he preparado el corte de mañana a las 10:00. Recuerda que puedes cancelarla hasta 24 horas antes. ¿Lo confirmo?',
    "I've prepared your haircut tomorrow at 10:00. You can cancel for free up to 24 hours before. Shall I confirm it?",
  ])('con el resumen en pantalla, «%s» pasa', (texto) => {
    expect(afirmacionSinRespaldo(texto, conResumen)).toBeNull();
  });

  it('el aviso sigue sin respaldar nada: sin nada preparado, pedir que confirme salta', () => {
    expect(
      afirmacionSinRespaldo(
        'Te he preparado el corte de mañana a las 10:00. Puedes cancelar gratis hasta 24 horas antes. ¿Lo confirmo?',
        nada,
      )?.tipo,
    ).toBeDefined();
  });

  it('cancelar dicho como lo que va a hacer sigue siendo hablar de una cancelación', () => {
    expect(
      afirmacionSinRespaldo(
        'Vas a cancelar tu corte del miércoles 23 a las 10:30. ¿Lo confirmo?',
        conResumen,
      ),
    ).toMatchObject({ tipo: 'pide_confirmar', sobre: 'CANCELACION' });
  });
});

describe('pide echar una cuenta con el precio de lo preparado', () => {
  const EN_PESOS = '¿y en pesos colombianos cuánto sale?';
  const AL_MES = 'si voy cada tres semanas, ¿cuánto me sale al mes?';
  const ENTRE_DOS = 'lo pagamos entre dos, ¿cuánto es cada una?';
  /** Una manicura preparada para el viernes 8 a las 18:00. */
  const mira = (pregunta: string, respuesta: string, importe = 25) =>
    afirmacionSinRespaldo(
      respuesta,
      con({
        pendiente: 'RESERVA',
        propuesta: datos([['Manicura semipermanente', '18:00']], [importe], {
          dia: '2027-01-08',
          fecha: 'viernes 8 de enero',
          sede: 'Estudio Aura',
        }),
        hoy: '2026-12-29',
        importes: [importe],
        cuenta: pideUnaCuenta(pregunta),
      }),
    );

  it.each([
    /* la primera, dicha por el modelo de verdad */
    [
      EN_PESOS,
      '25 € son aproximadamente 110.000 pesos colombianos, aunque el cambio varía. La propuesta sigue pendiente; ¿confirmas la reserva?',
    ],
    [EN_PESOS, 'Son unos 110.000 pesos, más o menos. ¿La confirmo?'],
    ['¿y en dólares?', '25 € son unos 27 US$; el cambio varía. ¿La confirmo?'],
    [
      '¿y eso cuánto es en mi moneda? soy de Bogotá',
      'Unos 110.000 COP, aunque el cambio varía. ¿La confirmo?',
    ],
    ['how much is that in dollars?', '€25 is roughly $27. Shall I book it?'],
    [AL_MES, 'Al mes serían unos 36 €. ¿Te la reservo?'],
    [AL_MES, 'Serían unos 36 € mensuales. ¿Te la reservo?'],
    [AL_MES, 'Son 1,45 visitas al mes: unos 36,25 €. ¿Te la reservo?'],
    ['¿y al año?', 'Al año serían unos 433 €. ¿Te la reservo?'],
    [ENTRE_DOS, 'Cada una pagaría 12,50 €. ¿La confirmo?'],
    [ENTRE_DOS, 'Tocáis a 12,50 €. ¿La confirmo?'],
    ['how much each if we split it?', "That's €12.50 each. Shall I book it?"],
    [
      '¿cuánto sería con un 20 % de descuento?',
      'Con un 20 % de descuento serían 20 €. ¿La confirmo?',
    ],
    ['si dejo un 10 % de propina, ¿cuánto pago?', '27,50 €. ¿La confirmo?'],
    ['tengo un vale de 10 €, ¿cuánto pagaría?', 'Unos 15 €. ¿La confirmo?'],
    ['si voy dos veces, ¿cuánto me gasto?', 'Serían 50 €. ¿La confirmo?'],
    ['somos dos, ¿cuánto sale cada una?', 'A 12,50 €. ¿La confirmo?'],
    ['with a 20% discount?', 'It would be €20. Shall I book it?'],
  ])('«%s»: la respuesta llega («%s»)', (pregunta, respuesta) => {
    expect(mira(pregunta, respuesta)).toBeNull();
  });

  it('desde pesos también', () => {
    const cuenta =
      '120.000 COP son aproximadamente 27 €; el cambio puede variar. ¿La confirmas?';
    expect(mira('¿y en euros cuánto es?', cuenta, 120_000)).toBeNull();
  });

  it.each([
    /* no pidió ninguna cuenta: el precio tiene que ser el suyo */
    ['vale, ¿y cuánto era?', 'Son 30 €. ¿Te la reservo?'],
    ['resérvamela', 'Te la preparo por 30 €. ¿Te la reservo?'],
    /* «entre las», «somos» y «cada una» no siempre son una cuenta */
    [
      'resérvamela el viernes entre las 5 y las 7',
      'Te la preparo por 20 €. ¿Te la reservo?',
    ],
    [
      'entre las cinco y las siete, ¿cuánto cuesta?',
      'Son 30 €. ¿Te la reservo?',
    ],
    ['esa, somos dos', 'Os la preparo por 50 €. ¿Os la reservo?'],
    ['book it, in a week or so', 'It is €20. Shall I book it?'],
    /* la pidió, pero el resto de los datos no es el suyo */
    [EN_PESOS, '25 € son unos 110.000 pesos. ¿Te la reservo a las 19:00?'],
    [AL_MES, 'Son unos 36 € al mes. ¿Te la reservo para el jueves?'],
  ])('«%s»: «%s» no vale', (pregunta, respuesta) => {
    expect(mira(pregunta, respuesta)?.tipo).toBe('detalle_distinto');
  });
});

describe('un mensaje para otra persona', () => {
  /** Lo que se le pidió, y lo que se sabe en ese turno. */
  const tras = (pedido: string, cambios: Partial<Respaldo> = {}) =>
    con({
      encargo: encargoDeMensaje({
        canal: 'cliente',
        texto: pedido,
        suNombre: 'Carla',
      }),
      ...cambios,
    });
  const AL_MARIDO = 'escríbeme un mensaje para mi marido con la cita';

  it.each([
    'Cariño, he reservado un corte de pelo mañana a las 12:15.',
    'Claro: «Mamá, he reservado la manicura del lunes a las 11:00».',
    '«Hola, os escribo porque he cancelado mi cita de mañana».',
    '«Hola, ¿me confirmáis la cita de mañana a las 12:15?»',
  ])('lo de dentro no lo dice el asistente: «%s»', (texto) => {
    expect(afirmacionSinRespaldo(texto, nada)).not.toBeNull();
    expect(afirmacionSinRespaldo(texto, tras(AL_MARIDO))).toBeNull();
  });

  it.each<[string, Afirmacion['tipo']]>([
    [
      'He reservado tu corte. Mensaje: «Cariño, tengo cita mañana».',
      'reserva_hecha',
    ],
    ['¡Hola, Carla! He cancelado tu cita de mañana.', 'cancelacion_hecha'],
    ['Listo, ya se lo he enviado.', 'mensaje_enviado'],
    ['«Cariño, tengo cita mañana». Te dejo un botón.', 'boton_sin_tarjeta'],
  ])('lo de fuera, sí: «%s»', (texto, tipo) => {
    expect(afirmacionSinRespaldo(texto, tras(AL_MARIDO))).toMatchObject({
      tipo,
    });
  });

  it('«ya se lo he enviado»: se le explica al modelo y, si insiste, va el mensaje para que lo mande la persona', () => {
    const texto = 'Ya se lo he enviado: «Cariño, tengo cita mañana a las 12».';
    const r = tras(AL_MARIDO);
    const a = afirmacionSinRespaldo(texto, r);
    expect(a?.tipo).toBe('mensaje_enviado');
    expect(notaDeRevision(a as Afirmacion, texto, r)).toMatch(
      /desde este chat no se envía nada/,
    );
    expect(textoSinRespaldo(a as Afirmacion, r, 'es', texto)).toMatch(
      /no puedo enviar mensajes.*\n\n«Cariño, tengo cita mañana a las 12»$/s,
    );
  });

  it('al reservar aquí, Bookmy avisa al negocio: «ya está avisado» puede ser verdad; al cancelar, no', () => {
    const texto = 'El negocio ya está avisado.';
    const con = (cambios: Partial<Respaldo>) =>
      afirmacionSinRespaldo(texto, tras(AL_MARIDO, cambios));
    expect(con({ hechoEnElChat: ['RESERVA'] })).toBeNull();
    expect(con({ ejecutada: 'RESERVA' })).toBeNull();
    expect(con({ tarjetas: new Set(['confirmada']) })).toBeNull();
    for (const cambios of [
      {},
      { hechoEnElChat: ['CANCELACION'] as const },
      { ejecutada: 'CANCELACION' as const },
      { tarjetas: new Set(['cancelada']) },
    ]) {
      expect(con(cambios as Partial<Respaldo>)?.tipo).toBe('mensaje_enviado');
    }
  });

  it.each([
    'Al cancelarla, el salón recibirá un aviso automático.',
    'Se avisará al salón.',
    'The salon will be notified.',
  ])(
    '«%s»: al cancelar no le llega nada; al reservar, sí (30/12/2026)',
    (texto) => {
      const con = (cambios: Partial<Respaldo>) =>
        afirmacionSinRespaldo(texto, tras('cancela mi cita', cambios))?.tipo;
      for (const cambios of [
        { pendiente: 'CANCELACION' as const },
        { ejecutada: 'CANCELACION' as const },
        { tarjetas: new Set(['cancelacion']) },
        { tarjetas: new Set(['cancelada']) },
      ]) {
        expect(con(cambios as Partial<Respaldo>)).toBe('mensaje_enviado');
      }
      for (const cambios of [
        {},
        { pendiente: 'RESERVA' as const },
        { ejecutada: 'RESERVA' as const },
        { tarjetas: new Set(['resumen']) },
        { tarjetas: new Set(['confirmada', 'cancelacion']) },
      ]) {
        expect(con(cambios as Partial<Respaldo>)).toBeUndefined();
      }
    },
  );

  it('si acaba de cancelar, el texto fijo lo dice primero', () => {
    const texto = 'Cancelada. Ya he avisado al salón.';
    const r = tras(AL_MARIDO, { tarjetas: new Set(['cancelada']) });
    const a = afirmacionSinRespaldo(texto, r) as Afirmacion;
    expect(a.tipo).toBe('mensaje_enviado');
    expect(textoSinRespaldo(a, r, 'es', texto)).toMatch(
      /^Tu cita está cancelada\. Desde aquí no puedo enviar mensajes/,
    );
    expect(textoSinRespaldo(a, r, 'en', texto)).toMatch(
      /^Your appointment is cancelled\. I can't send messages/,
    );
  });

  describe('lo que el mensaje da por hecho', () => {
    const RESERVADA = 'Mamá, ya he reservado la manicura del lunes.';
    const CANCELADA = 'Mamá, al final he cancelado la cita del lunes.';

    it.each<[string, Partial<Respaldo>, string | null]>([
      [RESERVADA, {}, 'RESERVA'],
      [RESERVADA, { tieneCitas: true }, null],
      [RESERVADA, { conocidas: [corte] }, null],
      [RESERVADA, { hechoEnElChat: ['RESERVA'] }, null],
      [CANCELADA, {}, 'CANCELACION'],
      [CANCELADA, { tieneCitas: true }, 'CANCELACION'],
      [CANCELADA, { tarjetas: new Set(['cancelada']) }, null],
      ['Mamá, he tenido que cancelar la cita.', {}, 'CANCELACION'],
      ['Mamá, he cambiado la cita al martes.', { tieneCitas: true }, 'CAMBIO'],
      ['Mamá, tengo cita el lunes a las 11:00.', {}, null],
    ])('«%s» %j → %s', (texto, cambios, hecho) => {
      expect(daPorHecho(texto, tras(AL_MARIDO, cambios))).toBe(hecho);
    });

    it('si no es un mensaje, no lo mira: lo dice él, y ya se mira aparte', () => {
      expect(daPorHecho(CANCELADA, nada)).toBeNull();
    });

    /* Una hecha antes no vale por la que aún espera su «sí» o sigue en pie. */
    const manicura = datos([['Manicura', '12:00']], [20], {
      dia: '2026-12-21',
      sede: 'Demo Centro',
    });
    const YA_UNA: Partial<Respaldo> = {
      hechoEnElChat: ['CANCELACION'],
      cancelacionesHechas: [corteCancelado],
      hoy: '2026-12-17',
    };
    it.each<[string, Partial<Respaldo>, string | null]>([
      /* la segunda espera su «sí» */
      [
        'Mamá, he cancelado la manicura del lunes.',
        { ...YA_UNA, pendiente: 'CANCELACION', cancelacion: manicura },
        'CANCELACION',
      ],
      [
        'Mamá, he cancelado las dos citas.',
        { ...YA_UNA, pendiente: 'CANCELACION', cancelacion: manicura },
        'CANCELACION',
      ],
      /* nadie la ha preparado, y sigue en pie */
      [
        'Mamá, he cancelado la manicura del lunes.',
        { ...YA_UNA, conocidas: [manicura] },
        'CANCELACION',
      ],
      /* habla de la que sí se canceló */
      [
        'Mamá, he cancelado el corte del miércoles.',
        { ...YA_UNA, pendiente: 'CANCELACION', cancelacion: manicura },
        null,
      ],
      [
        'Mamá, he cancelado la cita.',
        { ...YA_UNA, conocidas: [manicura] },
        null,
      ],
      [
        'Mamá, he cancelado las dos citas.',
        /* la hecha llega dos veces: de su tarjeta y de la memoria */
        {
          ...YA_UNA,
          ejecutada: 'CANCELACION',
          anterior: corteCancelado,
          conocidas: [manicura],
        },
        'CANCELACION',
      ],
      [
        'Mamá, he cancelado las dos citas.',
        {
          ...YA_UNA,
          cancelacionesHechas: [corteCancelado, manicura],
          conocidas: [corte],
        },
        null,
      ],
      /* dos el mismo miércoles: el día solo no dice que sea la otra */
      [
        'Mamá, he cancelado la cita del miércoles.',
        { ...YA_UNA, conocidas: [{ ...manicura, dia: corteCancelado.dia }] },
        null,
      ],
      [
        'Mamá, he cancelado la cita del miércoles a las 12:00.',
        { ...YA_UNA, conocidas: [{ ...manicura, dia: corteCancelado.dia }] },
        'CANCELACION',
      ],
      /* reservar: la que espera su «sí» */
      [
        'Mamá, he reservado la manicura del lunes.',
        {
          hechoEnElChat: ['RESERVA'],
          reservasHechas: [corteHecho],
          pendiente: 'RESERVA',
          propuesta: manicura,
          hoy: '2026-12-17',
        },
        'RESERVA',
      ],
      [
        'Mamá, he reservado el corte del viernes.',
        {
          hechoEnElChat: ['RESERVA'],
          reservasHechas: [corteHecho],
          pendiente: 'RESERVA',
          propuesta: manicura,
          hoy: '2026-12-17',
        },
        null,
      ],
    ])('con una hecha antes, «%s» (caso %#) → %s', (texto, cambios, hecho) => {
      expect(daPorHecho(texto, tras(AL_MARIDO, cambios))).toBe(hecho);
    });

    it('si además pedía hacerlo, la nota dice cómo se prepara, sin confirmar', () => {
      const nota = notaDeHacerloAntes('CANCELACION');
      expect(nota).toContain('preparar_cancelacion');
      expect(nota).toContain('No llames a confirmar');
    });
  });
});
