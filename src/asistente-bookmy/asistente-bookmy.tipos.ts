/* ============================================================
   Tipos compartidos del Asistente Bookmy
   ------------------------------------------------------------
   Las TARJETAS son lo que la app pinta debajo de cada mensaje
   (huecos, resumen, confirmación…). Salen de los datos reales
   que devolvió cada herramienta, no del texto del modelo: así
   la hora y el precio que ve el cliente son siempre los buenos.
   Este contrato es el que implementa el componente de Expo.
============================================================ */

export type Tarjeta =
  | TarjetaCliente
  | TarjetaOpciones
  | TarjetaSede
  | TarjetaHuecos
  | TarjetaExtra
  | TarjetaResumen
  | TarjetaConfirmada
  | TarjetaCancelacion
  | TarjetaCancelada
  | TarjetaCitas
  | TarjetaAccion
  | TarjetaAviso;

/** «Cliente habitual · 14 visitas» */
export interface TarjetaCliente {
  tipo: 'cliente';
  visitas: number;
  texto: string;
}

/** Resultados de una búsqueda: un servicio en una sede. */
export interface TarjetaOpciones {
  tipo: 'opciones';
  titulo: string;
  opciones: Array<{
    ref: string;
    sedeId: number;
    sede: string;
    empresa: string | null;
    direccion: string | null;
    distancia: string | null;
    servicioId: number;
    servicio: string;
    precio: string;
    duracion: string;
    imagen: string | null;
    valoracion: number | null;
  }>;
}

export interface TarjetaSede {
  tipo: 'sede';
  sedeId: number;
  nombre: string;
  empresa: string | null;
  direccion: string | null;
  imagen: string | null;
  valoracion: number | null;
  horario: string;
  servicios: Array<{ servicioId: number; nombre: string; precio: string; duracion: string }>;
}

/** Chips de hora: tocar uno manda { accion: { tipo: 'elegir_hueco', ref } }. */
export interface TarjetaHuecos {
  tipo: 'huecos';
  titulo: string;
  fecha: string;
  sede: string;
  servicio: string;
  huecos: Array<{ ref: string; hora: string; profesional: string; texto: string }>;
}

/** «¿Te lo añado por 8 €?» — botones Sí / No. */
export interface TarjetaExtra {
  tipo: 'extra';
  servicioId: number;
  servicio: string;
  precio: string;
  duracion: string;
  motivo: 'historial' | 'combinado' | 'similar';
  etiqueta: string;
}

/**
 * El cliente de la cita, en las tarjetas del asistente del panel (el dueño
 * o el admin de sede reservan para sus clientes). El contacto va
 * enmascarado («…678», «a***@gmail.com»). En la app no llega nunca: por eso
 * es opcional en las tarjetas.
 */
export interface ClienteEnTarjeta {
  id: number;
  nombre: string;
  contacto: string | null;
}

/** Propuesta pendiente: botones Confirmar / Cambiar. */
export interface TarjetaResumen {
  tipo: 'resumen';
  propuesta: string;
  sede: string;
  direccion: string | null;
  fecha: string;
  lineas: Array<{ servicio: string; profesional: string; hora: string; precio: string }>;
  total: string;
  pago: string;
  /**
   * @deprecated Siempre false: ya no hay modo prueba. Sigue en el contrato
   * por la app y por las tarjetas ya guardadas.
   */
  prueba: boolean;
  /** Solo en el panel: para quién es la reserva. */
  cliente?: ClienteEnTarjeta;
}

export interface TarjetaConfirmada {
  tipo: 'confirmada';
  citas: Array<{ id: number | null; servicio: string; profesional: string; hora: string }>;
  sede: string;
  direccion: string | null;
  fecha: string;
  total: string;
  pago: string;
  recordatorio: string | null;
  /**
   * @deprecated Siempre false: ya no hay modo prueba. Sigue en el contrato
   * por la app y por las tarjetas ya guardadas.
   */
  prueba: boolean;
  /** Algún tramo no se pudo reservar (p. ej. el extra se ocupó). */
  avisos: string[];
  /** Solo en el panel: para quién es la reserva. */
  cliente?: ClienteEnTarjeta;
}

