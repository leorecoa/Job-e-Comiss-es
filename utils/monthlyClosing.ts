import type { Client, CommissionPayment, Vale } from '../types';
import {
  COMMISSION_PAYMENT_METHOD_LABELS,
  summarizeCommissionPayments
} from './commissionPayments';
import { neutralizeCsvFormula } from '../utils';
import { buildCommissionsSummary, type CommissionsSummary } from './commissions';
import { financialMonthKey } from './financialTimezone';
import type { MonthClosing } from '../services/automationRepository';

/**
 * Fechamento mensal por barbeiro.
 *
 * Fecha o mês com um retrato íntegro dos valores para conferência.
 * Mês fechado não significa comissão paga: o pagamento efetivo é
 * registrado à parte, por profissional e período. O retrato é
 * gravado no fechamento (banco com a migração 050, aparelho sem ela) e a
 * reabertura fica registrada — no banco, também na trilha de auditoria.
 */

export interface MonthClosingSnapshot {
  periodMonth: string;
  rows: Array<{
    professional: string;
    services: number;
    base: number;
    commission: number;
    vales: number;
    balance: number;
    paid: number;
    pending: number;
  }>;
  totals: {
    services: number;
    base: number;
    commission: number;
    vales: number;
    balance: number;
    paid: number;
    pending: number;
  };
  paymentsHistory: Array<{
    barberName: string;
    amountPaid: number;
    paymentMethod: string;
    paidAt: string;
    status: 'paid' | 'reversed';
    note: string | null;
  }>;
  valesHistory: Array<{
    barberName: string;
    value: number;
    description: string;
    timestamp: number;
  }>;
}

export const buildMonthClosingSnapshot = (
  summary: CommissionsSummary,
  vales: Vale[],
  periodMonth: string,
  financialTimezone?: string,
  payments: CommissionPayment[] = []
): MonthClosingSnapshot => {
  const paymentSummaries = summarizeCommissionPayments(summary.rows, payments);
  const rows = summary.rows.map((row) => ({
    professional: row.professional,
    services: row.services,
    base: row.base,
    commission: row.commission,
    vales: row.vales,
    balance: row.balance,
    paid: paymentSummaries.get(row.id)?.paid ?? 0,
    pending: paymentSummaries.get(row.id)?.pending ?? Math.max(row.balance, 0)
  }));
  return {
  periodMonth,
  rows,
  totals: {
    services: summary.totals.services,
    base: summary.totals.base,
    commission: summary.totals.commission,
    vales: summary.totals.vales,
    balance: summary.totals.balance,
    paid: rows.reduce((sum, row) => sum + row.paid, 0),
    pending: rows.reduce((sum, row) => sum + row.pending, 0)
  },
  paymentsHistory: payments
    .slice()
    .sort((a, b) => a.paidAt.localeCompare(b.paidAt))
    .map((payment) => ({
      barberName: payment.barberName,
      amountPaid: payment.amountPaid,
      paymentMethod: COMMISSION_PAYMENT_METHOD_LABELS[payment.paymentMethod],
      paidAt: payment.paidAt,
      status: payment.status,
      note: payment.note ?? null
    })),
  valesHistory: vales
    .filter((vale) => vale.timestamp && financialMonthKey(vale.timestamp, financialTimezone) === periodMonth)
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((vale) => ({
      barberName: vale.barberName,
      value: vale.value,
      description: vale.description,
      timestamp: vale.timestamp
    }))
  };
};

export const findMonthClosing = (
  closings: MonthClosing[],
  periodMonth: string
): MonthClosing | null => closings.find((closing) => closing.periodMonth === periodMonth) ?? null;

/** Mês fechado de verdade: tem fechamento e não foi reaberto depois. */
export const isMonthClosed = (closings: MonthClosing[], periodMonth: string): boolean => {
  const closing = findMonthClosing(closings, periodMonth);
  return Boolean(closing && !closing.reopenedAt);
};

export interface CommissionHistoryEntry {
  periodMonth: string;
  commission: number;
  vales: number;
  balance: number;
  status: 'paid' | 'pending';
}

/**
 * Histórico de fechamentos: mês fechado (status interno 'paid', nome
 * legado) significa conferido e aguardando pagamento; mês aberto segue
 * em aberto. Nenhum dos estados confirma pagamento de comissão.
 * Meses sem movimento não aparecem.
 */
