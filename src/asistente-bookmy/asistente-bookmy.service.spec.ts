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

import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import {
  AsistenteBookmyService,
  ordenarTarjetas,
  PRESUPUESTO_TURNO_MS,
  TEXTO_SOLO_CLIENTES,
  TEXTO_TURNO_OCUPADO,
} from './asistente-bookmy.service';
import {
  TEXTO_SIN_MODELO,
  TEXTO_TOPE_USUARIO,
  textoTurnoLargo,
} from './asistente-bookmy.prompt';
import { contextoVacio, leerContexto } from './logica/memoria';
import {
  PerfilCliente,
  Tarjeta,
  TramoGuardado,
} from './asistente-bookmy.tipos';
import { AuthenticatedUser } from '../auth/types/authenticated-user.interface';
import { ChatAsistenteDto } from './dto/chat-asistente.dto';
import { LlmChatResult } from '../assistant/providers/llm-provider.interface';
import {
  HerramientasService,
  TurnoHerramientas,
} from './servicios/herramientas.service';
import { ReservasAsistenteService } from './servicios/reservas.service';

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

/** La conversación tal como estaría guardada en la base de datos. */
interface FilaConversacion {
  id: string;
  turnos: number;
  contexto: unknown;
  reservas: number;
  abierta: boolean;
}

interface FiltroConversacion {
  id?: string;
  turnos?: number;
  abierta?: boolean;
}

interface CambiosConversacion {
  turnos?: number;
  contexto?: unknown;
  abierta?: boolean;
  reservas?: { increment: number };
}

interface MensajeGuardado {
  rol: string;
  texto: string | null;
  tarjetas?: unknown;
  error?: boolean;
  tokensEntrada?: number | null;
}

/** El JSON sale y entra copiado, como de la base de datos. */
const copia = <T>(valor: T): T => JSON.parse(JSON.stringify(valor)) as T;

/** Como las de Prisma: la operación corre al esperarla o en $transaction. */
function perezosa<T>(operacion: () => T): PromiseLike<T> {
  return {
    then: (bien, mal) => Promise.resolve().then(operacion).then(bien, mal),
  };
}

