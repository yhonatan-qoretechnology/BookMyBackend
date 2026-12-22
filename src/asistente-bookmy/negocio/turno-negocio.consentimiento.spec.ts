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
   El turno con las piezas de verdad
   ------------------------------------------------------------
   La otra spec del turno simula la puerta del «sí» y el filtro
   de afirmaciones. Aquí van los de verdad (esSoloUnSiNegocio y
   afirmacionNegocioSinRespaldo), con el ejecutor de verdad
   (HerramientasNegocioService). Solo se simulan la base de
   datos, el modelo y lo que escribe (AccionesNegocioService):
   se mira si la reserva llega a hacerse o no.
============================================================ */
import { Logger } from '@nestjs/common';
import { AsistenteBookmyConfig, Prisma, Role } from '@prisma/client';
import {
  LlmChatResult,
  LlmProvider,
} from '../../assistant/providers/llm-provider.interface';
import { SesionNegocio, TarjetaNegocio } from './asistente-negocio.tipos';
import { HerramientasNegocioService } from './herramientas-negocio.service';
import {
  HuecoNegocio,
  MemoriaNegocio,
  memoriaNegocioVacia,
  PropuestaNegocio,
} from './memoria-negocio';
import { TurnoNegocioService } from './turno-negocio.service';

const AHORA = new Date('2026-12-22T09:00:00.000Z');
const CONV = '6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f';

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

/** El hueco de mañana a las 10:00 con Lucía (Madrid, UTC+1). */
const HUECO: HuecoNegocio = {
  ref: 'h2',
  sedeId: 3,
  sede: 'Centro',
  dia: '2026-12-23',
  hora: '10:00',
  profesionalId: 21,
  profesional: 'Lucía',
  citaId: null,
  tramo: {
    servicioId: 11,
    servicio: 'Corte',
    profesionalId: 21,
    profesional: 'Lucía',
    inicio: '2026-12-23T09:00:00.000Z',
    fin: '2026-12-23T09:45:00.000Z',
    duracion: 45,
    importe: 25,
    moneda: 'EUR',
  },
};

/** La reserva de Ana, enseñada en el turno 2 con su tarjeta. */
const PROPUESTA: PropuestaNegocio = {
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
    dia: HUECO.dia,
    hora: HUECO.hora,
    tramo: HUECO.tramo,
    notas: null,
  },
};

/** La memoria tal como quedó al enseñar la propuesta (y como vuelve en JSON). */
function memoriaConPropuesta(): Prisma.JsonValue {
  const ctx: MemoriaNegocio = {
    ...memoriaNegocioVacia(),
    contador: 3,
    clientes: [{ ref: 'k1', ...ANA, deFuera: false, creadoAqui: false }],
    clienteFoco: 40,
    huecos: [HUECO],
    propuesta: PROPUESTA,
  };
  return JSON.parse(JSON.stringify(ctx)) as Prisma.JsonValue;
}

const RESUMEN = {
  tipo: 'resumen',
  propuesta: 'p3',
  fecha: 'miércoles, 23 de diciembre',
  sede: 'Centro',
  direccion: 'Calle Mayor 1',
  lineas: [
    { hora: '10:00', servicio: 'Corte', profesional: 'Lucía', precio: '25 €' },
  ],
  total: '25 €',
  pago: 'En el local',
  prueba: false,
  cliente: ANA,
} as unknown as TarjetaNegocio;

/** La historia que devuelve la base de datos: del más nuevo al más viejo. */
const HISTORIAL = [
  {
    rol: 'assistant',
    texto:
      'Te propongo el corte de Ana López mañana a las 10:00 con Lucía. ¿Lo confirmo?',
    tarjetas: [RESUMEN] as unknown,
  },
  {
    rol: 'user',
    texto: 'Reserva a Ana un corte mañana a las 10 con Lucía',
    tarjetas: null as unknown,
  },
];

