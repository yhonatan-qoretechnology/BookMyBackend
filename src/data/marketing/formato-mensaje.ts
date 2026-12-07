/* ============================================================
   Formato del mensaje de las campañas
   ------------------------------------------------------------
   El panel guarda el mensaje como TEXTO con las marcas de WhatsApp
   (que WhatsApp ya entiende tal cual) y unas pocas más:

     *negrita*   _cursiva_   ~tachado~
     # Título            (una línea)
     - punto             (lista con viñetas)
     1. punto            (lista numerada)
     > cita
     [texto](https://…)  enlace

   Para el correo se convierte a HTML aquí, en el servidor: primero
   se escapa TODO el texto y después se aplican las marcas, así que
   del mensaje no puede salir ninguna etiqueta que no sea de esta
   lista (no hace falta un sanitizador de HTML).
   Para WhatsApp: el título pasa a negrita y el enlace a «texto: url».
============================================================ */

const escapar = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const ENLACE_MD = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]{1,500})\)/g;
const URL_SUELTA = /\bhttps?:\/\/[^\s<]{1,500}/g;

/** Negrita, cursiva, tachado y enlaces sobre UNA línea ya escapada. */
function enLinea(lineaEscapada: string, estiloEnlace: string): string {
  const guardados: string[] = [];
  const guardar = (html: string) => `\u0000${guardados.push(html) - 1}\u0000`;
  let s = lineaEscapada.replace(ENLACE_MD, (_m, texto: string, url: string) =>
    guardar(`<a href="${url}" style="${estiloEnlace}">${texto}</a>`),
  );
  s = s.replace(URL_SUELTA, (url) => guardar(`<a href="${url}" style="${estiloEnlace}">${url}</a>`));
  s = s
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, '$1<strong>$2</strong>')
    .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w~])~(?=\S)([^~\n]*?\S)~(?!\w)/g, '$1<s>$2</s>');
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => guardados[Number(i)]);
}

type Bloque =
  | { tipo: 'p'; lineas: string[] }
  | { tipo: 'h'; texto: string }
  | { tipo: 'ul' | 'ol'; items: string[] }
  | { tipo: 'cita'; lineas: string[] };

function bloques(texto: string): Bloque[] {
  const out: Bloque[] = [];
  for (const cruda of texto.replace(/\r\n?/g, '\n').split('\n')) {
    const linea = cruda.trimEnd();
    const ult = out[out.length - 1];
    if (!linea.trim()) { out.push({ tipo: 'p', lineas: [] }); continue; }
    let m: RegExpMatchArray | null;
    if ((m = linea.match(/^#{1,3}\s+(.*)$/))) out.push({ tipo: 'h', texto: m[1] });
    else if ((m = linea.match(/^\s*[-•]\s+(.*)$/))) {
      if (ult?.tipo === 'ul') ult.items.push(m[1]); else out.push({ tipo: 'ul', items: [m[1]] });
    } else if ((m = linea.match(/^\s*\d+[.)]\s+(.*)$/))) {
      if (ult?.tipo === 'ol') ult.items.push(m[1]); else out.push({ tipo: 'ol', items: [m[1]] });
    } else if ((m = linea.match(/^>\s?(.*)$/))) {
      if (ult?.tipo === 'cita') ult.lineas.push(m[1]); else out.push({ tipo: 'cita', lineas: [m[1]] });
    } else if (ult?.tipo === 'p' && ult.lineas.length) ult.lineas.push(linea);
    else out.push({ tipo: 'p', lineas: [linea] });
  }
  return out.filter((b) => b.tipo !== 'p' || b.lineas.length > 0);
}

/** HTML seguro del cuerpo del correo (con estilos en línea para los clientes de correo). */
export function mensajeAHtmlCorreo(texto: string): string {
  const enlace = 'color:#0a7b56;font-weight:700;';
  const linea = (s: string) => enLinea(escapar(s), enlace);
  return bloques(texto)
    .map((b) => {
      switch (b.tipo) {
        case 'h':
          return `<h2 style="margin:4px 0 12px;font-size:18px;line-height:1.35;color:#101a24;">${linea(b.texto)}</h2>`;
        case 'ul':
        case 'ol':
          return `<${b.tipo} style="margin:0 0 14px;padding-left:22px;">${b.items
            .map((i) => `<li style="margin:0 0 6px;">${linea(i)}</li>`)
            .join('')}</${b.tipo}>`;
        case 'cita':
          return `<blockquote style="margin:0 0 14px;padding:8px 14px;border-left:3px solid #12b981;background:#f2f9f6;color:#334155;">${b.lineas
            .map(linea)
            .join('<br>')}</blockquote>`;
        default:
          return `<p style="margin:0 0 14px;">${b.lineas.map(linea).join('<br>')}</p>`;
      }
    })
    .join('');
}

/** El texto para WhatsApp: sus marcas se quedan; título y enlaces se adaptan. */
export function mensajeAWhatsapp(texto: string): string {
  return texto
    .replace(/\r\n?/g, '\n')
    .replace(/^#{1,3}\s+(.*)$/gm, (_m, t: string) => `*${t.replace(/\*/g, '')}*`)
    .replace(ENLACE_MD, (_m, t: string, url: string) => `${t}: ${url}`);
}

/** Texto plano (para listas y resúmenes). */
export function mensajePlano(texto: string): string {
  return texto
    .replace(ENLACE_MD, '$1')
    .replace(/^#{1,3}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/[*_~]/g, '');
}
