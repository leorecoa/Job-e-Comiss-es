/**
 * Catálogo de planos (migração 082): preços por ciclo, preço de
 * fundador, faixa de barbeiros e recursos por plano. O banco é a
 * autoridade; esta cópia alimenta a interface.
 */

export type PlanCode = 'essencial' | 'equipe' | 'rede';
export type BillingCycle = 'monthly' | 'annual';
export type PlanFeature = 'loyalty' | 'wallet' | 'google_reviews';

export type SubscriptionPlan = {
  code: PlanCode;
  name: string;
  /** Preço mensal vigente (compatibilidade de exibição). */
  priceCents: number;
  monthlyPriceCents: number;
  annualPriceCents: number;
  founderMonthlyPriceCents: number | null;
  founderAnnualPriceCents: number | null;
  minBarbers: number;
  maxBarbers: number | null;
  trialDays: number;
  includesLoyalty: boolean;
  includesWallet: boolean;
  includesGoogleReviews: boolean;
  selfServe: boolean;
};

export const SUBSCRIPTION_PLANS: Record<PlanCode, SubscriptionPlan> = {
  essencial: {
    code: 'essencial', name: 'Essencial', priceCents: 5990,
    monthlyPriceCents: 5990, annualPriceCents: 59900,
    founderMonthlyPriceCents: 4990, founderAnnualPriceCents: 49900,
    minBarbers: 1, maxBarbers: 2, trialDays: TRIAL_DAYS,
    includesLoyalty: false, includesWallet: false,
    includesGoogleReviews: false, selfServe: true
  },
  equipe: {
    code: 'equipe', name: 'Equipe', priceCents: 8990,
    monthlyPriceCents: 8990, annualPriceCents: 89900,
    founderMonthlyPriceCents: 7990, founderAnnualPriceCents: 79900,
    minBarbers: 3, maxBarbers: 5, trialDays: 0,
    includesLoyalty: true, includesWallet: true,
    includesGoogleReviews: true, selfServe: true
  },
  rede: {
    code: 'rede', name: 'Rede', priceCents: 12990,
    monthlyPriceCents: 12990, annualPriceCents: 129900,
    founderMonthlyPriceCents: null, founderAnnualPriceCents: null,
    minBarbers: 6, maxBarbers: null, trialDays: 0,
    includesLoyalty: true, includesWallet: true,
    includesGoogleReviews: true, selfServe: false
  }
};

export const getSubscriptionPlan = (planCode: string | null | undefined): SubscriptionPlan | null =>
  planCode === 'essencial' || planCode === 'equipe' || planCode === 'rede'
    ? SUBSCRIPTION_PLANS[planCode]
    : null;

/** Parceira fundadora: sem cobrança e sem limite de barbeiros. */
export const FOUNDING_PARTNER_PLAN_CODE = 'founding_partner';

/** Preço do plano no ciclo; fundador só com a oferta vigente. */
export const planPriceCents = (
  plan: SubscriptionPlan,
  cycle: BillingCycle,
  founderOfferActive: boolean
): number => {
  if (founderOfferActive) {
    const founder = cycle === 'annual'
      ? plan.founderAnnualPriceCents
      : plan.founderMonthlyPriceCents;
    if (founder !== null) return founder;
  }
  return cycle === 'annual' ? plan.annualPriceCents : plan.monthlyPriceCents;
};

/**
 * Limite de barbeiros do plano. Fundadora e Rede não têm teto (null);
 * sem assinatura ou plano desconhecido vale o teto do Essencial,
 * nunca ilimitado (migração 057).
 */
export const maxBarbersForPlan = (planCode: string | null | undefined): number | null => {
  if (planCode === FOUNDING_PARTNER_PLAN_CODE) return null;
  const plan = getSubscriptionPlan(planCode);
  return plan ? plan.maxBarbers : SUBSCRIPTION_PLANS.essencial.maxBarbers;
};

/** true se a quantidade de barbeiros cabe no plano. */
export const isWithinBarberLimit = (planCode: string | null | undefined, barberCount: number): boolean => {
  const max = maxBarbersForPlan(planCode);
  return max === null || barberCount <= max;
};

/** Plano mínimo para uma equipe desse tamanho (6+ = Rede, por contato). */
export const planForBarberCount = (barberCount: number): PlanCode => {
  if (barberCount <= 2) return 'essencial';
  if (barberCount <= 5) return 'equipe';
  return 'rede';
};

