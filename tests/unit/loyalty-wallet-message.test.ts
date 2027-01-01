import { createHash, generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildWalletAddMessageRequest,
  parseMerchantLocation,
  parseWalletMessage,
} from '../../api/public-booking/_loyaltyWalletMessage';
import { POST, resetWalletAccessTokenCache } from '../../api/public-booking/_loyaltyWalletSync';
import { resetRateLimits } from '../../api/public-booking/_rateLimit';
import { sendLoyaltyWalletMessage } from '../../services/loyaltyWalletSync';

const issuerId = '3388000000023281549';
const shopId = '123e4567-e89b-12d3-a456-426614174000';
const ownerId = '223e4567-e89b-12d3-a456-426614174000';
const cardId = '323e4567-e89b-12d3-a456-426614174000';
const tokenHash = createHash('sha256').update('a'.repeat(43)).digest('hex');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const accessTokenFor = (sub: string): string => {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none' })}.${encode({ sub })}.assinatura`;
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const stubEnv = () => {
  vi.stubEnv('GOOGLE_WALLET_ISSUER_ID', issuerId);
  vi.stubEnv('GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL', 'selos@projeto.iam.gserviceaccount.com');
  vi.stubEnv('GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY', privateKeyPem);
  vi.stubEnv('SUPABASE_URL', 'https://projeto.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'chave-servidor');
};

const stubFetch = (options: {
  role?: string;
  classStatus?: number;
  messageStatus?: number;
  googleReviewsUrl?: string | null;
} = {}) => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/rest/v1/profiles')) {
      return json([{
        id: ownerId,
        role: options.role ?? 'owner',
        barbershop_id: shopId,
        active: true,
      }]);
    }
    if (url.includes('/rest/v1/loyalty_cards')) {
      return json([{ id: cardId, public_token_hash: tokenHash, barbershop_id: shopId }]);
    }
    if (url.includes('/rest/v1/barbershops')) {
      return json([{
        slug: 'barbearia-exemplo',
        name: 'Barbearia Exemplo',
        logo_url: null,
        cover_image_url: null,
        primary_color: null,
        address: 'Rua Exemplo, 68, Recife',
        google_reviews_url: options.googleReviewsUrl
          ?? 'https://www.google.com/maps/place/Exemplo/@-8.05,-34.9,17z/data=!3d-8.051234!4d-34.901234',
      }]);
    }
    if (url.includes('/rest/v1/loyalty_programs')) return json([{ enabled: true }]);
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return json({ access_token: 'token-google', expires_in: 3600 });
    }
    if (url.includes('/addMessage')) return json({}, options.messageStatus ?? 200);
    if (url.includes('/genericClass/')) return json({}, options.classStatus ?? 200);
    return json({}, 500);
  }));
  return calls;
};

