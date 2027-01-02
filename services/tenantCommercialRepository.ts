import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { OperationalError } from '../utils/operationalError';
import type { BillingCycle, EffectiveSubscriptionStatus } from '../utils/subscription';

const statuses = ['unassigned', 'pending', 'trialing', 'active', 'past_due', 'blocked', 'paused', 'canceled'] as const;
export type TenantCommercialStatus = typeof statuses[number];
export type TenantCommercialState = {
  status: TenantCommercialStatus;
  planCode: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
};

const GENERIC_ERROR = 'Estado comercial indisponível. Tente novamente.';
const FORBIDDEN = 'TENANT_COMMERCIAL_STATE_FORBIDDEN';
const nullableString = (value: unknown): value is string | null => value === null || typeof value === 'string';

export const getTenantCommercialState = async (): Promise<TenantCommercialState> => {
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) {
    throw new OperationalError(GENERIC_ERROR);
  }
  try {
    const { data, error } = await supabase.rpc('get_tenant_commercial_state');
    if (error) throw error;
    const row: unknown = Array.isArray(data) && data.length === 1 ? data[0] : null;
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error();
    const record = row as Record<string, unknown>;
    const { status, plan_code, trial_started_at, trial_ends_at, current_period_start, current_period_end } = record;
    if (typeof status !== 'string' || !statuses.includes(status as TenantCommercialStatus)
      || !nullableString(plan_code) || !nullableString(trial_started_at)
      || !nullableString(trial_ends_at) || !nullableString(current_period_start)
      || !nullableString(current_period_end)) throw new Error();
    if (status === 'unassigned' && [plan_code, trial_started_at, trial_ends_at, current_period_start, current_period_end]
      .some(value => value !== null)) throw new Error();
    return {
      status: status as TenantCommercialStatus,
      planCode: plan_code,
      trialStartedAt: trial_started_at,
      trialEndsAt: trial_ends_at,
      currentPeriodStart: current_period_start,
      currentPeriodEnd: current_period_end
    };
  } catch (error) {
    // P0001 carries the domain code in message; never propagate raw provider details.
    const forbidden = (error as { message?: unknown } | null)?.message === FORBIDDEN;
    throw new OperationalError(forbidden ? 'Sua sessão não pode consultar o estado comercial.' : GENERIC_ERROR, {
      publicCode: forbidden ? FORBIDDEN : undefined
    });
  }
};

/**
 * Cobrança (E1): estado da assinatura do dono já com o estado efetivo
 * calculado no banco (trial/tolerância/bloqueio). IDs do Asaas nunca vêm
 * para o navegador. Sem assinatura = unassigned: anomalia após a migração
 * 056, sem acesso livre e com teto do Essencial (migração 057).
 */
const effectiveStatuses = ['unassigned', 'pending', 'trial', 'active', 'past_due', 'blocked', 'canceled'] as const;
const paymentMethods = ['pix', 'credit_card'] as const;
export type SubscriptionPaymentMethod = typeof paymentMethods[number];
export type TenantSubscriptionState = {
  status: TenantCommercialStatus;
  effectiveStatus: EffectiveSubscriptionStatus;
  planCode: string | null;
  planName: string | null;
  priceCents: number | null;
  maxBarbers: number | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  graceUntil: string | null;
  paymentMethod: SubscriptionPaymentMethod | null;
  canCreateNewAppointments: boolean;
  evaluatedAt: string;
  /** Cancelamento agendado para o fim do teste/período pago (059). */
  cancelAtPeriodEnd?: boolean;
  cancellationEffectiveAt?: string | null;
  /** Troca agendada: upgrade aguardando diferença ou downgrade na renovação. */
  pendingPlanCode?: string | null;
  pendingPlanKind?: 'upgrade_proration' | 'upgrade_renewal' | 'downgrade_renewal' | null;
  pendingPlanEffectiveAt?: string | null;
  /** Preço do plano alvo da troca agendada (075). */
  pendingPlanPriceCents?: number | null;
  prorationAmountCents?: number | null;
  prorationInvoiceUrl?: string | null;
  /** Ciclo contratado e preço de fundador travado (082). */
  billingCycle?: BillingCycle | null;
  founderLocked?: boolean;
  pendingBillingCycle?: BillingCycle | null;
  /** Recursos do plano vigente (082); ausentes antes da migração. */
  includesLoyalty?: boolean;
  includesWallet?: boolean;
  includesGoogleReviews?: boolean;
};

const SUBSCRIPTION_GENERIC_ERROR = 'Estado da assinatura indisponível. Tente novamente.';
const SUBSCRIPTION_FORBIDDEN = 'TENANT_SUBSCRIPTION_STATE_FORBIDDEN';
const nullableNonNegativeInt = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0);

