/* @nestjs/schedule y @nestjs/event-emitter solo traen ESM y Jest (CommonJS)
   no los carga. Estas pruebas no usan ni el cron ni los eventos. */
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('@nestjs/event-emitter', () => ({
  EventEmitter2: class {},
  OnEvent: () => () => undefined,
}));

import { Role } from '@prisma/client';
import { HuecoGuardado, PropuestaGuardada } from '../asistente-bookmy.tipos';
import { contextoVacio } from '../logica/memoria';
import { resolverFecha } from '../logica/tiempo';
import { HerramientasService, TurnoHerramientas } from './herramientas.service';

const hueco: HuecoGuardado = {
  ref: 'h1',
  sedeId: 3,
  sede: 'Estudio Aura',
  dia: '2099-11-27',
  hora: '16:30',
  profesionalId: 10,
  profesional: 'Andrea',
  tramos: [
    {
      servicioId: 1,
      servicio: 'Manicura semipermanente',
      profesionalId: 10,
      profesional: 'Andrea',
      inicio: '2099-11-27T15:30:00.000Z',
      fin: '2099-11-27T16:30:00.000Z',
      duracion: 60,
      importe: 25,
      moneda: 'EUR',
    },
  ],
};

/** Lo que devolvería la agenda al volver a comprobar el hueco h1 (con el extra si se pide). */
function agendaOk(conExtra: boolean) {
  const tramos = [{ servicioId: 1, duracion: 60, inicio: new Date('2099-11-27T15:30:00.000Z'), fin: new Date('2099-11-27T16:30:00.000Z') }];
  if (conExtra) tramos.push({ servicioId: 2, duracion: 20, inicio: new Date('2099-11-27T16:30:00.000Z'), fin: new Date('2099-11-27T16:50:00.000Z') });
  return {
    ok: true,
    sede: { id: 3, nombre: 'Estudio Aura', direccion: 'C. Larios 4, Málaga' },
    zona: 'Europe/Madrid',
    servicio: { id: 1, nombre: 'Manicura semipermanente', tarifa: { importe: 25, duracion: 60, moneda: 'EUR' }, tarifas: [] },
    extra: conExtra ? { id: 2, nombre: 'Tratamiento de parafina', tarifa: { importe: 8, duracion: 20, moneda: 'EUR' }, tarifas: [] } : null,
    diaPedido: '2099-11-27',
    dia: '2099-11-27',
    huecos: [{ dia: '2099-11-27', inicioMin: 990, profesionalId: 10, profesional: 'Andrea', tramos }],
    libresEseDia: 1,
    otrosDias: [],
  };
}

function montar() {
  const agenda = {
    buscarHuecos: jest.fn(),
    zonaDeSede: jest.fn().mockResolvedValue('Europe/Madrid'),
  };
  const reservas = {
    reservar: jest.fn(),
    cancelar: jest.fn(),
    /* la otra cita de una reserva con extra: ninguna, salvo que se diga */
    reservadasJunto: jest.fn().mockResolvedValue([]),
  };
  const catalogo = { verSede: jest.fn(), buscarServicios: jest.fn() };
  const perfil = { proximasCitas: jest.fn().mockResolvedValue([]) };
  /* Lo que abrir_en_app comprueba en la base de datos. */
  const prisma = {
    sede: {
      findFirst: jest.fn().mockResolvedValue({ id: 3 }),
      findUnique: jest.fn().mockResolvedValue({
        nombre: 'Estudio Aura',
        empresa: { country: { moneda: 'EUR' } },
      }),
    },
    serviceSedeProfesional: {
      findMany: jest.fn().mockResolvedValue([{ profesionalId: 10 }]),
    },
    price: {
      findFirst: jest.fn().mockResolvedValue({ amount: 25, duration: 60 }),
    },
    /* sugerir_extra: lo que ya se hizo y lo que se suele reservar junto */
    appointment: { findMany: jest.fn().mockResolvedValue([]) },
    /* abrir_en_app: por qué no va el profesional que pidió el modelo */
    profesional: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const servicio = new HerramientasService(
    prisma as any,
    catalogo as any,
    perfil as any,
    agenda as any,
    reservas as any,
  );
  const ctx = contextoVacio();
  ctx.huecos = [hueco];
  const guardarContexto = jest.fn<Promise<void>, []>().mockResolvedValue();
  const turno = (n: number, extra: Partial<TurnoHerramientas> = {}): TurnoHerramientas => ({
    ctx,
    sesion: { userId: 7, email: 'lucia@ejemplo.es', role: Role.CLIENT },
    conversacionId: 'conv-1',
    turno: n,
    modoPrueba: false,
    idioma: 'es',
    zona: 'Europe/Madrid',
    confirmadaConBoton: null,
    guardarContexto,
    ...extra,
  });
  return {
    servicio,
    agenda,
    reservas,
    catalogo,
    perfil,
    prisma,
    ctx,
    turno,
    guardarContexto,
  };
}

describe('HerramientasService · reservar en dos pasos', () => {
  it('preparar_reserva vuelve a mirar la agenda y deja una propuesta con el total', async () => {
    const { servicio, agenda, ctx, turno } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaOk(true));

    const r = await servicio.ejecutar('preparar_reserva', { hueco: 'h1', extra_servicio_id: 2 }, turno(2));

    expect(agenda.buscarHuecos).toHaveBeenCalledTimes(1);
    const args = agenda.buscarHuecos.mock.calls[0][0];
    expect(args.extraServicioId).toBe(2);
    expect(args.soloInicioMin).toBe(990);
    expect(ctx.propuesta?.tipo).toBe('RESERVA');
    expect(ctx.propuesta?.total).toBe(33);
    const tarjeta = r.tarjetas[0] as any;
    expect(tarjeta.tipo).toBe('resumen');
    expect(tarjeta.total.replace(/\s/g, ' ')).toBe('33 €');
    expect(tarjeta.lineas.map((l: any) => l.hora)).toEqual(['16:30', '17:30']);
  });

  it('si el hueco se ocupó entretanto, no prepara nada', async () => {
    const { servicio, agenda, ctx, turno } = montar();
    agenda.buscarHuecos.mockResolvedValue({ ...agendaOk(false), huecos: [] });
    const r = await servicio.ejecutar('preparar_reserva', { hueco: 'h1' }, turno(2));
    expect(r.datos.error).toMatch(/se acaba de ocupar/);
    expect(ctx.propuesta).toBeNull();
  });

  it('confirmar en el mismo turno en que se preparó está bloqueado', async () => {
    const { servicio, agenda, reservas, ctx, turno } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaOk(false));
    await servicio.ejecutar('preparar_reserva', { hueco: 'h1' }, turno(2));
    const ref = ctx.propuesta!.ref;

    const r = await servicio.ejecutar('confirmar', { propuesta: ref }, turno(2));
    expect(r.datos.error).toMatch(/espera a que diga que sí/);
    expect(reservas.reservar).not.toHaveBeenCalled();
    expect(ctx.propuesta?.ref).toBe(ref);
  });

  it('confirmar en el turno siguiente reserva y limpia la propuesta', async () => {
    const { servicio, agenda, reservas, ctx, turno } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaOk(true));
    await servicio.ejecutar('preparar_reserva', { hueco: 'h1', extra_servicio_id: 2 }, turno(2));
    const propuesta = ctx.propuesta!;
    reservas.reservar.mockResolvedValue({
      creadas: propuesta.tramos!.map((tramo, i) => ({ id: 100 + i, tramo })),
      fallidas: [],
      recordatorio: new Date('2099-11-26T15:30:00.000Z'),
    });

    const r = await servicio.ejecutar('confirmar', { propuesta: propuesta.ref }, turno(3, { siClaroPara: propuesta.ref }));

    expect(reservas.reservar).toHaveBeenCalledTimes(1);
    expect(r.citasCreadas).toBe(2);
    expect(ctx.propuesta).toBeNull();
    const tarjeta = r.tarjetas[0] as any;
    expect(tarjeta.tipo).toBe('confirmada');
    expect(tarjeta.total.replace(/\s/g, ' ')).toBe('33 €');
    expect(tarjeta.recordatorio).toBe('Te avisaremos antes de la cita.');
    expect(tarjeta.citas.map((c: any) => c.hora)).toEqual(['16:30', '17:30']);
  });

  it('el botón Confirmar vale en el mismo turno', async () => {
    const { servicio, agenda, reservas, ctx, turno } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaOk(false));
    await servicio.ejecutar('preparar_reserva', { hueco: 'h1' }, turno(2));
    const ref = ctx.propuesta!.ref;
    reservas.reservar.mockResolvedValue({ creadas: [{ id: 5, tramo: hueco.tramos[0] }], fallidas: [], recordatorio: null });

    const r = await servicio.ejecutar('confirmar', { propuesta: ref }, turno(2, { confirmadaConBoton: ref }));
    expect(r.tarjetas[0].tipo).toBe('confirmada');
  });

  it('en una revisión del servidor, confirmar no se ejecuta (el botón sí)', async () => {
    const { servicio, reservas, ctx, turno } = montar();
    ctx.propuesta = {
      ref: 'p4',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00.000Z',
      tramos: hueco.tramos,
      sedeId: 3,
      hora: '16:30',
      dia: '2099-11-27',
    };

    const r = await servicio.ejecutar(
      'confirmar',
      { propuesta: 'p4' },
      turno(4, { enRevision: true }),
    );
    expect(r.datos.error).toMatch(/Ahora no se puede confirmar/);
    expect(reservas.reservar).not.toHaveBeenCalled();
    expect(ctx.propuesta?.ref).toBe('p4');

    reservas.reservar.mockResolvedValue({
      creadas: [{ id: 5, tramo: hueco.tramos[0] }],
      fallidas: [],
      recordatorio: null,
    });
    const boton = await servicio.ejecutar(
      'confirmar',
      { propuesta: 'p4' },
      turno(4, { enRevision: true, confirmadaConBoton: 'p4' }),
    );
    expect(boton.tarjetas[0].tipo).toBe('confirmada');
  });

  it('una propuesta caducada no se ejecuta', async () => {
    const { servicio, reservas, ctx, turno } = montar();
    ctx.propuesta = { ref: 'p9', tipo: 'RESERVA', turno: 1, expiraEn: '2000-01-01T00:00:00.000Z', tramos: hueco.tramos, sedeId: 3 };
    const r = await servicio.ejecutar('confirmar', { propuesta: 'p9' }, turno(5));
    expect(r.datos.error).toMatch(/caducó/);
    expect(reservas.reservar).not.toHaveBeenCalled();
  });

  it('si la reserva falla, lo dice y obliga a buscar de nuevo', async () => {
    const { servicio, reservas, ctx, turno } = montar();
    ctx.propuesta = { ref: 'p1', tipo: 'RESERVA', turno: 1, expiraEn: '2099-01-01T00:00:00.000Z', tramos: hueco.tramos, sedeId: 3, hora: '16:30', dia: '2099-11-27' };
    reservas.reservar.mockResolvedValue({ creadas: [], fallidas: [{ tramo: hueco.tramos[0], motivo: 'El profesional ya tiene una cita en ese horario' }], recordatorio: null });
    const r = await servicio.ejecutar('confirmar', { propuesta: 'p1' }, turno(2, { siClaroPara: 'p1' }));
    expect(r.datos.error).toMatch(/ya tiene una cita/);
    expect(ctx.huecos).toEqual([]);
  });
});

/* Prueba en vivo de la ronda 7: tras «ok, gracias», gpt-4o-mini llamó a
   confirmar por su cuenta y reservó. Solo confirma el botón o un «sí»
   claro a esa propuesta (siClaroPara, que pone herramientaObligada). */
describe('HerramientasService · confirmar solo con el «sí» de la persona', () => {
  const reserva = (): PropuestaGuardada => ({
    ref: 'p1',
    tipo: 'RESERVA',
    turno: 1,
    expiraEn: '2099-01-01T00:00:00.000Z',
    tramos: hueco.tramos,
    sedeId: 3,
    hora: '16:30',
    dia: '2099-11-27',
  });
  const cancelacion = (): PropuestaGuardada => ({
    ref: 'p1',
    tipo: 'CANCELACION',
    turno: 1,
    expiraEn: '2099-01-01T00:00:00.000Z',
    citaId: 44,
    cita: {
      servicio: 'Manicura',
      sede: 'Estudio Aura',
      fecha: 'jueves 27',
      hora: '16:30',
      profesional: 'Andrea',
    },
  });

  function conPropuesta(tipo: 'RESERVA' | 'CANCELACION') {
    const m = montar();
    m.ctx.propuesta = tipo === 'RESERVA' ? reserva() : cancelacion();
    m.reservas.reservar.mockResolvedValue({
      creadas: [{ id: 5, tramo: hueco.tramos[0] }],
      fallidas: [],
      recordatorio: null,
    });
    m.reservas.cancelar.mockResolvedValue({ ok: true });
    return m;
  }

  it.each([
    ['RESERVA', false],
    ['CANCELACION', false],
    ['RESERVA', true],
    ['CANCELACION', true],
  ] as const)(
    '%s (modo prueba: %s): sin el botón ni un «sí» claro no se ejecuta y la propuesta sigue',
    async (tipo, modoPrueba) => {
      for (const extra of [
        {},
        { siClaroPara: null },
        /* un «sí» claro, pero a otra propuesta */
        { siClaroPara: 'p2' },
        { confirmadaConBoton: 'p2' },
      ]) {
        const m = conPropuesta(tipo);
        const r = await m.servicio.ejecutar(
          'confirmar',
          { propuesta: 'p1' },
          m.turno(2, { modoPrueba, ...extra }),
        );
        expect(r.datos.error).toBe(
          'No lo confirmes todavía: la persona no ha dicho un sí claro a esta propuesta. Pregúntale si la confirma, o que pulse Confirmar. Si su tarjeta no salió en tu última respuesta, vuelve a prepararla para que la vea.',
        );
        expect(r.resumen).toBe('confirmar p1: bloqueado (sin un «sí» claro)');
        expect(r.tarjetas).toEqual([]);
        expect(m.reservas.reservar).not.toHaveBeenCalled();
        expect(m.reservas.cancelar).not.toHaveBeenCalled();
        expect(m.guardarContexto).not.toHaveBeenCalled();
        expect(m.ctx.propuesta?.ref).toBe('p1');
      }
    },
  );

  it.each([
    ['RESERVA', false],
    ['CANCELACION', false],
    ['RESERVA', true],
    ['CANCELACION', true],
  ] as const)(
    '%s (modo prueba: %s): con un «sí» claro a esta propuesta, o con el botón, se ejecuta',
    async (tipo, modoPrueba) => {
      for (const extra of [
        { siClaroPara: 'p1' },
        { confirmadaConBoton: 'p1' },
      ]) {
        const m = conPropuesta(tipo);
        const r = await m.servicio.ejecutar(
          'confirmar',
          { propuesta: 'p1' },
          m.turno(2, { modoPrueba, ...extra }),
        );
        expect(r.datos.error).toBeUndefined();
        expect(r.tarjetas[0].tipo).toBe(
          tipo === 'RESERVA' ? 'confirmada' : 'cancelada',
        );
        expect(
          (tipo === 'RESERVA' ? m.reservas.reservar : m.reservas.cancelar).mock
            .calls,
        ).toHaveLength(1);
        expect(m.ctx.propuesta).toBeNull();
      }
    },
  );

  it('un «sí» claro no se salta la revisión ni la propuesta del mismo turno', async () => {
    const m = conPropuesta('RESERVA');
    const enRevision = await m.servicio.ejecutar(
      'confirmar',
      { propuesta: 'p1' },
      m.turno(2, { siClaroPara: 'p1', enRevision: true }),
    );
    expect(enRevision.datos.error).toMatch(/Ahora no se puede confirmar/);
    const mismoTurno = await m.servicio.ejecutar(
      'confirmar',
      { propuesta: 'p1' },
      m.turno(1, { siClaroPara: 'p1' }),
    );
    expect(mismoTurno.datos.error).toMatch(/espera a que diga que sí/);
    expect(m.reservas.reservar).not.toHaveBeenCalled();
    expect(m.ctx.propuesta?.ref).toBe('p1');
  });
});

