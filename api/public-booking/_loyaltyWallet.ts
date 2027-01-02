import { createHash, createSign } from 'node:crypto';
import { callBookingRpc, jsonResponse } from './_shared.js';
import { walletFeatureAllowed } from './_planFeatures.js';
import { checkRateLimit, clientRateKey } from './_rateLimit.js';
// Cartão de selos na Google Wallet (Android), gerado no servidor.
// O cliente pede pelo mesmo token do link /selos/<token>: o token vira
// resumo SHA-256 aqui e só o resumo consulta o banco. O passe nasce
// claro, no editorial do sistema, com a cara da barbearia dona no
// objeto (logo discreta, nome e capa dela como faixa fotográfica),
// Sem as variáveis da conta de serviço, responde indisponível (503),
// sem sucesso falso; segredo nunca entra em log.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SAVE_URL = 'https://pay.google.com/gp/v/save/';
const SITE_ORIGIN = 'https://www.jobecomissoes.com.br';

export type LoyaltyCardData = {
  barbershopName: string;
  barbershopSlug: string; barbershopWalletSlug?: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  primaryColor: string | null;
  clientFirstName: string;
  balance: number;
  stampsRequired: number;
};

export type WalletCredentials = {
  issuerId: string;
  serviceAccountEmail: string;
  privateKeyPem: string;
};

/**
 * A chave colada no painel chega em formatos variados: PEM com quebras
 * reais, com \n escapado, entre aspas ou o JSON inteiro da conta de
 * serviço. Extrai só o bloco PEM; nenhum trecho entra em log/resposta.
 */
