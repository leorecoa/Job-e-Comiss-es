import { callBillingRpc } from './_shared.js';

/**
 * Pendências de reconciliação da cobrança (migração 063).
 *
 * Divergência de valor, falha no livro de cobranças, falha ao
 * atualizar a recorrência do upgrade, estorno/chargeback e limpeza
 * de órfão no provedor que falhou (migração 074) deixam de ser só
 * log: viram registro no banco, idempotente por tipo e evento, com
 * a barbearia derivada da assinatura gravada. A contagem entra no
 * resumo do livro do Super Admin.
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
  | 'proration_chargeback'
  | 'provider_orphan';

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

/**
 * Pendência de órfão no provedor (migração 074): limpeza que falhou
 * (encerrar recorrência ou excluir cobrança avulsa) ou divergência
 * entre banco e provedor que a limpeza não conseguiu desfazer.
 * Idempotente pelo id do provedor: o event_id é derivado dele, sem
 * dado pessoal, e repetir a mesma falha só soma tentativa. Antes da
 * migração o tipo é recusado no banco e o registro retorna false —
 * quem chama mantém a resposta de falha da operação principal e o
 * alerta em log, sem sucesso falso.
 */
const orphanEventId = (prefix: string, providerId: string): string => {
  const base = `${prefix}_${providerId}`;
  if (base.length <= 128) return base;
  let hash = 0x811c9dc5;
  for (let index = 0; index < providerId.length; index += 1) {
    hash ^= providerId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${base.slice(0, 118)}_${hash.toString(16).padStart(8, '0')}`;
};

export const recordProviderOrphan = async (input: {
  subscriptionId: string | null;
  paymentId?: string | null;
}): Promise<boolean> => {
  const paymentId = input.paymentId ?? null;
  const recorded = await recordReconciliationPending({
    kind: 'provider_orphan',
    eventId: paymentId
      ? orphanEventId('orphan_pay', paymentId)
      : orphanEventId('orphan_sub', input.subscriptionId ?? 'unknown'),
    paymentId,
    subscriptionId: input.subscriptionId,
    expectedCents: null,
    receivedCents: null
  });
  if (!recorded) {
    console.warn(JSON.stringify({
      code: 'BILLING_PROVIDER_ORPHAN_PENDING_FAILED',
      subscriptionId: input.subscriptionId,
      paymentId
    }));
  }
  return recorded;
};

/** Limpeza refeita com sucesso resolve a pendência do mesmo id. */
export const resolveProviderOrphan = async (
  providerId: string
): Promise<boolean> => resolveReconciliationPending('provider_orphan', providerId);
