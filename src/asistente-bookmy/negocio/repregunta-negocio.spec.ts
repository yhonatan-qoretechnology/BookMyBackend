/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. El turno (para siClaroParaNegocio) los trae; estas pruebas
   no usan ni el cron ni los eventos. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

import { formatearPrecio } from '../logica/formato';
import { TarjetaNegocio } from './asistente-negocio.tipos';
import {
  HuecoNegocio,
  MemoriaNegocio,
  memoriaNegocioVacia,
  PropuestaNegocio,
} from './memoria-negocio';
import { avisoAltaCliente, pagoEnElLocal } from './prompt-negocio';
import {
  TARJETA_DE_PROPUESTA,
  tarjetaQueFaltaNegocio,
  vuelveAPedirElSiNegocio,
} from './repregunta-negocio';
import { siClaroParaNegocio } from './turno-negocio.service';

/* Con la puerta del «sí» de verdad (esSoloUnSiNegocio) y la cortesía de
   la app (esCortesiaSola). */

const AHORA = Date.parse('2026-12-22T09:00:00.000Z');
const ANA = { id: 40, nombre: 'Ana López', contacto: '…678' };

const TRAMO: HuecoNegocio['tramo'] = {
  servicioId: 11,
  servicio: 'Corte',
  profesionalId: 21,
  profesional: 'Lucía',
  inicio: '2026-12-23T09:00:00.000Z',
  fin: '2026-12-23T09:45:00.000Z',
  duracion: 45,
  importe: 25,
  moneda: 'EUR',
};

/** La reserva de Ana: mañana (miércoles 23) a las 10:00, enseñada en el turno 2. */
function reserva(p: Partial<PropuestaNegocio> = {}): PropuestaNegocio {
  return {
    ref: 'p3',
    tipo: 'RESERVA',
    turno: 2,
    expiraEn: '2026-12-22T09:15:00.000Z',
    clienteId: 40,
    clienteNombre: 'Ana López',
    cliente: ANA,
    reserva: {
      sedeId: 3,
      sede: 'Centro',
      direccion: 'Calle Mayor 1',
      dia: '2026-12-23',
      hora: '10:00',
      tramo: TRAMO,
      notas: null,
    },
    ...p,
  };
}

const CITA = {
  servicio: 'Corte',
  sede: 'Centro',
  fecha: 'miércoles, 23 de diciembre',
  hora: '10:00',
  profesional: 'Lucía',
};

const cancelacion = (): PropuestaNegocio => ({
  ref: 'p4',
  tipo: 'CANCELACION',
  turno: 2,
  expiraEn: '2026-12-22T09:15:00.000Z',
  clienteId: 40,
  clienteNombre: 'Ana López',
  cliente: ANA,
  citaId: 700,
  cita: CITA,
});

const cambio = (): PropuestaNegocio => ({
  ...cancelacion(),
  ref: 'p5',
  tipo: 'CAMBIO',
  cambio: {
    sedeId: 3,
    servicio: 'Corte',
    sede: 'Centro',
    profesionalAnteriorId: 21,
    duracion: 45,
    nuevo: {
      dia: '2026-12-25',
      hora: '17:00',
      inicio: '2026-12-25T16:00:00.000Z',
      fin: '2026-12-25T16:45:00.000Z',
      profesionalId: 22,
      profesional: 'Marcos',
    },
  },
});

const alta = (): PropuestaNegocio => ({
  ref: 'p6',
  tipo: 'ALTA_CLIENTE',
  turno: 2,
  expiraEn: '2026-12-22T09:15:00.000Z',
  clienteId: null,
  clienteNombre: 'Luis Gil',
  cliente: null,
  alta: { nombre: 'Luis Gil', telefono: '600111222', email: 'luis@x.es' },
});

const memoria = (propuesta: PropuestaNegocio | null): MemoriaNegocio => ({
  ...memoriaNegocioVacia(),
  propuesta,
});

