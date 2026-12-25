import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AsistenteBookmyConfig } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { EstadoAsistente } from '../asistente-bookmy.tipos';
import {
  DIAS_RETENCION_MAXIMO,
  DIAS_RETENCION_MINIMO,
  TOPE_NEGOCIO_DIA_MAXIMO,
  TOPE_NEGOCIO_DIA_MINIMO,
} from '../dto/config-asistente.dto';
import { Idioma, idiomaDe } from '../logica/formato';

/**
 * Botones de arranque si el panel no tiene ninguno. De varios sectores:
 * Bookmy no es solo de belleza. La fila de la migración trae estos
 * mismos; se cambian desde el panel.
 */
export const SUGERENCIAS_POR_DEFECTO = [
  'Busca una barbería cerca',
  'Busco veterinario para mi perro',
  '¿Cuándo es mi próxima cita?',
  'Repite mi último servicio',
];

/** El saludo de fábrica (el @default de schema.prisma y de la migración). */
export const SALUDO_POR_DEFECTO =
  '¡Hola! Soy tu Asistente Bookmy. Dime qué quieres reservar y te busco hueco.';

/**
 * Los textos de fábrica en inglés, para las cuentas en inglés. Solo se
 * traduce un texto que sigue siendo exactamente el de fábrica; lo que el
 * panel haya cambiado llega tal cual se guardó. Incluye los de la primera
 * versión de la migración (bases de desarrollo creadas con ella).
 */
const TEXTOS_DE_FABRICA_EN: Record<string, string> = {
  [SALUDO_POR_DEFECTO]:
    "Hi! I'm your Bookmy Assistant. Tell me what you'd like to book and I'll find you a slot.",
  '¡Hola! Soy tu Asistente Bookmy. Dime qué te apetece hacerte y te busco hueco.':
    "Hi! I'm your Bookmy Assistant. Tell me what you'd like to book and I'll find you a slot.",
  'Busca una barbería cerca': 'Find a barber shop near me',
  'Busco veterinario para mi perro': 'I need a vet for my dog',
  '¿Cuándo es mi próxima cita?': 'When is my next appointment?',
  'Repite mi último servicio': 'Book my last service again',
  'Quiero hacerme las uñas': 'I want to get my nails done',
  'Busca un corte de pelo cerca': 'Find a haircut near me',
};

/** Un texto del panel en el idioma de la cuenta (ver TEXTOS_DE_FABRICA_EN). */
export function textoEnIdioma(texto: string, idioma: Idioma): string {
  return idioma === 'en'
    ? (TEXTOS_DE_FABRICA_EN[texto.trim()] ?? texto)
    : texto;
}

/**
 * Idioma de la cuenta (user_data.idioma), para los textos que salen antes
 * de tener el perfil del chat (403, 429, estado). Si no se puede leer,
 * español.
 */
export async function idiomaDeCuenta(
  prisma: PrismaService,
  userId: number,
): Promise<Idioma> {
  try {
    const usuario = await prisma.users.findUnique({
      where: { id: userId },
      select: { UserData: { select: { idioma: true } } },
    });
    return idiomaDe(usuario?.UserData?.idioma);
  } catch {
    return 'es';
  }
}

/**
 * Cada persona lo activa desde la app (Ajustes o el propio chat).
 * Pon `true` si prefieres que venga encendido para todos.
 */
export const ACTIVO_POR_DEFECTO = false;

/**
 * El asistente del panel viene encendido para los negocios con Pro o
 * Platino (el @default de schema.prisma y de la migración).
 */
export const ACTIVO_NEGOCIOS_POR_DEFECTO = true;

/** Mensajes por negocio y día en el panel (el @default de schema.prisma y de la migración). */
export const TOPE_NEGOCIO_DIA_POR_DEFECTO = 300;

