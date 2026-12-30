import {
  afirmacionNegocioSinRespaldo,
  RespaldoNegocio,
} from '../logica/negocio/afirmaciones-negocio';
import { TarjetaNegocio } from './asistente-negocio.tipos';
import { PropuestaNegocio } from './memoria-negocio';
import { botonDelPanelNegocio } from '../logica/negocio/botones-negocio';
import {
  conLaPreguntaDeSiempreNegocio,
  diaDeLaFechaNegocio,
  fechaDeLaCitaAlDia,
  frasesDeLasTarjetasNegocio,
  pideAlgoMasQueElAlta,
  sinLaPreguntaDelServicioNegocio,
  sinLosHuecosDeLaPropuesta,
  soloInformaJuntoA,
  tarjetaConFechasDeHoy,
  textoDeLoHechoNegocio,
  textoDePropuestaNegocio,
  textoDeOtraHoraNegocio,
  textoFijoNegocio,
  textoNegocioLoQueFalta,
  textoNegocioOfreceCancelar,
  textoNegocioQuienAvisa,
  textoNegocioPreguntaDeSiempre,
  textoNegocioPropuestaQueYaNoEsta,
  textoNegocioRechazada,
} from './textos-fijos-negocio';
import { textoDeOtraHoraNegocio as otraHoraDeLaLogica } from '../logica/negocio/otra-hora-negocio';
import { textoNegocioRepregunta } from './prompt-negocio';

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

  /* R9B-3: tras llevar una cita a otra sede, el cliente tiene otra a la
     misma hora en otra sede: la cancelación dice de qué sede es. */
  it('cancelación con otra cita suya a esa hora en otra sede (conSuSede): dice su sede, también otra vez y en inglés', () => {
    const conSuSede = (): PropuestaNegocio => ({
      ...cancelacion(),
      conSuSede: true,
    });
    expect(fijo([CANCELACION], conSuSede())).toBe(
      'He preparado la cancelación de la cita de Manicura semipermanente de Elena Soto del miércoles 30 de diciembre a las 17:00 en Demo Centro. ¿La cancelo? (o pulsa «Sí, cancelar»)',
    );
    expect(fijo([CANCELACION], conSuSede(), 'en')).toBe(
      'I\'ve prepared the cancellation of Elena Soto\'s Manicura semipermanente appointment on Wednesday 30 December at 17:00 at Demo Centro. Shall I cancel it? (or press "Yes, cancel")',
    );
    const otraVez = (idioma: 'es' | 'en') =>
      textoDePropuestaNegocio({
        tarjeta: null,
        propuesta: conSuSede(),
        idioma,
        hoy: HOY,
        zona: ZONA,
        modo: 'otra_vez',
      });
    expect(otraVez('es')).toBe(
      'Aquí tienes otra vez la cancelación de la cita de Manicura semipermanente de Elena Soto del miércoles 30 de diciembre a las 17:00 en Demo Centro. ¿La cancelo? (o pulsa «Sí, cancelar»)',
    );
    expect(otraVez('en')).toBe(
      'Here\'s the cancellation of Elena Soto\'s Manicura semipermanente appointment again, on Wednesday 30 December at 17:00 at Demo Centro. Shall I cancel it? (or press "Yes, cancel")',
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
      'He preparado la reserva de Corte de pelo para Ana López, mañana a las 10:00 con Lucia Fernandez en Demo Centro. También te dejo huecos de Corte de pelo el viernes 25 para Bea Ruiz: elige uno en su tarjeta. Si la reserva está bien, pulsa Confirmar en su tarjeta antes de elegir un hueco: al elegirlo, esta reserva se descarta.',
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
      "I've prepared Ana López's Corte de pelo booking for tomorrow at 10:00 with Lucia Fernandez at Demo Centro. I've also left Corte de pelo slots on Friday 25 to move Bea Ruiz's appointment: pick one on their card. If the booking looks right, press Confirm on its card before picking a slot: picking one drops this booking.",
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

  /* Revisión H5 (vivo 3954-3956): con otra cita suya a esa hora en otra
     sede, el «Hecho» de la cancelación dice de qué sede era, como su
     propuesta (conSuSede). Sin el campo, como siempre (arriba). */
  it('H5 · la cancelación con conSuSede dice su sede, en los dos idiomas', () => {
    const conSede = (idioma: 'es' | 'en') =>
      textoFijoNegocio({
        tarjetas: [CANCELADA],
        pendiente: null,
        idioma,
        hoy: HOY,
        zona: ZONA,
        conSuSede: true,
      });
    expect(conSede('es')).toBe(
      'Hecho: he cancelado la cita de Manicura semipermanente de Elena Soto del miércoles 30 de diciembre a las 17:00 en Demo Centro.',
    );
    expect(conSede('en')).toBe(
      "Done: I've cancelled Elena Soto's Manicura semipermanente appointment on Wednesday 30 December at 17:00 at Demo Centro.",
    );
    /* Solo la cancelación: lo demás ya dice su sede o no la lleva. */
    expect(
      textoDeLoHechoNegocio(CAMBIADA, 'es', HOY, { conSuSede: true }),
    ).toBe(textoDeLoHechoNegocio(CAMBIADA, 'es', HOY));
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

/* ── Quinta ronda ─────────────────────────────────────────────── */

/** La reserva de Marta Reyes (otra clienta) que sustituye a la de Ana. */
const MARTA = { id: 38, nombre: 'Marta Reyes', contacto: null };
const deMarta = (p: Partial<PropuestaNegocio> = {}): PropuestaNegocio =>
  reserva({
    ref: 'p16',
    turno: 3,
    clienteId: 38,
    clienteNombre: 'Marta Reyes',
    cliente: MARTA,
    ...p,
  });
const RESUMEN_MARTA = tarjeta({
  ...(RESUMEN as unknown as Record<string, unknown>),
  propuesta: 'p16',
  cliente: MARTA,
});
const RESUMEN_MARTA_EN = tarjeta({
  ...(RESUMEN_EN as unknown as Record<string, unknown>),
  propuesta: 'p16',
  cliente: MARTA,
});
const conDescarte = (
  tarjetas: TarjetaNegocio[],
  pendiente: PropuestaNegocio,
  descartada: unknown,
  idioma: 'es' | 'en' = 'es',
  mensaje: string | null = null,
) =>
  textoFijoNegocio({
    tarjetas,
    pendiente,
    idioma,
    hoy: HOY,
    zona: ZONA,
    descartada,
    mensaje,
  });

describe('E6 (FD-10): la propuesta que se descarta al preparar otra', () => {
  it('otra clienta: lo dice antes de la nueva, y la pregunta sigue siendo la de la nueva', () => {
    expect(conDescarte([RESUMEN_MARTA], deMarta(), reserva())).toBe(
      'La reserva de Ana López que preparé queda descartada; si la quieres, dímelo. He preparado la reserva de Corte de pelo para Marta Reyes, mañana a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
    );
    expect(conDescarte([RESUMEN_MARTA_EN], deMarta(), reserva(), 'en')).toBe(
      "The booking for Ana López that I prepared is dropped; if you still want it, tell me. I've prepared Marta Reyes's Corte de pelo booking for tomorrow at 10:00 with Lucia Fernandez at Demo Centro. Shall I confirm it? (or press Confirm)",
    );
  });

  it('el mismo cliente con otro servicio, o dos días en el mismo turno: lo dice, con el servicio', () => {
    const manicura = reserva({
      ref: 'p2',
      turno: 1,
      reserva: {
        ...reserva().reserva!,
        tramo: { ...TRAMO, servicioId: 5, servicio: 'Manicura' },
      },
    });
    expect(conDescarte([RESUMEN], reserva(), manicura)).toMatch(
      /^La reserva de Manicura para Ana López que preparé queda descartada; si la quieres, dímelo\. He preparado la reserva de Corte de pelo para Ana López/,
    );
    const elJueves = reserva({
      ref: 'p2',
      reserva: { ...reserva().reserva!, dia: '2026-12-24' },
    });
    expect(conDescarte([RESUMEN], reserva(), elJueves)).toMatch(
      /^La reserva de Corte de pelo para Ana López que preparé queda descartada/,
    );
  });

  it('cancelar o mover la misma cita es cambiar de idea sobre ella: sin aviso; otra cita, con él', () => {
    const cancelarLaDeNuria = { ...cambio(), ref: 'p2', tipo: 'CANCELACION' };
    expect(conDescarte([CAMBIO], cambio(), cancelarLaDeNuria)).toBe(
      fijo([CAMBIO], cambio()),
    );
    expect(
      conDescarte([CAMBIO], cambio(), { ...cancelarLaDeNuria, citaId: 99 }),
    ).toMatch(
      /^La cancelación de la cita de Corte de pelo de Nuria Lopez que preparé queda descartada; si la quieres, dímelo\. He preparado el cambio/,
    );
  });

  it('otro tipo: la cancelación o el cambio que preparé quedan descartados', () => {
    expect(conDescarte([RESUMEN], reserva(), cancelacion())).toMatch(
      /^La cancelación de la cita de Elena Soto que preparé queda descartada; si la quieres, dímelo\. He preparado/,
    );
    expect(conDescarte([RESUMEN], reserva(), cambio())).toMatch(
      /^El cambio de la cita de Nuria Lopez que preparé queda descartado; si lo quieres, dímelo\. He preparado/,
    );
    expect(conDescarte([RESUMEN_EN], reserva(), alta(), 'en')).toMatch(
      /^The sign-up for Luis Gil that I prepared is dropped; if you still want it, tell me\. I've prepared/,
    );
  });

  it('la misma rehecha (otra hora, otro día en otro turno, la misma ref) o lo que no es una propuesta: nada', () => {
    const solo = fijo([RESUMEN], reserva());
    const antes = reserva({
      ref: 'p2',
      turno: 1,
      reserva: { ...reserva().reserva!, dia: '2026-12-24', hora: '11:00' },
    });
    for (const descartada of [
      antes,
      reserva(),
      null,
      undefined,
      'p2',
      { tipo: 'OTRA_COSA', clienteNombre: 'Marta' },
      { ref: 'p2' },
    ]) {
      expect(conDescarte([RESUMEN], reserva(), descartada)).toBe(solo);
    }
    /* Un alta con el nombre corregido es la misma; con otro nombre, otra. */
    const reyez = { ...alta(), ref: 'p5', clienteNombre: 'Luis Gli' };
    expect(conDescarte([ALTA], alta(), reyez)).toBe(fijo([ALTA], alta()));
    expect(
      conDescarte([ALTA], alta(), {
        ...alta(),
        ref: 'p5',
        clienteNombre: 'Sara Gil',
      }),
    ).toMatch(/^El alta de Sara Gil que preparé queda descartada/);
  });

  it('Confirmar sobre una propuesta que ya no está: un texto fijo corto, sin hacer nada', () => {
    expect(
      textoNegocioPropuestaQueYaNoEsta({
        idioma: 'es',
        propuesta: reserva(),
        motivo: 'sustituida',
        por: deMarta(),
      }),
    ).toBe(
      'Esa propuesta ya no está: quedó descartada al preparar la reserva de Marta Reyes, así que no he hecho nada. Si aún quieres la reserva de Ana López, dímelo y la preparo de nuevo.',
    );
    expect(
      textoNegocioPropuestaQueYaNoEsta({
        idioma: 'en',
        propuesta: reserva(),
        motivo: 'sustituida',
        por: deMarta(),
      }),
    ).toBe(
      "That proposal is no longer there: it was dropped when I prepared the booking for Marta Reyes, so I haven't done anything. If you still want the booking for Ana López, tell me and I'll prepare it again.",
    );
    expect(
      textoNegocioPropuestaQueYaNoEsta({
        idioma: 'es',
        propuesta: cambio(),
        motivo: 'caducada',
      }),
    ).toBe(
      'Esa propuesta ya no está: caducó sin confirmarse, así que no he hecho nada. Si aún quieres el cambio de la cita de Nuria Lopez, dímelo y lo preparo de nuevo.',
    );
    expect(
      textoNegocioPropuestaQueYaNoEsta({ idioma: 'es', motivo: 'rechazada' }),
    ).toBe(
      'Esa propuesta ya no está: me dijiste que no la querías, así que no he hecho nada. Si aún la quieres, dímelo y la preparo de nuevo.',
    );
    expect(textoNegocioPropuestaQueYaNoEsta({ idioma: 'es' })).toBe(
      'Esa propuesta ya no está: se descartó o caducó sin confirmarse, así que no he hecho nada. Si aún la quieres, dímelo y la preparo de nuevo.',
    );
    expect(
      textoNegocioPropuestaQueYaNoEsta({
        idioma: 'en',
        propuesta: 'p8',
        motivo: 42,
        por: [],
      }),
    ).toBe(
      "That proposal is no longer there: it was dropped or expired before it was confirmed, so I haven't done anything. If you still want it, tell me and I'll prepare it again.",
    );
    /* Del mismo cliente, con el servicio para distinguirlas. */
    expect(
      textoNegocioPropuestaQueYaNoEsta({
        idioma: 'es',
        propuesta: reserva(),
        motivo: 'sustituida',
        por: reserva({
          ref: 'p9',
          reserva: {
            ...reserva().reserva!,
            tramo: { ...TRAMO, servicioId: 5, servicio: 'Manicura' },
          },
        }),
      }),
    ).toBe(
      'Esa propuesta ya no está: quedó descartada al preparar la reserva de Manicura para Ana López, así que no he hecho nada. Si aún quieres la reserva de Corte de pelo para Ana López, dímelo y la preparo de nuevo.',
    );
  });

  it('con huecos de otro cliente al lado, pide confirmar antes de elegir uno; sin saber de quién son, no', () => {
    const HUECOS = tarjeta({
      tipo: 'huecos',
      titulo: 'martes, 29 de diciembre',
      fecha: 'el martes 29',
      sede: 'Demo Centro',
      servicio: 'Corte de pelo',
      huecos: [
        { ref: 'h20', hora: '10:30', profesional: 'Marco', texto: '10:30' },
      ],
    });
    const base = {
      tarjetas: [RESUMEN, HUECOS],
      pendiente: reserva(),
      idioma: 'es' as const,
      hoy: HOY,
      zona: ZONA,
    };
    expect(
      textoFijoNegocio({
        ...base,
        paraLosHuecos: () => ({ cliente: 'Marta Reyes', mover: false }),
      }),
    ).toMatch(
      /Si la reserva está bien, pulsa Confirmar en su tarjeta antes de elegir un hueco: al elegirlo, esta reserva se descarta\.$/,
    );
    expect(textoFijoNegocio(base)).toMatch(
      /Si la reserva está bien, pulsa Confirmar en su tarjeta\.$/,
    );
  });
});

describe('FD-01: tras «Sí, pero a las 11», el «Ojo» no vuelve a invitar a mover la otra cita', () => {
  const OJO =
    'Ojo: Ana López ya tiene cita de Corte de pelo el lunes 28 a las 10:00; esto crea otra.';

  it('«sí, pero» con otra hora, «no la muevas», o la misma reserva rehecha: el aviso sin la pista', () => {
    const nueva = conOtras([OTRA]);
    for (const mensaje of [
      'Sí, pero a las 11',
      'sí pero el jueves',
      'Vale, pero mejor con Marco',
      'Yes, but at 11',
      'No, el corte no lo muevas, es otra cita',
    ]) {
      const texto = conDescarte([RESUMEN], nueva, null, 'es', mensaje) ?? '';
      expect(texto).toContain(OJO);
      expect(texto).not.toContain('moverla');
      expect(texto).toMatch(/¿La confirmo\? \(o pulsa Confirmar\)$/);
    }
    const antes = {
      ...conOtras([OTRA]),
      ref: 'p2',
      turno: 1,
      reserva: { ...reserva().reserva!, hora: '09:00' },
    };
    const rehecha = conDescarte([RESUMEN], nueva, antes) ?? '';
    expect(rehecha).toContain(OJO);
    expect(rehecha).not.toContain('moverla');
    expect(rehecha).not.toContain('descartada');
  });

  it('la primera vez, o si quiere mover, la pista se queda', () => {
    const nueva = conOtras([OTRA]);
    for (const mensaje of [
      null,
      'Resérvale a Ana una manicura mañana a las 10',
      'Sí, pero muévela a las 11',
      'sí',
    ]) {
      expect(conDescarte([RESUMEN], nueva, null, 'es', mensaje)).toContain(
        `${OJO} Si querías moverla, dímelo.`,
      );
    }
    expect(
      conDescarte([RESUMEN_EN], nueva, null, 'en', 'Yes, but at 11'),
    ).not.toContain('move it');
  });
});

describe('FL-13: la otra mitad del pedido', () => {
  const HUECOS_SOFIA = tarjeta({
    tipo: 'huecos',
    titulo: 'lunes, 28 de diciembre',
    fecha: 'el lunes 28',
    sede: 'Demo Playa',
    servicio: 'Manicura semipermanente',
    huecos: [
      { ref: 'h22', hora: '16:00', profesional: 'Paula', texto: '16:00' },
    ],
  });

  it('tras «Hecho: …», la tarjeta de huecos de al lado se nombra; lo que solo informa, no', () => {
    expect(
      textoFijoNegocio({
        tarjetas: [CREADO, HUECOS_SOFIA],
        pendiente: null,
        idioma: 'es',
        hoy: HOY,
        zona: ZONA,
        paraLosHuecos: () => ({ cliente: 'Luis Gil', mover: false }),
      }),
    ).toBe(
      'Hecho: he dado de alta a Luis Gil con el teléfono …222 y el email l***@x.es. También te dejo huecos de Manicura semipermanente el lunes 28 para Luis Gil: elige uno en su tarjeta.',
    );
    expect(
      textoFijoNegocio({
        tarjetas: [
          CREADO,
          { ...HUECOS_SOFIA, fecha: 'Monday 28' } as TarjetaNegocio,
        ],
        pendiente: null,
        idioma: 'en',
        hoy: HOY,
        zona: ZONA,
      }),
    ).toBe(
      "Done: I've added Luis Gil as a client, with phone …222 and email l***@x.es. I've also left Manicura semipermanente slots on Monday 28: pick one on their card.",
    );
    const aviso = tarjeta({ tipo: 'aviso', texto: 'Hoy cerramos antes.' });
    const uno = tarjeta({
      tipo: 'clientes',
      titulo: 'Cliente',
      clientes: [ANA],
    });
    const varios = tarjeta({
      tipo: 'clientes',
      titulo: 'Clientes',
      clientes: [ANA, ELENA],
    });
    expect(fijo([CONFIRMADA, aviso, uno], null)).toBe(fijo([CONFIRMADA], null));
    expect(fijo([CONFIRMADA, varios], null)).toBe(
      `${fijo([CONFIRMADA], null)} También te dejo varios clientes: elige uno en su tarjeta.`,
    );
    /* Al cancelar, la lista de citas de la que sale solo informa. */
    const citas = tarjeta({ tipo: 'citas', titulo: 'Citas', citas: [] });
    expect(fijo([CANCELADA, citas], null)).toBe(fijo([CANCELADA], null));
  });

  it('un alta que pedía algo más dice que luego sigue con ello', () => {
    const pedido =
      'Da de alta a Luis Gil, 600111222, luis@x.es, y ponle una manicura el lunes x la tarde en playa';
    const es = textoFijoNegocio({
      tarjetas: [ALTA],
      pendiente: alta(),
      idioma: 'es',
      hoy: HOY,
      zona: ZONA,
      mensaje: pedido,
    });
    expect(es).toBe(
      'He preparado el alta de Luis Gil con el teléfono …222 y el email l***@x.es. Cuando confirmes el alta, sigo con lo demás que me pediste. ¿La confirmo? (o pulsa Confirmar)',
    );
    expect(
      textoFijoNegocio({
        tarjetas: [ALTA],
        pendiente: alta(),
        idioma: 'en',
        hoy: HOY,
        zona: ZONA,
        mensaje:
          'Add Luis Gil, 600111222, luis@x.es and book him a manicure on Monday',
      }),
    ).toContain(
      "Once you confirm the sign-up, I'll carry on with the rest of what you asked. Shall I confirm it? (or press Confirm)",
    );
    expect(
      textoFijoNegocio({
        tarjetas: [ALTA],
        pendiente: alta(),
        idioma: 'es',
        hoy: HOY,
        zona: ZONA,
        mensaje: 'Da de alta a Luis Gil, teléfono 600 111 222, email luis@x.es',
      }),
    ).toBe(fijo([ALTA], alta()));
  });

  it('pideAlgoMasQueElAlta: reservas, huecos, días y horas, sin contar sus contactos', () => {
    for (const si of [
      'dala de alta y ponle una manicura el lunes x la tarde en playa',
      'Da de alta a Sofia y resérvale corte mañana',
      'alta de Hugo, 600111222, y búscale hueco el viernes',
      'Add her and book a haircut tomorrow',
      'da de alta a Ana y a las 5 le hago el tinte',
    ]) {
      expect([si, pideAlgoMasQueElAlta(si)]).toEqual([si, true]);
    }
    for (const no of [
      'Da de alta a Begoña Lasa, teléfono 612 345 678, email bego@x.es',
      'alta: Hugo Serrano, +34 600-111-222, hugo.serrano@mail.com',
      'Dala de alta, que luego más tarde te digo',
      'Add Ana Ruiz, phone 600111222',
      '',
      null,
    ]) {
      expect([no, pideAlgoMasQueElAlta(no)]).toEqual([no, false]);
    }
  });
});

describe('E4: el alta con un cliente muy parecido en la cartera', () => {
  const altaDe = (nombre: string, parecidos: unknown): PropuestaNegocio =>
    ({
      ...alta(),
      clienteNombre: nombre,
      alta: { nombre, telefono: '600111222', email: 'x@x.es' },
      parecidos,
    }) as unknown as PropuestaNegocio;
  const tarjetaDe = (nombre: string, extra: Record<string, unknown> = {}) =>
    tarjeta({
      ...(ALTA as unknown as Record<string, unknown>),
      nombre,
      email: 'x@x.es',
      ...extra,
    });

  it('una clienta parecida: el aviso y una pregunta en la que «sí» es «dala de alta igualmente»', () => {
    expect(
      fijo(
        [tarjetaDe('Marta Reyez')],
        altaDe('Marta Reyez', [{ nombre: 'Marta Reyes' }]),
      ),
    ).toBe(
      'He preparado el alta de Marta Reyez con el teléfono …222 y el email x***@x.es. Ojo: ya hay una clienta parecida: Marta Reyes. Si es ella, dímelo y no la doy de alta. Si no es ella, ¿la doy de alta igualmente? (o pulsa Confirmar)',
    );
    expect(
      fijo(
        [tarjetaDe('Marta Reyez')],
        altaDe('Marta Reyez', ['Marta Reyes']),
        'en',
      ),
    ).toBe(
      "I've prepared Marta Reyez's sign-up as a client, with phone …222 and email x***@x.es. Heads up: there's already a client with a similar name: Marta Reyes. If it's her, tell me and I won't add her. If it's not her, shall I add her anyway? (or press Confirm)",
    );
  });

  it('un cliente, el mismo nombre, sin saber el sexo, o varios', () => {
    expect(
      fijo([tarjetaDe('Hugo Serano')], altaDe('Hugo Serano', ['Hugo Serrano'])),
    ).toContain(
      'Ojo: ya hay un cliente parecido: Hugo Serrano. Si es él, dímelo y no lo doy de alta. Si no es él, ¿lo doy de alta igualmente? (o pulsa Confirmar)',
    );
    expect(
      fijo([tarjetaDe('Luis Gil')], altaDe('Luis Gil', ['Luis Gil'])),
    ).toContain(
      'Ojo: ya hay un cliente con el mismo nombre: Luis Gil. Si es él, dímelo y no lo doy de alta.',
    );
    expect(
      fijo(
        [tarjetaDe('Alex Ruiz')],
        altaDe('Alex Ruiz', [{ nombre: 'Alex Ruis' }]),
      ),
    ).toContain(
      'Ojo: ya hay un cliente con un nombre parecido: Alex Ruis. Si es esa persona, dímelo y no hago el alta. Si es otra persona, ¿hago el alta igualmente? (o pulsa Confirmar)',
    );
    expect(
      fijo(
        [tarjetaDe('Marta Reyez')],
        altaDe('Marta Reyez', [
          'Marta Reyes',
          'Marta Reyes',
          { nombre: 'Marta Rey' },
        ]),
      ),
    ).toContain(
      'Ojo: ya hay clientes con un nombre parecido: Marta Reyes y Marta Rey. Si es una de esas personas, dímelo y no hago el alta. Si es otra persona, ¿hago el alta igualmente? (o pulsa Confirmar)',
    );
  });

  it('los parecidos también valen desde la tarjeta; lo que no tiene su forma no cuenta', () => {
    expect(
      fijo(
        [tarjetaDe('Marta Reyez', { parecidos: ['Marta Reyes'] })],
        altaDe('Marta Reyez', undefined),
      ),
    ).toContain('Ojo: ya hay una clienta parecida: Marta Reyes.');
    for (const raros of [null, 'Marta Reyes', [3, null, {}], {}]) {
      expect(
        fijo([tarjetaDe('Marta Reyez')], altaDe('Marta Reyez', raros)),
      ).toBe(
        'He preparado el alta de Marta Reyez con el teléfono …222 y el email x***@x.es. ¿La confirmo? (o pulsa Confirmar)',
      );
    }
  });
});

describe('FD-11: el «Ojo» nombra los servicios en el idioma del texto', () => {
  it('con servicioPorIdioma, el del idioma; sin él, el guardado', () => {
    const otra = {
      ...OTRA,
      servicio: 'Haircut',
      servicioPorIdioma: { es: 'Corte de pelo', en: 'Haircut' },
    };
    expect(fijo([RESUMEN], conOtras([otra]))).toContain(
      'Ojo: Ana López ya tiene cita de Corte de pelo el lunes 28 a las 10:00',
    );
    expect(fijo([RESUMEN_EN], conOtras([otra]), 'en')).toContain('Haircut');
    expect(
      fijo([RESUMEN], conOtras([{ ...OTRA, servicio: 'Haircut' }])),
    ).toContain('ya tiene cita de Haircut');
  });
});

describe('FS-09: con algo pendiente, la otra hora que ya dio se ofrece, no se vuelve a pedir', () => {
  const otra = (
    mensaje: string | null,
    tipo: PropuestaNegocio['tipo'] = 'CAMBIO',
    idioma: 'es' | 'en' = 'es',
    hora: string | null = '11:00',
  ) => textoDeOtraHoraNegocio({ tipo, mensaje, idioma, hora });

  it('repite la hora y el día como los dijo y ofrece prepararlo', () => {
    expect(otra('Sí, pero a las 11:30')).toBe(
      '¿Te preparo el cambio a las 11:30?',
    );
    expect(otra('sí pero el miércoles a las 11', 'RESERVA')).toBe(
      '¿Te preparo la reserva el miércoles a las 11?',
    );
    expect(otra('Vale, pero a las 5 de la tarde', 'RESERVA')).toBe(
      '¿Te preparo la reserva a las 5 de la tarde?',
    );
    expect(otra('mejor mañana', 'RESERVA')).toBe(
      '¿Te preparo la reserva mañana?',
    );
    expect(otra('Sí, pero a las 11.30 de la mañana')).toBe(
      '¿Te preparo el cambio a las 11:30?',
    );
    expect(otra('Yes, but at 11:30', 'CAMBIO', 'en')).toBe(
      'Shall I set up the change at 11:30?',
    );
    expect(otra('Yes, but on Wednesday at 4 pm', 'RESERVA', 'en')).toBe(
      'Shall I set up the booking for Wednesday at 4 pm?',
    );
  });

  it('sin otra hora ni otro día, con la misma hora, o para una cancelación o un alta: null', () => {
    for (const mensaje of [
      'Sí',
      'Vale, gracias',
      'Sí, a las 11:00',
      'Llámala al 600 111 222',
      'escríbele a ana.11@x.es',
      '',
      null,
    ]) {
      expect([mensaje, otra(mensaje)]).toEqual([mensaje, null]);
    }
    expect(otra('Sí, pero a las 11:30', 'CANCELACION')).toBeNull();
    expect(otra('Sí, pero a las 11:30', 'ALTA_CLIENTE')).toBeNull();
    /* La misma hora en otro día sí es otra cosa. */
    expect(otra('Sí, a las 11:00 pero el jueves')).toBe(
      '¿Te preparo el cambio el jueves a las 11:00?',
    );
  });
});

/* ── Séptima ronda (23/12) ────────────────────────────────────── */

describe('R5F-07 y R5M-13: el «sí, pero…» se ofrece como lo dijo, sin lo que negó', () => {
  const otra = (
    mensaje: string,
    tipo: PropuestaNegocio['tipo'] = 'RESERVA',
    idioma: 'es' | 'en' = 'es',
  ) => textoDeOtraHoraNegocio({ tipo, mensaje, idioma, hora: '10:00' });

  it('lo negado no se ofrece; con dos horas vale la de detrás de «mejor»; si siguen siendo dos, nada', () => {
    expect(otra('No a las 10, mejor a las 11')).toBe(
      '¿Te preparo la reserva a las 11?',
    );
    expect(otra('a las 10 no, a las 11')).toBe(
      '¿Te preparo la reserva a las 11?',
    );
    expect(otra('Vale, pero no el lunes: el martes a las 11')).toBe(
      '¿Te preparo la reserva el martes a las 11?',
    );
    expect(otra('Not at 10, at 11 instead', 'RESERVA', 'en')).toBe(
      'Shall I set up the booking at 11?',
    );
    expect(otra('Sí, pero a las 10 o a las 11')).toBeNull();
    /* «¿no?» al final pregunta, no niega */
    expect(otra('Sí, a las 11, ¿no?')).toBe('¿Te preparo la reserva a las 11?');
  });

  it('«11h», «el 30», la franja y el profesional salen tal cual', () => {
    expect(otra('Sí, pero a las 11h')).toBe('¿Te preparo la reserva a las 11?');
    expect(otra('Sí, pero a las 11 horas')).toBe(
      '¿Te preparo la reserva a las 11?',
    );
    expect(otra('Sí, pero el 30')).toBe('¿Te preparo la reserva el 30?');
    expect(otra('Yes, but on the 30th', 'RESERVA', 'en')).toBe(
      'Shall I set up the booking for the 30th?',
    );
    expect(otra('Sí, pero el jueves por la tarde')).toBe(
      '¿Te preparo la reserva el jueves por la tarde?',
    );
    expect(otra('Sí, pero el jueves a las 5 de la tarde')).toBe(
      '¿Te preparo la reserva el jueves a las 5 de la tarde?',
    );
    expect(otra('Sí, pero a las 11 con Marco', 'CAMBIO')).toBe(
      '¿Te preparo el cambio a las 11 con Marco?',
    );
    expect(
      otra('Yes, but on Thursday afternoon with Marco', 'RESERVA', 'en'),
    ).toBe(
      'Shall I set up the booking for Thursday in the afternoon with Marco?',
    );
    /* Sin hora ni día, como antes: lo dice la nota del turno. */
    expect(otra('Sí, pero con Marco')).toBeNull();
    expect(otra('Sí, pero por la tarde')).toBeNull();
  });

  it('vive en logica/negocio, para que el filtro no cargue los textos fijos (R5F-19)', () => {
    expect(textoDeOtraHoraNegocio).toBe(otraHoraDeLaLogica);
  });
});

describe('R5M-03: lo que rechazó por escrito se dice, una vez y delante', () => {
  it('textoNegocioRechazada: cada tipo, en los dos idiomas; sin saber qué era, null', () => {
    expect(textoNegocioRechazada(reserva(), 'es')).toBe(
      'La reserva de Ana López queda descartada, como me dijiste.',
    );
    expect(textoNegocioRechazada(reserva(), 'en')).toBe(
      'The booking for Ana López is dropped, as you asked.',
    );
    expect(textoNegocioRechazada(cambio(), 'es')).toBe(
      'El cambio de la cita de Nuria Lopez queda descartado, como me dijiste.',
    );
    expect(textoNegocioRechazada(cancelacion(), 'es')).toBe(
      'La cancelación de la cita de Elena Soto queda descartada, como me dijiste.',
    );
    expect(textoNegocioRechazada(alta(), 'en')).toBe(
      'The sign-up for Luis Gil is dropped, as you asked.',
    );
    for (const nada of [null, undefined, 'p3', { ref: 'p9' }]) {
      expect(textoNegocioRechazada(nada, 'es')).toBeNull();
    }
  });

  it('textoFijoNegocio: delante de la propuesta nueva; sin tarjeta que contar, nada', () => {
    expect(
      textoFijoNegocio({
        tarjetas: [RESUMEN_MARTA],
        pendiente: deMarta(),
        idioma: 'es',
        hoy: HOY,
        zona: ZONA,
        rechazada: reserva(),
      }),
    ).toMatch(
      /^La reserva de Ana López queda descartada, como me dijiste\. He preparado la reserva de Corte de pelo para Marta Reyes/,
    );
    expect(
      textoFijoNegocio({
        tarjetas: [],
        pendiente: null,
        idioma: 'es',
        hoy: HOY,
        zona: ZONA,
        rechazada: reserva(),
      }),
    ).toBeNull();
  });
});

describe('R5M-05: todas las propuestas que se pierden en un turno se dicen', () => {
  it('Ana, luego Marta y luego Ana otra vez: se dice la de Marta, una vez', () => {
    const otraVezAna = reserva({ ref: 'p17', turno: 3 });
    const texto = textoFijoNegocio({
      tarjetas: [
        tarjeta({
          ...(RESUMEN as unknown as Record<string, unknown>),
          propuesta: 'p17',
        }),
      ],
      pendiente: otraVezAna,
      idioma: 'es',
      hoy: HOY,
      zona: ZONA,
      descartadas: [reserva(), deMarta(), deMarta()],
    });
    expect(texto).toMatch(
      /^La reserva de Marta Reyes que preparé queda descartada; si la quieres, dímelo\. He preparado la reserva de Corte de pelo para Ana López/,
    );
    expect(texto?.match(/queda descartada/g)).toHaveLength(1);
  });

  it('dos de otros clientes: las dos, en orden', () => {
    const deLuis = reserva({
      ref: 'p18',
      turno: 3,
      clienteId: 20,
      clienteNombre: 'Luis Gil',
      cliente: { id: 20, nombre: 'Luis Gil', contacto: null },
    });
    const texto = textoFijoNegocio({
      tarjetas: [RESUMEN_MARTA],
      pendiente: deMarta(),
      idioma: 'es',
      hoy: HOY,
      zona: ZONA,
      descartadas: [reserva(), deLuis],
    });
    expect(texto).toMatch(
      /^La reserva de Ana López que preparé queda descartada; si la quieres, dímelo\. La reserva de Luis Gil que preparé queda descartada; si la quieres, dímelo\. He preparado la reserva de Corte de pelo para Marta Reyes/,
    );
  });
});

/* Prueba en vivo del 23/12, V10 (msg 3492): en inglés, con el panel en
   español (el idioma de la cuenta), el texto decía «(or press Confirm)»
   y el botón pone «Confirmar». Los botones se nombran como los enseña el
   panel, en el idioma de la cuenta; lo demás, en el de la conversación. */
describe('V10: los botones, como los enseña el panel (el idioma de la cuenta)', () => {
  const HOY_3492 = '2026-12-23';
  const ELENA_3492 = {
    id: 42,
    nombre: 'Elena Soto',
    contacto: '…006 · e***@bookmydemo.es',
  };
  const P26 = reserva({
    ref: 'p26',
    turno: 1,
    clienteId: 42,
    clienteNombre: 'Elena Soto',
    cliente: ELENA_3492,
    reserva: {
      sedeId: 5,
      sede: 'Demo Centro',
      direccion: 'Calle Larios 5, Malaga',
      dia: '2027-01-15',
      hora: '13:00',
      tramo: {
        ...TRAMO,
        servicio: 'Tratamiento facial',
        inicio: '2027-01-15T12:00:00.000Z',
        fin: '2027-01-15T12:45:00.000Z',
        duracion: 45,
        importe: 40,
      },
      notas: null,
    },
  });
  /* Las dos tarjetas de 3492: el cliente que encontró y la reserva. */
  const enPantalla = (en: boolean) => [
    tarjeta({
      tipo: 'clientes',
      titulo: en ? 'Clients found' : 'Clientes encontrados',
      clientes: [
        {
          id: 42,
          ref: 'k5',
          nombre: 'Elena Soto',
          deFuera: false,
          visitas: 14,
          contacto: '…006 · e***@bookmydemo.es',
        },
      ],
    }),
    tarjeta({
      tipo: 'resumen',
      propuesta: 'p26',
      sede: 'Demo Centro',
      direccion: 'Calle Larios 5, Malaga',
      fecha: en ? 'Friday 15 January' : 'viernes 15 de enero',
      lineas: [
        {
          hora: '13:00',
          precio: en ? '€40' : '40 €',
          servicio: en ? 'Facial treatment' : 'Tratamiento facial',
          profesional: 'Lucia Fernandez',
        },
      ],
      total: en ? '€40' : '40 €',
      pago: en ? 'At the venue' : 'En el local',
      prueba: false,
      cliente: ELENA_3492,
    }),
  ];
  const de3492 = (idioma: 'es' | 'en', panel?: 'es' | 'en') =>
    textoFijoNegocio({
      tarjetas: enPantalla(idioma === 'en'),
      pendiente: P26,
      idioma,
      hoy: HOY_3492,
      zona: ZONA,
      panel,
    });
  /* El final del texto, para ver solo la pregunta con su botón. */
  const final = (texto: string | null, n: number) => (texto ?? '').slice(-n);
  const termina = (texto: string | null, fin: string) =>
    expect(final(texto, fin.length)).toBe(fin);

  it('3492: en inglés con el panel en español, «(or press "Confirmar")», como pone su botón', () => {
    expect(de3492('en', 'es')).toBe(
      'I\'ve prepared Elena Soto\'s Facial treatment booking for Friday 15 January at 13:00 with Lucia Fernandez at Demo Centro. Shall I confirm it? (or press "Confirmar")',
    );
  });

  it('con el panel en el idioma de la conversación, como siempre (y sin decir el panel, también)', () => {
    const en =
      "I've prepared Elena Soto's Facial treatment booking for Friday 15 January at 13:00 with Lucia Fernandez at Demo Centro. Shall I confirm it? (or press Confirm)";
    expect(de3492('en', 'en')).toBe(en);
    expect(de3492('en')).toBe(en);
    termina(de3492('es', 'es'), '¿La confirmo? (o pulsa Confirmar)');
    termina(de3492('es'), '¿La confirmo? (o pulsa Confirmar)');
  });

  it('en español con el panel en inglés, al revés: «(o pulsa «Confirm»)»', () => {
    termina(de3492('es', 'en'), '¿La confirmo? (o pulsa «Confirm»)');
  });

  it('cada pregunta con su botón: la cancelación, el cambio, el alta y solo el botón (algo que elegir al lado)', () => {
    const dice = (
      t: TarjetaNegocio,
      p: PropuestaNegocio,
      idioma: 'es' | 'en',
      panel: 'es' | 'en',
      alLado: string[] = [],
    ) =>
      textoDePropuestaNegocio({
        tarjeta: t,
        propuesta: p,
        idioma,
        hoy: HOY,
        zona: ZONA,
        modo: 'nueva',
        alLado,
        panel,
      });

    termina(
      dice(CANCELACION, cancelacion(), 'en', 'es'),
      'Shall I cancel it? (or press "Sí, cancelar")',
    );
    termina(
      dice(CANCELACION, cancelacion(), 'es', 'en'),
      '¿La cancelo? (o pulsa «Yes, cancel»)',
    );
    termina(
      dice(CAMBIO, cambio(), 'en', 'es'),
      'Shall I confirm it? (or press "Confirmar")',
    );
    termina(
      dice(CAMBIO, cambio(), 'es', 'en'),
      '¿Lo confirmo? (o pulsa «Confirm»)',
    );
    termina(
      dice(ALTA, alta(), 'en', 'es'),
      'Shall I confirm it? (or press "Confirmar")',
    );
    termina(
      dice(RESUMEN_EN, reserva(), 'en', 'es', ['x']),
      'If the booking looks right, press "Confirmar" on its card.',
    );
    termina(
      dice(RESUMEN, reserva(), 'es', 'en', ['x']),
      'Si la reserva está bien, pulsa «Confirm» en su tarjeta.',
    );
    termina(
      dice(CANCELACION, cancelacion(), 'en', 'es', ['x']),
      'To cancel it, press "Sí, cancelar" on its card.',
    );
    termina(
      dice(CANCELACION, cancelacion(), 'es', 'en', ['x']),
      'Para cancelarla, pulsa «Yes, cancel» en su tarjeta.',
    );
  });

  it('el alta con una clienta parecida: «shall I add her anyway? (or press "Confirmar")»', () => {
    const marta = {
      ...alta(),
      clienteNombre: 'Marta Reyez',
      alta: { nombre: 'Marta Reyez', telefono: '600111222', email: 'x@x.es' },
      parecidos: [{ nombre: 'Marta Reyes' }],
    } as unknown as PropuestaNegocio;
    const suTarjeta = tarjeta({
      ...(ALTA as unknown as Record<string, unknown>),
      nombre: 'Marta Reyez',
      email: 'x@x.es',
    });
    const texto = (idioma: 'es' | 'en', panel: 'es' | 'en') =>
      textoFijoNegocio({
        tarjetas: [suTarjeta],
        pendiente: marta,
        idioma,
        hoy: HOY,
        zona: ZONA,
        panel,
      });

    termina(
      texto('en', 'es'),
      'If it\'s not her, shall I add her anyway? (or press "Confirmar")',
    );
    termina(
      texto('es', 'en'),
      'Si no es ella, ¿la doy de alta igualmente? (o pulsa «Confirm»)',
    );
  });

  it('las citas que se pueden cambiar llevan «Mover» y «Cancelar», como en el panel (L08, 3439)', () => {
    const citas = [
      tarjeta({
        tipo: 'citas',
        citas: [{ id: 917, ref: 'c8', modificable: true }],
      }),
    ];

    expect(frasesDeLasTarjetasNegocio(citas, 'en', undefined, 'es')).toEqual([
      'I\'ve left the appointments I found on their card; the ones that can still be changed have "Mover" and "Cancelar".',
    ]);
    expect(frasesDeLasTarjetasNegocio(citas, 'es', undefined, 'en')).toEqual([
      'Te dejo las citas que he encontrado en su tarjeta; las que se pueden cambiar llevan «Move» y «Cancel».',
    ]);
    expect(frasesDeLasTarjetasNegocio(citas, 'en')).toEqual([
      "I've left the appointments I found on their card; the ones that can still be changed have Move and Cancel.",
    ]);
  });

  it('el nombre de cada botón: a secas en el mismo idioma (salvo «Sí, cancelar»), entre las comillas del texto en otro', () => {
    expect(
      (['es', 'en'] as const).flatMap((idioma) =>
        (['es', 'en'] as const).map((panel) =>
          (['confirmar', 'siCancelar', 'mover', 'cancelar'] as const)
            .map((b) => botonDelPanelNegocio(b, idioma, panel))
            .join(' | '),
        ),
      ),
    ).toEqual([
      'Confirmar | «Sí, cancelar» | Mover | Cancelar',
      '«Confirm» | «Yes, cancel» | «Move» | «Cancel»',
      '"Confirmar" | "Sí, cancelar" | "Mover" | "Cancelar"',
      'Confirm | "Yes, cancel" | Move | Cancel',
    ]);
  });
});

/* Prueba en vivo del 24/12 (H1): lo que pedía para otro cliente y el
   turno no le dio no se pierde en silencio. */
describe('textoNegocioLoQueFalta · lo de otro cliente del mensaje, sin hacer (vivo 24/12)', () => {
  it.each([
    [
      'es',
      { servicio: null, sinHuecos: false },
      'Lo de David Ortiz aún no está: dime qué servicio le busco.',
    ],
    [
      'es',
      { servicio: 'Corte de pelo', sinHuecos: false },
      'Lo de David Ortiz aún no está: si quieres sus huecos de Corte de pelo, pídemelos y se los busco.',
    ],
    [
      'es',
      { servicio: 'Corte de pelo', sinHuecos: true },
      'Lo de David Ortiz aún no está: no le he encontrado huecos; dime otro día y se los busco.',
    ],
    [
      'en',
      { servicio: null, sinHuecos: false },
      "David Ortiz's part isn't ready yet: tell me which service to look for.",
    ],
    [
      'en',
      { servicio: 'Haircut', sinHuecos: false },
      "David Ortiz's part isn't ready yet: if you want their Haircut slots, ask me and I'll look.",
    ],
    [
      'en',
      { servicio: null, sinHuecos: true },
      "David Ortiz's part isn't ready yet: I couldn't find any slots for them; tell me another day and I'll look.",
    ],
  ] as const)('%s · %j', (idioma, p, esperado) => {
    expect(
      textoNegocioLoQueFalta({ nombre: 'David Ortiz', ...p }, idioma),
    ).toBe(esperado);
  });
  /* Va detrás de «¿La confirmo?»: nunca otra pregunta (R7B-1). */
  it.each([
    ['es', null, false],
    ['es', 'Corte de pelo', false],
    ['es', 'Corte de pelo', true],
    ['en', null, false],
    ['en', 'Haircut', false],
    ['en', null, true],
  ] as const)(
    '%s · %s · sin huecos %s: no es una pregunta',
    (idioma, servicio, sinHuecos) => {
      expect(
        textoNegocioLoQueFalta(
          { nombre: 'David Ortiz', servicio, sinHuecos },
          idioma,
        ),
      ).not.toMatch(/[?¿]/);
    },
  );
});

/* Undécima ronda (25/12), la decisión del dueño: si la sede o el servicio
   de la reserva salieron de lo de siempre del cliente (no del mensaje), el
   texto fijo lo dice. La tarjeta es la misma. */
describe('textoFijoNegocio: lo de siempre del cliente (undécima ronda)', () => {
  const deSiempre = (d: PropuestaNegocio['deSiempre']) =>
    reserva({ deSiempre: d });
  const DAVID = { id: 43, nombre: 'David Ortiz', contacto: null };
  const deDavid = (d: PropuestaNegocio['deSiempre']) =>
    reserva({
      clienteId: 43,
      clienteNombre: 'David Ortiz',
      cliente: DAVID,
      deSiempre: d,
    });
  const RESUMEN_DAVID = tarjeta({
    ...(RESUMEN as unknown as Record<string, unknown>),
    cliente: DAVID,
  });

  it('la sede y el servicio de siempre: «, su servicio de siempre,» y «, donde suele venir»', () => {
    expect(fijo([RESUMEN], deSiempre({ sede: true, servicio: true }))).toBe(
      'He preparado la reserva de Corte de pelo, su servicio de siempre, para Ana López, mañana a las 10:00 con Lucia Fernandez en Demo Centro, donde suele venir. ¿La confirmo? (o pulsa Confirmar)',
    );
    expect(fijo([RESUMEN], deSiempre({ sede: true }))).toBe(
      'He preparado la reserva de Corte de pelo para Ana López, mañana a las 10:00 con Lucia Fernandez en Demo Centro, donde suele venir. ¿La confirmo? (o pulsa Confirmar)',
    );
    expect(fijo([RESUMEN], deSiempre({ servicio: true }))).toBe(
      'He preparado la reserva de Corte de pelo, su servicio de siempre, para Ana López, mañana a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
    );
    /* sin nada de lo de siempre, como siempre */
    expect(fijo([RESUMEN], deSiempre(undefined))).toBe(
      'He preparado la reserva de Corte de pelo para Ana López, mañana a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
    );
  });

  it('en inglés: «usual» y «where she/he usually goes» (o «they», si no se sabe)', () => {
    expect(
      fijo([RESUMEN_EN], deSiempre({ sede: true, servicio: true }), 'en'),
    ).toBe(
      "I've prepared Ana López's usual Corte de pelo booking for tomorrow at 10:00 with Lucia Fernandez at Demo Centro, where she usually goes. Shall I confirm it? (or press Confirm)",
    );
    expect(fijo([RESUMEN_DAVID], deDavid({ sede: true }), 'en')).toBe(
      "I've prepared David Ortiz's Corte de pelo booking for tomorrow at 10:00 with Lucia Fernandez at Demo Centro, where he usually goes. Shall I confirm it? (or press Confirm)",
    );
    const alex = reserva({
      clienteNombre: 'Alex Kim',
      cliente: { id: 50, nombre: 'Alex Kim', contacto: null },
      deSiempre: { sede: true },
    });
    expect(
      fijo(
        [
          tarjeta({
            ...(RESUMEN as unknown as Record<string, unknown>),
            cliente: { id: 50, nombre: 'Alex Kim', contacto: null },
          }),
        ],
        alex,
        'en',
      ),
    ).toBe(
      "I've prepared Alex Kim's Corte de pelo booking for tomorrow at 10:00 with Lucia Fernandez at Demo Centro, where they usually go. Shall I confirm it? (or press Confirm)",
    );
  });

  it('«Aquí tienes otra vez…» lo dice igual', () => {
    expect(
      textoNegocioRepregunta(
        deDavid({ sede: true, servicio: true }),
        'es',
        HOY,
        {
          tarjeta: RESUMEN_DAVID,
          zona: ZONA,
        },
      ),
    ).toBe(
      'Aquí tienes otra vez la reserva de Corte de pelo, su servicio de siempre, para David Ortiz, mañana a las 10:00 con Lucia Fernandez en Demo Centro, donde suele venir. ¿La confirmo? (o pulsa Confirmar)',
    );
    expect(
      textoNegocioRepregunta(
        deDavid({ sede: true, servicio: true }),
        'en',
        HOY,
        {
          tarjeta: RESUMEN_DAVID,
          zona: ZONA,
        },
      ),
    ).toBe(
      "Here's David Ortiz's usual Corte de pelo booking again, for tomorrow at 10:00 with Lucia Fernandez at Demo Centro, where he usually goes. Shall I confirm it? (or press Confirm)",
    );
  });

  it('con una tarjeta que no es la suya, nada de lo de siempre', () => {
    const otra = tarjeta({
      ...(RESUMEN as unknown as Record<string, unknown>),
      propuesta: 'p9',
    });
    const texto = textoDePropuestaNegocio({
      tarjeta: otra,
      propuesta: deSiempre({ sede: true, servicio: true }),
      idioma: 'es',
      hoy: HOY,
      zona: ZONA,
      modo: 'nueva',
    });
    expect(texto).toContain('He preparado la reserva de Corte de pelo');
    expect(texto).not.toMatch(/de siempre|suele venir/);
  });
});

describe('R8A-7: la pregunta de lo de siempre a un cliente nuevo (la del modelo y la del texto fijo tras su alta)', () => {
  const DOS = ['Demo Centro', 'Demo Playa'];
  it.each<
    ['es' | 'en', 'reservo' | 'busco', boolean, readonly string[], string]
  >([
    [
      'es',
      'reservo',
      false,
      DOS,
      '¿En qué sede le reservo a Lola Nunez: Demo Centro o Demo Playa?',
    ],
    [
      'es',
      'busco',
      false,
      DOS,
      '¿En qué sede le busco huecos a Lola Nunez: Demo Centro o Demo Playa?',
    ],
    [
      'es',
      'reservo',
      true,
      DOS,
      '¿Qué servicio le reservo a Lola Nunez, y en qué sede: Demo Centro o Demo Playa?',
    ],
    ['es', 'busco', true, [], '¿De qué servicio le busco huecos a Lola Nunez?'],
    [
      'es',
      'busco',
      true,
      DOS,
      '¿De qué servicio le busco huecos a Lola Nunez, y en qué sede: Demo Centro o Demo Playa?',
    ],
    [
      'es',
      'reservo',
      false,
      ['Centro', 'Norte', 'Playa'],
      '¿En qué sede le reservo a Lola Nunez: Centro, Norte o Playa?',
    ],
    [
      'en',
      'reservo',
      false,
      DOS,
      'Which location should I book Lola Nunez at: Demo Centro or Demo Playa?',
    ],
    [
      'en',
      'busco',
      false,
      DOS,
      'Which location should I look for slots for Lola Nunez at: Demo Centro or Demo Playa?',
    ],
    [
      'en',
      'reservo',
      true,
      DOS,
      'Which service should I book for Lola Nunez, and at which location: Demo Centro or Demo Playa?',
    ],
    [
      'en',
      'busco',
      true,
      [],
      'For which service should I look for slots for Lola Nunez?',
    ],
    [
      'en',
      'busco',
      true,
      DOS,
      'For which service and at which location should I look for slots for Lola Nunez: Demo Centro or Demo Playa?',
    ],
  ])(
    '(%s, %s, servicio %s, %j) → %s',
    (idioma, verbo, servicio, sedes, frase) => {
      expect(
        textoNegocioPreguntaDeSiempre(
          { nombre: 'Lola Nunez', verbo, servicio, sedes },
          idioma,
        ),
      ).toBe(frase);
    },
  );
});

/* Duodécima ronda, NU2 (vivo 25/12, 3852 → 3853): el modelo pregunta solo
   el servicio a una clienta nueva; su pregunta pasa a ser la de las dos
   cosas, sin perder lo que dijo antes. */
describe('conLaPreguntaDeSiempreNegocio · la pregunta de las dos cosas', () => {
  const LAS_DOS = {
    nombre: 'Marina Nunez',
    verbo: 'reservo' as const,
    servicio: true,
    sedes: ['Demo Centro', 'Demo Playa'],
  };
  const ES =
    '¿Qué servicio le reservo a Marina Nunez, y en qué sede: Demo Centro o Demo Playa?';
  const EN =
    'Which service should I book for Marina Nunez, and at which location: Demo Centro or Demo Playa?';

  it.each([
    ['es', '¿Qué servicio quieres reservarle a Marina Nunez?', ES],
    [
      'es',
      'He encontrado a Marina Nunez. ¿Qué servicio quieres reservarle?',
      `He encontrado a Marina Nunez. ${ES}`,
    ],
    /* una petición del servicio también se cambia (revisión R9A-9) */
    ['es', 'Dime qué servicio le reservo.', ES],
    ['es', '¿En qué sede, Demo Centro o Demo Playa?', ES],
    ['en', 'Which service would you like to book for Marina Nunez?', EN],
    [
      'en',
      'I found Marina Nunez. Is it for 10.30 or another service?',
      `I found Marina Nunez. ${EN}`,
    ],
  ] as const)('(%s) «%s» → «%s»', (idioma, delModelo, esperado) => {
    expect(conLaPreguntaDeSiempreNegocio(delModelo, LAS_DOS, idioma)).toBe(
      esperado,
    );
  });

  /* Revisión de la duodécima ronda: todas sus preguntas (y peticiones)
     del servicio o la sede, aunque detrás vaya otra frase o un emoji
     (R9A-9, R9B-7); «servic» se mira en la pregunta, no en todo el texto
     (R9B-5); la pregunta de otra cosa (otro día) se queda (R9B-4). */
  it.each([
    [
      'es',
      '¿Qué servicio quieres reservarle a Marina Nunez? Dime también en qué sede.',
      ES,
    ],
    ['es', '¿Qué servicio quieres reservarle a Marina Nunez? 🙂', `${ES} 🙂`],
    [
      'es',
      '¿Qué servicio quieres reservarle a Marina Nunez? ¿Y en qué sede?',
      ES,
    ],
    [
      'es',
      '¿Qué servicio quieres reservarle? Tenemos corte de pelo, tinte y manicura.',
      `${ES} Tenemos corte de pelo, tinte y manicura.`,
    ],
    [
      'es',
      'Marina Nunez todavía no tiene un servicio de siempre. ¿Se la reservo en Demo Centro o en Demo Playa?',
      `Marina Nunez todavía no tiene un servicio de siempre. ${ES}`,
    ],
    [
      'es',
      'El lunes 21 de diciembre ya ha pasado. ¿Para qué otro día se la reservo?',
      `El lunes 21 de diciembre ya ha pasado. ¿Para qué otro día se la reservo? ${ES}`,
    ],
    [
      'es',
      'He encontrado a Marina Nunez, ¿qué servicio quieres reservarle?',
      `He encontrado a Marina Nunez. ${ES}`,
    ],
    [
      'es',
      'He encontrado a Marina Nunez.',
      `He encontrado a Marina Nunez. ${ES}`,
    ],
    [
      'es',
      'Marina Nunez no tiene servicio ni sede de siempre (Demo Centro o Demo Playa).',
      `Marina Nunez no tiene servicio ni sede de siempre (Demo Centro o Demo Playa). ${ES}`,
    ],
    [
      'en',
      'Which service would you like to book for Marina Nunez? And at which location?',
      EN,
    ],
    [
      'en',
      'Which service would you like to book for Marina Nunez? Let me know the location too.',
      EN,
    ],
  ] as const)('(%s) «%s» → «%s»', (idioma, delModelo, esperado) => {
    expect(conLaPreguntaDeSiempreNegocio(delModelo, LAS_DOS, idioma)).toBe(
      esperado,
    );
  });

  it.each([
    'Vale: ¿qué servicio le reservo a Marina Nuñez, y en qué sede, Demo Centro o Demo Playa?',
    'Which service, and at Demo Centro or Demo Playa?',
  ])('si ya pregunta las dos cosas, se queda tal cual: «%s»', (delModelo) => {
    expect(conLaPreguntaDeSiempreNegocio(delModelo, LAS_DOS, 'es')).toBe(
      delModelo,
    );
  });

  /* Revisión R9C-10: las frases no se parten en las abreviaturas («p.
     ej.», «Sr.», «Sra.», «aprox.», «etc.», «e.g.»): tras la pregunta fija
     no queda un «ej.» suelto. Un «etc.» que acaba la frase, sí la acaba. */
  it.each([
    [
      'es',
      '¿Qué servicio quieres reservarle a Marina Nunez, p. ej. un corte o una manicura?',
      ES,
    ],
    [
      'es',
      '¿Qué servicio quieres reservarle a la Sra. Nunez, p. ej. un corte?',
      ES,
    ],
    [
      'es',
      '¿Le reservo a la Sra. Nunez un corte (aprox. 30 min) o una manicura?',
      ES,
    ],
    [
      'es',
      'He encontrado a la Sra. Nunez. ¿Qué servicio quieres reservarle: corte, color, etc.?',
      `He encontrado a la Sra. Nunez. ${ES}`,
    ],
    [
      'es',
      'Tenemos corte, color, manicura, etc. ¿Qué servicio quieres reservarle?',
      `Tenemos corte, color, manicura, etc. ${ES}`,
    ],
    [
      'en',
      'Which service would you like to book for Mrs. Nunez, e.g. a haircut or a manicure?',
      EN,
    ],
  ] as const)('R9C-10 · (%s) «%s» → «%s»', (idioma, delModelo, esperado) => {
    expect(conLaPreguntaDeSiempreNegocio(delModelo, LAS_DOS, idioma)).toBe(
      esperado,
    );
  });

  /* Revisión R9C-11: solo cambian las preguntas del servicio o de la sede
     (también «¿Qué le reservo?»). La comprobación del modelo («¿Es
     ella?», «Is that her?») se queda, como en c0da196. */
  it.each([
    [
      'es',
      'He encontrado a Marina Nunez (…127). ¿Es ella? ¿Qué servicio quieres reservarle?',
      `He encontrado a Marina Nunez (…127). ¿Es ella? ${ES}`,
    ],
    [
      'en',
      'I found Marina Nunez (…127). Is that her? Which service would you like to book for her?',
      `I found Marina Nunez (…127). Is that her? ${EN}`,
    ],
    [
      'es',
      'He encontrado a Marina Nunez. ¿Es ella?',
      `He encontrado a Marina Nunez. ¿Es ella? ${ES}`,
    ],
    [
      'es',
      '¿Es esta Marina Nunez la que buscas? ¿Qué le reservo?',
      `¿Es esta Marina Nunez la que buscas? ${ES}`,
    ],
    ['es', '¿Qué le reservo a Marina?', ES],
    ['en', 'What should I book for her?', EN],
  ] as const)('R9C-11 · (%s) «%s» → «%s»', (idioma, delModelo, esperado) => {
    expect(conLaPreguntaDeSiempreNegocio(delModelo, LAS_DOS, idioma)).toBe(
      esperado,
    );
  });
});

/* ── Prueba en vivo del 25/12 por la noche (S4, 3900-3901) ──────── */

/* El cliente del mensaje aún no está: del texto del modelo se quitan sus
   preguntas de qué servicio y se queda lo del cliente. */
describe('sinLaPreguntaDelServicioNegocio · S4, el cliente aún no está', () => {
  it.each([
    [
      'No encuentro a nadie con ese nombre. ¿Está bien escrito o prefieres que busque por su email o teléfono? ¿Qué servicio le reservo?',
      'No encuentro a nadie con ese nombre. ¿Está bien escrito o prefieres que busque por su email o teléfono?',
    ],
    [
      "I can't find anyone with that name. Is it spelled right, or should I search by their email or phone? Which service should I book?",
      "I can't find anyone with that name. Is it spelled right, or should I search by their email or phone?",
    ],
    [
      'No encuentro a la Sra. Nunez. ¿Cuál es su teléfono? ¿Y qué servicio quieres, p. ej. un corte?',
      'No encuentro a la Sra. Nunez. ¿Cuál es su teléfono?',
    ],
  ] as const)('«%s» → «%s»', (delModelo, esperado) => {
    expect(sinLaPreguntaDelServicioNegocio(delModelo)).toBe(esperado);
  });

  it.each([
    /* sin pregunta del servicio */
    'No encuentro a nadie con ese nombre. ¿Está bien escrito o prefieres que busque por su email o teléfono?',
    /* no pregunta qué servicio */
    'No encuentro a Marina Nunez. ¿La doy de alta y luego le reservo el servicio?',
    /* no queda nada más */
    '¿Qué servicio le reservo?',
  ])('«%s» se queda tal cual', (delModelo) => {
    expect(sinLaPreguntaDelServicioNegocio(delModelo)).toBe(delModelo);
  });
});

/* ── Duodécima ronda (M1; vivo 25/12, 3843) ─────────────────────── */

describe('M1: el «Ojo» del primer paso de llevar una cita a otra sede, y la pregunta del segundo', () => {
  /** El Tinte de Ana en Demo Norte: la cita que la reserva nueva lleva a Demo Centro. */
  const LA_QUE_LLEVA = { ...OTRA_NORTE, seCancelaDespues: true };

  it('solo esa: cuando confirme esta, le prepara la cancelación de esa (sin «Si querías moverla»)', () => {
    expect(fijo([RESUMEN], conOtras([LA_QUE_LLEVA]))).toBe(
      'He preparado la reserva de Corte de pelo para Ana López, mañana a las 10:00 con Lucia Fernandez en Demo Centro. Ojo: Ana López ya tiene cita de Tinte el martes 5 de enero a las 17:30 en Demo Norte. Cuando confirmes esta, te preparo la cancelación de esa. ¿La confirmo? (o pulsa Confirmar)',
    );
    expect(fijo([RESUMEN_EN], conOtras([LA_QUE_LLEVA]), 'en')).toBe(
      "I've prepared Ana López's Corte de pelo booking for tomorrow at 10:00 with Lucia Fernandez at Demo Centro. Heads up: Ana López already has an appointment for Tinte on Tuesday 5 January at 17:30 at Demo Norte. Once you confirm this one, I'll prepare the cancellation of that one. Shall I confirm it? (or press Confirm)",
    );
  });

  it('con más citas: las dice todas y cuál se cancela después', () => {
    expect(fijo([RESUMEN], conOtras([OTRA, LA_QUE_LLEVA]))).toContain(
      'Ojo: Ana López ya tiene 2 citas: Corte de pelo el lunes 28 a las 10:00 y Tinte el martes 5 de enero a las 17:30 en Demo Norte. Cuando confirmes esta, te preparo la cancelación de la de Tinte el martes 5 de enero a las 17:30 en Demo Norte.',
    );
    expect(fijo([RESUMEN_EN], conOtras([OTRA, LA_QUE_LLEVA]), 'en')).toContain(
      "Heads up: Ana López already has 2 appointments: Corte de pelo on Monday 28 at 10:00 and Tinte on Tuesday 5 January at 17:30 at Demo Norte. Once you confirm this one, I'll prepare the cancellation of the one for Tinte on Tuesday 5 January at 17:30 at Demo Norte.",
    );
    const mas = {
      ...conOtras([OTRA, OTRA, LA_QUE_LLEVA]),
      masOtrasCitas: true,
    } as PropuestaNegocio;
    expect(fijo([RESUMEN], mas)).toContain(
      'Ojo: Ana López ya tiene más de 3 citas: Corte de pelo el lunes 28 a las 10:00, Corte de pelo el lunes 28 a las 10:00, Tinte el martes 5 de enero a las 17:30 en Demo Norte y más. Cuando confirmes esta, te preparo la cancelación de la de Tinte el martes 5 de enero a las 17:30 en Demo Norte.',
    );
  });

  it('textoNegocioOfreceCancelar: la pregunta del segundo paso, con su día y su sede; sin día u hora, nada', () => {
    expect(textoNegocioOfreceCancelar(OTRA_NORTE, 'es', HOY)).toBe(
      '¿Te preparo ahora la cancelación de su cita del martes 5 de enero a las 17:30 en Demo Norte?',
    );
    expect(textoNegocioOfreceCancelar(OTRA_NORTE, 'en', HOY)).toBe(
      'Shall I now prepare the cancellation of their appointment on Tuesday 5 January at 17:30 at Demo Norte?',
    );
    expect(
      textoNegocioOfreceCancelar({ ...OTRA, dia: '2026-12-23' }, 'es', HOY),
    ).toBe(
      '¿Te preparo ahora la cancelación de su cita de mañana a las 10:00 en Demo Centro?',
    );
    for (const mal of [
      null,
      'una cita',
      { ...OTRA, hora: undefined },
      { ...OTRA, dia: 'pronto' },
    ]) {
      expect(textoNegocioOfreceCancelar(mal, 'es', HOY)).toBeNull();
    }
  });

  it('textoNegocioQuienAvisa: de una cita cancelada o movida, Bookmy avisa al cliente; de una nueva, no', () => {
    for (const hecho of ['CANCELACION', 'CAMBIO'] as const) {
      expect(textoNegocioQuienAvisa(hecho, 'es')).toBe(
        'Le llega un aviso en la app de Bookmy. Si además quieres mandarle un mensaje, te lo escribo.',
      );
      expect(textoNegocioQuienAvisa(hecho, 'en')).toMatch(
        /^They'll get a notice in the Bookmy app\./,
      );
    }
    expect(textoNegocioQuienAvisa('RESERVA', 'es')).toMatch(
      /^De una reserva nueva, Bookmy no avisa al cliente\./,
    );
    expect(textoNegocioQuienAvisa('RESERVA', 'en')).toMatch(
      /^Bookmy doesn't notify the client about a new booking\./,
    );
  });

  it('el filtro de afirmaciones de verdad no ve nada sin respaldo en ellos', () => {
    for (const idioma of ['es', 'en'] as const) {
      const resumen = idioma === 'en' ? RESUMEN_EN : RESUMEN;
      /* su agenda, con el Tinte de Demo Norte: respalda «ya tiene cita…» */
      const agenda = tarjeta({
        tipo: 'citas',
        citas: [
          {
            ref: 'c2',
            id: 2,
            servicio: 'Tinte',
            sede: 'Demo Norte',
            fecha:
              idioma === 'en' ? 'Tuesday 5 January' : 'el martes 5 de enero',
            hora: '17:30',
            profesional: 'Marcos Ruiz',
            estado: idioma === 'en' ? 'Confirmed' : 'Confirmada',
            cliente: ANA,
          },
        ],
      });
      const p = conOtras([LA_QUE_LLEVA]);
      const propuesta = fijo([resumen], p, idioma) ?? '';
      expect(propuesta).toContain(
        idioma === 'en'
          ? "I'll prepare the cancellation"
          : 'te preparo la cancelación',
      );
      expect(
        afirmacionNegocioSinRespaldo(propuesta, {
          idioma,
          hoy: HOY,
          tarjetas: [resumen, agenda],
          herramientas: ['preparar_reserva', 'agenda'],
          pendiente: { tipo: 'RESERVA', clienteNombre: p.clienteNombre },
          ejecutada: null,
        }),
      ).toBeNull();
      const hecho = `${fijo([CONFIRMADA], null, idioma) ?? ''} ${
        textoNegocioOfreceCancelar(OTRA_NORTE, idioma, HOY) ?? ''
      }`;
      expect(
        afirmacionNegocioSinRespaldo(hecho, {
          idioma,
          hoy: HOY,
          tarjetas: [CONFIRMADA],
          herramientas: ['confirmar'],
          pendiente: null,
          ejecutada: { tipo: 'RESERVA', clienteNombre: 'Ana López' },
        }),
      ).toBeNull();
      for (const [tipo, carta] of [
        ['RESERVA', CONFIRMADA],
        ['CANCELACION', CANCELADA],
        ['CAMBIO', CAMBIADA],
      ] as const) {
        const quien = `${fijo([carta], null, idioma) ?? ''} ${textoNegocioQuienAvisa(tipo, idioma)}`;
        expect([
          quien,
          afirmacionNegocioSinRespaldo(quien, {
            idioma,
            hoy: HOY,
            tarjetas: [carta],
            herramientas: ['confirmar'],
            pendiente: null,
            ejecutada: { tipo, clienteNombre: null },
          }),
        ]).toEqual([quien, null]);
      }
    }
  });
});
