import React, { useCallback, useEffect, useState } from 'react';
import {
  SupportError,
  addSupportNote,
  getSupportDetail,
  getSupportOverview,
  resendSupportInvitation,
  unblockSupportTarget,
  type StaffRole,
  type SupportAccessIssue,
  type SupportBarbershop,
  type SupportDetail,
  type SupportEffectiveStatus,
  type SupportInvitation,
  type SupportOverview
} from '../services/supportRepository';
import { Badge, Button, InlineNotice, Input, Skeleton, Surface, Textarea } from './ui';

/**
 * Área de suporte (fase 4), rota /suporte — grafite/dourado.
 * Quem decide o acesso é o servidor/banco (platform_admins.role):
 * proprietário/barbeiro comum que abrir a rota vê só o aviso de sem
 * permissão. Suporte consulta e diagnostica, reenvia convite, reativa
 * cadastro inativo com motivo e registra observações — nunca mexe em
 * financeiro, nunca apaga dado e nunca concede privilégio. Ações
 * sensíveis pedem confirmação explícita nesta tela e tudo fica na
 * auditoria mostrada no histórico.
 */

export const SUPPORT_STATUS_LABEL: Record<SupportEffectiveStatus, string> = {
  unassigned: 'Sem assinatura',
  pending: 'Aguardando pagamento',
  trial: 'Em teste grátis',
  active: 'Ativa',
  past_due: 'Inadimplente (tolerância)',
  blocked: 'Bloqueada',
  canceled: 'Cancelada'
};

const STATUS_TONE: Record<SupportEffectiveStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  unassigned: 'neutral',
  pending: 'warning',
  trial: 'success',
  active: 'success',
  past_due: 'warning',
  blocked: 'danger',
  canceled: 'neutral'
};

export const STAFF_ROLE_LABEL: Record<StaffRole, string> = {
  super_admin: 'Super Admin',
  support: 'Suporte'
};

const AUDIT_ACTION_LABEL: Record<string, string> = {
  support_viewed: 'Abriu a área de suporte',
  support_searched: 'Buscou barbearia',
  support_shop_viewed: 'Abriu o detalhe da barbearia',
  support_denied: 'Tentativa sem permissão',
  support_note_added: 'Registrou observação interna',
  support_invite_resent: 'Reenviou convite de equipe',
  support_access_unblocked: 'Desbloqueio operacional (reativação)',
  support_action_rejected: 'Ação recusada pelas regras'
};

const INVITATION_STATE_LABEL: Record<SupportInvitation['state'], string> = {
  pending: 'Aguardando aceite',
  expired: 'Expirado',
  accepted: 'Aceito',
  revoked: 'Revogado'
};

const ISSUE_TONE: Record<SupportAccessIssue['severity'], 'danger' | 'warning' | 'neutral'> = {
  danger: 'danger',
  warning: 'warning',
  info: 'neutral'
};

export const formatSupportDate = (iso: string | null): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const SectionTitle: React.FC<{ children: React.ReactNode; detail?: string }> = ({
  children, detail
}) => (
  <div className="mt-8">
    <h2 className="font-display text-2xl font-bold text-foreground">{children}</h2>
    {detail && <p className="mt-1 text-sm text-muted-foreground">{detail}</p>}
  </div>
);

export type PendingUnblock = {
  targetType: 'barbershop' | 'profile' | 'barber';
  targetId: string;
  label: string;
};

export type SupportPanelViewProps = {
  overview: SupportOverview | null;
  detail: SupportDetail | null;
  loading: boolean;
  detailLoading: boolean;
  acting: boolean;
  error: string | null;
  forbidden: boolean;
  notice: string | null;
  search: string;
  noteDraft: string;
  resentLink: string | null;
  pendingUnblock: PendingUnblock | null;
  unblockReason: string;
  pendingResend: SupportInvitation | null;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onRefresh: () => void;
  onSelectShop: (shop: SupportBarbershop) => void;
  onNoteDraftChange: (value: string) => void;
  onAddNote: () => void;
  onAskUnblock: (issue: SupportAccessIssue) => void;
  onUnblockReasonChange: (value: string) => void;
  onConfirmUnblock: () => void;
  onCancelUnblock: () => void;
  onAskResend: (invitation: SupportInvitation) => void;
  onConfirmResend: () => void;
  onCancelResend: () => void;
};