describe('HerramientasService · una propuesta se usa una sola vez', () => {
  const propuesta = (): PropuestaGuardada => ({
    ref: 'p1',
    tipo: 'RESERVA',
    turno: 1,
    expiraEn: '2099-01-01T00:00:00.000Z',
    tramos: hueco.tramos,
    sedeId: 3,
    hora: '16:30',
    dia: '2099-11-27',
  });
  const hecha = {
    creadas: [{ id: 5, tramo: hueco.tramos[0] }],
    fallidas: [],
    recordatorio: null,
  };

  it('guarda la propuesta gastada antes de reservar', async () => {
    const { servicio, reservas, ctx, turno, guardarContexto } = montar();
    ctx.propuesta = propuesta();
    let guardadaAlReservar: PropuestaGuardada | null | undefined;
    guardarContexto.mockImplementation(() => {
      guardadaAlReservar = ctx.propuesta;
      return Promise.resolve();
    });
    reservas.reservar.mockResolvedValue(hecha);

    const r = await servicio.ejecutar(
      'confirmar',
      { propuesta: 'p1' },
      turno(2, { siClaroPara: 'p1' }),
    );

    expect(r.tarjetas[0].tipo).toBe('confirmada');
    /* Una vez antes de reservar (la propuesta gastada) y otra después
       (lo ejecutado, para reconocer un segundo Confirmar). */
    expect(guardarContexto).toHaveBeenCalledTimes(2);
    expect(guardadaAlReservar).toBeNull();
    expect(guardarContexto.mock.invocationCallOrder[0]).toBeLessThan(
      reservas.reservar.mock.invocationCallOrder[0],
    );
    expect(ctx.ultimaEjecutada).toMatchObject({
      ref: 'p1',
      tipo: 'RESERVA',
      turno: 2,
    });
    expect(ctx.ultimaEjecutada?.tarjeta.tipo).toBe('confirmada');
  });

  it('si después no se puede guardar lo ejecutado, la reserva sigue hecha', async () => {
    const { servicio, reservas, ctx, turno, guardarContexto } = montar();
    ctx.propuesta = propuesta();
    guardarContexto
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error('la conversación cambió'));
    reservas.reservar.mockResolvedValue(hecha);

    const r = await servicio.ejecutar(
      'confirmar',
      { propuesta: 'p1' },
      turno(2, { siClaroPara: 'p1' }),
    );

    expect(r.datos.ok).toBe(true);
    expect(r.tarjetas[0].tipo).toBe('confirmada');
  });

  it('si no se puede guardar, no reserva', async () => {
    const { servicio, reservas, ctx, turno, guardarContexto } = montar();
    ctx.propuesta = propuesta();
    guardarContexto.mockRejectedValue(new Error('la conversación cambió'));

    const r = await servicio.ejecutar(
      'confirmar',
      { propuesta: 'p1' },
      turno(2, { siClaroPara: 'p1' }),
    );

    expect(r.datos.error).toBeDefined();
    expect(reservas.reservar).not.toHaveBeenCalled();
  });

  it('confirmar otra vez la misma referencia no reserva de nuevo', async () => {
    const { servicio, reservas, ctx, turno } = montar();
    ctx.propuesta = propuesta();
    reservas.reservar.mockResolvedValue(hecha);
    await servicio.ejecutar(
      'confirmar',
      { propuesta: 'p1' },
      turno(2, { siClaroPara: 'p1' }),
    );

    const r = await servicio.ejecutar(
      'confirmar',
      { propuesta: 'p1' },
      turno(3),
    );

    expect(r.datos.ya_hecha).toBe(true);
    expect(r.tarjetas).toHaveLength(1);
    expect(r.tarjetas[0].tipo).toBe('confirmada');
    expect(reservas.reservar).toHaveBeenCalledTimes(1);
  });

  it('una referencia que nunca existió sigue siendo un error', async () => {
    const { servicio, reservas, ctx, turno } = montar();
    ctx.propuesta = propuesta();
    reservas.reservar.mockResolvedValue(hecha);
    await servicio.ejecutar(
      'confirmar',
      { propuesta: 'p1' },
      turno(2, { siClaroPara: 'p1' }),
    );

    const r = await servicio.ejecutar(
      'confirmar',
      { propuesta: 'p9' },
      turno(3),
    );

    expect(r.datos.error).toMatch(/No hay ninguna propuesta pendiente/);
    expect(r.tarjetas).toEqual([]);
  });

  it('una cancelación también se gasta antes de cancelar', async () => {
    const { servicio, reservas, ctx, turno, guardarContexto } = montar();
    ctx.propuesta = {
      ref: 'c1',
      tipo: 'CANCELACION',
      turno: 1,
      expiraEn: '2099-01-01T00:00:00.000Z',
      citaId: 44,
      cita: {
        servicio: 'Manicura',
        sede: 'Estudio Aura',
        fecha: 'jueves 27',
        hora: '16:30',
        profesional: 'Andrea',
      },
    };
    reservas.cancelar.mockResolvedValue({ ok: true });

    await servicio.ejecutar(
      'confirmar',
      { propuesta: 'c1' },
      turno(2, { siClaroPara: 'c1' }),
    );
    const otra = await servicio.ejecutar(
      'confirmar',
      { propuesta: 'c1' },
      turno(3),
    );

    expect(guardarContexto.mock.invocationCallOrder[0]).toBeLessThan(
      reservas.cancelar.mock.invocationCallOrder[0],
    );
    expect(reservas.cancelar).toHaveBeenCalledTimes(1);
    expect(otra.datos.ya_hecha).toBe(true);
    expect(otra.tarjetas[0].tipo).toBe('cancelada');
  });
});

describe('HerramientasService · abrir_en_app', () => {
  it('la reserva en la app necesita sede y servicio', async () => {
    const { servicio, turno } = montar();
    const r = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva' },
      turno(1),
    );
    expect(r.datos.error).toBeDefined();
    expect(r.tarjetas).toEqual([]);
  });

  it('con un hueco enseñado, el botón lleva los datos del hueco', async () => {
    const { servicio, turno } = montar();
    const r = await servicio.ejecutar(
      'abrir_en_app',
      {
        pantalla: 'reserva',
        sede_id: 3,
        servicio_id: '1',
        hora: '16:30',
        fecha: '2099-11-27',
      },
      turno(1),
    );
    expect(r.tarjetas[0]).toEqual({
      tipo: 'accion',
      texto: 'Terminar la reserva en la app',
      pantalla: 'reserva',
      params: {
        sedeId: 3,
        servicioId: 1,
        profesionalId: 10,
        fecha: '2099-11-27',
        hora: '16:30',
      },
    });
  });

  it('el hueco que tocó el usuario manda sobre la fecha y la hora del modelo', async () => {
    const { servicio, turno } = montar();
    const r = await servicio.ejecutar(
      'abrir_en_app',
      {
        pantalla: 'reserva',
        sede_id: 3,
        servicio_id: 1,
        fecha: '2099-11-30',
        hora: '10:00',
      },
      turno(1, { huecoElegido: 'h1' }),
    );
    expect(r.tarjetas[0]).toMatchObject({
      params: { fecha: '2099-11-27', hora: '16:30', profesionalId: 10 },
    });
  });

  it('con la propuesta y su extra, el botón dice qué falta por elegir en la app', async () => {
    const { servicio, ctx, turno } = montar();
    ctx.huecos = [];
    ctx.propuesta = {
      ref: 'p1',
      tipo: 'RESERVA',
      turno: 1,
      expiraEn: '2099-01-01T00:00:00.000Z',
      sedeId: 3,
      dia: '2099-11-27',
      hora: '16:30',
      tramos: [
        ...hueco.tramos,
        {
          ...hueco.tramos[0],
          servicioId: 2,
          servicio: 'Tratamiento de parafina',
          duracion: 20,
          importe: 8,
        },
      ],
    };
    const r = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', texto_boton: 'Pagar con tarjeta' },
      turno(2),
    );
    expect(r.tarjetas[0]).toMatchObject({
      texto: 'Pagar con tarjeta (añade el extra en la app)',
      params: {
        sedeId: 3,
        servicioId: 1,
        profesionalId: 10,
        fecha: '2099-11-27',
        hora: '16:30',
      },
    });
    expect(r.datos.aviso).toMatch(/El extra no pasa a la app/);
  });

  it('si la tarifa no es la que abre la app, lo dice', async () => {
    const { servicio, prisma, turno } = montar();
    prisma.price.findFirst.mockResolvedValue({ amount: 30, duration: 45 });
    const r = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', hueco: 'h1' },
      turno(1, { idioma: 'en' }),
    );
    expect(r.tarjetas[0]).toMatchObject({
      texto: 'Finish the booking in the app (pick the rate in the app)',
    });
    expect(r.datos.aviso).toMatch(/tarifa por defecto/);
  });

  it('sin hueco ni propuesta, comprueba lo que manda el modelo y quita el profesional que no cuadra', async () => {
    const { servicio, ctx, turno } = montar();
    ctx.huecos = [];
    const r = await servicio.ejecutar(
      'abrir_en_app',
      {
        pantalla: 'reserva',
        sede_id: 3,
        servicio_id: 1,
        profesional_id: 99,
        fecha: '2099-11-28',
        hora: '9:05',
      },
      turno(1),
    );
    expect(r.tarjetas[0]).toMatchObject({
      params: { sedeId: 3, servicioId: 1, fecha: '2099-11-28', hora: '09:05' },
    });
    expect(
      (r.tarjetas[0] as { params: Record<string, unknown> }).params
        .profesionalId,
    ).toBeUndefined();
    expect(r.datos.descartado).toEqual([
      expect.stringContaining('profesional_id'),
    ]);
  });

  it('un servicio que la sede no ofrece no da botón', async () => {
    const { servicio, prisma, ctx, turno } = montar();
    ctx.huecos = [];
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([]);
    const r = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', sede_id: 3, servicio_id: 77 },
      turno(1),
    );
    expect(r.datos.error).toMatch(/no se ofrece en esa sede/);
    expect(r.tarjetas).toEqual([]);
  });

  it('una sede que no existe no da botón', async () => {
    const { servicio, prisma, ctx, turno } = montar();
    ctx.huecos = [];
    prisma.sede.findFirst.mockResolvedValue(null);
    expect(
      (
        await servicio.ejecutar(
          'abrir_en_app',
          { pantalla: 'reserva', sede_id: 404, servicio_id: 1 },
          turno(1),
        )
      ).tarjetas,
    ).toEqual([]);
    expect(
      (
        await servicio.ejecutar(
          'abrir_en_app',
          { pantalla: 'sede', sede_id: 404 },
          turno(1),
        )
      ).tarjetas,
    ).toEqual([]);
  });

  it('una fecha o una hora que ya han pasado no dan botón', async () => {
    const { servicio, ctx, turno } = montar();
    ctx.huecos = [];
    const pasada = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', sede_id: 3, servicio_id: 1, fecha: '2000-01-01' },
      turno(1),
    );
    expect(pasada.datos.error).toMatch(/ya ha pasado/);
    expect(pasada.tarjetas).toEqual([]);
    const inventada = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', sede_id: 3, servicio_id: 1, fecha: '2099-02-30' },
      turno(1),
    );
    expect(inventada.tarjetas).toEqual([]);
    const malHora = await servicio.ejecutar(
      'abrir_en_app',
      {
        pantalla: 'reserva',
        sede_id: 3,
        servicio_id: 1,
        fecha: '2099-11-28',
        hora: '25:00',
      },
      turno(1),
    );
    expect(malHora.tarjetas).toEqual([]);
  });

  it('una pantalla desconocida es un error, no un botón roto', async () => {
    const { servicio, turno } = montar();
    expect((await servicio.ejecutar('abrir_en_app', { pantalla: 'admin' }, turno(1))).tarjetas).toEqual([]);
  });
});

describe('HerramientasService · abrir_en_app nunca cambia el hueco elegido', () => {
  /* B-06: eligió «Masaje relajante» (196) en la sede 5, a las 17:00, con
     el profesional 7. El modelo mandó el servicio 192 y el profesional 1. */
  const masaje = (ref = 'h1', hora = '17:00'): HuecoGuardado => ({
    ref,
    sedeId: 5,
    sede: 'Glow Spa',
    dia: '2099-12-18',
    hora,
    profesionalId: 7,
    profesional: 'Marta',
    tramos: [
      {
        servicioId: 196,
        servicio: 'Masaje relajante',
        profesionalId: 7,
        profesional: 'Marta',
        inicio: `2099-12-18T${hora === '17:00' ? '16' : '17'}:00:00.000Z`,
        fin: `2099-12-18T${hora === '17:00' ? '17' : '18'}:00:00.000Z`,
        duracion: 60,
        importe: 45,
        moneda: 'EUR',
      },
    ],
  });
  const enGlowSpa = () => {
    const m = montar();
    m.ctx.huecos = [masaje('h1', '17:00'), masaje('h2', '18:00')];
    m.ctx.ultimaSede = { id: 5, nombre: 'Glow Spa' };
    m.ctx.ultimoServicio = { id: 196, nombre: 'Masaje relajante' };
    /* La base de datos daría por bueno el 192 con el profesional 1: sin
       la regla, el botón saldría con ellos. */
    m.prisma.sede.findFirst.mockResolvedValue({ id: 5 });
    m.prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      { profesionalId: 1 },
    ]);
    m.prisma.price.findFirst.mockResolvedValue({ amount: 45, duration: 60 });
    return m;
  };
  const params = (r: { tarjetas: unknown[] }) =>
    (r.tarjetas[0] as { params: Record<string, unknown> }).params;

  it('con la fecha y la hora del hueco, el botón lleva el 196 con el profesional 7 y dice lo descartado', async () => {
    const { servicio, turno } = enGlowSpa();
    const r = await servicio.ejecutar(
      'abrir_en_app',
      {
        pantalla: 'reserva',
        sede_id: 5,
        servicio_id: 192,
        profesional_id: 1,
        fecha: '2099-12-18',
        hora: '17:00',
      },
      turno(4),
    );
    expect(params(r)).toEqual({
      sedeId: 5,
      servicioId: 196,
      profesionalId: 7,
      fecha: '2099-12-18',
      hora: '17:00',
    });
    expect(r.datos.descartado).toEqual([
      expect.stringContaining('servicio_id 192'),
      expect.stringContaining('profesional_id 1'),
    ]);
  });

  it('con el hueco que tocó en este turno o con el que pasa el modelo, igual', async () => {
    const { servicio, turno } = enGlowSpa();
    const equivocado = {
      pantalla: 'reserva',
      sede_id: 5,
      servicio_id: 192,
      profesional_id: 1,
    };
    const tocado = await servicio.ejecutar(
      'abrir_en_app',
      equivocado,
      turno(4, { huecoElegido: 'h1' }),
    );
    expect(params(tocado)).toMatchObject({
      servicioId: 196,
      profesionalId: 7,
      hora: '17:00',
    });
    const pasado = await servicio.ejecutar(
      'abrir_en_app',
      { ...equivocado, hueco: 'h1' },
      turno(4),
    );
    expect(params(pasado)).toMatchObject({
      servicioId: 196,
      profesionalId: 7,
      hora: '17:00',
    });
  });

  it('sin hueco, fecha ni hora, el 192 no se pone en silencio: error para el modelo y sin botón', async () => {
    const { servicio, turno } = enGlowSpa();
    const r = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', sede_id: 5, servicio_id: 192, profesional_id: 1 },
      turno(4),
    );
    expect(r.datos.error).toMatch(
      /servicio_id 192 no coincide con el hueco elegido/,
    );
    expect(r.tarjetas).toEqual([]);
  });

  it('la propuesta pendiente también gana al servicio equivocado si dice su fecha y su hora', async () => {
    const { servicio, ctx, turno } = enGlowSpa();
    ctx.huecos = [];
    ctx.propuesta = {
      ref: 'p2',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00.000Z',
      sedeId: 5,
      sede: 'Glow Spa',
      dia: '2099-12-18',
      hora: '17:00',
      tramos: masaje().tramos,
    };
    const conHora = await servicio.ejecutar(
      'abrir_en_app',
      {
        pantalla: 'reserva',
        sede_id: 5,
        servicio_id: 192,
        fecha: '2099-12-18',
        hora: '17:00',
      },
      turno(4),
    );
    expect(params(conHora)).toMatchObject({
      servicioId: 196,
      profesionalId: 7,
    });
    const sinHora = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', sede_id: 5, servicio_id: 192 },
      turno(4),
    );
    expect(sinHora.datos.error).toMatch(/no coincide/);
    expect(sinHora.tarjetas).toEqual([]);
  });

  it('si su última búsqueda de huecos fue de otro servicio, se comprueba ese servicio', async () => {
    const { servicio, ctx, turno } = enGlowSpa();
    /* Buscó huecos del 192 y no salió ninguno. */
    ctx.huecos = [];
    ctx.ultimoServicio = { id: 192, nombre: 'Masaje de piedras' };
    const r = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', sede_id: 5, servicio_id: 192, profesional_id: 1 },
      turno(4),
    );
    expect(params(r)).toEqual({ sedeId: 5, servicioId: 192, profesionalId: 1 });
  });

  it('el hueco que tocó manda sobre el que pasa el modelo', async () => {
    const { servicio, turno } = enGlowSpa();
    const r = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', hueco: 'h2' },
      turno(4, { huecoElegido: 'h1' }),
    );
    expect(params(r)).toMatchObject({ hora: '17:00' });
    expect(r.datos.descartado).toEqual([expect.stringContaining('hueco h2')]);
  });

  it('un hueco o una propuesta que ya han empezado no dan un botón con una fecha pasada', async () => {
    const { servicio, ctx, turno } = enGlowSpa();
    const viejo: HuecoGuardado = {
      ...masaje(),
      dia: '2000-01-07',
      tramos: masaje().tramos.map((x) => ({
        ...x,
        inicio: '2000-01-07T16:00:00.000Z',
        fin: '2000-01-07T17:00:00.000Z',
      })),
    };
    ctx.huecos = [viejo];
    const r = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', hueco: 'h1' },
      turno(4),
    );
    expect(r.datos.error).toMatch(/ya ha pasado/);
    expect(r.tarjetas).toEqual([]);

    ctx.huecos = [];
    ctx.propuesta = {
      ref: 'p2',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00.000Z',
      sedeId: 5,
      dia: '2000-01-07',
      hora: '17:00',
      tramos: viejo.tramos,
    };
    const propuesta = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva' },
      turno(4),
    );
    expect(propuesta.tarjetas).toEqual([]);
  });
});

