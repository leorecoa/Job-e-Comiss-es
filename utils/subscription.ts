/**
 * Cobrança (etapa E1) — lógica pura de planos e estado efetivo da assinatura.
 *
 * Espelha a regra do banco em
 * supabase/migrations/20260809004300_billing_foundation.sql
 * (private.effective_subscription_status). O banco é a autoridade; esta cópia
 * serve para a interface mostrar o mesmo estado sem nova consulta.
 *
 * Planos aprovados: Essencial R$ 49,90/mês (1–2 barbeiros), Equipe
 * R$ 79,90/mês (3–5 barbeiros), teste grátis de 14 dias sem cartão,
 * tolerância de 3 dias após o vencimento e bloqueio suave depois disso
 * (agenda visível, sem novos agendamentos até pagar).
 */

export const TRIAL_DAYS = 14;
export const GRACE_DAYS = 3;
export const DATA_RETENTION_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export type PlanCode = 'essencial' | 'equipe';

export type SubscriptionPlan = {
  code: PlanCode;
  name: string;
  priceCents: number;
  maxBarbers: number;
  trialDays: number;
};

export const SUBSCRIPTION_PLANS: Record<PlanCode, SubscriptionPlan> = {
  essencial: { code: 'essencial', name: 'Essencial', priceCents: 4990, maxBarbers: 2, trialDays: TRIAL_DAYS },
  equipe: { code: 'equipe', name: 'Equipe', priceCents: 7990, maxBarbers: 5, trialDays: TRIAL_DAYS }
};

export const getSubscriptionPlan = (planCode: string | null | undefined): SubscriptionPlan | null =>
  planCode === 'essencial' || planCode === 'equipe' ? SUBSCRIPTION_PLANS[planCode] : null;

/** Limite de barbeiros do plano; null para plano legado/desconhecido (sem limite definido). */
export const maxBarbersForPlan = (planCode: string | null | undefined): number | null =>
  getSubscriptionPlan(planCode)?.maxBarbers ?? null;

/** true se a quantidade de barbeiros cabe no plano. Plano sem limite definido aceita. */
export const isWithinBarberLimit = (planCode: string | null | undefined, barberCount: number): boolean => {
  const max = maxBarbersForPlan(planCode);
  return max === null || barberCount <= max;
};

/** Plano mínimo para uma equipe desse tamanho; null se passar do maior plano. */
export const planForBarberCount = (barberCount: number): PlanCode | null => {
  if (barberCount <= SUBSCRIPTION_PLANS.essencial.maxBarbers) return 'essencial';
  if (barberCount <= SUBSCRIPTION_PLANS.equipe.maxBarbers) return 'equipe';
  return null;
};

/** Estados gravados em tenant_subscriptions.status (035 + E1). */
export type PersistedSubscriptionStatus =
  | 'pending' | 'trialing' | 'active' | 'past_due' | 'blocked' | 'paused' | 'canceled';

/** Estado efetivo calculado a partir das datas. `unassigned` = sem assinatura (grandfather). */
export type EffectiveSubscriptionStatus =
  | 'unassigned' | 'pending' | 'trial' | 'active' | 'past_due' | 'blocked' | 'canceled';

export type SubscriptionDates = {
  status: PersistedSubscriptionStatus | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  graceUntil: string | null;
};

const toTime = (value: string | null): number | null => {
  if (value === null) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
};

/** Fim do teste grátis: início + 14 dias. */
export const trialEndsAt = (startedAt: Date): Date => new Date(startedAt.getTime() + TRIAL_DAYS * DAY_MS);

/** Fim da tolerância: vencimento + 3 dias. */
export const graceUntil = (dueAt: Date): Date => new Date(dueAt.getTime() + GRACE_DAYS * DAY_MS);

/** Cancelou: dados mantidos até cancelamento + 30 dias. */
export const dataRetentionUntil = (canceledAt: Date): Date =>
  new Date(canceledAt.getTime() + DATA_RETENTION_DAYS * DAY_MS);

/**
 * Estado efetivo no instante `now`. Fronteiras [início, fim): no instante
 * exato do vencimento já é past_due; no instante exato do fim da tolerância
 * já é blocked. Datas inválidas/ausentes onde são obrigatórias tratam como
 * vencidas (fail-closed), nunca como ativas.
 */
export const resolveEffectiveSubscriptionStatus = (
  subscription: SubscriptionDates,
  now: Date
): EffectiveSubscriptionStatus => {
  const { status } = subscription;
  if (status === null) return 'unassigned';
  if (status === 'canceled') return 'canceled';
  if (status === 'pending') return 'pending';
  if (status === 'blocked' || status === 'paused') return 'blocked';

  const at = now.getTime();
  let due: number | null;
  if (status === 'trialing') {
    const started = toTime(subscription.trialStartedAt);
    const ends = toTime(subscription.trialEndsAt);
    if (started !== null && at < started) return 'pending';
    if (ends !== null && at < ends) return 'trial';
    due = ends;
  } else if (status === 'active') {
    const periodEnd = toTime(subscription.currentPeriodEnd);
    if (subscription.currentPeriodEnd === null || (periodEnd !== null && at < periodEnd)) return 'active';
    due = periodEnd;
  } else {
    // past_due gravado (webhook da E2)
    due = toTime(subscription.currentPeriodEnd) ?? toTime(subscription.trialEndsAt);
    if (due === null && subscription.graceUntil === null) return 'past_due';
  }

  const grace = toTime(subscription.graceUntil) ?? (due === null ? null : due + GRACE_DAYS * DAY_MS);
  return grace !== null && at < grace ? 'past_due' : 'blocked';
};

/** Bloqueio suave: só blocked/canceled/pending impedem novos agendamentos. */
export const canCreateNewAppointments = (effective: EffectiveSubscriptionStatus): boolean =>
  effective === 'unassigned' || effective === 'trial' || effective === 'active' || effective === 'past_due';
