import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  formatPublicBookingLongDateLabel,
  formatPublicBookingLongDateTimeLabel,
  getPublicBookingCalendarUrl,
  getPublicBookingDateShortcuts,
  getPublicBookingDateStrip,
  getPublicBookingNameError,
  getPublicBookingPhoneError,
  getPublicBookingShareUrl,
  getPublicBookingStickySummary,
  PUBLIC_BOOKING_WIZARD_STEPS
} from '../../components/PublicBookingPage';
import { formatBrazilianWhatsApp } from '../../utils/brazilianPhone';
import { getContrastRatio, getReadableTextColor, getShopAccentColor, getShopThemeStyle } from '../../utils/publicBookingBranding';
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

describe('booking público: faixa de 14 dias', () => {
  it('monta 14 dias a partir de hoje, com Hoje/Amanhã marcados', () => {
    const strip = getPublicBookingDateStrip('2026-06-08', businessHours);

    expect(strip).toHaveLength(14);
    expect(strip[0]).toMatchObject({ date: '2026-06-08', relativeLabel: 'Hoje', weekdayLabel: 'seg', dayLabel: '08', monthLabel: 'jun' });
    expect(strip[1]).toMatchObject({ date: '2026-06-09', relativeLabel: 'Amanhã' });
    expect(strip[13].date).toBe('2026-06-21');
  });

  it('marca dia fechado só com horários conhecidos', () => {
    const strip = getPublicBookingDateStrip('2026-06-08', businessHours);
    expect(strip[0]).toMatchObject({ closed: true, hoursLabel: null }); // segunda fechada
    expect(strip[5]).toMatchObject({ date: '2026-06-13', closed: false, hoursLabel: '09:00–22:00' });

    const remote = getPublicBookingDateStrip('2026-06-08', null);
    expect(remote.every((option) => !option.closed && option.hoursLabel === null)).toBe(true);
  });

  it('vira o ano sem quebrar', () => {
    const strip = getPublicBookingDateStrip('2026-12-31', null);
    expect(strip[1].date).toBe('2027-01-01');
    expect(strip[13]).toMatchObject({ date: '2027-01-13', monthLabel: 'jan' });
  });
});

