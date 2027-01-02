import { getSupabaseServerCredentials } from '../billing/_shared.js';
import {
  buildWalletInactiveFields,
  readWalletCredentials,
  walletObjectIdForSlug
} from '../public-booking/_loyaltyWallet.js';
import {
  fetchWalletAccessToken,
  patchWalletObject
} from '../public-booking/_loyaltyWalletSync.js';

/**
 * Fidelidade na exclusão da própria conta do proprietário.
 *
 * Antes de apagar qualquer dado, o servidor inativa na Google Wallet
 * todos os passes de selos da barbearia: os cartões atuais e os
 * passes aposentados ainda pendentes do histórico da migração 078,
 * quando ela já estiver aplicada. A ordem importa: o objeto do passe
 * deriva da identidade estável da carteira e do resumo do token, e a
 * exclusão anonimiza a barbearia e apaga os cartões (migração 079);
 * depois disso não haveria caminho para inativar o passe salvo, que
 * seguiria ativo com marca e saldo de uma barbearia encerrada.
 *
 * Falha da carteira impede a exclusão sem apagar nada, com código
 * claro para a tela e nova tentativa possível: inativar de novo é
 * idempotente e passe que o cliente nunca salvou (404) conta como
 * resolvido. Barbearia sem cartões não depende da carteira nem das
 * credenciais dela. Profissional excluindo a própria conta não toca
 * nos cartões: eles são da barbearia, que continua operando.
 * Nenhum nome, telefone, token ou resumo entra em log ou resposta.
 */

const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;
const TIMEOUT_MS = 8_000;
const PAGE_SIZE = 500;

interface ShopIdentity {
  slug: string;
  walletSlug?: string;
  name: string;
  logoUrl: string | null;
  primaryColor: string | null;
}

const fetchJson = async (
  url: string,
  key: string,
  range?: string
): Promise<{ ok: boolean; status: number; body: unknown }> => {
  try {
    const response = await fetch(url, {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        ...(range ? { range } : {})
      },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    return {
      ok: response.ok,
      status: response.status,
      body: await response.json().catch(() => null)
    };
  } catch {
    return { ok: false, status: 0, body: null };
  }
};

/** Resumos de token de uma tabela da barbearia, paginados. */
const readTokenHashes = async (
  baseUrl: string,
  key: string,
  path: string
): Promise<string[] | 'unavailable' | null> => {
  const hashes: string[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { ok, status, body } = await fetchJson(
      `${baseUrl}/rest/v1/${path}`,
      key,
      `${from}-${from + PAGE_SIZE - 1}`
    );
    if (!ok) {
      // Antes da migração 078 a tabela do histórico não existe:
      // indisponível claro para o chamador decidir, sem fingir que
      // não há passe aposentado pendente.
      const serialized = JSON.stringify(body ?? '');
      return status === 404 || serialized.includes('loyalty_wallet_retired_passes')
        ? 'unavailable'
        : null;
    }
    if (!Array.isArray(body)) return null;
    for (const row of body as Array<Record<string, unknown>>) {
      if (typeof row.public_token_hash === 'string'
        && TOKEN_HASH_PATTERN.test(row.public_token_hash)) {
        hashes.push(row.public_token_hash);
      }
    }
    if (body.length < PAGE_SIZE) return hashes;
  }
};

/** Campos do passe encerrado: inativo, com a cara da barbearia dona. */
export const buildWalletClosedFields = (
  shop: ShopIdentity
): Record<string, unknown> => ({
  ...buildWalletInactiveFields(shop),
  header: {
    defaultValue: { language: 'pt-BR', value: 'Barbearia encerrada' }
  },
  textModulesData: [
    {
      id: 'regra',
      header: 'Como funciona',
      body: 'Esta barbearia encerrou a conta no sistema e o programa de selos terminou. Este cartão não vale mais.'
    }
  ]
});

/**
 * Inativa os passes de selos da barbearia do proprietário antes da
 * exclusão. Retorna false em qualquer falha de leitura ou da
 * carteira: a exclusão não prossegue e nada é apagado.
 */
export const inactivateLoyaltyWalletPassesForDeletion = async (
  userId: string
): Promise<boolean> => {
  const credentials = getSupabaseServerCredentials();
  if (!credentials) return false;
  const { url: baseUrl, key } = credentials;

  const profile = await fetchJson(
    `${baseUrl}/rest/v1/profiles?id=eq.${userId}&select=role,barbershop_id`,
    key
  );
  if (!profile.ok || !Array.isArray(profile.body)) return false;
  if (profile.body.length === 0) return true;
  const profileRow = profile.body[0] as Record<string, unknown>;
  const shopId = typeof profileRow.barbershop_id === 'string'
    ? profileRow.barbershop_id
    : '';
  // Só o proprietário encerra a barbearia e os cartões dela.
  if (profileRow.role !== 'owner' || !shopId) return true;

  let shopResponse = await fetchJson(
    `${baseUrl}/rest/v1/barbershops?id=eq.${shopId}`
      + '&select=slug,wallet_slug,name,logo_url,primary_color',
    key
  );
  if (!shopResponse.ok) {
    shopResponse = await fetchJson(
      `${baseUrl}/rest/v1/barbershops?id=eq.${shopId}`
        + '&select=slug,name,logo_url,primary_color',
      key
    );
  }
  if (!shopResponse.ok || !Array.isArray(shopResponse.body)) return false;
  if (shopResponse.body.length === 0) return true;
  const shopRow = shopResponse.body[0] as Record<string, unknown>;
  const shop: ShopIdentity = {
    slug: typeof shopRow.slug === 'string' ? shopRow.slug : '',
    walletSlug: typeof shopRow.wallet_slug === 'string' && shopRow.wallet_slug
      ? shopRow.wallet_slug
      : (typeof shopRow.slug === 'string' ? shopRow.slug : ''),
    name: typeof shopRow.name === 'string' ? shopRow.name : '',
    logoUrl: typeof shopRow.logo_url === 'string' ? shopRow.logo_url : null,
    primaryColor: typeof shopRow.primary_color === 'string'
      ? shopRow.primary_color
      : null
  };
  if (!shop.slug) return false;

  const current = await readTokenHashes(
    baseUrl,
    key,
    `loyalty_cards?barbershop_id=eq.${shopId}`
      + '&select=public_token_hash&order=created_at.asc,id.asc'
  );
  if (!current || current === 'unavailable') return false;
  const retired = await readTokenHashes(
    baseUrl,
    key,
    `loyalty_wallet_retired_passes?barbershop_id=eq.${shopId}`
      + '&inactivated_at=is.null&select=public_token_hash'
      + '&order=retired_at.asc,id.asc'
  );
  if (retired === null) return false;
  // Sem a 078 não há histórico legível: os passes atuais são
  // inativados do mesmo jeito, como já acontece na rotação de link.
  const hashes = [...new Set([
    ...current,
    ...(retired === 'unavailable' ? [] : retired)
  ])];
  if (hashes.length === 0) return true;

  const walletCredentials = readWalletCredentials();
  if (!walletCredentials) return false;
  const walletAccessToken = await fetchWalletAccessToken(walletCredentials);
  if (!walletAccessToken) return false;

  const fields = buildWalletClosedFields(shop);
  for (const tokenHash of hashes) {
    const status = await patchWalletObject(
      walletObjectIdForSlug(shop.walletSlug || shop.slug, tokenHash, walletCredentials.issuerId),
      fields,
      walletAccessToken
    );
    if (status !== 404 && (status < 200 || status >= 300)) return false;
  }
  return true;
};
