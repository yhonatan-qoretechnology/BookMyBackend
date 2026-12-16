import { AssistantMessageDto } from '../dto/assistant-chat.dto';
import { AssistantToolDefinition } from '../assistant-tools';

export interface LlmToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    /** JSON string con los argumentos, como espera el formato OpenAI. */
    arguments: string;
  };
}

export interface LlmChatResult {
  content: string | null;
  toolCalls?: LlmToolCall[];
  finishReason: 'stop' | 'tool_calls' | 'length' | 'content_filter';
  model: string;
  /** Tokens consumidos, si el proveedor los informa (para medir el gasto). */
  usage?: { entrada: number; salida: number };
}

/**
 * Ajustes opcionales por llamada. Sin ellos, cada proveedor se comporta
 * exactamente como antes (lo usa el asistente de voz tal cual).
 */
export interface LlmOpcionesChat {
  /** Modelo concreto para esta llamada; si no, el de la variable de entorno. */
  modelo?: string;
  maxTokens?: number;
  /**
   * Solo Anthropic: guarda en caché el PRIMER mensaje de sistema y el
   * catálogo de herramientas, que se repiten idénticos en cada turno.
   */
  cachearPrompt?: boolean;
  /**
   * Obliga a llamar a esta herramienta (tool_choice). Solo si las
   * herramientas van en la petición; sin ella, el modelo elige.
   */
  herramientaObligatoria?: string;
}

export const LLM_PROVIDER = 'LLM_PROVIDER';

export interface LlmProvider {
  /**
   * Envía la conversación (con el system prompt ya incluido en `messages`)
   * y, si `toolsEnabled` es true, el catálogo de tools, al modelo.
   * Devuelve el resultado ya normalizado a un formato único, independiente
   * del proveedor.
   */
  chat(
    messages: AssistantMessageDto[],
    tools: AssistantToolDefinition[],
    toolsEnabled: boolean,
    opciones?: LlmOpcionesChat,
  ): Promise<LlmChatResult>;
}
