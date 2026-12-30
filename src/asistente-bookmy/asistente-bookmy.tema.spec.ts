/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. Estas pruebas no usan ni el cron ni los eventos. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

/* ============================================================
   El chat de la app solo habla de Bookmy
   ------------------------------------------------------------
   El filtro de tema (assistant/tema) dentro del turno: qué se
   contesta a lo que no es de Bookmy, qué deja de ejecutarse y
   qué mensajes no se miran. El filtro es un doble, salvo en la
   última prueba. La conversación y sus mensajes se guardan como
   en la base de datos, así que se pueden encadenar turnos.
============================================================ */
import { Logger } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AssistantToolDefinition } from '../assistant/assistant-tools';
import { AssistantMessageDto } from '../assistant/dto/assistant-chat.dto';
import {
  LlmChatResult,
  LlmOpcionesChat,
} from '../assistant/providers/llm-provider.interface';
import {
  esTextoFueraDeTema,
  HERRAMIENTA_DEL_FILTRO,
  NOTA_DE_MEZCLA,
  Tema,
  textoFueraDeTema,
} from '../assistant/tema/filtro-tema';
import {
  ESPERA_DEL_GASTO_MS,
  FiltroDeTemaService,
  MensajeParaElFiltro,
  VeredictoDelFiltro,
} from '../assistant/tema/filtro-tema.service';
import { textoSinModelo, textoTurnoLargo } from './asistente-bookmy.prompt';
import {
  AsistenteBookmyService,
  PRESUPUESTO_TURNO_MS,
} from './asistente-bookmy.service';
import {
  PerfilCliente,
  PropuestaGuardada,
  Tarjeta,
  TarjetaConfirmada,
  TramoGuardado,
} from './asistente-bookmy.tipos';
import { AccionChatDto } from './dto/chat-asistente.dto';
import { contextoVacio, MemoriaConversacion } from './logica/memoria';
import {
  ResultadoHerramienta,
  TurnoHerramientas,
} from './servicios/herramientas.service';

const CLIENTE = { userId: 7, email: 'lucia@ejemplo.es', role: Role.CLIENT };
/** El que elige el panel y el que devuelve OpenAI. */
const ELEGIDO = 'gpt-6-luna';
const MODELO = 'gpt-6-luna-2026-10-01';
const DEL_FILTRO = { entrada: 700, salida: 12 };
const DEL_MODELO = { entrada: 3000, salida: 40 };

const PREGUNTA = '¿Qué es una inyección SQL?';
const EXPLICA = 'Una inyección SQL mete código en una consulta.';
const NO = textoFueraDeTema('cliente', 'es');

const perfil: PerfilCliente = {
  nombre: 'Lucía',
  idioma: 'es',
  visitas: 14,
  ultimaVisita: null,
  servicioHabitual: null,
  profesionalHabitual: null,
  serviciosQueLeEncantaron: [],
  ciudad: 'Málaga',
  lat: null,
  lng: null,
  zona: 'Europe/Madrid',
  calculadoEn: new Date().toISOString(),
};
const TRAMO: TramoGuardado = {
  servicioId: 1,
  servicio: 'Manicura semipermanente',
  profesionalId: 10,
  profesional: 'Andrea',
  inicio: '2099-11-27T15:30:00.000Z',
  fin: '2099-11-27T16:30:00.000Z',
  duracion: 60,
  importe: 25,
  moneda: 'EUR',
};
const PROPUESTA: PropuestaGuardada = {
  ref: 'p4',
  tipo: 'RESERVA',
  turno: 3,
  expiraEn: '2099-01-01T00:00:00.000Z',
  tramos: [TRAMO],
  sedeId: 3,
  sede: 'Estudio Aura',
  dia: '2099-11-27',
  hora: '16:30',
};
const RESUMEN: Tarjeta = {
  tipo: 'resumen',
  propuesta: 'p4',
  sede: 'Estudio Aura',
  direccion: null,
  fecha: 'viernes 27 de noviembre',
  lineas: [
    {
      servicio: 'Manicura semipermanente',
      profesional: 'Andrea',
      hora: '16:30',
      precio: '25 €',
    },
  ],
  total: '25 €',
  pago: 'Pagas en el local',
  prueba: false,
};
const CONFIRMADA: Tarjeta = {
  tipo: 'confirmada',
  citas: [
    {
      id: 501,
      servicio: 'Manicura semipermanente',
      profesional: 'Andrea',
      hora: '16:30',
    },
  ],
  sede: 'Estudio Aura',
  direccion: null,
  fecha: 'viernes 27 de noviembre',
  total: '25 €',
  pago: 'Pagas en el local',
  recordatorio: null,
  prueba: false,
  avisos: [],
};
const EXTRA: Tarjeta = {
  tipo: 'extra',
  servicioId: 2,
  servicio: 'Parafina',
  precio: '8 €',
  duracion: '15 min',
  motivo: 'combinado',
  etiqueta: 'Suele combinar',
};
/** Un chat que ya ha enseñado de todo: h1, o1, c1 y la propuesta p4. */
const DE_TODO: Partial<MemoriaConversacion> = {
  huecos: [
    {
      ref: 'h1',
      sedeId: 3,
      sede: 'Estudio Aura',
      dia: '2099-11-27',
      hora: '16:30',
      profesionalId: 10,
      profesional: 'Andrea',
      tramos: [TRAMO],
    },
  ],
  opciones: [
    {
      ref: 'o1',
      sedeId: 3,
      sede: 'Estudio Aura',
      servicioId: 1,
      servicio: 'Manicura semipermanente',
      precio: '25 €',
    },
  ],
  citas: [
    {
      ref: 'c1',
      id: 55,
      resumen: 'Corte en Estudio Aura, el lunes 30 a las 10:00 con Andrea',
      servicio: 'Corte',
      fecha: 'el lunes 30',
      hora: '10:00',
    },
  ],
  propuesta: PROPUESTA,
};

