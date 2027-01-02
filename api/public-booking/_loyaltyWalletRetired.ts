import {
  buildWalletInactiveFields,
  walletObjectIdForSlug,
} from './_loyaltyWallet.js';
import { getServerCredentials, jsonResponse } from './_shared.js';

// Inativação do passe antigo quando o link de selos é regenerado.
//
// O objeto da Google Wallet deriva do resumo do token: trocar o link
// cria um objeto novo e, sem este passo, o passe já salvo ficava ACTIVE
// com QR morto e saldo congelado. A inativação acontece em dois
// momentos complementares: antes da rotação, sobre o passe atual do
// cartão (funciona mesmo antes da migração 078), e depois, sobre o
// histórico de passes aposentados gravado pela rotação na migração
// 078, que permite nova tentativa em qualquer sincronização seguinte
// se o Google falhar na primeira. Passe que o cliente nunca salvou
// responde 404 e conta como resolvido: não há nada ativo para matar.
// O passe inativado mantém a cara da barbearia dona (logo discreta,
// nome e cor), nunca a da plataforma, e avisa para salvar pelo link
// novo. Nenhum token, resumo ou segredo entra em log ou resposta.

const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;
const TIMEOUT_MS = 8_000;
const PAGE_SIZE = 500;

export type WalletObjectPatch = (
  id: string,
  fields: Record<string, unknown>,
  accessToken: string
) => Promise<number>;

export interface RetiredPassResult {
  /** Passes confirmados inativos (inclui os que nunca foram salvos). */
  inactivated: number;
  /** Passes que continuam pendentes de nova tentativa. */
  pending: number;
  /** Histórico indisponível (migração 078 ainda não aplicada). */
  historyUnavailable: boolean;
}

interface ShopIdentity {
  slug: string;
  walletSlug?: string;
  name: string;
  logoUrl: string | null;
  primaryColor: string | null;
}

const headersFor = (accessToken: string): Record<string, string> | null => {
  const credentials = getServerCredentials();
  if (!credentials) return null;
  return {
    apikey: credentials.key,
    authorization: `Bearer ${accessToken}`,
  };
};

const restUrl = (path: string): string | null => {
  const credentials = getServerCredentials();
  return credentials ? `${credentials.url}/rest/v1/${path}` : null;
};

const fetchJson = async (
  url: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; body: unknown }> => {
  try {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return {
      ok: response.ok,
      status: response.status,
      body: await response.json().catch(() => null),
    };
  } catch {
    return { ok: false, status: 0, body: null };
  }
};

/** Identidade da barbearia lida com a sessão da equipe. */
const readShopIdentity = async (
  shopId: string,
  accessToken: string
): Promise<ShopIdentity | null> => {
  const url = restUrl(
    `barbershops?id=eq.${shopId}&select=slug,wallet_slug,name,logo_url,primary_color`
  );
  const headers = headersFor(accessToken);
  if (!url || !headers) return null;
  let { ok, body } = await fetchJson(url, { headers });
  if (!ok) {
    const fallbackUrl = restUrl(
      `barbershops?id=eq.${shopId}&select=slug,name,logo_url,primary_color`
    );
    if (!fallbackUrl) return null;
    ({ ok, body } = await fetchJson(fallbackUrl, { headers }));
  }
  if (!ok || !Array.isArray(body) || body.length !== 1) return null;
  const row = body[0] as Record<string, unknown>;
  return {
    slug: typeof row.slug === 'string' ? row.slug : '',
    walletSlug: typeof row.wallet_slug === 'string' && row.wallet_slug
      ? row.wallet_slug
      : (typeof row.slug === 'string' ? row.slug : ''),
    name: typeof row.name === 'string' ? row.name : '',
    logoUrl: typeof row.logo_url === 'string' ? row.logo_url : null,
    primaryColor:
      typeof row.primary_color === 'string' ? row.primary_color : null,
  };
};

/** Campos do passe substituído: inativo, com a cara da barbearia. */
export const buildWalletRetiredFields = (
  shop: ShopIdentity
): Record<string, unknown> => ({
  ...buildWalletInactiveFields(shop),
  header: {
    defaultValue: { language: 'pt-BR', value: 'Cartão substituído' },
  },
  textModulesData: [
    {
      id: 'regra',
      header: 'Como funciona',
      body: 'Este cartão foi substituído por um link novo e não vale mais. Salve o cartão pelo link novo que a barbearia enviou; seus selos continuam os mesmos.',
    },
  ],
});

