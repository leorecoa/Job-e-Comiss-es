const SUPABASE_TIMEOUT_MS = 8_000;

type RpcResult<T> = {
  data: T | null;
  errorCode?: string;
  /** Função/argumento ainda não existe no banco (código antes da migração). */
  missingFunction?: boolean;
};

const publicErrorCodes = [
  'PUBLIC_AVAILABILITY_INVALID_DATE',
  'PUBLIC_AVAILABILITY_INVALID_TENANT',
  'PUBLIC_AVAILABILITY_INVALID_BARBER',
  'PUBLIC_AVAILABILITY_INVALID_SERVICE',
  'PUBLIC_AVAILABILITY_TIMEZONE_REQUIRED',
  'PUBLIC_AVAILABILITY_SLOT_STEP_REQUIRED',
  'PUBLIC_AVAILABILITY_INVALID_BUSINESS_HOURS',
  'PUBLIC_APPOINTMENT_INVALID_TENANT',
  'PUBLIC_APPOINTMENT_INVALID_BARBER',
  'PUBLIC_APPOINTMENT_INACTIVE_BARBER',
  'PUBLIC_APPOINTMENT_INVALID_SERVICE',
  'PUBLIC_APPOINTMENT_INACTIVE_SERVICE',
  'PUBLIC_APPOINTMENT_INVALID_TIME',
  'PUBLIC_APPOINTMENT_INVALID_INPUT',
  'PUBLIC_APPOINTMENT_RATE_LIMITED',
  'PUBLIC_APPOINTMENT_ACTIVE_LIMIT',
  'PUBLIC_APPOINTMENT_SLOT_CONFLICT',
  'PUBLIC_APPOINTMENT_COMMERCIAL_UNAVAILABLE',
  'PUBLIC_APPOINTMENT_IDEMPOTENCY_CONFLICT'
] as const;

export const getServerCredentials = (): { url: string; key: string } | null => {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? { url: url.replace(/\/$/, ''), key } : null;
};

const findPublicErrorCode = (value: unknown): string | undefined => {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return publicErrorCodes.find((code) => serialized.includes(code));
};

export const callBookingRpc = async <T>(
  name: string,
  payload: Record<string, unknown>,
  query?: Record<string, string>
): Promise<RpcResult<T>> => {
  const credentials = getServerCredentials();
  if (!credentials) return { data: null, errorCode: 'PUBLIC_BOOKING_UNAVAILABLE' };

  try {
    const suffix = query ? `?${new URLSearchParams(query).toString()}` : '';
    const response = await fetch(`${credentials.url}/rest/v1/rpc/${name}${suffix}`, {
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
      return {
        data: null,
        errorCode: findPublicErrorCode(body) || 'PUBLIC_BOOKING_UNAVAILABLE',
        missingFunction: serialized.includes('PGRST202')
          || serialized.includes('Could not find the function')
      };
    }

    return { data: body as T };
  } catch {
    return { data: null, errorCode: 'PUBLIC_BOOKING_UNAVAILABLE' };
  }
};

/**
 * Leitura completa de uma função que devolve lista, em lotes de 1000
 * (limite de linhas por resposta do PostgREST). Sem paginação, os
 * horários futuros ocupados além do milésimo somem da página pública
 * e o horário aparece livre. `order` precisa ser estável, com
 * desempate, para nenhum registro repetir ou sumir entre lotes.
 * Erro em qualquer lote devolve o erro, nunca lista parcial.
 */
export const BOOKING_RPC_PAGE_SIZE = 1000;

export const callBookingRpcPaged = async (
  name: string,
  payload: Record<string, unknown>,
  order: string
): Promise<RpcResult<unknown[]>> => {
  const rows: unknown[] = [];
  let offset = 0;

  for (;;) {
    const result = await callBookingRpc<unknown>(name, payload, {
      order,
      limit: String(BOOKING_RPC_PAGE_SIZE),
      offset: String(offset)
    });
    if (result.errorCode) return { data: null, errorCode: result.errorCode };
    if (!Array.isArray(result.data)) {
      return { data: null, errorCode: 'PUBLIC_BOOKING_UNAVAILABLE' };
    }
    rows.push(...result.data);
    if (result.data.length < BOOKING_RPC_PAGE_SIZE) return { data: rows };
    offset += BOOKING_RPC_PAGE_SIZE;
  }
};

export const jsonResponse = (body: unknown, status: number, cacheControl: string): Response => new Response(
  JSON.stringify(body),
  {
    status,
    headers: {
      'cache-control': cacheControl,
      'content-type': 'application/json; charset=utf-8',
      'x-content-type-options': 'nosniff'
    }
  }
);

export const statusForPublicCode = (code: string): number => {
  if (code === 'PUBLIC_APPOINTMENT_RATE_LIMITED') return 429;
  if (code === 'PUBLIC_APPOINTMENT_SLOT_CONFLICT' || code === 'PUBLIC_APPOINTMENT_ACTIVE_LIMIT'
    || code === 'PUBLIC_APPOINTMENT_COMMERCIAL_UNAVAILABLE'
    || code === 'PUBLIC_APPOINTMENT_IDEMPOTENCY_CONFLICT') return 409;
  if (code === 'PUBLIC_BOOKING_UNAVAILABLE') return 503;
  return 400;
};