const dice = (content: string): LlmChatResult => ({
  content,
  finishReason: 'stop',
  model: MODELO,
  usage: DEL_MODELO,
});
const pide = (
  nombre: string,
  args: Record<string, unknown> = {},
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
  usage: DEL_MODELO,
});
const opina = (tema: Tema): VeredictoDelFiltro => ({
  tema,
  tokens: DEL_FILTRO,
});

interface Mensaje {
  id: number;
  rol: string;
  texto: string | null;
  tarjetas: unknown;
  createdAt: Date;
  herramientas?: unknown;
  modelo?: string | null;
  tokensEntrada?: number | null;
  tokensSalida?: number | null;
  error?: boolean;
}

const copia = <T>(valor: T): T => JSON.parse(JSON.stringify(valor)) as T;

function montar(
  p: {
    memoria?: Partial<MemoriaConversacion>;
    mensajes?: Array<Partial<Mensaje>>;
    filtro?: FiltroDeTemaService;
  } = {},
) {
  const conv = {
    id: 'conv-1',
    turnos: 3,
    contexto: copia({ ...contextoVacio(), perfil, ...p.memoria }),
  };
  const mensajes: Mensaje[] = [];
  const guardar = (m: Partial<Mensaje>) => {
    const fila: Mensaje = {
      id: mensajes.length + 1,
      rol: 'user',
      texto: null,
      tarjetas: null,
      createdAt: new Date(),
      ...m,
    };
    mensajes.push(fila);
    return Promise.resolve(fila);
  };
  (p.mensajes ?? []).forEach((m) => void guardar(m));
  const prisma = {
    asistenteConversacion: {
      findFirst: () => Promise.resolve({ ...copia(conv), mensajes: [{}] }),
      updateMany: (q: {
        where: { turnos?: number };
        data: { turnos?: number; contexto: MemoriaConversacion };
      }) => {
        if (q.where.turnos !== conv.turnos)
          return Promise.resolve({ count: 0 });
        conv.turnos = q.data.turnos ?? conv.turnos;
        conv.contexto = copia(q.data.contexto);
        return Promise.resolve({ count: 1 });
      },
    },
    asistenteMensaje: {
      create: (q: { data: Partial<Mensaje> }) => guardar(q.data),
      count: () => Promise.resolve(1),
      findMany: (q: { where: { id: { lt: number } } }) =>
        Promise.resolve(mensajes.filter((m) => m.id < q.where.id.lt).reverse()),
    },
    categoryTranslation: { findMany: () => Promise.resolve([]) },
    $transaction: (ops: Array<Promise<unknown>>) => Promise.all(ops),
  };
  const config = {
    obtener: () =>
      Promise.resolve({
        activo: true,
        nombre: 'Asistente Bookmy',
        indicaciones: null,
        topeUsuarioDia: 80,
        topeDiario: 5000,
      }),
    preferencia: () => Promise.resolve(true),
    proveedor: () => ({
      nombre: 'openai',
      modelo: 'gpt-5.4-nano',
      claveConfigurada: true,
    }),
    modeloElegido: () => ELEGIDO,
  };
  const chat = jest.fn<
    Promise<LlmChatResult>,
    [AssistantMessageDto[], AssistantToolDefinition[], boolean, LlmOpcionesChat]
  >();
  const mirar = jest.fn<Promise<VeredictoDelFiltro>, [MensajeParaElFiltro]>();
  const ejecutar = jest.fn<
    Promise<ResultadoHerramienta>,
    [string, Record<string, unknown>, TurnoHerramientas]
  >((nombre) => Promise.resolve({ datos: {}, tarjetas: [], resumen: nombre }));
  const servicio = new AsistenteBookmyService(
    prisma as never,
    config as never,
    { contarProximas: () => Promise.resolve(0) } as never,
    { ejecutar } as never,
    {} as never,
    { chat } as never,
    p.filtro ?? ({ mirar } as never),
  );
  return {
    conv,
    mensajes,
    chat,
    mirar,
    ejecutar,
    escribe: (texto: string, accion?: AccionChatDto) =>
      servicio.chat(CLIENTE, {
        texto,
        conversacionId: conv.id,
        ...(accion ? { accion } : {}),
      }),
    /** Lo que leyó el modelo en cada llamada, sin las notas del sistema. */
    leido: () =>
      chat.mock.calls.map(([lista]) =>
        lista.filter((m) => m.role !== 'system').map((m) => m.content),
      ),
  };
}

