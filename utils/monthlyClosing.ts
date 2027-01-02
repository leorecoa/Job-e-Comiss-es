import type { Client, CommissionPayment, Vale } from '../types';
import {
  COMMISSION_PAYMENT_METHOD_LABELS,
  summarizeCommissionPayments
} from './commissionPayments';
import { neutralizeCsvFormula } from '../utils';
import { buildCommissionsSummary, type CommissionsSummary } from './commissions';
import { financialMonthKey, formatFinancialDate } from './financialTimezone';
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
  const rowIds = new Set(summary.rows.map((row) => row.id));
  const rows = [
    ...summary.rows.map((row) => ({
      professional: row.professional,
      services: row.services,
      base: row.base,
      commission: row.commission,
      vales: row.vales,
      balance: row.balance,
      paid: paymentSummaries.get(row.id)?.paid ?? 0,
      pending: paymentSummaries.get(row.id)?.pending ?? Math.max(row.balance, 0)
    })),
    // Pagamento sem linha de comissão no mês entra no retrato.
    ...Array.from(paymentSummaries.values())
      .filter((entry) => !rowIds.has(entry.rowId))
      .map((entry) => ({
        professional: entry.professional,
        services: 0, base: 0, commission: 0, vales: 0, balance: 0,
        paid: entry.paid, pending: entry.pending
      }))
  ];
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

const finiteNumber = (value: unknown): number | null => (
  typeof value === 'number' && Number.isFinite(value) ? value : null
);

/**
 * Retrato gravado no fechamento. Mês fechado exibe e exporta estes
 * valores, mesmo que atendimentos/vales/pagamentos mudem depois;
 * retrato fora da forma esperada devolve null e a tela avisa.
 */
export const parseStoredMonthClosingSnapshot = (
  totals: Record<string, unknown> | null | undefined,
  periodMonth: string
): MonthClosingSnapshot | null => {
  if (!totals || typeof totals !== 'object') return null;
  const rawTotals = totals.totals as Record<string, unknown> | undefined;
  if (!rawTotals || !Array.isArray(totals.rows)) return null;
  const total = (key: string) => finiteNumber(rawTotals[key]);
  const services = total('services'); const base = total('base');
  const commission = total('commission'); const valesTotal = total('vales');
  const balance = total('balance'); const paid = total('paid');
  const pending = total('pending');
  if ([services, base, commission, valesTotal, balance, paid, pending].some((v) => v === null)) {
    return null;
  }
  const rows: MonthClosingSnapshot['rows'] = [];
  for (const rawRow of totals.rows as Array<Record<string, unknown>>) {
    const row = {
      professional: typeof rawRow.professional === 'string' ? rawRow.professional : '',
      services: finiteNumber(rawRow.services), base: finiteNumber(rawRow.base),
      commission: finiteNumber(rawRow.commission), vales: finiteNumber(rawRow.vales),
      balance: finiteNumber(rawRow.balance), paid: finiteNumber(rawRow.paid),
      pending: finiteNumber(rawRow.pending)
    };
    if (!row.professional || Object.values(row).some((v) => v === null)) return null;
    rows.push(row as MonthClosingSnapshot['rows'][number]);
  }
  const paymentsHistory = Array.isArray(totals.paymentsHistory)
    ? (totals.paymentsHistory as MonthClosingSnapshot['paymentsHistory'])
    : [];
  const valesHistory = Array.isArray(totals.valesHistory)
    ? (totals.valesHistory as MonthClosingSnapshot['valesHistory'])
    : [];
  return {
    periodMonth,
    rows,
    totals: {
      services: services!, base: base!, commission: commission!,
      vales: valesTotal!, balance: balance!, paid: paid!, pending: pending!
    },
    paymentsHistory,
    valesHistory
  };
};

export interface MonthClosingDivergence {
  /** Rótulos dos totais que diferem entre o retrato e os valores atuais. */
  fields: string[];
  /** Linhas por profissional diferem, mesmo com totais iguais. */
  rowsDiffer: boolean;
}