describe('HerramientasService · buscar_servicios', () => {
  it('una búsqueda en otro idioma sin resultados pide probar con la palabra en español', async () => {
    const { servicio, catalogo, turno } = montar();
    catalogo.buscarServicios.mockResolvedValue({
      opciones: [],
      sedesPorNombre: [],
      ciudadSinResultados: false,
    });
    const ingles = await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'haircut' },
      turno(1, { idioma: 'en' }),
    );
    expect(ingles.datos.nota).toMatch(/con la palabra en español/);
    const espanol = await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'corte de pelo' },
      turno(1),
    );
    expect(espanol.datos.nota).not.toMatch(/con la palabra en español/);
  });

  it('un tipo de negocio: los de ese tipo primero, y la nota no presenta los otros como de ese tipo', async () => {
    const { servicio, catalogo, turno } = montar();
    const opcion = (sedeId: number, sede: string, delTipo?: boolean) => ({
      sedeId,
      sede,
      empresa: null,
      direccion: null,
      ciudad: 'Malaga',
      enCiudad: true,
      distanciaKm: 0.2,
      imagen: null,
      valoracion: null,
      servicioId: sedeId * 10,
      servicio: 'Corte de pelo',
      descripcion: null,
      categoria: null,
      tarifa: { importe: 18, duracion: 30, moneda: 'EUR' },
      variasTarifas: false,
      ...(delTipo === undefined ? {} : { delTipo }),
    });
    catalogo.buscarServicios.mockResolvedValue({
      opciones: [
        opcion(31, 'Barbería Juan', true),
        opcion(5, 'Demo Centro', false),
      ],
      sedesPorNombre: [],
      ciudadSinResultados: false,
    });
    const r = await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'Busco una barbería en el centro' },
      turno(1),
    );
    const opciones = r.datos.opciones as Array<Record<string, unknown>>;
    expect(opciones.map((o) => o.del_tipo_pedido)).toEqual([true, false]);
    expect(r.datos.nota).toBe(
      'Enseñadas en una tarjeta. Van primero las del tipo de negocio que pidió (del_tipo_pedido: true); las otras también lo ofrecen, pero no las presentes como de ese tipo. Pregunta cuál le encaja.',
    );

    /* Sin un tipo pedido, como siempre. */
    catalogo.buscarServicios.mockResolvedValue({
      opciones: [opcion(31, 'Barbería Juan'), opcion(5, 'Demo Centro')],
      sedesPorNombre: [],
      ciudadSinResultados: false,
    });
    const corte = await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'corte de pelo' },
      turno(1),
    );
    const sinTipo = corte.datos.opciones as Array<Record<string, unknown>>;
    expect(sinTipo.every((o) => !('del_tipo_pedido' in o))).toBe(true);
    expect(corte.datos.nota).toBe(
      'Enseñadas en una tarjeta. Pregunta cuál le encaja.',
    );
  });

  it('si el negocio que nombra no tiene lo que pide, la tarjeta es su carta y la nota lo dice', async () => {
    const { servicio, catalogo, turno } = montar();
    catalogo.buscarServicios.mockResolvedValue({
      opciones: [
        {
          sedeId: 6,
          sede: 'Demo Playa',
          empresa: 'Bookmy Free Demo',
          direccion: 'Avenida Antonio Machado 20, Benalmadena',
          ciudad: 'Benalmadena',
          enCiudad: true,
          distanciaKm: null,
          imagen: null,
          valoracion: null,
          servicioId: 191,
          servicio: 'Corte de pelo',
          descripcion: null,
          categoria: null,
          tarifa: { importe: 18, duracion: 30, moneda: 'EUR' },
          variasTarifas: false,
        },
      ],
      sedesPorNombre: [
        {
          sedeId: 6,
          sede: 'Demo Playa',
          empresa: 'Bookmy Free Demo',
          direccion: null,
        },
      ],
      ciudadSinResultados: false,
      negocioNombrado: { servicio: 'tinte', noEncontrado: true },
    });
    const r = await servicio.ejecutar(
      'buscar_servicios',
      { texto: '¿Tiene Demo Playa tinte?' },
      turno(1),
    );
    expect(r.tarjetas[0]).toMatchObject({
      tipo: 'opciones',
      titulo: 'Carta de Demo Playa',
    });
    expect(r.datos.nota).toMatch(/«tinte» no sale en la carta de Demo Playa/);
    expect(r.datos.nota).toMatch(/sin presentarla como si fuera lo que pidió/);
    expect(r.datos.nota).not.toMatch(/no tiene «tinte»/);

    const en = await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'Does Demo Playa do hair dye?' },
      turno(1, { idioma: 'en' }),
    );
    expect(en.tarjetas[0]).toMatchObject({ titulo: 'Demo Playa: services' });
  });
});

describe('HerramientasService · ver_sede', () => {
  const sede = {
    sedeId: 3,
    nombre: 'Estudio Aura',
    empresa: 'Aura Beauty',
    descripcion: null,
    direccion: 'C. Larios 4, Málaga',
    imagen: null,
    valoracion: null,
    horario: 'L-V 9:00-20:00',
    profesionales: [],
    servicios: [],
  };

  it('si el usuario nombra otro negocio, no enseña la sede de la memoria', async () => {
    const { servicio, catalogo, ctx, turno } = montar();
    catalogo.verSede.mockResolvedValue(sede);
    const r = await servicio.ejecutar(
      'ver_sede',
      { sede_id: 3, nombre: 'Barbería Paco' },
      turno(1),
    );
    expect(r.datos.error).toMatch(/no «Barbería Paco»/);
    expect(r.tarjetas).toEqual([]);
    expect(ctx.ultimaSede).toBeNull();
  });

  it('la ciudad de la sede o el sector que añada el usuario no la descartan', async () => {
    const { servicio, catalogo, turno } = montar();
    catalogo.verSede.mockResolvedValue({ ...sede, lugar: 'Málaga' });
    for (const nombre of [
      'Estudio Aura Málaga',
      'la peluquería Estudio Aura',
    ]) {
      const r = await servicio.ejecutar(
        'ver_sede',
        { sede_id: 3, nombre },
        turno(1),
      );
      expect(r.tarjetas[0]?.tipo).toBe('sede');
    }
  });

  it('si el nombre cuadra (aunque sea sin tildes o solo una parte), la enseña', async () => {
    const { servicio, catalogo, ctx, turno } = montar();
    catalogo.verSede.mockResolvedValue(sede);
    const r = await servicio.ejecutar(
      'ver_sede',
      { sede_id: 3, nombre: 'estudio aura' },
      turno(1),
    );
    expect(r.tarjetas[0].tipo).toBe('sede');
    expect(ctx.ultimaSede).toEqual({ id: 3, nombre: 'Estudio Aura' });
  });
});

describe('HerramientasService · sugerir_extra', () => {
  /* Estudio Aura (sede 3). Andrea (10) hace la manicura del hueco h1,
     parafina y dos esmaltados; Bea (11) hace uñas de gel (la más barata)
     y el corte de pelo. */
  const de = (
    id: number,
    nombre: string,
    importe: number,
    duracion: number,
    categoryId = 11,
  ) => ({
    id,
    categoryId,
    translations: [{ language: 'es', name: nombre }],
    prices: [{ amount: importe, duration: duracion, currency: 'EUR' }],
  });
  const carta = [
    { profesionalId: 10, service: de(1, 'Manicura semipermanente', 25, 60) },
    { profesionalId: 10, service: de(2, 'Tratamiento de parafina', 8, 20) },
    { profesionalId: 10, service: de(6, 'Esmaltado express', 10, 15) },
    { profesionalId: 10, service: de(8, 'Esmaltado francés', 12, 20) },
    { profesionalId: 11, service: de(1, 'Manicura semipermanente', 25, 60) },
    { profesionalId: 11, service: de(7, 'Uñas de gel', 5, 20) },
    { profesionalId: 11, service: de(3, 'Corte de pelo', 18, 30, 14) },
  ];
  const conCarta = () => {
    const m = montar();
    m.prisma.serviceSedeProfesional.findMany.mockResolvedValue(carta);
    m.agenda.buscarHuecos.mockResolvedValue(agendaOk(true));
    return m;
  };
  const sinHueco = { ...agendaOk(true), huecos: [] };
  const ids = 'sede 3, servicio 1, profesional 10';

  it('sale del hueco elegido (sede, servicio y profesional) aunque el modelo mande otros', async () => {
    const { servicio, agenda, turno } = conCarta();
    const r = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1', sede_id: 5, servicio_id: 192, profesional_id: 25 },
      turno(3),
    );
    expect(r.tarjetas).toEqual([
      expect.objectContaining({
        tipo: 'extra',
        servicioId: 2,
        servicio: 'Tratamiento de parafina',
        etiqueta: 'Te puede interesar',
      }),
    ]);
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({
        sedeId: 3,
        servicioId: 1,
        extraServicioId: 2,
        profesionalId: 10,
        fecha: '2099-11-27',
        soloEseDia: true,
        soloInicioMin: 990,
      }),
    );
    expect(r.datos.hueco).toBe('h1');
    expect(r.datos.descartado).toEqual([
      expect.stringContaining('sede_id 5'),
      expect.stringContaining('servicio_id 192'),
      expect.stringContaining('profesional_id 25'),
    ]);
    expect(r.resumen).toBe(`extra: Tratamiento de parafina (similar) · ${ids}`);
  });

  it('si el mejor no cabe justo después, ofrece el siguiente que sí cabe', async () => {
    const { servicio, agenda, turno } = conCarta();
    agenda.buscarHuecos
      .mockResolvedValueOnce(sinHueco)
      .mockResolvedValueOnce(agendaOk(true));
    const r = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1' },
      turno(3),
    );
    expect(agenda.buscarHuecos).toHaveBeenCalledTimes(2);
    expect(r.tarjetas[0]).toMatchObject({ tipo: 'extra', servicioId: 6 });
  });

  it('si ninguno cabe, no hay tarjeta y el resumen dice por qué', async () => {
    const { servicio, agenda, turno } = conCarta();
    agenda.buscarHuecos.mockResolvedValue(sinHueco);
    const r = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1' },
      turno(3),
    );
    expect(r.tarjetas).toEqual([]);
    expect(r.datos.extra).toBeNull();
    expect(r.datos.nota).toMatch(/justo después con Andrea/);
    expect(r.resumen).toBe(`extra: ninguno (sin hueco después) · ${ids}`);
  });

  it('con la propuesta pendiente (sin hueco en la lista), sale de la propuesta', async () => {
    const { servicio, agenda, ctx, turno } = conCarta();
    ctx.huecos = [];
    ctx.propuesta = {
      ref: 'p1',
      tipo: 'RESERVA',
      turno: 2,
      expiraEn: '2099-01-01T00:00:00.000Z',
      sedeId: 3,
      sede: 'Estudio Aura',
      dia: '2099-11-27',
      hora: '16:30',
      tramos: hueco.tramos,
    };
    const r = await servicio.ejecutar('sugerir_extra', {}, turno(3));
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ profesionalId: 10, soloInicioMin: 990 }),
    );
    expect(r.tarjetas[0]).toMatchObject({ servicioId: 2 });
    expect(r.datos.nota).toMatch(/ya no está en la lista de huecos/);
  });

  it('si la hora ya lleva un extra, no ofrece otro', async () => {
    const { servicio, agenda, ctx, turno } = conCarta();
    ctx.huecos = [];
    ctx.propuesta = {
      ref: 'p1',
      tipo: 'RESERVA',
      turno: 2,
      expiraEn: '2099-01-01T00:00:00.000Z',
      sedeId: 3,
      dia: '2099-11-27',
      hora: '16:30',
      tramos: [...hueco.tramos, { ...hueco.tramos[0], servicioId: 2 }],
    };
    const r = await servicio.ejecutar('sugerir_extra', {}, turno(3));
    expect(r.tarjetas).toEqual([]);
    expect(r.resumen).toBe(`extra: ninguno (ya lleva un extra) · ${ids}`);
    expect(agenda.buscarHuecos).not.toHaveBeenCalled();
  });

  it('si la hora ya lleva un extra, lo que pide se reserva aparte', async () => {
    const { servicio, agenda, ctx, turno } = conCarta();
    ctx.huecos = [];
    ctx.propuesta = {
      ref: 'p1',
      tipo: 'RESERVA',
      turno: 2,
      expiraEn: '2099-01-01T00:00:00.000Z',
      sedeId: 3,
      sede: 'Estudio Aura',
      dia: '2099-11-27',
      hora: '16:30',
      tramos: [...hueco.tramos, { ...hueco.tramos[0], servicioId: 2 }],
    };
    const r = await servicio.ejecutar(
      'sugerir_extra',
      { pedido: 'esmaltado express' },
      turno(3),
    );
    expect(r.tarjetas).toEqual([]);
    expect(r.datos.nota).toMatch(/ya lleva un extra y solo cabe uno/);
    expect(r.datos.nota).toMatch(/Se reserva aparte/);
    expect(r.datos.nota).toMatch(/buscar_huecos \(sede_id 3, servicio_id 6\)/);
    expect(r.resumen).toBe(
      `extra pedido Esmaltado express: aparte (ya lleva un extra) · ${ids}`,
    );
    expect(agenda.buscarHuecos).not.toHaveBeenCalled();

    /* Lo que ya va en esa hora no se ofrece otra vez. */
    const igual = await servicio.ejecutar(
      'sugerir_extra',
      { pedido: 'parafina' },
      turno(3),
    );
    expect(igual.tarjetas).toEqual([]);
    expect(igual.datos.nota).toMatch(/ya va justo después/);
    expect(igual.resumen).toBe(
      `extra pedido Tratamiento de parafina: ya va en esa hora · ${ids}`,
    );
  });

  it('lo que pide se busca por palabras enteras: «espalda» no es «Spa»', async () => {
    const { servicio, prisma, turno } = conCarta();
    prisma.serviceSedeProfesional.findMany.mockResolvedValue([
      ...carta,
      { profesionalId: 10, service: de(9, 'Spa', 30, 30) },
    ]);
    const espalda = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1', pedido: 'masaje de espalda' },
      turno(3),
    );
    expect(espalda.tarjetas).toEqual([]);
    expect(espalda.resumen).toBe(
      `extra pedido «masaje de espalda»: no está en esta sede · ${ids}`,
    );

    const spa = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1', pedido: 'un spa' },
      turno(3),
    );
    expect(spa.tarjetas[0]).toMatchObject({ tipo: 'extra', servicioId: 9 });
  });

  it('sin hueco ni propuesta valen sede_id y servicio_id; un profesional que no hace el servicio no filtra', async () => {
    const { servicio, agenda, ctx, turno } = conCarta();
    ctx.huecos = [];
    const r = await servicio.ejecutar(
      'sugerir_extra',
      { sede_id: 3, servicio_id: 1, profesional_id: 99 },
      turno(3),
    );
    expect(r.tarjetas[0]).toMatchObject({ servicioId: 7 });
    expect(r.datos.descartado).toEqual([
      'profesional_id 99: no hace ese servicio en esta sede',
    ]);
    expect(agenda.buscarHuecos).not.toHaveBeenCalled();

    const nada = await servicio.ejecutar('sugerir_extra', {}, turno(3));
    expect(nada.datos.error).toMatch(/Falta el hueco elegido/);
  });

  it('lo que pide añadir y cabe justo después sale como extra, con su tarjeta', async () => {
    const { servicio, agenda, turno } = conCarta();
    const r = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1', pedido: 'parafina' },
      turno(3),
    );
    expect(agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ extraServicioId: 2, profesionalId: 10 }),
    );
    expect(r.tarjetas).toEqual([
      expect.objectContaining({
        tipo: 'extra',
        servicioId: 2,
        etiqueta: 'Lo has pedido',
      }),
    ]);
    expect(r.resumen).toBe(
      `extra pedido Tratamiento de parafina: cabe después · ${ids}`,
    );

    const en = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1', pedido: 'Esmaltado express' },
      turno(3, { idioma: 'en' }),
    );
    expect(en.tarjetas[0]).toMatchObject({
      servicioId: 6,
      etiqueta: 'You asked for it',
    });
  });

  it('lo que pide y su profesional no hace se reserva aparte: nunca «no está disponible»', async () => {
    const { servicio, agenda, turno } = conCarta();
    const r = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1', pedido: 'un corte de pelo justo después' },
      turno(3),
    );
    expect(r.tarjetas).toEqual([]);
    expect(r.datos.nota).toMatch(
      /Andrea no hace Corte de pelo en Estudio Aura/,
    );
    expect(r.datos.nota).toMatch(/Se reserva aparte/);
    expect(r.datos.nota).toMatch(/no digas que no está disponible/);
    expect(r.datos.nota).toMatch(/buscar_huecos \(sede_id 3, servicio_id 3\)/);
    expect(r.resumen).toBe(
      `extra pedido Corte de pelo: aparte (Andrea no lo hace) · ${ids}`,
    );
    expect(agenda.buscarHuecos).not.toHaveBeenCalled();
  });

  it('lo que pide y no cabe justo después también se reserva aparte', async () => {
    const { servicio, agenda, turno } = conCarta();
    agenda.buscarHuecos.mockResolvedValue(sinHueco);
    const r = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1', pedido: 'Tratamiento de parafina' },
      turno(3),
    );
    expect(r.tarjetas).toEqual([]);
    expect(r.datos.nota).toMatch(/no cabe justo después con Andrea/);
    expect(r.resumen).toBe(
      `extra pedido Tratamiento de parafina: aparte (sin hueco después) · ${ids}`,
    );
  });

  it('lo que no está en la carta no se inventa, y si hay varios pregunta cuál', async () => {
    const { servicio, turno } = conCarta();
    const masaje = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1', pedido: 'masaje' },
      turno(3),
    );
    expect(masaje.tarjetas).toEqual([]);
    expect(masaje.datos.nota).toMatch(/ver_sede antes de decir que no lo hay/);
    expect(masaje.resumen).toBe(
      `extra pedido «masaje»: no está en esta sede · ${ids}`,
    );

    const varios = await servicio.ejecutar(
      'sugerir_extra',
      { hueco: 'h1', pedido: 'esmaltado' },
      turno(3),
    );
    expect(varios.tarjetas).toEqual([]);
    expect(varios.datos.nota).toMatch(
      /puede ser: Esmaltado express, Esmaltado francés/,
    );
  });
});