export interface TarjetaCancelacion {
  tipo: 'cancelacion';
  propuesta: string;
  cita: { servicio: string; sede: string; fecha: string; hora: string; profesional: string };
  /**
   * @deprecated Siempre false: ya no hay modo prueba. Sigue en el contrato
   * por la app y por las tarjetas ya guardadas.
   */
  prueba: boolean;
  /** Solo en el panel: de quién es la cita. */
  cliente?: ClienteEnTarjeta;
}

export interface TarjetaCancelada {
  tipo: 'cancelada';
  cita: { servicio: string; sede: string; fecha: string; hora: string };
  /**
   * @deprecated Siempre false: ya no hay modo prueba. Sigue en el contrato
   * por la app y por las tarjetas ya guardadas.
   */
  prueba: boolean;
  /** Solo en el panel: de quién era la cita. */
  cliente?: ClienteEnTarjeta;
}

export interface TarjetaCitas {
  tipo: 'citas';
  citas: Array<{
    ref: string;
    id: number;
    servicio: string;
    sede: string;
    fecha: string;
    hora: string;
    profesional: string;
    /** «Confirmada», «Pendiente»… (o «Confirmed», «Pending»…), no el enum */
    estado: string;
    /** Solo en el panel: de quién es la cita. */
    cliente?: ClienteEnTarjeta;
    /**
     * Solo en el panel: si aún se puede cancelar o mover (pendiente o
     * confirmada y sin empezar). false en las canceladas, terminadas, no
     * presentadas o pasadas. La app no lo usa.
     */
    modificable?: boolean;
  }>;
}

/**
 * Botón que abre una pantalla de la app (lo resuelve la app). Los
 * `params` de la pantalla `reserva` salen del hueco o la propuesta del
 * chat, o se comprueban contra la base de datos: nunca un id inventado.
 */
export interface TarjetaAccion {
  tipo: 'accion';
  texto: string;
  pantalla: PantallaApp;
  params: Record<string, string | number>;
}

export interface TarjetaAviso {
  tipo: 'aviso';
  texto: string;
}

export type PantallaApp =
  | 'reserva'
  | 'sede'
  | 'mis_reservas'
  | 'perfil'
  | 'notificaciones'
  | 'metodos_pago';

/* ── Memoria corta de la conversación ──────────────────────── */

export interface OpcionGuardada {
  ref: string;
  sedeId: number;
  sede: string;
  servicioId: number;
  servicio: string;
  precio: string;
}

export interface TramoGuardado {
  servicioId: number;
  servicio: string;
  profesionalId: number;
  profesional: string;
  inicio: string;
  fin: string;
  duracion: number;
  importe: number;
  moneda: string;
}

export interface HuecoGuardado {
  ref: string;
  sedeId: number;
  sede: string;
  dia: string;
  hora: string;
  profesionalId: number;
  profesional: string;
  tramos: TramoGuardado[];
}

export interface PropuestaGuardada {
  ref: string;
  tipo: 'RESERVA' | 'CANCELACION';
  /** turno en que se enseñó: confirmar exige un turno posterior */
  turno: number;
  expiraEn: string;
  sedeId?: number;
  sede?: string;
  direccion?: string | null;
  dia?: string;
  hora?: string;
  tramos?: TramoGuardado[];
  total?: number;
  moneda?: string;
  notas?: string | null;
  citaId?: number;
  cita?: TarjetaCancelacion['cita'];
}

export interface CitaGuardada {
  ref: string;
  id: number;
  resumen: string;
  /** Lo que dice su botón de cancelar. Falta en las memorias de antes. */
  servicio?: string;
  fecha?: string;
  hora?: string;
}