const DIVERGENCE_FIELDS: Array<{
  key: keyof MonthClosingSnapshot['totals'];
  label: string;
}> = [
  { key: 'services', label: 'atendimentos' },
  { key: 'base', label: 'base' },
  { key: 'commission', label: 'comissão' },
  { key: 'vales', label: 'vales' },
  { key: 'balance', label: 'saldo' },
  { key: 'paid', label: 'pago' },
  { key: 'pending', label: 'pendente' }
];

/** Diferença abaixo de meio centavo é arredondamento, não divergência. */
const differs = (stored: number, live: number): boolean => (
  Math.round(stored * 100) !== Math.round(live * 100)
);

/**
 * Divergência entre o retrato gravado no fechamento e os valores atuais
 * do mesmo mês (atendimento, vale ou pagamento lançado/alterado depois
 * de fechar). Só detecta para avisar: nunca reescreve o retrato, que
 * continua valendo para exibição e exportação até reabrir e fechar de
 * novo. Devolve null quando retrato e valores atuais conferem.
 */
export const monthClosingDivergence = (
  stored: MonthClosingSnapshot,
  live: MonthClosingSnapshot
): MonthClosingDivergence | null => {
  const fields = DIVERGENCE_FIELDS
    .filter(({ key }) => differs(stored.totals[key], live.totals[key]))
    .map(({ label }) => label);
  const liveRows = new Map(live.rows.map((row) => [row.professional, row]));
  const rowsDiffer = stored.rows.length !== live.rows.length
    || stored.rows.some((row) => {
      const current = liveRows.get(row.professional);
      return !current || DIVERGENCE_FIELDS.some(
        ({ key }) => differs(row[key], current[key])
      );
    });
  return fields.length > 0 || rowsDiffer ? { fields, rowsDiffer } : null;
};

/** Mês fechado de verdade: tem fechamento e não foi reaberto depois. */
export const isMonthClosed = (closings: MonthClosing[], periodMonth: string): boolean => {
  const closing = findMonthClosing(closings, periodMonth);
  return Boolean(closing && !closing.reopenedAt);
};

export type CommissionHistoryStatus =
  | 'open'
  | 'closed-awaiting'
  | 'closed-partial'
  | 'closed-paid';

