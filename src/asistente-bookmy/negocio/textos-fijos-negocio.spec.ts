import {
  afirmacionNegocioSinRespaldo,
  RespaldoNegocio,
} from '../logica/negocio/afirmaciones-negocio';
import { TarjetaNegocio } from './asistente-negocio.tipos';
import { PropuestaNegocio } from './memoria-negocio';
import {
  diaDeLaFechaNegocio,
  fechaDeLaCitaAlDia,
  sinLosHuecosDeLaPropuesta,
  soloInformaJuntoA,
  tarjetaConFechasDeHoy,
  textoDeLoHechoNegocio,
  textoDePropuestaNegocio,
  textoFijoNegocio,
} from './textos-fijos-negocio';

/* Hoy es el martes 22 de diciembre de 2026 en Madrid. Los nombres van
   sin tildes, como en la base de datos: el texto los copia tal cual. */
const HOY = '2026-12-22';
const ZONA = 'Europe/Madrid';
const tarjeta = (t: Record<string, unknown>) => t as unknown as TarjetaNegocio;

const ANA = { id: 7, nombre: 'Ana López', contacto: '…678 · a***@gmail.com' };
const NURIA = { id: 9, nombre: 'Nuria Lopez', contacto: null };
const ELENA = { id: 11, nombre: 'Elena Soto', contacto: null };

const TRAMO = {
  servicioId: 1,
  servicio: 'Corte de pelo',
  profesionalId: 2,
  profesional: 'Lucia Fernandez',
  inicio: '2026-12-23T09:00:00.000Z',
  fin: '2026-12-23T09:30:00.000Z',
  duracion: 30,
  importe: 20,
  moneda: 'EUR',
};

const reserva = (p: Partial<PropuestaNegocio> = {}): PropuestaNegocio => ({
  ref: 'p3',
  tipo: 'RESERVA',
  turno: 2,
  expiraEn: '2026-12-22T09:20:00.000Z',
  clienteId: 7,
  clienteNombre: 'Ana López',
  cliente: ANA,
  reserva: {
    sedeId: 1,
    sede: 'Demo Centro',
    direccion: null,
    dia: '2026-12-23',
    hora: '10:00',
    tramo: TRAMO,
    notas: null,
  },
  ...p,
});
const RESUMEN = tarjeta({
  tipo: 'resumen',
  propuesta: 'p3',
  sede: 'Demo Centro',
  direccion: null,
  fecha: 'miércoles 23 de diciembre',
  lineas: [
    {
      servicio: 'Corte de pelo',
      profesional: 'Lucia Fernandez',
      hora: '10:00',
      precio: '20,00 €',
    },
  ],
  total: '20,00 €',
  pago: 'Se paga en el local.',
  prueba: false,
  cliente: ANA,
});
const RESUMEN_EN = tarjeta({
  ...(RESUMEN as unknown as Record<string, unknown>),
  fecha: 'Wednesday 23 December',
});

/** Un cambio de la cita de Nuria: de mañana a las 13:00 al lunes 28 a las 10:30. */
const cambio = (p: Partial<PropuestaNegocio> = {}): PropuestaNegocio => ({
  ref: 'p5',
  tipo: 'CAMBIO',
  turno: 2,
  expiraEn: '2026-12-22T09:20:00.000Z',
  clienteId: 9,
  clienteNombre: 'Nuria Lopez',
  cliente: NURIA,
  citaId: 4,
  cita: {
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    fecha: 'mañana',
    hora: '13:00',
    profesional: 'Paula Gomez',
  },
  cambio: {
    sedeId: 1,
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    profesionalAnteriorId: 3,
    inicioAnterior: '2026-12-23T12:00:00.000Z',
    duracion: 30,
    nuevo: {
      dia: '2026-12-28',
      hora: '10:30',
      inicio: '2026-12-28T09:30:00.000Z',
      fin: '2026-12-28T10:00:00.000Z',
      profesionalId: 3,
      profesional: 'Paula Gomez',
    },
  },
  ...p,
});
const CAMBIO = tarjeta({
  tipo: 'cambio',
  propuesta: 'p5',
  cliente: NURIA,
  servicio: 'Corte de pelo',
  sede: 'Demo Centro',
  antes: { fecha: 'mañana', hora: '13:00', profesional: 'Paula Gomez' },
  despues: { fecha: 'el lunes 28', hora: '10:30', profesional: 'Paula Gomez' },
});

