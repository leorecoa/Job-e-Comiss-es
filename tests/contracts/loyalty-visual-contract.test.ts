import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Coerência visual da fidelidade: identidade editorial clara e plana,
 * hierarquia por tamanho/peso e espaçamento em grade de 8 pontos.
 * Sem sombra, brilho, gradiente ou fundo quente para profundidade.
 */
const sources = [
  'components/LoyaltyPanel.tsx',
  'components/LoyaltyStampsPage.tsx'
].map((path) => readFileSync(path, 'utf8'));

describe('fidelidade por selos: coerência visual', () => {
  it('não usa sombra, brilho, gradiente nem desfoque', () => {
    for (const source of sources) {
      expect(source).not.toMatch(/shadow|glow|gradient|blur|drop-shadow/i);
    }
  });

  it('espaçamentos seguem a grade de 8 pontos', () => {
    const allowed = new Set([0, 2, 4, 6, 8, 10]);
    for (const source of sources) {
      const tokens = source.match(/\b(?:mt|mb|gap|space-y|p|px|py)-(\d+)\b/g) ?? [];
      for (const token of tokens) {
        const value = Number(token.split('-').pop());
        expect(allowed.has(value), `${token} fora da grade de 8 pontos`).toBe(true);
      }
    }
  });

  it('superfícies claras da identidade, sem fundo bege ou marrom', () => {
    for (const source of sources) {
      expect(source).not.toMatch(/bg-(amber|orange|yellow|stone)-/);
      expect(source).toMatch(/ui-surface|<Surface/);
    }
  });
});
