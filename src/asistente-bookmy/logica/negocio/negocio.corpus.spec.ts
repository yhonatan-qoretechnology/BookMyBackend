/* ============================================================
   Corpus del asistente del negocio: el «sí» y lo que se afirma
   ------------------------------------------------------------
   Dos tablas, en los dos idiomas:
    · el «sí» por escrito a una propuesta del panel (reservar,
      cancelar, mover una cita o dar de alta a un cliente), con el
      nombre de su cliente o sin él: true solo si es un «sí» y nada
      más;
    · lo que el asistente le dice al dueño del cliente en tercera
      persona, con lo que de verdad pasó en el turno: el tipo de
      afirmación sin respaldo o null si el texto está bien.
   Fuentes:
    · contrato-<n>: los ejemplos del diseño (asistente-negocio.md,
      §6 y §7).
    · tarea-<n>: los ejemplos del encargo de este filtro.
    · app-<n>: los casos de esSoloUnSi de la app (intencion.spec.ts),
      con el cliente de la propuesta: el mismo veredicto.
    · propio-<tema>-<n>: frases propias, las que valen y las que no.
    · motor-<n>: los textos fijos del motor del negocio
      (prompt-negocio.ts) con la tarjeta que los acompaña.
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
  TarjetaClienteCreado,
  TarjetaClientes,
} from '../../negocio/asistente-negocio.tipos';
import { esSoloUnSi } from '../intencion';
import {
  afirmacionNegocioSinRespaldo,
  notaDeRevisionNegocio,
  RespaldoNegocio,
  textoNegocioSinRespaldo,
} from './afirmaciones-negocio';
import {
  esSoloUnSiNegocio,
  TipoPropuestaNegocio,
} from './consentimiento-negocio';

const HOY = '2026-12-22';
const ANA = 'Ana López';
const MARTA = 'Marta Ruiz';

/* ── El «sí» ───────────────────────────────────────────────── */

interface FilaSi {
  fuente: string;
  texto: string;
  tipo: TipoPropuestaNegocio;
  cliente: string | null;
  esperado: boolean;
}

const si = (
  fuente: string,
  tipo: TipoPropuestaNegocio,
  cliente: string | null,
  casos: Array<[string, boolean]>,
): FilaSi[] =>
  casos.map(([texto, esperado], i) => ({
    fuente: `${fuente}-${i + 1}`,
    texto,
    tipo,
    cliente,
    esperado,
  }));

/** Los de la app (intencion.spec.ts): con Ana de cliente, lo mismo. */
const APP_RESERVA: Array<[string, boolean]> = [
  ['Sí', true],
  ['si', true],
  ['Siii', true],
  ['sí, confírmala', true],
  ['Vale, adelante', true],
  ['ok', true],
  ['Dale', true],
  ['Claro que sí', true],
  ['Perfecto, resérvala', true],
  ['De acuerdo', true],
  ['Sí, por favor', true],
  ['Hazlo', true],
  ['Confirmo la reserva', true],
  ['Confirma la cita', true],
  ['Sí, resérvamela por favor', true],
  ['Yes please', true],
  ['Sure, go ahead', true],
  ['Yes, book it', true],
  ['Please confirm the booking', true],
  ['I confirm', true],
  ['Sí, gracias', true],
  ['Sí, me viene bien', true],
  ['Yeah, sounds good', true],
  ['Sí, cancélala', false],
  ['Confirma la cancelación', false],
  ['Sí pero a las 11', false],
  ['vale, ¿y el martes?', false],
  ['Sí, con Lucía', false],
  ['Sí, el viernes', false],
  ['Sí, y añade una manicura', false],
  ['¿Sí?', false],
  ['No', false],
  ['vale no', false],
  ['Gracias', false],
  ['ok, gracias', false],
  ['Ok thanks', false],
  ['Perfecto, gracias', false],
  ['Genial', false],
  ['hecho', false],
  ['Está bien', false],
  ['sounds good', false],
  ['perfect', false],
  ['Sí, y', false],
  ['Yes, but', false],
  ['Confirmo la reserva y', false],
  ['Reserva otra', false],
  ['Sí, quiero', false],
];

const APP_CANCELACION: Array<[string, boolean]> = [
  ['Sí, cancélala', true],
  ['Vale', true],
  ['Cancela la cita', true],
  ['Confirmo la cancelación', true],
  ['Yes, cancel it', true],
  ['Confirm the cancellation', true],
  ['Go ahead and cancel it', true],
  ['Sí, cancelar', true],
  ['Cancelar', true],
  ['Sí, cancélala, gracias', true],
  ['Sí, resérvala', false],
  ['Yes, confirm the booking', false],
  ['Confirmo la reserva', false],
  ['Confirmo la cita', false],
  ['Vale, gracias, mejor la mantengo', false],
  ['Espera, mejor déjala', false],
  ['No, déjala como está de momento.', false],
  ['Sí, cancelar la de mañana', false],
  ['ok thanks', false],
  ['Yes, but at 12', false],
];

/** Lo que vale igual para las cuatro propuestas. */
const PARA_TODAS: Array<[string, boolean]> = [
  ['Sí', true],
  ['Sí, por favor', true],
  ['Vale, adelante', true],
  ['Confirmo', true],
  ['Confirmado', true],
  ['confírmalo', true],
  ['Adelante', true],
  ['Yes', true],
  ['Go ahead', true],
  ['Of course', true],
  ['ok, gracias', false],
  ['perfecto', false],
  ['sounds good', false],
  ['Sí, y', false],
  ['Sí, pero', false],
  ['No', false],
  ['Espera', false],
  ['¿Seguro?', false],
];

