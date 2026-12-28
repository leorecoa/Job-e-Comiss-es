import { describe, expect, it, vi } from 'vitest';
import {
  bookingConfirmationIdempotencyKey,
  buildBookingConfirmationEmail,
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
  whatsapp: '81999999999'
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
    expect(message.subject).toContain('Barbearia & Cia');
    expect(message.text).toContain('Serviço: Corte');
    expect(message.text).toContain('Profissional: Gabriel');
    expect(message.html).toContain('Ana &lt;script&gt;');
    expect(message.html).not.toContain('<script>');
    expect(message.html).toContain('Job &amp; Comissões');
    expect(message.text).toContain('avisos de retorno e fidelidade');
    expect(message.html).toContain('avisos de retorno e fidelidade');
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

  it('repetição da mesma reserva usa a mesma chave de idempotência do envio', async () => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
    const sentHeaders: Array<Record<string, string>> = [];
    const fetchFn = vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('api.resend.com')) {
        sentHeaders.push(init?.headers as Record<string, string>);
        return new Response(JSON.stringify({ id: 'email-1' }), { status: 200 });
      }
      const row = url.includes('/barbershops')
        ? { name: 'Barbearia & Cia', address: 'Rua A, 68', whatsapp: '81999999999', operational_timezone: 'America/Recife' }
        : url.includes('/barbers') ? { name: 'Gabriel' } : { name: 'Corte' };
      return new Response(JSON.stringify([row]), { status: 200 });
    });
    const input = {
      recipientEmail: context.recipientEmail, clientName: 'Ana',
      barbershopId: 'a', barberId: 'b', serviceId: 'c', startAt: context.startAt
    };
    try {
      await expect(sendBookingConfirmationEmail(
        { ...input, appointmentId: 'reserva-1' }, fetchFn as never, { RESEND_API_KEY: 're_test' }
      )).resolves.toBe(true);
      // Repetição idempotente: mesmo id de reserva, mesma chave — o
      // Resend devolve a resposta original sem reenviar o e-mail.
      await expect(sendBookingConfirmationEmail(
        { ...input, appointmentId: 'reserva-1' }, fetchFn as never, { RESEND_API_KEY: 're_test' }
      )).resolves.toBe(true);
      await expect(sendBookingConfirmationEmail(
        { ...input, appointmentId: 'reserva-2' }, fetchFn as never, { RESEND_API_KEY: 're_test' }
      )).resolves.toBe(true);
    } finally {
      delete process.env.SUPABASE_URL;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    }
    expect(sentHeaders.map((headers) => headers['idempotency-key'])).toEqual([
      bookingConfirmationIdempotencyKey('reserva-1'),
      bookingConfirmationIdempotencyKey('reserva-1'),
      bookingConfirmationIdempotencyKey('reserva-2')
    ]);
  });
});
