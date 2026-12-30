import { Injectable } from '@nestjs/common';

const ACTUALIZA_LA_APP =
  'Para hablar conmigo, actualiza la app de Bookmy desde la tienda. Mientras, puedes reservar como siempre.';

/**
 * El chat de las apps de antes de la 1.0.26 (la voz va ahora por
 * /api/assistant). Reenviaba a OpenAI, con nuestra clave, cualquier
 * conversación que llegara, sin instrucciones ni filtro. Ya no llama a
 * nadie: contesta siempre lo mismo, con la forma que esperan esas apps.
 */
@Injectable()
export class ChatService {
  getAiResponse() {
    return {
      choices: [{ message: { role: 'assistant', content: ACTUALIZA_LA_APP } }],
    };
  }
}
