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
   Solo Bookmy: el filtro de tema en el turno del negocio
   ------------------------------------------------------------
   El ejecutor, la puerta del «sí» y el filtro de afirmaciones
   son los de verdad, y la conversación se guarda entre turnos.
   Se simulan el modelo, el veredicto del filtro y lo que
   escribe (AccionesNegocioService): se mira qué sale y qué se
   ejecuta de lo que dijo el modelo.
============================================================ */
import { Logger } from '@nestjs/common';
import { AsistenteBookmyConfig, Prisma, Role } from '@prisma/client';
import {
  LlmChatResult,
  LlmProvider,
} from '../../assistant/providers/llm-provider.interface';
import {
  esTextoFueraDeTema,
  HERRAMIENTA_DEL_FILTRO,
  NOTA_DE_MEZCLA,
  Tema,
  textoFueraDeTema,
} from '../../assistant/tema/filtro-tema';
import {
  ESPERA_DEL_GASTO_MS,
  FiltroDeTemaService,
  MensajeParaElFiltro,
  VeredictoDelFiltro,
} from '../../assistant/tema/filtro-tema.service';
import {
  SesionNegocio,
  TarjetaNegocio,
  TopesNegocio,
} from './asistente-negocio.tipos';
import { AccionNegocioDto } from './dto/chat-negocio.dto';
import { HerramientasNegocioService } from './herramientas-negocio.service';
import {
  CitaRecordada,
  HuecoNegocio,
  MemoriaNegocio,
  memoriaNegocioVacia,
  PropuestaNegocio,
} from './memoria-negocio';
import {
  textoDeCorteNegocio,
  textoDeRespaldoNegocio,
  textoNegocioTopeUsuario,
} from './prompt-negocio';
import { TurnoNegocioService } from './turno-negocio.service';

const AHORA = new Date('2026-12-22T09:00:00.000Z');
const CONV = '6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f';
const MODELO = 'gpt-4.1-mini';
const DE_ANTHROPIC = 'claude-sonnet-5';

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

