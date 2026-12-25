import { readFileSync } from 'fs';
import { join } from 'path';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACTIVO_NEGOCIOS_POR_DEFECTO,
  ACTIVO_POR_DEFECTO,
  AsistenteConfigService,
  SALUDO_POR_DEFECTO,
  SUGERENCIAS_POR_DEFECTO,
  TOPE_NEGOCIO_DIA_POR_DEFECTO,
  textoEnIdioma,
} from './config.service';

/** Servicio con la fila de preferencia que se le pase (o ninguna). */
function crear(fila: { activo: boolean } | null) {
  const prisma = { asistentePreferencia: { findUnique: jest.fn().mockResolvedValue(fila) } };
  const entorno = { get: jest.fn().mockReturnValue(undefined) };
  return new AsistenteConfigService(prisma as any, entorno as any);
}

describe('AsistenteConfigService.preferencia', () => {
  it('sin elegir nada, viene apagado: cada persona lo activa en la app', async () => {
    expect(ACTIVO_POR_DEFECTO).toBe(false);
    expect(await crear(null).preferencia(7)).toBe(false);
  });

  it('respeta lo que eligió el usuario', async () => {
    expect(await crear({ activo: true }).preferencia(7)).toBe(true);
    expect(await crear({ activo: false }).preferencia(7)).toBe(false);
  });
});

describe('AsistenteConfigService.estadoSoloClientes', () => {
  it('no disponible ni activo, con los textos del panel y sin leer preferencias', async () => {
    const fila = {
      id: 1,
      activo: true,
      nombre: 'Asistente Bookmy',
      saludo: '¡Hola!',
      sugerencias: [],
    };
    const prisma = {
      asistenteBookmyConfig: { upsert: jest.fn().mockResolvedValue(fila) },
      asistentePreferencia: { findUnique: jest.fn() },
    };
    const entorno = { get: jest.fn().mockReturnValue('clave') };
    const servicio = new AsistenteConfigService(
      prisma as unknown as PrismaService,
      entorno as unknown as ConfigService,
    );

    expect(await servicio.estadoSoloClientes()).toEqual({
      disponible: false,
      activo: false,
      nombre: 'Asistente Bookmy',
      saludo: '¡Hola!',
      sugerencias: SUGERENCIAS_POR_DEFECTO,
      motivo: 'solo_clientes',
    });
    expect(prisma.asistentePreferencia.findUnique).not.toHaveBeenCalled();
  });
});