describe('booking público: etapas do fluxo', () => {
  it('segue Serviço, Profissional, Data e hora, Confirmação', () => {
    expect([...PUBLIC_BOOKING_WIZARD_STEPS]).toEqual(['Serviço', 'Profissional', 'Data e hora', 'Confirmação']);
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

describe('booking público: confirmação (polimento C)', () => {
  it('data por extenso sem "-feira": sexta, 18 de dezembro', () => {
    // 2026-12-18 é sexta-feira.
    expect(formatPublicBookingLongDateLabel('2026-12-18')).toBe('sexta, 18 de dezembro');
    expect(formatPublicBookingLongDateLabel('2026-06-13')).toBe('sábado, 13 de junho');
    expect(formatPublicBookingLongDateLabel('')).toBe('Selecione uma data');
  });

  it('data e hora do sucesso no fuso operacional da barbearia', () => {
    expect(formatPublicBookingLongDateTimeLabel('2026-12-18T12:00:00.000Z', 'America/Recife'))
      .toBe('sexta, 18 de dezembro às 09:00');
    expect(formatPublicBookingLongDateTimeLabel('x', 'America/Recife')).toBe('Horário agendado');
  });

  it('erro amigável do nome segue a regra existente: 2 a 80 caracteres', () => {
    expect(getPublicBookingNameError('')).toContain('Informe seu nome');
    expect(getPublicBookingNameError('P')).toContain('pelo menos 2 caracteres');
    expect(getPublicBookingNameError('pedro')).toBeNull();
    expect(getPublicBookingNameError('a'.repeat(81))).toContain('no máximo 80 caracteres');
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

  it('inclui o profissional quando já escolhido', () => {
    const summary = getPublicBookingStickySummary({ service, slot, dateLabel: 'sáb., 13/06', barberName: 'Léo' });

    expect(summary.detail).toBe('com Léo · sáb., 13/06 às 09:00');
    const withoutSlot = getPublicBookingStickySummary({ service, slot: null, dateLabel: 'sáb., 13/06', barberName: 'Léo' });
    expect(withoutSlot.detail).toBe('com Léo · escolha um horário');
  });

  it('orienta o próximo passo quando falta horário', () => {
    const summary = getPublicBookingStickySummary({ service, slot: null, dateLabel: 'sáb., 13/06' });

    expect(summary.title).toContain('Corte');
    expect(summary.detail).toBe('Escolha um horário para continuar');
  });
});

describe('booking público: calendário e compartilhamento da confirmação', () => {
  it('monta o link do Google Calendar com os dados da reserva', () => {
    const url = getPublicBookingCalendarUrl({
      title: 'Corte na GAP',
      startAt: '2026-06-13T12:00:00.000Z',
      endAt: '2026-06-13T12:30:00.000Z',
      details: 'Profissional: Léo',
      location: 'Rua A, 68'
    });

    expect(url).toContain('https://calendar.google.com/calendar/render?');
    expect(url).toContain('dates=20260613T120000Z%2F20260613T123000Z');
    expect(url).toContain('location=Rua+A%2C+68');
  });

  it('não inventa link com data inválida e codifica o texto do WhatsApp', () => {
    expect(getPublicBookingCalendarUrl({ title: 'Corte', startAt: 'x', endAt: 'y' })).toBeNull();
    expect(getPublicBookingShareUrl('Agendei corte às 09:00')).toBe(
      'https://wa.me/?text=Agendei%20corte%20%C3%A0s%2009%3A00'
    );
  });
});

describe('booking público: proteções anti-robô continuam presentes', () => {
  // Etapa 6: a página foi dividida em hook, utils e componentes de etapa;
  // as mesmas asserções de fonte leem o conjunto dos arquivos do fluxo.
  const source = [
    '../../components/PublicBookingPage.tsx',
    '../../components/public-booking/PublicBookingChoiceSteps.tsx',
    '../../components/public-booking/PublicBookingDateConfirmSteps.tsx',
    '../../components/public-booking/PublicBookingFooter.tsx',
    '../../components/public-booking/PublicBookingHeader.tsx',
    '../../components/public-booking/PublicBookingStates.tsx',
    '../../hooks/usePublicBooking.ts',
    '../../hooks/useTurnstile.ts'
  ].map((path) => readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n');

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

  it('botão primário de confirmar no rodapé fixo; retry só na faixa de erro', () => {
    // Primário + "Tentar novamente" da faixa de erro de envio (mesmo form,
    // guarda de envio em andamento continua impedindo duplo submit).
    expect(source.match(/type="submit"/g)).toHaveLength(2);
    expect(source).toContain('ui-public-booking-footer fixed inset-x-0 bottom-0');
    expect(source).toContain("'Confirmando…' : 'Confirmar agendamento'");
    expect(source).toContain('ui-booking-spinner');
    expect(source).toContain('aria-busy={isSubmitting}');
    expect(source).toContain('bookingStep === 3 && errors.length > 0');
  });

  it('fluxo em etapas com progresso, Voltar e Continuar', () => {
    expect(source).toContain('role="progressbar"');
    expect(source).toContain('aria-current={isCurrent ? \'step\' : undefined}');
    expect(source).toContain('bookingStep === 0');
    expect(source).toContain('bookingStep === 3');
    expect(source).toContain('goToBookingStep(bookingStep - 1)');
    expect(source).toContain('goToBookingStep(bookingStep + 1)');
    // Turnstile só monta na confirmação, com o mesmo bloqueio sem token.
    expect(source).toContain('bookingStep === 3 && TURNSTILE_SITE_KEY');
    // Etapa A: anúncio da mudança de passo, ajuda pelo WhatsApp já público,
    // segmentos do stepper e resumo expansível a partir do passo 2.
    expect(source).toContain('aria-live="polite"');
    expect(source).toContain('Precisa de ajuda?');
    expect(source).toContain('ui-booking-progress-bar block h-full');
    expect(source).toContain('bookingStep >= 1 && summaryOpen');
    expect(source).toContain('aria-expanded={summaryOpen}');
  });

  it('link indisponível tem tela de resgate com tentar novamente', () => {
    expect(source).toContain('Este link expirou ou está incompleto');
    expect(source).toContain('Tentar novamente');
    expect(source).toContain('Adicionar ao calendário');
    expect(source).toContain('Enviar no WhatsApp');
    expect(source).toContain('contactLinks.whatsapp && (');
  });

  it('horário ocupado aparece riscado e desabilitado; agenda cheia oferece próximas datas', () => {
    expect(source).toContain('Horário ocupado: ${slot.label}');
    expect(source).toContain('line-through');
    expect(source).toContain('Agenda cheia nesta data');
    expect(source).toContain('Próximas datas');
    expect(source).toContain('Sem horários neste dia. Escolha outra data ou tente outro profissional.');
    expect(source).toContain('Trocar profissional');
  });

  it('polimento B: títulos dos passos 1 a 3, skeleton e horários por período', () => {
    expect(source).toContain('title="Escolha um serviço"');
    expect(source).toContain('description="Valor e duração aparecem em cada opção."');
    expect(source).toContain('title="Escolha quem vai te atender"');
    expect(source).toContain('title="Escolha o dia e um horário livre"');
    expect(source).toContain('Esta barbearia ainda não cadastrou serviços');
    expect(source).toContain('Falar com a barbearia');
    // Consulta de horários: texto de status exato + skeleton de chips.
    expect(source).toContain('Consultando horários…');
    expect(source).toContain('ui-booking-slot-skeleton');
    // Chips agrupados por período, sem inventar ocupados no modo remoto.
    expect(source).toContain("label: 'Manhã'");
    expect(source).toContain("label: 'Tarde'");
    expect(source).toContain("label: 'Noite'");
    // Sem atalhos que os dados atuais não sustentam.
    expect(source).not.toContain('Sem preferência');
    expect(source).not.toContain('Ver próxima data livre');
  });

  it('polimento C: passo 4, sucesso e link inválido', () => {
    expect(source).toContain('title="Confira sua reserva"');
    expect(source).toContain('description="Confira o resumo e informe nome e WhatsApp."');
    expect(source).toContain('Voltar e alterar');
    expect(source).toContain('Preço total');
    expect(source).toContain('tabular-nums');
    expect(source).toContain('Nome completo');
    expect(source).toContain('Observações (opcional)');
    expect(source).toContain("aria-describedby={clientNameError ? 'public-booking-client-name-error' : undefined}");
    expect(source).toContain('onBlur={() => setClientNameTouched(true)}');
    // Sucesso: check dourado, lembrete e as três ações na hierarquia nova.
    expect(source).toContain('ui-booking-success-check');
    expect(source).toContain('Horário reservado com sucesso.');
    expect(source).toContain('Chegue com 5 minutos de antecedência.');
    expect(source).toContain('Fazer outro agendamento');
    // Página pública é do cliente: sem entrada para a área interna.
    expect(source).not.toContain('Acesso da equipe');
    expect(source).not.toContain('Nova reserva');
    expect(source).not.toContain('Status: solicitado');
    // Sem classes de cor fora dos tokens nas telas do fluxo.
    expect(source).not.toContain('text-green-300');
    expect(source).not.toContain('text-gold-300');
  });

  it('campo de WhatsApp usa teclado de telefone e erro ligado ao campo', () => {
    expect(source).toContain('inputMode="tel"');
    expect(source).toContain('aria-describedby={clientPhoneError ? \'public-booking-client-phone-error\' : \'public-booking-client-phone-hint\'}');
    expect(source).toContain('formatBrazilianWhatsApp(e.target.value)');
  });
});


describe('booking público: cor da barbearia com contraste', () => {
  it('texto sobre a cor primária é legível em cor escura e clara', () => {
    expect(getReadableTextColor('#1f4a38')).toBe('#f3f1eb');
    expect(getReadableTextColor('#000000')).toBe('#f3f1eb');
    expect(getReadableTextColor('#f5c518')).toBe('#14150f');
    expect(getReadableTextColor('#ffffff')).toBe('#14150f');
    expect(getReadableTextColor('invalida')).toBe('#f3f1eb');
  });

  it('tema expõe variáveis da identidade para os estilos escopados', () => {
    const theme = getShopThemeStyle('#7c2d12', '#fed7aa');
    expect(theme['--shop-primary']).toBe('#7c2d12');
    expect(theme['--shop-secondary']).toBe('#fed7aa');
    expect(theme['--shop-on-primary']).toBe('#f3f1eb');
    expect(theme['--shop-primary-soft']).toBe('#7c2d121f');
    expect(theme['--shop-accent']).toBe(getShopAccentColor('#7c2d12'));
    expect(theme['--shop-on-accent']).toBe('#f7f7f5');
  });

  it('destaque da loja atinge contraste AA sobre claro e sage em qualquer cor', () => {
    // Âmbar/amarelo/ciano claros eram o defeito: texto na cor crua
    // sumia sobre a superfície clara do resumo confirmado.
    const cores = ['#f59e0b', '#f5c518', '#22d3ee', '#fda4af', '#a3e635', '#ffffff', '#fef9c3', '#e5e7eb', '#ef4444', '#6366f1', '#1f4a38', '#000000'];
    for (const cor of cores) {
      const destaque = getShopAccentColor(cor);
      expect(getContrastRatio(destaque, '#ffffff'), cor).toBeGreaterThanOrEqual(4.5);
      expect(getContrastRatio(destaque, '#dce7e0'), cor).toBeGreaterThanOrEqual(4.5);
      expect(getContrastRatio('#f7f7f5', destaque), cor).toBeGreaterThanOrEqual(4.5);
    }
    // Cor já escura não muda; quase branca sem matiz cai no verde-garrafa.
    expect(getShopAccentColor('#1f4a38')).toBe('#1f4a38');
    expect(getShopAccentColor('#ffffff')).toBe('#1f4a38');
    expect(getShopAccentColor('invalida')).toBe('#1f4a38');
    expect(getShopAccentColor('#f59e0b')).not.toBe('#f59e0b');
  });

  it('botões principais não fixam texto preto sobre a cor da barbearia', () => {
    const footer = readFileSync('components/public-booking/PublicBookingFooter.tsx', 'utf8');
    expect(footer).not.toContain('text-black');
    const css = readFileSync('styles.css', 'utf8');
    expect(css).toContain('var(--shop-accent, var(--accent))');
    expect(css).toContain('var(--shop-on-accent, var(--on-ink))');
  });
});
