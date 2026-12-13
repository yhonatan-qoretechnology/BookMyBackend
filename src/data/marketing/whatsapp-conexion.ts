/**
 * WhatsApp propio de cada negocio.
 *
 * El negocio conecta SU número para que las campañas salgan con su nombre y
 * no con el de Bookmy. Dos proveedores:
 *   · TWILIO: su Account SID, su Auth Token y su número de WhatsApp en Twilio.
 *   · META:   la API oficial de WhatsApp Business (Cloud API): el ID del
 *             número de teléfono y un token de acceso permanente.
 *
 * Antes de guardar se comprueba con el proveedor que las credenciales valen.
 * Se guardan cifradas (AES-256-GCM) con CREDENTIALS_KEY; si no está, la clave
 * se deriva de JWT_SECRET_KEY (cambiarla obliga a reconectar los números).
 *
 * Si el negocio no conecta nada, se sigue usando el número de Bookmy
 * (TWILIO_WHATSAPP_FROM), como hasta ahora.
 */
import { BadRequestException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { Twilio } from 'twilio';

export type ProveedorWhatsapp = 'TWILIO' | 'META';

export interface CredencialesTwilio {
  accountSid: string;
  authToken: string;
}
export interface CredencialesMeta {
  phoneNumberId: string;
  accessToken: string;
}
export type Credenciales = CredencialesTwilio | CredencialesMeta;

/** Lo que necesita el envío de una campaña: mandar un mensaje con imágenes. */
export interface EmisorWhatsapp {
  enviar(telefono: string, texto: string, mediaUrl: string[]): Promise<void>;
}

const META_API = 'https://graph.facebook.com/v21.0';

/* ── Cifrado ─────────────────────────────────────────────── */

function clave(secreto: string): Buffer {
  return createHash('sha256').update(`bookmy-whatsapp:${secreto}`).digest();
}

export function cifrar(datos: Credenciales, secreto: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', clave(secreto), iv);
  const cuerpo = Buffer.concat([c.update(JSON.stringify(datos), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), cuerpo.toString('base64')].join('.');
}

export function descifrar<T extends Credenciales>(texto: string, secreto: string): T {
  const [v, iv, tag, cuerpo] = texto.split('.');
  if (v !== 'v1' || !iv || !tag || !cuerpo) throw new Error('Credenciales con formato desconocido');
  const d = createDecipheriv('aes-256-gcm', clave(secreto), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  const json = Buffer.concat([d.update(Buffer.from(cuerpo, 'base64')), d.final()]).toString('utf8');
  return JSON.parse(json) as T;
}

/* ── Número ──────────────────────────────────────────────── */

/** "+34 600 11 22 33" → "+34600112233". Exige el prefijo del país. */
export function numeroE164(numero: string): string {
  const limpio = (numero || '').replace(/[\s().-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(limpio)) {
    throw new BadRequestException('Escribe el número con el prefijo del país, por ejemplo +34600112233.');
  }
  return limpio;
}

/* ── Verificación con el proveedor ───────────────────────── */

export async function verificarTwilio(cred: CredencialesTwilio, numero: string): Promise<void> {
  const cliente = new Twilio(cred.accountSid, cred.authToken);
  try {
    await cliente.api.v2010.accounts(cred.accountSid).fetch();
  } catch {
    throw new BadRequestException('Twilio no acepta ese Account SID o ese Auth Token.');
  }
  /* El número tiene que ser de esa cuenta (los de prueba del sandbox no salen aquí) */
  const propios = await cliente.incomingPhoneNumbers.list({ phoneNumber: numero, limit: 1 }).catch(() => []);
  if (propios.length === 0) {
    throw new BadRequestException(`El número ${numero} no está en esa cuenta de Twilio.`);
  }
}

/** Devuelve el número que muestra Meta para ese ID. */
export async function verificarMeta(cred: CredencialesMeta): Promise<string> {
  const r = await fetch(
    `${META_API}/${encodeURIComponent(cred.phoneNumberId)}?fields=display_phone_number,verified_name`,
    { headers: { Authorization: `Bearer ${cred.accessToken}` } },
  ).catch(() => null);
  if (!r || !r.ok) {
    throw new BadRequestException('Meta no acepta ese ID de número o ese token de acceso.');
  }
  const j = (await r.json()) as { display_phone_number?: string };
  if (!j.display_phone_number) throw new BadRequestException('Meta no devolvió el número de ese ID.');
  return numeroE164(`+${j.display_phone_number.replace(/\D/g, '')}`);
}

/* ── Envío ───────────────────────────────────────────────── */

export function emisorTwilio(cred: CredencialesTwilio, numero: string): EmisorWhatsapp {
  const cliente = new Twilio(cred.accountSid, cred.authToken);
  return {
    async enviar(telefono, texto, mediaUrl) {
      await cliente.messages.create({
        from: `whatsapp:${numero}`,
        to: `whatsapp:${telefono}`,
        body: texto,
        ...(mediaUrl.length && { mediaUrl }),
      });
    },
  };
}

export function emisorMeta(cred: CredencialesMeta): EmisorWhatsapp {
  const post = async (cuerpo: Record<string, unknown>) => {
    const r = await fetch(`${META_API}/${encodeURIComponent(cred.phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cred.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...cuerpo }),
    });
    if (!r.ok) {
      const j = (await r.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(j?.error?.message || `Meta respondió ${r.status}`);
    }
  };
  return {
    async enviar(telefono, texto, mediaUrl) {
      const to = telefono.replace(/\D/g, '');
      /* Meta manda cada imagen como un mensaje aparte, antes del texto */
      for (const link of mediaUrl) await post({ to, type: 'image', image: { link } });
      await post({ to, type: 'text', text: { body: texto, preview_url: true } });
    },
  };
}