/** El cambio de medianoche: de hoy a las 23:30 con Paula a mañana a las 00:30 con Ivan. */
const cambioDeMedianoche = (): PropuestaNegocio =>
  cambio({
    cita: {
      servicio: 'Corte de pelo',
      sede: 'Demo Centro',
      fecha: 'hoy',
      hora: '23:30',
      profesional: 'Paula Gomez',
    },
    cambio: {
      ...cambio().cambio!,
      inicioAnterior: '2026-12-22T22:30:00.000Z',
      nuevo: {
        dia: '2026-12-23',
        hora: '00:30',
        inicio: '2026-12-22T23:30:00.000Z',
        fin: '2026-12-23T00:00:00.000Z',
        profesionalId: 4,
        profesional: 'Ivan Torres',
      },
    },
  });
const CAMBIO_DE_MEDIANOCHE = tarjeta({
  ...(CAMBIO as unknown as Record<string, unknown>),
  antes: { fecha: 'hoy', hora: '23:30', profesional: 'Paula Gomez' },
  despues: { fecha: 'mañana', hora: '00:30', profesional: 'Ivan Torres' },
});

const CITA_ELENA = {
  servicio: 'Manicura semipermanente',
  sede: 'Demo Centro',
  fecha: 'el miércoles 30 de diciembre',
  hora: '17:00',
  profesional: 'Lucia Fernandez',
};
const cancelacion = (): PropuestaNegocio => ({
  ref: 'p4',
  tipo: 'CANCELACION',
  turno: 2,
  expiraEn: '2026-12-22T09:20:00.000Z',
  clienteId: 11,
  clienteNombre: 'Elena Soto',
  cliente: ELENA,
  citaId: 5,
  cita: CITA_ELENA,
});
const CANCELACION = tarjeta({
  tipo: 'cancelacion',
  propuesta: 'p4',
  cita: CITA_ELENA,
  prueba: false,
  cliente: ELENA,
});

const alta = (): PropuestaNegocio => ({
  ref: 'p6',
  tipo: 'ALTA_CLIENTE',
  turno: 2,
  expiraEn: '2026-12-22T09:20:00.000Z',
  clienteId: null,
  clienteNombre: 'Luis Gil',
  cliente: null,
  alta: { nombre: 'Luis Gil', telefono: '600111222', email: 'luis@x.es' },
});
const ALTA = tarjeta({
  tipo: 'alta_cliente',
  propuesta: 'p6',
  nombre: 'Luis Gil',
  telefono: '600111222',
  email: 'luis@x.es',
  aviso: 'Al darlo de alta, el cliente acepta…',
});

const CONFIRMADA = tarjeta({
  tipo: 'confirmada',
  citas: [
    {
      id: 1,
      servicio: 'Corte de pelo',
      profesional: 'Lucia Fernandez',
      hora: '10:00',
    },
  ],
  sede: 'Demo Centro',
  direccion: null,
  fecha: 'miércoles 23 de diciembre',
  total: '20,00 €',
  pago: '',
  recordatorio: '',
  prueba: false,
  avisos: [],
  cliente: ANA,
});
const CANCELADA = tarjeta({
  tipo: 'cancelada',
  cita: {
    servicio: 'Manicura semipermanente',
    sede: 'Demo Centro',
    fecha: 'el miércoles 30 de diciembre',
    hora: '17:00',
  },
  prueba: false,
  cliente: ELENA,
});
const CAMBIADA = tarjeta({
  tipo: 'cambiada',
  citaId: 4,
  cliente: NURIA,
  servicio: 'Corte de pelo',
  sede: 'Demo Centro',
  fecha: 'lunes 28 de diciembre',
  hora: '10:30',
  profesional: 'Paula Gomez',
});
const CREADO = tarjeta({
  tipo: 'cliente_creado',
  cliente: { id: 20, nombre: 'Luis Gil', contacto: '…222 · l***@x.es' },
  texto: 'Ya puede reservar…',
});

/** Las otras citas de Ana (las que trae la propuesta de una reserva nueva). */
const OTRA = {
  dia: '2026-12-28',
  hora: '10:00',
  servicio: 'Corte de pelo',
  profesional: 'Lucia Fernandez',
  sedeNombre: 'Demo Centro',
};
const OTRA_NORTE = {
  dia: '2027-01-05',
  hora: '17:30',
  servicio: 'Tinte',
  profesional: 'Marcos Ruiz',
  sedeNombre: 'Demo Norte',
};
const conOtras = (otras: unknown[]): PropuestaNegocio =>
  ({ ...reserva(), otrasCitas: otras }) as unknown as PropuestaNegocio;