/**
 * Inativa um objeto na carteira. 404 significa que o cliente nunca
 * salvou aquele passe: resolvido, sem passe ativo com QR morto.
 */
const inactivateObject = async (
  shop: ShopIdentity,
  tokenHash: string,
  issuerId: string,
  walletAccessToken: string,
  patch: WalletObjectPatch
): Promise<boolean> => {
  const status = await patch(
    walletObjectIdForSlug(shop.walletSlug || shop.slug, tokenHash, issuerId),
    buildWalletRetiredFields(shop),
    walletAccessToken
  );
  return status === 404 || (status >= 200 && status < 300);
};

/**
 * Antes da rotação: inativa o passe atual do cartão do telefone, lido
 * com a sessão da equipe (isolamento por barbearia no banco). Sem
 * cartão existente, não há passe antigo e o resultado é resolvido.
 */
export const inactivateCurrentWalletPass = async (
  phoneDigits: string,
  accessToken: string,
  issuerId: string,
  walletAccessToken: string,
  patch: WalletObjectPatch
): Promise<RetiredPassResult> => {
  const empty: RetiredPassResult = {
    inactivated: 0,
    pending: 0,
    historyUnavailable: false,
  };
  const url = restUrl(
    `loyalty_cards?client_phone_digits=eq.${phoneDigits}`
      + '&select=barbershop_id,public_token_hash'
  );
  const headers = headersFor(accessToken);
  if (!url || !headers) return { ...empty, pending: 1 };
  const { ok, body } = await fetchJson(url, { headers });
  if (!ok || !Array.isArray(body)) return { ...empty, pending: 1 };
  if (body.length === 0) return empty;
  const row = body[0] as Record<string, unknown>;
  const shopId = typeof row.barbershop_id === 'string' ? row.barbershop_id : '';
  const tokenHash =
    typeof row.public_token_hash === 'string' ? row.public_token_hash : '';
  if (!shopId || !TOKEN_HASH_PATTERN.test(tokenHash)) {
    return { ...empty, pending: 1 };
  }
  const shop = await readShopIdentity(shopId, accessToken);
  if (!shop) return { ...empty, pending: 1 };
  const done = await inactivateObject(
    shop, tokenHash, issuerId, walletAccessToken, patch
  );
  return done
    ? { ...empty, inactivated: 1 }
    : { ...empty, pending: 1 };
};

interface RetiredRow {
  id: string;
  barbershopId: string;
  tokenHash: string;
}

/** Passes aposentados ainda não confirmados inativos, paginados. */
const readPendingRetired = async (
  accessToken: string,
  cardId: string | null
): Promise<RetiredRow[] | 'unavailable' | null> => {
  const headers = headersFor(accessToken);
  if (!headers) return null;
  const rows: RetiredRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const filter = cardId ? `&card_id=eq.${cardId}` : '';
    const url = restUrl(
      'loyalty_wallet_retired_passes?inactivated_at=is.null'
        + `${filter}&select=id,barbershop_id,public_token_hash`
        + '&order=retired_at.asc,id.asc'
    );
    if (!url) return null;
    const { ok, status, body } = await fetchJson(url, {
      headers: { ...headers, range: `${from}-${from + PAGE_SIZE - 1}` },
    });
    if (!ok) {
      // Antes da migração 078 a tabela não existe: histórico
      // indisponível claro, sem fingir que não há pendência.
      const serialized = JSON.stringify(body ?? '');
      return status === 404 || serialized.includes('loyalty_wallet_retired_passes')
        ? 'unavailable'
        : null;
    }
    if (!Array.isArray(body)) return null;
    for (const item of body as Array<Record<string, unknown>>) {
      if (typeof item.id === 'string'
        && typeof item.barbershop_id === 'string'
        && typeof item.public_token_hash === 'string'
        && TOKEN_HASH_PATTERN.test(item.public_token_hash)) {
        rows.push({
          id: item.id,
          barbershopId: item.barbershop_id,
          tokenHash: item.public_token_hash,
        });
      }
    }
    if (body.length < PAGE_SIZE) return rows;
  }
};

