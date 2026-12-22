import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { ChatNegocioDto, TIPOS_ACCION_NEGOCIO } from './dto/chat-negocio.dto';

/** Lo que haría la ValidationPipe global: transformar y validar. */
async function revisar(cuerpo: Record<string, unknown>) {
  const dto = plainToInstance(ChatNegocioDto, cuerpo);
  const errores = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  /* Los errores de `accion` vienen anidados: «accion.ref». */
  const campos = (lista: ValidationError[], prefijo = ''): string[] =>
    lista.flatMap((e) =>
      e.children?.length
        ? campos(e.children, `${prefijo}${e.property}.`)
        : [`${prefijo}${e.property}`],
    );
  return { dto, campos: campos(errores) };
}

const UUID = '3f2b8c1e-5d4a-4b7e-9c2f-1a6d8e0b4c7a';

describe('ChatNegocioDto', () => {
  it('el texto llega sin espacios alrededor, de 1 a 1000 caracteres', async () => {
    const { dto, campos } = await revisar({ texto: '  ¿Qué citas hay hoy?  ' });
    expect(campos).toEqual([]);
    expect(dto.texto).toBe('¿Qué citas hay hoy?');

    for (const texto of ['', '   ', 'a'.repeat(1001), 42]) {
      expect((await revisar({ texto })).campos).toEqual(['texto']);
    }
    expect((await revisar({ texto: 'a'.repeat(1000) })).campos).toEqual([]);
    expect((await revisar({})).campos).toEqual(['texto']);
  });

  it('conversacionId, si viene, es un UUID', async () => {
    expect(
      (await revisar({ texto: 'Hola', conversacionId: UUID })).campos,
    ).toEqual([]);
    expect(
      (await revisar({ texto: 'Hola', conversacionId: 'conv-1' })).campos,
    ).toEqual(['conversacionId']);
  });

  it.each(TIPOS_ACCION_NEGOCIO.map((tipo) => [tipo]))(
    'acepta la acción %s con su referencia',
    async (tipo) => {
      const { dto, campos } = await revisar({
        texto: 'Confirmar',
        accion: { tipo, ref: 'p1' },
      });
      expect(campos).toEqual([]);
      expect(dto.accion).toEqual({ tipo, ref: 'p1' });
    },
  );

  it('solo las cinco acciones del panel (no las de la app)', async () => {
    expect([...TIPOS_ACCION_NEGOCIO]).toEqual([
      'elegir_hueco',
      'elegir_cliente',
      'confirmar',
      'cancelar_cita',
      'mover_cita',
    ]);
    for (const tipo of ['elegir_opcion', 'aceptar_extra', 'borrar_todo']) {
      expect(
        (await revisar({ texto: 'x', accion: { tipo, ref: 'h1' } })).campos,
      ).toEqual(['accion.tipo']);
    }
  });

  it.each(['h1', 'k12', 'p123', 'c9999'])(
    'acepta la referencia %s',
    async (ref) => {
      expect(
        (await revisar({ texto: 'x', accion: { tipo: 'confirmar', ref } }))
          .campos,
      ).toEqual([]);
    },
  );

  it.each(['x1', 'h', 'h12345', 'H1', 'p1 ', ' k1', 'c-1', ''])(
    'rechaza la referencia %j',
    async (ref) => {
      expect(
        (await revisar({ texto: 'x', accion: { tipo: 'confirmar', ref } }))
          .campos,
      ).toEqual(['accion.ref']);
    },
  );

  it('la referencia es obligatoria en la acción', async () => {
    expect(
      (await revisar({ texto: 'x', accion: { tipo: 'mover_cita' } })).campos,
    ).toEqual(['accion.ref']);
  });

  it('no acepta la ubicación de la app ni nada que no sea suyo (el negocio sale de la sesión)', async () => {
    const { campos } = await revisar({
      texto: 'Hola',
      ubicacion: { lat: 40.4, lng: -3.7 },
      empresaId: 6,
      sedeId: 9,
    });
    expect(campos.sort()).toEqual(['empresaId', 'sedeId', 'ubicacion']);
  });
});