const fijo = (
  tarjetas: TarjetaNegocio[],
  pendiente: PropuestaNegocio | null,
  idioma: 'es' | 'en' = 'es',
  hoy = HOY,
) => textoFijoNegocio({ tarjetas, pendiente, idioma, hoy, zona: ZONA });

describe('textoFijoNegocio: la propuesta nueva (D2)', () => {
  it('reserva: cliente, servicio, día junto a su hora, profesional y sede, y la pregunta con su botón', () => {
    expect(fijo([RESUMEN], reserva())).toBe(
      'He preparado la reserva de Corte de pelo para Ana López, mañana a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
    );
    expect(fijo([RESUMEN_EN], reserva(), 'en')).toBe(
      "I've prepared Ana López's Corte de pelo booking for tomorrow at 10:00 with Lucia Fernandez at Demo Centro. Shall I confirm it? (or press Confirm)",
    );
  });

  it('cambio: el antes y el después, cada día junto a su hora, y «al lunes», nunca «a el»', () => {
    const texto = fijo([CAMBIO], cambio());
    expect(texto).toBe(
      'He preparado el cambio de la cita de Corte de pelo de Nuria Lopez: pasa de mañana a las 13:00 con Paula Gomez al lunes 28 a las 10:30 con Paula Gomez. ¿Lo confirmo? (o pulsa Confirmar)',
    );
    expect(texto).not.toMatch(/\ba el\b|\bde el\b/);
    expect(fijo([CAMBIO], cambio(), 'en')).toBe(
      "I've prepared the change to Nuria Lopez's Corte de pelo appointment: from tomorrow at 13:00 with Paula Gomez to Monday 28 at 10:30 with Paula Gomez. Shall I confirm it? (or press Confirm)",
    );
  });

  it('cambio que cruza la medianoche: «de hoy a las 23:30» y «a mañana a las 00:30», con su profesional', () => {
    expect(fijo([CAMBIO_DE_MEDIANOCHE], cambioDeMedianoche())).toBe(
      'He preparado el cambio de la cita de Corte de pelo de Nuria Lopez: pasa de hoy a las 23:30 con Paula Gomez a mañana a las 00:30 con Ivan Torres. ¿Lo confirmo? (o pulsa Confirmar)',
    );
    expect(fijo([CAMBIO_DE_MEDIANOCHE], cambioDeMedianoche(), 'en')).toBe(
      "I've prepared the change to Nuria Lopez's Corte de pelo appointment: from today at 23:30 with Paula Gomez to tomorrow at 00:30 with Ivan Torres. Shall I confirm it? (or press Confirm)",
    );
  });

  it('cancelación: cliente, servicio, día y hora; su botón es «Sí, cancelar»', () => {
    expect(fijo([CANCELACION], cancelacion())).toBe(
      'He preparado la cancelación de la cita de Manicura semipermanente de Elena Soto del miércoles 30 de diciembre a las 17:00. ¿La cancelo? (o pulsa «Sí, cancelar»)',
    );
    expect(fijo([CANCELACION], cancelacion(), 'en')).toBe(
      'I\'ve prepared the cancellation of Elena Soto\'s Manicura semipermanente appointment on Wednesday 30 December at 17:00. Shall I cancel it? (or press "Yes, cancel")',
    );
  });

  it('alta: el nombre y solo los contactos enmascarados', () => {
    const es = fijo([ALTA], alta());
    expect(es).toBe(
      'He preparado el alta de Luis Gil con el teléfono …222 y el email l***@x.es. ¿La confirmo? (o pulsa Confirmar)',
    );
    const en = fijo([ALTA], alta(), 'en');
    expect(en).toBe(
      "I've prepared Luis Gil's sign-up as a client, with phone …222 and email l***@x.es. Shall I confirm it? (or press Confirm)",
    );
    for (const t of [es, en]) {
      expect(t).not.toContain('600111222');
      expect(t).not.toContain('luis@x.es');
    }
  });

  it('los nombres letra a letra como en la tarjeta, sin añadir tildes', () => {
    const texto = fijo([CAMBIO_DE_MEDIANOCHE], cambioDeMedianoche()) ?? '';
    for (const nombre of ['Nuria Lopez', 'Paula Gomez', 'Ivan Torres']) {
      expect(texto).toContain(nombre);
    }
    expect(texto).not.toMatch(/Iván|Gómez|López/);
    const jorge = fijo(
      [
        tarjeta({
          ...(RESUMEN as unknown as Record<string, unknown>),
          cliente: { id: 8, nombre: 'Jorge Pena', contacto: null },
        }),
      ],
      reserva({ clienteNombre: 'Jorge Pena' }),
    );
    expect(jorge).toContain('para Jorge Pena,');
    expect(jorge).not.toContain('Peña');
  });
});

