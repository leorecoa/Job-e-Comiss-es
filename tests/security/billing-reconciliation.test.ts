import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as webhookHandler } from '../../api/billing/_webhook';

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SHOP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const WEBHOOK_TOKEN = 'webhook-token-de-teste-1234567890';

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
  'billing_account_deletion_context': () => json({
    role: 'owner',
    status: 'trialing',
    asaas_subscription_id: null,
    proration_payment_id: null,
    cancel_at_period_end: false,
    provider_canceled: false
  })
};

describe('webhook: pendências de reconciliação e upgrade proporcional (063)', () => {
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
    delete process.env.ASAAS_API_KEY;
    delete process.env.ASAAS_ENV;
  });

  const webhookRequest = (body: unknown) => new Request(
    'https://example.test/api/billing/webhook',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'asaas-access-token': WEBHOOK_TOKEN
      },
      body: JSON.stringify(body)
    }
  );

  const prorationEvent = {
    id: 'evt_proration_063',
    event: 'PAYMENT_CONFIRMED',
    payment: {
      id: 'pay_proration', externalReference: SHOP_ID,
      dueDate: '2027-02-01', status: 'CONFIRMED', value: 15,
      netValue: 14.01, billingType: 'PIX'
    }
  };

  it('falha ao atualizar a recorrência após liberar o plano maior responde 503 e registra pendência', async () => {
    process.env.ASAAS_API_KEY = 'server-only-test-key';
    process.env.ASAAS_ENV = 'sandbox';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      routeFetch({
        'billing_apply_proration_payment': () => json({
          result: 'processed', status: 'active', plan_code: 'equipe',
          price_cents: 7990, payment_method: 'pix',
          asaas_subscription_id: 'sub_123', attempts: 1
        }),
        'billing_record_charge': () => json({ result: 'recorded' }),
        'billing_record_reconciliation_pending': () => json({ result: 'recorded' }),
        'api-sandbox.asaas.com/v3/subscriptions/sub_123': () => json(
          { errors: [{ code: 'invalid' }] },
          500
        )
      });
      const response = await webhookHandler(webhookRequest(prorationEvent));
      expect(response.status).toBe(503);
      const pendingCall = vi.mocked(fetch).mock.calls
        .find(([url]) => String(url)
          .includes('billing_record_reconciliation_pending'));
      expect(JSON.parse(String(pendingCall?.[1]?.body))).toMatchObject({
        p_kind: 'proration_provider_update_failed',
        p_asaas_subscription_id: 'sub_123',
        p_expected_cents: 7990
      });
    } finally {
      warn.mockRestore();
    }
  });

  it('valor divergente registra pendência no banco, além do livro', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      routeFetch({
        'billing_subscription_expected_price': () => json({
          plan_code: 'equipe', price_cents: 7990
        }),
        'billing_record_charge': () => json({ result: 'recorded' }),
        'billing_record_reconciliation_pending': () => json({ result: 'recorded' }),
        'billing_apply_webhook_event': () => json({
          result: 'processed', status: 'active'
        })
      });
      const response = await webhookHandler(webhookRequest({
        id: 'evt_mismatch_063',
        event: 'PAYMENT_CONFIRMED',
        payment: {
          id: 'pay_123', subscription: 'sub_123',
          externalReference: SHOP_ID, dueDate: '2026-12-31',
          status: 'CONFIRMED', value: 49.9, netValue: 48.91,
          billingType: 'PIX'
        }
      }));
      expect(response.status).toBe(200);
      expect(await response.json())
        .toEqual({ received: true, result: 'ignored_value_mismatch' });
      const pendingCall = vi.mocked(fetch).mock.calls
        .find(([url]) => String(url)
          .includes('billing_record_reconciliation_pending'));
      expect(JSON.parse(String(pendingCall?.[1]?.body))).toMatchObject({
        p_kind: 'value_mismatch',
        p_expected_cents: 7990,
        p_received_cents: 4990
      });
    } finally {
      warn.mockRestore();
    }
  });

  it('falha no livro de cobranças registra pendência; sem pendência, 503 para reenvio', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const paidEvent = {
        id: 'evt_charge_063',
        event: 'PAYMENT_CONFIRMED',
        payment: {
          id: 'pay_123', subscription: 'sub_123',
          externalReference: SHOP_ID, dueDate: '2026-12-31',
          status: 'CONFIRMED', value: 49.9, netValue: 48.91,
          billingType: 'PIX'
        }
      };
      const baseRoutes = {
        'billing_subscription_expected_price': () => json({
          plan_code: 'essencial', price_cents: 4990
        }),
        'billing_apply_webhook_event': () => json({
          result: 'processed', status: 'active'
        }),
        'billing_record_charge': () => json({ message: 'db down' }, 500)
      };
      routeFetch({
        ...baseRoutes,
        'billing_record_reconciliation_pending': () => json({ result: 'recorded' })
      });
      const withPending = await webhookHandler(webhookRequest(paidEvent));
      expect(withPending.status).toBe(200);

      vi.mocked(fetch).mockClear();
      routeFetch({
        ...baseRoutes,
        'billing_record_reconciliation_pending': () => json(
          { message: 'function not found' },
          404
        )
      });
      const withoutPending = await webhookHandler(webhookRequest(paidEvent));
      expect(withoutPending.status).toBe(503);
    } finally {
      warn.mockRestore();
    }
  });

  it('estorno e chargeback chegam à RPC de transição', async () => {
    for (const eventType of [
      'PAYMENT_REFUNDED',
      'PAYMENT_CHARGEBACK_REQUESTED'
    ]) {
      vi.mocked(fetch).mockClear();
      routeFetch({
        'billing_apply_webhook_event': () => json({
          result: 'processed', status: 'past_due'
        }),
        'billing_record_charge': () => json({ result: 'recorded' })
      });
      const response = await webhookHandler(webhookRequest({
        id: `evt_${eventType.toLowerCase()}`,
        event: eventType,
        payment: {
          id: 'pay_123', subscription: 'sub_123',
          externalReference: SHOP_ID, dueDate: '2026-12-31',
          status: eventType === 'PAYMENT_REFUNDED'
            ? 'REFUNDED' : 'CHARGEBACK_REQUESTED',
          value: 49.9, billingType: 'PIX'
        }
      }));
      expect(response.status).toBe(200);
      const applyCall = vi.mocked(fetch).mock.calls
        .find(([url]) => String(url).includes('billing_apply_webhook_event'));
      expect(JSON.parse(String(applyCall?.[1]?.body)).p_event_type)
        .toBe(eventType);
    }
  });
});

