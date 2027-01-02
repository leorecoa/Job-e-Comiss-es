import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAsaasClient,
  getAsaasConfig,
  sanitizeInvoiceUrl,
  timingSafeTokenEqual
} from '../../api/billing/_asaas';
import { normalizeCpfCnpj } from '../../api/billing/_shared';
import { POST as subscriptionHandler } from '../../api/billing/_subscription';
import { POST as webhookHandler } from '../../api/billing/_webhook';

const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SHOP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const WEBHOOK_TOKEN = 'test-webhook-token-with-32-plus-chars';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const ownerContext = (subscription: unknown = null, activeBarbers = 1) => ({
  barbershop_id: SHOP_ID,
  barbershop_name: 'Barbearia Teste',
  owner_name: 'Dono Teste',
  active_barbers: activeBarbers,
  subscription
});

const existingSubscription = {
  status: 'trialing',
  plan_code: 'essencial',
  payment_method: 'pix',
  asaas_customer_id: 'cus_123',
  asaas_subscription_id: 'sub_123',
  // Datas relativas: o teste em andamento não pode vencer com o calendário.
  trial_started_at: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
  trial_ends_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  current_period_started_at: null,
  current_period_ends_at: null
};

const plan = {
  code: 'essencial',
  name: 'Essencial',
  price_cents: 5990,
  monthly_price_cents: 5990,
  annual_price_cents: 59900,
  founder_monthly_price_cents: 4990,
  founder_annual_price_cents: 49900,
  min_barbers: 1,
  max_barbers: 2,
  trial_days: 14,
  includes_loyalty: false,
  includes_wallet: false,
  includes_google_reviews: false,
  self_serve: true
};

const equipePlan = {
  code: 'equipe', name: 'Equipe', price_cents: 8990,
  monthly_price_cents: 8990, annual_price_cents: 89900,
  founder_monthly_price_cents: 7990, founder_annual_price_cents: 79900,
  min_barbers: 3, max_barbers: 5, trial_days: 0,
  includes_loyalty: true, includes_wallet: true,
  includes_google_reviews: true, self_serve: true
};

/** Roteia o fetch mockado por URL, como os serviços reais responderiam. */
const routeFetch = (routes: Record<string, (init?: RequestInit) => Response>) => {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input);
    for (const [fragment, handler] of Object.entries(routes)) {
      if (url.includes(fragment)) return handler(init);
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
};

const supabaseRoutes = (context: unknown, planBody: unknown = plan) => ({
  '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
  'billing_owner_context': () => json(context),
  'billing_get_plan': () => json(planBody),
  'billing_upsert_subscription': (init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body));
    return json({ status: payload.p_status, plan_code: payload.p_plan_code });
  },
  'billing_cancel_subscription': () => json({ status: 'canceled', plan_code: 'essencial' }),
  'billing_schedule_cancellation': () => json({
    status: 'active', plan_code: 'essencial', cancel_at_period_end: true,
    cancellation_effective_at: '2027-02-01T00:00:00.000Z'
  }),
  'billing_unschedule_cancellation': () => json({
    status: 'trialing', plan_code: 'essencial', cancel_at_period_end: false,
    cancellation_effective_at: null
  }),
  'billing_schedule_plan_change': (init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body));
    return payload.p_plan_code === 'equipe'
      ? json({
        status: 'active', plan_code: 'essencial', pending_plan_code: 'equipe',
        pending_plan_kind: 'upgrade_proration',
        pending_plan_effective_at: '2027-02-01T00:00:00.000Z',
        proration_amount_cents: 1500, proration_payment_id: null,
        proration_invoice_url: null, already_scheduled: false
      })
      : json({
        status: 'active', plan_code: 'equipe', pending_plan_code: 'essencial',
        pending_plan_kind: 'downgrade_renewal',
        pending_plan_effective_at: '2027-02-01T00:00:00.000Z',
        proration_amount_cents: null, proration_payment_id: null,
        proration_invoice_url: null, already_scheduled: false
      });
  },
  'billing_attach_proration_payment': (init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body));
    return json({
      status: 'active', plan_code: 'essencial', pending_plan_code: 'equipe',
      pending_plan_kind: 'upgrade_proration',
      pending_plan_effective_at: '2027-02-01T00:00:00.000Z',
      proration_amount_cents: 1500,
      proration_payment_id: payload.p_payment_id,
      proration_invoice_url: payload.p_invoice_url
    });
  },
  'billing_clear_pending_plan_change': () => json({
    status: 'active', plan_code: 'equipe',
    pending_plan_code: null, pending_plan_kind: null
  }),
  'billing_reserve_subscription': () => json({ reserved: true, plan_code: 'essencial' }),
  'billing_reserve_provider_operation': (init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body));
    return json({ reserved: true, operation: payload.p_operation });
  },
  'billing_release_subscription_reservation': () => json({ released: true }),
  'billing_mark_provider_canceled_for_barbershop': () => json({ result: 'marked' }),
  'billing_record_reconciliation_pending': () => json({ result: 'recorded' }),
  'billing_resolve_reconciliation_pending': () => json({ resolved: 0 })
});

const subscribeRequest = (body: unknown, headers: Record<string, string> = {}) => new Request(
  'https://example.test/api/billing/subscription',
  {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer owner-jwt',
      ...headers
    },
    body: JSON.stringify(body)
  }
);