describe('HerramientasService · abrir_en_app solo pone un botón', () => {
  it('le dice al modelo que no se ha abierto nada ni ha cambiado ninguna reserva', async () => {
    const { servicio, turno } = montar();
    const r = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'mis_reservas' },
      turno(1),
    );
    expect(r.datos.nota).toMatch(
      /^Solo se ha puesto un botón en la app: no se ha abierto nada ni ha cambiado ninguna reserva/,
    );
    expect(r.datos.nota).toMatch(/nunca «he abierto» ni «he actualizado»/);
    expect(r.datos.nota).not.toMatch(/descartado/);
  });

  it('el profesional que no va en el botón, con el porqué (otra sede, otro servicio u otra hora)', async () => {
    const { servicio, prisma, turno } = montar();
    const pedir = () =>
      servicio.ejecutar(
        'abrir_en_app',
        { pantalla: 'reserva', hueco: 'h1', profesional_id: 27 },
        turno(2),
      );

    prisma.profesional.findUnique.mockResolvedValue({
      nombre: 'Paula Gomez',
      sede: { id: 6, nombre: 'Demo Playa' },
      serviceSedeProfesional: [],
    });
    const otraSede = await pedir();
    expect(otraSede.datos.descartado).toEqual([
      'profesional_id 27: Paula Gomez no trabaja en Estudio Aura: trabaja en Demo Playa. El botón va con Andrea (del hueco elegido).',
    ]);
    expect(otraSede.datos.nota).toMatch(
      /Lo de descartado NO se ha aplicado.*dile qué no se pudo y por qué/,
    );
    expect(prisma.profesional.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 27 } }),
    );

    prisma.profesional.findUnique.mockResolvedValue({
      nombre: 'Bea',
      sede: { id: 3, nombre: 'Estudio Aura' },
      serviceSedeProfesional: [{ serviceId: 3 }],
    });
    expect((await pedir()).datos.descartado).toEqual([
      'profesional_id 27: Bea no hace Manicura semipermanente en Estudio Aura. El botón va con Andrea (del hueco elegido).',
    ]);

    prisma.profesional.findUnique.mockResolvedValue({
      nombre: 'Bea',
      sede: { id: 3, nombre: 'Estudio Aura' },
      serviceSedeProfesional: [{ serviceId: 1 }],
    });
    expect((await pedir()).datos.descartado).toEqual([
      expect.stringContaining(
        'busca sus huecos (buscar_huecos con profesional_id 27)',
      ),
    ]);
  });

  it('sin hueco ni propuesta, también dice dónde trabaja el profesional que no cuadra', async () => {
    const { servicio, prisma, ctx, turno } = montar();
    ctx.huecos = [];
    prisma.profesional.findUnique.mockResolvedValue({
      nombre: 'Paula Gomez',
      sede: { id: 6, nombre: 'Demo Playa' },
      serviceSedeProfesional: [],
    });
    const r = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', sede_id: 3, servicio_id: 1, profesional_id: 27 },
      turno(1),
    );
    expect(r.tarjetas[0]).toMatchObject({
      params: { sedeId: 3, servicioId: 1 },
    });
    expect(r.datos.descartado).toEqual([
      'profesional_id 27: Paula Gomez no trabaja en Estudio Aura: trabaja en Demo Playa.',
    ]);
  });
});

describe('HerramientasService · lo hecho se ve en el resumen', () => {
  it('una reserva hecha queda como «reserva» con el id de su cita', async () => {
    const { servicio, agenda, reservas, ctx, turno } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaOk(false));
    await servicio.ejecutar('preparar_reserva', { hueco: 'h1' }, turno(2));
    reservas.reservar.mockResolvedValue({
      creadas: [{ id: 900, tramo: hueco.tramos[0] }],
      fallidas: [],
      recordatorio: null,
    });
    const r = await servicio.ejecutar(
      'confirmar',
      { propuesta: ctx.propuesta!.ref },
      turno(3, { siClaroPara: ctx.propuesta!.ref }),
    );
    expect(r.resumen).toBe('reserva 900');
    for (const modoPrueba of [true, false]) {
      expect(reservas.reservar).toHaveBeenCalledWith(
        expect.not.objectContaining({ modoPrueba }),
      );
    }
  });

  it('una cancelación hecha queda como «cita N cancelada»', async () => {
    const cancelar = async () => {
      const { servicio, reservas, ctx, turno } = montar();
      ctx.propuesta = {
        ref: 'c1',
        tipo: 'CANCELACION',
        turno: 1,
        expiraEn: '2099-01-01T00:00:00.000Z',
        citaId: 44,
        cita: {
          servicio: 'Manicura',
          sede: 'Estudio Aura',
          fecha: 'jueves 27',
          hora: '16:30',
          profesional: 'Andrea',
        },
      };
      reservas.cancelar.mockResolvedValue({ ok: true });
      const r = await servicio.ejecutar(
        'confirmar',
        { propuesta: 'c1' },
        turno(2, { siClaroPara: 'c1' }),
      );
      for (const modoPrueba of [true, false]) {
        expect(reservas.cancelar).toHaveBeenCalledWith(
          expect.not.objectContaining({ modoPrueba }),
        );
      }
      return r.resumen;
    };
    expect(await cancelar()).toBe('cita 44 cancelada');
  });
});

describe('HerramientasService · buscar_huecos', () => {
  it('pasa la fecha entera a la agenda («el próximo viernes», «pasado mañana»)', async () => {
    const { servicio, agenda, turno } = montar();
    agenda.buscarHuecos.mockResolvedValue({ ok: false, motivo: 'Sin datos' });
    for (const fecha of ['el próximo viernes', 'pasado mañana']) {
      await servicio.ejecutar(
        'buscar_huecos',
        { sede_id: 3, servicio_id: 1, fecha },
        turno(1),
      );
      expect(agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ fecha }),
      );
    }
  });
});

