import { describe, expect, it, vi } from 'vitest';
import {
  buildInvitationEmail,
  escapeHtml,
  getInvitationEmailConfig,
  isInvitationToken,
  parseInvitationEmailContext,
  sendInvitationEmail
} from '../../api/invitations/_email';
import { parseSendInvitationEmail } from '../../api/invitations/send-email';

const TOKEN = 'a'.repeat(64);
const context = {
  recipientEmail: 'barbeiro@exemplo.com',
  barberName: 'Gabriel <script>',
  barbershopName: 'GAP & Studio',
  expiresAt: '2026-12-20T12:00:00.000Z'
};

describe('e-mail do convite de equipe (fase 5)', () => {
  it('sem provedor configurado, e-mail fica desativado e o link manual segue', () => {
    expect(getInvitationEmailConfig({})).toBeNull();
    expect(getInvitationEmailConfig({ RESEND_API_KEY: 're_x' })).toBeNull();
    expect(getInvitationEmailConfig({
      RESEND_API_KEY: 're_x',
      INVITATION_EMAIL_FROM: 'nao-e-email'
    })).toBeNull();
    expect(getInvitationEmailConfig({
      RESEND_API_KEY: 're_x',
      INVITATION_EMAIL_FROM: 'Job e Comissões <convites@exemplo.com>'
    })).toEqual({ apiKey: 're_x', from: 'Job e Comissões <convites@exemplo.com>' });
  });

  it('corpo aceita só o token; destinatário nunca vem do navegador', () => {
    expect(parseSendInvitationEmail({ token: TOKEN })).toEqual({ token: TOKEN });
    expect(parseSendInvitationEmail({
      token: TOKEN,
      recipientEmail: 'outro@exemplo.com'
    })).toEqual({ token: TOKEN });
    expect(parseSendInvitationEmail({ token: 'curto' })).toBeNull();
    expect(parseSendInvitationEmail({ recipientEmail: 'a@b.com' })).toBeNull();
    expect(isInvitationToken(TOKEN)).toBe(true);
    expect(isInvitationToken('A'.repeat(64))).toBe(false);
  });

  it('contexto da RPC exige status ok e dados válidos (isolamento no banco)', () => {
    expect(parseInvitationEmailContext({
      status: 'ok',
      recipient_email: 'Barbeiro@Exemplo.com',
      barber_name: 'Gabriel',
      barbershop_name: 'GAP',
      expires_at: context.expiresAt
    })).toEqual({ ...context, recipientEmail: 'barbeiro@exemplo.com', barberName: 'Gabriel', barbershopName: 'GAP' });
    expect(parseInvitationEmailContext({ status: 'not_found' })).toBeNull();
    expect(parseInvitationEmailContext({
      status: 'ok',
      recipient_email: 'sem-arroba',
      barber_name: 'Gabriel',
      barbershop_name: 'GAP',
      expires_at: context.expiresAt
    })).toBeNull();
    expect(parseInvitationEmailContext(null)).toBeNull();
  });

  it('mensagem em pt-BR escapa nomes e traz o link de aceite', () => {
    const url = `https://exemplo.test/convite#token=${TOKEN}`;
    const message = buildInvitationEmail(context, url);
    expect(message.subject).toContain('GAP & Studio');
    expect(message.text).toContain('Job & Comissões');
    expect(message.html).toContain('Job &amp; Comissões');
    expect(message.text).not.toContain('Job e Comissões');
    expect(message.text).toContain(url);
    expect(message.text).toContain('Aceite o convite');
    expect(message.html).not.toContain('<script>');
    expect(message.html).toContain('&lt;script&gt;');
    expect(message.html).toContain('GAP &amp; Studio');
    expect(escapeHtml('<a href="x">')).toBe('&lt;a href=&quot;x&quot;&gt;');
  });

  it('envia pelo Resend para o destinatário do banco e falha sem detalhe', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));
    const sent = await sendInvitationEmail(
      { apiKey: 're_teste', from: 'convites@exemplo.com' },
      context,
      `https://exemplo.test/convite#token=${TOKEN}`,
      fetchFn as unknown as typeof fetch
    );
    expect(sent).toBe(true);
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.to).toEqual(['barbeiro@exemplo.com']);
    expect(body.subject).toContain('Convite');

    const failing = vi.fn(async () => new Response('erro', { status: 500 }));
    await expect(sendInvitationEmail(
      { apiKey: 're_teste', from: 'convites@exemplo.com' },
      context,
      'https://exemplo.test/convite',
      failing as unknown as typeof fetch
    )).resolves.toBe(false);
  });
});
