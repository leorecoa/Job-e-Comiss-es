import {
  authenticateOwner as authenticateSession,
  callBillingRpc as callServerRpc,
  jsonResponse
} from '../billing/_shared.js';

/**
 * Papel de plataforma da sessão (fase 4): GET /api/support/session.
 *
 * Serve só para a interface decidir se mostra o atalho "Suporte" e
 * qual papel exibir. Responde apenas o estado do próprio usuário
 * (`super_admin`, `support` ou null) — nunca lista a equipe e não
 * concede acesso a dado nenhum: cada leitura/ação é decidida de novo
 * pela RPC no banco. Sem sessão: 401. Sem a migração 048: papel null
 * (o atalho não aparece e nada quebra).
 */
export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const user = await authenticateSession(request);
  if (!user) return jsonResponse({ code: 'SUPPORT_UNAUTHORIZED' }, 401);

  const result = await callServerRpc<string>('platform_staff_role', {
    p_user_id: user.id
  });
  const role = result.data === 'super_admin' || result.data === 'support'
    ? result.data
    : null;
  return jsonResponse({ role }, 200);
}