describe('HerramientasService · buscar_huecos busca el día que nombró', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    /* Jueves 17 de diciembre de 2026, 10:00 en Madrid. */
    jest.setSystemTime(new Date('2026-12-17T09:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  /** La agenda contesta con el día que le llega, como la de verdad. */
  function conAgenda() {
    const m = montar();
    m.agenda.buscarHuecos.mockImplementation((p: { fecha: string | null }) => {
      const dia = p.fecha
        ? resolverFecha(p.fecha, '2026-12-17')!
        : '2026-12-17';
      const base = agendaOk(false);
      return Promise.resolve({
        ...base,
        diaPedido: dia,
        dia,
        huecos: [{ ...base.huecos[0], dia }],
      });
    });
    return m;
  }
  const buscar = (
    m: ReturnType<typeof conAgenda>,
    fecha: string | null,
    mensaje: string | null,
    t = m.turno(1, { mensaje }),
  ) =>
    m.servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 1, ...(fecha ? { fecha } : {}) },
      t,
    );

  it('«el miércoles por la mañana» leído como «mañana»: busca el miércoles y lo dice', async () => {
    const m = conAgenda();
    const r = await buscar(
      m,
      'mañana',
      'Quiero cita el miércoles por la mañana',
    );

    expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: '2026-12-23' }),
    );
    expect(r.datos.dia_pedido).toBe('2026-12-23');
    expect(r.datos.fecha_corregida).toBe(
      'Pediste «mañana» (2026-12-18), pero su mensaje nombra el miércoles 23 (2026-12-23): se ha buscado ese día. «Por la mañana» o «por la tarde» dicen la franja, no el día. Contesta con este día.',
    );
    expect(r.resumen).toBe(
      'huecos Manicura semipermanente en Estudio Aura 2026-12-23: 16:30 · fecha «mañana» → 2026-12-23 (el día de su mensaje), sede 3, servicio 1, profesional —',
    );
  });

  it('«Monday morning» sin fecha (hoy) o con otra: busca el lunes', async () => {
    const m = conAgenda();
    const r = await buscar(m, null, 'Monday morning works for me');
    expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ fecha: '2026-12-21' }),
    );
    expect(r.datos.fecha_corregida).toMatch(
      /^Pediste hoy \(2026-12-17\), pero su mensaje nombra el lunes 21/,
    );
  });

  it('si el modelo pide ese mismo día, no se toca nada', async () => {
    for (const [fecha, mensaje] of [
      ['miércoles', 'Quiero cita el miércoles por la mañana'],
      ['2026-12-23', 'el miércoles por la tarde'],
      ['mañana', 'Mañana por la mañana'],
    ]) {
      const m = conAgenda();
      const r = await buscar(m, fecha, mensaje);
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ fecha }),
      );
      expect(r.datos.fecha_corregida).toBeUndefined();
      expect(r.resumen).toMatch(
        new RegExp(`fecha «${fecha}» → \\d{4}-\\d{2}-\\d{2}, sede 3`),
      );
    }
  });

  it('dos días, un día negado, ningún día o un toque: no se corrige', async () => {
    for (const mensaje of [
      'el lunes o el martes',
      'el lunes no puedo',
      'por la mañana',
      'Quiero cortarme el pelo',
      null,
    ]) {
      const m = conAgenda();
      const r = await buscar(m, 'mañana', mensaje);
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ fecha: 'mañana' }),
      );
      expect(r.datos.fecha_corregida).toBeUndefined();
    }
  });

  it('sin un día en el mensaje no pregunta la zona de la sede', async () => {
    const m = conAgenda();
    await buscar(m, 'mañana', 'Quiero cortarme el pelo');
    expect(m.agenda.zonaDeSede).not.toHaveBeenCalled();
  });

  it('mirado ya el día que nombró, puede buscar otros en la misma respuesta', async () => {
    const m = conAgenda();
    const t = m.turno(1, { mensaje: 'Quiero cita el miércoles por la mañana' });
    await buscar(m, 'miércoles', null, t);
    expect(t.diaDelMensajeBuscadoEn).toEqual(['3:1']);
    /* aunque sea mañana: ya no es leer «por la mañana» como el día */
    for (const fecha of ['jueves', 'mañana']) {
      const r = await buscar(m, fecha, null, t);
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ fecha }),
      );
      expect(r.datos.fecha_corregida).toBeUndefined();
    }
  });

  /* T3-dos-sedes: lo mirado es por sede y servicio. */
  it('dos sedes en la misma respuesta con «mañana»: corrige las dos', async () => {
    const m = conAgenda();
    const t = m.turno(1, {
      mensaje:
        'Quiero un corte el lunes por la mañana en Demo Centro o en Demo Playa',
    });
    for (const sede_id of [5, 6]) {
      const r = await m.servicio.ejecutar(
        'buscar_huecos',
        { sede_id, servicio_id: 191, fecha: 'mañana', franja: 'mañana' },
        t,
      );
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ sedeId: sede_id, fecha: '2026-12-21' }),
      );
      expect(r.datos.fecha_corregida).toMatch(
        /^Pediste «mañana» \(2026-12-18\), pero su mensaje nombra el lunes 21/,
      );
    }
    expect(t.diaDelMensajeBuscadoEn).toEqual(['5:191', '6:191']);
    /* otra vez la primera sede, con otro día: lo deja */
    await m.servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 5, servicio_id: 191, fecha: 'jueves' },
      t,
    );
    expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ sedeId: 5, fecha: 'jueves' }),
    );
  });

  /* T3-dia-forzado: solo el error de «por la mañana» leído como mañana. */
  it('«el lunes por la mañana» leído como mañana: busca el lunes', async () => {
    const m = conAgenda();
    const r = await buscar(
      m,
      'mañana',
      'Quiero un corte el lunes por la mañana',
    );
    expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ fecha: '2026-12-21' }),
    );
    expect(r.datos.dia_pedido).toBe('2026-12-21');
  });

  it.each([
    /* un límite, no el día que busca */
    ['¿Tienes algo antes del viernes?', 'hoy'],
    ['Anything before Friday?', 'today'],
    ['¿Hay hueco después del lunes?', 'martes'],
    ['¿Qué tienes hasta el viernes?', 'hoy'],
    ['¿Tienes algo antes del lunes por la mañana?', 'mañana'],
    ['Something after Monday morning?', 'tomorrow'],
    /* el día de una cita que ya tiene, o algo que ya tiene */
    ['Ya tengo cita el lunes; ¿qué hay otro día?', 'martes'],
    ['Tengo cita el lunes por la mañana; ¿qué hay otro día?', 'mañana'],
    ['Mi cita del miércoles, ¿la puedes adelantar un día?', 'martes'],
    ['Quiero cambiar mi cita del lunes, ¿qué otros días tienes?', 'martes'],
    ['Quiero cambiar mi cita del lunes por la mañana', 'mañana'],
    ['Tengo una boda el sábado y quiero hacerme las uñas antes', 'viernes'],
    /* un día que no le va */
    ['El lunes me viene fatal', 'martes'],
    ['El lunes por la mañana me viene mal', 'mañana'],
    ['El lunes por la mañana no me va', 'mañana'],
    /* el modelo pidió otro día, no mañana: lo ha calculado él */
    ['Quiero cita el lunes por la mañana', 'martes'],
    /* sin «por la mañana» no es el error de siempre */
    ['Quiero cita el lunes', 'mañana'],
  ])('«%s» con «%s» del modelo: no se corrige', async (mensaje, fecha) => {
    const m = conAgenda();
    const r = await buscar(m, fecha, mensaje);
    expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ fecha }),
    );
    expect(r.datos.fecha_corregida).toBeUndefined();
  });

  /* T3-por-la-manana-perdido: lo que dice además (por qué, con quién, a
     qué hora) no quita la corrección. */
  it.each([
    [
      'El lunes por la mañana después de dejar a los niños en el cole',
      'mañana',
    ],
    ['Solo puedo el lunes por la mañana porque trabajo por la tarde', 'mañana'],
    ['Quiero un corte el lunes por la mañana, que el martes trabajo', 'mañana'],
    ['Can I get a haircut by Lucía on Monday morning?', 'tomorrow'],
    ['I would like a haircut from Lucía on Monday morning', 'tomorrow'],
    [
      'I can only do Monday morning because I work in the afternoon',
      'tomorrow',
    ],
    ['Monday morning please', 'tomorrow'],
  ])('«%s» con «%s» del modelo: busca el lunes', async (mensaje, fecha) => {
    const m = conAgenda();
    const r = await buscar(m, fecha, mensaje);
    expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ fecha: '2026-12-21' }),
    );
    expect(r.datos.dia_pedido).toBe('2026-12-21');
    expect(r.datos.fecha_corregida).toMatch(
      new RegExp(
        `^Pediste «${fecha}» \\(2026-12-18\\), pero su mensaje nombra el lunes 21 \\(2026-12-21\\)`,
      ),
    );
  });

  /* T3-dia-excluido-en-otra-frase: el día que quiere evitar no se busca,
     vaya en la frase que vaya; y un día que el modelo calculó (aunque
     caiga mañana) se deja. */
  it.each([
    [
      'Mi boda es el sábado por la mañana, ¿me puedes hacer las uñas antes?',
      'mañana',
    ],
    [
      'Mi boda es el sábado por la mañana, ¿me puedes hacer las uñas antes?',
      'viernes',
    ],
    ['Mi cita es el lunes por la mañana, ¿tienes algo antes?', 'mañana'],
    ['Mi cita es el lunes por la mañana. ¿Me la puedes adelantar?', 'mañana'],
    [
      'My appointment is on Monday morning. Can you find me something earlier?',
      'tomorrow',
    ],
    ['El lunes por la mañana me voy de viaje, ¿qué tienes antes?', 'mañana'],
    ['Me operan el lunes por la mañana, ¿tienes algo antes?', 'mañana'],
    [
      'El lunes por la mañana es mi boda, quiero el peinado el día antes',
      'mañana',
    ],
    [
      'El lunes por la mañana es mi boda, quiero el peinado el día antes',
      'domingo',
    ],
    ['¿Tienes algo esta mañana o el lunes?', 'mañana'],
    ['Quiero cita el lunes por la mañana', 'viernes'],
    ['el lunes por la mañana', 'viernes'],
    /* ronda 7: con la fecha ISO, el día que quiere evitar sigue sin buscarse */
    [
      'Mi boda es el sábado por la mañana, ¿me puedes hacer las uñas antes?',
      '2026-12-18',
    ],
    ['Mi cita es el lunes por la mañana, ¿tienes algo antes?', '2026-12-18'],
    ['Me operan el lunes por la mañana, ¿tienes algo antes?', '2026-12-18'],
    [
      'El sábado por la mañana tengo una boda, quiero peinarme antes',
      '2026-12-18',
    ],
    ['Quiero cita el lunes por la mañana', '2026-12-22'],
    ['Quiero cita el lunes', '2026-12-18'],
  ])('«%s» con «%s» del modelo: no se corrige', async (mensaje, fecha) => {
    const m = conAgenda();
    const r = await buscar(m, fecha, mensaje);
    expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ fecha }),
    );
    expect(r.datos.fecha_corregida).toBeUndefined();
  });

  /* Ronda 7, DIA-manana-en-iso: gpt-4o-mini manda la fecha en ISO. La de
     mañana, o una frase que empieza por «mañana» o «tomorrow», cuenta como
     «mañana»; un día de la semana («viernes») no. */
  it.each([
    ['Quiero un corte el lunes por la mañana', 'mañana', '2026-12-21'],
    ['Quiero un corte el lunes por la mañana', '2026-12-18', '2026-12-21'],
    [
      '¿Tenéis hueco el lunes por la mañana para un corte en Demo Centro?',
      '2026-12-18',
      '2026-12-21',
    ],
    ['What times do you have on Monday morning?', '2026-12-18', '2026-12-21'],
    ['el lunes por la mañana', '2026-12-18', '2026-12-21'],
    ['el lunes por la mañana', 'Mañana', '2026-12-21'],
    ['el lunes por la mañana', 'mañana por la mañana', '2026-12-21'],
    ['el lunes por la mañana', 'tomorrow morning', '2026-12-21'],
    ['Quiero cita el lunes por la mañana', '2026-12-18T10:00', '2026-12-21'],
    /* DIA-vetos-anchos: lo que dice además no quita la corrección */
    ['El lunes por la mañana, lo antes posible', 'mañana', '2026-12-21'],
    ['El lunes por la mañana, lo más pronto posible', 'mañana', '2026-12-21'],
    ['El lunes por la mañana, lo más temprano posible', 'mañana', '2026-12-21'],
    ['Monday morning, the earlier the better', 'tomorrow', '2026-12-21'],
    [
      'Quiero un peinado el sábado por la mañana para mi boda',
      'mañana',
      '2026-12-19',
    ],
    [
      'Necesito maquillaje el sábado por la mañana para una boda',
      'mañana',
      '2026-12-19',
    ],
    [
      'Quería cita el lunes por la mañana. Antes iba con Lucía',
      'mañana',
      '2026-12-21',
    ],
    ['El lunes por la mañana, después del médico', 'mañana', '2026-12-21'],
    [
      'Me gustaría el lunes por la mañana, después tengo que trabajar',
      'mañana',
      '2026-12-21',
    ],
    [
      'El lunes por la mañana para la comunión de mi hija',
      '2026-12-18',
      '2026-12-21',
    ],
    /* Ronda 8, R7-DIA-PROPOSITO-COMPUESTO: de quién o de qué es el evento */
    [
      'I need a haircut on Monday morning for a job interview',
      '2026-12-18',
      '2026-12-21',
    ],
    [
      "I need an updo on Saturday morning for my sister's wedding",
      'tomorrow',
      '2026-12-19',
    ],
    [
      'Can I get my nails done Monday morning for a work meeting?',
      '2026-12-18',
      '2026-12-21',
    ],
    [
      'Necesito las uñas el lunes por la mañana para una entrevista de trabajo',
      '2026-12-18',
      '2026-12-21',
    ],
    [
      'Necesito las uñas el lunes por la mañana para una reunión de trabajo',
      'mañana',
      '2026-12-21',
    ],
    [
      'Quiero un peinado el sábado por la mañana para la boda de mi hermana',
      'mañana',
      '2026-12-19',
    ],
  ])(
    '«%s» con «%s» del modelo: busca el día de su mensaje',
    async (mensaje, fecha, dia) => {
      const m = conAgenda();
      const r = await buscar(m, fecha, mensaje);
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ fecha: dia }),
      );
      expect(r.datos.dia_pedido).toBe(dia);
      expect(r.datos.fecha_corregida).toMatch(
        new RegExp(
          `^Pediste «${fecha}».*, pero su mensaje nombra .* \\(${dia}\\)`,
        ),
      );
    },
  );

  it('una fecha ISO que no cae mañana es la que pidió: no se corrige', async () => {
    for (const fecha of ['2026-12-17', '2026-12-19', '2026-12-21']) {
      const m = conAgenda();
      const r = await buscar(
        m,
        fecha,
        'Quiero un corte el lunes por la mañana',
      );
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ fecha }),
      );
      expect(r.datos.fecha_corregida).toBeUndefined();
    }
  });

  it('sin fecha del modelo, el día que quiere evitar tampoco se busca', async () => {
    for (const mensaje of [
      'Mi boda es el sábado por la mañana, ¿me puedes hacer las uñas antes?',
      'Me operan el lunes por la mañana, ¿tienes algo antes?',
    ]) {
      const m = conAgenda();
      const r = await buscar(m, null, mensaje);
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ fecha: null }),
      );
      expect(r.datos.fecha_corregida).toBeUndefined();
    }
  });

  it('el resumen lleva lo que pidió el modelo también sin huecos o con un error', async () => {
    const m = conAgenda();
    m.agenda.buscarHuecos.mockResolvedValueOnce({
      ...agendaOk(false),
      diaPedido: '2026-12-23',
      dia: null,
      huecos: [],
    });
    const sinHuecos = await m.servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 1, fecha: 'mañana', profesional_id: 10 },
      m.turno(1, { mensaje: 'el miércoles por la mañana' }),
    );
    expect(sinHuecos.resumen).toBe(
      'huecos Manicura semipermanente en Estudio Aura: ninguno · fecha «mañana» → 2026-12-23 (el día de su mensaje), sede 3, servicio 1, profesional 10',
    );
    expect(sinHuecos.datos.dia_pedido).toBe('2026-12-23');

    m.agenda.buscarHuecos.mockResolvedValueOnce({
      ok: false,
      motivo: 'Ese servicio no existe o no tiene precio.',
    });
    const fallo = await m.servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 3, servicio_id: 99, fecha: 'viernes' },
      m.turno(1),
    );
    expect(fallo.datos.error).toBe('Ese servicio no existe o no tiene precio.');
    expect(fallo.resumen).toBe(
      'huecos: Ese servicio no existe o no tiene precio. · fecha «viernes» → viernes, sede 3, servicio 99, profesional —',
    );
  });
});

/* APP-2: el día con su número («el jueves 7», «el 4 de enero»). En
   directo luna mandó «jueves» (el 24/12) y gpt-4o-mini «2026-12-07» (ya
   pasado) para «el jueves 7 por la mañana», y «2026-01-04» para «el
   lunes 4 de enero». Mensajes 3242-3243, 3256-3257 y 3276-3279. */
