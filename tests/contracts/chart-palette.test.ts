import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const charts = readFileSync(
  new URL('../../components/DashboardCharts.tsx', import.meta.url), 'utf8'
);
const styles = readFileSync(
  new URL('../../styles.css', import.meta.url), 'utf8'
);

describe('gráficos na identidade visual', () => {
  it('barras usam verde-garrafa no pico e sage nos demais dias', () => {
    expect(styles).toContain('.ui-chart-bar { background: #a9c4b5; }');
    expect(styles).toContain('.ui-chart-bar-peak { background: var(--color-accent); }');
    expect(charts).toContain('ui-chart-bar-peak');
  });

  it('mix de serviços alterna tons da família garrafa/sage', () => {
    for (let index = 1; index <= 5; index += 1) {
      expect(styles).toContain(`.ui-chart-segment-${index} {`);
    }
    expect(styles).toContain('background: var(--color-accent-soft)');
    expect(charts).toContain('ui-chart-segment-${(index % 5) + 1}');
  });

  it('nenhuma cor fora da paleta no componente de gráficos', () => {
    expect(charts).not.toMatch(/#[0-9a-fA-F]{6}/);
    expect(charts).not.toContain('var(--ink)');
    expect(charts).not.toContain('var(--muted)');
  });
});
