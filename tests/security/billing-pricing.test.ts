import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAsaasClient } from '../../api/billing/_asaas';
import {
  founderOfferEndsAt,
  isFounderOfferActive,
  planPricingReady,
  resolvePlanPrice
} from '../../api/billing/_pricing';
import type { Plan } from '../../api/billing/_billingTypes';

/**
 * Precificação por ciclo e fundador (082): oferta só enquanto
 * FOUNDER_OFFER_ENDS_AT estiver vigente no servidor; ausente ou
 * inválida cobra o preço normal. Catálogo sem preços por ciclo
 * (antes da migração) não resolve preço: degrada sem cobrar.
 */

const essencial: Plan = {
  code: 'essencial', name: 'Essencial', price_cents: 5990,
  monthly_price_cents: 5990, annual_price_cents: 59900,
  founder_monthly_price_cents: 4990, founder_annual_price_cents: 49900,
  min_barbers: 1, max_barbers: 2, trial_days: 14, self_serve: true
};
const rede: Plan = {
  code: 'rede', name: 'Rede', price_cents: 12990,
  monthly_price_cents: 12990, annual_price_cents: 129900,
  founder_monthly_price_cents: null, founder_annual_price_cents: null,
  min_barbers: 6, max_barbers: null, trial_days: 0, self_serve: false
};
const now = new Date('2027-01-02T12:00:00Z');

describe('oferta de fundador no servidor', () => {
  it('vigente só antes da data configurada', () => {
    const env = { FOUNDER_OFFER_ENDS_AT: '2027-02-01T00:00:00Z' };
    expect(isFounderOfferActive(now, env)).toBe(true);
    expect(isFounderOfferActive(new Date('2027-02-01T00:00:00Z'), env)).toBe(false);
    expect(founderOfferEndsAt(env)?.toISOString()).toBe('2027-02-01T00:00:00.000Z');
  });

  it('ausente ou inválida encerra a oferta (preço normal)', () => {
    expect(isFounderOfferActive(now, {})).toBe(false);
    expect(isFounderOfferActive(now, { FOUNDER_OFFER_ENDS_AT: 'amanhã' })).toBe(false);
    expect(resolvePlanPrice(essencial, 'monthly', now, {}))
      .toEqual({ priceCents: 5990, founderLocked: false });
  });

  it('fundador travado no retrato mensal e anual enquanto vigente', () => {
    const env = { FOUNDER_OFFER_ENDS_AT: '2027-02-01T00:00:00Z' };
    expect(resolvePlanPrice(essencial, 'monthly', now, env))
      .toEqual({ priceCents: 4990, founderLocked: true });
    expect(resolvePlanPrice(essencial, 'annual', now, env))
      .toEqual({ priceCents: 49900, founderLocked: true });
  });

  it('Rede não tem preço de fundador', () => {
    const env = { FOUNDER_OFFER_ENDS_AT: '2027-02-01T00:00:00Z' };
    expect(resolvePlanPrice(rede, 'annual', now, env))
      .toEqual({ priceCents: 129900, founderLocked: false });
  });

  it('catálogo antes da migração não resolve preço', () => {
    const legacy: Plan = {
      code: 'essencial', name: 'Essencial', price_cents: 4990,
      max_barbers: 2, trial_days: 14
    };
    expect(planPricingReady(legacy)).toBe(false);
    expect(resolvePlanPrice(legacy, 'monthly', now, {})).toBeNull();
    expect(planPricingReady(essencial)).toBe(true);
  });
});

describe('ciclo anual no provedor', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('assinatura anual nasce YEARLY e atualização mantém o ciclo', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ id: 'sub_anual' }), { status: 200 });
    });
    const client = createAsaasClient(
      { apiKey: 'chave-teste', environment: 'sandbox', baseUrl: 'https://api-sandbox.asaas.com/v3' },
      fetchFn as unknown as typeof fetch
    );
    await client.createSubscription({
      customerId: 'cus_1', billingType: 'PIX', value: 599,
      cycle: 'YEARLY', nextDueDate: '2027-01-16',
      description: 'plano anual', externalReference: 'loja-1'
    });
    await client.updateSubscription('sub_anual', {
      billingType: 'PIX', value: 899, cycle: 'YEARLY',
      updatePendingPayments: true
    });
    expect(calls[0].body).toMatchObject({ cycle: 'YEARLY', value: 599 });
    expect(calls[1].body).toMatchObject({
      cycle: 'YEARLY', value: 899, updatePendingPayments: true
    });
  });
});
