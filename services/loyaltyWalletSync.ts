import { supabase } from '../lib/supabase';

/**
 * Espelho do saldo na Google Wallet depois de lançar ou resgatar selo.
 *
 * O selo gravado no banco é a verdade; a carteira do cliente é só o
 * espelho. Esta sincronização nunca lança erro nem bloqueia o painel:
 * sem sessão, sem rede ou com a carteira indisponível, o lançamento
 * continua valendo e a página de selos mostra o saldo atualizado.
 */

export interface LoyaltyWalletSyncDeps {
  getAccessToken: () => Promise<string | null>;
  fetchFn: typeof fetch;
}

const defaultDeps: LoyaltyWalletSyncDeps = {
  getAccessToken: async () => {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  },
  fetchFn: (input, init) => fetch(input, init),
};

export const syncLoyaltyWalletPass = async (
  cardId: string,
  deps: LoyaltyWalletSyncDeps = defaultDeps
): Promise<boolean> => {
  try {
    const accessToken = await deps.getAccessToken();
    if (!accessToken) return false;
    const response = await deps.fetchFn(
      '/api/public-booking/loyalty-wallet-sync',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ cardId }),
        keepalive: true,
      }
    );
    if (!response.ok) return false;
    const body: unknown = await response.json().catch(() => null);
    return Boolean(
      body && typeof body === 'object'
        && (body as { synced?: unknown }).synced === true
    );
  } catch {
    return false;
  }
};
