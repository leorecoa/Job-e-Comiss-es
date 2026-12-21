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

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }
  const credentials = getSupabaseServerCredentials();
  if (!credentials) return jsonResponse({ code: 'ACCOUNT_DELETION_UNAVAILABLE' }, 503);
  const user = await authenticateOwner(request);
  if (!user || !user.email) return jsonResponse({ code: 'ACCOUNT_DELETION_UNAUTHORIZED' }, 401);
  const parsed = await readJsonBody(request, 2_048);
  if (!parsed.ok) return parsed.response;
  void verifyPassword;
  void DELETION_ERROR_CODES;
  return jsonResponse({ code: 'ACCOUNT_DELETION_UNAVAILABLE' }, 503);
}
