import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Regressão da sobreposição na barra de filtros da agenda no celular.
 *
 * A barra rolava na horizontal e o campo de data não encolhia: o filtro
 * de barbeiros montava por cima da borda do campo e o ícone de calendário
 * vazava espremido entre os dois campos. A barra deve quebrar em linhas,
 * o controle de data ter largura mínima real com o campo encolhível e o
 * filtro ocupar a própria largura sem invadir o vizinho.
 */
const ownerDaily = readFileSync('components/OwnerDailyView.tsx', 'utf8');
const barberDashboard = readFileSync('components/BarberDashboard.tsx', 'utf8');
const styles = readFileSync('styles.css', 'utf8');

describe('agenda: barra de filtros sem sobreposição no celular', () => {
  it('barra quebra em linhas em vez de rolar na horizontal', () => {
    const toolbar = ownerDaily.match(/id="tour-filters" className="([^"]+)"/)?.[1] ?? '';
    expect(toolbar).toContain('flex-wrap');
    expect(toolbar).not.toContain('overflow-x-auto');
  });

  it('controle de data tem largura mínima real e campo encolhível', () => {
    for (const source of [ownerDaily, barberDashboard]) {
      expect(source).toContain('ui-owner-date-control');
      expect(source).toContain('min-w-[232px]');
      expect(source).not.toContain('min-w-[140px]');
      expect(source).toMatch(/ui-owner-date-input[^"]*min-w-0[^"]*flex-1/);
    }
    expect(styles).toMatch(/\.ui-owner-date-input \{[^}]*min-width: 0;/);
  });

  it('filtro de barbeiros ocupa a própria largura sem invadir a data', () => {
    expect(ownerDaily).toContain('relative flex-1 min-w-[180px] md:flex-none');
    expect(ownerDaily).toMatch(/ui-owner-filter[^"]*w-full md:w-auto/);
  });

  it('setas de dia têm alvo de toque de 44px', () => {
    expect(ownerDaily).toContain('aria-label="Dia anterior"');
    expect(ownerDaily.match(/grid h-11 w-11 shrink-0 place-items-center/g)).toHaveLength(2);
    expect(barberDashboard.match(/grid h-11 w-11 shrink-0 place-items-center/g)).toHaveLength(2);
  });
});