const ShopRow: React.FC<{
  shop: SupportBarbershop;
  selected: boolean;
  onSelect: () => void;
}> = ({ shop, selected, onSelect }) => (
  <li className="border-b border-border py-4 last:border-b-0">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p className="font-bold text-foreground">
          {shop.name}
          {!shop.active && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">(inativa)</span>
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          /book/{shop.slug} · desde {formatSupportDate(shop.createdAt)}
        </p>
        <p className="text-sm text-muted-foreground">
          Proprietário: {shop.ownerName || '—'}
          {shop.ownerEmail ? ` (${shop.ownerEmail})` : ''}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {shop.activeUsers} de {shop.totalUsers} usuários ativos ·{' '}
          {shop.activeBarbers} de {shop.totalBarbers} barbeiros ativos
          {shop.expiredInvitations > 0
            && ` · ${shop.expiredInvitations} convite(s) expirado(s)`}
          {shop.pendingInvitations > 0
            && ` · ${shop.pendingInvitations} convite(s) aguardando aceite`}
        </p>
      </div>
      <div className="flex flex-col items-end gap-2">
        <Badge tone={STATUS_TONE[shop.effectiveStatus]}>
          {SUPPORT_STATUS_LABEL[shop.effectiveStatus]}
        </Badge>
        <Button type="button" variant={selected ? 'primary' : 'secondary'} onClick={onSelect}>
          {selected ? 'Atendendo' : 'Atender'}
        </Button>
      </div>
    </div>
  </li>
);

export const SupportPanelView: React.FC<SupportPanelViewProps> = (props) => {
  const { overview, detail, loading, error, forbidden } = props;
  const role = overview?.staff.role ?? detail?.staff.role ?? null;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <p className="text-xs font-bold uppercase tracking-widest text-accent-600">
        Atendimento ao cliente
      </p>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-4xl font-bold text-foreground">Suporte</h1>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={props.onRefresh} disabled={loading}>
            Atualizar
          </Button>
          <a className="ui-button ui-button-secondary inline-flex items-center no-underline" href="/">
            Voltar ao painel
          </a>
        </div>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
        Consulte barbearias e usuários, diagnostique problemas de acesso,
        reenvie convites, reative cadastros inativos com motivo e registre
        observações internas. Nada aqui cobra, apaga dados ou concede
        acesso de administrador — e cada ação fica no histórico.
        {role && (
          <> Você está como {STAFF_ROLE_LABEL[role]}
            {overview?.staff.email ? ` (${overview.staff.email})` : ''}.</>
        )}
      </p>

      {loading && !overview && (
        <div className="mt-6 grid gap-3 sm:grid-cols-2" aria-busy="true">
          <Skeleton /><Skeleton />
        </div>
      )}
      {!loading && forbidden && (
        <InlineNotice tone="error" className="mt-6">
          {error || 'Esta conta não tem acesso ao suporte do sistema.'}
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
      {props.notice && (
        <InlineNotice tone="success" className="mt-6">{props.notice}</InlineNotice>
      )}
      {props.resentLink && (
        <Surface className="mt-6 p-4">
          <p className="font-bold text-foreground">Link do convite reenviado</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Envie este link para a pessoa convidada. Ele vale por 48 horas,
            aparece só agora e o link anterior foi revogado.
          </p>
          <Input
            readOnly
            value={props.resentLink}
            aria-label="Link do convite reenviado"
            className="mt-3 w-full"
            onFocus={(event) => event.target.select()}
          />
        </Surface>
      )}

      {overview && (
        <>
          <SectionTitle detail="Busque por barbearia, proprietário, e-mail, plano ou id e abra o atendimento.">
            Barbearias
          </SectionTitle>
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => { event.preventDefault(); props.onSearchSubmit(); }}
          >
            <Input
              type="search"
              value={props.search}
              onChange={(event) => props.onSearchChange(event.target.value)}
              placeholder="Buscar barbearia, proprietário, e-mail, plano ou id"
              aria-label="Buscar barbearia, proprietário, e-mail, plano ou id"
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
              <ul>
                {overview.barbershops.map((shop) => (
                  <ShopRow
                    key={shop.id}
                    shop={shop}
                    selected={detail?.barbershop.id === shop.id}
                    onSelect={() => props.onSelectShop(shop)}
                  />
                ))}
              </ul>
            )}
          </Surface>
        </>
      )}

      {props.detailLoading && (
        <div className="mt-6" aria-busy="true"><Skeleton /></div>
      )}

      {detail && (
        <>
          <SectionTitle detail={`Situação da assinatura: ${SUPPORT_STATUS_LABEL[detail.barbershop.effectiveStatus]}${detail.barbershop.subscription?.planName ? ` · plano ${detail.barbershop.subscription.planName}` : ''}${detail.barbershop.subscription?.currentPeriodEndsAt ? ` · período até ${formatSupportDate(detail.barbershop.subscription.currentPeriodEndsAt)}` : ''}${detail.barbershop.subscription?.graceUntil ? ` · tolerância até ${formatSupportDate(detail.barbershop.subscription.graceUntil)}` : ''}. Valores e cobranças não aparecem no suporte.`}>
            Atendimento — {detail.barbershop.name}
          </SectionTitle>

          <Surface className="mt-3 p-4">
            <p className="font-bold text-foreground">Diagnóstico de acesso</p>
            <ul className="mt-2 space-y-3">
              {detail.issues.map((issue) => (
                <li key={`${issue.code}-${issue.targetId || ''}`} className="flex flex-wrap items-start justify-between gap-2">
                  <div className="max-w-2xl">
                    <Badge tone={ISSUE_TONE[issue.severity]}>{issue.label}</Badge>
                    <p className="mt-1 text-sm text-muted-foreground">{issue.detail}</p>
                  </div>
                  {issue.targetType && issue.targetId && (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={props.acting}
                      onClick={() => props.onAskUnblock(issue)}
                    >
                      Reativar…
                    </Button>
                  )}
                </li>
              ))}
            </ul>

            {props.pendingUnblock && (
              <div className="mt-4 rounded-md border border-border p-4">
                <p className="font-bold text-foreground">
                  Confirmar desbloqueio operacional
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Você vai reativar: {props.pendingUnblock.label}. Isso não
                  altera assinatura nem cobrança. Escreva o motivo do
                  atendimento — ele fica registrado no histórico.
                </p>
                <Textarea
                  value={props.unblockReason}
                  onChange={(event) => props.onUnblockReasonChange(event.target.value)}
                  placeholder="Motivo (ex.: cliente pediu por telefone, cadastro desativado por engano)"
                  aria-label="Motivo do desbloqueio"
                  className="mt-3 w-full"
                  rows={3}
                />
                <div className="mt-3 flex gap-2">
                  <Button
                    type="button"
                    disabled={props.acting || props.unblockReason.trim().length < 3}
                    onClick={props.onConfirmUnblock}
                  >
                    Confirmar reativação
                  </Button>
                  <Button type="button" variant="secondary" onClick={props.onCancelUnblock}>
                    Voltar
                  </Button>
                </div>
              </div>
            )}
          </Surface>

          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <SectionTitle>Usuários</SectionTitle>
              <Surface className="mt-3 p-4">
                {detail.users.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhum usuário vinculado.</p>
                ) : (
                  <ul>
                    {detail.users.map((user) => (
                      <li key={user.id} className="border-b border-border py-3 last:border-b-0">
                        <p className="font-bold text-foreground">
                          {user.displayName || user.email || 'Usuário'}
                          <span className="ml-2 text-sm font-normal text-muted-foreground">
                            {user.role === 'owner' ? 'Proprietário' : 'Barbeiro'}
                            {user.active ? '' : ' · inativo'}
                          </span>
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {user.email || 'sem e-mail'} · e-mail{' '}
                          {user.emailConfirmedAt ? 'confirmado' : 'não confirmado'}
                          {' '}· último acesso {formatSupportDate(user.lastSignInAt)}
                          {user.barberName ? ` · profissional ${user.barberName}` : ''}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Surface>
            </div>
            <div>
              <SectionTitle>Barbeiros da agenda</SectionTitle>
              <Surface className="mt-3 p-4">
                {detail.barbers.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhum barbeiro cadastrado.</p>
                ) : (
                  <ul>
                    {detail.barbers.map((barber) => (
                      <li key={barber.id} className="border-b border-border py-3 last:border-b-0">
                        <p className="font-bold text-foreground">
                          {barber.name}
                          <span className="ml-2 text-sm font-normal text-muted-foreground">
                            {barber.active ? 'ativo' : 'inativo'}
                          </span>
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {barber.linkedEmail
                            ? `Login vinculado: ${barber.linkedEmail}`
                            : 'Sem login vinculado ainda'}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Surface>
            </div>
          </div>

          <SectionTitle detail="Reenviar gera um link novo de 48 horas e revoga o anterior. Convite já aceito não é reenviado.">
            Convites de equipe
          </SectionTitle>
          <Surface className="mt-3 p-4">
            {detail.invitations.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum convite emitido.</p>
            ) : (
              <ul>
                {detail.invitations.map((invite) => (
                  <li key={invite.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-border py-3 last:border-b-0">
                    <div>
                      <p className="font-bold text-foreground">
                        {invite.recipientEmail}
                        <span className="ml-2 text-sm font-normal text-muted-foreground">
                          {INVITATION_STATE_LABEL[invite.state]}
                        </span>
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Para {invite.barberName || 'barbeiro'} · emitido em{' '}
                        {formatSupportDate(invite.createdAt)} · vale até{' '}
                        {formatSupportDate(invite.expiresAt)}
                      </p>
                    </div>
                    {(invite.state === 'pending' || invite.state === 'expired'
                      || invite.state === 'revoked') && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={props.acting}
                        onClick={() => props.onAskResend(invite)}
                      >
                        Reenviar convite…
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {props.pendingResend && (
              <div className="mt-4 rounded-md border border-border p-4">
                <p className="font-bold text-foreground">Confirmar reenvio de convite</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Um link novo será gerado para {props.pendingResend.recipientEmail}
                  {' '}(vale 48 horas) e o link anterior deixará de funcionar.
                  Você compartilha o link manualmente com a pessoa convidada.
                </p>
                <div className="mt-3 flex gap-2">
                  <Button type="button" disabled={props.acting} onClick={props.onConfirmResend}>
                    Confirmar reenvio
                  </Button>
                  <Button type="button" variant="secondary" onClick={props.onCancelResend}>
                    Voltar
                  </Button>
                </div>
              </div>
            )}
          </Surface>

          <SectionTitle detail="Histórico de atendimento interno. O cliente nunca vê estas observações. Não registre senha, documento ou dado de cartão.">
            Observações internas
          </SectionTitle>
          <Surface className="mt-3 p-4">
            <Textarea
              value={props.noteDraft}
              onChange={(event) => props.onNoteDraftChange(event.target.value)}
              placeholder="O que foi atendido, combinado ou ficou pendente…"
              aria-label="Nova observação interna"
              className="w-full"
              rows={3}
            />
            <Button
              type="button"
              className="mt-3"
              disabled={props.acting || props.noteDraft.trim().length === 0}
              onClick={props.onAddNote}
            >
              Registrar observação
            </Button>
            {detail.notes.length > 0 && (
              <ul className="mt-4">
                {detail.notes.map((note) => (
                  <li key={note.id} className="border-b border-border py-3 last:border-b-0">
                    <p className="text-foreground">{note.body}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {note.authorEmail || 'Equipe'} ·{' '}
                      {note.authorRole === 'super_admin' ? 'Super Admin' : 'Suporte'} ·{' '}
                      {formatSupportDate(note.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Surface>

          <SectionTitle detail="Quem fez o quê neste atendimento, incluindo tentativas recusadas.">
            Histórico de ações
          </SectionTitle>
          <Surface className="mt-3 p-4">
            {detail.history.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma ação registrada ainda.</p>
            ) : (
              <ul>
                {detail.history.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap justify-between gap-2 border-b border-border py-3 last:border-b-0">
                    <span className="text-foreground">
                      {AUDIT_ACTION_LABEL[entry.action] || entry.action}
                      {entry.actorEmail ? ` — ${entry.actorEmail}` : ''}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {formatSupportDate(entry.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Surface>
        </>
      )}

      {overview && overview.recentActions.length > 0 && (
        <>
          <SectionTitle>Ações recentes do suporte</SectionTitle>
          <Surface className="mt-3 p-4">
            <ul>
              {overview.recentActions.map((entry) => (
                <li key={entry.id} className="flex flex-wrap justify-between gap-2 border-b border-border py-3 last:border-b-0">
                  <span className="text-foreground">
                    {AUDIT_ACTION_LABEL[entry.action] || entry.action}
                    {entry.targetBarbershopName ? ` — ${entry.targetBarbershopName}` : ''}
                    {entry.actorEmail ? ` · ${entry.actorEmail}` : ''}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {formatSupportDate(entry.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </Surface>
        </>
      )}

      <SectionTitle>Legenda — quem pode o quê</SectionTitle>
      <Surface className="mt-3 p-4">
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li><strong className="text-foreground">Super Admin</strong>: dono do sistema; vê o painel global com MRR e pagamentos e também usa esta área.</li>
          <li><strong className="text-foreground">Suporte</strong>: consulta barbearias/usuários e a situação da assinatura, diagnostica acesso, reenvia convite, reativa cadastro inativo com motivo e registra observações. Não vê valores nem dados de clientes da barbearia.</li>
          <li><strong className="text-foreground">Proprietário e barbeiro</strong>: só a própria barbearia/agenda no painel normal; esta área responde sem permissão para eles.</li>
          <li><strong className="text-foreground">O suporte nunca</strong>: cobra ou reembolsa, troca plano, desbloqueia assinatura inadimplente (resolve pelo pagamento), apaga dados ou concede acesso de administrador. Liberar alguém da equipe é manual, pelo dono do sistema.</li>
          <li><strong className="text-foreground">Confirmação e histórico</strong>: reenvio e reativação pedem confirmação (e motivo, na reativação) e tudo fica registrado com quem fez e quando.</li>
        </ul>
      </Surface>
    </main>
  );
};

export const SupportPanel: React.FC = () => {
  const [overview, setOverview] = useState<SupportOverview | null>(null);
  const [detail, setDetail] = useState<SupportDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [resentLink, setResentLink] = useState<string | null>(null);
  const [pendingUnblock, setPendingUnblock] = useState<PendingUnblock | null>(null);
  const [unblockReason, setUnblockReason] = useState('');
  const [pendingResend, setPendingResend] = useState<SupportInvitation | null>(null);

  const reportError = useCallback((loadError: unknown) => {
    setForbidden(loadError instanceof SupportError && loadError.httpStatus === 403);
    setError(loadError instanceof Error
      ? loadError.message
      : 'Não foi possível carregar o suporte agora. Tente novamente.');
  }, []);

  const loadOverview = useCallback(async (term: string) => {
    setLoading(true);
    try {
      const data = await getSupportOverview(term);
      setOverview(data);
      setError(null);
      setForbidden(false);
    } catch (loadError) {
      reportError(loadError);
    } finally {
      setLoading(false);
    }
  }, [reportError]);

  const loadDetail = useCallback(async (barbershopId: string) => {
    setDetailLoading(true);
    try {
      const data = await getSupportDetail(barbershopId);
      setDetail(data);
      setError(null);
      setForbidden(false);
    } catch (loadError) {
      reportError(loadError);
    } finally {
      setDetailLoading(false);
    }
  }, [reportError]);

  useEffect(() => { void loadOverview(appliedSearch); }, [loadOverview, appliedSearch]);

  const refreshAll = useCallback(async () => {
    setNotice(null);
    await loadOverview(appliedSearch);
    if (detail) await loadDetail(detail.barbershop.id);
  }, [appliedSearch, detail, loadDetail, loadOverview]);

  const runAction = useCallback(async (
    action: () => Promise<void>,
    successNotice: string
  ) => {
    if (!detail) return;
    setActing(true);
    setError(null);
    try {
      await action();
      setNotice(successNotice);
      await loadDetail(detail.barbershop.id);
      await loadOverview(appliedSearch);
    } catch (actionError) {
      reportError(actionError);
    } finally {
      setActing(false);
    }
  }, [appliedSearch, detail, loadDetail, loadOverview, reportError]);

  return (
    <SupportPanelView
      overview={overview}
      detail={detail}
      loading={loading}
      detailLoading={detailLoading}
      acting={acting}
      error={error}
      forbidden={forbidden}
      notice={notice}
      search={search}
      noteDraft={noteDraft}
      resentLink={resentLink}
      pendingUnblock={pendingUnblock}
      unblockReason={unblockReason}
      pendingResend={pendingResend}
      onSearchChange={setSearch}
      onSearchSubmit={() => setAppliedSearch(search)}
      onRefresh={() => void refreshAll()}
      onSelectShop={(shop) => {
        setNotice(null);
        setResentLink(null);
        setPendingUnblock(null);
        setPendingResend(null);
        void loadDetail(shop.id);
      }}
      onNoteDraftChange={setNoteDraft}
      onAddNote={() => {
        if (!detail) return;
        void runAction(
          async () => {
            await addSupportNote(detail.barbershop.id, noteDraft.trim());
            setNoteDraft('');
          },
          'Observação registrada no histórico de atendimento.'
        );
      }}
      onAskUnblock={(issue) => {
        if (!issue.targetType || !issue.targetId) return;
        setPendingUnblock({
          targetType: issue.targetType,
          targetId: issue.targetId,
          label: issue.label
        });
        setUnblockReason('');
      }}
      onUnblockReasonChange={setUnblockReason}
      onConfirmUnblock={() => {
        if (!detail || !pendingUnblock) return;
        void runAction(
          async () => {
            await unblockSupportTarget(
              detail.barbershop.id,
              pendingUnblock.targetType,
              pendingUnblock.targetId,
              unblockReason.trim()
            );
            setPendingUnblock(null);
            setUnblockReason('');
          },
          'Desbloqueio operacional concluído e registrado no histórico.'
        );
      }}
      onCancelUnblock={() => setPendingUnblock(null)}
      onAskResend={(invitation) => setPendingResend(invitation)}
      onConfirmResend={() => {
        if (!pendingResend) return;
        void runAction(
          async () => {
            const result = await resendSupportInvitation(pendingResend.id);
            setResentLink(
              `${window.location.origin}/convite#token=${encodeURIComponent(result.token)}`
            );
            setPendingResend(null);
          },
          'Convite reenviado. Compartilhe o link novo com a pessoa convidada.'
        );
      }}
      onCancelResend={() => setPendingResend(null)}
    />
  );
};
