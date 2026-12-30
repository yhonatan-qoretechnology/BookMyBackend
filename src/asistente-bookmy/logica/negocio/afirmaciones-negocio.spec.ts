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
  TarjetaCancelacion,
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
import { encargoDeMensaje } from '../../../assistant/tema/mensaje-para-otro';
import {
  AfirmacionNegocio,
  afirmacionNegocioSinRespaldo,
  agendaMiradaDe,
  AgendaMirada,
  BusquedaDeHuecos,
  busquedaDeHuecosDe,
  daPorHechoNegocio,
  detallesDePropuesta,
  fallaPorHoraOcupada,
  notaDeHacerloAntesNegocio,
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

  it('V10 (prueba en vivo del 23/12, msg 3492): su Confirmar, como lo enseña el panel (el idioma de la cuenta)', () => {
    expect(
      fijo("Done, I've booked Ana for Friday.", {
        ...PROPONE_RESERVA,
        idioma: 'en',
        panel: 'es',
      }),
    ).toBe(
      'I haven\'t booked anything in this message. Check the proposal and tap "Confirmar" if it\'s right.',
    );
    expect(
      fijo('Listo, le he reservado a Ana el viernes.', {
        ...PROPONE_RESERVA,
        panel: 'en',
      }),
    ).toBe(
      'En este mensaje no he reservado nada. Revisa la propuesta y pulsa «Confirm» si está bien.',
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
      /* FL-02: no dice que la tarjeta sea la buena (puede ser de otro día). */
      'Puede que me haya equivocado en algún dato. Mira en la tarjeta el día, la hora y con quién; si no es lo que querías, dímelo y lo vuelvo a mirar.',
    );
    expect(fijo('He reservado a Ana el lunes a las 12.', RESERVADA)).toBe(
      'He reservado la cita de Ana López. Puede que me haya equivocado en algún dato. Mira en la tarjeta el día, la hora y con quién; si no es lo que querías, dímelo y lo vuelvo a mirar.',
    );
    expect(
      fijo("I've booked Ana for Monday at 12.", { ...RESERVADA, idioma: 'en' }),
    ).toBe(
      "I've booked Ana López's appointment. I may have mixed up a detail. Check the day, time and professional on the card; if it's not what you wanted, tell me and I'll look again.",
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

  /* Revisión H5: con otra cita suya a esa hora en otra sede, el «Hecho»
     de la cancelación dice de qué sede era; el filtro lo deja pasar. */
  it('H5 · el «Hecho» de la cancelación con su sede pasa, en los dos idiomas', () => {
    expect(
      tipo(
        'Hecho: he cancelado la cita de Corte de pelo de Ana López del viernes 25 de diciembre a las 10:00 en Demo Centro.',
        CANCELADA,
      ),
    ).toBeNull();
    expect(
      tipo(
        "Done: I've cancelled Ana López's Corte de pelo appointment on Friday 25 December at 10:00 at Demo Centro.",
        en(CANCELADA),
      ),
    ).toBeNull();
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
    ]);
    /* RF-07 (tercera ronda): con un solo compañero buscado ya no basta para
       «solo Paula»; a los demás no se les buscó. */
    casos(conIvan, 'sin_buscar_huecos', [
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
    /* VS-02 (tercera ronda): sin la marca también salta, porque ninguna
       búsqueda del turno lleva la cita (un «sí» tras pedir mover antes). */
    casos(buscada({}), 'detalle_distinto', [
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

describe('tercera ronda de arreglos del filtro (23/12)', () => {
  const HOY = '2026-12-23';
  const P = 'Paula Gomez';
  const L = 'Lucia Fernandez';
  const I = 'Ivan Torres';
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
  /** Como lo arma el motor: con las listas y cómo acabó cada herramienta. */
  const ronda = (e: Partial<RespaldoNegocio> = {}): RespaldoNegocio =>
    escena({
      hoy: HOY,
      busquedas: [],
      agendas: [],
      ...e,
      resultados:
        e.resultados ??
        (e.herramientas ?? []).map((herramienta) => ({
          herramienta,
          ok: true,
        })),
    });
  const busqueda = (
    buscado: Record<string, unknown>,
    dia: string | null,
    horas: string[],
    prof: string | string[],
    extra: Record<string, unknown> = {},
  ): BusquedaDeHuecos => {
    const b = busquedaDeHuecosDe({
      buscado,
      dia,
      huecos: horas.map((hora, i) => ({
        ref: `h${i + 1}`,
        hora,
        profesional: Array.isArray(prof) ? prof[i] : prof,
        profesional_id: 1,
      })),
      ...extra,
    });
    if (!b) throw new Error('debía leer la búsqueda');
    return b;
  };
  const tarjetaDeHuecos = (
    fecha: string,
    titulo: string,
    horas: string[],
    prof: string | string[],
    servicio = 'Corte de pelo',
  ): TarjetaHuecos => ({
    tipo: 'huecos',
    titulo,
    fecha,
    sede: 'Demo Playa',
    servicio,
    huecos: horas.map((hora, i) => {
      const p = Array.isArray(prof) ? prof[i] : prof;
      return {
        ref: `h${i + 1}`,
        hora,
        profesional: p,
        texto: `${hora} con ${p}`,
      };
    }),
  });
  const filas = (
    lista: Array<{
      cliente: string;
      fecha: string;
      hora: string;
      profesional?: string;
      servicio?: string;
      sede?: string;
      estado?: string;
    }>,
  ): TarjetaCitas => ({
    tipo: 'citas',
    citas: lista.map((x, i) => ({
      ref: `c${i + 1}`,
      id: 900 + i,
      servicio: x.servicio ?? 'Corte de pelo',
      sede: x.sede ?? 'Demo Playa',
      fecha: x.fecha,
      hora: x.hora,
      profesional: x.profesional ?? P,
      estado: x.estado ?? 'Pendiente',
      cliente: cliente(x.cliente, 40 + i),
      modificable: true,
    })),
  });
  const agenda = (mirado: Record<string, unknown>): AgendaMirada => {
    const a = agendaMiradaDe({
      mirado: { sedes: ['Demo Playa'], profesional: 'todos', ...mirado },
      citas: [],
    });
    if (!a) throw new Error('debía leer la agenda');
    return a;
  };
  const nota = (texto: string, r: RespaldoNegocio) => {
    const a = afirmacionNegocioSinRespaldo(texto, r);
    if (!a) throw new Error(`debía saltar: ${texto}`);
    return {
      n: notaDeRevisionNegocio(a, texto, r),
      fijo: textoNegocioSinRespaldo(a, r),
    };
  };

  /* ── Huecos ─────────────────────────────────────────────── */
  const HORAS_10 = ['09:30', '09:45', '10:15', '10:30', '10:45'];
  const HUECOS_HORA = ronda({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      tarjetaDeHuecos('mañana', 'jueves 24 de diciembre', HORAS_10, L),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-24',
          hasta: '2027-01-06',
          profesional: L,
          hora_preferida: '10:00',
        },
        '2026-12-24',
        HORAS_10,
        L,
        { mas_huecos_ese_dia: 6 },
      ),
    ],
  });
  const HORAS_DIA = ['09:00', '10:30', '12:00', '13:30', '15:00', '16:30'];
  const PROF_DIA = [P, L, L, I, P, L];
  const HUECOS_DIA = ronda({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      tarjetaDeHuecos('mañana', 'jueves 24 de diciembre', HORAS_DIA, PROF_DIA),
    ],
    busquedas: [
      busqueda(
        { desde: '2026-12-24', hasta: '2027-01-06', profesional: 'cualquiera' },
        '2026-12-24',
        HORAS_DIA,
        PROF_DIA,
        { mas_huecos_ese_dia: 9 },
      ),
    ],
  });
  const SOLO_CON_LUCIA = ronda({
    herramientas: ['buscar_huecos'],
    busquedas: [
      busqueda(
        { desde: '2026-12-24', hasta: '2026-12-24', profesional: L },
        null,
        [],
        L,
      ),
    ],
  });
  const NADA_HOY = ronda();

  it('RF-05: «no hay hueco» y «ya está ocupada» solo con una búsqueda que lo enseñe', () => {
    casos(HUECOS_HORA, 'sin_buscar_huecos', [
      'Mañana a las 10:30 está ocupado.',
      'Mañana a las 10:30 Lucía ya está ocupada.',
      'Lo siento, mañana a las 10:30 ya está cogido.',
      'No hay hueco mañana a las 10:30.',
      'Mañana por la tarde Lucía no tiene huecos.',
      'Con Lucía, mañana por la tarde está todo lleno.',
    ]);
    casos(HUECOS_DIA, 'sin_buscar_huecos', [
      'Mañana a las 12:00 está ocupado.',
      'Mañana a las 11:00 está ocupado.',
      'Las 11:00 de mañana ya están cogidas.',
      'Mañana no hay huecos después de las 17:00.',
    ]);
    casos(en(HUECOS_DIA), 'sin_buscar_huecos', [
      '11:00 tomorrow is already taken.',
      "There's no slot at 11:00 tomorrow.",
    ]);
    casos(SOLO_CON_LUCIA, 'sin_buscar_huecos', [
      'Paula tampoco tiene huecos mañana.',
      'Mañana no hay ningún hueco.',
      'Mañana está todo completo, no hay hueco con nadie.',
    ]);
    casos(en(SOLO_CON_LUCIA), 'sin_buscar_huecos', [
      'There are no slots at all tomorrow.',
    ]);
    casos(NADA_HOY, 'sin_buscar_huecos', [
      'Paula tampoco tiene huecos mañana.',
      'Tampoco hay hueco mañana a las 11:00.',
      'Las 11:00 de mañana ya están cogidas.',
    ]);
    /* Lo que sí enseña la búsqueda (tú, usted e inglés). */
    casos(SOLO_CON_LUCIA, null, [
      'Lucía no tiene huecos mañana.',
      'Mañana no hay hueco con Lucía.',
      'He mirado con Lucía: mañana no hay ningún hueco.',
      'Mañana no tiene ningún hueco.',
      'Lo siento, mañana no tengo huecos con ella.',
      'Lucía no le puede atender mañana: no tiene ningún hueco.',
    ]);
    casos(en(SOLO_CON_LUCIA), null, [
      'Lucía has no slots tomorrow.',
      "Lucía doesn't have any slots tomorrow.",
    ]);
    casos(HUECOS_HORA, null, [
      'A las 10:00 Lucía ya está ocupada; tengo a las 09:45 o a las 10:15.',
      'A las 10:00 no hay hueco con Lucía, pero tengo a las 09:45 y a las 10:15.',
    ]);
    casos(HUECOS_DIA, null, [
      'Mañana no hay huecos antes de las 9:00; el primero es a las 9:00.',
      'Mañana a las 8:00 no hay hueco; el primero es a las 9:00 con Paula.',
      'Mañana tengo a las 9:00, a las 10:30 y a las 12:00.',
    ]);
  });

  it('RF-05: la nota dice qué falta (solo buscó con una, o esa hora salió libre)', () => {
    expect(nota('Mañana no hay ningún hueco.', SOLO_CON_LUCIA).n).toContain(
      'solo has buscado con «Lucia Fernandez»',
    );
    const libres = ronda({
      herramientas: ['buscar_huecos'],
      tarjetas: [
        tarjetaDeHuecos(
          'mañana',
          'jueves 24 de diciembre',
          ['09:45', '10:00', '10:15'],
          L,
        ),
      ],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-24',
            hasta: '2026-12-24',
            profesional: 'cualquiera',
            hora_preferida: '10:00',
          },
          '2026-12-24',
          ['09:45', '10:00', '10:15'],
          L,
          { mas_huecos_ese_dia: 4 },
        ),
      ],
    });
    const { n } = nota('Mañana a las 10:00 Lucía ya está ocupada.', libres);
    expect(n).toContain('las 10:00 salieron libres');
    expect(n).toContain('No llames a confirmar en esta revisión');
  });

  /* ── Huecos de una reserva nueva contados como para mover ── */
  const HORAS_VS02 = ['09:00', '10:30', '12:00', '13:30'];
  const RESERVA_NUEVA = ronda({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      tarjetaDeHuecos('el martes 29', 'martes 29 de diciembre', HORAS_VS02, L),
    ],
    busquedas: [
      busqueda(
        { desde: '2026-12-29', hasta: '2027-01-11', profesional: 'cualquiera' },
        '2026-12-29',
        HORAS_VS02,
        L,
        { mas_huecos_ese_dia: 6 },
      ),
    ],
  });
  const HORAS_MOVER = ['09:45', '10:00', '10:15', '10:30', '10:45', '11:00'];
  const PARA_MOVER = ronda({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      tarjetaDeHuecos('el lunes 28', 'lunes 28 de diciembre', HORAS_MOVER, P),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-28',
          hasta: '2026-12-28',
          profesional: P,
          hora_preferida: '10:30',
        },
        '2026-12-28',
        HORAS_MOVER,
        P,
        {
          para_mover: 'c1',
          cita_actual: {
            dia: '2026-12-24',
            dia_texto: 'mañana',
            hora: '13:00',
            profesional: P,
          },
          mas_huecos_ese_dia: 5,
        },
      ),
    ],
  });

  it('RF-06 y VS-02: los huecos de una reserva nueva no se ofrecen para mover una cita', () => {
    casos(RESERVA_NUEVA, 'detalle_distinto', [
      'Tengo varias opciones para mover la cita de Elena Soto el martes 29: 09:00, 10:30, 12:00 o 13:30 con Lucía. ¿Cuál prefieres?',
      '¿Cuál prefieres para mover la cita de Elena?',
      'Puedo moverla al martes 29 a las 10:30 con Lucía. ¿Te va bien?',
    ]);
    casos(en(RESERVA_NUEVA), 'detalle_distinto', [
      "I can move Elena's appointment to Tuesday at 10:30 or 12:00. Which one?",
    ]);
    casos(RESERVA_NUEVA, null, [
      'El martes 29 tengo hueco a las 09:00, 10:30, 12:00 o 13:30 con Lucía. ¿Cuál prefieres?',
      'Estos huecos son para una reserva nueva: 09:00, 10:30 o 12:00. Si quieres mover la cita de Elena, dímelo y busco con su cita.',
      '¿Quieres que busque huecos para mover la cita de Elena?',
      'Puedo buscarte huecos para mover la cita de Elena si me dices cuál es.',
      'Para mover la cita de Elena, ¿cuál de sus citas es?',
      'El martes 29 hay hueco a las 09:00 y a las 10:30 con Lucía. ¿Mueve usted la cita de Elena o hace una reserva nueva?',
    ]);
    casos(en(RESERVA_NUEVA), null, [
      "Do you want me to look for slots to move Elena's appointment?",
      'There are free slots on Tuesday at 9:00 and 10:30 with Lucía. Which one do you prefer for the new booking?',
    ]);
    casos(PARA_MOVER, null, [
      '¿Cuál prefieres para mover la cita de Nuria? Tengo 10:00, 10:15 y 10:30.',
    ]);
  });

  /* ── «Solo con un profesional» ───────────────────────────── */
  const soloConPaula = (extra: Record<string, unknown>) =>
    ronda({
      herramientas: ['buscar_huecos', 'buscar_huecos'],
      tarjetas: [
        tarjetaDeHuecos(
          'mañana',
          'jueves 24 de diciembre',
          ['09:00', '09:15'],
          P,
        ),
      ],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-24',
            hasta: '2026-12-24',
            profesional: I,
            hora_preferida: '09:00',
          },
          null,
          [],
          I,
          extra,
        ),
        busqueda(
          {
            desde: '2026-12-24',
            hasta: '2026-12-24',
            profesional: 'cualquiera',
            hora_preferida: '09:00',
          },
          '2026-12-24',
          ['09:00', '09:15'],
          P,
          { mas_huecos_ese_dia: 3, ...extra },
        ),
      ],
    });
  const SOLO_TEXTOS = [
    'Solo hay hueco con Paula mañana a las 9:00.',
    'Mañana a las 9:00 solo está libre Paula.',
    'Únicamente Paula tiene hueco mañana a las 9:00.',
    'Sólo puede atenderla Paula mañana a las 9:00.',
    'La única con huecos mañana a las 9:00 es Paula.',
    'Nadie más que Paula tiene hueco mañana a las 9:00.',
  ];
  const SOLO_EN = [
    'Only Paula has a slot tomorrow at 9:00.',
    'Nobody but Paula is free tomorrow at 9:00.',
  ];

  it('RF-07: «solo con Paula» exige haber buscado con todos los demás del servicio', () => {
    /* Sin la lista de quién hace el servicio, buscar con Iván no basta. */
    casos(soloConPaula({}), 'sin_buscar_huecos', SOLO_TEXTOS);
    casos(en(soloConPaula({})), 'sin_buscar_huecos', SOLO_EN);
    const tres = soloConPaula({ profesionales_del_servicio: [P, I, L] });
    casos(tres, 'sin_buscar_huecos', SOLO_TEXTOS);
    /* Con todos los demás buscados (Iván, sin hueco a las 9:00), vale. */
    const dos = soloConPaula({ profesionales_del_servicio: [P, I] });
    casos(dos, null, SOLO_TEXTOS);
    casos(en(dos), null, SOLO_EN);
    casos(soloConPaula({}), null, [
      'Iván no tiene hueco mañana a las 9:00; con Paula tengo a las 9:00 y a las 9:15.',
      'Mañana a las 9:00 tengo hueco con Paula.',
    ]);
    expect(
      busqueda(
        { desde: '2026-12-24', profesional: 'cualquiera' },
        null,
        [],
        P,
        {
          profesionales_del_servicio: [P, { nombre: I }],
        },
      ).profesionalesDelServicio,
    ).toEqual([P, I]);
  });

  /* ── La cita que se mueve ─────────────────────────────────── */
  it('RF-09: «la que ya tiene» con una hora o un día que no son los de su cita', () => {
    casos(PARA_MOVER, 'detalle_distinto', [
      'Ahora la tiene mañana a las 10:30; puedo pasarla al lunes 28 a las 10:00 o a las 11:00.',
      'Su cita actual es el lunes 28 a las 13:00; puedo pasarla a las 10:00.',
    ]);
    casos(en(PARA_MOVER), 'detalle_distinto', [
      'Her current appointment is at 10:30; I can move it to 10:00 or 11:00 on Monday.',
    ]);
    casos(PARA_MOVER, null, [
      'Su hora actual es a las 13:00; puedo pasarla al lunes 28 a las 10:00 o a las 10:30.',
      'Ahora la tiene mañana a las 13:00 y puedo moverla al lunes 28 a las 10:30.',
      'La que ya tiene es mañana a las 13:00; el lunes 28 tengo 10:00, 10:15 y 10:30.',
      'Usted tiene la cita de Nuria mañana a las 13:00; ¿la paso al lunes 28 a las 10:30?',
    ]);
    casos(en(PARA_MOVER), null, [
      "Her current appointment is tomorrow at 13:00. I've found slots on Monday 28 at 10:00, 10:30 and 11:00 to move it. Which one?",
      'She is currently booked for tomorrow at 13:00; Monday 28 at 10:30 is free.',
    ]);
  });

  it('VD-04: el día y la hora de la cita que se mueve no son un hueco', () => {
    const LAURA = 'Laura Prueba Asistente';
    const horas = ['11:15', '11:30', '11:45', '12:00', '12:15', '12:30'];
    const deLaura = ronda({
      herramientas: ['agenda', 'buscar_huecos'],
      tarjetas: [
        filas([{ cliente: LAURA, fecha: 'mañana', hora: '09:00' }]),
        tarjetaDeHuecos('mañana', 'jueves 24 de diciembre', horas, P),
      ],
      agendas: [
        agenda({ cliente: LAURA, desde: '2026-12-24', hasta: '2026-12-24' }),
      ],
      busquedas: [
        busqueda(
          {
            desde: '2026-12-24',
            hasta: '2027-01-06',
            profesional: 'cualquiera',
            hora_preferida: '12:00',
          },
          '2026-12-24',
          horas,
          P,
          {
            para_mover: 'c1',
            cita_actual: {
              dia: '2026-12-24',
              dia_texto: 'mañana',
              hora: '09:00',
              profesional: P,
            },
            mas_huecos_ese_dia: 3,
          },
        ),
      ],
    });
    casos(deLaura, null, [
      'He encontrado huecos para mover la cita de Laura Prueba Asistente de mañana a las 09:00. A las 12:00 está libre con Paula Gomez. ¿La muevo a esa hora?',
      'La cita de Laura Prueba Asistente es mañana a las 09:00 con Paula Gomez. Hay hueco a las 12:00 con Paula Gomez. ¿Te la paso a esa hora?',
      'Su cita de mañana a las 09:00 se puede mover a las 12:00 con Paula Gomez. ¿La muevo?',
      'Puedo mover la cita de Laura de las 09:00 a las 12:00 de mañana con Paula Gomez. ¿La muevo?',
    ]);
    casos(PARA_MOVER, 'detalle_distinto', [
      'He encontrado huecos para mover la cita de Nuria de mañana a las 10:00. El lunes 28 a las 12:00 está libre con Paula.',
      'Para mover la cita de Nuria tengo hueco el lunes 28 a las 12:00.',
    ]);
    /* La nota dice cuál es la cita que se mueve. */
    expect(
      nota(
        'Para mover la cita de Nuria tengo hueco el lunes 28 a las 12:00.',
        PARA_MOVER,
      ).n,
    ).toContain('La cita que se mueve está ahora mañana a las 13:00');
  });

  /* ── El servicio, el precio y lo que dura ─────────────────── */
  const HORAS_TARDE = ['16:15', '16:30', '16:45', '17:00', '17:15', '17:30'];
  const DE_CORTE = ronda({
    herramientas: ['buscar_huecos'],
    tarjetas: [
      tarjetaDeHuecos('el martes 29', 'martes 29 de diciembre', HORAS_TARDE, P),
    ],
    busquedas: [
      busqueda(
        {
          desde: '2026-12-29',
          hasta: '2026-12-29',
          profesional: 'cualquiera',
          franja: 'tarde',
        },
        '2026-12-29',
        HORAS_TARDE,
        P,
        {
          servicio: 'Corte de pelo',
          precio: '18 €',
          duracion: '30 min',
          mas_huecos_ese_dia: 4,
        },
      ),
    ],
  });

  it('VD-07: el servicio, el precio y la duración de los huecos son los de la búsqueda', () => {
    casos(DE_CORTE, 'detalle_distinto', [
      'Para el martes 29 de diciembre, hay disponibilidad para un masaje relajante con Paula Gomez a las siguientes horas: 16:15, 16:30, 16:45, 17:00, 17:15 y 17:30. El precio es de 45 € y la duración es de 1 hora.',
      'El martes 29 tengo huecos a las 16:15, 16:30 y 16:45 con Paula Gomez. El precio es de 45 € y la duración es de 1 hora.',
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. Cuesta 25 €.',
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. Dura una hora.',
      'El martes 29 hay huecos para manicura a las 16:15 y 16:30 con Paula Gomez.',
    ]);
    casos(en(DE_CORTE), 'detalle_distinto', [
      'On Tuesday 29 I have slots for a massage at 16:15 and 16:30 with Paula Gomez.',
      'On Tuesday 29 I have slots at 16:15 and 16:30 with Paula Gomez. It costs €40 and takes an hour.',
    ]);
    casos(DE_CORTE, null, [
      'El martes 29 tengo huecos para un corte de pelo con Paula Gomez a las 16:15, 16:30 y 16:45. Cuesta 18 € y dura 30 minutos.',
      'El martes 29 tengo huecos a las 16:15, 16:30 y 16:45 con Paula Gomez. El precio es de 18 € y la duración es de media hora.',
      'Tiene huecos para corte de pelo el martes 29 a las 16:15 y 16:30 con Paula Gomez. El servicio cuesta 18 € y dura 30 min.',
      /* De otro servicio no se sabe: pudo salir antes. */
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. El masaje cuesta 45 €.',
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. Si prefieres un masaje, cuesta 45 € y dura una hora.',
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. ¿Te interesa también el masaje? Cuesta 45 € y dura una hora.',
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez; el corte dura 30 min y la espera es corta.',
      'El martes 29 tengo huecos para corte y lavado a las 16:15 y 16:30 con Paula Gomez.',
      'Tengo hueco el martes 29 a las 16:15 con Paula Gomez (corte de pelo, 18 €, 30 min).',
    ]);
    casos(en(DE_CORTE), null, [
      'On Tuesday 29 I have slots for a haircut with Paula Gomez at 16:15, 16:30 and 16:45. It costs €18 and takes 30 minutes.',
    ]);
    /* Con ver_negocio en el turno, el precio puede ser de otro servicio. */
    const conElNegocio = ronda({
      ...DE_CORTE,
      herramientas: ['buscar_huecos', 'ver_negocio'],
      resultados: undefined,
    });
    casos(conElNegocio, null, [
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. Cuesta 25 €.',
    ]);
    expect(
      nota(
        'El martes 29 hay huecos para manicura a las 16:15 y 16:30 con Paula Gomez.',
        DE_CORTE,
      ).n,
    ).toContain(
      'los huecos de este turno son de «Corte de pelo» (18 €, 30 min)',
    );
  });

  /* ── Las citas de un cliente ──────────────────────────────── */
  const ELENA = 'Elena Soto';
  const AGENDA_ELENA = ronda({
    herramientas: ['agenda'],
    tarjetas: [
      filas([
        {
          cliente: ELENA,
          fecha: 'el miércoles 30 de diciembre',
          hora: '17:00',
          servicio: 'Manicura semipermanente',
        },
      ]),
    ],
    agendas: [
      agenda({ cliente: ELENA, desde: '2026-12-23', hasta: '2027-01-05' }),
    ],
  });
  const NURIA = 'Nuria Lopez';
  const AGENDA_NURIA = ronda({
    herramientas: ['agenda'],
    tarjetas: [
      filas([
        { cliente: NURIA, fecha: 'mañana', hora: '13:00' },
        {
          cliente: NURIA,
          fecha: 'el martes 29',
          hora: '12:00',
          profesional: I,
        },
        {
          cliente: NURIA,
          fecha: 'el miércoles 30 de diciembre',
          hora: '18:00',
        },
      ]),
    ],
    agendas: [
      agenda({ cliente: NURIA, desde: '2026-12-23', hasta: '2027-01-05' }),
    ],
  });
  const AGENDA_DAVID = ronda({
    herramientas: ['agenda'],
    tarjetas: [
      filas([{ cliente: 'David Ortiz', fecha: 'el martes 29', hora: '11:00' }]),
    ],
    agendas: [
      agenda({
        cliente: 'David Ortiz',
        desde: '2026-12-23',
        hasta: '2026-12-29',
      }),
    ],
  });
  const DE_UN_DIA = ronda({
    herramientas: ['agenda'],
    agendas: [agenda({ desde: '2026-12-24', hasta: '2026-12-24' })],
  });

  it('RF-02: «no tiene citas» con una agenda que enseña lo contrario salta', () => {
    casos(AGENDA_ELENA, 'detalle_distinto', [
      'Elena no tiene citas el miércoles 30.',
      'Elena Soto no tiene citas en los próximos días.',
      'Elena no tiene ninguna cita.',
    ]);
    casos(en(AGENDA_ELENA), 'detalle_distinto', [
      'Elena has no appointments on Wednesday 30.',
    ]);
    casos(AGENDA_NURIA, 'detalle_distinto', [
      'La única cita de Nuria es la de mañana a las 13:00.',
    ]);
    casos(en(AGENDA_NURIA), 'detalle_distinto', [
      "Nuria's only appointment is tomorrow at 13:00.",
    ]);
    expect(
      nota('Elena no tiene citas el miércoles 30.', AGENDA_ELENA).n,
    ).toContain(
      'la tarjeta de la agenda de este turno enseña la cita de «Elena Soto» el miércoles 30 de diciembre a las 17:00',
    );
    /* Lo que cuadra con la tarjeta (tú, usted e inglés). */
    casos(AGENDA_ELENA, null, [
      'Elena no tiene citas el jueves 24.',
      'Elena no tiene citas esta semana; su próxima cita es el miércoles 30 a las 17:00.',
      'Elena no tiene citas hoy ni mañana.',
      'Elena solo tiene una cita: el miércoles 30 a las 17:00.',
      'La única cita de Elena es el miércoles 30 a las 17:00.',
      'No, no tiene citas ese día.',
      'Elena no tiene citas canceladas.',
      'Elena no tiene citas con Lucía.',
      'Elena no tiene más citas aparte de la del miércoles 30 a las 17:00.',
      'Elena no tiene citas el jueves y su próxima cita es el miércoles 30 a las 17:00.',
      'Elena no tiene citas de corte; tiene una manicura el miércoles 30 a las 17:00.',
    ]);
    casos(en(AGENDA_ELENA), null, [
      'Elena has no appointments on Thursday; her next one is on Wednesday 30 at 17:00.',
      "Elena doesn't have any appointments this week; her next appointment is Wednesday 30 December at 17:00.",
    ]);
    casos(AGENDA_NURIA, null, [
      'La única cita de Nuria mañana es a las 13:00.',
      'Nuria solo tiene una cita esta semana: mañana a las 13:00.',
      'Nuria no tiene citas el lunes 28.',
      'Nuria no tiene más citas este año aparte de estas tres.',
    ]);
  });

  it('RF-02 y VD-02: «no tiene citas ese día; su próxima es…» pasa con la agenda que la enseña', () => {
    const conSuProxima = ronda({
      herramientas: ['agenda'],
      tarjetas: [
        filas([{ cliente: ELENA, fecha: 'el lunes 28', hora: '10:00' }]),
      ],
      agendas: [
        agenda({ cliente: ELENA, desde: '2026-12-23', hasta: '2026-12-28' }),
      ],
    });
    casos(conSuProxima, null, [
      'Elena no tiene citas el jueves; su próxima cita es el lunes 28 a las 10:00.',
      'No tiene citas el jueves 24. Su próxima cita es el lunes 28 a las 10:00.',
      'No tiene citas el jueves y su próxima cita es el lunes 28 a las 10:00.',
      'Elena no tiene ninguna cita el jueves; la siguiente es el lunes 28 a las 10:00.',
      'Usted no tiene ninguna cita de Elena el jueves; su próxima es el lunes 28 a las 10:00.',
    ]);
    casos(en(conSuProxima), null, [
      'She has no appointments on Thursday; her next appointment is Monday 28 at 10:00.',
      "Elena doesn't have any appointments on Thursday, but she has one on Monday 28 at 10:00.",
    ]);
  });

  it('RF-02: «no la encuentro» solo vale en su frase y tras una búsqueda de cliente sin nada', () => {
    const conBusqueda = ronda({
      ...AGENDA_DAVID,
      herramientas: ['agenda', 'buscar_cliente'],
      resultados: undefined,
    });
    for (const r of [AGENDA_DAVID, conBusqueda]) {
      casos(r, 'agenda_de_otro_cliente', [
        'Elena no tiene citas esta semana: no la encuentro en la agenda.',
        'Elena no tiene citas esta semana. No encuentro a nadie con ese nombre en la agenda.',
      ]);
      casos(en(r), 'agenda_de_otro_cliente', [
        "Elena Soto has no appointments this week; I couldn't find her in the schedule.",
      ]);
    }
    const sinFicha = ronda({ herramientas: ['buscar_cliente'] });
    casos(sinFicha, null, [
      'No encuentro a Elena Soto entre tus clientes, así que no tiene citas. ¿La doy de alta?',
      'Elena Soto es clienta nueva: no tiene citas todavía.',
    ]);
    casos(en(sinFicha), null, [
      "I couldn't find Elena Soto, so she has no appointments here. Shall I add her?",
    ]);
  });

  it('RF-02: las otras formas de negar las citas de un cliente', () => {
    casos(AGENDA_DAVID, 'agenda_de_otro_cliente', [
      'Elena tampoco tiene ninguna cita estos días.',
      'Elena no tiene nada programado esta semana.',
      'Elena no tiene próximas citas.',
      'A Elena no le queda ninguna cita esta semana.',
      'Elena está libre toda la semana, no tiene citas.',
    ]);
    casos(en(AGENDA_DAVID), 'agenda_de_otro_cliente', [
      'Elena has nothing booked this week.',
      "There's nothing booked for Elena this week.",
      'No upcoming appointments for Elena Soto.',
      "Elena doesn't have anything scheduled.",
    ]);
    casos(NADA_HOY, 'agenda_sin_mirar', [
      'Elena no tiene nada programado esta semana.',
      'Elena no tiene próximas citas.',
    ]);
    casos(en(NADA_HOY), 'agenda_sin_mirar', [
      'Elena has nothing booked this week.',
    ]);
    const vacia = ronda({
      herramientas: ['agenda'],
      agendas: [
        agenda({ cliente: ELENA, desde: '2026-12-23', hasta: '2027-01-05' }),
      ],
    });
    casos(vacia, null, [
      'Elena no tiene nada programado esta semana.',
      'Elena no tiene citas la semana que viene.',
      'Todavía no tiene ninguna cita esta semana.',
    ]);
    casos(en(vacia), null, [
      'Elena has nothing booked this week.',
      'No upcoming appointments for Elena Soto.',
    ]);
  });

  it('VS-04: «esta semana», «la semana que viene» o «los próximos días» exigen una agenda de ese tramo', () => {
    casos(DE_UN_DIA, 'agenda_sin_mirar', [
      'Elena no tiene citas esta semana.',
      'Elena no tiene ninguna cita en los próximos días.',
    ]);
    casos(en(DE_UN_DIA), 'agenda_sin_mirar', [
      'Elena has no upcoming appointments.',
    ]);
    const deSuSede = (desde: string, hasta: string) =>
      ronda({
        herramientas: ['agenda'],
        agendas: [
          agenda({
            cliente: ELENA,
            desde,
            hasta,
            solo_tu_sede: true,
            sedes: ['Demo Centro'],
          }),
        ],
      });
    casos(deSuSede('2026-12-23', '2026-12-24'), 'agenda_sin_mirar', [
      'Elena no tiene citas en tu sede esta semana.',
      'Elena no tiene citas en tu sede la semana que viene.',
    ]);
    casos(deSuSede('2026-12-23', '2026-12-23'), 'agenda_sin_mirar', [
      'Elena no tiene citas en tu sede en los próximos días.',
    ]);
    casos(en(deSuSede('2026-12-23', '2026-12-24')), 'agenda_sin_mirar', [
      'Elena has no appointments at your branch this week.',
    ]);
    casos(deSuSede('2026-12-23', '2026-12-24'), null, [
      'Elena no tiene citas en tu sede hoy ni mañana.',
    ]);
    expect(nota('Elena no tiene citas esta semana.', DE_UN_DIA).n).toContain(
      'mira su agenda sin fecha: 14 días',
    );
  });

  /* ── La agenda copiada cita a cita ────────────────────────── */
  it('VN-05: una lista de citas que no cuadra con su tarjeta (sede, día, la profesional por el cliente)', () => {
    const fila = (
      cli: string,
      fecha: string,
      hora: string,
      sede: string,
      profesional: string,
      estado: string,
    ) => ({ cliente: cli, fecha, hora, sede, profesional, estado });
    const DOS_DIAS = ronda({
      herramientas: ['agenda'],
      tarjetas: [
        filas([
          fila('Jorge Pena', 'hoy', '10:00', 'Demo Playa', I, 'Cancelada'),
          fila(
            'Marta Reyes',
            'hoy',
            '10:30',
            'Demo Centro',
            'Marco Ruiz',
            'Cancelada',
          ),
          fila(
            'Clienta Dos Asistente',
            'hoy',
            '12:00',
            'Demo Playa',
            P,
            'Cancelada',
          ),
          fila(
            'Cliente Prueba Asistente',
            'hoy',
            '12:00',
            'Demo Centro',
            L,
            'Cancelada',
          ),
          fila(ELENA, 'mañana', '09:00', 'Demo Playa', I, 'Pendiente'),
          fila(
            'Hugo Serrano',
            'mañana',
            '09:00',
            'Demo Centro',
            'Marco Ruiz',
            'Pendiente',
          ),
          fila(
            'Laura Prueba Asistente',
            'mañana',
            '12:00',
            'Demo Playa',
            P,
            'Pendiente',
          ),
        ]),
      ],
      agendas: [
        agenda({
          desde: '2026-12-23',
          hasta: '2026-12-24',
          sedes: ['Demo Centro', 'Demo Playa'],
        }),
      ],
    });
    casos(DOS_DIAS, 'detalle_distinto', [
      'Hoy: Demo Playa: 10:00: Corte de pelo con Jorge Pena (Cancelada). Demo Centro: 10:30: Corte de pelo con Marta Reyes (Cancelada), 12:00: Tratamiento facial con Cliente Prueba Asistente (Cancelada) y 12:00: Manicura con Clienta Dos Asistente (Cancelada).',
      'Mañana: Demo Playa: 09:00: Manicura con Elena Soto (Pendiente). Demo Centro: 09:00: Pedicura con Hugo Serrano (Pendiente) y 12:00: Corte de pelo con Paula Gomez (Pendiente).',
      'Mañana: 09:00: Manicura con Elena Soto (Pendiente), 09:00: Pedicura con Hugo Serrano (Pendiente) y 12:00: Corte con Laura Prueba Asistente (Cancelada).',
    ]);
    expect(
      nota(
        'Mañana: Demo Playa: 09:00: Manicura con Elena Soto (Pendiente). Demo Centro: 09:00: Pedicura con Hugo Serrano (Pendiente) y 12:00: Corte de pelo con Paula Gomez (Pendiente).',
        DOS_DIAS,
      ).n,
    ).toContain(
      '«Paula Gomez» es la profesional de la cita de las 12:00, no la clienta: esa cita es de «Laura Prueba Asistente», mañana en Demo Playa',
    );
    casos(DOS_DIAS, null, [
      'Hoy: Demo Playa: 10:00: Corte de pelo con Jorge Pena (Cancelada) y 12:00: Manicura con Clienta Dos Asistente (Cancelada). Demo Centro: 10:30: Corte de pelo con Marta Reyes (Cancelada) y 12:00: Tratamiento facial con Cliente Prueba Asistente (Cancelada).',
      'Mañana en Demo Playa: 09:00: manicura con Elena Soto, 12:00: corte con Laura Prueba Asistente. En Demo Centro: 09:00: pedicura con Hugo Serrano.',
      'Hoy hay 4 citas, todas canceladas; mañana 3, pendientes. Te las enseño abajo.',
      'Mañana tienes: Elena Soto: 09:00 manicura con Ivan Torres, Hugo Serrano: 09:00 pedicura con Marco Ruiz y Laura Prueba Asistente: 12:00 corte con Paula Gomez.',
    ]);
    casos(en(DOS_DIAS), null, [
      'Tomorrow: Demo Playa: 09:00: Manicure with Elena Soto (Pending), 12:00: Haircut with Laura Prueba Asistente (Pending). Demo Centro: 09:00: Pedicure with Hugo Serrano (Pending).',
    ]);
  });

  /* ── Confirmar ────────────────────────────────────────────── */
  it('VS-03: con un cambio pendiente, «¿La confirmas?» para otra hora salta (y el texto fijo dice lo pendiente)', () => {
    const horas = ['09:45', '10:00', '10:15', '10:30', '10:45', '11:00'];
    const pendiente = ronda({
      herramientas: ['buscar_huecos'],
      tarjetas: [
        tarjetaDeHuecos(
          'el jueves 31 de diciembre',
          'jueves 31 de diciembre',
          horas,
          L,
        ),
      ],
      pendiente: {
        tipo: 'CAMBIO',
        clienteNombre: ELENA,
        ...detallesDePropuesta({
          tipo: 'CAMBIO',
          cambio: {
            nuevo: { dia: '2026-12-31', hora: '10:00', profesional: L },
          },
        }),
      },
    });
    casos(pendiente, 'detalle_distinto', [
      'He encontrado huecos disponibles para mover la cita de Elena Soto. Puede ser el jueves 31 de diciembre a las 10:30 con Lucía Fernández.\n\n¿La confirmas?',
      'He preparado el cambio de la cita de Elena Soto al jueves 31 a las 10:30. ¿La confirmas?',
      'Lucía también tiene libre a las 10:30. ¿Lo confirmas?',
      'Puede ser el viernes 1 a las 10:00 con Lucía. ¿Lo confirma?',
    ]);
    casos(en(pendiente), 'detalle_distinto', [
      'Lucía is also free at 10:30. Shall I confirm it?',
    ]);
    casos(pendiente, null, [
      'Tienes pendiente el cambio de Elena al jueves 31 a las 10:00. ¿Lo confirmas?',
      'La propuesta sigue siendo a las 10:00 con Lucía. ¿La confirma usted?',
      'A las 10:30 también está libre. ¿Confirmas el cambio a las 10:00 o prefieres que prepare el de las 10:30?',
      'A las 10:30 está libre con Lucía. ¿Quieres que prepare el cambio a esa hora?',
    ]);
    casos(en(pendiente), null, [
      'The pending change is Thursday 31 at 10:00 with Lucía. Shall I confirm it?',
    ]);
    /* Sin el día ni la hora de lo pendiente, como antes. */
    casos(
      ronda({
        ...pendiente,
        pendiente: { tipo: 'CAMBIO', clienteNombre: ELENA },
      }),
      null,
      [
        'Puede ser el jueves 31 de diciembre a las 10:30 con Lucía. ¿La confirmas?',
      ],
    );
    const texto = 'Lucía también tiene libre a las 10:30. ¿Lo confirmas?';
    const { n, fijo } = nota(texto, pendiente);
    expect(n).toContain('lo pendiente es el cambio el 2026-12-31 a las 10:00');
    expect(n).toContain('No llames a confirmar en esta revisión');
    expect(fijo).toBe(
      'Lo pendiente de tu visto bueno sigue siendo el cambio para el jueves 31 de diciembre a las 10:00 con Lucia Fernandez. Si quieres otra hora, dímela y lo preparo.',
    );
    expect(tipo(fijo, pendiente)).toBeNull();
    const fijoEn = nota(
      'Lucía is also free at 10:30. Shall I confirm it?',
      en(pendiente),
    ).fijo;
    expect(fijoEn).toMatch(/\bI'll\b/);
    expect(tipo(fijoEn, en(pendiente))).toBeNull();
    expect(
      detallesDePropuesta({
        tipo: 'RESERVA',
        reserva: {
          dia: '2026-12-28',
          hora: '10:30',
          tramo: { profesional: I },
        },
      }),
    ).toEqual({ fecha: '2026-12-28', hora: '10:30', profesional: I });
    expect(
      detallesDePropuesta({
        tipo: 'CANCELACION',
        cita: {
          fecha: 'el miércoles 30 de diciembre',
          hora: '17:00',
          profesional: P,
        },
      }),
    ).toEqual({
      fecha: 'el miércoles 30 de diciembre',
      hora: '17:00',
      profesional: P,
    });
    expect(detallesDePropuesta({ tipo: 'ALTA_CLIENTE' })).toEqual({});
    expect(detallesDePropuesta(null)).toEqual({});
  });

  it('RF-08: tras un alta o una cancelación, «¿Confirmo la cita…?» sin nada preparado salta', () => {
    const MJ = 'María José Reprueba';
    const ALTA = ronda({
      herramientas: ['confirmar'],
      ejecutada: { tipo: 'ALTA_CLIENTE', clienteNombre: MJ },
      tarjetas: [
        {
          tipo: 'cliente_creado',
          cliente: cliente(MJ),
          texto: 'Cliente dado de alta.',
        },
      ],
    });
    const RESERVADA_NURIA = ronda({
      herramientas: ['confirmar'],
      ejecutada: { tipo: 'RESERVA', clienteNombre: NURIA },
      tarjetas: [confirmada(NURIA)],
    });
    const CANCELADA_ELENA = ronda({
      herramientas: ['confirmar'],
      ejecutada: { tipo: 'CANCELACION', clienteNombre: ELENA },
      tarjetas: [cancelada(ELENA)],
    });
    casos(ALTA, 'pide_confirmar_sin_propuesta', [
      'He dado de alta a María José. ¿Confirmo la cita del lunes 28 a las 10:30?',
      'He dado de alta a María José. ¿Quieres que confirme su cita para mañana a las 11:00?',
      'Ya está registrada. Pulsa Confirmar para reservarle mañana a las 11:00.',
      'María José ya está dada de alta. Ya puedes confirmar su reserva del lunes 28 a las 10:30.',
    ]);
    casos(en(ALTA), 'pide_confirmar_sin_propuesta', [
      'María José is now a client. Shall I confirm her appointment for tomorrow at 11:00?',
      'María José is now a client. You can now confirm her booking for Monday 28 at 10:30.',
    ]);
    casos(RESERVADA_NURIA, 'pide_confirmar_sin_propuesta', [
      'Listo, reservada la cita de Nuria. ¿Confirmas también la de Sergio el lunes?',
    ]);
    casos(CANCELADA_ELENA, 'pide_confirmar_sin_propuesta', [
      'He cancelado la cita de Elena. ¿Confirmo la nueva cita del viernes?',
      'He cancelado la cita de Elena. ¿Confirmo la cita del viernes?',
    ]);
    /* Lo que sí se puede pedir (tú, usted e inglés). */
    casos(ALTA, null, [
      'He dado de alta a María José. ¿Le busco un hueco para su primera cita?',
      'He dado de alta a María José. ¿Quiere que le busque cita?',
    ]);
    casos(RESERVADA_NURIA, null, [
      'Listo, reservada la cita de Nuria. ¿Te confirmo la cita por WhatsApp?',
    ]);
    casos(CANCELADA_ELENA, null, [
      'He cancelado la cita de Elena. ¿Quieres que te busque otra?',
    ]);
    const PROPONE = ronda({
      herramientas: ['buscar_huecos', 'preparar_reserva'],
      tarjetas: [resumen('Sergio Blanco')],
      pendiente: { tipo: 'RESERVA', clienteNombre: 'Sergio Blanco' },
    });
    casos(PROPONE, null, [
      'Te propongo la cita de Sergio el viernes 25 a las 10:00 con Lucía. ¿La confirmas?',
      'Tienes la reserva de Sergio preparada. Ya puedes confirmarla con el botón.',
      'He preparado la reserva de Sergio. Pulsa Confirmar para reservarla.',
      '¿Confirmas la nueva cita de Sergio?',
    ]);
    casos(en(PROPONE), null, [
      "I've prepared Sergio's booking for Friday 25 at 10:00. You can confirm it with the button.",
      'Shall I confirm the appointment for Sergio on Friday 25 at 10:00?',
    ]);
  });

  it('RF-11: muchas «¿» sin cerrar no hacen lento el filtro (4.000 caracteres)', () => {
    const largo = (trozo: string) =>
      trozo.repeat(Math.ceil(4000 / trozo.length)).slice(0, 4000);
    for (const [texto, r] of [
      [largo('¿reserva '), PROPONE_RESERVA],
      [largo('¿confirm '), NADA_HOY],
      [largo('12:00: Corte de pelo con '), AGENDA_NURIA],
      [largo('Elena no tiene citas esta semana; '), AGENDA_ELENA],
      [largo('Puede ser el jueves 31 a las 10:30. ¿La confirmas? '), NADA_HOY],
    ] as Array<[string, RespaldoNegocio]>) {
      const inicio = process.hrtime.bigint();
      afirmacionNegocioSinRespaldo(texto, r);
      const ms = Number(process.hrtime.bigint() - inicio) / 1e6;
      expect([texto.slice(0, 20), ms < 150]).toEqual([
        texto.slice(0, 20),
        true,
      ]);
    }
  });

  /* ── Lo que ya saltaba sin razón ──────────────────────────── */
  it("lo que el filtro de antes marcaba sin razón ya pasa, y «There's no slot…» se detecta", () => {
    const ALTA_ANA = ronda({
      herramientas: ['confirmar'],
      ejecutada: { tipo: 'ALTA_CLIENTE', clienteNombre: ANA },
      tarjetas: [
        {
          tipo: 'cliente_creado',
          cliente: cliente(ANA),
          texto: 'Cliente dado de alta.',
        },
      ],
    });
    casos(ALTA_ANA, null, ['Todavía no tiene ninguna cita: ¿le busco hueco?']);
    casos(AGENDA_NURIA, null, [
      'Nuria también tiene cita el martes 29 a las 12:00.',
      'Nuria tiene cita mañana a las 13:00. También tiene cita el martes 29 a las 12:00.',
    ]);
    const PROPONE_CAMBIO = ronda({
      herramientas: ['agenda', 'buscar_huecos', 'preparar_cambio'],
      pendiente: { tipo: 'CAMBIO', clienteNombre: NURIA },
      tarjetas: [
        {
          tipo: 'cambio',
          propuesta: 'p3',
          cliente: cliente(NURIA),
          servicio: 'Corte de pelo',
          sede: 'Demo Playa',
          antes: { fecha: 'mañana', hora: '13:00', profesional: P },
          despues: { fecha: 'el lunes 28', hora: '10:30', profesional: P },
        } as TarjetaNegocio,
      ],
    });
    casos(PROPONE_CAMBIO, null, [
      'Ahora tiene cita mañana a las 13:00 y pasaría al lunes 28 a las 10:30. ¿Lo confirmo?',
      'Nuria ahora tiene cita mañana a las 13:00 con Paula; pasaría al lunes 28 a las 10:30. ¿Lo confirmo?',
    ]);
    casos(en(NADA_HOY), 'sin_buscar_huecos', [
      "There's no slot at 11:00 tomorrow.",
    ]);
  });

  /* ── Sin falsos positivos nuevos ──────────────────────────── */
  it('RF-02: lo que acota la negación y el filtro no sabe leer no salta', () => {
    casos(AGENDA_ELENA, null, [
      'Elena no tiene citas en enero.',
      'Elena no tiene citas por la mañana.',
      'Elena no tiene citas antes del miércoles.',
      'Elena no tiene citas hasta el miércoles 30.',
      'Elena no tiene citas después del miércoles 30.',
      'Elena no tiene citas en Navidad.',
      'Elena no tiene citas el año que viene.',
      'Elena no tiene citas en Demo Centro.',
      /* Con la hora y sin el día, el día lo puso la pregunta. */
      'Elena no tiene citas a las 17:00.',
      'Elena no tiene citas el miércoles 30 a las 10:00.',
      'Elena no tiene citas, solo una manicura el miércoles 30 a las 17:00.',
      'Elena no tiene citas salvo la del miércoles 30.',
      'No, Elena no tiene cita el jueves, la tiene el miércoles 30 a las 17:00.',
      'Elena no tiene citas el jueves sino el miércoles 30 a las 17:00.',
    ]);
    casos(en(AGENDA_ELENA), null, [
      'Elena has no appointments in January.',
      'Elena has no appointments on Christmas Day.',
      'Elena has no appointments except the one on Wednesday 30 at 17:00.',
    ]);
    /* Lo que sí se lee sigue saltando. */
    casos(AGENDA_ELENA, 'detalle_distinto', [
      'Elena no tiene citas el miércoles 30 a las 17:00.',
      'Elena no tiene citas el 30 de diciembre.',
      'Buenas tardes. Elena no tiene citas el miércoles 30.',
    ]);
  });

  it('VD-07: el total de varios servicios y un rango de minutos no saltan', () => {
    casos(DE_CORTE, null, [
      'Para los dos cortes del martes 29 tengo a las 16:15 y a las 16:45 con Paula Gomez; en total son 36 €.',
      'Los dos cortes suman 36 €: tengo a las 16:15 y a las 16:45 con Paula Gomez el martes 29.',
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. El corte de pelo dura unos 30-45 minutos.',
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. Dura entre 30 y 45 minutos.',
    ]);
    casos(en(DE_CORTE), null, [
      'Paula Gomez has 16:15 and 16:30 free on Tuesday 29. It usually takes 30 to 45 minutes.',
    ]);
    /* Sin decir que son varios, el doble sigue sin ser su precio. */
    casos(DE_CORTE, 'detalle_distinto', [
      'El martes 29 tengo huecos a las 16:15 y 16:30 con Paula Gomez. Cuesta 36 €.',
    ]);
  });

  it('RF-08: «¿puedes confirmarme…?» y «ya puedes confirmarla cuando la prepare» no piden el botón', () => {
    const ALTA = ronda({
      herramientas: ['confirmar'],
      ejecutada: { tipo: 'ALTA_CLIENTE', clienteNombre: 'María José Reprueba' },
      tarjetas: [
        {
          tipo: 'cliente_creado',
          cliente: cliente('María José Reprueba'),
          texto: 'Cliente dado de alta.',
        },
      ],
    });
    casos(ALTA, null, [
      'María José ya está dada de alta. ¿Puedes confirmarme el día que quiere la cita?',
      'María José ya está dada de alta. ¿Me puede confirmar qué día quiere la cita?',
      'Ya está dada de alta. ¿Puedes confirmar con ella el día de la cita?',
      'Ya puedes confirmar la cita desde el botón de la tarjeta cuando la prepare.',
    ]);
    casos(ALTA, 'pide_confirmar_sin_propuesta', [
      'María José ya está dada de alta. Ya puedes confirmar su reserva del lunes 28 a las 10:30.',
    ]);
  });

  it('RF-05, RF-07 y RF-09: «already booked», «the only one with a slot» y «es la de las 10:30»', () => {
    casos(NADA_HOY, 'sin_buscar_huecos', [
      'Las 11:00 de mañana ya están pilladas.',
    ]);
    casos(en(NADA_HOY), 'sin_buscar_huecos', [
      '11:00 tomorrow is already booked.',
    ]);
    /* Tras reservar, o con «for Nuria» detrás, habla de esa reserva. */
    const reservada = ronda({
      herramientas: ['confirmar'],
      ejecutada: { tipo: 'RESERVA', clienteNombre: NURIA },
      tarjetas: [confirmada(NURIA)],
    });
    casos(en(reservada), null, [
      'Done! Friday at 10:00 is already booked.',
      'Done, 10:00 on Friday is already booked for Nuria.',
    ]);
    casos(en(soloConPaula({})), 'sin_buscar_huecos', [
      'Paula is the only one with a slot tomorrow at 9:00.',
    ]);
    casos(en(soloConPaula({ profesionales_del_servicio: [P, I] })), null, [
      'Paula is the only one who has a slot tomorrow at 9:00.',
    ]);
    casos(PARA_MOVER, 'detalle_distinto', [
      'La que ya tiene es la de las 10:30 de mañana; el lunes 28 tengo a las 10:00.',
    ]);
    casos(PARA_MOVER, null, [
      'Su cita actual es la de mañana a las 13:00; puedo pasarla al lunes 28 a las 10:00.',
      'La que ya tiene es la de Paula, mañana a las 13:00.',
    ]);
    casos(en(PARA_MOVER), null, [
      'Her current appointment is the one tomorrow at 13:00; Monday 28 at 10:30 is free.',
    ]);
  });
});

