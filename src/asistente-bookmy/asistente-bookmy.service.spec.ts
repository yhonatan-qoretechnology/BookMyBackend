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

import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import {
  AsistenteBookmyService,
  ordenarTarjetas,
  TEXTO_SOLO_CLIENTES,
} from './asistente-bookmy.service';
import {
  TEXTO_SIN_MODELO,
  TEXTO_TOPE_USUARIO,
} from './asistente-bookmy.prompt';
import { contextoVacio } from './logica/memoria';
import { PerfilCliente, Tarjeta } from './asistente-bookmy.tipos';
import { AuthenticatedUser } from '../auth/types/authenticated-user.interface';
import { ChatAsistenteDto } from './dto/chat-asistente.dto';

const CLIENTE = { userId: 7, email: 'lucia@ejemplo.es', role: Role.CLIENT };
const SUPERADMIN = { userId: 1, email: 'admin@bookmy.es', role: Role.SUPER_ADMIN };

const perfil: PerfilCliente = {
  nombre: 'Lucía',
  idioma: 'es',
  visitas: 14,
  ultimaVisita: { servicioId: 1, servicio: 'Manicura semipermanente', sedeId: 3, sede: 'Estudio Aura', profesional: 'Andrea', dia: '2026-11-02' },
  servicioHabitual: { id: 1, nombre: 'Manicura semipermanente' },
  profesionalHabitual: { id: 10, nombre: 'Andrea', sedeId: 3 },
  serviciosQueLeEncantaron: [2],
  ciudad: 'Málaga',
  lat: null,
  lng: null,
  zona: 'Europe/Madrid',
  calculadoEn: new Date().toISOString(),
};

