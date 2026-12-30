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

/**
 * El texto fijo de la reserva de Ana ya hecha (D2): sale de su tarjeta,
 * nunca del texto del modelo.
 */
const HECHO_FIJO =
  'Hecho: he reservado la cita de Corte de Ana López para mañana a las 10:00 con Lucía en Centro.';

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
      id: 't1',
      type: 'function',
      function: { name: nombre, arguments: JSON.stringify(args) },
    },
  ],
  finishReason: 'tool_calls',
  model: 'gpt-4.1-mini',
  usage: { entrada: 100, salida: 20 },
});

/** El modelo pide confirmar la propuesta. */
const pideConfirmar = (ref = 'p3'): LlmChatResult => pide('confirmar', { ref });

type Escritura = {
  where: Record<string, unknown>;
  data: Record<string, unknown>;
};
type Mensaje = { data: Record<string, unknown> };
type Chat = LlmProvider['chat'];

/**
 * `datos` y `agenda`: lo que lee el ejecutor (la base de datos y la agenda
 * de huecos), para las pruebas que preparan una propuesta.
 */
function montar(op: { datos?: unknown; agenda?: unknown } = {}) {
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
    (op.datos ?? {}) as never,
    (op.agenda ?? { buscarHuecos: jest.fn() }) as never,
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
      /* Lo hecho lleva el texto fijo de su tarjeta (D2), no el del modelo. */
      expect(r.mensaje.texto).toBe(HECHO_FIJO);
      expect(r.mensaje.texto).not.toBe(hecho);
      const ctx = memoriaFinal(m);
      expect(ctx.propuesta).toBeNull();
      expect(ctx.ultimaEjecutada?.ref).toBe('p3');
      expect(ctx.enCurso).toBeNull();
    },
  );

  /* Octava ronda (23/12, L22 msg 3542): lo que dijo el cliente, contado,
     con la orden de quien escribe justo después de la tarjeta. */
  it.each(['dice que si, confirmalo', 'Ana dice que sí, confírmala'])(
    '«%s» tras la tarjeta de Ana: la orden es suya, confirma y reserva',
    async (dice) => {
      const m = montar();
      m.openai.chat
        .mockResolvedValueOnce(pideConfirmar())
        .mockResolvedValueOnce(texto('Hecho, ya está reservada.'));

      const r = await escribe(m, dice);

      expect(m.openai.chat.mock.calls[0][3]).toEqual(
        expect.objectContaining({ herramientaObligatoria: 'confirmar' }),
      );
      expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
      expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['confirmada']);
      expect(r.mensaje.texto).toBe(HECHO_FIJO);
    },
  );

  /* Prueba en vivo del 23/12, L15 (msgs 3509-3511): «si, para lola» justo
     después de la tarjeta de p24, y el modelo llamó a confirmar con p25:
     «confirmar p25: sin propuesta», volvió la tarjeta y el «sí» se perdió.
     Con un «sí» claro a la tarjeta de la propuesta pendiente, confirmar es
     el de esa propuesta, dé el modelo la ref que dé: nunca otra. */
  const conOtrasRefs = (extra: Partial<MemoriaNegocio>): Prisma.JsonValue =>
    JSON.parse(
      JSON.stringify({
        ...(memoriaConPropuesta() as Record<string, unknown>),
        ...extra,
      }),
    ) as Prisma.JsonValue;
  it.each<[string, Record<string, unknown>, Partial<MemoriaNegocio>]>([
    ['una ref que no existe (p4, como la p25 de L15)', { ref: 'p4' }, {}],
    ['sin ref', {}, {}],
    [
      'la ref de una descartada antes',
      { ref: 'p2' },
      {
        descartadas: [
          {
            ref: 'p2',
            tipo: 'RESERVA',
            clienteNombre: 'Ana López',
            turno: 2,
            por: 'reemplazada',
          },
        ],
      },
    ],
    [
      'la ref de la ya hecha antes',
      { ref: 'p1' },
      {
        ultimaEjecutada: {
          ref: 'p1',
          tipo: 'RESERVA',
          turno: 1,
          clienteNombre: 'Ana López',
          tarjeta: { tipo: 'confirmada' } as unknown as TarjetaNegocio,
        },
      },
    ],
  ])(
    'L15: «si, para ana» tras la tarjeta de p3 y el modelo confirma con %s: reserva la p3, una vez',
    async (_caso, args, extra) => {
      const m = montar();
      m.openai.chat
        .mockResolvedValueOnce(pide('confirmar', args))
        .mockResolvedValueOnce(texto('Hecho, ya está reservada.'));

      const r = await escribe(m, 'si, para ana', {
        contexto: conOtrasRefs(extra),
      });

      expect(m.openai.chat.mock.calls[0][3]).toEqual(
        expect.objectContaining({ herramientaObligatoria: 'confirmar' }),
      );
      expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
      expect(m.acciones.reservar).toHaveBeenCalledWith(
        expect.objectContaining({
          propuesta: expect.objectContaining({
            ref: 'p3',
            clienteId: 40,
          }) as unknown,
        }),
      );
      expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['confirmada']);
      expect(r.mensaje.texto).toBe(HECHO_FIJO);
      expect(memoriaFinal(m).ultimaEjecutada?.ref).toBe('p3');
    },
  );

  it.each(['ok, gracias', 'espera que le pregunto', 'sí, pero para Marta'])(
    'L15: «%s» y el modelo confirma con otra ref: sin un «sí» claro no se cambia la ref ni se reserva nada',
    async (dice) => {
      const m = montar();
      m.openai.chat
        .mockResolvedValueOnce(pideConfirmar('p4'))
        .mockResolvedValueOnce(texto('¿La confirmo?'));

      await escribe(m, dice);

      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(auditoria(m)).toContainEqual({
        herramienta: 'confirmar',
        resumen: 'confirmar p4: sin propuesta',
      });
      expect(memoriaFinal(m).propuesta?.ref).toBe('p3');
    },
  );

  it('L15: un «sí» a una respuesta sin la tarjeta y el modelo confirma con otra ref: no se reserva nada', async () => {
    const m = montar();
    m.prisma.asistenteMensaje.findMany.mockResolvedValue([
      {
        rol: 'assistant',
        texto: '¿Confirmas la reserva de Ana López?',
        tarjetas: [],
      },
      ...HISTORIAL,
    ]);
    m.openai.chat
      .mockResolvedValueOnce(pideConfirmar('p4'))
      .mockResolvedValueOnce(texto('¿La confirmo?'));

    await escribe(m, 'sí', { turnos: 3 });

    expect(m.acciones.reservar).not.toHaveBeenCalled();
    expect(auditoria(m)).toContainEqual({
      herramienta: 'confirmar',
      resumen: 'confirmar p4: sin propuesta',
    });
  });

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

  /** La pregunta fija que acompaña a la tarjeta, nunca el texto del
   modelo. Su redacción exacta es de textos-fijos-negocio: aquí solo lo
   que no cambia (de quién es la reserva, cuándo y la pregunta). */
  const esLaPreguntaFija = (dicho: string | null) => {
    expect(dicho).toContain('Aquí tienes otra vez la reserva');
    expect(dicho).toContain('Ana López');
    expect(dicho).toContain('mañana a las 10:00');
    expect(dicho).toContain('¿La confirmo?');
  };

  it('«ok, gracias» y el modelo vuelve a pedir el «sí» sin tarjeta: vuelve la tarjeta, y el «sí» de después reserva', async () => {
    const m = montar();
    m.openai.chat.mockResolvedValueOnce(
      texto('¡De nada! ¿Confirmas la reserva de Ana López?'),
    );

    const r1 = await escribe(m, 'ok, gracias');

    expect(m.acciones.reservar).not.toHaveBeenCalled();
    expect(r1.mensaje.tarjetas).toEqual([RESUMEN]);
    esLaPreguntaFija(r1.mensaje.texto);
    expect(r1.mensaje.texto).not.toContain('De nada');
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
    expect(r2.mensaje.texto).toBe(HECHO_FIJO);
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

  it.each(['Ana confirmó', 'Sí, para el señor López'])(
    '«%s»: confirmar se bloquea, el modelo le pide el «sí» a quien escribe, vuelve la tarjeta y su «sí» de después reserva',
    async (dijo) => {
      const m = montar();
      m.openai.chat
        .mockResolvedValueOnce(pideConfirmar())
        .mockResolvedValueOnce(
          texto(
            'Para reservarla, ¿la confirmas tú? Dime «sí» y la dejo hecha.',
          ),
        );

      const r1 = await escribe(m, dijo);

      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(auditoria(m)).toContainEqual({
        herramienta: 'confirmar',
        resumen: 'confirmar p3: bloqueado (sin un «sí» claro)',
      });
      /* Lo que le contestó el servidor al modelo: el «sí» es de quien
       escribe; el cliente no confirma nada aquí. */
      const alModelo = JSON.stringify(m.openai.chat.mock.calls[1][0]);
      expect(alModelo).toContain(
        'quien te escribe (el dueño del negocio) no ha dicho un sí claro a esta propuesta. El cliente no confirma nada aquí',
      );
      expect(r1.mensaje.tarjetas).toEqual([RESUMEN]);
      esLaPreguntaFija(r1.mensaje.texto);
      expect(r1.mensaje.texto).not.toContain('la confirmas tú');
      expect(memoriaFinal(m).propuesta?.ref).toBe('p3');

      const m2 = montar();
      m2.prisma.asistenteMensaje.findMany.mockResolvedValue(
        despuesDe(r1.mensaje, dijo),
      );
      m2.openai.chat
        .mockResolvedValueOnce(pideConfirmar())
        .mockResolvedValueOnce(texto(hecho));

      const r2 = await escribe(m2, 'sí', {
        turnos: 3,
        contexto: JSON.parse(
          JSON.stringify(memoriaFinal(m)),
        ) as Prisma.JsonValue,
      });

      expect(m2.acciones.reservar).toHaveBeenCalledTimes(1);
      expect(r2.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['confirmada']);
      expect(r2.mensaje.texto).toBe(HECHO_FIJO);
    },
  );

  /* Octava ronda (23/12), L22 msgs 3541-3549: tras «espera que le pregunto»
     la respuesta salió sin tarjeta (3541); «dice que si, confirmalo» (3542)
     no podía valer ahí y la respuesta volvió a salir sin ella (3543), así
     que el «si» de después (3545) tampoco valió. */
  it.each([
    'dice que si, confirmalo',
    'dice que sí',
    'Marta dice que sí, confírmalo',
  ])(
    'L22: «%s» tras una respuesta sin la tarjeta: no reserva, vuelve la tarjeta con la pregunta fija y el «si» de después reserva',
    async (dijo) => {
      const m = montar();
      m.prisma.asistenteMensaje.findMany.mockResolvedValue(
        despuesDe(
          {
            texto:
              'Claro, espera a saber si le va bien. La reserva de Ana sigue pendiente de tu confirmación.',
            tarjetas: [],
          },
          'espera que le pregunto a ver si le va bien',
        ),
      );
      m.openai.chat
        .mockResolvedValueOnce(pideConfirmar())
        .mockResolvedValueOnce(
          texto(
            'Que Ana haya dicho que sí no confirma la reserva por ti. ¿La confirmas tú?',
          ),
        );

      const r1 = await escribe(m, dijo, { turnos: 3 });

      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(auditoria(m)).toContainEqual({
        herramienta: 'confirmar',
        resumen: 'confirmar p3: bloqueado (sin un «sí» claro)',
      });
      expect(r1.mensaje.tarjetas).toEqual([RESUMEN]);
      esLaPreguntaFija(r1.mensaje.texto);
      expect(memoriaFinal(m).propuesta?.ref).toBe('p3');

      const m2 = montar();
      m2.prisma.asistenteMensaje.findMany.mockResolvedValue(
        despuesDe(r1.mensaje, dijo),
      );
      m2.openai.chat
        .mockResolvedValueOnce(pideConfirmar())
        .mockResolvedValueOnce(texto(hecho));

      const r2 = await escribe(m2, 'si', {
        turnos: 4,
        contexto: JSON.parse(
          JSON.stringify(memoriaFinal(m)),
        ) as Prisma.JsonValue,
      });

      expect(m2.openai.chat.mock.calls[0][3]).toEqual(
        expect.objectContaining({ herramientaObligatoria: 'confirmar' }),
      );
      expect(m2.acciones.reservar).toHaveBeenCalledTimes(1);
      expect(r2.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['confirmada']);
      expect(r2.mensaje.texto).toBe(HECHO_FIJO);
    },
  );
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

describe('mover una cita: «adelántala» y «el cambio de profesional» (puerta de verdad)', () => {
  /** A qué hora y con quién queda la cita 700 de Ana (ahora, mañana a las 12:00 con Lucía). */
  type Nuevo = {
    inicio: string;
    hora: string;
    profesionalId: number;
    profesional: string;
  };
  const A_LAS_10: Nuevo = {
    inicio: '2026-12-23T09:00:00.000Z',
    hora: '10:00',
    profesionalId: 21,
    profesional: 'Lucía',
  };
  const CON_MARCO: Nuevo = {
    inicio: '2026-12-23T11:00:00.000Z',
    hora: '12:00',
    profesionalId: 22,
    profesional: 'Marco',
  };

  const cambio = (n: Nuevo): PropuestaNegocio => ({
    ref: 'p4',
    tipo: 'CAMBIO',
    turno: 2,
    expiraEn: '2026-12-22T09:15:00.000Z',
    clienteId: 40,
    clienteNombre: 'Ana López',
    cliente: ANA,
    citaId: 700,
    cita: {
      servicio: 'Corte',
      sede: 'Centro',
      fecha: 'mañana',
      hora: '12:00',
      profesional: 'Lucía',
    },
    cambio: {
      sedeId: 3,
      servicio: 'Corte',
      sede: 'Centro',
      profesionalAnteriorId: 21,
      inicioAnterior: '2026-12-23T11:00:00.000Z',
      duracion: 45,
      nuevo: {
        dia: '2026-12-23',
        hora: n.hora,
        inicio: n.inicio,
        fin: new Date(Date.parse(n.inicio) + 45 * 60_000).toISOString(),
        profesionalId: n.profesionalId,
        profesional: n.profesional,
      },
    },
  });

  const contexto = (n: Nuevo): Prisma.JsonValue => {
    const ctx: MemoriaNegocio = {
      ...memoriaNegocioVacia(),
      contador: 4,
      clientes: [{ ref: 'k1', ...ANA, deFuera: false, creadoAqui: false }],
      citas: [
        {
          ref: 'c2',
          id: 700,
          sedeId: 3,
          clienteId: 40,
          clienteNombre: 'Ana López',
          resumen: 'Corte de Ana López en Centro, 2026-12-23 a las 12:00',
        },
      ],
      propuesta: cambio(n),
    };
    return JSON.parse(JSON.stringify(ctx)) as Prisma.JsonValue;
  };

  /** La respuesta de antes, con la tarjeta del cambio. */
  const historial = (n: Nuevo) => [
    {
      rol: 'assistant',
      texto: `Te propongo pasar la cita de Ana López de mañana a las 12:00 a las ${n.hora} con ${n.profesional}. ¿La muevo?`,
      tarjetas: [
        {
          tipo: 'cambio',
          propuesta: 'p4',
          cliente: ANA,
          servicio: 'Corte',
          sede: 'Centro',
          antes: { fecha: 'mañana', hora: '12:00', profesional: 'Lucía' },
          despues: {
            fecha: 'mañana',
            hora: n.hora,
            profesional: n.profesional,
          },
        },
      ] as unknown,
    },
    { rol: 'user', texto: 'Mueve la cita de Ana', tarjetas: null as unknown },
  ];

  const hecho = 'Hecho: he movido la cita de Ana López.';

  it.each([
    ['Sí, adelántala', A_LAS_10],
    ['Confirmo el cambio de profesional', CON_MARCO],
  ])(
    '«%s» cuando eso es lo que cambia: confirma y la mueve',
    async (dice, n) => {
      const m = montar();
      m.prisma.asistenteMensaje.findMany.mockResolvedValue(historial(n));
      m.openai.chat
        .mockResolvedValueOnce(pideConfirmar('p4'))
        .mockResolvedValueOnce(texto(hecho));

      const r = await escribe(m, dice, { contexto: contexto(n) });

      expect(m.openai.chat.mock.calls[0][3]).toEqual(
        expect.objectContaining({ herramientaObligatoria: 'confirmar' }),
      );
      expect(m.acciones.mover).toHaveBeenCalledTimes(1);
      expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cambiada']);
      /* El texto fijo de lo hecho (D2), con el día junto a su hora. */
      expect(r.mensaje.texto).toBe(
        `Hecho: he movido la cita de Corte de Ana López a mañana a las ${n.hora} con ${n.profesional}.`,
      );
      expect(r.mensaje.texto).not.toBe(hecho);
    },
  );

  it.each([
    ['Sí, retrásala', A_LAS_10],
    ['Confirmo el cambio de profesional', A_LAS_10],
  ])(
    '«%s» cuando no es eso lo que cambia: no es un «sí» y no la mueve',
    async (dice, n) => {
      const m = montar();
      m.prisma.asistenteMensaje.findMany.mockResolvedValue(historial(n));
      m.openai.chat
        .mockResolvedValueOnce(pideConfirmar('p4'))
        .mockResolvedValueOnce(texto('¿Qué quieres cambiar del movimiento?'));

      await escribe(m, dice, { contexto: contexto(n) });

      expect(
        m.openai.chat.mock.calls[0][3]?.herramientaObligatoria,
      ).toBeUndefined();
      expect(m.acciones.mover).not.toHaveBeenCalled();
      expect(auditoria(m)).toContainEqual({
        herramienta: 'confirmar',
        resumen: 'confirmar p4: bloqueado (sin un «sí» claro)',
      });
    },
  );
});

describe('una herramienta que dio error no respalda nada (filtro de verdad)', () => {
  it('buscar_huecos sin servicio da error: «no quedan huecos» no llega al dueño', async () => {
    const m = montar();
    m.prisma.asistenteMensaje.findMany.mockResolvedValue([]);
    const falso = 'No quedan huecos el viernes para Ana.';
    m.openai.chat
      .mockResolvedValueOnce(pide('buscar_huecos', { fecha: 'viernes' }))
      .mockResolvedValue(texto(falso));

    const r = await escribe(m, '¿Hay hueco el viernes para Ana?', {
      contexto: JSON.parse(
        JSON.stringify(memoriaNegocioVacia()),
      ) as Prisma.JsonValue,
    });

    /* La búsqueda se llamó, pero dio error: una revisión y el texto fijo. */
    expect(auditoria(m).map((u) => u.herramienta)).toEqual([
      'buscar_huecos',
      'revisión',
      'revisión',
    ]);
    expect(m.openai.chat).toHaveBeenCalledTimes(3);
    expect(r.mensaje.texto).toBe(
      'Todavía no he mirado los huecos. Dime el servicio y el día y lo busco.',
    );
  });
});

describe('una propuesta nueva lleva el texto fijo de su tarjeta (D2, ejecutor y filtro de verdad)', () => {
  /** La agenda: el hueco de mañana a las 10:00 con Lucía sigue libre. */
  const agendaLibre = () => ({
    buscarHuecos: jest.fn().mockResolvedValue({
      ok: true,
      sede: { id: 3, nombre: 'Centro', direccion: 'Calle Mayor 1' },
      zona: 'Europe/Madrid',
      servicio: {
        id: 11,
        nombre: 'Corte',
        tarifa: { importe: 25, duracion: 45, moneda: 'EUR' },
        tarifas: [{ importe: 25, duracion: 45, moneda: 'EUR' }],
      },
      extra: null,
      diaPedido: HUECO.dia,
      dia: HUECO.dia,
      huecos: [
        {
          dia: HUECO.dia,
          inicioMin: 600,
          profesionalId: 21,
          profesional: 'Lucía',
          tramos: [
            {
              servicioId: 11,
              duracion: 45,
              inicio: new Date(HUECO.tramo.inicio),
              fin: new Date(HUECO.tramo.fin),
            },
          ],
        },
      ],
      libresEseDia: 1,
      otrosDias: [],
    }),
  });

  /** Lo que lee el ejecutor: Lucía es del negocio y las próximas citas de Ana. */
  const datosCon = (citasDeAna: unknown[]) => ({
    profesional: {
      findFirst: jest.fn().mockResolvedValue({ id: 21, nombre: 'Lucía' }),
    },
    appointment: { findMany: jest.fn().mockResolvedValue(citasDeAna) },
  });

  /** Ana elegida y el hueco de las 10:00 enseñado; aún sin propuesta. */
  const sinPropuesta = (): Prisma.JsonValue =>
    JSON.parse(
      JSON.stringify({
        ...memoriaNegocioVacia(),
        contador: 3,
        clientes: [{ ref: 'k1', ...ANA, deFuera: false, creadoAqui: false }],
        clienteFoco: 40,
        huecos: [HUECO],
      }),
    ) as Prisma.JsonValue;

  /** El modelo prepara la reserva y luego dice algo que no es verdad. */
  async function preparaYDiceOtraCosa(m: Montaje) {
    m.prisma.asistenteMensaje.findMany.mockResolvedValue([]);
    m.openai.chat
      .mockResolvedValueOnce(
        pide('preparar_reserva', { hueco_ref: 'h2', cliente_ref: 'k1' }),
      )
      .mockResolvedValueOnce(
        texto(
          'Listo, la cita de Ana ya está reservada para el jueves a las 11:00 con Pedro.',
        ),
      );
    return escribe(m, 'Resérvale a Ana el corte de mañana a las 10 con Lucía', {
      contexto: sinPropuesta(),
    });
  }

  it('el texto sale de la tarjeta, no del modelo: sin revisión y sin reservar', async () => {
    const m = montar({ datos: datosCon([]), agenda: agendaLibre() });

    const r = await preparaYDiceOtraCosa(m);

    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['resumen']);
    expect(r.mensaje.texto).toBe(
      'He preparado la reserva de Corte para Ana López, mañana a las 10:00 con Lucía en Centro. ¿La confirmo? (o pulsa Confirmar)',
    );
    /* Ni una vuelta más al modelo ni el texto del filtro. */
    expect(m.openai.chat).toHaveBeenCalledTimes(2);
    expect(auditoria(m).map((u) => u.herramienta)).toEqual([
      'preparar_reserva',
    ]);
    expect(m.acciones.reservar).not.toHaveBeenCalled();
    expect(memoriaFinal(m).propuesta?.ref).toBe('p4');
  });

  it('si Ana ya tiene una cita, el texto fijo avisa de que esta crea otra', async () => {
    const m = montar({
      datos: datosCon([
        {
          sedeId: 3,
          horaInicio: new Date('2026-12-28T11:00:00.000Z'),
          profesional: { nombre: 'Iván' },
          service: { translations: [{ language: 'es', name: 'Corte' }] },
          sede: { nombre: 'Centro' },
        },
      ]),
      agenda: agendaLibre(),
    });

    const r = await preparaYDiceOtraCosa(m);

    expect(r.mensaje.texto).toBe(
      'He preparado la reserva de Corte para Ana López, mañana a las 10:00 con Lucía en Centro. Ojo: Ana López ya tiene cita de Corte el lunes 28 a las 12:00; esto crea otra. Si querías moverla, dímelo. ¿La confirmo? (o pulsa Confirmar)',
    );
    expect(memoriaFinal(m).propuesta?.otrasCitas).toEqual([
      {
        dia: '2026-12-28',
        hora: '12:00',
        servicio: 'Corte',
        profesional: 'Iván',
        sedeNombre: 'Centro',
      },
    ]);
  });
});

describe('lo que puede cambiar la propuesta no hace volver su tarjeta (D3, puerta y filtro de verdad)', () => {
  it.each(['Sí, con Pedro', 'sí, a las 22:00', 'Sí, para el señor Martínez'])(
    '«%s»: confirmar se bloquea y, aunque el modelo vuelva a pedir el «sí», vale su respuesta, sin la tarjeta',
    async (dijo) => {
      const m = montar();
      const pregunta = '¿Confirmas la reserva de Ana López?';
      m.openai.chat
        .mockResolvedValueOnce(pideConfirmar())
        .mockResolvedValueOnce(texto(pregunta));

      const r = await escribe(m, dijo);

      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(auditoria(m)).toEqual([
        {
          herramienta: 'confirmar',
          resumen: 'confirmar p3: bloqueado (sin un «sí» claro)',
        },
      ]);
      expect(r.mensaje.texto).toBe(pregunta);
      expect(r.mensaje.tarjetas).toEqual([]);
      expect(memoriaFinal(m).propuesta?.ref).toBe('p3');
    },
  );

  it('«Ana confirmó» (de la lista cerrada) con la misma respuesta: sí vuelve la tarjeta', async () => {
    const m = montar();
    m.openai.chat
      .mockResolvedValueOnce(pideConfirmar())
      .mockResolvedValueOnce(texto('¿Confirmas la reserva de Ana López?'));

    const r = await escribe(m, 'Ana confirmó');

    expect(m.acciones.reservar).not.toHaveBeenCalled();
    expect(r.mensaje.tarjetas).toEqual([RESUMEN]);
    expect(r.mensaje.texto).toContain('¿La confirmo?');
  });
});

describe('lo pendiente con su día y su hora (VS-03, ejecutor y filtro de verdad)', () => {
  /** Un hueco de mañana con Lucía a esa hora (Madrid, UTC+1). */
  const huecoDeLucia = (hora: string) => {
    const [h, min] = hora.split(':').map(Number);
    const inicio = new Date(Date.UTC(2026, 11, 23, h - 1, min));
    return {
      dia: HUECO.dia,
      inicioMin: h * 60 + min,
      profesionalId: 21,
      profesional: 'Lucía',
      tramos: [
        {
          servicioId: 11,
          duracion: 45,
          inicio,
          fin: new Date(inicio.getTime() + 45 * 60_000),
        },
      ],
    };
  };

  it('con la reserva de las 10:00 pendiente, buscar más horas y «¿La confirmas?» para las 10:30: una revisión y el texto fijo de lo pendiente', async () => {
    const datos = {
      serviceSedeProfesional: {
        findMany: jest.fn().mockResolvedValue([
          {
            sedeId: 3,
            serviceId: 11,
            profesional: { id: 21, nombre: 'Lucía' },
            service: {
              translations: [{ language: 'es', name: 'Corte' }],
              prices: [{ amount: 25, duration: 45, currency: 'EUR' }],
            },
            sede: { nombre: 'Centro', empresa: { country: { moneda: 'EUR' } } },
          },
        ]),
      },
    };
    const agenda = {
      buscarHuecos: jest.fn().mockResolvedValue({
        ok: true,
        sede: { id: 3, nombre: 'Centro', direccion: 'Calle Mayor 1' },
        zona: 'Europe/Madrid',
        servicio: {
          id: 11,
          nombre: 'Corte',
          tarifa: { importe: 25, duracion: 45, moneda: 'EUR' },
          tarifas: [{ importe: 25, duracion: 45, moneda: 'EUR' }],
        },
        extra: null,
        diaPedido: HUECO.dia,
        dia: HUECO.dia,
        huecos: [huecoDeLucia('10:00'), huecoDeLucia('10:30')],
        libresEseDia: 2,
        otrosDias: [],
      }),
    };
    const m = montar({ datos, agenda });
    const otraHora = 'Lucía también tiene libre a las 10:30. ¿La confirmas?';
    m.openai.chat
      .mockResolvedValueOnce(
        pide('buscar_huecos', {
          sede_id: 3,
          servicio_id: 11,
          fecha: HUECO.dia,
          hora_preferida: '10:00',
        }),
      )
      .mockResolvedValueOnce(texto(otraHora))
      .mockResolvedValueOnce(texto(otraHora));

    const r = await escribe(m, '¿Y otra hora con Lucía mañana?');

    expect(agenda.buscarHuecos).toHaveBeenCalledTimes(1);
    expect(m.openai.chat).toHaveBeenCalledTimes(3);
    expect(auditoria(m).map((u) => u.herramienta)).toEqual([
      'buscar_huecos',
      'revisión',
      'revisión',
    ]);
    expect(r.mensaje.texto).not.toBe(otraHora);
    expect(r.mensaje.texto).toContain(
      'Lo pendiente de tu visto bueno sigue siendo',
    );
    expect(r.mensaje.texto).toContain('10:00');
    expect(m.acciones.reservar).not.toHaveBeenCalled();
    expect(memoriaFinal(m).propuesta?.ref).toBe('p3');
  });
});
