import {
  authenticateOwner as authenticateSession,
  callBillingRpc as callServerRpc,
  jsonResponse
} from '../billing/_shared.js';

/**
 * Checagem leve do Super Admin (fase 3): GET /api/admin/session.
 *
 * Serve só para a interface decidir se mostra o atalho do painel global.
 * Responde apenas o estado do próprio usuário da sessão validada
 * (`isSuperAdmin` verdadeiro/falso) — nunca lista administradores e não
 * concede acesso a dado nenhum: a visão global continua decidida pela
 * RPC platform_admin_overview a cada leitura. Sem sessão: 401. Sem a
 * migração 047: `isSuperAdmin` falso (o atalho simplesmente não aparece
 * e nada quebra).
 */
export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const user = await authenticateSession(request);
  if (!user) return jsonResponse({ code: 'ADMIN_UNAUTHORIZED' }, 401);

  const result = await callServerRpc<boolean>('platform_admin_check', {
    p_user_id: user.id
  });
  return jsonResponse({ isSuperAdmin: result.data === true }, 200);
}