function montar(
  opciones: {
    contexto?: unknown;
    turnos?: number;
    configActiva?: boolean;
    preferencia?: boolean;
    mensajesHoy?: number;
  } = {},
) {
  const creados: any[] = [];
  const prisma = {
    asistenteConversacion: {
      findFirst: jest.fn().mockResolvedValue(
        opciones.contexto !== undefined
          ? { id: 'conv-1', turnos: opciones.turnos ?? 1, contexto: opciones.contexto, mensajes: [{ id: 1 }] }
          : null,
      ),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      create: jest.fn().mockResolvedValue({ id: 'conv-1', turnos: 0, contexto: contextoVacio() }),
      update: jest.fn().mockResolvedValue({}),
    },
    asistenteMensaje: {
      create: jest.fn().mockImplementation(async ({ data }: any) => {
        creados.push(data);
        return { id: creados.length + 10, rol: data.rol, texto: data.texto, tarjetas: data.tarjetas ?? null, createdAt: new Date() };
      }),
      count: jest.fn().mockResolvedValue(opciones.mensajesHoy ?? 1),
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest.fn().mockImplementation((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const config = {
    obtener: jest.fn().mockResolvedValue({
      activo: opciones.configActiva ?? true,
      nombre: 'Asistente Bookmy',
      indicaciones: null,
      topeUsuarioDia: 80,
      topeDiario: 5000,
      modelo: null,
    }),
    preferencia: jest.fn().mockResolvedValue(opciones.preferencia ?? true),
    guardarPreferencia: jest.fn().mockResolvedValue(undefined),
    estadoPara: jest.fn().mockResolvedValue({ motivo: null }),
    estadoSoloClientes: jest.fn().mockResolvedValue({ motivo: 'solo_clientes' }),
    proveedor: jest.fn().mockReturnValue({ nombre: 'anthropic', modelo: 'claude', claveConfigurada: true }),
    modeloElegido: jest.fn().mockReturnValue(undefined),
  };
  const perfilService = { calcularPerfil: jest.fn().mockResolvedValue({ ...perfil }) };
  const herramientas = { ejecutar: jest.fn() };
  const anthropic = { chat: jest.fn() };
  const openai = { chat: jest.fn() };
  const servicio = new AsistenteBookmyService(
    prisma as any,
    config as any,
    perfilService as any,
    herramientas as any,
    anthropic as any,
    openai as any,
  );
  return { servicio, prisma, config, herramientas, anthropic, openai, creados };
}

const tarjetaHuecos: Tarjeta = {
  tipo: 'huecos',
  titulo: 'viernes 27 de noviembre',
  fecha: 'el viernes 27',
  sede: 'Estudio Aura',
  servicio: 'Manicura semipermanente',
  huecos: [{ ref: 'h1', hora: '16:30', profesional: 'Andrea', texto: '16:30 con Andrea' }],
};

describe('AsistenteBookmyService.chat', () => {
  it('encadena modelo → herramienta → modelo y devuelve el texto limpio con sus tarjetas', async () => {
    const { servicio, herramientas, anthropic, creados } = montar();
    anthropic.chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 't1', type: 'function', function: { name: 'buscar_huecos', arguments: '{"sede_id":3,"servicio_id":1}' } }],
        finishReason: 'tool_calls',
        model: 'claude',
        usage: { entrada: 1200, salida: 40 },
      })
      .mockResolvedValueOnce({
        content: '¡Hola, **Lucía**! El viernes tengo libre a las 16:30 con Andrea. ¿Te va bien?',
        finishReason: 'stop',
        model: 'claude',
        usage: { entrada: 1400, salida: 30 },
      });
    herramientas.ejecutar.mockResolvedValue({ datos: { huecos: [] }, tarjetas: [tarjetaHuecos], resumen: 'huecos' });

    const r = await servicio.chat(CLIENTE as any, { texto: '¿Tenéis hueco para manicura el viernes?' } as any);

    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    expect(herramientas.ejecutar).toHaveBeenCalledWith('buscar_huecos', { sede_id: 3, servicio_id: 1 }, expect.anything());
    expect(r.mensaje.texto).toBe('¡Hola, Lucía! El viernes tengo libre a las 16:30 con Andrea. ¿Te va bien?');
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['cliente', 'huecos']);
    expect((r.mensaje.tarjetas[0] as any).texto).toBe('Cliente habitual · 14 visitas');
    expect(r.modoPrueba).toBe(false);

    const guardado = creados.find((m) => m.rol === 'assistant');
    expect(guardado.tokensEntrada).toBe(2600);
    expect(guardado.error).toBe(false);

    /* El segundo viaje al modelo lleva la llamada y su resultado. */
    const segundo = anthropic.chat.mock.calls[1][0];
    expect(segundo.map((m: any) => m.role)).toEqual(['system', 'system', 'user', 'assistant', 'tool']);
    expect(anthropic.chat.mock.calls[0][3]).toEqual({ modelo: undefined, maxTokens: 700, cachearPrompt: true });
  });

  it('el botón Confirmar ejecuta la reserva antes de preguntar al modelo', async () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.propuesta = { ref: 'p4', tipo: 'RESERVA', turno: 3, expiraEn: '2099-01-01T00:00:00Z' };
    const { servicio, herramientas, anthropic } = montar({ contexto: ctx, turnos: 3 });
    const orden: string[] = [];
    herramientas.ejecutar.mockImplementation(async (nombre: string, _args: unknown, turno: any) => {
      orden.push(`herramienta:${nombre}:${turno.confirmadaConBoton}`);
      return { datos: { ok: true }, tarjetas: [{ tipo: 'confirmada' }], resumen: 'ok', citasCreadas: 1 };
    });
    anthropic.chat.mockImplementation(async (mensajes: any[]) => {
      orden.push(`modelo:${mensajes[mensajes.length - 1].role}`);
      return { content: '¡Listo! Te esperamos el viernes.', finishReason: 'stop', model: 'claude' };
    });

    const r = await servicio.chat(CLIENTE as any, {
      texto: 'Confirmo',
      conversacionId: 'conv-1',
      accion: { tipo: 'confirmar', ref: 'p4' },
    } as any);

    expect(orden).toEqual(['herramienta:confirmar:p4', 'modelo:tool']);
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['confirmada']);
  });

  it('si el modelo falla, contesta con el texto de reserva y lo marca como error', async () => {
    const { servicio, anthropic, creados } = montar();
    anthropic.chat.mockRejectedValue(new Error('timeout'));
    const r = await servicio.chat(CLIENTE as any, { texto: 'Hola' } as any);
    expect(r.mensaje.texto).toBe(TEXTO_SIN_MODELO);
    expect(creados.find((m) => m.rol === 'assistant').error).toBe(true);
  });

  it('apagado para la plataforma: el cliente no puede, el superadmin prueba igual', async () => {
    const apagado = montar({ configActiva: false });
    await expect(apagado.servicio.chat(CLIENTE as any, { texto: 'Hola' } as any)).rejects.toBeInstanceOf(ForbiddenException);

    const prueba = montar({ configActiva: false });
    prueba.anthropic.chat.mockResolvedValue({ content: 'Hola, ¿qué te apetece?', finishReason: 'stop', model: 'claude' });
    const r = await prueba.servicio.chat(SUPERADMIN as any, { texto: 'Hola' } as any);
    expect(r.modoPrueba).toBe(true);
    expect(r.restantesHoy).toBeNull();
  });

  it('pasado el tope diario del usuario no llama al modelo', async () => {
    const { servicio, anthropic } = montar({ mensajesHoy: 81 });
    const r = await servicio.chat(CLIENTE as any, { texto: 'Hola' } as any);
    expect(anthropic.chat).not.toHaveBeenCalled();
    expect(r.mensaje.texto).toMatch(/Mañana sigo contigo/);
    expect(r.restantesHoy).toBe(0);
  });
});

