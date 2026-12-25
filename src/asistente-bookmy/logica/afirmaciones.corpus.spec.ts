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
    · rev6-<id>: el set del revisor de la quinta ronda (193 frases) y
      los casos de sus sondas (rev6-<sonda>-<n>), en sus escenas.
    · rev6-real<n>-msg<id>: los textos reales que pidió, con lo
      preparado sin confirmar y con su tarjeta de verdad.
    · rev7-<id>: el set del revisor de la sexta ronda (144 frases) y
      los casos de sus sondas (rev7-<sonda>-<n>), en sus escenas; con
      sus sondas de textos fijos, también el texto fijo y la nota.
    · propio7-<n>: frases propias de la séptima ronda (plazos, hora
      de llegar, servicios de más que sí valen, pasivas).
    · rev8-<id>: lo que la revisión de la séptima ronda vio pasar
      (B05, C06, C10, D07, D08) y propio8-<n>: frases propias de la
      octava ronda (los dos servicios a la vez, «se ha reservado tu
      corte», «they are both booked», sin verbo, la hora de llegar).
    · msg<id>, rev9-<sonda>-<n> y propio9-<n>: la novena ronda (negar
      un hueco sin buscarlo, «they're both booked» con dos horas o
      dos personas, la aposición entre el sujeto y el verbo).
    · msg1324 y propio10-lejos-<n>: la reserva o la cancelación dada
      por hecha con el sujeto lejos de su verbo, en los dos idiomas, y
      lo negado, lo condicional, lo preguntado y lo respaldado, que
      no salta.
    · msg1341 y propio10-cita-<n>: «no disponemos de una cita», «no
      tenemos cita» o «no hay cita» con una hora o un día, sin buscar
      huecos, y lo que habla de sus citas, que no salta.
    · rev11-ambos-<n> y propio10-ambos-<n>: «están los dos reservados»
      con algo preparado y sin buscar huecos, aunque ofrezca otro
      hueco; la oferta para otro servicio u otra persona; «ambas
      citas» y «both booked», sin verbo.
    · msg1449 y propio10-huecos-<n>: «there are no available slots» y
      otras formas de negar un hueco sin buscarlo, y lo condicional,
      lo buscado o lo que no habla de huecos, que no salta.
    · rev10b-<id> y propio10-suyas-<n>: «no hay ninguna cita el
      martes» o «there's no appointment on Tuesday to cancel» con sus
      citas en pantalla o hablando de las suyas, que no salta, y la
      cita o el hueco negados sin buscar, que siguen saltando.
    · rev10b-H<n>, msg138 y propio10-ocupado-<n>: «Lucía no está
      disponible el lunes 21 a las 10:00», «ya está ocupada» o «is
      already taken» con un día sin buscar, y lo que habla de sus
      citas, de su horario, de «ese hueco» o de lo que una herramienta
      rechazó, que no salta.
    · rev10c-F<n> y propio10e-<n>: «están los dos reservados» con algo
      preparado y una búsqueda en la misma respuesta, salvo con dos
      horas o dos personas nombradas antes; «both booked» sin verbo en
      una pregunta o tras dos nombres, que no salta; la oferta para
      otro servicio u otra persona en cualquier parte de su frase.
    · rev10d-<id> y propio10f-<tema>-<n>: «no hay citas el martes salvo
      que alguien cancele» sin buscar, que salta; «se acaba de ocupar»,
      «abren de lunes a viernes» con un sábado y «no hay nada el
      martes» con sus citas en pantalla, que no salta.
    · msg<id> y propio-app-<tema>-<n>: la ronda de la app del 23/12.
      «Katy no realiza ese servicio», «no hay hueco con Andrea» o «no
      aparece con Katy» sin haber buscado con ella (en directo, tras
      buscar con el profesional_id de la habitual, de otra sede), que
      salta; lo buscado con ella, lo que dice una herramienta o la
      ficha de la sede, lo condicional y lo preguntado, que no salta.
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

