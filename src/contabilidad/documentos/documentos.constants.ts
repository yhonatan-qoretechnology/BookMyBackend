import * as os from 'os';
import * as path from 'path';

/** Tope por archivo. main.ts corta cualquier multipart por encima de 25 MB. */
export const DOCUMENTO_MAX_BYTES = 20 * 1024 * 1024;

/** Espacio del centro documental por empresa (papelera incluida). */
export const DOCUMENTOS_CUOTA_BYTES = 5 * 1024 * 1024 * 1024;

/**
 * Donde multer deja el archivo mientras se valida. Fuera de ./uploads a
 * propósito: esa carpeta se sirve como estático, y un contrato no puede
 * pasar por ahí ni un segundo.
 */
export const DOCUMENTO_TEMP_DIR = path.join(os.tmpdir(), 'bookmy-contabilidad');

/** Carpeta del almacén privado donde viven los documentos. */
export const DOCUMENTOS_DIR = 'contabilidad';

/** Días hacia delante que cuentan como «vence pronto». */
export const DIAS_VENCE_PRONTO = 30;

/** Máximo de etiquetas por documento y largo de cada una. */
export const MAX_ETIQUETAS = 10;
export const MAX_LARGO_ETIQUETA = 30;
