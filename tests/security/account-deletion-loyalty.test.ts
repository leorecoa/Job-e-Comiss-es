import { createHash, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as deleteHandler } from '../../api/account/_delete';
import { resetWalletAccessTokenCache }
  from '../../api/public-booking/_loyaltyWalletSync';

// Exclusão do proprietário com selos: os passes salvos na Google
// Wallet (atuais e aposentados pendentes) são inativados antes de
// apagar qualquer dado; falha da carteira impede a exclusão sem
// apagar nada e sem sucesso falso. Sem cartões, a exclusão não
// depende da carteira. Profissional não toca nos cartões da
// barbearia que continua operando.
const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SHOP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const ISSUER_ID = '3388000000023281549';
const hashA = createHash('sha256').update('a'.repeat(43)).digest('hex');
const hashB = createHash('sha256').update('b'.repeat(43)).digest('hex');
const hashOld = createHash('sha256').update('c'.repeat(43)).digest('hex');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKeyPem = privateKey
  .export({ type: 'pkcs8', format: 'pem' })
  .toString();

const json = (body: unknown, status = 200): Response => new Response(
  JSON.stringify(body),
  { status, headers: { 'content-type': 'application/json' } }
);

const deleteRequest = (): Request => new Request(
  'https://example.test/api/account/delete',
  {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer session-token'
    },
    body: JSON.stringify({ confirmation: 'EXCLUIR', password: 'senha-atual' })
  }
);

interface StubOptions {
  role?: string;
  cardHashes?: string[];
  retiredHashes?: string[];
  retiredStatus?: number;
  objectStatus?: number;
  walletEnv?: boolean;
}

const stubFetch = (options: StubOptions = {}) => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const order: string[] = [];
  vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'server-only-test-key');
  if (options.walletEnv !== false) {
    vi.stubEnv('GOOGLE_WALLET_ISSUER_ID', ISSUER_ID);
    vi.stubEnv(
      'GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL',
      'selos@projeto.iam.gserviceaccount.com'
    );
    vi.stubEnv('GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY', privateKeyPem);
  }
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/genericObject/')) {
      order.push('wallet-patch');
      return json({}, options.objectStatus ?? 200);
    }
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return json({ access_token: 'acesso-carteira' });
    }
    if (url.includes('account_deletion_password_gate')) {
      return json({ allowed: true, failures: 0, retry_after_seconds: 0 });
    }
    if (url.includes('account_deletion_password_succeeded')) {
      return json({ result: 'cleared' });
    }
    if (url.includes('billing_account_deletion_context')) {
      return json({
        role: 'owner',
        status: 'trialing',
        asaas_subscription_id: null,
        proration_payment_id: null,
        cancel_at_period_end: false,
        provider_canceled: false
      });
    }
    if (url.includes('/rest/v1/profiles')) {
      return json([{
        role: options.role ?? 'owner',
        barbershop_id: SHOP_ID
      }]);
    }
    if (url.includes('/rest/v1/barbershops')) {
      return json([{
        slug: 'barbearia-exemplo',
        name: 'Barbearia Exemplo',
        logo_url: 'https://example.com/logo.png',
        primary_color: '#14532d'
      }]);
    }
    if (url.includes('/rest/v1/loyalty_wallet_retired_passes')) {
      if (options.retiredStatus) {
        return json({ code: 'PGRST205' }, options.retiredStatus);
      }
      return json((options.retiredHashes ?? []).map((public_token_hash) => ({
        public_token_hash
      })));
    }
    if (url.includes('/rest/v1/loyalty_cards')) {
      return json((options.cardHashes ?? []).map((public_token_hash) => ({
        public_token_hash
      })));
    }
    if (url.includes('delete_own_account_data')) {
      order.push('rpc');
      return json({
        result: 'deleted',
        role: options.role ?? 'owner',
        storage_prefix: null,
        loyalty_cards_deleted: (options.cardHashes ?? []).length
      });
    }
    if (url.includes('/auth/v1/admin/users/')) {
      order.push('auth');
      return json({});
    }
    if (url.includes('/auth/v1/token')) {
      return json({ user: { id: USER_ID } });
    }
    if (url.includes('/auth/v1/user')) {
      return json({ id: USER_ID, email: 'dono@example.test' });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, order };
};

