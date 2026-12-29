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

describe('fidelidade por selos: compartilhar link no card do cliente', () => {
  it('card de clientes com selos tem ação permanente de compartilhar', () => {
    const listStart = panel.indexOf('Clientes com selos');
    expect(listStart).toBeGreaterThan(-1);
    const list = panel.slice(listStart);
    expect(list).toContain('<LoyaltyShareLink');
    expect(list).toContain('clientPhoneDigits={card.clientPhoneDigits}');
    expect(share).toContain('Compartilhar link');
  });

  it('confirma antes de invalidar e só então gera o link novo', () => {
    expect(share).toContain('O link anterior de selos para de funcionar');
    expect(share).toContain('Gerar link novo');
    expect(share).toContain('Cancelar');
    const confirmAt = share.indexOf('Gerar um link novo para');
    const generateAt = share.indexOf('ensureLoyaltyCardLink(clientName, clientPhoneDigits)');
    expect(confirmAt).toBeGreaterThan(-1);
    expect(generateAt).toBeGreaterThan(confirmAt);
  });

  it('compartilha pela folha nativa ou copia com confirmação visível', () => {
    expect(share).toContain('shareOrCopyLoyaltyLink');
    expect(share).toContain('Link copiado.');
  });
});
