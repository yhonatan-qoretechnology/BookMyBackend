import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AsistenteBookmyConfig } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { EstadoAsistente } from '../asistente-bookmy.tipos';
import {
  DIAS_RETENCION_MAXIMO,
  DIAS_RETENCION_MINIMO,
} from '../dto/config-asistente.dto';

/**
 * Botones de arranque si el panel no tiene ninguno. De varios sectores:
 * Bookmy no es solo de belleza. La fila de la migración trae los suyos;
 * se cambian desde el panel.
 */
export const SUGERENCIAS_POR_DEFECTO = [
  'Busca una barbería cerca',
  'Busco veterinario para mi perro',
  '¿Cuándo es mi próxima cita?',
  'Repite mi último servicio',
];

/**
 * Cada persona lo activa desde la app (Ajustes o el propio chat).
 * Pon `true` si prefieres que venga encendido para todos.
 */
export const ACTIVO_POR_DEFECTO = false;

export interface ProveedorConfigurado {
  nombre: 'anthropic' | 'openai' | null;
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
    const modelo =
      nombre === 'anthropic'
        ? this.configService.get<string>('ANTHROPIC_MODEL') ?? 'claude-sonnet-5'
        : nombre === 'openai'
          ? this.configService.get<string>('OPENAI_MODEL') ?? 'gpt-4o-mini'
          : null;
    return { nombre, modelo, claveConfigurada };
  }

  /** Modelo de esta funcionalidad: el del panel, la variable propia o el del proveedor. */
  modeloElegido(config: AsistenteBookmyConfig): string | undefined {
    return config.modelo?.trim() || this.configService.get<string>('ASISTENTE_BOOKMY_MODEL') || undefined;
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

  async estadoPara(userId: number): Promise<EstadoAsistente> {
    const [config, activo] = await Promise.all([this.obtener(), this.preferencia(userId)]);
    const proveedor = this.proveedor();
    const motivo = !config.activo ? 'apagado' : !proveedor.claveConfigurada ? 'sin_proveedor' : null;
    return {
      disponible: motivo === null,
      activo,
      ...textosDe(config),
      motivo,
    };
  }

  /**
   * Lo que ve quien no es cliente ni superadmin (negocios, sedes,
   * empleados): el asistente no es para ellos. No lee su preferencia.
   */
  async estadoSoloClientes(): Promise<EstadoAsistente> {
    const config = await this.obtener();
    return {
      disponible: false,
      activo: false,
      ...textosDe(config),
      motivo: 'solo_clientes',
    };
  }
}

/** Nombre, saludo y botones de arranque (máximo 4) que enseña la app. */
function textosDe(config: AsistenteBookmyConfig) {
  return {
    nombre: config.nombre,
    saludo: config.saludo,
    sugerencias: (config.sugerencias?.length
      ? config.sugerencias
      : SUGERENCIAS_POR_DEFECTO
    ).slice(0, 4),
  };
}
