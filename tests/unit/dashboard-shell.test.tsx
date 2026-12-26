import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Calendar, Users } from 'lucide-react';
import { DashboardShell } from '../../components/DashboardShell';

const items = [
  { id: 'appointments', label: 'Agenda', description: 'Operação do dia', icon: <Calendar /> },
  { id: 'clients', label: 'Clientes', description: 'Histórico', icon: <Users /> }
];

describe('owner dashboard shell', () => {
  it('exposes landmarks, tenant identity, active navigation and logout', () => {
    const html = renderToStaticMarkup(
      <DashboardShell
        barbershopName="Barbearia com um nome operacional muito longo"
        userName="Owner"
        roleLabel="Dono"
        activeItemId="appointments"
        items={items}
        onNavigate={vi.fn()}
        onLogout={vi.fn()}
      >
        <p>Conteudo preservado</p>
      </DashboardShell>
    );

    expect(html).toContain('<aside');
    expect(html).toContain('<nav');
    expect(html).toContain('<main');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('Barbearia com um nome operacional muito longo');
    expect(html).toContain('Conteudo preservado');
    expect(html).toContain('Dono');
    expect(html).toContain('ui-logout-button');
    expect(html).toContain('Sair');
  });

  it('keeps the mobile navigation trigger labelled and collapsed initially', () => {
    const html = renderToStaticMarkup(
      <DashboardShell
        barbershopName="Barbearia"
        userName="Owner"
        roleLabel="Dono"
        activeItemId="clients"
        items={items}
        onNavigate={vi.fn()}
        onLogout={vi.fn()}
      >
        <p>Clientes</p>
      </DashboardShell>
    );

    expect(html).toContain('aria-label="Abrir navegação"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Clientes');
  });

  it('renders the five-item bottom navigation, avatar initials and topbar logout', () => {
    const bottomItems = [
      { id: 'today', label: 'Hoje', description: 'Resumo', icon: <Calendar /> },
      { id: 'appointments', label: 'Agenda', description: 'Operação do dia', icon: <Calendar /> },
      { id: 'clients', label: 'Clientes', description: 'Histórico', icon: <Users /> },
      { id: 'sales', label: 'Vendas', description: 'Período', icon: <Calendar /> },
      { id: 'commissions', label: 'Comissões', description: 'Equipe', icon: <Users /> }
    ];
    const html = renderToStaticMarkup(
      <DashboardShell
        barbershopName="Barbearia"
        userName="Leo Silva"
        roleLabel="Dono"
        activeItemId="appointments"
        items={items}
        bottomItems={bottomItems}
        activeBottomItemId="sales"
        onNavigate={vi.fn()}
        onLogout={vi.fn()}
      >
        <p>Conteúdo</p>
      </DashboardShell>
    );

    expect(html).toContain('aria-label="Navegação principal"');
    for (const label of ['Hoje', 'Agenda', 'Clientes', 'Vendas', 'Comissões']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('ui-dashboard-bottom-item');
    expect(html).toContain('LS');
    expect(html).toContain('aria-label="Sair da conta"');
    expect(html).toContain('aria-label="Recolher navegação"');
    expect(html).toContain('aria-expanded="true"');
  });
});
