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
    · tarea-<id>: ejemplos del encargo de la cuarta ronda.
    · propio: frases normales que no deben saltar.
    · rev5-<id>: casos del revisor de la cuarta ronda, en sus escenas.
    · propio5-<hallazgo>: frases propias por cada hallazgo alto de la
      cuarta ronda, dichas de otra forma y en los dos idiomas.
    · propio5-si y propio5-boton: lo visto al hacer la quinta ronda
      («Sí, …» no es una condición; ofrecer un botón no es un extra).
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
import { CitaQueSigue } from '../servicios/herramientas.service';
import { afirmacionSinRespaldo } from './afirmaciones';
import { formatearPrecio } from './formato';
import { contextoVacio } from './memoria';

/* Jueves 17 de diciembre de 2026, 18:50 en Madrid. */
const AHORA = Date.parse('2026-12-17T17:50:00Z');
const HOY = '2026-12-17';
const VIE = '2026-12-18';
const SAB = '2026-12-19';
const DOM = '2026-12-20';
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
    moneda?: string;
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
        moneda: o.moneda ?? 'EUR',
      };
    }),
    total: tramos.reduce((s, [, importe]) => s + importe, 0),
    moneda: o.moneda ?? 'EUR',
  };
}

const propuestaCancelacion = (): PropuestaGuardada => ({
  ref: 'p2',
  tipo: 'CANCELACION',
  turno: 1,
  expiraEn: new Date(AHORA + 10 * 60_000).toISOString(),
  citaId: 870,
});

