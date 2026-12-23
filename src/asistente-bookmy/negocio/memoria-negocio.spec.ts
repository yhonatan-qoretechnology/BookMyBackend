import { Role } from '@prisma/client';
import { contextoVacio } from '../logica/memoria';
import { SesionNegocio } from './asistente-negocio.tipos';
import {
  apuntarCitaAMover,
  apuntarMoverPorPalabras,
  CitaRecordada,
  citaAMoverVigente,
  citasQuePideMover,
  clienteReciente,
  clientesNombrados,
  HuecoNegocio,
  huecosSinCitaRef,
  leerMemoriaNegocio,
  MemoriaNegocio,
  memoriaNegocioVacia,
  nombraA,
  nombraAOtraPersona,
  nombreEntreComillas,
  notaDeContextoNegocio,
  olvidarCitaAMover,
  pideMoverCita,
  PropuestaNegocio,
  rechazaLaPropuesta,
  recordarCliente,
  recordarProfesional,
  recordarServicio,
  siguienteRefNegocio,
  VERSION_MEMORIA_NEGOCIO,
} from './memoria-negocio';

const SESION: SesionNegocio = {
  usuario: {
    userId: 7,
    email: 'dueno@aura.es',
    role: Role.COMPANY_ADMIN,
    empresaId: 5,
  },
  userId: 7,
  rol: 'COMPANY_ADMIN',
  idioma: 'es',
  nombre: 'Marta',
  alcance: {
    empresaId: 5,
    empresa: 'Estudio Aura',
    countryId: 2,
    sedes: [
      { id: 3, nombre: 'Centro', zona: 'Europe/Madrid' },
      { id: 4, nombre: 'Las Palmas', zona: 'Atlantic/Canary' },
    ],
    sedeFija: null,
  },
};

/** Un hueco del 23/12 a las 10:00 con Lucía (para mover una cita, para un cliente o sin cliente). */
const hueco = (
  ref: string,
  citaId: number | null,
  clienteId: number | null,
): HuecoNegocio => ({
  ref,
  sedeId: 3,
  sede: 'Centro',
  dia: '2026-12-23',
  hora: '10:00',
  profesionalId: 21,
  profesional: 'Lucía',
  tramo: {
    servicioId: 11,
    servicio: 'Corte',
    profesionalId: 21,
    profesional: 'Lucía',
    inicio: '2026-12-23T09:00:00.000Z',
    fin: '2026-12-23T09:45:00.000Z',
    duracion: 45,
    importe: 25,
    moneda: 'EUR',
  },
  citaId,
  clienteId,
});

const AHORA = Date.parse('2026-12-22T09:00:00.000Z');

describe('memoria del chat del negocio · lectura', () => {
  it('la memoria de la app (u otra forma) empieza vacía, pero respeta el cerrojo', () => {
    const app = {
      ...contextoVacio(),
      enCurso: { turno: 3, hasta: '2026-12-22T10:00:00.000Z' },
    };
    const leida = leerMemoriaNegocio(app);
    expect(leida).toEqual({
      ...memoriaNegocioVacia(),
      enCurso: { turno: 3, hasta: '2026-12-22T10:00:00.000Z' },
    });
    expect(leerMemoriaNegocio(null)).toEqual(memoriaNegocioVacia());
    expect(leerMemoriaNegocio('basura')).toEqual(memoriaNegocioVacia());
  });

  it('su propia versión se lee, sin fiarse de lo que no tiene forma', () => {
    const guardada = {
      ...memoriaNegocioVacia(),
      contador: 7,
      clientes: [
        {
          ref: 'k1',
          id: 40,
          nombre: 'Ana',
          contacto: null,
          deFuera: false,
          creadoAqui: false,
        },
        { ref: 'k2' },
      ],
      propuesta: { ref: 'p5', tipo: 'BORRAR_TODO', turno: 2, expiraEn: 'x' },
      clienteFoco: 40,
      idiomaEscrito: 'fr',
    };
    const leida = leerMemoriaNegocio(JSON.parse(JSON.stringify(guardada)));
    expect(leida.version).toBe(VERSION_MEMORIA_NEGOCIO);
    expect(leida.contador).toBe(7);
    expect(leida.clientes.map((c) => c.ref)).toEqual(['k1']);
    expect(leida.propuesta).toBeNull();
    expect(leida.clienteFoco).toBe(40);
    expect(leida.idiomaEscrito).toBeNull();
  });
});

