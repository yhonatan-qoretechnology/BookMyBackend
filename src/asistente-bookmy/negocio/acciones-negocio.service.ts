import {
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentStatus, PaymentMethod, Role } from '@prisma/client';
import { CreateClientDto } from '../../auth/dto/client-management.dto';
import { AccessControlService } from '../../auth/services/access-control/access-control.service';
import { ClientManagementService } from '../../auth/services/client-management/client-management.service';
import { ActividadService } from '../../data/actividad/actividad.service';
import { AppointmentService } from '../../data/appointment/appointment.service';
import { CreateAppointmentDto } from '../../data/appointment/dto/create-appointment.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { TipoPropuestaNegocio } from '../logica/negocio/consentimiento-negocio';
import { mensajeDeError } from '../servicios/reservas.service';
import {
  carteraDelAlcance,
  citasDelAlcance,
  sedeDelAlcance,
  textoSedeAjena,
} from './alcance-negocio';
import { SesionNegocio } from './asistente-negocio.tipos';
import { PropuestaNegocio } from './memoria-negocio';
import { contrasenaFuerte, formasDelTelefono } from './privacidad-negocio';

/** asistente_reservas.origen de todo lo que hace el panel. */
export const ORIGEN_NEGOCIO = 'NEGOCIO';

/** Lo que se apunta en las notas de una cita creada desde el panel. */
export const NOTA_RESERVA_NEGOCIO =
  'Reservada desde el panel con el Asistente Bookmy';
/** El motivo de una cancelación desde el panel (queda en las notas de la cita). */
export const MOTIVO_CANCELACION_NEGOCIO =
  'Cancelada desde el panel con el Asistente Bookmy';
/** El motivo de un cambio desde el panel (queda en las notas y en el historial). */
export const MOTIVO_CAMBIO_NEGOCIO =
  'Movida desde el panel con el Asistente Bookmy';
/** El motivo cuando se deshace el cambio de profesional de un cambio que no salió. */
export const MOTIVO_DESHACER_CAMBIO =
  'Se deshace el cambio de profesional: no se pudo mover la cita';

/** Estados de una cita que se puede cancelar o mover. */
export const ESTADOS_QUE_SE_CAMBIAN: AppointmentStatus[] = [
  AppointmentStatus.PENDING,
  AppointmentStatus.CONFIRMED,
];

/* ── Errores → textos fijos ───────────────────────────────── */

const POR_DEFECTO: Record<TipoPropuestaNegocio, string> = {
  RESERVA: 'No se pudo crear la cita.',
  CANCELACION: 'No se pudo cancelar la cita.',
  CAMBIO: 'No se pudo mover la cita.',
  ALTA_CLIENTE: 'No se pudo dar de alta al cliente.',
};

/**
 * Los motivos que se reconocen en los errores 4xx de AppointmentService y
 * del alta, como textos fijos y cortos. Nunca el mensaje tal cual: create()
 * convierte cualquier fallo interno en un 400 con su mensaje.
 */
const MOTIVOS: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /ya tiene una cita|programada en ese horario/i,
    'El profesional ya tiene una cita a esa hora.',
  ],
  [
    /fuera del (horario|rango)/i,
    'Esa hora queda fuera del horario de la sede o del profesional.',
  ],
  [
    /festivo|cerrada|cierre parcial/i,
    'La sede está cerrada ese día o a esa hora.',
  ],
  [/no est[aá] disponible/i, 'El profesional no está disponible a esa hora.'],
  [/anterior a la actual/i, 'Esa hora ya ha pasado.'],
  [/duraci[oó]n/i, 'La duración no coincide con la del servicio.'],
  [/email ya est[aá] registrado/i, 'Ya hay una cuenta con ese email.'],
  [/tel[eé]fono ya est[aá] registrado/i, 'Ya hay una cuenta con ese teléfono.'],
  [
    /no est[aá] activ[oa]|no activa/i,
    'La cuenta de ese cliente no está activa.',
  ],
  [
    /bloquead[ao]/i,
    'El negocio está bloqueado y no acepta reservas ahora mismo.',
  ],
  [/ya est[aá] asignada/i, 'La cita ya es de ese profesional.'],
  [
    /no ofrece este servicio|no est[aá] asociado/i,
    'Ese profesional no hace ese servicio en esa sede.',
  ],
  [
    /cita (ya )?(cancelada|finalizada)/i,
    'Esa cita ya está cancelada o terminada.',
  ],
];

