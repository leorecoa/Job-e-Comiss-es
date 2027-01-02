import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as subscriptionHandler } from '../../api/billing/_subscription';

/**
 * Preço contratado por assinatura (migração 075): mudar o preço
 * público não reajusta quem já assinou. Troca só de forma de
 * pagamento, repetir/desfazer troca agendada e desfazer o
 * cancelamento usam o retrato contratado/pendente no provedor,
 * nunca o preço vigente do plano.
 */

const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SHOP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

const json = (body: unknown, status = 200) => new Response(
  JSON.stringify(body),
  { status }
);

const routeFetch = (routes: Record<string, (init?: RequestInit) => Response>) => {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input);
    for (const [fragment, handler] of Object.entries(routes)) {
      if (url.includes(fragment)) return handler(init);
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
};

const periodEnd = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
const activeSubscription = (patch: Record<string, unknown> = {}) => ({
  status: 'active',
  plan_code: 'essencial',
  payment_method: 'pix',
  asaas_customer_id: 'cus_123',
  asaas_subscription_id: 'sub_123',
  trial_started_at: null,
  trial_ends_at: null,
  current_period_started_at: new Date(
    Date.now() - 15 * 24 * 60 * 60 * 1000
  ).toISOString(),
  current_period_ends_at: periodEnd,
  price_cents: 3990,
  contracted_price_cents: 3990,
  pending_plan_price_cents: null,
  ...patch
});

const supabaseRoutes = (
  subscription: unknown,
  planBody: unknown,
  extra: Record<string, (init?: RequestInit) => Response> = {}
) => ({
  '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
  'billing_owner_context': () => json({
    barbershop_id: SHOP_ID,
    barbershop_name: 'Barbearia Teste',
    owner_name: 'Dono Teste',
    active_barbers: 1,
    subscription
  }),
  'billing_get_plan': () => json(planBody),
  'billing_upsert_subscription': (init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body));
    return json({ status: payload.p_status, plan_code: payload.p_plan_code });
  },
  'billing_clear_pending_plan_change': () => json({
    status: 'active', plan_code: 'equipe',
    pending_plan_code: null, pending_plan_kind: null
  }),
  'billing_reserve_provider_operation': () => json({ reserved: true }),
  'billing_release_subscription_reservation': () => json({ released: true }),
  ...extra
});

const request = (body: unknown) => new Request(
  'https://example.test/api/billing/subscription',
  {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer test-token'
    },
    body: JSON.stringify(body)
  }
);

const providerUpdateValue = () => {
  const call = vi.mocked(fetch).mock.calls
    .find(([url, init]) => String(url).endsWith('/v3/subscriptions/sub_123')
      && init?.method === 'PUT');
  return JSON.parse(String(call?.[1]?.body)).value;
};

const migration = readFileSync(
  new URL(
    '../../supabase/migrations/20260809007500_billing_contracted_price_snapshot.sql',
    import.meta.url
  ),
  'utf8'
);

