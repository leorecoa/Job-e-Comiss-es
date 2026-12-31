import {
  buildWalletInactiveFields,
  buildWalletObjectFields,
  isLoyaltyCardData,
  readWalletCredentials,
  signServiceAccountJwt,
  walletObjectId,
  walletObjectIdForSlug,
  type WalletCredentials,
} from './_loyaltyWallet.js';
import { inactivateRetiredWalletPasses, respondRetireWalletRequest }
  from './_loyaltyWalletRetired.js';
import { callBookingRpc, getServerCredentials, jsonResponse } from './_shared.js';
import { checkRateLimit, clientRateKey } from './_rateLimit.js';

// Atualização do saldo do passe já salvo na Google Wallet.
//
// Depois que a equipe lança ou resgata um selo no painel, o navegador
// pede esta sincronização com a sessão dela. O cartão só é lido se a
// leitura com a sessão enxergar o cartão (isolamento por barbearia no
// banco); saldo e regra vêm da mesma leitura pública por resumo de
// token. O objeto do passe é atualizado na API da Google Wallet com a
// conta de serviço do painel, reaplicando saldo, regra e a identidade
// da barbearia (fundo claro editorial, logo discreta, nome e capa como
// faixa fotográfica): o cartão já salvo ganha a aparência nova sem o
// cliente precisar salvar de novo.
//
// O selo gravado é a verdade e a carteira é o espelho: qualquer falha
// aqui devolve synced=false com código claro, nunca desfaz nem bloqueia
// o lançamento, e nenhum segredo ou token entra em log ou resposta.
// Cliente que ainda não salvou o cartão não tem objeto para atualizar:
// synced=false com WALLET_PASS_NOT_SAVED, sem sucesso falso. Repetir a
// sincronização com o mesmo saldo só reaplica os mesmos campos. Link
// regenerado inativa o passe antigo; ver _loyaltyWalletRetired.
const CARD_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const WALLET_API_ORIGIN = 'https://walletobjects.googleapis.com/walletobjects/v1';
const WALLET_SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer';
const SYNC_TIMEOUT_MS = 8_000;

const notSynced = (code: string, status = 200): Response =>
  jsonResponse({ synced: false, code }, status, 'no-store');

/** Resumo do token do cartão, lido com a sessão de quem lançou o selo. */
const readCardTokenHash = async (
  cardId: string,
  accessToken: string
): Promise<string | null> => {
  const credentials = getServerCredentials();
  if (!credentials) return null;
  try {
    const response = await fetch(
      `${credentials.url}/rest/v1/loyalty_cards?id=eq.${cardId}&select=public_token_hash`,
      {
        headers: {
          apikey: credentials.key,
          authorization: `Bearer ${accessToken}`,
        },
        signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
      }
    );
    if (!response.ok) return null;
    const rows: unknown = await response.json().catch(() => null);
    if (!Array.isArray(rows) || rows.length !== 1) return null;
    const hash = (rows[0] as { public_token_hash?: unknown })
      .public_token_hash;
    return typeof hash === 'string' && TOKEN_HASH_PATTERN.test(hash)
      ? hash
      : null;
  } catch {
    return null;
  }
};

// Token OAuth reaproveitado até perto de expirar: pedir um novo a cada
// lançamento esbarrava em cota do Google sob volume.
let cachedAccessToken: { value: string; expiresAt: number } | null = null;

/** Só para teste: limpa o token reaproveitado entre cenários. */
export const resetWalletAccessTokenCache = (): void => {
  cachedAccessToken = null;
};

/** Token de acesso OAuth2 da conta de serviço, só para a API da carteira. */
export const fetchWalletAccessToken = async (
  credentials: WalletCredentials
): Promise<string | null> => {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.value;
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  let assertion: string;
  try {
    assertion = signServiceAccountJwt(
      {
        iss: credentials.serviceAccountEmail,
        scope: WALLET_SCOPE,
        aud: OAUTH_TOKEN_URL,
        iat: nowSeconds,
        exp: nowSeconds + 3600,
      },
      credentials
    );
  } catch {
    return null;
  }
  try {
    const response = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body: unknown = await response.json().catch(() => null);
    const accessToken = (body as { access_token?: unknown } | null)
      ?.access_token;
    if (typeof accessToken !== 'string' || !accessToken) return null;
    const expiresIn = Number(
      (body as { expires_in?: unknown } | null)?.expires_in
    );
    cachedAccessToken = {
      value: accessToken,
      expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0
        ? expiresIn * 1000
        : 3_500_000),
    };
    return accessToken;
  } catch {
    return null;
  }
};