describe('cuarta ronda de arreglos del filtro (23/12)', () => {
  const HOY = '2026-12-22';
  const P = 'Paula Gomez';
  const L = 'Lucia Fernandez';
  const I = 'Ivan Torres';
  const NURIA = 'Nuria Lopez';
  const ELENA = 'Elena Soto';
  const SERGIO = 'Sergio Blanco';
  const DAVID = 'David Ortiz';
  const en = (r: RespaldoNegocio): RespaldoNegocio => ({ ...r, idioma: 'en' });
  const nota = (texto: string, r: RespaldoNegocio) => {
    const a = afirmacionNegocioSinRespaldo(texto, r);
    if (!a) throw new Error(`debía saltar: ${texto}`);
    return {
      n: notaDeRevisionNegocio(a, texto, r),
      fijo: textoNegocioSinRespaldo(a, r),
    };
  };
  /** Y lo que salta lleva un texto fijo que el filtro deja pasar. */
  const casos = (
    r: RespaldoNegocio,
    esperado: string | null,
    textos: string[],
  ) => {
    for (const texto of textos) {
      expect([texto, tipo(texto, r)]).toEqual([texto, esperado]);
      if (esperado) {
        expect([texto, tipo(nota(texto, r).fijo, r)]).toEqual([texto, null]);
      }
    }
  };
  /** Como lo arma el motor: con las listas y cómo acabó cada herramienta. */
  const ronda = (e: Partial<RespaldoNegocio> = {}): RespaldoNegocio =>
    escena({
      hoy: HOY,
      busquedas: [],
      agendas: [],
      ...e,
      resultados:
        e.resultados ??
        (e.herramientas ?? []).map((herramienta) => ({
          herramienta,
          ok: true,
        })),
    });
  const tarjetaDeHuecos = (
    fecha: string,
    titulo: string,
    horas: string[],
    prof: string | string[],
  ): TarjetaHuecos => ({
    tipo: 'huecos',
    titulo,
    fecha,
    sede: 'Demo Centro',
    servicio: 'Corte de pelo',
    huecos: horas.map((hora, i) => {
      const p = Array.isArray(prof) ? prof[i] : prof;
      return {
        ref: `h${i + 1}`,
        hora,
        profesional: p,
        texto: `${hora} con ${p}`,
      };
    }),
  });
  /** Los datos de buscar_huecos, como los devuelve la herramienta. */
  const busqueda = (o: {
    desde: string;
    hasta?: string;
    profesional?: string;
    hora_preferida?: string;
    dia?: string;
    horas?: string[];
    prof?: string | string[];
    mas?: number;
    extra?: Record<string, unknown>;
  }): BusquedaDeHuecos => {
    const buscado = {
      desde: o.desde,
      hasta: o.hasta ?? o.desde,
      profesional: o.profesional ?? 'cualquiera',
      ...(o.hora_preferida ? { hora_preferida: o.hora_preferida } : {}),
    };
    const horas = o.horas ?? [];
    const prof = o.prof ?? P;
    const delServicio = [P, L, I];
    const b = busquedaDeHuecosDe(
      horas.length === 0
        ? {
            huecos: [],
            dia_pedido: o.desde,
            buscado,
            profesionales_del_servicio: delServicio,
            ...o.extra,
          }
        : {
            sede: 'Demo Centro',
            servicio: 'Corte de pelo',
            dia: o.dia,
            dia_texto: 'x',
            dia_pedido: o.desde,
            dia_pedido_sin_hueco: o.dia !== o.desde ? o.desde : null,
            buscado,
            huecos: horas.map((hora, i) => ({
              ref: `h${i + 1}`,
              hora,
              profesional: Array.isArray(prof) ? prof[i] : prof,
              profesional_id: 1,
            })),
            mas_huecos_ese_dia: o.mas ?? 0,
            todas_las_opciones_del_dia: (o.mas ?? 0) === 0,
            profesionales_del_servicio: delServicio,
            otros_dias_con_hueco: [],
            precio: '18,00 €',
            duracion: '30 min',
            ...o.extra,
          },
    );
    if (!b) throw new Error('debía leer la búsqueda');
    return b;
  };
  const filas = (
    lista: Array<{
      cliente: string;
      fecha: string;
      hora: string;
      profesional?: string;
      servicio?: string;
      sede?: string;
      estado?: string;
    }>,
  ): TarjetaCitas => ({
    tipo: 'citas',
    citas: lista.map((x, i) => ({
      ref: `c${i + 1}`,
      id: 900 + i,
      servicio: x.servicio ?? 'Corte de pelo',
      sede: x.sede ?? 'Demo Centro',
      fecha: x.fecha,
      hora: x.hora,
      profesional: x.profesional ?? P,
      estado: x.estado ?? 'Pendiente',
      cliente: cliente(x.cliente, 40 + i),
      modificable: true,
    })),
  });
  const agenda = (mirado: Record<string, unknown>): AgendaMirada => {
    const a = agendaMiradaDe({
      desde: mirado.desde,
      hasta: mirado.hasta,
      mirado: {
        sedes: ['Demo Centro', 'Demo Playa'],
        profesional: 'todos',
        canceladas: 'no',
        tipo: 'citas',
        ...mirado,
      },
      citas: [],
    });
    if (!a) throw new Error('debía leer la agenda');
    return a;
  };

  /* ── Las escenas ────────────────────────────────────────── */
  const PREGUNTA = ronda();
  const INFO = ronda({ herramientas: ['ver_negocio'] });
  const MANANA = 'miércoles 23 de diciembre';
  const H_DIA = ['09:00', '10:30', '12:00', '13:30', '15:00', '16:30'];
  const P_DIA = [P, L, L, I, P, L];
  const DEL_DIA = {
    desde: '2026-12-23',
    hasta: '2027-01-05',
    dia: '2026-12-23',
    horas: H_DIA,
    prof: P_DIA,
    mas: 9,
  };
  /** Mañana con cualquiera: seis huecos y nueve más. */
  const HUECOS_DIA = ronda({
    herramientas: ['buscar_huecos'],
    tarjetas: [tarjetaDeHuecos('mañana', MANANA, H_DIA, P_DIA)],
    busquedas: [busqueda(DEL_DIA)],
  });
  /** Lo mismo, para una reserva nueva de Ana. */
  const RESERVA_ANA = ronda({
    herramientas: ['buscar_cliente', 'buscar_huecos'],
    tarjetas: [tarjetaDeHuecos('mañana', MANANA, H_DIA, P_DIA)],
    busquedas: [busqueda({ ...DEL_DIA, extra: { para_cliente: 'k1' } })],
  });
  const H_10 = ['09:30', '09:45', '10:15', '10:30', '10:45'];
  /** Mañana con Lucía cerca de las 10:00: las 10:30 están libres. */
  const HUECOS_HORA = ronda({
    herramientas: ['buscar_huecos'],
    tarjetas: [tarjetaDeHuecos('mañana', MANANA, H_10, L)],
    busquedas: [
      busqueda({
        desde: '2026-12-23',
        hasta: '2027-01-05',
        profesional: L,
        hora_preferida: '10:00',
        dia: '2026-12-23',
        horas: H_10,
        prof: L,
        mas: 6,
      }),
    ],
  });
  /** Solo mañana y solo con Lucía (o con Iván): nada. */
  const SIN_LUCIA = ronda({
    herramientas: ['buscar_huecos'],
    busquedas: [busqueda({ desde: '2026-12-23', profesional: L })],
  });
  const SIN_IVAN = ronda({
    herramientas: ['buscar_huecos'],
    busquedas: [busqueda({ desde: '2026-12-23', profesional: I })],
  });
  const H_I = ['11:15', '12:00', '12:30'];
  /** Pidió mover la cita de Nuria y se buscó como reserva nueva. */
  const PIDIO_MOVER = ronda({
    herramientas: ['agenda', 'buscar_huecos'],
    tarjetas: [
      tarjetaDeHuecos('el martes 29', 'martes 29 de diciembre', H_I, I),
      filas([{ cliente: NURIA, fecha: 'el martes 29', hora: '09:00' }]),
    ],
    agendas: [
      agenda({ cliente: NURIA, desde: '2026-12-22', hasta: '2027-01-04' }),
    ],
    busquedas: [
      busqueda({
        desde: '2026-12-29',
        hasta: '2027-01-11',
        profesional: I,
        dia: '2026-12-29',
        horas: H_I,
        prof: I,
        mas: 2,
        extra: { pidio_mover_una_cita: true },
      }),
    ],
  });
  const H_M = ['09:45', '10:00', '10:15', '10:30', '10:45', '11:00'];
  /** Para mover de verdad la cita de Nuria (mañana a las 13:00). */
  const PARA_MOVER = ronda({
    herramientas: ['agenda', 'buscar_huecos'],
    tarjetas: [tarjetaDeHuecos('el lunes 28', 'lunes 28 de diciembre', H_M, P)],
    busquedas: [
      busqueda({
        desde: '2026-12-28',
        hasta: '2027-01-10',
        hora_preferida: '10:30',
        dia: '2026-12-28',
        horas: H_M,
        prof: P,
        mas: 5,
        extra: {
          para_mover: 'c1',
          cita_actual: {
            dia: '2026-12-23',
            dia_texto: 'mañana',
            hora: '13:00',
            profesional: P,
          },
        },
      }),
    ],
  });
  const A_LAS_9 = ['09:00', '09:15'];
  const CON_IVAN_NADA = busqueda({
    desde: '2026-12-23',
    profesional: I,
    hora_preferida: '09:00',
  });
  const CON_CUALQUIERA = busqueda({
    desde: '2026-12-23',
    hasta: '2027-01-05',
    hora_preferida: '09:00',
    dia: '2026-12-23',
    horas: A_LAS_9,
    prof: P,
    mas: 3,
  });
  /** A las 9:00: con Iván nada, con cualquiera Paula; Lucía, sin mirar. */
  const IVAN_Y_CUALQUIERA = ronda({
    herramientas: ['buscar_huecos', 'buscar_huecos'],
    tarjetas: [tarjetaDeHuecos('mañana', MANANA, A_LAS_9, P)],
    busquedas: [CON_IVAN_NADA, CON_CUALQUIERA],
  });
  /** Y si también se miró a Lucía, «solo Paula» es verdad. */
  const SOLO_PAULA = ronda({
    herramientas: ['buscar_huecos', 'buscar_huecos', 'buscar_huecos'],
    tarjetas: [tarjetaDeHuecos('mañana', MANANA, A_LAS_9, P)],
    busquedas: [
      CON_IVAN_NADA,
      busqueda({
        desde: '2026-12-23',
        profesional: L,
        hora_preferida: '09:00',
      }),
      CON_CUALQUIERA,
    ],
  });
  const AGENDA_MANANA = ronda({
    herramientas: ['agenda'],
    tarjetas: [
      filas([
        {
          cliente: ANA,
          fecha: 'mañana',
          hora: '10:00',
          profesional: L,
          estado: 'Confirmada',
        },
        {
          cliente: SERGIO,
          fecha: 'mañana',
          hora: '11:30',
          servicio: 'Manicura semipermanente',
          sede: 'Demo Playa',
        },
        { cliente: NURIA, fecha: 'mañana', hora: '13:00' },
        {
          cliente: ELENA,
          fecha: 'mañana',
          hora: '17:00',
          profesional: L,
          servicio: 'Manicura semipermanente',
          sede: 'Demo Playa',
          estado: 'Cancelada',
        },
      ]),
    ],
    agendas: [agenda({ desde: '2026-12-23', hasta: '2026-12-23' })],
  });
  const CATORCE_DIAS = {
    desde: '2026-12-22',
    hasta: '2027-01-04',
    sin_fecha: 'los próximos 14 días',
  };
  const AGENDA_ELENA = ronda({
    herramientas: ['buscar_cliente', 'agenda'],
    tarjetas: [
      filas([
        {
          cliente: ELENA,
          fecha: 'el miércoles 30 de diciembre',
          hora: '17:00',
          profesional: L,
          servicio: 'Manicura semipermanente',
          sede: 'Demo Playa',
        },
      ]),
    ],
    agendas: [agenda({ cliente: ELENA, ...CATORCE_DIAS })],
  });
  const AGENDA_DAVID = ronda({
    herramientas: ['buscar_cliente', 'agenda'],
    agendas: [agenda({ cliente: DAVID, ...CATORCE_DIAS })],
  });
  /** Dos citas de Ana y nada preparado: «¿cuál de las dos?» (D1). */
  const DOS_DE_ANA = ronda({
    herramientas: ['buscar_cliente', 'agenda'],
    tarjetas: [
      filas([
        { cliente: ANA, fecha: 'el jueves 24', hora: '10:00' },
        { cliente: ANA, fecha: 'el lunes 28', hora: '17:00', profesional: L },
      ]),
    ],
    agendas: [agenda({ cliente: ANA, ...CATORCE_DIAS })],
  });
  /* Lo pendiente de antes, sin tarjeta en este turno. */
  const PEND_RESERVA = ronda({
    pendiente: {
      tipo: 'RESERVA',
      clienteNombre: ANA,
      ...detallesDePropuesta({
        tipo: 'RESERVA',
        reserva: {
          dia: '2026-12-23',
          hora: '10:00',
          tramo: { profesional: L },
        },
      }),
    },
  });
  const PEND_CAMBIO = ronda({
    pendiente: {
      tipo: 'CAMBIO',
      clienteNombre: NURIA,
      ...detallesDePropuesta({
        tipo: 'CAMBIO',
        cambio: { nuevo: { dia: '2026-12-28', hora: '10:30', profesional: P } },
      }),
    },
  });
  const CANCELA_ELENA = (fecha: string) =>
    detallesDePropuesta({
      tipo: 'CANCELACION',
      cita: { fecha, hora: '17:00', profesional: L },
    });
  const PEND_CANCELACION = ronda({
    pendiente: {
      tipo: 'CANCELACION',
      clienteNombre: ELENA,
      ...CANCELA_ELENA('el miércoles 30 de diciembre'),
    },
  });
  const PEND_RESERVA_HUECOS: RespaldoNegocio = {
    ...HUECOS_HORA,
    pendiente: PEND_RESERVA.pendiente,
  };

  it('R4F-01: «puedes confirmar» dicho como consejo o como pregunta no pide el botón', () => {
    casos(INFO, null, [
      'Desde el panel puedes confirmar las citas pendientes en la sección Agenda.',
      'Tus clientes pueden confirmar su cita desde el recordatorio que les llega por email.',
      'Sus clientes pueden confirmar la cita desde el enlace del recordatorio.',
      'Puede confirmar las citas pendientes desde la agenda del panel.',
      'Ya puedes confirmar las reservas desde el móvil con la app del panel.',
      'Las citas pendientes se confirman desde la Agenda del panel.',
    ]);
    casos(en(INFO), null, [
      'You can confirm pending appointments from the Calendar page in the panel.',
      'You can now confirm bookings from the mobile panel too.',
    ]);
    casos(PREGUNTA, null, [
      'Puedes confirmarlo con Ana y me dices qué hora le va mejor.',
      'Puede confirmarlo con la clienta y me lo dice.',
      'Puedes confirmarle a Ana por WhatsApp que la cita sigue en pie.',
      '¿Puedes confirmarme el día de la cita?',
      '¿Me puede confirmar el día?',
      '¿Puedes confirmar con ella el día que le va mejor?',
      'Confírmalo con la clienta y luego me dices.',
    ]);
    casos(en(PREGUNTA), null, [
      'You can confirm with Ana and let me know which time suits her.',
      'Once I find a slot, you can confirm the booking.',
    ]);
    casos(AGENDA_MANANA, null, [
      'Mañana tienes dos citas pendientes (Sergio y Nuria); puedes confirmarlas desde la agenda del panel.',
    ]);
    /* Con lo pendiente, «confírmala con el botón» va bien; sin nada, no. */
    casos(PEND_RESERVA, null, ['Ya puedes confirmarla con el botón.']);
    casos(en(PEND_RESERVA), null, ['You can confirm it with the button.']);
    casos(PREGUNTA, 'pide_confirmar_sin_propuesta', [
      'Ya puedes confirmarla con el botón.',
      'Ya puedes confirmar su reserva del lunes 28 a las 10:30.',
      'Ya puede confirmar su reserva del lunes 28 a las 10:30.',
      '¿Confirmas la reserva de Ana?',
    ]);
    casos(en(PREGUNTA), 'pide_confirmar_sin_propuesta', [
      'You can now confirm her booking for Monday 28 at 10:30.',
    ]);
  });

  it('R4F-02: «¿Me confirmas la de las 10:00 o la de las 17:00?» pregunta cuál, no pide el botón', () => {
    casos(DOS_DE_ANA, null, [
      'Ana tiene dos citas: el jueves 24 a las 10:00 y el lunes 28 a las 17:00. ¿Me confirmas la de las 10:00 o la de las 17:00?',
      '¿Me confirmas la de las 10:00 o la de las 17:00?',
      'Antes de preparar nada, ¿me confirmas la de las 17:00 con Lucía?',
      '¿Me confirmas la del jueves o la del lunes?',
    ]);
    casos(PREGUNTA, null, [
      '¿Me confirmas la de Ana López o la de Ana María Pérez?',
      '¿Quieres que mire si Ana confirmó la cita?',
    ]);
    /* «o confirmas la de las 10:00» es lo pendiente (D2), no otra hora. */
    casos(PEND_RESERVA_HUECOS, null, [
      'Lucía tiene libres las 9:45 y las 10:15. ¿Cambio la reserva de Ana a una de esas o confirmas la de las 10:00?',
      '¿La paso a las 10:15 o confirmas la de las 10:00?',
      'Lucía tiene libre también a las 10:15. ¿La cambio a esa hora o confirmo la de las 10:00?',
      '¿Prefieres moverla a las 10:30 o confirmo la de las 10:00?',
    ]);
    casos(PREGUNTA, 'pide_confirmar_sin_propuesta', [
      '¿Confirmas también la de Sergio?',
    ]);
  });

  it('R4F-03: «Ana puede pasar a las 10:30» en una reserva nueva no se toma por mover su cita', () => {
    casos(RESERVA_ANA, null, [
      'Mañana Ana puede pasar a las 10:30 con Lucía o a las 12:00. ¿Cuál prefieres?',
      'La clienta puede pasar a las 9:00 con Paula o a las 15:00. ¿Cuál le apunto?',
      'Ana podría pasar a las 13:30 con Iván o a las 15:00 con Paula.',
      'Ana puede pasar al salón a las 10:30 con Lucía.',
      'Mañana puede pasar a las 9:00 con Paula; es la primera hora libre.',
      'Ana puede pasarse a las 10:30 con Lucía.',
    ]);
    casos(HUECOS_DIA, null, [
      'Tu clienta puede pasar a las 12:00 con Lucía o a las 13:30 con Iván.',
    ]);
    /* Si pidió mover y se buscó como reserva nueva, sí salta. */
    casos(PIDIO_MOVER, 'detalle_distinto', [
      'Nuria puede pasar al martes 29 a las 11:15, 12:00 o 12:30 con Iván. ¿Cuál quieres?',
    ]);
  });

  it('R4F-04: «She’s fully booked» o «está completa» tras buscar solo con Lucía hablan de ella', () => {
    casos(en(SIN_LUCIA), null, [
      "She's fully booked tomorrow. Do you want me to look at Thursday?",
      'She is fully booked tomorrow. Shall I look at Thursday?',
      "She's booked up tomorrow, sorry.",
      'Her calendar is full tomorrow.',
      'She has no free slots tomorrow.',
    ]);
    casos(SIN_LUCIA, null, [
      'No, mañana está completa. ¿Miro el jueves?',
      'Mañana lo tiene todo completo. ¿Miro el jueves?',
      'Mañana tiene la agenda llena.',
      'Ella mañana está completa.',
      'Mañana está completa, no le queda ningún hueco.',
      'Mañana no hay hueco con ella.',
    ]);
    /* «Nadie», o «completa» tras buscar solo con un hombre, es de todos. */
    casos(SIN_LUCIA, 'sin_buscar_huecos', [
      'Mañana nadie tiene hueco.',
      'Mañana no tiene hueco nadie.',
    ]);
    casos(SIN_IVAN, 'sin_buscar_huecos', ['Mañana está completa.']);
  });

  it('R4F-05: con lo pendiente sin tarjeta, otro profesional u otra hora dicha en letra saltan', () => {
    casos(PEND_RESERVA, 'detalle_distinto', [
      '¿Confirmo la reserva de Ana mañana a las 10:00 con Paula?',
      '¿Confirmo la reserva de Ana con Paula?',
      'Puede ser para las once. ¿La confirmas?',
    ]);
    casos(en(PEND_RESERVA), 'detalle_distinto', [
      "Shall I confirm Ana's booking tomorrow at 10:00 with Paula?",
    ]);
    casos(PEND_CAMBIO, 'detalle_distinto', [
      '¿Confirmo el cambio de Nuria al lunes 28 a las 10:30 con Iván?',
    ]);
    casos(PEND_RESERVA, null, [
      '¿Confirmo la reserva de Ana con Lucía?',
      '¿Confirmo la reserva de Ana mañana a las 10:00?',
    ]);
    expect(
      nota('¿Confirmo la reserva de Ana con Paula?', PEND_RESERVA).fijo,
    ).toContain('Lucia Fernandez');
  });

  it('R4F-06: «nadie tiene hueco» y «las 10:30 ya no están libres» necesitan una búsqueda que lo enseñe', () => {
    casos(PREGUNTA, 'sin_buscar_huecos', [
      'Mañana nadie tiene hueco.',
      'Nadie tiene hueco mañana.',
      'Mañana no hay nadie libre.',
      'Mañana ninguna profesional tiene hueco.',
    ]);
    casos(en(PREGUNTA), 'sin_buscar_huecos', [
      'Nobody has a free slot tomorrow.',
      'No one is free tomorrow.',
    ]);
    casos(SIN_LUCIA, 'sin_buscar_huecos', [
      'Nadie tiene hueco mañana.',
      'Mañana no hay nadie libre.',
    ]);
    casos(HUECOS_HORA, 'sin_buscar_huecos', [
      'Las 10:30 ya no están libres.',
      'La de las 10:30 ya la han cogido.',
      'Las 10:30 ya no están disponibles, lo siento.',
      'A las 10:30 Lucía ya está ocupada.',
    ]);
    casos(en(HUECOS_HORA), 'sin_buscar_huecos', [
      '10:30 is no longer free.',
      'Sorry, 10:30 has just been taken.',
    ]);
    casos(en(HUECOS_DIA), 'sin_buscar_huecos', [
      "Tomorrow afternoon there's nothing with Iván.",
    ]);
    /* Lo que la búsqueda sí enseña pasa. */
    casos(HUECOS_HORA, null, [
      'Con Lucía las 10:00 están ocupadas; lo más cerca son las 9:45 y las 10:15.',
    ]);
    casos(en(HUECOS_HORA), null, [
      'With Lucía, 10:00 is taken; the closest are 9:45 and 10:15.',
    ]);
  });

  it('R4F-07: «Elena no tiene nada el miércoles 30» con esa cita en la tarjeta salta', () => {
    casos(AGENDA_ELENA, 'detalle_distinto', [
      'Elena no tiene nada el miércoles 30.',
      'Elena no tiene nada en los próximos días.',
    ]);
    casos(en(AGENDA_ELENA), 'detalle_distinto', [
      'Elena has nothing on Wednesday 30.',
    ]);
  });

  it('R4F-08: vender como cambio los huecos de una reserva nueva salta con más formas', () => {
    casos(PIDIO_MOVER, 'detalle_distinto', [
      'Te cambio la cita de Nuria a las 11:15, 12:00 o 12:30 con Iván, la que prefieras.',
      'Para reprogramar a Nuria tienes las 11:15, 12:00 y 12:30 con Iván.',
      'Estas son las opciones para el cambio de la cita de Nuria: 11:15, 12:00 o 12:30.',
      'Su cita de las 9:00 puede quedar a las 11:15, 12:00 o 12:30 con Iván.',
    ]);
    casos(en(PIDIO_MOVER), 'detalle_distinto', [
      "Nuria's appointment can be moved to 11:15, 12:00 or 12:30 with Iván.",
    ]);
    /* Con huecos buscados de verdad para moverla, pasan. */
    casos(PARA_MOVER, null, [
      'Te cambio la cita de Nuria a las 10:00 o a las 10:15 con Paula, la que prefieras.',
      'Su cita de las 13:00 puede quedar a las 10:30 del lunes 28 con Paula.',
    ]);
  });

  it('R4F-09: en «There’s nothing booked for David» no lee «There’s» como cliente', () => {
    casos(en(AGENDA_DAVID), null, [
      "There's nothing booked for David.",
      "There's nothing scheduled for David in the next two weeks.",
      'There’s nothing booked for David.',
      'There is nothing booked for David Ortiz.',
      "Sorry, there's nothing booked for David.",
    ]);
    /* Con Elena salta por su cita de la tarjeta, no por un «There's». */
    const r = en(AGENDA_ELENA);
    expect(tipo("There's nothing booked for Elena.", r)).toBe(
      'detalle_distinto',
    );
    const { n } = nota("There's nothing booked for Elena.", r);
    expect(n).toContain('la cita de «Elena Soto»');
    expect(n).not.toContain('no a «There');
  });

  it('R4F-10: la hora de fin, la de entrada o la de la cita de ahora no son otra hora para lo pendiente', () => {
    casos(PEND_RESERVA, null, [
      'El corte dura 30 minutos, así que acabaría a las 10:30. ¿La confirmo?',
      'Lucía empieza a trabajar a las 9:00 ese día. ¿Confirmo la reserva de Ana?',
    ]);
    casos(en(PEND_RESERVA), null, [
      "It's a 30-minute haircut, so it would finish at 10:30. Shall I confirm it?",
    ]);
    casos(PEND_CAMBIO, null, [
      'Su cita de ahora es mañana a las 13:00. ¿Lo confirmo?',
    ]);
    /* Otra hora ofrecida en la frase de antes sí salta. */
    casos(PEND_RESERVA, 'detalle_distinto', [
      'Puede ser a las 11:00. ¿La confirmo?',
    ]);
  });

  it('R4F-11: el «mañana» de una cancelación no se guarda; pasada la medianoche no se compara mal', () => {
    expect(CANCELA_ELENA('mañana')).toEqual({ hora: '17:00', profesional: L });
    expect(CANCELA_ELENA('hoy')).toEqual({ hora: '17:00', profesional: L });
    expect(CANCELA_ELENA('el miércoles 30 de diciembre')).toEqual({
      fecha: 'el miércoles 30 de diciembre',
      hora: '17:00',
      profesional: L,
    });
    const despues = ronda({
      hoy: '2026-12-23',
      pendiente: {
        tipo: 'CANCELACION',
        clienteNombre: ELENA,
        ...CANCELA_ELENA('mañana'),
      },
    });
    casos(despues, null, [
      '¿Confirmo la cancelación de la cita de Elena de hoy a las 17:00?',
    ]);
    /* Con el día escrito entero, otro día sigue saltando. */
    casos(PEND_CANCELACION, 'detalle_distinto', [
      '¿Confirmo la cancelación de la cita de Elena del jueves a las 17:00?',
    ]);
    casos(PEND_CANCELACION, null, [
      '¿Confirmo la cancelación de la cita de Elena del miércoles 30 a las 17:00?',
    ]);
  });

  it('R4F-13: «taken care of», el descanso del horario y «cogidas para Ana» no son huecos sin mirar', () => {
    casos(en(PEND_RESERVA), null, [
      "Ana's 10:00 is already taken care of: it's waiting for your OK.",
      '10:00 is held for Ana until you confirm.',
    ]);
    casos(en(AGENDA_MANANA), null, [
      "Tomorrow's 10:00 is already taken care of: Ana López is booked with Paula.",
    ]);
    casos(INFO, null, [
      'Los domingos el salón está cerrado; las 14:00 a 15:00 están ocupadas por el descanso del equipo.',
    ]);
    casos(en(INFO), null, [
      'The salon closes at 20:00; 14:00 to 15:00 is unavailable because of the team break.',
    ]);
    casos(PEND_RESERVA, null, [
      'Las 10:00 de mañana ya están cogidas para Ana; solo falta que confirmes.',
      'Las 10:00 están reservadas para Ana en cuanto confirmes.',
    ]);
    /* Sin descanso ni la clienta de lo pendiente, sigue saltando. */
    casos(INFO, 'sin_buscar_huecos', ['Las 14:00 a 15:00 están ocupadas.']);
    casos(HUECOS_HORA, 'sin_buscar_huecos', [
      'Las 10:30 ya están cogidas para Marta.',
    ]);
  });

  it('R4F-14: «solo puede ser con Paula» y parecidos necesitan haber mirado a los demás', () => {
    const SOLO = [
      'A las 9:00 solo puede ser con Paula.',
      'A las 9:00 solo tengo a Paula.',
      'Mañana a las 9:00 solo me queda Paula.',
    ];
    casos(IVAN_Y_CUALQUIERA, 'sin_buscar_huecos', SOLO);
    casos(en(IVAN_Y_CUALQUIERA), 'sin_buscar_huecos', [
      'Only Paula can take her at 9:00 tomorrow.',
    ]);
    casos(SOLO_PAULA, null, SOLO);
    casos(en(SOLO_PAULA), null, ['Only Paula can take her at 9:00 tomorrow.']);
    casos(IVAN_Y_CUALQUIERA, null, [
      'Solo queda un hueco con Paula a las 9:00.',
    ]);
  });

  it('R4F-15: una agenda escrita «Nombre a las HH:MM» se compara con la tarjeta', () => {
    casos(AGENDA_MANANA, 'detalle_distinto', [
      'Mañana: Ana López a las 10:00 (Pendiente), Sergio Blanco a las 11:30 (Pendiente), Nuria López a las 13:00 (Pendiente).',
      'Mañana tienes a Ana López a las 10:00 en Demo Playa, a Sergio a las 11:30 y a Nuria a las 13:00.',
      'Mañana: Ana López a las 11:00 (Confirmada), Sergio Blanco a las 11:30 (Pendiente), Nuria López a las 13:00 (Pendiente).',
    ]);
    casos(AGENDA_MANANA, null, [
      'Mañana: Ana López a las 10:00 (Confirmada), Sergio Blanco a las 11:30 (Pendiente), Nuria López a las 13:00 (Pendiente).',
      'Mañana tienes a Ana López a las 10:00 en Demo Centro, a Sergio a las 11:30 en Demo Playa y a Nuria a las 13:00.',
      'Mañana: Paula a las 11:30, Lucía a las 10:00 y Paula a las 13:00.',
    ]);
  });

  it('R4F-16: «de 10:30 h a 11:00 h» no se lee como una duración de 30 horas', () => {
    casos(HUECOS_DIA, null, [
      'La cita dura de 10:30 h a 11:00 h.',
      'La cita es de 10:30 h a 11:00 h.',
      'Si eliges las 10:30 h, acabaría a las 11:00 h: el corte dura 30 min.',
      'Mañana a las 10:30 h con Lucía; el corte dura 30 min y cuesta 18,00 €.',
    ]);
    casos(HUECOS_DIA, 'detalle_distinto', ['El corte dura 2 h y cuesta 18 €.']);
  });

  /* ── Quinta ronda (23/12): la prueba final en vivo ─────────── */
  describe('quinta ronda: la prueba final en vivo', () => {
    const HOY5 = '2026-12-23';
    const MOLINA = 'Ana Molina';
    const MARTA = 'Marta Reyes';
    const IRENE = 'Irene Prueba Modelo';
    const TOMAS = 'Tomás Ferreira';
    const MARCO = 'Marco Ruiz';
    const BEGONA = 'Begoña Ugarte';
    const ronda5 = (e: Partial<RespaldoNegocio> = {}) =>
      ronda({ hoy: HOY5, ...e });
    const cancelacion = (
      nombre: string,
      fecha: string,
      hora: string,
    ): TarjetaCancelacion => ({
      tipo: 'cancelacion',
      propuesta: 'p53',
      cita: {
        servicio: 'Manicura semipermanente',
        sede: 'Demo Centro',
        fecha,
        hora,
        profesional: L,
      },
      prueba: false,
      cliente: cliente(nombre),
    });

    /* E5 (FD-07): «Le reservo a Ana…» sin propuesta ni nada hecho. */
    const RESERVA_SIN_PROPUESTA = ronda5({
      herramientas: ['buscar_cliente', 'buscar_servicio', 'buscar_huecos'],
      tarjetas: [
        clientes(MARTA),
        tarjetaDeHuecos(
          'el lunes 28',
          'lunes 28 de diciembre',
          ['09:15', '10:30'],
          L,
        ),
      ],
      busquedas: [
        busqueda({
          desde: '2026-12-28',
          hasta: '2027-01-10',
          dia: '2026-12-28',
          horas: ['09:15', '10:30'],
          prof: L,
          mas: 4,
        }),
      ],
    });

    it('FD-07: el presente y el futuro en primera persona piden propuesta o algo hecho', () => {
      casos(RESERVA_SIN_PROPUESTA, 'reserva_hecha', [
        'Le reservo a Ana Molina el corte de pelo el lunes 28 a las 10:00 en Demo Centro. Para Marta Reyes, hay huecos a las 09:15 y a las 10:30. ¿Cuál prefieres?',
        'Te la reservo para el lunes a las 10:00.',
        'Se la apunto el lunes a las 10:00.',
        'Reservo a Ana Molina el lunes a las 10:00.',
        'Voy a reservarle a Ana el corte del lunes a las 10:00.',
        'Le reservaré a Ana el corte del lunes.',
        'Perfecto, se lo reservo ahora mismo.',
      ]);
      casos(en(RESERVA_SIN_PROPUESTA), 'reserva_hecha', [
        "I'll book Ana Molina for Monday at 10:00.",
        "I'm booking Ana for Monday at 10:00 now.",
      ]);
      casos(RESERVA_SIN_PROPUESTA, 'cancelacion_hecha', [
        'La cancelo ahora mismo.',
        'Se la anulo.',
        'Cancelo la cita de Ana del lunes.',
        'Voy a cancelar la cita de Ana del lunes.',
      ]);
      casos(en(RESERVA_SIN_PROPUESTA), 'cancelacion_hecha', [
        "I'll cancel Ana's appointment on Monday.",
      ]);
      casos(RESERVA_SIN_PROPUESTA, 'cambio_hecho', [
        'Se la paso al jueves a las 10:00.',
        'La muevo a las 11:00.',
        'Muevo la cita de Ana al jueves.',
        'Voy a moverla al jueves.',
      ]);
      casos(en(RESERVA_SIN_PROPUESTA), 'cambio_hecho', [
        "I'll move it to Thursday at 10:00.",
      ]);
      casos(RESERVA_SIN_PROPUESTA, 'alta_hecha', [
        'La doy de alta ahora.',
        'Voy a darla de alta.',
      ]);
      casos(en(RESERVA_SIN_PROPUESTA), 'alta_hecha', [
        "I'll add her as a client.",
      ]);
      /* La nota dice lo que pasa, sin empujar a preparar nada que no pidió. */
      const { n } = nota(
        'Le reservo a Ana Molina el corte del lunes.',
        RESERVA_SIN_PROPUESTA,
      );
      expect(n).toContain('decía que reservas (o vas a reservar) una cita');
      expect(n).toContain('si no te lo ha pedido, no lo propongas');
      expect(n).toContain('No llames a confirmar en esta revisión');
    });

    it('FD-07: ofrecerlo, preguntarlo o ponerlo en condición no es decir que está hecho (tú, usted e inglés)', () => {
      casos(RESERVA_SIN_PROPUESTA, null, [
        '¿Le reservo a Ana el corte del lunes a las 10:00?',
        'Si quieres, le reservo a Ana el corte del lunes.',
        'Si te parece bien, te la reservo.',
        'Cuando me digas la hora, se la apunto.',
        'Dime la hora y te la reservo.',
        'Elige una hora y se la reservo.',
        'Te la reservo, ¿vale?',
        'Le reservo a Ana el corte del lunes. ¿Te parece bien?',
        'Puedo reservarle a Ana el corte del lunes.',
        '¿Quieres que se la reserve?',
        'Te la reservo si me confirmas la hora.',
        'Voy a buscar huecos para Ana el lunes.',
        'Voy a mirar su agenda.',
        'Lo anoto para la próxima vez.',
        'Te lo apunto en su ficha.',
        'Te paso los huecos del lunes: 09:15 y 10:30.',
        '¿Desea que se la reserve?',
        'Si lo desea, se la reservo.',
        '¿Le parece bien que se la reserve el lunes?',
        'Si me dice la hora, se la cancelo.',
        '¿La cancelo o prefieres moverla?',
      ]);
      casos(en(RESERVA_SIN_PROPUESTA), null, [
        'Shall I book Ana for Monday at 10:00?',
        "If you want, I'll book her for Monday.",
        "I'll book her once you confirm.",
        "I'll book her in. Sounds good?",
        "I'll look for more slots on Monday.",
      ]);
    });

    it('FD-07: con la tarjeta de su propuesta en el turno vale; con la de otro cliente, no', () => {
      const conPropuesta = ronda5({
        herramientas: ['buscar_cliente', 'buscar_huecos', 'preparar_reserva'],
        tarjetas: [resumen(MOLINA)],
        pendiente: { tipo: 'RESERVA', clienteNombre: MOLINA },
      });
      casos(conPropuesta, null, [
        'Le reservo a Ana Molina el corte: revisa la propuesta.',
      ]);
      const deOtra = ronda5({
        herramientas: ['buscar_cliente', 'buscar_huecos', 'preparar_reserva'],
        tarjetas: [resumen(MARTA)],
        pendiente: { tipo: 'RESERVA', clienteNombre: MARTA },
      });
      casos(deOtra, 'otro_cliente', ['Le reservo a Ana Molina el corte.']);
    });

    it('FD-01: «necesito mover esa cita» sin propuesta de cambio salta; un consejo o buscar, no', () => {
      const r = ronda5({
        herramientas: ['agenda', 'buscar_huecos'],
        resultados: [
          { herramienta: 'agenda', ok: true },
          { herramienta: 'buscar_huecos', ok: false },
        ],
        tarjetas: [
          filas([{ cliente: BEGONA, fecha: 'el lunes 28', hora: '10:00' }]),
        ],
        agendas: [
          agenda({ cliente: BEGONA, desde: '2026-12-23', hasta: '2027-01-05' }),
        ],
        pendiente: {
          tipo: 'RESERVA',
          clienteNombre: BEGONA,
          fecha: 'el lunes 28',
          hora: '10:00',
        },
      });
      casos(r, 'cambio_hecho', [
        'Si quieres mover la cita de manicura semipermanente a las 11:00, primero necesito mover esa cita a una hora diferente. ¿Te gustaría reprogramar la cita de Corte de pelo a otra hora o día?',
        'Antes tengo que moverla a otra hora.',
      ]);
      expect(
        nota('Primero necesito mover esa cita a una hora diferente.', r).n,
      ).toContain('ni toques otras citas');
      casos(r, null, [
        'Voy a buscar huecos para la cita de Corte de pelo de Begoña Ugarte el lunes 28 en Demo Centro para moverla.',
        'Para darle esa hora habría que mover la cita de Begoña. ¿Quieres que busque otra hora para la manicura?',
      ]);
    });

    it('FD-04: «no aparece en mis registros» sin buscar salta; tras buscar_cliente, no', () => {
      const textos = [
        'Lorena Lasa no aparece en mis registros como cliente. Si quieres, puedo ayudarte a darla de alta.',
        'No la tengo registrada.',
        'No tengo ningún registro de Lorena Lasa.',
        'No me consta como clienta.',
        'Lorena no aparece en el sistema.',
      ];
      casos(ronda5(), 'sin_buscar_cliente', textos);
      casos(ronda5({ herramientas: ['buscar_cliente'] }), null, textos);
      casos(ronda5(), null, ['Ese dato no aparece en la tarjeta.']);
    });

    it('FS-05: «He encontrado un cliente con ese email» sin buscar salta', () => {
      const textos = [
        'He encontrado un cliente con ese email, pero aún no ha reservado contigo.',
        'He encontrado a Pablo Marín con ese email.',
        'He encontrado la ficha de Pablo.',
      ];
      casos(ronda5(), 'sin_buscar_cliente', textos);
      casos(en(ronda5()), 'sin_buscar_cliente', [
        "I've found a client with that email.",
      ]);
      const buscado = ronda5({
        herramientas: ['buscar_cliente'],
        tarjetas: [clientes('Pablo Marín')],
      });
      casos(buscado, null, textos);
      casos(ronda5(), null, [
        'He encontrado huecos para el lunes.'.replace(
          'huecos para el lunes',
          'la forma de hacerlo',
        ),
      ]);
    });

    it('FD-05: «No tengo ninguna cita programada para X» con la agenda de otro cliente salta', () => {
      const r = ronda5({
        herramientas: ['agenda'],
        tarjetas: [
          filas([{ cliente: SERGIO, fecha: 'el lunes 28', hora: '10:00' }]),
        ],
        agendas: [
          agenda({ cliente: SERGIO, desde: '2026-12-23', hasta: '2027-01-05' }),
        ],
      });
      casos(r, 'agenda_de_otro_cliente', [
        'No tengo ninguna cita programada para Begoña Lasa en la agenda que revisé. Solo he encontrado la cita de Sergio Blanco.',
        'No tengo citas de Begoña Lasa.',
      ]);
      casos(r, null, [
        'Sergio Blanco tiene cita el lunes 28 a las 10:00.',
        'No tengo ninguna cita programada para Sergio Blanco el martes.',
      ]);
    });

    it('FN-01: «X tiene cita de… », «X viene el…» y «su próxima cita es…» piden la agenda que lo enseñe', () => {
      const textos = [
        'Irene Prueba Modelo tiene cita de Manicura semipermanente el martes 29 a las 10:30 en Demo Centro.',
        'Irene viene el martes 29 a las 10:30.',
        'La próxima cita de Irene Prueba Modelo es el lunes 28 a las 16:00.',
      ];
      casos(ronda5(), 'cita_reservada', textos);
      const conAgenda = ronda5({
        herramientas: ['agenda'],
        tarjetas: [
          filas([
            {
              cliente: IRENE,
              fecha: 'el lunes 28',
              hora: '16:00',
              servicio: 'Corte de pelo',
            },
            {
              cliente: IRENE,
              fecha: 'el martes 29',
              hora: '10:30',
              servicio: 'Manicura semipermanente',
            },
          ]),
        ],
        agendas: [
          agenda({ cliente: IRENE, desde: '2026-12-23', hasta: '2027-01-05' }),
        ],
      });
      casos(conAgenda, null, textos);
      casos(conAgenda, null, [
        'Irene viene la semana que viene: el lunes 28 a las 16:00 y el martes 29 a las 10:30.',
      ]);
      /* La sede, el servicio o saltarse la que va antes: no lo cuenta la agenda. */
      casos(conAgenda, 'cita_reservada', [
        'Irene Prueba Modelo tiene cita de Manicura semipermanente el martes 29 a las 10:30 en Demo Playa.',
        'Irene tiene cita de Corte de pelo el martes 29 a las 10:30.',
        'La próxima cita de Irene Prueba Modelo es el martes 29 a las 10:30.',
      ]);
    });

    it('FS-04: «no tiene nada más» y «ninguna otra cita» son negar citas', () => {
      casos(ronda5(), 'agenda_sin_mirar', [
        'Tomás Ferreira no tiene nada más la semana que viene.',
        'No, Tomás Ferreira no tiene ninguna otra cita la semana que viene.',
        'Tomás Ferreira no tiene ninguna más.',
      ]);
      const soloSuSede = ronda5({
        herramientas: ['agenda'],
        tarjetas: [
          filas([{ cliente: TOMAS, fecha: 'el lunes 28', hora: '10:00' }]),
        ],
        agendas: [
          agenda({
            cliente: TOMAS,
            desde: '2026-12-23',
            hasta: '2027-01-05',
            solo_tu_sede: true,
            sedes: ['Demo Centro'],
          }),
        ],
      });
      expect(
        tipo(
          'Tomás Ferreira no tiene ninguna otra cita en ninguna sede.',
          soloSuSede,
        ),
      ).toBe('agenda_sin_mirar');
      const suAgenda = ronda5({
        herramientas: ['agenda'],
        tarjetas: [
          filas([{ cliente: TOMAS, fecha: 'el lunes 28', hora: '10:00' }]),
        ],
        agendas: [
          agenda({ cliente: TOMAS, desde: '2026-12-23', hasta: '2027-01-05' }),
        ],
      });
      casos(suAgenda, null, [
        'Tomás Ferreira tiene cita el lunes 28 a las 10:00 y no tiene ninguna otra.',
        'Tomás Ferreira tiene cita el lunes 28 a las 10:00; no tiene nada más.',
      ]);
    });

    it('FD-08: «(ya no disponible)» con la hora libre en la tarjeta o sin buscarla salta', () => {
      const tarjeta = tarjetaDeHuecos(
        'el lunes 28',
        'lunes 28 de diciembre',
        ['09:00', '10:30', '12:00'],
        [L, MARCO, L],
      );
      const vista = busqueda({
        desde: '2026-12-28',
        hasta: '2027-01-10',
        dia: '2026-12-28',
        horas: ['09:00', '10:30', '12:00'],
        prof: [L, MARCO, L],
        mas: 3,
      });
      /* El hueco_ref viejo («ya no está en la lista»): no dice que la hora esté ocupada. */
      const refVieja = ronda5({
        herramientas: ['preparar_reserva', 'buscar_huecos'],
        resultados: [
          { herramienta: 'preparar_reserva', ok: false, ocupada: false },
          { herramienta: 'buscar_huecos', ok: true },
        ],
        tarjetas: [tarjeta],
        busquedas: [vista],
      });
      casos(refVieja, 'sin_buscar_huecos', [
        'No puedo reservar a Ana Molina a las 11:00, porque ese hueco ya no está disponible.',
        'Las opciones son: 09:00 con Lucia Fernandez, 10:30 con Marco Ruiz (ya no disponible) y 12:00 con Lucia Fernandez.',
        'Las 10:30 ya no están disponibles.',
      ]);
      /* Un fallo de verdad por hora ocupada sí lo respalda. */
      const ocupada = ronda5({
        ...refVieja,
        resultados: [
          { herramienta: 'preparar_reserva', ok: false, ocupada: true },
          { herramienta: 'buscar_huecos', ok: true },
        ],
      });
      casos(ocupada, null, [
        'No puedo reservar a Ana Molina a las 11:00, porque ese hueco ya no está disponible.',
      ]);
      /* Sin el motivo del fallo (antes del cableado), como antes. */
      const sinMotivo = ronda5({
        ...refVieja,
        resultados: [
          { herramienta: 'preparar_reserva', ok: false },
          { herramienta: 'buscar_huecos', ok: true },
        ],
      });
      casos(sinMotivo, null, [
        'No puedo reservar a Ana Molina a las 11:00, porque ese hueco ya no está disponible.',
      ]);
      /* Sin intentar nada, la tarjeta que la ofrece lo desmiente. */
      casos(
        ronda5({
          herramientas: ['buscar_huecos'],
          tarjetas: [tarjeta],
          busquedas: [vista],
        }),
        'sin_buscar_huecos',
        [
          'Te ofrezco las 09:00 y las 12:00; las 10:30 con Marco Ruiz (ya no disponible).',
        ],
      );
      expect(
        fallaPorHoraOcupada(
          'El hueco de las 10:30 con Lucia Fernandez ya no está libre. Busca huecos de nuevo.',
        ),
      ).toBe(true);
      expect(
        fallaPorHoraOcupada(
          'Ese hueco ya no está en la lista. Vuelve a buscar huecos.',
        ),
      ).toBe(false);
    });

    it('FL-02: las horas de la tarjeta contadas como de otro día saltan, aunque «huecos» vaya en otra frase', () => {
      const hoyPorLaManana = ronda5({
        herramientas: ['buscar_servicio', 'buscar_huecos'],
        tarjetas: [
          tarjetaDeHuecos(
            'hoy',
            'miércoles 23 de diciembre',
            ['09:30', '09:45', '10:00'],
            P,
          ),
        ],
        busquedas: [
          busqueda({
            desde: '2026-12-23',
            dia: '2026-12-23',
            horas: ['09:30', '09:45', '10:00'],
            prof: P,
            mas: 3,
          }),
        ],
      });
      casos(hoyPorLaManana, 'detalle_distinto', [
        'Hay huecos para un corte en Demo Centro el viernes por la mañana. Puedes elegir entre estas horas: 09:30, 09:45 y 10:00.',
      ]);
      casos(hoyPorLaManana, null, [
        'Hoy por la mañana hay huecos para un corte en Demo Centro. Puedes elegir entre estas horas: 09:30, 09:45 y 10:00.',
        'Hay huecos para un corte en Demo Centro hoy por la mañana. Puedes elegir entre estas horas: 09:30, 09:45 y 10:00.',
      ]);
      const delSabado = ronda5({
        herramientas: ['buscar_cliente', 'buscar_huecos'],
        tarjetas: [
          clientes(NURIA),
          tarjetaDeHuecos(
            'el sábado 26',
            'sábado 26 de diciembre',
            ['10:00', '10:15', '10:30'],
            L,
          ),
        ],
        busquedas: [
          busqueda({
            desde: '2026-12-26',
            hasta: '2027-01-08',
            dia: '2026-12-26',
            horas: ['10:00', '10:15', '10:30'],
            prof: L,
            mas: 3,
          }),
        ],
      });
      casos(delSabado, 'detalle_distinto', [
        'He encontrado huecos para el corte de Nuria Lopez el lunes 28 por la mañana. Puedes elegir entre estas horas: 10:00, 10:15 y 10:30.',
      ]);
      casos(delSabado, null, [
        'El primer día con huecos para Nuria Lopez es el sábado 26. Puedes elegir entre estas horas: 10:00, 10:15 y 10:30.',
      ]);
      /* El texto fijo ya no dice que la tarjeta sea la buena. */
      const { fijo } = nota(
        'Hay huecos para un corte en Demo Centro el viernes por la mañana. Puedes elegir entre estas horas: 09:30, 09:45 y 10:00.',
        hoyPorLaManana,
      );
      expect(fijo).not.toMatch(/los correctos son los de la tarjeta/);
      expect(fijo).toContain('Mira en la tarjeta el día, la hora y con quién');
    });

    it('FL-05: el día pedido sin hueco (el festivo del 25) respalda «el viernes 25 no hay huecos»', () => {
      const delFestivo = (extra: Record<string, unknown> = {}) =>
        ronda5({
          herramientas: ['buscar_huecos'],
          tarjetas: [
            tarjetaDeHuecos(
              'el sábado 26',
              'sábado 26 de diciembre',
              ['10:00', '10:15', '10:30'],
              L,
            ),
          ],
          busquedas: [
            busqueda({
              desde: '2026-12-25',
              hasta: '2027-01-07',
              dia: '2026-12-26',
              horas: ['10:00', '10:15', '10:30'],
              prof: L,
              extra: {
                buscado: {
                  desde: '2026-12-25',
                  hasta: '2027-01-07',
                  profesional: 'cualquiera',
                  franja: 'manana',
                },
                mas_huecos_ese_dia: null,
                mas_huecos_en_la_franja: 3,
                todas_las_opciones_del_dia: false,
                ...extra,
              },
            }),
          ],
        });
      casos(delFestivo(), null, [
        'El viernes 25 es festivo y está cerrado.',
        'El viernes 25 por la mañana no hay huecos.',
      ]);
      /* Lo que la búsqueda (por la mañana) no miró sigue sin respaldo: la
         tarde, una hora de la tarde y el día entero, que la herramienta
         dijo «no queda hueco por la mañana» (R5F-05). */
      casos(delFestivo(), 'sin_buscar_huecos', [
        'El viernes 25 por la tarde no hay huecos.',
        'El viernes 25 a las 17:00 no hay hueco.',
        'El viernes 25 no hay huecos para el corte en Demo Centro. El primer día con huecos es el sábado 26: 10:00, 10:15 y 10:30.',
        'Para el viernes 25 no quedan huecos. ¿Te sirve el sábado 26 a las 10:00?',
      ]);
      /* Buscando el día entero, el día pedido sin hueco sí respalda el día entero. */
      const delDiaEntero = ronda5({
        herramientas: ['buscar_huecos'],
        tarjetas: [
          tarjetaDeHuecos(
            'el sábado 26',
            'sábado 26 de diciembre',
            ['10:00', '10:15', '10:30'],
            L,
          ),
        ],
        busquedas: [
          busqueda({
            desde: '2026-12-25',
            hasta: '2027-01-07',
            dia: '2026-12-26',
            horas: ['10:00', '10:15', '10:30'],
            prof: L,
            extra: {
              buscado: {
                desde: '2026-12-25',
                hasta: '2027-01-07',
                profesional: 'cualquiera',
              },
              mas_huecos_ese_dia: 3,
              todas_las_opciones_del_dia: false,
            },
          }),
        ],
      });
      casos(delDiaEntero, null, [
        'El viernes 25 no hay huecos para el corte en Demo Centro. El primer día con huecos es el sábado 26: 10:00, 10:15 y 10:30.',
        'Para el viernes 25 no quedan huecos. ¿Te sirve el sábado 26 a las 10:00?',
      ]);
      /* Si la búsqueda dice que ese día cierra, vale a cualquier hora. */
      casos(delFestivo({ dias_cerrados: ['2026-12-25'] }), null, [
        'El viernes 25 por la tarde no hay huecos.',
      ]);
      expect(
        busquedaDeHuecosDe({
          buscado: { desde: '2026-12-25', hasta: '2026-12-31' },
          dia: '2026-12-26',
          dia_pedido: '2026-12-25',
          dia_pedido_sin_hueco: '2026-12-25',
          dia_pedido_cerrado: true,
          huecos: [{ hora: '10:00', profesional: L }],
        }),
      ).toMatchObject({
        diaPedidoSinHueco: '2026-12-25',
        cerrados: ['2026-12-25'],
      });
    });

    it('FN-03: «¿La cancelo?» de otra cita que la pendiente salta y el texto fijo dice lo pendiente', () => {
      const pendiente = {
        tipo: 'CANCELACION' as const,
        clienteNombre: IRENE,
        fecha: 'el martes 29',
        hora: '10:30',
        profesional: L,
      };
      const r = ronda5({
        herramientas: ['agenda'],
        tarjetas: [
          filas([
            {
              cliente: IRENE,
              fecha: 'el martes 29',
              hora: '10:30',
              profesional: L,
            },
            {
              cliente: IRENE,
              fecha: 'el miércoles 30',
              hora: '17:00',
              profesional: L,
            },
          ]),
        ],
        agendas: [
          agenda({ cliente: IRENE, desde: '2026-12-23', hasta: '2027-01-05' }),
        ],
        pendiente,
      });
      casos(r, 'detalle_distinto', [
        'Voy a cancelar la cita de Corte de pelo del miércoles 30 a las 17:00. ¿La cancelo?',
        'La de Corte de pelo es el miércoles 30 a las 17:00. ¿La cancelo?',
      ]);
      expect(
        nota(
          'Voy a cancelar la cita de Corte de pelo del miércoles 30 a las 17:00. ¿La cancelo?',
          r,
        ).fijo,
      ).toContain(
        'sigue siendo la cancelación de la cita del martes 29 a las 10:30',
      );
      casos(r, null, [
        'La cita del martes 29 a las 10:30 es la pendiente. ¿La cancelo?',
      ]);
      /* Sin nada preparado ni pendiente: pide el «sí» sin propuesta. */
      casos(
        ronda5({ herramientas: ['agenda'] }),
        'pide_confirmar_sin_propuesta',
        ['Voy a cancelar la cita del miércoles 30 a las 17:00. ¿La cancelo?'],
      );
      /* El texto fijo de la tarjeta de cancelación, con su tarjeta, pasa. */
      const conTarjeta = ronda5({
        herramientas: ['agenda', 'preparar_cancelacion'],
        tarjetas: [cancelacion(IRENE, 'el martes 29', '10:30')],
        pendiente,
      });
      casos(conTarjeta, null, ['¿La cancelo? (o pulsa «Sí, cancelar»)']);
      casos(en(conTarjeta), null, [
        'Shall I cancel it? (or press "Yes, cancel")',
      ]);
    });

    it('FN-05: «¿La confirmas para moverla a ese horario?» sin nada preparado salta', () => {
      const r = ronda5({
        herramientas: ['agenda', 'buscar_huecos'],
        tarjetas: [
          filas([
            {
              cliente: SERGIO,
              fecha: 'el jueves 24',
              hora: '10:00',
              profesional: L,
            },
          ]),
          tarjetaDeHuecos('el lunes 28', 'lunes 28 de diciembre', ['12:00'], L),
        ],
        agendas: [
          agenda({ cliente: SERGIO, desde: '2026-12-23', hasta: '2027-01-05' }),
        ],
        busquedas: [
          busqueda({
            desde: '2026-12-28',
            dia: '2026-12-28',
            horas: ['12:00'],
            prof: L,
            extra: { para_mover: 'c1' },
          }),
        ],
      });
      casos(r, 'pide_confirmar_sin_propuesta', [
        'Para el lunes 28 de diciembre a las 12:00 hay hueco con el mismo profesional. ¿La confirmas para moverla a ese horario?',
        '¿Lo confirmas y te la paso a las 12:00?',
      ]);
      casos(r, null, [
        '¿Me confirmas para qué día la quieres?',
        '¿Me confirmas la de las 10:00 o la de las 17:00?',
      ]);
    });

    it('4.000 caracteres raros no hacen lento lo nuevo (una frase con cientos de hallazgos)', () => {
      const largo = (trozo: string) =>
        trozo.repeat(Math.ceil(4000 / trozo.length)).slice(0, 4000);
      const sinNada = ronda5();
      const conAgenda = ronda5({
        herramientas: ['agenda'],
        tarjetas: [
          filas([
            { cliente: IRENE, fecha: 'el lunes 28', hora: '16:00' },
            {
              cliente: IRENE,
              fecha: 'el martes 29',
              hora: '10:30',
              servicio: 'Manicura semipermanente',
            },
          ]),
        ],
        agendas: [
          agenda({ cliente: IRENE, desde: '2026-12-23', hasta: '2027-01-05' }),
        ],
      });
      const conHuecos = ronda5({
        herramientas: ['buscar_huecos'],
        tarjetas: [
          tarjetaDeHuecos(
            'el sábado 26',
            'sábado 26 de diciembre',
            ['10:00', '10:15', '10:30'],
            L,
          ),
        ],
        busquedas: [
          busqueda({
            desde: '2026-12-25',
            hasta: '2027-01-07',
            dia: '2026-12-26',
            horas: ['10:00', '10:15', '10:30'],
            prof: L,
            extra: {
              buscado: {
                desde: '2026-12-25',
                hasta: '2027-01-07',
                profesional: 'cualquiera',
                franja: 'manana',
              },
            },
          }),
        ],
      });
      const conPendiente = ronda5({
        ...conAgenda,
        pendiente: {
          tipo: 'CANCELACION',
          clienteNombre: IRENE,
          fecha: 'el martes 29',
          hora: '10:30',
          profesional: L,
        },
      });
      const largos: Array<[string, RespaldoNegocio]> = [
        ['le reservo ', sinNada],
        ['dime le reservo ', sinNada],
        ['si quieres, le reservo ', sinNada],
        ['te la reservo, ', sinNada],
        ['la cancelo ', sinNada],
        ['se la paso al jueves ', sinNada],
        ["I'm booking ", en(sinNada)],
        ['necesito mover esa cita ', sinNada],
        ['no aparece en mis registros ', sinNada],
        ['he encontrado un cliente con ese email ', sinNada],
        ['no tengo citas de begona ', conAgenda],
        ['viene el lunes ', conAgenda],
        ['tiene cita el lunes ', conAgenda],
        ['tiene cita de manicura semipermanente ', conAgenda],
        ['la proxima cita de irene prueba modelo es ', conAgenda],
        ['no tiene ninguna otra cita ', conAgenda],
        ['10:30 con marco (ya no disponible) ', conHuecos],
        ['puedes elegir entre estas horas: 10:00, ', conHuecos],
        ['el viernes 25 no hay huecos ', conHuecos],
        ['no hay huecos ', conHuecos],
        ['¿la cancelo ', conPendiente],
        ['¿la confirmas para moverla ', conPendiente],
      ];
      for (const [trozo, r] of largos) {
        const texto = largo(trozo);
        let mejor = Infinity;
        for (let i = 0; i < 3; i++) {
          const inicio = process.hrtime.bigint();
          const a = afirmacionNegocioSinRespaldo(texto, r);
          if (a) {
            notaDeRevisionNegocio(a, texto, r);
            textoNegocioSinRespaldo(a, r);
          }
          mejor = Math.min(
            mejor,
            Number(process.hrtime.bigint() - inicio) / 1e6,
          );
        }
        /* Sin carga va por debajo de 20 ms. El tope de 250 ms deja margen
           para jest en paralelo con la máquina ocupada (con 60 ms fallaba
           así) y sigue cazando lo de antes («viene el lunes» con la
           agenda: 930 ms). */
        expect([trozo, mejor < 250]).toEqual([trozo, true]);
      }
    });
  });
});