export const getTenantSubscriptionState = async (): Promise<TenantSubscriptionState> => {
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) {
    throw new OperationalError(SUBSCRIPTION_GENERIC_ERROR);
  }
  try {
    const { data, error } = await supabase.rpc('get_tenant_subscription_state');
    if (error) throw error;
    const row: unknown = Array.isArray(data) && data.length === 1 ? data[0] : null;
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error();
    const record = row as Record<string, unknown>;
    const {
      status, effective_status, plan_code, plan_name, price_cents, max_barbers,
      trial_ends_at, current_period_end, grace_until, payment_method,
      can_create_new_appointments, evaluated_at,
      cancel_at_period_end, cancellation_effective_at,
      pending_plan_code, pending_plan_kind, pending_plan_effective_at,
      proration_amount_cents, proration_invoice_url,
      pending_plan_price_cents,
      billing_cycle, founder_locked, pending_billing_cycle,
      includes_loyalty, includes_wallet, includes_google_reviews
    } = record;
    // Campos da migração 059: antes dela o banco não os devolve e a
    // leitura degrada para sem agendamento, sem sucesso falso.
    const pendingKind = pending_plan_kind === 'upgrade_proration'
      || pending_plan_kind === 'upgrade_renewal'
      || pending_plan_kind === 'downgrade_renewal' ? pending_plan_kind : null;
    if ((cancel_at_period_end !== undefined
        && typeof cancel_at_period_end !== 'boolean')
      || (cancellation_effective_at !== undefined
        && !nullableString(cancellation_effective_at))
      || (pending_plan_code !== undefined && !nullableString(pending_plan_code))
      || (pending_plan_kind !== undefined && pending_plan_kind !== null
        && pendingKind === null)
      || (pending_plan_effective_at !== undefined
        && !nullableString(pending_plan_effective_at))
      || (proration_amount_cents !== undefined
        && !nullableNonNegativeInt(proration_amount_cents))
      || (proration_invoice_url !== undefined
        && !nullableString(proration_invoice_url))
      || (pending_plan_price_cents !== undefined
        && !nullableNonNegativeInt(pending_plan_price_cents))
      || (billing_cycle !== undefined && billing_cycle !== null
        && billing_cycle !== 'monthly' && billing_cycle !== 'annual')
      || (pending_billing_cycle !== undefined && pending_billing_cycle !== null
        && pending_billing_cycle !== 'monthly' && pending_billing_cycle !== 'annual')
      || (founder_locked !== undefined && typeof founder_locked !== 'boolean')
      || (includes_loyalty !== undefined && typeof includes_loyalty !== 'boolean')
      || (includes_wallet !== undefined && typeof includes_wallet !== 'boolean')
      || (includes_google_reviews !== undefined
        && typeof includes_google_reviews !== 'boolean')) throw new Error();
    if (typeof status !== 'string' || !statuses.includes(status as TenantCommercialStatus)
      || typeof effective_status !== 'string'
      || !effectiveStatuses.includes(effective_status as EffectiveSubscriptionStatus)
      || !nullableString(plan_code) || !nullableString(plan_name)
      || !nullableNonNegativeInt(price_cents) || !nullableNonNegativeInt(max_barbers)
      || !nullableString(trial_ends_at) || !nullableString(current_period_end)
      || !nullableString(grace_until)
      || !(payment_method === null
        || (typeof payment_method === 'string' && paymentMethods.includes(payment_method as SubscriptionPaymentMethod)))
      || typeof can_create_new_appointments !== 'boolean'
      || typeof evaluated_at !== 'string') throw new Error();
    // Transição da migração 057: antes dela o banco devolve teto nulo e
    // acesso liberado para unassigned; depois, teto do Essencial e acesso
    // negado. Ambos são aceitos na leitura e a regra local
    // (canCreateNewAppointments) pausa o agendamento nos dois casos.
    if (status === 'unassigned' && (effective_status !== 'unassigned' || plan_code !== null
      || plan_name !== null || price_cents !== null
      || !(max_barbers === null || max_barbers === 2)
      || trial_ends_at !== null || current_period_end !== null || grace_until !== null
      || payment_method !== null)) throw new Error();
    return {
      status: status as TenantCommercialStatus,
      effectiveStatus: effective_status as EffectiveSubscriptionStatus,
      planCode: plan_code,
      planName: plan_name,
      priceCents: price_cents,
      maxBarbers: max_barbers,
      trialEndsAt: trial_ends_at,
      currentPeriodEnd: current_period_end,
      graceUntil: grace_until,
      paymentMethod: payment_method as SubscriptionPaymentMethod | null,
      canCreateNewAppointments: can_create_new_appointments,
      evaluatedAt: evaluated_at,
      cancelAtPeriodEnd: cancel_at_period_end === true,
      cancellationEffectiveAt: (cancellation_effective_at ?? null) as string | null,
      pendingPlanCode: (pending_plan_code ?? null) as string | null,
      pendingPlanKind: pendingKind,
      pendingPlanEffectiveAt: (pending_plan_effective_at ?? null) as string | null,
      pendingPlanPriceCents: (pending_plan_price_cents ?? null) as number | null,
      prorationAmountCents: (proration_amount_cents ?? null) as number | null,
      prorationInvoiceUrl: (proration_invoice_url ?? null) as string | null,
      billingCycle: (billing_cycle ?? null) as BillingCycle | null,
      founderLocked: founder_locked === true,
      pendingBillingCycle: (pending_billing_cycle ?? null) as BillingCycle | null,
      // Antes da 082 os campos não vêm: undefined mantém o
      // comportamento atual; depois dela o banco decide true/false.
      includesLoyalty: typeof includes_loyalty === 'boolean' ? includes_loyalty : undefined,
      includesWallet: typeof includes_wallet === 'boolean' ? includes_wallet : undefined,
      includesGoogleReviews: typeof includes_google_reviews === 'boolean'
        ? includes_google_reviews : undefined
    };
  } catch (error) {
    const forbidden = (error as { message?: unknown } | null)?.message === SUBSCRIPTION_FORBIDDEN;
    throw new OperationalError(forbidden ? 'Sua sessão não pode consultar a assinatura.' : SUBSCRIPTION_GENERIC_ERROR, {
      publicCode: forbidden ? SUBSCRIPTION_FORBIDDEN : undefined
    });
  }
};

