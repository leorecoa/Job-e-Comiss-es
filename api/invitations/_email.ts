/**
 * E-mail formal do convite de equipe (fase 5) — lógica pura do servidor.
 *
 * O Supabase Auth já cobre confirmação de cadastro e recuperação de
 * senha, mas o convite de equipe tem aceite explícito próprio (token de
 * 48h, hash no banco): usar o convite do Auth criaria a conta por fora
 * desse fluxo. Por isso o envio aqui é transacional e opcional, via
 * Resend (plano gratuito) configurado só por variáveis de servidor:
 * RESEND_API_KEY e INVITATION_EMAIL_FROM. Sem elas, nada é enviado e o
 * link manual atual continua valendo — nenhum serviço pago é exigido.
 *
 * O destinatário nunca vem do navegador: ele é lido do banco pela RPC
 * invitation_email_context (migração 049), que confere proprietário,
 * barbearia e validade do convite. Este arquivo só monta a mensagem e
 * chama o provedor; token e e-mail nunca são registrados em log.
 */

export type InvitationEmailContext = {
  recipientEmail: string;
  barberName: string;
  barbershopName: string;
  expiresAt: string;
};

export type InvitationEmailConfig = {
  apiKey: string;
  from: string;
};

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_TIMEOUT_MS = 8_000;

export const isInvitationToken = (value: unknown): value is string =>
  typeof value === 'string' && TOKEN_PATTERN.test(value);

/** Configuração do provedor; null = e-mail desativado (link manual segue). */
export const getInvitationEmailConfig = (
  env: Record<string, string | undefined> = process.env
): InvitationEmailConfig | null => {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.INVITATION_EMAIL_FROM?.trim();
  if (!apiKey || !from || from.length > 254) return null;
  // Aceita "Nome <email@dominio>" ou só o e-mail do remetente verificado.
  const address = from.match(/<([^<>]+)>/)?.[1]?.trim() || from;
  if (!EMAIL_PATTERN.test(address)) return null;
  return { apiKey, from };
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

const asString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/** Contexto devolvido pela RPC; qualquer desvio vira null (não envia). */
export const parseInvitationEmailContext = (
  payload: unknown
): InvitationEmailContext | null => {
  const raw = asRecord(payload);
  if (!raw || raw.status !== 'ok') return null;
  const recipientEmail = asString(raw.recipient_email)?.toLowerCase();
  const barberName = asString(raw.barber_name);
  const barbershopName = asString(raw.barbershop_name);
  const expiresAt = asString(raw.expires_at);
  if (!recipientEmail || recipientEmail.length > 254
    || !EMAIL_PATTERN.test(recipientEmail)
    || !barberName || barberName.length > 200
    || !barbershopName || barbershopName.length > 200
    || !expiresAt || !Number.isFinite(Date.parse(expiresAt))) {
    return null;
  }
  return { recipientEmail, barberName, barbershopName, expiresAt };
};

export const escapeHtml = (value: string): string => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

export type InvitationEmailMessage = {
  subject: string;
  text: string;
  html: string;
};

/** Mensagem em pt-BR, identidade grafite/dourado, link de aceite único. */
export const buildInvitationEmail = (
  context: InvitationEmailContext,
  inviteUrl: string
): InvitationEmailMessage => {
  const expires = new Date(context.expiresAt).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo'
  });
  const subject = `Convite para entrar na equipe da ${context.barbershopName}`;
  const text = [
    `Olá, ${context.barberName}!`,
    '',
    `Você foi convidado para acessar a agenda da ${context.barbershopName} no Job e Comissões.`,
    '',
    `Aceite o convite pelo link (válido até ${expires}):`,
    inviteUrl,
    '',
    'Entre ou crie sua conta com este mesmo e-mail e confirme o aceite.',
    'Se você não esperava este convite, ignore esta mensagem.'
  ].join('\n');
  const html = [
    '<div style="background:#f3f1eb;color:#14150f;font-family:Arial,sans-serif;padding:32px;border:1px solid #d7d3c7;border-radius:6px;max-width:560px;margin:0 auto">',
    `<p style="color:#1f4a38;font-weight:bold;letter-spacing:2px;text-transform:uppercase;font-size:12px">Job e Comissões</p>`,
    `<h1 style="font-size:24px;margin:12px 0">Convite para a equipe da ${escapeHtml(context.barbershopName)}</h1>`,
    `<p>Olá, ${escapeHtml(context.barberName)}! Você foi convidado para acessar a agenda da ${escapeHtml(context.barbershopName)}.</p>`,
    `<p><a href="${escapeHtml(inviteUrl)}" style="display:inline-block;background:#1f4a38;color:#f7f5ee;font-weight:bold;padding:12px 20px;border-radius:6px;text-decoration:none">Aceitar convite</a></p>`,
    `<p style="color:#5c5f55;font-size:14px">Link válido até ${escapeHtml(expires)}. Entre ou crie sua conta com este mesmo e-mail e confirme o aceite. Se você não esperava este convite, ignore esta mensagem.</p>`,
    '</div>'
  ].join('');
  return { subject, text, html };
};

/** Envia pelo Resend; false em qualquer falha (sem detalhe interno). */
export const sendInvitationEmail = async (
  config: InvitationEmailConfig,
  context: InvitationEmailContext,
  inviteUrl: string,
  fetchFn: typeof fetch = fetch
): Promise<boolean> => {
  const message = buildInvitationEmail(context, inviteUrl);
  try {
    const response = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        from: config.from,
        to: [context.recipientEmail],
        subject: message.subject,
        text: message.text,
        html: message.html
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS)
    });
    return response.ok;
  } catch {
    return false;
  }
};