describe('textoFijoNegocio: el aviso de que el cliente ya tiene citas (D2)', () => {
  it('una: «Ojo: … ya tiene cita de …; esto crea otra. Si querías moverla, dímelo.»', () => {
    expect(fijo([RESUMEN], conOtras([OTRA]))).toBe(
      'He preparado la reserva de Corte de pelo para Ana López, mañana a las 10:00 con Lucia Fernandez en Demo Centro. Ojo: Ana López ya tiene cita de Corte de pelo el lunes 28 a las 10:00; esto crea otra. Si querías moverla, dímelo. ¿La confirmo? (o pulsa Confirmar)',
    );
    expect(fijo([RESUMEN_EN], conOtras([OTRA]), 'en')).toBe(
      "I've prepared Ana López's Corte de pelo booking for tomorrow at 10:00 with Lucia Fernandez at Demo Centro. Heads up: Ana López already has an appointment for Corte de pelo on Monday 28 at 10:00; this creates another one. If you meant to move it, tell me. Shall I confirm it? (or press Confirm)",
    );
  });

  it('varias: cuántas y cuáles (la sede solo si es otra); con más de tres, «y N más»', () => {
    expect(fijo([RESUMEN], conOtras([OTRA, OTRA_NORTE]))).toContain(
      'Ojo: Ana López ya tiene 2 citas: Corte de pelo el lunes 28 a las 10:00 y Tinte el martes 5 de enero a las 17:30 en Demo Norte; esto crea otra. Si querías mover una, dímelo.',
    );
    expect(fijo([RESUMEN_EN], conOtras([OTRA, OTRA_NORTE]), 'en')).toContain(
      'Heads up: Ana López already has 2 appointments: Corte de pelo on Monday 28 at 10:00 and Tinte on Tuesday 5 January at 17:30 at Demo Norte; this creates another one. If you meant to move one of them, tell me.',
    );
    const cinco = [OTRA, OTRA_NORTE, OTRA, OTRA_NORTE, OTRA];
    expect(fijo([RESUMEN], conOtras(cinco))).toContain(
      'ya tiene 5 citas: Corte de pelo el lunes 28 a las 10:00, Tinte el martes 5 de enero a las 17:30 en Demo Norte, Corte de pelo el lunes 28 a las 10:00 y 2 más; esto crea otra.',
    );
  });

  it('con más de las que se guardan: «más de 3 citas: a, b, c y más», nunca «3 citas» (R4M-09)', () => {
    const tres = {
      ...conOtras([OTRA, OTRA_NORTE, OTRA]),
      masOtrasCitas: true,
    } as PropuestaNegocio;
    expect(fijo([RESUMEN], tres)).toContain(
      'Ojo: Ana López ya tiene más de 3 citas: Corte de pelo el lunes 28 a las 10:00, Tinte el martes 5 de enero a las 17:30 en Demo Norte, Corte de pelo el lunes 28 a las 10:00 y más; esto crea otra. Si querías mover una, dímelo.',
    );
    expect(fijo([RESUMEN_EN], tres, 'en')).toContain(
      'Heads up: Ana López already has more than 3 appointments: Corte de pelo on Monday 28 at 10:00, Tinte on Tuesday 5 January at 17:30 at Demo Norte, Corte de pelo on Monday 28 at 10:00 and more; this creates another one.',
    );
    expect(fijo([RESUMEN], tres)).not.toContain('ya tiene 3 citas');
  });

  it('lo que no tiene la forma de una cita no cuenta', () => {
    for (const otras of [
      [{ dia: '2026-12-28', servicio: 'Corte' }],
      [{ dia: '2026-12-28', hora: 'pronto', servicio: 'Corte' }],
      [{ dia: '2026-12-28', hora: '10:00', servicio: 'Corte', profesional: 3 }],
      ['una cita'],
      [null],
      'nada',
    ]) {
      expect(fijo([RESUMEN], conOtras(otras as unknown[]))).toBe(
        fijo([RESUMEN], reserva()),
      );
    }
  });
});

