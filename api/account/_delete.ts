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
  if (parsed.ok === false) return parsed.response;
  const rawBody: unknown = parsed.value;
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_INVALID_INPUT' }, 400);
  }
  const body = rawBody as Record<string, unknown>;
  const confirmation: unknown = body.confirmation;
  const password: unknown = body.password;
  const hasUnexpectedKey = Object.keys(body).some(
    (key) => key !== 'confirmation' && key !== 'password'
  );
  const passwordValue = typeof password === 'string' ? password : '';
  if (hasUnexpectedKey
    || confirmation !== 'EXCLUIR'
    || passwordValue.length === 0
    || passwordValue.length > 256) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_INVALID_INPUT' }, 400);
  }

  if (!getSupabaseServerCredentials()) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_UNAVAILABLE' }, 503);
  }

  const user = await authenticateOwner(request);
  const email = user?.email;
  if (!user || !email) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_UNAUTHORIZED' }, 401);
  }

  const passwordOk = await verifyAccountPassword(email, passwordValue, user.id);
  if (!passwordOk) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_PASSWORD_INVALID' }, 403);
  }

  const deletion = await deleteOwnAccountData(user.id);
  if (deletion.ok === false) {
    return jsonResponse({ code: deletion.code }, deletion.status);
  }

  const storagePrefix = deletion.ok === true ? deletion.storagePrefix : null;
  if (storagePrefix) {
    const purged = await purgeBrandingStorage(storagePrefix);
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