describe('AsistenteConfigService.actualizar', () => {
  it('guarda el modelo recortado y el vacío como null', async () => {
    const fila = { id: 1, activo: true, modelo: null };
    const prisma = {
      asistenteBookmyConfig: {
        upsert: jest.fn().mockResolvedValue(fila),
        update: jest.fn().mockResolvedValue(fila),
      },
    };
    const entorno = { get: jest.fn().mockReturnValue(undefined) };
    const servicio = new AsistenteConfigService(
      prisma as unknown as PrismaService,
      entorno as unknown as ConfigService,
    );

    await servicio.actualizar({ modelo: '  gpt-4o-mini ' });
    await servicio.actualizar({ modelo: '   ' });
    await servicio.actualizar({ topeDiario: 10 });

    expect(prisma.asistenteBookmyConfig.update.mock.calls).toEqual([
      [{ where: { id: 1 }, data: { modelo: 'gpt-4o-mini' } }],
      [{ where: { id: 1 }, data: { modelo: null } }],
      [{ where: { id: 1 }, data: { topeDiario: 10 } }],
    ]);
  });

  it('no guarda una retención de menos de 7 días ni de más de 3650', async () => {
    const fila = { id: 1, activo: true, diasRetencion: 90 };
    const prisma = {
      asistenteBookmyConfig: {
        upsert: jest.fn().mockResolvedValue(fila),
        update: jest.fn().mockResolvedValue(fila),
      },
    };
    const entorno = { get: jest.fn().mockReturnValue(undefined) };
    const servicio = new AsistenteConfigService(
      prisma as unknown as PrismaService,
      entorno as unknown as ConfigService,
    );

    for (const dias of [1, 6, 3651, 7.5]) {
      await expect(
        servicio.actualizar({ diasRetencion: dias }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(prisma.asistenteBookmyConfig.update).not.toHaveBeenCalled();

    await servicio.actualizar({ diasRetencion: 7 });
    expect(prisma.asistenteBookmyConfig.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { diasRetencion: 7 },
    });
  });
});

describe('AsistenteConfigService · asistente del negocio', () => {
  /** Servicio con la fila de siempre; `update` devuelve lo guardado. */
  function crearConFila() {
    const fila = {
      id: 1,
      activo: true,
      activoNegocios: true,
      topeNegocioDia: 300,
    };
    const prisma = {
      asistenteBookmyConfig: {
        upsert: jest.fn().mockResolvedValue(fila),
        update: jest.fn((q: { data: Record<string, unknown> }) =>
          Promise.resolve({ ...fila, ...q.data }),
        ),
      },
    };
    const entorno = { get: jest.fn().mockReturnValue(undefined) };
    const servicio = new AsistenteConfigService(
      prisma as unknown as PrismaService,
      entorno as unknown as ConfigService,
    );
    return { servicio, prisma };
  }

  it('guarda el interruptor y el tope de los negocios, y la caché trae lo guardado', async () => {
    const { servicio, prisma } = crearConFila();

    expect(await servicio.obtener()).toMatchObject({
      activoNegocios: true,
      topeNegocioDia: 300,
    });
    await servicio.actualizar({ activoNegocios: false, topeNegocioDia: 500 });

    expect(prisma.asistenteBookmyConfig.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { activoNegocios: false, topeNegocioDia: 500 },
    });
    /* Sin volver a la base de datos: la caché ya tiene lo guardado. */
    expect(await servicio.obtener()).toMatchObject({
      activoNegocios: false,
      topeNegocioDia: 500,
    });
    expect(prisma.asistenteBookmyConfig.upsert).toHaveBeenCalledTimes(1);
  });

  it('no guarda un tope por negocio de menos de 1 ni de más de 10.000', async () => {
    const { servicio, prisma } = crearConFila();

    for (const tope of [0, -5, 10_001, 2.5]) {
      await expect(
        servicio.actualizar({ topeNegocioDia: tope }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(prisma.asistenteBookmyConfig.update).not.toHaveBeenCalled();

    await servicio.actualizar({ topeNegocioDia: 10_000 });
    await servicio.actualizar({ topeNegocioDia: 1 });
    expect(prisma.asistenteBookmyConfig.update.mock.calls).toEqual([
      [{ where: { id: 1 }, data: { topeNegocioDia: 10_000 } }],
      [{ where: { id: 1 }, data: { topeNegocioDia: 1 } }],
    ]);
  });

  it('viene encendido y con 300 mensajes por negocio y día, igual en el esquema y en la migración', () => {
    const raiz = join(__dirname, '..', '..', '..');
    const esquema = readFileSync(join(raiz, 'prisma', 'schema.prisma'), 'utf-8');
    const migracion = readFileSync(
      join(
        raiz,
        'prisma',
        'migrations',
        '20261222120000_asistente_negocio',
        'migration.sql',
      ),
      'utf-8',
    );

    expect(ACTIVO_NEGOCIOS_POR_DEFECTO).toBe(true);
    expect(TOPE_NEGOCIO_DIA_POR_DEFECTO).toBe(300);
    expect(esquema).toMatch(
      new RegExp(
        `activoNegocios\\s+Boolean\\s+@default\\(${ACTIVO_NEGOCIOS_POR_DEFECTO}\\)\\s+@map\\("activo_negocios"\\)`,
      ),
    );
    expect(esquema).toMatch(
      new RegExp(
        `topeNegocioDia\\s+Int\\s+@default\\(${TOPE_NEGOCIO_DIA_POR_DEFECTO}\\)\\s+@map\\("tope_negocio_dia"\\)`,
      ),
    );
    expect(migracion).toContain(
      `"activo_negocios" BOOLEAN NOT NULL DEFAULT ${ACTIVO_NEGOCIOS_POR_DEFECTO}`,
    );
    expect(migracion).toContain(
      `"tope_negocio_dia" INTEGER NOT NULL DEFAULT ${TOPE_NEGOCIO_DIA_POR_DEFECTO}`,
    );
  });
});

describe('Textos de fábrica', () => {
  const raiz = join(__dirname, '..', '..', '..');
  const migracion = readFileSync(
    join(
      raiz,
      'prisma',
      'migrations',
      '20261123200000_asistente_bookmy',
      'migration.sql',
    ),
    'utf-8',
  );
  const esquema = readFileSync(join(raiz, 'prisma', 'schema.prisma'), 'utf-8');

  it('el saludo y los botones de la migración, del esquema y del código son los mismos', () => {
    expect(migracion).toContain(
      `"saludo" VARCHAR(400) NOT NULL DEFAULT '${SALUDO_POR_DEFECTO}'`,
    );
    expect(esquema).toContain(
      `saludo         String   @default("${SALUDO_POR_DEFECTO}")`,
    );
    const lista = SUGERENCIAS_POR_DEFECTO.map((t) => `'${t}'`).join(', ');
    expect(migracion).toContain(`VALUES (1, ARRAY[${lista}])`);
  });

  it('de varios sectores, con la próxima cita y repetir el último servicio', () => {
    expect(SUGERENCIAS_POR_DEFECTO).toEqual([
      'Busca una barbería cerca',
      'Busco veterinario para mi perro',
      '¿Cuándo es mi próxima cita?',
      'Repite mi último servicio',
    ]);
    expect(SALUDO_POR_DEFECTO).toBe(
      '¡Hola! Soy tu Asistente Bookmy. Dime qué quieres reservar y te busco hueco.',
    );
  });

  it('a una cuenta en inglés le llegan en inglés; lo cambiado en el panel, tal cual', () => {
    expect(textoEnIdioma(SALUDO_POR_DEFECTO, 'en')).toBe(
      "Hi! I'm your Bookmy Assistant. Tell me what you'd like to book and I'll find you a slot.",
    );
    expect(SUGERENCIAS_POR_DEFECTO.map((t) => textoEnIdioma(t, 'en'))).toEqual([
      'Find a barber shop near me',
      'I need a vet for my dog',
      'When is my next appointment?',
      'Book my last service again',
    ]);
    /* Los de la primera versión de la migración, también. */
    expect(textoEnIdioma('Quiero hacerme las uñas', 'en')).toBe(
      'I want to get my nails done',
    );
    expect(textoEnIdioma('Promo de diciembre: -10 %', 'en')).toBe(
      'Promo de diciembre: -10 %',
    );
    expect(textoEnIdioma(SALUDO_POR_DEFECTO, 'es')).toBe(SALUDO_POR_DEFECTO);
  });

  it('el estado de una cuenta en inglés trae los de fábrica en inglés', async () => {
    const fila = {
      id: 1,
      activo: true,
      nombre: 'Asistente Bookmy',
      saludo: SALUDO_POR_DEFECTO,
      sugerencias: ['¿Cuándo es mi próxima cita?', 'Corte + barba'],
    };
    const prisma = {
      asistenteBookmyConfig: { upsert: jest.fn().mockResolvedValue(fila) },
      asistentePreferencia: {
        findUnique: jest.fn().mockResolvedValue({ activo: true }),
      },
    };
    const entorno = { get: jest.fn().mockReturnValue('clave') };
    const servicio = new AsistenteConfigService(
      prisma as unknown as PrismaService,
      entorno as unknown as ConfigService,
    );

    const estado = await servicio.estadoPara(7, 'en');

    expect(estado.saludo).toBe(
      "Hi! I'm your Bookmy Assistant. Tell me what you'd like to book and I'll find you a slot.",
    );
    expect(estado.sugerencias).toEqual([
      'When is my next appointment?',
      'Corte + barba',
    ]);
  });
});

describe('AsistenteConfigService.proveedor', () => {
  const crearCon = (variables: Record<string, string>) =>
    new AsistenteConfigService(
      {} as PrismaService,
      {
        get: jest.fn((clave: string) => variables[clave]),
      } as unknown as ConfigService,
    );

  it('nombra el modelo que de verdad se usa cuando el panel no elige uno', () => {
    expect(crearCon({ ANTHROPIC_API_KEY: 'k' }).proveedor()).toEqual({
      nombre: 'anthropic',
      modelo: 'claude-sonnet-5',
      claveConfigurada: true,
    });
    expect(
      crearCon({
        ANTHROPIC_API_KEY: 'k',
        ANTHROPIC_MODEL: 'claude-opus-5',
      }).proveedor().modelo,
    ).toBe('claude-opus-5');
    expect(
      crearCon({
        ANTHROPIC_API_KEY: 'k',
        ANTHROPIC_MODEL: 'claude-opus-5',
        ASISTENTE_BOOKMY_MODEL: ' claude-haiku-5 ',
      }).proveedor().modelo,
    ).toBe('claude-haiku-5');
    expect(
      crearCon({ LLM_PROVIDER: 'openai', OPENAI_API_KEY: 'k' }).proveedor()
        .modelo,
    ).toBe('gpt-6-luna');
  });

  it('con OpenAI el asistente usa gpt-6-luna aunque OPENAI_MODEL (la voz) diga otro', () => {
    const voz = { OPENAI_API_KEY: 'k', OPENAI_MODEL: 'gpt-4o-mini' };
    expect(crearCon(voz).proveedor().modelo).toBe('gpt-6-luna');
    expect(crearCon(voz).modeloElegido({ modelo: null } as never)).toBe(
      'gpt-6-luna',
    );
    /* La variable propia y el panel siguen mandando. */
    expect(
      crearCon({ ...voz, ASISTENTE_BOOKMY_MODEL: 'gpt-5.4-mini' }).modeloElegido(
        { modelo: '' } as never,
      ),
    ).toBe('gpt-5.4-mini');
    expect(
      crearCon(voz).modeloElegido({ modelo: ' gpt-5.4-nano ' } as never),
    ).toBe('gpt-5.4-nano');
  });

  it('el del panel manda; si está vacío, el mismo que nombra proveedor()', () => {
    const servicio = crearCon({
      ANTHROPIC_API_KEY: 'k',
      ASISTENTE_BOOKMY_MODEL: 'claude-haiku-5',
    });
    expect(servicio.modeloElegido({ modelo: 'claude-opus-5' } as never)).toBe(
      'claude-opus-5',
    );
    expect(servicio.modeloElegido({ modelo: '  ' } as never)).toBe(
      'claude-haiku-5',
    );
    expect(
      crearCon({ ANTHROPIC_API_KEY: 'k' }).modeloElegido({
        modelo: null,
      } as never),
    ).toBeUndefined();
  });
});
