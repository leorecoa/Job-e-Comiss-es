import React, { useCallback, useEffect, useState } from 'react';
import {
  SupportError,
  addSupportNote,
  getSupportDetail,
  getSupportOverview,
  resendSupportInvitation,
  unblockSupportTarget,
  type SupportAccessIssue,
  type SupportBarbershop,
  type SupportDetail,
  type SupportInvitation,
  type SupportOverview
} from '../services/supportRepository';
import { Button, InlineNotice, Input, Skeleton, Surface } from './ui';
import {
  AUDIT_ACTION_LABEL,
  ResentInviteLink,
  STAFF_ROLE_LABEL,
  SectionTitle,
  ShopRow,
  formatSupportDate,
  type PendingUnblock
} from './SupportPanelParts';
import { SupportPanelDetail } from './SupportPanelDetail';

export {
  STAFF_ROLE_LABEL,
  SUPPORT_STATUS_LABEL,
  formatSupportDate,
  type PendingUnblock
} from './SupportPanelParts';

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
  resentLinkExpiresAt?: string | null;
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
        <ResentInviteLink link={props.resentLink} expiresAt={props.resentLinkExpiresAt} />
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
        <SupportPanelDetail
          detail={detail}
          acting={props.acting}
          noteDraft={props.noteDraft}
          pendingUnblock={props.pendingUnblock}
          unblockReason={props.unblockReason}
          pendingResend={props.pendingResend}
          onNoteDraftChange={props.onNoteDraftChange}
          onAddNote={props.onAddNote}
          onAskUnblock={props.onAskUnblock}
          onUnblockReasonChange={props.onUnblockReasonChange}
          onConfirmUnblock={props.onConfirmUnblock}
          onCancelUnblock={props.onCancelUnblock}
          onAskResend={props.onAskResend}
          onConfirmResend={props.onConfirmResend}
          onCancelResend={props.onCancelResend}
        />
      )}

      {overview && overview.recentActions.length > 0 && (
        <>
          <SectionTitle>Ações recentes do suporte</SectionTitle>
          <Surface className="mt-3 p-4">
            <ul>
              {overview.recentActions.map((entry) => (
                <li key={entry.id} className="flex flex-wrap justify-between gap-2 border-b border-border py-3 last:border-b-0">
                  <span className="text-foreground">
                    {AUDIT_ACTION_LABEL[entry.action] || 'Ação de suporte'}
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
          <li><strong className="text-foreground">Administrador</strong>: dono do sistema; vê o painel global com MRR e pagamentos e também usa esta área.</li>
          <li><strong className="text-foreground">Suporte</strong>: consulta barbearias/usuários e a situação da assinatura, diagnostica acesso, reenvia convite, reativa cadastro inativo com motivo e registra observações. Não vê valores nem dados de clientes da barbearia.</li>
          <li><strong className="text-foreground">Dono e barbeiro</strong>: só a própria barbearia/agenda no painel normal; esta área responde sem permissão para eles.</li>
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
  const [resentLinkExpiresAt, setResentLinkExpiresAt] = useState<string | null>(null);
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
      resentLinkExpiresAt={resentLinkExpiresAt}
      pendingUnblock={pendingUnblock}
      unblockReason={unblockReason}
      pendingResend={pendingResend}
      onSearchChange={setSearch}
      onSearchSubmit={() => setAppliedSearch(search)}
      onRefresh={() => void refreshAll()}
      onSelectShop={(shop) => {
        setNotice(null);
        setResentLink(null);
        setResentLinkExpiresAt(null);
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
            setResentLinkExpiresAt(
              new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()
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
SupportPanel.displayName = 'SupportPanel'; // nome estável no monitoramento
