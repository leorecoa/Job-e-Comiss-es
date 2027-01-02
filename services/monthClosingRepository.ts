import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { fetchAllPages } from './paginatedRead';
import { isUuid } from '../utils';
import { financialMonthKey } from '../utils/financialTimezone';
import { SUBSCRIPTION_WRITE_PAUSED_MESSAGE } from '../utils/subscription';

/**
 * Fechamento mensal persistido.
 *
 * No ambiente online, fechar e reabrir passam pelas funções dedicadas
 * do banco (migração 065), que derivam barbearia e autor da sessão,
 * gravam closed_by/closed_at e reopened_by/reopened_at no servidor,
 * bloqueiam mês futuro e mês vazio, conferem o retrato contra os
 * registros oficiais e serializam com vales/pagamentos do mesmo mês.
 * A migração 081, preparada e ainda não aplicada, amplia a conferência
 * do retrato para linhas, todos os totais e históricos; o retrato
 * completo que esta tela já envia é o mesmo antes e depois dela.
 * Erro remoto nunca vira sucesso local: a operação falha de forma
 * visível. Antes da migração 065, o caminho direto anterior segue
 * funcionando (degradação segura). O modo local legítimo (sem banco
 * configurado em desenvolvimento) guarda no aparelho, identificado
 * como `source: 'local'`; identificador de barbearia inválido no modo
 * online não grava nada.
 */

export type MonthClosingSource = 'remote' | 'local' | 'unavailable';

export interface MonthClosing {
  periodMonth: string;
  totals: Record<string, unknown>;
  closedAt: string;
  closedBy?: string | null;
  reopenedAt: string | null;
  reopenedBy?: string | null;
}

interface ClosingRow {
  period_month: string;
  totals: Record<string, unknown> | null;
  closed_at: string;
  closed_by?: string | null;
  reopened_at: string | null;
  reopened_by?: string | null;
}

const mapRow = (row: ClosingRow): MonthClosing => ({
  periodMonth: row.period_month,
  totals: row.totals ?? {},
  closedAt: row.closed_at,
  closedBy: row.closed_by ?? null,
  reopenedAt: row.reopened_at ?? null,
  reopenedBy: row.reopened_by ?? null
});

const localKey = (barbershopId: string) => `job-automacao:${barbershopId}:fechamentos`;

const readLocal = (barbershopId: string): MonthClosing[] => {
  try {
    const raw = window.localStorage.getItem(localKey(barbershopId));
    return raw ? (JSON.parse(raw) as MonthClosing[]) : [];
  } catch {
    return [];
  }
};

const writeLocal = (barbershopId: string, closings: MonthClosing[]): void => {
  try {
    window.localStorage.setItem(localKey(barbershopId), JSON.stringify(closings));
  } catch {
    // Aparelho sem espaço/permissão: vale só nesta sessão.
  }
};

type Mode = 'local' | 'remote' | 'unavailable';

const resolveMode = (barbershopId: string): Mode => {
  if (shouldUseLocalFallback) return 'local';
  if (!isSupabaseConfigured || !supabase || !isUuid(barbershopId)) return 'unavailable';
  return 'remote';
};

const ERROR_MESSAGES: Record<string, string> = {
  FINANCIAL_CLOSING_UNAUTHENTICATED: 'Sua sessão expirou. Entre novamente para fechar ou reabrir o mês.',
  FINANCIAL_CLOSING_FORBIDDEN: 'Apenas o dono da barbearia pode fechar ou reabrir o mês.',
  FINANCIAL_CLOSING_INVALID_PERIOD: 'Informe um mês válido para o fechamento.',
  FINANCIAL_CLOSING_FUTURE_MONTH: 'Não é possível fechar um mês futuro. Feche o mês quando ele terminar ou estiver em curso.',
  FINANCIAL_CLOSING_EMPTY_MONTH: 'Este mês não tem atendimentos, vales nem pagamentos registrados, então não há o que fechar.',
  FINANCIAL_CLOSING_STALE_TOTALS: 'Os valores do mês mudaram desde que a tela carregou. Atualize a página para conferir os valores atuais antes de fechar.',
  FINANCIAL_CLOSING_INVALID_SNAPSHOT: 'O retrato do fechamento está incompleto ou inválido e nada foi gravado. Atualize a página para conferir os valores atuais antes de fechar.',
  FINANCIAL_CLOSING_NOT_CLOSED: 'Este mês não está fechado no servidor, então não há reabertura para registrar. Atualize a página.',
  BILLING_WRITE_PAUSED: SUBSCRIPTION_WRITE_PAUSED_MESSAGE
};

export const monthClosingErrorMessage = (
  error: { message?: string } | null | undefined,
  fallback: string
): string => {
  const message = error?.message ?? '';
  const known = Object.keys(ERROR_MESSAGES).find((code) => message.includes(code));
  return known ? ERROR_MESSAGES[known] : fallback;
};

const isMissingFunction = (error: { message?: string; code?: string } | null): boolean => (
  Boolean(error) && (
    error?.code === 'PGRST202'
    || /could not find the function/i.test(error?.message ?? '')
  )
);

const isMissingTable = (error: { message?: string; code?: string } | null): boolean => (
  Boolean(error) && (
    error?.code === '42P01' || error?.code === 'PGRST205'
    || /relation .* does not exist/i.test(error?.message ?? '')
  )
);

