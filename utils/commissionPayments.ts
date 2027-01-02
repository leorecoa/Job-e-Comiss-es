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
  professional: string;
  paid: number;
  pending: number;
  overpaid: number;
  status: 'unpaid' | 'partial' | 'paid';
  payments: CommissionPayment[];
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

const normalizeName = (name: string): string => name.trim().toLocaleLowerCase('pt-BR');

/**
 * Valor digitado em formato brasileiro: "1.234,56", "1234,56", "1234.56"
 * e "R$ 1.234,56" valem o mesmo número. Texto inválido devolve NaN.
 */
export const parseBrazilianAmount = (value: string): number => {
  const text = value.replace(/R\$/gi, '').replace(/\s/g, '');
  if (!text) return NaN;
  const normalized = text.includes(',')
    ? text.replace(/\./g, '').replace(',', '.')
    : text;
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return NaN;
  return Number(normalized);
};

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
  const matchedBarberIds = new Set<string>();
  const consumedPaymentIds = new Set<string>();
  // Linhas com barber_id têm prioridade: o mesmo pagamento nunca conta
  // na linha por id e de novo na linha legada por nome do profissional.
  const orderedRows = [...rows].sort((a, b) => (
    Number(b.id.startsWith('id:')) - Number(a.id.startsWith('id:'))
  ));
  orderedRows.forEach((row) => {
    const barberId = row.id.startsWith('id:') ? row.id.slice(3) : null;
    // Atendimento antigo sem barber_id entra pela chave de nome: o
    // pagamento do profissional com o mesmo nome conta nessa linha,
    // somente se ainda não foi consumido pela linha por id.
    const own = (barberId
      ? activeByBarber.get(barberId) ?? []
      : payments.filter((payment) => (
        payment.status === 'paid'
        && normalizeName(payment.barberName) === normalizeName(row.professional)
      ))).filter((payment) => !consumedPaymentIds.has(payment.id));
    own.forEach((payment) => {
      matchedBarberIds.add(payment.barberId);
      consumedPaymentIds.add(payment.id);
    });
    const paid = round2(own.reduce((sum, payment) => sum + payment.amountPaid, 0));
    const balance = round2(row.balance);
    summaries.set(row.id, {
      rowId: row.id,
      professional: row.professional,
      paid,
      pending: round2(Math.max(balance - paid, 0)),
      overpaid: round2(Math.max(paid - balance, 0)),
      status: paid <= 0 ? 'unpaid' : paid >= balance ? 'paid' : 'partial',
      payments: own
    });
  });

  // Pagamento sem linha de comissão no período (profissional sem
  // atendimento/vale no mês) entra nos totais de pago/pendente, no CSV
  // e no fechamento, em vez de sumir da conferência.
  activeByBarber.forEach((own, barberId) => {
    if (matchedBarberIds.has(barberId)) return;
    const paid = round2(own.reduce((sum, payment) => sum + payment.amountPaid, 0));
    summaries.set(`id:${barberId}`, {
      rowId: `id:${barberId}`,
      professional: own[0]?.barberName || 'Desconhecido',
      paid,
      pending: 0,
      overpaid: paid,
      status: paid > 0 ? 'paid' : 'unpaid',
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
