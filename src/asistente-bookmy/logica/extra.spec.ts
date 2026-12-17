import {
  CandidatoExtra,
  elegirExtra,
  ordenarExtras,
  SenalesExtra,
} from './extra';

const c = (servicioId: number, nombre: string, importe: number, duracion: number, categoriaId: number | null = 1): CandidatoExtra => ({
  servicioId,
  nombre,
  importe,
  duracion,
  categoriaId,
  moneda: 'EUR',
});

const senales = (cambios: Partial<SenalesExtra> = {}): SenalesExtra => ({
  principal: { servicioId: 1, categoriaId: 1, importe: 25, duracion: 60 },
  historial: new Map(),
  encantaron: new Set(),
  combinados: new Map(),
  ...cambios,
});

describe('elegirExtra', () => {
  const parafina = c(2, 'Tratamiento de parafina', 8, 20);
  const decoracion = c(3, 'Decoración de uñas', 6, 15);
  const pedicura = c(4, 'Pedicura completa', 35, 60);
  const cejas = c(5, 'Diseño de cejas', 12, 20, 9);

  it('prefiere lo que el cliente ya se hizo y le encantó', () => {
    const r = elegirExtra(
      [parafina, decoracion],
      senales({
        historial: new Map([[2, { veces: 2, ultimoDia: 'el 2 de noviembre' }]]),
        encantaron: new Set([2]),
        combinados: new Map([[3, 10]]),
      }),
    );
    expect(r?.candidato.servicioId).toBe(2);
    expect(r?.motivo).toBe('historial');
    expect(r?.leEncanto).toBe(true);
  });

  it('sin historial, lo que se suele reservar junto', () => {
    const r = elegirExtra([parafina, decoracion], senales({ combinados: new Map([[3, 4]]) }));
    expect(r?.candidato.servicioId).toBe(3);
    expect(r?.motivo).toBe('combinado');
  });

  it('a falta de señales, la misma categoría, y la más barata si empatan', () => {
    const r = elegirExtra([parafina, decoracion, cejas], senales());
    expect(r?.candidato.servicioId).toBe(3);
    expect(r?.motivo).toBe('similar');
  });

  it('nunca propone algo largo o más caro que el servicio', () => {
    expect(elegirExtra([pedicura], senales({ historial: new Map([[4, { veces: 5, ultimoDia: 'ayer' }]]) }))).toBeNull();
  });

  it('sin ninguna razón, no propone nada', () => {
    expect(elegirExtra([cejas], senales())).toBeNull();
  });

  it('una señal más nunca deja fuera a un extra de la misma categoría', () => {
    /* Misma categoría y reservado junto una vez: antes sumaba menos
       que la categoría sola y se quedaba fuera. */
    const r = elegirExtra(
      [parafina],
      senales({ combinados: new Map([[2, 1]]) }),
    );
    expect(r?.candidato.servicioId).toBe(2);
    expect(r?.motivo).toBe('similar');
    expect(r?.detalle).toContain('una vez');
  });

  it('más pruebas nunca bajan la nota', () => {
    const sola = elegirExtra([parafina], senales());
    const conJuntos = elegirExtra(
      [parafina],
      senales({ combinados: new Map([[2, 1]]) }),
    );
    const conMasJuntos = elegirExtra(
      [parafina],
      senales({ combinados: new Map([[2, 3]]) }),
    );
    const conHistorial = elegirExtra(
      [parafina],
      senales({
        combinados: new Map([[2, 3]]),
        historial: new Map([[2, { veces: 1, ultimoDia: 'ayer' }]]),
      }),
    );
    const conEncanto = elegirExtra(
      [parafina],
      senales({
        combinados: new Map([[2, 3]]),
        historial: new Map([[2, { veces: 1, ultimoDia: 'ayer' }]]),
        encantaron: new Set([2]),
      }),
    );
    const notas = [sola, conJuntos, conMasJuntos, conHistorial, conEncanto].map(
      (r) => r?.puntos ?? -1,
    );
    for (let i = 1; i < notas.length; i++)
      expect(notas[i]).toBeGreaterThan(notas[i - 1]);
  });

  it('el extra con una señal de más gana al que solo comparte categoría', () => {
    const r = elegirExtra(
      [decoracion, parafina],
      senales({ combinados: new Map([[2, 1]]) }),
    );
    expect(r?.candidato.servicioId).toBe(2);
  });

  it('reservado junto una sola vez, sin la misma categoría, no basta', () => {
    expect(
      elegirExtra([cejas], senales({ combinados: new Map([[5, 1]]) })),
    ).toBeNull();
  });
});

describe('ordenarExtras', () => {
  it('da todos los que entran, del mejor al peor, para probar el siguiente si el mejor no cabe', () => {
    const corte = c(191, 'Corte de pelo', 18, 30, 14);
    const peinado = c(197, 'Peinado', 15, 30, 14);
    const masaje = c(196, 'Masaje relajante', 45, 60, 12);
    const lista = ordenarExtras(
      [masaje, corte, peinado],
      senales({
        principal: {
          servicioId: 192,
          categoriaId: 14,
          importe: 55,
          duracion: 90,
        },
        combinados: new Map([[191, 3]]),
      }),
    );
    expect(lista.map((x) => x.candidato.servicioId)).toEqual([191, 197]);
    expect(lista[0].motivo).toBe('combinado');
    expect(
      elegirExtra(
        [masaje, corte, peinado],
        senales({
          principal: {
            servicioId: 192,
            categoriaId: 14,
            importe: 55,
            duracion: 90,
          },
          combinados: new Map([[191, 3]]),
        }),
      ),
    ).toEqual(lista[0]);
  });
});