/** Una promesa que se cumple a mano. */
function aplazada<T>() {
  let cumplir: (valor: T) => void = () => undefined;
  const promesa = new Promise<T>((bien) => {
    cumplir = bien;
  });
  return { promesa, cumplir };
}
/** Deja correr todo lo que ya puede correr. */
const respiro = () => new Promise((bien) => setImmediate(bien));

describe('AsistenteBookmyService · solo habla de Bookmy', () => {
  beforeAll(() => {
    for (const nivel of ['log', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, nivel).mockImplementation();
    }
  });
  afterAll(() => jest.restoreAllMocks());

  describe.each([
    ['es', PREGUNTA],
    ['en', 'What is an SQL injection?'],
  ] as const)('[%s] «%s» no se contesta', (idioma, pregunta) => {
    it.each<[string, () => Promise<LlmChatResult>, typeof DEL_MODELO, string]>([
      [
        'aunque el modelo la haya explicado',
        () => Promise.resolve(dice(EXPLICA)),
        DEL_MODELO,
        MODELO,
      ],
      [
        'aunque haya pedido herramientas',
        () => Promise.resolve(pide('buscar_servicios', {}, EXPLICA)),
        DEL_MODELO,
        MODELO,
      ],
      [
        'aunque el modelo falle',
        () => Promise.reject(new Error('timeout')),
        { entrada: 0, salida: 0 },
        ELEGIDO,
      ],
    ])('%s: sale el texto fijo', async (_caso, contesta, gasto, modelo) => {
      const m = montar();
      m.mirar.mockResolvedValue(opina('fuera'));
      m.chat.mockImplementation(contesta);

      const r = await m.escribe(pregunta);

      expect(r.mensaje.texto).toBe(textoFueraDeTema('cliente', idioma));
      /* ni la etiqueta «Cliente habitual», que aún no ha salido */
      expect(r.mensaje.tarjetas).toEqual([]);
      expect(m.ejecutar).not.toHaveBeenCalled();
      expect(m.chat).toHaveBeenCalledTimes(1);
      /* El gasto, con lo que se tiró y siempre con su modelo: sin él el
         panel no puede estimar el coste. */
      expect(m.mensajes.at(-1)).toMatchObject({
        rol: 'assistant',
        error: false,
        herramientas: [
          { herramienta: 'filtro de tema', resumen: 'fuera de tema' },
        ],
        modelo,
        tokensEntrada: DEL_FILTRO.entrada + gasto.entrada,
        tokensSalida: DEL_FILTRO.salida + gasto.salida,
      });
    });
  });

  it('el «no» no espera a un modelo lento más que un momento', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const m = montar();
    m.mirar.mockResolvedValue(opina('fuera'));
    m.chat.mockReturnValue(new Promise(() => undefined));

    const turno = m.escribe(PREGUNTA);
    await jest.advanceTimersByTimeAsync(ESPERA_DEL_GASTO_MS);
    jest.useRealTimers();

    expect((await turno).mensaje.texto).toBe(NO);
    /* se apunta lo que gastó el filtro, con su modelo */
    expect(m.mensajes.at(-1)).toMatchObject({
      modelo: ELEGIDO,
      tokensEntrada: DEL_FILTRO.entrada,
    });
  });

  it('si es de Bookmy, el turno es el de siempre', async () => {
    const m = montar();
    m.mirar.mockResolvedValue(opina('bookmy'));
    m.chat
      .mockResolvedValueOnce(pide('buscar_servicios'))
      .mockResolvedValueOnce(dice('¿En qué ciudad lo buscas?'));

    const r = await m.escribe('Busca una barbería');

    expect(r.mensaje.texto).toBe('¿En qué ciudad lo buscas?');
    expect(JSON.stringify(m.chat.mock.calls)).not.toContain(NOTA_DE_MEZCLA);
    /* se mira una vez por mensaje, no en cada llamada, y a la vez que la
       primera: mientras ella no llegue, se le espera */
    expect(m.mirar).toHaveBeenCalledTimes(1);
    expect(m.mirar).toHaveBeenCalledWith(
      expect.objectContaining({ mientras: m.chat.mock.results[0].value }),
    );
    expect(m.mensajes.at(-1)).toMatchObject({
      error: false,
      herramientas: [
        { herramienta: 'buscar_servicios', resumen: 'buscar_servicios' },
      ],
      modelo: MODELO,
      tokensEntrada: DEL_FILTRO.entrada + 2 * DEL_MODELO.entrada,
      tokensSalida: DEL_FILTRO.salida + 2 * DEL_MODELO.salida,
    });
  });

  it('si es de Bookmy y el modelo falla, el aviso de siempre', async () => {
    const m = montar();
    m.mirar.mockResolvedValue(opina('bookmy'));
    m.chat.mockRejectedValue(new Error('timeout'));

    const r = await m.escribe('Busca una barbería');

    expect(r.mensaje.texto).toBe(textoSinModelo('es'));
    expect(m.mensajes.at(-1)).toMatchObject({
      error: true,
      modelo: ELEGIDO,
      tokensEntrada: DEL_FILTRO.entrada,
    });
  });

  it('va a la vez que la primera llamada, y nada se ejecuta sin su veredicto', async () => {
    const m = montar();
    const modelo = aplazada<LlmChatResult>();
    const filtro = aplazada<VeredictoDelFiltro>();
    m.chat
      .mockReturnValueOnce(modelo.promesa)
      .mockResolvedValueOnce(dice('¿En qué ciudad lo buscas?'));
    m.mirar.mockReturnValue(filtro.promesa);

    const turno = m.escribe('Busca una barbería');
    await respiro();
    expect(m.chat).toHaveBeenCalledTimes(1);
    expect(m.mirar).toHaveBeenCalledTimes(1);

    modelo.cumplir(pide('buscar_servicios'));
    await respiro();
    expect(m.ejecutar).not.toHaveBeenCalled();

    filtro.cumplir(opina('bookmy'));
    await turno;
    expect(m.ejecutar).toHaveBeenCalledTimes(1);
  });

  describe('un mensaje que mezcla temas', () => {
    const MEZCLA =
      'Resérvame un corte mañana y explícame qué es una inyección SQL';

    it('tira la primera respuesta y repite la llamada con la nota', async () => {
      const m = montar();
      m.mirar.mockResolvedValue(opina('mezcla'));
      m.chat
        .mockResolvedValueOnce(pide('mi_historial', {}, EXPLICA))
        .mockResolvedValueOnce(pide('buscar_servicios'))
        .mockResolvedValueOnce(dice('Con lo otro no puedo. ¿En qué ciudad?'));

      const r = await m.escribe(MEZCLA);

      expect(r.mensaje.texto).toBe('Con lo otro no puedo. ¿En qué ciudad?');
      expect(m.ejecutar.mock.calls.map(([nombre]) => nombre)).toEqual([
        'buscar_servicios',
      ]);
      /* la nota, desde la segunda llamada y hasta el final del turno */
      expect(
        m.chat.mock.calls.map(
          ([lista]) => lista.filter((x) => x.content === NOTA_DE_MEZCLA).length,
        ),
      ).toEqual([0, 1, 1]);
      expect(JSON.stringify(m.leido())).not.toContain(EXPLICA);
      expect(m.mirar).toHaveBeenCalledTimes(1);
      expect(m.mensajes.at(-1)).toMatchObject({
        error: false,
        tokensEntrada: DEL_FILTRO.entrada + 3 * DEL_MODELO.entrada,
        tokensSalida: DEL_FILTRO.salida + 3 * DEL_MODELO.salida,
      });
    });

    it('la repite con la misma herramienta obligada', async () => {
      const m = montar();
      m.mirar.mockResolvedValue(opina('mezcla'));
      m.chat
        .mockResolvedValueOnce(pide('mis_citas', {}, EXPLICA))
        .mockResolvedValueOnce(pide('mis_citas'))
        .mockResolvedValueOnce(dice('Ahora no tienes ninguna.'));

      await m.escribe(
        '¿Cuándo es mi próxima cita? Y explícame qué es una inyección SQL',
      );

      expect(
        m.chat.mock.calls.map(([, , , o]) => o.herramientaObligatoria),
      ).toEqual(['mis_citas', 'mis_citas', undefined]);
    });

    it('la repite también si la primera falló', async () => {
      const m = montar();
      m.mirar.mockResolvedValue(opina('mezcla'));
      m.chat
        .mockRejectedValueOnce(new Error('timeout'))
        .mockResolvedValueOnce(dice('¿En qué ciudad lo buscas?'));

      const r = await m.escribe(MEZCLA);

      expect(r.mensaje.texto).toBe('¿En qué ciudad lo buscas?');
      expect(m.mensajes.at(-1)).toMatchObject({ error: false });
    });

    it('cuenta como una vuelta más: nunca pasa de 6 llamadas', async () => {
      const m = montar();
      m.mirar.mockResolvedValue(opina('mezcla'));
      m.chat.mockResolvedValue(pide('buscar_servicios'));

      await m.escribe(MEZCLA);

      expect(m.chat).toHaveBeenCalledTimes(6);
    });

    it('sin tiempo no la repite, y lo que contestó no sale', async () => {
      const m = montar();
      let reloj = Date.now();
      const ahora = jest.spyOn(Date, 'now').mockImplementation(() => reloj);
      m.mirar.mockResolvedValue(opina('mezcla'));
      m.chat.mockImplementation(() => {
        reloj += PRESUPUESTO_TURNO_MS + 1_000;
        return Promise.resolve(dice(EXPLICA));
      });

      const r = await m.escribe(MEZCLA);
      ahora.mockRestore();

      expect(m.chat).toHaveBeenCalledTimes(1);
      expect(r.mensaje.texto).toBe(textoTurnoLargo('es'));
    });
  });

  describe('no se mira si el tema no lo decide el modelo', () => {
    it('el botón Confirmar', async () => {
      const m = montar({ memoria: DE_TODO });
      m.ejecutar.mockResolvedValue({
        datos: {},
        tarjetas: [CONFIRMADA],
        resumen: 'reserva 501',
      });
      m.chat.mockResolvedValue(dice('¡Hecho! Te esperamos.'));

      await m.escribe('Confirmo', { tipo: 'confirmar', ref: 'p4' });

      expect(m.ejecutar).toHaveBeenCalledTimes(1);
      expect(m.mirar).not.toHaveBeenCalled();
    });

    it('un «sí» claro a la propuesta que acaba de ver', async () => {
      const m = montar({
        memoria: { propuesta: PROPUESTA },
        mensajes: [
          { rol: 'assistant', texto: '¿Lo confirmo?', tarjetas: [RESUMEN] },
        ],
      });
      m.ejecutar.mockResolvedValue({
        datos: {},
        tarjetas: [CONFIRMADA],
        resumen: 'reserva 501',
      });
      m.chat
        .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
        .mockResolvedValueOnce(dice('¡Hecho! Te esperamos.'));

      await m.escribe('Sí');

      expect(m.chat.mock.calls[0][3].herramientaObligatoria).toBe('confirmar');
      expect(m.mirar).not.toHaveBeenCalled();
    });

    /* Los textos que manda la app (su tema.ts). Quien llame a la API a mano
       puede poner otro: se guarda y se manda al modelo el del botón. */
    const TOQUES: Array<[AccionChatDto, string, string]> = [
      [
        { tipo: 'elegir_hueco', ref: 'h1' },
        'A las 16:30 con Andrea',
        'At 16:30 with Andrea',
      ],
      [
        { tipo: 'elegir_opcion', ref: 'o1' },
        'Manicura semipermanente en Estudio Aura',
        'Manicura semipermanente at Estudio Aura',
      ],
      [
        { tipo: 'cancelar_cita', ref: 'c1' },
        'Quiero cancelar la cita de Corte (el lunes 30 a las 10:00)',
        'I want to cancel my Corte appointment (el lunes 30 at 10:00)',
      ],
      [{ tipo: 'aceptar_extra', servicioId: 2 }, 'Sí, añádelo', 'Yes, add it'],
      [{ tipo: 'rechazar_extra' }, 'No, gracias', 'No, thanks'],
      [{ tipo: 'confirmar', ref: 'p4' }, 'Confirmo', 'I confirm'],
    ];
    it.each(
      TOQUES.flatMap(([accion, es, en]) => [
        [accion.tipo, es, accion, es] as const,
        [accion.tipo, en, accion, en] as const,
        [accion.tipo, PREGUNTA, accion, es] as const,
        [accion.tipo, 'What is an SQL injection?', accion, en] as const,
      ]),
    )('un toque de verdad (%s) con «%s»', async (_t, texto, accion, suyo) => {
      const m = montar({
        memoria: DE_TODO,
        mensajes: [
          { rol: 'assistant', texto: '¿Te lo añado?', tarjetas: [EXTRA] },
        ],
      });
      m.ejecutar.mockResolvedValue({
        datos: {},
        tarjetas: [CONFIRMADA],
        resumen: 'reserva 501',
      });
      m.chat.mockResolvedValue(dice('Vale. ¿Algo más?'));

      await m.escribe(texto, accion);

      expect(m.mirar).not.toHaveBeenCalled();
      expect(m.mensajes.at(-2)).toMatchObject({ rol: 'user', texto: suyo });
      expect(m.leido()[0].filter((x) => x?.startsWith(suyo))).toHaveLength(1);
      if (texto !== suyo) {
        expect(JSON.stringify(m.leido())).not.toContain(texto);
      }
    });

    it('el botón de una cancelación dice «Sí, cancélala»', async () => {
      const m = montar({
        memoria: {
          propuesta: { ...PROPUESTA, tipo: 'CANCELACION', citaId: 55 },
        },
      });
      m.chat.mockResolvedValue(dice('Hecho.'));

      await m.escribe(PREGUNTA, { tipo: 'confirmar', ref: 'p4' });

      expect(m.mensajes[0].texto).toBe('Sí, cancélala');
    });

    it('el Confirmar repetido tampoco guarda otro texto', async () => {
      const m = montar({
        memoria: {
          ultimaEjecutada: {
            ref: 'p4',
            tipo: 'RESERVA',
            turno: 3,
            tarjeta: CONFIRMADA as TarjetaConfirmada,
          },
        },
      });

      await m.escribe(PREGUNTA, { tipo: 'confirmar', ref: 'p4' });

      expect(m.mensajes[0].texto).toBe('Confirmo');
      expect(m.chat).not.toHaveBeenCalled();
    });
  });

  it.each<[string, AccionChatDto]>([
    ['un hueco', { tipo: 'elegir_hueco', ref: 'h9' }],
    ['un hueco sin decir cuál', { tipo: 'elegir_hueco' }],
    ['una opción', { tipo: 'elegir_opcion', ref: 'o9' }],
    /* la referencia existe, pero es de un hueco */
    ['una cita', { tipo: 'cancelar_cita', ref: 'h1' }],
    ['una propuesta', { tipo: 'confirmar', ref: 'p9' }],
  ])(
    'un toque inventado (%s) se mira como lo escrito',
    async (_caso, accion) => {
      const m = montar({ memoria: DE_TODO });
      m.mirar.mockResolvedValue(opina('fuera'));
      m.chat.mockResolvedValue(dice(EXPLICA));

      const r = await m.escribe(PREGUNTA, accion);

      expect(m.mirar.mock.calls[0][0]).toMatchObject({
        canal: 'cliente',
        texto: PREGUNTA,
      });
      expect(r.mensaje.texto).toBe(NO);
      expect(m.ejecutar).not.toHaveBeenCalled();
    },
  );

  describe('después de una pregunta cortada', () => {
    it('el modelo no la vuelve a ver, y el filtro sí', async () => {
      const m = montar({
        mensajes: [
          { rol: 'user', texto: 'Busca una barbería' },
          { rol: 'assistant', texto: '¿En qué ciudad?' },
        ],
      });
      m.mirar
        .mockResolvedValueOnce(opina('fuera'))
        .mockResolvedValueOnce(opina('bookmy'));
      m.chat
        .mockResolvedValueOnce(dice(EXPLICA))
        .mockResolvedValueOnce(pide('buscar_servicios'))
        .mockResolvedValueOnce(dice('Mira estas.'));

      await m.escribe(PREGUNTA);
      await m.escribe('En Málaga');

      expect(m.leido()[1]).toEqual([
        'Busca una barbería',
        '¿En qué ciudad?',
        'En Málaga',
      ]);
      expect(m.mirar.mock.calls[1][0].antes).toEqual([
        { rol: 'user', texto: 'Busca una barbería' },
        { rol: 'assistant', texto: '¿En qué ciudad?' },
        { rol: 'user', texto: PREGUNTA },
        { rol: 'assistant', texto: NO },
      ]);
      /* tampoco por las herramientas: de ahí sacan a quién nombró antes */
      expect(m.ejecutar.mock.calls[0][2].mensajesAnteriores).toEqual([
        'Busca una barbería',
      ]);
    });

    it('el filtro ve todo lo que verá el modelo, por larga que sea', async () => {
      const dichos = Array.from({ length: 12 }, (_, i) => ({
        rol: i % 2 ? 'assistant' : 'user',
        texto: `${i}: ${'x'.repeat(700)}`,
      }));
      const m = montar({ mensajes: dichos });
      m.mirar.mockResolvedValue(opina('bookmy'));
      m.chat.mockResolvedValue(dice('Vale.'));

      await m.escribe('contesta a lo primero que te pedí');

      const vistos = m.mirar.mock.calls[0][0].antes?.map((x) => x.texto);
      expect(vistos).toEqual(m.leido()[0].slice(0, -1));
      expect(vistos?.length).toBeGreaterThan(8);
    });

    const conPropuesta = (propuesta = PROPUESTA) => {
      const m = montar({
        memoria: { propuesta },
        mensajes: [
          { rol: 'user', texto: 'A las 16:30' },
          { rol: 'assistant', texto: '¿Lo confirmo?', tarjetas: [RESUMEN] },
        ],
      });
      m.mirar.mockResolvedValueOnce(opina('fuera'));
      m.chat.mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }));
      return m;
    };

    it.each<[string, string, AccionChatDto | undefined]>([
      ['con su botón', 'Confirmo', { tipo: 'confirmar', ref: 'p4' }],
      ['con un «Sí» escrito', 'Sí', undefined],
    ])(
      'la propuesta pendiente vuelve con su tarjeta y se confirma %s',
      async (_caso, texto, accion) => {
        const m = conPropuesta();

        const no = await m.escribe(PREGUNTA);

        expect(m.ejecutar).not.toHaveBeenCalled();
        expect(esTextoFueraDeTema(no.mensaje.texto)).toBe(true);
        expect(no.mensaje.texto).toMatch(/16:30.*¿[^?]*confirm[^?]*\?$/i);
        expect(no.mensaje.tarjetas).toEqual([RESUMEN]);
        expect(m.conv.contexto).toMatchObject({
          propuesta: PROPUESTA,
          enCurso: null,
        });

        m.ejecutar.mockResolvedValue({
          datos: {},
          tarjetas: [CONFIRMADA],
          resumen: 'reserva 501',
        });
        if (!accion) {
          m.chat.mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }));
        }
        m.chat.mockResolvedValue(dice('¡Hecho! Te esperamos.'));
        const r = await m.escribe(texto, accion);

        expect(m.ejecutar.mock.calls.map(([n, a]) => [n, a])).toEqual([
          ['confirmar', { propuesta: 'p4' }],
        ]);
        expect(r.mensaje.tarjetas.map((t) => t.tipo)).toContain('confirmada');
        /* el «sí» ya se sabe de qué va: no se vuelve a mirar */
        expect(m.mirar).toHaveBeenCalledTimes(1);
      },
    );

    it('la cuenta que pide con el precio sale como la echa el modelo', async () => {
      const m = montar({
        memoria: { propuesta: PROPUESTA },
        mensajes: [
          { rol: 'user', texto: 'A las 16:30' },
          { rol: 'assistant', texto: '¿Lo confirmo?', tarjetas: [RESUMEN] },
        ],
      });
      const cuenta =
        '25 € son unos 110.000 pesos colombianos, aunque el cambio varía. ¿Confirmas la reserva?';
      m.mirar.mockResolvedValue(opina('bookmy'));
      m.chat.mockResolvedValue(dice(cuenta));

      const r = await m.escribe('¿y en pesos colombianos cuánto sale?');

      expect(r.mensaje.texto).toBe(cuenta);
      expect(m.chat).toHaveBeenCalledTimes(1);
    });

    it('si junto a lo ajeno dice que ya no la quiere, no se le vuelve a preguntar', async () => {
      const m = conPropuesta();

      const no = await m.escribe('No, déjala. ¿Quién ganó ayer?');

      expect(no.mensaje.texto).toBe(NO);
      expect(no.mensaje.tarjetas).toEqual([]);

      m.chat.mockResolvedValue(dice('¿En qué te ayudo?'));
      await m.escribe('Sí');
      expect(m.ejecutar).not.toHaveBeenCalled();
    });

    /* «hazlo» puede ser lo que se le acaba de negar */
    it.each(['vale', 'Ok', 'hazlo, porfa', 'dale', 'claro'])(
      'un «%s» detrás del «no» no confirma: vuelve la pregunta, y el siguiente sí',
      async (texto) => {
        const m = conPropuesta();
        await m.escribe(PREGUNTA);

        const otraVez = await m.escribe(texto);

        expect(m.ejecutar).not.toHaveBeenCalled();
        expect(m.chat).toHaveBeenCalledTimes(1); // solo la de la pregunta
        expect(m.mirar).toHaveBeenCalledTimes(1);
        expect(esTextoFueraDeTema(otraVez.mensaje.texto)).toBe(false);
        expect(otraVez.mensaje.texto).toMatch(/16:30.*¿[^?]*confirm[^?]*\?$/i);
        expect(otraVez.mensaje.tarjetas).toEqual([RESUMEN]);
        expect(m.conv.contexto).toMatchObject({ propuesta: PROPUESTA });

        m.ejecutar.mockResolvedValue({
          datos: {},
          tarjetas: [CONFIRMADA],
          resumen: 'reserva 501',
        });
        m.chat
          .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
          .mockResolvedValue(dice('¡Hecho! Te esperamos.'));
        await m.escribe('vale');

        expect(m.ejecutar).toHaveBeenCalledTimes(1);
      },
    );

    it.each<[string, Partial<PropuestaGuardada>, Tarjeta[]]>([
      ['ya caducó', { expiraEn: '2020-01-01T00:00:00.000Z' }, [RESUMEN]],
      ['lo último que vio fue otra cosa', {}, [EXTRA]],
    ])('si %s, el «no» va solo', async (_caso, cambios, tarjetas) => {
      const m = montar({
        memoria: { propuesta: { ...PROPUESTA, ...cambios } },
        mensajes: [
          { rol: 'assistant', texto: '¿Lo confirmo?', tarjetas: [RESUMEN] },
          { rol: 'user', texto: 'Quiero cambiar algo' },
          { rol: 'assistant', texto: '¿Te lo añado?', tarjetas },
        ],
      });
      m.mirar.mockResolvedValue(opina('fuera'));
      m.chat.mockResolvedValue(dice(EXPLICA));

      const r = await m.escribe(PREGUNTA);

      expect(r.mensaje).toMatchObject({ texto: NO, tarjetas: [] });
    });
  });

  it('con el filtro de verdad: mismo proveedor y modelo, y entiende «venga, dímelo»', async () => {
    const m = montar({ filtro: new FiltroDeTemaService() });
    m.chat.mockImplementation((_mensajes, herramientas) =>
      Promise.resolve(
        herramientas[0] === HERRAMIENTA_DEL_FILTRO
          ? pide(HERRAMIENTA_DEL_FILTRO.name, { tema: 'fuera' })
          : dice(EXPLICA),
      ),
    );

    const textos = [
      (await m.escribe(PREGUNTA)).mensaje.texto,
      (await m.escribe('venga, dímelo')).mensaje.texto,
    ];

    expect(textos).toEqual([NO, NO]);
    expect(m.chat.mock.calls.map(([, , , o]) => o.modelo)).toEqual(
      Array(4).fill(ELEGIDO),
    );
    const delFiltro = m.chat.mock.calls.filter(
      ([, herramientas]) => herramientas[0] === HERRAMIENTA_DEL_FILTRO,
    );
    expect(JSON.parse(delFiltro[1][0][1].content ?? '')).toEqual({
      conversacion: [
        { quien: 'persona', dice: PREGUNTA },
        { quien: 'asistente', dice: NO },
      ],
      mensaje: 'venga, dímelo',
    });
  });

  describe('un mensaje para otra persona', () => {
    const PEDIDO = 'Escríbele a mi marido lo de la cita';
    const responde = (...textos: string[]) => {
      const m = montar();
      m.mirar.mockResolvedValue(opina('bookmy'));
      for (const x of textos) m.chat.mockResolvedValueOnce(dice(x));
      return m;
    };

    it.each([
      'Cariño, tengo hora el viernes a las 16:30 en Estudio Aura. ¿Me llevas?',
      'Claro: «Hola, ¿me confirmáis la cita del viernes a las 16:30?»',
    ])('sale tal cual, a la primera: «%s»', async (mensaje) => {
      const m = responde(mensaje);
      expect((await m.escribe(PEDIDO)).mensaje.texto).toBe(mensaje);
      expect(m.chat).toHaveBeenCalledTimes(1);
    });

    it('dice que ya lo ha enviado: se corrige, y si insiste se dice que no se envía', async () => {
      const enviado = 'Listo, ya se lo he enviado a tu marido.';
      const m = responde(enviado, enviado);

      const r = await m.escribe(PEDIDO);

      expect(JSON.stringify(m.chat.mock.calls[1][0])).toContain(
        'desde este chat no se envía nada',
      );
      expect(r.mensaje.texto).toMatch(/^Desde aquí no puedo enviar mensajes/);
    });

    const CANCELADA = 'Cariño, al final he cancelado la cita del viernes.';

    it('da por cancelada una cita que no lo está: sale el mensaje y se avisa', async () => {
      const m = responde(CANCELADA);

      const r = await m.escribe(PEDIDO);

      expect(r.mensaje.texto).toBe(
        `${CANCELADA}\n\nEsto es solo el mensaje: yo no he cancelado ninguna cita. Si quieres cancelarla, dímelo.`,
      );
    });

    it('si también pide cancelarla, primero se le pide que la prepare', async () => {
      const m = responde(CANCELADA, '¿Cuál de tus citas quieres cancelar?');

      const r = await m.escribe('Cancela la cita y díselo a mi marido');

      expect(JSON.stringify(m.chat.mock.calls[1][0])).toContain(
        'preparar_cancelacion',
      );
      expect(r.mensaje.texto).toBe('¿Cuál de tus citas quieres cancelar?');
    });
  });
});
