import React from 'react';

/** Peças visuais pequenas e reutilizadas pelas etapas do agendamento público. */

type SectionTitleProps = {
  step: string;
  title: string;
  description: string;
};

export const SectionTitle: React.FC<SectionTitleProps> = ({ step, title, description }) => (
  <div className="flex items-start gap-3">
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-[var(--accent-soft)] text-xs font-black text-[var(--color-accent)]">
      {step}
    </span>
    <span>
      <h2 data-booking-step-title tabIndex={-1} className="font-display text-lg font-bold text-foreground outline-none">{title}</h2>
      <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span>
    </span>
  </div>
);

type EmptyStateProps = {
  message: string;
  title?: string;
  action?: React.ReactNode;
  tone?: 'default' | 'warning';
};

export const EmptyState: React.FC<EmptyStateProps> = ({ message, title, action, tone = 'default' }) => (
  <div className={`rounded-md border p-4 text-sm ${
    tone === 'warning'
      ? 'ui-owner-status-warning'
      : 'ui-owner-empty'
  }`}>
    {title && <p className="font-display mb-1 text-base font-semibold text-foreground">{title}</p>}
    <p>{message}</p>
    {action && <div className="mt-3">{action}</div>}
  </div>
);

type SummaryRowProps = {
  label: string;
  value: string;
  highlight?: boolean;
};

export const SummaryRow: React.FC<SummaryRowProps> = ({ label, value, highlight = false }) => (
  <div className="flex items-center justify-between gap-4 rounded-md border border-border bg-surface px-3 py-2">
    <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{label}</span>
    <span className={`text-right text-sm font-bold tabular-nums ${highlight ? 'ui-booking-accent-text' : 'text-foreground'}`}>{value}</span>
  </div>
);
