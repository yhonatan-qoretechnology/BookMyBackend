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
  const servicio = new TurnoNegocioService(
    prisma as never,
    config as never,
    herramientas,
    anthropic as never,
    openai as never,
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
) {
  return m.servicio.responder({
    sesion: SESION,
    conversacion: {
      id: CONV,
      turnos: 2,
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
