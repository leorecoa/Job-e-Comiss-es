import React, { useCallback, useEffect, useState } from 'react';
import {
  PlatformAdminError,
  getPlatformAdminOverview,
  type AdminBarbershop,
  type AdminEffectiveStatus,
  type PlatformAdminOverview
} from '../services/platformAdminRepository';
import { Badge, Button, InlineNotice, Input, Skeleton, Surface } from './ui';

/**
 * Painel global do Super Admin (fase 3), rota /admin — somente leitura.
 * Quem decide o acesso é o servidor/banco (platform_admins): dono ou
 * barbeiro comum que abrir a rota vê só o aviso de sem permissão.
 * Identidade grafite/dourado, títulos em Fraunces e corpo em IBM Plex
 * Sans (tokens existentes). A legenda no fim da tela explica cada
 * indicador, estado e ação em linguagem simples.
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

const STATUS_TONE: Record<AdminEffectiveStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  unassigned: 'neutral',
  pending: 'warning',
  trial: 'success',
  active: 'success',
  past_due: 'warning',
  blocked: 'danger',
  canceled: 'neutral'
};

const PAYMENT_EVENT_LABEL: Record<string, string> = {
  PAYMENT_CONFIRMED: 'Pagamento confirmado',
  PAYMENT_RECEIVED: 'Pagamento recebido',
  PAYMENT_OVERDUE: 'Cobrança vencida',
  PAYMENT_DELETED: 'Cobrança excluída',
  SUBSCRIPTION_DELETED: 'Assinatura excluída no provedor',
  SUBSCRIPTION_INACTIVATED: 'Assinatura inativada no provedor'
};

const PAYMENT_RESULT_LABEL: Record<string, string> = {
  processed: 'Aplicado',
  processed_noop: 'Registrado, sem efeito',
  pending_unknown_subscription: 'Pendente: aguardando a assinatura ser gravada',
  ignored_unknown_subscription: 'Pendente (registro antigo)',
  ignored_tenant_mismatch: 'Ignorado: barbearia divergente',
  ignored_event: 'Ignorado: evento sem efeito',
  ignored_canceled: 'Ignorado: assinatura já cancelada',
  ignored_stale_event: 'Ignorado: evento antigo, fora de ordem'
};

const AUDIT_ACTION_LABEL: Record<string, string> = {
  overview_viewed: 'Abriu o painel',
  overview_searched: 'Buscou no painel',
  overview_denied: 'Tentativa sem permissão'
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

const formatPercent = (value: number | null): string =>
  value === null ? '—' : `${value.toLocaleString('pt-BR')}%`;

const paymentMethodLabel = (method: string | null): string =>
  method === 'pix' ? 'Pix' : method === 'credit_card' ? 'Cartão de crédito' : '—';

const MetricCard: React.FC<{ label: string; value: string; detail?: string }> = ({
  label, value, detail
}) => (
  <Surface className="p-4">
    <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{label}</p>
    <p className="mt-1 font-display text-3xl font-bold text-foreground">{value}</p>
    {detail && <p className="mt-1 text-sm text-muted-foreground">{detail}</p>}
  </Surface>
);

const SectionTitle: React.FC<{ children: React.ReactNode; detail?: string }> = ({
  children, detail
}) => (
  <div className="mt-8">
    <h2 className="font-display text-2xl font-bold text-foreground">{children}</h2>
    {detail && <p className="mt-1 text-sm text-muted-foreground">{detail}</p>}
  </div>
);

const ShopRow: React.FC<{ shop: AdminBarbershop }> = ({ shop }) => {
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
          ? <>Plano {subscription.planName || subscription.planCode || '—'} · {formatAdminMoney(subscription.priceCents)}/mês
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

export type PlatformAdminPanelViewProps = {
  overview: PlatformAdminOverview | null;
  loading: boolean;
  error: string | null;
  forbidden: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onRefresh: () => void;
};

export const PlatformAdminPanelView: React.FC<PlatformAdminPanelViewProps> = (props) => {
  const { overview, loading, error, forbidden, search } = props;
  const metrics = overview?.metrics;
  const counts = overview?.statusCounts;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <p className="text-xs font-bold uppercase tracking-widest text-accent-600">
        Administração do sistema
      </p>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-4xl font-bold text-foreground">Super Admin</h1>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={props.onRefresh} disabled={loading}>
            Atualizar
          </Button>
          <a className="ui-button ui-button-secondary inline-flex items-center no-underline" href="/">Voltar ao painel</a>
        </div>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
        Visão de todas as barbearias, assinaturas e pagamentos registrados.
        Somente leitura: nada aqui altera a conta de um cliente, e cada
        abertura desta tela fica registrada na auditoria.
        {overview?.admin.email && <> Você está como {overview.admin.email}.</>}
      </p>

      {loading && !overview && (
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
          <Skeleton /><Skeleton /><Skeleton /><Skeleton />
        </div>
      )}
      {!loading && forbidden && (
        <InlineNotice tone="error" className="mt-6">
          {error || 'Esta conta não tem acesso à administração do sistema.'}
        </InlineNotice>
      )}
      {!loading && !forbidden && error && (
        <div className="mt-6">
          <InlineNotice tone="error">{error}</InlineNotice>
          <Button type="button" variant="secondary" className="mt-3" onClick={props.onRefresh}>
            Tentar novamente
          </Button>
        </div>
      )}

      {overview && metrics && counts && (
        <>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label="MRR contratado (assinaturas ativas)" value={formatAdminMoney(metrics.mrrCents)}
              detail={`Contratado, não recebido: não é receita em caixa nem lucro. Em risco (tolerância/bloqueio): ${formatAdminMoney(metrics.mrrAtRiskCents)} · potencial do teste grátis: ${formatAdminMoney(metrics.trialPotentialCents)}`} />
            <MetricCard label="Estabelecimentos" value={String(metrics.totalBarbershops)}
              detail={`${metrics.activeBarbershops} ativos · ${metrics.totalClients} clientes atendidos`} />
            <MetricCard label="Usuários" value={String(metrics.totalUsers)}
              detail={`${metrics.ownerUsers} donos · ${metrics.barberUsers} barbeiros · ${metrics.activeUsers} ativos`} />
            <MetricCard label="Assinaturas" value={String(metrics.totalSubscriptions)}
              detail={`${metrics.newSubscriptions30d} novas nos últimos 30 dias`} />
          </div>

          <SectionTitle detail="Valores do livro de cobranças do provedor, separados do MRR contratado. Lucro efetivo exige também as despesas da plataforma, que ainda não entram neste painel.">
            Receita das assinaturas
          </SectionTitle>
          {overview.chargesSummary ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard label="Recebido (líquido informado)"
                value={formatAdminMoney(overview.chargesSummary.receivedNetCents)}
                detail={`Bruto recebido: ${formatAdminMoney(overview.chargesSummary.receivedGrossCents)}${overview.chargesSummary.receivedWithoutNetCount > 0 ? ` · ${overview.chargesSummary.receivedWithoutNetCount} cobrança(s) sem líquido informado` : ''}`} />
              <MetricCard label="Confirmado, aguardando liberação"
                value={formatAdminMoney(overview.chargesSummary.confirmedGrossCents)}
                detail="Pago pelo cliente, saldo ainda não liberado pelo provedor." />
              <MetricCard label="Pendente e vencido"
                value={formatAdminMoney(
                  overview.chargesSummary.pendingGrossCents
                  + overview.chargesSummary.overdueGrossCents)}
                detail={`Pendente: ${formatAdminMoney(overview.chargesSummary.pendingGrossCents)} · vencido: ${formatAdminMoney(overview.chargesSummary.overdueGrossCents)}`} />
              <MetricCard label="Taxas e estornos"
                value={formatAdminMoney(overview.chargesSummary.feesCents)}
                detail={`Taxas do provedor nas cobranças confirmadas/recebidas · estornos: ${formatAdminMoney(overview.chargesSummary.refundedCents)} · chargebacks: ${formatAdminMoney(overview.chargesSummary.chargebackGrossCents)}`} />
            </div>
          ) : (
            <InlineNotice tone="info" className="mt-3">
              Livro de cobranças ainda não ativado neste ambiente: receita recebida,
              taxas e estornos aparecem aqui após a aplicação da migração do livro.
              Até lá, o MRR acima é somente valor contratado.
            </InlineNotice>
          )}

          <SectionTitle detail="Estado efetivo de cada barbearia hoje, já com teste, tolerância e bloqueio calculados.">
            Assinaturas por estado
          </SectionTitle>
          <div className="mt-3 flex flex-wrap gap-2">
            {(Object.keys(ADMIN_STATUS_LABEL) as AdminEffectiveStatus[]).map((status) => (
              <Badge key={status} tone={STATUS_TONE[status]}>
                {ADMIN_STATUS_LABEL[status]}: {counts[status]}
              </Badge>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Cancelamento: {formatPercent(metrics.cancellationRatePercent)} das assinaturas já
            criadas ({metrics.cancellations30d} nos últimos 30 dias) · retenção:{' '}
            {formatPercent(metrics.retentionRatePercent)}. Base: estado atual das assinaturas.
          </p>

          <SectionTitle detail="Preço, limite de barbeiros e teste vêm do cadastro de planos no banco.">
            Planos e limites
          </SectionTitle>
          <Surface className="mt-3 p-4">
            <ul>
              {overview.plans.map((plan) => (
                <li key={plan.code} className="flex flex-wrap justify-between gap-2 border-b border-border py-3 last:border-b-0">
                  <span className="font-bold text-foreground">{plan.name}</span>
                  <span className="text-sm text-muted-foreground">
                    {formatAdminMoney(plan.priceCents)}/mês · até {plan.maxBarbers ?? '—'} barbeiros
                    {' '}· {plan.trialDays ?? '—'} dias de teste · {plan.subscriptions} assinaturas
                    {' '}({plan.activeSubscriptions} ativas) · MRR {formatAdminMoney(plan.mrrCents)}
                  </span>
                </li>
              ))}
            </ul>
          </Surface>

          <SectionTitle detail="Busque por barbearia, dono, e-mail, plano ou id. A busca filtra só esta lista; os indicadores acima são sempre globais.">
            Barbearias
          </SectionTitle>
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => { event.preventDefault(); props.onSearchSubmit(); }}
          >
            <Input
              type="search"
              value={search}
              onChange={(event) => props.onSearchChange(event.target.value)}
              placeholder="Buscar barbearia, dono, e-mail, plano ou id"
              aria-label="Buscar barbearia, dono, e-mail, plano ou id"
              className="flex-1"
            />
            <Button type="submit" disabled={loading}>Buscar</Button>
          </form>
          <Surface className="mt-3 p-4">
            {overview.barbershops.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma barbearia encontrada para essa busca. Confira o termo ou limpe a busca para ver todas.
              </p>
            ) : (
              <ul>{overview.barbershops.map((shop) => <ShopRow key={shop.id} shop={shop} />)}</ul>
            )}
          </Surface>

          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <SectionTitle>Assinaturas mais recentes</SectionTitle>
              <Surface className="mt-3 p-4">
                {overview.recentSubscriptions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhuma assinatura criada ainda.</p>
                ) : (
                  <ul>
                    {overview.recentSubscriptions.map((shop) => (
                      <li key={shop.id} className="border-b border-border py-3 last:border-b-0">
                        <p className="font-bold text-foreground">{shop.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {shop.subscription?.planName || 'Plano'} · {ADMIN_STATUS_LABEL[shop.effectiveStatus]}
                          {' '}· assinou em {formatAdminDate(shop.subscription?.createdAt ?? null)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Surface>
            </div>
            <div>
              <SectionTitle>Cancelamentos e retenção de dados</SectionTitle>
              <Surface className="mt-3 p-4">
                {overview.cancellations.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhum cancelamento registrado.</p>
                ) : (
                  <ul>
                    {overview.cancellations.map((shop) => (
                      <li key={shop.id} className="border-b border-border py-3 last:border-b-0">
                        <p className="font-bold text-foreground">{shop.name}</p>
                        <p className="text-sm text-muted-foreground">
                          Cancelou em {formatAdminDate(shop.subscription?.canceledAt ?? null)}
                          {' '}· dados guardados até {formatAdminDate(shop.subscription?.dataRetentionUntil ?? null)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Surface>
            </div>
          </div>

          <SectionTitle detail="Eventos que o provedor de pagamento já enviou e como foram tratados. Cobranças individuais e valores ficam no provedor e no histórico do dono.">
            Pagamentos registrados
          </SectionTitle>
          <Surface className="mt-3 p-4">
            {overview.paymentEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum evento de pagamento registrado ainda. Eles aparecem aqui quando a cobrança estiver ativa e o provedor confirmar pagamentos.
              </p>
            ) : (
              <ul>
                {overview.paymentEvents.map((event) => (
                  <li key={event.eventId} className="flex flex-wrap justify-between gap-2 border-b border-border py-3 last:border-b-0">
                    <span className="text-foreground">
                      {PAYMENT_EVENT_LABEL[event.eventType] || event.eventType}
                      {event.barbershopName ? ` — ${event.barbershopName}` : ''}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {PAYMENT_RESULT_LABEL[event.result] || event.result} · {formatAdminDate(event.processedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Surface>

          <SectionTitle detail="Quem abriu este painel, quando, e tentativas sem permissão.">
            Atividades administrativas
          </SectionTitle>
          <Surface className="mt-3 p-4">
            {overview.auditLog.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma atividade registrada ainda.</p>
            ) : (
              <ul>
                {overview.auditLog.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap justify-between gap-2 border-b border-border py-3 last:border-b-0">
                    <span className="text-foreground">
                      {AUDIT_ACTION_LABEL[entry.action] || entry.action}
                      {entry.adminEmail ? ` — ${entry.adminEmail}` : ''}
                    </span>
                    <span className="text-sm text-muted-foreground">{formatAdminDate(entry.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Surface>

          <SectionTitle>Legenda — o que cada número e estado significa</SectionTitle>
          <Surface className="mt-3 p-4">
            <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
              <li><strong className="text-foreground">MRR contratado</strong>: soma mensal dos planos com assinatura ativa, pelo preço atual do plano. É valor contratado, não receita recebida nem lucro. Receita, taxas e estornos vêm do livro de cobranças do provedor, na seção acima; despesas da plataforma ainda não entram, então lucro efetivo não é calculado aqui. Quem está em teste grátis ainda não paga (é o “potencial”); quem venceu e está na tolerância ou bloqueado é o “em risco”.</li>
              <li><strong className="text-foreground">Ativa</strong>: assinatura dentro do período vigente; o estado não confirma, sozinho, o recebimento do valor. <strong className="text-foreground">Em teste grátis</strong>: nos 14 dias iniciais, sem cobrança. <strong className="text-foreground">Aguardando pagamento</strong>: assinatura criada, primeira confirmação ainda não chegou.</li>
              <li><strong className="text-foreground">Inadimplente (tolerância)</strong>: venceu há até 3 dias; a agenda do cliente continua funcionando. <strong className="text-foreground">Bloqueada</strong>: tolerância vencida; novos agendamentos pausados até pagar, dados preservados.</li>
              <li><strong className="text-foreground">Cancelada</strong>: assinatura encerrada; os dados ficam guardados por 30 dias. <strong className="text-foreground">Sem assinatura</strong>: anomalia operacional; novos agendamentos pausados até assinar um plano (parceira fundadora é estado próprio, sem cobrança).</li>
              <li><strong className="text-foreground">Clientes atendidos</strong>: telefones distintos já agendados em cada barbearia, somados. <strong className="text-foreground">Cancelamento/retenção</strong>: calculados sobre o estado atual das assinaturas já criadas.</li>
              <li><strong className="text-foreground">Ações desta tela</strong>: buscar (filtra a lista), atualizar (relê os dados) e voltar ao painel. Nenhuma ação aqui cobra, bloqueia ou apaga nada de um cliente — e cada abertura fica na auditoria acima.</li>
            </ul>
          </Surface>
        </>
      )}
    </main>
  );
};

export const PlatformAdminPanel: React.FC = () => {
  const [overview, setOverview] = useState<PlatformAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  const load = useCallback(async (term: string) => {
    setLoading(true);
    try {
      const data = await getPlatformAdminOverview(term);
      setOverview(data);
      setError(null);
      setForbidden(false);
    } catch (loadError) {
      setForbidden(loadError instanceof PlatformAdminError && loadError.httpStatus === 403);
      setError(loadError instanceof Error
        ? loadError.message
        : 'Não foi possível carregar a administração agora. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(appliedSearch); }, [load, appliedSearch]);

  return (
    <PlatformAdminPanelView
      overview={overview}
      loading={loading}
      error={error}
      forbidden={forbidden}
      search={search}
      onSearchChange={setSearch}
      onSearchSubmit={() => setAppliedSearch(search)}
      onRefresh={() => void load(appliedSearch)}
    />
  );
};
