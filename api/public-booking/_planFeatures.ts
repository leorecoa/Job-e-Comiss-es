import { callBookingRpc } from './_shared.js';

/**
 * Recursos por plano no servidor (migração 082): fidelidade, Google
 * Wallet e avaliações do Google só nos planos que incluem o recurso
 * com período pago vigente (parceira fundadora sempre). Antes da
 * migração a RPC não existe e o comportamento atual é mantido, sem
 * sucesso falso de gate; depois dela, o banco decide. Nenhum dado é
 * apagado quando o recurso sai do plano: só o uso pausa.
 */

export type PlanFeature = 'loyalty' | 'wallet' | 'google_reviews';

/** true/false quando o banco decide; null antes da migração 082. */
export const planFeatureAllowed = async (
  barbershopId: string,
  feature: PlanFeature
): Promise<boolean | null> => {
  const result = await callBookingRpc<boolean>('billing_feature_allowed', {
    p_barbershop_id: barbershopId,
    p_feature: feature
  });
  if (result.errorCode || typeof result.data !== 'boolean') return null;
  return result.data;
};

/** Gate da Wallet pelo resumo do token do cartão (082). */
export const walletFeatureAllowed = async (
  tokenHash: string
): Promise<boolean | null> => {
  const result = await callBookingRpc<boolean>(
    'billing_wallet_feature_allowed',
    { p_token_hash: tokenHash }
  );
  if (result.errorCode || typeof result.data !== 'boolean') return null;
  return result.data;
};
