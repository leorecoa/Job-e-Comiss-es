import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Campo de mês do relatório mensal: o ícone decorativo à esquerda não
 * pode cair sobre o texto do mês ("janeiro de 2027"). A reserva do
 * ícone é regra sem layer em styles.css, porque utilitário de padding
 * em layer perde para o padding do .ui-input; voltar a depender só de
 * pl-* no campo reintroduz a sobreposição.
 */
const css = readFileSync('styles.css', 'utf8');
const summary = readFileSync('components/MonthlySummary.tsx', 'utf8');
const commissions = readFileSync('components/OwnerCommissions.tsx', 'utf8');

const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  expect(start, `seletor ${selector} ausente`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
};

describe('ícone do campo de mês do relatório mensal', () => {
  it('reserva o espaço do ícone em regra que vence o padding do campo', () => {
    expect(block('.ui-input.ui-month-input')).toContain('padding-left: 2.5rem;');
    expect(summary).toContain('className="ui-input ui-month-input block cursor-pointer"');
    expect(summary).not.toMatch(/ui-input[^"]*\bpl-\d/);
  });

  it('largura de tela maior comporta mês por extenso, ícone e seletor nativo', () => {
    const media = css.slice(css.indexOf('@media (min-width: 768px)', css.indexOf('.ui-input.ui-month-input')));
    expect(media).toContain('.ui-input.ui-month-input');
    expect(media).toContain('width: 12rem;');
  });

  it('campo nomeado para leitor de tela e ícone só decorativo', () => {
    expect(summary).toContain('aria-label="Mês do relatório"');
    expect(summary).toMatch(/aria-hidden="true"[^>]*>\s*<Calendar size=\{16\} \/>/);
  });

  it('superfície vizinha de comissões segue sem ícone sobre o campo de mês', () => {
    expect(commissions).toContain('label="Período"');
    expect(commissions).not.toContain('ui-month-input');
  });
});
