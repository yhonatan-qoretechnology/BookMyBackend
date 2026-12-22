/* ============================================================
   Memoria corta del chat del negocio (panel)
   ------------------------------------------------------------
   Va en asistente_conversaciones.contexto, con su propia forma
   (versión «negocio-1»), distinta de la de la app. Al modelo no
   se le reenvían los resultados de las herramientas de turnos
   pasados: se le reenvía el texto y esta nota con lo que importa
   para seguir (clientes, huecos y citas con sus referencias, el
   cliente en foco y la propuesta pendiente).

   Referencias: k (cliente), h (hueco), c (cita) y p (propuesta),
   todas con un mismo contador: una referencia vieja nunca apunta
   a otra cosa.
============================================================ */
import {
  ClienteEnTarjeta,
  TarjetaCancelacion,
  TramoGuardado,
  TurnoEnCurso,
} from '../asistente-bookmy.tipos';
import {
  ahoraLegible,
  diaDeLaSemana,
  fechaRelativa,
  Idioma,
} from '../logica/formato';
import { TipoPropuestaNegocio } from '../logica/negocio/consentimiento-negocio';
import { diaEnZona, minutosEnZona, sumarDias } from '../logica/tiempo';
import { SesionNegocio, TarjetaNegocio } from './asistente-negocio.tipos';

export const VERSION_MEMORIA_NEGOCIO = 'negocio-1';

/** Minutos que vale una propuesta antes de tener que volver a prepararla. */
export const VIGENCIA_PROPUESTA_NEGOCIO_MIN = 20;

/** Clientes que se recuerdan como mucho (los más recientes). */
const MAX_CLIENTES = 24;

/** El mayor número de referencia que acepta el panel (REF_NEGOCIO: 4 cifras). */
const MAX_REF = 9999;

/** Un cliente enseñado en el chat. */
export interface ClienteRecordado {
  ref: string;
  /** users.id */
  id: number;
  nombre: string;
  /** enmascarado: «…678 · a***@gmail.com» */
  contacto: string | null;
  /** salió por una búsqueda exacta (email o teléfono completos) fuera de la cartera */
  deFuera: boolean;
  /** se dio de alta en esta conversación */
  creadoAqui: boolean;
}

/** Un hueco enseñado (una reserva = un servicio: un solo tramo). */
export interface HuecoNegocio {
  ref: string;
  sedeId: number;
  sede: string;
  /** YYYY-MM-DD y HH:mm, en la hora de la sede */
  dia: string;
  hora: string;
  profesionalId: number;
  profesional: string;
  tramo: TramoGuardado;
  /** se buscó para mover esta cita (buscar_huecos con cita_ref); si no, null */
  citaId: number | null;
}

/** Una cita enseñada (agenda). */
export interface CitaRecordada {
  ref: string;
  id: number;
  sedeId: number;
  clienteId: number;
  clienteNombre: string;
  /** una línea para la nota de contexto */
  resumen: string;
}

/** Lo que se enseña de una cita en las tarjetas de cancelar y mover. */
export type DatosDeCita = TarjetaCancelacion['cita'];

/** La propuesta que espera su Confirmar. Una a la vez. */
export interface PropuestaNegocio {
  ref: string;
  tipo: TipoPropuestaNegocio;
  /** turno en que se enseñó: un «sí» escrito exige un turno posterior */
  turno: number;
  expiraEn: string;
  /** el cliente (users.id); en un alta, null hasta crearlo */
  clienteId: number | null;
  clienteNombre: string | null;
  /** como va en las tarjetas (contacto enmascarado) */
  cliente: ClienteEnTarjeta | null;
  /** RESERVA */
  reserva?: {
    sedeId: number;
    sede: string;
    direccion: string | null;
    dia: string;
    hora: string;
    tramo: TramoGuardado;
    notas: string | null;
  };
  /** CANCELACION y CAMBIO: la cita y cómo se enseña */
  citaId?: number;
  cita?: DatosDeCita;
  /** CAMBIO */
  cambio?: {
    sedeId: number;
    servicio: string;
    sede: string;
    profesionalAnteriorId: number;
    duracion: number;
    nuevo: {
      dia: string;
      hora: string;
      /** ISO */
      inicio: string;
      fin: string;
      profesionalId: number;
      profesional: string;
    };
  };
  /** ALTA_CLIENTE: lo que escribió quien da el alta. Nunca una contraseña. */
  alta?: { nombre: string; telefono: string; email: string };
}

/** Lo último que se ejecutó: si llega otra vez su Confirmar, no se repite. */
export interface EjecucionNegocio {
  ref: string;
  tipo: TipoPropuestaNegocio;
  turno: number;
  clienteNombre: string | null;
  tarjeta: TarjetaNegocio;
}

