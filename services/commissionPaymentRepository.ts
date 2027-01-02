import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { fetchAllPages } from './paginatedRead';
import type { CommissionPayment, CommissionPaymentMethod } from '../types';
import { SUBSCRIPTION_WRITE_PAUSED_MESSAGE } from '../utils/subscription';

/**
 * Pagamento efetivo de comissão persistido no banco (migração 052;
 * saldo recalculado no banco a partir da migração 053).
 *
 * No ambiente online, registrar e estornar passam pelas funções
 * dedicadas do banco, que derivam barbearia e autor da sessão, aplicam
 * idempotência e bloqueiam soma de pagamentos acima do saldo do
 * período. Os valores de comissão, vales e saldo enviados pelo cliente
 * são apenas compatibilidade de assinatura: quem define o teto e o
 * retrato é o banco, somando os registros oficiais. Erro remoto nunca
 * vira sucesso e nada é gravado só no aparelho; quando a resposta se
 * perde, o resultado é tratado como desconhecido — nunca se afirma que
 * nada foi gravado. Enquanto a migração 052 não for aplicada no
 * ambiente, a leitura falha e o estado é indisponível — a interface
 * sinaliza que o registro ainda não foi ativado, sem quebrar o
 * restante do painel.
 */

export interface CommissionPaymentRow {
  id: string;
  barbershop_id: string;
  barber_id: string;
  barber_name: string;
  period_month: string;
  commission_amount: number | string;
  advances_amount: number | string;
  balance_amount: number | string;
  amount_paid: number | string;
  payment_method: CommissionPaymentMethod;
  paid_at: string;
  note: string | null;
  status: 'paid' | 'reversed';
  created_by: string;
  reversed_at: string | null;
  reversal_reason: string | null;
  idempotency_key?: string;
}

interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

interface CommissionPaymentQuery {
  eq: (column: string, value: string) => CommissionPaymentQuery;
  order: (column: string, options: { ascending: boolean }) => CommissionPaymentQuery;
  range: (from: number, to: number) => Promise<QueryResult>;
}

export interface CommissionPaymentClient {
  from: (table: string) => {
    select: (columns: string) => CommissionPaymentQuery;
  };
  rpc: (name: string, args: Record<string, unknown>) => Promise<QueryResult>;
}

const PAYMENT_COLUMNS = [
  'id', 'barbershop_id', 'barber_id', 'barber_name', 'period_month',
  'commission_amount', 'advances_amount', 'balance_amount', 'amount_paid',
  'payment_method', 'paid_at', 'note', 'status', 'created_by',
  'reversed_at', 'reversal_reason', 'idempotency_key'
].join(',');

export const mapCommissionPaymentRow = (row: CommissionPaymentRow): CommissionPayment => ({
  id: row.id,
  barberId: row.barber_id,
  barbershopId: row.barbershop_id,
  barberName: row.barber_name,
  periodMonth: row.period_month,
  commissionAmount: Number(row.commission_amount),
  advancesAmount: Number(row.advances_amount),
  balanceAmount: Number(row.balance_amount),
  amountPaid: Number(row.amount_paid),
  paymentMethod: row.payment_method,
  paidAt: row.paid_at,
  note: row.note,
  status: row.status,
  createdBy: row.created_by,
  reversedAt: row.reversed_at,
  reversalReason: row.reversal_reason,
  idempotencyKey: row.idempotency_key
});

const resolveClient = (
  client?: CommissionPaymentClient | null
): CommissionPaymentClient | null => {
  if (client) return client;
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) return null;
  return supabase as unknown as CommissionPaymentClient;
};

const ERROR_MESSAGES: Record<string, string> = {
  COMMISSION_PAYMENT_UNAUTHENTICATED: 'Sua sessão expirou. Entre novamente para registrar o pagamento.',
  COMMISSION_PAYMENT_FORBIDDEN: 'Apenas o dono da barbearia pode registrar ou estornar pagamentos de comissão.',
  COMMISSION_PAYMENT_INVALID_PERIOD: 'Informe um período válido para o pagamento.',
  COMMISSION_PAYMENT_INVALID_AMOUNT: 'Informe um valor de pagamento maior que zero, dentro do saldo do período.',
  COMMISSION_PAYMENT_INVALID_METHOD: 'Selecione uma forma de pagamento válida.',
  COMMISSION_PAYMENT_INVALID_DATE: 'Informe uma data válida para o pagamento.',
  COMMISSION_PAYMENT_INVALID_NOTE: 'A observação deve ter até 200 caracteres.',
  COMMISSION_PAYMENT_BARBER_NOT_FOUND: 'Profissional não encontrado nesta barbearia.',
  COMMISSION_PAYMENT_EXCEEDS_BALANCE: 'Este período já foi pago até o saldo. Estorne o registro anterior antes de lançar outro pagamento.',
  COMMISSION_PAYMENT_NOT_FOUND: 'Pagamento não encontrado nesta barbearia.',
  COMMISSION_PAYMENT_INVALID_IDEMPOTENCY_KEY: 'Não foi possível identificar esta tentativa de pagamento. Recarregue a tela e tente novamente.',
  COMMISSION_PAYMENT_IDEMPOTENCY_CONFLICT: 'Esta tentativa já foi usada com outros valores. Confira o histórico antes de lançar um novo pagamento.',
  BILLING_WRITE_PAUSED: SUBSCRIPTION_WRITE_PAUSED_MESSAGE
};

