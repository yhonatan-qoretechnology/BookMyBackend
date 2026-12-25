import {
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentStatus, PaymentMethod, Prisma, Role } from '@prisma/client';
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
import { contrasenaFuerte, soloDigitos } from './privacidad-negocio';
import { formasEnCifras, prefijoEnCifras } from './telefono-negocio';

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

/** Qué dato coincidió, dicho llano: «ese email», «ese teléfono» o los dos. */
export function datoQueCoincide(c: 'email' | 'telefono' | 'ambos'): string {
  return c === 'ambos'
    ? 'ese email y ese teléfono'
    : c === 'email'
      ? 'ese email'
      : 'ese teléfono';
}

/** El alta no sigue: ese dato es de una cuenta que no es de cliente. */
export function textoCuentaNoCliente(
  c: 'email' | 'telefono' | 'ambos',
): string {
  return `${c === 'ambos' ? 'Ese email y ese teléfono ya son' : c === 'email' ? 'Ese email ya es' : 'Ese teléfono ya es'} de una cuenta de Bookmy que no es de cliente: con ${c === 'ambos' ? 'ellos' : 'él'} no se puede dar de alta. Pide otro.`;
}

/**
 * Un cambio con otro profesional que no salió y que tampoco se pudo
 * deshacer: cómo ha quedado la cita de verdad, para decírselo al dueño.
 */
export function textoCambioAMedias(p: PropuestaNegocio): string {
  const nuevo = p.cambio?.nuevo.profesional ?? 'el nuevo profesional';
  const antes = p.cita ? ` (${p.cita.fecha} a las ${p.cita.hora})` : '';
  return `No se pudo mover la cita y tampoco se pudo dejar como estaba: ahora la atiende ${nuevo}, a la hora de antes${antes}. Revísala en el panel.`;
}

export type ResultadoAccion<T extends object = object> =
  | ({ ok: true } & T)
  | {
      ok: false;
      motivo: string;
      /**
       * La cita quedó a medias (no se pudo deshacer un paso): el motivo
       * dice cómo está y no hay que volver a intentarlo desde el chat.
       */
      aMedias?: boolean;
    };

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

/** Por qué dato salió alguien que ya existe. */
export type CoincidenciaContacto = 'email' | 'telefono' | 'ambos';

/** Un usuario que ya existe con ese email o teléfono. */
export interface UsuarioExistente {
  id: number;
  esCliente: boolean;
  nombre: string;
  telefono: string | null;
  email: string;
  /** qué coincidió: el email, el teléfono o los dos */
  coincide: CoincidenciaContacto;
}

/** Una fila de la búsqueda exacta por email o teléfono. */
interface FilaContacto {
  id: number;
  email: string;
  rol: string;
  nombre: string | null;
  telefono: string | null;
  por_email: boolean | null;
  por_telefono: boolean | null;
  /** el teléfono guardado es el que escribió, cifra a cifra */
  tel_exacto?: boolean | null;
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
  /** El prefijo de cada país («34»), leído una vez. */
  private readonly prefijos = new Map<number, string | null>();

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

  /** El prefijo del país («34» para +34), o null si no se sabe. */
  async prefijoDelPais(countryId: number): Promise<string | null> {
    if (this.prefijos.has(countryId)) return this.prefijos.get(countryId)!;
    const pais = await this.prisma.country
      .findUnique({
        where: { id: countryId },
        select: { dialingCode: true },
      })
      .catch(() => null);
    const prefijo = prefijoEnCifras(pais?.dialingCode);
    if (pais) this.prefijos.set(countryId, prefijo);
    return prefijo;
  }

