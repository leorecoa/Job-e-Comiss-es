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
  payload: Record<string, unknown>,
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
        body: JSON.stringify(payload),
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
const syncWithRetry = async (
  payload: Record<string, unknown>,
  deps: LoyaltyWalletSyncDeps
): Promise<boolean> => {
  if (await syncOnce(payload, deps)) return true;
  const wait = deps.waitFn
    ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  await wait(1500);
  return syncOnce(payload, deps);
};

export const syncLoyaltyWalletPass = async (
  cardId: string | null,
  deps: LoyaltyWalletSyncDeps = defaultDeps
): Promise<boolean> => syncWithRetry(cardId ? { cardId } : { all: true }, deps);

/**
 * Antes de gerar link novo: inativa o passe atual do cartão do
 * telefone, para ele não ficar ativo com QR morto depois da rotação.
 * Falha volta como false e nunca impede gerar o link: o histórico de
 * aposentados tenta de novo nas sincronizações seguintes.
 */
export const retireCurrentLoyaltyWalletPass = async (
  phoneDigits: string,
  deps: LoyaltyWalletSyncDeps = defaultDeps
): Promise<boolean> => syncWithRetry({ retirePhoneDigits: phoneDigits }, deps);

/**
 * Depois de gerar link novo: confirma a inativação dos passes
 * aposentados do cartão pelo histórico, sem exigir passe novo salvo.
 */
export const retireLoyaltyWalletPasses = async (
  cardId: string,
  deps: LoyaltyWalletSyncDeps = defaultDeps
): Promise<boolean> => syncWithRetry({ cardId, retireOnly: true }, deps);

/**
 * Reaplica regra e identidade em todos os passes salvos depois de
 * salvar a regra de selos ou a identidade da barbearia.
 */
export const syncAllLoyaltyWalletPasses = async (
  deps: LoyaltyWalletSyncDeps = defaultDeps
): Promise<boolean> => syncLoyaltyWalletPass(null, deps);

export interface LoyaltyWalletMessageResult {
  sent: boolean;
  code?: string;
  locationPublished?: boolean;
}

/**
 * Recado manual do proprietário para todos os cartões já salvos ou
 * para um cliente escolhido, na Google
 * Wallet. Sem nova tentativa automática: repetir poderia duplicar o
 * recado e gastar a cota de avisos do Google. Entrega não é
 * garantida; depende das notificações da carteira no celular.
 */
export const sendLoyaltyWalletMessage = async (
  header: string,
  body: string,
  cardId: string | null = null,
  deps: LoyaltyWalletSyncDeps = defaultDeps
): Promise<LoyaltyWalletMessageResult> => {
  try {
    const accessToken = await deps.getAccessToken();
    if (!accessToken) return { sent: false, code: 'WALLET_SYNC_UNAUTHORIZED' };
    const idempotencyKey = `recado-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    const response = await deps.fetchFn(
      '/api/public-booking/loyalty-wallet-sync',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          walletMessage: { header, body, idempotencyKey, cardId },
        }),
      }
    );
    const result: unknown = await response.json().catch(() => null);
    if (!result || typeof result !== 'object') {
      return { sent: false, code: 'WALLET_MESSAGE_FAILED' };
    }
    const parsed = result as Record<string, unknown>;
    return {
      sent: parsed.sent === true,
      code: typeof parsed.code === 'string' ? parsed.code : undefined,
      locationPublished: parsed.locationPublished === true,
    };
  } catch {
    return { sent: false, code: 'WALLET_MESSAGE_FAILED' };
  }
};
