import { Role } from '@prisma/client';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DOCUMENTOS_CUOTA_BYTES } from './documentos.constants';
import { DocumentosService } from './documentos.service';

/** Prisma de mentira: lo justo que usa el servicio, en memoria. */
function prismaFalso() {
  const filas: any[] = [];
  let siguiente = 1;
  const encaja = (f: any, where: any = {}) =>
    Object.entries(where).every(([k, v]) =>
      v !== null && typeof v === 'object' && 'not' in (v as object)
        ? f[k] !== (v as any).not
        : f[k] === v,
    );
  return {
    filas,
    empresa: { findUnique: async ({ where }: any) => (where.id === 99 ? null : { id: where.id }) },
    documentoContable: {
      findUnique: async ({ where }: any) => filas.find((f) => f.id === where.id) ?? null,
      findFirst: async ({ where }: any) => filas.find((f) => encaja(f, where)) ?? null,
      aggregate: async ({ where }: any) => ({
        _sum: { tamano: filas.filter((f) => encaja(f, where)).reduce((s, f) => s + f.tamano, 0) },
      }),
      create: async ({ data }: any) => {
        const fila = { id: siguiente++, eliminadoEn: null, ...data };
        filas.push(fila);
        return fila;
      },
      update: async ({ where, data }: any) =>
        Object.assign(filas.find((f) => f.id === where.id), data),
      delete: async ({ where }: any) => filas.splice(filas.findIndex((f) => f.id === where.id), 1)[0],
    },
  };
}

/** Almacén de mentira: recuerda qué rutas tiene. */
function almacenFalso() {
  const archivos = new Map<string, Buffer>();
  return {
    archivos,
    guardar: async (local: string, ruta: string) => {
      archivos.set(ruta, fs.readFileSync(local));
      fs.unlinkSync(local);
    },
    leer: async (ruta: string) => archivos.get(ruta) ?? null,
    borrar: async (ruta: string) => void archivos.delete(ruta),
  };
}