describe('preço contratado da assinatura (075)', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
    process.env.ASAAS_API_KEY = 'sandbox-key';
    process.env.ASAAS_ENV = 'sandbox';
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.ASAAS_API_KEY;
    delete process.env.ASAAS_ENV;
  });

  it('trocar só a forma de pagamento mantém o preço contratado', async () => {
    // Preço público subiu para R$ 59,90 depois da contratação a 39,90.
    routeFetch({
      ...supabaseRoutes(activeSubscription(), {
        code: 'essencial', name: 'Essencial', price_cents: 5990,
        monthly_price_cents: 5990, annual_price_cents: 59900,
        founder_monthly_price_cents: 4990, founder_annual_price_cents: 49900,
        max_barbers: 2, trial_days: 14, self_serve: true
      }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(request({
      action: 'change_plan', planCode: 'essencial', paymentMethod: 'credit_card'
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ priceCents: 3990 });
    expect(providerUpdateValue()).toBe(39.9);
  });

  it('repetir downgrade agendado mantém o retrato pendente', async () => {
    routeFetch({
      ...supabaseRoutes(activeSubscription({
        plan_code: 'equipe',
        price_cents: 6990,
        contracted_price_cents: 6990,
        pending_plan_code: 'essencial',
        pending_plan_kind: 'downgrade_renewal',
        pending_plan_effective_at: periodEnd,
        pending_plan_price_cents: 4490
      }), {
        code: 'essencial', name: 'Essencial', price_cents: 5990,
        monthly_price_cents: 5990, annual_price_cents: 59900,
        founder_monthly_price_cents: 4990, founder_annual_price_cents: 49900,
        max_barbers: 2, trial_days: 14, self_serve: true
      }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(request({
      action: 'change_plan', planCode: 'essencial'
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ priceCents: 4490 });
    expect(providerUpdateValue()).toBe(44.9);
  });

  it('desfazer downgrade restaura o preço contratado, não o vigente', async () => {
    routeFetch({
      ...supabaseRoutes(activeSubscription({
        plan_code: 'equipe',
        price_cents: 6990,
        contracted_price_cents: 6990,
        pending_plan_code: 'essencial',
        pending_plan_kind: 'downgrade_renewal',
        pending_plan_effective_at: periodEnd,
        pending_plan_price_cents: 4490
      }), {
        code: 'equipe', name: 'Equipe', price_cents: 8990,
        monthly_price_cents: 8990, annual_price_cents: 89900,
        founder_monthly_price_cents: 7990, founder_annual_price_cents: 79900,
        max_barbers: 5, trial_days: 0, self_serve: true
      }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(request({
      action: 'change_plan', planCode: 'equipe'
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ priceCents: 6990 });
    expect(providerUpdateValue()).toBe(69.9);
  });

  it('downgrade novo usa o retrato gravado no agendamento', async () => {
    routeFetch({
      ...supabaseRoutes(activeSubscription({
        plan_code: 'equipe',
        price_cents: 6990,
        contracted_price_cents: 6990
      }), {
        code: 'essencial', name: 'Essencial', price_cents: 5990,
        monthly_price_cents: 5990, annual_price_cents: 59900,
        founder_monthly_price_cents: 4990, founder_annual_price_cents: 49900,
        max_barbers: 2, trial_days: 14, self_serve: true
      }, {
        'billing_schedule_plan_change': () => json({
          status: 'active', plan_code: 'equipe',
          pending_plan_code: 'essencial',
          pending_plan_kind: 'downgrade_renewal',
          pending_plan_effective_at: periodEnd,
          proration_amount_cents: null, proration_payment_id: null,
          proration_invoice_url: null,
          contracted_price_cents: 6990, pending_plan_price_cents: 4990,
          already_scheduled: false
        })
      }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(request({
      action: 'change_plan', planCode: 'essencial'
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ priceCents: 4990 });
    expect(providerUpdateValue()).toBe(49.9);
  });

  it('desfazer o cancelamento recria a recorrência no preço contratado', async () => {
    routeFetch({
      ...supabaseRoutes(activeSubscription({
        cancel_at_period_end: true,
        cancellation_effective_at: periodEnd,
        provider_canceled_at: new Date().toISOString()
      }), {
        code: 'essencial', name: 'Essencial', price_cents: 5990,
        monthly_price_cents: 5990, annual_price_cents: 59900,
        founder_monthly_price_cents: 4990, founder_annual_price_cents: 49900,
        max_barbers: 2, trial_days: 14, self_serve: true
      }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_456' })
    });
    const response = await subscriptionHandler(request({
      action: 'undo_cancel', paymentMethod: 'pix'
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ priceCents: 3990 });
    const createCall = vi.mocked(fetch).mock.calls
      .find(([url, init]) => String(url).endsWith('/v3/subscriptions')
        && init?.method === 'POST');
    expect(JSON.parse(String(createCall?.[1]?.body))).toMatchObject({
      value: 39.9
    });
  });

  it('migração grava retrato, preserva fundadora e confere pelo contratado', () => {
    expect(migration).toContain('add column contracted_price_cents integer');
    expect(migration).toContain('add column pending_plan_price_cents integer');
    // Preenchimento inicial sem tocar em parceira fundadora.
    expect(migration).toContain("s.plan_code <> 'founding_partner'");
    // Mesma recorrência preserva; desfazer cancelamento continua o contrato.
    expect(migration).toContain(
      'coalesce(s.contracted_price_cents, excluded.contracted_price_cents)'
    );
    expect(migration).toContain('when s.cancel_at_period_end');
    // Troca agenda o retrato do alvo sobre o preço contratado atual.
    expect(migration).toContain(
      'coalesce(v_sub.contracted_price_cents, pl.price_cents)'
    );
    expect(migration).toContain(
      'pending_plan_price_cents = v_target.price_cents'
    );
    // Webhook e preço esperado conferem pelo retrato, não pelo plano.
    expect(migration).toContain('v_sub.contracted_price_cents');
    expect(migration).toContain('v_sub.pending_plan_price_cents');
    expect(migration).toContain('s.pending_plan_price_cents');
    // Upgrade pago e virada de downgrade promovem o retrato pendente.
    expect(migration).toContain('contracted_price_cents = coalesce(');
    expect(migration).toContain(
      'grant execute on function public.billing_clear_pending_plan_change(uuid)\n  to service_role;'
    );
    expect(migration).not.toMatch(
      /grant execute on function public\.billing_(apply_webhook_event|upsert_subscription|schedule_plan_change)\([^)]*\)\s+to (anon|authenticated)/
    );
  });
});