describe('memoria del chat del negocio · referencias y clientes', () => {
  it('un solo contador para todas las referencias, que vuelve a empezar tras 9999', () => {
    const ctx = memoriaNegocioVacia();
    expect(siguienteRefNegocio(ctx, 'k')).toBe('k1');
    expect(siguienteRefNegocio(ctx, 'h')).toBe('h2');
    expect(siguienteRefNegocio(ctx, 'p')).toBe('p3');
    ctx.contador = 9999;
    expect(siguienteRefNegocio(ctx, 'c')).toBe('c1');
  });

  it('un cliente ya enseñado conserva su referencia y sus marcas', () => {
    const ctx = memoriaNegocioVacia();
    const a = recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana',
      contacto: '…678',
      deFuera: true,
      creadoAqui: false,
    });
    recordarCliente(ctx, {
      id: 41,
      nombre: 'Luis',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    const otra = recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: '…678',
      deFuera: false,
      creadoAqui: false,
    });
    expect(otra.ref).toBe(a.ref);
    expect(otra.deFuera).toBe(true);
    expect(otra.nombre).toBe('Ana López');
    expect(ctx.clientes.map((c) => c.id)).toEqual([41, 40]);
  });

  it('recuerda 24 como mucho y nunca olvida al cliente en foco', () => {
    const ctx = memoriaNegocioVacia();
    recordarCliente(ctx, {
      id: 1,
      nombre: 'Foco',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    ctx.clienteFoco = 1;
    for (let id = 2; id <= 30; id++) {
      recordarCliente(ctx, {
        id,
        nombre: `C${id}`,
        contacto: null,
        deFuera: false,
        creadoAqui: false,
      });
    }
    expect(ctx.clientes).toHaveLength(24);
    expect(ctx.clientes.some((c) => c.id === 1)).toBe(true);
    expect(ctx.clientes.some((c) => c.id === 2)).toBe(false);
  });
});

describe('memoria del chat del negocio · la cita que quiere mover', () => {
  it('se apunta con 20 minutos y se renueva al usarla', () => {
    const ctx = memoriaNegocioVacia();
    apuntarCitaAMover(ctx, 'c5', AHORA);
    expect(ctx.citaAMover).toBe('c5');
    expect(ctx.citaAMoverVence).toEqual({
      ref: 'c5',
      hasta: '2026-12-22T09:20:00.000Z',
    });
    expect(citaAMoverVigente(ctx, AHORA + 19 * 60_000)).toBe('c5');
    apuntarCitaAMover(ctx, 'c5', AHORA + 19 * 60_000);
    expect(ctx.citaAMoverVence?.hasta).toBe('2026-12-22T09:39:00.000Z');
  });

  it('pasados sus 20 minutos se olvida, también al leer la memoria guardada', () => {
    const ctx = memoriaNegocioVacia();
    apuntarCitaAMover(ctx, 'c5', AHORA);
    expect(citaAMoverVigente(ctx, AHORA + 20 * 60_000)).toBeNull();
    expect(ctx.citaAMover).toBeNull();
    expect(ctx.citaAMoverVence).toBeNull();

    const guardada = {
      ...memoriaNegocioVacia(),
      citaAMover: 'c7',
      citaAMoverVence: { ref: 'c7', hasta: '2026-12-22T08:59:00.000Z' },
    };
    const leida = leerMemoriaNegocio(
      JSON.parse(JSON.stringify(guardada)),
      AHORA,
    );
    expect(leida.citaAMover).toBeNull();
    expect(leida.citaAMoverVence).toBeNull();
    const viva = leerMemoriaNegocio(
      JSON.parse(
        JSON.stringify({
          ...guardada,
          citaAMoverVence: { ref: 'c7', hasta: '2026-12-22T09:10:00.000Z' },
        }),
      ),
      AHORA,
    );
    expect(viva.citaAMover).toBe('c7');
  });

  it('la que puso el botón Mover (sin hora) empieza a contar cuando se ve', () => {
    const ctx = memoriaNegocioVacia();
    ctx.citaAMover = 'c9';
    expect(citaAMoverVigente(ctx, AHORA)).toBe('c9');
    expect(ctx.citaAMoverVence).toEqual({
      ref: 'c9',
      hasta: '2026-12-22T09:20:00.000Z',
    });
    /* otra cita: su propia cuenta */
    ctx.citaAMover = 'c10';
    expect(citaAMoverVigente(ctx, AHORA + 60_000)).toBe('c10');
    expect(ctx.citaAMoverVence).toEqual({
      ref: 'c10',
      hasta: '2026-12-22T09:21:00.000Z',
    });
    olvidarCitaAMover(ctx);
    expect(ctx.citaAMover).toBeNull();
    expect(ctx.citaAMoverVence).toBeNull();
  });
});

