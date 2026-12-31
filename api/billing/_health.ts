import { getAsaasConfig } from './_asaas.js';
import {
  authenticateOwner,
  callBillingRpc,
  getSupabaseServerCredentials,
  jsonResponse
} from './_shared.js';
import type { OwnerContext } from './_billingTypes.js';
import { canSubscribeBillingTestPlan } from './_testPlan.js';

/**
 * Saúde da cobrança (etapa 4 das pendências): diagnóstico para o dono sem
 * vazar segredo.
 *
 * - Só o dono autenticado consulta (sessão Supabase validada no servidor,
 *   tenant derivado do perfil por billing_owner_context — a mesma RPC da
 *   assinatura, então a resposta também prova que a RPC de cobrança
 *   responde). Sem sessão válida: 401, sem nenhum dado de configuração.
 * - A resposta traz apenas booleanos ("configurado ou não"), o nome do
 *   ambiente (sandbox/production, que não é segredo) e se a RPC responde.
 *   Valor de chave, token ou credencial nunca entra no corpo, em log ou em
 *   mensagem de erro.
 * - `ready` é o que a tela de planos usa para o alerta humano: chave do
 *   Asaas válida, token do webhook presente e RPC respondendo.
 *   `ASAAS_ENV` ausente não derruba o `ready` porque o padrão seguro é
 *   sandbox (ver getAsaasConfig); ambiente inválido derruba, porque aí a
 *   configuração do Asaas é recusada por inteiro (fail-closed).
 * - HTTP 200 quando `ready`, 503 quando falta configuração — o corpo tem o
 *   mesmo formato nos dois casos para a tela mostrar o alerta.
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
  /** Plano interno de validação liberado para esta barbearia (071). */
  testPlanAvailable: boolean;
};

export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const user = await authenticateOwner(request);
  if (!user) return jsonResponse({ code: 'BILLING_UNAUTHORIZED' }, 401);

  const contextResult = await callBillingRpc<OwnerContext>(
    'billing_owner_context',
    { p_user_id: user.id }
  );
  const billingRpcResponding = !contextResult.errorCode;
  if (billingRpcResponding && !contextResult.data) {
    // RPC respondeu, mas quem chamou não é dono de barbearia nenhuma.
    return jsonResponse({ code: 'BILLING_FORBIDDEN' }, 403);
  }

  const rawEnvironment = process.env.ASAAS_ENV?.trim().toLowerCase() || '';
  const asaasEnvValid = rawEnvironment === ''
    || rawEnvironment === 'sandbox'
    || rawEnvironment === 'production';
  const health: BillingHealth = {
    ready: false,
    asaasApiKeyConfigured: Boolean(process.env.ASAAS_API_KEY?.trim()),
    asaasWebhookTokenConfigured: Boolean(process.env.ASAAS_WEBHOOK_TOKEN?.trim()),
    asaasEnvConfigured: rawEnvironment !== '',
    asaasEnvValid,
    environment: asaasEnvValid
      ? (rawEnvironment === 'production' ? 'production' : 'sandbox')
      : null,
    supabaseServerConfigured: getSupabaseServerCredentials() !== null,
    billingRpcResponding,
    testPlanAvailable: Boolean(contextResult.data
      && canSubscribeBillingTestPlan(contextResult.data))
  };
  health.ready = getAsaasConfig() !== null
    && health.asaasWebhookTokenConfigured
    && health.billingRpcResponding;

  return jsonResponse(health, health.ready ? 200 : 503);
}
