/* ============================================================
   Tipos del asistente del negocio (panel)
   ------------------------------------------------------------
   El dueño (COMPANY_ADMIN) y el admin de sede (BRANCH_ADMIN), con
   Pro o Platino, reservan, cancelan y mueven citas de sus clientes
   y dan de alta clientes desde el panel. La parte «Contrato HTTP»
   y las tarjetas tienen su espejo en el panel (src/api/types.ts).
   La parte «Solo del backend» no sale de aquí.
============================================================ */

import { AuthenticatedUser } from '../../auth/types/authenticated-user.interface';
import { ClienteEnTarjeta, Tarjeta } from '../asistente-bookmy.tipos';
import { Idioma } from '../logica/formato';

/* ── Contrato HTTP ─────────────────────────────────────────── */

/**
 * Por qué no está disponible, en el orden en que se mira:
 *  · `sin_alcance`: la sesión no tiene un negocio válido (sin empresa o
 *    sin sede, sede de otra empresa, empresa bloqueada o sin sedes).
 *  · `sin_plan`: la empresa no tiene Pro ni Platino.
 *  · `apagado`: el superadmin lo apagó para todos los negocios.
 *  · `negocio_apagado`: el superadmin lo apagó para este negocio.
 *  · `sin_proveedor`: no hay proveedor de IA configurado.
 */
export type MotivoNegocio =
  | 'apagado'
  | 'sin_proveedor'
  | 'negocio_apagado'
  | 'sin_plan'
  | 'sin_alcance'
  | null;

export interface EstadoNegocio {
  /** pasa todas las puertas: el panel enseña el chat */
  disponible: boolean;
  /** el nombre del asistente (el de la configuración) */
  nombre: string;
  /** fijo, del negocio, en el idioma de la cuenta */
  saludo: string;
  /** fijas (4 como mucho), en el idioma de la cuenta */
  sugerencias: string[];
  /** null si no tiene alcance */
  negocio: {
    empresaId: number;
    nombre: string;
    sedes: Array<{ id: number; nombre: string }>;
  } | null;
  rol: 'COMPANY_ADMIN' | 'BRANCH_ADMIN';
  motivo: MotivoNegocio;
  /**
   * Mensajes que le quedan hoy: lo que quede en su tope por usuario o en el
   * del negocio, lo que sea menos. null si no está disponible.
   */
  restantesHoy: number | null;
}

export interface ConversacionNegocio {
  /** null si no tiene ninguna abierta */
  conversacionId: string | null;
  mensajes: MensajeVisibleNegocio[];
  restantesHoy: number | null;
}

export interface RespuestaChatNegocio {
  conversacionId: string;
  mensaje: MensajeVisibleNegocio;
  restantesHoy: number | null;
}

export interface MensajeVisibleNegocio {
  id: number;
  rol: 'user' | 'assistant';
  texto: string | null;
  tarjetas: TarjetaNegocio[];
  createdAt: string;
}

/* ── Tarjetas ──────────────────────────────────────────────── */

/**
 * Las del panel: las de la app (con el `cliente` opcional) y cinco solo
 * del negocio. Las cinco NO entran en la unión `Tarjeta` de la app.
 */
export type TarjetaNegocio =
  | Tarjeta
  | TarjetaClientes
  | TarjetaAltaCliente
  | TarjetaClienteCreado
  | TarjetaCambio
  | TarjetaCambiada;

/** Clientes encontrados: un botón por cliente → accion { tipo: 'elegir_cliente', ref: 'k1' } */
export interface TarjetaClientes {
  tipo: 'clientes';
  titulo: string;
  clientes: Array<{
    ref: string;
    id: number;
    nombre: string;
    /** enmascarado: «…678», «a***@gmail.com» */
    contacto: string | null;
    visitas: number | null;
    /** no es de la cartera del negocio: salió por búsqueda exacta */
    deFuera: boolean;
  }>;
}

/** Propuesta de alta: Confirmar / Cambiar. `aviso` = el texto de consentimiento del alta del panel. */
export interface TarjetaAltaCliente {
  tipo: 'alta_cliente';
  propuesta: string;
  nombre: string;
  telefono: string;
  email: string;
  aviso: string;
}

export interface TarjetaClienteCreado {
  tipo: 'cliente_creado';
  cliente: ClienteEnTarjeta;
  texto: string;
}

/** Propuesta de cambio de cita: Confirmar / Cambiar. */
export interface TarjetaCambio {
  tipo: 'cambio';
  propuesta: string;
  cliente: ClienteEnTarjeta | null;
  servicio: string;
  sede: string;
  antes: { fecha: string; hora: string; profesional: string };
  despues: { fecha: string; hora: string; profesional: string };
}

export interface TarjetaCambiada {
  tipo: 'cambiada';
  citaId: number;
  cliente: ClienteEnTarjeta | null;
  servicio: string;
  sede: string;
  fecha: string;
  hora: string;
  profesional: string;
}

/* ── Solo del backend (no van al panel) ────────────────────── */

export type RolNegocio = 'COMPANY_ADMIN' | 'BRANCH_ADMIN';

/** Una sede del alcance, con su huso (el de la sede, el de su país o el de la empresa). */
export interface SedeDelAlcance {
  id: number;
  nombre: string;
  /** zona IANA válida, p. ej. 'Europe/Madrid' o 'America/Bogota' */
  zona: string;
}

/**
 * Lo que puede tocar quien escribe. Lo resuelve SIEMPRE el servidor a
 * partir de la sesión y la base de datos, nunca del cuerpo de la petición.
 */
export interface AlcanceNegocio {
  empresaId: number;
  /** nombre de la empresa */
  empresa: string;
  /** país de la empresa (el alta de un cliente lo pide) */
  countryId: number;
  /** dueño: todas las sedes de su empresa; admin de sede: solo la suya */
  sedes: SedeDelAlcance[];
  /** admin de sede: su sede, de la que no puede salir. Dueño: null. */
  sedeFija: number | null;
}

/** Quién escribe en el panel, con su alcance ya comprobado. */
export interface SesionNegocio {
  /** la sesión tal cual (para AppointmentService, AccessControlService…) */
  usuario: AuthenticatedUser;
  userId: number;
  rol: RolNegocio;
  /** idioma de su cuenta (user_data.idioma), como en la app */
  idioma: Idioma;
  /** su nombre (el de su perfil de admin o, si no, user_data.name); null si no tiene */
  nombre: string | null;
  alcance: AlcanceNegocio;
}

/**
 * Mensajes de usuario de hoy (desde las 00:00 UTC, como en la app) que
 * cuentan para los topes. No cuentan los Confirmar repetidos (los únicos
 * mensajes del usuario que llevan `herramientas`).
 */
export interface TopesNegocio {
  /** los suyos, en todos los canales (topeUsuarioDia) */
  delUsuario: number;
  /** los del canal NEGOCIO de su empresa, de todos sus usuarios (topeNegocioDia) */
  delNegocio: number;
  /** los de toda la plataforma, canales APP y NEGOCIO (topeDiario) */
  dePlataforma: number;
  /** lo que le queda: el mínimo entre su tope y el del negocio (0 como poco) */
  restantesHoy: number;
  /**
   * El tope que ya se pasó o null. Como en la app, se mira con el mensaje
   * de ahora ya guardado: con 80 de tope, el mensaje 80 se contesta y el
   * 81 no.
   */
  pasado: 'usuario' | 'negocio' | 'plataforma' | null;
}
