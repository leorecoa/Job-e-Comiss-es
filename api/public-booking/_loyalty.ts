import { createHash } from 'node:crypto';
import { callBookingRpc, jsonResponse } from './_shared.js';
import { checkRateLimit, clientRateKey } from './_rateLimit.js';

// Leitura pública do cartão de selos pelo token do link do cliente.
// O token chega no corpo da requisição, vira resumo SHA-256 aqui e só o
// resumo consulta o banco: token errado, programa desligado ou migração
// ainda não aplicada devolvem o mesmo "não encontrado/indisponível",
// sem enumerar clientes nem barbearias.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405, 'no-store');
  }
  let token = '';
  try {
    const body: unknown = await request.json();
    if (body && typeof body === 'object' && 'token' in body) {
      const value = (body as { token?: unknown }).token;
      token = typeof value === 'string' ? value : '';
    }
  } catch {
    token = '';
  }
  if (!checkRateLimit(clientRateKey(request, 'loyalty'), 60, 60_000)) {
    return jsonResponse({ code: 'RATE_LIMITED' }, 429, 'no-store');
  }
  if (!TOKEN_PATTERN.test(token)) {
    return jsonResponse({ code: 'LOYALTY_CARD_NOT_FOUND' }, 404, 'no-store');
  }
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const result = await callBookingRpc<unknown>(
    'get_loyalty_card_by_token_hash',
    { p_public_token_hash: tokenHash }
  );
  if (result.errorCode) {
    // Antes da migração a função não existe: indisponível claro, nunca
    // sucesso falso nem dado inventado.
    return jsonResponse({ code: 'LOYALTY_UNAVAILABLE' }, 503, 'no-store');
  }
  if (!result.data || typeof result.data !== 'object') {
    return jsonResponse({ code: 'LOYALTY_CARD_NOT_FOUND' }, 404, 'no-store');
  }
  return jsonResponse({ card: result.data }, 200, 'no-store');
}
