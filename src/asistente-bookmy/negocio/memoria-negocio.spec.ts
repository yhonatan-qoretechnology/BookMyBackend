import { Role } from '@prisma/client';
import { contextoVacio } from '../logica/memoria';
import { SesionNegocio } from './asistente-negocio.tipos';
import {
  apuntarCitaAMover,
  apuntarDescartada,
  apuntarLoDemasDelAlta,
  apuntarMoverPedido,
  candidatasAMover,
  CitaRecordada,
  citaAMoverDelTurno,
  citaAMoverVigente,
  citaQueDice,
  clienteQueNoCuadra,
  ClienteRecordado,
  clienteReciente,
  clientesMencionados,
  clientesNombrados,
  cuadraConElDia,
  diaNuevoQueDice,
  diasQuePuedeSer,
  fuerzaDeMover,
  guardarHuecosDeLaBusqueda,
  hablaDeAlguienSinNombre,
  MAX_HUECOS_GUARDADOS,
  hablaDeUnTercero,
  HuecoNegocio,
  leerMemoriaNegocio,
  llamaPorOtro,
  loQuePideParaElCliente,
  MemoriaNegocio,
  memoriaNegocioVacia,
  moverPedidoVigente,
  nombraA,
  nombraAOtraPersona,
  nombreEntreComillas,
  noQuiereMoverla,
  notaDeContextoNegocio,
  olvidarCitaAMover,
  olvidarMoverPedido,
  personasDelMensaje,
  personasNombradas,
  paraNadieEnConcreto,
  pideElMismoProfesional,
  pideLaMismaHora,
  pideLoDeSiempre,
  pideMoverCita,
  pideMoverEnContexto,
  pideReservaNueva,
  pideRetrasar,
  ponerPropuesta,
  preguntaQuienEstaLibre,
  propuestaDescartada,
  PropuestaNegocio,
  rechazaLaPropuesta,
  recordarCitaHecha,
  recordarCliente,
  recordarProfesional,
  recordarServicio,
  seRefiereAUnCliente,
  siguienteRefNegocio,
  soloNombraAlCliente,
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
      '- Quiere mover la cita c5 (de «Ana López»): si no te ha dicho el nuevo día y la hora, pregúntaselos; luego busca con buscar_huecos y cita_ref c5, con la fecha, la hora_preferida y el profesional_id que pida. Si ahora pide otra cosa (una reserva nueva u otro servicio), busca con reserva_nueva: true.',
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

  it('elegido hace varios mensajes sin que saliera otro: sigue siendo el de esta conversación (RM-09)', () => {
    for (const ctx of [conAna(2), conAna()]) {
      expect(nota(ctx, 9)).toContain(
        '- Cliente de esta conversación: Ana López (k1, …678).',
      );
    }
  });

  it('después salió otro cliente: el último elegido, no el de ahora', () => {
    for (const ctx of [conAna(2), conAna()]) {
      recordarCliente(ctx, {
        id: 30,
        nombre: 'Luis Gil',
        contacto: null,
        deFuera: false,
        creadoAqui: false,
        turno: 4,
      });
      const texto = nota(ctx, 5);
      expect(texto).toContain(
        '- Último cliente elegido (después salió otro cliente): Ana López (k1, …678). Si ahora te habla de otro cliente, no es este: búscalo.',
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

  /* Revisión de la octava ronda (R6A-7): retrasarla es llevarla después. */
  it('pideRetrasar: retrasar, atrasar, aplazar, posponer, push back, postpone o put off; no «llega con retraso»', () => {
    for (const si of [
      'Retrásala al lunes',
      'retrasala al lunes',
      'atrásala una semana',
      'Aplázala al lunes',
      'aplaza la de Ana',
      'Posponla al lunes',
      'hay que posponer la cita',
      'Push it back to Monday',
      'push her appointment back',
      'Postpone it to Monday',
      'put it off until Monday',
      'delay it to Monday',
    ]) {
      expect([si, pideRetrasar(si)]).toEqual([si, true]);
    }
    for (const no of [
      'Ha llegado con retraso',
      'Muévela al lunes',
      'Adelántala al lunes',
      'Pásala al lunes, la de atrás no',
      'There is a delay at the front desk',
      'push the button',
      '',
    ]) {
      expect([no, pideRetrasar(no)]).toEqual([no, false]);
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

describe('memoria del chat del negocio · mover una cita: nunca se elige por las palabras', () => {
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
    inicio: '2026-12-29T10:00:00.000Z',
    ...extra,
  });
  /** Luis (el de hace rato) y Bea conocidos; la agenda de Bea de este turno. */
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

  it('la del botón Mover vale en su turno y en el siguiente; un turno sin usarla y se olvida (VD-01)', () => {
    const ctx = memoriaNegocioVacia();
    apuntarCitaAMover(ctx, 'c5', AHORA, 4);
    expect(ctx.citaAMoverVence).toEqual({
      ref: 'c5',
      hasta: '2026-12-22T09:20:00.000Z',
      turno: 4,
    });
    expect(citaAMoverDelTurno(ctx, 4, AHORA)).toBe('c5');
    expect(citaAMoverDelTurno(ctx, 5, AHORA)).toBe('c5');
    expect(citaAMoverDelTurno(ctx, 6, AHORA)).toBeNull();
    expect(ctx.citaAMover).toBeNull();
    /* sin turno guardado (de antes) no vale; sin turno del que llama, solo la hora */
    const vieja = memoriaNegocioVacia();
    apuntarCitaAMover(vieja, 'c7', AHORA);
    expect(citaAMoverDelTurno(vieja, undefined, AHORA)).toBe('c7');
    expect(citaAMoverDelTurno(vieja, 4, AHORA)).toBeNull();
    /* y sigue caducando a los 20 minutos */
    apuntarCitaAMover(ctx, 'c5', AHORA, 4);
    expect(citaAMoverDelTurno(ctx, 4, AHORA + 20 * 60_000)).toBeNull();
  });

  it('el «muévela» sin cita se guarda unos pocos turnos y se lee sin fiarse de su forma (VD-03, VS-02)', () => {
    const ctx = memoriaNegocioVacia();
    apuntarMoverPedido(ctx, 5, [41, 41], ['c4', 'c6']);
    expect(ctx.moverPedido).toEqual({
      turno: 5,
      clientes: [41],
      citas: ['c4', 'c6'],
    });
    expect(moverPedidoVigente(ctx, 5)).not.toBeNull();
    expect(moverPedidoVigente(ctx, 7)).not.toBeNull();
    const leida = leerMemoriaNegocio(JSON.parse(JSON.stringify(ctx)));
    expect(leida.moverPedido).toEqual({
      turno: 5,
      clientes: [41],
      citas: ['c4', 'c6'],
    });
    expect(
      leerMemoriaNegocio({ ...ctx, moverPedido: { turno: '5', citas: 3 } })
        .moverPedido,
    ).toBeNull();
    expect(moverPedidoVigente(ctx, 8)).toBeNull();
    expect(ctx.moverPedido).toBeNull();
    apuntarMoverPedido(ctx, 5, [], []);
    olvidarMoverPedido(ctx);
    expect(ctx.moverPedido).toBeNull();
  });

  it('candidatasAMover: las del cliente que nombra, la más cercana primero, solo las que se pueden mover', () => {
    const ctx = memoria([
      cita('c4', 91, 41, 'Bea Ruiz', { inicio: '2026-12-30T10:00:00.000Z' }),
      cita('c6', 92, 41, 'Bea Ruiz', { inicio: '2026-12-24T10:00:00.000Z' }),
      cita('c7', 93, 41, 'Bea Ruiz', { modificable: false }),
      cita('c8', 94, 41, 'Bea Ruiz', { inicio: '2026-12-21T10:00:00.000Z' }),
    ]);
    const c = candidatasAMover(ctx, {
      mensaje: 'Mueve la cita de Bea al jueves',
      turno: 5,
      ahora: AHORA,
    });
    expect(c.citas.map((x) => x.ref)).toEqual(['c6', 'c4']);
    expect(c.clientes).toEqual([41]);
    expect(c.otraPersona).toBe(false);
  });

  it('candidatasAMover: alguien que el chat no conoce, ninguna (ni la de la última agenda)', () => {
    const ctx = memoria([cita('c4', 91, 41, 'Bea Ruiz')]);
    for (const mensaje of [
      'Mueve la cita de Marta al jueves',
      'Mueve la cita de Bea Torres al jueves',
    ]) {
      const c = candidatasAMover(ctx, { mensaje, turno: 5, ahora: AHORA });
      expect([mensaje, c]).toEqual([
        mensaje,
        { citas: [], clientes: [], otraPersona: true },
      ]);
    }
  });

  it('candidatasAMover sin nombre: el «muévela» guardado, la agenda de un cliente, las recientes o las del foco', () => {
    const ctx = memoria([
      cita('c4', 91, 41, 'Bea Ruiz'),
      cita('c6', 92, 41, 'Bea Ruiz'),
    ]);
    /* la agenda de Bea de este turno */
    expect(
      candidatasAMover(ctx, {
        mensaje: 'muévela al jueves',
        turno: 5,
        ahora: AHORA,
      }).citas.map((x) => x.ref),
    ).toEqual(['c4', 'c6']);
    /* el «muévela» guardado manda */
    apuntarMoverPedido(ctx, 5, [41], ['c6']);
    expect(
      candidatasAMover(ctx, {
        mensaje: 'la del jueves',
        turno: 6,
        ahora: AHORA,
      })
        .citas.map((x) => x.ref)
        .sort(),
    ).toEqual(['c4', 'c6']);
    /* sin nada reciente, las del cliente en foco */
    olvidarMoverPedido(ctx);
    ctx.agendaDeCliente = null;
    for (const c of ctx.citas) c.turno = 1;
    const delFoco = candidatasAMover(ctx, {
      mensaje: 'muévela al jueves',
      turno: 9,
      ahora: AHORA,
    });
    expect(delFoco.citas.map((x) => x.ref)).toEqual(['c3']);
    expect(delFoco.clientes).toEqual([30]);
  });

  it('a quién nombra: todos los clientes que salen, no solo el de nombre más largo (RM-08)', () => {
    const ctx = memoria([]);
    recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    expect(
      clientesMencionados(ctx, '¿Qué citas tienen Ana López y Bea?').sort(),
    ).toEqual([40, 41]);
    expect(
      clientesMencionados(
        ctx,
        '¿Qué citas tiene Bea, la hija de Ana López?',
      ).sort(),
    ).toEqual([40, 41]);
    expect(
      clientesNombrados(ctx, '¿Qué citas tienen Ana López y Bea?'),
    ).toEqual([40]);
    /* «Bea Torres» no es Bea Ruiz: otra persona */
    expect(personasDelMensaje(ctx, 'Mueve la cita de Bea Torres')).toEqual({
      clientes: [],
      otraPersona: true,
    });
    expect(clientesMencionados(ctx, '¿Qué citas hay mañana?')).toEqual([]);
  });

  it('fuerzaDeMover: cuenta las formas indirectas y las preguntas con un «no» de cortesía (RM-03)', () => {
    for (const si of [
      '¿La puedes pasar al jueves a las 11?',
      'Ponla el jueves a las 11',
      'Que venga el jueves a las 11 en vez de mañana',
      '¿No la puedes mover al jueves?',
      '¿Por qué no la mueves al jueves?',
      "Why don't you move Ana to Thursday?",
      'No te olvides de moverla al jueves',
      'Bea quiere cambiar su cita al jueves',
      'A Bea muévela al jueves a las 11',
      'Move Bea to Thursday',
      'Reschedule Bea for Thursday',
      'mueve a Ana al jueves',
    ]) {
      expect([si, fuerzaDeMover(si) !== null]).toEqual([si, true]);
    }
  });

  it('fuerzaDeMover: no cuenta lo que no es mover una cita (RM-02)', () => {
    for (const no of [
      '¿Hay algún cambio para mañana?',
      '¿Ha habido cambios de hora hoy?',
      'Recuerda que mañana cambia el horario de la sede a las 9',
      'Cambia el teléfono de Ana al 612345678',
      "I already moved Ana's appointment from the panel",
      "Let's move on: book a haircut for tomorrow",
      'Ana has moved, her new phone is 600111222',
      'Resérvale otro corte el jueves a las 11',
      'Bea quiere un corte mañana a las 11',
      'Could you not move it to Friday?',
      'pasa a las 5 a recogerla',
      'Pon una cita a Ana a las 10',
      'No la puedes mover, ya empezó',
    ]) {
      expect([no, fuerzaDeMover(no)]).toEqual([no, null]);
    }
  });

  it('pideMoverEnContexto: «pásala al jueves» o «mejor el jueves» solo cuenta si se hablaba de citas que ya existen', () => {
    const ctx = memoria([cita('c4', 91, 41, 'Bea Ruiz')]);
    expect(pideMoverEnContexto(ctx, 'Mejor el jueves a las 11', 5, AHORA)).toBe(
      true,
    );
    expect(
      pideMoverEnContexto(ctx, 'Mueve la cita de Bea al jueves', 9, AHORA),
    ).toBe(true);
    /* preparando una reserva nueva, sin citas recientes: no */
    const nueva = memoria([]);
    nueva.citas = [];
    nueva.agendaDeCliente = null;
    nueva.huecos = [
      {
        ref: 'h2',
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
          fin: '2026-12-23T09:30:00.000Z',
          duracion: 30,
          importe: 20,
          moneda: 'EUR',
        },
        citaId: null,
        clienteId: 30,
      },
    ];
    expect(
      pideMoverEnContexto(nueva, 'Mejor el jueves a las 11', 5, AHORA),
    ).toBe(false);
    expect(pideMoverEnContexto(nueva, 'pásala al jueves', 5, AHORA)).toBe(
      false,
    );
    expect(pideMoverEnContexto(nueva, '¿Qué citas hay mañana?', 5, AHORA)).toBe(
      false,
    );
  });

  it('pideReservaNueva: «una cita nueva», «otra reserva», «new booking» (y no si lo niega)', () => {
    for (const si of [
      'Hazle una reserva nueva el jueves',
      'quiero otra cita para Ana',
      'Book another appointment for Ana',
    ]) {
      expect([si, pideReservaNueva(si)]).toEqual([si, true]);
    }
    for (const no of [
      'No, no quiero una reserva nueva. Quiero MOVER su cita',
      'Mueve la cita de Ana',
      '',
    ]) {
      expect([no, pideReservaNueva(no)]).toEqual([no, false]);
    }
  });

  it('pideReservaNueva: también «resérvale…», «hazle una reserva», «book her» (R4M-01)', () => {
    for (const si of [
      'Resérvale otro corte el jueves',
      'Hazle una reserva de corte el jueves',
      'No, resérvale otro corte el jueves',
      'Reserva un corte para Ana',
      'Quiero reservar otra para el viernes',
      'Dale cita el viernes',
      'Book her for Thursday too',
      'Make her a booking for Friday',
      'Can you make an appointment for Bea?',
    ]) {
      expect([si, pideReservaNueva(si)]).toEqual([si, true]);
    }
    for (const no of [
      'Mueve la reserva una hora más tarde',
      'Cambia su reserva una hora antes',
      'No quiero reservar otra, muévela',
      'Resérvale el viernes en vez del jueves',
      'Book her for Friday instead',
      'Book it',
    ]) {
      expect([no, pideReservaNueva(no)]).toEqual([no, false]);
    }
  });

  it('noQuiereMoverla: «no la muevas», «déjala», «olvida lo de moverla», «don’t move it»; no si pide moverla o solo niega un día (R4M-01)', () => {
    for (const si of [
      'No la muevas',
      'No la muevas, busca huecos el jueves',
      'Déjala',
      'Déjala como está',
      'Olvida lo de moverla',
      'Olvídate de moverla, ¿qué hay el jueves?',
      'No hace falta moverla',
      'Que se quede como está',
      "Don't move it",
      'Don’t move it',
      'Leave it as it is',
      'Never mind',
      'Forget about moving it',
    ]) {
      expect([si, noQuiereMoverla(si)]).toEqual([si, true]);
    }
    for (const no of [
      'No la muevas al jueves, muévela al viernes',
      'No la muevas al jueves',
      'No la muevas todavía',
      'No la muevas, solo cámbiale el profesional',
      'Déjala para el viernes',
      'Muévela al jueves',
      '¿Qué huecos hay el jueves?',
      '',
    ]) {
      expect([no, noQuiereMoverla(no)]).toEqual([no, false]);
    }
  });

  it('hablaDeUnTercero: un pariente o «otra persona» sin nombre; no quien llama o acompaña (R4M-03)', () => {
    for (const si of [
      'Ana López quiere una cita para su hermana',
      'Busca hueco para mi sobrina',
      'Find a slot for her sister',
      'Mueve la cita de su hija al jueves',
      'Mueve la cita de la hija de Ana López',
      "Book Ana's daughter for Friday",
      'Es para otra persona',
      'Es para alguien más',
      'It is for someone else',
    ]) {
      expect([si, hablaDeUnTercero(si)]).toEqual([si, true]);
    }
    for (const no of [
      'Su madre me ha llamado: busca hueco el jueves',
      'Ana viene con su hija',
      'Bea, la hija de Ana López, quiere cita',
      '¿Hay otra persona que pueda hacerlo?',
      'Busca hueco para Ana López',
      '',
    ]) {
      expect([no, hablaDeUnTercero(no)]).toEqual([no, false]);
    }
    /* y cuenta como otra persona */
    const ctx = memoriaNegocioVacia();
    recordarCliente(ctx, {
      id: 40,
      nombre: 'Ana López',
      contacto: null,
      deFuera: false,
      creadoAqui: false,
    });
    expect(
      personasDelMensaje(ctx, 'Ana López quiere una cita para su hermana'),
    ).toEqual({ clientes: [40], otraPersona: true });
  });

  it('llamaPorOtro: quien llama, escribe o pide por otro, o un pariente con su nombre (R4M-04)', () => {
    for (const si of [
      'Ana López ha llamado: mueve la cita',
      'Me lo ha pedido Ana López',
      'De parte de Ana López',
      'Ana called, move it to Friday',
      'Su madre Ana López dice que la pases al jueves',
    ]) {
      expect([si, llamaPorOtro(si)]).toEqual([si, true]);
    }
    for (const no of ['Mueve la cita de Ana López', 'Te llamo luego', '']) {
      expect([no, llamaPorOtro(no)]).toEqual([no, false]);
    }
  });

  it('candidatasAMover: con otra persona al lado de un cliente conocido, ninguna (R4M-05)', () => {
    const ctx = memoria([cita('c4', 91, 41, 'Bea Ruiz')]);
    for (const mensaje of [
      'Mueve la cita de Marta, la hermana de Bea Ruiz, al jueves',
      'Bea Ruiz ha llamado: mueve la cita de su hija al jueves',
    ]) {
      expect([
        mensaje,
        candidatasAMover(ctx, { mensaje, turno: 5, ahora: AHORA }),
      ]).toEqual([mensaje, { citas: [], clientes: [], otraPersona: true }]);
    }
  });

  it('fuerzaDeMover: también «Change it to Friday», «Friday instead», «can’t make it», «¿Se puede cambiar al viernes?» (R4M-12)', () => {
    for (const si of [
      'Change it to Friday',
      'Can we do Friday instead?',
      'Shift her appointment to Friday',
      'Put her on Friday at 11 instead',
      "Ana can't make it tomorrow, can she come Friday?",
      'Ana can’t make it tomorrow',
      'Swap her to Friday',
      'Make it Friday at 11 instead',
      '¿Se puede cambiar al viernes?',
    ]) {
      expect([si, fuerzaDeMover(si) !== null]).toEqual([si, true]);
    }
    /* y sigue sin contar lo que no es mover (las de la revisión) */
    for (const no of [
      '¿Hay algún cambio para mañana?',
      'Cambia el teléfono de Ana al 612345678',
      'Resérvale otro corte el viernes',
      '¿Qué citas hay el viernes?',
      'Recuerda que mañana cambia el horario de la sede a las 9',
      'Pasa por caja el viernes',
      'Ponle una nota: que traiga el pelo limpio',
      'Mejor no la muevas',
      'No la muevas, déjala',
      '¿Cuándo viene Ana?',
      'Resérvale a Bea el viernes a las 11',
      "Let's move on: book a haircut for Bea on Friday",
      'I already moved her appointment from the panel',
      "Don't move it",
      'Don’t move it',
      'Book Ana for Friday at 11 too',
      'Ana has moved, her new phone is 612345678',
      'What changes are there for tomorrow?',
      'Can you cover her shift on Friday?',
      'Put her on the waiting list',
    ]) {
      expect([no, fuerzaDeMover(no)]).toEqual([no, null]);
    }
  });

  it('rechazaLaPropuesta: con un sí al lado o un «no hace falta otra», no se rechaza (RM-05)', () => {
    for (const [tipo, texto] of [
      ['RESERVA', 'No hace falta que reserves nada más, confirma esta'],
      ['RESERVA', 'No es necesaria otra reserva. Sí, confírmala'],
      ['RESERVA', 'Sí, confírmala. No hace falta reservar la manicura'],
      ['RESERVA', "I don't need another booking, confirm this one"],
      ['RESERVA', '¿No es mejor reservar a las 11?'],
      ['CANCELACION', 'No quiero cancelar las dos, solo esta: sí'],
      [
        'CAMBIO',
        'No hace falta cambiar el profesional, solo la hora; sí, confirma',
      ],
      ['CAMBIO', 'No quiero cambiar de profesional. Sí, adelante'],
      ['ALTA_CLIENTE', 'confírmala, no hace falta el email'],
    ] as Array<[PropuestaNegocio['tipo'], string]>) {
      expect([texto, rechazaLaPropuesta(texto, tipo)]).toEqual([texto, false]);
    }
    /* un rechazo de verdad sigue siéndolo */
    for (const [tipo, texto] of [
      ['RESERVA', 'No quiero reservar, no sé si podrá venir'],
      ['RESERVA', 'cancela esa propuesta'],
      ['CAMBIO', 'No quiero moverla al jueves sino al viernes'],
    ] as Array<[PropuestaNegocio['tipo'], string]>) {
      expect([texto, rechazaLaPropuesta(texto, tipo)]).toEqual([texto, true]);
    }
  });

  it('la nota: el «muévela» sin cita dice cuáles pueden ser y que sin cita_ref no se mueve nada', () => {
    const ctx = memoria([
      cita('c4', 91, 41, 'Bea Ruiz'),
      cita('c6', 92, 41, 'Bea Ruiz'),
    ]);
    apuntarMoverPedido(ctx, 5, [41], ['c4', 'c6']);
    const nota = notaDeContextoNegocio(ctx, {
      ahora: new Date('2026-12-22T09:30:00Z'),
      sesion: SESION,
      turno: 6,
    });
    expect(nota).toContain(
      '- Te pidió mover una cita de «Bea Ruiz» sin decir cuál: puede ser c4 o c6. Si no sabes cuál, pregúntaselo; luego busca con buscar_huecos y su cita_ref (sin ella no se mueve nada). Si es una reserva nueva, busca con reserva_nueva: true.',
    );
    apuntarMoverPedido(ctx, 5, [41], []);
    expect(
      notaDeContextoNegocio(ctx, {
        ahora: new Date('2026-12-22T09:30:00Z'),
        sesion: SESION,
        turno: 6,
      }),
    ).toContain(
      '- Te pidió mover una cita de «Bea Ruiz» y aún no sabes cuál: mira su agenda (agenda con su cliente_ref y sin fecha) y luego busca con buscar_huecos y el cita_ref de esa cita.',
    );
    /* pasados sus turnos, ya no sale */
    expect(
      notaDeContextoNegocio(ctx, {
        ahora: new Date('2026-12-22T09:30:00Z'),
        sesion: SESION,
        turno: 9,
      }),
    ).not.toContain('Te pidió mover una cita');
  });
});

/* ── Ronda 5 ─────────────────────────────────────────────── */

describe('clienteQueNoCuadra: la persona del mensaje y el cliente de la herramienta (E1)', () => {
  const k = (
    ref: string,
    id: number,
    nombre: string,
    turno = 1,
  ): ClienteRecordado => ({
    ref,
    id,
    nombre,
    contacto: null,
    deFuera: false,
    creadoAqui: false,
    turno,
  });
  const con = (foco: number | null, ...clientes: ClienteRecordado[]) => ({
    ...memoriaNegocioVacia(),
    clientes,
    clienteFoco: foco,
  });
  const SERGIO = k('k1', 30, 'Sergio Blanco');
  const ANA = k('k2', 40, 'Ana López');
  const LASA = k('k3', 41, 'Begoña Lasa');
  const UGARTE = k('k4', 42, 'Begoña Ugarte');
  const TOMAS = k('k5', 123, 'Tomás Ferreira');

  it('otra persona (que el chat conoce o no) no es el cliente (FD-02, FL-01)', () => {
    const ctx = con(30, SERGIO, LASA);
    expect(
      clienteQueNoCuadra(
        ctx,
        'Mueve la cita de Wenceslao Ibarra al martes 29 a las 12:00',
        SERGIO,
      ),
    ).toEqual(expect.objectContaining({ tipo: 'otra', conocido: null }));
    expect(
      clienteQueNoCuadra(
        ctx,
        'Mueve la cita de Begoña Lasa al martes 29 a las 12:00',
        SERGIO,
      ),
    ).toEqual(
      expect.objectContaining({
        tipo: 'otra',
        conocido: { id: 41, nombre: 'Begoña Lasa' },
      }),
    );
    for (const t of [
      'lo de carlos vidal del lunes cancelalo',
      'la manicura de sofia herrero del lunes… pasala al martes',
      "Move Wenceslao Ibarra's appointment to Tuesday",
    ]) {
      expect([t, clienteQueNoCuadra(ctx, t, SERGIO)?.tipo]).toEqual([
        t,
        'otra',
      ]);
    }
  });

  it('el mismo cliente con su nombre, su apellido, una errata, su profesional o su sede sí cuadra', () => {
    const ctx = con(40, ANA);
    for (const t of [
      'la cita de Ana',
      'la de López',
      'la cita de Ana Lopes',
      'Mueve la cita de Ana con Lucía al jueves',
      'Resérvale a Ana el jueves en Centro',
    ]) {
      expect([
        t,
        clienteQueNoCuadra(ctx, t, ANA, {
          profesionales: ['Lucía Fernández'],
          noSonPersonas: ['Centro'],
        }),
      ]).toEqual([t, null]);
    }
    /* sin mensaje (un botón), nada que comparar */
    expect(clienteQueNoCuadra(ctx, null, ANA)).toBeNull();
  });

  it('dos clientes que se llaman igual: hay que preguntar cuál; la elegida ahora mismo, no (FD-12)', () => {
    expect(
      clienteQueNoCuadra(
        con(41, LASA, UGARTE),
        'Mueve la cita de Begoña al lunes',
        LASA,
      ),
    ).toEqual(
      expect.objectContaining({
        tipo: 'tocayos',
        clientes: [
          { id: 41, nombre: 'Begoña Lasa' },
          { id: 42, nombre: 'Begoña Ugarte' },
        ],
      }),
    );
    const reciente = { ...LASA, turno: 5 };
    expect(
      clienteQueNoCuadra(
        con(41, reciente, UGARTE),
        'Mueve la cita de Begoña al lunes',
        reciente,
      ),
    ).toBeNull();
  });

  it('la cita de un pariente o «es para su hermana»: un tercero (FS-02, FS-08); un pariente que llama, no', () => {
    const ctx = con(123, TOMAS);
    expect(
      clienteQueNoCuadra(
        ctx,
        'Tomás Ferreira ha llamado: mueve la cita de su hija al lunes 28 a las 17:00',
        TOMAS,
      ),
    ).toEqual(expect.objectContaining({ tipo: 'tercero' }));
    expect(
      clienteQueNoCuadra(ctx, 'Sí, pero es para su hermana', TOMAS),
    ).toEqual({ tipo: 'tercero', quien: null });
    expect(
      clienteQueNoCuadra(
        ctx,
        'Su madre me ha llamado: busca hueco el jueves',
        TOMAS,
      ),
    ).toBeNull();
  });

  it('llama otra persona y no nombra al cliente en foco: ¿para quién es?', () => {
    expect(
      clienteQueNoCuadra(
        con(40, ANA),
        'Ha llamado Hugo Serrano, ¿le buscas hueco el jueves?',
        ANA,
      ),
    ).toEqual(expect.objectContaining({ tipo: 'llama' }));
  });
});

describe('rechazaLaPropuesta: más formas de decir que no (FL-11)', () => {
  it.each([
    'olvidalo',
    'Olvídalo',
    'no no, eso no es para carlos… olvidalo',
    'NO, esa es de marta, no la toques!',
    'esa no',
    'eso no',
    'olvida lo de Ana',
    'Forget it',
    'not that one',
  ])('«%s» la descarta', (t) => {
    expect(rechazaLaPropuesta(t, 'RESERVA', 'Ana López')).toBe(true);
  });

  it.each([
    'Sí, olvídalo, hazla',
    'no pasa nada, confírmala',
    'esa no me importa, confirma',
  ])('«%s» no la descarta', (t) => {
    expect(rechazaLaPropuesta(t, 'RESERVA', 'Ana López')).toBe(false);
  });

  /* Con treinta «no» sin comas el servidor se paraba más de diez segundos, y
     cada uno de más lo doblaba. */
  it.each(['no ', 'no, ', 'no  ,  ', 'no'])(
    'mil letras de «%s» no paran el servidor',
    (no) => {
      const muchos = no.repeat(1_000).slice(0, 990);
      const inicio = Date.now();
      expect(rechazaLaPropuesta(muchos, 'RESERVA', 'Ana López')).toBe(false);
      expect(rechazaLaPropuesta(`${muchos}. esa no`, 'RESERVA')).toBe(true);
      expect(Date.now() - inicio).toBeLessThan(2_000);
    },
  );
});

describe('lo que pide el mensaje al buscar huecos (FL-08, FL-09, FL-04)', () => {
  it('«x si llama alguien», «para un cliente nuevo»: huecos para nadie en concreto (FL-08)', () => {
    for (const t of [
      'mañana a las 5... quien esta libre? x si llama alguien',
      'por si me llama alguien',
      'para un cliente nuevo',
      'in case someone calls',
    ]) {
      expect([t, paraNadieEnConcreto(t)]).toEqual([t, true]);
    }
    expect(paraNadieEnConcreto('busca huecos para Ana')).toBe(false);
  });

  it('«¿Quién está libre a las 5?»: todos los libres (FL-09)', () => {
    for (const t of [
      '¿Quién está libre mañana a las 5?',
      'quien esta libre? x si llama alguien',
      "who's free tomorrow at 5?",
    ]) {
      expect([t, preguntaQuienEstaLibre(t)]).toEqual([t, true]);
    }
    expect(preguntaQuienEstaLibre('¿Está libre Lucía a las 5?')).toBe(false);
  });

  it('«a la misma hora», pero no «a la misma hora que…» (FL-04)', () => {
    expect(pideLaMismaHora('Pásaselo al lunes a la misma hora')).toBe(true);
    expect(pideLaMismaHora('same time on monday')).toBe(true);
    expect(pideLaMismaHora('a la misma hora que la de Ana')).toBe(false);
  });
});

describe('la propuesta que se reemplaza, la descartada y la cita recién hecha (FD-10, E2)', () => {
  const AHORA_MS = Date.parse('2026-12-22T09:00:00Z');
  const reserva = (
    ref: string,
    clienteId: number,
    clienteNombre: string,
    turno = 3,
  ): PropuestaNegocio => ({
    ref,
    tipo: 'RESERVA',
    turno,
    expiraEn: '2026-12-22T09:15:00.000Z',
    clienteId,
    clienteNombre,
    cliente: null,
  });

  it('la que reemplaza a otra vigente de otro cliente lo lleva y la vieja queda apuntada', () => {
    const ctx = memoriaNegocioVacia();
    ponerPropuesta(ctx, reserva('p8', 40, 'Ana López'), AHORA_MS);
    const nueva = reserva('p16', 38, 'Marta Reyes', 5);
    ponerPropuesta(ctx, nueva, AHORA_MS);

    expect(ctx.propuesta).toBe(nueva);
    expect(nueva.reemplaza).toEqual({
      ref: 'p8',
      tipo: 'RESERVA',
      clienteNombre: 'Ana López',
    });
    expect(propuestaDescartada(ctx, 'p8')).toEqual({
      ref: 'p8',
      tipo: 'RESERVA',
      clienteNombre: 'Ana López',
      turno: 5,
      por: 'reemplazada',
      clienteId: 40,
      /* la que la sustituyó, para nombrarla si llega su Confirmar (E6) */
      sustituta: {
        tipo: 'RESERVA',
        clienteId: 38,
        clienteNombre: 'Marta Reyes',
        servicio: null,
      },
    });
    /* y vuelve igual al leer la memoria */
    const leida = leerMemoriaNegocio(JSON.parse(JSON.stringify(ctx)));
    expect(propuestaDescartada(leida, 'p8')).toEqual(
      propuestaDescartada(ctx, 'p8'),
    );
  });

  it('la del mismo cliente y tipo o una caducada no avisan', () => {
    const ctx = memoriaNegocioVacia();
    ponerPropuesta(ctx, reserva('p8', 40, 'Ana López'), AHORA_MS);
    const otra = reserva('p9', 40, 'Ana López', 4);
    ponerPropuesta(ctx, otra, AHORA_MS);
    expect(otra.reemplaza).toBeUndefined();

    const tarde = reserva('p10', 38, 'Marta Reyes', 6);
    ponerPropuesta(ctx, tarde, Date.parse('2026-12-22T10:00:00Z'));
    expect(tarde.reemplaza).toBeUndefined();
    expect(propuestaDescartada(ctx, 'p9')).toBeNull();
  });

  it('se recuerdan las 5 últimas y vuelven al leer la memoria', () => {
    const ctx = memoriaNegocioVacia();
    for (let i = 1; i <= 7; i++) {
      apuntarDescartada(ctx, reserva(`p${i}`, 40, 'Ana López'), 'rechazada', i);
    }
    expect(ctx.descartadas?.map((d) => d.ref)).toEqual([
      'p3',
      'p4',
      'p5',
      'p6',
      'p7',
    ]);
    const leida = leerMemoriaNegocio(JSON.parse(JSON.stringify(ctx)));
    expect(propuestaDescartada(leida, 'p7')?.por).toBe('rechazada');
    /* sin ninguna, la memoria no lleva el campo */
    expect(leerMemoriaNegocio(memoriaNegocioVacia())).not.toHaveProperty(
      'descartadas',
    );
  });

  it('la cita recién hecha va la primera, con la ref que se da, la que ya tenía o una nueva', () => {
    const ctx = memoriaNegocioVacia();
    ctx.contador = 4;
    const base = {
      sedeId: 3,
      clienteId: 40,
      clienteNombre: 'Ana López',
      resumen:
        'Corte de Ana López en Centro, 2026-12-23 a las 10:00 con Lucía (Pendiente)',
    };
    ctx.citas = [{ ref: 'c2', id: 77, ...base }];

    expect(recordarCitaHecha(ctx, { id: 900, ...base }).ref).toBe('c5');
    expect(recordarCitaHecha(ctx, { id: 77, ...base }).ref).toBe('c2');
    expect(recordarCitaHecha(ctx, { id: 901, ref: 'c9', ...base }).ref).toBe(
      'c9',
    );
    expect(ctx.citas.map((c) => c.id)).toEqual([901, 77, 900]);
  });
});

/* ── Séptima ronda (23/12) ────────────────────────────────────── */

describe('E1, séptima ronda: quién es la persona del mensaje', () => {
  const k = (
    ref: string,
    id: number,
    nombre: string,
    turno = 1,
  ): ClienteRecordado => ({
    ref,
    id,
    nombre,
    contacto: null,
    deFuera: false,
    creadoAqui: false,
    turno,
  });
  const con = (
    foco: number | null,
    ...clientes: ClienteRecordado[]
  ): MemoriaNegocio => ({
    ...memoriaNegocioVacia(),
    clientes,
    clienteFoco: foco,
    profesionales: [{ id: 21, nombre: 'Lucía Martín', sedeId: 3 }],
    servicios: [
      { id: 11, nombre: 'Corte de pelo', sedes: [3] },
      { id: 12, nombre: 'Keratina', sedes: [3] },
    ],
  });
  const OPCIONES = {
    profesionales: ['Lucía Martín', 'Marco Ruiz'],
    noSonPersonas: ['Centro', 'Demo Playa'],
  };
  const ANA = k('k1', 40, 'Ana López');
  const LUIS = k('k2', 41, 'Luis Gil', 0);
  const BEGO = k('k3', 42, 'Begoña Lasa');
  const tipoDe = (
    ctx: MemoriaNegocio,
    texto: string,
    cliente: ClienteRecordado,
    opciones: Parameters<typeof clienteQueNoCuadra>[3] = OPCIONES,
  ) => [texto, clienteQueNoCuadra(ctx, texto, cliente, opciones)?.tipo ?? null];

  it('R5M-01: alguien que el chat no conoce, en cualquier sitio de la frase, no es el cliente en foco', () => {
    const ctx = con(42, BEGO);
    for (const t of [
      'Wenceslao: muévele la cita al jueves',
      'Wenceslao Ibarra, muévele la cita al jueves',
      'Wenceslao también quiere cambiar su cita al jueves',
      'Wenceslao viene el jueves, cámbiale la cita',
      'Wenceslao no puede el lunes, pásale la cita al jueves',
      'Cancela a Wenceslao la cita de mañana',
      "Wenceslao can't make it Thursday, move him to Friday",
      'Muévele la cita a Wenceslao al jueves',
      '¿Qué citas tiene Wenceslao?',
      '¿Cuándo viene Wenceslao?',
      'Resérvale un corte a Wenceslao mañana',
      'Busca huecos para Wenceslao mañana',
      'Book Wenceslao in for tomorrow',
      'Can you find a slot for Wenceslao tomorrow?',
    ]) {
      expect(tipoDe(ctx, t, BEGO)).toEqual([t, 'otra']);
    }
  });

  it('R5M-01: lo que no es una persona (saludos, profesionales, sedes, servicios) no bloquea', () => {
    const ctx = con(40, ANA);
    for (const t of [
      'Vale, muévela al jueves',
      'Buenos días, cancela la cita de Ana',
      'Urgente: cancela la cita de mañana',
      'Muévele la cita a Lucía',
      'Pásale la cita a Demo Playa',
      'Ana no puede el lunes, pásala al jueves',
      "Ana can't make it Thursday, move her to Friday",
      'When is Ana coming?',
      '¿Cuándo le toca a Ana?',
      'Mañana viene Lucía tarde, mueve la cita de Ana',
      'Nota: Ana prefiere a Lucía',
      'Disculpa, era el jueves',
      'Keratina, resérvasela a Ana mañana',
      'Cancela la cita de la señora López',
      'Asistente, cancela la cita de Ana',
    ]) {
      expect(tipoDe(ctx, t, ANA)).toEqual([t, null]);
    }
  });

  it('R5M-02: el hijo o la hija de quien llama es un tercero; el pariente que llama por el cliente, no', () => {
    const ctx = con(42, BEGO);
    for (const t of [
      'Begoña Lasa ha llamado por su hija: mueve su cita al jueves',
      'Ha llamado Begoña, que su hija no puede venir el jueves, pásala al viernes',
      'Begoña dice que su hija quiere mover la cita al jueves',
      'Begoña called, her daughter needs to move to Friday',
      'Begoña ha llamado: la cita de la niña pásala al jueves',
      'Begoña ha llamado, su hijo quiere cambiar la cita',
      'Mueve la de su hija al jueves',
      'Resérvale un corte a la niña de Begoña',
      'Resérvale a mi madre un corte',
    ]) {
      expect(tipoDe(ctx, t, BEGO)).toEqual([t, 'tercero']);
    }
    const deAna = con(40, ANA, LUIS);
    for (const t of [
      'Ha llamado el marido de Ana: cancela su cita',
      'Su madre me ha llamado: cancela la cita de Ana',
      'Ana viene con su hija, pásale la cita al jueves',
      'Ana ha llamado: pásale la cita al jueves',
      'Ha llamado la madre de Ana: que la pases al jueves',
      'Ha llamado Begoña, que su hija Ana no puede venir el lunes, pásala al jueves',
      'Ana no puede venir el jueves porque su hija tiene médico, pásala',
    ]) {
      expect(tipoDe(deAna, t, ANA)).toEqual([t, null]);
    }
    /* La de quien está en foco y su hija sin nombre: ¿de quién es? */
    expect(
      tipoDe(deAna, 'Ha llamado Ana: que su hija no puede el lunes', ANA),
    ).toEqual(['Ha llamado Ana: que su hija no puede el lunes', 'tercero']);
    expect(
      tipoDe(deAna, 'Wenceslao ha llamado, mueve su cita al jueves', ANA),
    ).toEqual(['Wenceslao ha llamado, mueve su cita al jueves', 'llama']);
  });

  it('R4M-04 sigue igual: con otro cliente en foco, la cita de su hija (otra clienta) sí vale', () => {
    const ctx = con(41, ANA, LUIS);
    for (const t of [
      'Luis Gil ha llamado: mueve la cita de su hija al jueves',
      'Ha llamado Luis Gil, que muevas la cita al jueves',
      'Luis Gil called, move his daughter to Thursday',
    ]) {
      expect(tipoDe(ctx, t, ANA)).toEqual([t, null]);
    }
  });

  it('R5M-07: los apodos corrientes, el principio de un nombre y lo que acaba de encontrar buscar_cliente', () => {
    const casos: Array<[string, string]> = [
      ['Francisco Javier Pérez', 'Mueve la cita de Paco al jueves'],
      ['Francisco Javier Pérez', 'Cancela la cita de Javi'],
      ['Begoña Lasa', 'Mueve la cita de Bego al jueves'],
      ['María José Ruiz', 'Cancela la cita de Majo'],
      ['María del Carmen Gómez', 'Cancela la cita de Mari Carmen'],
      ['María del Carmen Gómez', 'Cancela la cita de Maricarmen'],
      ['José García', 'Cancela la cita de Pepe García'],
      ['Ignacio Ruiz', 'Mueve la cita de Nacho al jueves'],
      ['Elizabeth Taylor', "Cancel Liz's appointment"],
      ['Rosario Gil', 'Cancela la cita de Charo'],
    ];
    for (const [nombre, t] of casos) {
      const c = k('k1', 50, nombre);
      expect(tipoDe(con(50, c), t, c)).toEqual([t, null]);
    }
    /* «Chiqui» no sale del nombre: solo vale si buscar_cliente acaba de dar a esa clienta por esa palabra. */
    const rosario = k('k1', 56, 'Rosario Gil');
    const t = 'Cancela la cita de Chiqui';
    expect(tipoDe(con(56, rosario), t, rosario)).toEqual([t, 'otra']);
    expect(
      tipoDe(con(56, rosario), t, rosario, {
        ...OPCIONES,
        alias: [{ palabras: ['chiqui'], ids: [56] }],
      }),
    ).toEqual([t, null]);
    expect(
      tipoDe(con(56, rosario), t, rosario, {
        ...OPCIONES,
        alias: [{ palabras: ['chiqui'], ids: [99] }],
      }),
    ).toEqual([t, 'otra']);
  });

  it('R5M-08: la errata de una letra no vale entre dos nombres de pila distintos (Marta y María)', () => {
    const casos: Array<[string, string, string | null]> = [
      ['María Reyes', 'Mueve la cita de Marta al jueves', 'otra'],
      ['Laura Gil', 'Cancela la cita de Lara', 'otra'],
      ['Paula Gil', 'Cancela la cita de Paola', 'otra'],
      ['María Reyes', 'Mueve la cita de Maria Reyes al jueves', null],
      ['Ana López', 'Cancela la cita de Anna López', null],
      ['Wenceslao Ibarra', 'Cancela la cita de Wenceslau', null],
    ];
    for (const [nombre, t, esperado] of casos) {
      const c = k('k1', 60, nombre);
      expect(tipoDe(con(60, c), t, c)).toEqual([t, esperado]);
    }
  });

  it('dos clientes en un mensaje («a Marta… y luego a Ana…»): los dos valen, un tercero no (R5M-05)', () => {
    const marta = k('k4', 38, 'Marta Reyes');
    const ctx = con(38, ANA, marta);
    for (const t of [
      'Resérvale a Marta la de las 10:30 y luego a Ana la de las 10:00',
      'Resérvale a Marta la de las 10:30 y a Ana la de las 10:00',
      'Resérvale a Marta la de las 10:30 y después a Ana López la de las 10:00',
      'Reserva a Marta a las 10:30 y a Ana a las 10:00',
      'Prepárale a Marta la de las 10:30 y después otra a Ana a las 10',
      'Book Marta at 10:30 and Ana at 11',
    ]) {
      expect(tipoDe(ctx, t, ANA)).toEqual([t, null]);
      expect(tipoDe(ctx, t, marta)).toEqual([t, null]);
    }
    const t =
      'Resérvale a Marta la de las 10:30 y luego a Wenceslao la de las 10:00';
    expect(tipoDe(con(42, BEGO, marta), t, BEGO)).toEqual([t, 'otra']);
  });
});

describe('R5M-03: «deja» no rechaza la propuesta; «ya no la quiere» y «forget» sí', () => {
  it.each([
    'Deja la de Ana como está',
    'Deja la de Ana tal cual y busca hueco para Marta',
    'Deja la de Ana para luego',
    'Deja la de Ana a las 10',
    'Deja eso y busca hueco para Marta',
    "Forget about Ana's preference for Lucía, book it with Marco",
  ])('«%s» no la descarta', (t) => {
    expect(rechazaLaPropuesta(t, 'RESERVA', 'Ana López')).toBe(false);
  });

  it.each([
    'Deja la de Ana, ya no la quiere',
    'Ana ya no la quiere',
    'Olvida lo de Ana',
    "Forget Ana's booking",
    'Drop the booking for Ana',
    'Forget about Ana',
    "Ana doesn't want it",
  ])('«%s» la descarta', (t) => {
    expect(rechazaLaPropuesta(t, 'RESERVA', 'Ana López')).toBe(true);
  });
});

describe('R5M-09 y R5M-10: el día de la cita y el día nuevo, sin los de otras frases y con «que viene»', () => {
  it('un «hoy» o un «mañana» de otra frase no es el día de la cita (R5M-09)', () => {
    for (const t of [
      'Hoy ha llamado Ana: cancela su cita',
      'Hoy me ha escrito Ana, cancélale la cita',
      'Cancela la cita de Ana, que mañana tiene un viaje',
      'Cancela la cita de Ana; mañana te digo otra fecha',
      'Ana no puede venir, cancélale la cita. Hoy estoy liado',
      'Cancela la cita de Ana: el lunes me dijo que no venía',
    ]) {
      expect([t, citaQueDice(t, true)]).toEqual([t, null]);
    }
    expect(citaQueDice('Cancela la cita de Ana del jueves', true)).toEqual(
      expect.objectContaining({ diaSemana: 4 }),
    );
    expect(
      diaNuevoQueDice('Hoy ha llamado Ana, quiere un corte').dia,
    ).toBeNull();
    expect(
      diaNuevoQueDice('Hoy ha llamado Ana, quiere un corte el jueves').dia,
    ).toEqual(expect.objectContaining({ diaSemana: 4, relativo: null }));
  });

  it('«que viene», «próximo», «de la semana que viene» y «next»: un solo día (R5M-10)', () => {
    const MARTES_22 = '2026-12-22';
    const casos: Array<[string, string, string[]]> = [
      ['Resérvale a Ana el lunes que viene', MARTES_22, ['2026-12-28']],
      ['Resérvale a Ana el próximo lunes', MARTES_22, ['2026-12-28']],
      [
        'Resérvale a Ana el jueves de la semana que viene',
        MARTES_22,
        ['2026-12-31'],
      ],
      ['Book Ana next Monday', MARTES_22, ['2026-12-28']],
      ['Book Ana for Thursday next week', MARTES_22, ['2026-12-31']],
      /* dicho un lunes: el de la semana siguiente, nunca hoy */
      ['Resérvale a Ana el lunes que viene', '2026-12-28', ['2027-01-04']],
      /* sin la marca, los dos de siempre */
      ['Resérvale a Ana el lunes', '2026-12-28', ['2026-12-28', '2027-01-04']],
    ];
    for (const [t, hoy, dias] of casos) {
      const { dia } = diaNuevoQueDice(t);
      expect([t, hoy, dia ? diasQuePuedeSer(dia, hoy) : null]).toEqual([
        t,
        hoy,
        dias,
      ]);
    }
    /* «la cita del lunes que viene» solo cuadra con ese lunes */
    const cita = citaQueDice(
      'Mueve la cita del lunes que viene al jueves',
      false,
    );
    expect(cita).not.toBeNull();
    expect(cuadraConElDia(cita!, '2026-12-28', '16:00', MARTES_22)).toBe(true);
    expect(cuadraConElDia(cita!, '2027-01-04', '16:00', MARTES_22)).toBe(false);
  });
});

/* ── Octava ronda (23/12): el nombre de la persona nueva (L13) ── */

describe('memoria del negocio · el nombre tras «se llama», el alta, «es para» y «de parte de» (L13)', () => {
  /* El mensaje 3479 de la prueba en vivo: Clara Nunez (la madre, en foco)
     llamó para su hija; en la 3485 la reserva salió a nombre de Clara. */
  const LOLA =
    'se llama Lola, no tiene cuenta. dala de alta: Lola Nunez, tel 622 413 908, lola.nunez.libre@example.com y le pones el corte a las 17';
  const conClara = (): MemoriaNegocio => {
    const ctx = memoriaNegocioVacia();
    ctx.clientes = [
      {
        ref: 'k1',
        id: 44,
        nombre: 'Clara Nunez',
        contacto: '…555',
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      },
    ];
    ctx.clienteFoco = 44;
    return ctx;
  };

  it('ve el nombre tras «se llama», «dala/dale de alta (a)», «el alta de», «para su hija, X» y «de parte de»', () => {
    const vistos = (texto: string) =>
      personasNombradas(texto, { conocidos: ['Clara Nunez'] }).map(
        (p) => `${p.texto}:${p.papel}`,
      );
    expect(vistos(LOLA)).toEqual(['Lola:sujeto', 'Lola Nunez:sujeto']);
    expect(vistos('dala de alta a Lola')).toEqual(['Lola:sujeto']);
    expect(vistos('el alta de Lola Nunez')).toEqual(['Lola Nunez:sujeto']);
    expect(vistos('es para Lola')).toEqual(['Lola:sujeto']);
    expect(vistos('es para su hija, Lola')).toEqual(['Lola:sujeto']);
    expect(vistos('de parte de Lola')).toEqual(['Lola:llama']);
    expect(vistos('Her name is Lola')).toEqual(['Lola:sujeto']);
  });

  it('«Lola Nunez» no es Clara Nunez: el mismo apellido con otro nombre delante es otra persona', () => {
    const ctx = conClara();
    expect(personasDelMensaje(ctx, LOLA)).toEqual({
      clientes: [],
      otraPersona: true,
    });
    expect(
      clienteQueNoCuadra(ctx, LOLA, { id: 44, nombre: 'Clara Nunez' }),
    ).toEqual(expect.objectContaining({ tipo: 'otra' }));
    /* ella misma, sí */
    for (const suyo of [
      'Clara Nunez quiere un corte',
      'Resérvale a Clara Nunez',
      'Nunez quiere un corte',
    ]) {
      expect([suyo, personasDelMensaje(ctx, suyo).clientes]).toEqual([
        suyo,
        [44],
      ]);
      expect(
        clienteQueNoCuadra(ctx, suyo, { id: 44, nombre: 'Clara Nunez' }),
      ).toBeNull();
    }
  });
});

/* ── Octava ronda (24/12): alguien sin nombre y para quién son los huecos (L32) ── */

describe('memoria del negocio · «me está llamando una señora» es otra persona, sin nombre (L32)', () => {
  /* Los mensajes 3600 y 3604 de la prueba en vivo: con Ana Molina en foco,
     el dueño pregunta quién está libre porque le llama una señora; al tocar
     un hueco salió una reserva para Ana. */
  const SENORA =
    'vale. oye y quien esta libre el martes 12 a las 10 para un corte? me esta llamando una señora';
  const conAna = (): MemoriaNegocio => {
    const ctx = memoriaNegocioVacia();
    ctx.clientes = [
      {
        ref: 'k1',
        id: 36,
        nombre: 'Ana Molina',
        contacto: '…000',
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      },
    ];
    ctx.clienteFoco = 36;
    return ctx;
  };

  it.each([
    SENORA,
    'no!! no es para ana, es para la señora que me llama. olvidalo, ya la llamo luego',
    'me llama un señor, ¿qué hay mañana a las 10?',
    'Ha llamado alguien para un corte el jueves',
    'tengo a una clienta al teléfono, ¿hay hueco el viernes?',
    'Tengo una señora en la línea que quiere un tinte',
    'una clienta quiere una manicura mañana',
    'es para una persona que no viene nunca',
    'es un cliente nuevo, búscale hueco el lunes',
    'Una clienta nueva quiere un corte',
    'A lady is calling, who is free at 5?',
    'I have a client on the phone, any slots tomorrow?',
    'It is for a new customer',
  ])('«%s»: habla de alguien sin nombre', (texto) => {
    expect(hablaDeAlguienSinNombre(texto)).toBe(true);
  });

  it.each([
    'me está llamando Ana Molina',
    '¿quién está libre el martes a las 10?',
    '¿Hay alguien libre a las 10?',
    'la llamo luego',
    'Resérvale a Ana un corte el martes',
    'Ana es una clienta de toda la vida',
    'Who is free at 5?',
  ])('«%s»: no', (texto) => {
    expect(hablaDeAlguienSinNombre(texto)).toBe(false);
  });

  it('cuenta como otra persona que el chat no conoce, salvo que nombre al cliente', () => {
    const ctx = conAna();
    expect(personasDelMensaje(ctx, SENORA)).toEqual({
      clientes: [],
      otraPersona: true,
    });
    /* si la señora es Ana, la nombra */
    expect(
      personasDelMensaje(ctx, 'me llama una señora, Ana Molina, para un corte'),
    ).toEqual({ clientes: [36], otraPersona: false });
  });

  it('con Ana en foco, lo que pide es para otra persona: no para Ana (E1)', () => {
    const ctx = conAna();
    expect(
      clienteQueNoCuadra(
        ctx,
        'me está llamando una señora, ponle el corte del martes a las 10',
        { id: 36, nombre: 'Ana Molina' },
      ),
    ).toEqual({ tipo: 'tercero', quien: null });
    expect(
      clienteQueNoCuadra(ctx, 'me llama Ana Molina, ponle el corte', {
        id: 36,
        nombre: 'Ana Molina',
      }),
    ).toBeNull();
  });
});

describe('memoria del negocio · cuándo un mensaje señala al cliente sin nombrarlo (L32)', () => {
  it.each([
    'búscale hueco el viernes',
    'Resérvale el corte a las 10',
    'ponle la de las 5',
    'hazle una reserva para el jueves',
    'dale cita el lunes',
    '¿quién está libre a las 10 para atenderla?',
    '¿le busco hueco mañana?',
    'y otra para ella el jueves',
    'es para él',
    'Book her in for Friday',
    'any slots for him tomorrow?',
  ])('«%s»: sí', (texto) => {
    expect(seRefiereAUnCliente(texto)).toBe(true);
  });

  it.each([
    '¿quién está libre el martes 12 a las 10 para un corte?',
    'Busca hueco para manicura mañana',
    'para el lunes a las 10',
    'dale, perfecto',
    'si, muevela al jueves',
    'cuando viene ana molina?',
    'mañana a las 10',
  ])('«%s»: no', (texto) => {
    expect(seRefiereAUnCliente(texto)).toBe(false);
  });

  it('el botón de un cliente («Ana Molina (…000)») o «para Ana» solo lo nombran a él; «¿cuándo viene Ana?» pide otra cosa', () => {
    const ctx = memoriaNegocioVacia();
    ctx.clientes = [
      {
        ref: 'k1',
        id: 36,
        nombre: 'Ana Molina',
        contacto: '…000',
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      },
    ];
    for (const solo of [
      'Ana Molina (…000 · a***@bookmydemo.es)',
      'para Ana',
      'Es para Ana Molina.',
      /* buscarla es elegirla, como su botón */
      'Busca a Ana Molina',
      'Busca al cliente Ana Molina',
      'Find Ana Molina',
    ]) {
      expect([solo, soloNombraAlCliente(ctx, solo, 36)]).toEqual([solo, true]);
    }
    for (const otro of [
      'cuando viene ana molina?',
      'Ana Molina quiere cancelar',
      'para Luis',
    ]) {
      expect([otro, soloNombraAlCliente(ctx, otro, 36)]).toEqual([otro, false]);
    }
  });

  it('«para atenderla», «para darle cita», «para ponérselo» no nombran a nadie; «para Carla», sí', () => {
    const ctx = memoriaNegocioVacia();
    for (const orden of [
      '¿quién está libre a las 10 para atenderla?',
      'busca hueco mañana para darle cita',
      'mira el jueves para ponérselo',
      'para darla de alta',
    ]) {
      expect([orden, nombraAOtraPersona(ctx, orden)]).toEqual([orden, false]);
      expect([orden, personasDelMensaje(ctx, orden).otraPersona]).toEqual([
        orden,
        false,
      ]);
    }
    expect(nombraAOtraPersona(ctx, 'huecos para Carla mañana')).toBe(true);
  });
});

describe('revisión R6A-1: más formas de pedir la reserva («y se lo reservas», «le haces la reserva», «get him booked»)', () => {
  /* La revisión de la octava ronda: con estas formas, el trozo que pide
     huecos («hay hueco», «slot») y reservar se leía como solo huecos, y
     preparar_reserva para David fallaba con «solo te pidió huecos». */
  const conDavid = (): MemoriaNegocio => {
    const ctx = memoriaNegocioVacia();
    ctx.clientes = [
      {
        ref: 'k1',
        id: 43,
        nombre: 'David Ortiz',
        contacto: '…043',
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      },
    ];
    return ctx;
  };

  it.each([
    [
      'Mira si hay hueco para David Ortiz el lunes 28 a las 16:00 y se lo reservas',
      ['16:00'],
    ],
    [
      'Busca hueco para David Ortiz el lunes 28 a las 16:00 y le haces la reserva',
      ['16:00'],
    ],
    [
      'Si David Ortiz tiene hueco el lunes 28 a las 16:00, se lo apuntas',
      ['16:00'],
    ],
    [
      'Mira si hay hueco para David Ortiz el lunes 28 a las 16:00 y me lo reservas',
      ['16:00'],
    ],
    [
      'Mira si hay hueco para David Ortiz el lunes 28 a las 16:00, me lo apuntas',
      ['16:00'],
    ],
    /* la orden va en su propio trozo, tras la pregunta: sin hora */
    ['¿Hay hueco para David Ortiz el lunes 28 a las 16:00? Pues dáselo', []],
    [
      'Check if there is a slot for David Ortiz on Monday 28 at 4pm and get him booked',
      ['16:00'],
    ],
    [
      'Check if there is a slot for David Ortiz on Monday 28 at 4pm. If so, make the booking',
      [],
    ],
    [
      'Check if there is a slot for David Ortiz on Monday 28 at 4pm and pencil him in',
      ['16:00'],
    ],
  ])('«%s»: pide reservarle, no solo huecos', (texto, horas) => {
    expect(loQuePideParaElCliente(conDavid(), texto, 43, false)).toEqual(
      expect.objectContaining({ reserva: true, soloHuecos: false, horas }),
    );
  });

  it.each([
    'Busca huecos para David Ortiz el lunes 28',
    '¿Hay hueco para David Ortiz el lunes 28 a las 16:00?',
    'Mira las reservas de David Ortiz y dime si hay hueco el lunes',
    'Any slots for David Ortiz on Monday? Check his bookings too',
  ])('«%s»: sin orden de reservar, solo huecos', (texto) => {
    expect(loQuePideParaElCliente(conDavid(), texto, 43, false)).toEqual(
      expect.objectContaining({ reserva: false, soloHuecos: true }),
    );
  });
});

describe('revisión R6A-2: nombrar el hueco ya elegido al decir para quién es no es pedir huecos', () => {
  /* Tras «¿Para quién es? Es el hueco del martes 12…» (M3), «Ese hueco es
     para David Ortiz» se leía como pedir huecos y preparar_reserva fallaba
     con «solo te pidió huecos». */
  const conDavid = (): MemoriaNegocio => {
    const ctx = memoriaNegocioVacia();
    ctx.clientes = [
      {
        ref: 'k5',
        id: 43,
        nombre: 'David Ortiz',
        contacto: '…043',
        deFuera: false,
        creadoAqui: false,
        turno: 6,
      },
    ];
    return ctx;
  };

  it.each([
    'Ese hueco es para David Ortiz',
    'Este hueco es para David Ortiz',
    'El hueco de las 10 es para David Ortiz',
    'el hueco es para David Ortiz, gracias',
    'That slot is for David Ortiz',
    'This slot is for David Ortiz',
    "The slot's for David Ortiz",
  ])('«%s»: no es solo huecos', (texto) => {
    expect(loQuePideParaElCliente(conDavid(), texto, 43, false)).toEqual(
      expect.objectContaining({ reserva: false, soloHuecos: false }),
    );
  });

  it.each([
    '¿Hay hueco para David Ortiz el martes?',
    'Busca huecos para David Ortiz el martes',
    '¿Tiene hueco ese día David Ortiz?',
    'Any slots for David Ortiz on Tuesday?',
    'Is there a slot for David Ortiz on Tuesday?',
  ])('«%s»: sigue siendo pedir huecos', (texto) => {
    expect(loQuePideParaElCliente(conDavid(), texto, 43, false)).toEqual(
      expect.objectContaining({ reserva: false, soloHuecos: true }),
    );
  });
});

/* Revisión de la décima ronda (R7B-10): pedir huecos sin decir «huecos». */
describe('revisión R7B-10: «búscale hora», «a qué hora puede venir» o «búscale lo de siempre» son pedir huecos', () => {
  const conDavid = (): MemoriaNegocio => {
    const ctx = memoriaNegocioVacia();
    ctx.clientes = [
      {
        ref: 'k2',
        id: 43,
        nombre: 'David Ortiz',
        contacto: '…043',
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      },
    ];
    return ctx;
  };

  it.each([
    'Búscale hora a David Ortiz el martes 12 para un corte',
    'Busca cita para David Ortiz el martes',
    'Mira a qué hora puede venir David Ortiz el martes 12',
    'Mira cuándo puede venir David Ortiz el martes',
    '¿A qué hora le viene bien a David Ortiz el martes?',
    'Búscale a David Ortiz lo de siempre el martes 12',
    'David Ortiz: find him a time on Tuesday',
    'When can David Ortiz come on Tuesday?',
  ])('«%s»: pide huecos', (texto) => {
    expect(loQuePideParaElCliente(conDavid(), texto, 43, false)).toEqual(
      expect.objectContaining({ reserva: false, soloHuecos: true }),
    );
  });

  it.each([
    'Busca la cita de David Ortiz del martes',
    'Dime cuándo es la cita de David Ortiz',
    'Mira la hora de la cita de David Ortiz',
  ])('«%s»: no es pedir huecos', (texto) => {
    expect(loQuePideParaElCliente(conDavid(), texto, 43, false)).toEqual(
      expect.objectContaining({ reserva: false, soloHuecos: false }),
    );
  });

  it('«Dale hora a David Ortiz el martes a las 10»: es reservar', () => {
    expect(
      loQuePideParaElCliente(
        conDavid(),
        'Dale hora a David Ortiz el martes a las 10',
        43,
        false,
      ),
    ).toEqual(expect.objectContaining({ reserva: true, soloHuecos: false }));
  });
});

describe('revisión R6A-3: un tratamiento delante del apellido («Mrs Nunez», «la Sra Nunez», «Don Vidal») no es otro nombre', () => {
  /* Con M2 (6e78209), el tratamiento con mayúscula contaba como «otro
     nombre delante» y Clara Nunez pasaba a ser otra persona. */
  const conClaraYCarlos = (): MemoriaNegocio => {
    const ctx = memoriaNegocioVacia();
    ctx.clientes = [
      {
        ref: 'k1',
        id: 44,
        nombre: 'Clara Nunez',
        contacto: '…044',
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      },
      {
        ref: 'k2',
        id: 37,
        nombre: 'Carlos Vidal',
        contacto: '…001',
        deFuera: false,
        creadoAqui: false,
        turno: 1,
      },
    ];
    ctx.clienteFoco = 44;
    return ctx;
  };

  it.each([
    ['Book Mrs Nunez a haircut on Monday 28 at 4pm at Demo Centro', 44],
    ['What appointments does Mrs Nunez have on Monday 28?', 44],
    ['Book Miss Nunez a haircut on Monday', 44],
    ['Resérvale a la Sra Nunez un corte el lunes', 44],
    ['Resérvale a la Señora Nunez un corte el lunes', 44],
    ['¿Qué citas tiene la Srta Nunez?', 44],
    ['¿Qué citas tiene la Dra Nunez?', 44],
    ['Pon a Don Vidal el lunes a las 10', 37],
  ])('«%s»: es el cliente %s', (texto, id) => {
    expect(personasDelMensaje(conClaraYCarlos(), texto)).toEqual({
      clientes: [id],
      otraPersona: false,
    });
  });

  it('«Lola Nunez» sigue siendo otra persona', () => {
    expect(
      personasDelMensaje(
        conClaraYCarlos(),
        'Resérvale a Lola Nunez un corte el lunes',
      ),
    ).toEqual({ clientes: [], otraPersona: true });
  });
});

describe('revisión R6B-3: lo demás que pide el mensaje de un alta se apunta en ella, sin contactos', () => {
  const alta = (): PropuestaNegocio => ({
    ref: 'p4',
    tipo: 'ALTA_CLIENTE',
    turno: 2,
    expiraEn: '2026-12-22T09:15:00.000Z',
    clienteId: null,
    clienteNombre: 'Lola Nunez',
    cliente: null,
    alta: {
      nombre: 'Lola Nunez',
      telefono: '+34622413908',
      email: 'lola.nunez.libre@example.com',
    },
  });

  it('sin emails ni teléfonos; otro mensaje se añade y el mismo no se repite', () => {
    const p = alta();
    const DIJO =
      'dala de alta: Lola Nunez, tel 622 413 908, lola.nunez.libre@example.com y le pones el corte el miercoles 13 a las 17';

    apuntarLoDemasDelAlta(p, DIJO);
    expect(p.alta?.loDemas).toBe(
      'dala de alta: Lola Nunez, tel, y le pones el corte el miercoles 13 a las 17',
    );
    apuntarLoDemasDelAlta(p, DIJO);
    apuntarLoDemasDelAlta(p, 'y una manicura el jueves');
    expect(p.alta?.loDemas).toBe(
      'dala de alta: Lola Nunez, tel, y le pones el corte el miercoles 13 a las 17 / y una manicura el jueves',
    );
  });

  it('en otra propuesta que no es un alta, nada', () => {
    const p = { ...alta(), tipo: 'RESERVA' as const };
    apuntarLoDemasDelAlta(p, 'y le pones el corte a las 17');
    expect(p.alta?.loDemas).toBeUndefined();
  });
});

/* Prueba en vivo del 24/12 (H1, 3607): dos búsquedas en el mismo turno,
   la de Ana y la de David; preparar la de Ana con un hueco de la primera
   daba «hueco_ref desconocido» porque ctx.huecos solo guardaba la última. */
describe('guardarHuecosDeLaBusqueda · las búsquedas de un mismo turno (vivo 24/12, H1)', () => {
  const delTurno = (ref: string, turno: number) => ({
    ...hueco(ref, null, null),
    turno,
  });

  it('los de otra búsqueda del mismo turno siguen; los de otro turno, no; cada uno con su búsqueda', () => {
    const ctx = memoriaNegocioVacia();
    ctx.huecos = [delTurno('h1', 1)];
    guardarHuecosDeLaBusqueda(ctx, [delTurno('h4', 2), delTurno('h5', 2)], 2);
    guardarHuecosDeLaBusqueda(ctx, [delTurno('h6', 2), delTurno('h7', 2)], 2);

    expect(ctx.huecos.map((h) => h.ref)).toEqual(['h4', 'h5', 'h6', 'h7']);
    expect(ctx.huecos.map((h) => h.busqueda)).toEqual(['h4', 'h4', 'h6', 'h6']);
  });

  it('una búsqueda sin huecos no borra las otras del turno, y la del turno siguiente empieza la lista', () => {
    const ctx = memoriaNegocioVacia();
    guardarHuecosDeLaBusqueda(ctx, [delTurno('h4', 2)], 2);
    guardarHuecosDeLaBusqueda(ctx, [], 2);
    expect(ctx.huecos.map((h) => h.ref)).toEqual(['h4']);

    guardarHuecosDeLaBusqueda(ctx, [delTurno('h9', 3)], 3);
    expect(ctx.huecos.map((h) => h.ref)).toEqual(['h9']);
  });

  it('una ref repetida gana la nueva, y como mucho se guardan los más nuevos', () => {
    const ctx = memoriaNegocioVacia();
    guardarHuecosDeLaBusqueda(ctx, [delTurno('h4', 2)], 2);
    guardarHuecosDeLaBusqueda(
      ctx,
      [{ ...delTurno('h4', 2), hora: '11:00' }],
      2,
    );
    expect(ctx.huecos).toHaveLength(1);
    expect(ctx.huecos[0].hora).toBe('11:00');

    const muchos = Array.from({ length: MAX_HUECOS_GUARDADOS + 5 }, (_, i) =>
      delTurno(`h${100 + i}`, 2),
    );
    guardarHuecosDeLaBusqueda(ctx, muchos, 2);
    expect(ctx.huecos).toHaveLength(MAX_HUECOS_GUARDADOS);
    expect(ctx.huecos.at(-1)?.ref).toBe(`h${100 + MAX_HUECOS_GUARDADOS + 4}`);
  });
});

/* Prueba en vivo del 24/12 (3633): lo habitual de un cliente solo vale si
   el mensaje pide «lo de siempre». */
describe('pideLoDeSiempre · lo habitual solo si lo pide (vivo 24/12, 3633)', () => {
  it.each([
    ['Búscale a David lo de siempre el martes', true],
    ['Lo habitual para Ana, mañana a las 10', true],
    ['Resérvale como siempre', true],
    ['Book David the usual on Tuesday', true],
    ['Same as always for Ana, please', true],
    ['¿Y lo de David?', false],
    ['Busca huecos para David Ortiz el martes 12', false],
    ['Siempre viene los martes', false],
  ])('«%s» → %s', (texto, esperado) => {
    expect(pideLoDeSiempre(texto)).toBe(esperado);
  });
});

/* Revisión de la décima ronda (R7B-2): el mismo profesional, o el otro,
   sin decir su nombre. */
describe('pideElMismoProfesional · el profesional sin su nombre (R7B-2)', () => {
  it.each([
    ['Resérvale otra igual a Ana para el lunes 18 a las 10', true],
    ['Otra cita igual para David', true],
    ['Una como la de antes para Ana', true],
    ['Un corte el lunes con su peluquero de siempre', true],
    ['Con la peluquera habitual, por favor', true],
    ['Con el mismo de la última vez', true],
    ['Con la misma, la de antes', true],
    ['No, con el otro', true],
    ['Con la misma peluquera', true],
    ['Book Ana with the same stylist', true],
    ['Book her with the other one', true],
    ['Another one just like that for Ana', true],
    ['Pásala a la misma hora', false],
    ['Con la misma hora del lunes', false],
    ['En la otra sede', false],
    ['Con el otro sitio no', false],
    ['Que antes iba a otra peluquería', false],
    ['Busca huecos para David Ortiz el martes 12', false],
    ['Book Elena a massage at the other one', false],
    ['Same time next week', false],
    ['Book Ana with the same time', false],
  ])('«%s» → %s', (texto, esperado) => {
    expect(pideElMismoProfesional(texto)).toBe(esperado);
  });
});

/* Revisión R9C-8 (medio): «Es para la Sra. Soto» tras tocar un hueco.
   DE_QUIEN dejaba una sola palabra delante del nombre y tomaba «sra» por
   otra persona. El artículo y el tratamiento, con su punto o sin él,
   llegan al nombre. */
describe('revisión R9C-8 · el tratamiento con su artículo y su punto llega al nombre', () => {
  const conElenaYDavid = () => {
    const ctx = memoriaNegocioVacia();
    for (const [id, nombre] of [
      [42, 'Elena Soto'],
      [43, 'David Ortiz'],
    ] as const) {
      recordarCliente(ctx, {
        id,
        nombre,
        contacto: null,
        deFuera: false,
        creadoAqui: false,
      });
    }
    return ctx;
  };

  it.each([
    ['Es para la Sra. Soto', 42],
    ['Es para la Srta. Soto', 42],
    ['Es para la señora Soto', 42],
    ['Es para Dña. Elena Soto', 42],
    ['Ese hueco es para la Sra Soto', 42],
    ["It's for Mrs. Soto", 42],
    ["It's for Ms Soto", 42],
    ['Es para el Sr. Ortiz', 43],
    ['Es para el señor Ortiz', 43],
    ['Es para D. David Ortiz', 43],
    ["It's for Mr. Ortiz", 43],
    ['Mueve la cita de la Sra. Soto al lunes', 42],
    ['Ha llamado el Sr. Ortiz', 43],
  ])('«%s»: es su cliente (%s), no otra persona', (texto, id) => {
    const ctx = conElenaYDavid();
    expect(nombraAOtraPersona(ctx, texto)).toBe(false);
    const personas = personasDelMensaje(ctx, texto);
    expect(personas.clientes).toEqual([id]);
    expect(personas.otraPersona).toBe(false);
  });

  it.each([
    'Es para la Sra. Gil',
    'Es para el Sr. Gil',
    "It's for Mrs. Gil",
    'Mueve la cita de la Sra. Gil al lunes',
  ])('«%s»: con alguien que el chat no conoce, sí es otra persona', (texto) => {
    expect(nombraAOtraPersona(conElenaYDavid(), texto)).toBe(true);
  });
});
