import { createHash, generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST, resetWalletAccessTokenCache } from '../../api/public-booking/_loyaltyWalletSync';
import { resetRateLimits } from '../../api/public-booking/_rateLimit';
import {
  retireCurrentLoyaltyWalletPass,
  retireLoyaltyWalletPasses
} from '../../services/loyaltyWalletSync';

// Link novo de selos inativa o passe antigo da Google Wallet: antes da
// rotação sobre o passe atual e depois pelo histórico de aposentados,
// com nova tentativa na sincronização de saldo. Passe nunca salvo
// (404) conta como resolvido; falha fica pendente sem sucesso falso e
// sem bloquear lançamento de selo.
const issuerId = '3388000000023281549';
const cardId = '123e4567-e89b-12d3-a456-426614174000';
const retiredId = '223e4567-e89b-12d3-a456-426614174000';
const tokenHash = createHash('sha256').update('a'.repeat(43)).digest('hex');
const oldTokenHash = createHash('sha256').update('b'.repeat(43)).digest('hex');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const stubWalletEnv = () => {
  vi.stubEnv('GOOGLE_WALLET_ISSUER_ID', issuerId);
  vi.stubEnv('GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL', 'selos@projeto.iam.gserviceaccount.com');
  vi.stubEnv('GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY', privateKeyPem);
  vi.stubEnv('SUPABASE_URL', 'https://projeto.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'chave-servidor');
};

const authorized = (body: Record<string, unknown> = { cardId }) =>
  new Request('https://www.jobecomissoes.com.br/api/public-booking/loyalty-wallet-sync', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer sessao-equipe',
    },
    body: JSON.stringify(body),
  });

const stubFetch = (options: {
  cardRows?: unknown;
  objectStatus?: number | ((url: string) => number);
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
      return json([{
        slug: 'barbearia-exemplo',
        name: 'Barbearia Exemplo',
        logo_url: 'https://example.com/logo.png',
        primary_color: '#14532d',
      }]);
    }
    if (url.includes('/rest/v1/loyalty_cards')) {
      return json(options.cardRows ?? [{ public_token_hash: tokenHash }]);
    }
    if (url.includes('/rest/v1/rpc/get_loyalty_card_by_token_hash')) {
      return json({
        barbershopName: 'Barbearia Exemplo',
        barbershopSlug: 'barbearia-exemplo',
        logoUrl: 'https://example.com/logo.png',
        coverImageUrl: null,
        primaryColor: '#14532d',
        clientFirstName: 'Cliente',
        balance: 1,
        stampsRequired: 10,
      });
    }
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return json({ access_token: 'acesso-carteira' });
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

describe('passe antigo da Google Wallet ao regenerar o link', () => {
  it('antes da rotação, inativa o passe atual com a cara da barbearia', async () => {
    stubWalletEnv();
    const calls = stubFetch({
      cardRows: [{ barbershop_id: cardId, public_token_hash: oldTokenHash }],
    });
    const response = await POST(authorized({ retirePhoneDigits: '81999990001' }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      synced: true,
      retiredInactivated: 1,
      retiredPending: 0,
    });
    const objectCall = calls.find((call) => call.url.includes('/genericObject/'));
    expect(objectCall?.url).toContain(
      `${issuerId}.selos-barbearia-exemplo-${oldTokenHash.slice(0, 24)}`
    );
    const objectBody = String(objectCall?.init?.body);
    expect(objectBody).toContain('"state":"INACTIVE"');
    expect(objectBody).toContain('Cartão substituído');
    expect(objectBody).toContain('Barbearia Exemplo');
    expect(objectBody).toContain('https://example.com/logo.png');
    expect(objectBody).toContain('#fbfaf6');
    expect(objectBody).not.toContain('#14532d');
    expect(objectBody).not.toContain(oldTokenHash);
    expect(objectBody).not.toContain('/selos/');
  });

  it('passe antigo nunca salvo conta como resolvido, sem passe ativo', async () => {
    stubWalletEnv();
    stubFetch({
      cardRows: [{ barbershop_id: cardId, public_token_hash: oldTokenHash }],
      objectStatus: 404,
    });
    const response = await POST(authorized({ retirePhoneDigits: '81999990001' }));
    await expect(response.json()).resolves.toMatchObject({
      synced: true,
      retiredInactivated: 1,
    });
  });

  it('depois da rotação, inativa o aposentado e marca a confirmação', async () => {
    stubWalletEnv();
    const calls = stubFetch({
      retiredRows: [{
        id: retiredId,
        barbershop_id: cardId,
        public_token_hash: oldTokenHash,
      }],
    });
    const response = await POST(authorized({ cardId, retireOnly: true }));
    await expect(response.json()).resolves.toMatchObject({
      synced: true,
      retiredInactivated: 1,
      retiredPending: 0,
    });
    const objectCall = calls.find((call) => call.url.includes('/genericObject/'));
    expect(String(objectCall?.init?.body)).toContain('"state":"INACTIVE"');
    const markCall = calls.find((call) =>
      call.url.includes('mark_loyalty_wallet_retired_inactivated')
    );
    expect(String(markCall?.init?.body)).toContain(retiredId);
  });

  it('falha ao inativar aposentado fica pendente e não marca confirmação', async () => {
    stubWalletEnv();
    const calls = stubFetch({
      retiredRows: [{
        id: retiredId,
        barbershop_id: cardId,
        public_token_hash: oldTokenHash,
      }],
      objectStatus: 500,
    });
    const response = await POST(authorized({ cardId, retireOnly: true }));
    await expect(response.json()).resolves.toMatchObject({
      synced: false,
      code: 'WALLET_RETIRED_PENDING',
      retiredPending: 1,
    });
    expect(calls.some((call) =>
      call.url.includes('mark_loyalty_wallet_retired_inactivated')
    )).toBe(false);
  });

  it('antes da migração do histórico, não finge inativação por essa via', async () => {
    stubWalletEnv();
    stubFetch({ retiredRows: { code: 'PGRST205' }, retiredStatus: 404 });
    const response = await POST(authorized({ cardId, retireOnly: true }));
    await expect(response.json()).resolves.toMatchObject({
      synced: false,
      code: 'WALLET_RETIRED_UNAVAILABLE',
    });
  });

  it('sincronização de saldo tenta aposentado pendente e avisa se ficar', async () => {
    stubWalletEnv();
    stubFetch({
      retiredRows: [{
        id: retiredId,
        barbershop_id: cardId,
        public_token_hash: oldTokenHash,
      }],
      objectStatus: (url) => (url.includes(oldTokenHash.slice(0, 24)) ? 500 : 200),
    });
    const response = await POST(authorized());
    await expect(response.json()).resolves.toMatchObject({
      synced: false,
      code: 'WALLET_RETIRED_PENDING',
    });
  });

  it('inativação antes e depois da rotação envia só o necessário', async () => {
    const fetchFn = vi.fn(async () => json({ synced: true }));
    const deps = {
      getAccessToken: async () => 'sessao-equipe',
      fetchFn: fetchFn as unknown as typeof fetch,
    };
    await expect(retireCurrentLoyaltyWalletPass('81999990001', deps))
      .resolves.toBe(true);
    await expect(retireLoyaltyWalletPasses(cardId, deps)).resolves.toBe(true);
    const bodies = fetchFn.mock.calls.map(
      (call) => String((call as unknown as [string, RequestInit])[1].body)
    );
    expect(bodies).toEqual([
      JSON.stringify({ retirePhoneDigits: '81999990001' }),
      JSON.stringify({ cardId, retireOnly: true }),
    ]);
  });
});
