import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { asegurarArchivoSeguro } from './archivo-seguro';

@Injectable()
export class SftpStorageService {
  private enabledCache: boolean | null = null;

  constructor(private readonly configService: ConfigService) {}

  isEnabled() {
    if (this.enabledCache !== null) {
      return this.enabledCache;
    }
    /* STORAGE_MODE=local guarda en ./uploads aunque esten puestas las
       SFTP_*: el .env de desarrollo apunta al espacio web de produccion, y
       una subida de prueba no tiene por que acabar alli. */
    if (this.configService.get<string>('STORAGE_MODE') === 'local') {
      this.enabledCache = false;
      return this.enabledCache;
    }
    const host = this.configService.get<string>('SFTP_HOST');
    const username = this.configService.get<string>('SFTP_USER');
    const password = this.configService.get<string>('SFTP_PASSWORD');
    const remoteRoot = this.configService.get<string>('SFTP_REMOTE_ROOT_PATH');
    const publicBase = this.configService.get<string>(
      'UPLOADS_PUBLIC_BASE_URL',
    );
    this.enabledCache = Boolean(
      host && username && password && remoteRoot && publicBase,
    );
    return this.enabledCache;
  }

  private async createClient() {
    try {
      const mod: any = await import('ssh2-sftp-client');
      const Client = mod?.default ?? mod;
      return new Client();
    } catch (error) {
      throw new Error(
        'Dependencia ssh2-sftp-client no instalada. Ejecuta: npm i ssh2-sftp-client',
      );
    }
  }

  private getPublicBaseUrl() {
    return (this.configService.get<string>('UPLOADS_PUBLIC_BASE_URL') ?? '')
      .trim()
      .replace(/\/+$/g, '');
  }

  /*
   * Base publica de antes de la mudanza de dominio, si esta puesta.
   *
   * Las URLs de las fotos se guardan enteras en la base de datos, asi que el
   * dia que UPLOADS_PUBLIC_BASE_URL cambie (de bookmy.es a cdn.bookmy.es) las
   * ya guardadas seguiran llevando la base vieja. Esta variable existe para
   * poder reconocerlas y borrar su fichero; para subir no se usa nunca.
   */
  private getPreviousPublicBaseUrl() {
    return (
      this.configService.get<string>('UPLOADS_PUBLIC_BASE_URL_ANTERIOR') ?? ''
    )
      .trim()
      .replace(/\/+$/g, '');
  }

  private getRemoteRootPath() {
    return (this.configService.get<string>('SFTP_REMOTE_ROOT_PATH') ?? '')
      .trim()
      .replace(/\/+$/g, '');
  }

  private joinPosix(...parts: string[]) {
    return parts
      .filter((p) => p !== undefined && p !== null)
      .map((p) => p.replace(/\\/g, '/'))
      .join('/')
      .replace(/\/+/g, '/');
  }