/** El hueco de mañana a las 10:00 con Lucía, buscado para Ana. */
const HUECO: HuecoNegocio = {
  ref: 'h2',
  sedeId: 3,
  sede: 'Centro',
  dia: '2026-12-23',
  hora: '10:00',
  profesionalId: 21,
  profesional: 'Lucía',
  citaId: null,
  clienteId: 40,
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

const CITA: CitaRecordada = {
  ref: 'c7',
  id: 700,
  sedeId: 3,
  clienteId: 40,
  clienteNombre: 'Ana López',
  resumen: 'Corte de Ana López en Centro, 2026-12-24 a las 10:00 con Lucía',
  servicio: 'Corte',
  fecha: 'el jueves 24',
  hora: '10:00',
};

/** Lo que el chat ya conoce: Ana (k1), un hueco (h2) y una cita (c7). */
const CONOCIDO: Partial<MemoriaNegocio> = {
  contador: 7,
  clientes: [{ ref: 'k1', ...ANA, deFuera: false, creadoAqui: false }],
  clienteFoco: 40,
  huecos: [HUECO],
  citas: [CITA],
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

/** Un mensaje guardado, con lo que se apunta de las respuestas. */
interface Fila {
  id: number;
  rol: string;
  texto: string;
  tarjetas: unknown;
  createdAt: Date;
  herramientas?: unknown;
  modelo?: string | null;
  tokensEntrada?: number | null;
  tokensSalida?: number | null;
  error?: boolean;
}

/** La conversación justo después de enseñar esa reserva. */
const CON_LA_RESERVA = {
  contexto: { ...CONOCIDO, propuesta: PROPUESTA },
  antes: [
    ['user', 'Reserva a Ana un corte mañana a las 10 con Lucía', null],
    [
      'assistant',
      'Te propongo el corte de Ana López. ¿Lo confirmo?',
      [RESUMEN],
    ],
  ] as Array<[string, string, unknown]>,
};

/** Una respuesta del modelo con texto y sin herramientas. */
const texto = (content: string): LlmChatResult => ({
  content,
  finishReason: 'stop',
  model: MODELO,
  usage: { entrada: 100, salida: 20 },
});

/** El modelo pide una herramienta. */
const pide = (
  nombre: string,
  args: Record<string, unknown>,
  content: string | null = null,
): LlmChatResult => ({
  content,
  toolCalls: [
    {
      id: `t-${nombre}`,
      type: 'function',
      function: { name: nombre, arguments: JSON.stringify(args) },
    },
  ],
  finishReason: 'tool_calls',
  model: MODELO,
  usage: { entrada: 100, salida: 20 },
});

/** El veredicto del filtro, con lo que gastó. */
const dice = (tema: Tema): VeredictoDelFiltro => ({
  tema,
  tokens: { entrada: 700, salida: 12 },
});

const SQL = '¿Qué es una inyección SQL?';
const EXPLICACION = 'Una inyección SQL es un ataque que mete órdenes en…';
/** Lo que se apunta en la respuesta de una pregunta cortada. */
const CORTADA = { herramienta: 'filtro de tema', resumen: 'fuera de tema' };

const comoJson = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.JsonValue;

type Chat = LlmProvider['chat'];

/** Una conversación que se guarda entre turnos (la siguiente es la 3). */
function montar(
  op: {
    contexto?: Partial<MemoriaNegocio>;
    antes?: Array<[string, string, unknown]>;
    filtro?: FiltroDeTemaService;
    /** con Anthropic y sin modelo elegido en el panel */
    anthropic?: boolean;
  } = {},
) {
  const filas: Fila[] = (op.antes ?? []).map(([rol, dijo, tarjetas], i) => ({
    id: i + 1,
    rol,
    texto: dijo,
    tarjetas,
    createdAt: AHORA,
  }));
  let contexto = comoJson({
    ...memoriaNegocioVacia(),
    ...(op.contexto ?? CONOCIDO),
  });
  let turnos = 2;
  const prisma = {
    asistenteConversacion: {
      updateMany: jest.fn(
        ({ data }: { data: { contexto?: unknown; turnos?: number } }) => {
          if (data.contexto) contexto = comoJson(data.contexto);
          turnos = data.turnos ?? turnos;
          return Promise.resolve({ count: 1 });
        },
      ),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    asistenteMensaje: {
      create: jest.fn(({ data }: { data: Omit<Fila, 'id' | 'createdAt'> }) => {
        const fila: Fila = { ...data, id: filas.length + 1, createdAt: AHORA };
        filas.push(fila);
        return Promise.resolve(fila);
      }),
      findMany: jest.fn(({ where }: { where: { id: { lt: number } } }) =>
        Promise.resolve(filas.filter((f) => f.id < where.id.lt).reverse()),
      ),
    },
    $transaction: jest.fn((ops: Array<Promise<unknown>>) => Promise.all(ops)),
  };
  const config = {
    proveedor: jest.fn(() => ({
      nombre: op.anthropic ? 'anthropic' : 'openai',
      modelo: op.anthropic ? DE_ANTHROPIC : MODELO,
      claveConfigurada: true,
    })),
    modeloElegido: jest.fn(() => (op.anthropic ? undefined : MODELO)),
  };
  const acciones = {
    clienteAccesible: jest.fn().mockResolvedValue(true),
    reservar: jest.fn().mockResolvedValue({ ok: true, citaId: 900 }),
  };
  const herramientas = new HerramientasNegocioService(
    {} as never,
    { buscarHuecos: jest.fn() } as never,
    acciones as never,
  );
  const ejecutar = jest.spyOn(herramientas, 'ejecutar');
  const openai = { chat: jest.fn<ReturnType<Chat>, Parameters<Chat>>() };
  const anthropic = { chat: jest.fn<ReturnType<Chat>, Parameters<Chat>>() };
  const mirar = jest
    .fn<Promise<VeredictoDelFiltro>, [MensajeParaElFiltro]>()
    .mockResolvedValue(dice('bookmy'));
  const servicio = new TurnoNegocioService(
    prisma as never,
    config as never,
    herramientas,
    anthropic as never,
    openai as never,
    op.filtro ?? ({ mirar } as unknown as FiltroDeTemaService),
  );
  const escribe = (
    dijo: string,
    accion?: AccionNegocioDto,
    mas: { topes?: Partial<TopesNegocio>; inicio?: number } = {},
  ) =>
    servicio.responder({
      sesion: SESION,
      conversacion: { id: CONV, turnos, contexto, nueva: false },
      dto: { texto: dijo, ...(accion ? { accion } : {}) },
      config: { nombre: 'Bookmy' } as unknown as AsistenteBookmyConfig,
      inicio: mas.inicio ?? Date.now(),
      topes: jest.fn().mockResolvedValue({
        delUsuario: 3,
        delNegocio: 5,
        dePlataforma: 9,
        restantesHoy: 77,
        pasado: null,
        ...mas.topes,
      }),
    });
  return {
    escribe,
    mirar,
    chat: openai.chat,
    anthropic,
    ejecutar,
    acciones,
    /** la última respuesta guardada */
    guardada: () => filas[filas.length - 1],
    /** lo guardado de la persona */
    dichas: () => filas.filter((f) => f.rol === 'user').map((f) => f.texto),
    memoria: () => contexto as unknown as MemoriaNegocio,
  };
}

/** Una herramienta que no encuentra ni prepara nada. */
const NADA = { datos: { ok: true }, tarjetas: [], resumen: 'nada' };

beforeAll(() => {
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
});

beforeEach(() => {
  jest.useFakeTimers({ now: AHORA });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('solo Bookmy en el chat del panel · lo que no es de Bookmy', () => {
  describe.each<[string, 'es' | 'en']>([
    [SQL, 'es'],
    ['What is an SQL injection?', 'en'],
  ])('«%s»', (pregunta, idioma) => {
    it('el modelo la contesta: sale el texto fijo, sin tarjetas y sin error', async () => {
      const m = montar();
      m.mirar.mockResolvedValueOnce(dice('fuera'));
      m.chat.mockResolvedValueOnce(texto(EXPLICACION));

      const r = await m.escribe(pregunta);

      expect(r.mensaje.texto).toBe(textoFueraDeTema('negocio', idioma));
      expect(r.mensaje.tarjetas).toEqual([]);
      expect(m.chat).toHaveBeenCalledTimes(1);
      /* lo que gastaron las dos llamadas, también la que se tira */
      expect(m.guardada()).toMatchObject({
        rol: 'assistant',
        error: false,
        herramientas: [CORTADA],
        modelo: MODELO,
        tokensEntrada: 800,
        tokensSalida: 32,
      });
    });

    it('el modelo pide herramientas: no se ejecuta ninguna', async () => {
      const m = montar();
      m.mirar.mockResolvedValueOnce(dice('fuera'));
      m.chat.mockResolvedValue(
        pide('buscar_cliente', { texto: 'SQL' }, EXPLICACION),
      );

      const r = await m.escribe(pregunta);

      expect(m.ejecutar).not.toHaveBeenCalled();
      expect(m.chat).toHaveBeenCalledTimes(1);
      expect(r.mensaje.texto).toBe(textoFueraDeTema('negocio', idioma));
      expect(m.guardada()).toMatchObject({
        error: false,
        herramientas: [CORTADA],
      });
    });

    it('el modelo falla: sale el texto fijo igual, y lo del filtro se apunta con su modelo', async () => {
      const m = montar();
      m.mirar.mockResolvedValueOnce(dice('fuera'));
      m.chat.mockRejectedValueOnce(new Error('timeout'));

      const r = await m.escribe(pregunta);

      expect(r.mensaje.texto).toBe(textoFueraDeTema('negocio', idioma));
      expect(m.guardada()).toMatchObject({
        error: false,
        herramientas: [CORTADA],
        modelo: MODELO,
        tokensEntrada: 700,
        tokensSalida: 12,
      });
    });
  });

  it('el «no» no espera a un modelo lento más que un momento', async () => {
    const m = montar();
    m.mirar.mockResolvedValueOnce(dice('fuera'));
    m.chat.mockReturnValueOnce(new Promise(() => undefined));

    const turno = m.escribe(SQL);
    await jest.advanceTimersByTimeAsync(ESPERA_DEL_GASTO_MS);

    expect((await turno).mensaje.texto).toBe(textoFueraDeTema('negocio', 'es'));
    expect(m.guardada()).toMatchObject({
      modelo: MODELO,
      tokensEntrada: 700,
    });
  });

  it.each<[string, string, AccionNegocioDto | undefined]>([
    ['con su botón', 'Confirmo', { tipo: 'confirmar', ref: 'p3' }],
    ['con un «sí» escrito', 'sí', undefined],
  ])(
    'una propuesta pendiente vuelve con su tarjeta y se confirma %s',
    async (_caso, dijo, accion) => {
      const m = montar(CON_LA_RESERVA);
      m.mirar.mockResolvedValueOnce(dice('fuera'));
      m.chat.mockResolvedValueOnce(pide('confirmar', { ref: 'p3' }));

      const r = await m.escribe(SQL);

      expect(esTextoFueraDeTema(r.mensaje.texto)).toBe(true);
      expect(r.mensaje.texto).toMatch(/Ana López.*¿La confirmo\?/);
      expect(r.mensaje.tarjetas).toEqual([RESUMEN]);
      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(m.memoria().propuesta).toEqual(PROPUESTA);

      if (!accion) {
        m.chat.mockResolvedValueOnce(pide('confirmar', { ref: 'p3' }));
      }
      m.chat.mockResolvedValueOnce(texto('Hecho.'));
      const s = await m.escribe(dijo, accion);

      expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
      expect(s.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['confirmada']);
      expect(m.mirar).toHaveBeenCalledTimes(1);
    },
  );

  /* «hazlo» puede ser lo que se le acaba de negar */
  it.each(['vale', 'ok', 'hazlo, porfa', 'dale', '👍'])(
    'un «%s» detrás del «no» no confirma: vuelve la pregunta, y el siguiente sí',
    async (dijo) => {
      const m = montar(CON_LA_RESERVA);
      m.mirar.mockResolvedValueOnce(dice('fuera'));
      m.chat.mockResolvedValueOnce(texto(EXPLICACION));
      await m.escribe(SQL);

      const otraVez = await m.escribe(dijo);

      expect(m.acciones.reservar).not.toHaveBeenCalled();
      expect(m.chat).toHaveBeenCalledTimes(1); // solo la de la pregunta
      expect(m.mirar).toHaveBeenCalledTimes(1);
      expect(esTextoFueraDeTema(otraVez.mensaje.texto)).toBe(false);
      expect(otraVez.mensaje.texto).toMatch(/^Aún no .*¿La confirmo\?/);
      expect(otraVez.mensaje.tarjetas).toEqual([RESUMEN]);
      expect(m.memoria().propuesta).toEqual(PROPUESTA);

      m.chat
        .mockResolvedValueOnce(pide('confirmar', { ref: 'p3' }))
        .mockResolvedValueOnce(texto('Hecho.'));
      await m.escribe('vale');

      expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['resérvala', 'Sí, confírmala', 'vale, sí'])(
    'un «%s» sí dice a qué: confirma',
    async (dijo) => {
      const m = montar(CON_LA_RESERVA);
      m.mirar.mockResolvedValueOnce(dice('fuera'));
      m.chat
        .mockResolvedValueOnce(texto(EXPLICACION))
        .mockResolvedValueOnce(pide('confirmar', { ref: 'p3' }))
        .mockResolvedValueOnce(texto('Hecho.'));
      await m.escribe(SQL);
      await m.escribe(dijo);
      expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
    },
  );

  it('si lo último que enseñó fue otra cosa, el «no» va solo', async () => {
    const m = montar({
      ...CON_LA_RESERVA,
      antes: [
        ...CON_LA_RESERVA.antes,
        ['user', '¿y la agenda de hoy?', null],
        ['assistant', 'Hoy no tienes citas.', []],
      ],
    });
    m.mirar.mockResolvedValueOnce(dice('fuera'));
    m.chat.mockResolvedValueOnce(texto(EXPLICACION));

    const r = await m.escribe(SQL);

    expect(r.mensaje).toMatchObject({
      texto: textoFueraDeTema('negocio', 'es'),
      tarjetas: [],
    });
  });

  it('lo que el turno hizo antes se queda: la que rechaza en el mismo mensaje se descarta', async () => {
    const m = montar(CON_LA_RESERVA);
    m.mirar.mockResolvedValueOnce(dice('fuera'));
    m.chat.mockResolvedValueOnce(texto(EXPLICACION));

    const r = await m.escribe(`No quiero esa reserva. ${SQL}`);

    expect(r.mensaje.texto).toBe(textoFueraDeTema('negocio', 'es'));
    expect(m.memoria().propuesta).toBeNull();
    expect(m.guardada().herramientas).toEqual([
      {
        herramienta: 'propuesta',
        resumen: 'p3: descartada (la rechazó por escrito)',
      },
      CORTADA,
    ]);
  });
});

describe('solo Bookmy en el chat del panel · un mensaje que mezcla', () => {
  const MEZCLA = `Mira la agenda de mañana y dime una cosa: ${SQL}`;
  const NOTA = { role: 'system', content: NOTA_DE_MEZCLA };

  it('la primera respuesta se tira y la llamada se repite con la nota', async () => {
    const m = montar();
    const bien = '¿La de qué sede? Con lo otro no puedo ayudarte.';
    m.mirar.mockResolvedValueOnce(dice('mezcla'));
    m.chat
      .mockResolvedValueOnce(
        pide('buscar_cliente', { texto: 'SQL' }, EXPLICACION),
      )
      .mockResolvedValueOnce(pide('agenda', { fecha: '2026-12-23' }))
      .mockResolvedValueOnce(texto(bien));
    m.ejecutar.mockResolvedValue(NADA);

    const r = await m.escribe(MEZCLA);

    expect(r.mensaje.texto).toBe(bien);
    expect(m.ejecutar.mock.calls.map(([nombre]) => nombre)).toEqual(['agenda']);
    const [primera, segunda, tercera] = m.chat.mock.calls.map(([x]) => x);
    expect(primera).not.toContainEqual(NOTA);
    expect(segunda).toContainEqual(NOTA);
    expect(tercera).toContainEqual(NOTA);
    expect(JSON.stringify(m.chat.mock.calls)).not.toContain(EXPLICACION);
    /* el filtro, una vez; el gasto, el de las cuatro llamadas */
    expect(m.mirar).toHaveBeenCalledTimes(1);
    expect(m.guardada()).toMatchObject({
      error: false,
      tokensEntrada: 1000,
      tokensSalida: 72,
    });
  });

  it('si la primera llamada falló, la repetida vale', async () => {
    const m = montar();
    m.mirar.mockResolvedValueOnce(dice('mezcla'));
    m.chat
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(texto('¿La de qué sede?'));

    const r = await m.escribe(MEZCLA);

    expect(r.mensaje.texto).toBe('¿La de qué sede?');
    expect(m.guardada().error).toBe(false);
  });

  it('la repetida cuenta como una vuelta: 8 llamadas al modelo como mucho', async () => {
    const m = montar();
    m.mirar.mockResolvedValueOnce(dice('mezcla'));
    m.chat.mockResolvedValue(pide('agenda', { fecha: '2026-12-23' }));
    m.ejecutar.mockResolvedValue(NADA);

    const r = await m.escribe(MEZCLA);

    expect(m.chat).toHaveBeenCalledTimes(8);
    /* ni las de la primera (se tira) ni las de la última (se corta) */
    expect(m.ejecutar).toHaveBeenCalledTimes(6);
    expect(r.mensaje.texto).toBe(textoDeCorteNegocio([], 'es', null));
  });

  it('sin tiempo para repetirla, se corta como siempre y lo tirado no sale', async () => {
    const m = montar();
    m.mirar.mockResolvedValueOnce(dice('mezcla'));
    m.chat.mockImplementationOnce(() => {
      jest.setSystemTime(Date.now() + 46_000);
      return Promise.resolve(texto(EXPLICACION));
    });

    const r = await m.escribe(MEZCLA);

    expect(m.chat).toHaveBeenCalledTimes(1);
    expect(r.mensaje.texto).toBe(textoDeCorteNegocio([], 'es', null));
  });
});

describe('solo Bookmy en el chat del panel · qué pasa por el filtro y cuándo', () => {
  it('sale a la vez que la primera llamada, y hasta su veredicto no se ejecuta nada', async () => {
    const m = montar();
    let contesta: (v: VeredictoDelFiltro) => void = () => undefined;
    m.mirar.mockReturnValueOnce(
      new Promise((ok) => {
        contesta = ok;
      }),
    );
    m.chat
      .mockResolvedValueOnce(pide('agenda', { fecha: '2026-12-23' }))
      .mockResolvedValueOnce(texto('¿La de qué sede?'));
    m.ejecutar.mockResolvedValue(NADA);

    const turno = m.escribe('Mira la agenda de mañana');
    await jest.advanceTimersByTimeAsync(0);

    expect(m.mirar).toHaveBeenCalledTimes(1);
    expect(m.chat).toHaveBeenCalledTimes(1);
    expect(m.ejecutar).not.toHaveBeenCalled();

    contesta(dice('bookmy'));
    const r = await turno;

    expect(m.ejecutar).toHaveBeenCalledTimes(1);
    expect(r.mensaje.texto).toBe('¿La de qué sede?');
    /* una vez por mensaje, no una por vuelta; y su gasto, sumado */
    expect(m.mirar).toHaveBeenCalledTimes(1);
    expect(m.guardada()).toMatchObject({
      herramientas: [{ herramienta: 'agenda', resumen: 'nada' }],
      tokensEntrada: 900,
      tokensSalida: 52,
    });
  });

  it('es de Bookmy y el modelo falla: el texto de siempre, marcado como error, y el gasto del filtro con su modelo', async () => {
    const m = montar();
    m.chat.mockRejectedValueOnce(new Error('timeout'));

    const r = await m.escribe('Mira la agenda de mañana');

    expect(r.mensaje.texto).toBe(textoDeRespaldoNegocio([], 'es'));
    expect(m.guardada()).toMatchObject({
      error: true,
      modelo: MODELO,
      tokensEntrada: 700,
      tokensSalida: 12,
    });
  });

  it('con Anthropic: el filtro le pregunta a él, y su gasto lleva el modelo del proveedor', async () => {
    const m = montar({ anthropic: true });
    m.mirar.mockResolvedValueOnce(dice('fuera'));
    m.anthropic.chat.mockRejectedValueOnce(new Error('timeout'));

    await m.escribe(SQL);

    expect(m.mirar.mock.calls[0][0].proveedor).toBe(m.anthropic);
    expect(m.chat).not.toHaveBeenCalled();
    expect(m.guardada()).toMatchObject({
      modelo: DE_ANTHROPIC,
      tokensEntrada: 700,
    });
  });

  it('el Confirmar de la tarjeta no se mira', async () => {
    const m = montar(CON_LA_RESERVA);
    m.chat.mockResolvedValueOnce(texto('Hecho.'));

    await m.escribe('Confirmar', { tipo: 'confirmar', ref: 'p3' });

    expect(m.mirar).not.toHaveBeenCalled();
    expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
  });

  it('un «sí» claro tampoco, y la primera llamada sigue obligada a confirmar', async () => {
    const m = montar(CON_LA_RESERVA);
    m.chat
      .mockResolvedValueOnce(pide('confirmar', { ref: 'p3' }))
      .mockResolvedValueOnce(texto('Hecho.'));

    await m.escribe('sí');

    expect(m.mirar).not.toHaveBeenCalled();
    expect(
      m.chat.mock.calls.map(([, , , o]) => o?.herramientaObligatoria),
    ).toEqual(['confirmar', undefined]);
    expect(m.acciones.reservar).toHaveBeenCalledTimes(1);
  });

  /* Los textos que manda el panel (su acciones.ts). Quien llame a la API a
     mano puede poner otro: se guarda y se manda al modelo el del botón. */
  const BOTONES: Array<[AccionNegocioDto, string, string]> = [
    [
      { tipo: 'elegir_cliente', ref: 'k1' },
      'Ana López (…678 · a***@gmail.com)',
      'Ana López (…678 · a***@gmail.com)',
    ],
    [
      { tipo: 'elegir_hueco', ref: 'h2' },
      'A las 10:00 con Lucía',
      'At 10:00 with Lucía',
    ],
    [
      { tipo: 'mover_cita', ref: 'c7' },
      'Quiero mover la cita de Ana López: Corte, el jueves 24 a las 10:00',
      "I want to move Ana López's appointment: Corte, el jueves 24 at 10:00",
    ],
    [
      { tipo: 'cancelar_cita', ref: 'c7' },
      'Quiero cancelar la cita de Ana López: Corte, el jueves 24 a las 10:00',
      "I want to cancel Ana López's appointment: Corte, el jueves 24 at 10:00",
    ],
  ];
  it.each(
    BOTONES.flatMap(([accion, es, en]) => [
      [accion.tipo, es, accion, es] as const,
      [accion.tipo, en, accion, en] as const,
      [accion.tipo, SQL, accion, es] as const,
      [accion.tipo, 'What is an SQL injection?', accion, en] as const,
    ]),
  )(
    'un botón de verdad no se mira (%s con «%s»)',
    async (_t, dijo, accion, suyo) => {
      const m = montar();
      /* aunque su herramienta deje la memoria sin lo que tocó */
      m.ejecutar.mockImplementation((_nombre, _args, t) => {
        t.ctx.huecos = [];
        t.ctx.citas = [];
        return Promise.resolve(NADA);
      });
      m.chat.mockResolvedValueOnce(texto('¿Qué hacemos con ella?'));

      await m.escribe(dijo, accion);

      expect(m.mirar).not.toHaveBeenCalled();
      const alModelo = m.chat.mock.calls[0][0];
      const [loSuyo, pista] =
        alModelo.find((x) => x.role === 'user')?.content?.split('\n\n') ?? [];
      expect(loSuyo).toBe(suyo);
      expect(pista).toMatch(/^\(En pantalla: /);
      expect(m.dichas()).toEqual([suyo]);
      if (dijo !== suyo) {
        expect(JSON.stringify(alModelo)).not.toContain(dijo);
      }
    },
  );

  it('el Confirmar guarda su texto, también el de algo que ya no está', async () => {
    const m = montar(CON_LA_RESERVA);
    m.chat.mockResolvedValue(texto('Hecho.'));

    await m.escribe(SQL, { tipo: 'confirmar', ref: 'p3' });
    await m.escribe(SQL, { tipo: 'confirmar', ref: 'p3' }); // repetido
    await m.escribe(SQL, { tipo: 'confirmar', ref: 'p99' });

    expect(m.dichas().slice(1)).toEqual(Array(3).fill('Confirmo'));
    expect(m.mirar).not.toHaveBeenCalled();
  });

  it.each<AccionNegocioDto>([
    { tipo: 'elegir_cliente', ref: 'k99' },
    { tipo: 'elegir_hueco', ref: 'h99' },
    { tipo: 'mover_cita', ref: 'c99' },
    { tipo: 'cancelar_cita', ref: 'c99' },
    /* existe, pero no es un hueco */
    { tipo: 'elegir_hueco', ref: 'k1' },
  ])('un botón inventado sí se mira ($tipo $ref)', async (accion) => {
    const m = montar();
    m.mirar.mockResolvedValueOnce(dice('fuera'));
    m.chat.mockResolvedValueOnce(texto(EXPLICACION));

    const r = await m.escribe(SQL, accion);

    expect(m.mirar).toHaveBeenCalledWith(
      expect.objectContaining({
        canal: 'negocio',
        texto: SQL,
        /* mientras la llamada del asistente no llegue, se le espera */
        mientras: m.chat.mock.results[0].value,
      }),
    );
    expect(r.mensaje.texto).toBe(textoFueraDeTema('negocio', 'es'));
    expect(r.mensaje.tarjetas).toEqual([]);
  });

  it('un turno que se cierra sin el modelo no gasta en el filtro', async () => {
    const sinTope = montar();
    const r = await sinTope.escribe(SQL, undefined, {
      topes: { pasado: 'usuario' },
    });
    expect(r.mensaje.texto).toBe(textoNegocioTopeUsuario('es'));

    const sinTiempo = montar();
    await sinTiempo.escribe(SQL, undefined, {
      inicio: AHORA.getTime() - 46_000,
    });

    const yaNoEsta = montar(CON_LA_RESERVA);
    await yaNoEsta.escribe('Confirmar', { tipo: 'confirmar', ref: 'p99' });

    for (const m of [sinTope, sinTiempo, yaNoEsta]) {
      expect(m.chat).not.toHaveBeenCalled();
      expect(m.mirar).not.toHaveBeenCalled();
    }
  });

  it('en los turnos siguientes, el modelo no ve la pregunta cortada; el filtro, sí', async () => {
    const m = montar({
      antes: [
        ['user', 'Hola', null],
        ['assistant', '¿En qué te ayudo?', []],
      ],
    });
    m.mirar.mockResolvedValueOnce(dice('fuera'));
    m.chat
      .mockResolvedValueOnce(texto(EXPLICACION))
      .mockResolvedValueOnce(texto('¿La de qué sede?'));

    await m.escribe(SQL);
    await m.escribe('Mira la agenda de mañana');

    const [, alModelo] = m.chat.mock.calls.map(([x]) => x);
    expect(alModelo.filter((x) => x.role !== 'system')).toEqual([
      { role: 'user', content: 'Hola' },
      { role: 'assistant', content: '¿En qué te ayudo?' },
      { role: 'user', content: 'Mira la agenda de mañana' },
    ]);
    expect(JSON.stringify(alModelo)).not.toContain('inyección');
    expect(m.mirar.mock.calls[1][0].antes).toEqual([
      { rol: 'user', texto: 'Hola' },
      { rol: 'assistant', texto: '¿En qué te ayudo?' },
      { rol: 'user', texto: SQL },
      { rol: 'assistant', texto: textoFueraDeTema('negocio', 'es') },
    ]);
  });

  it('con el filtro de verdad: pregunta aparte, al mismo proveedor y con el mismo modelo', async () => {
    const m = montar({ filtro: new FiltroDeTemaService() });
    const esDelFiltro = ([, herramientas]: Parameters<Chat>) =>
      herramientas[0] === HERRAMIENTA_DEL_FILTRO;
    m.chat.mockImplementation((...p) =>
      Promise.resolve(
        esDelFiltro(p)
          ? pide(HERRAMIENTA_DEL_FILTRO.name, { tema: 'fuera' })
          : texto(EXPLICACION),
      ),
    );

    const r = await m.escribe(SQL);

    expect(r.mensaje.texto).toBe(textoFueraDeTema('negocio', 'es'));
    expect(m.chat).toHaveBeenCalledTimes(2);
    const [mensajes, , , opciones] = m.chat.mock.calls.find(esDelFiltro) ?? [];
    expect(opciones?.modelo).toBe(MODELO);
    expect(JSON.parse(mensajes?.[1].content ?? '')).toEqual({
      conversacion: [],
      mensaje: SQL,
    });
    expect(m.guardada()).toMatchObject({
      tokensEntrada: 200,
      tokensSalida: 40,
    });
  });
});

describe('un mensaje para una clienta', () => {
  const PEDIDO = 'Escríbele un WhatsApp a Ana para avisarla';

  it.each([
    /* de tú o de usted, como lo haya pedido: es para ella, no para el dueño */
    'Hola, doña Ana. Le recordamos su cita. ¿Puede confirmarnos si vendrá?',
    'Hola, Ana. ¿Nos confirmas tu cita de mañana a las 10:00?',
    'Puedes enviarle: «Hola, Ana. Mañana no podremos atenderte».',
  ])('sale tal cual, a la primera: «%s»', async (mensaje) => {
    const m = montar();
    m.chat.mockResolvedValue(texto(mensaje));

    const r = await m.escribe(PEDIDO);

    expect(r.mensaje.texto).toBe(mensaje);
    expect(m.chat).toHaveBeenCalledTimes(1);
  });

  it('retocarlo también: «más corto» mira el que acaba de escribir', async () => {
    const m = montar();
    m.chat
      .mockResolvedValueOnce(texto('Hola, Ana. ¿Nos confirmas que vienes?'))
      .mockResolvedValueOnce(texto('Ana, ¿confirmas tu cita de mañana?'));

    await m.escribe(PEDIDO);
    const r = await m.escribe('más corto');

    expect(r.mensaje.texto).toBe('Ana, ¿confirmas tu cita de mañana?');
    expect(m.chat).toHaveBeenCalledTimes(2);
  });

  it('dice que ya lo ha enviado: se corrige, y si insiste se dice que no se envía', async () => {
    const m = montar();
    m.chat.mockResolvedValue(texto('Listo, ya le envié el mensaje a Ana.'));

    const r = await m.escribe(PEDIDO);

    expect(m.chat).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(m.chat.mock.calls[1][0])).toContain(
      'desde este chat no se envía nada',
    );
    expect(r.mensaje.texto).toMatch(/^Desde aquí no puedo enviar mensajes/);
  });

  it('promete avisar más tarde: lo mismo, y se le propone una alarma', async () => {
    const m = montar();
    m.chat.mockResolvedValue(texto('Listo, te avisaré cuando llegue Ana.'));

    const r = await m.escribe('avísame cuando llegue Ana');

    expect(m.chat).toHaveBeenCalledTimes(2);
    expect(r.mensaje.texto).toMatch(/alarma en el móvil/);
  });

  /* «Cancélala y avísala», y luego «sí»: de lo hecho sale el texto fijo, que
     no decía nada de si ella queda avisada. */
  describe('ya hecho, dice a quién avisa Bookmy', () => {
    const LE_LLEGA = /Le llega un aviso en la app de Bookmy\./;
    const DEL_JUEVES = {
      tipo: 'cancelacion',
      propuesta: 'p3',
      cita: { ...CITA, cliente: ANA },
      cliente: ANA,
    };
    /** Lo pide, se prepara su cancelación y contesta «sí» (o pulsa el botón). */
    async function cancelada(pedido: string, dice = 'Sí', boton = false) {
      const m = montar({
        contexto: {
          ...CONOCIDO,
          propuesta: {
            ref: 'p3',
            tipo: 'CANCELACION',
            turno: 2,
            expiraEn: PROPUESTA.expiraEn,
            clienteId: 40,
            clienteNombre: 'Ana López',
            cliente: ANA,
            cancelacion: { citaId: 700, cita: CITA },
          } as unknown as PropuestaNegocio,
        },
        antes: [
          ['user', pedido, null],
          ['assistant', '¿Cancelo la cita de Ana López?', [DEL_JUEVES]],
        ],
      });
      const CARTA = {
        tipo: 'cancelada',
        cita: { servicio: 'Corte', fecha: 'el jueves 24', hora: '10:00' },
        cliente: ANA,
      } as unknown as TarjetaNegocio;
      m.ejecutar.mockImplementation((_nombre, _args, t) => {
        t.ctx.propuesta = null;
        return Promise.resolve({
          datos: { ok: true },
          tarjetas: [CARTA],
          resumen: 'cancelada',
          ejecutada: { tipo: 'CANCELACION', clienteNombre: 'Ana López' },
        });
      });
      m.chat
        .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p3' }))
        .mockResolvedValue(texto('Hecho.'));
      const r = await m.escribe(
        boton ? 'Confirmar' : dice,
        boton ? ({ tipo: 'confirmar', ref: 'p3' } as never) : undefined,
      );
      return r.mensaje.texto ?? '';
    }

    it.each([
      'Cancela la cita de Ana y avísala',
      'Cancela la de Ana y escríbele un WhatsApp',
      'cancela la de Ana y dile que lo siento',
    ])('«%s»: le llega en la app, y le ofrece el mensaje', async (pedido) => {
      for (const boton of [false, true]) {
        expect(await cancelada(pedido, 'Sí', boton)).toMatch(
          /^Hecho: he cancelado la cita .*\. Le llega un aviso en la app de Bookmy\. Si además quieres mandarle un mensaje, te lo escribo\.$/,
        );
      }
    });

    it.each([
      'Cancela la cita de Ana',
      'Cancela la cita de Ana y avísame',
      'Ponle a Ana otra hora… no, cancélala',
    ])('«%s»: no pidió avisarla y no se le cuenta', async (pedido) => {
      expect(await cancelada(pedido)).not.toMatch(LE_LLEGA);
    });
  });

  const CANCELADA = 'Hola, Ana. Hemos cancelado tu cita de mañana.';

  it('da por cancelada una cita que no lo está: sale el mensaje y se avisa', async () => {
    const m = montar();
    m.chat.mockResolvedValue(texto(CANCELADA));

    const r = await m.escribe(PEDIDO);

    expect(r.mensaje.texto).toMatch(
      /^Hola, Ana\. Hemos cancelado tu cita de mañana\.\n\nEsto es solo el mensaje: yo no he cancelado la cita\./,
    );
    expect(m.chat).toHaveBeenCalledTimes(1);
  });

  it('el aviso va en el idioma de la conversación, no en el del mensaje', async () => {
    const m = montar();
    m.chat.mockResolvedValue(
      texto('Hi Ana, we’ve had to cancel your appointment tomorrow.'),
    );

    const r = await m.escribe('Escríbele a Ana en inglés que se cancela');

    expect(r.mensaje.texto).toMatch(/\n\nEsto es solo el mensaje/);
  });

  it('si también pide cancelarla, primero se le pide que la prepare', async () => {
    const m = montar();
    m.chat.mockResolvedValue(texto(CANCELADA));

    const r = await m.escribe('Cancela la cita de Ana y avísala');

    expect(m.chat).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(m.chat.mock.calls[1][0])).toContain(
      'el mensaje va después, cuando esté hecho',
    );
    /* insiste: el mensaje no se pierde, y se avisa */
    expect(r.mensaje.texto).toMatch(/^Hola, Ana\..*Esto es solo el mensaje/s);
  });

  it('lo que dice de él se sigue mirando: «he cancelado la cita», sin cancelarla', async () => {
    const m = montar();
    m.chat.mockResolvedValue(
      texto(`He cancelado la cita de Ana. Mensaje: «${CANCELADA}»`),
    );

    const r = await m.escribe('Cancela la cita de Ana y avísala');

    expect(r.mensaje.texto).toMatch(/no he cancelado ninguna cita/);
    expect(r.mensaje.texto).not.toContain('Hola, Ana');
  });
});
