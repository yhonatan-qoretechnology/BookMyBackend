import { diaEnZona, diaSemanaDeDia, esDiaValido, horaLocalAInstante, minutosEnZona, sumarDias } from './tiempo';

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