export interface PerfilCliente {
  nombre: string | null;
  idioma: 'es' | 'en';
  visitas: number;
  ultimaVisita: { servicioId: number; servicio: string; sedeId: number; sede: string; profesional: string; dia: string } | null;
  servicioHabitual: { id: number; nombre: string } | null;
  profesionalHabitual: { id: number; nombre: string; sedeId: number } | null;
  /** servicios que valoró con 4 o 5 estrellas */
  serviciosQueLeEncantaron: number[];
  /**
   * Citas que tiene por delante (pendientes o confirmadas), contadas aparte
   * de las visitas pasadas. Se vuelve a contar en cada turno; null si no se
   * pudo contar. Falta en los perfiles guardados antes de existir.
   */
  proximas?: number | null;
  ciudad: string | null;
  lat: number | null;
  lng: number | null;
  zona: string;
  calculadoEn: string;
}

export interface ContextoConversacion {
  version: 1;
  contador: number;
  opciones: OpcionGuardada[];
  huecos: HuecoGuardado[];
  citas: CitaGuardada[];
  propuesta: PropuestaGuardada | null;
  perfil: PerfilCliente | null;
  ultimaSede: { id: number; nombre: string } | null;
  ultimoServicio: { id: number; nombre: string } | null;
  /** ya se enseñó la etiqueta «Cliente habitual» en esta conversación */
  etiquetaClienteMostrada: boolean;
  /**
   * La última propuesta que se ejecutó (reserva o cancelación) y su
   * tarjeta. Si llega otra vez su Confirmar, se contesta que ya está hecha,
   * sin el modelo y sin volver a reservar ni cancelar.
   */
  ultimaEjecutada: EjecucionGuardada | null;
  /**
   * Turno que se está respondiendo ahora: mientras no caduque, otro
   * mensaje de esta conversación recibe 409. Lo pone y lo quita el backend.
   */
  enCurso: TurnoEnCurso | null;
}

export interface EjecucionGuardada {
  ref: string;
  tipo: PropuestaGuardada['tipo'];
  /** turno en que se ejecutó */
  turno: number;
  tarjeta: TarjetaConfirmada | TarjetaCancelada;
}

export interface TurnoEnCurso {
  /** valor de `turnos` que reclamó ese turno */
  turno: number;
  /** ISO: a partir de aquí la marca no vale (el proceso murió a mitad) */
  hasta: string;
}

/* ── Contrato HTTP ─────────────────────────────────────────── */

export interface MensajeVisible {
  id: number;
  rol: 'user' | 'assistant';
  texto: string | null;
  tarjetas: Tarjeta[];
  createdAt: string;
}

export interface RespuestaChat {
  conversacionId: string;
  mensaje: MensajeVisible;
  /**
   * @deprecated Siempre false: el superadmin ya no prueba el asistente en
   * la app (solo lo usa el cliente). Se sigue enviando para no romper la
   * app.
   */
  modoPrueba: boolean;
  /** Mensajes que le quedan hoy a este usuario. */
  restantesHoy: number | null;
}

export interface EstadoAsistente {
  /** el asistente está encendido para la plataforma y hay proveedor configurado */
  disponible: boolean;
  /** el usuario lo tiene encendido en su app */
  activo: boolean;
  nombre: string;
  /**
   * Saludo y botones de arranque. Los que siguen siendo los de fábrica
   * llegan en inglés a las cuentas en inglés; los que el panel cambió,
   * tal cual se guardaron.
   */
  saludo: string;
  sugerencias: string[];
  /**
   * Por qué no está disponible. `solo_clientes`: el rol de la sesión no
   * es CLIENT (negocios, sedes, empleados y también el superadmin, que ya
   * no tiene modo prueba) y no puede usarlo en la app.
   */
  motivo: 'apagado' | 'sin_proveedor' | 'solo_clientes' | null;
}
