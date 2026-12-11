import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { SftpStorageService } from './sftp-storage.service';

/**
 * Almacén de archivos que NO se publican.
 *
 * Las fotos, logos y tickets van al espacio web (SftpStorageService) y se
 * abren con su URL. Un contrato o una factura no pueden: aquí se guardan
 * en una carpeta sin URL y solo se leen a través del API, que comprueba
 * sesión, empresa y plan antes de entregar nada.
 *
 *  · Con SFTP: en SFTP_PRIVATE_ROOT_PATH, una carpeta del mismo servidor
 *    que tiene que estar FUERA de la raíz web. Si no está puesta, no se
 *    guarda nada: es preferible un 503 claro a publicar un contrato o a
 *    dejarlo en un disco que el despliegue borra.
 *  · En local (STORAGE_MODE=local o sin SFTP): en PRIVATE_STORAGE_DIR, por
 *    defecto ./privado. A propósito NO es ./uploads, que main.ts sirve
 *    como estático.
 */
@Injectable()
export class AlmacenPrivadoService {
  private readonly logger = new Logger(AlmacenPrivadoService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly sftp: SftpStorageService,
  ) {}

  private dirLocal() {
    const dir = (this.config.get<string>('PRIVATE_STORAGE_DIR') ?? '').trim();
    return path.resolve(process.cwd(), dir || 'privado');
  }

  /** Ruta absoluta en local, sin dejar salir de la carpeta privada. */
  private rutaLocal(relativa: string) {
    const base = this.dirLocal();
    const destino = path.resolve(base, relativa);
    if (destino !== base && !destino.startsWith(base + path.sep)) {
      throw new Error('Ruta privada inválida');
    }
    return destino;
  }

  private usaSftp() {
    if (!this.sftp.isEnabled()) return false;
    if (!this.sftp.getPrivateRootPath()) {
      this.logger.error(
        'SFTP está configurado pero falta SFTP_PRIVATE_ROOT_PATH: el almacén privado no puede guardar ni leer.',
      );
      throw new ServiceUnavailableException(
        'El almacén de documentos no está configurado todavía. Avisa a soporte.',
      );
    }
    return true;
  }

  /** Mueve un archivo local (el temporal de multer) al almacén. */
  async guardar(localPath: string, relativa: string): Promise<void> {
    try {
      if (this.usaSftp()) {
        await this.sftp.uploadPrivateFile(localPath, relativa);
        return;
      }
      const destino = this.rutaLocal(relativa);
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.copyFileSync(localPath, destino);
    } finally {
      fs.unlink(localPath, () => undefined);
    }
  }

  /** Contenido del archivo, o null si ya no existe en el almacén. */
  async leer(relativa: string): Promise<Buffer | null> {
    if (this.usaSftp()) return this.sftp.downloadPrivateFile(relativa);
    const origen = this.rutaLocal(relativa);
    if (!fs.existsSync(origen)) return null;
    return fs.promises.readFile(origen);
  }

  async borrar(relativa: string): Promise<void> {
    if (this.usaSftp()) {
      await this.sftp.deletePrivateFile(relativa);
      return;
    }
    const origen = this.rutaLocal(relativa);
    if (fs.existsSync(origen)) fs.unlinkSync(origen);
  }
}
