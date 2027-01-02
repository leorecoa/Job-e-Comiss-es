import { asaasCycleFor, createAsaasClient, getAsaasConfig } from './_asaas.js';
import { chargeFromWebhookPayment, recordCharge } from './_charges.js';
import {
  recordReconciliationPending,
  resolveReconciliationPending
} from './_reconciliation.js';
import { callBillingRpc, jsonResponse } from './_shared.js';

/**
 * Webhook da cobrança avulsa da diferença proporcional do upgrade
 * (migrações 059/063).
 *
 * Sem assinatura vinculada no payload, quem identifica é a cobrança
 * gravada no agendamento. Confirmada no valor calculado, libera o
 * plano maior no banco e o valor da recorrência passa ao plano maior
 * no provedor. Se atualizar a recorrência falhar depois de liberar o
 * plano maior, a pendência é registrada e a resposta é 503: o
 * provedor reenvia o evento, a RPC responde duplicado com os dados
 * da recorrência e a atualização é repetida sem liberar duas vezes.
 * Nunca cliente no plano maior pagando o menor em silêncio.
 *
 * Estorno e chargeback da diferença geram pendência registrada no
 * banco (RPC) para reconciliação manual, sem reverter o plano
 * automaticamente.
 */

export const PRORATION_WEBHOOK_EVENTS = new Set([
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE',
  'PAYMENT_DELETED',
  'PAYMENT_REFUNDED',
  'PAYMENT_PARTIALLY_REFUNDED',
  'PAYMENT_CHARGEBACK_REQUESTED',
  'PAYMENT_CHARGEBACK_DISPUTE',
  'PAYMENT_RECEIVED_IN_CASH_UNDONE'
]);

export type ProrationWebhookInput = {
  eventId: string;
  eventType: string;
  payment: Record<string, unknown>;
  paymentId: string;
  amountCents: number | null;
  dueDate: string | null;
};

export const handleProrationWebhook = async (
  input: ProrationWebhookInput
): Promise<Response> => {
  const normalizedEventId = input.eventId.replace(/&/g, '_');
  const proration = await callBillingRpc<{
    result: string;
    status: string | null;
    plan_code: string | null;
    price_cents: number | null;
    payment_method: string | null;
    billing_cycle?: 'monthly' | 'annual' | null;
    asaas_subscription_id: string | null;
    attempts?: number;
  }>('billing_apply_proration_payment', {
    p_event_id: normalizedEventId,
    p_event_type: input.eventType,
    p_payment_id: input.paymentId,
    p_amount_cents: input.amountCents,
    p_due_date: input.dueDate
  });
  if (proration.errorCode || !proration.data) {
    return jsonResponse({ code: 'BILLING_WEBHOOK_UNAVAILABLE' }, 503);
  }
  if (proration.data.result === 'ignored_value_mismatch') {
    console.warn(JSON.stringify({
      code: 'BILLING_PRORATION_VALUE_MISMATCH',
      eventId: input.eventId,
      eventType: input.eventType
    }));
  }
  if (proration.data.result === 'pending_reconciliation') {
    console.warn(JSON.stringify({
      code: 'BILLING_PRORATION_RECONCILIATION_PENDING',
      eventId: input.eventId,
      eventType: input.eventType
    }));
  }

  // Livro de cobranças antes de responder: falha ao gravar vira
  // pendência registrada; se nem a pendência grava, 503 para o
  // provedor reenviar e a gravação ser repetida.
  const charge = chargeFromWebhookPayment(normalizedEventId, input.payment);
  if (charge) {
    const recorded = await recordCharge(charge);
    // Cobrança ainda desconhecida (evento antes da ligação no
    // agendamento): fica pendente para o reenvio gravar no livro,
    // sem pendência espúria de falha de gravação.
    if (!recorded && proration.data.result !== 'pending_unknown_subscription') {
      const pendingRecorded = await recordReconciliationPending({
        kind: 'charge_record_failed',
        eventId: normalizedEventId,
        paymentId: input.paymentId,
        subscriptionId: proration.data.asaas_subscription_id,
        expectedCents: null,
        receivedCents: input.amountCents
      });
      console.warn(JSON.stringify({
        code: 'BILLING_CHARGE_RECORD_FAILED',
        eventId: input.eventId,
        eventType: input.eventType
      }));
      if (!pendingRecorded) {
        return jsonResponse({ code: 'BILLING_WEBHOOK_UNAVAILABLE' }, 503);
      }
    }
  }

  if (proration.data.asaas_subscription_id
    && proration.data.price_cents
    && proration.data.price_cents > 0) {
    const subscriptionId = proration.data.asaas_subscription_id;
    const config = getAsaasConfig();
    try {
      if (!config) throw new Error('BILLING_UNAVAILABLE');
      await createAsaasClient(config).updateSubscription(subscriptionId, {
        billingType: proration.data.payment_method === 'credit_card'
          ? 'CREDIT_CARD' : 'PIX',
        value: proration.data.price_cents / 100,
        cycle: asaasCycleFor(proration.data.billing_cycle ?? 'monthly'),
        // Renovação já emitida no valor antigo passa ao plano maior.
        updatePendingPayments: true
      });
    } catch {
      // Plano maior já liberado no banco: registra a pendência e
      // responde 503 para o provedor reenviar; o reenvio repete a
      // atualização sem liberar o plano duas vezes.
      await recordReconciliationPending({
        kind: 'proration_provider_update_failed',
        eventId: normalizedEventId,
        paymentId: input.paymentId,
        subscriptionId,
        expectedCents: proration.data.price_cents,
        receivedCents: input.amountCents
      });
      console.warn(JSON.stringify({
        code: 'BILLING_PRORATION_PROVIDER_UPDATE_FAILED',
        eventId: input.eventId,
        eventType: input.eventType
      }));
      return jsonResponse({ code: 'BILLING_WEBHOOK_UNAVAILABLE' }, 503);
    }
    await resolveReconciliationPending(
      'proration_provider_update_failed',
      subscriptionId
    );
  }

  return jsonResponse(
    { received: true, result: proration.data.result },
    200
  );
};
