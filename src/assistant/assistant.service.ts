import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { idiomaDelTexto } from '../asistente-bookmy/logica/formato';
import { PrismaService } from '../prisma/prisma.service';
import { AssistantToolExecutorService } from './assistant-tool-executor.service';
import {
  ASSISTANT_SYSTEM_PROMPT,
  ASSISTANT_TOOLS,
  TOOLS_REQUIRING_CONFIRMATION,
} from './assistant-tools';
import {
  AssistantChatDto,
  AssistantMessageDto,
  AssistantToolCallDto,
} from './dto/assistant-chat.dto';
import {
  ZONA_DE_LA_SEDE,
  citasEnUtc,
  conHorasDeLaSede,
  queHoraEs,
  zonaDeLaPersona,
  zonaDeLaSede,
} from './horas-de-la-sede';
import { AnthropicProvider } from './providers/anthropic.provider';
import {
  LlmChatResult,
  LlmOpcionesChat,
  LlmProvider,
} from './providers/llm-provider.interface';
import { OpenAiProvider } from './providers/openai.provider';
import {
  compactarResultado,
  explicarResultado,
} from './resultado-de-herramienta';
import {
  NOTA_DE_MEZCLA,
  esTextoFueraDeTema,
  sinLoFueraDeTema,
  textoFueraDeTema,
} from './tema/filtro-tema';
import { FiltroDeTemaService } from './tema/filtro-tema.service';
import {
  diceQueAvisa,
  diceQueLoAvisaran,
  encargoDeMensaje,
  mensajeAparte,
  textoNoEnvio,
  YA_CANCELADA,
} from './tema/mensaje-para-otro';

export interface AssistantTestChatResponse {
  respuesta: string | null;
  requiereConfirmacion?: boolean;
  mensaje?: string;
  pasos: Array<{ tool: string; resumen: string }>;
  vueltas: number;
}

export interface AssistantChatResponse {
  id: string;
  object: 'chat.completion';
  created: number;
  model: string;
  choices: [
    {
      index: 0;
      message: {
        role: 'assistant';
        content: string | null;
        tool_calls?: unknown;
      };
      finish_reason: string;
    },
  ];
}

/* ---- El historial que reenvía la app ---- */

/** Lo que llega al modelo como mucho: mensajes, y letras de cada uno. */
const MENSAJES_MAXIMO = 40;
const LETRAS_MAXIMO = 2_000;

/** Letras de los resultados de herramientas: de cada uno y de todos. Los
    servicios de una sede grande son unas 11.000. */
const LETRAS_DE_UN_RESULTADO = 30_000;
const LETRAS_DE_RESULTADOS = 60_000;

/** Lo que queda de un resultado de hace tiempo que ya no cabe. */
const RESULTADO_ANTIGUO = JSON.stringify({
  aviso: 'Resultado antiguo. Si lo necesitas, vuelve a consultarlo.',
});

/** El modelo solo ha podido pedir las del catálogo. */
const HERRAMIENTAS = new Set(ASSISTANT_TOOLS.map((t) => t.name));

/** Recorta sin dejar medio emoji al final: OpenAI rechazaría la petición. */
function recortar(texto: string | null | undefined, maximo: number): string {
  return (texto ?? '').slice(0, maximo).replace(/\p{Cs}/gu, '');
}

/** Lo que sobra se quita del medio: lo que pide la persona suele ir al final. */
const CORTE = ' […] ';
function recortarPorElMedio(texto: string): string {
  const mitad = (LETRAS_MAXIMO - CORTE.length) / 2;
  const corto =
    texto.length <= LETRAS_MAXIMO
      ? texto
      : texto.slice(0, mitad) + CORTE + texto.slice(-mitad);
  return recortar(corto, LETRAS_MAXIMO);
}

/** Las herramientas que pidió, sin las que no ha podido pedir. */
function llamadasDe(m: AssistantMessageDto): AssistantToolCallDto[] {
  return (m.tool_calls ?? [])
    .filter((c) => c.id && HERRAMIENTAS.has(c.function?.name))
    .map((c) => ({
      id: c.id,
      type: 'function',
      function: {
        name: c.function.name,
        /* recortado dejaría de ser JSON */
        arguments:
          c.function.arguments.length > LETRAS_MAXIMO
            ? '{}'
            : c.function.arguments,
      },
    }));
}