describe('memoria del chat del negocio · servicios y profesionales vistos', () => {
  it('se recuerdan con su id, sin repetir y solo los últimos (12 y 20)', () => {
    const ctx = memoriaNegocioVacia();
    recordarServicio(ctx, { id: 11, nombre: 'Corte', sedeId: 4 });
    recordarServicio(ctx, { id: 11, nombre: 'Corte', sedeId: 3 });
    expect(ctx.servicios).toEqual([{ id: 11, nombre: 'Corte', sedes: [3, 4] }]);
    for (let id = 100; id < 115; id++) {
      recordarServicio(ctx, { id, nombre: `S${id}`, sedeId: 3 });
    }
    expect(ctx.servicios).toHaveLength(12);
    expect(ctx.servicios.some((s) => s.id === 11)).toBe(false);

    for (let id = 1; id <= 25; id++) {
      recordarProfesional(ctx, { id, nombre: `P${id}`, sedeId: 3 });
    }
    expect(ctx.profesionales).toHaveLength(20);
    expect(ctx.profesionales[0].id).toBe(6);
    /* visto sin sede: conserva la que ya tenía */
    recordarProfesional(ctx, { id: 25, nombre: 'P25', sedeId: null });
    expect(ctx.profesionales[ctx.profesionales.length - 1]).toEqual({
      id: 25,
      nombre: 'P25',
      sedeId: 3,
    });
  });

  it('se leen sin fiarse de su forma', () => {
    const guardada = {
      ...memoriaNegocioVacia(),
      servicios: [{ id: 11, nombre: 'Corte', sedes: [3, 'x'] }, { id: 'x' }],
      profesionales: [{ id: 21, nombre: 'Lucía', sedeId: 3 }, { nombre: 'P' }],
      citaAMoverVence: { ref: 'c1', hasta: 'nunca' },
    };
    const leida = leerMemoriaNegocio(JSON.parse(JSON.stringify(guardada)));
    expect(leida.servicios).toEqual([{ id: 11, nombre: 'Corte', sedes: [3] }]);
    expect(leida.profesionales).toEqual([
      { id: 21, nombre: 'Lucía', sedeId: 3 },
    ]);
    expect(leida.citaAMoverVence).toBeNull();
  });
});