describe('textoFijoNegocio: lo que hay al lado de la propuesta (R4M-02, R4M-07)', () => {
  const HUECOS = tarjeta({
    tipo: 'huecos',
    titulo: 'viernes, 25 de diciembre',
    fecha: 'el viernes 25',
    sede: 'Demo Centro',
    servicio: 'Corte de pelo',
    huecos: [
      {
        ref: 'h7',
        hora: '10:00',
        profesional: 'Lucia',
        texto: '10:00 con Lucia',
      },
    ],
  });
  const VARIOS = tarjeta({
    tipo: 'clientes',
    titulo: 'Clientes',
    clientes: [ANA, ELENA],
  });

  it('con otra cosa que elegir al lado, la dice y pide pulsar el botón (un «sí» escrito no valdría)', () => {
    const texto = textoFijoNegocio({
      tarjetas: [RESUMEN, HUECOS],
      pendiente: reserva(),
      idioma: 'es',
      hoy: HOY,
      zona: ZONA,
      paraLosHuecos: (refs) =>
        refs.includes('h7') ? { cliente: 'Bea Ruiz', mover: false } : null,
    });
    expect(texto).toBe(
      'He preparado la reserva de Corte de pelo para Ana López, mañana a las 10:00 con Lucia Fernandez en Demo Centro. También te dejo huecos de Corte de pelo el viernes 25 para Bea Ruiz: elige uno en su tarjeta. Si la reserva está bien, pulsa Confirmar en su tarjeta.',
    );
    expect(texto).not.toContain('¿La confirmo?');
    expect(
      textoFijoNegocio({
        tarjetas: [
          RESUMEN_EN,
          tarjeta({
            ...(HUECOS as unknown as Record<string, unknown>),
            fecha: 'Friday 25',
          }),
        ],
        pendiente: reserva(),
        idioma: 'en',
        hoy: HOY,
        zona: ZONA,
        paraLosHuecos: () => ({ cliente: 'Bea Ruiz', mover: true }),
      }),
    ).toBe(
      "I've prepared Ana López's Corte de pelo booking for tomorrow at 10:00 with Lucia Fernandez at Demo Centro. I've also left Corte de pelo slots on Friday 25 to move Bea Ruiz's appointment: pick one on their card. If the booking looks right, press Confirm on its card.",
    );
    expect(fijo([CANCELACION, VARIOS], cancelacion())).toContain(
      'También te dejo varios clientes: elige uno en su tarjeta. Para cancelarla, pulsa «Sí, cancelar» en su tarjeta.',
    );
    expect(fijo([CAMBIO, VARIOS], cambio())).toContain(
      'Si el cambio está bien, pulsa Confirmar en su tarjeta.',
    );
  });

  it('lo que solo informa (un cliente, lo hecho, la lista de citas al cancelar) no cambia la pregunta', () => {
    const uno = tarjeta({
      tipo: 'clientes',
      titulo: 'Cliente',
      clientes: [ANA],
    });
    expect(fijo([RESUMEN, uno], reserva())).toContain(
      '¿La confirmo? (o pulsa Confirmar)',
    );
    const citas = tarjeta({ tipo: 'citas', citas: [] });
    expect(fijo([CANCELACION, citas], cancelacion())).toContain(
      '¿La cancelo? (o pulsa «Sí, cancelar»)',
    );
  });

  it('sinLosHuecosDeLaPropuesta: quita la tarjeta de huecos de la que sale la propuesta, y solo esa', () => {
    const conRef = { ...reserva(), huecoRef: 'h7' } as PropuestaNegocio;
    expect(sinLosHuecosDeLaPropuesta([HUECOS, RESUMEN], conRef)).toEqual([
      RESUMEN,
    ]);
    expect(
      sinLosHuecosDeLaPropuesta([HUECOS, RESUMEN], {
        ...conRef,
        huecoRef: 'h1',
      } as PropuestaNegocio),
    ).toEqual([HUECOS, RESUMEN]);
    expect(sinLosHuecosDeLaPropuesta([HUECOS, RESUMEN], reserva())).toEqual([
      HUECOS,
      RESUMEN,
    ]);
    expect(sinLosHuecosDeLaPropuesta([HUECOS], null)).toEqual([HUECOS]);
  });

  it('soloInformaJuntoA: la regla de la puerta del «sí»', () => {
    expect(soloInformaJuntoA({ tipo: 'huecos' }, 'RESERVA')).toBe(false);
    expect(
      soloInformaJuntoA({ tipo: 'clientes', clientes: [1, 2] }, 'RESERVA'),
    ).toBe(false);
    expect(
      soloInformaJuntoA({ tipo: 'clientes', clientes: [1] }, 'RESERVA'),
    ).toBe(true);
    expect(soloInformaJuntoA({ tipo: 'citas' }, 'RESERVA')).toBe(false);
    expect(soloInformaJuntoA({ tipo: 'citas' }, 'CAMBIO')).toBe(true);
    expect(soloInformaJuntoA({ tipo: 'confirmada' }, 'RESERVA')).toBe(true);
    expect(soloInformaJuntoA({ tipo: 'aviso' }, 'RESERVA')).toBe(true);
  });
});