describe('migração 063 de reconciliação e exclusão', () => {
  const migration = readFileSync(
    new URL(
      '../../supabase/migrations/20260809006300_billing_reconciliation_and_account_deletion.sql',
      import.meta.url
    ),
    'utf8'
  );

  it('bloqueia qualquer recorrência viva e libera cancelamento agendado', () => {
    expect(migration).toContain('provider_canceled_at is null');
    expect(migration).toContain('cancel_at_period_end is false');
    expect(migration).toContain("s.status <> 'canceled'");
  });

  it('tabelas novas fechadas e RPCs só do servidor', () => {
    expect(migration).toContain(
      'create table public.billing_reconciliation_pending'
    );
    expect(migration).toContain(
      'create table public.account_deletion_password_attempts'
    );
    expect(migration).toContain(
      'alter table public.billing_reconciliation_pending enable row level security'
    );
    expect(migration).not.toMatch(
      /grant execute on function public\.(billing_record_reconciliation_pending|account_deletion_password_gate|billing_account_deletion_context)\([^)]*\)\s+to (anon|authenticated)/
    );
  });

  it('estorno e chargeback voltam a inadimplente com pendência registrada', () => {
    expect(migration).toContain("'PAYMENT_REFUNDED'");
    expect(migration).toContain("'PAYMENT_CHARGEBACK_REQUESTED'");
    expect(migration).toContain('billing_insert_reconciliation_pending');
    expect(migration).toContain("'pending_reconciliation'");
  });
});