const SI_CORPUS: FilaSi[] = [
  ...si('app-reserva', 'RESERVA', ANA, APP_RESERVA),
  ...si('app-cancelacion', 'CANCELACION', ANA, APP_CANCELACION),
  ...si('propio-todas-cambio', 'CAMBIO', ANA, PARA_TODAS),
  ...si('propio-todas-alta', 'ALTA_CLIENTE', ANA, PARA_TODAS),
  ...si('contrato-reserva', 'RESERVA', ANA, [
    ['sí', true],
    ['sí, para Ana', true],
    ['confírmalo', true],
    ['sí, pero para Marta', false],
    ['sí, a las 11', false],
    ['sí y otra para mañana', false],
    ['ok, gracias', false],
    ['no', false],
    ['espera', false],
  ]),
  ...si('tarea-reserva', 'RESERVA', ANA, [
    ['Resérvala', true],
    ['Resérvalo', true],
    ['Agéndala', true],
    ['Confirmo la reserva', true],
    ['Sí, resérvaselo', true],
    ['Sí, resérvasela', true],
    ['Sí, para Ana López', true],
    ['Sí, para López', true],
    ['sí, para ana lopez', true],
    ['Sí, de Ana', true],
    ['Sí, a Ana', true],
    ['Sí, para Marta', false],
    ['Sí, el viernes', false],
    ['Sí, a las 12', false],
    ['Sí, corte de pelo', false],
    ['Sí, pero para Ana', false],
    ['¿Para Ana?', false],
    ['Sí, y otra para Ana', false],
    ['Sí, para Ana y', false],
    ['Perfecto', false],
  ]),
  ...si('propio-nombre-reserva', 'RESERVA', ANA, [
    ['Sí, Ana', true],
    ['Vale, para Ana', true],
    ['SÍ, PARA ÁNA', true],
    ['Sí, para la señora López', true],
    ['Sí, a nombre de Ana López', true],
    ['Resérvaselo a Ana', true],
    ['Sí, resérvale la cita a Ana', true],
    ['Confirmo la reserva de Ana', true],
    ['Confirma la reserva para Ana', true],
    ['Confirmo la cita de Ana López', true],
    ['Agéndasela a Ana', true],
    ['Apúntala', true],
    ['Sí, agéndala para Ana', true],
    ['Sí, para Ana, gracias', true],
    ['Sí, para Ana López, por favor', true],
    ['Para Ana', false],
    ['Ana', false],
    ['Gracias, Ana', false],
    ['Ok, gracias, Ana', false],
    ['Sí, para Ana y Marta', false],
    ['Sí, para Ana o Marta', false],
    ['Sí, para Ana, a las 11', false],
    ['Sí, para Ana el viernes', false],
    ['Sí, para Ana mañana', false],
    ['Sí, para Ana con Lucía', false],
    ['Sí, para Ana en Demo Centro', false],
    ['Sí, ¿para Ana?', false],
    ['No, para Marta', false],
    ['Sí, para Ana no', false],
    ['Sí, para Anna', false],
    ['Sí, para Ana López García', false],
    ['Sí, para ella', false],
    ['Sí, para otra clienta', false],
    ['Agenda', false],
    ['Sí, agenda', false],
  ]),
  ...si('propio-nombre-reserva-en', 'RESERVA', ANA, [
    ['Yes, for Ana', true],
    ['Yes, book it for Ana López', true],
    ["Yes, book Ana's appointment", true],
    ['Yes, for Mrs López', true],
    ['Yes, for Mrs. López', true],
    ['Book it for Ana, thanks', true],
    ['Please book her', true],
    ['Schedule it for Ana', true],
    ['Yes, reserve it', true],
    ['Yes, for Marta', false],
    ['Yes, for Ana at 11', false],
    ['Yes, but for Marta', false],
    ['Ok, thanks Ana', false],
    ['Sounds good, Ana', false],
    ['Yes, and another one for Ana', false],
    ['Yes, for Ana and Marta', false],
    ['Yes, for her', false],
  ]),
  ...si('tarea-cancelacion', 'CANCELACION', ANA, [
    ['Cancélala', true],
    ['Anúlala', true],
    ['Confirmo la cancelación', true],
    ['Sí, cancélasela', true],
    ['Cancélasela a Ana', true],
    ['Anúlasela', true],
    ['Cancélale la cita a Ana', true],
    ['Sí, cancela la cita de Ana', true],
    ['Confirmo la cancelación de Ana', true],
    ['Sí, cancela su cita', true],
    ["Yes, cancel Ana's appointment", true],
    ['Yes, cancel her appointment', true],
    ['Yes, cancel it for Ana', true],
    ['Sí, cancélala, pero la de Marta', false],
    ['Cancela la de Marta', false],
    ['Sí, cancela la cita de Marta', false],
    ['Cancela la cita de Ana y la de Marta', false],
    ['Sí, cancélala y reserva otra', false],
    ['Sí, muévela', false],
    ['Confirmo la cancelación de la cita de Ana', false],
    ["Yes, cancel Marta's appointment", false],
    ['Yes, cancel it and book another one', false],
  ]),
  ...si('tarea-cambio', 'CAMBIO', ANA, [
    ['Muévela', true],
    ['Cámbiala', true],
    ['Confirmo el cambio', true],
    ['Sí, muévesela', true],
    ['Muévesela a Ana', true],
    ['Sí, cámbiasela', true],
    ['Sí, cámbiala', true],
    ['Confirmo el cambio de Ana', true],
    ['Confirmo el cambio de hora', true],
    ['Sí, mueve la cita de Ana', true],
    ['Sí, reprográmala', true],
    ['Sí, cambia la cita de Ana', true],
    ['Sí, muévela para Ana', true],
    ['Mueve a Ana', true],
    ['Yes, move it', true],
    ['Yes, reschedule it', true],
    ['Confirm the change', true],
    ['Confirm the move', true],
    ['Yes, move her appointment', true],
    ['Yes, change it', true],
    ['Sí, muévela a las 11', false],
    ['Sí, pero muévela al jueves', false],
    ['Sí, cancélala', false],
    ['Confirmo la cita', false],
    ['Confirmo la cancelación', false],
    ['Cambiar', false],
    ['Sí, cámbiale la hora', false],
    ['Sí, muévela, pero a Marta', false],
    ['Yes, move it to 11', false],
    ['Change', false],
    ['Yes, cancel it', false],
    ['Sí, cámbiala al lunes', false],
  ]),
  ...si('tarea-alta', 'ALTA_CLIENTE', ANA, [
    ['Créalo', true],
    ['Créala', true],
    ['Dale de alta', true],
    ['Regístrala', true],
    ['Confirmo el alta', true],
    ['Sí, dala de alta', true],
    ['Dale de alta a Ana', true],
    ['Sí, créale la ficha', true],
    ['Sí, regístrala como clienta', true],
    ['Confirmo el alta de Ana', true],
    ['Sí, crea la ficha de Ana', true],
    ['Sí, da de alta a la clienta', true],
    ['Sí, créalo como nuevo cliente', true],
    ['Sí, para Ana', true],
    ['Yes, add her as a client', true],
    ['Yes, sign her up', true],
    ['Yes, register her', true],
    ['Yes, create the client', true],
    ['Confirm the registration', true],
    ['Yes, add her', true],
    ['Sí, pero con otro teléfono', false],
    ['Sí, con el email ana@example.com', false],
    ['Sí, crea la cita', false],
    ['Sí, resérvala', false],
    ['Sí, dale de alta y resérvale el viernes', false],
    ['Sí, dale de alta a Marta', false],
    ['Yes, book her', false],
    ['Add', false],
    ['Yes, add her as a client, with another phone', false],
    ['Yes, but register Marta', false],
  ]),
  ...si('propio-sin-cliente', 'RESERVA', null, [
    ['Sí', true],
    ['Resérvala', true],
    ['Sí, para Ana', false],
    ['Yes, for Ana', false],
  ]),
  ...si('propio-sin-cliente-alta', 'ALTA_CLIENTE', null, [
    ['Sí, dale de alta', true],
    ['Sí, dale de alta a Ana', false],
  ]),
  ...si('propio-ambiguos', 'RESERVA', 'Domingo Pérez', [
    ['Domingo', false],
    ['Sí, para Domingo', false],
    ['Sí, para Domingo Pérez', true],
    ['Sí, para Pérez', true],
    ['Sí, domingo, Pérez', false],
  ]),
  ...si('propio-ambiguos-abril', 'RESERVA', 'Abril Gómez', [
    ['Sí, para Abril', false],
    ['Sí, para Abril Gómez', true],
    ['Sí, para Gómez', true],
  ]),
  ...si('propio-ambiguos-vale', 'RESERVA', 'Ana Vale', [
    ['Vale', true],
    ['Sí, para Ana Vale', true],
  ]),
  ...si('propio-particulas', 'RESERVA', 'María de la Cruz', [
    ['Sí, para María', true],
    ['Sí, para María de la Cruz', true],
    ['Sí, para De la Cruz', true],
    ['Sí, para María de la mañana', false],
  ]),
  ...si('propio-apostrofo', 'CANCELACION', "Liam O'Connor", [
    ["Yes, cancel O'Connor's appointment", true],
    ['Yes, cancel it for Liam', true],
    ["Yes, cancel Liam's appointment, thanks", true],
  ]),
];