export const patchWalletObject = async (
  id: string,
  fields: Record<string, unknown>,
  accessToken: string
): Promise<number> => {
  try {
    const response = await fetch(
      `${WALLET_API_ORIGIN}/genericObject/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(fields),
        signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
      }
    );
    return response.status;
  } catch {
    return 0;
  }
};

interface ShopIdentity {
  slug: string;
  name: string;
  logoUrl: string | null;
  coverImageUrl: string | null;
  primaryColor: string | null;
  programEnabled: boolean;
}

/** Cartões e identidade da barbearia da sessão, paginados. */
const readShopCards = async (
  accessToken: string
): Promise<{
  shop: ShopIdentity;
  cards: Array<{ tokenHash: string }>;
} | null> => {
  const credentials = getServerCredentials();
  if (!credentials) return null;
  const headers = {
    apikey: credentials.key,
    authorization: `Bearer ${accessToken}`,
  };
  try {
    const cards: Array<{ tokenHash: string; barbershopId: string }> = [];
    for (let from = 0; ; from += 500) {
      const response = await fetch(
        `${credentials.url}/rest/v1/loyalty_cards?select=public_token_hash,barbershop_id&order=created_at.asc`,
        {
          headers: { ...headers, range: `${from}-${from + 499}` },
          signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
        }
      );
      if (!response.ok) return null;
      const rows: unknown = await response.json().catch(() => null);
      if (!Array.isArray(rows)) return null;
      for (const row of rows as Array<Record<string, unknown>>) {
        if (typeof row.public_token_hash === 'string'
          && TOKEN_HASH_PATTERN.test(row.public_token_hash)
          && typeof row.barbershop_id === 'string') {
          cards.push({
            tokenHash: row.public_token_hash,
            barbershopId: row.barbershop_id,
          });
        }
      }
      if (rows.length < 500) break;
    }
    if (cards.length === 0) return null;
    const shopId = cards[0].barbershopId;
    const [shopResponse, programResponse] = await Promise.all([
      fetch(
        `${credentials.url}/rest/v1/barbershops?id=eq.${shopId}&select=slug,name,logo_url,cover_image_url,primary_color`,
        { headers, signal: AbortSignal.timeout(SYNC_TIMEOUT_MS) }
      ),
      fetch(
        `${credentials.url}/rest/v1/loyalty_programs?barbershop_id=eq.${shopId}&select=enabled`,
        { headers, signal: AbortSignal.timeout(SYNC_TIMEOUT_MS) }
      ),
    ]);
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
        slug: typeof shopRow.slug === 'string' ? shopRow.slug : '',
        name: typeof shopRow.name === 'string' ? shopRow.name : '',
        logoUrl: typeof shopRow.logo_url === 'string' ? shopRow.logo_url : null,
        coverImageUrl: typeof shopRow.cover_image_url === 'string'
          ? shopRow.cover_image_url
          : null,
        primaryColor: typeof shopRow.primary_color === 'string'
          ? shopRow.primary_color
          : null,
        programEnabled,
      },
      cards: cards.map(({ tokenHash }) => ({ tokenHash })),
    };
  } catch {
    return null;
  }
};

/**
 * Atualiza um passe relendo o saldo depois de gravar: dois lançamentos
 * quase juntos podem entregar as gravações fora de ordem, e a releitura
 * converge para o saldo atual em vez de deixar o menor por cima.
 */
const syncOnePass = async (
  tokenHash: string,
  walletCredentials: WalletCredentials,
  walletAccessToken: string
): Promise<{ outcome: 'synced' | 'not-saved' | 'failed' | 'unavailable'; balance?: number }> => {
  let lastBalance: number | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await callBookingRpc<unknown>(
      'get_loyalty_card_by_token_hash',
      { p_public_token_hash: tokenHash }
    );
    if (result.errorCode || !isLoyaltyCardData(result.data)) {
      return { outcome: 'unavailable' };
    }
    const card = result.data;
    if (lastBalance !== null && card.balance === lastBalance) {
      return { outcome: 'synced', balance: card.balance };
    }
    const status = await patchWalletObject(
      walletObjectId(card, tokenHash, walletCredentials.issuerId),
      buildWalletObjectFields(card, { forPatch: true }),
      walletAccessToken
    );
    if (status === 404) return { outcome: 'not-saved' };
    if (status < 200 || status >= 300) return { outcome: 'failed' };
    lastBalance = card.balance;
  }
  return { outcome: 'synced', balance: lastBalance ?? undefined };
};

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405, 'no-store');
  }
  if (!checkRateLimit(clientRateKey(request, 'loyalty-wallet-sync'), 60, 60_000)) {
    return notSynced('RATE_LIMITED', 429);
  }
  const authorization = request.headers.get('authorization') ?? '';
  const accessToken = authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length).trim()
    : '';
  if (!accessToken) {
    return notSynced('WALLET_SYNC_UNAUTHORIZED', 401);
  }
  let cardId = '';
  let syncAll = false;
  let retirePhoneDigits = '';
  let retireOnly = false;
  try {
    const body: unknown = await request.json();
    if (body && typeof body === 'object') {
      if ('cardId' in body) {
        const value = (body as { cardId?: unknown }).cardId;
        cardId = typeof value === 'string' ? value : '';
      }
      syncAll = (body as { all?: unknown }).all === true;
      const phone = (body as { retirePhoneDigits?: unknown }).retirePhoneDigits;
      retirePhoneDigits = typeof phone === 'string' ? phone : '';
      retireOnly = (body as { retireOnly?: unknown }).retireOnly === true;
    }
  } catch {
    cardId = '';
  }
  const walletCredentials = readWalletCredentials();
  if (!walletCredentials) {
    return notSynced('WALLET_UNAVAILABLE');
  }
  const walletAccessToken = await fetchWalletAccessToken(walletCredentials);
  if (!walletAccessToken) {
    return notSynced('WALLET_SYNC_FAILED');
  }

  const retireResponse = await respondRetireWalletRequest({
    retirePhoneDigits, retireOnly, cardId, accessToken,
    issuerId: walletCredentials.issuerId, walletAccessToken,
    patch: patchWalletObject,
  });
  if (retireResponse) return retireResponse;

  if (syncAll) {
    // Regra, logo, capa ou cor mudaram (ou o programa desligou):
    // reaplica identidade e estado em todos os passes salvos.
    const shopCards = await readShopCards(accessToken);
    if (!shopCards) return notSynced('LOYALTY_CARD_NOT_FOUND', 404);
    let synced = 0;
    let notSaved = 0;
    let failed = 0;
    for (const { tokenHash } of shopCards.cards) {
      if (!shopCards.shop.programEnabled) {
        const objectId = walletObjectIdForSlug(
          shopCards.shop.slug, tokenHash, walletCredentials.issuerId
        );
        const status = await patchWalletObject(
          objectId,
          buildWalletInactiveFields(shopCards.shop),
          walletAccessToken
        );
        if (status === 404) notSaved += 1;
        else if (status >= 200 && status < 300) synced += 1;
        else failed += 1;
        continue;
      }
      const { outcome } = await syncOnePass(
        tokenHash, walletCredentials, walletAccessToken
      );
      if (outcome === 'synced') synced += 1;
      else if (outcome === 'not-saved') notSaved += 1;
      else failed += 1;
    }
    const retired = await inactivateRetiredWalletPasses(
      null, accessToken, walletCredentials.issuerId, walletAccessToken, patchWalletObject
    );
    return jsonResponse({
      synced: failed === 0 && retired.pending === 0, updated: synced,
      notSaved, failed, retiredInactivated: retired.inactivated,
      retiredPending: retired.pending,
    }, 200, 'no-store');
  }

  if (!CARD_ID_PATTERN.test(cardId)) {
    return notSynced('LOYALTY_CARD_NOT_FOUND', 404);
  }
  const tokenHash = await readCardTokenHash(cardId, accessToken);
  if (!tokenHash) {
    return notSynced('LOYALTY_CARD_NOT_FOUND', 404);
  }
  const { outcome, balance } = await syncOnePass(
    tokenHash, walletCredentials, walletAccessToken
  );
  // Nova tentativa dos passes aposentados pendentes deste cartão, sem
  // bloquear o selo: pendência restante volta como não sincronizado
  // para o painel avisar e oferecer sincronizar de novo.
  const retired = await inactivateRetiredWalletPasses(
    cardId, accessToken, walletCredentials.issuerId, walletAccessToken, patchWalletObject
  );
  if (outcome === 'not-saved') return notSynced('WALLET_PASS_NOT_SAVED');
  if (outcome === 'unavailable') return notSynced('LOYALTY_UNAVAILABLE');
  if (outcome === 'failed') return notSynced('WALLET_SYNC_FAILED');
  if (retired.pending > 0) return notSynced('WALLET_RETIRED_PENDING');
  return jsonResponse(
    { synced: true, balance, retiredInactivated: retired.inactivated },
    200, 'no-store'
  );
}
