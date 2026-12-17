import {
  distanciaLegible,
  estadoDeCita,
  fechaLarga,
  fechaRelativa,
  formatearPrecio,
  idiomaClaro,
  idiomaDelTexto,
  metrosMostrados,
  textoPlano,
} from './formato';
import { resumenSemanal } from './horario';
import { contextoVacio, notaDeContexto, recortarHistorial } from './memoria';

describe('formato', () => {
  it('escribe precios como en el chat', () => {
    expect(formatearPrecio(25, 'EUR').replace(/\s/g, ' ')).toBe('25 €');
    expect(formatearPrecio(33.5, 'EUR').replace(/\s/g, ' ')).toBe('33,50 €');
    expect(formatearPrecio(45000, 'COP').replace(/\s/g, ' ')).toMatch(/45\.000/);
  });

  it('escribe fechas en lenguaje natural', () => {
    expect(fechaLarga('2026-11-27')).toBe('viernes 27 de noviembre');
    expect(fechaRelativa('2026-11-23', '2026-11-23')).toBe('hoy');
    expect(fechaRelativa('2026-11-24', '2026-11-23')).toBe('mañana');
    expect(fechaRelativa('2026-11-27', '2026-11-23')).toBe('el viernes 27');
    expect(fechaRelativa('2026-12-15', '2026-11-23')).toBe('el martes 15 de diciembre');
  });

  it('quita el markdown que se le escape al modelo', () => {
    expect(textoPlano('**¡Hecho!** Te espero:\n- el *viernes*\n\n\n\n## Gracias')).toBe('¡Hecho! Te espero:\nel viernes\n\nGracias');
  });
});

describe('memoria', () => {
  it('el historial que se manda al modelo empieza siempre por el usuario', () => {
    const r = recortarHistorial([
      { rol: 'assistant', texto: 'Hola' },
      { rol: 'user', texto: 'Quiero uñas' },
      { rol: 'assistant', texto: '¿Cuándo?' },
    ]);
    expect(r[0].rol).toBe('user');
    expect(r).toHaveLength(2);
  });

  it('respeta el presupuesto de mensajes', () => {
    const muchos = Array.from({ length: 40 }, (_, i) => ({ rol: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', texto: `m${i}` }));
    const r = recortarHistorial(muchos, 10);
    expect(r.length).toBeLessThanOrEqual(10);
    expect(r[r.length - 1].texto).toBe('m39');
  });

  it('la nota de contexto lleva lo que hay sobre la mesa', () => {
    const ctx = contextoVacio();
    ctx.huecos = [
      {
        ref: 'h1',
        sedeId: 3,
        sede: 'Estudio Aura',
        dia: '2026-11-27',
        hora: '16:30',
        profesionalId: 10,
        profesional: 'Andrea',
        tramos: [
          {
            servicioId: 1,
            servicio: 'Manicura semipermanente',
            profesionalId: 10,
            profesional: 'Andrea',
            inicio: '2026-11-27T15:30:00.000Z',
            fin: '2026-11-27T16:30:00.000Z',
            duracion: 60,
            importe: 25,
            moneda: 'EUR',
          },
        ],
      },
    ];
    ctx.propuesta = {
      ref: 'p2',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00.000Z',
      sede: 'Estudio Aura',
      dia: '2026-11-27',
      hora: '16:30',
      tramos: ctx.huecos[0].tramos,
    };
    const nota = notaDeContexto(ctx, {
      ahora: new Date('2026-11-23T14:30:00Z'),
      zona: 'Europe/Madrid',
      modoPrueba: true,
      indicaciones: 'Esta semana, 10 % en pedicura.',
    });
    expect(nota).toContain('h1 = el viernes 27 a las 16:30 con Andrea');
    expect(nota).toContain('Propuesta pendiente p2');
    expect(nota).toContain('MODO PRUEBA');
    expect(nota).toContain('10 % en pedicura');
    expect(nota).toContain('15:30');
  });
});

describe('textos de las tarjetas en el idioma de la app', () => {
  it('el estado de una cita, legible y no el enum', () => {
    expect(estadoDeCita('CONFIRMED')).toBe('Confirmada');
    expect(estadoDeCita('PENDING', 'en')).toBe('Pending');
    expect(estadoDeCita('NO_SHOW', 'en')).toBe('No-show');
    expect(estadoDeCita('OTRO')).toBe('OTRO');
  });

  it('la distancia, con la coma o el punto de cada idioma', () => {
    expect(distanciaLegible(2.43)).toBe('2,4 km');
    expect(distanciaLegible(2.43, 'en')).toBe('2.4 km');
    expect(distanciaLegible(0.34, 'en')).toBe('350 m');
    expect(distanciaLegible(14.6)).toBe('15 km');
  });

  it('se ordena con la misma distancia redondeada que se enseña', () => {
    /* 340 m y 360 m se ven igual («350 m»); 380 m ya es «400 m». */
    expect(metrosMostrados(0.34)).toBe(metrosMostrados(0.36));
    expect(metrosMostrados(0.34)).toBeLessThan(metrosMostrados(0.38));
    expect(metrosMostrados(0.01)).toBe(50);
    expect(metrosMostrados(2.43)).toBe(2400);
    expect(metrosMostrados(14.6)).toBe(15000);
  });

  it('el horario de la semana, en inglés para una cuenta en inglés', () => {
    const filas = [1, 2, 3, 4, 5].map((d) => ({
      diaSemana: d,
      horaApertura: '09:00',
      horaCierre: '20:00',
      activo: true,
    }));
    expect(resumenSemanal(filas, null)).toBe(
      'lun 09:00–20:00 · mar 09:00–20:00 · mié 09:00–20:00 · jue 09:00–20:00 · vie 09:00–20:00 · sáb cerrado · dom cerrado',
    );
    expect(resumenSemanal(filas, null, 'en')).toBe(
      'Mon 09:00–20:00 · Tue 09:00–20:00 · Wed 09:00–20:00 · Thu 09:00–20:00 · Fri 09:00–20:00 · Sat closed · Sun closed',
    );
  });
});

describe('idiomaDelTexto', () => {
  it('reconoce el idioma en que escribe, si se ve claro', () => {
    expect(idiomaDelTexto('¿Cuándo es mi próxima cita?')).toBe('es');
    expect(idiomaDelTexto('Hola')).toBe('es');
    expect(idiomaDelTexto('When is my next appointment?')).toBe('en');
    expect(idiomaDelTexto("I'd like a haircut tomorrow")).toBe('en');
  });

  it('si no se ve claro, null (se usa el de su app)', () => {
    expect(idiomaDelTexto('Confirmar')).toBeNull();
    expect(idiomaDelTexto('ok')).toBeNull();
    expect(idiomaDelTexto('Andrea')).toBeNull();
    expect(idiomaDelTexto('')).toBeNull();
  });
});

describe('idiomaClaro', () => {
  it('solo con dos palabras de ventaja: una sola palabra no cambia el idioma', () => {
    expect(idiomaClaro('Can you find me a haircut for tomorrow?')).toBe('en');
    expect(idiomaClaro('¿Tenéis hueco para manicura el viernes?')).toBe('es');
    expect(idiomaClaro('thanks')).toBeNull();
    expect(idiomaClaro('Vale')).toBeNull();
    expect(idiomaClaro('Hola, can you?')).toBeNull();
  });
});
