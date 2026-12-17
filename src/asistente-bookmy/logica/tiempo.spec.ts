import {
  diaEnZona,
  diaNombrado,
  diaSemanaDeDia,
  esDiaValido,
  horaLocalAInstante,
  minutosEnZona,
  resolverFecha,
  sumarDias,
} from './tiempo';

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

  /* La franja o la hora de detrás no cambian el día. */
  it.each([
    ['monday morning', '2026-12-21'],
    ['friday evening', '2026-12-18'],
    ['next friday in the afternoon', '2026-12-18'],
    ['tomorrow at 5pm', '2026-12-17'],
    ['tomorrow early', '2026-12-17'],
    ['mañana por la mañana', '2026-12-17'],
    ['mañana tarde', '2026-12-17'],
    ['mañana a mediodía', '2026-12-17'],
    ['el viernes por la tarde', '2026-12-18'],
    ['viernes a las 10', '2026-12-18'],
    ['el lunes a primera hora', '2026-12-21'],
    ['hoy por la noche', '2026-12-16'],
  ])('«%s» → %s (con la franja detrás)', (texto, dia) => {
    expect(resolverFecha(texto, hoy)).toBe(dia);
  });

  it('una franja sola no es un día', () => {
    expect(resolverFecha('por la mañana', hoy)).toBeNull();
    expect(resolverFecha('this morning', hoy)).toBeNull();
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

describe('diaNombrado', () => {
  /* Hoy, jueves 17 de diciembre de 2026. */
  const hoy = '2026-12-17';

  it.each([
    ['Quiero cita el miércoles por la tarde', '2026-12-23'],
    ['Monday morning works for me', '2026-12-21'],
    /* «mañana por la mañana» es mañana */
    ['Mañana por la mañana', '2026-12-18'],
    ['mañana a primera hora', '2026-12-18'],
    ['pasado mañana por la tarde', '2026-12-19'],
    ['the day after tomorrow', '2026-12-19'],
    ['el próximo martes', '2026-12-22'],
    ['el martes que viene', '2026-12-22'],
    ['next Friday at 5pm', '2026-12-18'],
    ['¿Y el jueves?', '2026-12-17'],
    ['el día 2', '2027-01-02'],
    /* la hora no es el día del mes */
    ['el viernes 10:30', '2026-12-18'],
    ['el viernes a las 10', '2026-12-18'],
    ['tomorrow at 9', '2026-12-18'],
    /* «may» no es mayo */
    ['May I book tomorrow?', '2026-12-18'],
    /* lo negado no cuenta */
    ['Hoy no, mañana', '2026-12-18'],
    ['No, mejor el viernes', '2026-12-18'],
    ['Te he pedido el miércoles, no el lunes', '2026-12-23'],
    /* dos formas del mismo día */
    ['Can I come tomorrow morning or Friday?', '2026-12-18'],
    ['Quiero un masaje en Demo Playa el miércoles por la tarde', '2026-12-23'],
    ['What times do you have on Monday morning?', '2026-12-21'],
    ['El lunes no puedo, ¿y el martes?', '2026-12-22'],
    ['Lo antes posible, mañana si puede ser', '2026-12-18'],
    /* un límite de hora no es un límite del día */
    ['el viernes antes de las 11', '2026-12-18'],
    ['el miércoles por la mañana, a partir de las 10:30', '2026-12-23'],
    ['el lunes después de comer', '2026-12-21'],
    ['Monday after 5pm', '2026-12-21'],
    /* lo que ya tiene va en otra frase */
    [
      'Ya tengo cita el lunes; ¿hay algo el miércoles por la mañana?',
      '2026-12-23',
    ],
    ['Busca para el lunes, que el martes trabajo', '2026-12-21'],
    /* tenerlo libre, tener que ir o pedirlo no es algo que ya tiene */
    ['Tengo libre el lunes por la mañana', '2026-12-21'],
    ['Tengo que cortarme el pelo el lunes por la mañana', '2026-12-21'],
    ['Can I have a haircut on Monday morning?', '2026-12-21'],
    ['Quiero una cita el lunes por la mañana', '2026-12-21'],
    /* al cambiar una cita, cuenta el día al que va, no el «del» que tiene */
    ['Cámbiala al miércoles por la mañana', '2026-12-23'],
    ['Quiero mover la cita del lunes al miércoles por la mañana', '2026-12-23'],
  ])('«%s» → %s', (texto, dia) => {
    expect(diaNombrado(texto, hoy)).toBe(dia);
  });

  it.each([
    /* una franja no es un día */
    'por la mañana',
    'Mejor por la mañana, si puede ser',
    'toda la mañana',
    'una mañana de estas',
    'this morning',
    'in the afternoon please',
    /* dos días, un día negado o algo que no está claro */
    'el lunes o el martes',
    'el lunes no puedo',
    'la semana que viene',
    'los sábados',
    'el 5 de enero',
    'el lunes pasado',
    /* «el 2» puede ser la opción 2 */
    'quiero el 2',
    'Hola, quiero cortarme el pelo',
    '',
    /* un límite: el día no es el que busca */
    '¿Tienes algo antes del viernes?',
    'Anything before Friday?',
    'después del lunes',
    '¿Hay hueco después del lunes?',
    'after Monday',
    'a partir del lunes',
    'hasta el viernes',
    '¿Qué tienes hasta el viernes?',
    'by Friday',
    'Something after Monday morning?',
    /* algo que ya tiene ese día, o el día de una cita suya */
    'Mi cita del miércoles, ¿la puedes adelantar un día?',
    'Ya tengo cita el lunes; ¿qué hay otro día?',
    'Quiero cambiar mi cita del lunes, ¿qué otros días tienes?',
    'Quiero cambiar la cita del lunes por la mañana',
    'Tengo una boda el sábado y quiero hacerme las uñas antes',
    'I have a wedding on Saturday',
    'Do I have an appointment on Monday?',
    'Can you move my appointment on Monday?',
    'Cancel my Monday appointment',
    /* un día que no le va */
    'El lunes me viene fatal',
    'El lunes me viene mal',
    'El lunes no me va',
    'El lunes imposible',
    'Monday is bad for me',
  ])('«%s» → ninguno', (texto) => {
    expect(diaNombrado(texto, hoy)).toBeNull();
  });
});