/** ¿Vuelve la tarjeta? Por defecto: la reserva de Ana, en el turno 3, tras «ok, gracias». */
const vuelve = (
  texto: string,
  op: Partial<{
    mensaje: string | null;
    propuesta: PropuestaNegocio | null;
    turno: number;
    tarjetas: TarjetaNegocio[];
    confirmarBloqueado: boolean;
  }> = {},
) =>
  vuelveAPedirElSiNegocio({
    texto,
    mensaje: op.mensaje === undefined ? 'ok, gracias' : op.mensaje,
    ctx: memoria(op.propuesta === undefined ? reserva() : op.propuesta),
    turno: op.turno ?? 3,
    tarjetas: op.tarjetas ?? [],
    confirmarBloqueado: op.confirmarBloqueado ?? false,
    ahora: AHORA,
  });

describe('vuelveAPedirElSiNegocio', () => {
  it('tras cortesía sola, una respuesta que vuelve a pedir el «sí» sin tarjeta: sí', () => {
    for (const texto of [
      '¡De nada! ¿Confirmas la reserva de Ana López?',
      '¿Te confirmo la reserva de Ana para mañana a las 10?',
      'Cuando me digas «sí», la reservo.',
      'Para hacer la reserva, dime «sí» o pulsa Confirmar.',
      '¿Quieres que la reserve?',
      'Shall I book it for Ana tomorrow at 10?',
    ]) {
      expect([texto, vuelve(texto)]).toEqual([texto, true]);
    }
    for (const mensaje of [
      'ok, gracias',
      'perfecto',
      'vale',
      'great, thanks',
    ]) {
      expect(vuelve('¿Confirmas la reserva de Ana López?', { mensaje })).toBe(
        true,
      );
    }
  });

  it('una pregunta abierta, lo que lo deja para luego o lo niega, o un «¡De nada!» sin preguntar: no', () => {
    for (const texto of [
      '¿Qué quieres cambiar de la reserva de Ana López? Dímelo y la preparo de nuevo.',
      '¿A qué hora prefieres la reserva?',
      'What time would you like the booking?',
      'Perfecto. Cuando quieras, me dices si la confirmo.',
      'Tómate tu tiempo para confirmar la reserva.',
      'No la confirmo hasta que me lo digas.',
      '¡De nada!',
      '',
    ]) {
      expect([texto, vuelve(texto)]).toEqual([texto, false]);
    }
  });

  it('nombra otra hora u otro día que los de la propuesta: no; los suyos (también «a las 10» o el fin, 10:45): sí', () => {
    expect(vuelve('¿Confirmas la reserva de Ana a las 11?')).toBe(false);
    expect(vuelve('¿Confirmas la reserva de Ana el viernes?')).toBe(false);
    expect(vuelve('¿Confirmas la reserva de Ana el miércoles a las 10?')).toBe(
      true,
    );
    expect(vuelve('¿Confirmas la reserva de 10:00 a 10:45?')).toBe(true);
    expect(vuelve('Shall I book it at 10 am?')).toBe(true);
  });

  it('una cancelación pide palabras de cancelar; una reserva, ninguna', () => {
    expect(
      vuelve('¿Cancelo la cita de Ana?', { propuesta: cancelacion() }),
    ).toBe(true);
    expect(
      vuelve('¿Confirmas la reserva de Ana?', { propuesta: cancelacion() }),
    ).toBe(false);
    expect(vuelve('¿Cancelo la cita de Ana?')).toBe(false);
  });

  it('un «sí» claro que no pudo valer: si confirmar se bloqueó, vuelve aunque la respuesta no lo pida con esas palabras', () => {
    const texto = 'Para eso necesito tu confirmación expresa.';
    expect(vuelve(texto, { mensaje: 'sí', confirmarBloqueado: true })).toBe(
      true,
    );
    expect(vuelve(texto, { mensaje: 'sí' })).toBe(false);
    expect(
      vuelve('¿Confirmas la reserva de Ana López?', { mensaje: 'sí' }),
    ).toBe(true);
  });

  it('un «no», un cambio o una pregunta suya: nunca', () => {
    for (const mensaje of [
      'no',
      'sí, pero a las 11',
      'mejor el sábado',
      '¿cuánto cuesta?',
      'espera',
    ]) {
      expect(
        vuelve('¿Confirmas la reserva de Ana López?', {
          mensaje,
          confirmarBloqueado: true,
        }),
      ).toBe(false);
    }
  });

  it('sin propuesta viva, propuesta de este turno, un botón o una respuesta con tarjetas: no', () => {
    const texto = '¿Confirmas la reserva de Ana López?';
    expect(vuelve(texto, { propuesta: null })).toBe(false);
    expect(
      vuelve(texto, {
        propuesta: reserva({ expiraEn: '2026-12-22T08:59:00.000Z' }),
      }),
    ).toBe(false);
    expect(vuelve(texto, { turno: 2 })).toBe(false);
    expect(vuelve(texto, { mensaje: null })).toBe(false);
    expect(
      vuelve(texto, {
        tarjetas: [{ tipo: 'citas' } as unknown as TarjetaNegocio],
      }),
    ).toBe(false);
  });
});

