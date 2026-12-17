import React from 'react';
import { getSubscriptionNotice, type EffectiveSubscriptionStatus } from '../utils/subscription';
import { Button, InlineNotice } from './ui';

/** Data curta em pt-BR (dia/mês/ano) a partir de um ISO com fuso; null se inválida. */
export const formatBillingDate = (value: string | null): string | null => {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(date);
};

type Props = {
  effectiveStatus: EffectiveSubscriptionStatus;
  trialEndsAt: string | null;
  graceUntil: string | null;
  /** Dono: botão leva à tela de planos. Barbeiro: sem botão (quem regulariza é o dono). */
  onAction?: () => void;
  now?: Date;
};

/**
 * Aviso de cobrança no painel (E3): teste acabando, tolerância de 3 dias,
 * bloqueado, cancelado ou aguardando pagamento. Em dia/grandfather não
 * renderiza nada.
 */
export const SubscriptionNoticeBanner: React.FC<Props> = ({
  effectiveStatus,
  trialEndsAt,
  graceUntil,
  onAction,
  now
}) => {
  const notice = getSubscriptionNotice({ effectiveStatus, trialEndsAt, graceUntil }, now);
  if (!notice) return null;
  const untilDate = formatBillingDate(notice.until);
  const untilText = untilDate
    ? notice.kind === 'past-due'
      ? ` Regularize até ${untilDate}.`
      : notice.kind === 'trial-ending'
        ? ` O teste termina em ${untilDate}.`
        : ''
    : '';
  return (
    <InlineNotice tone={notice.tone === 'warning' ? 'info' : notice.tone} className="mb-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-bold">{notice.title}</p>
          <p className="mt-1 text-sm">{notice.message}{untilText}</p>
          {!onAction && (notice.kind === 'blocked' || notice.kind === 'past-due' || notice.kind === 'canceled') && (
            <p className="mt-1 text-sm">Peça ao dono da barbearia para regularizar a assinatura.</p>
          )}
        </div>
        {onAction && (
          <Button type="button" onClick={onAction} className="shrink-0">
            {notice.actionLabel}
          </Button>
        )}
      </div>
    </InlineNotice>
  );
};
