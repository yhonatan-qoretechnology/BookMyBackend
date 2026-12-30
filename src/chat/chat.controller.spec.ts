import { IS_PUBLIC_KEY } from '../auth/common/decorators/public.decorator';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

describe('POST /api/chat (apps de antes de la 1.0.26)', () => {
  it('contesta siempre un texto fijo, sin llamar a nadie', () => {
    const red = jest.spyOn(globalThis, 'fetch');
    const r = new ChatController(new ChatService()).handleChatRequest();
    /* lo que leen esas apps */
    expect(r.choices[0].message.content).toContain('actualiza la app');
    expect(red).not.toHaveBeenCalled();
    red.mockRestore();
  });

  it('es pública: esas apps no mandan la sesión', () => {
    const ruta = Object.getOwnPropertyDescriptor(
      ChatController.prototype,
      'handleChatRequest',
    )?.value as object;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, ruta)).toBe(true);
  });
});
