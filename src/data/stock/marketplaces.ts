/**
 * Tiendas online (Amazon, eBay) a las que el negocio manda su stock.
 *
 * Cada negocio conecta SU cuenta de vendedor con una app propia de
 * desarrollador (client id + secret) y un refresh token autorizado para su
 * cuenta. Se guardan cifrados; con ellos se pide un access token en cada
 * sincronización y se actualiza la cantidad de cada SKU:
 *
 *  - eBay:   Sell Inventory API → bulk_update_price_quantity (25 por llamada)
 *  - Amazon: Selling Partner API → Listings Items PATCH, atributo
 *            fulfillment_availability (uno por SKU)
 *
 * La cantidad que se manda es la suma del stock de todas las sedes.
 */

export type Plataforma = 'AMAZON' | 'EBAY';

export interface CredencialesMarketplace {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export interface LineaStock {
  sku: string;
  cantidad: number;
}

export interface ResultadoSync {
  enviados: number;
  fallidos: { sku: string; error: string }[];
}

/* ── Marketplaces conocidos ─────────────────────────────── */

/** Marketplaces de Amazon → región de la SP-API */
export const MERCADOS_AMAZON: Record<string, { nombre: string; region: 'eu' | 'na' | 'fe' }> = {
  A1RKKUPIHCS9HS: { nombre: 'Amazon.es', region: 'eu' },
  A1PA6795UKMFR9: { nombre: 'Amazon.de', region: 'eu' },
  A13V1IB3VIYZZH: { nombre: 'Amazon.fr', region: 'eu' },
  APJ6JRA9NG5V4: { nombre: 'Amazon.it', region: 'eu' },
  A1F83G8C2ARO7P: { nombre: 'Amazon.co.uk', region: 'eu' },
  ATVPDKIKX0DER: { nombre: 'Amazon.com (EE. UU.)', region: 'na' },
  A1AM78C64UM0Y8: { nombre: 'Amazon.com.mx', region: 'na' },
  A2Q3Y263D00KWC: { nombre: 'Amazon.com.br', region: 'na' },
  A2EUQ1WTGCTBG2: { nombre: 'Amazon.ca', region: 'na' },
};

export const MERCADOS_EBAY: Record<string, string> = {
  EBAY_ES: 'eBay.es',
  EBAY_DE: 'eBay.de',
  EBAY_FR: 'eBay.fr',
  EBAY_IT: 'eBay.it',
  EBAY_GB: 'eBay.co.uk',
  EBAY_US: 'eBay.com (EE. UU.)',
};

const HOST_SP_API = {
  eu: 'https://sellingpartnerapi-eu.amazon.com',
  na: 'https://sellingpartnerapi-na.amazon.com',
  fe: 'https://sellingpartnerapi-fe.amazon.com',
};

const ESPERA_MS = 20_000;

async function pedir(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ESPERA_MS) });
}

/** Mensaje legible de una respuesta de error de Amazon o eBay. */
async function errorDe(res: Response): Promise<string> {
  const texto = await res.text().catch(() => '');
  try {
    const j = JSON.parse(texto) as {
      error_description?: string;
      errors?: { message?: string; longMessage?: string }[];
      issues?: { message?: string }[];
      message?: string;
    };
    return (
      j.error_description ||
      j.errors?.[0]?.longMessage ||
      j.errors?.[0]?.message ||
      j.issues?.[0]?.message ||
      j.message ||
      `HTTP ${res.status}`
    );
  } catch {
    return texto.slice(0, 200) || `HTTP ${res.status}`;
  }
}

/* ── Tokens ─────────────────────────────────────────────── */