describe('memoria del chat del negocio · nota de contexto', () => {
  it('lleva el negocio, sus sedes, quién escribe y la hora en la sede', () => {
    const nota = notaDeContextoNegocio(memoriaNegocioVacia(), {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
    });
    expect(nota).toContain('Estudio Aura');
    expect(nota).toContain('Centro (sede_id 3, huso Europe/Madrid)');
    expect(nota).toContain('Las Palmas (sede_id 4, huso Atlantic/Canary)');
    expect(nota).toContain('Marta, dueño del negocio');
    expect(nota).toContain('Hoy es 2026-12-22');
    expect(nota).toContain('Atlantic/Canary son las');
    expect(nota).not.toContain('MEMORIA DEL CHAT');
  });

  it('el admin de sede: solo su sede', () => {
    const nota = notaDeContextoNegocio(memoriaNegocioVacia(), {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: {
        ...SESION,
        rol: 'BRANCH_ADMIN',
        alcance: {
          ...SESION.alcance,
          sedes: [SESION.alcance.sedes[0]],
          sedeFija: 3,
        },
      },
    });
    expect(nota).toContain('administra solo esta sede');
    expect(nota).toContain('administrador de la sede');
    expect(nota).not.toContain('Las Palmas');
  });

  it('el cliente en foco y la propuesta pendiente, con el contacto enmascarado', () => {
    const ctx = memoriaNegocioVacia();
    const ana = recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: '…678 · a***@gmail.com',
      deFuera: false,
      creadoAqui: false,
    });
    ctx.clienteFoco = 40;
    const propuesta: PropuestaNegocio = {
      ref: 'p9',
      tipo: 'ALTA_CLIENTE',
      turno: 2,
      expiraEn: '2026-12-22T10:00:00.000Z',
      clienteId: null,
      clienteNombre: 'Luis Gil',
      cliente: null,
      alta: {
        nombre: 'Luis Gil',
        telefono: '+34600999111',
        email: 'luis.gil@correo.es',
      },
    };
    ctx.propuesta = propuesta;
    const nota = notaDeContextoNegocio(ctx, {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
    });
    expect(nota).toContain(
      `- Cliente de esta conversación: Ana López (${ana.ref}, …678 · a***@gmail.com).`,
    );
    /* Sin jerga interna que el modelo copie («en foco»). */
    expect(nota).not.toContain('en foco');
    expect(nota).toContain('Propuesta pendiente p9: dar de alta a Luis Gil');
    /* Nunca el contacto entero (tampoco el del alta). */
    expect(nota).not.toContain('600999111');
    expect(nota).not.toContain('luis.gil@correo.es');
  });

  it('lleva los ids ya vistos (solo de sus sedes) y pide no inventarlos', () => {
    const ctx = memoriaNegocioVacia();
    recordarServicio(ctx, { id: 11, nombre: 'Corte', sedeId: 3 });
    recordarServicio(ctx, { id: 1, nombre: 'Manicura ajena', sedeId: 99 });
    recordarProfesional(ctx, {
      id: 26,
      nombre: 'Marco\nRuiz «jefe»',
      sedeId: 3,
    });
    const nota = notaDeContextoNegocio(ctx, {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
    });
    expect(nota).toContain(
      '- Servicios ya vistos (usa estos servicio_id tal cual): «Corte» = servicio_id 11 (sede_id 3).',
    );
    expect(nota).not.toContain('Manicura ajena');
    expect(nota).toContain(
      '- Profesionales ya vistos (usa estos profesional_id tal cual): «Marco Ruiz "jefe"» = profesional_id 26 (sede_id 3).',
    );
    expect(nota).toContain(
      'no lo inventes: sácalo con buscar_servicio o ver_negocio.',
    );
  });

  it('cada hueco dice para qué es: mover una cita, una reserva para un cliente o sin cliente', () => {
    const ctx = memoriaNegocioVacia();
    recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen: 'Corte de Ana López',
      },
    ];
    ctx.huecos = [
      hueco('h2', 77, null),
      hueco('h3', null, 40),
      hueco('h4', null, null),
    ];
    const nota = notaDeContextoNegocio(ctx, {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
    });
    expect(nota).toContain(
      'h2 = mañana a las 10:00 con Lucía (2026-12-23; Corte en Centro; para mover la cita c5)',
    );
    expect(nota).toContain(
      'h3 = mañana a las 10:00 con Lucía (2026-12-23; Corte en Centro; reserva nueva para «Ana López» (k1))',
    );
    expect(nota).toContain(
      'h4 = mañana a las 10:00 con Lucía (2026-12-23; Corte en Centro; reserva nueva, sin cliente elegido)',
    );
  });

  it('la cita que quiere mover: pide el día y la hora, y cómo buscar', () => {
    const ctx = memoriaNegocioVacia();
    ctx.citas = [
      {
        ref: 'c5',
        id: 77,
        sedeId: 3,
        clienteId: 40,
        clienteNombre: 'Ana López',
        resumen: 'Corte de Ana López',
      },
    ];
    ctx.citaAMover = 'c5';
    const nota = notaDeContextoNegocio(ctx, {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
    });
    expect(nota).toContain(
      '- Quiere mover la cita c5 (de «Ana López»): si no te ha dicho el nuevo día y la hora, pregúntaselos; luego busca con buscar_huecos y cita_ref c5, con la fecha, la hora_preferida y el profesional_id que pida. Mientras siga pendiente, buscar_huecos sin cita_ref la usa sola. Si ahora pide otra cosa (una reserva nueva), busca con reserva_nueva: true.',
    );
  });

  it('un nombre en la nota: en una línea, corto y entre comillas (sin repetirlas)', () => {
    expect(nombreEntreComillas('Ana\nLópez')).toBe('«Ana López»');
    expect(nombreEntreComillas('«Ana López»')).toBe('«Ana López»');
    expect(nombreEntreComillas('a«b»c')).toBe('«a"b"c»');
    expect(nombreEntreComillas('a\u202eb')).toBe('«a b»');
    expect(nombreEntreComillas('x'.repeat(80))).toBe(`«${'x'.repeat(59)}…»`);
    /* por letras: un emoji no se parte */
    expect(nombreEntreComillas('😀'.repeat(70))).toBe(`«${'😀'.repeat(59)}…»`);
  });

  it('una propuesta caducada ya no sale', () => {
    const ctx = memoriaNegocioVacia();
    ctx.propuesta = {
      ref: 'p2',
      tipo: 'CANCELACION',
      turno: 1,
      expiraEn: '2026-12-22T09:00:00.000Z',
      clienteId: 40,
      clienteNombre: 'Ana',
      cliente: null,
      citaId: 77,
      cita: {
        servicio: 'Corte',
        sede: 'Centro',
        fecha: 'hoy',
        hora: '12:00',
        profesional: 'Lucía',
      },
    };
    const nota = notaDeContextoNegocio(ctx, {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
    });
    expect(nota).not.toContain('p2');
  });
});