describe('confirmar se bloqueó con algo que no es un «sí» claro (RD-02)', () => {
  /* La respuesta de la prueba 2149: pide el «sí» sin esas palabras. */
  const RESPUESTA =
    'Parece que necesito que Ana confirme de forma clara. ¿Podrías pedirle que lo haga?';
  const bloqueado = (
    mensaje: string,
    op: { propuesta?: PropuestaNegocio; texto?: string } = {},
  ) =>
    vuelve(op.texto ?? RESPUESTA, {
      mensaje,
      propuesta: op.propuesta,
      confirmarBloqueado: true,
    });
  const mariaJose = (): PropuestaNegocio => ({
    ...alta(),
    clienteNombre: 'María José Reprueba',
    alta: {
      nombre: 'María José Reprueba',
      telefono: '600111222',
      email: 'mj@x.es',
    },
  });

  it('si no cambia la propuesta, vuelve su tarjeta', () => {
    for (const mensaje of [
      'Ana confirmó',
      'Sí, para el señor López',
      'Sí 👎',
      'Sí？',
      'Sí, el miércoles a las 10',
      'Sí, el 23 a las 10:00',
    ]) {
      expect([mensaje, bloqueado(mensaje)]).toEqual([mensaje, true]);
    }
    expect(
      bloqueado('Sí, para José', {
        propuesta: mariaJose(),
        texto: '¿Confirma darla de alta?',
      }),
    ).toBe(true);
  });

  it('un «no», otro cliente, otra hora, otro día, otra acción, algo más o una pregunta: no vuelve', () => {
    for (const mensaje of [
      'Sí, para Marta',
      'sí, para marta',
      'Marta confirmó',
      'no',
      'No, espera',
      'sí, pero a las 11',
      'Sí, a las 11',
      'sí, mejor mañana',
      'Sí, el viernes',
      'Sí, el 28',
      'Sí, cancélala',
      '¿cuánto cuesta?',
      'Sí, y otra para Luis',
      'sí, y un tinte',
    ]) {
      expect([mensaje, bloqueado(mensaje)]).toEqual([mensaje, false]);
    }
    /* La respuesta pregunta otra cosa: se queda como está. */
    expect(
      bloqueado('sí, y un tinte', { texto: '¿Para cuándo quieres el tinte?' }),
    ).toBe(false);
    expect(
      bloqueado('Ana confirmó', { texto: '¿A qué hora la quieres?' }),
    ).toBe(false);
  });

  it('sin el bloqueo, lo de antes: «Ana confirmó» no trae la tarjeta', () => {
    expect(vuelve(RESPUESTA, { mensaje: 'Ana confirmó' })).toBe(false);
    expect(vuelve(RESPUESTA, { mensaje: 'Sí, para el señor López' })).toBe(
      false,
    );
  });

  it('«Ana confirmó» y luego «sí» (y lo mismo con «Sí, para el señor López»): con la tarjeta de vuelta, ese «sí» vale; la puerta no cambia', () => {
    for (const primero of ['Ana confirmó', 'Sí, para el señor López']) {
      const propuesta = reserva();
      const ctx = memoria(propuesta);
      /* Turno 3: lo que escribió no vale (la puerta lo bloquea)… */
      const delTurno3 = (texto: string) =>
        siClaroParaNegocio({
          texto,
          toque: false,
          ctx,
          turno: 3,
          tarjetasAnteriores: [{ tipo: 'resumen', propuesta: 'p3' }],
          ahora: AHORA,
        });
      expect([primero, delTurno3(primero)]).toEqual([primero, null]);
      /* …pero la respuesta vuelve a llevar la tarjeta. */
      expect([primero, bloqueado(primero)]).toEqual([primero, true]);
      const tarjeta = tarjetaQueFaltaNegocio({
        propuesta,
        anteriores: [],
        idioma: 'es',
        zona: 'Europe/Madrid',
        ahora: new Date(AHORA),
      });
      expect(tarjeta).toMatchObject({ tipo: 'resumen', propuesta: 'p3' });
      /* Turno 4: su «sí» vale porque la tarjeta va en la última respuesta. */
      const delTurno4 = (texto: string, tarjetasAnteriores: unknown) =>
        siClaroParaNegocio({
          texto,
          toque: false,
          ctx,
          turno: 4,
          tarjetasAnteriores,
          ahora: AHORA,
        });
      expect(delTurno4('sí', [tarjeta])).toBe('p3');
      /* Sin ella, como antes: no vale. Y lo mismo de antes sigue sin valer. */
      expect(delTurno4('sí', [])).toBeNull();
      expect(delTurno4(primero, [tarjeta])).toBeNull();
    }
  });
});

