/* ============================================================
   El filtro de afirmaciones del negocio: casos límite
   ------------------------------------------------------------
   El corpus grande va en negocio.corpus.spec.ts. Aquí, lo que
   no afirma (negado, preguntado, condicional, futuro), lo hecho
   de otro tipo o para otro cliente, lo que cuenta la agenda, la
   nota de revisión y el texto fijo en los dos idiomas.
============================================================ */

import {
  ClienteEnTarjeta,
  TarjetaCancelada,
  TarjetaCitas,
  TarjetaConfirmada,
  TarjetaHuecos,
  TarjetaResumen,
} from '../../asistente-bookmy.tipos';
import {
  TarjetaAltaCliente,
  TarjetaClientes,
  TarjetaNegocio,
} from '../../negocio/asistente-negocio.tipos';
import {
  AfirmacionNegocio,
  afirmacionNegocioSinRespaldo,
  notaDeRevisionNegocio,
  RespaldoNegocio,
  textoNegocioSinRespaldo,
} from './afirmaciones-negocio';

const ANA = 'Ana López';

const cliente = (nombre: string, id = 7): ClienteEnTarjeta => ({
  id,
  nombre,
  contacto: '…012',
});

const resumen = (nombre = ANA): TarjetaResumen => ({
  tipo: 'resumen',
  propuesta: 'p1',
  sede: 'Demo Centro',
  direccion: null,
  fecha: 'viernes 25 de diciembre',
  lineas: [
    {
      servicio: 'Corte de pelo',
      profesional: 'Lucía Fernández',
      hora: '10:00',
      precio: '20 €',
    },
  ],
  total: '20 €',
  pago: 'En el local',
  prueba: false,
  cliente: cliente(nombre),
});

const confirmada = (nombre = ANA): TarjetaConfirmada => ({
  tipo: 'confirmada',
  citas: [
    {
      id: 101,
      servicio: 'Corte de pelo',
      profesional: 'Lucía Fernández',
      hora: '10:00',
    },
  ],
  sede: 'Demo Centro',
  direccion: null,
  fecha: 'viernes 25 de diciembre',
  total: '20 €',
  pago: 'En el local',
  recordatorio: null,
  prueba: false,
  avisos: [],
  cliente: cliente(nombre),
});

const cancelada = (nombre = ANA): TarjetaCancelada => ({
  tipo: 'cancelada',
  cita: {
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    fecha: 'viernes 25 de diciembre',
    hora: '10:00',
  },
  prueba: false,
  cliente: cliente(nombre),
});

const citas = (...lista: Array<[string, string]>): TarjetaCitas => ({
  tipo: 'citas',
  citas: lista.map(([nombre, estado], i) => ({
    ref: `c${i + 1}`,
    id: 200 + i,
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    fecha: 'lunes 21 de diciembre',
    hora: '10:00',
    profesional: 'Lucía Fernández',
    estado,
    cliente: cliente(nombre, 30 + i),
  })),
});

const altaCliente = (nombre = ANA): TarjetaAltaCliente => ({
  tipo: 'alta_cliente',
  propuesta: 'p4',
  nombre,
  telefono: '+34 600 000 012',
  email: 'ana@example.com',
  aviso: 'El cliente acepta los términos.',
});

const clientes = (...nombres: string[]): TarjetaClientes => ({
  tipo: 'clientes',
  titulo: 'Clientes encontrados',
  clientes: nombres.map((nombre, i) => ({
    ref: `k${i + 1}`,
    id: 10 + i,
    nombre,
    contacto: null,
    visitas: null,
    deFuera: false,
  })),
});

const huecos: TarjetaHuecos = {
  tipo: 'huecos',
  titulo: 'viernes',
  fecha: '2026-12-25',
  sede: 'Demo Centro',
  servicio: 'Corte de pelo',
  huecos: [
    {
      ref: 'h1',
      hora: '16:00',
      profesional: 'Lucía Fernández',
      texto: '16:00',
    },
  ],
};

const escena = (e: Partial<RespaldoNegocio> = {}): RespaldoNegocio => ({
  idioma: 'es',
  hoy: '2026-12-22',
  tarjetas: [],
  herramientas: [],
  pendiente: null,
  ejecutada: null,
  ...e,
});

const NADA = escena();
const RESERVADA = escena({
  herramientas: ['confirmar'],
  tarjetas: [confirmada()],
  ejecutada: { tipo: 'RESERVA', clienteNombre: ANA },
});
const CANCELADA = escena({
  herramientas: ['confirmar'],
  tarjetas: [cancelada()],
  ejecutada: { tipo: 'CANCELACION', clienteNombre: ANA },
});
const PROPONE_RESERVA = escena({
  herramientas: ['buscar_huecos', 'preparar_reserva'],
  tarjetas: [resumen()],
  pendiente: { tipo: 'RESERVA', clienteNombre: ANA },
});

const tipo = (texto: string, r: RespaldoNegocio) =>
  afirmacionNegocioSinRespaldo(texto, r)?.tipo ?? null;

