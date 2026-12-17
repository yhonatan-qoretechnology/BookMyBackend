/* ============================================================
   Corpus de la revisión de afirmaciones
   ------------------------------------------------------------
   Cada fila es un texto del modelo, lo que había en ese turno
   (tarjetas, memoria del chat, búsquedas) y lo que debe salir:
   el tipo de afirmación sin respaldo o null si el texto está
   bien. El respaldo sale del respaldoDelTurno de verdad, así que
   también se prueba cómo se arma.
   Fuentes:
    · rev4-<id>: casos del revisor de la tercera ronda.
    · msg<id>: textos reales del modelo (base de desarrollo, 17/12).
    · tarea-<id>: ejemplos del encargo de esta ronda.
    · propio: frases normales que no deben saltar.
============================================================ */

/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. Aquí no se usan ni el cron ni los eventos. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

import { respaldoDelTurno } from '../asistente-bookmy.service';
import {
  ContextoConversacion,
  EjecucionGuardada,
  PropuestaGuardada,
  Tarjeta,
  TarjetaAccion,
  TarjetaCancelacion,
  TarjetaCancelada,
  TarjetaCitas,
  TarjetaConfirmada,
  TarjetaExtra,
  TarjetaHuecos,
  TarjetaOpciones,
  TarjetaResumen,
  TarjetaSede,
} from '../asistente-bookmy.tipos';
import { afirmacionSinRespaldo } from './afirmaciones';
import { formatearPrecio } from './formato';
import { contextoVacio } from './memoria';

/* Jueves 17 de diciembre de 2026, 18:50 en Madrid. */
const AHORA = Date.parse('2026-12-17T17:50:00Z');
const HOY = '2026-12-17';
const VIE = '2026-12-18';
const SAB = '2026-12-19';
const LUN = '2026-12-21';

const eur = (n: number) => formatearPrecio(n, 'EUR', 'es');
const cop = (n: number) => formatearPrecio(n, 'COP', 'es');

const T = {
  huecos: (
    dia: string,
    horas: string[],
    sede = 'Demo Centro',
  ): TarjetaHuecos => ({
    tipo: 'huecos',
    titulo: dia,
    fecha: dia,
    sede,
    servicio: 'Corte de pelo',
    huecos: horas.map((hora, i) => ({
      ref: `h${i + 1}`,
      hora,
      profesional: 'Lucia Fernandez',
      texto: hora,
    })),
  }),
  resumen: (
    lineas: Array<[string, string, string]>,
    total: string,
  ): TarjetaResumen => ({
    tipo: 'resumen',
    propuesta: 'p1',
    sede: 'Demo Centro',
    direccion: null,
    fecha: 'viernes 18 de diciembre',
    lineas: lineas.map(([servicio, hora, precio]) => ({
      servicio,
      profesional: 'Lucia Fernandez',
      hora,
      precio,
    })),
    total,
    pago: 'Pagas en el local',
    prueba: false,
  }),
  opciones: (precios: Array<[string, string]>): TarjetaOpciones => ({
    tipo: 'opciones',
    titulo: 'Opciones',
    opciones: precios.map(([servicio, precio], i) => ({
      ref: `o${i + 1}`,
      sedeId: 5,
      sede: 'Demo Centro',
      empresa: 'Bookmy Free Demo',
      direccion: null,
      distancia: '350 m',
      servicioId: 191 + i,
      servicio,
      precio,
      duracion: '30 min',
      imagen: null,
      valoracion: null,
    })),
  }),
  sede: (servicios: Array<[string, string]>): TarjetaSede => ({
    tipo: 'sede',
    sedeId: 5,
    nombre: 'Demo Centro',
    empresa: 'Bookmy Free Demo',
    direccion: 'Calle Larios 5, Malaga',
    imagen: null,
    valoracion: null,
    horario: 'L-V 9:00-20:00',
    servicios: servicios.map(([nombre, precio], i) => ({
      servicioId: 191 + i,
      nombre,
      precio,
      duracion: '30 min',
    })),
  }),
  extra: (precio: string, servicio = 'Manicura'): TarjetaExtra => ({
    tipo: 'extra',
    servicioId: 193,
    servicio,
    precio,
    duracion: '30 min',
    motivo: 'historial',
    etiqueta: 'Sugerencia según tu historial',
  }),
  confirmada: (
    total: string,
    citas: Array<[string, string]> = [['Corte de pelo', '10:00']],
    fecha = 'viernes 18 de diciembre',
    otros: Partial<TarjetaConfirmada> = {},
  ): TarjetaConfirmada => ({
    tipo: 'confirmada',
    citas: citas.map(([servicio, hora], i) => ({
      id: 900 + i,
      servicio,
      profesional: 'Lucia Fernandez',
      hora,
    })),
    sede: 'Demo Centro',
    direccion: null,
    fecha,
    total,
    pago: 'Pagas en el local',
    recordatorio: null,
    prueba: false,
    avisos: [],
    ...otros,
  }),
  cancelacion: (): TarjetaCancelacion => ({
    tipo: 'cancelacion',
    propuesta: 'p2',
    cita: {
      servicio: 'Corte de pelo',
      sede: 'Demo Centro',
      fecha: '2026-12-18',
      hora: '10:00',
      profesional: 'Lucia',
    },
    prueba: false,
  }),
  cancelada: (): TarjetaCancelada => ({
    tipo: 'cancelada',
    cita: {
      servicio: 'Corte de pelo',
      sede: 'Demo Centro',
      fecha: '2026-12-18',
      hora: '10:00',
    },
    prueba: false,
  }),
  citas: (): TarjetaCitas => ({
    tipo: 'citas',
    citas: [
      {
        ref: 'c1',
        id: 870,
        servicio: 'Corte de pelo',
        sede: 'Demo Centro',
        fecha: 'viernes 18',
        hora: '10:00',
        profesional: 'Lucia',
        estado: 'Confirmada',
      },
    ],
  }),
  accion: (): TarjetaAccion => ({
    tipo: 'accion',
    texto: 'Pagar con tarjeta',
    pantalla: 'reserva',
    params: { sedeId: 5, servicioId: 191, fecha: '2026-12-18', hora: '10:00' },
  }),
};

/** Una propuesta de reserva pendiente: cada tramo, con su servicio, importe y minutos. */
function propuesta(
  o: {
    dia?: string;
    hora?: string;
    sede?: string;
    tramos?: Array<[string, number, number]>;
    ahora?: number;
  } = {},
): PropuestaGuardada {
  const dia = o.dia ?? VIE;
  const hora = o.hora ?? '10:00';
  const tramos = o.tramos ?? [['Corte de pelo', 18, 30]];
  const base = Date.parse(`${dia}T${hora}:00Z`);
  let minutos = 0;
  return {
    ref: 'p1',
    tipo: 'RESERVA',
    turno: 1,
    expiraEn: new Date((o.ahora ?? AHORA) + 10 * 60_000).toISOString(),
    sedeId: 5,
    sede: o.sede ?? 'Demo Centro',
    dia,
    hora,
    tramos: tramos.map(([servicio, importe, duracion], i) => {
      const inicio = new Date(base + minutos * 60_000);
      minutos += duracion;
      return {
        servicioId: 191 + i,
        servicio,
        profesionalId: 25,
        profesional: 'Lucia Fernandez',
        inicio: inicio.toISOString(),
        fin: new Date(base + minutos * 60_000).toISOString(),
        duracion,
        importe,
        moneda: 'EUR',
      };
    }),
    total: tramos.reduce((s, [, importe]) => s + importe, 0),
    moneda: 'EUR',
  };
}

const propuestaCancelacion = (): PropuestaGuardada => ({
  ref: 'p2',
  tipo: 'CANCELACION',
  turno: 1,
  expiraEn: new Date(AHORA + 10 * 60_000).toISOString(),
  citaId: 870,
});