describe('tarjetaQueFaltaNegocio', () => {
  const RESUMEN = {
    tipo: 'resumen',
    propuesta: 'p3',
    fecha: 'guardada',
  } as unknown as TarjetaNegocio;

  it('la última que se enseñó de esa propuesta, de la más nueva a la más vieja', () => {
    const otra = { ...RESUMEN, fecha: 'más vieja' } as TarjetaNegocio;
    const suya = tarjetaQueFaltaNegocio({
      propuesta: reserva(),
      anteriores: [
        { rol: 'assistant', tarjetas: [otra] },
        { rol: 'user', tarjetas: null },
        {
          rol: 'assistant',
          tarjetas: [{ tipo: 'resumen', propuesta: 'p2' }, RESUMEN] as unknown,
        },
        { rol: 'assistant', tarjetas: [] },
      ],
      idioma: 'es',
      zona: 'Europe/Madrid',
    });
    expect(suya).toBe(RESUMEN);
  });

  it('si ya no está en la historia, rehecha como la hacen las herramientas', () => {
    const ahora = new Date(AHORA);
    const rehecha = (p: PropuestaNegocio, idioma: 'es' | 'en' = 'es') =>
      tarjetaQueFaltaNegocio({
        propuesta: p,
        anteriores: [],
        idioma,
        zona: 'Europe/Madrid',
        ahora,
      });

    expect(rehecha(reserva())).toEqual({
      tipo: 'resumen',
      propuesta: 'p3',
      sede: 'Centro',
      direccion: 'Calle Mayor 1',
      fecha: 'miércoles 23 de diciembre',
      lineas: [
        {
          servicio: 'Corte',
          profesional: 'Lucía',
          hora: '10:00',
          precio: formatearPrecio(25, 'EUR', 'es'),
        },
      ],
      total: formatearPrecio(25, 'EUR', 'es'),
      pago: pagoEnElLocal('es'),
      prueba: false,
      cliente: ANA,
    });
    expect(rehecha(cancelacion())).toEqual({
      tipo: 'cancelacion',
      propuesta: 'p4',
      cita: CITA,
      prueba: false,
      cliente: ANA,
    });
    expect(rehecha(cambio())).toEqual({
      tipo: 'cambio',
      propuesta: 'p5',
      cliente: ANA,
      servicio: 'Corte',
      sede: 'Centro',
      antes: { fecha: CITA.fecha, hora: '10:00', profesional: 'Lucía' },
      despues: { fecha: 'el viernes 25', hora: '17:00', profesional: 'Marcos' },
    });
    expect(rehecha(alta(), 'en')).toEqual({
      tipo: 'alta_cliente',
      propuesta: 'p6',
      nombre: 'Luis Gil',
      telefono: '600111222',
      email: 'luis@x.es',
      aviso: avisoAltaCliente('en'),
    });
    /* Cada una con la tarjeta de su tipo. */
    for (const p of [reserva(), cancelacion(), cambio(), alta()]) {
      expect(rehecha(p)?.tipo).toBe(TARJETA_DE_PROPUESTA[p.tipo]);
    }
  });

  it('sin los datos para rehacerla: null', () => {
    expect(
      tarjetaQueFaltaNegocio({
        propuesta: reserva({ reserva: undefined }),
        anteriores: [],
        idioma: 'es',
        zona: 'Europe/Madrid',
      }),
    ).toBeNull();
  });
});
