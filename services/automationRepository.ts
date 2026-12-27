import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { fetchAllPages } from './paginatedRead';
import type { MessageKind, MessageTemplates } from '../utils/messageQueue';
import { resolveMessageTemplates } from '../utils/messageQueue';
import {
  isSubscriptionWritePausedError,
  SUBSCRIPTION_WRITE_PAUSED_MESSAGE
} from '../utils/subscription';

/**
 * Persistência da fase 6 (fila de mensagens + fechamento mensal).
 *
 * Com a migração 050 aplicada, enviado/opt-out/fechamento ficam no banco
 * com RLS por barbearia (vale em qualquer aparelho e para a equipe).
 * Sem a migração — ou no modo local — degrada para o localStorage
 * escopado por barbearia neste aparelho, e a tela avisa a origem
 * (`source: 'local'`). Nada aqui envia mensagem: só registra marcações.
 */

export type AutomationSource = 'remote' | 'local';

export interface MessageMarkings {
  sentKeys: Set<string>;
  optOutPhones: Set<string>;
  source: AutomationSource;
}

export interface MonthClosing {
  periodMonth: string;
  totals: Record<string, unknown>;
  closedAt: string;
  reopenedAt: string | null;
}

const localKey = (barbershopId: string, part: string) => `job-automacao:${barbershopId}:${part}`;

