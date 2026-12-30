import {
  buildWalletClassFields,
  buildWalletObjectFields,
  isLoyaltyCardData,
  readWalletCredentials,
  signServiceAccountJwt,
  walletClassId,
  walletObjectId,
  type WalletCredentials,
} from './_loyaltyWallet.js';
import { callBookingRpc, getServerCredentials, jsonResponse } from './_shared.js';

// Atualização do saldo do passe já salvo na Google Wallet.
//
// Depois que a equipe lança ou resgata um selo no painel, o navegador
// pede esta sincronização com a sessão dela. O cartão só é lido se a
// leitura com a sessão enxergar o cartão (isolamento por barbearia no
// banco); saldo e regra vêm da mesma leitura pública por resumo de
// token. O objeto do passe é atualizado na API da Google Wallet com a
// conta de serviço do painel.
//
// O selo gravado é a verdade e a carteira é o espelho: qualquer falha
// aqui devolve synced=false com código claro, nunca desfaz nem bloqueia
// o lançamento, e nenhum segredo ou token entra em log ou resposta.
// Cliente que ainda não salvou o cartão não tem objeto para atualizar:
// synced=false com WALLET_PASS_NOT_SAVED, sem sucesso falso. Repetir a
// sincronização com o mesmo saldo só reaplica os mesmos campos.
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

/** Token de acesso OAuth2 da conta de serviço, só para a API da carteira. */
const fetchWalletAccessToken = async (
  credentials: WalletCredentials
): Promise<string | null> => {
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
    return typeof accessToken === 'string' && accessToken
      ? accessToken
      : null;
  } catch {
    return null;
  }
};

const patchWalletResource = async (
  resource: 'genericObject' | 'genericClass',
  id: string,
  fields: Record<string, unknown>,
  accessToken: string
): Promise<number> => {
  try {
    const response = await fetch(
      `${WALLET_API_ORIGIN}/${resource}/${encodeURIComponent(id)}`,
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

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405, 'no-store');
  }
  const authorization = request.headers.get('authorization') ?? '';
  const accessToken = authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length).trim()
    : '';
  if (!accessToken) {
    return notSynced('WALLET_SYNC_UNAUTHORIZED', 401);
  }
  let cardId = '';
  try {
    const body: unknown = await request.json();
    if (body && typeof body === 'object' && 'cardId' in body) {
      const value = (body as { cardId?: unknown }).cardId;
      cardId = typeof value === 'string' ? value : '';
    }
  } catch {
    cardId = '';
  }
  if (!CARD_ID_PATTERN.test(cardId)) {
    return notSynced('LOYALTY_CARD_NOT_FOUND', 404);
  }
  const walletCredentials = readWalletCredentials();
  if (!walletCredentials) {
    // Sem conta de serviço no painel, nada muda: o selo já gravado vale
    // e a página de selos continua sendo o cartão do cliente.
    return notSynced('WALLET_UNAVAILABLE');
  }
  const tokenHash = await readCardTokenHash(cardId, accessToken);
  if (!tokenHash) {
    // Cartão de outra barbearia ou sessão inválida: o banco não entrega
    // a linha e nada é atualizado.
    return notSynced('LOYALTY_CARD_NOT_FOUND', 404);
  }
  const result = await callBookingRpc<unknown>(
    'get_loyalty_card_by_token_hash',
    { p_public_token_hash: tokenHash }
  );
  if (result.errorCode || !isLoyaltyCardData(result.data)) {
    return notSynced('LOYALTY_UNAVAILABLE');
  }
  const card = result.data;
  const walletAccessToken = await fetchWalletAccessToken(walletCredentials);
  if (!walletAccessToken) {
    return notSynced('WALLET_SYNC_FAILED');
  }
  const objectStatus = await patchWalletResource(
    'genericObject',
    walletObjectId(card, tokenHash, walletCredentials.issuerId),
    buildWalletObjectFields(card),
    walletAccessToken
  );
  if (objectStatus === 404) {
    return notSynced('WALLET_PASS_NOT_SAVED');
  }
  if (objectStatus < 200 || objectStatus >= 300) {
    return notSynced('WALLET_SYNC_FAILED');
  }
  // A cara da barbearia (nome, logo, capa e cor) acompanha o saldo; se a
  // classe falhar, o saldo já atualizado continua valendo.
  const classStatus = await patchWalletResource(
    'genericClass',
    walletClassId(card, walletCredentials.issuerId),
    buildWalletClassFields(card),
    walletAccessToken
  );
  return jsonResponse(
    {
      synced: true,
      balance: card.balance,
      classSynced: classStatus >= 200 && classStatus < 300,
    },
    200,
    'no-store'
  );
}
