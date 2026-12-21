import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sanitizeCharge } from '../../api/billing/_asaas';
import { GET as historyHandler } from '../../api/billing/_history';

const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SHOP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const OTHER_SHOP_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const routeFetch = (routes: Record<string, (init?: RequestInit) => Response>) => {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input);
    for (const [fragment, handler] of Object.entries(routes)) {
      if (url.includes(fragment)) return handler(init);
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
};

const contextWithSubscription = {
  barbershop_id: SHOP_ID,
  subscription: { asaas_subscription_id: 'sub_123' }
};

const historyRequest = (query = '') => new Request(
  `https://example.test/api/billing/history${query}`,
  { method: 'GET', headers: { authorization: 'Bearer token-do-dono' } }
);

describe('billing history endpoint (fase 2)', () => {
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

  it('sem chave Asaas responde indisponível sem chamar ninguém', async () => {
    delete process.env.ASAAS_API_KEY;
    const response = await historyHandler(historyRequest());
    expect(response.status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sem sessão válida é 401; quem não é dono é 403', async () => {
    routeFetch({ '/auth/v1/user': () => json({}, 401) });
    expect((await historyHandler(historyRequest())).status).toBe(401);

    routeFetch({
      '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
      'billing_owner_context': () => json(null)
    });
    expect((await historyHandler(historyRequest())).status).toBe(403);
  });

  it('devolve só as cobranças sanitizadas da própria assinatura', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
      'billing_owner_context': () => json(contextWithSubscription),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () => json({
        data: [
          {
            id: 'pay_2', dueDate: '2027-01-31', paymentDate: null, value: 49.9,
            status: 'PENDING', billingType: 'PIX',
            invoiceUrl: 'https://www.asaas.com/i/abc',
            customer: 'cus_123', creditCard: { creditCardNumber: '1234' }
          },
          {
            id: 'pay_1', dueDate: '2026-12-31', paymentDate: '2026-12-30', value: 49.9,
            status: 'RECEIVED', billingType: 'CREDIT_CARD',
            invoiceUrl: 'https://evil.example/i/abc'
          },
          { id: 'pay_invalido', dueDate: '31/12/2026', value: '49,90', status: 'PENDING' }
        ]
      })
    });
    const response = await historyHandler(historyRequest());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.charges).toEqual([
      {
        id: 'pay_2', dueDate: '2027-01-31', paymentDate: null, valueCents: 4990, netValueCents: null,
        status: 'PENDING', billingType: 'PIX', invoiceUrl: 'https://www.asaas.com/i/abc'
      },
      {
        id: 'pay_1', dueDate: '2026-12-31', paymentDate: '2026-12-30', valueCents: 4990, netValueCents: null,
        status: 'RECEIVED', billingType: 'CREDIT_CARD', invoiceUrl: null
      }
    ]);
    expect(JSON.stringify(body)).not.toMatch(/creditCard|cus_123|1234/);
  });

  it('isolamento: id de outra barbearia na query é ignorado', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
      'billing_owner_context': () => json(contextWithSubscription),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () => json({ data: [] })
    });
    const response = await historyHandler(
      historyRequest(`?barbershopId=${OTHER_SHOP_ID}&subscriptionId=sub_outra`)
    );
    expect(response.status).toBe(200);
    const asaasCalls = vi.mocked(fetch).mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.includes('asaas.com'));
    expect(asaasCalls).toHaveLength(1);
    expect(asaasCalls[0]).toContain('/subscriptions/sub_123/payments');
    expect(asaasCalls[0]).not.toContain('sub_outra');
    const contextCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).includes('billing_owner_context'));
    expect(JSON.parse(String(contextCall?.[1]?.body))).toEqual({ p_user_id: OWNER_ID });
  });

  it('sem assinatura ainda devolve lista vazia sem chamar o Asaas', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
      'billing_owner_context': () => json({ barbershop_id: SHOP_ID, subscription: null })
    });
    const response = await historyHandler(historyRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ charges: [] });
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('asaas.com')))
      .toBe(false);
  });

  it('falha do provedor é 502 sanitizado', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
      'billing_owner_context': () => json(contextWithSubscription),
      'api-sandbox.asaas.com/v3/subscriptions/sub_123/payments': () =>
        json({ errors: [{ description: 'detalhe interno' }] }, 500)
    });
    const response = await historyHandler(historyRequest());
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ code: 'BILLING_PROVIDER_ERROR' });
  });

  it('sanitizeCharge rejeita formato inválido e converte valor para centavos', () => {
    expect(sanitizeCharge(null)).toBeNull();
    expect(sanitizeCharge({
      id: 'pay_1', dueDate: '2027-01-31', value: 79.9, status: 'OVERDUE',
      billingType: 'BOLETO', invoiceUrl: 'http://www.asaas.com/i/abc'
    })).toEqual({
      id: 'pay_1', dueDate: '2027-01-31', paymentDate: null, valueCents: 7990, netValueCents: null,
      status: 'OVERDUE', billingType: null, invoiceUrl: null
    });
    expect(sanitizeCharge({
      id: 'pay_1', dueDate: '2027-01-31', value: -1, status: 'PENDING'
    })).toBeNull();
  });
});