async function tokenAmazon(cred: CredencialesMarketplace): Promise<string> {
  const res = await pedir('https://api.amazon.com/auth/o2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: cred.refreshToken,
      client_id: cred.clientId,
      client_secret: cred.clientSecret,
    }),
  });
  if (!res.ok) throw new Error(`Amazon rechazó las credenciales: ${await errorDe(res)}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

async function tokenEbay(cred: CredencialesMarketplace): Promise<string> {
  const basic = Buffer.from(`${cred.clientId}:${cred.clientSecret}`).toString('base64');
  const res = await pedir('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: cred.refreshToken,
      scope: 'https://api.ebay.com/oauth/api_scope/sell.inventory',
    }),
  });
  if (!res.ok) throw new Error(`eBay rechazó las credenciales: ${await errorDe(res)}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

/** Comprueba las credenciales pidiendo un access token. */
export async function verificarCuenta(
  plataforma: Plataforma,
  cred: CredencialesMarketplace,
): Promise<void> {
  if (plataforma === 'AMAZON') await tokenAmazon(cred);
  else await tokenEbay(cred);
}

/* ── Envío de stock ─────────────────────────────────────── */

async function syncEbay(
  cred: CredencialesMarketplace,
  mercado: string,
  lineas: LineaStock[],
): Promise<ResultadoSync> {
  const token = await tokenEbay(cred);
  const r: ResultadoSync = { enviados: 0, fallidos: [] };
  for (let i = 0; i < lineas.length; i += 25) {
    const lote = lineas.slice(i, i + 25);
    const res = await pedir(
      'https://api.ebay.com/sell/inventory/v1/bulk_update_price_quantity',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Language': 'es-ES',
          'X-EBAY-C-MARKETPLACE-ID': mercado,
        },
        body: JSON.stringify({
          requests: lote.map((l) => ({
            sku: l.sku,
            shipToLocationAvailability: { quantity: l.cantidad },
          })),
        }),
      },
    );
    if (!res.ok && res.status !== 207) {
      const error = await errorDe(res);
      r.fallidos.push(...lote.map((l) => ({ sku: l.sku, error })));
      continue;
    }
    const cuerpo = (await res.json().catch(() => ({}))) as {
      responses?: { sku: string; statusCode: number; errors?: { message?: string }[] }[];
    };
    for (const l of lote) {
      const resp = cuerpo.responses?.find((x) => x.sku === l.sku);
      if (resp && resp.statusCode >= 400) {
        r.fallidos.push({ sku: l.sku, error: resp.errors?.[0]?.message || `HTTP ${resp.statusCode}` });
      } else r.enviados++;
    }
  }
  return r;
}

async function syncAmazon(
  cred: CredencialesMarketplace,
  vendedorId: string,
  mercado: string,
  lineas: LineaStock[],
): Promise<ResultadoSync> {
  const region = MERCADOS_AMAZON[mercado]?.region ?? 'eu';
  const token = await tokenAmazon(cred);
  const r: ResultadoSync = { enviados: 0, fallidos: [] };
  for (const l of lineas) {
    const url =
      `${HOST_SP_API[region]}/listings/2021-08-01/items/${encodeURIComponent(vendedorId)}` +
      `/${encodeURIComponent(l.sku)}?marketplaceIds=${encodeURIComponent(mercado)}`;
    const res = await pedir(url, {
      method: 'PATCH',
      headers: { 'x-amz-access-token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productType: 'PRODUCT',
        patches: [
          {
            op: 'replace',
            path: '/attributes/fulfillment_availability',
            value: [{ fulfillment_channel_code: 'DEFAULT', quantity: l.cantidad }],
          },
        ],
      }),
    });
    if (!res.ok) {
      r.fallidos.push({ sku: l.sku, error: await errorDe(res) });
      continue;
    }
    const cuerpo = (await res.json().catch(() => ({}))) as {
      status?: string;
      issues?: { message?: string }[];
    };
    if (cuerpo.status && cuerpo.status !== 'ACCEPTED') {
      r.fallidos.push({ sku: l.sku, error: cuerpo.issues?.[0]?.message || cuerpo.status });
    } else r.enviados++;
    /* La SP-API admite ~5 peticiones/s por cuenta en este endpoint */
    await new Promise((ok) => setTimeout(ok, 220));
  }
  return r;
}

export async function sincronizarCuenta(
  cuenta: { plataforma: string; vendedorId: string; mercado: string },
  cred: CredencialesMarketplace,
  lineas: LineaStock[],
): Promise<ResultadoSync> {
  return cuenta.plataforma === 'AMAZON'
    ? syncAmazon(cred, cuenta.vendedorId, cuenta.mercado, lineas)
    : syncEbay(cred, cuenta.mercado, lineas);
}
