import { calcularHuecosDia, elegirHuecos, EntradaDia, ProfesionalAgenda, ventanaDeFranja } from './huecos';
import { cierresDelDia, parsearTramos, tramosDelDia } from './horario';
import { horaLocalAInstante } from './tiempo';

const TZ = 'Europe/Madrid';
const DIA = '2026-11-27'; // viernes
const MANICURA = 1;
const PARAFINA = 2;
const min = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

function profesional(id: number, nombre: string, extra: Partial<ProfesionalAgenda> = {}): ProfesionalAgenda {
  return {
    id,
    nombre,
    disponibilidad: new Map(),
    citas: [],
    buffers: new Map([
      [MANICURA, 0],
      [PARAFINA, 0],
    ]),
    servicios: new Set([MANICURA, PARAFINA]),
    ...extra,
  };
}

function entrada(cambios: Partial<EntradaDia> = {}): EntradaDia {
  return {
    dia: DIA,
    tz: TZ,
    horario: [{ inicio: min('16:00'), fin: min('20:00') }],
    festivo: false,
    cierres: [],
    profesionales: [profesional(10, 'Andrea')],
    secuencia: [{ servicioId: MANICURA, duracion: 60 }],
    ahoraMs: new Date('2026-11-23T12:00:00Z').getTime(),
    antelacionMin: 30,
    pasoMin: 30,
    ...cambios,
  };
}

const horas = (e: EntradaDia) => calcularHuecosDia(e).map((h) => `${Math.floor(h.inicioMin / 60)}:${String(h.inicioMin % 60).padStart(2, '0')}`);

describe('calcularHuecosDia', () => {
  it('ofrece las horas en las que el servicio entero cabe antes del cierre', () => {
    expect(horas(entrada())).toEqual(['16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00']);
  });

  it('el tiempo adicional también tiene que caber antes del cierre', () => {
    const pro = profesional(10, 'Andrea', { buffers: new Map([[MANICURA, 15]]) });
    expect(horas(entrada({ profesionales: [pro] })).pop()).toBe('18:30');
  });

  it('respeta las citas que ya tiene el profesional y su tiempo adicional', () => {
    const ocupada = {
      inicioMs: horaLocalAInstante(DIA, min('17:00'), TZ).getTime(),
      finMs: horaLocalAInstante(DIA, min('18:00'), TZ).getTime(),
      bufferMin: 30,
    };
    const pro = profesional(10, 'Andrea', { citas: [ocupada] });
    // 16:00 acaba a las 17:00 (cabe justo); 16:30–18:30 chocan; 18:30 ya está libre (17–18 + 30 de buffer).
    expect(horas(entrada({ profesionales: [pro] }))).toEqual(['16:00', '18:30', '19:00']);
  });

  it('no pisa un cierre parcial ni abre en festivo o en cierre de día completo', () => {
    expect(horas(entrada({ cierres: [{ todoElDia: false, inicio: min('17:00'), fin: min('19:00') }] }))).toEqual(['16:00', '19:00']);
    expect(horas(entrada({ festivo: true }))).toEqual([]);
    expect(horas(entrada({ cierres: [{ todoElDia: true, inicio: null, fin: null }] }))).toEqual([]);
  });

  it('aplica la disponibilidad del profesional buscada por fecha UTC del inicio', () => {
    const libre = profesional(10, 'Andrea', {
      disponibilidad: new Map([[DIA, { disponible: true, inicio: min('17:00'), fin: min('19:00') }]]),
    });
    expect(horas(entrada({ profesionales: [libre] }))).toEqual(['17:00', '17:30', '18:00']);
    const ausente = profesional(10, 'Andrea', { disponibilidad: new Map([[DIA, { disponible: false, inicio: null, fin: null }]]) });
    expect(horas(entrada({ profesionales: [ausente] }))).toEqual([]);
  });

  it('no ofrece nada antes de ahora más la antelación', () => {
    const ahora = horaLocalAInstante(DIA, min('17:10'), TZ).getTime();
    expect(horas(entrada({ ahoraMs: ahora }))[0]).toBe('18:00');
  });

  it('con un extra, lo encadena con el mismo profesional tras el tiempo adicional', () => {
    const pro = profesional(10, 'Andrea', {
      buffers: new Map([
        [MANICURA, 10],
        [PARAFINA, 0],
      ]),
    });
    const huecos = calcularHuecosDia(
      entrada({ profesionales: [pro], secuencia: [{ servicioId: MANICURA, duracion: 60 }, { servicioId: PARAFINA, duracion: 20 }] }),
    );
    // 60 + 10 + 20 = 90 min: lo último que cabe empieza a las 18:30.
    expect(huecos[huecos.length - 1].inicioMin).toBe(min('18:30'));
    const primero = huecos[0];
    expect(primero.tramos).toHaveLength(2);
    expect(primero.tramos[1].inicio.toISOString()).toBe(horaLocalAInstante(DIA, min('17:10'), TZ).toISOString());
  });

  it('descarta al profesional que no hace los dos servicios', () => {
    const soloManicura = profesional(11, 'Paula', { servicios: new Set([MANICURA]) });
    const huecos = calcularHuecosDia(
      entrada({ profesionales: [soloManicura], secuencia: [{ servicioId: MANICURA, duracion: 60 }, { servicioId: PARAFINA, duracion: 20 }] }),
    );
    expect(huecos).toEqual([]);
  });
});