describe('HerramientasService · buscar_huecos busca el día con número que nombra', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    /* Miércoles 23 de diciembre de 2026, 12:40 en Madrid. */
    jest.setSystemTime(new Date('2026-12-23T11:40:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  const HOY = '2026-12-23';
  const DEMO_PLAYA = 'Quiero corte y manicura el jueves 7 por la mañana en Demo Playa';
  const CON_KATY =
    'Quiero reservar una manicura semipermanente en Glow Benalmádena con Katy Alvarez el lunes 4 de enero a las 12:30';

  /** La agenda contesta con el día que le llega y, como la de verdad, no mira el pasado. */
  function conAgenda() {
    const m = montar();
    m.agenda.buscarHuecos.mockImplementation((p: { fecha: string | null }) => {
      const dia = p.fecha ? resolverFecha(p.fecha, HOY) : HOY;
      if (!dia) {
        return Promise.resolve({
          ok: false,
          motivo: `No entiendo la fecha «${p.fecha}».`,
        });
      }
      if (dia < HOY) {
        return Promise.resolve({
          ok: false,
          motivo: `La fecha ${dia} ya ha pasado: hoy es ${HOY}. Busca desde hoy o un día posterior.`,
        });
      }
      const base = agendaOk(false);
      return Promise.resolve({
        ...base,
        diaPedido: dia,
        dia,
        huecos: [{ ...base.huecos[0], dia }],
      });
    });
    return m;
  }
  const buscar = (
    m: ReturnType<typeof conAgenda>,
    fecha: string | null,
    mensaje: string | null,
    t = m.turno(1, { mensaje }),
    servicio_id = 191,
  ) =>
    m.servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 6, servicio_id, ...(fecha ? { fecha } : {}) },
      t,
    );
  const fechaBuscada = (m: ReturnType<typeof conAgenda>) =>
    (m.agenda.buscarHuecos.mock.lastCall as [{ fecha: string | null }])[0]
      .fecha;

  it('«el jueves 7» leído como «jueves» (luna, 3243): busca el 7 de enero y lo dice', async () => {
    const m = conAgenda();
    const r = await buscar(m, 'jueves', DEMO_PLAYA);
    expect(fechaBuscada(m)).toBe('2027-01-07');
    expect(r.datos.dia_pedido).toBe('2027-01-07');
    expect(r.datos.fecha_corregida).toBe(
      'Pediste «jueves» (2026-12-24), pero su mensaje nombra el jueves 7 de enero (2027-01-07): se ha buscado ese día. Contesta con este día.',
    );
    expect(r.resumen).toBe(
      'huecos Manicura semipermanente en Estudio Aura 2027-01-07: 16:30 · fecha «jueves» → 2027-01-07 (el día de su mensaje), sede 6, servicio 191, profesional —',
    );
  });

  it('«el jueves 7» leído como el 7 ya pasado (gpt-4o-mini, 3277): busca el 7 de enero', async () => {
    const m = conAgenda();
    const r = await buscar(m, '2026-12-07', DEMO_PLAYA);
    expect(fechaBuscada(m)).toBe('2027-01-07');
    expect(r.datos.error).toBeUndefined();
    expect(r.datos.fecha_corregida).toBe(
      'Pediste «2026-12-07», que ya ha pasado, pero su mensaje nombra el jueves 7 de enero (2027-01-07): se ha buscado ese día. Contesta con este día.',
    );
  });

  it('«el lunes 4 de enero» con el año pasado (gpt-4o-mini, 3257): busca el 4 de enero de 2027', async () => {
    const m = conAgenda();
    const r = await buscar(m, '2026-01-04', CON_KATY);
    expect(fechaBuscada(m)).toBe('2027-01-04');
    expect(r.datos.fecha_corregida).toMatch(
      /^Pediste «2026-01-04», que ya ha pasado, pero su mensaje nombra el lunes 4 de enero \(2027-01-04\): se ha buscado ese día\./,
    );
  });

  it('el día bueno, dicho como sea, no se toca', async () => {
    for (const [fecha, mensaje] of [
      ['2027-01-04', CON_KATY],
      ['lunes 4', CON_KATY],
      ['2027-01-07', DEMO_PLAYA],
      ['jueves 7', DEMO_PLAYA],
      ['2027-01-07', 'Can I come on the 7th?'],
    ]) {
      const m = conAgenda();
      const r = await buscar(m, fecha, mensaje);
      expect(fechaBuscada(m)).toBe(fecha);
      expect(r.datos.fecha_corregida).toBeUndefined();
    }
  });

  it.each([
    ['¿Tienes hueco el 7?', '2026-12-24', '2027-01-07'],
    ['¿Tienes hueco el día 7?', null, '2027-01-07'],
    ['¿Y el 4 de enero?', '4 de enero', '2027-01-04'],
    ['¿Hay algo el viernes 8 por la tarde?', 'viernes', '2027-01-08'],
    ['Do you have anything on Thursday 7th?', 'Thursday', '2027-01-07'],
    ['Can I come on the 7th?', 'tomorrow', '2027-01-07'],
    ['Monday, January 4th, please', '2026-01-04', '2027-01-04'],
    /* también con «mañana» del modelo */
    [DEMO_PLAYA, 'mañana', '2027-01-07'],
  ])('«%s» con «%s» del modelo: busca el %s', async (mensaje, fecha, dia) => {
    const m = conAgenda();
    const r = await buscar(m, fecha, mensaje);
    expect(fechaBuscada(m)).toBe(dia);
    expect(r.datos.fecha_corregida).toMatch(
      new RegExp(`, pero su mensaje nombra .* \\(${dia}\\): se ha buscado ese día\\.`),
    );
  });

  it('con «mañana» del modelo y «por la mañana» en su mensaje, dice además que es la franja', async () => {
    const m = conAgenda();
    const r = await buscar(m, 'mañana', DEMO_PLAYA);
    expect(r.datos.fecha_corregida).toBe(
      'Pediste «mañana» (2026-12-24), pero su mensaje nombra el jueves 7 de enero (2027-01-07): se ha buscado ese día. «Por la mañana» o «por la tarde» dicen la franja, no el día. Contesta con este día.',
    );
  });

  it('un día de la semana que no cae en ese número: busca el número, sin saltar de mes, y avisa', async () => {
    const AVISO =
      'Ojo: su mensaje dice miércoles 7, pero el 7 (2027-01-07) es jueves y el miércoles más cercano es el 6 (2027-01-06): ' +
      'contesta con el día que has buscado, di qué día de la semana es y pregúntale si es el que quiere.';
    const m = conAgenda();
    const r = await buscar(m, 'miércoles', '¿Hay hueco el miércoles 7 de enero?');
    expect(fechaBuscada(m)).toBe('2027-01-07');
    expect(r.datos.fecha_corregida).toBe(
      'Pediste «miércoles» (2026-12-23), pero su mensaje nombra el jueves 7 de enero (2027-01-07): se ha buscado ese día. ' +
        AVISO.replace('el 7 (', 'el 7 de enero ('),
    );
    expect(r.datos.aviso_fecha).toBeUndefined();

    /* antes se buscaba el 7 de abril, el próximo miércoles 7 */
    const m2 = conAgenda();
    const r2 = await buscar(m2, 'miércoles', '¿Hay hueco el miércoles 7?');
    expect(fechaBuscada(m2)).toBe('2027-01-07');
    expect(r2.datos.fecha_corregida).toBe(
      'Pediste «miércoles» (2026-12-23), pero su mensaje nombra el jueves 7 de enero (2027-01-07): se ha buscado ese día. ' +
        AVISO,
    );
  });

  it('con el día de la semana que no cuadra, el 7 o el miércoles 6 del modelo se buscan tal cual, con el aviso', async () => {
    for (const fecha of ['2027-01-07', '2027-01-06']) {
      const m = conAgenda();
      const r = await buscar(m, fecha, '¿Tienes hueco el miércoles 7 para manicura?');
      expect(fechaBuscada(m)).toBe(fecha);
      expect(r.datos.fecha_corregida).toBeUndefined();
      expect(r.datos.aviso_fecha).toBe(
        'Ojo: su mensaje dice miércoles 7, pero el 7 (2027-01-07) es jueves y el miércoles más cercano es el 6 (2027-01-06): ' +
          'contesta con el día que has buscado, di qué día de la semana es y pregúntale si es el que quiere.',
      );
    }
    /* si cuadra, sin aviso */
    const m = conAgenda();
    const r = await buscar(m, '2027-01-07', '¿Tienes hueco el jueves 7 para manicura?');
    expect(r.datos.aviso_fecha).toBeUndefined();
  });

  it('una hora no es el número del día: se busca la fecha del modelo', async () => {
    for (const [mensaje, fecha] of [
      ['¿Tienes algo de manicura en Glow Benalmádena el jueves 17-19h?', '2026-12-24'],
      ['Manicure at Glow Benalmádena Thursday 5-7pm', '2026-12-24'],
      ['Manicura en Glow Benalmádena el sábado 10 y media', '2026-12-26'],
      ['Manicura en Glow Benalmádena el jueves 7 p. m.', '2026-12-24'],
      ['Manicura en Glow Benalmádena el jueves 7 en punto', '2026-12-24'],
    ]) {
      const m = conAgenda();
      const r = await buscar(m, fecha, mensaje);
      expect(fechaBuscada(m)).toBe(fecha);
      expect(r.datos.fecha_corregida).toBeUndefined();
      expect(r.datos.aviso_fecha).toBeUndefined();
    }
  });

  it('«a las 5 de la tarde» detrás del día con número: «jueves» del modelo pasa al 7 de enero', async () => {
    for (const mensaje of [
      'Quiero manicura el jueves 7 a las 5 de la tarde en Glow Benalmádena',
      'Quiero manicura el jueves 7 a las 10 de la mañana en Glow Benalmádena',
      'Quiero corte y manicura el jueves 7 a las 5 de la tarde en Demo Playa',
    ]) {
      const m = conAgenda();
      const r = await buscar(m, 'jueves', mensaje);
      expect(fechaBuscada(m)).toBe('2027-01-07');
      expect(r.datos.fecha_corregida).toBe(
        'Pediste «jueves» (2026-12-24), pero su mensaje nombra el jueves 7 de enero (2027-01-07): se ha buscado ese día. Contesta con este día.',
      );
    }
  });

  it('dos días, un día negado, un número que es una opción o un día sin número: no se corrige', async () => {
    for (const [mensaje, fecha] of [
      ['¿El jueves 7 o el viernes 8?', 'jueves'],
      ['El jueves 7 no puedo, ¿qué más tienes?', 'viernes'],
      ['Mi cita del jueves 7, ¿me la puedes mover?', '2026-12-28'],
      /* con un hueco en pantalla, «el 1» es ese hueco */
      ['Me quedo con el 1', '2026-12-24'],
      ['Quiero cita el jueves', 'viernes'],
      ['Quiero cortarme el pelo', '2026-12-28'],
    ]) {
      const m = conAgenda();
      const r = await buscar(m, fecha, mensaje);
      expect(fechaBuscada(m)).toBe(fecha);
      expect(r.datos.fecha_corregida).toBeUndefined();
    }
  });

  it('un día sin número con «por la mañana» sigue como siempre', async () => {
    const m = conAgenda();
    const r = await buscar(m, 'mañana', 'Quiero cita el viernes por la mañana');
    expect(fechaBuscada(m)).toBe('2026-12-25');
    expect(r.datos.fecha_corregida).toMatch(
      /^Pediste «mañana» \(2026-12-24\), pero su mensaje nombra el viernes 25 .*«Por la mañana» o «por la tarde» dicen la franja, no el día\. Contesta con este día\.$/,
    );
  });

  it('los dos servicios de su mensaje se corrigen; mirado ya ese día, puede buscar otros', async () => {
    const m = conAgenda();
    const t = m.turno(1, { mensaje: DEMO_PLAYA });
    for (const servicio of [191, 193]) {
      await buscar(m, 'jueves', null, t, servicio);
      expect(fechaBuscada(m)).toBe('2027-01-07');
    }
    expect(t.diaDelMensajeBuscadoEn).toEqual(['6:191', '6:193']);
    const r = await buscar(m, '2027-01-08', null, t);
    expect(fechaBuscada(m)).toBe('2027-01-08');
    expect(r.datos.fecha_corregida).toBeUndefined();
  });

  it('sin día en este mensaje: una fecha ya pasada con el número de su mensaje de antes busca ese día (3279)', async () => {
    const m = conAgenda();
    const t = m.turno(1, {
      mensaje: '¿Qué horas hay para los dos?',
      mensajesAnteriores: [DEMO_PLAYA],
    });
    const r = await buscar(m, '2026-12-07', null, t);
    expect(fechaBuscada(m)).toBe('2027-01-07');
    expect(r.datos.fecha_corregida).toBe(
      'Pediste «2026-12-07», que ya ha pasado, pero su mensaje de antes nombra el jueves 7 de enero (2027-01-07): se ha buscado ese día. Contesta con este día.',
    );
    expect(r.resumen).toMatch(
      /· fecha «2026-12-07» → 2027-01-07 \(el día de su mensaje de antes\), sede 6/,
    );
  });

  it('lo de su mensaje de antes solo vale para una fecha pasada con ese número y sin otro día ahora', async () => {
    for (const [fecha, mensaje] of [
      ['2026-12-24', '¿Qué horas hay para los dos?'],
      ['2026-12-08', '¿Qué horas hay para los dos?'],
      ['2026-12-07', '¿Y el lunes?'],
    ]) {
      const m = conAgenda();
      const t = m.turno(1, { mensaje, mensajesAnteriores: [DEMO_PLAYA] });
      const r = await buscar(m, fecha, null, t);
      expect(fechaBuscada(m)).toBe(fecha);
      expect(r.datos.fecha_corregida).toBeUndefined();
    }
  });
});

/* APP-4 (A12, mensajes 3246-3249): el 6 de enero es festivo y buscar_huecos
   solo decía «ninguno»; el modelo contestó que no había hueco, sin decir
   que ese día cierra ni ofrecer el siguiente con hueco. */
