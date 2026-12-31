import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Regressão do compartilhar que só existia na criação do cartão.
 *
 * O banco guarda só o resumo do token, então fechar a tela depois de
 * criar o cartão deixava a barbearia sem caminho para mandar o link de
 * novo. Cada card de "Clientes com selos" precisa da ação permanente de
 * compartilhar, com confirmação antes de gerar o link novo porque o
 * anterior para de funcionar.
 */
const panel = readFileSync('components/LoyaltyPanel.tsx', 'utf8');
const share = readFileSync('components/LoyaltyShareLink.tsx', 'utf8');
const boxes = readFileSync('components/LoyaltyPanelBoxes.tsx', 'utf8');
const cardList = readFileSync('components/LoyaltyCardList.tsx', 'utf8');

describe('fidelidade por selos: compartilhar link no card do cliente', () => {
  it('card de clientes com selos tem ação permanente de compartilhar', () => {
    expect(panel).toContain('<LoyaltyCardList');
    const listStart = cardList.indexOf('Clientes com selos');
    expect(listStart).toBeGreaterThan(-1);
    const list = cardList.slice(listStart);
    expect(list).toContain('<LoyaltyShareLink');
    expect(list).toContain('clientPhoneDigits={card.clientPhoneDigits}');
    expect(share).toContain('Compartilhar link');
  });

  it('confirma antes de invalidar e só então gera o link novo', () => {
    expect(share).toContain('O link anterior de selos para de funcionar');
    expect(share).toContain('cartão já salvo');
    expect(share).toContain('Google Wallet é inativado');
    expect(share).toContain('Gerar link novo');
    expect(share).toContain('Cancelar');
    const confirmAt = share.indexOf('Gerar um link novo para');
    const generateAt = share.indexOf('ensureLoyaltyCardLink(clientName, clientPhoneDigits, true)');
    expect(confirmAt).toBeGreaterThan(-1);
    expect(generateAt).toBeGreaterThan(confirmAt);
  });

  it('compartilha pela folha nativa ou copia com confirmação visível', () => {
    expect(share).toContain('shareOrCopyLoyaltyLink');
    expect(share).toContain('Link copiado.');
  });
});

describe('fidelidade por selos: cliente existente não perde link em silêncio', () => {
  it('criar cartão de telefone existente exige confirmação antes de gerar', () => {
    expect(boxes).toContain('já tem cartão');
    expect(boxes).toContain('Gerar link novo mesmo assim');
    expect(boxes).toContain('Cancelar, manter o atual');
    expect(boxes).toContain('inativa o cartão já salvo na Google Wallet');
    const existingAt = panel.indexOf('const existing = cards.find');
    const ensureAt = panel.indexOf('ensureLoyaltyCardLink(clientName, clientPhone, replaceExisting)');
    expect(existingAt).toBeGreaterThan(-1);
    expect(ensureAt).toBeGreaterThan(existingAt);
  });

  it('falha de sincronização avisa a equipe e oferece nova tentativa', () => {
    expect(panel).toContain('o cartão na Google Wallet não acompanhou agora');
    expect(boxes).toContain('Tentar sincronizar carteira de novo');
  });
});

describe('fidelidade por selos: link novo inativa passe antigo', () => {
  it('painel avisa quando a inativação não confirma, sem sucesso falso', () => {
    expect(share).toContain('walletRetired === false');
    expect(share).toContain('apagar o cartão antigo');
    expect(panel).toContain('walletRetired === false');
  });
});
