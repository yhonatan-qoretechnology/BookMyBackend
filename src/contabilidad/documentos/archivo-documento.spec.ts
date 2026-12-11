import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  contentDisposition,
  familiaPorContenido,
  identificarDocumento,
  nombreOriginalLegible,
  normalizarEtiquetas,
} from './archivo-documento';

describe('archivo-documento', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doc-spec-'));
  const escribir = (nombre: string, contenido: Buffer | string) => {
    const ruta = path.join(dir, nombre);
    fs.writeFileSync(ruta, contenido);
    return ruta;
  };
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  const PDF = Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj', 'latin1');
  const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const ZIP = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(30)]);
  const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(60), Buffer.from('PE')]);

  describe('familiaPorContenido', () => {
    it('reconoce cada familia por sus primeros bytes', () => {
      expect(familiaPorContenido(PDF)).toBe('pdf');
      expect(familiaPorContenido(PNG)).toBe('imagen');
      expect(familiaPorContenido(ZIP)).toBe('zip');
      expect(familiaPorContenido(Buffer.from('d0cf11e0a1b11ae10000', 'hex'))).toBe('ole');
      expect(familiaPorContenido(Buffer.from('<?xml version="1.0"?><Invoice/>'))).toBe('xml');
      expect(familiaPorContenido(Buffer.from('\ufeff  <fe:Invoice/>'))).toBe('xml');
      expect(familiaPorContenido(Buffer.from('fecha;concepto;importe\n'))).toBe('texto');
    });

    it('no da por texto un binario', () => {
      expect(familiaPorContenido(EXE)).toBeNull();
      expect(familiaPorContenido(Buffer.alloc(0))).toBeNull();
    });
  });

  describe('identificarDocumento', () => {
    it('devuelve la extensión y el MIME que decide el servidor', () => {
      expect(identificarDocumento(escribir('a.pdf', PDF), 'Contrato.PDF')).toEqual({
        extension: '.pdf',
        mime: 'application/pdf',
      });
      expect(identificarDocumento(escribir('b', ZIP), 'libro.xlsx').mime).toContain('spreadsheetml');
      expect(identificarDocumento(escribir('c', 'a;b\n1;2\n'), 'extracto.csv').mime).toBe('text/csv');
    });

    it('rechaza una extensión que no corresponde al contenido', () => {
      expect(() => identificarDocumento(escribir('d', EXE), 'factura.pdf')).toThrow();
      expect(() => identificarDocumento(escribir('e', PDF), 'factura.png')).toThrow(
        'La extensión del archivo no corresponde a su contenido.',
      );
      expect(() => identificarDocumento(escribir('f', 'hola'), 'factura.xml')).toThrow();
    });

    it('rechaza extensiones fuera de la lista y archivos vacíos', () => {
      expect(() => identificarDocumento(escribir('g', '<html></html>'), 'pagina.html')).toThrow();
      expect(() => identificarDocumento(escribir('h', EXE), 'instalar.exe')).toThrow();
      expect(() => identificarDocumento(escribir('i', ''), 'vacio.txt')).toThrow('El archivo está vacío.');
    });

    it('acepta un .txt que empieza por «<»', () => {
      expect(identificarDocumento(escribir('j', '<- nota'), 'nota.txt').mime).toBe('text/plain');
    });
  });

  describe('nombreOriginalLegible', () => {
    it('deshace el Latin-1 con el que multer entrega los nombres', () => {
      const comoLlega = Buffer.from('Contrato añadido.pdf', 'utf8').toString('latin1');
      expect(nombreOriginalLegible(comoLlega)).toBe('Contrato añadido.pdf');
    });

    it('deja igual un nombre que ya era legible y quita las rutas', () => {
      expect(nombreOriginalLegible('factura.pdf')).toBe('factura.pdf');
      expect(nombreOriginalLegible('C:\\papeles\\..\\factura.pdf')).toBe('factura.pdf');
      expect(nombreOriginalLegible('../../etc/passwd')).toBe('passwd');
      expect(nombreOriginalLegible('')).toBe('documento');
    });
  });

  describe('normalizarEtiquetas', () => {
    it('acepta lista o texto con comas, y limpia', () => {
      expect(normalizarEtiquetas(' Alquiler, 2026 ,,alquiler')).toEqual(['alquiler', '2026']);
      expect(normalizarEtiquetas(['IVA', ' iva ', ''])).toEqual(['iva']);
      expect(normalizarEtiquetas(undefined)).toEqual([]);
    });
  });

  describe('contentDisposition', () => {
    it('lleva un nombre ASCII de respaldo y el real codificado', () => {
      expect(contentDisposition('Nómina "enero".pdf')).toBe(
        `attachment; filename="Nomina _enero_.pdf"; filename*=UTF-8''N%C3%B3mina%20%22enero%22.pdf`,
      );
    });
  });
});
