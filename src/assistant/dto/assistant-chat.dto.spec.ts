import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { AssistantChatDto } from './assistant-chat.dto';

/** Como en main.ts. */
const validar = (cuerpo: unknown) =>
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }).transform(cuerpo, { type: 'body', metatype: AssistantChatDto });

const hola = { role: 'user', content: 'Hola' };

describe('AssistantChatDto', () => {
  it('lo que manda la app vale: 10 mensajes, con sus herramientas', async () => {
    const cuerpo = {
      messages: [
        ...Array.from({ length: 7 }, () => hola),
        hola,
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'a',
              type: 'function',
              function: { name: 'buscar_todo', arguments: '{"q":"uñas"}' },
            },
          ],
        },
        { role: 'tool', tool_call_id: 'a', name: 'buscar_todo', content: '{}' },
      ],
      tools_enabled: true,
    };
    await expect(validar(cuerpo)).resolves.toEqual(cuerpo);
  });

  it('un texto largo no se rechaza: se recorta después', async () => {
    const messages = [{ role: 'user', content: 'a'.repeat(50_000) }];
    await expect(validar({ messages })).resolves.toEqual({ messages });
  });

  it('una lista desmedida, sí', async () => {
    const de = (length: number) => ({
      messages: Array.from({ length }, () => hola),
    });
    await expect(validar(de(100))).resolves.toBeDefined();
    await expect(validar(de(101))).rejects.toThrow(BadRequestException);
  });
});
