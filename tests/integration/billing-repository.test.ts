import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), online: true, local: false }));
vi.mock('../../lib/supabase', () => ({
  get isSupabaseConfigured() { return mocks.online; },
  get shouldUseLocalFallback() { return mocks.local; },
  supabase: { auth: { getSession: mocks.getSession } }
}));
import {
  BillingError,
  billingErrorMessage,
  postBillingAction,
  sanitizeInvoiceUrl
} from '../../services/billingRepository';

const jsonResponse = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body
}) as Response;

describe('billing repository (E3)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.online = true;
    mocks.local = false;
    mocks.getSession.mockResolvedValue({ data: { session: { access_token: 'token-do-dono' } } });
  });

  it('assina chamando o endpoint com a sessão e devolve a fatura do Asaas', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({
      status: 'trialing', planCode: 'essencial', paymentMethod: 'pix', priceCents: 4990,
      trialEndsAt: '2027-01-15T00:00:00Z', nextDueDate: '2027-01-15',
      invoiceUrl: 'https://www.asaas.com/i/abc'
    }, 201));
    const result = await postBillingAction(
      { action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix', cpfCnpj: '12345678909' },
      fetchFn as unknown as typeof fetch
    );
    expect(result).toMatchObject({ status: 'trialing', planCode: 'essencial', invoiceUrl: 'https://www.asaas.com/i/abc' });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/billing/subscription');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer token-do-dono');
    expect(JSON.parse(String(init.body))).toEqual({
      action: 'subscribe', planCode: 'essencial', paymentMethod: 'pix', cpfCnpj: '12345678909'
    });
  });

  it('sem chaves (503 BILLING_UNAVAILABLE) mostra indisponível sem quebrar', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ code: 'BILLING_UNAVAILABLE' }, 503));
    const error = await postBillingAction(
      { action: 'subscribe', planCode: 'equipe', paymentMethod: 'credit_card', cpfCnpj: '12345678909' },
      fetchFn as unknown as typeof fetch
    ).catch((e) => e);
    expect(error).toBeInstanceOf(BillingError);
    expect(error).toMatchObject({ code: 'BILLING_UNAVAILABLE', httpStatus: 503 });
    expect(error.message).toContain('ainda não está ativada');
    expect(error.message).toContain('agenda segue funcionando');
  });

  it('traduz limite de barbeiros e CPF inválido para linguagem humana', async () => {
    for (const [code, status, trecho] of [
      ['BILLING_BARBER_LIMIT_EXCEEDED', 422, 'plano Equipe'],
      ['BILLING_CPF_CNPJ_INVALID', 422, 'CPF ou CNPJ'],
      ['BILLING_PROVIDER_ERROR', 502, 'provedor de pagamento']
    ] as const) {
      const fetchFn = vi.fn(async () => jsonResponse({ code }, status));
      const error = await postBillingAction(
        { action: 'change_plan', planCode: 'essencial', paymentMethod: 'pix' },
        fetchFn as unknown as typeof fetch
      ).catch((e) => e);
      expect(error).toMatchObject({ code, httpStatus: status });
      expect(error.message).toContain(trecho);
    }
    expect(billingErrorMessage('CODIGO_DESCONHECIDO')).toContain('Tente novamente');
  });

  it('sem sessão não chama o endpoint', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    const fetchFn = vi.fn();
    await expect(postBillingAction(
      { action: 'cancel' }, fetchFn as unknown as typeof fetch
    )).rejects.toMatchObject({ code: 'BILLING_UNAUTHORIZED' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('só aceita fatura https do Asaas', () => {
    expect(sanitizeInvoiceUrl('https://sandbox.asaas.com/i/1')).toBe('https://sandbox.asaas.com/i/1');
    expect(sanitizeInvoiceUrl('http://www.asaas.com/i/1')).toBeNull();
    expect(sanitizeInvoiceUrl('https://exemplo.com/i/1')).toBeNull();
    expect(sanitizeInvoiceUrl('https://asaas.com.exemplo.com/i/1')).toBeNull();
    expect(sanitizeInvoiceUrl(null)).toBeNull();
    expect(sanitizeInvoiceUrl(42)).toBeNull();
  });
});
