import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

/*
 * Qué se puede guardar en el centro documental y cómo se comprueba.
 *
 * Ni la extensión ni el `mimetype` valen como prueba: los dos los pone
 * quien sube el archivo. Aquí se miran los primeros bytes, se exige que la
 * extensión corresponda a lo que el archivo es de verdad, y el tipo MIME
 * con el que se descargará lo decide esta tabla, no el cliente.
 *
 * Es más amplio que storage/archivo-seguro.ts (imágenes, PDF, Word, audio)
 * porque la contabilidad vive de hojas de cálculo, XML de factura
 * electrónica y los ZIP que entrega la DIAN; y puede serlo porque estos
 * archivos no se publican: salen siempre como descarga, con sesión.
 */

type Familia = 'pdf' | 'imagen' | 'ole' | 'zip' | 'xml' | 'texto';

/** Extensiones admitidas, la familia a la que deben pertenecer y su MIME. */
const EXTENSIONES: Record<string, { familia: Familia; mime: string }> = {
  '.pdf': { familia: 'pdf', mime: 'application/pdf' },
  '.jpg': { familia: 'imagen', mime: 'image/jpeg' },
  '.jpeg': { familia: 'imagen', mime: 'image/jpeg' },
  '.png': { familia: 'imagen', mime: 'image/png' },
  '.webp': { familia: 'imagen', mime: 'image/webp' },
  '.doc': { familia: 'ole', mime: 'application/msword' },
  '.xls': { familia: 'ole', mime: 'application/vnd.ms-excel' },
  '.docx': {
    familia: 'zip',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.xlsx': {
    familia: 'zip',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  '.zip': { familia: 'zip', mime: 'application/zip' },
  '.xml': { familia: 'xml', mime: 'application/xml' },
  '.csv': { familia: 'texto', mime: 'text/csv' },
  '.txt': { familia: 'texto', mime: 'text/plain' },
};

export const EXTENSIONES_DOCUMENTO = Object.keys(EXTENSIONES);

const NO_PERMITIDO =
  'Tipo de archivo no permitido. Se aceptan PDF, imágenes, Word, Excel, CSV, XML, TXT y ZIP.';

/** La familia por contenido, o null si no es ninguna de las admitidas. */
export function familiaPorContenido(muestra: Buffer): Familia | null {
  if (muestra.length === 0) return null;
  const t = muestra.subarray(0, 16).toString('latin1');

  if (t.startsWith('%PDF-')) return 'pdf';
  if (muestra[0] === 0xff && muestra[1] === 0xd8 && muestra[2] === 0xff) return 'imagen';
  if (t.startsWith('\x89PNG\r\n\x1a\n')) return 'imagen';
  if (t.startsWith('RIFF') && t.slice(8, 12) === 'WEBP') return 'imagen';
  if (muestra.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex'))) return 'ole';
  if (t.startsWith('PK\x03\x04')) return 'zip';

  /* Lo que queda solo puede ser texto. Un byte nulo delata un binario
     (un ejecutable, por ejemplo) con la extensión cambiada. UTF-16 también
     lleva nulos y se rechaza: los CSV y XML contables llegan en UTF-8 o
     Latin-1. */
  if (muestra.includes(0)) return null;

  let texto = muestra.toString('utf8');
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  return texto.trimStart().startsWith('<') ? 'xml' : 'texto';
}

export interface ArchivoIdentificado {
  /** Extensión en minúsculas, con punto. */
  extension: string;
  /** MIME con el que se servirá: lo decide el servidor. */
  mime: string;
}

/**
 * Lanza 400 si el archivo no es de un tipo admitido o si su extensión no
 * corresponde a su contenido. Devuelve la extensión y el MIME de confianza.
 */
export function identificarDocumento(
  rutaLocal: string,
  nombreOriginal: string,
): ArchivoIdentificado {
  const extension = path.extname(nombreOriginal).toLowerCase();
  const esperado = EXTENSIONES[extension];
  if (!esperado) throw new BadRequestException(NO_PERMITIDO);

  const muestra = Buffer.alloc(4096);
  const fd = fs.openSync(rutaLocal, 'r');
  let leidos: number;
  try {
    leidos = fs.readSync(fd, muestra, 0, muestra.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (leidos === 0) throw new BadRequestException('El archivo está vacío.');

  const real = familiaPorContenido(muestra.subarray(0, leidos));
  if (!real) throw new BadRequestException(NO_PERMITIDO);

  /* Un .txt o .csv puede empezar por «<» sin ser XML; lo contrario no:
     un .xml que no empieza por «<» no es XML. */
  const coincide =
    real === esperado.familia || (esperado.familia === 'texto' && real === 'xml');
  if (!coincide) {
    throw new BadRequestException(
      'La extensión del archivo no corresponde a su contenido.',
    );
  }
  return { extension, mime: esperado.mime };
}

/**
 * multer entrega el nombre original como Latin-1 aunque el navegador lo
 * mande en UTF-8: «Contrato añadido.pdf» llega como «Contrato aÃ±adido.pdf».
 * Se deshace solo si el resultado es UTF-8 válido; si no, se deja como vino.
 */
export function nombreOriginalLegible(original: string): string {
  const reinterpretado = Buffer.from(original, 'latin1').toString('utf8');
  const nombre = reinterpretado.includes('\ufffd') ? original : reinterpretado;
  /* Sin rutas ni caracteres de control: es lo que verá quien descargue. */
  return (
    path
      .basename(nombre.replace(/\\/g, '/'))
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 200) || 'documento'
  );
}

/** Etiquetas limpias: sin espacios sobrantes, en minúsculas y sin repetir. */
export function normalizarEtiquetas(valor: unknown): string[] {
  const lista = Array.isArray(valor)
    ? valor
    : typeof valor === 'string'
      ? valor.split(',')
      : [];
  const limpias = lista
    .map((e) => String(e).trim().toLowerCase())
    .filter((e) => e.length > 0);
  return [...new Set(limpias)];
}

/**
 * Cabecera Content-Disposition para descargar con el nombre original,
 * también cuando lleva acentos o eñes (RFC 6266): un nombre ASCII de
 * respaldo y el real en `filename*`.
 */
export function contentDisposition(nombre: string): string {
  const ascii = nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`;
}
