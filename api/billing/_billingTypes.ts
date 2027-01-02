import type { AsaasBillingType, AsaasClient } from './_asaas.js';
import { callBillingRpc, jsonResponse } from './_shared.js';

/**
 * Troca de plano e cancelamento do dono (migração 059).
 *
 * Upgrade em ciclo pago agenda no banco, cobra a diferença proporcional
 * ao tempo restante em cobrança avulsa e o plano maior só vale após a
 * confirmação do pagamento no webhook; diferença abaixo de R$ 5,00
 * (mínimo do provedor, migração 076) não gera cobrança avulsa e o
 * upgrade fica agendado para a renovação, sem cobrança extra agora.
 * Downgrade fica agendado para a
 * renovação, sem crédito e sem perder o teto atual no ciclo pago.
 * Cancelamento agenda primeiro no banco para o fim do teste/período
 * pago e só depois encerra a recorrência no provedor, para o evento de
 * exclusão não antecipar o fim do acesso já pago; depois da data
 * efetiva valem tolerância de 3 dias e bloqueio suave. Desfazer o
 * cancelamento recria a recorrência com a próxima cobrança na data
 * efetiva. Antes da migração, trocar ou cancelar responde
 * indisponível sem tocar no provedor, em vez de aplicar a regra antiga.
 * Criar cobrança no provedor (recriar a recorrência ao desfazer o
 * cancelamento ou gerar a diferença proporcional) reserva a barbearia
 * no banco antes da chamada (migração 061): tentativa simultânea é
 * recusada sem criar uma segunda cobrança. Antes da migração, essas
 * operações respondem indisponível sem tocar no provedor.
 */

export type PaymentMethod = 'pix' | 'credit_card';

export type OwnerContext = {
  barbershop_id: string;
  barbershop_name: string;
  owner_name: string | null;
  active_barbers: number;
  subscription: {
    status: string;
    plan_code: string;
    payment_method: PaymentMethod | null;
    asaas_customer_id: string | null;
    asaas_subscription_id: string | null;
    trial_started_at: string | null;
    trial_ends_at: string | null;
    current_period_started_at: string | null;
    current_period_ends_at: string | null;
    price_cents?: number | null;
    cancel_at_period_end?: boolean;
    cancellation_effective_at?: string | null;
    pending_plan_code?: string | null;
    pending_plan_kind?: 'upgrade_proration' | 'upgrade_renewal' | 'downgrade_renewal' | null;
    pending_plan_effective_at?: string | null;
    proration_amount_cents?: number | null;
    proration_payment_id?: string | null;
    proration_invoice_url?: string | null;
    /** Encerramento da recorrência confirmado no provedor (074). */
    provider_canceled_at?: string | null;
    /** Preço contratado da assinatura (075); ausente antes da migração. */
    contracted_price_cents?: number | null;
    /** Preço do plano alvo da troca agendada (075). */
    pending_plan_price_cents?: number | null;
    /** Ciclo contratado (082); ausente antes da migração. */
    billing_cycle?: 'monthly' | 'annual';
    /** Preço de fundador travado no retrato (082). */
    founder_locked?: boolean;
    pending_billing_cycle?: 'monthly' | 'annual' | null;
    pending_founder_locked?: boolean;
  } | null;
};

export type Plan = {
  code: string;
  name: string;
  price_cents: number | null;
  max_barbers: number | null;
  trial_days: number | null;
  /** Preços por ciclo e recursos (082); ausentes antes da migração. */
  monthly_price_cents?: number | null;
  annual_price_cents?: number | null;
  founder_monthly_price_cents?: number | null;
  founder_annual_price_cents?: number | null;
  min_barbers?: number | null;
  includes_loyalty?: boolean;
  includes_wallet?: boolean;
  includes_google_reviews?: boolean;
  /** false = contratação por contato (Rede), nunca pelo painel. */
  self_serve?: boolean;
};