export interface CommissionHistoryEntry {
  periodMonth: string;
  commission: number;
  vales: number;
  balance: number;
  /** Pago atual (ao vivo), não o pago gravado no retrato do fechamento. */
  paid: number;
  /** Pendente atual: saldo menos pago atual, nunca negativo. */
  pending: number;
  status: CommissionHistoryStatus;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Histórico de fechamentos: fechar confere os valores, não paga. O
 * estado distingue mês aberto, fechado aguardando pagamento, fechado
 * parcialmente pago e fechado pago, sempre pelo pago atual dos
 * registros de pagamento do período — pagamento lançado depois do
 * fechamento muda o estado sem reescrever o retrato gravado. Sem
 * registros de pagamento carregados para o mês, vale o pago/pendente
 * do próprio retrato. Meses sem movimento não aparecem.
 */
export const buildCommissionHistory = (
  clients: Client[],
  vales: Vale[],
  commissionRate: number,
  closings: MonthClosing[],
  financialTimezone?: string,
  payments: CommissionPayment[] = []
): CommissionHistoryEntry[] => {
  const months = new Set<string>();
  clients.forEach((client) => {
    if (client.timestamp) months.add(financialMonthKey(client.timestamp, financialTimezone));
  });
  vales.forEach((vale) => {
    if (vale.timestamp) months.add(financialMonthKey(vale.timestamp, financialTimezone));
  });
  closings.forEach((closing) => months.add(closing.periodMonth));
  payments.forEach((payment) => months.add(payment.periodMonth));

  return Array.from(months)
    .sort((a, b) => b.localeCompare(a))
    .map((periodMonth) => {
      const closed = isMonthClosed(closings, periodMonth);
      const stored = closed
        ? parseStoredMonthClosingSnapshot(findMonthClosing(closings, periodMonth)?.totals, periodMonth)
        : null;
      const summary = buildCommissionsSummary(clients, vales, commissionRate, periodMonth, financialTimezone);
      const commission = stored ? stored.totals.commission : summary.totals.commission;
      const valesTotal = stored ? stored.totals.vales : summary.totals.vales;
      const balance = stored ? stored.totals.balance : summary.totals.balance;
      const periodPayments = payments.filter((payment) => payment.periodMonth === periodMonth);
      const paid = periodPayments.length > 0
        ? round2(periodPayments
          .filter((payment) => payment.status === 'paid')
          .reduce((sum, payment) => sum + payment.amountPaid, 0))
        : round2(stored?.totals.paid ?? 0);
      const pending = periodPayments.length > 0 || !stored
        ? round2(Math.max(balance - paid, 0))
        : round2(Math.max(stored.totals.pending, 0));
      const status: CommissionHistoryStatus = !closed
        ? 'open'
        : balance > 0 && pending <= 0 && paid > 0
          ? 'closed-paid'
          : paid > 0
            ? 'closed-partial'
            : 'closed-awaiting';
      return { periodMonth, commission, vales: valesTotal, balance, paid, pending, status };
    })
    .filter((entry) => entry.commission !== 0 || entry.vales !== 0 || entry.paid !== 0 || entry.status !== 'open');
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
  options: {
    valesAvailable?: boolean;
    financialTimezone?: string;
    /** Pago/pendente atuais, quando o retrato exportado é o gravado no fechamento. */
    livePaidPending?: { paid: number; pending: number };
  } = {}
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
    ...(options.livePaidPending ? [
      '',
      ['Pago e pendente atuais (depois do fechamento)'].map(csvCell).join(';'),
      ['Pago atual (R$)', csvNumber(options.livePaidPending.paid)].map(csvCell).join(';'),
      ['Pendente atual (R$)', csvNumber(options.livePaidPending.pending)].map(csvCell).join(';'),
      ['Observação', 'O retrato acima é o gravado no fechamento; pago e pendente atuais vêm dos registros de pagamento de hoje e não reescrevem o retrato.'].map(csvCell).join(';')
    ] : []),
    '',
    ['Histórico de pagamentos de comissão do período'].map(csvCell).join(';'),
    ['Data', 'Profissional', 'Valor pago (R$)', 'Forma', 'Situação', 'Observação'].map(csvCell).join(';'),
    ...snapshot.paymentsHistory.map((payment) => [
      formatFinancialDate(Date.parse(payment.paidAt), options.financialTimezone),
      payment.barberName, csvNumber(payment.amountPaid), payment.paymentMethod,
      payment.status === 'paid' ? 'Pago' : 'Estornado', payment.note ?? ''
    ].map(csvCell).join(';')),
    '',
    ['Histórico de vales do mês'].map(csvCell).join(';'),
    ['Data', 'Profissional', 'Valor (R$)', 'Descrição'].map(csvCell).join(';'),
    ...snapshot.valesHistory.map((vale) => [
      formatFinancialDate(vale.timestamp, options.financialTimezone),
      vale.barberName, csvNumber(vale.value), vale.description
    ].map(csvCell).join(';'))
  ];
  return `\uFEFF${lines.join('\n')}\n`;
};

export const downloadMonthClosingCsv = (
  snapshot: MonthClosingSnapshot,
  periodLabel: string,
  options: {
    valesAvailable?: boolean;
    financialTimezone?: string;
    livePaidPending?: { paid: number; pending: number };
  } = {}
): void => {
  const blob = new Blob([buildMonthClosingCsv(snapshot, periodLabel, options)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `fechamento-${snapshot.periodMonth}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
