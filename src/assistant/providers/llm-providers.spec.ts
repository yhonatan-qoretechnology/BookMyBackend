import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { of } from 'rxjs';
import { AssistantToolDefinition } from '../assistant-tools';
import { AssistantMessageDto } from '../dto/assistant-chat.dto';
import { AnthropicProvider } from './anthropic.provider';
import { OpenAiProvider } from './openai.provider';

const herramientas: AssistantToolDefinition[] = [
  {
    name: 'mis_citas',
    description: 'Sus citas',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'buscar_servicios',
    description: 'Busca',
    parameters: { type: 'object', properties: {} },
  },
];
const mensajes: AssistantMessageDto[] = [
  { role: 'system', content: 'Instrucciones' },
  { role: 'user', content: '¿Cuándo es mi próxima cita?' },
];

/** El cuerpo que cada proveedor manda a su API. */
function montar(respuesta: unknown) {
  const http = { post: jest.fn().mockReturnValue(of({ data: respuesta })) };
  const entorno = { get: jest.fn().mockReturnValue('clave') };
  const cuerpo = () =>
    (http.post.mock.calls as unknown[][])[0][1] as Record<string, unknown>;
  return {
    http: http as unknown as HttpService,
    entorno: entorno as unknown as ConfigService,
    cuerpo,
  };
}

describe('Proveedores de IA · herramienta obligatoria', () => {
  const anthropic = {
    content: [{ type: 'text', text: 'Hola' }],
    stop_reason: 'end_turn',
    model: 'claude',
  };
  const openai = {
    choices: [{ message: { content: 'Hola' }, finish_reason: 'stop' }],
    model: 'gpt',
  };

  it('Anthropic: sin pedirla, el modelo elige (como siempre)', async () => {
    const m = montar(anthropic);
    await new AnthropicProvider(m.http, m.entorno).chat(
      mensajes,
      herramientas,
      true,
    );
    expect(m.cuerpo().tool_choice).toBeUndefined();
  });

  it('Anthropic: con herramientaObligatoria, tool_choice de tipo tool', async () => {
    const m = montar(anthropic);
    await new AnthropicProvider(m.http, m.entorno).chat(
      mensajes,
      herramientas,
      true,
      {
        herramientaObligatoria: 'mis_citas',
      },
    );
    expect(m.cuerpo().tool_choice).toEqual({ type: 'tool', name: 'mis_citas' });
  });

  it('Anthropic: sin herramientas en la petición no se obliga a nada', async () => {
    const m = montar(anthropic);
    await new AnthropicProvider(m.http, m.entorno).chat(
      mensajes,
      herramientas,
      false,
      {
        herramientaObligatoria: 'mis_citas',
      },
    );
    expect(m.cuerpo().tool_choice).toBeUndefined();
    expect(m.cuerpo().tools).toBeUndefined();
  });

  it('OpenAI: sin pedirla, auto (como siempre)', async () => {
    const m = montar(openai);
    await new OpenAiProvider(m.http, m.entorno).chat(
      mensajes,
      herramientas,
      true,
    );
    expect(m.cuerpo().tool_choice).toBe('auto');
  });

  it('OpenAI: con herramientaObligatoria, tool_choice de tipo function', async () => {
    const m = montar(openai);
    await new OpenAiProvider(m.http, m.entorno).chat(
      mensajes,
      herramientas,
      true,
      {
        herramientaObligatoria: 'mis_citas',
      },
    );
    expect(m.cuerpo().tool_choice).toEqual({
      type: 'function',
      function: { name: 'mis_citas' },
    });
  });
});

describe('Proveedores de IA · esfuerzo de razonamiento de OpenAI', () => {
  const openai = {
    choices: [{ message: { content: 'Hola' }, finish_reason: 'stop' }],
    model: 'gpt',
  };

  it.each(['gpt-6-luna', 'gpt-6-luna-2026-10-14', 'gpt-5.4-mini', 'gpt-5.4-nano', 'GPT-5.2'])(
    '%s va con reasoning_effort «none» (herramientas en Chat Completions)',
    async (modelo) => {
      const m = montar(openai);
      await new OpenAiProvider(m.http, m.entorno).chat(
        mensajes,
        herramientas,
        true,
        { modelo, maxTokens: 700 },
      );
      expect(m.cuerpo().reasoning_effort).toBe('none');
      expect(m.cuerpo().max_completion_tokens).toBe(700);
      expect(m.cuerpo().tool_choice).toBe('auto');
    },
  );

  it.each(['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o', 'gpt-5', 'gpt-5-mini', 'gpt-5.1-chat-latest', 'o4-mini', 'gpt-60'])(
    '%s no lleva reasoning_effort: la petición queda como antes',
    async (modelo) => {
      const m = montar(openai);
      await new OpenAiProvider(m.http, m.entorno).chat(
        mensajes,
        herramientas,
        true,
        { modelo },
      );
      expect('reasoning_effort' in m.cuerpo()).toBe(false);
    },
  );

  it('sin modelo en la llamada, mira el de la variable de entorno', async () => {
    const m = montar(openai);
    (m.entorno.get as jest.Mock).mockImplementation((clave: string) =>
      clave === 'OPENAI_MODEL' ? 'gpt-6-luna' : 'clave',
    );
    await new OpenAiProvider(m.http, m.entorno).chat(mensajes, [], false);
    expect(m.cuerpo().model).toBe('gpt-6-luna');
    expect(m.cuerpo().reasoning_effort).toBe('none');
  });

  it.each([
    ['sin OPENAI_MODEL va gpt-6-luna', undefined, 'gpt-6-luna', 'none'],
    ['con OPENAI_MODEL manda ella', 'gpt-4o', 'gpt-4o', undefined],
  ])('%s', async (_nombre, puesta, modelo, esfuerzo) => {
    const m = montar(openai);
    (m.entorno.get as jest.Mock).mockImplementation((clave: string) =>
      clave === 'OPENAI_MODEL' ? puesta : 'clave',
    );
    await new OpenAiProvider(m.http, m.entorno).chat(
      mensajes,
      herramientas,
      true,
    );
    expect(m.cuerpo().model).toBe(modelo);
    expect(m.cuerpo().reasoning_effort).toBe(esfuerzo);
  });
});