describe('AsistenteBookmyService · quién puede usarlo', () => {
  const NEGOCIOS = [Role.COMPANY_ADMIN, Role.BRANCH_ADMIN, Role.EMPLOYEE];
  const hola: ChatAsistenteDto = { texto: 'Hola' };

  it('el cliente: con el asistente apagado (plataforma o suyo) recibe 403', async () => {
    const apagado = montar({ configActiva: false });
    await expect(apagado.servicio.chat(CLIENTE, hola)).rejects.toThrow(
      'El asistente no está disponible ahora mismo.',
    );

    const sinActivar = montar({ preferencia: false });
    await expect(sinActivar.servicio.chat(CLIENTE, hola)).rejects.toThrow(
      /Tienes el asistente apagado/,
    );
    expect(sinActivar.anthropic.chat).not.toHaveBeenCalled();

    await apagado.servicio.estado(CLIENTE);
    expect(apagado.config.estadoPara).toHaveBeenCalledWith(CLIENTE.userId);
  });

  it('el superadmin prueba aunque esté apagado para todos y para él', async () => {
    const { servicio, config, anthropic } = montar({
      configActiva: false,
      preferencia: false,
    });
    anthropic.chat.mockResolvedValue({
      content: 'Hola, ¿qué buscas?',
      finishReason: 'stop',
      model: 'claude',
    });
    const r = await servicio.chat(SUPERADMIN, hola);
    expect(r.modoPrueba).toBe(true);
    expect(r.mensaje.texto).toBe('Hola, ¿qué buscas?');
    expect(config.preferencia).not.toHaveBeenCalled();
  });

  it('el superadmin también tiene el tope diario por usuario', async () => {
    const { servicio, anthropic, prisma } = montar({ mensajesHoy: 81 });
    const r = await servicio.chat(SUPERADMIN, hola);
    expect(anthropic.chat).not.toHaveBeenCalled();
    expect(r.mensaje.texto).toBe(TEXTO_TOPE_USUARIO);
    expect(r.modoPrueba).toBe(true);
    expect(r.restantesHoy).toBeNull();
    /* Solo se cuentan sus mensajes: el tope global es del canal APP. */
    expect(prisma.asistenteMensaje.count).toHaveBeenCalledTimes(1);
  });

  it.each(NEGOCIOS)(
    '%s: estado dice solo_clientes sin leer su preferencia',
    async (role) => {
      const { servicio, config } = montar();
      const sesion: AuthenticatedUser = {
        userId: 9,
        email: 'x@negocio.es',
        role,
      };
      const r = await servicio.estado(sesion);
      expect(r.motivo).toBe('solo_clientes');
      expect(config.estadoSoloClientes).toHaveBeenCalled();
      expect(config.estadoPara).not.toHaveBeenCalled();
      expect(config.preferencia).not.toHaveBeenCalled();
    },
  );

  it.each(NEGOCIOS)(
    '%s: 403 en preferencia, conversación, nueva y chat, sin tocar nada',
    async (role) => {
      const { servicio, prisma, config, anthropic, openai } = montar({
        contexto: contextoVacio(),
      });
      const sesion: AuthenticatedUser = {
        userId: 9,
        email: 'x@negocio.es',
        role,
      };

      const intentos: Array<() => Promise<unknown>> = [
        () => servicio.guardarPreferencia(sesion, true),
        () => servicio.conversacionActual(sesion),
        () => servicio.nuevaConversacion(sesion),
        () =>
          servicio.chat(sesion, { texto: 'Hola', conversacionId: 'conv-1' }),
      ];
      for (const intento of intentos) {
        const error = await intento().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ForbiddenException);
        expect((error as ForbiddenException).message).toBe(TEXTO_SOLO_CLIENTES);
      }

      expect(config.obtener).not.toHaveBeenCalled();
      expect(config.guardarPreferencia).not.toHaveBeenCalled();
      for (const tabla of [
        prisma.asistenteConversacion,
        prisma.asistenteMensaje,
      ]) {
        for (const fn of Object.values(tabla))
          expect(fn).not.toHaveBeenCalled();
      }
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(anthropic.chat).not.toHaveBeenCalled();
      expect(openai.chat).not.toHaveBeenCalled();
    },
  );
});

describe('ordenarTarjetas', () => {
  it('una por tipo, en orden, y sin el resumen de una propuesta ya confirmada', () => {
    const t = ordenarTarjetas([
      { tipo: 'resumen' } as any,
      { tipo: 'accion', texto: 'A' } as any,
      { tipo: 'huecos', titulo: 'viejo' } as any,
      { tipo: 'huecos', titulo: 'nuevo' } as any,
      { tipo: 'confirmada' } as any,
      { tipo: 'cliente' } as any,
      { tipo: 'accion', texto: 'B' } as any,
    ]);
    expect(t.map((x: any) => x.tipo)).toEqual(['cliente', 'huecos', 'confirmada', 'accion', 'accion']);
    expect((t[1] as any).titulo).toBe('nuevo');
  });
});
