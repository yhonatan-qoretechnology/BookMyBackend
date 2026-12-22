import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  AsistenteBookmyConfig,
  PlanEmpresa,
  Prisma,
  Role,
} from '@prisma/client';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { PlanService } from '../../data/empresa/plan.service';
import { PrismaService } from '../../prisma/prisma.service';
import { Idioma, idiomaDe } from '../logica/formato';
import { zonaValida } from '../logica/tiempo';
import { AsistenteConfigService } from '../servicios/config.service';
import {
  AlcanceNegocio,
  ConversacionNegocio,
  EstadoNegocio,
  MensajeVisibleNegocio,
  MotivoNegocio,
  RespuestaChatNegocio,
  RolNegocio,
  SedeDelAlcance,
  SesionNegocio,
  TarjetaNegocio,
  TopesNegocio,
} from './asistente-negocio.tipos';
import { ChatNegocioDto } from './dto/chat-negocio.dto';
import { leerMemoriaNegocio, memoriaNegocioVacia } from './memoria-negocio';
import {
  ConversacionDelTurno,
  turnoNegocioEnCurso,
  TurnoNegocioService,
} from './turno-negocio.service';

/** El canal de las conversaciones del panel. */
export const CANAL_NEGOCIO = 'NEGOCIO';

/** Los canales que cuenta el tope de toda la plataforma (no PRUEBA). */
export const CANALES_DE_LA_PLATAFORMA = ['APP', CANAL_NEGOCIO];

/** Los mensajes que se pintan al abrir el chat (los últimos). */
const MENSAJES_VISIBLES = 60;

const ZONA_POR_DEFECTO = process.env.APP_TIMEZONE || 'Europe/Madrid';

const inicioDelDiaUtc = () => {
  const d = new Date();
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
};

/* ── Textos fijos (es/en) ──────────────────────────────────── */

const SALUDO: Record<Idioma, string> = {
  es: '¡Hola! Soy tu Asistente Bookmy. Dime para qué cliente quieres reservar, cancelar o mover una cita y lo preparo. Antes de cambiar nada, te pido que lo confirmes.',
  en: "Hi! I'm your Bookmy Assistant. Tell me which client you want to book, cancel or move an appointment for and I'll set it up. I'll ask you to confirm before changing anything.",
};

const SUGERENCIAS: Record<Idioma, readonly string[]> = {
  es: [
    '¿Qué citas hay hoy?',
    'Reserva una cita para un cliente',
    'Mueve una cita a otro día',
    'Da de alta un cliente nuevo',
  ],
  en: [
    'What appointments are there today?',
    'Book an appointment for a client',
    'Move an appointment to another day',
    'Add a new client',
  ],
};

const NO_DISPONIBLE: Record<
  Exclude<MotivoNegocio, null>,
  Record<Idioma, string>
> = {
  sin_alcance: {
    es: 'El asistente no está disponible para tu cuenta.',
    en: 'The assistant is not available for your account.',
  },
  sin_plan: {
    es: 'El Asistente Bookmy es para negocios con Bookmy CRM Pro o Bookmy Platino.',
    en: 'The Bookmy Assistant is for businesses with Bookmy CRM Pro or Bookmy Platinum.',
  },
  apagado: {
    es: 'El asistente no está disponible ahora mismo.',
    en: 'The assistant is not available right now.',
  },
  negocio_apagado: {
    es: 'El asistente está apagado para tu negocio. Si lo necesitas, escribe a Bookmy.',
    en: 'The assistant is turned off for your business. If you need it, contact Bookmy.',
  },
  sin_proveedor: {
    es: 'El asistente no está disponible ahora mismo. Vuelve a intentarlo en un rato.',
    en: 'The assistant is not available right now. Try again in a while.',
  },
};

/** El saludo del chat del negocio (fijo, no se cambia desde el panel). */
export function saludoNegocio(idioma: Idioma): string {
  return SALUDO[idioma];
}