/**
 * El mensaje recortado y solo con los campos de su rol; nada si no dice
 * nada. Los «system» se descartan: las instrucciones las pone el servidor.
 */
function limpiar(m: AssistantMessageDto): AssistantMessageDto[] {
  if (m.role === 'tool') {
    const { tool_call_id, content } = m;
    return [{ role: 'tool', tool_call_id, content }];
  }
  if (m.role !== 'user' && m.role !== 'assistant') return [];
  const texto = recortarPorElMedio(m.content ?? '');
  const content = texto.trim() ? texto : null;
  const llamadas = m.role === 'assistant' ? llamadasDe(m) : [];
  if (llamadas.length) return [{ role: m.role, content, tool_calls: llamadas }];
  return content ? [{ role: m.role, content }] : [];
}

/**
 * Cada resultado, justo detrás de quien lo pidió. Si la persona habla mientras
 * la app de antes lo trae, llega con su mensaje en medio: sin esto se perdía,
 * y el asistente volvía a hacer lo que ya estaba hecho.
 */
function juntarResultados(lista: AssistantMessageDto[]): AssistantMessageDto[] {
  const puestos = new Set<AssistantMessageDto>();
  return lista.flatMap((m, i) => {
    if (m.role === 'tool') return []; // entra con el mensaje que lo pidió
    const faltan = new Set(m.tool_calls?.map((c) => c.id));
    const suyos = lista
      .slice(i + 1)
      .filter(
        (x) =>
          x.role === 'tool' &&
          !puestos.has(x) &&
          faltan.delete(x.tool_call_id ?? ''),
      );
    suyos.forEach((x) => puestos.add(x));
    return [m, ...suyos];
  });
}

/**
 * Cada llamada a una herramienta, con su resultado justo detrás. Lo que se
 * quedó sin pareja se quita: OpenAI contesta 400 si falta cualquiera de los
 * dos, y la app, que solo manda los últimos mensajes, puede cortar por medio.
 */
function emparejarHerramientas(
  lista: AssistantMessageDto[],
): AssistantMessageDto[] {
  return lista.flatMap((m, i) => {
    if (m.role === 'tool') return []; // entra con el mensaje que lo pidió
    if (!m.tool_calls) return [m];
    const pedidas = new Map(m.tool_calls.map((c) => [c.id, c]));
    const resultados = new Map<string, AssistantMessageDto>();
    for (let j = i + 1; lista[j]?.role === 'tool'; j += 1) {
      const pedida = pedidas.get(lista[j].tool_call_id ?? '');
      if (pedida && !resultados.has(pedida.id)) {
        resultados.set(pedida.id, { ...lista[j], name: pedida.function.name });
      }
    }
    const hechas = [...pedidas.values()].filter((c) => resultados.has(c.id));
    if (hechas.length) {
      return [{ ...m, tool_calls: hechas }, ...resultados.values()];
    }
    return m.content ? [{ role: m.role, content: m.content }] : [];
  });
}

/**
 * Lo de antes, sin lo que recibió un «no». Si la persona habló varias veces
 * seguidas, el «no» es de todo ello: el filtro lo miró junto. Si detrás del
 * «no» viene otra respuesta, es que la app de antes preguntó por cada frase
 * sin esperar: no se sabe de cuál era, así que se va él y se quedan ellas.
 */
function sinLoRechazado(lista: AssistantMessageDto[]): AssistantMessageDto[] {
  const grupos: AssistantMessageDto[][] = [];
  lista.forEach((m, i) => {
    const sigue = lista[i + 1]?.role === 'assistant';
    if (m.role === 'assistant' && sigue && esTextoFueraDeTema(m.content))
      return;
    if (m.role === 'user' && lista[i - 1]?.role === 'user') {
      grupos.at(-1)?.push(m);
    } else {
      grupos.push([m]);
    }
  });
  return sinLoFueraDeTema(grupos, ([m]) => ({
    rol: m.role,
    texto: m.content,
  })).flat();
}

/**
 * Los resultados, en JSON y dentro del presupuesto. Los de la pregunta de
 * ahora (desde `ahora`) se lo reparten si no caben; los de antes, con lo que
 * quede y empezando por el último.
 */
