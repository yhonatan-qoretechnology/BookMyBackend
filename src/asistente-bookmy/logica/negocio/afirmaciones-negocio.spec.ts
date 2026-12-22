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

  it('no hay huecos: vale si se buscaron o se revalidó el hueco', () => {
    const texto = 'Ese hueco ya no está y no quedan huecos el viernes.';
    expect(tipo(texto, NADA)).toBe('sin_buscar_huecos');
    expect(tipo(texto, escena({ herramientas: ['confirmar'] }))).toBeNull();
    expect(
      tipo(texto, escena({ herramientas: ['preparar_reserva'] })),
    ).toBeNull();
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