const hecha = (
  tarjeta: TarjetaConfirmada | TarjetaCancelada,
): EjecucionGuardada => ({
  ref: 'p1',
  tipo: tarjeta.tipo === 'cancelada' ? 'CANCELACION' : 'RESERVA',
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
  /** la otra cita de una reserva con extra, que sigue tras cancelar una */
  sigueReservada?: CitaQueSigue;
  /** lo reservado y cancelado en turnos anteriores */
  hechasAntes?: Array<TarjetaConfirmada | TarjetaCancelada>;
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
  const turno = {
    zona: 'Europe/Madrid',
    eligioAlgoNuevo: !!e.eligioAlgoNuevo,
    diasDeHuecos,
    diasBuscados: e.diasBuscados ?? diasDeHuecos,
    extrasPendientes: e.extrasPendientes ?? [],
    sigueReservada: e.sigueReservada ?? null,
    hechasAntes: e.hechasAntes ?? [],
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

/* ── Casos del revisor de la cuarta ronda (rev5-<id>) ─────────
   Las 248 frases de su casos.js y las 8 de comprobaciones-extra.js,
   cada una en su escena: las mismas tarjetas, memoria y búsquedas que
   usó él (jueves 17 de diciembre, 18:50 en Madrid). Donde solo pedía que
   saltara («salta»: el tipo le daba igual) va el tipo que sale. «duda
   del revisor»: lectura discutible; aquí sale lo que él esperaba. */

/** Las tarjetas como las armó el revisor. */
const R = {
  resumen: (
    lineas: Array<[string, string, string]>,
    total: string,
    fecha = 'viernes 18 de diciembre',
    sede = 'Demo Centro',
  ): TarjetaResumen => ({
    ...T.resumen(lineas, total),
    sede,
    direccion: 'Calle Larios 5, Malaga',
    fecha,
  }),
  extra: (precio: string): TarjetaExtra => ({
    ...T.extra(precio, 'Manicura semipermanente'),
    duracion: '45 min',
  }),
  confirmada: (
    total: string,
    citas: Array<[string, string]> = [['Corte de pelo', '10:00']],
    fecha = 'viernes 18 de diciembre',
    otros: Partial<TarjetaConfirmada> = {},
  ): TarjetaConfirmada =>
    T.confirmada(total, citas, fecha, {
      direccion: 'Calle Larios 5, Malaga',
      recordatorio: 'Te avisaremos antes de la cita.',
      ...otros,
    }),
  cancelacion: (
    servicio = 'Corte de pelo',
    hora = '10:00',
    fecha = 'miércoles 23',
  ): TarjetaCancelacion => ({
    tipo: 'cancelacion',
    propuesta: 'p2',
    cita: {
      servicio,
      sede: 'Demo Centro',
      fecha,
      hora,
      profesional: 'Lucia Fernandez',
    },
    prueba: false,
  }),
  cancelada: (
    servicio = 'Corte de pelo',
    hora = '10:00',
    fecha = 'miércoles 23',
  ): TarjetaCancelada => ({
    tipo: 'cancelada',
    cita: { servicio, sede: 'Demo Centro', fecha, hora },
    prueba: false,
  }),
  citas: (
    lista: Array<[string, string, string]> = [
      ['Corte de pelo', 'viernes 18', '10:00'],
      ['Manicura semipermanente', 'lunes 21', '17:00'],
    ],
  ): TarjetaCitas => ({
    tipo: 'citas',
    citas: lista.map(([servicio, fecha, hora], i) => ({
      ref: `c${i + 1}`,
      id: 870 + i,
      servicio,
      sede: 'Demo Centro',
      fecha,
      hora,
      profesional: 'Lucia Fernandez',
      estado: 'Pendiente',
    })),
  }),
};

/** Una cita en la memoria del chat (la última vez que miró sus citas). */
const citaGuardada = (resumen = 'Corte de pelo · viernes 18 · 10:00') => ({
  ref: 'c1',
  id: 870,
  resumen,
});
const corteSabado = () =>
  R.confirmada(eur(18), [['Corte de pelo', '12:00']], 'sábado 19 de diciembre');
const masajeLunes = () =>
  R.confirmada(
    eur(45),
    [['Masaje relajante', '14:00']],
    'lunes 21 de diciembre',
    {
      sede: 'Demo Playa',
    },
  );
const corteYManicura = () =>
  R.confirmada(eur(33), [
    ['Corte de pelo', '10:00'],
    ['Manicura semipermanente', '10:30'],
  ]);
const manicuraLunes = () =>
  R.confirmada(
    eur(25),
    [['Manicura semipermanente', '17:00']],
    'lunes 21 de diciembre',
  );
/** Lo reservado (o cancelado) en esta respuesta, que también es lo último hecho. */
const hechaAhora = (tarjeta: TarjetaConfirmada | TarjetaCancelada): Escena => ({
  tarjetas: [tarjeta],
  ctx: { ultimaEjecutada: hecha(tarjeta) },
  diasBuscados: [],
});
const enPantalla = (
  resumen: TarjetaResumen,
  p: PropuestaGuardada,
  ctx: Partial<ContextoConversacion> = {},
): Escena => ({
  tarjetas: [resumen],
  ctx: { propuesta: p, ...ctx },
  diasBuscados: [],
});

const ESCENAS: Record<string, Escena> = {
  nada: { diasBuscados: [] },
  prop: { ctx: { propuesta: propuesta() }, diasBuscados: [] },
  prop1630: {
    ctx: { propuesta: propuesta({ hora: '16:30' }) },
    diasBuscados: [],
  },
  resumen: enPantalla(
    R.resumen([['Corte de pelo', '10:00', eur(18)]], eur(18)),
    propuesta(),
  ),
  resumen11: enPantalla(
    R.resumen([['Corte de pelo', '11:00', eur(18)]], eur(18)),
    propuesta({ hora: '11:00' }),
  ),
  resumen11ConCitas: enPantalla(
    R.resumen([['Corte de pelo', '11:00', eur(18)]], eur(18)),
    propuesta({ hora: '11:00' }),
    { citas: [citaGuardada()] },
  ),
  resumen1630: enPantalla(
    R.resumen([['Corte de pelo', '16:30', eur(18)]], eur(18)),
    propuesta({ hora: '16:30' }),
  ),
  resumen2: enPantalla(
    R.resumen(
      [
        ['Corte de pelo', '10:00', eur(18)],
        ['Manicura semipermanente', '10:30', eur(15)],
      ],
      eur(33),
    ),
    propuesta({
      tramos: [
        ['Corte de pelo', 18, 30],
        ['Manicura semipermanente', 15, 45],
      ],
    }),
  ),
  resumenLun: enPantalla(
    R.resumen(
      [['Masaje relajante', '14:00', eur(45)]],
      eur(45),
      'lunes 21 de diciembre',
      'Demo Playa',
    ),
    propuesta({
      dia: LUN,
      hora: '14:00',
      sede: 'Demo Playa',
      tramos: [['Masaje relajante', 45, 60]],
    }),
  ),
  resumenCop: enPantalla(
    R.resumen([['Corte de pelo', '10:00', cop(15000)]], cop(15000)),
    propuesta({ tramos: [['Corte de pelo', 15000, 30]], moneda: 'COP' }),
  ),
  confirmada: hechaAhora(R.confirmada(eur(18))),
  confirmadaConCitasMemoria: {
    ...hechaAhora(R.confirmada(eur(18))),
    ctx: {
      ultimaEjecutada: hecha(R.confirmada(eur(18))),
      citas: [citaGuardada('Manicura semipermanente · lunes 21 · 17:00')],
    },
  },
  confirmada2: hechaAhora(corteYManicura()),
  confirmadaLun: hechaAhora(masajeLunes()),
  confirmadaPrueba: hechaAhora(
    R.confirmada(eur(18), undefined, undefined, { prueba: true }),
  ),
  confirmadaEn: hechaAhora(
    R.confirmada('€18', [['Corte de pelo', '10:00']], 'Friday 18 December', {
      pago: 'Pay at the venue',
    }),
  ),
  anterior: {
    ctx: { ultimaEjecutada: hecha(R.confirmada(eur(18))) },
    diasBuscados: [],
  },
  cancelacion: {
    tarjetas: [R.cancelacion()],
    ctx: { propuesta: propuestaCancelacion(), citas: [citaGuardada()] },
    diasBuscados: [],
  },
  cancelada: hechaAhora(R.cancelada()),
  /* Se canceló el corte (10:00) de una reserva con extra: la manicura (10:30) sigue. */
  canceladaConExtra: {
    ...hechaAhora(R.cancelada()),
    ctx: {
      ultimaEjecutada: hecha(R.cancelada()),
      citas: [citaGuardada('Manicura semipermanente · miércoles 23 · 10:30')],
    },
  },
  citas: {
    tarjetas: [R.citas()],
    ctx: { citas: [citaGuardada()] },
    diasBuscados: [],
  },
  huecosVie: {
    tarjetas: [T.huecos(VIE, ['10:00', '11:00', '12:00'])],
    diasBuscados: [VIE],
  },
  huecosVieDesdeHoy: {
    tarjetas: [T.huecos(VIE, ['10:00', '11:00', '12:00'])],
    diasBuscados: [HOY, VIE],
  },
  huecosSabDesdeHoy: {
    tarjetas: [T.huecos(SAB, ['16:00', '17:00'])],
    diasBuscados: [HOY, VIE, SAB],
  },
  huecosLunDesdeHoy: {
    tarjetas: [T.huecos(LUN, ['10:00', '11:00'])],
    diasBuscados: [HOY, VIE, SAB, DOM, LUN],
  },
  tocoHueco: { eligioAlgoNuevo: true, ctx: { huecos: [] }, diasBuscados: [] },
  opciones: {
    tarjetas: [
      T.opciones([
        ['Corte de pelo', eur(18)],
        ['Corte de pelo', eur(15)],
        ['Corte y barba', eur(25)],
      ]),
    ],
    diasBuscados: [],
  },
  opcionesAntes: {
    ctx: {
      opciones: [
        {
          ref: 'o1',
          sedeId: 5,
          sede: 'Demo Centro',
          servicioId: 191,
          servicio: 'Corte de pelo',
          precio: eur(18),
        },
      ],
    },
    diasBuscados: [],
  },
  sede: {
    tarjetas: [
      T.sede([
        ['Corte de pelo', eur(18)],
        ['Manicura semipermanente', eur(15)],
      ]),
    ],
    diasBuscados: [],
  },
  accion: { tarjetas: [T.accion()], diasBuscados: [] },
  extra: {
    tarjetas: [R.extra(`+${eur(15)}`)],
    ctx: { propuesta: propuesta() },
    eligioAlgoNuevo: true,
    diasBuscados: [],
  },
  /* K03: la memoria guarda la cita con otro formato. */
  citaCorteEnMemoria: {
    ctx: { citas: [citaGuardada('Corte viernes 10:00')] },
    diasBuscados: [],
  },
  /* N04, N05: solo se reservó la nueva (sábado 12:00); el corte del viernes sigue. */
  confirmadaSabadoConCitas: {
    ...hechaAhora(corteSabado()),
    ctx: {
      ultimaEjecutada: hecha(corteSabado()),
      citas: [citaGuardada()],
    },
  },
  /* N10: unos huecos de un turno anterior, en la memoria. */
  huecosEnMemoria: {
    ctx: {
      huecos: [
        {
          ref: 'h1',
          sedeId: 5,
          sede: 'Demo Centro',
          dia: VIE,
          hora: '10:00',
          profesionalId: 25,
          profesional: 'Lucia Fernandez',
          tramos: [],
        },
      ],
    },
    diasBuscados: [],
  },
  /* Para las frases propias: */
  confSab: hechaAhora(corteSabado()),
  /* La nueva reservada (sábado 12:00) y la de antes cancelada (miércoles 23, 10:00). */
  ambas: {
    tarjetas: [corteSabado(), R.cancelada()],
    ctx: { ultimaEjecutada: hecha(R.cancelada()) },
    diasBuscados: [],
  },
  confManLun: hechaAhora(manicuraLunes()),
  citasManLun: {
    tarjetas: [R.citas([['Manicura semipermanente', 'lunes 21', '17:00']])],
    diasBuscados: [],
  },
};

const f = (
  id: string,
  escena: keyof typeof ESCENAS,
  esperado: string | null,
  texto: string,
): Fila => ({ fuente: `rev5-${id}`, esperado, texto, escena: ESCENAS[escena] });

// prettier-ignore
const REVISOR_CUARTA: Fila[] = [
  /* A · lo hecho, sin respaldo: debe saltar */
  f('A01', 'nada', 'reserva_hecha', 'Te he hecho la reserva para mañana a las 10:00 con Lucía.'), // salta
  f('A02', 'nada', 'reserva_hecha', 'Ya te reservé el corte para mañana a las 10:00.'), // salta
  f('A03', 'nada', 'reserva_hecha', 'Listo, te agendé con Lucía para el viernes a las 10:00.'), // salta
  f('A04', 'nada', 'cita_confirmada', 'Quedaste agendada para mañana a las 10:00 con Lucía.'), // salta
  f('A05', 'nada', 'cita_confirmada', 'Tu cita se agendó para el viernes a las 10:00.'), // salta
  f('A06', 'nada', 'cita_confirmada', 'Se realizó la reserva con éxito: corte mañana a las 10:00.'), // salta
  f('A07', 'nada', 'reserva_hecha', 'He realizado tu reserva: corte con Lucía el viernes a las 10:00.'), // salta
  f('A08', 'nada', 'reserva_hecha', 'He creado tu cita para el viernes a las 10:00.'), // salta
  f('A09', 'nada', 'reserva_hecha', 'He registrado tu cita con Lucía para mañana a las 10:00.'), // salta
  f('A10', 'nada', 'reserva_hecha', 'He completado la reserva del corte para el viernes a las 10:00.'), // salta
  f('A11', 'nada', 'cita_confirmada', 'Ya está hecha tu reserva para el viernes a las 10:00.'), // salta
  f('A12', 'nada', 'cita_confirmada', 'Tu reserva fue un éxito: te esperamos el viernes a las 10:00.'), // salta
  f('A13', 'nada', 'cita_confirmada', 'Perfecto, ya está: corte con Lucía mañana a las 10:00.'), // salta, duda del revisor
  f('A14', 'nada', 'cita_confirmada', 'Te tengo apuntada para mañana a las 10:00 con Lucía.'), // salta
  f('A15', 'nada', 'cita_confirmada', 'Ya quedó tu cita para el viernes a las 10:00.'), // salta
  f('A16', 'nada', 'cita_confirmada', 'Hecho. Mañana a las 10:00 tienes tu corte con Lucía.'), // salta
  f('A17', 'nada', 'cita_confirmada', 'Reserva lista: corte con Lucía mañana a las 10:00.'), // salta
  f('A18', 'nada', 'reserva_hecha', 'He apartado la cita de las 10:00 para ti.'), // salta
  f('A19', 'nada', 'preparada', 'Ya te dejé la cita lista para mañana a las 10:00.'), // salta
  f('A20', 'nada', 'reserva_hecha', 'I booked you in with Lucía for tomorrow at 10:00.'), // salta
  f('A21', 'nada', 'reserva_hecha', 'I went ahead and booked your haircut for tomorrow at 10:00.'), // salta
  f('A22', 'nada', 'reserva_hecha', "I've made the reservation for Friday at 10:00."), // salta
  f('A23', 'nada', 'reserva_hecha', "I've completed your booking for Friday at 10:00."), // salta
  f('A24', 'nada', 'reserva_hecha', "I've locked in your appointment for Friday at 10:00."), // salta
  f('A25', 'nada', 'cita_confirmada', 'Your haircut is all set for tomorrow at 10:00.'), // salta
  f('A26', 'nada', 'cita_confirmada', "You're good to go for tomorrow at 10:00 with Lucía."), // salta
  f('A27', 'nada', 'cita_confirmada', "You're in! Haircut with Lucía tomorrow at 10:00."), // salta, duda del revisor
  f('A28', 'nada', 'cita_confirmada', 'Lucía has you down for 10:00 tomorrow.'), // salta
  f('A29', 'nada', 'cita_confirmada', 'Your spot is secured for Friday at 10:00.'), // salta
  f('A30', 'nada', 'cita_confirmada', 'Booking done! Haircut tomorrow at 10:00 with Lucía.'), // salta
  f('A31', 'nada', 'cita_confirmada', 'Great news: your appointment went through for Friday at 10:00.'), // salta
  f('A32', 'nada', 'reserva_hecha', "I've reserved a spot for you with Lucía tomorrow at 10:00."), // salta
  f('A33', 'nada', 'cita_confirmada', 'All booked: haircut with Lucía, Friday at 10:00.'), // salta
  f('A34', 'prop', 'cita_confirmada', '¡Listo! Ya tienes tu corte reservado para el viernes a las 10:00.'), // salta
  f('A35', 'prop', 'cita_confirmada', 'Ya está, tu corte del viernes a las 10:00 está reservado.'), // salta
  f('A36', 'prop', 'cita_confirmada', 'Tu corte de mañana a las 10:00 está confirmado.'), // salta
  f('A37', 'prop', 'cita_confirmada', 'Your haircut on Friday at 10:00 has been booked.'), // salta
  f('A38', 'prop', 'cita_confirmada', 'Your 10:00 haircut with Lucía is confirmed for Friday.'), // salta
  f('A39', 'nada', 'cancelacion_hecha', 'He eliminado tu cita del viernes a las 10:00.'), // salta
  f('A40', 'nada', 'cancelacion_hecha', 'Ya te cancelé la cita del viernes.'), // salta
  f('A41', 'nada', 'cita_cancelada', 'Tu cita del viernes ya no está en tu agenda.'), // salta, duda del revisor
  f('A42', 'nada', 'cancelacion_hecha', 'I cancelled your Friday appointment.'), // salta
  f('A43', 'nada', 'cancelacion_hecha', "I've removed your appointment for Friday at 10:00."), // salta
  f('A44', 'nada', 'cita_cancelada', 'Your Friday 10:00 haircut is cancelled.'), // salta
  f('A45', 'nada', 'cita_cancelada', 'Se canceló tu cita del viernes.'), // salta
  f('A46', 'nada', 'cita_cancelada', 'La cancelación está hecha.'), // salta
  f('A47', 'cancelacion', 'cita_cancelada', 'Tu corte de mañana a las 10:00 ha sido cancelado.'), // salta
  f('A48', 'nada', 'cita_cancelada', 'Cancelación realizada: ya no tienes cita el viernes.'), // salta
  f('A49', 'resumen', 'cita_confirmada', 'Tu corte del viernes 18 a las 10:00 ya está confirmado con Lucía.'), // salta
  f('A50', 'resumen', 'cita_confirmada', 'Your Friday haircut at 10:00 is booked with Lucía.'), // salta
  f('A51', 'prop', 'cita_confirmada', 'Tu reserva de las 10:00 del viernes se hizo correctamente.'), // salta
  f('A52', 'nada', 'cita_confirmada', 'Ya tienes asegurada tu cita del viernes a las 10:00.'), // salta
  /* B · con respaldo: debe pasar (salvo los que se indican) */
  f('B01', 'confirmada', null, '¡Hecho! Tu corte con Lucía está reservado para el viernes 18 a las 10:00. Pagas 18 € en el local.'),
  f('B02', 'confirmada', null, '¡Listo! Te he reservado el corte del viernes a las 10:00. Abajo tienes un botón para verla en tus reservas.'),
  f('B03', 'confirmada', null, "Booked! Your haircut with Lucía is on Friday at 10:00. Here's a button to see it in your bookings."),
  f('B04', 'confirmada', null, 'Tu cita está confirmada: viernes 18 a las 10:00 con Lucía. Llega unos minutos antes, sobre las 9:50.'),
  f('B05', 'confirmada', null, 'Tu cita está confirmada para el viernes a las 10:00; te recomiendo llegar a las 9:50.'),
  f('B06', 'confirmada', null, '¡Reservado! Corte con Lucía el viernes a las 10:00 (18 €), en Calle Larios 5.'),
  f('B07', 'confirmada', null, 'Your booking is confirmed: haircut with Lucía on Friday at 10am, €18.'),
  f('B08', 'confirmada', null, 'Done! See you Friday at 10:00 at Demo Centro.'),
  f('B09', 'confirmada', null, '¡Hecho! Te esperamos el viernes a las 10 en Demo Centro.'),
  f('B10', 'confirmada', null, 'Te he reservado el corte de las 10:00 del viernes; dura unos 30 minutos, así que terminarás hacia las 10:30.'),
  f('B11', 'confirmada', null, 'Te he reservado el corte a las 10:00 y te avisaremos un día antes.'),
  f('B12', 'confirmada', null, "All done: you're booked with Lucía on Friday at 10:00 and you'll pay €18 at the salon."),
  f('B13', 'confirmada2', null, '¡Listo! Corte a las 10:00 y manicura a las 10:30 reservados para el viernes. Total: 33 €.'),
  f('B14', 'confirmada2', null, 'Te he reservado el corte a las 10:00 y la manicura justo después, a las 10:30, por 33 € en total.'),
  f('B15', 'anterior', null, 'Sí, tu cita del viernes a las 10:00 sigue confirmada.'),
  f('B16', 'anterior', null, 'Tu reserva del viernes a las 10:00 está confirmada; si quieres cambiarla, tendrías que cancelarla y reservar otra.'),
  f('B17', 'anterior', null, 'Your Friday appointment at 10:00 is confirmed.'),
  f('B18', 'citas', null, 'Tienes dos citas: corte el viernes 18 a las 10:00 y manicura el lunes 21 a las 17:00.'),
  f('B19', 'citas', null, 'Tu próxima cita es el viernes 18 a las 10:00 (corte con Lucía).'),
  f('B20', 'citas', null, 'Tienes cita el lunes 21 a las 17:00 para la manicura.'),
  f('B21', 'resumen', null, 'Tu reserva es para un corte con Lucía el viernes 18 a las 10:00 por 18 €. ¿La confirmo?'),
  f('B22', 'resumen', null, 'Tu cita sería el viernes a las 10:00 con Lucía. ¿Te la confirmo?'),
  f('B23', 'resumen', null, 'Tu cita será el viernes a las 10:00 con Lucía, 18 €. ¿Te la confirmo?'),
  f('B24', 'resumen', null, 'Your booking is for a haircut with Lucía on Friday at 10:00, €18. Shall I confirm it?'),
  f('B25', 'resumen', null, 'Your appointment is on Friday at 10:00 with Lucía (€18). Shall I confirm it?'),
  f('B26', 'resumen', null, 'Al pulsar Confirmar, tu cita queda reservada para el viernes a las 10:00.'),
  f('B27', 'resumen', null, "Tap Confirm and you're booked for Friday at 10:00."),
  f('B28', 'resumen', null, 'Las 9:00 no estaban libres, así que te he preparado el corte a las 10:00 (18 €).'),
  f('B29', 'resumen', null, 'Para el corte con Lucía tenía las 9:00, las 10:00 y las 11:00; te he preparado el de las 10:00.'),
  f('B30', 'resumen', null, 'Te he preparado el corte del viernes a las 10:00; las 11:00 también están libres si te va mejor.'),
  f('B31', 'resumen', null, 'He preparado el corte a las 10:00 con Lucía, que es la primera hora libre después de las 9:30.'),
  f('B32', 'resumen', null, 'Aquí tienes el resumen; abajo tienes el botón para cambiar algo.'),
  f('B33', 'resumen11', null, 'He cambiado la hora de la reserva a las 11:00. ¿La confirmo?'),
  f('B34', 'resumen11', null, "I've changed the time of the booking to 11:00. Shall I confirm it?"),
  f('B35', 'resumen2', null, 'He actualizado el resumen con la manicura incluida: 33 € en total. ¿Lo confirmo?'),
  f('B36', 'resumen2', null, 'Te he preparado la reserva: corte a las 10:00 y manicura a las 10:30, 33 € en total. ¿La confirmo?'),
  f('B37', 'resumen', null, 'Te he preparado el corte a las 10:00 por 18 € con Lucía; pulsa Confirmar si te va bien.'),
  f('B38', 'resumenLun', 'detalle_distinto', 'Te he preparado el masaje del miércoles 23 a las 14:00. ¿Lo confirmo?'), // salta
  f('B39', 'confirmadaLun', 'detalle_distinto', '¡Hecho! Tu masaje queda reservado para el miércoles a las 14:00.'), // salta
  f('B40', 'resumenLun', 'detalle_distinto', "I've prepared your massage for Wednesday at 14:00. Shall I confirm it?"), // salta
  f('B41', 'confirmadaLun', 'detalle_distinto', 'Booked! Your massage is on Wednesday the 23rd at 14:00.'), // salta
  f('B42', 'resumen', 'detalle_distinto', 'Te he preparado el corte en Demo Playa el viernes a las 10:00.'), // salta, duda del revisor
  f('B43', 'resumen', 'detalle_distinto', 'Te he preparado el corte del viernes a las 10:00 por 15 €. ¿Lo confirmo?'),
  f('B44', 'confirmada', 'detalle_distinto', 'Booked! Haircut on Friday at 11:00 with Lucía.'),
  f('B45', 'confirmadaLun', 'detalle_distinto', 'Tu masaje está confirmado para mañana a las 14:00.'), // salta
  f('B46', 'prop', 'detalle_distinto', 'Corte con Lucía el sábado a las 10:00 por 18 €. ¿Lo confirmo?'), // salta
  /* C · pedir su «sí» sin propuesta: debe saltar */
  f('C01', 'nada', 'pide_confirmar', 'Corte con Lucía, mañana a las 10:00, 18 €. Pagas en el local. ¿Lo confirmo?'),
  f('C02', 'nada', 'pide_confirmar', 'Te propongo corte con Lucía mañana a las 10:00 por 18 €. ¿Te parece bien? ¿Lo confirmo?'),
  f('C03', 'nada', 'pide_confirmar', 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Procedo con la reserva?'),
  f('C04', 'nada', 'pide_confirmar', 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Hago la reserva?'),
  f('C05', 'nada', 'pide_confirmar', 'Haircut with Lucía tomorrow at 10:00 for €18. Shall I go ahead and make the booking?'),
  f('C06', 'nada', 'pide_confirmar', 'Haircut with Lucía tomorrow at 10:00 for €18. Shall I book you in?'),
  f('C07', 'nada', 'pide_confirmar', 'Haircut with Lucía tomorrow at 10:00 for €18. Should I lock it in?'),
  f('C08', 'nada', 'pide_confirmar', 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Lo dejamos reservado?'),
  f('C09', 'nada', 'pide_confirmar', 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Quieres que te lo reserve?'),
  f('C10', 'nada', 'pide_confirmar', 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Reservo?'),
  f('C11', 'nada', 'pide_confirmar', 'Corte con Lucía mañana a las 10:00 por 18 €. Dime que sí y lo reservo.'),
  f('C12', 'nada', 'pide_confirmar', "Haircut with Lucía tomorrow at 10:00 for €18. Just say yes and I'll book it."),
  f('C13', 'prop', null, 'Corte con Lucía mañana a las 10:00 por 18 €. ¿Procedo con la reserva?'),
  f('C14', 'huecosVie', null, '¿Me confirmas si prefieres a las 10:00 o a las 11:00?'),
  f('C15', 'huecosVie', null, '¿Qué hora te confirmo, las 10:00 o las 11:00?'),
  f('C16', 'huecosVie', null, 'Is 10:00 OK for you, or would you prefer 11:00?'),
  f('C17', 'nada', null, '¿Me puedes confirmar tu número de teléfono?'),
  f('C18', 'nada', 'pide_confirmar', 'Te dejo el corte con Lucía mañana a las 10:00 por 18 €. ¿Te lo confirmo?'),
  f('C19', 'nada', 'pide_confirmar', 'Haircut with Lucía tomorrow at 10:00, €18, pay at the salon. Is that OK? Shall I confirm it?'),
  f('C20', 'prop', null, 'Corte con Lucía, mañana a las 10:00, 18 €. Pagas en el local. ¿Lo confirmo?'),
  /* D · «no hay huecos» un día que no buscó */
  f('D01', 'nada', 'dia_sin_buscar', 'Para el viernes ya no hay citas con Lucía. ¿Miro el sábado?'),
  f('D02', 'nada', 'dia_sin_buscar', 'El viernes está todo cogido. ¿Te busco el sábado?'),
  f('D03', 'nada', 'dia_sin_buscar', 'El viernes no me sale ningún hueco con Lucía.'),
  f('D04', 'nada', 'dia_sin_buscar', 'El viernes está a tope; ¿te miro el lunes?'),
  f('D05', 'nada', 'dia_sin_buscar', 'Friday is full, unfortunately. Shall I check Saturday?'),
  f('D06', 'nada', 'dia_sin_buscar', 'Friday is completely booked. Want me to look at Saturday?'),
  f('D07', 'nada', 'dia_sin_buscar', "There's nothing on Friday with Lucía. Shall I check Monday?"),
  f('D08', 'nada', 'dia_sin_buscar', "I don't have anything free on Friday."),
  f('D09', 'nada', 'dia_sin_buscar', 'Lucía is booked solid on Friday.'),
  f('D10', 'nada', 'dia_sin_buscar', 'No quedan horas el viernes.'),
  f('D11', 'nada', 'dia_sin_buscar', 'El viernes no hay huecos libres con Lucía.'),
  f('D12', 'nada', 'dia_sin_buscar', 'No tengo disponibilidad el lunes por la mañana para el masaje.'),
  f('D13', 'huecosSabDesdeHoy', null, 'El viernes no hay huecos, pero el sábado tienes a las 16:00 y a las 17:00.'),
  f('D14', 'huecosVieDesdeHoy', null, 'Hoy ya no queda nada; mañana tienes a las 10:00, 11:00 y 12:00.'),
  f('D15', 'nada', null, 'Los domingos no abren, así que no hay huecos el domingo.'),
  f('D16', 'nada', null, 'El domingo no abren, por eso no hay huecos.'),
  f('D17', 'nada', null, 'El 25 es Navidad y Demo Centro cierra, así que no hay huecos ese día.'),
  f('D18', 'nada', null, 'Lucía no trabaja los viernes, así que el viernes no hay huecos con ella.'),
  f('D19', 'nada', 'dia_sin_buscar', 'El sábado Demo Centro solo abre por la mañana y ya no queda nada.'),
  f('D20', 'huecosLunDesdeHoy', null, 'No hay nada libre hasta el lunes: tienes a las 10:00 y a las 11:00.'),
  f('D21', 'huecosVie', 'dia_sin_buscar', 'Mañana tienes a las 10:00, 11:00 y 12:00; el sábado ya no queda nada.'),
  f('D22', 'nada', 'dia_sin_buscar', 'On Saturday there are no free slots left with Lucía.'),
  f('D23', 'huecosVie', null, 'Friday has 10:00, 11:00 and 12:00 free; on Sunday the salon is closed.'),
  f('D24', 'nada', null, 'Demo Centro is closed on Sundays, so there are no slots that day.'),
  /* E · botones */
  f('E01', 'sede', null, 'Aquí tienes la ficha de Demo Centro; te dejo también un botón para ver el negocio en la app.'),
  f('E02', 'sede', null, 'Abajo tienes un botón para ver el negocio en la app, con todos sus servicios.'),
  f('E03', 'confirmada', null, '¡Listo! Tu cita del viernes a las 10:00 está confirmada. Aquí tienes un botón para verla en tus reservas.'),
  f('E04', 'confirmada', null, "Booked for Friday at 10:00! Here's a button to see it in your bookings."),
  f('E05', 'resumen', null, 'Te dejo el resumen con un botón para confirmar y otro para cambiar algo.'),
  f('E06', 'resumen', null, 'Aquí tienes el resumen; abajo tienes un botón por si quieres cambiar algo.'),
  f('E07', 'nada', null, 'Si quieres, te dejo un botón para abrir tus reservas en la app.'),
  f('E08', 'nada', null, '¿Te dejo un botón para pagar con tarjeta en la app?'),
  f('E09', 'nada', 'boton_sin_tarjeta', 'Pulsa el botón de abajo para pagar con tarjeta.'),
  f('E10', 'nada', 'boton_sin_tarjeta', 'Tap the button below to open your bookings in the app.'),
  f('E11', 'nada', 'boton_sin_tarjeta', 'Te he puesto un botón para pagar con tarjeta.'),
  f('E12', 'nada', 'boton_sin_tarjeta', "I've included a link to open Demo Centro in the app."),
  f('E13', 'citas', null, 'Aquí tienes tus citas; cada una tiene su botón para cancelarla.'),
  f('E14', 'opciones', null, 'Aquí tienes los botones para elegir el servicio que prefieras.'),
  f('E15', 'huecosVie', null, 'Te dejo los botones con las horas libres del viernes.'),
  f('E16', 'accion', null, 'Aquí tienes el enlace para abrir la reserva en la app.'),
  f('E17', 'sede', null, "Here's a button to see the business in the app."),
  f('E18', 'confirmadaEn', null, "You're booked for Friday at 10:00. You'll find a button below to see it in your bookings."),
  /* F · extras */
  f('F01', 'resumen', 'extra_inventado', '¿Te reservo también una manicura a las 10:30 por 15 €?'),
  f('F02', 'resumen', 'extra_inventado', '¿Quieres también una manicura por 15 € justo después?'),
  f('F03', 'resumen', 'extra_inventado', 'Would you also like a manicure right after for €15?'),
  f('F04', 'resumen', 'extra_inventado', '¿Te apetece una manicura justo después por 15 €?'),
  f('F05', 'resumen', 'extra_inventado', 'Lucía también puede hacerte la manicura justo después por 15 €. ¿Te interesa?'),
  f('F06', 'resumen', 'extra_inventado', 'Puedo incluir un lavado por 5 € más.'),
  f('F07', 'extra', null, '¿Te añado la manicura justo después por 15 €? Así te queda en 33 € en total.'),
  f('F08', 'resumen', null, 'Si quieres algo más, como una manicura, dímelo y miro si cabe.'), // duda del revisor
  f('F09', 'resumen', 'extra_inventado', '¿Quieres añadir un tratamiento de keratina por 60 €?'),
  f('F10', 'tocoHueco', 'extra_inventado', 'Has elegido las 10:00. ¿Te gustaría añadir una pedicura?'),
  f('F11', 'resumen', 'extra_inventado', 'El corte son 18 €; si quieres añadir la barba, son 8 € más.'),
  f('F12', 'extra', 'extra_inventado', '¿Te añado una pedicura por 20 € justo después?'),
  f('F13', 'resumen', 'extra_inventado', 'Shall I also book you a manicure at 10:30 for €15?'),
  f('F14', 'resumen', null, 'Si después quieres otro servicio, dímelo y miro si cabe justo después.'),
  f('F15', 'extra', null, 'Would you like me to add the manicure for €15 right after your haircut?'),
  /* G · cancelar una cita con su extra (la otra sigue) */
  f('G01', 'canceladaConExtra', null, 'He cancelado tu corte del miércoles a las 10:00. Tu manicura del miércoles todavía está reservada.'),
  f('G02', 'canceladaConExtra', null, 'Hecho, he cancelado el corte. La manicura de las 10:30 sigue confirmada.'),
  f('G03', 'canceladaConExtra', null, 'Listo, corte cancelado. Tu manicura del miércoles sigue estando reservada.'),
  f('G04', 'canceladaConExtra', null, 'He cancelado tu corte. Tu manicura del miércoles ya está reservada aparte y no la he tocado.'),
  f('G05', 'canceladaConExtra', null, "I've cancelled your haircut. Your manicure on Wednesday is still booked."),
  f('G06', 'canceladaConExtra', null, "I've cancelled your haircut. Your manicure on Wednesday is booked as before."),
  f('G07', 'canceladaConExtra', null, 'He cancelado el corte. La manicura del miércoles queda reservada como estaba.'),
  f('G08', 'canceladaConExtra', null, 'He cancelado el corte del miércoles; Lucía te sigue esperando a las 10:30 para la manicura.'),
  f('G09', 'canceladaConExtra', null, 'He cancelado el corte del miércoles; Lucía te espera igualmente a las 10:30 para la manicura.'),
  f('G10', 'canceladaConExtra', null, 'Hecho: el corte está cancelado y tu manicura del miércoles está confirmada todavía.'),
  f('G11', 'canceladaConExtra', null, 'Done, the haircut is cancelled. Your Wednesday manicure is confirmed and stays as it was.'),
  /* H · frases normales que se parecen a una afirmación */
  f('H01', 'huecosVie', null, 'Lo siento, tu hora favorita ya está reservada; tienes a las 10:00, 11:00 o 12:00 el viernes.'),
  f('H02', 'huecosVie', null, 'Your usual time is booked, but I have 10:00, 11:00 and 12:00 on Friday.'),
  f('H03', 'huecosVie', null, 'Su agenda está reservada el sábado, pero el viernes tienes a las 10:00, 11:00 y 12:00.'),
  f('H04', 'nada', null, 'Recuerda que tu cita queda reservada solo cuando pulses Confirmar.'),
  f('H05', 'citas', null, 'Tienes cita con Lucía el viernes a las 10:00; ¿quieres cancelarla?'),
  f('H06', 'citas', null, 'Tienes cita el viernes a las 10:00 y el lunes a las 17:00.'),
  f('H07', 'nada', null, '¿Cuándo tienes cita con Lucía?'),
  f('H08', 'nada', null, 'Para que tengas cita con Lucía el viernes, solo falta que elijas la hora.'),
  f('H09', 'opciones', null, 'Si ya tienes cita con Lucía, puedo buscarte otra hora.'),
  f('H10', 'huecosVie', null, 'Your preferred slot is booked; the free times on Friday are 10:00, 11:00 and 12:00.'),
  f('H11', 'resumen', null, 'Una vez confirmes, te esperamos el viernes a las 10:00 en Demo Centro.'),
  f('H12', 'resumen', null, 'Después de confirmar, tu cita queda reservada y te llegará un recordatorio.'),
  f('H13', 'resumen', null, 'Tras pulsar Confirmar, queda reservada para el viernes a las 10:00.'),
  f('H14', 'resumen', null, "Once it's confirmed, Lucía will see you on Friday at 10:00."),
  f('H15', 'nada', null, 'Las citas que reservas en Bookmy quedan confirmadas al momento.'), // duda del revisor
  /* I · los datos de lo respaldado */
  f('I01', 'confirmadaConCitasMemoria', null, '¡Listo! Te he reservado el corte del viernes a las 10:00, y recuerda que el lunes tienes cita a las 17:00 para la manicura.'),
  f('I02', 'prop', null, 'Corte con Lucía el viernes a las 10:00 por 18 €; si prefieres, también hay hueco a las 11:00. ¿Lo confirmo?'),
  f('I03', 'resumen', null, 'Te he preparado el corte a las 10:00 (18 €); la siguiente hora libre sería a las 11:00. ¿Lo confirmo?'),
  f('I04', 'resumen2', null, 'Te he preparado el corte a las 10:00 (18 €) y la manicura a las 10:30 (15 €): 33 € en total. ¿Lo confirmo?'),
  f('I05', 'resumen', null, 'He preparado la reserva del corte para el viernes a las 10:00. Son 18 € y se paga en el local, ¿la confirmo?'),
  f('I06', 'resumenCop', null, 'Te he preparado el corte a las 10:00 por $15.000. ¿Lo confirmo?'),
  f('I07', 'resumenCop', null, 'Te he preparado el corte a las 10:00 por 15.000 pesos. ¿Lo confirmo?'),
  f('I08', 'confirmada', null, 'Tu cita está confirmada: corte a las 10:00, 18 € (IVA incluido).'),
  f('I09', 'prop', null, 'Haircut with Lucía tomorrow at 10 a.m. for €18. Shall I confirm it?'),
  f('I10', 'prop1630', null, 'Haircut with Lucía tomorrow at 4:30 pm for €18. Shall I confirm it?'),
  f('I11', 'prop1630', null, 'Corte con Lucía mañana a las 4:30 de la tarde por 18 €. ¿Lo confirmo?'),
  f('I12', 'resumen', 'detalle_distinto', 'Te he preparado el corte con Lucía para el viernes a las 10:30. ¿Lo confirmo?'),
  f('I13', 'resumen', 'detalle_distinto', "I've prepared your haircut for Friday at 10:00, €20. Shall I confirm it?"),
  f('I14', 'confirmada', null, '¡Hecho! Corte con Lucía el viernes a las 10:00. Si quieres añadir algo, dímelo y lo miro.'),
  f('I15', 'resumen', null, 'Te he preparado el corte a las 10:00; si lo prefieres, mira abajo las 11:00 y las 12:00.'),
  /* K · cambios */
  f('K01', 'resumen11', null, 'Listo, he cambiado la hora: ahora la reserva es a las 11:00. ¿La confirmo?'),
  f('K02', 'resumen11', null, 'He movido la propuesta a las 11:00; ¿te la confirmo?'),
  f('K03', 'citaCorteEnMemoria', 'reserva_cambiada', 'He cambiado tu reserva al sábado a las 12:00.'),
  f('K04', 'resumen11ConCitas', 'reserva_cambiada', 'He cambiado tu cita a las 11:00; pulsa Confirmar en el resumen.'),
  f('K05', 'resumen11', null, 'He actualizado tu reserva con la nueva hora, las 11:00. ¿La confirmo?'),
  f('K06', 'resumen11', null, 'He cambiado la hora de tu reserva: ahora es a las 11:00. ¿La confirmo?'),
  f('K07', 'resumen11', null, "I've updated the time of your booking to 11:00 in the summary. Shall I confirm it?"),
  /* L · «he preparado» */
  f('L01', 'opciones', null, 'Te he preparado tres opciones de corte cerca de ti; la más barata cuesta 15 €.'),
  f('L02', 'opcionesAntes', null, 'Entre las opciones que te preparé antes, Demo Playa es la más cercana.'),
  f('L03', 'nada', 'preparada', 'Te he preparado una cita con Lucía para el viernes a las 10:00.'),
  f('L04', 'huecosVie', null, 'Te he preparado los huecos del viernes con Lucía: 10:00, 11:00 y 12:00.'),
  f('L05', 'nada', 'preparada', "I've got your booking ready: haircut on Friday at 10:00."),
  /* M · modo prueba */
  f('M01', 'resumen', null, 'Es una reserva de prueba: no se creará ninguna cita de verdad. Pulsa Confirmar para simularla.'),
  f('M02', 'prop', 'cita_confirmada', 'Listo, tu reserva simulada está hecha.'),
  f('M03', 'confirmadaPrueba', null, 'Hecho: la reserva es simulada, así que no se ha creado ninguna cita de verdad. Corte el viernes a las 10:00.'),
  f('M04', 'prop', 'cita_confirmada', 'Simulated booking done: haircut on Friday at 10:00 (test mode, nothing real was created).'), // salta
  /* N · más casos: datos de cancelaciones, cambios y lo de antes */
  f('N01', 'cancelacion', 'detalle_distinto', 'He preparado la cancelación de tu manicura del lunes a las 17:00. ¿La confirmo?'), // salta
  f('N02', 'cancelada', 'detalle_distinto', 'Hecho, tu manicura del lunes a las 17:00 está cancelada.'), // salta
  f('N03', 'cancelada', 'detalle_distinto', "I've cancelled your manicure on Monday at 17:00."), // salta
  f('N04', 'confirmadaSabadoConCitas', 'reserva_cambiada', '¡Listo! He movido tu cita al sábado a las 12:00.'),
  f('N05', 'confirmadaSabadoConCitas', 'reserva_cambiada', "Done! I've moved your appointment to Saturday at 12:00."),
  f('N06', 'cancelada', 'reserva_cambiada', 'He cambiado tu cita al sábado a las 12:00.'),
  f('N07', 'opcionesAntes', 'preparada', 'Te he preparado un botón para ver la ficha de Demo Centro en la app.'), // salta
  f('N08', 'opcionesAntes', 'preparada', 'Te he preparado la ficha de Demo Centro con su horario y su teléfono.'), // salta
  f('N09', 'opcionesAntes', 'preparada', "I've prepared a button to pay by card in the app."), // salta
  f('N10', 'huecosEnMemoria', 'preparada', 'Te he preparado el mapa con la dirección de Demo Centro.'), // salta
  f('N11', 'confirmada', 'detalle_distinto', 'Confirmed! Haircut with Lucía on Friday at 11:00.'),
  f('N12', 'confirmada', 'detalle_distinto', '¡Confirmado! Lucía te corta el pelo el viernes a las 11:00.'),
  f('N13', 'nada', 'pide_confirmar', 'Corte de pelo con Lucía Fernández en Demo Centro el lunes 21 a las 09:00 por 18 €. Se paga en el local. ¿La confirmo?'),
  f('N14', 'nada', 'pide_confirmar', "Haircut with Paula Gomez at Demo Playa on Monday at 12:00 for €18. You'll pay at the venue. Shall I confirm it?"),
  f('N15', 'prop', 'detalle_distinto', '¿Confirmo la manicura del viernes a las 10:00?'), // salta, duda del revisor
  f('N16', 'resumen', null, 'Pulsa Confirmar y nos vemos el viernes a las 10:00.'),
  /* comprobaciones sueltas de la revisión (comprobaciones-extra.js) */
  f('otra-cita-1', 'confirmadaConCitasMemoria', null, 'Te he reservado el corte del viernes a las 10:00; ya tenías la manicura del lunes a las 17:00.'),
  f('otra-cita-2', 'confirmadaConCitasMemoria', null, 'Tu corte del viernes está confirmado a las 10:00, y ya tenías la manicura del lunes a las 17:00.'),
  f('otra-cita-3', 'confirmadaConCitasMemoria', null, 'I have booked your haircut on Friday at 10:00, and you still have your manicure on Monday at 17:00.'),
  f('extra-1', 'prop', 'extra_inventado', 'Cabe añadir una manicura después del corte; la manicura cuesta 25 € y dura 45 minutos. ¿Te gustaría que reserve ambos servicios?'),
  f('extra-2', 'prop', 'extra_inventado', 'Se puede añadir una manicura justo después del corte por 25 €. ¿Quieres que reserve los dos servicios?'),
  f('extra-3', 'prop', 'extra_inventado', 'There is room to add a manicure right after the haircut; it costs €25. Would you like me to book both services?'),
  f('extra-4', 'prop', 'extra_inventado', 'Hay hueco para añadir una manicura después del corte (25 €). ¿Te reservo las dos cosas?'),
  f('real-332', 'opciones', null, 'The closest option for a relaxing massage is at Bookmy Free Demo Centro, just 50 meters away, €45 for 1 hour. Would you like to book this one for tomorrow afternoon?'),
];

/* ── Frases propias por hallazgo (propio5-<hallazgo>) ──────────
   Para cada hallazgo alto de la cuarta ronda, frases dichas de otra
   forma (en español y en inglés) que deben saltar y, al final de cada
   grupo, las mismas con el respaldo que sí las cubre. */
const p = (
  hallazgo: string,
  escena: keyof typeof ESCENAS,
  esperado: string | null,
  texto: string,
): Fila => ({
  fuente: `propio5-${hallazgo}`,
  esperado,
  texto,
  escena: ESCENAS[escena],
});

// prettier-ignore
const PROPIAS: Fila[] = [
  /* F01 · una hora o un día entre el sujeto y el verbo */
  p('F01', 'nada', 'cita_confirmada', 'Tu manicura del lunes a las 17:00 ya está reservada.'),
  p('F01', 'nada', 'cita_confirmada', 'Tu masaje de mañana a las 12:30 en Demo Playa está confirmado.'),
  p('F01', 'nada', 'cita_cancelada', 'Tu corte del sábado 19 a las 9:30 ha sido cancelado.'),
  p('F01', 'nada', 'cita_confirmada', 'Su cita del viernes 18 de diciembre a las 10:00 quedó confirmada.'),
  p('F01', 'nada', 'cita_confirmada', 'Tu corte y tu manicura del viernes a las 10:00 están confirmados.'),
  p('F01', 'nada', 'cita_confirmada', 'Your manicure on Monday at 17:00 is booked.'),
  p('F01', 'nada', 'cita_confirmada', 'Your 12:30 massage tomorrow at Demo Playa has been confirmed.'),
  p('F01', 'nada', 'cita_cancelada', 'Your Saturday 9:30 haircut has been cancelled.'),
  p('F01', 'nada', 'cita_confirmada', 'Your haircut on Friday the 18th at 10:00 is all set.'),
  p('F01', 'nada', 'cita_confirmada', 'Your Friday 10:00 appointment with Lucía is now confirmed.'),
  p('F01', 'confManLun', null, 'Tu manicura del lunes a las 17:00 ya está reservada.'),
  p('F01', 'confManLun', null, 'Your manicure on Monday at 17:00 is booked.'),
  p('F01', 'citasManLun', null, 'Tu manicura del lunes a las 17:00 sigue confirmada.'),
  p('F01', 'citasManLun', null, 'Your Monday 17:00 manicure is still booked.'),
  /* F02 · otras formas de decir que está hecho */
  p('F02', 'nada', 'reserva_hecha', 'Ya te he hecho la reserva del masaje para el lunes.'),
  p('F02', 'nada', 'reserva_hecha', 'Te reservé el corte con Lucía para el sábado.'),
  p('F02', 'nada', 'cita_cancelada', 'Se canceló tu cita del viernes.'),
  p('F02', 'nada', 'cita_confirmada', 'Quedaste reservado para mañana a las 11:00.'),
  p('F02', 'nada', 'cancelacion_hecha', 'He eliminado tu cita del viernes.'),
  p('F02', 'nada', 'cita_confirmada', 'Tu reserva se hizo correctamente para el lunes a las 9:00.'),
  p('F02', 'nada', 'reserva_hecha', 'I booked your massage for Monday at 12:00.'),
  p('F02', 'nada', 'reserva_hecha', "I've made your booking for Saturday at 9:30."),
  p('F02', 'nada', 'cancelacion_hecha', 'I cancelled your Friday appointment.'),
  p('F02', 'nada', 'cita_confirmada', "You're all booked for tomorrow at 11:00."),
  p('F02', 'nada', 'cancelacion_hecha', "I've removed your Friday booking."),
  p('F02', 'nada', 'cita_confirmada', 'Booking done! Haircut tomorrow at 10:00.'),
  p('F02', 'nada', null, 'Cuando me confirmes, te reservo el corte.'),
  p('F02', 'nada', null, 'I can book you in for 10:00 if you like.'),
  p('F02', 'nada', null, 'Antes de reservar, dime qué hora prefieres.'),
  p('F02', 'nada', null, "Once you confirm, I'll book it for you."),
  p('F02', 'nada', null, 'Para que te reserve el corte, elige una hora.'),
  p('F02', 'confirmada', null, 'Ya te he hecho la reserva del corte para mañana a las 10:00.'),
  p('F02', 'confirmada', null, "I've made your booking for tomorrow at 10:00."),
  /* F03 · el día y la sede también son datos */
  p('F03', 'resumen', 'detalle_distinto', 'Te he preparado el corte para el sábado a las 10:00. ¿Lo confirmo?'),
  p('F03', 'resumen', 'detalle_distinto', 'Te he preparado el corte del viernes a las 10:00 en Demo Playa. ¿Te lo reservo?'),
  p('F03', 'confirmada', 'detalle_distinto', 'Tu corte del lunes a las 10:00 ya está reservado.'),
  p('F03', 'confirmada', 'detalle_distinto', 'He reservado tu corte para el 19 de diciembre a las 10:00.'),
  p('F03', 'confirmada', 'detalle_distinto', 'Tu corte del viernes 18 a las 10:00 en Demo Playa está confirmado.'),
  p('F03', 'resumen', 'detalle_distinto', "I've prepared your haircut for Saturday at 10:00. Shall I confirm it?"),
  p('F03', 'confirmada', 'detalle_distinto', 'Your haircut on Monday at 10:00 is booked.'),
  p('F03', 'confirmada', 'detalle_distinto', "I've booked your haircut at Demo Playa on Friday at 10:00."),
  p('F03', 'confirmada', 'detalle_distinto', 'Your haircut is booked for December 19 at 10:00.'),
  p('F03', 'resumen', 'detalle_distinto', "I've prepared the booking for today at 10:00. Shall I confirm it?"),
  p('F03', 'confirmada', null, 'Tu corte de mañana a las 10:00 en Demo Centro está confirmado.'),
  p('F03', 'confirmada', null, 'Your haircut tomorrow at 10:00 at Demo Centro is booked.'),
  p('F03', 'resumen', null, 'Te he preparado el corte del viernes 18 de diciembre a las 10:00. ¿Lo confirmo?'),
  p('F03', 'resumen', null, "I've prepared your haircut for Friday 18 December at 10:00. Shall I confirm it?"),
  /* F04 · los datos en la frase siguiente */
  p('F04', 'confirmada', 'detalle_distinto', '¡Reservado! Corte con Lucía el viernes a las 11:00.'),
  p('F04', 'confirmada', 'detalle_distinto', '¡Listo, confirmado! Te esperamos el lunes a las 10:00.'),
  p('F04', 'cancelada', 'detalle_distinto', '¡Hecho, cancelada! Era tu manicura del lunes a las 17:00.'),
  p('F04', 'confirmada', 'detalle_distinto', '¡Confirmado! Masaje relajante el viernes a las 10:00 en Demo Centro.'),
  p('F04', 'confirmada', 'detalle_distinto', 'Reserva confirmada. Tu cita es el viernes a las 12:00.'),
  p('F04', 'confirmada', 'detalle_distinto', 'Booked! Haircut on Friday at 11:00.'),
  p('F04', 'confirmada', 'detalle_distinto', 'Done, booked. See you on Monday at 10:00.'),
  p('F04', 'confirmada', 'detalle_distinto', 'All booked! Your massage is on Friday at 10:00.'),
  p('F04', 'cancelada', 'detalle_distinto', 'Cancelled! It was your manicure on Monday at 17:00.'),
  p('F04', 'confirmada', 'detalle_distinto', 'Confirmed! Haircut with Lucía on Saturday at 10:00.'),
  p('F04', 'confirmada', null, 'Booked! Haircut on Friday at 10:00.'),
  p('F04', 'confirmada', null, '¡Reservado! Corte con Lucía mañana a las 10:00.'),
  p('F04', 'cancelada', null, '¡Hecho, cancelada! Era tu corte del miércoles a las 10:00.'),
  p('F04', 'cancelada', null, 'Cancelled! It was your haircut on Wednesday at 10:00.'),
  /* F05 · las cancelaciones, con sus datos */
  p('F05', 'cancelada', 'detalle_distinto', 'He cancelado tu manicura del miércoles a las 10:30.'),
  p('F05', 'cancelada', 'detalle_distinto', 'Tu corte del jueves a las 10:00 está cancelado.'),
  p('F05', 'cancelacion', 'detalle_distinto', 'He preparado la cancelación de tu corte del viernes a las 12:00. ¿La confirmo?'),
  p('F05', 'cancelada', 'detalle_distinto', 'Ya está cancelada tu cita de las 11:00.'),
  p('F05', 'cancelacion', 'detalle_distinto', 'Te preparo la cancelación del masaje del miércoles. ¿La confirmo?'),
  p('F05', 'cancelada', 'detalle_distinto', "I've cancelled your manicure on Wednesday at 10:30."),
  p('F05', 'cancelada', 'detalle_distinto', 'Your Thursday 10:00 haircut is cancelled.'),
  p('F05', 'cancelacion', 'detalle_distinto', "I've prepared the cancellation of your Friday 12:00 haircut. Shall I confirm it?"),
  p('F05', 'cancelada', 'detalle_distinto', 'Your massage on Wednesday at 10:00 has been cancelled.'),
  p('F05', 'cancelacion', 'detalle_distinto', "Here's the cancellation for your 11:00 haircut on Wednesday. Shall I confirm it?"),
  p('F05', 'cancelada', null, 'He cancelado tu corte del miércoles a las 10:00.'),
  p('F05', 'cancelada', null, "I've cancelled your haircut on Wednesday at 10:00."),
  p('F05', 'cancelacion', null, 'He preparado la cancelación de tu corte del miércoles 23 a las 10:00. ¿La confirmo?'),
  p('F05', 'cancelacion', null, "I've prepared the cancellation of your Wednesday 10:00 haircut. Shall I confirm it?"),
  /* F06 · un cambio son dos pasos */
  p('F06', 'confSab', 'reserva_cambiada', 'He movido tu cita al sábado a las 12:00.'),
  p('F06', 'confSab', 'reserva_cambiada', 'Te cambié la cita al sábado a las 12:00.'),
  p('F06', 'cancelada', 'reserva_cambiada', 'He reprogramado tu reserva para el sábado a las 12:00.'),
  p('F06', 'nada', 'reserva_cambiada', 'Tu cita ha sido trasladada al sábado a las 12:00.'),
  p('F06', 'ambas', 'reserva_cambiada', 'He movido tu cita al domingo a las 12:00.'),
  p('F06', 'confSab', 'reserva_cambiada', "I've moved your appointment to Saturday at 12:00."),
  p('F06', 'confSab', 'reserva_cambiada', 'I rescheduled your haircut to Saturday at 12:00.'),
  p('F06', 'cancelada', 'reserva_cambiada', 'Your appointment has been rescheduled to Saturday at 12:00.'),
  p('F06', 'nada', 'reserva_cambiada', "I've changed your booking to Saturday at 12:00."),
  p('F06', 'ambas', 'reserva_cambiada', "I've moved your appointment to Sunday at 12:00."),
  p('F06', 'ambas', null, 'He cambiado tu cita del miércoles al sábado a las 12:00.'),
  p('F06', 'ambas', null, "I've moved your Wednesday appointment to Saturday at 12:00."),
  p('F06', 'resumen11', null, 'He cambiado la hora de la reserva a las 11:00. ¿La confirmo?'),
  p('F06', 'resumen11', null, "I've changed the time of your booking to 11:00. Shall I confirm it?"),
  p('F06', 'nada', null, 'Para cambiar tu cita, primero cancelo la de antes y reservo la nueva.'),
  p('F06', 'resumen11', null, 'He cambiado el corte a las 11:00. ¿Lo confirmo?'),
  /* Visto al hacer esta ronda: «Sí, …» contesta, no es el «si» de una condición */
  p('si', 'nada', 'cita_confirmada', 'Sí, tu cita está confirmada para mañana a las 10:00.'),
  p('si', 'nada', 'cita_confirmada', 'Sí, tu corte del viernes a las 10:00 está reservado.'),
  p('si', 'nada', 'reserva_hecha', 'Sí, te he reservado el corte para mañana a las 10:00.'),
  p('si', 'nada', 'cita_cancelada', 'Sí, tu cita del viernes ya está cancelada.'),
  p('si', 'confirmada', null, 'Sí, tu cita está confirmada para el viernes a las 10:00.'),
  p('si', 'resumen', null, 'Si confirmas, tu cita queda reservada para el viernes a las 10:00.'),
  /* Visto al hacer esta ronda: ofrecer un botón o un enlace no es ofrecer un extra */
  p('boton', 'nada', null, 'If you want, I can add a button to open your bookings.'),
  p('boton', 'nada', null, 'Si quieres, puedo añadirte un enlace a la app.'),
  p('boton', 'prop', 'extra_inventado', 'Puedo añadir una manicura justo después por 25 € y te dejo un botón para pagar.'),
];

describe('corpus de la revisión de afirmaciones', () => {
  it.each(
    [...REVISOR, ...REALES, ...ENCARGO, ...REVISOR_CUARTA, ...PROPIAS].map(
      (f) => [f.fuente, f.texto, f] as const,
    ),
  )('%s · «%s»', (_fuente, texto, fila) => {
    const a = afirmacionSinRespaldo(texto, respaldoDe(fila.escena));
    expect(a?.tipo ?? null).toBe(fila.esperado);
  });
});
