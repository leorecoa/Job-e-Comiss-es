import {
  authenticateOwner as authenticateSession,
  callBillingRpc as callServerRpc,
  jsonResponse,
  readJsonBody
} from '../billing/_shared.js';
import { supportRpcStatus } from './_support.js';

/**
 * Ações de suporte (fase 4): POST /api/support/action.
 *
 * A lista de ações é fechada e curta, de propósito:
 *   add_note           observação interna de atendimento;
 *   resend_invitation  reemite convite de equipe (token novo de 48h);
 *   unblock            reativa barbearia/perfil/barbeiro inativo, com
 *                      motivo obrigatório.
 * Qualquer outra ação — financeira, exclusão de dados, concessão de
 * privilégio — é recusada aqui com 400 antes de tocar o banco, e nem
 * existe RPC para ela. Reenvio e desbloqueio exigem `confirm: true`
 * (a tela confirma antes). Sessão validada no servidor; papel,
 * isolamento por barbearia e auditoria são decididos pela RPC
 * (service_role). Sem sessão: 401. Sem papel de plataforma: 403.
 * Sem a migração 048: 503 SUPPORT_UNAVAILABLE. O token do convite
 * volta uma única vez nesta resposta e nunca é registrado em log.
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 8_192;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const asUuid = (value: unknown): string | null =>
  typeof value === 'string' && UUID_PATTERN.test(value) ? value : null;

const asTrimmed = (value: unknown, maxLength: number): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= maxLength ? trimmed : null;
};

type SupportActionRequest =
  | { action: 'add_note'; barbershopId: string; body: string }
  | { action: 'resend_invitation'; invitationId: string }
  | {
      action: 'unblock';
      barbershopId: string;
      targetType: 'barbershop' | 'profile' | 'barber';
      targetId: string;
      reason: string;
    };

/** Validação fechada do corpo; null = recusar sem chamar o banco. */
export const parseSupportAction = (value: unknown): SupportActionRequest | null => {
  if (!isRecord(value)) return null;

  if (value.action === 'add_note') {
    const barbershopId = asUuid(value.barbershopId);
    const body = asTrimmed(value.body, 2000);
    return barbershopId && body ? { action: 'add_note', barbershopId, body } : null;
  }

  if (value.action === 'resend_invitation') {
    const invitationId = asUuid(value.invitationId);
    if (!invitationId || value.confirm !== true) return null;
    return { action: 'resend_invitation', invitationId };
  }

  if (value.action === 'unblock') {
    const barbershopId = asUuid(value.barbershopId);
    const targetId = asUuid(value.targetId);
    const targetType = value.targetType === 'barbershop'
      || value.targetType === 'profile' || value.targetType === 'barber'
      ? value.targetType
      : null;
    const reason = asTrimmed(value.reason, 500);
    if (!barbershopId || !targetId || !targetType || !reason
      || reason.length < 3 || value.confirm !== true) return null;
    return { action: 'unblock', barbershopId, targetType, targetId, reason };
  }

  return null;
};

const rpcFor = (userId: string, action: SupportActionRequest) => {
  switch (action.action) {
    case 'add_note':
      return callServerRpc<unknown>('platform_support_add_note', {
        p_user_id: userId,
        p_barbershop_id: action.barbershopId,
        p_body: action.body
      });
    case 'resend_invitation':
      return callServerRpc<unknown>('platform_support_resend_invitation', {
        p_user_id: userId,
        p_invitation_id: action.invitationId
      });
    case 'unblock':
      return callServerRpc<unknown>('platform_support_unblock', {
        p_user_id: userId,
        p_barbershop_id: action.barbershopId,
        p_target_type: action.targetType,
        p_target_id: action.targetId,
        p_reason: action.reason
      });
  }
};

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const user = await authenticateSession(request);
  if (!user) return jsonResponse({ code: 'SUPPORT_UNAUTHORIZED' }, 401);

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (body.ok === false) return body.response;

  const action = parseSupportAction(body.value);
  if (!action) {
    return jsonResponse({ code: 'SUPPORT_ACTION_NOT_ALLOWED' }, 400);
  }

  const result = await rpcFor(user.id, action);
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
  if (status === 'invalid') {
    return jsonResponse({ code: 'SUPPORT_INVALID' }, 400);
  }
  if (status === 'conflict') {
    const reason = isRecord(result.data) && typeof result.data.reason === 'string'
      ? result.data.reason
      : 'unavailable';
    return jsonResponse({ code: 'SUPPORT_CONFLICT', reason }, 409);
  }
  if (status !== 'ok' || !isRecord(result.data)) {
    return jsonResponse({ code: 'SUPPORT_UNAVAILABLE' }, 503);
  }

  if (action.action === 'resend_invitation') {
    const data = result.data;
    if (typeof data.token !== 'string' || !data.token) {
      return jsonResponse({ code: 'SUPPORT_UNAVAILABLE' }, 503);
    }
    return jsonResponse({
      action: action.action,
      invitationId: data.invitation_id,
      barbershopId: data.barbershop_id,
      recipientEmail: data.recipient_email,
      token: data.token,
      expiresAt: data.expires_at
    }, 200);
  }

  return jsonResponse({ action: action.action, ok: true }, 200);
}
