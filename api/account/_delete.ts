/**
 * Exclusão da própria conta: POST /api/account/delete.
 *
 * A identidade vem só da sessão validada no servidor; nenhum id de
 * usuário é aceito do corpo. A confirmação é forte: a palavra EXCLUIR
 * mais a senha atual, conferida no provedor de autenticação antes de
 * qualquer exclusão. A senha nunca é gravada nem registrada.
 *
 * Sequência: função transacional no banco (apaga/anonimiza), purga dos
 * arquivos de imagem da barbearia/profissional e exclusão do usuário de
 * autenticação. Sem a migração da função, responde 503 sem apagar nada.
 * Falha depois do banco responde 502 e repetir a chamada conclui, porque
 * a função é idempotente e o prefixo de arquivos é determinístico.
 */
import {
  authenticateOwner,
  getSupabaseServerCredentials,
  jsonResponse,
  readJsonBody
} from '../billing/_shared.js';

const TIMEOUT_MS = 8_000;
const BRANDING_BUCKET = 'barbershop-branding';
const DELETION_ERROR_CODES = [
  'ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE',
  'ACCOUNT_DELETION_OTHER_OWNER',
  'ACCOUNT_DELETION_INVALID'
] as const;

type Credentials = { url: string; key: string };

const serverHeaders = (credentials: Credentials): Record<string, string> => ({
  apikey: credentials.key,
  authorization: `Bearer ${credentials.key}`,
  'content-type': 'application/json'
});

const verifyPassword = async (
  credentials: Credentials,
  email: string,
  password: string,
  userId: string
): Promise<boolean> => {
  try {
    const response = await fetch(
      `${credentials.url}/auth/v1/token?grant_type=password`,
      {
        method: 'POST',
        headers: serverHeaders(credentials),
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    );
    if (!response.ok) return false;
    const body = await response.json().catch(() => null) as {
      user?: { id?: unknown };
    } | null;
    return body?.user?.id === userId;
  } catch {
    return false;
  }
};

type DeletionResult = {
  result?: unknown;
  storage_prefix?: unknown;
};

const callDeletionRpc = async (
  credentials: Credentials,
  userId: string
): Promise<{ data: DeletionResult } | { errorCode: string; status: number }> => {
  let response: Response;
  try {
    response = await fetch(
      `${credentials.url}/rest/v1/rpc/delete_own_account_data`,
      {
        method: 'POST',
        headers: serverHeaders(credentials),
        body: JSON.stringify({ p_user_id: userId }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    );
  } catch {
    return { errorCode: 'ACCOUNT_DELETION_UNAVAILABLE', status: 503 };
  }
  const body = await response.json().catch(() => null) as
    | DeletionResult
    | { message?: unknown; code?: unknown }
    | null;
  if (!response.ok) {
    const serialized = JSON.stringify(body ?? '');
    const code = DELETION_ERROR_CODES.find((candidate) =>
      serialized.includes(candidate)
    );
    if (code === 'ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE'
      || code === 'ACCOUNT_DELETION_OTHER_OWNER') {
      return { errorCode: code, status: 409 };
    }
    // Função ausente (migração ainda não aplicada) ou falha do banco:
    // nada foi apagado e a tela orienta o canal alternativo.
    return { errorCode: 'ACCOUNT_DELETION_UNAVAILABLE', status: 503 };
  }
  return { data: (body ?? {}) as DeletionResult };
};

const listStoragePaths = async (
  credentials: Credentials,
  prefix: string,
  depth: number
): Promise<string[] | null> => {
  if (depth > 4) return [];
  let response: Response;
  try {
    response = await fetch(
      `${credentials.url}/storage/v1/object/list/${BRANDING_BUCKET}`,
      {
        method: 'POST',
        headers: serverHeaders(credentials),
        body: JSON.stringify({ prefix, limit: 1000, offset: 0 }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    );
  } catch {
    return null;
  }
  if (!response.ok) return null;
  const entries = await response.json().catch(() => null) as Array<{
    name?: unknown;
    id?: unknown;
  }> | null;
  if (!Array.isArray(entries)) return null;

  const paths: string[] = [];
  for (const entry of entries) {
    if (typeof entry.name !== 'string' || !entry.name) continue;
    const path = `${prefix}/${entry.name}`;
    if (entry.id) {
      paths.push(path);
    } else {
      const nested = await listStoragePaths(credentials, path, depth + 1);
      if (nested === null) return null;
      paths.push(...nested);
    }
  }
  return paths;
};

const purgeStorage = async (
  credentials: Credentials,
  prefix: string
): Promise<boolean> => {
  const paths = await listStoragePaths(credentials, prefix, 0);
  if (paths === null) return false;
  if (paths.length === 0) return true;
  try {
    const response = await fetch(
      `${credentials.url}/storage/v1/object/${BRANDING_BUCKET}`,
      {
        method: 'DELETE',
        headers: serverHeaders(credentials),
        body: JSON.stringify({ prefixes: paths }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    );
    return response.ok;
  } catch {
    return false;
  }
};

const deleteAuthUser = async (
  credentials: Credentials,
  userId: string
): Promise<boolean> => {
  try {
    const response = await fetch(
      `${credentials.url}/auth/v1/admin/users/${userId}`,
      {
        method: 'DELETE',
        headers: serverHeaders(credentials),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    );
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
};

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

  const credentials = getSupabaseServerCredentials();
  if (!credentials) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_UNAVAILABLE' }, 503);
  }

  const user = await authenticateOwner(request);
  if (!user || !user.email) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_UNAUTHORIZED' }, 401);
  }

  const passwordOk = await verifyPassword(
    credentials,
    user.email,
    body.password as string,
    user.id
  );
  if (!passwordOk) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_PASSWORD_INVALID' }, 403);
  }

  const deletion = await callDeletionRpc(credentials, user.id);
  if ('errorCode' in deletion) {
    return jsonResponse({ code: deletion.errorCode }, deletion.status);
  }

  const prefix = deletion.data.storage_prefix;
  if (typeof prefix === 'string' && prefix) {
    const purged = await purgeStorage(credentials, prefix);
    if (!purged) {
      return jsonResponse({ code: 'ACCOUNT_DELETION_INCOMPLETE' }, 502);
    }
  }

  const authDeleted = await deleteAuthUser(credentials, user.id);
  if (!authDeleted) {
    return jsonResponse({ code: 'ACCOUNT_DELETION_INCOMPLETE' }, 502);
  }

  return jsonResponse({ deleted: true }, 200);
}