export const buildCommissionHistory = (
  clients: Client[],
  vales: Vale[],
  commissionRate: number,
  closings: MonthClosing[],
  financialTimezone?: string
): CommissionHistoryEntry[] => {
  const months = new Set<string>();
  clients.forEach((client) => {
    if (client.timestamp) months.add(financialMonthKey(client.timestamp, financialTimezone));
  });
  vales.forEach((vale) => {
    if (vale.timestamp) months.add(financialMonthKey(vale.timestamp, financialTimezone));
  });
  closings.forEach((closing) => months.add(closing.periodMonth));

  return Array.from(months)
    .sort((a, b) => b.localeCompare(a))
    .map((periodMonth) => {
      const summary = buildCommissionsSummary(clients, vales, commissionRate, periodMonth, financialTimezone);
      return {
        periodMonth,
        commission: summary.totals.commission,
        vales: summary.totals.vales,
        balance: summary.totals.balance,
        status: isMonthClosed(closings, periodMonth) ? 'paid' as const : 'pending' as const
      };
    })
    .filter((entry) => entry.commission !== 0 || entry.vales !== 0 || entry.status === 'paid');
};

const csvCell = (value: string | number): string => {
  const text = neutralizeCsvFormula(String(value));
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const csvNumber = (value: number): string => value.toFixed(2).replace('.', ',');

/** CSV do fechamento: retrato por profissional + histórico de vales do mês. */
export const buildMonthClosingCsv = (
  snapshot: MonthClosingSnapshot,
  periodLabel: string,
  options: { valesAvailable?: boolean } = {}
): string => {
  const lines: string[] = [
    ['Fechamento mensal', periodLabel].map(csvCell).join(';'),
    ['Observação', options.valesAvailable
      ? 'Vales registrados descontados do saldo. Fechar o mês confere os valores; pago e pendente vêm do registro de pagamento de comissão.'
      : 'Vales ainda não ativados neste ambiente: o saldo não desconta adiantamentos. Fechar o mês confere os valores; pago e pendente vêm do registro de pagamento de comissão.'].map(csvCell).join(';'),
    ['Profissional', 'Atendimentos', 'Base (R$)', 'Comissão (R$)', 'Vales (R$)', 'Saldo (R$)', 'Pago (R$)', 'Pendente (R$)'].map(csvCell).join(';'),
    ...snapshot.rows.map((row) => [
      row.professional, row.services, csvNumber(row.base),
      csvNumber(row.commission), csvNumber(row.vales), csvNumber(row.balance),
      csvNumber(row.paid), csvNumber(row.pending)
    ].map(csvCell).join(';')),
    ['Total', snapshot.totals.services, csvNumber(snapshot.totals.base),
      csvNumber(snapshot.totals.commission), csvNumber(snapshot.totals.vales),
      csvNumber(snapshot.totals.balance), csvNumber(snapshot.totals.paid),
      csvNumber(snapshot.totals.pending)].map(csvCell).join(';'),
    '',
    ['Histórico de pagamentos de comissão do período'].map(csvCell).join(';'),
    ['Data', 'Profissional', 'Valor pago (R$)', 'Forma', 'Situação', 'Observação'].map(csvCell).join(';'),
    ...snapshot.paymentsHistory.map((payment) => [
      new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(payment.paidAt)),
      payment.barberName, csvNumber(payment.amountPaid), payment.paymentMethod,
      payment.status === 'paid' ? 'Pago' : 'Estornado', payment.note ?? ''
    ].map(csvCell).join(';')),
    '',
    ['Histórico de vales do mês'].map(csvCell).join(';'),
    ['Data', 'Profissional', 'Valor (R$)', 'Descrição'].map(csvCell).join(';'),
    ...snapshot.valesHistory.map((vale) => [
      new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(vale.timestamp)),
      vale.barberName, csvNumber(vale.value), vale.description
    ].map(csvCell).join(';'))
  ];
  return `\uFEFF${lines.join('\n')}\n`;
};

export const downloadMonthClosingCsv = (
  snapshot: MonthClosingSnapshot,
  periodLabel: string,
  options: { valesAvailable?: boolean } = {}
): void => {
  const blob = new Blob([buildMonthClosingCsv(snapshot, periodLabel, options)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `fechamento-${snapshot.periodMonth}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
