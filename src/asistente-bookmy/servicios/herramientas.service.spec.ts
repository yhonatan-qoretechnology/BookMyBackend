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
    sede: { findFirst: jest.fn().mockResolvedValue({ id: 3 }) },
    serviceSedeProfesional: {
      findMany: jest.fn().mockResolvedValue([{ profesionalId: 10 }]),
    },
    price: {
      findFirst: jest.fn().mockResolvedValue({ amount: 25, duration: 60 }),
    },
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
