import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatLandingDemoDate } from '../../utils/landingDemoDate';

describe('data da demonstração da página pública', () => {
  it('formata o dia atual em pt-BR, sem dia da semana', () => {
    expect(formatLandingDemoDate(new Date(2027, 0, 1))).toBe('HOJE · 01/01');
    expect(formatLandingDemoDate(new Date(2026, 11, 9))).toBe('HOJE · 09/12');
  });

  it('não mantém a data fixa antiga no código da landing', () => {
    for (const file of [
      'components/LandingHeroVisual.tsx',
      'components/LandingProductPreview.tsx',
      'components/LandingPage.tsx'
    ]) {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8');
      expect(source).not.toContain('23 DEZ');
    }
  });
});