function montar(
  opciones: {
    contexto?: unknown;
    turnos?: number;
    configActiva?: boolean;
    preferencia?: boolean;
    mensajesHoy?: number;
    categorias?: string[];
  } = {},
) {
  const creados: any[] = [];
  /* Sin contexto no hay conversación abierta: el chat crea una. */
  const fila: FilaConversacion = {
    id: 'conv-1',
    turnos: opciones.turnos ?? 1,
    contexto: copia(opciones.contexto ?? contextoVacio()),
    reservas: 0,
    abierta: opciones.contexto !== undefined,
  };
  const prisma = {
    asistenteConversacion: {
      findFirst: jest.fn(() =>
        perezosa(() =>
          fila.abierta
            ? {
                id: fila.id,
                turnos: fila.turnos,
                contexto: copia(fila.contexto),
                mensajes: [{ id: 1 }],
              }
            : null,
        ),
      ),
      /* Solo cambia la fila si encaja con el filtro: así se comporta el
         cerrojo optimista sobre `turnos`. */
      updateMany: jest.fn(
        (q: { where: FiltroConversacion; data: CambiosConversacion }) =>
          perezosa(() => {
            const { where, data } = q;
            const encaja =
              (where.id === undefined || where.id === fila.id) &&
              (where.turnos === undefined || where.turnos === fila.turnos) &&
              (where.abierta === undefined || where.abierta === fila.abierta);
            if (!encaja) return { count: 0 };
            if (data.turnos !== undefined) fila.turnos = data.turnos;
            if (data.contexto !== undefined) {
              fila.contexto = copia(data.contexto);
            }
            if (data.abierta !== undefined) fila.abierta = data.abierta;
            if (data.reservas) fila.reservas += data.reservas.increment;
            return { count: 1 };
          }),
      ),
      create: jest.fn((q: { data: { contexto: unknown } }) =>
        perezosa(() => {
          fila.turnos = 0;
          fila.contexto = copia(q.data.contexto);
          fila.abierta = true;
          return { id: fila.id, turnos: 0, contexto: copia(fila.contexto) };
        }),
      ),
    },
    asistenteMensaje: {
      create: jest.fn((q: { data: MensajeGuardado }) =>
        perezosa(() => {
          creados.push(q.data);
          return {
            id: creados.length + 10,
            rol: q.data.rol,
            texto: q.data.texto,
            tarjetas: q.data.tarjetas ?? null,
            createdAt: new Date(),
          };
        }),
      ),
      count: jest.fn().mockResolvedValue(opciones.mensajesHoy ?? 1),
      findMany: jest.fn().mockResolvedValue([]),
    },
    categoryTranslation: {
      findMany: jest
        .fn()
        .mockResolvedValue(
          (opciones.categorias ?? []).map((name) => ({ name })),
        ),
    },
    $transaction: jest.fn((ops: PromiseLike<unknown>[]) => Promise.all(ops)),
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
  return {
    servicio,
    prisma,
    config,
    perfilService,
    herramientas,
    anthropic,
    openai,
    creados,
    fila,
  };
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

describe('AsistenteBookmyService · un turno a la vez', () => {
  const tramo: TramoGuardado = {
    servicioId: 1,
    servicio: 'Manicura semipermanente',
    profesionalId: 10,
    profesional: 'Andrea',
    inicio: '2099-11-27T15:30:00.000Z',
    fin: '2099-11-27T16:30:00.000Z',
    duracion: 60,
    importe: 25,
    moneda: 'EUR',
  };
  const confirmar: ChatAsistenteDto = {
    texto: 'Confirmar',
    conversacionId: 'conv-1',
    accion: { tipo: 'confirmar', ref: 'p4' },
  };
  const final = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });

  /** Conversación con la propuesta p4 enseñada en el turno 3. */
  function conPropuesta() {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.propuesta = {
      ref: 'p4',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00.000Z',
      tramos: [tramo],
      sedeId: 3,
      sede: 'Estudio Aura',
      dia: '2099-11-27',
      hora: '16:30',
    };
    const m = montar({ contexto: ctx, turnos: 3 });
    /* Las herramientas de verdad, con la agenda de mentira. */
    const reservas = { reservar: jest.fn(), cancelar: jest.fn() };
    reservas.reservar.mockResolvedValue({
      creadas: [{ id: 501, tramo }],
      fallidas: [],
      recordatorio: null,
    });
    const nada = {} as never;
    const reales = new HerramientasService(
      nada,
      nada,
      nada,
      nada,
      reservas as unknown as ReservasAsistenteService,
    );
    m.herramientas.ejecutar.mockImplementation(
      (nombre: string, args: Record<string, unknown>, t: TurnoHerramientas) =>
        reales.ejecutar(nombre, args, t),
    );
    m.anthropic.chat.mockResolvedValue(final('¡Hecho! Te esperamos.'));
    return { ...m, reservas };
  }

  /** Deja correr las promesas pendientes hasta que se cumpla la condición. */
  async function hasta(condicion: () => boolean) {
    while (!condicion()) await new Promise((r) => setImmediate(r));
  }

  it('dos Confirmar a la vez: una sola cita y un 409', async () => {
    const { servicio, reservas, fila } = conPropuesta();

    const [a, b] = await Promise.allSettled([
      servicio.chat(CLIENTE, confirmar),
      servicio.chat(CLIENTE, confirmar),
    ]);

    const hechas = [a, b].filter((r) => r.status === 'fulfilled');
    const rechazos = [a, b].flatMap((r) =>
      r.status === 'rejected' ? [r.reason as unknown] : [],
    );
    expect(hechas).toHaveLength(1);
    expect(rechazos).toHaveLength(1);
    expect(rechazos[0]).toBeInstanceOf(ConflictException);
    expect((rechazos[0] as ConflictException).message).toBe(
      TEXTO_TURNO_OCUPADO,
    );
    expect(reservas.reservar).toHaveBeenCalledTimes(1);
    expect(fila.reservas).toBe(1);
    expect(fila.turnos).toBe(4);
  });

  it('un mensaje que llega mientras se responde el anterior recibe 409', async () => {
    const { servicio, anthropic, creados, fila } = conPropuesta();
    let responder: (r: LlmChatResult) => void = () => undefined;
    anthropic.chat.mockImplementationOnce(
      () =>
        new Promise<LlmChatResult>((r) => {
          responder = r;
        }),
    );

    const primero = servicio.chat(CLIENTE, { texto: 'Hola', conversacionId: 'conv-1' });
    await hasta(() => anthropic.chat.mock.calls.length === 1);
    const guardadosAntes = creados.length;

    await expect(
      servicio.chat(CLIENTE, { texto: '¿Sigues?', conversacionId: 'conv-1' }),
    ).rejects.toThrow(TEXTO_TURNO_OCUPADO);
    expect(creados).toHaveLength(guardadosAntes);
    expect(anthropic.chat).toHaveBeenCalledTimes(1);

    responder(final('¡Hola, Lucía!'));
    await primero;
    expect(fila.turnos).toBe(4);
    expect(leerContexto(fila.contexto).enCurso).toBeNull();

    /* Acabado el turno, el siguiente mensaje entra. */
    await servicio.chat(CLIENTE, { texto: '¿Sigues?', conversacionId: 'conv-1' });
    expect(fila.turnos).toBe(5);
  });

  it('confirmar otra vez después de reservar no reserva de nuevo', async () => {
    const { servicio, reservas, anthropic } = conPropuesta();
    await servicio.chat(CLIENTE, confirmar);

    /* El segundo toque ya no encuentra la propuesta: el modelo lo intenta
       con la herramienta y la herramienta lo rechaza. */
    anthropic.chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 't1',
            type: 'function',
            function: { name: 'confirmar', arguments: '{"propuesta":"p4"}' },
          },
        ],
        finishReason: 'tool_calls',
        model: 'claude',
      })
      .mockResolvedValueOnce(final('Esa reserva ya está hecha.'));
    const r = await servicio.chat(CLIENTE, confirmar);

    expect(reservas.reservar).toHaveBeenCalledTimes(1);
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).not.toContain('confirmada');
  });

  it('si la base de datos cae justo después de reservar, la propuesta ya está gastada', async () => {
    const { servicio, reservas, prisma, fila } = conPropuesta();
    const actualizar =
      prisma.asistenteConversacion.updateMany.getMockImplementation()!;
    const cerrar = prisma.$transaction.getMockImplementation()!;
    const caida = () =>
      perezosa((): never => {
        throw new Error('sin conexión');
      });
    /* La cita se crea y, justo después, no se puede escribir nada más:
       ni el cierre del turno ni soltarlo. */
    reservas.reservar.mockImplementationOnce(() => {
      prisma.asistenteConversacion.updateMany.mockImplementation(caida);
      prisma.$transaction.mockImplementation(() =>
        Promise.reject(new Error('sin conexión')),
      );
      return Promise.resolve({
        creadas: [{ id: 501, tramo }],
        fallidas: [],
        recordatorio: null,
      });
    });

    await expect(servicio.chat(CLIENTE, confirmar)).rejects.toThrow(
      'sin conexión',
    );
    const guardado = leerContexto(fila.contexto);
    expect(guardado.propuesta).toBeNull();
    expect(guardado.enCurso).not.toBeNull();

    /* Vuelve la base de datos. Mientras dura la marca, 409; cuando
       caduca, el mismo Confirmar ya no reserva. */
    prisma.asistenteConversacion.updateMany.mockImplementation(actualizar);
    prisma.$transaction.mockImplementation(cerrar);
    await expect(servicio.chat(CLIENTE, confirmar)).rejects.toBeInstanceOf(
      ConflictException,
    );
    fila.contexto = copia({
      ...guardado,
      enCurso: { turno: fila.turnos, hasta: '2000-01-01T00:00:00.000Z' },
    });
    await servicio.chat(CLIENTE, confirmar);
    expect(reservas.reservar).toHaveBeenCalledTimes(1);
  });

  it('si el turno falla a mitad, la conversación no se queda bloqueada', async () => {
    const ctx = contextoVacio();
    const { servicio, perfilService, anthropic, fila } = montar({
      contexto: ctx,
      turnos: 3,
    });
    perfilService.calcularPerfil.mockRejectedValueOnce(new Error('caída'));
    anthropic.chat.mockResolvedValue(final('Hola'));

    await expect(
      servicio.chat(CLIENTE, { texto: 'Hola', conversacionId: 'conv-1' }),
    ).rejects.toThrow('caída');
    expect(leerContexto(fila.contexto).enCurso).toBeNull();

    await servicio.chat(CLIENTE, { texto: 'Hola', conversacionId: 'conv-1' });
    expect(fila.turnos).toBe(5);
  });

  it('una marca caducada (el proceso murió a mitad) no bloquea', async () => {
    const ctx = contextoVacio();
    ctx.enCurso = { turno: 3, hasta: '2000-01-01T00:00:00.000Z' };
    const { servicio, anthropic, fila } = montar({ contexto: ctx, turnos: 3 });
    anthropic.chat.mockResolvedValue(final('Hola'));

    await servicio.chat(CLIENTE, { texto: 'Hola', conversacionId: 'conv-1' });

    expect(fila.turnos).toBe(4);
    expect(leerContexto(fila.contexto).enCurso).toBeNull();
  });
});

