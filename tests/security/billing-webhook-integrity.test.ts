import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCharge } from '../../api/billing/_charges';
import { POST as webhookHandler } from '../../api/billing/_webhook';

const SHOP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const WEBHOOK_TOKEN = 'webhook-token-de-teste';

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

const migration = readFileSync(
  new URL(
    '../../supabase/migrations/20260809007300_billing_webhook_value_and_ledger_integrity.sql',
    import.meta.url
  ),
  'utf8'
);

describe('integridade do webhook de cobrança (073)', () => {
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

  const chargeInput = {
    eventId: 'evt_1',
    paymentId: 'pay_1',
    subscriptionId: null,
    externalReference: SHOP_ID,
    providerStatus: 'CONFIRMED',
    grossCents: 1500,
    netCents: 1401,
    dueDate: '2027-02-01',
    paidDate: null,
    billingType: 'PIX',
    source: 'webhook' as const
  };

  it('livro só é sucesso quando a RPC confirma a gravação', async () => {
    for (const result of ['recorded', 'updated', 'duplicate', 'ignored_stale_status']) {
      routeFetch({ 'billing_record_charge': () => json({ result }) });
      expect(await recordCharge(chargeInput)).toBe(true);
    }
    // Cobrança proporcional sem localização ou de outro tenant não
    // gravou: é falha para a pendência aparecer, nunca sucesso.
    for (const result of ['unmatched_subscription', 'ignored_tenant_mismatch']) {
      routeFetch({ 'billing_record_charge': () => json({ result }) });
      expect(await recordCharge(chargeInput)).toBe(false);
    }
    routeFetch({ 'billing_record_charge': () => json({ message: 'db down' }, 500) });
    expect(await recordCharge(chargeInput)).toBe(false);
  });

  it('proporcional paga sem gravar no livro gera pendência registrada', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      routeFetch({
        'billing_apply_proration_payment': () => json({
          result: 'processed', status: 'active', plan_code: 'equipe',
          price_cents: null, payment_method: 'pix',
          asaas_subscription_id: null, attempts: 1
        }),
        'billing_record_charge': () => json({ result: 'unmatched_subscription' }),
        'billing_record_reconciliation_pending': () => json({ result: 'recorded' })
      });
      const response = await webhookHandler(webhookRequest({
        id: 'evt_proration_073',
        event: 'PAYMENT_CONFIRMED',
        payment: {
          id: 'pay_proration', externalReference: SHOP_ID,
          dueDate: '2027-02-01', status: 'CONFIRMED', value: 15,
          netValue: 14.01, billingType: 'PIX'
        }
      }));
      expect(response.status).toBe(200);
      const pendingCall = vi.mocked(fetch).mock.calls
        .find(([url]) => String(url)
          .includes('billing_record_reconciliation_pending'));
      expect(JSON.parse(String(pendingCall?.[1]?.body))).toMatchObject({
        p_kind: 'charge_record_failed',
        p_asaas_payment_id: 'pay_proration'
      });
    } finally {
      warn.mockRestore();
    }
  });

  it('assinatura pendente guarda valor e não gera pendência espúria do livro', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      routeFetch({
        // Assinatura ainda não gravada: preço não encontrado.
        'billing_subscription_expected_price': () => json(null),
        'billing_apply_webhook_event': () => json({
          result: 'pending_unknown_subscription', status: null, attempts: 1
        }),
        'billing_record_charge': () => json({ result: 'unmatched_subscription' }),
        'billing_record_reconciliation_pending': () => json({ result: 'recorded' })
      });
      const response = await webhookHandler(webhookRequest({
        id: 'evt_pending_073',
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
        .toEqual({ received: true, result: 'pending_unknown_subscription' });
      const applyCall = vi.mocked(fetch).mock.calls
        .find(([url]) => String(url).includes('billing_apply_webhook_event'));
      expect(JSON.parse(String(applyCall?.[1]?.body))).toMatchObject({
        p_payment_id: 'pay_123',
        p_amount_cents: 4990
      });
      expect(vi.mocked(fetch).mock.calls
        .some(([url]) => String(url)
          .includes('billing_record_reconciliation_pending'))).toBe(false);
    } finally {
      warn.mockRestore();
    }
  });

  it('antes da migração 073 degrada para a chamada antiga da RPC', async () => {
    let applyCalls = 0;
    routeFetch({
      'billing_subscription_expected_price': () => json({
        plan_code: 'essencial', price_cents: 4990
      }),
      'billing_apply_webhook_event': (init?: RequestInit) => {
        applyCalls += 1;
        const body = JSON.parse(String(init?.body));
        // RPC nova ainda não existe: forma com valor é recusada e a
        // forma antiga, sem valor, continua valendo.
        if ('p_amount_cents' in body) {
          return json({ message: 'function not found' }, 404);
        }
        return json({ result: 'processed', status: 'active' });
      },
      'billing_record_charge': () => json({ result: 'recorded' })
    });
    const response = await webhookHandler(webhookRequest({
      id: 'evt_fallback_073',
      event: 'PAYMENT_CONFIRMED',
      payment: {
        id: 'pay_123', subscription: 'sub_123',
        externalReference: SHOP_ID, dueDate: '2026-12-31',
        status: 'CONFIRMED', value: 49.9, netValue: 48.91,
        billingType: 'PIX'
      }
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, result: 'processed' });
    expect(applyCalls).toBe(2);
  });

  it('migração grava cobrança/valor no pendente e reaplica conferindo', () => {
    expect(migration).toContain('add column payment_id text');
    expect(migration).toContain('add column amount_cents integer');
    expect(migration).toContain('p_payment_id text default null');
    expect(migration).toContain('p_amount_cents integer default null');
    expect(migration).toContain(
      'drop function if exists public.billing_apply_webhook_event('
    );
    // Reaplicação passa o gravado e confere contra o preço do plano.
    expect(migration).toContain('v_pending.payment_id');
    expect(migration).toContain('v_pending.amount_cents');
    expect(migration).toContain('p_amount_cents < v_expected_cents');
    expect(migration).toContain("'value_mismatch'");
    expect(migration).toContain("'ignored_value_mismatch'");
    // Sem valor gravado não ativa: pendência e resultado próprio.
    expect(migration).toContain('elsif p_amount_cents is null then');
    expect(migration).toContain("'value_missing'");
    expect(migration).toContain("'pending_reconciliation'");
    // Downgrade agendado espera o preço menor pelo vencimento.
    expect(migration).toContain("pending_plan_kind = 'downgrade_renewal'");
    expect(migration).not.toMatch(
      /grant execute on function public\.billing_apply_webhook_event\([^)]*\)\s+to (anon|authenticated)/
    );
  });

  it('migração mantém ativa no estorno de ciclo antigo', () => {
    expect(migration).toContain(
      'p_due_date < v_sub.current_period_started_at::date'
    );
    expect(migration).toContain("v_sub.status = 'active'");
    expect(migration).toContain('v_sub.current_period_ends_at > v_now');
    // Estorno do ciclo vigente mantém past_due com tolerância (063).
    expect(migration).toContain("set status = 'past_due'");
    expect(migration).toContain("interval '3 days'");
  });

  it('migração localiza a proporcional no livro sem o corpo escolher tenant', () => {
    expect(migration).toContain('s.proration_payment_id = p_asaas_payment_id');
    expect(migration).toContain("'unmatched_subscription'");
    expect(migration).toContain("'ignored_tenant_mismatch'");
    expect(migration).not.toMatch(
      /grant execute on function public\.billing_record_charge\([^)]*\)\s+to (anon|authenticated)/
    );
  });
});
