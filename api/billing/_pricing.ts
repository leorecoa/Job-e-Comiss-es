import type { Plan } from './_billingTypes.js';

/**
 * Precificação por plano e ciclo (migração 082).
 *
 * O preço contratado é resolvido no servidor a partir do catálogo do
 * banco: mensal ou anual, com preço de fundador somente enquanto
 * FOUNDER_OFFER_ENDS_AT (variável de servidor) estiver vigente.
 * Variável ausente ou inválida = oferta encerrada (preço normal),
 * nunca fundador por engano. Antes da migração o catálogo não traz os
 * preços por ciclo e a resolução devolve null: assinar/trocar degrada
 * indisponível sem tocar no provedor, sem sucesso falso. O banco
 * valida o retrato (só preço normal ou de fundador do plano/ciclo).
 */

export type BillingCycle = 'monthly' | 'annual';

export const isBillingCycle = (value: unknown): value is BillingCycle =>
  value === 'monthly' || value === 'annual';

/** Fim da oferta de fundador configurado no servidor, ou null. */
export const founderOfferEndsAt = (
  env: Record<string, string | undefined> = process.env
): Date | null => {
  const raw = env.FOUNDER_OFFER_ENDS_AT?.trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
};

export const isFounderOfferActive = (
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env
): boolean => {
  const endsAt = founderOfferEndsAt(env);
  return endsAt !== null && now.getTime() < endsAt.getTime();
};

const validCents = (value: unknown): number | null => (
  typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : null
);

/** Catálogo já traz os preços por ciclo (migração 082 aplicada). */
export const planPricingReady = (plan: Plan): boolean =>
  validCents(plan.monthly_price_cents) !== null
  && validCents(plan.annual_price_cents) !== null;

export type ResolvedPlanPrice = {
  priceCents: number;
  founderLocked: boolean;
};

/**
 * Preço para um novo contrato/troca: fundador travado no retrato
 * enquanto a oferta estiver vigente; fora dela, preço normal.
 * Plano sem preço de fundador (Rede) sempre paga o normal.
 */
export const resolvePlanPrice = (
  plan: Plan,
  cycle: BillingCycle,
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env
): ResolvedPlanPrice | null => {
  const normal = validCents(
    cycle === 'annual' ? plan.annual_price_cents : plan.monthly_price_cents
  );
  if (normal === null) return null;
  const founder = validCents(
    cycle === 'annual'
      ? plan.founder_annual_price_cents
      : plan.founder_monthly_price_cents
  );
  if (founder !== null && isFounderOfferActive(now, env)) {
    return { priceCents: founder, founderLocked: true };
  }
  return { priceCents: normal, founderLocked: false };
};
