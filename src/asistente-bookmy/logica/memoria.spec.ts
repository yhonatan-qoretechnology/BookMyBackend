import { PerfilCliente } from '../asistente-bookmy.tipos';
import { contextoVacio, leerContexto, notaDeContexto } from './memoria';

const perfil: PerfilCliente = {
  nombre: 'Lucía',
  idioma: 'es',
  visitas: 0,
  ultimaVisita: null,
  servicioHabitual: null,
  profesionalHabitual: null,
  serviciosQueLeEncantaron: [],
  ciudad: 'Málaga',
  lat: null,
  lng: null,
  zona: 'Europe/Madrid',
  calculadoEn: '2099-11-26T10:00:00.000Z',
};

const nota = (cambios: Partial<PerfilCliente> = {}) => {
  const ctx = contextoVacio();
  ctx.perfil = { ...perfil, ...cambios };
  return notaDeContexto(ctx, {
    ahora: new Date('2099-11-26T10:00:00.000Z'),
    zona: 'Europe/Madrid',
    modoPrueba: false,
    indicaciones: null,
  });
};

describe('notaDeContexto', () => {
  it('visitas pasadas y citas por delante van por separado', () => {
    const texto = nota({ proximas: 2 });
    expect(texto).toContain(
      '- Visitas pasadas: ninguna todavía (eso no dice nada de sus citas futuras).',
    );
    expect(texto).toContain(
      '- Próximas citas: tiene 2 reservadas. Para decir cuáles o cuándo, o para cancelarlas, usa mis_citas.',
    );
    expect(nota({ proximas: 0 })).toContain(
      '- Próximas citas: ninguna ahora mismo. Si pregunta por sus citas, compruébalo igualmente con mis_citas.',
    );
    expect(nota()).toContain(
      '- Próximas citas: sin contar. Si pregunta por sus citas, usa mis_citas.',
    );
  });

  it('si la app sabe dónde está, no se le pregunta la ciudad', () => {
    expect(nota({ lat: 36.72, lng: -4.42 })).toContain(
      '- Ubicación: la app conoce su posición (ciudad guardada: Málaga). No le preguntes la ciudad: buscar_servicios ya ordena por cercanía.',
    );
    expect(nota()).toContain(
      '- Ubicación: no ha compartido su posición; su ciudad guardada es Málaga.',
    );
    expect(nota({ ciudad: null })).toContain(
      '- Ubicación: no la sabemos. Si busca un negocio y no dice dónde, pregúntale la ciudad.',
    );
  });

  it('el huso horario no se lee como su ciudad', () => {
    expect(nota()).toMatch(
      /hora del usuario \(huso horario Europe\/Madrid: es una zona horaria, no su ciudad\)/,
    );
  });

  it('dice el idioma de la app', () => {
    expect(nota()).toContain('Idioma de la app: español (es).');
    expect(nota({ idioma: 'en' })).toContain(
      'Idioma de la app: inglés (en). Contesta en inglés, salvo que te escriba en otro idioma.',
    );
  });

  it('recuerda lo ya ejecutado para no repetirlo', () => {
    const ctx = contextoVacio();
    ctx.ultimaEjecutada = {
      ref: 'p4',
      tipo: 'RESERVA',
      turno: 3,
      tarjeta: {
        tipo: 'confirmada',
        citas: [],
        sede: 'Estudio Aura',
        direccion: null,
        fecha: 'viernes 27 de noviembre',
        total: '25 €',
        pago: 'Pagas en el local',
        recordatorio: null,
        prueba: true,
        avisos: [],
      },
    };
    const texto = notaDeContexto(ctx, {
      ahora: new Date(),
      zona: 'Europe/Madrid',
      modoPrueba: true,
      indicaciones: null,
    });
    expect(texto).toContain(
      '- Ya ejecutada en este chat: p4 (reserva hecha, en modo prueba). No se repite.',
    );
  });
});

describe('leerContexto · ultimaEjecutada', () => {
  it('guarda la buena y descarta la rota', () => {
    const tarjeta = {
      tipo: 'cancelada',
      cita: { servicio: 'Corte', sede: 'Paco', fecha: 'jueves', hora: '10:00' },
      prueba: false,
    };
    expect(
      leerContexto({
        ultimaEjecutada: { ref: 'c1', tipo: 'CANCELACION', turno: 2, tarjeta },
      }).ultimaEjecutada,
    ).toEqual({
      ref: 'c1',
      tipo: 'CANCELACION',
      turno: 2,
      tarjeta,
    });
    expect(
      leerContexto({
        ultimaEjecutada: { ref: 'c1', tipo: 'OTRA', turno: 2, tarjeta },
      }).ultimaEjecutada,
    ).toBeNull();
    expect(
      leerContexto({
        ultimaEjecutada: {
          ref: 'c1',
          tipo: 'CANCELACION',
          turno: 2,
          tarjeta: { tipo: 'huecos' },
        },
      }).ultimaEjecutada,
    ).toBeNull();
    expect(leerContexto(null).ultimaEjecutada).toBeNull();
  });
});
