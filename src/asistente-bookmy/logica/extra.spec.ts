import { CandidatoExtra, elegirExtra, SenalesExtra } from './extra';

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
});