/** Los botones de arranque del chat del negocio (fijos, 4). */
export function sugerenciasNegocio(idioma: Idioma): string[] {
  return [...SUGERENCIAS[idioma]];
}

/**
 * «Nueva conversación» (o un mensaje que empezaría otra) mientras la
 * abierta tiene un turno en marcha: ese turno puede estar reservando, y en
 * una conversación cerrada nadie vería cómo acaba.
 */
export function textoNegocioTurnoEnCurso(idioma: Idioma): string {
  return idioma === 'en'
    ? "I'm still finishing your last message. Wait until I'm done and try again."
    : 'Todavía estoy terminando tu último mensaje. Espera a que acabe y vuelve a intentarlo.';
}

/** Por qué no puede usarlo, en el idioma de su cuenta. */
export function textoNegocioNoDisponible(
  motivo: Exclude<MotivoNegocio, null>,
  idioma: Idioma,
): string {
  return NO_DISPONIBLE[motivo][idioma];
}

/**
 * El 403 de las rutas del negocio: el texto en el idioma de la cuenta y
 * el motivo (el mismo que da `estado`), para que el panel enseñe lo suyo.
 */
export function prohibidoNegocio(
  motivo: Exclude<MotivoNegocio, null>,
  idioma: Idioma,
): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    message: textoNegocioNoDisponible(motivo, idioma),
    motivo,
  });
}

/** Los roles del panel que lo usan; cualquier otro, null. */
export function rolNegocio(role: Role): RolNegocio | null {
  if (role === Role.COMPANY_ADMIN) return 'COMPANY_ADMIN';
  if (role === Role.BRANCH_ADMIN) return 'BRANCH_ADMIN';
  return null;
}

/**
 * Los topes de hoy a partir de lo contado. Como en la app, se pasa un
 * tope cuando se SUPERA (el mensaje que lo iguala aún se contesta). Se
 * mira primero el del usuario, luego el del negocio y luego el de la
 * plataforma.
 */
export function topesDe(
  c: { delUsuario: number; delNegocio: number; dePlataforma: number },
  config: Pick<
    AsistenteBookmyConfig,
    'topeUsuarioDia' | 'topeNegocioDia' | 'topeDiario'
  >,
): TopesNegocio {
  const restantesHoy = Math.max(
    0,
    Math.min(
      config.topeUsuarioDia - c.delUsuario,
      config.topeNegocioDia - c.delNegocio,
    ),
  );
  const pasado =
    c.delUsuario > config.topeUsuarioDia
      ? 'usuario'
      : c.delNegocio > config.topeNegocioDia
        ? 'negocio'
        : c.dePlataforma > config.topeDiario
          ? 'plataforma'
          : null;
  return { ...c, restantesHoy, pasado };
}

/** Un mensaje guardado, tal como lo pinta el panel. */
export function visibleNegocio(m: {
  id: number;
  rol: string;
  texto: string | null;
  tarjetas: Prisma.JsonValue;
  createdAt: Date;
}): MensajeVisibleNegocio {
  return {
    id: m.id,
    rol: m.rol === 'user' ? 'user' : 'assistant',
    texto: m.texto,
    tarjetas: Array.isArray(m.tarjetas)
      ? (m.tarjetas as unknown as TarjetaNegocio[])
      : [],
    createdAt: m.createdAt.toISOString(),
  };
}

/** Lo que se lee de cada sede para el alcance. */
const SEDE_DEL_ALCANCE = {
  id: true,
  nombre: true,
  zonaHoraria: true,
  country: { select: { zonaHoraria: true } },
} satisfies Prisma.SedeSelect;

/** Lo que se lee de la empresa para el alcance. */
const EMPRESA_DEL_ALCANCE = {
  id: true,
  nombre: true,
  bloqueada: true,
  countryId: true,
  country: { select: { zonaHoraria: true } },
} satisfies Prisma.EmpresaSelect;

