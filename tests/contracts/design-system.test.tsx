import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuthLayout, Badge, Button, Card, EmptyState, FieldMessage, InlineNotice, Input, Label, LoadingState, PageHeader, Skeleton, Surface, Textarea } from '../../components/ui';

describe('branded design system foundations', () => {
  it('exposes predictable component variants without page context', () => {
    const html = renderToStaticMarkup(
      <Surface muted>
        <PageHeader title="Agenda" description="Operação do dia" />
        <Badge tone="success">Ativo</Badge>
        <Button variant="destructive">Excluir</Button>
        <EmptyState title="Sem horários" description="Ajuste os filtros." />
      </Surface>
    );

    expect(html).toContain('ui-surface-muted');
    expect(html).toContain('ui-badge-success');
    expect(html).toContain('ui-button-destructive');
    expect(html).toContain('Sem horários');
  });

  it('makes loading buttons busy and disabled', () => {
    const html = renderToStaticMarkup(<Button loading>Salvando</Button>);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('disabled=""');
  });

  it('supports accessible field association and error messages', () => {
    const html = renderToStaticMarkup(
      <div>
        <Label htmlFor="client-name">Cliente</Label>
        <Input id="client-name" aria-invalid aria-describedby="client-name-error" />
        <Textarea aria-label="Observações" disabled />
        <FieldMessage id="client-name-error" tone="error">Informe o cliente.</FieldMessage>
      </div>
    );

    expect(html).toContain('for="client-name"');
    expect(html).toContain('aria-describedby="client-name-error"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('disabled=""');
  });

  it('defines semantic tokens and visible focus styles', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8');
    for (const token of ['background', 'foreground', 'surface', 'border', 'primary', 'success', 'warning', 'destructive', 'focus-ring', 'disabled']) {
      expect(css).toContain(`--color-${token}`);
    }
    expect(css).toContain(':focus-visible');
    expect(css).toContain('prefers-reduced-motion');
  });

  it('defines the redesign tokens as the single source of truth', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8');
    const tokens: Record<string, string> = {
      '--bg': '#f7f7f5',
      '--surface': '#ffffff',
      '--ink': '#14150f',
      '--muted': '#5c5f55',
      '--line': '#dcdcd8',
      '--line-strong': '#a8a8a2',
      '--accent': '#1f4a38',
      '--accent-soft': '#dce7e0',
      '--success': '#1f4a38',
      '--danger': '#b3261e',
      '--warning': '#5c5f55',
      '--radius-sm': '6px',
      '--radius-md': '6px',
      '--radius-lg': '6px'
    };
    for (const [token, value] of Object.entries(tokens)) {
      expect(css).toContain(`${token}: ${value};`);
    }
    // Apelidos históricos apontam para os tokens, sem duplicar valores.
    expect(css).toContain('--color-background: var(--bg);');
    expect(css).toContain('--color-accent: var(--accent);');
    expect(css).toContain('--color-destructive: var(--danger);');
    // Fundo claro neutro em todo o aplicativo, sem sombra ou dourado.
    // Degradê só existe no agendamento público (véu da capa e brilho
    // sutil dos cartões), travado no teste de regressão abaixo.
    expect(css).toContain('color-scheme: light;');
    expect(css).not.toContain('--gold');
    expect(css).toContain('--shadow: none;');
    // Escala tipográfica 12/14/16/20/24/32/44/56 e ritmos de leitura.
    for (const size of ['12', '14', '16', '20', '24', '32', '44', '56']) {
      expect(css).toContain(`--text-${size}:`);
    }
    expect(css).toContain('--leading-body: 1.6;');
    expect(css).toContain('--leading-heading: 1.12;');
    expect(css).toContain('--tracking-heading: -0.02em;');
    // Foco visível e toque mínimo dos controles base.
    expect(css).toContain('outline: 2px solid var(--accent);');
    expect(css).toContain('outline-offset: 3px;');
    expect(css).toContain('--touch-min: 2.75rem;');
  });

  it('keeps the viewport zoomable for accessibility', () => {
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html).toContain('name="viewport" content="width=device-width, initial-scale=1.0"');
    expect(html).not.toContain('maximum-scale');
    expect(html).not.toContain('user-scalable=no');
    expect(html).toContain('<meta name="theme-color" content="#f7f7f5" />');
    expect(html).toContain('Archivo');
    expect(html).toContain('IBM+Plex+Mono');
    expect(html).not.toContain('Fraunces');
  });

  it('renders base components with variants, sizes and field feedback', () => {
    const html = renderToStaticMarkup(
      <Card>
        <Button variant="danger" size="sm">Desativar</Button>
        <Button variant="ghost" size="lg" loading>Salvando</Button>
        <Badge tone="accent">Plano Equipe</Badge>
        <Badge tone="danger">Atrasado</Badge>
        <Input label="Nome do cliente" hint="Como aparece na agenda." />
        <Input label="Telefone" error="Informe um telefone válido." />
        <Skeleton variant="text" />
        <EmptyState title="Nenhum agendamento" description="Os horários do dia aparecem aqui." />
      </Card>
    );

    expect(html).toContain('ui-card');
    expect(html).toContain('ui-button-danger');
    expect(html).toContain('ui-button-sm');
    expect(html).toContain('ui-button-ghost');
    expect(html).toContain('ui-button-lg');
    expect(html).toContain('ui-button-spinner');
    expect(html).toContain('ui-badge-accent');
    expect(html).toContain('ui-badge-danger');
    expect(html).toContain('Nome do cliente');
    expect(html).toContain('Como aparece na agenda.');
    expect(html).toContain('aria-describedby=');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('Informe um telefone válido.');
    expect(html).toContain('role="alert"');
    expect(html).toContain('ui-skeleton-text');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('Nenhum agendamento');
  });

  it('provides reusable accessible auth feedback states', () => {
    const html = renderToStaticMarkup(
      <AuthLayout>
        <InlineNotice tone="error">Falha recuperável</InlineNotice>
        <LoadingState title="Processando" description="Aguarde" />
      </AuthLayout>
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('ui-auth-shell');
  });
});