/**
 * Modelo de OpenAI del asistente (app y panel) cuando nadie elige otro: ni
 * el campo Modelo del panel ni ASISTENTE_BOOKMY_MODEL. Decisión del
 * 23/12/2026: gpt-6-luna. OpenAI apaga gpt-4o-mini y gpt-4.1-mini el
 * 14/01/2027, y en las pruebas en vivo gpt-6-luna acertó más y costó menos.
 * No sigue a OPENAI_MODEL: esa variable es del asistente de voz.
 */
export const MODELO_OPENAI_POR_DEFECTO = 'gpt-6-luna';

export interface ProveedorConfigurado {
  nombre: 'anthropic' | 'openai' | null;
  /**
   * El modelo que usa el asistente si el panel no elige ninguno:
   * ASISTENTE_BOOKMY_MODEL y, si no está, el del proveedor
   * (ANTHROPIC_MODEL / OPENAI_MODEL o su valor por defecto).
   */
  modelo: string | null;
  claveConfigurada: boolean;
}

/**
 * Configuración global del asistente (fila única) y la preferencia de
 * cada usuario. La fila se lee mucho (cada mensaje) y cambia poco: se
 * guarda 30 s en memoria y se invalida al editarla.
 */
@Injectable()
export class AsistenteConfigService {
  private cache: { valor: AsistenteBookmyConfig; en: number } | null = null;
  private static readonly TTL_MS = 30_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  async obtener(): Promise<AsistenteBookmyConfig> {
    if (this.cache && Date.now() - this.cache.en < AsistenteConfigService.TTL_MS) {
      return this.cache.valor;
    }
    /* La migración ya inserta la fila; el upsert cubre una base creada
       con `prisma db push` o restaurada sin ella. */
    const valor = await this.prisma.asistenteBookmyConfig.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1, sugerencias: SUGERENCIAS_POR_DEFECTO },
    });
    this.cache = { valor, en: Date.now() };
    return valor;
  }

  async actualizar(datos: Partial<Omit<AsistenteBookmyConfig, 'id' | 'updatedAt'>>): Promise<AsistenteBookmyConfig> {
    /* Lo valida el DTO, pero también aquí: con menos de 7 días el cron de
       las 4:00 borraría conversaciones de ayer. */
    const dias = datos.diasRetencion;
    if (
      dias !== undefined &&
      (!Number.isInteger(dias) ||
        dias < DIAS_RETENCION_MINIMO ||
        dias > DIAS_RETENCION_MAXIMO)
    ) {
      throw new BadRequestException(
        `diasRetencion: de ${DIAS_RETENCION_MINIMO} a ${DIAS_RETENCION_MAXIMO} días.`,
      );
    }
    /* También el tope por negocio: con 0 ningún negocio podría escribir. */
    const tope = datos.topeNegocioDia;
    if (
      tope !== undefined &&
      (!Number.isInteger(tope) ||
        tope < TOPE_NEGOCIO_DIA_MINIMO ||
        tope > TOPE_NEGOCIO_DIA_MAXIMO)
    ) {
      throw new BadRequestException(
        `topeNegocioDia: de ${TOPE_NEGOCIO_DIA_MINIMO} a ${TOPE_NEGOCIO_DIA_MAXIMO} mensajes.`,
      );
    }
    await this.obtener();
    /* El modelo se guarda sin espacios alrededor; vacío = null (el del proveedor). */
    if (typeof datos.modelo === 'string') {
      datos = { ...datos, modelo: datos.modelo.trim() || null };
    }
    const valor = await this.prisma.asistenteBookmyConfig.update({ where: { id: 1 }, data: datos });
    this.cache = { valor, en: Date.now() };
    return valor;
  }

  /**
   * Mismo criterio que AssistantService.resolveProvider(): manda
   * LLM_PROVIDER y, si no está, el proveedor que tenga clave.
   */
  proveedor(): ProveedorConfigurado {
    const elegido = (this.configService.get<string>('LLM_PROVIDER') ?? '').toLowerCase();
    const claveAnthropic = !!this.configService.get<string>('ANTHROPIC_API_KEY');
    const claveOpenAi = !!this.configService.get<string>('OPENAI_API_KEY');

    let nombre: ProveedorConfigurado['nombre'] = null;
    if (elegido === 'anthropic' || elegido === 'openai') nombre = elegido;
    else if (claveOpenAi) nombre = 'openai';
    else if (claveAnthropic) nombre = 'anthropic';

    const claveConfigurada = nombre === 'anthropic' ? claveAnthropic : nombre === 'openai' ? claveOpenAi : false;
    /* Mismo orden que modeloElegido() cuando el panel no elige: así el
       panel enseña el modelo que de verdad se usa. */
    const delProveedor =
      nombre === 'anthropic'
        ? this.configService.get<string>('ANTHROPIC_MODEL') ?? 'claude-sonnet-5'
        : nombre === 'openai'
          ? MODELO_OPENAI_POR_DEFECTO
          : null;
    const modelo = nombre ? (this.modeloPropio() ?? delProveedor) : null;
    return { nombre, modelo, claveConfigurada };
  }

  /** ASISTENTE_BOOKMY_MODEL, sin espacios; vacío = no está. */
  private modeloPropio(): string | undefined {
    return (
      this.configService.get<string>('ASISTENTE_BOOKMY_MODEL')?.trim() ||
      undefined
    );
  }

  /**
   * Modelo de esta funcionalidad: el del panel, la variable propia y, con
   * OpenAI, gpt-6-luna. Con Anthropic, el de su proveedor (undefined).
   */
  modeloElegido(config: AsistenteBookmyConfig): string | undefined {
    return (
      config.modelo?.trim() ||
      this.modeloPropio() ||
      (this.proveedor().nombre === 'openai'
        ? MODELO_OPENAI_POR_DEFECTO
        : undefined)
    );
  }

  async preferencia(userId: number): Promise<boolean> {
    const fila = await this.prisma.asistentePreferencia.findUnique({ where: { userId } });
    return fila?.activo ?? ACTIVO_POR_DEFECTO;
  }

  async guardarPreferencia(userId: number, activo: boolean): Promise<void> {
    await this.prisma.asistentePreferencia.upsert({
      where: { userId },
      update: { activo },
      create: { userId, activo },
    });
  }

  async estadoPara(
    userId: number,
    idioma: Idioma = 'es',
  ): Promise<EstadoAsistente> {
    const [config, activo] = await Promise.all([this.obtener(), this.preferencia(userId)]);
    const proveedor = this.proveedor();
    const motivo = !config.activo ? 'apagado' : !proveedor.claveConfigurada ? 'sin_proveedor' : null;
    return {
      disponible: motivo === null,
      activo,
      ...textosDe(config, idioma),
      motivo,
    };
  }

  /**
   * Lo que ve en la app quien no es cliente (negocios, sedes, empleados
   * y el superadmin): el asistente de la app no es para ellos. No lee su
   * preferencia.
   */
  async estadoSoloClientes(idioma: Idioma = 'es'): Promise<EstadoAsistente> {
    const config = await this.obtener();
    return {
      disponible: false,
      activo: false,
      ...textosDe(config, idioma),
      motivo: 'solo_clientes',
    };
  }
}

/**
 * Nombre, saludo y botones de arranque (máximo 4) que enseña la app. A una
 * cuenta en inglés, los textos de fábrica le llegan en inglés.
 */
function textosDe(config: AsistenteBookmyConfig, idioma: Idioma) {
  return {
    nombre: config.nombre,
    saludo: textoEnIdioma(config.saludo, idioma),
    sugerencias: (config.sugerencias?.length
      ? config.sugerencias
      : SUGERENCIAS_POR_DEFECTO
    )
      .slice(0, 4)
      .map((t) => textoEnIdioma(t, idioma)),
  };
}
