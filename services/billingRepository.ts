import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import type { BillingCycle, PlanCode } from '../utils/subscription';
import type { SubscriptionPaymentMethod } from './tenantCommercialRepository';

/**
 * Cobrança (E3): cliente do endpoint do dono POST /api/billing/subscription
 * (E2). A sessão Supabase vai no header; tenant, preço e limite são
 * derivados/validados no servidor. CPF/CNPJ é enviado só nesta chamada,
 * só quando o dono assina, e nunca é gravado no cliente (sem storage/log).
 * Sem chaves Asaas no servidor o endpoint responde 503
 * BILLING_UNAVAILABLE e a tela mostra "ainda não ativada", sem quebrar
 * nada (a agenda continua visível).
 */

export type BillingAction = 'subscribe' | 'change_plan' | 'cancel' | 'undo_cancel';

export type BillingActionInput = {
  action: BillingAction;
  planCode?: PlanCode;
  billingCycle?: BillingCycle;
  paymentMethod?: SubscriptionPaymentMethod;
  /** Só no ato de assinar; vai direto ao endpoint, nunca é persistido aqui. */
  cpfCnpj?: string;
};

export type BillingActionResult = {
  status: string;
  planCode: string;
  paymentMethod: SubscriptionPaymentMethod | null;
  priceCents: number | null;
  billingCycle?: BillingCycle | null;
  founderLocked?: boolean;
  trialEndsAt: string | null;
  nextDueDate: string | null;
  /** Fatura hospedada do Asaas (Pix/cartão), quando o servidor retorna. */
  invoiceUrl: string | null;
  /** Troca agendada (059): upgrade aguardando diferença ou downgrade na renovação. */
  pendingPlanCode?: string | null;
  pendingPlanKind?: 'upgrade_proration' | 'upgrade_renewal' | 'downgrade_renewal' | null;
  pendingPlanEffectiveAt?: string | null;
  prorationAmountCents?: number | null;
  /** Cancelamento agendado para o fim do teste/período pago (059). */
  cancelAtPeriodEnd?: boolean;
  cancellationEffectiveAt?: string | null;
};

export class BillingError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, httpStatus: number, message: string) {
    super(message);
    this.name = 'BillingError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

const ERROR_MESSAGES: Record<string, string> = {
  BILLING_UNAVAILABLE:
    'A cobrança ainda não está ativada nesta barbearia. Nada foi cobrado e a agenda segue funcionando normalmente.',
  BILLING_BARBER_LIMIT_EXCEEDED:
    'Sua equipe é maior do que esse plano permite. Escolha o plano Equipe ou desative barbeiros antes de trocar.',
  BILLING_CPF_CNPJ_INVALID: 'Confira o CPF ou CNPJ informado e tente de novo.',
  BILLING_SUBSCRIPTION_EXISTS: 'Esta barbearia já tem uma assinatura. Use a troca de plano ou cancele antes de assinar de novo.',
  BILLING_SUBSCRIPTION_IN_PROGRESS: 'Já existe uma tentativa de assinatura em andamento para esta barbearia. Aguarde alguns minutos e confira o estado do plano antes de tentar de novo.',
  BILLING_SUBSCRIPTION_NOT_FOUND: 'Nenhuma assinatura encontrada para esta barbearia.',
  BILLING_FOUNDING_PARTNER: 'Esta barbearia é parceira fundadora e usa o sistema sem cobrança.',
  BILLING_PLAN_NOT_SELLABLE: 'Esse plano não está disponível para assinatura agora.',
  BILLING_PLAN_CONTACT_REQUIRED:
    'O plano Rede é contratado por contato. Fale com a gente pelo e-mail suporte@jobecomissoes.com.br.',
  BILLING_PRICING_NOT_READY:
    'A nova tabela de planos ainda não foi ativada nesta barbearia. Nada foi cobrado; tente de novo em breve.',
  WALLET_PLAN_REQUIRED:
    'A Google Wallet faz parte dos planos Equipe e Rede. Troque de plano para usar este recurso; seus dados de fidelidade continuam guardados.',
  BILLING_CANCELLATION_SCHEDULED:
    'O cancelamento já está agendado para o fim do período atual. Desfaça o cancelamento para manter a assinatura ou aguarde o fim do período para assinar de novo.',
  BILLING_PENDING_PLAN_CHANGE:
    'Já existe uma troca de plano em andamento para esta barbearia. Conclua ou desfaça a troca atual antes de pedir outra.',
  BILLING_PLAN_CHANGE_NOT_ALLOWED:
    'A troca de plano só pode ser feita com a assinatura ativa e dentro do período pago. Regularize a assinatura e tente de novo.',
  BILLING_TRIAL_ESSENCIAL_ONLY:
    'No período de teste gratuito vale o plano Essencial. Assine o Essencial agora e troque para o Equipe depois que o teste terminar.',
  BILLING_PROVIDER_ERROR: 'O provedor de pagamento não respondeu. Tente novamente em alguns minutos.',
  BILLING_UNAUTHORIZED: 'Sua sessão expirou. Entre novamente para gerenciar a assinatura.',
  BILLING_FORBIDDEN: 'Só o dono da barbearia pode gerenciar a assinatura.',
  BILLING_INVALID_INPUT: 'Confira os dados informados e tente de novo.'
};

export const billingErrorMessage = (code: string): string =>
  ERROR_MESSAGES[code] || 'Não foi possível concluir agora. Tente novamente.';

/** Só aceita fatura hospedada https do Asaas; qualquer outra URL é descartada. */
export const sanitizeInvoiceUrl = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length > 512) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || (host !== 'asaas.com' && !host.endsWith('.asaas.com'))) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
};