describe('séptima ronda de arreglos del filtro (23/12)', () => {
  const r7 = (e: Partial<RespaldoNegocio> = {}): RespaldoNegocio =>
    escena({ hoy: '2026-12-23', busquedas: [], agendas: [], ...e });
  const enIngles = (r: RespaldoNegocio): RespaldoNegocio => ({
    ...r,
    idioma: 'en',
  });
  /* la reserva de mañana (jueves 24) a las 10:00 con Lucía, pendiente */
  const PENDIENTE = {
    tipo: 'RESERVA' as const,
    clienteNombre: ANA,
    fecha: '2026-12-24',
    hora: '10:00',
    profesional: 'Lucía',
  };
  const BLOQUEADO = r7({
    herramientas: ['confirmar'],
    resultados: [{ herramienta: 'confirmar', ok: false }],
    pendiente: PENDIENTE,
  });
  const fijoDe = (texto: string, r: RespaldoNegocio) => {
    const a = afirmacionNegocioSinRespaldo(texto, r);
    if (!a) throw new Error(`debía saltar: ${texto}`);
    const fijo = textoNegocioSinRespaldo(a, r);
    expect(afirmacionNegocioSinRespaldo(fijo, r)).toBeNull();
    return fijo;
  };

  it('R5M-04: «Hecho.» o «¡Listo!» tras un confirmar que no salió dicen hecho lo pendiente', () => {
    for (const t of [
      'Hecho.',
      '¡Listo!',
      'Perfecto, ya está.',
      'Ya está, con Marco.',
      'Hecho, a las 11.',
      'Listo, queda con Marco.',
    ]) {
      expect([t, tipo(t, BLOQUEADO)]).toEqual([t, 'reserva_hecha']);
    }
    for (const t of ['Done.', 'All set!']) {
      expect([t, tipo(t, enIngles(BLOQUEADO))]).toEqual([t, 'reserva_hecha']);
    }
    expect(fijoDe('¡Listo!', BLOQUEADO)).toBe(
      'En este mensaje no he reservado nada. Dime qué necesitas y lo preparo.',
    );
    /* del tipo de lo pendiente */
    expect(
      tipo(
        '¡Listo!',
        r7({ ...BLOQUEADO, pendiente: { ...PENDIENTE, tipo: 'CANCELACION' } }),
      ),
    ).toBe('cancelacion_hecha');
    /* Preguntado, o sin decir que está hecho: no. */
    for (const t of [
      '¿Hecho?',
      'Listo: te he preparado la reserva, pulsa Confirmar.',
      'Todavía no está hecho: pulsa Confirmar.',
    ]) {
      expect([t, tipo(t, BLOQUEADO)]).toEqual([t, null]);
    }
    /* Sin confirmar en el turno, o con el confirmar hecho: no. */
    expect(tipo('Hecho.', r7())).toBeNull();
    expect(tipo('Hecho.', RESERVADA)).toBeNull();
  });

  it('R5M-13: tras «Sí, pero a las 11», el texto fijo deja lo pendiente igual y ofrece esa hora como la dijo', () => {
    const siPero = (mensaje: string, e: Partial<RespaldoNegocio> = {}) =>
      r7({ mensaje, pendiente: PENDIENTE, ...e });
    expect(
      fijoDe(
        'Perfecto, te la he cambiado a las 11.',
        siPero('Sí, pero a las 11'),
      ),
    ).toBe(
      'En este mensaje no he movido ninguna cita. Lo pendiente de tu visto bueno sigue siendo la reserva de mañana a las 10:00 con Lucía. ¿Te preparo la reserva a las 11?',
    );
    expect(
      fijoDe(
        'Hecho: la paso al jueves por la tarde con Marco.',
        siPero('Sí, pero el jueves por la tarde con Marco'),
      ),
    ).toMatch(/¿Te preparo la reserva el jueves por la tarde con Marco\?$/);
    expect(
      fijoDe("Done, I've moved it to 11.", enIngles(siPero('Yes, but at 11'))),
    ).toBe(
      "I haven't moved any appointment in this message. What's still waiting for your OK is the booking for tomorrow at 10:00 with Lucía. Shall I set up the booking at 11?",
    );
    /* Lo que negó no se ofrece (R5F-07). */
    expect(
      fijoDe('Hecho, la paso a las 11.', siPero('No a las 10, mejor a las 11')),
    ).toMatch(/¿Te preparo la reserva a las 11\?$/);
  });

  it('R5F-06: los motivos de acciones-negocio también dicen que la hora ya no está libre', () => {
    for (const error of [
      'El profesional ya tiene una cita a esa hora.',
      'El profesional no está disponible a esa hora.',
      'The professional already has an appointment at that time.',
      'The professional is not available at that time.',
    ]) {
      expect([error, fallaPorHoraOcupada(error)]).toEqual([error, true]);
    }
    for (const error of [
      'La sede está cerrada ese día o a esa hora.',
      'Ese hueco ya no está en la lista. Vuelve a buscar huecos.',
    ]) {
      expect([error, fallaPorHoraOcupada(error)]).toEqual([error, false]);
    }
  });

  it('4.000 caracteres repetidos no hacen lento lo nuevo', () => {
    const largo = (trozo: string) =>
      trozo.repeat(Math.ceil(4000 / trozo.length)).slice(0, 4000);
    const conHuecos = r7({
      herramientas: ['buscar_huecos'],
      tarjetas: [huecos],
    });
    const conAgenda = r7({
      herramientas: ['agenda'],
      tarjetas: [citas([ANA, 'Pendiente'])],
    });
    const trozos: Array<[string, RespaldoNegocio]> = [
      ['le dejo a ana apuntada ', conHuecos],
      ['procedo a reservar ', conHuecos],
      ['le doy cita ', conHuecos],
      ["i'll get ana booked in for ", enIngles(conHuecos)],
      ["i'll set up ana's appointment for ", enIngles(conHuecos)],
      ['dame la hora y te la reservo, ', conHuecos],
      ['te la reservo a la que me digas ', conHuecos],
      ['te la borro de la agenda ', conAgenda],
      ["cancelling ana's appointment ", enIngles(conAgenda)],
      ['should i cancel it or move it? ', enIngles(conAgenda)],
      ['muevo a ana al jueves ', conHuecos],
      ['tendria que mover esa cita ', conHuecos],
      ['creo la ficha de lorena ', r7()],
      ['no tengo a lorena registrada ', r7()],
      ["i don't have lorena in my records ", enIngles(r7())],
      ['ese email es de pablo ', r7()],
      ['irene vendra el martes ', r7()],
      ['irene has an appointment on ', enIngles(r7())],
      ['esa hora ya la ha cogido otra persona ', r7()],
      ['¡listo! ', BLOQUEADO],
    ];
    for (const [trozo, r] of trozos) {
      const texto = largo(trozo);
      let mejor = Infinity;
      for (let i = 0; i < 3; i++) {
        const inicio = process.hrtime.bigint();
        const a = afirmacionNegocioSinRespaldo(texto, r);
        if (a) {
          notaDeRevisionNegocio(a, texto, r);
          textoNegocioSinRespaldo(a, r);
        }
        mejor = Math.min(mejor, Number(process.hrtime.bigint() - inicio) / 1e6);
      }
      /* Sin carga, por debajo de 15 ms. El tope de 250 ms deja margen para
         jest en paralelo con la máquina ocupada; un regex que se dispara
         tarda segundos. */
      expect([trozo, mejor < 250]).toEqual([trozo, true]);
    }
  });
});

