import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Barra inferior do celular como pílula flutuante clara: solta das
 * bordas, hairline, sem sombra, item ativo em verde-garrafa com texto
 * branco, encolhe ao rolar escondendo o rótulo e respeita movimento
 * reduzido. A barra colada embaixo não pode voltar.
 */
const css = readFileSync('styles.css', 'utf8');
const shell = readFileSync('components/DashboardShell.tsx', 'utf8');

const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  expect(start, `seletor ${selector} ausente`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
};

describe('barra inferior flutuante do painel', () => {
  it('flutua solta das bordas, sem voltar a colar embaixo', () => {
    const nav = block('.ui-dashboard-bottom-nav');
    expect(nav).toContain('position: fixed;');
    expect(nav).toContain('right: 1rem;');
    expect(nav).toContain('left: 1rem;');
    expect(nav).toContain('bottom: calc(0.75rem + env(safe-area-inset-bottom));');
    expect(nav).toContain('border: 1px solid var(--color-border);');
    expect(nav).toContain('border-radius: 999px;');
    expect(nav).toContain('background: var(--color-surface);');
    expect(nav).not.toContain('right: 0;');
    expect(nav).not.toContain('bottom: 0;');
    expect(nav).not.toContain('left: 0;');
    expect(nav).not.toContain('border-top');
    expect(nav).not.toMatch(/box-shadow|gradient|glow|blur/i);
  });

  it('item ativo preenchido em verde-garrafa com texto branco', () => {
    const active = block('.ui-dashboard-bottom-item[aria-current="page"]');
    expect(active).toContain('background: var(--accent);');
    expect(active).toContain('color: #ffffff;');
    const item = block('.ui-dashboard-bottom-item');
    expect(item).toContain('border-radius: 999px;');
    expect(item).not.toContain('border-top');
  });

  it('encolhe ao rolar escondendo o rótulo, com nome acessível mantido', () => {
    expect(block('.ui-dashboard-bottom-nav-compact .ui-dashboard-bottom-label')).toContain(
      'display: none;'
    );
    expect(shell).toContain('ui-dashboard-bottom-nav-compact');
    expect(shell).toContain('aria-label={item.label}');
    expect(shell).toContain("window.addEventListener('scroll'");
  });

  it('ícone anima ao tocar e movimento reduzido desliga a animação', () => {
    expect(css).toContain('.ui-dashboard-bottom-item:active .ui-dashboard-nav-icon');
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)', css.indexOf('.ui-dashboard-bottom-nav')));
    expect(reduced).toContain('.ui-dashboard-bottom-item .ui-dashboard-nav-icon');
    expect(reduced).toContain('transition: none;');
    expect(reduced).toContain('transform: none;');
  });
});