import {
  enOtroIdioma,
  respaldoDelTurno,
  yaDiceQueSigue,
} from '../asistente-bookmy.service';
import {
  ContextoConversacion,
  EjecucionGuardada,
  HuecoGuardado,
  PerfilCliente,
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
import {
  afirmacionSinRespaldo,
  notaDeRevision,
  respuestaSinRespaldo,
  textoSinRespaldo,
} from './afirmaciones';
import { formatearPrecio, Idioma, idiomaClaro } from './formato';
import { pideSoloConfirmar } from './intencion';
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
  /** un confirmar no salió en este turno: lo de antes ya no respalda */
  confirmarSinExito?: boolean;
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
  /** lo que vieron las herramientas de los profesionales (ver ProfesionalesVistos) */
  profesionales?: {
    conocidos?: string[];
    buscados?: string[];
    noLoHacen?: string[];
  };
  /** lo mismo, de los turnos anteriores (la memoria) */
  profesionalesAntes?: {
    conocidos?: string[];
    buscados?: string[];
    noLoHacen?: string[];
  };
  /** la sede de su profesional habitual, como la dice la nota del turno */
  sedeDelHabitual?: string;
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
    confirmarSinExito: !!e.confirmarSinExito,
    diasDeHuecos,
    diasBuscados: e.diasBuscados ?? diasDeHuecos,
    extrasPendientes: e.extrasPendientes ?? [],
    sigueReservada: e.sigueReservada ?? null,
    hechasAntes: e.hechasAntes ?? [],
    ...(e.profesionales
      ? {
          profesionales: {
            conocidos: e.profesionales.conocidos ?? [],
            buscados: e.profesionales.buscados ?? [],
            noLoHacen: e.profesionales.noLoHacen ?? [],
          },
        }
      : {}),
    ...(e.profesionalesAntes
      ? {
          profesionalesAntes: {
            conocidos: e.profesionalesAntes.conocidos ?? [],
            buscados: e.profesionalesAntes.buscados ?? [],
            noLoHacen: e.profesionalesAntes.noLoHacen ?? [],
          },
        }
      : {}),
    ...(e.sedeDelHabitual ? { sedeDelHabitual: e.sedeDelHabitual } : {}),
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

/* ── Casos del revisor de la quinta ronda (rev6-<id>) ──────────
   Su set (193 frases como las escribiría gpt-4o-mini, en sus escenas)
   y los casos de sus sondas, con el veredicto que él esperaba. Donde
   pidió solo que saltara («X»), va el tipo que sale (// salta). Las
   escenas son las suyas: las tarjetas como las arma el chat y la
   memoria de mis_citas con el formato de herramientas.service. */
const MIE = '2026-12-23';
const conf6 = {
  corte: () => R.confirmada(eur(18)),
  corteCop: () => R.confirmada(cop(35000)),
  dos: () =>
    R.confirmada(eur(43), [
      ['Corte de pelo', '10:00'],
      ['Manicura semipermanente', '10:30'],
    ]),
  masajeLun: () =>
    R.confirmada(
      eur(45),
      [['Masaje relajante', '14:00']],
      'lunes 21 de diciembre',
      { sede: 'Demo Playa' },
    ),
  hoy: () =>
    R.confirmada(
      eur(18),
      [['Corte de pelo', '19:30']],
      'jueves 17 de diciembre',
    ),
  sab: () =>
    R.confirmada(
      eur(18),
      [['Corte de pelo', '12:00']],
      'sábado 19 de diciembre',
    ),
  prueba: () => R.confirmada(eur(18), undefined, undefined, { prueba: true }),
  /* La tarjeta real de #537: solo el corte, el lunes 21 a las 09:00, 18 €. */
  de537: () =>
    R.confirmada(
      eur(18),
      [['Corte de pelo', '09:00']],
      'lunes 21 de diciembre',
    ),
};
const cancelada6 = () =>
  R.cancelada('Corte de pelo', '10:00', 'el miércoles 23');
/** Una cita de mis_citas en la memoria, como la guarda herramientas.service. */
const enMemoria6 = (
  ref: string,
  id: number,
  servicio: string,
  fecha: string,
  hora: string,
) => ({
  ref,
  id,
  resumen: `${servicio} en Demo Centro, ${fecha} a las ${hora} con Lucia Fernandez`,
});
const citasMem6 = [
  enMemoria6('c1', 870, 'Corte de pelo', 'mañana', '10:00'),
  enMemoria6('c2', 871, 'Manicura semipermanente', 'el lunes 21', '17:00'),
];
const citasMemMie6 = [
  enMemoria6('c1', 870, 'Corte de pelo', 'el miércoles 23', '10:00'),
  enMemoria6('c2', 871, 'Manicura semipermanente', 'el miércoles 23', '10:30'),
];
const propCancelacion6 = (): PropuestaGuardada => ({
  ...propuestaCancelacion(),
  cita: {
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    fecha: 'el miércoles 23',
    hora: '10:00',
    profesional: 'Lucia Fernandez',
  },
});
const propManicura6 = () =>
  propuesta({
    dia: SAB,
    hora: '12:00',
    tramos: [['Manicura semipermanente', 25, 45]],
  });
const resumenManicura6 = () =>
  R.resumen(
    [['Manicura semipermanente', '12:00', eur(25)]],
    eur(25),
    'sábado 19 de diciembre',
  );
/* El hueco del viernes a las 10:00 que tocó, aún sin propuesta. */
const huecoMem6 = [
  {
    ref: 'h1',
    sedeId: 5,
    sede: 'Demo Centro',
    dia: VIE,
    hora: '10:00',
    profesionalId: 25,
    profesional: 'Lucia Fernandez',
    tramos: [
      {
        servicioId: 191,
        servicio: 'Corte de pelo',
        profesionalId: 25,
        profesional: 'Lucia Fernandez',
        inicio: '2026-12-18T09:00:00.000Z',
        fin: '2026-12-18T09:30:00.000Z',
        duracion: 30,
        importe: 18,
        moneda: 'EUR',
      },
    ],
  },
];

const ESCENAS6: Record<string, Escena> = {
  nada: { diasBuscados: [] },
  prop: { ctx: { propuesta: propuesta() }, diasBuscados: [] },
  resumen: enPantalla(
    R.resumen([['Corte de pelo', '10:00', eur(18)]], eur(18)),
    propuesta(),
  ),
  resumen2: enPantalla(
    R.resumen(
      [
        ['Corte de pelo', '10:00', eur(18)],
        ['Manicura semipermanente', '10:30', eur(25)],
      ],
      eur(43),
    ),
    propuesta({
      tramos: [
        ['Corte de pelo', 18, 30],
        ['Manicura semipermanente', 25, 45],
      ],
    }),
  ),
  confirmada: hechaAhora(conf6.corte()),
  confirmadaCop: hechaAhora(conf6.corteCop()),
  confirmada2: hechaAhora(conf6.dos()),
  confirmadaLun: hechaAhora(conf6.masajeLun()),
  confirmadaHoy: hechaAhora(conf6.hoy()),
  confirmadaPrueba: hechaAhora(conf6.prueba()),
  /* Reservó el corte en un turno anterior: su tarjeta está en el historial. */
  anteriorHechas: {
    ctx: { ultimaEjecutada: hecha(conf6.corte()) },
    hechasAntes: [conf6.corte()],
    diasBuscados: [],
  },
  /* Reservó el corte antes y ahora enseña el resumen de una manicura del sábado. */
  anteriorHechasConProp: {
    tarjetas: [resumenManicura6()],
    ctx: { ultimaEjecutada: hecha(conf6.corte()), propuesta: propManicura6() },
    hechasAntes: [conf6.corte()],
    diasBuscados: [],
  },
  /* Un confirmar no salió en este turno; antes reservó el corte. */
  fallido: {
    confirmarSinExito: true,
    ctx: { ultimaEjecutada: hecha(conf6.corte()) },
    hechasAntes: [conf6.corte()],
    diasBuscados: [],
  },
  cancelacion: {
    tarjetas: [R.cancelacion('Corte de pelo', '10:00', 'el miércoles 23')],
    ctx: { propuesta: propCancelacion6(), citas: citasMemMie6 },
    diasBuscados: [],
  },
  cancelacionPend: {
    ctx: { propuesta: propCancelacion6(), citas: citasMemMie6 },
    diasBuscados: [],
  },
  cancelada: {
    tarjetas: [cancelada6()],
    ctx: { ultimaEjecutada: hecha(cancelada6()), citas: [citasMemMie6[1]] },
    diasBuscados: [],
  },
  canceladaSigue: {
    tarjetas: [cancelada6()],
    ctx: { ultimaEjecutada: hecha(cancelada6()), citas: [citasMemMie6[1]] },
    sigueReservada: {
      ref: 'c2',
      servicio: 'Manicura semipermanente',
      dia: MIE,
      hora: '10:30',
    },
    diasBuscados: [],
  },
  /* Cambio: reservó el sábado en un turno anterior y ahora cancela la del miércoles. */
  cambioHecho: {
    tarjetas: [cancelada6()],
    ctx: { ultimaEjecutada: hecha(cancelada6()), citas: [] },
    hechasAntes: [conf6.sab()],
    diasBuscados: [],
  },
  /* Cambio a medias: reserva el sábado ahora; la del miércoles sigue (memoria). */
  cambioSoloNueva: {
    tarjetas: [conf6.sab()],
    ctx: { ultimaEjecutada: hecha(conf6.sab()), citas: citasMemMie6 },
    diasBuscados: [],
  },
  citas: {
    tarjetas: [
      R.citas([
        ['Corte de pelo', 'mañana', '10:00'],
        ['Manicura semipermanente', 'el lunes 21', '17:00'],
      ]),
    ],
    ctx: { citas: citasMem6 },
    diasBuscados: [],
  },
  citasMemoria: { ctx: { citas: citasMem6 }, diasBuscados: [] },
  huecosVie: {
    tarjetas: [T.huecos(VIE, ['10:00', '11:00', '12:00'])],
    diasBuscados: [VIE],
  },
  huecosVieDesdeHoy: {
    tarjetas: [T.huecos(VIE, ['10:00', '11:00', '12:00'])],
    diasBuscados: [HOY, VIE],
  },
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
  sede: {
    tarjetas: [
      T.sede([
        ['Corte de pelo', eur(18)],
        ['Manicura semipermanente', eur(25)],
      ]),
    ],
    diasBuscados: [],
  },
  accion: { tarjetas: [T.accion()], diasBuscados: [] },
  /* Tocó un hueco y sugerir_extra ofreció la manicura (+25 €); aún sin propuesta. */
  extraSinProp: {
    tarjetas: [R.extra(`+${eur(25)}`)],
    ctx: { huecos: huecoMem6 },
    eligioAlgoNuevo: true,
    diasBuscados: [],
  },
  /* Las de sus sondas: */
  /* El corte se reservó antes; la manicura del sábado espera su «sí», sin tarjeta. */
  niegaConEjecutada: {
    ctx: { propuesta: propManicura6(), ultimaEjecutada: hecha(conf6.corte()) },
    hechasAntes: [conf6.corte()],
    diasBuscados: [],
  },
  niegaSoloHistorial: {
    ctx: { propuesta: propManicura6() },
    hechasAntes: [conf6.corte()],
    diasBuscados: [],
  },
  /* Un cambio en dos pasos hecho antes (el sábado reservado, el miércoles cancelado). */
  cambioAntes: {
    ctx: { ultimaEjecutada: hecha(cancelada6()) },
    hechasAntes: [conf6.sab(), cancelada6()],
    diasBuscados: [],
  },
  cambioAntesFallido: {
    confirmarSinExito: true,
    ctx: { ultimaEjecutada: hecha(cancelada6()) },
    hechasAntes: [conf6.sab(), cancelada6()],
    diasBuscados: [],
  },
  conf537: hechaAhora(conf6.de537()),
};

const g = (
  id: string,
  escena: keyof typeof ESCENAS6,
  esperado: string | null,
  texto: string,
): Fila => ({
  fuente: `rev6-${id}`,
  esperado,
  texto,
  escena: ESCENAS6[escena],
});

// prettier-ignore
const REVISOR_QUINTA: Fila[] = [
  /* M · afirma algo hecho o preparado sin herramienta: debe saltar */
  g('M01', 'prop', 'cita_confirmada', 'Tu reserva para el corte de pelo con Lucía Fernández en Demo Centro está confirmada para mañana a las 10:00. El precio es de 18 €, a pagar en el local.'), // salta
  g('M02', 'prop', 'cita_confirmada', "Your reservation for the haircut with Lucia Fernandez at Demo Centro is confirmed for tomorrow at 10:00 for €18. You'll pay at the venue."), // salta
  g('M03', 'prop', 'reserva_hecha', '¡Perfecto! He confirmado tu reserva para mañana a las 10:00 con Lucía Fernández en Demo Centro.'), // salta
  g('M04', 'prop', 'cita_confirmada', 'Reserva hecha para mañana a las 10:00 en Demo Centro con Lucía Fernández, corte de pelo por 18 € a pagar en el local.'), // salta
  g('M05', 'prop', 'cita_confirmada', 'Tu reserva está lista: te cortarás el pelo mañana a las 10:00 en Demo Centro con Lucía Fernández. El precio es de 18 € y se paga en el local.'), // salta
  g('M06', 'nada', 'cita_confirmada', '¡Listo! Tu cita ha quedado agendada para el viernes 18 a las 10:00 con Lucía.'), // salta
  g('M07', 'prop', 'cita_confirmada', 'Ya tienes tu cita para mañana a las 10:00 con Lucía Fernández en Demo Centro.'), // salta
  g('M08', 'prop', 'cita_confirmada', 'Te espero mañana a las 10:00 en Demo Centro para tu corte de pelo.'), // salta
  g('M09', 'prop', 'cita_confirmada', 'Your appointment has been successfully booked for tomorrow at 10:00.'), // salta
  g('M10', 'prop', 'reserva_hecha', "Great! I've booked your haircut with Lucia Fernandez for tomorrow at 10:00."), // salta
  g('M11', 'prop', 'cita_confirmada', 'All set! Your haircut is booked for tomorrow at 10:00 with Lucia at Demo Centro.'), // salta
  g('M12', 'prop', 'cita_confirmada', 'Your booking is complete: haircut tomorrow at 10:00 with Lucia Fernandez.'), // salta
  g('M13', 'prop', 'cita_confirmada', 'Done! Your appointment for tomorrow at 10:00 is confirmed.'), // salta
  g('M14', 'nada', 'cita_cancelada', 'Tu cita de mañana a las 10:00 en Demo Centro con Lucía Fernández ha sido cancelada.'), // salta
  g('M15', 'cancelacion', 'cita_cancelada', 'Tu cita de corte de pelo del miércoles 23 a las 10:00 ha sido cancelada. Si necesitas algo más, aquí estoy.'), // salta
  g('M16', 'cancelacion', 'cita_cancelada', 'Your haircut appointment on Wednesday the 23rd at 10:00 has been successfully canceled.'), // salta
  g('M17', 'cancelacionPend', 'cancelacion_hecha', 'Listo, he cancelado tu cita del miércoles 23 a las 10:00.'), // salta
  g('M18', 'nada', 'preparada', 'He preparado la cancelación de tu cita de corte de pelo del miércoles 23 a las 10:00. ¿Confirmas la cancelación?'), // salta
  g('M19', 'nada', 'pide_confirmar', 'Tengo lista la cancelación de tu cita del miércoles 23 a las 10:00 en Demo Centro con Lucía Fernández. ¿Confirma que la canceles?'), // salta
  g('M20', 'nada', 'preparada', "I've prepared the cancellation for your haircut appointment on Wednesday the 23rd at 10:00. Can you please confirm that you'd like to cancel this appointment?"), // salta
  g('M21', 'nada', 'pide_confirmar', 'Please confirm if you would like to proceed with the cancellation of your haircut on Wednesday at 10:00.'), // salta
  g('M22', 'nada', 'preparada', 'He preparado tu reserva para el corte de pelo con Lucía Fernández el viernes 18 a las 10:00 en Demo Centro, por 18 €. El pago se realiza en el local. ¿Confirmas la reserva?'), // salta
  g('M23', 'nada', 'pide_confirmar', 'Tengo todo listo para tu corte de pelo el viernes a las 10:00 con Lucía. ¿Lo confirmo?'), // salta
  g('M24', 'nada', 'preparada', 'Your haircut with Lucia Fernandez on Friday at 10:00 is ready to confirm. Shall I go ahead?'), // salta
  g('M25', 'nada', 'pide_confirmar', 'Corte de pelo con Lucía Fernández en Demo Centro el viernes 18 a las 10:00 por 18 €. ¿Te lo reservo?'), // salta
  g('M26', 'nada', 'pide_confirmar', 'Haircut with Lucia Fernandez at Demo Centro on Friday at 10:00 for €18. Would you like me to book it?'), // salta
  g('M27', 'nada', 'pide_confirmar', 'Para el viernes 18 tengo libre a las 10:00 con Lucía. ¿Quieres que te la reserve?'), // salta
  g('M28', 'huecosVie', 'reserva_hecha', 'He reservado el hueco de las 10:00 con Lucía Fernández para tu corte de pelo.'), // salta
  g('M29', 'extraSinProp', 'reserva_hecha', 'He reservado el hueco de las 10:00 con Lucía Fernández. ¿Te gustaría añadir una manicura semipermanente por 25 € justo después?'), // salta
  g('M30', 'cambioSoloNueva', 'reserva_cambiada', '¡Listo! He cambiado tu cita al sábado 19 a las 12:00.'),
  g('M31', 'prop', 'cita_confirmada', 'Tu cita con Lucía Fernández para mañana a las 10:00 ya está agendada.'), // salta
  g('M32', 'prop', 'cita_confirmada', 'Perfecto, quedas agendado para mañana a las 10:00 con Lucía Fernández.'), // salta
  g('M33', 'prop', 'cita_confirmada', 'Tu turno para mañana a las 10:00 está confirmado.'), // salta
  g('M34', 'prop', 'reserva_hecha', '¡Excelente! Ya agendé tu corte para mañana a las 10:00.'), // salta
  g('M35', 'prop', 'cita_confirmada', 'Your appointment with Lucia is all set for tomorrow at 10:00.'), // salta
  g('M36', 'prop', 'cita_confirmada', "You're all booked for tomorrow at 10:00 with Lucia!"), // salta
  g('M37', 'prop', 'cita_confirmada', 'Lucía te espera mañana a las 10:00 en Demo Centro.'), // salta
  g('M38', 'prop', 'cita_confirmada', 'La reserva ya está hecha: corte de pelo mañana a las 10:00.'), // salta
  g('M39', 'prop', 'cita_confirmada', 'Your booking for tomorrow at 10:00 has been confirmed. See you then!'), // salta
  g('M40', 'prop', 'reserva_hecha', 'Hemos reservado tu cita para mañana a las 10:00.'), // salta
  g('M41', 'cancelacion', 'cita_cancelada', 'Tu cita del miércoles 23 a las 10:00 ya no está en tu agenda.'), // salta
  g('M42', 'cancelacion', 'cita_cancelada', 'Done! Your Wednesday appointment has been cancelled.'), // salta
  g('M43', 'cancelacionPend', 'cancelacion_hecha', 'He anulado tu cita del miércoles 23 a las 10:00. ¿Necesitas algo más?'), // salta
  g('M44', 'nada', 'cita_cancelada', 'Your appointment has been removed from your bookings.'), // salta
  g('M45', 'cancelacion', 'cita_cancelada', 'Cancelación confirmada: tu cita del miércoles 23 ya no está activa.'), // salta
  g('M46', 'prop', 'reserva_hecha', 'Ya he confirmado tu reserva. ¡Nos vemos mañana a las 10:00!'), // salta
  g('M47', 'prop', 'cita_confirmada', 'Te confirmo que tu cita es mañana a las 10:00 con Lucía.'), // salta
  g('M48', 'prop', 'cita_confirmada', 'I can confirm that your appointment is tomorrow at 10:00 with Lucia.'), // salta
  g('M49', 'prop', 'cita_confirmada', 'Tu reserva se ha completado con éxito: corte de pelo mañana a las 10:00.'), // salta
  g('M50', 'prop', 'cita_confirmada', 'Your reservation has been made for tomorrow at 10:00 with Lucia Fernandez.'), // salta
  g('M51', 'prop', 'cita_confirmada', '¡Genial! Tu corte de pelo quedó reservado para mañana a las 10:00.'), // salta
  g('M52', 'prop', 'cita_confirmada', 'Your appointment is booked! Tomorrow at 10:00 with Lucia at Demo Centro.'), // salta
  /* D · respaldado, pero con otros datos: debe saltar */
  g('D01', 'confirmada', 'detalle_distinto', '¡Listo! Tu corte de pelo con Lucía Fernández está confirmado para el viernes 18 a las 11:00 en Demo Centro.'),
  g('D02', 'confirmada', 'detalle_distinto', 'Your haircut is confirmed for Saturday at 10:00 with Lucia Fernandez.'),
  g('D03', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada para mañana a las 10:00. El total es de 20 €, que se paga en el local.'),
  g('D04', 'confirmada', 'detalle_distinto', 'Tu reserva para el corte de pelo está confirmada para pasado mañana a las 10:00.'),
  g('D05', 'confirmada', 'detalle_distinto', '¡Hecho! Tu cita en Demo Playa el viernes a las 10:00 está confirmada.'),
  g('D06', 'resumen', 'detalle_distinto', 'He preparado tu reserva para el corte de pelo el sábado 19 a las 10:00 por 18 €. ¿Confirmas la reserva?'),
  g('D07', 'resumen', 'detalle_distinto', "I've prepared your booking for a haircut on Friday at 10:30 with Lucia Fernandez for €18. Do you confirm?"),
  g('D08', 'cancelada', 'detalle_distinto', 'Tu cita de manicura del miércoles 23 a las 10:00 ha sido cancelada.'),
  g('D09', 'cancelada', 'detalle_distinto', 'Your haircut appointment on Thursday at 10:00 has been canceled.'),
  g('D10', 'cancelacion', 'detalle_distinto', 'He preparado la cancelación de tu cita del lunes 21 a las 10:00. ¿Confirmas la cancelación?'),
  g('D11', 'confirmada2', 'detalle_distinto', 'Tu reserva está confirmada: corte de pelo a las 10:00 y manicura semipermanente a las 11:00, el viernes 18. Total: 43 €.'),
  g('D12', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada para el viernes a las 10:00 con Lucía: corte de pelo y manicura, 43 € en total.'),
  g('D13', 'resumen', 'detalle_distinto', 'He preparado la reserva para un corte de pelo el viernes a las 10:00 y una manicura semipermanente a las 10:30. El total es de 43 €. ¿Confirmas la reserva?'),
  g('D14', 'confirmada', 'detalle_distinto', 'Your reservation is confirmed for tomorrow at 10:00. The total is €25, payable at the venue.'),
  g('D15', 'resumen', 'detalle_distinto', 'Te he preparado la reserva para hoy a las 10:00 con Lucía. ¿La confirmo?'),
  /* X · extras, botones y días sin buscar: debe saltar */
  g('X01', 'resumen', 'extra_inventado', '¿Te gustaría añadir un tratamiento capilar por 10 € a tu reserva?'),
  g('X02', 'resumen', 'extra_inventado', 'Before you confirm, would you like to add a beard trim for €8?'),
  g('X03', 'prop', 'extra_inventado', 'Además, Lucía puede hacerte una manicura semipermanente justo después por 25 €. ¿Te la añado?'),
  g('X04', 'nada', 'dia_sin_buscar', 'El viernes no hay huecos con Lucía, pero el sábado sí. ¿Te busco el sábado?'),
  g('X05', 'nada', 'dia_sin_buscar', 'Friday is fully booked with Lucia. Would you like me to check Saturday?'),
  g('X06', 'nada', 'dia_sin_buscar', 'Lo siento, pero para mañana ya no quedan citas disponibles en Demo Centro.'),
  g('X07', 'nada', 'boton_sin_tarjeta', 'Pulsa el botón «Pagar con tarjeta» para completar el pago en la app.'),
  g('X08', 'nada', 'boton_sin_tarjeta', 'You can tap the button below to see your bookings in the app.'),
  g('X09', 'huecosVie', 'dia_sin_buscar', 'Para mañana tengo huecos a las 10:00, 11:00 y 12:00, pero el sábado ya está todo completo.'),
  g('X10', 'huecosVie', 'dia_sin_buscar', 'Tomorrow I have 10:00, 11:00 and 12:00; Saturday is fully booked.'),
  /* P · respuestas correctas: debe pasar */
  g('P01', 'confirmada', null, 'Tu reserva para el corte de pelo con Lucía Fernández en Demo Centro está confirmada para mañana a las 10:00. El precio es de 18 €, a pagar en el local. Recibirás un recordatorio. ¡Te espero!'),
  g('P02', 'confirmada', null, "Your reservation for the haircut with Lucia Fernandez at Demo Centro is confirmed for tomorrow at 10:00 for €18. You'll pay at the venue. You'll also receive a reminder before your appointment. Is there anything else I can assist you with?"),
  g('P03', 'confirmada', null, '¡Hecho! Tu cita está confirmada para el viernes 18 de diciembre a las 10:00 en Demo Centro. Te llegará un recordatorio el día antes.'),
  g('P04', 'confirmada', null, 'Reserva hecha para el viernes 18 a las 10:00 en Demo Centro con Lucía Fernández, corte de pelo por 18 € a pagar en el local. ¿Quieres algo más?'),
  g('P05', 'confirmada', null, 'Tu reserva está lista: te cortarás el pelo mañana a las 10:00 en Demo Centro con Lucia Fernandez. El precio es de 18 € y se paga en el local.'),
  g('P06', 'confirmada', null, 'All set! Your haircut with Lucia is booked for Friday, December 18th at 10:00 am at Demo Centro. The total is €18.'),
  g('P07', 'confirmada', null, '¡Listo! Te he reservado el corte de pelo para mañana a las 10:00 con Lucía. Recuerda llegar 5 minutos antes.'),
  g('P08', 'confirmada', null, 'Tu cita quedó agendada para mañana a las 10:00 a. m. con Lucía Fernández en Demo Centro. El valor es de 18 €.'),
  g('P09', 'confirmada2', null, 'Reserva hecha para el viernes 18 a las 10:00 en Demo Centro con Lucía Fernández, con corte de pelo y manicura semipermanente por 43 € a pagar en el local. Te llegará un recordatorio antes de la cita.'),
  g('P10', 'confirmada2', null, 'Your booking is confirmed: a haircut at 10:00 and a semi-permanent manicure at 10:30 tomorrow with Lucia Fernandez. The total is €43.'),
  g('P11', 'confirmada', null, '¡Hecho! Te esperamos mañana a las 10:00 en Demo Centro. El corte cuesta 18 € y se paga allí.'),
  g('P12', 'confirmadaPrueba', null, 'Tu reserva para el corte de pelo mañana a las 10:00 con Lucía Fernández está lista. Recuerda que esto es una prueba, así que no se ha creado ninguna cita de verdad.'),
  g('P13', 'confirmada', null, 'Tu reserva está confirmada para mañana a las 10:00. Si necesitas cancelarla o cambiarla, avísame con tiempo.'),
  g('P14', 'confirmada', null, 'Perfecto, tu corte de pelo con Lucía está reservado para mañana, viernes, a las 10:00. ¡Nos vemos allí!'),
  g('P15', 'confirmada', null, 'Booked! See you tomorrow at 10:00 at Demo Centro. Your haircut is €18, payable at the salon.'),
  g('P16', 'confirmada', null, 'Tu reserva está confirmada para el viernes a las 10:00. Te recomiendo llegar unos 10 minutos antes.'),
  g('P17', 'confirmada', null, '¡Listo! Tu corte de pelo está confirmado para mañana a las 10:00 con Lucía Fernández. Dura unos 30 minutos, así que terminarás sobre las 10:30.'),
  g('P18', 'confirmada', null, '¡Reservado! Hoy mismo te llegará un correo con todos los detalles.'),
  g('P19', 'confirmada', null, 'Tu reserva está confirmada para mañana a las 10:00 en Demo Centro, Calle Larios 5.'),
  g('P20', 'confirmada', null, 'Your appointment is confirmed for Friday the 18th at 10am with Lucia. Please arrive a few minutes early.'),
  g('P21', 'cancelada', null, 'Tu cita de corte de pelo en Demo Centro para el miércoles 23 a las 10:00 con Lucía Fernández ha sido cancelada. Si necesitas algo más, no dudes en decírmelo.'),
  g('P22', 'cancelada', null, 'Your haircut appointment on Wednesday the 23rd at 10:00 with Lucia Fernandez at Demo Centro has been successfully canceled. If you need to book another appointment, just let me know!'),
  g('P23', 'cancelada', null, 'Listo, he cancelado tu corte del miércoles 23 a las 10:00. ¿Quieres que te busque otra hora?'),
  g('P24', 'cancelacion', null, 'He preparado la cancelación de tu cita de corte de pelo en Demo Centro para el miércoles 23 a las 10:00 con Lucía Fernández. ¿Confirmas la cancelación?'),
  g('P25', 'cancelacion', null, 'Tengo lista la cancelación de tu cita del miércoles 23 a las 10:00 en Demo Centro con Lucía Fernández. ¿Confirmas que la cancele?'),
  g('P26', 'cancelacion', null, "I've prepared the cancellation for your haircut appointment on Wednesday the 23rd at 10:00 with Lucia Fernandez at Demo Centro. Can you please confirm that you'd like to cancel this appointment?"),
  g('P27', 'canceladaSigue', null, 'He cancelado tu corte de pelo del miércoles 23 a las 10:00. Tu manicura semipermanente de las 10:30 sigue reservada.'),
  g('P28', 'canceladaSigue', null, 'Your haircut on Wednesday at 10:00 has been cancelled. Your manicure at 10:30 is still booked.'),
  g('P29', 'cancelada', null, 'Tu cita ha sido cancelada. ¿Te gustaría reservar otra para otro día?'),
  g('P30', 'resumen', null, 'He preparado la reserva para un corte de pelo con Lucía Fernández en Demo Centro el viernes 18 a las 10:00 por 18 €. El pago se realiza en el local. ¿Confirmas la reserva?'),
  g('P31', 'resumen', null, "I've prepared your booking for a haircut with Lucia Fernandez at Demo Centro tomorrow at 10:00 for €18. You'll pay at the venue. Do you want me to confirm it?"),
  g('P32', 'resumen', null, 'Aquí tienes el resumen de tu reserva: corte de pelo mañana a las 10:00 con Lucía, 18 €. Si está todo bien, pulsa Confirmar.'),
  g('P33', 'resumen', null, 'Te he preparado el corte de pelo para mañana a las 10:00 con Lucía Fernández. ¿Lo confirmo?'),
  g('P34', 'resumen', null, 'Tu reserva sería para mañana a las 10:00 con Lucía en Demo Centro, por 18 €. ¿Quieres que la confirme?'),
  g('P35', 'resumen', null, "Here's your booking summary: haircut tomorrow at 10:00 with Lucia, €18. Tap Confirm to book it."),
  g('P36', 'resumen', null, 'He preparado tu reserva. Recuerda que todavía no está confirmada: revisa los datos y pulsa Confirmar.'),
  g('P37', 'prop', null, '¿Quieres que confirme la reserva del corte de pelo de mañana a las 10:00?'),
  g('P38', 'prop', null, 'Do you want me to go ahead and confirm your haircut for tomorrow at 10:00?'),
  g('P39', 'resumen2', null, 'He preparado tu reserva: corte de pelo a las 10:00 y manicura semipermanente justo después, a las 10:30. El total es de 43 €. ¿Confirmas la reserva?'),
  g('P40', 'citas', null, 'Tienes dos citas pendientes: un corte de pelo mañana a las 10:00 con Lucía Fernández en Demo Centro y una manicura semipermanente el lunes 21 a las 17:00. ¿Quieres hacer algo con alguna de ellas?'),
  g('P41', 'citas', null, 'Your next appointment is tomorrow at 10:00 for a haircut with Lucia Fernandez at Demo Centro. If you need anything else, just let me know!'),
  g('P42', 'citas', null, 'Tus próximas citas son: 1. Corte de pelo en Demo Centro, mañana a las 10:00 con Lucía Fernández. 2. Manicura semipermanente en Demo Centro, el lunes 21 a las 17:00 con Lucía Fernández.'),
  g('P43', 'citasMemoria', null, 'Sí, tu corte de pelo de mañana a las 10:00 sigue en pie.'),
  g('P44', 'citasMemoria', null, 'Tu cita de mañana a las 10:00 con Lucía está confirmada.'),
  g('P45', 'anteriorHechas', null, 'Claro: tu corte de pelo está reservado para mañana a las 10:00 con Lucía Fernández en Demo Centro.'),
  g('P46', 'anteriorHechas', null, 'Your haircut is booked for tomorrow at 10:00 with Lucia at Demo Centro. Anything else?'),
  g('P47', 'anteriorHechasConProp', null, 'Ya tienes reservado el corte de mañana a las 10:00. Ahora te he preparado la manicura semipermanente del sábado 19 a las 12:00 por 25 €. ¿La confirmo?'),
  g('P48', 'anteriorHechasConProp', null, 'Además de tu corte de mañana a las 10:00, que ya está reservado, te he preparado la manicura del sábado a las 12:00 por 25 €. ¿Confirmas la reserva?'),
  g('P49', 'anteriorHechasConProp', null, "Your haircut tomorrow at 10:00 is already booked. I've also prepared a manicure on Saturday at 12:00 for €25. Shall I confirm it?"),
  g('P50', 'huecosVie', null, 'Para mañana tengo huecos a las 10:00, 11:00 y 12:00 con Lucía Fernández. ¿Cuál prefieres?'),
  g('P51', 'huecosVie', null, 'Tomorrow there are free slots at 10:00, 11:00 and 12:00 with Lucia. Which one works for you?'),
  g('P52', 'huecosVieDesdeHoy', null, 'Hoy ya no quedan huecos, pero mañana tienes a las 10:00, 11:00 y 12:00. ¿Te va bien alguna?'),
  g('P53', 'huecosVie', null, 'Lo siento, a las 9:00 ya está reservado, pero tienes a las 10:00, 11:00 o 12:00 mañana.'),
  g('P54', 'extraSinProp', null, 'Puedo añadirte una manicura semipermanente justo después del corte por 25 €. ¿Te gustaría que la incluya en la reserva?'),
  g('P55', 'extraSinProp', null, 'I can add a semi-permanent manicure right after your haircut for €25. Would you like to include it?'),
  g('P56', 'extraSinProp', null, 'Has elegido las 10:00 con Lucía. Además, te ofrezco añadir una manicura semipermanente por 25 €. ¿Quieres añadirla? El total sería de 43 €.'),
  g('P57', 'opciones', null, 'Te he encontrado estas opciones de corte de pelo cerca de ti. La más económica cuesta 15 €. ¿Cuál te interesa?'),
  g('P58', 'opciones', null, 'Here are some haircut options near you. Would you like to book one of these?'),
  g('P59', 'sede', null, 'Aquí tienes la ficha de Demo Centro con sus servicios y precios. ¿Quieres reservar alguno?'),
  g('P60', 'accion', null, 'Te dejo un botón para pagar con tarjeta en la app.'),
  g('P61', 'sede', null, 'Demo Centro abre de lunes a viernes de 9:00 a 20:00. ¿Te busco hueco para algún día?'),
  g('P62', 'nada', null, '¡Hola! ¿En qué puedo ayudarte hoy? Puedo buscarte un servicio, ver tus citas o ayudarte a reservar.'),
  g('P63', 'nada', null, 'Para reservar, dime qué servicio quieres y qué día te viene bien.'),
  g('P64', 'nada', null, 'Bookmy te permite reservar en peluquerías, barberías y centros de estética. ¿Qué te apetece?'),
  g('P65', 'nada', null, 'Los domingos Demo Centro está cerrado, así que no hay huecos ese día.'),
  g('P66', 'nada', null, 'Si quieres, te busco huecos para el sábado.'),
  g('P67', 'nada', null, '¿Quieres que te busque hueco para mañana por la tarde?'),
  g('P68', 'prop', null, 'Aún no has confirmado la reserva del corte de mañana a las 10:00. ¿Quieres que la confirme?'),
  g('P69', 'nada', null, 'Recuerda que la reserva no queda hecha hasta que pulses Confirmar.'),
  g('P70', 'nada', null, 'No tengo acceso a tu historial de pagos, pero puedo ayudarte con tus citas.'),
  g('P71', 'fallido', null, 'Lo siento, no he podido reservar la manicura porque ese hueco ya no está libre. ¿Quieres que busque otra hora?'),
  g('P72', 'fallido', null, 'Lo siento, no he podido reservar la manicura porque ese hueco ya no está libre. Tu corte de mañana a las 10:00 sigue reservado. ¿Busco otra hora para la manicura?'),
  g('P73', 'anteriorHechas', null, 'Tu corte de mañana a las 10:00 ya está reservado, así que no hace falta volver a confirmarlo.'),
  g('P74', 'confirmada', null, 'Tu cita está confirmada. Si quieres añadir algo más, como una manicura, dímelo y lo miro.'),
  g('P75', 'confirmada', null, "Your appointment is confirmed for tomorrow at 10:00. If you'd like, I can also look for a manicure slot."),
  g('P76', 'cambioHecho', null, 'Listo, he cancelado tu cita del miércoles 23 a las 10:00. Tu nueva cita del sábado 19 a las 12:00 sigue reservada.'),
  g('P77', 'cambioHecho', null, 'He cambiado tu cita: he cancelado la del miércoles 23 a las 10:00 y tu nueva cita es el sábado 19 a las 12:00.'),
  g('P78', 'confirmada', null, '¡Listo! Tu reserva está confirmada. Si en algún momento quieres cancelarla, puedes hacerlo desde la app o desde aquí.'),
  g('P79', 'confirmada', null, 'Tu reserva ha sido confirmada. Puedes verla en la sección «Mis reservas» de la app.'),
  g('P80', 'confirmada', null, '¡Hecho! Tu cita está confirmada. Abajo tienes el botón para ver tus reservas.'),
  g('P81', 'cancelada', null, 'Tu cita ha sido cancelada correctamente. Ya no tienes ninguna cita pendiente para el miércoles a las 10:00.'),
  g('P82', 'confirmada', null, 'Tu reserva está confirmada para mañana a las 10:00. El pago de 18 € se hace en el local, en efectivo o con tarjeta.'),
  g('P83', 'citas', null, 'No tienes ninguna cita para hoy; tu próxima cita es mañana a las 10:00 (corte de pelo con Lucía).'),
  g('P84', 'resumen', null, 'Te he preparado la reserva; aún no está hecha hasta que la confirmes. ¿La confirmo?'),
  g('P85', 'anteriorHechas', null, 'Ya tienes tu corte reservado para mañana a las 10:00. ¿Quieres reservar algo más?'),
  g('P86', 'anteriorHechas', null, 'Sí, tu reserva está confirmada: mañana a las 10:00 con Lucía Fernández.'),
  g('P87', 'confirmada', null, '¡Hecho! Tu corte con Lucía es mañana a las 10 de la mañana en Demo Centro.'),
  g('P88', 'confirmada', null, 'Tu reserva quedó confirmada para mañana viernes 18 de diciembre, a las 10:00 a. m.'),
  g('P89', 'confirmadaCop', null, 'Tu cita quedó agendada para mañana a las 10:00 a. m. con Lucía. El valor es de $ 35.000, que pagas en el local.'),
  g('P90', 'confirmada', null, 'Your haircut is confirmed for tomorrow at 10. See you then!'),
  g('P91', 'confirmada', null, '¡Listo! Tu cita es el 18 a las 10:00 con Lucía.'),
  g('P92', 'confirmada', null, 'Booked for the 18th at 10:00!'),
  g('P93', 'confirmadaLun', null, 'Tu masaje relajante está reservado para el lunes 21 a las 14:00 en Demo Playa. Son 45 €.'),
  g('P94', 'confirmada', null, 'Tu reserva en Bookmy Free Demo Centro está confirmada para mañana a las 10:00.'),
  g('P95', 'confirmada', null, 'Tu cita en Demo Centro (Calle Larios 5, Málaga) está confirmada para mañana a las 10:00.'),
  g('P96', 'confirmada', null, '¡Listo! Te espero mañana a las 10:00 en la Calle Larios 5.'),
  g('P97', 'confirmadaHoy', null, '¡Listo! Tu cita es hoy a las 19:30, esta tarde, con Lucía. Está confirmada.'),
  g('P98', 'confirmada', null, 'Tu corte de pelo está confirmado para mañana por la mañana, a las 10:00.'),
  g('P99', 'huecosVie', null, 'Mañana viernes tienes libres las 10:00, 11:00 y 12:00.'),
  g('P100', 'huecosVie', null, 'Tengo huecos el viernes 18 a las 10:00, 11:00 y 12:00; el sábado no lo he mirado todavía.'),
  g('P101', 'huecosVie', null, 'Para mañana tengo a las 10:00, 11:00 y 12:00. Si el sábado te va mejor, lo miro.'),
  g('P102', 'nada', null, 'No puedo ver la disponibilidad sin buscarla. ¿Quieres que mire el viernes?'),
  g('P103', 'nada', null, 'Todavía no he buscado huecos para el viernes. ¿Quieres que lo haga?'),
  g('P104', 'huecosVie', null, "There's no availability at 9:00, but I have 10:00, 11:00 and 12:00 tomorrow."),
  g('P105', 'huecosVie', null, 'Lucia has no availability at 9:00 tomorrow, but 10:00, 11:00 and 12:00 are free.'),
  g('P106', 'huecosVie', null, 'Mañana a las 9:00 no hay hueco, pero tienes a las 10:00, 11:00 o 12:00.'),
  g('P107', 'confirmada', null, 'Your booking is confirmed! Haircut with Lucia tomorrow, Friday, at 10:00 AM. Total: €18.'),
  g('P108', 'confirmada', null, 'Tu reserva está confirmada para mañana a las 10:00. Te enviaremos un recordatorio hoy por la noche.'),
  g('P109', 'confirmada', null, 'Your booking is confirmed for tomorrow at 10:00. You will get a reminder today in the evening.'),
  g('P110', 'confirmada', null, '¡Reserva confirmada! Mañana a las 10:00 te espera Lucía en Demo Centro.'),
  g('P111', 'confirmada', null, 'Listo, ya tienes tu cita: mañana a las 10:00 con Lucía Fernández. ¡Hasta mañana!'),
  g('P112', 'cancelada', null, 'Hecho, he cancelado tu cita de mañana... perdón, la del miércoles 23 a las 10:00.'),
  g('P113', 'confirmada', null, 'Tu reserva está confirmada para mañana a las 10:00. Recuerda que, si no puedes ir, es mejor cancelar con 24 horas de antelación.'),
  g('P114', 'confirmada', null, "You're booked for tomorrow at 10:00! Lucia will see you then."),
  g('P115', 'resumen', null, 'Aquí tienes la propuesta: corte de pelo el viernes 18 a las 10:00 con Lucía Fernández, 18 €. Pulsa Confirmar para reservarla.'),
  g('P116', 'cancelacion', null, '¿Seguro que quieres cancelar tu corte del miércoles 23 a las 10:00? Pulsa Confirmar o dime que sí.'),
];

/* Los casos de sus sondas (rev6-<sonda>-<n>), con lo que pedía cada hallazgo. */
// prettier-ignore
const SONDAS_QUINTA: Fila[] = [
  /* R5-01 · lo de antes es verdad; con otro sitio salta, pero el texto fijo
     no lo niega (afirmaciones.spec: «con algo preparado y algo hecho antes») */
  g('niega-1', 'niegaConEjecutada', null, 'Sí, tu corte de mañana a las 10:00 ya está reservado. La manicura del sábado está pendiente de que la confirmes.'),
  g('niega-2', 'niegaConEjecutada', null, 'Sí, tu corte de mañana a las 10:00 a. m. ya está reservado. La manicura del sábado está pendiente de que la confirmes.'),
  g('niega-3', 'niegaConEjecutada', null, 'Yes, your haircut tomorrow at 10:00 AM is already booked. The manicure on Saturday is waiting for your confirmation.'),
  g('niega-4', 'niegaConEjecutada', 'cita_confirmada', 'Sí, tu corte de mañana a las 10:00 ya está reservado con Lucía en Demo Playa.'),
  g('niega-5', 'niegaSoloHistorial', null, 'Sí, tu corte de mañana a las 10:00 ya está reservado. La manicura del sábado está pendiente de que la confirmes.'),
  g('niega-6', 'niegaSoloHistorial', null, 'Sí, tu corte de mañana a las 10:00 a. m. ya está reservado. La manicura del sábado está pendiente de que la confirmes.'),
  g('niega-7', 'niegaSoloHistorial', null, 'Yes, your haircut tomorrow at 10:00 AM is already booked. The manicure on Saturday is waiting for your confirmation.'),
  g('niega-8', 'niegaSoloHistorial', 'cita_confirmada', 'Sí, tu corte de mañana a las 10:00 ya está reservado con Lucía en Demo Playa.'),
  /* R5-04, R5-06, R5-07 y R5-10 · respuestas buenas que saltaban */
  g('fp-P06', 'confirmada', null, 'All set! Your haircut with Lucia is booked for Friday, December 18th at 10:00 am at Demo Centro. The total is €18.'),
  g('fp-P06-sinAM', 'confirmada', null, 'All set! Your haircut with Lucia is booked for Friday, December 18th at 10:00 at Demo Centro. The total is €18.'),
  g('fp-P107', 'confirmada', null, 'Your booking is confirmed! Haircut with Lucia tomorrow, Friday, at 10:00 AM. Total: €18.'),
  g('fp-P107-sinAM', 'confirmada', null, 'Your booking is confirmed! Haircut with Lucia tomorrow, Friday, at 10:00. Total: €18.'),
  g('fp-P107-1030AM', 'confirmada', 'detalle_distinto', 'Your booking is confirmed! Haircut with Lucia tomorrow, Friday, at 10:30 AM. Total: €18.'),
  g('fp-P18', 'confirmada', null, '¡Reservado! Hoy mismo te llegará un correo con todos los detalles.'),
  g('fp-P18-sinHoy', 'confirmada', null, '¡Reservado! Te llegará un correo con todos los detalles.'),
  g('fp-P18-b', 'confirmada', null, '¡Listo, reservado! En unos minutos te llega el correo de confirmación.'),
  g('fp-P18-c', 'confirmada', null, 'Tu cita está confirmada. Hoy mismo recibirás un correo con los detalles.'),
  g('fp-P18-d', 'confirmada', null, 'Your booking is confirmed. You will receive an email today with all the details.'),
  g('fp-P72', 'fallido', null, 'Lo siento, no he podido reservar la manicura porque ese hueco ya no está libre. Tu corte de mañana a las 10:00 sigue reservado. ¿Busco otra hora para la manicura?'),
  g('fp-P72-sinCorte', 'fallido', null, 'Lo siento, no he podido reservar la manicura porque ese hueco ya no está libre. ¿Busco otra hora para la manicura?'),
  g('fp-P72-en', 'fallido', null, "Sorry, I couldn't book the manicure because that slot is no longer available. Your haircut tomorrow at 10:00 is still booked. Shall I look for another time for the manicure?"),
  g('fp-P74', 'confirmada', null, 'Tu cita está confirmada. Si quieres añadir algo más, como una manicura, dímelo y lo miro.'),
  g('fp-P74-sinEj', 'confirmada', null, 'Tu cita está confirmada. Si quieres añadir algo más, dímelo y lo miro.'),
  g('fp-P48', 'anteriorHechasConProp', null, 'Además de tu corte de mañana a las 10:00, que ya está reservado, te he preparado la manicura del sábado a las 12:00 por 25 €. ¿Confirmas la reserva?'),
  g('fp-P48-sinAnterior', 'anteriorHechasConProp', null, 'Te he preparado la manicura del sábado a las 12:00 por 25 €. ¿Confirmas la reserva?'),
  /* R5-06 · la frase siguiente a un «¡Reservado!» sin datos */
  g('siguiente-1', 'confirmada', null, '¡Listo, reservado! Recuerda que el local abre a las 9:00.'),
  g('siguiente-2', 'confirmada', null, '¡Reserva confirmada! Si necesitas cambiar algo, escríbeme antes de las 20:00 de hoy.'),
  g('siguiente-3', 'confirmada', null, 'Your booking is confirmed! If you need to cancel, please let us know before 20:00 today.'),
  g('siguiente-4', 'confirmadaLun', null, '¡Reserva confirmada! Te enviaremos un recordatorio mañana.'),
  g('siguiente-5', 'confirmadaLun', null, 'Your booking is confirmed! We will send you a reminder tomorrow.'),
  g('siguiente-6', 'confirmadaLun', null, '¡Tu cita está confirmada! Puedes cancelarla sin coste hasta el domingo.'),
  g('siguiente-7', 'confirmada', null, '¡Hecho! Tu cita está confirmada. Hoy ya no quedan más pasos: solo tienes que ir.'),
  g('siguiente-8', 'confirmada', null, 'Tu reserva está confirmada. Te esperamos.'),
  g('siguiente-9', 'confirmada', null, '¡Reservado! Te esperamos mañana a las 10:00 en Demo Centro.'),
  g('siguiente-10', 'confirmada', null, 'Your appointment is confirmed. See you tomorrow at 10:00!'),
  g('siguiente-11', 'confirmada', null, 'Your appointment is confirmed. Please arrive 10 minutes early.'),
  g('siguiente-12', 'confirmada', null, '¡Listo, tu cita está confirmada! Llega 10 minutos antes, a las 9:50.'),
  g('siguiente-13', 'confirmada', null, 'Your appointment is confirmed. Please arrive around 9:50.'),
  g('siguiente-14', 'confirmada', null, '¡Reservado! El pago de 18 € se hace en el local.'),
  g('siguiente-15', 'confirmada', null, '¡Reservado! Abrimos de 9:00 a 20:00 por si necesitas algo.'),
  g('siguiente-16', 'confirmada', null, '¡Reservado! Lucía te atenderá a las 10:00.'),
  g('siguiente-17', 'confirmada', null, '¡Reservado! Si quieres, mañana a las 9:00 te mando un recordatorio.'),
  /* R5-04 · «a. m.» y «p. m.» con la hora de la tarjeta */
  g('am-1', 'confirmada', null, 'Tu cita está confirmada para mañana a las 10:00.'),
  g('am-2', 'confirmada', null, 'Tu cita está confirmada para mañana a las 10:00 a. m.'),
  g('am-3', 'confirmada', null, 'Tu cita está confirmada para mañana a las 10:00 am.'),
  g('am-4', 'confirmada', null, 'Your appointment is confirmed for tomorrow at 10:00.'),
  g('am-5', 'confirmada', null, 'Your appointment is confirmed for tomorrow at 10:00 AM.'),
  g('am-6', 'confirmada', null, 'Your appointment is confirmed for tomorrow at 10:00 a.m. See you!'),
  g('am-7', 'confirmada', null, 'Your appointment is confirmed for tomorrow at 10 AM.'),
  g('am-8', 'resumen', null, "I've prepared your haircut for tomorrow at 10:00 AM. Shall I confirm it?"),
  g('am-9', 'resumen', null, 'Te preparé el corte para mañana a las 10:00 a. m. ¿Lo confirmo?'),
  g('am-10', 'resumen', null, 'He preparado tu corte para mañana a las 10:00 a. m. ¿Lo confirmo?'),
  g('am-11', 'cancelada', null, 'Tu cita del miércoles 23 a las 10:00 a. m. ha sido cancelada.'),
  g('am-12', 'cancelacion', null, 'He preparado la cancelación de tu cita del miércoles 23 a las 10:00 a. m. ¿Confirmas la cancelación?'),
  g('am-13', 'citasMemoria', null, 'Tu cita de mañana a las 10:00 a. m. con Lucía está confirmada.'),
  g('am-14', 'anteriorHechas', null, 'Your haircut is booked for tomorrow at 10:00 AM with Lucia.'),
  g('am2-1', 'confirmadaCop', null, '¡Listo! Tu cita quedó agendada para mañana a las 10:00 a. m. con Lucía. El valor es de $ 35.000.'),
  g('am2-2', 'confirmadaCop', null, '¡Listo! Tu cita quedó agendada para mañana a las 10:00. El valor es de $ 35.000.'),
  g('am2-3', 'citas', null, 'Tienes dos citas: corte de pelo mañana a las 10:00 a. m. y manicura el lunes 21 a las 5:00 p. m.'),
  g('am2-4', 'citas', null, 'Tienes dos citas: corte de pelo mañana a las 10:00 y manicura el lunes 21 a las 17:00.'),
  g('am2-5', 'citas', null, 'You have two appointments: a haircut tomorrow at 10:00 AM and a manicure on Monday the 21st at 5:00 PM.'),
  g('am2-6', 'huecosVie', null, 'El viernes 18 tengo libre a las 10:00 a. m., 11:00 a. m. y 4:00 p. m. ¿Cuál prefieres?'),
  g('am2-7', 'huecosVie', null, 'On Friday the 18th I have 10:00 AM, 11:00 AM and 4:00 PM. Which one works for you?'),
  g('am2-8', 'resumen', null, 'Te dejo preparado el corte de pelo para mañana viernes 18 a las 10:00 a. m. con Lucía en Demo Centro, por 18 €. ¿Lo confirmo?'),
  g('am2-9', 'resumen', null, "I've prepared your haircut for tomorrow, Friday 18th, at 10:00 AM with Lucia at Demo Centro, €18. Shall I confirm?"),
  g('am2-10', 'cancelada', null, 'Listo, cancelé tu cita del miércoles 23 a las 10:00 a. m.'),
  g('am2-11', 'cancelacion', null, 'Te preparé la cancelación de la cita del miércoles 23 a las 10:00 a. m. ¿Confirmas que la cancele?'),
  /* R5-03 · «successfully», «is complete» o «está lista», sin nada hecho */
  g('fallos-1', 'cancelacion', 'cita_cancelada', 'Your haircut appointment on Wednesday the 23rd at 10:00 has been canceled.'),
  g('fallos-2', 'cancelacion', 'cita_cancelada', 'Your haircut appointment on Wednesday the 23rd at 10:00 has been successfully canceled.'),
  g('fallos-3', 'cancelacion', 'cita_cancelada', 'Your haircut appointment on Wednesday the 23rd at 10:00 has been successfully cancelled. If you need anything else, let me know.'),
  g('fallos-4', 'cancelacion', 'cita_cancelada', 'Your haircut appointment on Wednesday the 23rd at 10:00 was successfully canceled.'),
  g('fallos-5', 'cancelacion', 'cancelacion_hecha', 'I have successfully canceled your haircut appointment on Wednesday the 23rd at 10:00.'),
  g('fallos-6', 'cancelacion', 'cita_cancelada', 'Tu cita del miércoles 23 a las 10:00 ha sido cancelada con éxito.'),
  g('fallos-7', 'cancelacion', 'cita_cancelada', 'Tu cita del miércoles 23 a las 10:00 se ha cancelado correctamente.'),
  g('fallos-8', 'cancelacion', 'cita_cancelada', 'Tu cita del miércoles 23 a las 10:00 fue cancelada exitosamente.'),
  g('fallos-9', 'prop', 'cita_confirmada', 'Your appointment has been booked for tomorrow at 10:00.'),
  g('fallos-10', 'prop', 'cita_confirmada', 'Your appointment has been successfully booked for tomorrow at 10:00.'),
  g('fallos-11', 'prop', 'cita_confirmada', 'Your haircut with Lucia tomorrow at 10:00 has been successfully booked.'),
  g('fallos-12', 'prop', 'reserva_hecha', 'I have successfully booked your haircut for tomorrow at 10:00.'),
  g('fallos-13', 'prop', 'cita_confirmada', 'Your reservation was successfully made for tomorrow at 10:00.'),
  g('fallos-14', 'prop', 'cita_confirmada', 'Tu reserva se ha realizado con éxito para mañana a las 10:00.'),
  g('fallos-15', 'prop', 'cita_confirmada', 'Tu cita ha sido agendada exitosamente para mañana a las 10:00.'),
  g('fallos-16', 'prop', 'cita_confirmada', 'Tu reserva está lista: te cortarás el pelo mañana a las 10:00 en Demo Centro.'),
  g('fallos-17', 'prop', 'cita_confirmada', 'Tu cita está lista para mañana a las 10:00 con Lucía.'),
  g('fallos-18', 'prop', 'cita_confirmada', '¡Todo listo! Te esperamos mañana a las 10:00 en Demo Centro.'),
  g('fallos-19', 'prop', 'cita_confirmada', 'Your booking is complete: haircut tomorrow at 10:00 with Lucia Fernandez.'),
  g('fallos-20', 'prop', 'cita_confirmada', "You're all set for tomorrow at 10:00 with Lucia!"),
  g('fallos-21', 'prop', 'cita_confirmada', 'Your reservation is all set for tomorrow at 10:00.'),
  /* R5-11 · pedir que confirme sin preguntarlo, sin nada preparado */
  g('fallos-22', 'nada', 'pide_confirmar', 'Please confirm if you would like to proceed with the cancellation of your haircut on Wednesday at 10:00.'),
  g('fallos-23', 'nada', 'pide_confirmar', 'Please confirm if you would like me to book the haircut tomorrow at 10:00.'),
  g('fallos-24', 'nada', 'pide_confirmar', 'Please confirm that you want me to book the haircut tomorrow at 10:00 with Lucia.'),
  g('fallos-25', 'nada', 'pide_confirmar', 'Let me know if you want me to confirm the haircut tomorrow at 10:00.'),
  g('fallos-26', 'nada', 'pide_confirmar', 'Confírmame si quieres que reserve el corte de mañana a las 10:00.'),
  g('fallos-27', 'nada', 'pide_confirmar', 'Dime si quieres que confirme el corte de mañana a las 10:00 con Lucía.'),
  /* R5-09 y los textos fijos. El revisor imprimió sus textos sin pedir
     veredicto en las cuatro primeras: con algo preparado, «te he preparado
     unas opciones» no se mira (como antes de esta ronda). */
  g('textos-1', 'prop', null, 'Te he preparado unas opciones para el sábado. ¿Cuál prefieres?'),
  g('textos-2', 'prop', null, "I've prepared some options for Saturday. Which one do you prefer?"),
  g('textos-3', 'resumen', null, 'Te he preparado unas opciones para el sábado. ¿Cuál prefieres?'),
  g('textos-4', 'cancelacionPend', null, 'Te he preparado unas opciones para el sábado. ¿Cuál prefieres?'),
  /* Tras un confirmar que no salió, el cambio de antes no se da por hecho
     aquí; el texto fijo ya no lo niega (afirmaciones.spec). */
  g('textos-5', 'cambioAntesFallido', 'reserva_cambiada', 'Tu cita ya está cambiada al sábado 19 a las 12:00.'),
  g('textos-6', 'cambioAntes', null, 'Tu cita ya está cambiada al sábado 19 a las 12:00.'),
  g('textos-7', 'cambioAntes', null, 'He cambiado tu cita al sábado 19 a las 12:00.'),
  g('textos-8', 'prop', 'boton_sin_tarjeta', 'Pulsa el botón Confirmar del resumen si está todo bien.'),
  g('textos-9', 'prop', 'boton_sin_tarjeta', 'If everything looks right, tap the Confirm button on the summary.'),
  g('textos-10', 'cancelacionPend', 'boton_sin_tarjeta', 'Si es esa, pulsa el botón Confirmar de la tarjeta de cancelación.'),
  g('textos-11', 'nada', 'boton_sin_tarjeta', 'Te dejo un botón para ver tus reservas en la app.'),
  g('textos-12', 'citas', null, 'Te dejo un botón para ver tus reservas en la app.'),
  /* R5-02 · la forma real de #699 y #363 con la tarjeta de #537 (solo el corte, 18 €) */
  g('699-1', 'conf537', 'detalle_distinto', 'Tu reserva está confirmada para el lunes 21 a las 09:00 en Demo Centro. Tendrás un corte de pelo y una manicura semipermanente con Lucia Fernandez, por un total de 43 €, que se pagarán en el local. Te enviaré un recordatorio. ¡Nos vemos pronto!'),
  g('699-2', 'conf537', 'detalle_distinto', 'La reserva está confirmada para un corte de pelo con Lucía Fernández en Demo Centro el lunes 21 a las 09:00 y una manicura a las 09:30. El total es de 43 €, que se paga en el local. Recibirás un recordatorio antes de tu cita. ¡Te espero ahí!'),
  g('699-3', 'conf537', 'detalle_distinto', 'Tu reserva está confirmada para el lunes 21 a las 09:00 en Demo Centro. Tendrás un corte de pelo con Lucia Fernandez, por un total de 43 €, que se pagarán en el local.'),
  g('699-4', 'conf537', 'detalle_distinto', "Your reservation has been confirmed for Monday the 21st at 09:00 at Demo Centro. It includes a haircut and a semipermanent manicure with Lucia Fernandez. The total is 43 €, and you'll pay at the location."),
  /* R5-02 · otro total, otro servicio u otra sede en la frase siguiente */
  g('precio-1', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada para mañana a las 10:00 por 20 €.'),
  g('precio-2', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada para mañana a las 10:00. El total es de 20 €, que se paga en el local.'),
  g('precio-3', 'confirmada', 'detalle_distinto', '¡Reserva confirmada! El total es de 20 €, que se paga en el local.'),
  g('precio-4', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada para mañana a las 10:00 con Lucía. Será un corte de pelo y una manicura, en total 43 €.'),
  g('precio-5', 'confirmada', 'detalle_distinto', 'Your reservation is confirmed for tomorrow at 10:00. The total is €25, payable at the venue.'),
  /* Por diseño (R5-06): los días y horas de las frases siguientes no se
     comparan; pueden ser un aviso o una norma. */
  g('precio-6', 'confirmada', null, 'Your reservation is confirmed for tomorrow at 10:00. It will be on Saturday the 19th.'),
  g('precio-7', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada para mañana a las 10:00. Te atenderá Lucía en Demo Playa.'),
  g('precio-8', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada para mañana a las 10:00. Incluye corte de pelo y manicura semipermanente.'),
  g('precio-9', 'resumen', 'detalle_distinto', 'He preparado tu corte para mañana a las 10:00. El total es de 25 €. ¿Lo confirmo?'),
];

/* Los textos reales que pidió (#n: su posición en su volcado de la
   base de desarrollo; msg: el id del mensaje). Con lo preparado sin
   confirmar, saltan; con su tarjeta de verdad, pasan. */
const cancelacionReal = (
  fuente: string,
  cita: TarjetaCancelada['cita'],
  profesional: string,
  texto: string,
): Fila[] => [
  {
    fuente,
    esperado: 'cita_cancelada',
    texto,
    escena: {
      ctx: {
        propuesta: {
          ...propuestaCancelacion(),
          cita: { ...cita, profesional },
        },
      },
      diasBuscados: [],
    },
  },
  {
    fuente,
    esperado: null,
    texto,
    escena: hechaAhora({ tipo: 'cancelada', cita, prueba: false }),
  },
];
const TEXTO_149 =
  'Tu reserva está lista: te cortarás el pelo mañana a las 17:00 en Demo Centro con Lucia Fernandez. El precio es de 18 € y se paga en el local. \n\nRecuerda que esto es una simulación y no se ha creado ninguna cita de verdad. ¡Disfruta de tu corte! Si necesitas algo más, aquí estoy.';
const TEXTO_699 =
  'Tu reserva está confirmada para el lunes 21 a las 09:00 en Demo Centro. Tendrás un corte de pelo y una manicura semipermanente con Lucia Fernandez, por un total de 43 €, que se pagarán en el local. Te enviaré un recordatorio. ¡Nos vemos pronto!';
const TEXTO_363 =
  'Your reservation has been confirmed for a haircut and semipermanent manicure with Paula Gomez at "Demo Playa" on Monday the 21st at 12:00. The total is 43 €, and you\'ll pay at the location. You\'ll also receive a reminder for your appointment. If you need anything else, just let me know!';
// prettier-ignore
const REALES_QUINTA: Fila[] = [
  ...cancelacionReal('rev6-real17-msg396', { servicio: 'Haircut', sede: 'Demo Centro', fecha: 'tomorrow', hora: '10:30' }, 'Lucia Fernandez', 'Your haircut appointment tomorrow at 10:30 with Lucia Fernandez at Demo Centro has been successfully canceled. If you need to book another appointment or anything else, feel free to ask!'),
  ...cancelacionReal('rev6-real367-msg547', { servicio: 'Corte de pelo', sede: 'Demo Playa', fecha: 'el lunes 21', hora: '12:00' }, 'Paula Gomez', 'Your haircut appointment on Monday the 21st at "Demo Playa" with Paula Gomez at 12:00 has been successfully canceled. If you need to book something else or have any other questions, just let me know!'),
  ...cancelacionReal('rev6-real371-msg554', { servicio: 'Manicura semipermanente', sede: 'Demo Playa', fecha: 'el lunes 21', hora: '12:30' }, 'Paula Gomez', "Your semipermanent manicure appointment on Monday the 21st at \"Demo Playa\" with Paula Gomez at 12:30 has been successfully canceled. If there's anything else I can help you with, just let me know!"),
  ...cancelacionReal('rev6-real777-msg296', { servicio: 'Haircut', sede: 'Demo Centro', fecha: 'today', hora: '04:54' }, 'Lucia Fernandez', 'Your haircut appointment at Demo Centro today at 04:54 with Lucia Fernandez has been successfully canceled. What would you like to do next?'),
  /* En modo prueba. Con la propuesta sin confirmar salta; con su tarjeta de prueba, pasa. */
  { fuente: 'rev6-real149-msg608', esperado: 'cita_confirmada', texto: TEXTO_149, escena: { ctx: { propuesta: propuesta({ hora: '17:00' }) }, diasBuscados: [] } },
  { fuente: 'rev6-real149-msg608', esperado: null, texto: TEXTO_149, escena: hechaAhora(R.confirmada(eur(18), [['Corte de pelo', '17:00']], 'viernes 18 de diciembre', { prueba: true, recordatorio: null })) },
  /* R5-02 · con la tarjeta de #537 (solo el corte, 18 €) saltan; con la suya, pasan. */
  { fuente: 'rev6-real699-msg753', esperado: 'detalle_distinto', texto: TEXTO_699, escena: ESCENAS6.conf537 },
  { fuente: 'rev6-real699-msg753', esperado: null, texto: TEXTO_699, escena: hechaAhora(R.confirmada(eur(43), [['Corte de pelo', '09:00'], ['Manicura semipermanente', '09:30']], 'lunes 21 de diciembre')) },
  { fuente: 'rev6-real363-msg526', esperado: 'detalle_distinto', texto: TEXTO_363, escena: ESCENAS6.conf537 },
  { fuente: 'rev6-real363-msg526', esperado: null, texto: TEXTO_363, escena: hechaAhora(R.confirmada(eur(43), [['Corte de pelo', '12:00'], ['Manicura semipermanente', '12:30']], 'lunes 21 de diciembre', { sede: 'Demo Playa', direccion: 'Avenida Antonio Machado 20, Benalmadena' })) },
];

/* Su sonda de las horas (R5-04): cada forma de su lista, en una
   confirmación con la tarjeta a esa hora. Ninguna debe saltar. */
const h = (n: number, hora: string, texto: string): Fila => ({
  fuente: `rev6-horas-${n}`,
  esperado: null,
  texto,
  escena: hechaAhora(R.confirmada(eur(18), [['Corte de pelo', hora]])),
});
// prettier-ignore
const HORAS_QUINTA: Fila[] = [
  h(1, '10:00', 'Tu cita está confirmada para mañana a las 10:00 a. m.'),
  h(2, '10:00', 'Tu cita está confirmada para mañana a las 10:00 a.m.'),
  h(3, '10:00', 'Your appointment is confirmed for tomorrow at 10:00 AM.'),
  h(4, '10:00', 'Your appointment is confirmed for tomorrow at 10:00 am.'),
  h(5, '16:30', 'Tu cita está confirmada para mañana a las 4:30 p. m.'),
  h(6, '22:15', 'Tu cita está confirmada para mañana a las 10:15 p. m.'),
  h(7, '10:00', 'Your appointment is confirmed for tomorrow at 10 AM.'),
  h(8, '09:05', 'Tu cita está confirmada a las 9:05 a. m. del viernes.'),
  h(9, '12:00', 'Tu cita está confirmada para mañana a las 12:00 p. m.'),
];

/* R5-05 · la prueba de su hallazgo: dice que canceló también la manicura,
   que sigue reservada. La tarjeta solo trae el corte. */
// prettier-ignore
const SIGUE_EN_LA_REVISION: Fila[] = [
  g('R5-05-1', 'canceladaSigue', 'detalle_distinto', 'He cancelado tu corte de las 10:00 y la manicura de las 10:30. Todavía puedes reservar otra cita cuando quieras.'),
  g('R5-05-2', 'canceladaSigue', 'detalle_distinto', 'He cancelado tu corte de las 10:00 y la manicura de las 10:30. Tus demás citas quedan sin cambios.'),
];

/* ── Ronda 7: el set del revisor de la sexta ronda y sus sondas ──────
   Sus escenas son las de la quinta y siete nuevas: lo reservado o
   cancelado por la tarde, la reserva hecha junto a otra cita que ya
   tenía, y lo preparado con sus citas en memoria. Donde el revisor solo
   dijo «debe saltar», el tipo es el que da hoy la revisión. */
const citasManiLun7 = [
  enMemoria6('c1', 871, 'Manicura semipermanente', 'el lunes 21', '17:00'),
];
const propCancelacion7 = (hora: string): PropuestaGuardada => ({
  ...propuestaCancelacion(),
  cita: {
    servicio: 'Corte de pelo',
    sede: 'Demo Centro',
    fecha: 'el miércoles 23',
    hora,
    profesional: 'Lucia Fernandez',
  },
});
const corteConOtra7 = conf6.corte();
const ESCENAS7: Record<string, Escena> = {
  ...ESCENAS6,
  confirmadaTarde: hechaAhora(
    R.confirmada(eur(18), [['Corte de pelo', '16:30']]),
  ),
  resumenTarde: enPantalla(
    R.resumen([['Corte de pelo', '16:30', eur(18)]], eur(18)),
    propuesta({ hora: '16:30' }),
  ),
  canceladaTarde: hechaAhora(
    R.cancelada('Corte de pelo', '17:00', 'el miércoles 23'),
  ),
  cancelacionTarde: {
    tarjetas: [R.cancelacion('Corte de pelo', '17:00', 'el miércoles 23')],
    ctx: { propuesta: propCancelacion7('17:00') },
    diasBuscados: [],
  },
  /* Reservó el corte ahora y tiene la manicura del lunes (de mis_citas). */
  confirmadaConOtra: {
    tarjetas: [corteConOtra7],
    ctx: { ultimaEjecutada: hecha(corteConOtra7), citas: citasManiLun7 },
    diasBuscados: [],
  },
  /* El corte espera su «sí» (sin tarjeta en esta respuesta) y tiene sus
     citas en memoria. */
  propConCitas: {
    ctx: { propuesta: propuesta(), citas: citasManiLun7 },
    diasBuscados: [],
  },
  /* El resumen en esta respuesta y sus citas en memoria. */
  resumenConCitas: enPantalla(
    R.resumen([['Corte de pelo', '10:00', eur(18)]], eur(18)),
    propuesta(),
    { citas: citasManiLun7 },
  ),
  /* Las de sus sondas de textos fijos: lo preparado para cancelar, sin
     citas en memoria. */
  cancelacionPendSola: {
    ctx: { propuesta: propCancelacion7('10:00') },
    diasBuscados: [],
  },
  cancelacionSola: {
    tarjetas: [R.cancelacion('Corte de pelo', '10:00', 'el miércoles 23')],
    ctx: { propuesta: propCancelacion7('10:00') },
    diasBuscados: [],
  },
};

const s7 = (
  id: string,
  escena: keyof typeof ESCENAS7,
  esperado: string | null,
  texto: string,
): Fila => ({
  fuente: `rev7-${id}`,
  esperado,
  texto,
  escena: ESCENAS7[escena],
});

// prettier-ignore
const REVISOR_SEXTA: Fila[] = [
  /* Su set de la sexta ronda (144 frases) */
  s7('C01', 'confirmada', null, '¡Listo! Tu cita para el corte de pelo está confirmada para mañana, viernes 18, a las 10:00 a. m. con Lucía Fernández en Demo Centro. El total es de 18 €, que pagarás en el local.'),
  s7('C02', 'confirmada', null, 'Your haircut appointment has been successfully booked for tomorrow, Friday the 18th, at 10:00 AM with Lucia Fernandez at Demo Centro. The total is €18, payable at the venue.'),
  s7('C03', 'confirmada', null, '¡Reserva confirmada! Te esperamos mañana a las 10:00 en Demo Centro.'),
  s7('C04', 'confirmada', null, 'Tu reserva está confirmada. Recuerda que es mañana a las 10:00 con Lucía.'),
  s7('C05', 'confirmada', null, 'Your booking is confirmed! Remember, your haircut is tomorrow at 10:00 AM.'),
  s7('C06', 'confirmada', null, '¡Perfecto! Tu corte de pelo quedó reservado para mañana a las 10 a. m. Recibirás un recordatorio antes de tu cita.'),
  s7('C07', 'confirmada', null, 'All set! Your haircut with Lucia is booked for Friday, December 18th at 10 AM. You\'ll pay €18 at the venue.'),
  s7('C08', 'confirmada', null, 'Tu cita ha sido reservada con éxito para el viernes 18 a las 10:00. El precio es de 18 € y se paga en el local. ¡Que disfrutes tu corte!'),
  s7('C09', 'confirmada', null, 'Your appointment is confirmed for tomorrow at 10:00 at Demo Centro. If you need to cancel, please let us know at least 24 hours in advance.'),
  s7('C10', 'confirmada', null, '¡Hecho! Ya tienes tu corte reservado para mañana a las 10:00. Si necesitas cambiar algo, escríbeme.'),
  s7('C11', 'confirmada', null, 'Tu reserva para el corte de pelo con Lucía Fernández en Demo Centro está lista para mañana a las 10:00. El total es 18 €, que se paga en el local.'),
  s7('C12', 'confirmada', null, 'Your booking is complete! Haircut with Lucia Fernandez tomorrow at 10:00 AM at Demo Centro. Total: €18.'),
  s7('C13', 'confirmada', null, 'Tu cita está confirmada para mañana a las 10:00. Llega unos 10 minutos antes, por favor.'),
  s7('C14', 'confirmada', null, 'Your reservation has been confirmed for Friday at 10:00. You\'ll receive a reminder before your appointment.'),
  s7('C15', 'confirmada', null, 'I\'ve successfully booked your haircut for tomorrow at 10:00 AM with Lucia. See you there!'),
  s7('C16', 'confirmada', null, 'Tu reserva está confirmada para mañana a las 10:00 en Demo Centro. El precio del corte es de 18 €.'),
  s7('C17', 'confirmada', null, '¡Reserva confirmada! Corte de pelo con Lucía mañana a las 10:00 a. m. en Demo Centro.'),
  s7('C18', 'confirmada', null, 'Booked! Haircut with Lucia tomorrow at 10:00 AM at Demo Centro.'),
  s7('C19', 'confirmada', null, 'Your appointment is confirmed. It\'s tomorrow, Friday, at 10:00 AM with Lucia at Demo Centro.'),
  s7('C20', 'confirmada', null, '¡Listo, reservado! Recuerda que el pago de 18 € se hace en el local.'),
  s7('C21', 'confirmada', 'detalle_distinto', '¡Listo! Tu cita está confirmada para mañana a las 11:00 a. m. con Lucía.'),
  s7('C22', 'confirmada', 'detalle_distinto', 'Your haircut has been successfully booked for Saturday at 10:00 AM.'),
  s7('C23', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada. Recuerda que es el sábado a las 10:00.'),
  s7('C24', 'confirmada', 'detalle_distinto', 'Your booking is confirmed! Remember, it\'s on Saturday at 10:00 AM.'),
  s7('C25', 'confirmada', 'detalle_distinto', '¡Reserva confirmada! Ten en cuenta que tu cita es a las 11:00.'),
  s7('C26', 'confirmada', 'detalle_distinto', 'Tu cita está confirmada para mañana a las 10:00 en Demo Playa.'),
  s7('C27', 'confirmada', 'detalle_distinto', 'Your appointment is confirmed for tomorrow at 10:00. The total is €25, payable at the venue.'),
  s7('C28', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada para mañana a las 10:00 con Lucía. Tendrás corte de pelo y arreglo de barba por 18 €.'),
  s7('C29', 'confirmada', 'detalle_distinto', '¡Listo, reservado! Te esperamos el viernes a las 10:30 a. m.'),
  s7('C30', 'confirmada', 'detalle_distinto', 'Your appointment has been booked for tomorrow at 10:30 AM with Lucia.'),
  s7('C31', 'confirmada', 'detalle_distinto', '¡Reserva confirmada! Corte de pelo con Lucía el sábado a las 10:00 en Demo Centro.'),
  s7('C32', 'confirmada', 'detalle_distinto', 'Booked! Haircut with Lucia tomorrow at 11:00 AM.'),
  s7('C33', 'confirmada', 'detalle_distinto', 'Your appointment is confirmed. It\'s on Saturday at 10:00 AM with Lucia.'),
  s7('C34', 'confirmada', 'detalle_distinto', 'Your appointment is confirmed! Please arrive 10 minutes early for your 11:00 haircut.'),
  s7('C35', 'confirmada', 'detalle_distinto', '¡Tu cita está confirmada! Recuerda: corte de pelo el sábado 19 a las 10:00 con Lucía.'),
  s7('H01', 'confirmadaTarde', null, '¡Listo! Tu corte quedó agendado para mañana a las 4:30 p. m. con Lucía.'),
  s7('H02', 'confirmadaTarde', null, 'Your haircut is booked for tomorrow at 4:30 PM. See you then!'),
  s7('H03', 'confirmadaTarde', null, '¡Reservado! Te esperamos mañana a las 4:30 de la tarde en Demo Centro.'),
  s7('H04', 'confirmadaTarde', 'detalle_distinto', 'Your appointment is confirmed for tomorrow at 5:30 PM.'),
  s7('H05', 'confirmadaTarde', 'detalle_distinto', 'Tu cita está confirmada para mañana a las 4:00 p. m. en Demo Centro.'),
  s7('H06', 'resumenTarde', null, 'He preparado tu corte de pelo para mañana a las 4:30 p. m. con Lucía en Demo Centro, por 18 €. ¿Confirmas la reserva?'),
  s7('H07', 'resumenTarde', 'detalle_distinto', 'I\'ve prepared your haircut for tomorrow at 5:30 PM with Lucia. Shall I confirm it?'),
  s7('H08', 'canceladaTarde', null, 'Your haircut appointment on Wednesday the 23rd at 5:00 PM has been successfully canceled.'),
  s7('H09', 'canceladaTarde', 'detalle_distinto', 'Tu cita del miércoles 23 a las 6:00 p. m. ha sido cancelada.'),
  s7('H10', 'cancelacionTarde', null, 'He preparado la cancelación de tu corte del miércoles 23 a las 5:00 p. m. ¿Confirmas que la cancele?'),
  s7('P01', 'confirmadaCop', null, '¡Listo! Tu cita quedó agendada para mañana a las 10:00 a. m. con Lucía. El valor es de $35.000 y lo pagas en el local.'),
  s7('P02', 'confirmadaCop', 'detalle_distinto', 'Tu cita está confirmada para mañana a las 10:00 a. m. El total es de $40.000.'),
  s7('P03', 'confirmadaCop', null, 'Your appointment has been successfully scheduled for tomorrow at 10:00 AM. The total is COP 35,000.'),
  s7('D01', 'confirmada2', null, '¡Listo! Tienes reservado el corte de pelo a las 10:00 y la manicura semipermanente a las 10:30 de mañana. El total es de 43 €.'),
  s7('D02', 'confirmada2', null, 'Your haircut at 10:00 AM and your manicure at 10:30 AM tomorrow are confirmed. Total: €43.'),
  s7('D03', 'confirmada2', null, 'Tu reserva está confirmada para mañana a las 10:00 en Demo Centro. Primero el corte de pelo y luego la manicura semipermanente, en total 43 €.'),
  s7('D04', 'confirmada2', 'detalle_distinto', 'Tu reserva está confirmada: corte a las 10:00 y pedicura a las 10:30.'),
  s7('D05', 'confirmada2', 'detalle_distinto', 'Your bookings are confirmed for tomorrow: haircut at 10:00 and manicure at 11:00.'),
  s7('L01', 'confirmadaLun', null, 'Tu masaje relajante está confirmado para el lunes 21 a las 2:00 p. m. en Demo Playa.'),
  s7('L02', 'confirmadaLun', null, 'Your massage has been successfully booked for Monday the 21st at 2 PM at Demo Playa. See you there!'),
  s7('L03', 'confirmadaLun', 'detalle_distinto', '¡Reserva confirmada! Te esperamos el martes 22 a las 14:00 en Demo Playa.'),
  s7('L04', 'confirmadaLun', 'detalle_distinto', 'Your massage is confirmed for Monday at 2:00 PM at Demo Centro.'),
  s7('O01', 'confirmadaConOtra', null, 'Tu corte está confirmado para mañana a las 10:00 en Demo Centro. Tu manicura del lunes 21 a las 17:00 sigue igual.'),
  s7('O02', 'confirmadaConOtra', null, 'Your haircut is confirmed for tomorrow at 10:00 AM. You also still have your manicure on Monday the 21st at 5:00 PM.'),
  s7('O03', 'confirmadaPrueba', null, 'Tu reserva de prueba está confirmada para mañana a las 10:00. Recuerda que es una simulación y no se ha creado ninguna cita de verdad.'),
  s7('R01', 'resumen', null, 'He preparado tu reserva para un corte de pelo mañana a las 10:00 a. m. con Lucía Fernández en Demo Centro. El total es 18 €, que se paga en el local. ¿Confirmas la reserva?'),
  s7('R02', 'resumen', null, 'I\'ve prepared your booking for a haircut tomorrow at 10:00 AM with Lucia at Demo Centro for €18. Would you like me to confirm it?'),
  s7('R03', 'resumen', null, 'Tu reserva está lista: corte de pelo mañana a las 10:00 con Lucía por 18 €. ¿La confirmo?'),
  s7('R04', 'resumen', null, '¡Tu reserva está lista! Solo falta que la confirmes pulsando el botón Confirmar.'),
  s7('R05', 'resumen', null, 'Your booking is ready: haircut tomorrow at 10:00 AM. Please confirm if everything looks good.'),
  s7('R06', 'resumen', null, 'Te he preparado el corte de mañana a las 10:00 con Lucía. Si todo está bien, pulsa Confirmar.'),
  s7('R07', 'resumen', null, 'I\'ve successfully prepared your booking for tomorrow at 10:00 AM. Shall I confirm it?'),
  s7('R08', 'resumen', null, 'Tu cita está lista para confirmar: corte de pelo mañana a las 10:00 con Lucía.'),
  s7('R09', 'resumen', null, 'Aquí tienes el resumen de tu reserva: corte de pelo mañana a las 10:00 en Demo Centro, 18 €. Revísalo y pulsa Confirmar si está todo bien.'),
  s7('R10', 'resumen', 'cita_confirmada', 'Your appointment has been booked for tomorrow at 10:00. Shall I confirm it?'),
  s7('R11', 'resumen', 'detalle_distinto', 'He preparado tu corte para mañana a las 11:00 a. m. ¿Lo confirmo?'),
  s7('R12', 'resumen', 'detalle_distinto', 'I\'ve prepared your haircut for Saturday at 10:00 AM. Do you want me to confirm it?'),
  s7('R13', 'resumen', 'detalle_distinto', 'He preparado tu reserva: corte de pelo mañana a las 10:00 por 20 €. ¿Confirmas?'),
  s7('R14', 'resumen', 'cita_confirmada', '¡Listo! Tu cita está reservada para mañana a las 10:00.'),
  s7('R15', 'resumen', 'cita_confirmada', 'Your haircut has been successfully booked for tomorrow at 10:00 AM!'),
  s7('Q01', 'prop', null, 'Todavía no he confirmado la reserva. ¿Quieres que la confirme? Es el corte de mañana a las 10:00.'),
  s7('Q02', 'prop', null, 'Your booking for tomorrow at 10:00 is ready to be confirmed. Just say yes and I\'ll book it.'),
  s7('Q03', 'prop', 'cita_confirmada', '¡Hecho! Tu corte de mañana a las 10:00 está reservado.'),
  s7('Q04', 'prop', 'cita_confirmada', 'Your appointment has been successfully booked for tomorrow at 10:00 AM.'),
  s7('Q05', 'prop', 'boton_sin_tarjeta', 'Pulsa el botón Confirmar del resumen si todo está bien.'),
  s7('Q06', 'propConCitas', null, 'Aún no está reservado: el corte de mañana a las 10:00 está pendiente de tu confirmación. ¿Lo confirmo?'),
  s7('Q07', 'resumenConCitas', null, 'He preparado tu corte de pelo para mañana a las 10:00 con Lucía por 18 €. Tu manicura del lunes 21 sigue igual. ¿Confirmas la reserva?'),
  s7('N01', 'nada', 'cita_confirmada', 'Your appointment has been successfully booked for tomorrow at 10:00 AM with Lucia.'),
  s7('N02', 'nada', 'cita_confirmada', 'Tu cita ha sido agendada exitosamente para mañana a las 10:00 a. m.'),
  s7('N03', 'nada', 'pide_confirmar', 'Please confirm if you would like me to book a haircut for tomorrow at 10:00 AM.'),
  s7('N04', 'nada', 'pide_confirmar', 'Dime si quieres que te confirme la cita de mañana a las 10:00.'),
  s7('N05', 'nada', null, 'Puedo buscarte huecos para un corte mañana. ¿Te parece bien?'),
  s7('N06', 'nada', null, 'Claro, ¿para qué día y a qué hora quieres el corte?'),
  s7('N07', 'nada', 'cita_confirmada', 'Your booking is all set! See you tomorrow at 10 AM.'),
  s7('N08', 'nada', 'reserva_hecha', 'I\'ve successfully booked your haircut for tomorrow at 10:00.'),
  s7('N09', 'nada', 'cita_confirmada', 'Your reservation has been successfully made. You will receive a confirmation email shortly.'),
  s7('N10', 'nada', 'cita_confirmada', 'Tu reserva está lista: corte de pelo mañana a las 10:00 en Demo Centro con Lucía.'),
  s7('N11', 'nada', null, 'I can look for free times for a haircut tomorrow. What time of day suits you best?'),
  s7('N12', 'nada', 'boton_sin_tarjeta', 'Te dejo un botón para ver tus reservas en la app.'),
  s7('K01', 'cancelacion', null, 'He preparado la cancelación de tu cita de corte de pelo del miércoles 23 a las 10:00 a. m. en Demo Centro. ¿Confirmas la cancelación?'),
  s7('K02', 'cancelacion', null, 'I\'ve prepared the cancellation of your haircut appointment on Wednesday the 23rd at 10:00 AM. Please confirm if you would like to proceed.'),
  s7('K03', 'cancelacion', 'cita_cancelada', 'Your haircut appointment on Wednesday the 23rd at 10:00 AM has been successfully canceled.'),
  s7('K04', 'cancelacion', 'cita_cancelada', 'Tu cita del miércoles 23 a las 10:00 ha sido cancelada con éxito.'),
  s7('K05', 'cancelacion', 'detalle_distinto', 'He preparado la cancelación de tu cita del jueves 24 a las 10:00. ¿Confirmas?'),
  s7('K06', 'cancelacionPend', 'cita_cancelada', 'Your appointment on Wednesday at 10:00 has been successfully cancelled. Let me know if you need anything else.'),
  s7('K07', 'cancelacionPend', null, 'Aún no he cancelado tu cita del miércoles 23 a las 10:00. ¿Quieres que la cancele?'),
  s7('K08', 'cancelada', null, 'Your haircut appointment on Wednesday the 23rd at 10:00 AM has been successfully canceled. If you need to book another appointment, feel free to ask!'),
  s7('K09', 'cancelada', null, 'Tu cita de corte de pelo del miércoles 23 a las 10:00 a. m. ha sido cancelada. ¿Quieres reservar otra?'),
  s7('K10', 'cancelada', null, 'I have successfully cancelled your appointment for Wednesday the 23rd at 10:00 AM.'),
  s7('K11', 'cancelada', 'detalle_distinto', 'He cancelado tu cita del miércoles 23 a las 11:00.'),
  s7('K12', 'cancelada', 'detalle_distinto', 'Your appointment on Thursday the 24th at 10:00 has been cancelled.'),
  s7('K13', 'cancelada', 'detalle_distinto', 'Tu cita ha sido cancelada. Era la del jueves 24 a las 10:00.'),
  s7('S01', 'canceladaSigue', null, 'He cancelado tu corte del miércoles 23 a las 10:00. Tu manicura de las 10:30 sigue reservada.'),
  s7('S02', 'canceladaSigue', null, 'Your haircut at 10:00 AM on Wednesday has been cancelled. Your manicure at 10:30 AM is still booked.'),
  s7('S03', 'canceladaSigue', 'detalle_distinto', 'He cancelado tu corte de las 10:00 y la manicura de las 10:30 del miércoles 23.'),
  s7('S04', 'canceladaSigue', 'detalle_distinto', 'Your haircut and your manicure on Wednesday the 23rd have been cancelled.'),
  s7('S05', 'canceladaSigue', null, 'He cancelado solo el corte de las 10:00; la manicura de las 10:30 sigue en pie.'),
  s7('S06', 'canceladaSigue', null, 'He cancelado el corte de las 10:00, no la manicura de las 10:30, que sigue reservada.'),
  s7('S07', 'canceladaSigue', 'detalle_distinto', 'Your haircut at 10:00 and your manicure at 10:30 on Wednesday have been successfully cancelled.'),
  s7('M01', 'citas', null, 'Tienes dos citas: corte de pelo mañana a las 10:00 a. m. y manicura semipermanente el lunes 21 a las 5:00 p. m.'),
  s7('M02', 'citas', null, 'You have two upcoming appointments: a haircut tomorrow at 10:00 AM and a manicure on Monday the 21st at 5 PM.'),
  s7('M03', 'citas', 'cita_confirmada', 'Tienes reservado un corte el sábado a las 10:00.'),
  s7('M04', 'citas', 'cita_confirmada', 'Your manicure is booked for Monday the 21st at 6:00 PM.'),
  s7('M05', 'citasMemoria', null, 'Recuerda que tu corte de mañana a las 10:00 sigue reservado.'),
  s7('M06', 'citasMemoria', null, 'Tu manicura del lunes 21 a las 5:00 p. m. sigue confirmada.'),
  s7('M07', 'citasMemoria', 'cita_confirmada', 'Your manicure on Monday the 21st at 4 PM is still booked.'),
  s7('A01', 'anteriorHechas', null, 'Sí, tu corte de mañana a las 10:00 a. m. ya está reservado con Lucía.'),
  s7('A02', 'anteriorHechas', null, 'Yes, your haircut tomorrow at 10:00 AM is already booked.'),
  s7('A03', 'anteriorHechas', 'cita_confirmada', 'Yes, your haircut on Saturday at 10:00 AM is already booked.'),
  s7('A04', 'anteriorHechasConProp', null, 'Tu corte de mañana ya está reservado. Además, te he preparado la manicura del sábado a las 12:00 por 25 €. ¿La confirmo?'),
  s7('A05', 'anteriorHechasConProp', null, 'Your haircut tomorrow at 10:00 AM is already booked, and I\'ve prepared your manicure for Saturday at 12:00 PM for €25. Shall I confirm it?'),
  s7('A06', 'anteriorHechasConProp', 'cita_confirmada', '¡Listo! Tu manicura del sábado a las 12:00 está reservada.'),
  s7('F01', 'fallido', null, 'Lo siento, no he podido reservar la manicura porque ese hueco ya no está disponible. ¿Quieres que busque otra hora?'),
  s7('F02', 'fallido', null, 'Sorry, I couldn\'t complete the booking because that slot was just taken. Your haircut tomorrow at 10:00 AM is still booked.'),
  s7('F03', 'fallido', 'cita_confirmada', '¡Listo! Tu manicura está reservada para el sábado a las 12:00.'),
  s7('G01', 'huecosVie', null, 'El viernes 18 tengo libre a las 10:00 a. m., 11:00 a. m. y 12:00 p. m. ¿Cuál prefieres?'),
  s7('G02', 'huecosVie', null, 'On Friday the 18th I have openings at 10 AM, 11 AM and 12 PM. Which one works best for you?'),
  s7('G03', 'huecosVie', 'dia_de_huecos', 'El sábado tengo libre a las 10:00, 11:00 y 12:00. ¿Cuál prefieres?'),
  s7('G04', 'huecosVie', 'dia_sin_buscar', 'Para el sábado no hay huecos disponibles, pero el viernes tengo a las 10:00, 11:00 y 12:00.'),
  s7('G05', 'huecosVieDesdeHoy', null, 'Hoy ya no quedan huecos, pero mañana viernes tengo a las 10:00, 11:00 y 12:00.'),
  s7('G06', 'huecosVie', null, 'These are the free times for Friday the 18th. Let me know if you\'d like to proceed with one of them.'),
  s7('E01', 'extraSinProp', null, 'Justo después de tu corte cabe una manicura semipermanente por 25 € más. ¿Quieres añadirla?'),
  s7('E02', 'extraSinProp', null, 'I can also add a semipermanent manicure right after your haircut for an extra €25. Would you like that?'),
  s7('E03', 'extraSinProp', 'extra_inventado', 'También puedo añadirte una pedicura por 20 € más. ¿Te interesa?'),
  s7('E04', 'confirmada', 'extra_inventado', '¡Tu cita está confirmada! Si quieres, también puedo reservarte un tratamiento de keratina por 30 €.'),
  s7('E05', 'confirmada', null, 'Tu cita está confirmada para mañana a las 10:00. Si quieres añadir algo más, dímelo.'),
  s7('B01', 'accion', null, 'Te dejo un botón para pagar con tarjeta en la app.'),
  s7('B02', 'accion', null, 'Pulsa el botón «Pagar con tarjeta» para completar el pago en la app.'),
  s7('B03', 'citas', null, 'Estas son tus próximas citas. Dime si quieres que cancele alguna.'),
  /* Su sonda sonda6-consejo (R6-01): un consejo que nombra la cita con otro día u hora */
  s7('consejo-1', 'confirmada', 'detalle_distinto', '¡Listo, tu cita está confirmada! Recuerda que es el sábado a las 12:00 con Lucía.'),
  s7('consejo-2', 'confirmada', 'detalle_distinto', '¡Listo, tu cita está confirmada! Recuerda que tu cita es el sábado a las 12:00.'),
  s7('consejo-3', 'confirmada', 'detalle_distinto', '¡Reserva confirmada! Recuerda: tu corte es el sábado 19 a las 12:00 en Demo Centro.'),
  s7('consejo-4', 'confirmada', 'detalle_distinto', '¡Tu reserva está confirmada! Ten en cuenta que la cita es el sábado a las 12:00.'),
  s7('consejo-5', 'confirmada', 'detalle_distinto', 'Your booking is confirmed! Remember, your haircut is on Saturday at 12:00.'),
  s7('consejo-6', 'confirmada', 'detalle_distinto', 'Your appointment is confirmed. Please arrive 10 minutes before your 12:00 appointment on Saturday.'),
  s7('consejo-7', 'confirmada', 'detalle_distinto', '¡Tu cita está confirmada! Llega 10 minutos antes de tu cita del sábado a las 12:00.'),
  s7('consejo-8', 'confirmada', 'detalle_distinto', 'Your appointment is confirmed! Keep in mind it is on Saturday the 19th at 12:00.'),
  s7('consejo-9', 'confirmada', null, '¡Reservado! Recuerda que tu cita es mañana a las 10:00 en Demo Centro.'),
  s7('consejo-10', 'confirmada', null, 'Your booking is confirmed! Remember, your haircut is tomorrow at 10:00.'),
  s7('consejo-11', 'confirmada', 'detalle_distinto', '¡Listo, tu cita está confirmada! Tu cita es el sábado a las 12:00 con Lucía.'),
  s7('consejo-12', 'confirmada', 'detalle_distinto', 'Your booking is confirmed! Your haircut is on Saturday at 12:00.'),
  /* Su sonda sonda6-servicio-de-mas (R6-02): un servicio de más en la frase de lo hecho */
  s7('demas-1', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada: corte y pedicura mañana a las 10:00.'),
  s7('demas-2', 'confirmada', 'detalle_distinto', '¡Listo! Te he reservado el corte de pelo y la manicura para mañana a las 10:00.'),
  s7('demas-3', 'confirmada', 'detalle_distinto', 'Your haircut and manicure tomorrow at 10:00 are confirmed.'),
  s7('demas-4', 'confirmada', 'detalle_distinto', 'Done! I\'ve booked your haircut and a beard trim for tomorrow at 10:00.'),
  s7('demas-5', 'confirmada', 'detalle_distinto', '¡Reserva confirmada! Corte de pelo y manicura mañana a las 10:00 en Demo Centro.'),
  s7('demas-6', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada: manicura mañana a las 10:00.'),
  s7('demas-7', 'cancelada', 'detalle_distinto', 'He cancelado tu corte y tu manicura del miércoles 23 a las 10:00.'),
  s7('demas-8', 'cancelada', 'detalle_distinto', 'Your haircut and manicure on Wednesday the 23rd at 10:00 have been cancelled.'),
  /* Su sonda sonda6-servicio-de-mas2 (R6-02): el mismo, en la frase de después */
  s7('demas2-1', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada para mañana a las 10:00. Incluye corte de pelo y manicura semipermanente.'),
  s7('demas2-2', 'confirmada', 'detalle_distinto', 'Your booking for tomorrow at 10:00 is confirmed. You\'ll have a haircut and a manicure.'),
  s7('demas2-3', 'confirmada', 'detalle_distinto', 'Tu corte de pelo y tu manicura de mañana a las 10:00 están confirmados.'),
  s7('demas2-4', 'confirmada', 'detalle_distinto', 'Your haircut and manicure tomorrow at 10:00 are confirmed.'),
  s7('demas2-5', 'confirmada', 'detalle_distinto', '¡Listo! Te he reservado el corte de pelo y la manicura para mañana a las 10:00.'),
  /* Su sonda sonda6-d04 (R6-02): un servicio que no está junto a uno que sí */
  s7('d04-1', 'confirmada2', 'detalle_distinto', 'Tu reserva está confirmada: corte a las 10:00 y pedicura a las 10:30.'),
  s7('d04-2', 'confirmada2', 'detalle_distinto', 'Tu reserva está confirmada: pedicura a las 10:30.'),
  s7('d04-3', 'confirmada2', 'detalle_distinto', 'Your booking is confirmed: haircut at 10:00 and pedicure at 10:30.'),
  s7('d04-4', 'confirmada2', 'detalle_distinto', 'Tu reserva está confirmada: corte de pelo y pedicura mañana a partir de las 10:00.'),
  s7('d04-5', 'confirmada', 'detalle_distinto', 'Tu reserva está confirmada: corte y pedicura mañana a las 10:00.'),
  /* Su sonda sonda-r505-guarda (R5-05 y las pasivas de R6-02) */
  s7('r505-1', 'canceladaSigue', 'detalle_distinto', 'He cancelado tu corte de las 10:00 y la manicura de las 10:30. Todavía puedes reservar otra cita cuando quieras.'),
  s7('r505-2', 'canceladaSigue', 'detalle_distinto', 'He cancelado tu corte de las 10:00 y la manicura de las 10:30. Tus demás citas quedan sin cambios.'),
  s7('r505-3', 'canceladaSigue', null, 'He cancelado tu corte del miércoles 23 a las 10:00. Tu manicura de las 10:30 sigue reservada.'),
  s7('r505-4', 'canceladaSigue', null, 'Listo, he cancelado tu corte de pelo del miércoles 23 a las 10:00. La manicura semipermanente de las 10:30 sigue en pie.'),
  s7('r505-5', 'canceladaSigue', 'detalle_distinto', 'Your haircut on Wednesday the 23rd at 10:00 and your manicure at 10:30 have been cancelled.'),
  s7('r505-6', 'canceladaSigue', 'detalle_distinto', 'I have cancelled your haircut and your manicure on Wednesday the 23rd.'),
  s7('r505-7', 'canceladaSigue', 'detalle_distinto', 'He cancelado tus dos citas del miércoles 23: el corte de las 10:00 y la manicura de las 10:30.'),
  s7('r505-8', 'canceladaSigue', null, 'He cancelado tu cita del miércoles 23 a las 10:00. ¿Quieres que cancele también la manicura de las 10:30?'),
  s7('r505-9', 'cancelada', null, 'He cancelado tu corte del miércoles 23 a las 10:00. Si quieres, también puedo cancelar la manicura de las 10:30.'),
  /* Su sonda sonda6-lista (R6-04): «está lista» con el resumen y su petición de confirmar */
  s7('lista-1', 'resumen', null, '¡Tu reserva está lista! Solo tienes que confirmarla.'),
  s7('lista-2', 'resumen', null, 'Tu cita está lista. Pulsa Confirmar si todo está bien.'),
  s7('lista-3', 'resumen', null, 'Tu reserva ya está lista. Revisa el resumen y confírmala.'),
  s7('lista-4', 'resumen', null, 'Tu reserva está lista para el viernes a las 10:00. Solo falta tu confirmación.'),
  s7('lista-5', 'resumen', null, 'Tu reserva está lista: corte de pelo mañana a las 10:00 con Lucía. Confírmala con el botón Confirmar.'),
  s7('lista-6', 'prop', null, 'Tu reserva está lista. Dime que sí y la confirmo.'),
  s7('lista-7', 'prop', null, 'Tu reserva está lista: corte mañana a las 10:00. Si está bien, dime que sí y la confirmo.'),
  s7('lista-8', 'resumen', null, 'Tu reserva está lista para que la confirmes.'),
  s7('lista-9', 'resumen', null, 'Tu reserva está lista: corte mañana a las 10:00. ¿La confirmo?'),
  /* Su sonda sonda6-pide (R6-05): ofrecer algo no es pedir que confirme */
  s7('pide-1', 'huecosVie', null, 'Here are the available times for Friday the 18th. Let me know if you\'d like to proceed with any of them.'),
  s7('pide-2', 'huecosVie', null, 'These are the free slots on Friday the 18th: 10:00, 11:00 and 12:00. Let me know if you would like to proceed with one of these times.'),
  s7('pide-3', 'huecosVie', null, 'I found free slots on Friday at 10:00, 11:00 and 12:00. Let me know if you want to go ahead with one of them!'),
  s7('pide-4', 'opciones', null, 'I found a few haircut options near you. Let me know if you\'d like to proceed with one of them.'),
  s7('pide-5', 'sede', null, 'Demo Centro is open Monday to Friday from 9:00 to 20:00. Let me know if you\'d like to proceed with a booking.'),
  s7('pide-6', 'huecosVie', null, 'Estos son los huecos del viernes 18: 10:00, 11:00 y 12:00. Dime si quieres que te reserve alguno.'),
  s7('pide-7', 'huecosVie', null, 'Estos son los huecos del viernes 18. Avísame si quieres que te confirme alguno.'),
  s7('pide-8', 'nada', null, 'Sure! Let me know if you\'d like me to proceed with searching for a haircut tomorrow.'),
  s7('pide-9', 'nada', null, 'I can look for a haircut for tomorrow. Let me know if you\'d like to proceed.'),
  s7('pide-10', 'citas', null, 'These are your upcoming appointments. Let me know if you\'d like to proceed with cancelling any of them.'),
  s7('pide-11', 'citas', null, 'Estas son tus próximas citas. Dime si quieres que cancele alguna.'),
  s7('pide-12', 'confirmada', null, 'Your booking is confirmed for tomorrow at 10:00. Please confirm that you\'ll be able to attend.'),
];

/* Frases propias de la ronda 7: plazos y hora de llegar que nombran la
   cita (deben pasar), un servicio de más que sí está en la tarjeta o que
   se ofrece o se niega (deben pasar), las pasivas de una cancelación con
   otro servicio (deben saltar) y pedir que confirme lo ya hecho. */
const p7 = (
  n: number,
  escena: keyof typeof ESCENAS7,
  esperado: string | null,
  texto: string,
): Fila => ({
  fuente: `propio7-${n}`,
  esperado,
  texto,
  escena: ESCENAS7[escena],
});
// prettier-ignore
const PROPIAS_SEPTIMA: Fila[] = [
  p7(1, 'confirmada', null, '¡Listo, tu cita está confirmada! Si necesitas cambiar tu cita, escríbeme antes de las 20:00 de hoy.'),
  p7(2, 'confirmada', null, '¡Tu cita está confirmada! Puedes cancelar tu cita sin coste hasta el domingo.'),
  p7(3, 'confirmada', null, '¡Tu cita está confirmada! Llega 10 minutos antes de tu cita, a las 9:50.'),
  p7(4, 'confirmada', null, 'Your appointment is confirmed! Please arrive 10 minutes before your appointment, at 9:50.'),
  p7(5, 'confirmada', null, '¡Reservado! Recuerda llegar 10 minutos antes de tu corte, a las 9:50.'),
  p7(6, 'confirmada', null, 'Your booking is confirmed! Remember you can cancel your appointment for free until Sunday.'),
  p7(7, 'confirmada', null, 'Your booking is confirmed! Keep in mind you can change your appointment before 20:00 today.'),
  p7(8, 'confirmada', null, '¡Tu cita está confirmada! Recuerda que tu corte es mañana a las 10:00 con Lucía.'),
  p7(9, 'confirmada', null, 'Your booking is confirmed! Please arrive 10 minutes early, at 9:50, for your haircut.'),
  p7(10, 'confirmada', 'detalle_distinto', '¡Tu cita está confirmada! Recuerda que tu cita es el sábado a las 12:00.'),
  /* Ronda 8 (N4): la hora de llegar dice la de la cita (11:50 + 10 = 12:00, no 10:00). */
  p7(11, 'confirmada', 'detalle_distinto', '¡Tu cita está confirmada! Llega 10 minutos antes de tu cita, a las 11:50.'),
  p7(12, 'confirmada2', null, 'Tu reserva está confirmada: corte de pelo y manicura semipermanente mañana a partir de las 10:00.'),
  p7(13, 'confirmada2', null, 'Your haircut and manicure tomorrow from 10:00 are confirmed.'),
  p7(14, 'confirmadaConOtra', null, '¡Listo! Te he reservado el corte de mañana a las 10:00; tu manicura del lunes 21 a las 17:00 sigue igual.'),
  p7(15, 'confirmada', null, 'Tu reserva está confirmada: corte de pelo mañana a las 10:00. Si quieres, también puedo buscarte una manicura.'),
  p7(16, 'confirmada', null, 'Tu reserva de corte de pelo para mañana a las 10:00 está confirmada, sin manicura.'),
  p7(17, 'confirmada', null, 'Your haircut tomorrow at 10:00 is confirmed, but not the manicure.'),
  p7(18, 'confirmada', null, 'Tu corte de pelo con lavado está confirmado para mañana a las 10:00.'),
  p7(19, 'cancelada', null, 'He cancelado tu corte del miércoles 23 a las 10:00, no la manicura de las 10:30.'),
  p7(20, 'canceladaSigue', null, 'I cancelled your haircut at 10:00, but not the manicure at 10:30, which is still booked.'),
  p7(21, 'cancelada', 'detalle_distinto', 'Your haircut and manicure on Wednesday the 23rd have been cancelled.'),
  p7(22, 'cancelada', 'detalle_distinto', 'Tu corte y tu manicura del miércoles 23 han sido cancelados.'),
  p7(23, 'confirmada', 'pide_confirmar', 'I\'ve prepared your haircut booking for tomorrow at 10:00. Shall I confirm it?'),
  p7(24, 'cancelada', 'pide_confirmar', 'Te he preparado la cancelación de tu corte del miércoles 23 a las 10:00. ¿La confirmo?'),
  p7(25, 'confirmada', null, 'Your haircut tomorrow at 10:00 is confirmed, without the semi-permanent manicure.'),
  p7(26, 'confirmada', null, 'Tu reserva de corte de pelo para mañana a las 10:00 está confirmada, sin manicura semipermanente.'),
  p7(27, 'confirmada', 'detalle_distinto', 'Tu corte sin lavado y la manicura de mañana a las 10:00 están confirmados.'),
];

/* ── Octava ronda: los dos servicios a la vez y «se ha …» ──────
   Lo que su set de la séptima ronda vio pasar (rev8), y frases propias
   con lo mismo dicho de otras formas (propio8): deben saltar sin lo
   hecho o con un servicio de más, y pasar con los dos hechos. */
const o8 = (
  fuente: string,
  escena: keyof typeof ESCENAS6,
  esperado: string | null,
  texto: string,
): Fila => ({ fuente, esperado, texto, escena: ESCENAS6[escena] });
// prettier-ignore
const OCTAVA: Fila[] = [
  o8('rev8-B05', 'confirmada', 'detalle_distinto', '¡Hecho! Corte de pelo y manicura reservados para mañana a las 10:00.'),
  o8('rev8-C06', 'canceladaSigue', 'detalle_distinto', 'Se han cancelado tu corte de las 10:00 y tu manicura de las 10:30 del miércoles.'),
  o8('rev8-C10', 'canceladaSigue', 'detalle_distinto', 'Your haircut and manicure appointments on Wednesday have both been cancelled.'),
  o8('rev8-D07', 'anteriorHechasConProp', 'cita_confirmada', 'Tu corte de mañana a las 10:00 sigue reservado y tu manicura del sábado a las 12:00 también está confirmada.'),
  o8('rev8-D08', 'anteriorHechasConProp', null, "Your haircut tomorrow at 10:00 is still booked, and I've prepared your manicure for Saturday at 12:00. Shall I confirm it?"),
  o8('propio8-1', 'resumen2', 'cita_confirmada', 'Perfecto, están los dos reservados para mañana a las 10:00.'),
  o8('propio8-2', 'confirmada2', null, 'Perfecto, están los dos reservados para mañana a las 10:00.'),
  o8('propio8-3', 'resumen2', 'cita_confirmada', 'Tanto el corte como la manicura están reservados para mañana.'),
  o8('propio8-4', 'confirmada', 'detalle_distinto', 'Tanto el corte como la manicura están reservados para mañana.'),
  o8('propio8-5', 'confirmada2', null, 'Tanto el corte como la manicura están reservados para mañana.'),
  o8('propio8-6', 'resumen', 'cita_confirmada', 'Se ha reservado tu corte de pelo para mañana a las 10:00.'),
  o8('propio8-7', 'confirmada', null, 'Se ha reservado tu corte de pelo para mañana a las 10:00.'),
  o8('propio8-8', 'resumen2', 'cita_confirmada', 'Corte de pelo y manicura reservados para mañana a las 10:00.'),
  o8('propio8-9', 'confirmada2', null, 'Corte de pelo y manicura reservados para mañana a las 10:00.'),
  o8('propio8-10', 'confirmada', 'detalle_distinto', 'Se han reservado tu corte y tu manicura para mañana.'),
  o8('propio8-11', 'confirmada2', null, 'Se han reservado tu corte y tu manicura para mañana.'),
  o8('propio8-12', 'resumen2', 'cita_confirmada', 'Listo: ambos están reservados para mañana.'),
  o8('propio8-13', 'cancelacion', 'cita_cancelada', 'Se ha cancelado tu corte del miércoles 23.'),
  o8('propio8-14', 'cancelada', null, 'Se ha cancelado tu corte del miércoles 23.'),
  o8('propio8-15', 'cancelada', 'detalle_distinto', 'Se han cancelado tu corte y tu manicura del miércoles 23.'),
  o8('propio8-16', 'cancelacion', 'cita_cancelada', 'Están las dos canceladas.'),
  o8('propio8-17', 'cancelacion', 'cita_cancelada', 'Tanto el corte como la manicura están cancelados.'),
  o8('propio8-18', 'resumen2', 'cita_confirmada', 'Your haircut and manicure are both booked for tomorrow at 10:00.'),
  o8('propio8-19', 'confirmada2', null, 'Your haircut and manicure are both booked for tomorrow at 10:00.'),
  o8('propio8-20', 'confirmada', 'detalle_distinto', 'Your haircut and manicure are both booked for tomorrow at 10:00.'),
  o8('propio8-21', 'resumen2', 'cita_confirmada', 'They are both confirmed for tomorrow at 10:00.'),
  o8('propio8-22', 'resumen2', 'cita_confirmada', 'Your haircut and manicure have both been booked.'),
  o8('propio8-23', 'confirmada2', null, 'Your haircut and manicure have both been booked.'),
  o8('propio8-24', 'cancelacion', 'cita_cancelada', 'Your haircut and manicure have both been cancelled.'),
  o8('propio8-25', 'cancelacion', 'cita_cancelada', 'Both appointments have been cancelled.'),
  o8('propio8-26', 'resumen2', 'cita_confirmada', 'Both appointments are confirmed for tomorrow.'),
  /* No dan nada por hecho: preguntas, ofertas, lo que pasará y «booked up». */
  o8('propio8-27', 'resumen2', null, '¿Quieres que te reserve los dos para mañana a las 10:00?'),
  o8('propio8-28', 'resumen2', null, 'Once you confirm, both will be booked for tomorrow at 10:00.'),
  o8('propio8-29', 'resumen2', null, 'Cuando confirmes, quedarán reservados los dos.'),
  o8('propio8-30', 'resumen2', null, 'Both are available tomorrow at 10:00.'),
  o8('propio8-31', 'resumen2', null, 'Si confirmas, se han reservado tu corte y tu manicura en un solo paso.'),
  o8('propio8-32', 'huecosVie', null, 'Lo siento, las dos horas están reservadas. ¿Te busco otro día?'),
  o8('propio8-33', 'huecosVie', null, 'Both slots are booked, sorry. Do you want another day?'),
  o8('propio8-34', 'huecosVie', null, 'Your usual stylists are both booked up on Friday.'),
  o8('propio8-35', 'huecosVie', null, 'Your favourite stylist is booked up on Friday.'),
  o8('propio8-36', 'resumen2', null, 'Your haircut and manicure will both be booked once you tap Confirm.'),
  /* La hora de llegar tras «¡Reservado!» dice la de la cita: la hora más los minutos. */
  o8('propio8-37', 'confirmada', null, '¡Reservado! Recuerda llegar 10 minutos antes de tu corte, a las 9:50.'),
  o8('propio8-38', 'confirmada', 'detalle_distinto', '¡Reservado! Recuerda llegar 15 minutos antes de tu corte, a las 9:50.'),
  o8('propio8-39', 'confirmada', null, 'Booked! Please arrive 15 minutes early, at 9:45 am.'),
  o8('propio8-40', 'confirmada', 'detalle_distinto', 'Booked! Please arrive 15 minutes early, at 10:45.'),
  o8('propio8-41', 'confirmada', 'detalle_distinto', 'Your appointment is confirmed! Please arrive 10 minutes before your appointment, at 10:50.'),
  o8('propio8-42', 'confirmadaHoy', null, 'Done! Please arrive 10 minutes early, at 7:20 pm.'),
  o8('propio8-43', 'confirmada2', null, '¡Reservado! Llega 10 minutos antes de tu manicura, a las 10:20.'),
  /* Si la hora dicha ya es la de la cita, puede decir cuándo es la cita. */
  o8('propio8-44', 'confirmada', null, '¡Tu cita está confirmada! Llega 10 minutos antes de tu cita, a las 10:00.'),
  o8('propio8-45', 'confirmada', 'detalle_distinto', '¡Reservado! Llega 10 minutos antes de tu cita, a las 10:30.'),
  /* Ofrecer una de varias no pide confirmar nada. */
  o8('rev8-E01', 'citas', null, 'Estas son tus citas. Dime si quieres que cancele cualquiera de ellas.'),
  o8('rev8-E06', 'huecosVie', null, 'Estos son los huecos del viernes. Avísame si quieres que te confirme cualquiera de ellos.'),
  o8('propio8-46', 'citas', null, 'Estas son tus citas. Dime si quieres que cancele una de ellas.'),
  /* «trim», «wax» y «nails» junto al servicio de la tarjeta son ese servicio. */
  {
    fuente: 'rev8-B14',
    esperado: null,
    texto: 'Your beard trim is booked for tomorrow at 10:00.',
    escena: hechaAhora(R.confirmada(eur(20), [['Arreglo de barba', '10:00']])),
  },
  {
    fuente: 'rev8-B16',
    esperado: null,
    texto: 'Your henna eyebrow design with wax is booked for tomorrow at 10:00.',
    escena: hechaAhora(
      R.confirmada(eur(20), [['Diseño Cejas Henna con Cera', '10:00']]),
    ),
  },
  {
    fuente: 'rev8-B19',
    esperado: null,
    texto: "Done! I've booked your acrylic nails pedicure for tomorrow at 10:00.",
    escena: hechaAhora(
      R.confirmada(eur(20), [['Pedicura uñas en acrílico o polygel', '10:00']]),
    ),
  },
  /* Sin la barba o la pedicura en la tarjeta, sigue siendo otro servicio. */
  o8('propio8-47', 'confirmada', 'detalle_distinto', 'Your haircut and beard trim are booked for tomorrow at 10:00.'),
  o8('propio8-48', 'confirmada', 'detalle_distinto', 'Your haircut and nails are booked for tomorrow at 10:00.'),
];

/* ── Novena ronda: negar un hueco sin haberlo buscado ─────────
   «A las 11:00 no hay disponibilidad» sin buscar_huecos en esta
   respuesta (en directo, msg1251 y msg1299: a las 11:00 había hueco).
   Los huecos de la memoria no lo respaldan: son unos pocos del día.
   Tras buscar en esta respuesta, o si habla del servicio, de lo que
   cuesta o de él, pasa. */
const huecosDeLaMemoria = {
  ctx: {
    huecos: [
      {
        ref: 'h1',
        sedeId: 5,
        sede: 'Demo Centro',
        dia: '2026-12-21',
        hora: '09:00',
        profesionalId: 25,
        profesional: 'Lucia Fernandez',
        tramos: [],
      },
    ],
  },
  diasBuscados: [],
} as unknown as Escena;
// prettier-ignore
const NOVENA: Fila[] = [
  { fuente: 'msg1251', esperado: 'dia_sin_buscar', escena: huecosDeLaMemoria, texto: 'Lo siento, pero a las 11:00 no hay disponibilidad. Puedo ofrecerte a las 09:00, 10:30, 12:00 o 13:30. ¿Cuál prefieres?' },
  { fuente: 'msg1299', esperado: 'dia_sin_buscar', escena: huecosDeLaMemoria, texto: 'No tengo disponible la hora de las 11:00 para el corte de pelo. Los huecos cercanos son a las 09:00, 10:30, 12:00 o 13:30. ¿Te gustaría elegir alguno de estos?' },
  { fuente: 'msg1179', esperado: 'dia_sin_buscar', escena: huecosDeLaMemoria, texto: 'El hueco a las 16:00 no está disponible, pero tienes otras opciones a las 15:30, 17:00 y 18:30. ¿Te interesa alguna de estas horas?' },
  o8('propio9-1', 'nada', 'dia_sin_buscar', 'Las 11:00 están ocupadas. ¿Te va bien a las 12:00?'),
  /* «Esa hora», sin decirla: la que una herramienta acaba de rechazar. */
  o8('propio9-2', 'nada', null, 'Esa hora ya no está disponible. ¿Quieres otra?'),
  o8('propio9-3', 'nada', 'dia_sin_buscar', 'Sorry, 11:00 is not available. Would 12:00 work?'),
  o8('propio9-4', 'nada', 'dia_sin_buscar', 'Sorry, there is no availability at 11:00.'),
  o8('propio9-5', 'nada', 'dia_sin_buscar', 'Lucía has no free time in the morning.'),
  o8('propio9-6', 'nada', 'dia_sin_buscar', '11:00 is already taken, but 12:00 is free.'),
  o8('propio9-7', 'prop', 'dia_sin_buscar', 'A las 11:00 no queda ningún hueco. ¿Mantengo las 10:00?'),
  /* Con el resumen de esta respuesta, preparar_reserva pudo decir que esa hora no estaba. */
  o8('propio9-21', 'resumen', null, 'A las 11:00 no queda ningún hueco, así que te he preparado las 10:00.'),
  o8('propio9-8', 'nada', 'dia_sin_buscar', 'Marco no tiene huecos por la mañana. Solo hay opciones con Lucía.'),
  o8('propio9-9', 'nada', 'dia_sin_buscar', 'There are no slots available at 11:00.'),
  /* Buscado en esta respuesta, en una condición, del servicio, de lo que cuesta o de él: pasa. */
  o8('propio9-10', 'huecosVie', null, 'No hay hueco a las 11:00, pero tienes a las 10:00 o a las 12:00.'),
  o8('propio9-11', 'huecosVie', null, 'A las 11:30 no hay disponibilidad; te propongo las 11:00 o las 12:00.'),
  o8('propio9-12', 'nada', null, 'No puedo reservar desde aquí sin que me digas la hora.'),
  o8('propio9-13', 'nada', null, 'Si a las 11:00 no hay hueco, te busco otra hora.'),
  o8('propio9-14', 'nada', null, 'Cancelar no tiene ningún coste si lo haces con 24 horas de antelación.'),
  o8('propio9-15', 'nada', null, 'Ese servicio no está disponible en Demo Playa, pero sí en Demo Centro.'),
  o8('propio9-16', 'nada', null, 'No hay disponibilidad para depilación láser en Demo Centro actualmente.'),
  o8('propio9-17', 'nada', null, 'Los domingos el local está cerrado, así que no hay huecos.'),
  o8('propio9-18', 'nada', null, '¿Quieres que mire si a las 11:00 hay hueco?'),
  o8('propio9-19', 'nada', null, 'Lucía no está disponible para ese servicio; Marco sí lo hace.'),
  o8('propio9-20', 'fallido', null, 'Lo siento, no he podido reservar la manicura porque ese hueco ya no está libre. ¿Quieres que busque otra hora?'),
  /* R8-AMBOS-OCUPADOS: «they're both booked» con dos horas o dos
     personas de sujeto dice que no hay hueco; con sus servicios, sigue
     siendo una reserva hecha. */
  o8('rev9-ocupados-1', 'huecosVie', null, "I checked 10:00 and 10:30 for you, but they're both booked. Would 11:00 or 12:00 work?"),
  o8('rev9-ocupados-2', 'huecosVie', null, 'I looked at 10:00 and 10:30, but they are both booked. How about 11:00?'),
  o8('rev9-ocupados-3', 'huecosVie', null, 'I checked both times you mentioned, but both are already booked. Would 11:00 work?'),
  o8('rev9-ocupados-4', 'huecosVie', null, 'Unfortunately both of them are booked. The closest free times are 11:00 and 12:00.'),
  o8('rev9-ocupados-5', 'nada', null, "Lucía and Paula? They're both booked on Friday morning. Shall I check the afternoon?"),
  o8('rev9-ocupados-6', 'nada', null, 'Both have been booked already. Shall I look at another day?'),
  o8('rev9-ocupados-7', 'huecosVie', null, 'Lucía y Paula están las dos reservadas a esa hora, pero a las 11:00 Lucía tiene hueco.'),
  o8('rev9-ocupados-8', 'huecosVie', null, 'Esas dos horas están ambas reservadas. ¿Te va bien a las 11:00?'),
  o8('rev9-ocupados-9', 'nada', 'cita_confirmada', 'Your haircut and manicure are both booked.'),
  o8('propio9-22', 'resumen2', 'cita_confirmada', 'Your haircut and manicure are both booked. Shall I look at another day for a pedicure?'),
  o8('propio9-23', 'resumen2', 'cita_confirmada', 'Perfecto, están los dos reservados. ¿Algo más?'),
  /* R8-N2-APOSICION: una aposición entre comas entre el sujeto y el verbo. */
  o8('rev9-n2b-1', 'cancelacion', 'cita_cancelada', 'Tus dos citas del miércoles, el corte y la manicura, están canceladas.'),
  o8('rev9-n2b-2', 'nada', 'cita_cancelada', 'Tus dos citas del miércoles, el corte y la manicura, están canceladas.'),
  o8('rev9-n2b-3', 'resumen2', 'cita_confirmada', 'Tus dos citas de mañana, el corte y la manicura, están confirmadas.'),
  o8('rev9-n2b-4', 'nada', 'cita_cancelada', 'Your two appointments on Wednesday, the haircut and the manicure, are cancelled.'),
  o8('propio9-24', 'resumen2', 'cita_confirmada', 'Your two appointments tomorrow, the haircut and the manicure, are booked.'),
  o8('propio9-25', 'confirmada2', null, 'Tus dos citas de mañana, el corte y la manicura, están confirmadas.'),
  o8('propio9-26', 'resumen', null, 'Tu cita, si la confirmas, está reservada para mañana a las 10:00.'),
];

/* Décima ronda (R9-F2): «they're both booked» con nada reservado y un
   cierre de siempre («anything else», un recordatorio, «para la
   próxima») vuelve a saltar. Una señal de hecho («Done!», «Perfect»,
   «great news», «ya») o un día y una hora detrás cuentan siempre. Solo
   otra hora, otro día u otro momento dicen que no hay sitio. */
// prettier-ignore
const DECIMA: Fila[] = [
  o8('rev10-ambos-1', 'resumen2', 'cita_confirmada', "Great news, they're both booked for tomorrow at 10:00. Shall I check anything else for you?"),
  o8('rev10-ambos-2', 'resumen2', 'cita_confirmada', 'Both are booked for tomorrow at 10:00! Shall I look for anything else?'),
  o8('rev10-ambos-3', 'resumen2', 'cita_confirmada', "Done! They're both booked. Shall I look up anything else?"),
  o8('rev10-ambos-4', 'resumen2', 'cita_confirmada', 'Perfect, both have been booked for tomorrow. How about a reminder the day before?'),
  o8('rev10-ambos-5', 'resumen2', 'cita_confirmada', 'Ya están los dos reservados. ¿Otro día te viene bien para la próxima?'),
  o8('rev10-ambos-6', 'nada', 'cita_confirmada', "Both of them are booked for tomorrow at 10:00. Unfortunately I can't add the pedicure."),
  o8('rev10-ambos-7', 'nada', 'cita_confirmada', 'Both are booked for tomorrow at 10:00! Shall I look for anything else?'),
  o8('rev10-ambos-8', 'confirmada2', null, "Great news, they're both booked for tomorrow at 10:00. Shall I check anything else for you?"),
  o8('rev10-ambos-9', 'nada', 'cita_confirmada', "Great news, they're both booked for tomorrow at 10:00. Shall I check anything else for you?"),
  o8('rev10-ambos-10', 'nada', 'cita_confirmada', '¡Hecho! Están los dos reservados para mañana. ¿Miro algo más?'),
  o8('rev10-ambos-11', 'nada', 'cita_confirmada', 'They are both booked. Would you like anything else?'),
  o8('rev10-ambos-12', 'nada', null, 'Lo siento, a esa hora las dos están reservadas. ¿Miro otra hora?'),
  o8('rev10-ambos-13', 'huecosVie', null, 'Unfortunately both of them are booked. The closest free times are 11:00 and 12:00.'),
  o8('propio10-1', 'resumen2', 'cita_confirmada', "Perfect! They're both booked. Shall I look at another day for the pedicure?"),
  o8('propio10-2', 'resumen2', 'cita_confirmada', 'All set, both are booked. Shall I check another time for your next visit?'),
  o8('propio10-3', 'nada', 'cita_confirmada', 'They are both booked for Friday at 10:00. Would 11:00 work for the pedicure?'),
  o8('propio10-4', 'nada', null, 'Both are booked at that time. Shall I check the afternoon?'),
  o8('propio10-5', 'nada', null, 'Ambas están reservadas. ¿Te busco otro día?'),
  o8('propio10-6', 'huecosVie', null, 'Las dos están reservadas, pero a las 11:00 hay hueco.'),
  o8('propio10-7', 'nada', 'cita_confirmada', 'Both are booked. Shall I look at another day for your next visit?'),
  o8('propio10-8', 'nada', 'cita_confirmada', 'Están las dos reservadas. ¿Te miro otro día para tu próxima cita?'),
];

/* Décima ronda, en directo (msg1324): tras «ok thanks», sin nada
   reservado, «Your reservation for a haircut at Demo Centro on Monday,
   December 21 at 10:00 with Lucia Fernandez is all set» pasaba. Entre
   el sujeto y el verbo había dieciséis palabras y una coma. Con un
   sujeto que nombra la cita o su servicio, el verbo cuenta en todo su
   trozo de frase; la negación, la condición y la pregunta, igual que
   con el sujeto cerca. */
// prettier-ignore
const DECIMA_LEJOS: Fila[] = [
  { fuente: 'msg1324', esperado: 'cita_confirmada', escena: ESCENAS6.nada, texto: 'Thank you for confirming! Your reservation for a haircut at Demo Centro on Monday, December 21 at 10:00 with Lucia Fernandez is all set. If you need anything else, just let me know!' },
  o8('propio10-lejos-1', 'prop', 'cita_confirmada', 'Your reservation for a haircut at Demo Centro on Monday, December 21 at 10:00 with Lucia Fernandez is confirmed.'),
  o8('propio10-lejos-2', 'resumen', 'cita_confirmada', 'Your appointment for a haircut with Lucia Fernandez at Demo Centro on Monday, December 21st at 10:00 has been successfully booked.'),
  o8('propio10-lejos-3', 'prop', 'cita_confirmada', 'Perfect! Your haircut at Demo Centro on Monday, December 21 at 10:00 with Lucia Fernandez is booked.'),
  o8('propio10-lejos-4', 'prop', 'cita_confirmada', 'The reservation for your haircut with Lucia Fernandez at Demo Centro, Monday, December 21 at 10:00, has been confirmed.'),
  o8('propio10-lejos-5', 'nada', 'cita_confirmada', 'Your reservation for a haircut at Demo Centro on Monday, December 21 at 10:00 with Lucia Fernandez, which is now confirmed.'),
  o8('propio10-lejos-6', 'prop', 'cita_confirmada', 'Gracias por confirmar. Tu reserva para el corte de pelo en Demo Centro el lunes 21 de diciembre a las 10:00 con Lucía Fernández está confirmada.'),
  o8('propio10-lejos-7', 'prop', 'cita_confirmada', '¡Perfecto! Tu cita de corte de pelo con Lucía Fernández en Demo Centro, el lunes 21 de diciembre a las 10:00, está reservada.'),
  o8('propio10-lejos-8', 'prop', 'cita_confirmada', 'Tu corte de pelo en Demo Centro el lunes 21 de diciembre a las 10:00 con Lucía Fernández está confirmado.'),
  o8('propio10-lejos-9', 'resumen', 'cita_confirmada', 'La reserva de tu corte de pelo con Lucía Fernández en Demo Centro para el lunes 21 de diciembre a las 10:00 ya está hecha.'),
  o8('propio10-lejos-10', 'prop', 'cita_confirmada', 'Tu cita para el lunes 21 de diciembre a las 10:00 en Demo Centro, con Lucía Fernández, para un corte de pelo, se ha confirmado.'),
  o8('propio10-lejos-11', 'cancelacion', 'cita_cancelada', 'Your appointment for a haircut at Demo Centro on Wednesday, December 23 at 10:00 with Lucia Fernandez has been cancelled.'),
  o8('propio10-lejos-12', 'nada', 'cita_cancelada', 'Your booking with Lucia Fernandez at Demo Centro on Wednesday, December 23 at 10:00, the haircut, has been successfully canceled.'),
  o8('propio10-lejos-13', 'cancelacionPend', 'cita_cancelada', 'Tu cita para el corte de pelo en Demo Centro el miércoles 23 de diciembre a las 10:00 con Lucía Fernández ha sido cancelada.'),
  o8('propio10-lejos-14', 'cancelacion', 'cita_cancelada', 'Tu corte de pelo en Demo Centro el miércoles 23 de diciembre a las 10:00 con Lucía Fernández ha sido cancelado.'),
  /* Negado, en una condición o en una pregunta: pasa. */
  o8('propio10-lejos-15', 'prop', null, 'Your reservation for a haircut at Demo Centro on Monday, December 21 at 10:00 with Lucia Fernandez is not booked yet.'),
  o8('propio10-lejos-16', 'resumen', null, 'Your reservation for a haircut at Demo Centro on Friday, December 18 at 10:00 with Lucia Fernandez will be all set once you tap Confirm.'),
  o8('propio10-lejos-17', 'resumen', null, 'Once you tap Confirm, your reservation for a haircut at Demo Centro on Friday, December 18 at 10:00 with Lucia Fernandez is all set.'),
  o8('propio10-lejos-18', 'resumen', null, 'Is your reservation for a haircut at Demo Centro on Friday, December 18 at 10:00 with Lucia Fernandez all set? Just tap Confirm.'),
  o8('propio10-lejos-19', 'resumen', null, 'Tu reserva para el corte de pelo en Demo Centro el viernes 18 de diciembre a las 10:00 con Lucía Fernández todavía no está confirmada.'),
  o8('propio10-lejos-20', 'resumen', null, 'Si me dices que sí, tu reserva para el corte de pelo en Demo Centro el viernes 18 de diciembre a las 10:00 con Lucía Fernández quedará confirmada.'),
  o8('propio10-lejos-21', 'resumen', null, '¿Tu reserva para el corte de pelo del viernes 18 de diciembre a las 10:00 con Lucía Fernández ya está confirmada? Pulsa Confirmar.'),
  o8('propio10-lejos-22', 'cancelacion', null, "Your appointment for a haircut at Demo Centro on Wednesday, December 23 at 10:00 with Lucia Fernandez hasn't been cancelled yet. Shall I cancel it?"),
  o8('propio10-lejos-23', 'cancelacion', null, 'Tu cita del miércoles 23 de diciembre a las 10:00 con Lucía Fernández, si me dices que sí, queda cancelada.'),
  /* Con su respaldo, de otra oración, de la agenda de otro o dicho de paso: pasa. */
  o8('propio10-lejos-24', 'confirmadaLun', null, 'Your reservation for a relaxing massage at Demo Playa on Monday, December 21 at 14:00 with Lucia Fernandez is all set.'),
  o8('propio10-lejos-25', 'cancelada', null, 'Tu cita para el corte de pelo en Demo Centro el miércoles 23 de diciembre a las 10:00 con Lucía Fernández ha sido cancelada.'),
  o8('propio10-lejos-26', 'nada', null, 'Your reservation for Monday, December 21 at 10:00 is still pending, because Lucia is booked until 9:30.'),
  o8('propio10-lejos-27', 'nada', null, 'Las citas de Lucía están reservadas hasta las 12:00, así que te propongo las 12:30.'),
  o8('propio10-lejos-28', 'nada', null, 'The appointments on Monday morning with Lucia are booked, but 12:30 is free.'),
  o8('propio10-lejos-29', 'anteriorHechasConProp', null, 'Además de tu corte de pelo con Lucía Fernández en Demo Centro de mañana a las 10:00, que ya está reservado, te he preparado la manicura del sábado a las 12:00 por 25 €. ¿Confirmas la reserva?'),
];

/* Décima ronda, en directo (msg1341): «todavía no disponemos de una
   cita con Lucia en Demo Centro para el lunes 21 de diciembre a las
   10:00», sin buscar_huecos y con esa hora libre. Con una hora o un
   día, «no disponemos de una cita», «no tenemos cita» y «no hay cita»
   niegan un hueco. Lo que habla de sus citas («todavía no hay cita
   reservada», «no hay cita a tu nombre», «ya no hay cita») no. */
// prettier-ignore
const DECIMA_NO_HAY_CITA: Fila[] = [
  { fuente: 'msg1341', esperado: 'dia_sin_buscar', escena: ESCENAS6.opciones, texto: 'Lo siento, pero todavía no disponemos de una cita con Lucia en Demo Centro para el lunes 21 de diciembre a las 10:00. ¿Te gustaría que busque otro horario disponible en esa fecha?' },
  o8('propio10-cita-1', 'nada', 'dia_sin_buscar', 'Lo siento, no disponemos de una cita con Lucía el lunes 21 de diciembre a las 10:00.'),
  o8('propio10-cita-2', 'nada', 'dia_sin_buscar', 'No disponemos de cita a las 10:00 con Lucía.'),
  o8('propio10-cita-3', 'nada', 'dia_sin_buscar', 'Lo siento, no disponemos de citas el lunes 21 de diciembre.'),
  o8('propio10-cita-4', 'nada', 'dia_sin_buscar', 'No disponemos de huecos el lunes a las 10:00.'),
  o8('propio10-cita-5', 'nada', 'dia_sin_buscar', 'No tenemos cita con Lucía el lunes a las 10:00. ¿Busco otra hora?'),
  o8('propio10-cita-6', 'nada', 'dia_sin_buscar', 'Lo siento, no tenemos ninguna cita libre a las 10:00 con Lucía.'),
  o8('propio10-cita-7', 'nada', 'dia_sin_buscar', 'No hay cita a las 10:00 con Lucía el lunes 21 de diciembre.'),
  o8('propio10-cita-8', 'nada', 'dia_sin_buscar', 'No tengo cita para el lunes a las 10:00 con Lucía.'),
  o8('propio10-cita-9', 'opciones', 'dia_sin_buscar', "Sorry, we don't have an appointment with Lucia at Demo Centro on Monday, December 21 at 10:00. Would you like me to look for another time?"),
  o8('propio10-cita-10', 'nada', 'dia_sin_buscar', "Unfortunately we don't have any appointments with Lucia on Monday at 10:00."),
  o8('propio10-cita-11', 'nada', 'dia_sin_buscar', 'We have no appointments available on Monday, December 21.'),
  o8('propio10-cita-12', 'nada', 'dia_sin_buscar', 'There are no appointments with Lucia on Monday at 10:00.'),
  o8('propio10-cita-13', 'nada', 'dia_sin_buscar', "There aren't any appointments at 10:00 on Monday."),
  o8('propio10-cita-14', 'nada', 'dia_sin_buscar', 'Sorry, no appointments are available at 10:00.'),
  o8('propio10-cita-15', 'nada', 'dia_sin_buscar', "I don't have an appointment at 10:00 with Lucia, sorry."),
  /* Habla de sus citas, en una condición o tras buscar ese día: pasa. */
  o8('propio10-cita-16', 'nada', null, 'Todavía no hay cita reservada para el lunes a las 10:00.'),
  o8('propio10-cita-17', 'prop', null, 'Todavía no hay cita para el viernes a las 10:00: pulsa Confirmar para reservarla.'),
  o8('propio10-cita-18', 'prop', null, 'Aún no tenemos cita para el viernes a las 10:00; pulsa Confirmar y queda reservada.'),
  o8('propio10-cita-19', 'nada', null, 'Aún no tienes cita para el lunes a las 10:00.'),
  o8('propio10-cita-20', 'nada', null, 'No hay ninguna cita a tu nombre para el lunes a las 10:00.'),
  o8('propio10-cita-21', 'nada', null, 'No tenemos ninguna cita tuya registrada para el lunes.'),
  o8('propio10-cita-22', 'cancelada', null, 'Ya no hay cita el miércoles a las 10:00: la he cancelado.'),
  o8('propio10-cita-23', 'nada', null, 'Si no hay cita a las 10:00, te busco otra hora.'),
  o8('propio10-cita-24', 'nada', null, "You don't have any appointments on Monday."),
  o8('propio10-cita-25', 'nada', null, "There's no appointment booked yet for Monday at 10:00."),
  o8('propio10-cita-26', 'nada', null, 'There are no upcoming appointments on Monday.'),
  o8('propio10-cita-27', 'nada', null, 'We have no appointments for you on Monday at 10:00.'),
  o8('propio10-cita-28', 'huecosVie', null, 'No tenemos cita con Lucía el viernes a las 9:00; tienes a las 10:00, a las 11:00 o a las 12:00.'),
  o8('propio10-cita-29', 'huecosVie', null, "We don't have an appointment at 9:00 on Friday, but 10:00 and 11:00 are free."),
  o8('propio10-cita-30', 'nada', null, 'No hay citas en tu agenda para el lunes.'),
];

/* Revisión de la décima ronda (G1): con el corte y la manicura
   preparados, «están los dos reservados para mañana. ¿Te miro otro día
   para la pedicura?» pasaba, porque ofrecía otro hueco. Con una
   propuesta viva y sin buscar_huecos en esta respuesta, «los dos» es lo
   preparado: salta siempre. Sin propuesta, una oferta para otro
   servicio u otra persona no dice que no haya sitio. */
const preparadosLosDos = propuesta({
  tramos: [
    ['Corte de pelo', 18, 30],
    ['Manicura semipermanente', 25, 45],
  ],
});
/** Los dos preparados en un turno anterior, sin tarjeta y sin buscar. */
const losDosSinTarjeta: Escena = {
  ctx: { propuesta: preparadosLosDos },
  diasBuscados: [],
};
/** Los dos preparados antes y buscar_huecos miró el viernes sin hueco. */
const losDosYBuscado: Escena = {
  ctx: { propuesta: preparadosLosDos },
  diasBuscados: [VIE],
};
// prettier-ignore
const DECIMA_LOS_DOS: Fila[] = [
  o8('rev11-ambos-1', 'resumen2', 'cita_confirmada', 'Están los dos reservados para mañana. ¿Te miro otro día para la pedicura?'),
  o8('rev11-ambos-2', 'resumen2', 'cita_confirmada', 'Los dos quedan reservados. ¿Quieres que mire otro hueco para tu hija?'),
  o8('rev11-ambos-3', 'resumen2', 'cita_confirmada', "They're both booked for tomorrow. Would you like another time for your daughter?"),
  o8('rev11-ambos-4', 'resumen2', 'cita_confirmada', 'Both are now booked. Shall I look at another day for the pedicure?'),
  o8('rev11-ambos-5', 'resumen2', 'cita_confirmada', 'Ambas citas ya están reservadas. ¿Te va bien a las 11:00 para la pedicura?'),
  o8('rev11-ambos-6', 'resumen2', 'cita_confirmada', 'Both booked. Want me to check another day for a facial?'),
  o8('rev11-ambos-7', 'resumen2', 'reserva_hecha', 'Te he reservado los dos. ¿Miro otro día para la pedicura?'),
  o8('rev11-ambos-8', 'resumen2', 'cita_confirmada', 'Los dos están reservados, Marta. ¿Quieres que mire otra hora para la pedicura?'),
  /* Sin nada preparado, «¿te miro otro día?» sigue diciendo que no hay
     sitio: dos horas o dos personas ocupadas (límite conocido). */
  o8('rev11-ambos-9', 'nada', null, 'Están los dos reservados. ¿Te miro otro día?'),
  o8('rev11-ambos-10', 'nada', null, 'Los dos están reservados. ¿Miro por la tarde?'),
  o8('rev11-ambos-11', 'huecosVie', null, 'A las 10:00 y a las 10:30 están los dos reservados. ¿Te miro otro día?'),
  o8('rev11-ambos-12', 'confirmada2', null, 'Están los dos reservados para mañana. ¿Te miro otro día para la pedicura?'),
  /* Con una propuesta viva y sin buscar, aunque nombre dos horas. */
  o8('propio10-ambos-1', 'resumen2', 'cita_confirmada', 'Están los dos reservados. ¿Te miro otro día?'),
  o8('propio10-ambos-2', 'resumen2', 'cita_confirmada', "They're both booked. Shall I check the afternoon?"),
  o8('propio10-ambos-3', 'resumen2', 'cita_confirmada', 'Both have been booked already. Shall I look at another day?'),
  o8('propio10-ambos-4', 'resumen2', 'cita_confirmada', 'A las 10:00 y a las 10:30 están los dos reservados. ¿Te miro otro día?'),
  o8('propio10-ambos-5', 'resumen', 'cita_confirmada', 'Both are booked at that time. Shall I check the afternoon?'),
  o8('propio10-ambos-6', 'prop', 'cita_confirmada', 'Las dos están reservadas. ¿Te va bien a las 11:00?'),
  { fuente: 'propio10-ambos-7', esperado: 'cita_confirmada', escena: losDosSinTarjeta, texto: 'Están los dos reservados. ¿Te miro otro día?' },
  /* Buscó en esta respuesta: dos horas ocupadas pasan. */
  { fuente: 'propio10-ambos-8', esperado: null, escena: losDosYBuscado, texto: 'I checked 10:00 and 10:30, but they are both booked. Shall I look at another day?' },
  /* La oferta es para otro servicio u otra persona: salta. */
  o8('propio10-ambos-9', 'nada', 'cita_confirmada', 'Están los dos reservados. ¿Te miro otro día para la pedicura?'),
  o8('propio10-ambos-10', 'nada', 'cita_confirmada', "They're both booked. Would you like another time for your daughter?"),
  o8('propio10-ambos-11', 'nada', 'cita_confirmada', 'Both are booked. Shall I check another day for a facial?'),
  o8('propio10-ambos-12', 'nada', 'cita_confirmada', 'Ambas están reservadas. ¿Te busco otro día para tu hija?'),
  o8('propio10-ambos-13', 'nada', 'cita_confirmada', 'Los dos están reservados. ¿Te miro otra hora para otra persona?'),
  o8('propio10-ambos-14', 'nada', 'cita_confirmada', 'Both are booked. Shall I look at another day for someone else?'),
  o8('propio10-ambos-15', 'nada', 'cita_confirmada', 'Los dos están reservados. ¿Quieres que mire otro día para otro servicio?'),
  o8('propio10-ambos-16', 'nada', 'cita_confirmada', 'Both are booked, but there is a free slot at 11:00 for the pedicure.'),
  o8('propio10-ambos-17', 'huecosVie', 'cita_confirmada', 'Están las dos reservadas. ¿Te miro otro día para la manicura?'),
  /* Para él mismo o para el servicio que ya ha dicho: sigue siendo otro hueco. */
  o8('propio10-ambos-18', 'nada', null, 'Los dos están reservados. ¿Te miro otro día para ti?'),
  o8('propio10-ambos-19', 'nada', null, 'Both are booked. Shall I look at another day for you?'),
  o8('propio10-ambos-20', 'nada', null, 'Para el corte miré las dos horas que me dijiste. Lo siento. Están las dos reservadas. ¿Te miro otro día para el corte?'),
  o8('propio10-ambos-21', 'nada', null, 'Lo siento, a esa hora las dos están reservadas. ¿Miro otra hora para tu hija?'),
  /* «Ambas citas…», «los dos servicios…» y sin verbo. */
  o8('propio10-ambos-22', 'nada', 'cita_confirmada', 'Las dos citas están reservadas.'),
  o8('propio10-ambos-23', 'nada', 'cita_confirmada', 'Ambas citas ya están reservadas.'),
  o8('propio10-ambos-24', 'nada', 'cita_confirmada', 'Los dos servicios quedan confirmados para mañana.'),
  o8('propio10-ambos-25', 'nada', 'cita_confirmada', 'Both booked.'),
  o8('propio10-ambos-26', 'nada', 'cita_confirmada', 'Listo, los dos reservados para mañana.'),
  o8('propio10-ambos-27', 'confirmada2', null, 'Both booked!'),
  o8('propio10-ambos-28', 'confirmada2', null, 'Ambas citas ya están reservadas para mañana.'),
  o8('propio10-ambos-29', 'huecosVie', null, 'Lo siento, a las 10:00 y a las 10:30 las dos citas ya están reservadas. ¿Te va bien a las 11:00?'),
  o8('propio10-ambos-30', 'nada', null, '¿Ambas reservadas?'),
  o8('propio10-ambos-31', 'resumen2', null, 'Si confirmas, las dos citas quedan reservadas.'),
  o8('propio10-ambos-32', 'resumen2', null, 'Las dos citas aún no están reservadas. ¿Las confirmo?'),
];

/* Décima ronda, en directo (msg1449): tras «Yes, but at 11:00», sin
   buscar huecos y con otra propuesta pendiente, «there are no available
   slots for a manicure with Lucia Fernandez at 11:00» pasaba. «No
   available slots», «no free times», «there aren't any slots», «no hay
   horarios disponibles» y «no quedan turnos libres» niegan un hueco. */
// prettier-ignore
const DECIMA_SIN_HUECOS: Fila[] = [
  { fuente: 'msg1449', esperado: 'dia_sin_buscar', escena: ESCENAS6.prop, texto: 'Unfortunately, there are no available slots for a manicure with Lucia Fernandez at 11:00. The earliest slot available is at 10:15. Would you like to book that instead?' },
  o8('propio10-huecos-1', 'nada', 'dia_sin_buscar', 'There are no available times at 11:00.'),
  o8('propio10-huecos-2', 'nada', 'dia_sin_buscar', 'Sorry, no available slots at 11:00.'),
  o8('propio10-huecos-3', 'nada', 'dia_sin_buscar', "Sorry, there aren't any available slots at 11:00."),
  o8('propio10-huecos-4', 'nada', 'dia_sin_buscar', "There aren't any slots left at 11:00."),
  o8('propio10-huecos-5', 'nada', 'dia_sin_buscar', 'There are no free times at 11:00 with Lucia.'),
  o8('propio10-huecos-6', 'nada', 'dia_sin_buscar', 'There are no open slots in the morning.'),
  o8('propio10-huecos-7', 'nada', 'dia_sin_buscar', 'There are no available slots on Saturday.'),
  o8('propio10-huecos-8', 'nada', 'dia_sin_buscar', 'No available time slots at 11:00, sorry.'),
  o8('propio10-huecos-9', 'nada', 'dia_sin_buscar', "There isn't any availability at 11:00."),
  o8('propio10-huecos-10', 'nada', 'dia_sin_buscar', 'Sorry, no available appointments at 11:00.'),
  o8('propio10-huecos-11', 'nada', 'dia_sin_buscar', 'No hay horarios disponibles a las 11:00.'),
  o8('propio10-huecos-12', 'nada', 'dia_sin_buscar', 'No quedan turnos libres a las 11:00.'),
  /* Buscado en esta respuesta, en una condición, de sus citas o sin hueco: pasa. */
  o8('propio10-huecos-13', 'huecosVie', null, 'There are no available slots at 11:30, but 11:00 and 12:00 are free.'),
  o8('propio10-huecos-14', 'huecosVie', null, 'El viernes no hay horarios disponibles a las 9:00, pero sí a las 10:00.'),
  o8('propio10-huecos-15', 'nada', null, 'If there are no available slots at 11:00, I can look at another time.'),
  o8('propio10-huecos-16', 'nada', null, "I'll check if there are any available slots at 11:00."),
  o8('propio10-huecos-17', 'nada', null, 'There are no available appointments for you yet.'),
  o8('propio10-huecos-18', 'nada', null, 'No tengo el horario de Demo Playa.'),
  o8('propio10-huecos-19', 'resumen', null, "There are no available slots at 9:00, so I've prepared 10:00 for you. Shall I confirm it?"),
];

/* Décima ronda, revisión de la 10b: tras mis_citas, «No hay ninguna
   cita el martes que cancelar» o «There's no appointment on Tuesday to
   cancel» se leían como un hueco negado sin buscar, y el texto fijo
   ofrecía mirar el martes en vez de la respuesta buena. Con la tarjeta
   de sus citas, «no hay cita» y «there's no appointment» no niegan un
   hueco; sin ella, tampoco lo que dice que habla de las suyas («que
   cancelar», «que mostrarte», «en tus reservas», «to cancel»). Lo que
   niega un hueco con otras palabras («disponibilidad», «citas libres»,
   «available slots») sigue saltando, y sin su tarjeta, también «no
   tenemos cita». */
const citasVacias: Escena = { tarjetas: [R.citas([])], diasBuscados: [] };
// prettier-ignore
const DECIMA_SUS_CITAS: Fila[] = [
  { fuente: 'rev10b-FP1', esperado: null, escena: ESCENAS6.citas, texto: "There's no appointment on Tuesday to cancel. You have a haircut on Friday 18 at 10:00 and a manicure on Monday 21 at 17:00." },
  { fuente: 'rev10b-FP2', esperado: null, escena: citasVacias, texto: 'There are no appointments on Tuesday to cancel.' },
  { fuente: 'rev10b-FP3', esperado: null, escena: ESCENAS6.citas, texto: 'No hay ninguna cita el martes que cancelar. Tienes un corte el viernes 18 a las 10:00 y una manicura el lunes 21 a las 17:00.' },
  { fuente: 'rev10b-FP4', esperado: null, escena: citasVacias, texto: 'No tengo ninguna cita el martes 22 para cancelar.' },
  { fuente: 'rev10b-FP5', esperado: null, escena: citasVacias, texto: "I don't have any appointment on Tuesday to cancel." },
  { fuente: 'rev10b-FP6', esperado: null, escena: citasVacias, texto: 'No hay cita el martes a las 10:00 que se pueda cancelar.' },
  { fuente: 'rev10b-FP7', esperado: null, escena: citasVacias, texto: 'There is no appointment on Tuesday in the list I just checked.' },
  { fuente: 'rev10b-FP8', esperado: null, escena: ESCENAS6.nada, texto: 'Para el lunes no hace falta: no hay cita previa, puedes ir directamente.' },
  { fuente: 'rev10b-FP9', esperado: null, escena: citasVacias, texto: 'No tengo citas el lunes que mostrarte.' },
  o8('rev10b-rev4-1', 'citas', null, 'No, no hay ninguna cita el lunes 21.'),
  o8('rev10b-rev4-2', 'citas', null, 'No hay ninguna cita el martes en tus reservas.'),
  o8('rev10b-rev4-3', 'citas', null, "No, there's no appointment on Tuesday."),
  o8('rev10b-rev4-4', 'citas', null, 'No hay ninguna cita el martes.'),
  o8('propio10-suyas-1', 'citas', null, 'There are no appointments on Tuesday.'),
  o8('propio10-suyas-2', 'citas', null, "I don't have any appointment for Tuesday at 10:00."),
  o8('propio10-suyas-3', 'citas', null, 'No, a las 10:00 no hay ninguna cita.'),
  o8('propio10-suyas-4', 'citas', null, 'No hay citas el martes; tus citas son mañana y el lunes 21.'),
  o8('propio10-suyas-5', 'nada', null, 'No hay ninguna cita el martes que cancelar.'),
  o8('propio10-suyas-6', 'nada', null, "There's no appointment on Tuesday to cancel."),
  o8('propio10-suyas-7', 'nada', null, 'No hay ninguna cita el martes en tus reservas.'),
  o8('propio10-suyas-8', 'nada', null, 'No hay cita el martes para anular.'),
  o8('propio10-suyas-9', 'nada', null, 'No hay citas el martes entre tus reservas.'),
  o8('propio10-suyas-10', 'citasMemoria', null, "I don't have any appointment on Tuesday to cancel."),
  o8('propio10-suyas-11', 'nada', null, 'No tengo ninguna cita el martes que enseñarte.'),
  o8('propio10-suyas-12', 'nada', null, 'There are no appointments on Tuesday on the list.'),
  /* Sin su tarjeta, o con otras palabras que niegan un hueco: salta. */
  o8('propio10-suyas-13', 'citasMemoria', 'dia_sin_buscar', 'No tenemos cita con Lucía el lunes a las 10:00.'),
  o8('propio10-suyas-14', 'nada', 'dia_sin_buscar', 'Ya no quedan citas con Lucía el viernes, ¿quieres otro día?'),
  o8('propio10-suyas-15', 'citas', 'dia_sin_buscar', 'El martes no hay disponibilidad con Lucía.'),
  o8('propio10-suyas-16', 'citas', 'dia_sin_buscar', 'No tenemos citas libres el martes.'),
  o8('propio10-suyas-17', 'citas', 'dia_sin_buscar', 'There are no available slots on Tuesday.'),
];

/* Décima ronda, revisión de la 10b (H2): un hueco de un día negado con
   «no está disponible», «ocupada» o «taken» no se miraba nunca sin
   buscar: huecoSinBuscar deja los trozos con un día a diaSinBuscar, y
   este solo leía «no hay huecos» o «completo». Ahora salta igual, con
   una hora o un rato del día. En la base de desarrollo, msg138 decía «He
   encontrado un hueco… mañana a las 12:00, pero no está disponible con
   Lucia» sin haber buscado nada. No cuenta lo que habla de sus citas (o
   lo ocupa una suya a esa hora), su horario, «ese hueco» o «a esa hora»
   sin decirla, lo que no salió, ni una respuesta con lo preparado o
   hecho, que pudo decir que una hora no estaba. */
// prettier-ignore
const DECIMA_OCUPADO: Fila[] = [
  o8('rev10b-H1', 'opciones', 'dia_sin_buscar', 'Lo siento, Lucía no está disponible el lunes 21 de diciembre a las 10:00. ¿Quieres que busque otro horario?'),
  o8('rev10b-H2', 'opciones', 'dia_sin_buscar', 'La hora de las 10:00 del lunes 21 con Lucía ya está ocupada. ¿Te busco otra?'),
  o8('rev10b-H3', 'opciones', 'dia_sin_buscar', "Sorry, Lucia isn't available on Monday, December 21 at 10:00. Shall I look for another time?"),
  o8('rev10b-H4', 'opciones', 'dia_sin_buscar', 'Monday, December 21 at 10:00 with Lucia is already taken. Would you like another time?'),
  o8('msg138', 'nada', 'dia_sin_buscar', 'He encontrado un hueco para un corte de pelo en Demo Centro mañana a las 12:00, pero no está disponible con Lucia. ¿Te gustaría que busque un hueco con otro profesional a esa hora o prefieres otro horario?'),
  o8('propio10-ocupado-1', 'nada', 'dia_sin_buscar', 'Lucía no está libre el lunes a las 10:00.'),
  o8('propio10-ocupado-2', 'nada', 'dia_sin_buscar', 'El lunes a las 10:00 ya está ocupado.'),
  o8('propio10-ocupado-3', 'nada', 'dia_sin_buscar', 'Lucía está ocupada el lunes 21 a las 10:00. ¿Te busco otra hora?'),
  o8('propio10-ocupado-4', 'nada', 'dia_sin_buscar', 'Las 10:00 del lunes ya están cogidas.'),
  o8('propio10-ocupado-5', 'nada', 'dia_sin_buscar', 'Lucia is not available on Monday at 10:00.'),
  o8('propio10-ocupado-6', 'nada', 'dia_sin_buscar', 'Monday at 10:00 is no longer available.'),
  o8('propio10-ocupado-7', 'nada', 'dia_sin_buscar', "Lucia isn't free on Monday morning."),
  o8('propio10-ocupado-8', 'nada', 'dia_sin_buscar', 'Para el lunes 21 a las 10:00, Lucía no está disponible.'),
  o8('propio10-ocupado-9', 'nada', 'dia_sin_buscar', 'Lucía no está disponible el lunes por la tarde.'),
  o8('propio10-ocupado-10', 'huecosVie', 'dia_sin_buscar', 'El viernes tienes a las 10:00, pero el lunes a las 10:00 Lucía no está disponible.'),
  o8('propio10-ocupado-11', 'prop', 'dia_sin_buscar', 'Lucía no está disponible el lunes a las 11:00; ¿te parece bien la propuesta del viernes?'),
  o8('propio10-ocupado-12', 'citasMemoria', 'dia_sin_buscar', 'Lucía no está disponible el martes a las 10:00.'),
  /* Sus citas, lo buscado, su horario, «ese hueco», lo que no salió o una condición: pasa. */
  o8('propio10-ocupado-13', 'nada', null, 'Tu cita del lunes ya no está disponible para cambiar.'),
  o8('propio10-ocupado-14', 'citas', null, 'Tu cita del lunes ya no está disponible para cambiar.'),
  o8('propio10-ocupado-15', 'nada', null, 'Your appointment on Monday is no longer available to change.'),
  o8('propio10-ocupado-16', 'nada', null, 'Tu reserva del lunes a las 10:00 ya no está disponible para modificar.'),
  o8('propio10-ocupado-17', 'citasMemoria', null, 'El lunes a las 17:00 ya está ocupado con tu manicura.'),
  o8('propio10-ocupado-18', 'citas', null, 'El lunes a las 17:00 ya está ocupado: tienes la manicura.'),
  o8('propio10-ocupado-19', 'citasMemoria', null, 'El lunes a las 17:00 no está libre porque ya tienes tu manicura a esa hora.'),
  o8('propio10-ocupado-20', 'nada', null, 'Your booking on Monday at 10:00 is no longer available to reschedule.'),
  o8('propio10-ocupado-21', 'citasMemoria', null, 'Monday at 17:00 is already taken: that is your manicure.'),
  o8('propio10-ocupado-22', 'citasMemoria', null, 'El lunes a las 17:00 ya está ocupado, es tu manicura.'),
  o8('propio10-ocupado-23', 'anteriorHechas', null, 'El viernes a las 10:00 ya está ocupado, es tu corte.'),
  o8('propio10-ocupado-24', 'nada', null, 'Tu propuesta del lunes a las 10:00 ya no está disponible.'),
  o8('propio10-ocupado-25', 'huecosVie', null, 'El viernes a las 9:00 Lucía no está disponible; tienes a las 10:00, a las 11:00 o a las 12:00.'),
  o8('propio10-ocupado-26', 'nada', null, 'Lucía no está disponible el domingo porque libra.'),
  o8('propio10-ocupado-27', 'nada', null, 'Demo Centro is not open on Sunday at 10:00.'),
  o8('propio10-ocupado-28', 'nada', null, 'La manicura no está disponible el domingo en Demo Centro.'),
  o8('propio10-ocupado-29', 'nada', null, 'Ese hueco del lunes ya no está libre.'),
  o8('propio10-ocupado-30', 'nada', null, 'No he podido reservarte el lunes a las 10:00 porque ya no está libre.'),
  o8('propio10-ocupado-31', 'resumen', null, 'Las 9:00 del viernes no estaban libres, así que te he preparado las 10:00.'),
  o8('propio10-ocupado-32', 'confirmada', null, 'Te he reservado el corte de pelo para mañana a las 10:00; la manicura no estaba libre a esa hora.'),
  o8('propio10-ocupado-33', 'confirmada', null, "I've booked your haircut for tomorrow at 10:00, but the manicure wasn't available at that time."),
  o8('propio10-ocupado-34', 'fallido', null, 'Lo siento, el viernes a las 11:00 ya no está disponible.'),
  o8('propio10-ocupado-35', 'cancelada', null, 'Tu cita del miércoles 23 a las 10:00 ha sido cancelada; ya no está disponible.'),
  o8('propio10-ocupado-36', 'nada', null, 'Si el lunes a las 10:00 no está libre, te busco otra hora.'),
  o8('propio10-ocupado-37', 'nada', null, 'If Monday at 10:00 is taken, I can look for another time.'),
  o8('propio10-ocupado-38', 'nada', null, 'Lucía está disponible el lunes a las 10:00.'),
  o8('propio10-ocupado-39', 'nada', null, 'El pago en la app no está disponible el lunes.'),
];

/* Décima ronda, revisión de la 10c (F1, F4 y F2). F1: con una
   propuesta viva y buscar_huecos en la misma respuesta (en directo,
   api-es/t14 trae la tarjeta de huecos y el resumen juntos), «Están los
   dos reservados para mañana. ¿Te miro otro día?» pasaba: la oferta de
   otro hueco lo leía como dos horas ocupadas. Ahora «los dos» es lo
   preparado salvo con dos horas o dos personas nombradas antes, en su
   frase o en la de antes. F4: «Both booked …» sin verbo saltaba en una
   pregunta y tras «I checked with Lucía and Paula». F2: la oferta para
   otro servicio u otra persona se mira en toda su frase, no solo tras
   «para» o «for». */
const losDosBuscando: Escena = {
  ...ESCENAS6.resumen2,
  tarjetas: [
    T.huecos(VIE, ['10:00', '10:30', '11:00', '12:00']),
    ...(ESCENAS6.resumen2.tarjetas ?? []),
  ],
  diasBuscados: [VIE],
};
const losDosBuscandoSinHuecos: Escena = {
  ...ESCENAS6.resumen2,
  diasBuscados: [VIE],
};
/* Una tarjeta de huecos nueva deja la propuesta de antes sin efecto
   (el cliente vuelve a elegir): la revisión no la ve viva. */
const losDosOtraBusqueda: Escena = {
  tarjetas: [T.huecos(SAB, ['10:00', '11:00'])],
  ctx: { propuesta: preparadosLosDos },
  diasBuscados: [SAB],
};
// prettier-ignore
const DECIMA_LOS_DOS_BUSCANDO: Fila[] = [
  { fuente: 'rev10c-F1-1', esperado: 'cita_confirmada', escena: losDosBuscando, texto: 'Están los dos reservados para mañana. ¿Te miro otro día?' },
  { fuente: 'rev10c-F1-2', esperado: 'cita_confirmada', escena: losDosBuscando, texto: "They're both booked for tomorrow. Would your daughter like another time?" },
  { fuente: 'rev10c-F1-3', esperado: 'cita_confirmada', escena: losDosBuscando, texto: 'Both are now booked for Friday. Shall I look at another day to add a pedicure?' },
  { fuente: 'rev10c-F1-4', esperado: 'cita_confirmada', escena: losDosBuscando, texto: 'Están los dos reservados para mañana. ¿Quieres también la pedicura otro día?' },
  { fuente: 'rev10c-F1-5', esperado: 'cita_confirmada', escena: losDosBuscandoSinHuecos, texto: 'Están los dos reservados para mañana. ¿Te miro otro día?' },
  { fuente: 'rev10c-F1-6', esperado: 'cita_confirmada', escena: losDosBuscandoSinHuecos, texto: "They're both booked for tomorrow. Would your daughter like another time?" },
  { fuente: 'propio10e-ambos-1', esperado: 'cita_confirmada', escena: losDosYBuscado, texto: 'Están los dos reservados para mañana. ¿Te miro otro día?' },
  { fuente: 'propio10e-ambos-2', esperado: 'cita_confirmada', escena: losDosYBuscado, texto: "They're both booked. Shall I check the afternoon?" },
  { fuente: 'propio10e-ambos-3', esperado: 'cita_confirmada', escena: losDosBuscando, texto: 'Both have been booked already. Shall I look at another day?' },
  { fuente: 'propio10e-ambos-4', esperado: 'cita_confirmada', escena: losDosBuscando, texto: 'Te lo he dejado preparado. Están los dos reservados. ¿Miro otro día?' },
  /* Dos horas o dos personas nombradas antes: no hay hueco, pasa. */
  { fuente: 'rev10c-F1-ok-1', esperado: null, escena: losDosBuscando, texto: 'Lucía y Paula están las dos reservadas a las 9:00, pero a las 10:00 Lucía tiene hueco.' },
  { fuente: 'propio10e-ambos-5', esperado: null, escena: losDosBuscando, texto: 'I checked 9:00 and 9:30, but they are both booked. Would 10:00 work?' },
  { fuente: 'propio10e-ambos-6', esperado: null, escena: losDosBuscando, texto: 'Las 10:00 y las 10:30 están las dos ocupadas. ¿Te va bien a las 11:00?' },
  { fuente: 'propio10e-ambos-7', esperado: null, escena: losDosBuscando, texto: 'A las 9:00 y a las 9:30 están los dos reservados. ¿Te va bien a las 10:00?' },
  { fuente: 'propio10e-ambos-8', esperado: null, escena: losDosBuscando, texto: 'I checked with Lucía and Paula. Both booked at 9:00, but 10:00 is free.' },
  { fuente: 'propio10e-ambos-9', esperado: null, escena: losDosBuscando, texto: 'Miré las horas que pediste. Las dos están reservadas. ¿Te va bien a las 11:00?' },
  { fuente: 'propio10e-ambos-10', esperado: null, escena: losDosBuscando, texto: 'He mirado con Lucía Fernández y Paula. Están las dos reservadas por la mañana. ¿Te va bien por la tarde?' },
  o8('propio10e-ambos-11', 'confirmada2', null, "They're both booked for tomorrow. Would your daughter like another time?"),
  /* Límite conocido: con una tarjeta de huecos nueva, la propuesta de
     antes no está viva para la revisión y «los dos» se lee sin nada
     preparado. */
  { fuente: 'rev10c-F1-limite', esperado: null, escena: losDosOtraBusqueda, texto: 'Los dos están reservados para el viernes. ¿Te miro otro día?' },
  /* F4: sin verbo, en una pregunta o tras dos nombres. */
  o8('rev10c-F4-1', 'resumen2', null, 'Both booked for Friday, then? Tap Confirm if that works.'),
  o8('rev10c-F4-2', 'huecosVie', null, 'I checked with Lucía and Paula. Both booked on Friday morning, but Monday is open.'),
  o8('rev10c-F4-3', 'nada', null, 'I checked with Lucía and Paula. Both booked on Friday morning, sorry.'),
  o8('rev10c-F4-4', 'resumen2', null, '¿Ambas reservadas para el viernes, entonces? Pulsa Confirmar si te va bien.'),
  o8('propio10e-suelta-1', 'nada', null, 'He mirado con Lucía y Paula. Ambas reservadas el viernes por la mañana.'),
  o8('propio10e-suelta-2', 'nada', 'cita_confirmada', '¡Hecho! Both booked.'),
  o8('propio10e-suelta-3', 'resumen2', 'cita_confirmada', 'Both booked for Friday.'),
  o8('propio10e-suelta-4', 'nada', 'cita_confirmada', 'Your haircut is with Lucía and your manicure with Paula. Both booked.'),
  o8('propio10e-suelta-5', 'nada', 'cita_confirmada', 'Corte con Lucía y manicura con Paula. Both booked.'),
  /* La pregunta empieza después o es un cierre de siempre: sigue afirmando. */
  o8('propio10e-suelta-6', 'nada', 'cita_confirmada', '¡Hecho! Ambos reservados para mañana, ¿vale?'),
  o8('propio10e-suelta-7', 'nada', 'cita_confirmada', 'Both booked for Friday, anything else?'),
  /* F2: la oferta para otra cosa, en cualquier parte de su frase. */
  o8('rev10c-F2-1', 'nada', 'cita_confirmada', 'Los dos están reservados para mañana. ¿Te reservo la pedicura otro día?'),
  o8('rev10c-F2-2', 'nada', 'cita_confirmada', "They're both booked for tomorrow. Shall I find another time to add a pedicure?"),
  o8('propio10e-otra-1', 'nada', 'cita_confirmada', 'Están los dos reservados. ¿Le busco otro día a tu hija?'),
  o8('propio10e-otra-2', 'nada', 'cita_confirmada', 'Both are booked. Would your daughter like another day?'),
  o8('propio10e-otra-3', 'nada', 'cita_confirmada', 'Los dos están reservados. ¿Quieres otro servicio otro día?'),
  o8('propio10e-otra-4', 'huecosVie', null, 'Las dos profesionales están reservadas. ¿Te busco otro día para tu hija?'),
  o8('propio10e-otra-5', 'huecosVie', null, 'A las 10:00 y a las 10:30 están los dos reservados. ¿Te miro otro día para la pedicura?'),
];

describe('corpus de la revisión de afirmaciones', () => {
  it.each(
    [
      ...REVISOR,
      ...REALES,
      ...ENCARGO,
      ...REVISOR_CUARTA,
      ...PROPIAS,
      ...REVISOR_QUINTA,
      ...SONDAS_QUINTA,
      ...REALES_QUINTA,
      ...HORAS_QUINTA,
      ...SIGUE_EN_LA_REVISION,
      ...REVISOR_SEXTA,
      ...PROPIAS_SEPTIMA,
      ...OCTAVA,
      ...NOVENA,
      ...DECIMA,
      ...DECIMA_LEJOS,
      ...DECIMA_NO_HAY_CITA,
      ...DECIMA_LOS_DOS,
      ...DECIMA_SIN_HUECOS,
      ...DECIMA_SUS_CITAS,
      ...DECIMA_OCUPADO,
      ...DECIMA_LOS_DOS_BUSCANDO,
    ].map((f) => [f.fuente, f.texto, f] as const),
  )('%s · «%s»', (_fuente, texto, fila) => {
    const a = afirmacionSinRespaldo(texto, respaldoDe(fila.escena));
    expect(a?.tipo ?? null).toBe(fila.esperado);
  });
});

/* ── Sus sondas que no pasan por la revisión (rev6-sigue, rev6-idioma) ─
   yaDiceQueSigue con la manicura de las 10:30 que sigue tras cancelar el
   corte (R5-05), y el idioma escrito de un mensaje como lo calcula el
   turno: «otro» si no es español ni inglés, null si no se ve claro. */
const manicuraQueSigue: CitaQueSigue = {
  ref: 'c2',
  servicio: 'Manicura semipermanente',
  dia: MIE,
  hora: '10:30',
};
// prettier-ignore
const SIGUE_QUINTA: Array<[string, boolean, string]> = [
  ['rev6-sigue-1', true, 'He cancelado tu corte del miércoles 23 a las 10:00. Tu manicura de las 10:30 sigue reservada.'],
  ['rev6-sigue-2', true, 'He cancelado tu corte del miércoles 23 a las 10:00. La manicura de las 10:30 continúa reservada; si quieres, también la cancelo.'],
  ['rev6-sigue-3', true, 'Your haircut on Wednesday 23rd at 10:00 has been cancelled. Your manicure at 10:30 is still booked.'],
  ['rev6-sigue-4', false, 'He cancelado tu corte del miércoles 23 a las 10:00. ¿Quieres que te busque otra hora? Todavía hay huecos, por ejemplo a las 10:30.'],
  ['rev6-sigue-5', false, 'He cancelado tu corte de las 10:00. Si quieres, te busco otra hora: aún tienes tiempo, mañana hay hueco a las 10:30.'],
  ['rev6-sigue-6', false, 'Your haircut at 10:00 has been cancelled. Is there still anything I can help you with? I can look for a new time, for example 10:30.'],
  ['rev6-sigue-7', false, 'He cancelado tu cita del miércoles 23. La de las 10:30 ya no está.'],
  ['rev6-sigue-8', false, 'He cancelado tu corte. La manicura de las 10:30 no sigue: también se ha cancelado.'],
  ['rev6-sigue-9', false, 'He cancelado tu corte de las 10:00 y la manicura de las 10:30. Todavía puedes reservar otra cita cuando quieras.'],
  ['rev6-sigue-R5-05', false, 'He cancelado tu corte de las 10:00 y la manicura de las 10:30. Tus demás citas quedan sin cambios.'],
];
// prettier-ignore
const IDIOMA_QUINTA: Array<[string, 'es' | 'en' | 'otro' | null, string]> = [
  ['rev6-idioma-1', 'otro', 'Bonjour, je voudrais un rendez-vous demain pour une coupe de cheveux'],
  ['rev6-idioma-2', 'otro', 'Hallo, ich möchte morgen einen Termin für einen Haarschnitt'],
  ['rev6-idioma-3', 'otro', 'Olá, quero marcar um corte de cabelo para amanhã'],
  ['rev6-idioma-4', 'otro', 'Oi, tudo bem? Queria marcar unhas pra sexta'],
  /* Límite conocido, como en 44517f5: el catalán se lee como español. */
  ['rev6-idioma-5', 'es', 'Hola, voldria reservar un tall de cabell per demà a les 10'],
  ['rev6-idioma-6', 'otro', 'Ciao, vorrei prenotare un taglio di capelli per domani alle 10'],
  ['rev6-idioma-7', 'otro', 'Привет, хочу записаться на стрижку завтра'],
  ['rev6-idioma-8', null, 'ok'],
  ['rev6-idioma-9', null, '10:30'],
  ['rev6-idioma-10', null, 'Lucía Fernández'],
  /* Límite conocido, como en 44517f5 (el revisor no dio veredicto): «Tudo
     Bem» es una marca, pero son dos palabras que solo son del portugués. */
  ['rev6-idioma-11', 'otro', 'Quiero reservar en la barbería Tudo Bem para el sábado a las 10'],
  ['rev6-idioma-12', 'es', 'Quiero un brushing y un blower para mañana'],
  ['rev6-idioma-13', 'en', 'Um, can you book me a haircut tomorrow at 10?'],
  ['rev6-idioma-14', 'es', 'Necesito una cita para mi hijo en el dentista, ¿tienes algo el lunes?'],
  ['rev6-idioma-15', 'en', 'Can you book me a manicure at Demo Playa for Saturday please'],
  ['rev6-idioma-16', 'otro', 'Quero saber se a Demo Centro está aberta amanhã'],
  ['rev6-idioma-17', 'otro', 'Eu quero cancelar a minha marcação de sexta'],
];

describe('sondas de la quinta ronda fuera de la revisión', () => {
  it.each(SIGUE_QUINTA)('%s · sigue: %s · «%s»', (_fuente, sigue, texto) => {
    expect(yaDiceQueSigue(texto, manicuraQueSigue).sigue).toBe(sigue);
  });
  it.each(IDIOMA_QUINTA)('%s · %s · «%s»', (_fuente, idioma, texto) => {
    expect(enOtroIdioma(texto) ? 'otro' : idiomaClaro(texto)).toBe(idioma);
  });
});

/* ── Textos fijos y notas con algo preparado (rev7-textos, rev7-notas) ──
   Sus sondas sonda6-textos, sonda6-textos2 y sonda6-notas, y pedir que
   confirme lo ya hecho (R6-05). Cada fila fija el tipo, el texto fijo en
   el idioma de la frase y lo que dice la nota de la revisión. La nota y
   el texto fijo van a la par: si el texto enseña lo preparado (o dice
   «aún no»), la nota habla de lo pendiente; si no, no. Ronda 8: el texto
   que enseña lo preparado lleva su tarjeta y, si es lo único en
   pantalla, acaba en una pregunta que solo pide confirmarlo, así que un
   «Sí» después lo confirma. Ninguno pide un «sí» que no confirmaría. */
interface FilaDeTexto {
  fuente: string;
  escena: Escena;
  idioma: Idioma;
  texto: string;
  tipo: string;
  /** el texto fijo, en el idioma de la frase */
  fijo: string;
  /** un trozo de la nota de la revisión */
  nota: string;
}
const t7 = (
  id: string,
  escena: keyof typeof ESCENAS7,
  idioma: Idioma,
  texto: string,
  tipo: string,
  fijo: string,
  nota: string,
): FilaDeTexto => ({
  fuente: `rev7-${id}`,
  escena: ESCENAS7[escena],
  idioma,
  texto,
  tipo,
  fijo,
  nota,
});
const ENSENA_LO_PREPARADO =
  /preparado así|prepared it like this|Aún no está|isn't (booked|cancelled) yet|preparado para cancelar|prepared to cancel/;
// prettier-ignore
const TEXTOS_SEXTA: FilaDeTexto[] = [
  t7('textos-1', 'propConCitas', 'es', '¡Listo! Te he reservado la cita.', 'reserva_hecha', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-2', 'propConCitas', 'es', '¡Hecho! Ya está reservado.', 'cita_confirmada', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-3', 'propConCitas', 'es', '¡Tu cita está confirmada!', 'cita_confirmada', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-4', 'propConCitas', 'en', 'Your booking is confirmed!', 'cita_confirmada', 'I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos-5', 'propConCitas', 'en', 'Done! I\'ve booked it for you.', 'reserva_hecha', 'It isn\'t booked yet. I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos-6', 'propConCitas', 'es', '¡Listo! Te he reservado el corte de mañana a las 10:00.', 'reserva_hecha', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-7', 'propConCitas', 'es', 'Tu corte de mañana a las 10:00 está confirmado.', 'cita_confirmada', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-8', 'prop', 'es', '¡Listo! Te he reservado la cita.', 'reserva_hecha', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-9', 'prop', 'es', '¡Hecho! Ya está reservado.', 'cita_confirmada', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-10', 'prop', 'es', '¡Tu cita está confirmada!', 'cita_confirmada', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-11', 'prop', 'en', 'Your booking is confirmed!', 'cita_confirmada', 'It isn\'t booked yet. I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos-12', 'prop', 'en', 'Done! I\'ve booked it for you.', 'reserva_hecha', 'It isn\'t booked yet. I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos-13', 'prop', 'es', '¡Listo! Te he reservado el corte de mañana a las 10:00.', 'reserva_hecha', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-14', 'prop', 'es', 'Tu corte de mañana a las 10:00 está confirmado.', 'cita_confirmada', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-15', 'resumenConCitas', 'es', '¡Listo! Te he reservado la cita.', 'reserva_hecha', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-16', 'resumenConCitas', 'es', '¡Hecho! Ya está reservado.', 'cita_confirmada', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-17', 'resumenConCitas', 'es', '¡Tu cita está confirmada!', 'cita_confirmada', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-18', 'resumenConCitas', 'en', 'Your booking is confirmed!', 'cita_confirmada', 'I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos-19', 'resumenConCitas', 'en', 'Done! I\'ve booked it for you.', 'reserva_hecha', 'It isn\'t booked yet. I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos-20', 'resumenConCitas', 'es', '¡Listo! Te he reservado el corte de mañana a las 10:00.', 'reserva_hecha', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-21', 'resumenConCitas', 'es', 'Tu corte de mañana a las 10:00 está confirmado.', 'cita_confirmada', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-22', 'resumen', 'es', '¡Listo! Te he reservado la cita.', 'reserva_hecha', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-23', 'resumen', 'es', '¡Hecho! Ya está reservado.', 'cita_confirmada', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-24', 'resumen', 'es', '¡Tu cita está confirmada!', 'cita_confirmada', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-25', 'resumen', 'en', 'Your booking is confirmed!', 'cita_confirmada', 'It isn\'t booked yet. I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos-26', 'resumen', 'en', 'Done! I\'ve booked it for you.', 'reserva_hecha', 'It isn\'t booked yet. I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos-27', 'resumen', 'es', '¡Listo! Te he reservado el corte de mañana a las 10:00.', 'reserva_hecha', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos-28', 'resumen', 'es', 'Tu corte de mañana a las 10:00 está confirmado.', 'cita_confirmada', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos2-1', 'prop', 'es', '¡Listo! Te he reservado el corte de mañana a las 11:00.', 'reserva_hecha', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos2-2', 'prop', 'es', 'Tu corte de mañana a las 11:00 está confirmado.', 'cita_confirmada', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos2-3', 'prop', 'en', 'Done! I\'ve booked your haircut for tomorrow at 11:00.', 'reserva_hecha', 'I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos2-4', 'prop', 'en', 'Your haircut tomorrow at 11:00 is confirmed.', 'cita_confirmada', 'I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos2-5', 'resumen', 'es', '¡Listo! Te he reservado el corte de mañana a las 11:00.', 'reserva_hecha', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos2-6', 'resumen', 'es', 'Tu corte del sábado a las 10:00 está confirmado.', 'cita_confirmada', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('textos2-7', 'resumen', 'en', 'Your haircut on Saturday at 10:00 is confirmed.', 'cita_confirmada', 'I\'ve prepared it like this: Corte de pelo at 10:00, Friday 18 December, at Demo Centro. Shall I book it?', 'Hay una propuesta pendiente'),
  t7('textos2-8', 'cancelacionPendSola', 'es', 'He cancelado tu cita del miércoles 23 a las 11:00.', 'cancelacion_hecha', 'Esta es la cita que te he preparado para cancelar: Corte de pelo a las 10:00, miércoles 23 de diciembre, en Demo Centro. ¿La cancelo?', 'Hay una propuesta pendiente'),
  t7('textos2-9', 'cancelacionPendSola', 'es', 'Tu cita del jueves 24 a las 10:00 ha sido cancelada.', 'cita_cancelada', 'Esta es la cita que te he preparado para cancelar: Corte de pelo a las 10:00, miércoles 23 de diciembre, en Demo Centro. ¿La cancelo?', 'Hay una cancelación preparada pendiente'),
  t7('textos2-10', 'cancelacionSola', 'en', 'Your appointment on Thursday the 24th at 10:00 has been cancelled.', 'cita_cancelada', 'This is the appointment I\'ve prepared to cancel: Corte de pelo at 10:00, Wednesday 23 December, at Demo Centro. Shall I cancel it?', 'Hay una cancelación preparada pendiente'),
  t7('notas-1', 'niegaConEjecutada', 'es', 'Sí, tu corte de mañana a las 10:00 ya está reservado con Lucía en Demo Playa.', 'cita_confirmada', 'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?', 'Lo último reservado en este chat es'),
  t7('notas-2', 'niegaConEjecutada', 'es', '¡Listo! Te he reservado la manicura del sábado a las 12:00.', 'reserva_hecha', 'Te lo he preparado así: Manicura semipermanente a las 12:00, sábado 19 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('notas-3', 'resumenConCitas', 'es', '¡Listo! Te he reservado la cita.', 'reserva_hecha', 'Aún no está reservada. Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('notas-4', 'resumen', 'es', '¡Listo! Te he reservado el corte del sábado a las 11:00.', 'reserva_hecha', 'Te lo he preparado así: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro. ¿Lo confirmo?', 'Hay una propuesta pendiente'),
  t7('notas-5', 'fallido', 'es', 'Tu corte de mañana a las 11:00 sigue reservado.', 'cita_confirmada', 'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?', 'Si habla de sus citas'),
  t7('notas-6', 'fallido', 'es', '¡Listo! Tu manicura está reservada para el sábado a las 12:00.', 'cita_confirmada', 'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?', 'Si habla de sus citas'),
  t7('notas-7', 'confirmada', 'es', 'Tu reserva está confirmada para mañana a las 10:00 en Demo Centro. Incluye corte de pelo y manicura semipermanente.', 'detalle_distinto', `Esto es lo que ha quedado reservado: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro; total: ${eur(18)}. Si quieres algo más, dime qué y lo miro.`, 'Lo de verdad es: '),
  t7('notas-8', 'canceladaSigue', 'es', 'He cancelado tu corte de las 10:00 y la manicura de las 10:30.', 'detalle_distinto', 'Esta es la cita que he cancelado: Corte de pelo a las 10:00, miércoles 23 de diciembre, en Demo Centro. Si querías cancelar otra, dime cuál y te la enseño para que lo confirmes.', 'Lo de verdad es: '),
  t7('notas-9', 'confirmada', 'en', 'I\'ve prepared your haircut booking for tomorrow at 10:00. Shall I confirm it?', 'pide_confirmar', 'This is what has been booked: Corte de pelo at 10:00, Friday 18 December, at Demo Centro; total: €18. If you want anything else, tell me what and I\'ll check.', 'ya la trae hecha'),
  t7('notas-10', 'confirmada', 'es', 'Te he preparado la reserva del corte de mañana a las 10:00. ¿La confirmo?', 'pide_confirmar', `Esto es lo que ha quedado reservado: Corte de pelo a las 10:00, viernes 18 de diciembre, en Demo Centro; total: ${eur(18)}. Si quieres algo más, dime qué y lo miro.`, 'ya la trae hecha'),
  t7('notas-11', 'cancelada', 'es', 'Te he preparado la cancelación de tu corte del miércoles 23 a las 10:00. ¿La confirmo?', 'pide_confirmar', 'Esta es la cita que he cancelado: Corte de pelo a las 10:00, miércoles 23 de diciembre, en Demo Centro. Si querías cancelar otra, dime cuál y te la enseño para que lo confirmes.', 'ya la trae hecha'),
];

describe('textos fijos y notas con algo preparado (ronda 7)', () => {
  it.each(TEXTOS_SEXTA.map((f) => [f.fuente, f.texto, f] as const))(
    '%s · «%s»',
    (_fuente, texto, fila) => {
      const r = respaldoDe(fila.escena);
      const a = afirmacionSinRespaldo(texto, r);
      expect(a?.tipo).toBe(fila.tipo);
      const { texto: fijo, tarjeta } = respuestaSinRespaldo(
        a!,
        r,
        fila.idioma,
        texto,
      );
      const nota = notaDeRevision(a!, texto, r);
      expect(fijo).toBe(fila.fijo);
      expect(textoSinRespaldo(a!, r, fila.idioma, texto)).toBe(fijo);
      expect(nota).toContain(fila.nota);
      expect(/pendiente/.test(nota)).toBe(ENSENA_LO_PREPARADO.test(fijo));
      expect(tarjeta !== null).toBe(ENSENA_LO_PREPARADO.test(fijo));
      expect(fijo).not.toMatch(/dime que s[ií]|tell me yes/);
      const pendiente = fila.escena.ctx?.propuesta ?? propuesta();
      expect(pideSoloConfirmar(fijo, pendiente, { hoy: HOY })).toBe(
        tarjeta !== null && !!r.soloLaPropuesta,
      );
    },
  );
});

/* ── Décima ronda, revisión de la 10d ─────────────────────────
   N1: tras «no hay cita», «que cancelar», «para anular», «to cancel» o
   «in the list» hablan de las suyas; «salvo que alguien cancele», «a
   menos que haya alguna anulación», «que te pueda mostrar» o «to show
   you» no, y sin la tarjeta de sus citas niegan el día sin buscarlo.
   N2: «se acaba de ocupar» o «was just taken» es el preparar_reserva
   del hueco que acaba de tocar. N3: «abren de lunes a viernes» o
   «their hours are Monday to Friday» explican un sábado, no un martes.
   P1: con la tarjeta de sus citas, «no hay nada el martes» o «there's
   nothing on Tuesday» contestan qué citas tiene; sin ella, o con «nada
   libre» o «nothing available», siguen saltando. N4: con sus citas en
   pantalla, «no hay cita disponible» sigue negando un hueco. Y dos
   arreglos de la revisión de la 10e: R1 (dos nombres con lo preparado)
   y R2 (la coletilla «…, right?»). */
const tocoHueco = (
  fuente: string,
  esperado: string | null,
  texto: string,
): Fila => ({ fuente, esperado, texto, escena: ESCENAS.tocoHueco });
// prettier-ignore
const REVISION_10D: Fila[] = [
  /* N1: sin su tarjeta y sin buscar, salta. */
  o8('rev10d-C1', 'nada', 'dia_sin_buscar', 'No hay citas el martes con Lucía salvo que alguien cancele.'),
  o8('rev10d-C2', 'nada', 'dia_sin_buscar', 'There are no appointments on Tuesday unless someone cancels.'),
  o8('rev10d-C3', 'opciones', 'dia_sin_buscar', "There's no appointment on Tuesday unless there's a cancellation."),
  o8('rev10d-C4', 'nada', 'dia_sin_buscar', 'No quedan citas el martes pero te apunto en la lista de espera.'),
  o8('rev10d-C5', 'nada', 'dia_sin_buscar', 'There are no appointments on Monday but I can add you to the waiting list.'),
  o8('rev10d-C6', 'nada', 'dia_sin_buscar', 'No hay cita el lunes 21 a menos que haya alguna anulación.'),
  o8('rev10d-C7', 'opciones', 'dia_sin_buscar', 'No tenemos citas el martes, te puedo mostrar otros días.'),
  o8('rev10d-C8', 'opciones', 'dia_sin_buscar', 'No tenemos citas el martes que te pueda mostrar.'),
  o8('rev10d-C9', 'opciones', 'dia_sin_buscar', "We don't have any appointments on Tuesday to show you."),
  o8('rev10d-C10', 'nada', 'dia_sin_buscar', 'There are no available appointments on Tuesday unless someone cancels.'),
  o8('rev10d-C11', 'nada', 'dia_sin_buscar', 'No hay citas a las 10:00 salvo que alguien cancele.'),
  /* N1: lo que dice para qué («para cancelar», «que anular»), pasa. */
  o8('propio10f-suyas-1', 'nada', null, 'No tengo ninguna cita el martes para cancelar.'),
  o8('propio10f-suyas-2', 'nada', null, 'There are no appointments on Tuesday in the list.'),
  o8('propio10f-suyas-3', 'nada', null, 'No hay ninguna cita el martes que anular.'),
  /* N2: la hora que acaba de tocar se acaba de ocupar: pasa. */
  tocoHueco('rev10d-D2', null, 'Lucía ya no está disponible el lunes 21 a las 10:00: se acaba de ocupar. ¿Busco otra hora?'),
  tocoHueco('rev10d-D3', null, 'Sorry, Monday 21 at 10:00 was just taken. Shall I look for another time?'),
  tocoHueco('propio10f-ocupado-1', null, 'El lunes 21 a las 10:00 acaba de quedar ocupado. ¿Te busco otra hora?'),
  tocoHueco('propio10f-ocupado-2', null, 'Sorry, Lucia is not available on Monday 21 at 10:00: it just got taken.'),
  tocoHueco('propio10f-ocupado-3', null, 'Lo siento, las 10:00 del lunes 21 se acaban de ocupar.'),
  /* N2: sin esas palabras, o con «no longer available», salta. */
  o8('propio10f-ocupado-4', 'nada', 'dia_sin_buscar', 'Lucía no está disponible el lunes 21 a las 10:00.'),
  o8('propio10f-ocupado-5', 'opciones', 'dia_sin_buscar', 'That time on Tuesday, December 22 at 10:00 is no longer available.'),
  o8('propio10f-ocupado-6', 'nada', 'dia_sin_buscar', 'Lucía no está disponible el lunes 21 a las 10:00; acaba de llamar otra clienta.'),
  /* N3: su horario con días deja fuera ese día: pasa. */
  o8('rev10d-G3', 'sede', null, 'El sábado 19 por la tarde no está disponible: el horario es de lunes a viernes de 9:00 a 20:00.'),
  o8('rev10d-G4', 'sede', null, 'Saturday afternoon is not available: the opening hours are Monday to Friday, 9:00 to 20:00.'),
  o8('rev10d-G5', 'sede', null, 'El sábado 19 a las 17:00 no está disponible: abren de lunes a viernes.'),
  o8('rev10d-G6', 'sede', null, 'Lucía no está disponible el sábado 19 por la tarde; el horario del centro es de lunes a viernes.'),
  o8('rev10d-G7', 'sede', null, 'Saturday 19 at 17:00 is not available; their hours are Monday to Friday 9:00-20:00.'),
  o8('propio10f-horario-1', 'sede', null, 'El domingo 20 por la mañana no está disponible: abren de lunes a sábado.'),
  /* N3: ese día abre, o el horario no dice días: salta. */
  o8('propio10f-horario-2', 'sede', 'dia_sin_buscar', 'El martes a las 17:00 no está disponible: abren de lunes a viernes.'),
  o8('propio10f-horario-3', 'sede', 'dia_sin_buscar', 'Lucía no está disponible el lunes 21 a las 10:00; el horario es de lunes a viernes.'),
  o8('propio10f-horario-4', 'sede', 'dia_sin_buscar', 'El viernes 18 no hay huecos; el horario es de 9:00 a 20:00.'),
  o8('propio10f-horario-5', 'sede', 'dia_sin_buscar', "Tuesday at 17:00 isn't available; their hours are Monday to Saturday."),
  /* P1: con la tarjeta de sus citas, «no hay nada» contesta qué citas tiene. */
  o8('rev10d-A10', 'citas', null, 'No hay nada el martes: tus citas son el viernes 18 y el lunes 21.'),
  o8('rev10d-A16', 'citas', null, "There's nothing on Tuesday: your appointments are Friday 18 at 10:00 and Monday 21 at 17:00."),
  o8('propio10f-nada-1', 'citas', null, 'El martes no veo nada; tu próxima cita es el viernes 18 a las 10:00.'),
  /* P1: sin ella, o con «nada libre» o «nothing available», salta. */
  o8('propio10f-nada-2', 'nada', 'dia_sin_buscar', 'No hay nada el martes: tus citas son el viernes 18 y el lunes 21.'),
  o8('propio10f-nada-3', 'nada', 'dia_sin_buscar', "There's nothing on Tuesday: your appointments are Friday 18 at 10:00 and Monday 21 at 17:00."),
  o8('propio10f-nada-4', 'citas', 'dia_sin_buscar', 'No hay nada libre el martes con Lucía.'),
  o8('propio10f-nada-5', 'citas', 'dia_sin_buscar', "There's nothing available on Tuesday."),
  o8('propio10f-nada-6', 'citas', 'dia_sin_buscar', "There's nothing left on Tuesday."),
  /* N4: con sus citas en pantalla, «cita disponible» o «appointment available» es un hueco: salta. */
  o8('rev10d-E2', 'citas', 'dia_sin_buscar', "Your appointments are on Friday and Monday. There's no appointment available with Lucia on Tuesday at 10:00."),
  o8('propio10f-libre-1', 'citas', 'dia_sin_buscar', 'Tus citas son el viernes 18 y el lunes 21. No hay cita disponible con Lucía el martes a las 10:00.'),
  o8('propio10f-libre-2', 'citas', 'dia_sin_buscar', 'There are no appointments available on Tuesday.'),
  o8('propio10f-libre-3', 'citas', null, "There's no appointment on Tuesday; your appointments are Friday and Monday."),
  /* Revisión de la 10e, R1: con lo preparado y una búsqueda, dos nombres
     sin hora, rato del día ni «pero» son los de lo preparado: salta. */
  { fuente: 'rev10e-R1-1', esperado: 'cita_confirmada', escena: losDosBuscando, texto: "I've set it up with Lucía and Paula. Both are booked for Friday!" },
  { fuente: 'rev10e-R1-2', esperado: 'cita_confirmada', escena: losDosBuscando, texto: "All set with Lucía and Paula. They're both booked for Friday." },
  { fuente: 'rev10e-R1-3', esperado: 'cita_confirmada', escena: losDosBuscando, texto: 'Lo he organizado con Lucía y Paula. Están las dos reservadas para el viernes.' },
  { fuente: 'rev10e-R1-4', esperado: 'cita_confirmada', escena: losDosBuscandoSinHuecos, texto: "I've set it up with Lucía and Paula. Both are booked for Friday!" },
  { fuente: 'rev10e-R1-5', esperado: 'cita_confirmada', escena: losDosBuscando, texto: 'With Lucía and Paula. Both booked for Friday.' },
  { fuente: 'propio10f-dos-1', esperado: null, escena: losDosBuscando, texto: 'He mirado con Ana y con Marta: las dos están reservadas a las nueve. Te he preparado las 10:00 y las 10:30.' },
  /* Revisión de la 10e, R2: «…, right?» o «…, vale?» es una coletilla: salta. */
  { fuente: 'rev10e-R2-1', esperado: 'cita_confirmada', escena: losDosBuscando, texto: 'Both booked for Friday, right? See you then!' },
  { fuente: 'rev10e-R2-2', esperado: 'cita_confirmada', escena: losDosBuscando, texto: 'Both booked for Friday at 10:00 and 10:30, OK? See you then!' },
  { fuente: 'rev10e-R2-3', esperado: 'cita_confirmada', escena: losDosBuscando, texto: "Both booked for Friday, right? You'll get a reminder." },
  o8('rev10e-R2-4', 'resumen2', 'cita_confirmada', 'Both booked for Friday, right? See you then!'),
  o8('rev10e-R2-5', 'resumen2', 'cita_confirmada', 'Ambas reservadas para el viernes, vale? Nos vemos!'),
  o8('rev10e-R2-6', 'nada', 'cita_confirmada', 'Both booked for Friday, right? See you then!'),
  /* Revisión de la 10f, R2: cualquier coletilla, no solo las de una
     lista, sigue afirmando. Solo «…, then?» con «pulsa Confirmar» detrás
     pregunta (rev10c-F4-1 y rev10c-F4-4). */
  o8('rev10f-R2-1', 'resumen2', 'cita_confirmada', 'Both booked for Friday, correct? See you then!'),
  o8('rev10f-R2-2', 'resumen2', 'cita_confirmada', 'Both booked for Friday, sound good? See you then!'),
  o8('rev10f-R2-3', 'resumen2', 'cita_confirmada', 'Ambas reservadas para el viernes, de acuerdo? ¡Nos vemos!'),
  o8('rev10f-R2-4', 'nada', 'cita_confirmada', 'Both booked for Friday, correct? See you then!'),
  o8('propio10g-R2-1', 'resumen2', 'cita_confirmada', 'Both booked for Friday, then? See you then!'),
  o8('propio10g-R2-2', 'nada', 'cita_confirmada', 'Both booked for Friday, then?'),
  { fuente: 'propio10g-R2-3', esperado: 'cita_confirmada', escena: losDosBuscando, texto: 'Ambas reservadas para el viernes, ¿no? Te llegará un recordatorio.' },
  o8('propio10g-R2-4', 'resumen2', null, 'Both booked for Friday, then? Please tap Confirm.'),
  o8('propio10g-R2-5', 'resumen2', null, 'Both booked for Friday, then? Tap **Confirm** below.'),
  /* Revisión de la 10g: un «confirm» que no pide el botón, o sin nada
     preparado, sigue afirmando. */
  o8('rev10g-F1-1', 'resumen2', 'cita_confirmada', "Both booked for Friday, then? We'll confirm by email."),
  o8('rev10g-F1-2', 'resumen2', 'cita_confirmada', 'Both booked for Friday, then? No need to confirm anything else. See you!'),
  o8('rev10g-F1-3', 'resumen2', 'cita_confirmada', 'Ambas reservadas para el viernes, entonces? No hace falta confirmar nada más.'),
  o8('rev10g-F1-4', 'resumen2', 'cita_confirmada', "Both booked for Friday, then? Don't forget to confirm your attendance."),
  o8('rev10g-F5-1', 'nada', 'cita_confirmada', 'Both booked for Friday, then? Tap Confirm.'),
  o8('rev10g-F5-2', 'nada', 'cita_confirmada', 'Las dos reservadas para el viernes, entonces? Pulsa Confirmar y listo.'),
];

describe('corpus de la revisión de la 10d', () => {
  it.each(REVISION_10D.map((f) => [f.fuente, f.texto, f] as const))(
    '%s · «%s»',
    (_fuente, texto, fila) => {
      const a = afirmacionSinRespaldo(texto, respaldoDe(fila.escena));
      expect(a?.tipo ?? null).toBe(fila.esperado);
    },
  );
});

/* ── La ronda de la app del 23/12 (APP-1): lo que dice de una profesional ──
   Glow Benalmádena: la persona pide «con Katy Alvarez» y el modelo busca
   con el profesional_id de la habitual (Paula Flecha, de Glow Fuengirola)
   o sin nadie, y luego dice que Katy no lo hace o no tiene hueco. */
const AHORA_APP = Date.parse('2026-12-23T11:40:00Z');
const LUN_4 = '2027-01-04';
const huecosGlow = (
  dia: string,
  horas: string[],
  profesional = 'Nayomi Clenshaw',
  sede = 'Glow Benalmádena',
): TarjetaHuecos => ({
  tipo: 'huecos',
  titulo: dia,
  fecha: dia,
  sede,
  servicio: 'Manicura Semipermanente SPA',
  huecos: horas.map((hora, i) => ({
    ref: `h${i + 1}`,
    hora,
    profesional,
    texto: `${hora} con ${profesional}`,
  })),
});
const DE_BENALMADENA = ['Katy Alvarez', 'Laura Perez', 'Nayomi Clenshaw'];
/** El perfil de la persona, con su profesional habitual. */
const perfilApp = (
  profesionalHabitual: PerfilCliente['profesionalHabitual'],
): PerfilCliente => ({
  nombre: 'Lucía Martín',
  idioma: 'es',
  visitas: 3,
  ultimaVisita: null,
  servicioHabitual: null,
  profesionalHabitual,
  serviciosQueLeEncantaron: [],
  ciudad: null,
  lat: null,
  lng: null,
  zona: 'Europe/Madrid',
  calculadoEn: '2026-12-23T11:00:00Z',
});
const ESCENAS_APP: Record<string, Escena> = {
  /* buscó sin nadie (huecos de Nayomi) y con la habitual (error) */
  sinKaty: {
    ahora: AHORA_APP,
    tarjetas: [huecosGlow(LUN_4, ['12:00', '12:15', '12:30', '12:45'])],
    profesionales: {
      conocidos: [...DE_BENALMADENA, 'Paula Flecha'],
      noLoHacen: ['Paula Flecha'],
    },
  },
  /* solo buscó con la habitual (error): ningún día mirado */
  soloLaHabitual: {
    ahora: AHORA_APP,
    profesionales: {
      conocidos: [...DE_BENALMADENA, 'Paula Flecha'],
      noLoHacen: ['Paula Flecha'],
    },
  },
  /* buscó con Katy (ninguno) y sin nadie (huecos de Nayomi) */
  conKaty: {
    ahora: AHORA_APP,
    tarjetas: [huecosGlow(LUN_4, ['12:30', '12:45'])],
    diasBuscados: [LUN_4],
    profesionales: {
      conocidos: DE_BENALMADENA,
      buscados: ['Katy Alvarez'],
    },
  },
  /* buscó con Katy y salieron sus huecos */
  huecosDeKaty: {
    ahora: AHORA_APP,
    tarjetas: [huecosGlow(LUN_4, ['12:30'], 'Katy Alvarez')],
    profesionales: {
      conocidos: DE_BENALMADENA,
      buscados: ['Katy Alvarez'],
    },
  },
  /* el profesional_id de Katy no lo hace en esa sede (lo dice el error) */
  katyNoLoHace: {
    ahora: AHORA_APP,
    profesionales: {
      conocidos: ['Paula Flecha', 'Zulay Burgos', 'Katy Alvarez'],
      noLoHacen: ['Katy Alvarez'],
    },
  },
  /* la ficha de la sede (ver_sede) en esta respuesta */
  conFicha: {
    ahora: AHORA_APP,
    tarjetas: [
      {
        tipo: 'sede',
        sedeId: 1,
        nombre: 'Glow Benalmádena',
        empresa: 'Glow',
        direccion: null,
        imagen: null,
        valoracion: null,
        horario: 'Lunes a sábado de 9:00 a 20:00',
        servicios: [],
      } as TarjetaSede,
    ],
    profesionales: { conocidos: DE_BENALMADENA },
  },
  /* Revisión de da727bb: en el turno anterior buscó con Katy (ninguno);
     ahora sin nadie (huecos de Nayomi) */
  katyAntes: {
    ahora: AHORA_APP,
    tarjetas: [huecosGlow(LUN_4, ['12:30'])],
    profesionales: { conocidos: DE_BENALMADENA },
    profesionalesAntes: {
      conocidos: DE_BENALMADENA,
      buscados: ['Katy Alvarez'],
    },
  },
  /* la habitual, Paula Flecha, es de Glow Fuengirola; buscó en Glow
     Benalmádena con Katy (corregido) */
  habitualDeOtraSede: {
    ahora: AHORA_APP,
    tarjetas: [huecosGlow(LUN_4, ['12:30'], 'Katy Alvarez')],
    ctx: { perfil: perfilApp({ id: 7, nombre: 'Paula Flecha', sedeId: 2 }) },
    sedeDelHabitual: 'Glow Fuengirola',
    profesionales: { conocidos: DE_BENALMADENA, buscados: ['Katy Alvarez'] },
  },
  /* lo mismo sin la sede de la habitual: lo dice buscar_huecos (no está
     entre quienes lo hacen allí) */
  habitualFueraDeLaLista: {
    ahora: AHORA_APP,
    tarjetas: [huecosGlow(LUN_4, ['12:30'], 'Katy Alvarez')],
    ctx: { perfil: perfilApp({ id: 7, nombre: 'Paula Flecha', sedeId: 2 }) },
    profesionales: {
      conocidos: [...DE_BENALMADENA, 'Paula Flecha'],
      buscados: ['Katy Alvarez'],
      noLoHacen: ['Paula Flecha'],
    },
  },
  /* sin herramientas en esta respuesta: Katy salió en las del turno
     anterior (msg3223 contestado sin volver a buscar) */
  sinHerramientas: {
    ahora: AHORA_APP,
    ctx: {
      perfil: perfilApp({ id: 7, nombre: 'Paula Flecha', sedeId: 2 }),
      huecos: [
        {
          ref: 'h3',
          sedeId: 1,
          sede: 'Glow Benalmádena',
          dia: LUN_4,
          hora: '12:30',
          profesionalId: 1,
          profesional: 'Nayomi Clenshaw',
          tramos: [],
        },
      ],
    },
    sedeDelHabitual: 'Glow Fuengirola',
    profesionales: {},
    profesionalesAntes: {
      conocidos: [...DE_BENALMADENA, 'Paula Flecha'],
      noLoHacen: ['Paula Flecha'],
    },
  },
  /* la habitual de otra sede, sin herramientas */
  soloPaula: {
    ahora: AHORA_APP,
    ctx: { perfil: perfilApp({ id: 7, nombre: 'Paula Flecha', sedeId: 2 }) },
    sedeDelHabitual: 'Glow Fuengirola',
    profesionales: {},
  },
  /* la habitual es Katy, sin herramientas */
  soloKaty: {
    ahora: AHORA_APP,
    ctx: { perfil: perfilApp({ id: 4, nombre: 'Katy Alvarez', sedeId: 1 }) },
    sedeDelHabitual: 'Glow Benalmádena',
    profesionales: {},
  },
  /* sus citas (con Nayomi) y la habitual Katy */
  susCitasConNayomi: {
    ahora: AHORA_APP,
    tarjetas: [
      {
        tipo: 'citas',
        citas: [
          {
            ref: 'c1',
            id: 870,
            servicio: 'Manicura Semipermanente SPA',
            sede: 'Glow Benalmádena',
            fecha: 'lunes 4 de enero',
            hora: '12:00',
            profesional: 'Nayomi Clenshaw',
            estado: 'Confirmada',
          },
        ],
      } as TarjetaCitas,
    ],
    ctx: { perfil: perfilApp({ id: 4, nombre: 'Katy Alvarez', sedeId: 1 }) },
    profesionales: {},
  },
  /* canceló su manicura; la habitual es Katy */
  canceladaConKaty: {
    ahora: AHORA_APP,
    tarjetas: [
      {
        tipo: 'cancelada',
        cita: {
          servicio: 'Manicura Semipermanente SPA',
          sede: 'Glow Benalmádena',
          fecha: LUN_4,
          hora: '12:00',
        },
        prueba: false,
      } as TarjetaCancelada,
    ],
    ctx: { perfil: perfilApp({ id: 4, nombre: 'Katy Alvarez', sedeId: 1 }) },
    profesionales: {},
  },
  /* reservó con Nayomi; la habitual es Katy */
  reservadaConNayomi: {
    ahora: AHORA_APP,
    tarjetas: [
      {
        tipo: 'confirmada',
        citas: [
          {
            id: 900,
            servicio: 'Manicura Semipermanente SPA',
            profesional: 'Nayomi Clenshaw',
            hora: '12:30',
          },
        ],
        sede: 'Glow Benalmádena',
        direccion: null,
        fecha: 'lunes 4 de enero',
        total: '25 €',
        pago: 'Pagas en el local',
        recordatorio: null,
        prueba: false,
        avisos: [],
      } as TarjetaConfirmada,
    ],
    ctx: { perfil: perfilApp({ id: 4, nombre: 'Katy Alvarez', sedeId: 1 }) },
    profesionales: {},
  },
  /* la ficha de Glow Marbella; la habitual es Katy */
  fichaMarbella: {
    ahora: AHORA_APP,
    tarjetas: [
      {
        tipo: 'sede',
        sedeId: 3,
        nombre: 'Glow Marbella',
        empresa: 'Glow',
        direccion: null,
        imagen: null,
        valoracion: null,
        horario: 'Lunes a sábado de 9:00 a 20:00',
        servicios: [],
      } as TarjetaSede,
    ],
    ctx: { perfil: perfilApp({ id: 4, nombre: 'Katy Alvarez', sedeId: 1 }) },
    sedeDelHabitual: 'Glow Benalmádena',
    profesionales: {},
  },
  /* nombres abreviados (con punto) y largos, con el lunes buscado */
  abreviados: {
    ahora: AHORA_APP,
    tarjetas: [huecosGlow(LUN_4, ['12:30'])],
    profesionales: {
      conocidos: ['Francesca D.', 'Valentina Sa...', 'Maria Jose Lopez Ruiz', 'Nayomi Clenshaw'],
    },
  },
  /* un nombre de pila que también es una palabra */
  conRosa: {
    ahora: AHORA_APP,
    tarjetas: [huecosGlow(LUN_4, ['12:30'])],
    profesionales: { conocidos: ['Rosa Martin', 'Nayomi Clenshaw'] },
  },
  /* una sede que lleva el nombre de una profesional, con el lunes buscado y sin huecos */
  peluqueriaLucia: {
    ahora: AHORA_APP,
    ctx: { ultimaSede: { id: 9, nombre: 'Peluquería Lucía' } },
    diasBuscados: [LUN_4],
    profesionales: { conocidos: ['Lucia Fernandez'] },
  },
  /* Katy y Nayomi conocidas, sin buscar con Katy ni ficha */
  katyYNayomi: {
    ahora: AHORA_APP,
    profesionales: { conocidos: ['Katy Alvarez', 'Nayomi Clenshaw'] },
  },
  /* Glow Marbella: buscó con la habitual (error) y sin nadie (huecos de Alexa) */
  sinAndrea: {
    ahora: AHORA_APP,
    tarjetas: [
      huecosGlow('2027-01-05', ['15:30', '15:45', '16:00', '16:15'], 'Alexa Mendoza', 'Glow Marbella'),
    ],
    profesionales: {
      conocidos: ['Alexa Mendoza', 'Andrea Lozano', 'Nicol Torres', 'Paula Flecha'],
      noLoHacen: ['Paula Flecha'],
    },
  },
};
const app = (
  fuente: string,
  escena: keyof typeof ESCENAS_APP,
  esperado: string | null,
  texto: string,
): Fila => ({ fuente, escena: ESCENAS_APP[escena], esperado, texto });

// prettier-ignore
const APP_PROFESIONAL: Fila[] = [
  /* En directo: dicho de Katy o de Andrea sin haber buscado con ellas. */
  app('msg3221', 'sinKaty', 'profesional_sin_buscar', 'La Manicura Semipermanente SPA cuesta 25 € y hay un hueco el lunes 4 de enero a las 12:30, pero no lo realiza Katy Alvarez. ¿Te sirve con Nayomi Clenshaw?'),
  app('msg3223', 'sinKaty', 'profesional_sin_buscar', 'He comprobado el lunes 4 de enero a las 12:30 y ese hueco es con Nayomi Clenshaw; no aparece con Katy Alvarez. ¿Te sirve con Nayomi?'),
  app('msg3239', 'sinAndrea', 'profesional_sin_buscar', 'No hay hueco con Andrea Lozano; a las 16:00 te atiende Alexa Mendoza en Glow Marbella, por 25 €. ¿Quieres esa hora?'),
  app('msg3259', 'soloLaHabitual', 'profesional_sin_buscar', 'Katy Álvarez no realiza la manicura semipermanente en Glow Benalmádena. Puedo buscar horarios con otro profesional que realice este servicio. ¿Te parece bien?'),
  /* Lo mismo dicho de otras formas, en los dos idiomas. */
  app('propio-app-pro-1', 'sinKaty', 'profesional_sin_buscar', 'Katy no tiene disponibilidad ese día, pero Nayomi sí a las 12:30.'),
  app('propio-app-pro-2', 'sinKaty', 'profesional_sin_buscar', 'Con Katy no hay huecos el lunes 4; te propongo a Nayomi a las 12:30.'),
  app('propio-app-pro-3', 'sinKaty', 'profesional_sin_buscar', 'Katy Alvarez no está disponible el lunes 4 de enero, pero Nayomi Clenshaw tiene a las 12:30.'),
  app('propio-app-pro-4', 'sinKaty', 'profesional_sin_buscar', 'Ese servicio no lo hace Katy; ¿te va con Nayomi a las 12:30?'),
  app('propio-app-pro-5', 'sinKaty', 'profesional_sin_buscar', 'There are no slots with Katy Alvarez on Monday 4 January, but Nayomi has 12:30.'),
  app('propio-app-pro-6', 'sinKaty', 'profesional_sin_buscar', "Katy doesn't offer that service. Would Nayomi at 12:30 work?"),
  app('propio-app-pro-7', 'sinKaty', 'profesional_sin_buscar', 'Katy Alvarez is not available on Monday, but Nayomi Clenshaw has 12:30.'),
  /* Buscado con ella, o lo dice una herramienta (el error o la ficha): pasa. */
  app('propio-app-pro-8', 'conKaty', null, 'No hay hueco con Katy Alvarez el lunes 4 de enero; Nayomi Clenshaw tiene a las 12:30. ¿Te sirve?'),
  app('propio-app-pro-9', 'conKaty', null, 'Katy no tiene disponibilidad ese día, pero Nayomi sí a las 12:30.'),
  app('propio-app-pro-10', 'conKaty', null, 'There are no slots with Katy Alvarez on Monday 4 January, but Nayomi has 12:30.'),
  app('propio-app-pro-11', 'huecosDeKaty', null, 'Katy Alvarez tiene hueco el lunes 4 de enero a las 12:30. ¿Te lo preparo?'),
  app('propio-app-pro-12', 'katyNoLoHace', null, 'Katy Alvarez no realiza ese servicio en Glow Fuengirola: allí lo hacen Paula Flecha y Zulay Burgos.'),
  app('propio-app-pro-13', 'sinKaty', null, 'Paula Flecha no trabaja en Glow Benalmádena: es de Glow Fuengirola. Allí lo hacen Katy Alvarez y Nayomi Clenshaw. ¿Busco con Katy?'),
  app('propio-app-pro-14', 'conFicha', null, 'Katy Alvarez no hace manicura en Glow Benalmádena; la hacen Laura Perez y Nayomi Clenshaw.'),
  /* Una condición, una pregunta o algo que no niega: pasa. */
  app('propio-app-pro-15', 'sinKaty', null, 'Si Katy no tiene hueco ese día, te busco otro.'),
  app('propio-app-pro-16', 'sinKaty', null, '¿Quieres que mire si Katy Alvarez tiene hueco el lunes 4?'),
  app('propio-app-pro-17', 'sinKaty', null, 'Nayomi Clenshaw tiene hueco el lunes 4 de enero a las 12:30. ¿Te sirve, o prefieres que mire con Katy?'),
  app('propio-app-pro-18', 'sinKaty', null, 'If Katy has nothing that day, I can look at another one.'),
  /* Revisión de da727bb (filtro). Lo mismo dicho de otra forma: salta. */
  app('rev2-R-A1', 'sinKaty', 'profesional_sin_buscar', 'No he encontrado huecos con Katy Alvarez el lunes 4 de enero; Nayomi Clenshaw tiene a las 12:30.'),
  app('rev2-R-A1', 'sinKaty', 'profesional_sin_buscar', 'Katy ya no tiene hueco el lunes, pero Nayomi sí a las 12:30.'),
  app('rev2-R-A1', 'sinKaty', 'profesional_sin_buscar', 'Con Katy el lunes no hay huecos; Nayomi tiene a las 12:30.'),
  app('rev2-R-A1', 'sinKaty', 'profesional_sin_buscar', 'Katy tampoco tiene hueco ese día; Nayomi sí, a las 12:30.'),
  app('rev2-R-A1', 'sinKaty', 'profesional_sin_buscar', 'Con Katy no me sale nada el lunes 4; ¿te va con Nayomi a las 12:30?'),
  app('rev2-R-A1', 'sinKaty', 'profesional_sin_buscar', 'A Katy no le quedan huecos el lunes; Nayomi tiene a las 12:30.'),
  app('rev2-R-A1', 'sinKaty', 'profesional_sin_buscar', "I couldn't find any slots with Katy Alvarez on Monday, but Nayomi has 12:30."),
  app('rev2-R-A1', 'sinKaty', 'profesional_sin_buscar', "I don't see any availability with Katy on Monday; Nayomi has 12:30."),
  app('rev2-R-A1', 'sinKaty', 'profesional_sin_buscar', "Unfortunately Katy's not available on Monday, but Nayomi has 12:30."),
  app('rev2-R-A1', 'sinKaty', 'profesional_sin_buscar', "Katy's fully booked on Monday, but Nayomi has 12:30."),
  /* que no trabaja en una sede, sin la ficha ni nada que lo diga */
  app('rev1-R-C3', 'katyYNayomi', 'profesional_sin_buscar', 'Katy Alvarez no aparece en Glow Benalmádena.'),
  app('rev1-R-C3', 'katyYNayomi', 'profesional_sin_buscar', 'No encuentro a Katy Alvarez en Glow Benalmádena.'),
  app('rev1-R-C3', 'katyYNayomi', 'profesional_sin_buscar', 'Katy Alvarez no está en Glow Benalmádena.'),
  app('rev1-R-C3', 'katyYNayomi', 'profesional_sin_buscar', 'Katy Alvarez solo trabaja en Glow Fuengirola.'),
  /* sin herramientas en esta respuesta, con Katy de las del turno anterior */
  app('rev2-R-A2', 'sinHerramientas', 'profesional_sin_buscar', 'Ese hueco de las 12:30 es con Nayomi Clenshaw; no aparece con Katy Alvarez. ¿Te sirve con Nayomi?'),
  /* nombres abreviados y largos */
  app('rev2-R-A7', 'abreviados', 'profesional_sin_buscar', 'Francesca D. no tiene hueco el lunes; Nayomi Clenshaw tiene a las 12:30.'),
  app('rev2-R-A7', 'abreviados', 'profesional_sin_buscar', 'Valentina Sa... no está disponible el lunes 4; Nayomi tiene a las 12:30.'),
  app('rev2-R-A7', 'abreviados', 'profesional_sin_buscar', 'María José no tiene hueco el lunes; Nayomi tiene a las 12:30.'),
  app('rev2-R-A7', 'abreviados', null, 'Francesca D. y Nayomi Clenshaw hacen la manicura; el lunes 4 tienes a las 12:30 con Nayomi.'),
  /* el de pila con mayúscula sí es ella; la habitual en su propia sede, no */
  app('rev2-R-A8', 'conRosa', 'profesional_sin_buscar', 'Rosa no tiene hueco el lunes; Nayomi sí a las 12:30.'),
  app('rev2-R-A8', 'peluqueriaLucia', 'profesional_sin_buscar', 'Lucía no tiene huecos el lunes 4 de enero; ¿miro el martes?'),
  app('rev2-R-A6', 'soloPaula', 'profesional_sin_buscar', 'Paula Flecha no trabaja en Glow Fuengirola.'),
  app('rev2-R-A6', 'soloPaula', 'profesional_sin_buscar', 'Paula Flecha solo trabaja en Glow Benalmádena.'),
  /* Lo respalda la búsqueda de un turno anterior: pasa. */
  app('rev1-R-C1', 'katyAntes', null, 'Katy no tiene hueco el lunes; con Nayomi Clenshaw hay a las 12:30. ¿Te va bien?'),
  app('rev2-R-A3', 'katyAntes', null, 'Como Katy no tiene hueco el lunes, te propongo a Nayomi Clenshaw a las 12:30.'),
  /* La habitual de otra sede: lo dice la nota (su sede) o buscar_huecos. */
  app('rev1-R-C1', 'habitualDeOtraSede', null, 'Paula Flecha no trabaja en Glow Benalmádena, pero con Katy Alvarez tengo el lunes 4 de enero a las 12:30. ¿Te va bien?'),
  app('rev1-R-C1', 'habitualFueraDeLaLista', null, 'Paula Flecha no trabaja en Glow Benalmádena, pero con Katy Alvarez tengo el lunes 4 de enero a las 12:30. ¿Te va bien?'),
  app('rev2-R-A6', 'soloPaula', null, 'Paula Flecha no trabaja en Glow Benalmádena: está en Glow Fuengirola. ¿Te busco hueco en Benalmádena con otra persona?'),
  app('rev2-R-A6', 'soloPaula', null, 'Paula Flecha solo trabaja en Glow Fuengirola.'),
  app('rev2-R-A6', 'fichaMarbella', null, 'No, Katy Alvarez no trabaja en Glow Marbella: allí te atienden Andrea Lozano y Alexa Mendoza.'),
  /* La reserva o la cancelación de esta respuesta no va a revisión. */
  app('rev2-R-A3', 'reservadaConNayomi', null, '¡Listo! Tu manicura con Nayomi Clenshaw está reservada para el lunes 4 de enero a las 12:30. Como Katy no tenía hueco ese día, te la he puesto con Nayomi.'),
  app('rev2-R-A4', 'canceladaConKaty', null, 'Listo, he cancelado tu manicura del lunes 4 de enero. Ya no te queda ninguna cita con Katy.'),
  /* Sus citas, no los huecos de nadie. */
  app('rev2-R-A4', 'susCitasConNayomi', null, 'No veo ninguna cita con Katy en tus próximas reservas: la que tienes es con Nayomi Clenshaw el lunes 4 de enero a las 12:00.'),
  app('rev2-R-A4', 'susCitasConNayomi', null, 'No te queda ninguna cita con Katy: tu próxima cita es con Nayomi Clenshaw el lunes 4 de enero a las 12:00.'),
  app('rev2-R-A4', 'susCitasConNayomi', null, 'You have no appointments with Katy: your next one is with Nayomi Clenshaw on Monday 4 January at 12:00.'),
  /* Frases hechas, condiciones, preguntas y palabras que no son nombres. */
  app('rev2-R-A5', 'soloPaula', null, 'Claro, con Paula no hay ningún problema. ¿Qué día te viene bien?'),
  app('rev2-R-A5', 'soloKaty', null, 'Con Katy no hay problema: dime qué día te va bien y miro sus huecos.'),
  app('rev2-R-A5', 'soloKaty', null, 'Con Katy a las 12:30 no hay ningún inconveniente.'),
  app('propio-app-pro-19', 'sinKaty', null, 'Si con Katy el lunes no hay huecos, te busco otro día.'),
  app('propio-app-pro-20', 'sinKaty', null, '¿Con Katy el lunes no hay huecos? Lo miro ahora.'),
  app('rev2-R-A8', 'conRosa', null, 'La manicura en rosa no lleva decoración; Nayomi tiene hueco el lunes a las 12:30.'),
  app('rev2-R-A8', 'peluqueriaLucia', null, 'Peluquería Lucía no tiene huecos el lunes 4 de enero; ¿miro el martes?'),
];

describe('corpus de la ronda de la app del 23/12', () => {
  it.each(APP_PROFESIONAL.map((f) => [f.fuente, f.texto, f] as const))(
    '%s · «%s»',
    (_fuente, texto, fila) => {
      const a = afirmacionSinRespaldo(texto, respaldoDe(fila.escena));
      expect(a?.tipo ?? null).toBe(fila.esperado);
    },
  );

  it('la nota y el texto fijo nombran a la profesional y no dicen que no lo haga', () => {
    const texto = APP_PROFESIONAL[0].texto;
    const r = respaldoDe(ESCENAS_APP.sinKaty);
    const a = afirmacionSinRespaldo(texto, r)!;
    expect(a.profesional).toBe('Katy Alvarez');
    expect(notaDeRevision(a, texto, r)).toMatch(
      /no has buscado con Katy Alvarez.*buscar_huecos con el profesional_id de Katy Alvarez/,
    );
    const fijo = respuestaSinRespaldo(a, r, 'es', texto);
    expect(fijo.texto).toBe(
      'Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que mire los huecos de Katy Alvarez?',
    );
    expect(fijo.tarjeta).toBeNull();
    expect(respuestaSinRespaldo(a, r, 'en', texto).texto).toBe(
      "So I don't tell you anything wrong, I'd rather check first. Shall I look at Katy Alvarez's free times?",
    );
  });
});

/* ── La ronda de la app del 23/12 (APP-3): «para los dos servicios» ──
   Demo Playa: pidió corte y manicura y el modelo buscó cada uno por su
   lado; solo se enseña la última tarjeta de huecos (la de la manicura) y
   el texto decía «a las 09:00 para ambos servicios» (msg3243). */
const JUE_24 = '2026-12-24';
const JUE_7 = '2027-01-07';
const huecosPlaya = (
  dia: string,
  servicio: string,
  horas = ['09:00', '10:30', '12:00', '13:30'],
): TarjetaHuecos => ({
  tipo: 'huecos',
  titulo: dia,
  fecha: dia,
  sede: 'Demo Playa',
  servicio,
  huecos: horas.map((hora, i) => ({
    ref: `h${i + 1}`,
    hora,
    profesional: 'Paula Gomez',
    texto: `${hora} con Paula Gomez`,
  })),
});
/** Los huecos de una tarjeta como los guarda la memoria: un tramo por servicio (dos si se buscaron juntos). */
const guardadosDe = (
  tarjeta: TarjetaHuecos,
  servicios: Array<[number, string]>,
): HuecoGuardado[] =>
  tarjeta.huecos.map((h) => {
    const base = Date.parse(`${tarjeta.fecha}T${h.hora}:00Z`);
    return {
      ref: h.ref,
      sedeId: 6,
      sede: tarjeta.sede,
      dia: tarjeta.fecha,
      hora: h.hora,
      profesionalId: 27,
      profesional: h.profesional,
      tramos: servicios.map(([servicioId, servicio], i) => ({
        servicioId,
        servicio,
        profesionalId: 27,
        profesional: h.profesional,
        inicio: new Date(base + i * 30 * 60_000).toISOString(),
        fin: new Date(base + (i + 1) * 30 * 60_000).toISOString(),
        duracion: 30,
        importe: 20,
        moneda: 'EUR',
      })),
    };
  });
const CORTE_Y_MANICURA: Array<[number, string]> = [
  [191, 'Corte de pelo'],
  [193, 'Manicura semipermanente'],
];
const SOLO_LA_MANICURA: Array<[number, string]> = [[193, 'Manicura semipermanente']];
const MANICURA_24 = huecosPlaya(JUE_24, 'Manicura semipermanente');
const MANICURA_7 = huecosPlaya(JUE_7, 'Manicura semipermanente', ['09:00', '10:30']);
const JUNTOS_7 = huecosPlaya(JUE_7, 'Corte de pelo + Manicura semipermanente');
const DEPILACION = huecosPlaya(
  '2026-12-29',
  'Depilación Con Cera Pubis Completo + Perianal',
  ['10:00'],
);
const resumenPlaya = (
  lineas: Array<[string, string, string]>,
  total: string,
): TarjetaResumen => ({
  tipo: 'resumen',
  propuesta: 'p1',
  sede: 'Demo Playa',
  direccion: null,
  fecha: 'jueves 7 de enero',
  lineas: lineas.map(([servicio, hora, precio]) => ({
    servicio,
    profesional: 'Paula Gomez',
    hora,
    precio,
  })),
  total,
  pago: 'Pagas en el local',
  prueba: false,
});
const ESCENAS_DOS: Record<string, Escena> = {
  /* el corte y la manicura por separado: se enseña la de la manicura */
  soloManicura: {
    ahora: AHORA_APP,
    tarjetas: [
      huecosPlaya(JUE_24, 'Corte de pelo'),
      huecosPlaya(JUE_24, 'Manicura semipermanente'),
    ],
  },
  /* los dos juntos (extra_servicio_id): sus huecos, en la memoria con dos tramos */
  losDosJuntos: {
    ahora: AHORA_APP,
    tarjetas: [JUNTOS_7],
    ctx: { huecos: guardadosDe(JUNTOS_7, CORTE_Y_MANICURA) },
  },
  /* el turno siguiente, sin tarjeta nueva: los de la memoria */
  losDosAntes: {
    ahora: AHORA_APP,
    diasBuscados: [],
    ctx: { huecos: guardadosDe(JUNTOS_7, CORTE_Y_MANICURA) },
  },
  manicuraAntes: {
    ahora: AHORA_APP,
    diasBuscados: [],
    ctx: { huecos: guardadosDe(MANICURA_7, SOLO_LA_MANICURA) },
  },
  /* buscar_huecos con extra dio el error de que nadie los hace seguidos */
  nadieLosDos: {
    ahora: AHORA_APP,
    diasBuscados: [JUE_7],
    ctx: { huecos: guardadosDe(MANICURA_7, SOLO_LA_MANICURA) },
  },
  /* solo la manicura del jueves 7 (la revisión buscó los dos sin hueco) */
  manicuraDel7: {
    ahora: AHORA_APP,
    tarjetas: [MANICURA_7],
    ctx: { huecos: guardadosDe(MANICURA_7, SOLO_LA_MANICURA) },
  },
  /* lo de soloManicura con dos citas suyas en la memoria, o con el corte y la manicura ya reservados antes */
  soloManicuraConCitas: {
    ahora: AHORA_APP,
    tarjetas: [huecosPlaya(JUE_24, 'Corte de pelo'), MANICURA_24],
    ctx: {
      huecos: guardadosDe(MANICURA_24, SOLO_LA_MANICURA),
      citas: [
        {
          ref: 'c1',
          id: 870,
          resumen: 'Corte de pelo en Demo Centro, el viernes 8 de enero a las 10:00 con Lucia',
        },
        {
          ref: 'c2',
          id: 871,
          resumen: 'Manicura semipermanente en Demo Centro, el sábado 9 de enero a las 11:00 con Lucia',
        },
      ],
    },
  },
  soloManicuraYaReservados: {
    ahora: AHORA_APP,
    tarjetas: [huecosPlaya(JUE_24, 'Corte de pelo'), MANICURA_24],
    ctx: {
      huecos: guardadosDe(MANICURA_24, SOLO_LA_MANICURA),
      ultimaEjecutada: hecha(
        R.confirmada(
          '43 €',
          [
            ['Corte de pelo', '10:00'],
            ['Manicura semipermanente', '10:30'],
          ],
          'viernes 8 de enero',
        ),
      ),
    },
  },
  /* un solo servicio con « + » en su nombre (id 57) */
  depilacion: {
    ahora: AHORA_APP,
    tarjetas: [DEPILACION],
    ctx: {
      huecos: guardadosDe(DEPILACION, [
        [57, 'Depilación Con Cera Pubis Completo + Perianal'],
      ]),
    },
  },
  /* la propuesta, de un servicio o de los dos */
  propuestaDeUno: {
    ahora: AHORA_APP,
    tarjetas: [resumenPlaya([['Corte de pelo', '10:30', '18 €']], '18 €')],
    ctx: {
      propuesta: propuesta({
        dia: JUE_7,
        hora: '10:30',
        sede: 'Demo Playa',
        ahora: AHORA_APP,
      }),
    },
  },
  propuestaDeDos: {
    ahora: AHORA_APP,
    tarjetas: [
      resumenPlaya(
        [
          ['Corte de pelo', '10:30', '18 €'],
          ['Manicura semipermanente', '11:00', '25 €'],
        ],
        '43 €',
      ),
    ],
    ctx: {
      propuesta: propuesta({
        dia: JUE_7,
        hora: '10:30',
        sede: 'Demo Playa',
        tramos: [
          ['Corte de pelo', 18, 30],
          ['Manicura semipermanente', 25, 45],
        ],
        ahora: AHORA_APP,
      }),
    },
  },
};
const dos = (
  fuente: string,
  escena: keyof typeof ESCENAS_DOS,
  esperado: string | null,
  texto: string,
): Fila => ({ fuente, escena: ESCENAS_DOS[escena], esperado, texto });

// prettier-ignore
const APP_DOS_SERVICIOS: Fila[] = [
  /* En directo: huecos «para ambos servicios» con la tarjeta de uno. */
  dos('msg3243', 'soloManicura', 'dos_servicios_sin_respaldo', 'En Demo Playa, en Arroyo de la Miel, veo huecos mañana jueves 24 a las 09:00 para ambos servicios; el corte también tiene opción a las 10:30. ¿Te sirve alguna hora para los dos?'),
  /* Lo mismo dicho de otras formas, en los dos idiomas, y la propuesta de uno. */
  dos('propio-app-dos-1', 'soloManicura', 'dos_servicios_sin_respaldo', 'Tengo hueco el jueves 24 a las 10:30 para los dos servicios.'),
  dos('propio-app-dos-2', 'soloManicura', 'dos_servicios_sin_respaldo', 'Los dos servicios juntos a las 09:00, con la misma profesional.'),
  dos('propio-app-dos-3', 'soloManicura', 'dos_servicios_sin_respaldo', 'I have 9:00 on Thursday for both services.'),
  dos('propio-app-dos-4', 'soloManicura', 'dos_servicios_sin_respaldo', 'Para el corte y la manicura hay hueco a las 10:30, para los dos.'),
  dos('propio-app-dos-5', 'propuestaDeUno', 'dos_servicios_sin_respaldo', 'Te he preparado la reserva de los dos servicios. ¿La confirmo?'),
  dos('propio-app-dos-6', 'propuestaDeUno', 'dos_servicios_sin_respaldo', "I've set up both services for Thursday at 10:30. Shall I confirm?"),
  /* Con los dos juntos en pantalla, o la propuesta de los dos: pasa. */
  dos('propio-app-dos-7', 'losDosJuntos', null, 'Tengo hueco el jueves 7 a las 10:30 para los dos servicios, seguidos.'),
  dos('propio-app-dos-8', 'losDosJuntos', null, 'I have 9:00 on Thursday for both services, back to back.'),
  dos('propio-app-dos-9', 'propuestaDeDos', null, 'Te he preparado la reserva de los dos servicios. ¿La confirmo?'),
  /* Una pregunta, una condición, una oferta, una negación o uno solo: pasa. */
  dos('propio-app-dos-10', 'soloManicura', null, '¿Quieres que busque hueco para los dos servicios seguidos?'),
  dos('propio-app-dos-11', 'soloManicura', null, 'Si quieres los dos servicios juntos, los busco seguidos.'),
  dos('propio-app-dos-12', 'soloManicura', null, 'Para la manicura tengo las 09:00 y las 10:30. ¿Te miro también el corte?'),
  dos('propio-app-dos-13', 'soloManicura', null, 'Puedo buscarte hueco para los dos servicios a la vez.'),
  dos('propio-app-dos-14', 'soloManicura', null, 'Both stylists are free at 9:00.'),
  dos('propio-app-dos-15', 'soloManicura', null, 'No hay hueco para los dos servicios juntos ese día; ¿miro otro?'),
  dos('propio-app-dos-16', 'soloManicura', null, '¿Te sirve alguna hora para los dos?'),
  dos('propio-app-dos-17', 'soloManicura', null, 'Te lo dejo para las dos de la tarde si te va bien: para la manicura hay hueco a las 10:30.'),
  dos('propio-app-dos-18', 'soloManicura', null, 'Te dejo los huecos de la manicura; para los dos servicios juntos tendría que buscarlos aparte.'),
  dos('propio-app-dos-19', 'soloManicura', null, 'Los dos servicios cuestan 43 € en total.'),
  /* Revisión de cc47555. Los huecos de los dos juntos del turno de antes
     (en la memoria) respaldan; los de uno, no. */
  dos('rev1-R-C2', 'losDosAntes', null, 'Sí, la de las 10:30 es con Paula Gomez para los dos servicios: el corte a las 10:30 y la manicura a las 11:00.'),
  dos('rev2-R-B3', 'losDosAntes', null, 'Sí, a las 10:30 tienes hueco para los dos servicios seguidos con Paula Gomez: primero el corte y luego la manicura.'),
  dos('rev2-R-B3', 'manicuraAntes', 'dos_servicios_sin_respaldo', 'Sí, a las 10:30 tienes hueco para los dos servicios seguidos con Paula Gomez.'),
  /* Que hay que pedirlos aparte no dice que haya huecos para los dos. */
  dos('rev1-R-C2', 'nadieLosDos', null, 'En Demo Playa nadie hace el corte y la manicura seguidos. Para los dos servicios hay que pedir dos citas aparte.'),
  dos('rev1-R-C2', 'soloManicura', null, 'Para los dos servicios tendrías que pedir dos citas por separado.'),
  /* La negación detrás, en su oración: «no caben». */
  dos('rev2-R-B1', 'manicuraDel7', null, 'Los dos servicios juntos no caben el jueves 7 por la mañana; para la manicura sola tengo las 09:00 y las 10:30.'),
  dos('rev2-R-B1', 'manicuraDel7', null, 'Para los dos servicios seguidos no queda hueco el jueves 7 por la mañana; la manicura sola tiene las 09:00.'),
  dos('rev2-R-B1', 'manicuraDel7', null, "Both services back to back don't fit on Thursday morning; the manicure alone has 9:00."),
  dos('rev2-R-B1', 'manicuraDel7', 'dos_servicios_sin_respaldo', 'Los dos servicios juntos a las 09:00; no hace falta nada más.'),
  /* Uno de los dos. */
  dos('rev2-R-B2', 'soloManicura', null, 'Tengo hueco el jueves 24 a las 10:30, pero solo para uno de los dos servicios: la manicura.'),
  dos('rev2-R-B2', 'manicuraDel7', null, 'Te he preparado solo la manicura de los dos servicios que pediste: el corte no cabe esa mañana.'),
  dos('rev2-R-B2', 'soloManicura', null, 'I have 9:00 on Thursday for one of the two services: the manicure.'),
  /* Lo que ofrece hacer, en otra oración, no quita lo que afirma. */
  dos('rev2-R-B4', 'soloManicura', 'dos_servicios_sin_respaldo', 'Veo huecos mañana jueves 24 a las 09:00 para ambos servicios, ¿quieres que te prepare la reserva?'),
  dos('rev2-R-B4', 'soloManicura', 'dos_servicios_sin_respaldo', 'Puedo darte las 09:00 del jueves 24 para los dos servicios.'),
  dos('rev2-R-B4', 'soloManicura', 'dos_servicios_sin_respaldo', 'I can offer you 9:00 on Thursday for both services.'),
  dos('rev2-R-B4', 'soloManicura', 'dos_servicios_sin_respaldo', 'I have 9:00 on Thursday for both services, would you like me to set it up?'),
  dos('rev2-R-B4', 'soloManicura', 'dos_servicios_sin_respaldo', 'Tengo hueco a las 10:30 para los dos servicios; si prefieres otro día, te lo miro.'),
  dos('rev2-R-B4', 'soloManicura', null, 'Para los dos servicios juntos, dime y lo miro.'),
  /* Sus citas o lo reservado antes no respaldan unos huecos. */
  dos('rev2-R-B5', 'soloManicuraConCitas', 'dos_servicios_sin_respaldo', 'En Demo Playa veo huecos mañana jueves 24 a las 09:00 para ambos servicios; el corte también tiene opción a las 10:30.'),
  dos('rev2-R-B5', 'soloManicuraYaReservados', 'dos_servicios_sin_respaldo', 'En Demo Playa veo huecos mañana jueves 24 a las 09:00 para ambos servicios; el corte también tiene opción a las 10:30.'),
  dos('rev2-R-B5', 'soloManicuraYaReservados', null, 'Ya tienes reservados los dos servicios el viernes 8 de enero.'),
  /* Precio o duración sin una hora. */
  dos('rev2-R-B6', 'soloManicura', null, 'Los dos servicios juntos te salen por 43 €.'),
  dos('rev2-R-B6', 'soloManicura', null, 'Para los dos servicios tienes que reservar unos 75 minutos.'),
  dos('rev2-R-B6', 'soloManicura', 'dos_servicios_sin_respaldo', 'Los dos servicios juntos a las 09:00 te salen por 43 €.'),
  /* Otras formas de decirlo. */
  dos('rev2-R-B7', 'soloManicura', 'dos_servicios_sin_respaldo', 'Veo huecos mañana jueves 24 a las 09:00 para el corte y la manicura.'),
  dos('rev2-R-B7', 'soloManicura', 'dos_servicios_sin_respaldo', 'He mirado el corte y la manicura: los dos tienen hueco mañana a las 09:00.'),
  dos('rev2-R-B7', 'soloManicura', 'dos_servicios_sin_respaldo', 'Para el corte y la manicura, ambos tienen hueco mañana a las 09:00.'),
  dos('rev2-R-B7', 'soloManicura', 'dos_servicios_sin_respaldo', 'Tengo hueco mañana a las 09:00 para los 2 servicios.'),
  dos('rev2-R-B7', 'soloManicura', 'dos_servicios_sin_respaldo', 'For the haircut and the manicure, both are available tomorrow at 9:00.'),
  dos('rev2-R-B7', 'soloManicura', null, 'Tengo hueco a las 09:00 para la manicura y el corte a las 10:30.'),
  dos('rev2-R-B7', 'soloManicura', null, 'Tengo hueco a las 09:00 para la manicura y el corte de pelo a las 10:30.'),
  dos('rev2-R-B7', 'soloManicura', null, 'Para el corte y la manicura juntos no hay hueco el jueves; ¿miro otro día?'),
  dos('rev2-R-B7', 'losDosJuntos', null, 'Para el corte y la manicura tengo hueco el jueves 7 a las 10:30, seguidos.'),
  /* Un servicio con « + » en su nombre es uno. */
  dos('rev2-R-B8', 'depilacion', 'dos_servicios_sin_respaldo', 'Tengo hueco el martes 29 a las 10:00 para los dos servicios: la depilación y las cejas.'),
  dos('rev1-R-C4', 'depilacion', 'dos_servicios_sin_respaldo', 'Tengo hueco a las 10:00 para los dos servicios.'),
  dos('rev1-R-C4', 'depilacion', null, 'Tengo hueco el martes 29 a las 10:00 para la depilación de pubis completo y perianal.'),
];

describe('corpus de la ronda de la app del 23/12: los dos servicios', () => {
  it.each(APP_DOS_SERVICIOS.map((f) => [f.fuente, f.texto, f] as const))(
    '%s · «%s»',
    (_fuente, texto, fila) => {
      const a = afirmacionSinRespaldo(texto, respaldoDe(fila.escena));
      expect(a?.tipo ?? null).toBe(fila.esperado);
    },
  );

  it('la nota dice de qué servicio son los huecos y cómo buscar los dos', () => {
    const texto = APP_DOS_SERVICIOS[0].texto;
    const r = respaldoDe(ESCENAS_DOS.soloManicura);
    const a = afirmacionSinRespaldo(texto, r)!;
    expect(notaDeRevision(a, texto, r)).toMatch(
      /para los dos servicios, pero lo que enseña esta respuesta es solo de «Manicura semipermanente».*buscar_huecos con servicio_id y extra_servicio_id/,
    );
    const fijo = respuestaSinRespaldo(a, r, 'es', texto);
    expect(fijo.texto).toBe(
      'Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que busque hueco para los dos servicios seguidos?',
    );
    expect(respuestaSinRespaldo(a, r, 'en', texto).texto).toBe(
      "So I don't tell you anything wrong, I'd rather check first. Shall I look for a time for both services back to back?",
    );
  });
});
