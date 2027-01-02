import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), online: true, local: false, client: true }));
vi.mock('../../lib/supabase', () => ({
  get isSupabaseConfigured() { return mocks.online; },
  get shouldUseLocalFallback() { return mocks.local; },
  get supabase() { return mocks.client ? { rpc: mocks.rpc, from: mocks.from } : null; }
}));
import { getTenantSubscriptionAccess, getTenantSubscriptionState } from '../../services/tenantCommercialRepository';
import { OperationalError } from '../../utils/operationalError';

const unassigned = {
  status: 'unassigned', effective_status: 'unassigned', plan_code: null, plan_name: null,
  price_cents: null, max_barbers: 2, trial_ends_at: null, current_period_end: null,
  grace_until: null, payment_method: null, can_create_new_appointments: false,
  evaluated_at: '2027-01-01T00:00:00Z'
};
const pastDue = {
  status: 'active', effective_status: 'past_due', plan_code: 'essencial', plan_name: 'Essencial',
  price_cents: 4990, max_barbers: 2, trial_ends_at: null,
  current_period_end: '2027-02-01T00:00:00Z', grace_until: '2027-02-04T00:00:00Z',
  payment_method: 'pix', can_create_new_appointments: true, evaluated_at: '2027-02-02T00:00:00Z'
};

