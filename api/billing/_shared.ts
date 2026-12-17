/**
 * Apoio dos endpoints de cobrança (servidor). Mesmo padrão do public-booking:
 * credenciais só de variáveis de servidor, RPCs service_role, respostas JSON
 * sem cache e erros sanitizados (código estável, sem detalhe interno).
 */

const SUPABASE_TIMEOUT_MS = 8_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const jsonResponse = (body: unknown, status: number): Response => new Response(
  JSON.stringify(body),
  {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
      'x-content-type-options': 'nosniff'
    }
  }
);

export const getSupabaseServerCredentials = (): { url: string; key: string } | null => {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? { url: url.replace(/\/$/, ''), key } : null;
};

export type RpcResult<T> = { data: T | null; errorCode?: string };

const BILLING_ERROR_CODES = [
  'BILLING_SUBSCRIPTION_INVALID',
  'BILLING_PLAN_NOT_SELLABLE',
  'BILLING_BARBER_LIMIT_EXCEEDED',
  'BILLING_SUBSCRIPTION_NOT_FOUND',
  'BILLING_WEBHOOK_EVENT_INVALID'
] as const;

export const callBillingRpc = async <T>(
  name: string,
  payload: Record<string, unknown>
): Promise<RpcResult<T>> => {
  const credentials = getSupabaseServerCredentials();
  if (!credentials) return { data: null, errorCode: 'BILLING_UNAVAILABLE' };

  try {
    const response = await fetch(`${credentials.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: credentials.key,
        authorization: `Bearer ${credentials.key}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS)
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const serialized = JSON.stringify(body ?? '');
      const code = BILLING_ERROR_CODES.find((candidate) => serialized.includes(candidate));
      return { data: null, errorCode: code || 'BILLING_UNAVAILABLE' };
    }
    return { data: body as T };
  } catch {
    return { data: null, errorCode: 'BILLING_UNAVAILABLE' };
  }
};

export type AuthenticatedUser = { id: string; email: string | null };

/**
 * Valida a sessão Supabase do dono no servidor (GET /auth/v1/user com o JWT
 * do navegador). O tenant nunca vem do corpo da requisição: é derivado do
 * perfil pela RPC billing_owner_context.
 */
export const authenticateOwner = async (request: Request): Promise<AuthenticatedUser | null> => {
  const credentials = getSupabaseServerCredentials();
  if (!credentials) return null;
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.toLowerCase().startsWith('bearer ')
    ? authorization.slice(7).trim()
    : '';
  if (!token || token.length > 4096) return null;

  try {
    const response = await fetch(`${credentials.url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: credentials.key,
        authorization: `Bearer ${token}`
      },
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS)
    });
    if (!response.ok) return null;
    const body = await response.json().catch(() => null) as {
      id?: unknown;
      email?: unknown;
    } | null;
    if (!body || typeof body.id !== 'string' || !UUID_PATTERN.test(body.id)) return null;
    return {
      id: body.id,
      email: typeof body.email === 'string' && body.email.length <= 254 ? body.email : null
    };
  } catch {
    return null;
  }
};

export const readJsonBody = async (
  request: Request,
  maxBytes: number
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> => {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return { ok: false, response: jsonResponse({ code: 'INVALID_CONTENT_TYPE' }, 415) };
  }
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength > maxBytes) {
    return { ok: false, response: jsonResponse({ code: 'INVALID_PAYLOAD' }, 413) };
  }
  const rawBody = await request.text().catch(() => '');
  if (!rawBody || new TextEncoder().encode(rawBody).byteLength > maxBytes) {
    return { ok: false, response: jsonResponse({ code: 'INVALID_PAYLOAD' }, 400) };
  }
  try {
    return { ok: true, value: JSON.parse(rawBody) };
  } catch {
    return { ok: false, response: jsonResponse({ code: 'INVALID_JSON' }, 400) };
  }
};

/** CPF (11) ou CNPJ (14) com dígitos verificadores; retorna só os dígitos. */
export const normalizeCpfCnpj = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length > 32) return null;
  if (!/^[\d.\-/ ]+$/.test(value.trim())) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length !== 11 && digits.length !== 14) return null;
  if (/^(\d)\1+$/.test(digits)) return null;

  const checkDigit = (length: number): boolean => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) {
      const weight = digits.length === 11
        ? length + 1 - index
        : ((length - index + 7) % 8) + 2;
      sum += Number(digits[index]) * weight;
    }
    const remainder = (sum * 10) % 11;
    return (remainder === 10 ? 0 : remainder) === Number(digits[length]);
  };

  const firstLength = digits.length - 2;
  return checkDigit(firstLength) && checkDigit(firstLength + 1) ? digits : null;
};
