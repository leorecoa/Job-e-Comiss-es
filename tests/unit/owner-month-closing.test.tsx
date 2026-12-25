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

describe('cartão de fechamento mensal', () => {
  it('mostra saldo sem vales, fechar mês, exportar e histórico de fechamentos separando conferência de pagamento', () => {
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
    expect(html).toContain('Histórico de fechamentos');
    expect(html).toContain('Aberto');
    expect(html).toContain('Saldo sem desconto de vales');
    expect(html).toContain('o pagamento efetivo é registrado separadamente');
    expect(html).not.toContain('Paga (mês fechado)');
    expect(html).not.toContain('marca o mês como pago');
  });

  it('mês sem comissões continua fechável e mês antigo aberto tem ação no histórico', () => {
    const summary = buildCommissionsSummary(clients, vales, 50, '2027-01', 'America/Sao_Paulo');
    const html = renderToStaticMarkup(
      <OwnerMonthClosing
        barbershopId="shop-1"
        clients={clients}
        vales={vales}
        valesAvailable
        commissionRate={50}
        selectedMonth="2027-01"
        periodLabel="janeiro de 2027"
        summary={summary}
        financialTimezone="America/Sao_Paulo"
        onSelectMonth={() => undefined}
      />
    );
    expect(html).toContain('Sem comissões neste mês');
    expect(html).toContain('Fechar mês');
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>[\s\S]*?Fechar mês/);
    expect(html).toContain('2026-12');
    expect(html).toContain('Abrir para fechar');
  });

  it('com vales ativos, declara o desconto e separa o pagamento da conferência', () => {
    const summary = buildCommissionsSummary(clients, vales, 50, '2026-12', 'America/Sao_Paulo');
    const html = renderToStaticMarkup(
      <OwnerMonthClosing
        barbershopId="shop-1"
        clients={clients}
        vales={vales}
        valesAvailable
        commissionRate={50}
        selectedMonth="2026-12"
        periodLabel="dezembro de 2026"
        summary={summary}
        financialTimezone="America/Sao_Paulo"
      />
    );
    expect(html).toContain('Os vales registrados no mês são descontados deste saldo');
    expect(html).not.toContain('Saldo sem desconto de vales');
    expect(html).toContain('o pagamento efetivo é registrado separadamente');
  });
});
