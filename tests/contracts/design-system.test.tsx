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
      '--bg': '#efede8',
      '--surface': '#ffffff',
      '--ink': '#1c1a17',
      '--muted': '#5f5a52',
      '--line': '#d8d2c6',
      '--line-strong': '#a89f8f',
      '--gold': '#9c7422',
      '--gold-soft': '#f3e8d2',
      '--success': '#1f5a46',
      '--danger': '#8a3e35',
      '--warning': '#7d5018',
      '--radius-sm': '10px',
      '--radius-md': '16px',
      '--radius-lg': '22px'
    };
    for (const [token, value] of Object.entries(tokens)) {
      expect(css).toContain(`${token}: ${value};`);
    }
    // Apelidos históricos apontam para os tokens, sem duplicar valores.
    expect(css).toContain('--color-background: var(--bg);');
    expect(css).toContain('--color-accent: var(--gold);');
    expect(css).toContain('--color-destructive: var(--danger);');
    // Papel neutro do #291, sem voltar ao bege anterior.
    expect(css).not.toContain('#f4efe4');
    // Escala tipográfica 12/14/16/20/24/32/44/56 e ritmos de leitura.
    for (const size of ['12', '14', '16', '20', '24', '32', '44', '56']) {
      expect(css).toContain(`--text-${size}:`);
    }
    expect(css).toContain('--leading-body: 1.6;');
    expect(css).toContain('--leading-heading: 1.15;');
    expect(css).toContain('--tracking-heading: -0.03em;');
    // Foco visível e toque mínimo dos controles base.
    expect(css).toContain('outline: 2px solid var(--gold);');
    expect(css).toContain('outline-offset: 3px;');
    expect(css).toContain('--touch-min: 2.75rem;');
  });

  it('keeps the viewport zoomable for accessibility', () => {
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html).toContain('name="viewport" content="width=device-width, initial-scale=1.0"');
    expect(html).not.toContain('maximum-scale');
    expect(html).not.toContain('user-scalable=no');
    expect(html).not.toContain('#f4efe4');
  });

  it('renders base components with variants, sizes and field feedback', () => {
    const html = renderToStaticMarkup(
      <Card>
        <Button variant="danger" size="sm">Desativar</Button>
        <Button variant="ghost" size="lg" loading>Salvando</Button>
        <Badge tone="gold">Plano Equipe</Badge>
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
    expect(html).toContain('ui-badge-gold');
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
