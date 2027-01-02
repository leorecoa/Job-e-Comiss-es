import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OwnerCatalogManager } from '../../components/OwnerCatalogManager';
import type { BarberOption } from '../../types';

const barber = (id: string, active = true): BarberOption => ({
  id, name: `Barbeiro ${id}`, active, barbershopId: 'shop-1'
});
const render = (patch: Partial<React.ComponentProps<typeof OwnerCatalogManager>> = {}) =>
  renderToStaticMarkup(
    <OwnerCatalogManager
      barbers={[barber('1'), barber('2')]}
      services={[]}
      onCreateBarber={vi.fn()}
      onUpdateBarber={vi.fn()}
      onRemoveBarber={vi.fn()}
      onCreateService={vi.fn()}
      onUpdateService={vi.fn()}
      onRemoveService={vi.fn()}
      {...patch}
    />
  );

describe('limite de barbeiros do plano no catálogo (E3)', () => {
  it('sem limite (grandfather) não mostra trava nem mensagem de upgrade', () => {
    const html = render();
    expect(html).not.toContain('barbeiros ativos no plano');
    expect(html).not.toContain('plano Equipe');
  });

  it('no limite do Essencial mostra contagem, upgrade e desabilita adicionar', () => {
    const html = render({ barberLimit: 2, planName: 'Essencial', onUpgradePlan: vi.fn() });
    expect(html).toContain('2 de 2 barbeiros ativos no plano Essencial');
    expect(html).toContain('troque de plano na tela de planos');
    expect(html).toContain('Ver planos e trocar para o Equipe');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Adicionar barbeiro"|<button[^>]*aria-label="Adicionar barbeiro"[^>]*disabled=""/);
  });

  it('abaixo do limite mostra a contagem sem travar', () => {
    const html = render({
      barbers: [barber('1'), barber('2', false)],
      barberLimit: 2,
      planName: 'Essencial',
      onUpgradePlan: vi.fn()
    });
    expect(html).toContain('1 de 2 barbeiros ativos no plano Essencial');
    expect(html).not.toContain('Ver planos e trocar para o Equipe');
  });
});
