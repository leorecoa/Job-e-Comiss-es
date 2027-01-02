import type { Client, CommissionPayment, Vale } from '../types';
import { commissionPaymentTotals, summarizeCommissionPayments } from './commissionPayments';
import { calculateClientCommission, getFinancialBarberKey, neutralizeCsvFormula } from '../utils';
import { financialMonthKey } from './financialTimezone';

/**
 * Linhas da tabela de Comissões (redesign, etapa 5d) a partir dos dados já
 * carregados no cliente. A comissão de cada atendimento usa a lógica
 * central existente (`calculateClientCommission`); o percentual exibido é
 * o efetivo do período (comissão ÷ base), porque taxas salvas podem variar
 * por atendimento. Nada aqui confirma pagamento de repasse.
 */

export interface CommissionRow {
  id: string;
  period: string;
  professional: string;
  services: number;
  base: number;
  effectiveRate: number | null;
  commission: number;
  vales: number;
  balance: number;
}

export interface CommissionsSummary {
  rows: CommissionRow[];
  totals: Omit<CommissionRow, 'id' | 'period' | 'professional' | 'effectiveRate'> & {
    effectiveRate: number | null;
  };
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

const commissionBase = (client: Client): number => (
  client.serviceValue !== undefined
    ? client.serviceValue + (client.extraValue || 0)
    : client.totalValue
);

export const buildCommissionsSummary = (
  clients: Client[],
  vales: Vale[],
  commissionRate: number,
  periodMonth: string,
  financialTimezone?: string
): CommissionsSummary => {
  const byProfessional = new Map<string, CommissionRow>();
  const rowFor = (key: string, name: string): CommissionRow => {
    const existing = byProfessional.get(key);
    if (existing) return existing;
    const row: CommissionRow = {
      id: key, period: periodMonth, professional: name || 'Desconhecido',
      services: 0, base: 0, effectiveRate: null, commission: 0, vales: 0, balance: 0
    };
    byProfessional.set(key, row);
    return row;
  };

  clients
    .filter((client) => client.timestamp && financialMonthKey(client.timestamp, financialTimezone) === periodMonth)
    .forEach((client) => {
      const row = rowFor(getFinancialBarberKey(client), client.barberName);
      row.services += 1;
      row.base += commissionBase(client);
      row.commission += calculateClientCommission(client, commissionRate);
    });

  vales
    .filter((vale) => vale.timestamp && financialMonthKey(vale.timestamp, financialTimezone) === periodMonth)
    .forEach((vale) => {
      rowFor(getFinancialBarberKey(vale), vale.barberName).vales += vale.value;
    });

  const rows = Array.from(byProfessional.values())
    .map((row) => ({
      ...row,
      base: round2(row.base),
      commission: round2(row.commission),
      vales: round2(row.vales),
      balance: round2(round2(row.commission) - round2(row.vales)),
      effectiveRate: row.base > 0 ? (row.commission / row.base) * 100 : null
    }))
    .sort((a, b) => b.commission - a.commission || a.professional.localeCompare(b.professional, 'pt-BR'));

  const totals = rows.reduce(
    (acc, row) => ({
      services: acc.services + row.services,
      base: acc.base + row.base,
      commission: acc.commission + row.commission,
      vales: acc.vales + row.vales,
      balance: acc.balance + row.balance,
      effectiveRate: null as number | null
    }),
    { services: 0, base: 0, commission: 0, vales: 0, balance: 0, effectiveRate: null as number | null }
  );
  totals.base = round2(totals.base); totals.commission = round2(totals.commission); totals.vales = round2(totals.vales); totals.balance = round2(totals.balance);
  totals.effectiveRate = totals.base > 0 ? (totals.commission / totals.base) * 100 : null;

  return { rows, totals };
};

const csvCell = (value: string | number): string => {
  const text = neutralizeCsvFormula(String(value));
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const csvNumber = (value: number): string => value.toFixed(2).replace('.', ',');

export const buildCommissionsCsv = (
  summary: CommissionsSummary,
  periodLabel: string,
  payments: CommissionPayment[] = [],
  options: { valesAvailable?: boolean; paymentsAvailable?: boolean; onlySummaryRows?: boolean } = {}
): string => {
  const paymentSummaries = summarizeCommissionPayments(summary.rows, payments);
  const header = ['Período', 'Profissional', 'Atendimentos', 'Base (R$)', 'Percentual efetivo (%)', 'Comissão calculada (R$)', 'Vales (R$)', 'Saldo (R$)', 'Pago (R$)', 'Pendente (R$)'];
  const lines = summary.rows.map((row) => [
    periodLabel,
    row.professional,
    row.services,
    csvNumber(row.base),
    row.effectiveRate === null ? '' : csvNumber(row.effectiveRate),
    csvNumber(row.commission),
    csvNumber(row.vales),
    csvNumber(row.balance),
    csvNumber(paymentSummaries.get(row.id)?.paid ?? 0),
    csvNumber(paymentSummaries.get(row.id)?.pending ?? Math.max(row.balance, 0))
  ].map(csvCell).join(';'));
  // Pagamento sem linha de comissão entra como linha e nos totais.
  const rowIds = new Set(summary.rows.map((row) => row.id));
  Array.from(paymentSummaries.values())
    .filter((entry) => !options.onlySummaryRows && !rowIds.has(entry.rowId))
    .forEach((entry) => {
      lines.push([
        periodLabel, entry.professional, 0, csvNumber(0), '', csvNumber(0),
        csvNumber(0), csvNumber(0), csvNumber(entry.paid), csvNumber(entry.pending)
      ].map(csvCell).join(';'));
    });
  const totalsMap = options.onlySummaryRows
    ? new Map(Array.from(paymentSummaries.entries()).filter(([rowId]) => rowIds.has(rowId)))
    : paymentSummaries;
  const { paid: totalPaid, pending: totalPending } = commissionPaymentTotals(totalsMap);
  const total = [
    periodLabel,
    'Total',
    summary.totals.services,
    csvNumber(summary.totals.base),
    summary.totals.effectiveRate === null ? '' : csvNumber(summary.totals.effectiveRate),
    csvNumber(summary.totals.commission),
    csvNumber(summary.totals.vales),
    csvNumber(summary.totals.balance),
    csvNumber(totalPaid),
    csvNumber(totalPending)
  ].map(csvCell).join(';');
  const warnings: string[] = [];
  if (options.valesAvailable === false) {
    warnings.push('Observação;Vales ainda não ativados neste ambiente: o saldo não desconta adiantamentos.');
  }
  if (options.paymentsAvailable === false) {
    warnings.push('Observação;Registro de pagamento de comissão não ativado neste ambiente: pago e pendente não refletem pagamentos feitos fora do sistema.');
  }
  return `\uFEFF${[...warnings, header.map(csvCell).join(';'), ...lines, total].join('\n')}\n`;
};

export const downloadCommissionsCsv = (
  summary: CommissionsSummary,
  periodMonth: string,
  periodLabel: string,
  payments: CommissionPayment[] = [],
  options: { valesAvailable?: boolean; paymentsAvailable?: boolean; onlySummaryRows?: boolean } = {}
): void => {
  const blob = new Blob([buildCommissionsCsv(summary, periodLabel, payments, options)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `comissoes-${periodMonth}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
