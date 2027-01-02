import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as healthHandler } from '../../api/billing/_health';
import {
  billingHealthAlert,
  parseBillingHealth
} from '../../services/billingRepository';

const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SHOP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
// Valores fictícios e reconhecíveis: o teste anti-vazamento procura por eles.
const FAKE_API_KEY = 'chave-ficticia-que-nao-pode-vazar';
const FAKE_WEBHOOK_TOKEN = 'token-ficticio-que-nao-pode-vazar';
const FAKE_SERVICE_ROLE = 'service-role-ficticia-que-nao-pode-vazar';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const routeFetch = (routes: Record<string, () => Response>) => {
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    for (const [fragment, handler] of Object.entries(routes)) {
      if (url.includes(fragment)) return handler();
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
};

const healthyRoutes = () => ({
  '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
  'billing_owner_context': () => json({ barbershop_id: SHOP_ID }),
  'billing_get_plan': () => json({
    code: 'essencial', name: 'Essencial', price_cents: 5990,
    monthly_price_cents: 5990, annual_price_cents: 59900,
    max_barbers: 2, trial_days: 14, self_serve: true
  })
});

const healthRequest = (headers: Record<string, string> = {}) => new Request(
  'https://example.test/api/billing/health',
  { method: 'GET', headers: { authorization: 'Bearer owner-session', ...headers } }
);

describe('billing health endpoint (etapa 4)', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = FAKE_SERVICE_ROLE;
    process.env.ASAAS_API_KEY = FAKE_API_KEY;
    process.env.ASAAS_WEBHOOK_TOKEN = FAKE_WEBHOOK_TOKEN;
    process.env.ASAAS_ENV = 'sandbox';
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.ASAAS_API_KEY;
    delete process.env.ASAAS_WEBHOOK_TOKEN;
    delete process.env.ASAAS_ENV;
  });

  it('configurado: booleanos verdadeiros, ready e nenhum valor de segredo no corpo', async () => {
    routeFetch(healthyRoutes());
    const response = await healthHandler(healthRequest());
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({
      ready: true,
      asaasApiKeyConfigured: true,
      asaasWebhookTokenConfigured: true,
      asaasEnvConfigured: true,
      asaasEnvValid: true,
      environment: 'sandbox',
      supabaseServerConfigured: true,
      billingRpcResponding: true,
      pricingReady: true,
      founderOfferEndsAt: null,
      founderOfferActive: false
    });
    // Anti-vazamento: nenhum valor configurado aparece na resposta.
    expect(text).not.toContain(FAKE_API_KEY);
    expect(text).not.toContain(FAKE_WEBHOOK_TOKEN);
    expect(text).not.toContain(FAKE_SERVICE_ROLE);
    expect(text).not.toContain('project.supabase.co');
  });

  it('sem token do webhook: ready falso, 503 e o booleano aponta o que falta', async () => {
    delete process.env.ASAAS_WEBHOOK_TOKEN;
    routeFetch(healthyRoutes());
    const response = await healthHandler(healthRequest());
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.ready).toBe(false);
    expect(body.asaasWebhookTokenConfigured).toBe(false);
    expect(body.asaasApiKeyConfigured).toBe(true);
    expect(body.billingRpcResponding).toBe(true);
    expect(JSON.stringify(body)).not.toContain(FAKE_API_KEY);
  });

  it('ASAAS_ENV ausente usa sandbox por padrão; inválido derruba o ready', async () => {
    delete process.env.ASAAS_ENV;
    routeFetch(healthyRoutes());
    const fallback = await healthHandler(healthRequest());
    expect(fallback.status).toBe(200);
    expect(await fallback.json()).toMatchObject({
      ready: true,
      asaasEnvConfigured: false,
      asaasEnvValid: true,
      environment: 'sandbox'
    });

    process.env.ASAAS_ENV = 'ambiente-inventado';
    const invalid = await healthHandler(healthRequest());
    expect(invalid.status).toBe(503);
    expect(await invalid.json()).toMatchObject({
      ready: false,
      asaasEnvConfigured: true,
      asaasEnvValid: false,
      environment: null
    });
  });

  it('RPC sem responder: billingRpcResponding falso e ready falso', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: OWNER_ID, email: 'dono@example.test' }),
      'billing_owner_context': () => json({ message: 'indisponível' }, 500)
    });
    const response = await healthHandler(healthRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      ready: false,
      billingRpcResponding: false
    });
  });

  it('sem sessão do dono: 401 sem nenhum dado de configuração', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ message: 'unauthorized' }, 401)
    });
    const response = await healthHandler(new Request(
      'https://example.test/api/billing/health',
      { method: 'GET' }
    ));
    const text = await response.text();

    expect(response.status).toBe(401);
    expect(text).not.toContain('asaasApiKeyConfigured');
    expect(text).not.toContain(FAKE_API_KEY);
    expect(text).not.toContain(FAKE_WEBHOOK_TOKEN);
  });

  it('método diferente de GET é recusado', async () => {
    const response = await healthHandler(new Request(
      'https://example.test/api/billing/health',
      { method: 'POST' }
    ));
    expect(response.status).toBe(405);
  });
});

describe('alerta humano de saúde da cobrança (painel do dono)', () => {
  const health = {
    ready: false,
    asaasApiKeyConfigured: true,
    asaasWebhookTokenConfigured: false,
    asaasEnvConfigured: true,
    asaasEnvValid: true,
    environment: 'sandbox' as const,
    supabaseServerConfigured: true,
    billingRpcResponding: true,
    pricingReady: true,
    founderOfferEndsAt: null,
    founderOfferActive: false
  };

  it('parse aceita só o formato esperado e descarta o resto', () => {
    expect(parseBillingHealth(health)).toEqual(health);
    expect(parseBillingHealth({ ready: 'sim' })).toBeNull();
    expect(parseBillingHealth(null)).toBeNull();
    expect(parseBillingHealth({ ...health, environment: 'outro' })?.environment).toBeNull();
  });

  it('alerta explica em linguagem humana, sem nome de variável nem segredo', () => {
    const alert = billingHealthAlert(health);
    expect(alert).toContain('ainda não está ativada por completo');
    expect(alert).toContain('confirmação automática de pagamento');
    expect(alert).toContain('Nada foi cobrado');
    expect(alert).toContain('agenda segue funcionando');
    expect(alert).not.toContain('ASAAS_');
    expect(billingHealthAlert({ ...health, ready: true })).toBeNull();
    expect(billingHealthAlert(null)).toBeNull();
  });
});
