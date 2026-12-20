import type { CommissionPayment, CommissionPaymentMethod } from '../types';
import type { CommissionRow } from './commissions';

/**
 * Pago × pendente por profissional a partir dos registros de pagamento
 * efetivo. Só pagamentos com status 'paid' contam; estornados ficam no
 * histórico, fora da soma. Pendente nunca fica negativo na tela: se o
 * saldo recalculado cair abaixo do já pago, o excedente aparece como
 * pago acima do saldo para conferência, sem esconder o registro.
 */

export const COMMISSION_PAYMENT_METHOD_LABELS: Record<CommissionPaymentMethod, string> = {
  pix: 'Pix',
  cash: 'Dinheiro',
  bank_transfer: 'Transferência',
  card: 'Cartão',
  other: 'Outro'
};

export interface CommissionPaymentSummary {
  /** Chave da linha de comissões: `id:<barberId>`. */
  rowId: string;
  paid: number;
  pending: number;
  overpaid: number;
  status: 'unpaid' | 'partial' | 'paid';
  payments: CommissionPayment[];
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

export const summarizeCommissionPayments = (
  rows: CommissionRow[],
  payments: CommissionPayment[]
): Map<string, CommissionPaymentSummary> => {
  const activeByBarber = new Map<string, CommissionPayment[]>();
  payments
    .filter((payment) => payment.status === 'paid')
    .forEach((payment) => {
      const list = activeByBarber.get(payment.barberId) ?? [];
      list.push(payment);
      activeByBarber.set(payment.barberId, list);
    });

  const summaries = new Map<string, CommissionPaymentSummary>();
  rows.forEach((row) => {
    const barberId = row.id.startsWith('id:') ? row.id.slice(3) : null;
    const own = barberId ? activeByBarber.get(barberId) ?? [] : [];
    const paid = round2(own.reduce((sum, payment) => sum + payment.amountPaid, 0));
    const balance = round2(row.balance);
    summaries.set(row.id, {
      rowId: row.id,
      paid,
      pending: round2(Math.max(balance - paid, 0)),
      overpaid: round2(Math.max(paid - balance, 0)),
      status: paid <= 0 ? 'unpaid' : paid >= balance && balance > 0 ? 'paid' : 'partial',
      payments: own
    });
  });
  return summaries;
};

export const commissionPaymentTotals = (
  summaries: Map<string, CommissionPaymentSummary>
): { paid: number; pending: number } => {
  let paid = 0;
  let pending = 0;
  summaries.forEach((summary) => {
    paid += summary.paid;
    pending += summary.pending;
  });
  return { paid: round2(paid), pending: round2(pending) };
};