describe('textoFijoNegocio: lo hecho («Hecho: …»)', () => {
  it('cada tarjeta de algo hecho, en los dos idiomas', () => {
    const casos: Array<[TarjetaNegocio, string, string]> = [
      [
        CONFIRMADA,
        'Hecho: he reservado la cita de Corte de pelo de Ana López para mañana a las 10:00 con Lucia Fernandez en Demo Centro.',
        "Done: I've booked Ana López's Corte de pelo appointment for tomorrow at 10:00 with Lucia Fernandez at Demo Centro.",
      ],
      [
        CANCELADA,
        'Hecho: he cancelado la cita de Manicura semipermanente de Elena Soto del miércoles 30 de diciembre a las 17:00.',
        "Done: I've cancelled Elena Soto's Manicura semipermanente appointment on Wednesday 30 December at 17:00.",
      ],
      [
        CAMBIADA,
        'Hecho: he movido la cita de Corte de pelo de Nuria Lopez al lunes 28 a las 10:30 con Paula Gomez.',
        "Done: I've moved Nuria Lopez's Corte de pelo appointment to Monday 28 at 10:30 with Paula Gomez.",
      ],
      [
        CREADO,
        'Hecho: he dado de alta a Luis Gil con el teléfono …222 y el email l***@x.es.',
        "Done: I've added Luis Gil as a client, with phone …222 and email l***@x.es.",
      ],
    ];
    for (const [t, es, en] of casos) {
      expect(fijo([t], null)).toBe(es);
      expect(fijo([t], null, 'en')).toBe(en);
      expect(textoDeLoHechoNegocio(t, 'es', HOY)).toBe(es);
    }
  });

  it('lo hecho y una propuesta nueva en la misma respuesta: primero lo hecho', () => {
    const luis = reserva({
      clienteId: 20,
      clienteNombre: 'Luis Gil',
      cliente: { id: 20, nombre: 'Luis Gil', contacto: '…222 · l***@x.es' },
    });
    const suResumen = tarjeta({
      ...(RESUMEN as unknown as Record<string, unknown>),
      cliente: luis.cliente,
    });
    expect(fijo([CREADO, suResumen], luis)).toBe(
      'Hecho: he dado de alta a Luis Gil con el teléfono …222 y el email l***@x.es. He preparado la reserva de Corte de pelo para Luis Gil, mañana a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
    );
    /* Aunque la tarjeta de lo hecho vaya detrás. */
    expect(fijo([suResumen, CREADO], luis)).toBe(
      fijo([CREADO, suResumen], luis),
    );
  });

  it('sin tarjeta de propuesta ni de algo hecho, o con la de otra propuesta: null (vale el texto del modelo)', () => {
    expect(fijo([], reserva())).toBeNull();
    expect(fijo([tarjeta({ tipo: 'citas', citas: [] })], reserva())).toBeNull();
    expect(fijo([tarjeta({ tipo: 'huecos', huecos: [] })], null)).toBeNull();
    /* La tarjeta de una propuesta que ya no es la pendiente. */
    expect(fijo([RESUMEN], reserva({ ref: 'p9' }))).toBeNull();
    expect(fijo([RESUMEN], null)).toBeNull();
  });
});

