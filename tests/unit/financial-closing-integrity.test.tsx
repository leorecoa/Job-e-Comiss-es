import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildCsvContent } from '../../utils';
import { buildCommissionsCsv, buildCommissionsSummary } from '../../utils/commissions';
import { parseBrazilianAmount } from '../../utils/commissionPayments';
import {
  buildCommissionHistory,
  buildMonthClosingCsv,
  buildMonthClosingSnapshot,
  parseStoredMonthClosingSnapshot
} from '../../utils/monthlyClosing';
import {
  financialDateKey,
  financialTimestampForDate
} from '../../utils/financialTimezone';
import { OwnerCommissions } from '../../components/OwnerCommissions';
import { ClientType, ServiceType, type Client, type CommissionPayment, type Vale } from '../../types';
import type { MonthClosing } from '../../services/monthClosingRepository';

const december = Date.UTC(2026, 11, 10, 15, 0, 0);
const clients: Client[] = [{
  id: 'a', barberId: 'barber-1', name: 'Carlos', barberName: 'Léo',
  serviceType: ServiceType.CUT, clientType: ClientType.RETURNING,
  serviceValue: 100, extraValue: 0, totalValue: 100,
  commissionValue: 50, timestamp: december, products: []
}];
const vales: Vale[] = [
  { id: 'v1', barberId: 'barber-1', barberName: 'Léo', value: 10, description: 'Adiantamento', timestamp: december }
];
const payment: CommissionPayment = {
  id: 'p1', barberId: 'barber-2', barbershopId: 'shop-1', barberName: 'Gabriel',
  periodMonth: '2026-12', commissionAmount: 0, advancesAmount: 0, balanceAmount: 0,
  amountPaid: 30, paymentMethod: 'pix', paidAt: '2026-12-20T15:00:00.000Z',
  note: null, status: 'paid', createdBy: 'owner-1', reversedAt: null, reversalReason: null
};

describe('retrato do fechamento', () => {
  it('pagamento sem linha entra no retrato, nos totais e no CSV de comissões', () => {
    const summary = buildCommissionsSummary(clients, vales, 50, '2026-12', 'America/Sao_Paulo');
    const snapshot = buildMonthClosingSnapshot(summary, vales, '2026-12', 'America/Sao_Paulo', [payment]);
    expect(snapshot.rows).toContainEqual(expect.objectContaining({
      professional: 'Gabriel', paid: 30, pending: 0
    }));
    expect(snapshot.totals.paid).toBe(30);
    const csv = buildCommissionsCsv(summary, 'dezembro de 2026', [payment]);
    expect(csv).toContain('Gabriel');
    expect(csv).toContain('30,00');
  });

  it('histórico de mês fechado usa os totais gravados, não os dados atuais', () => {
    const summary = buildCommissionsSummary(clients, vales, 50, '2026-12', 'America/Sao_Paulo');
    const snapshot = buildMonthClosingSnapshot(summary, vales, '2026-12', 'America/Sao_Paulo');
    const closing: MonthClosing = {
      periodMonth: '2026-12',
      totals: { ...snapshot } as unknown as Record<string, unknown>,
      closedAt: '2027-01-02T15:00:00.000Z',
      reopenedAt: null
    };
    const changedClients = [{ ...clients[0], commissionValue: 999 }];
    const history = buildCommissionHistory(
      changedClients, [], 50, [closing], 'America/Sao_Paulo'
    );
    expect(history[0]).toMatchObject({ commission: 50, vales: 10, balance: 40, status: 'closed-awaiting', paid: 0, pending: 40 });
    expect(parseStoredMonthClosingSnapshot(closing.totals, '2026-12')?.totals.balance).toBe(40);
    expect(parseStoredMonthClosingSnapshot({ totals: { balance: 'x' }, rows: [] }, '2026-12')).toBeNull();
  });

  it('CSV do fechamento formata datas no fuso financeiro', () => {
    const summary = buildCommissionsSummary(clients, vales, 50, '2026-12', 'America/Sao_Paulo');
    const snapshot = buildMonthClosingSnapshot(summary, vales, '2026-12', 'America/Sao_Paulo', [{
      ...payment, barberId: 'barber-1', barberName: 'Léo',
      paidAt: '2027-01-01T02:30:00.000Z'
    }]);
    const csv = buildMonthClosingCsv(snapshot, 'dezembro de 2026', {
      valesAvailable: true,
      financialTimezone: 'America/Sao_Paulo'
    });
    expect(csv).toContain('31/12/2026;Léo');
  });
});

describe('fuso financeiro e valores', () => {
  it('instante do vale cai no dia selecionado no fuso financeiro', () => {
    const timestamp = financialTimestampForDate(
      '2026-12-31', { hours: 23, minutes: 30 }, 'America/Sao_Paulo'
    );
    expect(financialDateKey(timestamp, 'America/Sao_Paulo')).toBe('2026-12-31');
    expect(new Date(timestamp).toISOString()).toBe('2027-01-01T02:30:00.000Z');
  });

  it('parseAmount aceita milhar brasileiro', () => {
    expect(parseBrazilianAmount('1.234,56')).toBe(1234.56);
    expect(parseBrazilianAmount('R$ 1.234,56')).toBe(1234.56);
    expect(parseBrazilianAmount('1234.56')).toBe(1234.56);
    expect(parseBrazilianAmount('abc')).toBeNaN();
  });

  it('CSV do período intercala por data, avisa vales e traz totais', () => {
    const csv = buildCsvContent(
      [{ ...clients[0], timestamp: december + 3600000 }],
      [{ ...vales[0], timestamp: december }],
      'America/Sao_Paulo',
      { valesAvailable: false }
    );
    expect(csv).toContain('Vales ainda não ativados');
    expect(csv.indexOf('DESPESA')).toBeLessThan(csv.indexOf('RECEITA'));
    expect(csv).toContain('Total de receitas');
    expect(csv).toContain('Saldo (receitas menos vales)');
    expect(csv).toContain('90,00');
  });
});

describe('relatórios sem zero de carga', () => {
  it('comissões em carregamento não mostra mês vazio nem exporta', () => {
    const html = renderToStaticMarkup(
      <OwnerCommissions
        clients={[]}
        vales={[]}
        commissionRate={50}
        selectedMonth="2026-12"
        onMonthChange={() => undefined}
        financialTimezone="America/Sao_Paulo"
        clientsStatus="loading"
        valesStatus="loading"
        onBack={() => undefined}
      />
    );
    expect(html).toContain('Carregando comissões do período');
    expect(html).not.toContain('Nenhuma comissão neste período');
    expect(html).toContain('Carregando vales do período');
    expect(html).not.toContain('adiantamentos ainda não foram ativados');
  });

  it('rodapé da tabela traz totais de pago e pendente', () => {
    const html = renderToStaticMarkup(
      <OwnerCommissions
        clients={clients}
        vales={vales}
        valesAvailable
        commissionRate={50}
        selectedMonth="2026-12"
        onMonthChange={() => undefined}
        financialTimezone="America/Sao_Paulo"
        clientsStatus="ready"
        valesStatus="remote"
        onBack={() => undefined}
      />
    );
    const footer = html.slice(html.indexOf('<tfoot>'));
    expect(footer).toContain('Total');
    expect(footer).toContain('R$');
    expect((footer.match(/ui-table-number/g) ?? []).length).toBeGreaterThanOrEqual(8);
  });
});
