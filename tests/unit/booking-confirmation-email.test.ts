import { describe, expect, it, vi } from 'vitest';
import {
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
      recipientEmail: context.recipientEmail, clientName: 'Ana',
      barbershopId: 'a', barberId: 'b', serviceId: 'c', startAt: context.startAt
    }, fetchFn as never, {})).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
