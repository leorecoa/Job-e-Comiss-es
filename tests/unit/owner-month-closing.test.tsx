import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OwnerMonthClosing } from '../../components/OwnerMonthClosing';
import { buildCommissionsSummary } from '../../utils/commissions';
import { ClientType, ServiceType, type Client, type Vale } from '../../types';

const december = Date.UTC(2026, 11, 10, 15, 0, 0);
const clients: Client[] = [{
  id: 'a', name: 'Carlos', barberName: 'Léo', serviceType: ServiceType.CUT,
  clientType: ClientType.RETURNING, serviceValue: 100, extraValue: 0,
  totalValue: 100, commissionValue: 50, timestamp: december, products: []
}];
const vales: Vale[] = [
  { id: 'v1', barberName: 'Léo', value: 10, description: 'Adiantamento', timestamp: december }
];

describe('cartão de fechamento mensal (fase 6)', () => {
  it('mostra saldo, fechar mês, exportar, vales e histórico pago/pendente', () => {
    const summary = buildCommissionsSummary(clients, vales, 50, '2026-12', 'America/Sao_Paulo');
    const html = renderToStaticMarkup(
      <OwnerMonthClosing
        barbershopId="shop-1"
        clients={clients}
        vales={vales}
        commissionRate={50}
        selectedMonth="2026-12"
        periodLabel="dezembro de 2026"
        summary={summary}
        financialTimezone="America/Sao_Paulo"
      />
    );
    expect(html).toContain('Fechamento de dezembro de 2026');
    expect(html).toContain('Mês aberto');
    expect(html).toContain('Fechar mês');
    expect(html).toContain('Exportar fechamento CSV');
    expect(html).toContain('Histórico de vales do mês');
    expect(html).toContain('Adiantamento');
    expect(html).toContain('Comissões pagas e pendentes');
    expect(html).toContain('Pendente');
  });
});