const request = (body: Record<string, unknown>) => new Request(
  'https://www.jobecomissoes.com.br/api/public-booking/loyalty-wallet-sync',
  {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${accessTokenFor(ownerId)}`,
    },
    body: JSON.stringify(body),
  }
);

const messageBody = {
  walletMessage: {
    header: 'Sábado com horário aberto',
    body: 'Ainda temos horário neste sábado. Agende pelo link da barbearia.',
    idempotencyKey: 'recado-teste-123',
  },
};

afterEach(() => {
  resetWalletAccessTokenCache();
  resetRateLimits();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('recado manual na Google Wallet', () => {
  it('valida recado curto sem link e monta TEXT_AND_NOTIFY por sete dias', () => {
    expect(parseWalletMessage(messageBody.walletMessage)).toMatchObject({
      header: 'Sábado com horário aberto',
    });
    expect(parseWalletMessage({
      header: 'Oi', body: 'Veja https://example.com', idempotencyKey: 'recado-teste-123',
    })).toBeNull();
    const built = buildWalletAddMessageRequest(
      parseWalletMessage(messageBody.walletMessage)!,
      new Date('2027-01-01T12:00:00Z')
    ) as { message: Record<string, unknown> };
    expect(built.message.messageType).toBe('TEXT_AND_NOTIFY');
    expect(built.message.id).toBe('recado-recado-teste-123');
    expect(JSON.stringify(built)).toContain('2027-01-08T12:00:00.000Z');
  });

  it('localização só de coordenada exata já cadastrada', () => {
    expect(parseMerchantLocation(
      'Rua Exemplo, 68',
      'https://www.google.com/maps/place/Exemplo/@-8.05,-34.9,17z/data=!3d-8.051234!4d-34.901234'
    )).toEqual({ latitude: -8.051234, longitude: -34.901234 });
    expect(parseMerchantLocation('Rua Exemplo, 68', 'https://g.page/exemplo')).toBeNull();
    expect(parseMerchantLocation('Rua Exemplo, 68 (-8.051234, -34.901234)', null))
      .toEqual({ latitude: -8.051234, longitude: -34.901234 });
    expect(parseMerchantLocation('Rua Exemplo, 68', null)).toBeNull();
  });

  it('proprietário publica localização e recado na classe do passe', async () => {
    stubEnv();
    const calls = stubFetch();
    const response = await POST(request(messageBody));
    await expect(response.json()).resolves.toEqual({
      sent: true,
      locationPublished: true,
    });
    const classCall = calls.find((call) =>
      call.url.includes('/genericClass/') && !call.url.includes('/addMessage'));
    expect(classCall?.init?.method).toBe('PATCH');
    expect(String(classCall?.init?.body)).toContain('merchantLocations');
    expect(String(classCall?.init?.body)).toContain('-8.051234');
    const messageCall = calls.find((call) => call.url.includes('/addMessage'));
    expect(messageCall?.url).toContain(`${issuerId}.selos-barbearia-exemplo/addMessage`);
    expect(String(messageCall?.init?.body)).toContain('TEXT_AND_NOTIFY');
  });

  it('cliente escolhido recebe no objeto dele, não na classe de todos', async () => {
    stubEnv();
    const calls = stubFetch();
    const response = await POST(request({
      walletMessage: { ...messageBody.walletMessage, cardId },
    }));
    await expect(response.json()).resolves.toMatchObject({ sent: true });
    const messageCall = calls.find((call) => call.url.includes('/addMessage'));
    expect(messageCall?.url).toContain('/genericObject/');
    expect(messageCall?.url).toContain(
      `${issuerId}.selos-barbearia-exemplo-${tokenHash.slice(0, 24)}/addMessage`
    );
    expect(messageCall?.url).not.toContain('/genericClass/');
  });

  it('cliente fora da barbearia não recebe recado nem sucesso falso', async () => {
    stubEnv();
    const calls = stubFetch();
    const response = await POST(request({
      walletMessage: {
        ...messageBody.walletMessage,
        cardId: '423e4567-e89b-12d3-a456-426614174000',
      },
    }));
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      sent: false,
      code: 'LOYALTY_CARD_NOT_FOUND',
    });
    expect(calls.some((call) => call.url.includes('/addMessage'))).toBe(false);
  });

  it('falha ao publicar localização não vira sucesso falso', async () => {
    stubEnv();
    stubFetch({ classStatus: 500 });
    const response = await POST(request(messageBody));
    await expect(response.json()).resolves.toEqual({
      sent: true,
      locationPublished: false,
    });
  });

  it('barbeiro não envia recado para todos os cartões', async () => {
    stubEnv();
    const calls = stubFetch({ role: 'barber' });
    const response = await POST(request(messageBody));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      sent: false,
      code: 'WALLET_MESSAGE_FORBIDDEN',
    });
    expect(calls.some((call) => call.url.includes('/addMessage'))).toBe(false);
  });

  it('cota do Google volta nomeada, sem sucesso falso', async () => {
    stubEnv();
    stubFetch({ messageStatus: 429 });
    const response = await POST(request(messageBody));
    await expect(response.json()).resolves.toMatchObject({
      sent: false,
      code: 'WALLET_MESSAGE_QUOTA_EXCEEDED',
    });
  });

  it('painel envia uma vez só, sem nova tentativa automática', async () => {
    let calls = 0;
    const result = await sendLoyaltyWalletMessage('Título válido', 'Mensagem válida', cardId, {
      getAccessToken: async () => 'sessao-dono',
      fetchFn: (async () => {
        calls += 1;
        throw new Error('sem rede');
      }) as unknown as typeof fetch,
      waitFn: async () => undefined,
    });
    expect(result.sent).toBe(false);
    expect(calls).toBe(1);
  });
});