describe('proteção contra regressão visual', () => {
  const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8');

  it('mantém cartão, aviso, estado, selo e tabela na superfície clara', () => {
    // Fundo bege nunca é fundo de cartão/aviso/estado: o token atenuado
    // só existe como definição e apelidos históricos resolvem para a
    // superfície clara.
    expect(css).not.toMatch(/background(?:-color)?:\s*var\(--surface-muted\)/);
    expect(css).not.toMatch(/background(?:-color)?:\s*var\(--color-surface-muted\)/);
    expect(css).not.toMatch(/background(?:-color)?:\s*#ece8dc/i);
    expect(css).not.toMatch(/background(?:-color)?:\s*#fbfaf6/i);
    expect(css).toContain('.bg-surface-muted { background: var(--color-surface); }');
    expect(css).toMatch(/\.ui-surface-muted \{\s*background: var\(--color-surface\);/);
    expect(css).toMatch(/\.ui-card-muted \{\s*background: var\(--surface\);/);
    expect(css).toContain('--surface: #ffffff;');
  });

  it('mantém o fundo geral claro e neutro, sem voltar ao papel quente', () => {
    expect(css).toContain('--bg: #f7f7f5;');
    expect(css).not.toContain('--bg: #f3f1eb;');
    expect(css).toContain('--surface-muted: #eeeeea;');
    expect(css).not.toContain('#ece8dc');
    expect(css).toMatch(/body \{\s*background: var\(--bg\);/);
  });

  it('mantém faixa horizontal de cartões sem barra de rolagem visível', () => {
    const strip = css.match(/\.ui-booking-date-strip \{([^}]*)\}/)?.[1] ?? '';
    expect(strip).toContain('scrollbar-width: none;');
    expect(strip).not.toContain('scrollbar-width: thin;');
    expect(css).toMatch(/\.ui-booking-date-strip::-webkit-scrollbar \{\s*display: none;\s*\}/);
    expect(css).not.toContain('.ui-booking-date-strip::-webkit-scrollbar-thumb');
  });

  it('não reintroduz cores antigas grafite, dourado, marrom ou âmbar', () => {
    for (const antiga of ['#8a5a00', '--gold', '#d4af37', '#c9a227', '#b8860b', '#f59e0b', '#d97706']) {
      expect(css.toLowerCase()).not.toContain(antiga);
    }
  });

  it('mantém selos e rótulos na escala legível', () => {
    expect(css).toMatch(/\.ui-badge \{[^}]*font-size: var\(--text-12\);/);
    expect(css).not.toContain('font-size: 10px');
    expect(css).not.toContain('font-size: 0.625rem');
  });

  it('mantém seleção do agendamento público em sage com destaque legível', () => {
    // Padrão corrigido: fundo na cor da loja a 12% (neutro demais) e
    // texto na cor crua da loja (âmbar claro apagava data e preço do
    // resumo). Seleção volta a ser sage com borda/selo no tom ajustado.
    const cartao = css.match(/\.ui-public-booking-page \.ui-booking-choice-card\.is-selected \{([^}]*)\}/g) ?? [];
    const selecionado = cartao[cartao.length - 1] ?? '';
    expect(selecionado).toContain('background: var(--accent-soft);');
    expect(selecionado).toContain('border-color: var(--shop-accent, var(--accent));');
    expect(selecionado).not.toContain('--shop-primary-soft');
    const horario = css.match(/\.ui-public-booking-page \.ui-booking-slot-chip\.is-selected \{([^}]*)\}/g) ?? [];
    const chip = horario[horario.length - 1] ?? '';
    expect(chip).toContain('background: var(--accent-soft);');
    expect(chip).toContain('border-color: var(--shop-accent, var(--accent));');
    expect(chip).not.toContain('background: var(--shop-primary');
    const destaque = css.match(/\.ui-public-shell \.ui-booking-accent-text \{([^}]*)\}/)?.[1] ?? '';
    expect(destaque).toContain('color: var(--shop-accent, var(--accent));');
    expect(destaque).not.toContain('color: var(--shop-primary');
    const selo = css.match(/\.ui-public-shell \.ui-booking-check-circle \{([^}]*)\}/)?.[1] ?? '';
    expect(selo).toContain('background: var(--shop-accent, var(--accent));');
    expect(selo).toContain('color: var(--shop-on-accent, var(--on-ink));');
  });

  it('mantém véu verde funcional só na capa do agendamento público', () => {
    // Modelo das artes da marca aplicado só ao fluxo público: capa com
    // véu escuro verde em degradê, moldura fina e fallback editorial
    // sem capa. Degradê fora de seletor público é regressão do resto
    // do sistema, que segue editorial claro sem gradiente.
    const veil = css.match(/\.ui-booking-cover::after \{([^}]*)\}/)?.[1] ?? '';
    expect(veil).toContain('linear-gradient(180deg, rgb(16 42 31 / 0.12) 0%, rgb(13 36 27 / 0.34) 58%, rgb(10 30 22 / 0.66) 100%)');
    expect(veil).toContain('box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.28)');
    expect(veil).toContain('pointer-events: none;');
    const fallback = css.match(/\.ui-booking-cover-fallback \{([^}]*)\}/)?.[1] ?? '';
    expect(fallback).toContain('linear-gradient(180deg, #24503c 0%, var(--accent) 55%, var(--accent-hover) 100%)');
    const frame = css.match(/\.ui-booking-logo-frame \{([^}]*)\}/)?.[1] ?? '';
    expect(frame).toContain('border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--line));');
    // Cartões públicos claros com moldura fina sage, nunca tema escuro.
    expect(css).toMatch(/\.ui-public-shell \.ui-owner-card,[\s\S]*?border-color: color-mix\(in srgb, var\(--accent\) 22%, var\(--line\)\);/);
    expect(css).not.toContain('color-scheme: dark');
    // Todo degradê do arquivo é o véu funcional da capa pública:
    // nada de gradiente chamativo ou brilho decorativo em cartão,
    // botão ou no restante do sistema.
    for (const match of css.matchAll(/linear-gradient/g)) {
      const before = css.slice(css.lastIndexOf('}', match.index) + 1, match.index);
      expect(before).toContain('ui-booking-cover');
    }
    // Cabeçalho e tela final usam a mesma capa com véu/fallback.
    const header = readFileSync(new URL('../../components/public-booking/PublicBookingHeader.tsx', import.meta.url), 'utf8');
    const states = readFileSync(new URL('../../components/public-booking/PublicBookingStates.tsx', import.meta.url), 'utf8');
    expect(header).toContain('variant="header"');
    expect(states).toContain('variant="success"');
    expect(header).toContain('ui-booking-logo-frame');
    expect(states).toContain('ui-booking-logo-frame');
  });

  it('mantém o botão de saída com ícone limpo e formato padrão', () => {
    const shell = readFileSync(new URL('../../components/DashboardShell.tsx', import.meta.url), 'utf8');
    const barber = readFileSync(new URL('../../components/BarberDashboard.tsx', import.meta.url), 'utf8');
    // O ícone antigo de seta saindo de colchete não volta a nenhuma superfície.
    expect(shell).not.toContain('LogOut');
    expect(barber).not.toContain('LogOut');
    expect(shell).toContain('<Power size={18} strokeWidth={2}');
    expect(barber).toContain('<Power size={18} strokeWidth={2}');
    const logout = css.match(/\.ui-logout-button \{([^}]*)\}/)?.[1] ?? '';
    expect(logout).toContain('min-height: var(--touch-min);');
    expect(logout).toContain('border-radius: var(--radius-control);');
    expect(logout).toContain('gap: 0.5rem;');
    expect(css).toMatch(/\.ui-logout-button-icon-only \{[^}]*width: var\(--touch-min\);/);
  });
});
