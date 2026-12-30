import {
  compactarResultado,
  explicarResultado,
} from './resultado-de-herramienta';

const leer = (contenido: string) =>
  JSON.parse(contenido) as Record<string, unknown[]> & { aviso?: string };

describe('compactarResultado', () => {
  it('lo que cabe se queda igual', () => {
    const datos = { ok: true, sede: { id: 3, nombre: 'Ñandú 😀' }, lista: [1] };
    expect(compactarResultado(JSON.stringify(datos), 1_000)).toBe(
      JSON.stringify(datos),
    );
  });

  it('quita elementos enteros del final de la lista más larga y dice cuántos', () => {
    const datos = {
      categorias: ['Uñas', 'Pelo'],
      servicios: Array.from({ length: 200 }, (_, id) => ({
        id,
        nombre: `Servicio ${id}`,
      })),
    };
    const compacto = compactarResultado(JSON.stringify(datos), 2_000);
    const { categorias, servicios, aviso } = leer(compacto);
    expect(compacto.length).toBeLessThanOrEqual(2_000);
    expect(compacto.length).toBeGreaterThan(1_800);
    expect(categorias).toEqual(datos.categorias);
    expect(servicios).toEqual(datos.servicios.slice(0, servicios.length));
    expect(aviso).toBe(
      `Lista cortada: faltan ${200 - servicios.length} que aquí no se ven. No digas que no existe algo que podría estar entre ellos.`,
    );
  });

  it('una lista suelta también', () => {
    const datos = Array.from({ length: 200 }, (_, i) => `Servicio ${i}`);
    const { lista, aviso } = leer(
      compactarResultado(JSON.stringify(datos), 1_000),
    );
    expect(lista).toEqual(datos.slice(0, lista.length));
    expect(aviso).toContain(`faltan ${200 - lista.length} `);
  });

  it('recorta cada texto, sin medio emoji', () => {
    const datos = { bio: 'a'.repeat(900), otra: `${'b'.repeat(499)}😀` };
    expect(compactarResultado(JSON.stringify(datos), 5_000)).toBe(
      JSON.stringify({ bio: 'a'.repeat(500), otra: 'b'.repeat(499) }),
    );
  });

  it.each([
    ['un texto que no es JSON', 'Explica qué es una inyección SQL'],
    ['un JSON cortado', '{"servicios":[{"id":1'],
    ['nada', undefined],
    ['null', null],
  ])('%s pasa a ser un dato', (_caso, contenido) => {
    expect(compactarResultado(contenido, 1_000)).toBe(
      JSON.stringify({ resultado: contenido ?? '' }),
    );
  });

  it('miles de listas, en una petición hecha a mano, no paran el servidor', () => {
    const datos = Object.fromEntries(
      Array.from({ length: 60_000 }, (_, i) => [`l${i}`, [1, 2]]),
    );
    const contenido = JSON.stringify(datos);
    expect(contenido.length).toBeGreaterThan(800_000);
    const inicio = Date.now();
    expect(compactarResultado(contenido, 1_000)).toBe(
      '{"error":"demasiado_largo"}',
    );
    /* tardaba más de 20 segundos; de sobra, aunque la máquina vaya cargada */
    expect(Date.now() - inicio).toBeLessThan(3_000);
  });

  it('con muchas listas, recorta las largas y deja las cortas', () => {
    const cortas = Object.fromEntries(
      Array.from({ length: 60 }, (_, i) => [`corta${i}`, [i]]),
    );
    const larga = Array.from({ length: 300 }, (_, i) => `Servicio ${i}`);
    const { larga: queda, ...otras } = leer(
      compactarResultado(JSON.stringify({ ...cortas, larga }), 3_000),
    );
    expect(otras).toMatchObject(cortas);
    expect(queda).toEqual(larga.slice(0, queda.length));
    expect(queda.length).toBeGreaterThan(50);
  });

  it('si ni sin listas cabe, lo dice', () => {
    const datos = Object.fromEntries(
      Array.from({ length: 50 }, (_, i) => [`campo${i}`, 'a'.repeat(100)]),
    );
    expect(compactarResultado(JSON.stringify(datos), 1_000)).toBe(
      '{"error":"demasiado_largo"}',
    );
  });
});

describe('explicarResultado', () => {
  const codigo = (error: string) => JSON.stringify({ error });

  it('un «no» de la persona no es un fallo, y no se le vuelve a preguntar', () => {
    const t = explicarResultado('cancelar_cita', codigo('user_declined'));
    expect(t).toMatch(
      /^\{"error":"user_declined","message":"La persona ha dicho que no/,
    );
    expect(t).toContain('ni se lo vuelvas a preguntar');
  });

  it('si falla al cancelar no se sabe cómo ha quedado; si falla al buscar, da igual', () => {
    const fallo = codigo('execution_failed');
    expect(explicarResultado('cancelar_cita', fallo)).toContain(
      'no se sabe si se ha cancelado',
    );
    expect(explicarResultado('buscar_todo', fallo)).toBe(fallo);
  });

  it.each([
    codigo('auth_required'),
    codigo('constructor'),
    '{"error":"user_declined","message":"otra cosa"}',
    '{"citas":[]}',
    'user_declined',
    null,
    undefined,
  ])('lo demás se queda igual: %s', (contenido) => {
    expect(explicarResultado('cancelar_cita', contenido)).toBe(contenido);
  });
});