export interface MemoriaNegocio {
  version: typeof VERSION_MEMORIA_NEGOCIO;
  contador: number;
  clientes: ClienteRecordado[];
  huecos: HuecoNegocio[];
  citas: CitaRecordada[];
  propuesta: PropuestaNegocio | null;
  /** users.id del cliente en foco (el elegido o el único encontrado) */
  clienteFoco: number | null;
  /** ref de la cita que pidió mover (botón Mover), hasta que se prepare el cambio */
  citaAMover: string | null;
  ultimaEjecutada: EjecucionNegocio | null;
  /** el turno que se está respondiendo (cerrojo con caducidad) */
  enCurso: TurnoEnCurso | null;
  /** el idioma en que escribió claro por última vez */
  idiomaEscrito: Idioma | null;
}

export function memoriaNegocioVacia(): MemoriaNegocio {
  return {
    version: VERSION_MEMORIA_NEGOCIO,
    contador: 0,
    clientes: [],
    huecos: [],
    citas: [],
    propuesta: null,
    clienteFoco: null,
    citaAMover: null,
    ultimaEjecutada: null,
    enCurso: null,
    idiomaEscrito: null,
  };
}

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const conRefEId = (v: unknown): boolean =>
  esObjeto(v) && typeof v.ref === 'string' && typeof v.id === 'number';

function leerEnCurso(valor: unknown): TurnoEnCurso | null {
  if (!esObjeto(valor)) return null;
  const { turno, hasta } = valor;
  return typeof turno === 'number' && typeof hasta === 'string'
    ? { turno, hasta }
    : null;
}

const TIPOS: readonly TipoPropuestaNegocio[] = [
  'RESERVA',
  'CANCELACION',
  'CAMBIO',
  'ALTA_CLIENTE',
];

function leerPropuesta(valor: unknown): PropuestaNegocio | null {
  if (!esObjeto(valor)) return null;
  const p = valor as Partial<PropuestaNegocio>;
  return typeof p.ref === 'string' &&
    typeof p.turno === 'number' &&
    typeof p.expiraEn === 'string' &&
    !!p.tipo &&
    TIPOS.includes(p.tipo)
    ? (valor as unknown as PropuestaNegocio)
    : null;
}

function leerEjecutada(valor: unknown): EjecucionNegocio | null {
  if (!esObjeto(valor)) return null;
  const e = valor as Partial<EjecucionNegocio>;
  return typeof e.ref === 'string' &&
    typeof e.turno === 'number' &&
    !!e.tipo &&
    TIPOS.includes(e.tipo) &&
    esObjeto(e.tarjeta)
    ? {
        ref: e.ref,
        tipo: e.tipo,
        turno: e.turno,
        clienteNombre:
          typeof e.clienteNombre === 'string' ? e.clienteNombre : null,
        tarjeta: e.tarjeta,
      }
    : null;
}

/**
 * Lee el JSON guardado sin fiarse de su forma. Una conversación recién
 * creada con la memoria de la app (u otra forma cualquiera) empieza
 * vacía; el cerrojo del turno se respeta venga de donde venga.
 */
export function leerMemoriaNegocio(valor: unknown): MemoriaNegocio {
  const base = memoriaNegocioVacia();
  if (!esObjeto(valor)) return base;
  base.enCurso = leerEnCurso(valor.enCurso);
  if (valor.version !== VERSION_MEMORIA_NEGOCIO) return base;
  const v = valor as Partial<MemoriaNegocio>;
  return {
    ...base,
    contador:
      typeof v.contador === 'number' && v.contador >= 0 ? v.contador : 0,
    clientes: Array.isArray(v.clientes) ? v.clientes.filter(conRefEId) : [],
    huecos: Array.isArray(v.huecos)
      ? v.huecos.filter(
          (h) => esObjeto(h) && typeof h.ref === 'string' && esObjeto(h.tramo),
        )
      : [],
    citas: Array.isArray(v.citas) ? v.citas.filter(conRefEId) : [],
    propuesta: leerPropuesta(v.propuesta),
    clienteFoco: typeof v.clienteFoco === 'number' ? v.clienteFoco : null,
    citaAMover: typeof v.citaAMover === 'string' ? v.citaAMover : null,
    ultimaEjecutada: leerEjecutada(v.ultimaEjecutada),
    idiomaEscrito:
      v.idiomaEscrito === 'es' || v.idiomaEscrito === 'en'
        ? v.idiomaEscrito
        : null,
  };
}

