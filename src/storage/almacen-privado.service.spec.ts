import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AlmacenPrivadoService } from './almacen-privado.service';

describe('AlmacenPrivadoService', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'almacen-'));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  const config = (extra: Record<string, string> = {}) =>
    ({ get: (k: string) => ({ PRIVATE_STORAGE_DIR: path.join(dir, 'privado'), ...extra })[k] }) as any;
  const temporal = (contenido: string) => {
    const ruta = path.join(dir, `tmp-${Math.random().toString(36).slice(2)}`);
    fs.writeFileSync(ruta, contenido);
    return ruta;
  };

  describe('en local', () => {
    const sftp = { isEnabled: () => false } as any;
    const almacen = new AlmacenPrivadoService(config(), sftp);

    it('guarda, lee y borra, y se lleva el temporal', async () => {
      const tmp = temporal('contrato');
      await almacen.guardar(tmp, 'contabilidad/empresa-7/2026/a.pdf');
      await new Promise((r) => setTimeout(r, 20));
      expect(fs.existsSync(tmp)).toBe(false);
      expect((await almacen.leer('contabilidad/empresa-7/2026/a.pdf'))?.toString()).toBe('contrato');

      await almacen.borrar('contabilidad/empresa-7/2026/a.pdf');
      expect(await almacen.leer('contabilidad/empresa-7/2026/a.pdf')).toBeNull();
    });

    it('no deja salir de la carpeta privada', async () => {
      fs.writeFileSync(path.join(dir, 'secreto.txt'), 'fuera');
      await expect(almacen.leer('../secreto.txt')).rejects.toThrow('Ruta privada inválida');
      await expect(almacen.guardar(temporal('x'), '../../fuera.pdf')).rejects.toThrow('Ruta privada inválida');
    });
  });

  describe('con SFTP', () => {
    it('sin carpeta privada configurada, se niega en vez de publicar', async () => {
      const sftp = { isEnabled: () => true, getPrivateRootPath: () => '' } as any;
      const almacen = new AlmacenPrivadoService(config(), sftp);
      const tmp = temporal('x');
      await expect(almacen.guardar(tmp, 'contabilidad/a.pdf')).rejects.toThrow('no está configurado');
      await expect(almacen.leer('contabilidad/a.pdf')).rejects.toThrow('no está configurado');
    });

    it('con ella, todo va a la carpeta privada del SFTP', async () => {
      const llamadas: string[] = [];
      const sftp = {
        isEnabled: () => true,
        getPrivateRootPath: () => '/home/u/privado',
        uploadPrivateFile: async (_l: string, r: string) => void llamadas.push(`sube ${r}`),
        downloadPrivateFile: async (r: string) => (llamadas.push(`lee ${r}`), Buffer.from('ok')),
        deletePrivateFile: async (r: string) => void llamadas.push(`borra ${r}`),
      } as any;
      const almacen = new AlmacenPrivadoService(config(), sftp);
      await almacen.guardar(temporal('x'), 'contabilidad/a.pdf');
      expect((await almacen.leer('contabilidad/a.pdf'))?.toString()).toBe('ok');
      await almacen.borrar('contabilidad/a.pdf');
      expect(llamadas).toEqual(['sube contabilidad/a.pdf', 'lee contabilidad/a.pdf', 'borra contabilidad/a.pdf']);
      expect(fs.existsSync(path.join(dir, 'privado', 'contabilidad', 'a.pdf'))).toBe(false);
    });
  });
});