describe('memoria del chat del negocio · el cliente de ahora y el de hace rato', () => {
  const conAna = (turno?: number) => {
    const ctx = memoriaNegocioVacia();
    recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: '…678',
      deFuera: false,
      creadoAqui: false,
      ...(turno != null ? { turno } : {}),
    });
    ctx.clienteFoco = 40;
    return ctx;
  };
  const nota = (ctx: MemoriaNegocio, turno?: number) =>
    notaDeContextoNegocio(ctx, {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
      ...(turno != null ? { turno } : {}),
    });

  it('elegido en este turno o en el anterior: es el cliente de esta conversación', () => {
    expect(nota(conAna(4), 5)).toContain(
      '- Cliente de esta conversación: Ana López (k1, …678).',
    );
    expect(nota(conAna(5), 5)).toContain('- Cliente de esta conversación:');
  });

  it('elegido hace varios mensajes (o sin turno guardado): el último elegido, no el de ahora', () => {
    for (const ctx of [conAna(2), conAna()]) {
      const texto = nota(ctx, 5);
      expect(texto).toContain(
        '- Último cliente elegido (de hace varios mensajes): Ana López (k1, …678). Si ahora te habla de otro cliente, no es este: búscalo.',
      );
      expect(texto).not.toContain('Cliente de esta conversación');
    }
  });

  it('volver a buscarlo le pone el turno; clienteReciente mira este turno y el anterior', () => {
    const ctx = conAna(2);
    recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: '…678',
      deFuera: false,
      creadoAqui: false,
      turno: 6,
    });
    expect(ctx.clientes[0].turno).toBe(6);
    expect(clienteReciente({ turno: 6 }, 7)).toBe(true);
    expect(clienteReciente({ turno: 5 }, 7)).toBe(false);
    expect(clienteReciente({}, 7)).toBe(false);
  });

  it('agendaDeCliente se lee sin fiarse de su forma', () => {
    const guardada = {
      ...memoriaNegocioVacia(),
      agendaDeCliente: { turno: 3, clienteId: 40 },
    };
    expect(leerMemoriaNegocio(guardada).agendaDeCliente).toEqual({
      turno: 3,
      clienteId: 40,
    });
    expect(
      leerMemoriaNegocio({ ...guardada, agendaDeCliente: { turno: '3' } })
        .agendaDeCliente,
    ).toBeNull();
  });

  it('un hueco de una búsqueda que pedía mover una cita lo dice en la nota', () => {
    const ctx = memoriaNegocioVacia();
    ctx.huecos = [
      { ...hueco('h2', null, null), pidioMover: { clienteId: 41 } },
    ];
    expect(nota(ctx)).toContain(
      'h2 = mañana a las 10:00 con Lucía (2026-12-23; Corte en Centro; reserva nueva, sin cliente elegido, de una búsqueda sin cita_ref cuando pedía mover una cita: para moverla, busca con cita_ref).',
    );
  });
});