/** La siguiente referencia (k1, h2, c3, p4…), con un solo contador. */
export function siguienteRefNegocio(
  ctx: MemoriaNegocio,
  prefijo: 'k' | 'h' | 'c' | 'p',
): string {
  ctx.contador = ctx.contador >= MAX_REF ? 1 : ctx.contador + 1;
  return `${prefijo}${ctx.contador}`;
}

/**
 * Apunta un cliente enseñado y devuelve su referencia. Si ya estaba,
 * conserva la suya (y sus marcas). Se recuerdan los últimos 24, sin
 * perder nunca el cliente en foco.
 */
export function recordarCliente(
  ctx: MemoriaNegocio,
  c: Omit<ClienteRecordado, 'ref'>,
): ClienteRecordado {
  const ya = ctx.clientes.find((x) => x.id === c.id);
  if (ya) {
    ya.nombre = c.nombre;
    ya.contacto = c.contacto;
    ya.deFuera = ya.deFuera || c.deFuera;
    ya.creadoAqui = ya.creadoAqui || c.creadoAqui;
    /* Al final: es el más reciente. */
    ctx.clientes = [...ctx.clientes.filter((x) => x !== ya), ya];
    return ya;
  }
  const nuevo: ClienteRecordado = { ref: siguienteRefNegocio(ctx, 'k'), ...c };
  ctx.clientes.push(nuevo);
  while (ctx.clientes.length > MAX_CLIENTES) {
    const i = ctx.clientes.findIndex((x) => x.id !== ctx.clienteFoco);
    if (i < 0) break;
    ctx.clientes.splice(i, 1);
  }
  return nuevo;
}

/** El cliente en foco, si sigue en la memoria. */
export function clienteEnFoco(ctx: MemoriaNegocio): ClienteRecordado | null {
  return ctx.clienteFoco == null
    ? null
    : (ctx.clientes.find((c) => c.id === ctx.clienteFoco) ?? null);
}

/** La propuesta pendiente si aún vale. */
export function propuestaVigente(
  ctx: MemoriaNegocio,
  ahora = Date.now(),
): PropuestaNegocio | null {
  const p = ctx.propuesta;
  return p && Date.parse(p.expiraEn) > ahora ? p : null;
}

/** La zona en la que se dice «hoy»: la de su sede o la de la primera. */
export function zonaPrincipal(sesion: SesionNegocio): string {
  return sesion.alcance.sedes[0]?.zona ?? 'Europe/Madrid';
}

/** Hoy y los 6 días siguientes, con su nombre: «el viernes» sale de aquí. */
function proximosDias(hoy: string): string {
  return Array.from({ length: 7 }, (_, i) => {
    const dia = sumarDias(hoy, i);
    const nombre = `${diaDeLaSemana(dia)} (${diaDeLaSemana(dia, 'en')}) ${dia}`;
    if (i === 0) return `hoy ${nombre}`;
    return i === 1 ? `mañana ${nombre}` : nombre;
  }).join('; ');
}

const QUE_ES: Record<TipoPropuestaNegocio, string> = {
  RESERVA: 'reserva hecha',
  CANCELACION: 'cita cancelada',
  CAMBIO: 'cita movida',
  ALTA_CLIENTE: 'cliente dado de alta',
};

function lineaPropuesta(p: PropuestaNegocio, hoy: string): string {
  const para = p.clienteNombre ? ` para ${p.clienteNombre}` : '';
  if (p.tipo === 'RESERVA' && p.reserva) {
    const r = p.reserva;
    return `- Propuesta pendiente ${p.ref}: reserva de ${r.tramo.servicio}${para} en ${r.sede}, ${fechaRelativa(r.dia, hoy)} (${r.dia}) a las ${r.hora} con ${r.tramo.profesional}. Espera su confirmación.`;
  }
  if (p.tipo === 'CANCELACION' && p.cita) {
    return `- Propuesta pendiente ${p.ref}: cancelar la cita de ${p.cita.servicio}${para} en ${p.cita.sede}, ${p.cita.fecha} a las ${p.cita.hora}. Espera su confirmación.`;
  }
  if (p.tipo === 'CAMBIO' && p.cita && p.cambio) {
    const n = p.cambio.nuevo;
    return `- Propuesta pendiente ${p.ref}: mover la cita de ${p.cita.servicio}${para} (${p.cita.fecha} a las ${p.cita.hora} con ${p.cita.profesional}) a ${fechaRelativa(n.dia, hoy)} (${n.dia}) a las ${n.hora} con ${n.profesional}. Espera su confirmación.`;
  }
  if (p.tipo === 'ALTA_CLIENTE') {
    return `- Propuesta pendiente ${p.ref}: dar de alta${para ? ` a ${p.clienteNombre}` : ' a un cliente'}. Espera su confirmación.`;
  }
  return `- Propuesta pendiente ${p.ref}. Espera su confirmación.`;
}