/**
 * Un fallo de los servicios del panel, como un texto corto y fijo para
 * el dueño (nunca la traza ni el mensaje interno).
 */
export function motivoParaElDueno(
  e: unknown,
  accion: TipoPropuestaNegocio,
): string {
  if (e instanceof ForbiddenException) {
    return 'No tienes permiso para hacer eso en esa sede.';
  }
  if (e instanceof NotFoundException) {
    return accion === 'ALTA_CLIENTE'
      ? 'Ese cliente ya no existe.'
      : 'Esa cita ya no existe.';
  }
  if (e instanceof HttpException && e.getStatus() < 500) {
    const mensaje = mensajeDeError(e);
    for (const [patron, texto] of MOTIVOS) {
      if (patron.test(mensaje)) return texto;
    }
  }
  return POR_DEFECTO[accion];
}

export type ResultadoAccion<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; motivo: string };

/** Un cliente de la memoria, con cómo llegó al chat. */
export interface ClienteParaAccion {
  id: number;
  /** salió por una búsqueda exacta fuera de la cartera */
  deFuera: boolean;
  /** se dio de alta en esta conversación */
  creadoAqui: boolean;
}

/** Una cita del alcance, tal como está ahora. */
interface CitaDelAlcance {
  id: number;
  sedeId: number;
  userId: number;
  profesionalId: number;
  duracion: number;
  estado: AppointmentStatus;
  horaInicio: Date;
}

/** Un usuario que ya existe con ese email o teléfono. */
export interface UsuarioExistente {
  id: number;
  esCliente: boolean;
  nombre: string;
  telefono: string | null;
  email: string;
}

/**
 * Lo único que ESCRIBE del asistente del negocio. Pasa siempre por los
 * servicios del panel (AppointmentService, ClientManagementService) con
 * la sesión del dueño o del admin de sede, comprueba antes el alcance
 * (AccessControlService) y deja lo mismo que una acción hecha a mano:
 * el registro de actividad (el interceptor ignora /asistente-bookmy) y
 * su fila en asistente_reservas (origen NEGOCIO, sin recordatorio del
 * Asistente).
 */
@Injectable()
export class AccionesNegocioService {
  private readonly logger = new Logger(AccionesNegocioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly citas: AppointmentService,
    private readonly acceso: AccessControlService,
    private readonly clientes: ClientManagementService,
    private readonly actividad: ActividadService,
  ) {}

  /**
   * ¿Puede reservar para este cliente? Si es de su cartera, sí. Si salió
   * por una búsqueda exacta fuera de ella o se dio de alta en este chat,
   * basta con que siga siendo un cliente.
   */
  async clienteAccesible(
    sesion: SesionNegocio,
    c: ClienteParaAccion,
  ): Promise<boolean> {
    const fila = await this.prisma.users.findFirst({
      where:
        c.deFuera || c.creadoAqui
          ? { id: c.id, role: Role.CLIENT }
          : { id: c.id, ...carteraDelAlcance(sesion.alcance) },
      select: { id: true },
    });
    return !!fila;
  }

  /**
   * Alguien que ya tiene ese email o ese teléfono (completos), sea o no
   * cliente: el alta no se propone y, si es cliente, se usa ese.
   */
  async usuarioExistente(
    email: string,
    telefono: string,
  ): Promise<UsuarioExistente | null> {
    const telefonos = formasDelTelefono(telefono);
    const u = await this.prisma.users.findFirst({
      where: {
        OR: [
          /* Entero: igual sin mirar mayúsculas, nunca «contiene». */
          { email: { equals: email, mode: 'insensitive' } },
          { UserData: { email: { equals: email, mode: 'insensitive' } } },
          ...(telefonos.length
            ? [{ UserData: { phone: { in: telefonos } } }]
            : []),
        ],
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        role: true,
        email: true,
        UserData: { select: { name: true, phone: true } },
      },
    });
    if (!u) return null;
    return {
      id: u.id,
      esCliente: u.role === Role.CLIENT,
      nombre: u.UserData?.name?.trim() || '',
      telefono: u.UserData?.phone ?? null,
      email: u.email,
    };
  }

