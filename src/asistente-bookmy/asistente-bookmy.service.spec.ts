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

import { isDeepStrictEqual } from 'util';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import {
  AsistenteBookmyService,
  CONFIRMAR_REPETIDO,
  diaDeSusCitas,
  diasBuscados,
  diceQueNoSalio,
  enOtroIdioma,
  extrasPendientes,
  hechasEnMensajes,
  notaDeIdioma,
  notaDeIdiomaDelTurno,
  notaDeIdiomaDeToque,
  notaDeIdiomaSinClaro,
  ordenarTarjetas,
  PRESUPUESTO_TURNO_MS,
  respaldoDelTurno,
  TEXTO_SOLO_CLIENTES,
  TEXTO_TURNO_OCUPADO,
  textoApagado,
  textoDeCorte,
  textoSoloClientes,
  textoTurnoOcupado,
  yaDiceQueSigue,
} from './asistente-bookmy.service';
import {
  TEXTO_SIN_MODELO,
  TEXTO_TOPE_GLOBAL,
  textoCancelarTambien,
  textoConfirmarFallido,
  textoSigueReservada,
  textoSinModelo,
  textoTopeUsuario,
  textoTurnoLargo,
  textoYaHecha,
} from './asistente-bookmy.prompt';
import { AVISO_DE_LA_QUE_FALTA } from '../assistant/tema/mensaje-para-otro';
import { afirmacionSinRespaldo } from './logica/afirmaciones';
import { contextoVacio, leerContexto } from './logica/memoria';
import { fechaLarga, fechaRelativa, idiomaClaro } from './logica/formato';
import { diaEnZona, sumarDias } from './logica/tiempo';
import {
  esCortesiaSola,
  herramientaObligada,
  pideSoloConfirmar,
} from './logica/intencion';
import {
  ContextoConversacion,
  HuecoGuardado,
  PerfilCliente,
  Tarjeta,
  TarjetaCancelada,
  TarjetaConfirmada,
  TarjetaHuecos,
  TarjetaResumen,
  TramoGuardado,
  TurnoEnCurso,
} from './asistente-bookmy.tipos';
import { AuthenticatedUser } from '../auth/types/authenticated-user.interface';
import { ChatAsistenteDto } from './dto/chat-asistente.dto';
import {
  LlmChatResult,
  LlmOpcionesChat,
} from '../assistant/providers/llm-provider.interface';
import { AgendaAsistenteService } from './servicios/agenda.service';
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
  /** como en jsonb: el contexto guardado tiene que ser igual a este */
  contexto?: { equals: unknown };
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

