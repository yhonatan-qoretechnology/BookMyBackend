import { pideSusCitas } from './intencion';

describe('pideSusCitas', () => {
  it.each([
    '¿Cuándo es mi próxima cita?',
    'cuando es mi proxima cita',
    '¿Qué citas tengo?',
    '¿Tengo alguna cita esta semana?',
    'Enséñame mis reservas',
    'Cancela mi cita del viernes',
    'Quiero anular la reserva de mañana',
    'Cancela también la de las 18:00',
    '¿A qué hora es mi cita?',
    'Quiero cambiar mi cita al sábado',
    'When is my next appointment?',
    'Do I have any appointments?',
    'What bookings do I have?',
    'Cancel my booking on Friday',
    'I need to reschedule my appointment',
    '¿Cuál es mi próxima cita?',
    "What's my next appointment?",
  ])('«%s» → sí', (texto) => {
    expect(pideSusCitas(texto)).toBe(true);
  });

  it.each([
    'Quiero cambiar algo',
    'Repite mi último servicio',
    'Busca una barbería cerca',
    'Quiero una cita para cortarme el pelo el viernes',
    'Quiero reservar mi cita de siempre',
    'Book an appointment for tomorrow',
    'I want to book my appointment',
    /* Pedir la próxima o la de siempre es reservar, no mirar sus citas. */
    'Quiero reservar mi próxima cita con Andrea',
    'Book my next appointment with Andrea',
    'Resérvame la próxima cita para el viernes',
    'Mi cita de siempre, por favor',
    'Pídeme la siguiente cita con Andrea',
    'Sí, confírmalo',
    'A las 16:30 con Andrea',
    '',
  ])('«%s» → no', (texto) => {
    expect(pideSusCitas(texto)).toBe(false);
  });
});