export type PlanChangeInput = {
  client: AsaasClient;
  context: OwnerContext;
  current: OwnerContext['subscription'];
  paymentMethod?: PaymentMethod;
  /** Ciclo alvo da troca (082); ausente = mensal. */
  billingCycle?: 'monthly' | 'annual';
  /** Retrato alvo resolvido no servidor (normal ou fundador). */
  targetPriceCents?: number;
  targetFounderLocked?: boolean;
};

export type ScheduledPlanChange = {
  status: string;
  plan_code: string;
  pending_plan_code: string | null;
  pending_plan_kind: 'upgrade_proration' | 'upgrade_renewal' | 'downgrade_renewal' | null;
  pending_plan_effective_at: string | null;
  proration_amount_cents: number | null;
  proration_payment_id: string | null;
  proration_invoice_url: string | null;
  contracted_price_cents?: number | null;
  pending_plan_price_cents?: number | null;
  billing_cycle?: 'monthly' | 'annual';
  pending_billing_cycle?: 'monthly' | 'annual' | null;
  pending_founder_locked?: boolean;
  already_scheduled?: boolean;
};

export type ScheduledCancellation = {
  status: string;
  plan_code: string;
  cancel_at_period_end: boolean;
  cancellation_effective_at: string | null;
  already_scheduled?: boolean;
};

export const TRIAL_PLAN_CODE = 'essencial';

export const billingTypeFor = (method: PaymentMethod): AsaasBillingType => (
  method === 'pix' ? 'PIX' : 'CREDIT_CARD'
);

export const isoDate = (date: Date): string => date.toISOString().slice(0, 10);

export const billingRpcFailure = (errorCode: string): Response => {
  if (errorCode === 'BILLING_BARBER_LIMIT_EXCEEDED'
    || errorCode === 'BILLING_PLAN_NOT_SELLABLE'
    || errorCode === 'BILLING_PLAN_CONTACT_REQUIRED'
    || errorCode === 'BILLING_PLAN_CHANGE_NOT_ALLOWED') {
    return jsonResponse({ code: errorCode }, 422);
  }
  if (errorCode === 'BILLING_SUBSCRIPTION_NOT_FOUND'
    || errorCode === 'BILLING_SUBSCRIPTION_EXISTS'
    || errorCode === 'BILLING_SUBSCRIPTION_IN_PROGRESS'
    || errorCode === 'BILLING_CANCELLATION_SCHEDULED'
    || errorCode === 'BILLING_PENDING_PLAN_CHANGE'
    || errorCode === 'BILLING_FOUNDING_PARTNER') {
    return jsonResponse({ code: errorCode }, 409);
  }
  return jsonResponse({ code: 'BILLING_UNAVAILABLE' }, 503);
};



/**
 * Reserva atômica da barbearia antes de criar cobrança no provedor
 * (migração 061). Devolve o código de erro da RPC, ou null com a
 * reserva concedida; quem chama libera em qualquer falha e a gravação
 * que conclui a operação apaga a reserva na mesma transação.
 */
export const reserveProviderOperation = async (
  barbershopId: string,
  operation: 'undo_cancel' | 'proration',
  planCode: string,
  paymentMethod: PaymentMethod
): Promise<string | null> => {
  const reservation = await callBillingRpc<{ reserved: boolean }>(
    'billing_reserve_provider_operation',
    {
      p_barbershop_id: barbershopId,
      p_operation: operation,
      p_plan_code: planCode,
      p_payment_method: paymentMethod
    }
  );
  if (reservation.errorCode || !reservation.data?.reserved) {
    return reservation.errorCode || 'BILLING_UNAVAILABLE';
  }
  return null;
};

/** Libera a reserva da operação após falha; repetir é inofensivo. */
export const releaseProviderOperation = async (
  barbershopId: string
): Promise<void> => {
  // Falha aqui não mascara o erro principal: a reserva expira
  // sozinha em 15 minutos (061).
  await callBillingRpc('billing_release_subscription_reservation', {
    p_barbershop_id: barbershopId
  });
};