describe('DocumentosService', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doc-servicio-'));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  let n = 0;
  /** Un archivo como lo deja multer: en disco, con nombre al azar. */
  const subido = (nombre: string, contenido: string | Buffer, size?: number) => {
    const ruta = path.join(dir, `tmp-${n++}`);
    fs.writeFileSync(ruta, contenido);
    return { path: ruta, originalname: nombre, size: size ?? fs.statSync(ruta).size } as Express.Multer.File;
  };
  const pdf = (texto: string) => `%PDF-1.7\n${texto}`;

  const dueno = { userId: 1, email: 'd@x.es', role: Role.COMPANY_ADMIN, empresaId: 7 };
  const otroDueno = { userId: 2, email: 'o@x.es', role: Role.COMPANY_ADMIN, empresaId: 8 };
  const adminSede = { userId: 3, email: 's@x.es', role: Role.BRANCH_ADMIN, empresaId: 7, sedeId: 1 };
  const superadmin = { userId: 9, email: 'sa@x.es', role: Role.SUPER_ADMIN, empresaId: null };

  const montar = () => {
    const prisma = prismaFalso();
    const almacen = almacenFalso();
    return { prisma, almacen, servicio: new DocumentosService(prisma as any, almacen as any) };
  };

  describe('resolverEmpresa', () => {
    const { servicio } = montar();
    it('el dueño trabaja sobre su empresa, pida la que pida', () => {
      expect(servicio.resolverEmpresa(dueno, 8)).toBe(7);
    });
    it('el superadmin tiene que decir cuál', () => {
      expect(servicio.resolverEmpresa(superadmin, 8)).toBe(8);
      expect(() => servicio.resolverEmpresa(superadmin)).toThrow('empresaId');
    });
    it('un administrador de sede no entra', () => {
      expect(() => servicio.resolverEmpresa(adminSede)).toThrow('dueño');
    });
  });

  describe('subir', () => {
    it('guarda el archivo en el almacén y la ficha en la empresa del dueño', async () => {
      const { servicio, prisma, almacen } = montar();
      const archivo = subido('Contrato.pdf', pdf('uno'));
      await servicio.subir(dueno, archivo, { titulo: 'Contrato', etiquetas: ['Local'], notas: '  ', empresaId: 8 });

      const [fila] = prisma.filas;
      expect(fila.empresaId).toBe(7);
      expect(fila.mimeType).toBe('application/pdf');
      expect(fila.etiquetas).toEqual(['local']);
      expect(fila.notas).toBeNull();
      expect(fila.subidoPorId).toBe(1);
      expect(fila.archivoRuta.startsWith('contabilidad/empresa-7/')).toBe(true);
      expect(fila.archivoRuta.endsWith('.pdf')).toBe(true);
      expect(almacen.archivos.has(fila.archivoRuta)).toBe(true);
      expect(fs.existsSync(archivo.path)).toBe(false);
    });

    it('no guarda dos veces el mismo archivo, pero sí en otra empresa', async () => {
      const { servicio, prisma } = montar();
      await servicio.subir(dueno, subido('a.pdf', pdf('igual')), { titulo: 'Original' });
      await expect(
        servicio.subir(dueno, subido('copia.pdf', pdf('igual')), { titulo: 'Copia' }),
      ).rejects.toThrow('ya está guardado como «Original»');
      await servicio.subir(otroDueno, subido('a.pdf', pdf('igual')), { titulo: 'El de otra empresa' });
      expect(prisma.filas.length).toBe(2);
    });

    it('rechaza un tipo no permitido sin dejar nada a medias', async () => {
      const { servicio, prisma, almacen } = montar();
      const archivo = subido('truco.pdf', 'MZ\u0000\u0000esto no es un PDF');
      await expect(servicio.subir(dueno, archivo, { titulo: 'X' })).rejects.toThrow();
      expect(prisma.filas.length).toBe(0);
      expect(almacen.archivos.size).toBe(0);
      await new Promise((r) => setTimeout(r, 20));
      expect(fs.existsSync(archivo.path)).toBe(false);
    });

    it('corta al llegar a la cuota', async () => {
      const { servicio } = montar();
      const enorme = subido('grande.pdf', pdf('x'), DOCUMENTOS_CUOTA_BYTES + 1);
      await expect(servicio.subir(dueno, enorme, { titulo: 'X' })).rejects.toThrow('No queda espacio');
    });

    it('si falla la base, retira el archivo del almacén', async () => {
      const { servicio, prisma, almacen } = montar();
      prisma.documentoContable.create = async () => {
        throw new Error('base caída');
      };
      await expect(
        servicio.subir(dueno, subido('a.pdf', pdf('z')), { titulo: 'X' }),
      ).rejects.toThrow('base caída');
      expect(almacen.archivos.size).toBe(0);
    });

    it('el superadmin no puede subir a una empresa que no existe', async () => {
      const { servicio } = montar();
      await expect(
        servicio.subir(superadmin, subido('a.pdf', pdf('q')), { titulo: 'X', empresaId: 99 }),
      ).rejects.toThrow('La empresa no existe');
    });
  });

  describe('acceso entre empresas', () => {
    it('otra empresa recibe el mismo 404 que si no existiera', async () => {
      const { servicio } = montar();
      const doc = await servicio.subir(dueno, subido('a.pdf', pdf('priv')), { titulo: 'Privado' });
      await expect(servicio.archivo(doc.id, otroDueno)).rejects.toThrow('Documento no encontrado');
      await expect(servicio.actualizar(doc.id, otroDueno, { titulo: 'mío' })).rejects.toThrow('Documento no encontrado');
      await expect(servicio.aPapelera(doc.id, otroDueno)).rejects.toThrow('Documento no encontrado');
      await expect(servicio.archivo(doc.id, adminSede)).rejects.toThrow('Documento no encontrado');
      await expect(servicio.archivo(12345, dueno)).rejects.toThrow('Documento no encontrado');
    });

    it('el dueño y el superadmin sí lo descargan, con su nombre original', async () => {
      const { servicio } = montar();
      const doc = await servicio.subir(dueno, subido('Nómina.pdf', pdf('n')), { titulo: 'Nómina' });
      const mio = await servicio.archivo(doc.id, dueno);
      expect(mio.contenido.toString()).toBe(pdf('n'));
      expect(mio.mime).toBe('application/pdf');
      expect((await servicio.archivo(doc.id, superadmin)).nombre).toBe(mio.nombre);
    });
  });

  describe('papelera', () => {
    it('borrar para siempre exige pasar antes por la papelera', async () => {
      const { servicio, prisma, almacen } = montar();
      const doc = await servicio.subir(dueno, subido('a.pdf', pdf('p')), { titulo: 'A' });
      await expect(servicio.eliminarDefinitivo(doc.id, dueno)).rejects.toThrow('papelera');

      await servicio.aPapelera(doc.id, dueno);
      expect(prisma.filas[0].eliminadoEn).not.toBeNull();
      expect(almacen.archivos.size).toBe(1);
      await expect(servicio.actualizar(doc.id, dueno, { titulo: 'B' })).rejects.toThrow('papelera');

      await servicio.eliminarDefinitivo(doc.id, dueno);
      expect(prisma.filas.length).toBe(0);
      expect(almacen.archivos.size).toBe(0);
    });

    it('recuperar devuelve el documento a la lista', async () => {
      const { servicio, prisma } = montar();
      const doc = await servicio.subir(dueno, subido('a.pdf', pdf('r')), { titulo: 'A' });
      await servicio.aPapelera(doc.id, dueno);
      await servicio.restaurar(doc.id, dueno);
      expect(prisma.filas[0].eliminadoEn).toBeNull();
    });

    it('no recupera un archivo que se volvió a subir mientras tanto', async () => {
      const { servicio } = montar();
      const viejo = await servicio.subir(dueno, subido('a.pdf', pdf('dup')), { titulo: 'Viejo' });
      await servicio.aPapelera(viejo.id, dueno);
      await servicio.subir(dueno, subido('a.pdf', pdf('dup')), { titulo: 'Nuevo' });
      await expect(servicio.restaurar(viejo.id, dueno)).rejects.toThrow('ya está guardado como «Nuevo»');
    });
  });

  it('avisa si el archivo ya no está en el almacén', async () => {
    const { servicio, almacen } = montar();
    const doc = await servicio.subir(dueno, subido('a.pdf', pdf('h')), { titulo: 'A' });
    almacen.archivos.clear();
    await expect(servicio.archivo(doc.id, dueno)).rejects.toThrow('No se encuentra el archivo');
  });
});
