import {
  diaConNumero,
  diaEnZona,
  diaNombrado,
  diaSemanaDeDia,
  esDiaValido,
  fechaFueraDelNumero,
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

  /* La segunda revisión: la franja del día que pide se corrige aunque la
     frase diga algo más (por qué, con quién, a qué hora)… */
  it.each([
    [
      'El lunes por la mañana después de dejar a los niños en el cole',
      '2026-12-21',
    ],
    [
      'Solo puedo el lunes por la mañana porque trabajo por la tarde',
      '2026-12-21',
    ],
    ['Can I get a haircut by Lucía on Monday morning?', '2026-12-21'],
    ['I would like a haircut from Lucía on Monday morning', '2026-12-21'],
    [
      'I can only do Monday morning because I work in the afternoon',
      '2026-12-21',
    ],
    ['Monday morning as I work in the afternoon', '2026-12-21'],
    ['Quiero un corte el lunes por la mañana', '2026-12-21'],
    ['Monday morning please', '2026-12-21'],
    [
      'Quiero el corte el lunes por la mañana, que el martes trabajo',
      '2026-12-21',
    ],
    [
      'Quiero el corte el lunes por la mañana que el martes trabajo',
      '2026-12-21',
    ],
    ['Para el lunes por la mañana, que tengo una boda el martes', '2026-12-21'],
    ['El lunes por la mañana, que por la tarde me viene fatal', '2026-12-21'],
    ['el lunes por la mañana si es posible, no tengo prisa', '2026-12-21'],
    ['I am busy on Monday, Tuesday morning then', '2026-12-22'],
    [
      'Quiero un corte el lunes por la mañana y después una manicura',
      '2026-12-21',
    ],
    [
      'Quiero un corte el lunes por la mañana, y después una manicura',
      '2026-12-21',
    ],
    ['Would Monday morning work?', '2026-12-21'],
    [
      'Quiero adelantar mi cita del miércoles al lunes por la mañana',
      '2026-12-21',
    ],
    ['Esta tarde no puedo, el lunes por la mañana sí', '2026-12-21'],
    ['Quiero un corte con Lucía el lunes por la mañana', '2026-12-21'],
    ['Quiero el mismo corte que antes, el lunes por la mañana', '2026-12-21'],
    [
      'Mi cita del miércoles, ¿la puedes pasar al jueves por la mañana?',
      '2026-12-17',
    ],
    ['Tengo una boda el sábado, mejor el viernes por la mañana', '2026-12-18'],
    ['Hoy no, mañana por la mañana', '2026-12-18'],
    /* un límite de hora sigue sin ser un límite del día */
    ['El viernes por la mañana a las 10:30', '2026-12-18'],
    ['El viernes por la mañana antes de las 11', '2026-12-18'],
    ['El lunes por la mañana, antes de las 11', '2026-12-21'],
    ['El lunes por la mañana después de las 10', '2026-12-21'],
    ['El lunes por la mañana a partir de las 10', '2026-12-21'],
    ['El lunes por la mañana desde las 10', '2026-12-21'],
    ['El lunes por la mañana hasta las 12', '2026-12-21'],
    ['Monday morning before 11', '2026-12-21'],
    ['Monday morning after 10', '2026-12-21'],
    ['Monday morning from 9 to 11', '2026-12-21'],
    ['Monday morning until noon', '2026-12-21'],
    ['Quiero cita el lunes por la mañana, a partir de las 10', '2026-12-21'],
    [
      'Quiero cita el lunes por la mañana, pero después de las 10',
      '2026-12-21',
    ],
    [
      'Quiero un corte el lunes por la mañana, después del trabajo no puedo',
      '2026-12-21',
    ],
  ])('«%s» → %s', (texto, dia) => {
    expect(diaNombrado(texto, hoy)).toBe(dia);
  });

  /* …pero no el día que quiere evitar: lo que ya tiene ese día (su cita,
     su boda, un viaje, una operación), un límite sin día («antes»,
     «earlier», «adelantar») en cualquier frase, u otro día a elegir. */
  it.each([
    'Mi boda es el sábado por la mañana, ¿me puedes hacer las uñas antes?',
    'Mi cita es el lunes por la mañana, ¿tienes algo antes?',
    'Mi cita es el lunes por la mañana. ¿Me la puedes adelantar?',
    'My appointment is on Monday morning. Can you find me something earlier?',
    'El lunes por la mañana me voy de viaje, ¿qué tienes antes?',
    'Me operan el lunes por la mañana, ¿tienes algo antes?',
    'El lunes por la mañana es mi boda, quiero el peinado el día antes',
    '¿Tienes algo esta mañana o el lunes?',
    'Mi cita es el lunes por la mañana',
    'My appointment is on Monday morning',
    'Me operan el lunes por la mañana',
    'Me voy de viaje el lunes por la mañana',
    'Mi boda es el sábado por la mañana',
    'My flight is on Monday morning',
    'Antes del viernes, por la mañana',
    'Por la mañana, hasta el lunes',
    'A partir del lunes por la mañana',
    'by Friday morning',
    'El lunes o el martes por la mañana',
    'El lunes por la mañana desde casa no puedo llamar, mejor por aquí',
    'El lunes por la mañana o más tarde',
    'Quiero cita el lunes por la mañana, ¿o algo después?',
    'Quiero cita el lunes por la mañana antes de mi boda',
  ])('«%s» → ninguno', (texto) => {
    expect(diaNombrado(texto, hoy)).toBeNull();
  });

  /* Ronda 7, DIA-vetos-anchos: «lo más pronto posible» es la hora que
     prefiere ese día; «antes» o «después» que hablan de otra cosa (lo que
     hacía, lo que hará después) no piden otro día; y un evento que solo
     dice para qué lo quiere («para mi boda») no quita el día. */
  it.each([
    ['El lunes por la mañana, lo más pronto posible', '2026-12-21'],
    ['El lunes por la mañana, lo más temprano posible', '2026-12-21'],
    ['El lunes por la mañana, lo más pronto que se pueda', '2026-12-21'],
    ['El lunes por la mañana, lo más tarde posible', '2026-12-21'],
    ['Monday morning, the earlier the better', '2026-12-21'],
    ['Monday morning, the sooner the better', '2026-12-21'],
    ['Monday morning, as early as possible', '2026-12-21'],
    ['Quiero un peinado el sábado por la mañana para mi boda', '2026-12-19'],
    ['Necesito maquillaje el sábado por la mañana para una boda', '2026-12-19'],
    ['El sábado por la mañana para una boda', '2026-12-19'],
    ['Saturday morning for my wedding', '2026-12-19'],
    ['El lunes por la mañana para la comunión de mi hija', '2026-12-21'],
    ['Quería cita el lunes por la mañana. Antes iba con Lucía', '2026-12-21'],
    ['El lunes por la mañana. Antes me lo hacía Lucía', '2026-12-21'],
    ['El lunes por la mañana, después del médico', '2026-12-21'],
    [
      'Me gustaría el lunes por la mañana, después tengo que trabajar',
      '2026-12-21',
    ],
    ['El lunes por la mañana, después voy a trabajar', '2026-12-21'],
    ['Monday morning after my yoga class', '2026-12-21'],
    ['Monday morning, before the wedding', '2026-12-21'],
  ])('«%s» → %s', (texto, dia) => {
    expect(diaNombrado(texto, hoy)).toBe(dia);
  });

  it.each([
    /* el evento es ese día */
    'El sábado por la mañana tengo una boda, quiero peinarme antes',
    'Tengo una boda el sábado por la mañana',
    'La boda del sábado por la mañana, ¿me peinas antes?',
    'Quiero un peinado para mi boda del sábado por la mañana',
    'Necesito maquillaje para una boda el sábado por la mañana',
    'For my wedding on Saturday morning',
    'Me caso el sábado por la mañana',
    /* pide otro hueco */
    'El lunes por la mañana, ¿tienes algo antes?',
    'El lunes por la mañana, ¿hay algo antes?',
    'El lunes por la mañana, ¿puede ser antes?',
    'El lunes por la mañana o un poco después',
    'El lunes por la mañana, ¿antes o después?',
    'El lunes por la mañana, ¿y antes de eso?',
    'El lunes por la mañana, ¿tienes algo después?',
    'Lunes por la mañana, y si no, después',
    'Mi cita es el lunes por la mañana, ¿me la pones después?',
    'Monday morning, or something earlier',
    'Monday morning, earlier if possible',
    'Monday morning or later',
  ])('«%s» → ninguno', (texto) => {
    expect(diaNombrado(texto, hoy)).toBeNull();
  });

  /* Ronda 8, R7-DIA-PROPOSITO-COMPUESTO: entre «para» y el evento puede ir
     de quién o de qué es, y «de trabajo» tras un evento no es que trabaje
     ese día. */
  it.each([
    ['I need a haircut on Monday morning for a job interview', '2026-12-21'],
    [
      "I need an updo on Saturday morning for my sister's wedding",
      '2026-12-19',
    ],
    ["Saturday morning please, for my best friend's wedding", '2026-12-19'],
    [
      'Can I get my nails done Monday morning for a work meeting?',
      '2026-12-21',
    ],
    [
      'Necesito las uñas el lunes por la mañana para una entrevista de trabajo',
      '2026-12-21',
    ],
    [
      'Necesito las uñas el lunes por la mañana para una reunión de trabajo',
      '2026-12-21',
    ],
    [
      'Quiero un peinado el sábado por la mañana para la boda de mi hermana',
      '2026-12-19',
    ],
    ['Quiero cita el lunes por la mañana para ir a la boda', '2026-12-21'],
    [
      'Mi entrevista de trabajo es el lunes, quiero el corte el viernes por la mañana',
      '2026-12-18',
    ],
    /* trabajar de verdad sigue quitando el día */
    ['El lunes trabajo, mejor el martes por la mañana', '2026-12-22'],
  ])('ronda 8: «%s» → %s', (texto, dia) => {
    expect(diaNombrado(texto, hoy)).toBe(dia);
  });

  it.each([
    'Tengo una entrevista de trabajo el lunes',
    'I have a job interview on Monday',
    "My sister's wedding is on Saturday",
    'Necesito un peinado para la boda de mi hermana del sábado',
  ])('ronda 8: «%s» → ninguno (es el día del evento)', (texto) => {
    expect(diaNombrado(texto, hoy)).toBeNull();
  });
});

