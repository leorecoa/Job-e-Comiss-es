import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  getPublicBookingDateShortcuts,
  getPublicBookingPhoneError,
  getPublicBookingStickySummary
} from '../../components/PublicBookingPage';
import { formatBrazilianWhatsApp } from '../../utils/brazilianPhone';
import { BarbershopBusinessHours, Service } from '../../types';

// 2026-06-08 é segunda, 2026-06-13 é sábado e 2026-06-14 é domingo
// (mesmas datas já usadas em scheduling.test.ts).
const businessHours: BarbershopBusinessHours = {
  sunday: { active: true, open: '10:00', close: '18:00' },
  monday: { active: false, open: '08:00', close: '20:00' },
  tuesday: { active: true, open: '08:00', close: '20:00' },
  wednesday: { active: true, open: '08:00', close: '20:00' },
  thursday: { active: true, open: '08:00', close: '20:00' },
  friday: { active: true, open: '08:00', close: '20:00' },
  saturday: { active: true, open: '09:00', close: '22:00' }
};

describe('booking público: atalhos de data', () => {
  it('monta Hoje, Amanhã e o Sábado da semana', () => {
    const shortcuts = getPublicBookingDateShortcuts('2026-06-08', businessHours);

    expect(shortcuts.map((shortcut) => [shortcut.label, shortcut.date])).toEqual([
      ['Hoje', '2026-06-08'],
      ['Amanhã', '2026-06-09'],
      ['Sábado', '2026-06-13']
    ]);
    expect(shortcuts.map((shortcut) => shortcut.dateLabel)).toEqual(['08/06', '09/06', '13/06']);
  });

  it('respeita dia fechado e mostra o horário dos dias abertos', () => {
    const [today, tomorrow, saturday] = getPublicBookingDateShortcuts('2026-06-08', businessHours);

    expect(today).toMatchObject({ closed: true, hoursLabel: null });
    expect(tomorrow).toMatchObject({ closed: false, hoursLabel: '08:00–20:00' });
    expect(saturday).toMatchObject({ closed: false, hoursLabel: '09:00–22:00' });
  });

  it('no sábado, o atalho Sábado é o próprio dia; no domingo, o próximo sábado', () => {
    expect(getPublicBookingDateShortcuts('2026-06-13', businessHours)[2].date).toBe('2026-06-13');
    expect(getPublicBookingDateShortcuts('2026-06-14', businessHours)[2].date).toBe('2026-06-20');
  });

  it('sem horários conhecidos (modo remoto), não inventa dia fechado', () => {
    const shortcuts = getPublicBookingDateShortcuts('2026-06-08', null);

    expect(shortcuts.every((shortcut) => !shortcut.closed && shortcut.hoursLabel === null)).toBe(true);
  });

  it('vira o mês e o ano sem quebrar', () => {
    const shortcuts = getPublicBookingDateShortcuts('2026-12-31', null);

    expect(shortcuts[1].date).toBe('2027-01-01');
    expect(shortcuts[2].date).toBe('2027-01-02');
  });
});

describe('booking público: WhatsApp do cliente', () => {
  it('aplica a mesma máscara brasileira do cadastro', () => {
    expect(formatBrazilianWhatsApp('81987324097')).toBe('(81) 98732-4097');
    expect(formatBrazilianWhatsApp('+55 (81) 98732-4097')).toBe('(81) 98732-4097');
    expect(formatBrazilianWhatsApp('8133334444')).toBe('(81) 3333-4444');
  });

  it('erro amigável segue a regra existente: DDD + número, 10 ou 11 dígitos', () => {
    expect(getPublicBookingPhoneError('')).toContain('Informe seu WhatsApp com DDD');
    expect(getPublicBookingPhoneError('(81) 98732')).toContain('Confira o WhatsApp');
    expect(getPublicBookingPhoneError('(81) 98732-4097')).toBeNull();
    expect(getPublicBookingPhoneError('(81) 3333-4444')).toBeNull();
    expect(getPublicBookingPhoneError('+55 (81) 98732-4097')).toBeNull();
  });
});

describe('booking público: resumo do rodapé fixo', () => {
  const service = { id: 'svc-1', name: 'Corte', price: 60, durationMinutes: 30 } as Service;
  const slot = { startAt: '2026-06-13T12:00:00.000Z', endAt: '2026-06-13T12:30:00.000Z', available: true, label: '09:00' };

  it('mostra serviço, preço, data e horário quando selecionados', () => {
    const summary = getPublicBookingStickySummary({ service, slot, dateLabel: 'sáb., 13/06' });

    expect(summary.title).toContain('Corte');
    expect(summary.title).toMatch(/R\$\s*60,00/);
    expect(summary.detail).toBe('sáb., 13/06 às 09:00');
  });

  it('orienta o próximo passo quando falta horário', () => {
    const summary = getPublicBookingStickySummary({ service, slot: null, dateLabel: 'sáb., 13/06' });

    expect(summary.title).toContain('Corte');
    expect(summary.detail).toBe('Escolha um horário para continuar');
  });
});

describe('booking público: proteções anti-robô continuam presentes', () => {
  const source = readFileSync(new URL('../../components/PublicBookingPage.tsx', import.meta.url), 'utf8');

  it('mantém honeypot, tempo mínimo e Turnstile no envio', () => {
    // Campo-armadilha invisível, fora da navegação por teclado.
    expect(source).toContain('name="website"');
    expect(source).toContain('tabIndex={-1}');
    // Instante de abertura do formulário (tempo mínimo) enviado junto.
    expect(source).toContain('formStartedAtRef = useRef(Date.now())');
    expect(source).toContain('publicBookingAntiSpam: { website, formStartedAt: formStartedAtRef.current, turnstileToken: turnstileToken || undefined }');
    // Turnstile: widget, bloqueio sem token e reset após o envio.
    expect(source).toContain('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
    expect(source).toContain("if (TURNSTILE_SITE_KEY && !turnstileToken)");
    expect(source).toContain('resetTurnstile()');
  });

  it('tem um único botão de confirmar, dentro do rodapé fixo', () => {
    expect(source.match(/type="submit"/g)).toHaveLength(1);
    expect(source).toContain('ui-public-booking-footer fixed inset-x-0 bottom-0');
  });

  it('campo de WhatsApp usa teclado de telefone e erro ligado ao campo', () => {
    expect(source).toContain('inputMode="tel"');
    expect(source).toContain('aria-describedby={clientPhoneError ? \'public-booking-client-phone-error\' : undefined}');
    expect(source).toContain('formatBrazilianWhatsApp(e.target.value)');
  });
});
