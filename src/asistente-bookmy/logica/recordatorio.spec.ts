import { momentoRecordatorio, recordatorioDebido } from './recordatorio';

const H = 60 * 60_000;
const RESERVA = new Date('2099-11-20T10:00:00.000Z');
const en = (base: Date, horas: number) => new Date(base.getTime() + horas * H);

describe('momentoRecordatorio', () => {
  it('un día antes, o dos horas antes, o nada', () => {
    expect(momentoRecordatorio(en(RESERVA, 72), RESERVA)).toEqual(
      en(RESERVA, 48),
    );
    expect(momentoRecordatorio(en(RESERVA, 5), RESERVA)).toEqual(
      en(RESERVA, 3),
    );
    expect(momentoRecordatorio(en(RESERVA, 2), RESERVA)).toBeNull();
  });
});

describe('recordatorioDebido', () => {
  it('si la cita no se ha movido, vale lo guardado', () => {
    expect(
      recordatorioDebido(en(RESERVA, 72), RESERVA, en(RESERVA, 48)),
    ).toEqual(en(RESERVA, 48));
    expect(recordatorioDebido(en(RESERVA, 5), RESERVA, en(RESERVA, 3))).toEqual(
      en(RESERVA, 3),
    );
  });

  it('si la cita se ha movido a más tarde, el recordatorio también', () => {
    /* Reservada para dentro de 3 días; ahora es dentro de 6. */
    expect(
      recordatorioDebido(en(RESERVA, 144), RESERVA, en(RESERVA, 48)),
    ).toEqual(en(RESERVA, 120));
  });

  it('si la cita se ha movido a antes, el recordatorio también', () => {
    expect(
      recordatorioDebido(en(RESERVA, 30), RESERVA, en(RESERVA, 48)),
    ).toEqual(en(RESERVA, 6));
    /* Reservada con menos de un día: dos horas antes. */
    expect(
      recordatorioDebido(en(RESERVA, 12), RESERVA, en(RESERVA, 22)),
    ).toEqual(en(RESERVA, 10));
  });

  it('si ya ni las dos horas caben, dos horas antes de la nueva hora', () => {
    expect(
      recordatorioDebido(en(RESERVA, 1), RESERVA, en(RESERVA, 48)),
    ).toEqual(en(RESERVA, -1));
  });

  it('un reintento aplazado no cambia la regla', () => {
    /* Guardado = fallo + 10 minutos: se recalcula con la hora de la cita. */
    expect(
      recordatorioDebido(
        en(RESERVA, 72),
        RESERVA,
        new Date(en(RESERVA, 48).getTime() + 10 * 60_000),
      ),
    ).toEqual(en(RESERVA, 48));
  });
});