describe('las fechas del texto, desde el mismo «hoy» que la tarjeta (RT-07)', () => {
  it('la reserva cuenta su día desde hoy: «mañana», «hoy», «el lunes 28»', () => {
    expect(fijo([RESUMEN], reserva(), 'es', '2026-12-23')).toContain(
      'para Ana López, hoy a las 10:00',
    );
    expect(
      fijo(
        [RESUMEN],
        reserva({
          reserva: { ...reserva().reserva!, dia: '2026-12-28' },
        }),
      ),
    ).toContain('para Ana López, el lunes 28 a las 10:00');
  });

  it('diaDeLaFechaNegocio: el día de una fecha como la escriben las tarjetas', () => {
    expect(diaDeLaFechaNegocio('mañana', HOY)).toBe('2026-12-23');
    expect(diaDeLaFechaNegocio('today', HOY)).toBe(HOY);
    expect(diaDeLaFechaNegocio('el lunes 28', HOY)).toBe('2026-12-28');
    expect(diaDeLaFechaNegocio('miércoles, 23 de diciembre', HOY)).toBe(
      '2026-12-23',
    );
    expect(diaDeLaFechaNegocio('el martes 5 de enero', HOY)).toBe('2027-01-05');
    expect(diaDeLaFechaNegocio('Friday 25 December', HOY)).toBe('2026-12-25');
    expect(diaDeLaFechaNegocio('2026-12-30', HOY)).toBe('2026-12-30');
    expect(diaDeLaFechaNegocio('pronto', HOY)).toBeNull();
    /* No hay ningún lunes 29 cerca: no se adivina. */
    expect(diaDeLaFechaNegocio('el lunes 29', HOY)).toBeNull();
  });

  it('tarjetaConFechasDeHoy: pasada la medianoche, el cambio y la cancelación dicen «hoy» donde decían «mañana»', () => {
    const ahora = new Date(
      '2026-12-22T23:10:00.000Z',
    ); /* 00:10 del 23 en Madrid */
    const p = cambio({ expiraEn: '2026-12-22T23:15:00.000Z' });
    expect(tarjetaConFechasDeHoy(CAMBIO, p, ZONA, ahora)).toMatchObject({
      antes: { fecha: 'hoy', hora: '13:00' },
      despues: { fecha: 'el lunes 28', hora: '10:30' },
    });
    /* El mismo día, la misma tarjeta. */
    expect(
      tarjetaConFechasDeHoy(
        CAMBIO,
        p,
        ZONA,
        new Date('2026-12-22T22:59:00.000Z'),
      ),
    ).toBe(CAMBIO);
    const c = { ...cancelacion(), expiraEn: '2026-12-22T23:15:00.000Z' };
    const manana = tarjeta({
      ...(CANCELACION as unknown as Record<string, unknown>),
      cita: { ...CITA_ELENA, fecha: 'mañana' },
    });
    expect(
      tarjetaConFechasDeHoy(
        manana,
        { ...c, cita: { ...CITA_ELENA, fecha: 'mañana' } },
        ZONA,
        ahora,
      ),
    ).toMatchObject({ cita: { fecha: 'hoy' } });
    /* La de otra propuesta o de otro tipo, tal cual. */
    expect(
      tarjetaConFechasDeHoy(CAMBIO, cambio({ ref: 'p9' }), ZONA, ahora),
    ).toBe(CAMBIO);
    expect(tarjetaConFechasDeHoy(RESUMEN, reserva(), ZONA, ahora)).toBe(
      RESUMEN,
    );
  });

  it('fechaDeLaCitaAlDia: la fecha guardada de la cita, contada desde hoy', () => {
    const c = {
      ...cancelacion(),
      expiraEn: '2026-12-22T23:15:00.000Z',
      cita: { ...CITA_ELENA, fecha: 'mañana' },
    };
    expect(
      fechaDeLaCitaAlDia(c, ZONA, new Date('2026-12-22T23:10:00.000Z')),
    ).toBe('hoy');
    expect(
      fechaDeLaCitaAlDia(c, ZONA, new Date('2026-12-22T22:50:00.000Z')),
    ).toBe('mañana');
    expect(fechaDeLaCitaAlDia(reserva(), ZONA)).toBeNull();
  });

  it('textoDePropuestaNegocio «otra vez» sin tarjeta cuenta la fecha guardada desde el día en que se preparó', () => {
    const c = {
      ...cancelacion(),
      expiraEn: '2026-12-22T23:15:00.000Z',
      cita: { ...CITA_ELENA, fecha: 'mañana' },
    };
    expect(
      textoDePropuestaNegocio({
        tarjeta: null,
        propuesta: c,
        idioma: 'es',
        hoy: '2026-12-23',
        zona: ZONA,
        modo: 'otra_vez',
      }),
    ).toBe(
      'Aquí tienes otra vez la cancelación de la cita de Manicura semipermanente de Elena Soto de hoy a las 17:00. ¿La cancelo? (o pulsa «Sí, cancelar»)',
    );
  });
});