/**
 * Nota de sistema de cada turno: el negocio y sus sedes, quién escribe,
 * la hora y lo que el chat ya tiene sobre la mesa. Solo contactos
 * enmascarados.
 */
export function notaDeContextoNegocio(
  ctx: MemoriaNegocio,
  d: { ahora: Date; sesion: SesionNegocio },
): string {
  const { sesion, ahora } = d;
  const a = sesion.alcance;
  const zona = zonaPrincipal(sesion);
  const hoy = diaEnZona(ahora, zona);
  const lineas: string[] = [
    'DATOS DE ESTA CONVERSACIÓN (los pone el sistema, no el usuario):',
    `- Negocio: ${a.empresa}. ${
      a.sedeFija ? 'Quien escribe administra solo esta sede' : 'Sus sedes'
    }: ${a.sedes.map((s) => `${s.nombre} (sede_id ${s.id}, huso ${s.zona})`).join('; ')}. Fuera de ellas no puedes buscar, reservar ni cambiar nada.`,
    `- Quien escribe: ${sesion.nombre ?? 'sin nombre en su perfil'}, ${
      sesion.rol === 'COMPANY_ADMIN'
        ? 'dueño del negocio'
        : 'administrador de la sede'
    }. Idioma de su cuenta: ${sesion.idioma === 'en' ? 'inglés (en)' : 'español (es)'}.`,
    `- Ahora: ${ahoraLegible(hoy, minutosEnZona(ahora, zona))} en la sede (huso horario ${zona}). Hoy es ${hoy}.`,
  ];
  const otras = [...new Set(a.sedes.map((s) => s.zona))].filter(
    (z) => z !== zona,
  );
  for (const z of otras) {
    const dia = diaEnZona(ahora, z);
    lineas.push(
      `- En las sedes con huso ${z} son las ${ahoraLegible(dia, minutosEnZona(ahora, z))}.`,
    );
  }
  lineas.push(
    `- Próximos días: ${proximosDias(hoy)}. Para «el viernes», «mañana» o «tomorrow» usa estas fechas.`,
  );

  const memoria: string[] = [];
  const foco = clienteEnFoco(ctx);
  if (foco) {
    memoria.push(
      `- Cliente en foco: ${foco.nombre} (${foco.ref}${foco.contacto ? `, ${foco.contacto}` : ''}).`,
    );
  }
  const otrosClientes = ctx.clientes.filter((c) => c.id !== foco?.id).slice(-8);
  if (otrosClientes.length) {
    memoria.push(
      `- Clientes enseñados: ${otrosClientes
        .map(
          (c) =>
            `${c.ref} = ${c.nombre}${c.contacto ? ` (${c.contacto})` : ''}`,
        )
        .join('; ')}.`,
    );
  }
  if (ctx.huecos.length) {
    memoria.push(
      `- Huecos enseñados: ${ctx.huecos
        .map((h) => {
          const cita = h.citaId
            ? ctx.citas.find((c) => c.id === h.citaId)
            : null;
          return `${h.ref} = ${fechaRelativa(h.dia, hoy)} a las ${h.hora} con ${h.profesional} (${h.dia}; ${h.tramo.servicio} en ${h.sede}${cita ? `; para mover la cita ${cita.ref}` : ''})`;
        })
        .join('; ')}.`,
    );
  }
  if (ctx.citas.length) {
    memoria.push(
      `- Citas enseñadas: ${ctx.citas
        .slice(0, 20)
        .map((c) => `${c.ref} = ${c.resumen}`)
        .join('; ')}${ctx.citas.length > 20 ? '; …' : ''}.`,
    );
  }
  if (ctx.citaAMover) {
    memoria.push(
      `- Quiere mover la cita ${ctx.citaAMover}: pregúntale el nuevo día y la hora y busca con buscar_huecos y cita_ref ${ctx.citaAMover}.`,
    );
  }
  const hecha = ctx.ultimaEjecutada;
  if (hecha) {
    memoria.push(
      `- Ya ejecutada en este chat: ${hecha.ref} (${QUE_ES[hecha.tipo]}${hecha.clienteNombre ? `, ${hecha.clienteNombre}` : ''}). No se repite.`,
    );
  }
  const p = propuestaVigente(ctx, ahora.getTime());
  if (p) memoria.push(lineaPropuesta(p, hoy));
  if (memoria.length) lineas.push('MEMORIA DEL CHAT:', ...memoria);
  return lineas.join('\n');
}