export const listMonthClosings = async (
  barbershopId: string
): Promise<{ closings: MonthClosing[]; source: MonthClosingSource }> => {
  const mode = resolveMode(barbershopId);
  if (mode === 'local') return { closings: readLocal(barbershopId), source: 'local' };
  if (mode === 'unavailable') return { closings: [], source: 'unavailable' };

  const { data, error } = await fetchAllPages<ClosingRow>((from, to) => (
    supabase
      .from('financial_month_closings')
      .select('period_month,totals,closed_at,closed_by,reopened_at,reopened_by')
      .eq('barbershop_id', barbershopId)
      .order('period_month', { ascending: false })
      .range(from, to)
  ));
  if (error) {
    if (isMissingTable(error)) return { closings: [], source: 'unavailable' };
    throw new Error('Não foi possível carregar os fechamentos mensais. Confira a conexão e tente de novo.');
  }
  return { closings: (data ?? []).map(mapRow), source: 'remote' };
};

const assertNotFutureMonth = (periodMonth: string, financialTimezone?: string): void => {
  if (periodMonth > financialMonthKey(Date.now(), financialTimezone)) {
    throw new Error(ERROR_MESSAGES.FINANCIAL_CLOSING_FUTURE_MONTH);
  }
};

export const closeMonth = async (
  barbershopId: string,
  periodMonth: string,
  totals: Record<string, unknown>,
  financialTimezone?: string
): Promise<{ closing: MonthClosing; source: MonthClosingSource }> => {
  assertNotFutureMonth(periodMonth, financialTimezone);
  const mode = resolveMode(barbershopId);
  if (mode === 'unavailable') {
    throw new Error('O fechamento mensal não está disponível neste ambiente. Nada foi gravado.');
  }
  if (mode === 'local') {
    const existing = readLocal(barbershopId).find((entry) => entry.periodMonth === periodMonth);
    if (existing && !existing.reopenedAt) return { closing: existing, source: 'local' };
    const closing: MonthClosing = {
      periodMonth, totals, closedAt: new Date().toISOString(), reopenedAt: null
    };
    writeLocal(barbershopId, [
      closing,
      ...readLocal(barbershopId).filter((entry) => entry.periodMonth !== periodMonth)
    ]);
    return { closing, source: 'local' };
  }

  const { data, error } = await supabase.rpc('close_financial_month', {
    p_period_month: periodMonth,
    p_totals: totals
  });
  if (!error) {
    const row = (Array.isArray(data) ? data[0] : data) as ClosingRow | undefined;
    if (row) return { closing: mapRow(row), source: 'remote' };
    throw new Error('O servidor não confirmou o fechamento do mês. Atualize a página antes de tentar de novo.');
  }
  if (!isMissingFunction(error)) {
    throw new Error(monthClosingErrorMessage(
      error,
      'Não foi possível fechar o mês no servidor. Nada foi gravado; confira a conexão e tente de novo.'
    ));
  }

  // Antes da migração 065: escrita direta anterior, lendo de volta a
  // linha gravada para exibir o closed_at do servidor.
  const direct = await supabase
    .from('financial_month_closings')
    .upsert({
      barbershop_id: barbershopId,
      period_month: periodMonth,
      totals,
      reopened_at: null,
      reopened_by: null
    }, { onConflict: 'barbershop_id,period_month' })
    .select('period_month,totals,closed_at,closed_by,reopened_at,reopened_by')
    .single();
  if (direct.error || !direct.data) {
    throw new Error(monthClosingErrorMessage(
      direct.error,
      'Não foi possível fechar o mês no servidor. Nada foi gravado; confira a conexão e tente de novo.'
    ));
  }
  return { closing: mapRow(direct.data as ClosingRow), source: 'remote' };
};

export const reopenMonth = async (
  barbershopId: string,
  periodMonth: string
): Promise<{ closing: MonthClosing; source: MonthClosingSource }> => {
  const mode = resolveMode(barbershopId);
  if (mode === 'unavailable') {
    throw new Error('O fechamento mensal não está disponível neste ambiente. Nada foi gravado.');
  }
  if (mode === 'local') {
    const closings = readLocal(barbershopId);
    const existing = closings.find((entry) => entry.periodMonth === periodMonth);
    if (!existing || existing.reopenedAt) {
      throw new Error(ERROR_MESSAGES.FINANCIAL_CLOSING_NOT_CLOSED);
    }
    const reopened: MonthClosing = { ...existing, reopenedAt: new Date().toISOString() };
    writeLocal(barbershopId, closings.map((entry) => (
      entry.periodMonth === periodMonth ? reopened : entry
    )));
    return { closing: reopened, source: 'local' };
  }

  const { data, error } = await supabase.rpc('reopen_financial_month', {
    p_period_month: periodMonth
  });
  if (!error) {
    const row = (Array.isArray(data) ? data[0] : data) as ClosingRow | undefined;
    if (row) return { closing: mapRow(row), source: 'remote' };
    throw new Error(ERROR_MESSAGES.FINANCIAL_CLOSING_NOT_CLOSED);
  }
  if (!isMissingFunction(error)) {
    throw new Error(monthClosingErrorMessage(
      error,
      'Não foi possível reabrir o mês no servidor. Nada foi gravado; confira a conexão e tente de novo.'
    ));
  }

  const direct = await supabase
    .from('financial_month_closings')
    .update({ reopened_at: new Date().toISOString() })
    .eq('barbershop_id', barbershopId)
    .eq('period_month', periodMonth)
    .is('reopened_at', null)
    .select('period_month,totals,closed_at,closed_by,reopened_at,reopened_by')
    .maybeSingle();
  if (direct.error) {
    throw new Error(monthClosingErrorMessage(
      direct.error,
      'Não foi possível reabrir o mês no servidor. Nada foi gravado; confira a conexão e tente de novo.'
    ));
  }
  if (!direct.data) throw new Error(ERROR_MESSAGES.FINANCIAL_CLOSING_NOT_CLOSED);
  return { closing: mapRow(direct.data as ClosingRow), source: 'remote' };
};
