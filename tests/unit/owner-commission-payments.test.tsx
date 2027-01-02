import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OwnerCommissionPayments } from '../../components/OwnerCommissionPayments';
import type { CommissionRow } from '../../utils/commissions';
import type { CommissionPayment } from '../../types';
import { buildCommissionsCsv } from '../../utils/commissions';
import { commissionPaymentTotals, summarizeCommissionPayments } from '../../utils/commissionPayments';
import { buildMonthClosingCsv, buildMonthClosingSnapshot } from '../../utils/monthlyClosing';

const row: CommissionRow = {
  id: 'id:barber-1',
  period: '2026-12',
  professional: 'Leo Barber',
  services: 10,
  base: 1000,
  effectiveRate: 50,
  commission: 500,
  vales: 100,
  balance: 400
};

const payment: CommissionPayment = {
  id: 'payment-1',
  barberId: 'barber-1',
  barberName: 'Leo Barber',
  periodMonth: '2026-12',
  commissionAmount: 500,
  advancesAmount: 100,
  balanceAmount: 400,
  amountPaid: 250,
  paymentMethod: 'pix',
  paidAt: '2027-01-05T15:00:00.000Z',
  note: 'Primeira parte',
  status: 'paid'
};

const render = (status: 'loading' | 'remote' | 'unavailable', payments: CommissionPayment[]) => (
  renderToStaticMarkup(
    <OwnerCommissionPayments
      rows={[row]}
      payments={payments}
      status={status}
      periodMonth="2026-12"
      periodLabel="dezembro de 2026"
      onRegister={vi.fn(async () => payment)}
      onReverse={vi.fn(async () => payment)}
    />
  )
);

describe('painel de pagamento de comissão', () => {
  it('mostra calculado, vales, saldo, pago, pendente e formulário de registro', () => {
    const html = render('remote', [payment]);
    expect(html).toContain('Pagamento de comissão de dezembro de 2026');
    expect(html).toContain('comissão');
    expect(html).toContain('vales');
    expect(html).toContain('pago');
    expect(html).toContain('pendente');
    expect(html).toContain('Parcialmente pago');
    expect(html).toContain('Registrar pagamento');
    expect(html).toContain('Forma de pagamento');
    expect(html).toContain('Histórico de pagamentos do período');
    expect(html).toContain('Pix');
    expect(html).toContain('Estornar');
  });

  it('sem ativação no ambiente, sinaliza e não oferece lançamento', () => {
    const html = render('unavailable', []);
    expect(html).toContain('ainda não foi ativado neste ambiente');
    expect(html).not.toContain('Registrar pagamento');
  });

  it('estado de carregamento é explícito', () => {
    expect(render('loading', [])).toContain('Carregando pagamentos registrados');
  });

  it('CSV de comissões e de fechamento refletem pago e pendente', () => {
    const summary = {
      rows: [row],
      totals: {
        services: 10, base: 1000, effectiveRate: 50,
        commission: 500, vales: 100, balance: 400
      }
    };
    const commissionsCsv = buildCommissionsCsv(summary, 'dezembro de 2026', [payment]);
    expect(commissionsCsv).toContain('Pago (R$)');
    expect(commissionsCsv).toContain('250,00');
    expect(commissionsCsv).toContain('150,00');

    const snapshot = buildMonthClosingSnapshot(summary, [], '2026-12', undefined, [payment]);
    expect(snapshot.rows[0]).toMatchObject({ paid: 250, pending: 150 });
    expect(snapshot.totals).toMatchObject({ paid: 250, pending: 150 });
    const closingCsv = buildMonthClosingCsv(snapshot, 'dezembro de 2026', { valesAvailable: true });
    expect(closingCsv).toContain('Histórico de pagamentos de comissão do período');
    expect(closingCsv).toContain('Primeira parte');
  });

  it('pagamento não conta duas vezes em linha por id e linha legada por nome', () => {
    const legacyRow = { ...row, id: 'name:leo barber', balance: 100 };
    const summaries = summarizeCommissionPayments([legacyRow, row], [payment]);
    expect(summaries.get(row.id)?.paid).toBe(250);
    expect(summaries.get(legacyRow.id)?.paid).toBe(0);
    expect(commissionPaymentTotals(summaries).paid).toBe(250);
  });

  it('CSV filtrado não reintroduz profissional fora do filtro', () => {
    const other = { ...payment, id: 'payment-2', barberId: 'barber-2', barberName: 'Gabriel', amountPaid: 90 };
    const summary = { rows: [row], totals: { services: 10, base: 1000, effectiveRate: 50, commission: 500, vales: 100, balance: 400 } };
    const csv = buildCommissionsCsv(summary, 'dezembro de 2026', [payment, other], { onlySummaryRows: true });
    expect(csv).toContain('Leo Barber');
    expect(csv).not.toContain('Gabriel');
    expect(csv).not.toContain('90,00');
  });
});