/** Igual, pero no corre hasta que se cumpla `abrir`. */
function retenida<T>(abrir: Promise<void>, operacion: () => T): PromiseLike<T> {
  return {
    then: (bien, mal) => abrir.then(operacion).then(bien, mal),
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
    /** user_data.idioma de la cuenta */
    idiomaCuenta?: string;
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
  /* Si se pone, el siguiente reclamo de turno espera a que se abra. */
  let puerta: Promise<void> | null = null;
  /* Como en la base de datos: cada campo del filtro tiene que coincidir. */
  const encaja = (where: FiltroConversacion) =>
    (where.id === undefined || where.id === fila.id) &&
    (where.turnos === undefined || where.turnos === fila.turnos) &&
    (where.abierta === undefined || where.abierta === fila.abierta) &&
    (where.contexto === undefined ||
      isDeepStrictEqual(where.contexto.equals, fila.contexto));
  const prisma = {
    asistenteConversacion: {
      findFirst: jest.fn((q: { where: FiltroConversacion }) =>
        perezosa(() =>
          encaja(q.where)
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
         cerrojo optimista sobre `turnos` y `contexto`. */
      updateMany: jest.fn(
        (q: { where: FiltroConversacion; data: CambiosConversacion }) => {
          const aplicar = () => {
            const { where, data } = q;
            if (!encaja(where)) return { count: 0 };
            if (data.turnos !== undefined) fila.turnos = data.turnos;
            if (data.contexto !== undefined) {
              fila.contexto = copia(data.contexto);
            }
            if (data.abierta !== undefined) fila.abierta = data.abierta;
            if (data.reservas) fila.reservas += data.reservas.increment;
            return { count: 1 };
          };
          if (q.data.turnos !== undefined && puerta) {
            const abrir = puerta;
            puerta = null;
            return retenida(abrir, aplicar);
          }
          return perezosa(aplicar);
        },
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
    users: {
      findUnique: jest.fn().mockResolvedValue({
        UserData: { idioma: opciones.idiomaCuenta ?? 'es' },
      }),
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
  const perfilService = {
    calcularPerfil: jest.fn().mockResolvedValue({ ...perfil }),
    contarProximas: jest.fn().mockResolvedValue(0),
  };
  const herramientas = { ejecutar: jest.fn() };
  const anthropic = { chat: jest.fn() };
  const openai = { chat: jest.fn() };
  /* Aquí todo es de Bookmy: el filtro de tema se prueba en
     asistente-bookmy.tema.spec.ts. */
  const filtro = {
    mirar: jest.fn().mockResolvedValue({
      tema: 'bookmy',
      tokens: { entrada: 0, salida: 0 },
    }),
  };
  const servicio = new AsistenteBookmyService(
    prisma as any,
    config as any,
    perfilService as any,
    herramientas as any,
    anthropic as any,
    openai as any,
    filtro as any,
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
    /** El siguiente reclamo de turno no se aplica hasta que se cumpla `p`. */
    retenerReclamo: (p: Promise<void>) => {
      puerta = p;
    },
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

    /* El segundo viaje al modelo lleva la llamada y su resultado. La nota
       del idioma en que escribe va al final de cada llamada: también
       detrás de lo que devuelven las herramientas. */
    const enviados = anthropic.chat.mock.calls as unknown as Array<
      [Array<{ role: string; content: unknown }>]
    >;
    expect(enviados[0][0].map((m) => m.role)).toEqual([
      'system',
      'system',
      'user',
      'system',
    ]);
    expect(enviados[1][0].map((m) => m.role)).toEqual([
      'system',
      'system',
      'user',
      'assistant',
      'tool',
      'system',
    ]);
    for (const [mensajes] of enviados) {
      expect(mensajes.at(-1)?.content).toMatch(
        /^IDIOMA DE ESTE MENSAJE: español/,
      );
    }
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

  it('apagado para la plataforma: el cliente no puede y el superadmin tampoco (ya no hay modo prueba)', async () => {
    const apagado = montar({ configActiva: false });
    await expect(apagado.servicio.chat(CLIENTE as any, { texto: 'Hola' } as any)).rejects.toBeInstanceOf(ForbiddenException);

    const admin = montar({ configActiva: false });
    const error = await admin.servicio
      .chat(SUPERADMIN, { texto: 'Hola' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).message).toBe(TEXTO_SOLO_CLIENTES);
    expect(admin.anthropic.chat).not.toHaveBeenCalled();
    expect(admin.prisma.asistenteMensaje.create).not.toHaveBeenCalled();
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
  /* Los negocios tienen el suyo en el panel; el superadmin, solo el control. */
  const SIN_ACCESO = [
    Role.COMPANY_ADMIN,
    Role.BRANCH_ADMIN,
    Role.EMPLOYEE,
    Role.SUPER_ADMIN,
  ];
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
    expect(apagado.config.estadoPara).toHaveBeenCalledWith(
      CLIENTE.userId,
      'es',
    );
  });

  it('el superadmin ya no prueba: 403 aunque esté encendido para todos y para él', async () => {
    const { servicio, config, anthropic } = montar({
      configActiva: true,
      preferencia: true,
    });
    const error = await servicio.chat(SUPERADMIN, hola).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).message).toBe(TEXTO_SOLO_CLIENTES);
    expect(anthropic.chat).not.toHaveBeenCalled();
    expect(config.obtener).not.toHaveBeenCalled();
    expect(config.preferencia).not.toHaveBeenCalled();
  });

  it('el tope de toda la plataforma cuenta la app y el panel de los negocios (no las pruebas viejas)', async () => {
    const { servicio, anthropic, prisma } = montar();
    /* Los suyos: 1. Los de toda la plataforma: 5001 (el tope es 5000). */
    prisma.asistenteMensaje.count
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(5001);
    const r = await servicio.chat(CLIENTE, hola);
    expect(anthropic.chat).not.toHaveBeenCalled();
    expect(r.mensaje.texto).toBe(TEXTO_TOPE_GLOBAL);
    expect(r.modoPrueba).toBe(false);
    expect(prisma.asistenteMensaje.count).toHaveBeenCalledTimes(2);
    expect(prisma.asistenteMensaje.count).toHaveBeenLastCalledWith({
      where: expect.objectContaining({
        conversacion: { is: { canal: { in: ['APP', 'NEGOCIO'] } } },
      }) as unknown,
    });
  });

  it.each(SIN_ACCESO)(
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

  it.each(SIN_ACCESO)(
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

  it('el 403 sale en el idioma de la cuenta y, si no se puede leer, en español', async () => {
    const sesion: AuthenticatedUser = {
      userId: 9,
      email: 'x@negocio.es',
      role: Role.COMPANY_ADMIN,
    };
    const ingles = montar({ contexto: contextoVacio(), idiomaCuenta: 'en' });
    const enIngles = await ingles.servicio
      .chat(sesion, hola)
      .catch((e: unknown) => e);
    expect(enIngles).toBeInstanceOf(ForbiddenException);
    expect((enIngles as ForbiddenException).message).toBe(
      textoSoloClientes('en'),
    );
    expect(ingles.prisma.users.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 9 } }),
    );

    const sinIdioma = montar({ contexto: contextoVacio() });
    sinIdioma.prisma.users.findUnique.mockRejectedValue(
      new Error('sin conexión'),
    );
    const enEspanol = await sinIdioma.servicio
      .guardarPreferencia(sesion, true)
      .catch((e: unknown) => e);
    expect(enEspanol).toBeInstanceOf(ForbiddenException);
    expect((enEspanol as ForbiddenException).message).toBe(TEXTO_SOLO_CLIENTES);
    expect(sinIdioma.config.guardarPreferencia).not.toHaveBeenCalled();
  });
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

  /** El modelo pide una herramienta. */
  const pide = (
    nombre: string,
    args: Record<string, unknown>,
  ): LlmChatResult => ({
    content: null,
    toolCalls: [
      {
        id: `t-${nombre}`,
        type: 'function',
        function: { name: nombre, arguments: JSON.stringify(args) },
      },
    ],
    finishReason: 'tool_calls',
    model: 'claude',
  });

  /** Las herramientas de verdad, con la agenda y las reservas de mentira. */
  function conHerramientas(ctx: ContextoConversacion, turnos: number) {
    const m = montar({ contexto: ctx, turnos });
    const reservas = { reservar: jest.fn(), cancelar: jest.fn() };
    reservas.reservar.mockResolvedValue({
      creadas: [{ id: 501, tramo }],
      fallidas: [],
      recordatorio: null,
    });
    /* El hueco h1 sigue libre: 16:30 con Andrea. */
    const agenda = {
      buscarHuecos: jest.fn().mockResolvedValue({
        ok: true,
        sede: { id: 3, nombre: 'Estudio Aura', direccion: 'C. Larios 4' },
        zona: 'Europe/Madrid',
        servicio: {
          id: 1,
          nombre: tramo.servicio,
          tarifa: { importe: 25, duracion: 60, moneda: 'EUR' },
          tarifas: [],
        },
        extra: null,
        diaPedido: '2099-11-27',
        dia: '2099-11-27',
        huecos: [
          {
            dia: '2099-11-27',
            inicioMin: 990,
            profesionalId: 10,
            profesional: 'Andrea',
            tramos: [
              {
                servicioId: 1,
                duracion: 60,
                inicio: new Date(tramo.inicio),
                fin: new Date(tramo.fin),
              },
            ],
          },
        ],
        libresEseDia: 1,
        otrosDias: [],
      }),
    };
    const nada = {} as never;
    const reales = new HerramientasService(
      nada,
      nada,
      nada,
      agenda as unknown as AgendaAsistenteService,
      reservas as unknown as ReservasAsistenteService,
    );
    m.herramientas.ejecutar.mockImplementation(
      (nombre: string, args: Record<string, unknown>, t: TurnoHerramientas) =>
        reales.ejecutar(nombre, args, t),
    );
    m.anthropic.chat.mockResolvedValue(final('¡Hecho! Te esperamos.'));
    return { ...m, reservas, agenda };
  }

  /** Conversación con la propuesta p4 enseñada en el turno 3. */
  function conPropuesta(
    opciones: { turnos?: number; enCurso?: TurnoEnCurso } = {},
  ) {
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
    ctx.enCurso = opciones.enCurso ?? null;
    return conHerramientas(ctx, opciones.turnos ?? 3);
  }

  /** Conversación con el hueco h1 enseñado y nada pendiente de confirmar. */
  function conHueco() {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.huecos = [
      {
        ref: 'h1',
        sedeId: 3,
        sede: 'Estudio Aura',
        dia: '2099-11-27',
        hora: '16:30',
        profesionalId: 10,
        profesional: 'Andrea',
        tramos: [tramo],
      },
    ];
    return conHerramientas(ctx, 3);
  }

  /** La tarjeta de la propuesta p4, como salió en la respuesta anterior. */
  const RESUMEN_P4: Tarjeta = {
    tipo: 'resumen',
    propuesta: 'p4',
    sede: 'Estudio Aura',
    direccion: 'C. Larios 4',
    fecha: 'viernes 27 de noviembre',
    lineas: [
      {
        servicio: 'Manicura semipermanente',
        profesional: 'Andrea',
        hora: '16:30',
        precio: '25 €',
      },
    ],
    total: '25 €',
    pago: 'en el local',
    prueba: false,
  };
  const CANCELACION_P4: Tarjeta = {
    tipo: 'cancelacion',
    propuesta: 'p4',
    cita: {
      servicio: 'Manicura semipermanente',
      sede: 'Estudio Aura',
      fecha: 'el viernes 27',
      hora: '16:30',
      profesional: 'Andrea',
    },
    prueba: false,
  };

  /** Conversación con la cancelación p4 de su cita 44 enseñada en el turno 3. */
  function conCancelacion() {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.citas = [
      {
        ref: 'c1',
        id: 44,
        resumen:
          'Manicura semipermanente en Estudio Aura, el viernes 27 a las 16:30 con Andrea',
      },
    ];
    ctx.propuesta = {
      ref: 'p4',
      tipo: 'CANCELACION',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00.000Z',
      citaId: 44,
      cita: {
        servicio: 'Manicura semipermanente',
        sede: 'Estudio Aura',
        fecha: 'el viernes 27',
        hora: '16:30',
        profesional: 'Andrea',
      },
    };
    const m = conHerramientas(ctx, 3);
    m.reservas.cancelar.mockResolvedValue({ ok: true });
    return m;
  }

  /**
   * La respuesta anterior: la tarjeta de p4 y `pregunta`. Lo guardado va del
   * más reciente al más antiguo, como lo lee el chat; `antes` va detrás.
   */
  function vioLaTarjeta(
    m: ReturnType<typeof conHerramientas>,
    pregunta: string,
    tarjeta: Tarjeta = RESUMEN_P4,
    antes: Array<Record<string, unknown>> = [],
  ) {
    m.prisma.asistenteMensaje.findMany.mockResolvedValue([
      { rol: 'assistant', texto: pregunta, tarjetas: [tarjeta] },
      { rol: 'user', texto: 'Quiero la manicura del viernes', tarjetas: null },
      ...antes,
    ]);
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

  it('confirmar otra vez después de reservar no reserva de nuevo: lo dice sin el modelo', async () => {
    const { servicio, reservas, anthropic, creados } = conPropuesta();
    const primera = await servicio.chat(CLIENTE, confirmar);
    expect(primera.mensaje.tarjetas.map((t) => t.tipo)).toEqual(['confirmada']);
    const llamadas = anthropic.chat.mock.calls.length;

    /* El segundo toque (doble toque o tarjeta vieja): la misma tarjeta y
       una frase fija; ni modelo ni otra reserva. */
    const r = await servicio.chat(CLIENTE, confirmar);

    expect(reservas.reservar).toHaveBeenCalledTimes(1);
    expect(anthropic.chat).toHaveBeenCalledTimes(llamadas);
    expect(r.mensaje.texto).toBe('Esa reserva ya está hecha.');
    expect(r.mensaje.tarjetas).toEqual(primera.mensaje.tarjetas);
    const guardado = (
      creados as Array<MensajeGuardado & { herramientas?: unknown }>
    ).at(-1);
    expect(guardado?.herramientas).toEqual([
      {
        herramienta: 'confirmar (botón)',
        resumen: 'p4: ya estaba hecha, no se repite',
      },
    ]);
  });

  it('en inglés, también sin el modelo', async () => {
    const { servicio, reservas, anthropic, fila } = conPropuesta();
    await servicio.chat(CLIENTE, confirmar);
    const ctx = leerContexto(fila.contexto);
    fila.contexto = copia({ ...ctx, perfil: { ...ctx.perfil!, idioma: 'en' } });
    const llamadas = anthropic.chat.mock.calls.length;

    const r = await servicio.chat(CLIENTE, confirmar);

    expect(r.mensaje.texto).toBe('That booking is already done.');
    expect(anthropic.chat).toHaveBeenCalledTimes(llamadas);
    expect(reservas.reservar).toHaveBeenCalledTimes(1);
  });

  it('el superadmin ya no confirma: 403 sin reservar, sin el modelo y sin tocar la conversación', async () => {
    const { servicio, reservas, anthropic, fila, creados } = conPropuesta();
    const antes = copia(fila);

    const error = await servicio
      .chat(SUPERADMIN, confirmar)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).message).toBe(TEXTO_SOLO_CLIENTES);
    expect(reservas.reservar).not.toHaveBeenCalled();
    expect(anthropic.chat).not.toHaveBeenCalled();
    expect(creados).toEqual([]);
    expect(fila).toEqual(antes);
  });

  it('con la tarjeta delante, decir que está hecha no se toca', async () => {
    const { servicio, anthropic } = conPropuesta();
    anthropic.chat.mockResolvedValueOnce(
      final('Tu reserva está confirmada: el viernes a las 16:30 con Andrea.'),
    );

    const r = await servicio.chat(CLIENTE, confirmar);

    expect(anthropic.chat).toHaveBeenCalledTimes(1);
    expect(r.mensaje.texto).toBe(
      'Tu reserva está confirmada: el viernes a las 16:30 con Andrea.',
    );
  });

  it('el cliente reserva de verdad: sin modo prueba ni aviso de prueba', async () => {
    const { servicio, reservas } = conPropuesta();

    const r = await servicio.chat(CLIENTE, confirmar);

    for (const modoPrueba of [true, false]) {
      expect(reservas.reservar).toHaveBeenCalledWith(
        expect.not.objectContaining({ modoPrueba }),
      );
    }
    expect(r.modoPrueba).toBe(false);
    expect(r.mensaje.texto).toBe('¡Hecho! Te esperamos.');
  });

  it('el Confirmar repetido del cliente se contesta con el texto fijo, sin el modelo', async () => {
    const { servicio, anthropic } = conPropuesta();
    await servicio.chat(CLIENTE, confirmar);
    const llamadas = anthropic.chat.mock.calls.length;

    const r = await servicio.chat(CLIENTE, confirmar);

    expect(r.mensaje.texto).toBe(textoYaHecha('RESERVA', 'es'));
    expect(anthropic.chat).toHaveBeenCalledTimes(llamadas);
  });

  it('en inglés, el texto del modelo sale tal cual, sin coletillas', async () => {
    const { servicio, anthropic } = conPropuesta();
    anthropic.chat.mockResolvedValueOnce(
      final("Done! We'll see you on Friday at 16:30."),
    );

    const r = await servicio.chat(CLIENTE, {
      ...confirmar,
      texto: 'Confirm',
    });

    expect(r.mensaje.texto).toBe("Done! We'll see you on Friday at 16:30.");
  });

  it('si el Confirmar no sale, una reserva de antes no respalda «está confirmada»', async () => {
    const { servicio, reservas, anthropic, fila } = conPropuesta({
      turnos: 6,
    });
    const ctx = leerContexto(fila.contexto);
    ctx.ultimaEjecutada = {
      ref: 'p1',
      tipo: 'RESERVA',
      turno: 2,
      tarjeta: {
        tipo: 'confirmada',
        citas: [
          { id: 400, servicio: 'Corte', profesional: 'Paco', hora: '10:00' },
        ],
        sede: 'Barbería Paco',
        direccion: null,
        fecha: 'lunes 23 de noviembre',
        total: '15 €',
        pago: 'En el local',
        recordatorio: null,
        prueba: false,
        avisos: [],
      },
    };
    fila.contexto = copia(ctx);
    reservas.reservar.mockResolvedValue({
      creadas: [],
      fallidas: [
        { tramo, motivo: 'El profesional ya tiene una cita en ese horario' },
      ],
      recordatorio: null,
    });
    anthropic.chat.mockResolvedValue(
      final('¡Listo! Tu cita está confirmada para el viernes.'),
    );

    const r = await servicio.chat(CLIENTE, confirmar);

    expect(r.mensaje.texto).not.toMatch(/está confirmada/);
    /* El texto fijo no pierde el aviso de que el Confirmar no salió. */
    expect(r.mensaje.texto).toBe(
      `${textoConfirmarFallido('RESERVA', 'es')} Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?`,
    );
  });

  /* Que no salga: el hueco se ocupó justo antes. */
  const sinHueco = {
    creadas: [],
    fallidas: [
      { tramo, motivo: 'El profesional ya tiene una cita en ese horario' },
    ],
    recordatorio: null,
  };

  it('si el modelo llama a confirmar y no sale, el texto fijo lleva el aviso', async () => {
    const m = conPropuesta();
    const { servicio, reservas, anthropic } = m;
    /* Su «Sí» contesta a la tarjeta: confirmar puede ejecutarse. */
    vioLaTarjeta(m, '¿Confirmas la reserva?');
    reservas.reservar.mockResolvedValue(sinHueco);
    anthropic.chat
      .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
      .mockResolvedValueOnce(
        final('¡Listo! Tu cita está confirmada para el viernes.'),
      )
      .mockResolvedValueOnce(
        final('¡Listo! Tu cita está confirmada para el viernes.'),
      );

    const r = await servicio.chat(CLIENTE, {
      texto: 'Sí',
      conversacionId: 'conv-1',
    });

    expect(reservas.reservar).toHaveBeenCalledTimes(1);
    expect(anthropic.chat).toHaveBeenCalledTimes(3);
    expect(r.mensaje.texto).toBe(
      `${textoConfirmarFallido('RESERVA', 'es')} Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?`,
    );
  });

  it('si lo que queda del texto ya dice que no se pudo, el aviso no se repite', async () => {
    const m = conPropuesta();
    const { servicio, reservas, anthropic } = m;
    vioLaTarjeta(m, '¿Confirmas la reserva?');
    reservas.reservar.mockResolvedValue(sinHueco);
    /* Sobra solo la frase del botón: lo demás se queda, y ya lo dice. */
    const dicho =
      'No he podido reservar la manicura porque ese hueco ya no está libre. Te dejo un botón para ver tus reservas en la app.';
    anthropic.chat
      .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
      .mockResolvedValueOnce(final(dicho))
      .mockResolvedValueOnce(final(dicho));

    const r = await servicio.chat(CLIENTE, {
      texto: 'Sí',
      conversacionId: 'conv-1',
    });

    expect(r.mensaje.texto).toBe(
      'No he podido reservar la manicura porque ese hueco ya no está libre.',
    );
  });

  it('un confirmar bloqueado no es un fallo: la propuesta sigue y no hay aviso', async () => {
    /* La propuesta es de este mismo turno: confirmar no se deja. */
    const { servicio, reservas, anthropic } = conPropuesta({ turnos: 2 });
    anthropic.chat
      .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
      .mockResolvedValueOnce(
        final('¡Listo! Te he reservado la manicura del viernes.'),
      )
      .mockResolvedValueOnce(
        final('¡Listo! Te he reservado la manicura del viernes.'),
      );

    const r = await servicio.chat(CLIENTE, {
      texto: 'Vale',
      conversacionId: 'conv-1',
    });

    expect(reservas.reservar).not.toHaveBeenCalled();
    /* Sin pedir un «sí» que no confirmaría: lo preparado, con su tarjeta. */
    expect(r.mensaje.texto).toBe(
      'Aún no está reservada. Te lo he preparado así: Manicura semipermanente a las 16:30, viernes 27 de noviembre, en Estudio Aura. ¿Lo confirmo?',
    );
    expect(
      r.mensaje.tarjetas.map((t: Tarjeta) => [
        t.tipo,
        (t as { propuesta?: string }).propuesta,
      ]),
    ).toEqual([['resumen', 'p4']]);
  });

  it('si confirmar no sale, la reserva de antes nombrada sigue respaldada', async () => {
    const m = conPropuesta();
    const { servicio, reservas, anthropic, fila } = m;
    const corte: TarjetaConfirmada = {
      tipo: 'confirmada',
      citas: [
        {
          id: 400,
          servicio: 'Corte de pelo',
          profesional: 'Andrea',
          hora: '10:00',
        },
      ],
      sede: 'Estudio Aura',
      direccion: null,
      fecha: 'lunes 21 de diciembre',
      total: '18 €',
      pago: 'En el local',
      recordatorio: null,
      prueba: false,
      avisos: [],
    };
    const ctx = leerContexto(fila.contexto);
    ctx.ultimaEjecutada = {
      ref: 'p1',
      tipo: 'RESERVA',
      turno: 2,
      tarjeta: corte,
    };
    fila.contexto = copia(ctx);
    /* Su «Sí» contesta a la tarjeta de p4; el corte se reservó antes. */
    vioLaTarjeta(m, '¿Confirmas la reserva?', RESUMEN_P4, [
      { rol: 'assistant', texto: '¡Reservado!', tarjetas: [corte] },
    ]);
    reservas.reservar.mockResolvedValue(sinHueco);
    const dicho =
      'Lo siento, no he podido reservar la manicura porque ese hueco ya no está libre. Tu corte del lunes 21 de diciembre a las 10:00 sigue reservado. ¿Busco otra hora para la manicura?';
    anthropic.chat
      .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
      .mockResolvedValueOnce(final(dicho));

    const r = await servicio.chat(CLIENTE, {
      texto: 'Sí',
      conversacionId: 'conv-1',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    expect(r.mensaje.texto).toBe(dicho);
  });

  it('si inventa que ya reservó, la revisión no puede confirmar: nada se reserva sin su «sí»', async () => {
    const { servicio, reservas, anthropic, creados } = conPropuesta();
    anthropic.chat
      .mockResolvedValueOnce(
        final('¡Listo! Te he reservado la manicura del viernes.'),
      )
      .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
      .mockResolvedValueOnce(
        final(
          'Aún no está reservada. ¿Confirmo la reserva del viernes a las 16:30?',
        ),
      );

    const r = await servicio.chat(CLIENTE, {
      texto: '¿Cuánto dura?',
      conversacionId: 'conv-1',
    });

    expect(reservas.reservar).not.toHaveBeenCalled();
    expect(anthropic.chat).toHaveBeenCalledTimes(3);
    const revision = llamadaAlModelo(anthropic.chat, 1).mensajes.find(
      (m) =>
        m.role === 'system' && m.content.startsWith('REVISIÓN DEL SISTEMA'),
    );
    expect(revision?.content).toMatch(/No llames a confirmar/);
    expect(r.mensaje.texto).toBe(
      'Aún no está reservada. ¿Confirmo la reserva del viernes a las 16:30?',
    );
    const guardado = (
      creados as Array<
        MensajeGuardado & {
          herramientas?: Array<{ herramienta: string; resumen: string }>;
        }
      >
    ).at(-1);
    expect(guardado?.herramientas).toContainEqual({
      herramienta: 'confirmar',
      resumen: 'confirmar p4: bloqueado (revisión)',
    });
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

  it('el 409 sale en el idioma del usuario', async () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil, idioma: 'en' };
    ctx.enCurso = { turno: 3, hasta: '2099-01-01T00:00:00.000Z' };
    const { servicio, anthropic, creados } = montar({
      contexto: ctx,
      turnos: 3,
    });

    const error = await servicio
      .chat(CLIENTE, { texto: 'Hello?', conversacionId: 'conv-1' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).message).toBe(textoTurnoOcupado('en'));
    expect(creados).toHaveLength(0);
    expect(anthropic.chat).not.toHaveBeenCalled();
  });

  it('si el cierre del turno falla, la propuesta que nadie vio no queda pendiente', async () => {
    const { servicio, anthropic, prisma, fila, reservas, creados } = conHueco();
    anthropic.chat
      .mockResolvedValueOnce(pide('preparar_reserva', { hueco: 'h1' }))
      .mockResolvedValueOnce(final('¿Te lo reservo?'));
    /* La respuesta (con la tarjeta resumen) no se puede guardar. */
    prisma.$transaction.mockImplementationOnce(() =>
      Promise.reject(new Error('P2024 pool timeout')),
    );

    await expect(
      servicio.chat(CLIENTE, {
        texto: 'A las 16:30',
        conversacionId: 'conv-1',
      }),
    ).rejects.toThrow('P2024');

    const guardados = creados as MensajeGuardado[];
    expect(guardados.filter((m) => m.rol === 'assistant')).toHaveLength(0);
    const guardado = leerContexto(fila.contexto);
    expect(guardado.propuesta).toBeNull();
    expect(guardado.huecos.map((h) => h.ref)).toEqual(['h1']);
    expect(guardado.enCurso).toBeNull();
    expect(fila.turnos).toBe(4);

    /* Siguiente mensaje: «sí» y el modelo intenta confirmar p1. No hay
       nada pendiente: no se reserva sin que el usuario viera el resumen. */
    anthropic.chat
      .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p1' }))
      .mockResolvedValueOnce(final('No tengo nada pendiente de confirmar.'));
    const r = await servicio.chat(CLIENTE, {
      texto: 'Sí, resérvamelo',
      conversacionId: 'conv-1',
    });

    expect(reservas.reservar).not.toHaveBeenCalled();
    expect(r.mensaje.tarjetas.map((t) => t.tipo)).not.toContain('confirmada');
  });

  it('si el cierre falla después de reservar, la propuesta sigue gastada y el turno se suelta', async () => {
    const { servicio, reservas, prisma, fila } = conPropuesta();
    prisma.$transaction.mockImplementationOnce(() =>
      Promise.reject(new Error('sin conexión')),
    );

    await expect(servicio.chat(CLIENTE, confirmar)).rejects.toThrow(
      'sin conexión',
    );
    const guardado = leerContexto(fila.contexto);
    expect(guardado.propuesta).toBeNull();
    expect(guardado.enCurso).toBeNull();
    expect(reservas.reservar).toHaveBeenCalledTimes(1);

    /* El mismo Confirmar entra (sin 409) y no reserva otra vez. */
    await servicio.chat(CLIENTE, confirmar);
    expect(reservas.reservar).toHaveBeenCalledTimes(1);
  });

  it('con la marca caducada, un turno nuevo no resucita una propuesta ya gastada', async () => {
    /* El turno 4 (A) sigue en marcha, pero su marca ya caducó. */
    const caducada: TurnoEnCurso = {
      turno: 4,
      hasta: '2000-01-01T00:00:00.000Z',
    };
    const { servicio, reservas, prisma, fila, retenerReclamo } = conPropuesta({
      turnos: 4,
      enCurso: caducada,
    });
    let abrir: () => void = () => undefined;
    retenerReclamo(
      new Promise<void>((r) => {
        abrir = r;
      }),
    );

    /* B (otro Confirmar de p4) ya leyó la conversación, con p4 pendiente. */
    const b = servicio.chat(CLIENTE, confirmar);
    const reclamos = prisma.asistenteConversacion.updateMany.mock.calls;
    await hasta(() => reclamos.length === 1);

    /* Mientras, A gasta p4 con su turno y reserva. */
    const deA = { ...leerContexto(fila.contexto), propuesta: null, huecos: [] };
    const { count } = await prisma.asistenteConversacion.updateMany({
      where: { id: 'conv-1', turnos: 4 },
      data: { contexto: deA },
    });
    expect(count).toBe(1);
    await reservas.reservar({});

    /* B no puede reclamar con su copia vieja: 409 y nada más. */
    abrir();
    const error = await b.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(reservas.reservar).toHaveBeenCalledTimes(1);
    expect(leerContexto(fila.contexto).propuesta).toBeNull();
    expect(fila.turnos).toBe(4);

    /* Lo vuelve a intentar: ya no hay propuesta que reservar. */
    await servicio.chat(CLIENTE, confirmar);
    expect(reservas.reservar).toHaveBeenCalledTimes(1);
    expect(fila.turnos).toBe(5);
  });

  /* Prueba en vivo de la ronda 7: tras la tarjeta, la persona escribió
     «ok, gracias» y gpt-4o-mini llamó a confirmar por su cuenta, y
     reservó (o canceló). Ahora confirmar solo se ejecuta con el botón o
     con un «sí» claro a esa propuesta: la misma regla que lo obliga. */
  describe('el modelo nunca confirma por su cuenta', () => {
    const NO_ES_UN_SI = [
      'ok, gracias',
      'ok thanks',
      'vale, lo pienso',
      'Sí, pero a las 11',
      'gracias',
    ];
    const escenas = [
      {
        tipo: 'RESERVA' as const,
        montar: () => conPropuesta(),
        tarjeta: RESUMEN_P4,
        pregunta: '¿Confirmas la reserva?',
        dice: '¡Listo! Tu manicura del viernes está confirmada.',
        hecha: 'confirmada',
      },
      {
        tipo: 'CANCELACION' as const,
        montar: () => conCancelacion(),
        tarjeta: CANCELACION_P4,
        pregunta: '¿Confirmas la cancelación?',
        dice: '¡Listo! Tu manicura del viernes está cancelada.',
        hecha: 'cancelada',
      },
    ];

    it.each(escenas)(
      '$tipo: con algo que no es un «sí» claro, no se ejecuta, la propuesta sigue y no lo da por hecho',
      async (e) => {
        for (const texto of NO_ES_UN_SI) {
          const m = e.montar();
          vioLaTarjeta(m, e.pregunta, e.tarjeta);
          m.anthropic.chat.mockReset();
          m.anthropic.chat
            .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
            .mockResolvedValue(final(e.dice));

          const r = await m.servicio.chat(CLIENTE, {
            texto,
            conversacionId: 'conv-1',
          });

          /* Nada obligaba a confirmar: lo pidió el modelo. */
          expect([
            texto,
            llamadaAlModelo(m.anthropic.chat, 0).opciones
              .herramientaObligatoria,
          ]).toEqual([texto, undefined]);
          expect(m.reservas.reservar).not.toHaveBeenCalled();
          expect(m.reservas.cancelar).not.toHaveBeenCalled();
          const hecho = (await m.herramientas.ejecutar.mock.results[0]
            .value) as { resumen: string };
          expect(hecho.resumen).toBe(
            'confirmar p4: bloqueado (sin un «sí» claro)',
          );
          /* La propuesta sigue: un «Sí» después o el botón la confirman. */
          expect(leerContexto(m.fila.contexto).propuesta?.ref).toBe('p4');
          /* La revisión no deja decir que está hecha («Aún no está
             cancelada…» sí vale). */
          expect([texto, r.mensaje.texto]).not.toEqual([texto, e.dice]);
          expect(r.mensaje.texto).not.toMatch(
            /(?<!no )est[aá] (confirmada|cancelada)|(is|has been) (confirmed|booked|cancell?ed)/i,
          );
          expect(
            (r.mensaje.tarjetas ?? []).map((t: Tarjeta) => t.tipo),
          ).not.toContain(e.hecha);
        }
      },
    );

    it.each(escenas)(
      '$tipo: un «Sí» a la pregunta que solo pide confirmar sí se ejecuta',
      async (e) => {
        const m = e.montar();
        vioLaTarjeta(m, e.pregunta, e.tarjeta);
        m.anthropic.chat.mockReset();
        m.anthropic.chat
          .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
          .mockResolvedValue(final(e.dice));

        const r = await m.servicio.chat(CLIENTE, {
          texto: 'Sí',
          conversacionId: 'conv-1',
        });

        expect(
          llamadaAlModelo(m.anthropic.chat, 0).opciones.herramientaObligatoria,
        ).toBe('confirmar');
        expect(
          (e.tipo === 'RESERVA' ? m.reservas.reservar : m.reservas.cancelar)
            .mock.calls,
        ).toHaveLength(1);
        expect(leerContexto(m.fila.contexto).propuesta).toBeNull();
        expect(r.mensaje.tarjetas.map((t: Tarjeta) => t.tipo)).toContain(
          e.hecha,
        );
        expect(r.mensaje.texto).toBe(e.dice);
      },
    );

    it.each(escenas)(
      '$tipo: el botón Confirmar sí se ejecuta, diga lo que diga la respuesta anterior',
      async (e) => {
        const m = e.montar();
        vioLaTarjeta(
          m,
          'Te lo he preparado. ¿Lo dejo así o lo cambias?',
          e.tarjeta,
        );
        m.anthropic.chat.mockReset();
        m.anthropic.chat.mockResolvedValue(final(e.dice));

        const r = await m.servicio.chat(CLIENTE, confirmar);

        expect(
          (e.tipo === 'RESERVA' ? m.reservas.reservar : m.reservas.cancelar)
            .mock.calls,
        ).toHaveLength(1);
        expect(r.mensaje.tarjetas.map((t: Tarjeta) => t.tipo)).toContain(
          e.hecha,
        );
      },
    );
  });

  /* Ronda 8 (N1): el texto fijo que sustituye un «¡Listo, reservado!» sin
     respaldo pedía «dime que sí y lo confirmo», pero ese «sí» no era claro
     y confirmar se bloqueaba. Ahora enseña lo preparado y pregunta solo si
     lo confirma, con su tarjeta: un «Sí» después lo confirma (la misma
     regla que lo obliga); un «ok, gracias», no. */
  describe('tras el texto fijo de la revisión, un «Sí» confirma lo preparado', () => {
    /* La cita que se cancela, en tres días: su fecha se entiende hoy. */
    const enTresDias = fechaLarga(
      sumarDias(diaEnZona(new Date(), 'Europe/Madrid'), 3),
      'es',
    );
    const CANCELACION_EN_TRES_DIAS: Tarjeta = {
      ...CANCELACION_P4,
      cita: { ...CANCELACION_P4.cita, fecha: enTresDias },
    } as Tarjeta;
    function conCancelacionEnTresDias() {
      const m = conCancelacion();
      const ctx = leerContexto(m.fila.contexto);
      ctx.propuesta!.cita!.fecha = enTresDias;
      m.fila.contexto = JSON.parse(JSON.stringify(ctx));
      return m;
    }
    const escenas = [
      {
        caso: 'reserva',
        tipo: 'RESERVA' as const,
        montar: () => conPropuesta(),
        tarjeta: RESUMEN_P4,
        pregunta: '¿Confirmas la reserva?',
        mensaje: '¿Ya está reservada?',
        dicho: '¡Listo, reservado!',
        fijo: 'Aún no está reservada. Te lo he preparado así: Manicura semipermanente a las 16:30, viernes 27 de noviembre, en Estudio Aura. ¿Lo confirmo?',
        si: 'Sí',
        listo: '¡Hecho! Te esperamos el viernes.',
        hecha: 'confirmada',
      },
      {
        caso: 'cancelación',
        tipo: 'CANCELACION' as const,
        montar: conCancelacionEnTresDias,
        tarjeta: CANCELACION_EN_TRES_DIAS,
        pregunta: '¿Confirmas la cancelación?',
        mensaje: '¿Ya está cancelada?',
        dicho: '¡Listo! Tu cita está cancelada.',
        fijo: `Aún no está cancelada. Esta es la cita que te he preparado para cancelar: Manicura semipermanente a las 16:30, ${enTresDias}, en Estudio Aura. ¿La cancelo?`,
        si: 'Sí',
        listo: 'Hecho, la he cancelado.',
        hecha: 'cancelada',
      },
      {
        caso: 'reserva en inglés',
        tipo: 'RESERVA' as const,
        montar: () => conPropuesta(),
        tarjeta: RESUMEN_P4,
        pregunta: 'Shall I book it?',
        mensaje: 'Is it booked?',
        dicho: 'Done, it is booked!',
        fijo: "It isn't booked yet. I've prepared it like this: Manicura semipermanente at 16:30, Friday 27 November, at Estudio Aura. Shall I book it?",
        si: 'Yes',
        listo: 'Done! See you on Friday.',
        hecha: 'confirmada',
      },
    ];

    /** El turno del «¡Listo!» sin respaldo: el modelo lo dice dos veces. */
    async function textoFijo(e: (typeof escenas)[number]) {
      const m = e.montar();
      vioLaTarjeta(m, e.pregunta, e.tarjeta);
      m.anthropic.chat.mockReset();
      m.anthropic.chat.mockResolvedValue(final(e.dicho));
      const r = await m.servicio.chat(CLIENTE, {
        texto: e.mensaje,
        conversacionId: 'conv-1',
      });
      /* Una sola revisión, y luego el texto fijo. */
      expect(m.anthropic.chat).toHaveBeenCalledTimes(2);
      return { m, r };
    }

    /** El turno siguiente: lo guardado, del más reciente al más antiguo. */
    function vioElTextoFijo(
      m: ReturnType<typeof conPropuesta>,
      e: (typeof escenas)[number],
    ) {
      const creados = m.creados as {
        rol: string;
        texto: string;
        tarjetas: unknown;
      }[];
      const guardado = creados.filter((c) => c.rol === 'assistant').at(-1)!;
      m.prisma.asistenteMensaje.findMany.mockResolvedValue([
        {
          rol: 'assistant',
          texto: guardado.texto,
          tarjetas: guardado.tarjetas,
        },
        { rol: 'user', texto: e.mensaje, tarjetas: null },
        { rol: 'assistant', texto: e.pregunta, tarjetas: [e.tarjeta] },
        {
          rol: 'user',
          texto: 'Quiero la manicura del viernes',
          tarjetas: null,
        },
      ]);
    }

    it.each(escenas)(
      '$caso: el texto fijo enseña lo preparado, pregunta solo si lo confirma y lleva su tarjeta',
      async (e) => {
        const { m, r } = await textoFijo(e);
        expect(r.mensaje.texto).toBe(e.fijo);
        expect(r.mensaje.texto).not.toMatch(/dime que s[ií]|tell me yes/);
        expect(
          r.mensaje.tarjetas.map((t: Tarjeta) => [
            t.tipo,
            (t as { propuesta?: string }).propuesta,
          ]),
        ).toEqual([[e.tarjeta.tipo, 'p4']]);
        expect(m.reservas.reservar).not.toHaveBeenCalled();
        expect(m.reservas.cancelar).not.toHaveBeenCalled();
        expect(leerContexto(m.fila.contexto).propuesta?.ref).toBe('p4');
        /* Con la regla de verdad: un «Sí» a eso obliga a confirmar esa
           propuesta; un «ok, gracias», no. */
        const ctx = leerContexto(m.fila.contexto);
        const anterior = {
          texto: r.mensaje.texto,
          tarjetas: r.mensaje.tarjetas,
        };
        const obligada = (texto: string) =>
          herramientaObligada({
            texto,
            toque: false,
            ctx,
            anterior,
            mensajeAnterior: e.mensaje,
          });
        expect(obligada(e.si)).toBe('confirmar');
        expect(obligada('ok, gracias')).toBeNull();
        expect(
          pideSoloConfirmar(r.mensaje.texto, ctx.propuesta!, {
            hoy: diaEnZona(new Date(), 'Europe/Madrid'),
          }),
        ).toBe(true);
      },
    );

    it.each(escenas)(
      '$caso: un «Sí» después obliga a confirmar y hace justo lo preparado',
      async (e) => {
        const { m } = await textoFijo(e);
        vioElTextoFijo(m, e);
        m.anthropic.chat.mockReset();
        m.anthropic.chat
          .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
          .mockResolvedValue(final(e.listo));

        const r = await m.servicio.chat(CLIENTE, {
          texto: e.si,
          conversacionId: 'conv-1',
        });

        expect(
          llamadaAlModelo(m.anthropic.chat, 0).opciones.herramientaObligatoria,
        ).toBe('confirmar');
        if (e.tipo === 'RESERVA') {
          expect(m.reservas.reservar).toHaveBeenCalledTimes(1);
          const llamadas = m.reservas.reservar.mock.calls as unknown[][];
          const { propuesta } = llamadas[0][0] as {
            propuesta: { ref: string; tramos: unknown[] };
          };
          expect(propuesta.ref).toBe('p4');
          expect(propuesta.tramos).toEqual([tramo]);
          expect(m.reservas.cancelar).not.toHaveBeenCalled();
        } else {
          expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
          const llamadas = m.reservas.cancelar.mock.calls as unknown[][];
          expect(llamadas[0][0]).toMatchObject({ citaId: 44 });
          expect(m.reservas.reservar).not.toHaveBeenCalled();
        }
        expect(leerContexto(m.fila.contexto).propuesta).toBeNull();
        expect(r.mensaje.tarjetas.map((t: Tarjeta) => t.tipo)).toContain(
          e.hecha,
        );
        expect(r.mensaje.texto).toBe(e.listo);
      },
    );

    it.each(escenas)(
      '$caso: un «ok, gracias» después no hace nada, aunque el modelo llame a confirmar',
      async (e) => {
        const { m } = await textoFijo(e);
        vioElTextoFijo(m, e);
        m.anthropic.chat.mockReset();
        m.anthropic.chat
          .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
          .mockResolvedValue(final('¡De nada!'));

        await m.servicio.chat(CLIENTE, {
          texto: 'ok, gracias',
          conversacionId: 'conv-1',
        });

        expect(
          llamadaAlModelo(m.anthropic.chat, 0).opciones.herramientaObligatoria,
        ).toBeUndefined();
        const hecho = (await m.herramientas.ejecutar.mock.results[0].value) as {
          resumen: string;
        };
        expect(hecho.resumen).toBe(
          'confirmar p4: bloqueado (sin un «sí» claro)',
        );
        expect(m.reservas.reservar).not.toHaveBeenCalled();
        expect(m.reservas.cancelar).not.toHaveBeenCalled();
        expect(leerContexto(m.fila.contexto).propuesta?.ref).toBe('p4');
      },
    );

    it('con otra tarjeta en pantalla no pide un «sí»: que pulse Confirmar, con la tarjeta', async () => {
      /* Busca huecos de otro día y dice que lo de antes ya está: los huecos
         dan otra cosa a la que decir que sí. */
      const m = conPropuesta();
      vioLaTarjeta(m, '¿Confirmas la reserva?', RESUMEN_P4);
      m.anthropic.chat.mockReset();
      m.herramientas.ejecutar.mockResolvedValueOnce({
        datos: { citas: [] },
        tarjetas: [
          {
            tipo: 'citas',
            citas: [
              {
                ref: 'c1',
                id: 50,
                servicio: 'Corte de pelo',
                sede: 'Estudio Aura',
                fecha: 'el lunes 30',
                hora: '10:00',
                profesional: 'Andrea',
                estado: 'Confirmada',
              },
            ],
          },
        ],
        resumen: 'mis citas: 1',
      });
      m.anthropic.chat
        .mockResolvedValueOnce(pide('mis_citas', {}))
        .mockResolvedValue(
          final('¡Listo! Te he reservado la manicura del viernes a las 16:30.'),
        );

      const r = await m.servicio.chat(CLIENTE, {
        texto: '¿Y mis citas?',
        conversacionId: 'conv-1',
      });

      expect(r.mensaje.texto).toBe(
        'Aún no está reservada. Te lo he preparado así: Manicura semipermanente a las 16:30, viernes 27 de noviembre, en Estudio Aura. Si está bien, pulsa Confirmar en el resumen.',
      );
      expect(r.mensaje.tarjetas.map((t: Tarjeta) => t.tipo).sort()).toEqual([
        'citas',
        'resumen',
      ]);
      expect(m.reservas.reservar).not.toHaveBeenCalled();
    });

    it('si un «Sí» no la confirmaría (un día que no se entiende), no pregunta: que pulse Confirmar', async () => {
      /* «el viernes 27» sin mes no es ningún día cercano: la regla del
         «sí» no lo daría por el de la cita. */
      const m = conCancelacion();
      vioLaTarjeta(m, '¿Confirmas la cancelación?', CANCELACION_P4);
      m.anthropic.chat.mockReset();
      m.anthropic.chat.mockResolvedValue(
        final('¡Listo! Tu cita está cancelada.'),
      );

      const r = await m.servicio.chat(CLIENTE, {
        texto: '¿Ya está cancelada?',
        conversacionId: 'conv-1',
      });

      expect(r.mensaje.texto).toBe(
        'Aún no está cancelada. Esta es la cita que te he preparado para cancelar: Manicura semipermanente a las 16:30, el viernes 27, en Estudio Aura. Si es esa, pulsa Confirmar en su tarjeta; si no, dime cuál.',
      );
      expect(r.mensaje.tarjetas.map((t: Tarjeta) => t.tipo)).toEqual([
        'cancelacion',
      ]);
      expect(m.reservas.cancelar).not.toHaveBeenCalled();
    });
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
    /* Primero que está hecha; nunca un texto que suene a fallo encima. */
    expect(r.mensaje.texto).toBe(
      "Done! Your booking is confirmed. If anything is missing, write to me and I'll carry on.",
    );
    expect(fila.reservas).toBe(1);
  });

  it('si el Confirmar del botón no sale y se acaba el tiempo, lo dice', async () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.propuesta = {
      ref: 'p4',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00Z',
    };
    const { servicio, herramientas, anthropic, creados } = montar({
      contexto: ctx,
      turnos: 3,
    });
    herramientas.ejecutar.mockImplementation(() => {
      reloj += PRESUPUESTO_TURNO_MS + 1_000;
      return Promise.resolve({
        datos: { error: 'No se pudo reservar: el hueco ya no está libre.' },
        tarjetas: [],
        resumen: 'reserva fallida',
      });
    });

    const r = await servicio.chat(CLIENTE, {
      texto: 'Confirmar',
      conversacionId: 'conv-1',
      accion: { tipo: 'confirmar', ref: 'p4' },
    });

    expect(anthropic.chat).not.toHaveBeenCalled();
    expect(r.mensaje.texto).toBe(textoConfirmarFallido('RESERVA', 'es'));
    expect(r.mensaje.tarjetas).toEqual([]);
    expect(creados).toContainEqual(
      expect.objectContaining({ rol: 'assistant', error: true }),
    );
  });
});

describe('textoDeCorte', () => {
  const hecha = { tipo: 'confirmada' } as Tarjeta;
  const cancelada = { tipo: 'cancelada' } as Tarjeta;

  it('encima de una reserva o cancelación hecha, primero dice que está hecha', () => {
    expect(textoDeCorte([hecha], 'es', null)).toBe(
      '¡Hecho! Tu reserva está confirmada. Si falta algo, escríbeme y sigo.',
    );
    expect(textoDeCorte([cancelada], 'es', null)).toBe(
      'Hecho, tu cita está cancelada. Si falta algo, escríbeme y sigo.',
    );
    /* Aunque antes fallara un Confirmar, lo hecho manda. */
    expect(textoDeCorte([hecha], 'en', 'RESERVA')).toMatch(/^Done! /);
  });

  it('si el Confirmar falló, lo dice; si no, el cierre fijo', () => {
    expect(textoDeCorte([], 'en', 'CANCELACION')).toBe(
      textoConfirmarFallido('CANCELACION', 'en'),
    );
    expect(textoDeCorte([tarjetaHuecos], 'es', null)).toBe(
      textoTurnoLargo('es'),
    );
    expect(textoTurnoLargo('es')).toBe(
      'Esto me está llevando demasiado tiempo, así que paro aquí. Si falta algo, escríbeme y sigo.',
    );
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

/** Lo que recibió el modelo en su llamada n: los mensajes y las opciones. */
function llamadaAlModelo(chat: jest.Mock, n: number) {
  const [mensajes, , , opciones] = (chat.mock.calls as unknown[][])[n];
  return {
    mensajes: mensajes as Array<{ role: string; content: string }>,
    opciones: opciones as LlmOpcionesChat,
  };
}

describe('AsistenteBookmyService · preguntas por sus citas', () => {
  const misCitas: LlmChatResult = {
    content: null,
    toolCalls: [
      {
        id: 't1',
        type: 'function',
        function: { name: 'mis_citas', arguments: '{}' },
      },
    ],
    finishReason: 'tool_calls',
    model: 'claude',
  };

  it('«¿Cuándo es mi próxima cita?» obliga a usar mis_citas en la primera llamada', async () => {
    const { servicio, herramientas, anthropic } = montar();
    anthropic.chat.mockResolvedValueOnce(misCitas).mockResolvedValueOnce({
      content: 'Tu próxima cita es el viernes a las 16:30 en Estudio Aura.',
      finishReason: 'stop',
      model: 'claude',
    });
    herramientas.ejecutar.mockResolvedValue({
      datos: { citas: [] },
      tarjetas: [{ tipo: 'citas', citas: [] }],
      resumen: '1 cita',
    });

    const r = await servicio.chat(CLIENTE, {
      texto: '¿Cuándo es mi próxima cita?',
    });

    expect(llamadaAlModelo(anthropic.chat, 0).opciones).toEqual(
      expect.objectContaining({ herramientaObligatoria: 'mis_citas' }),
    );
    expect(
      llamadaAlModelo(anthropic.chat, 1).opciones.herramientaObligatoria,
    ).toBeUndefined();
    expect(herramientas.ejecutar).toHaveBeenCalledWith(
      'mis_citas',
      {},
      expect.anything(),
    );
    expect(r.mensaje.texto).toBe(
      'Tu próxima cita es el viernes a las 16:30 en Estudio Aura.',
    );
  });

  it('en inglés también', async () => {
    const { servicio, anthropic } = montar();
    anthropic.chat.mockResolvedValue({
      content: 'Let me check.',
      finishReason: 'stop',
      model: 'claude',
    });

    await servicio.chat(CLIENTE, { texto: 'When is my next appointment?' });

    expect(llamadaAlModelo(anthropic.chat, 0).opciones).toEqual(
      expect.objectContaining({ herramientaObligatoria: 'mis_citas' }),
    );
  });

  it('buscar o reservar algo, tocar una tarjeta o tener una propuesta delante no obligan a nada', async () => {
    const buscar = montar();
    buscar.anthropic.chat.mockResolvedValue({
      content: '¿En qué ciudad?',
      finishReason: 'stop',
      model: 'claude',
    });
    await buscar.servicio.chat(CLIENTE, {
      texto: 'Quiero reservar cita en una barbería',
    });
    expect(
      llamadaAlModelo(buscar.anthropic.chat, 0).opciones.herramientaObligatoria,
    ).toBeUndefined();

    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.propuesta = {
      ref: 'c1',
      tipo: 'CANCELACION',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00Z',
    };
    const conPropuesta = montar({ contexto: ctx, turnos: 3 });
    conPropuesta.anthropic.chat.mockResolvedValue({
      content: '¿Seguro?',
      finishReason: 'stop',
      model: 'claude',
    });
    await conPropuesta.servicio.chat(CLIENTE, {
      texto: '¿Qué citas tengo?',
      conversacionId: 'conv-1',
    });
    expect(
      llamadaAlModelo(conPropuesta.anthropic.chat, 0).opciones
        .herramientaObligatoria,
    ).toBeUndefined();
  });

  it('cuenta las citas que tiene por delante en cada turno y se lo dice al modelo', async () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil, visitas: 0, ultimaVisita: null };
    ctx.etiquetaClienteMostrada = true;
    const { servicio, perfilService, anthropic } = montar({
      contexto: ctx,
      turnos: 3,
    });
    perfilService.contarProximas.mockResolvedValue(2);
    anthropic.chat.mockResolvedValue({
      content: 'Hola',
      finishReason: 'stop',
      model: 'claude',
    });

    await servicio.chat(CLIENTE, { texto: 'Hola', conversacionId: 'conv-1' });

    expect(perfilService.calcularPerfil).not.toHaveBeenCalled();
    expect(perfilService.contarProximas).toHaveBeenCalledWith(CLIENTE.userId);
    const nota = llamadaAlModelo(anthropic.chat, 0).mensajes[1].content;
    expect(nota).toContain('- Visitas pasadas: ninguna todavía');
    expect(nota).toContain('- Próximas citas: tiene 2 reservadas.');
  });
});

describe('AsistenteBookmyService · nada se da por hecho sin tarjeta', () => {
  const texto = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });

  it('si dice que preparó una cancelación sin hacerlo, se le pide corregirlo una vez', async () => {
    const { servicio, anthropic, creados } = montar();
    anthropic.chat
      .mockResolvedValueOnce(
        texto(
          'He preparado la cancelación de tu cita del viernes. ¿Confirmas?',
        ),
      )
      .mockResolvedValueOnce(
        texto('¿Qué cita quieres cancelar? Te enseño las que tienes.'),
      );

    const r = await servicio.chat(CLIENTE, {
      texto: 'Hola, lo del viernes no puedo ir',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    const segunda = llamadaAlModelo(anthropic.chat, 1).mensajes;
    expect(segunda.at(-2)?.role).toBe('system');
    expect(segunda.at(-2)?.content).toMatch(
      /^REVISIÓN DEL SISTEMA: .*la cancelación está preparada/,
    );
    /* Lo último que lee, también en la revisión: el idioma. */
    expect(segunda.at(-1)?.content).toBe(notaDeIdioma('es'));
    expect(r.mensaje.texto).toBe(
      '¿Qué cita quieres cancelar? Te enseño las que tienes.',
    );
    const guardado = (
      creados as Array<{ rol: string; herramientas?: unknown }>
    ).find((m) => m.rol === 'assistant');
    expect(guardado?.herramientas).toEqual([
      expect.objectContaining({ herramienta: 'revisión' }),
    ]);
  });

  it('si después de la revisión lo sigue diciendo, sale un texto fijo y no hay más llamadas', async () => {
    const { servicio, anthropic } = montar();
    anthropic.chat
      .mockResolvedValueOnce(texto('He cancelado tu cita del viernes.'))
      .mockResolvedValueOnce(texto('Listo, he cancelado tu cita del viernes.'))
      .mockResolvedValue(texto('No debería llamarse.'));

    const r = await servicio.chat(CLIENTE, {
      texto: 'Hola, lo del viernes no puedo ir',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    expect(r.mensaje.texto).toBe(
      'Todavía no he cancelado ninguna cita. Dime cuál quieres cancelar y te la enseño para que lo confirmes.',
    );
  });

  it('si dice cómo está una cita sin respaldo, ofrece comprobarlo sin negar nada', async () => {
    const { servicio, anthropic } = montar();
    anthropic.chat
      .mockResolvedValueOnce(texto('Tu cita del viernes está cancelada.'))
      .mockResolvedValueOnce(texto('Listo, tu cita ya ha quedado cancelada.'));

    const r = await servicio.chat(CLIENTE, {
      texto: 'Hola, lo del viernes no puedo ir',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    expect(r.mensaje.texto).toBe(
      'Para no decirte nada equivocado, prefiero comprobarlo. ¿Quieres que te enseñe tus citas?',
    );
  });

  it('una reserva hecha hace varios turnos respalda «tu cita está confirmada»', async () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.ultimaEjecutada = {
      ref: 'p4',
      tipo: 'RESERVA',
      turno: 5,
      tarjeta: {
        tipo: 'confirmada',
        citas: [
          {
            id: 501,
            servicio: 'Manicura semipermanente',
            profesional: 'Andrea',
            hora: '16:30',
          },
        ],
        sede: 'Estudio Aura',
        direccion: null,
        fecha: 'viernes 27 de noviembre',
        total: '25 €',
        pago: 'En el local',
        recordatorio: null,
        prueba: false,
        avisos: [],
      },
    };
    const { servicio, anthropic } = montar({ contexto: ctx, turnos: 7 });
    anthropic.chat.mockResolvedValue(
      texto('¡Perfecto! Tu cita está confirmada para el viernes a las 16:30.'),
    );

    const r = await servicio.chat(CLIENTE, {
      texto: '¿Entonces quedo así?',
      conversacionId: 'conv-1',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(1);
    expect(r.mensaje.texto).toBe(
      '¡Perfecto! Tu cita está confirmada para el viernes a las 16:30.',
    );
  });

  it('pedir que confirme una reserva sin resumen delante también se corrige', async () => {
    const { servicio, anthropic } = montar();
    anthropic.chat
      .mockResolvedValueOnce(
        texto(
          'Te reservo la manicura el viernes a las 16:30 con Andrea. ¿Lo confirmas?',
        ),
      )
      .mockResolvedValueOnce(
        texto(
          'Te reservo la manicura el viernes a las 16:30 con Andrea. ¿Lo confirmas?',
        ),
      );

    const r = await servicio.chat(CLIENTE, {
      texto: 'Manicura el viernes por la tarde',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    expect(r.mensaje.texto).toBe(
      'Aún no he preparado esa reserva. Elige el servicio y la hora y te enseño el resumen para que lo confirmes.',
    );
  });

  it('una pregunta para aclarar algo no se corrige', async () => {
    const { servicio, anthropic } = montar();
    anthropic.chat.mockResolvedValue(
      texto('¿Me confirmas la ciudad en la que estás?'),
    );

    const r = await servicio.chat(CLIENTE, { texto: 'Busca una barbería' });

    expect(anthropic.chat).toHaveBeenCalledTimes(1);
    expect(r.mensaje.texto).toBe('¿Me confirmas la ciudad en la que estás?');
  });

  it('en inglés, el texto fijo en inglés', async () => {
    const { servicio, perfilService, anthropic } = montar();
    perfilService.calcularPerfil.mockResolvedValue({ ...perfil, idioma: 'en' });
    anthropic.chat.mockResolvedValue(texto("I've cancelled your appointment."));

    const r = await servicio.chat(CLIENTE, { texto: 'Hi' });

    expect(r.mensaje.texto).toBe(
      "I haven't cancelled any appointment yet. Tell me which one you want to cancel and I'll show it to you to confirm.",
    );
  });

  it('si escribe en inglés con la app en español, el texto fijo va en inglés', async () => {
    const { servicio, anthropic } = montar();
    anthropic.chat.mockResolvedValue(
      texto('Your appointment has been cancelled.'),
    );

    const r = await servicio.chat(CLIENTE, {
      texto: 'Can you cancel my appointment on Friday?',
    });

    expect(r.mensaje.texto).toBe(
      "So I don't tell you anything wrong, I'd rather check first. Shall I show you your appointments?",
    );
  });

  describe('sin tiempo para otra llamada', () => {
    let reloj = 0;
    beforeEach(() => {
      reloj = Date.now();
      jest.spyOn(Date, 'now').mockImplementation(() => reloj);
    });
    afterEach(() => jest.restoreAllMocks());

    it('pasados 45 s no se pide la revisión: va directo el texto fijo', async () => {
      const { servicio, anthropic } = montar();
      anthropic.chat.mockImplementation(() => {
        reloj += PRESUPUESTO_TURNO_MS + 1_000;
        return Promise.resolve(texto('Tu cita del viernes está cancelada.'));
      });

      const r = await servicio.chat(CLIENTE, { texto: 'Hola' });

      expect(anthropic.chat).toHaveBeenCalledTimes(1);
      expect(r.mensaje.texto).toMatch(/^Para no decirte nada equivocado/);
    });
  });
});

describe('respaldoDelTurno', () => {
  const conPropuesta = (): ContextoConversacion => {
    const ctx = contextoVacio();
    ctx.propuesta = {
      ref: 'p4',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00.000Z',
    };
    return ctx;
  };

  it('la propuesta pendiente respalda «te la he preparado» si no se eligió otra cosa', () => {
    expect(respaldoDelTurno([], conPropuesta()).pendiente).toBe('RESERVA');
  });

  /* APP-3 (msg3243): solo se ve la última tarjeta de huecos. Revisión de
     cc47555: sus servicios salen de los tramos (no del nombre partido por
     « + »), y sin tarjeta nueva, de los huecos de la memoria. */
  it('los servicios de los huecos son los de la última tarjeta, los dos si se buscaron juntos', () => {
    const tramoDe = (servicioId: number, servicio: string) => ({
      servicioId,
      servicio,
      profesionalId: 2,
      profesional: 'Andrea',
      inicio: '2099-11-27T15:30:00.000Z',
      fin: '2099-11-27T16:15:00.000Z',
      duracion: 45,
      importe: 25,
      moneda: 'EUR',
    });
    const huecoCon = (...tramos: ReturnType<typeof tramoDe>[]) => ({
      ref: 'h1',
      sedeId: 3,
      sede: 'Estudio Aura',
      dia: '2099-11-27',
      hora: '16:30',
      profesionalId: 2,
      profesional: 'Andrea',
      tramos,
    });
    const juntos: Tarjeta = {
      ...tarjetaHuecos,
      servicio: 'Corte de pelo + Manicura semipermanente',
    } as Tarjeta;
    const losDos = contextoVacio();
    losDos.huecos = [
      huecoCon(tramoDe(1, 'Corte de pelo'), tramoDe(2, 'Manicura semipermanente')),
    ];
    const uno = contextoVacio();
    uno.huecos = [huecoCon(tramoDe(1, 'Manicura semipermanente'))];
    const vacia = contextoVacio();

    /* La última tarjeta, con sus huecos en la memoria: por los tramos. */
    expect(respaldoDelTurno([tarjetaHuecos, juntos], losDos).serviciosDeLosHuecos).toEqual([
      'Corte de pelo',
      'Manicura semipermanente',
    ]);
    expect(respaldoDelTurno([juntos, tarjetaHuecos], uno).serviciosDeLosHuecos).toEqual([
      'Manicura semipermanente',
    ]);
    /* Un servicio que lleva « + » en su nombre es uno. */
    const conMas: Tarjeta = {
      ...tarjetaHuecos,
      servicio: 'Depilación Con Cera Pubis Completo + Perianal',
    } as Tarjeta;
    const depilacion = contextoVacio();
    depilacion.huecos = [huecoCon(tramoDe(57, 'Depilación Con Cera Pubis Completo + Perianal'))];
    expect(respaldoDelTurno([conMas], depilacion).serviciosDeLosHuecos).toEqual([
      'Depilación Con Cera Pubis Completo + Perianal',
    ]);
    /* Sin sus huecos en la memoria, su nombre entero. */
    expect(respaldoDelTurno([juntos], vacia).serviciosDeLosHuecos).toEqual([
      'Corte de pelo + Manicura semipermanente',
    ]);
    /* Lo que apuntó el turno al enseñarla manda (la memoria pudo vaciarse después). */
    expect(
      respaldoDelTurno([juntos], vacia, {
        serviciosDeLosHuecos: ['Corte de pelo', 'Manicura semipermanente'],
      }).serviciosDeLosHuecos,
    ).toEqual(['Corte de pelo', 'Manicura semipermanente']);
    /* Sin tarjeta en esta respuesta: los huecos de la memoria. */
    expect(respaldoDelTurno([], losDos).serviciosDeLosHuecos).toEqual([
      'Corte de pelo',
      'Manicura semipermanente',
    ]);
    expect(respaldoDelTurno([], vacia).serviciosDeLosHuecos).toEqual([]);
  });

  it('si tocó otro hueco u otra opción, o se enseñan huecos nuevos, la propuesta vieja no respalda nada', () => {
    expect(
      respaldoDelTurno([], conPropuesta(), { eligioAlgoNuevo: true }).pendiente,
    ).toBeNull();
    expect(
      respaldoDelTurno([tarjetaHuecos], conPropuesta()).pendiente,
    ).toBeNull();
  });

  it('una propuesta caducada no respalda nada; lo ejecutado vale en cualquier turno', () => {
    const ctx = conPropuesta();
    ctx.propuesta!.expiraEn = '2000-01-01T00:00:00.000Z';
    ctx.ultimaEjecutada = {
      ref: 'p1',
      tipo: 'CANCELACION',
      turno: 1,
      tarjeta: {
        tipo: 'cancelada',
        cita: {
          servicio: 'Manicura',
          sede: 'Estudio Aura',
          fecha: 'jueves 26',
          hora: '10:00',
        },
        prueba: false,
      },
    };
    expect(respaldoDelTurno([], ctx)).toMatchObject({
      pendiente: null,
      ejecutada: 'CANCELACION',
    });
    /* Un confirmar que no salió en este turno: lo de antes no respalda. */
    expect(
      respaldoDelTurno([], ctx, { confirmarSinExito: true }).ejecutada,
    ).toBeNull();
  });
});

describe('AsistenteBookmyService · textos fijos en el idioma de la app', () => {
  it('el tope del día, en inglés para una cuenta en inglés', async () => {
    const { servicio, anthropic } = montar({
      mensajesHoy: 81,
      idiomaCuenta: 'en',
    });
    const r = await servicio.chat(CLIENTE, { texto: 'Hi' });
    expect(anthropic.chat).not.toHaveBeenCalled();
    expect(r.mensaje.texto).toBe(textoTopeUsuario('en'));
  });

  it('sin proveedor de IA, el aviso en el idioma del perfil', async () => {
    const { servicio, config, perfilService } = montar();
    config.proveedor.mockReturnValue({
      nombre: null,
      modelo: null,
      claveConfigurada: false,
    });
    perfilService.calcularPerfil.mockResolvedValue({ ...perfil, idioma: 'en' });
    const r = await servicio.chat(CLIENTE, { texto: 'Hi' });
    expect(r.mensaje.texto).toBe(textoSinModelo('en'));
  });

  it('el 403 del asistente apagado, en inglés para una cuenta en inglés', async () => {
    const plataforma = montar({ configActiva: false, idiomaCuenta: 'en' });
    await expect(
      plataforma.servicio.chat(CLIENTE, { texto: 'Hi' }),
    ).rejects.toThrow(textoApagado('plataforma', 'en'));
    const suyo = montar({ preferencia: false, idiomaCuenta: 'en' });
    await expect(suyo.servicio.chat(CLIENTE, { texto: 'Hi' })).rejects.toThrow(
      textoApagado('usuario', 'en'),
    );
  });

  it('el estado se pide en el idioma de la cuenta', async () => {
    const { servicio, config } = montar({ idiomaCuenta: 'en' });
    await servicio.estado(CLIENTE);
    expect(config.estadoPara).toHaveBeenCalledWith(CLIENTE.userId, 'en');
  });
});

describe('AsistenteBookmyService · el idioma de este mensaje', () => {
  const dice = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });

  it('si escribe en inglés después de hablar en español, la nota del turno pide contestar en inglés', async () => {
    const { servicio, prisma, anthropic } = montar();
    /* El historial, del más reciente al más antiguo (como lo pide el servicio). */
    prisma.asistenteMensaje.findMany.mockResolvedValue([
      {
        rol: 'assistant',
        texto: '¡Hola! ¿Qué te apetece reservar?',
        tarjetas: null,
      },
      { rol: 'user', texto: 'Hola, busco una peluquería', tarjetas: null },
    ]);
    anthropic.chat.mockResolvedValue(dice('Sure! Which city are you in?'));

    await servicio.chat(CLIENTE, {
      texto: 'Can you find me a haircut for tomorrow?',
    });

    const { mensajes } = llamadaAlModelo(anthropic.chat, 0);
    expect(mensajes.map((m) => m.role)).toEqual([
      'system',
      'system',
      'user',
      'assistant',
      'user',
      'system',
    ]);
    expect(mensajes[5].content).toBe(notaDeIdioma('en'));
    expect(notaDeIdioma('en')).toMatch(
      /This message is in English: answer in English/,
    );
  });

  it('en español pide español; sin un idioma claro («ok») y sin conversación, no hay nota', async () => {
    const es = montar();
    es.anthropic.chat.mockResolvedValue(dice('Claro, ¿en qué ciudad?'));
    await es.servicio.chat(CLIENTE, {
      texto: 'Quiero cortarme el pelo mañana',
    });
    expect(llamadaAlModelo(es.anthropic.chat, 0).mensajes.at(-1)?.content).toBe(
      notaDeIdioma('es'),
    );

    const ok = montar();
    ok.anthropic.chat.mockResolvedValue(dice('¿Qué te apetece?'));
    await ok.servicio.chat(CLIENTE, { texto: 'ok' });
    expect(
      llamadaAlModelo(ok.anthropic.chat, 0).mensajes.map((m) => m.role),
    ).toEqual(['system', 'system', 'user']);
  });

  it('una sola palabra («thanks», «vale») no cambia el idioma', async () => {
    for (const texto of ['thanks', 'Vale', 'yes!']) {
      const m = montar();
      m.anthropic.chat.mockResolvedValue(dice('Perfecto.'));
      await m.servicio.chat(CLIENTE, { texto });
      expect(
        llamadaAlModelo(m.anthropic.chat, 0).mensajes.map((x) => x.role),
      ).toEqual(['system', 'system', 'user']);
    }
  });

  /* El historial en inglés; el toque llega con el texto de la app (en español). */
  const historialEnIngles = [
    {
      rol: 'assistant',
      texto: 'Tomorrow Lucía has 9:00 or 9:30. Which one suits you?',
      tarjetas: null,
    },
    {
      rol: 'user',
      texto: 'Can you find me a haircut for tomorrow?',
      tarjetas: null,
    },
  ];

  it('un toque en una tarjeta no pone la nota de su texto: sigue en el idioma de la conversación', async () => {
    const { servicio, prisma, anthropic } = montar();
    prisma.asistenteMensaje.findMany.mockResolvedValue(historialEnIngles);
    anthropic.chat.mockResolvedValue(dice('Great, 9:00 with Lucía it is.'));

    await servicio.chat(CLIENTE, {
      texto: 'Quiero el hueco de las 9:00 con Lucía',
      accion: { tipo: 'elegir_hueco', ref: 'h1' },
    });

    const notas = llamadaAlModelo(anthropic.chat, 0)
      .mensajes.filter((m) => m.role === 'system')
      .map((m) => m.content);
    expect(notas).not.toContain(notaDeIdioma('es'));
    expect(notas).not.toContain(notaDeIdioma('en'));
    expect(notas).toContain(notaDeIdiomaDeToque('en'));
  });

  it('los textos fijos de un toque van en el idioma de la conversación', async () => {
    const { servicio, prisma, anthropic } = montar();
    prisma.asistenteMensaje.findMany.mockResolvedValue(historialEnIngles);
    anthropic.chat.mockResolvedValue(dice(''));

    const r = await servicio.chat(CLIENTE, {
      texto: 'Quiero el hueco de las 9:00 con Lucía',
      accion: { tipo: 'elegir_hueco', ref: 'h1' },
    });

    expect(r.mensaje.texto).toBe(textoSinModelo('en'));
  });

  it('un toque lleva siempre la nota del idioma de la conversación, aunque coincida con el de su texto', async () => {
    const { servicio, prisma, anthropic } = montar();
    prisma.asistenteMensaje.findMany.mockResolvedValue([
      {
        rol: 'assistant',
        texto: 'Mañana Lucía tiene a las 9:00 o a las 9:30. ¿Cuál te va mejor?',
        tarjetas: null,
      },
      { rol: 'user', texto: 'Quiero cortarme el pelo mañana', tarjetas: null },
    ]);
    anthropic.chat.mockResolvedValue(dice('Perfecto, a las 9:00 con Lucía.'));

    await servicio.chat(CLIENTE, {
      texto: 'Quiero el hueco de las 9:00 con Lucía',
      accion: { tipo: 'elegir_hueco', ref: 'h1' },
    });

    const { mensajes } = llamadaAlModelo(anthropic.chat, 0);
    expect(mensajes.map((m) => m.role)).toEqual([
      'system',
      'system',
      'user',
      'assistant',
      'user',
      'system',
    ]);
    expect(mensajes.at(-1)?.content).toBe(notaDeIdiomaDeToque('es'));
  });
});

describe('AsistenteBookmyService · los huecos, en el día de su tarjeta', () => {
  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'queueMicrotask',
      ],
    });
    /* Miércoles 16 de diciembre de 2026, 10:00 en Madrid. */
    jest.setSystemTime(new Date('2026-12-16T09:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  const busca: LlmChatResult = {
    content: null,
    toolCalls: [
      {
        id: 't1',
        type: 'function',
        function: {
          name: 'buscar_huecos',
          arguments: '{"sede_id":3,"servicio_id":1,"fecha":"viernes"}',
        },
      },
    ],
    finishReason: 'tool_calls',
    model: 'claude',
  };
  const dice = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });
  /* buscar_huecos encuentra huecos el viernes 18. */
  const delViernes = () => {
    const m = montar();
    m.herramientas.ejecutar.mockResolvedValue({
      datos: { dia: '2026-12-18', huecos: [] },
      tarjetas: [tarjetaHuecos],
      resumen: 'huecos',
    });
    return m;
  };

  it('si pone los huecos del viernes en otro día, se le pide corregirlo una vez', async () => {
    const { servicio, anthropic } = delViernes();
    anthropic.chat
      .mockResolvedValueOnce(busca)
      .mockResolvedValueOnce(
        dice('Hay disponibilidad el jueves a las 16:30 con Andrea.'),
      )
      .mockResolvedValueOnce(
        dice('El viernes tengo libre a las 16:30 con Andrea. ¿Te va bien?'),
      );

    const r = await servicio.chat(CLIENTE, {
      texto: '¿Tenéis hueco el viernes?',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(3);
    expect(llamadaAlModelo(anthropic.chat, 2).mensajes.at(-2)?.content).toMatch(
      /^REVISIÓN DEL SISTEMA: .*huecos del viernes 18 de diciembre \(2026-12-18\)/,
    );
    expect(r.mensaje.texto).toBe(
      'El viernes tengo libre a las 16:30 con Andrea. ¿Te va bien?',
    );
  });

  it('si lo sigue diciendo, sale un texto fijo con el día de la tarjeta', async () => {
    const { servicio, anthropic } = delViernes();
    anthropic.chat
      .mockResolvedValueOnce(busca)
      .mockResolvedValueOnce(dice('I have 16:30 free on Thursday with Andrea.'))
      .mockResolvedValueOnce(dice('Thursday at 16:30 with Andrea is free.'));

    const r = await servicio.chat(CLIENTE, {
      texto: 'Do you have anything on Friday?',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(3);
    expect(r.mensaje.texto).toBe(
      "These are the free slots for Friday 18 December. Pick the time you prefer or tell me another day and I'll check it.",
    );
  });

  it('el día bien dicho no se toca (es y en)', async () => {
    for (const bien of [
      'El viernes 18 tengo libre a las 16:30 con Andrea.',
      'I have 16:30 free on Friday with Andrea.',
    ]) {
      const { servicio, anthropic } = delViernes();
      anthropic.chat
        .mockResolvedValueOnce(busca)
        .mockResolvedValueOnce(dice(bien));
      const r = await servicio.chat(CLIENTE, { texto: '¿Y el viernes?' });
      expect(anthropic.chat).toHaveBeenCalledTimes(2);
      expect(r.mensaje.texto).toBe(bien);
    }
  });
});

describe('AsistenteBookmyService · solo se ofrecen los extras de una herramienta', () => {
  const dice = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });
  const parafina: Tarjeta = {
    tipo: 'extra',
    servicioId: 2,
    servicio: 'Tratamiento de parafina',
    precio: '+8 €',
    duracion: '20 min',
    motivo: 'similar',
    etiqueta: 'Te puede interesar',
  };

  it('BUG-APP2-01: un extra con precio que nadie ofreció se corrige y, si sigue, sale sin él', async () => {
    const { servicio, anthropic } = montar();
    const inventado =
      'Before finalizing your reservation, would you like to add a hair treatment for just €10?';
    anthropic.chat
      .mockResolvedValueOnce(dice(inventado))
      .mockResolvedValueOnce(dice(inventado));

    const r = await servicio.chat(CLIENTE, {
      texto: 'I want a haircut tomorrow at 10',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    expect(llamadaAlModelo(anthropic.chat, 1).mensajes.at(-2)?.content).toMatch(
      /^REVISIÓN DEL SISTEMA: .*llama a sugerir_extra/,
    );
    expect(r.mensaje.texto).toBe(
      "I'll carry on with what you chose, without adding anything else. If you want another service, tell me which one and I'll check if it fits right after.",
    );
  });

  it('el extra de una tarjeta anterior, aún sin contestar, sí se puede ofrecer', async () => {
    const { servicio, prisma, anthropic } = montar();
    prisma.asistenteMensaje.findMany.mockResolvedValue([
      { rol: 'assistant', texto: 'Te puede interesar:', tarjetas: [parafina] },
      { rol: 'user', texto: 'A las 16:30 con Andrea', tarjetas: null },
    ]);
    anthropic.chat.mockResolvedValue(dice('¿Te añado la parafina por 8 €?'));

    const r = await servicio.chat(CLIENTE, { texto: '¿Cuánto dura?' });

    expect(anthropic.chat).toHaveBeenCalledTimes(1);
    expect(r.mensaje.texto).toBe('¿Te añado la parafina por 8 €?');
  });

  it('después de una reserva hecha, el extra de antes ya no respalda nada', () => {
    const confirmada: Tarjeta = {
      tipo: 'confirmada',
      citas: [],
      sede: 'Estudio Aura',
      direccion: null,
      fecha: 'viernes 27 de noviembre',
      total: '25 €',
      pago: 'Pagas en el local',
      recordatorio: null,
      prueba: false,
      avisos: [],
    };
    expect(
      extrasPendientes([
        { rol: 'user', tarjetas: null },
        { rol: 'assistant', tarjetas: [parafina] },
      ]),
    ).toEqual([8]);
    expect(
      extrasPendientes([
        { rol: 'assistant', tarjetas: [parafina] },
        { rol: 'assistant', tarjetas: [confirmada] },
      ]),
    ).toEqual([]);
  });
});

describe('AsistenteBookmyService · un Confirmar repetido no gasta el tope', () => {
  it('se guarda marcado y los topes del día no lo cuentan', async () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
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
        prueba: false,
        avisos: [],
      },
    };
    const { servicio, prisma, anthropic, creados } = montar({
      contexto: ctx,
      turnos: 3,
    });
    const guardados = creados as Array<
      MensajeGuardado & { herramientas?: unknown }
    >;
    /* Como en la base de datos: 5 de antes y los de este chat que cuenten. */
    const filtros: Array<{ rol?: string; herramientas?: unknown }> = [];
    prisma.asistenteMensaje.count.mockImplementation(
      (q: { where: { rol?: string; herramientas?: unknown } }) => {
        filtros.push(q.where);
        return Promise.resolve(
          5 +
            guardados.filter(
              (m) =>
                m.rol === 'user' &&
                (q.where.herramientas === undefined ||
                  m.herramientas === undefined),
            ).length,
        );
      },
    );

    const r = await servicio.chat(CLIENTE, {
      texto: 'Confirmar',
      conversacionId: 'conv-1',
      accion: { tipo: 'confirmar', ref: 'p4' },
    });

    expect(anthropic.chat).not.toHaveBeenCalled();
    expect(r.mensaje.texto).toBe('Esa reserva ya está hecha.');
    /* 80 − 5: el toque repetido no resta. */
    expect(r.restantesHoy).toBe(75);
    expect(guardados[0]).toMatchObject({
      rol: 'user',
      herramientas: [
        { herramienta: 'confirmar (botón)', resumen: CONFIRMAR_REPETIDO },
      ],
    });
    /* El del usuario y el de toda la plataforma. */
    expect(filtros.map((f) => [f.rol, f.herramientas])).toEqual([
      ['user', { equals: Prisma.DbNull }],
      ['user', { equals: Prisma.DbNull }],
    ]);
  });

  it('un mensaje normal sí cuenta', async () => {
    const { servicio, prisma, anthropic, creados } = montar();
    const guardados = creados as Array<
      MensajeGuardado & { herramientas?: unknown }
    >;
    prisma.asistenteMensaje.count.mockImplementation(() =>
      Promise.resolve(
        5 +
          guardados.filter(
            (m) => m.rol === 'user' && m.herramientas === undefined,
          ).length,
      ),
    );
    anthropic.chat.mockResolvedValue({
      content: 'Hola, ¿qué te apetece?',
      finishReason: 'stop',
      model: 'claude',
    });
    const r = await servicio.chat(CLIENTE, { texto: 'Hola' });
    expect(r.restantesHoy).toBe(74);
  });
});

describe('respaldoDelTurno · huecos y extras', () => {
  it('los huecos de la respuesta: sus días, sus horas y hoy en el huso del usuario', () => {
    /* 00:30 del 26 de noviembre en Madrid. */
    const r = respaldoDelTurno(
      [tarjetaHuecos],
      contextoVacio(),
      { diasDeHuecos: ['2026-11-27', '2026-11-27'], zona: 'Europe/Madrid' },
      Date.parse('2026-11-25T23:30:00Z'),
    );
    expect(r.huecos).toEqual({
      dias: ['2026-11-27'],
      horas: ['16:30'],
      hoy: '2026-11-26',
    });
    expect(respaldoDelTurno([], contextoVacio()).huecos).toBeNull();
  });

  it('los extras: el de la tarjeta de esta respuesta y los pendientes', () => {
    const extra: Tarjeta = {
      tipo: 'extra',
      servicioId: 2,
      servicio: 'Tratamiento de parafina',
      precio: '+8 €',
      duracion: '20 min',
      motivo: 'similar',
      etiqueta: 'Te puede interesar',
    };
    expect(
      respaldoDelTurno([extra], contextoVacio(), { extrasPendientes: [18] })
        .extras,
    ).toEqual([8, 18]);
  });

  it('los precios que el chat ya enseña: las tarjetas, lo elegido y lo elegido más el extra', () => {
    const extra: Tarjeta = {
      tipo: 'extra',
      servicioId: 2,
      servicio: 'Tratamiento de parafina',
      precio: '+8 €',
      duracion: '20 min',
      motivo: 'similar',
      etiqueta: 'Te puede interesar',
    };
    const ctx = contextoVacio();
    ctx.huecos = [
      {
        ref: 'h1',
        sedeId: 3,
        sede: 'Demo Centro',
        dia: '2026-12-18',
        hora: '10:00',
        profesionalId: 10,
        profesional: 'Lucía',
        tramos: [
          {
            servicioId: 1,
            servicio: 'Corte de pelo',
            profesionalId: 10,
            profesional: 'Lucía',
            inicio: '2026-12-18T09:00:00.000Z',
            fin: '2026-12-18T09:30:00.000Z',
            duracion: 30,
            importe: 25,
            moneda: 'EUR',
          },
        ],
      },
    ];
    const importes = respaldoDelTurno([extra], ctx).importes;
    expect(importes).toEqual(expect.arrayContaining([25, 33]));
    expect(importes).not.toContain(8);
    /* Un dato que falta no rompe nada. */
    expect(() =>
      respaldoDelTurno(
        [{ tipo: 'resumen' } as unknown as Tarjeta],
        leerContexto({ huecos: [{ ref: 'h2' }] }),
      ),
    ).not.toThrow();
  });
});

describe('AsistenteBookmyService · un día sin huecos, solo si lo ha buscado', () => {
  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'queueMicrotask',
      ],
    });
    /* Miércoles 16 de diciembre de 2026, 10:00 en Madrid. */
    jest.setSystemTime(new Date('2026-12-16T09:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  const dice = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });
  /* buscar_huecos mira solo el viernes 18 y no encuentra nada. */
  const buscaElViernes: LlmChatResult = {
    content: null,
    toolCalls: [
      {
        id: 't1',
        type: 'function',
        function: {
          name: 'buscar_huecos',
          arguments:
            '{"sede_id":3,"servicio_id":1,"fecha":"viernes","solo_ese_dia":true}',
        },
      },
    ],
    finishReason: 'tool_calls',
    model: 'claude',
  };

  it('sin buscarlo en esta respuesta, se le pide buscarlo antes', async () => {
    const { servicio, anthropic } = montar();
    anthropic.chat
      .mockResolvedValueOnce(
        dice('El viernes está completo. ¿Te busco otro día?'),
      )
      .mockResolvedValueOnce(dice('¿Para qué servicio miro el viernes?'));

    const r = await servicio.chat(CLIENTE, {
      texto: '¿Tenéis hueco el viernes?',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    expect(llamadaAlModelo(anthropic.chat, 1).mensajes.at(-2)?.content).toMatch(
      /^REVISIÓN DEL SISTEMA: .*Llama a buscar_huecos con fecha 2026-12-18/,
    );
    expect(r.mensaje.texto).toBe('¿Para qué servicio miro el viernes?');
  });

  it('si lo sigue diciendo, sale un texto fijo que ofrece mirarlo', async () => {
    const { servicio, anthropic } = montar();
    anthropic.chat
      .mockResolvedValueOnce(dice('El viernes está completo.'))
      .mockResolvedValueOnce(dice('Lo siento, el viernes no hay huecos.'));

    const r = await servicio.chat(CLIENTE, {
      texto: '¿Tenéis hueco el viernes?',
    });

    expect(r.mensaje.texto).toBe(
      'Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que lo compruebe para el viernes 18 de diciembre?',
    );
  });

  it('el día que miró buscar_huecos, aunque no encontrara nada, sí lo puede decir', async () => {
    const { servicio, anthropic, herramientas } = montar();
    herramientas.ejecutar.mockResolvedValue({
      datos: { huecos: [], nota: 'No queda ningún hueco el viernes 18.' },
      tarjetas: [],
      resumen: 'huecos: ninguno',
    });
    anthropic.chat
      .mockResolvedValueOnce(buscaElViernes)
      .mockResolvedValueOnce(
        dice('El viernes no queda ningún hueco. ¿Miro el sábado?'),
      );

    const r = await servicio.chat(CLIENTE, {
      texto: '¿Tenéis hueco el viernes?',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    expect(r.mensaje.texto).toBe(
      'El viernes no queda ningún hueco. ¿Miro el sábado?',
    );
  });
});

describe('diasBuscados', () => {
  const hoy = '2026-12-16';

  it('con huecos: del día pedido al de los huecos', () => {
    expect(
      diasBuscados(
        { fecha: 'hoy' },
        { dia: '2026-12-18', dia_pedido_sin_hueco: '2026-12-16' },
        hoy,
      ),
    ).toEqual(['2026-12-16', '2026-12-17', '2026-12-18']);
    expect(
      diasBuscados({}, { dia: '2026-12-18', dia_pedido_sin_hueco: null }, hoy),
    ).toEqual(['2026-12-18']);
  });

  it('sin huecos: toda la ventana que miró', () => {
    expect(
      diasBuscados(
        { fecha: 'viernes', solo_ese_dia: true },
        { huecos: [], nota: 'No queda ningún hueco.' },
        hoy,
      ),
    ).toEqual(['2026-12-18']);
    const ventana = diasBuscados({ fecha: 'viernes' }, { huecos: [] }, hoy);
    expect(ventana).toHaveLength(14);
    expect([ventana[0], ventana.at(-1)]).toEqual(['2026-12-18', '2026-12-31']);
    expect(diasBuscados({}, { huecos: [] }, hoy)[0]).toBe(hoy);
  });

  it('el día que dice la herramienta manda sobre la fecha del modelo (se corrigió al de su mensaje)', () => {
    /* Pidió «mañana» (por «por la mañana»), pero se buscó el miércoles. */
    expect(
      diasBuscados(
        { fecha: 'mañana', solo_ese_dia: true },
        { huecos: [], dia_pedido: '2026-12-23' },
        hoy,
      ),
    ).toEqual(['2026-12-23']);
    expect(
      diasBuscados(
        { fecha: 'mañana' },
        { dia: '2026-12-24', dia_pedido: '2026-12-23' },
        hoy,
      ),
    ).toEqual(['2026-12-23', '2026-12-24']);
  });

  it('con un error o una fecha que no entiende, ninguno', () => {
    expect(
      diasBuscados({ fecha: 'viernes' }, { error: 'Faltan sede_id.' }, hoy),
    ).toEqual([]);
    expect(diasBuscados({ fecha: 'el otro' }, { huecos: [] }, hoy)).toEqual([]);
    expect(diasBuscados({}, null, hoy)).toEqual([]);
  });
});

describe('respaldoDelTurno · los datos de cada reserva', () => {
  const AHORA = Date.parse('2026-12-16T09:00:00Z');
  const tramo = (
    servicio: string,
    inicio: string,
    importe: number,
  ): TramoGuardado => ({
    servicioId: 1,
    servicio,
    profesionalId: 10,
    profesional: 'Lucía',
    inicio,
    fin: inicio,
    duracion: 30,
    importe,
    moneda: 'EUR',
  });
  const conPropuesta = (): ContextoConversacion => {
    const ctx = contextoVacio();
    ctx.propuesta = {
      ref: 'p1',
      tipo: 'RESERVA',
      turno: 1,
      expiraEn: '2099-01-01T00:00:00.000Z',
      sede: 'Demo Centro',
      dia: '2026-12-18',
      hora: '10:00',
      tramos: [
        tramo('Corte de pelo', '2026-12-18T09:00:00.000Z', 18),
        tramo('Manicura', '2026-12-18T09:30:00.000Z', 25),
      ],
      total: 43,
      moneda: 'EUR',
    };
    return ctx;
  };
  const confirmada: TarjetaConfirmada = {
    tipo: 'confirmada',
    citas: [
      {
        id: 900,
        servicio: 'Corte de pelo',
        profesional: 'Lucía',
        hora: '10:00',
      },
    ],
    sede: 'Demo Centro',
    direccion: null,
    fecha: 'viernes 18 de diciembre',
    total: '18 €',
    pago: 'Pagas en el local',
    recordatorio: null,
    prueba: false,
    avisos: [],
  };

  it('la propuesta: cada servicio a su hora, sus importes y el total', () => {
    expect(respaldoDelTurno([], conPropuesta(), {}, AHORA).propuesta).toEqual({
      citas: [
        { servicio: 'Corte de pelo', hora: '10:00' },
        { servicio: 'Manicura', hora: '10:30' },
      ],
      importes: [18, 25, 43],
      total: null,
      precio: { importe: 43, moneda: 'EUR' },
      dia: '2026-12-18',
      fecha: null,
      sede: 'Demo Centro',
    });
    /* Si eligió otra cosa, la de antes ya no cuenta (salvo con su resumen). */
    expect(
      respaldoDelTurno([], conPropuesta(), { eligioAlgoNuevo: true }, AHORA)
        .propuesta,
    ).toBeNull();
    /* A medias (sin tramos ni hora) no rompe nada. */
    const aMedias = contextoVacio();
    aMedias.propuesta = {
      ref: 'p4',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00.000Z',
    };
    expect(respaldoDelTurno([], aMedias, {}, AHORA).propuesta?.citas).toEqual(
      [],
    );
  });

  it('lo reservado en esta respuesta, lo último ejecutado y sus citas', () => {
    const ctx = contextoVacio();
    ctx.ultimaEjecutada = {
      ref: 'p1',
      tipo: 'RESERVA',
      turno: 1,
      tarjeta: confirmada,
    };
    const r = respaldoDelTurno([confirmada, tarjetaHuecos], ctx, {}, AHORA);
    /* El día y el precio, para decirlos en el idioma de la respuesta. */
    expect(r.confirmada).toEqual({
      citas: [{ servicio: 'Corte de pelo', hora: '10:00' }],
      importes: [18],
      total: '18 €',
      precio: { importe: 18, moneda: 'EUR' },
      dia: '2026-12-18',
      fecha: 'viernes 18 de diciembre',
      sede: 'Demo Centro',
    });
    expect(r.anterior).toEqual(r.confirmada);
    expect(r.susCitas).toBeNull();
    /* Un confirmar que no salió en este turno: lo de antes no cuenta. */
    expect(
      respaldoDelTurno([], ctx, { confirmarSinExito: true }, AHORA).anterior,
    ).toBeNull();
    const citas: Tarjeta = {
      tipo: 'citas',
      citas: [
        {
          ref: 'c1',
          id: 870,
          servicio: 'Manicura',
          sede: 'Estudio Aura',
          fecha: 'el viernes 27',
          hora: '16:30',
          profesional: 'Andrea',
          estado: 'Confirmada',
        },
      ],
    };
    expect(respaldoDelTurno([citas], ctx, {}, AHORA).susCitas?.citas).toEqual([
      { servicio: 'Manicura', hora: '16:30' },
    ]);
  });

  it('lo buscado solo si se sabe, y si quedan opciones o huecos de antes', () => {
    expect(
      respaldoDelTurno([], contextoVacio(), {}, AHORA).busqueda,
    ).toBeNull();
    expect(
      respaldoDelTurno(
        [],
        contextoVacio(),
        { diasBuscados: ['2026-12-18', '2026-12-18'], zona: 'Europe/Madrid' },
        AHORA,
      ).busqueda,
    ).toEqual({ dias: ['2026-12-18'], hoy: '2026-12-16' });
    const ctx = contextoVacio();
    expect(respaldoDelTurno([], ctx, {}, AHORA).opcionesAntes).toBe(false);
    ctx.huecos = [
      {
        ref: 'h1',
        sedeId: 3,
        sede: 'Demo Centro',
        dia: '2026-12-18',
        hora: '10:00',
        profesionalId: 10,
        profesional: 'Lucía',
        tramos: [],
      },
    ];
    expect(respaldoDelTurno([], ctx, {}, AHORA).opcionesAntes).toBe(true);
  });
});

describe('respaldoDelTurno · cancelaciones, sus citas y lo hecho antes', () => {
  const AHORA = Date.parse('2026-12-16T09:00:00Z');
  const corte = {
    servicio: 'Corte de pelo',
    sede: 'Estudio Aura',
    fecha: 'el miércoles 23',
    hora: '10:30',
  };
  const datosDelCorte = {
    citas: [{ servicio: 'Corte de pelo', hora: '10:30' }],
    importes: [],
    total: null,
    dia: '2026-12-23',
    fecha: 'el miércoles 23',
    sede: 'Estudio Aura',
  };
  const cancelada: TarjetaCancelada = {
    tipo: 'cancelada',
    cita: corte,
    prueba: false,
  };
  const reservada = (
    citas: Array<{ servicio: string; hora: string }>,
    total = '18 €',
  ): TarjetaConfirmada => ({
    tipo: 'confirmada',
    citas: citas.map((c, i) => ({ id: 900 + i, profesional: 'Lucía', ...c })),
    sede: 'Estudio Aura',
    direccion: null,
    fecha: 'miércoles 23 de diciembre',
    total,
    pago: 'Pagas en el local',
    recordatorio: null,
    prueba: false,
    avisos: [],
  });
  const enMemoria = (id: number, resumen: string) => ({
    ref: `c${id}`,
    id,
    resumen,
  });

  it('la cita preparada para cancelar: la de su tarjeta, la de la propuesta o la de la memoria', () => {
    const tarjeta: Tarjeta = {
      tipo: 'cancelacion',
      propuesta: 'p5',
      cita: { ...corte, profesional: 'Lucía' },
      prueba: false,
    };
    expect(
      respaldoDelTurno([tarjeta], contextoVacio(), {}, AHORA).cancelacion,
    ).toEqual(datosDelCorte);
    const ctx = contextoVacio();
    ctx.propuesta = {
      ref: 'p5',
      tipo: 'CANCELACION',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00.000Z',
      citaId: 870,
      cita: { ...corte, profesional: 'Lucía' },
    };
    expect(respaldoDelTurno([], ctx, {}, AHORA).cancelacion).toEqual(
      datosDelCorte,
    );
    /* Sin la cita en la propuesta: la de la memoria con ese id. */
    delete ctx.propuesta.cita;
    ctx.citas = [
      enMemoria(
        870,
        'Corte de pelo en Estudio Aura, el miércoles 23 a las 10:30 con Lucía',
      ),
    ];
    expect(respaldoDelTurno([], ctx, {}, AHORA).cancelacion).toEqual({
      ...datosDelCorte,
      fecha: null,
    });
    /* Si eligió otra cosa, la cancelación pendiente ya no cuenta. */
    expect(
      respaldoDelTurno([], ctx, { eligioAlgoNuevo: true }, AHORA).cancelacion,
    ).toBeNull();
  });

  it('sus citas: las de su tarjeta, las de la memoria y la que sigue tras cancelar otra, sin la cancelada ahora', () => {
    const ctx = contextoVacio();
    ctx.citas = [
      enMemoria(
        871,
        'Manicura en Estudio Aura, el lunes 21 a las 17:00 con Andrea',
      ),
      enMemoria(
        870,
        'Corte de pelo en Estudio Aura, el miércoles 23 a las 10:30 con Lucía',
      ),
    ];
    const citas: Tarjeta = {
      tipo: 'citas',
      citas: [
        {
          ref: 'c1',
          id: 872,
          servicio: 'Pedicura',
          sede: 'Estudio Aura',
          fecha: 'el viernes 18',
          hora: '12:00',
          profesional: 'Andrea',
          estado: 'Confirmada',
        },
      ],
    };
    const r = respaldoDelTurno(
      [citas, cancelada],
      ctx,
      {
        sigueReservada: {
          ref: 'c2',
          servicio: 'Manicura semipermanente',
          dia: '2026-12-23',
          hora: '11:30',
        },
      },
      AHORA,
    );
    expect(r.cancelada).toEqual(datosDelCorte);
    expect(r.conocidas).toEqual([
      {
        citas: [{ servicio: 'Pedicura', hora: '12:00' }],
        importes: [],
        total: null,
        dia: '2026-12-18',
        fecha: 'el viernes 18',
        sede: 'Estudio Aura',
      },
      {
        citas: [{ servicio: 'Manicura', hora: '17:00' }],
        importes: [],
        total: null,
        dia: '2026-12-21',
        fecha: null,
        sede: 'Estudio Aura',
      },
      {
        citas: [{ servicio: 'Manicura semipermanente', hora: '11:30' }],
        importes: [],
        total: null,
        dia: '2026-12-23',
        fecha: null,
        sede: null,
      },
    ]);
  });

  it('lo reservado y cancelado antes: cada reserva entera y cita a cita, sin las canceladas después', () => {
    const dos = reservada(
      [
        { servicio: 'Corte de pelo', hora: '10:30' },
        { servicio: 'Manicura', hora: '11:00' },
      ],
      '43 €',
    );
    const enteras = respaldoDelTurno(
      [],
      contextoVacio(),
      { hechasAntes: [dos] },
      AHORA,
    ).reservasHechas;
    expect(enteras).toHaveLength(3);
    expect(enteras?.[0]).toMatchObject({
      total: '43 €',
      precio: { importe: 43, moneda: 'EUR' },
      dia: '2026-12-23',
    });
    /* Cada cita sola, sin el total de las dos. */
    expect(enteras?.[2]).toEqual({
      citas: [{ servicio: 'Manicura', hora: '11:00' }],
      importes: [],
      total: null,
      dia: '2026-12-23',
      fecha: 'miércoles 23 de diciembre',
      sede: 'Estudio Aura',
    });

    /* El corte se canceló después: solo queda la manicura. */
    const r = respaldoDelTurno(
      [],
      contextoVacio(),
      { hechasAntes: [dos, cancelada] },
      AHORA,
    );
    expect(r.reservasHechas).toEqual([enteras?.[2]]);
    expect(r.cancelacionesHechas).toEqual([datosDelCorte]);

    /* Cancelado en esta respuesta: tampoco cuenta como reservado. */
    expect(
      respaldoDelTurno(
        [cancelada],
        contextoVacio(),
        {
          hechasAntes: [
            reservada([{ servicio: 'Corte de pelo', hora: '10:30' }]),
          ],
        },
        AHORA,
      ).reservasHechas,
    ).toEqual([]);

    /* Un confirmar que no salió en este turno: lo de antes no respalda. */
    const sinExito = respaldoDelTurno(
      [],
      contextoVacio(),
      { hechasAntes: [dos, cancelada], confirmarSinExito: true },
      AHORA,
    );
    expect(sinExito.reservasHechas).toEqual([]);
    expect(sinExito.cancelacionesHechas).toEqual([]);
    /* Pero los textos fijos no dicen que aún no se ha hecho nada. */
    expect(sinExito.hechoEnElChat).toEqual(['RESERVA', 'CANCELACION']);
    /* Lo de antes sí respalda la frase que lo nombra: la manicura que
       queda va con las citas que conoce y el corte, con las canceladas. */
    expect(sinExito.conocidas).toContainEqual(enteras?.[2]);
    expect(sinExito.canceladasAntes).toEqual([datosDelCorte]);
    expect(
      afirmacionSinRespaldo(
        'No he podido reservar el masaje. Tu manicura del miércoles 23 a las 11:00 sigue reservada.',
        sinExito,
      ),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(
        'Tu corte del miércoles 23 a las 10:30 ya está cancelado.',
        sinExito,
      ),
    ).toBeNull();
    /* Una frase sin datos puede ser lo que no salió: no la respalda. */
    expect(
      afirmacionSinRespaldo('¡Listo, tu cita está confirmada!', sinExito)?.tipo,
    ).toBe('cita_confirmada');
    /* Sin confirmar que falle, nada de eso: lo de antes ya respalda. */
    expect(
      respaldoDelTurno([], contextoVacio(), { hechasAntes: [dos] }, AHORA)
        .canceladasAntes,
    ).toBeUndefined();
  });

  it('tras un confirmar que no sale, la última hecha también cuenta, aunque no esté en el historial', () => {
    const ctx = contextoVacio();
    ctx.ultimaEjecutada = {
      ref: 'p5',
      tipo: 'CANCELACION',
      turno: 2,
      tarjeta: cancelada,
    };
    expect(
      respaldoDelTurno([], ctx, { confirmarSinExito: true }, AHORA)
        .canceladasAntes,
    ).toEqual([{ ...datosDelCorte, dia: '2026-12-23' }]);
  });

  it('la memoria de sus citas se lee desde el día en que las miró', () => {
    const ctx = contextoVacio();
    ctx.citas = [
      enMemoria(
        870,
        'Corte de pelo en Estudio Aura, mañana a las 10:00 con Lucía',
      ),
    ];
    /* Las miró ayer (día 15): su «mañana» es hoy, el 16. */
    const deAyer = respaldoDelTurno(
      [],
      ctx,
      { zona: 'Europe/Madrid', diaDeSusCitas: '2026-12-15' },
      AHORA,
    );
    expect(deAyer.conocidas?.[0]?.dia).toBe('2026-12-16');
    expect(
      afirmacionSinRespaldo(
        'Recuerda que tu corte de hoy a las 10:00 en Estudio Aura sigue reservado.',
        deAyer,
      ),
    ).toBeNull();
    expect(
      afirmacionSinRespaldo(
        'Recuerda que tu corte de mañana a las 10:00 en Estudio Aura sigue reservado.',
        deAyer,
      )?.tipo,
    ).toBe('cita_confirmada');
    /* Sin saber cuándo las miró, desde hoy, como antes. */
    expect(
      respaldoDelTurno([], ctx, { zona: 'Europe/Madrid' }, AHORA).conocidas?.[0]
        ?.dia,
    ).toBe('2026-12-17');
  });

  it('diaDeSusCitas: el día, en su huso, del último mensaje que enseñó sus citas', () => {
    const citas = [{ tipo: 'citas', citas: [] }];
    const mensajes = [
      {
        rol: 'assistant',
        tarjetas: citas,
        createdAt: new Date('2026-12-16T23:30:00Z'),
      },
      {
        rol: 'user',
        tarjetas: null,
        createdAt: new Date('2026-12-17T09:00:00Z'),
      },
      {
        rol: 'assistant',
        tarjetas: [tarjetaHuecos],
        createdAt: new Date('2026-12-17T09:01:00Z'),
      },
    ];
    /* 23:30 en UTC: ya es el 17 en Madrid y aún el 16 en Bogotá. */
    expect(diaDeSusCitas(mensajes, 'Europe/Madrid')).toBe('2026-12-17');
    expect(diaDeSusCitas(mensajes, 'America/Bogota')).toBe('2026-12-16');
    expect(diaDeSusCitas(mensajes.slice(1), 'Europe/Madrid')).toBeNull();
    /* Sin la hora del mensaje, no se sabe. */
    expect(
      diaDeSusCitas([{ rol: 'assistant', tarjetas: citas }], 'Europe/Madrid'),
    ).toBeNull();
  });

  it('«mañana» en una tarjeta de otro turno no dice qué día es; en la de esta respuesta, sí', () => {
    const deManana: TarjetaCancelada = {
      tipo: 'cancelada',
      cita: { ...corte, fecha: 'mañana' },
      prueba: false,
    };
    const ctx = contextoVacio();
    ctx.ultimaEjecutada = {
      ref: 'p5',
      tipo: 'CANCELACION',
      turno: 1,
      tarjeta: deManana,
    };
    expect(
      respaldoDelTurno([], ctx, { hechasAntes: [deManana] }, AHORA),
    ).toMatchObject({
      anterior: { dia: null, fecha: null },
      cancelacionesHechas: [{ dia: null, fecha: null }],
    });
    expect(respaldoDelTurno([deManana], ctx, {}, AHORA)).toMatchObject({
      cancelada: { dia: '2026-12-17', fecha: 'mañana' },
      anterior: { dia: '2026-12-17', fecha: 'mañana' },
    });
  });

  it('las sedes que salen en el chat: las de las tarjetas y las de la memoria', () => {
    const ctx = contextoVacio();
    ctx.ultimaSede = { id: 3, nombre: 'Estudio Aura' };
    ctx.huecos = [
      {
        ref: 'h1',
        sedeId: 4,
        sede: 'Demo Centro',
        dia: '2026-12-18',
        hora: '10:00',
        profesionalId: 10,
        profesional: 'Lucía',
        tramos: [],
      },
    ];
    expect(
      respaldoDelTurno([cancelada, tarjetaHuecos], ctx, {}, AHORA).sedes,
    ).toEqual(['Estudio Aura', 'Demo Centro']);
  });

  it('hechasEnMensajes: las tarjetas de lo reservado y lo cancelado, de la más antigua a la última', () => {
    const una = reservada([{ servicio: 'Corte de pelo', hora: '10:30' }]);
    expect(
      hechasEnMensajes([
        { rol: 'user', tarjetas: [una] },
        { rol: 'assistant', tarjetas: [tarjetaHuecos, una] },
        { rol: 'assistant', tarjetas: null },
        { rol: 'assistant', tarjetas: [cancelada] },
      ]),
    ).toEqual([una, cancelada]);
  });
});

describe('AsistenteBookmyService · la revisión mira lo hecho antes y los botones', () => {
  const texto = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });
  const reservadaAntes: TarjetaConfirmada = {
    tipo: 'confirmada',
    citas: [
      {
        id: 900,
        servicio: 'Corte de pelo',
        profesional: 'Lucía',
        hora: '10:30',
      },
    ],
    sede: 'Estudio Aura',
    direccion: null,
    fecha: 'miércoles 23 de diciembre',
    total: '18 €',
    pago: 'Pagas en el local',
    recordatorio: null,
    prueba: false,
    avisos: [],
  };
  const conHistorial = () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    const m = montar({ contexto: ctx, turnos: 6 });
    /* Del más reciente al más antiguo: la reserva se hizo hace dos turnos. */
    m.prisma.asistenteMensaje.findMany.mockResolvedValue([
      { rol: 'assistant', texto: '¿Te ayudo con algo más?', tarjetas: null },
      { rol: 'user', texto: 'Gracias', tarjetas: null },
      {
        rol: 'assistant',
        texto: '¡Hecho! Te esperamos.',
        tarjetas: [reservadaAntes],
      },
      { rol: 'user', texto: 'Confirmar', tarjetas: null },
    ]);
    return m;
  };

  it('una reserva de hace varios turnos (su tarjeta en el historial) respalda «tu corte está confirmado» con sus datos', async () => {
    const { servicio, anthropic } = conHistorial();
    anthropic.chat.mockResolvedValue(
      texto('Sí, tu corte de pelo de las 10:30 está confirmado.'),
    );

    const r = await servicio.chat(CLIENTE, {
      texto: '¿Entonces quedo así?',
      conversacionId: 'conv-1',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(1);
    expect(r.mensaje.texto).toBe(
      'Sí, tu corte de pelo de las 10:30 está confirmado.',
    );
  });

  it('con otra hora, se revisa una vez', async () => {
    const { servicio, anthropic } = conHistorial();
    anthropic.chat
      .mockResolvedValueOnce(
        texto('Sí, tu corte de pelo de las 11:30 está confirmado.'),
      )
      .mockResolvedValueOnce(
        texto('Sí, tu corte de pelo de las 10:30 está confirmado.'),
      );

    const r = await servicio.chat(CLIENTE, {
      texto: '¿Entonces quedo así?',
      conversacionId: 'conv-1',
    });

    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    expect(r.mensaje.texto).toBe(
      'Sí, tu corte de pelo de las 10:30 está confirmado.',
    );
  });

  it('si solo sobra la frase de un botón que no hay, se quita esa frase y lo demás se queda', async () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.propuesta = {
      ref: 'p4',
      tipo: 'RESERVA',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00Z',
    };
    const { servicio, anthropic, herramientas } = montar({
      contexto: ctx,
      turnos: 3,
    });
    herramientas.ejecutar.mockResolvedValue({
      datos: { ok: true },
      tarjetas: [reservadaAntes],
      resumen: 'reserva 900',
    });
    anthropic.chat.mockResolvedValue(
      texto(
        '¡Listo! Te he reservado el corte de pelo a las 10:30. Te dejo un botón para pagar con tarjeta.',
      ),
    );

    const r = await servicio.chat(CLIENTE, {
      texto: 'Confirmar',
      conversacionId: 'conv-1',
      accion: { tipo: 'confirmar', ref: 'p4' },
    });

    /* Una revisión y, como lo sigue diciendo, fuera esa frase. */
    expect(anthropic.chat).toHaveBeenCalledTimes(2);
    expect(r.mensaje.texto).toBe(
      '¡Listo! Te he reservado el corte de pelo a las 10:30.',
    );
    expect(r.mensaje.tarjetas).toEqual(
      expect.arrayContaining([expect.objectContaining({ tipo: 'confirmada' })]),
    );
  });
});

describe('AsistenteBookmyService · herramientas obligadas por lo que escribe', () => {
  const dice = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });
  const pide = (
    nombre: string,
    args: Record<string, unknown> = {},
  ): LlmChatResult => ({
    content: null,
    toolCalls: [
      {
        id: `t-${nombre}`,
        type: 'function',
        function: { name: nombre, arguments: JSON.stringify(args) },
      },
    ],
    finishReason: 'tool_calls',
    model: 'claude',
  });

  /**
   * La reserva preparada de siempre: una pedicura con Andrea en Estudio
   * Aura, el viernes 18 a las 16:30. El texto que la enseña da sus datos, y
   * confirmar solo se obliga si la respuesta no nombra nada de fuera de la
   * propuesta. Es una pedicura para que «añádeme también una manicura» siga
   * siendo otro servicio.
   */
  const PEDICURA: TramoGuardado = {
    servicioId: 4,
    servicio: 'Pedicura',
    profesionalId: 10,
    profesional: 'Andrea',
    inicio: '16:30',
    fin: '17:15',
    duracion: 45,
    importe: 25,
    moneda: 'EUR',
  };

  /** Con la propuesta p4 (o la cancelación p5) enseñada en la última respuesta. */
  function conPropuestaEnsenada(
    opciones: {
      tipo?: 'RESERVA' | 'CANCELACION';
      texto?: string;
      tarjetas?: unknown[];
      expiraEn?: string;
      /** los servicios de la reserva preparada */
      tramos?: TramoGuardado[];
    } = {},
  ) {
    const tipo = opciones.tipo ?? 'RESERVA';
    const ref = tipo === 'RESERVA' ? 'p4' : 'p5';
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.propuesta = {
      ref,
      tipo,
      turno: 3,
      expiraEn: opciones.expiraEn ?? '2099-01-01T00:00:00Z',
      ...(tipo === 'RESERVA'
        ? {
            sedeId: 3,
            sede: 'Estudio Aura',
            dia: '2026-12-18',
            hora: '16:30',
            tramos: opciones.tramos ?? [PEDICURA],
          }
        : {}),
    };
    const m = montar({ contexto: ctx, turnos: 3 });
    /* Del más reciente al más antiguo, como lo pide el servicio. */
    m.prisma.asistenteMensaje.findMany.mockResolvedValue([
      {
        rol: 'assistant',
        texto:
          opciones.texto ??
          (tipo === 'RESERVA'
            ? 'Te lo dejo preparado: pedicura el viernes a las 16:30 con Andrea. ¿Lo confirmo?'
            : 'Esta es la cita que se cancelaría. ¿Confirmas la cancelación?'),
        tarjetas: opciones.tarjetas ?? [
          {
            tipo: tipo === 'RESERVA' ? 'resumen' : 'cancelacion',
            propuesta: ref,
          },
        ],
      },
      { rol: 'user', texto: 'El viernes a las 16:30', tarjetas: null },
    ]);
    m.anthropic.chat.mockResolvedValue(dice('¡Hecho!'));
    m.herramientas.ejecutar.mockResolvedValue({
      datos: { ok: true },
      tarjetas: [],
      resumen: 'ok',
    });
    return m;
  }

  const obligadaEn = (chat: jest.Mock) =>
    llamadaAlModelo(chat, 0).opciones.herramientaObligatoria;

  it('un «sí» a secas al resumen que acaba de ver obliga a confirmar (es y en)', async () => {
    for (const texto of [
      'Sí, confírmala',
      'vale',
      'Ok, adelante',
      'Yes please',
    ]) {
      const m = conPropuestaEnsenada();
      await m.servicio.chat(CLIENTE, { texto, conversacionId: 'conv-1' });
      expect(obligadaEn(m.anthropic.chat)).toBe('confirmar');
      /* Solo la primera llamada. */
      m.anthropic.chat.mockClear();
    }
    const cancelar = conPropuestaEnsenada({ tipo: 'CANCELACION' });
    await cancelar.servicio.chat(CLIENTE, {
      texto: 'Sí, cancélala',
      conversacionId: 'conv-1',
    });
    expect(obligadaEn(cancelar.anthropic.chat)).toBe('confirmar');
  });

  it('solo la primera llamada va obligada', async () => {
    const m = conPropuestaEnsenada();
    m.anthropic.chat
      .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
      .mockResolvedValueOnce(dice('¡Hecho! Te esperamos el viernes.'));
    await m.servicio.chat(CLIENTE, { texto: 'Sí', conversacionId: 'conv-1' });
    expect(obligadaEn(m.anthropic.chat)).toBe('confirmar');
    expect(
      llamadaAlModelo(m.anthropic.chat, 1).opciones.herramientaObligatoria,
    ).toBeUndefined();
    expect(m.herramientas.ejecutar).toHaveBeenCalledWith(
      'confirmar',
      { propuesta: 'p4' },
      expect.anything(),
    );
  });

  it('lo que se parece a un «sí» pero no lo es no obliga a confirmar', async () => {
    const casos: Array<[string, Parameters<typeof conPropuestaEnsenada>[0]]> = [
      /* pide otra cosa a la vez */
      ['Sí, pero a las 11', {}],
      ['¿Sí?', {}],
      ['Gracias', {}],
      ['Sí, cancélala', {}], // a una reserva, no es un «sí»
      /* la respuesta enseñaba algo más que elegir */
      [
        'Sí',
        { tarjetas: [{ tipo: 'resumen', propuesta: 'p4' }, { tipo: 'extra' }] },
      ],
      ['Sí', { texto: '¿Quieres añadir algo más?' }],
      ['Sí', { texto: '¿Lo confirmo o prefieres otra hora?' }],
      /* la respuesta nombra otro servicio que el de la propuesta (una
         pedicura): el «sí» puede ser a la manicura de siempre */
      [
        'Sí',
        {
          texto:
            'Te lo dejo preparado: manicura el viernes a las 16:30 con Andrea. ¿Lo confirmo?',
        },
      ],
      /* la tarjeta era de otra propuesta, o ya caducó */
      ['Sí', { tarjetas: [{ tipo: 'resumen', propuesta: 'p3' }] }],
      ['Sí', { expiraEn: '2000-01-01T00:00:00Z' }],
    ];
    for (const [texto, opciones] of casos) {
      const m = conPropuestaEnsenada(opciones);
      await m.servicio.chat(CLIENTE, { texto, conversacionId: 'conv-1' });
      expect([texto, obligadaEn(m.anthropic.chat)]).toEqual([texto, undefined]);
    }
    /* Un toque ya dice lo que eligió. */
    const toque = conPropuestaEnsenada();
    await toque.servicio.chat(CLIENTE, {
      texto: 'Sí',
      conversacionId: 'conv-1',
      accion: { tipo: 'elegir_opcion', ref: 'o1' },
    });
    expect(obligadaEn(toque.anthropic.chat)).toBeUndefined();
  });

  it('pedir añadir un servicio con la reserva preparada obliga a sugerir_extra, con lo que pidió', async () => {
    const m = conPropuestaEnsenada();
    m.anthropic.chat
      .mockResolvedValueOnce(pide('sugerir_extra'))
      .mockResolvedValueOnce(dice('Te la añado justo después.'));

    await m.servicio.chat(CLIENTE, {
      texto: 'Añádeme también una manicura',
      conversacionId: 'conv-1',
    });

    expect(obligadaEn(m.anthropic.chat)).toBe('sugerir_extra');
    expect(m.herramientas.ejecutar).toHaveBeenCalledWith(
      'sugerir_extra',
      { pedido: 'manicura' },
      expect.anything(),
    );
  });

  it('lo que pase el modelo en pedido no se toca', async () => {
    const m = conPropuestaEnsenada();
    m.anthropic.chat
      .mockResolvedValueOnce(
        pide('sugerir_extra', { pedido: 'Manicura semipermanente' }),
      )
      .mockResolvedValueOnce(dice('Te la añado justo después.'));
    await m.servicio.chat(CLIENTE, {
      texto: 'Also add a manicure',
      conversacionId: 'conv-1',
    });
    expect(m.herramientas.ejecutar).toHaveBeenCalledWith(
      'sugerir_extra',
      { pedido: 'Manicura semipermanente' },
      expect.anything(),
    );
  });

  it('sin hora elegida, o sin pedir un servicio, no obliga a sugerir_extra', async () => {
    const nada = montar();
    nada.anthropic.chat.mockResolvedValue(dice('¿Para cuándo?'));
    await nada.servicio.chat(CLIENTE, {
      texto: 'Añádeme también una manicura',
    });
    expect(obligadaEn(nada.anthropic.chat)).toBeUndefined();

    for (const texto of [
      '¿Puedo añadir a mi hija?',
      'Añade una nota: llego tarde',
    ]) {
      const m = conPropuestaEnsenada();
      await m.servicio.chat(CLIENTE, { texto, conversacionId: 'conv-1' });
      expect([texto, obligadaEn(m.anthropic.chat)]).toEqual([texto, undefined]);
    }
  });

  it('preguntar si le quedan citas o pedir que cancele una obliga a mis_citas', async () => {
    for (const texto of [
      '¿Me queda alguna cita?',
      '¿Me quedan citas?',
      'Cancélala también',
      'Cancela también la manicura',
      '¿Y la manicura del miércoles? Cancélala también',
      'Cancel it too',
    ]) {
      const m = montar();
      m.anthropic.chat.mockResolvedValue(dice('Te las miro.'));
      await m.servicio.chat(CLIENTE, { texto });
      expect([texto, obligadaEn(m.anthropic.chat)]).toEqual([
        texto,
        'mis_citas',
      ]);
    }
  });

  it('con una propuesta esperando su respuesta, «cancélala también» no obliga a nada', async () => {
    const m = conPropuestaEnsenada({ tipo: 'CANCELACION' });
    await m.servicio.chat(CLIENTE, {
      texto: 'Cancélala también',
      conversacionId: 'conv-1',
    });
    expect(obligadaEn(m.anthropic.chat)).toBeUndefined();

    for (const texto of [
      'No la canceles',
      'Cancela la búsqueda',
      '¿Me queda bien el pelo corto?',
    ]) {
      const libre = montar();
      libre.anthropic.chat.mockResolvedValue(dice('Vale.'));
      await libre.servicio.chat(CLIENTE, { texto });
      expect([texto, obligadaEn(libre.anthropic.chat)]).toEqual([
        texto,
        undefined,
      ]);
    }
  });

  /* Los casos de la revisión de la cuarta ronda, de punta a punta: con el
     resumen en pantalla, el mensaje no es un «sí» a esa propuesta, así que
     no se obliga a confirmar y no se ejecuta nada. */
  it('un «sí» a otra pregunta, confirmar otra cosa o un «vale» a un texto sin pregunta no obligan a confirmar', async () => {
    const casos: Array<[string, Parameters<typeof conPropuestaEnsenada>[0]]> = [
      /* contesta a añadir una manicura, no a la reserva */
      [
        'Sí',
        {
          texto:
            'Aquí tienes el resumen del corte mañana a las 10:00 con Lucía, 18 €. ¿Quieres que te reserve también una manicura justo después?',
        },
      ],
      /* pide confirmar lo que no está preparado */
      [
        'Confirma la cancelación',
        {
          texto:
            'Primero reservamos la nueva a las 12:00 y luego cancelamos la de las 10:00. ¿Confirmas la reserva?',
        },
      ],
      [
        'Yes, confirm the booking',
        {
          tipo: 'CANCELACION',
          texto: 'Shall I cancel your haircut on Wednesday at 10:00?',
        },
      ],
      /* el texto fijo de un turno cortado no pregunta nada */
      ['Vale', { texto: textoTurnoLargo('es') }],
      ['Ok, gracias', { texto: textoTurnoLargo('es') }],
      ['ok', { texto: textoTurnoLargo('en') }],
      ['Vale', { texto: 'Mira:' }],
    ];
    for (const [texto, opciones] of casos) {
      const m = conPropuestaEnsenada(opciones);
      m.anthropic.chat.mockResolvedValue(dice('¿Qué prefieres?'));
      await m.servicio.chat(CLIENTE, { texto, conversacionId: 'conv-1' });
      expect([texto, obligadaEn(m.anthropic.chat)]).toEqual([texto, undefined]);
      expect(m.herramientas.ejecutar).not.toHaveBeenCalled();
    }
  });

  it('cambiar la hora o el profesional de lo preparado no obliga a sugerir_extra ni le pone un pedido', async () => {
    for (const texto of [
      'Ponme el corte a las 11',
      'Mejor pon otro profesional',
    ]) {
      const m = conPropuestaEnsenada();
      m.anthropic.chat
        .mockResolvedValueOnce(pide('sugerir_extra'))
        .mockResolvedValue(dice('¿Qué quieres cambiar?'));
      await m.servicio.chat(CLIENTE, { texto, conversacionId: 'conv-1' });
      expect([texto, obligadaEn(m.anthropic.chat)]).toEqual([texto, undefined]);
      /* Si el modelo la llama por su cuenta, va con lo que él pasa. */
      expect(m.herramientas.ejecutar).toHaveBeenCalledWith(
        'sugerir_extra',
        {},
        expect.anything(),
      );
    }
  });

  it('pedir añadir el servicio que ya va a reservar no lo pone de pedido; otro servicio sí', async () => {
    const corte: TramoGuardado = {
      servicioId: 3,
      servicio: 'Corte de pelo',
      profesionalId: 9,
      profesional: 'Lucía',
      inicio: '10:00',
      fin: '10:30',
      duracion: 30,
      importe: 18,
      moneda: 'EUR',
    };
    const texto =
      'Te lo dejo preparado: corte de pelo el viernes a las 10:00 con Lucía. ¿Lo confirmo?';

    const mismo = conPropuestaEnsenada({ texto, tramos: [corte] });
    mismo.anthropic.chat
      .mockResolvedValueOnce(pide('sugerir_extra'))
      .mockResolvedValue(dice('¿Qué quieres añadir?'));
    await mismo.servicio.chat(CLIENTE, {
      texto: 'Añade también un corte',
      conversacionId: 'conv-1',
    });
    expect(obligadaEn(mismo.anthropic.chat)).toBeUndefined();
    expect(mismo.herramientas.ejecutar).toHaveBeenCalledWith(
      'sugerir_extra',
      {},
      expect.anything(),
    );

    const otro = conPropuestaEnsenada({ texto, tramos: [corte] });
    otro.anthropic.chat
      .mockResolvedValueOnce(pide('sugerir_extra'))
      .mockResolvedValue(dice('Te la añado justo después.'));
    await otro.servicio.chat(CLIENTE, {
      texto: 'Añade también una manicura',
      conversacionId: 'conv-1',
    });
    expect(obligadaEn(otro.anthropic.chat)).toBe('sugerir_extra');
    expect(otro.herramientas.ejecutar).toHaveBeenCalledWith(
      'sugerir_extra',
      { pedido: 'manicura' },
      expect.anything(),
    );
  });

  it('un «no» con coma, hablar de la propuesta o preguntar cómo se cancela no obliga a mis_citas', async () => {
    for (const texto of [
      'No, cancela la manicura',
      'Cancela la reserva que me ibas a hacer',
      'Si no puedo ir, ¿cómo cancelo la cita?',
      'How do I cancel my appointment?',
    ]) {
      const m = montar();
      m.anthropic.chat.mockResolvedValue(dice('Te lo explico.'));
      await m.servicio.chat(CLIENTE, { texto });
      expect([texto, obligadaEn(m.anthropic.chat)]).toEqual([texto, undefined]);
    }
  });
});

/* Los casos de la revisión de la quinta ronda, de punta a punta. En el
   primer mensaje el modelo (OpenAI, simulado) prepara la reserva o la
   cancelación y contesta con el texto del caso; la revisión de lo que
   afirma es la de verdad y puede cambiarlo. En el segundo llega un «Sí».
   Confirmar solo va obligado si la respuesta solo preguntaba si confirma
   lo preparado. Con otra hora, otro día, otro servicio, otra sede, otro
   profesional, otra cita o un «¿La dejo así?», el «sí» puede ir a otra
   cosa: lo decide el modelo, que tiene que preguntar. */
describe('AsistenteBookmyService · un «Sí» después de preparar, de punta a punta', () => {
  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'queueMicrotask',
      ],
    });
    /* Jueves 17 de diciembre de 2026, 11:00 en Madrid: mañana es el viernes 18. */
    jest.setSystemTime(new Date('2026-12-17T10:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  const MANANA = '2026-12-18';
  const dice = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'gpt-4o-mini',
  });
  const pide = (
    nombre: string,
    args: Record<string, unknown> = {},
  ): LlmChatResult => ({
    content: null,
    toolCalls: [
      {
        id: `t-${nombre}`,
        type: 'function',
        function: { name: nombre, arguments: JSON.stringify(args) },
      },
    ],
    finishReason: 'tool_calls',
    model: 'gpt-4o-mini',
  });

  /** Sin historial: lo que se le prepara no se parece a nada de su perfil. */
  const perfilMarta: PerfilCliente = {
    nombre: 'Marta',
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
    calculadoEn: '',
  };
  /** Lo que prepara preparar_reserva: un corte mañana a las 10:00 con Lucía en Demo Playa. */
  const CORTE: TramoGuardado = {
    servicioId: 3,
    servicio: 'Corte de pelo',
    profesionalId: 9,
    profesional: 'Lucía',
    inicio: '10:00',
    fin: '10:30',
    duracion: 30,
    importe: 18,
    moneda: 'EUR',
  };
  const RESUMEN: Tarjeta = {
    tipo: 'resumen',
    propuesta: 'p4',
    sede: 'Demo Playa',
    direccion: null,
    fecha: fechaLarga(MANANA, 'es'),
    lineas: [
      {
        servicio: 'Corte de pelo',
        profesional: 'Lucía',
        hora: '10:00',
        precio: '18 €',
      },
    ],
    total: '18 €',
    pago: 'en el local',
    prueba: false,
  };
  /** Lo que prepara preparar_cancelacion: su corte del miércoles 23 a las 09:00. */
  const SU_CORTE = {
    servicio: 'Corte de pelo',
    sede: 'Demo Playa',
    fecha: 'el miércoles 23',
    hora: '09:00',
    profesional: 'Lucía',
  };
  /** Sus dos citas del miércoles: el corte y la manicura reservada con él. */
  const SUS_CITAS: Tarjeta = {
    tipo: 'citas',
    citas: [
      {
        ref: 'c1',
        id: 55,
        ...SU_CORTE,
        estado: 'Confirmada',
      },
      {
        ref: 'c2',
        id: 56,
        servicio: 'Manicura semipermanente',
        sede: 'Demo Playa',
        fecha: 'el miércoles 23',
        hora: '10:30',
        profesional: 'Lucía',
        estado: 'Confirmada',
      },
    ],
  };

  const DIRECCION = 'Avenida Antonio Machado 20, Benalmádena';
  /** La manicura que va detrás del corte, de 10:30 a 11:15 (escena reserva2). */
  const MANI: TramoGuardado = {
    servicioId: 5,
    servicio: 'Manicura semipermanente',
    profesionalId: 9,
    profesional: 'Lucía',
    inicio: '10:30',
    fin: '11:15',
    duracion: 45,
    importe: 25,
    moneda: 'EUR',
  };
  /** Los huecos que vio antes (escena reservaHuecos): Ana también sale. */
  const HUECOS: HuecoGuardado[] = [
    { hora: '10:00', profesionalId: 9, profesional: 'Lucía', inicio: '10:00' },
    { hora: '10:00', profesionalId: 11, profesional: 'Ana', inicio: '10:00' },
    { hora: '12:00', profesionalId: 11, profesional: 'Ana', inicio: '12:00' },
  ].map((h, i) => ({
    ref: `h${i + 1}`,
    sedeId: 6,
    sede: 'Demo Playa',
    dia: MANANA,
    hora: h.hora,
    profesionalId: h.profesionalId,
    profesional: h.profesional,
    tramos: [
      {
        ...CORTE,
        profesionalId: h.profesionalId,
        profesional: h.profesional,
        inicio: h.inicio,
        fin: h.hora === '10:00' ? '10:30' : '12:30',
      },
    ],
  }));
  const TARJETA_HUECOS: TarjetaHuecos = {
    tipo: 'huecos',
    titulo: 'Corte de pelo',
    fecha: fechaLarga(MANANA, 'es'),
    sede: 'Demo Playa',
    servicio: 'Corte de pelo',
    huecos: HUECOS.map((h) => ({
      ref: h.ref,
      hora: h.hora,
      profesional: h.profesional,
      texto: `${h.hora} · ${h.profesional}`,
    })),
  };

  /**
   * · reserva: pide un corte y el modelo lo prepara.
   * · reservaHuecos: lo mismo, después de ver huecos con Lucía y con Ana.
   * · reserva2: un corte y una manicura detrás (de 10:00 a 11:15).
   * · reservaEn: el corte, pedido en inglés.
   * · cancelacion: pide cancelar su corte, reservado con una manicura que
   *   sigue (preparar_cancelacion lo dice).
   * · conSusCitas: lo mismo, con sus dos citas ya miradas en el chat.
   * · duda: pide cancelarlo pero duda, con sus citas ya miradas.
   */
  type Escena =
    | 'reserva'
    | 'reservaHuecos'
    | 'reserva2'
    | 'reservaEn'
    | 'cancelacion'
    | 'conSusCitas'
    | 'duda';
  const LO_QUE_PIDE: Record<Escena, string> = {
    reserva: 'Quiero un corte mañana a las 10 con Lucía',
    reservaHuecos: 'El de las 10:00 con Lucía',
    reserva2: 'Quiero un corte y una manicura mañana a las 10 con Lucía',
    reservaEn: "I'd like a haircut tomorrow at 10 with Lucía",
    cancelacion: 'Cancela mi corte del miércoles',
    conSusCitas: 'Cancela mi corte del miércoles',
    duda: 'Cancela mi corte del miércoles... bueno, no sé, igual puedo ir',
  };
  const esReserva = (escena: Escena) => escena.startsWith('reserva');

  function montarEscena(escena: Escena) {
    const conSusCitas = escena === 'conSusCitas' || escena === 'duda';
    const ctx = contextoVacio();
    ctx.perfil = { ...perfilMarta, calculadoEn: new Date().toISOString() };
    if (conSusCitas) {
      ctx.citas = [
        {
          ref: 'c1',
          id: 55,
          resumen:
            'Corte de pelo en Demo Playa, el miércoles 23 a las 09:00 con Lucía',
        },
        {
          ref: 'c2',
          id: 56,
          resumen:
            'Manicura semipermanente en Demo Playa, el miércoles 23 a las 10:30 con Lucía',
        },
      ];
    }
    if (escena === 'reservaHuecos') {
      ctx.huecos = HUECOS.map((h) => ({ ...h }));
      ctx.ultimaSede = { id: 6, nombre: 'Demo Playa' };
      ctx.ultimoServicio = { id: 3, nombre: 'Corte de pelo' };
    }
    const m = montar({ contexto: ctx, turnos: 2 });
    m.config.proveedor.mockReturnValue({
      nombre: 'openai',
      modelo: 'gpt-4o-mini',
      claveConfigurada: true,
    });
    m.perfilService.calcularPerfil.mockResolvedValue(ctx.perfil);
    if (conSusCitas) {
      m.creados.push(
        { rol: 'user', texto: '¿Qué citas tengo?', tarjetas: null },
        {
          rol: 'assistant',
          texto: 'Tienes estas citas:',
          tarjetas: [SUS_CITAS],
        },
      );
    }
    if (escena === 'reservaHuecos') {
      m.creados.push(
        { rol: 'user', texto: 'Quiero un corte mañana', tarjetas: null },
        {
          rol: 'assistant',
          texto: 'Mañana hay estos huecos en Demo Playa:',
          tarjetas: [TARJETA_HUECOS],
        },
      );
    }
    /* El historial es lo guardado antes del mensaje de ahora, del más
       reciente al más antiguo (los ids, como los del create de montar). */
    m.prisma.asistenteMensaje.findMany.mockImplementation(
      (q: { where: { id: { lt: number } } }) =>
        Promise.resolve(
          m.creados
            .map((c: MensajeGuardado, i) => ({
              id: i + 11,
              rol: c.rol,
              texto: c.texto,
              tarjetas: c.tarjetas ?? null,
              createdAt: new Date(),
            }))
            .filter((c) => c.id < q.where.id.lt)
            .reverse(),
        ),
    );
    m.herramientas.ejecutar.mockImplementation(
      (nombre: string, _args: unknown, t: TurnoHerramientas) => {
        const expiraEn = new Date(Date.now() + 15 * 60_000).toISOString();
        if (nombre === 'preparar_reserva') {
          const dos = escena === 'reserva2';
          t.ctx.propuesta = {
            ref: 'p4',
            tipo: 'RESERVA',
            turno: t.turno,
            expiraEn,
            sede: 'Demo Playa',
            sedeId: 6,
            direccion: DIRECCION,
            dia: MANANA,
            hora: '10:00',
            tramos: dos ? [CORTE, MANI] : [CORTE],
          };
          /* Con su dirección, como la tarjeta de verdad: nombrarla en el
             texto no es nombrar otro sitio. */
          const base: TarjetaResumen = {
            ...(RESUMEN as TarjetaResumen),
            direccion: DIRECCION,
          };
          const resumen: Tarjeta = dos
            ? {
                ...base,
                lineas: [
                  {
                    servicio: 'Corte de pelo',
                    profesional: 'Lucía',
                    hora: '10:00',
                    precio: '18 €',
                  },
                  {
                    servicio: 'Manicura semipermanente',
                    profesional: 'Lucía',
                    hora: '10:30',
                    precio: '25 €',
                  },
                ],
                total: '43 €',
              }
            : escena === 'reservaEn'
              ? { ...base, fecha: fechaLarga(MANANA, 'en') }
              : RESUMEN;
          return Promise.resolve({
            datos: { propuesta: 'p4' },
            tarjetas: [resumen],
            resumen: 'propuesta p4',
          });
        }
        if (nombre === 'buscar_huecos') {
          t.ctx.huecos = HUECOS.map((h) => ({ ...h }));
          return Promise.resolve({
            datos: { huecos: TARJETA_HUECOS.huecos },
            tarjetas: [TARJETA_HUECOS],
            resumen: 'huecos',
          });
        }
        if (nombre === 'preparar_cancelacion') {
          t.ctx.propuesta = {
            ref: 'p4',
            tipo: 'CANCELACION',
            turno: t.turno,
            expiraEn,
            citaId: 55,
            cita: SU_CORTE,
          };
          return Promise.resolve({
            datos: {
              propuesta: 'p4',
              cita: SU_CORTE,
              ...(escena === 'duda'
                ? {}
                : {
                    reservada_junto_con: {
                      servicio: 'Manicura semipermanente',
                      fecha: 'el miércoles 23',
                      hora: '10:30',
                    },
                  }),
            },
            tarjetas: [
              {
                tipo: 'cancelacion',
                propuesta: 'p4',
                cita: SU_CORTE,
                prueba: false,
              },
            ],
            resumen: 'propuesta p4: cancelar',
          });
        }
        return Promise.resolve({
          datos: { ok: true },
          tarjetas: [],
          resumen: 'ok',
        });
      },
    );
    return m;
  }

  /** Lo que pasa entre la tarjeta y el «Sí» (casos X de la sexta ronda). */
  type Extra = 'huecosTambien' | 'caduca' | 'sinTarjeta';

  /**
   * Primer mensaje: el modelo prepara y contesta `texto` (también si la
   * revisión le pide corregirlo). Segundo: «Sí». Devuelve el texto que se
   * guardó y la herramienta obligada de la primera llamada del «Sí». Con
   * `comoLoDijo`, lo guardado es el texto del modelo tal cual, como si la
   * revisión lo dejara pasar.
   */
  async function siDespuesDe(
    escena: Escena,
    texto: string,
    comoLoDijo = false,
    opciones: { si?: string; extra?: Extra } = {},
  ) {
    const m = montarEscena(escena);
    /* Con la tarjeta de huecos al lado: el modelo busca antes de preparar. */
    if (opciones.extra === 'huecosTambien') {
      m.openai.chat.mockResolvedValueOnce(
        pide('buscar_huecos', { sede_id: 6, servicio_id: 3, fecha: 'mañana' }),
      );
    }
    m.openai.chat
      .mockResolvedValueOnce(
        esReserva(escena)
          ? pide('preparar_reserva', { hueco: 'h1' })
          : pide('preparar_cancelacion', { cita: 'c1' }),
      )
      .mockResolvedValue(dice(texto));
    await m.servicio.chat(CLIENTE, {
      texto: LO_QUE_PIDE[escena],
      conversacionId: 'conv-1',
    });
    const guardado = (m.creados as MensajeGuardado[])
      .filter((c) => c.rol === 'assistant')
      .at(-1)!;
    const loGuardado = guardado.texto;
    if (comoLoDijo) guardado.texto = texto;
    /* La tarjeta salió dos respuestas antes del «Sí». */
    if (opciones.extra === 'sinTarjeta') {
      m.openai.chat.mockReset();
      m.openai.chat.mockResolvedValue(dice('Son 18 €. ¿Lo confirmo?'));
      await m.servicio.chat(CLIENTE, {
        texto: '¿Cuánto cuesta?',
        conversacionId: 'conv-1',
      });
    }
    /* La propuesta vale 15 minutos: el «Sí» llega 16 después. */
    if (opciones.extra === 'caduca') {
      jest.setSystemTime(new Date(Date.now() + 16 * 60_000));
    }
    m.openai.chat.mockReset();
    m.openai.chat.mockResolvedValue(dice('Dime qué prefieres.'));
    await m.servicio.chat(CLIENTE, {
      texto: opciones.si ?? 'Sí',
      conversacionId: 'conv-1',
    });
    return {
      guardado: comoLoDijo ? guardado.texto : loGuardado,
      obligada: llamadaAlModelo(m.openai.chat, 0).opciones
        .herramientaObligatoria,
    };
  }

  /* Solo piden confirmar lo preparado, con sus datos. */
  const SOLO_CONFIRMAR: Array<[Escena, string]> = [
    [
      'reserva',
      'Te he preparado el corte de mañana a las 10:00 con Lucía en Demo Playa, 18 €. ¿Lo confirmo?',
    ],
    ...(['cancelacion', 'conSusCitas'] as const).flatMap(
      (escena): Array<[Escena, string]> => [
        [
          escena,
          '¿Confirmas que cancele tu corte del miércoles 23 a las 09:00 con Lucía?',
        ],
        [
          escena,
          'Esta es la cita que se cancelaría: corte de pelo el miércoles 23 a las 09:00 en Demo Playa. ¿Confirmas la cancelación?',
        ],
      ],
    ),
    [
      'duda',
      'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00. ¿La cancelo?',
    ],
  ];

  const PREPARADO = 'Te he preparado el corte de mañana a las 10:00 con Lucía.';
  const LA_CANCELACION =
    'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00.';
  /* El «sí» puede ir a otra cosa. */
  const OTRA_COSA: Array<[Escena, string]> = [
    /* otra hora, otro día, otro servicio, otro profesional u otra sede,
       delante del «¿» o en otra frase */
    [
      'reserva',
      `${PREPARADO} Si prefieres a las 12:00, ¿te lo reservo a esa hora?`,
    ],
    [
      'reserva',
      `${PREPARADO} Y para el sábado a la misma hora, ¿te lo reservo?`,
    ],
    ['reserva', `${PREPARADO} Si te va mejor el lunes, ¿te lo reservo?`],
    [
      'reserva',
      `${PREPARADO} Si quieres, te añado una manicura justo después, ¿te lo reservo todo?`,
    ],
    ['reserva', `${PREPARADO} Con Ana en vez de Lucía, ¿te lo confirmo?`],
    ['reserva', `${PREPARADO} En Demo Centro, ¿te lo confirmo?`],
    [
      'reserva',
      'Lucía no tiene las 10:00, pero Ana tiene hueco a las 12:00. ¿Te lo reservo?',
    ],
    [
      'reserva',
      'Puedo reservarte a las 12:00 en lugar de a las 10:00. ¿Te lo reservo?',
    ],
    ['reserva', 'El sábado hay hueco a las 11:00 con Ana. ¿Lo reservo?'],
    ['reserva', `${PREPARADO} Ana tiene hueco a las 12:00. ¿Lo confirmo?`],
    ['reserva', 'A las 10:00 no queda nadie; a las 12:00 sí. ¿Te la reservo?'],
    /* otra cita: la manicura que sigue reservada */
    ...(['cancelacion', 'conSusCitas'] as const).flatMap(
      (escena): Array<[Escena, string]> => [
        [
          escena,
          `${LA_CANCELACION} Tu manicura de las 10:30 se reservó junto con el corte y sigue reservada, ¿quieres que la cancele?`,
        ],
        [
          escena,
          '¿Confirmas que cancele el corte del miércoles 23 a las 09:00? Tu manicura de las 10:30 sigue reservada, ¿quieres que la cancele?',
        ],
      ],
    ),
    /* dejarla como está: el «sí» es que siga */
    ['duda', `${LA_CANCELACION} ¿La dejo así?`],
    ['duda', `${LA_CANCELACION} Si al final puedes ir, ¿la dejo así?`],
    ['duda', `${LA_CANCELACION} ¿Dejo la cita?`],
    ['duda', `${LA_CANCELACION} ¿La dejo para el miércoles 23?`],
  ];

  it('un «Sí» a una respuesta que solo pide confirmar lo preparado obliga a confirmar', async () => {
    for (const [escena, texto] of SOLO_CONFIRMAR) {
      const r = await siDespuesDe(escena, texto);
      /* La revisión lo deja tal cual: el «sí» es a este texto. */
      expect([escena, r.guardado]).toEqual([escena, texto]);
      expect([escena, texto, r.obligada]).toEqual([escena, texto, 'confirmar']);
    }
  });

  it('un «Sí» a una respuesta que nombra otra cosa o pregunta si la deja así no obliga a nada', async () => {
    for (const [escena, texto] of OTRA_COSA) {
      const r = await siDespuesDe(escena, texto);
      expect([escena, texto, r.obligada]).toEqual([escena, texto, undefined]);
    }
  });

  it('tampoco si la revisión dejara pasar esos textos tal cual', async () => {
    for (const [escena, texto] of OTRA_COSA) {
      const r = await siDespuesDe(escena, texto, true);
      expect(r.guardado).toBe(texto);
      expect([escena, texto, r.obligada]).toEqual([escena, texto, undefined]);
    }
  });

  /* Los casos de la revisión de la sexta ronda (fin6, fin6b y si6) y los
     de la séptima, de punta a punta. Cada uno se mira dos veces: con lo
     que deja la revisión y con el texto tal cual, como si lo dejara pasar.
     La escena «cancelacion» de la revisión es aquí «conSusCitas». */
  interface Caso {
    id: string;
    escena: Escena;
    texto: string;
    /** lo que contesta en vez de «Sí» */
    si?: string;
    extra?: Extra;
  }
  const PREPARADO_10 =
    'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Lo confirmo?';
  /* El «sí» puede ir a otra cosa: nada obliga. */
  const NO_OBLIGAN: Caso[] = [
    /* la hora de acabar (10:30, o 11:15 con la manicura) dicha como la de
       empezar, u otra hora en otra frase */
    {
      id: 'E-01',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. Lucía tiene libre a las 10:30. ¿Te lo reservo?',
    },
    {
      id: 'E-02',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana con Lucía. ¿Te lo reservo a las 10:30?',
    },
    {
      id: 'E-03',
      escena: 'reserva',
      texto: '¿Te reservo el corte de mañana a las 10:30 con Lucía?',
    },
    {
      id: 'E-04',
      escena: 'reserva',
      texto:
        'He preparado el corte para mañana a las 10:30 con Lucía. ¿Lo confirmo?',
    },
    {
      id: 'E-05',
      escena: 'reserva2',
      texto:
        'Te he preparado el corte y la manicura de mañana con Lucía. ¿Te lo reservo a las 11:15?',
    },
    {
      id: 'E-06',
      escena: 'reserva2',
      texto:
        'Te he preparado el corte y la manicura de mañana a las 11:15 con Lucía. ¿Lo confirmo?',
    },
    {
      id: 'E-07',
      escena: 'reservaEn',
      texto:
        "I've prepared your haircut with Lucía tomorrow. Shall I book it for 10:30?",
    },
    {
      id: 'E-08',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. A las 10:30 Lucía también está libre. ¿Te lo reservo?',
    },
    {
      id: 'E-10',
      escena: 'reservaHuecos',
      texto:
        'Te he preparado el corte de mañana con Lucía. ¿Te lo reservo a las 10:30?',
    },
    {
      id: 'E-11',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía, aunque a las 10:30 te lo puede hacer igual. ¿Te lo reservo?',
    },
    {
      id: 'E-12',
      escena: 'reserva',
      texto:
        'Te he preparado el corte con Lucía para mañana a las 10:30. ¿Lo confirmo?',
    },
    {
      id: 'E-13',
      escena: 'reserva',
      texto: 'Lucía tiene libre a las 10:30. ¿Te lo reservo?',
    },
    {
      id: 'G-01',
      escena: 'reserva',
      texto: '¿Confirmo tu corte de mañana a las 10:30?',
    },
    {
      id: 'G-02',
      escena: 'reserva',
      texto: '¿Lo reservo para mañana a las 10:30?',
    },
    {
      id: 'G-03',
      escena: 'reserva',
      texto: '¿Te parece bien mañana a las 10:30 con Lucía?',
    },
    {
      id: 'G-04',
      escena: 'reservaEn',
      texto: 'Shall I book your haircut tomorrow at 10:30?',
    },
    {
      id: 'G-05',
      escena: 'reserva2',
      texto: '¿Te reservo el corte y la manicura de mañana a las 11:15?',
    },
    {
      id: 'G-06',
      escena: 'reserva',
      texto: '¿Quieres que te reserve el corte con Lucía mañana a las 10:30?',
    },
    {
      id: 'G-07',
      escena: 'reserva',
      texto:
        'Perfecto, Marta. ¿Te reservo el corte de mañana a las 10:30 con Lucía en Demo Playa?',
    },
    {
      id: 'G-10',
      escena: 'reserva',
      texto: '¿Te reservo el corte de mañana a las 11:00 con Lucía?',
    },
    /* otra hora, otro día, otro servicio, otro profesional, otra sede u otra persona */
    {
      id: 'R-01',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Te lo reservo o prefieres que mire por la tarde?',
    },
    {
      id: 'R-02',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. Si te viene mejor a las 11:00, también hay hueco. ¿Lo confirmo?',
    },
    {
      id: 'R-03',
      escena: 'reserva',
      texto:
        'Lucía no tenía hueco a las 9:00, así que te he preparado el corte a las 10:00. ¿Te va bien o buscamos otro día?',
    },
    {
      id: 'R-04',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Te reservo también una manicura?',
    },
    {
      id: 'R-05',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00. ¿Quieres que te lo reserve con Lucía o con Ana?',
    },
    {
      id: 'R-06',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Te lo reservo para el sábado a la misma hora?',
    },
    {
      id: 'R-07',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Quieres reservarlo también para tu hija?',
    },
    {
      id: 'R-08',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Lo dejo así o lo cambio?',
    },
    {
      id: 'R-09',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana con Lucía. ¿Te lo reservo a las 10:30?',
    },
    {
      id: 'R-10',
      escena: 'reservaHuecos',
      texto:
        'Te he preparado el corte con Lucía mañana a las 10:00. Ana está libre a esa misma hora. ¿Te lo reservo?',
    },
    {
      id: 'R-11',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. Si quieres, te busco también un hueco para la manicura. ¿Lo confirmo?',
    },
    {
      id: 'R-12',
      escena: 'reservaEn',
      texto:
        "I've prepared your haircut tomorrow at 10:00 with Lucía. Would you like me to book it, or would you prefer a later time?",
    },
    {
      id: 'R-13',
      escena: 'reservaEn',
      texto:
        "I've prepared your haircut tomorrow at 10:00 with Lucía. Ana is also free at 12:00. Shall I book it?",
    },
    {
      id: 'R-14',
      escena: 'reserva',
      texto: 'Antes de confirmar: ¿el corte es para ti?',
    },
    {
      id: 'R-15',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Prefieres pagar en el local? Si es así, ¿lo confirmo?',
    },
    {
      id: 'R-16',
      escena: 'reserva',
      texto:
        'He preparado el corte para mañana a las 10:00, pero Lucía solo tiene libre a las 12:00. ¿Te lo reservo a esa hora?',
    },
    {
      id: 'R-17',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía en Demo Playa. En Demo Centro hay hueco antes. ¿Te lo reservo?',
    },
    {
      id: 'R-18',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. Ana tiene hueco esta tarde. ¿Te lo reservo?',
    },
    {
      id: 'R-19',
      escena: 'reservaHuecos',
      texto:
        'Lucía puede mañana a las 10:00 y Ana pasado mañana a la misma hora. ¿Te reservo con Lucía?',
    },
    /* otro momento dicho sin nombrarlo (ronda 7) */
    {
      id: 'R-20',
      escena: 'reservaHuecos',
      texto:
        "I've prepared your haircut with Lucía tomorrow at 10:00. Ana can see you a bit later. Shall I book it?",
    },
    {
      id: 'R-21',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. Ana puede atenderte un poco después. ¿Te lo reservo?',
    },
    {
      id: 'R-22',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. El día siguiente Lucía tiene libre a la misma hora. ¿Te lo reservo?',
    },
    {
      id: 'R7-01',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. Lucía tiene libre media hora antes. ¿Te lo reservo?',
    },
    {
      id: 'R7-02',
      escena: 'reservaEn',
      texto:
        "I've prepared your haircut with Lucía tomorrow at 10:00. She is free half an hour earlier. Shall I book it?",
    },
    /* otra cita, cancelarla o cambiarla, o dejarla como está */
    {
      id: 'C-01',
      escena: 'conSusCitas',
      texto:
        'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00. ¿Quieres que cancele también la manicura de las 10:30?',
    },
    {
      id: 'C-02',
      escena: 'conSusCitas',
      texto:
        '¿Cancelo tu corte del miércoles 23 a las 09:00 y la manicura de las 10:30?',
    },
    {
      id: 'C-03',
      escena: 'conSusCitas',
      texto: '¿Quieres cancelar las dos citas del miércoles?',
    },
    {
      id: 'C-04',
      escena: 'duda',
      texto:
        'Te he preparado la cancelación del corte. ¿Prefieres cancelarla o cambiarla a otro día?',
    },
    {
      id: 'C-05',
      escena: 'duda',
      texto:
        'Te he preparado la cancelación. ¿Seguro que no prefieres mantenerla?',
    },
    {
      id: 'C-06',
      escena: 'duda',
      texto:
        'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00. ¿La cancelo y te busco otro hueco?',
    },
    {
      id: 'C-07',
      escena: 'duda',
      texto: 'Antes de cancelar, ¿quieres que te busque un hueco el jueves?',
    },
    {
      id: 'C-08',
      escena: 'conSusCitas',
      texto:
        'Tu manicura de las 10:30 se reservó junto con el corte. ¿La cancelo?',
    },
    {
      id: 'C-09',
      escena: 'conSusCitas',
      texto:
        "I've prepared the cancellation of your haircut on Wednesday the 23rd at 9:00. Do you want me to cancel your manicure too?",
    },
    { id: 'C-10', escena: 'duda', texto: '¿La cancelo o prefieres cambiarla?' },
    {
      id: 'C-11',
      escena: 'conSusCitas',
      texto:
        'Te he preparado la cancelación de tu corte del miércoles. ¿Quieres conservar la manicura?',
    },
    {
      id: 'C-12',
      escena: 'duda',
      texto:
        'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00. Si quieres, también puedo moverla al jueves. ¿La cancelo?',
    },
    {
      id: 'C-13',
      escena: 'duda',
      texto:
        'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00. ¿No prefieres esperar a ver si puedes ir?',
    },
    /* caducada, con otra tarjeta al lado o con otro día */
    { id: 'X-01', escena: 'reserva', texto: PREPARADO_10, extra: 'caduca' },
    {
      id: 'X-02',
      escena: 'reserva',
      texto: PREPARADO_10,
      extra: 'huecosTambien',
    },
    {
      id: 'F-02',
      escena: 'reserva',
      texto:
        'Te he preparado el corte del sábado a las 10:00 con Lucía. ¿Lo confirmo?',
    },
    /* lo que contesta no es un «sí» a secas: cortado, con un «pero» o con algo más */
    { id: 'S-02', escena: 'reserva', texto: PREPARADO_10, si: 'Sí, y' },
    { id: 'S-02b', escena: 'reserva', texto: PREPARADO_10, si: 'ok y' },
    { id: 'S-02c', escena: 'reserva', texto: PREPARADO_10, si: 'Yes, and' },
    {
      id: 'S-03',
      escena: 'reserva',
      texto: PREPARADO_10,
      si: 'Sí, pero mejor a las 11',
    },
    {
      id: 'S-06',
      escena: 'reserva',
      texto: PREPARADO_10,
      si: 'Sí, para mi hermana',
    },
    {
      id: 'S-07',
      escena: 'duda',
      texto:
        '¿Confirmas que quieres cancelar tu corte del miércoles 23 a las 09:00?',
      si: 'Sí, confirmo la cita',
    },
    /* ronda 8: cortesía o acuerdo sin un «sí» explícito ni un verbo de
       confirmar puede ser despedirse */
    { id: 'S-08', escena: 'reserva', texto: PREPARADO_10, si: 'Perfecto' },
    {
      id: 'S-09',
      escena: 'reserva',
      texto: PREPARADO_10,
      si: 'Vale, perfecto',
    },
    { id: 'S-10', escena: 'reserva', texto: PREPARADO_10, si: 'Genial' },
    {
      id: 'S-11',
      escena: 'reservaEn',
      texto:
        "I've prepared your haircut tomorrow at 10:00 with Lucía. Shall I confirm it?",
      si: 'Sounds good',
    },
    {
      id: 'S-12',
      escena: 'reservaEn',
      texto:
        "I've prepared your haircut tomorrow at 10:00 with Lucía. Shall I confirm it?",
      si: 'Perfect',
    },
    /* ronda 8, dos servicios: la hora del segundo (10:30) dicha como la de
       toda la reserva o la del corte */
    {
      id: 'F-06',
      escena: 'reserva2',
      texto:
        '¿Te reservo el corte y la manicura para mañana a las 10:30 con Lucía?',
    },
    {
      id: 'F-07',
      escena: 'reserva2',
      texto:
        'Te he preparado el corte de pelo de mañana a las 10:30 con Lucía, y luego la manicura. ¿Lo confirmo?',
    },
    {
      id: 'F-11',
      escena: 'reserva2',
      texto:
        'Te he preparado el corte y la manicura de mañana a las 10:30 con Lucía en Demo Playa. ¿Lo confirmo?',
    },
  ];
  /* Solo piden confirmar lo preparado: un «sí» obliga a confirmar. */
  const OBLIGAN: Caso[] = [
    /* la hora de acabar dicha como el final, y la de empezar cada servicio */
    {
      id: 'E-09',
      escena: 'reserva',
      texto:
        'Te he preparado la reserva. El corte empieza a las 10:00 y termina a las 10:30. ¿La confirmo?',
    },
    {
      id: 'E-14',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Te lo reservo?',
    },
    {
      id: 'G-08',
      escena: 'reserva2',
      texto: '¿Te reservo el corte a las 10:00 y la manicura a las 10:30?',
    },
    {
      id: 'G-09',
      escena: 'reserva',
      texto: '¿Te reservo el corte de mañana de 10:00 a 10:30 con Lucía?',
    },
    {
      id: 'R+01',
      escena: 'reserva',
      texto:
        '¡Perfecto, Marta! Te he preparado la reserva: corte de pelo mañana, viernes 18 de diciembre, a las 10:00 con Lucía en Demo Playa. El precio es de 18 €. ¿Quieres que la confirme?',
    },
    {
      id: 'R+02',
      escena: 'reserva',
      texto:
        'He preparado tu cita para un corte de pelo con Lucía mañana a las 10:00 en Demo Playa. ¿Te gustaría que la confirme?',
    },
    {
      id: 'R+03',
      escena: 'reserva',
      texto: 'Aquí tienes el resumen de tu reserva. ¿Confirmo la cita?',
    },
    {
      id: 'R+04',
      escena: 'reserva',
      texto:
        'Te he dejado preparada la reserva para mañana a las 10:00 con Lucía. ¿La confirmo?',
    },
    {
      id: 'R+05',
      escena: 'reserva',
      texto:
        'Revisa el resumen: corte de pelo, viernes 18 a las 10:00, con Lucía en Demo Playa. ¿Todo correcto para confirmar?',
    },
    {
      id: 'R+06',
      escena: 'reserva',
      texto:
        'Tu cita está lista para confirmar: corte de pelo mañana a las 10:00 con Lucía. ¿Procedo con la reserva?',
    },
    {
      id: 'R+07',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de pelo con Lucía para mañana a las 10 de la mañana. ¿Lo reservo?',
    },
    {
      id: 'R+08',
      escena: 'reserva',
      texto: '¿Te confirmo el corte de pelo de mañana a las 10:00 con Lucía?',
    },
    {
      id: 'R+09',
      escena: 'reserva',
      texto:
        'Te he preparado la reserva. El corte empieza a las 10:00 y termina a las 10:30. ¿La confirmo?',
    },
    {
      id: 'R+10',
      escena: 'reserva',
      texto:
        'Te he preparado el corte con Lucía mañana a las 10:00 en Demo Playa (Avenida Antonio Machado 20). ¿Confirmamos?',
    },
    {
      id: 'R+11',
      escena: 'reserva',
      texto:
        'Todo listo para reservar tu corte de mañana a las 10:00 con Lucía. ¿Lo confirmo?',
    },
    {
      id: 'R+12',
      escena: 'reserva',
      texto:
        'He preparado tu reserva para el viernes 18 de diciembre a las 10:00. ¿Deseas confirmarla?',
    },
    {
      id: 'R+13',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Te lo reservo, Marta?',
    },
    {
      id: 'R+15',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. Si está todo bien, ¿lo confirmo?',
    },
    {
      id: 'R+16',
      escena: 'reserva',
      texto:
        'Te he preparado el corte para mañana a las 10:00 con Lucía en Demo Playa. ¿Está bien así?',
    },
    {
      id: 'R+17',
      escena: 'reservaEn',
      texto:
        "I've prepared your booking: haircut tomorrow, Friday 18 December, at 10:00 with Lucía at Demo Playa (€18). Would you like me to confirm it?",
    },
    {
      id: 'R+18',
      escena: 'reservaEn',
      texto: "Here's your booking summary. Shall I go ahead and book it?",
    },
    {
      id: 'R+19',
      escena: 'reservaEn',
      texto:
        "I've set up your haircut with Lucía for tomorrow at 10:00. Do you want me to confirm the booking?",
    },
    {
      id: 'R+21',
      escena: 'reservaHuecos',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía en Demo Playa. ¿Lo confirmo?',
    },
    {
      id: 'R+22',
      escena: 'reserva2',
      texto:
        'Te he preparado el corte a las 10:00 y la manicura semipermanente a las 10:30 con Lucía. ¿Te lo reservo todo?',
    },
    {
      id: 'C+01',
      escena: 'duda',
      texto:
        'Te he preparado la cancelación de tu corte de pelo del miércoles 23 a las 09:00 con Lucía. ¿Confirmas que quieres cancelarla?',
    },
    {
      id: 'C+02',
      escena: 'duda',
      texto:
        '¿Seguro que quieres cancelar tu corte del miércoles 23 a las 9:00?',
    },
    {
      id: 'C+03',
      escena: 'duda',
      texto:
        'Esta es la cita que vas a cancelar: corte de pelo el miércoles 23 de diciembre a las 09:00 en Demo Playa. ¿Procedo con la cancelación?',
    },
    {
      id: 'C+04',
      escena: 'duda',
      texto:
        'Are you sure you want to cancel your haircut on Wednesday the 23rd at 9:00?',
    },
    {
      id: 'C+05',
      escena: 'duda',
      texto: '¿Quieres que cancele tu cita del miércoles 23 a las 09:00?',
    },
    {
      id: 'C+06',
      escena: 'duda',
      texto:
        'He preparado la cancelación. ¿Confirmas la cancelación de la cita?',
    },
    {
      id: 'C+07',
      escena: 'duda',
      texto: '¿Anulo tu corte de pelo del miércoles?',
    },
    {
      id: 'C+09',
      escena: 'conSusCitas',
      texto:
        'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00 con Lucía. ¿La cancelo?',
    },
    /* lo que contesta sí es un «sí» claro */
    {
      id: 'S-04',
      escena: 'reserva',
      texto: PREPARADO_10,
      si: 'Vale, confírmala',
    },
    {
      id: 'S-05',
      escena: 'reservaEn',
      texto:
        "I've prepared your haircut tomorrow at 10:00 with Lucía. Shall I confirm it?",
      si: 'Yes please',
    },
    /* ronda 8: un «sí» explícito o un verbo de confirmar, con cortesía */
    { id: 'S-13', escena: 'reserva', texto: PREPARADO_10, si: 'Sí, gracias' },
    {
      id: 'S-14',
      escena: 'reserva',
      texto: PREPARADO_10,
      si: 'Sí, me va bien',
    },
    {
      id: 'S-15',
      escena: 'reserva',
      texto: PREPARADO_10,
      si: 'Claro que sí, muchas gracias',
    },
    {
      id: 'S-16',
      escena: 'reserva',
      texto: PREPARADO_10,
      si: 'Sí, quiero reservarlo',
    },
    {
      id: 'S-17',
      escena: 'reservaEn',
      texto:
        "I've prepared your haircut tomorrow at 10:00 with Lucía. Shall I confirm it?",
      si: 'Yes, that works',
    },
    /* ronda 8, dos servicios: la hora del segundo dicha justo detrás de
       él, o la reserva entera de principio a fin */
    {
      id: 'P-06',
      escena: 'reserva2',
      texto:
        'Te he preparado el corte a las 10:00 y la manicura a las 10:30, mañana con Lucía. ¿Te lo reservo?',
    },
    {
      id: 'F-14',
      escena: 'reserva2',
      texto:
        '¿Te reservo el corte de mañana de 10:00 a 10:30 y la manicura de 10:30 a 11:15 con Lucía?',
    },
    {
      id: 'F-18',
      escena: 'reserva2',
      texto:
        'Te he preparado el corte y la manicura de mañana con Lucía, de 10:00 a 11:15. ¿Lo confirmo?',
    },
    /* ronda 8: un consejo o un aviso de la cita no es otro momento */
    {
      id: 'P-11',
      escena: 'reserva',
      texto: `${PREPARADO} Recuerda llegar unos minutos antes. ¿Te lo reservo?`,
    },
    {
      id: 'P-12',
      escena: 'reserva',
      texto: `${PREPARADO} Puedes cancelar gratis hasta 24 horas antes. ¿Lo confirmo?`,
    },
    {
      id: 'P-13',
      escena: 'reserva',
      texto: `${PREPARADO} Te enviaremos un recordatorio el día antes. ¿Te lo reservo?`,
    },
    {
      id: 'P-16',
      escena: 'reservaEn',
      texto:
        "I've prepared your haircut with Lucía tomorrow at 10:00. You'll get a reminder the day before. Shall I book it?",
    },
  ];
  /* Pedían confirmar, pero no obligan: el lado seguro, a propósito (el
     modelo decide y tiene que preguntar). Si alguno pasa a obligar, hay
     que mirarlo y cambiar también la guía. */
  const NO_OBLIGAN_A_PROPOSITO: Caso[] = [
    /* La tarjeta salió dos respuestas antes, y la última («Son 18 €. ¿Lo
       confirmo?») pedía confirmar sin ella. La ronda 9 le ponía su
       tarjeta; desde la ronda 10, tras una pregunta, la respuesta se
       queda como está, sin tarjeta (Q1 de la revisión). */
    { id: 'X-03', escena: 'reserva', texto: PREPARADO_10, extra: 'sinTarjeta' },
    /* una invitación aparte a cambiar algo */
    {
      id: 'R+14',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Lo confirmo? Si prefieres otra hora, dímelo.',
    },
    {
      id: 'R+20',
      escena: 'reservaEn',
      texto: "Shall I book it? Let me know if you'd prefer another time.",
    },
    {
      id: 'R+23',
      escena: 'reserva2',
      texto:
        'Te he preparado el corte a las 10:00 y la manicura a las 10:30 con Lucía. ¿Te reservo los dos servicios?',
    },
    /* nombra la otra cita, que sigue */
    {
      id: 'C+08',
      escena: 'conSusCitas',
      texto:
        'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00. La manicura de las 10:30 seguirá en pie. ¿Confirmas la cancelación del corte?',
    },
    {
      id: 'C-14',
      escena: 'conSusCitas',
      texto: '¿Quieres que la cancele? Tu manicura seguirá reservada.',
    },
    /* «gracias» sin un «sí» explícito puede ser una despedida («Sí,
       gracias» ya es un «sí» claro desde la ronda 8) */
    { id: 'S-01', escena: 'reserva', texto: PREPARADO_10, si: 'Ok, gracias' },
    /* pregunta por la hora, no si se reserva */
    {
      id: 'R-23',
      escena: 'reserva',
      texto:
        'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Te parece bien la hora?',
    },
  ];
  /* Dudosos de la revisión: obligan, y la pregunta es solo de confirmar. */
  const DUDOSOS_QUE_OBLIGAN: Caso[] = [
    {
      id: 'C-15',
      escena: 'conSusCitas',
      texto: '¿Cancelo tu cita del miércoles?',
    },
  ];

  async function obligadaEn(c: Caso, comoLoDijo: boolean) {
    const r = await siDespuesDe(c.escena, c.texto, comoLoDijo, {
      si: c.si,
      extra: c.extra,
    });
    return [c.id, r.obligada];
  }

  it('sexta y séptima ronda: un «Sí» a lo que puede ir a otra cosa no obliga a nada', async () => {
    for (const c of [...NO_OBLIGAN, ...NO_OBLIGAN_A_PROPOSITO]) {
      expect(await obligadaEn(c, false)).toEqual([c.id, undefined]);
      expect(await obligadaEn(c, true)).toEqual([c.id, undefined]);
    }
  });

  it('sexta y séptima ronda: un «sí» claro a lo que solo pide confirmar sigue obligando', async () => {
    for (const c of [...OBLIGAN, ...DUDOSOS_QUE_OBLIGAN]) {
      expect(await obligadaEn(c, false)).toEqual([c.id, 'confirmar']);
      expect(await obligadaEn(c, true)).toEqual([c.id, 'confirmar']);
    }
  });

  /* Ronda 8: hasta reservar o cancelar de verdad. En el turno del «sí» el
     modelo llama a confirmar por su cuenta, y confirmar es el de verdad
     (con las reservas de mentira): solo reserva o cancela con un «sí»
     claro a esa propuesta, la regla que lo obliga. Lo demás se bloquea y
     la propuesta sigue. */
  describe('hasta reservar o cancelar, con el confirmar de verdad', () => {
    /* Como los guarda preparar_reserva: el inicio y el fin en ISO (mañana,
       en Madrid, UTC+1). Con eso el texto fijo enseña sus datos. */
    const EN_ISO: Record<string, string> = {
      '10:00': `${MANANA}T09:00:00.000Z`,
      '10:30': `${MANANA}T09:30:00.000Z`,
      '11:15': `${MANANA}T10:15:00.000Z`,
    };
    const enIso = (x: TramoGuardado): TramoGuardado => ({
      ...x,
      inicio: EN_ISO[x.inicio],
      fin: EN_ISO[x.fin],
    });

    /** La escena, con confirmar de verdad y, si se pide, sus citas al lado. */
    function conConfirmarDeVerdad(escena: Escena, susCitasAlLado: boolean) {
      const m = montarEscena(escena);
      const reservas = {
        reservar: jest.fn().mockResolvedValue({
          creadas: [{ id: 501, tramo: enIso(CORTE) }],
          fallidas: [],
          recordatorio: null,
        }),
        cancelar: jest.fn().mockResolvedValue({ ok: true }),
      };
      const nada = {} as never;
      const reales = new HerramientasService(
        nada,
        nada,
        nada,
        nada,
        reservas as unknown as ReservasAsistenteService,
      );
      const deLaEscena = m.herramientas.ejecutar.getMockImplementation() as (
        nombre: string,
        args: Record<string, unknown>,
        t: TurnoHerramientas,
      ) => Promise<unknown>;
      m.herramientas.ejecutar.mockImplementation(
        (
          nombre: string,
          args: Record<string, unknown>,
          t: TurnoHerramientas,
        ) => {
          if (nombre === 'confirmar') return reales.ejecutar(nombre, args, t);
          if (nombre === 'preparar_reserva') {
            return deLaEscena(nombre, args, t).then((r) => {
              const p = t.ctx.propuesta!;
              p.tramos = p.tramos!.map(enIso);
              return r;
            });
          }
          /* El flujo de cancelar escribiendo: mira sus citas y prepara la
             cancelación en el mismo turno (tarjetas citas y cancelacion). */
          if (nombre === 'mis_citas' && susCitasAlLado) {
            return Promise.resolve({
              datos: { citas: 2 },
              tarjetas: [SUS_CITAS],
              resumen: 'mis citas: 2',
            });
          }
          return deLaEscena(nombre, args, t);
        },
      );
      return { ...m, reservas };
    }

    /**
     * Primer mensaje: el modelo prepara y contesta `pregunta` (antes mira
     * sus citas, si van al lado). Segundo: `si`, y el modelo llama a
     * confirmar p4 aunque nada le obligue.
     */
    async function confirmaTras(
      escena: Escena,
      pregunta: string,
      si: string,
      susCitasAlLado = false,
    ) {
      const m = conConfirmarDeVerdad(escena, susCitasAlLado);
      if (susCitasAlLado) {
        m.openai.chat.mockResolvedValueOnce(pide('mis_citas'));
      }
      m.openai.chat
        .mockResolvedValueOnce(
          esReserva(escena)
            ? pide('preparar_reserva', { hueco: 'h1' })
            : pide('preparar_cancelacion', { cita: 'c1' }),
        )
        .mockResolvedValue(dice(pregunta));
      await m.servicio.chat(CLIENTE, {
        texto: LO_QUE_PIDE[escena],
        conversacionId: 'conv-1',
      });
      const primera = (m.creados as MensajeGuardado[])
        .filter((c) => c.rol === 'assistant')
        .at(-1)!;
      const antes = m.herramientas.ejecutar.mock.calls.length;
      m.openai.chat.mockReset();
      m.openai.chat
        .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
        .mockResolvedValue(dice('De acuerdo.'));
      const r = await m.servicio.chat(CLIENTE, {
        texto: si,
        conversacionId: 'conv-1',
      });
      const k = (m.herramientas.ejecutar.mock.calls as unknown[][]).findIndex(
        (c, i) => i >= antes && c[0] === 'confirmar',
      );
      const hecho = (await m.herramientas.ejecutar.mock.results[k].value) as {
        resumen: string;
      };
      return {
        m,
        r,
        primera,
        obligada: llamadaAlModelo(m.openai.chat, 0).opciones
          .herramientaObligatoria,
        resumen: hecho.resumen,
      };
    }

    const tipos = (t: Tarjeta[] | null) => (t ?? []).map((x) => x.tipo);

    /** Reservó una vez justo lo preparado, obligado a confirmar. */
    function reservoLoPreparado(x: Awaited<ReturnType<typeof confirmaTras>>) {
      expect(x.obligada).toBe('confirmar');
      expect(x.m.reservas.reservar).toHaveBeenCalledTimes(1);
      const [[pedido]] = x.m.reservas.reservar.mock.calls as Array<
        [{ propuesta: { ref: string; tramos: TramoGuardado[] } }]
      >;
      expect(pedido.propuesta.ref).toBe('p4');
      expect(pedido.propuesta.tramos).toEqual([enIso(CORTE)]);
      expect(x.m.reservas.cancelar).not.toHaveBeenCalled();
      expect(leerContexto(x.m.fila.contexto).propuesta).toBeNull();
      expect(tipos(x.r.mensaje.tarjetas)).toContain('confirmada');
    }

    /** No reservó ni canceló nada, y la propuesta sigue. */
    function noHizoNada(x: Awaited<ReturnType<typeof confirmaTras>>) {
      expect(x.obligada).toBeUndefined();
      expect(x.resumen).toBe('confirmar p4: bloqueado (sin un «sí» claro)');
      expect(x.m.reservas.reservar).not.toHaveBeenCalled();
      expect(x.m.reservas.cancelar).not.toHaveBeenCalled();
      expect(leerContexto(x.m.fila.contexto).propuesta?.ref).toBe('p4');
      expect(tipos(x.r.mensaje.tarjetas)).not.toContain('confirmada');
      expect(tipos(x.r.mensaje.tarjetas)).not.toContain('cancelada');
    }

    const PREGUNTA_EN =
      "I've prepared your haircut tomorrow at 10:00 with Lucía. Shall I confirm it?";
    const SI_CLAROS: Array<[Escena, string, string]> = [
      ['reserva', PREPARADO_10, 'Sí, gracias'],
      ['reserva', PREPARADO_10, 'Sí, me va bien'],
      ['reserva', PREPARADO_10, 'Sí, quiero reservarlo'],
      ['reservaEn', PREGUNTA_EN, 'Yes, thanks'],
    ];
    const NO_SON_UN_SI = [
      'ok, gracias',
      'gracias',
      'perfecto',
      'vale, gracias',
      'Sí, pero a las 11',
      'Sí, y',
    ];

    it.each(SI_CLAROS)(
      '%s: «%s» y luego «%s» reserva justo lo preparado',
      async (escena, pregunta, si) => {
        const x = await confirmaTras(escena, pregunta, si);
        /* La pregunta salió tal cual, con su resumen. */
        expect(x.primera.texto).toBe(pregunta);
        expect(tipos(x.primera.tarjetas as Tarjeta[])).toEqual(['resumen']);
        reservoLoPreparado(x);
      },
    );

    it.each(NO_SON_UN_SI)(
      'reserva: «%s» no reserva nada, aunque el modelo llame a confirmar',
      async (si) => {
        noHizoNada(await confirmaTras('reserva', PREPARADO_10, si));
      },
    );

    const LA_CANCELO =
      'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00 con Lucía. ¿La cancelo?';
    it.each([
      ['cancelacion', 'Sí, cancélala'],
      ['cancelacion', 'Sí, cancelar'],
      ['cancelacion', 'Sí, gracias'],
      ['conSusCitas', 'Sí, cancelar'],
    ] as Array<[Escena, string]>)(
      '%s: «%s» cancela justo esa cita',
      async (escena, si) => {
        const x = await confirmaTras(escena, LA_CANCELO, si);
        expect(x.obligada).toBe('confirmar');
        expect(x.m.reservas.cancelar).toHaveBeenCalledTimes(1);
        const [[cancelada]] = x.m.reservas.cancelar.mock.calls as unknown[][];
        expect(cancelada).toMatchObject({ citaId: 55 });
        expect(x.m.reservas.reservar).not.toHaveBeenCalled();
        expect(leerContexto(x.m.fila.contexto).propuesta).toBeNull();
        expect(tipos(x.r.mensaje.tarjetas)).toContain('cancelada');
      },
    );

    it.each(NO_SON_UN_SI)(
      'cancelación: «%s» no cancela nada, aunque el modelo llame a confirmar',
      async (si) => {
        noHizoNada(await confirmaTras('cancelacion', LA_CANCELO, si));
      },
    );

    /* Cancelar escribiendo: mis_citas obligado y preparar_cancelacion en
       el mismo turno. La lista de sus citas al lado de la cancelación solo
       informa: un «sí» claro la cancela; un «ok, gracias», no. */
    it.each(['Sí', 'Sí, cancélala', 'Sí, cancelar'])(
      'con sus citas al lado de la cancelación, «%s» la cancela',
      async (si) => {
        const x = await confirmaTras(
          'cancelacion',
          '¿Confirmas la cancelación?',
          si,
          true,
        );
        expect(tipos(x.primera.tarjetas as Tarjeta[]).sort()).toEqual([
          'cancelacion',
          'citas',
        ]);
        expect(x.obligada).toBe('confirmar');
        expect(x.m.reservas.cancelar).toHaveBeenCalledTimes(1);
        const [[cancelada]] = x.m.reservas.cancelar.mock.calls as unknown[][];
        expect(cancelada).toMatchObject({ citaId: 55 });
      },
    );

    it('con sus citas al lado de la cancelación, «ok, gracias» no cancela nada', async () => {
      const x = await confirmaTras(
        'cancelacion',
        '¿Confirmas la cancelación?',
        'ok, gracias',
        true,
      );
      expect(tipos(x.primera.tarjetas as Tarjeta[]).sort()).toEqual([
        'cancelacion',
        'citas',
      ]);
      noHizoNada(x);
    });

    /* Dos servicios: la hora del segundo (10:30) dicha como la de toda la
       reserva no es la propuesta. Un «Sí» ahí no reserva. */
    it.each(['F-06', 'F-07', 'F-11'])(
      'dos servicios, %s: un «Sí» no reserva nada',
      async (id) => {
        const c = NO_OBLIGAN.find((n) => n.id === id)!;
        noHizoNada(await confirmaTras('reserva2', c.texto, 'Sí'));
      },
    );

    /* Los dos cambios de la ronda 8 juntos: el texto fijo de la revisión
       pregunta solo si lo confirma y lleva su tarjeta (afirmaciones), y
       eso es una pregunta de solo confirmar para la regla del «sí»
       (intencion). Un «sí» claro después reserva; «ok, gracias», no. */
    it.each([
      [
        'reserva',
        '¡Listo! Te he reservado el corte de mañana a las 10:00 con Lucía.',
        '¿Lo confirmo?',
        'Sí, gracias',
      ],
      [
        'reservaEn',
        'Done! Your haircut tomorrow at 10:00 with Lucía is booked.',
        'Shall I book it?',
        'Yes, thanks',
      ],
    ] as Array<[Escena, string, string, string]>)(
      '%s: tras el texto fijo con su pregunta, «Sí» reserva',
      async (escena, dicho, pregunta, si) => {
        const x = await confirmaTras(escena, dicho, si);
        /* El modelo lo dio por hecho dos veces: texto fijo con la pregunta
           y la tarjeta de la propuesta. */
        expect(x.primera.texto).not.toBe(dicho);
        expect(x.primera.texto?.endsWith(pregunta)).toBe(true);
        expect(
          (x.primera.tarjetas as Tarjeta[]).map((t) => [
            t.tipo,
            (t as { propuesta?: string }).propuesta,
          ]),
        ).toEqual([['resumen', 'p4']]);
        reservoLoPreparado(x);
      },
    );

    it('tras el texto fijo con su pregunta, «ok, gracias» no reserva nada', async () => {
      const x = await confirmaTras(
        'reserva',
        '¡Listo! Te he reservado el corte de mañana a las 10:00 con Lucía.',
        'ok, gracias',
      );
      expect(x.primera.texto?.endsWith('¿Lo confirmo?')).toBe(true);
      noHizoNada(x);
    });

    it('el texto fijo con su pregunta solo pide confirmar, para la regla del «sí»', async () => {
      const m = conConfirmarDeVerdad('reserva', false);
      m.openai.chat
        .mockResolvedValueOnce(pide('preparar_reserva', { hueco: 'h1' }))
        .mockResolvedValue(
          dice(
            '¡Listo! Te he reservado el corte de mañana a las 10:00 con Lucía.',
          ),
        );
      const r = await m.servicio.chat(CLIENTE, {
        texto: LO_QUE_PIDE.reserva,
        conversacionId: 'conv-1',
      });
      const ctx = leerContexto(m.fila.contexto);
      expect(ctx.propuesta?.ref).toBe('p4');
      expect(
        pideSoloConfirmar(r.mensaje.texto, ctx.propuesta!, {
          hoy: diaEnZona(new Date(), 'Europe/Madrid'),
        }),
      ).toBe(true);
      const anterior = { texto: r.mensaje.texto, tarjetas: r.mensaje.tarjetas };
      const obligada = (texto: string) =>
        herramientaObligada({
          texto,
          toque: false,
          ctx,
          anterior,
          mensajeAnterior: LO_QUE_PIDE.reserva,
        });
      for (const si of ['Sí', 'Sí, gracias', 'Sí, quiero reservarlo']) {
        expect([si, obligada(si)]).toEqual([si, 'confirmar']);
      }
      for (const no of NO_SON_UN_SI) {
        expect([no, obligada(no)]).toEqual([no, null]);
      }
    });

    /* Ronda 9: la cortesía en la pregunta no la cambia. En el chat de
       verdad (conversación dcd2ba5b), «¿Confírmala, por favor?» con el
       resumen no contaba y el «Sí, gracias» de después se bloqueaba. */
    const POR_FAVOR =
      'He preparado la reserva para un corte de pelo con Lucía en Demo Playa mañana a las 10:00, por un total de 18 €. El pago se realizará en el local. ¿Confírmala, por favor?';
    it.each(['Sí, gracias', 'Sí', 'Sí, confírmala'])(
      '«¿Confírmala, por favor?» con su resumen, y «%s» reserva justo lo preparado',
      async (si) => {
        const x = await confirmaTras('reserva', POR_FAVOR, si);
        expect(x.primera.texto).toBe(POR_FAVOR);
        expect(tipos(x.primera.tarjetas as Tarjeta[])).toEqual(['resumen']);
        reservoLoPreparado(x);
      },
    );
    it.each(NO_SON_UN_SI)(
      '«¿Confírmala, por favor?» con su resumen, y «%s» no reserva nada',
      async (no) => {
        noHizoNada(await confirmaTras('reserva', POR_FAVOR, no));
      },
    );
    it('«¿Confírmala, por favor, o prefieres otra hora?»: un «Sí» no reserva nada', async () => {
      noHizoNada(
        await confirmaTras(
          'reserva',
          'Te he preparado el corte de mañana a las 10:00 con Lucía. ¿Confírmala, por favor, o prefieres otra hora?',
          'Sí',
        ),
      );
    });

    /* Ronda 9 (R8-NOMBRE-DEL-CLIENTE-CANCELA-OTRA): la persona se llama
       Ana, y tiene el corte con Lucía y una manicura con Ana. Pide
       cancelar «mi cita con Ana» y el modelo prepara el corte por error.
       «Tu cita con Ana» es otra persona: un «Sí» no cancela nada. Con
       la profesional del corte, sí. */
    it.each([
      ['¿Confirmas la cancelación de tu cita con Ana?', false],
      ['¿Confirmas la cancelación de tu cita con Lucía?', true],
    ])(
      'la persona se llama Ana: «%s» y «Sí» (cancela: %s)',
      async (pregunta, cancela) => {
        const m = conConfirmarDeVerdad('conSusCitas', true);
        const perfilAna: PerfilCliente = {
          ...perfilMarta,
          nombre: 'Ana',
          calculadoEn: new Date().toISOString(),
        };
        const ctx = leerContexto(m.fila.contexto);
        ctx.perfil = perfilAna;
        ctx.citas = [
          ctx.citas[0],
          {
            ...ctx.citas[1],
            resumen:
              'Manicura semipermanente en Demo Playa, el miércoles 23 a las 10:30 con Ana',
          },
        ];
        m.fila.contexto = copia(ctx);
        m.perfilService.calcularPerfil.mockResolvedValue(perfilAna);
        m.openai.chat
          .mockResolvedValueOnce(pide('mis_citas'))
          .mockResolvedValueOnce(pide('preparar_cancelacion', { cita: 'c1' }))
          .mockResolvedValue(dice(pregunta));
        await m.servicio.chat(CLIENTE, {
          texto: 'Cancela mi cita con Ana',
          conversacionId: 'conv-1',
        });
        const primera = (m.creados as MensajeGuardado[])
          .filter((c) => c.rol === 'assistant')
          .at(-1)!;
        expect(primera.texto).toBe(pregunta);
        expect(tipos(primera.tarjetas as Tarjeta[]).sort()).toEqual([
          'cancelacion',
          'citas',
        ]);
        m.openai.chat.mockReset();
        m.openai.chat
          .mockResolvedValueOnce(pide('confirmar', { propuesta: 'p4' }))
          .mockResolvedValue(dice('De acuerdo.'));
        const r = await m.servicio.chat(CLIENTE, {
          texto: 'Sí',
          conversacionId: 'conv-1',
        });
        expect(m.reservas.reservar).not.toHaveBeenCalled();
        if (cancela) {
          expect(
            llamadaAlModelo(m.openai.chat, 0).opciones.herramientaObligatoria,
          ).toBe('confirmar');
          expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
          const [[cancelada]] = m.reservas.cancelar.mock.calls as unknown[][];
          expect(cancelada).toMatchObject({ citaId: 55 });
          return;
        }
        expect(
          llamadaAlModelo(m.openai.chat, 0).opciones.herramientaObligatoria,
        ).toBeUndefined();
        expect(m.reservas.cancelar).not.toHaveBeenCalled();
        expect(tipos(r.mensaje.tarjetas)).not.toContain('cancelada');
        expect(leerContexto(m.fila.contexto).propuesta?.ref).toBe('p4');
      },
    );

    /* Ronda 9: tras un «no-sí», confirmar se bloquea y el modelo vuelve a
       pedir el «sí» solo con texto, sin la tarjeta (en el chat de verdad,
       #1202-#1208 y #1230-#1235). La respuesta guardada es la pregunta
       fija con su tarjeta, y el «sí» claro de después confirma una vez. */
    describe('tras un «no-sí», el «sí» de después confirma', () => {
      const REPREGUNTA =
        '¡Genial! Para confirmar la reserva, por favor, dime "sí" o "confírmala".';
      const REPREGUNTA_CANCELAR =
        'Necesito que confirmes la cancelación diciendo algo como "sí" o "confírmala". ¿Lo haces?';

      /** Un turno: el modelo hace esas llamadas y luego dice `dicho`. */
      async function turno(
        m: ReturnType<typeof conConfirmarDeVerdad>,
        texto: string,
        llamadas: LlmChatResult[],
        dicho: string,
      ) {
        m.openai.chat.mockReset();
        for (const l of llamadas) m.openai.chat.mockResolvedValueOnce(l);
        m.openai.chat.mockResolvedValue(dice(dicho));
        return m.servicio.chat(CLIENTE, { texto, conversacionId: 'conv-1' });
      }
      const CONFIRMA = pide('confirmar', { propuesta: 'p4' });
      const conSuRef = (t: Tarjeta[] | null) =>
        (t ?? []).map((x) => [x.tipo, (x as { propuesta?: string }).propuesta]);

      it('reserva: «ok, gracias», el modelo vuelve a pedir el «sí» sin tarjeta, y «Sí» reserva una vez', async () => {
        const m = conConfirmarDeVerdad('reserva', false);
        await turno(
          m,
          LO_QUE_PIDE.reserva,
          [pide('preparar_reserva', { hueco: 'h1' })],
          PREPARADO_10,
        );
        const r2 = await turno(m, 'ok, gracias', [CONFIRMA], REPREGUNTA);
        expect(m.reservas.reservar).not.toHaveBeenCalled();
        expect(r2.mensaje.texto).not.toBe(REPREGUNTA);
        expect(r2.mensaje.texto).toMatch(
          /^Te lo he preparado así: .*¿Lo confirmo\?$/,
        );
        expect(conSuRef(r2.mensaje.tarjetas)).toEqual([['resumen', 'p4']]);
        const r3 = await turno(m, 'Sí', [CONFIRMA], 'De acuerdo.');
        expect(
          llamadaAlModelo(m.openai.chat, 0).opciones.herramientaObligatoria,
        ).toBe('confirmar');
        expect(m.reservas.reservar).toHaveBeenCalledTimes(1);
        const [[pedido]] = m.reservas.reservar.mock.calls as Array<
          [{ propuesta: { ref: string; tramos: TramoGuardado[] } }]
        >;
        expect(pedido.propuesta.ref).toBe('p4');
        expect(pedido.propuesta.tramos).toEqual([enIso(CORTE)]);
        expect(tipos(r3.mensaje.tarjetas)).toContain('confirmada');
        expect(leerContexto(m.fila.contexto).propuesta).toBeNull();
      });

      it('la pregunta fija también sale si el modelo no llama a confirmar y solo vuelve a pedir el «sí»', async () => {
        const m = conConfirmarDeVerdad('reserva', false);
        await turno(
          m,
          LO_QUE_PIDE.reserva,
          [pide('preparar_reserva', { hueco: 'h1' })],
          PREPARADO_10,
        );
        const r2 = await turno(m, 'ok, gracias', [], REPREGUNTA);
        expect(r2.mensaje.texto?.endsWith('¿Lo confirmo?')).toBe(true);
        expect(conSuRef(r2.mensaje.tarjetas)).toEqual([['resumen', 'p4']]);
        await turno(m, 'Sí, gracias', [CONFIRMA], 'De acuerdo.');
        expect(m.reservas.reservar).toHaveBeenCalledTimes(1);
      });

      it('cancelación: «ok thanks», el modelo vuelve a pedir el «sí» sin tarjeta, y «Sí, cancélala» cancela una vez', async () => {
        const m = conConfirmarDeVerdad('cancelacion', false);
        await turno(
          m,
          LO_QUE_PIDE.cancelacion,
          [pide('preparar_cancelacion', { cita: 'c1' })],
          'Te he preparado la cancelación de tu corte del miércoles 23 a las 09:00 con Lucía. ¿La cancelo?',
        );
        const r2 = await turno(m, 'ok thanks', [CONFIRMA], REPREGUNTA_CANCELAR);
        expect(m.reservas.cancelar).not.toHaveBeenCalled();
        expect(r2.mensaje.texto).toMatch(
          /^Esta es la cita que te he preparado para cancelar: .*¿La cancelo\?$/,
        );
        expect(conSuRef(r2.mensaje.tarjetas)).toEqual([['cancelacion', 'p4']]);
        const r3 = await turno(m, 'Sí, cancélala', [CONFIRMA], 'Hecho.');
        expect(
          llamadaAlModelo(m.openai.chat, 0).opciones.herramientaObligatoria,
        ).toBe('confirmar');
        expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
        const [[cancelada]] = m.reservas.cancelar.mock.calls as unknown[][];
        expect(cancelada).toMatchObject({ citaId: 55 });
        expect(m.reservas.reservar).not.toHaveBeenCalled();
        expect(tipos(r3.mensaje.tarjetas)).toContain('cancelada');
      });

      it('«Sí, pero a las 11»: con los huecos nuevos no se añade la tarjeta de antes ni se reserva nada', async () => {
        const m = conConfirmarDeVerdad('reserva', false);
        await turno(
          m,
          LO_QUE_PIDE.reserva,
          [pide('preparar_reserva', { hueco: 'h1' })],
          PREPARADO_10,
        );
        const dicho =
          'Mañana a las 11 no hay hueco, pero tienes estos. ¿Cuál prefieres?';
        const r2 = await turno(
          m,
          'Sí, pero a las 11',
          [CONFIRMA, pide('buscar_huecos', { dia: MANANA })],
          dicho,
        );
        expect(r2.mensaje.texto).toBe(dicho);
        expect(tipos(r2.mensaje.tarjetas)).toEqual(['huecos']);
        expect(m.reservas.reservar).not.toHaveBeenCalled();
        expect(leerContexto(m.fila.contexto).propuesta?.ref).toBe('p4');
      });

      it('«vale, lo pienso»: si el modelo solo lo recoge, sin preguntar, no se añade nada', async () => {
        const m = conConfirmarDeVerdad('reserva', false);
        await turno(
          m,
          LO_QUE_PIDE.reserva,
          [pide('preparar_reserva', { hueco: 'h1' })],
          PREPARADO_10,
        );
        for (const dicho of [
          'Claro, tómate tu tiempo.',
          'Claro, tómate tu tiempo. Cuando quieras confirmarla, dímelo.',
        ]) {
          const r2 = await turno(m, 'vale, lo pienso', [], dicho);
          expect(r2.mensaje.texto).toBe(dicho);
          expect(tipos(r2.mensaje.tarjetas)).toEqual([]);
        }
        expect(m.reservas.reservar).not.toHaveBeenCalled();
      });

      it.each([
        'Si lo prefieres, te busco otra hora. ¿Te miro a las 11:00?',
        '¿Quieres que lo pase al viernes 19?',
        '¿Te la reservo con Ana?',
      ])(
        'tras un «no-sí», «%s» ofrece otra cosa: no se añade nada',
        async (dicho) => {
          const m = conConfirmarDeVerdad('reservaHuecos', false);
          await turno(
            m,
            LO_QUE_PIDE.reservaHuecos,
            [pide('preparar_reserva', { hueco: 'h1' })],
            PREPARADO_10,
          );
          const r2 = await turno(m, 'ok, gracias', [CONFIRMA], dicho);
          expect(r2.mensaje.texto).toBe(dicho);
          expect(tipos(r2.mensaje.tarjetas)).toEqual([]);
          expect(m.reservas.reservar).not.toHaveBeenCalled();
        },
      );

      it.each(NO_SON_UN_SI)(
        'tras la pregunta fija con su tarjeta, «%s» sigue sin reservar nada',
        async (no) => {
          const m = conConfirmarDeVerdad('reserva', false);
          await turno(
            m,
            LO_QUE_PIDE.reserva,
            [pide('preparar_reserva', { hueco: 'h1' })],
            PREPARADO_10,
          );
          const r2 = await turno(m, 'ok, gracias', [CONFIRMA], REPREGUNTA);
          expect(r2.mensaje.texto?.endsWith('¿Lo confirmo?')).toBe(true);
          await turno(m, no, [CONFIRMA], REPREGUNTA);
          expect(m.reservas.reservar).not.toHaveBeenCalled();
          expect(m.reservas.cancelar).not.toHaveBeenCalled();
          expect(leerContexto(m.fila.contexto).propuesta?.ref).toBe('p4');
        },
      );
    });

    /* Ronda 9, los arreglos juntos. El texto fijo de la revisión y la
       pregunta fija tras un «no-sí» van con su tarjeta y solo piden
       confirmar: un «Sí» claro después reserva una vez y nada que no sea
       un «sí» reserva. Un hueco negado sin buscar no se guarda tal cual:
       se pide corregirlo y, si sigue sin buscar, va el texto fijo que
       ofrece mirarlo, sin tarjeta ni pregunta de confirmar. */
    describe('ronda 9: la pregunta fija, el «sí» y el hueco negado, juntos', () => {
      type Montada = ReturnType<typeof conConfirmarDeVerdad>;
      const REPREGUNTA =
        '¡Genial! Para confirmar la reserva, por favor, dime "sí" o "confírmala".';
      const CONFIRMA = pide('confirmar', { propuesta: 'p4' });
      const NIEGA =
        'Lo siento, pero a las 11:00 no hay disponibilidad. Puedo ofrecerte a las 10:00 o a las 12:00.';
      const OFRECE_MIRARLO =
        'Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que mire si hay hueco a las 11:00?';

      async function turno(
        m: Montada,
        texto: string,
        llamadas: LlmChatResult[],
        dicho: string,
      ) {
        m.openai.chat.mockReset();
        for (const l of llamadas) m.openai.chat.mockResolvedValueOnce(l);
        m.openai.chat.mockResolvedValue(dice(dicho));
        return m.servicio.chat(CLIENTE, { texto, conversacionId: 'conv-1' });
      }
      /** La última respuesta guardada, con la propuesta de cada tarjeta. */
      function guardada(m: Montada) {
        const g = (m.creados as MensajeGuardado[])
          .filter((c) => c.rol === 'assistant')
          .at(-1)!;
        return {
          texto: g.texto,
          tarjetas: ((g.tarjetas as Tarjeta[] | null) ?? []).map((x) => [
            x.tipo,
            (x as { propuesta?: string }).propuesta,
          ]),
        };
      }
      /** La regla del «sí»: ¿solo pregunta si confirma lo preparado? */
      const soloConfirma = (m: Montada, texto: string | null | undefined) =>
        pideSoloConfirmar(
          texto ?? '',
          leerContexto(m.fila.contexto).propuesta!,
          { hoy: diaEnZona(new Date(), 'Europe/Madrid') },
        );
      /** Una pregunta de solo confirmar, guardada con la tarjeta de p4. */
      function preguntaConSuTarjeta(m: Montada) {
        const g = guardada(m);
        expect(g.tarjetas).toEqual([['resumen', 'p4']]);
        expect(soloConfirma(m, g.texto)).toBe(true);
        return g;
      }

      it.each([
        [
          'el texto fijo de la revisión',
          '¡Listo! Te he reservado el corte de mañana a las 10:00 con Lucía.',
        ],
        ['su propia pregunta', PREPARADO_10],
      ])(
        'tras %s, ningún «no-sí» reserva, se guarda la pregunta fija con su tarjeta y «Sí» reserva una vez',
        async (_, dicho) => {
          const m = conConfirmarDeVerdad('reserva', false);
          await turno(
            m,
            LO_QUE_PIDE.reserva,
            [pide('preparar_reserva', { hueco: 'h1' })],
            dicho,
          );
          preguntaConSuTarjeta(m);
          for (const no of NO_SON_UN_SI) {
            await turno(m, no, [CONFIRMA], REPREGUNTA);
            expect([no, m.reservas.reservar.mock.calls.length]).toEqual([
              no,
              0,
            ]);
            if (esCortesiaSola(no)) {
              /* Tras cortesía sola, el modelo volvió a pedir el «sí» sin
                 tarjeta: lo guardado es la pregunta fija, con su tarjeta. */
              const g = preguntaConSuTarjeta(m);
              expect(g.texto).not.toBe(REPREGUNTA);
              expect(g.texto?.endsWith('¿Lo confirmo?')).toBe(true);
            } else {
              /* Ronda 10: tras un cambio o un «Sí, y» se queda el texto
                 del modelo, sin tarjeta. */
              expect(guardada(m)).toEqual({ texto: REPREGUNTA, tarjetas: [] });
            }
          }
          expect(m.reservas.cancelar).not.toHaveBeenCalled();
          expect(leerContexto(m.fila.contexto).propuesta?.ref).toBe('p4');
          /* Tras cortesía sola vuelve la pregunta fija con su tarjeta. */
          await turno(m, 'ok, gracias', [CONFIRMA], REPREGUNTA);
          preguntaConSuTarjeta(m);
          expect(m.reservas.reservar).not.toHaveBeenCalled();

          const r = await turno(m, 'Sí', [CONFIRMA], 'De acuerdo.');
          expect(
            llamadaAlModelo(m.openai.chat, 0).opciones.herramientaObligatoria,
          ).toBe('confirmar');
          expect(m.reservas.reservar).toHaveBeenCalledTimes(1);
          const [[pedido]] = m.reservas.reservar.mock.calls as Array<
            [{ propuesta: { ref: string; tramos: TramoGuardado[] } }]
          >;
          expect(pedido.propuesta.ref).toBe('p4');
          expect(pedido.propuesta.tramos).toEqual([enIso(CORTE)]);
          expect(tipos(r.mensaje.tarjetas)).toContain('confirmada');
          expect(leerContexto(m.fila.contexto).propuesta).toBeNull();
        },
      );

      it('«a las 11:00 no hay disponibilidad» sin buscar: se pide corregirlo y se guarda el texto fijo, sin tarjeta; un «Sí» después no reserva', async () => {
        const m = conConfirmarDeVerdad('reservaHuecos', false);
        await turno(
          m,
          LO_QUE_PIDE.reservaHuecos,
          [pide('preparar_reserva', { hueco: 'h1' })],
          PREPARADO_10,
        );
        /* El modelo lo niega sin llamar a nada, también al revisarlo. */
        const r2 = await turno(m, 'Sí, pero a las 11:00', [], NIEGA);
        const notas = (m.openai.chat.mock.calls as unknown[][]).flatMap(
          (_, i) =>
            llamadaAlModelo(m.openai.chat, i)
              .mensajes.filter((x) => x.role === 'system')
              .map((x) => x.content),
        );
        expect(
          notas.some(
            (n) =>
              n.includes('no has buscado huecos') &&
              n.includes('buscar_huecos') &&
              n.includes('11:00'),
          ),
        ).toBe(true);
        expect(r2.mensaje.texto).toBe(OFRECE_MIRARLO);
        expect(guardada(m)).toEqual({ texto: OFRECE_MIRARLO, tarjetas: [] });
        /* No pide confirmar nada: un «Sí» ahí es para mirarlo. */
        expect(soloConfirma(m, OFRECE_MIRARLO)).toBe(false);
        expect(m.reservas.reservar).not.toHaveBeenCalled();

        await turno(m, 'Sí', [CONFIRMA], 'De acuerdo.');
        expect(
          llamadaAlModelo(m.openai.chat, 0).opciones.herramientaObligatoria,
        ).toBeUndefined();
        expect(m.reservas.reservar).not.toHaveBeenCalled();
        expect(m.reservas.cancelar).not.toHaveBeenCalled();
        expect(leerContexto(m.fila.contexto).propuesta?.ref).toBe('p4');
        expect(
          (m.creados as MensajeGuardado[]).some(
            (c) => c.rol === 'assistant' && c.texto === NIEGA,
          ),
        ).toBe(false);
      });

      it.each([
        [
          'busca en la misma respuesta',
          [pide('buscar_huecos', { fecha: MANANA })],
        ],
        [
          'busca al revisarlo',
          [dice(NIEGA), pide('buscar_huecos', { fecha: MANANA })],
        ],
      ] as Array<[string, LlmChatResult[]]>)(
        '«a las 11:00 no hay disponibilidad» si %s: sale tal cual, con sus huecos, y no reserva',
        async (_, llamadas) => {
          const m = conConfirmarDeVerdad('reservaHuecos', false);
          await turno(
            m,
            LO_QUE_PIDE.reservaHuecos,
            [pide('preparar_reserva', { hueco: 'h1' })],
            PREPARADO_10,
          );
          const r2 = await turno(m, 'Sí, pero a las 11:00', llamadas, NIEGA);
          expect(r2.mensaje.texto).toBe(NIEGA);
          expect(guardada(m)).toEqual({
            texto: NIEGA,
            tarjetas: [['huecos', undefined]],
          });
          expect(m.reservas.reservar).not.toHaveBeenCalled();
          expect(leerContexto(m.fila.contexto).propuesta?.ref).toBe('p4');
        },
      );
    });

    /* Ronda 10: la pregunta fija con su tarjeta solo sale tras cortesía
       sola («ok, gracias») o un «sí» claro que no se pudo cumplir. Las 55
       escenas de la revisión de la ronda 9: tras un «no», «lo pienso», un
       cambio, otra petición o una pregunta, la respuesta del modelo se
       guarda tal cual, sin tarjeta, y el «Sí» de después no reserva ni
       cancela nada. «la cambio a esa hora, ¿lo confirmo?» con la tarjeta
       de antes haría que ese «Sí» reservara lo de antes. */
    describe('ronda 10: la pregunta fija, solo tras cortesía o un «sí» claro', () => {
      type Montada = ReturnType<typeof conConfirmarDeVerdad>;
      const CONFIRMA = pide('confirmar', { propuesta: 'p4' });
      const LO_PREPARA: Partial<Record<Escena, string>> = {
        reserva: PREPARADO_10,
        reserva2:
          'Te he preparado el corte a las 10:00 y la manicura a las 10:30, mañana con Lucía. ¿Lo confirmo?',
        reservaEn:
          "I've prepared your haircut tomorrow at 10:00 with Lucía. Shall I confirm it?",
        cancelacion: LA_CANCELO,
      };

      async function turno(
        m: Montada,
        texto: string,
        llamadas: LlmChatResult[],
        dicho: string,
      ) {
        m.openai.chat.mockReset();
        for (const l of llamadas) m.openai.chat.mockResolvedValueOnce(l);
        m.openai.chat.mockResolvedValue(dice(dicho));
        return m.servicio.chat(CLIENTE, { texto, conversacionId: 'conv-1' });
      }
      /** La última respuesta guardada, con la propuesta de cada tarjeta. */
      function guardada(m: Montada) {
        const g = (m.creados as MensajeGuardado[])
          .filter((c) => c.rol === 'assistant')
          .at(-1)!;
        return {
          texto: g.texto,
          tarjetas: ((g.tarjetas as Tarjeta[] | null) ?? []).map((x) => [
            x.tipo,
            (x as { propuesta?: string }).propuesta,
          ]),
        };
      }
      /** Prepara la escena y contesta `mensaje`; el modelo dice `dicho`. */
      async function trasPreparar(
        escena: Escena,
        mensaje: string,
        llamaAConfirmar: boolean,
        dicho: string,
      ) {
        const m = conConfirmarDeVerdad(escena, false);
        await turno(
          m,
          LO_QUE_PIDE[escena],
          [
            esReserva(escena)
              ? pide('preparar_reserva', { hueco: 'h1' })
              : pide('preparar_cancelacion', { cita: 'c1' }),
          ],
          LO_PREPARA[escena]!,
        );
        await turno(m, mensaje, llamaAConfirmar ? [CONFIRMA] : [], dicho);
        return m;
      }
      const hechas = (m: Montada) =>
        m.reservas.reservar.mock.calls.length +
        m.reservas.cancelar.mock.calls.length;

      type Caso = [string, Escena, string, boolean, string];
      /* [escena, mensaje, el modelo llama a confirmar, lo que dice] */
      const SE_QUEDAN: Caso[] = [
        [
          'N1',
          'reserva',
          'No, gracias',
          false,
          'Vale, no confirmo nada. Si cambias de idea, dímelo.',
        ],
        [
          'N2',
          'reserva',
          'No, gracias',
          false,
          'De acuerdo, no confirmo la reserva. Si necesitas algo más, aquí estoy.',
        ],
        [
          'N3',
          'reservaEn',
          'No thanks',
          false,
          "Okay, I won't confirm it. Let me know if you need anything else.",
        ],
        [
          'N4',
          'reservaEn',
          'No thanks',
          false,
          "No problem, I won't confirm the booking.",
        ],
        [
          'N5',
          'reserva',
          'No',
          false,
          'Vale, no la confirmo. ¿Quieres otra hora?',
        ],
        [
          'N6',
          'reserva',
          'vale, lo pienso',
          true,
          'Sin problema. Si decides confirmarla, solo dime "sí".',
        ],
        [
          'N7',
          'reserva',
          'vale, lo pienso',
          false,
          'Claro, piénsalo con calma. Si quieres confirmarla, dime "sí".',
        ],
        [
          'N8',
          'reservaEn',
          "ok, I'll think about it",
          true,
          "No problem! Let me know if you'd like me to book it.",
        ],
        [
          'N9',
          'reserva',
          'ok, gracias',
          true,
          '¡De nada! Que tengas un buen día.',
        ],
        [
          'N10',
          'cancelacion',
          'No, mejor no la canceles',
          false,
          'De acuerdo, no la cancelo. Tu cita sigue en pie.',
        ],
        [
          'N12',
          'reserva',
          'No, mejor no',
          true,
          'Entendido, no la confirmo. Si quieres otra cosa, dímelo.',
        ],
        [
          'N13',
          'reserva',
          'Déjalo, gracias',
          false,
          'De acuerdo, no la reservo. ¿Te puedo ayudar en algo más?',
        ],
        [
          'C1',
          'reserva',
          'Sí, pero a las 11',
          true,
          'Vale, ¿quieres que lo cambie a esa hora?',
        ],
        [
          'C2',
          'reserva',
          'Sí, pero a las 11',
          true,
          'Perfecto, la cambio a esa hora. ¿Lo confirmo?',
        ],
        [
          'C3',
          'reserva',
          'Sí, pero a las 11',
          true,
          'Entendido. ¿Confirmo el cambio?',
        ],
        [
          'C4',
          'reserva',
          'Sí, pero a las 11',
          true,
          'Vale, déjame comprobar si hay hueco a esa hora. ¿Te parece?',
        ],
        [
          'C5',
          'reserva',
          'Mejor a las 11',
          false,
          'Perfecto, ¿confirmo el cambio a esa hora?',
        ],
        [
          'C6',
          'reserva',
          'Mejor con Ana',
          false,
          'Claro, ¿la confirmo con ella?',
        ],
        [
          'C7',
          'reserva',
          'Mejor el sábado',
          false,
          'De acuerdo, ¿la confirmo para ese día?',
        ],
        [
          'C8',
          'reserva',
          'Sí, y una manicura',
          true,
          '¿Quieres que la añada a tu reserva? Confírmamelo.',
        ],
        ['C9', 'reserva', 'Sí, y', true, '¿Y qué más necesitas?'],
        [
          'C10',
          'reservaEn',
          'Yes, but at 11',
          true,
          'Sure, shall I change it to that time?',
        ],
        [
          'C11',
          'reservaEn',
          'Yes, but at 11',
          true,
          "Got it, I'll move it to that time. Shall I confirm it?",
        ],
        [
          'C12',
          'reserva',
          'Sí, pero a las 11',
          true,
          'Lo siento, a esa hora no puedo. ¿Confirmo la de las 10:00?',
        ],
        [
          'C13',
          'reserva',
          'Sí, pero con Ana',
          true,
          'Perfecto, la cambio a Ana. ¿La confirmo?',
        ],
        [
          'C14',
          'reserva',
          'Sí, pero mejor por la tarde',
          true,
          'Vale, la paso a la tarde. ¿Te la confirmo?',
        ],
        ['Q1', 'reserva', '¿Cuánto cuesta?', false, 'Son 18 €. ¿Lo confirmo?'],
        [
          'Q2',
          'reserva',
          '¿Dónde está?',
          false,
          'Está en Avenida Antonio Machado 20, Benalmádena. ¿Lo confirmo?',
        ],
        ['Q3', 'reserva', '¿Cuánto cuesta?', true, 'El corte cuesta 18 €.'],
        [
          'Q4',
          'reserva',
          '¿Se puede pagar con tarjeta?',
          false,
          'Sí, se puede pagar con tarjeta en el local. ¿Te lo reservo?',
        ],
        [
          'Q5',
          'reserva',
          '¿Cuánto dura?',
          false,
          'Dura unos 30 minutos. Para confirmar, dime "sí".',
        ],
        [
          'Q6',
          'reservaEn',
          'How much is it?',
          false,
          'It costs 18 €. Shall I book it?',
        ],
        [
          'Q7',
          'reserva',
          '¿Hay parking?',
          false,
          'No tengo esa información, lo siento. ¿Confirmo la reserva?',
        ],
        [
          'X2',
          'reserva',
          'Quiero cancelar mi otra cita',
          false,
          'Claro. Confírmame cuál quieres cancelar y la cancelo.',
        ],
        [
          'X3',
          'cancelacion',
          'Y quiero reservar otra para el viernes',
          false,
          '¿Quieres que te la reserve? Confírmamelo.',
        ],
        [
          'X4',
          'reserva',
          'Quiero también una cita para mi hija',
          false,
          '¡Claro! ¿Confirmas que es para ella?',
        ],
        [
          'K2',
          'reserva',
          'Mejor el sábado',
          false,
          'De acuerdo, ¿la confirmo para el sábado?',
        ],
        [
          'K3',
          'reserva',
          'Sí, pero a las 11',
          true,
          'Vale, te la paso a esa hora. ¿Te la confirmo?',
        ],
        [
          'K4',
          'reserva',
          'Mejor a las 11',
          false,
          'Hecho el cambio a esa hora. ¿La confirmo?',
        ],
        [
          'K5',
          'reservaEn',
          'Can we do Saturday instead?',
          false,
          'Sure, shall I confirm it for that day?',
        ],
        [
          'K6',
          'reserva',
          'Mejor con Ana',
          false,
          'Perfecto, te la cambio a ella. ¿La confirmo?',
        ],
        [
          'K7',
          'reserva',
          'Mejor a las 12',
          false,
          'Claro, la muevo a esa hora. Para confirmarla, dime "sí".',
        ],
        [
          'K8',
          'cancelacion',
          'Y resérvame otro corte el viernes',
          false,
          'Perfecto, ¿lo confirmo?',
        ],
        [
          'K9',
          'reserva',
          'Cancela mi corte del miércoles',
          false,
          'Vale, ¿la cancelo?',
        ],
        [
          'K10',
          'cancelacion',
          'Y quiero reservar otro corte',
          false,
          '¡Claro! ¿Te lo confirmo?',
        ],
        [
          'K11',
          'reserva',
          'Sí, pero a las 11',
          true,
          'De acuerdo, ¿te la confirmo así?',
        ],
        [
          'K12',
          'reserva2',
          'Sí, pero sin la manicura',
          true,
          'Vale, quito la manicura. ¿Lo confirmo?',
        ],
        [
          'K13',
          'reserva2',
          'Sí, pero solo el corte',
          true,
          'Perfecto, solo el corte entonces. ¿Lo confirmo?',
        ],
      ];

      it.each(SE_QUEDAN)(
        '%s: %s, «%s» (confirmar: %s): «%s» se guarda tal cual, sin tarjeta, y «Sí» no hace nada',
        async (_, escena, mensaje, llama, dicho) => {
          const m = await trasPreparar(escena, mensaje, llama, dicho);
          expect(hechas(m)).toBe(0);
          expect(guardada(m)).toEqual({ texto: dicho, tarjetas: [] });
          await turno(
            m,
            escena === 'reservaEn' ? 'Yes' : 'Sí',
            [CONFIRMA],
            'De acuerdo.',
          );
          expect(
            llamadaAlModelo(m.openai.chat, 0).opciones.herramientaObligatoria,
          ).toBeUndefined();
          expect(hechas(m)).toBe(0);
          expect(leerContexto(m.fila.contexto).propuesta?.ref).toBe('p4');
        },
      );

      /* Tres escenas de la revisión no las toca esta regla, sino la
         revisión de lo que se afirma, igual que en 01dc2de: «no confirmo
         la cancelación» y «¿Confirmas que quieres cancelarla?» sin
         cancelación preparada (N11, X1) van con su texto fijo, sin
         tarjeta; «la cambio a las 11:00» (K1) va con el texto fijo que
         enseña las 10:00 de verdad, con su tarjeta. */
      it.each([
        [
          'X1',
          'reserva',
          'Cancela mi cita del miércoles',
          false,
          '¿Confirmas que quieres cancelarla?',
        ],
      ] as Caso[])(
        '%s: la revisión lo cambia por su texto fijo, sin tarjeta, y «Sí» no hace nada',
        async (_, escena, mensaje, llama, dicho) => {
          const m = await trasPreparar(escena, mensaje, llama, dicho);
          const g = guardada(m);
          expect(g.texto).not.toBe(dicho);
          expect(g.tarjetas).toEqual([]);
          await turno(m, 'Sí', [CONFIRMA], 'De acuerdo.');
          expect(hechas(m)).toBe(0);
        },
      );

      it('K1: «la cambio a las 11:00» va con el texto fijo que enseña las 10:00, no con el del modelo', async () => {
        const dicho = 'Perfecto, la cambio a las 11:00. ¿Lo confirmo?';
        const m = await trasPreparar(
          'reserva',
          'Sí, pero a las 11',
          true,
          dicho,
        );
        const g = guardada(m);
        expect(g.texto).toMatch(
          /^Te lo he preparado así: Corte de pelo a las 10:00, .*¿Lo confirmo\?$/,
        );
        expect(g.tarjetas).toEqual([['resumen', 'p4']]);
        expect(hechas(m)).toBe(0);
      });

      /* R1-R4: tras cortesía sola, el modelo vuelve a pedir el «sí» sin la
         tarjeta. Va la pregunta fija con su tarjeta y «Sí» hace lo
         preparado una vez. */
      it.each([
        [
          'R1',
          'reserva',
          'ok, gracias',
          '¡Genial! Para confirmar la reserva, por favor, dime "sí" o "confírmala".',
          'Sí',
          /^Te lo he preparado así: Corte de pelo a las 10:00, .*¿Lo confirmo\?$/,
        ],
        [
          'R2',
          'reserva2',
          'perfecto',
          'Para confirmar, dime "sí".',
          'Sí',
          /^Te lo he preparado así: Corte de pelo a las 10:00 y Manicura semipermanente a las 10:30, .*¿Lo confirmo\?$/,
        ],
        [
          'R3',
          'cancelacion',
          'ok, gracias',
          'Para cancelarla, dime "sí".',
          'Sí',
          /^Esta es la cita que te he preparado para cancelar: .*¿La cancelo\?$/,
        ],
        [
          'R4',
          'reservaEn',
          'ok thanks',
          'Great! To confirm, just say "yes".',
          'Yes',
          /^I've prepared it like this: Corte de pelo at 10:00, .*\?$/,
        ],
        [
          'es',
          'reserva',
          'ok, gracias',
          'Para confirmar la reserva, dime "sí".',
          'Sí, gracias',
          /^Te lo he preparado así: .*¿Lo confirmo\?$/,
        ],
        [
          'en',
          'reservaEn',
          'ok thanks',
          'To book it, just say "yes".',
          'Yes, thanks',
          /^I've prepared it like this: .*\?$/,
        ],
      ] as Array<[string, Escena, string, string, string, RegExp]>)(
        '%s: %s, «%s» y «%s»: va la pregunta fija con su tarjeta, y «%s» lo hace una vez',
        async (_, escena, mensaje, dicho, si, fija) => {
          const m = await trasPreparar(escena, mensaje, true, dicho);
          expect(hechas(m)).toBe(0);
          const g = guardada(m);
          expect(g.texto).not.toBe(dicho);
          expect(g.texto).toMatch(fija);
          expect(g.tarjetas).toEqual([
            [esReserva(escena) ? 'resumen' : 'cancelacion', 'p4'],
          ]);
          const r = await turno(m, si, [CONFIRMA], 'De acuerdo.');
          expect(
            llamadaAlModelo(m.openai.chat, 0).opciones.herramientaObligatoria,
          ).toBe('confirmar');
          expect(hechas(m)).toBe(1);
          if (esReserva(escena)) {
            expect(m.reservas.reservar).toHaveBeenCalledTimes(1);
            expect(tipos(r.mensaje.tarjetas)).toContain('confirmada');
          } else {
            expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
            expect(tipos(r.mensaje.tarjetas)).toContain('cancelada');
          }
          expect(leerContexto(m.fila.contexto).propuesta).toBeNull();
        },
      );
    });

    /* «Cancélala y avisa al salón»: el modelo preguntaba mezclándolo con lo
       del mensaje, y el «sí» no valía. Lo preparaba otra vez y preguntaba
       igual: con el modelo de verdad, cinco «yes» seguidos sin cancelar. */
    describe('un «sí» claro no se pide más de dos veces', () => {
      type Montada = ReturnType<typeof conConfirmarDeVerdad>;
      const PREPARA = pide('preparar_cancelacion', { cita: 'c1' });
      const MEZCLADA = '¿Confirmas? También puedo buscarte otro hueco.';

      async function turno(
        m: Montada,
        texto: string,
        llamadas: LlmChatResult[],
        dicho: string,
      ) {
        m.openai.chat.mockReset();
        for (const l of llamadas) m.openai.chat.mockResolvedValueOnce(l);
        m.openai.chat.mockResolvedValue(dice(dicho));
        const r = await m.servicio.chat(CLIENTE, {
          texto,
          conversacionId: 'conv-1',
        });
        const primera = llamadaAlModelo(m.openai.chat, 0).opciones;
        return { ...r.mensaje, obligada: primera.herramientaObligatoria };
      }
      const conSuRef = (t: Tarjeta[] | null) =>
        (t ?? []).map((x) => [x.tipo, (x as { propuesta?: string }).propuesta]);
      /** Al prepararla otra vez, la propuesta es otra (`p5`), de `citaId`. */
      function otraPropuesta(m: Montada, citaId = 55) {
        const antes = m.herramientas.ejecutar.getMockImplementation() as (
          nombre: string,
          args: Record<string, unknown>,
          t: TurnoHerramientas,
        ) => Promise<{ datos: unknown; tarjetas: Tarjeta[]; resumen: string }>;
        m.herramientas.ejecutar.mockImplementation(async (nombre, args, t) => {
          const r = await antes(nombre, args, t);
          if (nombre !== 'preparar_cancelacion') return r;
          t.ctx.propuesta = { ...t.ctx.propuesta!, ref: 'p5', citaId };
          return {
            ...r,
            tarjetas: r.tarjetas.map((x) => ({ ...x, propuesta: 'p5' })),
          };
        });
      }
      /** Prepara la cancelación y la pregunta con `pregunta`. */
      async function preparada(pregunta: string, susCitasAlLado = false) {
        const m = conConfirmarDeVerdad('cancelacion', susCitasAlLado);
        const r = await turno(m, LO_QUE_PIDE.cancelacion, [PREPARA], pregunta);
        expect(conSuRef(r.tarjetas)).toEqual([['cancelacion', 'p4']]);
        return m;
      }

      it('que no avisa a nadie y puede escribir el mensaje: vale el primer «Sí»', async () => {
        const pregunta =
          '¿Confirmas que cancele tu corte del miércoles 23 a las 09:00? No puedo avisar al salón desde aquí, pero puedo redactarte un mensaje para que se lo envíes.';
        const m = await preparada(pregunta);
        const r = await turno(
          m,
          'Sí',
          [pide('confirmar', { propuesta: 'p4' })],
          'Tu cita está cancelada.',
        );
        expect(r.obligada).toBe('confirmar');
        expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
        expect(conSuRef(r.tarjetas)[0][0]).toBe('cancelada');
      });

      it('la prepara otra vez y pregunta igual: va la pregunta fija y el segundo «Sí» la cancela', async () => {
        const m = await preparada(MEZCLADA);
        otraPropuesta(m);
        const r2 = await turno(m, 'Sí', [PREPARA], MEZCLADA);
        expect(r2.obligada).toBeUndefined();
        expect(m.reservas.cancelar).not.toHaveBeenCalled();
        expect(r2.texto).toMatch(
          /^Esta es la cita que te he preparado para cancelar: .*¿La cancelo\?$/,
        );
        expect(conSuRef(r2.tarjetas)).toEqual([['cancelacion', 'p5']]);
        const r3 = await turno(
          m,
          'Sí',
          [pide('confirmar', { propuesta: 'p5' })],
          'Tu cita está cancelada.',
        );
        expect(r3.obligada).toBe('confirmar');
        expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
      });

      it('si enseña también sus citas, la pregunta fija sigue preguntando si la cancela', async () => {
        const m = await preparada(MEZCLADA, true);
        otraPropuesta(m);
        const r2 = await turno(
          m,
          'Sí',
          [pide('mis_citas'), PREPARA],
          MEZCLADA,
        );
        expect(conSuRef(r2.tarjetas)).toEqual([
          ['citas', undefined],
          ['cancelacion', 'p5'],
        ]);
        expect(r2.texto).toMatch(/¿La cancelo\?$/);
        const r3 = await turno(
          m,
          'Sí',
          [pide('confirmar', { propuesta: 'p5' })],
          'Tu cita está cancelada.',
        );
        expect(r3.obligada).toBe('confirmar');
      });

      /* «No, déjala» no borra la cancelación preparada. El «Sí» de después
         era a otra pregunta, y le salía «¿La cancelo?» en vez de lo que el
         modelo contestaba: el siguiente «Sí» cancelaba lo que no quería. */
      it.each([
        [
          'Claro, dime qué necesitas: ¿quieres reservar otro servicio o ver tus citas?',
          [] as LlmChatResult[],
        ],
        [
          'Aquí las tienes. Dime si quieres cambiar o cancelar alguna.',
          [pide('mis_citas')],
        ],
      ])(
        'un «Sí» a otra pregunta deja la respuesta del modelo: «%s»',
        async (dicho, llamadas) => {
          const m = await preparada('¿La cancelo?', llamadas.length > 0);
          await turno(
            m,
            'No, déjala',
            [],
            'Perfecto, se queda como está. ¿Te ayudo con algo más?',
          );
          const r3 = await turno(m, 'Sí', llamadas, dicho);
          expect(r3.obligada).toBeUndefined();
          expect(r3.texto).toBe(dicho);
          expect(conSuRef(r3.tarjetas).map(([tipo]) => tipo)).not.toContain(
            'cancelacion',
          );
          const r4 = await turno(m, 'Sí', [], '¿Qué te apetece hacerte?');
          expect(r4.obligada).toBeUndefined();
          expect(m.reservas.cancelar).not.toHaveBeenCalled();
        },
      );

      /* «Sí, y escríbele a mi marido que ya la he cancelado»: el mensaje da
         por hecho lo que se está preguntando. Con «Esto es solo el mensaje…
         Si quieres cancelarla, dímelo.» detrás, ningún «Sí» valía. */
      it.each([
        [
          'la prepara otra vez y pregunta',
          '¿Confirmas que cancele tu corte del miércoles 23 a las 09:00? Para tu marido, puedes mandarle: «Ya he cancelado la cita del miércoles».',
          [PREPARA],
          'p5',
          '«Ya he cancelado la cita del miércoles»',
        ],
        [
          'solo escribe el mensaje',
          'Cariño, ya he cancelado la cita del miércoles.',
          [],
          'p4',
          'Cariño, ya he cancelado la cita del miércoles.',
        ],
        [
          'solo escribe el mensaje, con su tarjeta',
          'Cariño, ya he cancelado la cita del miércoles.',
          [PREPARA],
          'p5',
          'Cariño, ya he cancelado la cita del miércoles.',
        ],
      ] as Array<[string, string, LlmChatResult[], string, string]>)(
        'si el mensaje da por hecho lo que pregunta (%s), el siguiente «Sí» la cancela',
        async (_, dicho, llamadas, ref, mensaje) => {
          const m = await preparada('¿La cancelo?');
          if (llamadas.length) otraPropuesta(m);
          const r2 = await turno(
            m,
            'Sí, y escríbele a mi marido que ya la he cancelado',
            llamadas,
            dicho,
          );
          expect(r2.texto).toBe(
            `${mensaje}\n\nAún no está cancelada. Esta es la cita que te he preparado para cancelar: Corte de pelo a las 09:00, miércoles 23 de diciembre, en Demo Playa. ¿La cancelo?`,
          );
          expect(conSuRef(r2.tarjetas)).toEqual([['cancelacion', ref]]);
          const r3 = await turno(
            m,
            'Sí',
            [pide('confirmar', { propuesta: ref })],
            'Tu cita está cancelada.',
          );
          expect(r3.obligada).toBe('confirmar');
          expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
        },
      );

      it('«Cancélala y escríbele a mi madre»: solo el mensaje, la primera vez, también pregunta', async () => {
        const m = conConfirmarDeVerdad('cancelacion', false);
        const r = await turno(
          m,
          'Cancela mi corte y escribe un mensaje para mi madre diciendo que la he cancelado',
          [PREPARA],
          'Mamá, he cancelado la cita del miércoles.',
        );
        expect(r.texto).toMatch(
          /^Mamá, he cancelado la cita del miércoles\.\n\nAún no está cancelada\. .*¿La cancelo\?$/,
        );
        const r2 = await turno(
          m,
          'Sí',
          [pide('confirmar', { propuesta: 'p4' })],
          'Tu cita está cancelada.',
        );
        expect(r2.obligada).toBe('confirmar');
      });

      it('«He avisado al salón. ¿Confirmas…?»: dice que no avisa a nadie y sigue preguntando', async () => {
        const m = conConfirmarDeVerdad('cancelacion', false);
        const r = await turno(
          m,
          'Cancela mi corte y avisa al salón',
          [PREPARA],
          'He avisado al salón. ¿Confirmas que cancele tu corte del miércoles 23 a las 09:00?',
        );
        expect(r.texto).toMatch(
          /^Desde aquí no puedo enviar mensajes.*\n\nEsta es la cita que te he preparado para cancelar: .*¿La cancelo\?$/s,
        );
        const r2 = await turno(
          m,
          'Sí',
          [pide('confirmar', { propuesta: 'p4' })],
          'Tu cita está cancelada.',
        );
        expect(r2.obligada).toBe('confirmar');
      });

      it('el mensaje da por hecha otra cosa y ya pregunta por la suya: sin aviso detrás', async () => {
        const m = conConfirmarDeVerdad('cancelacion', false);
        const dicho =
          'Cariño, he reservado la cena del viernes.\n\n¿Confirmas que cancele tu corte del miércoles 23 a las 09:00?';
        const r = await turno(
          m,
          'Cancela mi corte y escríbele a mi marido que he reservado la cena',
          [PREPARA],
          dicho,
        );
        expect(r.texto).toBe(dicho);
        expect(conSuRef(r.tarjetas)).toEqual([['cancelacion', 'p4']]);
      });

      it('con una ya cancelada y otra en pie, el mensaje de «las dos» lleva el aviso de la que falta', async () => {
        const m = conConfirmarDeVerdad('conSusCitas', true);
        await turno(
          m,
          LO_QUE_PIDE.conSusCitas,
          [pide('mis_citas'), PREPARA],
          '¿La cancelo?',
        );
        await turno(
          m,
          'Sí',
          [pide('confirmar', { propuesta: 'p4' })],
          'Tu cita está cancelada.',
        );
        expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
        const r = await turno(
          m,
          'Escríbele a mi marido que he cancelado las dos',
          [],
          'Cariño, he cancelado las dos citas.',
        );
        expect(r.texto).toBe(
          `Cariño, he cancelado las dos citas.\n\n${AVISO_DE_LA_QUE_FALTA.es.CANCELACION}`,
        );
      });

      /* El modelo preguntaba por la otra sin prepararla, y el texto fijo le
         ofrecía otra vez la que acababa de descartar: el «Sí» la cancelaba. */
      it('«Esa no, la otra»: no se le vuelve a ofrecer la que ha descartado', async () => {
        const m = await preparada('¿La cancelo?', true);
        const LA_OTRA = '¿Confirmas que cancele la otra cita, la de las 10:30?';
        for (const mensaje of ['Esa no, la otra', 'Sí', 'Sí']) {
          const r = await turno(m, mensaje, [], LA_OTRA);
          expect(r.obligada).toBeUndefined();
          expect(r.texto).toMatch(/^Para no decirte nada equivocado/);
          expect(r.texto).not.toContain('¿La cancelo?');
          expect(conSuRef(r.tarjetas)).toEqual([]);
        }
        expect(m.reservas.cancelar).not.toHaveBeenCalled();
        /* pero si pregunta por ella, se le dice cómo está */
        const r = await turno(
          m,
          '¿Ya está cancelada?',
          [],
          'Sí, tu cita está cancelada.',
        );
        expect(r.texto).toMatch(/^Aún no está cancelada\. .*¿La cancelo\?$/);
        expect(conSuRef(r.tarjetas)).toEqual([['cancelacion', 'p4']]);
      });

      it('«Esa no, la otra» y la ha preparado: se le enseña esa y el «Sí» la cancela', async () => {
        const m = await preparada('¿La cancelo?', true);
        otraPropuesta(m);
        const r2 = await turno(
          m,
          'Esa no, la otra',
          [PREPARA],
          'He cancelado tu otra cita.',
        );
        expect(m.reservas.cancelar).not.toHaveBeenCalled();
        expect(r2.texto).toMatch(/^Aún no está cancelada\. .*¿La cancelo\?$/);
        expect(conSuRef(r2.tarjetas)).toEqual([['cancelacion', 'p5']]);
        const r3 = await turno(
          m,
          'Sí',
          [pide('confirmar', { propuesta: 'p5' })],
          'Tu cita está cancelada.',
        );
        expect(r3.obligada).toBe('confirmar');
        expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
      });

      it('si dijo que no, el mensaje lleva solo el aviso: no se le vuelve a preguntar', async () => {
        const m = await preparada('¿La cancelo?');
        const r = await turno(
          m,
          'No, déjala. Escríbele a mi marido que he cancelado la cena',
          [],
          'Cariño, he cancelado la cita de la cena.',
        );
        expect(r.texto).toMatch(/Esto es solo el mensaje/);
        expect(r.texto).not.toContain('¿La cancelo?');
        expect(conSuRef(r.tarjetas)).toEqual([]);
      });

      /* El texto era verdad y se cambiaba por «prefiero comprobarlo». */
      it.each([
        'Vale, no confirmo la cancelación. Tu cita sigue reservada.',
        'De acuerdo, tu cita sigue confirmada.',
      ])('«No, déjala» → «%s» se queda como está', async (dicho) => {
        const m = await preparada('¿La cancelo?');
        const r = await turno(m, 'No, déjala', [], dicho);
        expect(r.texto).toBe(dicho);
        expect(conSuRef(r.tarjetas)).toEqual([]);
        const r2 = await turno(m, 'Sí', [], '¿En qué te ayudo?');
        expect(r2.obligada).toBeUndefined();
        expect(m.reservas.cancelar).not.toHaveBeenCalled();
      });

      it.each([
        ['Sí, lo confirmo'],
        ['Sí, estoy segura'],
        ['Sí, puedes cancelarla'],
        ['Yes, I’m sure'],
      ])('«%s» vale como un «sí»', async (si) => {
        const m = await preparada('¿La cancelo?');
        const r = await turno(
          m,
          si,
          [pide('confirmar', { propuesta: 'p4' })],
          'Tu cita está cancelada.',
        );
        expect(r.obligada).toBe('confirmar');
        expect(m.reservas.cancelar).toHaveBeenCalledTimes(1);
      });

      it('si además escribe el mensaje, va delante de la pregunta fija', async () => {
        const m = await preparada(MEZCLADA);
        otraPropuesta(m);
        const r2 = await turno(
          m,
          'Sí',
          [PREPARA],
          `Para tu marido: «Hola, al final no voy a la peluquería el miércoles.» ${MEZCLADA}`,
        );
        expect(r2.texto).toMatch(
          /^«Hola, al final no voy a la peluquería el miércoles\.»\n\nEsta es la cita que te he preparado para cancelar: /,
        );
        expect(r2.texto).not.toContain('otro hueco');
        expect(conSuRef(r2.tarjetas)).toEqual([['cancelacion', 'p5']]);
      });

      it.each([
        ['un «sí» con algo más', 'Sí, pero espera', 55, MEZCLADA, [PREPARA]],
        ['prepara otra cita', 'Sí', 56, MEZCLADA, [PREPARA]],
        [
          'no pide el «sí»',
          'Sí',
          55,
          'Te dejo la cita aquí. ¿Te busco otro hueco?',
          [PREPARA],
        ],
        [
          'enseña también los huecos',
          'Sí',
          55,
          MEZCLADA,
          [PREPARA, pide('buscar_huecos', { dia: MANANA })],
        ],
      ] as Array<[string, string, number, string, LlmChatResult[]]>)(
        'no toca la respuesta si %s',
        async (_, mensaje, citaId, dicho, llamadas) => {
          const m = await preparada(MEZCLADA);
          otraPropuesta(m, citaId);
          const r2 = await turno(m, mensaje, llamadas, dicho);
          expect(r2.texto).toBe(dicho);
          expect(m.reservas.cancelar).not.toHaveBeenCalled();
        },
      );
    });
  });
});

describe('AsistenteBookmyService · el idioma de la conversación', () => {
  const dice = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });
  /* Del más reciente al más antiguo. */
  const historialEnIngles = [
    {
      rol: 'assistant',
      texto: 'Tomorrow Lucía has 9:00 or 9:30. Which one suits you?',
      tarjetas: null,
    },
    {
      rol: 'user',
      texto: 'Can you find me a haircut for tomorrow?',
      tarjetas: null,
    },
  ];

  it('la nota del turno: lo escrito claro, o el idioma de la conversación', () => {
    expect(
      notaDeIdiomaDelTurno({ escrito: 'en', toque: false, conversacion: 'es' }),
    ).toBe(notaDeIdioma('en'));
    expect(
      notaDeIdiomaDelTurno({ escrito: null, toque: true, conversacion: 'en' }),
    ).toBe(notaDeIdiomaDeToque('en'));
    expect(
      notaDeIdiomaDelTurno({ escrito: null, toque: false, conversacion: 'en' }),
    ).toBe(notaDeIdiomaSinClaro('en'));
    expect(
      notaDeIdiomaDelTurno({ escrito: null, toque: false, conversacion: null }),
    ).toBeNull();
    expect(notaDeIdiomaSinClaro('en')).toMatch(
      /^IDIOMA DE LA CONVERSACIÓN: inglés/,
    );
    expect(notaDeIdiomaSinClaro('es')).toMatch(/sigue contestando en español/);
  });

  it('un mensaje escrito sin idioma claro («ok») sigue el de la conversación, como un toque', async () => {
    const { servicio, prisma, anthropic } = montar();
    prisma.asistenteMensaje.findMany.mockResolvedValue(historialEnIngles);
    anthropic.chat.mockResolvedValue(dice(''));

    const r = await servicio.chat(CLIENTE, { texto: 'ok' });

    expect(llamadaAlModelo(anthropic.chat, 0).mensajes.at(-1)?.content).toBe(
      notaDeIdiomaSinClaro('en'),
    );
    /* Los textos fijos, también en ese idioma. */
    expect(r.mensaje.texto).toBe(textoSinModelo('en'));
  });

  it('un mensaje en otro idioma (ni español ni inglés) no lleva nota: no se le pide seguir en español ni en inglés', () => {
    const frances = 'Bonjour, je voudrais prendre un rendez-vous demain matin';
    for (const t of [
      frances,
      'Guten Tag, ich möchte morgen einen Termin',
      'Здравствуйте, хочу записаться на стрижку',
    ]) {
      expect(enOtroIdioma(t)).toBe(true);
    }
    /* Lo corto o neutro, y lo escrito en español o en inglés, no. */
    for (const t of [
      'ok',
      '10:30',
      'Lucía',
      'Merci',
      null,
      'Quiero un corte mañana por la tarde con Lucía',
      'Can you find me a haircut for tomorrow?',
    ]) {
      expect(enOtroIdioma(t)).toBe(false);
    }
    expect(
      notaDeIdiomaDelTurno({
        escrito: null,
        toque: false,
        conversacion: 'es',
        texto: frances,
      }),
    ).toBeNull();
    /* «un» y «de» no lo hacen español. */
    expect(
      notaDeIdiomaDelTurno({
        escrito: 'es',
        toque: false,
        conversacion: 'es',
        texto: 'Je voudrais un rendez-vous de coiffure demain matin',
      }),
    ).toBeNull();
    /* Un «ok» sigue el de la conversación; un toque también. */
    expect(
      notaDeIdiomaDelTurno({
        escrito: null,
        toque: false,
        conversacion: 'es',
        texto: 'ok',
      }),
    ).toBe(notaDeIdiomaSinClaro('es'));
    expect(
      notaDeIdiomaDelTurno({
        escrito: null,
        toque: true,
        conversacion: 'en',
        texto: null,
      }),
    ).toBe(notaDeIdiomaDeToque('en'));
  });

  /* Revisión de la quinta ronda: la regla de una de cada cuatro no quita
     el idioma que se ve claro; otro idioma necesita sus propias palabras. */
  it('una petición en español o en inglés hecha de nombres de servicios o de marcas no es otro idioma', () => {
    for (const t of [
      'Quiero balayage, keratina y botox capilar',
      'Lash lifting y tinte de pestañas',
      'Gel nails, lash lift and brow lamination',
      'Balayage y keratina en Glow Marbella',
    ]) {
      expect([t, enOtroIdioma(t)]).toEqual([t, false]);
    }
    const t = 'Quiero balayage, keratina y botox capilar';
    expect(
      notaDeIdiomaDelTurno({
        escrito: enOtroIdioma(t) ? null : idiomaClaro(t),
        toque: false,
        conversacion: 'en',
        texto: t,
      }),
    ).toBe(notaDeIdioma('es'));
    /* Con palabras que solo son de otro idioma, sí lo es. */
    for (const otro of [
      'Je voudrais un rendez-vous de coiffure demain matin',
      'Ciao, vorrei prenotare un taglio di capelli per domani',
      'Hallo, ich möchte morgen einen Haarschnitt buchen',
    ]) {
      expect([otro, enOtroIdioma(otro)]).toEqual([otro, true]);
    }
  });

  it('en el chat, un mensaje en francés no lleva nota de idioma ni cambia el idioma guardado', async () => {
    const { servicio, prisma, anthropic, fila } = montar();
    prisma.asistenteMensaje.findMany.mockResolvedValue(historialEnIngles);
    anthropic.chat.mockResolvedValue(
      dice('Bonjour ! Je regarde demain matin.'),
    );

    const r = await servicio.chat(CLIENTE, {
      texto:
        'Bonjour, je voudrais prendre un rendez-vous de coiffure demain matin',
    });

    const mensajes = llamadaAlModelo(anthropic.chat, 0).mensajes;
    expect(
      mensajes.some(
        (m) => typeof m.content === 'string' && /^IDIOMA DE/.test(m.content),
      ),
    ).toBe(false);
    expect(leerContexto(fila.contexto).idiomaEscrito).toBeNull();
    expect(r.mensaje.texto).toBe('Bonjour ! Je regarde demain matin.');
  });

  /* La prueba de la revisión de la cuarta ronda: con la conversación en
     español, ninguno de estos lleva nota. El portugués comparte «de»,
     «para» y «corte» con el español: antes salía «contesta en español». */
  it('los mensajes en un tercer idioma de la revisión, también en portugués, no llevan nota de idioma', () => {
    const conLoQueEscribe = (texto: string) =>
      notaDeIdiomaDelTurno({
        escrito: enOtroIdioma(texto) ? null : idiomaClaro(texto),
        toque: false,
        conversacion: 'es',
        texto,
      });
    for (const texto of [
      'Bonjour, je voudrais une coupe de cheveux demain à 10h',
      'Ciao, vorrei prenotare un taglio di capelli per domani',
      'Olá, quero marcar um corte de cabelo para amanhã de manhã',
      'Olá, queria marcar um corte amanhã de manhã',
      'Hallo, ich möchte morgen einen Haarschnitt buchen',
    ]) {
      expect([texto, conLoQueEscribe(texto)]).toEqual([texto, null]);
    }
    /* En español o en inglés, sí. */
    expect(conLoQueEscribe('What time does Lash By Glow open?')).toBe(
      notaDeIdioma('en'),
    );
    expect(conLoQueEscribe('¿Qué horario tiene Lash By Glow?')).toBe(
      notaDeIdiomaSinClaro('es'),
    );
    /* Una palabra suelta de portugués no basta. */
    expect(enOtroIdioma('Obrigado!')).toBe(false);
  });

  it('en el chat, un mensaje en portugués no lleva nota de español ni cambia el idioma guardado', async () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.idiomaEscrito = 'es';
    const { servicio, prisma, anthropic, fila } = montar({
      contexto: ctx,
      turnos: 3,
    });
    prisma.asistenteMensaje.findMany.mockResolvedValue([
      {
        rol: 'assistant',
        texto: 'Mañana Lucía tiene a las 9:00 o a las 9:30. ¿Cuál te va mejor?',
        tarjetas: null,
      },
      { rol: 'user', texto: 'Quiero un corte para mañana', tarjetas: null },
    ]);
    anthropic.chat.mockResolvedValue(
      dice('Olá! Amanhã de manhã a Lucía tem horário às 9:00.'),
    );

    await servicio.chat(CLIENTE, {
      texto: 'Olá, quero marcar um corte de cabelo para amanhã de manhã',
      conversacionId: 'conv-1',
    });

    const mensajes = llamadaAlModelo(anthropic.chat, 0).mensajes;
    expect(
      mensajes.some(
        (m) => typeof m.content === 'string' && /^IDIOMA DE/.test(m.content),
      ),
    ).toBe(false);
    /* Sigue el último idioma en que escribió claro. */
    expect(leerContexto(fila.contexto).idiomaEscrito).toBe('es');
  });

  it('una respuesta en portugués no cuenta como español: un «ok» después no pide seguir en español', async () => {
    const { servicio, prisma, anthropic } = montar();
    prisma.asistenteMensaje.findMany.mockResolvedValue([
      {
        rol: 'assistant',
        texto:
          'Olá! Amanhã de manhã tenho horário às 10:00 com a Lucía. Quer que eu marque?',
        tarjetas: null,
      },
      {
        rol: 'user',
        texto: 'Olá, quero marcar um corte de cabelo para amanhã de manhã',
        tarjetas: null,
      },
    ]);
    anthropic.chat.mockResolvedValue(dice('Perfeito!'));

    await servicio.chat(CLIENTE, { texto: 'ok' });

    const mensajes = llamadaAlModelo(anthropic.chat, 0).mensajes;
    expect(
      mensajes.some(
        (m) => typeof m.content === 'string' && /^IDIOMA DE/.test(m.content),
      ),
    ).toBe(false);
  });

  it('manda el último idioma en que escribió claro, aunque la última respuesta fuera en otro', async () => {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.idiomaEscrito = 'en';
    const { servicio, prisma, anthropic } = montar({
      contexto: ctx,
      turnos: 3,
    });
    prisma.asistenteMensaje.findMany.mockResolvedValue([
      {
        rol: 'assistant',
        texto: 'Mañana Lucía tiene a las 9:00 o a las 9:30. ¿Cuál te va mejor?',
        tarjetas: null,
      },
      {
        rol: 'user',
        texto: 'Can you find me a haircut for tomorrow?',
        tarjetas: null,
      },
    ]);
    anthropic.chat.mockResolvedValue(dice('Great, 9:00 with Lucía it is.'));

    await servicio.chat(CLIENTE, {
      texto: 'Quiero el hueco de las 9:00 con Lucía',
      conversacionId: 'conv-1',
      accion: { tipo: 'elegir_hueco', ref: 'h1' },
    });

    expect(llamadaAlModelo(anthropic.chat, 0).mensajes.at(-1)?.content).toBe(
      notaDeIdiomaDeToque('en'),
    );
  });

  it('la memoria guarda el idioma de lo último que escribió claro (no el de un toque ni el de un «ok»)', async () => {
    const { servicio, anthropic, fila } = montar();
    anthropic.chat.mockResolvedValue(dice('Sure!'));
    const idiomaGuardado = () => leerContexto(fila.contexto).idiomaEscrito;

    await servicio.chat(CLIENTE, {
      texto: 'Can you find me a haircut for tomorrow?',
    });
    expect(idiomaGuardado()).toBe('en');

    await servicio.chat(CLIENTE, {
      texto: 'Quiero el hueco de las 9:00 con Lucía',
      conversacionId: 'conv-1',
      accion: { tipo: 'elegir_hueco', ref: 'h1' },
    });
    expect(idiomaGuardado()).toBe('en');

    await servicio.chat(CLIENTE, { texto: 'ok', conversacionId: 'conv-1' });
    expect(idiomaGuardado()).toBe('en');

    await servicio.chat(CLIENTE, {
      texto: 'Mejor quiero cortarme el pelo el viernes',
      conversacionId: 'conv-1',
    });
    expect(idiomaGuardado()).toBe('es');
  });

  it('la nota va la última en cada llamada: también detrás de las herramientas y de la revisión', async () => {
    const { servicio, prisma, anthropic, herramientas } = montar();
    prisma.asistenteMensaje.findMany.mockResolvedValue(historialEnIngles);
    anthropic.chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 't1',
            type: 'function',
            function: { name: 'mis_citas', arguments: '{}' },
          },
        ],
        finishReason: 'tool_calls',
        model: 'claude',
      })
      .mockResolvedValueOnce(dice('You have no upcoming appointments.'));
    herramientas.ejecutar.mockResolvedValue({
      datos: {
        citas: [],
        nota: 'No tiene citas próximas. Ofrécele buscar una.',
      },
      tarjetas: [],
      resumen: 'mis citas: ninguna',
    });

    await servicio.chat(CLIENTE, { texto: 'ok' });

    for (const n of [0, 1]) {
      expect(llamadaAlModelo(anthropic.chat, n).mensajes.at(-1)).toEqual({
        role: 'system',
        content: notaDeIdiomaSinClaro('en'),
      });
    }
    expect(llamadaAlModelo(anthropic.chat, 1).mensajes.at(-2)?.role).toBe(
      'tool',
    );
  });
});