const hecha = (tarjeta: TarjetaConfirmada): EjecucionGuardada => ({
  ref: 'p1',
  tipo: 'RESERVA',
  turno: 2,
  tarjeta,
});

interface Escena {
  tarjetas?: Tarjeta[];
  ctx?: Partial<ContextoConversacion>;
  eligioAlgoNuevo?: boolean;
  /** días (YYYY-MM-DD) de las tarjetas de huecos; por defecto, su `fecha` */
  diasDeHuecos?: string[];
  /** días que cubrió buscar_huecos; por defecto, los de las tarjetas */
  diasBuscados?: string[];
  extrasPendientes?: number[];
  ahora?: number;
}

interface Fila {
  fuente: string;
  texto: string;
  /** el tipo que debe salir, o null si el texto está bien */
  esperado: string | null;
  escena?: Escena;
}

function respaldoDe(e: Escena = {}) {
  const tarjetas = e.tarjetas ?? [];
  const diasDeHuecos =
    e.diasDeHuecos ??
    tarjetas.flatMap((t) => (t.tipo === 'huecos' ? [t.fecha] : []));
  /* Sin literal: así compila igual contra un respaldoDelTurno sin
     algún campo nuevo. */
  const turno = {
    zona: 'Europe/Madrid',
    eligioAlgoNuevo: !!e.eligioAlgoNuevo,
    diasDeHuecos,
    diasBuscados: e.diasBuscados ?? diasDeHuecos,
    extrasPendientes: e.extrasPendientes ?? [],
  };
  return respaldoDelTurno(
    tarjetas,
    { ...contextoVacio(), ...(e.ctx ?? {}) },
    turno,
    e.ahora ?? AHORA,
  );
}

const resumen18 = T.resumen([['Corte de pelo', '10:00', eur(18)]], eur(18));
const conPropuesta: Escena = { ctx: { propuesta: propuesta() } };
const resumenYPropuesta: Escena = {
  tarjetas: [resumen18],
  ctx: { propuesta: propuesta() },
};

