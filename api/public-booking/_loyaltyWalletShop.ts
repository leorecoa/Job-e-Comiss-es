import { getServerCredentials } from './_shared.js';

// Leitura da barbearia e dos cartões da sessão para sincronizar os
// passes salvos: isolamento por barbearia vem da sessão da equipe na
// leitura dos cartões, e a identidade reaplicada é a da loja dona.
const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;
const SYNC_TIMEOUT_MS = 8_000;

export interface ShopIdentity {
  id: string;
  slug: string;
  walletSlug: string;
  name: string;
  logoUrl: string | null;
  coverImageUrl: string | null;
  primaryColor: string | null;
  address: string | null;
  googleReviewsUrl: string | null;
  programEnabled: boolean;
}

/** Cartões e identidade da barbearia da sessão, paginados. */
export const readShopCards = async (
  accessToken: string
): Promise<{
  shop: ShopIdentity;
  cards: Array<{ id: string; tokenHash: string }>;
} | null> => {
  const credentials = getServerCredentials();
  if (!credentials) return null;
  const headers = {
    apikey: credentials.key,
    authorization: `Bearer ${accessToken}`,
  };
  try {
    const cards: Array<{ id: string; tokenHash: string; barbershopId: string }> = [];
    for (let from = 0; ; from += 500) {
      const response = await fetch(
        `${credentials.url}/rest/v1/loyalty_cards?select=id,public_token_hash,barbershop_id&order=created_at.asc`,
        {
          headers: { ...headers, range: `${from}-${from + 499}` },
          signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
        }
      );
      if (!response.ok) return null;
      const rows: unknown = await response.json().catch(() => null);
      if (!Array.isArray(rows)) return null;
      for (const row of rows as Array<Record<string, unknown>>) {
        if (typeof row.id === 'string'
          && typeof row.public_token_hash === 'string'
          && TOKEN_HASH_PATTERN.test(row.public_token_hash)
          && typeof row.barbershop_id === 'string') {
          cards.push({
            id: row.id,
            tokenHash: row.public_token_hash,
            barbershopId: row.barbershop_id,
          });
        }
      }
      if (rows.length < 500) break;
    }
    if (cards.length === 0) return null;
    const shopId = cards[0].barbershopId;
    let [shopResponse, programResponse] = await Promise.all([
      fetch(
        `${credentials.url}/rest/v1/barbershops?id=eq.${shopId}&select=slug,wallet_slug,name,logo_url,cover_image_url,primary_color,address,google_reviews_url`,
        { headers, signal: AbortSignal.timeout(SYNC_TIMEOUT_MS) }
      ),
      fetch(
        `${credentials.url}/rest/v1/loyalty_programs?barbershop_id=eq.${shopId}&select=enabled`,
        { headers, signal: AbortSignal.timeout(SYNC_TIMEOUT_MS) }
      ),
    ]);
    if (!shopResponse.ok) {
      // Antes da migração 080 não há identidade estável separada.
      shopResponse = await fetch(
        `${credentials.url}/rest/v1/barbershops?id=eq.${shopId}&select=slug,name,logo_url,cover_image_url,primary_color,address,google_reviews_url`,
        { headers, signal: AbortSignal.timeout(SYNC_TIMEOUT_MS) }
      );
    }
    if (!shopResponse.ok || !programResponse.ok) return null;
    const shopRows: unknown = await shopResponse.json().catch(() => null);
    const programRows: unknown = await programResponse.json().catch(() => null);
    if (!Array.isArray(shopRows) || shopRows.length !== 1) return null;
    const shopRow = shopRows[0] as Record<string, unknown>;
    const programEnabled = Array.isArray(programRows)
      && programRows.length === 1
      && (programRows[0] as Record<string, unknown>).enabled === true;
    return {
      shop: {
        id: shopId,
        slug: typeof shopRow.slug === 'string' ? shopRow.slug : '',
        walletSlug: typeof shopRow.wallet_slug === 'string' && shopRow.wallet_slug
          ? shopRow.wallet_slug
          : (typeof shopRow.slug === 'string' ? shopRow.slug : ''),
        name: typeof shopRow.name === 'string' ? shopRow.name : '',
        logoUrl: typeof shopRow.logo_url === 'string' ? shopRow.logo_url : null,
        coverImageUrl: typeof shopRow.cover_image_url === 'string'
          ? shopRow.cover_image_url
          : null,
        primaryColor: typeof shopRow.primary_color === 'string'
          ? shopRow.primary_color
          : null,
        address: typeof shopRow.address === 'string' ? shopRow.address : null,
        googleReviewsUrl: typeof shopRow.google_reviews_url === 'string'
          ? shopRow.google_reviews_url
          : null,
        programEnabled,
      },
      cards: cards.map(({ id, tokenHash }) => ({ id, tokenHash })),
    };
  } catch {
    return null;
  }
};