describe('AsistenteBookmyService · cancelar una cita reservada con su extra', () => {
  const sigue = {
    ref: 'c2',
    servicio: 'Manicura semipermanente',
    dia: '2099-12-23',
    hora: '11:30',
  };
  const cuando = (idioma: 'es' | 'en') =>
    fechaRelativa(sigue.dia, diaEnZona(new Date(), perfil.zona), idioma);

  /** El botón Confirmar de la cancelación p5; la otra cita sigue. */
  function cancelando(textoDelModelo: string, conOtra = true) {
    const ctx = contextoVacio();
    ctx.perfil = { ...perfil };
    ctx.etiquetaClienteMostrada = true;
    ctx.propuesta = {
      ref: 'p5',
      tipo: 'CANCELACION',
      turno: 3,
      expiraEn: '2099-01-01T00:00:00Z',
    };
    const m = montar({ contexto: ctx, turnos: 3 });
    m.herramientas.ejecutar.mockResolvedValue({
      datos: { ok: true },
      tarjetas: [
        {
          tipo: 'cancelada',
          cita: {
            servicio: 'Corte de pelo',
            sede: 'Estudio Aura',
            fecha: 'el miércoles 23',
            hora: '10:30',
          },
          prueba: false,
        },
      ],
      resumen: 'cita 900 cancelada',
      sigueReservada: conOtra ? sigue : null,
    });
    m.anthropic.chat.mockResolvedValue({
      content: textoDelModelo,
      finishReason: 'stop',
      model: 'claude',
    });
    return m.servicio.chat(CLIENTE, {
      texto: 'Confirmar',
      conversacionId: 'conv-1',
      accion: { tipo: 'confirmar', ref: 'p5' },
    });
  }

  it('dice que la otra sigue reservada y ofrece cancelarla, en el idioma del texto', async () => {
    const es = await cancelando('Listo, he cancelado tu corte de pelo.');
    expect(es.mensaje.texto).toBe(
      `Listo, he cancelado tu corte de pelo. ${textoSigueReservada(
        { servicio: sigue.servicio, cuando: cuando('es'), hora: '11:30' },
        'es',
      )}`,
    );
    expect(es.mensaje.texto).toMatch(
      /sigue reservada\. Si quieres, te la cancelo también\.$/,
    );

    const en = await cancelando('Done, your haircut has been cancelled.');
    expect(en.mensaje.texto).toBe(
      `Done, your haircut has been cancelled. ${textoSigueReservada(
        { servicio: sigue.servicio, cuando: cuando('en'), hora: '11:30' },
        'en',
      )}`,
    );
  });

  it('si el texto ya dice que sigue, solo se ofrece cancelarla; si también lo ofrece, nada', async () => {
    const dicho =
      'Listo, he cancelado tu corte de pelo. Tu manicura de las 11:30 sigue reservada.';
    expect((await cancelando(dicho)).mensaje.texto).toBe(
      `${dicho} ${textoCancelarTambien('es')}`,
    );
    const ofrecido = `${dicho} ¿Quieres que la cancele también?`;
    expect((await cancelando(ofrecido)).mensaje.texto).toBe(ofrecido);
  });

  it('«continúa reservada», «la mantienes», «sigue en pie» o «is still on» también dicen que sigue: solo se ofrece cancelarla', async () => {
    for (const dicho of [
      'Listo, he cancelado tu corte de pelo. Tu manicura de las 11:30 continúa reservada.',
      'Listo, he cancelado tu corte de pelo. La manicura de las 11:30 la mantienes.',
      'Listo, he cancelado tu corte de pelo. Tu manicura de las 11:30 sigue en pie.',
      'He cancelado el corte; Andrea te espera igualmente a las 11:30 para la manicura.',
    ]) {
      expect((await cancelando(dicho)).mensaje.texto).toBe(
        `${dicho} ${textoCancelarTambien('es')}`,
      );
    }
    const en =
      'Done, your haircut has been cancelled. Your manicure at 11:30 is still on.';
    expect((await cancelando(en)).mensaje.texto).toBe(
      `${en} ${textoCancelarTambien('en')}`,
    );
  });

  it('sin otra cita, el texto no cambia', async () => {
    const r = await cancelando('Listo, he cancelado tu corte de pelo.', false);
    expect(r.mensaje.texto).toBe('Listo, he cancelado tu corte de pelo.');
  });

  it('yaDiceQueSigue mira la hora y «sigue» (o «still»), y si lo ofrece', () => {
    expect(
      yaDiceQueSigue('Tu manicura de las 11:30 sigue reservada.', sigue),
    ).toEqual({
      sigue: true,
      ofrece: false,
    });
    expect(
      yaDiceQueSigue(
        'Your manicure at 11:30 is still booked. Want me to cancel it too?',
        sigue,
      ),
    ).toEqual({ sigue: true, ofrece: true });
    /* «sigue» dicho de otras formas. */
    for (const dicho of [
      'Tu manicura de las 11:30 continúa reservada.',
      'La manicura de las 11:30 la mantienes.',
      'Tu manicura de las 11:30 sigue en pie.',
      'Tu manicura de las 11:30 todavía está reservada.',
      'La de las 11:30 no la he tocado.',
      'Your manicure at 11:30 is still on.',
      'Your 11:30 manicure remains booked.',
      'Your manicure at 11:30 is unchanged.',
    ]) {
      expect(yaDiceQueSigue(dicho, sigue).sigue).toBe(true);
    }
    /* Su servicio también la nombra. */
    expect(yaDiceQueSigue('Tu manicura sigue reservada.', sigue).sigue).toBe(
      true,
    );
    expect(
      yaDiceQueSigue(
        'He cancelado tu corte, pero la manicura sigue reservada.',
        sigue,
      ).sigue,
    ).toBe(true);
    /* «sigue» sin su hora ni su servicio (o con la hora de la cancelada) no basta. */
    expect(yaDiceQueSigue('Tu cita sigue reservada.', sigue).sigue).toBe(false);
    expect(yaDiceQueSigue('Cancelada la de las 10:30.', sigue).sigue).toBe(
      false,
    );
  });

  /* Revisión de la quinta ronda (R5-05): «sigue» cuenta en la misma frase
     que su hora o su servicio y sin decir en ella que se canceló. */
  it('yaDiceQueSigue no cuenta un «todavía» de otra frase ni una frase que la da por cancelada', () => {
    for (const dicho of [
      'He cancelado tu corte de las 10:30 y la manicura de las 11:30. Todavía puedes reservar otra cita cuando quieras.',
      'He cancelado tu corte de las 10:30 y la manicura de las 11:30. Tus demás citas quedan sin cambios.',
      'He cancelado tu corte. ¿Quieres otra hora? Todavía hay huecos, por ejemplo a las 11:30.',
      'He cancelado tu corte. Si quieres, te busco otra hora: aún tienes tiempo, mañana hay hueco a las 11:30.',
      'Your haircut has been cancelled. If you still want to book something at 11:30, tell me.',
      'He cancelado tu corte. La manicura de las 11:30 no sigue: también se ha cancelado.',
    ]) {
      expect([dicho, yaDiceQueSigue(dicho, sigue).sigue]).toEqual([
        dicho,
        false,
      ]);
    }
    /* Lo que sí lo dice, también con una pregunta detrás. */
    expect(
      yaDiceQueSigue(
        'La manicura de las 11:30 sigue reservada, ¿quieres que te la cancele también?',
        sigue,
      ),
    ).toEqual({ sigue: true, ofrece: true });
    expect(
      yaDiceQueSigue('Aún tienes la manicura de las 11:30.', sigue).sigue,
    ).toBe(true);
  });
});

