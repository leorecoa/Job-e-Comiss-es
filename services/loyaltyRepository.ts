import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { SUBSCRIPTION_WRITE_PAUSED_MESSAGE } from '../utils/subscription';
import { getBrazilianLocalDigits } from '../utils/brazilianPhone';
import { createLoyaltyToken, loyaltyCardPath } from '../utils/loyaltyStamps';
import {
  retireCurrentLoyaltyWalletPass,
  retireLoyaltyWalletPasses,
  syncAllLoyaltyWalletPasses,
  syncLoyaltyWalletPass
} from './loyaltyWalletSync';

/**
 * Fidelidade por selos no painel.
 *
 * Leitura das tabelas da própria barbearia; escrita só pelas funções do
 * banco, que derivam barbearia, papel e saldo da sessão. Antes da
 * migração 069, a leitura falha e o estado é indisponível: nenhum selo
 * é lançado só no aparelho e nenhum sucesso é fingido.
 */

export interface LoyaltyProgram {
  enabled: boolean;
  stampsRequired: number;
  referralStamps: number;
}

export interface LoyaltyCard {
  id: string;
  clientName: string;
  clientPhoneDigits: string;
  balance: number;
  lastEventAt: string | null;
}

interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

interface LoyaltyQuery extends Promise<QueryResult> {
  order: (column: string, options: { ascending: boolean }) => LoyaltyQuery;
  range: (from: number, to: number) => Promise<QueryResult>;
}

export interface LoyaltyClient {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => LoyaltyQuery;
    };
  };
  rpc: (name: string, args: Record<string, unknown>) => Promise<QueryResult>;
}

const PAGE_SIZE = 500;

/**
 * Lê todas as páginas de uma consulta. Sem paginação, o limite de
 * linhas por resposta truncava cartões/eventos em silêncio e o saldo
 * do painel passava a mentir com o uso acumulado.
 */
const fetchAllPages = async (
  query: () => LoyaltyQuery
): Promise<QueryResult> => {
  const rows: unknown[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = await query().range(from, from + PAGE_SIZE - 1);
    if (page.error || !Array.isArray(page.data)) return page;
    rows.push(...page.data);
    if (page.data.length < PAGE_SIZE) return { data: rows, error: null };
  }
};

const resolveClient = (client?: LoyaltyClient | null): LoyaltyClient | null => {
  if (client) return client;
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) return null;
  return supabase as unknown as LoyaltyClient;
};

const ERROR_MESSAGES: Record<string, string> = {
  LOYALTY_NOT_AUTHENTICATED: 'Sua sessão não permite esta operação de fidelidade. Entre novamente como dono ou barbeiro da barbearia.',
  LOYALTY_INVALID_INPUT: 'Confira nome, telefone e regra de selos informados.',
  LOYALTY_PROGRAM_DISABLED: 'O programa de selos está desligado. Ligue a fidelidade antes de lançar selos.',
  LOYALTY_CARD_NOT_FOUND: 'Cartão de selos não encontrado nesta barbearia.',
  LOYALTY_REFERRAL_DISABLED: 'Selo por indicação está desligado na regra atual.',
  LOYALTY_INSUFFICIENT_BALANCE: 'Este cliente ainda não tem selos suficientes para o corte grátis.',
  LOYALTY_CARD_EXISTS: 'Este telefone já tem cartão de selos. Nada foi alterado: confirme a geração de um link novo para substituir o atual.',
  LOYALTY_NOTHING_TO_UNDO: 'Não há lançamento para desfazer neste cartão.',
  BILLING_WRITE_PAUSED: SUBSCRIPTION_WRITE_PAUSED_MESSAGE
};

export const loyaltyErrorMessage = (
  error: { message?: string } | null | undefined
): string => {
  const message = error?.message ?? '';
  const known = Object.keys(ERROR_MESSAGES).find((code) => message.includes(code));
  return known
    ? ERROR_MESSAGES[known]
    : 'Não foi possível concluir a operação de selos no servidor. Nada foi gravado; tente novamente.';
};

const unavailable = (): Error => new Error(
  'A fidelidade por selos ainda não foi ativada neste ambiente. Nada foi gravado.'
);

export interface LoyaltyOverview {
  available: boolean;
  program: LoyaltyProgram;
  cards: LoyaltyCard[];
}

const DEFAULT_PROGRAM: LoyaltyProgram = {
  enabled: false,
  stampsRequired: 10,
  referralStamps: 1
};