describe('elegirHuecos', () => {
  const todos = calcularHuecosDia(
    entrada({
      horario: [{ inicio: min('09:00'), fin: min('20:00') }],
      profesionales: [profesional(10, 'Andrea'), profesional(11, 'Paula')],
    }),
  );

  it('enseña pocas horas, distintas y repartidas por el día', () => {
    const elegidos = elegirHuecos(todos, { maximo: 4 });
    expect(elegidos).toHaveLength(4);
    const minutos = elegidos.map((h) => h.inicioMin);
    expect(new Set(minutos).size).toBe(4);
    for (let i = 1; i < minutos.length; i++) expect(minutos[i] - minutos[i - 1]).toBeGreaterThanOrEqual(90);
  });

  it('prefiere al profesional habitual a igualdad de hora', () => {
    const elegidos = elegirHuecos(todos, { maximo: 3, profesionalPreferidoId: 11 });
    expect(elegidos.every((h) => h.profesional === 'Paula')).toBe(true);
  });

  it('con hora ideal, devuelve las más cercanas', () => {
    const elegidos = elegirHuecos(todos, { maximo: 2, preferidaMin: min('16:40') });
    expect(elegidos.map((h) => h.inicioMin)).toEqual([min('16:30'), min('17:00')]);
  });

  it('filtra por franja', () => {
    const tarde = ventanaDeFranja('tarde')!;
    const elegidos = elegirHuecos(todos, { maximo: 6, desdeMin: tarde.desde, hastaMin: tarde.hasta });
    expect(elegidos.every((h) => h.inicioMin >= tarde.desde && h.inicioMin <= tarde.hasta)).toBe(true);
  });
});

describe('horario de la sede', () => {
  it('manda la tabla horario_sede; si no hay fila, el JSON por nombre de día', () => {
    const filas = [{ diaSemana: 5, horaApertura: '10:00', horaCierre: '14:00', activo: true }];
    expect(tramosDelDia(5, filas, { viernes: '09:00-20:00' })).toEqual([{ inicio: 600, fin: 840 }]);
    expect(tramosDelDia(6, filas, { Sábado: '09:00-14:00 16:00-20:00' })).toEqual([
      { inicio: 540, fin: 840 },
      { inicio: 960, fin: 1200 },
    ]);
    expect(tramosDelDia(0, filas, { domingo: 'Cerrado' })).toEqual([]);
  });

  it('descarta tramos ilegibles', () => {
    expect(parsearTramos('09:00-08:00 xx-yy 10:00-12:00')).toEqual([{ inicio: 600, fin: 720 }]);
  });

  it('en Bogotá aplica un cierre guardado a medianoche UTC en los dos días posibles', () => {
    const json = ['2026-12-25'];
    expect(cierresDelDia('2026-12-25', [], json, 'America/Bogota')).toHaveLength(1);
    expect(cierresDelDia('2026-12-24', [], json, 'America/Bogota')).toHaveLength(1);
    expect(cierresDelDia('2026-12-26', [], json, 'America/Bogota')).toHaveLength(0);
  });
});
