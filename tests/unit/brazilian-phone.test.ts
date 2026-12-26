import { describe, expect, it } from 'vitest';
import {
  getBrazilianWhatsAppUrl,
  normalizeBrazilianWhatsApp,
  normalizeBrazilianWhatsAppForSave
} from '../../utils/brazilianPhone';
import { getPublicBookingBranding, getPublicBookingContactLinks } from '../../utils/publicBookingBranding';
import {
  getBarbershopBrandingFormData,
  getBarbershopBrandingSaveInput
} from '../../components/BarbershopBrandingSettings';
import { buildWhatsAppLink } from '../../utils/scheduling';
import type { Appointment, Barbershop } from '../../types';

describe('WhatsApp público com código do Brasil', () => {
  it('adiciona o código 55 ao número nacional salvo sem código', () => {
    expect(getBrazilianWhatsAppUrl('(81) 99999-9999')).toBe('https://wa.me/5581999999999');
    expect(getBrazilianWhatsAppUrl('81999999999')).toBe('https://wa.me/5581999999999');
    expect(getBrazilianWhatsAppUrl('(81) 3333-4444')).toBe('https://wa.me/558133334444');
  });

  it('não duplica o código em número já internacional', () => {
    expect(getBrazilianWhatsAppUrl('+55 (81) 99999-9999')).toBe('https://wa.me/5581999999999');
    expect(getBrazilianWhatsAppUrl('5581999999999')).toBe('https://wa.me/5581999999999');
    expect(getBrazilianWhatsAppUrl('55 81 3333-4444')).toBe('https://wa.me/558133334444');
    // DDD 55 nacional não é código do país: ganha o 55 uma única vez.
    expect(getBrazilianWhatsAppUrl('(55) 99999-9999')).toBe('https://wa.me/5555999999999');
  });

  it('não gera link para número vazio ou inválido e codifica o texto', () => {
    expect(getBrazilianWhatsAppUrl('')).toBeNull();
    expect(getBrazilianWhatsAppUrl(null)).toBeNull();
    expect(getBrazilianWhatsAppUrl('99999-9999')).toBeNull();
    expect(getBrazilianWhatsAppUrl('(81) 99999-9999', 'Olá!'))
      .toBe('https://wa.me/5581999999999?text=Ol%C3%A1!');
  });

  it('grava normalizado com código do Brasil e preserva legado inválido sem travar', () => {
    expect(normalizeBrazilianWhatsApp('(81) 99999-9999')).toBe('5581999999999');
    expect(normalizeBrazilianWhatsAppForSave('(81) 99999-9999')).toBe('5581999999999');
    expect(normalizeBrazilianWhatsAppForSave('+55 81 99999-9999')).toBe('5581999999999');
    expect(normalizeBrazilianWhatsAppForSave('')).toBe('');
    expect(normalizeBrazilianWhatsAppForSave('123')).toBe('123');
  });

  it('presença pública exibe máscara e salva telefone e WhatsApp com código 55', () => {
    const barbershop = {
      name: 'Barbearia Exemplo',
      phone: '558133334444',
      whatsapp: '81999999999'
    } as Barbershop;
    const formData = getBarbershopBrandingFormData(barbershop);
    expect(formData.phone).toBe('(81) 3333-4444');
    expect(formData.whatsapp).toBe('(81) 99999-9999');
    const input = getBarbershopBrandingSaveInput(formData);
    expect(input.phone).toBe('558133334444');
    expect(input.whatsapp).toBe('5581999999999');
  });

  it('link de contato da página pública corrige número salvo sem código na leitura', () => {
    const branding = getPublicBookingBranding(
      { name: 'Barbearia Exemplo', whatsapp: '(81) 99999-9999' } as Barbershop,
      {} as never,
      'exemplo'
    );
    expect(getPublicBookingContactLinks(branding).whatsapp).toBe('https://wa.me/5581999999999');
  });

  it('link do agendamento não duplica o código do cliente já internacional', () => {
    const appointment = {
      clientName: 'Carlos',
      clientPhone: '+55 (81) 99999-1234',
      barberName: 'Léo',
      serviceType: 'Corte',
      startAt: '2026-12-27T14:00:00.000Z'
    } as Appointment;
    expect(buildWhatsAppLink(appointment)?.startsWith('https://wa.me/5581999991234?text=')).toBe(true);
    expect(buildWhatsAppLink({ ...appointment, clientPhone: '(81) 99999-1234' })
      ?.startsWith('https://wa.me/5581999991234?text=')).toBe(true);
    expect(buildWhatsAppLink({ ...appointment, clientPhone: '123' })).toBeNull();
  });
});