/* APP-2: «el jueves 7 por la mañana» se buscaba el jueves de esta semana
   («jueves» → 24/12) o el 7 ya pasado («2026-12-07»), y «el lunes 4 de
   enero» como «2026-01-04». Mensajes 3242-3243 y 3276-3279. */
describe('diaConNumero', () => {
  /* Miércoles 23 de diciembre de 2026. */
  const HOY = '2026-12-23';
  const dia = (texto: string) => diaConNumero(texto, HOY)?.dia ?? null;

  it.each([
    /* los de la ronda de la app */
    ['Quiero corte y manicura el jueves 7 por la mañana en Demo Playa', '2027-01-07'],
    ['¿Y el jueves 7 a la misma hora?', '2027-01-07'],
    ['¿Tenéis hueco en Glow Fuengirola el viernes 8 por la tarde?', '2027-01-08'],
    [
      'Quiero reservar una manicura semipermanente en Glow Benalmádena con Katy Alvarez el lunes 4 de enero a las 12:30',
      '2027-01-04',
    ],
    [
      'Resérvame una manicura semipermanente en Glow Marbella con Andrea Lozano el martes 5 de enero a las 16:00',
      '2027-01-05',
    ],
    [
      '¿Me reservas un masaje relajante en Demo Centro el miércoles 6 de enero a las 17:00?',
      '2027-01-06',
    ],
    /* el año que viene, sin decirlo */
    ['¿Tienes algo el 4 de enero?', '2027-01-04'],
    ['el lunes, 4 de enero', '2027-01-04'],
    ['el jueves día 7', '2027-01-07'],
    ['el día 7 por la tarde', '2027-01-07'],
    ['el 7', '2027-01-07'],
    ['Para el 22, si puede ser', '2027-01-22'],
    /* hoy cuenta */
    ['¿Queda algo el 23?', '2026-12-23'],
    ['el jueves 7 de enero de 2027', '2027-01-07'],
    ['el jueves 7 de 10 a 12', '2027-01-07'],
    /* el mismo día dicho dos veces, o con su día de la semana aparte */
    ['El jueves 7, el 7 por la mañana', '2027-01-07'],
    ['El jueves. El 7 de enero', '2027-01-07'],
    /* en inglés */
    ['Do you have anything on Thursday 7th?', '2027-01-07'],
    ['Thursday the 7th in the morning', '2027-01-07'],
    ['Can I come on the 7th?', '2027-01-07'],
    ['January 7th at 10am', '2027-01-07'],
    ['the 7th of January', '2027-01-07'],
    ['Monday, January 4th', '2027-01-04'],
    ['7 January', '2027-01-07'],
    ['Thursday, Jan 7th', '2027-01-07'],
    ['el primero de enero', '2027-01-01'],
  ])('«%s» → %s', (texto, esperado) => {
    expect(dia(texto)).toBe(esperado);
  });

  it('dice el número, el mes y el día de la semana que nombra', () => {
    expect(diaConNumero('el lunes 4 de enero a las 12:30', HOY)).toEqual({
      dia: '2027-01-04',
      numero: 4,
      mes: 1,
      diaSemana: 1,
      noCuadra: false,
      cercano: null,
      soloElNumero: false,
    });
    expect(diaConNumero('el 7', HOY)).toMatchObject({
      numero: 7,
      mes: null,
      diaSemana: null,
      soloElNumero: true,
    });
    expect(diaConNumero('the 7th', HOY)?.soloElNumero).toBe(true);
    for (const texto of ['el día 7', 'el jueves 7', 'on the 7th', 'el 7 de enero']) {
      expect(diaConNumero(texto, HOY)?.soloElNumero).toBe(false);
    }
  });

  /* Revisión de f5f6ccb: «el miércoles 7» se buscaba el 7 de abril, el
     próximo miércoles 7, por un despiste con el día de la semana. */
  it('un día de la semana que no cae en su número: ese número, sin saltar de mes, y el de la semana más cercano', () => {
    for (const texto of ['el miércoles 7', 'el miércoles 7 de enero', '¿Tienes hueco el miércoles 7 para manicura?']) {
      expect(diaConNumero(texto, HOY)).toMatchObject({
        dia: '2027-01-07',
        diaSemana: 3,
        noCuadra: true,
        cercano: '2027-01-06',
      });
    }
    /* de 3 días antes a 3 después: el domingo 10, el lunes 4, el viernes 8 */
    expect(diaConNumero('el domingo 7', HOY)?.cercano).toBe('2027-01-10');
    expect(diaConNumero('el lunes 7', HOY)?.cercano).toBe('2027-01-04');
    expect(diaConNumero('el viernes 7', HOY)?.cercano).toBe('2027-01-08');
    /* el lunes más cercano al jueves 24 ya ha pasado (el 21) */
    expect(diaConNumero('el lunes 24', HOY)).toMatchObject({
      dia: '2026-12-24',
      noCuadra: true,
      cercano: null,
    });
  });

  /* Revisión de f5f6ccb: una hora se leía como el número del día, y «a
     las 5 de la tarde» dejaba «el jueves 7 de la tarde», que no es un día. */
  it.each([
    ['Quiero manicura el jueves 7 a las 5 de la tarde en Glow Benalmádena', '2027-01-07'],
    ['Quiero manicura el jueves 7 a las 10 de la mañana en Glow Benalmádena', '2027-01-07'],
    ['Quiero corte y manicura el jueves 7 a las 5 de la tarde en Demo Playa', '2027-01-07'],
    ['el jueves 7 a las 5 y media de la tarde', '2027-01-07'],
    ['el jueves 7 sobre las 9 de la noche', '2027-01-07'],
    ['el jueves 7 antes de las 5 de la tarde', '2027-01-07'],
    ['el jueves 7 de 5 a 7 de la tarde', '2027-01-07'],
    ['el jueves 7 de 17 a 19h', '2027-01-07'],
    ['el jueves 7, 17-19h', '2027-01-07'],
    ['el jueves 7 a las 7 p. m.', '2027-01-07'],
    ['Thursday 7th at 5 pm', '2027-01-07'],
    ['Thursday 7th, 5-7pm', '2027-01-07'],
    /* «por la mañana» es la franja de ese día */
    ['el jueves 7 por la mañana', '2027-01-07'],
  ])('con la hora: «%s» → %s', (texto, esperado) => {
    expect(dia(texto)).toBe(esperado);
  });

  it.each([
    /* las horas no son días */
    '¿Tienes algo de manicura en Glow Benalmádena el jueves 17-19h?',
    'Manicure at Glow Benalmádena Thursday 5-7pm',
    'Manicure on Thursday 5 - 7 pm',
    'el jueves 17h-19h',
    'el jueves 17:00-19:30',
    'Manicura en Glow Benalmádena el sábado 10 y media',
    'el sábado 10 y cuarto',
    'el sábado 10 menos cuarto',
    'Manicura en Glow Benalmádena el jueves 7 p. m.',
    'el jueves 7 p.m.',
    'el jueves 7 a. m.',
    'el jueves 7 en punto',
    'Thursday 7 oclock',
    "Thursday 7 o'clock",
    'el jueves 5 de la tarde',
    'el jueves 12 del mediodía',
  ])('una hora: «%s» → null', (texto) => {
    expect(diaConNumero(texto, HOY)).toBeNull();
  });

  it.each([
    /* sin número: es cosa de diaNombrado */
    'el jueves',
    'Quiero cita el lunes por la mañana',
    'Quiero cortarme el pelo',
    /* dos días, o dos números */
    'el 7 o el 8',
    'el jueves 7 o el viernes 8',
    'del 7 al 9 de enero',
    'el jueves 7 y 8 de enero',
    'mañana o el jueves 7',
    /* lo que no busca */
    'el jueves 7 no puedo',
    'Mi cita del jueves 7, ¿la puedes mover?',
    'Mi boda es el sábado 9, ¿me haces las uñas antes?',
    '¿Tienes algo antes del 7?',
    '¿Qué tienes hasta el jueves 7?',
    'last Thursday the 7th',
    /* números que no son días */
    'a las 7',
    'el de las 7',
    'el 2 de la lista',
    'la opción 2',
    'the 2nd option',
    'el primero',
    'Tengo 30 años',
    '¿Hay el 15% de descuento?',
    'una semana del 7',
    'el 18/12',
  ])('«%s» → null', (texto) => {
    expect(diaConNumero(texto, HOY)).toBeNull();
  });
});