describe('memoria del chat del negocio · lo que dice el mensaje', () => {
  it('pideMoverCita: mover, pasar, cambiar de hora, adelantar, retrasar, reprogramar (y en inglés)', () => {
    for (const si of [
      'Mueve la cita de Elena al martes a las 12',
      'muevela al jueves',
      'Busca huecos para mover la cita de Elena al jueves 31 a las 10:00',
      'Ahora mueve la cita de Nuria Lopez del martes 29 a las 12:00 a ese mismo día a las 9:00',
      'Pásala al viernes',
      'pasa su cita al lunes',
      'Cambia la cita de Ana a las 17:00',
      'cámbiale la hora a Luis',
      'Adelántala media hora',
      'atrasa la de las 10',
      'retrásala a las 12',
      'Reprograma la cita de Bea',
      'aplázala una semana',
      'No, no quiero una reserva nueva. Quiero MOVER su cita',
      'Move her appointment to Friday',
      'Can you reschedule Ana?',
      'push it back an hour',
      'change the time of the appointment',
    ]) {
      expect([si, pideMoverCita(si)]).toEqual([si, true]);
    }
    for (const no of [
      'Reserva un corte para Ana mañana a las 10',
      'adelante, confírmalo',
      'Ha llegado con retraso',
      'no la muevas',
      'Pasa por la sede mañana',
      '¿Qué citas hay mañana?',
      'Book a haircut for Ana',
      '',
    ]) {
      expect([no, pideMoverCita(no)]).toEqual([no, false]);
    }
  });

  it('rechazaLaPropuesta: un rechazo claro de esa propuesta, nunca un «no» suelto', () => {
    expect(
      rechazaLaPropuesta(
        'No, no quiero una reserva nueva. Quiero MOVER su cita',
        'RESERVA',
      ),
    ).toBe(true);
    expect(rechazaLaPropuesta('no la reserves', 'RESERVA')).toBe(true);
    expect(rechazaLaPropuesta('olvida la reserva', 'RESERVA')).toBe(true);
    expect(rechazaLaPropuesta("I don't want a new booking", 'RESERVA')).toBe(
      true,
    );
    expect(rechazaLaPropuesta('no la muevas', 'CAMBIO')).toBe(true);
    expect(rechazaLaPropuesta('no la canceles', 'CANCELACION')).toBe(true);
    expect(rechazaLaPropuesta('no lo des de alta', 'ALTA_CLIENTE')).toBe(true);
    for (const no of [
      'no',
      'No.',
      'espera',
      'ok, gracias',
      'sí',
      'no hace falta nota',
    ]) {
      expect([no, rechazaLaPropuesta(no, 'RESERVA')]).toEqual([no, false]);
    }
    /* El de otro tipo no cuenta. */
    expect(rechazaLaPropuesta('no la muevas', 'RESERVA')).toBe(false);
  });

  it('a quién nombra: nombre o apellido sin tildes; no lo que va tras «con» ni un profesional visto', () => {
    const ctx = memoriaNegocioVacia();
    recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    recordarCliente(ctx, {
      id: 41,
      nombre: 'Ana Martín',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    recordarCliente(ctx, {
      id: 42,
      nombre: 'Lucía Gómez',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    recordarCliente(ctx, {
      id: 43,
      nombre: 'Sin nombre',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    recordarProfesional(ctx, { id: 21, nombre: 'Lucía Fernández', sedeId: 3 });
    expect(clientesNombrados(ctx, 'la cita de ana lopez')).toEqual([40]);
    expect(clientesNombrados(ctx, 'la cita de Ana').sort()).toEqual([40, 41]);
    expect(clientesNombrados(ctx, 'mueve la de MARTIN')).toEqual([41]);
    expect(clientesNombrados(ctx, 'con Lucía a las 12')).toEqual([]);
    expect(clientesNombrados(ctx, 'la cita de Lucía Gómez')).toEqual([42]);
    expect(
      clientesNombrados(ctx, 'mueve a la de Ana López con Ivan Torres'),
    ).toEqual([40]);
    expect(clientesNombrados(ctx, 'sin nombre')).toEqual([]);
    expect(nombraA('¿Qué citas tiene Lopez?', 'Ana López')).toBe(true);
    expect(nombraA('¿Qué citas hay mañana?', 'Ana López')).toBe(false);
  });

  it('nombraAOtraPersona: la cita de alguien que el chat no conoce', () => {
    const ctx = memoriaNegocioVacia();
    recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    recordarServicio(ctx, { id: 11, nombre: 'Corte de pelo', sedeId: 3 });
    expect(nombraAOtraPersona(ctx, 'Mueve la cita de Bea al martes')).toBe(
      true,
    );
    expect(nombraAOtraPersona(ctx, 'huecos para Bea mañana')).toBe(true);
    expect(nombraAOtraPersona(ctx, "move Bea's appointment")).toBe(true);
    expect(nombraAOtraPersona(ctx, 'Mueve la cita de Ana al martes')).toBe(
      false,
    );
    expect(nombraAOtraPersona(ctx, 'Mueve la cita de las 10 al martes')).toBe(
      false,
    );
    expect(nombraAOtraPersona(ctx, 'la cita de mañana, para el lunes')).toBe(
      false,
    );
    expect(nombraAOtraPersona(ctx, 'huecos para un corte de pelo')).toBe(false);
    expect(nombraAOtraPersona(ctx, 'mueve su cita a las 12')).toBe(false);
  });
});

describe('memoria del chat del negocio · mover una cita pedida con palabras', () => {
  const cita = (
    ref: string,
    id: number,
    clienteId: number,
    clienteNombre: string,
    extra: Partial<CitaRecordada> = {},
  ): CitaRecordada => ({
    ref,
    id,
    sedeId: 3,
    clienteId,
    clienteNombre,
    resumen: `Corte de ${clienteNombre}`,
    turno: 5,
    modificable: true,
    servicioId: 11,
    ...extra,
  });
  /** Luis (A, el de hace rato) y Bea (B) conocidos; la agenda de Bea de este turno. */
  const memoria = (citasDeBea: CitaRecordada[]) => {
    const ctx = memoriaNegocioVacia();
    recordarCliente(ctx, {
      id: 30,
      nombre: 'Luis Gil',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
      turno: 1,
    });
    recordarCliente(ctx, {
      id: 41,
      nombre: 'Bea Ruiz',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
      turno: 2,
    });
    ctx.clienteFoco = 30;
    ctx.citas = [cita('c3', 90, 30, 'Luis Gil'), ...citasDeBea];
    ctx.agendaDeCliente = { turno: 5, clienteId: 41 };
    return ctx;
  };

  it('nombra a Bea y la agenda dejó una sola suya que se puede mover: queda apuntada', () => {
    const ctx = memoria([cita('c7', 77, 41, 'Bea Ruiz')]);
    expect(
      apuntarMoverPorPalabras(
        ctx,
        'mueve la cita de Bea al martes a las 12',
        5,
        AHORA,
      ),
    ).toBe('c7');
    expect(citaAMoverVigente(ctx, AHORA)).toBe('c7');
    expect(ctx.citaAMoverVence?.hasta).toBe('2026-12-22T09:20:00.000Z');
  });

  it('sin pedir mover, con dos suyas, con una ya pasada o vista hace varios turnos: nada', () => {
    const dos = memoria([
      cita('c7', 77, 41, 'Bea Ruiz'),
      cita('c8', 78, 41, 'Bea Ruiz'),
    ]);
    expect(
      apuntarMoverPorPalabras(dos, 'mueve la cita de Bea al martes', 5, AHORA),
    ).toBeNull();
    expect(
      citasQuePideMover(dos, 'mueve la cita de Bea al martes', 5).citas.map(
        (c) => c.ref,
      ),
    ).toEqual(['c7', 'c8']);
    const una = memoria([cita('c7', 77, 41, 'Bea Ruiz')]);
    expect(
      apuntarMoverPorPalabras(una, '¿qué citas tiene Bea?', 5, AHORA),
    ).toBeNull();
    const pasada = memoria([
      cita('c7', 77, 41, 'Bea Ruiz', { modificable: false }),
    ]);
    expect(
      apuntarMoverPorPalabras(pasada, 'mueve la cita de Bea', 5, AHORA),
    ).toBeNull();
    const vieja = memoria([cita('c7', 77, 41, 'Bea Ruiz', { turno: 2 })]);
    expect(
      apuntarMoverPorPalabras(vieja, 'mueve la cita de Bea', 5, AHORA),
    ).toBeNull();
    for (const ctx of [dos, una, pasada, vieja])
      expect(ctx.citaAMover).toBeNull();
  });

  it('nombra a alguien que el chat no conoce: no se elige ninguna (ni la de la última agenda)', () => {
    const ctx = memoria([cita('c7', 77, 41, 'Bea Ruiz')]);
    expect(
      apuntarMoverPorPalabras(
        ctx,
        'mueve la cita de Nuria al martes',
        5,
        AHORA,
      ),
    ).toBeNull();
    expect(
      citasQuePideMover(ctx, 'mueve la cita de Nuria al martes', 5),
    ).toEqual(expect.objectContaining({ citas: [], otraPersona: true }));
    /* Sin nombrar a nadie: la de la última agenda de un cliente (Bea). */
    expect(
      apuntarMoverPorPalabras(ctx, 'muévela al martes a las 12', 5, AHORA),
    ).toBe('c7');
  });

  it('la que quería mover (botón) es de otro cliente que el que nombra: se olvida', () => {
    const ctx = memoria([cita('c7', 77, 41, 'Bea Ruiz')]);
    apuntarCitaAMover(ctx, 'c3', AHORA);
    expect(
      apuntarMoverPorPalabras(ctx, 'mueve la cita de Bea al martes', 5, AHORA),
    ).toBe('c7');
    /* Sin nombrar a nadie, la del botón sigue. */
    const otra = memoria([cita('c7', 77, 41, 'Bea Ruiz')]);
    apuntarCitaAMover(otra, 'c3', AHORA);
    expect(
      apuntarMoverPorPalabras(otra, 'muévela al martes', 5, AHORA),
    ).toBeNull();
    expect(otra.citaAMover).toBe('c3');
  });

  it('huecosSinCitaRef: una → moverla; dos → cuál; ninguna → reserva nueva marcada', () => {
    const una = memoria([cita('c7', 77, 41, 'Bea Ruiz')]);
    expect(
      huecosSinCitaRef(una, {
        mensaje: 'mueve la cita de Bea al martes',
        turno: 5,
        ahora: AHORA,
      }),
    ).toEqual({ mover: 'c7', porElMensaje: true });
    expect(una.citaAMover).toBe('c7');

    const dos = memoria([
      cita('c7', 77, 41, 'Bea Ruiz'),
      cita('c8', 78, 41, 'Bea Ruiz'),
    ]);
    const cual = huecosSinCitaRef(dos, {
      mensaje: 'mueve la cita de Bea al martes',
      turno: 5,
      ahora: AHORA,
    });
    expect('cual' in cual && cual.cual.map((c) => c.ref)).toEqual(['c7', 'c8']);

    const ninguna = memoria([]);
    expect(
      huecosSinCitaRef(ninguna, {
        mensaje: 'mueve la cita de Bea al martes',
        turno: 5,
        ahora: AHORA,
      }),
    ).toEqual({ pidioMover: { clienteId: 41 } });

    /* Sin pedir mover y sin nada apuntado: una reserva nueva sin más. */
    expect(
      huecosSinCitaRef(memoria([]), {
        mensaje: 'huecos para mañana',
        turno: 5,
        ahora: AHORA,
      }),
    ).toEqual({ pidioMover: null });
  });

  it('huecosSinCitaRef: la apuntada por el mismo mensaje se decide otra vez con la agenda de después', () => {
    const ctx = memoria([
      cita('c7', 77, 41, 'Bea Ruiz'),
      cita('c8', 78, 41, 'Bea Ruiz'),
    ]);
    apuntarCitaAMover(ctx, 'c7', AHORA);
    /* La puso el botón Mover: sigue siendo esa. */
    expect(
      huecosSinCitaRef(ctx, {
        mensaje: 'mueve la cita de Bea al martes',
        turno: 5,
        ahora: AHORA,
      }),
    ).toEqual({ mover: 'c7', porElMensaje: false });
    /* La puso este mensaje con lo de antes y ahora hay dos: cuál. */
    const cual = huecosSinCitaRef(ctx, {
      mensaje: 'mueve la cita de Bea al martes',
      turno: 5,
      provisional: 'c7',
      ahora: AHORA,
    });
    expect('cual' in cual && cual.cual.map((c) => c.ref)).toEqual(['c7', 'c8']);
  });

  it('huecosSinCitaRef: sin pedir mover, la apuntada sigue salvo que nombre a otro cliente', () => {
    const ctx = memoria([cita('c7', 77, 41, 'Bea Ruiz')]);
    apuntarCitaAMover(ctx, 'c7', AHORA);
    expect(
      huecosSinCitaRef(ctx, {
        mensaje: 'al martes a las 12',
        turno: 5,
        ahora: AHORA,
      }),
    ).toEqual({ mover: 'c7', porElMensaje: false });
    expect(
      huecosSinCitaRef(ctx, {
        mensaje: '¿y huecos para Luis mañana?',
        turno: 5,
        ahora: AHORA,
      }),
    ).toEqual({ pidioMover: null });
    expect(ctx.citaAMover).toBeNull();
  });
});
