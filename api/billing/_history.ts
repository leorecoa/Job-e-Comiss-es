import { AsaasError, createAsaasClient, getAsaasConfig } from './_asaas.js';
import { reconcileCharges } from './_charges.js';
import { authenticateOwner, callBillingRpc, jsonResponse } from './_shared.js';

/**
 * Histórico de cobranças do dono (fase 2): GET /api/billing/history.
 *
 * Segurança/isolamento:
 * - Sessão Supabase validada no servidor; a barbearia e a assinatura são
 *   derivadas do perfil do dono (billing_owner_context). Nenhum id de
 *   barbearia/assinatura é aceito da requisição (query/corpo ignorados),
 *   então um dono nunca lê o histórico de outra barbearia.
 * - As cobranças vêm do Asaas já sanitizadas (api/billing/_asaas.ts):
 *   vencimento, valor, estado, forma e fatura hospedada. Sem dado de
 *   cartão, CPF ou cliente.
 * - Sem chave Asaas: 503 BILLING_UNAVAILABLE (nada muda no app). Sem
 *   assinatura ainda: lista vazia, sem erro.
 */

type OwnerContext = {
  barbershop_id: string;
  subscription: { asaas_subscription_id: string | null } | null;
};

export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const config = getAsaasConfig();
  if (!config) return jsonResponse({ code: 'BILLING_UNAVAILABLE' }, 503);

  const user = await authenticateOwner(request);
  if (!user) return jsonResponse({ code: 'BILLING_UNAUTHORIZED' }, 401);

  const contextResult = await callBillingRpc<OwnerContext>('billing_owner_context', {
    p_user_id: user.id
  });
  if (contextResult.errorCode) {
    return jsonResponse({ code: 'BILLING_UNAVAILABLE' }, 503);
  }
  const context = contextResult.data;
  if (!context) return jsonResponse({ code: 'BILLING_FORBIDDEN' }, 403);

  const subscriptionId = context.subscription?.asaas_subscription_id;
  if (!subscriptionId) return jsonResponse({ charges: [] }, 200);

  try {
    const charges = await createAsaasClient(config)
      .listSubscriptionPayments(subscriptionId);
    // Reconciliação do livro de cobranças com o provedor. A barbearia
    // vem do contexto do dono; falha de gravação não bloqueia a tela.
    await reconcileCharges(subscriptionId, context.barbershop_id, charges);
    return jsonResponse({ charges }, 200);
  } catch (error) {
    if (error instanceof AsaasError) {
      return jsonResponse({ code: 'BILLING_PROVIDER_ERROR' }, 502);
    }
    return jsonResponse({ code: 'BILLING_UNAVAILABLE' }, 503);
  }
}