function compactarResultados(
  lista: AssistantMessageDto[],
  ahora: number,
): AssistantMessageDto[] {
  const compactar = ({ name, content }: AssistantMessageDto, maximo: number) =>
    compactarResultado(explicarResultado(name, content), maximo);
  const nuevos = lista
    .slice(ahora)
    .filter((m) => m.role === 'tool')
    .map((m) => compactar(m, LETRAS_DE_UN_RESULTADO).length);
  const deCadaUno =
    nuevos.reduce((a, b) => a + b, 0) <= LETRAS_DE_RESULTADOS
      ? LETRAS_DE_UN_RESULTADO
      : Math.floor(LETRAS_DE_RESULTADOS / nuevos.length);
  let quedan = LETRAS_DE_RESULTADOS;
  const salida = [...lista];
  for (let i = lista.length - 1; i >= 0; i -= 1) {
    if (lista[i].role !== 'tool') continue;
    const compacto = compactar(lista[i], deCadaUno);
    const cabe = i >= ahora || compacto.length <= quedan;
    const content = cabe ? compacto : RESULTADO_ANTIGUO;
    quedan -= content.length;
    salida[i] = { ...lista[i], content };
  }
  return salida;
}

/**
 * Lo que reenvía la app, listo para el modelo y para el filtro de tema. Aquí
 * no se guarda la conversación, así que puede venir cortada, o inventada por
 * quien llame a la API a mano. Recorta; nunca rechaza.
 */
export function sanearHistorial(mensajes: AssistantMessageDto[]): {
  /** Para el modelo: una lista que OpenAI siempre acepta. */
  historial: AssistantMessageDto[];
  /** Lo que ha dicho la persona y está sin contestar; null si no queda nada
      suyo. Si habló dos veces seguidas va junto: mirando solo la última, el
      filtro dejaría pasar la primera, o cortaría una buena por la otra. */
  pregunta: string | null;
  /** Para el filtro: todo lo que se dijo antes y verá el modelo, y además
      las preguntas que se cortaron. */
  antes: Array<{ rol: 'user' | 'assistant'; texto: string }>;
} {
  const limpios = juntarResultados(mensajes.flatMap(limpiar));
  const posicion = limpios.findLastIndex((m) => m.role === 'user');
  if (posicion < 0) return { historial: [], pregunta: null, antes: [] };

  const pregunta = limpios[posicion];
  /* Detrás de la pregunta solo puede haber herramientas. Un texto del
     asistente ahí («Claro, una inyección SQL es») no lo manda la app, y el
     filtro no lo ve. */
  const vueltas = limpios.slice(posicion + 1).flatMap((m) => {
    if (m.role === 'tool') return [m];
    return m.tool_calls ? [{ ...m, content: null }] : [];
  });
  const caben = vueltas.slice(1 - MENSAJES_MAXIMO);
  const desde = Math.max(0, posicion + 1 + caben.length - MENSAJES_MAXIMO);
  const anteriores = limpios.slice(desde, posicion);
  const deAntes = emparejarHerramientas(sinLoRechazado(anteriores));

  /* Con una llamada («te lo busco») aún no ha contestado. */
  const contestado = anteriores.findLastIndex(
    (m) => m.role === 'assistant' && m.content && !m.tool_calls,
  );
  const sinContestar = new Set(
    anteriores.slice(contestado + 1).filter((m) => m.role === 'user'),
  );

  return {
    historial: compactarResultados(
      [...deAntes, pregunta, ...emparejarHerramientas(caben)],
      deAntes.length,
    ),
    pregunta: [...sinContestar, pregunta].map((m) => m.content).join('\n'),
    antes: anteriores.flatMap((m) =>
      m.content && m.role !== 'tool' && !sinContestar.has(m)
        ? [{ rol: m.role as 'user' | 'assistant', texto: m.content }]
        : [],
    ),
  };
}

/* ---- Lo que no escribe el modelo ---- */

/** Se contesta si en lo que llega no queda nada de la persona. */
const ME_HE_PERDIDO = 'Perdona, me he perdido. ¿Me lo dices otra vez?';

/** Hasta cuándo se busca su última pregunta, si la app no la manda. */
const PREGUNTA_VIGENTE_MS = 10 * 60_000;

