import { supabase } from '../lib/supabase';

/**
 * Espelho do saldo na Google Wallet depois de lançar ou resgatar selo.
 *
 * O selo gravado no banco é a verdade; a carteira do cliente é só o
 * espelho. Esta sincronização nunca lança erro nem desfaz o lançamento,
 * mas o resultado volta para o painel: sem sessão, sem rede ou com a
 * carteira indisponível, a equipe vê aviso claro de que o espelho não
 * acompanhou, em vez de silêncio. Uma segunda tentativa curta cobre
 * falha passageira de rede sem fila pesada.
 */

export interface LoyaltyWalletSyncDeps {
  getAccessToken: () => Promise<string | null>;
  fetchFn: typeof fetch;
  /** Espera entre tentativas; injetável para teste sem relógio real. */
  waitFn?: (ms: number) => Promise<void>;
}

const defaultDeps: LoyaltyWalletSyncDeps = {
  getAccessToken: async () => {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  },
  fetchFn: (input, init) => fetch(input, init),
};

const syncOnce = async (
  cardId: string | null,
  deps: LoyaltyWalletSyncDeps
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
        body: JSON.stringify(cardId ? { cardId } : { all: true }),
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

/**
 * Sincroniza com uma nova tentativa curta: falha passageira não deixa o
 * cartão da carteira com saldo velho, e falha persistente volta como
 * false para o painel avisar a equipe.
 */
export const syncLoyaltyWalletPass = async (
  cardId: string | null,
  deps: LoyaltyWalletSyncDeps = defaultDeps
): Promise<boolean> => {
  if (await syncOnce(cardId, deps)) return true;
  const wait = deps.waitFn
    ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  await wait(1500);
  return syncOnce(cardId, deps);
};

/**
 * Reaplica regra e identidade em todos os passes salvos depois de
 * salvar a regra de selos ou a identidade da barbearia.
 */
export const syncAllLoyaltyWalletPasses = async (
  deps: LoyaltyWalletSyncDeps = defaultDeps
): Promise<boolean> => syncLoyaltyWalletPass(null, deps);