export const normalizePrivateKey = (raw: string): string => {
  let value = raw.trim();
  if (value.startsWith('{')) {
    try {
      const parsed = JSON.parse(value) as { private_key?: unknown };
      if (typeof parsed.private_key === 'string') value = parsed.private_key;
    } catch {
      // Não é JSON válido: segue para a extração do bloco PEM abaixo.
    }
  }
  value = value.replace(/\\n/g, '\n').trim();
  const pem = value.match(
    /-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/
  );
  return pem ? pem[0] : value.replace(/^["']|["']$/g, '').trim();
};

export const readWalletCredentials = (
  env: Record<string, string | undefined> = process.env
): WalletCredentials | null => {
  const issuerId = env.GOOGLE_WALLET_ISSUER_ID?.trim() ?? '';
  const serviceAccountEmail =
    env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL?.trim() ?? '';
  const privateKeyPem = normalizePrivateKey(
    env.GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY ?? ''
  );
  if (!/^\d{10,25}$/.test(issuerId)) return null;
  if (!/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(serviceAccountEmail)) {
    return null;
  }
  if (!privateKeyPem.includes('BEGIN PRIVATE KEY')) return null;
  return { issuerId, serviceAccountEmail, privateKeyPem };
};

const sanitizeIdPart = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 60) || 'barbearia';

// Fundo claro editorial do passe: a superfície clara do sistema, com
// texto escuro legível por cima. A cor da barbearia não é mais o fundo
// do cartão; ela aparece na logo e na capa da própria loja.
export const WALLET_LIGHT_BACKGROUND = '#fbfaf6';

// Logo e capa precisam de endereço público absoluto para a carteira
// buscar a imagem: endereço relativo ao próprio domínio e sem esquema
// viram absolutos; qualquer outro formato fica fora do cartão.
const safeImageUrl = (value: string | null): string | null => {
  const raw = value?.trim() ?? '';
  if (!raw) return null;
  const candidate = raw.startsWith('//')
    ? `https:${raw}`
    : raw.startsWith('/') && !raw.startsWith('/api/')
      ? `${SITE_ORIGIN}${raw}`
      : raw;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
};

const imageField = (uri: string, shopName: string) => ({
  sourceUri: { uri },
  contentDescription: {
    defaultValue: { language: 'pt-BR', value: shopName },
  },
});

// Na atualização, imagem removida vai nula: omitir preservaria a antiga
// no passe salvo. Na criação, o campo simplesmente não entra.
const optionalImage = (
  key: 'logo' | 'heroImage',
  url: string | null,
  shopName: string,
  forPatch: boolean
) => (url ? { [key]: imageField(url, shopName) }
  : forPatch ? { [key]: null } : {});

/** Nome legível no topo do cartão, mesmo sem nome cadastrado. */
const shopDisplayName = (card: LoyaltyCardData): string =>
  card.barbershopName.replace(/\s+/g, ' ').trim() || 'Barbearia';

const clampBalance = (balance: number): number =>
  Number.isFinite(balance) ? Math.max(0, Math.floor(balance)) : 0;

const clampRequired = (required: number): number =>
  Number.isFinite(required)
    ? Math.min(50, Math.max(2, Math.floor(required)))
    : 10;

export const walletClassIdForSlug = (slug: string, issuerId: string): string =>
  `${issuerId}.selos-${sanitizeIdPart(slug)}`;
export const walletClassId = (card: LoyaltyCardData, issuerId: string): string =>
  walletClassIdForSlug(card.barbershopWalletSlug || card.barbershopSlug, issuerId);

export const walletObjectIdForSlug = (
  slug: string,
  tokenHash: string,
  issuerId: string
): string => `${issuerId}.selos-${sanitizeIdPart(slug)}-${tokenHash.slice(0, 24)}`;

export const walletObjectId = (
  card: LoyaltyCardData,
  tokenHash: string,
  issuerId: string
): string => walletObjectIdForSlug(card.barbershopWalletSlug || card.barbershopSlug, tokenHash, issuerId);

/**
 * Identidade, saldo e regra do objeto do passe, sem QR nem links: é o
 * trecho que a atualização de saldo reaplica na carteira já salva, sem
 * conhecer o token do cliente (o servidor guarda só o resumo). A
 * carteira lê logo, nome, fundo e faixa fotográfica do objeto; na
 * classe esses campos eram ignorados e o cartão ficava cinza. Fundo
 * claro editorial, logo discreta e capa da barbearia como faixa: sem
 * capa cadastrada, nenhuma imagem da plataforma substitui a da loja.
 */
export const buildWalletObjectFields = (
  card: LoyaltyCardData,
  options: { forPatch?: boolean } = {}
): Record<string, unknown> => {
  const balance = clampBalance(card.balance);
  const required = clampRequired(card.stampsRequired);
  const missing = Math.max(0, required - balance);
  const shopName = shopDisplayName(card);
  const forPatch = options.forPatch === true;
  return {
    state: 'ACTIVE',
    cardTitle: {
      defaultValue: { language: 'pt-BR', value: shopName },
    },
    hexBackgroundColor: WALLET_LIGHT_BACKGROUND,
    ...optionalImage('logo', safeImageUrl(card.logoUrl), shopName, forPatch),
    ...optionalImage(
      'heroImage', safeImageUrl(card.coverImageUrl), shopName, forPatch
    ),
    subheader: {
      defaultValue: { language: 'pt-BR', value: 'Cartão de selos' },
    },
    header: {
      defaultValue: {
        language: 'pt-BR',
        value: `${balance} de ${required} selos`,
      },
    },
    textModulesData: [
      {
        id: 'cliente',
        header: 'Cliente',
        body: card.clientFirstName,
      },
      {
        id: 'regra',
        header: 'Como funciona',
        body:
          missing === 0
            ? `Você completou ${required} selos: o próximo corte é grátis. Mostre este cartão na barbearia.`
            : `Junte ${required} selos e ganhe um corte grátis. Faltam ${missing}.`,
      },
    ],
  };
};

/**
 * Campos do passe quando o programa é desligado: o cartão salvo para de
 * anunciar corte grátis e fica marcado como pausado, com a cara da
 * barbearia, até o programa voltar.
 */
export const buildWalletInactiveFields = (
  shop: {
    name: string;
    logoUrl: string | null;
    coverImageUrl?: string | null;
    primaryColor: string | null;
  }
): Record<string, unknown> => {
  const shopName = shop.name.replace(/\s+/g, ' ').trim() || 'Barbearia';
  const logoUrl = safeImageUrl(shop.logoUrl);
  const coverUrl = safeImageUrl(shop.coverImageUrl ?? null);
  return {
    state: 'INACTIVE',
    cardTitle: { defaultValue: { language: 'pt-BR', value: shopName } },
    hexBackgroundColor: WALLET_LIGHT_BACKGROUND,
    logo: logoUrl ? imageField(logoUrl, shopName) : null,
    heroImage: coverUrl ? imageField(coverUrl, shopName) : null,
    subheader: { defaultValue: { language: 'pt-BR', value: 'Cartão de selos' } },
    header: {
      defaultValue: { language: 'pt-BR', value: 'Programa de selos pausado' },
    },
    textModulesData: [
      {
        id: 'regra',
        header: 'Como funciona',
        body: 'O programa de selos está pausado no momento. Seus selos continuam guardados na barbearia.',
      },
    ],
  };
};

/**
 * Classe e objeto do passe genérico. A classe é por barbearia e leva só
 * o identificador; a cara dela (logo, nome e capa) vai no objeto, por
 * cartão, identificado pelo resumo do token — o token em si só aparece
 * no QR/link da página pessoal do cliente.
 */
export const buildWalletPassPayload = (
  card: LoyaltyCardData,
  token: string,
  tokenHash: string,
  issuerId: string
): Record<string, unknown> => {
  const slug = sanitizeIdPart(card.barbershopSlug);
  const classId = walletClassId(card, issuerId);
  const objectId = walletObjectId(card, tokenHash, issuerId);
  const stampsUrl = `${SITE_ORIGIN}/selos/${token}`;

  const genericClass: Record<string, unknown> = { id: classId };

  const genericObject: Record<string, unknown> = {
    id: objectId,
    classId,
    ...buildWalletObjectFields(card),
    barcode: {
      type: 'QR_CODE',
      value: stampsUrl,
      alternateText: 'Meus selos',
    },
    linksModuleData: {
      uris: [
        {
          uri: stampsUrl,
          description: 'Ver meus selos',
          id: 'selos',
        },
        {
          uri: `${SITE_ORIGIN}/book/${slug}`,
          description: 'Agendar horário',
          id: 'agendar',
        },
      ],
    },
  };

  return {
    genericClasses: [genericClass],
    genericObjects: [genericObject],
  };
};

const base64Url = (value: string): string =>
  Buffer.from(value, 'utf8').toString('base64url');

/** JWT assinado (RS256) com a chave da conta de serviço. */
export const signServiceAccountJwt = (
  claims: Record<string, unknown>,
  credentials: WalletCredentials
): string => {
  const header = { alg: 'RS256', typ: 'JWT' };
  const unsigned = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(claims))}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign(credentials.privateKeyPem, 'base64url');
  return `${unsigned}.${signature}`;
};

