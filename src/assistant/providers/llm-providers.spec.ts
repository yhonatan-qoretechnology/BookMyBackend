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
