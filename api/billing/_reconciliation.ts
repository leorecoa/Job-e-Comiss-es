import { callBillingRpc } from './_shared.js';

/**
 * Pendências de reconciliação da cobrança (migração 063).
 *
 * Divergência de valor, falha no livro de cobranças, falha ao
 * atualizar a recorrência do upgrade e estorno/chargeback deixam de
 * ser só log: viram registro no banco, idempotente por tipo e evento,
 * com a barbearia derivada da assinatura gravada. A contagem entra
 * no resumo do livro do Super Admin.
 *
 * Antes da migração ser aplicada, a RPC não existe e o registro
 * retorna false: quem chama decide entre responder 503 para o
 * provedor reenviar (falha nossa reprocessável) ou seguir com o
 * alerta em log quando a transição já foi recusada com segurança.
 */

export type ReconciliationKind =
  | 'value_missing'
  | 'value_mismatch'
  | 'charge_record_failed'
  | 'proration_provider_update_failed'
  | 'proration_value_mismatch'
  | 'refund'
  | 'chargeback'
  | 'proration_refund'
  | 'proration_chargeback';

export type ReconciliationPendingInput = {
  kind: ReconciliationKind;
  eventId: string;
  paymentId: string | null;
  subscriptionId: string | null;
  expectedCents: number | null;
  receivedCents: number | null;
};

export const recordReconciliationPending = async (
  input: ReconciliationPendingInput
): Promise<boolean> => {
  const result = await callBillingRpc<{ result: string }>(
    'billing_record_reconciliation_pending',
    {
      p_kind: input.kind,
      p_event_id: input.eventId,
      p_asaas_payment_id: input.paymentId,
      p_asaas_subscription_id: input.subscriptionId,
      p_expected_cents: input.expectedCents,
      p_received_cents: input.receivedCents
    }
  );
  return !result.errorCode && Boolean(result.data);
};

/**
 * Resolve as pendências do tipo para a assinatura quando o reenvio
 * do provedor conclui a operação que tinha falhado. Falha aqui não
 * desfaz a operação concluída; a pendência permanece visível.
 */
export const resolveReconciliationPending = async (
  kind: ReconciliationKind,
  subscriptionId: string
): Promise<boolean> => {
  const result = await callBillingRpc<{ resolved: number }>(
    'billing_resolve_reconciliation_pending',
    { p_kind: kind, p_asaas_subscription_id: subscriptionId }
  );
  return !result.errorCode && Boolean(result.data);
};