describe('el filtro de afirmaciones de verdad no ve nada sin respaldo en los textos fijos', () => {
  const HERRAMIENTA: Record<string, string> = {
    RESERVA: 'preparar_reserva',
    CAMBIO: 'preparar_cambio',
    CANCELACION: 'preparar_cancelacion',
    ALTA_CLIENTE: 'preparar_alta_cliente',
  };
  /** La agenda de Ana con sus otras citas: respalda «Ana López ya tiene cita…». */
  const agendaDeAna = (idioma: 'es' | 'en') =>
    tarjeta({
      tipo: 'citas',
      citas: [
        {
          ref: 'c1',
          id: 1,
          servicio: 'Corte de pelo',
          sede: 'Demo Centro',
          fecha: idioma === 'en' ? 'Monday 28' : 'el lunes 28',
          hora: '10:00',
          profesional: 'Lucia Fernandez',
          estado: idioma === 'en' ? 'Confirmed' : 'Confirmada',
          cliente: ANA,
        },
        {
          ref: 'c2',
          id: 2,
          servicio: 'Tinte',
          sede: 'Demo Norte',
          fecha: idioma === 'en' ? 'Tuesday 5 January' : 'el martes 5 de enero',
          hora: '17:30',
          profesional: 'Marcos Ruiz',
          estado: idioma === 'en' ? 'Confirmed' : 'Confirmada',
          cliente: ANA,
        },
      ],
    });

  it('propuestas (nuevas y otra vez), con y sin el aviso, y lo hecho', () => {
    for (const idioma of ['es', 'en'] as const) {
      const resumen = idioma === 'en' ? RESUMEN_EN : RESUMEN;
      const propuestas: Array<
        [TarjetaNegocio, PropuestaNegocio, TarjetaNegocio[]]
      > = [
        [resumen, reserva(), []],
        [resumen, conOtras([OTRA]), [agendaDeAna(idioma)]],
        [resumen, conOtras([OTRA, OTRA_NORTE]), [agendaDeAna(idioma)]],
        [CAMBIO, cambio(), []],
        [CAMBIO_DE_MEDIANOCHE, cambioDeMedianoche(), []],
        [CANCELACION, cancelacion(), []],
        [ALTA, alta(), []],
      ];
      for (const [t, p, otras] of propuestas) {
        const respaldo: RespaldoNegocio = {
          idioma,
          hoy: HOY,
          tarjetas: [t, ...otras],
          herramientas: [
            HERRAMIENTA[p.tipo],
            ...(otras.length ? ['agenda'] : []),
          ],
          pendiente: { tipo: p.tipo, clienteNombre: p.clienteNombre },
          ejecutada: null,
        };
        const nueva = fijo([t], p, idioma) ?? '';
        const otraVez =
          textoDePropuestaNegocio({
            tarjeta: t,
            propuesta: p,
            idioma,
            hoy: HOY,
            zona: ZONA,
            modo: 'otra_vez',
          }) ?? '';
        for (const texto of [nueva, otraVez]) {
          expect(texto).not.toBe('');
          expect([
            texto,
            afirmacionNegocioSinRespaldo(texto, respaldo),
          ]).toEqual([texto, null]);
        }
      }
      const hechos: Array<[TarjetaNegocio, PropuestaNegocio['tipo'], string]> =
        [
          [CONFIRMADA, 'RESERVA', 'Ana López'],
          [CANCELADA, 'CANCELACION', 'Elena Soto'],
          [CAMBIADA, 'CAMBIO', 'Nuria Lopez'],
          [CREADO, 'ALTA_CLIENTE', 'Luis Gil'],
        ];
      for (const [t, tipo, clienteNombre] of hechos) {
        const texto = fijo([t], null, idioma) ?? '';
        const respaldo: RespaldoNegocio = {
          idioma,
          hoy: HOY,
          tarjetas: [t],
          herramientas: ['confirmar'],
          pendiente: null,
          ejecutada: { tipo, clienteNombre },
        };
        expect([texto, afirmacionNegocioSinRespaldo(texto, respaldo)]).toEqual([
          texto,
          null,
        ]);
      }
    }
  });
});