/**
 * Erro de pagamento com resultado desconhecido: a resposta do servidor
 * se perdeu e o registro pode ter sido gravado. A interface deve
 * conferir o histórico e pode repetir a mesma tentativa (mesma chave
 * de idempotência) sem duplicar o lançamento.
 */
export class CommissionPaymentUnknownOutcomeError extends Error {
  readonly unknownOutcome = true;

  constructor() {
    super(
      'Não foi possível confirmar se o pagamento foi gravado. '
      + 'Confira o histórico do período; repetir a mesma tentativa não duplica o lançamento.'
    );
    this.name = 'CommissionPaymentUnknownOutcomeError';
  }
}

export const commissionPaymentErrorMessage = (
  error: { message?: string } | null | undefined
): string => {
  const message = error?.message ?? '';
  const known = Object.keys(ERROR_MESSAGES).find((code) => message.includes(code));
  return known
    ? ERROR_MESSAGES[known]
    : new CommissionPaymentUnknownOutcomeError().message;
};

const throwPaymentError = (error: { message?: string } | null | undefined): never => {
  const message = error?.message ?? '';
  const known = Object.keys(ERROR_MESSAGES).find((code) => message.includes(code));
  if (known) throw new Error(ERROR_MESSAGES[known]);
  throw new CommissionPaymentUnknownOutcomeError();
};

const firstRow = (data: unknown): CommissionPaymentRow | null => {
  if (Array.isArray(data)) return (data[0] as CommissionPaymentRow | undefined) ?? null;
  if (data && typeof data === 'object') return data as CommissionPaymentRow;
  return null;
};

export const listCommissionPayments = async (
  barbershopId: string,
  periodMonth: string,
  client?: CommissionPaymentClient | null
): Promise<{ payments: CommissionPayment[]; available: boolean }> => {
  const db = resolveClient(client);
  if (!db || !barbershopId || !periodMonth) return { payments: [], available: false };

  const { data, error } = await fetchAllPages<CommissionPaymentRow>((from, to) => (
    db
      .from('commission_payments')
      .select(PAYMENT_COLUMNS)
      .eq('barbershop_id', barbershopId)
      .eq('period_month', periodMonth)
      .order('paid_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to) as Promise<{ data: CommissionPaymentRow[] | null; error: { message: string } | null }>
  ));

  if (error || !Array.isArray(data)) return { payments: [], available: false };
  return {
    payments: (data as CommissionPaymentRow[]).map(mapCommissionPaymentRow),
    available: true
  };
};

/**
 * Pagamentos de todos os períodos da barbearia, para o histórico de
 * fechamentos distinguir mês fechado pago de aguardando pagamento
 * pelo pago atual. Leitura completa em lotes, como a do período.
 */
export const listAllCommissionPayments = async (
  barbershopId: string,
  client?: CommissionPaymentClient | null
): Promise<{ payments: CommissionPayment[]; available: boolean }> => {
  const db = resolveClient(client);
  if (!db || !barbershopId) return { payments: [], available: false };

  const { data, error } = await fetchAllPages<CommissionPaymentRow>((from, to) => (
    db
      .from('commission_payments')
      .select(PAYMENT_COLUMNS)
      .eq('barbershop_id', barbershopId)
      .order('period_month', { ascending: false })
      .order('paid_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to) as Promise<{ data: CommissionPaymentRow[] | null; error: { message: string } | null }>
  ));

  if (error || !Array.isArray(data)) return { payments: [], available: false };
  return {
    payments: (data as CommissionPaymentRow[]).map(mapCommissionPaymentRow),
    available: true
  };
};

export interface CreateCommissionPaymentInput {
  barberId: string;
  periodMonth: string;
  amountPaid: number;
  paymentMethod: CommissionPaymentMethod;
  paidAt: string;
  note?: string;
  commissionAmount: number;
  advancesAmount: number;
  balanceAmount: number;
  idempotencyKey: string;
}

export const createCommissionPayment = async (
  input: CreateCommissionPaymentInput,
  client?: CommissionPaymentClient | null
): Promise<CommissionPayment> => {
  const db = resolveClient(client);
  if (!db) {
    throw new Error('O registro de pagamento de comissão ainda não foi ativado neste ambiente. Nada foi gravado.');
  }

  const { data, error } = await db.rpc('create_commission_payment', {
    p_barber_id: input.barberId,
    p_period_month: input.periodMonth,
    p_amount_paid: input.amountPaid,
    p_payment_method: input.paymentMethod,
    p_paid_at: input.paidAt,
    p_note: input.note?.trim() ? input.note.trim() : null,
    p_commission_amount: input.commissionAmount,
    p_advances_amount: input.advancesAmount,
    p_balance_amount: input.balanceAmount,
    p_idempotency_key: input.idempotencyKey
  });
  const row = firstRow(data);
  if (error || !row) throwPaymentError(error);
  return mapCommissionPaymentRow(row);
};

export const reverseCommissionPayment = async (
  paymentId: string,
  reason?: string,
  client?: CommissionPaymentClient | null
): Promise<CommissionPayment> => {
  const db = resolveClient(client);
  if (!db) {
    throw new Error('O registro de pagamento de comissão ainda não foi ativado neste ambiente. Nada foi gravado.');
  }

  const { data, error } = await db.rpc('reverse_commission_payment', {
    p_payment_id: paymentId,
    p_reason: reason ?? null
  });
  const row = firstRow(data);
  if (error || !row) throwPaymentError(error);
  return mapCommissionPaymentRow(row);
};