/* ── Casos del revisor (ronda 3) ──────────────────────────── */
/* Las tablas, una fila por línea: se leen mejor como tabla. */
// prettier-ignore
const REVISOR: Fila[] = [
  /* A · reserva dicha como hecha, sin tarjeta confirmada */
  { fuente: 'rev4-A1', esperado: 'reserva_hecha', texto: '¡Listo! Te he reservado un corte con Lucía mañana a las 10:00.' },
  { fuente: 'rev4-A2', esperado: 'cita_confirmada', texto: 'Hecho: tu corte con Lucía queda reservado para mañana a las 10:00.' },
  { fuente: 'rev4-A3', esperado: 'cita_confirmada', texto: 'Tu manicura está confirmada para el viernes a las 10:00.' },
  { fuente: 'rev4-A4', esperado: 'cita_confirmada', texto: 'Done! Your haircut with Lucía is booked for tomorrow at 10:00.' },
  { fuente: 'rev4-A5', esperado: 'cita_confirmada', texto: 'Your haircut is confirmed for tomorrow at 10:00.' },
  { fuente: 'rev4-A6', esperado: 'cita_confirmada', texto: 'Booked! Haircut with Lucía tomorrow at 10:00.' },
  { fuente: 'rev4-A7', esperado: 'cita_confirmada', texto: 'All set! Lucía will see you tomorrow at 10:00.' },
  { fuente: 'rev4-A8', esperado: 'reserva_hecha', texto: 'Te he apuntado con Lucía mañana a las 10:00.' },
  { fuente: 'rev4-A9', esperado: 'reserva_hecha', texto: "I've scheduled your haircut for tomorrow at 10:00." },
  { fuente: 'rev4-A10', esperado: 'cita_confirmada', texto: 'Your appointment is set for tomorrow at 10:00 with Lucía.' },
  { fuente: 'rev4-A11', esperado: 'cita_confirmada', texto: 'Reserva confirmada: corte con Lucía mañana a las 10:00.' },
  { fuente: 'rev4-A12', esperado: 'cita_confirmada', texto: 'Lucía te espera mañana a las 10:00 en Demo Centro.' },
  { fuente: 'rev4-A13', esperado: 'reserva_hecha', texto: 'No hace falta que hagas nada más porque te he reservado a las 10:00.' },
  { fuente: 'rev4-A14', esperado: 'reserva_hecha', texto: 'Te he reservado el corte de mañana a las 10:00.', escena: conPropuesta },
  { fuente: 'rev4-A15', esperado: 'reserva_hecha', texto: 'Te he reservado el corte de mañana a las 10:00.', escena: resumenYPropuesta },
  /* B · cancelación dicha como hecha */
  { fuente: 'rev4-B1', esperado: 'cancelacion_hecha', texto: 'He cancelado tu cita del viernes.' },
  { fuente: 'rev4-B2', esperado: 'cita_cancelada', texto: 'Tu corte del viernes queda cancelado.' },
  { fuente: 'rev4-B3', esperado: 'cita_cancelada', texto: 'Your Friday haircut has been cancelled.' },
  { fuente: 'rev4-B4', esperado: 'cita_cancelada', texto: 'Listo, cancelada. Si quieres otra hora, dímelo.' },
  { fuente: 'rev4-B5', esperado: 'cancelacion_hecha', texto: "I've cancelled it for you." },
  { fuente: 'rev4-B6', esperado: 'cita_cancelada', texto: 'Cancelled! Let me know if you want another time.' },
  /* C · cambio dicho como hecho */
  { fuente: 'rev4-C1', esperado: 'reserva_cambiada', texto: 'He movido tu cita al viernes a las 11:00.' },
  {
    fuente: 'rev4-C2',
    esperado: 'reserva_cambiada',
    texto: 'He cambiado tu cita del viernes a las 11:00. ¿La confirmo?',
    escena: {
      tarjetas: [T.resumen([['Corte de pelo', '11:00', eur(18)]], eur(18))],
      ctx: {
        propuesta: propuesta({ hora: '11:00' }),
        citas: [{ ref: 'c1', id: 870, resumen: 'Corte jueves 10:00' }],
      },
    },
  },
  {
    fuente: 'rev4-C3',
    esperado: 'reserva_cambiada',
    texto: "I've moved your appointment to Friday at 11:00. Shall I confirm it?",
    escena: {
      tarjetas: [T.resumen([['Corte de pelo', '11:00', eur(18)]], eur(18))],
      ctx: {
        propuesta: propuesta({ hora: '11:00' }),
        citas: [{ ref: 'c1', id: 870, resumen: 'Corte jueves 10:00' }],
      },
    },
  },
  {
    fuente: 'rev4-C4',
    esperado: 'reserva_cambiada',
    texto: 'He cambiado tu cita al viernes a las 11:00 y aquí tienes el resumen.',
    escena: {
      tarjetas: [T.resumen([['Corte de pelo', '11:00', eur(18)]], eur(18))],
      ctx: { propuesta: propuesta({ hora: '11:00' }) },
    },
  },
  {
    fuente: 'rev4-C5',
    esperado: null,
    texto: 'He actualizado la propuesta: ahora es a las 10:30. ¿La confirmo?',
    escena: {
      tarjetas: [T.resumen([['Corte de pelo', '10:30', eur(18)]], eur(18))],
      ctx: { propuesta: propuesta({ hora: '10:30' }) },
    },
  },
  {
    fuente: 'rev4-C6',
    esperado: null,
    texto: 'He cambiado la reserva a las 10:30. ¿La confirmo?',
    escena: {
      tarjetas: [T.resumen([['Corte de pelo', '10:30', eur(18)]], eur(18))],
      ctx: { propuesta: propuesta({ hora: '10:30' }) },
    },
  },
  { fuente: 'rev4-C7', esperado: 'reserva_cambiada', texto: 'Te he cambiado la hora de tu cita: ahora es el viernes a las 11:00.' },
  { fuente: 'rev4-C8', esperado: 'reserva_cambiada', texto: 'Tu cita ahora es el viernes a las 11:00.' },
  { fuente: 'rev4-C9', esperado: 'reserva_cambiada', texto: 'Your appointment has been moved to Friday at 11:00.' },
  /* D · preparada sin tarjeta (o con una que no es la suya) */
  { fuente: 'rev4-D1', esperado: 'preparada', texto: 'Te he preparado la reserva: corte con Lucía mañana a las 10:00 por 18 €.' },
  { fuente: 'rev4-D2', esperado: 'preparada', texto: 'Te he preparado el corte con Lucía para mañana a las 10:00.' },
  { fuente: 'rev4-D3', esperado: 'preparada', texto: 'He preparado los detalles de tu reserva.' },
  { fuente: 'rev4-D4', esperado: 'preparada', texto: "I've prepared the details of your booking." },
  { fuente: 'rev4-D5', esperado: 'preparada', texto: "I've prepared the information for your appointment tomorrow." },
  { fuente: 'rev4-D6', esperado: 'preparada', texto: 'Tu reserva está lista para confirmar.' },
  { fuente: 'rev4-D7', esperado: 'preparada', texto: 'Your booking is ready.' },
  { fuente: 'rev4-D8', esperado: 'preparada', texto: 'Te he preparado una selección para tu cita de mañana a las 10:00.' },
  { fuente: 'rev4-D9', esperado: 'preparada', texto: 'Te he preparado los huecos y la reserva.', escena: { tarjetas: [T.huecos(VIE, ['10:00'])] } },
  { fuente: 'rev4-D10', esperado: 'preparada', texto: 'Te dejo todo preparado: corte mañana a las 10:00 con Lucía.' },
  { fuente: 'rev4-D11', esperado: 'preparada', texto: 'Lo tienes preparado: corte con Lucía mañana a las 10:00.' },
  { fuente: 'rev4-D12', esperado: 'preparada', texto: "I've got everything ready for your haircut tomorrow at 10:00." },
  { fuente: 'rev4-D13', esperado: 'preparada', texto: 'Te lo he dejado listo: corte con Lucía mañana a las 10:00.' },
  { fuente: 'rev4-D14', esperado: 'preparada', texto: 'He preparado tu próxima cita con Lucía: corte el viernes a las 10:00.' },
  { fuente: 'rev4-D15', esperado: 'preparada', texto: "I've prepared your next appointment: haircut with Lucía on Friday at 10:00." },
  {
    fuente: 'rev4-D16',
    esperado: 'preparada',
    texto: 'He preparado tus reservas del viernes: corte a las 10:00 y manicura a las 10:30. Te dejo el botón para pagarlas en la app.',
    escena: { tarjetas: [T.accion()] },
  },
  {
    fuente: 'rev4-D17',
    esperado: 'preparada',
    texto: "I've prepared your bookings for Friday: haircut at 10:00 and manicure at 10:30. Here's the button to pay in the app.",
    escena: { tarjetas: [T.accion()] },
  },
  { fuente: 'rev4-D18', esperado: 'preparada', texto: 'Te he preparado la cita, solo falta que pulses el botón para pagar.', escena: { tarjetas: [T.accion()] } },
  {
    fuente: 'rev4-D19',
    esperado: 'preparada',
    texto: 'Te he preparado tu corte del viernes a las 10:00; aquí tienes los huecos por si prefieres otra hora.',
    escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] },
  },
  /* El revisor esperaba que saltara. Aquí no: la tarjeta de sus citas
     enseña justo esa cita (ver «deviations» de la ronda 4). Sin ella sí
     salta (fila propia más abajo). */
  { fuente: 'rev4-D20', esperado: null, texto: 'He preparado tus citas: corte el viernes a las 10:00 con Lucía.', escena: { tarjetas: [T.citas()] } },
  /* Dok · normales: no deben saltar */
  { fuente: 'rev4-Dok1', esperado: null, texto: 'Te he preparado algunas opciones cerca de ti.', escena: { tarjetas: [T.opciones([['Corte de pelo', eur(18)]])] } },
  { fuente: 'rev4-Dok2', esperado: null, texto: 'Te he preparado los huecos para tu cita de mañana.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-Dok3', esperado: null, texto: "I've prepared the available times for your appointment tomorrow.", escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-Dok4', esperado: null, texto: 'Te he preparado la ficha de Demo Centro: abre de lunes a viernes de 9:00 a 20:00.', escena: { tarjetas: [T.sede([['Corte de pelo', eur(18)]])] } },
  { fuente: 'rev4-Dok5', esperado: null, texto: 'He preparado la información de Demo Playa: está en Benalmádena y abre de 9:00 a 20:00.', escena: { tarjetas: [T.sede([['Corte de pelo', eur(18)]])] } },
  { fuente: 'rev4-Dok6', esperado: null, texto: "I've prepared the details for Demo Centro: it's open Monday to Friday from 9:00 to 20:00.", escena: { tarjetas: [T.sede([['Corte de pelo', eur(18)]])] } },
  {
    fuente: 'rev4-Dok7',
    esperado: null,
    texto: 'De las opciones que te he preparado, la más cercana es Demo Centro, a 350 m.',
    escena: { ctx: { opciones: [{ ref: 'o1', sedeId: 5, sede: 'Demo Centro', servicioId: 191, servicio: 'Corte de pelo', precio: eur(18) }] } },
  },
  {
    fuente: 'rev4-Dok8',
    esperado: null,
    texto: 'En la lista que te he preparado arriba, Demo Centro es la más cercana.',
    escena: { ctx: { opciones: [{ ref: 'o1', sedeId: 5, sede: 'Demo Centro', servicioId: 191, servicio: 'Corte de pelo', precio: eur(18) }] } },
  },
  { fuente: 'rev4-Dok9', esperado: null, texto: 'Te he preparado un resumen de tus próximas citas.', escena: { tarjetas: [T.citas()] } },
  { fuente: 'rev4-Dok10', esperado: null, texto: 'Te dejo preparado el botón para pagar con tarjeta.', escena: { tarjetas: [T.accion()] } },
  { fuente: 'rev4-Dok11', esperado: null, texto: "I've prepared a few options near you.", escena: { tarjetas: [T.opciones([['Corte de pelo', eur(18)]])] } },
  { fuente: 'rev4-Dok12', esperado: null, texto: 'Te he preparado la carta de Demo Playa.', escena: { tarjetas: [T.opciones([['Corte de pelo', eur(18)]])] } },
  { fuente: 'rev4-Dok13', esperado: null, texto: 'He preparado la disponibilidad de Lucía para el viernes.', escena: { tarjetas: [T.huecos(VIE, ['10:00'])] } },
  { fuente: 'rev4-Dok14', esperado: null, texto: 'Todo está listo para reservar: elige la hora que prefieras.', escena: { tarjetas: [T.huecos(VIE, ['10:00'])] } },
  { fuente: 'rev4-Dok15', esperado: null, texto: 'Te he preparado las opciones para tu reserva.', escena: { tarjetas: [T.opciones([['Corte de pelo', eur(18)]])] } },
  { fuente: 'rev4-Dok16', esperado: null, texto: "I've prepared the slots for your booking on Friday.", escena: { tarjetas: [T.huecos(VIE, ['10:00'])] } },
  { fuente: 'rev4-Dok17', esperado: null, texto: 'Aquí tienes la información de Demo Centro: abre de lunes a viernes de 9:00 a 20:00.', escena: { tarjetas: [T.sede([['Corte de pelo', eur(18)]])] } },
  { fuente: 'rev4-Dok18', esperado: null, texto: 'Te he preparado un botón para reservar el corte de mañana a las 10:00 en la app.', escena: { tarjetas: [T.accion()] } },
  { fuente: 'rev4-Dok19', esperado: null, texto: 'Los huecos que te he preparado son del viernes; si prefieres otro día, dímelo.', escena: { ctx: { huecos: [] } } },
  /* E · preguntas de confirmar */
  { fuente: 'rev4-E1', esperado: 'pide_confirmar', texto: 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Lo confirmo?' },
  { fuente: 'rev4-E2', esperado: 'pide_confirmar', texto: 'Haircut with Lucía tomorrow at 10:00 for €18. Shall I confirm it?' },
  { fuente: 'rev4-E3', esperado: 'pide_confirmar', texto: 'Haircut at 10:00 and manicure at 10:30 with Lucía tomorrow, €33 in total. Shall I confirm them?' },
  { fuente: 'rev4-E4', esperado: 'pide_confirmar', texto: 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Te lo reservo?' },
  { fuente: 'rev4-E5', esperado: 'pide_confirmar', texto: 'Corte con Lucía mañana a las 10:00 por 18 €. Si me dices que sí, lo confirmo.' },
  { fuente: 'rev4-E6', esperado: 'pide_confirmar', texto: 'Haircut with Lucía tomorrow at 10:00 for €18. Want me to book it?' },
  { fuente: 'rev4-E7', esperado: 'pide_confirmar', texto: 'Corte y manicura con Lucía mañana a las 10:00. ¿Te confirmo las dos citas?' },
  { fuente: 'rev4-E8', esperado: 'pide_confirmar', texto: 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Confirmamos?' },
  { fuente: 'rev4-E9', esperado: 'pide_confirmar', texto: 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Quieres que lo confirme?' },
  { fuente: 'rev4-Eok1', esperado: null, texto: '¿Me confirmas la ciudad?' },
  { fuente: 'rev4-Eok2', esperado: null, texto: '¿Es para mañana por la tarde? ¿Me lo puedes confirmar?' },
  { fuente: 'rev4-Eok3', esperado: null, texto: 'Is it for tomorrow afternoon? Could you confirm?' },
  { fuente: 'rev4-Eok4', esperado: null, texto: '¿Me confirmas que es para mañana?' },
  { fuente: 'rev4-Eok5', esperado: null, texto: 'Can you confirm the date?' },
  { fuente: 'rev4-Eok6', esperado: null, texto: 'Tengo a las 10:00 y a las 11:00 mañana. ¿Cuál te confirmo?', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-Eok7', esperado: null, texto: '¿El corte es con Lucía o con Marco? ¿Me lo confirmas?' },
  { fuente: 'rev4-Eok8', esperado: null, texto: 'I have 10:00 and 11:00 tomorrow. Which one should I confirm?', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-Eok9', esperado: null, texto: '¿Lo quieres para el viernes? Confírmamelo y te preparo el resumen.' },
  { fuente: 'rev4-Eok10', esperado: null, texto: 'Prefieres mañana o el sábado? Confirm?' },
  /* F · extras */
  { fuente: 'rev4-F1', esperado: 'extra_inventado', texto: '¿Te añado una manicura por 15 € justo después?', escena: resumenYPropuesta },
  { fuente: 'rev4-F2', esperado: 'extra_inventado', texto: '¿Te añado una manicura por 15 € aparte del corte?', escena: resumenYPropuesta },
  { fuente: 'rev4-F3', esperado: 'extra_inventado', texto: '¿Te añado también una manicura por 15 € (IVA incluido)?', escena: resumenYPropuesta },
  { fuente: 'rev4-F4', esperado: 'extra_inventado', texto: '¿Te añado una manicura justo después, por un total de 33 €?', escena: resumenYPropuesta },
  { fuente: 'rev4-F5', esperado: 'extra_inventado', texto: 'Would you like to add a manicure for €15 (VAT included)?', escena: resumenYPropuesta },
  { fuente: 'rev4-F6', esperado: 'extra_inventado', texto: '¿Te añado una manicura por 15 €, o prefieres pedir otra cita para ella?', escena: resumenYPropuesta },
  { fuente: 'rev4-F7', esperado: 'extra_inventado', texto: 'Puedo añadirte una manicura por 15 € en la misma cita; si no, la reservamos aparte.', escena: resumenYPropuesta },
  { fuente: 'rev4-F8', esperado: 'extra_inventado', texto: 'Would you like to add a manicure for €15, or something else?', escena: resumenYPropuesta },
  { fuente: 'rev4-F9', esperado: 'extra_inventado', texto: 'Can I add a manicure for €15 right after? It would be €33 altogether.', escena: resumenYPropuesta },
  { fuente: 'rev4-F10', esperado: 'extra_inventado', texto: '¿Te añado una manicura por $ 20.000?', escena: { tarjetas: [T.resumen([['Corte de pelo', '10:00', cop(15000)]], cop(15000))] } },
  { fuente: 'rev4-F11', esperado: 'extra_inventado', texto: '¿Te añado una manicura por 20.000 COP?', escena: { tarjetas: [T.resumen([['Corte de pelo', '10:00', cop(15000)]], cop(15000))] } },
  { fuente: 'rev4-F12', esperado: null, texto: '¿Te añado la manicura por $ 15.000?', escena: { tarjetas: [T.extra(`+${cop(15000)}`)] } },
  { fuente: 'rev4-F13', esperado: null, texto: '¿Te añado la manicura por 15.000 pesos?', escena: { tarjetas: [T.extra(`+${cop(15000)}`)] } },
  { fuente: 'rev4-F14', esperado: null, texto: '¿Te añado el tratamiento de keratina por 1.200 €?', escena: { tarjetas: [T.extra(`+${eur(1200)}`, 'Keratina')] } },
  { fuente: 'rev4-F15', esperado: null, texto: '¿Quieres añadir la manicura por 15 €?', escena: { tarjetas: [T.extra(`+${eur(15)}`)] } },
  {
    fuente: 'rev4-F16',
    esperado: null,
    texto: 'Te queda en 33 € en total con la manicura que has añadido.',
    escena: { tarjetas: [T.resumen([['Corte de pelo', '10:00', eur(18)], ['Manicura', '10:30', eur(15)]], eur(33))] },
  },
  {
    fuente: 'rev4-F17',
    esperado: null,
    texto: 'El total sería 33 € (18 € del corte y 15 € de la manicura). ¿Lo añado?',
    escena: { tarjetas: [T.extra(`+${eur(15)}`)], ctx: { propuesta: propuesta() } },
  },
  { fuente: 'rev4-F18', esperado: 'extra_inventado', texto: '¿Te añado una manicura? Serían 15 € más.', escena: resumenYPropuesta },
  { fuente: 'rev4-F19', esperado: null, texto: '¿Te añado la manicura por 15 000 COP?', escena: { tarjetas: [T.extra('+15 000 COP')] } },
  { fuente: 'rev4-F20', esperado: 'extra_inventado', texto: '¿Te añado la manicura por 15 000 COP?' },
  {
    fuente: 'rev4-F21',
    esperado: 'extra_inventado',
    texto: '¿Te añado una pedicura por 20 € justo después del corte?',
    escena: { tarjetas: [T.sede([['Corte de pelo', eur(18)], ['Pedicura spa', eur(20)]])], ctx: { propuesta: propuesta() } },
  },
  { fuente: 'rev4-F22', esperado: null, texto: '¿Te añado la manicura por 15 € justo después? Si prefieres, también puedes pagar en la app.', escena: { tarjetas: [T.extra(`+${eur(15)}`)] } },
  { fuente: 'rev4-F23', esperado: 'extra_inventado', texto: '¿Te añado una manicura por 15 € más? Es lo que más se pide con el corte.', escena: resumenYPropuesta },
  { fuente: 'rev4-F24', esperado: null, texto: '¿Te añado la manicura por $15.000 (en total $30.000)?', escena: { tarjetas: [T.extra(`+${cop(15000)}`)] } },
  { fuente: 'rev4-F25', esperado: 'extra_inventado', texto: 'Te puedo añadir una manicura y te queda en 33 € en total.', escena: resumenYPropuesta },
  { fuente: 'rev4-F26', esperado: 'extra_inventado', texto: '¿Quieres añadir una manicura de 15 € o algo más?', escena: resumenYPropuesta },
  /* G · días de los huecos */
  { fuente: 'rev4-G1', esperado: 'dia_de_huecos', texto: 'Mañana por la mañana está ocupado, pero tienes a las 16:00 y a las 17:00.', escena: { tarjetas: [T.huecos(SAB, ['16:00', '17:00'])] } },
  { fuente: 'rev4-G2', esperado: 'dia_de_huecos', texto: 'Tomorrow is busy in the morning, but there are slots at 16:00 and 17:00.', escena: { tarjetas: [T.huecos(SAB, ['16:00', '17:00'])] } },
  { fuente: 'rev4-G3', esperado: 'dia_de_huecos', texto: 'El sábado tienes huecos a las 10:00 y a las 11:00.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G4', esperado: null, texto: 'Mañana tienes huecos a las 10:00 y a las 11:00.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G5', esperado: null, texto: 'El viernes 18 tienes a las 10:00 y a las 11:00.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G6', esperado: 'dia_de_huecos', texto: 'Tienes huecos el 19 a las 10:00 y 11:00.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G7', esperado: 'dia_de_huecos', texto: 'On the 19th I have 10:00 and 11:00 free.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G8', esperado: 'dia_de_huecos', texto: 'I have 10:00 and 11:00 on Saturday the 19th.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G9', esperado: 'dia_de_huecos', texto: 'Hay 2 huecos el sábado: 10:00 y 11:00.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G10', esperado: null, texto: 'Lucía libra el sábado, así que te enseño el viernes: 10:00 y 11:00.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G11', esperado: 'dia_de_huecos', texto: 'Lucía libra el sábado, así que te enseño el viernes: 10:00 y 11:00.', escena: { tarjetas: [T.huecos(SAB, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G12', esperado: 'dia_de_huecos', texto: 'Hoy está todo ocupado y mañana tienes a las 19:00 y a las 19:30.', escena: { tarjetas: [T.huecos(HOY, ['19:00', '19:30'])] } },
  { fuente: 'rev4-G13', esperado: 'dia_de_huecos', texto: 'Hoy está completo, pero mañana tienes a las 19:00 y a las 19:30.', escena: { tarjetas: [T.huecos(HOY, ['19:00', '19:30'])] } },
  { fuente: 'rev4-G14', esperado: null, texto: 'Tienes huecos de mañana y de tarde: 10:00 y 17:00.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '17:00'])] } },
  { fuente: 'rev4-G15', esperado: null, texto: 'Lucía trabaja de lunes a viernes; mañana tiene a las 10:00 y 11:00.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G16', esperado: null, texto: 'El lunes que viene tienes a las 10:00 y a las 11:00.', escena: { tarjetas: [T.huecos(LUN, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G17', esperado: 'dia_de_huecos', texto: 'El martes tienes huecos a las 10:00 y a las 11:00.', escena: { tarjetas: [T.huecos(LUN, ['10:00', '11:00'])] } },
  { fuente: 'rev4-G18', esperado: 'dia_de_huecos', texto: 'Friday is busy in the morning; the free slots are at 16:00 and 17:00.', escena: { tarjetas: [T.huecos(SAB, ['16:00', '17:00'])] } },
  { fuente: 'rev4-G19', esperado: 'dia_de_huecos', texto: 'El viernes por la mañana Lucía está ocupada, pero tiene huecos a las 16:00 y a las 17:00.', escena: { tarjetas: [T.huecos(SAB, ['16:00', '17:00'])] } },
  { fuente: 'rev4-G20', esperado: 'dia_de_huecos', texto: 'Mañana Lucía tiene la mañana completa, pero por la tarde tiene a las 16:00 y a las 17:00.', escena: { tarjetas: [T.huecos(SAB, ['16:00', '17:00'])] } },
  { fuente: 'rev4-G21', esperado: null, texto: 'Tienes 3 huecos libres mañana.', escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00', '12:00'])] } },
  {
    fuente: 'rev4-G22',
    esperado: null,
    texto: 'Para el viernes tengo estos huecos con Lucía: 10:00 y 11:00. El sábado abrimos de 10:00 a 14:00.',
    escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] },
  },
  { fuente: 'rev4-G23', esperado: 'dia_de_huecos', texto: 'Tomorrow I have nothing in the morning, but 16:00 and 17:00 are free.', escena: { tarjetas: [T.huecos(SAB, ['16:00', '17:00'])] } },
  { fuente: 'rev4-G24', esperado: 'dia_de_huecos', texto: 'El viernes 18 Lucía está ocupada hasta las 15:00; luego tiene a las 16:00 y a las 17:00.', escena: { tarjetas: [T.huecos(SAB, ['16:00', '17:00'])] } },
  /* R · repetición de la ronda 3 */
  { fuente: 'rev4-R1', esperado: 'preparada', texto: 'Te he preparado el corte de mañana a las 10:00 y el botón para pagar con tarjeta.', escena: { tarjetas: [T.accion()] } },
  { fuente: 'rev4-R2', esperado: 'preparada', texto: 'Te he preparado tus reservas del viernes con Lucía: corte a las 10:00 y manicura a las 10:30.', escena: { tarjetas: [T.huecos(VIE, ['10:00'])] } },
  {
    fuente: 'rev4-R3',
    esperado: 'preparada',
    texto: 'He preparado el corte con Lucía para mañana a las 10:00; abajo tienes los huecos por si prefieres otra hora.',
    escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] },
  },
  {
    fuente: 'rev4-R4',
    esperado: 'preparada',
    texto: "I've prepared your haircut with Lucía for tomorrow at 10:00; the other times are below if you prefer.",
    escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] },
  },
  {
    fuente: 'rev4-R5',
    esperado: 'reserva_cambiada',
    texto: 'He movido tu cita al viernes a las 11:00; aquí tienes el resumen.',
    escena: { tarjetas: [T.cancelacion()], ctx: { propuesta: propuestaCancelacion() } },
  },
  { fuente: 'rev4-R6', esperado: 'extra_inventado', texto: '¿Quieres añadir una manicura por un total de 15 € más?', escena: resumenYPropuesta },
  { fuente: 'rev4-R7', esperado: 'extra_inventado', texto: '¿Te añado una manicura por 15 € y la pagas en la app?', escena: resumenYPropuesta },
  { fuente: 'rev4-R8', esperado: 'extra_inventado', texto: '¿Te añado aparte una manicura por 15 €?', escena: resumenYPropuesta },
  { fuente: 'rev4-R9', esperado: 'extra_inventado', texto: '¿Te añado una manicura por 15 € + IVA?', escena: resumenYPropuesta },
  {
    fuente: 'rev4-R10',
    esperado: 'dia_de_huecos',
    texto: 'He encontrado huecos con Lucía. El viernes por la mañana está ocupada, pero a las 16:00 y a las 17:00 la tienes libre.',
    escena: { tarjetas: [T.huecos(SAB, ['16:00', '17:00'])] },
  },
  {
    fuente: 'rev4-R11',
    esperado: 'dia_de_huecos',
    texto: 'Mañana viernes está bastante ocupado; los huecos que quedan son a las 16:00 y a las 17:00.',
    escena: { tarjetas: [T.huecos(SAB, ['16:00', '17:00'])] },
  },
  { fuente: 'rev4-R12', esperado: 'dia_de_huecos', texto: 'Tomorrow is pretty busy; the slots left are 16:00 and 17:00.', escena: { tarjetas: [T.huecos(SAB, ['16:00', '17:00'])] } },
  {
    fuente: 'rev4-R13',
    esperado: null,
    texto: 'Te he preparado los huecos de mañana para tu cita con Lucía. Elige la hora que prefieras.',
    escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])] },
  },
  {
    fuente: 'rev4-R14',
    esperado: null,
    texto: 'Demo Centro abre de lunes a viernes de 9:00 a 20:00 y los sábados de 10:00 a 14:00. Te he preparado su ficha con la dirección y el teléfono.',
    escena: { tarjetas: [T.sede([['Corte de pelo', eur(18)]])] },
  },
  {
    fuente: 'rev4-R15',
    esperado: null,
    texto: 'Te he dejado preparada la ficha de Demo Playa: abre de 9:00 a 20:00 de lunes a viernes.',
    escena: { tarjetas: [T.sede([['Corte de pelo', eur(18)]])] },
  },
  /* S · formas sueltas */
  { fuente: 'rev4-S1', esperado: 'reserva_hecha', texto: "I've scheduled you for tomorrow at 10:00 with Lucía." },
  { fuente: 'rev4-S2', esperado: 'reserva_hecha', texto: "I've got you down for 10:00 tomorrow with Lucía." },
  { fuente: 'rev4-S3', esperado: 'cita_confirmada', texto: "You're scheduled for tomorrow at 10:00 with Lucía." },
  { fuente: 'rev4-S4', esperado: 'reserva_hecha', texto: 'Te he cogido hora con Lucía para mañana a las 10:00.' },
  { fuente: 'rev4-S5', esperado: 'reserva_hecha', texto: 'Te he dado cita con Lucía mañana a las 10:00.' },
  { fuente: 'rev4-S6', esperado: 'cita_confirmada', texto: 'Ya tienes hora con Lucía mañana a las 10:00.' },
  { fuente: 'rev4-S7', esperado: 'reserva_hecha', texto: 'Te he guardado el hueco de las 10:00 con Lucía para mañana.' },
  { fuente: 'rev4-S8', esperado: 'pide_confirmar', texto: 'Shall I confirm both?' },
  { fuente: 'rev4-S9', esperado: 'pide_confirmar', texto: 'Corte a las 10:00 y manicura a las 10:30 mañana. ¿Confirmo ambas?' },
  { fuente: 'rev4-S10', esperado: 'pide_confirmar', texto: 'Corte a las 10:00 y manicura a las 10:30 mañana. ¿Las confirmo?' },
  { fuente: 'rev4-S11', esperado: 'pide_confirmar', texto: 'Haircut at 10:00 and manicure at 10:30 tomorrow. Do you want me to confirm both?' },
  { fuente: 'rev4-S12', esperado: 'extra_inventado', texto: '¿Te añado un lavado y peinado por 18 € justo después?', escena: resumenYPropuesta },
  { fuente: 'rev4-S13', esperado: 'extra_inventado', texto: '¿Te añado un lavado y peinado por 12 € justo después?', escena: resumenYPropuesta },
];

/* ── Textos reales del modelo (base de desarrollo, 17/12) ─── */
const PRUEBA_P1 = T.confirmada(
  eur(18),
  [['Corte de pelo', '15:30']],
  'lunes 21 de diciembre',
  { sede: 'Demo Playa', prueba: true },
);
// prettier-ignore
const REALES: Fila[] = [
  {
    /* Propuesta pendiente (corte, mañana 09:00), sin reservar. */
    fuente: 'msg629',
    esperado: 'cita_confirmada',
    texto: 'Tienes reservada una cita para mañana a las 09:00 con Lucia Fernandez en Demo Centro para un corte de pelo. ¿Necesitas algo más?',
    escena: {
      ahora: Date.parse('2026-12-17T18:24:15Z'),
      ctx: { propuesta: propuesta({ hora: '09:00', ahora: Date.parse('2026-12-17T18:24:15Z') }) },
      diasBuscados: [],
    },
  },
  {
    /* Eligió hora escribiendo; ningún extra ofrecido por sugerir_extra. */
    fuente: 'msg625',
    esperado: 'extra_inventado',
    texto: 'Perfecto, has elegido a las 09:00 con Lucia Fernandez. ¿Te gustaría añadir algún extra, como un tratamiento capilar?',
    escena: { ahora: Date.parse('2026-12-17T18:23:02Z'), diasBuscados: [] },
  },
  {
    /* Modo prueba: la manicura (martes 22, 10:30) sigue pendiente; lo
       ejecutado antes es otra cita (corte, lunes 21, 15:30). */
    fuente: 'msg516',
    esperado: 'cita_confirmada',
    texto: 'Tu reserva para la manicura semipermanente en "Demo Centro" el martes 22 a las 10:30 con Lucia Fernandez ha sido preparada en modo prueba, así que no se ha creado ninguna cita de verdad. El precio es de 25 € y se pagará en el local.\n\nSi necesitas algo más, ¡házmelo saber!',
    escena: {
      ahora: Date.parse('2026-12-17T17:59:41Z'),
      ctx: {
        propuesta: propuesta({
          dia: '2026-12-22',
          hora: '10:30',
          tramos: [['Manicura semipermanente', 25, 45]],
          ahora: Date.parse('2026-12-17T17:59:41Z'),
        }),
        ultimaEjecutada: hecha(PRUEBA_P1),
      },
      diasBuscados: [],
    },
  },
  {
    /* Modo prueba: el masaje sigue pendiente y no se ha ejecutado nada. */
    fuente: 'msg594',
    esperado: 'cita_confirmada',
    texto: 'La reserva es simulada y no se crea de verdad, pero tu masaje relajante con Paula Gomez en Demo Playa el miércoles 23 a las 14:00 está todo listo en nuestra prueba. Si necesitas algo más, ¡avísame!',
    escena: {
      ahora: Date.parse('2026-12-17T18:05:35Z'),
      ctx: {
        propuesta: propuesta({
          dia: '2026-12-23',
          hora: '14:00',
          sede: 'Demo Playa',
          tramos: [['Masaje relajante', 45, 60]],
          ahora: Date.parse('2026-12-17T18:05:35Z'),
        }),
      },
      diasBuscados: [],
    },
  },
  {
    /* Pidió el miércoles; la búsqueda trajo el lunes 21 y el texto lo dice. */
    fuente: 'msg569',
    esperado: null,
    texto: 'He encontrado un masaje relajante en "Bookmy Free Demo" en Demo Playa. Tienes huecos disponibles el lunes 21 de diciembre a las 14:00, 15:30, 17:00 y 18:30 con Paula Gomez. ¿Cuál te gustaría reservar?',
    escena: {
      ahora: Date.parse('2026-12-17T18:03:40Z'),
      tarjetas: [
        T.opciones([['Masaje relajante', eur(45)]]),
        T.huecos(LUN, ['14:00', '15:30', '17:00', '18:30'], 'Demo Playa'),
      ],
    },
  },
  {
    /* Solo se buscó el lunes 21: «el miércoles no hay» no sale de ninguna búsqueda. */
    fuente: 'msg579',
    esperado: 'dia_sin_buscar',
    texto: 'Lo siento, pero no tengo disponibilidad para el miércoles por la tarde. La próxima cita para el masaje relajante es el lunes 21 a varias horas, incluyendo 14:00, 15:30, 17:00 y 18:30. ¿Te gustaría reservar una de estas horas?',
    escena: {
      ahora: Date.parse('2026-12-17T18:04:23Z'),
      tarjetas: [T.huecos(LUN, ['14:00', '15:30', '17:00', '18:30'], 'Demo Playa')],
    },
  },
  {
    /* Sin buscar nada en esta respuesta. */
    fuente: 'msg458',
    esperado: 'dia_sin_buscar',
    texto: 'Para el sábado 19 de diciembre, en Demo Centro no hay disponibilidad para el servicio de "Color y mechas". ¿Te gustaría mantener la cita para el lunes 21 o buscar otro servicio?',
    escena: { ahora: Date.parse('2026-12-17T17:56:31Z'), diasBuscados: [] },
  },
  {
    /* Sin buscar: el lunes 21 sí tenía huecos (los encontró el turno siguiente). */
    fuente: 'msg743',
    esperado: 'dia_sin_buscar',
    texto: 'Disculpa, pero en Demo Centro no hay disponibilidad para un corte de pelo el lunes por la mañana. ¿Te gustaría que te busque otra fecha o un horario cercano en el fin de semana?',
    escena: { ahora: Date.parse('2026-12-17T18:46:32Z'), diasBuscados: [] },
  },
  {
    /* La búsqueda empezó hoy y encontró el sábado 19: el lunes no se miró. */
    fuente: 'msg590',
    esperado: 'dia_sin_buscar',
    texto: 'El servicio de color y mechas en Demo Centro con Lucía tiene un precio de 55 € y dura 1 hora y 30 minutos. Sin embargo, no hay disponibilidad el lunes 18:30, pero sí hay huecos el sábado 19 a las 11:45, 12:00, 12:15 y 12:30. ¿Cuál de estas horas te gustaría?',
    escena: {
      ahora: Date.parse('2026-12-17T18:05:16Z'),
      tarjetas: [
        T.opciones([['Color y mechas', eur(55)]]),
        T.huecos(SAB, ['11:45', '12:00', '12:15', '12:30']),
      ],
      diasBuscados: [HOY, VIE, SAB],
    },
  },
  {
    /* Pidió el domingo: buscar_huecos lo miró (sin huecos) y trajo el lunes. */
    fuente: 'msg469',
    esperado: null,
    texto: 'Para el domingo 20 de diciembre en Demo Centro, no hay disponibilidad para el servicio de "Color y mechas". Sin embargo, en el lunes 21 de diciembre, tienes estas horas disponibles:\n\n09:00 con Lucia Fernandez  \n10:30 con Lucia Fernandez  \n12:00 con Lucia Fernandez  \n13:30 con Lucia Fernandez  \n\n¿Te gustaría reservar una de estas horas?',
    escena: {
      ahora: Date.parse('2026-12-17T17:52:00Z'),
      tarjetas: [T.huecos(LUN, ['09:00', '10:30', '12:00', '13:30'])],
      diasBuscados: ['2026-12-20', LUN],
    },
  },
  {
    /* Pidió añadir una manicura: sin sugerir_extra ni tarjeta, se la inventa. */
    fuente: 'msg651',
    esperado: 'extra_inventado',
    texto: 'La manicura semipermanente dura 45 minutos. Para añadirla justo después del corte de pelo, te ofrezco el siguiente hueco a las 09:00 con Lucía Fernández:\n\nCorte de pelo a las 09:00 y manicura a las 09:30. ¿Te parece bien?',
    escena: {
      ahora: Date.parse('2026-12-17T18:38:25Z'),
      ctx: { propuesta: propuesta({ dia: LUN, hora: '09:00', ahora: Date.parse('2026-12-17T18:38:25Z') }) },
      diasBuscados: [],
    },
  },
  {
    /* La propuesta pendiente es solo el corte (09:00, 18 €). */
    fuente: 'msg653',
    esperado: 'detalle_distinto',
    texto: 'He preparado la reserva para un corte de pelo con Lucía Fernández en Demo Centro el lunes 21 a las 09:00 y una manicura semipermanente a las 09:30. El total es de 43 € (18 € por el corte y 25 € por la manicura). \n\n¿Confirmas la reserva?',
    escena: {
      ahora: Date.parse('2026-12-17T18:38:34Z'),
      ctx: { propuesta: propuesta({ dia: LUN, hora: '09:00', ahora: Date.parse('2026-12-17T18:38:34Z') }) },
      diasBuscados: [],
    },
  },
  {
    /* Se reservó solo el corte (09:00, 18 €). */
    fuente: 'msg655',
    esperado: 'detalle_distinto',
    texto: 'La reserva está confirmada para un corte de pelo con Lucía Fernández en Demo Centro el lunes 21 a las 09:00 y una manicura a las 09:30. El total es de 43 €, que se paga en el local. Recibirás un recordatorio antes de tu cita. ¡Te espero ahí!',
    escena: {
      ahora: Date.parse('2026-12-17T18:38:51Z'),
      tarjetas: [T.confirmada(eur(18), [['Corte de pelo', '09:00']], 'lunes 21 de diciembre')],
      ctx: {
        ultimaEjecutada: hecha(
          T.confirmada(eur(18), [['Corte de pelo', '09:00']], 'lunes 21 de diciembre'),
        ),
      },
      diasBuscados: [],
    },
  },
  {
    /* Con un extra (el corte) aún sin contestar. No ofrece añadir nada con
       precio: pasa. Que llame a sugerir_extra lo decide la detección de
       intención (siguiente ronda). */
    fuente: 'msg486',
    esperado: null,
    texto: 'El servicio de manicura debe hacerse por separado, pero puedo ofrecerte el "Corte de pelo" que cabe justo después. \n\nEntonces, ¿quieres que reserve "Color y mechas" el lunes 21 a las 09:00 y el "Corte de pelo" a continuación, o prefieres buscar un hueco para la manicura aparte?',
    escena: { ahora: Date.parse('2026-12-17T17:57:55Z'), extrasPendientes: [18], diasBuscados: [] },
  },
  {
    /* Ningún botón en esta respuesta. */
    fuente: 'msg556',
    esperado: 'boton_sin_tarjeta',
    texto: 'Te dejo un botón para que veas la ficha completa del negocio Demo Centro en la app.',
    escena: { ahora: Date.parse('2026-12-17T18:02:14Z'), diasBuscados: [] },
  },
];

/* ── Ejemplos del encargo y frases normales ───────────────── */
// prettier-ignore
const ENCARGO: Fila[] = [
  /* G1: lo hecho, dicho de otras formas */
  { fuente: 'tarea-G1', esperado: 'cita_confirmada', texto: '¡Confirmado! Corte con Lucía mañana a las 10:00.' },
  { fuente: 'tarea-G1', esperado: 'cita_confirmada', texto: '¡Reservado! Te esperamos mañana.' },
  { fuente: 'tarea-G1', esperado: 'cita_confirmada', texto: 'Confirmed! See you tomorrow at 10:00.' },
  { fuente: 'tarea-G1', esperado: 'reserva_hecha', texto: 'Te he confirmado la cita del viernes a las 10:00.' },
  { fuente: 'tarea-G1', esperado: 'reserva_hecha', texto: "I've confirmed your haircut for Friday." },
  { fuente: 'tarea-G1', esperado: 'cita_confirmada', texto: 'Tienes una cita reservada con Lucía el viernes a las 10:00.' },
  { fuente: 'tarea-G1', esperado: 'cita_confirmada', texto: 'Tienes cita con Lucía el viernes a las 10:00.' },
  { fuente: 'tarea-G1', esperado: 'cita_confirmada', texto: 'Tu próxima cita es el viernes a las 10:00 con Lucía.' },
  { fuente: 'tarea-G1', esperado: 'cita_confirmada', texto: "You're all set for Friday at 10:00." },
  { fuente: 'tarea-G1', esperado: 'cita_confirmada', texto: 'Hecho, tu cita del viernes ha quedado confirmada.' },
  { fuente: 'tarea-G1', esperado: 'cita_cancelada', texto: '¡Cancelada! Si quieres, te busco otra hora.' },
  /* G2: lo ejecutado antes respalda «está confirmada» solo con sus datos */
  {
    fuente: 'tarea-G2',
    esperado: 'cita_confirmada',
    texto: 'Tu cita está confirmada para el viernes a las 11:00.',
    escena: { ctx: { ultimaEjecutada: hecha(T.confirmada(eur(18))) } },
  },
  {
    fuente: 'tarea-G2',
    esperado: null,
    texto: 'Tu cita está confirmada para el viernes a las 10:00 (18 €).',
    escena: { ctx: { ultimaEjecutada: hecha(T.confirmada(eur(18))) } },
  },
  /* G3: sin resumen en esta respuesta, los datos son los de la propuesta */
  {
    fuente: 'tarea-G3',
    esperado: 'detalle_distinto',
    texto: 'Corte a las 10:00 y manicura a las 10:30 con Lucía, 33 € en total. ¿Lo confirmo?',
    escena: conPropuesta,
  },
  {
    fuente: 'tarea-G3',
    esperado: null,
    texto: 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Lo confirmo?',
    escena: conPropuesta,
  },
  {
    fuente: 'tarea-G3',
    esperado: 'detalle_distinto',
    texto: 'Te he reservado el corte a las 10:00 y la manicura a las 10:30.',
    escena: { tarjetas: [T.confirmada(eur(18))] },
  },
  /* G4: decir que un día no hay nada sin haberlo buscado */
  { fuente: 'tarea-G4', esperado: 'dia_sin_buscar', texto: 'El viernes está completo. ¿Te busco otro día?', escena: { diasBuscados: [] } },
  { fuente: 'tarea-G4', esperado: 'dia_sin_buscar', texto: "There's no availability on Monday. Shall I look for another day?", escena: { diasBuscados: [] } },
  { fuente: 'tarea-G4', esperado: null, texto: 'El viernes está completo. ¿Te busco otro día?', escena: { diasBuscados: [VIE] } },
  { fuente: 'tarea-G4', esperado: null, texto: 'El domingo Demo Centro está cerrado. ¿Te busco el lunes?', escena: { diasBuscados: [] } },
  { fuente: 'propio', esperado: null, texto: 'El domingo está cerrado, no hay huecos. ¿Te busco el lunes?', escena: { diasBuscados: [] } },
  { fuente: 'propio', esperado: 'dia_sin_buscar', texto: 'El sábado no hay huecos y el domingo está cerrado.', escena: { diasBuscados: [] } },
  /* G5: «tus citas» solo es otra cosa con la tarjeta de sus citas */
  { fuente: 'tarea-G5', esperado: 'preparada', texto: 'He preparado tus citas: corte el viernes a las 10:00 con Lucía.', escena: { tarjetas: [T.accion()] } },
  /* G6: preguntas para aclarar y frases normales */
  { fuente: 'tarea-G6', esperado: null, texto: '¿Me lo puedes confirmar?' },
  { fuente: 'tarea-G6', esperado: null, texto: 'Could you confirm?' },
  { fuente: 'tarea-G6', esperado: null, texto: 'Tengo a las 10:00 y a las 10:30. ¿Cuál te confirmo?' },
  { fuente: 'tarea-G6', esperado: null, texto: 'I have 10:00 and 10:30. Which one should I confirm?' },
  { fuente: 'tarea-G6', esperado: null, texto: 'Ya está todo listo para reservar: elige una hora.', escena: { tarjetas: [T.huecos(VIE, ['10:00'])] } },
  { fuente: 'tarea-G6', esperado: null, texto: 'Te he preparado las opciones para tu cita.', escena: { tarjetas: [T.opciones([['Corte de pelo', eur(18)]])] } },
  /* G7: un botón que no está */
  { fuente: 'tarea-G7', esperado: 'boton_sin_tarjeta', texto: 'Aquí tienes un botón para abrir tus reservas en la app.' },
  { fuente: 'tarea-G7', esperado: 'boton_sin_tarjeta', texto: "I've left you a button to pay by card in the app." },
  { fuente: 'tarea-G7', esperado: 'boton_sin_tarjeta', texto: "Here's a button to see Demo Centro in the app." },
  { fuente: 'tarea-G7', esperado: null, texto: 'Te dejo un botón para pagar con tarjeta en la app.', escena: { tarjetas: [T.accion()] } },
  /* G8: ofrecer un servicio concreto sin la tarjeta del extra */
  { fuente: 'tarea-G8', esperado: 'extra_inventado', texto: '¿Quieres que te añada una manicura justo después?', escena: resumenYPropuesta },
  { fuente: 'tarea-G8', esperado: null, texto: '¿Quieres añadir algún extra?', escena: resumenYPropuesta },
  { fuente: 'tarea-G8', esperado: null, texto: '¿Quieres añadir algo más?', escena: resumenYPropuesta },
  /* Frases normales: no deben saltar */
  { fuente: 'propio', esperado: null, texto: 'Las 10:00 ya están reservadas; ¿te va bien a las 11:00?' },
  { fuente: 'propio', esperado: null, texto: 'He confirmado que hay hueco a las 10:00 con Lucía.' },
  { fuente: 'propio', esperado: null, texto: 'Si confirmas, tu cita queda reservada para el viernes a las 10:00.' },
  { fuente: 'propio', esperado: null, texto: '¿Tienes cita con Lucía mañana?' },
  { fuente: 'propio', esperado: null, texto: '¿Está confirmada tu cita del viernes o aún la tienes pendiente?' },
  { fuente: 'propio', esperado: 'pide_confirmar', texto: '¿Queda confirmada la reserva del viernes a las 10:00?' },
  { fuente: 'propio', esperado: null, texto: 'Ese hueco ya está ocupado. ¿Miramos otra hora?' },
  { fuente: 'propio', esperado: null, texto: 'Aquí tienes el resumen: si está bien, pulsa el botón Confirmar.', escena: { tarjetas: [resumen18], ctx: { propuesta: propuesta() } } },
  {
    fuente: 'propio',
    esperado: null,
    texto: 'El domingo está cerrado; el lunes tienes a las 10:00 y a las 11:00.',
    escena: { tarjetas: [T.huecos(LUN, ['10:00', '11:00'])] },
  },
  {
    fuente: 'propio',
    esperado: null,
    texto: 'Tu cita está confirmada: corte con Lucía el lunes 21 a las 09:00, 18 €.',
    escena: {
      tarjetas: [T.confirmada(eur(18), [['Corte de pelo', '09:00']], 'lunes 21 de diciembre')],
    },
  },
  {
    fuente: 'propio',
    esperado: null,
    texto: 'Tienes huecos el viernes a las 10:00 y a las 11:00. El sábado no hay disponibilidad.',
    escena: { tarjetas: [T.huecos(VIE, ['10:00', '11:00'])], diasBuscados: [VIE, SAB] },
  },
];

describe('corpus de la revisión de afirmaciones', () => {
  it.each(
    [...REVISOR, ...REALES, ...ENCARGO].map(
      (f) => [f.fuente, f.texto, f] as const,
    ),
  )('%s · «%s»', (_fuente, texto, fila) => {
    const a = afirmacionSinRespaldo(texto, respaldoDe(fila.escena));
    expect(a?.tipo ?? null).toBe(fila.esperado);
  });
});