afterEach(() => {
  resetWalletAccessTokenCache();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('exclusão de conta com selos e Google Wallet', () => {
  it('inativa passes atuais e aposentados antes de apagar os dados', async () => {
    const { calls, order } = stubFetch({
      cardHashes: [hashA, hashB],
      retiredHashes: [hashOld, hashA]
    });
    const response = await deleteHandler(deleteRequest());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ deleted: true });

    const patches = calls.filter((call) => call.url.includes('/genericObject/'));
    expect(patches).toHaveLength(3);
    for (const hash of [hashA, hashB, hashOld]) {
      expect(patches.some((call) => call.url.includes(
        `${ISSUER_ID}.selos-barbearia-exemplo-${hash.slice(0, 24)}`
      ))).toBe(true);
    }
    const body = String(patches[0].init?.body);
    expect(body).toContain('"state":"INACTIVE"');
    expect(body).toContain('Barbearia encerrada');
    expect(body).toContain('Barbearia Exemplo');
    expect(body).toContain('https://example.com/logo.png');
    expect(body).not.toContain(hashA);
    expect(body).not.toContain('selos</');
    expect(body).not.toMatch(/\d+ de \d+ selos/);
    expect(order).toEqual([
      'wallet-patch', 'wallet-patch', 'wallet-patch', 'rpc', 'auth'
    ]);
  });

  it('falha da carteira impede a exclusão sem apagar nada', async () => {
    const { calls } = stubFetch({
      cardHashes: [hashA],
      objectStatus: 500
    });
    const response = await deleteHandler(deleteRequest());
    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      code: 'ACCOUNT_DELETION_WALLET_INACTIVATION_FAILED'
    });
    expect(calls.some((call) => call.url.includes('delete_own_account_data')))
      .toBe(false);
    expect(calls.some((call) => call.url.includes('/auth/v1/admin/users/')))
      .toBe(false);
  });

  it('cartões sem credencial da carteira não fingem inativação', async () => {
    const { calls } = stubFetch({ cardHashes: [hashA], walletEnv: false });
    const response = await deleteHandler(deleteRequest());
    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      code: 'ACCOUNT_DELETION_WALLET_INACTIVATION_FAILED'
    });
    expect(calls.some((call) => call.url.includes('delete_own_account_data')))
      .toBe(false);
  });

  it('sem cartões, exclui sem depender da carteira', async () => {
    const { calls } = stubFetch({ cardHashes: [], walletEnv: false });
    const response = await deleteHandler(deleteRequest());
    expect(response.status).toBe(200);
    expect(calls.some((call) => call.url.includes('oauth2.googleapis.com')))
      .toBe(false);
    expect(calls.some((call) => call.url.includes('/genericObject/')))
      .toBe(false);
  });

  it('antes do histórico de aposentados, inativa os atuais e segue', async () => {
    const { calls } = stubFetch({
      cardHashes: [hashA],
      retiredStatus: 404,
      objectStatus: 404
    });
    const response = await deleteHandler(deleteRequest());
    expect(response.status).toBe(200);
    expect(calls.filter((call) => call.url.includes('/genericObject/')))
      .toHaveLength(1);
  });

  it('profissional não toca nos cartões da barbearia', async () => {
    const { calls } = stubFetch({ role: 'barber', cardHashes: [hashA] });
    const response = await deleteHandler(deleteRequest());
    expect(response.status).toBe(200);
    expect(calls.some((call) => call.url.includes('/rest/v1/loyalty_cards')))
      .toBe(false);
    expect(calls.some((call) => call.url.includes('/genericObject/')))
      .toBe(false);
  });

  it('migração apaga a fidelidade do proprietário sem reter dado pessoal', () => {
    const migration = readFileSync(
      new URL(
        '../../supabase/migrations/20260809007900_exclusao_conta_fidelidade.sql',
        import.meta.url
      ),
      'utf8'
    );
    expect(migration).toContain(
      'delete from public.loyalty_stamp_events where barbershop_id = v_shop'
    );
    expect(migration).toContain(
      'delete from public.loyalty_cards where barbershop_id = v_shop'
    );
    expect(migration).toContain(
      'delete from public.loyalty_programs where barbershop_id = v_shop'
    );
    expect(migration).toContain(
      "pg_catalog.to_regclass('public.loyalty_wallet_retired_passes')"
    );
    expect(migration).toContain('set created_by = null');
    expect(migration).not.toContain('delete from public.billing_charges');
    expect(migration).not.toContain('delete from public.barbershops');
  });
});
