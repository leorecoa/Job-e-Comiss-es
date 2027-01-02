import { asaasCycleFor } from './_asaas.js';
import { callBillingRpc, jsonResponse } from './_shared.js';
import {
  cancelOrphanSubscription,
  closeProviderSubscription,
  deleteOrphanPayment
} from './_providerCleanup.js';
import {
  billingRpcFailure as rpcFailure,
  billingTypeFor,
  isoDate,
  releaseProviderOperation,
  reserveProviderOperation,
  type Plan,
  type PlanChangeInput,
  type ScheduledCancellation
} from './_billingTypes.js';

/** Cancelamento no fim do período pago/teste e desfazer (059/074). */

export const handleCancelSubscription = async (input: PlanChangeInput): Promise<Response> => {
  const { client, context, current } = input;
  if (!current) return jsonResponse({ code: 'BILLING_SUBSCRIPTION_NOT_FOUND' }, 409);
  if (current.status === 'canceled') {
    // Repetir o cancelamento não é sucesso automático: sem a
    // confirmação de encerramento no provedor (provider_canceled_at,
    // migração 074), a recorrência antiga pode estar viva cobrando.
    // Tenta encerrar e marcar de novo; falha responde erro do
    // provedor com pendência registrada, nunca sucesso falso.
    if (current.asaas_subscription_id && !current.provider_canceled_at) {
      await closeProviderSubscription(
        client, context.barbershop_id, current.asaas_subscription_id
      );
    }
    return jsonResponse({ status: 'canceled', planCode: current.plan_code }, 200);
  }
  // Agenda primeiro no banco (fim do teste/período pago) e só depois
  // encerra a recorrência: o evento de exclusão do provedor encontra
  // o agendamento e não antecipa o fim do acesso já pago (059). Sem
  // a migração a RPC não existe e nada é tocado no provedor.
  const scheduled = await callBillingRpc<ScheduledCancellation>(
    'billing_schedule_cancellation',
    { p_barbershop_id: context.barbershop_id }
  );
  if (scheduled.errorCode || !scheduled.data) {
    return rpcFailure(scheduled.errorCode || 'BILLING_UNAVAILABLE');
  }
  // Encerra a recorrência e a cobrança avulsa pendente, se houver.
  // Falha aqui não desfaz o agendamento: repetir o cancelamento
  // tenta encerrar de novo, sem perder o período já pago.
  if (current.proration_payment_id) {
    await deleteOrphanPayment(
      client, current.asaas_subscription_id, current.proration_payment_id
    );
  }
  if (current.asaas_subscription_id) {
    await closeProviderSubscription(
      client, context.barbershop_id, current.asaas_subscription_id
    );
  }
  return jsonResponse({
    status: scheduled.data.status,
    planCode: scheduled.data.plan_code,
    cancelAtPeriodEnd: scheduled.data.cancel_at_period_end,
    cancellationEffectiveAt: scheduled.data.cancellation_effective_at
  }, 200);
};

export const handleUndoCancelSubscription = async (input: PlanChangeInput): Promise<Response> => {
  const { client, context, current, paymentMethod: requestedMethod } = input;
  if (!current || !current.cancel_at_period_end
    || !current.cancellation_effective_at
    || new Date(current.cancellation_effective_at) <= new Date()) {
    return jsonResponse({ code: 'BILLING_CANCELLATION_SCHEDULED' }, 409);
  }
  const paymentMethod = requestedMethod || current.payment_method || 'pix';
  if (!current.asaas_customer_id) {
    // Teste nascido no cadastro, sem recorrência no provedor.
    const undone = await callBillingRpc<ScheduledCancellation>(
      'billing_unschedule_cancellation',
      { p_barbershop_id: context.barbershop_id }
    );
    if (undone.errorCode || !undone.data) {
      return rpcFailure(undone.errorCode || 'BILLING_UNAVAILABLE');
    }
    return jsonResponse({
      status: undone.data.status,
      planCode: undone.data.plan_code,
      cancelAtPeriodEnd: false,
      cancellationEffectiveAt: null
    }, 200);
  }
  const currentPlan = await callBillingRpc<Plan>('billing_get_plan', {
    p_plan_code: current.plan_code
  });
  const billingCycle = current.billing_cycle ?? 'monthly';
  // Desfazer o cancelamento continua o mesmo contrato e ciclo: a
  // recorrência recriada nasce no preço contratado (075), já sem o
  // preço de fundador perdido no cancelamento (082).
  const priceCents = current.contracted_price_cents
    ?? current.price_cents
    ?? currentPlan.data?.price_cents;
  if (!priceCents || priceCents <= 0) {
    return jsonResponse({ code: 'BILLING_PLAN_NOT_SELLABLE' }, 422);
  }
  // Reserva atômica antes de recriar a recorrência (migração 061):
  // desfazer simultâneo é recusado sem criar uma segunda recorrência
  // cobrando sem registro. A gravação apaga a reserva; falha libera.
  const reserveError = await reserveProviderOperation(
    context.barbershop_id, 'undo_cancel', current.plan_code, paymentMethod
  );
  if (reserveError) return rpcFailure(reserveError);
  // Sem confirmação de que a recorrência antiga foi excluída no
  // provedor (074), encerra a antiga primeiro (404 = já encerrada):
  // recriar sem isso pode deixar duas recorrências cobrando juntas.
  // Falha aborta o desfazer sem recriar, com pendência registrada.
  // Com a confirmação gravada, o fluxo segue como antes.
  if (current.asaas_subscription_id && !current.provider_canceled_at) {
    try {
      await closeProviderSubscription(
        client, context.barbershop_id, current.asaas_subscription_id
      );
    } catch (error) {
      await releaseProviderOperation(context.barbershop_id);
      throw error;
    }
  }
  let recreated: { id: string };
  try {
    recreated = await client.createSubscription({
      customerId: current.asaas_customer_id,
      billingType: billingTypeFor(paymentMethod),
      value: priceCents / 100,
      cycle: asaasCycleFor(billingCycle),
      nextDueDate: isoDate(new Date(current.cancellation_effective_at)),
      description: `Job & Comissões — plano ${currentPlan.data?.name || current.plan_code} (${context.barbershop_name})`,
      externalReference: context.barbershop_id
    });
  } catch (error) {
    await releaseProviderOperation(context.barbershop_id);
    throw error;
  }
  const saved = await callBillingRpc<{ status: string; plan_code: string }>(
    'billing_upsert_subscription',
    {
      p_barbershop_id: context.barbershop_id,
      p_plan_code: current.plan_code,
      p_status: current.status,
      p_trial_started_at: current.trial_started_at,
      p_trial_ends_at: current.trial_ends_at,
      p_current_period_started_at: current.current_period_started_at,
      p_current_period_ends_at: current.current_period_ends_at,
      p_payment_method: paymentMethod,
      p_asaas_customer_id: current.asaas_customer_id,
      p_asaas_subscription_id: recreated.id,
      ...(current.billing_cycle ? {
        p_billing_cycle: billingCycle,
        p_contracted_price_cents: priceCents,
        p_founder_locked: current.founder_locked ?? false
      } : {})
    }
  );
  if (saved.errorCode || !saved.data) {
    await cancelOrphanSubscription(client, recreated.id);
    await releaseProviderOperation(context.barbershop_id);
    return rpcFailure(saved.errorCode || 'BILLING_UNAVAILABLE');
  }
  return jsonResponse({
    status: saved.data.status,
    planCode: saved.data.plan_code,
    paymentMethod,
    priceCents,
    billingCycle,
    cancelAtPeriodEnd: false,
    cancellationEffectiveAt: null
  }, 200);
};

