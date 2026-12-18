import {
  authenticateOwner as authenticateSession,
  callBillingRpc as callServerRpc,
  jsonResponse
} from '../billing/_shared.js';
import { buildSupportOverview, supportRpcStatus } from './_support.js';

/**
 * Lista de barbearias para atendimento (fase 4):
 * GET /api/support/overview?q=termo.
 *
 * Segurança/isolamento:
 * - Sessão Supabase validada no servidor; o user id validado é a única
 *   identidade — nenhum id de usuário é aceito da requisição.
 * - Quem decide é o banco: a RPC platform_support_overview (migração
 *   048, só service_role) aceita super_admin/support e devolve
 *   `forbidden` para proprietário/barbeiro comum (403, nenhum dado,
 *   tentativa auditada).
 * - Sem sessão: 401. Sem a migração 048: 503 SUPPORT_UNAVAILABLE.
 * - A resposta não traz preço, MRR, forma de pagamento, evento de
 *   pagamento nem dado de cliente da barbearia.
 */

const MAX_SEARCH_LENGTH = 120;

export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const user = await authenticateSession(request);
  if (!user) return jsonResponse({ code: 'SUPPORT_UNAUTHORIZED' }, 401);

  const search = (new URL(request.url).searchParams.get('q') || '')
    .slice(0, MAX_SEARCH_LENGTH);

  const result = await callServerRpc<unknown>('platform_support_overview', {
    p_user_id: user.id,
    p_search: search || null
  });
  if (result.errorCode) {
    return jsonResponse({ code: 'SUPPORT_UNAVAILABLE' }, 503);
  }
  if (supportRpcStatus(result.data) === 'forbidden') {
    return jsonResponse({ code: 'SUPPORT_FORBIDDEN' }, 403);
  }

  const overview = buildSupportOverview(result.data, search);
  if (!overview) {
    return jsonResponse({ code: 'SUPPORT_UNAVAILABLE' }, 503);
  }
  return jsonResponse(overview, 200);
}