/** La zona de una sede: la suya, la de su país o la de su empresa (como AppointmentService). */
function sedeDelAlcance(
  sede: Prisma.SedeGetPayload<{ select: typeof SEDE_DEL_ALCANCE }>,
  zonaDeLaEmpresa: string | null | undefined,
): SedeDelAlcance {
  const z = sede.zonaHoraria || sede.country?.zonaHoraria || zonaDeLaEmpresa;
  return {
    id: sede.id,
    nombre: sede.nombre,
    zona: zonaValida(z) ? z : ZONA_POR_DEFECTO,
  };
}

/**
 * El asistente del negocio en el panel (dueño y admin de sede, con Pro o
 * Platino): quién puede usarlo, sobre qué negocio y sedes, sus topes y
 * sus conversaciones (canal NEGOCIO). El turno del chat lo hace
 * TurnoNegocioService.
 *
 * Puertas, en este orden: alcance → plan → interruptor de todos los
 * negocios → interruptor de este negocio → proveedor de IA. `estado`
 * devuelve el motivo (siempre 200); las demás rutas, 403 con el texto en
 * el idioma de la cuenta. La preferencia de la app del cliente
 * (asistente_preferencias) no se mira.
 */
@Injectable()
export class AsistenteNegocioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AsistenteConfigService,
    private readonly plan: PlanService,
    private readonly turnos: TurnoNegocioService,
  ) {}

  /**
   * Lo que puede tocar quien escribe, leído de la base de datos. null si
   * no tiene un negocio válido: sin empresa o sin sede en la sesión, sede
   * de otra empresa, empresa bloqueada o sin sedes.
   */
  async alcance(sesion: AuthenticatedUser): Promise<AlcanceNegocio | null> {
    if (sesion.role === Role.COMPANY_ADMIN) {
      if (!sesion.empresaId) return null;
      const empresa = await this.prisma.empresa.findUnique({
        where: { id: sesion.empresaId },
        select: {
          ...EMPRESA_DEL_ALCANCE,
          sedes: { select: SEDE_DEL_ALCANCE, orderBy: { id: 'asc' } },
        },
      });
      if (!empresa || empresa.bloqueada || empresa.sedes.length === 0) {
        return null;
      }
      return {
        empresaId: empresa.id,
        empresa: empresa.nombre,
        countryId: empresa.countryId,
        sedes: empresa.sedes.map((s) =>
          sedeDelAlcance(s, empresa.country.zonaHoraria),
        ),
        sedeFija: null,
      };
    }
    if (sesion.role === Role.BRANCH_ADMIN) {
      if (!sesion.sedeId) return null;
      const sede = await this.prisma.sede.findUnique({
        where: { id: sesion.sedeId },
        select: {
          ...SEDE_DEL_ALCANCE,
          empresa: { select: EMPRESA_DEL_ALCANCE },
        },
      });
      if (!sede || sede.empresa.bloqueada) return null;
      /* La empresa sale de la sede. Si la sesión trae otra, no se fía. */
      if (sesion.empresaId != null && sesion.empresaId !== sede.empresa.id) {
        return null;
      }
      return {
        empresaId: sede.empresa.id,
        empresa: sede.empresa.nombre,
        countryId: sede.empresa.countryId,
        sedes: [sedeDelAlcance(sede, sede.empresa.country.zonaHoraria)],
        sedeFija: sede.id,
      };
    }
    return null;
  }

  /** La primera puerta que cierra el paso (null si ninguna) y el alcance. */
  private async puertas(
    sesion: AuthenticatedUser,
    config: AsistenteBookmyConfig,
  ): Promise<{ motivo: MotivoNegocio; alcance: AlcanceNegocio | null }> {
    const alcance = await this.alcance(sesion);
    if (!alcance) return { motivo: 'sin_alcance', alcance: null };
    const plan = await this.plan.estadoDe(alcance.empresaId);
    if (plan.planEfectivo !== PlanEmpresa.PRO) {
      return { motivo: 'sin_plan', alcance };
    }
    if (!config.activoNegocios) return { motivo: 'apagado', alcance };
    /* Sin fila = encendido. */
    const negocio = await this.prisma.asistenteNegocio.findUnique({
      where: { empresaId: alcance.empresaId },
      select: { activo: true },
    });
    if (negocio && !negocio.activo) {
      return { motivo: 'negocio_apagado', alcance };
    }
    if (!this.config.proveedor().claveConfigurada) {
      return { motivo: 'sin_proveedor', alcance };
    }
    return { motivo: null, alcance };
  }

  /**
   * Idioma (user_data.idioma) y nombre (el del perfil de admin o, si no,
   * user_data.name) de la cuenta. Si no se pueden leer, español y sin
   * nombre.
   */
  private async cuenta(
    userId: number,
  ): Promise<{ idioma: Idioma; nombre: string | null }> {
    try {
      const u = await this.prisma.users.findUnique({
        where: { id: userId },
        select: {
          UserData: { select: { idioma: true, name: true } },
          AdminProfile: { select: { firstName: true, lastName: true } },
        },
      });
      const delPerfil = [u?.AdminProfile?.firstName, u?.AdminProfile?.lastName]
        .map((t) => t?.trim())
        .filter(Boolean)
        .join(' ');
      return {
        idioma: idiomaDe(u?.UserData?.idioma),
        nombre: delPerfil || u?.UserData?.name?.trim() || null,
      };
    } catch {
      return { idioma: 'es', nombre: null };
    }
  }

  /**
   * Quien escribe, con su alcance, si pasa todas las puertas. Si no, 403
   * con el motivo y el texto en el idioma de su cuenta.
   */
  private async disponible(
    sesion: AuthenticatedUser,
  ): Promise<{ s: SesionNegocio; config: AsistenteBookmyConfig }> {
    const [cuenta, config] = await Promise.all([
      this.cuenta(sesion.userId),
      this.config.obtener(),
    ]);
    const rol = rolNegocio(sesion.role);
    if (!rol) throw prohibidoNegocio('sin_alcance', cuenta.idioma);
    const { motivo, alcance } = await this.puertas(sesion, config);
    if (motivo !== null || !alcance) {
      throw prohibidoNegocio(motivo ?? 'sin_alcance', cuenta.idioma);
    }
    return {
      s: {
        usuario: sesion,
        userId: sesion.userId,
        rol,
        idioma: cuenta.idioma,
        nombre: cuenta.nombre,
        alcance,
      },
      config,
    };
  }

  /**
   * Mensajes de usuario de hoy (UTC) que cuentan para los topes: los
   * suyos en todos los canales, los del canal NEGOCIO de su empresa y,
   * si se pide, los de APP + NEGOCIO de toda la plataforma. No cuentan
   * los Confirmar repetidos (los únicos del usuario con `herramientas`).
   */
  private async contarHoy(
    userId: number,
    empresaId: number,
    conPlataforma: boolean,
  ) {
    const cuentan: Prisma.AsistenteMensajeWhereInput = {
      rol: 'user',
      createdAt: { gte: inicioDelDiaUtc() },
      herramientas: { equals: Prisma.DbNull },
    };
    const [delUsuario, delNegocio, dePlataforma] = await Promise.all([
      this.prisma.asistenteMensaje.count({
        where: { ...cuentan, conversacion: { is: { userId } } },
      }),
      this.prisma.asistenteMensaje.count({
        where: {
          ...cuentan,
          conversacion: { is: { canal: CANAL_NEGOCIO, empresaId } },
        },
      }),
      conPlataforma
        ? this.prisma.asistenteMensaje.count({
            where: {
              ...cuentan,
              conversacion: {
                is: { canal: { in: CANALES_DE_LA_PLATAFORMA } },
              },
            },
          })
        : Promise.resolve(0),
    ]);
    return { delUsuario, delNegocio, dePlataforma };
  }

  /**
   * Los topes de hoy (los tres). El turno del chat los mira DESPUÉS de
   * guardar el mensaje del usuario, como la app.
   */
  async topes(
    s: SesionNegocio,
    config: AsistenteBookmyConfig,
  ): Promise<TopesNegocio> {
    return topesDe(
      await this.contarHoy(s.userId, s.alcance.empresaId, true),
      config,
    );
  }

  /** Lo que le queda hoy: lo que quede en su tope o en el del negocio. */
  private async restantesHoy(
    userId: number,
    empresaId: number,
    config: AsistenteBookmyConfig,
  ): Promise<number> {
    return topesDe(await this.contarHoy(userId, empresaId, false), config)
      .restantesHoy;
  }

  /** Sus conversaciones abiertas del panel, con su alcance de ahora. */
  private suyas(s: SesionNegocio): Prisma.AsistenteConversacionWhereInput {
    return {
      userId: s.userId,
      canal: CANAL_NEGOCIO,
      empresaId: s.alcance.empresaId,
      sedeId: s.alcance.sedeFija,
      abierta: true,
    };
  }

  /**
   * Cierra todas sus conversaciones abiertas del panel (una abierta a la
   * vez). Nunca una con un turno en marcha: ese turno puede estar haciendo
   * una reserva de verdad, y en una conversación cerrada nadie vería cómo
   * acaba. Entonces 409 con un texto claro y no se cierra ninguna. Cada
   * una se cierra sobre los `turnos` que se leyeron: si entre medias
   * empezó un turno, tampoco se cierra.
   */
  private async cerrarAbiertas(userId: number, idioma: Idioma): Promise<void> {
    const abiertas = await this.prisma.asistenteConversacion.findMany({
      where: { userId, canal: CANAL_NEGOCIO, abierta: true },
      select: { id: true, turnos: true, contexto: true },
    });
    /* En el idioma en que escribe, como el 409 del turno. */
    const ocupada = (c: { contexto: Prisma.JsonValue }) =>
      new ConflictException(
        textoNegocioTurnoEnCurso(
          leerMemoriaNegocio(c.contexto).idiomaEscrito ?? idioma,
        ),
      );
    const enMarcha = abiertas.find((c) => turnoNegocioEnCurso(c));
    if (enMarcha) throw ocupada(enMarcha);
    for (const leida of abiertas) {
      let c: (typeof abiertas)[number] | null = leida;
      /* Si no se cierra, se vuelve a leer: ya estaba cerrada (bien), su
         turno empezó entre medias (409) o empezó y ya acabó (otro intento). */
      for (let intento = 0; c; intento++) {
        if (intento > 0 && (turnoNegocioEnCurso(c) || intento > 2)) {
          throw ocupada(c);
        }
        const { count } = await this.prisma.asistenteConversacion.updateMany({
          where: { id: c.id, turnos: c.turnos, abierta: true },
          data: { abierta: false },
        });
        if (count > 0) break;
        c = await this.prisma.asistenteConversacion.findFirst({
          where: { id: c.id, abierta: true },
          select: { id: true, turnos: true, contexto: true },
        });
      }
    }
  }

  /** Lo que enseña el panel al abrir el asistente. Siempre 200 para estos roles. */
  async estado(sesion: AuthenticatedUser): Promise<EstadoNegocio> {
    const [cuenta, config] = await Promise.all([
      this.cuenta(sesion.userId),
      this.config.obtener(),
    ]);
    const rol = rolNegocio(sesion.role);
    if (!rol) throw prohibidoNegocio('sin_alcance', cuenta.idioma);
    const { motivo, alcance } = await this.puertas(sesion, config);
    const restantesHoy =
      motivo === null && alcance
        ? await this.restantesHoy(sesion.userId, alcance.empresaId, config)
        : null;
    return {
      disponible: motivo === null,
      nombre: config.nombre,
      saludo: saludoNegocio(cuenta.idioma),
      sugerencias: sugerenciasNegocio(cuenta.idioma),
      negocio: alcance
        ? {
            empresaId: alcance.empresaId,
            nombre: alcance.empresa,
            sedes: alcance.sedes.map(({ id, nombre }) => ({ id, nombre })),
          }
        : null,
      rol,
      motivo,
      restantesHoy,
    };
  }

  /** La conversación abierta (últimos 60 mensajes), para pintar el chat al abrirlo. */
  async conversacionActual(
    sesion: AuthenticatedUser,
  ): Promise<ConversacionNegocio> {
    const { s, config } = await this.disponible(sesion);
    const [conv, restantesHoy] = await Promise.all([
      this.prisma.asistenteConversacion.findFirst({
        where: this.suyas(s),
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          mensajes: {
            orderBy: { id: 'desc' },
            take: MENSAJES_VISIBLES,
            select: {
              id: true,
              rol: true,
              texto: true,
              tarjetas: true,
              createdAt: true,
            },
          },
        },
      }),
      this.restantesHoy(s.userId, s.alcance.empresaId, config),
    ]);
    return {
      conversacionId: conv?.id ?? null,
      mensajes: conv ? conv.mensajes.reverse().map(visibleNegocio) : [],
      restantesHoy,
    };
  }

  /** Cierra la conversación abierta: el siguiente mensaje empieza otra. */
  async nuevaConversacion(
    sesion: AuthenticatedUser,
  ): Promise<ConversacionNegocio> {
    const { s, config } = await this.disponible(sesion);
    await this.cerrarAbiertas(s.userId, s.idioma);
    return {
      conversacionId: null,
      mensajes: [],
      restantesHoy: await this.restantesHoy(
        s.userId,
        s.alcance.empresaId,
        config,
      ),
    };
  }

  /**
   * La conversación del turno: la que pide, si es suya (su usuario, su
   * empresa, su sede y el canal NEGOCIO) y sigue abierta. Si no (no la
   * manda, es de otro, de otro alcance o ya se cerró), se cierran las
   * suyas y empieza una nueva, como en la app. Nunca se escribe en una
   * conversación ajena.
   */
  private async conversacionPara(
    s: SesionNegocio,
    id?: string,
  ): Promise<ConversacionDelTurno> {
    if (id) {
      const existente = await this.prisma.asistenteConversacion.findFirst({
        where: { ...this.suyas(s), id },
        select: {
          id: true,
          turnos: true,
          contexto: true,
          mensajes: { select: { id: true }, take: 1 },
        },
      });
      if (existente) {
        return {
          id: existente.id,
          turnos: existente.turnos,
          contexto: existente.contexto,
          nueva: existente.mensajes.length === 0,
        };
      }
    }
    await this.cerrarAbiertas(s.userId, s.idioma);
    const creada = await this.prisma.asistenteConversacion.create({
      data: {
        userId: s.userId,
        canal: CANAL_NEGOCIO,
        empresaId: s.alcance.empresaId,
        sedeId: s.alcance.sedeFija,
        /* La memoria del chat del negocio (no la de la app). */
        contexto: memoriaNegocioVacia() as unknown as Prisma.InputJsonValue,
      },
      select: { id: true, turnos: true, contexto: true },
    });
    return { ...creada, nueva: true };
  }

  /** Un mensaje del chat del negocio: puertas, conversación y el turno. */
  async chat(
    sesion: AuthenticatedUser,
    dto: ChatNegocioDto,
  ): Promise<RespuestaChatNegocio> {
    const inicio = Date.now();
    const { s, config } = await this.disponible(sesion);
    const conversacion = await this.conversacionPara(s, dto.conversacionId);
    return this.turnos.responder({
      sesion: s,
      conversacion,
      dto,
      config,
      inicio,
      topes: () => this.topes(s, config),
    });
  }
}
