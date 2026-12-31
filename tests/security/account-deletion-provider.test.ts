import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as deleteHandler } from '../../api/account/_delete';

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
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

const deleteRequest = (body: unknown) => new Request(
  'https://example.test/api/account/delete',
  {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer session-token'
    },
    body: JSON.stringify(body)
  }
);

const validBody = { confirmation: 'EXCLUIR', password: 'senha-atual' };
const sessionRoute = {
  '/auth/v1/user': () => json({ id: USER_ID, email: 'dono@example.test' })
};
const passwordRoute = {
  '/auth/v1/token': () => json({ user: { id: USER_ID } })
};
const gateRoute = {
  'account_deletion_password_gate': () => json({
    allowed: true, failures: 0, retry_after_seconds: 0
  }),
  'account_deletion_password_failed': () => json({ result: 'recorded' }),
  'account_deletion_password_succeeded': () => json({ result: 'cleared' }),
  '/rest/v1/profiles': () => json([{
    role: 'owner', barbershop_id: null
  }]),
  'billing_account_deletion_context': () => json({
    role: 'owner',
    status: 'trialing',
    asaas_subscription_id: null,
    proration_payment_id: null,
    cancel_at_period_end: false,
    provider_canceled: false
  })
};

describe('exclusão de conta: freio de senha e recorrência no provedor (063)', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it('freio de senha: muitas tentativas incorretas respondem 429 sem conferir a senha', async () => {
    routeFetch({
      ...sessionRoute,
      'account_deletion_password_gate': () => json({
        allowed: false, failures: 5, retry_after_seconds: 420
      }),
      '/auth/v1/token': () => json({ user: { id: USER_ID } })
    });
    const response = await deleteHandler(deleteRequest(validBody));
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      code: 'ACCOUNT_DELETION_PASSWORD_RATE_LIMITED',
      retryAfterSeconds: 420
    });
    const urls = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
    expect(urls.some((url) => url.includes('/auth/v1/token'))).toBe(false);
    expect(urls.some((url) => url.includes('delete_own_account_data')))
      .toBe(false);
  });

  it('senha incorreta registra a tentativa para o freio', async () => {
    routeFetch({
      ...sessionRoute,
      ...gateRoute,
      '/auth/v1/token': () => json({ error: 'invalid_grant' }, 400)
    });
    const response = await deleteHandler(deleteRequest(validBody));
    expect(response.status).toBe(403);
    const urls = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
    expect(urls.some((url) => url.includes('account_deletion_password_failed')))
      .toBe(true);
  });

  it('sem a migração do freio responde 503 sem conferir a senha nem apagar', async () => {
    routeFetch({
      ...sessionRoute,
      'account_deletion_password_gate': () => json(
        { code: 'PGRST202', message: 'function not found' },
        404
      ),
      '/auth/v1/token': () => json({ user: { id: USER_ID } })
    });
    const response = await deleteHandler(deleteRequest(validBody));
    expect(response.status).toBe(503);
    const urls = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
    expect(urls.some((url) => url.includes('/auth/v1/token'))).toBe(false);
  });

  it('cancela a recorrência no provedor antes de apagar os dados', async () => {
    process.env.ASAAS_API_KEY = 'server-only-test-key';
    process.env.ASAAS_ENV = 'sandbox';
    try {
      const order: string[] = [];
      routeFetch({
        ...sessionRoute,
        ...passwordRoute,
        ...gateRoute,
        'billing_account_deletion_context': () => json({
          role: 'owner',
          status: 'past_due',
          asaas_subscription_id: 'sub_123',
          proration_payment_id: 'pay_proration',
          cancel_at_period_end: false,
          provider_canceled: false
        }),
        'api-sandbox.asaas.com/v3/payments/pay_proration': (init) => {
          order.push('delete-payment');
          expect(init?.method).toBe('DELETE');
          return json({ deleted: true });
        },
        'api-sandbox.asaas.com/v3/subscriptions/sub_123': (init) => {
          order.push('cancel-subscription');
          expect(init?.method).toBe('DELETE');
          return json({ deleted: true });
        },
        'billing_mark_provider_canceled': () => {
          order.push('mark');
          return json({ result: 'marked' });
        },
        'delete_own_account_data': () => {
          order.push('rpc');
          return json({ result: 'deleted', role: 'owner', storage_prefix: null });
        },
        '/auth/v1/admin/users/': () => json({})
      });
      const response = await deleteHandler(deleteRequest(validBody));
      expect(response.status).toBe(200);
      expect(order).toEqual([
        'delete-payment', 'cancel-subscription', 'mark', 'rpc'
      ]);
    } finally {
      delete process.env.ASAAS_API_KEY;
      delete process.env.ASAAS_ENV;
    }
  });

  it('falha do provedor ao cancelar impede a exclusão, sem apagar nada', async () => {
    process.env.ASAAS_API_KEY = 'server-only-test-key';
    process.env.ASAAS_ENV = 'sandbox';
    try {
      routeFetch({
        ...sessionRoute,
        ...passwordRoute,
        ...gateRoute,
        'billing_account_deletion_context': () => json({
          role: 'owner',
          status: 'trialing',
          asaas_subscription_id: 'sub_123',
          proration_payment_id: null,
          cancel_at_period_end: false,
          provider_canceled: false
        }),
        'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json(
          { errors: [{ code: 'invalid' }] },
          500
        ),
        'delete_own_account_data': () => json({
          result: 'deleted', role: 'owner', storage_prefix: null
        })
      });
      const response = await deleteHandler(deleteRequest(validBody));
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({
        code: 'ACCOUNT_DELETION_PROVIDER_CANCEL_FAILED'
      });
      const urls = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
      expect(urls.some((url) => url.includes('delete_own_account_data')))
        .toBe(false);
      expect(urls.some((url) => url.includes('/auth/v1/admin/users')))
        .toBe(false);
    } finally {
      delete process.env.ASAAS_API_KEY;
      delete process.env.ASAAS_ENV;
    }
  });

  it('cancelamento já agendado libera a exclusão sem esperar a data efetiva', async () => {
    process.env.ASAAS_API_KEY = 'server-only-test-key';
    process.env.ASAAS_ENV = 'sandbox';
    try {
      routeFetch({
        ...sessionRoute,
        ...passwordRoute,
        ...gateRoute,
        'billing_account_deletion_context': () => json({
          role: 'owner',
          status: 'active',
          asaas_subscription_id: 'sub_123',
          proration_payment_id: null,
          cancel_at_period_end: true,
          provider_canceled: false
        }),
        // Recorrência já encerrada no agendamento: 404 é sucesso.
        'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json({}, 404),
        'billing_mark_provider_canceled': () => json({ result: 'marked' }),
        'delete_own_account_data': () => json({
          result: 'deleted', role: 'owner', storage_prefix: null
        }),
        '/auth/v1/admin/users/': () => json({})
      });
      const response = await deleteHandler(deleteRequest(validBody));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ deleted: true });
    } finally {
      delete process.env.ASAAS_API_KEY;
      delete process.env.ASAAS_ENV;
    }
  });
});