describe('Asaas client (server-only)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('config: sem chave é null, sandbox é o padrão, ambiente inválido falha fechado', () => {
    expect(getAsaasConfig({})).toBeNull();
    expect(getAsaasConfig({ ASAAS_API_KEY: 'k' })?.baseUrl)
      .toBe('https://api-sandbox.asaas.com/v3');
    expect(getAsaasConfig({ ASAAS_API_KEY: 'k', ASAAS_ENV: 'production' })?.baseUrl)
      .toBe('https://api.asaas.com/v3');
    expect(getAsaasConfig({ ASAAS_API_KEY: 'k', ASAAS_ENV: 'prod' })).toBeNull();
  });

  it('cria cliente e assinatura com access_token, externalReference e cycle MONTHLY', async () => {
    routeFetch({
      '/customers': () => json({ id: 'cus_123' }),
      '/subscriptions': () => json({ id: 'sub_123' })
    });
    const client = createAsaasClient(getAsaasConfig({ ASAAS_API_KEY: 'secret-key' })!);
    await client.createCustomer({
      name: 'Dono', cpfCnpj: '52998224725', email: 'dono@example.test',
      externalReference: SHOP_ID
    });
    await client.createSubscription({
      customerId: 'cus_123', billingType: 'PIX', value: 49.9,
      nextDueDate: '2026-12-31', description: 'Plano Essencial',
      externalReference: SHOP_ID
    });

    const [customerUrl, customerInit] = vi.mocked(fetch).mock.calls[0];
    expect(customerUrl).toBe('https://api-sandbox.asaas.com/v3/customers');
    expect((customerInit?.headers as Record<string, string>).access_token).toBe('secret-key');
    expect(JSON.parse(String(customerInit?.body)).externalReference).toBe(SHOP_ID);

    const [subscriptionUrl, subscriptionInit] = vi.mocked(fetch).mock.calls[1];
    expect(subscriptionUrl).toBe('https://api-sandbox.asaas.com/v3/subscriptions');
    expect(JSON.parse(String(subscriptionInit?.body))).toMatchObject({
      customer: 'cus_123', billingType: 'PIX', value: 49.9,
      nextDueDate: '2026-12-31', cycle: 'MONTHLY', externalReference: SHOP_ID
    });
  });

  it('erro do provedor é sanitizado (sem corpo nem chave) e cancelar 404 é idempotente', async () => {
    routeFetch({
      '/subscriptions': () => json({ errors: [{ description: 'detalhe interno' }] }, 400)
    });
    const client = createAsaasClient(getAsaasConfig({ ASAAS_API_KEY: 'secret-key' })!);
    await expect(client.createSubscription({
      customerId: 'cus_123', billingType: 'PIX', value: 49.9,
      nextDueDate: '2026-12-31', description: 'x', externalReference: SHOP_ID
    })).rejects.toThrow('ASAAS_PROVIDER_ERROR');

    routeFetch({ '/subscriptions/sub_123': () => json({}, 404) });
    await expect(client.cancelSubscription('sub_123')).resolves.toBeUndefined();
  });

  it('invoiceUrl só aceita https do domínio Asaas; token compara sem vazar tamanho', () => {
    expect(sanitizeInvoiceUrl('https://www.asaas.com/i/abc')).toBe('https://www.asaas.com/i/abc');
    expect(sanitizeInvoiceUrl('https://evil.example/i/abc')).toBeNull();
    expect(sanitizeInvoiceUrl('http://www.asaas.com/i/abc')).toBeNull();
    expect(timingSafeTokenEqual(WEBHOOK_TOKEN, WEBHOOK_TOKEN)).toBe(true);
    expect(timingSafeTokenEqual('errado', WEBHOOK_TOKEN)).toBe(false);
    expect(timingSafeTokenEqual('', WEBHOOK_TOKEN)).toBe(false);
  });

  it('CPF/CNPJ válida dígitos verificadores', () => {
    expect(normalizeCpfCnpj('529.982.247-25')).toBe('52998224725');
    expect(normalizeCpfCnpj('52998224726')).toBeNull();
    expect(normalizeCpfCnpj('11111111111')).toBeNull();
    expect(normalizeCpfCnpj('123')).toBeNull();
  });
});

