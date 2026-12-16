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
  const catalogo = { verSede: jest.fn() };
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