describe('HerramientasService · buscar_huecos dice que la sede cierra el día pedido', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    /* Miércoles 23 de diciembre de 2026, 12:40 en Madrid. */
    jest.setSystemTime(new Date('2026-12-23T11:40:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  const MIE_6 = '2027-01-06';
  const JUE_7 = '2027-01-07';
  /** La agenda del 6 de enero: cerrado; sin solo_ese_dia, el primer hueco es el 7. */
  function conFestivo(cerrados: string[] = [MIE_6]) {
    const m = montar();
    const base = agendaOk(false);
    m.agenda.buscarHuecos.mockImplementation((p: { soloEseDia?: boolean }) =>
      Promise.resolve(
        p.soloEseDia
          ? { ...base, diaPedido: MIE_6, dia: null, huecos: [], libresEseDia: 0, cerrados }
          : {
              ...base,
              diaPedido: MIE_6,
              dia: JUE_7,
              huecos: [{ ...base.huecos[0], dia: JUE_7 }],
              cerrados,
            },
      ),
    );
    return m;
  }
  const buscar = (m: ReturnType<typeof conFestivo>, soloEseDia: boolean) =>
    m.servicio.ejecutar(
      'buscar_huecos',
      {
        sede_id: 3,
        servicio_id: 1,
        fecha: MIE_6,
        hora_preferida: '17:00',
        ...(soloEseDia ? { solo_ese_dia: true } : {}),
      },
      m.turno(1),
    );

  it('solo ese día y cierra: lo dice y pide buscar el siguiente día con hueco', async () => {
    const r = await buscar(conFestivo(), true);
    expect(r.datos.dia_pedido_cerrado).toBe(true);
    expect(r.datos.nota).toBe(
      'Estudio Aura cierra el miércoles 6 de enero (2027-01-06): es festivo o no abre ese día. Dile que ese día cierra (no que no queda hueco) y busca el siguiente día con hueco: llama a buscar_huecos con fecha 2027-01-07, sin solo_ese_dia, y ofrécele lo que salga.',
    );
    expect(r.resumen).toBe(
      'huecos Manicura semipermanente en Estudio Aura: ninguno · fecha «2027-01-06» → 2027-01-06, sede 3, servicio 1, profesional — · el 2027-01-06 cierra',
    );
  });

  it('sin solo ese día: los huecos del siguiente día, diciendo que el pedido cierra', async () => {
    const r = await buscar(conFestivo(), false);
    expect(r.datos.dia).toBe(JUE_7);
    expect(r.datos.dia_pedido_sin_hueco).toBe(MIE_6);
    expect(r.datos.dia_pedido_cerrado).toBe(true);
    expect(r.datos.nota).toBe(
      'Estudio Aura cierra el miércoles 6 de enero (2027-01-06): es festivo o no abre ese día. Dile que ese día cierra (no que no queda hueco) y ofrécele estas horas: el jueves 7 de enero es el primer día con hueco. Enseñados en una tarjeta. Menciona una o dos horas y pregunta cuál prefiere.',
    );
    expect(r.resumen).toBe(
      'huecos Manicura semipermanente en Estudio Aura 2027-01-07: 16:30 · fecha «2027-01-06» → 2027-01-06, sede 3, servicio 1, profesional — · el 2027-01-06 cierra',
    );
  });

  it('si cierra otro día, o ninguno, todo sigue igual', async () => {
    for (const cerrados of [['2027-01-10'], []]) {
      const sinHueco = await buscar(conFestivo(cerrados), true);
      expect(sinHueco.datos.dia_pedido_cerrado).toBeUndefined();
      expect(sinHueco.datos.nota).toMatch(/^No queda ningún hueco el miércoles 6 de enero/);
      expect(sinHueco.resumen).not.toMatch(/cierra/);
      const conHueco = await buscar(conFestivo(cerrados), false);
      expect(conHueco.datos.dia_pedido_cerrado).toBeUndefined();
      expect(conHueco.datos.nota).toBe(
        'Enseñados en una tarjeta. Menciona una o dos horas y pregunta cuál prefiere.',
      );
    }
  });
});

/* APP-1: la persona nombra a una profesional que no es su habitual («…en
   Glow Benalmádena con Katy Alvarez…») y el modelo pasa el profesional_id
   de la habitual, que es de otra sede (7, Paula Flecha, de Glow
   Fuengirola). Mensajes 3220-3223, 3256-3259 de la base de pruebas. */
describe('HerramientasService · buscar_huecos con el profesional que nombra', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    /* Miércoles 23 de diciembre de 2026, 12:40 en Madrid. */
    jest.setSystemTime(new Date('2026-12-23T11:40:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  /** Glow Benalmádena (sede 1): quién hace la manicura (servicio 1). */
  const DE_LA_SEDE: Record<number, string> = {
    1: 'Nayomi Clenshaw',
    4: 'Katy Alvarez',
    6: 'Laura Perez',
  };
  const NO_LO_HACE = (id: number) =>
    `El profesional_id ${id} no hace «Manicura Semipermanente SPA» (servicio_id 1) en Glow Benalmádena (sede_id 1). Búscalo sin profesional_id o mira con ver_sede quién lo hace.`;
  const MENSAJE =
    'Quiero reservar una manicura semipermanente en Glow Benalmádena con Katy Alvarez el lunes 4 de enero a las 12:30';

  /** Quién hace la manicura allí, como lo lee quienLoHace. */
  const FILAS_DE_LA_SEDE = Object.entries(DE_LA_SEDE).map(([id, nombre]) => ({
    serviceId: 1,
    profesional: { id: Number(id), nombre },
    sede: { nombre: 'Glow Benalmádena' },
  }));

  /** La agenda, como la de verdad: con quien no lo hace, el error de siempre. */
  function conGlow() {
    const m = montar();
    m.prisma.serviceSedeProfesional.findMany.mockResolvedValue(FILAS_DE_LA_SEDE);
    m.prisma.profesional.findUnique.mockResolvedValue({
      nombre: 'Paula Flecha',
      sede: { id: 2, nombre: 'Glow Fuengirola' },
      serviceSedeProfesional: [],
    });
    m.agenda.buscarHuecos.mockImplementation(
      (p: { profesionalId: number | null }) => {
        if (p.profesionalId && !DE_LA_SEDE[p.profesionalId]) {
          return Promise.resolve({ ok: false, motivo: NO_LO_HACE(p.profesionalId) });
        }
        const id = p.profesionalId ?? 1;
        const base = agendaOk(false);
        return Promise.resolve({
          ...base,
          sede: { id: 1, nombre: 'Glow Benalmádena', direccion: null },
          servicio: { ...base.servicio, nombre: 'Manicura Semipermanente SPA' },
          diaPedido: '2027-01-04',
          dia: '2027-01-04',
          huecos: [
            {
              ...base.huecos[0],
              dia: '2027-01-04',
              inicioMin: 750,
              profesionalId: id,
              profesional: DE_LA_SEDE[id],
            },
          ],
        });
      },
    );
    return m;
  }
  const buscar = (
    m: ReturnType<typeof conGlow>,
    args: Record<string, unknown>,
    t: TurnoHerramientas,
  ) =>
    m.servicio.ejecutar(
      'buscar_huecos',
      { sede_id: 1, servicio_id: 1, fecha: '2027-01-04', ...args },
      t,
    );

  it('pasa el profesional_id de la habitual de otra sede: busca con la que nombra y lo dice', async () => {
    const m = conGlow();
    const r = await buscar(m, { profesional_id: 7 }, m.turno(1, { mensaje: MENSAJE }));

    expect(m.agenda.buscarHuecos).toHaveBeenCalledTimes(1);
    expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
      expect.objectContaining({ profesionalId: 4 }),
    );
    expect(r.datos.profesional_corregido).toBe(
      'Pediste profesional_id 7, pero su mensaje nombra a Katy Alvarez (profesional_id 4), que hace este servicio en Glow Benalmádena: se ha buscado con Katy Alvarez. Contesta con lo que salga con Katy Alvarez.',
    );
    expect(r.datos.huecos).toEqual([
      expect.objectContaining({ hora: '12:30', profesional: 'Katy Alvarez', profesional_id: 4 }),
    ]);
    expect(r.resumen).toBe(
      'huecos Manicura Semipermanente SPA en Glow Benalmádena 2027-01-04: 12:30 · fecha «2027-01-04» → 2027-01-04, sede 1, servicio 1, profesional 7 → 4 (el de su mensaje)',
    );
    expect(r.profesionales).toEqual({
      conocidos: ['Katy Alvarez', 'Laura Perez', 'Nayomi Clenshaw'],
      buscado: 'Katy Alvarez',
    });
  });

  it('sin profesional_id (o con 0) y con su nombre en el mensaje: busca con ella', async () => {
    for (const args of [{}, { profesional_id: 0 }]) {
      const m = conGlow();
      const r = await buscar(
        m,
        args,
        m.turno(1, { mensaje: 'Con Katy Alvarez a las 12:30, por favor' }),
      );
      expect(m.agenda.buscarHuecos).toHaveBeenCalledWith(
        expect.objectContaining({ profesionalId: 4 }),
      );
      expect(r.datos.profesional_corregido).toMatch(
        /^Buscaste sin profesional_id, pero su mensaje nombra a Katy Alvarez \(profesional_id 4\)/,
      );
      /* la auditoría, con lo que mandó el modelo (0 tal cual) */
      expect(r.resumen).toMatch(/, profesional (—|0) → 4 \(el de su mensaje\)$/);
    }
  });

  it('si el modelo ya pasa a la que nombra, o el mensaje no nombra a una sola, no se toca', async () => {
    for (const [args, mensaje, esperado] of [
      [{ profesional_id: 4 }, MENSAJE, 4],
      [{}, 'Quiero una manicura el lunes 4 de enero', null],
      [{}, 'Con Katy o con Laura', null],
      [{}, 'Con Katy o con quien sea', null],
      [{}, 'Con cualquiera menos Katy', null],
      [{ profesional_id: 6 }, null, 6],
    ] as Array<[Record<string, unknown>, string | null, number | null]>) {
      const m = conGlow();
      const r = await buscar(m, args, m.turno(1, { mensaje }));
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ profesionalId: esperado }),
      );
      expect(r.datos.profesional_corregido).toBeUndefined();
    }
  });

  it('en la duda no se toca: otro apellido, otra persona, lo que ya pasó o una firma', async () => {
    for (const [args, mensaje, esperado] of [
      [{}, 'Quiero una manicura con Laura Galvis en Glow Benalmádena el lunes 4 de enero', null],
      [{}, 'Hola, soy Laura. Quiero una manicura en Glow Benalmádena el lunes 4 de enero', null],
      [{}, 'Quiero reservar para mi hija Laura una manicura el lunes 4 de enero', null],
      [
        {},
        'La última vez fui con Katy. No me gustó cómo me dejó las uñas. Quiero una manicura el lunes 4 de enero',
        null,
      ],
      [{}, 'Katy está de vacaciones, ¿quién más hace manicura el lunes 4 de enero?', null],
      [{ profesional_id: 1 }, 'Una manicura el lunes 4 de enero a las 12:30. Gracias, Laura', 1],
    ] as Array<[Record<string, unknown>, string, number | null]>) {
      const m = conGlow();
      const r = await buscar(m, args, m.turno(1, { mensaje }));
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ profesionalId: esperado }),
      );
      expect(r.datos.profesional_corregido).toBeUndefined();
    }
  });

  it('el nombre de pila de la habitual de otra sede no basta para cambiar de profesional', async () => {
    /* Demo Playa: Paula Gomez e Ivan Torres; su habitual, Paula Flecha,
       es de Glow Fuengirola (en directo se buscaba con Paula Gomez). */
    const PLAYA: Record<number, string> = { 27: 'Paula Gomez', 28: 'Ivan Torres' };
    const m = conGlow();
    m.ctx.perfil = {
      nombre: 'Lucía Martín',
      idioma: 'es',
      visitas: 3,
      ultimaVisita: null,
      servicioHabitual: null,
      profesionalHabitual: { id: 7, nombre: 'Paula Flecha', sedeId: 2 },
      serviciosQueLeEncantaron: [],
      ciudad: null,
      lat: null,
      lng: null,
      zona: 'Europe/Madrid',
      calculadoEn: '2026-12-23T11:00:00Z',
    };
    m.prisma.serviceSedeProfesional.findMany.mockResolvedValue(
      Object.entries(PLAYA).map(([id, nombre]) => ({
        serviceId: 1,
        profesional: { id: Number(id), nombre },
        sede: { nombre: 'Demo Playa' },
      })),
    );
    m.agenda.buscarHuecos.mockImplementation((p: { profesionalId: number | null }) => {
      if (p.profesionalId && !PLAYA[p.profesionalId]) {
        return Promise.resolve({
          ok: false,
          motivo: `El profesional_id ${p.profesionalId} no hace «Corte» (servicio_id 1) en Demo Playa (sede_id 6). Búscalo sin profesional_id o mira con ver_sede quién lo hace.`,
        });
      }
      const id = p.profesionalId ?? 27;
      const base = agendaOk(false);
      return Promise.resolve({
        ...base,
        sede: { id: 6, nombre: 'Demo Playa', direccion: null },
        huecos: [{ ...base.huecos[0], profesionalId: id, profesional: PLAYA[id] }],
      });
    });

    for (const mensaje of [
      'Quiero un corte con Paula en Demo Playa',
      'Quiero un corte con Paula Flecha en Demo Playa',
      'quiero un corte con paula flecha en demo playa',
    ]) {
      const r = await buscar(m, { sede_id: 6, profesional_id: 7 }, m.turno(1, { mensaje }));
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ profesionalId: 7 }),
      );
      expect(r.datos.profesional_corregido).toBeUndefined();
      expect(r.datos.error).toBe(
        'El profesional_id 7 no hace «Corte» (servicio_id 1) en Demo Playa (sede_id 6). ' +
          'Paula Flecha no trabaja en Demo Playa: trabaja en Glow Fuengirola. ' +
          'En Demo Playa lo hacen: Ivan Torres (profesional_id 28), Paula Gomez (profesional_id 27). ' +
          'Si nombra a alguien de esta lista, usa su profesional_id; si no, busca sin profesional_id.',
      );
    }

    /* Con su apellido sí es ella. */
    const r = await buscar(
      m,
      { sede_id: 6, profesional_id: 7 },
      m.turno(1, { mensaje: 'Quiero un corte con Paula Gomez en Demo Playa' }),
    );
    expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ profesionalId: 27 }),
    );
    expect(r.datos.profesional_corregido).toMatch(
      /^Pediste profesional_id 7, pero su mensaje nombra a Paula Gomez \(profesional_id 27\)/,
    );
  });

  it('mirada ya la que nombra, puede buscar con otra o sin nadie en la misma respuesta', async () => {
    const m = conGlow();
    const t = m.turno(1, { mensaje: MENSAJE });
    await buscar(m, {}, t);
    expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ profesionalId: 4 }),
    );
    for (const [args, esperado] of [
      [{}, null],
      [{ profesional_id: 6 }, 6],
    ] as Array<[Record<string, unknown>, number | null]>) {
      const r = await buscar(m, args, t);
      expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
        expect.objectContaining({ profesionalId: esperado }),
      );
      expect(r.datos.profesional_corregido).toBeUndefined();
    }
  });

  it('el profesional_id que no lo hace: dice quién es, quién lo hace allí y a quién nombró', async () => {
    const m = conGlow();
    const t = m.turno(1, { mensaje: MENSAJE });
    /* Ya buscó con Katy y vuelve con la habitual: no se cambia, pero se le dice. */
    await buscar(m, {}, t);
    const r = await buscar(m, { profesional_id: 7 }, t);

    expect(r.datos.error).toBe(
      'El profesional_id 7 no hace «Manicura Semipermanente SPA» (servicio_id 1) en Glow Benalmádena (sede_id 1). ' +
        'Paula Flecha no trabaja en Glow Benalmádena: trabaja en Glow Fuengirola. ' +
        'En Glow Benalmádena lo hacen: Katy Alvarez (profesional_id 4), Laura Perez (profesional_id 6), Nayomi Clenshaw (profesional_id 1). ' +
        'Su mensaje nombra a Katy Alvarez: profesional_id 4. Busca con ese profesional_id.',
    );
    expect(r.resumen).toBe(
      `huecos: ${NO_LO_HACE(7)} · fecha «2027-01-04» → 2027-01-04, sede 1, servicio 1, profesional 7`,
    );
    expect(r.profesionales).toEqual({
      conocidos: ['Katy Alvarez', 'Laura Perez', 'Nayomi Clenshaw', 'Paula Flecha'],
      noLoHacen: ['Paula Flecha'],
    });
  });

  /* Revisión de da727bb: «Paula no trabaja en Glow Benalmádena» (su
     habitual, de Glow Fuengirola) iba a revisión aunque buscar_huecos ya
     había visto que allí no lo hace. */
  it('su habitual, que no lo hace en esta sede, va con los que no lo hacen', async () => {
    const conHabitual = () => {
      const m = conGlow();
      m.ctx.perfil = {
        nombre: 'Lucía Martín',
        idioma: 'es',
        visitas: 3,
        ultimaVisita: null,
        servicioHabitual: null,
        profesionalHabitual: { id: 7, nombre: 'Paula Flecha', sedeId: 2 },
        serviciosQueLeEncantaron: [],
        ciudad: null,
        lat: null,
        lng: null,
        zona: 'Europe/Madrid',
        calculadoEn: '2026-12-23T11:00:00Z',
      };
      return m;
    };
    const t = (m: ReturnType<typeof conGlow>) =>
      m.turno(1, { mensaje: 'Quiero una manicura el lunes 4 de enero' });
    const CONOCIDOS = ['Katy Alvarez', 'Laura Perez', 'Nayomi Clenshaw', 'Paula Flecha'];

    /* Con huecos. */
    const m = conHabitual();
    const conHuecos = await buscar(m, {}, t(m));
    expect(conHuecos.datos.huecos).toHaveLength(1);
    expect(conHuecos.profesionales).toEqual({
      conocidos: CONOCIDOS,
      noLoHacen: ['Paula Flecha'],
    });

    /* Sin huecos. */
    const vacia = conHabitual();
    vacia.agenda.buscarHuecos.mockResolvedValue({
      ...agendaOk(false),
      sede: { id: 1, nombre: 'Glow Benalmádena', direccion: null },
      diaPedido: '2027-01-04',
      dia: null,
      huecos: [],
    });
    const sinHuecos = await buscar(vacia, { profesional_id: 4 }, t(vacia));
    expect(sinHuecos.datos.huecos).toEqual([]);
    expect(sinHuecos.profesionales).toEqual({
      conocidos: CONOCIDOS,
      buscado: 'Katy Alvarez',
      noLoHacen: ['Paula Flecha'],
    });

    /* Con el error de que no lo hace: una vez. */
    const e = conHabitual();
    const conError = await buscar(e, { profesional_id: 7 }, t(e));
    expect(conError.datos.error).toMatch(/^El profesional_id 7 no hace/);
    expect(conError.profesionales).toEqual({
      conocidos: CONOCIDOS,
      noLoHacen: ['Paula Flecha'],
    });

    /* Si lo hace aquí (o no se sabe quién lo hace), nada. */
    const aqui = conHabitual();
    aqui.ctx.perfil!.profesionalHabitual = { id: 4, nombre: 'Katy Alvarez', sedeId: 1 };
    const conElla = await buscar(aqui, {}, t(aqui));
    expect(conElla.profesionales?.noLoHacen).toBeUndefined();
    const sinLista = conHabitual();
    sinLista.prisma.serviceSedeProfesional.findMany.mockRejectedValue(new Error('caída'));
    const sinSaber = await buscar(sinLista, {}, t(sinLista));
    expect(sinSaber.profesionales?.noLoHacen).toBeUndefined();
  });

  it('con un toque, la que nombró antes; sin nombre, que use uno de la lista o ninguno', async () => {
    const m = conGlow();
    const antes = await buscar(
      m,
      { profesional_id: 7 },
      m.turno(2, {
        mensaje: null,
        mensajesAnteriores: ['Con Katy Alvarez a las 12:30, por favor', MENSAJE],
      }),
    );
    expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ profesionalId: 7 }),
    );
    expect(antes.datos.error).toMatch(
      /Antes nombró a Katy Alvarez: profesional_id 4\. Busca con ese profesional_id\.$/,
    );

    const nadie = await buscar(
      m,
      { profesional_id: 7 },
      m.turno(2, { mensaje: 'Quiero una manicura el lunes 4 de enero' }),
    );
    expect(nadie.datos.error).toMatch(
      /lo hacen: Katy Alvarez \(profesional_id 4\), Laura Perez \(profesional_id 6\), Nayomi Clenshaw \(profesional_id 1\)\. Si nombra a alguien de esta lista, usa su profesional_id; si no, busca sin profesional_id\.$/,
    );
  });

  it('si le vale otra («Katy está de vacaciones, ¿quién más…?»), la pista no le manda con ella', async () => {
    const m = conGlow();
    const r = await buscar(
      m,
      { profesional_id: 7 },
      m.turno(1, {
        mensaje: 'Katy está de vacaciones, ¿quién más hace manicura el lunes 4 de enero?',
        mensajesAnteriores: ['Con Katy Alvarez a las 12:30, por favor'],
      }),
    );
    expect(m.agenda.buscarHuecos).toHaveBeenLastCalledWith(
      expect.objectContaining({ profesionalId: 7 }),
    );
    expect(r.datos.error).toMatch(
      /Nayomi Clenshaw \(profesional_id 1\)\. Si nombra a alguien de esta lista, usa su profesional_id; si no, busca sin profesional_id\.$/,
    );
  });

  it('sin poder leer quién lo hace, el error de la agenda tal cual', async () => {
    const m = conGlow();
    m.prisma.serviceSedeProfesional.findMany.mockRejectedValue(new Error('caída'));
    m.prisma.profesional.findUnique.mockRejectedValue(new Error('caída'));
    const r = await buscar(m, { profesional_id: 7 }, m.turno(1, { mensaje: MENSAJE }));
    expect(r.datos.error).toBe(NO_LO_HACE(7));
  });

  it('sugerir_extra y abrir_en_app sin hueco también dicen quién lo hace en esa sede', async () => {
    const m = conGlow();
    m.ctx.huecos = [];
    const t = m.turno(1, { mensaje: 'Con Katy Alvarez, por favor' });
    const boton = await m.servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'reserva', sede_id: 1, servicio_id: 1, profesional_id: 7 },
      t,
    );
    expect(boton.datos.descartado).toEqual([
      'profesional_id 7: Paula Flecha no trabaja en Glow Benalmádena: trabaja en Glow Fuengirola. En Glow Benalmádena lo hacen: Katy Alvarez (profesional_id 4), Laura Perez (profesional_id 6), Nayomi Clenshaw (profesional_id 1). Su mensaje nombra a Katy Alvarez: profesional_id 4.',
    ]);
    expect(boton.profesionales).toEqual({
      conocidos: ['Katy Alvarez', 'Laura Perez', 'Nayomi Clenshaw', 'Paula Flecha'],
      noLoHacen: ['Paula Flecha'],
    });

    /* sugerir_extra lee la carta de la sede (con service) y quién lo hace. */
    const servicioDe = (id: number, nombre: string, importe: number) => ({
      id,
      categoryId: 11,
      translations: [{ language: 'es', name: nombre }],
      prices: [{ amount: importe, duration: 30, currency: 'EUR' }],
    });
    m.prisma.serviceSedeProfesional.findMany.mockImplementation(
      (q: { select: Record<string, unknown> }) =>
        Promise.resolve(
          q.select.service
            ? [
                { profesionalId: 4, service: servicioDe(1, 'Manicura Semipermanente SPA', 25) },
                { profesionalId: 4, service: servicioDe(2, 'Parafina', 8) },
              ]
            : FILAS_DE_LA_SEDE,
        ),
    );
    const extra = await m.servicio.ejecutar(
      'sugerir_extra',
      { sede_id: 1, servicio_id: 1, profesional_id: 7 },
      t,
    );
    expect(extra.datos.descartado).toEqual([
      'profesional_id 7: no hace ese servicio en esta sede. En Glow Benalmádena lo hacen: Katy Alvarez (profesional_id 4), Laura Perez (profesional_id 6), Nayomi Clenshaw (profesional_id 1). Su mensaje nombra a Katy Alvarez: profesional_id 4.',
    ]);
  });
});

