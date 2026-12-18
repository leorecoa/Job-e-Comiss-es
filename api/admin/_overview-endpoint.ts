import {
  authenticateOwner as authenticateSession,
  callBillingRpc as callServerRpc,
  jsonResponse
} from '../billing/_shared.js';
import { buildPlatformAdminOverview } from './_overview.js';

/**
 * Visão global do Super Admin (fase 3): GET /api/admin/overview?q=termo.
 *
 * Segurança/isolamento:
 * - Sessão Supabase validada no servidor; o user id validado é o único
 *   dado de identidade — nenhum id de barbearia/usuário é aceito da
 *   requisição, então não há como pedir a visão "como outra pessoa".
 * - Quem decide é o banco: a RPC platform_admin_overview (migração 047,
 *   só service_role) confere platform_admins e retorna null para quem
 *   não é super admin (dono/barbeiro comum recebe 403 e nenhum dado).
 * - Sem sessão: 401. Sem a migração 047 aplicada (ou sem credenciais de
 *   servidor): 503 ADMIN_UNAVAILABLE e o restante do app não muda.
 * - Toda leitura (e tentativa negada) fica na auditoria administrativa.
 * - A resposta não traz IDs do Asaas, CPF, cartão nem chave alguma.
 */

const MAX_SEARCH_LENGTH = 120;

export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const user = await authenticateSession(request);
  if (!user) return jsonResponse({ code: 'ADMIN_UNAUTHORIZED' }, 401);

  const search = (new URL(request.url).searchParams.get('q') || '')
    .slice(0, MAX_SEARCH_LENGTH);

  const result = await callServerRpc<unknown>('platform_admin_overview', {
    p_user_id: user.id,
    p_search: search || null
  });
  if (result.errorCode) {
    return jsonResponse({ code: 'ADMIN_UNAVAILABLE' }, 503);
  }
  if (!result.data) {
    return jsonResponse({ code: 'ADMIN_FORBIDDEN' }, 403);
  }

  const overview = buildPlatformAdminOverview(result.data, search);
  if (!overview) {
    return jsonResponse({ code: 'ADMIN_UNAVAILABLE' }, 503);
  }
  return jsonResponse(overview, 200);
}
