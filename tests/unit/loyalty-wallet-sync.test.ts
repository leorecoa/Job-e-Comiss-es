import { createHash, generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST, resetWalletAccessTokenCache } from '../../api/public-booking/_loyaltyWalletSync';
import { resetRateLimits } from '../../api/public-booking/_rateLimit';
import { syncLoyaltyWalletPass } from '../../services/loyaltyWalletSync';

const issuerId = '3388000000023281549';
const cardId = '123e4567-e89b-12d3-a456-426614174000';
const tokenHash = createHash('sha256').update('a'.repeat(43)).digest('hex');

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKeyPem = privateKey
  .export({ type: 'pkcs8', format: 'pem' })
  .toString();

const cardData = {
  barbershopName: 'Barbearia Exemplo',
  barbershopSlug: 'barbearia-exemplo',
  logoUrl: 'https://example.com/logo.png',
  coverImageUrl: 'https://example.com/capa.png',
  primaryColor: '#14532d',
  clientFirstName: 'Cliente',
  balance: 1,
  stampsRequired: 10,
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const stubWalletEnv = () => {
  vi.stubEnv('GOOGLE_WALLET_ISSUER_ID', issuerId);
  vi.stubEnv(
    'GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL',
    'selos@projeto.iam.gserviceaccount.com'
  );
  vi.stubEnv('GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY', privateKeyPem);
  vi.stubEnv('SUPABASE_URL', 'https://projeto.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'chave-servidor');
};

const request = (
  headers: Record<string, string> = {},
  body: Record<string, unknown> = { cardId }
) =>
  new Request(
    'https://www.jobecomissoes.com.br/api/public-booking/loyalty-wallet-sync',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }
  );

const authorized = (body?: Record<string, unknown>) =>
  request({ authorization: 'Bearer sessao-equipe' }, body);

/** Banco e Google simulados; registra as chamadas para conferência. */
const shopRow = {
  slug: 'barbearia-exemplo',
  name: 'Barbearia Exemplo',
  logo_url: 'https://example.com/logo.png',
  cover_image_url: 'https://example.com/capa.png',
  primary_color: '#14532d',
};
const retiredId = '223e4567-e89b-12d3-a456-426614174000';
const oldTokenHash = createHash('sha256').update('b'.repeat(43)).digest('hex');

const stubFetch = (options: {
  cardRows?: unknown;
  objectStatus?: number | ((url: string) => number);
  tokenStatus?: number;
  retiredRows?: unknown;
  retiredStatus?: number;
} = {}) => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/rest/v1/loyalty_wallet_retired_passes')) {
      return json(options.retiredRows ?? [], options.retiredStatus ?? 200);
    }
    if (url.includes('/rest/v1/rpc/mark_loyalty_wallet_retired_inactivated')) {
      return json({ retiredId, inactivatedAt: '2026-12-31T00:00:00Z' });
    }
    if (url.includes('/rest/v1/barbershops')) {
      return json([shopRow]);
    }
    if (url.includes('/rest/v1/loyalty_cards')) {
      return json(options.cardRows ?? [{ public_token_hash: tokenHash }]);
    }
    if (url.includes('/rest/v1/rpc/get_loyalty_card_by_token_hash')) {
      return json(cardData);
    }
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return json(
        { access_token: 'acesso-carteira' },
        options.tokenStatus ?? 200
      );
    }
    if (url.includes('/genericObject/')) {
      const status = typeof options.objectStatus === 'function'
        ? options.objectStatus(url)
        : options.objectStatus ?? 200;
      return json({}, status);
    }
    return json({}, 500);
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
};