  private sanitizeRelativePath(p: string) {
    const normalized = p.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.includes('..')) {
      throw new Error('Remote path inválido');
    }
    return normalized;
  }

  private getRemotePathFromRelative(relativePath: string) {
    const root = this.getRemoteRootPath();
    const rel = this.sanitizeRelativePath(relativePath);
    if (!root) {
      throw new Error('SFTP_REMOTE_ROOT_PATH no configurado');
    }
    return this.joinPosix(root, rel);
  }

  private getPublicUrlFromRelative(relativePath: string) {
    const base = this.getPublicBaseUrl();
    const rel = this.sanitizeRelativePath(relativePath);
    if (!base) {
      throw new Error('UPLOADS_PUBLIC_BASE_URL no configurado');
    }
    return `${base}/${rel}`;
  }

  private getSftpConfig() {
    const host = this.configService.get<string>('SFTP_HOST');
    const port = Number(this.configService.get<string>('SFTP_PORT') ?? '22');
    const username = this.configService.get<string>('SFTP_USER');
    const password = this.configService.get<string>('SFTP_PASSWORD');

    const sanitizedUsername = username?.replace(/^SFTP_USER=/, '').trim();
    const sanitizedPassword = password
      ?.trim()
      .replace(/^"|"$/g, '')
      .replace(/^'|'$/g, '');

    //console.log('[SFTP] Host:', host);
    //console.log('[SFTP] User:', username);
    //console.log('[SFTP] Password raw:', JSON.stringify(password));
    //console.log('[SFTP] Password length:', password?.length);

    if (!host || !sanitizedUsername) {
      throw new Error('Credenciales SFTP incompletas');
    }

    // Intentar primero con contraseña
    if (sanitizedPassword) {
      return {
        host,
        port,
        username: sanitizedUsername,
        password: sanitizedPassword,
        readyTimeout: 5000,
        retries: 1,
        retry_factor: 1,
        retry_minTimeout: 1000,
      };
    }

    throw new Error('SFTP_PASSWORD no configurada');
  }

  async uploadLocalFile(params: {
    localPath: string;
    remoteRelativePath: string;
    deleteLocalAfter?: boolean;
  }) {
    if (!this.isEnabled()) {
      throw new Error('SFTP no está configurado en variables de entorno');
    }

    const deleteLocalAfter = params.deleteLocalAfter ?? true;
    const remoteRelativePath = this.sanitizeRelativePath(
      params.remoteRelativePath,
    );
    const remoteFullPath = this.getRemotePathFromRelative(remoteRelativePath);
    const remoteDir = path.posix.dirname(remoteFullPath);

    try {
      asegurarArchivoSeguro(params.localPath, remoteRelativePath);
    } catch (error) {
      fs.unlink(params.localPath, () => undefined);
      throw error;
    }

    const client = await this.createClient();
    try {
      await client.connect(this.getSftpConfig());
      await client.mkdir(remoteDir, true);
      await client.put(params.localPath, remoteFullPath);
    } finally {
      try {
        await client.end();
      } catch {
        // ignore
      }
    }

    if (deleteLocalAfter) {
      try {
        if (fs.existsSync(params.localPath)) {
          fs.unlinkSync(params.localPath);
        }
      } catch {
        // ignore
      }
    }

    return {
      relativePath: remoteRelativePath,
      publicUrl: this.getPublicUrlFromRelative(remoteRelativePath),
    };
  }

  async deleteByPublicUrl(publicUrl: string) {
    if (!publicUrl) return;

    const normalizedUrl = publicUrl.trim();

    /* Se admite la base de hoy y la de antes de la mudanza, porque una foto
       subida antes del cambio de dominio tiene guardada la base vieja y, si no
       se reconociera, el borrado se iria de puntillas sin borrar nada y el
       fichero se quedaria en el espacio web para siempre.

       La mas larga primero: si una base es prefijo de la otra, la mas
       especifica es la que da la ruta relativa correcta. Mientras
       UPLOADS_PUBLIC_BASE_URL_ANTERIOR no este puesta, esta lista tiene un
       solo elemento y el comportamiento es el de siempre. */
    const bases = [this.getPublicBaseUrl(), this.getPreviousPublicBaseUrl()]
      .filter((candidate) => Boolean(candidate))
      .sort((a, b) => b.length - a.length);

    const base = bases.find((candidate) => normalizedUrl.startsWith(candidate));
    if (!base) return;

    const rel = normalizedUrl
      .slice(base.length)
      .replace(/^\/+/, '')
      .replace(/\?.*$/, '');

    if (!rel) return;

    await this.deleteByRelativePath(rel);
  }

  async deleteByRelativePath(relativePath: string) {
    const rel = this.sanitizeRelativePath(relativePath);
    const remoteFullPath = this.getRemotePathFromRelative(rel);

    const client = await this.createClient();
    try {
      await client.connect(this.getSftpConfig());
      const exists = await client.exists(remoteFullPath);
      if (exists) {
        await client.delete(remoteFullPath);
      }
    } finally {
      try {
        await client.end();
      } catch {
        // ignore
      }
    }
  }

  /* ── Almacén privado ──────────────────────────────────────
     Todo lo de arriba publica en el espacio web: cualquiera con la URL lo
     abre. Los papeles de contabilidad no pueden vivir ahí, así que van a
     otra carpeta del mismo servidor, FUERA de la raíz web
     (SFTP_PRIVATE_ROOT_PATH), y solo salen por el API con sesión. Lo usa
     AlmacenPrivadoService; nadie más debería llamar a esto. */

  /** Carpeta privada del SFTP, o '' si no está configurada. */
  getPrivateRootPath() {
    return (this.configService.get<string>('SFTP_PRIVATE_ROOT_PATH') ?? '')
      .trim()
      .replace(/\/+$/g, '');
  }

  private getPrivatePath(relativePath: string) {
    const root = this.getPrivateRootPath();
    if (!root) {
      throw new Error('SFTP_PRIVATE_ROOT_PATH no configurado');
    }
    return this.joinPosix(root, this.sanitizeRelativePath(relativePath));
  }

  /** Sube un archivo local a la carpeta privada. No devuelve URL: no la hay. */
  async uploadPrivateFile(localPath: string, relativePath: string) {
    const remoteFullPath = this.getPrivatePath(relativePath);
    const client = await this.createClient();
    try {
      await client.connect(this.getSftpConfig());
      await client.mkdir(path.posix.dirname(remoteFullPath), true);
      await client.put(localPath, remoteFullPath);
    } finally {
      try {
        await client.end();
      } catch {
        // ignore
      }
    }
  }

  /** Lee un archivo de la carpeta privada. null si ya no está. */
  async downloadPrivateFile(relativePath: string): Promise<Buffer | null> {
    const remoteFullPath = this.getPrivatePath(relativePath);
    const client = await this.createClient();
    try {
      await client.connect(this.getSftpConfig());
      if (!(await client.exists(remoteFullPath))) return null;
      return (await client.get(remoteFullPath)) as Buffer;
    } finally {
      try {
        await client.end();
      } catch {
        // ignore
      }
    }
  }

  async deletePrivateFile(relativePath: string) {
    const remoteFullPath = this.getPrivatePath(relativePath);
    const client = await this.createClient();
    try {
      await client.connect(this.getSftpConfig());
      if (await client.exists(remoteFullPath)) {
        await client.delete(remoteFullPath);
      }
    } finally {
      try {
        await client.end();
      } catch {
        // ignore
      }
    }
  }
}
