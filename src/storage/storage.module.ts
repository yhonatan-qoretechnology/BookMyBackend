import { Global, Module } from '@nestjs/common';
import { AlmacenPrivadoService } from './almacen-privado.service';
import { SftpStorageService } from './sftp-storage.service';

@Global()
@Module({
  providers: [SftpStorageService, AlmacenPrivadoService],
  exports: [SftpStorageService, AlmacenPrivadoService],
})
export class StorageModule {}