/**
 * Cobrança (E3): leitura mínima de acesso para dono E barbeiro (banner e
 * bloqueio suave na agenda). Não expõe plano/preço/método ao barbeiro —
 * só o estado efetivo e se novos agendamentos estão liberados.
 * Sem assinatura = unassigned, sem acesso livre (migração 057).
 */
export type TenantSubscriptionAccess = {
  effectiveStatus: EffectiveSubscriptionStatus;
  canCreateNewAppointments: boolean;
  trialEndsAt: string | null;
  graceUntil: string | null;
  /** Recursos do plano vigente (082); ausentes antes da migração. */
  includesLoyalty?: boolean;
  includesWallet?: boolean;
  includesGoogleReviews?: boolean;
};

const ACCESS_FORBIDDEN = 'TENANT_SUBSCRIPTION_ACCESS_FORBIDDEN';

export const getTenantSubscriptionAccess = async (): Promise<TenantSubscriptionAccess> => {
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) {
    throw new OperationalError(SUBSCRIPTION_GENERIC_ERROR);
  }
  try {
    const { data, error } = await supabase.rpc('get_tenant_subscription_access');
    if (error) throw error;
    const row: unknown = Array.isArray(data) && data.length === 1 ? data[0] : null;
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error();
    const record = row as Record<string, unknown>;
    const {
      effective_status, can_create_new_appointments, trial_ends_at, grace_until,
      includes_loyalty, includes_wallet, includes_google_reviews
    } = record;
    if (typeof effective_status !== 'string'
      || !effectiveStatuses.includes(effective_status as EffectiveSubscriptionStatus)
      || typeof can_create_new_appointments !== 'boolean'
      || !nullableString(trial_ends_at) || !nullableString(grace_until)
      || (includes_loyalty !== undefined && typeof includes_loyalty !== 'boolean')
      || (includes_wallet !== undefined && typeof includes_wallet !== 'boolean')
      || (includes_google_reviews !== undefined
        && typeof includes_google_reviews !== 'boolean')) throw new Error();
    return {
      effectiveStatus: effective_status as EffectiveSubscriptionStatus,
      canCreateNewAppointments: can_create_new_appointments,
      trialEndsAt: trial_ends_at,
      graceUntil: grace_until,
      // Antes da 082 os campos não vêm: undefined mantém o
      // comportamento atual; depois dela o banco decide true/false.
      includesLoyalty: typeof includes_loyalty === 'boolean' ? includes_loyalty : undefined,
      includesWallet: typeof includes_wallet === 'boolean' ? includes_wallet : undefined,
      includesGoogleReviews: typeof includes_google_reviews === 'boolean'
        ? includes_google_reviews : undefined
    };
  } catch (error) {
    const forbidden = (error as { message?: unknown } | null)?.message === ACCESS_FORBIDDEN;
    throw new OperationalError(forbidden ? 'Sua sessão não pode consultar a assinatura.' : SUBSCRIPTION_GENERIC_ERROR, {
      publicCode: forbidden ? ACCESS_FORBIDDEN : undefined
    });
  }
};