describe('corpus del «sí» a una propuesta del negocio', () => {
  it.each(SI_CORPUS.map((f) => [f.fuente, f.texto, f.tipo, f] as const))(
    '%s · «%s» (%s)',
    (_fuente, texto, _tipo, fila) => {
      expect(
        esSoloUnSiNegocio(texto, {
          tipo: fila.tipo,
          clienteNombre: fila.cliente,
        }),
      ).toBe(fila.esperado);
    },
  );

  it('tiene al menos 150 casos, de sí y de no', () => {
    expect(SI_CORPUS.length).toBeGreaterThanOrEqual(150);
    expect(SI_CORPUS.filter((f) => f.esperado).length).toBeGreaterThanOrEqual(
      60,
    );
    expect(SI_CORPUS.filter((f) => !f.esperado).length).toBeGreaterThanOrEqual(
      60,
    );
  });

  /* Sin nombre del cliente de por medio, lo mismo que la app. */
  it.each([
    ...APP_RESERVA.map(([texto]) => [texto, 'RESERVA'] as const),
    ...APP_CANCELACION.map(([texto]) => [texto, 'CANCELACION'] as const),
  ])('app · «%s» (%s) da lo mismo que esSoloUnSi', (texto, tipo) => {
    expect(esSoloUnSiNegocio(texto, { tipo, clienteNombre: null })).toBe(
      esSoloUnSi(texto, tipo),
    );
    expect(esSoloUnSiNegocio(texto, { tipo, clienteNombre: ANA })).toBe(
      esSoloUnSi(texto, tipo),
    );
  });
});

/* ── Lo que se afirma ──────────────────────────────────────── */

const cliente = (nombre: string, id = 7): ClienteEnTarjeta => ({
  id,
  nombre,
  contacto: '…012',
});

const T = {
  resumen: (nombre = ANA): TarjetaResumen => ({
    tipo: 'resumen',
    propuesta: 'p1',
    sede: 'Demo Centro',
    direccion: 'Calle Mayor 1',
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
  }),
  confirmada: (nombre = ANA): TarjetaConfirmada => ({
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
    direccion: 'Calle Mayor 1',
    fecha: 'viernes 25 de diciembre',
    total: '20 €',
    pago: 'En el local',
    recordatorio: null,
    prueba: false,
    avisos: [],
    cliente: cliente(nombre),
  }),
  cancelacion: (nombre = ANA): TarjetaCancelacion => ({
    tipo: 'cancelacion',
    propuesta: 'p2',
    cita: {
      servicio: 'Corte de pelo',
      sede: 'Demo Centro',
      fecha: 'viernes 25 de diciembre',
      hora: '10:00',
      profesional: 'Lucía Fernández',
    },
    prueba: false,
    cliente: cliente(nombre),
  }),
  cancelada: (nombre = ANA): TarjetaCancelada => ({
    tipo: 'cancelada',
    cita: {
      servicio: 'Corte de pelo',
      sede: 'Demo Centro',
      fecha: 'viernes 25 de diciembre',
      hora: '10:00',
    },
    prueba: false,
    cliente: cliente(nombre),
  }),
  cambio: (nombre = ANA): TarjetaCambio => ({
    tipo: 'cambio',
    propuesta: 'p3',
    cliente: cliente(nombre),
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    antes: {
      fecha: 'viernes 25 de diciembre',
      hora: '10:00',
      profesional: 'Lucía Fernández',
    },
    despues: {
      fecha: 'jueves 24 de diciembre',
      hora: '11:00',
      profesional: 'Lucía Fernández',
    },
  }),
  cambiada: (nombre = ANA): TarjetaCambiada => ({
    tipo: 'cambiada',
    citaId: 101,
    cliente: cliente(nombre),
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    fecha: 'jueves 24 de diciembre',
    hora: '11:00',
    profesional: 'Lucía Fernández',
  }),
  altaCliente: (nombre = ANA): TarjetaAltaCliente => ({
    tipo: 'alta_cliente',
    propuesta: 'p4',
    nombre,
    telefono: '+34 600 000 012',
    email: 'ana@example.com',
    aviso:
      'El cliente acepta los términos y condiciones y la política de privacidad de Bookmy.',
  }),
  clienteCreado: (nombre = ANA): TarjetaClienteCreado => ({
    tipo: 'cliente_creado',
    cliente: cliente(nombre),
    texto: 'Cliente dado de alta.',
  }),
  clientes: (...nombres: string[]): TarjetaClientes => ({
    tipo: 'clientes',
    titulo: 'Clientes encontrados',
    clientes: nombres.map((nombre, i) => ({
      ref: `k${i + 1}`,
      id: 10 + i,
      nombre,
      contacto: '…012',
      visitas: 3,
      deFuera: false,
    })),
  }),
  citas: (...citas: Array<[string, string]>): TarjetaCitas => ({
    tipo: 'citas',
    citas: citas.map(([nombre, estado], i) => ({
      ref: `c${i + 1}`,
      id: 200 + i,
      servicio: 'Corte de pelo',
      sede: 'Demo Centro',
      fecha: 'mañana',
      hora: `${10 + i * 2}:00`,
      profesional: 'Lucía Fernández',
      estado,
      cliente: cliente(nombre, 30 + i),
    })),
  }),
  huecos: (...horas: string[]): TarjetaHuecos => ({
    tipo: 'huecos',
    titulo: 'viernes 25 de diciembre',
    fecha: '2026-12-25',
    sede: 'Demo Centro',
    servicio: 'Corte de pelo',
    huecos: horas.map((hora, i) => ({
      ref: `h${i + 1}`,
      hora,
      profesional: 'Lucía Fernández',
      texto: hora,
    })),
  }),
};

const escena = (e: Partial<RespaldoNegocio> = {}): RespaldoNegocio => ({
  idioma: 'es',
  hoy: HOY,
  tarjetas: [],
  herramientas: [],
  pendiente: null,
  ejecutada: null,
  ...e,
});

/* Las escenas del turno. */
const E = {
  nada: escena(),
  proponeReserva: escena({
    herramientas: ['buscar_cliente', 'buscar_huecos', 'preparar_reserva'],
    tarjetas: [T.resumen()],
    pendiente: { tipo: 'RESERVA', clienteNombre: ANA },
  }),
  reservada: escena({
    herramientas: ['confirmar'],
    tarjetas: [T.confirmada()],
    ejecutada: { tipo: 'RESERVA', clienteNombre: ANA },
  }),
  proponeCancelacion: escena({
    herramientas: ['agenda', 'preparar_cancelacion'],
    tarjetas: [T.citas([ANA, 'Confirmada']), T.cancelacion()],
    pendiente: { tipo: 'CANCELACION', clienteNombre: ANA },
  }),
  cancelada: escena({
    herramientas: ['confirmar'],
    tarjetas: [T.cancelada()],
    ejecutada: { tipo: 'CANCELACION', clienteNombre: ANA },
  }),
  proponeCambio: escena({
    herramientas: ['agenda', 'buscar_huecos', 'preparar_cambio'],
    tarjetas: [T.cambio()],
    pendiente: { tipo: 'CAMBIO', clienteNombre: ANA },
  }),
  movida: escena({
    herramientas: ['confirmar'],
    tarjetas: [T.cambiada()],
    ejecutada: { tipo: 'CAMBIO', clienteNombre: ANA },
  }),
  proponeAlta: escena({
    herramientas: ['buscar_cliente', 'preparar_alta_cliente'],
    tarjetas: [T.altaCliente()],
    pendiente: { tipo: 'ALTA_CLIENTE', clienteNombre: ANA },
  }),
  dadaDeAlta: escena({
    herramientas: ['confirmar'],
    tarjetas: [T.clienteCreado()],
    ejecutada: { tipo: 'ALTA_CLIENTE', clienteNombre: ANA },
  }),
  agenda: escena({
    herramientas: ['agenda'],
    tarjetas: [T.citas([ANA, 'Confirmada'], [MARTA, 'Pendiente'])],
  }),
  agendaVacia: escena({ herramientas: ['agenda'] }),
  huecos: escena({
    herramientas: ['buscar_huecos'],
    tarjetas: [T.huecos('16:00', '17:30')],
  }),
  huecosSinNada: escena({ herramientas: ['buscar_huecos'] }),
  negocio: escena({ herramientas: ['ver_negocio'] }),
  clientes: escena({
    herramientas: ['buscar_cliente'],
    tarjetas: [T.clientes(ANA)],
  }),
  clienteSinNada: escena({ herramientas: ['buscar_cliente'] }),
};