describe('billing subscription endpoint', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
    process.env.ASAAS_API_KEY = 'asaas-test-key';
    process.env.ASAAS_ENV = 'sandbox';
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.ASAAS_API_KEY;
    delete process.env.ASAAS_ENV;
    delete process.env.ASAAS_WEBHOOK_TOKEN;
  });

  it('sem chave Asaas responde indisponível sem chamar ninguém', async () => {
    delete process.env.ASAAS_API_KEY;
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: 'BILLING_UNAVAILABLE' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejeita preço vindo do frontend e payload inválido', async () => {
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix', priceCents: 1
    }));
    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sem sessão válida é 401; dono sem tenant é 403', async () => {
    routeFetch({ '/auth/v1/user': () => json({}, 401) });
    expect((await subscriptionHandler(subscribeRequest({
      action: 'cancel'
    }))).status).toBe(401);

    routeFetch({
      '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
      'billing_owner_context': () => json(null)
    });
    expect((await subscriptionHandler(subscribeRequest({
      action: 'cancel'
    }))).status).toBe(403);
  });

  it('assina com teste de 14 dias: preço do banco e primeira cobrança no fim do teste', async () => {
    routeFetch({
      ...supabaseRoutes(ownerContext(null)),
      'api-sandbox.asaas.com/v3/customers': () => json({ id: 'cus_123' }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () => json({
        data: [{ invoiceUrl: 'https://www.asaas.com/i/abc' }]
      }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_123' })
    });

    const before = Date.now();
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix',
      cpfCnpj: '529.982.247-25'
    }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({
      status: 'trialing', planCode: 'essencial', paymentMethod: 'pix',
      priceCents: 5990, invoiceUrl: 'https://www.asaas.com/i/abc'
    });
    expect(body).not.toHaveProperty('asaasSubscriptionId');
    const trialMs = Date.parse(body.trialEndsAt) - before;
    expect(trialMs).toBeGreaterThan(13.9 * 24 * 60 * 60 * 1000);
    expect(trialMs).toBeLessThan(14.1 * 24 * 60 * 60 * 1000);
    expect(body.nextDueDate).toBe(body.trialEndsAt.slice(0, 10));

    const subscriptionCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).endsWith('/v3/subscriptions'));
    expect(JSON.parse(String(subscriptionCall?.[1]?.body))).toMatchObject({
      billingType: 'PIX', value: 59.9, cycle: 'MONTHLY', externalReference: SHOP_ID
    });
  });

  it('cliente órfão de tentativa anterior é reutilizado, sem criar outro', async () => {
    routeFetch({
      ...supabaseRoutes(ownerContext(null)),
      'api-sandbox.asaas.com/v3/customers?externalReference=': () => json({
        data: [{ id: 'cus_orfao', externalReference: SHOP_ID, deleted: false }]
      }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () => json({ data: [] }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(201);
    const customerPosts = vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/v3/customers') && init?.method === 'POST');
    expect(customerPosts).toHaveLength(0);
    const subscriptionCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).endsWith('/v3/subscriptions'));
    expect(JSON.parse(String(subscriptionCall?.[1]?.body))).toMatchObject({
      customer: 'cus_orfao'
    });
    expect(JSON.parse(String(subscriptionCall?.[1]?.body)).description)
      .toContain('Job & Comissões');
  });

  it('limite de barbeiros do plano é validado antes de chamar o Asaas', async () => {
    routeFetch({ ...supabaseRoutes(ownerContext(null, 3)) });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ code: 'BILLING_BARBER_LIMIT_EXCEEDED' });
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
      .toBe(false);
  });

  it('CPF inválido não cria cliente; assinatura existente não duplica', async () => {
    routeFetch({ ...supabaseRoutes(ownerContext(null)) });
    const invalid = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'credit_card',
      cpfCnpj: '12345678901'
    }));
    expect(invalid.status).toBe(422);
    expect(await invalid.json()).toEqual({ code: 'BILLING_CPF_CNPJ_INVALID' });

    routeFetch({ ...supabaseRoutes(ownerContext(existingSubscription)) });
    const duplicate = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'equipe', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toEqual({ code: 'BILLING_SUBSCRIPTION_EXISTS' });
  });

  it('converte o teste nascido no cadastro sem renovar a janela', async () => {
    const trialEndsAt = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    const trialStartedAt = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription,
        payment_method: null,
        asaas_customer_id: null,
        asaas_subscription_id: null,
        trial_started_at: trialStartedAt,
        trial_ends_at: trialEndsAt
      })),
      'api-sandbox.asaas.com/v3/customers': () => json({ id: 'cus_123' }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () => json({ data: [] }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ status: 'trialing', trialEndsAt });
    expect(body.nextDueDate).toBe(trialEndsAt.slice(0, 10));
    const upsertCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).includes('billing_upsert_subscription'));
    expect(JSON.parse(String(upsertCall?.[1]?.body))).toMatchObject({
      p_status: 'trialing',
      p_trial_started_at: trialStartedAt,
      p_trial_ends_at: trialEndsAt
    });
  });

  it('teste vencido assina com cobrança imediata, sem segundo teste', async () => {
    const trialEndsAt = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription,
        payment_method: null,
        asaas_customer_id: null,
        asaas_subscription_id: null,
        trial_started_at: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString(),
        trial_ends_at: trialEndsAt
      })),
      'api-sandbox.asaas.com/v3/customers': () => json({ id: 'cus_123' }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () => json({ data: [] }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ status: 'pending', trialEndsAt: null });
    expect(body.nextDueDate).toBe(new Date().toISOString().slice(0, 10));
  });

  it('teste em andamento só converte no Essencial: Equipe é recusado sem chamar o Asaas', async () => {
    const trialEndsAt = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription,
        payment_method: null,
        asaas_customer_id: null,
        asaas_subscription_id: null,
        trial_started_at: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString(),
        trial_ends_at: trialEndsAt
      }), equipePlan)
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'equipe', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ code: 'BILLING_TRIAL_ESSENCIAL_ONLY' });
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
      .toBe(false);
  });

  it('sem assinatura prévia, Equipe assina pago imediato, sem teste grátis', async () => {
    routeFetch({
      ...supabaseRoutes(ownerContext(null), equipePlan),
      'api-sandbox.asaas.com/v3/customers': () => json({ id: 'cus_123' }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () => json({ data: [] }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'equipe', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      status: 'pending', planCode: 'equipe', priceCents: 8990, trialEndsAt: null
    });
  });

  it('teste vencido assina o Equipe com cobrança imediata, sem janela grátis', async () => {
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription,
        payment_method: null,
        asaas_customer_id: null,
        asaas_subscription_id: null,
        trial_started_at: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString(),
        trial_ends_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      }), equipePlan),
      'api-sandbox.asaas.com/v3/customers': () => json({ id: 'cus_123' }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () => json({ data: [] }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'equipe', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      status: 'pending', planCode: 'equipe', priceCents: 8990, trialEndsAt: null
    });
    const subscriptionCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).endsWith('/v3/subscriptions'));
    expect(JSON.parse(String(subscriptionCall?.[1]?.body))).toMatchObject({ value: 89.9 });
  });

  it('trocar para o Equipe durante o teste é recusado sem chamar o Asaas', async () => {
    routeFetch({ ...supabaseRoutes(ownerContext(existingSubscription), equipePlan) });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'change_plan', planCode: 'equipe'
    }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ code: 'BILLING_TRIAL_ESSENCIAL_ONLY' });
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
      .toBe(false);
  });

  it('parceira fundadora não assina, não troca de plano e não cancela', async () => {
    const founder = {
      ...existingSubscription,
      status: 'active',
      plan_code: 'founding_partner',
      payment_method: null,
      asaas_customer_id: null,
      asaas_subscription_id: null,
      trial_started_at: null,
      trial_ends_at: null
    };
    for (const body of [
      { action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix', cpfCnpj: '52998224725' },
      { action: 'change_plan', planCode: 'equipe' },
      { action: 'cancel' }
    ]) {
      vi.mocked(fetch).mockClear();
      routeFetch({ ...supabaseRoutes(ownerContext(founder)) });
      const response = await subscriptionHandler(subscribeRequest(body));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'BILLING_FOUNDING_PARTNER' });
      expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
        .toBe(false);
    }
  });

  it('upgrade agenda no banco e cobra só a diferença proporcional avulsa', async () => {
    const periodEnd = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription, status: 'active',
        current_period_started_at: new Date(Date.now() - 16 * 24 * 60 * 60 * 1000).toISOString(),
        current_period_ends_at: periodEnd
      }), {
        ...equipePlan
      }),
      'api-sandbox.asaas.com/v3/payments': () => json({
        id: 'pay_proration', invoiceUrl: 'https://www.asaas.com/i/diferenca'
      })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'change_plan', planCode: 'equipe'
    }));
    expect(response.status).toBe(200);
    // Plano atual continua Essencial até o pagamento confirmar.
    expect(await response.json()).toMatchObject({
      status: 'active', planCode: 'essencial', priceCents: 8990,
      pendingPlanCode: 'equipe', pendingPlanKind: 'upgrade_proration',
      prorationAmountCents: 1500,
      invoiceUrl: 'https://www.asaas.com/i/diferenca'
    });
    const paymentCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).endsWith('/v3/payments'));
    expect(paymentCall?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(paymentCall?.[1]?.body))).toMatchObject({
      customer: 'cus_123', billingType: 'PIX', value: 15,
      externalReference: SHOP_ID
    });
    // Recorrência não muda de valor antes do pagamento da diferença.
    expect(vi.mocked(fetch).mock.calls.some(([url, init]) =>
      String(url).endsWith('/v3/subscriptions/sub_123') && init?.method === 'PUT'
    )).toBe(false);
  });

  it('upgrade com diferença abaixo de R$ 5 agenda para a renovação sem cobrança avulsa', async () => {
    const periodEnd = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription, status: 'active',
        current_period_started_at: new Date(Date.now() - 26 * 24 * 60 * 60 * 1000).toISOString(),
        current_period_ends_at: periodEnd
      }), {
        ...equipePlan
      }),
      // Banco (076): diferença de R$ 4,99 agenda para a renovação.
      'billing_schedule_plan_change': () => json({
        status: 'active', plan_code: 'essencial', pending_plan_code: 'equipe',
        pending_plan_kind: 'upgrade_renewal',
        pending_plan_effective_at: periodEnd,
        proration_amount_cents: null, proration_payment_id: null,
        proration_invoice_url: null, pending_plan_price_cents: 8990,
        already_scheduled: false
      }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'change_plan', planCode: 'equipe'
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'active', planCode: 'essencial', priceCents: 8990,
      pendingPlanCode: 'equipe', pendingPlanKind: 'upgrade_renewal',
      pendingPlanEffectiveAt: periodEnd
    });
    // Nenhuma cobrança avulsa abaixo do mínimo do provedor.
    expect(vi.mocked(fetch).mock.calls.some(([url, init]) =>
      String(url).endsWith('/v3/payments') && init?.method === 'POST'
    )).toBe(false);
    // Renovação passa ao valor do plano novo, fatura emitida incluída.
    const updateCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).endsWith('/v3/subscriptions/sub_123'));
    expect(updateCall?.[1]?.method).toBe('PUT');
    expect(JSON.parse(String(updateCall?.[1]?.body))).toMatchObject({
      billingType: 'PIX', value: 89.9, updatePendingPayments: true
    });
  });

  it('upgrade com diferença de exatamente R$ 5 mantém a cobrança proporcional', async () => {
    const periodEnd = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription, status: 'active',
        current_period_started_at: new Date(Date.now() - 25 * 24 * 60 * 60 * 1000).toISOString(),
        current_period_ends_at: periodEnd
      }), {
        ...equipePlan
      }),
      'billing_schedule_plan_change': () => json({
        status: 'active', plan_code: 'essencial', pending_plan_code: 'equipe',
        pending_plan_kind: 'upgrade_proration',
        pending_plan_effective_at: periodEnd,
        proration_amount_cents: 500, proration_payment_id: null,
        proration_invoice_url: null, pending_plan_price_cents: 8990,
        already_scheduled: false
      }),
      'billing_attach_proration_payment': (init?: RequestInit) => {
        const payload = JSON.parse(String(init?.body));
        return json({
          status: 'active', plan_code: 'essencial', pending_plan_code: 'equipe',
          pending_plan_kind: 'upgrade_proration',
          pending_plan_effective_at: periodEnd,
          proration_amount_cents: 500,
          proration_payment_id: payload.p_payment_id,
          proration_invoice_url: payload.p_invoice_url,
          pending_plan_price_cents: 8990
        });
      },
      'api-sandbox.asaas.com/v3/payments': () => json({
        id: 'pay_proration_500', invoiceUrl: 'https://www.asaas.com/i/diferenca-5'
      })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'change_plan', planCode: 'equipe'
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      pendingPlanKind: 'upgrade_proration', prorationAmountCents: 500,
      invoiceUrl: 'https://www.asaas.com/i/diferenca-5'
    });
    const paymentCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).endsWith('/v3/payments'));
    expect(JSON.parse(String(paymentCall?.[1]?.body))).toMatchObject({ value: 5 });
  });

  it('downgrade agenda para a renovação e baixa o valor da recorrência', async () => {
    const periodEnd = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription, status: 'active', plan_code: 'equipe',
        current_period_started_at: new Date(Date.now() - 16 * 24 * 60 * 60 * 1000).toISOString(),
        current_period_ends_at: periodEnd
      }), plan),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'change_plan', planCode: 'essencial'
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'active', planCode: 'equipe', priceCents: 5990,
      pendingPlanCode: 'essencial', pendingPlanKind: 'downgrade_renewal'
    });
    const updateCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).endsWith('/v3/subscriptions/sub_123'));
    expect(updateCall?.[1]?.method).toBe('PUT');
    expect(JSON.parse(String(updateCall?.[1]?.body))).toMatchObject({
      billingType: 'PIX', value: 59.9, cycle: 'MONTHLY'
    });
  });

  it('cancelar agenda no banco antes de encerrar a recorrência; repetir é idempotente', async () => {
    const periodEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription, status: 'active',
        current_period_ends_at: periodEnd
      })),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({ deleted: true })
    });
    const response = await subscriptionHandler(subscribeRequest({ action: 'cancel' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'active', planCode: 'essencial', cancelAtPeriodEnd: true,
      cancellationEffectiveAt: '2027-02-01T00:00:00.000Z'
    });
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    const scheduleAt = urls.findIndex((url) => url.includes('billing_schedule_cancellation'));
    const deleteAt = urls.findIndex((url) => url.endsWith('/v3/subscriptions/sub_123'));
    expect(scheduleAt).toBeGreaterThanOrEqual(0);
    expect(scheduleAt).toBeLessThan(deleteAt);
    const deleteCall = vi.mocked(fetch).mock.calls[deleteAt];
    expect(deleteCall?.[1]?.method).toBe('DELETE');

    vi.mocked(fetch).mockClear();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription, status: 'canceled',
        provider_canceled_at: '2026-12-31T00:00:00.000Z'
      }))
    });
    const again = await subscriptionHandler(subscribeRequest({ action: 'cancel' }));
    expect(again.status).toBe(200);
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
      .toBe(false);
  });

  it('desfazer cancelamento no teste sem provedor limpa o agendamento', async () => {
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription,
        payment_method: null, asaas_customer_id: null, asaas_subscription_id: null,
        trial_ends_at: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
        cancel_at_period_end: true,
        cancellation_effective_at: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString()
      }))
    });
    const response = await subscriptionHandler(subscribeRequest({ action: 'undo_cancel' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'trialing', planCode: 'essencial', cancelAtPeriodEnd: false
    });
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
      .toBe(false);
  });

  it('desfazer cancelamento com provedor reserva antes de recriar a recorrência', async () => {
    const effectiveAt = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription, status: 'active',
        current_period_started_at: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString(),
        current_period_ends_at: effectiveAt,
        cancel_at_period_end: true, cancellation_effective_at: effectiveAt
      })),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_789' })
    });
    const response = await subscriptionHandler(subscribeRequest({ action: 'undo_cancel' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'active', planCode: 'essencial', cancelAtPeriodEnd: false
    });
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    const reserveAt = urls.findIndex((url) => url.includes('billing_reserve_provider_operation'));
    const createAt = urls.findIndex((url) => url.endsWith('/v3/subscriptions'));
    expect(reserveAt).toBeGreaterThanOrEqual(0);
    expect(reserveAt).toBeLessThan(createAt);
    const reserveCall = vi.mocked(fetch).mock.calls[reserveAt];
    expect(JSON.parse(String(reserveCall?.[1]?.body))).toMatchObject({
      p_barbershop_id: SHOP_ID, p_operation: 'undo_cancel'
    });
    const createCall = vi.mocked(fetch).mock.calls[createAt];
    expect(JSON.parse(String(createCall?.[1]?.body))).toMatchObject({
      customer: 'cus_123', value: 59.9, nextDueDate: effectiveAt.slice(0, 10)
    });
  });

  it('desfazer simultâneo é recusado pela reserva sem recriar recorrência', async () => {
    const effectiveAt = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription, status: 'active',
        current_period_ends_at: effectiveAt,
        cancel_at_period_end: true, cancellation_effective_at: effectiveAt
      })),
      'billing_reserve_provider_operation': () => json(
        { message: 'BILLING_SUBSCRIPTION_IN_PROGRESS' }, 400
      )
    });
    const response = await subscriptionHandler(subscribeRequest({ action: 'undo_cancel' }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: 'BILLING_SUBSCRIPTION_IN_PROGRESS' });
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
      .toBe(false);
  });

  it('upgrade simultâneo é recusado pela reserva sem segunda cobrança da diferença', async () => {
    const periodEnd = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
    routeFetch({
      ...supabaseRoutes(ownerContext({
        ...existingSubscription, status: 'active',
        current_period_started_at: new Date(Date.now() - 16 * 24 * 60 * 60 * 1000).toISOString(),
        current_period_ends_at: periodEnd
      }), {
        ...equipePlan
      }),
      'billing_reserve_provider_operation': () => json(
        { message: 'BILLING_SUBSCRIPTION_IN_PROGRESS' }, 400
      )
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'change_plan', planCode: 'equipe'
    }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: 'BILLING_SUBSCRIPTION_IN_PROGRESS' });
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
      .toBe(false);
    // A pendência não é desfeita pela tentativa recusada.
    expect(vi.mocked(fetch).mock.calls.some(([url]) =>
      String(url).includes('billing_clear_pending_plan_change'))).toBe(false);
  });

  it('assina no cartão: CREDIT_CARD no Asaas e cartão só na fatura hospedada', async () => {
    routeFetch({
      ...supabaseRoutes(ownerContext(null)),
      'api-sandbox.asaas.com/v3/customers': () => json({ id: 'cus_123' }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () => json({
        data: [{ invoiceUrl: 'https://www.asaas.com/i/cartao' }]
      }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'credit_card',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      status: 'trialing', paymentMethod: 'credit_card',
      invoiceUrl: 'https://www.asaas.com/i/cartao'
    });
    const subscriptionCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).endsWith('/v3/subscriptions'));
    expect(JSON.parse(String(subscriptionCall?.[1]?.body))).toMatchObject({
      billingType: 'CREDIT_CARD', value: 59.9, externalReference: SHOP_ID
    });
    // Nenhum dado de cartão passa pelo nosso servidor.
    expect(String(subscriptionCall?.[1]?.body)).not.toMatch(/creditCard|ccv|holderName/i);
  });

  it('reassinar após cancelar: sem novo teste, pending e cliente reaproveitado', async () => {
    routeFetch({
      ...supabaseRoutes(ownerContext({ ...existingSubscription, status: 'canceled' })),
      'api-sandbox.asaas.com/v3/subscriptions/sub_456/payments': () => json({ data: [] }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_456' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix'
    }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ status: 'pending', trialEndsAt: null });
    expect(body.nextDueDate).toBe(new Date().toISOString().slice(0, 10));
    // Cliente existente é reaproveitado: nenhum POST /customers novo.
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/v3/customers')))
      .toBe(false);
    const upsertCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).includes('billing_upsert_subscription'));
    expect(JSON.parse(String(upsertCall?.[1]?.body))).toMatchObject({
      p_barbershop_id: SHOP_ID, p_status: 'pending',
      p_asaas_customer_id: 'cus_123', p_asaas_subscription_id: 'sub_456'
    });
  });

  it('isolamento: tenant no corpo é rejeitado e cancelar usa só o contexto do dono', async () => {
    const forged = await subscriptionHandler(subscribeRequest({
      action: 'cancel', barbershopId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
    }));
    expect(forged.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();

    routeFetch({
      ...supabaseRoutes(ownerContext({ ...existingSubscription, status: 'active' })),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({ deleted: true })
    });
    const response = await subscriptionHandler(subscribeRequest({ action: 'cancel' }));
    expect(response.status).toBe(200);
    const cancelCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).includes('billing_schedule_cancellation'));
    expect(JSON.parse(String(cancelCall?.[1]?.body)))
      .toEqual({ p_barbershop_id: SHOP_ID });
  });

  it('falha ao gravar no banco cancela a assinatura órfã no Asaas', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
      'billing_owner_context': () => json(ownerContext(null)),
      'billing_get_plan': () => json(plan),
      'billing_upsert_subscription': () => json({ message: 'BILLING_BARBER_LIMIT_EXCEEDED' }, 400),
      'billing_reserve_subscription': () => json({ reserved: true, plan_code: 'essencial' }),
      'billing_release_subscription_reservation': () => json({ released: true }),
      'api-sandbox.asaas.com/v3/customers': () => json({ id: 'cus_123' }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(422);
    const deleteCall = vi.mocked(fetch).mock.calls
      .find(([, init]) => init?.method === 'DELETE');
    expect(String(deleteCall?.[0])).toContain('/v3/subscriptions/sub_123');
    // A reserva é liberada para a barbearia poder tentar de novo.
    expect(vi.mocked(fetch).mock.calls
      .some(([url]) => String(url).includes('billing_release_subscription_reservation')))
      .toBe(true);
  });

  it('reserva vigente recusa a segunda tentativa sem chamar o Asaas', async () => {
    routeFetch({
      ...supabaseRoutes(ownerContext(null)),
      'billing_reserve_subscription': () => json(
        { message: 'BILLING_SUBSCRIPTION_IN_PROGRESS' }, 400
      )
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: 'BILLING_SUBSCRIPTION_IN_PROGRESS' });
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
      .toBe(false);
  });

  it('sem a reserva no banco assinar falha fechado, sem tocar no provedor', async () => {
    routeFetch({
      ...supabaseRoutes(ownerContext(null)),
      // Antes da migração 057 a RPC não existe: 404 do PostgREST.
      'billing_reserve_subscription': () => json({ message: 'function not found' }, 404)
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: 'BILLING_UNAVAILABLE' });
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
      .toBe(false);
  });

  it('reserva acontece antes de criar cliente e assinatura no provedor', async () => {
    routeFetch({
      ...supabaseRoutes(ownerContext(null)),
      'api-sandbox.asaas.com/v3/customers': () => json({ id: 'cus_123' }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () => json({
        data: [{ invoiceUrl: 'https://www.asaas.com/i/abc' }]
      }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_123' })
    });
    const response = await subscriptionHandler(subscribeRequest({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix',
      cpfCnpj: '52998224725'
    }));
    expect(response.status).toBe(201);
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    const reserveAt = urls.findIndex((url) => url.includes('billing_reserve_subscription'));
    const customerAt = urls.findIndex((url) => url.includes('/v3/customers'));
    expect(reserveAt).toBeGreaterThanOrEqual(0);
    expect(reserveAt).toBeLessThan(customerAt);
  });
});

