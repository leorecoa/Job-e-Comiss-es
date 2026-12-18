import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import type { PlanCode } from '../utils/subscription';
import type { SubscriptionPaymentMethod } from './tenantCommercialRepository';

/**
 * Cobrança (E3): cliente do endpoint do dono POST /api/billing/subscription
 * (E2). A sessão Supabase vai no header; tenant, preço e limite são
 * derivados/validados no servidor. CPF/CNPJ é enviado só nesta chamada,
 * só quando o dono assina, e nunca é gravado no cliente (sem storage/log).
 * Sem chaves Asaas no servidor o endpoint responde 503
 * BILLING_UNAVAILABLE e a tela mostra "ainda não ativada", sem quebrar
 * nada (grandfather continua funcionando).
 */

export type BillingAction = 'subscribe' | 'change_plan' | 'cancel';

export type BillingActionInput = {
  action: BillingAction;
  planCode?: PlanCode;
  paymentMethod?: SubscriptionPaymentMethod;
  /** Só no ato de assinar; vai direto ao endpoint, nunca é persistido aqui. */
  cpfCnpj?: string;
};

export type BillingActionResult = {
  status: string;
  planCode: string;
  paymentMethod: SubscriptionPaymentMethod | null;
  priceCents: number | null;
  trialEndsAt: string | null;
  nextDueDate: string | null;
  /** Fatura hospedada do Asaas (Pix/cartão), quando o servidor retorna. */
  invoiceUrl: string | null;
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
  BILLING_SUBSCRIPTION_NOT_FOUND: 'Nenhuma assinatura encontrada para esta barbearia.',
  BILLING_PLAN_NOT_SELLABLE: 'Esse plano não está disponível para assinatura agora.',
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
    trialEndsAt: nullableString(body.trialEndsAt),
    nextDueDate: nullableString(body.nextDueDate),
    invoiceUrl: sanitizeInvoiceUrl(body.invoiceUrl)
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
    billingRpcResponding: asBoolean(body.billingRpcResponding)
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