describe('fechaFueraDelNumero', () => {
  const HOY = '2026-12-23';
  const jueves7 = diaConNumero('el jueves 7 por la mañana', HOY)!;
  const cuatroDeEnero = diaConNumero('el 4 de enero', HOY)!;

  it.each([
    /* la de luna (3243) y la de gpt-4o-mini (3277), y sin fecha */
    ['jueves', true],
    ['2026-12-07', true],
    [null, true],
    ['2027-01-08', true],
    ['jueves 7 de enero', true],
    /* la buena, dicha de cualquier forma */
    ['2027-01-07', false],
    ['jueves 7', false],
    /* otro jueves 7 que eligió él */
    ['2027-10-07', false],
  ])('«el jueves 7» con «%s» del modelo → %s', (fecha, esperado) => {
    expect(fechaFueraDelNumero(fecha, jueves7, HOY)).toBe(esperado);
  });

  it.each([
    /* gpt-4o-mini (3257): el año pasado */
    ['2026-01-04', true],
    ['2027-02-04', true],
    ['lunes', true],
    ['2027-01-04', false],
  ])('«el 4 de enero» con «%s» del modelo → %s', (fecha, esperado) => {
    expect(fechaFueraDelNumero(fecha, cuatroDeEnero, HOY)).toBe(esperado);
  });

  it('el día de la semana que no cuadra: valen su número y el de la semana más cercano, y se avisa aparte', () => {
    for (const texto of ['el miércoles 7 de enero', 'el miércoles 7']) {
      const n = diaConNumero(texto, HOY)!;
      expect(fechaFueraDelNumero('2027-01-07', n, HOY)).toBe(false);
      expect(fechaFueraDelNumero('2027-01-06', n, HOY)).toBe(false);
      /* otro miércoles 7, otro miércoles u otro día */
      expect(fechaFueraDelNumero('2027-04-07', n, HOY)).toBe(true);
      expect(fechaFueraDelNumero('miércoles', n, HOY)).toBe(true);
      expect(fechaFueraDelNumero('2027-01-13', n, HOY)).toBe(true);
      expect(fechaFueraDelNumero(null, n, HOY)).toBe(true);
    }
  });
});
