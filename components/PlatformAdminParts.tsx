import React from 'react';
import type {
  AdminBarbershop,
  AdminEffectiveStatus
} from '../services/platformAdminRepository';
import { Badge, Surface } from './ui';

/**
 * Rótulos, formatação e peças da tela de administração da plataforma.
 * Extraído de PlatformAdminPanel sem mudança de comportamento; o painel
 * reexporta os rótulos e formatadores para compatibilidade.
 */

export const ADMIN_STATUS_LABEL: Record<AdminEffectiveStatus, string> = {
  unassigned: 'Sem assinatura',
  pending: 'Aguardando pagamento',
  trial: 'Em teste grátis',
  active: 'Ativa',
  past_due: 'Inadimplente (tolerância)',
  blocked: 'Bloqueada',
  canceled: 'Cancelada'
};

export const STATUS_TONE: Record<AdminEffectiveStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  unassigned: 'neutral',
  pending: 'warning',
  trial: 'success',
  active: 'success',
  past_due: 'warning',
  blocked: 'danger',
  canceled: 'neutral'
};

export const PAYMENT_EVENT_LABEL: Record<string, string> = {
  PAYMENT_CONFIRMED: 'Pagamento confirmado',
  PAYMENT_RECEIVED: 'Pagamento recebido',
  PAYMENT_OVERDUE: 'Cobrança vencida',
  PAYMENT_DELETED: 'Cobrança excluída',
  SUBSCRIPTION_DELETED: 'Assinatura excluída no provedor',
  SUBSCRIPTION_INACTIVATED: 'Assinatura inativada no provedor'
};

export const PAYMENT_RESULT_LABEL: Record<string, string> = {
  processed: 'Aplicado',
  processed_noop: 'Registrado, sem efeito',
  pending_unknown_subscription: 'Pendente: aguardando a assinatura ser gravada',
  ignored_unknown_subscription: 'Pendente (registro antigo)',
  ignored_tenant_mismatch: 'Ignorado: barbearia divergente',
  ignored_event: 'Ignorado: evento sem efeito',
  ignored_canceled: 'Ignorado: assinatura já cancelada',
  ignored_stale_event: 'Ignorado: evento antigo, fora de ordem'
};

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  overview_viewed: 'Abriu o painel',
  overview_searched: 'Buscou no painel',
  overview_denied: 'Tentativa sem permissão'
};

const PLAN_CODE_LABEL: Record<string, string> = {
  essencial: 'Essencial',
  equipe: 'Equipe',
  founding_partner: 'Parceira fundadora'
};

export const formatAdminMoney = (cents: number | null): string =>
  cents === null
    ? '—'
    : (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatAdminDate = (iso: string | null): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

export const formatPercent = (value: number | null): string =>
  value === null ? '—' : `${value.toLocaleString('pt-BR')}%`;

const paymentMethodLabel = (method: string | null): string =>
  method === 'pix' ? 'Pix' : method === 'credit_card' ? 'Cartão de crédito' : '—';

export const MetricCard: React.FC<{ label: string; value: string; detail?: string }> = ({
  label, value, detail
}) => (
  <Surface className="p-4">
    <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{label}</p>
    <p className="mt-1 font-display text-3xl font-bold text-foreground">{value}</p>
    {detail && <p className="mt-1 text-sm text-muted-foreground">{detail}</p>}
  </Surface>
);

export const SectionTitle: React.FC<{ children: React.ReactNode; detail?: string }> = ({
  children, detail
}) => (
  <div className="mt-8">
    <h2 className="font-display text-2xl font-bold text-foreground">{children}</h2>
    {detail && <p className="mt-1 text-sm text-muted-foreground">{detail}</p>}
  </div>
);

export const ShopRow: React.FC<{ shop: AdminBarbershop }> = ({ shop }) => {
  const subscription = shop.subscription;
  return (
    <li className="border-b border-border py-4 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-bold text-foreground">
            {shop.name}
            {!shop.active && <span className="ml-2 text-sm font-normal text-muted-foreground">(inativa)</span>}
          </p>
          <p className="text-sm text-muted-foreground">
            /book/{shop.slug} · desde {formatAdminDate(shop.createdAt)}
          </p>
          <p className="text-sm text-muted-foreground">
            Dono: {shop.ownerName || '—'}{shop.ownerEmail ? ` (${shop.ownerEmail})` : ''}
          </p>
        </div>
        <Badge tone={STATUS_TONE[shop.effectiveStatus]}>
          {ADMIN_STATUS_LABEL[shop.effectiveStatus]}
        </Badge>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {subscription
          ? <>Plano {subscription.planName || (subscription.planCode ? PLAN_CODE_LABEL[subscription.planCode] || 'plano cadastrado' : '—')} · {formatAdminMoney(subscription.priceCents)}/mês
            {' '}· limite de {subscription.maxBarbers ?? '—'} barbeiros
            {' '}· {paymentMethodLabel(subscription.paymentMethod)}
            {' '}· próxima cobrança {formatAdminDate(subscription.currentPeriodEndsAt || subscription.trialEndsAt)}</>
          : 'Sem assinatura registrada: anomalia operacional, novos agendamentos pausados.'}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {shop.activeBarbers} de {shop.totalBarbers} barbeiros ativos · {shop.activeUsers} usuários ativos
        {' '}· {shop.totalClients} clientes atendidos · id {shop.id}
      </p>
    </li>
  );
};

