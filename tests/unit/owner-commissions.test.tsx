import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OwnerCommissions } from '../../components/OwnerCommissions';
import { buildCommissionsCsv, buildCommissionsSummary } from '../../utils/commissions';
import { ClientType, ServiceType, type Client, type Vale } from '../../types';

const client = (id: string, barberName: string, timestamp: number, totalValue: number, commissionValue: number): Client => ({
  id,
  name: `Cliente ${id}`,
  barberName,
  serviceType: ServiceType.CUT,
  clientType: ClientType.RETURNING,
  serviceValue: totalValue,
  extraValue: 0,
  totalValue,
  commissionValue,
  timestamp,
  products: []
});

const december = Date.UTC(2026, 11, 10, 15, 0, 0);
const november = Date.UTC(2026, 10, 10, 15, 0, 0);
const clients = [
  client('a', 'Leo Barber', december, 100, 50),
  client('b', 'Leo Barber', december, 60, 30),
  client('c', 'Gabriel', december, 80, 32),
  client('d', 'Leo Barber', november, 500, 250)
];
const vales: Vale[] = [
  { id: 'v1', barberName: 'Leo Barber', value: 10, description: 'Vale', timestamp: december }
];

describe('comissões por profissional a partir dos dados do cliente', () => {
  it('agrupa período, base, percentual efetivo, vales, saldo e total', () => {
    const summary = buildCommissionsSummary(clients, vales, 50, '2026-12', 'America/Sao_Paulo');
    expect(summary.rows).toHaveLength(2);
    expect(summary.rows[0]).toMatchObject({
      professional: 'Leo Barber', services: 2, base: 160, commission: 80, vales: 10, balance: 70
    });
    expect(summary.rows[0].effectiveRate).toBe(50);
    expect(summary.rows[1]).toMatchObject({ professional: 'Gabriel', services: 1, base: 80, commission: 32 });
    expect(summary.rows[1].effectiveRate).toBe(40);
    expect(summary.totals).toMatchObject({ services: 3, base: 240, commission: 112, vales: 10, balance: 102 });
  });

  it('exporta CSV pt-BR com total e fórmula neutralizada', () => {
    const summary = buildCommissionsSummary(
      [client('x', '=Leo', december, 100, 50)], [], 50, '2026-12', 'America/Sao_Paulo'
    );
    const csv = buildCommissionsCsv(summary, 'dezembro de 2026');
    expect(csv).toContain('Período;Profissional;Atendimentos');
    expect(csv).toContain("'=Leo");
    expect(csv).toContain('100,00');
    expect(csv).toContain('Total');
  });

  it('renderiza tabela com filtros, total no rodapé e exportar CSV', () => {
    const html = renderToStaticMarkup(
      <OwnerCommissions
        clients={clients}
        vales={vales}
        commissionRate={50}
        selectedMonth="2026-12"
        onMonthChange={vi.fn()}
        financialTimezone="America/Sao_Paulo"
        onBack={vi.fn()}
      />
    );
    expect(html).toContain('Comissões por profissional');
    expect(html).toContain('Leo Barber');
    expect(html).toContain('Percentual efetivo');
    expect(html).toContain('Exportar CSV');
    expect(html).toContain('<tfoot>');
    expect(html).toContain('Total');
    expect(html).toContain('pago e pendente vêm do registro de pagamento de comissão');
  });

  it('mostra estado vazio sem registros no período', () => {
    const html = renderToStaticMarkup(
      <OwnerCommissions
        clients={[]}
        vales={[]}
        commissionRate={50}
        selectedMonth="2026-12"
        onMonthChange={vi.fn()}
        onBack={vi.fn()}
      />
    );
    expect(html).toContain('Nenhuma comissão neste período.');
  });
});
