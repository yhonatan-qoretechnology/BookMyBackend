import { diaEnZona, diaSemanaDeDia, esDiaValido, horaLocalAInstante, minutosEnZona, resolverFecha, sumarDias } from './tiempo';

describe('tiempo', () => {
  it('convierte la hora de pared de Madrid a UTC en invierno y en verano', () => {
    expect(horaLocalAInstante('2026-11-27', 16 * 60 + 30, 'Europe/Madrid').toISOString()).toBe('2026-11-27T15:30:00.000Z');
    expect(horaLocalAInstante('2026-07-10', 9 * 60, 'Europe/Madrid').toISOString()).toBe('2026-07-10T07:00:00.000Z');
  });

  it('convierte la hora de Bogotá (UTC−5 todo el año)', () => {
    expect(horaLocalAInstante('2026-11-27', 19 * 60 + 30, 'America/Bogota').toISOString()).toBe('2026-11-28T00:30:00.000Z');
  });

  it('acierta el día del cambio de hora en Madrid', () => {
    // 29/03/2026: a las 2:00 pasan a ser las 3:00. Las 10:00 ya son UTC+2.
    expect(horaLocalAInstante('2026-03-29', 10 * 60, 'Europe/Madrid').toISOString()).toBe('2026-03-29T08:00:00.000Z');
  });

  it('lee día y minutos en la zona', () => {
    const instante = new Date('2026-11-28T00:30:00.000Z');
    expect(diaEnZona(instante, 'America/Bogota')).toBe('2026-11-27');
    expect(minutosEnZona(instante, 'America/Bogota')).toBe(19 * 60 + 30);
    expect(diaEnZona(instante, 'Europe/Madrid')).toBe('2026-11-28');
  });

  it('suma días y calcula el día de la semana', () => {
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28');
    expect(diaSemanaDeDia('2026-11-27')).toBe(5); // viernes
  });

  it('valida fechas de calendario', () => {
    expect(esDiaValido('2026-02-29')).toBe(false);
    expect(esDiaValido('2028-02-29')).toBe(true);
    expect(esDiaValido('27/11/2026')).toBe(false);
  });
});

describe('resolverFecha', () => {
  /* Hoy, miércoles 16 de diciembre de 2026. */
  const hoy = '2026-12-16';

  it.each([
    ['2026-12-18', '2026-12-18'],
    ['2026-12-18T10:00', '2026-12-18'],
    ['hoy', '2026-12-16'],
    ['mañana', '2026-12-17'],
    ['Pasado mañana', '2026-12-18'],
    ['today', '2026-12-16'],
    ['tomorrow', '2026-12-17'],
    ['the day after tomorrow', '2026-12-18'],
    ['viernes', '2026-12-18'],
    ['el viernes', '2026-12-18'],
    ['Friday', '2026-12-18'],
    ['this friday', '2026-12-18'],
    ['sábado', '2026-12-19'],
    ['lunes', '2026-12-21'],
    ['Monday', '2026-12-21'],
    ['miércoles', '2026-12-16'],
    ['el próximo miércoles', '2026-12-23'],
    ['next Wednesday', '2026-12-23'],
    ['viernes 18', '2026-12-18'],
    ['el 18', '2026-12-18'],
    ['el 2', '2027-01-02'],
    /* «que viene», como «próximo»: hoy es miércoles. */
    ['el miércoles que viene', '2026-12-23'],
    ['el viernes que viene', '2026-12-18'],
  ])('«%s» → %s', (texto, dia) => {
    expect(resolverFecha(texto, hoy)).toBe(dia);
  });

  it('lo que no entiende, null (una fecha pasada se devuelve tal cual)', () => {
    expect(resolverFecha('viernes 19', hoy)).toBeNull();
    expect(resolverFecha('18/12/2026', hoy)).toBeNull();
    /* Dos números: no se adivina cuál es el día (antes, «18/12» era el 12). */
    expect(resolverFecha('18/12', hoy)).toBeNull();
    expect(resolverFecha('viernes 18 19', hoy)).toBeNull();
    expect(resolverFecha('la semana que viene', hoy)).toBeNull();
    expect(resolverFecha('2026-02-30', hoy)).toBeNull();
    expect(resolverFecha('', hoy)).toBeNull();
    expect(resolverFecha('2025-12-18', hoy)).toBe('2025-12-18');
  });
});
