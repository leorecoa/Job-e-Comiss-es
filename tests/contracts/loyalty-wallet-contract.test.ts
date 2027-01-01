import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Contrato do cartão de selos na Google Wallet: a rota pública existe,
// o passe nasce com a cara da barbearia (nunca marca da plataforma
// dominando o cartão do cliente) e nenhum segredo é registrado ou
// devolvido. Sem conta de serviço no painel, o recurso degrada com
// erro claro em vez de sucesso falso.
const handler = readFileSync(
  'api/public-booking/_loyaltyWallet.ts',
  'utf8'
);
const dispatcher = readFileSync('api/public-booking/[...path].ts', 'utf8');

describe('contrato: cartão de selos na Google Wallet', () => {
  it('rota pública registrada no despachante existente', () => {
    expect(dispatcher).toContain("'loyalty-wallet'");
    expect(dispatcher).toContain('loyaltyWalletPOST');
  });

  it('identidade da barbearia vai no objeto, onde a carteira lê', () => {
    // Passe genérico: logo, nome, fundo e faixa são campos do objeto.
    // Na classe eles são ignorados e o cartão salvo fica cinza.
    expect(handler).toContain('cardTitle:');
    expect(handler).toContain('value: shopName');
    expect(handler).toContain('hexBackgroundColor: WALLET_LIGHT_BACKGROUND');
    expect(handler).toContain("WALLET_LIGHT_BACKGROUND = '#fbfaf6'");
    expect(handler).not.toContain('safeHexColor(card.primaryColor)');
    expect(handler).toContain("optionalImage('logo'");
    expect(handler).not.toContain('issuerName');
    expect(handler).not.toContain('buildWalletClassFields');
    expect(handler).not.toContain("value: 'Job");
  });

  it('logo discreta, capa da loja como faixa e sem marca da plataforma', () => {
    // Aparência clara aprovada: fundo editorial claro, logo discreta
    // da barbearia dona e capa dela como faixa fotográfica. Voltar ao
    // fundo escuro da cor da loja ou tirar a faixa é regressão.
    expect(handler).toContain("'heroImage', safeImageUrl(card.coverImageUrl)");
    expect(handler).not.toContain('wideLogo');
    expect(handler).not.toContain('og-image');
    expect(handler).not.toContain('brand-mark');
    expect(handler).toContain("|| 'Barbearia'");
  });

  it('token só vira resumo para consultar o banco', () => {
    expect(handler).toContain("createHash('sha256')");
    expect(handler).toContain('p_public_token_hash: tokenHash');
    expect(handler).not.toMatch(/p_public_token_hash:\s*token\s*[,}]/);
  });

  it('segredo nunca entra em log nem em resposta', () => {
    expect(handler).not.toMatch(/console\.(log|error|warn)/);
    expect(handler).toContain('jsonResponse({ saveUrl }');
    expect(handler).not.toMatch(/jsonResponse\(\{[^}]*privateKey/);
    expect(handler).toContain("code: 'WALLET_UNAVAILABLE'");
  });

  it('credenciais só por variáveis de ambiente do painel', () => {
    expect(handler).toContain('GOOGLE_WALLET_ISSUER_ID');
    expect(handler).toContain('GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL');
    expect(handler).toContain('GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY');
  });
});

// Contrato do botão na página pública de selos: só aparece onde a
// carteira salva (Android), tem estado de carregando e de erro com
// tentar de novo, alvo de toque de 44px e nenhuma marca da plataforma
// dominando a página do cliente.
const button = readFileSync('components/LoyaltyWalletButton.tsx', 'utf8');
const page = readFileSync('components/LoyaltyStampsPage.tsx', 'utf8');

describe('contrato: botão de salvar selos na Google Wallet', () => {
  it('página de selos monta o botão com o token do link', () => {
    expect(page).toContain('<LoyaltyWalletButton token={state.token} />');
  });

  it('botão só onde funciona, com explicação no iPhone', () => {
    expect(button).toContain('isAndroidUserAgent');
    expect(button).toContain('guarde este link');
  });

  it('estados de carregando e erro com tentar de novo', () => {
    expect(button).toContain('Preparando seu cartão');
    expect(button).toContain('Tentar de novo');
    expect(button).toContain('role="alert"');
    expect(button).toContain('min-h-11');
  });

  it('sem marca da plataforma dominando a página do cliente', () => {
    expect(button).not.toContain('Job &');
    expect(button).not.toContain('brand-mark');
  });
});

// Contrato da atualização de saldo: lançar ou resgatar selo espelha o
// novo saldo na carteira já salva, mas falha da carteira nunca bloqueia
// nem desfaz o lançamento, e a sincronização exige a sessão da equipe.
const syncHandler = readFileSync(
  'api/public-booking/_loyaltyWalletSync.ts',
  'utf8'
);
const repository = readFileSync('services/loyaltyRepository.ts', 'utf8');
const syncService = readFileSync('services/loyaltyWalletSync.ts', 'utf8');
const shopReader = readFileSync(
  'api/public-booking/_loyaltyWalletShop.ts',
  'utf8'
);
const messageHandler = readFileSync(
  'api/public-booking/_loyaltyWalletMessage.ts',
  'utf8'
);