describe('tenant subscription repository (E1)', () => {
  beforeEach(() => {
    vi.resetAllMocks(); mocks.online = true; mocks.local = false; mocks.client = true;
  });
  afterEach(() => {
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('lê unassigned sem acesso livre, com teto do Essencial e sem expor IDs do Asaas', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ ...unassigned, asaas_subscription_id: 'sub_x' }], error: null });
    const state = await getTenantSubscriptionState();
    expect(state).toEqual({
      status: 'unassigned', effectiveStatus: 'unassigned', planCode: null, planName: null,
      priceCents: null, maxBarbers: 2, trialEndsAt: null, currentPeriodEnd: null,
      graceUntil: null, paymentMethod: null, canCreateNewAppointments: false,
      evaluatedAt: unassigned.evaluated_at,
      cancelAtPeriodEnd: false, cancellationEffectiveAt: null, pendingPlanCode: null,
      pendingPlanKind: null, pendingPlanEffectiveAt: null, pendingPlanPriceCents: null,
      prorationAmountCents: null, prorationInvoiceUrl: null,
      billingCycle: null, founderLocked: false, pendingBillingCycle: null,
      includesLoyalty: undefined, includesWallet: undefined,
      includesGoogleReviews: undefined
    });
    expect(state).not.toHaveProperty('asaasSubscriptionId');
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('get_tenant_subscription_state');
  });

  it('mapeia past_due com plano, preço, limite e método Pix', async () => {
    mocks.rpc.mockResolvedValue({ data: [pastDue], error: null });
    expect(await getTenantSubscriptionState()).toMatchObject({
      status: 'active', effectiveStatus: 'past_due', planCode: 'essencial',
      priceCents: 4990, maxBarbers: 2, paymentMethod: 'pix', canCreateNewAppointments: true
    });
  });

  it('mapeia cancelamento e troca agendados sem expor IDs do provedor', async () => {
    mocks.rpc.mockResolvedValue({ data: [{
      ...pastDue, effective_status: 'active', can_create_new_appointments: true,
      cancel_at_period_end: true, cancellation_effective_at: '2027-02-01T00:00:00Z',
      pending_plan_code: 'equipe', pending_plan_kind: 'upgrade_proration',
      pending_plan_effective_at: '2027-02-01T00:00:00Z', pending_plan_price_cents: 7990,
      proration_amount_cents: 1500,
      proration_invoice_url: 'https://example.com/fatura', asaas_subscription_id: 'sub_x'
    }], error: null });
    const state = await getTenantSubscriptionState();
    expect(state).toMatchObject({
      cancelAtPeriodEnd: true, cancellationEffectiveAt: '2027-02-01T00:00:00Z',
      pendingPlanCode: 'equipe', pendingPlanKind: 'upgrade_proration',
      pendingPlanEffectiveAt: '2027-02-01T00:00:00Z', pendingPlanPriceCents: 7990,
      prorationAmountCents: 1500,
      prorationInvoiceUrl: 'https://example.com/fatura'
    });
    expect(state).not.toHaveProperty('asaasSubscriptionId');
  });

  it('mapeia ciclo, fundador e recursos da migração 082', async () => {
    mocks.rpc.mockResolvedValue({ data: [{
      ...pastDue, plan_code: 'equipe', plan_name: 'Equipe', price_cents: 79900,
      max_barbers: 5, billing_cycle: 'annual', founder_locked: true,
      pending_billing_cycle: 'monthly',
      includes_loyalty: true, includes_wallet: true,
      includes_google_reviews: true
    }], error: null });
    expect(await getTenantSubscriptionState()).toMatchObject({
      billingCycle: 'annual', founderLocked: true,
      pendingBillingCycle: 'monthly',
      includesLoyalty: true, includesWallet: true,
      includesGoogleReviews: true
    });
  });

  it.each([null, [], [unassigned, unassigned], unassigned,
    [{ ...pastDue, effective_status: 'trial_expired' }],
    [{ ...pastDue, payment_method: 'boleto' }],
    [{ ...pastDue, price_cents: 49.9 }],
    [{ ...pastDue, can_create_new_appointments: 'yes' }],
    [{ ...unassigned, plan_code: 'essencial' }],
    [{ ...unassigned, max_barbers: 5 }]])(
    'rejeita resultado inválido %# em vez de inventar estado', async data => {
      mocks.rpc.mockResolvedValue({ data, error: null });
      await expect(getTenantSubscriptionState()).rejects.toBeInstanceOf(OperationalError);
    });

  it('preserva só o código de autorização conhecido', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: {
      code: 'P0001', message: 'TENANT_SUBSCRIPTION_STATE_FORBIDDEN', details: 'private'
    } });
    const error = await getTenantSubscriptionState().catch(e => e);
    expect(error).toBeInstanceOf(OperationalError);
    expect(error).toMatchObject({ publicCode: 'TENANT_SUBSCRIPTION_STATE_FORBIDDEN' });
    expect(JSON.stringify(error)).not.toContain('private');
  });

  it('sem Supabase configurado não chama RPC nem usa fallback local', async () => {
    mocks.online = false;
    await expect(getTenantSubscriptionState()).rejects.toBeInstanceOf(OperationalError);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe('tenant subscription access (E3, dono e barbeiro)', () => {
  beforeEach(() => {
    vi.resetAllMocks(); mocks.online = true; mocks.local = false; mocks.client = true;
  });

  it('lê só estado efetivo/pode-agendar, sem plano nem preço', async () => {
    mocks.rpc.mockResolvedValue({ data: [{
      effective_status: 'blocked', can_create_new_appointments: false,
      trial_ends_at: null, grace_until: '2027-02-04T00:00:00Z',
      plan_code: 'essencial', price_cents: 4990
    }], error: null });
    const access = await getTenantSubscriptionAccess();
    expect(access).toEqual({
      effectiveStatus: 'blocked', canCreateNewAppointments: false,
      trialEndsAt: null, graceUntil: '2027-02-04T00:00:00Z'
    });
    expect(access).not.toHaveProperty('planCode');
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('get_tenant_subscription_access');
  });

  it('tolerância pode agendar; grandfather também', async () => {
    mocks.rpc.mockResolvedValue({ data: [{
      effective_status: 'past_due', can_create_new_appointments: true,
      trial_ends_at: null, grace_until: '2027-02-04T00:00:00Z'
    }], error: null });
    expect((await getTenantSubscriptionAccess()).canCreateNewAppointments).toBe(true);
    mocks.rpc.mockResolvedValue({ data: [{
      effective_status: 'unassigned', can_create_new_appointments: false,
      trial_ends_at: null, grace_until: null
    }], error: null });
    const access = await getTenantSubscriptionAccess();
    expect(access.effectiveStatus).toBe('unassigned');
    expect(access.canCreateNewAppointments).toBe(false);
  });

  it('rejeita resultado inválido em vez de inventar acesso', async () => {
    mocks.rpc.mockResolvedValue({ data: [{
      effective_status: 'trial_expired', can_create_new_appointments: true,
      trial_ends_at: null, grace_until: null
    }], error: null });
    await expect(getTenantSubscriptionAccess()).rejects.toBeInstanceOf(OperationalError);
  });
});
