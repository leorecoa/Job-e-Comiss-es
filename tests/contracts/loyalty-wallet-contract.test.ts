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

  it('cartão leva nome da barbearia como título e emissor', () => {
    expect(handler).toContain('issuerName: card.barbershopName');
    expect(handler).toContain('value: card.barbershopName');
    expect(handler).not.toContain("value: 'Job");
    expect(handler).not.toContain('issuerName: \'Job');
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