  /**
   * Alguien de toda la base (no solo de la cartera) con ese email o ese
   * teléfono ENTEROS. El email se compara igual, sin mirar mayúsculas y
   * sin comodines: `LOWER(email) = LOWER($1)`, con el valor como
   * parámetro («%» y «_» son letras, no patrones; ni LIKE ni ILIKE). El
   * teléfono, por sus cifras, con y sin el prefijo del país de la empresa.
   * Si salen varios, primero quien coincide en los dos datos, luego por el
   * email y luego por el teléfono; a igualdad, los clientes, luego el
   * teléfono tal cual lo escribió (con su prefijo si lo puso) y luego el
   * más antiguo. El orden se hace en la base, antes del LIMIT: así la
   * mejor fila nunca se queda fuera aunque muchas compartan el teléfono.
   */
  async usuarioPorContacto(p: {
    email?: string | null;
    telefono?: string | null;
    countryId: number;
    soloClientes: boolean;
  }): Promise<UsuarioExistente | null> {
    const email = p.email?.trim() || null;
    const cifras = p.telefono?.trim()
      ? formasEnCifras(p.telefono, await this.prefijoDelPais(p.countryId))
      : [];
    if (!email && cifras.length === 0) return null;

    const porEmail = email
      ? Prisma.sql`(LOWER(u.email) = LOWER(${email}) OR LOWER(ud.email) = LOWER(${email}))`
      : Prisma.sql`FALSE`;
    const porTelefono = cifras.length
      ? Prisma.sql`(regexp_replace(COALESCE(ud.phone, ''), '[^0-9]', '', 'g') IN (${Prisma.join(cifras)}))`
      : Prisma.sql`FALSE`;
    /* El teléfono tal cual lo escribió: sus cifras (y con «00» si llevaba prefijo). */
    const escrito = cifras.length
      ? soloDigitos(p.telefono).replace(/^00/, '')
      : '';
    const exactas = escrito
      ? /^\s*(?:\+|00)/.test(p.telefono ?? '')
        ? [escrito, `00${escrito}`]
        : [escrito]
      : [];
    const telefonoExacto = exactas.length
      ? Prisma.sql`(regexp_replace(COALESCE(ud.phone, ''), '[^0-9]', '', 'g') IN (${Prisma.join(exactas)}))`
      : Prisma.sql`FALSE`;
    const soloClientes = p.soloClientes
      ? Prisma.sql`AND u.role::text = ${Role.CLIENT}`
      : Prisma.empty;
    const filas = await this.prisma.$queryRaw<FilaContacto[]>(Prisma.sql`
      SELECT c.* FROM (
        SELECT u.id, u.email, u.role::text AS rol, ud.name AS nombre,
               ud.phone AS telefono,
               ${porEmail} AS por_email, ${porTelefono} AS por_telefono,
               ${telefonoExacto} AS tel_exacto
        FROM users u
        LEFT JOIN user_data ud ON ud.user_id = u.id
        WHERE (${porEmail} OR ${porTelefono}) ${soloClientes}
      ) c
      ORDER BY (COALESCE(c.por_email, FALSE) AND COALESCE(c.por_telefono, FALSE)) DESC,
               COALESCE(c.por_email, FALSE) DESC,
               (c.rol = 'CLIENT') DESC,
               COALESCE(c.tel_exacto, FALSE) DESC,
               c.id ASC
      LIMIT 10
    `);
    /* El mismo orden que la consulta (por si la base no lo respetara). */
    const rango = (f: FilaContacto) =>
      (f.por_email && f.por_telefono ? 0 : f.por_email ? 2 : 4) +
      (f.rol === Role.CLIENT ? 0 : 1);
    const mejor = [...(filas ?? [])].sort(
      (x, y) =>
        rango(x) - rango(y) ||
        Number(!!y.tel_exacto) - Number(!!x.tel_exacto) ||
        Number(x.id) - Number(y.id),
    )[0];
    if (!mejor) return null;
    return {
      id: Number(mejor.id),
      esCliente: mejor.rol === Role.CLIENT,
      nombre: mejor.nombre?.trim() || '',
      telefono: mejor.telefono ?? null,
      email: mejor.email,
      coincide:
        mejor.por_email && mejor.por_telefono
          ? 'ambos'
          : mejor.por_email
            ? 'email'
            : 'telefono',
    };
  }