describe('billing webhook endpoint', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
    process.env.ASAAS_WEBHOOK_TOKEN = WEBHOOK_TOKEN;
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.ASAAS_WEBHOOK_TOKEN;
  });

  const webhookRequest = (body: unknown, token: string | null = WEBHOOK_TOKEN) => new Request(
    'https://example.test/api/billing/webhook',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { 'asaas-access-token': token } : {})
      },
      body: JSON.stringify(body)
    }
  );

  const paidEvent = {
    id: 'evt_123',
    event: 'PAYMENT_CONFIRMED',
    payment: {
      id: 'pay_123', subscription: 'sub_123',
      externalReference: SHOP_ID, dueDate: '2026-12-31', status: 'CONFIRMED',
      value: 49.9, netValue: 48.91, billingType: 'PIX'
    }
  };

  /** Rotas do webhook: plano da assinatura e livro de cobranças respondem. */
  const webhookRoutes = (
    extra: Record<string, (init?: RequestInit) => Response>,
    planRow: unknown = { plan_code: 'essencial', price_cents: 4990 }
  ) => ({
    'billing_subscription_expected_price': () => json(planRow),
    'billing_subscription_plan_price': () => json(planRow),
    'billing_record_charge': () => json({ result: 'recorded' }),
    'billing_record_reconciliation_pending': () => json({ result: 'recorded' }),
    'billing_resolve_reconciliation_pending': () => json({ resolved: 0 }),
    ...extra
  });

  it('sem token configurado falha fechado; token errado é 401 sem processar', async () => {
    delete process.env.ASAAS_WEBHOOK_TOKEN;
    expect((await webhookHandler(webhookRequest(paidEvent))).status).toBe(503);

    process.env.ASAAS_WEBHOOK_TOKEN = WEBHOOK_TOKEN;
    expect((await webhookHandler(webhookRequest(paidEvent, 'token-errado'))).status).toBe(401);
    expect((await webhookHandler(webhookRequest(paidEvent, null))).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('evento pago chama a RPC idempotente com assinatura, tenant e vencimento', async () => {
    routeFetch(webhookRoutes({
      'billing_apply_webhook_event': () => json({ result: 'processed', status: 'active' })
    }));
    const response = await webhookHandler(webhookRequest(paidEvent));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, result: 'processed' });
    const applyCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).includes('billing_apply_webhook_event'));
    const rpcBody = JSON.parse(String(applyCall?.[1]?.body));
    expect(rpcBody).toEqual({
      p_event_id: 'evt_123',
      p_event_type: 'PAYMENT_CONFIRMED',
      p_asaas_subscription_id: 'sub_123',
      p_external_reference: SHOP_ID,
      p_due_date: '2026-12-31',
      p_payment_id: 'pay_123',
      p_amount_cents: 4990
    });
  });

  it('evento repetido/desconhecido responde 200; falha nossa responde 503 p/ reenvio', async () => {
    routeFetch(webhookRoutes({
      'billing_apply_webhook_event': () => json({ result: 'duplicate', status: null })
    }));
    const duplicate = await webhookHandler(webhookRequest(paidEvent));
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toEqual({ received: true, result: 'duplicate' });

    routeFetch(webhookRoutes({
      'billing_apply_webhook_event': () => json({ message: 'db down' }, 500)
    }));
    expect((await webhookHandler(webhookRequest(paidEvent))).status).toBe(503);
  });

  it('evento pendente/divergente gera alerta estruturado sem segredo; processado não', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      routeFetch(webhookRoutes({
        'billing_apply_webhook_event': () => json({
          result: 'pending_unknown_subscription', status: null, attempts: 2
        })
      }));
      const pending = await webhookHandler(webhookRequest(paidEvent));
      expect(pending.status).toBe(200);
      expect(await pending.json())
        .toEqual({ received: true, result: 'pending_unknown_subscription' });
      expect(warn).toHaveBeenCalledTimes(1);
      const alert = JSON.parse(String(warn.mock.calls[0][0]));
      expect(alert).toEqual({
        code: 'BILLING_WEBHOOK_UNMATCHED',
        eventId: 'evt_123',
        eventType: 'PAYMENT_CONFIRMED',
        result: 'pending_unknown_subscription',
        attempts: 2
      });
      expect(String(warn.mock.calls[0][0])).not.toContain(WEBHOOK_TOKEN);
      expect(String(warn.mock.calls[0][0])).not.toContain(SHOP_ID);

      warn.mockClear();
      routeFetch(webhookRoutes({
        'billing_apply_webhook_event': () => json({ result: 'processed', status: 'active' })
      }));
      expect((await webhookHandler(webhookRequest(paidEvent))).status).toBe(200);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('aceita o formato real do id de evento do Asaas e evento não processado', async () => {
    routeFetch({
      'billing_apply_webhook_event': () => json({ result: 'ignored_event', status: null })
    });
    const response = await webhookHandler(webhookRequest({
      id: 'evt_05b708f961d739ea7eba7e4db318f621&368604920',
      event: 'PAYMENT_CHECKOUT_VIEWED',
      payment: {
        id: 'pay_123', subscription: 'sub_123',
        externalReference: SHOP_ID, dueDate: '2026-12-31', status: 'PENDING'
      }
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, result: 'ignored_event' });
    const rpcBody = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(rpcBody.p_event_id).toBe('evt_05b708f961d739ea7eba7e4db318f621_368604920');
    expect(rpcBody.p_event_type).toBe('PAYMENT_CHECKOUT_VIEWED');
  });

  it('evento de assinatura excluída e payload inválido', async () => {
    routeFetch({
      'billing_apply_webhook_event': () => json({ result: 'processed', status: 'canceled' })
    });
    const response = await webhookHandler(webhookRequest({
      id: 'evt_456',
      event: 'SUBSCRIPTION_DELETED',
      subscription: { id: 'sub_123', externalReference: SHOP_ID }
    }));
    expect(response.status).toBe(200);
    const rpcBody = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(rpcBody.p_asaas_subscription_id).toBe('sub_123');
    expect(rpcBody.p_due_date).toBeNull();

    expect((await webhookHandler(webhookRequest({ event: 'PAYMENT_CONFIRMED' }))).status)
      .toBe(400);
  });

  const asaasPaidPayload = (value: number, extra: Record<string, unknown> = {}) => ({
    id: 'evt_05b708f961d739ea7eba7e4db318f621&368604921',
    event: 'PAYMENT_CONFIRMED',
    dateCreated: '2026-12-26 10:00:00',
    payment: {
      object: 'payment',
      id: 'pay_123',
      dateCreated: '2026-12-20',
      customer: 'cus_123',
      subscription: 'sub_123',
      value,
      netValue: Math.round((value - 0.99) * 100) / 100,
      billingType: 'PIX',
      status: 'CONFIRMED',
      dueDate: '2026-12-31',
      paymentDate: '2026-12-26',
      externalReference: SHOP_ID,
      invoiceUrl: 'https://www.asaas.com/i/abc',
      deleted: false,
      ...extra
    }
  });

  it('valor abaixo do preço do plano não ativa: alerta, livro e sem transição', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      // Assinatura no Equipe (7990) paga com valor do Essencial (49,90).
      routeFetch(webhookRoutes({
        'billing_apply_webhook_event': () => json({ result: 'processed', status: 'active' })
      }, { plan_code: 'equipe', price_cents: 7990 }));
      const response = await webhookHandler(webhookRequest(asaasPaidPayload(49.9)));
      expect(response.status).toBe(200);
      expect(await response.json())
        .toEqual({ received: true, result: 'ignored_value_mismatch' });
      const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
      expect(urls.some((url) => url.includes('billing_apply_webhook_event'))).toBe(false);
      expect(urls.some((url) => url.includes('billing_record_charge'))).toBe(true);
      const alert = JSON.parse(String(warn.mock.calls[0][0]));
      expect(alert).toMatchObject({
        code: 'BILLING_WEBHOOK_VALUE_MISMATCH',
        planCode: 'equipe',
        expectedCents: 7990,
        receivedCents: 4990
      });
      expect(String(warn.mock.calls[0][0])).not.toContain(WEBHOOK_TOKEN);
    } finally {
      warn.mockRestore();
    }
  });

  it('valor do plano ativa; multa/juros sobre o preço também ativa', async () => {
    routeFetch(webhookRoutes({
      'billing_apply_webhook_event': () => json({ result: 'processed', status: 'active' })
    }));
    const exact = await webhookHandler(webhookRequest(asaasPaidPayload(49.9)));
    expect(await exact.json()).toEqual({ received: true, result: 'processed' });

    vi.mocked(fetch).mockClear();
    routeFetch(webhookRoutes({
      'billing_apply_webhook_event': () => json({ result: 'processed', status: 'active' })
    }));
    const late = await webhookHandler(webhookRequest(asaasPaidPayload(51.39, {
      originalValue: 49.9, interestValue: 0.5, fineValue: 0.99
    })));
    expect(await late.json()).toEqual({ received: true, result: 'processed' });
  });

  it('leitura do preço indisponível falha fechado: 503 sem ativar, sem piso', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const routes = {
        'billing_subscription_expected_price': () => json({ message: 'function not found' }, 404),
        'billing_subscription_plan_price': () => json({ message: 'function not found' }, 404),
        'billing_record_charge': () => json({ result: 'recorded' }),
        'billing_apply_webhook_event': () => json({ result: 'processed', status: 'active' })
      };
      routeFetch(routes);
      // Nem valor ínfimo nem valor do plano menor ativam sem conferência:
      // plano maior nunca renova pagando o menor durante falha de leitura.
      const tiny = await webhookHandler(webhookRequest(asaasPaidPayload(1)));
      expect(tiny.status).toBe(503);
      const legit = await webhookHandler(webhookRequest(asaasPaidPayload(49.9)));
      expect(legit.status).toBe(503);
      expect(vi.mocked(fetch).mock.calls
        .some(([url]) => String(url).includes('billing_apply_webhook_event'))).toBe(false);
      const codes = warn.mock.calls.map((call) => JSON.parse(String(call[0])).code);
      expect(codes).toContain('BILLING_WEBHOOK_VALUE_CHECK_UNAVAILABLE');
    } finally {
      warn.mockRestore();
    }
  });

  it('payload sem valor não ativa, registra pendência e alerta; vencimento não confere valor', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      routeFetch(webhookRoutes({
        'billing_apply_webhook_event': () => json({ result: 'processed', status: 'active' })
      }));
      const noValue = asaasPaidPayload(49.9);
      delete (noValue.payment as Record<string, unknown>).value;
      const response = await webhookHandler(webhookRequest(noValue));
      expect(await response.json())
        .toEqual({ received: true, result: 'ignored_value_missing' });
      expect(JSON.parse(String(warn.mock.calls[0][0])).code)
        .toBe('BILLING_WEBHOOK_VALUE_MISSING');
      const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
      expect(urls.some((url) => url.includes('billing_apply_webhook_event')))
        .toBe(false);
      const pendingCall = vi.mocked(fetch).mock.calls
        .find(([url]) => String(url)
          .includes('billing_record_reconciliation_pending'));
      expect(JSON.parse(String(pendingCall?.[1]?.body))).toMatchObject({
        p_kind: 'value_missing',
        p_asaas_subscription_id: 'sub_123'
      });

      warn.mockClear();
      vi.mocked(fetch).mockClear();
      routeFetch(webhookRoutes({
        'billing_apply_webhook_event': () => json({ result: 'processed', status: 'past_due' })
      }));
      const overdue = { ...asaasPaidPayload(1), event: 'PAYMENT_OVERDUE' };
      const overdueResponse = await webhookHandler(webhookRequest(overdue));
      expect(await overdueResponse.json()).toEqual({ received: true, result: 'processed' });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('diferença proporcional paga libera o plano maior e atualiza a recorrência', async () => {
    process.env.ASAAS_API_KEY = 'sandbox-key';
    process.env.ASAAS_ENV = 'sandbox';
    try {
      routeFetch({
        'billing_apply_proration_payment': () => json({
          result: 'processed', status: 'active', plan_code: 'equipe',
          price_cents: 7990, payment_method: 'pix',
          asaas_subscription_id: 'sub_123', attempts: 1
        }),
        'billing_record_charge': () => json({ result: 'recorded' }),
        'billing_resolve_reconciliation_pending': () => json({ resolved: 0 }),
        'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({ id: 'sub_123' })
      });
      const response = await webhookHandler(webhookRequest({
        id: 'evt_proration',
        event: 'PAYMENT_CONFIRMED',
        payment: {
          id: 'pay_proration', externalReference: SHOP_ID,
          dueDate: '2027-02-01', status: 'CONFIRMED', value: 15,
          netValue: 14.01, billingType: 'PIX'
        }
      }));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ received: true, result: 'processed' });
      const applyCall = vi.mocked(fetch).mock.calls
        .find(([url]) => String(url).includes('billing_apply_proration_payment'));
      expect(JSON.parse(String(applyCall?.[1]?.body))).toMatchObject({
        p_event_id: 'evt_proration', p_payment_id: 'pay_proration',
        p_amount_cents: 1500
      });
      const updateCall = vi.mocked(fetch).mock.calls
        .find(([url]) => String(url).endsWith('/v3/subscriptions/sub_123'));
      expect(updateCall?.[1]?.method).toBe('PUT');
      expect(JSON.parse(String(updateCall?.[1]?.body))).toMatchObject({ value: 79.9 });
    } finally {
      delete process.env.ASAAS_API_KEY;
      delete process.env.ASAAS_ENV;
    }
  });
});