/** JWT assinado (RS256) do link "Salvar na Google Wallet". */
export const signWalletSaveJwt = (
  payload: Record<string, unknown>,
  credentials: WalletCredentials,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): string =>
  signServiceAccountJwt(
    {
      iss: credentials.serviceAccountEmail,
      aud: 'google',
      typ: 'savetowallet',
      iat: nowSeconds,
      // Link de salvar expira em 10 minutos: passe não nasce com saldo
      // velho de um link gerado muito antes do salvamento concluir.
      exp: nowSeconds + 600,
      payload,
    },
    credentials
  );

export const buildWalletSaveUrl = (
  card: LoyaltyCardData,
  token: string,
  tokenHash: string,
  credentials: WalletCredentials
): string =>
  `${SAVE_URL}${signWalletSaveJwt(
    buildWalletPassPayload(card, token, tokenHash, credentials.issuerId),
    credentials
  )}`;

export const isLoyaltyCardData = (value: unknown): value is LoyaltyCardData => {
  if (!value || typeof value !== 'object') return false;
  const card = value as Record<string, unknown>;
  return (
    typeof card.barbershopName === 'string' &&
    typeof card.barbershopSlug === 'string' &&
    typeof card.clientFirstName === 'string' &&
    typeof card.balance === 'number' &&
    typeof card.stampsRequired === 'number'
  );
};

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405, 'no-store');
  }
  let token = '';
  try {
    const body: unknown = await request.json();
    if (body && typeof body === 'object' && 'token' in body) {
      const value = (body as { token?: unknown }).token;
      token = typeof value === 'string' ? value : '';
    }
  } catch {
    token = '';
  }
  if (!checkRateLimit(clientRateKey(request, 'loyalty-wallet'), 20, 60_000)) {
    return jsonResponse({ code: 'RATE_LIMITED' }, 429, 'no-store');
  }
  if (!TOKEN_PATTERN.test(token)) {
    return jsonResponse({ code: 'LOYALTY_CARD_NOT_FOUND' }, 404, 'no-store');
  }
  const credentials = readWalletCredentials();
  if (!credentials) {
    // Conta de serviço ainda não configurada no painel: indisponível
    // claro, a página de selos continua sendo o cartão do cliente.
    return jsonResponse({ code: 'WALLET_UNAVAILABLE' }, 503, 'no-store');
  }
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const result = await callBookingRpc<unknown>(
    'get_loyalty_card_by_token_hash',
    { p_public_token_hash: tokenHash }
  );
  if (result.errorCode) {
    return jsonResponse({ code: 'LOYALTY_UNAVAILABLE' }, 503, 'no-store');
  }
  if (!isLoyaltyCardData(result.data)) {
    return jsonResponse({ code: 'LOYALTY_CARD_NOT_FOUND' }, 404, 'no-store');
  }
  // Wallet é recurso de plano (082): fora dele não nasce passe novo.
  if (await walletFeatureAllowed(tokenHash) === false) {
    return jsonResponse({ code: 'WALLET_PLAN_REQUIRED' }, 403, 'no-store');
  }
  try {
    const saveUrl = buildWalletSaveUrl(
      result.data,
      token,
      tokenHash,
      credentials
    );
    return jsonResponse({ saveUrl }, 200, 'no-store');
  } catch {
    // Chave inválida no painel: erro claro e diagnosticável pelo código,
    // sem detalhe de segredo em log ou resposta.
    return jsonResponse({ code: 'WALLET_SIGNING_FAILED' }, 503, 'no-store');
  }
}
