import { fechaLarga, fechaRelativa, formatearPrecio, textoPlano } from './formato';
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
