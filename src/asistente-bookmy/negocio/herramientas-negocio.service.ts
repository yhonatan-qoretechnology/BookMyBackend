import { Injectable, Logger } from '@nestjs/common';
import { AppointmentStatus, ClientState, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ClienteEnTarjeta,
  TarjetaCancelada,
  TarjetaCitas,
  TarjetaConfirmada,
  TarjetaHuecos,
  TarjetaResumen,
  TramoGuardado,
} from '../asistente-bookmy.tipos';
import {
  duracionLegible,
  estadoDeCita,
  fechaLarga,
  fechaRelativa,
  formatearPrecio,
  Idioma,
  recortar,
} from '../logica/formato';
import { normalizarClave, resumenSemanal } from '../logica/horario';
import { TipoPropuestaNegocio } from '../logica/negocio/consentimiento-negocio';
import {
  diaEnZona,
  diasEntre,
  hhmm,
  horaLocalAInstante,
  minutosDeHHmm,
  minutosEnZona,
  resolverFecha,
  sumarDias,
} from '../logica/tiempo';
import { AgendaAsistenteService } from '../servicios/agenda.service';
import {
  RELACION_RESERVABLE,
  Tarifa,
  tarifaBase,
  traducir,
} from '../servicios/catalogo.service';
import { ESTADOS_ANULADOS } from '../servicios/perfil.service';
import {
  AccionesNegocioService,
  ESTADOS_QUE_SE_CAMBIAN,
} from './acciones-negocio.service';
import {
  carteraDelAlcance,
  citasDelAlcance,
  profesionalesDelAlcance,
  sedeDelAlcance,
  textoSedeAjena,
} from './alcance-negocio';
import {
  AlcanceNegocio,
  SesionNegocio,
  TarjetaAltaCliente,
  TarjetaCambiada,
  TarjetaCambio,
  TarjetaClienteCreado,
  TarjetaClientes,
  TarjetaNegocio,
} from './asistente-negocio.tipos';
import { NOMBRES_HERRAMIENTAS_NEGOCIO } from './herramientas-negocio';
import {
  CitaRecordada,
  DatosDeCita,
  HuecoNegocio,
  MemoriaNegocio,
  PropuestaNegocio,
  recordarCliente,
  siguienteRefNegocio,
  VIGENCIA_PROPUESTA_NEGOCIO_MIN,
  zonaPrincipal,
} from './memoria-negocio';
import {
  contactoEnmascarado,
  emailCompleto,
  formasDelTelefono,
  soloDigitos,
  telefonoCompleto,
} from './privacidad-negocio';
import {
  avisoAltaCliente,
  pagoEnElLocal,
  textoClienteCreado,
  tituloClientes,
} from './prompt-negocio';

/** Clientes que devuelve una búsqueda como mucho. */
const MAX_CLIENTES_BUSQUEDA = 8;
/** Huecos que se enseñan como mucho. */
const MAX_HUECOS = 6;
/** Días de agenda que se miran como mucho de una vez. */
const MAX_DIAS_AGENDA = 14;
/** Citas de agenda que se enseñan como mucho de una vez. */
const MAX_CITAS_AGENDA = 40;
/** Servicios que devuelve una búsqueda como mucho. */
const MAX_SERVICIOS = 12;

/** Lo que necesita cada herramienta del negocio en un turno. */
export interface TurnoHerramientasNegocio {
  ctx: MemoriaNegocio;
  sesion: SesionNegocio;
  conversacionId: string;
  turno: number;
  /** idioma de las tarjetas: el de su cuenta */
  idioma: Idioma;
  /** la propuesta que confirmó con el botón en este turno */
  confirmadaConBoton: string | null;
  /**
   * La propuesta a la que dijo un «sí» claro por escrito en este turno,
   * justo después de su tarjeta (esSoloUnSiNegocio). Sin esto ni el
   * botón, confirmar no se ejecuta.
   */
  siClaroPara: string | null;
  /** el servidor pidió corregir un texto: confirmar no se ejecuta (salvo el botón) */
  enRevision: boolean;
  /** guarda ya la memoria del chat, sin esperar al final del turno */
  guardarContexto: () => Promise<void>;
}

/** Lo que algo ejecutó de verdad (para el filtro de afirmaciones). */
export interface EjecutadaEnElTurno {
  tipo: TipoPropuestaNegocio;
  clienteNombre: string | null;
}

export interface ResultadoNegocio {
  /** lo que lee el modelo (JSON): nombres, contactos enmascarados y referencias */
  datos: Record<string, unknown>;
  tarjetas: TarjetaNegocio[];
  /** una línea para la auditoría (sin contactos) */
  resumen: string;
  citasCreadas?: number;
  ejecutada?: EjecutadaEnElTurno;
  /** confirmar no creó nada porque el cliente ya existía (no es un fallo) */
  yaExistia?: boolean;
}

const num = (v: unknown): number | null => {
  const n =
    typeof v === 'number'
      ? v
      : typeof v === 'string' && v.trim()
        ? Number(v)
        : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : null;
};
const str = (v: unknown, max = 200): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const error = (mensaje: string, resumen = mensaje): ResultadoNegocio => ({
  datos: { error: mensaje },
  tarjetas: [],
  resumen,
});

const PALABRAS_VACIAS = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'con',
  'para',
  'por',
  'y',
  'e',
  'o',
  'a',
  'al',
  'en',
  'mi',
  'su',
  'the',
  'of',
  'for',
  'with',
  'and',
  'an',
  'to',
]);

const palabrasDe = (texto: string) =>
  normalizarClave(texto)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((p) => p.length >= 2 && !PALABRAS_VACIAS.has(p));

/**
 * ¿Encaja el nombre de un servicio con lo que pidió? Todas sus palabras
 * (sin tildes ni mayúsculas, «cortes» vale por «corte») o, con `alguna`,
 * al menos una de 4 letras o más.
 */
export function encajaServicio(
  pedido: string,
  nombre: string,
  alguna = false,
): boolean {
  const pedidas = palabrasDe(pedido);
  if (pedidas.length === 0) return true;
  const delNombre = palabrasDe(nombre);
  const esta = (p: string) =>
    delNombre.some(
      (n) => n.startsWith(p) || (n.length >= 4 && p.startsWith(n)),
    );
  return alguna
    ? pedidas.some((p) => p.length >= 4 && esta(p))
    : pedidas.every(esta);
}

/** Una cita del alcance que se puede cancelar o mover, lista para enseñar. */
interface CitaParaCambiar {
  id: number;
  sedeId: number;
  serviceId: number;
  profesionalId: number;
  duracion: number;
  inicio: Date;
  dia: string;
  hora: string;
  zona: string;
  datos: DatosDeCita;
  cliente: ClienteEnTarjeta;
}

/**
 * Las herramientas del asistente del negocio. Cada una comprueba el
 * alcance antes de leer o escribir: la sede es de su alcance, el
 * profesional es de una sede de su alcance, la cita es de una sede de su
 * alcance y el cliente es de su cartera, salió por una búsqueda exacta o
 * se dio de alta en este chat. Lo que escribe lo hace AccionesNegocioService,
 * solo desde confirmar.
 */
@Injectable()
export class HerramientasNegocioService {
  private readonly logger = new Logger(HerramientasNegocioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly agenda: AgendaAsistenteService,
    private readonly acciones: AccionesNegocioService,
  ) {}

  async ejecutar(
    nombre: string,
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    /* Solo las del negocio, también si la llamada la pone el servidor. */
    if (!NOMBRES_HERRAMIENTAS_NEGOCIO.has(nombre)) {
      const quien = recortar(nombre, 40);
      return error(
        `La herramienta ${quien} no existe aquí.`,
        `${quien}: rechazada (no es del asistente del negocio)`,
      );
    }
    try {
      switch (nombre) {
        case 'ver_negocio':
          return await this.verNegocio(args, t);
        case 'buscar_servicio':
          return await this.buscarServicio(args, t);
        case 'buscar_cliente':
          return await this.buscarCliente(args, t);
        case 'preparar_alta_cliente':
          return await this.prepararAltaCliente(args, t);
        case 'buscar_huecos':
          return await this.buscarHuecos(args, t);
        case 'agenda':
          return await this.verAgenda(args, t);
        case 'preparar_reserva':
          return await this.prepararReserva(args, t);
        case 'preparar_cancelacion':
          return await this.prepararCancelacion(args, t);
        case 'preparar_cambio':
          return await this.prepararCambio(args, t);
        case 'confirmar':
          return await this.confirmar(args, t);
        default:
          return error(`La herramienta ${nombre} no existe aquí.`);
      }
    } catch (e) {
      /* Solo el tipo y el mensaje recortado: ni la traza ni los datos. */
      this.logger.error(
        `Herramienta del negocio ${nombre} falló: ${e instanceof Error ? `${e.name}: ${recortar(e.message, 200)}` : 'error desconocido'}`,
      );
      return error(
        'No se pudo consultar ahora mismo. Inténtalo de otra forma o más tarde.',
        `${nombre}: error interno`,
      );
    }
  }

