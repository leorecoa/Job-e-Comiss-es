import type { AsaasBillingType, AsaasClient } from './_asaas.js';
import { jsonResponse } from './_shared.js';

/**
 * Troca de plano e cancelamento do dono (migração 059).
 *
 * Upgrade em ciclo pago agenda no banco, cobra a diferença proporcional
 * ao tempo restante em cobrança avulsa e o plano maior só vale após a
 * confirmação do pagamento no webhook; downgrade fica agendado para a
 * renovação, sem crédito e sem perder o teto atual no ciclo pago.
 * Cancelamento agenda primeiro no banco para o fim do teste/período
 * pago e só depois encerra a recorrência no provedor, para o evento de
 * exclusão não antecipar o fim do acesso já pago; depois da data
 * efetiva valem tolerância de 3 dias e bloqueio suave. Desfazer o
 * cancelamento recria a recorrência com a próxima cobrança na data
 * efetiva. Antes da migração, trocar ou cancelar responde
 * indisponível sem tocar no provedor, em vez de aplicar a regra antiga.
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
    pending_plan_kind?: 'upgrade_proration' | 'downgrade_renewal' | null;
    pending_plan_effective_at?: string | null;
    proration_amount_cents?: number | null;
    proration_payment_id?: string | null;
    proration_invoice_url?: string | null;
  } | null;
};

export type Plan = {
  code: string;
  name: string;
  price_cents: number | null;
  max_barbers: number | null;
  trial_days: number | null;
};

export type PlanChangeInput = {
  client: AsaasClient;
  context: OwnerContext;
  current: OwnerContext['subscription'];
  paymentMethod?: PaymentMethod;
};

export type ScheduledPlanChange = {
  status: string;
  plan_code: string;
  pending_plan_code: string | null;
  pending_plan_kind: 'upgrade_proration' | 'downgrade_renewal' | null;
  pending_plan_effective_at: string | null;
  proration_amount_cents: number | null;
  proration_payment_id: string | null;
  proration_invoice_url: string | null;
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