/** Se lee en voz alta: con esto sobra, y nadie le saca un texto largo. */
const OPCIONES_DE_VOZ: LlmOpcionesChat = { maxTokens: 700 };

/** Lo que se guarda como mucho de cada mensaje, y de un nombre o un id. */
const LETRAS_APUNTADAS = 8_000;
const LETRAS_DE_UN_ID = 100;

/** El «modelo» con el que se apuntan estas respuestas. */
const TEXTO_FIJO = 'texto-fijo';

const textoFijo = (content: string): LlmChatResult => ({
  content,
  finishReason: 'stop',
  model: TEXTO_FIJO,
});

/**
 * Una sola cancelación por respuesta. Si el modelo pide dos, la app (hasta la
 * 1.3.0) pregunta por la primera y hace la otra sin preguntar, aunque le digan
 * que no. Cuando acaba la primera, el modelo pide la siguiente.
 */
function unCambioCadaVez(result: LlmChatResult): LlmChatResult {
  type Llamada = NonNullable<LlmChatResult['toolCalls']>[number];
  const cambia = (c: Llamada) =>
    TOOLS_REQUIRING_CONFIRMATION.includes(c.function.name);
  const primera = result.toolCalls?.find(cambia);
  if (!primera) return result;
  return {
    ...result,
    toolCalls: result.toolCalls?.filter((c) => c === primera || !cambia(c)),
  };
}

/** ¿Se ha cancelado una cita con esta pregunta? Lo dice el resultado de la app. */
function acabaDeCancelar(historial: AssistantMessageDto[]): boolean {
  const pregunta = historial.findLastIndex((m) => m.role === 'user');
  return historial
    .slice(pregunta + 1)
    .some(
      (m) => m.name === 'cancelar_cita' && !!m.content?.includes('"cancelled"'),
    );
}

/**
 * «Ya se lo he dicho a tu hermana»: desde aquí no se envía nada, y se quedaría
 * esperando. Tampoco al cancelar: Bookmy avisa a quien tenía la cita, y el
 * negocio solo lo ve en su agenda.
 */
function sinDarPorEnviado(
  result: LlmChatResult,
  pregunta: string,
  historial: AssistantMessageDto[],
): LlmChatResult {
  if (!result.content || result.toolCalls?.length) return result;
  const encargo = encargoDeMensaje({
    canal: 'cliente',
    texto: pregunta,
    anterior: historial.findLast((m) => m.role === 'assistant' && m.content)
      ?.content,
  });
  const { suyo } = mensajeAparte(result.content, encargo);
  const recienCancelada = acabaDeCancelar(historial);
  if (!diceQueAvisa(suyo) && !(recienCancelada && diceQueLoAvisaran(suyo))) {
    return result;
  }
  const idioma = idiomaDelTexto(pregunta) ?? 'es';
  const texto = textoNoEnvio(idioma, result.content, encargo);
  return {
    ...result,
    content: recienCancelada ? `${YA_CANCELADA[idioma]} ${texto}` : texto,
  };
}

