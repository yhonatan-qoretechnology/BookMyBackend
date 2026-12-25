import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
  InterruptorNegocioDto,
  ListaNegociosAdminDto,
  PeriodoNegocioAdminDto,
} from './admin-negocios.dto';

/** La ValidationPipe global de main.ts. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

/** Lo que haría Nest con la query (o el cuerpo) de la petición. */
function revisar<T>(
  metatype: new () => T,
  valor: Record<string, unknown>,
  type: 'query' | 'body' = 'query',
): Promise<T> {
  return pipe.transform(valor, { type, metatype }) as Promise<T>;
}

/** Los campos que no pasan (vacío si pasa). */
async function errores<T>(
  metatype: new () => T,
  valor: Record<string, unknown>,
  type: 'query' | 'body' = 'query',
): Promise<string[]> {
  try {
    await revisar(metatype, valor, type);
    return [];
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    const { message } = (e as BadRequestException).getResponse() as {
      message: string[];
    };
    return message;
  }
}

describe('ListaNegociosAdminDto (GET admin/negocios)', () => {
  it('la query llega con números y q sin espacios alrededor', async () => {
    const dto = await revisar(ListaNegociosAdminDto, {
      dias: '30',
      q: '  aura ',
      pagina: '2',
      limite: '50',
    });
    expect(dto).toEqual({ dias: 30, q: 'aura', pagina: 2, limite: 50 });
  });

  it('todo es opcional', async () => {
    expect(await errores(ListaNegociosAdminDto, {})).toEqual([]);
  });

  it.each(['0', '366', '7.5', 'siete', '-1'])(
    'dias=%j no vale (de 1 a 365)',
    async (dias) => {
      const campos = await errores(ListaNegociosAdminDto, { dias });
      expect(campos.length).toBeGreaterThan(0);
      expect(campos.every((m) => m.startsWith('dias'))).toBe(true);
    },
  );

  it.each(['1', '365'])('dias=%j vale', async (dias) => {
    expect(await errores(ListaNegociosAdminDto, { dias })).toEqual([]);
  });

  it.each(['0', '101', '2.5'])(
    'limite=%j no vale (de 1 a 100)',
    async (limite) => {
      const campos = await errores(ListaNegociosAdminDto, { limite });
      expect(campos.every((m) => m.startsWith('limite'))).toBe(true);
      expect(campos.length).toBeGreaterThan(0);
    },
  );

  it.each(['0', '100001', 'uno'])('pagina=%j no vale', async (pagina) => {
    const campos = await errores(ListaNegociosAdminDto, { pagina });
    expect(campos.every((m) => m.startsWith('pagina'))).toBe(true);
    expect(campos.length).toBeGreaterThan(0);
  });

  it('q: hasta 80 caracteres (contados sin los espacios de alrededor)', async () => {
    expect(
      await errores(ListaNegociosAdminDto, { q: ` ${'a'.repeat(80)} ` }),
    ).toEqual([]);
    const campos = await errores(ListaNegociosAdminDto, { q: 'a'.repeat(81) });
    expect(campos).toEqual([expect.stringMatching(/^q /)]);
  });

  it('q repetido en la query no vale', async () => {
    const campos = await errores(ListaNegociosAdminDto, { q: ['a', 'b'] });
    expect(campos.length).toBeGreaterThan(0);
    expect(campos.every((m) => m.startsWith('q '))).toBe(true);
  });

  it('no acepta otros parámetros', async () => {
    expect(
      await errores(ListaNegociosAdminDto, { empresaId: '5', orden: 'nombre' }),
    ).toEqual(
      expect.arrayContaining([
        'property empresaId should not exist',
        'property orden should not exist',
      ]),
    );
  });
});

describe('PeriodoNegocioAdminDto (query del PUT)', () => {
  it('dias opcional, de 1 a 365', async () => {
    expect(await revisar(PeriodoNegocioAdminDto, { dias: '90' })).toEqual({
      dias: 90,
    });
    expect(await errores(PeriodoNegocioAdminDto, {})).toEqual([]);
    expect(
      (await errores(PeriodoNegocioAdminDto, { dias: '400' })).length,
    ).toBeGreaterThan(0);
    expect(await errores(PeriodoNegocioAdminDto, { q: 'x' })).toEqual([
      'property q should not exist',
    ]);
  });
});

describe('InterruptorNegocioDto (PUT admin/negocios/:empresaId)', () => {
  it.each([true, false])('activo: %s', async (activo) => {
    expect(await revisar(InterruptorNegocioDto, { activo }, 'body')).toEqual({
      activo,
    });
  });

  it.each([[{}], [{ activo: 'true' }], [{ activo: 1 }], [{ activo: null }]])(
    '%j no vale: activo es un booleano obligatorio',
    async (cuerpo) => {
      expect(await errores(InterruptorNegocioDto, cuerpo, 'body')).toEqual([
        'activo must be a boolean value',
      ]);
    },
  );

  it('no acepta nada más (quién lo cambió sale de la sesión)', async () => {
    expect(
      await errores(
        InterruptorNegocioDto,
        { activo: true, actualizadoPorId: 3 },
        'body',
      ),
    ).toEqual(['property actualizadoPorId should not exist']);
  });
});