  /* ── Alcance ──────────────────────────────────────────────── */

  private async profesionalDelAlcance(
    alcance: AlcanceNegocio,
    profesionalId: number,
  ): Promise<boolean> {
    const p = await this.prisma.profesional.findFirst({
      where: { id: profesionalId, ...profesionalesDelAlcance(alcance) },
      select: { id: true },
    });
    return !!p;
  }

  private expira(): string {
    return new Date(
      Date.now() + VIGENCIA_PROPUESTA_NEGOCIO_MIN * 60_000,
    ).toISOString();
  }

  /* ── Negocio y servicios ──────────────────────────────────── */

  private async verNegocio(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const pedida = num(args.sede_id);
    if (pedida != null && !sedeDelAlcance(a, pedida)) {
      return error(
        textoSedeAjena(a),
        `ver_negocio: sede ${pedida} fuera del alcance`,
      );
    }
    const ids = pedida != null ? [pedida] : a.sedes.map((s) => s.id);
    const [sedes, profesionales] = await Promise.all([
      this.prisma.sede.findMany({
        where: { id: { in: ids } },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          nombre: true,
          direccion: true,
          horario: true,
          HorarioSede: {
            select: {
              diaSemana: true,
              horaApertura: true,
              horaCierre: true,
              activo: true,
            },
          },
        },
      }),
      this.prisma.profesional.findMany({
        where: {
          AND: [
            profesionalesDelAlcance(a),
            { state: ClientState.enabled },
            {
              OR: [
                { sedeId: { in: ids } },
                { serviceSedeProfesional: { some: { sedeId: { in: ids } } } },
              ],
            },
          ],
        },
        orderBy: { nombre: 'asc' },
        take: 40,
        select: {
          id: true,
          nombre: true,
          sedeId: true,
          _count: {
            select: {
              serviceSedeProfesional: {
                where: {
                  sedeId: { in: ids },
                  service: { is: { interno: false } },
                },
              },
            },
          },
        },
      }),
    ]);
    const nombreSede = (id: number) => sedeDelAlcance(a, id)?.nombre ?? null;
    return {
      datos: {
        negocio: a.empresa,
        sedes: sedes.map((s) => ({
          sede_id: s.id,
          nombre: s.nombre,
          direccion: s.direccion ?? null,
          horario: resumenSemanal(s.HorarioSede, s.horario, t.idioma),
          huso: sedeDelAlcance(a, s.id)?.zona ?? null,
        })),
        profesionales: profesionales.map((p) => ({
          profesional_id: p.id,
          nombre: p.nombre,
          sede: nombreSede(p.sedeId),
          servicios: p._count.serviceSedeProfesional,
        })),
      },
      tarjetas: [],
      resumen: `ver_negocio: ${sedes.length} sedes, ${profesionales.length} profesionales`,
    };
  }

  private async buscarServicio(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const texto = str(args.texto, 80);
    if (!texto) return error('Falta texto: qué servicio busca.');
    const a = t.sesion.alcance;
    const pedida = num(args.sede_id);
    if (pedida != null && !sedeDelAlcance(a, pedida)) {
      return error(
        textoSedeAjena(a),
        `buscar_servicio: sede ${pedida} fuera del alcance`,
      );
    }
    const ids = pedida != null ? [pedida] : a.sedes.map((s) => s.id);
    const relaciones = await this.prisma.serviceSedeProfesional.findMany({
      where: {
        AND: [
          RELACION_RESERVABLE,
          {
            sedeId: { in: ids },
            service: { is: { interno: false } },
            profesional: { is: profesionalesDelAlcance(a) },
          },
        ],
      },
      take: 3000,
      select: {
        sedeId: true,
        serviceId: true,
        profesional: { select: { id: true, nombre: true } },
        service: {
          select: {
            translations: { select: { language: true, name: true } },
            prices: {
              select: { amount: true, duration: true, currency: true },
            },
          },
        },
        sede: {
          select: {
            nombre: true,
            empresa: { select: { country: { select: { moneda: true } } } },
          },
        },
      },
    });

    interface Grupo {
      sedeId: number;
      sede: string;
      servicioId: number;
      nombre: string;
      tarifa: Tarifa;
      profesionales: Map<number, string>;
    }
    const grupos = new Map<string, Grupo>();
    for (const r of relaciones) {
      if (!r.profesional) continue;
      const clave = `${r.sedeId}-${r.serviceId}`;
      let g = grupos.get(clave);
      if (!g) {
        const { base } = tarifaBase(
          r.service.prices,
          r.sede.empresa?.country?.moneda ?? 'EUR',
        );
        if (!base) continue;
        g = {
          sedeId: r.sedeId,
          sede: r.sede.nombre,
          servicioId: r.serviceId,
          nombre: traducir(r.service.translations, t.idioma).nombre,
          tarifa: base,
          profesionales: new Map(),
        };
        grupos.set(clave, g);
      }
      g.profesionales.set(r.profesional.id, r.profesional.nombre);
    }
    const todos = [...grupos.values()].sort(
      (x, y) => x.nombre.localeCompare(y.nombre) || x.sedeId - y.sedeId,
    );
    let encajan = todos.filter((g) => encajaServicio(texto, g.nombre));
    const parecidos = encajan.length === 0;
    if (parecidos)
      encajan = todos.filter((g) => encajaServicio(texto, g.nombre, true));

    if (encajan.length === 0) {
      const nombres = [...new Set(todos.map((g) => g.nombre))].slice(0, 15);
      return {
        datos: {
          servicios: [],
          hay_en_tus_sedes: nombres,
          nota: nombres.length
            ? `No hay ningún servicio así en tus sedes. Dile cuáles hay (en hay_en_tus_sedes) y pregunta cuál quiere.`
            : 'Tus sedes no tienen ningún servicio que se pueda reservar ahora mismo.',
        },
        tarjetas: [],
        resumen: `buscar_servicio: ninguno (${todos.length} en el alcance)`,
      };
    }
    const elegidos = encajan.slice(0, MAX_SERVICIOS);
    return {
      datos: {
        servicios: elegidos.map((g) => ({
          servicio_id: g.servicioId,
          nombre: g.nombre,
          sede_id: g.sedeId,
          sede: g.sede,
          duracion: duracionLegible(g.tarifa.duracion),
          precio: formatearPrecio(g.tarifa.importe, g.tarifa.moneda, t.idioma),
          profesionales: [...g.profesionales].map(([id, n]) => ({
            profesional_id: id,
            nombre: n,
          })),
        })),
        ...(parecidos
          ? {
              nota: 'Ninguno encaja del todo con lo que pidió: estos se parecen. Pregunta si es alguno de ellos.',
            }
          : {}),
      },
      tarjetas: [],
      resumen: `buscar_servicio: ${elegidos.length}${parecidos ? ' parecidos' : ''}`,
    };
  }

  /* ── Clientes ─────────────────────────────────────────────── */

  private async buscarCliente(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const texto = str(args.texto, 100);
    if (!texto || texto.length < 2) {
      return error('Falta el nombre, el email o el teléfono del cliente.');
    }
    const a = t.sesion.alcance;
    const email = emailCompleto(texto);
    const telefono = email ? null : telefonoCompleto(texto);
    const cifras = soloDigitos(texto);
    const pareceTelefono = /^\+?[\d\s().-]+$/.test(texto);
    const palabras = texto
      .split(/\s+/)
      .filter((p) => p.length >= 2)
      .slice(0, 4);

    /* En la cartera, también por trozos (como el listado del panel). */
    const condiciones: Prisma.UsersWhereInput[] = [
      { UserData: { name: { contains: texto, mode: 'insensitive' } } },
      { email: { contains: texto.toLowerCase(), mode: 'insensitive' } },
    ];
    if (palabras.length > 1) {
      condiciones.push({
        AND: palabras.map((p) => ({
          UserData: { name: { contains: p, mode: 'insensitive' } },
        })),
      });
    }
    if (pareceTelefono && cifras.length >= 3) {
      condiciones.push({ UserData: { phone: { contains: cifras } } });
    }
    const ahora = new Date();
    const select = {
      id: true,
      email: true,
      UserData: { select: { name: true, phone: true } },
      _count: {
        select: {
          Appointment: {
            where: {
              ...citasDelAlcance(a),
              estado: { notIn: ESTADOS_ANULADOS },
              horaInicio: { lt: ahora },
            },
          },
        },
      },
    } satisfies Prisma.UsersSelect;
    const deLaCartera = await this.prisma.users.findMany({
      where: { AND: [carteraDelAlcance(a), { OR: condiciones }] },
      orderBy: [{ UserData: { name: 'asc' } }, { id: 'asc' }],
      take: MAX_CLIENTES_BUSQUEDA,
      select,
    });

    /* Fuera de la cartera, solo con el email o el teléfono COMPLETOS y
       exactos (la regla del panel): nunca por trozos. */
    const telefonos = telefono ? formasDelTelefono(texto) : [];
    const esElBuscado = (u: (typeof deLaCartera)[number]) =>
      email
        ? u.email.toLowerCase() === email
        : telefonos.includes(u.UserData?.phone ?? '');
    let deFuera: (typeof deLaCartera)[number] | null = null;
    let deFueraEnCartera = false;
    if ((email || telefonos.length) && !deLaCartera.some(esElBuscado)) {
      deFuera = await this.prisma.users.findFirst({
        where: {
          role: Role.CLIENT,
          /* Entero: igual sin mirar mayúsculas, nunca «contiene». */
          OR: email
            ? [
                { email: { equals: email, mode: 'insensitive' } },
                { UserData: { email: { equals: email, mode: 'insensitive' } } },
              ]
            : [{ UserData: { phone: { in: telefonos } } }],
        },
        orderBy: { id: 'asc' },
        select,
      });
      if (deFuera) {
        deFueraEnCartera = await this.acciones.clienteAccesible(t.sesion, {
          id: deFuera.id,
          deFuera: false,
          creadoAqui: false,
        });
      }
    }

    const lista = [
      ...(deFuera ? [{ u: deFuera, fuera: !deFueraEnCartera }] : []),
      ...deLaCartera.map((u) => ({ u, fuera: false })),
    ].slice(0, MAX_CLIENTES_BUSQUEDA);
    const sinNombre = t.idioma === 'en' ? 'No name' : 'Sin nombre';
    const recordados = lista.map(({ u, fuera }) => ({
      c: recordarCliente(t.ctx, {
        id: u.id,
        nombre: u.UserData?.name?.trim() || sinNombre,
        contacto: contactoEnmascarado(u.UserData?.phone, u.email),
        deFuera: fuera,
        creadoAqui: false,
      }),
      visitas: fuera ? null : u._count.Appointment,
    }));
    if (recordados.length === 1) t.ctx.clienteFoco = recordados[0].c.id;
    const fuera = recordados.filter((r) => r.c.deFuera).length;

    if (recordados.length === 0) {
      return {
        datos: {
          clientes: [],
          nota:
            email || telefonos.length
              ? `Nadie en Bookmy tiene ese ${email ? 'email' : 'teléfono'}. Si es un cliente nuevo, ofrece darlo de alta: necesitas su nombre, su teléfono y su email.`
              : 'No hay ningún cliente así en tu cartera. Prueba con su email o su teléfono completos o, si es nuevo, ofrece darlo de alta (nombre, teléfono y email).',
        },
        tarjetas: [],
        resumen: 'clientes: ninguno',
      };
    }
    const tarjeta: TarjetaClientes = {
      tipo: 'clientes',
      titulo: tituloClientes(t.idioma),
      clientes: recordados.map(({ c, visitas }) => ({
        ref: c.ref,
        id: c.id,
        nombre: c.nombre,
        contacto: c.contacto,
        visitas,
        deFuera: c.deFuera,
      })),
    };
    return {
      datos: {
        clientes: recordados.map(({ c, visitas }) => ({
          ref: c.ref,
          nombre: c.nombre,
          contacto: c.contacto,
          visitas,
          de_fuera: c.deFuera,
        })),
        nota:
          recordados.length === 1
            ? `Un cliente: queda en foco. Nómbralo y sigue.${recordados[0].c.deFuera ? ' Aún no es cliente de tu negocio (salió por su email o su teléfono completos), pero se puede reservar para él.' : ''}`
            : 'Varios clientes, enseñados en una tarjeta: pregunta cuál es (sin repetir sus contactos completos).',
      },
      tarjetas: [tarjeta],
      resumen: `clientes: ${recordados.length}${fuera ? ` (${fuera} de fuera, por búsqueda exacta)` : ''}`,
    };
  }

  private async prepararAltaCliente(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const nombre = str(args.nombre, 120)?.replace(/\s+/g, ' ') ?? null;
    const email = emailCompleto(str(args.email, 120));
    const telefono = telefonoCompleto(str(args.telefono, 40));
    const faltan = [
      !nombre || nombre.length < 2 ? 'su nombre' : null,
      !telefono ? 'un teléfono completo (7 cifras o más)' : null,
      !email ? 'un email completo' : null,
    ].filter(Boolean);
    if (faltan.length || !nombre || !email || !telefono) {
      return error(
        `Para darlo de alta falta ${faltan.join(', ')}. Pídeselo.`,
        'alta: faltan datos',
      );
    }
    if (nombre.length > 50) {
      return error(
        'El nombre es demasiado largo (50 caracteres como mucho). Pide uno más corto.',
        'alta: nombre largo',
      );
    }

    /* Si ya hay alguien con ese email o ese teléfono, no hay alta. */
    const ya = await this.acciones.usuarioExistente(email, telefono);
    if (ya) {
      if (!ya.esCliente) {
        return error(
          'Ese email o ese teléfono ya son de una cuenta que no es de cliente. Pide otros.',
          'alta: datos de una cuenta que no es de cliente',
        );
      }
      const enCartera = await this.acciones.clienteAccesible(t.sesion, {
        id: ya.id,
        deFuera: false,
        creadoAqui: false,
      });
      const c = recordarCliente(t.ctx, {
        id: ya.id,
        nombre: ya.nombre || nombre,
        contacto: contactoEnmascarado(ya.telefono, ya.email),
        deFuera: !enCartera,
        creadoAqui: false,
      });
      t.ctx.clienteFoco = c.id;
      return {
        datos: {
          ya_existe: true,
          cliente: {
            ref: c.ref,
            nombre: c.nombre,
            contacto: c.contacto,
            de_fuera: c.deFuera,
          },
          nota: 'Ya hay un cliente con ese email o ese teléfono: no hace falta darlo de alta. Díselo y sigue con él (ya queda en foco).',
        },
        tarjetas: [
          {
            tipo: 'clientes',
            titulo: tituloClientes(t.idioma),
            clientes: [
              {
                ref: c.ref,
                id: c.id,
                nombre: c.nombre,
                contacto: c.contacto,
                visitas: null,
                deFuera: c.deFuera,
              },
            ],
          },
        ],
        resumen: `alta: ya existía el cliente ${c.id}`,
      };
    }

    const propuesta: PropuestaNegocio = {
      ref: siguienteRefNegocio(t.ctx, 'p'),
      tipo: 'ALTA_CLIENTE',
      turno: t.turno,
      expiraEn: this.expira(),
      clienteId: null,
      clienteNombre: nombre,
      cliente: null,
      alta: { nombre, telefono, email },
    };
    t.ctx.propuesta = propuesta;
    const tarjeta: TarjetaAltaCliente = {
      tipo: 'alta_cliente',
      propuesta: propuesta.ref,
      nombre,
      telefono,
      email,
      aviso: avisoAltaCliente(t.idioma),
    };
    return {
      datos: {
        propuesta: propuesta.ref,
        nombre,
        contacto: contactoEnmascarado(telefono, email),
        nota: 'Enseñado en una tarjeta con el botón Confirmar y el aviso de que el cliente acepta los términos y la política de privacidad de Bookmy. Pregunta si lo da de alta y espera su respuesta: NO llames a confirmar en esta misma respuesta. No hables de contraseñas: entrará con «¿Olvidaste tu contraseña?».',
      },
      tarjetas: [tarjeta],
      resumen: `propuesta ${propuesta.ref}: alta de un cliente`,
    };
  }

  /* ── Huecos y agenda ──────────────────────────────────────── */

  /**
   * La cita de la memoria, leída otra vez y solo si es de su alcance, está
   * pendiente o confirmada y aún no ha empezado.
   */
  private async citaParaCambiar(
    t: TurnoHerramientasNegocio,
    id: number,
  ): Promise<{ cita: CitaParaCambiar } | { error: string }> {
    const a = t.sesion.alcance;
    const c = await this.prisma.appointment.findFirst({
      where: { id, ...citasDelAlcance(a) },
      select: {
        id: true,
        sedeId: true,
        serviceId: true,
        profesionalId: true,
        duracion: true,
        estado: true,
        horaInicio: true,
        userId: true,
        profesional: { select: { nombre: true } },
        service: {
          select: { translations: { select: { language: true, name: true } } },
        },
        sede: { select: { nombre: true } },
        user: {
          select: {
            email: true,
            UserData: { select: { name: true, phone: true } },
          },
        },
      },
    });
    if (!c) return { error: 'Esa cita ya no está en tu agenda.' };
    if (!ESTADOS_QUE_SE_CAMBIAN.includes(c.estado)) {
      return { error: 'Esa cita ya no está pendiente ni confirmada.' };
    }
    if (c.horaInicio.getTime() <= Date.now()) {
      return { error: 'Esa cita ya ha empezado o ha pasado.' };
    }
    const zona = sedeDelAlcance(a, c.sedeId)?.zona ?? zonaPrincipal(t.sesion);
    const dia = diaEnZona(c.horaInicio, zona);
    const hora = hhmm(minutosEnZona(c.horaInicio, zona));
    const hoy = diaEnZona(new Date(), zona);
    return {
      cita: {
        id: c.id,
        sedeId: c.sedeId,
        serviceId: c.serviceId,
        profesionalId: c.profesionalId,
        duracion: c.duracion,
        inicio: c.horaInicio,
        dia,
        hora,
        zona,
        datos: {
          servicio: traducir(c.service.translations, t.idioma).nombre,
          sede: c.sede.nombre,
          fecha: fechaRelativa(dia, hoy, t.idioma),
          hora,
          profesional: c.profesional.nombre,
        },
        cliente: {
          id: c.userId,
          nombre:
            c.user.UserData?.name?.trim() ||
            (t.idioma === 'en' ? 'No name' : 'Sin nombre'),
          contacto: contactoEnmascarado(c.user.UserData?.phone, c.user.email),
        },
      },
    };
  }

  private async buscarHuecos(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const citaRef = str(args.cita_ref, 8);
    let sedeId = num(args.sede_id);
    let servicioId = num(args.servicio_id);
    let cita: CitaParaCambiar | null = null;
    if (citaRef) {
      const recordada = t.ctx.citas.find((c) => c.ref === citaRef);
      if (!recordada) {
        return error(
          'Esa cita no está en la lista. Usa primero agenda.',
          `huecos: cita ${citaRef} desconocida`,
        );
      }
      const leida = await this.citaParaCambiar(t, recordada.id);
      if ('error' in leida)
        return error(
          leida.error,
          `huecos: cita ${recordada.id}: ${leida.error}`,
        );
      cita = leida.cita;
      /* Mover no cambia el servicio ni la sede: salen de la cita. */
      sedeId = cita.sedeId;
      servicioId = cita.serviceId;
    }
    if (!sedeId || !servicioId) {
      return error(
        'Faltan sede_id y servicio_id (o el cita_ref de la cita que se mueve).',
      );
    }
    if (!sedeDelAlcance(a, sedeId)) {
      return error(
        textoSedeAjena(a),
        `huecos: sede ${sedeId} fuera del alcance`,
      );
    }
    const profesionalId = num(args.profesional_id);
    if (
      profesionalId != null &&
      profesionalId !== cita?.profesionalId &&
      !(await this.profesionalDelAlcance(a, profesionalId))
    ) {
      return error(
        'Ese profesional no es de tu negocio (o de tu sede).',
        `huecos: profesional ${profesionalId} fuera del alcance`,
      );
    }

    const r = await this.agenda.buscarHuecos({
      sedeId,
      servicioId,
      profesionalId,
      profesionalPreferidoId: cita?.profesionalId ?? null,
      fecha: str(args.fecha, 40),
      soloEseDia: args.solo_ese_dia === true,
      horaPreferida: str(args.hora_preferida, 5),
      franja: str(args.franja, 10),
      duracion: cita?.duracion ?? null,
      idioma: t.idioma,
      /* De sobra: luego se quitan los de profesionales que no puede gestionar. */
      maximo: MAX_HUECOS * 2,
      /* El negocio reserva desde ahora mismo (la app, con 30 min). */
      antelacionMin: 0,
      /* La cita que se mueve no se ocupa a sí misma. */
      ignorarCitaId: cita?.id ?? null,
    });
    if (!r.ok) return error(r.motivo, `huecos: ${r.motivo}`);
    if (cita && r.servicio.tarifa.duracion !== cita.duracion) {
      return error(
        'El servicio de esa cita ya no tiene una tarifa de esa duración: no se puede mover desde aquí. Que la mueva desde el panel.',
        `huecos: la cita ${cita.id} dura ${cita.duracion} min y el servicio ya no`,
      );
    }

    /* Solo profesionales que puede gestionar (los que comprobará el Confirmar). */
    const ids = [...new Set(r.huecos.map((h) => h.profesionalId))];
    const validos = new Set(
      ids.length
        ? (
            await this.prisma.profesional.findMany({
              where: { id: { in: ids }, ...profesionalesDelAlcance(a) },
              select: { id: true },
            })
          ).map((p) => p.id)
        : [],
    );
    if (cita) validos.add(cita.profesionalId);
    const huecos = r.huecos
      .filter((h) => validos.has(h.profesionalId))
      .slice(0, MAX_HUECOS);
    const hoy = diaEnZona(new Date(), r.zona);

    if (!r.dia || huecos.length === 0) {
      t.ctx.huecos = [];
      const hasta = sumarDias(r.diaPedido, args.solo_ese_dia === true ? 0 : 13);
      return {
        datos: {
          huecos: [],
          dia_pedido: r.diaPedido,
          nota:
            args.solo_ese_dia === true
              ? `No queda ningún hueco ${fechaRelativa(r.diaPedido, hoy, t.idioma)} para ${r.servicio.nombre} en ${r.sede.nombre}. Ofrece mirar otro día.`
              : `No hay huecos para ${r.servicio.nombre} en ${r.sede.nombre} entre ${r.diaPedido} y ${hasta}. Ofrece otra franja u otro profesional.`,
        },
        tarjetas: [],
        resumen: `huecos ${r.servicio.nombre} en ${r.sede.nombre}: ninguno desde ${r.diaPedido}`,
      };
    }

    const guardados: HuecoNegocio[] = huecos.map((h) => {
      const tr = h.tramos[0];
      return {
        ref: siguienteRefNegocio(t.ctx, 'h'),
        sedeId: r.sede.id,
        sede: r.sede.nombre,
        dia: h.dia,
        hora: hhmm(h.inicioMin),
        profesionalId: h.profesionalId,
        profesional: h.profesional,
        tramo: {
          servicioId: tr.servicioId,
          servicio: r.servicio.nombre,
          profesionalId: h.profesionalId,
          profesional: h.profesional,
          inicio: tr.inicio.toISOString(),
          fin: tr.fin.toISOString(),
          duracion: tr.duracion,
          importe: r.servicio.tarifa.importe,
          moneda: r.servicio.tarifa.moneda,
        },
        citaId: cita?.id ?? null,
      };
    });
    t.ctx.huecos = guardados;
    if (cita && citaRef === t.ctx.citaAMover) t.ctx.citaAMover = null;

    const diaTexto = fechaRelativa(r.dia, hoy, t.idioma);
    const tarjeta: TarjetaHuecos = {
      tipo: 'huecos',
      titulo: fechaLarga(r.dia, t.idioma),
      fecha: diaTexto,
      sede: r.sede.nombre,
      servicio: r.servicio.nombre,
      huecos: guardados.map((h) => ({
        ref: h.ref,
        hora: h.hora,
        profesional: h.profesional,
        texto:
          t.idioma === 'en'
            ? `${h.hora} with ${h.profesional}`
            : `${h.hora} con ${h.profesional}`,
      })),
    };
    return {
      datos: {
        sede: r.sede.nombre,
        servicio: r.servicio.nombre,
        dia: r.dia,
        dia_texto: diaTexto,
        dia_pedido: r.diaPedido,
        dia_pedido_sin_hueco: r.dia !== r.diaPedido ? r.diaPedido : null,
        huecos: guardados.map((h) => ({
          ref: h.ref,
          hora: h.hora,
          profesional: h.profesional,
          profesional_id: h.profesionalId,
        })),
        mas_huecos_ese_dia: Math.max(0, r.libresEseDia - guardados.length),
        otros_dias_con_hueco: r.otrosDias.map((d) =>
          fechaRelativa(d, hoy, t.idioma),
        ),
        precio: formatearPrecio(
          r.servicio.tarifa.importe,
          r.servicio.tarifa.moneda,
          t.idioma,
        ),
        duracion: duracionLegible(r.servicio.tarifa.duracion),
        ...(citaRef ? { para_mover: citaRef } : {}),
        nota: cita
          ? `Huecos para mover la cita ${citaRef} (mismo servicio y misma duración), enseñados en una tarjeta. Menciona una o dos horas y pregunta cuál prefiere; luego preparar_cambio con cita_ref ${citaRef} y el hueco.`
          : 'Enseñados en una tarjeta. Menciona una o dos horas y pregunta cuál prefiere; luego preparar_reserva con el hueco y el cliente.',
      },
      tarjetas: [tarjeta],
      resumen: `huecos ${r.servicio.nombre} en ${r.sede.nombre} ${r.dia}: ${guardados.map((h) => h.hora).join(', ')}${cita ? ` · para mover la cita ${cita.id}` : ''}`,
    };
  }

  private async verAgenda(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const pedida = num(args.sede_id);
    const una = pedida != null ? sedeDelAlcance(a, pedida) : null;
    if (pedida != null && !una) {
      return error(
        textoSedeAjena(a),
        `agenda: sede ${pedida} fuera del alcance`,
      );
    }
    const sedes = una ? [una] : a.sedes;
    const zona = sedes[0]?.zona ?? zonaPrincipal(t.sesion);
    const hoy = diaEnZona(new Date(), zona);
    const fechaDada = str(args.fecha, 40);
    const desde = fechaDada ? resolverFecha(fechaDada, hoy) : hoy;
    if (!desde) {
      return error(
        `No entiendo la fecha «${fechaDada}». Usa YYYY-MM-DD, «hoy», «mañana» o un día de la semana.`,
      );
    }
    const hastaDada = str(args.hasta, 40);
    let hasta = hastaDada ? resolverFecha(hastaDada, desde) : desde;
    if (!hasta) {
      return error(
        `No entiendo la fecha «${hastaDada}». Usa YYYY-MM-DD, «hoy», «mañana» o un día de la semana.`,
      );
    }
    if (hasta < desde) hasta = desde;
    const recortada = diasEntre(desde, hasta) > MAX_DIAS_AGENDA - 1;
    if (recortada) hasta = sumarDias(desde, MAX_DIAS_AGENDA - 1);

    const profesionalId = num(args.profesional_id);
    if (
      profesionalId != null &&
      !(await this.profesionalDelAlcance(a, profesionalId))
    ) {
      return error(
        'Ese profesional no es de tu negocio (o de tu sede).',
        `agenda: profesional ${profesionalId} fuera del alcance`,
      );
    }
    const clienteRef = str(args.cliente_ref, 8);
    const cliente = clienteRef
      ? (t.ctx.clientes.find((c) => c.ref === clienteRef) ?? null)
      : null;
    if (clienteRef && !cliente) {
      return error(
        'Ese cliente no está en la lista. Búscalo con buscar_cliente.',
      );
    }

    const filas = await this.prisma.appointment.findMany({
      where: {
        sedeId: { in: sedes.map((s) => s.id) },
        horaInicio: {
          gte: horaLocalAInstante(desde, 0, zona),
          lt: horaLocalAInstante(sumarDias(hasta, 1), 0, zona),
        },
        ...(args.incluir_canceladas === true
          ? {}
          : { estado: { not: AppointmentStatus.CANCELLED } }),
        ...(profesionalId != null ? { profesionalId } : {}),
        ...(cliente ? { userId: cliente.id } : {}),
      },
      orderBy: [{ horaInicio: 'asc' }, { id: 'asc' }],
      take: MAX_CITAS_AGENDA + 1,
      select: {
        id: true,
        sedeId: true,
        estado: true,
        horaInicio: true,
        userId: true,
        profesional: { select: { nombre: true } },
        service: {
          select: { translations: { select: { language: true, name: true } } },
        },
        user: {
          select: {
            email: true,
            UserData: { select: { name: true, phone: true } },
          },
        },
      },
    });
    const hayMas = filas.length > MAX_CITAS_AGENDA;
    const sinNombre = t.idioma === 'en' ? 'No name' : 'Sin nombre';
    const vistas = filas.slice(0, MAX_CITAS_AGENDA).map((c) => {
      const s = sedeDelAlcance(a, c.sedeId);
      const z = s?.zona ?? zona;
      const dia = diaEnZona(c.horaInicio, z);
      const previa = t.ctx.citas.find((x) => x.id === c.id);
      return {
        ref: previa?.ref ?? siguienteRefNegocio(t.ctx, 'c'),
        id: c.id,
        sedeId: c.sedeId,
        sede: s?.nombre ?? '',
        dia,
        fecha: fechaRelativa(dia, diaEnZona(new Date(), z), t.idioma),
        hora: hhmm(minutosEnZona(c.horaInicio, z)),
        servicio: traducir(c.service.translations, t.idioma).nombre,
        profesional: c.profesional.nombre,
        estado: estadoDeCita(c.estado, t.idioma),
        cliente: {
          id: c.userId,
          nombre: c.user.UserData?.name?.trim() || sinNombre,
          contacto: contactoEnmascarado(c.user.UserData?.phone, c.user.email),
        } satisfies ClienteEnTarjeta,
      };
    });
    const nuevas = vistas.map<CitaRecordada>((v) => ({
      ref: v.ref,
      id: v.id,
      sedeId: v.sedeId,
      clienteId: v.cliente.id,
      clienteNombre: v.cliente.nombre,
      resumen: `${v.servicio} de ${v.cliente.nombre} en ${v.sede}, ${v.dia} a las ${v.hora} con ${v.profesional} (${v.estado})`,
    }));
    /* Las que aún se usan (la que quiere mover, la de los huecos para
       moverla, la de la propuesta) se quedan aunque no salgan ahora:
       ninguna referencia viva se queda sin su cita. */
    const enUso = new Set<number>();
    for (const h of t.ctx.huecos) if (h.citaId != null) enUso.add(h.citaId);
    if (t.ctx.propuesta?.citaId != null) enUso.add(t.ctx.propuesta.citaId);
    const aMover = t.ctx.citas.find((c) => c.ref === t.ctx.citaAMover);
    if (aMover) enUso.add(aMover.id);
    t.ctx.citas = [
      ...nuevas,
      ...t.ctx.citas.filter(
        (c) => enUso.has(c.id) && !nuevas.some((n) => n.id === c.id),
      ),
    ];

    const rango = {
      desde,
      hasta,
      ...(recortada ? { recortado_a_14_dias: true } : {}),
    };
    if (vistas.length === 0) {
      return {
        datos: { ...rango, citas: [], nota: 'No hay citas en esas fechas.' },
        tarjetas: [],
        resumen: `agenda ${desde}..${hasta}: ninguna`,
      };
    }
    const tarjeta: TarjetaCitas = {
      tipo: 'citas',
      citas: vistas.map((v) => ({
        ref: v.ref,
        id: v.id,
        servicio: v.servicio,
        sede: v.sede,
        fecha: v.fecha,
        hora: v.hora,
        profesional: v.profesional,
        estado: v.estado,
        cliente: v.cliente,
      })),
    };
    return {
      datos: {
        ...rango,
        citas: vistas.map((v) => ({
          ref: v.ref,
          fecha: v.fecha,
          dia: v.dia,
          hora: v.hora,
          servicio: v.servicio,
          profesional: v.profesional,
          cliente: v.cliente.nombre,
          estado: v.estado,
          sede: v.sede,
        })),
        hay_mas: hayMas,
        nota: `Enseñadas en una tarjeta con los botones Cancelar y Mover. Resume lo esencial.${hayMas ? ` Hay más de ${MAX_CITAS_AGENDA}: pide acotar por día, sede o profesional.` : ''}`,
      },
      tarjetas: [tarjeta],
      resumen: `agenda ${desde}..${hasta}: ${vistas.length}${hayMas ? '+' : ''} citas`,
    };
  }

  /* ── Propuestas ───────────────────────────────────────────── */

  private async prepararReserva(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const hueco = t.ctx.huecos.find((h) => h.ref === str(args.hueco_ref, 8));
    if (!hueco)
      return error('Ese hueco ya no está en la lista. Vuelve a buscar huecos.');
    if (hueco.citaId != null) {
      return error(
        'Ese hueco se buscó para mover una cita: usa preparar_cambio, o busca huecos sin cita_ref para una reserva nueva.',
      );
    }
    const cliente = t.ctx.clientes.find(
      (c) => c.ref === str(args.cliente_ref, 8),
    );
    if (!cliente) {
      return error(
        'Sin cliente elegido no se prepara la reserva. Búscalo con buscar_cliente y usa su referencia.',
        'preparar_reserva: sin cliente',
      );
    }
    if (!sedeDelAlcance(a, hueco.sedeId)) {
      return error(
        textoSedeAjena(a),
        `preparar_reserva: sede ${hueco.sedeId} fuera del alcance`,
      );
    }
    if (!(await this.acciones.clienteAccesible(t.sesion, cliente))) {
      return error(
        'Ese cliente no es de tu negocio. Búscalo por su email o su teléfono completos.',
        `preparar_reserva: cliente ${cliente.id} fuera del alcance`,
      );
    }
    if (!(await this.profesionalDelAlcance(a, hueco.profesionalId))) {
      return error(
        'Ese profesional no es de tu negocio (o de tu sede).',
        `preparar_reserva: profesional ${hueco.profesionalId} fuera del alcance`,
      );
    }

    /* Se vuelve a mirar la agenda: entre que se enseñó y ahora pudo ocuparse. */
    const r = await this.agenda.buscarHuecos({
      sedeId: hueco.sedeId,
      servicioId: hueco.tramo.servicioId,
      profesionalId: hueco.profesionalId,
      fecha: hueco.dia,
      soloEseDia: true,
      soloInicioMin: minutosDeHHmm(hueco.hora),
      duracion: hueco.tramo.duracion,
      idioma: t.idioma,
      antelacionMin: 0,
    });
    if (!r.ok) return error(r.motivo);
    const valido = r.huecos[0];
    if (!valido) {
      return error(
        `El hueco de las ${hueco.hora} con ${hueco.profesional} ya no está libre. Busca huecos de nuevo.`,
      );
    }
    const tr = valido.tramos[0];
    const tramo: TramoGuardado = {
      servicioId: tr.servicioId,
      servicio: r.servicio.nombre,
      profesionalId: valido.profesionalId,
      profesional: valido.profesional,
      inicio: tr.inicio.toISOString(),
      fin: tr.fin.toISOString(),
      duracion: tr.duracion,
      importe: r.servicio.tarifa.importe,
      moneda: r.servicio.tarifa.moneda,
    };
    const enTarjeta: ClienteEnTarjeta = {
      id: cliente.id,
      nombre: cliente.nombre,
      contacto: cliente.contacto,
    };
    const propuesta: PropuestaNegocio = {
      ref: siguienteRefNegocio(t.ctx, 'p'),
      tipo: 'RESERVA',
      turno: t.turno,
      expiraEn: this.expira(),
      clienteId: cliente.id,
      clienteNombre: cliente.nombre,
      cliente: enTarjeta,
      reserva: {
        sedeId: r.sede.id,
        sede: r.sede.nombre,
        direccion: r.sede.direccion,
        dia: hueco.dia,
        hora: hueco.hora,
        tramo,
        notas: str(args.notas, 300),
      },
    };
    t.ctx.propuesta = propuesta;
    t.ctx.clienteFoco = cliente.id;

    const hoy = diaEnZona(new Date(), r.zona);
    const precio = formatearPrecio(tramo.importe, tramo.moneda, t.idioma);
    const tarjeta: TarjetaResumen = {
      tipo: 'resumen',
      propuesta: propuesta.ref,
      sede: r.sede.nombre,
      direccion: r.sede.direccion,
      fecha: fechaLarga(hueco.dia, t.idioma),
      lineas: [
        {
          servicio: tramo.servicio,
          profesional: tramo.profesional,
          hora: hueco.hora,
          precio,
        },
      ],
      total: precio,
      pago: pagoEnElLocal(t.idioma),
      prueba: false,
      cliente: enTarjeta,
    };
    return {
      datos: {
        propuesta: propuesta.ref,
        cliente: cliente.nombre,
        servicio: tramo.servicio,
        profesional: tramo.profesional,
        cuando: `${fechaRelativa(hueco.dia, hoy, t.idioma)} ${t.idioma === 'en' ? 'at' : 'a las'} ${hueco.hora}`,
        sede: r.sede.nombre,
        total: precio,
        pago: 'en el local',
        nota: 'Enseñado en una tarjeta con el botón Confirmar. Nombra al cliente, pregunta si lo confirma y espera su respuesta: NO llames a confirmar en esta misma respuesta.',
      },
      tarjetas: [tarjeta],
      resumen: `propuesta ${propuesta.ref}: reserva del servicio ${tramo.servicioId} ${hueco.dia} ${hueco.hora} con el profesional ${tramo.profesionalId} para el cliente ${cliente.id}`,
    };
  }

  private async prepararCancelacion(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const recordada = t.ctx.citas.find((c) => c.ref === str(args.cita_ref, 8));
    if (!recordada)
      return error('Esa cita no está en la lista. Usa primero agenda.');
    const leida = await this.citaParaCambiar(t, recordada.id);
    if ('error' in leida) {
      return error(
        leida.error,
        `preparar_cancelacion: cita ${recordada.id}: ${leida.error}`,
      );
    }
    const c = leida.cita;
    const propuesta: PropuestaNegocio = {
      ref: siguienteRefNegocio(t.ctx, 'p'),
      tipo: 'CANCELACION',
      turno: t.turno,
      expiraEn: this.expira(),
      clienteId: c.cliente.id,
      clienteNombre: c.cliente.nombre,
      cliente: c.cliente,
      citaId: c.id,
      cita: c.datos,
    };
    t.ctx.propuesta = propuesta;
    return {
      datos: {
        propuesta: propuesta.ref,
        cliente: c.cliente.nombre,
        cita: c.datos,
        nota: 'Enseñado en una tarjeta con el botón Confirmar. Nombra al cliente, pregunta si confirma la cancelación y espera su respuesta: NO llames a confirmar en esta misma respuesta. Al cancelarla, Bookmy avisa al cliente.',
      },
      tarjetas: [
        {
          tipo: 'cancelacion',
          propuesta: propuesta.ref,
          cita: c.datos,
          prueba: false,
          cliente: c.cliente,
        },
      ],
      resumen: `propuesta ${propuesta.ref}: cancelar la cita ${c.id}`,
    };
  }

  private async prepararCambio(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const a = t.sesion.alcance;
    const recordada = t.ctx.citas.find((c) => c.ref === str(args.cita_ref, 8));
    if (!recordada)
      return error('Esa cita no está en la lista. Usa primero agenda.');
    const hueco = t.ctx.huecos.find((h) => h.ref === str(args.hueco_ref, 8));
    if (!hueco) {
      return error(
        'Ese hueco ya no está en la lista. Busca huecos con el cita_ref de la cita.',
      );
    }
    if (hueco.citaId !== recordada.id) {
      return error(
        'Ese hueco no se buscó para esta cita: busca huecos con su cita_ref.',
        `preparar_cambio: el hueco ${hueco.ref} no es de la cita ${recordada.id}`,
      );
    }
    const leida = await this.citaParaCambiar(t, recordada.id);
    if ('error' in leida) {
      return error(
        leida.error,
        `preparar_cambio: cita ${recordada.id}: ${leida.error}`,
      );
    }
    const c = leida.cita;
    if (hueco.sedeId !== c.sedeId || hueco.tramo.servicioId !== c.serviceId) {
      return error(
        'Ese hueco es de otra sede u otro servicio: busca huecos con el cita_ref de la cita.',
      );
    }
    if (hueco.tramo.duracion !== c.duracion) {
      return error(
        'El hueco no dura lo mismo que la cita. Busca huecos de nuevo con su cita_ref.',
      );
    }
    const cambiaProfesional = hueco.profesionalId !== c.profesionalId;
    if (
      cambiaProfesional &&
      !(await this.profesionalDelAlcance(a, hueco.profesionalId))
    ) {
      return error(
        'Ese profesional no es de tu negocio (o de tu sede).',
        `preparar_cambio: profesional ${hueco.profesionalId} fuera del alcance`,
      );
    }
    if (
      !cambiaProfesional &&
      Date.parse(hueco.tramo.inicio) === c.inicio.getTime()
    ) {
      return error(
        'Es la misma hora y el mismo profesional que ya tiene la cita.',
      );
    }

    /* Se vuelve a mirar la agenda, sin contar la propia cita. */
    const r = await this.agenda.buscarHuecos({
      sedeId: c.sedeId,
      servicioId: c.serviceId,
      profesionalId: hueco.profesionalId,
      fecha: hueco.dia,
      soloEseDia: true,
      soloInicioMin: minutosDeHHmm(hueco.hora),
      duracion: c.duracion,
      idioma: t.idioma,
      antelacionMin: 0,
      ignorarCitaId: c.id,
    });
    if (!r.ok) return error(r.motivo);
    const valido = r.huecos[0];
    if (!valido || valido.tramos[0].duracion !== c.duracion) {
      return error(
        `El hueco de las ${hueco.hora} con ${hueco.profesional} ya no está libre. Busca huecos de nuevo.`,
      );
    }
    const tr = valido.tramos[0];
    const propuesta: PropuestaNegocio = {
      ref: siguienteRefNegocio(t.ctx, 'p'),
      tipo: 'CAMBIO',
      turno: t.turno,
      expiraEn: this.expira(),
      clienteId: c.cliente.id,
      clienteNombre: c.cliente.nombre,
      cliente: c.cliente,
      citaId: c.id,
      cita: c.datos,
      cambio: {
        sedeId: c.sedeId,
        servicio: c.datos.servicio,
        sede: c.datos.sede,
        profesionalAnteriorId: c.profesionalId,
        duracion: c.duracion,
        nuevo: {
          dia: hueco.dia,
          hora: hueco.hora,
          inicio: tr.inicio.toISOString(),
          fin: tr.fin.toISOString(),
          profesionalId: valido.profesionalId,
          profesional: valido.profesional,
        },
      },
    };
    t.ctx.propuesta = propuesta;
    t.ctx.citaAMover = null;
    const hoy = diaEnZona(new Date(), r.zona);
    const despues = {
      fecha: fechaRelativa(hueco.dia, hoy, t.idioma),
      hora: hueco.hora,
      profesional: valido.profesional,
    };
    const antes = {
      fecha: c.datos.fecha,
      hora: c.datos.hora,
      profesional: c.datos.profesional,
    };
    const tarjeta: TarjetaCambio = {
      tipo: 'cambio',
      propuesta: propuesta.ref,
      cliente: c.cliente,
      servicio: c.datos.servicio,
      sede: c.datos.sede,
      antes,
      despues,
    };
    return {
      datos: {
        propuesta: propuesta.ref,
        cliente: c.cliente.nombre,
        servicio: c.datos.servicio,
        antes,
        despues,
        cambia_profesional: cambiaProfesional,
        nota: 'Enseñado en una tarjeta con el botón Confirmar. Nombra al cliente, pregunta si confirma el cambio y espera su respuesta: NO llames a confirmar en esta misma respuesta. Al moverla, Bookmy avisa al cliente.',
      },
      tarjetas: [tarjeta],
      resumen: `propuesta ${propuesta.ref}: mover la cita ${c.id} a ${hueco.dia} ${hueco.hora}${cambiaProfesional ? ` con el profesional ${valido.profesionalId}` : ''}`,
    };
  }

  /* ── Confirmar ────────────────────────────────────────────── */

  private async confirmar(
    args: Record<string, unknown>,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const ref = str(args.ref, 8) ?? str(args.propuesta, 8);
    const p = t.ctx.propuesta;
    if (!p || p.ref !== ref) {
      /* Ya se ejecutó en un mensaje anterior: no se repite. */
      const hecha = t.ctx.ultimaEjecutada;
      if (ref && hecha?.ref === ref) {
        return {
          datos: {
            ya_hecha: true,
            tipo: hecha.tipo,
            nota: 'Ya se hizo en un mensaje anterior y no se ha repetido. Díselo en una frase.',
          },
          tarjetas: [hecha.tarjeta],
          resumen: `confirmar ${ref}: ya estaba hecha, no se repite`,
        };
      }
      return error(
        'No hay ninguna propuesta pendiente con esa referencia.',
        `confirmar ${ref ?? '—'}: sin propuesta`,
      );
    }
    if (Date.parse(p.expiraEn) < Date.now()) {
      t.ctx.propuesta = null;
      return error(
        'La propuesta caducó. Vuelve a prepararla (con huecos nuevos si hace falta) antes de confirmar.',
        `confirmar ${p.ref}: caducada`,
      );
    }
    if (p.turno >= t.turno && t.confirmadaConBoton !== p.ref) {
      return error(
        'Antes de confirmar, enséñale la propuesta y espera a que diga que sí en su siguiente mensaje.',
        `confirmar ${p.ref}: bloqueado (mismo turno)`,
      );
    }
    if (t.enRevision && t.confirmadaConBoton !== p.ref) {
      return error(
        'Ahora no se puede confirmar: pregúntale si confirma la propuesta y espera su respuesta en un mensaje nuevo.',
        `confirmar ${p.ref}: bloqueado (revisión)`,
      );
    }
    /* Solo ejecuta el «sí» de quien escribe: el botón Confirmar o un «sí»
       claro escrito justo después de esta tarjeta. */
    if (t.confirmadaConBoton !== p.ref && t.siClaroPara !== p.ref) {
      return error(
        'No lo confirmes todavía: no ha dicho un sí claro a esta propuesta. Pregúntale si la confirma, o que pulse Confirmar. Si su tarjeta no salió en tu última respuesta, vuelve a prepararla para que la vea.',
        `confirmar ${p.ref}: bloqueado (sin un «sí» claro)`,
      );
    }

    /* La propuesta se gasta y se guarda ANTES de ejecutarla: aunque el
       turno se corte después, la misma referencia no vuelve a hacer nada.
       Si no se puede guardar, no se ejecuta. */
    t.ctx.propuesta = null;
    if (p.tipo === 'RESERVA' || p.tipo === 'CAMBIO') t.ctx.huecos = [];
    if (p.tipo === 'CANCELACION' || p.tipo === 'CAMBIO') {
      t.ctx.citas = t.ctx.citas.filter((c) => c.id !== p.citaId);
    }
    await t.guardarContexto();

    switch (p.tipo) {
      case 'RESERVA':
        return this.ejecutarReserva(p, t);
      case 'CANCELACION':
        return this.ejecutarCancelacion(p, t);
      case 'CAMBIO':
        return this.ejecutarCambio(p, t);
      case 'ALTA_CLIENTE':
        return this.ejecutarAlta(p, t);
      default:
        return error('No se pudo confirmar.');
    }
  }

  /**
   * Recuerda lo que se acaba de ejecutar: si llega otra vez su Confirmar,
   * se contesta que ya está hecho. Se guarda ya (best-effort).
   */
  private async recordarEjecutada(
    t: TurnoHerramientasNegocio,
    p: PropuestaNegocio,
    tarjeta: TarjetaNegocio,
  ): Promise<void> {
    t.ctx.ultimaEjecutada = {
      ref: p.ref,
      tipo: p.tipo,
      turno: t.turno,
      clienteNombre: p.clienteNombre,
      tarjeta,
    };
    await t
      .guardarContexto()
      .catch((e: unknown) =>
        this.logger.warn(
          `No se pudo guardar ya la propuesta ejecutada ${p.ref}: ${e instanceof Error ? e.message : String(e)}`,
        ),
      );
  }

  private async ejecutarReserva(
    p: PropuestaNegocio,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const r = p.reserva;
    const cliente = t.ctx.clientes.find((c) => c.id === p.clienteId);
    if (!r || !p.clienteId)
      return error('No se pudo reservar: la propuesta está incompleta.');
    /* El cliente, otra vez: de su cartera, por búsqueda exacta o dado de alta aquí. */
    const accesible = await this.acciones.clienteAccesible(t.sesion, {
      id: p.clienteId,
      deFuera: cliente?.deFuera ?? false,
      creadoAqui: cliente?.creadoAqui ?? false,
    });
    if (!accesible) {
      return error(
        'No se pudo reservar: ese cliente no es de tu negocio.',
        `reserva fallida: cliente ${p.clienteId} fuera del alcance`,
      );
    }
    const hecho = await this.acciones.reservar({
      sesion: t.sesion,
      conversacionId: t.conversacionId,
      propuesta: p,
    });
    if (!hecho.ok) {
      return error(
        `No se pudo reservar: ${hecho.motivo} Busca huecos de nuevo y ofrece otra hora.`,
        `reserva fallida: ${hecho.motivo}`,
      );
    }
    const precio = formatearPrecio(r.tramo.importe, r.tramo.moneda, t.idioma);
    const confirmada: TarjetaConfirmada = {
      tipo: 'confirmada',
      citas: [
        {
          id: hecho.citaId,
          servicio: r.tramo.servicio,
          profesional: r.tramo.profesional,
          hora: r.hora,
        },
      ],
      sede: r.sede,
      direccion: r.direccion,
      fecha: fechaLarga(r.dia, t.idioma),
      total: precio,
      pago: pagoEnElLocal(t.idioma),
      recordatorio: null,
      prueba: false,
      avisos: [],
      ...(p.cliente ? { cliente: p.cliente } : {}),
    };
    await this.recordarEjecutada(t, p, confirmada);
    const hoy = diaEnZona(
      new Date(),
      sedeDelAlcance(t.sesion.alcance, r.sedeId)?.zona ??
        zonaPrincipal(t.sesion),
    );
    return {
      datos: {
        ok: true,
        cliente: p.clienteNombre,
        servicio: r.tramo.servicio,
        profesional: r.tramo.profesional,
        cuando: `${fechaRelativa(r.dia, hoy, t.idioma)} ${t.idioma === 'en' ? 'at' : 'a las'} ${r.hora}`,
        sede: r.sede,
        total: precio,
        pago: 'en el local',
        nota: 'Reserva hecha a nombre del cliente. Díselo en una frase con el cliente, el día y la hora.',
      },
      tarjetas: [confirmada],
      resumen: `reserva ${hecho.citaId} para el cliente ${p.clienteId}`,
      citasCreadas: 1,
      ejecutada: { tipo: 'RESERVA', clienteNombre: p.clienteNombre },
    };
  }

  private async ejecutarCancelacion(
    p: PropuestaNegocio,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const hecho = await this.acciones.cancelar({
      sesion: t.sesion,
      conversacionId: t.conversacionId,
      propuesta: p,
    });
    if (!hecho.ok || !p.cita) {
      const motivo = hecho.ok ? 'No se pudo cancelar la cita.' : hecho.motivo;
      return error(
        `No se pudo cancelar: ${motivo}`,
        `cancelación fallida (cita ${p.citaId}): ${motivo}`,
      );
    }
    const cancelada: TarjetaCancelada = {
      tipo: 'cancelada',
      cita: {
        servicio: p.cita.servicio,
        sede: p.cita.sede,
        fecha: p.cita.fecha,
        hora: p.cita.hora,
      },
      prueba: false,
      ...(p.cliente ? { cliente: p.cliente } : {}),
    };
    await this.recordarEjecutada(t, p, cancelada);
    return {
      datos: {
        ok: true,
        cliente: p.clienteNombre,
        cancelada: p.cita,
        nota: 'Cita cancelada; Bookmy avisa al cliente. Díselo en una frase.',
      },
      tarjetas: [cancelada],
      resumen: `cita ${p.citaId} cancelada`,
      ejecutada: { tipo: 'CANCELACION', clienteNombre: p.clienteNombre },
    };
  }

  private async ejecutarCambio(
    p: PropuestaNegocio,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const hecho = await this.acciones.mover({
      sesion: t.sesion,
      conversacionId: t.conversacionId,
      propuesta: p,
    });
    const cambio = p.cambio;
    if (!hecho.ok || !cambio || !p.citaId) {
      const motivo = hecho.ok ? 'No se pudo mover la cita.' : hecho.motivo;
      return error(
        `No se pudo mover: ${motivo} Busca huecos de nuevo con su cita_ref.`,
        `cambio fallido (cita ${p.citaId}): ${motivo}`,
      );
    }
    const n = cambio.nuevo;
    const cambiada: TarjetaCambiada = {
      tipo: 'cambiada',
      citaId: p.citaId,
      cliente: p.cliente,
      servicio: cambio.servicio,
      sede: cambio.sede,
      fecha: fechaLarga(n.dia, t.idioma),
      hora: n.hora,
      profesional: n.profesional,
    };
    await this.recordarEjecutada(t, p, cambiada);
    const hoy = diaEnZona(
      new Date(),
      sedeDelAlcance(t.sesion.alcance, cambio.sedeId)?.zona ??
        zonaPrincipal(t.sesion),
    );
    return {
      datos: {
        ok: true,
        cliente: p.clienteNombre,
        servicio: cambio.servicio,
        ahora: {
          cuando: `${fechaRelativa(n.dia, hoy, t.idioma)} ${t.idioma === 'en' ? 'at' : 'a las'} ${n.hora}`,
          profesional: n.profesional,
        },
        nota: 'Cita movida; Bookmy avisa al cliente. Díselo en una frase con el nuevo día y la nueva hora.',
      },
      tarjetas: [cambiada],
      resumen: `cita ${p.citaId} movida a ${n.dia} ${n.hora}${n.profesionalId !== cambio.profesionalAnteriorId ? ` con el profesional ${n.profesionalId}` : ''}`,
      ejecutada: { tipo: 'CAMBIO', clienteNombre: p.clienteNombre },
    };
  }

  private async ejecutarAlta(
    p: PropuestaNegocio,
    t: TurnoHerramientasNegocio,
  ): Promise<ResultadoNegocio> {
    const alta = p.alta;
    const hecho = await this.acciones.darDeAlta({
      sesion: t.sesion,
      conversacionId: t.conversacionId,
      propuesta: p,
    });
    if (!hecho.ok || !alta) {
      const motivo = hecho.ok
        ? 'No se pudo dar de alta al cliente.'
        : hecho.motivo;
      return error(
        `No se pudo dar de alta: ${motivo}`,
        `alta fallida: ${motivo}`,
      );
    }
    if (hecho.existente) {
      /* Alguien lo creó entre medias: no se crea otro, se usa ese. */
      const ya = hecho.existente;
      const enCartera = await this.acciones.clienteAccesible(t.sesion, {
        id: ya.id,
        deFuera: false,
        creadoAqui: false,
      });
      const c = recordarCliente(t.ctx, {
        id: ya.id,
        nombre: ya.nombre || alta.nombre,
        contacto: contactoEnmascarado(ya.telefono, ya.email),
        deFuera: !enCartera,
        creadoAqui: false,
      });
      t.ctx.clienteFoco = c.id;
      const tarjeta: TarjetaClientes = {
        tipo: 'clientes',
        titulo: tituloClientes(t.idioma),
        clientes: [
          {
            ref: c.ref,
            id: c.id,
            nombre: c.nombre,
            contacto: c.contacto,
            visitas: null,
            deFuera: c.deFuera,
          },
        ],
      };
      return {
        datos: {
          ya_existia: true,
          cliente: { ref: c.ref, nombre: c.nombre, contacto: c.contacto },
          nota: 'No se ha creado nada: ya había un cliente con ese email o ese teléfono. Díselo y sigue con él (queda en foco).',
        },
        tarjetas: [tarjeta],
        resumen: `alta: ya existía el cliente ${c.id}, no se crea otro`,
        yaExistia: true,
      };
    }
    const c = recordarCliente(t.ctx, {
      id: hecho.clienteId,
      nombre: alta.nombre,
      contacto: contactoEnmascarado(alta.telefono, alta.email),
      deFuera: false,
      creadoAqui: true,
    });
    t.ctx.clienteFoco = c.id;
    const enTarjeta: ClienteEnTarjeta = {
      id: c.id,
      nombre: c.nombre,
      contacto: c.contacto,
    };
    const creado: TarjetaClienteCreado = {
      tipo: 'cliente_creado',
      cliente: enTarjeta,
      texto: textoClienteCreado(t.idioma),
    };
    await this.recordarEjecutada(
      t,
      { ...p, clienteId: c.id, cliente: enTarjeta },
      creado,
    );
    return {
      datos: {
        ok: true,
        cliente: { ref: c.ref, nombre: c.nombre, contacto: c.contacto },
        nota: 'Cliente dado de alta y en foco. Díselo en una frase y pregunta qué le reserva. No hables de contraseñas: entrará con «¿Olvidaste tu contraseña?».',
      },
      tarjetas: [creado],
      resumen: `cliente ${c.id} dado de alta`,
      ejecutada: { tipo: 'ALTA_CLIENTE', clienteNombre: c.nombre },
    };
  }
}