describe('AsistenteBookmyService · tiempo del turno', () => {
  let reloj = 0;
  beforeEach(() => {
    reloj = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => reloj);
  });
  afterEach(() => jest.restoreAllMocks());

  const buscar: LlmChatResult = {
    content: null,
    toolCalls: [
      {
        id: 't1',
        type: 'function',
        function: { name: 'buscar_huecos', arguments: '{"sede_id":3}' },
      },
    ],
    finishReason: 'tool_calls',
    model: 'claude',
  };

  it('pasados 45 s no empieza otra llamada al modelo y devuelve lo que ya tiene', async () => {
    const { servicio, herramientas, anthropic, creados } = montar({
      contexto: contextoVacio(),
    });
    anthropic.chat.mockImplementation(() => {
      reloj += PRESUPUESTO_TURNO_MS + 1_000;
      return Promise.resolve(buscar);
    });
    herramientas.ejecutar.mockResolvedValue({
      datos: {},
      tarjetas: [tarjetaHuecos],
      resumen: 'huecos',
    });

    const r = await servicio.chat(CLIENTE, {
      texto: '¿Hay hueco el viernes?',
      conversacionId: 'conv-1',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(1);
    expect(r.mensaje.texto).toBe(textoTurnoLargo('es'));
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toContain('huecos');
    expect(creados).toContainEqual(
      expect.objectContaining({ rol: 'assistant', error: false }),
    );
  });

  it('si la reserva del botón tarda, la tarjeta confirmada no se pierde', async () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil, idioma: 'en' };
    ctx.etiquetaClienteMostrada = true;
    ctx.propuesta = {
      ref: 'p4',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00Z',
    };
    const { servicio, herramientas, anthropic, fila } = montar({
      contexto: ctx,
      turnos: 3,
    });
    herramientas.ejecutar.mockImplementation(() => {
      reloj += PRESUPUESTO_TURNO_MS + 1_000;
      return Promise.resolve({
        datos: { ok: true },
        tarjetas: [{ tipo: 'confirmada' }],
        resumen: 'reserva 501',
        citasCreadas: 1,
      });
    });

    const r = await servicio.chat(CLIENTE, {
      texto: 'Confirm',
      conversacionId: 'conv-1',
      accion: { tipo: 'confirmar', ref: 'p4' },
    });

    expect(anthropic.chat).not.toHaveBeenCalled();
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['confirmada']);
    expect(r.mensaje.texto).toBe(textoTurnoLargo('en'));
    expect(fila.reservas).toBe(1);
  });
});

