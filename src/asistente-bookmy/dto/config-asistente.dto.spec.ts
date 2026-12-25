import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ConfigAsistenteDto } from './config-asistente.dto';

/** Lo que haría la ValidationPipe: transformar y validar. */
async function revisar(cuerpo: Record<string, unknown>) {
  const dto = plainToInstance(ConfigAsistenteDto, cuerpo);
  const errores = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, campos: errores.map((e) => e.property) };
}

describe('ConfigAsistenteDto · límites', () => {
  it.each([
    ['diasRetencion', 7, true],
    ['diasRetencion', 3650, true],
    ['diasRetencion', 6, false],
    ['diasRetencion', 3651, false],
    ['topeUsuarioDia', 1, true],
    ['topeUsuarioDia', 1000, true],
    ['topeUsuarioDia', 0, false],
    ['topeUsuarioDia', 1001, false],
    ['topeDiario', 1, true],
    ['topeDiario', 1_000_000, true],
    ['topeDiario', 0, false],
    ['topeDiario', 1_000_001, false],
    ['topeNegocioDia', 1, true],
    ['topeNegocioDia', 10_000, true],
    ['topeNegocioDia', 0, false],
    ['topeNegocioDia', 10_001, false],
    ['topeNegocioDia', 2.5, false],
  ])('%s = %s → válido: %s', async (campo, valor, valido) => {
    const { campos } = await revisar({ [campo]: valor });
    expect(campos.includes(campo)).toBe(!valido);
  });
});

describe('ConfigAsistenteDto · asistente del negocio', () => {
  it('el interruptor de todos los negocios es true o false', async () => {
    for (const activoNegocios of [true, false]) {
      const { dto, campos } = await revisar({ activoNegocios });
      expect(campos).toEqual([]);
      expect(dto.activoNegocios).toBe(activoNegocios);
    }
    for (const activoNegocios of ['sí', 1]) {
      const { campos } = await revisar({ activoNegocios });
      expect(campos).toEqual(['activoNegocios']);
    }
  });

  it('el tope por negocio llega como número aunque venga en texto', async () => {
    const { dto, campos } = await revisar({ topeNegocioDia: '300' });
    expect(campos).toEqual([]);
    expect(dto.topeNegocioDia).toBe(300);
  });
});

/** Los campos cuya columna no admite null: si vienen, con su tipo. */
const SIN_NULL = [
  'activo',
  'activoNegocios',
  'nombre',
  'saludo',
  'sugerencias',
  'topeUsuarioDia',
  'topeDiario',
  'topeNegocioDia',
  'diasRetencion',
];

describe('ConfigAsistenteDto · null y tipos que no son', () => {
  it.each(SIN_NULL)(
    '%s: null no vale (su columna no admite null)',
    async (campo) => {
      const { campos } = await revisar({ [campo]: null });
      expect(campos).toEqual([campo]);
    },
  );

  it('indicaciones y modelo sí admiten null: quitan el valor', async () => {
    const { dto, campos } = await revisar({ indicaciones: null, modelo: null });
    expect(campos).toEqual([]);
    expect(dto.indicaciones).toBeNull();
    expect(dto.modelo).toBeNull();
  });

  it('lo que no viene no se valida ni se cambia (Prisma se salta lo undefined)', async () => {
    const { dto, campos } = await revisar({});
    expect(campos).toEqual([]);
    for (const campo of SIN_NULL) {
      expect(dto[campo as keyof ConfigAsistenteDto]).toBeUndefined();
    }
  });

  it.each(['topeUsuarioDia', 'topeDiario', 'topeNegocioDia', 'diasRetencion'])(
    '%s: un sí o un no no es un número (true no se vuelve 1)',
    async (campo) => {
      for (const valor of [true, false]) {
        const { campos } = await revisar({ [campo]: valor });
        expect(campos).toEqual([campo]);
      }
    },
  );

  it('los botones llegan sin espacios alrededor y sin los vacíos; lo que no es texto no vale', async () => {
    const { dto, campos } = await revisar({
      sugerencias: ['  Busca una barbería ', '', '   ', null],
    });
    expect(campos).toEqual([]);
    expect(dto.sugerencias).toEqual(['Busca una barbería']);
    expect((await revisar({ sugerencias: ['Hola', 5] })).campos).toEqual([
      'sugerencias',
    ]);
  });

  it('los topes en texto siguen llegando como número', async () => {
    const { dto, campos } = await revisar({
      topeUsuarioDia: ' 80 ',
      topeDiario: '5000',
      diasRetencion: '90',
    });
    expect(campos).toEqual([]);
    expect(dto).toMatchObject({
      topeUsuarioDia: 80,
      topeDiario: 5000,
      diasRetencion: 90,
    });
  });
});

describe('PUT admin/config con la ValidationPipe de main.ts', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  it.each([
    { activoNegocios: null },
    { activo: null },
    { topeUsuarioDia: null },
    { nombre: null },
    { sugerencias: null },
    { activoNegocios: 'sí' },
    { topeUsuarioDia: true },
    { sugerencias: 'Busca una barbería' },
    { activo: true, activoNegocios: null },
  ])('%j → 400 antes de llegar al servicio (nunca 500)', async (cuerpo) => {
    await expect(
      pipe.transform(cuerpo, { type: 'body', metatype: ConfigAsistenteDto }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('un cambio bueno pasa tal cual', async () => {
    await expect(
      pipe.transform(
        { activoNegocios: false, topeNegocioDia: '250', modelo: null },
        { type: 'body', metatype: ConfigAsistenteDto },
      ),
    ).resolves.toEqual({
      activoNegocios: false,
      topeNegocioDia: 250,
      modelo: null,
    });
  });
});

describe('ConfigAsistenteDto · modelo', () => {
  it('vacío o null es el modelo por defecto (se guarda null)', async () => {
    for (const modelo of ['', '   ', null]) {
      const { dto, campos } = await revisar({ modelo });
      expect(campos).toEqual([]);
      expect(dto.modelo).toBeNull();
    }
  });

  it.each([
    'claude-haiku-5-5',
    'gpt-4o-mini',
    'us.anthropic.claude-sonnet-5:0',
    'models/gemini_2.0',
    'a'.repeat(80),
  ])('acepta %s', async (modelo) => {
    const { dto, campos } = await revisar({ modelo: `  ${modelo} ` });
    expect(campos).toEqual([]);
    expect(dto.modelo).toBe(modelo);
  });

  it.each([
    'claude haiku',
    '-claude',
    '.gpt',
    'gpt\n4o',
    'modelo;borrar',
    'a'.repeat(81),
  ])('rechaza %j', async (modelo) => {
    const { campos } = await revisar({ modelo });
    expect(campos).toEqual(['modelo']);
  });
});
