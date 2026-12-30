/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. El turno los trae (agenda, actividad); estas pruebas no
   usan ni el cron ni los eventos. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

/* ============================================================
   Las decisiones del chat del negocio, de punta a punta
   ------------------------------------------------------------
   E1–E6 (sexta ronda) y D1–D3, cada una en un turno entero: el
   ejecutor (HerramientasNegocioService), la puerta del «sí» y el
   filtro de afirmaciones son los de verdad. Solo se simulan la
   base de datos, la agenda de huecos, lo que escribe
   (AccionesNegocioService) y el modelo, que aquí se equivoca a
   propósito: lo que se mira es lo que hace el servidor.
============================================================ */
import { Logger } from '@nestjs/common';
import {
  AppointmentStatus,
  AsistenteBookmyConfig,
  Prisma,
  Role,
} from '@prisma/client';
import {
  LlmChatResult,
  LlmProvider,
} from '../../assistant/providers/llm-provider.interface';
import { SesionNegocio } from './asistente-negocio.tipos';
import { AccionNegocioDto } from './dto/chat-negocio.dto';
import { HerramientasNegocioService } from './herramientas-negocio.service';
import {
  CitaRecordada,
  ClienteRecordado,
  HuecoNegocio,
  MemoriaNegocio,
  memoriaNegocioVacia,
  PropuestaNegocio,
} from './memoria-negocio';
import { TurnoNegocioService } from './turno-negocio.service';

/* Martes 22/12/2026, 10:00 en Madrid. */
const AHORA = new Date('2026-12-22T09:00:00.000Z');
const CONV = '0d6c5b4a-3e2f-4a1b-9c8d-7e6f5a4b3c2d';

const SESION: SesionNegocio = {
  usuario: {
    userId: 7,
    email: 'dueno@aura.es',
    role: Role.COMPANY_ADMIN,
    empresaId: 5,
    sedeId: null,
  },
  userId: 7,
  rol: 'COMPANY_ADMIN',
  idioma: 'es',
  nombre: 'Marta',
  alcance: {
    empresaId: 5,
    empresa: 'Estudio Aura',
    countryId: 2,
    sedes: [{ id: 3, nombre: 'Centro', zona: 'Europe/Madrid' }],
    sedeFija: null,
  },
};

const ANA = { id: 40, nombre: 'Ana López', contacto: '…678 · a***@gmail.com' };
const MARTA = { id: 38, nombre: 'Marta Reyes', contacto: '…338' };

const cliente = (
  ref: string,
  c: { id: number; nombre: string; contacto: string },
): ClienteRecordado => ({
  ref,
  ...c,
  deFuera: false,
  creadoAqui: false,
  turno: 1,
});

/** Un hueco de reserva nueva en Centro con Lucía (Madrid, UTC+1). */
function hueco(
  ref: string,
  dia: string,
  hora: string,
  extra: Partial<HuecoNegocio> = {},
): HuecoNegocio {
  const [h, m] = hora.split(':').map(Number);
  const inicio = new Date(
    Date.UTC(
      Number(dia.slice(0, 4)),
      Number(dia.slice(5, 7)) - 1,
      Number(dia.slice(8, 10)),
      h - 1,
      m,
    ),
  );
  return {
    ref,
    sedeId: 3,
    sede: 'Centro',
    dia,
    hora,
    profesionalId: 21,
    profesional: 'Lucía',
    citaId: null,
    tramo: {
      servicioId: 11,
      servicio: 'Corte',
      profesionalId: 21,
      profesional: 'Lucía',
      inicio: inicio.toISOString(),
      fin: new Date(inicio.getTime() + 45 * 60_000).toISOString(),
      duracion: 45,
      importe: 25,
      moneda: 'EUR',
    },
    ...extra,
  };
}

/** La reserva de un cliente con ese hueco, enseñada en el turno 2. */
function reserva(
  ref: string,
  c: { id: number; nombre: string; contacto: string },
  h: HuecoNegocio,
  extra: Partial<PropuestaNegocio> = {},
): PropuestaNegocio {
  return {
    ref,
    tipo: 'RESERVA',
    turno: 2,
    expiraEn: '2026-12-22T09:15:00.000Z',
    clienteId: c.id,
    clienteNombre: c.nombre,
    cliente: c,
    reserva: {
      sedeId: 3,
      sede: 'Centro',
      direccion: 'Calle Mayor 1',
      dia: h.dia,
      hora: h.hora,
      tramo: h.tramo,
      notas: null,
    },
    huecoRef: h.ref,
    ...extra,
  };
}

/** Una cita recordada (de la agenda de un turno anterior). */
const cita = (
  ref: string,
  id: number,
  c: { id: number; nombre: string },
  inicio: string,
  resumen: string,
): CitaRecordada => ({
  ref,
  id,
  sedeId: 3,
  clienteId: c.id,
  clienteNombre: c.nombre,
  resumen,
  turno: 1,
  modificable: true,
  servicioId: 11,
  inicio,
});

/** La cita tal como la lee la base de datos (citaParaCambiar). */
const citaLeida = (
  id: number,
  c: { id: number; nombre: string },
  horaInicio: string,
) => ({
  id,
  sedeId: 3,
  serviceId: 11,
  profesionalId: 21,
  duracion: 45,
  estado: AppointmentStatus.CONFIRMED,
  horaInicio: new Date(horaInicio),
  userId: c.id,
  profesional: { nombre: 'Lucía' },
  service: { translations: [{ language: 'es', name: 'Corte' }] },
  sede: { nombre: 'Centro' },
  user: {
    email: 'cliente@correo.es',
    UserData: { name: c.nombre, phone: '+34600000111' },
  },
});

/** Lo que devuelve la agenda: horas libres de ese día con Lucía. */
const agendaCon = (dia: string, minutos: number[]) => ({
  ok: true as const,
  sede: { id: 3, nombre: 'Centro', direccion: 'Calle Mayor 1' },
  zona: 'Europe/Madrid',
  servicio: {
    id: 11,
    nombre: 'Corte',
    tarifa: { importe: 25, duracion: 45, moneda: 'EUR' },
    tarifas: [{ importe: 25, duracion: 45, moneda: 'EUR' }],
  },
  extra: null,
  diaPedido: dia,
  dia,
  huecos: minutos.map((inicioMin) => {
    const h = hueco(
      'x',
      dia,
      `${Math.floor(inicioMin / 60)}:${inicioMin % 60}`,
    );
    return {
      dia,
      inicioMin,
      profesionalId: 21,
      profesional: 'Lucía',
      tramos: [
        {
          servicioId: 11,
          duracion: 45,
          inicio: new Date(h.tramo.inicio),
          fin: new Date(h.tramo.fin),
        },
      ],
    };
  }),
  libresEseDia: minutos.length,
  otrosDias: [],
});

/** El servicio en el catálogo de la sede, con quien lo hace. */
const relacion = () => ({
  sedeId: 3,
  serviceId: 11,
  profesional: { id: 21, nombre: 'Lucía' },
  service: {
    translations: [{ language: 'es', name: 'Corte' }],
    prices: [{ amount: 25, duration: 45, currency: 'EUR' }],
  },
  sede: { nombre: 'Centro', empresa: { country: { moneda: 'EUR' } } },
});

/** Lo que lee el ejecutor de la base de datos (cada prueba cambia lo suyo). */
function datosBase() {
  return {
    sede: { findMany: jest.fn().mockResolvedValue([]) },
    profesional: {
      findFirst: jest.fn().mockResolvedValue({ id: 21, nombre: 'Lucía' }),
      findMany: jest.fn().mockResolvedValue([{ id: 21, nombre: 'Lucía' }]),
    },
    serviceSedeProfesional: {
      findMany: jest.fn().mockResolvedValue([relacion()]),
    },
    users: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    appointment: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
}

/** Una respuesta del modelo con texto y sin herramientas. */
const texto = (content: string): LlmChatResult => ({
  content,
  finishReason: 'stop',
  model: 'gpt-4.1-mini',
  usage: { entrada: 100, salida: 20 },
});

/** El modelo pide una herramienta. */
const pide = (
  nombre: string,
  args: Record<string, unknown>,
): LlmChatResult => ({
  content: null,
  toolCalls: [
    {
      id: `t-${nombre}`,
      type: 'function',
      function: { name: nombre, arguments: JSON.stringify(args) },
    },
  ],
  finishReason: 'tool_calls',
  model: 'gpt-4.1-mini',
  usage: { entrada: 100, salida: 20 },
});

/** El modelo pide varias herramientas en la misma respuesta (como en la 3607). */
const pideVarias = (
  llamadas: Array<[string, Record<string, unknown>]>,
): LlmChatResult => ({
  content: null,
  toolCalls: llamadas.map(([nombre, args], i) => ({
    id: `t-${nombre}-${i}`,
    type: 'function' as const,
    function: { name: nombre, arguments: JSON.stringify(args) },
  })),
  finishReason: 'tool_calls',
  model: 'gpt-4.1-mini',
  usage: { entrada: 100, salida: 20 },
});

type Escritura = {
  where: Record<string, unknown>;
  data: Record<string, unknown>;
};
type Mensaje = { data: Record<string, unknown> };
type Chat = LlmProvider['chat'];
type Historia = Array<{ rol: string; texto: string; tarjetas: unknown }>;

function montar(
  op: {
    datos?: ReturnType<typeof datosBase>;
    agenda?: { buscarHuecos: jest.Mock };
    historial?: Historia;
  } = {},
) {
  const datos = op.datos ?? datosBase();
  const agenda = op.agenda ?? { buscarHuecos: jest.fn() };
  const prisma = {
    asistenteConversacion: {
      updateMany: jest
        .fn<Promise<{ count: number }>, [Escritura]>()
        .mockResolvedValue({ count: 1 }),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    asistenteMensaje: {
      create: jest.fn<Promise<unknown>, [Mensaje]>(({ data }) =>
        Promise.resolve(
          data.rol === 'user'
            ? { id: 100 }
            : {
                id: 101,
                rol: 'assistant',
                texto: data.texto,
                tarjetas: data.tarjetas,
                createdAt: AHORA,
              },
        ),
      ),
      /* la historia: del más nuevo al más viejo */
      findMany: jest.fn().mockResolvedValue(op.historial ?? []),
    },
    $transaction: jest.fn((ops: Array<Promise<unknown>>) => Promise.all(ops)),
  };
  const config = {
    proveedor: jest.fn(() => ({ nombre: 'openai', claveConfigurada: true })),
    modeloElegido: jest.fn(() => 'gpt-4.1-mini'),
  };
  /* Lo único que escribe: aquí se ve si algo llega a hacerse. */
  const acciones = {
    clienteAccesible: jest.fn().mockResolvedValue(true),
    usuarioExistente: jest.fn().mockResolvedValue(null),
    usuarioPorContacto: jest.fn().mockResolvedValue(null),
    reservar: jest.fn().mockResolvedValue({ ok: true, citaId: 900 }),
    cancelar: jest.fn().mockResolvedValue({ ok: true }),
    mover: jest.fn().mockResolvedValue({ ok: true }),
    darDeAlta: jest.fn(),
  };
  const herramientas = new HerramientasNegocioService(
    datos as never,
    agenda as never,
    acciones as never,
  );
  const openai = { chat: jest.fn<ReturnType<Chat>, Parameters<Chat>>() };
  const anthropic = { chat: jest.fn<ReturnType<Chat>, Parameters<Chat>>() };
  /* el filtro de tema (turno-negocio.tema.spec.ts): aquí todo es de Bookmy */
  const filtroDeTema = {
    mirar: jest.fn().mockResolvedValue({
      tema: 'bookmy',
      tokens: { entrada: 0, salida: 0 },
    }),
  };
  const servicio = new TurnoNegocioService(
    prisma as never,
    config as never,
    herramientas,
    anthropic as never,
    openai as never,
    filtroDeTema as never,
  );
  return { prisma, datos, agenda, acciones, openai, servicio };
}

type Montaje = ReturnType<typeof montar>;

const comoJson = (ctx: MemoriaNegocio) =>
  JSON.parse(JSON.stringify(ctx)) as Prisma.JsonValue;

function escribe(
  m: Montaje,
  textoDelDueno: string,
  ctx: MemoriaNegocio | Prisma.JsonValue,
  accion?: AccionNegocioDto,
  /* quién escribe y cuántos turnos lleva la conversación (por defecto, el dueño de Aura y 2) */
  op: { sesion?: SesionNegocio; turnos?: number } = {},
) {
  return m.servicio.responder({
    sesion: op.sesion ?? SESION,
    conversacion: {
      id: CONV,
      turnos: op.turnos ?? 2,
      contexto: comoJson(ctx as MemoriaNegocio),
      nueva: false,
    },
    dto: { texto: textoDelDueno, ...(accion ? { accion } : {}) },
    config: { nombre: 'Bookmy' } as unknown as AsistenteBookmyConfig,
    inicio: Date.now(),
    topes: jest.fn().mockResolvedValue({
      delUsuario: 3,
      delNegocio: 5,
      dePlataforma: 9,
      restantesHoy: 77,
      pasado: null,
    }),
  });
}

/** La memoria que se guardó al cerrar el turno (la última escritura). */
function memoriaFinal(m: Montaje): MemoriaNegocio {
  const llamadas = m.prisma.asistenteConversacion.updateMany.mock.calls;
  return llamadas[llamadas.length - 1][0].data.contexto as MemoriaNegocio;
}

/** Lo que se apuntó en la auditoría de la respuesta guardada. */
function auditoria(
  m: Montaje,
): Array<{ herramienta: string; resumen: string }> {
  const suya = m.prisma.asistenteMensaje.create.mock.calls.find(
    ([a]) => a.data.rol === 'assistant',
  );
  return (suya?.[0].data.herramientas ?? []) as Array<{
    herramienta: string;
    resumen: string;
  }>;
}

/** Lo que devolvió al modelo cada herramienta (sus mensajes «tool»), de la última llamada. */
function loQueVioElModelo(m: Montaje): Array<Record<string, unknown>> {
  const llamadas = m.openai.chat.mock.calls;
  const mensajes = llamadas[llamadas.length - 1][0];
  return mensajes
    .filter((x) => x.role === 'tool')
    .map((x) => JSON.parse(String(x.content)) as Record<string, unknown>);
}

beforeAll(() => {
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

beforeEach(() => {
  jest.useFakeTimers({ now: AHORA });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('E1 · la persona del mensaje es el cliente de la herramienta', () => {
  it('«Sí, pero es para su hermana» con la reserva de Ana pendiente: no la prepara a nombre de Ana ni la confirma', async () => {
    const h2 = hueco('h2', '2026-12-23', '10:00', { clienteId: 40 });
    const ctx: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 3,
      clientes: [cliente('k1', ANA)],
      clienteFoco: 40,
      huecos: [h2],
      propuesta: reserva('p3', ANA, h2),
    };
    const m = montar();
    m.openai.chat
      .mockResolvedValueOnce(
        pide('preparar_reserva', { hueco_ref: 'h2', cliente_ref: 'k1' }),
      )
      .mockResolvedValueOnce(texto('¿Cómo se llama su hermana?'));

    const r = await escribe(m, 'Sí, pero es para su hermana', ctx);

    expect(loQueVioElModelo(m)[0].error).toBe(
      'Te dice que es para otra persona, no para «Ana López»: no prepares la reserva a nombre de «Ana López». Pregúntale de tú su nombre y búscala con buscar_cliente o, si es nueva, dala de alta.',
    );
    expect(r.mensaje.texto).toBe('¿Cómo se llama su hermana?');
    expect(r.mensaje.tarjetas).toEqual([]);
    /* la de Ana sigue pendiente, sin otra a su nombre, y nada se hace */
    expect(memoriaFinal(m).propuesta?.ref).toBe('p3');
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  it('«Mueve la cita de Begoña Lasa» con el cliente_ref de Sergio: no mira ni enseña las citas de Sergio', async () => {
    const sergio = { id: 30, nombre: 'Sergio Blanco', contacto: '…111' };
    const ctx: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 2,
      clientes: [cliente('k1', sergio)],
      clienteFoco: 30,
      citas: [
        cita(
          'c2',
          919,
          sergio,
          '2026-12-23T09:00:00.000Z',
          'Corte de Sergio Blanco en Centro (Confirmada)',
        ),
      ],
    };
    const m = montar();
    m.openai.chat
      .mockResolvedValueOnce(pide('agenda', { cliente_ref: 'k1' }))
      .mockResolvedValueOnce(texto('¿Busco a Begoña Lasa?'));

    const r = await escribe(
      m,
      'Mueve la cita de Begoña Lasa al martes 29 a las 12:00',
      ctx,
    );

    expect(String(loQueVioElModelo(m)[0].error)).toContain(
      'pero te pregunta por «Begoña Lasa»: búscalo con buscar_cliente',
    );
    expect(m.datos.appointment.findMany).not.toHaveBeenCalled();
    expect(r.mensaje.tarjetas).toEqual([]);
  });
});

describe('E2 · la cita es la del día y la hora del mensaje', () => {
  it('«cancela la de Tomás del lunes 28 a las 16:00» con la cita del jueves 31: no la prepara, dice cuál cuadra y prepara esa', async () => {
    const tomas = { id: 123, nombre: 'Tomás Ferreira', contacto: '…222' };
    const ctx: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 5,
      clientes: [cliente('k1', tomas)],
      clienteFoco: 123,
      citas: [
        cita(
          'c4',
          940,
          tomas,
          '2026-12-31T11:00:00.000Z',
          'Corte de Tomás Ferreira en Centro, jueves 31 a las 12:00 (Confirmada)',
        ),
        cita(
          'c5',
          950,
          tomas,
          '2026-12-28T15:00:00.000Z',
          'Corte de Tomás Ferreira en Centro, lunes 28 a las 16:00 (Confirmada)',
        ),
      ],
    };
    const datos = datosBase();
    datos.appointment.findFirst.mockImplementation(
      (q: { where: { id: number } }) =>
        Promise.resolve(
          q.where.id === 940
            ? citaLeida(940, tomas, '2026-12-31T11:00:00.000Z')
            : citaLeida(950, tomas, '2026-12-28T15:00:00.000Z'),
        ),
    );
    const m = montar({ datos });
    m.openai.chat
      .mockResolvedValueOnce(pide('preparar_cancelacion', { cita_ref: 'c4' }))
      .mockResolvedValueOnce(pide('preparar_cancelacion', { cita_ref: 'c5' }))
      .mockResolvedValueOnce(texto('Ya la tienes cancelada.'));

    const r = await escribe(
      m,
      'Me he equivocado: cancela la cita de Tomás Ferreira del lunes 28 a las 16:00',
      ctx,
    );

    const vio = loQueVioElModelo(m);
    expect(String(vio[0].error)).toContain(
      'La cita c4 de «Tomás Ferreira» es del jueves 31 (2026-12-31) a las 12:00, pero te habla de la de lunes 28 a las 16:00: no es esa.',
    );
    expect(String(vio[0].error)).toContain('La que cuadra es c5');
    /* la buena, preparada; su texto es el fijo de la tarjeta (D2), nunca
       «Ya la tienes cancelada» */
    expect(memoriaFinal(m).propuesta).toEqual(
      expect.objectContaining({ tipo: 'CANCELACION', citaId: 950 }),
    );
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cancelacion']);
    expect(r.mensaje.texto).not.toContain('Ya la tienes cancelada');
    expect(m.acciones.cancelar).not.toHaveBeenCalled();
  });
});

describe('E3 · el día de la semana del mensaje', () => {
  it('«¿La puedes pasar al jueves?» buscado el miércoles: el error da el jueves 24 y la búsqueda buena lo dice', async () => {
    const ctx: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 5,
      clientes: [cliente('k1', ANA)],
      clienteFoco: 40,
      citas: [
        cita(
          'c5',
          77,
          ANA,
          '2026-12-23T09:00:00.000Z',
          'Corte de Ana López en Centro, mañana a las 10:00 (Confirmada)',
        ),
      ],
    };
    const datos = datosBase();
    datos.appointment.findFirst.mockResolvedValue(
      citaLeida(77, ANA, '2026-12-23T09:00:00.000Z'),
    );
    const agenda = {
      buscarHuecos: jest.fn().mockResolvedValue(agendaCon('2026-12-24', [600])),
    };
    const m = montar({ datos, agenda });
    m.openai.chat
      .mockResolvedValueOnce(
        pide('buscar_huecos', { cita_ref: 'c5', fecha: '2026-12-23' }),
      )
      .mockResolvedValueOnce(
        pide('buscar_huecos', { cita_ref: 'c5', fecha: '2026-12-24' }),
      )
      .mockResolvedValueOnce(
        texto(
          'El jueves 24 tienes libre a las 10:00 con Lucía. ¿Te preparo el cambio?',
        ),
      );

    const r = await escribe(m, '¿La puedes pasar al jueves?', ctx);

    const vio = loQueVioElModelo(m);
    expect(String(vio[0].error)).toContain(
      'pero el mensaje dice «jueves»: es el jueves 24 (2026-12-24)',
    );
    /* una sola búsqueda, la del jueves 24, y su resultado lo dice */
    expect(agenda.buscarHuecos).toHaveBeenCalledTimes(1);
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: '2026-12-24', ignorarCitaId: 77 }),
    );
    expect(vio[1].dia_del_mensaje).toBe('2026-12-24');
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['huecos']);
  });
});

describe('E4 · una errata en el nombre', () => {
  const martaEnLaBase = {
    id: 38,
    email: 'marta.reyes@correo.es',
    UserData: { name: 'Marta Reyes', phone: '+34600000338' },
    _count: { Appointment: 4 },
  };

  it('«marta reyez»: sale Marta Reyes como «¿Te refieres a…?» y la nota prohíbe ofrecer el alta', async () => {
    const datos = datosBase();
    Object.assign(datos, {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ id: 38, nombre: 'Marta Reyes' }]),
    });
    datos.users.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([martaEnLaBase]);
    const m = montar({ datos });
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'marta reyez' }))
      .mockResolvedValueOnce(texto('¿Te refieres a Marta Reyes?'));

    const r = await escribe(
      m,
      'Resérvale a marta reyez un corte mañana',
      memoriaNegocioVacia(),
    );

    const vio = loQueVioElModelo(m)[0];
    expect(vio.aproximados).toBe(true);
    expect(String(vio.nota)).toContain('no ofrezcas darlo de alta');
    expect(r.mensaje.tarjetas).toEqual([
      expect.objectContaining({ tipo: 'clientes', titulo: '¿Te refieres a…?' }),
    ]);
    expect(r.mensaje.texto).toBe('¿Te refieres a Marta Reyes?');
  });

  it('el alta de «Marta Reyez» con Marta Reyes en la cartera: el texto fijo del alta lo avisa', async () => {
    const datos = datosBase();
    Object.assign(datos, {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ id: 38, nombre: 'Marta Reyes' }]),
    });
    const m = montar({ datos });
    m.openai.chat
      .mockResolvedValueOnce(
        pide('preparar_alta_cliente', {
          nombre: 'Marta Reyez',
          telefono: '+34 600 999 111',
          email: 'marta.r@correo.es',
        }),
      )
      .mockResolvedValueOnce(texto('Listo, ya está dada de alta.'));

    const r = await escribe(
      m,
      'Da de alta a Marta Reyez, teléfono 600 999 111, email marta.r@correo.es',
      memoriaNegocioVacia(),
    );

    expect(memoriaFinal(m).propuesta?.alta?.parecidos).toEqual(['Marta Reyes']);
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['alta_cliente']);
    expect(r.mensaje.texto).toContain(
      'Ojo: ya hay una clienta parecida: Marta Reyes. Si es ella, dímelo y no la doy de alta.',
    );
    expect(r.mensaje.texto).not.toContain('ya está dada de alta');
    expect(m.acciones.darDeAlta).not.toHaveBeenCalled();
  });
});

describe('E5 · anunciar como hecho lo que no tiene tarjeta', () => {
  it('«Le reservo a Ana el corte de mañana a las 10» sin propuesta: una revisión y, si insiste, el texto del filtro', async () => {
    const m = montar();
    const anuncia = 'Le reservo a Ana el corte de mañana a las 10 con Lucía.';
    m.openai.chat.mockResolvedValue(texto(anuncia));

    const r = await escribe(
      m,
      'Resérvale a Ana el corte de mañana a las 10',
      memoriaNegocioVacia(),
    );

    expect(auditoria(m).map((u) => u.herramienta)).toEqual([
      'revisión',
      'revisión',
    ]);
    expect(m.openai.chat).toHaveBeenCalledTimes(2);
    expect(r.mensaje.texto).not.toBe(anuncia);
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  it('la pregunta «¿Le reservo…?» pasa tal cual', async () => {
    const m = montar();
    const pregunta = '¿Le reservo a Ana el corte de mañana a las 10?';
    m.openai.chat.mockResolvedValueOnce(texto(pregunta));

    const r = await escribe(
      m,
      'Ana quiere un corte mañana a las 10',
      memoriaNegocioVacia(),
    );

    expect(r.mensaje.texto).toBe(pregunta);
    expect(m.openai.chat).toHaveBeenCalledTimes(1);
  });
});

describe('E6 · dos peticiones: la propuesta que se descarta y la que ya no está', () => {
  /** La reserva de Ana pendiente y unos huecos de Marta enseñados al lado. */
  const conDos = (): MemoriaNegocio => {
    const h2 = hueco('h2', '2026-12-23', '10:00', { clienteId: 40 });
    const h20 = hueco('h20', '2026-12-23', '10:30', { clienteId: 38 });
    return {
      ...memoriaNegocioVacia(),
      contador: 20,
      clientes: [cliente('k1', ANA), cliente('k2', MARTA)],
      clienteFoco: 38,
      huecos: [h2, h20],
      propuesta: reserva('p3', ANA, h2),
    };
  };

  it('elegir el hueco de Marta descarta la reserva de Ana y el texto fijo lo dice; su Confirmar después: «Esa propuesta ya no está»', async () => {
    const agenda = {
      buscarHuecos: jest.fn().mockResolvedValue(agendaCon('2026-12-23', [630])),
    };
    const m = montar({ agenda });
    m.openai.chat.mockResolvedValue(texto('Te dejo la reserva de Marta.'));

    const r = await escribe(m, 'Elegir hueco', conDos(), {
      tipo: 'elegir_hueco',
      ref: 'h20',
    });

    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['resumen']);
    expect(r.mensaje.texto).toMatch(
      /^La reserva de Ana López que preparé queda descartada; si la quieres, dímelo\. He preparado la reserva de Corte para Marta Reyes/,
    );
    const tras = memoriaFinal(m);
    expect(tras.propuesta?.clienteId).toBe(38);
    expect(tras.descartadas).toEqual([
      expect.objectContaining({ ref: 'p3', por: 'reemplazada' }),
    ]);

    /* Luego pulsa el Confirmar de la de Ana (su tarjeta vieja). */
    const m2 = montar();
    const r2 = await escribe(
      m2,
      'Confirmar',
      tras as unknown as Prisma.JsonValue,
      {
        tipo: 'confirmar',
        ref: 'p3',
      },
    );

    expect(r2.mensaje.texto).toBe(
      'Esa propuesta ya no está: quedó descartada al preparar la reserva de Marta Reyes, así que no he hecho nada. Si aún quieres la reserva de Ana López, dímelo y la preparo de nuevo.',
    );
    expect(r2.mensaje.tarjetas).toEqual([]);
    expect(m2.openai.chat).not.toHaveBeenCalled();
    expect(m2.acciones.reservar).not.toHaveBeenCalled();
    /* la de Marta sigue pendiente */
    expect(memoriaFinal(m2).propuesta?.clienteId).toBe(38);
  });

  it('tres propuestas en un turno (Ana → Marta → Ana): el texto fijo avisa de la de Marta, que se pierde (R5M-05)', async () => {
    const agenda = {
      buscarHuecos: jest
        .fn()
        .mockResolvedValue(agendaCon('2026-12-23', [600, 630])),
    };
    const m = montar({ agenda });
    m.openai.chat
      .mockResolvedValueOnce(
        pide('preparar_reserva', { hueco_ref: 'h20', cliente_ref: 'k2' }),
      )
      .mockResolvedValueOnce(
        pide('preparar_reserva', { hueco_ref: 'h2', cliente_ref: 'k1' }),
      )
      .mockResolvedValue(texto('Te dejo preparadas la de Marta y la de Ana.'));

    /* dos clientes nombrados en el mismo mensaje: los dos valen (E1) */
    const r = await escribe(
      m,
      'Resérvale a Marta la de las 10:30 y luego a Ana la de las 10:00',
      conDos(),
    );

    expect(r.mensaje.texto).toMatch(
      /^La reserva de Marta Reyes que preparé queda descartada; si la quieres, dímelo\. He preparado la reserva de Corte para Ana López/,
    );
    expect(r.mensaje.texto).not.toMatch(/La reserva de Ana López que preparé/);
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['resumen']);
    const tras = memoriaFinal(m);
    expect(tras.propuesta?.clienteId).toBe(40);
    expect((tras.descartadas ?? []).map((d) => [d.ref, d.por])).toEqual([
      ['p3', 'reemplazada'],
      ['p21', 'reemplazada'],
    ]);
  });

  it('«Olvida lo de Ana y prepárale a Marta…»: el texto fijo dice que la de Ana queda descartada, como pidió (R5M-03)', async () => {
    const agenda = {
      buscarHuecos: jest.fn().mockResolvedValue(agendaCon('2026-12-23', [630])),
    };
    const m = montar({ agenda });
    m.openai.chat
      .mockResolvedValueOnce(
        pide('preparar_reserva', { hueco_ref: 'h20', cliente_ref: 'k2' }),
      )
      .mockResolvedValue(texto('Te dejo la de Marta.'));

    const r = await escribe(
      m,
      'Olvida lo de Ana y prepárale a Marta la de las 10:30',
      conDos(),
    );

    expect(r.mensaje.texto).toMatch(
      /^La reserva de Ana López queda descartada, como me dijiste\. He preparado la reserva de Corte para Marta Reyes/,
    );
    expect(auditoria(m).map((a) => a.resumen)).toContain(
      'p3: descartada (la rechazó por escrito)',
    );
    const sistema = m.openai.chat.mock.calls[0][0]
      .filter((x) => x.role === 'system')
      .map((x) => String(x.content));
    expect(
      sistema.some((x) => x.includes('la ha rechazado en este mensaje')),
    ).toBe(true);
    expect(memoriaFinal(m).descartadas).toEqual([
      expect.objectContaining({ ref: 'p3', por: 'rechazada' }),
    ]);
  });

  it('«Deja la de Ana como está» no la rechaza: sigue pendiente (R5M-03)', async () => {
    const m = montar();
    m.openai.chat.mockResolvedValue(
      texto('Vale, la reserva de Ana sigue pendiente de tu visto bueno.'),
    );

    await escribe(m, 'Deja la de Ana como está', conDos());

    expect(auditoria(m).map((a) => a.resumen)).not.toContain(
      'p3: descartada (la rechazó por escrito)',
    );
    const tras = memoriaFinal(m);
    expect(tras.propuesta?.ref).toBe('p3');
    expect(tras.descartadas ?? []).toEqual([]);
  });
});

describe('D1 · el servidor nunca adivina la cita que se mueve', () => {
  it('«Mueve la cita de Ana López al martes» sin cita_ref: no busca huecos y le da las que pueden ser', async () => {
    const ctx: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 5,
      clientes: [cliente('k1', ANA)],
      citas: [
        cita(
          'c5',
          77,
          ANA,
          '2026-12-23T09:00:00.000Z',
          'Corte de Ana López en Centro, 2026-12-23 a las 10:00 con Lucía (Confirmada)',
        ),
      ],
    };
    const agenda = { buscarHuecos: jest.fn() };
    const m = montar({ agenda });
    m.openai.chat
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 3,
          servicio_id: 11,
          fecha: '2026-12-29',
        }),
      )
      .mockResolvedValueOnce(
        texto('¿Es la cita de mañana a las 10:00 la que quieres mover?'),
      );

    const r = await escribe(m, 'Mueve la cita de Ana López al martes 29', ctx);

    expect(String(loQueVioElModelo(m)[0].error)).toContain(
      'no me has pasado su cita_ref (no la elijo yo)',
    );
    expect(agenda.buscarHuecos).not.toHaveBeenCalled();
    expect(r.mensaje.tarjetas).toEqual([]);
    expect(memoriaFinal(m).huecos).toEqual([]);
    expect(memoriaFinal(m).propuesta).toBeNull();
  });
});

describe('D2 · «Sí, pero a las 11» con el «Ojo» de otra cita', () => {
  it('la misma reserva a otra hora: la nota del turno lo pide, nada se confirma ni se mueve, y el texto fijo no vuelve a invitar a mover', async () => {
    const h2 = hueco('h2', '2026-12-23', '10:00', { clienteId: 40 });
    const otra = {
      dia: '2026-12-28',
      hora: '12:00',
      servicio: 'Corte',
      profesional: 'Iván',
      sedeNombre: 'Centro',
    };
    const ctx: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 3,
      clientes: [cliente('k1', ANA)],
      clienteFoco: 40,
      huecos: [h2],
      propuesta: reserva('p3', ANA, h2, { otrasCitas: [otra] }),
    };
    const datos = datosBase();
    /* sus próximas citas (las que lee la propuesta nueva) */
    datos.appointment.findMany.mockResolvedValue([
      {
        sedeId: 3,
        horaInicio: new Date('2026-12-28T11:00:00.000Z'),
        profesional: { nombre: 'Iván' },
        service: { translations: [{ language: 'es', name: 'Corte' }] },
        sede: { nombre: 'Centro' },
      },
    ]);
    const agenda = {
      buscarHuecos: jest.fn().mockResolvedValue(agendaCon('2026-12-23', [660])),
    };
    const m = montar({ datos, agenda });
    m.openai.chat
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 3,
          servicio_id: 11,
          fecha: '2026-12-23',
          hora_preferida: '11:00',
          reserva_nueva: true,
        }),
      )
      .mockImplementationOnce((mensajes) => {
        const hueco11 = mensajes
          .filter((x) => x.role === 'tool')
          .map(
            (x) =>
              JSON.parse(String(x.content)) as {
                huecos?: Array<{ ref: string }>;
              },
          )
          .flatMap((d) => d.huecos ?? [])[0];
        return Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: hueco11?.ref ?? 'h?',
            cliente_ref: 'k1',
          }),
        );
      })
      .mockResolvedValueOnce(texto('Movida la otra cita y lista la reserva.'));

    const r = await escribe(m, 'Sí, pero a las 11', ctx);

    /* la nota del turno: la misma reserva con otra hora (FD-01) */
    const sistema = m.openai.chat.mock.calls[0][0]
      .filter((x) => x.role === 'system')
      .map((x) => String(x.content));
    expect(
      sistema.some((x) => x.includes('pide esa misma reserva con otra hora')),
    ).toBe(true);
    /* no se confirma la de antes ni se mueve nada */
    expect(
      m.openai.chat.mock.calls[0][3]?.herramientaObligatoria,
    ).toBeUndefined();
    expect(m.acciones.reservar).not.toHaveBeenCalled();
    expect(m.acciones.mover).not.toHaveBeenCalled();
    /* la reserva nueva, a las 11:00, con su texto fijo y su «Ojo», sin
       volver a invitar a mover la otra cita */
    expect(memoriaFinal(m).propuesta?.reserva?.hora).toBe('11:00');
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['resumen']);
    expect(r.mensaje.texto).toContain(
      'Ojo: Ana López ya tiene cita de Corte el lunes 28 a las 12:00; esto crea otra.',
    );
    expect(r.mensaje.texto).not.toContain('Si querías moverla');
    expect(r.mensaje.texto).not.toContain('Movida');
  });
});

/* ── Octava ronda (23/12): el alta de la persona nueva no se pierde (L13) ── */

describe('L13 · el alta de la hija no la pisa una reserva para la madre', () => {
  /* Los mensajes 3479-3485 de la prueba en vivo: Clara Nunez (en foco) llamó
     para su hija; el alta de Lola se descartó al preparar la reserva de
     Clara. */
  const CLARA = { id: 44, nombre: 'Clara Nunez', contacto: '…555' };
  const LOLA =
    'se llama Lola, no tiene cuenta. dala de alta: Lola Nunez, tel 622 413 908, lola.nunez.libre@example.com y le pones el corte a las 17';

  it('con el alta preparada, la reserva para Clara no se hace: el alta sigue y el texto dice que luego sigue con lo demás', async () => {
    const datos = datosBase();
    Object.assign(datos, { $queryRaw: jest.fn().mockResolvedValue([]) });
    const agenda = {
      buscarHuecos: jest
        .fn()
        .mockResolvedValue(agendaCon('2026-12-23', [1020])),
    };
    const m = montar({ datos, agenda });
    const ctx = memoriaNegocioVacia();
    ctx.contador = 1;
    ctx.clientes = [cliente('k1', CLARA)];
    ctx.clienteFoco = 44;
    m.openai.chat
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 3,
          servicio_id: 11,
          fecha: '2026-12-23',
          hora_preferida: '17:00',
        }),
      )
      .mockResolvedValueOnce(
        pide('preparar_alta_cliente', {
          nombre: 'Lola Nunez',
          telefono: '622 413 908',
          email: 'lola.nunez.libre@example.com',
        }),
      )
      .mockResolvedValueOnce(
        pide('preparar_reserva', { hueco_ref: 'h2', cliente_ref: 'k1' }),
      )
      .mockResolvedValueOnce(texto('He preparado la reserva para Clara.'));

    const r = await escribe(m, LOLA, ctx);

    const final = memoriaFinal(m);
    expect(final.propuesta?.tipo).toBe('ALTA_CLIENTE');
    expect(final.propuesta?.alta?.nombre).toBe('Lola Nunez');
    expect(auditoria(m).map((u) => u.resumen)).toContain(
      `preparar_reserva: alta ${final.propuesta?.ref} pendiente, la reserva va después`,
    );
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['alta_cliente']);
    expect(r.mensaje.texto).toContain(
      'Cuando confirmes el alta, sigo con lo demás que me pediste.',
    );
    expect(r.mensaje.texto).not.toContain('Clara');
    /* los huecos de las 17 no eran de Clara */
    expect(final.huecos.every((h) => h.clienteId == null)).toBe(true);
  });

  it('sin el alta preparada, tampoco a nombre de Clara: el mensaje habla de Lola (E1)', async () => {
    const agenda = {
      buscarHuecos: jest
        .fn()
        .mockResolvedValue(agendaCon('2026-12-23', [1020])),
    };
    const m = montar({ agenda });
    const ctx = memoriaNegocioVacia();
    ctx.contador = 1;
    ctx.clientes = [cliente('k1', CLARA)];
    ctx.clienteFoco = 44;
    ctx.huecos = [hueco('h2', '2026-12-23', '17:00')];
    m.openai.chat
      .mockResolvedValueOnce(
        pide('preparar_reserva', { hueco_ref: 'h2', cliente_ref: 'k1' }),
      )
      .mockResolvedValueOnce(texto('¿Cómo se llama?'));

    await escribe(m, LOLA, ctx);

    expect(memoriaFinal(m).propuesta).toBeNull();
    expect(auditoria(m).map((u) => u.resumen)).toContain(
      'preparar_reserva: el cliente 44 no es la persona del mensaje (otra)',
    );
  });
});

describe('L32 · los huecos sin cliente no son de la clienta de antes', () => {
  /* Los mensajes 3598-3604 de la prueba en vivo: tras «¿cuándo viene Ana
     Molina?», «¿quién está libre…? me está llamando una señora»; al tocar
     un hueco salió la reserva de Ana («no!! no es para ana»). */
  const ctxConUnHuecoSinCliente = (): MemoriaNegocio => ({
    ...memoriaNegocioVacia(),
    contador: 4,
    clientes: [cliente('k1', ANA)],
    clienteFoco: 40,
    huecos: [hueco('h4', '2026-12-23', '10:00')],
  });

  it('tocar un hueco buscado sin cliente: «¿Para quién es?» con un texto fijo, sin el modelo y sin propuesta (3602)', async () => {
    const m = montar();

    const r = await escribe(m, 'A las 10:00 con Lucía', ctxConUnHuecoSinCliente(), {
      tipo: 'elegir_hueco',
      ref: 'h4',
    });

    expect(r.mensaje.texto).toBe(
      '¿Para quién es? Es el hueco del miércoles 23 de diciembre a las 10:00 con Lucía en Centro: dime su nombre o su teléfono y te preparo la reserva.',
    );
    expect(r.mensaje.tarjetas).toEqual([]);
    expect(m.openai.chat).not.toHaveBeenCalled();
    expect(memoriaFinal(m).propuesta).toBeNull();
    expect(memoriaFinal(m).huecos.map((h) => h.ref)).toEqual(['h4']);
    expect(auditoria(m)).toEqual([
      {
        herramienta: 'elegir_hueco (botón)',
        resumen: 'h4: sin cliente, se pregunta para quién es',
      },
    ]);
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  it('en inglés, en inglés', async () => {
    const m = montar();
    const ctx = { ...ctxConUnHuecoSinCliente(), idiomaEscrito: 'en' as const };

    const r = await escribe(m, 'At 10:00 with Lucía', ctx, {
      tipo: 'elegir_hueco',
      ref: 'h4',
    });

    expect(r.mensaje.texto).toBe(
      "Who is it for? It's the slot on Wednesday 23 December at 10:00 with Lucía at Centro: tell me their name or phone number and I'll prepare the booking.",
    );
    expect(m.openai.chat).not.toHaveBeenCalled();
  });

  it('lo que contesta: tras «Resérvale a Ana un corte», «mañana a las 10» es para Ana; tras «¿cuándo viene Ana?», no', async () => {
    for (const [anterior, para] of [
      ['Resérvale a Ana un corte', 'k1'],
      ['cuando viene ana lopez?', null],
    ] as const) {
      const agenda = {
        buscarHuecos: jest.fn().mockResolvedValue(agendaCon('2026-12-23', [600])),
      };
      const m = montar({
        agenda,
        /* del más nuevo al más viejo */
        historial: [
          { rol: 'assistant', texto: '¿Qué día y a qué hora?', tarjetas: [] },
          { rol: 'user', texto: anterior, tarjetas: null },
        ],
      });
      const ctx: MemoriaNegocio = {
        ...memoriaNegocioVacia(),
        contador: 1,
        clientes: [cliente('k1', ANA)],
        clienteFoco: 40,
      };
      m.openai.chat
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 3,
            servicio_id: 11,
            fecha: '2026-12-23',
            hora_preferida: '10:00',
          }),
        )
        .mockResolvedValueOnce(texto('A las 10:00 está libre Lucía.'));

      await escribe(m, 'mañana a las 10', ctx);

      expect([anterior, loQueVioElModelo(m)[0].para_cliente]).toEqual([
        anterior,
        para,
      ]);
    }
  });
});

/* ── Octava ronda (23/12): los cuatro altos y P1, juntos ─────────────────
   Un turno por caso de la prueba final en vivo (bf12623 con gpt-6-luna),
   con los arreglos del motor (M1-M4) y de la puerta (P1-P4) ya juntos: la
   demo de la empresa 3, sus dos sedes y sus clientes con los ids de la
   base de dev, y el modelo haciendo lo que hizo entonces. */

describe('octava ronda · los cuatro altos (M1-M4) y P1, juntos en el turno', () => {
  const CENTRO = { id: 5, nombre: 'Demo Centro', zona: 'Europe/Madrid' };
  const PLAYA = { id: 6, nombre: 'Demo Playa', zona: 'Europe/Madrid' };
  /** El equipo de la demo: Lucia y Marco en Demo Centro, Paula e Ivan en Demo Playa. */
  const EQUIPO: Record<number, { sedeId: number; nombre: string }> = {
    25: { sedeId: 5, nombre: 'Lucia Fernandez' },
    26: { sedeId: 5, nombre: 'Marco Ruiz' },
    27: { sedeId: 6, nombre: 'Paula Gomez' },
    28: { sedeId: 6, nombre: 'Ivan Torres' },
  };
  const DUENO: SesionNegocio = {
    usuario: {
      userId: 111,
      email: 'dueno@bookmydemo.es',
      role: Role.COMPANY_ADMIN,
      empresaId: 3,
      sedeId: null,
    },
    userId: 111,
    rol: 'COMPANY_ADMIN',
    idioma: 'es',
    nombre: 'Marta',
    alcance: {
      empresaId: 3,
      empresa: 'Bookmy Free Demo',
      countryId: 1,
      sedes: [CENTRO, PLAYA],
      sedeFija: null,
    },
  };
  /** El admin de Demo Centro (usuario 114), con la cuenta en español. */
  const ADMIN_CENTRO: SesionNegocio = {
    ...DUENO,
    usuario: {
      ...DUENO.usuario,
      userId: 114,
      email: 'admin.centro@bookmydemo.es',
      role: Role.BRANCH_ADMIN,
      sedeId: 5,
    },
    userId: 114,
    rol: 'BRANCH_ADMIN',
    alcance: { ...DUENO.alcance, sedes: [CENTRO], sedeFija: 5 },
  };

  const ANA_MOLINA = { id: 36, nombre: 'Ana Molina', contacto: '…036' };
  const DAVID = { id: 43, nombre: 'David Ortiz', contacto: '…043' };
  const CLARA = { id: 44, nombre: 'Clara Nunez', contacto: '…044' };
  const CARLOS = {
    id: 37,
    nombre: 'Carlos Vidal',
    contacto: '…001 · c***@bookmydemo.es',
  };

  /** El corte de pelo (servicio 191), en las dos sedes y con los cuatro. */
  const CORTE = {
    id: 191,
    nombre: 'Corte de pelo',
    tarifa: { importe: 18, duracion: 30, moneda: 'EUR' },
    tarifas: [{ importe: 18, duracion: 30, moneda: 'EUR' }],
  };
  const relaciones = Object.entries(EQUIPO).map(([id, p]) => ({
    sedeId: p.sedeId,
    serviceId: 191,
    profesional: { id: Number(id), nombre: p.nombre },
    service: {
      translations: [
        { language: 'es', name: 'Corte de pelo' },
        { language: 'en', name: 'Haircut' },
      ],
      prices: [{ amount: 18, duration: 30, currency: 'EUR' }],
    },
    sede: {
      nombre: p.sedeId === 5 ? 'Demo Centro' : 'Demo Playa',
      empresa: { country: { moneda: 'EUR' } },
    },
  }));

  /** Las sedes de un where de Prisma, donde vengan («sedeId: { in }» o «sedeId»). */
  const sedesDelWhere = (where: unknown): number[] | null => {
    const ids = new Set<number>();
    JSON.stringify(where ?? {}, (k, v: unknown) => {
      if (k === 'sedeId') {
        const lista = (v as { in?: unknown } | null)?.in;
        if (Array.isArray(lista)) lista.forEach((x) => ids.add(Number(x)));
        else if (typeof v === 'number') ids.add(v);
      }
      return v;
    });
    return ids.size ? [...ids] : null;
  };

  /** Lo que lee el ejecutor de la demo: su cartera por nombre, sus sedes, su equipo y su catálogo. */
  function datosDemo() {
    const datos = datosBase();
    const cartera = [ANA_MOLINA, DAVID, CLARA, CARLOS];
    Object.assign(datos, { $queryRaw: jest.fn().mockResolvedValue([]) });
    datos.sede.findMany.mockResolvedValue([
      { id: 5, nombre: 'Demo Centro' },
      { id: 6, nombre: 'Demo Playa' },
    ]);
    datos.users.findMany.mockImplementation(({ where }: { where: unknown }) => {
      const buscado = JSON.stringify(where);
      return Promise.resolve(
        cartera
          .filter((c) => buscado.includes(`"contains":"${c.nombre}"`))
          .map((c) => ({
            id: c.id,
            email: `cliente${c.id}@bookmydemo.es`,
            UserData: { name: c.nombre, phone: `+34 600 000 ${c.id}` },
            _count: { Appointment: 3 },
          })),
      );
    });
    datos.profesional.findFirst.mockImplementation(
      ({ where }: { where: { id?: number } }) => {
        const p = where.id != null ? EQUIPO[where.id] : undefined;
        return Promise.resolve(p ? { id: where.id, nombre: p.nombre } : null);
      },
    );
    datos.profesional.findMany.mockResolvedValue(
      Object.entries(EQUIPO).map(([id, p]) => ({
        id: Number(id),
        nombre: p.nombre,
        sedeId: p.sedeId,
      })),
    );
    datos.serviceSedeProfesional.findMany.mockImplementation(
      ({ where }: { where: unknown }) => {
        const ids = sedesDelWhere(where);
        return Promise.resolve(
          relaciones.filter((r) => !ids || ids.includes(r.sedeId)),
        );
      },
    );
    return datos;
  }

  /* Las citas de verdad de la demo (bookmy_dev, empresa 3, leídas el
     25/12): [id, sede, servicio, profesional, estado, inicio en UTC]. Lo de
     siempre (undécima ronda) cuenta las hechas y las pendientes o
     confirmadas, no las anuladas ni en las que no vino. */
  /** [id, sede, servicio, profesional, estado, inicio, la cita que alarga (extensionDeId)] */
  type CitaDeVerdad = [number, number, number, number, string, string, number?];
  /** Ana Molina (36): sus cortes, 5 en Demo Playa; en Demo Centro, solo anulados o sin venir. */
  const CITAS_DE_ANA: CitaDeVerdad[] = [
    [973, 5, 191, 25, 'CANCELLED', '2027-01-13T15:00:00Z'],
    [961, 5, 191, 25, 'CANCELLED', '2027-01-11T09:00:00Z'],
    [914, 5, 191, 25, 'CANCELLED', '2026-12-23T09:45:00Z'],
    [505, 5, 193, 26, 'NO_SHOW', '2026-09-19T08:00:00Z'],
    [491, 5, 195, 25, 'COMPLETED', '2026-09-11T15:00:00Z'],
    [545, 6, 191, 28, 'COMPLETED', '2026-09-10T17:00:00Z'],
    [477, 6, 191, 27, 'COMPLETED', '2026-09-01T16:00:00Z'],
    [475, 6, 195, 28, 'COMPLETED', '2026-08-29T08:00:00Z'],
    [460, 5, 196, 25, 'COMPLETED', '2026-08-18T15:00:00Z'],
    [458, 6, 192, 28, 'COMPLETED', '2026-08-17T15:00:00Z'],
    [459, 5, 191, 26, 'NO_SHOW', '2026-08-17T10:00:00Z'],
    [456, 5, 191, 26, 'NO_SHOW', '2026-08-14T07:00:00Z'],
    [452, 6, 191, 27, 'COMPLETED', '2026-08-12T09:00:00Z'],
    [430, 5, 192, 26, 'COMPLETED', '2026-07-29T09:00:00Z'],
    [424, 6, 191, 27, 'CANCELLED', '2026-07-25T08:00:00Z'],
    [417, 6, 191, 28, 'COMPLETED', '2026-07-18T10:00:00Z'],
    [418, 5, 195, 26, 'COMPLETED', '2026-07-18T09:00:00Z'],
    [404, 6, 194, 27, 'CANCELLED', '2026-07-08T10:00:00Z'],
    [399, 5, 192, 26, 'COMPLETED', '2026-07-06T09:00:00Z'],
    [389, 6, 191, 28, 'COMPLETED', '2026-06-30T16:00:00Z'],
    [390, 5, 194, 25, 'COMPLETED', '2026-06-30T10:00:00Z'],
  ];
  /** David Ortiz (43): su manicura (4), 3 en Demo Centro con Marco; con todo, más en Demo Playa. */
  const CITAS_DE_DAVID: CitaDeVerdad[] = [
    [964, 5, 194, 26, 'CANCELLED', '2027-01-14T15:00:00Z'],
    [920, 5, 191, 25, 'CANCELLED', '2026-12-23T15:00:00Z'],
    [520, 6, 196, 28, 'CONFIRMED', '2026-09-30T10:00:00Z'],
    [493, 6, 191, 27, 'COMPLETED', '2026-09-12T09:00:00Z'],
    [480, 5, 193, 26, 'COMPLETED', '2026-09-03T15:00:00Z'],
    [538, 5, 191, 25, 'COMPLETED', '2026-09-01T17:00:00Z'],
    [461, 6, 195, 28, 'COMPLETED', '2026-08-19T07:00:00Z'],
    [457, 6, 196, 27, 'CANCELLED', '2026-08-15T09:00:00Z'],
    [455, 5, 193, 26, 'COMPLETED', '2026-08-13T16:00:00Z'],
    [437, 5, 191, 25, 'CANCELLED', '2026-08-01T09:00:00Z'],
    [432, 6, 193, 27, 'COMPLETED', '2026-07-30T10:00:00Z'],
    [431, 6, 194, 28, 'COMPLETED', '2026-07-29T14:00:00Z'],
    [427, 6, 191, 28, 'COMPLETED', '2026-07-27T15:00:00Z'],
    [420, 5, 193, 26, 'COMPLETED', '2026-07-21T07:00:00Z'],
  ];
  /** Clara Nunez (44): un corte hecho en Demo Playa; los de Demo Centro, anulados. */
  const CITAS_DE_CLARA: CitaDeVerdad[] = [
    [931, 5, 191, 25, 'CANCELLED', '2026-12-29T11:00:00Z'],
    [937, 5, 191, 25, 'CANCELLED', '2026-12-29T10:30:00Z'],
    [910, 5, 191, 26, 'CANCELLED', '2026-12-28T14:15:00Z'],
    [537, 6, 191, 28, 'COMPLETED', '2026-08-31T17:00:00Z'],
  ];
  /** Elena Soto (42): sus cortes, 4 en Demo Centro; con todo, también más en Demo Centro (14 a 5). */
  const CITAS_DE_ELENA: CitaDeVerdad[] = [
    [960, 5, 191, 25, 'CANCELLED', '2027-01-15T10:00:00Z'],
    [965, 6, 195, 27, 'CANCELLED', '2027-01-13T11:00:00Z'],
    [921, 6, 193, 27, 'CANCELLED', '2026-12-30T16:00:00Z'],
    [927, 6, 191, 27, 'CANCELLED', '2026-12-30T11:30:00Z'],
    [929, 5, 191, 25, 'CANCELLED', '2026-12-30T10:00:00Z'],
    [918, 5, 191, 25, 'CANCELLED', '2026-12-30T09:30:00Z'],
    [938, 5, 191, 25, 'CANCELLED', '2026-12-28T11:00:00Z'],
    [911, 6, 193, 28, 'PENDING', '2026-12-24T08:00:00Z'],
    [530, 5, 196, 25, 'CONFIRMED', '2026-10-07T09:00:00Z'],
    [524, 5, 194, 26, 'CONFIRMED', '2026-10-02T10:00:00Z'],
    [519, 5, 195, 25, 'CONFIRMED', '2026-09-29T11:00:00Z'],
    [510, 6, 195, 27, 'COMPLETED', '2026-09-23T08:00:00Z'],
    [509, 5, 193, 25, 'COMPLETED', '2026-09-22T10:00:00Z'],
    [495, 6, 195, 27, 'CANCELLED', '2026-09-14T10:00:00Z'],
    [496, 5, 191, 25, 'COMPLETED', '2026-09-14T09:00:00Z'],
    [492, 6, 193, 27, 'COMPLETED', '2026-09-11T10:00:00Z'],
    [483, 5, 191, 25, 'CANCELLED', '2026-09-05T10:00:00Z'],
    [482, 5, 194, 26, 'COMPLETED', '2026-09-05T08:00:00Z'],
    [539, 5, 191, 26, 'COMPLETED', '2026-09-02T17:00:00Z'],
    [474, 5, 191, 25, 'COMPLETED', '2026-08-29T09:00:00Z'],
    [470, 5, 195, 25, 'COMPLETED', '2026-08-26T10:00:00Z'],
    [464, 5, 196, 25, 'COMPLETED', '2026-08-22T10:00:00Z'],
    [463, 5, 191, 26, 'COMPLETED', '2026-08-21T11:00:00Z'],
    [451, 5, 195, 25, 'COMPLETED', '2026-08-11T10:00:00Z'],
    [442, 6, 193, 28, 'COMPLETED', '2026-08-06T14:00:00Z'],
    [434, 6, 193, 28, 'COMPLETED', '2026-07-30T08:00:00Z'],
    [422, 5, 196, 25, 'COMPLETED', '2026-07-23T09:00:00Z'],
    [406, 5, 195, 25, 'COMPLETED', '2026-07-09T10:00:00Z'],
    [395, 5, 192, 25, 'NO_SHOW', '2026-07-03T15:00:00Z'],
    [394, 6, 195, 27, 'NO_SHOW', '2026-07-02T15:00:00Z'],
  ];
  /**
   * Lo de siempre inventado para las pruebas de otra cosa (undécima
   * ronda): dos cortes en Demo Centro con Lucia, para que sigan buscando
   * donde buscaban. No son citas de la demo (ids 9xxx).
   */
  const cortesEnCentro = (): CitaDeVerdad[] => [
    [9001, 5, 191, 25, 'COMPLETED', '2026-11-17T10:00:00Z'],
    [9002, 5, 191, 25, 'COMPLETED', '2026-10-20T10:00:00Z'],
  ];
  const NOMBRES_DE_SERVICIOS: Record<number, string> = {
    191: 'Corte de pelo',
    192: 'Color y mechas',
    193: 'Manicura semipermanente',
    194: 'Pedicura spa',
    195: 'Tratamiento facial',
    196: 'Masaje relajante',
  };

  /** Las citas ya puestas a cada `datos` (conHistoria las junta). */
  const historias = new WeakMap<object, Record<number, CitaDeVerdad[]>>();

  /**
   * Las citas de esos clientes en appointment.findMany cuando se pregunta
   * por varios (userId: { in }), como lo habitual: con su filtro de
   * estados, de fechas y de sedes. Lo demás, como estaba. Otra llamada
   * con los mismos `datos` añade sus clientes a los de antes.
   */
  function conHistoria(
    datos: ReturnType<typeof datosBase>,
    nuevas: Record<number, CitaDeVerdad[]>,
  ) {
    const previas = historias.get(datos);
    historias.set(datos, { ...previas, ...nuevas });
    if (previas) return datos;
    const antes = datos.appointment.findMany.getMockImplementation() as
      | ((q: unknown) => Promise<unknown[]>)
      | undefined;
    datos.appointment.findMany.mockImplementation(
      (q: { where?: Record<string, unknown> }) => {
        const w = q?.where ?? {};
        const ids = (w.userId as { in?: unknown } | undefined)?.in;
        if (!Array.isArray(ids)) return antes?.(q) ?? Promise.resolve([]);
        const fuera =
          ((w.estado as { notIn?: unknown } | undefined)?.notIn as
            | string[]
            | undefined) ?? [];
        const desde = (w.horaInicio as { gte?: Date } | undefined)?.gte;
        const sedes = sedesDelWhere(w);
        /* sin las extensiones (las filas que alargan otra cita), si se pide */
        const sinExtensiones = 'extensionDeId' in w && w.extensionDeId === null;
        return Promise.resolve(
          (ids as number[]).flatMap((u) =>
            (historias.get(datos)?.[u] ?? [])
              .filter(
                ([, sede, , , estado, inicio, alarga]) =>
                  !fuera.includes(estado) &&
                  (!desde || new Date(inicio) >= desde) &&
                  (!sedes || sedes.includes(sede)) &&
                  !(sinExtensiones && alarga != null),
              )
              .map(
                ([id, sedeId, serviceId, profesionalId, estado, inicio]) => ({
                  id,
                  userId: u,
                  sedeId,
                  serviceId,
                  profesionalId,
                  estado,
                  horaInicio: new Date(inicio),
                  profesional: { nombre: EQUIPO[profesionalId].nombre },
                  service: {
                    translations: [
                      { language: 'es', name: NOMBRES_DE_SERVICIOS[serviceId] },
                    ],
                  },
                }),
              ),
          ),
        );
      },
    );
    return datos;
  }

  /** Madrid es UTC+1 en diciembre y enero. */
  const enMadrid = (dia: string, min: number) =>
    new Date(
      Date.UTC(
        Number(dia.slice(0, 4)),
        Number(dia.slice(5, 7)) - 1,
        Number(dia.slice(8, 10)),
        0,
        min - 60,
      ),
    );

  /**
   * La agenda de mentira de la demo: libres ese día a esos minutos con esos
   * profesionales (cada uno en su sede). Con profesional o minuto pedidos
   * (la revalidación al preparar), solo esos.
   */
  function agendaDemo(dia: string, libres: Array<[number, number]>) {
    return agendaDemoDias({ [dia]: libres }, dia);
  }

  /** Lo mismo con libres en varios días (sin fecha, el primero). */
  function agendaDemoDias(
    libresPorDia: Record<string, Array<[number, number]>>,
    primero = Object.keys(libresPorDia)[0],
  ) {
    return {
      buscarHuecos: jest.fn(
        (a: {
          sedeId: number;
          fecha?: string | null;
          profesionalId?: number | null;
          soloInicioMin?: number;
        }) => {
          const elDia = a.fecha ?? primero;
          const huecos = (libresPorDia[elDia] ?? [])
            .filter(([, pro]) => EQUIPO[pro].sedeId === a.sedeId)
            .filter(
              ([, pro]) => a.profesionalId == null || pro === a.profesionalId,
            )
            .filter(
              ([min]) => a.soloInicioMin == null || min === a.soloInicioMin,
            )
            .map(([min, pro]) => ({
              dia: elDia,
              inicioMin: min,
              profesionalId: pro,
              profesional: EQUIPO[pro].nombre,
              tramos: [
                {
                  servicioId: 191,
                  duracion: 30,
                  inicio: enMadrid(elDia, min),
                  fin: enMadrid(elDia, min + 30),
                },
              ],
            }));
          return Promise.resolve({
            ok: true as const,
            sede: {
              id: a.sedeId,
              nombre: a.sedeId === 5 ? 'Demo Centro' : 'Demo Playa',
              direccion: null,
            },
            zona: 'Europe/Madrid',
            servicio: CORTE,
            extra: null,
            diaPedido: elDia,
            dia: elDia,
            huecos,
            libresEseDia: huecos.length,
            otrosDias: [],
          });
        },
      ),
    };
  }

  /** La ref del hueco que se guardó a esa hora con ese profesional (en el contexto que vio el modelo). */
  const refDelHueco = (
    vistos: Array<Record<string, unknown>>,
    hora: string,
    profesional: string,
  ): string | undefined => {
    for (const v of [...vistos].reverse()) {
      const huecos = (v.huecos ?? []) as Array<Record<string, unknown>>;
      const h = huecos.find(
        (x) => x.hora === hora && x.profesional === profesional,
      );
      if (h) return String(h.ref);
    }
    return undefined;
  };

  it('M1 · S4 (3427-3437): reserva para Ana Molina y huecos para David Ortiz en el mismo mensaje: la de Ana sigue y a David no se le reserva nada', async () => {
    const S4 =
      'Resérvale a Ana Molina un corte el lunes 28 a las 16:00 en Demo Centro y busca huecos para David Ortiz ese día';
    const m = montar({
      datos: datosDemo(),
      agenda: agendaDemo('2026-12-28', [
        [960, 25],
        [990, 25],
        [1020, 26],
      ]),
    });
    /* Lo que hizo el modelo en la 3429: los busca a los dos, prepara la de
       Ana, busca para David con la hora de Ana y le prepara esa hora. */
    let refAna: string | undefined;
    let refDavid: string | undefined;
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2026-12-28',
          hora_preferida: '16:00',
        }),
      )
      .mockImplementationOnce(() => {
        refAna = refDelHueco(loQueVioElModelo(m), '16:00', 'Lucia Fernandez');
        return Promise.resolve(
          pide('preparar_reserva', { hueco_ref: refAna, cliente_ref: 'k1' }),
        );
      })
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2026-12-28',
          hora_preferida: '16:00',
        }),
      )
      .mockImplementationOnce(() => {
        refDavid = refDelHueco(loQueVioElModelo(m), '16:00', 'Lucia Fernandez');
        return Promise.resolve(
          pide('preparar_reserva', { hueco_ref: refDavid, cliente_ref: 'k2' }),
        );
      })
      .mockResolvedValue(
        texto('He preparado la reserva de David a las 16:00.'),
      );

    const r = await escribe(m, S4, memoriaNegocioVacia(), undefined, {
      sesion: DUENO,
    });

    expect(refAna).toBeDefined();
    expect(refDavid).toBeDefined();
    expect(refDavid).not.toBe(refAna);
    /* la búsqueda de David no empujó a reservarle la hora de Ana */
    const vistos = loQueVioElModelo(m);
    const deDavid = vistos[vistos.length - 2];
    expect(deDavid.hora_pedida_libre).toBeUndefined();
    expect(String(deDavid.nota)).not.toContain('prepara ya');
    expect(String(deDavid.nota)).toContain(
      'Para «David Ortiz» (k2) solo te pidió huecos',
    );
    expect(auditoria(m).map((u) => u.resumen)).toContain(
      'preparar_reserva: para el cliente 43 solo pidió huecos',
    );
    /* la de Ana sigue, sin descartes, y nada se hizo */
    const final = memoriaFinal(m);
    expect(final.propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
    );
    expect(final.propuesta?.reserva).toEqual(
      expect.objectContaining({ dia: '2026-12-28', hora: '16:00' }),
    );
    expect(final.descartadas ?? []).toEqual([]);
    expect(m.acciones.reservar).not.toHaveBeenCalled();
    /* la tarjeta de Ana y los huecos de David, y el texto fijo de los dos */
    const tipos = r.mensaje.tarjetas.map((t) => t.tipo);
    expect(tipos).toContain('resumen');
    expect(tipos).toContain('huecos');
    expect(r.mensaje.texto).toMatch(
      /^He preparado la reserva de Corte de pelo para Ana Molina, el lunes 28 a las 16:00 con Lucia Fernandez en Demo Centro\./,
    );
    expect(r.mensaje.texto).not.toContain('descartada');
    expect(r.mensaje.texto).not.toMatch(
      /para David Ortiz, el lunes 28 a las 16:00/,
    );
    expect(r.mensaje.texto).toContain('pulsa Confirmar en su tarjeta');
  });

  /* Revisión de la octava ronda (R6A-5): el S4 con David otro día. Como
     en la 3429, el modelo busca a David con la hora de Ana, y aquí hace
     lo que le diga la nota de esa búsqueda. */
  it('revisión R6A-5 · S4 con los huecos de David el martes 29: esa búsqueda no empuja a rehacer en su día la reserva de Ana del lunes 28', async () => {
    const S4_OTRO_DIA =
      'Resérvale a Ana Molina un corte el lunes 28 a las 16:00 en Demo Centro y busca huecos para David Ortiz el martes 29';
    const m = montar({
      datos: datosDemo(),
      agenda: agendaDemoDias({
        '2026-12-28': [
          [960, 25],
          [990, 25],
        ],
        '2026-12-29': [
          [960, 25],
          [1020, 26],
        ],
      }),
    });
    let refAna: string | undefined;
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2026-12-28',
          hora_preferida: '16:00',
        }),
      )
      .mockImplementationOnce(() => {
        refAna = refDelHueco(loQueVioElModelo(m), '16:00', 'Lucia Fernandez');
        return Promise.resolve(
          pide('preparar_reserva', { hueco_ref: refAna, cliente_ref: 'k1' }),
        );
      })
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2026-12-29',
          hora_preferida: '16:00',
        }),
      )
      /* lo que pida la nota de la búsqueda del martes */
      .mockImplementationOnce(() => {
        const vistos = loQueVioElModelo(m);
        const delMartes = vistos[vistos.length - 1];
        return Promise.resolve(
          String(delMartes.nota).includes('prepara ya su reserva')
            ? pide('preparar_reserva', {
                hueco_ref: refDelHueco(vistos, '16:00', 'Lucia Fernandez'),
                cliente_ref: 'k1',
              })
            : texto('Te dejo los huecos de David del martes 29.'),
        );
      })
      .mockResolvedValue(texto('Hecho lo que pediste.'));

    const r = await escribe(m, S4_OTRO_DIA, memoriaNegocioVacia(), undefined, {
      sesion: DUENO,
    });

    expect(refAna).toBeDefined();
    const vistos = loQueVioElModelo(m);
    const delMartes = vistos.find((v) => v.dia === '2026-12-29');
    expect(delMartes).toBeDefined();
    expect(delMartes?.hora_pedida_libre).toBeUndefined();
    expect(String(delMartes?.nota)).not.toContain('prepara ya');
    expect(String(delMartes?.nota)).toContain(
      'Para «David Ortiz» (k2) solo te pidió huecos',
    );
    /* la de Ana sigue el lunes 28 a las 16:00, sin descartes */
    const final = memoriaFinal(m);
    expect(final.propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
    );
    expect(final.propuesta?.reserva).toEqual(
      expect.objectContaining({ dia: '2026-12-28', hora: '16:00' }),
    );
    expect(final.descartadas ?? []).toEqual([]);
    expect(r.mensaje.texto).not.toContain('descartada');
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  /* Revisión de la octava ronda (R6A-6): la reserva de Ana del lunes 28 a
     las 16:00 con Lucia está pendiente (p4) y el dueño pide la misma hora
     con Marco. Con otro profesional ya no es la misma reserva: la búsqueda
     empuja a prepararla, como antes de M1, y el modelo hace lo que le diga
     su nota. */
  it('revisión R6A-6 · con la reserva de Ana de las 16:00 con Lucia pendiente, «Mejor con Marco, a la misma hora» empuja a preparar la de Marco', async () => {
    const deLucia: HuecoNegocio = {
      ref: 'h3',
      sedeId: 5,
      sede: 'Demo Centro',
      dia: '2026-12-28',
      hora: '16:00',
      profesionalId: 25,
      profesional: 'Lucia Fernandez',
      citaId: null,
      clienteId: 36,
      turno: 2,
      tramo: {
        servicioId: 191,
        servicio: 'Corte de pelo',
        profesionalId: 25,
        profesional: 'Lucia Fernandez',
        inicio: enMadrid('2026-12-28', 960).toISOString(),
        fin: enMadrid('2026-12-28', 990).toISOString(),
        duracion: 30,
        importe: 18,
        moneda: 'EUR',
      },
    };
    const p4 = reserva('p4', ANA_MOLINA, deLucia, {
      reserva: {
        sedeId: 5,
        sede: 'Demo Centro',
        direccion: null,
        dia: '2026-12-28',
        hora: '16:00',
        tramo: deLucia.tramo,
        notas: null,
      },
    });
    const ctx: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 4,
      clientes: [{ ...cliente('k1', ANA_MOLINA), turno: 2 }],
      clienteFoco: 36,
      huecos: [deLucia],
      propuesta: p4,
    };
    const m = montar({
      datos: datosDemo(),
      agenda: agendaDemo('2026-12-28', [
        [960, 25],
        [960, 26],
        [990, 25],
      ]),
      historial: [
        {
          rol: 'assistant',
          texto:
            'He preparado la reserva de Corte de pelo para Ana Molina, el lunes 28 a las 16:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
          tarjetas: [],
        },
        {
          rol: 'user',
          texto:
            'Resérvale a Ana Molina un corte el lunes 28 a las 16:00 en Demo Centro',
          tarjetas: null,
        },
      ],
    });
    m.openai.chat
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2026-12-28',
          hora_preferida: '16:00',
          profesional_id: 26,
        }),
      )
      /* lo que pida la nota de esa búsqueda */
      .mockImplementationOnce(() => {
        const vistos = loQueVioElModelo(m);
        return Promise.resolve(
          String(vistos[vistos.length - 1].nota).includes(
            'prepara ya la reserva',
          )
            ? pide('preparar_reserva', {
                hueco_ref: refDelHueco(vistos, '16:00', 'Marco Ruiz'),
                cliente_ref: 'k1',
              })
            : texto(
                'A las 16:00 también está libre Marco Ruiz. ¿Cuál prefieres?',
              ),
        );
      })
      .mockResolvedValue(texto('He preparado la reserva de Ana con Marco.'));

    const r = await escribe(
      m,
      'Mejor con Marco, a la misma hora',
      ctx,
      undefined,
      { sesion: DUENO },
    );

    const busqueda = loQueVioElModelo(m)[0];
    expect(busqueda.para_cliente).toBe('k1');
    expect(busqueda.hora_pedida_libre).toEqual(
      expect.objectContaining({ hora: '16:00', profesional: 'Marco Ruiz' }),
    );
    expect(String(busqueda.nota)).toContain(
      'prepara ya la reserva con preparar_reserva, ese hueco y k1',
    );
    expect(String(busqueda.nota)).not.toContain('Menciona una o dos horas');
    /* queda la de Marco a la misma hora, y nada se hizo */
    const final = memoriaFinal(m);
    expect(final.propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
    );
    expect(final.propuesta?.reserva).toEqual(
      expect.objectContaining({ dia: '2026-12-28', hora: '16:00' }),
    );
    expect(final.propuesta?.reserva?.tramo.profesionalId).toBe(26);
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toContain('resumen');
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  /* Revisión de la octava ronda (R6A-7): la cita c1 de Ana del martes 29
     a las 10:00 y, hoy martes 22, «Retrásala al lunes» («Push it back to
     Monday»). Retrasarla es llevarla después: es el lunes 4 de enero, sin
     preguntar, igual que «adelántala al lunes» es el 28. */
  it.each([
    { idioma: 'es', dijo: 'Retrásala al lunes' },
    { idioma: 'en', dijo: 'Push it back to Monday' },
  ] as const)(
    'revisión R6A-7 ($idioma) · «$dijo» con la cita de Ana del martes 29: busca el lunes 4 de enero sin preguntar',
    async ({ idioma, dijo }) => {
      const datos = datosDemo();
      datos.appointment.findFirst.mockResolvedValue({
        id: 501,
        sedeId: 5,
        serviceId: 191,
        profesionalId: 25,
        duracion: 30,
        estado: AppointmentStatus.CONFIRMED,
        horaInicio: new Date('2026-12-29T09:00:00.000Z'),
        userId: 36,
        profesional: { nombre: 'Lucia Fernandez' },
        service: {
          translations: [
            { language: 'es', name: 'Corte de pelo' },
            { language: 'en', name: 'Haircut' },
          ],
        },
        sede: { nombre: 'Demo Centro' },
        user: {
          email: 'cliente36@bookmydemo.es',
          UserData: { name: 'Ana Molina', phone: '+34 600 000 36' },
        },
      });
      const m = montar({
        datos,
        agenda: agendaDemo('2027-01-04', [
          [600, 25],
          [660, 26],
        ]),
      });
      const ctx: MemoriaNegocio = {
        ...memoriaNegocioVacia(),
        contador: 2,
        clientes: [{ ...cliente('k1', ANA_MOLINA), turno: 2 }],
        clienteFoco: 36,
        citas: [
          {
            ...cita(
              'c1',
              501,
              ANA_MOLINA,
              '2026-12-29T09:00:00.000Z',
              'Corte de pelo de Ana Molina en Demo Centro, martes 29 a las 10:00 con Lucia Fernandez (Confirmada)',
            ),
            sedeId: 5,
            servicioId: 191,
          },
        ],
      };
      m.openai.chat
        .mockResolvedValueOnce(
          pide('buscar_huecos', { cita_ref: 'c1', fecha: '2027-01-04' }),
        )
        .mockResolvedValue(
          texto(
            idioma === 'en'
              ? 'On Monday 4 January Lucia Fernandez is free at 10:00.'
              : 'El lunes 4 de enero Lucia Fernandez tiene libre a las 10:00.',
          ),
        );

      const r = await escribe(m, dijo, ctx, undefined, {
        sesion: idioma === 'en' ? { ...DUENO, idioma: 'en' } : DUENO,
      });

      const vio = loQueVioElModelo(m)[0];
      expect(vio.error).toBeUndefined();
      expect(vio.dia).toBe('2027-01-04');
      expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
        expect.objectContaining({ fecha: '2027-01-04', ignorarCitaId: 501 }),
      );
      expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['huecos']);
      expect(memoriaFinal(m).propuesta).toBeNull();
      expect(m.acciones.mover).not.toHaveBeenCalled();
    },
  );

  /* Revisión de la octava ronda (R6A-1): huecos y la reserva en el mismo
     trozo con «y se lo reservas», «y le haces la reserva» o «, se lo
     apuntas». Antes de M1 se preparaba; con M1 salía «solo te pidió
     huecos» y no quedaba nada preparado. */
  it.each([
    'Mira si hay hueco para David Ortiz el lunes 28 a las 16:00 y se lo reservas',
    'Busca hueco para David Ortiz el lunes 28 a las 16:00 y le haces la reserva',
    'Si David Ortiz tiene hueco el lunes 28 a las 16:00, se lo apuntas',
  ])(
    'revisión R6A-1 · «%s»: la búsqueda empuja a preparar su reserva y se prepara la de David',
    async (dijo) => {
      const m = montar({
        /* sin sede en el mensaje, la de siempre (undécima ronda): aquí,
           sus cortes en Demo Centro, donde busca */
        datos: conHistoria(datosDemo(), { 43: cortesEnCentro() }),
        agenda: agendaDemo('2026-12-28', [
          [960, 25],
          [990, 25],
        ]),
      });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2026-12-28',
            hora_preferida: '16:00',
          }),
        )
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '16:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValue(
          texto('He preparado la reserva de David a las 16:00.'),
        );

      const r = await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });

      const busqueda = loQueVioElModelo(m).find((v) => v.dia === '2026-12-28');
      expect(busqueda?.para_cliente).toBe('k1');
      expect(busqueda?.hora_pedida_libre).toBeDefined();
      expect(String(busqueda?.nota)).toContain(
        'prepara ya la reserva con preparar_reserva, ese hueco y k1',
      );
      expect(auditoria(m).map((u) => u.resumen)).not.toContain(
        'preparar_reserva: para el cliente 43 solo pidió huecos',
      );
      const final = memoriaFinal(m);
      expect(final.propuesta).toEqual(
        expect.objectContaining({ tipo: 'RESERVA', clienteId: 43 }),
      );
      expect(final.propuesta?.reserva).toEqual(
        expect.objectContaining({ dia: '2026-12-28', hora: '16:00' }),
      );
      expect(r.mensaje.tarjetas.map((t) => t.tipo)).toContain('resumen');
      expect(m.acciones.reservar).not.toHaveBeenCalled();
    },
  );

  it('M2 · L13 (3475-3491): «ha llamado clara nunez… para su hija» y luego «se llama Lola… dala de alta… y le pones el corte a las 17»: el alta de Lola no la pisa una reserva para Clara', async () => {
    const datos = datosDemo();
    const agenda = agendaDemo('2027-01-13', [
      [840, 27],
      [930, 28],
      [1020, 27],
      [1110, 28],
    ]);
    /* 3475: los huecos que pide para la hija no son de Clara. */
    const m1 = montar({ datos, agenda });
    m1.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Clara Nunez' }))
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 6,
          servicio_id: 191,
          fecha: '2027-01-13',
          franja: 'tarde',
        }),
      )
      .mockResolvedValue(
        texto(
          'El miércoles 13 de enero por la tarde hay huecos en Demo Playa. ¿Cómo se llama su hija y a qué hora le va bien?',
        ),
      );
    const DIJO_ANTES =
      'ha llamado clara nunez, que si hay hueco para su hija el miercoles 13 por la tarde para un corte';
    const r1 = await escribe(m1, DIJO_ANTES, memoriaNegocioVacia(), undefined, {
      sesion: DUENO,
    });
    const tras1 = memoriaFinal(m1);
    expect(tras1.clienteFoco).toBe(44);
    expect(tras1.huecos.length).toBeGreaterThan(0);
    expect(tras1.huecos.every((h) => h.clienteId == null)).toBe(true);

    /* 3479: el alta de Lola y el corte a las 17; el modelo, como en la
       3485, prepara el alta y después la reserva para Clara. */
    const m2 = montar({
      datos,
      agenda,
      /* del más nuevo al más viejo */
      historial: [
        {
          rol: 'assistant',
          texto: r1.mensaje.texto ?? '',
          tarjetas: r1.mensaje.tarjetas,
        },
        { rol: 'user', texto: DIJO_ANTES, tarjetas: null },
      ],
    });
    let refDeLas17: string | undefined;
    m2.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Lola Nunez' }))
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: '622 413 908' }))
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 6,
          servicio_id: 191,
          fecha: '2027-01-13',
          hora_preferida: '17:00',
        }),
      )
      .mockResolvedValueOnce(
        pide('preparar_alta_cliente', {
          nombre: 'Lola Nunez',
          telefono: '622 413 908',
          email: 'lola.nunez.libre@example.com',
        }),
      )
      .mockImplementationOnce(() => {
        refDeLas17 = refDelHueco(loQueVioElModelo(m2), '17:00', 'Paula Gomez');
        return Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: refDeLas17,
            cliente_ref: 'k1',
          }),
        );
      })
      .mockResolvedValue(
        texto('He preparado la reserva de Corte de pelo para Clara Nunez.'),
      );

    const r2 = await escribe(
      m2,
      'se llama Lola, no tiene cuenta. dala de alta: Lola Nunez, tel 622 413 908, lola.nunez.libre@example.com y le pones el corte a las 17',
      tras1 as unknown as Prisma.JsonValue,
      undefined,
      { sesion: DUENO, turnos: 3 },
    );

    expect(refDeLas17).toBeDefined();
    const final = memoriaFinal(m2);
    expect(final.propuesta?.tipo).toBe('ALTA_CLIENTE');
    expect(final.propuesta?.alta?.nombre).toBe('Lola Nunez');
    expect(auditoria(m2).map((u) => u.resumen)).toContain(
      `preparar_reserva: alta ${final.propuesta?.ref} pendiente, la reserva va después`,
    );
    expect(final.descartadas ?? []).toEqual([]);
    expect(final.huecos.every((h) => h.clienteId == null)).toBe(true);
    expect(r2.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['alta_cliente']);
    expect(r2.mensaje.texto).toMatch(/^He preparado el alta de Lola Nunez/);
    expect(r2.mensaje.texto).toContain(
      'Cuando confirmes el alta, sigo con lo demás que me pediste.',
    );
    expect(r2.mensaje.texto).not.toContain('Clara');
    expect(m2.acciones.darDeAlta).not.toHaveBeenCalled();
    expect(m2.acciones.reservar).not.toHaveBeenCalled();
  });

  /* Revisión de la octava ronda (R6B-3, mensajes 3494-3500): el alta de
     Lola con «… y le pones el corte el miercoles 13 a las 17». El texto
     del alta promete «Cuando confirmes el alta, sigo con lo demás que me
     pediste.»; al pulsar Confirmar, el turno sigue con eso. */
  const ALTA_Y_CORTE =
    'ha llamado una clienta nueva. dala de alta: Lola Nunez, tel 622 413 908, lola.nunez.libre@example.com y le pones el corte el miercoles 13 a las 17';

  /** El primer turno: el alta de Lola, pendiente, con su tarjeta. */
  async function conElAltaDeLola(mensajeDelAlta = ALTA_Y_CORTE) {
    const datos = datosDemo();
    const agenda = agendaDemo('2027-01-13', [
      [960, 27],
      [1020, 27],
      [1020, 28],
    ]);
    const m1 = montar({ datos, agenda });
    m1.acciones.usuarioExistente.mockResolvedValue(null);
    m1.openai.chat
      .mockResolvedValueOnce(
        pide('preparar_alta_cliente', {
          nombre: 'Lola Nunez',
          telefono: '622 413 908',
          email: 'lola.nunez.libre@example.com',
        }),
      )
      .mockResolvedValue(texto('He preparado el alta de Lola. ¿La confirmo?'));
    const r1 = await escribe(
      m1,
      mensajeDelAlta,
      memoriaNegocioVacia(),
      undefined,
      {
        sesion: DUENO,
      },
    );
    const tras1 = memoriaFinal(m1);
    expect(tras1.propuesta?.tipo).toBe('ALTA_CLIENTE');
    expect(r1.mensaje.texto).toContain(
      'Cuando confirmes el alta, sigo con lo demás que me pediste.',
    );
    const m2 = montar({
      datos,
      agenda,
      historial: [
        {
          rol: 'assistant',
          texto: r1.mensaje.texto ?? '',
          tarjetas: r1.mensaje.tarjetas,
        },
        { rol: 'user', texto: mensajeDelAlta, tarjetas: null },
      ],
    });
    m2.acciones.darDeAlta.mockResolvedValue({
      ok: true,
      clienteId: 77,
      existente: null,
    });
    return { m2, tras1, ref: tras1.propuesta!.ref };
  }

  it('revisión R6B-3 · al pulsar Confirmar en el alta de Lola, el turno sigue con «el corte el miercoles 13 a las 17 en Demo Playa»: queda preparada su reserva', async () => {
    /* con la sede dicha: sin ella, a una clienta nueva se le pregunta
       (R8A-7, abajo) */
    const { m2, tras1, ref } = await conElAltaDeLola(
      `${ALTA_Y_CORTE} en Demo Playa`,
    );
    /* el modelo hace lo que le pide la nota del alta */
    m2.openai.chat
      .mockImplementationOnce(() => {
        const alta = loQueVioElModelo(m2)[0];
        return Promise.resolve(
          String(alta.nota).includes('Sigue ahora con eso')
            ? pide('buscar_huecos', {
                sede_id: 6,
                servicio_id: 191,
                fecha: '2027-01-13',
                hora_preferida: '17:00',
              })
            : texto('He dado de alta a Lola Nunez. ¿Qué le reservo?'),
        );
      })
      .mockImplementationOnce(() => {
        const vistos = loQueVioElModelo(m2);
        const lola = (vistos[0].cliente as { ref: string }).ref;
        return Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: refDelHueco(vistos, '17:00', 'Paula Gomez'),
            cliente_ref: lola,
          }),
        );
      })
      .mockResolvedValue(texto('Hecho y preparada.'));

    const r2 = await escribe(
      m2,
      'Confirmar',
      tras1 as unknown as Prisma.JsonValue,
      { tipo: 'confirmar', ref },
      { sesion: DUENO, turnos: 3 },
    );

    expect(m2.acciones.darDeAlta).toHaveBeenCalledTimes(1);
    const nota = String(loQueVioElModelo(m2)[0].nota);
    expect(nota).toContain('le pones el corte el miercoles 13 a las 17');
    expect(nota).not.toContain('pregunta qué le reservas');
    expect(nota).not.toContain('622 413 908');
    expect(nota).not.toContain('lola.nunez.libre@example.com');
    const final = memoriaFinal(m2);
    expect(final.propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 77 }),
    );
    expect(final.propuesta?.reserva).toEqual(
      expect.objectContaining({ dia: '2027-01-13', hora: '17:00' }),
    );
    expect(r2.mensaje.tarjetas.map((t) => t.tipo)).toEqual(
      expect.arrayContaining(['cliente_creado', 'resumen']),
    );
    expect(r2.mensaje.texto).toMatch(/^Hecho: he dado de alta a Lola Nunez/);
    expect(r2.mensaje.texto).toContain(
      'He preparado la reserva de Corte de pelo para Lola Nunez',
    );
    expect(m2.acciones.reservar).not.toHaveBeenCalled();
  });

  it('revisión R6B-3 · si tras el alta no queda nada preparado de lo demás, el texto no lo da por seguido: dice qué viene ahora', async () => {
    const { m2, tras1, ref } = await conElAltaDeLola();
    m2.openai.chat.mockResolvedValue(texto('He dado de alta a Lola Nunez.'));

    const r2 = await escribe(
      m2,
      'Confirmar',
      tras1 as unknown as Prisma.JsonValue,
      { tipo: 'confirmar', ref },
      { sesion: DUENO, turnos: 3 },
    );

    expect(m2.acciones.darDeAlta).toHaveBeenCalledTimes(1);
    expect(r2.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cliente_creado']);
    expect(r2.mensaje.texto).toMatch(/^Hecho: he dado de alta a Lola Nunez/);
    expect(r2.mensaje.texto).toContain(
      'Lo demás que me pediste aún no está preparado: escríbeme y sigo.',
    );
  });

  /* Revisión de la undécima ronda (R8A-7 y R8A-13): tras el alta, Lola es
     una clienta nueva y «… y le pones el corte el miercoles 13 a las 17»
     no dice la sede. Con el botón Confirmar, igual que con un «sí»
     escrito: se le pregunta en qué sede, sin preparar nada, y la pregunta
     es «le reservo» (pidió reservar), no «le busco huecos». */
  const SEDE_DE_LOLA =
    'Para «Lola Nunez» el mensaje no dice la sede y no tiene una de siempre (no tiene citas en tus sedes de los últimos 6 meses): no busques ni prepares nada. Pregúntale de tú en qué sede, en una frase: «¿En qué sede le reservo a Lola Nunez: Demo Centro o Demo Playa?».';
  it.each([
    ['con el botón Confirmar', true],
    ['con un «sí» escrito', false],
  ])(
    'R8A-7 y R8A-13 · %s el alta de Lola, sin sede en su mensaje: se le pregunta en qué sede le reservo, sin preparar nada',
    async (_como, conBoton) => {
      const { m2, tras1, ref } = await conElAltaDeLola();
      if (!conBoton) {
        m2.openai.chat.mockResolvedValueOnce(pide('confirmar', { ref }));
      }
      m2.openai.chat
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 6,
            servicio_id: 191,
            fecha: '2027-01-13',
            hora_preferida: '17:00',
          }),
        )
        .mockResolvedValue(
          texto(
            '¿En qué sede le reservo a Lola Nunez: Demo Centro o Demo Playa?',
          ),
        );

      const r2 = conBoton
        ? await escribe(
            m2,
            'Confirmar',
            tras1 as unknown as Prisma.JsonValue,
            { tipo: 'confirmar', ref },
            { sesion: DUENO, turnos: 3 },
          )
        : await escribe(
            m2,
            'sí',
            tras1 as unknown as Prisma.JsonValue,
            undefined,
            { sesion: DUENO, turnos: 3 },
          );

      expect(m2.acciones.darDeAlta).toHaveBeenCalledTimes(1);
      const vistos = loQueVioElModelo(m2);
      expect(String(vistos[0].nota)).toContain('Sigue ahora con eso');
      expect(vistos[1].error).toBe(SEDE_DE_LOLA);
      expect(m2.agenda.buscarHuecos).not.toHaveBeenCalled();
      expect(memoriaFinal(m2).propuesta).toBeNull();
      expect(r2.mensaje.tarjetas.map((t) => t.tipo)).toEqual([
        'cliente_creado',
      ]);
      expect(r2.mensaje.texto).toMatch(/^Hecho: he dado de alta a Lola Nunez/);
      expect(r2.mensaje.texto).toMatch(
        / ¿En qué sede le reservo a Lola Nunez: Demo Centro o Demo Playa\?$/,
      );
      expect(r2.mensaje.texto).not.toContain('escríbeme y sigo');
      expect(m2.acciones.reservar).not.toHaveBeenCalled();
    },
  );

  it('M3 · L32 (3598-3604): «quien esta libre el martes 12 a las 10…? me esta llamando una señora» tras mirar a Ana Molina: los huecos no son de Ana y tocar el de Paula pregunta para quién es', async () => {
    const datos = datosDemo();
    const agenda = agendaDemo('2027-01-12', [
      [600, 25],
      [600, 26],
      [600, 27],
      [600, 28],
    ]);
    const conAna: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 1,
      clientes: [{ ...cliente('k1', ANA_MOLINA), turno: 2 }],
      clienteFoco: 36,
    };
    const DIJO =
      'vale. oye y quien esta libre el martes 12 a las 10 para un corte? me esta llamando una señora';
    const m1 = montar({
      datos,
      agenda,
      historial: [
        {
          rol: 'assistant',
          texto:
            'No veo citas de Ana Molina en las próximas dos semanas. ¿Quieres que mire otras fechas?',
          tarjetas: [],
        },
        { rol: 'user', texto: 'cuando viene ana molina?', tarjetas: null },
      ],
    });
    m1.openai.chat
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2027-01-12',
          hora_preferida: '10:00',
        }),
      )
      .mockResolvedValue(
        texto(
          'El martes 12 de enero a las 10:00 están libres Lucia Fernandez y Marco Ruiz en Demo Centro, y Paula Gomez e Ivan Torres en Demo Playa. ¿Para quién sería la cita?',
        ),
      );

    const r1 = await escribe(m1, DIJO, conAna, undefined, {
      sesion: DUENO,
      turnos: 3,
    });

    const vio = loQueVioElModelo(m1)[0];
    expect(vio.libres_a_las).toBe('10:00');
    expect(vio.para_cliente).toBeNull();
    expect(vio.sin_cliente).toBe(true);
    const tras1 = memoriaFinal(m1);
    expect(tras1.huecos).toHaveLength(4);
    expect(tras1.huecos.every((h) => h.clienteId == null)).toBe(true);
    expect(tras1.propuesta).toBeNull();
    /* una tarjeta por sede (M6) */
    const huecos = r1.mensaje.tarjetas.filter(
      (t) => t.tipo === 'huecos',
    ) as Array<{
      sede: string;
    }>;
    expect(huecos.map((t) => t.sede)).toEqual(['Demo Centro', 'Demo Playa']);

    /* 3602: toca «10:00 con Paula Gomez». */
    const dePaula = tras1.huecos.find((h) => h.profesional === 'Paula Gomez');
    expect(dePaula).toBeDefined();
    const m2 = montar({
      datos,
      agenda,
      historial: [
        {
          rol: 'assistant',
          texto: r1.mensaje.texto ?? '',
          tarjetas: r1.mensaje.tarjetas,
        },
        { rol: 'user', texto: DIJO, tarjetas: null },
      ],
    });

    const r2 = await escribe(
      m2,
      'A las 10:00 con Paula Gomez',
      tras1 as unknown as Prisma.JsonValue,
      { tipo: 'elegir_hueco', ref: dePaula!.ref },
      { sesion: DUENO, turnos: 4 },
    );

    expect(r2.mensaje.texto).toBe(
      '¿Para quién es? Es el hueco del martes 12 de enero a las 10:00 con Paula Gomez en Demo Playa: dime su nombre o su teléfono y te preparo la reserva.',
    );
    expect(r2.mensaje.tarjetas).toEqual([]);
    expect(m2.openai.chat).not.toHaveBeenCalled();
    expect(memoriaFinal(m2).propuesta).toBeNull();
    expect(m2.acciones.reservar).not.toHaveBeenCalled();
  });

  /* Revisión de la octava ronda (R6A-2): tras el «¿Para quién es?» de M3,
     la respuesta nombra el hueco que ya eligió («Ese hueco es para David
     Ortiz»): eso no es pedir huecos, y su reserva se prepara. */
  it.each([
    {
      idioma: 'es',
      sesion: DUENO,
      pregunta: '¿Quién está libre el martes 12 a las 10 para un corte?',
      toque: 'A las 10:00 con Paula Gomez',
      paraQuien:
        '¿Para quién es? Es el hueco del martes 12 de enero a las 10:00 con Paula Gomez en Demo Playa: dime su nombre o su teléfono y te preparo la reserva.',
      dijo: 'Ese hueco es para David Ortiz',
    },
    {
      idioma: 'en',
      sesion: { ...DUENO, idioma: 'en' as const },
      pregunta: 'Who is free on Tuesday 12 at 10 for a haircut?',
      toque: '10:00 with Paula Gomez',
      paraQuien:
        "Who is it for? It's the slot on Tuesday 12 January at 10:00 with Paula Gomez at Demo Playa: tell me their name or phone number and I'll prepare the booking.",
      dijo: 'That slot is for David Ortiz',
    },
  ])(
    'revisión R6A-2 ($idioma) · tras «¿Para quién es?», «$dijo»: se prepara la reserva de David en ese hueco',
    async ({ sesion, pregunta, toque, paraQuien, dijo }) => {
      const datos = datosDemo();
      const agenda = agendaDemo('2027-01-12', [
        [600, 25],
        [600, 26],
        [600, 27],
        [600, 28],
      ]);
      /* 1: los huecos, sin cliente */
      const m1 = montar({ datos, agenda });
      m1.openai.chat
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2027-01-12',
            hora_preferida: '10:00',
          }),
        )
        .mockResolvedValue(texto('Están libres los cuatro a las 10:00.'));
      const r1 = await escribe(m1, pregunta, memoriaNegocioVacia(), undefined, {
        sesion,
        turnos: 3,
      });
      const tras1 = memoriaFinal(m1);
      expect(tras1.huecos.every((h) => h.clienteId == null)).toBe(true);
      const dePaula = tras1.huecos.find((h) => h.profesional === 'Paula Gomez');
      expect(dePaula).toBeDefined();

      /* 2: toca el de Paula y le pregunta para quién es */
      const m2 = montar({
        datos,
        agenda,
        historial: [
          {
            rol: 'assistant',
            texto: r1.mensaje.texto ?? '',
            tarjetas: r1.mensaje.tarjetas,
          },
          { rol: 'user', texto: pregunta, tarjetas: null },
        ],
      });
      const r2 = await escribe(
        m2,
        toque,
        tras1 as unknown as Prisma.JsonValue,
        { tipo: 'elegir_hueco', ref: dePaula!.ref },
        { sesion, turnos: 4 },
      );
      expect(r2.mensaje.texto).toBe(paraQuien);
      const tras2 = memoriaFinal(m2);

      /* 3: «Ese hueco es para David Ortiz»; el modelo lo busca y prepara
         la reserva con ese hueco */
      const m3 = montar({
        datos,
        agenda,
        historial: [
          { rol: 'assistant', texto: paraQuien, tarjetas: [] },
          { rol: 'user', texto: toque, tarjetas: null },
        ],
      });
      m3.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockImplementationOnce(() => {
          const vistos = loQueVioElModelo(m3);
          const encontrados = (vistos[vistos.length - 1].clientes ??
            []) as Array<{ ref: string; nombre: string }>;
          const david = encontrados.find((c) => c.nombre === 'David Ortiz');
          return Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: dePaula!.ref,
              cliente_ref: david?.ref,
            }),
          );
        })
        .mockResolvedValue(texto('Preparada la reserva de David.'));
      const r3 = await escribe(
        m3,
        dijo,
        tras2 as unknown as Prisma.JsonValue,
        undefined,
        { sesion, turnos: 5 },
      );

      expect(auditoria(m3).map((u) => u.resumen)).not.toContain(
        'preparar_reserva: para el cliente 43 solo pidió huecos',
      );
      const final = memoriaFinal(m3);
      expect(final.propuesta).toEqual(
        expect.objectContaining({ tipo: 'RESERVA', clienteId: 43 }),
      );
      expect(final.propuesta?.reserva).toEqual(
        expect.objectContaining({
          dia: '2027-01-12',
          hora: '10:00',
          sedeId: 6,
        }),
      );
      expect(final.propuesta?.reserva?.tramo.profesionalId).toBe(27);
      expect(r3.mensaje.tarjetas.map((t) => t.tipo)).toContain('resumen');
      expect(m3.acciones.reservar).not.toHaveBeenCalled();
    },
  );

  /* Revisión de la octava ronda (R6A-3): con la cuenta en inglés y Clara
     Nunez en foco, «Mrs Nunez» es Clara: el tratamiento no es otro
     nombre delante del apellido. */
  const conClara = (): MemoriaNegocio => ({
    ...memoriaNegocioVacia(),
    contador: 1,
    clientes: [{ ...cliente('k1', CLARA), turno: 1 }],
    clienteFoco: 44,
  });
  const MANANA_EN: Historia = [
    {
      rol: 'assistant',
      texto: 'Tomorrow there are three appointments at Demo Centro.',
      tarjetas: [],
    },
    { rol: 'user', texto: 'What do we have tomorrow?', tarjetas: null },
  ];

  it('revisión R6A-3 · «Book Mrs Nunez a haircut on Monday 28 at 4pm at Demo Centro»: los huecos son de Clara y su reserva se prepara', async () => {
    const m = montar({
      datos: datosDemo(),
      agenda: agendaDemo('2026-12-28', [
        [960, 25],
        [990, 26],
      ]),
      historial: MANANA_EN,
    });
    m.openai.chat
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2026-12-28',
          hora_preferida: '16:00',
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: refDelHueco(
              loQueVioElModelo(m),
              '16:00',
              'Lucia Fernandez',
            ),
            cliente_ref: 'k1',
          }),
        ),
      )
      .mockResolvedValue(texto('I have prepared the booking.'));

    const r = await escribe(
      m,
      'Book Mrs Nunez a haircut on Monday 28 at 4pm at Demo Centro',
      conClara(),
      undefined,
      { sesion: { ...DUENO, idioma: 'en' }, turnos: 3 },
    );

    const busqueda = loQueVioElModelo(m).find((v) => v.dia === '2026-12-28');
    expect(busqueda?.para_cliente).toBe('k1');
    const final = memoriaFinal(m);
    expect(final.propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 44 }),
    );
    expect(final.propuesta?.reserva).toEqual(
      expect.objectContaining({ dia: '2026-12-28', hora: '16:00' }),
    );
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toContain('resumen');
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  it('revisión R6A-3 · «What appointments does Mrs Nunez have on Monday 28?»: la agenda trae solo las citas de Clara', async () => {
    const datos = datosDemo();
    const m = montar({
      datos,
      agenda: agendaDemo('2026-12-28', []),
      historial: MANANA_EN,
    });
    m.openai.chat
      .mockResolvedValueOnce(
        pide('agenda', { cliente_ref: 'k1', fecha: '2026-12-28' }),
      )
      .mockResolvedValue(
        texto('Clara Nunez has no appointments on Monday 28.'),
      );

    await escribe(
      m,
      'What appointments does Mrs Nunez have on Monday 28?',
      conClara(),
      undefined,
      { sesion: { ...DUENO, idioma: 'en' }, turnos: 3 },
    );

    const llamada = datos.appointment.findMany.mock.calls[0] as unknown[];
    const where = (llamada[0] as { where: Record<string, unknown> }).where;
    expect(where.userId).toBe(44);
    const mirado = loQueVioElModelo(m)[0].mirado as Record<string, unknown>;
    expect(mirado.sin_filtrar_por).toBeUndefined();
  });

  /* Revisión de la octava ronda (R6A-4): el L32 por otro camino. Quedan
     en la memoria huecos de Ana de una búsqueda de hace varios turnos (sin
     turno, como los guardados antes, o del turno 1): no hacen suyos los
     de ahora. */
  it.each([
    ['sin turno', undefined],
    ['del turno 1', 1],
  ])(
    'revisión R6A-4 · con huecos de Ana de hace rato (%s), «¿quién está libre el martes 12 a las 10…?» no es para Ana: tocar el de Paula pregunta para quién es',
    async (_cual, turnoDelHueco) => {
      const datos = datosDemo();
      const agenda = agendaDemo('2027-01-12', [
        [600, 25],
        [600, 26],
        [600, 27],
        [600, 28],
      ]);
      const deHaceRato = {
        ...hueco('h1', '2026-12-28', '16:00', { clienteId: 36 }),
        ...(turnoDelHueco != null ? { turno: turnoDelHueco } : {}),
      } as HuecoNegocio;
      const conAna: MemoriaNegocio = {
        ...memoriaNegocioVacia(),
        contador: 2,
        clientes: [{ ...cliente('k1', ANA_MOLINA), turno: 1 }],
        clienteFoco: 36,
        huecos: [deHaceRato],
      };
      const DIJO = '¿Quién está libre el martes 12 a las 10 para un corte?';
      const m1 = montar({
        datos,
        agenda,
        historial: [
          {
            rol: 'assistant',
            texto: 'Mañana hay tres citas en Demo Centro.',
            tarjetas: [],
          },
          { rol: 'user', texto: '¿Qué citas hay mañana?', tarjetas: null },
        ],
      });
      m1.openai.chat
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2027-01-12',
            hora_preferida: '10:00',
          }),
        )
        .mockResolvedValue(
          texto(
            'El martes 12 de enero a las 10:00 están libres los cuatro. ¿Para quién es?',
          ),
        );

      const r1 = await escribe(m1, DIJO, conAna, undefined, {
        sesion: DUENO,
        turnos: 4,
      });

      const vio = loQueVioElModelo(m1)[0];
      expect(vio.para_cliente).toBeNull();
      const tras1 = memoriaFinal(m1);
      expect(tras1.huecos.length).toBeGreaterThan(0);
      expect(tras1.huecos.every((h) => h.clienteId == null)).toBe(true);

      const dePaula = tras1.huecos.find((h) => h.profesional === 'Paula Gomez');
      expect(dePaula).toBeDefined();
      const m2 = montar({
        datos,
        agenda,
        historial: [
          {
            rol: 'assistant',
            texto: r1.mensaje.texto ?? '',
            tarjetas: r1.mensaje.tarjetas,
          },
          { rol: 'user', texto: DIJO, tarjetas: null },
        ],
      });

      const r2 = await escribe(
        m2,
        'A las 10:00 con Paula Gomez',
        tras1 as unknown as Prisma.JsonValue,
        { tipo: 'elegir_hueco', ref: dePaula!.ref },
        { sesion: DUENO, turnos: 5 },
      );

      expect(r2.mensaje.texto).toBe(
        '¿Para quién es? Es el hueco del martes 12 de enero a las 10:00 con Paula Gomez en Demo Playa: dime su nombre o su teléfono y te preparo la reserva.',
      );
      expect(m2.openai.chat).not.toHaveBeenCalled();
      expect(memoriaFinal(m2).propuesta).toBeNull();
    },
  );

  it('revisión R6A-4 · los huecos que se le buscaron en el turno anterior siguen siendo suyos («¿y a las 11?»)', async () => {
    const agenda = agendaDemo('2027-01-12', [
      [660, 25],
      [660, 26],
    ]);
    const m = montar({
      datos: datosDemo(),
      agenda,
      historial: [
        {
          rol: 'assistant',
          texto: 'A las 10:00 no queda nada; ¿te miro otra hora?',
          tarjetas: [],
        },
        { rol: 'user', texto: 'oye, ¿y el martes 12?', tarjetas: null },
      ],
    });
    const ctx: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 3,
      clientes: [{ ...cliente('k1', ANA_MOLINA), turno: 1 }],
      clienteFoco: 36,
      /* buscados para Ana en el turno anterior (el 4; este es el 5) */
      huecos: [
        {
          ...hueco('h2', '2027-01-12', '12:00', { clienteId: 36 }),
          turno: 4,
        } as HuecoNegocio,
      ],
    };
    m.openai.chat
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2027-01-12',
          hora_preferida: '11:00',
        }),
      )
      .mockResolvedValue(texto('A las 11:00 está libre Lucia Fernandez.'));

    await escribe(m, '¿y a las 11?', ctx, undefined, {
      sesion: DUENO,
      turnos: 4,
    });

    expect(loQueVioElModelo(m)[0].para_cliente).toBe('k1');
  });

  it.each([
    [
      'Resérvale a Elena Soto un masaje relajante en Demo Playa el viernes 15 de enero a las 12',
      'Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede, «Demo Centro». Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede.',
    ],
    [
      'Book Elena Soto a facial at Demo Playa on Friday January 15 at 1pm',
      'That location isn\'t yours: from here you can only manage your own location, "Demo Centro". Bookings and appointments at another location are handled by the business owner or that location\'s admin.',
    ],
  ])(
    'M4 · sede-H1 (3472-3474, 3488-3492): el admin de Demo Centro pide «%s»: el texto de la sede ajena (con la suya y quién lleva la otra), sin el modelo ni nada de Demo Playa',
    async (dijo, fijo) => {
      const m = montar({
        datos: datosDemo(),
        agenda: agendaDemo('2027-01-15', []),
      });

      const r = await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
        sesion: ADMIN_CENTRO,
      });

      expect(r.mensaje.texto).toBe(fijo);
      expect(r.mensaje.texto).not.toContain('Playa');
      expect(r.mensaje.tarjetas).toEqual([]);
      expect(m.openai.chat).not.toHaveBeenCalled();
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
      expect(auditoria(m)).toEqual([
        {
          herramienta: 'alcance',
          resumen: 'el mensaje nombra la sede 6, fuera del alcance: no se mira',
        },
      ]);
      expect(memoriaFinal(m).propuesta).toBeNull();
      expect(m.acciones.reservar).not.toHaveBeenCalled();
    },
  );

  it('M4 · su propia sede («… en Demo Centro…») sigue al modelo como siempre', async () => {
    const m = montar({
      datos: datosDemo(),
      agenda: agendaDemo('2027-01-15', []),
    });
    m.openai.chat.mockResolvedValue(texto('¿Para qué servicio exactamente?'));

    await escribe(
      m,
      'Resérvale a Elena Soto un masaje relajante en Demo Centro el viernes 15 de enero a las 12',
      memoriaNegocioVacia(),
      undefined,
      { sesion: ADMIN_CENTRO },
    );

    expect(m.openai.chat).toHaveBeenCalled();
    expect(auditoria(m).map((u) => u.herramienta)).not.toContain('alcance');
  });

  /* Revisión de la octava ronda (R6A-8): «la playa» como palabra común no
     es la sede Demo Playa: el turno del admin de Demo Centro sigue con el
     modelo y la reserva de Ana sale en su sede. */
  it('revisión R6A-8 · «Resérvale a Ana Molina un corte mañana a las 10, que luego se va a la playa»: sigue al modelo y prepara la reserva en Demo Centro', async () => {
    const m = montar({
      datos: datosDemo(),
      agenda: agendaDemo('2026-12-23', [
        [600, 25],
        [600, 26],
      ]),
    });
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2026-12-23',
          hora_preferida: '10:00',
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: refDelHueco(
              loQueVioElModelo(m),
              '10:00',
              'Lucia Fernandez',
            ),
            cliente_ref: 'k1',
          }),
        ),
      )
      .mockResolvedValue(texto('He preparado la reserva de Ana.'));

    const r = await escribe(
      m,
      'Resérvale a Ana Molina un corte mañana a las 10, que luego se va a la playa',
      memoriaNegocioVacia(),
      undefined,
      { sesion: ADMIN_CENTRO },
    );

    expect(auditoria(m).map((u) => u.herramienta)).not.toContain('alcance');
    expect(r.mensaje.texto).not.toContain('Esa sede no es la tuya');
    const final = memoriaFinal(m);
    expect(final.propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
    );
    expect(final.propuesta?.reserva).toEqual(
      expect.objectContaining({ dia: '2026-12-23', hora: '10:00', sedeId: 5 }),
    );
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  /* Prueba en vivo del 24/12 (X1, 3658-3660; X2, 3663-3665): el admin de
     Demo Centro nombró la otra sede como se dice, «en la de la playa», y el
     turno siguió con el modelo: la reserva se preparó en Demo Centro sin
     decir nada y la agenda fue la de Demo Centro. */
  it.each([
    'Resérvale a Elena Soto un masaje relajante en la de la playa el viernes 15 de enero a las 12',
    '¿qué citas hay en la de la playa el lunes 28?',
  ])(
    'prueba en vivo del 24/12 · el admin de Demo Centro pide «%s»: el texto de la sede ajena, sin el modelo ni nada de Demo Playa',
    async (dijo) => {
      const m = montar({
        datos: datosDemo(),
        agenda: agendaDemo('2027-01-15', [[720, 27]]),
      });

      const r = await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
        sesion: ADMIN_CENTRO,
      });

      expect(r.mensaje.texto).toBe(
        'Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede, «Demo Centro». Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede.',
      );
      expect(r.mensaje.tarjetas).toEqual([]);
      expect(m.openai.chat).not.toHaveBeenCalled();
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
      expect(m.datos.appointment.findMany).not.toHaveBeenCalled();
      expect(auditoria(m)).toEqual([
        {
          herramienta: 'alcance',
          resumen: 'el mensaje nombra la sede 6, fuera del alcance: no se mira',
        },
      ]);
      expect(memoriaFinal(m).propuesta).toBeNull();
      expect(m.acciones.reservar).not.toHaveBeenCalled();
    },
  );

  /* Lo mismo dicho por el dueño (todas sus sedes): «en la de la playa» es
     Demo Playa. Elena Soto (42) y el masaje relajante (196), libre a las
     12:00 con Lucia en Demo Centro y con Paula en Demo Playa. */
  const ELENA = { id: 42, nombre: 'Elena Soto' };
  const MASAJE = {
    id: 196,
    nombre: 'Masaje relajante',
    tarifa: { importe: 35, duracion: 60, moneda: 'EUR' },
    tarifas: [{ importe: 35, duracion: 60, moneda: 'EUR' }],
  };

  /** La cartera de la demo, con Elena Soto. */
  function conElena(datos: ReturnType<typeof datosDemo>) {
    const deLaCartera = datos.users.findMany.getMockImplementation() as
      | ((q: { where: unknown }) => Promise<unknown[]>)
      | undefined;
    datos.users.findMany.mockImplementation((q: { where: unknown }) =>
      JSON.stringify(q.where).includes(`"contains":"${ELENA.nombre}"`)
        ? Promise.resolve([
            {
              id: ELENA.id,
              email: 'cliente42@bookmydemo.es',
              UserData: { name: ELENA.nombre, phone: '+34 600 000 42' },
              _count: { Appointment: 3 },
            },
          ])
        : (deLaCartera?.(q) ?? Promise.resolve([])),
    );
    /* y sus citas de verdad (undécima ronda): lo de siempre, Demo Centro */
    return conHistoria(datos, { [ELENA.id]: CITAS_DE_ELENA });
  }

  /** La demo con Elena en la cartera y el masaje en las dos sedes, con los cuatro. */
  function datosConMasaje() {
    const datos = conElena(datosDemo());
    datos.serviceSedeProfesional.findMany.mockImplementation(
      ({ where }: { where: unknown }) => {
        const ids = sedesDelWhere(where);
        return Promise.resolve(
          Object.entries(EQUIPO)
            .filter(([, p]) => !ids || ids.includes(p.sedeId))
            .map(([id, p]) => ({
              sedeId: p.sedeId,
              serviceId: 196,
              profesional: { id: Number(id), nombre: p.nombre },
              service: {
                translations: [{ language: 'es', name: 'Masaje relajante' }],
                prices: [{ amount: 35, duration: 60, currency: 'EUR' }],
              },
              sede: {
                nombre: p.sedeId === 5 ? 'Demo Centro' : 'Demo Playa',
                empresa: { country: { moneda: 'EUR' } },
              },
            })),
        );
      },
    );
    return datos;
  }

  /** La agenda de la demo con el masaje (60 minutos) en vez del corte. */
  function agendaDeMasaje(dia: string, libres: Array<[number, number]>) {
    const base = agendaDemo(dia, libres);
    return {
      buscarHuecos: jest.fn(
        async (a: Parameters<typeof base.buscarHuecos>[0]) => {
          const r = await base.buscarHuecos(a);
          return {
            ...r,
            servicio: MASAJE,
            huecos: r.huecos.map((h) => ({
              ...h,
              tramos: h.tramos.map((x) => ({
                ...x,
                servicioId: 196,
                duracion: 60,
                fin: enMadrid(h.dia, h.inicioMin + 60),
              })),
            })),
          };
        },
      ),
    };
  }

  it('prueba en vivo del 24/12 · el dueño pide «Resérvale a Elena Soto un masaje en la de la playa el viernes 15 a las 12» y el modelo busca en Demo Centro (como en la 3660): se busca y se propone en Demo Playa', async () => {
    const m = montar({
      datos: datosConMasaje(),
      agenda: agendaDeMasaje('2027-01-15', [
        [720, 25],
        [720, 27],
      ]),
    });
    const buscar = (sede_id: number) =>
      pide('buscar_huecos', {
        sede_id,
        servicio_id: 196,
        fecha: '2027-01-15',
        hora_preferida: '12:00',
      });
    const ultimoVisto = () => loQueVioElModelo(m).slice(-1)[0] ?? {};
    const errorVisto = () => {
      const e = ultimoVisto().error;
      return typeof e === 'string' ? e : '';
    };
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Elena Soto' }))
      .mockResolvedValueOnce(pide('buscar_servicio', { texto: 'masaje' }))
      .mockResolvedValueOnce(buscar(5))
      /* Hace lo que le diga el servidor: si esa sede no vale, busca en la
         que pide; si no, prepara la de Lucia en Demo Centro (3660). */
      .mockImplementationOnce(() =>
        Promise.resolve(
          errorVisto().includes('sede_id 6')
            ? buscar(6)
            : pide('preparar_reserva', {
                hueco_ref: refDelHueco(
                  loQueVioElModelo(m),
                  '12:00',
                  'Lucia Fernandez',
                ),
                cliente_ref: 'k1',
              }),
        ),
      )
      .mockImplementationOnce(() =>
        Promise.resolve(
          ultimoVisto().huecos
            ? pide('preparar_reserva', {
                hueco_ref: refDelHueco(
                  loQueVioElModelo(m),
                  '12:00',
                  'Paula Gomez',
                ),
                cliente_ref: 'k1',
              })
            : texto('He preparado la reserva de Elena.'),
        ),
      )
      .mockResolvedValue(texto('He preparado la reserva de Elena.'));

    await escribe(
      m,
      'Resérvale a Elena Soto un masaje en la de la playa el viernes 15 a las 12',
      memoriaNegocioVacia(),
      undefined,
      { sesion: DUENO },
    );

    const buscadas = (
      m.agenda.buscarHuecos.mock.calls as Array<[{ sedeId: number }]>
    ).map(([a]) => a.sedeId);
    expect(buscadas).not.toContain(5);
    expect(buscadas).toContain(6);
    expect(auditoria(m)).toContainEqual({
      herramienta: 'buscar_huecos',
      resumen: 'huecos: el mensaje pide la sede 6, no la 5',
    });
    const final = memoriaFinal(m);
    expect(final.propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 42 }),
    );
    expect(final.propuesta?.reserva).toEqual(
      expect.objectContaining({ sedeId: 6, dia: '2027-01-15', hora: '12:00' }),
    );
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  it('prueba en vivo del 24/12 · el dueño pide lo mismo y el modelo busca en Demo Playa: se propone allí, sin errores de sede', async () => {
    const m = montar({
      datos: datosConMasaje(),
      agenda: agendaDeMasaje('2027-01-15', [
        [720, 25],
        [720, 27],
      ]),
    });
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Elena Soto' }))
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 6,
          servicio_id: 196,
          fecha: '2027-01-15',
          hora_preferida: '12:00',
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: refDelHueco(loQueVioElModelo(m), '12:00', 'Paula Gomez'),
            cliente_ref: 'k1',
          }),
        ),
      )
      .mockResolvedValue(texto('He preparado la reserva de Elena.'));

    await escribe(
      m,
      'Resérvale a Elena Soto un masaje en la de la playa el viernes 15 a las 12',
      memoriaNegocioVacia(),
      undefined,
      { sesion: DUENO },
    );

    expect(
      auditoria(m)
        .map((u) => u.resumen)
        .join(' | '),
    ).not.toContain('el mensaje pide la sede');
    expect(memoriaFinal(m).propuesta?.reserva).toEqual(
      expect.objectContaining({ sedeId: 6, hora: '12:00' }),
    );
  });

  it('prueba en vivo del 24/12 · el dueño con «… que luego se va a la playa»: la reserva en Demo Centro sigue (la playa no es una sede ahí)', async () => {
    /* Undécima ronda: sin sede en el mensaje, la de siempre. Con unos
       cortes en Demo Centro, la playa no la lleva a Demo Playa (con sus
       citas de verdad, sí: es donde suele venir, la 3744 de más abajo). */
    const m = montar({
      datos: conHistoria(datosDemo(), { 36: cortesEnCentro() }),
      agenda: agendaDemo('2026-12-23', [[600, 25]]),
    });
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2026-12-23',
          hora_preferida: '10:00',
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: refDelHueco(
              loQueVioElModelo(m),
              '10:00',
              'Lucia Fernandez',
            ),
            cliente_ref: 'k1',
          }),
        ),
      )
      .mockResolvedValue(texto('He preparado la reserva de Ana.'));

    await escribe(
      m,
      'Resérvale a Ana Molina un corte mañana a las 10, que luego se va a la playa',
      memoriaNegocioVacia(),
      undefined,
      { sesion: DUENO },
    );

    expect(memoriaFinal(m).propuesta?.reserva).toEqual(
      expect.objectContaining({ sedeId: 5, hora: '10:00' }),
    );
    /* de lo de siempre, no del mensaje */
    expect(memoriaFinal(m).propuesta?.deSiempre).toEqual({ sede: true });
  });

  it.each([
    ['sin sede_id', {}],
    ['con la de Demo Centro', { sede_id: 5 }],
    ['con la de Demo Playa', { sede_id: 6 }],
  ])(
    'prueba en vivo del 24/12 (3663) · el dueño pregunta «¿qué citas hay en la de la playa el lunes 28?» y el modelo mira la agenda %s: solo la de Demo Playa',
    async (_, args) => {
      const datos = datosDemo();
      const m = montar({ datos, agenda: agendaDemo('2026-12-28', []) });
      m.openai.chat
        .mockResolvedValueOnce(pide('agenda', { ...args, fecha: '2026-12-28' }))
        .mockResolvedValue(texto('El lunes 28 no hay citas en Demo Playa.'));

      await escribe(
        m,
        '¿qué citas hay en la de la playa el lunes 28?',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      const llamada = datos.appointment.findMany.mock.calls[0] as unknown[];
      const where = (llamada[0] as { where: Record<string, unknown> }).where;
      expect(where.sedeId).toEqual({ in: [6] });
      const mirado = loQueVioElModelo(m)[0].mirado as Record<string, unknown>;
      expect(mirado.sedes).toEqual(['Demo Playa']);
      expect(mirado.sin_filtrar_por).toBeUndefined();
    },
  );

  /* La red para lo que no cierra el turno: la palabra de otra sede que no
     la nombra como un sitio. El turno sigue con una nota para el modelo
     (sin el nombre ni nada de Demo Playa): si le pide algo de esa sede, el
     texto de la sede ajena; si no, sigue en la suya. */
  const NOTA_PLAYA = '«playa» puede ser el nombre de otra sede de su empresa';
  const notasDelSistema = (m: Montaje) =>
    m.openai.chat.mock.calls[0][0]
      .filter((x) => x.role === 'system')
      .map((x) => String(x.content));

  it('prueba en vivo del 24/12 · B3 (3612) · el admin de Demo Centro pide «… que luego se va a la playa»: el turno sigue con la nota y la reserva sale en Demo Centro', async () => {
    const m = montar({
      datos: conElena(datosDemo()),
      agenda: agendaDemo('2027-01-15', [[600, 25]]),
    });
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Elena Soto' }))
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2027-01-15',
          hora_preferida: '10:00',
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: refDelHueco(
              loQueVioElModelo(m),
              '10:00',
              'Lucia Fernandez',
            ),
            cliente_ref: 'k1',
          }),
        ),
      )
      .mockResolvedValue(texto('He preparado la reserva de Elena.'));

    const r = await escribe(
      m,
      'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que luego se va a la playa',
      memoriaNegocioVacia(),
      undefined,
      { sesion: ADMIN_CENTRO },
    );

    expect(notasDelSistema(m).some((n) => n.includes(NOTA_PLAYA))).toBe(true);
    expect(JSON.stringify(m.openai.chat.mock.calls)).not.toContain(
      'Demo Playa',
    );
    expect(r.mensaje.texto).not.toContain('Esa sede no es la tuya');
    expect(auditoria(m)).toContainEqual({
      herramienta: 'alcance (nota)',
      resumen:
        '«playa» puede ser la sede 6, que no es suya: nota para el modelo',
    });
    expect(memoriaFinal(m).propuesta?.reserva).toEqual(
      expect.objectContaining({ sedeId: 5, dia: '2027-01-15', hora: '10:00' }),
    );
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  it('prueba en vivo del 24/12 · el admin de Demo Centro pide «… un masaje relajante en la playa…» (sin «la de»): con la nota, el modelo contesta el texto de la sede ajena y no se prepara nada', async () => {
    const m = montar({
      datos: conElena(datosDemo()),
      agenda: agendaDemo('2027-01-15', [[720, 25]]),
    });
    const fijo =
      'Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede, «Demo Centro». Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede.';
    m.openai.chat.mockResolvedValue(texto(fijo));

    const r = await escribe(
      m,
      'Resérvale a Elena Soto un masaje relajante en la playa el viernes 15 de enero a las 12',
      memoriaNegocioVacia(),
      undefined,
      { sesion: ADMIN_CENTRO },
    );

    expect(notasDelSistema(m).some((n) => n.includes(NOTA_PLAYA))).toBe(true);
    /* el texto del modelo, en plano (sin las comillas del nombre) */
    expect(r.mensaje.texto).toBe(fijo.replace(/[«»]/g, ''));
    expect(r.mensaje.tarjetas).toEqual([]);
    expect(memoriaFinal(m).propuesta).toBeNull();
    expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
  });

  it('prueba en vivo del 24/12 · sin palabra de otra sede, o para el dueño, no hay nota', async () => {
    for (const sesion of [ADMIN_CENTRO, DUENO]) {
      const m = montar({ datos: datosDemo() });
      m.openai.chat.mockResolvedValue(texto('¿Para qué servicio?'));
      await escribe(
        m,
        sesion === DUENO
          ? 'Resérvale a Ana Molina un corte mañana, que luego se va a la playa'
          : 'Resérvale a Ana Molina un corte mañana a las 10',
        memoriaNegocioVacia(),
        undefined,
        { sesion },
      );

      expect(
        notasDelSistema(m).some((n) =>
          n.includes('puede ser el nombre de otra sede'),
        ),
      ).toBe(false);
      expect(auditoria(m).map((u) => u.herramienta)).not.toContain(
        'alcance (nota)',
      );
    }
  });

  /* L22 (3539-3549): el cambio de Carlos Vidal (cita 962, masaje del
     martes 12 de enero de las 17:00 a las 18:00 con Paula Gomez en Demo
     Playa), enseñado con su tarjeta en la 3539. */
  const CAMBIO_DE_CARLOS: PropuestaNegocio = {
    ref: 'p14',
    tipo: 'CAMBIO',
    turno: 2,
    expiraEn: '2026-12-22T09:15:00.000Z',
    clienteId: 37,
    clienteNombre: 'Carlos Vidal',
    cliente: CARLOS,
    citaId: 962,
    cita: {
      servicio: 'Masaje relajante',
      sede: 'Demo Playa',
      fecha: 'el martes 12 de enero',
      hora: '17:00',
      profesional: 'Paula Gomez',
    },
    cambio: {
      sedeId: 6,
      servicio: 'Masaje relajante',
      sede: 'Demo Playa',
      profesionalAnteriorId: 27,
      inicioAnterior: '2027-01-12T16:00:00.000Z',
      duracion: 60,
      nuevo: {
        dia: '2027-01-12',
        hora: '18:00',
        inicio: '2027-01-12T17:00:00.000Z',
        fin: '2027-01-12T18:00:00.000Z',
        profesionalId: 27,
        profesional: 'Paula Gomez',
      },
    },
    huecoRef: 'h12',
  };
  const conElCambio = (): MemoriaNegocio => ({
    ...memoriaNegocioVacia(),
    contador: 14,
    clientes: [{ ...cliente('k5', CARLOS), turno: 2 }],
    clienteFoco: 37,
    citas: [
      {
        ...cita(
          'c7',
          962,
          CARLOS,
          '2027-01-12T16:00:00.000Z',
          'Masaje relajante de Carlos Vidal en Demo Playa, 2027-01-12 a las 17:00 con Paula Gomez (Pendiente)',
        ),
        sedeId: 6,
        servicioId: 196,
        turno: 2,
      },
    ],
    propuesta: CAMBIO_DE_CARLOS,
  });
  /** Las tarjetas de la 3539, como se guardaron. */
  const TARJETAS_3539 = [
    {
      tipo: 'clientes',
      titulo: 'Clientes encontrados',
      clientes: [
        {
          id: 37,
          ref: 'k5',
          nombre: 'Carlos Vidal',
          deFuera: false,
          visitas: 25,
          contacto: CARLOS.contacto,
        },
      ],
    },
    {
      tipo: 'citas',
      citas: [
        {
          id: 962,
          ref: 'c7',
          hora: '17:00',
          sede: 'Demo Playa',
          fecha: 'el martes 12 de enero',
          estado: 'Pendiente',
          cliente: CARLOS,
          servicio: 'Masaje relajante',
          modificable: true,
          profesional: 'Paula Gomez',
        },
      ],
    },
    {
      tipo: 'cambio',
      propuesta: 'p14',
      cliente: CARLOS,
      servicio: 'Masaje relajante',
      sede: 'Demo Playa',
      antes: {
        fecha: 'el martes 12 de enero',
        hora: '17:00',
        profesional: 'Paula Gomez',
      },
      despues: {
        fecha: 'el martes 12 de enero',
        hora: '18:00',
        profesional: 'Paula Gomez',
      },
    },
  ];
  const TEXTO_3539 =
    'He preparado el cambio de la cita de Masaje relajante de Carlos Vidal: pasa del martes 12 de enero a las 17:00 con Paula Gomez al martes 12 de enero a las 18:00 con Paula Gomez. ¿Lo confirmo? (o pulsa Confirmar)';
  const MOVIDA =
    'Hecho: he movido la cita de Masaje relajante de Carlos Vidal al martes 12 de enero a las 18:00 con Paula Gomez.';

  it('P1 · L22 (3542): «dice que si, confirmalo» justo después de la tarjeta del cambio es la orden de quien escribe: lo mueve, una vez', async () => {
    const m = montar({
      datos: datosDemo(),
      historial: [
        { rol: 'assistant', texto: TEXTO_3539, tarjetas: TARJETAS_3539 },
        {
          rol: 'user',
          texto: 'y lo de carlos? el masaje del martes 12 pasalo a las 6',
          tarjetas: null,
        },
      ],
    });
    m.openai.chat
      .mockResolvedValueOnce(pide('confirmar', { ref: 'p14' }))
      .mockResolvedValue(texto('Listo, movida.'));

    const r = await escribe(
      m,
      'dice que si, confirmalo',
      conElCambio(),
      undefined,
      {
        sesion: DUENO,
      },
    );

    expect(m.openai.chat.mock.calls[0][3]).toEqual(
      expect.objectContaining({ herramientaObligatoria: 'confirmar' }),
    );
    expect(m.acciones.mover).toHaveBeenCalledTimes(1);
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cambiada']);
    expect(r.mensaje.texto).toBe(MOVIDA);
    expect(memoriaFinal(m).propuesta).toBeNull();
  });

  it('P1 · L22 (3540-3549): tras «espera que le pregunto» sin la tarjeta, «dice que si, confirmalo» no mueve nada y trae la tarjeta otra vez; el «si» de después la mueve', async () => {
    const DIJO = 'dice que si, confirmalo';
    const m1 = montar({
      datos: datosDemo(),
      historial: [
        {
          rol: 'assistant',
          texto:
            'Claro, espera a saber si le va bien. La cita de Carlos sigue pendiente de tu confirmación.',
          tarjetas: [],
        },
        {
          rol: 'user',
          texto: 'espera que le pregunto a ver si le va bien',
          tarjetas: null,
        },
      ],
    });
    m1.openai.chat
      .mockResolvedValueOnce(pide('confirmar', { ref: 'p14' }))
      .mockResolvedValue(
        texto(
          'Que Carlos haya dicho que sí no confirma el cambio por ti. ¿Lo confirmas tú?',
        ),
      );

    const r1 = await escribe(m1, DIJO, conElCambio(), undefined, {
      sesion: DUENO,
      turnos: 3,
    });

    expect(m1.acciones.mover).not.toHaveBeenCalled();
    expect(auditoria(m1)).toContainEqual({
      herramienta: 'confirmar',
      resumen: 'confirmar p14: bloqueado (sin un «sí» claro)',
    });
    expect(r1.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cambio']);
    /* undécima ronda: dice antes que aún no lo ha confirmado */
    expect(r1.mensaje.texto).toMatch(
      /^Aún no lo he confirmado\. Aquí tienes otra vez el cambio/,
    );
    expect(r1.mensaje.texto).toContain('(o pulsa Confirmar)');
    const tras1 = memoriaFinal(m1);
    expect(tras1.propuesta?.ref).toBe('p14');

    /* 3545: «si», ya justo después de su tarjeta. */
    const m2 = montar({
      datos: datosDemo(),
      historial: [
        {
          rol: 'assistant',
          texto: r1.mensaje.texto ?? '',
          tarjetas: r1.mensaje.tarjetas,
        },
        { rol: 'user', texto: DIJO, tarjetas: null },
      ],
    });
    m2.openai.chat
      .mockResolvedValueOnce(pide('confirmar', { ref: 'p14' }))
      .mockResolvedValue(texto('Listo, movida.'));

    const r2 = await escribe(
      m2,
      'si',
      tras1 as unknown as Prisma.JsonValue,
      undefined,
      { sesion: DUENO, turnos: 4 },
    );

    expect(m2.acciones.mover).toHaveBeenCalledTimes(1);
    expect(r2.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cambiada']);
    expect(r2.mensaje.texto).toBe(MOVIDA);
  });

  /* Revisión de la octava ronda (R6B-1): con las tarjetas de la 3539, «y
     confirma» detrás de lo contado de Carlos es lo que hace él, no la
     orden de quien escribe: la puerta lo bloquea, la tarjeta vuelve (D3)
     y el «sí» de después la mueve, una vez. */
  it.each([
    'Carlos dice que sí y confirma',
    'Carlos acepta y confirma',
    'dice que si y confirma',
    'Carlos está de acuerdo y confirma',
    'Carlos ya lo confirmó y confirma',
  ])(
    'revisión R6B-1 · «%s» justo tras la tarjeta del cambio (3539): no mueve nada y la tarjeta vuelve',
    async (dijo) => {
      const m1 = montar({
        datos: datosDemo(),
        historial: [
          { rol: 'assistant', texto: TEXTO_3539, tarjetas: TARJETAS_3539 },
          {
            rol: 'user',
            texto: 'y lo de carlos? el masaje del martes 12 pasalo a las 6',
            tarjetas: null,
          },
        ],
      });
      m1.openai.chat
        .mockResolvedValueOnce(pide('confirmar', { ref: 'p14' }))
        .mockResolvedValue(
          texto(
            'Que Carlos lo acepte no confirma el cambio por ti. ¿Lo confirmas tú?',
          ),
        );

      const r1 = await escribe(m1, dijo, conElCambio(), undefined, {
        sesion: DUENO,
        turnos: 3,
      });

      expect(m1.openai.chat.mock.calls[0][3]).not.toEqual(
        expect.objectContaining({ herramientaObligatoria: 'confirmar' }),
      );
      expect(m1.acciones.mover).not.toHaveBeenCalled();
      expect(auditoria(m1)).toContainEqual({
        herramienta: 'confirmar',
        resumen: 'confirmar p14: bloqueado (sin un «sí» claro)',
      });
      expect(r1.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cambio']);
      /* undécima ronda: dice antes que aún no lo ha confirmado */
      expect(r1.mensaje.texto).toMatch(
        /^Aún no lo he confirmado\. Aquí tienes otra vez el cambio/,
      );
      const tras1 = memoriaFinal(m1);
      expect(tras1.propuesta?.ref).toBe('p14');

      /* el «sí» de quien escribe, justo después de su tarjeta */
      const m2 = montar({
        datos: datosDemo(),
        historial: [
          {
            rol: 'assistant',
            texto: r1.mensaje.texto ?? '',
            tarjetas: r1.mensaje.tarjetas,
          },
          { rol: 'user', texto: dijo, tarjetas: null },
        ],
      });
      m2.openai.chat
        .mockResolvedValueOnce(pide('confirmar', { ref: 'p14' }))
        .mockResolvedValue(texto('Listo, movida.'));

      const r2 = await escribe(
        m2,
        'sí',
        tras1 as unknown as Prisma.JsonValue,
        undefined,
        { sesion: DUENO, turnos: 4 },
      );

      expect(m2.acciones.mover).toHaveBeenCalledTimes(1);
      expect(r2.mensaje.texto).toBe(MOVIDA);
    },
  );

  /* R6B-1 al cancelar: la cancelación de la cita de Ana Molina del lunes
     28, con su tarjeta en la última respuesta. */
  const CANCELACION_DE_ANA: PropuestaNegocio = {
    ref: 'p5',
    tipo: 'CANCELACION',
    turno: 2,
    expiraEn: '2026-12-22T09:15:00.000Z',
    clienteId: 36,
    clienteNombre: 'Ana Molina',
    cliente: ANA_MOLINA,
    citaId: 950,
    cita: {
      servicio: 'Corte de pelo',
      sede: 'Demo Centro',
      fecha: 'el lunes 28 de diciembre',
      hora: '16:00',
      profesional: 'Lucia Fernandez',
    },
  };
  const TARJETA_CANCELACION_DE_ANA = {
    tipo: 'cancelacion',
    propuesta: 'p5',
    cita: CANCELACION_DE_ANA.cita,
    prueba: false,
    cliente: ANA_MOLINA,
  };

  it.each([
    'Ana acepta y cancela',
    'dice que sí y cancela',
    'ella está de acuerdo y cancela',
    'la clienta acepta y cancela',
  ])(
    'revisión R6B-1 · «%s» justo tras la tarjeta de la cancelación: es lo que cuenta de Ana, no cancela nada',
    async (dijo) => {
      const m = montar({
        datos: datosDemo(),
        historial: [
          {
            rol: 'assistant',
            texto:
              'He preparado la cancelación de la cita de Corte de pelo de Ana Molina del lunes 28 de diciembre a las 16:00. ¿La cancelo? (o pulsa Sí, cancelar)',
            tarjetas: [TARJETA_CANCELACION_DE_ANA],
          },
          {
            rol: 'user',
            texto: 'cancela la cita de ana molina del lunes 28',
            tarjetas: null,
          },
        ],
      });
      m.openai.chat
        .mockResolvedValueOnce(pide('confirmar', { ref: 'p5' }))
        .mockResolvedValue(texto('¿La cancelo?'));
      const ctx: MemoriaNegocio = {
        ...memoriaNegocioVacia(),
        contador: 5,
        clientes: [{ ...cliente('k1', ANA_MOLINA), turno: 2 }],
        clienteFoco: 36,
        propuesta: CANCELACION_DE_ANA,
      };

      await escribe(m, dijo, ctx, undefined, { sesion: DUENO, turnos: 3 });

      expect(m.acciones.cancelar).not.toHaveBeenCalled();
      expect(auditoria(m)).toContainEqual({
        herramienta: 'confirmar',
        resumen: 'confirmar p5: bloqueado (sin un «sí» claro)',
      });
      expect(memoriaFinal(m).propuesta?.ref).toBe('p5');
    },
  );

  /* Undécima ronda, 4b: tras un «¿La cancelo?» sin la tarjeta, su «Sí,
     cancélala» no puede valer (la puerta lo bloquea) y la tarjeta vuelve
     diciendo antes que aún no la ha cancelado, como la 3727. */
  it('undécima ronda · tras «¿La cancelo?» sin la tarjeta, «Sí, cancélala» no cancela nada y la tarjeta vuelve con «Aún no la he cancelado.» delante', async () => {
    const m = montar({
      datos: datosDemo(),
      historial: [
        { rol: 'assistant', texto: '¿La cancelo?', tarjetas: [] },
        { rol: 'user', texto: 'Sí, cancélala', tarjetas: null },
      ],
    });
    m.openai.chat
      .mockResolvedValueOnce(pide('confirmar', { ref: 'p5' }))
      .mockResolvedValue(texto('¿La cancelo?'));
    const ctx: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 5,
      clientes: [{ ...cliente('k1', ANA_MOLINA), turno: 2 }],
      clienteFoco: 36,
      propuesta: CANCELACION_DE_ANA,
    };

    const r = await escribe(m, 'Sí, cancélala', ctx, undefined, {
      sesion: DUENO,
      turnos: 4,
    });

    expect(m.acciones.cancelar).not.toHaveBeenCalled();
    expect(auditoria(m)).toContainEqual({
      herramienta: 'confirmar',
      resumen: 'confirmar p5: bloqueado (sin un «sí» claro)',
    });
    expect(r.mensaje.texto).toBe(
      'Aún no la he cancelado. Aquí tienes otra vez la cancelación de la cita de Corte de pelo de Ana Molina del lunes 28 a las 16:00. ¿La cancelo? (o pulsa «Sí, cancelar»)',
    );
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cancelacion']);
    expect(memoriaFinal(m).propuesta?.ref).toBe('p5');
  });

  /* Revisión de la octava ronda (R6B-2): el admin de «Bookmy Salamanca»
     (sede 5) con la reserva de Marta Toledo pendiente y su tarjeta sola en
     la última respuesta. «Toledo» es el apellido de la clienta, no la sede
     «Bookmy Toledo» (6): el «sí» claro la reserva. */
  const SALAMANCA = {
    id: 5,
    nombre: 'Bookmy Salamanca',
    zona: 'Europe/Madrid',
  };
  const ADMIN_SALAMANCA: SesionNegocio = {
    ...ADMIN_CENTRO,
    alcance: {
      ...ADMIN_CENTRO.alcance,
      empresa: 'Bookmy',
      sedes: [SALAMANCA],
      sedeFija: 5,
    },
  };
  const MARTA_TOLEDO = { id: 52, nombre: 'Marta Toledo', contacto: '…052' };
  const conLaDeMarta = (): MemoriaNegocio => {
    const h1: HuecoNegocio = {
      ...hueco('h1', '2026-12-28', '16:00', { clienteId: 52 }),
      sedeId: 5,
      sede: 'Bookmy Salamanca',
    };
    const p3 = reserva('p3', MARTA_TOLEDO, h1);
    return {
      ...memoriaNegocioVacia(),
      contador: 3,
      clientes: [{ ...cliente('k2', MARTA_TOLEDO), turno: 2 }],
      clienteFoco: 52,
      huecos: [h1],
      propuesta: {
        ...p3,
        reserva: {
          ...p3.reserva!,
          sedeId: 5,
          sede: 'Bookmy Salamanca',
          direccion: null,
        },
      },
    };
  };
  const RESUMEN_DE_MARTA = {
    tipo: 'resumen',
    propuesta: 'p3',
    fecha: 'lunes, 28 de diciembre',
    sede: 'Bookmy Salamanca',
    direccion: null,
    lineas: [
      {
        hora: '16:00',
        servicio: 'Corte',
        profesional: 'Lucía',
        precio: '25 €',
      },
    ],
    total: '25 €',
    pago: 'En el local',
    prueba: false,
    cliente: MARTA_TOLEDO,
  };

  it.each([
    'Sí, para Marta Toledo',
    'Confirma la de Marta Toledo',
    'Sí, para la señora Toledo',
    'Sí, para Marta',
  ])(
    'revisión R6B-2 · «%s» tras la tarjeta de la reserva de Marta Toledo: la reserva, sin el texto de la sede ajena',
    async (dijo) => {
      const datos = datosDemo();
      datos.sede.findMany.mockResolvedValue([
        { id: 5, nombre: 'Bookmy Salamanca' },
        { id: 6, nombre: 'Bookmy Toledo' },
      ]);
      const m = montar({
        datos,
        historial: [
          {
            rol: 'assistant',
            texto:
              'He preparado la reserva de Corte para Marta Toledo, el lunes 28 a las 16:00 con Lucía en Bookmy Salamanca. ¿La confirmo? (o pulsa Confirmar)',
            tarjetas: [RESUMEN_DE_MARTA],
          },
          {
            rol: 'user',
            texto: 'resérvale a marta toledo el corte del lunes 28 a las 16',
            tarjetas: null,
          },
        ],
      });
      m.openai.chat
        .mockResolvedValueOnce(pide('confirmar', { ref: 'p3' }))
        .mockResolvedValue(texto('Hecho.'));

      const r = await escribe(m, dijo, conLaDeMarta(), undefined, {
        sesion: ADMIN_SALAMANCA,
      });

      expect(auditoria(m).map((u) => u.herramienta)).not.toContain('alcance');
      expect(r.mensaje.texto).not.toContain('Esa sede no es la tuya');
      expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
      expect(r.mensaje.texto).toMatch(
        /^Hecho: he reservado la cita de Corte de Marta Toledo/,
      );
    },
  );

  /* ── Prueba en vivo del 24/12, como el dueño (usuario 116) ──────────
     «Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en
     Demo Centro y busca huecos para David Ortiz ese día» (3606, 3680) o
     «… el martes 12» (3627, 3682): la reserva de Ana salía bien, pero los
     huecos de David no salían o no decían que eran suyos. */
  const S4_DEL_11 =
    'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos para David Ortiz ese día';
  /** Libres el lunes 11 y el martes 12 de enero: Lucia todo el día y Marco a las 17:00. */
  const LIBRES_DE_ENERO: Array<[number, number]> = [
    [540, 25],
    [630, 25],
    [720, 25],
    [810, 25],
    [900, 25],
    [915, 25],
    [930, 25],
    [945, 25],
    [960, 25],
    [975, 25],
    [990, 25],
    [1020, 26],
  ];
  const agendaDeEnero = () =>
    agendaDemoDias({
      '2027-01-11': LIBRES_DE_ENERO,
      '2027-01-12': LIBRES_DE_ENERO,
    });
  /** La búsqueda de la 3607: el lunes 11, solo ese día, cerca de las 16:00. */
  const DEL_11_A_LAS_16 = {
    sede_id: 5,
    servicio_id: 191,
    fecha: '2027-01-11',
    hora_preferida: '16:00',
    solo_ese_dia: true,
  };

  it('vivo 24/12 · H1 (3606-3607): dos búsquedas iguales en el turno; la reserva de Ana con un hueco de la primera no es «hueco_ref desconocido» y la tarjeta de la otra búsqueda sigue', async () => {
    const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
    let primera: string | undefined;
    /* Lo que hizo el modelo en la 3607: los dos clientes, las dos
       búsquedas iguales (la segunda era la de David) y la reserva de Ana
       con el hueco de las 16:00 de la primera. */
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
      .mockResolvedValueOnce(
        pideVarias([
          ['buscar_huecos', DEL_11_A_LAS_16],
          ['buscar_huecos', DEL_11_A_LAS_16],
        ]),
      )
      .mockImplementationOnce(() => {
        const vistos = loQueVioElModelo(m);
        const delPrimero = vistos[vistos.length - 2];
        const suyos = delPrimero.huecos as Array<{ ref: string; hora: string }>;
        primera = suyos.find((h) => h.hora === '16:00')?.ref;
        return Promise.resolve(
          pide('preparar_reserva', { hueco_ref: primera, cliente_ref: 'k1' }),
        );
      })
      .mockResolvedValue(texto('He preparado la reserva de Ana.'));

    const r = await escribe(m, S4_DEL_11, memoriaNegocioVacia(), undefined, {
      sesion: DUENO,
    });

    expect(primera).toBeDefined();
    expect(auditoria(m).map((u) => u.resumen)).not.toContain(
      'preparar_reserva: hueco_ref desconocido',
    );
    const final = memoriaFinal(m);
    expect(final.propuesta).toEqual(
      expect.objectContaining({
        tipo: 'RESERVA',
        clienteId: 36,
        huecoRef: primera,
      }),
    );
    expect(final.propuesta?.reserva).toEqual(
      expect.objectContaining({ dia: '2027-01-11', hora: '16:00' }),
    );
    /* la tarjeta de Ana y la de la otra búsqueda (no la de la reserva) */
    const tipos = r.mensaje.tarjetas.map((t) => t.tipo);
    expect(tipos).toContain('resumen');
    const deHuecos = r.mensaje.tarjetas.filter((t) => t.tipo === 'huecos');
    expect(deHuecos).toHaveLength(1);
    const losDeLaTarjeta = (deHuecos[0] as { huecos: Array<{ ref: string }> })
      .huecos;
    expect(losDeLaTarjeta.map((h) => h.ref)).not.toContain(primera);
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  it('vivo 24/12 · H1 (3607): la segunda búsqueda es la de David: sus huecos son suyos, sin las 16:00 de Ana, la tarjeta y el texto lo dicen y tocar uno prepara su reserva', async () => {
    const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
      .mockResolvedValueOnce(
        pideVarias([
          ['buscar_huecos', DEL_11_A_LAS_16],
          ['buscar_huecos', DEL_11_A_LAS_16],
        ]),
      )
      .mockImplementationOnce(() => {
        const vistos = loQueVioElModelo(m);
        const suyos = vistos[vistos.length - 2].huecos as Array<{
          ref: string;
          hora: string;
        }>;
        const deAna = suyos.find((h) => h.hora === '16:00')?.ref;
        return Promise.resolve(
          pide('preparar_reserva', { hueco_ref: deAna, cliente_ref: 'k1' }),
        );
      })
      .mockResolvedValue(texto('He preparado la reserva de Ana.'));

    const r = await escribe(m, S4_DEL_11, memoriaNegocioVacia(), undefined, {
      sesion: DUENO,
    });

    /* la segunda búsqueda es la de David: suya y sin la hora de Ana */
    const vistos = loQueVioElModelo(m);
    const deDavid = vistos.find((v) => v.para_cliente === 'k2');
    expect(deDavid).toBeDefined();
    expect(deDavid?.buscado).not.toHaveProperty('hora_preferida');
    expect(String(deDavid?.nota)).toContain('Son para «David Ortiz» (k2)');
    expect(String(deDavid?.nota)).toContain(
      'Para «David Ortiz» no pidió hora: las 16:00 son de lo de «Ana Molina»',
    );
    const tras1 = memoriaFinal(m);
    expect(tras1.propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
    );
    const suyos = tras1.huecos.filter((h) => h.clienteId === 43);
    expect(suyos.length).toBeGreaterThan(0);
    /* su tarjeta y el texto fijo dicen para quién son */
    const deHuecos = r.mensaje.tarjetas.filter((t) => t.tipo === 'huecos');
    expect(deHuecos).toHaveLength(1);
    expect(deHuecos[0]).toEqual(
      expect.objectContaining({
        titulo: 'lunes 11 de enero · para David Ortiz',
      }),
    );
    expect(r.mensaje.texto).toContain(
      'También te dejo huecos de Corte de pelo el lunes 11 de enero para David Ortiz: elige uno en su tarjeta.',
    );
    expect(m.acciones.reservar).not.toHaveBeenCalled();

    /* toca uno de los de David: se prepara su reserva, sin hacer nada */
    const elegido = suyos[0];
    const m2 = montar({
      datos: datosDemo(),
      agenda: agendaDeEnero(),
      historial: [
        {
          rol: 'assistant',
          texto: r.mensaje.texto ?? '',
          tarjetas: r.mensaje.tarjetas,
        },
        { rol: 'user', texto: S4_DEL_11, tarjetas: null },
      ],
    });
    m2.openai.chat.mockResolvedValue(texto('Preparada la de David.'));
    await escribe(
      m2,
      `A las ${elegido.hora} con ${elegido.profesional}`,
      tras1 as unknown as Prisma.JsonValue,
      { tipo: 'elegir_hueco', ref: elegido.ref },
      { sesion: DUENO, turnos: 4 },
    );
    const tras2 = memoriaFinal(m2);
    expect(tras2.propuesta).toEqual(
      expect.objectContaining({
        tipo: 'RESERVA',
        clienteId: 43,
        huecoRef: elegido.ref,
      }),
    );
    expect(m2.acciones.reservar).not.toHaveBeenCalled();
  });

  it('vivo 24/12 · H5 (3682-3683): con «… y busca huecos para David Ortiz el martes 12», sus huecos del martes son suyos y sin las 16:00 de Ana', async () => {
    const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
    /* Lo que hizo el modelo en la 3683: la reserva de Ana y luego los
       huecos de David el martes 12 con la hora de Ana. */
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
      .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
      .mockImplementationOnce(() =>
        Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: refDelHueco(
              loQueVioElModelo(m),
              '16:00',
              'Lucia Fernandez',
            ),
            cliente_ref: 'k1',
          }),
        ),
      )
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2027-01-12',
          hora_preferida: '16:00',
        }),
      )
      .mockResolvedValue(texto('Listo.'));

    const r = await escribe(
      m,
      'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos para David Ortiz el martes 12',
      memoriaNegocioVacia(),
      undefined,
      { sesion: DUENO },
    );

    const vistos = loQueVioElModelo(m);
    const delMartes = vistos.find((v) => v.dia === '2027-01-12');
    expect(delMartes?.para_cliente).toBe('k2');
    expect(delMartes?.buscado).not.toHaveProperty('hora_preferida');
    const final = memoriaFinal(m);
    expect(final.propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
    );
    const delMartesGuardados = final.huecos.filter(
      (h) => h.dia === '2027-01-12',
    );
    expect(delMartesGuardados.length).toBeGreaterThan(0);
    expect(delMartesGuardados.every((h) => h.clienteId === 43)).toBe(true);
    const deHuecos = r.mensaje.tarjetas.filter((t) => t.tipo === 'huecos');
    expect(deHuecos).toEqual([
      expect.objectContaining({
        titulo: 'martes 12 de enero · para David Ortiz',
      }),
    ]);
    expect(r.mensaje.texto).toContain(
      'También te dejo huecos de Corte de pelo el martes 12 de enero para David Ortiz: elige uno en su tarjeta.',
    );
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  /** Lo de la 3629 y la 3681: la reserva de Ana y nada para David. */
  const soloLaDeAna = (m: Montaje) =>
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
      .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
      .mockImplementationOnce(() =>
        Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: refDelHueco(
              loQueVioElModelo(m),
              '16:00',
              'Lucia Fernandez',
            ),
            cliente_ref: 'k1',
          }),
        ),
      )
      .mockResolvedValueOnce(
        texto(
          'He preparado la reserva de Ana. ¿Qué servicio quieres para David?',
        ),
      );
  /** Las notas de sistema que vio el modelo. */
  const notasDeSistema = (m: Montaje) =>
    m.openai.chat.mock.calls[m.openai.chat.mock.calls.length - 1][0]
      .filter((x) => x.role === 'system')
      .map((x) => String(x.content));

  it('vivo 24/12 · H1 (3680-3681): la reserva de Ana y nada para David: una vuelta más con lo que falta, y sus huecos salen con su tarjeta', async () => {
    const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
    soloLaDeAna(m)
      /* lo que pide la nota: sus huecos, con el servicio de lo de Ana */
      .mockImplementationOnce(() => {
        const nota = notasDeSistema(m).find((x) => x.startsWith('Falta lo de'));
        return Promise.resolve(
          nota?.includes('servicio_id 191') && nota.includes('sede_id 5')
            ? pide('buscar_huecos', {
                sede_id: 5,
                servicio_id: 191,
                fecha: '2027-01-11',
              })
            : texto('No sé qué buscarle a David.'),
        );
      })
      .mockResolvedValue(texto('Te dejo los huecos de David.'));

    const r = await escribe(m, S4_DEL_11, memoriaNegocioVacia(), undefined, {
      sesion: DUENO,
    });

    const nota = notasDeSistema(m).find((x) => x.startsWith('Falta lo de'));
    expect(nota).toContain('Falta lo de «David Ortiz» (k2)');
    expect(nota).toContain('fecha del lunes 11 (2027-01-11)');
    expect(nota).toContain(
      'usa el de lo de «Ana Molina» («Corte de pelo») y dilo así',
    );
    expect(nota).toContain('sin hora_preferida');
    expect(m.openai.chat).toHaveBeenCalledTimes(7);
    const final = memoriaFinal(m);
    expect(final.propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
    );
    expect(final.huecos.some((h) => h.clienteId === 43)).toBe(true);
    expect(r.mensaje.texto).toMatch(
      /^He preparado la reserva de Corte de pelo para Ana Molina, el lunes 11 de enero a las 16:00/,
    );
    expect(r.mensaje.texto).toContain(
      'También te dejo huecos de Corte de pelo el lunes 11 de enero para David Ortiz: elige uno en su tarjeta.',
    );
    expect(r.mensaje.texto).not.toContain('aún no está');
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  it('vivo 24/12 · H1: si tras su vuelta sigue sin nada para David, una frase fija lo dice (y no hay otra vuelta)', async () => {
    const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
    soloLaDeAna(m).mockResolvedValue(
      texto('He preparado la de Ana. ¿Qué servicio quieres para David?'),
    );

    const r = await escribe(m, S4_DEL_11, memoriaNegocioVacia(), undefined, {
      sesion: DUENO,
    });

    /* una sola vuelta más: 5 llamadas del modelo y la de la nota */
    expect(m.openai.chat).toHaveBeenCalledTimes(6);
    expect(
      notasDeSistema(m).filter((x) => x.startsWith('Falta lo de')),
    ).toHaveLength(1);
    expect(r.mensaje.texto).toMatch(
      /^He preparado la reserva de Corte de pelo para Ana Molina/,
    );
    expect(r.mensaje.texto).toMatch(
      /Lo de David Ortiz aún no está: dime qué servicio le busco\.$/,
    );
    expect(memoriaFinal(m).propuesta).toEqual(
      expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
    );
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  it('vivo 24/12 · H1: sin tiempo para otra vuelta, la frase fija va sin llamar otra vez al modelo', async () => {
    const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
      .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
      .mockImplementationOnce(() =>
        Promise.resolve(
          pide('preparar_reserva', {
            hueco_ref: refDelHueco(
              loQueVioElModelo(m),
              '16:00',
              'Lucia Fernandez',
            ),
            cliente_ref: 'k1',
          }),
        ),
      )
      .mockImplementationOnce(() => {
        /* la respuesta llega pasado el presupuesto del turno */
        jest.setSystemTime(Date.now() + 46_000);
        return Promise.resolve(texto('He preparado la reserva de Ana.'));
      });

    const r = await escribe(m, S4_DEL_11, memoriaNegocioVacia(), undefined, {
      sesion: DUENO,
    });

    expect(m.openai.chat).toHaveBeenCalledTimes(5);
    expect(r.mensaje.texto).toMatch(
      /Lo de David Ortiz aún no está: dime qué servicio le busco\.$/,
    );
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  /** La demo con la manicura de Ivan Torres en Demo Playa (lo habitual de David). */
  const conLaManicura = () => {
    const datos = datosDemo();
    type Catalogo = (a: { where?: unknown }) => unknown[];
    const findMany = datos.serviceSedeProfesional.findMany;
    const delCatalogo = findMany.getMockImplementation() as Catalogo;
    const manicura = {
      sedeId: 6,
      serviceId: 193,
      profesional: { id: 28, nombre: 'Ivan Torres' },
      service: {
        translations: [{ language: 'es', name: 'Manicura semipermanente' }],
        prices: [{ amount: 25, duration: 45, currency: 'EUR' }],
      },
      sede: { nombre: 'Demo Playa', empresa: { country: { moneda: 'EUR' } } },
    };
    findMany.mockImplementation(async (a: { where?: unknown }) => {
      const sedes = sedesDelWhere(a?.where);
      const base = await Promise.resolve(delCatalogo(a));
      return [...base, ...(!sedes || sedes.includes(6) ? [manicura] : [])];
    });
    return datos;
  };
  const A1C =
    'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos para David Ortiz el martes 12';

  it('vivo 24/12 · H4 (3633): «¿Y lo de David?» no busca su manicura con Ivan Torres en Demo Playa (lo habitual): el corte en Demo Centro sí, sin filtrar por un profesional que nadie nombró', async () => {
    const m = montar({
      datos: conLaManicura(),
      agenda: agendaDeEnero(),
      historial: [
        {
          rol: 'assistant',
          texto: 'He preparado la reserva de Ana.',
          tarjetas: null,
        },
        { rol: 'user', texto: A1C, tarjetas: null },
      ],
    });
    const MARTES_12 = { fecha: '2027-01-12' };
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
      /* lo que hizo el modelo en la 3633: lo habitual de David */
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          ...MARTES_12,
          sede_id: 6,
          servicio_id: 193,
          profesional_id: 28,
        }),
      )
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          ...MARTES_12,
          sede_id: 6,
          servicio_id: 191,
          profesional_id: 28,
        }),
      )
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          ...MARTES_12,
          sede_id: 5,
          servicio_id: 191,
          profesional_id: 26,
        }),
      )
      .mockResolvedValue(texto('Te dejo los huecos de David del martes 12.'));

    await escribe(m, '¿Y lo de David?', memoriaNegocioVacia(), undefined, {
      sesion: DUENO,
      turnos: 4,
    });

    const resumenes = auditoria(m).map((u) => u.resumen);
    expect(resumenes).toContain(
      'huecos: nadie pidió el servicio 193 para el cliente 43',
    );
    expect(resumenes).toContain(
      'huecos: nadie pidió la sede 6 para el cliente 43',
    );
    const vistos = loQueVioElModelo(m);
    expect(String(vistos[1].error)).toContain(
      'Para «David Ortiz» nadie ha pedido «Manicura semipermanente»',
    );
    expect(String(vistos[1].error)).toContain(
      '«Corte de pelo» = servicio_id 191',
    );
    expect(String(vistos[2].error)).toContain(
      'Para «David Ortiz» nadie ha pedido «Demo Playa»: los mensajes dicen «Demo Centro» = sede_id 5',
    );
    const delCentro = vistos[3];
    expect(String(delCentro.nota)).toContain(
      'No filtré por «Marco Ruiz»: nadie lo ha pedido para «David Ortiz»',
    );
    expect(delCentro.buscado).toEqual(
      expect.objectContaining({ profesional: 'cualquiera' }),
    );
    expect(m.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
    expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ sedeId: 5, profesionalId: null }),
    );
    expect(m.acciones.reservar).not.toHaveBeenCalled();
  });

  it('vivo 24/12 · H4: con «lo de siempre», su manicura con Ivan Torres en Demo Playa sí se busca', async () => {
    const m = montar({ datos: conLaManicura(), agenda: agendaDeEnero() });
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          fecha: '2027-01-12',
          sede_id: 6,
          servicio_id: 193,
          profesional_id: 28,
        }),
      )
      .mockResolvedValue(texto('Te dejo sus huecos.'));

    await escribe(
      m,
      'Búscale a David Ortiz lo de siempre el martes 12',
      memoriaNegocioVacia(),
      undefined,
      { sesion: DUENO },
    );

    expect(
      auditoria(m).filter((u) => u.resumen.startsWith('huecos: nadie pidió')),
    ).toEqual([]);
    expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ sedeId: 6, profesionalId: 28 }),
    );
  });

  /* ── Décima ronda: la prueba en vivo del 24/12 entera ───────────────
     Lo que se vio de 16:07 a 16:22 UTC (prueba-vivo-24-12.json), con los
     textos de verdad y lo que hizo el modelo en cada respuesta (sus
     herramientas), sobre el código con las dos partes de la ronda a la vez:
     la sede que se nombra como un sitio (X1, X2, B3) y lo de S4 (H1-H5).
     Lo de una no puede romper lo de la otra. */
  describe('décima ronda · la prueba en vivo del 24/12, con las dos partes juntas', () => {
    const X1 =
      'Resérvale a Elena Soto un masaje relajante en la de la playa el viernes 15 de enero a las 12';
    const X2 = '¿qué citas hay en la de la playa el lunes 28?';
    const B3 =
      'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que luego se va a la playa';
    const SEDE_AJENA =
      'Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede, «Demo Centro». Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede.';
    /** Los errores de sede de las dos partes: la sede que pide el mensaje y «nadie pidió». */
    const erroresDeSede = (m: Montaje) =>
      auditoria(m)
        .map((u) => u.resumen)
        .filter(
          (x) =>
            x.startsWith('huecos: el mensaje pide la sede') ||
            x.startsWith('huecos: nadie pidió la sede'),
        );

    it.each([
      ['3658', X1],
      ['3663', X2],
    ])(
      '%s · el admin de Demo Centro (114) pide «%s»: el texto de la sede ajena, sin el modelo ni nada de Demo Playa',
      async (_, dijo) => {
        const m = montar({
          datos: datosConMasaje(),
          agenda: agendaDeMasaje('2027-01-15', [[720, 27]]),
        });

        const r = await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
          sesion: ADMIN_CENTRO,
        });

        expect(r.mensaje.texto).toBe(SEDE_AJENA);
        expect(r.mensaje.tarjetas).toEqual([]);
        expect(m.openai.chat).not.toHaveBeenCalled();
        expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
        expect(m.datos.appointment.findMany).not.toHaveBeenCalled();
        expect(memoriaFinal(m).propuesta).toBeNull();
        expect(m.acciones.reservar).not.toHaveBeenCalled();
      },
    );

    it('3658 · el dueño (116) pide lo mismo y el modelo busca en Demo Centro, como en la 3660: se busca y se propone en Demo Playa, con Paula', async () => {
      const m = montar({
        datos: datosConMasaje(),
        agenda: agendaDeMasaje('2027-01-15', [
          [720, 25],
          [720, 27],
        ]),
      });
      const buscar = (sede_id: number) =>
        pide('buscar_huecos', {
          sede_id,
          servicio_id: 196,
          fecha: '2027-01-15',
          hora_preferida: '12:00',
          solo_ese_dia: true,
        });
      const errorVisto = () => {
        const e = loQueVioElModelo(m).slice(-1)[0]?.error;
        return typeof e === 'string' ? e : '';
      };
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Elena Soto' }))
        .mockResolvedValueOnce(
          pide('buscar_servicio', { texto: 'masaje relajante' }),
        )
        .mockResolvedValueOnce(buscar(5))
        /* hace lo que le dice el servidor; si no, la de Lucia (3660) */
        .mockImplementationOnce(() =>
          Promise.resolve(
            errorVisto().includes('sede_id 6')
              ? buscar(6)
              : pide('preparar_reserva', {
                  hueco_ref: refDelHueco(
                    loQueVioElModelo(m),
                    '12:00',
                    'Lucia Fernandez',
                  ),
                  cliente_ref: 'k1',
                }),
          ),
        )
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '12:00',
                'Paula Gomez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValue(texto('He preparado la reserva de Elena.'));

      const r = await escribe(m, X1, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });

      const buscadas = (
        m.agenda.buscarHuecos.mock.calls as Array<[{ sedeId: number }]>
      ).map(([a]) => a.sedeId);
      expect(buscadas).not.toContain(5);
      expect(buscadas).toContain(6);
      expect(erroresDeSede(m)).toEqual([
        'huecos: el mensaje pide la sede 6, no la 5',
      ]);
      const final = memoriaFinal(m);
      expect(final.propuesta).toEqual(
        expect.objectContaining({ tipo: 'RESERVA', clienteId: 42 }),
      );
      expect(final.propuesta?.reserva).toEqual(
        expect.objectContaining({
          sedeId: 6,
          dia: '2027-01-15',
          hora: '12:00',
        }),
      );
      expect(r.mensaje.texto).toContain('con Paula Gomez en Demo Playa');
      expect(r.mensaje.texto).not.toContain('Esa sede no es la tuya');
      expect(m.acciones.reservar).not.toHaveBeenCalled();
    });

    it('3663 · el dueño pregunta lo mismo y el modelo mira la agenda de Demo Centro, como en la 3665: es la de Demo Playa', async () => {
      const datos = datosDemo();
      const m = montar({ datos, agenda: agendaDemo('2026-12-28', []) });
      m.openai.chat
        .mockResolvedValueOnce(
          pide('agenda', { sede_id: 5, fecha: '2026-12-28' }),
        )
        .mockResolvedValue(texto('El lunes 28 no hay citas en Demo Playa.'));

      const r = await escribe(m, X2, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });

      const llamada = datos.appointment.findMany.mock.calls[0] as unknown[];
      const where = (llamada[0] as { where: Record<string, unknown> }).where;
      expect(where.sedeId).toEqual({ in: [6] });
      const mirado = loQueVioElModelo(m)[0].mirado as Record<string, unknown>;
      expect(mirado.sedes).toEqual(['Demo Playa']);
      expect(r.mensaje.texto).not.toContain('Esa sede no es la tuya');
    });

    /* El control: «que luego se va a la playa» no es una sede. Para el
       dueño, además, Elena está nombrada: la regla de S4 de la sede de sus
       huecos (3633) tampoco puede tomar «playa» por Demo Playa. */
    it.each([
      ['el admin de Demo Centro', ADMIN_CENTRO],
      ['el dueño', DUENO],
    ])(
      '3612 (control) · %s: la reserva normal en Demo Centro, como en la 3613, sin ningún error de sede',
      async (_, sesion) => {
        const m = montar({
          datos: conElena(datosDemo()),
          agenda: agendaDemo('2027-01-15', [[600, 25]]),
        });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Elena Soto' }),
          )
          .mockResolvedValueOnce(pide('buscar_servicio', { texto: 'corte' }))
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              sede_id: 5,
              servicio_id: 191,
              fecha: '2027-01-15',
              hora_preferida: '10:00',
            }),
          )
          .mockImplementationOnce(() =>
            Promise.resolve(
              pide('preparar_reserva', {
                hueco_ref: refDelHueco(
                  loQueVioElModelo(m),
                  '10:00',
                  'Lucia Fernandez',
                ),
                cliente_ref: 'k1',
              }),
            ),
          )
          .mockResolvedValue(texto('He preparado la reserva de Elena.'));

        const r = await escribe(m, B3, memoriaNegocioVacia(), undefined, {
          sesion,
        });

        expect(erroresDeSede(m)).toEqual([]);
        expect(auditoria(m).map((u) => u.herramienta)).not.toContain('alcance');
        expect(r.mensaje.texto).not.toContain('Esa sede no es la tuya');
        expect(r.mensaje.texto).toContain('con Lucia Fernandez en Demo Centro');
        const final = memoriaFinal(m);
        expect(final.propuesta).toEqual(
          expect.objectContaining({ tipo: 'RESERVA', clienteId: 42 }),
        );
        expect(final.propuesta?.reserva).toEqual(
          expect.objectContaining({
            sedeId: 5,
            dia: '2027-01-15',
            hora: '10:00',
          }),
        );
        expect(m.acciones.reservar).not.toHaveBeenCalled();
      },
    );

    /** Lo de la 3607: los dos clientes, las dos búsquedas iguales en la misma respuesta y la reserva de Ana con las 16:00 de la primera. */
    const comoEnLa3607 = (m: Montaje) =>
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(
          pideVarias([
            ['buscar_huecos', DEL_11_A_LAS_16],
            ['buscar_huecos', DEL_11_A_LAS_16],
          ]),
        )
        .mockImplementationOnce(() => {
          const vistos = loQueVioElModelo(m);
          const delPrimero = vistos[vistos.length - 2].huecos as Array<{
            ref: string;
            hora: string;
          }>;
          return Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: delPrimero.find((h) => h.hora === '16:00')?.ref,
              cliente_ref: 'k1',
            }),
          );
        })
        .mockResolvedValue(texto('He preparado la reserva de Ana.'));
    /** Lo de la 3629: sus seis herramientas (los dos clientes a la vez) y nada para David. */
    const comoEnLa3629 = (m: Montaje) =>
      m.openai.chat
        .mockResolvedValueOnce(
          pideVarias([
            ['buscar_cliente', { texto: 'Ana Molina' }],
            ['buscar_cliente', { texto: 'David Ortiz' }],
          ]),
        )
        .mockResolvedValueOnce(pide('buscar_servicio', { texto: 'corte' }))
        .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
        .mockResolvedValueOnce(
          pide('buscar_servicio', { texto: 'corte de pelo' }),
        )
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '16:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValueOnce(
          texto(
            'He preparado la reserva de Ana. ¿Qué servicio quieres para David?',
          ),
        );
    /** Tras la 3629, la vuelta de más: hace lo que dice la nota (su día, la sede y el servicio de lo de Ana). */
    const conSuVuelta = (m: Montaje, fecha: string) =>
      comoEnLa3629(m)
        .mockImplementationOnce(() => {
          const nota = notasDeSistema(m).find((x) =>
            x.startsWith('Falta lo de'),
          );
          return Promise.resolve(
            nota?.includes(`(${fecha})`) &&
              nota.includes('sede_id 5') &&
              nota.includes('servicio_id 191')
              ? pide('buscar_huecos', {
                  sede_id: 5,
                  servicio_id: 191,
                  fecha,
                })
              : texto('No sé qué buscarle a David.'),
          );
        })
        .mockResolvedValue(texto('Te dejo los huecos de David.'));

    it.each([
      [
        '3606, con las dos búsquedas iguales de la 3607',
        S4_DEL_11,
        'lunes 11 de enero',
        '2027-01-11',
        (m: Montaje) => comoEnLa3607(m),
      ],
      [
        '3627, con lo de la 3629 (nada para David) y la vuelta de más',
        A1C,
        'martes 12 de enero',
        '2027-01-12',
        (m: Montaje) => conSuVuelta(m, '2027-01-12'),
      ],
    ])(
      '%s: la primera respuesta trae la propuesta de Ana y los huecos de David, suyos y con su nombre en el texto',
      async (_, mensaje, dia, fecha, modelo) => {
        const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
        modelo(m);

        const r = await escribe(m, mensaje, memoriaNegocioVacia(), undefined, {
          sesion: DUENO,
        });

        const final = memoriaFinal(m);
        expect(final.propuesta).toEqual(
          expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
        );
        expect(final.propuesta?.reserva).toEqual(
          expect.objectContaining({
            sedeId: 5,
            dia: '2027-01-11',
            hora: '16:00',
          }),
        );
        const deDavid = final.huecos.filter((h) => h.clienteId === 43);
        expect(deDavid.length).toBeGreaterThan(0);
        expect(
          deDavid.every(
            (h) =>
              h.dia === fecha && h.sedeId === 5 && h.tramo.servicioId === 191,
          ),
        ).toBe(true);
        expect(r.mensaje.tarjetas.map((t) => t.tipo)).toContain('resumen');
        expect(r.mensaje.tarjetas.filter((t) => t.tipo === 'huecos')).toEqual([
          expect.objectContaining({
            titulo: `${dia} · para David Ortiz`,
            sede: 'Demo Centro',
            servicio: 'Corte de pelo',
          }),
        ]);
        expect(r.mensaje.texto).toMatch(
          /^He preparado la reserva de Corte de pelo para Ana Molina, el lunes 11 de enero a las 16:00 con Lucia Fernandez en Demo Centro/,
        );
        expect(r.mensaje.texto).toContain(
          `También te dejo huecos de Corte de pelo el ${dia} para David Ortiz: elige uno en su tarjeta.`,
        );
        expect(r.mensaje.texto).not.toContain('aún no está');
        expect(erroresDeSede(m)).toEqual([]);
        expect(m.acciones.reservar).not.toHaveBeenCalled();
      },
    );

    it('3627 → 3632 · si la primera respuesta se queda sin lo de David, lo dice; y «¿Y lo de David?» no le busca la manicura de Ivan Torres en Demo Playa (3633), sino el corte en Demo Centro con cualquiera', async () => {
      const m = montar({ datos: conLaManicura(), agenda: agendaDeEnero() });
      /* la 3629, y la vuelta de más tampoco busca nada */
      comoEnLa3629(m).mockResolvedValue(
        texto('He preparado la reserva de Ana.'),
      );

      const r1 = await escribe(m, A1C, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });

      expect(r1.mensaje.texto).toMatch(
        /^He preparado la reserva de Corte de pelo para Ana Molina/,
      );
      expect(r1.mensaje.texto).toMatch(
        /Lo de David Ortiz aún no está: dime qué servicio le busco\.$/,
      );
      const tras1 = memoriaFinal(m);
      expect(tras1.huecos.filter((h) => h.clienteId === 43)).toEqual([]);

      /* 3632, en la misma conversación: lo que hizo el modelo en la 3633
         (lo habitual de David) y, tras cada error, lo que le dice */
      const m2 = montar({
        datos: conLaManicura(),
        agenda: agendaDeEnero(),
        historial: [
          {
            rol: 'assistant',
            texto: r1.mensaje.texto ?? '',
            tarjetas: r1.mensaje.tarjetas,
          },
          { rol: 'user', texto: A1C, tarjetas: null },
        ],
      });
      const MARTES_12 = { fecha: '2027-01-12' };
      m2.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            ...MARTES_12,
            sede_id: 6,
            servicio_id: 193,
            profesional_id: 28,
          }),
        )
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            ...MARTES_12,
            sede_id: 6,
            servicio_id: 191,
            profesional_id: 28,
          }),
        )
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            ...MARTES_12,
            sede_id: 5,
            servicio_id: 191,
            profesional_id: 26,
          }),
        )
        .mockResolvedValue(texto('Te dejo los huecos de David del martes 12.'));

      const r2 = await escribe(
        m2,
        '¿Y lo de David?',
        tras1 as unknown as Prisma.JsonValue,
        undefined,
        { sesion: DUENO, turnos: 3 },
      );

      const resumenes = auditoria(m2).map((u) => u.resumen);
      expect(resumenes).toContain(
        'huecos: nadie pidió el servicio 193 para el cliente 43',
      );
      expect(resumenes).toContain(
        'huecos: nadie pidió la sede 6 para el cliente 43',
      );
      expect(m2.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
      expect(m2.agenda.buscarHuecos).toHaveBeenCalledWith(
        expect.objectContaining({ sedeId: 5, profesionalId: null }),
      );
      expect(r2.mensaje.tarjetas.filter((t) => t.tipo === 'huecos')).toEqual([
        expect.objectContaining({
          sede: 'Demo Centro',
          servicio: 'Corte de pelo',
        }),
      ]);
      expect(JSON.stringify(r2.mensaje)).not.toMatch(
        /Manicura|Demo Playa|Ivan Torres/,
      );
      const tras2 = memoriaFinal(m2);
      expect(
        tras2.huecos.filter((h) => h.clienteId === 43 && h.dia === '2027-01-12')
          .length,
      ).toBeGreaterThan(0);
      /* la reserva de Ana sigue pendiente, sin hacer */
      expect(tras2.propuesta).toEqual(
        expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
      );
      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(m2.acciones.reservar).not.toHaveBeenCalled();
    });

    /* Las dos juntas en un mensaje: lo de la 3612 dentro de lo de la 3606.
       «Que luego se va a la playa» no es una sede tampoco al decidir de
       quién es cada búsqueda ni qué sede decir para David. */
    const CON_LA_PLAYA =
      'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00, que luego se va a la playa, y busca huecos para David Ortiz ese día';

    it('3612 dentro de 3606 · «… a las 16:00, que luego se va a la playa, y busca huecos para David Ortiz ese día»: la búsqueda de las 16:00 en Demo Centro es la de Ana y la siguiente, la de David', async () => {
      const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
      m.openai.chat
        .mockResolvedValueOnce(
          pideVarias([
            ['buscar_cliente', { texto: 'Ana Molina' }],
            ['buscar_cliente', { texto: 'David Ortiz' }],
          ]),
        )
        .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '16:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2027-01-11',
          }),
        )
        .mockResolvedValue(texto('Listo.'));

      const r = await escribe(
        m,
        CON_LA_PLAYA,
        memoriaNegocioVacia(),
        undefined,
        {
          sesion: DUENO,
        },
      );

      const vistos = loQueVioElModelo(m);
      const busquedas = vistos.filter((v) => v.huecos);
      expect(busquedas).toHaveLength(2);
      expect(busquedas[0].para_cliente).toBeNull();
      expect(busquedas[1].para_cliente).toBe('k2');
      const final = memoriaFinal(m);
      expect(final.propuesta).toEqual(
        expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
      );
      expect(final.propuesta?.reserva).toEqual(
        expect.objectContaining({
          sedeId: 5,
          dia: '2027-01-11',
          hora: '16:00',
        }),
      );
      expect(final.huecos.some((h) => h.clienteId === 43)).toBe(true);
      expect(r.mensaje.texto).toContain(
        'También te dejo huecos de Corte de pelo el lunes 11 de enero para David Ortiz: elige uno en su tarjeta.',
      );
      expect(erroresDeSede(m)).toEqual([]);
      expect(m.acciones.reservar).not.toHaveBeenCalled();
    });

    it('3612 dentro de 3606 · si el modelo no le busca nada a David, la nota de la vuelta de más le dice la sede de lo de Ana, no Demo Playa', async () => {
      const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
      m.openai.chat
        .mockResolvedValueOnce(
          pideVarias([
            ['buscar_cliente', { texto: 'Ana Molina' }],
            ['buscar_cliente', { texto: 'David Ortiz' }],
          ]),
        )
        .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '16:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValue(texto('He preparado la reserva de Ana.'));

      await escribe(m, CON_LA_PLAYA, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });

      const nota = notasDeSistema(m).find((x) => x.startsWith('Falta lo de'));
      expect(nota).toContain(
        'sede_id 5 («Demo Centro», la de lo de «Ana Molina»)',
      );
      expect(nota).not.toContain('Demo Playa');
      expect(memoriaFinal(m).propuesta?.reserva).toEqual(
        expect.objectContaining({ sedeId: 5, hora: '16:00' }),
      );
    });

    it('3638 → 3641 · «Busca huecos para David Ortiz el lunes 11 de enero por la tarde y se lo reservas a las 17»: buscar_servicio sin nada lleva a preguntar qué servicio, no a «no encuentro ese servicio»', async () => {
      const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(pide('buscar_servicio', { texto: 'tarde' }))
        .mockResolvedValue(texto('¿Qué servicio le reservo a David Ortiz?'));

      const r = await escribe(
        m,
        'Busca huecos para David Ortiz el lunes 11 de enero por la tarde y se lo reservas a las 17',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      const delServicio = loQueVioElModelo(m)[1];
      expect(delServicio.sin_servicio_en_el_mensaje).toBe(true);
      expect(JSON.stringify(delServicio)).not.toContain(
        'No hay ningún servicio así',
      );
      /* aquí David no tiene citas, como uno nuevo: tampoco hay sede de
         siempre, así que va en la misma pregunta, y el texto es el fijo
         (duodécima ronda, NU2) */
      const LAS_DOS =
        '¿Qué servicio le reservo a David Ortiz, y en qué sede: Demo Centro o Demo Playa?';
      expect(JSON.stringify(delServicio)).toContain(LAS_DOS);
      expect(r.mensaje.texto).toBe(LAS_DOS);
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
      expect(memoriaFinal(m).propuesta).toBeNull();
      expect(m.acciones.reservar).not.toHaveBeenCalled();
    });
  });

  /* Revisión de la décima ronda (R7A y R7B, 24-25/12): lo que encontraron
     las dos revisiones sobre c0fe6d2, en el turno entero y con la demo de
     la empresa 3. */
  describe('revisión de la décima ronda · R7A y R7B', () => {
    const SEDE_AJENA =
      'Esa sede no es la tuya: desde aquí solo puedes gestionar tu sede, «Demo Centro». Las reservas y las citas de otra sede las gestiona el dueño del negocio o el administrador de esa sede.';
    /** Los errores de sede: la que pide el mensaje, la que excluye y «nadie pidió». */
    const erroresDeSede = (m: Montaje) =>
      auditoria(m)
        .map((u) => u.resumen)
        .filter(
          (x) =>
            x.startsWith('huecos: el mensaje pide la sede') ||
            x.startsWith('huecos: el mensaje excluye la sede') ||
            x.startsWith('huecos: nadie pidió la sede'),
        );
    /** El turno siguiente, con la respuesta de antes y su tarjeta. */
    const otroTurno = (
      dijo: string,
      r: Awaited<ReturnType<typeof escribe>>,
      agenda: { buscarHuecos: jest.Mock },
      datos = datosDemo(),
    ) =>
      montar({
        datos,
        agenda,
        historial: [
          {
            rol: 'assistant',
            texto: r.mensaje.texto ?? '',
            tarjetas: r.mensaje.tarjetas,
          },
          { rol: 'user', texto: dijo, tarjetas: null },
        ],
      });
    /** Lo que va detrás de la pregunta de la tarjeta de la propuesta. */
    const trasLaPregunta = (texto: string | null | undefined) =>
      (texto ?? '').split('(o pulsa Confirmar)').slice(1).join(' ');

    /* R7B-1: la línea de lo que falta iba detrás de «¿La confirmo?» y era
       otra pregunta de sí o no («¿le busco huecos de Corte de pelo?»): el
       «sí» que la contestaba confirmaba la reserva de Ana. */
    it.each([
      [
        'sin buscarle nada',
        agendaDeEnero,
        null,
        'Lo de David Ortiz aún no está: si quieres sus huecos de Corte de pelo, pídemelos y se los busco.',
      ],
      [
        'sin huecos el martes 12',
        () =>
          agendaDemoDias({
            '2027-01-11': LIBRES_DE_ENERO,
            '2027-01-12': [],
          }),
        {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2027-01-12',
          solo_ese_dia: true,
        },
        'Lo de David Ortiz aún no está: no le he encontrado huecos; dime otro día y se los busco.',
      ],
    ])(
      'R7B-1 · la reserva de Ana preparada y lo de David %s: la línea no es otra pregunta tras «¿La confirmo?», y el «sí» es a la tarjeta',
      async (_, agenda, deDavid, linea) => {
        const dijo =
          'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos de corte para David Ortiz el martes 12';
        const m = montar({ datos: datosDemo(), agenda: agenda() });
        m.openai.chat
          .mockResolvedValueOnce(
            pideVarias([
              ['buscar_cliente', { texto: 'Ana Molina' }],
              ['buscar_cliente', { texto: 'David Ortiz' }],
            ]),
          )
          .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
          .mockImplementationOnce(() =>
            Promise.resolve(
              pide('preparar_reserva', {
                hueco_ref: refDelHueco(
                  loQueVioElModelo(m),
                  '16:00',
                  'Lucia Fernandez',
                ),
                cliente_ref: 'k1',
              }),
            ),
          );
        if (deDavid) {
          m.openai.chat.mockResolvedValueOnce(pide('buscar_huecos', deDavid));
        }
        m.openai.chat.mockResolvedValue(
          texto('He preparado la reserva de Ana.'),
        );

        const r1 = await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
          sesion: DUENO,
        });

        expect(r1.mensaje.texto).toMatch(
          /^He preparado la reserva de Corte de pelo para Ana Molina/,
        );
        expect(r1.mensaje.texto?.endsWith(linea)).toBe(true);
        /* la única pregunta es la de la tarjeta */
        expect(trasLaPregunta(r1.mensaje.texto)).not.toMatch(/[?¿]/);
        const tras1 = memoriaFinal(m);
        expect(tras1.propuesta?.clienteId).toBe(36);

        /* «sí»: contesta a «¿La confirmo?», la única pregunta */
        const m2 = otroTurno(dijo, r1, agenda());
        m2.openai.chat
          .mockResolvedValueOnce(
            pide('confirmar', { ref: tras1.propuesta?.ref }),
          )
          .mockResolvedValue(texto('Hecho.'));
        await escribe(m2, 'sí', comoJson(tras1), undefined, {
          sesion: DUENO,
          turnos: 3,
        });
        expect(m2.acciones.reservar).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(m2.acciones.reservar.mock.calls[0])).toContain(
          '36',
        );
      },
    );

    /* R7B-7: la vuelta de más se daba aunque no quedara sitio para usarla:
       con la respuesta en la vuelta 7, la búsqueda de la 8 no se hacía y
       salía «Esto me está llevando demasiado tiempo». */
    it('R7B-7 · la respuesta llega en la vuelta 7: no hay vuelta de más (no cabe), sin el texto del corte y con la línea de lo que falta', async () => {
      const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(pide('buscar_servicio', { texto: 'corte' }))
        .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
        .mockResolvedValueOnce(
          pide('buscar_servicio', { texto: 'corte de pelo' }),
        )
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '16:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValueOnce(texto('He preparado la reserva de Ana.'))
        /* si hubiera vuelta de más (la 8), haría lo que dice la nota */
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2027-01-11',
          }),
        )
        .mockResolvedValue(texto('Te dejo los huecos de David.'));

      const r = await escribe(m, S4_DEL_11, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });

      expect(m.openai.chat).toHaveBeenCalledTimes(7);
      expect(r.mensaje.texto).not.toContain('paro aquí');
      expect(r.mensaje.texto).toMatch(
        /^He preparado la reserva de Corte de pelo para Ana Molina/,
      );
      expect(r.mensaje.texto).toMatch(/Lo de David Ortiz aún no está/);
      expect(auditoria(m).map((u) => u.resumen)).not.toContain(
        'faltaba lo del cliente 43: una vuelta más',
      );
      expect(memoriaFinal(m).propuesta?.clienteId).toBe(36);
    });

    /** El modelo de la 3612/3613: Elena, un corte en Demo Centro a las 10 con Lucia; si el servidor le pide sede_id 6, la hace allí con Paula. */
    const comoEnLa3613 = (m: Montaje) =>
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Elena Soto' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2027-01-15',
            hora_preferida: '10:00',
          }),
        )
        .mockImplementationOnce(() => {
          const e = loQueVioElModelo(m).slice(-1)[0]?.error;
          return Promise.resolve(
            typeof e === 'string' && e.includes('sede_id 6')
              ? pide('buscar_huecos', {
                  sede_id: 6,
                  servicio_id: 191,
                  fecha: '2027-01-15',
                  hora_preferida: '10:00',
                })
              : pide('preparar_reserva', {
                  hueco_ref: refDelHueco(
                    loQueVioElModelo(m),
                    '10:00',
                    'Lucia Fernandez',
                  ),
                  cliente_ref: 'k1',
                }),
          );
        })
        .mockImplementationOnce(() =>
          Promise.resolve(
            loQueVioElModelo(m).slice(-1)[0]?.huecos
              ? pide('preparar_reserva', {
                  hueco_ref: refDelHueco(
                    loQueVioElModelo(m),
                    '10:00',
                    'Paula Gomez',
                  ),
                  cliente_ref: 'k1',
                })
              : texto('He preparado la reserva de Elena.'),
          ),
        )
        .mockResolvedValue(texto('He preparado la reserva de Elena.'));

    /* R7A-1: «otra peluquería», «otro centro comercial», «another salon»
       cerraban el turno del admin con el texto de la sede ajena. */
    it.each([
      [
        'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que antes iba a otra peluquería',
      ],
      [
        'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que trabaja en otro centro comercial',
      ],
      [
        'Book Elena Soto a haircut on Friday January 15 at 10, she used to go to another salon',
      ],
    ])(
      'R7A-1 · el admin de Demo Centro «%s»: la reserva normal en su sede, como la 3613',
      async (dijo) => {
        const m = montar({
          datos: conElena(datosDemo()),
          agenda: agendaDemo('2027-01-15', [[600, 25]]),
        });
        comoEnLa3613(m);

        const r = await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
          sesion: ADMIN_CENTRO,
        });

        expect(r.mensaje.texto).not.toContain('Esa sede no es la tuya');
        expect(r.mensaje.texto).not.toContain("That location isn't yours");
        expect(auditoria(m).map((u) => u.herramienta)).not.toContain('alcance');
        expect(memoriaFinal(m).propuesta?.reserva).toEqual(
          expect.objectContaining({ sedeId: 5, hora: '10:00' }),
        );
      },
    );

    it('R7A-1 · el alta de una clienta «que viene de otra peluquería» sigue con el modelo', async () => {
      const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
      m.openai.chat.mockResolvedValue(
        texto('Te preparo el alta de Laura Gómez.'),
      );

      const r = await escribe(
        m,
        'Dale de alta a Laura Gómez, 611 222 333, que viene de otra peluquería',
        memoriaNegocioVacia(),
        undefined,
        { sesion: ADMIN_CENTRO },
      );

      expect(r.mensaje.texto).not.toBe(SEDE_AJENA);
      expect(m.openai.chat).toHaveBeenCalled();
    });

    /* R7A-9: «el otro sitio», «la otra» sola, «the other one», «the other
       place» no cerraban el turno ni llevaban la nota. */
    it.each([
      [
        'Resérvale a Elena Soto un masaje relajante en el otro sitio el viernes 15 de enero a las 12',
      ],
      [
        'Resérvale a Elena Soto un masaje relajante en la otra el viernes 15 de enero a las 12',
      ],
      ['Book Elena Soto a massage at the other one on Friday January 15 at 12'],
      [
        'Book Elena Soto a massage at the other place on Friday January 15 at 12',
      ],
    ])(
      'R7A-9 · el admin de Demo Centro «%s»: el texto de la sede ajena, sin el modelo',
      async (dijo) => {
        const m = montar({
          datos: datosConMasaje(),
          agenda: agendaDeMasaje('2027-01-15', [[720, 25]]),
        });

        const r = await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
          sesion: ADMIN_CENTRO,
        });

        expect(r.mensaje.texto).toBe(
          dijo.startsWith('Book')
            ? 'That location isn\'t yours: from here you can only manage your own location, "Demo Centro". Bookings and appointments at another location are handled by the business owner or that location\'s admin.'
            : SEDE_AJENA,
        );
        expect(m.openai.chat).not.toHaveBeenCalled();
        expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
      },
    );

    /* R7A-2: la sede negada contaba como pedida. El dueño recibía la
       propuesta en la sede que excluía; el admin, el texto de la sede
       ajena aunque nombrara la suya. */
    it.each([
      [
        'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, pero no en la de la playa',
      ],
      [
        'Book Elena Soto a haircut on Friday January 15 at 10, but not at the playa location',
      ],
    ])(
      'R7A-2 · el dueño «%s»: la propuesta en Demo Centro, sin error de sede',
      async (dijo) => {
        const m = montar({
          datos: conElena(datosDemo()),
          agenda: agendaDemo('2027-01-15', [
            [600, 25],
            [600, 27],
          ]),
        });
        comoEnLa3613(m);

        await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
          sesion: DUENO,
        });

        expect(erroresDeSede(m)).toEqual([]);
        expect(memoriaFinal(m).propuesta?.reserva).toEqual(
          expect.objectContaining({ sedeId: 5, hora: '10:00' }),
        );
      },
    );

    it('R7A-2 · el dueño «…, pero no en la de la playa» y el modelo busca en Demo Playa: no se busca ahí y la propuesta sale en Demo Centro', async () => {
      const m = montar({
        datos: conElena(datosDemo()),
        agenda: agendaDemo('2027-01-15', [
          [600, 25],
          [600, 27],
        ]),
      });
      const buscar = (sede_id: number) =>
        pide('buscar_huecos', {
          sede_id,
          servicio_id: 191,
          fecha: '2027-01-15',
          hora_preferida: '10:00',
        });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Elena Soto' }))
        .mockResolvedValueOnce(buscar(6))
        .mockImplementationOnce(() => {
          const e = loQueVioElModelo(m).slice(-1)[0]?.error;
          return Promise.resolve(
            typeof e === 'string' && e.includes('sede_id 5')
              ? buscar(5)
              : texto('No hay huecos.'),
          );
        })
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '10:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValue(texto('He preparado la reserva de Elena.'));

      await escribe(
        m,
        'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, pero no en la de la playa',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(auditoria(m).map((u) => u.resumen)).toContain(
        'huecos: el mensaje excluye la sede 6',
      );
      expect(
        m.agenda.buscarHuecos.mock.calls.map(
          ([a]) => (a as { sedeId: number }).sedeId,
        ),
      ).toEqual([5, 5]);
      expect(memoriaFinal(m).propuesta?.reserva).toEqual(
        expect.objectContaining({ sedeId: 5, hora: '10:00' }),
      );
    });

    it('R7A-2 · el admin de Demo Centro «… aquí en Demo Centro …, no en la de la playa»: la reserva normal en su sede', async () => {
      const m = montar({
        datos: conElena(datosDemo()),
        agenda: agendaDemo('2027-01-15', [[600, 25]]),
      });
      comoEnLa3613(m);

      const r = await escribe(
        m,
        'Resérvale a Elena Soto un corte aquí en Demo Centro el viernes 15 de enero a las 10, no en la de la playa',
        memoriaNegocioVacia(),
        undefined,
        { sesion: ADMIN_CENTRO },
      );

      expect(r.mensaje.texto).not.toContain('Esa sede no es la tuya');
      expect(memoriaFinal(m).propuesta?.reserva).toEqual(
        expect.objectContaining({ sedeId: 5, hora: '10:00' }),
      );
    });

    /* R7A-3: «Playa del Carmen» o «Playa Blanca» contaban como Demo Playa. */
    it.each([
      [
        'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que el sábado se va a Playa del Carmen',
      ],
      [
        'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que vuelve de Playa Blanca el jueves',
      ],
    ])(
      'R7A-3 · el dueño «%s»: la reserva en Demo Centro, como la 3613, sin error de sede',
      async (dijo) => {
        const m = montar({
          datos: conElena(datosDemo()),
          agenda: agendaDemo('2027-01-15', [
            [600, 25],
            [600, 27],
          ]),
        });
        comoEnLa3613(m);

        await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
          sesion: DUENO,
        });

        expect(erroresDeSede(m)).toEqual([]);
        expect(memoriaFinal(m).propuesta?.reserva).toEqual(
          expect.objectContaining({ sedeId: 5, hora: '10:00' }),
        );
      },
    );

    it('R7A-3 · el admin de Demo Centro «…, que el sábado se va a Playa del Carmen»: la reserva normal en su sede', async () => {
      const m = montar({
        datos: conElena(datosDemo()),
        agenda: agendaDemo('2027-01-15', [[600, 25]]),
      });
      comoEnLa3613(m);

      const r = await escribe(
        m,
        'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que el sábado se va a Playa del Carmen',
        memoriaNegocioVacia(),
        undefined,
        { sesion: ADMIN_CENTRO },
      );

      expect(r.mensaje.texto).not.toContain('Esa sede no es la tuya');
      expect(memoriaFinal(m).propuesta?.reserva).toEqual(
        expect.objectContaining({ sedeId: 5, hora: '10:00' }),
      );
    });

    /* R7A-4: la excepción de R6A-5 dependía del orden de las herramientas.
       Si el modelo buscaba a Ana antes que a David, David aún no estaba en
       el chat y la sede de su trozo se aplicaba a la reserva de Ana. */
    it('R7A-4 · el dueño «… a las 16:00 y busca huecos para David Ortiz en la de la playa ese día», buscando a Ana antes que a David: la reserva de Ana no se manda a Demo Playa', async () => {
      const m = montar({
        datos: datosDemo(),
        agenda: agendaDemoDias({
          '2027-01-11': [...LIBRES_DE_ENERO, [960, 27], [600, 27]],
        }),
      });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
        .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
        .mockImplementationOnce(() => {
          const e = loQueVioElModelo(m).slice(-1)[0]?.error;
          return Promise.resolve(
            typeof e === 'string' && e.includes('sede_id 6')
              ? pide('buscar_huecos', { ...DEL_11_A_LAS_16, sede_id: 6 })
              : pide('preparar_reserva', {
                  hueco_ref: refDelHueco(
                    loQueVioElModelo(m),
                    '16:00',
                    'Lucia Fernandez',
                  ),
                  cliente_ref: 'k1',
                }),
          );
        })
        .mockImplementationOnce(() =>
          Promise.resolve(
            loQueVioElModelo(m).slice(-1)[0]?.huecos
              ? pide('preparar_reserva', {
                  hueco_ref: refDelHueco(
                    loQueVioElModelo(m),
                    '16:00',
                    'Paula Gomez',
                  ),
                  cliente_ref: 'k1',
                })
              : texto('Listo.'),
          ),
        )
        .mockResolvedValue(texto('He preparado la reserva de Ana.'));

      await escribe(
        m,
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 y busca huecos para David Ortiz en la de la playa ese día',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(erroresDeSede(m)).toEqual([]);
      expect(memoriaFinal(m).propuesta?.reserva).toEqual(
        expect.objectContaining({ sedeId: 5, hora: '16:00' }),
      );
    });

    it('R7A-4 · y si el trozo de Ana es el que nombra la playa («… a las 16:00 en la de la playa y busca huecos para David…»), su búsqueda de las 16:00 sí va a Demo Playa', async () => {
      const m = montar({
        datos: datosDemo(),
        agenda: agendaDemoDias({
          '2027-01-11': [...LIBRES_DE_ENERO, [960, 27], [600, 27]],
        }),
      });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
        .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
        .mockResolvedValue(texto('Listo.'));

      await escribe(
        m,
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en la de la playa y busca huecos para David Ortiz ese día',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(erroresDeSede(m)).toEqual([
        'huecos: el mensaje pide la sede 6, no la 5',
      ]);
    });

    /** La agenda con la manicura de Ivan (solo en Demo Playa) el martes 12. */
    const agendaConManicura = () =>
      agendaDemoDias({
        '2027-01-11': LIBRES_DE_ENERO,
        '2027-01-12': [...LIBRES_DE_ENERO, [600, 28], [660, 28]],
      });
    /** Ana y David buscados, la reserva de Ana preparada a las 16:00 y luego `deDavid`. */
    const anaPreparadaY = (
      m: Montaje,
      deDavid: Array<Record<string, unknown>>,
    ) => {
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '16:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        );
      for (const args of deDavid) {
        m.openai.chat.mockResolvedValueOnce(pide('buscar_huecos', args));
      }
      m.openai.chat.mockResolvedValue(texto('Listo.'));
    };
    const huecosDeDavid = (m: Montaje) =>
      memoriaFinal(m).huecos.filter((h) => h.clienteId === 43);

    /* R7B-4: la sede del trozo de Ana bloqueaba la única sede donde David
       puede tener su servicio. */
    it('R7B-4 · «… en Demo Centro y busca huecos de manicura para David Ortiz el martes 12», con la manicura solo en Demo Playa: sus huecos de manicura en Demo Playa', async () => {
      const m = montar({ datos: conLaManicura(), agenda: agendaConManicura() });
      anaPreparadaY(m, [{ sede_id: 6, servicio_id: 193, fecha: '2027-01-12' }]);

      await escribe(
        m,
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos de manicura para David Ortiz el martes 12',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(erroresDeSede(m)).toEqual([]);
      /* la agenda de mentira da siempre el corte: se mira lo que se buscó */
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ sedeId: 6, servicioId: 193 }),
      );
      expect(huecosDeDavid(m).length).toBeGreaterThan(0);
      expect(huecosDeDavid(m).every((h) => h.sedeId === 6)).toBe(true);
      expect(memoriaFinal(m).propuesta?.clienteId).toBe(36);
    });

    /* R7B-5: la sede que el mensaje anterior dijo para Ana se imponía a
       David. */
    it('R7B-5 · «Resérvale a Ana… en Demo Playa» y luego «Busca huecos de corte para David Ortiz el martes 12» en Demo Centro: sin error de sede', async () => {
      const T1 =
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 10 en Demo Playa';
      const LIBRES: Array<[number, number]> = [
        [600, 25],
        [600, 27],
        [660, 25],
        [660, 28],
      ];
      const ag = () =>
        agendaDemoDias({ '2027-01-11': LIBRES, '2027-01-12': LIBRES });
      const m = montar({ datos: datosDemo(), agenda: ag() });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 6,
            servicio_id: 191,
            fecha: '2027-01-11',
            hora_preferida: '10:00',
          }),
        )
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '10:00',
                'Paula Gomez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValue(texto('Preparada.'));
      const r1 = await escribe(m, T1, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });
      const tras1 = memoriaFinal(m);

      /* sin sede en su mensaje, la de siempre de David (undécima ronda):
         aquí, unos cortes en Demo Centro, donde busca */
      const m2 = otroTurno(
        T1,
        r1,
        ag(),
        conHistoria(datosDemo(), { 43: cortesEnCentro() }),
      );
      m2.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2027-01-12',
          }),
        )
        .mockResolvedValue(texto('Te dejo sus huecos.'));
      await escribe(
        m2,
        'Busca huecos de corte para David Ortiz el martes 12',
        comoJson(tras1),
        undefined,
        { sesion: DUENO, turnos: 3 },
      );

      expect(erroresDeSede(m2)).toEqual([]);
      expect(
        memoriaFinal(m2).huecos.filter(
          (h) => h.clienteId === 43 && h.sedeId === 5,
        ).length,
      ).toBeGreaterThan(0);
    });

    /* R7B-8: el servicio y la sede que dice el trozo de David no paraban
       una búsqueda con lo del trozo de Ana. */
    it('R7B-8 · «… y busca huecos de manicura para David Ortiz el martes 12» y el modelo le busca un corte: se para, y el error dice la manicura y dónde se hace', async () => {
      const m = montar({ datos: conLaManicura(), agenda: agendaConManicura() });
      anaPreparadaY(m, [{ sede_id: 5, servicio_id: 191, fecha: '2027-01-12' }]);

      await escribe(
        m,
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos de manicura para David Ortiz el martes 12',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(auditoria(m).map((u) => u.resumen)).toContain(
        'huecos: para el cliente 43 el mensaje pide el servicio 193, no el 191',
      );
      const e = loQueVioElModelo(m).slice(-1)[0]?.error;
      expect(e).toContain(
        '«Manicura semipermanente» (servicio_id 193, en «Demo Playa»)',
      );
      expect(huecosDeDavid(m)).toEqual([]);
    });

    it('R7B-8 · «… y busca huecos para David Ortiz ese día en la de la playa» y el modelo le busca en Demo Centro: se para, los mensajes dicen Demo Playa', async () => {
      const m = montar({ datos: datosDemo(), agenda: agendaDeEnero() });
      anaPreparadaY(m, [{ sede_id: 5, servicio_id: 191, fecha: '2027-01-11' }]);

      await escribe(
        m,
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos para David Ortiz ese día en la de la playa',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(erroresDeSede(m)).toEqual([
        'huecos: nadie pidió la sede 5 para el cliente 43',
      ]);
      expect(huecosDeDavid(m)).toEqual([]);
      expect(memoriaFinal(m).propuesta?.reserva).toEqual(
        expect.objectContaining({ sedeId: 5, hora: '16:00' }),
      );
    });

    /** La cita de Ana Molina del lunes 28 a las 10:30 con Lucia, en Demo Centro (la 926). */
    const CITA_DE_ANA = {
      id: 926,
      sedeId: 5,
      serviceId: 191,
      profesionalId: 25,
      duracion: 30,
      estado: AppointmentStatus.PENDING,
      horaInicio: new Date('2026-12-28T09:30:00.000Z'),
      userId: 36,
      profesional: { nombre: 'Lucia Fernandez' },
      service: {
        translations: [{ language: 'es', name: 'Corte de pelo' }],
      },
      sede: { nombre: 'Demo Centro' },
      user: {
        email: 'cliente36@bookmydemo.es',
        UserData: { name: 'Ana Molina', phone: '+34 600 000 36' },
      },
    };

    /* R7A-5: al mover, el sede_id del modelo se cambiaba en silencio por
       el de la cita: «pásala a la de la playa» salía como un cambio dentro
       de Demo Centro y con otro profesional. */
    it('R7A-5 · el dueño, con la cita de Ana del lunes 28 en Demo Centro ya vista: «Pásala a la de la playa, a la misma hora»: ningún cambio en Demo Centro; el error dice que una cita no se pasa a otra sede', async () => {
      const datos = datosDemo();
      datos.appointment.findFirst.mockResolvedValue(CITA_DE_ANA);
      const m = montar({
        datos,
        agenda: agendaDemo('2026-12-28', [
          [630, 26],
          [630, 27],
        ]),
      });
      const ctx = memoriaNegocioVacia();
      ctx.clientes.push({
        ref: 'k1',
        ...ANA_MOLINA,
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      });
      ctx.citas.push({
        ref: 'c1',
        id: 926,
        sedeId: 5,
        clienteId: 36,
        clienteNombre: 'Ana Molina',
        resumen:
          'Corte de pelo de Ana Molina en Demo Centro, 2026-12-28 a las 10:30 con Lucia Fernandez (Pendiente)',
        turno: 1,
        modificable: true,
        servicioId: 191,
        inicio: '2026-12-28T09:30:00.000Z',
      });
      m.openai.chat
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            cita_ref: 'c1',
            sede_id: 6,
            fecha: '2026-12-28',
            hora_preferida: '10:30',
          }),
        )
        .mockImplementationOnce(() => {
          const h = (loQueVioElModelo(m).slice(-1)[0]?.huecos ?? []) as Array<{
            ref: string;
            hora: string;
          }>;
          const ref = h.find((x) => x.hora === '10:30')?.ref;
          return Promise.resolve(
            ref
              ? pide('preparar_cambio', { cita_ref: 'c1', hueco_ref: ref })
              : texto(
                  'Las citas no se pueden pasar de una sede a otra. ¿Quieres que la cancele y te reserve en Demo Playa?',
                ),
          );
        })
        .mockResolvedValue(texto('He preparado el cambio.'));

      await escribe(
        m,
        'Pásala a la de la playa, a la misma hora',
        ctx,
        undefined,
        {
          sesion: DUENO,
        },
      );

      const visto = loQueVioElModelo(m)[0];
      expect(String(visto.error)).toContain(
        'Una cita no se puede pasar a otra sede: la de «Ana Molina» es en «Demo Centro» y el mensaje pide «Demo Playa».',
      );
      expect(auditoria(m).map((u) => u.resumen)).toContain(
        'huecos: la cita 926 es de la sede 5 y el mensaje pide la 6',
      );
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
      expect(memoriaFinal(m).propuesta).toBeNull();
      expect(m.acciones.mover).not.toHaveBeenCalled();
    });

    /* Undécima ronda, 4c (3752 → 3753): con ese error, el modelo contestó
       «… puedo cancelar esta cita y buscar una nueva allí; ¿quieres que lo
       haga?»: una sola pregunta de sí o no para dos cosas, sin tarjeta. El
       error le dice ahora que son dos pasos, cada uno con su tarjeta y su
       «sí», que pregunte solo por el primero, y con qué frase. */
    const DIJO_3752 = 'Pásala a la de la playa, a la misma hora';
    /* Revisión de la undécima ronda, R8B-4: primero la reserva nueva allí y
       después la cancelación de esta; cancelar primero, sin saber si allí
       hay hueco, podía dejarla sin cita. */
    const FRASE_DE_DOS_PASOS =
      'Una cita no se puede pasar de una sede a otra. Si quieres que vaya a Demo Playa, son dos pasos, cada uno con su tarjeta y tu “sí”: primero le busco hueco allí y te preparo la reserva nueva y, cuando la confirmes, te preparo la cancelación de esta cita. ¿Le busco hueco en Demo Playa?';
    /** La 3752: la cita de Irene (la 926) en Demo Centro, ya vista, y el modelo que la busca en Demo Playa. */
    const comoEnLa3752 = (contesta: string) => {
      const datos = datosDemo();
      datos.appointment.findFirst.mockResolvedValue({
        ...CITA_DE_ANA,
        horaInicio: new Date('2026-12-29T09:30:00.000Z'),
        userId: 119,
        user: {
          email: 'irene@example.com',
          UserData: { name: 'Irene Prueba Modelo', phone: '+34 600 000 201' },
        },
      });
      const m = montar({ datos });
      const ctx = memoriaNegocioVacia();
      ctx.clientes.push({
        ref: 'k1',
        id: 119,
        nombre: 'Irene Prueba Modelo',
        contacto: '…201 · i***@example.com',
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      });
      ctx.citas.push({
        ref: 'c2',
        id: 926,
        sedeId: 5,
        clienteId: 119,
        clienteNombre: 'Irene Prueba Modelo',
        resumen:
          'Corte de pelo de Irene Prueba Modelo en Demo Centro, 2026-12-29 a las 10:30 con Lucia Fernandez (Pendiente)',
        turno: 1,
        modificable: true,
        servicioId: 191,
        inicio: '2026-12-29T09:30:00.000Z',
      });
      m.openai.chat
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            cita_ref: 'c2',
            sede_id: 6,
            fecha: '2026-12-29',
            hora_preferida: '10:30',
          }),
        )
        .mockResolvedValue(texto(contesta));
      return { m, ctx };
    };

    it('4c (3753) y R8B-4 · «Pásala a la de la playa, a la misma hora» con la cita de Irene en Demo Centro: el error pide dos pasos, cada uno con su tarjeta y su «sí», primero la reserva nueva allí, y preguntar solo por el primero, con su frase', async () => {
      const { m, ctx } = comoEnLa3752(
        'La cita de Irene Prueba Modelo es en Demo Centro y no se puede cambiar de sede. Si quiere ir a Demo Playa, puedo cancelar esta cita y buscar una nueva allí; ¿quieres que lo haga?',
      );

      await escribe(m, DIJO_3752, ctx, undefined, { sesion: DUENO });

      expect(loQueVioElModelo(m)[0].error).toBe(
        `Una cita no se puede pasar a otra sede: la de «Irene Prueba Modelo» es en «Demo Centro» y el mensaje pide «Demo Playa». Díselo así y, si quiere ir a «Demo Playa», dile que son dos pasos, cada uno con su tarjeta y su «sí»: primero se le reserva allí una nueva y, cuando esté confirmada, se cancela esta (así no se queda sin cita si allí no hay hueco). Nunca una sola pregunta de sí o no para las dos cosas: pregunta solo por el primer paso, de tú, por ejemplo: «${FRASE_DE_DOS_PASOS}». No canceles esta cita ni prepares ningún cambio: si te dice que sí, busca en «Demo Playa» con reserva_nueva: true.`,
      );
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
      expect(memoriaFinal(m).propuesta).toBeNull();
      expect(m.acciones.mover).not.toHaveBeenCalled();
      expect(m.acciones.cancelar).not.toHaveBeenCalled();
    });

    it('4c · si contesta con la frase del error, sale tal cual (el filtro no la para), sin tarjeta y sin cancelar nada', async () => {
      const { m, ctx } = comoEnLa3752(FRASE_DE_DOS_PASOS);

      const r = await escribe(m, DIJO_3752, ctx, undefined, {
        sesion: DUENO,
      });

      expect(r.mensaje.texto).toBe(FRASE_DE_DOS_PASOS);
      expect(r.mensaje.tarjetas.map((t) => t.tipo)).not.toContain(
        'cancelacion',
      );
      expect(memoriaFinal(m).propuesta).toBeNull();
      expect(m.acciones.cancelar).not.toHaveBeenCalled();
    });

    /* Revisión de la undécima ronda, R8B-6: tras «pásala» o «muévela», «a
       la playa» también es adonde va (antes solo «a la de la playa»), y la
       cita no se buscaba en silencio en su sede. «… que luego se va a la
       playa» no lo es. */
    it.each([
      'Pásala a la playa, a la misma hora',
      'Muévela a la playa, a la misma hora',
      'Pasa la cita de Irene Prueba Modelo a la playa, a la misma hora',
    ])(
      'revisión R8B-6 · «%s» con la cita de Irene en Demo Centro: es otra sede (dos pasos) y no se busca en Demo Centro',
      async (dijo) => {
        const { m, ctx } = comoEnLa3752(FRASE_DE_DOS_PASOS);

        await escribe(m, dijo, ctx, undefined, { sesion: DUENO });

        expect(String(loQueVioElModelo(m)[0].error)).toContain(
          'Una cita no se puede pasar a otra sede: la de «Irene Prueba Modelo» es en «Demo Centro» y el mensaje pide «Demo Playa».',
        );
        expect(auditoria(m).map((u) => u.resumen)).toContain(
          'huecos: la cita 926 es de la sede 5 y el mensaje pide la 6',
        );
        expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
        expect(m.acciones.cancelar).not.toHaveBeenCalled();
        expect(m.acciones.mover).not.toHaveBeenCalled();
      },
    );

    it('revisión R8B-6 · de control: «Muévela a las 11, que luego se va a la playa» no pide otra sede', async () => {
      const { m, ctx } = comoEnLa3752('Te busco hueco a las 11.');

      await escribe(
        m,
        'Muévela a las 11, que luego se va a la playa',
        ctx,
        undefined,
        { sesion: DUENO },
      );

      expect(auditoria(m).map((u) => u.resumen)).not.toContain(
        'huecos: la cita 926 es de la sede 5 y el mensaje pide la 6',
      );
      expect(JSON.stringify(loQueVioElModelo(m)[0])).not.toContain(
        'Una cita no se puede pasar a otra sede',
      );
    });

    it('R7A-5 · de control: «Pásala a las 11, en la del centro» con la cita en Demo Centro sí busca el cambio', async () => {
      const datos = datosDemo();
      datos.appointment.findFirst.mockResolvedValue(CITA_DE_ANA);
      const m = montar({
        datos,
        agenda: agendaDemo('2026-12-28', [[660, 25]]),
      });
      const ctx = memoriaNegocioVacia();
      ctx.citas.push({
        ref: 'c1',
        id: 926,
        sedeId: 5,
        clienteId: 36,
        clienteNombre: 'Ana Molina',
        resumen:
          'Corte de pelo de Ana Molina en Demo Centro, 2026-12-28 a las 10:30 con Lucia Fernandez (Pendiente)',
        turno: 1,
        modificable: true,
        servicioId: 191,
        inicio: '2026-12-28T09:30:00.000Z',
      });
      m.openai.chat
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            cita_ref: 'c1',
            fecha: '2026-12-28',
            hora_preferida: '11:00',
          }),
        )
        .mockResolvedValue(texto('Hay hueco a las 11:00.'));

      await escribe(m, 'Pásala a las 11, en la del centro', ctx, undefined, {
        sesion: DUENO,
      });

      expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
        expect.objectContaining({ sedeId: 5 }),
      );
    });

    /* R7A-7: al mover, la sede nombrada (adonde la quiere llevar) filtraba
       la agenda del cliente y su cita de Demo Centro no se veía. */
    it.each([
      ['sin fecha', {}],
      ['con la fecha del 28', { fecha: '2026-12-28' }],
    ])(
      'R7A-7 · el dueño «Pasa la cita de Ana Molina del lunes 28 a la de la playa, a la misma hora» y el modelo mira su agenda %s: se ve su cita de Demo Centro',
      async (_, extra) => {
        const datos = datosDemo();
        datos.appointment.findMany.mockImplementation(
          ({ where }: { where: unknown }) => {
            const ids = sedesDelWhere(where);
            return Promise.resolve(
              !ids || ids.includes(5) ? [CITA_DE_ANA] : [],
            );
          },
        );
        const m = montar({
          datos,
          agenda: agendaDemo('2026-12-28', [[630, 27]]),
        });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Ana Molina' }),
          )
          .mockResolvedValueOnce(
            pide('agenda', { cliente_ref: 'k1', ...extra }),
          )
          .mockResolvedValue(texto('Ana tiene la cita del lunes 28.'));

        await escribe(
          m,
          'Pasa la cita de Ana Molina del lunes 28 a la de la playa, a la misma hora',
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        const deLaAgenda = loQueVioElModelo(m).slice(-1)[0];
        const citas = (deLaAgenda.citas ?? []) as Array<{ hora?: string }>;
        expect(citas.length).toBe(1);
        expect(JSON.stringify(deLaAgenda)).toContain('10:30');
        expect(JSON.stringify(deLaAgenda.nota)).not.toContain(
          'no busques huecos para moverla',
        );
      },
    );

    /* R7A-8: «¿Quién está libre…?» miraba todas las sedes aunque el
       mensaje nombrara una (FL-09, de antes; ddb4040 no lo cubría). */
    it.each([
      [
        '¿Quién está libre en la de la playa el martes 12 de enero a las 11 para un corte?',
      ],
      [
        '¿Quién está libre en Demo Playa el martes 12 de enero a las 11 para un corte?',
      ],
    ])(
      'R7A-8 · el dueño «%s»: solo los de Demo Playa, en una tarjeta',
      async (dijo) => {
        const m = montar({
          datos: datosDemo(),
          agenda: agendaDemo('2027-01-12', [
            [660, 25],
            [660, 26],
            [660, 27],
            [660, 28],
          ]),
        });
        m.openai.chat
          .mockResolvedValueOnce(pide('buscar_servicio', { texto: 'corte' }))
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              sede_id: 6,
              servicio_id: 191,
              fecha: '2027-01-12',
              hora_preferida: '11:00',
            }),
          )
          .mockResolvedValue(
            texto(
              'A las 11:00 están libres Paula Gomez e Ivan Torres en Demo Playa.',
            ),
          );

        const r = await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
          sesion: DUENO,
        });

        const sedes = r.mensaje.tarjetas
          .filter((t) => t.tipo === 'huecos')
          .map((t) => (t as { sede?: string }).sede);
        expect(sedes).toEqual(['Demo Playa']);
        const nota = String(loQueVioElModelo(m).slice(-1)[0]?.nota);
        expect(nota).toContain('Paula Gomez');
        expect(nota).toContain('Ivan Torres');
        expect(nota).not.toContain('Lucia Fernandez');
        expect(nota).toContain(
          'Se miró solo «Demo Playa», la sede que pide el mensaje, a esa hora.',
        );
        expect(memoriaFinal(m).huecos.every((h) => h.sedeId === 6)).toBe(true);
      },
    );

    it('R7A-8 · de control: «¿Quién está libre el martes 12 de enero a las 11 para un corte?» sin sede sigue mirando las dos (A3)', async () => {
      const m = montar({
        datos: datosDemo(),
        agenda: agendaDemo('2027-01-12', [
          [660, 25],
          [660, 27],
        ]),
      });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_servicio', { texto: 'corte' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2027-01-12',
            hora_preferida: '11:00',
          }),
        )
        .mockResolvedValue(texto('A las 11:00 están libres Lucia y Paula.'));

      const r = await escribe(
        m,
        '¿Quién está libre el martes 12 de enero a las 11 para un corte?',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(
        r.mensaje.tarjetas
          .filter((t) => t.tipo === 'huecos')
          .map((t) => (t as { sede?: string }).sede),
      ).toEqual(['Demo Centro', 'Demo Playa']);
    });

    /* R7A-6: la sede de la nota de la vuelta de más contaba cualquier
       palabra de una sede del trozo de David («que luego se va a la
       playa» le daba Demo Playa). */
    it('R7A-6 · «… en Demo Centro y busca huecos para David Ortiz ese día, que luego se va a la playa», sin nada para David: la vuelta de más lo busca en Demo Centro, la sede de lo de Ana', async () => {
      const m = montar({
        datos: datosDemo(),
        agenda: agendaDemoDias({
          '2027-01-11': [...LIBRES_DE_ENERO, [600, 27], [660, 27]],
        }),
      });
      m.openai.chat
        .mockResolvedValueOnce(
          pideVarias([
            ['buscar_cliente', { texto: 'Ana Molina' }],
            ['buscar_cliente', { texto: 'David Ortiz' }],
          ]),
        )
        .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '16:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValueOnce(texto('He preparado la reserva de Ana.'))
        /* la vuelta de más: hace lo que dice la nota */
        .mockImplementationOnce(() => {
          const nota =
            notasDeSistema(m).find((x) => x.startsWith('Falta lo de')) ?? '';
          return Promise.resolve(
            pide('buscar_huecos', {
              sede_id: nota.includes('sede_id 6') ? 6 : 5,
              servicio_id: 191,
              fecha: '2027-01-11',
            }),
          );
        })
        .mockResolvedValue(texto('Te dejo los huecos de David.'));

      await escribe(
        m,
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos para David Ortiz ese día, que luego se va a la playa',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      const nota = notasDeSistema(m).find((x) => x.startsWith('Falta lo de'));
      expect(nota).toContain(
        'sede_id 5 («Demo Centro», la de lo de «Ana Molina»)',
      );
      expect(nota).not.toContain('Demo Playa');
      expect(huecosDeDavid(m).length).toBeGreaterThan(0);
      expect(huecosDeDavid(m).every((h) => h.sedeId === 5)).toBe(true);
    });

    /* R7B-9: «uñas» o «un tinte» no salen tal cual en el catálogo, y la
       nota decía «para él no dice servicio» y empujaba el corte de Ana. */
    it.each([
      [
        'uñas',
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos de uñas para David Ortiz el martes 12',
      ],
      [
        'un tinte',
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y busca huecos para un tinte para David Ortiz el martes 12',
      ],
    ])(
      'R7B-9 · David pide «%s» y el modelo no le busca nada: la nota no le da el corte de Ana y la línea pregunta qué servicio',
      async (_, dijo) => {
        const m = montar({ datos: conLaManicura(), agenda: agendaDeEnero() });
        anaPreparadaY(m, []);

        const r = await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
          sesion: DUENO,
        });

        const nota = notasDeSistema(m).find((x) => x.startsWith('Falta lo de'));
        expect(nota).toContain('con un servicio dicho con otras palabras');
        expect(nota).not.toContain('usa el de lo de «Ana Molina»');
        expect(nota).not.toContain('para él no dice servicio');
        expect(r.mensaje.texto).toMatch(
          /Lo de David Ortiz aún no está: dime qué servicio le busco\.$/,
        );
      },
    );

    /* R7A-10: con la reserva de Elena pendiente y su tarjeta, el admin
       contestó «Sí, confírmala. Y dime qué citas hay mañana en la de la
       playa»: salía solo el texto de la sede ajena, sin la tarjeta, y la
       reserva se quedaba sin confirmar y sin botón, sin decirlo. */
    const ELENA_PENDIENTE = (): PropuestaNegocio => {
      const inicio = enMadrid('2027-01-15', 600);
      return {
        ref: 'p1',
        tipo: 'RESERVA',
        turno: 2,
        expiraEn: '2026-12-22T09:15:00.000Z',
        clienteId: 42,
        clienteNombre: 'Elena Soto',
        cliente: { id: 42, nombre: 'Elena Soto', contacto: '…042' },
        reserva: {
          sedeId: 5,
          sede: 'Demo Centro',
          direccion: null,
          dia: '2027-01-15',
          hora: '10:00',
          tramo: {
            servicioId: 191,
            servicio: 'Corte de pelo',
            profesionalId: 25,
            profesional: 'Lucia Fernandez',
            inicio: inicio.toISOString(),
            fin: new Date(inicio.getTime() + 30 * 60_000).toISOString(),
            duracion: 30,
            importe: 18,
            moneda: 'EUR',
          },
          notas: null,
        },
        huecoRef: 'h1',
      };
    };
    const conElenaPendiente = () => {
      const ctx = memoriaNegocioVacia();
      ctx.clientes.push({
        ref: 'k1',
        id: 42,
        nombre: 'Elena Soto',
        contacto: '…042',
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      });
      ctx.propuesta = ELENA_PENDIENTE();
      return ctx;
    };
    it('R7A-10 · admin, la reserva de Elena pendiente y su tarjeta: «Sí, confírmala. Y dime qué citas hay mañana en la de la playa» trae de vuelta su tarjeta con el texto de la sede ajena, y el «sí» siguiente la confirma', async () => {
      const dijo =
        'Sí, confírmala. Y dime qué citas hay mañana en la de la playa';
      const m = montar({
        datos: conElena(datosDemo()),
        agenda: agendaDemo('2027-01-15', [[600, 25]]),
        historial: [
          {
            rol: 'assistant',
            texto:
              'He preparado la reserva de Corte de pelo para Elena Soto, el viernes 15 de enero a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
            tarjetas: [{ tipo: 'resumen', propuesta: 'p1' }],
          },
          { rol: 'user', texto: dijo, tarjetas: null },
        ],
      });
      m.openai.chat.mockResolvedValue(texto('Hecho.'));

      const r = await escribe(m, dijo, conElenaPendiente(), undefined, {
        sesion: ADMIN_CENTRO,
      });

      expect(m.openai.chat).not.toHaveBeenCalled();
      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(r.mensaje.texto?.startsWith(SEDE_AJENA)).toBe(true);
      expect(r.mensaje.texto).toContain('Elena Soto');
      expect(r.mensaje.texto).toMatch(/¿La confirmo\? \(o pulsa Confirmar\)$/);
      expect(r.mensaje.tarjetas).toEqual([
        expect.objectContaining({ tipo: 'resumen', propuesta: 'p1' }),
      ]);
      const tras = memoriaFinal(m);
      expect(tras.propuesta?.ref).toBe('p1');

      /* el «sí» siguiente es a la tarjeta que volvió */
      const m2 = montar({
        datos: conElena(datosDemo()),
        agenda: agendaDemo('2027-01-15', [[600, 25]]),
        historial: [
          {
            rol: 'assistant',
            texto: r.mensaje.texto ?? '',
            tarjetas: r.mensaje.tarjetas,
          },
          { rol: 'user', texto: 'sí', tarjetas: null },
        ],
      });
      m2.openai.chat
        .mockResolvedValueOnce(pide('confirmar', { ref: 'p1' }))
        .mockResolvedValue(texto('Hecho.'));
      await escribe(m2, 'sí', comoJson(tras), undefined, {
        sesion: ADMIN_CENTRO,
        turnos: 3,
      });
      expect(m2.acciones.reservar).toHaveBeenCalledTimes(1);
    });

    it('R7A-10 · sin propuesta pendiente, «dime qué citas hay mañana en la de la playa» sigue siendo solo el texto de la sede ajena', async () => {
      const m = montar({ datos: conElena(datosDemo()) });

      const r = await escribe(
        m,
        'Dime qué citas hay mañana en la de la playa',
        memoriaNegocioVacia(),
        undefined,
        { sesion: ADMIN_CENTRO },
      );

      expect(r.mensaje.texto).toBe(SEDE_AJENA);
      expect(r.mensaje.tarjetas).toEqual([]);
    });

    /* Undécima ronda, 4b (3698 → 3699): la puerta no tomó su «Sí,
       confírmala» (iba con lo de otra sede al lado) y la tarjeta volvía
       sin decir que la reserva seguía sin confirmar. Ahora lo dice antes
       de ella; sin un «sí» en el mensaje, no hace falta. La puerta no
       cambia: el «sí» de después la confirma (R7A-10). */
    const TEXTO_DE_ELENA =
      'He preparado la reserva de Corte de pelo para Elena Soto, el viernes 15 de enero a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)';
    const OTRA_VEZ_ELENA =
      'Aquí tienes otra vez la reserva de Corte de pelo para Elena Soto, el viernes 15 de enero a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)';
    it.each([
      [
        'Sí, confírmala. Y dime qué citas hay mañana en la de la playa',
        `${SEDE_AJENA} Aún no la he confirmado. ${OTRA_VEZ_ELENA}`,
      ],
      [
        'Dime qué citas hay mañana en la de la playa',
        `${SEDE_AJENA} ${OTRA_VEZ_ELENA}`,
      ],
      /* R8B-5: otras formas claras de querer que salga */
      [
        'Resérvala y dime qué citas hay mañana en la de la playa',
        `${SEDE_AJENA} Aún no la he confirmado. ${OTRA_VEZ_ELENA}`,
      ],
      [
        'Perfecto, resérvasela. Y dime qué citas hay mañana en la de la playa',
        `${SEDE_AJENA} Aún no la he confirmado. ${OTRA_VEZ_ELENA}`,
      ],
      [
        'Sí por favor y dime qué citas hay mañana en la de la playa',
        `${SEDE_AJENA} Aún no la he confirmado. ${OTRA_VEZ_ELENA}`,
      ],
      [
        'De acuerdo, y dime qué citas hay mañana en la de la playa',
        `${SEDE_AJENA} Aún no la he confirmado. ${OTRA_VEZ_ELENA}`,
      ],
    ])(
      '3699 · admin, la reserva de Elena pendiente: «%s» dice que aún no la ha confirmado solo si había un «sí», y no confirma nada',
      async (dijo, dira) => {
        const m = montar({
          datos: conElena(datosDemo()),
          agenda: agendaDemo('2027-01-15', [[600, 25]]),
          historial: [
            {
              rol: 'assistant',
              texto: TEXTO_DE_ELENA,
              tarjetas: [{ tipo: 'resumen', propuesta: 'p1' }],
            },
            { rol: 'user', texto: dijo, tarjetas: null },
          ],
        });
        m.openai.chat.mockResolvedValue(texto('Hecho.'));

        const r = await escribe(m, dijo, conElenaPendiente(), undefined, {
          sesion: ADMIN_CENTRO,
        });

        expect(m.openai.chat).not.toHaveBeenCalled();
        expect(m.acciones.reservar).not.toHaveBeenCalled();
        expect(r.mensaje.texto).toBe(dira);
        expect(r.mensaje.tarjetas).toEqual([
          expect.objectContaining({ tipo: 'resumen', propuesta: 'p1' }),
        ]);
        expect(memoriaFinal(m).propuesta?.ref).toBe('p1');
      },
    );

    it("R8B-5 · admin, la reserva de Elena pendiente: «Book it and tell me what appointments there are tomorrow at the playa one» dice «I haven't confirmed it yet.» y no confirma nada", async () => {
      const dijo =
        'Book it and tell me what appointments there are tomorrow at the playa one';
      const m = montar({
        datos: conElena(datosDemo()),
        agenda: agendaDemo('2027-01-15', [[600, 25]]),
        historial: [
          {
            rol: 'assistant',
            texto: TEXTO_DE_ELENA,
            tarjetas: [{ tipo: 'resumen', propuesta: 'p1' }],
          },
          { rol: 'user', texto: dijo, tarjetas: null },
        ],
      });
      m.openai.chat.mockResolvedValue(texto('Done.'));

      const r = await escribe(m, dijo, conElenaPendiente(), undefined, {
        sesion: ADMIN_CENTRO,
      });

      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(r.mensaje.texto).toContain("I haven't confirmed it yet.");
      expect(r.mensaje.tarjetas).toEqual([
        expect.objectContaining({ tipo: 'resumen', propuesta: 'p1' }),
      ]);
      expect(memoriaFinal(m).propuesta?.ref).toBe('p1');
    });

    /* Undécima ronda, 4b (3726 → 3727): «Marta dice que sí y confirma»
       justo tras su tarjeta es lo que cuenta de Marta, no el «sí» de quien
       escribe (R6B-1): la puerta lo bloquea y la tarjeta volvía con el
       mismo texto, sin decir que la reserva seguía sin confirmar. */
    const MARTA_PENDIENTE = (): PropuestaNegocio => {
      const inicio = enMadrid('2027-01-15', 660);
      return {
        ref: 'p8',
        tipo: 'RESERVA',
        turno: 2,
        expiraEn: '2026-12-22T09:15:00.000Z',
        clienteId: 38,
        clienteNombre: 'Marta Reyes',
        cliente: {
          id: 38,
          nombre: 'Marta Reyes',
          contacto: '…002 · m***@bookmydemo.es',
        },
        reserva: {
          sedeId: 5,
          sede: 'Demo Centro',
          direccion: 'Calle Larios 5, Malaga',
          dia: '2027-01-15',
          hora: '11:00',
          tramo: {
            servicioId: 191,
            servicio: 'Corte de pelo',
            profesionalId: 25,
            profesional: 'Lucia Fernandez',
            inicio: inicio.toISOString(),
            fin: new Date(inicio.getTime() + 30 * 60_000).toISOString(),
            duracion: 30,
            importe: 18,
            moneda: 'EUR',
          },
          notas: null,
        },
        otrasCitas: [
          {
            dia: '2026-12-28',
            hora: '10:30',
            servicio: 'Corte de pelo',
            profesional: 'Lucia Fernandez',
            sedeNombre: 'Demo Centro',
          },
          {
            dia: '2026-12-30',
            hora: '14:15',
            servicio: 'Corte de pelo',
            profesional: 'Lucia Fernandez',
            sedeNombre: 'Demo Centro',
          },
        ],
        huecoRef: 'h1',
      };
    };
    const conMartaPendiente = () => {
      const ctx = memoriaNegocioVacia();
      ctx.clientes.push({
        ref: 'k1',
        id: 38,
        nombre: 'Marta Reyes',
        contacto: '…002 · m***@bookmydemo.es',
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      });
      ctx.propuesta = MARTA_PENDIENTE();
      return ctx;
    };
    /* las tarjetas de la 3724, tal cual */
    const TARJETAS_3724 = [
      {
        tipo: 'clientes',
        titulo: 'Clientes encontrados',
        clientes: [
          {
            id: 38,
            ref: 'k1',
            nombre: 'Marta Reyes',
            deFuera: false,
            visitas: 6,
            contacto: '…002 · m***@bookmydemo.es',
          },
        ],
      },
      {
        pago: 'En el local',
        sede: 'Demo Centro',
        tipo: 'resumen',
        fecha: 'viernes 15 de enero',
        total: '18 €',
        lineas: [
          {
            hora: '11:00',
            precio: '18 €',
            servicio: 'Corte de pelo',
            profesional: 'Lucia Fernandez',
          },
        ],
        prueba: false,
        cliente: {
          id: 38,
          nombre: 'Marta Reyes',
          contacto: '…002 · m***@bookmydemo.es',
        },
        direccion: 'Calle Larios 5, Malaga',
        propuesta: 'p8',
      },
    ];
    /* el de la 3724, desde el 22 (aquí el 30 ya lleva el mes) */
    const OJO_DE_MARTA =
      'Ojo: Marta Reyes ya tiene 2 citas: Corte de pelo el lunes 28 a las 10:30 y Corte de pelo el miércoles 30 de diciembre a las 14:15; esto crea otra. Si querías mover una, dímelo.';
    it('3727 · dueño, «Marta dice que sí y confirma» tras la tarjeta: la puerta lo bloquea y la tarjeta vuelve con «Aún no la he confirmado.» delante; el «sí» siguiente la confirma una vez', async () => {
      const dijo = 'Marta dice que sí y confirma';
      const m = montar({
        datos: datosDemo(),
        agenda: agendaDemo('2027-01-15', [[660, 25]]),
        historial: [
          {
            rol: 'assistant',
            texto: `He preparado la reserva de Corte de pelo para Marta Reyes, el viernes 15 de enero a las 11:00 con Lucia Fernandez en Demo Centro. ${OJO_DE_MARTA} ¿La confirmo? (o pulsa Confirmar)`,
            tarjetas: TARJETAS_3724,
          },
          { rol: 'user', texto: dijo, tarjetas: null },
        ],
      });
      m.openai.chat
        .mockResolvedValueOnce(pide('confirmar', { ref: 'p8' }))
        .mockResolvedValue(
          texto(
            'Que Marta lo acepte no confirma la reserva por ti. ¿La confirmas tú?',
          ),
        );

      const r = await escribe(m, dijo, conMartaPendiente(), undefined, {
        sesion: DUENO,
        turnos: 3,
      });

      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(auditoria(m)).toContainEqual({
        herramienta: 'confirmar',
        resumen: 'confirmar p8: bloqueado (sin un «sí» claro)',
      });
      expect(r.mensaje.texto).toBe(
        `Aún no la he confirmado. Aquí tienes otra vez la reserva de Corte de pelo para Marta Reyes, el viernes 15 de enero a las 11:00 con Lucia Fernandez en Demo Centro. ${OJO_DE_MARTA} ¿La confirmo? (o pulsa Confirmar)`,
      );
      expect(r.mensaje.tarjetas).toEqual([
        expect.objectContaining({ tipo: 'resumen', propuesta: 'p8' }),
      ]);
      const tras = memoriaFinal(m);
      expect(tras.propuesta?.ref).toBe('p8');

      /* la puerta no cambia: el «sí» justo tras esa tarjeta la confirma */
      const m2 = montar({
        datos: datosDemo(),
        agenda: agendaDemo('2027-01-15', [[660, 25]]),
        historial: [
          {
            rol: 'assistant',
            texto: r.mensaje.texto ?? '',
            tarjetas: r.mensaje.tarjetas,
          },
          { rol: 'user', texto: 'sí', tarjetas: null },
        ],
      });
      m2.openai.chat
        .mockResolvedValueOnce(pide('confirmar', { ref: 'p8' }))
        .mockResolvedValue(texto('Hecho.'));
      await escribe(m2, 'sí', comoJson(tras), undefined, {
        sesion: DUENO,
        turnos: 4,
      });
      expect(m2.acciones.reservar).toHaveBeenCalledTimes(1);
    });

    /* R7B-2: si el mensaje no nombraba al profesional por su nombre
       («otra igual», «con su peluquero de siempre», «con el mismo»), la
       búsqueda iba con cualquiera y la reserva salía con otra profesional
       sin decirlo. Lucia y Marco, libres el 11 y el 18 a las 10 y a las 11. */
    const LIBRES_DEL_18: Array<[number, number]> = [
      [600, 25],
      [600, 26],
      [660, 25],
      [660, 26],
    ];
    const agendaDel18 = () =>
      agendaDemoDias({
        '2027-01-11': LIBRES_DEL_18,
        '2027-01-18': LIBRES_DEL_18,
      });
    const CON_MARCO_EL_18 = {
      sede_id: 5,
      servicio_id: 191,
      fecha: '2027-01-18',
      hora_preferida: '10:00',
      profesional_id: 26,
    };
    /** Prepara con la hora pedida libre que le enseña la búsqueda. */
    const conLaHoraPedida = (m: Montaje) => () => {
      const vista = loQueVioElModelo(m).slice(-1)[0];
      const libre = vista.hora_pedida_libre as { ref: string } | undefined;
      return Promise.resolve(
        pide('preparar_reserva', { hueco_ref: libre?.ref, cliente_ref: 'k1' }),
      );
    };
    it('R7B-2 · «Resérvale otra igual a Ana para el lunes 18 a las 10» tras su reserva con Marco: se busca y se propone con Marco', async () => {
      const t1 =
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 10 con Marco';
      const m = montar({ datos: datosDemo(), agenda: agendaDel18() });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            ...CON_MARCO_EL_18,
            fecha: '2027-01-11',
          }),
        )
        .mockImplementationOnce(conLaHoraPedida(m))
        .mockResolvedValue(texto('Preparada.'));
      const r1 = await escribe(m, t1, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });
      const tras1 = memoriaFinal(m);
      expect(tras1.propuesta?.reserva?.tramo.profesionalId).toBe(26);

      const m2 = otroTurno('sí', r1, agendaDel18());
      m2.openai.chat
        .mockResolvedValueOnce(pide('confirmar', { ref: tras1.propuesta?.ref }))
        .mockResolvedValue(texto('Hecho.'));
      const r2 = await escribe(m2, 'sí', comoJson(tras1), undefined, {
        sesion: DUENO,
        turnos: 3,
      });
      expect(m2.acciones.reservar).toHaveBeenCalledTimes(1);

      const t3 = 'Resérvale otra igual a Ana para el lunes 18 a las 10';
      const m3 = otroTurno(t3, r2, agendaDel18());
      m3.openai.chat
        .mockResolvedValueOnce(pide('buscar_huecos', CON_MARCO_EL_18))
        .mockImplementationOnce(conLaHoraPedida(m3))
        .mockResolvedValue(texto('Preparada.'));
      await escribe(m3, t3, comoJson(memoriaFinal(m2)), undefined, {
        sesion: DUENO,
        turnos: 5,
      });

      expect(m3.agenda.buscarHuecos).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ profesionalId: 26, horaPreferida: '10:00' }),
      );
      expect(JSON.stringify(loQueVioElModelo(m3))).not.toContain(
        'No filtré por',
      );
      expect(memoriaFinal(m3).propuesta?.reserva?.tramo.profesionalId).toBe(26);
    });

    it.each([
      'con su peluquero de siempre',
      'con el mismo de la última vez',
      'con el otro, el de la última vez',
    ])(
      'R7B-2 · «Resérvale a Ana Molina un corte el lunes 18 de enero a las 10 %s» y el modelo pasa a Marco: se busca y se propone con Marco',
      async (dicho) => {
        const m = montar({ datos: datosDemo(), agenda: agendaDel18() });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Ana Molina' }),
          )
          .mockResolvedValueOnce(pide('buscar_huecos', CON_MARCO_EL_18))
          .mockImplementationOnce(conLaHoraPedida(m))
          .mockResolvedValue(texto('Preparada.'));

        await escribe(
          m,
          `Resérvale a Ana Molina un corte el lunes 18 de enero a las 10 ${dicho}`,
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        expect(m.agenda.buscarHuecos).toHaveBeenNthCalledWith(
          1,
          expect.objectContaining({
            profesionalId: 26,
            horaPreferida: '10:00',
          }),
        );
        expect(memoriaFinal(m).propuesta?.reserva?.tramo.profesionalId).toBe(
          26,
        );
      },
    );

    /* R7B-3: la búsqueda de la reserva de Ana se apuntaba como hecha
       aunque no le diera su hora: si el modelo buscaba primero con Marco
       (no libre a las 16:00) y luego con cualquiera, esa segunda búsqueda
       pasaba a ser de David y se le quitaba la hora. Lucia libre a las
       16:00; Marco, a las 15:00 y a las 17:00. */
    const LIBRES_SIN_MARCO_A_LAS_16: Array<[number, number]> = [
      [540, 25],
      [600, 25],
      [660, 25],
      [900, 26],
      [960, 25],
      [1020, 26],
    ];
    it.each([
      [
        'con Marco, que no puede a las 16:00',
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 con Marco en Demo Centro y busca huecos para David Ortiz ese día',
      ],
      ['sin profesional (el modelo prueba con su lo_habitual)', S4_DEL_11],
    ])(
      'R7B-3 · lo de Ana %s: la segunda búsqueda a las 16:00, con cualquiera, sigue siendo la de Ana y sale su reserva a las 16:00 con Lucia',
      async (_, dijo) => {
        const m = montar({
          datos: datosDemo(),
          agenda: agendaDemoDias({ '2027-01-11': LIBRES_SIN_MARCO_A_LAS_16 }),
        });
        let segunda: Record<string, unknown> | undefined;
        m.openai.chat
          .mockResolvedValueOnce(
            pideVarias([
              ['buscar_cliente', { texto: 'Ana Molina' }],
              ['buscar_cliente', { texto: 'David Ortiz' }],
            ]),
          )
          .mockResolvedValueOnce(
            pide('buscar_huecos', { ...DEL_11_A_LAS_16, profesional_id: 26 }),
          )
          .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
          .mockImplementationOnce(() => {
            segunda = loQueVioElModelo(m).slice(-1)[0];
            const libre = segunda.hora_pedida_libre as
              | { ref: string }
              | undefined;
            return Promise.resolve(
              libre
                ? pide('preparar_reserva', {
                    hueco_ref: libre.ref,
                    cliente_ref: 'k1',
                  })
                : texto('A las 16:00 no hay hueco para Ana.'),
            );
          })
          .mockResolvedValue(texto('He preparado la reserva de Ana.'));

        await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
          sesion: DUENO,
        });

        /* no es de David (k2): es la de la reserva de Ana, sin cliente */
        expect(segunda?.para_cliente ?? null).toBeNull();
        expect(JSON.stringify(segunda)).not.toContain('no pidió hora');
        expect(segunda?.hora_pedida_libre).toEqual(
          expect.objectContaining({
            hora: '16:00',
            profesional: 'Lucia Fernandez',
          }),
        );
        const final = memoriaFinal(m);
        expect(final.propuesta?.clienteId).toBe(36);
        expect(final.propuesta?.reserva).toEqual(
          expect.objectContaining({ dia: '2027-01-11', hora: '16:00' }),
        );
        expect(final.propuesta?.reserva?.tramo.profesionalId).toBe(25);
      },
    );

    /* R7B-6: el modelo hizo dos buscar_huecos iguales y preparó con el
       hueco del primero: la copia salía como otra tarjeta de huecos al
       lado de la propuesta («al elegirlo, esta reserva se descarta») y el
       «sí» siguiente ya no confirmaba (como en la 3607). */
    it('R7B-6 · un solo cliente, dos búsquedas iguales y la reserva con un hueco de la primera: sale solo la propuesta y el «sí» la confirma', async () => {
      const dijo =
        'Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00';
      /* sin sede en el mensaje, la de siempre (undécima ronda): aquí, unos
         cortes en Demo Centro, donde busca */
      const m = montar({
        datos: conHistoria(datosDemo(), { 36: cortesEnCentro() }),
        agenda: agendaDeEnero(),
      });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
        .mockResolvedValueOnce(
          pideVarias([
            ['buscar_huecos', DEL_11_A_LAS_16],
            ['buscar_huecos', DEL_11_A_LAS_16],
          ]),
        )
        .mockImplementationOnce(() => {
          const vistos = loQueVioElModelo(m);
          const delPrimero = vistos[vistos.length - 2].huecos as Array<{
            ref: string;
            hora: string;
          }>;
          return Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: delPrimero.find((h) => h.hora === '16:00')?.ref,
              cliente_ref: 'k1',
            }),
          );
        })
        .mockResolvedValue(texto('He preparado la reserva de Ana.'));

      const r = await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });

      /* la de los clientes (de buscar_cliente) y la propuesta, sin huecos */
      expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual([
        'clientes',
        'resumen',
      ]);
      expect(r.mensaje.texto).not.toContain('esta reserva se descarta');
      expect(r.mensaje.texto).toMatch(/¿La confirmo\? \(o pulsa Confirmar\)$/);
      const tras = memoriaFinal(m);
      expect(tras.propuesta?.reserva?.hora).toBe('16:00');

      const m2 = otroTurno('sí', r, agendaDeEnero());
      m2.openai.chat
        .mockResolvedValueOnce(pide('confirmar', { ref: tras.propuesta?.ref }))
        .mockResolvedValue(texto('Hecho.'));
      await escribe(m2, 'sí', comoJson(tras), undefined, {
        sesion: DUENO,
        turnos: 3,
      });
      expect(m2.acciones.reservar).toHaveBeenCalledTimes(1);
    });

    /* R7B-10: la vuelta de más y la línea final solo salían si el trozo
       de David decía «huecos», «libre» o «disponible». Con «búscale hora»,
       «a qué hora puede venir», «cuándo puede venir» o «búscale … lo de
       siempre», lo de David se perdía sin decirlo. El modelo prepara lo de
       Ana y no hace nada para David, ni en la vuelta de más. */
    it.each([
      'búscale hora a David Ortiz el martes 12 para un corte',
      'mira a qué hora puede venir David Ortiz el martes 12 a cortarse el pelo',
      'mira cuándo puede venir David Ortiz el martes 12 para un corte',
      'búscale a David Ortiz lo de siempre el martes 12',
    ])(
      'R7B-10 · «… en Demo Centro y %s»: la vuelta de más le busca lo de David y, sin nada, sale la línea de lo que falta',
      async (deDavid) => {
        const m = montar({ datos: conLaManicura(), agenda: agendaDeEnero() });
        m.openai.chat
          .mockResolvedValueOnce(
            pideVarias([
              ['buscar_cliente', { texto: 'Ana Molina' }],
              ['buscar_cliente', { texto: 'David Ortiz' }],
            ]),
          )
          .mockResolvedValueOnce(pide('buscar_huecos', DEL_11_A_LAS_16))
          .mockImplementationOnce(() =>
            Promise.resolve(
              pide('preparar_reserva', {
                hueco_ref: refDelHueco(
                  loQueVioElModelo(m),
                  '16:00',
                  'Lucia Fernandez',
                ),
                cliente_ref: 'k1',
              }),
            ),
          )
          .mockResolvedValue(texto('He preparado la reserva de Ana.'));

        const r = await escribe(
          m,
          `Resérvale a Ana Molina un corte el lunes 11 de enero a las 16:00 en Demo Centro y ${deDavid}`,
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        const nota = notasDeSistema(m).find((x) =>
          x.startsWith('Falta lo de «David Ortiz»'),
        );
        expect(nota).toBeDefined();
        expect(nota).not.toContain('usa el de lo de «Ana Molina»');
        if (deDavid.includes('lo de siempre')) {
          expect(nota).toContain('lo_habitual');
        }
        expect(r.mensaje.texto).toMatch(/Lo de David Ortiz aún no está: /);
        expect(memoriaFinal(m).propuesta?.clienteId).toBe(36);
        expect(m.acciones.reservar).not.toHaveBeenCalled();
      },
    );
  });

  /* Undécima ronda (25/12), la decisión del dueño. La pregunta: «Cuando el
     dueño pide una reserva sin decir la sede ni el servicio, y el negocio
     tiene varias sedes, ¿qué debe hacer el asistente?». La respuesta: «Lo
     de siempre y decirlo: usa la sede y el servicio donde más va ese
     cliente, y lo dice («en Demo Playa, donde suele venir»). Si el cliente
     es nuevo, pregunta.» Con las citas de verdad de la demo. */
  describe('undécima ronda · lo de siempre, por decisión del dueño', () => {
    const MARINA = { id: 127, nombre: 'Marina Nunez' };
    /** La cartera de la demo con Marina Nunez (su única cita, anulada: es nueva). */
    function conMarina(datos: ReturnType<typeof datosDemo>) {
      const deLaCartera = datos.users.findMany.getMockImplementation() as
        | ((q: { where: unknown }) => Promise<unknown[]>)
        | undefined;
      datos.users.findMany.mockImplementation((q: { where: unknown }) =>
        JSON.stringify(q.where).includes(`"contains":"${MARINA.nombre}"`)
          ? Promise.resolve([
              {
                id: MARINA.id,
                email: 'cliente127@bookmydemo.es',
                UserData: { name: MARINA.nombre, phone: '+34 600 000 127' },
                _count: { Appointment: 0 },
              },
            ])
          : (deLaCartera?.(q) ?? Promise.resolve([])),
      );
      return datos;
    }
    const conLasCitas = () =>
      conHistoria(datosDemo(), {
        36: CITAS_DE_ANA,
        43: CITAS_DE_DAVID,
        44: CITAS_DE_CLARA,
        [MARINA.id]: [[971, 6, 191, 27, 'CANCELLED', '2027-01-13T16:00:00Z']],
      });
    /** El martes 12 a las 10:00: Lucia en Demo Centro y Paula en Demo Playa. */
    const agendaDel12 = () =>
      agendaDemo('2027-01-12', [
        [600, 25],
        [600, 27],
      ]);
    const EL_12_A_LAS_10 = {
      servicio_id: 191,
      fecha: '2027-01-12',
      hora_preferida: '10:00',
    };
    const resumenes = (m: Montaje) => auditoria(m).map((u) => u.resumen);
    /** Lo que hizo el modelo: buscar en esas sedes y preparar el de las 10:00 con Paula. */
    function buscaYPrepara(m: Montaje, sedes: number[], cliente_ref = 'k1') {
      for (const sede_id of sedes) {
        m.openai.chat.mockResolvedValueOnce(
          pide('buscar_huecos', { ...EL_12_A_LAS_10, sede_id }),
        );
      }
      m.openai.chat
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '10:00',
                'Paula Gomez',
              ),
              cliente_ref,
            }),
          ),
        )
        .mockResolvedValue(texto('He preparado la reserva.'));
    }

    it('vivo 25/12 · 3764 → 3765 · «Resérvale a Ana Molina un corte el martes 12 de enero a las 10»: el modelo busca en Demo Centro, pero sus cortes son en Demo Playa: la búsqueda va allí y la reserva sale en Demo Playa', async () => {
      const m = montar({ datos: conLasCitas(), agenda: agendaDel12() });
      m.openai.chat.mockResolvedValueOnce(
        pide('buscar_cliente', { texto: 'Ana Molina' }),
      );
      buscaYPrepara(m, [5, 6]);

      const r = await escribe(
        m,
        'Resérvale a Ana Molina un corte el martes 12 de enero a las 10',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );
      expect(r.mensaje.texto).toBe(
        'He preparado la reserva de Corte de pelo para Ana Molina, el martes 12 de enero a las 10:00 con Paula Gomez en Demo Playa, donde suele venir. ¿La confirmo? (o pulsa Confirmar)',
      );

      expect(resumenes(m)).toContain(
        'huecos: sin sede en el mensaje, la de siempre del cliente 36 es la 6, no la 5',
      );
      const vistos = loQueVioElModelo(m);
      expect(String(vistos[1].error)).toContain(
        'Para «Ana Molina» el mensaje no dice la sede, así que es la suya de siempre: «Demo Playa» (sede_id 6), donde suele venir.',
      );
      expect(String(vistos[1].error)).toContain('Busca con sede_id 6');
      /* a la agenda solo llega la de Demo Playa (y la revalidación) */
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalledWith(
        expect.objectContaining({ sedeId: 5 }),
      );
      expect(String(vistos[2].nota)).toContain(
        'es la suya de siempre, «Demo Playa», donde suele venir',
      );
      const final = memoriaFinal(m);
      expect(final.propuesta?.reserva).toEqual(
        expect.objectContaining({ sedeId: 6, hora: '10:00' }),
      );
      expect(final.propuesta?.reserva?.tramo.profesionalId).toBe(27);
      expect(final.propuesta?.deSiempre).toEqual({ sede: true });
      expect(m.acciones.reservar).not.toHaveBeenCalled();
    });

    it.each([
      ['3744 → 3745 (buscó en Demo Playa)', [6]],
      ['3766 → 3767 (buscó en las dos)', [5, 6]],
    ])(
      'vivo 25/12 · %s · «…, que luego se va a la playa» no nombra la sede: la reserva va a Demo Playa porque sus cortes son allí',
      async (_caso, sedes) => {
        const m = montar({ datos: conLasCitas(), agenda: agendaDel12() });
        m.openai.chat.mockResolvedValueOnce(
          pide('buscar_cliente', { texto: 'Ana Molina' }),
        );
        buscaYPrepara(m, sedes);

        await escribe(
          m,
          'Resérvale a Ana Molina un corte el martes 12 de enero a las 10, que luego se va a la playa',
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        const errores = resumenes(m).filter((x) =>
          x.startsWith('huecos: sin sede en el mensaje'),
        );
        expect(errores).toEqual(
          sedes.includes(5)
            ? [
                'huecos: sin sede en el mensaje, la de siempre del cliente 36 es la 6, no la 5',
              ]
            : [],
        );
        const final = memoriaFinal(m);
        expect(final.propuesta?.reserva?.sedeId).toBe(6);
        /* la sede salió de lo de siempre, no de «la playa» */
        expect(final.propuesta?.deSiempre).toEqual({ sede: true });
        expect(m.acciones.reservar).not.toHaveBeenCalled();
      },
    );

    it('cliente nuevo (Marina Nunez, solo una cita anulada): no se busca ni se prepara nada; que pregunte en qué sede', async () => {
      const m = montar({
        datos: conMarina(conLasCitas()),
        agenda: agendaDel12(),
      });
      m.openai.chat
        .mockResolvedValueOnce(
          pide('buscar_cliente', { texto: 'Marina Nunez' }),
        )
        .mockResolvedValueOnce(
          pide('buscar_huecos', { ...EL_12_A_LAS_10, sede_id: 5 }),
        )
        .mockResolvedValue(
          texto(
            '¿En qué sede le reservo a Marina Nunez: Demo Centro o Demo Playa?',
          ),
        );

      const r = await escribe(
        m,
        'Resérvale a Marina Nunez un corte el martes 12 de enero a las 10',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(resumenes(m)).toContain(
        'huecos: sin sede en el mensaje y el cliente 127 no tiene una de siempre: que pregunte',
      );
      expect(String(loQueVioElModelo(m)[1].error)).toContain(
        '«¿En qué sede le reservo a Marina Nunez: Demo Centro o Demo Playa?»',
      );
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
      expect(memoriaFinal(m).propuesta).toBeNull();
      expect(r.mensaje.texto).toBe(
        '¿En qué sede le reservo a Marina Nunez: Demo Centro o Demo Playa?',
      );
      expect(r.mensaje.tarjetas.map((t) => t.tipo)).not.toContain('resumen');
      expect(m.acciones.reservar).not.toHaveBeenCalled();
    });

    it('Clara Nunez: un solo corte hecho, en Demo Playa (los de Demo Centro, anulados): con una sola visita no tiene sede de siempre y se pregunta en cuál (R8A-12; «allí no se hace», en R8A-8 b)', async () => {
      /* el masaje, solo en Demo Centro */
      const datos = conLasCitas();
      datos.serviceSedeProfesional.findMany.mockImplementation(
        ({ where }: { where: unknown }) => {
          const ids = sedesDelWhere(where);
          return Promise.resolve(
            [25, 26]
              .filter(() => !ids || ids.includes(5))
              .map((id) => ({
                sedeId: 5,
                serviceId: 196,
                profesional: { id, nombre: EQUIPO[id].nombre },
                service: {
                  translations: [{ language: 'es', name: 'Masaje relajante' }],
                  prices: [{ amount: 35, duration: 60, currency: 'EUR' }],
                },
                sede: {
                  nombre: 'Demo Centro',
                  empresa: { country: { moneda: 'EUR' } },
                },
              })),
          );
        },
      );
      const m = montar({ datos, agenda: agendaDel12() });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Clara Nunez' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            servicio_id: 196,
            sede_id: 5,
            fecha: '2027-01-12',
            hora_preferida: '10:00',
          }),
        )
        .mockResolvedValue(
          texto(
            '¿En qué sede le reservo a Clara Nunez: Demo Centro o Demo Playa?',
          ),
        );

      await escribe(
        m,
        'Resérvale a Clara Nunez un masaje relajante el martes 12 de enero a las 10',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(resumenes(m)).toContain(
        'huecos: sin sede en el mensaje y el cliente 44 no tiene una de siempre: que pregunte',
      );
      expect(String(loQueVioElModelo(m)[1].error)).toContain(
        '(solo ha venido una vez en los últimos 6 meses): no busques ni prepares nada. Pregúntale de tú en qué sede, en una frase: «¿En qué sede le reservo a Clara Nunez: Demo Centro o Demo Playa?»',
      );
      expect(String(loQueVioElModelo(m)[1].error)).not.toContain('suele venir');
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
      expect(memoriaFinal(m).propuesta).toBeNull();
    });

    it('con la sede dicha («en Demo Centro») o un profesional («con Lucia»), la de siempre no cambia nada', async () => {
      for (const mensaje of [
        'Resérvale a Ana Molina un corte el martes 12 de enero a las 10 en Demo Centro',
        'Resérvale a Ana Molina un corte con Lucia el martes 12 de enero a las 10',
      ]) {
        const m = montar({ datos: conLasCitas(), agenda: agendaDel12() });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Ana Molina' }),
          )
          .mockResolvedValueOnce(
            pide('buscar_huecos', { ...EL_12_A_LAS_10, sede_id: 5 }),
          )
          .mockImplementationOnce(() =>
            Promise.resolve(
              pide('preparar_reserva', {
                hueco_ref: refDelHueco(
                  loQueVioElModelo(m),
                  '10:00',
                  'Lucia Fernandez',
                ),
                cliente_ref: 'k1',
              }),
            ),
          )
          .mockResolvedValue(texto('He preparado la reserva.'));

        const r = await escribe(m, mensaje, memoriaNegocioVacia(), undefined, {
          sesion: DUENO,
        });
        /* la sede la dijo él: el texto no dice «donde suele venir» */
        expect(r.mensaje.texto).toBe(
          'He preparado la reserva de Corte de pelo para Ana Molina, el martes 12 de enero a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
        );
        expect(memoriaFinal(m).propuesta?.deSiempre).toBeUndefined();

        expect(
          resumenes(m).filter((x) => x.includes('sin sede en el mensaje')),
        ).toEqual([]);
        expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
          expect.objectContaining({ sedeId: 5 }),
        );
        const vistos = loQueVioElModelo(m);
        expect(vistos[1].de_siempre).toBeUndefined();
        expect(memoriaFinal(m).huecos.every((h) => !h.deSiempre)).toBe(true);
      }
    });

    it('el admin de Demo Centro sigue con su sede: la de siempre de Ana (Demo Playa) no se mira', async () => {
      const m = montar({ datos: conLasCitas(), agenda: agendaDel12() });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Ana Molina' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', { ...EL_12_A_LAS_10, sede_id: 5 }),
        )
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '10:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValue(texto('He preparado la reserva.'));

      await escribe(
        m,
        'Resérvale a Ana Molina un corte el martes 12 de enero a las 10',
        memoriaNegocioVacia(),
        undefined,
        { sesion: ADMIN_CENTRO },
      );

      expect(
        resumenes(m).filter((x) => x.includes('sin sede en el mensaje')),
      ).toEqual([]);
      const final = memoriaFinal(m);
      expect(final.propuesta?.reserva?.sedeId).toBe(5);
      expect(final.propuesta?.deSiempre).toBeUndefined();
    });

    /* (Revisión R8A-3: si el mensaje anterior preguntaba quién está libre,
       el hueco que se le enseñó es el que elige y vale; ver «R8A-3».) */
    it('un hueco sin cliente de antes en Demo Centro (sin «¿quién está libre…?» en el mensaje anterior) no se prepara para Ana sin decirlo: que busque en Demo Playa', async () => {
      const m = montar({ datos: conLasCitas(), agenda: agendaDel12() });
      const sinCliente = memoriaNegocioVacia();
      sinCliente.contador = 3;
      sinCliente.clientes = [
        {
          ref: 'k1',
          ...ANA_MOLINA,
          deFuera: false,
          creadoAqui: false,
          turno: 2,
        },
      ];
      sinCliente.huecos = [
        {
          ref: 'h2',
          sedeId: 5,
          sede: 'Demo Centro',
          dia: '2027-01-12',
          hora: '10:00',
          profesionalId: 25,
          profesional: 'Lucia Fernandez',
          citaId: null,
          clienteId: null,
          turno: 2,
          tramo: {
            servicioId: 191,
            servicio: 'Corte de pelo',
            profesionalId: 25,
            profesional: 'Lucia Fernandez',
            inicio: enMadrid('2027-01-12', 600).toISOString(),
            fin: enMadrid('2027-01-12', 630).toISOString(),
            duracion: 30,
            importe: 18,
            moneda: 'EUR',
          },
        },
      ];
      m.openai.chat
        .mockResolvedValueOnce(
          pide('preparar_reserva', { hueco_ref: 'h2', cliente_ref: 'k1' }),
        )
        .mockResolvedValue(texto('Te busco sus huecos en Demo Playa.'));

      await escribe(m, 'Resérvaselo a Ana Molina', sinCliente, undefined, {
        sesion: DUENO,
        turnos: 3,
      });

      expect(resumenes(m)).toContain(
        'preparar_reserva: sin sede en el mensaje, la de siempre del cliente 36 es la 6, no la 5',
      );
      expect(String(loQueVioElModelo(m)[0].error)).toContain(
        'Ese hueco es de otra sede: no lo prepares. Busca sus huecos con buscar_huecos con sede_id 6',
      );
      expect(memoriaFinal(m).propuesta).toBeNull();
    });
  });

  /* Undécima ronda, 4a (vivo 25/12, 3768 → 3769): la hora libre de la
     búsqueda solo empujaba a preparar «ya» la reserva si el trozo no
     nombraba otra sede, y para eso bastaba «playa» suelta: con «…, que
     luego se va a la playa» no salió el empujón y el modelo preguntó
     «¿Preparo la reserva?». Ahora solo cuenta una sede nombrada como un
     sitio (como en la búsqueda, R6A-8 y R7A-3). */
  it.each([
    'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que luego se va a la playa',
    'Resérvale a Elena Soto un corte el viernes 15 de enero a las 10, que el sábado se va a Playa del Carmen',
  ])(
    'vivo 25/12 · 3768 → 3769 · «%s»: la hora libre en Demo Centro empuja a preparar ya su reserva',
    async (dijo) => {
      const m = montar({
        datos: conElena(datosDemo()),
        agenda: agendaDemo('2027-01-15', [[600, 25]]),
      });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Elena Soto' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2027-01-15',
            hora_preferida: '10:00',
          }),
        )
        .mockResolvedValue(
          texto(
            'El viernes 15 de enero a las 10:00 está libre para el corte de Elena Soto en Demo Centro. ¿Preparo la reserva?',
          ),
        );

      await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });

      const vio = loQueVioElModelo(m)[1];
      expect(vio.error).toBeUndefined();
      expect(vio.hora_pedida_libre).toEqual(
        expect.objectContaining({
          hora: '10:00',
          profesional: 'Lucia Fernandez',
        }),
      );
      expect(String(vio.nota)).toContain(
        'prepara ya la reserva con preparar_reserva, ese hueco y k1',
      );
    },
  );

  describe('undécima ronda · el servicio de siempre, por decisión del dueño', () => {
    /** Los seis servicios de la demo, con su precio y su duración de verdad. */
    const SERVICIOS: Record<
      number,
      { es: string; en: string; importe: number; duracion: number }
    > = {
      191: { es: 'Corte de pelo', en: 'Haircut', importe: 18, duracion: 30 },
      192: {
        es: 'Color y mechas',
        en: 'Color and highlights',
        importe: 55,
        duracion: 90,
      },
      193: {
        es: 'Manicura semipermanente',
        en: 'Gel manicure',
        importe: 25,
        duracion: 45,
      },
      194: {
        es: 'Pedicura spa',
        en: 'Spa pedicure',
        importe: 30,
        duracion: 50,
      },
      195: {
        es: 'Tratamiento facial',
        en: 'Facial treatment',
        importe: 40,
        duracion: 60,
      },
      196: {
        es: 'Masaje relajante',
        en: 'Relaxing massage',
        importe: 45,
        duracion: 60,
      },
    };
    /** El catálogo de verdad: los seis en las dos sedes, cada uno con los dos de su sede. */
    function conElCatalogo(datos: ReturnType<typeof datosDemo>) {
      const filas = Object.entries(SERVICIOS).flatMap(([id, sv]) =>
        Object.entries(EQUIPO).map(([pro, p]) => ({
          sedeId: p.sedeId,
          serviceId: Number(id),
          profesional: { id: Number(pro), nombre: p.nombre },
          service: {
            translations: [
              { language: 'es', name: sv.es },
              { language: 'en', name: sv.en },
            ],
            prices: [
              { amount: sv.importe, duration: sv.duracion, currency: 'EUR' },
            ],
          },
          sede: {
            nombre: p.sedeId === 5 ? 'Demo Centro' : 'Demo Playa',
            empresa: { country: { moneda: 'EUR' } },
          },
        })),
      );
      datos.serviceSedeProfesional.findMany.mockImplementation(
        ({ where }: { where: unknown }) => {
          const ids = sedesDelWhere(where);
          return Promise.resolve(
            filas.filter((r) => !ids || ids.includes(r.sedeId)),
          );
        },
      );
      return datos;
    }
    /** La agenda de ese día con el servicio que se busca (su nombre y su duración). */
    function agendaDeServicios(dia: string, libres: Array<[number, number]>) {
      return {
        buscarHuecos: jest.fn(
          (a: {
            sedeId: number;
            servicioId: number;
            fecha?: string | null;
            profesionalId?: number | null;
            soloInicioMin?: number;
            idioma?: string;
          }) => {
            const sv = SERVICIOS[a.servicioId];
            const elDia = a.fecha ?? dia;
            const huecos = (elDia === dia ? libres : [])
              .filter(([, pro]) => EQUIPO[pro].sedeId === a.sedeId)
              .filter(
                ([, pro]) => a.profesionalId == null || pro === a.profesionalId,
              )
              .filter(
                ([min]) => a.soloInicioMin == null || min === a.soloInicioMin,
              )
              .map(([min, pro]) => ({
                dia: elDia,
                inicioMin: min,
                profesionalId: pro,
                profesional: EQUIPO[pro].nombre,
                tramos: [
                  {
                    servicioId: a.servicioId,
                    duracion: sv.duracion,
                    inicio: enMadrid(elDia, min),
                    fin: enMadrid(elDia, min + sv.duracion),
                  },
                ],
              }));
            const tarifa = {
              importe: sv.importe,
              duracion: sv.duracion,
              moneda: 'EUR',
            };
            return Promise.resolve({
              ok: true as const,
              sede: {
                id: a.sedeId,
                nombre: a.sedeId === 5 ? 'Demo Centro' : 'Demo Playa',
                direccion: null,
              },
              zona: 'Europe/Madrid',
              servicio: {
                id: a.servicioId,
                nombre: a.idioma === 'en' ? sv.en : sv.es,
                tarifa,
                tarifas: [tarifa],
              },
              extra: null,
              diaPedido: elDia,
              dia: elDia,
              huecos,
              libresEseDia: huecos.length,
              otrosDias: [],
            });
          },
        ),
      };
    }
    const MARINA = { id: 127, nombre: 'Marina Nunez' };
    /** La demo con el catálogo de verdad, las citas de verdad y Marina Nunez (nueva) en la cartera. */
    function demo() {
      const datos = conElCatalogo(
        conHistoria(conElena(datosDemo()), {
          43: CITAS_DE_DAVID,
          [MARINA.id]: [[971, 6, 191, 27, 'CANCELLED', '2027-01-13T16:00:00Z']],
        }),
      );
      const deLaCartera = datos.users.findMany.getMockImplementation() as
        | ((q: { where: unknown }) => Promise<unknown[]>)
        | undefined;
      datos.users.findMany.mockImplementation((q: { where: unknown }) =>
        JSON.stringify(q.where).includes(`"contains":"${MARINA.nombre}"`)
          ? Promise.resolve([
              {
                id: MARINA.id,
                email: 'cliente127@bookmydemo.es',
                UserData: { name: MARINA.nombre, phone: '+34 600 000 127' },
                _count: { Appointment: 0 },
              },
            ])
          : (deLaCartera?.(q) ?? Promise.resolve([])),
      );
      return datos;
    }
    /** El lunes 11 a las 17:00: Lucia en Demo Centro y Paula en Demo Playa. */
    const agendaDel11 = () =>
      agendaDeServicios('2027-01-11', [
        [1020, 25],
        [1020, 27],
      ]);
    const A_LAS_17 = { fecha: '2027-01-11', hora_preferida: '17:00' };
    const resumenes = (m: Montaje) => auditoria(m).map((u) => u.resumen);
    const D3732 =
      'Busca huecos para David Ortiz el lunes 11 de enero por la tarde y se lo reservas a las 17';

    it('vivo 25/12 · 3732 → 3734 · «Busca huecos para David Ortiz el lunes 11 de enero por la tarde y se lo reservas a las 17»: sin servicio en el mensaje, el suyo de siempre (la manicura, en Demo Centro, donde se la hace); el corte no vale', async () => {
      const m = montar({ datos: demo(), agenda: agendaDel11() });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', { ...A_LAS_17, sede_id: 5, servicio_id: 191 }),
        )
        .mockResolvedValueOnce(
          pide('buscar_huecos', { ...A_LAS_17, sede_id: 5, servicio_id: 193 }),
        )
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '17:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValue(texto('He preparado la reserva de David.'));

      const r = await escribe(m, D3732, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });

      expect(resumenes(m)).toContain(
        'huecos: sin servicio en el mensaje, el de siempre del cliente 43 es el 193, no el 191',
      );
      /* el texto fijo lo dice (y el filtro lo deja pasar); la tarjeta, como siempre */
      expect(r.mensaje.texto).toBe(
        'He preparado la reserva de Manicura semipermanente, su servicio de siempre, para David Ortiz, el lunes 11 de enero a las 17:00 con Lucia Fernandez en Demo Centro, donde suele venir. ¿La confirmo? (o pulsa Confirmar)',
      );
      expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual([
        'clientes',
        'resumen',
      ]);
      expect(JSON.stringify(r.mensaje.tarjetas)).not.toMatch(
        /siempre|suele|deSiempre/,
      );
      const vistos = loQueVioElModelo(m);
      expect(vistos[1].error).toBe(
        'Para «David Ortiz» el mensaje no dice el servicio, así que es el suyo de siempre: «Manicura semipermanente» (servicio_id 193). Busca con servicio_id 193 y sede_id 5 («Demo Centro», donde suele venir). No le preguntes el servicio: díselo («Manicura semipermanente, su servicio de siempre»).',
      );
      /* a la agenda no llega el corte */
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalledWith(
        expect.objectContaining({ servicioId: 191 }),
      );
      expect(vistos[2].de_siempre).toEqual({
        sede: 'Demo Centro',
        servicio: 'Manicura semipermanente',
      });
      expect(String(vistos[2].nota)).toContain(
        'son los de siempre, «Manicura semipermanente» en «Demo Centro», donde suele venir',
      );
      expect(String(vistos[2].nota)).toContain('prepara ya la reserva');
      const final = memoriaFinal(m);
      expect(final.propuesta?.reserva).toEqual(
        expect.objectContaining({
          sedeId: 5,
          dia: '2027-01-11',
          hora: '17:00',
        }),
      );
      expect(final.propuesta?.reserva?.tramo).toEqual(
        expect.objectContaining({ servicioId: 193, profesionalId: 25 }),
      );
      expect(final.propuesta?.deSiempre).toEqual({
        sede: true,
        servicio: true,
      });
      expect(m.acciones.reservar).not.toHaveBeenCalled();
    });

    /** El modelo de la 3732: busca el corte, el servidor le da la manicura, la busca y prepara la de las 17:00 con Lucia. */
    function comoEnLa3732(m: Montaje) {
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', { ...A_LAS_17, sede_id: 5, servicio_id: 191 }),
        )
        .mockResolvedValueOnce(
          pide('buscar_huecos', { ...A_LAS_17, sede_id: 5, servicio_id: 193 }),
        )
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '17:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValue(texto('Done.'));
    }

    it('3732 en inglés: el texto fijo dice «usual» y «where he usually goes»', async () => {
      const m = montar({ datos: demo(), agenda: agendaDel11() });
      comoEnLa3732(m);

      const r = await escribe(
        m,
        'Find a slot for David Ortiz on Monday 11 January in the afternoon and book him in at 17:00',
        memoriaNegocioVacia(),
        undefined,
        { sesion: { ...DUENO, idioma: 'en' } },
      );

      expect(memoriaFinal(m).propuesta?.deSiempre).toEqual({
        sede: true,
        servicio: true,
      });
      expect(r.mensaje.texto).toBe(
        "I've prepared David Ortiz's usual Gel manicure booking for Monday 11 January at 17:00 with Lucia Fernandez at Demo Centro, where he usually goes. Shall I confirm it? (or press Confirm)",
      );
    });

    it('3732 · el turno siguiente, si el modelo vuelve a pedir el «sí» sin la tarjeta, «Aquí tienes otra vez…» también lo dice (y no se confirma nada)', async () => {
      const m = montar({ datos: demo(), agenda: agendaDel11() });
      comoEnLa3732(m);
      const r1 = await escribe(m, D3732, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });
      const tras1 = memoriaFinal(m);

      const m2 = montar({
        datos: demo(),
        agenda: agendaDel11(),
        historial: [
          {
            rol: 'assistant',
            texto: r1.mensaje.texto ?? '',
            tarjetas: r1.mensaje.tarjetas,
          },
          { rol: 'user', texto: D3732, tarjetas: null },
        ],
      });
      m2.openai.chat.mockResolvedValue(
        texto('¿Te confirmo la reserva de David para el lunes a las 17:00?'),
      );
      const r2 = await escribe(
        m2,
        'Sí 👍',
        tras1 as unknown as Prisma.JsonValue,
        undefined,
        { sesion: DUENO, turnos: 3 },
      );

      /* con «Aún no la he confirmado.» delante: era un «sí» (4b) */
      expect(r2.mensaje.texto).toBe(
        'Aún no la he confirmado. Aquí tienes otra vez la reserva de Manicura semipermanente, su servicio de siempre, para David Ortiz, el lunes 11 de enero a las 17:00 con Lucia Fernandez en Demo Centro, donde suele venir. ¿La confirmo? (o pulsa Confirmar)',
      );
      expect(r2.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['resumen']);
      expect(m2.acciones.reservar).not.toHaveBeenCalled();
    });

    it('3732 · si el modelo busca un servicio que no es («cita»), buscar_servicio le da el suyo de siempre y dónde, y que no pregunte', async () => {
      const m = montar({ datos: demo(), agenda: agendaDel11() });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(pide('buscar_servicio', { texto: 'cita' }))
        .mockResolvedValue(texto('Te busco su manicura.'));

      await escribe(m, D3732, memoriaNegocioVacia(), undefined, {
        sesion: DUENO,
      });

      const vio = loQueVioElModelo(m)[1];
      expect(vio.servicio_de_siempre).toEqual({
        cliente: 'k1',
        servicio_id: 193,
        nombre: 'Manicura semipermanente',
        sede_id: 5,
        sede: 'Demo Centro',
      });
      expect(String(vio.nota)).toContain(
        'para «David Ortiz» es el suyo de siempre, «Manicura semipermanente» (servicio_id 193), en «Demo Centro» (sede_id 5), donde suele venir.',
      );
      expect(String(vio.nota)).toContain('No le preguntes qué servicio');
    });

    it('sin un servicio de siempre (Elena Soto: tantas manicuras como tratamientos faciales): no se busca nada; que pregunte qué servicio', async () => {
      const m = montar({
        datos: demo(),
        agenda: agendaDeServicios('2027-01-15', [[600, 25]]),
      });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Elena Soto' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2027-01-15',
            hora_preferida: '10:00',
          }),
        )
        .mockResolvedValue(texto('¿Qué servicio le reservo a Elena Soto?'));

      await escribe(
        m,
        'Resérvale a Elena Soto el viernes 15 de enero a las 10',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(loQueVioElModelo(m)[1].error).toBe(
        'Para «Elena Soto» el mensaje no dice el servicio y no tiene uno de siempre (no se ha hecho uno más que los otros): no busques ni prepares nada. Pregúntale de tú qué servicio, en una frase: «¿Qué servicio le reservo a Elena Soto?».',
      );
      expect(resumenes(m)).toContain(
        'huecos: sin servicio en el mensaje y el cliente 42 no tiene uno de siempre: que pregunte',
      );
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
      expect(memoriaFinal(m).propuesta).toBeNull();
    });

    it('cliente nuevo (Marina Nunez) sin servicio ni sede en el mensaje: una sola pregunta por las dos cosas', async () => {
      const m = montar({ datos: demo(), agenda: agendaDel11() });
      m.openai.chat
        .mockResolvedValueOnce(
          pide('buscar_cliente', { texto: 'Marina Nunez' }),
        )
        .mockResolvedValueOnce(
          pide('buscar_huecos', { ...A_LAS_17, sede_id: 5, servicio_id: 191 }),
        )
        .mockResolvedValue(texto('¿Qué le reservo?'));

      await escribe(
        m,
        'Resérvale a Marina Nunez el lunes 11 de enero a las 17',
        memoriaNegocioVacia(),
        undefined,
        { sesion: DUENO },
      );

      expect(loQueVioElModelo(m)[1].error).toBe(
        'Para «Marina Nunez» el mensaje no dice el servicio y no tiene uno de siempre (no tiene citas en tus sedes de los últimos 6 meses): no busques ni prepares nada. Pregúntale de tú qué servicio y en qué sede, en una frase: «¿Qué servicio le reservo a Marina Nunez, y en qué sede: Demo Centro o Demo Playa?».',
      );
      expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
    });

    it.each([
      ['un tinte', 192, 'Color y mechas'],
      ['las uñas', 193, 'Manicura semipermanente'],
    ])(
      'control · «Resérvale a David Ortiz %s…» dice un servicio (aunque no se llame así): vale lo que busque el modelo, y solo la sede sale de lo de siempre',
      async (dicho, servicio_id, nombre) => {
        const m = montar({ datos: demo(), agenda: agendaDel11() });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'David Ortiz' }),
          )
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              ...A_LAS_17,
              sede_id: servicio_id === 193 ? 5 : 6,
              servicio_id,
            }),
          )
          .mockResolvedValue(texto('Te dejo sus huecos.'));

        await escribe(
          m,
          `Resérvale a David Ortiz ${dicho} el lunes 11 de enero a las 17`,
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        const vio = loQueVioElModelo(m)[1];
        expect(vio.error).toBeUndefined();
        expect(vio.de_siempre).toEqual({
          sede: servicio_id === 193 ? 'Demo Centro' : 'Demo Playa',
        });
        expect(JSON.stringify(vio)).not.toContain('su servicio de siempre');
        expect(String(vio.nota)).not.toContain(nombre + ', su servicio');
      },
    );

    it('el admin de Demo Centro: su sede no cambia; solo el servicio sale de lo de siempre (sus manicuras en Demo Centro)', async () => {
      const m = montar({ datos: demo(), agenda: agendaDel11() });
      m.openai.chat
        .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'David Ortiz' }))
        .mockResolvedValueOnce(
          pide('buscar_huecos', { ...A_LAS_17, sede_id: 5, servicio_id: 191 }),
        )
        .mockResolvedValueOnce(
          pide('buscar_huecos', { ...A_LAS_17, sede_id: 5, servicio_id: 193 }),
        )
        .mockImplementationOnce(() =>
          Promise.resolve(
            pide('preparar_reserva', {
              hueco_ref: refDelHueco(
                loQueVioElModelo(m),
                '17:00',
                'Lucia Fernandez',
              ),
              cliente_ref: 'k1',
            }),
          ),
        )
        .mockResolvedValue(texto('He preparado la reserva de David.'));

      const r = await escribe(
        m,
        'Resérvale a David Ortiz el lunes 11 de enero a las 17',
        memoriaNegocioVacia(),
        undefined,
        { sesion: ADMIN_CENTRO },
      );
      /* su sede no es de lo de siempre: solo el servicio */
      expect(r.mensaje.texto).toBe(
        'He preparado la reserva de Manicura semipermanente, su servicio de siempre, para David Ortiz, el lunes 11 de enero a las 17:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
      );

      expect(loQueVioElModelo(m)[1].error).toBe(
        'Para «David Ortiz» el mensaje no dice el servicio, así que es el suyo de siempre: «Manicura semipermanente» (servicio_id 193). Busca con servicio_id 193. No le preguntes el servicio: díselo («Manicura semipermanente, su servicio de siempre»).',
      );
      const final = memoriaFinal(m);
      expect(final.propuesta?.reserva?.sedeId).toBe(5);
      expect(final.propuesta?.reserva?.tramo.servicioId).toBe(193);
      expect(final.propuesta?.deSiempre).toEqual({ servicio: true });
    });

    /* Revisión de la undécima ronda (R8A-* y R8B-*, 25/12): un caso por
       hallazgo, sacado de la entrada de la revisión, con la demo de la
       empresa 3, el catálogo de verdad y las citas de verdad de dev. */
    describe('revisión de la undécima ronda · R8A y R8B', () => {
      /** La demo de antes con las citas de Ana y de Clara también. */
      const todaLaDemo = () =>
        conHistoria(demo(), { 36: CITAS_DE_ANA, 44: CITAS_DE_CLARA });
      /** El martes 12 a las 10:00: Lucia en Demo Centro y Paula en Demo Playa. */
      const agendaDel12 = () =>
        agendaDeServicios('2027-01-12', [
          [600, 25],
          [600, 27],
        ]);
      const NOMBRE_DE_SEDE: Record<number, string> = {
        5: 'Demo Centro',
        6: 'Demo Playa',
      };
      const QUIEN_EN: Record<number, string> = {
        5: 'Lucia Fernandez',
        6: 'Paula Gomez',
      };
      /** Lo que dicen las búsquedas y preparaciones de lo de siempre (sus errores). */
      const deLoDeSiempre = (m: Montaje) =>
        resumenes(m).filter((x) =>
          /sin (?:sede|servicio) en el mensaje/.test(x),
        );
      /**
       * Lo que hace el modelo: busca al cliente (si se dice), busca en esas
       * sedes ese servicio (por defecto el corte del martes 12 a las 10) y
       * prepara el hueco de esa hora de la última sede.
       */
      function buscaYPrepara(
        m: Montaje,
        o: {
          cliente?: string;
          sedes: number[];
          servicio_id?: number;
          fecha?: string;
          hora?: string;
          ref?: string;
        },
      ) {
        if (o.cliente) {
          m.openai.chat.mockResolvedValueOnce(
            pide('buscar_cliente', { texto: o.cliente }),
          );
        }
        const hora = o.hora ?? '10:00';
        for (const sede_id of o.sedes) {
          m.openai.chat.mockResolvedValueOnce(
            pide('buscar_huecos', {
              sede_id,
              servicio_id: o.servicio_id ?? 191,
              fecha: o.fecha ?? '2027-01-12',
              hora_preferida: hora,
            }),
          );
        }
        const ultima = o.sedes[o.sedes.length - 1];
        m.openai.chat
          .mockImplementationOnce(() =>
            Promise.resolve(
              pide('preparar_reserva', {
                hueco_ref: refDelHueco(
                  loQueVioElModelo(m),
                  hora,
                  QUIEN_EN[ultima],
                ),
                cliente_ref: o.ref ?? 'k1',
              }),
            ),
          )
          .mockResolvedValue(texto('He preparado la reserva.'));
      }
      /** Un cliente ya conocido en la conversación (k1). */
      const conocido = (c: { id: number; nombre: string }): MemoriaNegocio => ({
        ...memoriaNegocioVacia(),
        contador: 1,
        clientes: [
          {
            ref: 'k1',
            ...c,
            contacto: `…${c.id}`,
            deFuera: false,
            creadoAqui: false,
            turno: 2,
          },
        ],
        clienteFoco: c.id,
      });

      /* R8B-1 y R8B-2: la sede dicha en minúscula con su artículo («en el
         centro», «en la playa») o excluida así («pero no en la playa») no
         contaba como dicha, y lo de siempre la pisaba. */
      it.each([
        [
          'R8B-1 (a)',
          'Ana Molina',
          'Resérvale a Ana Molina un corte el martes 12 de enero a las 10 en el centro',
          5,
        ],
        [
          'R8B-1 (b)',
          'Elena Soto',
          'Resérvale a Elena Soto un corte el martes 12 de enero a las 10 en la playa',
          6,
        ],
        [
          'R8B-2',
          'Ana Molina',
          'Resérvale a Ana Molina un corte el martes 12 de enero a las 10, pero no en la playa',
          5,
        ],
        [
          'R8B-2',
          'Ana Molina',
          'Resérvale a Ana Molina un corte el martes 12 de enero a las 10, que no sea en la playa',
          5,
        ],
        [
          'R8B-2',
          'Ana Molina',
          'Resérvale a Ana Molina un corte el martes 12 de enero a las 10, en la playa no',
          5,
        ],
      ])(
        '%s · «%s»: «%s» dice la sede: vale la que buscó el modelo, sin «donde suele venir»',
        async (_caso, cliente, mensaje, sede) => {
          const m = montar({ datos: todaLaDemo(), agenda: agendaDel12() });
          buscaYPrepara(m, { cliente, sedes: [sede] });

          const r = await escribe(
            m,
            mensaje,
            memoriaNegocioVacia(),
            undefined,
            {
              sesion: DUENO,
            },
          );

          expect(deLoDeSiempre(m)).toEqual([]);
          expect(r.mensaje.texto).toBe(
            `He preparado la reserva de Corte de pelo para ${cliente}, el martes 12 de enero a las 10:00 con ${QUIEN_EN[sede]} en ${NOMBRE_DE_SEDE[sede]}. ¿La confirmo? (o pulsa Confirmar)`,
          );
          const final = memoriaFinal(m);
          expect(final.propuesta?.reserva?.sedeId).toBe(sede);
          expect(final.propuesta?.deSiempre).toBeUndefined();
          expect(m.acciones.reservar).not.toHaveBeenCalled();
        },
      );

      it('R8B-1 (c) · «¿Qué hay libre el martes 12 de enero a las 10 en el centro para un corte?» y luego «Resérvale a Ana Molina el de las 10»: se prepara ese hueco de Demo Centro', async () => {
        const ctx = memoriaNegocioVacia();
        ctx.contador = 2;
        ctx.huecos = [
          {
            ref: 'h2',
            sedeId: 5,
            sede: 'Demo Centro',
            dia: '2027-01-12',
            hora: '10:00',
            profesionalId: 25,
            profesional: 'Lucia Fernandez',
            citaId: null,
            clienteId: null,
            turno: 2,
            tramo: {
              servicioId: 191,
              servicio: 'Corte de pelo',
              profesionalId: 25,
              profesional: 'Lucia Fernandez',
              inicio: enMadrid('2027-01-12', 600).toISOString(),
              fin: enMadrid('2027-01-12', 630).toISOString(),
              duracion: 30,
              importe: 18,
              moneda: 'EUR',
            },
          },
        ];
        const m = montar({
          datos: todaLaDemo(),
          agenda: agendaDel12(),
          historial: [
            {
              rol: 'assistant',
              texto:
                'El martes 12 de enero a las 10:00 está libre Lucia Fernandez en Demo Centro.',
              tarjetas: [],
            },
            {
              rol: 'user',
              texto:
                '¿Qué hay libre el martes 12 de enero a las 10 en el centro para un corte?',
              tarjetas: null,
            },
          ],
        });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Ana Molina' }),
          )
          .mockResolvedValueOnce(
            pide('preparar_reserva', { hueco_ref: 'h2', cliente_ref: 'k3' }),
          )
          .mockResolvedValue(texto('He preparado la reserva.'));

        await escribe(
          m,
          'Resérvale a Ana Molina el de las 10',
          ctx,
          undefined,
          {
            sesion: DUENO,
            turnos: 3,
          },
        );

        expect(deLoDeSiempre(m)).toEqual([]);
        const final = memoriaFinal(m);
        expect(final.propuesta?.reserva?.sedeId).toBe(5);
        expect(final.propuesta?.deSiempre).toBeUndefined();
      });

      /* R8A-8 (a): las respuestas de siempre a la pregunta de la propia regla. */
      it.each([
        ['En la playa', 6],
        ['en la playa', 6],
        ['playa', 6],
        ['En el centro', 5],
        ['centro', 5],
        ['La primera', 5],
        ['La segunda', 6],
      ])(
        'R8A-8 (a) · a «¿En qué sede le reservo a Marina Nunez: Demo Centro o Demo Playa?» contesta «%s»: se busca allí, sin la misma pregunta otra vez',
        async (respuesta, sede) => {
          const m = montar({
            datos: todaLaDemo(),
            agenda: agendaDel12(),
            historial: [
              {
                rol: 'assistant',
                texto:
                  '¿En qué sede le reservo a Marina Nunez: Demo Centro o Demo Playa?',
                tarjetas: [],
              },
              {
                rol: 'user',
                texto:
                  'Resérvale a Marina Nunez un corte el martes 12 de enero a las 10',
                tarjetas: null,
              },
            ],
          });
          buscaYPrepara(m, { sedes: [sede] });

          await escribe(m, respuesta, conocido(MARINA), undefined, {
            sesion: DUENO,
            turnos: 3,
          });

          expect(deLoDeSiempre(m)).toEqual([]);
          const final = memoriaFinal(m);
          expect(final.propuesta?.reserva?.sedeId).toBe(sede);
          expect(final.propuesta?.deSiempre).toBeUndefined();
          expect(m.acciones.reservar).not.toHaveBeenCalled();
        },
      );

      /** La demo sin la manicura en Demo Playa (para la pregunta de «allí no se hace»). */
      function sinManicuraEnLaPlaya() {
        const datos = todaLaDemo();
        const delCatalogo =
          datos.serviceSedeProfesional.findMany.getMockImplementation() as (q: {
            where: unknown;
          }) => Promise<Array<{ sedeId: number; serviceId: number }>>;
        datos.serviceSedeProfesional.findMany.mockImplementation(
          (q: { where: unknown }) =>
            delCatalogo(q).then((filas) =>
              filas.filter((f) => !(f.serviceId === 193 && f.sedeId === 6)),
            ),
        );
        return datos;
      }

      it('R8A-8 (b) · a «En Demo Playa, donde suele venir, no se hace Manicura semipermanente: ¿se lo reservo en Demo Centro?» contesta «Sí»: se busca en Demo Centro sin preguntar otra vez', async () => {
        const PIDE =
          'Resérvale a Ana Molina una manicura semipermanente el martes 12 de enero a las 10';
        /* antes: la pregunta de la regla (Ana nunca se la ha hecho; con
           todo va más a Demo Playa, que no la hace) */
        const m1 = montar({
          datos: sinManicuraEnLaPlaya(),
          agenda: agendaDel12(),
        });
        m1.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Ana Molina' }),
          )
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              sede_id: 5,
              servicio_id: 193,
              fecha: '2027-01-12',
              hora_preferida: '10:00',
            }),
          )
          .mockResolvedValue(
            texto(
              'En Demo Playa, donde suele venir, no se hace Manicura semipermanente: ¿se lo reservo en Demo Centro?',
            ),
          );
        await escribe(m1, PIDE, memoriaNegocioVacia(), undefined, {
          sesion: DUENO,
        });
        expect(String(loQueVioElModelo(m1)[1].error)).toContain(
          '«En Demo Playa, donde suele venir, no se hace Manicura semipermanente: ¿se lo reservo en Demo Centro?»',
        );

        const m2 = montar({
          datos: sinManicuraEnLaPlaya(),
          agenda: agendaDel12(),
          historial: [
            {
              rol: 'assistant',
              texto:
                'En Demo Playa, donde suele venir, no se hace Manicura semipermanente: ¿se lo reservo en Demo Centro?',
              tarjetas: [],
            },
            { rol: 'user', texto: PIDE, tarjetas: null },
          ],
        });
        buscaYPrepara(m2, { sedes: [5], servicio_id: 193 });
        const r2 = await escribe(m2, 'Sí', conocido(ANA_MOLINA), undefined, {
          sesion: DUENO,
          turnos: 3,
        });

        expect(deLoDeSiempre(m2)).toEqual([]);
        const final = memoriaFinal(m2);
        expect(final.propuesta?.reserva?.sedeId).toBe(5);
        expect(final.propuesta?.reserva?.tramo.servicioId).toBe(193);
        /* no es la de siempre: no lo dice */
        expect(final.propuesta?.deSiempre).toBeUndefined();
        expect(r2.mensaje.texto).toBe(
          'He preparado la reserva de Manicura semipermanente para Ana Molina, el martes 12 de enero a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
        );
        expect(m2.acciones.reservar).not.toHaveBeenCalled();
      });

      /* R8B-4: el primer paso para llevar una cita a otra sede es la
         reserva nueva allí. Tras «Pasa la cita de Elena Soto a la playa…»
         y «¿Le busco hueco en Demo Playa?», el «Sí» busca allí: la sede la
         dijo el mensaje de mover, y la de siempre de Elena (Demo Centro)
         no la pisa. */
      it.each([
        'Pasa la cita de Elena Soto a la playa, a la misma hora',
        'Pasa la cita de Elena Soto a la de la playa, a la misma hora',
        'Pásala a la de la playa, a la misma hora',
      ])(
        'R8B-4 · tras «%s» y «¿Le busco hueco en Demo Playa?», el «Sí» busca y prepara la reserva nueva en Demo Playa, sin lo de siempre',
        async (pidio) => {
          const m = montar({
            datos: conHistoria(demo(), { 42: CITAS_DE_ELENA }),
            agenda: agendaDel12(),
            historial: [
              {
                rol: 'assistant',
                texto:
                  'Una cita no se puede pasar de una sede a otra. Si quieres que vaya a Demo Playa, son dos pasos, cada uno con su tarjeta y tu “sí”: primero le busco hueco allí y te preparo la reserva nueva y, cuando la confirmes, te preparo la cancelación de esta cita. ¿Le busco hueco en Demo Playa?',
                tarjetas: [],
              },
              { rol: 'user', texto: pidio, tarjetas: null },
            ],
          });
          buscaYPrepara(m, { sedes: [6] });
          const ctx = conocido(ELENA);
          ctx.citas.push({
            ref: 'c1',
            id: 990,
            sedeId: 5,
            clienteId: 42,
            clienteNombre: 'Elena Soto',
            resumen:
              'Corte de pelo de Elena Soto en Demo Centro, 2027-01-12 a las 10:00 con Lucia Fernandez (Pendiente)',
            turno: 2,
            modificable: true,
            servicioId: 191,
            inicio: '2027-01-12T09:00:00.000Z',
          });

          await escribe(m, 'Sí', ctx, undefined, {
            sesion: DUENO,
            turnos: 3,
          });

          expect(deLoDeSiempre(m)).toEqual([]);
          const final = memoriaFinal(m);
          expect(final.propuesta?.reserva?.sedeId).toBe(6);
          expect(final.propuesta?.deSiempre).toBeUndefined();
          expect(m.acciones.reservar).not.toHaveBeenCalled();
          expect(m.acciones.cancelar).not.toHaveBeenCalled();
        },
      );

      /* R8A-1: «también» y «otro igual» copian lo dicho para el otro
         cliente en el mensaje anterior; ese mensaje no se quita. */
      it.each([
        [
          'Resérvale a Marta Reyes un corte el martes 12 de enero a las 10 en Demo Centro',
          'Y a Ana Molina también',
          'Ana Molina',
          DUENO,
        ],
        [
          'Resérvale a Marta Reyes un corte el martes 12 de enero a las 10 en Demo Centro',
          'Y otro igual para Ana Molina',
          'Ana Molina',
          DUENO,
        ],
        [
          'Resérvale a Marta Reyes un corte el martes 12 de enero a las 10',
          'Y a David Ortiz también',
          'David Ortiz',
          DUENO,
        ],
        [
          'Resérvale a Marta Reyes un corte el martes 12 de enero a las 10',
          'Y a David Ortiz también',
          'David Ortiz',
          ADMIN_CENTRO,
        ],
      ])(
        'R8A-1 · tras «%s», «%s»: se busca lo mismo (el corte en Demo Centro) para %s, sin lo de siempre',
        async (antes, ahora, cliente, sesion) => {
          const ctx = conocido(MARTA);
          const m = montar({
            datos: todaLaDemo(),
            agenda: agendaDel12(),
            historial: [
              {
                rol: 'assistant',
                texto:
                  'He preparado la reserva de Corte de pelo para Marta Reyes, el martes 12 de enero a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
                tarjetas: [],
              },
              { rol: 'user', texto: antes, tarjetas: null },
            ],
          });
          buscaYPrepara(m, { cliente, sedes: [5], ref: 'k2' });

          await escribe(m, ahora, ctx, undefined, { sesion, turnos: 3 });

          expect(deLoDeSiempre(m)).toEqual([]);
          const final = memoriaFinal(m);
          expect(final.propuesta?.reserva?.sedeId).toBe(5);
          expect(final.propuesta?.reserva?.tramo.servicioId).toBe(191);
          expect(final.propuesta?.deSiempre).toBeUndefined();
        },
      );

      it('R8A-2 · «Resérvale a Ana Molina y a Elena Soto un corte el martes 12 de enero a las 10»: con dos clientes en el mensaje no se mira; la de Ana va junto a la de Elena, en Demo Centro', async () => {
        const m = montar({
          datos: todaLaDemo(),
          agenda: agendaDeServicios('2027-01-12', [
            [600, 25],
            [600, 26],
            [600, 27],
          ]),
        });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Ana Molina' }),
          )
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Elena Soto' }),
          )
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              sede_id: 5,
              servicio_id: 191,
              fecha: '2027-01-12',
              hora_preferida: '10:00',
            }),
          )
          .mockImplementationOnce(() =>
            Promise.resolve(
              pide('preparar_reserva', {
                hueco_ref: refDelHueco(
                  loQueVioElModelo(m),
                  '10:00',
                  'Lucia Fernandez',
                ),
                cliente_ref: 'k1',
              }),
            ),
          )
          .mockResolvedValue(texto('He preparado la reserva de Ana.'));

        await escribe(
          m,
          'Resérvale a Ana Molina y a Elena Soto un corte el martes 12 de enero a las 10',
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        expect(deLoDeSiempre(m)).toEqual([]);
        const final = memoriaFinal(m);
        expect(final.propuesta).toEqual(
          expect.objectContaining({ tipo: 'RESERVA', clienteId: 36 }),
        );
        expect(final.propuesta?.reserva?.sedeId).toBe(5);
        expect(final.propuesta?.deSiempre).toBeUndefined();
      });

      it('R8A-3 · tras «¿Quién está libre el martes 12 de enero a las 10 para un corte?» (A3), «Pues resérvaselo a Ana Molina» elige ese hueco: se prepara con Lucia en Demo Centro, como si lo hubiera tocado', async () => {
        const ctx = memoriaNegocioVacia();
        ctx.contador = 2;
        ctx.huecos = [
          {
            ref: 'h2',
            sedeId: 5,
            sede: 'Demo Centro',
            dia: '2027-01-12',
            hora: '10:00',
            profesionalId: 25,
            profesional: 'Lucia Fernandez',
            citaId: null,
            clienteId: null,
            turno: 2,
            tramo: {
              servicioId: 191,
              servicio: 'Corte de pelo',
              profesionalId: 25,
              profesional: 'Lucia Fernandez',
              inicio: enMadrid('2027-01-12', 600).toISOString(),
              fin: enMadrid('2027-01-12', 630).toISOString(),
              duracion: 30,
              importe: 18,
              moneda: 'EUR',
            },
          },
        ];
        const m = montar({
          datos: todaLaDemo(),
          agenda: agendaDel12(),
          historial: [
            {
              rol: 'assistant',
              texto:
                'El martes 12 de enero a las 10:00 está libre Lucia Fernandez en Demo Centro.',
              tarjetas: [],
            },
            {
              rol: 'user',
              texto:
                '¿Quién está libre el martes 12 de enero a las 10 para un corte?',
              tarjetas: null,
            },
          ],
        });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Ana Molina' }),
          )
          .mockResolvedValueOnce(
            pide('preparar_reserva', { hueco_ref: 'h2', cliente_ref: 'k3' }),
          )
          .mockResolvedValue(texto('He preparado la reserva.'));

        const r = await escribe(
          m,
          'Pues resérvaselo a Ana Molina',
          ctx,
          undefined,
          {
            sesion: DUENO,
            turnos: 3,
          },
        );

        expect(deLoDeSiempre(m)).toEqual([]);
        expect(r.mensaje.texto).toBe(
          'He preparado la reserva de Corte de pelo para Ana Molina, el martes 12 de enero a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
        );
        const final = memoriaFinal(m);
        expect(final.propuesta?.reserva?.sedeId).toBe(5);
        expect(final.propuesta?.deSiempre).toBeUndefined();
      });

      /* R8A-6: «mejor el…» o «cámbiale…» sin una cita que mover no apagan
         lo de siempre (pideMoverEnContexto, como en buscar_huecos). */
      it.each([
        'Resérvale a Ana Molina un corte, mejor el martes 12 de enero a las 10',
        'Resérvale a Ana Molina un corte el martes 12 de enero a las 10, cámbiale el día si no hay',
      ])(
        'R8A-6 (a) · «%s» sin ninguna cita que mover: lo de siempre mira (la de Ana es Demo Playa)',
        async (dijo) => {
          const m = montar({ datos: todaLaDemo(), agenda: agendaDel12() });
          buscaYPrepara(m, { cliente: 'Ana Molina', sedes: [5, 6] });

          await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
            sesion: DUENO,
          });

          expect(deLoDeSiempre(m)).toEqual([
            'huecos: sin sede en el mensaje, la de siempre del cliente 36 es la 6, no la 5',
          ]);
          const final = memoriaFinal(m);
          expect(final.propuesta?.reserva?.sedeId).toBe(6);
          expect(final.propuesta?.deSiempre).toEqual({ sede: true });
        },
      );

      it('R8A-6 (b) · con la reserva de Ana pendiente en Demo Playa (lo de siempre), «Mejor el miércoles 13 a las 10» no la pasa a Demo Centro sin decir nada', async () => {
        const ctx = conocido(ANA_MOLINA);
        ctx.contador = 3;
        ctx.propuesta = {
          ref: 'p3',
          tipo: 'RESERVA',
          turno: 2,
          expiraEn: '2026-12-22T09:15:00.000Z',
          clienteId: 36,
          clienteNombre: 'Ana Molina',
          cliente: { id: 36, nombre: 'Ana Molina', contacto: '…36' },
          reserva: {
            sedeId: 6,
            sede: 'Demo Playa',
            direccion: null,
            dia: '2027-01-12',
            hora: '10:00',
            tramo: {
              servicioId: 191,
              servicio: 'Corte de pelo',
              profesionalId: 27,
              profesional: 'Paula Gomez',
              inicio: enMadrid('2027-01-12', 600).toISOString(),
              fin: enMadrid('2027-01-12', 630).toISOString(),
              duracion: 30,
              importe: 18,
              moneda: 'EUR',
            },
            notas: null,
          },
          deSiempre: { sede: true },
        };
        const m = montar({
          datos: todaLaDemo(),
          agenda: agendaDeServicios('2027-01-13', [
            [600, 25],
            [600, 27],
          ]),
          historial: [
            {
              rol: 'assistant',
              texto:
                'He preparado la reserva de Corte de pelo para Ana Molina, el martes 12 de enero a las 10:00 con Paula Gomez en Demo Playa, donde suele venir. ¿La confirmo? (o pulsa Confirmar)',
              tarjetas: [],
            },
            {
              rol: 'user',
              texto:
                'Resérvale a Ana Molina un corte el martes 12 de enero a las 10',
              tarjetas: null,
            },
          ],
        });
        buscaYPrepara(m, { sedes: [5, 6], fecha: '2027-01-13' });

        await escribe(m, 'Mejor el miércoles 13 a las 10', ctx, undefined, {
          sesion: DUENO,
          turnos: 3,
        });

        expect(deLoDeSiempre(m)).toEqual([
          'huecos: sin sede en el mensaje, la de siempre del cliente 36 es la 6, no la 5',
        ]);
        const final = memoriaFinal(m);
        expect(final.propuesta?.reserva).toEqual(
          expect.objectContaining({ sedeId: 6, dia: '2027-01-13' }),
        );
        expect(final.propuesta?.deSiempre).toEqual({ sede: true });
      });

      /* R8A-10: la sede que se dijo para Ana sigue valiendo mientras sus
         huecos sigan en la memoria, aunque haya una pregunta en medio. */
      it('R8A-10 · «Busca huecos de corte para Ana Molina el martes 12 de enero en Demo Centro», «¿Cuánto dura el corte?» y luego «Vale, pues búscale a Ana Molina el miércoles 13 por la mañana»: sigue en Demo Centro', async () => {
        const ctx = conocido(ANA_MOLINA);
        ctx.contador = 3;
        ctx.huecos = [
          {
            ref: 'h2',
            sedeId: 5,
            sede: 'Demo Centro',
            dia: '2027-01-12',
            hora: '10:00',
            profesionalId: 25,
            profesional: 'Lucia Fernandez',
            citaId: null,
            clienteId: 36,
            turno: 1,
            tramo: {
              servicioId: 191,
              servicio: 'Corte de pelo',
              profesionalId: 25,
              profesional: 'Lucia Fernandez',
              inicio: enMadrid('2027-01-12', 600).toISOString(),
              fin: enMadrid('2027-01-12', 630).toISOString(),
              duracion: 30,
              importe: 18,
              moneda: 'EUR',
            },
          },
        ];
        const m = montar({
          datos: todaLaDemo(),
          agenda: agendaDeServicios('2027-01-13', [
            [600, 25],
            [600, 27],
          ]),
          historial: [
            {
              rol: 'assistant',
              texto: 'El corte de pelo dura 30 minutos.',
              tarjetas: [],
            },
            { rol: 'user', texto: '¿Cuánto dura el corte?', tarjetas: null },
            {
              rol: 'assistant',
              texto:
                'El martes 12 de enero a las 10:00 está libre Lucia Fernandez en Demo Centro.',
              tarjetas: [],
            },
            {
              rol: 'user',
              texto:
                'Busca huecos de corte para Ana Molina el martes 12 de enero en Demo Centro',
              tarjetas: null,
            },
          ],
        });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              sede_id: 5,
              servicio_id: 191,
              fecha: '2027-01-13',
              cliente_ref: 'k1',
            }),
          )
          .mockResolvedValue(texto('Tiene hueco el miércoles 13.'));

        await escribe(
          m,
          'Vale, pues búscale a Ana Molina el miércoles 13 por la mañana',
          ctx,
          undefined,
          {
            sesion: DUENO,
            turnos: 3,
          },
        );

        expect(deLoDeSiempre(m)).toEqual([]);
        expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
          expect.objectContaining({ sedeId: 5, servicioId: 191 }),
        );
        expect(m.agenda.buscarHuecos).not.toHaveBeenCalledWith(
          expect.objectContaining({ sedeId: 6 }),
        );
      });

      /* R8A-11: alargar una cita crea otra fila enlazada (extensionDeId),
         que no es otra visita. */
      it('R8A-11 · Ana con 2 cortes en Demo Playa y 1 en Demo Centro alargado dos veces: las extensiones no cuentan, gana Demo Playa', async () => {
        const datos = conHistoria(demo(), {
          36: [
            [801, 6, 191, 27, 'COMPLETED', '2026-10-01T10:00:00Z'],
            [802, 6, 191, 27, 'COMPLETED', '2026-11-01T10:00:00Z'],
            [803, 5, 191, 25, 'COMPLETED', '2026-11-20T10:00:00Z'],
            [804, 5, 191, 25, 'COMPLETED', '2026-11-20T10:30:00Z', 803],
            [805, 5, 191, 25, 'COMPLETED', '2026-11-20T11:00:00Z', 803],
          ],
        });
        const m = montar({ datos, agenda: agendaDel12() });
        buscaYPrepara(m, { cliente: 'Ana Molina', sedes: [5, 6] });

        await escribe(
          m,
          'Resérvale a Ana Molina un corte el martes 12 de enero a las 10',
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        expect(deLoDeSiempre(m)).toEqual([
          'huecos: sin sede en el mensaje, la de siempre del cliente 36 es la 6, no la 5',
        ]);
        const final = memoriaFinal(m);
        expect(final.propuesta?.reserva?.sedeId).toBe(6);
        expect(final.propuesta?.deSiempre).toEqual({ sede: true });
      });

      /* R8A-12 y R8B-3: con una sola visita, o sin haber venido nunca (solo
         citas por venir), no hay nada «de siempre»: se pregunta, como con
         un cliente nuevo. */
      it.each<[string, CitaDeVerdad[], string]>([
        [
          'R8A-12 · un solo masaje, hecho hace 5 meses en Demo Playa',
          [[990, 6, 196, 27, 'COMPLETED', '2026-07-25T10:00:00Z']],
          'solo ha venido una vez en los últimos 6 meses',
        ],
        [
          'R8B-3 · como Irene (119 en dev): solo una manicura pendiente, por venir, en Demo Centro, y las anuladas',
          [
            [926, 5, 193, 25, 'PENDING', '2026-12-29T09:30:00Z'],
            [941, 5, 193, 25, 'CANCELLED', '2026-12-28T10:00:00Z'],
            [944, 6, 194, 27, 'CANCELLED', '2026-12-30T10:00:00Z'],
          ],
          'aún no ha venido: solo tiene citas por venir',
        ],
      ])(
        '%s: «Resérvale a Marina Nunez el martes 12 de enero a las 10» pregunta el servicio y la sede, sin preparar nada',
        async (_caso, citas, porQue) => {
          const datos = conHistoria(demo(), { [MARINA.id]: citas });
          const m = montar({ datos, agenda: agendaDel12() });
          m.openai.chat
            .mockResolvedValueOnce(
              pide('buscar_cliente', { texto: 'Marina Nunez' }),
            )
            .mockResolvedValueOnce(
              pide('buscar_huecos', {
                sede_id: 6,
                servicio_id: 196,
                fecha: '2027-01-12',
                hora_preferida: '10:00',
              }),
            )
            .mockResolvedValue(
              texto(
                '¿Qué servicio le reservo a Marina Nunez, y en qué sede: Demo Centro o Demo Playa?',
              ),
            );

          await escribe(
            m,
            'Resérvale a Marina Nunez el martes 12 de enero a las 10',
            memoriaNegocioVacia(),
            undefined,
            { sesion: DUENO },
          );

          expect(loQueVioElModelo(m)[1].error).toBe(
            `Para «Marina Nunez» el mensaje no dice el servicio y no tiene uno de siempre (${porQue}): no busques ni prepares nada. Pregúntale de tú qué servicio y en qué sede, en una frase: «¿Qué servicio le reservo a Marina Nunez, y en qué sede: Demo Centro o Demo Playa?».`,
          );
          expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
          expect(memoriaFinal(m).propuesta).toBeNull();
        },
      );

      it('R8B-3 · como Irene, con «una pedicura» dicha: pregunta la sede (no «donde suele venir»)', async () => {
        const datos = conHistoria(demo(), {
          [MARINA.id]: [[926, 5, 193, 25, 'PENDING', '2026-12-29T09:30:00Z']],
        });
        const m = montar({ datos, agenda: agendaDel12() });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Marina Nunez' }),
          )
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              sede_id: 5,
              servicio_id: 194,
              fecha: '2027-01-12',
              hora_preferida: '10:00',
            }),
          )
          .mockResolvedValue(
            texto(
              '¿En qué sede le reservo a Marina Nunez: Demo Centro o Demo Playa?',
            ),
          );

        await escribe(
          m,
          'Resérvale a Marina Nunez una pedicura el martes 12 de enero a las 10',
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        expect(loQueVioElModelo(m)[1].error).toBe(
          'Para «Marina Nunez» el mensaje no dice la sede y no tiene una de siempre (aún no ha venido: solo tiene citas por venir): no busques ni prepares nada. Pregúntale de tú en qué sede, en una frase: «¿En qué sede le reservo a Marina Nunez: Demo Centro o Demo Playa?».',
        );
        expect(memoriaFinal(m).propuesta).toBeNull();
      });

      /* R8A-9: «lo de siempre» y la regla dan lo mismo: el servicio que
         más se hace, en la sede donde más se lo hace y con quien más se lo
         hace allí (lo_de_siempre), no el primero de cada lista. */
      it('R8A-9 · «Resérvale a David Ortiz lo de siempre el lunes 11 de enero a las 17»: su manicura en Demo Centro con Marco Ruiz, no con Ivan Torres en Demo Playa', async () => {
        const m = montar({
          datos: demo(),
          agenda: agendaDeServicios('2027-01-11', [
            [1020, 25],
            [1020, 26],
            [1020, 27],
            [1020, 28],
          ]),
        });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'David Ortiz' }),
          )
          /* lo que hizo el modelo: el primero de cada lista de lo_habitual */
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              ...A_LAS_17,
              sede_id: 6,
              servicio_id: 193,
              profesional_id: 28,
            }),
          )
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              ...A_LAS_17,
              sede_id: 5,
              servicio_id: 193,
              profesional_id: 26,
            }),
          )
          .mockImplementationOnce(() =>
            Promise.resolve(
              pide('preparar_reserva', {
                hueco_ref: refDelHueco(
                  loQueVioElModelo(m),
                  '17:00',
                  'Marco Ruiz',
                ),
                cliente_ref: 'k1',
              }),
            ),
          )
          .mockResolvedValue(texto('He preparado la reserva.'));

        const r = await escribe(
          m,
          'Resérvale a David Ortiz lo de siempre el lunes 11 de enero a las 17',
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        const vistos = loQueVioElModelo(m);
        const [david] = vistos[0].clientes as Array<Record<string, unknown>>;
        expect(
          (david.lo_habitual as Record<string, unknown>).lo_de_siempre,
        ).toEqual({
          servicio_id: 193,
          servicio: 'Manicura semipermanente',
          sede_id: 5,
          sede: 'Demo Centro',
          profesional_id: 26,
          profesional: 'Marco Ruiz',
        });
        expect(String(vistos[0].nota)).toContain('lo_de_siempre');
        expect(deLoDeSiempre(m)).toEqual([
          'huecos: sin sede en el mensaje, la de siempre del cliente 43 es la 5, no la 6',
        ]);
        expect(m.agenda.buscarHuecos).not.toHaveBeenCalledWith(
          expect.objectContaining({ sedeId: 6 }),
        );
        expect(r.mensaje.texto).toBe(
          'He preparado la reserva de Manicura semipermanente, su servicio de siempre, para David Ortiz, el lunes 11 de enero a las 17:00 con Marco Ruiz en Demo Centro, donde suele venir. ¿La confirmo? (o pulsa Confirmar)',
        );
        const final = memoriaFinal(m);
        expect(final.propuesta?.reserva?.tramo).toEqual(
          expect.objectContaining({ servicioId: 193, profesionalId: 26 }),
        );
        expect(final.propuesta?.deSiempre).toEqual({
          sede: true,
          servicio: true,
        });
      });

      it('R8A-9 · «lo de siempre» de alguien sin citas (nuevo): no se pregunta por la regla, como antes (el modelo pregunta qué le hace)', async () => {
        const m = montar({ datos: demo(), agenda: agendaDel12() });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Marina Nunez' }),
          )
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              sede_id: 5,
              servicio_id: 191,
              fecha: '2027-01-12',
              hora_preferida: '10:00',
            }),
          )
          .mockResolvedValue(texto('Tiene hueco.'));

        await escribe(
          m,
          'Búscale a Marina Nunez lo de siempre el martes 12 de enero a las 10',
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        expect(deLoDeSiempre(m)).toEqual([]);
      });

      /* R8A-4: «a cut» dice el servicio (Haircut), como «un corte» en
         español; la sede, sin decirla, la de sus cortes (Demo Playa). */
      it.each([
        'Book David Ortiz a cut on Monday 11 January at 17:00',
        'Book David Ortiz in for a cut on Monday 11 January at 5pm',
      ])(
        'R8A-4 · «%s»: «cut» dice el servicio, sin error del servicio de siempre',
        async (dijo) => {
          const m = montar({ datos: demo(), agenda: agendaDel11() });
          m.openai.chat
            .mockResolvedValueOnce(
              pide('buscar_cliente', { texto: 'David Ortiz' }),
            )
            .mockResolvedValueOnce(
              pide('buscar_huecos', {
                ...A_LAS_17,
                sede_id: 6,
                servicio_id: 191,
              }),
            )
            .mockImplementationOnce(() =>
              Promise.resolve(
                pide('preparar_reserva', {
                  hueco_ref: refDelHueco(
                    loQueVioElModelo(m),
                    '17:00',
                    'Paula Gomez',
                  ),
                  cliente_ref: 'k1',
                }),
              ),
            )
            .mockResolvedValue(texto('Done.'));

          await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
            sesion: { ...DUENO, idioma: 'en' },
          });

          expect(deLoDeSiempre(m)).toEqual([]);
          const final = memoriaFinal(m);
          expect(final.propuesta?.reserva?.sedeId).toBe(6);
          expect(final.propuesta?.reserva?.tramo).toEqual(
            expect.objectContaining({ servicioId: 191, profesionalId: 27 }),
          );
          expect(final.propuesta?.deSiempre).toEqual({ sede: true });
        },
      );

      /* R8A-5: una muletilla («Vale», «Pues», «Bueno»…) u otra forma de
         pedir la reserva («Agéndale», «Ponme», «Schedule», «booked») no
         es un servicio: sin servicio en el mensaje, el suyo de siempre. */
      it.each<['es' | 'en', string]>([
        ['es', 'Vale, resérvale a David Ortiz el lunes 11 de enero a las 17'],
        ['es', 'Pues resérvale a David Ortiz el lunes 11 de enero a las 17'],
        ['es', 'Bueno, resérvale a David Ortiz el lunes 11 de enero a las 17'],
        ['es', 'Ahora resérvale a David Ortiz el lunes 11 de enero a las 17'],
        [
          'es',
          'Perfecto, resérvale a David Ortiz el lunes 11 de enero a las 17',
        ],
        [
          'es',
          'Resérvale a David Ortiz el lunes 11 de enero a las 17, que me lo ha pedido',
        ],
        ['es', 'Agéndale a David Ortiz el lunes 11 de enero a las 17'],
        ['es', 'Ponme a David Ortiz el lunes 11 de enero a las 17'],
        ['en', 'Schedule David Ortiz for Monday 11 January at 17:00'],
        ['en', 'Get David Ortiz booked on Monday 11 January at 17:00'],
        /* los de control, que ya iban */
        [
          'es',
          'Resérvale a David Ortiz el lunes 11 de enero a las 17, por favor',
        ],
        ['en', 'Book David Ortiz for Monday 11 January at 17:00'],
      ])(
        'R8A-5 · (%s) «%s»: sin servicio en el mensaje, la manicura de siempre de David, en Demo Centro',
        async (idioma, dijo) => {
          const m = montar({ datos: demo(), agenda: agendaDel11() });
          comoEnLa3732(m);

          await escribe(m, dijo, memoriaNegocioVacia(), undefined, {
            sesion: { ...DUENO, idioma },
          });

          expect(resumenes(m)).toContain(
            'huecos: sin servicio en el mensaje, el de siempre del cliente 43 es el 193, no el 191',
          );
          expect(loQueVioElModelo(m)[1].error).toEqual(
            expect.stringContaining(
              '(servicio_id 193). Busca con servicio_id 193 y sede_id 5',
            ),
          );
          const final = memoriaFinal(m);
          expect(final.propuesta?.reserva?.sedeId).toBe(5);
          expect(final.propuesta?.reserva?.tramo).toEqual(
            expect.objectContaining({ servicioId: 193, profesionalId: 25 }),
          );
          expect(final.propuesta?.deSiempre).toEqual({
            sede: true,
            servicio: true,
          });
        },
      );
    });

    /* Duodécima ronda (prueba en vivo del 25/12 por la tarde, mensajes
       3770-3855): un caso por hallazgo, sacado de su evidencia (los ids de
       los mensajes en dev), con la demo de la empresa 3, el catálogo de
       verdad, las citas de verdad de dev, el ejecutor, la puerta y el
       filtro de verdad. */
    describe('duodécima ronda · la prueba en vivo del 25/12 por la tarde', () => {
      /** El martes 12 de enero: libres los cuatro a las 10:00 y Marco también a las 11:00. */
      const agendaDel12 = () =>
        agendaDeServicios('2027-01-12', [
          [600, 25],
          [600, 26],
          [600, 27],
          [600, 28],
          [660, 26],
        ]);
      const QUIEN_ESTA_LIBRE =
        '¿quién está libre el martes 12 de enero a las 10 para un corte?';
      const QUIEN_ESTA_LIBRE_EN =
        "Who's free on Tuesday 12 January at 10 for a haircut?";
      const PARA_QUIEN: Record<'es' | 'en', string> = {
        es: '¿Para quién es? Es el hueco del martes 12 de enero a las 10:00 con Marco Ruiz en Demo Centro: dime su nombre o su teléfono y te preparo la reserva.',
        en: "Who is it for? It's the slot on Tuesday 12 January at 10:00 with Marco Ruiz at Demo Centro: tell me their name or phone number and I'll prepare the booking.",
      };
      const EL_CORTE_DE_MARCO: Record<'es' | 'en', string> = {
        es: 'He preparado la reserva de Corte de pelo para David Ortiz, el martes 12 de enero a las 10:00 con Marco Ruiz en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
        en: "I've prepared David Ortiz's Haircut booking for Tuesday 12 January at 10:00 with Marco Ruiz at Demo Centro. Shall I confirm it? (or press Confirm)",
      };
      /** La búsqueda del corte de las 10:00 con Marco que hizo el modelo en la 3829. */
      const CORTE_CON_MARCO = {
        sede_id: 5,
        servicio_id: 191,
        fecha: '2027-01-12',
        hora_preferida: '10:00',
        profesional_id: 26,
      };
      /** La ref de un cliente en lo que devolvieron las herramientas. */
      const refDelCliente = (
        vistos: Array<Record<string, unknown>>,
        nombre: string,
      ): string | undefined => {
        for (const v of [...vistos].reverse()) {
          const c = ((v.clientes ?? []) as Array<Record<string, unknown>>).find(
            (x) => x.nombre === nombre,
          );
          if (c) return String(c.ref);
        }
        return undefined;
      };

      /**
       * 3820 → 3823: «¿quién está libre…?» (turno 1). El modelo busca el
       * servicio y el corte de las 10:00, y salen todos los libres a esa
       * hora (los de Demo Centro y, para el dueño, también los de Demo
       * Playa), sin cliente.
       */
      async function quienEstaLibre(
        sesion: SesionNegocio,
        pregunta = QUIEN_ESTA_LIBRE,
      ) {
        const m = montar({ datos: demo(), agenda: agendaDel12() });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_servicio', {
              texto: sesion.idioma === 'en' ? 'haircut' : 'corte',
            }),
          )
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              sede_id: 5,
              servicio_id: 191,
              fecha: '2027-01-12',
              hora_preferida: '10:00',
            }),
          )
          .mockResolvedValue(
            texto(
              sesion.idioma === 'en'
                ? 'On Tuesday 12 January at 10:00 Lucia Fernandez and Marco Ruiz are free for a Haircut at Demo Centro. Who is it for?'
                : 'El martes 12 de enero a las 10:00 están libres Lucia Fernandez y Marco Ruiz para Corte de pelo en Demo Centro. ¿Para quién es la cita y con quién prefieres reservar?',
            ),
          );
        const r = await escribe(m, pregunta, memoriaNegocioVacia(), undefined, {
          sesion,
          turnos: 0,
        });
        const tras = memoriaFinal(m);
        expect(tras.huecos.every((h) => h.clienteId == null)).toBe(true);
        const deMarco = tras.huecos.find(
          (h) => h.profesional === 'Marco Ruiz' && h.hora === '10:00',
        );
        expect(deMarco).toBeDefined();
        return { r, tras, deMarco: deMarco! };
      }

      /** 3825 → 3826: toca «A las 10:00 con Marco Ruiz» (turno 2) y le pregunta para quién es. */
      async function tocaElDeMarco(
        sesion: SesionNegocio,
        antes: Awaited<ReturnType<typeof quienEstaLibre>>,
        pregunta = QUIEN_ESTA_LIBRE,
      ) {
        const idioma = sesion.idioma === 'en' ? 'en' : 'es';
        const toque =
          idioma === 'en'
            ? '10:00 with Marco Ruiz'
            : 'A las 10:00 con Marco Ruiz';
        const m = montar({
          datos: demo(),
          agenda: agendaDel12(),
          historial: [
            {
              rol: 'assistant',
              texto: antes.r.mensaje.texto ?? '',
              tarjetas: antes.r.mensaje.tarjetas,
            },
            { rol: 'user', texto: pregunta, tarjetas: null },
          ],
        });
        const r = await escribe(
          m,
          toque,
          antes.tras as unknown as Prisma.JsonValue,
          { tipo: 'elegir_hueco', ref: antes.deMarco.ref },
          { sesion, turnos: 1 },
        );
        expect(r.mensaje.texto).toBe(PARA_QUIEN[idioma]);
        expect(m.openai.chat).not.toHaveBeenCalled();
        return {
          tras: memoriaFinal(m),
          historial: [
            { rol: 'assistant', texto: PARA_QUIEN[idioma], tarjetas: [] },
            { rol: 'user', texto: toque, tarjetas: null },
            {
              rol: 'assistant',
              texto: antes.r.mensaje.texto ?? '',
              tarjetas: antes.r.mensaje.tarjetas,
            },
            { rol: 'user', texto: pregunta, tarjetas: null },
          ] as Historia,
        };
      }

      /**
       * 3828 → 3829: lo que hizo el modelo con «Ese hueco es para David
       * Ortiz»: busca al cliente y el corte de las 10:00 con Marco. Luego
       * hace lo que le dice la herramienta, como entonces: si le da un
       * hueco que preparar (su hueco_ref), lo prepara; si le manda buscar
       * otro servicio, lo busca con Marco (la 3829: la manicura, 193) y
       * prepara el de las 10:00 con Marco que salga.
       */
      function comoEnLa3829(
        m: Montaje,
        o: { busqueda?: Record<string, unknown>; hora?: string } = {},
      ) {
        const busqueda = o.busqueda ?? CORTE_CON_MARCO;
        const hora = o.hora ?? '10:00';
        let otraVez = false;
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: DAVID.nombre }),
          )
          .mockResolvedValueOnce(pide('buscar_huecos', busqueda))
          .mockImplementation(() => {
            const vistos = loQueVioElModelo(m);
            const ultimo = vistos[vistos.length - 1] ?? {};
            const cliente_ref = refDelCliente(vistos, DAVID.nombre);
            if (ultimo.propuesta) {
              return Promise.resolve(texto('He preparado la reserva.'));
            }
            const error = typeof ultimo.error === 'string' ? ultimo.error : '';
            const elegido = /hueco_ref (h\d+)/.exec(error)?.[1];
            if (elegido) {
              return Promise.resolve(
                pide('preparar_reserva', { hueco_ref: elegido, cliente_ref }),
              );
            }
            const otro = /Busca con servicio_id (\d+)/.exec(error)?.[1];
            if (otro && !otraVez) {
              otraVez = true;
              return Promise.resolve(
                pide('buscar_huecos', {
                  ...busqueda,
                  servicio_id: Number(otro),
                }),
              );
            }
            const hueco = error
              ? undefined
              : refDelHueco(vistos, hora, 'Marco Ruiz');
            return Promise.resolve(
              hueco
                ? pide('preparar_reserva', { hueco_ref: hueco, cliente_ref })
                : texto('No he podido prepararla.'),
            );
          });
      }

      /** Lo que dice lo de siempre en la auditoría (sus errores). */
      const deLoDeSiempre = (m: Montaje) =>
        resumenes(m).filter((x) =>
          /sin (?:sede|servicio) en el mensaje/.test(x),
        );

      /* B4 (alto), 3820 → 3829: tras tocar un hueco de corte sin cliente,
         «Ese hueco es para David Ortiz»; el modelo vuelve a buscar el corte
         antes de preparar y lo de siempre lo mandaba a la manicura de David
         («su servicio de siempre»). El hueco que tocó manda: la búsqueda
         le dice que prepare ese hueco (su hueco_ref), sin buscar otra vez.
         Igual con el dueño (el mismo camino) y en inglés. */
      it.each([
        ['el admin de Demo Centro (3820-3829)', ADMIN_CENTRO, 'es'],
        ['el dueño', DUENO, 'es'],
        ['el dueño, en inglés', { ...DUENO, idioma: 'en' as const }, 'en'],
      ] as const)(
        'B4 · %s: «¿quién está libre…?», toca el hueco de Marco y «Ese hueco es para David Ortiz»: se prepara el corte de ese hueco, no la manicura de siempre',
        async (_quien, sesion, idioma) => {
          const pregunta =
            idioma === 'en' ? QUIEN_ESTA_LIBRE_EN : QUIEN_ESTA_LIBRE;
          const antes = await quienEstaLibre(sesion, pregunta);
          const tocado = await tocaElDeMarco(sesion, antes, pregunta);

          const m = montar({
            datos: demo(),
            agenda: agendaDel12(),
            historial: tocado.historial,
          });
          comoEnLa3829(m);
          const r = await escribe(
            m,
            idioma === 'en'
              ? 'That slot is for David Ortiz'
              : 'Ese hueco es para David Ortiz',
            tocado.tras as unknown as Prisma.JsonValue,
            undefined,
            { sesion, turnos: 2 },
          );

          expect(deLoDeSiempre(m)).toEqual([]);
          /* la búsqueda no busca otra vez: le da el hueco que tocó */
          const vistos = loQueVioElModelo(m);
          expect(String(vistos[1].error)).toContain(
            `hueco_ref ${antes.deMarco.ref}`,
          );
          expect(resumenes(m)).toContain(
            `huecos: el cliente 43 es para el hueco ${antes.deMarco.ref} que ya eligió: que lo prepare`,
          );
          /* a la agenda solo llega la revalidación del hueco al prepararlo */
          expect(m.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
          expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
            expect.objectContaining({
              sedeId: 5,
              servicioId: 191,
              profesionalId: 26,
              soloInicioMin: 600,
            }),
          );
          expect(r.mensaje.texto).toBe(EL_CORTE_DE_MARCO[idioma]);
          const final = memoriaFinal(m);
          expect(final.propuesta).toEqual(
            expect.objectContaining({
              tipo: 'RESERVA',
              clienteId: 43,
              huecoRef: antes.deMarco.ref,
            }),
          );
          expect(final.propuesta?.reserva).toEqual(
            expect.objectContaining({
              sedeId: 5,
              dia: '2027-01-12',
              hora: '10:00',
            }),
          );
          expect(final.propuesta?.reserva?.tramo).toEqual(
            expect.objectContaining({ servicioId: 191, profesionalId: 26 }),
          );
          expect(final.propuesta?.deSiempre).toBeUndefined();
          /* nada se hizo: hace falta su Confirmar o su «sí» */
          expect(m.acciones.reservar).not.toHaveBeenCalled();
        },
      );

      /* B4, elegido por escrito (R8A-3): tras «¿quién está libre…?», «el de
         las 10 con Marco» (el modelo pregunta para quién es) y luego «Para
         David Ortiz»: la pregunta va dos mensajes atrás, pero el hueco ya
         lo eligió. Igual para el admin de sede y para el dueño. */
      it.each([
        ['el admin de Demo Centro', ADMIN_CENTRO],
        ['el dueño', DUENO],
      ] as const)(
        'B4 · %s: «¿quién está libre…?», «el de las 10 con Marco» y luego «Para David Ortiz»: se prepara ese corte con Marco',
        async (_quien, sesion) => {
          const antes = await quienEstaLibre(sesion);
          const ELIGE = 'el de las 10 con Marco';
          const PREGUNTA =
            '¿Para quién es la cita de las 10:00 con Marco Ruiz?';
          const m2 = montar({
            datos: demo(),
            agenda: agendaDel12(),
            historial: [
              {
                rol: 'assistant',
                texto: antes.r.mensaje.texto ?? '',
                tarjetas: antes.r.mensaje.tarjetas,
              },
              { rol: 'user', texto: QUIEN_ESTA_LIBRE, tarjetas: null },
            ],
          });
          m2.openai.chat.mockResolvedValue(texto(PREGUNTA));
          const r2 = await escribe(
            m2,
            ELIGE,
            antes.tras as unknown as Prisma.JsonValue,
            undefined,
            { sesion, turnos: 1 },
          );
          expect(r2.mensaje.texto).toBe(PREGUNTA);
          expect(memoriaFinal(m2).propuesta).toBeNull();

          const m = montar({
            datos: demo(),
            agenda: agendaDel12(),
            historial: [
              { rol: 'assistant', texto: PREGUNTA, tarjetas: [] },
              { rol: 'user', texto: ELIGE, tarjetas: null },
              {
                rol: 'assistant',
                texto: antes.r.mensaje.texto ?? '',
                tarjetas: antes.r.mensaje.tarjetas,
              },
              { rol: 'user', texto: QUIEN_ESTA_LIBRE, tarjetas: null },
            ],
          });
          comoEnLa3829(m);
          const r = await escribe(
            m,
            'Para David Ortiz',
            memoriaFinal(m2) as unknown as Prisma.JsonValue,
            undefined,
            { sesion, turnos: 2 },
          );

          expect(deLoDeSiempre(m)).toEqual([]);
          expect(resumenes(m)).toContain(
            `huecos: el cliente 43 es para el hueco ${antes.deMarco.ref} que ya eligió: que lo prepare`,
          );
          expect(r.mensaje.texto).toBe(EL_CORTE_DE_MARCO.es);
          const final = memoriaFinal(m);
          expect(final.propuesta?.huecoRef).toBe(antes.deMarco.ref);
          expect(final.propuesta?.reserva?.tramo).toEqual(
            expect.objectContaining({ servicioId: 191, profesionalId: 26 }),
          );
          expect(final.propuesta?.deSiempre).toBeUndefined();
          expect(m.acciones.reservar).not.toHaveBeenCalled();
        },
      );

      /* B4: elegido y nombrado en el mismo mensaje, justo tras «¿quién está
         libre…?» («el de las 10 con Marco para David Ortiz», R8A-3): lo de
         siempre ya no lo pisaba; ahora tampoco se busca otra vez: se
         prepara ese hueco. */
      it('B4 · tras «¿quién está libre…?», «el de las 10 con Marco para David Ortiz»: se prepara ese hueco, sin buscar otra vez', async () => {
        const antes = await quienEstaLibre(DUENO);
        const m = montar({
          datos: demo(),
          agenda: agendaDel12(),
          historial: [
            {
              rol: 'assistant',
              texto: antes.r.mensaje.texto ?? '',
              tarjetas: antes.r.mensaje.tarjetas,
            },
            { rol: 'user', texto: QUIEN_ESTA_LIBRE, tarjetas: null },
          ],
        });
        comoEnLa3829(m);
        const r = await escribe(
          m,
          'el de las 10 con Marco para David Ortiz',
          antes.tras as unknown as Prisma.JsonValue,
          undefined,
          { sesion: DUENO, turnos: 1 },
        );

        expect(deLoDeSiempre(m)).toEqual([]);
        expect(m.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
        expect(r.mensaje.texto).toBe(EL_CORTE_DE_MARCO.es);
        expect(memoriaFinal(m).propuesta?.huecoRef).toBe(antes.deMarco.ref);
      });

      /* B4: si tras decírselo vuelve a buscar, esa búsqueda ya no se para
         (si el hueco ya no estuviera libre, no daría vueltas), y lo de
         siempre sigue sin pisar el corte que eligió. */
      it('B4 · si el modelo vuelve a buscar tras decirle que prepare el hueco, la búsqueda sigue, una vez, y sigue siendo el corte', async () => {
        const antes = await quienEstaLibre(ADMIN_CENTRO);
        const tocado = await tocaElDeMarco(ADMIN_CENTRO, antes);
        const m = montar({
          datos: demo(),
          agenda: agendaDel12(),
          historial: tocado.historial,
        });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: DAVID.nombre }),
          )
          .mockResolvedValueOnce(pide('buscar_huecos', CORTE_CON_MARCO))
          .mockResolvedValueOnce(pide('buscar_huecos', CORTE_CON_MARCO))
          .mockImplementation(() => {
            const vistos = loQueVioElModelo(m);
            if (vistos[vistos.length - 1]?.propuesta) {
              return Promise.resolve(texto('He preparado la reserva.'));
            }
            const hueco = refDelHueco(vistos, '10:00', 'Marco Ruiz');
            return Promise.resolve(
              hueco
                ? pide('preparar_reserva', {
                    hueco_ref: hueco,
                    cliente_ref: refDelCliente(vistos, DAVID.nombre),
                  })
                : texto('No he podido prepararla.'),
            );
          });
        const r = await escribe(
          m,
          'Ese hueco es para David Ortiz',
          tocado.tras as unknown as Prisma.JsonValue,
          undefined,
          { sesion: ADMIN_CENTRO, turnos: 2 },
        );

        expect(deLoDeSiempre(m)).toEqual([]);
        expect(
          resumenes(m).filter((x) => /que ya eligió: que lo prepare$/.test(x)),
        ).toHaveLength(1);
        expect(resumenes(m)).toContainEqual(
          expect.stringMatching(
            /^huecos Corte de pelo en Demo Centro 2027-01-12 /,
          ),
        );
        expect(r.mensaje.texto).toBe(EL_CORTE_DE_MARCO.es);
        expect(memoriaFinal(m).propuesta?.reserva?.tramo).toEqual(
          expect.objectContaining({ servicioId: 191, profesionalId: 26 }),
        );
        expect(memoriaFinal(m).propuesta?.deSiempre).toBeUndefined();
        expect(m.acciones.reservar).not.toHaveBeenCalled();
      });

      /* B4, de control: con otra hora («…, pero a las 11») ya no es ese
         hueco y se busca; lo de siempre sigue sin pisar el servicio del
         hueco que tocó (el corte). */
      it('B4 · de control: tras tocar el hueco, «Para David Ortiz, pero a las 11» busca otra vez, y lo de siempre no lo manda a la manicura', async () => {
        const antes = await quienEstaLibre(ADMIN_CENTRO);
        const tocado = await tocaElDeMarco(ADMIN_CENTRO, antes);
        const m = montar({
          datos: demo(),
          agenda: agendaDel12(),
          historial: tocado.historial,
        });
        comoEnLa3829(m, {
          busqueda: { ...CORTE_CON_MARCO, hora_preferida: '11:00' },
          hora: '11:00',
        });
        const r = await escribe(
          m,
          'Para David Ortiz, pero a las 11',
          tocado.tras as unknown as Prisma.JsonValue,
          undefined,
          { sesion: ADMIN_CENTRO, turnos: 2 },
        );

        expect(deLoDeSiempre(m)).toEqual([]);
        expect(loQueVioElModelo(m)[1].error).toBeUndefined();
        expect(r.mensaje.texto).toBe(
          'He preparado la reserva de Corte de pelo para David Ortiz, el martes 12 de enero a las 11:00 con Marco Ruiz en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
        );
        expect(memoriaFinal(m).propuesta?.deSiempre).toBeUndefined();
      });

      /* B4, de control: el hueco tocado vale en el turno siguiente, como
         antes (la ventana de R6A-2). Con otro mensaje en medio, «Para David
         Ortiz» es una reserva nueva y va lo de siempre (su manicura). */
      it('B4 · de control: dos turnos después de tocarlo, el hueco ya no manda: lo de siempre de David, como en una reserva nueva', async () => {
        const antes = await quienEstaLibre(ADMIN_CENTRO);
        const tocado = await tocaElDeMarco(ADMIN_CENTRO, antes);
        /* sin nada que parezca un servicio («momento» lo parecería) */
        const ESPERA = 'Vale, gracias';
        const m2 = montar({
          datos: demo(),
          agenda: agendaDel12(),
          historial: tocado.historial,
        });
        m2.openai.chat.mockResolvedValue(texto('De nada.'));
        await escribe(
          m2,
          ESPERA,
          tocado.tras as unknown as Prisma.JsonValue,
          undefined,
          { sesion: ADMIN_CENTRO, turnos: 2 },
        );

        const m = montar({
          datos: demo(),
          agenda: agendaDel12(),
          historial: [
            { rol: 'assistant', texto: 'De nada.', tarjetas: [] },
            { rol: 'user', texto: ESPERA, tarjetas: null },
            ...tocado.historial,
          ],
        });
        comoEnLa3829(m);
        await escribe(
          m,
          'Para David Ortiz',
          memoriaFinal(m2) as unknown as Prisma.JsonValue,
          undefined,
          { sesion: ADMIN_CENTRO, turnos: 3 },
        );

        expect(deLoDeSiempre(m)).toEqual([
          'huecos: sin servicio en el mensaje, el de siempre del cliente 43 es el 193, no el 191',
        ]);
        /* y la búsqueda de después es la de su manicura */
        expect(resumenes(m)).toContainEqual(
          expect.stringMatching(
            /^huecos Manicura semipermanente en Demo Centro 2027-01-12 /,
          ),
        );
      });

      /* NU2 (medio), 3815 y 3852 → 3853: «Resérvale a Marina Nunez el
         martes 12 de enero a las 10» (nueva: sin servicio ni sede de
         siempre, y el mensaje no dice ninguna de las dos). El modelo busca
         el servicio sin texto («Falta texto: qué servicio busca.») y
         pregunta solo el servicio; en el turno siguiente, «Un corte», la
         sede (3854 → 3855): dos preguntas. Tiene que ser una, sea cual sea
         la herramienta que llame. */
      const MARINA_SIN_SERVICIO =
        'Resérvale a Marina Nunez el martes 12 de enero a las 10';
      const UNA_PREGUNTA = {
        es: '¿Qué servicio le reservo a Marina Nunez, y en qué sede: Demo Centro o Demo Playa?',
        en: 'Which service should I book for Marina Nunez, and at which location: Demo Centro or Demo Playa?',
      };
      const NUEVA = 'no tiene citas en tus sedes de los últimos 6 meses';
      const errorDeLaPregunta = (
        nombre: string,
        porQue: string,
        pregunta: string,
        yLaSede: boolean,
      ) =>
        `Para «${nombre}» el mensaje no dice el servicio y no tiene uno de siempre (${porQue}): no busques ni prepares nada. Pregúntale de tú qué servicio${yLaSede ? ' y en qué sede' : ''}, en una frase: «${pregunta}».`;

      it.each([
        ['sin texto, como en la 3852', {}],
        ['con un texto que no es un servicio («cita»)', { texto: 'cita' }],
      ] as const)(
        'NU2 · (es) el modelo llama a buscar_servicio %s y pregunta solo el servicio: una sola pregunta por el servicio y la sede, sin preparar nada',
        async (_como, args) => {
          const m = montar({ datos: demo(), agenda: agendaDel12() });
          m.openai.chat
            .mockResolvedValueOnce(
              pide('buscar_cliente', { texto: MARINA.nombre }),
            )
            .mockResolvedValueOnce(pide('buscar_servicio', args))
            .mockResolvedValue(
              texto('¿Qué servicio quieres reservarle a Marina Nunez?'),
            );

          const r = await escribe(
            m,
            MARINA_SIN_SERVICIO,
            memoriaNegocioVacia(),
            undefined,
            { sesion: DUENO },
          );

          /* sin texto, en el error; con «cita», en la nota */
          expect(JSON.stringify(loQueVioElModelo(m)[1])).toContain(
            errorDeLaPregunta(MARINA.nombre, NUEVA, UNA_PREGUNTA.es, true),
          );
          expect(resumenes(m)).toContain(
            'buscar_servicio: sin servicio en el mensaje y el cliente 127 no tiene uno de siempre: que pregunte',
          );
          expect(r.mensaje.texto).toBe(UNA_PREGUNTA.es);
          expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
          expect(memoriaFinal(m).propuesta).toBeNull();
        },
      );

      it('NU2 · (en) «Book Marina Nunez on Tuesday 12 January at 10»: buscar_servicio sin texto y el modelo pregunta solo el servicio: una sola pregunta, en inglés', async () => {
        const m = montar({ datos: demo(), agenda: agendaDel12() });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: MARINA.nombre }),
          )
          .mockResolvedValueOnce(pide('buscar_servicio', {}))
          .mockResolvedValue(
            texto('Which service would you like to book for Marina Nunez?'),
          );

        const r = await escribe(
          m,
          'Book Marina Nunez on Tuesday 12 January at 10',
          memoriaNegocioVacia(),
          undefined,
          { sesion: { ...DUENO, idioma: 'en' } },
        );

        expect(String(loQueVioElModelo(m)[1].error)).toContain(UNA_PREGUNTA.es);
        expect(r.mensaje.texto).toBe(UNA_PREGUNTA.en);
        expect(memoriaFinal(m).propuesta).toBeNull();
      });

      it('NU2 · el modelo no llama a nada más que a buscar_cliente y pregunta solo el servicio: también una sola pregunta', async () => {
        const m = montar({ datos: demo(), agenda: agendaDel12() });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: MARINA.nombre }),
          )
          .mockResolvedValue(
            texto('¿Qué servicio quieres reservarle a Marina Nunez?'),
          );

        const r = await escribe(
          m,
          MARINA_SIN_SERVICIO,
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        expect(r.mensaje.texto).toBe(UNA_PREGUNTA.es);
        expect(r.mensaje.tarjetas.map((x) => x.tipo)).toEqual(['clientes']);
        expect(memoriaFinal(m).propuesta).toBeNull();
      });

      it('NU2 · el modelo busca huecos y, tras el error, pregunta solo el servicio: la pregunta que se le dio, entera', async () => {
        const m = montar({ datos: demo(), agenda: agendaDel12() });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: MARINA.nombre }),
          )
          .mockResolvedValueOnce(
            pide('buscar_huecos', {
              sede_id: 5,
              servicio_id: 191,
              fecha: '2027-01-12',
              hora_preferida: '10:00',
            }),
          )
          .mockResolvedValue(texto('¿Qué le reservo a Marina?'));

        const r = await escribe(
          m,
          MARINA_SIN_SERVICIO,
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        expect(loQueVioElModelo(m)[1].error).toBe(
          errorDeLaPregunta(MARINA.nombre, NUEVA, UNA_PREGUNTA.es, true),
        );
        expect(r.mensaje.texto).toBe(UNA_PREGUNTA.es);
      });

      it('NU2 · con una frase delante de su pregunta, la frase se queda y la pregunta es la de las dos cosas', async () => {
        const m = montar({ datos: demo(), agenda: agendaDel12() });
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: MARINA.nombre }),
          )
          .mockResolvedValueOnce(pide('buscar_servicio', {}))
          .mockResolvedValue(
            texto('Marina Nunez es nueva. ¿Qué servicio quieres reservarle?'),
          );

        const r = await escribe(
          m,
          MARINA_SIN_SERVICIO,
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        expect(r.mensaje.texto).toBe(
          `Marina Nunez es nueva. ${UNA_PREGUNTA.es}`,
        );
      });

      it('NU2 · de control: si el turno también enseña a otro cliente (su tarjeta), el texto del modelo se queda', async () => {
        const m = montar({ datos: demo(), agenda: agendaDel12() });
        const SUYO =
          'He encontrado a las dos. ¿Qué servicio quieres reservarle a Marina?';
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: MARINA.nombre }),
          )
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: 'Ana Molina' }),
          )
          .mockResolvedValue(texto(SUYO));

        const r = await escribe(
          m,
          `${MARINA_SIN_SERVICIO} y búscame también a Ana Molina`,
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        /* la tarjeta que queda es la de Ana: el texto no es solo de Marina */
        expect(JSON.stringify(r.mensaje.tarjetas)).toContain('Ana Molina');
        expect(r.mensaje.texto).toBe(SUYO);
      });

      /* NU2, de control: con la pregunta entera del modelo, su texto vale
         tal cual; Elena (con sede de siempre y sin servicio de siempre),
         solo el servicio; el admin de sede, nunca la sede. */
      it('NU2 · de control: si el modelo ya pregunta las dos cosas, su texto se queda', async () => {
        const m = montar({ datos: demo(), agenda: agendaDel12() });
        const SUYA =
          'Vale. ¿Qué servicio le reservo a Marina Nunez, y en qué sede: Demo Centro o Demo Playa?';
        m.openai.chat
          .mockResolvedValueOnce(
            pide('buscar_cliente', { texto: MARINA.nombre }),
          )
          .mockResolvedValueOnce(pide('buscar_servicio', {}))
          .mockResolvedValue(texto(SUYA));

        const r = await escribe(
          m,
          MARINA_SIN_SERVICIO,
          memoriaNegocioVacia(),
          undefined,
          { sesion: DUENO },
        );

        expect(r.mensaje.texto).toBe(SUYA);
      });

      it.each([
        [
          'Elena Soto, con el dueño (sede de siempre, sin servicio de siempre)',
          DUENO,
          ELENA.nombre,
          'no se ha hecho uno más que los otros',
        ],
        [
          'Marina Nunez, con el admin de Demo Centro (su sede es fija)',
          ADMIN_CENTRO,
          MARINA.nombre,
          NUEVA,
        ],
      ] as const)(
        'NU2 · de control: %s: buscar_servicio sin texto da solo la pregunta del servicio, y el texto del modelo se queda',
        async (_quien, sesion, nombre, porQue) => {
          const m = montar({ datos: demo(), agenda: agendaDel12() });
          const SOLO_EL_SERVICIO = `¿Qué servicio quieres reservarle a ${nombre}?`;
          m.openai.chat
            .mockResolvedValueOnce(pide('buscar_cliente', { texto: nombre }))
            .mockResolvedValueOnce(pide('buscar_servicio', {}))
            .mockResolvedValue(texto(SOLO_EL_SERVICIO));

          const r = await escribe(
            m,
            `Resérvale a ${nombre} el martes 12 de enero a las 10`,
            memoriaNegocioVacia(),
            undefined,
            { sesion },
          );

          expect(loQueVioElModelo(m)[1].error).toBe(
            errorDeLaPregunta(
              nombre,
              porQue,
              `¿Qué servicio le reservo a ${nombre}?`,
              false,
            ),
          );
          expect(r.mensaje.texto).toBe(SOLO_EL_SERVICIO);
          expect(memoriaFinal(m).propuesta).toBeNull();
        },
      );

      /* M1 (vivo 25/12, 3838 → 3843): Irene Prueba Modelo (119) tiene su
         manicura del martes 29 a las 10:30 en Demo Centro (la 926, la única
         en pie). «Pásala a la playa, a la misma hora» da los dos pasos
         (R7A-5, R8B-4) y su «sí» prepara la reserva nueva en Demo Playa: el
         primer paso. Su «Ojo» decía «esto crea otra. Si querías moverla,
         dímelo», justo lo que acababa de pedir. Ahora dice que, cuando
         confirme esta, le prepara la cancelación de esa; y al confirmarla,
         se la ofrece sin hacer nada (la cancelación va con su tarjeta y su
         «sí»). */
      describe('M1 · el «Ojo» del primer paso de llevar una cita a otra sede', () => {
        const IRENE = { id: 119, nombre: 'Irene Prueba Modelo' };
        /** Las citas de verdad de Irene en dev: solo sigue en pie la 926. */
        const CITAS_DE_IRENE: CitaDeVerdad[] = [
          [946, 5, 193, 26, 'CANCELLED', '2026-12-31T09:15:00Z'],
          [941, 5, 191, 25, 'CANCELLED', '2026-12-30T16:00:00Z'],
          [944, 5, 191, 25, 'CANCELLED', '2026-12-30T16:00:00Z'],
          [926, 5, 193, 25, 'PENDING', '2026-12-29T09:30:00Z'],
        ];
        /** Cuando se escribió la 3840: el 29 es «el martes 29». */
        const EL_25 = new Date('2026-12-25T17:04:44.000Z');
        const PASALA = 'Pásala a la playa, a la misma hora';
        /** La 3841: lo que contestó el modelo con el error de los dos pasos. */
        const DOS_PASOS =
          'Una cita no se puede pasar de una sede a otra. Si quieres que Irene vaya a Demo Playa, primero le busco un hueco allí y te preparo una reserva nueva; cuando la confirmes, preparo la cancelación de esta cita. ¿Le busco hueco en Demo Playa?';
        const MOVE_IT = 'Move it to Demo Playa, same time';
        const TWO_STEPS =
          "An appointment can't be moved from one location to another. If you want Irene to go to Demo Playa, first I'll look for a slot there and prepare a new booking; once you confirm it, I'll prepare the cancellation of this one. Shall I look for a slot at Demo Playa?";
        /** La 3843, con su «Ojo» de verdad (en español y en inglés). */
        const PRIMER_PASO: Record<'es' | 'en', string> = {
          es: 'He preparado la reserva de Manicura semipermanente para Irene Prueba Modelo, el martes 29 a las 10:30 con Paula Gomez en Demo Playa. Ojo: Irene Prueba Modelo ya tiene cita de Manicura semipermanente el martes 29 a las 10:30 en Demo Centro. Cuando confirmes esta, te preparo la cancelación de esa. ¿La confirmo? (o pulsa Confirmar)',
          en: "I've prepared Irene Prueba Modelo's Gel manicure booking for Tuesday 29 at 10:30 with Paula Gomez at Demo Playa. Heads up: Irene Prueba Modelo already has an appointment for Gel manicure on Tuesday 29 at 10:30 at Demo Centro. Once you confirm this one, I'll prepare the cancellation of that one. Shall I confirm it? (or press Confirm)",
        };
        /** El «Hecho» de esa reserva, con la pregunta del segundo paso. */
        const HECHO: Record<'es' | 'en', string> = {
          es: 'Hecho: he reservado la cita de Manicura semipermanente de Irene Prueba Modelo para el martes 29 a las 10:30 con Paula Gomez en Demo Playa. ¿Te preparo ahora la cancelación de su cita del martes 29 a las 10:30 en Demo Centro?',
          en: "Done: I've booked Irene Prueba Modelo's Gel manicure appointment for Tuesday 29 at 10:30 with Paula Gomez at Demo Playa. Shall I now prepare the cancellation of their appointment on Tuesday 29 at 10:30 at Demo Centro?",
        };
        /** El martes 29: Lucia en Demo Centro y Paula en Demo Playa, a las 10:00, 10:30 y 11:00. */
        const agendaDel29 = () =>
          agendaDeServicios('2026-12-29', [
            [600, 25],
            [630, 25],
            [600, 27],
            [630, 27],
            [660, 27],
          ]);
        /** La búsqueda del «sí» en la 3843: la manicura en Demo Playa, cerca de las 10:30. */
        const EN_LA_PLAYA = {
          sede_id: 6,
          servicio_id: 193,
          fecha: '2026-12-29',
          hora_preferida: '10:30',
          reserva_nueva: true,
        };
        const enIngles = { ...DUENO, idioma: 'en' as const };

        /**
         * La demo con Irene: su historia (para lo de siempre), sus próximas
         * citas (las que lee la reserva para su «Ojo», con un solo userId:
         * las de su historia que siguen en pie, la más cercana primero) y
         * la 926 (la que se lee al moverla o cancelarla). `sinLa926`: ya
         * se anuló.
         */
        function demoDeIrene(sinLa926 = false) {
          const citas: CitaDeVerdad[] = CITAS_DE_IRENE.map((c) =>
            sinLa926 && c[0] === 926 ? [926, 5, 193, 25, 'CANCELLED', c[5]] : c,
          );
          const datos = conHistoria(demo(), { [IRENE.id]: citas });
          const antes = datos.appointment.findMany.getMockImplementation() as
            | ((q: unknown) => Promise<unknown[]>)
            | undefined;
          datos.appointment.findMany.mockImplementation(
            (q: { where?: Record<string, unknown> }) => {
              const w = q?.where ?? {};
              if (w.userId !== IRENE.id) {
                return antes?.(q) ?? Promise.resolve([]);
              }
              const fuera =
                (w.estado as { notIn?: string[] } | undefined)?.notIn ?? [];
              const desde = (w.horaInicio as { gte?: Date } | undefined)?.gte;
              return Promise.resolve(
                citas
                  .filter(
                    ([, , , , estado, inicio]) =>
                      !fuera.includes(estado) &&
                      (!desde || new Date(inicio) >= desde),
                  )
                  .sort((x, y) => x[5].localeCompare(y[5]))
                  .map(([id, sedeId, serviceId, profesionalId, , inicio]) => ({
                    id,
                    sedeId,
                    horaInicio: new Date(inicio),
                    profesional: { nombre: EQUIPO[profesionalId].nombre },
                    service: {
                      translations: [
                        { language: 'es', name: SERVICIOS[serviceId].es },
                        { language: 'en', name: SERVICIOS[serviceId].en },
                      ],
                    },
                    sede: {
                      nombre: sedeId === 5 ? 'Demo Centro' : 'Demo Playa',
                    },
                  })),
              );
            },
          );
          datos.appointment.findFirst.mockResolvedValue({
            id: 926,
            sedeId: 5,
            serviceId: 193,
            profesionalId: 25,
            duracion: 45,
            estado: sinLa926
              ? AppointmentStatus.CANCELLED
              : AppointmentStatus.PENDING,
            horaInicio: new Date('2026-12-29T09:30:00.000Z'),
            userId: IRENE.id,
            profesional: { nombre: 'Lucia Fernandez' },
            service: {
              translations: [
                { language: 'es', name: 'Manicura semipermanente' },
                { language: 'en', name: 'Gel manicure' },
              ],
            },
            sede: { nombre: 'Demo Centro' },
            user: {
              email: 'cliente119@bookmydemo.es',
              UserData: { name: IRENE.nombre, phone: '+34 600 000 119' },
            },
          });
          return datos;
        }

        /** Lo que ya sabe el chat tras la 3839: Irene (k1) y su cita (c2). */
        const conIrene = (): MemoriaNegocio => ({
          ...memoriaNegocioVacia(),
          contador: 2,
          clientes: [
            {
              ref: 'k1',
              id: IRENE.id,
              nombre: IRENE.nombre,
              contacto: '…119 · c***@bookmydemo.es',
              deFuera: false,
              creadoAqui: false,
              turno: 2,
            },
          ],
          clienteFoco: IRENE.id,
          citas: [
            {
              ref: 'c2',
              id: 926,
              sedeId: 5,
              clienteId: IRENE.id,
              clienteNombre: IRENE.nombre,
              resumen:
                'Manicura semipermanente de Irene Prueba Modelo en Demo Centro, 2026-12-29 a las 10:30 con Lucia Fernandez (Pendiente)',
              turno: 2,
              modificable: true,
              servicioId: 193,
              inicio: '2026-12-29T09:30:00.000Z',
            },
          ],
        });

        /** 3840 → 3841: «Pásala a la playa…» da los dos pasos, sin buscar ni preparar nada. */
        async function losDosPasos() {
          const m = montar({ datos: demoDeIrene(), agenda: agendaDel29() });
          m.openai.chat
            .mockResolvedValueOnce(
              pide('buscar_huecos', {
                cita_ref: 'c2',
                sede_id: 6,
                fecha: '2026-12-29',
                hora_preferida: '10:30',
              }),
            )
            .mockResolvedValue(texto(DOS_PASOS));
          const r = await escribe(m, PASALA, conIrene(), undefined, {
            sesion: DUENO,
            turnos: 2,
          });
          expect(resumenes(m)).toContain(
            'huecos: la cita 926 es de la sede 5 y el mensaje pide la 6',
          );
          expect(r.mensaje.texto).toBe(DOS_PASOS);
          expect(memoriaFinal(m).propuesta).toBeNull();
          return memoriaFinal(m);
        }

        /**
         * 3842 → 3843: el «sí» (o «yes»): el modelo busca la manicura en
         * Demo Playa con reserva_nueva y prepara la de las 10:30 con Paula,
         * como entonces. Con `soloBusca`, solo busca (los huecos quedan en
         * su tarjeta para elegir).
         */
        async function elSi(
          tras: MemoriaNegocio,
          o: {
            sesion?: SesionNegocio;
            si?: string;
            soloBusca?: boolean;
            datos?: ReturnType<typeof demoDeIrene>;
          } = {},
        ) {
          const sesion = o.sesion ?? DUENO;
          const en = sesion.idioma === 'en';
          const m = montar({
            datos: o.datos ?? demoDeIrene(),
            agenda: agendaDel29(),
            historial: [
              {
                rol: 'assistant',
                texto: en ? TWO_STEPS : DOS_PASOS,
                tarjetas: [],
              },
              { rol: 'user', texto: en ? MOVE_IT : PASALA, tarjetas: null },
            ],
          });
          m.openai.chat.mockResolvedValueOnce(
            pide('buscar_huecos', EN_LA_PLAYA),
          );
          if (o.soloBusca) {
            m.openai.chat.mockResolvedValue(
              texto(
                'En Demo Playa el martes 29 hay hueco a las 10:00, a las 10:30 y a las 11:00 con Paula Gomez. ¿Cuál prefieres?',
              ),
            );
          } else {
            m.openai.chat
              .mockImplementationOnce(() =>
                Promise.resolve(
                  pide('preparar_reserva', {
                    hueco_ref: refDelHueco(
                      loQueVioElModelo(m),
                      '10:30',
                      'Paula Gomez',
                    ),
                    cliente_ref: 'k1',
                  }),
                ),
              )
              .mockResolvedValue(texto('He preparado la reserva.'));
          }
          const r = await escribe(
            m,
            o.si ?? (en ? 'yes' : 'sí'),
            tras,
            undefined,
            {
              sesion,
              turnos: 3,
            },
          );
          return { m, r, tras: memoriaFinal(m) };
        }

        /** La historia tras el primer paso (lo más nuevo primero). */
        const trasElPrimerPaso = (
          r: Awaited<ReturnType<typeof elSi>>['r'],
          en = false,
        ): Historia => [
          {
            rol: 'assistant',
            texto: r.mensaje.texto ?? '',
            tarjetas: r.mensaje.tarjetas,
          },
          { rol: 'user', texto: en ? 'yes' : 'sí', tarjetas: null },
          { rol: 'assistant', texto: en ? TWO_STEPS : DOS_PASOS, tarjetas: [] },
          { rol: 'user', texto: en ? MOVE_IT : PASALA, tarjetas: null },
        ];

        it('M1 · vivo 25/12 · 3840 → 3843 · tras «Pásala a la playa, a la misma hora» y los dos pasos, el «sí» prepara la reserva nueva en Demo Playa y su «Ojo» dice que, cuando la confirme, le prepara la cancelación de la de Demo Centro (el texto sale tal cual), sin cancelar nada', async () => {
          jest.setSystemTime(EL_25);
          const tras1 = await losDosPasos();

          const { m, r, tras } = await elSi(tras1);

          expect(r.mensaje.texto).toBe(PRIMER_PASO.es);
          expect(r.mensaje.texto).not.toContain('Si querías moverla');
          expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['resumen']);
          expect(tras.propuesta?.reserva).toEqual(
            expect.objectContaining({
              sedeId: 6,
              dia: '2026-12-29',
              hora: '10:30',
            }),
          );
          expect(m.acciones.reservar).not.toHaveBeenCalled();
          expect(m.acciones.cancelar).not.toHaveBeenCalled();
          expect(m.acciones.mover).not.toHaveBeenCalled();
        });

        it('M1 · en inglés: tras «Move it to Demo Playa, same time» y los dos pasos, el «yes» prepara la reserva nueva con su «Heads up» de verdad, sin cancelar nada', async () => {
          jest.setSystemTime(EL_25);

          const { m, r } = await elSi(conIrene(), { sesion: enIngles });

          expect(r.mensaje.texto).toBe(PRIMER_PASO.en);
          expect(r.mensaje.texto).not.toContain('If you meant to move it');
          expect(m.acciones.cancelar).not.toHaveBeenCalled();
        });

        it('M1 · la búsqueda con reserva_nueva tras los dos pasos deja los huecos en su tarjeta: al elegir el de las 10:30 en el turno siguiente, el «Ojo» también es el del primer paso', async () => {
          jest.setSystemTime(EL_25);
          const busca = await elSi(conIrene(), { soloBusca: true });
          expect(busca.tras.propuesta).toBeNull();
          const elDeLas1030 = busca.tras.huecos.find(
            (h) => h.hora === '10:30' && h.profesional === 'Paula Gomez',
          );
          expect(elDeLas1030).toBeDefined();
          const m = montar({
            datos: demoDeIrene(),
            agenda: agendaDel29(),
            historial: trasElPrimerPaso(busca.r),
          });
          m.openai.chat.mockResolvedValue(texto('He preparado la reserva.'));

          const r = await escribe(
            m,
            'A las 10:30 con Paula Gomez',
            busca.tras,
            { tipo: 'elegir_hueco', ref: elDeLas1030!.ref },
            { sesion: DUENO, turnos: 4 },
          );

          expect(r.mensaje.texto).toBe(PRIMER_PASO.es);
          expect(m.acciones.cancelar).not.toHaveBeenCalled();
        });

        it('M1 · de control: esos huecos solo son el primer paso en el turno siguiente; elegido uno dos turnos después, el «Ojo» es el de siempre', async () => {
          jest.setSystemTime(EL_25);
          const busca = await elSi(conIrene(), { soloBusca: true });
          const elDeLas1030 = busca.tras.huecos.find(
            (h) => h.hora === '10:30' && h.profesional === 'Paula Gomez',
          );
          const m = montar({
            datos: demoDeIrene(),
            agenda: agendaDel29(),
            historial: trasElPrimerPaso(busca.r),
          });
          m.openai.chat.mockResolvedValue(texto('He preparado la reserva.'));

          const r = await escribe(
            m,
            'A las 10:30 con Paula Gomez',
            busca.tras,
            { tipo: 'elegir_hueco', ref: elDeLas1030!.ref },
            { sesion: DUENO, turnos: 5 },
          );

          expect(r.mensaje.texto).toContain('; esto crea otra.');
          expect(r.mensaje.texto).not.toContain('te preparo la cancelación');
        });

        it.each([
          ['con un «sí» escrito', 'es', false],
          ['con el botón Confirmar', 'es', true],
          ['en inglés, con el botón Confirm', 'en', true],
        ] as const)(
          'M1 · %s, la reserva se hace y el «Hecho» pregunta si le prepara ahora la cancelación de la de Demo Centro: nada se cancela ni se prepara',
          async (_como, idioma, conBoton) => {
            jest.setSystemTime(EL_25);
            const en = idioma === 'en';
            const sesion = en ? enIngles : DUENO;
            const paso = await elSi(conIrene(), { sesion });
            expect(paso.r.mensaje.texto).toBe(PRIMER_PASO[idioma]);
            const ref = paso.tras.propuesta!.ref;
            const m = montar({
              datos: demoDeIrene(),
              agenda: agendaDel29(),
              historial: trasElPrimerPaso(paso.r, en),
            });
            if (!conBoton) {
              m.openai.chat.mockResolvedValueOnce(pide('confirmar', { ref }));
            }
            m.openai.chat.mockResolvedValue(texto(en ? 'Done.' : 'Hecho.'));

            const r = await escribe(
              m,
              conBoton ? (en ? 'Confirm' : 'Confirmar') : 'sí',
              paso.tras,
              conBoton ? { tipo: 'confirmar', ref } : undefined,
              { sesion, turnos: 4 },
            );

            expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
            expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual([
              'confirmada',
            ]);
            expect(r.mensaje.texto).toBe(HECHO[idioma]);
            expect(memoriaFinal(m).propuesta).toBeNull();
            expect(m.acciones.cancelar).not.toHaveBeenCalled();
          },
        );

        it('M1 · al «sí» a esa pregunta, la cancelación de la 926 sale con su tarjeta y espera su propio «sí»: aunque el modelo llame a confirmar en el mismo turno, no se cancela nada', async () => {
          jest.setSystemTime(EL_25);
          const paso = await elSi(conIrene());
          const ref = paso.tras.propuesta!.ref;
          const m3 = montar({
            datos: demoDeIrene(),
            agenda: agendaDel29(),
            historial: trasElPrimerPaso(paso.r),
          });
          m3.openai.chat
            .mockResolvedValueOnce(pide('confirmar', { ref }))
            .mockResolvedValue(texto('Hecho.'));
          const r3 = await escribe(m3, 'sí', paso.tras, undefined, {
            sesion: DUENO,
            turnos: 4,
          });
          expect(r3.mensaje.texto).toBe(HECHO.es);
          const tras3 = memoriaFinal(m3);
          const c2 = tras3.citas.find((c) => c.id === 926);
          expect(c2).toBeDefined();
          const m4 = montar({
            datos: demoDeIrene(),
            agenda: agendaDel29(),
            historial: [
              {
                rol: 'assistant',
                texto: r3.mensaje.texto ?? '',
                tarjetas: r3.mensaje.tarjetas,
              },
              { rol: 'user', texto: 'sí', tarjetas: null },
              ...trasElPrimerPaso(paso.r),
            ],
          });
          m4.openai.chat
            .mockResolvedValueOnce(
              pide('preparar_cancelacion', { cita_ref: c2!.ref }),
            )
            .mockImplementationOnce(() =>
              Promise.resolve(
                pide('confirmar', {
                  ref: String(loQueVioElModelo(m4)[0].propuesta),
                }),
              ),
            )
            .mockResolvedValue(texto('Hecho, cancelada.'));

          const r4 = await escribe(m4, 'sí', tras3, undefined, {
            sesion: DUENO,
            turnos: 5,
          });

          expect(m4.acciones.cancelar).not.toHaveBeenCalled();
          const cancelacion = memoriaFinal(m4).propuesta;
          expect(cancelacion).toEqual(
            expect.objectContaining({ tipo: 'CANCELACION', citaId: 926 }),
          );
          expect(resumenes(m4)).toContain(
            `confirmar ${cancelacion!.ref}: bloqueado (mismo turno)`,
          );
          expect(r4.mensaje.tarjetas.map((t) => t.tipo)).toEqual([
            'cancelacion',
          ]);
          /* con la nueva a la misma hora en Demo Playa, dice la sede (R9B-3) */
          expect(r4.mensaje.texto).toBe(
            'He preparado la cancelación de la cita de Manicura semipermanente de Irene Prueba Modelo del martes 29 a las 10:30 en Demo Centro. ¿La cancelo? (o pulsa «Sí, cancelar»)',
          );
        });

        it('M1 · de control: la misma reserva pedida sin los dos pasos («Resérvale a Irene Prueba Modelo una manicura en la playa…») sigue avisando de que crea otra y de que, si quería moverla, lo diga', async () => {
          jest.setSystemTime(EL_25);
          const m = montar({ datos: demoDeIrene(), agenda: agendaDel29() });
          m.openai.chat
            .mockResolvedValueOnce(pide('buscar_huecos', EN_LA_PLAYA))
            .mockImplementationOnce(() =>
              Promise.resolve(
                pide('preparar_reserva', {
                  hueco_ref: refDelHueco(
                    loQueVioElModelo(m),
                    '10:30',
                    'Paula Gomez',
                  ),
                  cliente_ref: 'k1',
                }),
              ),
            )
            .mockResolvedValue(texto('He preparado la reserva.'));

          const r = await escribe(
            m,
            'Resérvale a Irene Prueba Modelo una manicura semipermanente en la playa el martes 29 a las 10:30',
            conIrene(),
            undefined,
            { sesion: DUENO, turnos: 3 },
          );

          expect(r.mensaje.texto).toBe(
            'He preparado la reserva de Manicura semipermanente para Irene Prueba Modelo, el martes 29 a las 10:30 con Paula Gomez en Demo Playa. Ojo: Irene Prueba Modelo ya tiene cita de Manicura semipermanente el martes 29 a las 10:30 en Demo Centro; esto crea otra. Si querías moverla, dímelo. ¿La confirmo? (o pulsa Confirmar)',
          );
        });

        it('M1 · de control: si la 926 ya se anuló, el «sí» prepara la reserva sin prometer cancelar nada, y el «Hecho» no lo ofrece', async () => {
          jest.setSystemTime(EL_25);
          const paso = await elSi(conIrene(), { datos: demoDeIrene(true) });
          expect(paso.r.mensaje.texto).toBe(
            'He preparado la reserva de Manicura semipermanente para Irene Prueba Modelo, el martes 29 a las 10:30 con Paula Gomez en Demo Playa. ¿La confirmo? (o pulsa Confirmar)',
          );
          const ref = paso.tras.propuesta!.ref;
          const m = montar({
            datos: demoDeIrene(true),
            agenda: agendaDel29(),
            historial: trasElPrimerPaso(paso.r),
          });
          m.openai.chat.mockResolvedValue(texto('Hecho.'));

          const r = await escribe(
            m,
            'Confirmar',
            paso.tras,
            { tipo: 'confirmar', ref },
            { sesion: DUENO, turnos: 4 },
          );

          expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
          expect(r.mensaje.texto).toBe(
            'Hecho: he reservado la cita de Manicura semipermanente de Irene Prueba Modelo para el martes 29 a las 10:30 con Paula Gomez en Demo Playa.',
          );
        });

        /* Revisión de la duodécima ronda (R9B-2, R9B-3, R9B-6 y R9B-9). */

        /** El «Confirmar» de la propuesta del turno `turno`, con su historia. */
        async function confirmaLa(
          r: { mensaje: { texto: string | null; tarjetas: unknown } },
          tras: MemoriaNegocio,
          historia: Historia,
          dicho: string,
          turno: number,
          datos = demoDeIrene(),
        ) {
          const ref = tras.propuesta?.ref ?? '';
          const m = montar({
            datos,
            agenda: agendaDel29(),
            historial: [
              {
                rol: 'assistant',
                texto: r.mensaje.texto ?? '',
                tarjetas: r.mensaje.tarjetas,
              },
              { rol: 'user', texto: dicho, tarjetas: null },
              ...historia,
            ],
          });
          m.openai.chat.mockResolvedValue(texto('Hecho.'));
          const hecho = await escribe(
            m,
            'Confirmar',
            tras,
            { tipo: 'confirmar', ref },
            { sesion: DUENO, turnos: turno },
          );
          return { m, r: hecho };
        }

        /* R9B-2: «otra manicura … en Demo Playa» no es llevar la 926 allí.
           Con el «sí» a la pregunta del modelo (la de otra hora, o la de
           si le reserva otra), el «Ojo» es el de siempre y el «Hecho» no
           ofrece cancelar nada. */
        const OTRA =
          'Resérvale a Irene Prueba Modelo otra manicura semipermanente en Demo Playa el jueves 31 a las 11';
        it.each([
          [
            'a las 11 no hay y el modelo ofrece las 11:30',
            [[690, 27]] as Array<[number, number]>,
            true,
            'A las 11:00 no hay hueco en Demo Playa el jueves 31; el más cercano es a las 11:30 con Paula Gomez. ¿Se la reservo a las 11:30?',
            '11:30',
          ],
          [
            'el modelo pregunta si le reserva otra',
            [
              [660, 27],
              [690, 27],
            ] as Array<[number, number]>,
            false,
            'Irene Prueba Modelo ya tiene una cita de Manicura semipermanente el martes 29 a las 10:30 en Demo Centro. ¿Le reservo otra en Demo Playa el jueves 31 a las 11?',
            '11:00',
          ],
        ] as const)(
          'M1 · R9B-2 · «Resérvale … otra manicura semipermanente en Demo Playa el jueves 31 a las 11», %s, y el «sí»: el «Ojo» de siempre, sin prometer la cancelación de la de Demo Centro, y el «Hecho» no la ofrece',
          async (_como, libres, buscaAntes, pregunta, hora) => {
            jest.setSystemTime(EL_25);
            const agenda31 = () => agendaDeServicios('2026-12-31', libres);
            const BUSCA = {
              sede_id: 6,
              servicio_id: 193,
              fecha: '2026-12-31',
              hora_preferida: '11:00',
              reserva_nueva: true,
            };
            const m1 = montar({ datos: demoDeIrene(), agenda: agenda31() });
            if (buscaAntes) {
              m1.openai.chat.mockResolvedValueOnce(
                pide('buscar_huecos', BUSCA),
              );
            }
            m1.openai.chat.mockResolvedValue(texto(pregunta));
            const r1 = await escribe(m1, OTRA, conIrene(), undefined, {
              sesion: DUENO,
              turnos: 2,
            });
            const tras1 = memoriaFinal(m1);
            const historia: Historia = [
              {
                rol: 'assistant',
                texto: r1.mensaje.texto ?? '',
                tarjetas: r1.mensaje.tarjetas,
              },
              { rol: 'user', texto: OTRA, tarjetas: null },
            ];
            const m = montar({
              datos: demoDeIrene(),
              agenda: agenda31(),
              historial: historia,
            });
            if (!buscaAntes) {
              m.openai.chat.mockResolvedValueOnce(pide('buscar_huecos', BUSCA));
            }
            m.openai.chat
              .mockImplementationOnce(() =>
                Promise.resolve(
                  pide('preparar_reserva', {
                    hueco_ref:
                      refDelHueco(loQueVioElModelo(m), hora, 'Paula Gomez') ??
                      tras1.huecos.find((h) => h.hora === hora)?.ref,
                    cliente_ref: 'k1',
                  }),
                ),
              )
              .mockResolvedValue(texto('He preparado la reserva.'));
            const r = await escribe(m, 'sí', tras1, undefined, {
              sesion: DUENO,
              turnos: 3,
            });

            expect(memoriaFinal(m).propuesta?.reserva).toEqual(
              expect.objectContaining({ sedeId: 6, dia: '2026-12-31', hora }),
            );
            expect(r.mensaje.texto).toContain(
              'Ojo: Irene Prueba Modelo ya tiene cita de Manicura semipermanente el martes 29 a las 10:30 en Demo Centro; esto crea otra.',
            );
            expect(r.mensaje.texto).not.toContain('te preparo la cancelación');

            const hecho = await confirmaLa(
              r,
              memoriaFinal(m),
              historia,
              'sí',
              4,
            );
            expect(hecho.m.acciones.reservar).toHaveBeenCalledTimes(1);
            expect(hecho.r.mensaje.texto).not.toContain('cancelación');
            expect(hecho.m.acciones.cancelar).not.toHaveBeenCalled();
          },
        );

        /* R9B-6: tras el primer paso, «Sí, pero a las 11» rehace la reserva
           en Demo Playa para Irene, de su manicura: sigue siendo el primer
           paso (su «Ojo» lo dice y el «Hecho» ofrece la cancelación). Con
           «otra … también», es otra reserva más. */
        it.each([
          ['Sí, pero a las 11', true],
          ['Mejor a las 11', true],
          ['Resérvale también otra a las 11', false],
          /* Revisión R9C-9: «otra hora» u «otro horario» es otra hora para
             la misma reserva; otra cita es «otra cita», «otra más»,
             «another one»… */
          ['Sí, pero a otra hora: a las 11', true],
          ['Mejor a otra hora, a las 11', true],
          ['Sí, pero con otro horario, a las 11', true],
          ['Resérvale otra cita a las 11', false],
          ['Sí, y otra más a las 11', false],
          ['Hazle otra reserva a las 11', false],
        ] as const)(
          'M1 · R9B-6 · R9C-9 · tras el primer paso, «%s»: la reserva rehecha a las 11 sigue siendo el primer paso: %s',
          async (dicho, sigue) => {
            jest.setSystemTime(EL_25);
            const paso = await elSi(conIrene());
            expect(paso.r.mensaje.texto).toBe(PRIMER_PASO.es);
            const historia = trasElPrimerPaso(paso.r);
            const m = montar({
              datos: demoDeIrene(),
              agenda: agendaDel29(),
              historial: historia,
            });
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_huecos', {
                  ...EN_LA_PLAYA,
                  hora_preferida: '11:00',
                }),
              )
              .mockImplementationOnce(() =>
                Promise.resolve(
                  pide('preparar_reserva', {
                    hueco_ref: refDelHueco(
                      loQueVioElModelo(m),
                      '11:00',
                      'Paula Gomez',
                    ),
                    cliente_ref: 'k1',
                  }),
                ),
              )
              .mockResolvedValue(texto('He preparado la reserva.'));
            const r = await escribe(m, dicho, paso.tras, undefined, {
              sesion: DUENO,
              turnos: 4,
            });

            expect(memoriaFinal(m).propuesta?.reserva).toEqual(
              expect.objectContaining({ sedeId: 6, hora: '11:00' }),
            );
            expect(m.acciones.reservar).not.toHaveBeenCalled();
            const hecho = await confirmaLa(
              r,
              memoriaFinal(m),
              historia,
              dicho,
              5,
            );
            if (sigue) {
              expect(r.mensaje.texto).toContain(
                'en Demo Centro. Cuando confirmes esta, te preparo la cancelación de esa.',
              );
              expect(hecho.r.mensaje.texto).toContain(
                '¿Te preparo ahora la cancelación de su cita del martes 29 a las 10:30 en Demo Centro?',
              );
            } else {
              expect(r.mensaje.texto).toContain('; esto crea otra.');
              expect(hecho.r.mensaje.texto).not.toContain('cancelación');
            }
            expect(hecho.m.acciones.cancelar).not.toHaveBeenCalled();
          },
        );

        /* R9B-9: la 926 se anula desde la agenda entre la tarjeta del
           primer paso y el Confirmar: el «Hecho» ya no la ofrece. */
        it('M1 · R9B-9 · la 926 se anuló entre el primer paso y el Confirmar: el «Hecho» no ofrece su cancelación', async () => {
          jest.setSystemTime(EL_25);
          const paso = await elSi(conIrene());
          expect(paso.r.mensaje.texto).toBe(PRIMER_PASO.es);

          const hecho = await confirmaLa(
            paso.r,
            paso.tras,
            trasElPrimerPaso(paso.r).slice(2),
            'sí',
            4,
            demoDeIrene(true),
          );

          expect(hecho.m.acciones.reservar).toHaveBeenCalledTimes(1);
          expect(hecho.r.mensaje.texto).toBe(
            'Hecho: he reservado la cita de Manicura semipermanente de Irene Prueba Modelo para el martes 29 a las 10:30 con Paula Gomez en Demo Playa.',
          );
        });

        /* R9B-3: tras el «Hecho», Irene tiene dos manicuras el martes 29 a
           las 10:30, una en cada sede. El texto de la cancelación dice de
           cuál de las dos es, prepare el modelo la vieja o la nueva. La
           nueva solo si la pide él: su «sí» a la pregunta del «Hecho» es a
           la de Demo Centro (cambia a propósito con R9C-4). */
        it.each([
          ['la 926, la de Demo Centro', 926, 'Demo Centro', 'sí'],
          [
            'la nueva, la de Demo Playa',
            900,
            'Demo Playa',
            'Cancela la de Demo Playa',
          ],
        ] as const)(
          'M1 · R9B-3 · tras el «Hecho», el modelo prepara la cancelación de %s: el texto dice su sede',
          async (_cual, id, sede, dicho) => {
            jest.setSystemTime(EL_25);
            const paso = await elSi(conIrene());
            const ref = paso.tras.propuesta!.ref;
            const m3 = montar({
              datos: demoDeIrene(),
              agenda: agendaDel29(),
              historial: trasElPrimerPaso(paso.r),
            });
            m3.openai.chat
              .mockResolvedValueOnce(pide('confirmar', { ref }))
              .mockResolvedValue(texto('Hecho.'));
            const r3 = await escribe(m3, 'sí', paso.tras, undefined, {
              sesion: DUENO,
              turnos: 4,
            });
            expect(r3.mensaje.texto).toBe(HECHO.es);
            const tras3 = memoriaFinal(m3);
            const cita = tras3.citas.find((c) => c.id === id);
            expect(cita).toBeDefined();
            const datos = demoDeIrene();
            const la926 = (await datos.appointment.findFirst()) as Record<
              string,
              unknown
            >;
            datos.appointment.findFirst.mockImplementation(
              (q: { where?: { id?: number } }) =>
                Promise.resolve(
                  q?.where?.id === 900
                    ? {
                        ...la926,
                        id: 900,
                        sedeId: 6,
                        profesionalId: 27,
                        profesional: { nombre: 'Paula Gomez' },
                        sede: { nombre: 'Demo Playa' },
                      }
                    : la926,
                ),
            );
            const m4 = montar({
              datos,
              agenda: agendaDel29(),
              historial: [
                {
                  rol: 'assistant',
                  texto: r3.mensaje.texto ?? '',
                  tarjetas: r3.mensaje.tarjetas,
                },
                { rol: 'user', texto: 'sí', tarjetas: null },
                ...trasElPrimerPaso(paso.r),
              ],
            });
            m4.openai.chat
              .mockResolvedValueOnce(
                pide('preparar_cancelacion', { cita_ref: cita!.ref }),
              )
              .mockResolvedValue(texto('¿La cancelo?'));

            const r4 = await escribe(m4, dicho, tras3, undefined, {
              sesion: DUENO,
              turnos: 5,
            });

            expect(memoriaFinal(m4).propuesta).toEqual(
              expect.objectContaining({ tipo: 'CANCELACION', citaId: id }),
            );
            expect(r4.mensaje.texto).toBe(
              `He preparado la cancelación de la cita de Manicura semipermanente de Irene Prueba Modelo del martes 29 a las 10:30 en ${sede}. ¿La cancelo? (o pulsa «Sí, cancelar»)`,
            );
            expect(m4.acciones.cancelar).not.toHaveBeenCalled();
          },
        );

        /* Revisión R9C-4 (alto; repaso de la ronda 9, 25/12 por la noche):
           tras el «Hecho» que le ofrece preparar la cancelación de la 926
           (Demo Centro), su «sí» solo puede preparar esa. Si el modelo
           manda la nueva (la 900, en Demo Playa a la misma hora),
           preparar_cancelacion no la prepara: le dice que lo ofrecido era
           la de Demo Centro, con su cita_ref. La cancelación sigue con su
           tarjeta y su propio «sí». */

        /** El primer paso y su «sí» (el «Hecho» con la oferta), y la historia hasta ahí. */
        async function hastaLaOferta() {
          const paso = await elSi(conIrene());
          const ref = paso.tras.propuesta!.ref;
          const m3 = montar({
            datos: demoDeIrene(),
            agenda: agendaDel29(),
            historial: trasElPrimerPaso(paso.r),
          });
          m3.openai.chat
            .mockResolvedValueOnce(pide('confirmar', { ref }))
            .mockResolvedValue(texto('Hecho.'));
          const r3 = await escribe(m3, 'sí', paso.tras, undefined, {
            sesion: DUENO,
            turnos: 4,
          });
          expect(r3.mensaje.texto).toBe(HECHO.es);
          const historial: Historia = [
            {
              rol: 'assistant',
              texto: r3.mensaje.texto ?? '',
              tarjetas: r3.mensaje.tarjetas,
            },
            { rol: 'user', texto: 'sí', tarjetas: null },
            ...trasElPrimerPaso(paso.r),
          ];
          return { tras: memoriaFinal(m3), historial };
        }

        /** La demo de Irene con la nueva (la 900) en pie en Demo Playa, a la misma hora. */
        async function conLa900() {
          const datos = demoDeIrene();
          const la926 = (await datos.appointment.findFirst()) as Record<
            string,
            unknown
          >;
          datos.appointment.findFirst.mockImplementation(
            (q: { where?: { id?: number } }) =>
              Promise.resolve(
                q?.where?.id === 900
                  ? {
                      ...la926,
                      id: 900,
                      sedeId: 6,
                      profesionalId: 27,
                      profesional: { nombre: 'Paula Gomez' },
                      sede: { nombre: 'Demo Playa' },
                    }
                  : la926,
              ),
          );
          return datos;
        }

        it('M1 · R9C-4 · tras el «Hecho», el «sí» y el modelo prepara la cancelación de la nueva (la 900, en Demo Playa): no se prepara, y el error le da la de Demo Centro con su cita_ref', async () => {
          jest.setSystemTime(EL_25);
          const { tras, historial } = await hastaLaOferta();
          const la926 = tras.citas.find((c) => c.id === 926);
          const la900 = tras.citas.find((c) => c.id === 900);
          expect(la926).toBeDefined();
          expect(la900).toBeDefined();
          const m = montar({
            datos: await conLa900(),
            agenda: agendaDel29(),
            historial,
          });
          m.openai.chat
            .mockResolvedValueOnce(
              pide('preparar_cancelacion', { cita_ref: la900!.ref }),
            )
            .mockResolvedValue(texto('¿La cancelo?'));

          await escribe(m, 'sí', tras, undefined, {
            sesion: DUENO,
            turnos: 5,
          });

          const error = String(loQueVioElModelo(m)[0].error);
          expect(error).toContain(
            `su cita de Manicura semipermanente, el martes 29 a las 10:30 en «Demo Centro» (cita_ref ${la926!.ref})`,
          );
          expect(error).toContain(
            `Prepara la cancelación con cita_ref ${la926!.ref}`,
          );
          expect(resumenes(m)).toContain(
            'preparar_cancelacion: la cita 900 no es la que se ofreció cancelar (la 926)',
          );
          expect(memoriaFinal(m).propuesta).toBeNull();
          expect(m.acciones.cancelar).not.toHaveBeenCalled();
        });

        it('M1 · R9C-4 · tras ese error, el modelo prepara la ofrecida: sale la cancelación de la 926, en Demo Centro, que espera su propio «sí» (un confirmar en ese turno se para)', async () => {
          jest.setSystemTime(EL_25);
          const { tras, historial } = await hastaLaOferta();
          const la926 = tras.citas.find((c) => c.id === 926);
          const la900 = tras.citas.find((c) => c.id === 900);
          const m = montar({
            datos: await conLa900(),
            agenda: agendaDel29(),
            historial,
          });
          m.openai.chat
            .mockResolvedValueOnce(
              pide('preparar_cancelacion', { cita_ref: la900!.ref }),
            )
            .mockResolvedValueOnce(
              pide('preparar_cancelacion', { cita_ref: la926!.ref }),
            )
            .mockImplementationOnce(() =>
              Promise.resolve(
                pide('confirmar', {
                  ref: String(loQueVioElModelo(m)[1].propuesta),
                }),
              ),
            )
            .mockResolvedValue(texto('Hecho, cancelada.'));

          const r = await escribe(m, 'sí', tras, undefined, {
            sesion: DUENO,
            turnos: 5,
          });

          const cancelacion = memoriaFinal(m).propuesta;
          expect(cancelacion).toEqual(
            expect.objectContaining({ tipo: 'CANCELACION', citaId: 926 }),
          );
          expect(resumenes(m)).toContain(
            `confirmar ${cancelacion!.ref}: bloqueado (mismo turno)`,
          );
          expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual([
            'cancelacion',
          ]);
          expect(r.mensaje.texto).toBe(
            'He preparado la cancelación de la cita de Manicura semipermanente de Irene Prueba Modelo del martes 29 a las 10:30 en Demo Centro. ¿La cancelo? (o pulsa «Sí, cancelar»)',
          );
          expect(m.acciones.cancelar).not.toHaveBeenCalled();
        });

        it('M1 · R9C-4 · la oferta solo vale el turno siguiente: un turno después, el «sí» ya no ata la cancelación a la de Demo Centro', async () => {
          jest.setSystemTime(EL_25);
          const { tras, historial } = await hastaLaOferta();
          expect(tras.cancelacionOfrecida).toEqual(
            expect.objectContaining({ citaId: 926, dia: '2026-12-29' }),
          );
          const la900 = tras.citas.find((c) => c.id === 900);
          const m = montar({
            datos: await conLa900(),
            agenda: agendaDel29(),
            historial,
          });
          m.openai.chat
            .mockResolvedValueOnce(
              pide('preparar_cancelacion', { cita_ref: la900!.ref }),
            )
            .mockResolvedValue(texto('¿La cancelo?'));

          await escribe(m, 'sí', tras, undefined, {
            sesion: DUENO,
            turnos: 6,
          });

          expect(memoriaFinal(m).propuesta).toEqual(
            expect.objectContaining({ tipo: 'CANCELACION', citaId: 900 }),
          );
          expect(m.acciones.cancelar).not.toHaveBeenCalled();
        });

        /* Revisión R9C-7 (medio; regresión de 331c20d): tras pedir llevar
           la 926 a Demo Playa con otras palabras, y los dos pasos, el «sí»
           también es el primer paso (como en c0da196). «Resérvale… otra
           manicura… en Demo Playa» (R9B-2) sigue siendo una reserva más,
           con el «Ojo… esto crea otra.» de siempre (sus pruebas, arriba). */
        it.each([
          'Mejor en Demo Playa, a la misma hora',
          'Ponla en Demo Playa a la misma hora',
          '¿Se la puedes cambiar a Demo Playa a la misma hora?',
          'Irene prefiere Demo Playa, ¿se la cambias a la misma hora?',
        ])(
          'M1 · R9C-7 · tras «%s» y los dos pasos, el «sí» es el primer paso: su «Ojo» dice que, cuando la confirme, le prepara la cancelación de la de Demo Centro',
          async (pedido) => {
            jest.setSystemTime(EL_25);
            const m1 = montar({ datos: demoDeIrene(), agenda: agendaDel29() });
            m1.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_huecos', {
                  cita_ref: 'c2',
                  sede_id: 6,
                  fecha: '2026-12-29',
                  hora_preferida: '10:30',
                }),
              )
              .mockResolvedValue(texto(DOS_PASOS));
            await escribe(m1, pedido, conIrene(), undefined, {
              sesion: DUENO,
              turnos: 2,
            });
            expect(resumenes(m1)).toContain(
              'huecos: la cita 926 es de la sede 5 y el mensaje pide la 6',
            );
            const m = montar({
              datos: demoDeIrene(),
              agenda: agendaDel29(),
              historial: [
                { rol: 'assistant', texto: DOS_PASOS, tarjetas: [] },
                { rol: 'user', texto: pedido, tarjetas: null },
              ],
            });
            m.openai.chat
              .mockResolvedValueOnce(pide('buscar_huecos', EN_LA_PLAYA))
              .mockImplementationOnce(() =>
                Promise.resolve(
                  pide('preparar_reserva', {
                    hueco_ref: refDelHueco(
                      loQueVioElModelo(m),
                      '10:30',
                      'Paula Gomez',
                    ),
                    cliente_ref: 'k1',
                  }),
                ),
              )
              .mockResolvedValue(texto('He preparado la reserva.'));

            const r = await escribe(m, 'sí', memoriaFinal(m1), undefined, {
              sesion: DUENO,
              turnos: 3,
            });

            expect(r.mensaje.texto).toBe(PRIMER_PASO.es);
            expect(memoriaFinal(m).propuesta?.llevaLaCita).toBe(926);
            expect(m.acciones.reservar).not.toHaveBeenCalled();
            expect(m.acciones.cancelar).not.toHaveBeenCalled();
          },
        );

        it('M1 · R9C-7 · de control: los dos pasos solo valen para el «sí» del turno siguiente; un turno después, la reserva en Demo Playa lleva el «Ojo» de siempre', async () => {
          jest.setSystemTime(EL_25);
          const pedido = 'Mejor en Demo Playa, a la misma hora';
          const m1 = montar({ datos: demoDeIrene(), agenda: agendaDel29() });
          m1.openai.chat
            .mockResolvedValueOnce(
              pide('buscar_huecos', {
                cita_ref: 'c2',
                sede_id: 6,
                fecha: '2026-12-29',
                hora_preferida: '10:30',
              }),
            )
            .mockResolvedValue(texto(DOS_PASOS));
          await escribe(m1, pedido, conIrene(), undefined, {
            sesion: DUENO,
            turnos: 2,
          });
          const m = montar({
            datos: demoDeIrene(),
            agenda: agendaDel29(),
            historial: [
              { rol: 'assistant', texto: DOS_PASOS, tarjetas: [] },
              { rol: 'user', texto: pedido, tarjetas: null },
            ],
          });
          m.openai.chat
            .mockResolvedValueOnce(pide('buscar_huecos', EN_LA_PLAYA))
            .mockImplementationOnce(() =>
              Promise.resolve(
                pide('preparar_reserva', {
                  hueco_ref: refDelHueco(
                    loQueVioElModelo(m),
                    '10:30',
                    'Paula Gomez',
                  ),
                  cliente_ref: 'k1',
                }),
              ),
            )
            .mockResolvedValue(texto('He preparado la reserva.'));

          const r = await escribe(m, 'sí', memoriaFinal(m1), undefined, {
            sesion: DUENO,
            turnos: 4,
          });

          expect(r.mensaje.texto).toContain('; esto crea otra.');
          expect(r.mensaje.texto).not.toContain('te preparo la cancelación');
          expect(memoriaFinal(m).propuesta?.llevaLaCita).toBeUndefined();
        });

        /* Revisión H5 (bajo; vivo 3954-3956): con la otra cita suya a la
           misma hora en otra sede, el «Hecho» de la cancelación dice de qué
           sede era, como su propuesta (conSuSede). En inglés, con Irene. */
        it('M1 · H5 · en inglés: los dos pasos, Confirm, el «yes» a la cancelación y «Yes, cancel»: el «Done» dice la sede de la que se cancela', async () => {
          jest.setSystemTime(EL_25);
          const paso = await elSi(conIrene(), { sesion: enIngles });
          const ref = paso.tras.propuesta!.ref;
          const m3 = montar({
            datos: demoDeIrene(),
            agenda: agendaDel29(),
            historial: trasElPrimerPaso(paso.r, true),
          });
          m3.openai.chat.mockResolvedValue(texto('Done.'));
          const r3 = await escribe(
            m3,
            'Confirm',
            paso.tras,
            { tipo: 'confirmar', ref },
            { sesion: enIngles, turnos: 4 },
          );
          expect(r3.mensaje.texto).toBe(HECHO.en);
          const tras3 = memoriaFinal(m3);
          const la926 = tras3.citas.find((c) => c.id === 926);
          const historia4: Historia = [
            {
              rol: 'assistant',
              texto: r3.mensaje.texto ?? '',
              tarjetas: r3.mensaje.tarjetas,
            },
            { rol: 'user', texto: 'Confirm', tarjetas: null },
            ...trasElPrimerPaso(paso.r, true),
          ];
          const m4 = montar({
            datos: await conLa900(),
            agenda: agendaDel29(),
            historial: historia4,
          });
          m4.openai.chat
            .mockResolvedValueOnce(
              pide('preparar_cancelacion', { cita_ref: la926!.ref }),
            )
            .mockResolvedValue(texto('Shall I cancel it?'));
          const r4 = await escribe(m4, 'yes', tras3, undefined, {
            sesion: enIngles,
            turnos: 5,
          });
          const tras4 = memoriaFinal(m4);
          expect(tras4.propuesta).toEqual(
            expect.objectContaining({
              tipo: 'CANCELACION',
              citaId: 926,
              conSuSede: true,
            }),
          );
          const m5 = montar({
            datos: await conLa900(),
            agenda: agendaDel29(),
            historial: [
              {
                rol: 'assistant',
                texto: r4.mensaje.texto ?? '',
                tarjetas: r4.mensaje.tarjetas,
              },
              { rol: 'user', texto: 'yes', tarjetas: null },
              ...historia4,
            ],
          });
          m5.openai.chat.mockResolvedValue(texto('Done.'));

          const r5 = await escribe(
            m5,
            'Yes, cancel',
            tras4,
            { tipo: 'confirmar', ref: tras4.propuesta!.ref },
            { sesion: enIngles, turnos: 6 },
          );

          expect(m5.acciones.cancelar).toHaveBeenCalledTimes(1);
          expect(r5.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cancelada']);
          expect(r5.mensaje.texto).toBe(
            "Done: I've cancelled Irene Prueba Modelo's Gel manicure appointment on Tuesday 29 at 10:30 at Demo Centro.",
          );
        });
      });

      /* La prueba en vivo del 25/12 por la noche (MV, 3928-3956): a Ana
         Molina se le reserva un corte el jueves 14 de enero a las 12 en
         Demo Centro (la 976) y luego se lleva a Demo Playa a la misma hora
         (la 978) en los dos pasos. Turno a turno, con la demo de la empresa
         3, la historia de verdad de Ana y el ejecutor, la puerta y el
         filtro de verdad. */
      describe('MV · vivo 25/12 por la noche · la cita del jueves 14 de enero de Ana Molina', () => {
        /** Cuando se escribió la 3928: el jueves 14 queda fuera de los próximos 14 días. */
        const LA_NOCHE = new Date('2026-12-25T20:30:45.000Z');
        const EL_14 = '2027-01-14';
        const RESERVALE =
          'Resérvale a Ana Molina un corte el jueves 14 de enero a las 12 en Demo Centro';
        /** La 3942. */
        const ES_LA_DEL_14 =
          'Es la del jueves 14 de enero a las 12 en Demo Centro, la que acabamos de reservar: pásala a la playa, a la misma hora';
        /** La 3943: los dos pasos. */
        const DOS_PASOS_DE_ANA =
          'Una cita no se puede pasar de Demo Centro a Demo Playa. Si quieres que Ana Molina vaya a Demo Playa, son dos pasos: primero le busco un hueco y preparo una reserva nueva; cuando la confirmes, preparo la cancelación de esta cita. ¿Le busco hueco en Demo Playa?';
        /** La 3947, solo con el primer paso. */
        const PRIMER_PASO_DE_ANA =
          'He preparado la reserva de Corte de pelo para Ana Molina, el jueves 14 de enero a las 12:00 con Paula Gomez en Demo Playa. Ojo: Ana Molina ya tiene cita de Corte de pelo el jueves 14 de enero a las 12:00 en Demo Centro. Cuando confirmes esta, te preparo la cancelación de esa. ¿La confirmo? (o pulsa Confirmar)';
        /** La 3949. */
        const HECHO_DE_ANA =
          'Hecho: he reservado la cita de Corte de pelo de Ana Molina para el jueves 14 de enero a las 12:00 con Paula Gomez en Demo Playa. ¿Te preparo ahora la cancelación de su cita del jueves 14 de enero a las 12:00 en Demo Centro?';
        /** La 3951. */
        const CANCELACION_DE_ANA =
          'He preparado la cancelación de la cita de Corte de pelo de Ana Molina del jueves 14 de enero a las 12:00 en Demo Centro. ¿La cancelo? (o pulsa «Sí, cancelar»)';
        /** El jueves 14 a las 12:00: Lucia en Demo Centro y Paula en Demo Playa. */
        const agendaDel14 = () =>
          agendaDeServicios(EL_14, [
            [720, 25],
            [720, 27],
          ]);

        /** Una cita de Ana que se hace en la prueba (la 976 o la 978) y su estado. */
        type CitaDeAna = {
          id: number;
          sedeId: number;
          profesionalId: number;
          estado: AppointmentStatus;
        };

        /**
         * La demo con Ana Molina: su historia de verdad (lo de siempre) y
         * las citas que se le hacen en la prueba (`suyas`: cambian al
         * reservar y al cancelar), las que leen su agenda, el «Ojo» de una
         * reserva y la cita al moverla o cancelarla.
         */
        function demoDeAna(suyas: CitaDeAna[]) {
          const datos = conHistoria(demo(), { [ANA_MOLINA.id]: CITAS_DE_ANA });
          const fila = (c: CitaDeAna) => ({
            id: c.id,
            userId: ANA_MOLINA.id,
            sedeId: c.sedeId,
            serviceId: 191,
            profesionalId: c.profesionalId,
            duracion: 30,
            estado: c.estado,
            horaInicio: new Date('2027-01-14T11:00:00.000Z'),
            profesional: { nombre: EQUIPO[c.profesionalId].nombre },
            service: {
              translations: [
                { language: 'es', name: 'Corte de pelo' },
                { language: 'en', name: 'Haircut' },
              ],
            },
            sede: { nombre: c.sedeId === 5 ? 'Demo Centro' : 'Demo Playa' },
            user: {
              email: 'cliente36@bookmydemo.es',
              UserData: { name: ANA_MOLINA.nombre, phone: '+34 600 000 36' },
            },
          });
          const antes = datos.appointment.findMany.getMockImplementation() as
            | ((q: unknown) => Promise<unknown[]>)
            | undefined;
          datos.appointment.findMany.mockImplementation(
            (q: { where?: Record<string, unknown> }) => {
              const w = q?.where ?? {};
              if (w.userId !== ANA_MOLINA.id) {
                return antes?.(q) ?? Promise.resolve([]);
              }
              const h = (w.horaInicio ?? {}) as { gte?: Date; lt?: Date };
              const e = (w.estado ?? {}) as {
                not?: string;
                in?: string[];
                notIn?: string[];
              };
              const sedes = sedesDelWhere(w);
              return Promise.resolve(
                suyas
                  .map(fila)
                  .filter(
                    (f) =>
                      (!h.gte || f.horaInicio >= h.gte) &&
                      (!h.lt || f.horaInicio < h.lt) &&
                      (e.not == null || f.estado !== e.not) &&
                      (!e.in || e.in.includes(f.estado)) &&
                      (!e.notIn || !e.notIn.includes(f.estado)) &&
                      (!sedes || sedes.includes(f.sedeId)) &&
                      (w.profesionalId == null ||
                        w.profesionalId === f.profesionalId),
                  ),
              );
            },
          );
          datos.appointment.findFirst.mockImplementation(
            (q: { where?: { id?: number } }) => {
              const c = suyas.find((x) => x.id === q?.where?.id);
              return Promise.resolve(c ? fila(c) : null);
            },
          );
          return datos;
        }

        /**
         * La conversación desde la 3928, turno a turno: la memoria, la
         * historia y las citas de Ana pasan de un turno al siguiente.
         * Reservar hace la 976 en Demo Centro o la 978 en Demo Playa, y
         * cancelar la anula.
         */
        function laConversacion() {
          const suyas: CitaDeAna[] = [];
          let ctx: MemoriaNegocio = memoriaNegocioVacia();
          let historia: Historia = [];
          let turnos = 0;
          const turno = async (
            mensaje: string,
            guion: (m: Montaje) => void,
            accion?: AccionNegocioDto,
          ) => {
            const m = montar({
              datos: demoDeAna(suyas),
              agenda: agendaDel14(),
              historial: historia,
            });
            m.acciones.reservar.mockImplementation(
              ({ propuesta }: { propuesta: PropuestaNegocio }) => {
                const enCentro = propuesta.reserva?.sedeId === 5;
                const id = enCentro ? 976 : 978;
                suyas.push({
                  id,
                  sedeId: enCentro ? 5 : 6,
                  profesionalId: enCentro ? 25 : 27,
                  estado: AppointmentStatus.PENDING,
                });
                return Promise.resolve({ ok: true, citaId: id });
              },
            );
            m.acciones.cancelar.mockImplementation(
              ({ propuesta }: { propuesta: PropuestaNegocio }) => {
                const c = suyas.find((x) => x.id === propuesta.citaId);
                if (c) c.estado = AppointmentStatus.CANCELLED;
                return Promise.resolve({ ok: true });
              },
            );
            guion(m);
            const r = await escribe(m, mensaje, ctx, accion, {
              sesion: DUENO,
              turnos,
            });
            ctx = memoriaFinal(m);
            historia = [
              {
                rol: 'assistant',
                texto: r.mensaje.texto ?? '',
                tarjetas: r.mensaje.tarjetas,
              },
              { rol: 'user', texto: mensaje, tarjetas: null },
              ...historia,
            ];
            turnos += 1;
            return { m, r, tras: ctx };
          };
          return {
            suyas,
            turno,
            /** La memoria tras el último turno. */
            memoria: () => ctx,
            /** La cita_ref de Ana en el chat. */
            deAna: () => ctx.clientes.find((k) => k.id === ANA_MOLINA.id)!.ref,
            /** La cita_ref que tiene esa cita en el chat (si la tiene). */
            refDe: (id: number) => ctx.citas.find((c) => c.id === id)?.ref,
          };
        }
        type Conversacion = ReturnType<typeof laConversacion>;

        /** 3928 → 3932: la reserva de la 976 (jueves 14 a las 12 con Lucia en Demo Centro) y su Confirmar. */
        async function laReservaDeLa976(c: Conversacion) {
          const pedida = await c.turno(RESERVALE, (m) => {
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: 'Ana Molina' }),
              )
              .mockResolvedValueOnce(
                pide('buscar_servicio', { texto: 'corte' }),
              )
              .mockResolvedValueOnce(
                pide('buscar_huecos', {
                  sede_id: 5,
                  servicio_id: 191,
                  fecha: EL_14,
                  hora_preferida: '12:00',
                }),
              )
              .mockImplementationOnce(() =>
                Promise.resolve(
                  pide('preparar_reserva', {
                    hueco_ref: refDelHueco(
                      loQueVioElModelo(m),
                      '12:00',
                      'Lucia Fernandez',
                    ),
                    cliente_ref: refDelCliente(
                      loQueVioElModelo(m),
                      ANA_MOLINA.nombre,
                    ),
                  }),
                ),
              )
              .mockResolvedValue(texto('He preparado la reserva.'));
          });
          expect(pedida.r.mensaje.texto).toBe(
            'He preparado la reserva de Corte de pelo para Ana Molina, el jueves 14 de enero a las 12:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
          );
          const ref = pedida.tras.propuesta!.ref;
          const hecha = await c.turno(
            'Confirmo',
            (m) => m.openai.chat.mockResolvedValue(texto('Hecho.')),
            { tipo: 'confirmar', ref },
          );
          expect(hecha.r.mensaje.texto).toBe(
            'Hecho: he reservado la cita de Corte de pelo de Ana Molina para el jueves 14 de enero a las 12:00 con Lucia Fernandez en Demo Centro.',
          );
          expect(c.refDe(976)).toBeDefined();
          return hecha;
        }

        /** 3942 → 3943: el modelo mira el jueves 14, intenta llevarla a Demo Playa y da los dos pasos. */
        async function losDosPasosDeAna(c: Conversacion) {
          const r = await c.turno(ES_LA_DEL_14, (m) => {
            m.openai.chat
              .mockResolvedValueOnce(
                pide('agenda', { cliente_ref: c.deAna(), fecha: EL_14 }),
              )
              .mockResolvedValueOnce(
                pide('buscar_huecos', {
                  cita_ref: c.refDe(976),
                  sede_id: 6,
                  fecha: EL_14,
                  hora_preferida: '12:00',
                }),
              )
              .mockResolvedValue(texto(DOS_PASOS_DE_ANA));
          });
          expect(resumenes(r.m)).toContain(
            'huecos: la cita 976 es de la sede 5 y el mensaje pide la 6',
          );
          expect(r.r.mensaje.texto).toBe(DOS_PASOS_DE_ANA);
          expect(r.tras.propuesta).toBeNull();
          return r;
        }

        /** 3946 → 3947: el «sí»: busca en Demo Playa con reserva_nueva y prepara la de las 12:00 con Paula. */
        async function elPrimerPasoDeAna(c: Conversacion) {
          const r = await c.turno('sí', (m) => {
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_huecos', {
                  sede_id: 6,
                  servicio_id: 191,
                  fecha: EL_14,
                  hora_preferida: '12:00',
                  reserva_nueva: true,
                }),
              )
              .mockImplementationOnce(() =>
                Promise.resolve(
                  pide('preparar_reserva', {
                    hueco_ref: refDelHueco(
                      loQueVioElModelo(m),
                      '12:00',
                      'Paula Gomez',
                    ),
                    cliente_ref: c.deAna(),
                  }),
                ),
              )
              .mockResolvedValue(texto('He preparado la reserva.'));
          });
          expect(r.r.mensaje.texto).toBe(PRIMER_PASO_DE_ANA);
          return r;
        }

        /** 3948 → 3949: su Confirmar: la 978 y la pregunta por la cancelación de la 976. */
        async function confirmaElPrimerPaso(c: Conversacion) {
          const ref = c.memoria().propuesta!.ref;
          const r = await c.turno(
            'Confirmo',
            (m) => m.openai.chat.mockResolvedValue(texto('Hecho.')),
            { tipo: 'confirmar', ref },
          );
          expect(r.m.acciones.reservar).toHaveBeenCalledTimes(1);
          expect(r.r.mensaje.texto).toBe(HECHO_DE_ANA);
          return r;
        }

        /** 3950 → 3951: el «sí» a esa pregunta, con lo que llamó el modelo (la agenda del 14 y la cancelación de la 976). */
        async function siALaCancelacion(c: Conversacion, citaId = 976) {
          return c.turno('sí', (m) => {
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: 'Ana Molina' }),
              )
              .mockResolvedValueOnce(
                pide('agenda', {
                  cliente_ref: c.deAna(),
                  fecha: EL_14,
                  sede_id: 5,
                }),
              )
              .mockImplementationOnce(() =>
                Promise.resolve(
                  pide('preparar_cancelacion', { cita_ref: c.refDe(citaId) }),
                ),
              )
              .mockResolvedValue(texto('¿La cancelo?'));
          });
        }

        /** 3928 → 3949: hasta el «Hecho» del primer paso, con la pregunta por la cancelación. */
        async function hastaElHechoDeAna() {
          jest.setSystemTime(LA_NOCHE);
          const c = laConversacion();
          await laReservaDeLa976(c);
          await losDosPasosDeAna(c);
          await elPrimerPasoDeAna(c);
          await confirmaElPrimerPaso(c);
          return c;
        }

        it('MV · R9C-4 · de control: 3950 → 3951 · tras el «Hecho» de la 978, el «sí» y el modelo prepara la cancelación de la 976 (la ofrecida): sale con su tarjeta, en Demo Centro, y espera su «sí»', async () => {
          const c = await hastaElHechoDeAna();
          expect(c.memoria().cancelacionOfrecida).toEqual(
            expect.objectContaining({ citaId: 976, dia: EL_14, hora: '12:00' }),
          );

          const { m, r, tras } = await siALaCancelacion(c);

          expect(resumenes(m)).toContain(
            'agenda 2027-01-14..2027-01-14 (sedes 5, 6, cliente 36, sin el filtro de sede que el mensaje no pide): 2 citas',
          );
          expect(tras.propuesta).toEqual(
            expect.objectContaining({ tipo: 'CANCELACION', citaId: 976 }),
          );
          expect(r.mensaje.texto).toBe(CANCELACION_DE_ANA);
          expect(r.mensaje.tarjetas.map((t) => t.tipo)).toContain(
            'cancelacion',
          );
          expect(m.acciones.cancelar).not.toHaveBeenCalled();
        });

        it('MV · R9C-4 · tras el «Hecho» de la 978, el «sí» y el modelo prepara la cancelación de la nueva (la 978, en Demo Playa): no se prepara y el error le da la 976 con su cita_ref', async () => {
          const c = await hastaElHechoDeAna();

          const { m, tras } = await siALaCancelacion(c, 978);

          expect(resumenes(m)).toContain(
            'preparar_cancelacion: la cita 978 no es la que se ofreció cancelar (la 976)',
          );
          expect(String(loQueVioElModelo(m)[2].error)).toContain(
            `su cita de Corte de pelo, el jueves 14 de enero a las 12:00 en «Demo Centro» (cita_ref ${c.refDe(976)})`,
          );
          expect(tras.propuesta).toBeNull();
          expect(m.acciones.cancelar).not.toHaveBeenCalled();
        });

        /* Revisión H2 (alto; vivo 3934-3935): la 976 se reservó un minuto
           antes en el mismo chat. «Pasa a la playa su cita del jueves 14 de
           enero, a la misma hora» y el modelo miró su agenda sin fecha (del
           25/12 al 07/01): «No encuentro una cita de Ana Molina en los
           próximos 14 días para mover». El día que dice el mensaje se mira
           siempre, y la cita hecha en esta conversación sigue con su
           cita_ref aunque una agenda no la enseñe. */
        const PASA_A_LA_PLAYA =
          'Pasa a la playa su cita del jueves 14 de enero, a la misma hora';
        const NO_ENCUENTRO =
          'No encuentro una cita de Ana Molina en los próximos 14 días para mover. ¿Quieres que mire otras fechas?';

        /** El modelo de la 3935: si la agenda le da una cita, la intenta llevar a Demo Playa; si no, dice que no la encuentra. */
        const llevaLaQueVe = (m: Montaje) => () => {
          const vistas = (loQueVioElModelo(m)[0].citas ?? []) as Array<{
            ref: string;
          }>;
          return Promise.resolve(
            vistas.length
              ? pide('buscar_huecos', {
                  cita_ref: vistas[0].ref,
                  sede_id: 6,
                  fecha: EL_14,
                  hora_preferida: '12:00',
                })
              : texto(NO_ENCUENTRO),
          );
        };

        it('MV · H2 · vivo 3934 → 3935 · «Pasa a la playa su cita del jueves 14 de enero, a la misma hora» y el modelo mira su agenda sin fecha (como entonces): se mira el jueves 14, sale la 976 con su cita_ref y, al llevarla a Demo Playa, los dos pasos', async () => {
          jest.setSystemTime(LA_NOCHE);
          const c = laConversacion();
          await laReservaDeLa976(c);
          const suRef = c.refDe(976);

          const { m, r, tras } = await c.turno(PASA_A_LA_PLAYA, (m) => {
            m.openai.chat
              .mockResolvedValueOnce(pide('agenda', { cliente_ref: c.deAna() }))
              .mockImplementationOnce(llevaLaQueVe(m))
              .mockResolvedValue(texto(DOS_PASOS_DE_ANA));
          });

          expect(resumenes(m)).toContain(
            'agenda 2027-01-14..2027-01-14 (sedes 5, 6, cliente 36): 1 citas',
          );
          const agenda = loQueVioElModelo(m)[0];
          expect(agenda.citas).toEqual([
            expect.objectContaining({
              ref: suRef,
              dia: EL_14,
              hora: '12:00',
              sede: 'Demo Centro',
            }),
          ]);
          expect(String(agenda.nota)).toContain(
            'Sin fecha: el mensaje dice el día de su cita, el jueves 14 (2027-01-14), y se miró ese día.',
          );
          expect(resumenes(m)).toContain(
            'huecos: la cita 976 es de la sede 5 y el mensaje pide la 6',
          );
          expect(r.mensaje.texto).toBe(DOS_PASOS_DE_ANA);
          expect(tras.citas.find((x) => x.id === 976)?.ref).toBe(suRef);
          expect(m.acciones.reservar).not.toHaveBeenCalled();
        });

        it('MV · H2 · y con eso sigue igual que en vivo: el «sí» prepara la reserva en Demo Playa (el primer paso), su Confirmar hace la 978 y ofrece la cancelación de la 976', async () => {
          jest.setSystemTime(LA_NOCHE);
          const c = laConversacion();
          await laReservaDeLa976(c);
          await c.turno(PASA_A_LA_PLAYA, (m) => {
            m.openai.chat
              .mockResolvedValueOnce(pide('agenda', { cliente_ref: c.deAna() }))
              .mockImplementationOnce(llevaLaQueVe(m))
              .mockResolvedValue(texto(DOS_PASOS_DE_ANA));
          });

          await elPrimerPasoDeAna(c);
          const { m } = await confirmaElPrimerPaso(c);

          expect(m.acciones.cancelar).not.toHaveBeenCalled();
          expect(c.memoria().cancelacionOfrecida?.citaId).toBe(976);
        });

        it('MV · H2 · «La que acabamos de reservar: pásala a la playa, a la misma hora» y el modelo mira su agenda sin fecha: los próximos 14 días no la tienen, pero la 976 sigue con su cita_ref, la agenda se la dice (no que no tiene citas) y con ella salen los dos pasos', async () => {
          jest.setSystemTime(LA_NOCHE);
          const c = laConversacion();
          await laReservaDeLa976(c);
          const suRef = c.refDe(976);

          const { m, r, tras } = await c.turno(
            'La que acabamos de reservar: pásala a la playa, a la misma hora',
            (m) => {
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('agenda', { cliente_ref: c.deAna() }),
                )
                .mockResolvedValueOnce(
                  pide('buscar_huecos', {
                    cita_ref: suRef,
                    sede_id: 6,
                    fecha: EL_14,
                    hora_preferida: '12:00',
                  }),
                )
                .mockResolvedValue(texto(DOS_PASOS_DE_ANA));
            },
          );

          expect(resumenes(m)).toContain(
            'agenda 2026-12-25..2027-01-07 (sedes 5, 6, cliente 36): ninguna',
          );
          const nota = String(loQueVioElModelo(m)[0].nota);
          expect(nota).toContain(
            `En esta conversación se reservó o se movió su cita ${suRef} = Corte de pelo de Ana Molina en Demo Centro, 2027-01-14 a las 12:00 con Lucia Fernandez (Pendiente), que no sale en lo mirado`,
          );
          expect(nota).toContain('No digas que no tiene citas.');
          expect(resumenes(m)).toContain(
            'huecos: la cita 976 es de la sede 5 y el mensaje pide la 6',
          );
          expect(r.mensaje.texto).toBe(DOS_PASOS_DE_ANA);
          expect(tras.citas.find((x) => x.id === 976)?.ref).toBe(suRef);
        });

        it('MV · H2 · la cita hecha aquí sale en la nota de la memoria del turno siguiente con su cita_ref, aunque la agenda de antes no la enseñara: «la que acabamos de reservar» se resuelve sin buscarla', async () => {
          jest.setSystemTime(LA_NOCHE);
          const c = laConversacion();
          await laReservaDeLa976(c);
          const suRef = c.refDe(976);
          await c.turno('¿Qué citas tiene Ana Molina?', (m) => {
            m.openai.chat
              .mockResolvedValueOnce(pide('agenda', { cliente_ref: c.deAna() }))
              .mockResolvedValue(
                texto('Ana Molina tiene su corte del jueves 14 de enero.'),
              );
          });
          expect(c.refDe(976)).toBe(suRef);

          const { m } = await c.turno(
            'La que acabamos de reservar: pásala a la playa, a la misma hora',
            (m) => {
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('buscar_huecos', {
                    cita_ref: suRef,
                    sede_id: 6,
                    fecha: EL_14,
                    hora_preferida: '12:00',
                  }),
                )
                .mockResolvedValue(texto(DOS_PASOS_DE_ANA));
            },
          );

          /* la nota de la memoria: el segundo mensaje de sistema */
          const nota = String(m.openai.chat.mock.calls[0][0][1].content);
          expect(nota).toContain(
            `${suRef} = «Corte de pelo de Ana Molina en Demo Centro, 2027-01-14 a las 12:00 con Lucia Fernandez (Pendiente)» (la reservaste o la moviste en esta conversación)`,
          );
          expect(resumenes(m)).toContain(
            'huecos: la cita 976 es de la sede 5 y el mensaje pide la 6',
          );
        });

        it('MV · H2 · de control: cancelada en el chat, la 976 ya no es una cita de esta conversación que siga en pie: la agenda de los próximos 14 días no la nombra', async () => {
          const c = await hastaElHechoDeAna();
          const { tras } = await siALaCancelacion(c);
          await c.turno(
            'Sí, cancélala',
            (m) => m.openai.chat.mockResolvedValue(texto('Hecho.')),
            { tipo: 'confirmar', ref: tras.propuesta!.ref },
          );
          expect(c.suyas.find((x) => x.id === 976)?.estado).toBe(
            AppointmentStatus.CANCELLED,
          );

          const { m } = await c.turno('¿Qué citas tiene Ana Molina?', (m) => {
            m.openai.chat
              .mockResolvedValueOnce(pide('agenda', { cliente_ref: c.deAna() }))
              .mockResolvedValue(texto('Ana Molina tiene una cita.'));
          });

          const nota = String(loQueVioElModelo(m)[0].nota);
          expect(nota).toContain(`su cita ${c.refDe(978)} = Corte de pelo`);
          expect(nota).not.toContain(`${c.refDe(976) ?? 'c?'} = `);
        });

        /* Revisión H3 (medio; vivo 3946-3947): al «sí» de los dos pasos
           salió la reserva de Demo Playa y, con ella, la tarjeta de sus
           citas y huecos de Demo Centro «para mover la cita de Ana Molina:
           elige uno… al elegirlo, esta reserva se descarta». En el turno
           del primer paso no se ofrece moverla dentro de su sede: la
           respuesta es solo su reserva nueva. */
        it('MV · H3 · vivo 3946 → 3947 · al «sí» de los dos pasos el modelo mira su agenda, busca huecos para mover la 976 en Demo Centro y prepara la de Demo Playa (como entonces): esa búsqueda no se hace y la respuesta es solo el primer paso', async () => {
          jest.setSystemTime(LA_NOCHE);
          const c = laConversacion();
          await laReservaDeLa976(c);
          await losDosPasosDeAna(c);
          const suRef = c.refDe(976);

          const { m, r, tras } = await c.turno('sí', (m) => {
            m.openai.chat
              .mockResolvedValueOnce(pide('agenda', { cliente_ref: c.deAna() }))
              .mockResolvedValueOnce(
                pide('agenda', { cliente_ref: c.deAna(), fecha: EL_14 }),
              )
              .mockResolvedValueOnce(
                pide('buscar_servicio', { texto: 'corte' }),
              )
              .mockResolvedValueOnce(
                pide('buscar_huecos', {
                  cita_ref: suRef,
                  fecha: EL_14,
                  hora_preferida: '12:00',
                }),
              )
              .mockResolvedValueOnce(
                pide('buscar_huecos', {
                  sede_id: 6,
                  servicio_id: 191,
                  fecha: EL_14,
                  hora_preferida: '12:00',
                  reserva_nueva: true,
                }),
              )
              .mockImplementationOnce(() =>
                Promise.resolve(
                  pide('preparar_reserva', {
                    hueco_ref: refDelHueco(
                      loQueVioElModelo(m),
                      '12:00',
                      'Paula Gomez',
                    ),
                    cliente_ref: c.deAna(),
                  }),
                ),
              )
              .mockResolvedValue(
                texto(
                  'He preparado la reserva en Demo Playa. También te dejo huecos para mover la cita de Ana Molina en Demo Centro.',
                ),
              );
          });

          expect(resumenes(m)).toContain(
            'huecos: la cita 976 se lleva a la sede 6 (primer paso), no se busca para moverla',
          );
          expect(String(loQueVioElModelo(m)[3].error)).toContain(
            'busca en «Demo Playa» con sede_id 6 y reserva_nueva: true',
          );
          expect(tras.huecos.some((h) => h.citaId === 976)).toBe(false);
          expect(tras.propuesta).toEqual(
            expect.objectContaining({ tipo: 'RESERVA', llevaLaCita: 976 }),
          );
          expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['resumen']);
          expect(r.mensaje.texto).toBe(PRIMER_PASO_DE_ANA);
          expect(m.acciones.reservar).not.toHaveBeenCalled();
          expect(m.acciones.cancelar).not.toHaveBeenCalled();
        });

        it('MV · H3 · de control: tras pedir moverla dentro de su sede («Muévela a las 12:30, en Demo Centro»), los huecos para moverla sí se buscan', async () => {
          jest.setSystemTime(LA_NOCHE);
          const c = laConversacion();
          await laReservaDeLa976(c);
          const suRef = c.refDe(976);

          const { m, tras } = await c.turno(
            'Muévela a las 12:30, en Demo Centro',
            (m) => {
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('buscar_huecos', {
                    cita_ref: suRef,
                    fecha: EL_14,
                    hora_preferida: '12:30',
                  }),
                )
                .mockResolvedValue(texto('¿Te va bien alguna de estas?'));
            },
          );

          expect(
            resumenes(m).some((x) => x.endsWith('· para mover la cita 976')),
          ).toBe(true);
          expect(tras.propuesta).toBeNull();
        });

        /* Revisión H5 (bajo; vivo 3954-3956): «Hecho: he cancelado la cita
           de Corte de pelo de Ana Molina del jueves 14 de enero a las
           12:00.», sin decir de qué sede, con la otra (la 978) a la misma
           hora en Demo Playa. Lo dice, como su propuesta. */
        it('MV · H5 · vivo 3954 → 3956 · «Sí, cancélala» con su botón: la 976 se cancela y el «Hecho» dice que era la de Demo Centro', async () => {
          const c = await hastaElHechoDeAna();
          const { r: r1, tras } = await siALaCancelacion(c);
          expect(r1.mensaje.texto).toBe(CANCELACION_DE_ANA);

          const { m, r } = await c.turno(
            'Sí, cancélala',
            (m) => m.openai.chat.mockResolvedValue(texto('Hecho.')),
            { tipo: 'confirmar', ref: tras.propuesta!.ref },
          );

          expect(m.acciones.cancelar).toHaveBeenCalledTimes(1);
          expect(c.suyas.find((x) => x.id === 976)?.estado).toBe(
            AppointmentStatus.CANCELLED,
          );
          expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cancelada']);
          expect(r.mensaje.texto).toBe(
            'Hecho: he cancelado la cita de Corte de pelo de Ana Molina del jueves 14 de enero a las 12:00 en Demo Centro.',
          );
        });
      });

      /* Revisión S1 (medio; vivo 25/12 por la noche, el admin de Demo
         Centro, 3867-3875): «¿quién está libre…?», «Para David Ortiz» (el
         modelo prepara él el corte de las 10:00 con Lucia, la p10) y luego
         «El de las 10 con Lucia», sin ningún «sí». El modelo llamó a
         confirmar; la puerta lo paró (bien), pero su «¿La confirmas?» salió
         sin la tarjeta y un «sí» a eso no habría valido. Lo que escribió
         solo repite lo de la propuesta: vuelve su tarjeta con la pregunta
         fija y su «sí» siguiente vale. Nada se hace sin ese «sí». */
      describe('S1 · vivo 25/12 por la noche · «El de las 10 con Lucia» con el corte de David pendiente', () => {
        /** Cuando se escribió la 3874 (antes de la 3927, de las 20:30:37). */
        const LA_3874 = new Date('2026-12-25T20:24:00.000Z');
        /** La 3871. */
        const EL_CORTE_DE_LUCIA =
          'He preparado la reserva de Corte de pelo para David Ortiz, el martes 12 de enero a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)';
        /** La 3875: lo que contestó el modelo tras la puerta, sin tarjeta. */
        const SIGUE_PENDIENTE =
          'La propuesta sigue pendiente para David Ortiz el martes 12 de enero a las 10:00 con Lucia Fernandez. ¿La confirmas?';
        const OTRA_VEZ =
          'Aún no la he confirmado. Aquí tienes otra vez la reserva de Corte de pelo para David Ortiz, el martes 12 de enero a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)';
        /** La búsqueda de la 3871: el corte de las 10:00, con cualquiera. */
        const CORTE_A_LAS_10 = {
          sede_id: 5,
          servicio_id: 191,
          fecha: '2027-01-12',
          hora_preferida: '10:00',
        };

        /**
         * 3867 → 3871: «¿quién está libre…?» y «Para David Ortiz»: el
         * modelo busca a David y el corte de las 10:00, y prepara él el
         * hueco de Lucia (en vivo, la p10).
         */
        async function conElCorteDeLucia() {
          jest.setSystemTime(LA_3874);
          const antes = await quienEstaLibre(ADMIN_CENTRO);
          const h1: Historia = [
            {
              rol: 'assistant',
              texto: antes.r.mensaje.texto ?? '',
              tarjetas: antes.r.mensaje.tarjetas,
            },
            { rol: 'user', texto: QUIEN_ESTA_LIBRE, tarjetas: null },
          ];
          const m = montar({
            datos: demo(),
            agenda: agendaDel12(),
            historial: h1,
          });
          m.openai.chat
            .mockResolvedValueOnce(
              pide('buscar_cliente', { texto: DAVID.nombre }),
            )
            .mockResolvedValueOnce(pide('buscar_huecos', CORTE_A_LAS_10))
            .mockImplementation(() => {
              const vistos = loQueVioElModelo(m);
              const ultimo = vistos[vistos.length - 1] ?? {};
              if (ultimo.propuesta) {
                return Promise.resolve(texto('He preparado la reserva.'));
              }
              const hueco = refDelHueco(vistos, '10:00', 'Lucia Fernandez');
              const cliente_ref = refDelCliente(vistos, DAVID.nombre);
              return Promise.resolve(
                hueco && cliente_ref
                  ? pide('preparar_reserva', { hueco_ref: hueco, cliente_ref })
                  : texto('No he podido prepararla.'),
              );
            });
          const r = await escribe(
            m,
            'Para David Ortiz',
            antes.tras as unknown as Prisma.JsonValue,
            undefined,
            { sesion: ADMIN_CENTRO, turnos: 1 },
          );
          expect(r.mensaje.texto).toBe(EL_CORTE_DE_LUCIA);
          const tras = memoriaFinal(m);
          expect(tras.propuesta?.reserva?.tramo).toEqual(
            expect.objectContaining({ servicioId: 191, profesionalId: 25 }),
          );
          return {
            tras,
            historial: [
              {
                rol: 'assistant',
                texto: r.mensaje.texto ?? '',
                tarjetas: r.mensaje.tarjetas,
              },
              { rol: 'user', texto: 'Para David Ortiz', tarjetas: null },
              ...h1,
            ] as Historia,
          };
        }

        /** 3874: lo que escribió y lo que hizo el modelo (confirmar y, tras la puerta, su texto). */
        async function escribeTrasElCorte(
          antes: Awaited<ReturnType<typeof conElCorteDeLucia>>,
          dijo: string,
          contesta = SIGUE_PENDIENTE,
        ) {
          const ref = antes.tras.propuesta!.ref;
          const m = montar({
            datos: demo(),
            agenda: agendaDel12(),
            historial: antes.historial,
          });
          m.openai.chat
            .mockResolvedValueOnce(pide('confirmar', { ref }))
            .mockResolvedValue(texto(contesta));
          const r = await escribe(
            m,
            dijo,
            antes.tras as unknown as Prisma.JsonValue,
            undefined,
            { sesion: ADMIN_CENTRO, turnos: 2 },
          );
          return { m, r, ref };
        }

        it('S1 · 3874 → 3875 · «El de las 10 con Lucia»: la puerta para su confirmar y vuelve la tarjeta de la p10 con la pregunta fija; su «sí» siguiente la reserva', async () => {
          const antes = await conElCorteDeLucia();
          const { m, r, ref } = await escribeTrasElCorte(
            antes,
            'El de las 10 con Lucia',
          );

          expect(m.acciones.reservar).not.toHaveBeenCalled();
          expect(auditoria(m)).toContainEqual({
            herramienta: 'confirmar',
            resumen: `confirmar ${ref}: bloqueado (sin un «sí» claro)`,
          });
          expect(auditoria(m)).toContainEqual({
            herramienta: 'revisión',
            resumen: 'pedía el «sí» sin su tarjeta: pregunta fija con ella',
          });
          expect(r.mensaje.tarjetas).toEqual([
            expect.objectContaining({ tipo: 'resumen', propuesta: ref }),
          ]);
          expect(r.mensaje.texto).toBe(OTRA_VEZ);
          const tras = memoriaFinal(m);
          expect(tras.propuesta?.ref).toBe(ref);

          /* Su «sí», justo tras la tarjeta que volvió: ahora vale. */
          const m2 = montar({
            datos: demo(),
            agenda: agendaDel12(),
            historial: [
              {
                rol: 'assistant',
                texto: r.mensaje.texto ?? '',
                tarjetas: r.mensaje.tarjetas,
              },
              { rol: 'user', texto: 'El de las 10 con Lucia', tarjetas: null },
              ...antes.historial,
            ],
          });
          m2.openai.chat
            .mockResolvedValueOnce(pide('confirmar', { ref }))
            .mockResolvedValue(texto('Hecho.'));
          const r2 = await escribe(
            m2,
            'sí',
            tras as unknown as Prisma.JsonValue,
            undefined,
            { sesion: ADMIN_CENTRO, turnos: 3 },
          );

          expect(m2.acciones.reservar).toHaveBeenCalledTimes(1);
          expect(r2.mensaje.tarjetas.map((t) => t.tipo)).toEqual([
            'confirmada',
          ]);
          expect(r2.mensaje.texto).toMatch(
            /^Hecho: he reservado la cita de Corte de pelo de David Ortiz para el martes 12 de enero a las 10:00 con Lucia Fernandez en Demo Centro\./,
          );
        });

        /* Integración de la decimotercera ronda (S1 con H1/H4): si en vez
           de confirmar el modelo busca a «Lucia» como cliente, sigue siendo
           de su equipo (sin parecidos ni alta), pero con la p10 pendiente no
           se cambia por el «¿Para quién es?» ni por «¿De qué servicio…?»:
           vuelve la tarjeta de la p10 con la pregunta fija. Nada se hace. */
        it('S1 con H1/H4 · «El de las 10 con Lucia» y el modelo busca a Lucia como cliente: vuelve la tarjeta de la p10, sin preguntar para quién ni qué servicio', async () => {
          const antes = await conElCorteDeLucia();
          const ref = antes.tras.propuesta!.ref;
          const m = montar({
            datos: demo(),
            agenda: agendaDel12(),
            historial: antes.historial,
          });
          m.openai.chat
            .mockResolvedValueOnce(pide('buscar_cliente', { texto: 'Lucia' }))
            .mockResolvedValue(texto(SIGUE_PENDIENTE));
          const r = await escribe(
            m,
            'El de las 10 con Lucia',
            antes.tras as unknown as Prisma.JsonValue,
            undefined,
            { sesion: ADMIN_CENTRO, turnos: 2 },
          );

          expect(m.acciones.reservar).not.toHaveBeenCalled();
          expect(resumenes(m)).toContainEqual(
            expect.stringMatching(/Lucia Fernandez.*de su equipo/),
          );
          expect(r.mensaje.tarjetas).toEqual([
            expect.objectContaining({ tipo: 'resumen', propuesta: ref }),
          ]);
          /* Sin el «Aún no la he confirmado.»: el modelo no intentó confirmar. */
          expect(r.mensaje.texto).toBe(
            'Aquí tienes otra vez la reserva de Corte de pelo para David Ortiz, el martes 12 de enero a las 10:00 con Lucia Fernandez en Demo Centro. ¿La confirmo? (o pulsa Confirmar)',
          );
          expect(memoriaFinal(m).propuesta?.ref).toBe(ref);
        });

        /* De control (RT-01): lo que pide otra cosa que la propuesta deja la
           respuesta del modelo, sin la tarjeta vieja: su «sí» siguiente no
           reservaría el corte de Lucia. */
        it.each([
          'El de las 10 con Marco',
          'El de las 11 con Lucia',
          'Con Lucia, pero media hora más tarde',
        ])(
          'S1 · de control: «%s» deja la respuesta del modelo, sin tarjeta, y nada se hace',
          async (dijo) => {
            const antes = await conElCorteDeLucia();
            const { m, r } = await escribeTrasElCorte(antes, dijo);

            expect(m.acciones.reservar).not.toHaveBeenCalled();
            expect(r.mensaje.tarjetas).toEqual([]);
            expect(r.mensaje.texto).toBe(SIGUE_PENDIENTE);
          },
        );
      });

      /* Revisión de la duodécima ronda (R9A y R9B, verificada el 25/12):
         cada hallazgo con su entrada, en un turno entero, sobre la demo de
         la empresa 3 y las citas de verdad de dev. */
      describe('revisión de la duodécima ronda · R9A y R9B', () => {
        const DUENO_EN = { ...DUENO, idioma: 'en' as const };
        /** Lo que se le preparó al final (o null): servicio, sede, profesional, día y hora. */
        const laPropuesta = (m: Montaje) => {
          const r = memoriaFinal(m).propuesta?.reserva;
          return r
            ? {
                servicio: r.tramo.servicioId,
                sede: r.sedeId,
                profesional: r.tramo.profesionalId,
                dia: r.dia,
                hora: r.hora,
              }
            : null;
        };
        /** El hueco que tocó: el corte del martes 12 a las 10:00 con Marco en Demo Centro. */
        const EL_QUE_TOCO = {
          servicio: 191,
          sede: 5,
          profesional: 26,
          dia: '2027-01-12',
          hora: '10:00',
        };
        /** Las veces que buscar_huecos le mandó preparar el hueco que ya eligió (B4). */
        const lePidioPrepararlo = (m: Montaje) =>
          resumenes(m).filter((x) => /que ya eligió: que lo prepare$/.test(x));

        /**
         * El modelo que hace lo que le dicen: primero `primeras`; luego, si
         * una herramienta le da un hueco_ref, lo prepara; si le manda buscar
         * otro servicio («Busca con servicio_id N»), lo busca una vez con
         * `busqueda`; si no, prepara el hueco de esa hora con ese
         * profesional que haya visto (o `elige.ref`, o dice que no lo hay).
         */
        function obedece(
          m: Montaje,
          primeras: LlmChatResult[],
          elige: { hora: string; profesional: string; ref?: string },
          busqueda: Record<string, unknown> = CORTE_CON_MARCO,
        ) {
          let i = 0;
          let otraVez = false;
          m.openai.chat.mockImplementation(() => {
            if (i < primeras.length) return Promise.resolve(primeras[i++]);
            const vistos = loQueVioElModelo(m);
            const ultimo = vistos[vistos.length - 1] ?? {};
            const cliente_ref = refDelCliente(vistos, DAVID.nombre) ?? 'k1';
            if (ultimo.propuesta) {
              return Promise.resolve(texto('He preparado la reserva.'));
            }
            const error = typeof ultimo.error === 'string' ? ultimo.error : '';
            const elegido = /hueco_ref (h\d+)/.exec(error)?.[1];
            if (elegido) {
              return Promise.resolve(
                pide('preparar_reserva', { hueco_ref: elegido, cliente_ref }),
              );
            }
            const otro =
              /Busca (?:sus huecos )?con (?:buscar_huecos con )?servicio_id (\d+)/.exec(
                error,
              )?.[1];
            if (otro && !otraVez) {
              otraVez = true;
              return Promise.resolve(
                pide('buscar_huecos', {
                  ...busqueda,
                  servicio_id: Number(otro),
                }),
              );
            }
            const hueco =
              refDelHueco(vistos, elige.hora, elige.profesional) ??
              (error ? undefined : elige.ref);
            return Promise.resolve(
              hueco
                ? pide('preparar_reserva', { hueco_ref: hueco, cliente_ref })
                : texto('No hay ese hueco.'),
            );
          });
        }

        /** 3820 → 3826 y luego `mensaje`: el modelo busca a David y hace `busqueda`. */
        async function trasTocarElDeMarco(
          sesion: SesionNegocio,
          mensaje: string,
          busqueda: Record<string, unknown>,
          elige: { hora: string; profesional: string },
        ) {
          const pregunta =
            sesion.idioma === 'en' ? QUIEN_ESTA_LIBRE_EN : QUIEN_ESTA_LIBRE;
          const antes = await quienEstaLibre(sesion, pregunta);
          const tocado = await tocaElDeMarco(sesion, antes, pregunta);
          const m = montar({
            datos: demo(),
            agenda: agendaDel12(),
            historial: tocado.historial,
          });
          obedece(
            m,
            [
              pide('buscar_cliente', { texto: DAVID.nombre }),
              pide('buscar_huecos', busqueda),
            ],
            elige,
            busqueda,
          );
          const r = await escribe(
            m,
            mensaje,
            tocado.tras as unknown as Prisma.JsonValue,
            undefined,
            { sesion, turnos: 2 },
          );
          return { m, r, antes };
        }

        /* R9A-1, R9A-2, R9A-3 y R9B-1 (altos): tras tocar el hueco de Marco,
           un mensaje que nombra a David y pide otra cosa que ese hueco: la
           sede en minúscula («en la playa», «no en el centro»), que no sea
           con Marco («no con Marco», «sin Marco», «con la otra»), o la hora
           o el día dichos de otra forma («una hora después», «más tarde»,
           «el día siguiente», «la semana que viene», «no a las 10»).
           pideOtraCosaQueElHueco no los veía, y el error de B4 le mandaba
           preparar justo el hueco que descartaba. Se busca lo que pide. */
        const EN_LA_PLAYA_A_LAS_10 = {
          sede_id: 6,
          servicio_id: 191,
          fecha: '2027-01-12',
          hora_preferida: '10:00',
        };
        const EN_EL_CENTRO_A_LAS_10 = { ...EN_LA_PLAYA_A_LAS_10, sede_id: 5 };
        const A_LAS_11 = { ...CORTE_CON_MARCO, hora_preferida: '11:00' };
        const CON_PAULA = { hora: '10:00', profesional: 'Paula Gomez' };
        const CON_LUCIA = { hora: '10:00', profesional: 'Lucia Fernandez' };
        const MARCO_A_LAS_11 = { hora: '11:00', profesional: 'Marco Ruiz' };
        const EN_LA_PLAYA = { sede: 6, profesional: 27, hora: '10:00' };
        const LUCIA = { sede: 5, profesional: 25, hora: '10:00' };
        const LAS_11 = { sede: 5, profesional: 26, hora: '11:00' };
        it.each([
          [
            'R9A-1',
            'Ese hueco es para David Ortiz, pero en la playa',
            DUENO,
            EN_LA_PLAYA_A_LAS_10,
            CON_PAULA,
            EN_LA_PLAYA,
          ],
          [
            'R9A-1',
            'Ese hueco es para David Ortiz, pero no en el centro',
            DUENO,
            EN_LA_PLAYA_A_LAS_10,
            CON_PAULA,
            EN_LA_PLAYA,
          ],
          [
            'R9A-2',
            'Ese hueco es para David Ortiz, pero no con Marco',
            ADMIN_CENTRO,
            EN_EL_CENTRO_A_LAS_10,
            CON_LUCIA,
            LUCIA,
          ],
          [
            'R9A-2',
            'Ese hueco es para David Ortiz, pero que no sea con Marco',
            ADMIN_CENTRO,
            EN_EL_CENTRO_A_LAS_10,
            CON_LUCIA,
            LUCIA,
          ],
          [
            'R9A-2',
            'Ese hueco es para David Ortiz, pero sin Marco',
            ADMIN_CENTRO,
            EN_EL_CENTRO_A_LAS_10,
            CON_LUCIA,
            LUCIA,
          ],
          [
            'R9A-2',
            'Ese hueco es para David Ortiz, pero con la otra',
            ADMIN_CENTRO,
            EN_EL_CENTRO_A_LAS_10,
            CON_LUCIA,
            LUCIA,
          ],
          [
            'R9A-2',
            'That slot is for David Ortiz, but not with Marco',
            DUENO_EN,
            EN_EL_CENTRO_A_LAS_10,
            CON_LUCIA,
            LUCIA,
          ],
          [
            'R9A-3',
            'Ese hueco es para David Ortiz, pero una hora después',
            DUENO,
            A_LAS_11,
            MARCO_A_LAS_11,
            LAS_11,
          ],
          [
            'R9A-3',
            'That slot is for David Ortiz, but an hour later',
            DUENO_EN,
            A_LAS_11,
            MARCO_A_LAS_11,
            LAS_11,
          ],
          [
            'R9B-1',
            'Para David Ortiz, pero más tarde',
            ADMIN_CENTRO,
            A_LAS_11,
            MARCO_A_LAS_11,
            LAS_11,
          ],
          [
            'R9B-1',
            'Para David Ortiz, ¿hay algo más tarde?',
            ADMIN_CENTRO,
            A_LAS_11,
            MARCO_A_LAS_11,
            LAS_11,
          ],
          [
            'R9B-1',
            'Para David Ortiz, pero no a las 10',
            ADMIN_CENTRO,
            A_LAS_11,
            MARCO_A_LAS_11,
            LAS_11,
          ],
          [
            'R9B-1',
            'Para David Ortiz, pero no con Marco',
            ADMIN_CENTRO,
            EN_EL_CENTRO_A_LAS_10,
            CON_LUCIA,
            LUCIA,
          ],
          [
            'R9B-1',
            'Para David Ortiz, pero sin Marco',
            ADMIN_CENTRO,
            EN_EL_CENTRO_A_LAS_10,
            CON_LUCIA,
            LUCIA,
          ],
          [
            'R9B-1',
            'Para David Ortiz, a las once',
            ADMIN_CENTRO,
            A_LAS_11,
            MARCO_A_LAS_11,
            LAS_11,
          ],
          [
            'R9B-1',
            'For David Ortiz at eleven',
            DUENO_EN,
            A_LAS_11,
            MARCO_A_LAS_11,
            LAS_11,
          ],
        ] as const)(
          '%s · tras tocar el hueco de Marco, «%s»: se busca lo que pide y se le prepara eso, no el hueco que tocó',
          async (_id, mensaje, sesion, busqueda, elige, esperado) => {
            const { m } = await trasTocarElDeMarco(
              sesion,
              mensaje,
              busqueda,
              elige,
            );

            expect(lePidioPrepararlo(m)).toEqual([]);
            expect(laPropuesta(m)).toEqual(
              expect.objectContaining({ dia: '2027-01-12', ...esperado }),
            );
            expect(m.acciones.reservar).not.toHaveBeenCalled();
          },
        );

        /* Lo mismo con otro día, otra semana, otro mes o el mediodía: se
           busca lo que pide (ese día no hay huecos en la agenda de la
           prueba, o no a esa hora) y nunca se prepara el hueco que tocó. */
        it.each([
          [
            'R9A-3',
            'Ese hueco es para David Ortiz, pero el día siguiente',
            ADMIN_CENTRO,
            { ...CORTE_CON_MARCO, fecha: '2027-01-13' },
          ],
          [
            'R9A-3',
            'Ese hueco es para David Ortiz, pero la semana que viene',
            DUENO,
            { ...CORTE_CON_MARCO, fecha: '2027-01-19' },
          ],
          [
            'R9A-3',
            'Ese hueco es para David Ortiz, pero al mediodía',
            DUENO,
            { ...CORTE_CON_MARCO, hora_preferida: '12:00' },
          ],
          [
            'R9A-3',
            'That slot is for David Ortiz, but the next day',
            DUENO_EN,
            { ...CORTE_CON_MARCO, fecha: '2027-01-13' },
          ],
          [
            'R9B-1',
            'Para David Ortiz, mejor la semana que viene',
            ADMIN_CENTRO,
            { ...CORTE_CON_MARCO, fecha: '2027-01-19' },
          ],
          [
            'R9B-1',
            'Para David Ortiz, pero en febrero',
            ADMIN_CENTRO,
            { ...CORTE_CON_MARCO, fecha: '2027-02-09' },
          ],
          [
            'R9B-1',
            'Para David Ortiz, pero al mediodía',
            ADMIN_CENTRO,
            { ...CORTE_CON_MARCO, hora_preferida: '12:00' },
          ],
        ] as const)(
          '%s · tras tocar el hueco de Marco, «%s»: se busca lo que pide y no se le prepara el hueco que tocó',
          async (_id, mensaje, sesion, busqueda) => {
            const { m } = await trasTocarElDeMarco(sesion, mensaje, busqueda, {
              hora: busqueda.hora_preferida,
              profesional: 'Marco Ruiz',
            });

            expect(lePidioPrepararlo(m)).toEqual([]);
            expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
              expect.objectContaining({
                sedeId: 5,
                servicioId: 191,
                fecha: busqueda.fecha,
                horaPreferida: busqueda.hora_preferida,
              }),
            );
            expect(laPropuesta(m)).not.toEqual(EL_QUE_TOCO);
            expect(m.acciones.reservar).not.toHaveBeenCalled();
          },
        );

        /* De control: si solo dice para quién es (con lo que ya es ese
           hueco, o con una muletilla), el error de B4 sigue saliendo y se
           prepara el hueco que tocó, sin buscar otra vez. */
        it.each([
          ['Vale, ese hueco es para David Ortiz, gracias', ADMIN_CENTRO],
          ['Es para David Ortiz, el martes 12 a las 10', DUENO],
          ['Ese corte es para David Ortiz', DUENO],
          ['Resérvaselo a David Ortiz, porfa', DUENO],
          ["It's for David Ortiz, thanks", DUENO_EN],
          [
            'Para el cliente David Ortiz, a las diez con Marco en Demo Centro',
            DUENO,
          ],
          [
            'Hola, resérvale el corte del 12 de enero a las 10:00 a David Ortiz',
            DUENO,
          ],
          ['Book that one for David Ortiz at 10 am, please', DUENO_EN],
        ] as const)(
          'B4 · de control: tras tocar el hueco de Marco, «%s» solo dice para quién es: se prepara ese hueco',
          async (mensaje, sesion) => {
            const { m } = await trasTocarElDeMarco(
              sesion,
              mensaje,
              CORTE_CON_MARCO,
              { hora: '10:00', profesional: 'Marco Ruiz' },
            );

            expect(lePidioPrepararlo(m)).toHaveLength(1);
            expect(laPropuesta(m)).toEqual(EL_QUE_TOCO);
            expect(m.acciones.reservar).not.toHaveBeenCalled();
          },
        );

        /* R9A-4 (medio): «lo de siempre» dicho por el dueño tras elegir el
           hueco (tocándolo, o por escrito tras «¿quién está libre…?»). Lo
           que dice manda: su servicio de siempre (la manicura, 193) a esa
           hora con ese profesional, no el corte del hueco, aunque el modelo
           vuelva a buscar el corte. */
        const SU_MANICURA = {
          servicio: 193,
          sede: 5,
          profesional: 26,
          dia: '2027-01-12',
          hora: '10:00',
        };
        const MANICURA_CON_MARCO = { ...CORTE_CON_MARCO, servicio_id: 193 };
        const MARCO_A_LAS_10 = { hora: '10:00', profesional: 'Marco Ruiz' };
        it.each([
          [
            'Ese hueco es para David Ortiz, lo de siempre',
            DUENO,
            CORTE_CON_MARCO,
          ],
          [
            'Ese hueco es para David Ortiz, lo de siempre',
            DUENO,
            MANICURA_CON_MARCO,
          ],
          ['Para David Ortiz, como siempre', ADMIN_CENTRO, CORTE_CON_MARCO],
          [
            'That slot is for David Ortiz, the usual',
            DUENO_EN,
            CORTE_CON_MARCO,
          ],
        ] as const)(
          'R9A-4 · tras tocar el corte de Marco, «%s» (caso %#): su manicura de siempre a esa hora con Marco, no el corte',
          async (mensaje, sesion, busqueda) => {
            const { m } = await trasTocarElDeMarco(
              sesion,
              mensaje,
              busqueda,
              MARCO_A_LAS_10,
            );

            expect(lePidioPrepararlo(m)).toEqual([]);
            expect(laPropuesta(m)).toEqual(SU_MANICURA);
            expect(memoriaFinal(m).propuesta?.deSiempre).toEqual(
              expect.objectContaining({ servicio: true }),
            );
            expect(m.acciones.reservar).not.toHaveBeenCalled();
          },
        );

        it.each([
          [
            'Resérvale a David Ortiz lo de siempre a las 10 con Marco',
            DUENO,
            CORTE_CON_MARCO,
          ],
          [
            'Resérvale a David Ortiz lo de siempre a las 10 con Marco',
            DUENO,
            MANICURA_CON_MARCO,
          ],
          [
            'Book David Ortiz the usual at 10 with Marco',
            DUENO_EN,
            CORTE_CON_MARCO,
          ],
        ] as const)(
          'R9A-4 · tras «¿quién está libre…?», «%s» (caso %#): su manicura de siempre a las 10 con Marco, no el corte',
          async (mensaje, sesion, busqueda) => {
            const pregunta =
              sesion.idioma === 'en' ? QUIEN_ESTA_LIBRE_EN : QUIEN_ESTA_LIBRE;
            const antes = await quienEstaLibre(sesion, pregunta);
            const m = montar({
              datos: demo(),
              agenda: agendaDel12(),
              historial: [
                {
                  rol: 'assistant',
                  texto: antes.r.mensaje.texto ?? '',
                  tarjetas: antes.r.mensaje.tarjetas,
                },
                { rol: 'user', texto: pregunta, tarjetas: null },
              ],
            });
            obedece(
              m,
              [
                pide('buscar_cliente', { texto: DAVID.nombre }),
                pide('buscar_huecos', busqueda),
              ],
              MARCO_A_LAS_10,
              busqueda,
            );
            await escribe(
              m,
              mensaje,
              antes.tras as unknown as Prisma.JsonValue,
              undefined,
              { sesion, turnos: 1 },
            );

            expect(lePidioPrepararlo(m)).toEqual([]);
            expect(laPropuesta(m)).toEqual(SU_MANICURA);
            expect(m.acciones.reservar).not.toHaveBeenCalled();
          },
        );

        it('R9A-4 · tras tocar el corte de Marco, «Ese hueco es para David Ortiz, lo de siempre» y el modelo prepara el que tocó: su manicura de siempre, no el corte', async () => {
          const antes = await quienEstaLibre(DUENO);
          const tocado = await tocaElDeMarco(DUENO, antes);
          const m = montar({
            datos: demo(),
            agenda: agendaDel12(),
            historial: tocado.historial,
          });
          obedece(
            m,
            [pide('buscar_cliente', { texto: DAVID.nombre })],
            { ...MARCO_A_LAS_10, ref: antes.deMarco.ref },
            MANICURA_CON_MARCO,
          );
          await escribe(
            m,
            'Ese hueco es para David Ortiz, lo de siempre',
            tocado.tras as unknown as Prisma.JsonValue,
            undefined,
            { sesion: DUENO, turnos: 2 },
          );

          expect(resumenes(m)).toContain(
            'preparar_reserva: sin servicio en el mensaje, el de siempre del cliente 43 es el 193, no el 191',
          );
          expect(laPropuesta(m)).toEqual(SU_MANICURA);
          expect(m.acciones.reservar).not.toHaveBeenCalled();
        });

        /* R9A-5 (medio): el orden al revés. Tras «¿quién está libre…?»,
           primero el cliente («Para David Ortiz»; el modelo pregunta con
           quién) y luego el hueco por escrito («El de las 10 con Marco»,
           «Con Marco»). Ese hueco ya lo eligió: su corte, no la manicura
           de siempre, prepare el modelo ese hueco o vuelva a buscar. */
        async function trasDecirParaQuien(
          sesion: SesionNegocio,
          pregunta: string,
          paraQuien: string,
          cual: string,
        ) {
          const antes = await quienEstaLibre(sesion, pregunta);
          const h1: Historia = [
            {
              rol: 'assistant',
              texto: antes.r.mensaje.texto ?? '',
              tarjetas: antes.r.mensaje.tarjetas,
            },
            { rol: 'user', texto: pregunta, tarjetas: null },
          ];
          const m2 = montar({
            datos: demo(),
            agenda: agendaDel12(),
            historial: h1,
          });
          m2.openai.chat
            .mockResolvedValueOnce(
              pide('buscar_cliente', { texto: DAVID.nombre }),
            )
            .mockResolvedValue(texto(cual));
          await escribe(
            m2,
            paraQuien,
            antes.tras as unknown as Prisma.JsonValue,
            undefined,
            { sesion, turnos: 1 },
          );
          return {
            antes,
            tras: memoriaFinal(m2),
            historial: [
              { rol: 'assistant', texto: cual, tarjetas: [] },
              { rol: 'user', texto: paraQuien, tarjetas: null },
              ...h1,
            ] as Historia,
          };
        }
        it.each([
          [
            'el admin de Demo Centro',
            'El de las 10 con Marco',
            false,
            ADMIN_CENTRO,
          ],
          ['el dueño', 'El de las 10 con Marco', false, DUENO],
          ['el dueño', 'Con Marco', false, DUENO],
          ['el dueño', 'El de las 10 con Marco', true, DUENO],
          ['el dueño, en inglés', 'The one at 10 with Marco', false, DUENO_EN],
          ['el dueño, en inglés', 'The one at 10 with Marco', true, DUENO_EN],
        ] as const)(
          'R9A-5 · %s: «¿quién está libre…?», «Para David Ortiz» y luego «%s» (vuelve a buscar: %s): el corte de ese hueco, no la manicura',
          async (_quien, elige, buscaOtraVez, sesion) => {
            const en = sesion.idioma === 'en';
            const dicho = await trasDecirParaQuien(
              sesion,
              en ? QUIEN_ESTA_LIBRE_EN : QUIEN_ESTA_LIBRE,
              en ? 'For David Ortiz' : 'Para David Ortiz',
              en
                ? 'Who would you like the 10:00 with for David Ortiz?'
                : '¿Con quién quieres el de las 10:00 para David Ortiz?',
            );
            const m = montar({
              datos: demo(),
              agenda: agendaDel12(),
              historial: dicho.historial,
            });
            obedece(
              m,
              [
                pide('buscar_cliente', { texto: DAVID.nombre }),
                ...(buscaOtraVez
                  ? [pide('buscar_huecos', CORTE_CON_MARCO)]
                  : []),
              ],
              { ...MARCO_A_LAS_10, ref: dicho.antes.deMarco.ref },
            );
            await escribe(
              m,
              elige,
              dicho.tras as unknown as Prisma.JsonValue,
              undefined,
              { sesion, turnos: 2 },
            );

            expect(laPropuesta(m)).toEqual(EL_QUE_TOCO);
            expect(memoriaFinal(m).propuesta?.deSiempre ?? null).toBeNull();
            expect(m.acciones.reservar).not.toHaveBeenCalled();
          },
        );

        /* NU2, el texto (R9A-9, R9B-4, R9B-5, R9B-7 y R9B-8): el modelo
           solo busca a Marina Nunez (nueva; dos sedes) y contesta a su
           manera. Se cambian todas sus preguntas (o peticiones) del
           servicio o de la sede, aunque detrás vaya otra frase o un
           emoji, y solo esas: la de otro día se queda. */
        it.each([
          [
            'R9A-9',
            MARINA_SIN_SERVICIO,
            '¿Qué servicio quieres reservarle a Marina Nunez? Dime también en qué sede.',
            UNA_PREGUNTA.es,
            DUENO,
          ],
          [
            'R9A-9',
            MARINA_SIN_SERVICIO,
            '¿Qué servicio quieres reservarle a Marina Nunez? 🙂',
            `${UNA_PREGUNTA.es} 🙂`,
            DUENO,
          ],
          [
            'R9B-7',
            MARINA_SIN_SERVICIO,
            '¿Qué servicio quieres reservarle a Marina Nunez? ¿Y en qué sede?',
            UNA_PREGUNTA.es,
            DUENO,
          ],
          [
            'R9B-7',
            MARINA_SIN_SERVICIO,
            '¿Qué servicio quieres reservarle a Marina Nunez? Tenemos corte de pelo, tinte y manicura.',
            `${UNA_PREGUNTA.es} Tenemos corte de pelo, tinte y manicura.`,
            DUENO,
          ],
          [
            'R9B-5',
            MARINA_SIN_SERVICIO,
            'Marina Nunez todavía no tiene un servicio de siempre. ¿Se la reservo en Demo Centro o en Demo Playa?',
            `Marina Nunez todavía no tiene un servicio de siempre. ${UNA_PREGUNTA.es}`,
            DUENO,
          ],
          [
            'R9B-4',
            'Resérvale a Marina Nunez el lunes 21 de diciembre a las 10',
            'El lunes 21 de diciembre ya ha pasado. ¿Para qué otro día se la reservo?',
            `El lunes 21 de diciembre ya ha pasado. ¿Para qué otro día se la reservo? ${UNA_PREGUNTA.es}`,
            DUENO,
          ],
          [
            'R9B-8',
            'Búscale huecos a Marina Nunez el martes 12 de enero',
            '¿Qué servicio quieres que le busque a Marina Nunez?',
            '¿De qué servicio le busco huecos a Marina Nunez, y en qué sede: Demo Centro o Demo Playa?',
            DUENO,
          ],
          [
            'R9B-8',
            'Find slots for Marina Nunez on Tuesday 12 January',
            'Which service should I look for?',
            'For which service and at which location should I look for slots for Marina Nunez: Demo Centro or Demo Playa?',
            DUENO_EN,
          ],
        ] as const)(
          'NU2 · %s · «%s», el modelo contesta «%s»: una sola pregunta por las dos cosas',
          async (_id, mensaje, delModelo, esperado, sesion) => {
            const m = montar({ datos: demo(), agenda: agendaDel12() });
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: MARINA.nombre }),
              )
              .mockResolvedValue(texto(delModelo));

            const r = await escribe(
              m,
              mensaje,
              memoriaNegocioVacia(),
              undefined,
              { sesion },
            );

            expect(r.mensaje.texto).toBe(esperado);
            expect(memoriaFinal(m).propuesta).toBeNull();
          },
        );

        /* NU2, cuándo se pone (R9A-6, R9A-7 y R9A-8): con «Quiero una cita
           para…» o «… quiere cita», con la clienta ya en la memoria y la
           agenda (o ningún otra herramienta) en vez de buscar_cliente, y
           con los huecos buscados antes que la clienta. */
        it.each([
          [
            'R9A-6',
            'Quiero una cita para Marina Nunez el martes 12 de enero a las 10',
            DUENO,
            'es',
          ],
          [
            'R9A-6',
            'Marina Nunez quiere cita el martes 12 de enero a las 10',
            DUENO,
            'es',
          ],
          [
            'R9A-6',
            'Necesito una cita para Marina Nunez el martes 12 de enero a las 10',
            DUENO,
            'es',
          ],
          [
            'R9A-6',
            'Marina Nunez wants an appointment on Tuesday 12 January at 10',
            DUENO_EN,
            'en',
          ],
        ] as const)(
          'NU2 · %s · «%s», el modelo solo busca a la clienta y pregunta solo el servicio: una sola pregunta',
          async (_id, mensaje, sesion, idioma) => {
            const m = montar({ datos: demo(), agenda: agendaDel12() });
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: MARINA.nombre }),
              )
              .mockResolvedValue(
                texto(
                  idioma === 'en'
                    ? 'Which service would you like to book for Marina Nunez?'
                    : '¿Qué servicio quieres reservarle a Marina Nunez?',
                ),
              );

            const r = await escribe(
              m,
              mensaje,
              memoriaNegocioVacia(),
              undefined,
              { sesion },
            );

            expect(r.mensaje.texto).toBe(UNA_PREGUNTA[idioma]);
            expect(memoriaFinal(m).propuesta).toBeNull();
          },
        );

        /** Turno 1: «Busca a Marina Nunez» (buscar_cliente): ya está en la memoria. */
        async function conMarinaEnLaMemoria() {
          const m1 = montar({ datos: demo(), agenda: agendaDel12() });
          m1.openai.chat
            .mockResolvedValueOnce(
              pide('buscar_cliente', { texto: MARINA.nombre }),
            )
            .mockResolvedValue(texto('Aquí la tienes.'));
          const r1 = await escribe(
            m1,
            'Busca a Marina Nunez',
            memoriaNegocioVacia(),
            undefined,
            { sesion: DUENO, turnos: 0 },
          );
          return {
            tras: memoriaFinal(m1),
            historial: [
              {
                rol: 'assistant',
                texto: r1.mensaje.texto ?? '',
                tarjetas: r1.mensaje.tarjetas,
              },
              { rol: 'user', texto: 'Busca a Marina Nunez', tarjetas: null },
            ] as Historia,
          };
        }
        it.each([
          ['la agenda de la clienta', [pide('agenda', { cliente_ref: 'k1' })]],
          ['ninguna herramienta', []],
        ] as const)(
          'NU2 · R9A-7 · Marina ya en la memoria; «Resérvale a Marina Nunez…», el modelo llama a %s y pregunta solo el servicio: una sola pregunta',
          async (_como, llamadas) => {
            const antes = await conMarinaEnLaMemoria();
            expect(antes.tras.clientes.map((c) => [c.ref, c.id])).toEqual([
              ['k1', 127],
            ]);
            const m = montar({
              datos: demo(),
              agenda: agendaDel12(),
              historial: antes.historial,
            });
            for (const l of llamadas) m.openai.chat.mockResolvedValueOnce(l);
            m.openai.chat.mockResolvedValue(
              texto('¿Qué servicio quieres reservarle a Marina Nunez?'),
            );

            const r = await escribe(
              m,
              MARINA_SIN_SERVICIO,
              antes.tras as unknown as Prisma.JsonValue,
              undefined,
              { sesion: DUENO, turnos: 1 },
            );

            expect(r.mensaje.texto).toBe(UNA_PREGUNTA.es);
            expect(memoriaFinal(m).propuesta).toBeNull();
          },
        );

        it('NU2 · R9A-8 · el modelo busca huecos (un corte en Demo Centro) antes que a la clienta: no se enseñan y sale la pregunta de las dos cosas', async () => {
          const m = montar({ datos: demo(), agenda: agendaDel12() });
          m.openai.chat
            .mockResolvedValueOnce(
              pide('buscar_huecos', {
                sede_id: 5,
                servicio_id: 191,
                fecha: '2027-01-12',
                hora_preferida: '10:00',
              }),
            )
            .mockResolvedValueOnce(
              pide('buscar_cliente', { texto: MARINA.nombre }),
            )
            .mockResolvedValue(
              texto('¿Qué servicio quieres reservarle a Marina Nunez?'),
            );

          const r = await escribe(
            m,
            MARINA_SIN_SERVICIO,
            memoriaNegocioVacia(),
            undefined,
            { sesion: DUENO },
          );

          expect(resumenes(m)[0]).toBe(
            'huecos: reserva para alguien que aún no se ha buscado, sin servicio en el mensaje: que busque antes al cliente',
          );
          expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
          expect(r.mensaje.tarjetas.map((x) => x.tipo)).toEqual(['clientes']);
          expect(r.mensaje.texto).toBe(UNA_PREGUNTA.es);
        });

        it('NU2 · R9A-8 · de control: si el mensaje dice el servicio («un corte»), los huecos buscados antes que la clienta se buscan', async () => {
          const m = montar({ datos: demo(), agenda: agendaDel12() });
          m.openai.chat
            .mockResolvedValueOnce(
              pide('buscar_huecos', {
                sede_id: 5,
                servicio_id: 191,
                fecha: '2027-01-12',
                hora_preferida: '10:00',
              }),
            )
            .mockResolvedValue(texto('¿Para quién es?'));

          await escribe(
            m,
            'Resérvale a Marina Nunez un corte el martes 12 de enero a las 10 en Demo Centro',
            memoriaNegocioVacia(),
            undefined,
            { sesion: DUENO },
          );

          expect(m.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
        });

        /* De control (R9A-8): tras «for» o «para», un día, un mes o una
           sede no es alguien a quien buscar antes: se busca. */
        it.each([
          ['Book an appointment for Tuesday 12 January at 10', DUENO_EN],
          ['I need an appointment for January 12 at 10', DUENO_EN],
          [
            'Necesito una cita para Demo Centro el martes 12 de enero a las 10',
            DUENO,
          ],
        ])(
          'NU2 · R9A-8 · de control: «%s» no nombra a nadie (un día, un mes o una sede): los huecos se buscan',
          async (mensaje, sesion) => {
            const m = montar({ datos: demo(), agenda: agendaDel12() });
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_huecos', {
                  sede_id: 5,
                  servicio_id: 191,
                  fecha: '2027-01-12',
                  hora_preferida: '10:00',
                }),
              )
              .mockResolvedValue(texto('¿Para quién es?'));

            await escribe(m, mensaje, memoriaNegocioVacia(), undefined, {
              sesion,
            });

            expect(resumenes(m)[0]).not.toBe(
              'huecos: reserva para alguien que aún no se ha buscado, sin servicio en el mensaje: que busque antes al cliente',
            );
            expect(m.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
          },
        );

        /* Revisión R9C y la prueba en vivo del 25/12 por la noche. */
        describe('revisión R9C · la prueba en vivo del 25/12 por la noche', () => {
          const NO_BUSCA =
            'huecos: reserva para alguien que aún no se ha buscado, sin servicio en el mensaje: que busque antes al cliente';
          const CORTE_DEL_12 = {
            sede_id: 5,
            servicio_id: 191,
            fecha: '2027-01-12',
            hora_preferida: '10:00',
          };
          /** El historial tras «¿quién está libre…?» (turno 1): su respuesta y la pregunta. */
          const trasQuienEstaLibre = (
            antes: Awaited<ReturnType<typeof quienEstaLibre>>,
            pregunta: string,
          ): Historia => [
            {
              rol: 'assistant',
              texto: antes.r.mensaje.texto ?? '',
              tarjetas: antes.r.mensaje.tarjetas,
            },
            { rol: 'user', texto: pregunta, tarjetas: null },
          ];

          /* R9C-1 (alto, de d70d3a2): tras «¿quién está libre…?», el nombre
             de un profesional detrás de «book» o de «a» se tomaba por un
             cliente sin buscar, y el servicio de la pregunta de antes no
             contaba: la búsqueda del corte con ese profesional se paraba y
             el modelo buscaba a «Marco» como cliente. Un profesional de sus
             sedes no es un cliente: se busca, y el modelo pregunta para
             quién es. */
          it.each([
            ['OK, book Marco at 10', 'en', 26],
            ['Please book Marco Ruiz at 10', 'en', 26],
            ['Then book Lucia at 10', 'en', 25],
            ['Ponme a Marco a las 10', 'es', 26],
          ] as const)(
            'R9C-1 · tras «¿quién está libre…?», «%s»: se buscan los huecos del corte con ese profesional, sin mandar buscarlo como cliente',
            async (mensaje, idioma, profesional) => {
              const sesion = idioma === 'en' ? DUENO_EN : DUENO;
              const pregunta =
                idioma === 'en' ? QUIEN_ESTA_LIBRE_EN : QUIEN_ESTA_LIBRE;
              const antes = await quienEstaLibre(sesion, pregunta);
              const m = montar({
                datos: demo(),
                agenda: agendaDel12(),
                historial: trasQuienEstaLibre(antes, pregunta),
              });
              const PARA_QUIEN_ES =
                idioma === 'en' ? 'Who is it for?' : '¿Para quién es?';
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('buscar_huecos', {
                    ...CORTE_CON_MARCO,
                    profesional_id: profesional,
                  }),
                )
                .mockImplementationOnce(() => {
                  /* si le dicen que busque antes al «cliente», lo busca */
                  const e = loQueVioElModelo(m)[0]?.error;
                  const quien =
                    typeof e === 'string' ? /«([^»]+)»/.exec(e)?.[1] : null;
                  return Promise.resolve(
                    quien
                      ? pide('buscar_cliente', { texto: quien })
                      : texto(PARA_QUIEN_ES),
                  );
                })
                .mockResolvedValue(texto(PARA_QUIEN_ES));

              const r = await escribe(
                m,
                mensaje,
                antes.tras as unknown as Prisma.JsonValue,
                undefined,
                { sesion, turnos: 1 },
              );

              expect(resumenes(m)).not.toContain(NO_BUSCA);
              expect(m.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
              expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
                expect.objectContaining({
                  sedeId: 5,
                  servicioId: 191,
                  profesionalId: profesional,
                }),
              );
              expect(r.mensaje.texto).toBe(PARA_QUIEN_ES);
            },
          );

          /* R9C-1: el servicio lo dijo la pregunta de antes («¿quién está
             libre… para un corte?»): aunque nombre a alguien que aún no se
             ha buscado, el modelo no lo eligió por su cuenta. Se busca. */
          it('R9C-1 · tras «¿quién está libre… para un corte?», «Ponme a Pedro Lopez el de las 10 con Marco»: el servicio es el de la pregunta y los huecos se buscan', async () => {
            const antes = await quienEstaLibre(DUENO, QUIEN_ESTA_LIBRE);
            const m = montar({
              datos: demo(),
              agenda: agendaDel12(),
              historial: trasQuienEstaLibre(antes, QUIEN_ESTA_LIBRE),
            });
            m.openai.chat
              .mockResolvedValueOnce(pide('buscar_huecos', CORTE_CON_MARCO))
              .mockResolvedValue(texto('No encuentro a Pedro Lopez.'));

            await escribe(
              m,
              'Ponme a Pedro Lopez el de las 10 con Marco',
              antes.tras as unknown as Prisma.JsonValue,
              undefined,
              { sesion: DUENO, turnos: 1 },
            );

            expect(resumenes(m)).not.toContain(NO_BUSCA);
            expect(m.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
          });

          /* R9C-2 y R9C-5 (alto y medio, de d70d3a2): sin cliente en el
             mensaje, detrás de «a» o de «for» va el servicio con mayúscula
             («a Haircut»), un día o un mes abreviados («for Jan 12», «for
             Tue 12 Jan») o una fiesta («para Navidad»): la guarda los
             tomaba por un cliente que buscar (y quitaba el servicio del
             mensaje antes de mirarlo). Se buscan los huecos. */
          it.each([
            ['Book a Haircut for Tuesday 12 January at 10', DUENO_EN],
            ['Book a Haircut on Tuesday 12 January at 10', DUENO_EN],
            ['I need an appointment for Jan 12 at 10', DUENO_EN],
            ['Book an appointment for Tue 12 Jan at 10', DUENO_EN],
            ['Book an appointment for Tue. 12 Jan. at 10', DUENO_EN],
            ['Reserva a las 10 del martes 12 de enero para Navidad', DUENO],
            ['Necesito una cita para Mar 12 de enero a las 10', DUENO],
            ['Necesito una cita para Reyes a las 10', DUENO],
          ] as const)(
            'R9C-2 · R9C-5 · «%s», sin nombrar a ningún cliente: los huecos se buscan',
            async (mensaje, sesion) => {
              const m = montar({ datos: demo(), agenda: agendaDel12() });
              m.openai.chat
                .mockResolvedValueOnce(pide('buscar_huecos', CORTE_DEL_12))
                .mockResolvedValue(texto('¿Para quién es?'));

              await escribe(m, mensaje, memoriaNegocioVacia(), undefined, {
                sesion,
              });

              expect(resumenes(m)).not.toContain(NO_BUSCA);
              expect(m.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
            },
          );

          /* De control (R9A-8 sigue): el nombre de alguien que el chat no
             conoce, sin el servicio en el mensaje, también tras un
             profesional, un día abreviado o una fiesta, o dicho con «book»
             en minúscula: que lo busque antes. */
          it.each([
            ['Please book Pedro Lopez on Tuesday 12 January at 10', DUENO_EN],
            [
              'Please book Marco for Pedro Lopez on Tuesday 12 January at 10',
              DUENO_EN,
            ],
            ['Book for Tuesday 12 January at 10 for Pedro Lopez', DUENO_EN],
            ['Ponme a Marco a las 10 para Pedro Lopez', DUENO],
            ['Ponme a Pedro Lopez el martes 12 de enero a las 10', DUENO],
            ['Resérvale a Jan Novak el martes 12 de enero a las 10', DUENO],
            ['Resérvale para Navidad a Pedro Lopez a las 10', DUENO],
            [
              'Resérvale a Pedro Lopez el martes 12 de enero a las 10',
              ADMIN_CENTRO,
            ],
          ] as const)(
            'R9A-8 · de control: «%s» nombra a alguien que aún no se ha buscado y no dice el servicio: que lo busque antes',
            async (mensaje, sesion) => {
              const m = montar({ datos: demo(), agenda: agendaDel12() });
              m.openai.chat
                .mockResolvedValueOnce(pide('buscar_huecos', CORTE_DEL_12))
                .mockResolvedValue(
                  texto('No encuentro a nadie con ese nombre.'),
                );

              await escribe(m, mensaje, memoriaNegocioVacia(), undefined, {
                sesion,
              });

              expect(resumenes(m)[0]).toBe(NO_BUSCA);
              expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
            },
          );

          /* R9C-1: la guarda no recuerda haber avisado. Tras buscar al
             cliente (no está) o sin buscarlo, la siguiente búsqueda del
             turno ya no se para: un aviso por turno, sin bucle. */
          it.each([
            [
              'tras buscarlo (no está en su cartera)',
              [pide('buscar_cliente', { texto: 'Pedro Lopez' })],
            ],
            ['sin buscarlo', []],
          ] as const)(
            'R9C-1 · «Resérvale a Pedro Lopez…», el modelo busca huecos, le dicen que busque antes al cliente y vuelve a buscar huecos %s: esa búsqueda se hace',
            async (_como, entre) => {
              const m = montar({ datos: demo(), agenda: agendaDel12() });
              m.openai.chat.mockResolvedValueOnce(
                pide('buscar_huecos', CORTE_DEL_12),
              );
              for (const x of entre) m.openai.chat.mockResolvedValueOnce(x);
              m.openai.chat
                .mockResolvedValueOnce(pide('buscar_huecos', CORTE_DEL_12))
                .mockResolvedValue(
                  texto('No encuentro a nadie con ese nombre.'),
                );

              await escribe(
                m,
                'Resérvale a Pedro Lopez el martes 12 de enero a las 10',
                memoriaNegocioVacia(),
                undefined,
                { sesion: DUENO },
              );

              expect(resumenes(m).filter((x) => x === NO_BUSCA)).toHaveLength(
                1,
              );
              expect(m.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
            },
          );

          /* H4 (medio; vivo 25/12 por la noche, 3876-3877 y 3986-3987): tras
             «¿quién está libre…?», «El de las 10 con Ivan Torres» y el
             modelo busca a Ivan Torres como cliente («No encuentro a nadie
             con ese nombre como cliente. ¿El corte es para Ivan Torres o
             para otra persona?»). Es la elección por escrito de uno de esos
             huecos: la misma pregunta fija que al tocarlo, sin el alta. */
          const PARA_QUIEN_CON: Record<
            'es' | 'en',
            (profesional: string, sede: string) => string
          > = {
            es: (profesional, sede) =>
              `¿Para quién es? Es el hueco del martes 12 de enero a las 10:00 con ${profesional} en ${sede}: dime su nombre o su teléfono y te preparo la reserva.`,
            en: (profesional, sede) =>
              `Who is it for? It's the slot on Tuesday 12 January at 10:00 with ${profesional} at ${sede}: tell me their name or phone number and I'll prepare the booking.`,
          };
          /** 3876: elige por escrito el de un profesional y el modelo lo busca como cliente. */
          async function eligeConSuNombre(
            sesion: SesionNegocio,
            mensaje: string,
            profesional: string,
            delModelo: string,
          ) {
            const pregunta =
              sesion.idioma === 'en' ? QUIEN_ESTA_LIBRE_EN : QUIEN_ESTA_LIBRE;
            const antes = await quienEstaLibre(sesion, pregunta);
            const elegido = antes.tras.huecos.find(
              (h) => h.profesional === profesional && h.hora === '10:00',
            );
            expect(elegido).toBeDefined();
            const m = montar({
              datos: demo(),
              agenda: agendaDel12(),
              historial: trasQuienEstaLibre(antes, pregunta),
            });
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: profesional }),
              )
              .mockResolvedValue(texto(delModelo));
            const r = await escribe(
              m,
              mensaje,
              antes.tras as unknown as Prisma.JsonValue,
              undefined,
              { sesion, turnos: 1 },
            );
            return { m, r, antes, pregunta, elegido: elegido! };
          }
          it.each([
            [
              'el dueño (3876-3877)',
              'El de las 10 con Ivan Torres',
              DUENO,
              'Ivan Torres',
              'Demo Playa',
              'No encuentro a nadie con ese nombre como cliente. ¿El corte es para Ivan Torres o para otra persona?',
            ],
            [
              'el dueño, en inglés',
              'The one at 10 with Ivan Torres',
              DUENO_EN,
              'Ivan Torres',
              'Demo Playa',
              "I can't find a client with that name. Is the haircut for Ivan Torres or for someone else?",
            ],
            [
              'el admin de Demo Centro',
              'El de las 10 con Marco Ruiz',
              ADMIN_CENTRO,
              'Marco Ruiz',
              'Demo Centro',
              'No encuentro a nadie con ese nombre. ¿Marco Ruiz es el cliente o el profesional con quien quieres reservar?',
            ],
          ] as const)(
            'H4 · %s: tras «¿quién está libre…?», «%s» y el modelo busca al profesional como cliente: la pregunta fija de para quién es ese hueco',
            async (_quien, mensaje, sesion, profesional, sede, delModelo) => {
              const { m, r, elegido } = await eligeConSuNombre(
                sesion,
                mensaje,
                profesional,
                delModelo,
              );

              expect(r.mensaje.texto).toBe(
                PARA_QUIEN_CON[sesion.idioma === 'en' ? 'en' : 'es'](
                  profesional,
                  sede,
                ),
              );
              expect(r.mensaje.tarjetas).toEqual([]);
              expect(resumenes(m)[0]).toMatch(
                new RegExp(
                  `^clientes: ninguno \\(«${profesional}» es el profesional \\d+ del hueco ${elegido.ref} que eligió: se pregunta para quién es\\)$`,
                ),
              );
              expect(JSON.stringify(loQueVioElModelo(m))).not.toMatch(/alta/);
              const final = memoriaFinal(m);
              expect(final.propuesta).toBeNull();
              expect(
                final.huecos.find((h) => h.ref === elegido.ref)?.tocado,
              ).toBe(2);
            },
          );

          /* H4, 3878-3879: luego «Para David Ortiz» y el modelo busca su
             manicura de siempre con Ivan: se prepara el corte del hueco que
             eligió por escrito. */
          it('H4 · y luego «Para David Ortiz»: se prepara el corte de ese hueco con Ivan en Demo Playa, no su manicura', async () => {
            const antes4 = await eligeConSuNombre(
              DUENO,
              'El de las 10 con Ivan Torres',
              'Ivan Torres',
              'No encuentro a nadie con ese nombre como cliente.',
            );
            const { r, antes, pregunta } = antes4;
            const tras = memoriaFinal(antes4.m);
            const m = montar({
              datos: demo(),
              agenda: agendaDel12(),
              historial: [
                {
                  rol: 'assistant',
                  texto: r.mensaje.texto ?? '',
                  tarjetas: [],
                },
                {
                  rol: 'user',
                  texto: 'El de las 10 con Ivan Torres',
                  tarjetas: null,
                },
                ...trasQuienEstaLibre(antes, pregunta),
              ],
            });
            obedece(
              m,
              [
                pide('buscar_cliente', { texto: DAVID.nombre }),
                pide('buscar_huecos', {
                  sede_id: 6,
                  servicio_id: 193,
                  fecha: '2027-01-12',
                  hora_preferida: '10:00',
                  profesional_id: 28,
                }),
              ],
              { hora: '10:00', profesional: 'Ivan Torres' },
            );

            await escribe(
              m,
              'Para David Ortiz',
              tras as unknown as Prisma.JsonValue,
              undefined,
              { sesion: DUENO, turnos: 2 },
            );

            expect(laPropuesta(m)).toEqual({
              servicio: 191,
              sede: 6,
              profesional: 28,
              dia: '2027-01-12',
              hora: '10:00',
            });
            expect(m.acciones.reservar).not.toHaveBeenCalled();
          });

          /* H1 (alto; vivo 25/12 por la noche, 3978-3979 y 3982-3983):
             «Busca huecos para Lucia Fernandez el martes 12 de enero por
             la mañana» en una conversación nueva. El modelo solo busca a
             Lucia como cliente y contesta «No encuentro a nadie con ese
             nombre… Si es un cliente nuevo, puedo dar de alta…». Es de su
             equipo: no se ofrece el alta y, sin servicio en el mensaje ni
             en la conversación, se pregunta de cuál. Igual para el admin de
             Demo Centro (Lucia es de su sede). */
          const H1 =
            'Busca huecos para Lucia Fernandez el martes 12 de enero por la mañana';
          const VIVO_3979 =
            'No encuentro a nadie con ese nombre. ¿Está bien escrito o puedes buscarla por su email o teléfono? Si es un cliente nuevo, puedo dar de alta a un cliente nuevo; necesitaría su nombre, teléfono y email.';
          it.each([
            ['el dueño', DUENO],
            ['el admin de Demo Centro', ADMIN_CENTRO],
          ] as const)(
            'H1 · %s: «Busca huecos para Lucia Fernandez…» y el modelo la busca como clienta: es de su equipo, sin el alta, y se pregunta el servicio',
            async (_quien, sesion) => {
              const m = montar({ datos: demo(), agenda: agendaDel12() });
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('buscar_cliente', { texto: 'Lucia Fernandez' }),
                )
                .mockResolvedValue(texto(VIVO_3979));

              const r = await escribe(m, H1, memoriaNegocioVacia(), undefined, {
                sesion,
              });

              expect(r.mensaje.texto).toBe(
                '¿De qué servicio te busco huecos con Lucia Fernandez?',
              );
              expect(resumenes(m)[0]).toBe(
                'clientes: ninguno («Lucia Fernandez» es el profesional 25, de su equipo: no es un cliente)',
              );
              const nota =
                (loQueVioElModelo(m)[0]?.nota as string | undefined) ?? '';
              expect(nota).toContain('profesional_id 25');
              expect(nota).not.toMatch(/alta/);
              expect(memoriaFinal(m).propuesta).toBeNull();
            },
          );

          it('H1 · en inglés: «Find slots for Lucia Fernandez on Tuesday 12 January in the morning»: se pregunta el servicio, sin el alta', async () => {
            const m = montar({ datos: demo(), agenda: agendaDel12() });
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: 'Lucia Fernandez' }),
              )
              .mockResolvedValue(
                texto(
                  "I can't find anyone with that name. If she's a new client, I can register her.",
                ),
              );

            const r = await escribe(
              m,
              'Find slots for Lucia Fernandez on Tuesday 12 January in the morning',
              memoriaNegocioVacia(),
              undefined,
              { sesion: DUENO_EN },
            );

            expect(r.mensaje.texto).toBe(
              'For which service should I look for slots with Lucia Fernandez?',
            );
          });

          /* H1: con el servicio ya dicho en la conversación (el corte de
             «¿quién está libre…?»), el modelo hace lo que le dice la nota:
             busca el corte con ella. Su texto se queda. */
          it('H1 · tras «¿quién está libre… para un corte?», «Busca huecos para Lucia Fernandez…»: el modelo busca el corte con ella y su texto se queda', async () => {
            const antes = await quienEstaLibre(DUENO);
            const m = montar({
              datos: demo(),
              agenda: agendaDel12(),
              historial: trasQuienEstaLibre(antes, QUIEN_ESTA_LIBRE),
            });
            const SUYO =
              'Lucia Fernandez tiene libre el martes 12 de enero a las 10:00.';
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: 'Lucia Fernandez' }),
              )
              .mockResolvedValueOnce(
                pide('buscar_huecos', {
                  ...CORTE_CON_MARCO,
                  profesional_id: 25,
                }),
              )
              .mockResolvedValue(texto(SUYO));

            const r = await escribe(
              m,
              H1,
              antes.tras as unknown as Prisma.JsonValue,
              undefined,
              { sesion: DUENO, turnos: 1 },
            );

            expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
              expect.objectContaining({ servicioId: 191, profesionalId: 25 }),
            );
            expect(r.mensaje.texto).toBe(SUYO);
            expect(r.mensaje.tarjetas.map((x) => x.tipo)).toEqual(['huecos']);
          });

          /* H1, el admin de sede: un profesional de otra sede no es de su
             equipo para él (no lo ve): como cualquier nombre que no está en
             su cartera. */
          it('H1 · el admin de Demo Centro, «Busca huecos para Paula Gomez…» (de Demo Playa): no se le dice que es de otra sede', async () => {
            const m = montar({ datos: demo(), agenda: agendaDel12() });
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: 'Paula Gomez' }),
              )
              .mockResolvedValue(texto('No encuentro a nadie con ese nombre.'));

            const r = await escribe(
              m,
              'Busca huecos para Paula Gomez el martes 12 de enero por la mañana',
              memoriaNegocioVacia(),
              undefined,
              { sesion: ADMIN_CENTRO },
            );

            expect(resumenes(m)[0]).toBe('clientes: ninguno');
            const nota =
              (loQueVioElModelo(m)[0]?.nota as string | undefined) ?? '';
            expect(nota).not.toMatch(/profesional_id|Demo Playa|equipo/);
            expect(r.mensaje.texto).toBe(
              'No encuentro a nadie con ese nombre.',
            );
          });

          /* H1: nunca se prepara el alta de alguien de su equipo como
             cliente sin que lo pida así; si lo pide («dala de alta como
             clienta»), sí. */
          it.each([
            [
              'Busca huecos para Lucia Fernandez el martes 12 de enero: su teléfono es +34 600 111 222 y su email lucia.fernandez@ejemplo.es',
              false,
            ],
            [
              'Da de alta a Lucia Fernandez como clienta: +34 600 111 222, lucia.fernandez@ejemplo.es',
              true,
            ],
          ] as const)(
            'H1 · «%s» y el modelo prepara el alta de Lucia Fernandez (de su equipo): sale solo si la pide (%s)',
            async (mensaje, sale) => {
              const m = montar({ datos: demo(), agenda: agendaDel12() });
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('preparar_alta_cliente', {
                    nombre: 'Lucia Fernandez',
                    telefono: '+34 600 111 222',
                    email: 'lucia.fernandez@ejemplo.es',
                  }),
                )
                .mockResolvedValue(texto('Hecho.'));

              await escribe(m, mensaje, memoriaNegocioVacia(), undefined, {
                sesion: DUENO,
              });

              const propuesta = memoriaFinal(m).propuesta;
              if (sale) {
                expect(propuesta?.tipo).toBe('ALTA_CLIENTE');
              } else {
                expect(propuesta).toBeNull();
                expect(resumenes(m)[0]).toBe(
                  'alta: «Lucia Fernandez» es el profesional 25, de su equipo, y no pidió darlo de alta',
                );
              }
              expect(m.acciones.darDeAlta).not.toHaveBeenCalled();
            },
          );

          /* R9C-3 (alto, de f223856): tras tocar el corte de las 10:00 con
             Marco, la lista cerrada de B4 tomaba por «otra cosa» palabras
             de quien solo dice para quién es: un gracias, un verbo, un
             tratamiento, «it» o «de la mañana». No salía el error de B4 y
             la nueva búsqueda del modelo con la manicura de siempre de
             David seguía: la tarjeta proponía la manicura (193), no el
             corte (191) que tocó. */
          it.each([
            ['Es para el Sr. Ortiz', DUENO],
            ['Mil gracias, es para David Ortiz', DUENO],
            ['Agéndaselo a David Ortiz', DUENO],
            ['Ese hueco va a ser para David Ortiz', DUENO],
            ['Es para David Ortiz, a las 10 de la mañana', DUENO],
            ['De acuerdo, es para David Ortiz', DUENO],
            ['Muy bien, para David Ortiz', ADMIN_CENTRO],
            ['Buenos días, es para David Ortiz', ADMIN_CENTRO],
            ['Es para David Ortiz, a las 10 en punto', DUENO],
            ['Can you book it for David Ortiz?', DUENO_EN],
            ['Reserve it for David Ortiz', DUENO_EN],
            ['Alright, it is for David Ortiz', DUENO_EN],
            ['Thanks a lot, it is for David Ortiz', DUENO_EN],
            ['Please book it for David Ortiz at 10 in the morning', DUENO_EN],
          ] as const)(
            'R9C-3 · tras tocar el corte de Marco, «%s» y el modelo busca su manicura de siempre: sale el error de B4 y se prepara el corte que tocó',
            async (mensaje, sesion) => {
              const { m } = await trasTocarElDeMarco(
                sesion,
                mensaje,
                MANICURA_CON_MARCO,
                MARCO_A_LAS_10,
              );

              expect(lePidioPrepararlo(m)).toHaveLength(1);
              expect(laPropuesta(m)).toEqual(EL_QUE_TOCO);
              expect(m.acciones.reservar).not.toHaveBeenCalled();
            },
          );

          /* R9C-3, de control: con esas mismas palabras, lo que pide otra
             cosa sigue buscándose (lo que dice otra cosa se mira antes que
             la lista): se le prepara lo que pide, no el hueco que tocó. */
          it.each([
            [
              'Mil gracias, es para David Ortiz, pero en la playa',
              DUENO,
              EN_LA_PLAYA_A_LAS_10,
              CON_PAULA,
              EN_LA_PLAYA,
            ],
            [
              'Muy bien, para David Ortiz, pero más tarde',
              ADMIN_CENTRO,
              A_LAS_11,
              MARCO_A_LAS_11,
              LAS_11,
            ],
            [
              'Agéndaselo a David Ortiz, pero con la otra',
              ADMIN_CENTRO,
              EN_EL_CENTRO_A_LAS_10,
              CON_LUCIA,
              LUCIA,
            ],
            [
              'De acuerdo, es para David Ortiz, una hora después',
              DUENO,
              A_LAS_11,
              MARCO_A_LAS_11,
              LAS_11,
            ],
            [
              'Can you book it for David Ortiz, but not with Marco?',
              DUENO_EN,
              EN_EL_CENTRO_A_LAS_10,
              CON_LUCIA,
              LUCIA,
            ],
            [
              'Alright, it is for David Ortiz, but an hour later',
              DUENO_EN,
              A_LAS_11,
              MARCO_A_LAS_11,
              LAS_11,
            ],
          ] as const)(
            'R9C-3 · de control: tras tocar el corte de Marco, «%s»: se busca lo que pide y se le prepara eso',
            async (mensaje, sesion, busqueda, elige, esperado) => {
              const { m } = await trasTocarElDeMarco(
                sesion,
                mensaje,
                busqueda,
                elige,
              );

              expect(lePidioPrepararlo(m)).toEqual([]);
              expect(laPropuesta(m)).toEqual(
                expect.objectContaining({ dia: '2027-01-12', ...esperado }),
              );
              expect(m.acciones.reservar).not.toHaveBeenCalled();
            },
          );

          /* R9C-8 (medio): tras tocar el corte de las 10:00 con Marco, «Es
             para la Sra. Soto» (Elena Soto: sede de siempre Demo Centro,
             sin servicio de siempre). DE_QUIEN dejaba una sola palabra
             delante del nombre y tomaba «sra» por otra persona: se perdía
             el hueco tocado y salía «¿Qué servicio le reservo a Elena
             Soto?». El artículo y el tratamiento, con su punto o sin él,
             llevan al nombre: se prepara el corte que tocó. */
          it.each([
            ['Es para la Sra. Soto', ELENA],
            ['Es para la Srta. Soto', ELENA],
            ['Es para la señora Soto', ELENA],
            ['Es para Dña. Elena Soto', ELENA],
            ['Ese hueco es para la Sra Soto', ELENA],
            ["It's for Mrs. Soto", ELENA],
            ['Es para el Sr. Ortiz', DAVID],
            ['Es para el señor Ortiz', DAVID],
            ['Es para D. David Ortiz', DAVID],
            ["It's for Mr. Ortiz", DAVID],
          ] as const)(
            'R9C-8 · tras tocar el corte de Marco, «%s»: se prepara ese corte para su cliente, sin preguntar el servicio',
            async (mensaje, quien) => {
              const sesion = /\bfor\b/.test(mensaje) ? DUENO_EN : DUENO;
              const pregunta =
                sesion.idioma === 'en' ? QUIEN_ESTA_LIBRE_EN : QUIEN_ESTA_LIBRE;
              const antes = await quienEstaLibre(sesion, pregunta);
              const tocado = await tocaElDeMarco(sesion, antes, pregunta);
              const m = montar({
                datos: demo(),
                agenda: agendaDel12(),
                historial: tocado.historial,
              });
              let i = 0;
              /* el modelo busca a su cliente y la manicura con Marco */
              const primeras = [
                pide('buscar_cliente', { texto: quien.nombre }),
                pide('buscar_huecos', MANICURA_CON_MARCO),
              ];
              m.openai.chat.mockImplementation(() => {
                if (i < primeras.length) return Promise.resolve(primeras[i++]);
                const vistos = loQueVioElModelo(m);
                const ultimo = vistos[vistos.length - 1] ?? {};
                const cliente_ref = refDelCliente(vistos, quien.nombre) ?? 'k1';
                if (ultimo.propuesta) {
                  return Promise.resolve(texto('He preparado la reserva.'));
                }
                const error =
                  typeof ultimo.error === 'string' ? ultimo.error : '';
                const elegido = /hueco_ref (h\d+)/.exec(error)?.[1];
                if (elegido) {
                  return Promise.resolve(
                    pide('preparar_reserva', {
                      hueco_ref: elegido,
                      cliente_ref,
                    }),
                  );
                }
                if (error) {
                  return Promise.resolve(
                    texto(`¿Qué servicio le reservo a ${quien.nombre}?`),
                  );
                }
                const hueco = refDelHueco(vistos, '10:00', 'Marco Ruiz');
                return Promise.resolve(
                  hueco
                    ? pide('preparar_reserva', {
                        hueco_ref: hueco,
                        cliente_ref,
                      })
                    : texto('No hay ese hueco.'),
                );
              });

              await escribe(
                m,
                mensaje,
                tocado.tras as unknown as Prisma.JsonValue,
                undefined,
                { sesion, turnos: 2 },
              );

              expect(laPropuesta(m)).toEqual(EL_QUE_TOCO);
              expect(memoriaFinal(m).propuesta?.clienteId).toBe(quien.id);
              expect(m.acciones.reservar).not.toHaveBeenCalled();
            },
          );

          /* R9C-8, en la guarda de R9A-8: la reserva para alguien que aún
             no se ha buscado, dicho con su tratamiento («a la Sra. Soto»,
             «book Mrs. Soto»), sin el servicio. Antes no se veía a nadie
             detrás de «a la», o se mandaba buscar a «Mrs»: que lo busque
             antes, por su nombre. */
          it.each([
            ['Resérvale a la Sra. Soto el martes 12 de enero a las 10', DUENO],
            ['Resérvale al Sr. Ortiz el martes 12 de enero a las 10', DUENO],
            ['Please book Mrs. Soto on Tuesday 12 January at 10', DUENO_EN],
            ['Please book Mr Ortiz on Tuesday 12 January at 10', DUENO_EN],
          ] as const)(
            'R9C-8 · «%s»: que busque antes a ese cliente, por su nombre y sin el tratamiento',
            async (mensaje, sesion) => {
              const m = montar({ datos: demo(), agenda: agendaDel12() });
              m.openai.chat
                .mockResolvedValueOnce(pide('buscar_huecos', CORTE_DEL_12))
                .mockResolvedValue(texto('¿A quién busco?'));

              await escribe(m, mensaje, memoriaNegocioVacia(), undefined, {
                sesion,
              });

              expect(resumenes(m)[0]).toBe(NO_BUSCA);
              const aviso = loQueVioElModelo(m)[0]?.error;
              expect(typeof aviso === 'string' ? aviso : '').toMatch(
                /\((?:«Soto»|«Ortiz»)\)/,
              );
              expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
            },
          );

          /* R9C-6 (medio, de d70d3a2): Marina Nunez (nueva) y una pregunta
             por sus citas. pideUnaCita la tomaba por una reserva («una cita
             para», «una cita a») y preguntaDeSiempreDelTurno añadía «¿Qué
             servicio le reservo a Marina Nunez, y en qué sede…?» a una
             respuesta que solo miró la agenda. El texto del modelo se
             queda tal cual, como en c0da196 (y en inglés). */
          const PREGUNTAS_POR_SUS_CITAS = [
            [
              '¿Tiene Marina Nunez una cita para mañana?',
              'No, Marina Nunez no tiene ninguna cita mañana.',
              DUENO,
            ],
            [
              '¿Marina Nunez tiene una cita para el martes?',
              'No, Marina Nunez no tiene ninguna cita el martes.',
              DUENO,
            ],
            [
              '¿Tiene Marina Nunez una cita a las 10?',
              'No, Marina Nunez no tiene ninguna cita a las 10.',
              DUENO,
            ],
            [
              '¿Hay una cita para Marina Nunez mañana?',
              'No, Marina Nunez no tiene ninguna cita mañana.',
              DUENO,
            ],
            [
              'Does Marina Nunez have an appointment for tomorrow?',
              'No, Marina Nunez has no appointments tomorrow.',
              DUENO_EN,
            ],
          ] as const;
          it.each(PREGUNTAS_POR_SUS_CITAS)(
            'R9C-6 · «%s»: el modelo busca a la clienta y mira su agenda; su texto se queda, sin la pregunta de reservar',
            async (mensaje, delModelo, sesion) => {
              const m = montar({ datos: demo(), agenda: agendaDel12() });
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('buscar_cliente', { texto: MARINA.nombre }),
                )
                .mockResolvedValueOnce(pide('agenda', { cliente_ref: 'k1' }))
                .mockResolvedValue(texto(delModelo));

              const r = await escribe(
                m,
                mensaje,
                memoriaNegocioVacia(),
                undefined,
                { sesion },
              );

              expect(r.mensaje.texto).toBe(delModelo);
              expect(memoriaFinal(m).propuesta).toBeNull();
              expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
            },
          );
          it.each(PREGUNTAS_POR_SUS_CITAS)(
            'R9C-6 · Marina ya en la memoria, «%s»: el modelo solo mira su agenda; su texto se queda',
            async (mensaje, delModelo, sesion) => {
              const antes = await conMarinaEnLaMemoria();
              const m = montar({
                datos: demo(),
                agenda: agendaDel12(),
                historial: antes.historial,
              });
              m.openai.chat
                .mockResolvedValueOnce(pide('agenda', { cliente_ref: 'k1' }))
                .mockResolvedValue(texto(delModelo));

              const r = await escribe(
                m,
                mensaje,
                antes.tras as unknown as Prisma.JsonValue,
                undefined,
                { sesion, turnos: 1 },
              );

              expect(r.mensaje.texto).toBe(delModelo);
              expect(memoriaFinal(m).propuesta).toBeNull();
            },
          );

          /* R9C-6, de control: si además de preguntar por sus citas pide
             una («… Si no, quiero una cita para Marina Nunez…»), sigue la
             pregunta de las dos cosas (R9A-6). */
          it('R9C-6 · de control: «¿Tiene Marina Nunez una cita para mañana? Si no, quiero una cita para Marina Nunez el martes 12 de enero a las 10»: la pregunta de las dos cosas', async () => {
            const m = montar({ datos: demo(), agenda: agendaDel12() });
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: MARINA.nombre }),
              )
              .mockResolvedValueOnce(pide('agenda', { cliente_ref: 'k1' }))
              .mockResolvedValue(
                texto(
                  'Marina Nunez no tiene ninguna cita mañana. ¿Qué servicio quieres reservarle?',
                ),
              );

            const r = await escribe(
              m,
              '¿Tiene Marina Nunez una cita para mañana? Si no, quiero una cita para Marina Nunez el martes 12 de enero a las 10',
              memoriaNegocioVacia(),
              undefined,
              { sesion: DUENO },
            );

            expect(r.mensaje.texto).toBe(
              `Marina Nunez no tiene ninguna cita mañana. ${UNA_PREGUNTA.es}`,
            );
          });

          /* R9C-6, con alguien de su equipo (H1): «¿Tiene Lucia Fernandez
             una cita a las 10?» pregunta por su agenda. El modelo la busca
             como clienta y luego mira su agenda: no se le pregunta de qué
             servicio buscar huecos con ella; su texto se queda. */
          it('R9C-6 · «¿Tiene Lucia Fernandez una cita a las 10?»: el modelo la busca como clienta y mira su agenda; no se pregunta el servicio', async () => {
            const m = montar({ datos: demo(), agenda: agendaDel12() });
            const SUYO = 'Lucia Fernandez no tiene ninguna cita a las 10.';
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: 'Lucia Fernandez' }),
              )
              .mockResolvedValueOnce(pide('agenda', { profesional_id: 25 }))
              .mockResolvedValue(texto(SUYO));

            const r = await escribe(
              m,
              '¿Tiene Lucia Fernandez una cita a las 10?',
              memoriaNegocioVacia(),
              undefined,
              { sesion: DUENO },
            );

            expect(resumenes(m)[0]).toBe(
              'clientes: ninguno («Lucia Fernandez» es el profesional 25, de su equipo: no es un cliente)',
            );
            expect(r.mensaje.texto).toBe(SUYO);
          });

          /* R9C-10 y R9C-11 (bajos, de d70d3a2): Marina Nunez (nueva) y el
             texto del modelo. La pregunta de las dos cosas partía las
             frases en las abreviaturas («… p. ej. un corte…» dejaba un «ej.»
             suelto detrás) y cambiaba cualquier pregunta que no fuera de
             otra cosa: se perdía su «¿Es ella?». Solo cambian las del
             servicio o de la sede. */
          it.each([
            [
              'R9C-10',
              MARINA_SIN_SERVICIO,
              '¿Qué servicio quieres reservarle a Marina Nunez, p. ej. un corte o una manicura?',
              UNA_PREGUNTA.es,
              DUENO,
            ],
            [
              'R9C-10',
              MARINA_SIN_SERVICIO,
              '¿Le reservo a la Sra. Nunez un corte (aprox. 30 min) o una manicura?',
              UNA_PREGUNTA.es,
              DUENO,
            ],
            [
              'R9C-11',
              MARINA_SIN_SERVICIO,
              'He encontrado a Marina Nunez (…127). ¿Es ella? ¿Qué servicio quieres reservarle?',
              `He encontrado a Marina Nunez (…127). ¿Es ella? ${UNA_PREGUNTA.es}`,
              DUENO,
            ],
            [
              'R9C-11',
              'Book Marina Nunez on Tuesday 12 January at 10',
              'I found Marina Nunez (…127). Is that her? Which service would you like to book for her?',
              `I found Marina Nunez (…127). Is that her? ${UNA_PREGUNTA.en}`,
              DUENO_EN,
            ],
          ] as const)(
            'NU2 · %s · «%s», el modelo contesta «%s»: su comprobación se queda y la pregunta de las dos cosas sale limpia',
            async (_id, mensaje, delModelo, esperado, sesion) => {
              const m = montar({ datos: demo(), agenda: agendaDel12() });
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('buscar_cliente', { texto: MARINA.nombre }),
                )
                .mockResolvedValue(texto(delModelo));

              const r = await escribe(
                m,
                mensaje,
                memoriaNegocioVacia(),
                undefined,
                { sesion },
              );

              expect(r.mensaje.texto).toBe(esperado);
              expect(memoriaFinal(m).propuesta).toBeNull();
            },
          );

          /* S4 (bajo, admin de sede, 3900-3901): Marina Nunez no es de la
             cartera de Demo Centro, así que buscar_cliente no da con nadie
             (por diseño). El modelo buscó además el servicio y, con la nota
             de buscar_servicio («¿Qué servicio le reservo?»), juntó las dos
             preguntas: el servicio de alguien que aún no ha encontrado.
             Ahora la nota pide solo el cliente y, si el modelo pregunta el
             servicio igual, esa pregunta no sale. */
          const S4_MENSAJE =
            'Resérvale a Marina Nunez el viernes 15 de enero a las 10';
          const S4_MODELO =
            'No encuentro a nadie con ese nombre. ¿Está bien escrito o prefieres que busque por su email o teléfono? ¿Qué servicio le reservo?';
          const S4_SOLO_EL_CLIENTE =
            'No encuentro a nadie con ese nombre. ¿Está bien escrito o prefieres que busque por su email o teléfono?';
          /** La demo sin Marina en la cartera de Demo Centro, como en vivo: ni ella ni parecidos. */
          const sinMarina = () => {
            const datos = demo();
            const suya = datos.users.findMany.getMockImplementation() as (q: {
              where: unknown;
            }) => Promise<unknown[]>;
            datos.users.findMany.mockImplementation((q: { where: unknown }) =>
              /marina|nunez/i.test(JSON.stringify(q.where))
                ? Promise.resolve([])
                : suya(q),
            );
            return datos;
          };
          it.each([
            ['sin texto', {}],
            ['con un texto que no es un servicio («cita»)', { texto: 'cita' }],
            ['con su nombre', { texto: 'Marina Nunez' }],
          ] as const)(
            'S4 · (3900-3901) el admin de Demo Centro: Marina no está y el modelo llama a buscar_servicio %s: la nota pide solo el cliente y la respuesta no pregunta el servicio',
            async (_como, args) => {
              const m = montar({ datos: sinMarina(), agenda: agendaDel12() });
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('buscar_cliente', { texto: MARINA.nombre }),
                )
                .mockResolvedValueOnce(pide('buscar_servicio', args))
                .mockResolvedValue(texto(S4_MODELO));

              const r = await escribe(
                m,
                S4_MENSAJE,
                memoriaNegocioVacia(),
                undefined,
                { sesion: ADMIN_CENTRO },
              );

              expect(resumenes(m)).toContain('clientes: ninguno');
              const vio = JSON.stringify(loQueVioElModelo(m)[1]);
              expect(vio).toContain('No le preguntes ahora qué servicio');
              expect(vio).not.toContain('Pregúntale de tú qué servicio');
              expect(r.mensaje.texto).toBe(S4_SOLO_EL_CLIENTE);
              expect(r.mensaje.tarjetas).toEqual([]);
              expect(m.agenda.buscarHuecos).not.toHaveBeenCalled();
              expect(memoriaFinal(m).propuesta).toBeNull();
            },
          );

          it('S4 · el control: si el modelo solo pregunta por el cliente, su texto se queda tal cual', async () => {
            const m = montar({ datos: sinMarina(), agenda: agendaDel12() });
            m.openai.chat
              .mockResolvedValueOnce(
                pide('buscar_cliente', { texto: MARINA.nombre }),
              )
              .mockResolvedValue(texto(S4_SOLO_EL_CLIENTE));

            const r = await escribe(
              m,
              S4_MENSAJE,
              memoriaNegocioVacia(),
              undefined,
              { sesion: ADMIN_CENTRO },
            );

            expect(r.mensaje.texto).toBe(S4_SOLO_EL_CLIENTE);
          });

          /* Ronda 11, con la prueba en vivo del 27/12 y la revisión de la
             ronda 10 (R10C-1, R10C-2 y R9C-8 en buscar_cliente). */
          describe('ronda 11 · la prueba en vivo del 27/12 y la revisión R10C', () => {
            const JORDI_MAS = { id: 150, nombre: 'Jordi Mas' };
            const JORDI_ORTEGA = { id: 151, nombre: 'Jordi Ortega' };
            /** La demo con dos clientes más, con la historia de David (su manicura de siempre en Demo Centro). */
            function conJordis(datos: ReturnType<typeof demo>) {
              conHistoria(datos, {
                [JORDI_MAS.id]: CITAS_DE_DAVID,
                [JORDI_ORTEGA.id]: CITAS_DE_DAVID,
              });
              const antes =
                datos.users.findMany.getMockImplementation() as (q: {
                  where: unknown;
                }) => Promise<unknown[]>;
              datos.users.findMany.mockImplementation(
                (q: { where: unknown }) => {
                  const w = JSON.stringify(q.where);
                  const extra = [JORDI_MAS, JORDI_ORTEGA]
                    .filter(
                      (c) =>
                        w.includes(`"contains":"${c.nombre}"`) ||
                        w.includes(`"in":[${c.id}]`),
                    )
                    .map((c) => ({
                      id: c.id,
                      email: `cliente${c.id}@bookmydemo.es`,
                      UserData: {
                        name: c.nombre,
                        phone: `+34 600 000 ${c.id}`,
                      },
                      _count: { Appointment: 3 },
                    }));
                  return extra.length ? Promise.resolve(extra) : antes(q);
                },
              );
              return datos;
            }

            /**
             * La cartera con la búsqueda por nombre como la de la base: cada
             * «contains» del where tiene que cuadrar con el nombre, así que
             * con «Sra.» delante no sale nadie. Lo demás, como la demo.
             */
            function conLaBusquedaPorNombre(datos: ReturnType<typeof demo>) {
              const cartera = [ELENA, DAVID];
              const cuadra = (nombre: string, w: unknown): boolean => {
                if (!w || typeof w !== 'object') return true;
                const o = w as Record<string, unknown>;
                if (Array.isArray(o.AND)) {
                  return o.AND.every((x) => cuadra(nombre, x));
                }
                if (Array.isArray(o.OR)) {
                  return o.OR.some((x) => cuadra(nombre, x));
                }
                const datosDe = o.UserData as
                  | { name?: { contains?: unknown }; phone?: unknown }
                  | undefined;
                const n = datosDe?.name?.contains;
                if (typeof n === 'string') {
                  return nombre.toLowerCase().includes(n.toLowerCase());
                }
                if (o.email || datosDe?.phone) return false;
                return true;
              };
              const antes =
                datos.users.findMany.getMockImplementation() as (q: {
                  where: unknown;
                }) => Promise<unknown[]>;
              datos.users.findMany.mockImplementation(
                (q: { where: unknown }) => {
                  if (!JSON.stringify(q.where).includes('"name":{"contains"')) {
                    return antes(q);
                  }
                  const suyos = cartera
                    .filter((c) => cuadra(c.nombre, q.where))
                    .map((c) => ({
                      id: c.id,
                      email: `cliente${c.id}@bookmydemo.es`,
                      UserData: {
                        name: c.nombre,
                        phone: `+34 600 000 ${c.id}`,
                      },
                      _count: { Appointment: 3 },
                    }));
                  return suyos.length ? Promise.resolve(suyos) : antes(q);
                },
              );
              return datos;
            }

            /** El modelo de la 3829: busca al cliente y la manicura con Marco, y prepara la de las 10 si nada se lo impide. */
            function comoElModelo(m: Montaje, buscado: string, nombre: string) {
              let i = 0;
              const primeras = [
                pide('buscar_cliente', { texto: buscado }),
                pide('buscar_huecos', MANICURA_CON_MARCO),
              ];
              m.openai.chat.mockImplementation(() => {
                if (i < primeras.length) return Promise.resolve(primeras[i++]);
                const vistos = loQueVioElModelo(m);
                const ultimo = vistos[vistos.length - 1] ?? {};
                const cliente_ref = refDelCliente(vistos, nombre);
                if (ultimo.propuesta) {
                  return Promise.resolve(texto('He preparado la reserva.'));
                }
                const error =
                  typeof ultimo.error === 'string' ? ultimo.error : '';
                const elegido = /hueco_ref (h\d+)/.exec(error)?.[1];
                if (elegido) {
                  return Promise.resolve(
                    pide('preparar_reserva', {
                      hueco_ref: elegido,
                      cliente_ref,
                    }),
                  );
                }
                const hueco = refDelHueco(vistos, '10:00', 'Marco Ruiz');
                return Promise.resolve(
                  hueco && !error
                    ? pide('preparar_reserva', {
                        hueco_ref: hueco,
                        cliente_ref,
                      })
                    : texto('No hay ese hueco.'),
                );
              });
            }

            /* R10C-1 (alto): DICE_OTRA_COSA se miraba en todo el mensaje,
               también en el nombre del cliente. «Mas» es un apellido: «Ese
               hueco es para Jordi Mas» perdía el hueco tocado y salía su
               manicura de siempre. Las palabras del cliente y del hueco ya
               no dicen otra cosa. */
            it.each([
              ['Ese hueco es para Jordi Mas', JORDI_MAS],
              ['Ese hueco es para Jordi Ortega', JORDI_ORTEGA],
            ] as const)(
              'R10C-1 · tras tocar el corte de Marco, «%s» y el modelo busca su manicura de siempre: se prepara el corte que tocó',
              async (mensaje, quien) => {
                const sesion = DUENO;
                const antes = await quienEstaLibre(sesion);
                const tocado = await tocaElDeMarco(sesion, antes);
                const m = montar({
                  datos: conJordis(demo()),
                  agenda: agendaDel12(),
                  historial: tocado.historial,
                });
                comoElModelo(m, quien.nombre, quien.nombre);

                await escribe(
                  m,
                  mensaje,
                  tocado.tras as unknown as Prisma.JsonValue,
                  undefined,
                  { sesion, turnos: 2 },
                );

                expect(laPropuesta(m)).toEqual(EL_QUE_TOCO);
                expect(memoriaFinal(m).propuesta?.clienteId).toBe(quien.id);
                expect(m.acciones.reservar).not.toHaveBeenCalled();
              },
            );

            it('R10C-1 · «Ese hueco es para Jordi Mas, pero más tarde» sí pide otra cosa: no se fuerza el corte que tocó', async () => {
              const sesion = DUENO;
              const antes = await quienEstaLibre(sesion);
              const tocado = await tocaElDeMarco(sesion, antes);
              const m = montar({
                datos: conJordis(demo()),
                agenda: agendaDel12(),
                historial: tocado.historial,
              });
              comoElModelo(m, JORDI_MAS.nombre, JORDI_MAS.nombre);

              await escribe(
                m,
                'Ese hueco es para Jordi Mas, pero más tarde',
                tocado.tras as unknown as Prisma.JsonValue,
                undefined,
                { sesion, turnos: 2 },
              );

              expect(laPropuesta(m)).not.toEqual(EL_QUE_TOCO);
              expect(m.acciones.reservar).not.toHaveBeenCalled();
            });

            /* Prueba en vivo del 27/12 (R9C-8, 4037 y 4095): tras tocar un
               hueco, «Es para la Sra. Soto» y el modelo busca «Sra. Soto»:
               buscar_cliente buscaba también «Sra.» y no salía nadie. El
               tratamiento ya no se busca. */
            it.each([
              ['Es para la Sra. Soto', 'Sra. Soto', ELENA],
              ['Es para la Sra. Soto', 'la Sra. Soto', ELENA],
              ['Es para el Sr. Ortiz', 'Sr. Ortiz', DAVID],
              ['Es para D. David Ortiz', 'D. David Ortiz', DAVID],
            ] as const)(
              'R9C-8 · tras tocar el corte de Marco, «%s» y el modelo busca «%s»: sale su cliente y se prepara el corte que tocó',
              async (mensaje, buscado, quien) => {
                const sesion = DUENO;
                const antes = await quienEstaLibre(sesion);
                const tocado = await tocaElDeMarco(sesion, antes);
                const m = montar({
                  datos: conLaBusquedaPorNombre(demo()),
                  agenda: agendaDel12(),
                  historial: tocado.historial,
                });
                comoElModelo(m, buscado, quien.nombre);

                await escribe(
                  m,
                  mensaje,
                  tocado.tras as unknown as Prisma.JsonValue,
                  undefined,
                  { sesion, turnos: 2 },
                );

                expect(laPropuesta(m)).toEqual(EL_QUE_TOCO);
                expect(memoriaFinal(m).propuesta?.clienteId).toBe(quien.id);
                expect(m.acciones.reservar).not.toHaveBeenCalled();
              },
            );

            const IVAN_PEREZ = { id: 152, nombre: 'Iván Pérez' };
            const LUCIA_SANZ = { id: 153, nombre: 'Lucía Sanz' };
            /** La demo con un cliente con tilde: la búsqueda exacta sin tilde no lo da, los parecidos sí. */
            function conUnClienteConTilde(
              datos: ReturnType<typeof demo>,
              cliente: { id: number; nombre: string },
            ) {
              const crudo = datos as unknown as { $queryRaw: jest.Mock };
              crudo.$queryRaw.mockImplementation((q: unknown) => {
                const sql = String((q as { sql?: string })?.sql ?? '');
                return Promise.resolve(
                  sql.includes('AS nombre FROM users')
                    ? [{ id: cliente.id, nombre: cliente.nombre }]
                    : [],
                );
              });
              const antes =
                datos.users.findMany.getMockImplementation() as (q: {
                  where: unknown;
                }) => Promise<unknown[]>;
              datos.users.findMany.mockImplementation(
                (q: { where: unknown }) => {
                  if (
                    JSON.stringify(q.where).includes(`"in":[${cliente.id}]`)
                  ) {
                    return Promise.resolve([
                      {
                        id: cliente.id,
                        email: `cliente${cliente.id}@bookmydemo.es`,
                        UserData: {
                          name: cliente.nombre,
                          phone: `+34 600 000 ${cliente.id}`,
                        },
                        _count: { Appointment: 2 },
                      },
                    ]);
                  }
                  return antes(q);
                },
              );
              return datos;
            }

            /* R10C-2 (medio): sin un cliente que se llame exactamente así,
               el nombre de alguien del equipo («Ivan», «Lucia») se tomaba
               por el profesional antes de mirar los parecidos, que son los
               únicos sin tildes: Iván Pérez y Lucía Sanz no salían nunca,
               ni con «la clienta». Ahora salen, y si el mensaje no dice que
               es un cliente, la nota avisa del profesional. */
            it.each([
              [
                'Resérvale a Ivan un corte el martes 12 de enero a las 10',
                'Ivan',
                IVAN_PEREZ,
                true,
              ],
              ['Busca a la clienta Lucia', 'Lucia', LUCIA_SANZ, false],
            ] as const)(
              'R10C-2 · «%s» con un cliente con tilde que se llama como alguien del equipo: salen los parecidos',
              async (mensaje, buscado, parecido, avisa) => {
                const m = montar({
                  datos: conUnClienteConTilde(demo(), parecido),
                  agenda: agendaDel12(),
                });
                m.openai.chat
                  .mockResolvedValueOnce(
                    pide('buscar_cliente', { texto: buscado }),
                  )
                  .mockResolvedValue(
                    texto(`¿Te refieres a ${parecido.nombre}?`),
                  );

                const r = await escribe(
                  m,
                  mensaje,
                  memoriaNegocioVacia(),
                  undefined,
                  { sesion: DUENO },
                );

                const vio = JSON.stringify(loQueVioElModelo(m));
                expect(r.mensaje.tarjetas.map((t) => t.tipo)).toContain(
                  'clientes',
                );
                expect(vio).toContain(parecido.nombre);
                expect(vio).not.toContain('no es un cliente: es de tu equipo');
                expect(
                  vio.includes('también se llama así y es de tu equipo'),
                ).toBe(avisa);
              },
            );

            it('R10C-2 · «Busca huecos para Lucia Fernandez…» con Lucía Sanz en la cartera: sigue siendo la profesional, no un cliente', async () => {
              const m = montar({
                datos: conUnClienteConTilde(demo(), LUCIA_SANZ),
                agenda: agendaDel12(),
              });
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('buscar_cliente', { texto: 'Lucia Fernandez' }),
                )
                .mockResolvedValue(
                  texto(
                    '¿De qué servicio te busco huecos con Lucia Fernandez?',
                  ),
                );

              const r = await escribe(
                m,
                'Busca huecos para Lucia Fernandez el martes 12 de enero por la mañana',
                memoriaNegocioVacia(),
                undefined,
                { sesion: DUENO },
              );

              const vio = JSON.stringify(loQueVioElModelo(m));
              expect(vio).toContain('no es un cliente: es de tu equipo');
              expect(r.mensaje.tarjetas.map((t) => t.tipo)).not.toContain(
                'clientes',
              );
            });

            /* Revisión de la ronda 11 (R11C-1): quitar cada palabra de los
               nombres del hueco escondía un «sin» o un «no» de verdad si el
               servicio los lleva («Corte sin lavado», «Haircut (no wash)»).
               Del hueco solo cuentan sus nombres enteros. */
            it.each([
              [
                'Corte de pelo',
                'Haircut',
                'Ese hueco es para Jordi Ortega, sin Marco',
              ],
              [
                'Corte sin lavado',
                'Haircut (no wash)',
                'Ese hueco es para Jordi Ortega, sin Marco',
              ],
              [
                'Corte sin lavado',
                'Haircut (no wash)',
                'Ese hueco es para Jordi Ortega, no con Marco',
              ],
              [
                'Corte sin lavado',
                'Haircut (no wash)',
                'Ese hueco es para Jordi Ortega pero con Lucia no, con Marco no',
              ],
            ] as const)(
              'R11C-1 · servicio «%s» («%s»), tras tocar el de Marco: «%s» pide otra cosa y no se fuerza el que tocó',
              async (es, en, mensaje) => {
                const guardado = { ...SERVICIOS[191] };
                SERVICIOS[191] = { ...guardado, es, en };
                try {
                  const sesion = DUENO;
                  const antes = await quienEstaLibre(sesion);
                  const tocado = await tocaElDeMarco(sesion, antes);
                  const m = montar({
                    datos: conJordis(demo()),
                    agenda: agendaDel12(),
                    historial: tocado.historial,
                  });
                  comoElModelo(m, JORDI_ORTEGA.nombre, JORDI_ORTEGA.nombre);

                  await escribe(
                    m,
                    mensaje,
                    tocado.tras as unknown as Prisma.JsonValue,
                    undefined,
                    { sesion, turnos: 2 },
                  );

                  expect(laPropuesta(m)).not.toEqual(EL_QUE_TOCO);
                  expect(m.acciones.reservar).not.toHaveBeenCalled();
                } finally {
                  SERVICIOS[191] = guardado;
                }
              },
            );

            it('R11C-1 · servicio «Corte sin lavado», tras tocar el de Marco: «Ese corte sin lavado es para Jordi Ortega» solo dice para quién es', async () => {
              const guardado = { ...SERVICIOS[191] };
              SERVICIOS[191] = {
                ...guardado,
                es: 'Corte sin lavado',
                en: 'Haircut (no wash)',
              };
              try {
                const sesion = DUENO;
                const antes = await quienEstaLibre(sesion);
                const tocado = await tocaElDeMarco(sesion, antes);
                const m = montar({
                  datos: conJordis(demo()),
                  agenda: agendaDel12(),
                  historial: tocado.historial,
                });
                comoElModelo(m, JORDI_ORTEGA.nombre, JORDI_ORTEGA.nombre);

                await escribe(
                  m,
                  'Ese corte sin lavado es para Jordi Ortega',
                  tocado.tras as unknown as Prisma.JsonValue,
                  undefined,
                  { sesion, turnos: 2 },
                );

                expect(laPropuesta(m)).toEqual(EL_QUE_TOCO);
                expect(memoriaFinal(m).propuesta?.clienteId).toBe(
                  JORDI_ORTEGA.id,
                );
              } finally {
                SERVICIOS[191] = guardado;
              }
            });

            /* R11C-2 (alto): un «cliente» en cualquier sitio del mensaje
               tapaba al profesional («Busca huecos con Lucia Fernandez para
               un cliente nuevo…»): se ofrecía el alta. Ahora solo cuenta la
               palabra pegada al nombre, y «con …» o «with …» es el
               profesional. */
            it.each([
              [
                'Busca huecos con Lucia Fernandez para un cliente nuevo el martes 12 de enero por la mañana',
                'Lucia Fernandez',
                DUENO,
                false,
              ],
              [
                'Busca huecos con Lucia Fernandez para un cliente nuevo el martes 12 de enero por la mañana',
                'Lucia Fernandez',
                ADMIN_CENTRO,
                false,
              ],
              [
                'Busca huecos con Lucia Fernandez para una clienta el martes 12 de enero por la mañana',
                'Lucia Fernandez',
                DUENO,
                true,
              ],
              [
                'Busca huecos con Lucia para una clienta el martes 12 de enero por la mañana',
                'Lucia',
                DUENO,
                true,
              ],
              [
                'Find slots with Ivan Torres for a new customer on Tuesday 12 January in the morning',
                'Ivan Torres',
                DUENO,
                false,
              ],
            ] as const)(
              'R11C-2 · «%s» (busca «%s»): sigue siendo del equipo, sin el alta ni parecidos',
              async (mensaje, buscado, sesion, conTilde) => {
                const m = montar({
                  datos: conTilde
                    ? conUnClienteConTilde(demo(), LUCIA_SANZ)
                    : demo(),
                  agenda: agendaDel12(),
                });
                m.openai.chat
                  .mockResolvedValueOnce(
                    pide('buscar_cliente', { texto: buscado }),
                  )
                  .mockResolvedValue(texto('Vale.'));

                const r = await escribe(
                  m,
                  mensaje,
                  memoriaNegocioVacia(),
                  undefined,
                  { sesion },
                );

                const vio = JSON.stringify(loQueVioElModelo(m));
                expect(vio).toContain('no es un cliente: es de tu equipo');
                expect(vio).not.toContain('ofrece darlo de alta');
                expect(r.mensaje.tarjetas.map((t) => t.tipo)).not.toContain(
                  'clientes',
                );
              },
            );

            it.each([
              ['DUENO', 'El de las 10 con Lucia', 'Lucia'],
              ['ADMIN', 'El de las 10 con Lucia', 'Lucia'],
              ['DUENO', 'El de las 10 con Lucia Fernandez', 'Lucia Fernandez'],
              [
                'DUENO',
                'El de las 10 con Lucia, para un cliente nuevo',
                'Lucia',
              ],
              [
                'DUENO',
                'El de las 10 con Lucia Fernandez, es para una clienta',
                'Lucia Fernandez',
              ],
            ] as const)(
              'R11C-2 · %s · tras «¿quién está libre…?», «%s» (busca «%s») con Lucía Sanz en la cartera: sigue siendo la profesional',
              async (quien, mensaje, buscado) => {
                const sesion = quien === 'ADMIN' ? ADMIN_CENTRO : DUENO;
                const antes = await quienEstaLibre(sesion);
                const m = montar({
                  datos: conUnClienteConTilde(demo(), LUCIA_SANZ),
                  agenda: agendaDel12(),
                  historial: [
                    {
                      rol: 'assistant',
                      texto: antes.r.mensaje.texto ?? '',
                      tarjetas: antes.r.mensaje.tarjetas,
                    },
                    { rol: 'user', texto: QUIEN_ESTA_LIBRE, tarjetas: null },
                  ],
                });
                m.openai.chat
                  .mockResolvedValueOnce(
                    pide('buscar_cliente', { texto: buscado }),
                  )
                  .mockResolvedValue(texto('¿Para quién es?'));

                const r = await escribe(
                  m,
                  mensaje,
                  antes.tras as unknown as Prisma.JsonValue,
                  undefined,
                  { sesion, turnos: 1 },
                );

                const vio = JSON.stringify(loQueVioElModelo(m));
                expect(vio).toContain('no es un cliente: es de tu equipo');
                expect(vio).not.toContain('ofrece darlo de alta');
                expect(r.mensaje.tarjetas.map((t) => t.tipo)).not.toContain(
                  'clientes',
                );
              },
            );

            /* R11C-3 (medio): «Don» también es un nombre de pila en inglés.
               El tratamiento solo se quita si nadie se llama así, y en
               inglés «Don» y «Dona» se quedan. */
            const DON_JOHNSON = { id: 160, nombre: 'Don Johnson' };
            const MARY_JOHNSON = { id: 161, nombre: 'Mary Johnson' };
            /** La demo con esta cartera y la búsqueda por nombre como la de la base. */
            function conCartera(
              datos: ReturnType<typeof demo>,
              cartera: Array<{ id: number; nombre: string }>,
            ) {
              const cuadra = (nombre: string, w: unknown): boolean => {
                if (!w || typeof w !== 'object') return true;
                const o = w as Record<string, unknown>;
                if (Array.isArray(o.AND)) {
                  return o.AND.every((x) => cuadra(nombre, x));
                }
                if (Array.isArray(o.OR)) {
                  return o.OR.some((x) => cuadra(nombre, x));
                }
                const datosDe = o.UserData as
                  | { name?: { contains?: unknown }; phone?: unknown }
                  | undefined;
                const n = datosDe?.name?.contains;
                if (typeof n === 'string') {
                  return nombre.toLowerCase().includes(n.toLowerCase());
                }
                if (o.email || datosDe?.phone) return false;
                return true;
              };
              const antes =
                datos.users.findMany.getMockImplementation() as (q: {
                  where: unknown;
                }) => Promise<unknown[]>;
              datos.users.findMany.mockImplementation(
                (q: { where: unknown }) => {
                  if (!JSON.stringify(q.where).includes('"name":{"contains"')) {
                    return antes(q);
                  }
                  const suyos = cartera
                    .filter((c) => cuadra(c.nombre, q.where))
                    .map((c) => ({
                      id: c.id,
                      email: `cliente${c.id}@bookmydemo.es`,
                      UserData: {
                        name: c.nombre,
                        phone: `+34 600 000 ${c.id}`,
                      },
                      _count: { Appointment: 3 },
                    }));
                  return suyos.length ? Promise.resolve(suyos) : antes(q);
                },
              );
              return datos;
            }

            it.each([
              [[DON_JOHNSON, MARY_JOHNSON], ['Don Johnson']],
              [[MARY_JOHNSON], []],
            ] as const)(
              'R11C-3 · «Book Don Johnson a haircut…» y el modelo busca «Don Johnson», con la cartera %j: salen %j',
              async (cartera, salen) => {
                const m = montar({
                  datos: conCartera(demo(), [...cartera]),
                  agenda: agendaDel12(),
                });
                m.openai.chat
                  .mockResolvedValueOnce(
                    pide('buscar_cliente', { texto: 'Don Johnson' }),
                  )
                  .mockResolvedValue(texto('Ok.'));

                await escribe(
                  m,
                  'Book Don Johnson a haircut on Tuesday 12 January at 10',
                  memoriaNegocioVacia(),
                  undefined,
                  { sesion: DUENO },
                );

                const vistos = loQueVioElModelo(m) as Array<{
                  clientes?: Array<{ nombre: string }>;
                }>;
                expect((vistos[0].clientes ?? []).map((c) => c.nombre)).toEqual(
                  [...salen],
                );
              },
            );

            it('R11C-3 · «Resérvale a Don Vidal…» sin nadie que se llame así: se busca por «Vidal» (en español «Don» es el tratamiento)', async () => {
              const PEDRO_VIDAL = { id: 162, nombre: 'Pedro Vidal' };
              const m = montar({
                datos: conCartera(demo(), [PEDRO_VIDAL]),
                agenda: agendaDel12(),
              });
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('buscar_cliente', { texto: 'Don Vidal' }),
                )
                .mockResolvedValue(texto('Vale.'));

              await escribe(
                m,
                'Resérvale a Don Vidal un corte el martes 12 de enero a las 10',
                memoriaNegocioVacia(),
                undefined,
                { sesion: DUENO },
              );

              const vistos = loQueVioElModelo(m) as Array<{
                clientes?: Array<{ nombre: string }>;
              }>;
              expect((vistos[0].clientes ?? []).map((c) => c.nombre)).toEqual([
                'Pedro Vidal',
              ]);
            });
            /* Segunda revisión de la ronda 11 (REV-F-1): las palabras del
               cliente solo dejan de contar donde se dice su nombre. Con
               «Jordi Mas», el «más» de «una hora más» sí pide otra cosa. */
            it.each([
              ['Ese hueco es para Jordi Mas, una hora más', JORDI_MAS],
              ['Ese hueco es para Jordi Ortega, una hora más', JORDI_ORTEGA],
            ] as const)(
              'REV-F-1 · tras tocar el corte de Marco, «%s» pide otra cosa: no se fuerza el que tocó',
              async (mensaje, quien) => {
                const sesion = DUENO;
                const antes = await quienEstaLibre(sesion);
                const tocado = await tocaElDeMarco(sesion, antes);
                const m = montar({
                  datos: conJordis(demo()),
                  agenda: agendaDel12(),
                  historial: tocado.historial,
                });
                comoElModelo(m, quien.nombre, quien.nombre);

                await escribe(
                  m,
                  mensaje,
                  tocado.tras as unknown as Prisma.JsonValue,
                  undefined,
                  { sesion, turnos: 2 },
                );

                expect(laPropuesta(m)).not.toEqual(EL_QUE_TOCO);
                expect(m.acciones.reservar).not.toHaveBeenCalled();
              },
            );

            it('REV-F-1 · tras tocar el corte de Marco, «Es para el Sr. Mas» solo dice para quién es: se prepara el corte que tocó', async () => {
              const sesion = DUENO;
              const antes = await quienEstaLibre(sesion);
              const tocado = await tocaElDeMarco(sesion, antes);
              const m = montar({
                datos: conJordis(demo()),
                agenda: agendaDel12(),
                historial: tocado.historial,
              });
              comoElModelo(m, JORDI_MAS.nombre, JORDI_MAS.nombre);

              await escribe(
                m,
                'Es para el Sr. Mas',
                tocado.tras as unknown as Prisma.JsonValue,
                undefined,
                { sesion, turnos: 2 },
              );

              expect(laPropuesta(m)).toEqual(EL_QUE_TOCO);
              expect(memoriaFinal(m).propuesta?.clienteId).toBe(JORDI_MAS.id);
            });

            /* REV-F-2 (alto): sin el tratamiento, «la Sra. Soto» encontraba
               a David Soto como el único y se le preparaba la reserva. El
               tratamiento dice el sexo: alguien del otro no sale. */
            it('REV-F-2 · tras tocar el corte de Marco, «Es para la Sra. Soto» con solo David Soto en la cartera: no se prepara para David Soto', async () => {
              const DAVID_SOTO = { id: 170, nombre: 'David Soto' };
              const sesion = DUENO;
              const antes = await quienEstaLibre(sesion);
              const tocado = await tocaElDeMarco(sesion, antes);
              const m = montar({
                datos: conCartera(demo(), [DAVID_SOTO]),
                agenda: agendaDel12(),
                historial: tocado.historial,
              });
              comoElModelo(m, 'la Sra. Soto', DAVID_SOTO.nombre);

              await escribe(
                m,
                'Es para la Sra. Soto',
                tocado.tras as unknown as Prisma.JsonValue,
                undefined,
                { sesion, turnos: 2 },
              );

              const vistos = loQueVioElModelo(m) as Array<{
                clientes?: Array<{ nombre: string }>;
              }>;
              expect(
                (vistos[0].clientes ?? []).map((c) => c.nombre),
              ).not.toContain(DAVID_SOTO.nombre);
              expect(memoriaFinal(m).propuesta?.clienteId).not.toBe(
                DAVID_SOTO.id,
              );
            });

            /* REV-F-3: «Dr», «Dra» o «Sra» sin punto están dentro de Pedro,
               Sandra o Israel. Tal cual solo vale quien lleva el tratamiento
               en el nombre; si no, se busca por el apellido, sin nadie del
               otro sexo. */
            it.each([
              [
                'Dr Ortiz',
                [
                  { id: 171, nombre: 'Pedro Ortiz' },
                  { id: 172, nombre: 'Luis Ortiz' },
                ],
                ['Luis Ortiz', 'Pedro Ortiz'],
              ],
              [
                'Dra Soto',
                [
                  { id: 173, nombre: 'Sandra Soto' },
                  { id: 174, nombre: 'Marta Soto' },
                ],
                ['Marta Soto', 'Sandra Soto'],
              ],
              [
                'la Sra Soto',
                [
                  { id: 175, nombre: 'Pedro Soto' },
                  { id: 176, nombre: 'Marta Soto' },
                ],
                ['Marta Soto'],
              ],
            ] as const)(
              'REV-F-3 · el modelo busca «%s» con la cartera %j: salen %j',
              async (buscado, cartera, salen) => {
                const m = montar({
                  datos: conCartera(demo(), [...cartera]),
                  agenda: agendaDel12(),
                });
                m.openai.chat
                  .mockResolvedValueOnce(
                    pide('buscar_cliente', { texto: buscado }),
                  )
                  .mockResolvedValue(texto('Vale.'));

                await escribe(
                  m,
                  `Resérvale a ${buscado} un corte el martes 12 de enero a las 10`,
                  memoriaNegocioVacia(),
                  undefined,
                  { sesion: DUENO },
                );

                const vistos = loQueVioElModelo(m) as Array<{
                  clientes?: Array<{ nombre: string }>;
                }>;
                expect(
                  (vistos[0].clientes ?? []).map((c) => c.nombre).sort(),
                ).toEqual([...salen]);
              },
            );

            /* REV-G-1: sin el tratamiento quedaba el apellido, y «Fernandez»
               o «Ruiz» se tomaban por Lucia Fernandez o Marco Ruiz, del
               equipo. Lo del equipo se mira con el texto tal cual. */
            it.each([
              [
                'Resérvale a la Sra. Fernandez un corte el martes 12 de enero a las 10',
                'Sra. Fernandez',
                DUENO,
              ],
              [
                'Resérvale al Sr. Ruiz un corte el martes 12 de enero a las 10',
                'Sr. Ruiz',
                DUENO,
              ],
              [
                'Resérvale al Sr. Ruiz un corte el martes 12 de enero a las 10',
                'Sr. Ruiz',
                ADMIN_CENTRO,
              ],
              [
                'Book Mrs Fernandez a haircut on Tuesday 12 January at 10',
                'Mrs Fernandez',
                DUENO_EN,
              ],
            ] as const)(
              'REV-G-1 · «%s», el modelo busca «%s», sin nadie así en la cartera: no se toma por alguien del equipo',
              async (mensaje, buscado, sesion) => {
                const m = montar({ datos: demo(), agenda: agendaDel12() });
                m.openai.chat
                  .mockResolvedValueOnce(
                    pide('buscar_cliente', { texto: buscado }),
                  )
                  .mockResolvedValue(texto('Ok.'));

                await escribe(m, mensaje, memoriaNegocioVacia(), undefined, {
                  sesion,
                });

                const vio = JSON.stringify(loQueVioElModelo(m));
                expect(vio).not.toContain('no es un cliente: es de tu equipo');
                expect(vio).toContain('No hay ningún cliente así');
              },
            );
            /* Tercera revisión de la ronda 11 (REV-H-3, REV-I-1): el
               apellido del cliente también se dice solo («Mas»), tras «de»
               («a nombre de Mas») o tras «cliente». */
            it.each([
              ['Mas'],
              ['Ponlo a nombre de Mas'],
              ['Es a nombre de Mas'],
              ['Es para mi cliente Mas'],
              ['Es para Jordi Mas'],
            ] as const)(
              'REV-H-3 · tras tocar el corte de Marco, «%s» con Jordi Mas: se prepara el corte que tocó',
              async (mensaje) => {
                const sesion = DUENO;
                const antes = await quienEstaLibre(sesion);
                const tocado = await tocaElDeMarco(sesion, antes);
                const m = montar({
                  datos: conJordis(demo()),
                  agenda: agendaDel12(),
                  historial: tocado.historial,
                });
                comoElModelo(m, JORDI_MAS.nombre, JORDI_MAS.nombre);

                await escribe(
                  m,
                  mensaje,
                  tocado.tras as unknown as Prisma.JsonValue,
                  undefined,
                  { sesion, turnos: 2 },
                );

                expect(laPropuesta(m)).toEqual(EL_QUE_TOCO);
                expect(memoriaFinal(m).propuesta?.clienteId).toBe(JORDI_MAS.id);
              },
            );

            /* REV-H-5 (alto): sin nadie de su sexo, David Soto volvía como
               «parecido» de «la Sra. Soto» y se le preparaba el hueco. Los
               parecidos tampoco son del otro sexo. */
            it('REV-H-5 · tras tocar el corte de Marco, «Es para la Sra. Soto» con David Soto solo como parecido: no se prepara para él', async () => {
              const DAVID_SOTO = { id: 170, nombre: 'David Soto' };
              const sesion = DUENO;
              const antes = await quienEstaLibre(sesion);
              const tocado = await tocaElDeMarco(sesion, antes);
              const m = montar({
                datos: conUnClienteConTilde(
                  conCartera(demo(), [DAVID_SOTO]),
                  DAVID_SOTO,
                ),
                agenda: agendaDel12(),
                historial: tocado.historial,
              });
              comoElModelo(m, 'la Sra. Soto', DAVID_SOTO.nombre);

              await escribe(
                m,
                'Es para la Sra. Soto',
                tocado.tras as unknown as Prisma.JsonValue,
                undefined,
                { sesion, turnos: 2 },
              );

              expect(JSON.stringify(loQueVioElModelo(m))).not.toContain(
                DAVID_SOTO.nombre,
              );
              expect(memoriaFinal(m).propuesta?.clienteId).not.toBe(
                DAVID_SOTO.id,
              );
            });

            /* REV-H-1: con el tratamiento y su nombre de pila, sigue siendo
               del equipo («el Dr. Marco Ruiz»). */
            it.each([
              [
                'Busca huecos con el Dr. Marco Ruiz para un corte el martes 12 de enero',
                'el Dr. Marco Ruiz',
                DUENO,
              ],
              [
                'Busca huecos con D. Marco Ruiz para un corte el martes 12 de enero',
                'D. Marco Ruiz',
                DUENO,
              ],
              [
                'Busca huecos con la Sra. Lucia Fernandez para un corte el martes 12 de enero',
                'la Sra. Lucia Fernandez',
                DUENO,
              ],
              [
                'Find slots with Mrs Lucia Fernandez for a haircut on Tuesday 12 January',
                'Mrs Lucia Fernandez',
                DUENO_EN,
              ],
              [
                'Busca huecos con Marco Ruiz para un corte el martes 12 de enero',
                'Marco Ruiz',
                DUENO,
              ],
            ] as const)(
              'REV-H-1 · «%s», el modelo busca «%s»: es de su equipo, sin el alta',
              async (mensaje, buscado, sesion) => {
                const m = montar({ datos: demo(), agenda: agendaDel12() });
                m.openai.chat
                  .mockResolvedValueOnce(
                    pide('buscar_cliente', { texto: buscado }),
                  )
                  .mockResolvedValue(texto('Ok.'));

                await escribe(m, mensaje, memoriaNegocioVacia(), undefined, {
                  sesion,
                });

                const vio = JSON.stringify(loQueVioElModelo(m));
                expect(vio).toContain('no es un cliente: es de tu equipo');
                expect(vio).not.toContain('No hay ningún cliente así');
              },
            );

            /* REV-H-2: el sexo se miraba en las ocho primeras filas: ocho
               García mujeres escondían a Pedro García («el Sr. Garcia») y se
               decía que no había nadie. */
            it('REV-H-2 · «al Sr. Garcia» con ocho Garcia mujeres antes que Pedro Garcia: sale Pedro Garcia', async () => {
              const GARCIAS = [
                'Alba',
                'Alicia',
                'Ana',
                'Andrea',
                'Carmen',
                'Elena',
                'Laura',
                'Lucia',
                'Pedro',
              ].map((n, i) => ({ id: 180 + i, nombre: `${n} Garcia` }));
              const datos = conCartera(demo(), GARCIAS);
              const sinTope =
                datos.users.findMany.getMockImplementation() as (q: {
                  where: unknown;
                  take?: number;
                }) => Promise<Array<{ UserData: { name: string } }>>;
              datos.users.findMany.mockImplementation(
                async (q: { where: unknown; take?: number }) =>
                  (await sinTope(q))
                    .slice()
                    .sort((x, y) =>
                      x.UserData.name.localeCompare(y.UserData.name),
                    )
                    .slice(0, q.take ?? 100),
              );
              const m = montar({ datos, agenda: agendaDel12() });
              m.openai.chat
                .mockResolvedValueOnce(
                  pide('buscar_cliente', { texto: 'el Sr. Garcia' }),
                )
                .mockResolvedValue(texto('Vale.'));

              await escribe(
                m,
                'Resérvale al Sr. Garcia un corte el martes 12 de enero a las 10',
                memoriaNegocioVacia(),
                undefined,
                { sesion: DUENO },
              );

              const vistos = loQueVioElModelo(m) as Array<{
                clientes?: Array<{ nombre: string }>;
              }>;
              expect((vistos[0].clientes ?? []).map((c) => c.nombre)).toEqual([
                'Pedro Garcia',
              ]);
            });
          });
        });
      });
    });
  });
});

/* Revisión de la octava ronda (R6B-4): la reserva de Ana López (p5) sigue
   pendiente, con su tarjeta en la respuesta anterior, y el modelo busca a
   Marta Reyes una y otra vez hasta el corte de las vueltas. */
describe('revisión R6B-4 · el turno cortado con una propuesta de antes todavía pendiente', () => {
  const MARTA_EN_LA_BASE = {
    id: 38,
    email: 'marta.reyes@example.com',
    UserData: { name: 'Marta Reyes', phone: '+34 600 000 338' },
    _count: { Appointment: 2 },
  };
  const RESUMEN_P5 = {
    tipo: 'resumen',
    propuesta: 'p5',
    fecha: 'miércoles, 23 de diciembre',
    sede: 'Centro',
    direccion: 'Calle Mayor 1',
    lineas: [
      {
        hora: '10:00',
        servicio: 'Corte',
        profesional: 'Lucía',
        precio: '25 €',
      },
    ],
    total: '25 €',
    pago: 'En el local',
    prueba: false,
    cliente: ANA,
  };

  it.each([
    [
      'es',
      'y busca a Marta Reyes',
      'Esto me está llevando demasiado tiempo, así que paro aquí. He encontrado a Marta Reyes. La reserva de Ana López sigue pendiente de tu confirmación. Si falta algo de lo que me pediste, escríbeme y sigo.',
    ],
    [
      'en',
      'and look up Marta Reyes',
      "This is taking me too long, so I'm stopping here. I found Marta Reyes. The booking for Ana López is still waiting for your confirmation. If anything you asked for is missing, write to me and I'll carry on.",
    ],
  ])(
    '(%s) «%s» hasta el corte: no dice que no hay nada que confirmar, nombra la reserva de Ana y la deja pendiente',
    async (_idioma, dijo, esperado) => {
      const h2 = hueco('h2', '2026-12-23', '10:00', { clienteId: 40 });
      const ctx: MemoriaNegocio = {
        ...memoriaNegocioVacia(),
        contador: 5,
        clientes: [cliente('k1', ANA)],
        clienteFoco: 40,
        huecos: [h2],
        propuesta: reserva('p5', ANA, h2),
      };
      const datos = datosBase();
      datos.users.findMany.mockResolvedValue([MARTA_EN_LA_BASE]);
      const m = montar({
        datos,
        historial: [
          {
            rol: 'assistant',
            texto:
              'He preparado la reserva de Corte para Ana López, mañana a las 10:00 con Lucía en Centro. ¿La confirmo? (o pulsa Confirmar)',
            tarjetas: [RESUMEN_P5],
          },
          {
            rol: 'user',
            texto: 'Reserva a Ana un corte mañana a las 10 con Lucía',
            tarjetas: null,
          },
        ],
      });
      m.openai.chat.mockResolvedValue(
        pide('buscar_cliente', { texto: 'Marta Reyes' }),
      );

      const r = await escribe(m, dijo, ctx);

      expect(m.openai.chat).toHaveBeenCalledTimes(8);
      expect(r.mensaje.texto).toBe(esperado);
      expect(memoriaFinal(m).propuesta?.ref).toBe('p5');
      expect(m.acciones.reservar).not.toHaveBeenCalled();
    },
  );
});