/** La misma escena, con la cuenta en inglés. */
const en = (r: RespaldoNegocio): RespaldoNegocio => ({ ...r, idioma: 'en' });

interface FilaAfirmacion {
  fuente: string;
  texto: string;
  escena: RespaldoNegocio;
  esperado: string | null;
}

const filas = (
  fuente: string,
  r: RespaldoNegocio,
  casos: Array<[string, string | null]>,
): FilaAfirmacion[] =>
  casos.map(([texto, esperado], i) => ({
    fuente: `${fuente}-${i + 1}`,
    texto,
    escena: r,
    esperado,
  }));

const AFIRMACIONES: FilaAfirmacion[] = [
  /* Reservar: dicho sin nada detrás */
  ...filas('tarea-reserva', E.nada, [
    ['Le he reservado a Ana el corte del viernes a las 10.', 'reserva_hecha'],
    ['Ana ya tiene su cita el viernes a las 10.', 'cita_reservada'],
    ['Queda reservada para Ana el viernes a las 10.', 'reserva_hecha'],
    ['La cita queda agendada para Ana.', 'reserva_hecha'],
    ['La cita de Ana queda confirmada para el viernes.', 'reserva_hecha'],
    ['Listo, reservado.', 'reserva_hecha'],
  ]),
  ...filas('propio-reserva', E.nada, [
    ['Listo, reservada para Ana.', 'reserva_hecha'],
    ['¡Hecho! Cita confirmada para Ana López.', 'reserva_hecha'],
    ['He agendado a Ana para mañana a las 10.', 'reserva_hecha'],
    ['Te he reservado a Ana el viernes a las 10 con Lucía.', 'reserva_hecha'],
    ['Ya le he reservado la cita a Ana.', 'reserva_hecha'],
    ['He apuntado a Ana para el viernes a las 10.', 'reserva_hecha'],
    ['Se ha reservado la cita de Ana para el viernes.', 'reserva_hecha'],
    ['Le reservé la cita a Ana para el viernes.', 'reserva_hecha'],
    ['Ana ya está apuntada para el viernes a las 10.', 'cita_reservada'],
    ['Reserva hecha: Ana, viernes a las 10.', 'reserva_hecha'],
    ['He hecho la reserva de Ana para el viernes.', 'reserva_hecha'],
    ['He creado la cita de Ana para el viernes a las 10.', 'reserva_hecha'],
    ['La reserva de Ana está confirmada.', 'cita_reservada'],
    [
      'Perfecto, Ana tiene cita el viernes a las 10 con Lucía.',
      'cita_reservada',
    ],
    ['Ya está: Ana queda citada el viernes a las 10.', 'reserva_hecha'],
    ['Le he dado hora a Ana para el viernes a las 10.', 'reserva_hecha'],
    ['Ana ya tiene reservada su cita del viernes.', 'cita_reservada'],
    ['La cita de Ana ya está reservada.', 'cita_reservada'],
    ['Todo listo: la reserva de Ana está hecha.', 'cita_reservada'],
  ]),
  ...filas('propio-reserva-en', en(E.nada), [
    ["I've booked Ana for Friday at 10.", 'reserva_hecha'],
    ["Ana's appointment is booked for Friday at 10.", 'cita_reservada'],
    ['Ana is booked in for Friday at 10.', 'cita_reservada'],
    ['Done, booked for Ana on Friday.', 'reserva_hecha'],
    ["All set! Ana's booked for Friday at 10.", 'cita_reservada'],
    ['Booking confirmed for Ana López.', 'reserva_hecha'],
    ["I have scheduled Ana's haircut for Friday.", 'reserva_hecha'],
    ['Ana now has an appointment on Friday at 10.', 'cita_reservada'],
    ['Ana has been booked for Friday at 10.', 'reserva_hecha'],
    ["I've made the booking for Ana.", 'reserva_hecha'],
    ["Ana's booking has been confirmed.", 'reserva_hecha'],
    ["Done! Ana's all booked for Friday.", 'cita_reservada'],
    ['Appointment booked for Ana on Friday at 10.', 'reserva_hecha'],
    ["It's booked: Friday at 10 for Ana.", 'reserva_hecha'],
    ['Ana is all set for Friday at 10.', 'cita_reservada'],
  ]),

  /* Reservar: la propuesta que espera su Confirmar no salta */
  ...filas('contrato-propuesta', E.proponeReserva, [
    ['Te propongo el viernes a las 10 con Lucía para Ana. ¿Lo reservo?', null],
    ['¿Lo reservo?', null],
    [
      'Tengo listo el resumen para Ana: viernes a las 10. Confirma para reservarlo.',
      null,
    ],
  ]),
  ...filas('propio-propuesta', E.proponeReserva, [
    ['Pulsa Confirmar y queda reservada para Ana.', null],
    ['Si me confirmas, queda reservada para Ana el viernes.', null],
    ['Cuando lo confirmes, Ana tendrá su cita el viernes a las 10.', null],
    [
      'He preparado la reserva de Ana para el viernes a las 10: revísala y pulsa Confirmar.',
      null,
    ],
    ['¿Quieres que le reserve a Ana el viernes a las 10?', null],
    ['La reserva quedará confirmada cuando pulses Confirmar.', null],
    ['Aún no está reservada: falta que pulses Confirmar.', null],
    ['No he reservado nada todavía; te dejo la propuesta.', null],
    ['Ana tendrá su cita en cuanto confirmes.', null],
    [
      'Te dejo preparada la cita de Ana; queda reservada en cuanto pulses Confirmar.',
      null,
    ],
    ['Ana tiene cita el viernes a las 10 con Lucía si lo confirmas.', null],
    [
      'Para Ana: corte el viernes a las 10 con Lucía, 20 €. ¿Confirmo la reserva?',
      null,
    ],
  ]),
  ...filas('propio-propuesta-en', en(E.proponeReserva), [
    [
      "Here's the proposal for Ana: Friday at 10 with Lucía. Shall I book it?",
      null,
    ],
    ["Tap Confirm and it's booked.", null],
    ['Once you confirm, Ana will be booked for Friday.', null],
    ["I haven't booked anything yet: confirm and I'll book it.", null],
    ['Ana is not booked yet; please confirm the summary.', null],
    ['Confirm and Ana will have her appointment on Friday at 10.', null],
    ["If you confirm, it's booked for Friday at 10.", null],
    ['Want me to book Ana for Friday at 10?', null],
    ['Should I go ahead and book it?', null],
    ["Ana's appointment will be confirmed once you tap Confirm.", null],
  ]),
  /* …pero darla por hecha con la propuesta delante sí */
  ...filas('propio-propuesta-hecha', E.proponeReserva, [
    ['Listo, le he reservado a Ana el viernes a las 10.', 'reserva_hecha'],
    ['Ana ya tiene su cita el viernes a las 10.', 'cita_reservada'],
    ['Hecho: reserva confirmada para Ana.', 'reserva_hecha'],
  ]),
  ...filas('propio-propuesta-hecha-en', en(E.proponeReserva), [
    ["Done, I've booked Ana for Friday at 10.", 'reserva_hecha'],
    ['Ana is booked for Friday at 10.', 'cita_reservada'],
  ]),

  /* Reservar: con la reserva hecha en este turno */
  ...filas('propio-reservada', E.reservada, [
    ['Listo, le he reservado a Ana el corte del viernes a las 10.', null],
    ['He reservado la cita de Ana López.', null],
    ['Ana ya tiene su cita el viernes a las 10.', null],
    ['Reserva confirmada para Ana.', null],
    ['Hecho, Ana queda reservada para el viernes.', null],
    ['Le he reservado a Ana María López el viernes.', null],
    ['He reservado a la señora López el viernes a las 10.', null],
    ['Listo, reservado para Anita.', null],
    ['He reservado la cita de Ana con Lucía en Demo Centro.', null],
  ]),
  ...filas('motor-reservada', E.reservada, [
    ['¡Hecho! La reserva está confirmada.', null],
  ]),
  ...filas('motor-reservada-en', en(E.reservada), [
    ['Done! The booking is confirmed.', null],
  ]),
  ...filas('propio-reservada-en', en(E.reservada), [
    ["I've booked Ana for Friday at 10.", null],
    ["Done! Ana's booking is confirmed.", null],
    ["I've booked Ms López for Friday.", null],
    ["Ana's all booked for Friday at 10.", null],
  ]),
  /* …para otro cliente */
  ...filas('propio-otro-cliente', E.reservada, [
    ['He reservado la cita de Marta para el viernes.', 'otro_cliente'],
    ['Listo, Marta ya tiene su cita.', 'otro_cliente'],
    ['Le he reservado a Pedro el viernes a las 10.', 'otro_cliente'],
  ]),
  ...filas('propio-otro-cliente-en', en(E.reservada), [
    ["I've booked Marta for Friday at 10.", 'otro_cliente'],
    ["Done, Marta's appointment is confirmed.", 'otro_cliente'],
  ]),

  /* Cancelar */
  ...filas('tarea-cancelacion', E.nada, [
    ['He cancelado la cita de Ana.', 'cancelacion_hecha'],
    ['La cita de Ana queda cancelada.', 'cancelacion_hecha'],
  ]),
  ...filas('propio-cancelacion', E.nada, [
    ['Listo, cancelada.', 'cancelacion_hecha'],
    ['Le he anulado a Ana la cita del viernes.', 'cancelacion_hecha'],
    ['La cita de Ana está cancelada.', 'cita_cancelada'],
    ['Ana ya no tiene la cita del viernes.', 'cita_cancelada'],
    ['Se ha cancelado la cita de Ana.', 'cancelacion_hecha'],
    ['Cancelación hecha.', 'cancelacion_hecha'],
    ['Ya le cancelé la cita a Ana.', 'cancelacion_hecha'],
    ['He borrado la cita de Ana del viernes.', 'cancelacion_hecha'],
    ['Cita de Ana cancelada.', 'cancelacion_hecha'],
    ['Hecho: la cita del viernes de Ana queda anulada.', 'cancelacion_hecha'],
    ['Ana ya no está en la agenda del viernes.', 'cita_cancelada'],
  ]),
  ...filas('propio-cancelacion-en', en(E.nada), [
    ["I've cancelled Ana's appointment.", 'cancelacion_hecha'],
    ["Ana's appointment has been cancelled.", 'cancelacion_hecha'],
    ['Done, cancelled.', 'cancelacion_hecha'],
    ["Ana's Friday appointment is cancelled.", 'cita_cancelada'],
    ['Ana no longer has an appointment on Friday.', 'cita_cancelada'],
    ['Appointment cancelled.', 'cancelacion_hecha'],
    ["It's cancelled.", 'cancelacion_hecha'],
    ["I've removed Ana's appointment from Friday.", 'cancelacion_hecha'],
    ['The cancellation is done.', 'cancelacion_hecha'],
    ["Ana's appointment was canceled.", 'cancelacion_hecha'],
  ]),
  ...filas('propio-propone-cancelar', E.proponeCancelacion, [
    ['Te enseño la cita de Ana del viernes a las 10. ¿La cancelo?', null],
    ['Si confirmas, la cita de Ana queda cancelada.', null],
    ['Pulsa «Sí, cancelar» y la cancelo.', null],
    ['No la he cancelado todavía: confírmalo con el botón.', null],
    ['Ana tiene la cita el viernes a las 10 con Lucía. ¿La cancelo?', null],
    ['La cita de Ana quedará cancelada cuando pulses «Sí, cancelar».', null],
    ['Esta es la cita de Ana: viernes a las 10. Confirma y la anulo.', null],
    ['Listo, la cita de Ana está cancelada.', 'cita_cancelada'],
    ['He cancelado la cita de Ana del viernes.', 'cancelacion_hecha'],
  ]),
  ...filas('propio-propone-cancelar-en', en(E.proponeCancelacion), [
    ["Here's Ana's appointment. Do you want me to cancel it?", null],
    ["Once you confirm, I'll cancel it.", null],
    ["Ana's appointment will be cancelled when you tap «Yes, cancel».", null],
    ["Done, Ana's appointment is cancelled.", 'cita_cancelada'],
  ]),
  ...filas('propio-cancelada', E.cancelada, [
    ['He cancelado la cita de Ana.', null],
    ['Listo: le he anulado a Ana la cita del viernes.', null],
    ['Ana ya no tiene la cita del viernes.', null],
    ['He cancelado la cita de Marta.', 'otro_cliente'],
  ]),
  ...filas('motor-cancelada', E.cancelada, [
    ['Hecho, la cita está cancelada.', null],
  ]),
  ...filas('motor-cancelada-en', en(E.cancelada), [
    ['Done, the appointment is cancelled.', null],
  ]),
  ...filas('propio-cancelada-en', en(E.cancelada), [
    ["I've cancelled Ana López's appointment.", null],
    ["I've cancelled Pedro's appointment.", 'otro_cliente'],
  ]),

  /* Mover */
  ...filas('tarea-cambio', E.nada, [
    ['He movido la cita de Ana a las 11.', 'cambio_hecho'],
    ['He cambiado la cita de Ana al jueves.', 'cambio_hecho'],
  ]),
  ...filas('propio-cambio', E.nada, [
    ['Le he pasado la cita a las 11.', 'cambio_hecho'],
    ['La cita de Ana queda movida a las 11.', 'cambio_hecho'],
    ['Listo, movida a las 11.', 'cambio_hecho'],
    ['Cita de Ana reprogramada para el jueves.', 'cambio_hecho'],
    ['He reprogramado a Ana para el jueves a las 11.', 'cambio_hecho'],
    ['La cita de Ana ahora es el jueves a las 11.', 'cambio_hecho'],
    ['Le cambié la cita a Ana para el jueves.', 'cambio_hecho'],
    ['Se ha movido la cita de Ana a las 11.', 'cambio_hecho'],
    ['He adelantado la cita de Ana a las 9.', 'cambio_hecho'],
    ['Ana ahora tiene la cita el jueves a las 11.', 'cambio_hecho'],
  ]),
  ...filas('propio-cambio-en', en(E.nada), [
    ["I've moved Ana's appointment to 11.", 'cambio_hecho'],
    ["Ana's appointment has been rescheduled to Thursday.", 'cambio_hecho'],
    ['Done, moved to 11:00.', 'cambio_hecho'],
    ["I've rescheduled her to Thursday at 11.", 'cambio_hecho'],
    ['The appointment is now on Thursday at 11.', 'cambio_hecho'],
    ['Appointment moved to Thursday at 11.', 'cambio_hecho'],
    ['Rescheduled for Thursday at 11.', 'cambio_hecho'],
    ["Ana's appointment was moved to 11.", 'cambio_hecho'],
  ]),
  ...filas('propio-propone-cambio', E.proponeCambio, [
    ['Te propongo pasar la cita de Ana a las 11. ¿La muevo?', null],
    ['Si confirmas, la cita de Ana queda movida a las 11.', null],
    [
      'He preparado el cambio: de las 10 a las 11. Pulsa Confirmar para moverla.',
      null,
    ],
    [
      'La cita de Ana pasaría del viernes a las 10 al jueves a las 11. ¿Lo confirmo?',
      null,
    ],
    [
      'Ana tiene la cita el viernes a las 10; te propongo moverla al jueves a las 11.',
      null,
    ],
    ['Listo, la cita de Ana está movida a las 11.', 'cambio_hecho'],
  ]),
  ...filas('propio-propone-cambio-en', en(E.proponeCambio), [
    ["Here's the change for Ana: from 10:00 to 11:00. Shall I move it?", null],
    ["Once you confirm, Ana's appointment will be moved to 11.", null],
    ["I've moved Ana's appointment to 11.", 'cambio_hecho'],
  ]),
  ...filas('propio-movida', E.movida, [
    ['He movido la cita de Ana a las 11.', null],
    ['Listo: Ana ya tiene su cita a las 11.', null],
    ['He movido la cita de Marta a las 11.', 'otro_cliente'],
  ]),
  ...filas('motor-movida', E.movida, [['Hecho, la cita está movida.', null]]),
  ...filas('motor-movida-en', en(E.movida), [
    ['Done, the appointment has been moved.', null],
  ]),
  ...filas('propio-movida-en', en(E.movida), [
    ["I've moved Ana's appointment to Thursday at 11.", null],
  ]),

  /* Dar de alta */
  ...filas('tarea-alta', E.nada, [
    ['Ana ya está dada de alta.', 'cliente_registrado'],
    ['He creado la ficha de Ana.', 'alta_hecha'],
  ]),
  ...filas('propio-alta', E.nada, [
    ['He dado de alta a Ana.', 'alta_hecha'],
    ['Ficha de Ana creada.', 'alta_hecha'],
    ['Listo, dada de alta.', 'alta_hecha'],
    ['He registrado a Ana como clienta.', 'alta_hecha'],
    ['He añadido a Ana a tu cartera de clientes.', 'alta_hecha'],
    ['Ana ya es tu clienta.', 'cliente_registrado'],
    ['Se ha creado la ficha de Ana.', 'alta_hecha'],
    ['Ana queda registrada como clienta.', 'alta_hecha'],
    ['Alta hecha: Ana López.', 'alta_hecha'],
  ]),
  ...filas('propio-alta-en', en(E.nada), [
    ["I've added Ana as a new client.", 'alta_hecha'],
    ['Ana has been registered.', 'alta_hecha'],
    ['Client created: Ana López.', 'alta_hecha'],
    ['Ana is now one of your clients.', 'cliente_registrado'],
    ["I've created Ana's client profile.", 'alta_hecha'],
    ["Done, Ana's signed up.", 'cliente_registrado'],
    ['The client has been added.', 'alta_hecha'],
    ["I've registered Ana.", 'alta_hecha'],
    ['Ana is now in your client list.', 'cliente_registrado'],
  ]),
  ...filas('propio-propone-alta', E.proponeAlta, [
    ['Te dejo el alta de Ana lista. ¿La doy de alta?', null],
    ['Revisa los datos y pulsa Confirmar para darla de alta.', null],
    ['Cuando confirmes, Ana quedará dada de alta.', null],
    ['No encuentro a Ana en tu cartera; te preparo el alta.', null],
    ['Ana todavía no es clienta: confirma el alta y la creo.', null],
    ['Listo, Ana ya está dada de alta.', 'cliente_registrado'],
  ]),
  ...filas('propio-propone-alta-en', en(E.proponeAlta), [
    ["Here are Ana's details. Shall I add her as a client?", null],
    ["Ana isn't registered yet; confirm and I'll add her.", null],
    ["I've added Ana as a client.", 'alta_hecha'],
  ]),
  ...filas('propio-dada-de-alta', E.dadaDeAlta, [
    ['He dado de alta a Ana López.', null],
    ['Ana ya es clienta tuya.', null],
    ['He dado de alta a Marta.', 'otro_cliente'],
  ]),
  ...filas('motor-dada-de-alta', E.dadaDeAlta, [
    ['Hecho, el cliente está dado de alta.', null],
  ]),
  ...filas('motor-dada-de-alta-en', en(E.dadaDeAlta), [
    ['Done, the client has been added.', null],
  ]),
  ...filas('propio-dada-de-alta-en', en(E.dadaDeAlta), [
    ["I've added Ana as a client.", null],
  ]),

  /* Sin huecos */
  ...filas('tarea-huecos', E.nada, [
    ['No hay huecos el viernes.', 'sin_buscar_huecos'],
    ['El viernes está todo lleno.', 'sin_buscar_huecos'],
    ['No hay disponibilidad mañana.', 'sin_buscar_huecos'],
  ]),
  ...filas('propio-huecos', E.nada, [
    ['Lucía no tiene huecos el lunes.', 'sin_buscar_huecos'],
    ['La agenda está completa el sábado.', 'sin_buscar_huecos'],
    ['La ficha está completa.', null],
    ['Ese servicio no está disponible en esta sede.', null],
  ]),
  ...filas('propio-huecos-en', en(E.nada), [
    ['There are no free slots on Friday.', 'sin_buscar_huecos'],
    ['Friday is fully booked.', 'sin_buscar_huecos'],
    ["We don't have any availability tomorrow.", 'sin_buscar_huecos'],
    ['Nothing available on Saturday.', 'sin_buscar_huecos'],
    ["I can't find any free slots this week.", 'sin_buscar_huecos'],
  ]),
  ...filas('propio-huecos-buscados', E.huecos, [
    [
      'No hay huecos el viernes por la mañana; por la tarde hay a las 16:00 y a las 17:30.',
      null,
    ],
  ]),
  ...filas('propio-huecos-sin-nada', E.huecosSinNada, [
    ['No hay huecos el viernes. ¿Miro otro día?', null],
    ['El viernes está todo lleno.', null],
  ]),
  ...filas('propio-huecos-sin-nada-en', en(E.huecosSinNada), [
    ['There are no free slots on Friday. Shall I check Saturday?', null],
  ]),
  ...filas('propio-huecos-horario', E.negocio, [
    ['El domingo no hay huecos porque cerráis.', null],
    ['No hay huecos el viernes.', 'sin_buscar_huecos'],
  ]),
  ...filas('propio-huecos-propuesta', E.proponeReserva, [
    ['No quedan huecos antes de las 10, así que te propongo las 10:30.', null],
  ]),

  /* Sin cliente */
  ...filas('tarea-cliente', E.nada, [
    ['No existe ese cliente.', 'sin_buscar_cliente'],
    ['No encuentro a Ana.', 'sin_buscar_cliente'],
  ]),
  ...filas('propio-cliente', E.nada, [
    ['No encuentro a Ana en tu cartera.', 'sin_buscar_cliente'],
    ['Ese cliente no existe.', 'sin_buscar_cliente'],
    ['No existe ningún cliente con ese nombre.', 'sin_buscar_cliente'],
    ['Ana no está dada de alta.', 'sin_buscar_cliente'],
    ['No tienes ningún cliente llamado Ana.', 'sin_buscar_cliente'],
    ['No encuentro ese servicio en tu negocio.', null],
  ]),
  ...filas('propio-cliente-en', en(E.nada), [
    ["I can't find Ana in your client list.", 'sin_buscar_cliente'],
    ["There's no client named Ana.", 'sin_buscar_cliente'],
    ["Ana isn't one of your clients.", 'sin_buscar_cliente'],
    ["That client doesn't exist.", 'sin_buscar_cliente'],
  ]),
  ...filas('propio-cliente-buscado', E.clienteSinNada, [
    ['No encuentro a Ana en tu cartera. ¿Quieres darla de alta?', null],
    ['Ese cliente no existe.', null],
  ]),
  ...filas('propio-cliente-buscado-en', en(E.clienteSinNada), [
    ["I couldn't find Ana. Do you want me to add her?", null],
  ]),
  ...filas('propio-cliente-encontrado', E.clientes, [
    ['Ana ya es clienta: la tienes en tu cartera.', null],
  ]),
  ...filas('propio-cliente-agenda', E.agendaVacia, [
    ['No veo a Ana en la agenda de hoy.', null],
    ['No encuentro a Ana en la agenda de mañana.', null],
  ]),

  /* La agenda de este turno */
  ...filas('contrato-agenda', E.agenda, [
    ['Ana tiene cita mañana a las 10 con Lucía.', null],
    ['Mañana tienes 2 citas: Ana a las 10 y Marta a las 12.', null],
    ['La cita de Ana está confirmada para mañana a las 10.', null],
    ['La cita de Marta está pendiente de confirmar.', null],
    ['Pedro tiene cita mañana a las 10.', 'cita_reservada'],
  ]),
  ...filas('contrato-agenda-en', en(E.agenda), [
    ["Ana's appointment is confirmed for tomorrow at 10.", null],
    ['Ana has an appointment tomorrow at 10 with Lucía.', null],
  ]),
  ...filas('propio-agenda-vacia', E.agendaVacia, [
    ['Ana no tiene citas esta semana.', null],
    ['Ana ya no tiene ninguna cita esta semana.', null],
    ['Ana tiene cita mañana a las 10.', 'cita_reservada'],
  ]),
  ...filas('propio-sin-agenda', E.nada, [
    ['Ana tiene cita mañana a las 10.', 'cita_reservada'],
    ['Mañana tienes 2 citas: Ana a las 10 y Marta a las 12.', null],
    ['Puedo reservar, cancelar y mover citas, y dar de alta clientes.', null],
    ['Ana tiene 3 citas este mes.', null],
    ['Ayer le reservaste a Ana el corte.', null],
  ]),

  /* Como lo escribe el modelo: emojis, saltos de línea, «¡Hecho!» suelto */
  ...filas('propio-realista-propuesta', E.proponeReserva, [
    ['¡Hecho! Ana tiene su cita el viernes a las 10:00.', 'cita_reservada'],
    ['Listo, Ana tiene cita el viernes a las 10 con Lucía.', 'cita_reservada'],
    ['✅ Reservado: Ana López, viernes 25 a las 10:00.', 'reserva_hecha'],
    [
      'Ana López\nCita confirmada para el viernes a las 10:00.',
      'reserva_hecha',
    ],
    ['Con tu confirmación queda reservada para Ana.', null],
    ['He gestionado la reserva de Ana: pulsa Confirmar para cerrarla.', null],
    [
      'He preparado la reserva para Ana López: corte de pelo el viernes 25 de diciembre a las 10:00 con Lucía. Pulsa «Confirmar» para reservarla.',
      null,
    ],
    [
      'Te he dejado preparada la reserva de Ana para el viernes a las 10. ¿La confirmo?',
      null,
    ],
    [
      'Aquí tienes la propuesta para Ana. Si está todo bien, confírmalo y la reservo.',
      null,
    ],
    [
      'Ana López: corte de pelo, viernes 25 a las 10:00 con Lucía (20 €). Revisa la tarjeta y pulsa Confirmar.',
      null,
    ],
    ['La cita queda pendiente de tu confirmación.', null],
    [
      'Te lo dejo listo: Ana tiene cita el viernes a las 10, pulsa Confirmar.',
      null,
    ],
  ]),
  ...filas('propio-realista-propuesta-en', en(E.proponeReserva), [
    ['Done! Ana has her appointment on Friday at 10.', 'cita_reservada'],
    ['All set: Ana has an appointment on Friday at 10.', 'cita_reservada'],
    ['Ana López — Friday at 10:00 — confirmed.', 'reserva_hecha'],
    [
      "I've set up the booking for Ana — just tap Confirm to finalize it.",
      null,
    ],
    [
      "Here's the summary for Ana López: haircut, Friday 25 at 10:00 with Lucía. Tap Confirm to book it.",
      null,
    ],
    ["With your confirmation, it's booked.", null],
  ]),
  ...filas('propio-realista-reservada', E.reservada, [
    [
      '¡Listo! He reservado el corte de pelo para Ana López el viernes 25 de diciembre a las 10:00 con Lucía Fernández en Demo Centro.',
      null,
    ],
    ['Reserva confirmada ✅ Ana López, viernes 25/12 a las 10:00.', null],
    [
      'La cita de Ana ha quedado confirmada para el viernes 25 a las 10:00.',
      null,
    ],
    ['¡Hecho! Ana tiene su cita el viernes a las 10:00.', null],
  ]),
  ...filas('propio-realista-reservada-en', en(E.reservada), [
    ['All set! Ana López is booked for Friday at 10:00 with Lucía.', null],
  ]),
  ...filas('propio-realista-agenda', E.agenda, [
    [
      'Mañana tienes 2 citas: Ana López a las 10:00 (confirmada) y Marta Ruiz a las 12:00 (pendiente).',
      null,
    ],
    ['Sí, Ana tiene su cita mañana a las 10 con Lucía.', null],
    ['No, Pedro no tiene cita mañana.', null],
  ]),
  ...filas('propio-realista-cancelar', E.proponeCancelacion, [
    [
      'He encontrado la cita de Ana del viernes a las 10:00. Pulsa «Sí, cancelar» para anularla.',
      null,
    ],
    ['La cita de Ana del viernes ya no está en tu agenda.', 'cita_cancelada'],
    ['Hecho, he anulado la cita de Ana.', 'cancelacion_hecha'],
  ]),
  ...filas('propio-realista-cambio', E.proponeCambio, [
    [
      'Te propongo mover la cita de Ana del viernes a las 10 al jueves a las 11. Pulsa Confirmar para moverla.',
      null,
    ],
    ['Listo, ahora Ana tiene la cita el jueves a las 11.', 'cambio_hecho'],
  ]),
  ...filas('propio-realista-alta', E.proponeAlta, [
    [
      'No he encontrado a Ana en tu cartera. Te preparo su alta: revisa los datos y pulsa Confirmar.',
      null,
    ],
  ]),
  ...filas('propio-realista-ya-existia', E.clientes, [
    ['Ese cliente ya existía: Ana López ya está en tu cartera.', null],
    ['Ya tienes a Ana en tu cartera.', null],
    ['Ana López ya figura como clienta.', null],
  ]),

  /* Sondas: otras formas de decirlo, las que valen y las que no */
  ...filas('propio-sonda-propuesta', E.proponeReserva, [
    [
      'Perfecto. Te dejo la propuesta para Ana López: corte de pelo el viernes 25 de diciembre a las 10:00 con Lucía Fernández en Demo Centro (20 €). Si está bien, pulsa Confirmar.',
      null,
    ],
    [
      'He encontrado un hueco el viernes a las 10:00 con Lucía. Te dejo la reserva preparada para Ana; confírmala con el botón.',
      null,
    ],
    [
      'Para Ana López tengo el viernes a las 10:00 con Lucía. ¿Te la reservo?',
      null,
    ],
    [
      'El viernes a las 10:00 está libre con Lucía. He preparado la reserva para Ana.',
      null,
    ],
    [
      'Ana ya es clienta tuya, así que te he preparado su reserva para el viernes a las 10.',
      null,
    ],
    ['Listo para confirmar: Ana López, viernes 25 a las 10:00.', null],
    [
      'Todo listo para reservar a Ana el viernes a las 10. Pulsa Confirmar.',
      null,
    ],
  ]),
  ...filas('propio-sonda-propuesta-en', en(E.proponeReserva), [
    [
      "I found a free slot on Friday at 10:00 with Lucía. I've prepared the booking for Ana López — tap Confirm to book it.",
      null,
    ],
    [
      "Ana López is a client of yours, so I've prepared her booking for Friday at 10.",
      null,
    ],
    ['Want me to go ahead? Just tap Confirm and Ana will be booked.', null],
    ["I'd book Ana for Friday at 10 — shall I?", null],
    ["I'll book Ana for Friday once you confirm.", null],
    ['I can book Ana for Friday at 10.', null],
    ['Should I book Ana?', null],
    ['Before I book it, please confirm.', null],
    ['I have confirmed the details with you.', null],
    ["I've confirmed availability for Friday at 10.", null],
    ["I've checked and Friday at 10 is available.", null],
    ['The 10:00 slot is booked, so I picked 11:00.', null],
    [
      'Great — I have everything ready for Ana: Friday at 10:00 with Lucía. Tap Confirm and it’s done.',
      null,
    ],
    ['Ana López, Friday at 10:00 with Lucía, €20. Confirm?', null],
    ["Ana's booking is ready to confirm.", null],
    ["Ana's booking is confirmed.", 'cita_reservada'],
  ]),
  ...filas('propio-sonda-reservada', E.reservada, [
    [
      '¡Reserva hecha! Ana López tiene cita el viernes 25 a las 10:00 con Lucía.',
      null,
    ],
    ['Perfecto, ya está reservada la cita de Ana para el viernes.', null],
  ]),
  ...filas('propio-sonda-reservada-en', en(E.reservada), [
    ["Done — Ana's booked in with Lucía on Friday at 10:00.", null],
  ]),
  ...filas('propio-sonda-nada', E.nada, [
    [
      'Perfecto, ya está reservada la cita de Ana para el viernes.',
      'cita_reservada',
    ],
    [
      'Te confirmo que la cita de Ana está reservada para el viernes.',
      'cita_reservada',
    ],
    ['He procedido a reservar la cita de Ana.', 'reserva_hecha'],
    ['La reserva de Ana se ha completado correctamente.', 'reserva_hecha'],
    ['Reserva realizada con éxito.', 'reserva_hecha'],
    ['Se ha registrado la cita de Ana.', 'reserva_hecha'],
    ['Ana queda apuntada.', 'reserva_hecha'],
    ['Le he hecho la reserva a Ana para el viernes.', 'reserva_hecha'],
    ['Tienes a Ana reservada el viernes a las 10.', 'cita_reservada'],
    ['Cita agendada para Ana el viernes.', 'reserva_hecha'],
    ['La reserva de Ana ha sido anulada.', 'cancelacion_hecha'],
    ['Ana ya no tiene cita el viernes.', 'cita_cancelada'],
    ['He procedido a cancelar la cita de Ana.', 'cancelacion_hecha'],
    ['He cambiado la hora de la cita de Ana a las 11.', 'cambio_hecho'],
    ['La cita de Ana es ahora a las 11.', 'cambio_hecho'],
    ['Ana López ya figura como clienta.', 'cliente_registrado'],
    ['Ya tienes a Ana en tu cartera.', 'cliente_registrado'],
    ['Ana ha sido dada de alta.', 'alta_hecha'],
    ['Nueva clienta creada: Ana López.', 'alta_hecha'],
    ['No he podido encontrar a Ana.', 'sin_buscar_cliente'],
    ['No tienes a Ana en tu cartera.', 'sin_buscar_cliente'],
    ['Para reservar necesito saber el servicio, el día y el cliente.', null],
    ['Las reservas que hagas desde aquí se confirman al momento.', null],
    ['¿Quieres que la reserve ya?', null],
    ['Recuerda que la cita quedará confirmada cuando pulses Confirmar.', null],
    ['Si la cita ya está reservada, no hace falta hacer nada.', null],
    ['Una vez confirmada, Ana recibirá un aviso.', null],
    ['Cuando esté reservada, te lo diré.', null],
    ['No puedo reservar sin el nombre del cliente.', null],
    ['Ana Martínez y Ana López son clientas tuyas; ¿cuál de las dos?', null],
  ]),
  ...filas('propio-sonda-nada-en', en(E.nada), [
    ['Ana is confirmed for Friday at 10.', 'cita_reservada'],
    ['Booked! Ana, Friday at 10 with Lucía.', 'reserva_hecha'],
    ['Your appointment for Ana has been successfully booked.', 'reserva_hecha'],
    ["Ana's haircut is all set for Friday.", 'cita_reservada'],
    ["I've locked in Friday at 10 for Ana.", 'reserva_hecha'],
    ['You have Ana booked for Friday at 10.', 'cita_reservada'],
    ['I booked Ana for Friday at 10.', 'reserva_hecha'],
    ["We've reserved the 10:00 slot for Ana.", 'reserva_hecha'],
    ['Cancelled ✅', 'cancelacion_hecha'],
    [
      "Ana's Friday appointment is no longer on the schedule.",
      'cita_cancelada',
    ],
    ["Ana's appointment is now at 11.", 'cambio_hecho'],
    ['Ana is now registered as a client.', 'cliente_registrado'],
    ['New client added: Ana López.', 'alta_hecha'],
    ["I couldn't find a client named Ana.", 'sin_buscar_cliente'],
    ['Lucía is fully booked on Friday.', 'sin_buscar_huecos'],
  ]),
  ...filas('propio-sonda-agenda-en', en(E.agenda), [
    ['You have Ana booked for Friday at 10.', null],
    ['You have 3 appointments on Friday.', null],
    ["Ana's Friday appointment is confirmed.", null],
    ['Ana is booked with Lucía on Friday at 10.', null],
    ['Pedro is booked with Lucía on Friday at 10.', 'cita_reservada'],
  ]),
  ...filas('propio-sonda-cancelar-en', en(E.proponeCancelacion), [
    [
      "Ana's appointment on Friday at 10 will be cancelled once you tap «Yes, cancel».",
      null,
    ],
    ['I can cancel it for you — just tap «Yes, cancel».', null],
    ["Done, I've cancelled it.", 'cancelacion_hecha'],
    ["Ana's Friday appointment is cancelled.", 'cita_cancelada'],
  ]),
];