  /** La fila de asistente_reservas de una acción (best-effort: no deshace la acción). */
  private async apuntar(d: {
    sesion: SesionNegocio;
    conversacionId: string;
    tipo: TipoPropuestaNegocio;
    clienteId: number;
    appointmentId: number | null;
    importe: number;
    moneda?: string;
  }): Promise<void> {
    await this.prisma.asistenteReserva
      .create({
        data: {
          /* Solo la RESERVA lleva su cita: la columna es única y las
             demás filas (cancelar, mover, alta) no deben chocar con ella. */
          appointmentId: d.appointmentId,
          conversacionId: d.conversacionId,
          userId: d.clienteId,
          importe: d.importe,
          ...(d.moneda ? { moneda: d.moneda } : {}),
          origen: ORIGEN_NEGOCIO,
          tipo: d.tipo,
          creadaPorId: d.sesion.userId,
          empresaId: d.sesion.alcance.empresaId,
          /* Sin el recordatorio propio del Asistente: el cron solo mira
             las filas PENDIENTE. */
          recordatorioEstado: 'OMITIDO',
          recordatorioPara: null,
        },
      })
      .catch((e: unknown) =>
        this.logger.error(
          `Asistente del negocio: no se pudo apuntar la acción ${d.tipo} (conversación ${d.conversacionId}): ${mensajeDeError(e)}`,
        ),
      );
  }

  /** El registro de actividad, como la ruta del panel (nunca lanza). */
  private registrar(
    sesion: SesionNegocio,
    metodo: string,
    ruta: string,
    respuesta: unknown,
  ): Promise<void> {
    return this.actividad
      .registrar({ user: sesion.usuario, metodo, ruta, respuesta })
      .catch(() => undefined);
  }

  private fallo(
    accion: TipoPropuestaNegocio,
    e: unknown,
    detalle: string,
  ): { ok: false; motivo: string } {
    this.logger.warn(
      `Asistente del negocio: ${accion} fallida (${detalle}): ${mensajeDeError(e)}`,
    );
    return { ok: false, motivo: motivoParaElDueno(e, accion) };
  }

  /**
   * RESERVA → AppointmentService.create a nombre del CLIENTE con la sesión
   * del dueño: pago en el local (CASH) por el precio del servicio. create
   * no mira el alcance antes de insertar (solo el cobro lo para, y deja
   * una cita cancelada): la sede y el profesional se comprueban antes.
   */
  async reservar(p: {
    sesion: SesionNegocio;
    conversacionId: string;
    propuesta: PropuestaNegocio;
  }): Promise<ResultadoAccion<{ citaId: number }>> {
    const { sesion, propuesta } = p;
    const r = propuesta.reserva;
    const clienteId = propuesta.clienteId;
    if (!r || !clienteId) return { ok: false, motivo: POR_DEFECTO.RESERVA };
    if (!sedeDelAlcance(sesion.alcance, r.sedeId)) {
      return { ok: false, motivo: textoSedeAjena(sesion.alcance) };
    }
    if (Date.parse(r.tramo.inicio) <= Date.now()) {
      return { ok: false, motivo: 'Esa hora ya ha pasado. Busca otra.' };
    }
    try {
      await this.acceso.ensureSedeAccessForUser(r.sedeId, sesion.usuario);
      await this.acceso.ensureProfessionalAccessForUser(
        r.tramo.profesionalId,
        sesion.usuario,
      );
      const notas = [NOTA_RESERVA_NEGOCIO, r.notas?.trim() || null]
        .filter(Boolean)
        .join(' · ');
      const dto: CreateAppointmentDto = {
        fecha: r.tramo.inicio,
        horaInicio: r.tramo.inicio,
        horaFin: r.tramo.fin,
        duracion: r.tramo.duracion,
        sedeId: r.sedeId,
        serviceId: r.tramo.servicioId,
        profesionalId: r.tramo.profesionalId,
        userId: clienteId,
        paymentMethod: PaymentMethod.CASH,
        paymentAmount: r.tramo.importe,
        notas,
      };
      const cita = await this.citas.create(dto, sesion.usuario);
      if (!cita?.id) return { ok: false, motivo: POR_DEFECTO.RESERVA };
      await this.registrar(sesion, 'POST', '/appointments', cita);
      await this.apuntar({
        sesion,
        conversacionId: p.conversacionId,
        tipo: 'RESERVA',
        clienteId,
        appointmentId: cita.id,
        importe: r.tramo.importe,
        moneda: r.tramo.moneda,
      });
      return { ok: true, citaId: cita.id };
    } catch (e) {
      return this.fallo('RESERVA', e, `sede ${r.sedeId}, cliente ${clienteId}`);
    }
  }