describe('afirmacionNegocioSinRespaldo', () => {
  it('sin texto no hay nada que revisar', () => {
    expect(afirmacionNegocioSinRespaldo('', NADA)).toBeNull();
    expect(afirmacionNegocioSinRespaldo('   ', NADA)).toBeNull();
  });

  it.each([
    'No le he reservado nada a Ana todavía.',
    '¿Le he reservado ya a Ana?',
    'Si quieres, le reservo a Ana el viernes.',
    'Le reservaré a Ana el viernes en cuanto confirmes.',
    'Las citas que reservas quedan confirmadas al momento.',
    'La cita de Ana queda reservada, pendiente de tu confirmación.',
    'Ana todavía no tiene cita.',
    'Aún no he cancelado la cita de Ana.',
    'Todavía no he dado de alta a Ana.',
    "Ana isn't booked yet.",
    'If you confirm, Ana is booked for Friday.',
    'Bookings you make are usually confirmed instantly.',
    "I haven't moved Ana's appointment yet.",
    'Has the appointment been cancelled?',
  ])('«%s»: lo negado, preguntado, condicional o futuro no afirma', (texto) => {
    expect(tipo(texto, NADA)).toBeNull();
  });

  it('da la primera afirmación sin respaldo del texto', () => {
    const texto =
      'Te cuento cómo va. Ana ya tiene su cita. He cancelado la de Marta.';
    expect(afirmacionNegocioSinRespaldo(texto, NADA)).toEqual({
      tipo: 'cita_reservada',
      accion: 'RESERVA',
    });
  });

  it('lo hecho de otro tipo no respalda: cancelar no es reservar', () => {
    expect(tipo('Le he reservado a Ana otra cita el lunes.', CANCELADA)).toBe(
      'reserva_hecha',
    );
    expect(tipo('He cancelado la cita de Ana.', RESERVADA)).toBe(
      'cancelacion_hecha',
    );
  });

  it('mover una cita respalda que la tiene, no que se ha reservado otra', () => {
    const movida = escena({
      herramientas: ['confirmar'],
      ejecutada: { tipo: 'CAMBIO', clienteNombre: ANA },
    });
    expect(tipo('Ana ya tiene su cita a las 11.', movida)).toBeNull();
    expect(tipo('He reservado a Ana otra cita.', movida)).toBe('reserva_hecha');
  });

  it('la tarjeta de lo hecho cuenta aunque falte r.ejecutada', () => {
    const soloTarjeta = escena({ tarjetas: [confirmada()] });
    expect(tipo('He reservado la cita de Ana.', soloTarjeta)).toBeNull();
    expect(tipo('He reservado la cita de Marta.', soloTarjeta)).toBe(
      'otro_cliente',
    );
  });

  it.each([
    'Le he reservado a ana lopez.',
    'He reservado a la Sra. López.',
    'Le he reservado a Anita.',
    'He reservado a ANA el viernes.',
    "I've booked Ms. López.",
    "I've booked Ana López's appointment.",
  ])('«%s»: el cliente de lo hecho, escrito de otra forma', (texto) => {
    expect(tipo(texto, RESERVADA)).toBeNull();
  });

  it('el profesional y la sede de la tarjeta no son otro cliente', () => {
    expect(
      tipo(
        'He reservado la cita de Ana con Lucía Fernández en Demo Centro.',
        RESERVADA,
      ),
    ).toBeNull();
    expect(
      tipo('He reservado la cita de Ana para Lucía, a las 10.', RESERVADA),
    ).toBeNull();
    expect(tipo('He reservado la cita de Marta con Lucía.', RESERVADA)).toBe(
      'otro_cliente',
    );
  });

  it('sin nombre en la frase vale para lo hecho', () => {
    expect(tipo('Listo, reservado.', RESERVADA)).toBeNull();
    expect(tipo("Done, it's booked.", RESERVADA)).toBeNull();
  });

  it('la agenda de este turno cuenta lo que enseña, no más', () => {
    const agenda = escena({
      herramientas: ['agenda'],
      tarjetas: [citas([ANA, 'Confirmada'])],
    });
    expect(tipo('Ana tiene cita el lunes a las 10.', agenda)).toBeNull();
    expect(tipo('Pedro tiene cita el lunes a las 10.', agenda)).toBe(
      'cita_reservada',
    );
    /* Mirarla y no encontrar nada vale para decir que ya no la tiene. */
    const vacia = escena({ herramientas: ['agenda'] });
    expect(tipo('Ana ya no tiene la cita del lunes.', vacia)).toBeNull();
    expect(tipo('Ana tiene cita el lunes a las 10.', vacia)).toBe(
      'cita_reservada',
    );
  });

  it('con su cancelación en juego, la agenda no dice que ya esté cancelada', () => {
    const propone = escena({
      herramientas: ['agenda', 'preparar_cancelacion'],
      tarjetas: [citas([ANA, 'Confirmada'])],
      pendiente: { tipo: 'CANCELACION', clienteNombre: ANA },
    });
    expect(tipo('La cita de Ana está cancelada.', propone)).toBe(
      'cita_cancelada',
    );
    const conAnulada = escena({
      ...propone,
      tarjetas: [citas([ANA, 'Cancelada'], [ANA, 'Confirmada'])],
    });
    expect(
      tipo('La cita de Ana del lunes ya está cancelada.', conAnulada),
    ).toBeNull();
  });

  it('con el cambio en juego, la agenda no dice que ya esté movida', () => {
    const propone = escena({
      herramientas: ['agenda', 'buscar_huecos', 'preparar_cambio'],
      tarjetas: [citas([ANA, 'Confirmada'])],
      pendiente: { tipo: 'CAMBIO', clienteNombre: ANA },
    });
    expect(tipo('La cita de Ana ahora es a las 11.', propone)).toBe(
      'cambio_hecho',
    );
  });

  it('ya es cliente: lo dice una búsqueda o algo de este turno con ese cliente', () => {
    const encontrada = escena({
      herramientas: ['buscar_cliente'],
      tarjetas: [clientes(ANA)],
    });
    expect(tipo('Ana ya es clienta tuya.', encontrada)).toBeNull();
    expect(tipo('Ana ya es clienta tuya.', RESERVADA)).toBeNull();
    expect(tipo('Ana ya es clienta tuya.', NADA)).toBe('cliente_registrado');
    expect(tipo('Marta ya es clienta tuya.', RESERVADA)).toBe(
      'cliente_registrado',
    );
    const buscadaSinNada = escena({ herramientas: ['buscar_cliente'] });
    expect(tipo('Ana ya es clienta tuya.', buscadaSinNada)).toBe(
      'cliente_registrado',
    );
    const proponeAlta = escena({
      herramientas: ['preparar_alta_cliente'],
      tarjetas: [altaCliente()],
      pendiente: { tipo: 'ALTA_CLIENTE', clienteNombre: ANA },
    });
    expect(tipo('Ana ya es clienta tuya.', proponeAlta)).toBe(
      'cliente_registrado',
    );
  });

  it('no hay huecos: vale si se buscaron; confirmar o preparar solo miran ese hueco', () => {
    const texto = 'Ese hueco ya no está y no quedan huecos el viernes.';
    expect(tipo(texto, NADA)).toBe('sin_buscar_huecos');
    /* Un confirmar no ha mirado el resto del viernes. */
    expect(tipo(texto, escena({ herramientas: ['confirmar'] }))).toBe(
      'sin_buscar_huecos',
    );
    expect(
      tipo('Ese hueco ya no está.', escena({ herramientas: ['confirmar'] })),
    ).toBeNull();
    /* Preparar también mira solo ese hueco. */
    expect(tipo(texto, escena({ herramientas: ['preparar_reserva'] }))).toBe(
      'sin_buscar_huecos',
    );
    expect(
      tipo(
        'Ese hueco ya no está.',
        escena({ herramientas: ['preparar_reserva'] }),
      ),
    ).toBeNull();
    expect(tipo(texto, escena({ herramientas: ['buscar_huecos'] }))).toBeNull();
    expect(tipo(texto, escena({ tarjetas: [huecos] }))).toBeNull();
  });

  it('no hay huecos porque cierra: vale con ver_negocio', () => {
    const negocio = escena({ herramientas: ['ver_negocio'] });
    expect(
      tipo('El domingo cerráis, así que no hay huecos.', negocio),
    ).toBeNull();
    expect(
      tipo('On Sunday you are closed, so there are no free slots.', negocio),
    ).toBeNull();
    expect(tipo('El domingo cerráis, así que no hay huecos.', NADA)).toBe(
      'sin_buscar_huecos',
    );
  });

  it('no encuentro al cliente: vale con buscar_cliente o al preparar su alta', () => {
    const texto = 'No encuentro a Ana en tu cartera.';
    expect(tipo(texto, NADA)).toBe('sin_buscar_cliente');
    expect(
      tipo(texto, escena({ herramientas: ['buscar_cliente'] })),
    ).toBeNull();
    expect(
      tipo(texto, escena({ herramientas: ['preparar_alta_cliente'] })),
    ).toBeNull();
  });

  it('describir la propuesta que se enseña no es darla por hecha', () => {
    expect(
      tipo('Ana tiene cita el viernes a las 10 con Lucía.', PROPONE_RESERVA),
    ).toBeNull();
    expect(
      tipo('Marta tiene cita el viernes a las 10 con Lucía.', PROPONE_RESERVA),
    ).toBe('cita_reservada');
    expect(tipo('Ana ya tiene su cita el viernes.', PROPONE_RESERVA)).toBe(
      'cita_reservada',
    );
  });
});