const nullableString = (value: unknown): string | null =>
  typeof value === 'string' && value ? value : null;

export const postBillingAction = async (
  input: BillingActionInput,
  fetchFn: typeof fetch = fetch
): Promise<BillingActionResult> => {
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) {
    throw new BillingError('BILLING_UNAVAILABLE', 503, billingErrorMessage('BILLING_UNAVAILABLE'));
  }
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) {
    throw new BillingError('BILLING_UNAUTHORIZED', 401, billingErrorMessage('BILLING_UNAUTHORIZED'));
  }

  let response: Response;
  try {
    response = await fetchFn('/api/billing/subscription', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify(input)
    });
  } catch {
    throw new BillingError('BILLING_UNAVAILABLE', 503, billingErrorMessage('BILLING_UNAVAILABLE'));
  }

  const body = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) {
    const code = typeof body?.code === 'string' ? body.code : 'BILLING_UNAVAILABLE';
    throw new BillingError(code, response.status, billingErrorMessage(code));
  }
  if (!body || typeof body.status !== 'string' || typeof body.planCode !== 'string') {
    throw new BillingError('BILLING_UNAVAILABLE', 503, billingErrorMessage('BILLING_UNAVAILABLE'));
  }
  return {
    status: body.status,
    planCode: body.planCode,
    paymentMethod: body.paymentMethod === 'pix' || body.paymentMethod === 'credit_card'
      ? body.paymentMethod
      : null,
    priceCents: typeof body.priceCents === 'number' ? body.priceCents : null,
    billingCycle: body.billingCycle === 'monthly' || body.billingCycle === 'annual'
      ? body.billingCycle : null,
    founderLocked: body.founderLocked === true,
    trialEndsAt: nullableString(body.trialEndsAt),
    nextDueDate: nullableString(body.nextDueDate),
    invoiceUrl: sanitizeInvoiceUrl(body.invoiceUrl),
    pendingPlanCode: nullableString(body.pendingPlanCode),
    pendingPlanKind: body.pendingPlanKind === 'upgrade_proration'
      || body.pendingPlanKind === 'upgrade_renewal'
      || body.pendingPlanKind === 'downgrade_renewal'
      ? body.pendingPlanKind : null,
    pendingPlanEffectiveAt: nullableString(body.pendingPlanEffectiveAt),
    prorationAmountCents: typeof body.prorationAmountCents === 'number'
      && Number.isInteger(body.prorationAmountCents)
      ? body.prorationAmountCents : null,
    cancelAtPeriodEnd: body.cancelAtPeriodEnd === true,
    cancellationEffectiveAt: nullableString(body.cancellationEffectiveAt)
  };
};

/**
 * Saúde da cobrança (etapa 4): GET /api/billing/health com a sessão do
 * dono. O servidor responde só booleanos de configuração (nunca valores
 * de chave/token); aqui a tela transforma "falta configuração" em alerta
 * humano. Qualquer falha de leitura vira null e nenhum alerta é mostrado —
 * a tela de planos continua funcionando como antes.
 */
export type BillingHealth = {
  ready: boolean;
  asaasApiKeyConfigured: boolean;
  asaasWebhookTokenConfigured: boolean;
  asaasEnvConfigured: boolean;
  asaasEnvValid: boolean;
  environment: 'sandbox' | 'production' | null;
  supabaseServerConfigured: boolean;
  billingRpcResponding: boolean;
  /** Catálogo por ciclo ativo (migração 082 aplicada). */
  pricingReady: boolean;
  founderOfferEndsAt: string | null;
  founderOfferActive: boolean;
};

const asBoolean = (value: unknown): boolean => value === true;