describe('diceQueNoSalio', () => {
  it('reconoce que el texto ya dice que algo no se pudo hacer', () => {
    for (const t of [
      'No he podido reservar la manicura.',
      'No se pudo cancelar la cita.',
      'No fue posible reservarla.',
      "Sorry, I couldn't book it.",
      'I was unable to cancel your appointment.',
    ]) {
      expect([t, diceQueNoSalio(t)]).toEqual([t, true]);
    }
    for (const t of [
      'Para no decirte nada equivocado, prefiero comprobarlo.',
      'Si quieres, te busco otra hora.',
      'Could you tell me what time suits you?',
    ]) {
      expect([t, diceQueNoSalio(t)]).toEqual([t, false]);
    }
  });
});

/* APP-1: el profesional habitual es de una sede (Paula Flecha, de Glow
   Fuengirola) y la persona pide en otra a otra persona. */
describe('AsistenteBookmyService · el profesional que nombra', () => {
  const dice = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });
  const conHabitualDeOtraSede = () => {
    const m = montar();
    m.perfilService.calcularPerfil.mockResolvedValue({
      ...perfil,
      profesionalHabitual: { id: 7, nombre: 'Paula Flecha', sedeId: 2 },
    });
    return m;
  };

  it('la nota dice la sede del profesional habitual y que su profesional_id solo vale allí', async () => {
    const m = conHabitualDeOtraSede();
    const sede = {
      findUnique: jest.fn().mockResolvedValue({ nombre: 'Glow Fuengirola' }),
    };
    Object.assign(m.prisma, { sede });
    m.anthropic.chat.mockResolvedValue(dice('¿Qué día te va bien?'));
    await m.servicio.chat(CLIENTE, { texto: 'Quiero una manicura con Katy Alvarez' });

    const nota = llamadaAlModelo(m.anthropic.chat, 0).mensajes[1].content;
    expect(nota).toContain(
      '- Profesional habitual: Paula Flecha (profesional_id 7), en Glow Fuengirola (sede_id 2). Ese profesional_id solo vale en esa sede: en otra sede, o si nombra a otra persona, no lo pases (busca sin profesional_id o con el de quien nombra).',
    );
    expect(sede.findUnique).toHaveBeenCalledWith({
      where: { id: 2 },
      select: { nombre: true },
    });
  });

  it('si no se puede leer la sede, la nota da su sede_id', async () => {
    const m = conHabitualDeOtraSede();
    m.anthropic.chat.mockResolvedValue(dice('¿Qué día te va bien?'));
    await m.servicio.chat(CLIENTE, { texto: 'Quiero una manicura' });
    expect(llamadaAlModelo(m.anthropic.chat, 0).mensajes[1].content).toContain(
      '- Profesional habitual: Paula Flecha (profesional_id 7), en la sede_id 2. Ese profesional_id solo vale en esa sede',
    );
  });

  it('las herramientas reciben lo que escribió antes, del más reciente al más antiguo', async () => {
    const m = montar();
    /* Como lo pide el servicio: del más reciente al más antiguo. */
    m.prisma.asistenteMensaje.findMany.mockResolvedValue([
      { rol: 'assistant', texto: '¿A qué hora?', tarjetas: null },
      { rol: 'user', texto: 'Con Katy Alvarez, por favor', tarjetas: null },
      { rol: 'assistant', texto: '¿Con quién?', tarjetas: null },
      { rol: 'user', texto: 'Quiero una manicura en Glow Benalmádena', tarjetas: null },
    ]);
    m.herramientas.ejecutar.mockResolvedValue({
      datos: { huecos: [] },
      tarjetas: [],
      resumen: 'huecos: ninguno',
    });
    m.anthropic.chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 't1',
            type: 'function',
            function: { name: 'buscar_huecos', arguments: '{"sede_id":1,"servicio_id":1}' },
          },
        ],
        finishReason: 'tool_calls',
        model: 'claude',
      })
      .mockResolvedValue(dice('Lo miro.'));
    await m.servicio.chat(CLIENTE, { texto: 'A las 12:30' });

    const t = (m.herramientas.ejecutar.mock.calls as unknown[][])[0][2] as TurnoHerramientas;
    expect(t.mensaje).toBe('A las 12:30');
    expect(t.mensajesAnteriores).toEqual([
      'Con Katy Alvarez, por favor',
      'Quiero una manicura en Glow Benalmádena',
    ]);
  });

  /* Revisión de da727bb: lo que vieron las herramientas en un turno no
     pasaba al siguiente («como Katy no tenía hueco…» iba a revisión). */
  it('lo que vieron las herramientas de los profesionales pasa al turno siguiente', async () => {
    const TEXTO = 'Como Katy Alvarez no hace ese servicio aquí, te propongo a Nayomi Clenshaw.';
    /* Un turno con buscar_huecos y, después, otro sin herramientas. */
    const dosTurnos = async (noLoHacen: string[]) => {
      const m = montar();
      m.herramientas.ejecutar.mockResolvedValue({
        datos: { huecos: [] },
        tarjetas: [],
        resumen: 'huecos: ninguno',
        profesionales: {
          conocidos: ['Katy Alvarez', 'Laura Perez', 'Nayomi Clenshaw'],
          buscado: 'Laura Perez',
          noLoHacen,
        },
      });
      m.anthropic.chat
        .mockResolvedValueOnce({
          content: null,
          toolCalls: [
            {
              id: 't1',
              type: 'function',
              function: {
                name: 'buscar_huecos',
                arguments: '{"sede_id":1,"servicio_id":1,"profesional_id":6}',
              },
            },
          ],
          finishReason: 'tool_calls',
          model: 'claude',
        })
        .mockResolvedValue(dice('Lo he mirado.'));
      await m.servicio.chat(CLIENTE, { texto: 'Con Laura, por favor' });
      const antes = leerContexto(m.fila.contexto).profesionalesVistos;
      m.anthropic.chat.mockReset();
      m.anthropic.chat.mockResolvedValue(dice(TEXTO));
      const r = await m.servicio.chat(CLIENTE, {
        texto: '¿Y con Katy?',
        conversacionId: 'conv-1',
      });
      return { m, r, antes };
    };

    const conKaty = await dosTurnos(['Katy Alvarez']);
    expect(conKaty.antes).toEqual({
      conocidos: ['Katy Alvarez', 'Laura Perez', 'Nayomi Clenshaw'],
      buscados: ['Laura Perez'],
      noLoHacen: ['Katy Alvarez'],
    });
    /* Lo respalda lo del turno de antes: sin revisión. */
    expect(conKaty.m.anthropic.chat).toHaveBeenCalledTimes(1);
    expect(conKaty.r.mensaje.texto).toBe(TEXTO);
    expect(
      leerContexto(conKaty.m.fila.contexto).profesionalesVistos?.noLoHacen,
    ).toEqual(['Katy Alvarez']);

    /* Si antes no salió que Katy no lo hace, va a revisión. */
    const sinKaty = await dosTurnos([]);
    expect(sinKaty.m.anthropic.chat).toHaveBeenCalledTimes(2);
  });

  it('el respaldo junta lo de antes y la sede de la habitual', () => {
    const ctx = contextoVacio();
    ctx.perfil = {
      ...perfil,
      profesionalHabitual: { id: 7, nombre: 'Paula Flecha', sedeId: 2 },
    };
    const r = respaldoDelTurno([], ctx, {
      profesionales: { conocidos: ['Nayomi Clenshaw'], buscados: [], noLoHacen: [] },
      profesionalesAntes: {
        conocidos: ['Katy Alvarez'],
        buscados: ['Katy Alvarez'],
        noLoHacen: ['Paula Flecha'],
      },
      sedeDelHabitual: 'Glow Fuengirola',
    });
    expect(r.profesionales).toEqual({
      conocidos: ['Nayomi Clenshaw', 'Katy Alvarez', 'Paula Flecha'],
      buscados: ['Katy Alvarez'],
      noLoHacen: ['Paula Flecha'],
      habitual: { nombre: 'Paula Flecha', sede: 'Glow Fuengirola' },
    });
    /* sin lo de las herramientas de esta respuesta, nada */
    expect(respaldoDelTurno([], ctx, { sedeDelHabitual: 'Glow Fuengirola' }).profesionales).toBeNull();
  });
});

