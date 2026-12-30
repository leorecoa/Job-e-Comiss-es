import { describe, expect, it, vi } from 'vitest';
import {
  bookingConfirmationIdempotencyKey,
  buildBookingConfirmationEmail,
  formatBookingConfirmationSender,
  getConfirmationAccentColor,
  normalizeClientEmail,
  sendBookingConfirmationEmail
} from '../../api/public-booking/_confirmation-email';
import { getPublicBookingEmailError } from '../../utils/publicBookingFlow';

const context = {
  recipientEmail: 'cliente@exemplo.com',
  clientName: 'Ana <script>',
  barbershopName: 'Barbearia & Cia',
  barberName: 'Gabriel',
  serviceName: 'Corte',
  startAt: '2026-12-28T17:00:00.000Z',
  timeZone: 'America/Recife',
  address: 'Rua A, 68',
  whatsapp: '81999999999',
  logoUrl: 'https://cdn.exemplo.com/logo-barbearia.png',
  primaryColor: '#7c2d12'
};

describe('confirmação de agendamento por e-mail', () => {
  it('e-mail opcional: vazio válido, inválido recusado', () => {
    expect(getPublicBookingEmailError('')).toBeNull();
    expect(getPublicBookingEmailError('ana@exemplo.com')).toBeNull();
    expect(getPublicBookingEmailError('ana@')).not.toBeNull();
    expect(normalizeClientEmail(' Ana@Exemplo.com ')).toBe('ana@exemplo.com');
    expect(normalizeClientEmail('')).toBeNull();
    expect(normalizeClientEmail(42)).toBeNull();
  });

  it('mensagem escapa dados e traz serviço, profissional e endereço', () => {
    const message = buildBookingConfirmationEmail(context);
    expect(message.subject).toBe('Horário confirmado na Barbearia & Cia');
    expect(message.text).toContain('Serviço: Corte');
    expect(message.text).toContain('Profissional: Gabriel');
    expect(message.html).toContain('Ana &lt;script&gt;');
    expect(message.html).not.toContain('<script>');
    expect(message.text).toContain('avisos de retorno e fidelidade');
    expect(message.html).toContain('avisos de retorno e fidelidade');
  });

  it('abre com logo, nome e cor da barbearia; plataforma só no rodapé discreto', () => {
    const message = buildBookingConfirmationEmail(context);
    const header = message.html.slice(0, message.html.indexOf('<h1'));
    expect(header).toContain('src="https://cdn.exemplo.com/logo-barbearia.png"');
    expect(header).toContain('width="48" height="48" alt=""');
    expect(header).toContain('Barbearia &amp; Cia');
    expect(header).toContain(getConfirmationAccentColor('#7c2d12'));
    expect(header).not.toContain('Job &amp; Comissões');
    // Uma única menção à plataforma, no rodapé de quem enviou.
    expect(message.html.split('Job &amp; Comissões')).toHaveLength(2);
    expect(message.html.indexOf('Job &amp; Comissões'))
      .toBeGreaterThan(message.html.indexOf('avisos de retorno e fidelidade'));
    expect(message.html).toContain('Enviado por Job &amp; Comissões a pedido da Barbearia &amp; Cia.');
    // Texto puro segue a mesma ordem: barbearia abre, plataforma fecha.
    expect(message.text.startsWith('Barbearia & Cia\n')).toBe(true);
    expect(message.text.trimEnd().endsWith(
      'Enviado por Job & Comissões a pedido da Barbearia & Cia.'
    )).toBe(true);
    expect(message.text.split('Job & Comissões')).toHaveLength(2);
  });

  it('superfície clara editorial declarada, sem bloco escuro ou marrom', () => {
    const { html } = buildBookingConfirmationEmail(context);
    expect(html).toContain('<meta name="color-scheme" content="light">');
    expect(html).toContain('<meta name="supported-color-schemes" content="light">');
    expect(html).toContain('bgcolor="#f7f7f5"');
    expect(html).toContain('bgcolor="#ffffff"');
    expect(html).toContain('@media (prefers-color-scheme:dark)');
    // Fundos escuros/marrom já corrigidos nunca voltam como superfície.
    for (const dark of ['#14150f', '#171512', '#1c1917', '#292524', '#3f2d20', '#f3f1eb']) {
      expect(html).not.toContain(`background:${dark}`);
      expect(html).not.toContain(`bgcolor="${dark}"`);
    }
  });

  it('sem logo nem cor: inicial e nome da barbearia sustentam a identidade', () => {
    const message = buildBookingConfirmationEmail({
      ...context, logoUrl: null, primaryColor: null
    });
    expect(message.html).not.toContain('<img');
    expect(message.html).toContain('>B</div>');
    expect(message.html).toContain('Barbearia &amp; Cia');
    expect(message.html).toContain('#1f4a38');
    expect(message.subject).toContain('Barbearia & Cia');
  });

  it('logo ou cor inválida não quebra nem injeta marcação', () => {
    const message = buildBookingConfirmationEmail({
      ...context,
      logoUrl: 'http://exemplo.com/logo.png" onerror="alert(1)',
      primaryColor: 'red;}</style><script>alert(1)</script>'
    });
    expect(message.html).not.toContain('<img');
    expect(message.html).not.toContain('onerror');
    expect(message.html).not.toContain('<script>');
    expect(message.html).toContain('#1f4a38');
    expect(getConfirmationAccentColor('#ffffff')).toBe('#1f4a38');
    expect(getConfirmationAccentColor('#f59e0b')).not.toBe('#f59e0b');
    expect(getConfirmationAccentColor('#1f4a38')).toBe('#1f4a38');
  });

  it('remetente mostra a barbearia e continua no domínio do sistema', () => {
    expect(formatBookingConfirmationSender(
      'Job & Comissões <nao-responda@jobecomissoes.com.br>', 'Barbearia & Cia'
    )).toBe('Barbearia & Cia <nao-responda@jobecomissoes.com.br>');
    expect(formatBookingConfirmationSender(
      'nao-responda@jobecomissoes.com.br', 'Barbearia "Boa"\r\nBcc: x@exemplo.com'
    )).not.toContain('\r');
    expect(formatBookingConfirmationSender('remetente-invalido', 'Barbearia & Cia'))
      .toBe('remetente-invalido');
  });

  it('sem RESEND_API_KEY não envia e devolve false sem lançar', async () => {
    const fetchFn = vi.fn();
    await expect(sendBookingConfirmationEmail({
      appointmentId: 'reserva-1',
      recipientEmail: context.recipientEmail, clientName: 'Ana',
      barbershopId: 'a', barberId: 'b', serviceId: 'c', startAt: context.startAt
    }, fetchFn as never, {})).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('envio lê logo e cor da barbearia e repete a reserva sem reenviar', async () => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
    const sent: Array<{ headers: Record<string, string>; body: Record<string, string> }> = [];
    const shopQueries: string[] = [];
    const fetchFn = vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('api.resend.com')) {
        sent.push({
          headers: init?.headers as Record<string, string>,
          body: JSON.parse(String(init?.body)) as Record<string, string>
        });
        return new Response(JSON.stringify({ id: 'email-1' }), { status: 200 });
      }
      if (url.includes('/barbershops')) shopQueries.push(decodeURIComponent(url));
      const row = url.includes('/barbershops')
        ? {
          name: 'Barbearia & Cia', address: 'Rua A, 68', whatsapp: '81999999999',
          operational_timezone: 'America/Recife',
          logo_url: 'https://cdn.exemplo.com/logo-barbearia.png',
          primary_color: '#7c2d12'
        }
        : url.includes('/barbers') ? { name: 'Gabriel' } : { name: 'Corte' };
      return new Response(JSON.stringify([row]), { status: 200 });
    });
    const input = {
      recipientEmail: context.recipientEmail, clientName: 'Ana',
      barbershopId: 'a', barberId: 'b', serviceId: 'c', startAt: context.startAt
    };
    const env = {
      RESEND_API_KEY: 're_test',
      INVITATION_EMAIL_FROM: 'Job & Comissões <nao-responda@jobecomissoes.com.br>'
    };
    try {
      await expect(sendBookingConfirmationEmail(
        { ...input, appointmentId: 'reserva-1' }, fetchFn as never, env
      )).resolves.toBe(true);
      // Repetição idempotente: mesmo id de reserva, mesma chave — o
      // Resend devolve a resposta original sem reenviar o e-mail.
      await expect(sendBookingConfirmationEmail(
        { ...input, appointmentId: 'reserva-1' }, fetchFn as never, env
      )).resolves.toBe(true);
      await expect(sendBookingConfirmationEmail(
        { ...input, appointmentId: 'reserva-2' }, fetchFn as never, env
      )).resolves.toBe(true);
    } finally {
      delete process.env.SUPABASE_URL;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    }
    expect(shopQueries[0]).toContain('logo_url');
    expect(shopQueries[0]).toContain('primary_color');
    expect(sent[0].body.from)
      .toBe('Barbearia & Cia <nao-responda@jobecomissoes.com.br>');
    expect(sent[0].body.subject).toBe('Horário confirmado na Barbearia & Cia');
    expect(sent[0].body.html)
      .toContain('src="https://cdn.exemplo.com/logo-barbearia.png"');
    expect(sent.map((item) => item.headers['idempotency-key'])).toEqual([
      bookingConfirmationIdempotencyKey('reserva-1'),
      bookingConfirmationIdempotencyKey('reserva-1'),
      bookingConfirmationIdempotencyKey('reserva-2')
    ]);
  });
});