export const parseBillingHealth = (value: unknown): BillingHealth | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (typeof body.ready !== 'boolean') return null;
  return {
    ready: body.ready,
    asaasApiKeyConfigured: asBoolean(body.asaasApiKeyConfigured),
    asaasWebhookTokenConfigured: asBoolean(body.asaasWebhookTokenConfigured),
    asaasEnvConfigured: asBoolean(body.asaasEnvConfigured),
    asaasEnvValid: asBoolean(body.asaasEnvValid),
    environment: body.environment === 'sandbox' || body.environment === 'production'
      ? body.environment
      : null,
    supabaseServerConfigured: asBoolean(body.supabaseServerConfigured),
    billingRpcResponding: asBoolean(body.billingRpcResponding),
    pricingReady: asBoolean(body.pricingReady),
    founderOfferEndsAt: nullableString(body.founderOfferEndsAt),
    founderOfferActive: asBoolean(body.founderOfferActive)
  };
};

/**
 * Alerta humano quando a cobrança está indisponível por configuração.
 * Fala em linguagem de barbearia, sem nome de variável nem valor de
 * segredo; o passo a passo de correção fica em docs/billing-asaas.md.
 */
export const billingHealthAlert = (health: BillingHealth | null): string | null => {
  if (!health || health.ready) return null;
  const missing: string[] = [];
  if (!health.asaasApiKeyConfigured) missing.push('a chave de cobrança');
  if (!health.asaasWebhookTokenConfigured) missing.push('a confirmação automática de pagamento');
  if (!health.asaasEnvValid) missing.push('o ambiente de cobrança válido');
  if (!health.billingRpcResponding) missing.push('a ligação com o banco de dados');
  if (!health.pricingReady) missing.push('a ativação da nova tabela de planos');
  const detail = missing.length > 0 ? ` Falta configurar ${missing.join(', ')}.` : '';
  return `A cobrança ainda não está ativada por completo nesta barbearia.${detail} `
    + 'Nada foi cobrado e a agenda segue funcionando normalmente. '
    + 'Quem cuida do sistema precisa conferir a configuração do servidor e publicar de novo.';
};

export const getBillingHealth = async (
  fetchFn: typeof fetch = fetch
): Promise<BillingHealth | null> => {
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) return null;
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) return null;

  try {
    const response = await fetchFn('/api/billing/health', {
      method: 'GET',
      headers: { authorization: `Bearer ${accessToken}` }
    });
    // 503 também traz o diagnóstico (falta configuração); 401/403, não.
    if (response.status !== 200 && response.status !== 503) return null;
    return parseBillingHealth(await response.json().catch(() => null));
  } catch {
    return null;
  }
};

/**
 * Histórico de cobranças do dono (fase 2): GET /api/billing/history com a
 * sessão do dono. O servidor deriva a barbearia do perfil e devolve só
 * cobranças sanitizadas da própria assinatura; aqui validamos de novo o
 * formato antes de mostrar. Qualquer falha vira null e a tela simplesmente
 * não mostra a seção — nunca quebra a tela de planos.
 */
export type BillingCharge = {
  id: string;
  dueDate: string;
  paymentDate: string | null;
  valueCents: number;
  status: string;
  billingType: 'PIX' | 'CREDIT_CARD' | null;
  invoiceUrl: string | null;
};

const CHARGE_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CHARGE_STATUS = /^[A-Z][A-Z0-9_]{0,39}$/;

export const parseBillingCharges = (value: unknown): BillingCharge[] | null => {
  if (!value || typeof value !== 'object') return null;
  const charges = (value as { charges?: unknown }).charges;
  if (!Array.isArray(charges)) return null;
  const parsed: BillingCharge[] = [];
  for (const item of charges.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const charge = item as Record<string, unknown>;
    if (typeof charge.id !== 'string' || !charge.id) continue;
    if (typeof charge.dueDate !== 'string' || !CHARGE_DATE.test(charge.dueDate)) continue;
    if (typeof charge.valueCents !== 'number' || !Number.isInteger(charge.valueCents)
      || charge.valueCents < 0) continue;
    if (typeof charge.status !== 'string' || !CHARGE_STATUS.test(charge.status)) continue;
    parsed.push({
      id: charge.id,
      dueDate: charge.dueDate,
      paymentDate: typeof charge.paymentDate === 'string'
        && CHARGE_DATE.test(charge.paymentDate) ? charge.paymentDate : null,
      valueCents: charge.valueCents,
      status: charge.status,
      billingType: charge.billingType === 'PIX' || charge.billingType === 'CREDIT_CARD'
        ? charge.billingType : null,
      invoiceUrl: sanitizeInvoiceUrl(charge.invoiceUrl)
    });
  }
  return parsed;
};

export const getBillingHistory = async (
  fetchFn: typeof fetch = fetch
): Promise<BillingCharge[] | null> => {
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) return null;
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) return null;

  try {
    const response = await fetchFn('/api/billing/history', {
      method: 'GET',
      headers: { authorization: `Bearer ${accessToken}` }
    });
    if (!response.ok) return null;
    return parseBillingCharges(await response.json().catch(() => null));
  } catch {
    return null;
  }
};