export const loadLoyaltyOverview = async (
  barbershopId: string,
  client?: LoyaltyClient | null
): Promise<LoyaltyOverview> => {
  const db = resolveClient(client);
  if (!db || !barbershopId) {
    return { available: false, program: DEFAULT_PROGRAM, cards: [] };
  }
  const [programResult, cardsResult, eventsResult] = await Promise.all([
    db.from('loyalty_programs')
      .select('enabled,stamps_required,referral_stamps')
      .eq('barbershop_id', barbershopId),
    fetchAllPages(() => db.from('loyalty_cards')
      .select('id,client_name,client_phone_digits')
      .eq('barbershop_id', barbershopId)
      .order('client_name', { ascending: true })),
    fetchAllPages(() => db.from('loyalty_stamp_events')
      .select('card_id,stamps,created_at')
      .eq('barbershop_id', barbershopId)
      .order('created_at', { ascending: false }))
  ]);
  if (programResult.error || cardsResult.error || eventsResult.error
    || !Array.isArray(cardsResult.data) || !Array.isArray(eventsResult.data)) {
    return { available: false, program: DEFAULT_PROGRAM, cards: [] };
  }
  const programRows = Array.isArray(programResult.data) ? programResult.data : [];
  const programRow = programRows[0] as {
    enabled?: boolean; stamps_required?: number; referral_stamps?: number;
  } | undefined;
  const balances = new Map<string, { balance: number; lastEventAt: string | null }>();
  for (const event of eventsResult.data as Array<{
    card_id: string; stamps: number; created_at: string;
  }>) {
    const current = balances.get(event.card_id) ?? { balance: 0, lastEventAt: null };
    current.balance += Number(event.stamps) || 0;
    if (!current.lastEventAt) current.lastEventAt = event.created_at;
    balances.set(event.card_id, current);
  }
  return {
    available: true,
    program: programRow
      ? {
          enabled: Boolean(programRow.enabled),
          stampsRequired: Number(programRow.stamps_required) || 10,
          referralStamps: Number(programRow.referral_stamps) || 0
        }
      : DEFAULT_PROGRAM,
    cards: (cardsResult.data as Array<{
      id: string; client_name: string; client_phone_digits: string;
    }>).map((row) => ({
      id: row.id,
      clientName: row.client_name,
      clientPhoneDigits: row.client_phone_digits,
      balance: balances.get(row.id)?.balance ?? 0,
      lastEventAt: balances.get(row.id)?.lastEventAt ?? null
    })).sort((a, b) => a.clientName.localeCompare(b.clientName, 'pt-BR'))
  };
};

export const saveLoyaltyProgram = async (
  program: LoyaltyProgram,
  client?: LoyaltyClient | null
): Promise<LoyaltyProgram> => {
  const db = resolveClient(client);
  if (!db) throw unavailable();
  const { data, error } = await db.rpc('update_loyalty_program', {
    p_enabled: program.enabled,
    p_stamps_required: program.stampsRequired,
    p_referral_stamps: program.referralStamps
  });
  if (error || !data || typeof data !== 'object') {
    throw new Error(loyaltyErrorMessage(error));
  }
  const row = data as Partial<LoyaltyProgram>;
  if (!client) {
    // Regra nova ou programa desligado precisa chegar aos passes já
    // salvos; falha aqui não desfaz a regra gravada.
    void syncAllLoyaltyWalletPasses();
  }
  return {
    enabled: Boolean(row.enabled),
    stampsRequired: Number(row.stampsRequired) || program.stampsRequired,
    referralStamps: Number(row.referralStamps) || 0
  };
};

/**
 * Cria o cartão pelo nome/telefone e gera o link do cliente. Para
 * cliente que já tem cartão, gerar link novo invalida o anterior e
 * inativa o passe já salvo na Google Wallet (antes da rotação e, pelo
 * histórico de aposentados, depois dela), para ele não ficar ativo com
 * QR morto: quem chama só chega aqui depois de confirmação explícita
 * da equipe. Falha da carteira nunca impede gerar o link; o resultado
 * volta em walletRetired para o painel avisar sem sucesso falso.
 */
