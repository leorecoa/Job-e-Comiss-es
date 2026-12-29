import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Regressão do carregamento eterno dos selos na Gestão.
 *
 * A Gestão renderiza todas as seções empilhadas na mesma página, então o
 * painel de fidelidade fica visível ao rolar, mesmo sem tocar no item
 * "Fidelidade" da navegação. Se o carregamento depender do hash da seção,
 * o bloco visível nunca carrega e fica em "Carregando selos…" para sempre.
 * O painel deve carregar ao entrar na Gestão, como o painel de Plano, e
 * uma falha de leitura deve virar erro com saída, nunca loading eterno.
 */
const management = readFileSync('components/OwnerManagementSection.tsx', 'utf8');
const panel = readFileSync('components/LoyaltyPanel.tsx', 'utf8');

describe('fidelidade por selos: carregamento na Gestão', () => {
  it('painel carrega ao entrar na Gestão, sem depender do hash da seção', () => {
    expect(management).not.toContain("activeManagementSection === '#management-loyalty'");
    expect(management).toMatch(/<LoyaltyPanel[\s\S]*?active=\{activeOwnerSection === 'management'\}/);
  });

  it('falha de leitura vira erro com tentar de novo, sem carregamento eterno', () => {
    expect(panel).toContain('loadError');
    expect(panel).toContain('Tentar de novo');
    expect(panel).toMatch(/catch \{[\s\S]*?setLoadError/);
  });
});
