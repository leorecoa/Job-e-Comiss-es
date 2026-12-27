import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { fetchAllPages } from './paginatedRead';
import type { MessageKind, MessageTemplates } from '../utils/messageQueue';
import { resolveMessageTemplates } from '../utils/messageQueue';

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

// Fechamento mensal vive em services/monthClosingRepository.ts; estes
// nomes seguem exportados daqui para compatibilidade de importação.
export {
  closeMonth,
  listMonthClosings,
  reopenMonth,
  type MonthClosing,
  type MonthClosingSource
} from './monthClosingRepository';
