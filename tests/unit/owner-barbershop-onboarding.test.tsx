import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  OwnerBarbershopOnboarding,
  OwnerBarbershopOnboardingSuccess,
  detectOnboardingTimezone,
  formatBrazilianWhatsApp,
  getOnboardingBookingQrUrl,
  getOnboardingBookingUrl,
  getOnboardingWhatsAppError,
  getOnboardingWhatsAppShareHref,
  getOwnerBarbershopOnboardingPayload,
  normalizeBrazilianWhatsApp
} from '../../components/OwnerBarbershopOnboarding';
import { isValidOperationalTimezone } from '../../utils/operationalTimezone';

const baseForm = {
  name: 'Barbearia do Léo',
  slug: 'barbearia-do-leo',
  address: '',
  whatsapp: '(81) 99999-9999',
  description: ''
};

describe('onboarding enxuto: WhatsApp único', () => {
  it.each([
    ['', ''],
    ['8', '(8'],
    ['81', '(81'],
    ['819', '(81) 9'],
    ['8199999', '(81) 99999'],
    ['8133334', '(81) 3333-4'],
    ['81999999999', '(81) 99999-9999'],
    ['8133334444', '(81) 3333-4444'],
    ['+55 (81) 99999-9999', '(81) 99999-9999'],
    ['819999999999', '(81) 99999-9999']
  ])('aplica a máscara brasileira em %s', (input, expected) => {
    expect(formatBrazilianWhatsApp(input)).toBe(expected);
  });

  it('válida de forma amigável e aceita vazio', () => {
    expect(getOnboardingWhatsAppError('')).toBeNull();
    expect(getOnboardingWhatsAppError('(81) 99999-9999')).toBeNull();
    expect(getOnboardingWhatsAppError('(81) 3333-4444')).toBeNull();
    expect(getOnboardingWhatsAppError('99999-9999')).toContain('Confira o WhatsApp');
    expect(getOnboardingWhatsAppError('(81) 89999-9999')).toContain('Confira o WhatsApp');
    expect(getOnboardingWhatsAppError('(01) 99999-9999')).toContain('Confira o WhatsApp');
  });

  it('grava normalizado só com dígitos e código do Brasil', () => {
    expect(normalizeBrazilianWhatsApp('(81) 99999-9999')).toBe('5581999999999');
    expect(normalizeBrazilianWhatsApp('+55 81 99999-9999')).toBe('5581999999999');
    expect(normalizeBrazilianWhatsApp('')).toBe('');
    expect(() => normalizeBrazilianWhatsApp('123')).toThrow('Confira o WhatsApp');
  });

  it('usa o WhatsApp também como telefone por padrão, e respeita desmarcar', () => {
    expect(getOwnerBarbershopOnboardingPayload(baseForm)).toMatchObject({
      whatsapp: '5581999999999',
      phone: '5581999999999'
    });
    expect(getOwnerBarbershopOnboardingPayload({ ...baseForm, useWhatsAppAsPhone: false })).toMatchObject({
      whatsapp: '5581999999999',
      phone: ''
    });
    expect(() => getOwnerBarbershopOnboardingPayload({ ...baseForm, whatsapp: '9999' }))
      .toThrow('Confira o WhatsApp');
  });
});

describe('onboarding enxuto: fuso automático', () => {
  it('detecta um fuso válido sem perguntar e grava nos dois campos', () => {
    const detected = detectOnboardingTimezone();
    expect(isValidOperationalTimezone(detected)).toBe(true);
    expect(getOwnerBarbershopOnboardingPayload(baseForm)).toMatchObject({
      operationalTimezone: detected,
      financialTimezone: detected
    });
  });

  it('não mostra blocos de fuso nem campo de telefone separado no cadastro', () => {
    const html = renderToStaticMarkup(
      <OwnerBarbershopOnboarding
        authSession={{ userId: 'owner-1', email: 'dono@exemplo.com', role: 'owner', displayName: 'Dono' }}
        onCreate={vi.fn()}
      />
    );
    expect(html).toContain('Endereço do seu link de agendamento');
    expect(html).toContain('WhatsApp');
    expect(html).toContain('placeholder="(81) 99999-9999"');
    expect(html.toLowerCase()).toContain('inputmode="tel"');
    expect(html).toContain('Usar também como telefone da barbearia');
    expect(html).not.toContain('Fuso horário');
    expect(html).not.toContain('onboarding-financial-timezone');
    expect(html).not.toContain('onboarding-operational-timezone');
    expect(html).not.toContain('id="barbershop-phone"');
  });
});

describe('onboarding enxuto: tela de sucesso que fica', () => {
  const barbershop = { id: 'shop-1', name: 'Barbearia do Léo', slug: 'barbearia-do-leo', active: true };
  const bookingUrl = 'https://exemplo.com/book/barbearia-do-leo';

  it('monta o link completo e o compartilhamento no WhatsApp', () => {
    expect(getOnboardingBookingUrl('barbearia-do-leo', 'https://exemplo.com')).toBe(bookingUrl);
    const href = getOnboardingWhatsAppShareHref(barbershop.name, bookingUrl);
    expect(href.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(href.slice('https://wa.me/?text='.length)))
      .toBe(`Olá! Agora você pode agendar seu horário na Barbearia do Léo pelo link: ${bookingUrl}`);
  });

  it('mostra o link com copiar, mandar no WhatsApp e ir pro painel, sem redirect', () => {
    const html = renderToStaticMarkup(
      <OwnerBarbershopOnboardingSuccess barbershop={barbershop} bookingUrl={bookingUrl} onComplete={vi.fn()} />
    );
    expect(html).toContain('Barbearia criada');
    expect(html).toContain(bookingUrl);
    expect(html).toContain('Copiar link');
    expect(html).toContain('Mandar no WhatsApp');
    expect(html).toContain('https://wa.me/?text=');
    expect(html).toContain('Ir pro painel');
    expect(html).toContain('Compartilhar');
    expect(html).toContain('QR code do seu link');
    expect(html).toContain(encodeURIComponent(bookingUrl));
    expect(getOnboardingBookingQrUrl(bookingUrl)).toContain('api.qrserver.com');
    expect(html).not.toContain('será aberto em instantes');
  });
});

describe('onboarding: passo opcional de identidade', () => {
  it('mostra logo, capa, cores, prévia e pular sem travar', async () => {
    const { OwnerOnboardingIdentity } = await import('../../components/OwnerOnboardingIdentity');
    const html = renderToStaticMarkup(
      <OwnerOnboardingIdentity
        barbershop={{ id: 'shop-1', name: 'Barbearia do Léo', slug: 'barbearia-do-leo', active: true }}
        onDone={vi.fn()}
        onSkip={vi.fn()}
      />
    );
    expect(html).toContain('Deixe a página com a sua cara');
    expect(html).toContain('Upload da logo');
    expect(html).toContain('Upload da capa');
    expect(html).toContain('Cor principal');
    expect(html).toContain('Cor secundária');
    expect(html).toContain('Prévia pública');
    expect(html).toContain('Pular por agora');
    expect(html).toContain('Salvar identidade');
  });
});
