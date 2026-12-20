import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import type { CommissionPayment, CommissionPaymentMethod } from '../types';

/**
 * Pagamento efetivo de comissão persistido no banco (migração 052).
 *
 * No ambiente online, registrar e estornar passam pelas funções
 * dedicadas do banco, que derivam barbearia e autor da sessão, aplicam
 * idempotência e bloqueiam soma de pagamentos acima do saldo do
 * período. Erro remoto nunca vira sucesso: a operação falha de forma
 * visível e nada é gravado só no aparelho. Enquanto a migração não for
 * aplicada no ambiente, a leitura falha e o estado é indisponível — a
 * interface sinaliza que o registro ainda não foi ativado, sem quebrar
 * o restante do painel.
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
}

interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

export interface CommissionPaymentClient {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        eq: (column: string, value: string) => {
          order: (column: string, options: { ascending: boolean }) => {
            limit: (count: number) => Promise<QueryResult>;
          };
        };
      };
    };
  };
  rpc: (name: string, args: Record<string, unknown>) => Promise<QueryResult>;
}

const PAYMENT_COLUMNS = [
  'id', 'barbershop_id', 'barber_id', 'barber_name', 'period_month',
  'commission_amount', 'advances_amount', 'balance_amount', 'amount_paid',
  'payment_method', 'paid_at', 'note', 'status', 'created_by',
  'reversed_at', 'reversal_reason'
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
  reversalReason: row.reversal_reason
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
  COMMISSION_PAYMENT_NOT_FOUND: 'Pagamento não encontrado nesta barbearia.'
};

export const commissionPaymentErrorMessage = (
  error: { message?: string } | null | undefined
): string => {
  const message = error?.message ?? '';
  const known = Object.keys(ERROR_MESSAGES).find((code) => message.includes(code));
  return known
    ? ERROR_MESSAGES[known]
    : 'Não foi possível concluir a operação de pagamento no servidor. Nada foi gravado; tente novamente.';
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

  const { data, error } = await db
    .from('commission_payments')
    .select(PAYMENT_COLUMNS)
    .eq('barbershop_id', barbershopId)
    .eq('period_month', periodMonth)
    .order('paid_at', { ascending: false })
    .limit(2000);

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
  if (error || !row) throw new Error(commissionPaymentErrorMessage(error));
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
  if (error || !row) throw new Error(commissionPaymentErrorMessage(error));
  return mapCommissionPaymentRow(row);
};
