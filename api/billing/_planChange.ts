import { asaasCycleFor } from './_asaas.js';
import { callBillingRpc, jsonResponse } from './_shared.js';
import {
  deleteOrphanPayment,
  recordCleanupDivergence
} from './_providerCleanup.js';
import {
  billingRpcFailure as rpcFailure,
  billingTypeFor,
  isoDate,
  releaseProviderOperation,
  reserveProviderOperation,
  TRIAL_PLAN_CODE,
  type Plan,
  type PlanChangeInput,
  type ScheduledPlanChange
} from './_billingTypes.js';

/**
 * Troca de plano em ciclo pago (migração 059): upgrade cobra a
 * diferença proporcional e só vale após o pagamento; diferença abaixo
 * de R$ 5,00, mínimo do provedor, agenda o upgrade para a renovação
 * sem cobrança extra agora (migração 076), com o valor da recorrência
 * e da fatura já emitida passando ao plano novo para a renovação.
 * Downgrade vale na renovação, sem crédito e sem perder o teto atual
 * no ciclo pago.
 * Troca de valor atualiza também a fatura de renovação já emitida
 * (updatePendingPayments, migração 074) e limpeza que falha gera
 * pendência de órfão em vez de sumir em silêncio. O valor da
 * recorrência segue o preço contratado (migração 075): trocar só a
 * forma de pagamento ou desfazer troca/cancelamento não reajusta
 * para o preço público vigente; a troca nova vale pelo preço do
 * plano alvo gravado no agendamento. Antes da migração, sem o
 * retrato no contexto, vale o preço vigente do plano, como hoje.
 * Ciclo (082): troca de plano no mesmo ciclo segue proporcional/
 * renovação; troca de ciclo vale na renovação, sem crédito, com a
 * recorrência e a fatura já emitida passando ao ciclo alvo.
 */

const validCents = (value: unknown): number | null => (
  typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : null
);

/** Desfaz o agendamento no banco; falha vira pendência de órfão. */
const clearPendingOrRecord = async (
  barbershopId: string,
  subscriptionId: string | null
): Promise<void> => {
  const cleared = await callBillingRpc('billing_clear_pending_plan_change', {
    p_barbershop_id: barbershopId
  });
  if (cleared.errorCode) await recordCleanupDivergence(subscriptionId);
};

