/**
 * Botão "Adicionar à Google Wallet" da página pública de selos.
 * A carteira do Google só salva em Android; no iPhone a página de
 * selos continua sendo o cartão do cliente, sem botão que não funciona.
 */

export const isAndroidUserAgent = (userAgent: string): boolean =>
  /android/i.test(userAgent);

const SAVE_URL_PREFIX = 'https://pay.google.com/gp/v/save/';

type FetchLike = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string }
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/**
 * Pede ao servidor o link oficial de salvar o passe e só aceita o
 * endereço oficial do Google. Qualquer falha vira erro para a tela
 * mostrar com tentar de novo, sem quebrar a página de selos.
 */
export const requestWalletSaveUrl = async (
  token: string,
  fetchFn: FetchLike = fetch as unknown as FetchLike
): Promise<string> => {
  const response = await fetchFn('/api/public-booking/loyalty-wallet', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token })
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
    throw new Error(body?.code === 'WALLET_PLAN_REQUIRED'
      ? 'WALLET_PLAN_REQUIRED'
      : 'WALLET_UNAVAILABLE');
  }
  const body = (await response.json()) as { saveUrl?: unknown };
  if (typeof body.saveUrl !== 'string' || !body.saveUrl.startsWith(SAVE_URL_PREFIX)) {
    throw new Error('WALLET_UNAVAILABLE');
  }
  return body.saveUrl;
};