describe('contrato: atualização de saldo na Google Wallet', () => {
  it('rota de sincronização registrada no despachante existente', () => {
    expect(dispatcher).toContain("'loyalty-wallet-sync'");
    expect(dispatcher).toContain('loyaltyWalletSyncPOST');
  });

  it('lançamento aguarda o espelho para avisar, sem depender dele', () => {
    // O selo já gravado nunca é desfeito pela carteira, mas a falha de
    // sincronização não é mais silenciosa: o resultado volta ao painel.
    expect(repository).toContain('await syncLoyaltyWalletPass(cardId)');
    expect(repository).toContain('walletSynced');
    expect(syncService).toContain('catch');
    expect(syncService).not.toMatch(/throw new Error/);
  });

  it('sincronização exige sessão e isolamento por barbearia', () => {
    expect(syncHandler).toContain('WALLET_SYNC_UNAUTHORIZED');
    expect(syncHandler).toContain('authorization: `Bearer ${accessToken}`');
    expect(syncHandler).toContain('p_public_token_hash: tokenHash');
  });

  it('identidade no objeto; classe só para recado e localização', () => {
    expect(syncHandler).toContain('buildWalletObjectFields(card, { forPatch: true })');
    expect(shopReader).toContain('cover_image_url');
    expect(syncHandler).toContain('/genericObject/');
    expect(syncHandler).not.toContain('buildWalletClassFields');
    expect(messageHandler).toContain('/genericClass/');
    expect(messageHandler).toContain('merchantLocations');
    expect(messageHandler).toContain('TEXT_AND_NOTIFY');
    expect(messageHandler).toContain("profile.role === 'owner'");
  });

  it('falha da carteira é código claro, nunca sucesso falso', () => {
    expect(syncHandler).toContain("notSynced('WALLET_PASS_NOT_SAVED')");
    expect(syncHandler).toContain("notSynced('WALLET_SYNC_FAILED')");
    expect(syncHandler).toContain("notSynced('WALLET_UNAVAILABLE')");
    expect(syncHandler).not.toMatch(/console\.(log|error|warn)/);
    expect(syncHandler).not.toMatch(/jsonResponse\(\{[^}]*privateKey/);
  });
});

describe('contrato: carteira sem passe mentindo nem rota sem limite', () => {
  it('rotas públicas de selos têm limite de taxa', () => {
    const loyalty = readFileSync('api/public-booking/_loyalty.ts', 'utf8');
    expect(loyalty).toContain('checkRateLimit');
    expect(handler).toContain('checkRateLimit');
    expect(syncHandler).toContain('checkRateLimit');
    expect(syncHandler).toContain('RATE_LIMITED');
  });

  it('link de salvar expira e token OAuth é reaproveitado', () => {
    expect(handler).toContain('exp: nowSeconds + 600');
    expect(syncHandler).toContain('cachedAccessToken');
  });

  it('programa desligado marca passe pausado e logo removida sai', () => {
    expect(handler).toContain('buildWalletInactiveFields');
    expect(handler).toContain("state: 'INACTIVE'");
    expect(handler).toContain('{ [key]: null }');
    expect(handler).toContain('heroImage: coverUrl');
    expect(syncHandler).toContain('syncAll');
  });
});

describe('contrato: botão da carteira conhece os dois estados', () => {
  it('sem registro oferece adicionar; salvo neste aparelho, ver cartão', () => {
    expect(button).toContain('Adicionar à Google Wallet');
    expect(button).toContain('Ver cartão na carteira');
    expect(button).toContain('https://wallet.google.com/wallet');
    expect(button).toContain('selos-wallet-salvo:');
    expect(button).toContain('Não salvei ainda, quero adicionar');
  });
});

describe('contrato: link novo inativa passe antigo', () => {
  const retired = readFileSync(
    'api/public-booking/_loyaltyWalletRetired.ts',
    'utf8'
  );
  const migration = readFileSync(
    'supabase/migrations/20260809007800_fidelidade_wallet_passe_antigo.sql',
    'utf8'
  );
  const walletDoc = readFileSync('docs/fidelidade-google-wallet.md', 'utf8');
  const roadmap = readFileSync('docs/ROADMAP.md', 'utf8');

  it('inativa antes da rotação e pelo histórico, com nova tentativa', () => {
    expect(retired).toContain('inactivateCurrentWalletPass');
    expect(retired).toContain('inactivateRetiredWalletPasses');
    expect(retired).toContain('loyalty_wallet_retired_passes');
    expect(retired).toContain('mark_loyalty_wallet_retired_inactivated');
    expect(syncHandler).toContain('respondRetireWalletRequest');
    expect(repository).toContain('retireCurrentLoyaltyWalletPass(phoneDigits)');
    expect(repository).toContain('retireLoyaltyWalletPasses(row.cardId)');
  });

  it('passe inativado mantém cara da barbearia e avisa do link novo', () => {
    expect(retired).toContain('buildWalletInactiveFields(shop)');
    expect(retired).toContain('Cartão substituído');
    expect(retired).not.toContain("value: 'Job");
    expect(retired).not.toMatch(/console\.(log|error|warn)/);
  });

  it('rotação grava histórico na mesma transação, sem escrita direta', () => {
    expect(migration).toContain('loyalty_wallet_retired_passes');
    expect(migration).toContain('insert into public.loyalty_wallet_retired_passes');
    expect(migration).toContain('enable row level security');
    expect(migration).toContain('current_user_active_barbershop_id()');
  });

  it('publicação aprovada documentada, sem tratar aprovação como pendente', () => {
    expect(walletDoc).toContain('foi aprovada pelo Google');
    expect(roadmap).toContain('aprovada pelo Google');
    expect(walletDoc).not.toContain('em modo demo');
    expect(roadmap).not.toContain('em análise pelo Google');
    expect(roadmap).not.toContain('Acompanhar a aprovação de publicação');
  });
});