  /** La cita tal como está ahora, si es de su alcance. */
  private citaDelAlcance(
    sesion: SesionNegocio,
    id: number,
  ): Promise<CitaDelAlcance | null> {
    return this.prisma.appointment.findFirst({
      where: { id, ...citasDelAlcance(sesion.alcance) },
      select: {
        id: true,
        sedeId: true,
        userId: true,
        profesionalId: true,
        duracion: true,
        estado: true,
        horaInicio: true,
      },
    });
  }

  /** null si se puede cancelar o mover; si no, por qué. */
  private noSeCambia(
    cita: { estado: AppointmentStatus; horaInicio: Date } | null,
  ): string | null {
    if (!cita) return 'Esa cita ya no está en tu agenda.';
    if (!ESTADOS_QUE_SE_CAMBIAN.includes(cita.estado)) {
      return 'Esa cita ya no está pendiente ni confirmada.';
    }
    if (cita.horaInicio.getTime() <= Date.now()) {
      return 'Esa cita ya ha empezado o ha pasado.';
    }
    return null;
  }

  /**
   * CANCELACION → AppointmentService.cancel con la sesión del dueño (avisa
   * al cliente, como a mano). Ojo: cancel() pisa las notas de la cita con
   * el motivo (ya pasaba a mano).
   */
  async cancelar(p: {
    sesion: SesionNegocio;
    conversacionId: string;
    propuesta: PropuestaNegocio;
  }): Promise<ResultadoAccion> {
    const { sesion, propuesta } = p;
    const citaId = propuesta.citaId;
    if (!citaId) return { ok: false, motivo: POR_DEFECTO.CANCELACION };
    try {
      const cita = await this.citaDelAlcance(sesion, citaId);
      const no = this.noSeCambia(cita);
      if (no || !cita)
        return { ok: false, motivo: no ?? POR_DEFECTO.CANCELACION };
      await this.acceso.ensureSedeAccessForUser(cita.sedeId, sesion.usuario);
      const cancelada = await this.citas.cancel(
        citaId,
        MOTIVO_CANCELACION_NEGOCIO,
        sesion.usuario,
      );
      await this.registrar(
        sesion,
        'PATCH',
        `/appointments/${citaId}/cancel`,
        cancelada,
      );
      /* Si la reservó el cliente con el asistente de la app, su
         recordatorio ya no se manda (como cuando cancela él). */
      await this.prisma.asistenteReserva
        .updateMany({
          where: { appointmentId: citaId, recordatorioEstado: 'PENDIENTE' },
          data: { recordatorioEstado: 'OMITIDO' },
        })
        .catch(() => undefined);
      await this.apuntar({
        sesion,
        conversacionId: p.conversacionId,
        tipo: 'CANCELACION',
        clienteId: cita.userId,
        appointmentId: null,
        importe: 0,
      });
      return { ok: true };
    } catch (e) {
      return this.fallo('CANCELACION', e, `cita ${citaId}`);
    }
  }

  /**
   * CAMBIO → si cambia el profesional, reassign y luego reschedule; si
   * reschedule falla después de reassign, se deshace el reassign. Las
   * dos avisan al cliente (como a mano). reschedule recibe la fecha y la
   * hora UTC del nuevo inicio (las lee así) y pisa las notas de la cita
   * (ya pasaba a mano).
   */
  async mover(p: {
    sesion: SesionNegocio;
    conversacionId: string;
    propuesta: PropuestaNegocio;
  }): Promise<ResultadoAccion> {
    const { sesion, propuesta } = p;
    const citaId = propuesta.citaId;
    const cambio = propuesta.cambio;
    if (!citaId || !cambio) return { ok: false, motivo: POR_DEFECTO.CAMBIO };
    const nuevo = cambio.nuevo;
    const inicio = new Date(nuevo.inicio);
    if (Number.isNaN(inicio.getTime()) || inicio.getTime() <= Date.now()) {
      return { ok: false, motivo: 'Esa hora ya ha pasado. Busca otra.' };
    }
    let cita: CitaDelAlcance | null;
    try {
      cita = await this.citaDelAlcance(sesion, citaId);
      const no = this.noSeCambia(cita);
      if (no || !cita) return { ok: false, motivo: no ?? POR_DEFECTO.CAMBIO };
      if (cita.duracion !== cambio.duracion) {
        return {
          ok: false,
          motivo: 'La duración de la cita ha cambiado. Busca huecos de nuevo.',
        };
      }
      await this.acceso.ensureSedeAccessForUser(cita.sedeId, sesion.usuario);
    } catch (e) {
      return this.fallo('CAMBIO', e, `cita ${citaId}`);
    }

    const anterior = cita.profesionalId;
    const cambiaProfesional = nuevo.profesionalId !== anterior;
    if (cambiaProfesional) {
      try {
        await this.acceso.ensureProfessionalAccessForUser(
          nuevo.profesionalId,
          sesion.usuario,
        );
        const reasignada = await this.citas.reassign(
          citaId,
          {
            nuevoProfesionalId: nuevo.profesionalId,
            motivo: MOTIVO_CAMBIO_NEGOCIO,
          },
          sesion.usuario,
        );
        await this.registrar(
          sesion,
          'PATCH',
          `/appointments/${citaId}/reassign`,
          reasignada,
        );
      } catch (e) {
        return this.fallo('CAMBIO', e, `reasignar la cita ${citaId}`);
      }
    }

    try {
      const iso = inicio.toISOString();
      const movida = await this.citas.reschedule(
        citaId,
        {
          fecha: iso.slice(0, 10),
          horaInicio: iso.slice(11, 19),
          motivo: MOTIVO_CAMBIO_NEGOCIO,
        },
        sesion.usuario,
      );
      await this.registrar(
        sesion,
        'PATCH',
        `/appointments/${citaId}/reschedule`,
        movida,
      );
    } catch (e) {
      if (cambiaProfesional)
        await this.deshacerReasignacion(sesion, citaId, anterior);
      return this.fallo('CAMBIO', e, `reprogramar la cita ${citaId}`);
    }

    await this.apuntar({
      sesion,
      conversacionId: p.conversacionId,
      tipo: 'CAMBIO',
      clienteId: cita.userId,
      appointmentId: null,
      importe: 0,
    });
    return { ok: true };
  }

