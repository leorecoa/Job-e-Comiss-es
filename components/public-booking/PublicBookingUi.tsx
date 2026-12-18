import React from 'react';

/** Peças visuais pequenas e reutilizadas pelas etapas do agendamento público. */

type SectionTitleProps = {
  step: string;
  title: string;
  description: string;
};

export const SectionTitle: React.FC<SectionTitleProps> = ({ step, title, description }) => (
  <div className="flex items-start gap-3">
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-muted text-[11px] font-black text-foreground">
      {step}
    </span>
    <span>
      <span data-booking-step-title tabIndex={-1} className="block font-display text-lg font-bold text-foreground outline-none">{title}</span>
      <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span>
    </span>
  </div>
);

type EmptyStateProps = {
  message: string;
  tone?: 'default' | 'warning';
};

export const EmptyState: React.FC<EmptyStateProps> = ({ message, tone = 'default' }) => (
  <div className={`rounded-2xl border p-4 text-sm ${
    tone === 'warning'
      ? 'border-amber-500/20 bg-amber-500/10 text-amber-100'
      : 'ui-owner-empty'
  }`}>
    {message}
  </div>
);

type SummaryRowProps = {
  label: string;
  value: string;
  highlight?: boolean;
};

export const SummaryRow: React.FC<SummaryRowProps> = ({ label, value, highlight = false }) => (
  <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface px-3 py-2">
    <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{label}</span>
    <span className={`text-right text-sm font-bold ${highlight ? 'text-gold-700' : 'text-foreground'}`}>{value}</span>
  </div>
);
