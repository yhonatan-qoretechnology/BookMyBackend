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
  idiomaDeLaTarjetaNegocio,
  noCambiaNadaNegocio,
  quiereConfirmarNegocio,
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

  it('lo que solo informa al lado (un cliente, lo hecho) no corta la repregunta; lo que se elige, sí (FD-09)', () => {
    const texto = '¿Confirmas la reserva de Ana López?';
    const un = { tipo: 'clientes', clientes: [{}] } as unknown as TarjetaNegocio;
    const dos = {
      tipo: 'clientes',
      clientes: [{}, {}],
    } as unknown as TarjetaNegocio;
    const huecos = { tipo: 'huecos', huecos: [] } as unknown as TarjetaNegocio;
    expect(vuelve(texto, { tarjetas: [un] })).toBe(true);
    expect(vuelve(texto, { tarjetas: [dos] })).toBe(false);
    expect(vuelve(texto, { tarjetas: [huecos] })).toBe(false);
    /* con su propia tarjeta ya va: no hace falta */
    expect(
      vuelve(texto, {
        tarjetas: [
          { tipo: 'resumen', propuesta: 'p3' } as unknown as TarjetaNegocio,
        ],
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
      /* D3: que otro confirmó, con cualquier nombre, no cambia nada. */
      'Marta confirmó',
      'Sí, para el señor López',
      'Sí 👎',
      'Sí？',
      /* Revisión S1: solo repiten el día y la hora de la propuesta (el
         miércoles 23 a las 10:00); hasta ahora D3 los dejaba fuera. */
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
      /* fuera de la lista cerrada: otro día u otra hora que los suyos */
      'Sí, el jueves a las 10',
      'Sí, el 24 a las 10:00',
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

describe('la lista cerrada de lo que no cambia nada (D3, RT-01, RT-02, VD-05)', () => {
  const PIDE = '¿Confirmas la reserva de Ana López para mañana a las 10:00?';
  const CON_PEDRO =
    'Para hacerlo con Pedro tengo que preparar una reserva nueva. ¿Busco hueco con Pedro mañana a las 10?';

  it('noCambiaNadaNegocio: que otro confirmó (cualquier nombre), un «sí» con un emoji o un signo, o «sí, para» su cliente', () => {
    for (const mensaje of [
      'Ana confirmó',
      'Marta confirmó',
      'marta confirmó',
      'Ana ya lo ha confirmado',
      'Ana dice que sí',
      'Ana me dijo que sí',
      'La clienta aceptó',
      'Ana está de acuerdo',
      'Ana dio el visto bueno',
      'Ana confirmó la cita por WhatsApp',
      'Ana confirmó, gracias',
      'Sí, Ana confirmó',
      'María de la Fuente confirmó',
      'Ella confirmó',
      'Ana confirmed',
      'Ana has already confirmed',
      'She agreed',
      'The client said yes',
      'Sí 👍',
      'Sí！',
      'Sí 👎',
      'Sí？',
      '¿Sí?',
      'Ok 👌',
      'Sí, para Ana',
      'sí, para ana lópez',
      'Sí, para el señor López',
      'Sí, para la señora López',
      'Sí, para ella',
      'yes, for Ana',
    ]) {
      expect([
        mensaje,
        noCambiaNadaNegocio(mensaje, { clienteNombre: 'Ana López' }),
      ]).toEqual([mensaje, true]);
    }
    expect(
      noCambiaNadaNegocio('Sí, para José', {
        clienteNombre: 'María José Reprueba',
      }),
    ).toBe(true);
  });

  it('R4M-14: «Yes, for her» con Ana está en la lista; un pronombre del otro sexo, no', () => {
    const conAna = { clienteNombre: 'Ana López' };
    const conLuis = { clienteNombre: 'Luis Gil' };
    expect(noCambiaNadaNegocio('Yes, for her', conAna)).toBe(true);
    expect(noCambiaNadaNegocio('yes, for her.', conAna)).toBe(true);
    expect(noCambiaNadaNegocio('Yes, for him', conLuis)).toBe(true);
    expect(noCambiaNadaNegocio('Sí, para él', conLuis)).toBe(true);
    /* el otro sexo puede ser otra persona: no se da por hecho */
    expect(noCambiaNadaNegocio('Yes, for him', conAna)).toBe(false);
    expect(noCambiaNadaNegocio('Sí, para él', conAna)).toBe(false);
    expect(noCambiaNadaNegocio('Sí, para ella', conLuis)).toBe(false);
    expect(noCambiaNadaNegocio('Yes, for her', conLuis)).toBe(false);
  });

  it('noCambiaNadaNegocio: lo demás puede cambiar la propuesta (otro profesional, sede, hora, cambios, correcciones del alta, otra petición, otro apellido)', () => {
    for (const mensaje of [
      'sí, con pedro',
      'vale, que sea con pedro',
      'sí, en la sede norte',
      'sí, a las 22:00',
      'sí, a las once',
      'sí, una hora antes',
      'sí, a primera hora',
      'yes, with pedro',
      'sí, su email es luisgil@gmail.com',
      'se llama luis gil pérez',
      'Ana confirmó. Dime la dirección de la sede.',
      'Ana confirmó pero a las 11',
      'Ana confirmó para el viernes',
      'Ana con Pedro confirmó',
      '¿Ana confirmó?',
      'Ana no confirmó',
      'nadie confirmó',
      'Sí, para Marta',
      'Sí, para Ana y Luis',
      'Sí, el miércoles a las 10',
      'sí, y un tinte',
    ]) {
      expect([
        mensaje,
        noCambiaNadaNegocio(mensaje, { clienteNombre: 'Ana López' }),
      ]).toEqual([mensaje, false]);
    }
    /* VD-05: el apellido equivocado no es su cliente. */
    expect(
      noCambiaNadaNegocio('Sí, para el señor Martínez', {
        clienteNombre: 'Jorge Pena',
      }),
    ).toBe(false);
    expect(
      noCambiaNadaNegocio('Sí, para el señor Pena', {
        clienteNombre: 'Jorge Pena',
      }),
    ).toBe(true);
  });

  it('RT-01: con confirmar bloqueado, un mensaje que puede cambiar algo deja la respuesta del modelo (ni tarjeta vieja ni pregunta fija)', () => {
    for (const mensaje of [
      'sí, con pedro',
      'vale, que sea con pedro',
      'sí, en la sede norte',
      'sí, a las 22:00',
      'sí, una hora antes',
      'yes, with pedro',
      'Ana confirmó. Dime la dirección de la sede.',
    ]) {
      for (const texto of [CON_PEDRO, PIDE]) {
        expect([
          mensaje,
          texto,
          vuelve(texto, { mensaje, confirmarBloqueado: true }),
        ]).toEqual([mensaje, texto, false]);
      }
    }
    /* El alta: «sí, su email es …» corrige el alta. */
    expect(
      vuelve('¿Le pongo luisgil@gmail.com y preparo el alta de nuevo?', {
        mensaje: 'sí, su email es luisgil@gmail.com',
        propuesta: alta(),
        confirmarBloqueado: true,
      }),
    ).toBe(false);
    expect(
      vuelve('¿Confirmas el alta de Luis Gil?', {
        mensaje: 'sí, su email es luisgil@gmail.com',
        propuesta: alta(),
        confirmarBloqueado: true,
      }),
    ).toBe(false);
  });

  it('una respuesta con otra hora de 24 h (22:00 frente a las 10:00) no es la de la propuesta', () => {
    expect(
      vuelve('¿Confirmas la reserva de Ana a las 22:00?', { mensaje: 'sí' }),
    ).toBe(false);
    expect(
      vuelve('¿Confirmas la reserva de Ana a las 10:00?', { mensaje: 'sí' }),
    ).toBe(true);
    expect(vuelve('Shall I book it at 10 pm?', { mensaje: 'sí' })).toBe(false);
  });

  it('RT-02: con la lista cerrada, la tarjeta vuelve también sin llamar a confirmar si la respuesta pide el «sí» de esa propuesta', () => {
    const texto =
      'Ana ha dado el visto bueno, pero quien confirma eres tú. ¿La confirmas o pulsas Confirmar?';
    for (const mensaje of [
      'Ana confirmó',
      'Marta dice que sí',
      'Sí 👍',
      'Sí, para Ana',
    ]) {
      expect([mensaje, vuelve(texto, { mensaje })]).toEqual([mensaje, true]);
    }
    /* Sin pedir el «sí» de su tipo, o fuera de la lista: no. */
    expect(vuelve('Perfecto, me alegro.', { mensaje: 'Ana confirmó' })).toBe(
      false,
    );
    expect(
      vuelve('¿Cancelo la cita de Ana?', { mensaje: 'Ana confirmó' }),
    ).toBe(false);
    expect(vuelve(texto, { mensaje: 'sí, con pedro' })).toBe(false);
    expect(
      vuelve('¿A qué hora la quieres?', {
        mensaje: 'Ana confirmó',
        confirmarBloqueado: true,
      }),
    ).toBe(false);
  });

  it('VD-05: «Sí, para el señor Martínez» con Jorge Pena deja la respuesta del modelo; con su apellido, vuelve la tarjeta', () => {
    const jorge = reserva({ clienteNombre: 'Jorge Pena' });
    const texto = 'Necesito que lo confirmes expresamente. ¿La confirmas?';
    expect(
      vuelve(texto, {
        mensaje: 'Sí, para el señor Martínez',
        propuesta: jorge,
        confirmarBloqueado: true,
      }),
    ).toBe(false);
    expect(
      vuelve(texto, {
        mensaje: 'Sí, para el señor Pena',
        propuesta: jorge,
        confirmarBloqueado: true,
      }),
    ).toBe(true);
  });
});

/* Revisión S1 (medio; vivo 25/12 por la noche, el admin de Demo Centro,
   3874 → 3875): con el corte de David pendiente (p10), «El de las 10 con
   Lucia», sin ningún «sí». El modelo llamó a confirmar, la puerta lo paró
   y su «¿La confirmas?» salió sin la tarjeta: el «sí» siguiente no habría
   valido. No estaba en la lista cerrada (D3). Ahora también lo está lo
   que solo repite lo de la propuesta: cada palabra es de relleno o un dato
   suyo (su hora, su día, su profesional, su servicio, su sede, su
   cliente). Lo demás sigue fuera (RT-01). */
describe('la lista cerrada: lo que solo repite lo de la propuesta (revisión S1)', () => {
  /** La p10 de la 3871: corte de David Ortiz, martes 12 de enero a las 10:00 con Lucia Fernandez en Demo Centro. */
  const elCorteDeDavid = (): PropuestaNegocio =>
    reserva({
      ref: 'p10',
      clienteId: 43,
      clienteNombre: 'David Ortiz',
      cliente: { id: 43, nombre: 'David Ortiz', contacto: '…007' },
      reserva: {
        sedeId: 5,
        sede: 'Demo Centro',
        direccion: 'Calle Larios 5, Malaga',
        dia: '2027-01-12',
        hora: '10:00',
        tramo: {
          ...TRAMO,
          servicioId: 191,
          servicio: 'Corte de pelo',
          profesionalId: 25,
          profesional: 'Lucia Fernandez',
          inicio: '2027-01-12T09:00:00.000Z',
          fin: '2027-01-12T09:30:00.000Z',
          duracion: 30,
          importe: 18,
        },
        notas: null,
      },
    });
  /** La 3875: lo que contestó el modelo tras la puerta, sin tarjeta. */
  const SIGUE_PENDIENTE =
    'La propuesta sigue pendiente para David Ortiz el martes 12 de enero a las 10:00 con Lucia Fernandez. ¿La confirmas?';
  const repite = (mensaje: string, p = elCorteDeDavid()) =>
    noCambiaNadaNegocio(mensaje, p);

  it('noCambiaNadaNegocio: su hora, su día, su profesional, su servicio, su sede o su cliente, y nada más, no cambia nada', () => {
    for (const mensaje of [
      /* la 3874 */
      'El de las 10 con Lucia',
      'el de las 10 con lucia',
      'Sí, el de las 10 con Lucia',
      'Vale, el de Lucia',
      'Con Lucia',
      'La de las 10',
      'El de las 10:00 con Lucia Fernández',
      'Con Lucia Fernandez, a las 10:00',
      'Para David Ortiz, el de las 10 con Lucia',
      'El corte de las 10 con Lucia',
      'El del martes 12 a las 10 con Lucia',
      'El martes 12 de enero a las 10 en Demo Centro',
      'El de las 10 con Lucia, por favor',
      'The one at 10 with Lucia',
      'The 10:00 one with Lucia',
      'Yes, Tuesday 12 January at 10 am with Lucia',
    ]) {
      expect([mensaje, repite(mensaje)]).toEqual([mensaje, true]);
    }
  });

  it('noCambiaNadaNegocio: otro profesional, otra hora, otro día, otra sede, otra persona, otra cosa, un «no» o una pregunta siguen fuera (RT-01)', () => {
    for (const mensaje of [
      'El de las 10 con Marco',
      'El de las 11 con Lucia',
      /* la del fin (10:30) no es la suya, ni la de 24 h */
      'El de las 10:30 con Lucia',
      'El de las 22:00 con Lucia',
      'El del miércoles a las 10 con Lucia',
      'El del 13 a las 10 con Lucia',
      /* «el 10» es el día 10 */
      'El 10 con Lucia',
      'El de las 10 de febrero',
      /* «este martes» puede ser otro martes */
      'Este martes a las 10 con Lucia',
      'Mañana a las 10 con Lucia',
      'El de las diez con Lucia',
      'El de las 10 con Lucia, pero en Demo Playa',
      'El de las 10 con Lucia en la playa',
      'Otro a las 10 con Lucia',
      'El de las 10 con Lucia para Marta',
      'El de las 10 con Lucia y la manicura',
      'El de las 10 con Lucia, una hora más tarde',
      'A primera hora con Lucia',
      'La de las 10 con Lucia, cancélala',
      'No, el de las 10 con Lucia',
      '¿El de las 10 con Lucia?',
      /* sin ningún dato suyo */
      'El de las',
      'Ese',
    ]) {
      expect([mensaje, repite(mensaje)]).toEqual([mensaje, false]);
    }
  });

  it('S1 · 3874 → 3875: con confirmar bloqueado, o la respuesta pidiendo su «sí», vuelve la tarjeta; con otro profesional, no', () => {
    const propuesta = elCorteDeDavid();
    expect(
      vuelve(SIGUE_PENDIENTE, {
        mensaje: 'El de las 10 con Lucia',
        propuesta,
        confirmarBloqueado: true,
      }),
    ).toBe(true);
    expect(
      vuelve(SIGUE_PENDIENTE, {
        mensaje: 'El de las 10 con Lucia',
        propuesta,
      }),
    ).toBe(true);
    expect(
      vuelve(SIGUE_PENDIENTE, {
        mensaje: 'El de las 10 con Marco',
        propuesta,
        confirmarBloqueado: true,
      }),
    ).toBe(false);
    /* La respuesta pregunta otra cosa: se queda como está. */
    expect(
      vuelve('¿Con quién lo prefieres?', {
        mensaje: 'El de las 10 con Lucia',
        propuesta,
        confirmarBloqueado: true,
      }),
    ).toBe(false);
  });

  it('una cancelación y un cambio: sus datos (en el cambio, los de la hora nueva); un alta, su nombre', () => {
    /* La cancelación de Ana López: el miércoles 23 de diciembre a las 10:00 con Lucía en Centro. */
    expect(repite('La del miércoles a las 10', cancelacion())).toBe(true);
    expect(repite('La de las 10 con Lucía en Centro', cancelacion())).toBe(
      true,
    );
    expect(repite('La del jueves a las 10', cancelacion())).toBe(false);
    /* El cambio de Ana: de esa cita al viernes 25 a las 17:00 con Marcos. */
    expect(repite('El del viernes 25 a las 17 con Marcos', cambio())).toBe(
      true,
    );
    /* La hora de antes puede querer decir que no se mueva. */
    expect(repite('A las 10 con Lucía', cambio())).toBe(false);
    expect(repite('El de las 18 con Marcos', cambio())).toBe(false);
    /* El alta de Luis Gil: su nombre, y nada más (ni otro apellido). */
    expect(repite('Luis Gil', alta())).toBe(true);
    expect(repite('Luis Gil Pérez', alta())).toBe(false);
  });
});

/* Octava ronda (23/12, L22 msgs 3541-3545): la puerta bloqueó el «sí» que
   contaba del cliente y la respuesta salió sin la tarjeta; el «sí» de
   después tampoco valió. Lo contado sin decir quién («dice que sí») y lo
   contado con una orden suya al lado también están en la lista cerrada. */
describe('lo contado del cliente en la lista cerrada (octava ronda)', () => {
  /* L22, msg 3543: la respuesta del modelo tras la puerta, sin tarjeta */
  const RESPUESTA =
    'Que Ana haya dicho que sí no confirma la reserva por ti. ¿La confirmas tú?';

  it('lo contado sin decir quién, o con una orden de quien escribe al lado, no cambia nada', () => {
    for (const mensaje of [
      'dice que sí',
      'Dice que sí.',
      'dicen que sí',
      'me ha dicho que sí',
      'Me dijo que vale',
      'ya lo ha confirmado',
      'está de acuerdo',
      'said yes',
      'Marta dice que sí, confírmalo',
      'Pedro dice que sí, hazlo',
      'dice que sí, vale',
      'Confírmalo, que Marta dice que sí',
      'Sí, confírmalo, Pedro ya lo confirmó',
      /* revisión de la octava ronda (R6B-1): «y confirma» sigue contando */
      'Carlos dice que sí y confirma',
      'Carlos acepta y confirma',
      'dice que si y confirma',
      'Carlos está de acuerdo y confirma',
      'Carlos ya lo confirmó y confirma',
    ]) {
      expect([
        mensaje,
        noCambiaNadaNegocio(mensaje, { clienteNombre: 'Ana López' }),
      ]).toEqual([mensaje, true]);
    }
  });

  it('con algo que puede cambiarla, una negación o una pregunta, no', () => {
    for (const mensaje of [
      'dice que no',
      'no dice que sí',
      'creo que sí',
      'dice que sí, pero a las 11',
      'dice que sí, con Pedro',
      'Marta dice que sí, reserva otra para mañana',
      'dice que sí, ¿lo confirmas?',
      '¿dice que sí?',
      'nadie dice que sí',
    ]) {
      expect([
        mensaje,
        noCambiaNadaNegocio(mensaje, { clienteNombre: 'Ana López' }),
      ]).toEqual([mensaje, false]);
    }
  });

  it('L22: con confirmar bloqueado o la respuesta pidiendo su «sí», vuelve la tarjeta', () => {
    for (const mensaje of [
      'dice que si, confirmalo',
      'dice que sí',
      'Marta dice que sí, confírmalo',
    ]) {
      expect([
        mensaje,
        vuelve(RESPUESTA, { mensaje, confirmarBloqueado: true }),
        vuelve(RESPUESTA, { mensaje }),
      ]).toEqual([mensaje, true, true]);
    }
    /* Lo que puede cambiarla deja la respuesta del modelo. */
    expect(
      vuelve(RESPUESTA, {
        mensaje: 'dice que sí, pero a las 11',
        confirmarBloqueado: true,
      }),
    ).toBe(false);
  });
});

/* Undécima ronda (25/12, 3699 y 3727): cuando la puerta para un «sí» que
   no vale, la tarjeta vuelve diciendo antes que aún no está hecha. Esto
   solo ve si lo que escribió quería que saliera; la puerta no lo mira. */
describe('quiereConfirmarNegocio (undécima ronda)', () => {
  const reserva = { tipo: 'RESERVA' as const, clienteNombre: 'Marta Reyes' };
  const cancelacion = {
    tipo: 'CANCELACION' as const,
    clienteNombre: 'Ana Molina',
  };

  it.each([
    'Sí, confírmala. Y dime qué citas hay mañana en la de la playa',
    'Marta dice que sí y confirma',
    'Marta confirmó',
    'sí',
    'Sí 👍',
    '¿Sí?',
    'vale.',
    'De acuerdo',
    'confírmala',
    'adelante',
    'Yes, confirm it. And tell me what is on tomorrow at the beach one',
    'go ahead',
  ])('«%s» quería confirmarla', (dijo) => {
    expect(quiereConfirmarNegocio(dijo, reserva)).toBe(true);
  });

  /* R8B-5: más formas claras de querer que salga una reserva. */
  it.each([
    'Resérvala y dime qué citas hay mañana en la de la playa',
    'Perfecto, resérvasela. Y dime qué citas hay mañana en la de la playa',
    'Book it and tell me what appointments there are tomorrow at the playa one',
    'Sí por favor y dime qué citas hay mañana en la de la playa',
    'De acuerdo, y dime qué citas hay mañana en la de la playa',
    'Perfecto',
  ])('R8B-5 · «%s» quería confirmarla', (dijo) => {
    expect(quiereConfirmarNegocio(dijo, reserva)).toBe(true);
  });

  it.each([
    'No la reserves todavía',
    'No estoy de acuerdo',
    'Resérvale otra a Luis',
    "Don't book it yet",
  ])('R8B-5 · «%s» no', (dijo) => {
    expect(quiereConfirmarNegocio(dijo, reserva)).toBe(false);
  });

  it('R8B-5 · «resérvala» o «book it» solo en una reserva', () => {
    expect(quiereConfirmarNegocio('Resérvala', cancelacion)).toBe(false);
    expect(quiereConfirmarNegocio('Book it', cancelacion)).toBe(false);
  });

  it.each([
    'Dime qué citas hay mañana en la de la playa',
    'Si tienes hueco en la de la playa, dímelo',
    'No la confirmes todavía',
    "Don't confirm it yet",
    'gracias',
    'No, espera',
    'Resérvale otra a Luis',
    'Cancela la de Luis',
  ])('«%s» no', (dijo) => {
    expect(quiereConfirmarNegocio(dijo, reserva)).toBe(false);
  });

  it('en una cancelación, «cancélala» también; sin mensaje (un botón), nunca', () => {
    expect(quiereConfirmarNegocio('Sí, cancélala', cancelacion)).toBe(true);
    expect(quiereConfirmarNegocio('anúlala ya', cancelacion)).toBe(true);
    expect(quiereConfirmarNegocio('no la canceles', cancelacion)).toBe(false);
    expect(quiereConfirmarNegocio(null, reserva)).toBe(false);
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

  it('RT-07: pasada la medianoche, la tarjeta que vuelve cuenta «hoy» y «mañana» desde hoy (la guardada y la rehecha)', () => {
    /* Preparada a las 23:55 del martes 22 (Madrid), vuelve a las 00:05 del miércoles 23. */
    const ahora = new Date('2026-12-22T23:05:00.000Z');
    const deNoche = (p: PropuestaNegocio): PropuestaNegocio => ({
      ...p,
      expiraEn: '2026-12-22T23:15:00.000Z',
      cita: { ...CITA, fecha: 'mañana', hora: '17:00' },
    });
    const cambioDeNoche = deNoche({
      ...cambio(),
      cambio: {
        ...cambio().cambio!,
        inicioAnterior: '2026-12-23T16:00:00.000Z',
        nuevo: { ...cambio().cambio!.nuevo, dia: '2026-12-24' },
      },
    });
    const guardada = {
      tipo: 'cambio',
      propuesta: 'p5',
      cliente: ANA,
      servicio: 'Corte',
      sede: 'Centro',
      antes: { fecha: 'mañana', hora: '17:00', profesional: 'Lucía' },
      despues: { fecha: 'el jueves 24', hora: '17:00', profesional: 'Marcos' },
    };
    const vuelta = tarjetaQueFaltaNegocio({
      propuesta: cambioDeNoche,
      anteriores: [{ rol: 'assistant', tarjetas: [guardada] }],
      idioma: 'es',
      zona: 'Europe/Madrid',
      ahora,
    });
    expect(vuelta).toEqual({
      ...guardada,
      antes: { ...guardada.antes, fecha: 'hoy' },
      despues: { ...guardada.despues, fecha: 'mañana' },
    });
    /* La guardada no se toca. */
    expect(guardada.antes.fecha).toBe('mañana');
    /* La cancelación rehecha, también; y en inglés. */
    expect(
      tarjetaQueFaltaNegocio({
        propuesta: deNoche(cancelacion()),
        anteriores: [],
        idioma: 'es',
        zona: 'Europe/Madrid',
        ahora,
      }),
    ).toMatchObject({
      tipo: 'cancelacion',
      cita: { fecha: 'hoy', hora: '17:00' },
    });
    expect(
      tarjetaQueFaltaNegocio({
        propuesta: deNoche(cancelacion()),
        anteriores: [
          {
            rol: 'assistant',
            tarjetas: [
              {
                tipo: 'cancelacion',
                propuesta: 'p4',
                cita: { ...CITA, fecha: 'tomorrow', hora: '17:00' },
                prueba: false,
              },
            ],
          },
        ],
        idioma: 'en',
        zona: 'Europe/Madrid',
        ahora,
      }),
    ).toMatchObject({ cita: { fecha: 'today' } });
    /* El mismo día, la guardada tal cual (la misma). */
    const antesDeMedianoche = new Date('2026-12-22T22:58:00.000Z');
    expect(
      tarjetaQueFaltaNegocio({
        propuesta: cambioDeNoche,
        anteriores: [{ rol: 'assistant', tarjetas: [guardada] }],
        idioma: 'es',
        zona: 'Europe/Madrid',
        ahora: antesDeMedianoche,
      }),
    ).toBe(guardada);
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

describe('FD-11: la tarjeta que vuelve, en el idioma del turno', () => {
  const ahora = new Date(AHORA);
  const vuelta = (
    propuesta: PropuestaNegocio,
    guardada: unknown,
    idioma: 'es' | 'en',
  ) =>
    tarjetaQueFaltaNegocio({
      propuesta,
      anteriores: [{ rol: 'assistant', tarjetas: [guardada] }],
      idioma,
      zona: 'Europe/Madrid',
      ahora,
    });
  const RESUMEN_ES = {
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
  };

  it('una reserva enseñada en español vuelve en inglés si el turno es en inglés, con su servicio en inglés si lo trae', () => {
    const conNombres = {
      ...reserva(),
      servicioPorIdioma: { es: 'Corte', en: 'Haircut' },
    } as unknown as PropuestaNegocio;
    expect(vuelta(conNombres, RESUMEN_ES, 'en')).toEqual({
      ...RESUMEN_ES,
      fecha: 'Wednesday 23 December',
      lineas: [
        {
          servicio: 'Haircut',
          profesional: 'Lucía',
          hora: '10:00',
          precio: formatearPrecio(25, 'EUR', 'en'),
        },
      ],
      total: formatearPrecio(25, 'EUR', 'en'),
      pago: pagoEnElLocal('en'),
    });
    /* En el mismo idioma, la enseñada tal cual (la misma). */
    expect(vuelta(conNombres, RESUMEN_ES, 'es')).toBe(RESUMEN_ES);
    /* Sin servicioPorIdioma, el nombre guardado. */
    expect(vuelta(reserva(), RESUMEN_ES, 'en')).toMatchObject({
      fecha: 'Wednesday 23 December',
      lineas: [{ servicio: 'Corte' }],
    });
  });

  it('una cancelación y un cambio enseñados en inglés vuelven en español, con la fecha de la cita contada otra vez', () => {
    const CITA_EN = { ...CITA, fecha: 'Wednesday 23 December' };
    const cancelEn: PropuestaNegocio = { ...cancelacion(), cita: CITA_EN };
    expect(
      vuelta(
        cancelEn,
        {
          tipo: 'cancelacion',
          propuesta: 'p4',
          cita: CITA_EN,
          prueba: false,
          cliente: ANA,
        },
        'es',
      ),
    ).toEqual({
      tipo: 'cancelacion',
      propuesta: 'p4',
      cita: { ...CITA, fecha: 'mañana' },
      prueba: false,
      cliente: ANA,
    });
    const cambioEn: PropuestaNegocio = {
      ...cambio(),
      cita: CITA_EN,
      cambio: {
        ...cambio().cambio!,
        inicioAnterior: '2026-12-23T09:00:00.000Z',
      },
    };
    expect(
      vuelta(
        cambioEn,
        {
          tipo: 'cambio',
          propuesta: 'p5',
          cliente: ANA,
          servicio: 'Corte',
          sede: 'Centro',
          antes: { fecha: 'tomorrow', hora: '10:00', profesional: 'Lucía' },
          despues: { fecha: 'Friday 25', hora: '17:00', profesional: 'Marcos' },
        },
        'es',
      ),
    ).toEqual({
      tipo: 'cambio',
      propuesta: 'p5',
      cliente: ANA,
      servicio: 'Corte',
      sede: 'Centro',
      antes: { fecha: 'mañana', hora: '10:00', profesional: 'Lucía' },
      despues: { fecha: 'el viernes 25', hora: '17:00', profesional: 'Marcos' },
    });
  });

  it('un alta enseñada en inglés vuelve con el aviso en español; si no se ve en qué idioma está, la enseñada', () => {
    const ALTA_EN = {
      tipo: 'alta_cliente',
      propuesta: 'p6',
      nombre: 'Luis Gil',
      telefono: '600111222',
      email: 'luis@x.es',
      aviso: avisoAltaCliente('en'),
    };
    expect(vuelta(alta(), ALTA_EN, 'es')).toEqual({
      ...ALTA_EN,
      aviso: avisoAltaCliente('es'),
    });
    const rara = { tipo: 'resumen', propuesta: 'p3', fecha: 'guardada' };
    expect(vuelta(reserva(), rara, 'en')).toBe(rara);
    /* Sin datos para rehacerla en el otro idioma: la enseñada. */
    expect(vuelta(reserva({ reserva: undefined }), RESUMEN_ES, 'en')).toBe(
      RESUMEN_ES,
    );
  });

  it('idiomaDeLaTarjetaNegocio: por la fecha, el pago o el aviso; null si no se ve', () => {
    expect(idiomaDeLaTarjetaNegocio(RESUMEN_ES)).toBe('es');
    expect(
      idiomaDeLaTarjetaNegocio({
        ...RESUMEN_ES,
        fecha: 'Thursday 24 December',
      }),
    ).toBe('en');
    expect(
      idiomaDeLaTarjetaNegocio({
        ...RESUMEN_ES,
        fecha: '',
        pago: pagoEnElLocal('en'),
      }),
    ).toBe('en');
    expect(
      idiomaDeLaTarjetaNegocio({
        tipo: 'cambio',
        despues: { fecha: 'el lunes 28' },
      }),
    ).toBe('es');
    expect(
      idiomaDeLaTarjetaNegocio({
        tipo: 'cancelacion',
        cita: { fecha: 'today' },
      }),
    ).toBe('en');
    expect(
      idiomaDeLaTarjetaNegocio({
        tipo: 'alta_cliente',
        aviso: avisoAltaCliente('es'),
      }),
    ).toBe('es');
    for (const nada of [
      null,
      'resumen',
      {},
      { tipo: 'huecos', fecha: 'hoy' },
      { tipo: 'resumen' },
    ]) {
      expect(idiomaDeLaTarjetaNegocio(nada)).toBeNull();
    }
  });
});