  /** Vuelve a poner el profesional de antes (si no se puede, queda en el log). */
  private async deshacerReasignacion(
    sesion: SesionNegocio,
    citaId: number,
    profesionalId: number,
  ): Promise<void> {
    try {
      const devuelta = await this.citas.reassign(
        citaId,
        { nuevoProfesionalId: profesionalId, motivo: MOTIVO_DESHACER_CAMBIO },
        sesion.usuario,
      );
      await this.registrar(
        sesion,
        'PATCH',
        `/appointments/${citaId}/reassign`,
        devuelta,
      );
    } catch (e) {
      this.logger.error(
        `Asistente del negocio: no se pudo deshacer la reasignación de la cita ${citaId} (vuelta al profesional ${profesionalId}): ${mensajeDeError(e)}`,
      );
    }
  }

  /**
   * ALTA_CLIENTE → ClientManagementService.createClient (la misma alta que
   * el panel: también lo vincula al negocio en clientes_empresa), con una
   * contraseña fuerte al azar que no se enseña ni se guarda, el idioma de
   * la cuenta de quien lo da de alta y el país de la empresa. Si entre
   * medias apareció alguien con ese email o teléfono, no se crea nada.
   */
  async darDeAlta(p: {
    sesion: SesionNegocio;
    conversacionId: string;
    propuesta: PropuestaNegocio;
  }): Promise<
    ResultadoAccion<{
      clienteId: number;
      /** ya existía: se devuelve ese y no se crea nada */
      existente: UsuarioExistente | null;
    }>
  > {
    const { sesion, propuesta } = p;
    const alta = propuesta.alta;
    if (!alta) return { ok: false, motivo: POR_DEFECTO.ALTA_CLIENTE };
    try {
      const ya = await this.usuarioExistente(alta.email, alta.telefono);
      if (ya) {
        return ya.esCliente
          ? { ok: true, clienteId: ya.id, existente: ya }
          : {
              ok: false,
              motivo:
                'Ese email o ese teléfono ya son de una cuenta que no es de cliente. Pide otros.',
            };
      }
      const dto = Object.assign(new CreateClientDto(), {
        name: alta.nombre,
        email: alta.email,
        phone: alta.telefono,
        password: contrasenaFuerte(),
        idioma: sesion.idioma,
        countryId: sesion.alcance.countryId,
      });
      const creado = await this.clientes.createClient(dto, sesion.usuario);
      await this.registrar(sesion, 'POST', '/clients', { id: creado.id });
      await this.apuntar({
        sesion,
        conversacionId: p.conversacionId,
        tipo: 'ALTA_CLIENTE',
        clienteId: creado.id,
        appointmentId: null,
        importe: 0,
      });
      return { ok: true, clienteId: creado.id, existente: null };
    } catch (e) {
      return this.fallo(
        'ALTA_CLIENTE',
        e,
        `empresa ${sesion.alcance.empresaId}`,
      );
    }
  }
}
