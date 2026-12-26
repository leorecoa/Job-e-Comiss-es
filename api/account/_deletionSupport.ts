import { createAsaasClient, getAsaasConfig } from '../billing/_asaas.js';
import { callBillingRpc } from '../billing/_shared.js';

/**
 * Apoio da exclusão da própria conta (migração 063): freio na
 * conferência de senha e cancelamento da recorrência no provedor
 * antes de apagar qualquer dado ou id.
 *
 * Sem a migração aplicada, as RPCs não existem e tudo responde
 * indisponível: nada é apagado e o provedor não é tocado, sem
 * sucesso falso. Falha do provedor ao cancelar também impede a
 * exclusão, para não deixar cobrança órfã cobrando uma conta que
 * não existe mais.
 */

export type PasswordGateOutcome =
  | { ok: true; allowed: boolean; retryAfterSeconds: number }
  | { ok: false };

/** Freio: 5 senhas incorretas em 15 minutos bloqueiam a conferência. */
export const checkDeletionPasswordGate = async (
  userId: string
): Promise<PasswordGateOutcome> => {
  const result = await callBillingRpc<{
    allowed: boolean;
    retry_after_seconds: number;
  }>('account_deletion_password_gate', { p_user_id: userId });
  if (result.errorCode || !result.data) return { ok: false };
  return {
    ok: true,
    allowed: result.data.allowed === true,
    retryAfterSeconds: typeof result.data.retry_after_seconds === 'number'
      ? result.data.retry_after_seconds
      : 0
  };
};

export const recordDeletionPasswordFailure = async (
  userId: string
): Promise<void> => {
  await callBillingRpc('account_deletion_password_failed', {
    p_user_id: userId
  });
};

export const clearDeletionPasswordFailures = async (
  userId: string
): Promise<void> => {
  await callBillingRpc('account_deletion_password_succeeded', {
    p_user_id: userId
  });
};

export type DeletionSubscriptionContext = {
  asaasSubscriptionId: string | null;
  prorationPaymentId: string | null;
  cancelAtPeriodEnd: boolean;
  providerCanceled: boolean;
};

export const loadDeletionSubscriptionContext = async (
  userId: string
): Promise<DeletionSubscriptionContext | null> => {
  const result = await callBillingRpc<{
    asaas_subscription_id: string | null;
    proration_payment_id: string | null;
    cancel_at_period_end: boolean;
    provider_canceled: boolean;
  }>('billing_account_deletion_context', { p_user_id: userId });
  if (result.errorCode || !result.data) return null;
  return {
    asaasSubscriptionId: result.data.asaas_subscription_id || null,
    prorationPaymentId: result.data.proration_payment_id || null,
    cancelAtPeriodEnd: result.data.cancel_at_period_end === true,
    providerCanceled: result.data.provider_canceled === true
  };
};

/**
 * Cancela no provedor a recorrência e a cobrança avulsa da diferença
 * proporcional ainda pendente, e registra a confirmação no banco.
 * Quem já cancelou com agendamento tem a recorrência encerrada no
 * agendamento; cancelar de novo é idempotente no provedor (404 é
 * sucesso) e libera a exclusão sem esperar a data efetiva.
 *
 * Retorna false em qualquer falha: a exclusão não prossegue.
 */
export const cancelProviderRecurrenceForDeletion = async (
  userId: string,
  context: DeletionSubscriptionContext
): Promise<boolean> => {
  if (!context.asaasSubscriptionId && !context.prorationPaymentId) {
    return true;
  }
  if (context.providerCanceled && !context.prorationPaymentId) {
    return true;
  }
  const config = getAsaasConfig();
  if (!config) return false;
  const client = createAsaasClient(config);
  try {
    if (context.prorationPaymentId) {
      await client.deletePayment(context.prorationPaymentId);
    }
    if (context.asaasSubscriptionId && !context.providerCanceled) {
      await client.cancelSubscription(context.asaasSubscriptionId);
    }
  } catch {
    return false;
  }
  const marked = await callBillingRpc<{ result: string }>(
    'billing_mark_provider_canceled',
    { p_user_id: userId }
  );
  return !marked.errorCode && Boolean(marked.data);
};
