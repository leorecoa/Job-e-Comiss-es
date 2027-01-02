import { createHash, createVerify, generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildWalletInactiveFields,
  buildWalletObjectFields,
  buildWalletPassPayload,
  buildWalletSaveUrl,
  normalizePrivateKey,
  POST,
  readWalletCredentials,
  signWalletSaveJwt,
  type LoyaltyCardData,
} from '../../api/public-booking/_loyaltyWallet';

const token = 'a'.repeat(43);
const tokenHash = createHash('sha256').update(token).digest('hex');
const issuerId = '3388000000023281549';

const card: LoyaltyCardData = {
  barbershopName: 'Barbearia Exemplo',
  barbershopSlug: 'barbearia-exemplo',
  logoUrl: 'https://example.com/logo.png',
  coverImageUrl: 'https://example.com/capa.png',
  primaryColor: '#14532D',
  clientFirstName: 'Cliente',
  balance: 7,
  stampsRequired: 10,
};

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const privateKeyPem = privateKey
  .export({ type: 'pkcs8', format: 'pem' })
  .toString();

const credentials = {
  issuerId,
  serviceAccountEmail: 'selos@projeto.iam.gserviceaccount.com',
  privateKeyPem,
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('cartão Wallet: credenciais do painel', () => {
  it('sem variáveis, recurso desligado', () => {
    expect(readWalletCredentials({})).toBeNull();
  });

  it('aceita chave colada com \\n escapado', () => {
    const parsed = readWalletCredentials({
      GOOGLE_WALLET_ISSUER_ID: issuerId,
      GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL: credentials.serviceAccountEmail,
      GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY: privateKeyPem.replace(
        /\n/g,
        '\\n'
      ),
    });
    expect(parsed?.privateKeyPem).toContain('BEGIN PRIVATE KEY');
    expect(parsed?.privateKeyPem).not.toContain('\\n');
  });

  it('aceita chave entre aspas e arquivo JSON inteiro colado no painel', () => {
    const escaped = privateKeyPem.replace(/\n/g, '\\n');
    for (const pasted of [
      `"${escaped}"`,
      JSON.stringify({ private_key: privateKeyPem }),
    ]) {
      const parsed = readWalletCredentials({
        GOOGLE_WALLET_ISSUER_ID: issuerId,
        GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL: credentials.serviceAccountEmail,
        GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY: pasted,
      });
      expect(parsed?.privateKeyPem).toBe(privateKeyPem.trim());
      // A chave normalizada assina de verdade, não só passa no formato.
      expect(() =>
        signWalletSaveJwt({ genericObjects: [] }, parsed!)
      ).not.toThrow();
    }
    expect(normalizePrivateKey('sem chave')).toBe('sem chave');
  });

  it('recusa emissor ou e-mail fora do formato', () => {
    expect(
      readWalletCredentials({
        GOOGLE_WALLET_ISSUER_ID: 'abc',
        GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL: credentials.serviceAccountEmail,
        GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY: privateKeyPem,
      })
    ).toBeNull();
    expect(
      readWalletCredentials({
        GOOGLE_WALLET_ISSUER_ID: issuerId,
        GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL: 'pessoa@example.com',
        GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY: privateKeyPem,
      })
    ).toBeNull();
  });
});

describe('cartão Wallet: passe com a cara da barbearia', () => {
  it('objeto leva logo, nome, capa e saldo no claro; classe só o identificador', () => {
    const payload = buildWalletPassPayload(card, token, tokenHash, issuerId);
    const [genericClass] = payload.genericClasses as Record<string, unknown>[];
    const [genericObject] = payload.genericObjects as Record<
      string,
      unknown
    >[];
    // No passe genérico a carteira lê a identidade do objeto; campo de
    // identidade na classe é ignorado e o cartão fica cinza.
    expect(genericClass).toEqual({
      id: `${issuerId}.selos-barbearia-exemplo`,
    });
    expect(genericObject.classId).toBe(genericClass.id);
    expect(genericObject.cardTitle).toEqual({
      defaultValue: { language: 'pt-BR', value: 'Barbearia Exemplo' },
    });
    // Fundo claro editorial: a cor da loja não é mais o fundo.
    expect(genericObject.hexBackgroundColor).toBe('#fbfaf6');
    expect(genericObject.logo).toEqual({
      sourceUri: { uri: 'https://example.com/logo.png' },
      contentDescription: {
        defaultValue: { language: 'pt-BR', value: 'Barbearia Exemplo' },
      },
    });
    // Logo discreta no topo e capa da barbearia como faixa
    // fotográfica do cartão; sem logo larga ocupando o topo.
    expect(genericObject.heroImage).toEqual({
      sourceUri: { uri: 'https://example.com/capa.png' },
      contentDescription: {
        defaultValue: { language: 'pt-BR', value: 'Barbearia Exemplo' },
      },
    });
    expect(genericObject.wideLogo).toBeUndefined();
    expect(JSON.stringify(genericObject)).toContain('7 de 10 selos');
    expect(JSON.stringify(genericObject)).toContain('Faltam 3');
    expect(JSON.stringify(genericObject)).toContain('Cliente');
    // QR aponta para a página pessoal de selos do próprio cliente.
    expect(JSON.stringify(genericObject)).toContain(`/selos/${token}`);
    // O identificador do objeto usa o resumo, nunca o token.
    expect(String(genericObject.id)).not.toContain(token);
  });

  it('trocar endereço público não troca identidade do passe salvo', () => {
    const payload = buildWalletPassPayload(
      {
        ...card,
        barbershopSlug: 'barbearia-nova',
        barbershopWalletSlug: 'barbearia-exemplo',
      },
      token,
      tokenHash,
      issuerId
    );
    const [genericClass] = payload.genericClasses as Record<string, unknown>[];
    const [genericObject] = payload.genericObjects as Record<string, unknown>[];
    expect(genericClass.id).toBe(`${issuerId}.selos-barbearia-exemplo`);
    expect(String(genericObject.id)).toContain('selos-barbearia-exemplo-');
    expect(JSON.stringify(genericObject)).toContain('/book/barbearia-nova');
  });

  it('saldo completo anuncia o corte grátis', () => {
    const payload = buildWalletPassPayload(
      { ...card, balance: 10 },
      token,
      tokenHash,
      issuerId
    );
    expect(JSON.stringify(payload)).toContain('próximo corte é grátis');
  });

  it('sem logo nem capa, nome sustenta o cartão claro sem imagem substituta', () => {
    const payload = buildWalletPassPayload(
      { ...card, logoUrl: null, coverImageUrl: null, primaryColor: '#7c2d12' },
      token,
      tokenHash,
      issuerId
    );
    const [genericObject] = payload.genericObjects as Record<
      string,
      unknown
    >[];
    expect(genericObject.logo).toBeUndefined();
    expect(genericObject.heroImage).toBeUndefined();
    expect(genericObject.cardTitle).toEqual({
      defaultValue: { language: 'pt-BR', value: 'Barbearia Exemplo' },
    });
    expect(genericObject.hexBackgroundColor).toBe('#fbfaf6');
    expect(JSON.stringify(payload)).not.toContain('Job');
    expect(JSON.stringify(payload)).not.toContain('og-image');
  });

  it('logo e capa inseguras ficam fora e o fundo segue claro', () => {
    const payload = buildWalletPassPayload(
      {
        ...card,
        logoUrl: 'http://example.com/logo.png',
        coverImageUrl: 'http://example.com/capa.png',
        primaryColor: 'red',
      },
      token,
      tokenHash,
      issuerId
    );
    const [genericObject] = payload.genericObjects as Record<
      string,
      unknown
    >[];
    expect(genericObject.logo).toBeUndefined();
    expect(genericObject.heroImage).toBeUndefined();
    expect(genericObject.hexBackgroundColor).toBe('#fbfaf6');
  });

  it('logo relativa vira endereço absoluto e nome vazio não quebra', () => {
    const payload = buildWalletPassPayload(
      { ...card, barbershopName: '  ', logoUrl: '/logo-barbearia.png' },
      token,
      tokenHash,
      issuerId
    );
    const [genericObject] = payload.genericObjects as Record<
      string,
      unknown
    >[];
    expect(genericObject.cardTitle).toEqual({
      defaultValue: { language: 'pt-BR', value: 'Barbearia' },
    });
    expect(JSON.stringify(genericObject.logo)).toContain(
      'https://www.jobecomissoes.com.br/logo-barbearia.png'
    );
  });
});

describe('cartão Wallet: assinatura do link de salvar', () => {
  it('JWT RS256 verificável com a chave pública', () => {
    const jwt = signWalletSaveJwt({ genericObjects: [] }, credentials, 123);
    const [header, claims, signature] = jwt.split('.');
    const parsedHeader = JSON.parse(
      Buffer.from(header, 'base64url').toString('utf8')
    );
    const parsedClaims = JSON.parse(
      Buffer.from(claims, 'base64url').toString('utf8')
    );
    expect(parsedHeader).toMatchObject({ alg: 'RS256', typ: 'JWT' });
    expect(parsedClaims).toMatchObject({
      iss: credentials.serviceAccountEmail,
      aud: 'google',
      typ: 'savetowallet',
      iat: 123,
    });
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${header}.${claims}`);
    verifier.end();
    expect(verifier.verify(publicKey, signature, 'base64url')).toBe(true);
  });

  it('URL de salvar usa o domínio oficial da Google Wallet', () => {
    const url = buildWalletSaveUrl(card, token, tokenHash, credentials);
    expect(url.startsWith('https://pay.google.com/gp/v/save/')).toBe(true);
    expect(url).not.toContain(privateKeyPem.slice(30, 80));
  });
});

describe('cartão Wallet: rota pública', () => {
  const request = (body: unknown) =>
    new Request('https://www.jobecomissoes.com.br/api/public-booking/loyalty-wallet', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('token inválido devolve não encontrado sem consultar nada', async () => {
    const response = await POST(request({ token: 'curto' }));
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      code: 'LOYALTY_CARD_NOT_FOUND',
    });
  });

  it('sem conta de serviço configurada, indisponível claro', async () => {
    vi.stubEnv('GOOGLE_WALLET_ISSUER_ID', '');
    vi.stubEnv('GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL', '');
    vi.stubEnv('GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY', '');
    const response = await POST(request({ token }));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      code: 'WALLET_UNAVAILABLE',
    });
  });
  it('atualização sem logo nem capa remove as imagens antigas do passe', () => {
    const fields = buildWalletObjectFields(
      { ...card, logoUrl: null, coverImageUrl: null },
      { forPatch: true }
    );
    expect(fields.logo).toBeNull();
    expect(fields.heroImage).toBeNull();
    expect(fields.hexBackgroundColor).toBe('#fbfaf6');
    const created = buildWalletObjectFields({
      ...card, logoUrl: null, coverImageUrl: null,
    });
    expect(created.logo).toBeUndefined();
    expect(created.heroImage).toBeUndefined();
  });

  it('atualização reaplica a capa como faixa do passe já salvo', () => {
    const fields = buildWalletObjectFields(card, { forPatch: true });
    expect(fields.heroImage).toEqual({
      sourceUri: { uri: 'https://example.com/capa.png' },
      contentDescription: {
        defaultValue: { language: 'pt-BR', value: 'Barbearia Exemplo' },
      },
    });
  });

  it('programa pausado marca o passe como inativo com a cara da loja', () => {
    const fields = buildWalletInactiveFields({
      name: 'Barbearia Exemplo', logoUrl: null, primaryColor: '#14532d'
    });
    expect(fields.state).toBe('INACTIVE');
    expect(fields.logo).toBeNull();
    expect(fields.heroImage).toBeNull();
    expect(fields.hexBackgroundColor).toBe('#fbfaf6');
    expect(JSON.stringify(fields)).toContain('Programa de selos pausado');
    const withCover = buildWalletInactiveFields({
      name: 'Barbearia Exemplo',
      logoUrl: null,
      coverImageUrl: 'https://example.com/capa.png',
      primaryColor: '#14532d',
    });
    expect(JSON.stringify(withCover.heroImage)).toContain(
      'https://example.com/capa.png'
    );
  });
});