  /**
   * Alguien que ya tiene ese email o ese teléfono (completos), sea o no
   * cliente: el alta no se propone y, si es cliente, se usa ese. El mismo
   * teléfono con o sin el prefijo del país cuenta como el mismo.
   */
  usuarioExistente(
    email: string,
    telefono: string,
    countryId: number,
  ): Promise<UsuarioExistente | null> {
    return this.usuarioPorContacto({
      email,
      telefono,
      countryId,
      soloClientes: false,
    });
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
   * CAMBIO → si cambia el profesional, reassign y luego reschedule. El
   * reassign mira que el nuevo profesional esté libre en la franja NUEVA
   * (no en la de ahora) y no avisa al cliente: el único aviso es el de
   * reschedule, con la cita ya como queda. Si reschedule falla, se deshace
   * el reassign sin avisar a nadie; si ni eso sale, el dueño recibe cómo
   * ha quedado la cita de verdad. reschedule recibe la fecha y la hora UTC
   * del nuevo inicio (las lee así) y pisa las notas de la cita (ya pasaba
   * a mano). La actividad solo se apunta si el cambio sale entero.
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
    let reasignada: unknown = null;
    if (cambiaProfesional) {
      const finDado = new Date(nuevo.fin);
      const fin = Number.isNaN(finDado.getTime())
        ? new Date(inicio.getTime() + cambio.duracion * 60_000)
        : finDado;
      try {
        await this.acceso.ensureProfessionalAccessForUser(
          nuevo.profesionalId,
          sesion.usuario,
        );
        reasignada = await this.citas.reassign(
          citaId,
          {
            nuevoProfesionalId: nuevo.profesionalId,
            motivo: MOTIVO_CAMBIO_NEGOCIO,
          },
          sesion.usuario,
          { franja: { horaInicio: inicio, horaFin: fin }, avisar: false },
        );
      } catch (e) {
        return this.fallo('CAMBIO', e, `reasignar la cita ${citaId}`);
      }
    }

    let movida: unknown;
    try {
      const iso = inicio.toISOString();
      movida = await this.citas.reschedule(
        citaId,
        {
          fecha: iso.slice(0, 10),
          horaInicio: iso.slice(11, 19),
          motivo: MOTIVO_CAMBIO_NEGOCIO,
        },
        sesion.usuario,
      );
    } catch (e) {
      const fallo = this.fallo('CAMBIO', e, `reprogramar la cita ${citaId}`);
      if (
        cambiaProfesional &&
        !(await this.deshacerReasignacion(sesion, citaId, anterior))
      ) {
        return {
          ok: false,
          aMedias: true,
          motivo: textoCambioAMedias(propuesta),
        };
      }
      return fallo;
    }
    /* Salió entero: ahora sí, lo mismo que a mano en la actividad. */
    if (cambiaProfesional) {
      await this.registrar(
        sesion,
        'PATCH',
        `/appointments/${citaId}/reassign`,
        reasignada,
      );
    }
    await this.registrar(
      sesion,
      'PATCH',
      `/appointments/${citaId}/reschedule`,
      movida,
    );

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

  /**
   * Vuelve a poner el profesional de antes, en la franja de siempre y sin
   * avisar al cliente (para él no ha cambiado nada). false si no se pudo:
   * la cita se queda con el nuevo profesional a la hora de antes.
   */
  private async deshacerReasignacion(
    sesion: SesionNegocio,
    citaId: number,
    profesionalId: number,
  ): Promise<boolean> {
    try {
      await this.citas.reassign(
        citaId,
        { nuevoProfesionalId: profesionalId, motivo: MOTIVO_DESHACER_CAMBIO },
        sesion.usuario,
        { avisar: false },
      );
      return true;
    } catch (e) {
      this.logger.error(
        `Asistente del negocio: no se pudo deshacer la reasignación de la cita ${citaId} (vuelta al profesional ${profesionalId}): ${mensajeDeError(e)}`,
      );
      return false;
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
      const ya = await this.usuarioExistente(
        alta.email,
        alta.telefono,
        sesion.alcance.countryId,
      );
      if (ya) {
        return ya.esCliente
          ? { ok: true, clienteId: ya.id, existente: ya }
          : { ok: false, motivo: textoCuentaNoCliente(ya.coincide) };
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
