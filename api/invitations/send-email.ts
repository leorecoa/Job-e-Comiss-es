import {
  authenticateOwner,
  callBillingRpc as callServerRpc,
  jsonResponse,
  readJsonBody
} from '../billing/_shared.js';
import {
  getInvitationEmailConfig,
  isInvitationToken,
  parseInvitationEmailContext,
  sendInvitationEmail
} from './_email.js';

/**
 * Envio formal do convite de equipe por e-mail:
 * POST /api/invitations/send-email com { token }.
 *
 * Serve para o primeiro envio e para o reenvio do mesmo convite ainda
 * válido. O corpo só traz o token: destinatário, profissional e
 * barbearia vêm da RPC claim_invitation_email_send (migração 062,
 * service_role), que exige o proprietário ativo da mesma barbearia,
 * aplica o limite de envio por convite e por barbearia e registra o
 * envio antes da chamada ao provedor. Convite de outro tenant,
 * expirado, revogado ou aceito é 404, sem vazar nada; limite atingido
 * é 429. Sem a migração 062 ou sem RESEND_API_KEY /
 * INVITATION_EMAIL_FROM, responde 503 INVITATION_EMAIL_UNAVAILABLE e o
 * link manual continua valendo. Sem sessão: 401. Token e e-mail nunca
 * são registrados em log.
 */

const MAX_BODY_BYTES = 2_048;

export const parseSendInvitationEmail = (value: unknown): { token: string } | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const token = (value as Record<string, unknown>).token;
  return isInvitationToken(token) ? { token } : null;
};

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const user = await authenticateOwner(request);
  if (!user) return jsonResponse({ code: 'INVITATION_EMAIL_UNAUTHORIZED' }, 401);

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (body.ok === false) return body.response;

  const input = parseSendInvitationEmail(body.value);
  if (!input) return jsonResponse({ code: 'INVITATION_EMAIL_INVALID' }, 400);

  const config = getInvitationEmailConfig();
  if (!config) {
    return jsonResponse({ code: 'INVITATION_EMAIL_UNAVAILABLE' }, 503);
  }

  const result = await callServerRpc<unknown>('claim_invitation_email_send', {
    p_actor_id: user.id,
    p_token: input.token
  });
  if (result.errorCode) {
    return jsonResponse({ code: 'INVITATION_EMAIL_UNAVAILABLE' }, 503);
  }

  const status = (result.data as { status?: unknown } | null)?.status;
  if (status === 'rate_limited') {
    return jsonResponse({ code: 'INVITATION_EMAIL_RATE_LIMITED' }, 429);
  }

  const context = parseInvitationEmailContext(result.data);
  if (!context) {
    return jsonResponse({ code: 'INVITATION_EMAIL_NOT_FOUND' }, 404);
  }

  const origin = new URL(request.url).origin;
  const inviteUrl = `${origin}/convite#token=${encodeURIComponent(input.token)}`;
  const sent = await sendInvitationEmail(config, context, inviteUrl);
  if (!sent) {
    return jsonResponse({ code: 'INVITATION_EMAIL_UNAVAILABLE' }, 503);
  }

  return jsonResponse({
    ok: true,
    recipientEmail: context.recipientEmail,
    expiresAt: context.expiresAt
  }, 200);
}