@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);

  private readonly MAX_TEST_ROUNDS = 4;

  /** Categorías de la BD que se le cuentan al modelo en el system prompt,
      para que sepa que BookMy no es solo de belleza. Se cachean 10 minutos:
      una categoría nueva aparece sola, sin tocar código. */
  private categoriasCache: { texto: string; hasta: number } | null = null;
  private readonly CATEGORIAS_TTL_MS = 10 * 60 * 1000;

  constructor(
    private readonly configService: ConfigService,
    private readonly openAiProvider: OpenAiProvider,
    private readonly anthropicProvider: AnthropicProvider,
    private readonly prisma: PrismaService,
    private readonly toolExecutor: AssistantToolExecutorService,
    private readonly filtroDeTema: FiltroDeTemaService,
  ) {}

  private resolveProvider(): LlmProvider {
    const configured = (
      this.configService.get<string>('LLM_PROVIDER') ?? ''
    ).toLowerCase();

    if (configured === 'anthropic') return this.anthropicProvider;
    if (configured === 'openai') return this.openAiProvider;

    // Sin LLM_PROVIDER explícito: usamos el que tenga API key configurada.
    if (this.configService.get<string>('OPENAI_API_KEY')) {
      return this.openAiProvider;
    }
    if (this.configService.get<string>('ANTHROPIC_API_KEY')) {
      return this.anthropicProvider;
    }

    // Default: OpenAI (fallará con un mensaje claro si falta la key).
    return this.openAiProvider;
  }

  /**
   * Guarda en assistant_conversations el/los mensaje(s) nuevos que mandó el
   * cliente en este llamado y la respuesta del modelo. No es el historial
   * completo (el cliente ya lo reenvía completo en cada request) sino un
   * log incremental para auditar uso, costos y ajustar el prompt.
   */
  private async logConversation(
    incomingMessages: AssistantMessageDto[],
    result: LlmChatResult,
    userId?: number,
  ): Promise<void> {
    const rows: Array<{
      userId: number | null;
      role: string;
      content: string | null;
      toolName: string | null;
      toolCallId: string | null;
      toolArguments: string | null;
      provider: string | null;
      model: string | null;
    }> = [];

    // El cliente reenvía todo el historial en cada request; lo único
    // "nuevo" respecto de la vuelta anterior es el último mensaje.
    const lastIncoming = incomingMessages[incomingMessages.length - 1];
    if (lastIncoming) {
      rows.push({
        userId: userId ?? null,
        role: lastIncoming.role,
        /* con tope: el DTO no limita el largo */
        content: recortar(lastIncoming.content, LETRAS_APUNTADAS) || null,
        toolName: recortar(lastIncoming.name, LETRAS_DE_UN_ID) || null,
        toolCallId:
          recortar(lastIncoming.tool_call_id, LETRAS_DE_UN_ID) || null,
        toolArguments: null,
        provider: null,
        model: null,
      });
    }

    const providerName =
      result.model === TEXTO_FIJO
        ? null
        : result.model?.startsWith('claude')
          ? 'anthropic'
          : 'openai';

    if (result.content) {
      rows.push({
        userId: userId ?? null,
        role: 'assistant',
        content: result.content,
        toolName: null,
        toolCallId: null,
        toolArguments: null,
        provider: providerName,
        model: result.model,
      });
    }

    for (const toolCall of result.toolCalls ?? []) {
      rows.push({
        userId: userId ?? null,
        role: 'assistant',
        content: null,
        toolName: toolCall.function.name,
        toolCallId: toolCall.id,
        toolArguments: toolCall.function.arguments,
        provider: providerName,
        model: result.model,
      });
    }

    if (rows.length === 0) return;

    await this.prisma.assistantConversation.createMany({ data: rows });
  }

  private async categoriasDisponibles(): Promise<string> {
    const ahora = Date.now();
    if (this.categoriasCache && this.categoriasCache.hasta > ahora) {
      return this.categoriasCache.texto;
    }
    try {
      const filas = await this.prisma.categoryTranslation.findMany({
        where: { language: 'es' },
        select: { name: true },
        orderBy: { name: 'asc' },
      });
      const nombres = [
        ...new Set(filas.map((f) => f.name.trim()).filter(Boolean)),
      ];
      const texto = nombres.length
        ? `\n\nCategorías que hay hoy en BookMy: ${nombres.join(', ')}.`
        : '';
      this.categoriasCache = { texto, hasta: ahora + this.CATEGORIAS_TTL_MS };
      return texto;
    } catch (error) {
      // Sin la lista el asistente sigue funcionando: el prompt ya dice que
      // hay muchos sectores y las tools consultan la BD igualmente.
      this.logger.warn(
        `[assistant] no se pudieron leer las categorías: ${(error as Error).message}`,
      );
      return this.categoriasCache?.texto ?? '';
    }
  }

  /**
   * Lo que manda la app, saneado. Hasta la 1.3.0 manda solo los 10 últimos
   * mensajes: en una petición con muchas herramientas («cancela todas mis
   * citas») se queda fuera la propia pregunta. Se recupera de lo apuntado.
   */
  private async conSuPregunta(
    mensajes: AssistantMessageDto[],
    userId?: number,
  ) {
    const saneado = sanearHistorial(mensajes);
    if (
      saneado.pregunta !== null ||
      userId === undefined ||
      mensajes.at(-1)?.role !== 'tool'
    ) {
      return saneado;
    }
    const apuntada = await this.prisma.assistantConversation
      .findFirst({
        where: {
          userId,
          role: 'user',
          createdAt: { gte: new Date(Date.now() - PREGUNTA_VIGENTE_MS) },
        },
        orderBy: { id: 'desc' },
        select: { content: true },
      })
      .catch(() => null);
    return apuntada?.content
      ? sanearHistorial([
          { role: 'user', content: apuntada.content },
          ...mensajes,
        ])
      : saneado;
  }

  /** Qué día y qué hora es donde está la persona. */
  private async ahora(userId?: number): Promise<string> {
    try {
      const usuario =
        userId === undefined
          ? null
          : await this.prisma.users.findUnique({
              where: { id: userId },
              select: {
                UserData: {
                  select: { country: { select: { zonaHoraria: true } } },
                },
              },
            });
      return queHoraEs(new Date(), zonaDeLaPersona(usuario?.UserData?.country));
    } catch (error) {
      this.logger.warn(
        `[assistant] no se pudo leer la zona de la persona: ${(error as Error).message}`,
      );
      return queHoraEs(new Date(), zonaDeLaPersona());
    }
  }

  /** Las citas que mandan las apps de antes en UTC, en la hora de su sede. */
  private async enHoraDeLaSede(
    historial: AssistantMessageDto[],
    userId?: number,
  ): Promise<AssistantMessageDto[]> {
    const traeCitas = (m: AssistantMessageDto) =>
      m.role === 'tool' && m.name === 'consultar_mis_citas';
    const ids = historial
      .filter(traeCitas)
      .flatMap((m) => citasEnUtc(m.content ?? ''));
    if (!ids.length || userId === undefined) return historial;
    const zonas = new Map<number, string>();
    try {
      const citas = await this.prisma.appointment.findMany({
        where: { id: { in: [...new Set(ids)] }, userId },
        select: { id: true, sede: { select: ZONA_DE_LA_SEDE } },
      });
      for (const c of citas) zonas.set(c.id, zonaDeLaSede(c.sede));
    } catch (error) {
      // Sin ellas se usa la zona de siempre.
      this.logger.warn(
        `[assistant] no se pudo leer la zona de las citas: ${(error as Error).message}`,
      );
    }
    return historial.map((m) =>
      traeCitas(m)
        ? { ...m, content: conHorasDeLaSede(m.content ?? '', zonas) }
        : m,
    );
  }

  async chat(
    dto: AssistantChatDto,
    userContext?: { userId?: number; email?: string },
  ): Promise<AssistantChatResponse> {
    const toolsEnabled = dto.tools_enabled ?? true;
    const userId = userContext?.userId;
    const { historial, pregunta, antes } = await this.conSuPregunta(
      dto.messages,
      userId,
    );
    if (pregunta === null) {
      return this.responder(dto, textoFijo(ME_HE_PERDIDO), userContext);
    }

    // El system prompt lo define y versiona el backend. Cualquier mensaje
    // "system" que mande el cliente se descarta para evitar prompts
    // duplicados o inconsistentes.
    const [categorias, ahora, conSusHoras] = await Promise.all([
      this.categoriasDisponibles(),
      this.ahora(userId),
      this.enHoraDeLaSede(historial, userId),
    ]);
    const conversation = [
      {
        role: 'system' as const,
        // Lo que cambia, al final: el proveedor cachea lo de delante.
        content: ASSISTANT_SYSTEM_PROMPT + categorias + ahora,
      },
      ...conSusHoras,
    ];

    const provider = this.resolveProvider();

    this.logger.log(
      `[assistant.chat] provider=${provider.constructor.name} userId=${userId ?? 'anon'} toolsEnabled=${toolsEnabled} msgCount=${conversation.length}`,
    );

    /* El filtro va a la vez que el modelo, para no alargar el turno; lo que
       diga el modelo no se usa hasta saber de qué va la pregunta. */
    const primera = provider.chat(
      conversation,
      ASSISTANT_TOOLS,
      toolsEnabled,
      OPCIONES_DE_VOZ,
    );
    primera.catch(() => undefined); // si falla, se mira después del filtro
    const { tema } = await this.filtroDeTema.mirar({
      canal: 'cliente',
      texto: pregunta,
      antes,
      proveedor: provider,
      mientras: primera,
      ...(userId !== undefined && {
        turno: {
          persona: userId,
          esVuelta: historial.at(-1)?.role === 'tool',
        },
      }),
    });
    if (tema === 'fuera') {
      const idioma = idiomaDelTexto(pregunta) ?? 'es';
      return this.responder(
        dto,
        textoFijo(textoFueraDeTema('cliente', idioma)),
        userContext,
      );
    }
    const result =
      tema === 'mezcla'
        ? await provider.chat(
            [...conversation, { role: 'system', content: NOTA_DE_MEZCLA }],
            ASSISTANT_TOOLS,
            toolsEnabled,
            OPCIONES_DE_VOZ,
          )
        : await primera;
    return this.responder(
      dto,
      sinDarPorEnviado(unCambioCadaVez(result), pregunta, historial),
      userContext,
    );
  }

  /** Apunta la respuesta y le da la forma de siempre. */
  private responder(
    dto: AssistantChatDto,
    result: LlmChatResult,
    userContext?: { userId?: number },
  ): AssistantChatResponse {
    // Logging best-effort: nunca debe romper la respuesta al cliente si
    // falla (ej. problema puntual de conexión a la BD).
    this.logConversation(dto.messages, result, userContext?.userId).catch(
      (error) =>
        this.logger.error(
          `No se pudo loggear la conversación del asistente: ${error?.message ?? error}`,
        ),
    );

    return {
      id: `assistant-${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: result.model,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: result.content,
            ...(result.toolCalls ? { tool_calls: result.toolCalls } : {}),
          },
          finish_reason: result.finishReason,
        },
      ],
    };
  }

  /**
   * SOLO PARA PROBAR. Resuelve todo el ida-y-vuelta de tools del lado del
   * servidor (algo que en la app real hace la app, no el backend) y
   * devuelve directamente la respuesta final en texto. Útil para probar
   * el asistente desde Swagger con una sola pregunta, sin tener que armar
   * a mano los mensajes assistant/tool intermedios.
   *
   * `cancelar_cita` nunca se ejecuta acá: si el modelo la pide, se corta
   * el loop y se devuelve requiereConfirmacion=true, igual que tendría que
   * pasar en la app real.
   */
  async testChat(
    dto: AssistantChatDto,
    userContext?: { userId?: number },
  ): Promise<AssistantTestChatResponse> {
    let messages: AssistantMessageDto[] = [...dto.messages];
    const pasos: Array<{ tool: string; resumen: string }> = [];

    for (let vuelta = 1; vuelta <= this.MAX_TEST_ROUNDS; vuelta++) {
      const response = await this.chat(
        { messages, tools_enabled: true },
        userContext,
      );
      const message = response.choices[0].message;
      const toolCalls = message.tool_calls as
        | Array<{
            id: string;
            type: 'function';
            function: { name: string; arguments: string };
          }>
        | undefined;

      if (!toolCalls || toolCalls.length === 0) {
        return { respuesta: message.content, pasos, vueltas: vuelta };
      }

      messages = [
        ...messages,
        { role: 'assistant', content: message.content, tool_calls: toolCalls },
      ];

      for (const toolCall of toolCalls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(toolCall.function.arguments || '{}');
        } catch {
          // argumentos inválidos: seguimos con args vacío
        }
        const execResult = await this.toolExecutor.execute(
          toolCall.function.name,
          args,
          userContext?.userId,
        );

        pasos.push({
          tool: toolCall.function.name,
          resumen: execResult.label ?? execResult.message ?? 'Consultado',
        });

        if (execResult.requiresConfirmation) {
          return {
            respuesta: null,
            requiereConfirmacion: true,
            mensaje: execResult.message,
            pasos,
            vueltas: vuelta,
          };
        }

        messages = [
          ...messages,
          {
            role: 'tool',
            tool_call_id: toolCall.id,
            name: toolCall.function.name,
            content: JSON.stringify(
              execResult.ok ? execResult.result : { error: execResult.message },
            ),
          },
        ];
      }
    }

    return {
      respuesta: null,
      mensaje: `Se alcanzó el máximo de ${this.MAX_TEST_ROUNDS} vueltas sin llegar a una respuesta final.`,
      pasos,
      vueltas: this.MAX_TEST_ROUNDS,
    };
  }
}