export const ensureLoyaltyCardLink = async (
  clientName: string,
  clientPhone: string,
  replaceExisting = false,
  client?: LoyaltyClient | null
): Promise<{ cardId: string; balance: number; path: string; walletRetired: boolean | null }> => {
  const db = resolveClient(client);
  if (!db) throw unavailable();
  const phoneDigits = getBrazilianLocalDigits(clientPhone);
  const { token, tokenHash } = await createLoyaltyToken();
  const retiredBefore = replaceExisting && !client
    ? await retireCurrentLoyaltyWalletPass(phoneDigits)
    : null;
  let { data, error } = await db.rpc('ensure_loyalty_card', {
    p_client_name: clientName.trim(),
    p_client_phone_digits: phoneDigits,
    p_public_token_hash: tokenHash,
    p_replace_existing: replaceExisting
  });
  if (error && /ensure_loyalty_card|does not exist|schema cache/i.test(error.message)) {
    // Antes da migração 070 a assinatura com confirmação não existe.
    // A confirmação da equipe no painel continua valendo e o caminho
    // antigo só é usado nesse intervalo, sem sucesso falso.
    ({ data, error } = await db.rpc('ensure_loyalty_card', {
      p_client_name: clientName.trim(),
      p_client_phone_digits: phoneDigits,
      p_public_token_hash: tokenHash
    }));
  }
  if (error || !data || typeof data !== 'object') {
    throw new Error(loyaltyErrorMessage(error));
  }
  const row = data as { cardId?: string; balance?: number };
  if (!row.cardId) throw new Error(loyaltyErrorMessage(null));
  const retiredAfter = replaceExisting && !client
    ? await retireLoyaltyWalletPasses(row.cardId)
    : null;
  return {
    cardId: row.cardId,
    balance: Number(row.balance) || 0,
    path: loyaltyCardPath(token),
    walletRetired: retiredBefore === null && retiredAfter === null
      ? null
      : retiredBefore === true || retiredAfter === true
  };
};

export type LoyaltyStampKind = 'earn' | 'referral' | 'redeem';

export const recordLoyaltyStamps = async (
  cardId: string,
  kind: LoyaltyStampKind,
  idempotencyKey: string,
  client?: LoyaltyClient | null
): Promise<{ balance: number; stampsRequired: number; walletSynced: boolean | null }> => {
  const db = resolveClient(client);
  if (!db) throw unavailable();
  const { data, error } = await db.rpc('record_loyalty_stamps', {
    p_card_id: cardId,
    p_kind: kind,
    p_idempotency_key: idempotencyKey
  });
  if (error || !data || typeof data !== 'object') {
    // Erro sem código conhecido é ambíguo: o lançamento pode ter
    // gravado e a resposta se perdido. Nunca afirmar que nada gravou;
    // repetir com a mesma chave de idempotência não duplica.
    const known = error?.message
      && Object.keys(ERROR_MESSAGES).some((code) => error.message.includes(code));
    throw new Error(known
      ? loyaltyErrorMessage(error)
      : 'Não foi possível confirmar o lançamento. Confira o saldo do cliente antes de tentar de novo: repetir a mesma ação não duplica o selo.');
  }
  const row = data as { balance?: number; stampsRequired?: number };
  // Selo gravado é a verdade; a carteira é o espelho. A sincronização
  // é aguardada para o painel avisar quando o espelho não acompanhou,
  // mas a falha dela nunca desfaz nem bloqueia o lançamento já gravado.
  const walletSynced = client ? null : await syncLoyaltyWalletPass(cardId);
  return {
    balance: Number(row.balance) || 0,
    stampsRequired: Number(row.stampsRequired) || 10,
    walletSynced
  };
};

/**
 * Desfaz o último lançamento do cartão com evento de ajuste no livro,
 * sem apagar histórico. Antes da migração que cria a função, responde
 * indisponível claro, sem sucesso falso.
 */
export const undoLastLoyaltyStamp = async (
  cardId: string,
  idempotencyKey: string,
  client?: LoyaltyClient | null
): Promise<{ balance: number }> => {
  const db = resolveClient(client);
  if (!db) throw unavailable();
  const { data, error } = await db.rpc('undo_last_loyalty_stamp', {
    p_card_id: cardId,
    p_idempotency_key: idempotencyKey
  });
  if (error || !data || typeof data !== 'object') {
    const message = error?.message ?? '';
    if (/undo_last_loyalty_stamp|does not exist|schema cache/i.test(message)) {
      throw new Error('Desfazer lançamento ainda não foi ativado neste ambiente. Nenhum selo foi alterado.');
    }
    throw new Error(loyaltyErrorMessage(error));
  }
  const row = data as { balance?: number };
  if (!client) void syncLoyaltyWalletPass(cardId);
  return { balance: Number(row.balance) || 0 };
};