afterEach(() => {
  resetWalletAccessTokenCache();
  resetRateLimits();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('sincronização de saldo na Google Wallet: rota do servidor', () => {
  it('sem sessão da equipe, não sincroniza nada', async () => {
    stubWalletEnv();
    const calls = stubFetch();
    const response = await POST(request());
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      synced: false,
      code: 'WALLET_SYNC_UNAUTHORIZED',
    });
    expect(calls).toHaveLength(0);
  });

  it('sem conta de serviço no painel, selo vale e nada é chamado', async () => {
    vi.stubEnv('GOOGLE_WALLET_ISSUER_ID', '');
    vi.stubEnv('GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL', '');
    vi.stubEnv('GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY', '');
    const calls = stubFetch();
    const response = await POST(authorized());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      synced: false,
      code: 'WALLET_UNAVAILABLE',
    });
    expect(calls).toHaveLength(0);
  });

  it('cartão fora da barbearia da sessão não é atualizado', async () => {
    stubWalletEnv();
    const calls = stubFetch({ cardRows: [] });
    const response = await POST(authorized());
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      synced: false,
      code: 'LOYALTY_CARD_NOT_FOUND',
    });
    expect(calls.some((call) => call.url.includes('walletobjects'))).toBe(
      false
    );
  });

  it('atualiza saldo, logo, nome e capa do passe salvo, sem token nem segredo', async () => {
    stubWalletEnv();
    const calls = stubFetch();
    const response = await POST(authorized());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      synced: true,
      balance: 1,
      retiredInactivated: 0,
    });
    const objectCall = calls.find((call) =>
      call.url.includes('/genericObject/')
    );
    expect(objectCall?.url).toContain(
      `${issuerId}.selos-barbearia-exemplo-${tokenHash.slice(0, 24)}`
    );
    expect(objectCall?.init?.method).toBe('PATCH');
    const objectBody = String(objectCall?.init?.body);
    expect(objectBody).toContain('1 de 10 selos');
    expect(objectBody).toContain('Faltam 9');
    // O cartão já salvo ganha a aparência clara na mesma atualização:
    // logo discreta, nome e capa como faixa vão no objeto, onde a
    // carteira lê a identidade; a cor da loja não é mais o fundo.
    expect(objectBody).toContain('https://example.com/logo.png');
    expect(objectBody).toContain('Barbearia Exemplo');
    expect(objectBody).toContain('"heroImage"');
    expect(objectBody).toContain('https://example.com/capa.png');
    expect(objectBody).toContain('#fbfaf6');
    expect(objectBody).not.toContain('#14532d');
    expect(calls.some((call) => call.url.includes('/genericClass/'))).toBe(
      false
    );
    // Atualização não carrega QR nem link: o token nunca volta ao servidor.
    expect(objectBody).not.toContain('/selos/');
    expect(objectBody).not.toContain(privateKeyPem.slice(30, 80));
  });

  it('cliente que ainda não salvou o cartão não finge sincronização', async () => {
    stubWalletEnv();
    stubFetch({ objectStatus: 404 });
    const response = await POST(authorized());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      synced: false,
      code: 'WALLET_PASS_NOT_SAVED',
    });
  });

  it('falha do Google devolve não sincronizado, sem erro que bloqueie', async () => {
    stubWalletEnv();
    stubFetch({ tokenStatus: 500 });
    const response = await POST(authorized());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      synced: false,
      code: 'WALLET_SYNC_FAILED',
    });
  });

});

describe('sincronização de saldo na Google Wallet: painel', () => {
  it('falha de rede nunca lança erro para quem lançou o selo', async () => {
    const synced = await syncLoyaltyWalletPass(cardId, {
      getAccessToken: async () => 'sessao-equipe',
      fetchFn: async () => {
        throw new Error('sem rede');
      },
      waitFn: async () => undefined,
    });
    expect(synced).toBe(false);
  });

  it('sem sessão, nem chama o servidor', async () => {
    const fetchFn = vi.fn(async () => json({ synced: true }));
    const synced = await syncLoyaltyWalletPass(cardId, {
      getAccessToken: async () => null,
      fetchFn: fetchFn as unknown as typeof fetch,
      waitFn: async () => undefined,
    });
    expect(synced).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('envia só o cartão, com a sessão da equipe', async () => {
    const fetchFn = vi.fn(async () => json({ synced: true, balance: 1 }));
    const synced = await syncLoyaltyWalletPass(cardId, {
      getAccessToken: async () => 'sessao-equipe',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(synced).toBe(true);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('/api/public-booking/loyalty-wallet-sync');
    expect(init.body).toBe(JSON.stringify({ cardId }));
    expect(
      (init.headers as Record<string, string>).authorization
    ).toBe('Bearer sessao-equipe');
  });
  it('nova tentativa curta recupera falha passageira', async () => {
    let calls = 0;
    const synced = await syncLoyaltyWalletPass(cardId, {
      getAccessToken: async () => 'sessao-equipe',
      fetchFn: (async () => {
        calls += 1;
        if (calls === 1) throw new Error('rede caiu');
        return json({ synced: true, balance: 1 });
      }) as unknown as typeof fetch,
      waitFn: async () => undefined,
    });
    expect(synced).toBe(true);
    expect(calls).toBe(2);
  });
});
