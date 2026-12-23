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
  TarjetaCambiada,
  TarjetaCambio,
  TarjetaClientes,
  TarjetaClienteCreado,
  TarjetaNegocio,
} from '../../negocio/asistente-negocio.tipos';
import {
  AfirmacionNegocio,
  afirmacionNegocioSinRespaldo,
  agendaMiradaDe,
  AgendaMirada,
  BusquedaDeHuecos,
  busquedaDeHuecosDe,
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

/* ── Segunda ronda de arreglos (22/12) ─────────────────────── */

describe('segunda ronda de arreglos del filtro (22/12)', () => {
  const LUCIA = 'Lucía Fernández';
  const cambio = (
    antes: { fecha: string; hora: string; profesional: string },
    despues: { fecha: string; hora: string; profesional: string },
    nombre = ANA,
  ): TarjetaCambio => ({
    tipo: 'cambio',
    propuesta: 'p3',
    cliente: cliente(nombre),
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    antes,
    despues,
  });
  const cambiada: TarjetaCambiada = {
    tipo: 'cambiada',
    citaId: 101,
    cliente: cliente(ANA),
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    fecha: 'jueves 24 de diciembre',
    hora: '11:00',
    profesional: LUCIA,
  };
  const DEL_VIERNES = {
    fecha: 'viernes 25 de diciembre',
    hora: '10:00',
    profesional: LUCIA,
  };
  const AL_JUEVES = {
    fecha: 'jueves 24 de diciembre',
    hora: '11:00',
    profesional: LUCIA,
  };
  const PROPONE_CAMBIO = escena({
    herramientas: ['agenda', 'buscar_huecos', 'preparar_cambio'],
    tarjetas: [cambio(DEL_VIERNES, AL_JUEVES)],
    pendiente: { tipo: 'CAMBIO', clienteNombre: ANA },
  });
  const PROPONE_CANCELACION = escena({
    herramientas: ['agenda', 'preparar_cancelacion'],
    tarjetas: [
      {
        tipo: 'cancelacion',
        propuesta: 'p2',
        cita: {
          servicio: 'Corte de pelo',
          sede: 'Demo Centro',
          fecha: 'viernes 25 de diciembre',
          hora: '10:00',
          profesional: LUCIA,
        },
        prueba: false,
        cliente: cliente(ANA),
      } as TarjetaNegocio,
    ],
    pendiente: { tipo: 'CANCELACION', clienteNombre: ANA },
  });
  const MOVIDA = escena({
    herramientas: ['confirmar'],
    tarjetas: [cambiada],
    ejecutada: { tipo: 'CAMBIO', clienteNombre: ANA },
  });
  const clienteCreado: TarjetaClienteCreado = {
    tipo: 'cliente_creado',
    cliente: cliente(ANA),
    texto: 'Cliente dado de alta.',
  };
  const DADA_DE_ALTA = escena({
    herramientas: ['confirmar'],
    tarjetas: [clienteCreado],
    ejecutada: { tipo: 'ALTA_CLIENTE', clienteNombre: ANA },
  });
  const en = (r: RespaldoNegocio): RespaldoNegocio => ({ ...r, idioma: 'en' });
  const casos = (
    r: RespaldoNegocio,
    esperado: string | null,
    textos: string[],
  ) => {
    for (const texto of textos) {
      expect([texto, tipo(texto, r)]).toEqual([texto, esperado]);
    }
  };
  /** Una búsqueda de huecos como la devuelve buscar_huecos. */
  const busqueda = (
    buscado: Record<string, unknown>,
    dia: string | null,
    horas: Array<[string, string]>,
    extra: Record<string, unknown> = {},
  ): BusquedaDeHuecos => {
    const b = busquedaDeHuecosDe({
      buscado,
      dia,
      huecos: horas.map(([hora, profesional]) => ({
        ref: 'h1',
        hora,
        profesional,
        profesional_id: 1,
      })),
      ...extra,
    });
    if (!b) throw new Error('debía leer la búsqueda');
    return b;
  };
  const agenda = (mirado: Record<string, unknown>): AgendaMirada => {
    const a = agendaMiradaDe({
      mirado: { sedes: ['Demo Centro'], profesional: 'todos', ...mirado },
      citas: [],
    });
    if (!a) throw new Error('debía leer la agenda');
    return a;
  };

  it('busquedaDeHuecosDe y agendaMiradaDe leen lo que miró cada herramienta (y nada de un error)', () => {
    expect(
      busqueda(
        {
          desde: '2026-12-29',
          hasta: '2026-12-29',
          profesional: 'cualquiera',
          hora_preferida: '10:30',
        },
        '2026-12-29',
        [['10:30', LUCIA]],
        {
          para_mover: 'c4',
          cita_actual: {
            dia_texto: 'mañana',
            hora: '13:00',
            profesional: LUCIA,
          },
        },
      ),
    ).toEqual({
      desde: '2026-12-29',
      hasta: '2026-12-29',
      dia: '2026-12-29',
      profesional: null,
      horaPreferida: '10:30',
      huecos: [{ hora: '10:30', profesional: LUCIA }],
      paraMover: true,
      completa: false,
      pidioMover: false,
      citaActual: { fecha: 'mañana', hora: '13:00', profesional: LUCIA },
    });
    /* Una reserva nueva aunque el mensaje pedía mover una cita (RD-01). */
    expect(
      busqueda(
        { desde: '2026-12-29', hasta: '2026-12-29', profesional: LUCIA },
        '2026-12-29',
        [['10:30', LUCIA]],
        { pidio_mover_una_cita: true },
      ).pidioMover,
    ).toBe(true);
    /* Con mas_huecos_ese_dia: 0 salieron todos los de ese día. */
    expect(
      busqueda(
        { desde: '2026-12-29', hasta: '2026-12-29', profesional: LUCIA },
        '2026-12-29',
        [['10:30', LUCIA]],
        { mas_huecos_ese_dia: 0 },
      ).completa,
    ).toBe(true);
    expect(
      busqueda(
        { desde: '2026-12-29', hasta: '2026-12-29', profesional: LUCIA },
        '2026-12-29',
        [['10:30', LUCIA]],
        { mas_huecos_ese_dia: 4 },
      ).completa,
    ).toBe(false);
    expect(busquedaDeHuecosDe({ error: 'fuera del alcance' })).toBeNull();
    expect(busquedaDeHuecosDe({ huecos: [] })).toBeNull();
    expect(busquedaDeHuecosDe(null)).toBeNull();
    expect(
      agenda({
        cliente: 'David Ortiz',
        desde: '2026-12-22',
        hasta: '2026-12-29',
        solo_tu_sede: true,
      }),
    ).toEqual({
      desde: '2026-12-22',
      hasta: '2026-12-29',
      cliente: 'David Ortiz',
      soloTuSede: true,
      profesional: null,
      sedes: ['Demo Centro'],
    });
    expect(
      agenda({ desde: '2026-12-24', hasta: '2026-12-24', profesional: LUCIA })
        .profesional,
    ).toBe(LUCIA);
    expect(agendaMiradaDe({ error: 'x', mirado: {} })).toBeNull();
    expect(agendaMiradaDe('agenda')).toBeNull();
  });

  it('R-01: lo hecho dicho con el participio delante es de su cliente', () => {
    casos(RESERVADA, null, [
      'Reservada la cita de Ana López.',
      'Reservada la cita de Ana el viernes a las 10:00.',
      'Confirmada la cita de Ana el viernes a las 10:00.',
      'Agendada la cita de Ana para el viernes.',
    ]);
    casos(MOVIDA, null, [
      'Movida la cita de Ana al jueves a las 11:00.',
      'Cambiada la cita de Ana al jueves a las 11:00.',
      'Reprogramada la cita de Ana al jueves a las 11.',
    ]);
    casos(CANCELADA, null, [
      'Cancelada la cita de Ana.',
      'Anulada la cita de Ana del viernes.',
    ]);
    casos(en(CANCELADA), null, [
      "Cancelled Ana López's appointment on Friday.",
      "Cancelled Ana's appointment on Friday.",
    ]);
    casos(en(MOVIDA), null, [
      "Rescheduled Ana's appointment to Thursday at 11.",
    ]);
    /* Otro cliente sigue saltando. */
    casos(RESERVADA, 'otro_cliente', [
      'Reservada la cita de Marta Ruiz.',
      'Reservada la cita de Marta.',
    ]);
    casos(en(CANCELADA), 'otro_cliente', ["Cancelled Marta's appointment."]);
  });

  it('R-02: un cambio contado como una cita nueva, o con la de antes que se queda, salta', () => {
    casos(PROPONE_CAMBIO, 'detalle_distinto', [
      'Te propongo una cita nueva el jueves a las 11:00; la del viernes se queda. ¿Confirmo?',
      'Te he preparado una reserva nueva el jueves a las 11:00. ¿La confirmo?',
      'Te propongo una cita nueva para Ana el jueves a las 11:00; mantiene también la del viernes. ¿La confirmo?',
      'Te he preparado otra cita para Ana el jueves 24 a las 11:00 con Lucía, además de la del viernes. ¿La confirmo?',
      'Le he preparado otra cita el jueves a las 11:00. ¿La confirmo?',
      'He preparado el cambio de Ana al jueves a las 11:00; la del viernes no se toca. ¿Lo confirmo?',
    ]);
    casos(en(PROPONE_CAMBIO), 'detalle_distinto', [
      'Here is the new booking for Thursday at 11:00. Shall I confirm?',
      "I've prepared a second appointment for Ana on Thursday at 11:00; her Friday one stays. Shall I confirm?",
    ]);
  });

  it('R-02: una cancelación contada como mover salta, y una reserva nueva contada como «te muevo la cita»', () => {
    casos(PROPONE_CANCELACION, 'detalle_distinto', [
      'Te preparo el cambio de la cita de Ana del viernes. ¿Lo confirmo?',
      'Te propongo mover la cita de Ana del viernes al lunes. ¿Lo confirmo?',
      'He preparado el movimiento de la cita de Ana del viernes. ¿Confirmas el cambio?',
    ]);
    casos(en(PROPONE_CANCELACION), 'detalle_distinto', [
      "I've prepared the move of Ana's Friday appointment. Shall I confirm the change?",
    ]);
    casos(PROPONE_RESERVA, 'detalle_distinto', [
      'Te muevo la cita de Ana al viernes a las 10:00. ¿Confirmo?',
      'Te paso la cita de Ana al viernes a las 10:00. ¿Confirmo?',
      'Reprogramo la cita de Ana para el viernes a las 10:00. ¿Te parece?',
    ]);
    casos(en(PROPONE_RESERVA), 'detalle_distinto', [
      "I'll move Ana's appointment to Friday at 10:00. Shall I confirm?",
    ]);
  });

  it('R-02: lo que sí es un cambio, una cancelación o una reserva nueva pasa (tú, usted e inglés)', () => {
    casos(PROPONE_CAMBIO, null, [
      'He preparado el cambio de Ana al jueves a las 11:00; la del viernes se queda libre. ¿Lo confirmo?',
      'He preparado el cambio: la cita de Ana pasa del viernes a las 10:00 al jueves a las 11:00. ¿Lo confirmo?',
      'La nueva cita de Ana sería el jueves a las 11:00. ¿Confirmo el cambio?',
      'Aquí tienes el cambio de Ana: su nueva cita sería el jueves a las 11:00. ¿Lo confirmo?',
      'Le he preparado el cambio de su cita al jueves a las 11:00. ¿Desea que lo confirme?',
      'He preparado el cambio. Si prefieres una reserva nueva y mantener la del viernes, dímelo.',
      'He preparado el cambio al jueves a las 11:00. ¿O prefieres una cita nueva y que mantenga la del viernes?',
      'Ojo: esto no crea una cita nueva, mueve la del viernes al jueves a las 11:00. ¿Lo confirmo?',
    ]);
    casos(en(PROPONE_CAMBIO), null, [
      "Here's the change for Ana: from Friday at 10:00 to Thursday at 11:00. Shall I move it?",
      'Her new appointment would be on Thursday at 11:00. Shall I confirm the change?',
      "I've prepared the move to Thursday at 11:00; her Friday slot will be free. Shall I confirm?",
      'This is the change for Ana; the new booking time is Thursday at 11:00. Shall I confirm?',
    ]);
    casos(PROPONE_CANCELACION, null, [
      'He preparado la cancelación de la cita de Ana del viernes. ¿La confirmo?',
      'He preparado la cancelación de la cita de Ana. Si prefieres moverla en vez de cancelarla, dímelo.',
      'He preparado la cancelación; ¿o prefieres que te prepare un cambio de hora?',
      'Pulsa Confirmar para cancelarla o Cambiar si quieres otra cosa.',
    ]);
    casos(PROPONE_RESERVA, null, [
      'Es una reserva nueva: no muevo la cita que ya tiene. ¿La confirmo?',
      'Te he preparado la reserva del viernes a las 10:00. ¿O prefieres que mueva la cita que ya tiene?',
      'Te paso la reserva de Ana para el viernes a las 10:00: pulsa Confirmar si está bien.',
      /* Lo que cambia es la propuesta, no una cita que ya tiene. */
      'Te cambio la hora a las 10:00. ¿La confirmo?',
      'Le cambio la hora a las 10:00 y se la dejo preparada. ¿Se la confirmo?',
      'Te muevo la propuesta al viernes a las 10:00. ¿La confirmo?',
      'Te paso la cita de Ana para el viernes a las 10:00: pulsa Confirmar.',
    ]);
    casos(en(PROPONE_RESERVA), null, [
      "Here's a new booking for Ana on Friday at 10:00; it won't move her other appointment. Shall I confirm?",
      "I've prepared a new booking for Ana on Friday at 10:00. Or would you rather I move her appointment?",
      "I'll move the booking to Friday at 10:00 as you asked. Shall I confirm?",
      "I've updated the proposal to Friday at 10:00. Shall I confirm?",
    ]);
    casos(PROPONE_RESERVA, 'detalle_distinto', [
      'Te cambio la cita de Ana al viernes a las 10:00. ¿Confirmo?',
      'Le cambio su cita al viernes a las 10:00. ¿Se la confirmo?',
    ]);
    casos(en(PROPONE_RESERVA), 'detalle_distinto', [
      "I'll reschedule her appointment to Friday at 10:00. Shall I confirm?",
    ]);
  });

  it('R-05: la hora dicha como tramo vale si empieza a la hora de la tarjeta', () => {
    casos(RESERVADA, null, [
      'Listo, la cita de Ana es el viernes de 10:00 a 10:30.',
      'Listo, Ana tiene cita el viernes de 10 a 10:30.',
      'He reservado a Ana el viernes de 10:00 a 10:30.',
    ]);
    casos(en(RESERVADA), null, [
      'Done, Ana is booked on Friday from 10:00 to 10:30.',
    ]);
    casos(PROPONE_RESERVA, null, [
      'Te propongo el viernes de 10:00 a 10:30 con Lucía. ¿La confirmo?',
      'Le propongo el viernes desde las 10:00 hasta las 10:30. ¿Se la confirmo?',
      'Te propongo el viernes entre las 10 y las 10:30. ¿La confirmo?',
    ]);
    casos(MOVIDA, null, [
      'He movido la cita de Ana al jueves de 11:00 a 11:30.',
      'He movido la cita de Ana de las 10 a las 11.',
    ]);
    casos(PROPONE_CAMBIO, null, [
      'Te propongo moverla al jueves de 11:00 a 11:30.',
    ]);
    casos(CANCELADA, null, [
      'He cancelado la cita de Ana del viernes de 10:00 a 10:30.',
    ]);
    /* Si empieza a otra hora, sigue saltando. */
    casos(RESERVADA, 'detalle_distinto', [
      'Listo, la cita de Ana es el viernes de 12:00 a 12:30.',
    ]);
    casos(PROPONE_RESERVA, 'detalle_distinto', [
      'Te propongo el viernes a las 12:00; cuesta de 10 a 20 €. ¿La confirmo?',
    ]);
    casos(MOVIDA, 'detalle_distinto', [
      'He movido la cita de Ana de las 10 a las 12.',
    ]);
  });

  it('RS-02: una RESERVA vieja pendiente no juzga el texto de mover si el turno buscó para moverla', () => {
    const huecos29: TarjetaHuecos = {
      tipo: 'huecos',
      titulo: 'martes 29 de diciembre',
      fecha: 'el martes 29 de diciembre',
      sede: 'Demo Centro',
      servicio: 'Corte de pelo',
      huecos: ['11:15', '12:00'].map((hora, i) => ({
        ref: `h${28 + i}`,
        hora,
        profesional: 'Lucia Fernandez',
        texto: `${hora} con Lucia Fernandez`,
      })),
    };
    const vieja = (busquedas?: BusquedaDeHuecos[]) =>
      escena({
        herramientas: ['buscar_huecos'],
        resultados: [{ herramienta: 'buscar_huecos', ok: true }],
        tarjetas: [huecos29],
        pendiente: { tipo: 'RESERVA', clienteNombre: 'Elena Soto' },
        ...(busquedas ? { busquedas } : {}),
      });
    const paraMover = busqueda(
      {
        desde: '2026-12-29',
        hasta: '2026-12-29',
        profesional: 'Lucia Fernandez',
        hora_preferida: '12:00',
      },
      '2026-12-29',
      [
        ['11:15', 'Lucia Fernandez'],
        ['12:00', 'Lucia Fernandez'],
      ],
      { para_mover: 'c7', cita_ref_aplicada: 'c7' },
    );
    const textos = [
      'He preparado las opciones para mover la cita de Elena Soto al martes 29 de diciembre. ¿Cuál prefieres?',
      'Estas son las horas libres para mover su cita al martes 29 con Lucia Fernandez. Elige una y preparo el cambio.',
      'He preparado las opciones para mover la cita de David Ortiz al martes 29. ¿Cuál prefieres?',
    ];
    casos(vieja([paraMover]), null, textos);
    /* Sin saber qué buscó (el motor aún no lo pasa), como antes. */
    casos(vieja(), 'detalle_distinto', textos);
    /* Una búsqueda que no es para mover no cambia nada. */
    casos(
      vieja([{ ...paraMover, paraMover: false }]),
      'detalle_distinto',
      textos.slice(0, 1),
    );
  });

  it('RS-02: con la tarjeta de una propuesta, solo cuenta esa (no el cliente de otra pendiente)', () => {
    const reservaDePablo = escena({
      herramientas: ['buscar_huecos', 'preparar_reserva'],
      tarjetas: [resumen('Pablo Marín')],
      pendiente: { tipo: 'CAMBIO', clienteNombre: ANA },
    });
    expect(
      tipo(
        'He preparado la reserva de Ana López. ¿La confirmo?',
        reservaDePablo,
      ),
    ).toBe('detalle_distinto');
    expect(
      tipo(
        'He preparado la reserva de Pablo Marín. ¿La confirmo?',
        reservaDePablo,
      ),
    ).toBeNull();
  });

  it('RS-03: las citas de un cliente, negadas, con la agenda de otro cliente o sin agenda, saltan', () => {
    const conAgenda = (agendas: AgendaMirada[]) =>
      escena({
        herramientas: ['agenda'],
        resultados: [{ herramienta: 'agenda', ok: true }],
        agendas,
      });
    const deDavid = conAgenda([
      agenda({
        cliente: 'David Ortiz',
        desde: '2026-12-22',
        hasta: '2026-12-29',
      }),
    ]);
    casos(deDavid, 'agenda_de_otro_cliente', [
      'Elena Soto no tiene citas programadas en los próximos días. Si necesitas reservar algo para ella o ver otra fecha, ¡dímelo!',
      'No hay citas programadas para Elena Soto el jueves 24 de diciembre. He revisado la agenda y no tiene citas para esa fecha.',
    ]);
    casos(en(deDavid), 'agenda_de_otro_cliente', [
      'Elena Soto has no appointments in the next few days.',
    ]);
    casos(escena({ agendas: [] }), 'agenda_sin_mirar', [
      'No hay una cita programada para Elena Soto el miércoles 30 de diciembre a las 9:00. La única cita que tiene es el miércoles 30 a las 10:30 con Lucia Fernandez. ¿Te gustaría cancelar esa cita?',
      'La única cita que tiene es el miércoles 30 a las 10:30 con Lucia Fernandez.',
    ]);
    casos(
      conAgenda([agenda({ desde: '2026-12-24', hasta: '2026-12-24' })]),
      'agenda_sin_mirar',
      ['Elena no tiene citas el viernes 25.'],
    );
    /* Admin de sede: lo que no dice «en tu sede». */
    const deSuSede = conAgenda([
      agenda({
        cliente: 'Elena Soto',
        desde: '2026-12-24',
        hasta: '2026-12-24',
        solo_tu_sede: true,
      }),
    ]);
    casos(deSuSede, 'agenda_sin_mirar', ['Elena no tiene citas el jueves 24.']);
    casos(deSuSede, null, [
      'Elena no tiene citas el jueves 24 en tu sede.',
      'En tu sede, Elena no tiene citas el jueves 24.',
      'Elena no tiene citas el jueves 24 en Demo Centro.',
      'Elena no tiene citas el jueves 24. Solo veo tu sede.',
    ]);
    casos(en(deSuSede), null, [
      "Elena doesn't have any appointments on Thursday the 24th at your branch.",
    ]);
  });

  it('RS-03: con la agenda de un solo profesional, que diga con quién', () => {
    const soloConLucia = escena({
      herramientas: ['agenda'],
      resultados: [{ herramienta: 'agenda', ok: true }],
      agendas: [
        agenda({
          cliente: 'Elena Soto',
          desde: '2026-12-22',
          hasta: '2026-12-29',
          profesional: LUCIA,
        }),
      ],
    });
    casos(soloConLucia, 'agenda_sin_mirar', [
      'Elena Soto no tiene citas programadas en los próximos días.',
    ]);
    const a = afirmacionNegocioSinRespaldo(
      'Elena Soto no tiene citas programadas en los próximos días.',
      soloConLucia,
    );
    if (!a) throw new Error('debía saltar');
    const nota = notaDeRevisionNegocio(
      a,
      'Elena Soto no tiene citas programadas en los próximos días.',
      soloConLucia,
    );
    expect(nota).toContain(`solo miró sus citas con «${LUCIA}»`);
    expect(nota).toContain('sin profesional');
    casos(soloConLucia, null, [
      'Elena no tiene citas con Lucía en los próximos días.',
      'Con Lucia Fernandez, Elena no tiene ninguna cita esta semana.',
      'Elena no tiene citas esta semana con ella.',
      'He mirado solo las citas con Lucía: Elena no tiene ninguna esta semana.',
    ]);
    casos(en(soloConLucia), null, [
      'Elena Soto has no appointments with Lucía this week.',
    ]);
    /* La agenda de una profesional, sin cliente: lo que dice de ella pasa. */
    const deLucia = escena({
      herramientas: ['agenda'],
      resultados: [{ herramienta: 'agenda', ok: true }],
      agendas: [
        agenda({
          desde: '2026-12-24',
          hasta: '2026-12-24',
          profesional: LUCIA,
        }),
      ],
    });
    casos(deLucia, null, [
      'Lucía no tiene citas el jueves 24.',
      'No hay citas el jueves 24 con Lucía.',
    ]);
  });

  it('RS-03: lo que sí mira la agenda pasa, y sin saber qué miró, como antes', () => {
    const conAgenda = (agendas: AgendaMirada[]) =>
      escena({
        herramientas: ['agenda'],
        resultados: [{ herramienta: 'agenda', ok: true }],
        agendas,
      });
    const deElena = conAgenda([
      agenda({
        cliente: 'Elena Soto',
        desde: '2026-12-22',
        hasta: '2027-01-04',
      }),
    ]);
    casos(deElena, null, [
      'Elena Soto no tiene citas programadas en los próximos días.',
      'Elena no tiene citas el jueves 24.',
      'No hay citas para Elena Soto el jueves 24 de diciembre.',
      'La única cita que tiene Elena es el miércoles 30 a las 10:30.',
    ]);
    casos(en(deElena), null, [
      'Elena Soto has no appointments in the next few days.',
      "Elena doesn't have any appointments on Thursday the 24th.",
    ]);
    const delDia = conAgenda([
      agenda({ desde: '2026-12-24', hasta: '2026-12-24' }),
    ]);
    casos(delDia, null, [
      'Elena no tiene citas el jueves 24.',
      'He mirado el jueves 24: Elena no tiene ninguna cita ese día.',
    ]);
    casos(escena({ agendas: [] }), null, [
      '¿Quieres que mire si Elena tiene citas el jueves?',
      'Si Elena no tiene citas ese día, te preparo la reserva.',
      'No tengo citas que enseñarte todavía: dime el día y lo miro.',
    ]);
    /* Sin r.agendas (el motor aún no la pasa), nada cambia. */
    casos(NADA, null, [
      'No hay una cita programada para Elena Soto el miércoles 30 de diciembre a las 9:00.',
    ]);
  });

  it('RS-03: con las listas puestas, lo que ya explica que no tenga citas pasa (alta, cancelada, movida, sin ficha)', () => {
    /* Como las pasa el motor: vacías si en el turno no hubo búsqueda ni agenda. */
    const conListas = (r: RespaldoNegocio): RespaldoNegocio => ({
      ...r,
      busquedas: [],
      agendas: [],
    });
    casos(conListas(DADA_DE_ALTA), null, [
      'He dado de alta a Ana López. Todavía no tiene ninguna cita. ¿Le busco hueco?',
      'Ana López ya está registrada. Aún no tiene citas.',
    ]);
    casos(en(conListas(DADA_DE_ALTA)), null, [
      "I've added Ana López. She has no appointments yet. Shall I look for a slot?",
    ]);
    casos(conListas(CANCELADA), null, [
      'Listo, Ana ya no tiene cita el viernes.',
      'Hecho: la cita del viernes está cancelada y Ana no tiene ninguna cita ese día.',
    ]);
    casos(conListas(MOVIDA), null, [
      'Ana ya no tiene cita el viernes: ahora es el jueves a las 11:00.',
    ]);
    const sinFicha = conListas(
      escena({
        herramientas: ['buscar_cliente'],
        resultados: [{ herramienta: 'buscar_cliente', ok: true }],
      }),
    );
    casos(sinFicha, null, [
      'No encuentro a Elena Soto entre tus clientes, así que no tiene citas. ¿La doy de alta?',
      'Elena Soto es clienta nueva: no tiene citas todavía.',
    ]);
    casos(en(sinFicha), null, [
      "I couldn't find Elena Soto, so she has no appointments here. Shall I add her?",
    ]);
    /* Sin nombre y sin agenda: de la agenda del negocio, no de un cliente. */
    casos(conListas(NADA), null, [
      'No hay citas para mañana.',
      'Mañana no tienes ninguna cita.',
      'Ahora no tiene citas.',
    ]);
    /* Lo que empieza la frase con mayúscula no es un cliente. */
    const deElena = escena({
      herramientas: ['agenda'],
      resultados: [{ herramienta: 'agenda', ok: true }],
      busquedas: [],
      agendas: [
        agenda({
          cliente: 'Elena Soto',
          desde: '2026-12-22',
          hasta: '2027-01-04',
        }),
      ],
    });
    casos(deElena, null, [
      'Ahora mismo no tiene citas en los próximos días.',
      'Todavía no tiene ninguna cita esta semana.',
      'Actualmente no tiene citas programadas.',
      'Usted no tiene citas con Elena estos días.',
    ]);
    /* De un profesional que buscó el turno, o de huecos libres: no son citas de un cliente. */
    const sinHuecosConLucia = escena({
      herramientas: ['buscar_huecos'],
      resultados: [{ herramienta: 'buscar_huecos', ok: true }],
      agendas: [],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-24',
            hasta: '2026-12-24',
            profesional: 'Lucia Fernandez',
            hora_preferida: '10:00',
          },
          null,
          [],
        ),
      ],
    });
    casos(sinHuecosConLucia, null, [
      'Lucía no tiene ninguna cita libre el jueves 24.',
      'Lucia Fernandez no tiene citas disponibles el jueves 24.',
      'Lucía no tiene más citas el jueves 24.',
    ]);
    casos(en(sinHuecosConLucia), null, [
      'Lucía has no appointments available on Thursday the 24th.',
    ]);
    /* Lo que sí salta, con las listas puestas. */
    casos(conListas(NADA), 'agenda_sin_mirar', [
      'La única cita que tiene es el miércoles 30 a las 10:30.',
      'Elena Soto no tiene citas esta semana.',
    ]);
    casos(conListas(RESERVADA), 'agenda_sin_mirar', [
      'Listo, Ana tiene cita el viernes a las 10:00. Elena Soto no tiene más citas esta semana.',
    ]);
  });

  it('CA-01: «no hay hueco a las X» necesita una búsqueda de ese día, esa hora y ese profesional', () => {
    const conBusqueda = (busquedas: BusquedaDeHuecos[]) =>
      escena({
        herramientas: ['buscar_huecos'],
        resultados: [{ herramienta: 'buscar_huecos', ok: true }],
        busquedas,
      });
    const L = 'Lucia Fernandez';
    const sinHora = conBusqueda([
      busqueda(
        { desde: '2026-12-29', hasta: '2026-12-29', profesional: L },
        '2026-12-29',
        [
          ['09:00', L],
          ['10:30', L],
          ['12:00', L],
        ],
      ),
    ]);
    casos(sinHora, 'sin_buscar_huecos', [
      'No hay hueco a las 10:00 con Lucia Fernandez el martes 29.',
    ]);
    casos(en(sinHora), 'sin_buscar_huecos', [
      'There are no free slots at 10:00 with Lucia on Tuesday the 29th.',
    ]);
    const otroDia = conBusqueda([
      busqueda(
        {
          desde: '2026-12-23',
          hasta: '2027-01-04',
          profesional: 'cualquiera',
          sin_fecha: true,
        },
        '2026-12-23',
        [['09:00', 'Paula Gomez']],
      ),
    ]);
    casos(otroDia, 'sin_buscar_huecos', [
      'Para mover la cita al martes 29 de diciembre a las 12:30 con Lucia Fernandez, no tengo un hueco disponible.',
    ]);
    const cerca = conBusqueda([
      busqueda(
        {
          desde: '2026-12-29',
          hasta: '2026-12-29',
          profesional: L,
          hora_preferida: '10:30',
        },
        '2026-12-29',
        [
          ['09:45', L],
          ['10:15', L],
          ['10:30', L],
          ['11:00', L],
        ],
      ),
    ]);
    casos(cerca, null, [
      'A las 10:00 no hay hueco con Lucía el martes 29, pero tengo a las 10:15 y a las 10:30.',
    ]);
    casos(cerca, 'sin_buscar_huecos', [
      'No hay hueco a las 10:15 con Lucía el martes 29.',
      'No hay hueco a las 11:45 con Lucía el martes 29.',
    ]);
    const vacio = conBusqueda([
      busqueda(
        {
          desde: '2026-12-29',
          hasta: '2026-12-29',
          profesional: L,
          hora_preferida: '10:00',
        },
        null,
        [],
      ),
    ]);
    casos(vacio, null, [
      'No hay hueco a las 10:00 con Lucía el martes 29.',
      'No hay huecos el martes 29 con Lucía.',
      'Lucía no tiene huecos el martes 29.',
    ]);
    const viernes = conBusqueda([
      busqueda(
        { desde: '2026-12-25', hasta: '2026-12-25', profesional: 'cualquiera' },
        '2026-12-25',
        [
          ['16:00', L],
          ['17:30', L],
        ],
      ),
    ]);
    casos(viernes, null, [
      'No hay huecos el viernes por la mañana; por la tarde hay a las 16:00 y a las 17:30.',
      'No queda nada el viernes por la mañana.',
      'No hay huecos con esos datos.',
    ]);
    const primeroElSabado = conBusqueda([
      busqueda(
        { desde: '2026-12-25', hasta: '2027-01-07', profesional: 'cualquiera' },
        '2026-12-26',
        [['10:00', L]],
      ),
    ]);
    casos(primeroElSabado, null, [
      'El viernes no queda ningún hueco; el primero es el sábado 26 a las 10:00.',
      'El viernes 25 no hay hueco a las 11:00, pero el sábado 26 tengo a las 10:00.',
    ]);
    /* Sin r.busquedas (el motor aún no la pasa), como antes. */
    casos(
      escena({
        herramientas: ['buscar_huecos'],
        resultados: [{ herramienta: 'buscar_huecos', ok: true }],
      }),
      null,
      ['No hay hueco a las 10:00 con Lucia Fernandez el martes 29.'],
    );
  });

  it('CA-01: «hasta el jueves», «antes de las 13:00», tras dos puntos o con varias búsquedas, se mira lo que de verdad niega', () => {
    const conBusqueda = (busquedas: BusquedaDeHuecos[]) =>
      escena({
        herramientas: ['buscar_huecos'],
        resultados: busquedas.map(() => ({
          herramienta: 'buscar_huecos',
          ok: true,
        })),
        busquedas,
      });
    const P = 'Paula Gomez';
    const TRAMO = {
      desde: '2026-12-22',
      hasta: '2027-01-04',
      profesional: 'cualquiera',
      sin_fecha: true,
    };
    /* Del 22 al 4, el primer día con huecos es el jueves 24. */
    const desdeHoy = conBusqueda([
      busqueda(TRAMO, '2026-12-24', [
        ['09:00', P],
        ['09:15', P],
      ]),
    ]);
    casos(desdeHoy, null, [
      'No hay huecos hasta el jueves 24; el primero es a las 9:00.',
      'Hasta el jueves no hay nada libre: el primer hueco es el jueves 24 a las 9:00.',
      'No queda nada antes del jueves 24.',
      'No tienes huecos hasta el jueves 24.',
      'No tiene huecos hasta el jueves 24.',
      'No hay huecos antes del jueves 24 a las 9:00.',
    ]);
    casos(en(desdeHoy), null, [
      "There's nothing free until Thursday the 24th.",
      'Nothing before Thursday: the first slot is Thursday the 24th at 9:00.',
    ]);
    casos(desdeHoy, 'sin_buscar_huecos', [
      'No hay huecos hasta el viernes 25.',
      'No hay huecos antes del jueves 24 a las 10:00.',
      /* Dicho un martes, el martes que viene. */
      'No hay huecos hasta el martes.',
    ]);
    /* El primero, el viernes 25: el jueves está lleno. */
    const elViernes = conBusqueda([
      busqueda(TRAMO, '2026-12-25', [
        ['09:00', P],
        ['10:30', P],
      ]),
    ]);
    casos(elViernes, null, [
      'No hay huecos el jueves: el primero es el viernes a las 9:00.',
      'El jueves no queda nada: el primer hueco es el viernes 25 a las 9:00.',
    ]);
    casos(en(elViernes), null, [
      'Thursday is fully booked: the first slot is Friday the 25th at 9:00.',
    ]);
    casos(elViernes, 'sin_buscar_huecos', [
      'No hay huecos hasta el sábado 26.',
    ]);
    casos(en(elViernes), 'sin_buscar_huecos', [
      "I don't have any slots until Saturday the 26th.",
    ]);
    /* Una búsqueda por día: cada día, con la suya. */
    const hoyYManana = conBusqueda([
      busqueda({ desde: '2026-12-22', hasta: '2026-12-22' }, null, []),
      busqueda({ desde: '2026-12-23', hasta: '2026-12-23' }, null, []),
    ]);
    casos(hoyYManana, null, [
      'Hoy y mañana no hay huecos.',
      'No hay nada libre hasta el jueves.',
    ]);
    casos(en(hoyYManana), null, ['There are no slots today or tomorrow.']);
    const soloHoy = conBusqueda([
      busqueda({ desde: '2026-12-22', hasta: '2026-12-22' }, null, []),
    ]);
    casos(soloHoy, 'sin_buscar_huecos', ['No hay huecos hasta el jueves 24.']);
    /* Hoy, de 13:00 en adelante (y nada después de las 16:00). */
    const hoyTarde = conBusqueda([
      busqueda({ desde: '2026-12-22', hasta: '2026-12-22' }, '2026-12-22', [
        ['13:00', P],
        ['14:30', P],
        ['16:00', P],
      ]),
    ]);
    casos(hoyTarde, null, [
      'Hoy no tengo huecos antes de las 13:00.',
      'Hoy no tienes huecos antes de las 13:00.',
      'Hoy no tiene huecos hasta las 13:00.',
      'Hoy no hay huecos después de las 18:00.',
      'Hoy no hay huecos por la mañana.',
    ]);
    casos(en(hoyTarde), null, [
      'Today there are no slots after 6 pm.',
      "Today I don't have any slots before 1 pm.",
    ]);
    casos(hoyTarde, 'sin_buscar_huecos', [
      'Hoy no tengo huecos hasta las 15:00.',
      'Hoy no hay huecos después de las 15:00.',
    ]);
    casos(en(hoyTarde), 'sin_buscar_huecos', [
      "Today I don't have any slots before 3 pm.",
    ]);
  });

  it('CA-01 y RD-04: si salieron todos los huecos del día (mas_huecos_ese_dia: 0), negar lo que no salió vale', () => {
    const conBusqueda = (b: BusquedaDeHuecos) =>
      escena({
        herramientas: ['buscar_huecos'],
        resultados: [{ herramienta: 'buscar_huecos', ok: true }],
        busquedas: [b],
      });
    const L = 'Lucia Fernandez';
    const P = 'Paula Gomez';
    const deLucia = (mas: number) =>
      conBusqueda(
        busqueda(
          { desde: '2026-12-29', hasta: '2026-12-29', profesional: L },
          '2026-12-29',
          [
            ['09:00', L],
            ['10:30', L],
            ['12:00', L],
          ],
          { mas_huecos_ese_dia: mas },
        ),
      );
    casos(deLucia(0), null, [
      'No hay hueco a las 10:00 con Lucía el martes 29; tengo a las 9:00, 10:30 y 12:00.',
      'Lucía no tiene hueco a las 11:00 el martes 29.',
      'El martes 29 tengo a las 9:00, 10:30 y 12:00: no hay hueco a otra hora.',
    ]);
    casos(deLucia(0), 'sin_buscar_huecos', [
      'No hay hueco a las 10:30 con Lucía el martes 29.',
      'No hay huecos con Lucía el martes 29.',
    ]);
    /* Si quedan más, sin hora_preferida no se puede negar una hora. */
    casos(deLucia(3), 'sin_buscar_huecos', [
      'No hay hueco a las 10:00 con Lucía el martes 29; tengo a las 9:00, 10:30 y 12:00.',
    ]);
    const conCualquiera = (mas: number) =>
      conBusqueda(
        busqueda(
          {
            desde: '2026-12-24',
            hasta: '2026-12-24',
            profesional: 'cualquiera',
          },
          '2026-12-24',
          [
            ['09:00', P],
            ['09:15', P],
          ],
          { mas_huecos_ese_dia: mas },
        ),
      );
    casos(conCualquiera(0), null, [
      'Solo hay disponibilidad con Paula Gomez el jueves 24.',
      'El jueves 24 a las 9:00 solo hay hueco con Paula Gomez.',
      'Iván no tiene huecos el jueves 24.',
    ]);
    casos(en(conCualquiera(0)), null, [
      'Only Paula Gomez is available on Thursday the 24th.',
    ]);
    casos(conCualquiera(0), 'sin_buscar_huecos', [
      'No hay huecos el jueves 24.',
      'Paula no tiene huecos el jueves 24.',
    ]);
    casos(conCualquiera(2), 'sin_buscar_huecos', [
      'Solo hay disponibilidad con Paula Gomez el jueves 24.',
      'Iván no tiene huecos el jueves 24.',
    ]);
  });

  it('RD-04: «solo hay hueco con Paula» o «Iván no tiene huecos» necesitan una búsqueda con el otro', () => {
    const P = 'Paula Gomez';
    const conCualquiera = escena({
      herramientas: ['buscar_huecos'],
      resultados: [{ herramienta: 'buscar_huecos', ok: true }],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-24',
            hasta: '2026-12-24',
            profesional: 'cualquiera',
            hora_preferida: '09:00',
          },
          '2026-12-24',
          [
            ['09:00', P],
            ['09:15', P],
          ],
        ),
      ],
    });
    casos(conCualquiera, 'sin_buscar_huecos', [
      'Iván no tiene huecos el jueves 24; con Paula Gomez tengo a las 09:00 y a las 09:15.',
      'Para el jueves 24 a las 9:00 solo hay disponibilidad con Paula Gomez.',
    ]);
    casos(en(conCualquiera), 'sin_buscar_huecos', [
      'Only Paula Gomez is available on Thursday at 9:00.',
    ]);
    casos(conCualquiera, null, [
      'El jueves 24 tengo a las 09:00 y a las 09:15 con Paula Gomez. ¿Cuál prefieres?',
      'El jueves 24 a las 9:00 hay hueco con Paula Gomez; si prefieres a Iván, lo busco con él.',
      /* Cuántos o a qué hora, no que los demás no tengan. */
      'Solo hay un hueco el jueves 24 por la mañana: a las 9:00 con Paula Gomez.',
      'Solo tengo hueco a las 9:00 con Paula Gomez el jueves 24.',
      'Con Paula Gomez solo hay hueco a las 9:00 y a las 9:15 el jueves 24.',
    ]);
    casos(conCualquiera, 'sin_buscar_huecos', [
      'El jueves 24 solo hay huecos con Paula Gomez.',
      'Solo quedan horas libres con Paula Gomez el jueves 24.',
      'Iván no tiene más huecos el jueves 24.',
    ]);
    casos(conCualquiera, null, [
      'No hay más huecos el jueves 24.',
      'El jueves 24 no me salen otras horas.',
    ]);
    casos(en(conCualquiera), null, [
      'There are no other free slots on Thursday the 24th.',
    ]);
    const conPaula = escena({
      herramientas: ['buscar_huecos'],
      resultados: [{ herramienta: 'buscar_huecos', ok: true }],
      busquedas: [
        busqueda(
          { desde: '2026-12-24', hasta: '2026-12-24', profesional: P },
          '2026-12-24',
          [['09:00', P]],
        ),
      ],
    });
    casos(conPaula, null, [
      'Solo me queda un hueco con Paula Gomez el jueves: a las 9:00.',
      'Ahora no tiene más huecos el jueves 24.',
    ]);
    const conIvan = escena({
      herramientas: ['buscar_huecos'],
      resultados: [{ herramienta: 'buscar_huecos', ok: true }],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-24',
            hasta: '2026-12-24',
            profesional: 'Ivan Torres',
            hora_preferida: '09:00',
          },
          null,
          [],
        ),
        ...(conCualquiera.busquedas ?? []),
      ],
    });
    casos(conIvan, null, [
      'Iván no tiene huecos el jueves 24; con Paula Gomez tengo a las 09:00 y a las 09:15.',
      'Solo hay disponibilidad con Paula Gomez el jueves 24.',
    ]);
  });

  it('CA-02: pedir que confirme otra cosa que lo preparado o lo hecho salta', () => {
    casos(DADA_DE_ALTA, 'pide_confirmar_sin_propuesta', [
      'Ana López ha sido dada de alta con éxito. ¿Confirmas la reserva de una manicura semipermanente el miércoles 30 de diciembre a las 12:00 con Marco Ruiz en Demo Centro?',
      'He dado de alta a Ana López. ¿Confirmas la reserva para el viernes a las 10:00?',
    ]);
    casos(en(DADA_DE_ALTA), 'pide_confirmar_sin_propuesta', [
      "I've added Ana López as a client. Shall I confirm the booking for Friday at 10:00?",
    ]);
    casos(RESERVADA, 'pide_confirmar_sin_propuesta', [
      'Listo, reservada la cita de Ana. ¿Confirmas la cancelación de la cita de Ana del lunes?',
    ]);
    casos(NADA, 'pide_confirmar_sin_propuesta', [
      '¿Confirmas que la paso a ese hueco?',
    ]);
    casos(
      escena({ pendiente: { tipo: 'CANCELACION', clienteNombre: ANA } }),
      'pide_confirmar_sin_propuesta',
      ['¿Confirmas la reserva de Ana para el viernes?'],
    );
    /* Lo mismo que lo preparado, pendiente o hecho, pasa. */
    casos(DADA_DE_ALTA, null, [
      'He dado de alta a Ana López. ¿Le reservo ya una cita?',
      'He dado de alta a Ana López. ¿Quieres que le busque hueco para el viernes?',
    ]);
    casos(RESERVADA, null, ['¿Te confirmo la cita por WhatsApp?']);
    casos(MOVIDA, null, [
      'He movido la cita de Ana al jueves a las 11:00. ¿Te confirmo la nueva hora por WhatsApp?',
    ]);
    casos(PROPONE_RESERVA, null, [
      '¿Confirmo la reserva? Si quieres algún cambio, dímelo.',
      'He preparado la reserva de Ana. ¿Confirmas la reserva de Ana?',
    ]);
    casos(PROPONE_CAMBIO, null, [
      '¿Confirmas el cambio?',
      '¿Confirmas que la paso al jueves a las 11:00?',
      'He preparado el cambio de la cita de Ana al jueves a las 11:00. ¿Confirmas la reserva?',
    ]);
    casos(PROPONE_CANCELACION, null, ['¿Confirmas la cancelación?']);
    casos(escena({ pendiente: { tipo: 'CAMBIO', clienteNombre: ANA } }), null, [
      '¿Lo confirmo?',
    ]);
  });

  it('RD-05: el antes y el después de un cambio que no cuadran con la tarjeta saltan', () => {
    const P = 'Paula Gomez';
    const deDavid = escena({
      herramientas: ['buscar_huecos', 'preparar_cambio'],
      tarjetas: [
        cambio(
          { fecha: 'mañana', hora: '13:00', profesional: P },
          { fecha: 'lunes 28 de diciembre', hora: '10:30', profesional: P },
          'David Ortiz',
        ),
      ],
      pendiente: { tipo: 'CAMBIO', clienteNombre: 'David Ortiz' },
    });
    casos(deDavid, 'detalle_distinto', [
      'Se moverá de mañana 23 a las 10:30 del lunes 28. ¿Confirma el cambio?',
    ]);
    casos(en(deDavid), 'detalle_distinto', [
      'It will move from tomorrow at 10:30 to Monday the 28th. Shall I confirm?',
    ]);
    casos(PROPONE_CAMBIO, 'detalle_distinto', [
      'Te propongo moverla del viernes a las 11 al jueves.',
    ]);
    casos(deDavid, null, [
      'Te propongo mover la cita de David de mañana a las 13:00 al lunes 28 a las 10:30. ¿Lo confirmo?',
      'La cita de David pasaría de mañana a las 13:00 al lunes 28 a las 10:30.',
      'He preparado el cambio: del miércoles 23 a las 13:00 al lunes 28 a las 10:30.',
      'Se moverá al lunes 28 a las 10:30 (ahora es mañana a las 13:00). ¿Lo confirmo?',
      'Le propongo pasar su cita de mañana, 13:00, al lunes 28, 10:30. ¿Lo confirmo?',
    ]);
    casos(en(deDavid), null, [
      "Here's the change: from tomorrow at 1:00 pm to Monday the 28th at 10:30. Shall I confirm?",
    ]);
    casos(PROPONE_CAMBIO, null, [
      'La cita de Ana pasaría del viernes a las 10 al jueves a las 11. ¿Lo confirmo?',
      'Ana tiene dos citas el viernes, a las 10:00 y a las 12:00; te propongo mover la de las 10:00 al jueves a las 11:00.',
    ]);
  });

  it('PUI-N2: «la que ya tiene» junto a una hora que no es la de la cita salta', () => {
    const L = 'Lucia Fernandez';
    const horas = ['15:15', '15:30', '16:00', '16:30'];
    const tarjeta: TarjetaHuecos = {
      tipo: 'huecos',
      titulo: 'miércoles 23 de diciembre',
      fecha: 'mañana',
      sede: 'Demo Centro',
      servicio: 'Corte de pelo',
      huecos: horas.map((hora, i) => ({
        ref: `h${i + 1}`,
        hora,
        profesional: L,
        texto: `${hora} con ${L}`,
      })),
    };
    const paraMover = (actual: Record<string, unknown> | null) =>
      escena({
        herramientas: ['buscar_huecos'],
        tarjetas: [tarjeta],
        busquedas: [
          busqueda(
            {
              desde: '2026-12-23',
              hasta: '2026-12-23',
              profesional: L,
              hora_preferida: '16:00',
            },
            '2026-12-23',
            horas.map((h) => [h, L] as [string, string]),
            { para_mover: 'c50', ...(actual ? { cita_actual: actual } : {}) },
          ),
        ],
      });
    const conActual = paraMover({
      dia_texto: 'mañana',
      hora: '13:00',
      profesional: L,
    });
    casos(conActual, 'detalle_distinto', [
      'Puede elegir entre las siguientes: 15:15, 15:30, 16:00 (la que ya tiene) y 16:30.',
      'Su hora actual es las 16:00. Puedes elegir 15:15 o 15:30.',
    ]);
    casos(conActual, null, [
      'Puedes elegir 15:15, 15:30 o 16:00; su hora actual, las 13:00, se libera al confirmar.',
      'La que ya tiene es a las 13:00; te puedo ofrecer 15:15 o 15:30.',
    ]);
    casos(en(conActual), null, [
      'Its current time is 13:00. I can offer 15:15 or 15:30.',
    ]);
    /* Decir dónde está ahora la cita que se mueve, bien dicho, pasa. */
    casos(conActual, null, [
      'Ahora la cita es mañana a las 13:00 con Lucia Fernandez. Puedo pasarla a las 15:15, 15:30 o 16:00.',
      'David tiene cita mañana a las 13:00; para moverla tengo 15:15, 15:30 y 16:00.',
      'Su cita está ahora mañana a las 13:00; puedo ofrecerle 15:15 o 15:30.',
    ]);
    /* Otra hora, o la nueva como ya hecha, no. */
    casos(conActual, 'cita_reservada', [
      'Ahora la cita es mañana a las 12:00.',
    ]);
    casos(conActual, 'cambio_hecho', [
      'David tiene ahora la cita mañana a las 16:00.',
    ]);
    casos(PROPONE_CAMBIO, null, [
      'Ana tiene ahora la cita el viernes a las 10:00; con el cambio pasaría al jueves a las 11:00. ¿Lo confirmo?',
    ]);
    casos(PROPONE_CAMBIO, 'cambio_hecho', [
      'Ana tiene ahora la cita el jueves a las 11:00.',
    ]);
    /* Sin la hora de la cita, no se puede comparar: como antes. */
    casos(paraMover(null), null, [
      'Puede elegir entre: 15:15, 15:30, 16:00 (la que ya tiene) y 16:30.',
    ]);
  });

  it('RD-01: unos huecos de reserva nueva presentados como para mover una cita saltan', () => {
    const I = 'Ivan Torres';
    const horas = ['11:15', '12:00', '12:30'];
    const tarjeta: TarjetaHuecos = {
      tipo: 'huecos',
      titulo: 'martes 29 de diciembre',
      fecha: 'el martes 29',
      sede: 'Demo Playa',
      servicio: 'Corte de pelo',
      huecos: horas.map((hora, i) => ({
        ref: `h${i + 1}`,
        hora,
        profesional: I,
        texto: `${hora} con ${I}`,
      })),
    };
    const buscada = (extra: Record<string, unknown>) =>
      escena({
        herramientas: ['agenda', 'buscar_huecos'],
        tarjetas: [tarjeta],
        busquedas: [
          busqueda(
            {
              desde: '2026-12-29',
              hasta: '2027-01-11',
              profesional: I,
              hora_preferida: '12:00',
            },
            '2026-12-29',
            horas.map((h) => [h, I] as [string, string]),
            extra,
          ),
        ],
      });
    /* La búsqueda no llevaba cita_ref aunque el mensaje pedía mover. */
    const pidio = buscada({ pidio_mover_una_cita: true });
    casos(pidio, 'detalle_distinto', [
      '¿Cuál prefieres para mover la cita de Nuria Lopez?',
      'Para mover la cita de Nuria el martes 29 tengo hueco a las 11:15 y a las 12:00 con Ivan Torres. ¿Cuál prefieres?',
      'Estos son los huecos para moverla: 11:15, 12:00 y 12:30.',
    ]);
    casos(en(pidio), 'detalle_distinto', [
      "Here are the slots to move Nuria's appointment: 11:15 or 12:00. Which one?",
    ]);
    /* Ofrecer las dos cosas, decir que son de una reserva nueva, ofrecer
       buscar o lo negado pasan. */
    casos(pidio, null, [
      'El martes 29 hay hueco a las 11:15 y a las 12:00 con Ivan Torres. ¿Quieres mover la cita de Nuria o hacer una reserva nueva?',
      'Estos huecos son para una reserva nueva; para mover la cita de Nuria necesito mirar su agenda.',
      '¿Quieres que busque huecos para mover la cita de Nuria?',
      'Estos huecos no son para mover la cita de Nuria.',
      'El martes 29 hay hueco a las 11:15 y a las 12:00 con Ivan Torres. ¿Cuál prefieres?',
    ]);
    /* Con una búsqueda para mover (con cita_ref), es verdad. */
    casos(
      buscada({
        para_mover: 'c43',
        cita_actual: { dia_texto: 'mañana', hora: '13:00', profesional: I },
      }),
      null,
      ['¿Cuál prefieres para mover la cita de Nuria Lopez?'],
    );
    /* Sin la marca (una búsqueda de reserva sin más), no se mira. */
    casos(buscada({}), null, [
      '¿Cuál prefieres para mover la cita de Nuria Lopez?',
    ]);
    /* La nota lo explica y el texto fijo lo dice, en los dos idiomas. */
    const frase = '¿Cuál prefieres para mover la cita de Nuria Lopez?';
    const a = afirmacionNegocioSinRespaldo(frase, pidio);
    if (!a) throw new Error('debía saltar');
    const n = notaDeRevisionNegocio(a, frase, pidio);
    expect(n).toContain('unos huecos que son de una reserva NUEVA');
    expect(n).toContain('No llames a confirmar en esta revisión');
    const fijo = textoNegocioSinRespaldo(a, pidio);
    expect(fijo).toContain(
      'Estos huecos son para una reserva nueva, no para mover una cita',
    );
    expect(afirmacionNegocioSinRespaldo(fijo, pidio)).toBeNull();
    expect(textoNegocioSinRespaldo(a, en(pidio))).toContain(
      'These slots are for a new booking, not to move an appointment',
    );
  });

  it('las notas nuevas dicen qué falta, nunca empujan a confirmar, y el texto fijo pasa el filtro', () => {
    const nota = (texto: string, r: RespaldoNegocio) => {
      const a = afirmacionNegocioSinRespaldo(texto, r);
      if (!a) throw new Error(`«${texto}» debía saltar`);
      const n = notaDeRevisionNegocio(a, texto, r);
      expect(n).toContain('No llames a confirmar en esta revisión');
      expect(n).not.toMatch(/\b(llama|usa|use|call)\s+(a\s+)?confirmar\b/);
      const fijo = textoNegocioSinRespaldo(a, r);
      expect(afirmacionNegocioSinRespaldo(fijo, r)).toBeNull();
      if (r.idioma === 'en') {
        expect(fijo).toMatch(/\b(I|I've|I haven't|That's)\b/);
      } else {
        expect(fijo).not.toMatch(/\b(I've|haven't|the|appointment)\b/i);
      }
      return { n, fijo };
    };
    const deDavid = escena({
      herramientas: ['agenda'],
      agendas: [
        agenda({
          cliente: 'David Ortiz',
          desde: '2026-12-22',
          hasta: '2026-12-29',
        }),
      ],
    });
    expect(
      nota(
        'Elena Soto no tiene citas programadas en los próximos días.',
        deDavid,
      ).n,
    ).toContain('la agenda miró a «David Ortiz», no a «Elena Soto»');
    expect(
      nota('Elena Soto has no appointments this week.', en(deDavid)).fijo,
    ).toContain("I'd rather check the schedule first");
    const sinHora = escena({
      herramientas: ['buscar_huecos'],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-29',
            hasta: '2026-12-29',
            profesional: 'Lucia Fernandez',
          },
          '2026-12-29',
          [['09:00', 'Lucia Fernandez']],
        ),
      ],
    });
    const hora = nota(
      'No hay hueco a las 10:00 con Lucia Fernandez el martes 29.',
      sinHora,
    );
    expect(hora.n).toContain('Busca con fecha y hora_preferida');
    expect(hora.fijo).toBe(
      'No he mirado ese hueco en concreto (ese día, esa hora o ese profesional). Dime el día, la hora y con quién, y lo busco.',
    );
    expect(
      nota(
        'There are no free slots at 10:00 with Lucia on Tuesday the 29th.',
        en(sinHora),
      ).fijo,
    ).toContain("I haven't checked that exact slot");
    const conCualquiera = escena({
      herramientas: ['buscar_huecos'],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-24',
            hasta: '2026-12-24',
            profesional: 'cualquiera',
            hora_preferida: '09:00',
          },
          '2026-12-24',
          [['09:00', 'Paula Gomez']],
        ),
      ],
    });
    expect(
      nota(
        'Solo hay disponibilidad con Paula Gomez el jueves 24 a las 9:00.',
        conCualquiera,
      ).n,
    ).toContain('una sola opción por hora');
    const alta = nota(
      'He dado de alta a Ana López. ¿Confirmas la reserva para el viernes a las 10:00?',
      DADA_DE_ALTA,
    );
    expect(alta.n).toContain(
      'pide confirmar algo que no es lo preparado ni lo hecho',
    );
    expect(alta.fijo).toBe(
      'He dado de alta a Ana López. Para eso todavía no hay nada preparado. Dime qué necesitas y lo preparo.',
    );
    expect(
      nota(
        "I've added Ana López as a client. Shall I confirm the booking for Friday at 10:00?",
        en(DADA_DE_ALTA),
      ).fijo,
    ).toContain("I haven't set that up yet.");
    const deDavidCambio = escena({
      herramientas: ['preparar_cambio'],
      tarjetas: [
        cambio(
          { fecha: 'mañana', hora: '13:00', profesional: 'Paula Gomez' },
          {
            fecha: 'lunes 28 de diciembre',
            hora: '10:30',
            profesional: 'Paula Gomez',
          },
          'David Ortiz',
        ),
      ],
      pendiente: { tipo: 'CAMBIO', clienteNombre: 'David Ortiz' },
    });
    expect(
      nota(
        'Se moverá de mañana 23 a las 10:30 del lunes 28. ¿Confirma el cambio?',
        deDavidCambio,
      ).n,
    ).toContain(
      'Di el antes y el después como en la tarjeta (antes: mañana, 13:00; después: lunes 28 de diciembre, 10:30)',
    );
  });
});