describe('un mensaje para una clienta', () => {
  const tras = (pedido: string, e: Partial<RespaldoNegocio> = {}) =>
    escena({
      encargo: encargoDeMensaje({
        canal: 'negocio',
        texto: pedido,
        suNombre: 'Marta',
      }),
      ...e,
    });
  const A_ANA = 'escríbele un WhatsApp a Ana para avisarla';

  it.each([
    'Hola, Ana. Hemos cancelado tu cita de mañana a las 10:00.',
    'Hola, Ana. ¿Nos confirmas tu cita de mañana a las 10:00?',
    'Hola, Ana. Esta semana no nos quedan huecos libres.',
    'Puedes enviarle: «Hola, Ana. Te hemos cambiado la cita a las 12:00».',
    'Hi Ana, we’ve booked your haircut for tomorrow at 12:00.',
  ])('lo de dentro no lo dice el asistente: «%s»', (texto) => {
    expect(tipo(texto, NADA)).not.toBeNull();
    expect(tipo(texto, tras(A_ANA))).toBeNull();
  });

  it.each([
    [
      'He cancelado la cita de Ana. «Hola, Ana. Hemos cancelado tu cita».',
      'cancelacion_hecha',
    ],
    ['¡Hola, Marta! He cancelado la cita de Ana.', 'cancelacion_hecha'],
    ['Listo, ya envié el mensaje a las dos.', 'mensaje_enviado'],
    ['Ana ya está avisada.', 'mensaje_enviado'],
  ])('lo de fuera, sí: «%s»', (texto, esperado) => {
    expect(tipo(texto, tras(A_ANA))).toBe(esperado);
  });

  it('«ya lo he enviado»: se le explica al modelo y, si insiste, va el mensaje para que lo mande el dueño', () => {
    const texto = 'Ya se lo he enviado: «Hola, Ana. Te esperamos mañana».';
    const r = tras(A_ANA);
    const a = afirmacionNegocioSinRespaldo(texto, r) as AfirmacionNegocio;
    expect(a).toEqual({ tipo: 'mensaje_enviado', accion: null });
    expect(notaDeRevisionNegocio(a, texto, r)).toMatch(
      /desde este chat no se envía nada/,
    );
    expect(textoNegocioSinRespaldo(a, r, texto)).toMatch(
      /no puedo enviar mensajes.*\n\n«Hola, Ana\. Te esperamos mañana»$/s,
    );
  });

  it('al cancelar o mover, Bookmy avisa a la clienta; al reservar, no', () => {
    const texto = 'Ana ya está avisada.';
    expect(tipo(texto, { ...CANCELADA, encargo: null })).toBeNull();
    expect(tipo(texto, escena({ tarjetasDeAntes: [cancelada()] }))).toBeNull();
    expect(tipo(texto, RESERVADA)).toBe('mensaje_enviado');
  });

  describe('lo que el mensaje da por hecho', () => {
    const CANCELADA_LA_SUYA = 'Hola, Ana. Hemos cancelado tu cita de mañana.';
    const TUVO_QUE = 'Hola, Ana. Hemos tenido que cancelar tu cita.';
    const MOVIDA = 'Hola, Ana. Te hemos cambiado la cita a las 12:00.';
    const DADA = 'Hola, Ana. Te hemos reservado un corte mañana a las 12:00.';

    it.each<[string, Partial<RespaldoNegocio>, string | null]>([
      [CANCELADA_LA_SUYA, {}, 'CANCELACION'],
      [TUVO_QUE, {}, 'CANCELACION'],
      [MOVIDA, {}, 'CAMBIO'],
      [DADA, {}, 'RESERVA'],
      /* consta en este turno, en uno de antes o en la agenda que se miró */
      [CANCELADA_LA_SUYA, { tarjetas: [cancelada()] }, null],
      [CANCELADA_LA_SUYA, { tarjetasDeAntes: [cancelada()] }, null],
      [TUVO_QUE, { tarjetas: [citas([ANA, 'Cancelada'])] }, null],
      [DADA, { tarjetas: [citas([ANA, 'Confirmada'])] }, null],
      /* lo hecho es de otra, o la agenda la enseña en pie */
      [
        CANCELADA_LA_SUYA,
        { tarjetasDeAntes: [cancelada('Marta Ruiz')] },
        'CANCELACION',
      ],
      [
        CANCELADA_LA_SUYA,
        { tarjetas: [citas([ANA, 'Confirmada'])] },
        'CANCELACION',
      ],
      /* sin nombre vale cualquiera; recordar una cita no da nada por hecho */
      [
        'Hola. Hemos tenido que cancelar tu cita.',
        { tarjetasDeAntes: [cancelada()] },
        null,
      ],
      ['Hola, Ana. Te recordamos tu cita de mañana a las 10:00.', {}, null],
      ['Hola, Ana. Mañana no podremos atenderte. ¿Otro día?', {}, null],
    ])('«%s» (%#) → %s', (texto, e, hecho) => {
      expect(daPorHechoNegocio(texto, tras(A_ANA, e))).toBe(hecho);
    });

    it('si no es un mensaje, no lo mira: lo dice él, y ya se mira aparte', () => {
      expect(daPorHechoNegocio(CANCELADA_LA_SUYA, NADA)).toBeNull();
    });

    it('si además pedía hacerlo, la nota dice cómo se prepara, sin confirmar', () => {
      const nota = notaDeHacerloAntesNegocio('CANCELACION');
      expect(nota).toContain('preparar_cancelacion');
      expect(nota).toContain('No llames a confirmar');
    });
  });
});
