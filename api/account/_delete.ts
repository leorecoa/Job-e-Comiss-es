/**
 * Exclusão da própria conta: POST /api/account/delete.
 *
 * A identidade vem só da sessão validada no servidor; nenhum id de
 * usuário é aceito do corpo. A confirmação é forte: a palavra EXCLUIR
 * mais a senha atual, conferida no provedor de autenticação antes de
 * qualquer exclusão. A senha nunca é gravada nem registrada.
 *
 * Sequência: função transacional no banco (apaga/anonimiza), purga dos
 * arquivos de imagem e exclusão do usuário de autenticação. Sem a
 * migração da função, responde 503 sem apagar nada. Falha depois do
 * banco responde 502 e repetir a chamada conclui, porque a função é
 * idempotente e o prefixo de arquivos é determinístico.
 */
import {
  authenticateOwner,
  deleteAuthUserById,
  deleteOwnAccountData,
  getSupabaseServerCredentials,
  jsonResponse,
  purgeBrandingStorage,
  readJsonBody,
  verifyAccountPassword
} from '../billing/_shared.js';

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const parsed = await readJsonBody(request, 2_048);
  if (!parsed.ok) return parsed.response;
  const body = parsed.value as Record<string, unknown> | null;
  const keys = body && typeof body === 'object' ? Object.keys(body) : [];
  if (!body || keys.some((key) => key !== 'confirmation' && key !== 'password')
    || body.confirmation !== 'EXCLUIR'
    || typeof body.password !== 'string'
    || body.password.length === 0
    || body.password.length > 256) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_INVALID_INPUT' }, 400);
  }

  if (!getSupabaseServerCredentials()) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_UNAVAILABLE' }, 503);
  }

  const user = await authenticateOwner(request);
  if (!user || !user.email) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_UNAUTHORIZED' }, 401);
  }

  const passwordOk = await verifyAccountPassword(
    user.email,
    body.password as string,
    user.id
  );
  if (!passwordOk) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_PASSWORD_INVALID' }, 403);
  }

  const deletion = await deleteOwnAccountData(user.id);
  if (!deletion.ok) {
    return jsonResponse({ code: deletion.code }, deletion.status);
  }

  if (deletion.storagePrefix) {
    const purged = await purgeBrandingStorage(deletion.storagePrefix);
    if (!purged) {
      return jsonResponse({ code: 'ACCOUNT_DELETION_INCOMPLETE' }, 502);
    }
  }

  const authDeleted = await deleteAuthUserById(user.id);
  if (!authDeleted) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_INCOMPLETE' }, 502);
  }

  return jsonResponse({ deleted: true }, 200);
}
