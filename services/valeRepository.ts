import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { fetchAllPages } from './paginatedRead';
import type { Vale } from '../types';
import { SUBSCRIPTION_WRITE_PAUSED_MESSAGE } from '../utils/subscription';

/**
 * Vales (adiantamentos) persistidos no banco.
 *
 * No ambiente online, criar e estornar passam pelas funções dedicadas do
 * banco, que derivam barbearia e autor da sessão. Erro remoto nunca vira
 * sucesso: a operação falha de forma visível e nada é gravado só no
 * aparelho. Enquanto a migração dos vales não for aplicada no ambiente,
 * a leitura falha e o estado é `unavailable` — a interface sinaliza que
 * os saldos não descontam adiantamentos, sem quebrar o restante do painel.
 */

export type ValesStatus = 'local' | 'loading' | 'remote' | 'unavailable';

export interface BarberAdvanceRow {
  id: string;
  barbershop_id: string;
  barber_id: string;
  barber_name: string;
  amount: number | string;
  description: string;
  occurred_at: string;
  status: 'active' | 'reversed';
}

interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

export interface ValeClient {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        eq: (column: string, value: string) => {
          order: (column: string, options: { ascending: boolean }) => {
            order: (column: string, options: { ascending: boolean }) => {
              range: (from: number, to: number) => Promise<QueryResult>;
            };
          };
        };
      };
    };
  };
  rpc: (name: string, args: Record<string, unknown>) => Promise<QueryResult>;
}

const ADVANCE_COLUMNS = 'id,barbershop_id,barber_id,barber_name,amount,description,occurred_at,status';

export const mapBarberAdvanceRow = (row: BarberAdvanceRow): Vale => ({
  id: row.id,
  barberId: row.barber_id,
  barbershopId: row.barbershop_id,
  barberName: row.barber_name,
  value: Number(row.amount),
  description: row.description,
  timestamp: Date.parse(row.occurred_at),
  status: row.status
});

const resolveClient = (client?: ValeClient | null): ValeClient | null => {
  if (client) return client;
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) return null;
  return supabase as unknown as ValeClient;
};

const ERROR_MESSAGES: Record<string, string> = {
  BARBER_ADVANCE_UNAUTHENTICATED: 'Sua sessão expirou. Entre novamente para registrar o vale.',
  BARBER_ADVANCE_FORBIDDEN: 'Apenas o dono da barbearia pode registrar ou estornar vales.',
  BARBER_ADVANCE_INVALID_AMOUNT: 'Informe um valor de vale maior que zero.',
  BARBER_ADVANCE_INVALID_DATE: 'Informe uma data válida para o vale.',
  BARBER_ADVANCE_INVALID_DESCRIPTION: 'A descrição do vale deve ter até 200 caracteres.',
  BARBER_ADVANCE_BARBER_NOT_FOUND: 'Profissional não encontrado ou inativo nesta barbearia.',
  BARBER_ADVANCE_MONTH_CLOSED: 'Este mês já foi fechado para conferência. Reabra o mês antes de lançar ou estornar vales nele.',
  BARBER_ADVANCE_NOT_FOUND: 'Vale não encontrado nesta barbearia.',
  BARBER_ADVANCE_IDEMPOTENCY_CONFLICT: 'Esta tentativa já foi usada com outros valores. Confira os vales do período antes de lançar um novo vale.',
  BILLING_WRITE_PAUSED: SUBSCRIPTION_WRITE_PAUSED_MESSAGE
};

export const valeErrorMessage = (error: { message?: string } | null | undefined): string => {
  const message = error?.message ?? '';
  const known = Object.keys(ERROR_MESSAGES).find((code) => message.includes(code));
  return known
    ? ERROR_MESSAGES[known]
    : 'Não foi possível concluir a operação de vale no servidor. Nada foi gravado; tente novamente.';
};

const firstRow = (data: unknown): BarberAdvanceRow | null => {
  if (Array.isArray(data)) return (data[0] as BarberAdvanceRow | undefined) ?? null;
  if (data && typeof data === 'object') return data as BarberAdvanceRow;
  return null;
};

export const listBarberAdvances = async (
  barbershopId: string,
  client?: ValeClient | null
): Promise<{ vales: Vale[]; available: boolean }> => {
  const db = resolveClient(client);
  if (!db || !barbershopId) return { vales: [], available: false };

  const { data, error } = await fetchAllPages<BarberAdvanceRow>((from, to) => (
    db
      .from('barber_advances')
      .select(ADVANCE_COLUMNS)
      .eq('barbershop_id', barbershopId)
      .eq('status', 'active')
      .order('occurred_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to) as Promise<{ data: BarberAdvanceRow[] | null; error: { message: string } | null }>
  ));

  if (error || !Array.isArray(data)) return { vales: [], available: false };
  return { vales: (data as BarberAdvanceRow[]).map(mapBarberAdvanceRow), available: true };
};

export interface CreateBarberAdvanceInput {
  barberId: string;
  value: number;
  description: string;
  occurredAt: string;
  idempotencyKey: string;
}

export const createBarberAdvance = async (
  input: CreateBarberAdvanceInput,
  client?: ValeClient | null
): Promise<Vale> => {
  const db = resolveClient(client);
  if (!db) {
    throw new Error('Vales ainda não foram ativados neste ambiente. Nada foi gravado.');
  }

  const { data, error } = await db.rpc('create_barber_advance', {
    p_barber_id: input.barberId,
    p_amount: input.value,
    p_description: input.description,
    p_occurred_at: input.occurredAt,
    p_idempotency_key: input.idempotencyKey
  });
  const row = firstRow(data);
  if (error || !row) throw new Error(valeErrorMessage(error));
  return mapBarberAdvanceRow(row);
};

export const reverseBarberAdvance = async (
  advanceId: string,
  reason?: string,
  client?: ValeClient | null
): Promise<Vale> => {
  const db = resolveClient(client);
  if (!db) {
    throw new Error('Vales ainda não foram ativados neste ambiente. Nada foi gravado.');
  }

  const { data, error } = await db.rpc('reverse_barber_advance', {
    p_advance_id: advanceId,
    p_reason: reason ?? null
  });
  const row = firstRow(data);
  if (error || !row) throw new Error(valeErrorMessage(error));
  return mapBarberAdvanceRow(row);
};