export const handleChangePlan = async (input: PlanChangeInput & { plan: Plan }): Promise<Response> => {
  const { client, context, current, plan, paymentMethod: requestedMethod } = input;
  const billingCycle = input.billingCycle ?? 'monthly';
  const currentCycle = current?.billing_cycle ?? 'monthly';
  const pendingCycle = current?.pending_billing_cycle ?? currentCycle;
  if (!current || current.status === 'canceled' || !current.asaas_subscription_id
    || !current.asaas_customer_id) {
    return jsonResponse({ code: 'BILLING_SUBSCRIPTION_NOT_FOUND' }, 409);
  }
  if (current.cancel_at_period_end
    && current.cancellation_effective_at
    && new Date(current.cancellation_effective_at) > new Date()) {
    return jsonResponse({ code: 'BILLING_CANCELLATION_SCHEDULED' }, 409);
  }
  if (current.status === 'trialing' && plan.code !== TRIAL_PLAN_CODE) {
    return jsonResponse({ code: 'BILLING_TRIAL_ESSENCIAL_ONLY' }, 422);
  }
  const paymentMethod = requestedMethod || current.payment_method || 'pix';
  // Retrato contratado (075); antes da migração, preço vigente.
  const contractedCents = validCents(current.contracted_price_cents)
    ?? validCents(current.price_cents)
    ?? (plan.price_cents as number);
  const pendingCents = validCents(current.pending_plan_price_cents)
    ?? (plan.price_cents as number);
  const pendingKind = current.pending_plan_kind ?? null;
  const pendingCode = current.pending_plan_code ?? null;

  // Upgrade aguardando a diferença proporcional: repetir devolve a
  // mesma fatura, sem segunda cobrança; voltar ao plano atual
  // exclui a cobrança avulsa e desfaz a pendência.
  if (pendingKind === 'upgrade_proration' && pendingCode) {
    if (plan.code === pendingCode && billingCycle !== pendingCycle) {
      return jsonResponse({ code: 'BILLING_PENDING_PLAN_CHANGE' }, 409);
    }
    if (plan.code === pendingCode) {
      return jsonResponse({
        status: current.status,
        planCode: current.plan_code,
        paymentMethod,
        priceCents: pendingCents,
        pendingPlanCode: pendingCode,
        pendingPlanKind: pendingKind,
        pendingPlanEffectiveAt: current.pending_plan_effective_at ?? null,
        billingCycle: pendingCycle,
        prorationAmountCents: current.proration_amount_cents ?? null,
        invoiceUrl: current.proration_invoice_url ?? null
      }, 200);
    }
    if (plan.code !== current.plan_code) {
      return jsonResponse({ code: 'BILLING_PENDING_PLAN_CHANGE' }, 409);
    }
    if (current.proration_payment_id) {
      await client.deletePayment(current.proration_payment_id);
    }
    const cleared = await callBillingRpc<ScheduledPlanChange>(
      'billing_clear_pending_plan_change',
      { p_barbershop_id: context.barbershop_id }
    );
    if (cleared.errorCode || !cleared.data) {
      return rpcFailure(cleared.errorCode || 'BILLING_UNAVAILABLE');
    }
    return jsonResponse({
      status: cleared.data.status,
      planCode: cleared.data.plan_code,
      paymentMethod,
      priceCents: contractedCents,
      pendingPlanCode: null,
      pendingPlanKind: null
    }, 200);
  }

  // Troca agendada para a renovação (downgrade ou upgrade com
  // diferença abaixo do mínimo): repetir mantém o agendamento;
  // escolher o plano atual desfaz e restaura o valor da renovação
  // no provedor.
  if ((pendingKind === 'downgrade_renewal'
    || pendingKind === 'upgrade_renewal') && pendingCode) {
    if (plan.code === pendingCode && billingCycle !== pendingCycle) {
      return jsonResponse({ code: 'BILLING_PENDING_PLAN_CHANGE' }, 409);
    }
    if (plan.code === pendingCode) {
      await client.updateSubscription(current.asaas_subscription_id, {
        billingType: billingTypeFor(paymentMethod),
        value: pendingCents / 100,
        cycle: asaasCycleFor(pendingCycle),
        updatePendingPayments: true
      });
      return jsonResponse({
        status: current.status,
        planCode: current.plan_code,
        paymentMethod,
        priceCents: pendingCents,
        pendingPlanCode: pendingCode,
        pendingPlanKind: pendingKind,
        pendingPlanEffectiveAt: current.pending_plan_effective_at ?? null
      }, 200);
    }
    if (plan.code !== current.plan_code || billingCycle !== currentCycle) {
      return jsonResponse({ code: 'BILLING_PENDING_PLAN_CHANGE' }, 409);
    }
    const cleared = await callBillingRpc<ScheduledPlanChange>(
      'billing_clear_pending_plan_change',
      { p_barbershop_id: context.barbershop_id }
    );
    if (cleared.errorCode || !cleared.data) {
      return rpcFailure(cleared.errorCode || 'BILLING_UNAVAILABLE');
    }
    try {
      await client.updateSubscription(current.asaas_subscription_id, {
        billingType: billingTypeFor(paymentMethod),
        value: contractedCents / 100,
        cycle: asaasCycleFor(currentCycle),
        updatePendingPayments: true
      });
    } catch (error) {
      // Restaura o agendamento para não cobrar o plano maior com o
      // downgrade já desfeito no banco; se nem restaurar der, a
      // divergência vira pendência de órfão (074).
      const restored = await callBillingRpc('billing_schedule_plan_change', {
        p_barbershop_id: context.barbershop_id,
        p_plan_code: pendingCode,
        p_billing_cycle: pendingCycle,
        p_target_price_cents: pendingCents,
        p_founder_locked: current.pending_founder_locked ?? false
      });
      if (restored.errorCode) {
        await recordCleanupDivergence(current.asaas_subscription_id);
      }
      throw error;
    }
    return jsonResponse({
      status: cleared.data.status,
      planCode: cleared.data.plan_code,
      paymentMethod,
      priceCents: contractedCents,
      pendingPlanCode: null,
      pendingPlanKind: null
    }, 200);
  }

  if (plan.code === current.plan_code && billingCycle === currentCycle) {
    // Só forma de pagamento: valor contratado e período não mudam.
    await client.updateSubscription(current.asaas_subscription_id, {
      billingType: billingTypeFor(paymentMethod),
      value: contractedCents / 100,
      cycle: asaasCycleFor(currentCycle)
    });
    const updated = await callBillingRpc<{ status: string; plan_code: string }>(
      'billing_upsert_subscription',
      {
        p_barbershop_id: context.barbershop_id,
        p_plan_code: plan.code,
        p_status: current.status,
        p_trial_started_at: current.trial_started_at,
        p_trial_ends_at: current.trial_ends_at,
        p_current_period_started_at: current.current_period_started_at,
        p_current_period_ends_at: current.current_period_ends_at,
        p_payment_method: paymentMethod,
        p_asaas_customer_id: current.asaas_customer_id,
        p_asaas_subscription_id: current.asaas_subscription_id,
        // Antes da 082 o contexto não traz ciclo e a RPC antiga não
        // aceita os parâmetros novos: só envia quando já migrado.
        ...(current.billing_cycle ? {
          p_billing_cycle: currentCycle,
          p_contracted_price_cents: contractedCents,
          p_founder_locked: current.founder_locked ?? false
        } : {})
      }
    );
    if (updated.errorCode || !updated.data) {
      return rpcFailure(updated.errorCode || 'BILLING_UNAVAILABLE');
    }
    return jsonResponse({
      status: updated.data.status,
      planCode: updated.data.plan_code,
      paymentMethod,
      priceCents: contractedCents
    }, 200);
  }

  // Upgrade/downgrade em ciclo pago vigente: o banco agenda e, no
  // upgrade, calcula a diferença proporcional. Sem a migração 059 a
  // RPC não existe e nada é tocado no provedor.
  const scheduled = await callBillingRpc<ScheduledPlanChange>(
    'billing_schedule_plan_change',
    {
      p_barbershop_id: context.barbershop_id,
      p_plan_code: plan.code,
      p_billing_cycle: billingCycle,
      p_target_price_cents: input.targetPriceCents ?? null,
      p_founder_locked: input.targetFounderLocked ?? false
    }
  );
  if (scheduled.errorCode || !scheduled.data) {
    return rpcFailure(scheduled.errorCode || 'BILLING_UNAVAILABLE');
  }
  const change = scheduled.data;

  const scheduledCents = validCents(change.pending_plan_price_cents)
    ?? (plan.price_cents as number);
  if (change.pending_plan_kind === 'downgrade_renewal'
    || change.pending_plan_kind === 'upgrade_renewal') {
    try {
      await client.updateSubscription(current.asaas_subscription_id, {
        billingType: billingTypeFor(paymentMethod),
        value: scheduledCents / 100,
        cycle: asaasCycleFor(billingCycle),
        updatePendingPayments: true
      });
    } catch (error) {
      await clearPendingOrRecord(
        context.barbershop_id, current.asaas_subscription_id
      );
      throw error;
    }
    return jsonResponse({
      status: change.status,
      planCode: change.plan_code,
      paymentMethod,
      priceCents: scheduledCents,
      pendingPlanCode: change.pending_plan_code,
      pendingPlanKind: change.pending_plan_kind,
      pendingPlanEffectiveAt: change.pending_plan_effective_at,
      billingCycle
    }, 200);
  }

  // Upgrade: cobra a diferença proporcional em cobrança avulsa com
  // vencimento no fim do ciclo. O plano maior só vale depois da
  // confirmação do pagamento no webhook.
  if (change.proration_payment_id) {
    return jsonResponse({
      status: change.status,
      planCode: change.plan_code,
      paymentMethod,
      priceCents: scheduledCents,
      pendingPlanCode: change.pending_plan_code,
      pendingPlanKind: change.pending_plan_kind,
      pendingPlanEffectiveAt: change.pending_plan_effective_at,
      prorationAmountCents: change.proration_amount_cents,
      invoiceUrl: change.proration_invoice_url
    }, 200);
  }
  // Abaixo de R$ 5,00 o provedor recusa a cobrança avulsa: sem a
  // migração 076 o banco ainda devolve esse valor como proporcional,
  // e a troca degrada indisponível sem cobrar nem sucesso falso.
  if (!change.proration_amount_cents || change.proration_amount_cents < 500
    || !change.pending_plan_effective_at) {
    await clearPendingOrRecord(
      context.barbershop_id, current.asaas_subscription_id
    );
    return jsonResponse({ code: 'BILLING_UNAVAILABLE' }, 503);
  }
  // Reserva atômica antes de criar a cobrança avulsa (migração 061):
  // upgrade simultâneo é recusado sem gerar uma segunda cobrança da
  // diferença. A pendência fica intacta para a tentativa vencedora ou
  // para repetir depois; a ligação da cobrança apaga a reserva.
  const reserveError = await reserveProviderOperation(
    context.barbershop_id, 'proration', plan.code, paymentMethod
  );
  if (reserveError) return rpcFailure(reserveError);
  let payment: { id: string; invoiceUrl: string | null };
  try {
    payment = await client.createPayment({
      customerId: current.asaas_customer_id,
      billingType: billingTypeFor(paymentMethod),
      value: change.proration_amount_cents / 100,
      dueDate: isoDate(new Date(change.pending_plan_effective_at)),
      description: `Job & Comissões — diferença proporcional para o plano ${plan.name} (${context.barbershop_name})`,
      externalReference: context.barbershop_id
    });
  } catch (error) {
    await releaseProviderOperation(context.barbershop_id);
    await clearPendingOrRecord(
      context.barbershop_id, current.asaas_subscription_id
    );
    throw error;
  }
  const attached = await callBillingRpc<ScheduledPlanChange>(
    'billing_attach_proration_payment',
    {
      p_barbershop_id: context.barbershop_id,
      p_payment_id: payment.id,
      p_invoice_url: payment.invoiceUrl
    }
  );
  if (attached.errorCode || !attached.data) {
    await deleteOrphanPayment(client, current.asaas_subscription_id, payment.id);
    await releaseProviderOperation(context.barbershop_id);
    await clearPendingOrRecord(
      context.barbershop_id, current.asaas_subscription_id
    );
    return rpcFailure(attached.errorCode || 'BILLING_UNAVAILABLE');
  }
  return jsonResponse({
    status: attached.data.status,
    planCode: attached.data.plan_code,
    paymentMethod,
    priceCents: validCents(attached.data.pending_plan_price_cents)
      ?? scheduledCents,
    pendingPlanCode: attached.data.pending_plan_code,
    pendingPlanKind: attached.data.pending_plan_kind,
    pendingPlanEffectiveAt: attached.data.pending_plan_effective_at,
    prorationAmountCents: attached.data.proration_amount_cents,
    invoiceUrl: attached.data.proration_invoice_url
  }, 200);
};
