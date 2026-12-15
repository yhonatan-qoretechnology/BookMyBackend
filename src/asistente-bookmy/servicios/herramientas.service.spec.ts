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
  const agenda = { buscarHuecos: jest.fn() };
  const reservas = { reservar: jest.fn(), cancelar: jest.fn() };
  const servicio = new HerramientasService({} as any, {} as any, {} as any, agenda as any, reservas as any);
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
  return { servicio, agenda, reservas, ctx, turno, guardarContexto };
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
    expect(guardarContexto).toHaveBeenCalledTimes(1);
    expect(guardadaAlReservar).toBeNull();
    expect(guardarContexto.mock.invocationCallOrder[0]).toBeLessThan(
      reservas.reservar.mock.invocationCallOrder[0],
    );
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

    expect(r.datos.error).toMatch(/No hay ninguna propuesta pendiente/);
    expect(reservas.reservar).toHaveBeenCalledTimes(1);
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
    expect(otra.datos.error).toBeDefined();
  });
});

describe('HerramientasService · abrir_en_app', () => {
  it('la reserva en la app necesita sede y servicio', async () => {
    const { servicio, turno } = montar();
    expect((await servicio.ejecutar('abrir_en_app', { pantalla: 'reserva' }, turno(1))).datos.error).toBeDefined();
    const r = await servicio.ejecutar('abrir_en_app', { pantalla: 'reserva', sede_id: 3, servicio_id: '1', hora: '16:30', fecha: '2099-11-27' }, turno(1));
    expect(r.tarjetas[0]).toEqual({
      tipo: 'accion',
      texto: 'Terminar la reserva en la app',
      pantalla: 'reserva',
      params: { sedeId: 3, servicioId: 1, fecha: '2099-11-27', hora: '16:30' },
    });
  });

  it('una pantalla desconocida es un error, no un botón roto', async () => {
    const { servicio, turno } = montar();
    expect((await servicio.ejecutar('abrir_en_app', { pantalla: 'admin' }, turno(1))).tarjetas).toEqual([]);
  });
});
