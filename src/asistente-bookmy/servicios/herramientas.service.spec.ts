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
  const reservas = { reservar: jest.fn(), cancelar: jest.fn() };
  const catalogo = { verSede: jest.fn(), buscarServicios: jest.fn() };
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
    {} as any,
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

    const r = await servicio.ejecutar('confirmar', { propuesta: propuesta.ref }, turno(3));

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
    const r = await servicio.ejecutar('confirmar', { propuesta: 'p1' }, turno(2));
    expect(r.datos.error).toMatch(/ya tiene una cita/);
    expect(ctx.huecos).toEqual([]);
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
      turno(2),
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
      turno(2),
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
      turno(2),
    );

    expect(r.datos.error).toBeDefined();
    expect(reservas.reservar).not.toHaveBeenCalled();
  });

  it('confirmar otra vez la misma referencia no reserva de nuevo', async () => {
    const { servicio, reservas, ctx, turno } = montar();
    ctx.propuesta = propuesta();
    reservas.reservar.mockResolvedValue(hecha);
    await servicio.ejecutar('confirmar', { propuesta: 'p1' }, turno(2));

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
    await servicio.ejecutar('confirmar', { propuesta: 'p1' }, turno(2));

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

    await servicio.ejecutar('confirmar', { propuesta: 'c1' }, turno(2));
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

describe('HerramientasService · lo simulado se ve en el resumen', () => {
  it('una reserva en modo prueba queda como «reserva simulada (prueba)»', async () => {
    const { servicio, agenda, reservas, ctx, turno } = montar();
    agenda.buscarHuecos.mockResolvedValue(agendaOk(false));
    await servicio.ejecutar(
      'preparar_reserva',
      { hueco: 'h1' },
      turno(2, { modoPrueba: true }),
    );
    reservas.reservar.mockResolvedValue({
      creadas: [{ id: null, tramo: hueco.tramos[0] }],
      fallidas: [],
      recordatorio: null,
    });
    const r = await servicio.ejecutar(
      'confirmar',
      { propuesta: ctx.propuesta!.ref },
      turno(3, { modoPrueba: true }),
    );
    expect(r.resumen).toBe('reserva simulada (prueba)');
  });

  it('una cancelación en modo prueba queda como «cancelación simulada»', async () => {
    const cancelar = async (modoPrueba: boolean) => {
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
        turno(2, { modoPrueba }),
      );
      return r.resumen;
    };
    expect(await cancelar(true)).toBe(
      'cancelación simulada de la cita 44 (prueba)',
    );
    expect(await cancelar(false)).toBe('cita 44 cancelada');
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