describe('HerramientasService · cancelar una cita reservada con su extra', () => {
  const corte = {
    id: 44,
    sedeId: 3,
    servicio: 'Corte de pelo',
    sede: 'Estudio Aura',
    direccion: null,
    dia: '2099-11-27',
    fecha: 'el viernes 27 de noviembre',
    hora: '16:30',
    profesional: 'Andrea',
    estado: 'CONFIRMADA',
  };
  const parafina = {
    ...corte,
    id: 45,
    servicio: 'Tratamiento de parafina',
    hora: '17:00',
  };
  const conCitas = () => {
    const m = montar();
    m.ctx.citas = [
      { ref: 'c1', id: 44, resumen: 'Corte de pelo' },
      { ref: 'c2', id: 45, resumen: 'Tratamiento de parafina' },
    ];
    m.perfil.proximasCitas.mockResolvedValue([corte, parafina]);
    return m;
  };

  it('preparar_cancelacion dice que la otra sigue y no se cancela con esta', async () => {
    const m = conCitas();
    m.reservas.reservadasJunto.mockResolvedValue([45]);

    const r = await m.servicio.ejecutar(
      'preparar_cancelacion',
      { cita: 'c1' },
      m.turno(1),
    );

    expect(m.reservas.reservadasJunto).toHaveBeenCalledWith(44, 7);
    expect(m.ctx.propuesta).toMatchObject({ tipo: 'CANCELACION', citaId: 44 });
    expect(r.datos.reservada_junto_con).toMatchObject({
      ref: 'c2',
      servicio: 'Tratamiento de parafina',
      hora: '17:00',
    });
    const junto = r.datos.reservada_junto_con as { fecha?: unknown };
    expect(typeof junto.fecha).toBe('string');
    expect(r.datos.nota).toMatch(/que sigue activa y NO se cancela con esta/);
    expect(r.datos.nota).toMatch(/con su propia confirmación/);
    expect(r.resumen).toBe(
      `propuesta ${m.ctx.propuesta!.ref}: cancelar cita 44 (reservada con la de Tratamiento de parafina, que sigue)`,
    );
  });

  it('sin otra cita, preparar_cancelacion no dice nada más', async () => {
    const m = conCitas();
    const r = await m.servicio.ejecutar(
      'preparar_cancelacion',
      { cita: 'c1' },
      m.turno(1),
    );
    expect(r.datos.reservada_junto_con).toBeUndefined();
    expect(r.datos.nota).toBe(
      'Pregúntale si confirma la cancelación y espera su respuesta: NO llames a confirmar en esta misma respuesta. Pregunta solo eso: si además te ha pedido un mensaje o que avises a alguien, no digas nada de ello hasta que esté hecho.',
    );
  });

  /* «Cancélala y escríbele a mi marido»: el mensaje va cuando ya está hecho. */
  it('cancelada, sin otra cita: ahora sí, el mensaje que había pedido', async () => {
    const m = conCitas();
    await m.servicio.ejecutar(
      'preparar_cancelacion',
      { cita: 'c1' },
      m.turno(1),
    );
    m.reservas.cancelar.mockResolvedValue({ ok: true });
    const ref = m.ctx.propuesta!.ref;
    const r = await m.servicio.ejecutar(
      'confirmar',
      { propuesta: ref },
      m.turno(2, { siClaroPara: ref }),
    );
    expect(r.tarjetas.map((t) => t.tipo)).toEqual(['cancelada']);
    expect(r.datos.nota).toBe(
      'Si te había pedido un mensaje para alguien o que lo avisaras, escribe ahora ese mensaje y di que lo mande la persona.',
    );
  });

  it('confirmar cancela solo esa: la otra sigue en la lista y vuelve para decirlo', async () => {
    const m = conCitas();
    await m.servicio.ejecutar(
      'preparar_cancelacion',
      { cita: 'c1' },
      m.turno(1),
    );
    m.reservas.cancelar.mockResolvedValue({ ok: true });
    m.reservas.reservadasJunto.mockResolvedValue([45]);
    m.perfil.proximasCitas.mockResolvedValue([parafina]);

    const r = await m.servicio.ejecutar(
      'confirmar',
      { propuesta: m.ctx.propuesta!.ref },
      m.turno(2, { siClaroPara: m.ctx.propuesta!.ref }),
    );

    expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
    expect(m.reservas.cancelar).toHaveBeenCalledWith(
      expect.objectContaining({ citaId: 44 }),
    );
    /* Solo sale de la lista la cancelada: la otra se puede cancelar luego. */
    expect(m.ctx.citas).toEqual([
      { ref: 'c2', id: 45, resumen: 'Tratamiento de parafina' },
    ]);
    expect(r.sigueReservada).toEqual({
      ref: 'c2',
      servicio: 'Tratamiento de parafina',
      dia: '2099-11-27',
      hora: '17:00',
    });
    expect(r.datos.sigue_reservada).toMatchObject({ ref: 'c2', hora: '17:00' });
    expect(r.datos.nota).toMatch(/sigue activa: NO se ha cancelado/);
    expect(r.resumen).toBe(
      'cita 44 cancelada · sigue la de Tratamiento de parafina (2099-11-27 17:00)',
    );
  });

  it('si no se puede mirar la otra, la cancelación sale igual', async () => {
    const m = conCitas();
    await m.servicio.ejecutar(
      'preparar_cancelacion',
      { cita: 'c1' },
      m.turno(1),
    );
    m.reservas.cancelar.mockResolvedValue({ ok: true });
    m.reservas.reservadasJunto.mockRejectedValue(new Error('sin conexión'));

    const r = await m.servicio.ejecutar(
      'confirmar',
      { propuesta: m.ctx.propuesta!.ref },
      m.turno(2, { siClaroPara: m.ctx.propuesta!.ref }),
    );

    expect(r.datos.ok).toBe(true);
    expect(r.sigueReservada).toBeNull();
    expect(r.resumen).toBe('cita 44 cancelada');
  });
});

describe('HerramientasService · un Confirmar repetido', () => {
  it('la nota dice que ya se hizo y no se repite', async () => {
    const { servicio, ctx, turno } = montar();
    const hecha = (prueba: boolean) => {
      ctx.propuesta = null;
      ctx.ultimaEjecutada = {
        ref: 'p4',
        tipo: 'RESERVA',
        turno: 2,
        tarjeta: {
          tipo: 'confirmada',
          citas: [],
          sede: 'Estudio Aura',
          direccion: null,
          fecha: 'viernes 27 de noviembre',
          total: '25 €',
          pago: 'Pagas en el local',
          recordatorio: null,
          prueba,
          avisos: [],
        },
      };
    };
    hecha(false);
    const real = await servicio.ejecutar(
      'confirmar',
      { propuesta: 'p4' },
      turno(3),
    );
    expect(real.datos.ya_hecha).toBe(true);
    expect(real.datos.nota).toBe(
      'Ya se hizo en un mensaje anterior y no se ha repetido. Díselo en una frase.',
    );
  });
});

describe('HerramientasService · el botón de sus reservas no promete un cambio', () => {
  it('«Cambiar cita a las 12» se cambia por el texto de siempre (es y en)', async () => {
    const { servicio, turno } = montar();
    const es = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'mis_reservas', texto_boton: 'Cambiar cita a las 12' },
      turno(1),
    );
    expect(es.tarjetas[0]).toMatchObject({
      tipo: 'accion',
      texto: 'Ver mis reservas',
    });
    expect(es.resumen).toBe(
      'abrir mis_reservas (sin el texto «Cambiar cita a las 12»)',
    );

    const en = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'mis_reservas', texto_boton: 'Reschedule to 12:00' },
      turno(1, { idioma: 'en' }),
    );
    expect(en.tarjetas[0]).toMatchObject({ texto: 'See my bookings' });
  });

  it('un texto que no promete nada, o un cambio en el perfil, se queda', async () => {
    const { servicio, turno } = montar();
    const reservas = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'mis_reservas', texto_boton: 'Ver mi cita del viernes' },
      turno(1),
    );
    expect(reservas.tarjetas[0]).toMatchObject({
      texto: 'Ver mi cita del viernes',
    });
    const perfil = await servicio.ejecutar(
      'abrir_en_app',
      { pantalla: 'perfil', texto_boton: 'Cambiar mi foto' },
      turno(1),
    );
    expect(perfil.tarjetas[0]).toMatchObject({ texto: 'Cambiar mi foto' });
  });
});

describe('HerramientasService · buscar_servicios: lo que no hay y lo que no salió antes', () => {
  const opcion = {
    sedeId: 6,
    sede: 'Demo Playa',
    empresa: 'Bookmy Free Demo',
    direccion: 'Avenida Antonio Machado 20, Benalmadena',
    ciudad: 'Benalmadena',
    enCiudad: false,
    distanciaKm: null,
    imagen: null,
    valoracion: null,
    servicioId: 191,
    servicio: 'Corte de pelo',
    descripcion: null,
    categoria: null,
    tarifa: { importe: 18, duracion: 30, moneda: 'EUR' },
    variasTarifas: false,
  };
  const vacia = {
    opciones: [],
    sedesPorNombre: [],
    ciudadSinResultados: false,
  };
  const categorias = ['Barbería', 'Manicura', 'Peluquería'];

  it('sin resultados: lo que hay hoy en Bookmy y nada que no exista', async () => {
    const { servicio, catalogo, turno } = montar();
    catalogo.buscarServicios.mockResolvedValue(vacia);
    const t = turno(1, { categorias, busquedasVacias: [] });

    const r = await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'peluquería canina' },
      t,
    );

    expect(r.datos.nota).toMatch(
      /todavía no hay «peluquería canina» en Bookmy \(no «en este momento»\)/,
    );
    expect(r.datos.nota).toMatch(
      /Lo que hay hoy son estas categorías: Barbería, Manicura, Peluquería\./,
    );
    expect(r.datos.nota).toMatch(/ni «algo para tu mascota»/);
    expect(t.busquedasVacias).toEqual(['peluquería canina']);

    const otra = await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'veterinario' },
      t,
    );
    expect(otra.datos.nota).toMatch(
      /Antes, en esta misma respuesta, tampoco salió nada con «peluquería canina»\./,
    );
    /* Lo que pidió primero es lo que no hay. */
    expect(otra.datos.nota).toMatch(
      /todavía no hay «peluquería canina» en Bookmy/,
    );
  });

  it('con resultados después de una búsqueda vacía, la nota pide decir antes que lo pedido no está', async () => {
    const { servicio, catalogo, turno } = montar();
    const t = turno(1, { categorias, busquedasVacias: [] });
    catalogo.buscarServicios.mockResolvedValueOnce(vacia);
    await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'peluquería canina' },
      t,
    );
    catalogo.buscarServicios.mockResolvedValueOnce({
      ...vacia,
      opciones: [opcion],
    });

    const r = await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'peluquería' },
      t,
    );

    expect(r.datos.nota).toMatch(
      /^En esta misma respuesta, «peluquería canina» no dio ningún resultado: estas opciones son de «peluquería»\. Si no son lo que pidió, empieza diciéndole con claridad que no hay «peluquería canina» en Bookmy/,
    );
  });

  it('un negocio nombrado: su teléfono, horario y dirección con ver_sede, y sin en_la_ciudad_pedida', async () => {
    const { servicio, catalogo, turno } = montar();
    catalogo.buscarServicios.mockResolvedValue({
      opciones: [opcion],
      sedesPorNombre: [
        {
          sedeId: 6,
          sede: 'Demo Playa',
          empresa: 'Bookmy Free Demo',
          direccion: null,
        },
      ],
      ciudadSinResultados: false,
      negocioNombrado: { servicio: null },
    });

    const r = await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'Demo Playa', ciudad: 'Demo Playa' },
      turno(1),
    );

    expect(r.datos.nota).toMatch(
      /Si pregunta su teléfono, su horario o su dirección, llama a ver_sede con su sede_id y contesta con lo que devuelva/,
    );
    const [primera] = r.datos.opciones as Array<Record<string, unknown>>;
    expect(primera).not.toHaveProperty('en_la_ciudad_pedida');

    /* Sin negocio nombrado y con ciudad, sí va. */
    catalogo.buscarServicios.mockResolvedValue({
      ...vacia,
      opciones: [opcion],
    });
    const conCiudad = await servicio.ejecutar(
      'buscar_servicios',
      { texto: 'corte de pelo', ciudad: 'Málaga' },
      turno(1),
    );
    expect(
      (conCiudad.datos.opciones as Array<Record<string, unknown>>)[0],
    ).toHaveProperty('en_la_ciudad_pedida', false);
  });
});