/** Una respuesta del modelo con texto y sin herramientas. */
const texto = (content: string): LlmChatResult => ({
  content,
  finishReason: 'stop',
  model: 'gpt-4.1-mini',
  usage: { entrada: 100, salida: 20 },
});

/** El modelo pide confirmar la propuesta. */
const pideConfirmar = (): LlmChatResult => ({
  content: null,
  toolCalls: [
    {
      id: 't1',
      type: 'function',
      function: { name: 'confirmar', arguments: '{"ref":"p3"}' },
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

function montar() {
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
      findMany: jest.fn().mockResolvedValue(HISTORIAL),
    },
    $transaction: jest.fn((ops: Array<Promise<unknown>>) => Promise.all(ops)),
  };
  const config = {
    proveedor: jest.fn(() => ({ nombre: 'openai', claveConfigurada: true })),
    modeloElegido: jest.fn(() => 'gpt-4.1-mini'),
  };
  /* Lo único que escribe: aquí se ve si la reserva se hace. */
  const acciones = {
    clienteAccesible: jest.fn().mockResolvedValue(true),
    usuarioExistente: jest.fn().mockResolvedValue(null),
    reservar: jest.fn().mockResolvedValue({ ok: true, citaId: 900 }),
    cancelar: jest.fn().mockResolvedValue({ ok: true }),
    mover: jest.fn().mockResolvedValue({ ok: true }),
    darDeAlta: jest.fn(),
  };
  const herramientas = new HerramientasNegocioService(
    {} as never,
    { buscarHuecos: jest.fn() } as never,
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
  return { prisma, acciones, openai, servicio };
}

type Montaje = ReturnType<typeof montar>;

function escribe(
  m: Montaje,
  textoDelDueno: string,
  conv: { turnos?: number; contexto?: Prisma.JsonValue } = {},
) {
  return m.servicio.responder({
    sesion: SESION,
    conversacion: {
      id: CONV,
      turnos: conv.turnos ?? 2,
      contexto: conv.contexto ?? memoriaConPropuesta(),
      nueva: false,
    },
    dto: { texto: textoDelDueno },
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

describe('turno del negocio con la puerta del «sí» de verdad', () => {
  it.each(['sí, para Ana', 'sí', 'Sí, resérvaselo a Ana López', 'confírmalo'])(
    '«%s» tras la tarjeta de Ana: confirma y reserva',
    async (dice) => {
      const m = montar();
      const hecho =
        'Hecho: le he reservado a Ana López el corte de mañana a las 10:00 con Lucía.';
      m.openai.chat
        .mockResolvedValueOnce(pideConfirmar())
        .mockResolvedValueOnce(texto(hecho));

      const r = await escribe(m, dice);

      /* La primera llamada tiene que usar confirmar. */
      expect(m.openai.chat.mock.calls[0][3]).toEqual(
        expect.objectContaining({ herramientaObligatoria: 'confirmar' }),
      );
      /* La reserva se hace una vez, a nombre de Ana y con la sesión del dueño. */
      expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
      expect(m.acciones.reservar).toHaveBeenCalledWith({
        sesion: SESION,
        conversacionId: CONV,
        propuesta: expect.objectContaining({
          ref: 'p3',
          clienteId: 40,
        }) as unknown,
      });
      expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['confirmada']);
      /* El filtro de verdad deja pasar lo que sí está hecho. */
      expect(r.mensaje.texto).toBe(hecho);
      const ctx = memoriaFinal(m);
      expect(ctx.propuesta).toBeNull();
      expect(ctx.ultimaEjecutada?.ref).toBe('p3');
      expect(ctx.enCurso).toBeNull();
    },
  );

  it.each([
    'sí, pero para Marta',
    'sí, a las 11',
    'sí y otra para mañana',
    'ok, gracias',
    'no',
    'espera',
  ])(
    '«%s» no es un «sí» a la propuesta: aunque el modelo llame a confirmar, no reserva',
    async (dice) => {
      const m = montar();
      const pregunta =
        '¿Qué quieres cambiar de la reserva de Ana López? Dímelo y la preparo de nuevo.';
      m.openai.chat
        .mockResolvedValueOnce(pideConfirmar())
        .mockResolvedValueOnce(texto(pregunta));

      const r = await escribe(m, dice);

      expect(
        m.openai.chat.mock.calls[0][3]?.herramientaObligatoria,
      ).toBeUndefined();
      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(m.acciones.clienteAccesible).not.toHaveBeenCalled();
      expect(auditoria(m)).toContainEqual({
        herramienta: 'confirmar',
        resumen: 'confirmar p3: bloqueado (sin un «sí» claro)',
      });
      expect(r.mensaje.texto).toBe(pregunta);
      expect(r.mensaje.tarjetas).toEqual([]);
      /* La propuesta sigue pendiente para el botón o un «sí» claro. */
      const ctx = memoriaFinal(m);
      expect(ctx.propuesta?.ref).toBe('p3');
      expect(ctx.ultimaEjecutada).toBeNull();
    },
  );

  it('«sí, pero para Marta» y el modelo insiste en que está hecho: el filtro de verdad lo cambia por el texto fijo', async () => {
    const m = montar();
    const falso =
      'Listo, le he reservado la cita a Marta para mañana a las 10.';
    m.openai.chat
      .mockResolvedValueOnce(pideConfirmar())
      .mockResolvedValueOnce(texto(falso))
      .mockResolvedValueOnce(texto(falso));

    const r = await escribe(m, 'sí, pero para Marta');

    expect(m.acciones.reservar).not.toHaveBeenCalled();
    /* Una revisión (una llamada más) y luego el texto fijo, sin el modelo. */
    expect(m.openai.chat).toHaveBeenCalledTimes(3);
    const revisiones = auditoria(m).filter((u) => u.herramienta === 'revisión');
    expect(revisiones).toHaveLength(2);
    expect(r.mensaje.texto).not.toBe(falso);
    expect(r.mensaje.texto).toBeTruthy();
    expect(memoriaFinal(m).propuesta?.ref).toBe('p3');
  });
});

describe('vuelve a pedir el «sí» con su tarjeta (puerta y filtro de verdad)', () => {
  const hecho =
    'Hecho: le he reservado a Ana López el corte de mañana a las 10:00 con Lucía.';

  /** El turno siguiente: la respuesta de antes es la más nueva de la historia. */
  const despuesDe = (
    respuesta: { texto: string | null; tarjetas: TarjetaNegocio[] },
    dijo: string,
  ) => [
    { rol: 'assistant', texto: respuesta.texto, tarjetas: respuesta.tarjetas },
    { rol: 'user', texto: dijo, tarjetas: null },
    ...HISTORIAL,
  ];

  it('«ok, gracias» y el modelo vuelve a pedir el «sí» sin tarjeta: vuelve la tarjeta, y el «sí» de después reserva', async () => {
    const m = montar();
    m.openai.chat.mockResolvedValueOnce(
      texto('¡De nada! ¿Confirmas la reserva de Ana López?'),
    );

    const r1 = await escribe(m, 'ok, gracias');

    expect(m.acciones.reservar).not.toHaveBeenCalled();
    expect(r1.mensaje.tarjetas).toEqual([RESUMEN]);
    expect(r1.mensaje.texto).toBe(
      'Aquí tienes otra vez la reserva para Ana López, mañana a las 10:00. ¿La confirmo?',
    );
    expect(auditoria(m)).toContainEqual({
      herramienta: 'revisión',
      resumen: 'pedía el «sí» sin su tarjeta: pregunta fija con ella',
    });
    expect(memoriaFinal(m).propuesta?.ref).toBe('p3');

    /* El «sí» del turno siguiente ya va justo después de la tarjeta. */
    const m2 = montar();
    m2.prisma.asistenteMensaje.findMany.mockResolvedValue(
      despuesDe(r1.mensaje, 'ok, gracias'),
    );
    m2.openai.chat
      .mockResolvedValueOnce(pideConfirmar())
      .mockResolvedValueOnce(texto(hecho));

    const r2 = await escribe(m2, 'sí', {
      turnos: 3,
      contexto: JSON.parse(JSON.stringify(memoriaFinal(m))) as Prisma.JsonValue,
    });

    expect(m2.openai.chat.mock.calls[0][3]).toEqual(
      expect.objectContaining({ herramientaObligatoria: 'confirmar' }),
    );
    expect(m2.acciones.reservar).toHaveBeenCalledTimes(1);
    expect(r2.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['confirmada']);
    expect(r2.mensaje.texto).toBe(hecho);
  });

  it('un «sí» que no vale porque la respuesta de antes no traía la tarjeta: no reserva, pero la tarjeta vuelve', async () => {
    const m = montar();
    m.prisma.asistenteMensaje.findMany.mockResolvedValue(
      despuesDe(
        {
          texto: '¡De nada! ¿Confirmas la reserva de Ana López?',
          tarjetas: [],
        },
        'ok, gracias',
      ),
    );
    m.openai.chat
      .mockResolvedValueOnce(pideConfirmar())
      .mockResolvedValueOnce(
        texto('Para reservar, dime «sí» o pulsa Confirmar en la tarjeta.'),
      );

    const r = await escribe(m, 'sí', { turnos: 3 });

    expect(m.acciones.reservar).not.toHaveBeenCalled();
    expect(auditoria(m)).toContainEqual({
      herramienta: 'confirmar',
      resumen: 'confirmar p3: bloqueado (sin un «sí» claro)',
    });
    expect(r.mensaje.tarjetas).toEqual([RESUMEN]);
    expect(memoriaFinal(m).propuesta?.ref).toBe('p3');
  });
});

describe('lo ya hecho en un mensaje anterior no respalda lo de ahora (filtro de verdad)', () => {
  /** La reserva de Ana ya se hizo en el turno 2 (p3); no queda propuesta. */
  const CONFIRMADA = {
    tipo: 'confirmada',
    citas: [
      { id: 900, servicio: 'Corte', profesional: 'Lucía', hora: '10:00' },
    ],
    sede: 'Centro',
    direccion: 'Calle Mayor 1',
    fecha: 'miércoles, 23 de diciembre',
    total: '25 €',
    pago: 'En el local',
    recordatorio: null,
    cliente: ANA,
  } as unknown as TarjetaNegocio;
  const yaHecha = (): Prisma.JsonValue => {
    const ctx = JSON.parse(
      JSON.stringify(memoriaConPropuesta()),
    ) as MemoriaNegocio;
    ctx.propuesta = null;
    ctx.ultimaEjecutada = {
      ref: 'p3',
      tipo: 'RESERVA',
      turno: 3,
      clienteNombre: 'Ana López',
      tarjeta: CONFIRMADA,
    };
    return JSON.parse(JSON.stringify(ctx)) as Prisma.JsonValue;
  };

  it('el modelo confirma otra vez p3 y dice que ha reservado otra cita: el filtro lo para', async () => {
    const m = montar();
    const falso = 'Le he reservado a Ana otra cita para el lunes a las 12.';
    m.openai.chat
      .mockResolvedValueOnce(pideConfirmar())
      .mockResolvedValue(texto(falso));

    const r = await escribe(m, 'Resérvale otra a Ana el lunes a las 12', {
      turnos: 4,
      contexto: yaHecha(),
    });

    expect(m.acciones.reservar).not.toHaveBeenCalled();
    expect(auditoria(m)).toContainEqual({
      herramienta: 'confirmar',
      resumen: 'confirmar p3: ya estaba hecha, no se repite',
    });
    expect(r.mensaje.texto).not.toBe(falso);
    expect(r.mensaje.texto).toContain('no he reservado nada');
    /* La tarjeta de lo de antes se sigue viendo. */
    expect(r.mensaje.tarjetas).toEqual([CONFIRMADA]);
  });
});