describe('AsistenteBookmyService · categorías en las instrucciones', () => {
  afterEach(() => jest.restoreAllMocks());
  const hola: ChatAsistenteDto = { texto: 'Hola', conversacionId: 'conv-1' };
  /* Lo que recibió el modelo como primer mensaje de sistema. */
  const primerSistema = (llamada: unknown) =>
    (llamada as [Array<{ content: string }>])[0][0].content;

  it('van al final de las instrucciones y se leen una vez cada 10 minutos', async () => {
    let reloj = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => reloj);
    const { servicio, prisma, anthropic } = montar({
      contexto: contextoVacio(),
      categorias: ['Veterinaria y mascotas', 'Remodelación y reformas'],
    });
    anthropic.chat.mockResolvedValue({
      content: 'Hola',
      finishReason: 'stop',
      model: 'claude',
    });

    await servicio.chat(CLIENTE, hola);
    await servicio.chat(CLIENTE, hola);
    expect(prisma.categoryTranslation.findMany).toHaveBeenCalledTimes(1);
    expect(primerSistema(anthropic.chat.mock.calls[1])).toMatch(
      /CATEGORÍAS QUE HAY HOY EN BOOKMY\nVeterinaria y mascotas, Remodelación y reformas\.$/,
    );

    reloj += 10 * 60_000 + 1;
    await servicio.chat(CLIENTE, hola);
    expect(prisma.categoryTranslation.findMany).toHaveBeenCalledTimes(2);
  });

  it('si no se pueden leer, el chat sigue sin ellas', async () => {
    const { servicio, prisma, anthropic } = montar({
      contexto: contextoVacio(),
    });
    prisma.categoryTranslation.findMany.mockRejectedValue(
      new Error('sin conexión'),
    );
    anthropic.chat.mockResolvedValue({
      content: 'Hola',
      finishReason: 'stop',
      model: 'claude',
    });

    const r = await servicio.chat(CLIENTE, hola);

    expect(r.mensaje.texto).toBe('Hola');
    expect(primerSistema(anthropic.chat.mock.calls[0])).not.toMatch(
      /CATEGORÍAS QUE HAY HOY/,
    );
  });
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