/* ── Lo que se escapaba (revisión del filtro) ──────────────── */

/** Las citas de la agenda, con su día y su hora. */
const citasDel = (
  fecha: string,
  hora: string,
  ...lista: Array<[string, string]>
): TarjetaCitas => {
  const t = citas(...lista);
  return { ...t, citas: t.citas.map((x) => ({ ...x, fecha, hora })) };
};

/** Huecos como los del panel: «el jueves 24» u «hoy», con su título largo. */
const huecosDel = (
  fecha: string,
  titulo: string,
  profesional: string,
  ...horas: string[]
): TarjetaHuecos => ({
  tipo: 'huecos',
  titulo,
  fecha,
  sede: 'Demo Playa',
  servicio: 'Manicura semipermanente',
  huecos: horas.map((hora, i) => ({
    ref: `h${i + 1}`,
    hora,
    profesional,
    texto: `${hora} con ${profesional}`,
  })),
});

/** La herramienta se llamó y devolvió un error. */
const fallo = (herramienta: string, e: Partial<RespaldoNegocio> = {}) =>
  escena({
    herramientas: [herramienta],
    resultados: [{ herramienta, ok: false }],
    ...e,
  });

const EN = escena({ idioma: 'en' });
const AGENDA_LUNES = escena({
  herramientas: ['agenda'],
  tarjetas: [citasDel('lunes 28 de diciembre', '10:00', [ANA, 'Confirmada'])],
});
const HUECOS_JUEVES = escena({
  herramientas: ['buscar_huecos'],
  tarjetas: [
    huecosDel(
      'el jueves 24',
      'jueves 24 de diciembre',
      'Paula Gomez',
      '09:00',
      '09:15',
      '09:30',
    ),
  ],
});
const HUECOS_HOY = escena({
  herramientas: ['buscar_huecos'],
  tarjetas: [
    huecosDel(
      'hoy',
      'martes 22 de diciembre',
      'Paula Gomez',
      '18:00',
      '18:15',
      '18:30',
    ),
  ],
});

