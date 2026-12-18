import {
  authenticateOwner as authenticateSession,
  callBillingRpc as callServerRpc,
  jsonResponse
} from '../billing/_shared.js';
import { buildSupportDetail, supportRpcStatus } from './_support.js';

/**
 * Detalhe de atendimento de uma barbearia (fase 4):
 * GET /api/support/barbershop?id=<uuid>.
 *
 * Usuários, barbeiros, convites, situação da assinatura (sem valores),
 * observações internas, histórico de ações e diagnóstico de acesso.
 * Sessão validada no servidor; papel conferido e leitura auditada pela
 * RPC platform_support_barbershop. Sem sessão: 401. Proprietário ou
 * barbeiro comum: 403 sem dado. Barbearia inexistente: 404. Sem a
 * migração 048: 503 SUPPORT_UNAVAILABLE.
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const user = await authenticateSession(request);
  if (!user) return jsonResponse({ code: 'SUPPORT_UNAUTHORIZED' }, 401);

  const barbershopId = new URL(request.url).searchParams.get('id') || '';
  if (!UUID_PATTERN.test(barbershopId)) {
    return jsonResponse({ code: 'SUPPORT_INVALID' }, 400);
  }

  const result = await callServerRpc<unknown>('platform_support_barbershop', {
    p_user_id: user.id,
    p_barbershop_id: barbershopId
  });
  if (result.errorCode) {
    return jsonResponse({ code: 'SUPPORT_UNAVAILABLE' }, 503);
  }
  const status = supportRpcStatus(result.data);
  if (status === 'forbidden') {
    return jsonResponse({ code: 'SUPPORT_FORBIDDEN' }, 403);
  }
  if (status === 'not_found') {
    return jsonResponse({ code: 'SUPPORT_NOT_FOUND' }, 404);
  }

  const detail = buildSupportDetail(result.data);
  if (!detail) {
    return jsonResponse({ code: 'SUPPORT_UNAVAILABLE' }, 503);
  }
  return jsonResponse(detail, 200);
}