/** Marca o passe como inativado confirmado, pela RPC da equipe. */
const markInactivated = async (
  retiredId: string,
  accessToken: string
): Promise<boolean> => {
  const url = restUrl('rpc/mark_loyalty_wallet_retired_inactivated');
  const headers = headersFor(accessToken);
  if (!url || !headers) return false;
  const { ok } = await fetchJson(url, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ p_retired_id: retiredId }),
  });
  return ok;
};

/**
 * Nova tentativa sobre o histórico: inativa cada passe aposentado
 * pendente (do cartão ou de toda a barbearia da sessão) e marca a
 * confirmação. Falha em um passe não impede os demais nem bloqueia
 * lançamento de selo: o pendente continua para a próxima sincronização.
 */
export const inactivateRetiredWalletPasses = async (
  cardId: string | null,
  accessToken: string,
  issuerId: string,
  walletAccessToken: string,
  patch: WalletObjectPatch
): Promise<RetiredPassResult> => {
  const pendingRows = await readPendingRetired(accessToken, cardId);
  if (pendingRows === 'unavailable') {
    return { inactivated: 0, pending: 0, historyUnavailable: true };
  }
  if (!pendingRows) {
    return { inactivated: 0, pending: 1, historyUnavailable: false };
  }
  const shops = new Map<string, ShopIdentity | null>();
  let inactivated = 0;
  let pending = 0;
  for (const row of pendingRows) {
    if (!shops.has(row.barbershopId)) {
      shops.set(
        row.barbershopId,
        await readShopIdentity(row.barbershopId, accessToken)
      );
    }
    const shop = shops.get(row.barbershopId);
    if (!shop) {
      pending += 1;
      continue;
    }
    const done = await inactivateObject(
      shop, row.tokenHash, issuerId, walletAccessToken, patch
    );
    if (done && await markInactivated(row.id, accessToken)) {
      inactivated += 1;
    } else {
      pending += 1;
    }
  }
  return { inactivated, pending, historyUnavailable: false };
};

const PHONE_DIGITS_PATTERN = /^[1-9][0-9]{9,10}$/;
const CARD_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Pedidos dedicados de inativação na rota de sincronização: antes da
 * rotação, pelo telefone do cartão atual; depois dela, só o histórico
 * pendente do cartão, sem exigir passe novo já salvo. Devolve null
 * quando o pedido é a sincronização comum de saldo.
 */
export const respondRetireWalletRequest = async (options: {
  retirePhoneDigits: string;
  retireOnly: boolean;
  cardId: string;
  accessToken: string;
  issuerId: string;
  walletAccessToken: string;
  patch: WalletObjectPatch;
}): Promise<Response | null> => {
  const { accessToken, issuerId, walletAccessToken, patch } = options;
  let result: RetiredPassResult;
  if (options.retirePhoneDigits) {
    if (!PHONE_DIGITS_PATTERN.test(options.retirePhoneDigits)) {
      return jsonResponse(
        { synced: false, code: 'LOYALTY_CARD_NOT_FOUND' }, 404, 'no-store'
      );
    }
    result = await inactivateCurrentWalletPass(
      options.retirePhoneDigits, accessToken, issuerId, walletAccessToken, patch
    );
  } else if (options.retireOnly) {
    if (!CARD_ID_PATTERN.test(options.cardId)) {
      return jsonResponse(
        { synced: false, code: 'LOYALTY_CARD_NOT_FOUND' }, 404, 'no-store'
      );
    }
    result = await inactivateRetiredWalletPasses(
      options.cardId, accessToken, issuerId, walletAccessToken, patch
    );
    if (result.historyUnavailable) {
      // Migração 078 ainda não aplicada: sem histórico para confirmar,
      // a resposta não finge passe antigo inativado por esta via.
      return jsonResponse(
        { synced: false, code: 'WALLET_RETIRED_UNAVAILABLE' }, 200, 'no-store'
      );
    }
  } else {
    return null;
  }
  if (result.pending > 0) {
    return jsonResponse(
      {
        synced: false,
        code: 'WALLET_RETIRED_PENDING',
        retiredInactivated: result.inactivated,
        retiredPending: result.pending,
      },
      200,
      'no-store'
    );
  }
  return jsonResponse(
    {
      synced: true,
      retiredInactivated: result.inactivated,
      retiredPending: 0,
    },
    200,
    'no-store'
  );
};