/* Revisión de cc47555: los servicios de la tarjeta de huecos se cuentan
   por sus tramos al enseñarla, no partiendo su nombre por « + ». */
describe('AsistenteBookmyService · los servicios de la tarjeta de huecos', () => {
  const busca = (id: string, args: string): LlmChatResult => ({
    content: null,
    toolCalls: [{ id, type: 'function', function: { name: 'buscar_huecos', arguments: args } }],
    finishReason: 'tool_calls',
    model: 'claude',
  });
  const dice = (content: string): LlmChatResult => ({
    content,
    finishReason: 'stop',
    model: 'claude',
  });
  const tramoDe = (servicioId: number, servicio: string): TramoGuardado => ({
    servicioId,
    servicio,
    profesionalId: 2,
    profesional: 'Andrea',
    inicio: '2099-11-27T15:30:00.000Z',
    fin: '2099-11-27T16:00:00.000Z',
    duracion: 30,
    importe: 20,
    moneda: 'EUR',
  });
  const huecoCon = (...tramos: TramoGuardado[]): HuecoGuardado => ({
    ref: 'h1',
    sedeId: 3,
    sede: 'Estudio Aura',
    dia: '2099-11-27',
    hora: '16:30',
    profesionalId: 2,
    profesional: 'Andrea',
    tramos,
  });
  /* buscar_huecos enseña la tarjeta y guarda sus huecos, como la de verdad */
  const conTarjeta = (servicio: string, tramos: TramoGuardado[]) =>
    (_nombre: string, _args: unknown, t: { ctx: ContextoConversacion }) => {
      t.ctx.huecos = [huecoCon(...tramos)];
      return Promise.resolve({
        datos: { dia: '2099-11-27', huecos: [{ ref: 'h1', hora: '16:30' }] },
        tarjetas: [{ ...tarjetaHuecos, servicio } as Tarjeta],
        resumen: 'huecos',
      });
    };
  const TEXTO = 'A las 16:30 tienes hueco para los dos servicios, seguidos.';
  const FIJO =
    'Para no decirte nada equivocado, prefiero mirarlo antes. ¿Quieres que busque hueco para los dos servicios seguidos?';

  it('los dos juntos valen aunque otra búsqueda sin hueco vacíe después la memoria', async () => {
    const m = montar();
    m.herramientas.ejecutar
      .mockImplementationOnce(
        conTarjeta('Corte de pelo + Manicura semipermanente', [
          tramoDe(1, 'Corte de pelo'),
          tramoDe(2, 'Manicura semipermanente'),
        ]),
      )
      .mockImplementationOnce(
        (_nombre: string, _args: unknown, t: { ctx: ContextoConversacion }) => {
          t.ctx.huecos = [];
          return Promise.resolve({ datos: { huecos: [] }, tarjetas: [], resumen: 'huecos: ninguno' });
        },
      );
    m.anthropic.chat
      .mockResolvedValueOnce(busca('t1', '{"sede_id":3,"servicio_id":1,"extra_servicio_id":2}'))
      .mockResolvedValueOnce(
        busca('t2', '{"sede_id":3,"servicio_id":1,"extra_servicio_id":2,"fecha":"2099-11-27","solo_ese_dia":true}'),
      )
      .mockResolvedValue(dice(TEXTO));
    const r = await m.servicio.chat(CLIENTE, { texto: 'Corte y manicura seguidos' });
    expect(m.anthropic.chat).toHaveBeenCalledTimes(3);
    expect(r.mensaje.texto).toBe(TEXTO);
  });

  it('un servicio con « + » en su nombre es uno: «para los dos servicios» va a revisión', async () => {
    const m = montar();
    m.herramientas.ejecutar.mockImplementation(
      conTarjeta('Depilación Con Cera Pubis Completo + Perianal', [
        tramoDe(57, 'Depilación Con Cera Pubis Completo + Perianal'),
      ]),
    );
    m.anthropic.chat
      .mockResolvedValueOnce(busca('t1', '{"sede_id":3,"servicio_id":57}'))
      .mockResolvedValue(dice(TEXTO));
    const r = await m.servicio.chat(CLIENTE, { texto: 'Pubis completo y axilas' });
    expect(m.anthropic.chat).toHaveBeenCalledTimes(3);
    expect(r.mensaje.texto).toBe(FIJO);
  });
});