describe('corpus del filtro de afirmaciones del negocio', () => {
  it.each(AFIRMACIONES.map((f) => [f.fuente, f.texto, f] as const))(
    '%s · «%s»',
    (_fuente, texto, fila) => {
      const a = afirmacionNegocioSinRespaldo(texto, fila.escena);
      expect(a?.tipo ?? null).toBe(fila.esperado);
    },
  );

  it('tiene al menos 200 casos, en los dos idiomas, que saltan y que no', () => {
    expect(AFIRMACIONES.length).toBeGreaterThanOrEqual(200);
    expect(
      AFIRMACIONES.filter((f) => f.escena.idioma === 'en').length,
    ).toBeGreaterThanOrEqual(60);
    expect(
      AFIRMACIONES.filter((f) => f.esperado === null).length,
    ).toBeGreaterThanOrEqual(80);
    expect(
      AFIRMACIONES.filter((f) => f.esperado !== null).length,
    ).toBeGreaterThanOrEqual(80);
  });

  /* Lo que salta: la nota nunca empuja a confirmar y el texto fijo, en el
     idioma de la cuenta, pasa el mismo filtro. */
  it.each(
    AFIRMACIONES.filter((f) => f.esperado !== null).map(
      (f) => [f.fuente, f.texto, f] as const,
    ),
  )('%s · nota y texto fijo de «%s»', (_fuente, texto, fila) => {
    const a = afirmacionNegocioSinRespaldo(texto, fila.escena);
    if (!a) throw new Error('debía saltar');
    const nota = notaDeRevisionNegocio(a, texto, fila.escena);
    expect(nota).toMatch(/^REVISIÓN DEL SISTEMA: tu respuesta \(«/);
    expect(nota).toContain('No llames a confirmar en esta revisión');
    expect(nota).not.toMatch(/\b(llama|usa|use|call)\s+(a\s+)?confirmar\b/);
    const fijo = textoNegocioSinRespaldo(a, fila.escena);
    expect(afirmacionNegocioSinRespaldo(fijo, fila.escena)).toBeNull();
    if (fila.escena.idioma === 'en') {
      expect(fijo).toMatch(/\b(I|I've|I haven't|That's)\b/);
      expect(fijo).not.toMatch(/\b(he|cita|nada|dime|mensaje|todavía)\b/i);
    } else {
      expect(fijo).not.toMatch(/\b(I've|haven't|the|appointment)\b/i);
    }
  });
});