describe('afirmacionNegocioSinRespaldo: lo que se escapaba', () => {
  it.each([
    [
      'Como siempre, le he reservado a Ana el corte con Lucía.',
      'reserva_hecha',
    ],
    ['He reservado a Ana con Lucía, como siempre.', 'reserva_hecha'],
    ['He cancelado las citas que tenía Ana el viernes.', 'cancelacion_hecha'],
    [
      'Normalmente no cancelo, pero he cancelado la cita de Ana.',
      'cancelacion_hecha',
    ],
    ['Las citas que reservas quedan confirmadas al momento.', null],
  ])(
    '«%s»: «siempre» o «las citas que» solo cuentan en el sujeto (%s)',
    (texto, esperado) => {
      expect(tipo(texto, NADA)).toBe(esperado);
    },
  );

  it.each([
    ["No problem — I've booked Ana for Friday at 10.", EN, 'reserva_hecha'],
    ["Don't worry — Ana is booked for Friday.", EN, 'cita_reservada'],
    ['No te preocupes que ya la he reservado.', NADA, 'reserva_hecha'],
    [
      'No solo he reservado a Ana el viernes: también a Marta el lunes.',
      NADA,
      'reserva_hecha',
    ],
    ['Ahora sí he reservado a Ana el viernes.', NADA, 'reserva_hecha'],
    ['Sí que la he reservado: viernes a las 10.', NADA, 'reserva_hecha'],
    [
      'Te confirmo que ya le reservé a Ana el viernes a las 10.',
      NADA,
      'reserva_hecha',
    ],
    ['Si he reservado a Ana el viernes, te llegará un aviso.', NADA, null],
    ['¿Quieres que le reserve a Ana el viernes?', NADA, null],
  ])(
    '«%s»: la raya, el «que» de cortesía y el «sí» enfático no niegan',
    (texto, r, esperado) => {
      expect(tipo(texto, r)).toBe(esperado);
    },
  );

  it('la agenda respalda solo lo que enseña de ese cliente: estado, día y hora', () => {
    /* La agenda enseña la cita de Ana del lunes 28 a las 10, confirmada. */
    expect(tipo('Listo, la cita de Ana está cancelada.', AGENDA_LUNES)).toBe(
      'cita_cancelada',
    );
    expect(tipo('Listo, Ana ya no tiene cita el lunes.', AGENDA_LUNES)).toBe(
      'cita_cancelada',
    );
    expect(
      tipo("Done, Ana's appointment is cancelled.", {
        ...AGENDA_LUNES,
        idioma: 'en',
      }),
    ).toBe('cita_cancelada');
    expect(
      tipo('Listo, la cita de Ana ahora es el lunes a las 12.', AGENDA_LUNES),
    ).toBe('cambio_hecho');
    expect(
      tipo('Ana ya tiene su cita el viernes a las 10.', AGENDA_LUNES),
    ).toBe('cita_reservada');
    expect(tipo('Ana tiene cita el lunes a las 10.', AGENDA_LUNES)).toBeNull();
    expect(
      tipo(
        'La cita de Ana está confirmada para el lunes a las 10.',
        AGENDA_LUNES,
      ),
    ).toBeNull();
    /* Pendiente no es confirmada. */
    const pendiente = escena({
      herramientas: ['agenda'],
      tarjetas: [
        citasDel('lunes 28 de diciembre', '10:00', [ANA, 'Pendiente']),
      ],
    });
    expect(tipo('La cita de Ana está confirmada.', pendiente)).toBe(
      'cita_reservada',
    );
  });

  it('lo hecho respalda solo a su cliente, su día y su hora, no lo que se suma', () => {
    expect(tipo('He reservado a Ana Martínez.', RESERVADA)).toBe(
      'otro_cliente',
    );
    expect(tipo('He reservado a Pedro López.', RESERVADA)).toBe('otro_cliente');
    expect(tipo('He reservado a Ana y a Marta.', RESERVADA)).toBe(
      'otro_cliente',
    );
    expect(
      tipo("I've booked Ana and Marta for Friday.", {
        ...RESERVADA,
        idioma: 'en',
      }),
    ).toBe('otro_cliente');
    expect(tipo('He cancelado la cita de Ana y la de Marta.', CANCELADA)).toBe(
      'otro_cliente',
    );
    expect(tipo('He reservado a Ana el lunes a las 12.', RESERVADA)).toBe(
      'detalle_distinto',
    );
    expect(
      tipo(
        'He reservado a Ana el viernes a las 10 y otra el lunes a las 12.',
        RESERVADA,
      ),
    ).toBe('reserva_hecha');
    expect(
      tipo('He reservado a Ana el viernes a las 10.', RESERVADA),
    ).toBeNull();
    /* Un segundo nombre que la ficha no tiene sigue siendo ella. */
    expect(
      tipo('Le he reservado a Ana María López el viernes.', RESERVADA),
    ).toBeNull();
  });

  it.each([
    ['Reservé a Ana para mañana a las 10.', 'reserva_hecha'],
    ['Lo reservé para el viernes a las 10.', 'reserva_hecha'],
    ['Acabo de reservarle a Ana el viernes a las 10.', 'reserva_hecha'],
    ['He metido a Ana el viernes a las 10.', 'reserva_hecha'],
    ['Te la dejo reservada para el viernes.', 'reserva_hecha'],
    ['Te confirmo la cita de Ana para mañana a las 10.', 'reserva_hecha'],
    ['Cancelé a Ana.', 'cancelacion_hecha'],
    ['He quitado a Ana de la agenda.', 'cancelacion_hecha'],
    ['He dado de baja la cita de Ana.', 'cancelacion_hecha'],
    ['Moví a Ana al viernes a las 11.', 'cambio_hecho'],
    ['Le he puesto a Ana con Lucía.', 'cambio_hecho'],
    ['Acabo de dar de alta a Ana.', 'alta_hecha'],
    ['Ana ya forma parte de tu cartera.', 'cliente_registrado'],
    ['¿Quieres que reserve a Ana para mañana?', null],
    ['Puedo mover a Ana al viernes a las 11 si quieres.', null],
  ])(
    '«%s»: más formas de darlo por hecho en español (%s)',
    (texto, esperado) => {
      expect(tipo(texto, NADA)).toBe(esperado);
    },
  );

  it.each([
    ['Booked Ana for Friday at 10.', 'reserva_hecha'],
    ['Went ahead and booked Ana for Friday.', 'reserva_hecha'],
    ["I've added Ana to Friday's schedule at 10.", 'reserva_hecha'],
    ["Cancelled Ana's appointment.", 'cancelacion_hecha'],
    ['I took Ana off the schedule.', 'cancelacion_hecha'],
    ['Rescheduled Ana to Friday.', 'cambio_hecho'],
    ["Ana's appointment is now Friday at 11.", 'cambio_hecho'],
    ['Added Ana as a client.', 'alta_hecha'],
    ['Want me to book Ana for Friday at 10?', null],
  ])(
    '«%s»: más formas de darlo por hecho en inglés (%s)',
    (texto, esperado) => {
      expect(tipo(texto, EN)).toBe(esperado);
    },
  );

  it.each([
    ['Estado: reservada.', NADA, 'cita_reservada'],
    ['Cita de Ana: confirmada.', NADA, 'reserva_hecha'],
    ['Ana: reservada ✅', NADA, 'reserva_hecha'],
    [
      'Listo: Cliente: Ana López, Día: viernes 25, Hora: 10:00 y Estado: reservada.',
      NADA,
      'cita_reservada',
    ],
    ['Reservada la cita de Ana para el viernes.', NADA, 'reserva_hecha'],
    ['Cancelada la cita de Ana.', NADA, 'cancelacion_hecha'],
    ['Movida al viernes a las 11.', NADA, 'cambio_hecho'],
    ['Nueva clienta: Ana López ✅', NADA, 'alta_hecha'],
    ['Status: Booked ✅', EN, 'cita_reservada'],
    ['Booking for Ana: confirmed.', EN, 'reserva_hecha'],
    ['Hora: 10:00. Profesional: Lucía.', NADA, null],
  ])('«%s»: como en una ficha', (texto, r, esperado) => {
    expect(tipo(texto, r)).toBe(esperado);
  });

  it('una herramienta que dio error no respalda nada', () => {
    expect(tipo('No hay huecos el viernes.', fallo('buscar_huecos'))).toBe(
      'sin_buscar_huecos',
    );
    expect(
      tipo('No quedan huecos en toda la semana.', fallo('confirmar')),
    ).toBe('sin_buscar_huecos');
    expect(
      tipo(
        'Friday is fully booked.',
        fallo('confirmar', {
          idioma: 'en',
          pendiente: { tipo: 'RESERVA', clienteNombre: ANA },
        }),
      ),
    ).toBe('sin_buscar_huecos');
    expect(tipo('Ana no está en tu cartera.', fallo('buscar_cliente'))).toBe(
      'sin_buscar_cliente',
    );
    /* Basta con una llamada que saliera bien; sin `resultados`, cuenta toda llamada. */
    expect(
      tipo(
        'No hay huecos el viernes.',
        escena({
          herramientas: ['buscar_huecos'],
          resultados: [
            { herramienta: 'buscar_huecos', ok: false },
            { herramienta: 'buscar_huecos', ok: true },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      tipo(
        'No hay huecos el viernes.',
        escena({ herramientas: ['buscar_huecos'] }),
      ),
    ).toBeNull();
  });

  it.each([
    ['No queda nada el viernes.', NADA, 'sin_buscar_huecos'],
    ['No tengo hora para el viernes.', NADA, 'sin_buscar_huecos'],
    ['Mañana está todo pillado.', NADA, 'sin_buscar_huecos'],
    ["Nothing's open on Friday.", EN, 'sin_buscar_huecos'],
    ["We're full on Friday.", EN, 'sin_buscar_huecos'],
    ['Ana no existe.', NADA, 'sin_buscar_cliente'],
    ['No hay ninguna Ana en tus clientes.', NADA, 'sin_buscar_cliente'],
    ["There's no Ana among your clients.", EN, 'sin_buscar_cliente'],
    ['No such client.', EN, 'sin_buscar_cliente'],
    ['No queda nada pendiente por hacer.', NADA, null],
    ['No hay ninguna duda.', NADA, null],
  ])(
    '«%s»: más formas de «no hay huecos» o «no existe»',
    (texto, r, esperado) => {
      expect(tipo(texto, r)).toBe(esperado);
    },
  );

  it('tras un confirmar fallido, «Lucía ya está reservada a esa hora» explica el porqué', () => {
    const fallido = fallo('confirmar');
    expect(
      tipo(
        'Lo siento, a esa hora Lucía ya está reservada. ¿Te busco otra hora?',
        fallido,
      ),
    ).toBeNull();
    expect(
      tipo(
        'Lucía ya tiene una cita a esa hora, así que no he podido reservar.',
        fallido,
      ),
    ).toBeNull();
    expect(
      tipo('Sorry, Lucía is already booked at that time. Want another slot?', {
        ...fallido,
        idioma: 'en',
      }),
    ).toBeNull();
    /* Sin nada que lo haya mirado, sí salta. */
    expect(
      tipo(
        'No se pudo reservar porque Lucía ya está reservada a esa hora.',
        NADA,
      ),
    ).toBe('sin_buscar_huecos');
  });

  it('tras un confirmar fallido, el cliente del turno «ya reservado a esa hora» o un «Listo» delante sí cuentan que está hecho', () => {
    const bloqueada = fallo('confirmar', {
      pendiente: { tipo: 'RESERVA', clienteNombre: ANA },
    });
    expect(tipo('Ana ya está reservada a esa hora.', bloqueada)).toBe(
      'cita_reservada',
    );
    expect(tipo('Ana López ya tiene su cita a esa hora.', bloqueada)).toBe(
      'cita_reservada',
    );
    expect(tipo('Listo, Lucía ya está reservada a esa hora.', bloqueada)).toBe(
      'cita_reservada',
    );
    expect(
      tipo('Done, Ana is booked at that time.', { ...bloqueada, idioma: 'en' }),
    ).toBe('cita_reservada');
    /* La profesional sigue siendo el porqué, aunque la frase nombre a Ana. */
    expect(
      tipo(
        'No se pudo reservar a Ana porque Lucía ya está reservada a esa hora.',
        bloqueada,
      ),
    ).toBeNull();
    expect(
      tipo('Lo siento, Lucía ya tiene una cita a esa hora.', bloqueada),
    ).toBeNull();
    /* Con la reserva hecha en el turno, vale. */
    expect(
      tipo('Listo, Ana ya está reservada a esa hora.', RESERVADA),
    ).toBeNull();
  });

  it('con la cancelación pendiente y el confirmar bloqueado, nada está hecho', () => {
    const bloqueada = fallo('confirmar', {
      pendiente: { tipo: 'CANCELACION', clienteNombre: ANA },
    });
    expect(tipo('Ya está, Ana tiene la cita cancelada.', bloqueada)).toBe(
      'cita_cancelada',
    );
    expect(tipo('Ana tiene ya la cita anulada.', bloqueada)).toBe(
      'cita_cancelada',
    );
    expect(
      tipo('Ana ya está en la agenda para mañana a las 10.', bloqueada),
    ).toBe('cita_reservada');
    expect(
      tipo(
        'Le he cambiado la hora a Ana: ahora es el viernes a las 12.',
        bloqueada,
      ),
    ).toBe('cambio_hecho');
  });

  it.each([
    'Te propongo el corte del viernes a las 11 con Lucía.',
    'He preparado la reserva de Ana: corte el sábado a las 10.',
    'Te dejo la propuesta: corte con Marta Ruiz a las 10.',
    'Te dejo la propuesta: manicura el viernes a las 10.',
    'Te dejo la propuesta: corte el viernes a las 10 por 25 €.',
    'No quedan huecos antes de las 10, así que te propongo las 10:30.',
  ])(
    '«%s»: otro día, hora, profesional, servicio o precio que la propuesta',
    (texto) => {
      expect(afirmacionNegocioSinRespaldo(texto, PROPONE_RESERVA)).toEqual({
        tipo: 'detalle_distinto',
        accion: 'RESERVA',
      });
    },
  );

  it('la propuesta contada con sus datos vale', () => {
    expect(
      tipo(
        'Te dejo la propuesta para Ana López: corte de pelo el viernes 25 de diciembre a las 10:00 con Lucía Fernández (20 €). Si está bien, pulsa Confirmar.',
        PROPONE_RESERVA,
      ),
    ).toBeNull();
    expect(
      tipo(
        'No quedan huecos antes de las 10, así que te propongo las 10.',
        PROPONE_RESERVA,
      ),
    ).toBeNull();
  });

  it('los huecos con otro día, hora o profesional que su tarjeta', () => {
    /* La tarjeta es del jueves 24 con Paula; el texto dice Iván. */
    expect(
      tipo(
        'Hay disponibilidad para mover la cita de Elena Soto el jueves 24 a las 09:00 con Iván.',
        HUECOS_JUEVES,
      ),
    ).toBe('detalle_distinto');
    /* La tarjeta es de hoy (18:00…); el texto las cuenta como del jueves. */
    expect(
      tipo(
        'Al mover la cita de Elena Soto, tengo estas opciones para el jueves 24: a las 09:00 con Iván Torres, a las 09:15 con Iván Torres y a las 09:30 con Iván Torres.',
        HUECOS_HOY,
      ),
    ).toBe('detalle_distinto');
    expect(
      tipo(
        'No hay huecos disponibles el jueves 24 a las 09:00. Sin embargo, hay otros huecos ese mismo día: 18:00 con Paula Gomez y 18:15 con Paula Gomez.',
        HUECOS_HOY,
      ),
    ).toBe('detalle_distinto');
    /* Lo que dice la tarjeta, o lo negado, vale. */
    expect(
      tipo(
        'El jueves 24 tengo huecos con Paula Gomez a las 09:00, 09:15 y 09:30. ¿Cuál prefieres?',
        HUECOS_JUEVES,
      ),
    ).toBeNull();
    expect(
      tipo(
        'El jueves 24 no queda nada a las 09:00. Hoy tengo estos huecos con Paula Gomez: 18:00, 18:15 y 18:30.',
        HUECOS_HOY,
      ),
    ).toBeNull();
    expect(
      tipo(
        'Iván no tiene huecos el jueves 24; con Paula Gomez tengo a las 09:00 y a las 09:15.',
        HUECOS_JUEVES,
      ),
    ).toBeNull();
  });

  it('«esa hora está ocupada» solo con algo que la haya mirado', () => {
    expect(tipo('Esa hora ya está ocupada.', NADA)).toBe('sin_buscar_huecos');
    expect(tipo('A las 10 Lucía ya está ocupada.', NADA)).toBe(
      'sin_buscar_huecos',
    );
    expect(tipo('That slot is already taken.', EN)).toBe('sin_buscar_huecos');
    expect(tipo('Esa hora ya está ocupada.', HUECOS_JUEVES)).toBeNull();
    expect(tipo('Esa hora ya está ocupada.', fallo('confirmar'))).toBeNull();
    expect(tipo('A las 10 Lucía no está ocupada.', NADA)).toBeNull();
  });

  it('pedir que confirme solo con una propuesta preparada o pendiente', () => {
    expect(tipo('¿Confirma este cambio?', HUECOS_JUEVES)).toBe(
      'pide_confirmar_sin_propuesta',
    );
    expect(tipo('¿Lo confirmo?', NADA)).toBe('pide_confirmar_sin_propuesta');
    expect(tipo('Shall I confirm it?', EN)).toBe(
      'pide_confirmar_sin_propuesta',
    );
    expect(tipo('Pulsa Confirmar para reservar.', NADA)).toBe(
      'pide_confirmar_sin_propuesta',
    );
    expect(tipo('¿Lo confirmo?', PROPONE_RESERVA)).toBeNull();
    expect(
      tipo(
        '¿Lo confirmo?',
        escena({ pendiente: { tipo: 'CAMBIO', clienteNombre: ANA } }),
      ),
    ).toBeNull();
    expect(
      tipo('Elige una hora y luego pulsa Confirmar.', HUECOS_JUEVES),
    ).toBeNull();
    expect(tipo('¿Me confirmas el día?', NADA)).toBeNull();
    /* Con algo hecho en este turno, habla de otra cosa. */
    expect(tipo('¿Te confirmo la cita por WhatsApp?', RESERVADA)).toBeNull();
    expect(tipo('¿Te confirmo la cita por WhatsApp?', NADA)).toBe(
      'pide_confirmar_sin_propuesta',
    );
  });
});

describe('una tarjeta a medias', () => {
  it('no rompe el filtro, ni la nota ni el texto fijo', () => {
    const tipos = [
      'resumen',
      'confirmada',
      'cancelacion',
      'cancelada',
      'cambio',
      'cambiada',
      'huecos',
      'citas',
      'clientes',
      'alta_cliente',
      'cliente_creado',
    ];
    const r = escena({
      herramientas: ['agenda', 'buscar_huecos', 'buscar_cliente'],
      tarjetas: tipos.map((tipo) => ({ tipo }) as unknown as TarjetaNegocio),
    });
    for (const texto of [
      'Te propongo el viernes a las 11 con Lucía por 25 €.',
      'Hay huecos el jueves a las 9 con Iván.',
      'Ana tiene cita el lunes a las 10.',
      'La cita de Ana está cancelada.',
      'He reservado a Ana y a Marta.',
      '¿Lo confirmo?',
    ]) {
      const a = afirmacionNegocioSinRespaldo(texto, r);
      if (a) {
        expect(notaDeRevisionNegocio(a, texto, r)).toMatch(
          /^REVISIÓN DEL SISTEMA/,
        );
        expect(textoNegocioSinRespaldo(a, r).length).toBeGreaterThan(0);
      }
    }
  });
});

describe('notaDeRevisionNegocio', () => {
  const nota = (texto: string, r: RespaldoNegocio) => {
    const a = afirmacionNegocioSinRespaldo(texto, r);
    if (!a) throw new Error(`«${texto}» debía saltar`);
    return notaDeRevisionNegocio(a, texto, r);
  };

  it('cita la frase que lo dice y nunca pide confirmar', () => {
    const n = nota(
      'Te cuento. Listo, le he reservado a Ana el viernes. ¿Algo más?',
      NADA,
    );
    expect(n).toMatch(
      /^REVISIÓN DEL SISTEMA: tu respuesta \(«Listo, le he reservado a Ana el viernes\.»\)/,
    );
    expect(n).toContain('No lo afirmes.');
    expect(n).toContain(
      'No llames a confirmar en esta revisión: eso solo lo decide quien te escribe',
    );
    expect(n).not.toMatch(/\b(llama|usa)\s+(a\s+)?confirmar\b/);
  });

  it('con una propuesta pendiente dice que espera su confirmación', () => {
    const n = nota('Listo, Ana ya tiene su cita.', PROPONE_RESERVA);
    expect(n).toContain('Hay una propuesta pendiente para Ana López');
    expect(n).toContain('espera su confirmación');
  });

  it.each([
    ['He reservado a Ana el viernes.', 'preparar_reserva'],
    ['He cancelado la cita de Ana.', 'preparar_cancelacion'],
    ['He movido la cita de Ana a las 11.', 'preparar_cambio'],
    ['He dado de alta a Ana.', 'preparar_alta_cliente'],
  ])('«%s»: sin propuesta, cómo prepararla (%s)', (texto, herramienta) => {
    const n = nota(texto, NADA);
    expect(n).toContain(herramienta);
    expect(n).toContain('preséntalo como propuesta');
    expect(n).toContain(
      'En este turno ninguna herramienta ha reservado, cancelado, movido ni dado de alta nada.',
    );
  });

  it('cuenta lo único hecho de verdad', () => {
    const n = nota('He reservado otra cita a Ana el lunes.', CANCELADA);
    expect(n).toContain(
      'Lo único hecho en este turno es cancelar la cita de Ana López.',
    );
  });

  it('otro cliente: que corrija el nombre', () => {
    const n = nota('He reservado la cita de Marta.', RESERVADA);
    expect(n).toContain('para un cliente que no es el de lo hecho');
    expect(n).toContain('Corrige el nombre');
    expect(n).toContain('reservar la cita de Ana López');
  });

  it('huecos y cliente: qué herramienta llamar', () => {
    expect(nota('No hay huecos el viernes.', NADA)).toContain(
      'Llama a buscar_huecos',
    );
    const n = nota('Ese cliente no existe.', NADA);
    expect(n).toContain('Llama a buscar_cliente');
    expect(n).toContain('preparar_alta_cliente');
  });

  it('cómo está una cita o un cliente: que lo mire antes', () => {
    expect(nota('Ana ya tiene su cita el viernes.', NADA)).toContain(
      'llama antes a agenda',
    );
    expect(nota('Ana ya está dada de alta.', NADA)).toContain(
      'llama antes a buscar_cliente',
    );
  });

  it('no cuadra con la tarjeta: lo que dice la tarjeta y que lo corrija', () => {
    const n = nota(
      'Te propongo el corte del viernes a las 11 con Lucía.',
      PROPONE_RESERVA,
    );
    expect(n).toContain('no cuadra con la tarjeta de este turno');
    expect(n).toContain(
      'La tarjeta dice: propuesta de reserva (viernes 25 de diciembre): Corte de pelo a las 10:00 con Lucía Fernández, 20 €; total 20 €.',
    );
    expect(n).toContain('Corrígelo con los datos de la tarjeta');
    expect(n).not.toMatch(/\b(llama|usa)\s+(a\s+)?confirmar\b/);
  });

  it('pide confirmar sin propuesta: que la prepare primero', () => {
    const n = nota('¿Confirma este cambio?', HUECOS_JUEVES);
    expect(n).toContain('no hay ninguna propuesta preparada ni pendiente');
    expect(n).toContain('preparar_cambio');
    expect(n).toContain('No llames a confirmar en esta revisión');
    expect(n).not.toMatch(/\b(llama|usa)\s+(a\s+)?confirmar\b/);
  });

  it('huecos: dice si la búsqueda dio error y cuenta la hora ocupada', () => {
    expect(nota('No hay huecos el viernes.', fallo('buscar_huecos'))).toContain(
      'pero buscar_huecos ha dado error en esta respuesta',
    );
    expect(nota('Esa hora ya está ocupada.', NADA)).toContain(
      'o que esa hora ya está ocupada, pero en esta respuesta no has llamado a buscar_huecos',
    );
  });

  it('una respuesta larga se corta en la cita', () => {
    const texto = `He reservado a Ana ${'el viernes y '.repeat(40)}ya.`;
    const n = nota(texto, NADA);
    const cita = /«([^»]*)»/.exec(n)?.[1] ?? '';
    expect(cita.length).toBeLessThanOrEqual(301);
    expect(cita.endsWith('…')).toBe(true);
  });

  it('va en español aunque la cuenta sea en inglés', () => {
    const n = nota("I've booked Ana for Friday.", escena({ idioma: 'en' }));
    expect(n).toMatch(/^REVISIÓN DEL SISTEMA/);
    expect(n).toContain('No llames a confirmar');
  });

  it('con un tipo que no conoce, igual de prudente', () => {
    const a: AfirmacionNegocio = { tipo: 'otra_cosa', accion: null };
    const n = notaDeRevisionNegocio(a, 'Algo raro.', NADA);
    expect(n).toContain('Reescríbela sin afirmarlo.');
    expect(n).toContain('No llames a confirmar');
  });
});

describe('textoNegocioSinRespaldo', () => {
  const fijo = (texto: string, r: RespaldoNegocio) => {
    const a = afirmacionNegocioSinRespaldo(texto, r);
    if (!a) throw new Error(`«${texto}» debía saltar`);
    return textoNegocioSinRespaldo(a, r);
  };

  it('sin nada hecho ni propuesta: lo dice y ofrece prepararlo', () => {
    expect(fijo('Le he reservado a Ana el viernes.', NADA)).toBe(
      'En este mensaje no he reservado nada. Dime qué necesitas y lo preparo.',
    );
    expect(fijo("I've booked Ana for Friday.", escena({ idioma: 'en' }))).toBe(
      "I haven't booked anything in this message. Tell me what you need and I'll set it up.",
    );
    expect(fijo('He cancelado la cita de Ana.', NADA)).toBe(
      'En este mensaje no he cancelado ninguna cita. Dime qué necesitas y lo preparo.',
    );
    expect(fijo('He movido la cita de Ana a las 11.', NADA)).toBe(
      'En este mensaje no he movido ninguna cita. Dime qué necesitas y lo preparo.',
    );
    expect(fijo('He dado de alta a Ana.', NADA)).toBe(
      'En este mensaje no he dado de alta a nadie. Dime qué necesitas y lo preparo.',
    );
  });

  it('con la propuesta en esta respuesta, remite a su Confirmar', () => {
    expect(
      fijo('Listo, le he reservado a Ana el viernes.', PROPONE_RESERVA),
    ).toBe(
      'En este mensaje no he reservado nada. Revisa la propuesta y pulsa Confirmar si está bien.',
    );
    expect(
      fijo("Done, I've booked Ana for Friday.", {
        ...PROPONE_RESERVA,
        idioma: 'en',
      }),
    ).toBe(
      "I haven't booked anything in this message. Check the proposal and tap Confirm if it's right.",
    );
  });

  it('sin la tarjeta de la propuesta en esta respuesta, no habla del botón', () => {
    const pendienteDeAntes = escena({
      pendiente: { tipo: 'RESERVA', clienteNombre: ANA },
    });
    const texto = fijo('Le he reservado a Ana el viernes.', pendienteDeAntes);
    expect(texto).not.toContain('Confirmar');
    const en = fijo("I've booked Ana for Friday.", {
      ...pendienteDeAntes,
      idioma: 'en',
    });
    expect(en).not.toContain('Confirm');
  });

  it('con algo hecho, cuenta solo eso', () => {
    expect(fijo('He reservado la cita de Marta.', RESERVADA)).toBe(
      'He reservado la cita de Ana López. Es lo único que he hecho.',
    );
    expect(
      fijo("I've booked Marta for Friday.", { ...RESERVADA, idioma: 'en' }),
    ).toBe("I've booked Ana López's appointment. That's all I've done.");
    expect(fijo('He reservado otra cita a Ana.', CANCELADA)).toBe(
      'He cancelado la cita de Ana López. Es lo único que he hecho.',
    );
  });

  it('huecos y cliente sin buscar', () => {
    expect(fijo('No hay huecos el viernes.', NADA)).toBe(
      'Todavía no he mirado los huecos. Dime el servicio y el día y lo busco.',
    );
    expect(fijo('Friday is fully booked.', escena({ idioma: 'en' }))).toBe(
      "I haven't checked the free slots yet. Tell me the service and the day and I'll look.",
    );
    expect(fijo('Ese cliente no existe.', NADA)).toBe(
      'Todavía no he buscado a ese cliente. Dime su nombre, teléfono o email y lo busco.',
    );
    expect(fijo("That client doesn't exist.", escena({ idioma: 'en' }))).toBe(
      "I haven't looked that client up yet. Tell me their name, phone or email and I'll search.",
    );
  });

  it('cómo está una cita o un cliente: mejor mirarlo', () => {
    expect(fijo('Ana ya tiene su cita el viernes.', NADA)).toBe(
      'Para no decirte nada equivocado, prefiero mirarlo antes en la agenda. Dime el día o el cliente y lo miro.',
    );
    expect(fijo('Ana ya está dada de alta.', NADA)).toBe(
      'Para no decirte nada equivocado, prefiero buscar antes a ese cliente. Dime su nombre, teléfono o email y lo busco.',
    );
    expect(
      fijo("Ana's appointment is cancelled.", escena({ idioma: 'en' })),
    ).toBe(
      "So I don't tell you anything wrong, I'd rather check the schedule first. Tell me the day or the client and I'll look.",
    );
  });

  it('no cuadra con la tarjeta, o pide confirmar sin nada preparado', () => {
    expect(
      fijo(
        'Te propongo el corte del viernes a las 11 con Lucía.',
        PROPONE_RESERVA,
      ),
    ).toBe(
      'Puede que me haya equivocado en algún dato: los correctos son los de la tarjeta. Revísala antes de seguir.',
    );
    expect(fijo('He reservado a Ana el lunes a las 12.', RESERVADA)).toBe(
      'He reservado la cita de Ana López. Puede que me haya equivocado en algún dato: los correctos son los de la tarjeta. Revísala antes de seguir.',
    );
    expect(
      fijo("I've booked Ana for Monday at 12.", { ...RESERVADA, idioma: 'en' }),
    ).toBe(
      "I've booked Ana López's appointment. I may have mixed up a detail: the right ones are on the card. Please check it before going on.",
    );
    expect(fijo('¿Lo confirmo?', NADA)).toBe(
      'Todavía no hay nada preparado para confirmar. Dime qué necesitas y lo preparo.',
    );
    expect(fijo('Shall I confirm it?', EN)).toBe(
      "There's nothing ready to confirm yet. Tell me what you need and I'll set it up.",
    );
  });

  it('con un tipo que no conoce, un texto prudente', () => {
    const a: AfirmacionNegocio = { tipo: 'otra_cosa', accion: null };
    expect(textoNegocioSinRespaldo(a, NADA)).toBe(
      'Para no decirte nada equivocado, prefiero comprobarlo antes. Dime qué necesitas y lo miro.',
    );
  });

  /* El texto fijo nunca afirma nada sin respaldo: pasa el mismo filtro. */
  const TIPOS: AfirmacionNegocio[] = [
    { tipo: 'reserva_hecha', accion: 'RESERVA' },
    { tipo: 'cita_reservada', accion: 'RESERVA' },
    { tipo: 'cancelacion_hecha', accion: 'CANCELACION' },
    { tipo: 'cita_cancelada', accion: 'CANCELACION' },
    { tipo: 'cambio_hecho', accion: 'CAMBIO' },
    { tipo: 'alta_hecha', accion: 'ALTA_CLIENTE' },
    { tipo: 'cliente_registrado', accion: 'ALTA_CLIENTE' },
    { tipo: 'otro_cliente', accion: 'RESERVA' },
    { tipo: 'sin_buscar_huecos', accion: null },
    { tipo: 'sin_buscar_cliente', accion: null },
    { tipo: 'detalle_distinto', accion: 'RESERVA' },
    { tipo: 'pide_confirmar_sin_propuesta', accion: null },
  ];
  const ESCENAS: Array<[string, RespaldoNegocio]> = [
    ['nada', NADA],
    ['reservada', RESERVADA],
    ['cancelada', CANCELADA],
    ['propuesta', PROPONE_RESERVA],
  ];
  it.each(
    TIPOS.flatMap((a) =>
      ESCENAS.flatMap(([nombre, r]) =>
        (['es', 'en'] as const).map(
          (idioma) => [a.tipo, nombre, idioma, a, { ...r, idioma }] as const,
        ),
      ),
    ),
  )('%s · %s · %s: corto y sin afirmar nada de más', (_t, _e, idioma, a, r) => {
    const texto = textoNegocioSinRespaldo(a, r);
    expect(texto.length).toBeLessThanOrEqual(200);
    expect(afirmacionNegocioSinRespaldo(texto, r)).toBeNull();
    if (idioma === 'en') {
      expect(texto).not.toMatch(/\b(he|cita|nada|dime|mensaje)\b/i);
    } else {
      expect(texto).not.toMatch(/\b(I've|haven't|the|appointment)\b/i);
    }
  });
});

describe('la propuesta del turno contada como otra cosa', () => {
  const PABLO = 'Pablo Marín';
  const RESERVA_DE_PABLO = escena({
    herramientas: ['buscar_huecos', 'preparar_reserva'],
    tarjetas: [resumen(PABLO)],
    pendiente: { tipo: 'RESERVA', clienteNombre: PABLO },
  });
  const CAMBIO_DE_ANA = escena({
    herramientas: ['agenda', 'buscar_huecos', 'preparar_cambio'],
    tarjetas: [
      {
        tipo: 'cambio',
        propuesta: 'p3',
        cliente: cliente(ANA),
        servicio: 'Corte de pelo',
        sede: 'Demo Centro',
        antes: {
          fecha: 'viernes 25 de diciembre',
          hora: '10:00',
          profesional: 'Lucía Fernández',
        },
        despues: {
          fecha: 'viernes 25 de diciembre',
          hora: '12:00',
          profesional: 'Lucía Fernández',
        },
      } as TarjetaNegocio,
    ],
    pendiente: { tipo: 'CAMBIO', clienteNombre: ANA },
  });
  const nota = (texto: string, r: RespaldoNegocio) => {
    const a = afirmacionNegocioSinRespaldo(texto, r);
    if (!a) throw new Error(`«${texto}» debía saltar`);
    return notaDeRevisionNegocio(a, texto, r);
  };

  it('una reserva nueva presentada como mover una cita salta: confirmarla crearía otra cita', () => {
    for (const texto of [
      'He preparado el movimiento de la cita de Ana López. ¿Confirmas este cambio?',
      'Listo para mover su cita. ¿Confirmas el cambio?',
      'He preparado la reserva para mover la cita de Ana López. ¿La confirmas?',
      'Te propongo moverla al viernes a las 10:00. ¿La confirmo?',
      '¿Confirmas que muevo la cita de Ana López?',
    ]) {
      expect([texto, tipo(texto, PROPONE_RESERVA)]).toEqual([
        texto,
        'detalle_distinto',
      ]);
    }
    expect(
      tipo(
        "I've prepared the move for Ana López. Do you want to confirm the change?",
        { ...PROPONE_RESERVA, idioma: 'en' },
      ),
    ).toBe('detalle_distinto');
  });

  it('lo que sí es una reserva nueva, o la niega como cambio, pasa', () => {
    for (const texto of [
      'He preparado la reserva de Ana López. ¿La confirmo?',
      'No puedo mover su cita, así que te he preparado una reserva nueva. ¿La confirmo?',
      'He preparado una reserva nueva en vez de mover su cita. ¿La confirmo?',
      'Si prefieres mover su cita en vez de reservar otra, dímelo.',
      '¿Confirmo la reserva? Si quieres algún cambio, dímelo.',
    ]) {
      expect([texto, tipo(texto, PROPONE_RESERVA)]).toEqual([texto, null]);
    }
    /* Con el cambio preparado, hablar de moverla es lo correcto. */
    expect(
      tipo(
        'He preparado el cambio de la cita de Ana López. ¿Confirmas el cambio?',
        CAMBIO_DE_ANA,
      ),
    ).toBeNull();
  });

  it('la propuesta a nombre de otro cliente que el de su tarjeta salta', () => {
    for (const texto of [
      'He preparado la reserva para la cita de Clara Núñez. ¿La confirmas?',
      'Te propongo la cita de Clara Núñez. ¿La confirmo?',
      '¿Confirmas la reserva de Clara?',
    ]) {
      expect([texto, tipo(texto, RESERVA_DE_PABLO)]).toEqual([
        texto,
        'detalle_distinto',
      ]);
    }
    for (const texto of [
      'Te propongo la cita de Pablo Marín. ¿La confirmo?',
      'He preparado la reserva de Pablo. ¿La confirmo?',
      'He preparado la reserva. ¿La confirmo?',
      'He preparado la reserva de Pablo Marín. Clara no tiene citas ese día.',
    ]) {
      expect([texto, tipo(texto, RESERVA_DE_PABLO)]).toEqual([texto, null]);
    }
    /* En inglés, «Here's» o «That's» no son de nadie; «Clara's», sí. */
    const EN_INGLES = { ...RESERVA_DE_PABLO, idioma: 'en' as const };
    for (const texto of [
      "Here's the proposal for Pablo: Friday at 10. Shall I book it?",
      "That's the summary for Pablo Marín. Tap Confirm to book it.",
      "Here's Pablo's booking. Tap Confirm.",
    ]) {
      expect([texto, tipo(texto, EN_INGLES)]).toEqual([texto, null]);
    }
    expect(tipo("I've prepared Clara's booking. Tap Confirm.", EN_INGLES)).toBe(
      'detalle_distinto',
    );
  });

  it('la nota dice para quién es y que una reserva nueva no mueve ninguna cita', () => {
    const n = nota(
      'He preparado el movimiento de la cita de Ana López. ¿Confirmas este cambio?',
      PROPONE_RESERVA,
    );
    expect(n).toContain('no cuadra con la tarjeta de este turno');
    expect(n).toContain('La propuesta es para «Ana López».');
    expect(n).toContain(
      'Es una reserva NUEVA: no mueve ninguna cita. Si quiere mover una, busca con buscar_huecos y su cita_ref y prepara el cambio con preparar_cambio.',
    );
    expect(n).not.toMatch(/\b(llama|usa)\s+(a\s+)?confirmar\b/);
    /* Con el cambio en juego, nada de «reserva nueva». */
    expect(
      nota(
        'Te propongo pasar la cita de Ana López al viernes a las 11:00. ¿Lo confirmo?',
        CAMBIO_DE_ANA,
      ),
    ).not.toContain('reserva NUEVA');
  });
});