const readLocal = <T>(barbershopId: string, part: string, fallback: T): T => {
  try {
    const raw = window.localStorage.getItem(localKey(barbershopId, part));
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeLocal = (barbershopId: string, part: string, value: unknown): void => {
  try {
    window.localStorage.setItem(localKey(barbershopId, part), JSON.stringify(value));
  } catch {
    // Aparelho sem espaço/permissão: a marcação vale só nesta sessão.
  }
};

const canUseRemote = (barbershopId: string): boolean => (
  isSupabaseConfigured && !shouldUseLocalFallback && Boolean(barbershopId)
);

export const loadMessageMarkings = async (barbershopId: string): Promise<MessageMarkings> => {
  if (canUseRemote(barbershopId)) {
    const [dispatches, optOuts] = await Promise.all([
      fetchAllPages<{ dispatch_key: string }>((from, to) => (
        supabase.from('message_dispatches').select('dispatch_key')
          .eq('barbershop_id', barbershopId)
          .order('dispatch_key', { ascending: true })
          .range(from, to)
      )),
      fetchAllPages<{ client_phone: string }>((from, to) => (
        supabase.from('message_opt_outs').select('client_phone')
          .eq('barbershop_id', barbershopId)
          .order('client_phone', { ascending: true })
          .range(from, to)
      ))
    ]);
    if (!dispatches.error && !optOuts.error) {
      return {
        sentKeys: new Set((dispatches.data ?? []).map((row) => row.dispatch_key as string)),
        optOutPhones: new Set((optOuts.data ?? []).map((row) => row.client_phone as string)),
        source: 'remote'
      };
    }
    // Migração 050 ainda não aplicada: segue no aparelho, sem travar a tela.
  }
  return {
    sentKeys: new Set(readLocal<string[]>(barbershopId, 'enviadas', [])),
    optOutPhones: new Set(readLocal<string[]>(barbershopId, 'opt-out', [])),
    source: 'local'
  };
};

export const markMessageSent = async (
  barbershopId: string,
  item: { dispatchKey: string; kind: MessageKind; clientPhone: string; appointmentId?: string }
): Promise<AutomationSource> => {
  if (canUseRemote(barbershopId)) {
    const { error } = await supabase.from('message_dispatches').insert({
      barbershop_id: barbershopId,
      dispatch_key: item.dispatchKey,
      kind: item.kind,
      appointment_id: item.appointmentId ?? null,
      client_phone: item.clientPhone
    });
    if (!error) return 'remote';
  }
  const sent = new Set(readLocal<string[]>(barbershopId, 'enviadas', []));
  sent.add(item.dispatchKey);
  writeLocal(barbershopId, 'enviadas', Array.from(sent));
  return 'local';
};

export const unmarkMessageSent = async (
  barbershopId: string,
  dispatchKey: string
): Promise<AutomationSource> => {
  if (canUseRemote(barbershopId)) {
    const { error } = await supabase.from('message_dispatches')
      .delete()
      .eq('barbershop_id', barbershopId)
      .eq('dispatch_key', dispatchKey);
    if (!error) return 'remote';
  }
  const sent = new Set(readLocal<string[]>(barbershopId, 'enviadas', []));
  sent.delete(dispatchKey);
  writeLocal(barbershopId, 'enviadas', Array.from(sent));
  return 'local';
};

export const setMessageOptOut = async (
  barbershopId: string,
  clientPhone: string,
  optOut: boolean
): Promise<AutomationSource> => {
  if (canUseRemote(barbershopId)) {
    const { error } = optOut
      ? await supabase.from('message_opt_outs').insert({
        barbershop_id: barbershopId,
        client_phone: clientPhone
      })
      : await supabase.from('message_opt_outs')
        .delete()
        .eq('barbershop_id', barbershopId)
        .eq('client_phone', clientPhone);
    if (!error) return 'remote';
  }
  const phones = new Set(readLocal<string[]>(barbershopId, 'opt-out', []));
  if (optOut) phones.add(clientPhone);
  else phones.delete(clientPhone);
  writeLocal(barbershopId, 'opt-out', Array.from(phones));
  return 'local';
};

/** Modelos editáveis ficam no aparelho da barbearia (sem custo e sem tabela nova). */
export const loadMessageTemplates = (barbershopId: string): MessageTemplates => (
  resolveMessageTemplates(readLocal<Partial<MessageTemplates>>(barbershopId, 'modelos', {}))
);

export const saveMessageTemplates = (barbershopId: string, templates: MessageTemplates): void => {
  writeLocal(barbershopId, 'modelos', resolveMessageTemplates(templates));
};

export const listMonthClosings = async (
  barbershopId: string
): Promise<{ closings: MonthClosing[]; source: AutomationSource }> => {
  if (canUseRemote(barbershopId)) {
    const { data, error } = await fetchAllPages<{
      period_month: string; totals: Record<string, unknown> | null;
      closed_at: string; reopened_at: string | null;
    }>((from, to) => (
      supabase
        .from('financial_month_closings')
        .select('period_month,totals,closed_at,reopened_at')
        .eq('barbershop_id', barbershopId)
        .order('period_month', { ascending: false })
        .range(from, to)
    ));
    if (!error) {
      return {
        closings: (data ?? []).map((row) => ({
          periodMonth: row.period_month as string,
          totals: (row.totals ?? {}) as Record<string, unknown>,
          closedAt: row.closed_at as string,
          reopenedAt: (row.reopened_at as string | null) ?? null
        })),
        source: 'remote'
      };
    }
  }
  return {
    closings: readLocal<MonthClosing[]>(barbershopId, 'fechamentos', []),
    source: 'local'
  };
};

export const closeMonth = async (
  barbershopId: string,
  periodMonth: string,
  totals: Record<string, unknown>
): Promise<{ closing: MonthClosing; source: AutomationSource }> => {
  const closing: MonthClosing = {
    periodMonth,
    totals,
    closedAt: new Date().toISOString(),
    reopenedAt: null
  };
  if (canUseRemote(barbershopId)) {
    const { error } = await supabase.from('financial_month_closings').upsert({
      barbershop_id: barbershopId,
      period_month: periodMonth,
      totals,
      closed_at: closing.closedAt,
      reopened_at: null,
      reopened_by: null
    }, { onConflict: 'barbershop_id,period_month' });
    if (!error) return { closing, source: 'remote' };
    // Assinatura pausada (058): recusa do banco, nunca sucesso local.
    if (isSubscriptionWritePausedError(error)) {
      throw new Error(SUBSCRIPTION_WRITE_PAUSED_MESSAGE);
    }
  }
  const closings = readLocal<MonthClosing[]>(barbershopId, 'fechamentos', [])
    .filter((entry) => entry.periodMonth !== periodMonth);
  writeLocal(barbershopId, 'fechamentos', [closing, ...closings]);
  return { closing, source: 'local' };
};

export const reopenMonth = async (
  barbershopId: string,
  periodMonth: string
): Promise<AutomationSource> => {
  const reopenedAt = new Date().toISOString();
  if (canUseRemote(barbershopId)) {
    const { error } = await supabase.from('financial_month_closings')
      .update({ reopened_at: reopenedAt })
      .eq('barbershop_id', barbershopId)
      .eq('period_month', periodMonth);
    if (!error) return 'remote';
    if (isSubscriptionWritePausedError(error)) {
      throw new Error(SUBSCRIPTION_WRITE_PAUSED_MESSAGE);
    }
  }
  const closings = readLocal<MonthClosing[]>(barbershopId, 'fechamentos', [])
    .map((entry) => (entry.periodMonth === periodMonth ? { ...entry, reopenedAt } : entry));
  writeLocal(barbershopId, 'fechamentos', closings);
  return 'local';
};
