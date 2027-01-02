import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAsaasClient } from '../../api/billing/_asaas';
import { POST as subscriptionHandler } from '../../api/billing/_subscription';
import { POST as webhookHandler } from '../../api/billing/_webhook';

/**
 * Regressões do encerramento no provedor (migração 074): cancelar de
 * novo, reassinar e desfazer o cancelamento nunca deixam duas
 * recorrências cobrando juntas; limpeza de órfão que falha gera
 * pendência provider_orphan; troca de valor atualiza a fatura de
 * renovação já emitida (updatePendingPayments).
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

const contextWith = (subscription: Record<string, unknown>) => ({
  barbershop_id: SHOP_ID,
  barbershop_name: 'Barbearia Teste',
  owner_name: 'Dono Teste',
  active_barbers: 1,
  subscription: {
    status: 'active',
    plan_code: 'essencial',
    payment_method: 'pix',
    asaas_customer_id: 'cus_123',
    asaas_subscription_id: 'sub_123',
    trial_started_at: null,
    trial_ends_at: null,
    current_period_started_at: null,
    current_period_ends_at: new Date(
      Date.now() + 10 * 24 * 60 * 60 * 1000
    ).toISOString(),
    provider_canceled_at: null,
    ...subscription
  }
});

const plan = {
  code: 'essencial', name: 'Essencial', price_cents: 5990,
  monthly_price_cents: 5990, annual_price_cents: 59900,
  founder_monthly_price_cents: 4990, founder_annual_price_cents: 49900,
  max_barbers: 2, trial_days: 14, self_serve: true
};

const supabaseRoutes = (context: unknown, planBody: unknown = plan) => ({
  '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
  'billing_owner_context': () => json(context),
  'billing_get_plan': () => json(planBody),
  'billing_upsert_subscription': (init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body));
    return json({ status: payload.p_status, plan_code: payload.p_plan_code });
  },
  'billing_schedule_cancellation': () => json({
    status: 'active', plan_code: 'essencial', cancel_at_period_end: true,
    cancellation_effective_at: '2027-02-01T00:00:00.000Z'
  }),
  'billing_schedule_plan_change': () => json({
    status: 'active', plan_code: 'equipe',
    pending_plan_code: 'essencial', pending_plan_kind: 'downgrade_renewal',
    pending_plan_effective_at: '2027-02-01T00:00:00.000Z',
    proration_amount_cents: null, proration_payment_id: null,
    proration_invoice_url: null, already_scheduled: false
  }),
  'billing_reserve_subscription': () => json({ reserved: true }),
  'billing_reserve_provider_operation': () => json({ reserved: true }),
  'billing_release_subscription_reservation': () => json({ released: true }),
  'billing_mark_provider_canceled_for_barbershop': () => json({
    result: 'marked'
  }),
  'billing_record_reconciliation_pending': () => json({ result: 'recorded' }),
  'billing_resolve_reconciliation_pending': () => json({ resolved: 0 })
});

const request = (body: unknown) => new Request(
  'https://example.test/api/billing/subscription',
  {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer owner-session'
    },
    body: JSON.stringify(body)
  }
);

const calls = () => vi.mocked(fetch).mock.calls
  .map(([url, init]) => ({ url: String(url), method: init?.method, init }));

const orphanPendingBody = () => {
  const call = calls().find(({ url }) =>
    url.includes('billing_record_reconciliation_pending'));
  return call ? JSON.parse(String(call.init?.body)) : null;
};

describe('encerramento no provedor sem duplicar recorrência (074)', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
    process.env.ASAAS_API_KEY = 'sandbox-test-key';
    process.env.ASAAS_ENV = 'sandbox';
    process.env.ASAAS_WEBHOOK_TOKEN = 'webhook-test-token';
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

  it('cancelar repetido sem confirmação encerra no provedor e marca', async () => {
    routeFetch({
      ...supabaseRoutes(contextWith({ status: 'canceled' })),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({
        deleted: true
      })
    });
    const response = await subscriptionHandler(request({ action: 'cancel' }));
    expect(response.status).toBe(200);
    const deleteCall = calls().find(({ url }) =>
      url.endsWith('/v3/subscriptions/sub_123'));
    expect(deleteCall?.method).toBe('DELETE');
    const markCall = calls().find(({ url }) =>
      url.includes('billing_mark_provider_canceled_for_barbershop'));
    expect(JSON.parse(String(markCall?.init?.body)))
      .toEqual({ p_barbershop_id: SHOP_ID });
  });

  it('cancelar repetido já confirmado não toca no provedor', async () => {
    routeFetch({
      ...supabaseRoutes(contextWith({
        status: 'canceled',
        provider_canceled_at: '2026-12-31T00:00:00.000Z'
      }))
    });
    const response = await subscriptionHandler(request({ action: 'cancel' }));
    expect(response.status).toBe(200);
    expect(calls().some(({ url }) => url.includes('asaas.com'))).toBe(false);
  });

  it('cancelar repetido com falha no provedor não é sucesso e gera pendência', async () => {
    routeFetch({
      ...supabaseRoutes(contextWith({ status: 'canceled' })),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json(
        { errors: [] }, 500
      )
    });
    const response = await subscriptionHandler(request({ action: 'cancel' }));
    expect(response.status).toBe(502);
    expect(orphanPendingBody()).toMatchObject({
      p_kind: 'provider_orphan',
      p_event_id: 'orphan_sub_sub_123',
      p_asaas_subscription_id: 'sub_123'
    });
  });

  it('reassinar encerra a recorrência antiga antes de criar a nova', async () => {
    routeFetch({
      ...supabaseRoutes(contextWith({ status: 'canceled' })),
      'api-sandbox.asaas.com/v3/subscriptions/sub_456/payments': () => json({
        data: []
      }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({
        deleted: true
      }),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_456' })
    });
    const response = await subscriptionHandler(request({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix'
    }));
    expect(response.status).toBe(201);
    const urls = calls().map(({ url, method }) => `${method} ${url}`);
    const deleteAt = urls.findIndex((entry) =>
      entry.startsWith('DELETE') && entry.endsWith('/v3/subscriptions/sub_123'));
    const createAt = urls.findIndex((entry) =>
      entry.startsWith('POST') && entry.endsWith('/v3/subscriptions'));
    expect(deleteAt).toBeGreaterThanOrEqual(0);
    expect(deleteAt).toBeLessThan(createAt);
  });

  it('reassinar com falha ao encerrar a antiga não cria a segunda', async () => {
    routeFetch({
      ...supabaseRoutes(contextWith({ status: 'canceled' })),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json(
        { errors: [] }, 500
      )
    });
    const response = await subscriptionHandler(request({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix'
    }));
    expect(response.status).toBe(502);
    expect(calls().some(({ url, method }) =>
      method === 'POST' && url.endsWith('/v3/subscriptions'))).toBe(false);
    expect(orphanPendingBody()).toMatchObject({ p_kind: 'provider_orphan' });
    expect(calls().some(({ url }) =>
      url.includes('billing_release_subscription_reservation'))).toBe(true);
  });

  it('desfazer com exclusão da antiga falhando não recria recorrência', async () => {
    const effectiveAt = new Date(
      Date.now() + 10 * 24 * 60 * 60 * 1000
    ).toISOString();
    routeFetch({
      ...supabaseRoutes(contextWith({
        cancel_at_period_end: true,
        cancellation_effective_at: effectiveAt
      })),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json(
        { errors: [] }, 500
      )
    });
    const response = await subscriptionHandler(request({
      action: 'undo_cancel'
    }));
    expect(response.status).toBe(502);
    expect(calls().some(({ url, method }) =>
      method === 'POST' && url.endsWith('/v3/subscriptions'))).toBe(false);
    expect(orphanPendingBody()).toMatchObject({
      p_kind: 'provider_orphan',
      p_asaas_subscription_id: 'sub_123'
    });
    expect(calls().some(({ url }) =>
      url.includes('billing_release_subscription_reservation'))).toBe(true);
  });

  it('desfazer já confirmado recria sem encerrar de novo', async () => {
    const effectiveAt = new Date(
      Date.now() + 10 * 24 * 60 * 60 * 1000
    ).toISOString();
    routeFetch({
      ...supabaseRoutes(contextWith({
        cancel_at_period_end: true,
        cancellation_effective_at: effectiveAt,
        provider_canceled_at: '2026-12-31T00:00:00.000Z'
      })),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_789' })
    });
    const response = await subscriptionHandler(request({
      action: 'undo_cancel'
    }));
    expect(response.status).toBe(200);
    expect(calls().some(({ method }) => method === 'DELETE')).toBe(false);
  });

  it('falha de limpeza de órfão registra pendência provider_orphan', async () => {
    routeFetch({
      ...supabaseRoutes(contextWith({
        status: 'canceled',
        provider_canceled_at: '2026-12-31T00:00:00.000Z'
      })),
      'billing_upsert_subscription': () => json(
        { message: 'BILLING_BARBER_LIMIT_EXCEEDED' }, 400
      ),
      'api-sandbox.asaas.com/v3/subscriptions/sub_999': () => json(
        { errors: [] }, 500
      ),
      'api-sandbox.asaas.com/v3/subscriptions': () => json({ id: 'sub_999' })
    });
    const response = await subscriptionHandler(request({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix'
    }));
    expect(response.status).toBe(422);
    expect(orphanPendingBody()).toMatchObject({
      p_kind: 'provider_orphan',
      p_event_id: 'orphan_sub_sub_999',
      p_asaas_subscription_id: 'sub_999'
    });
  });

  it('downgrade atualiza a fatura já emitida com updatePendingPayments', async () => {
    routeFetch({
      ...supabaseRoutes(contextWith({ plan_code: 'equipe' })),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({
        id: 'sub_123'
      })
    });
    const response = await subscriptionHandler(request({
      action: 'change_plan', planCode: 'essencial'
    }));
    expect(response.status).toBe(200);
    const updateCall = calls().find(({ url, method }) =>
      method === 'PUT' && url.endsWith('/v3/subscriptions/sub_123'));
    expect(JSON.parse(String(updateCall?.init?.body))).toMatchObject({
      value: 59.9, updatePendingPayments: true
    });
  });

  it('cliente Asaas só envia updatePendingPayments quando pedido', async () => {
    const bodies: unknown[] = [];
    const client = createAsaasClient(
      {
        apiKey: 'sandbox-test-key', environment: 'sandbox',
        baseUrl: 'https://api-sandbox.asaas.com/v3'
      },
      async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return json({ id: 'sub_123' });
      }
    );
    await client.updateSubscription('sub_123', {
      billingType: 'PIX', value: 49.9
    });
    await client.updateSubscription('sub_123', {
      billingType: 'PIX', value: 79.9, updatePendingPayments: true
    });
    expect(bodies[0]).not.toHaveProperty('updatePendingPayments');
    expect(bodies[1]).toMatchObject({ updatePendingPayments: true });
  });

  it('webhook proporcional libera plano maior atualizando fatura emitida', async () => {
    routeFetch({
      'billing_apply_proration_payment': () => json({
        result: 'processed', status: 'active', plan_code: 'equipe',
        price_cents: 7990, payment_method: 'pix',
        asaas_subscription_id: 'sub_123', attempts: 1
      }),
      'billing_record_charge': () => json({ result: 'recorded' }),
      'billing_resolve_reconciliation_pending': () => json({ resolved: 0 }),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({
        id: 'sub_123'
      })
    });
    const response = await webhookHandler(new Request(
      'https://example.test/api/billing/webhook',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'asaas-access-token': 'webhook-test-token'
        },
        body: JSON.stringify({
          id: 'evt_proration',
          event: 'PAYMENT_CONFIRMED',
          payment: {
            id: 'pay_proration', externalReference: SHOP_ID,
            dueDate: '2027-02-01', status: 'CONFIRMED', value: 15,
            netValue: 14.01, billingType: 'PIX'
          }
        })
      }
    ));
    expect(response.status).toBe(200);
    const updateCall = calls().find(({ url, method }) =>
      method === 'PUT' && url.endsWith('/v3/subscriptions/sub_123'));
    expect(JSON.parse(String(updateCall?.init?.body))).toMatchObject({
      value: 79.9, updatePendingPayments: true
    });
  });

  it('migração 074 expõe a marca, o novo tipo e limpa a marca na troca', () => {
    const migration = readFileSync(
      new URL(
        '../../supabase/migrations/'
        + '20260809007400_billing_provider_cancellation_and_orphan_reconciliation.sql',
        import.meta.url
      ),
      'utf8'
    );
    expect(migration).toContain("'provider_orphan'");
    expect(migration).toContain(
      "'provider_canceled_at', s.provider_canceled_at"
    );
    expect(migration).toContain(
      'billing_mark_provider_canceled_for_barbershop'
    );
    expect(migration).toMatch(
      /provider_canceled_at = case[\s\S]*?then null else s\.provider_canceled_at end/
    );
    expect(migration).not.toMatch(
      /grant execute on function public\.billing_mark_provider_canceled_for_barbershop\(uuid\)\s+to (anon|authenticated)/
    );
  });
});
