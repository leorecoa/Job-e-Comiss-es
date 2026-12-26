import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Link2, Scissors } from 'lucide-react';
import { AppRole } from '../services/authRepository';
import { BarberOption } from '../types';
import { Button, InlineNotice } from './ui';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';
import {
  getTeamInvitationErrorMessage,
  INVITATIONS_ONLINE_ONLY,
  listLinkedBarberIds,
  listPendingTeamInvitations,
  unlinkBarberProfile,
  type PendingTeamInvitation
} from '../services/teamInvitationRepository';
import { PendingTeamInvitations } from './PendingTeamInvitations';
import { TeamInvitationForm, type TeamInvitationPreset } from './TeamInvitationForm';

type OwnerBarberProfileLinkingProps = {
  role?: AppRole | null;
  barbers: BarberOption[];
  invitationContext?: string;
  invitationActive?: boolean;
  onActivateInvitation?: () => void;
};

export const canManageOwnerBarberProfileLinking = (role?: AppRole | null): boolean => role === 'owner';

export const OwnerBarberProfileLinking: React.FC<OwnerBarberProfileLinkingProps> = ({
  role,
  barbers,
  invitationContext,
  invitationActive = false,
  onActivateInvitation
}) => {
  const sortedBarbers = useMemo(
    () => [...barbers].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [barbers]
  );
  if (!canManageOwnerBarberProfileLinking(role)) return null;

  return (
    <section className="ui-owner-panel mb-6 rounded-md p-5">
      <div className="mb-5">
        <div className="mb-2 flex items-center gap-2 text-[#1f4a38]">
          <Link2 size={18} aria-hidden="true" />
          <span className="text-xs font-bold uppercase tracking-widest">Acesso do barbeiro</span>
        </div>
        <h2 className="text-2xl font-bold">Acesso da equipe</h2>
        <p className="ui-owner-help mt-1 text-sm">Convide o profissional para acessar a equipe mediante aceite do convite.</p>
      </div>

      <TeamAccessManager
        key={invitationContext}
        barbers={sortedBarbers}
        active={invitationActive}
        onActivate={onActivateInvitation}
      />

      <div className="ui-owner-info mb-5 rounded-md p-4 text-sm">
        <p className="font-bold">Como funciona</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Você gera um convite para o e-mail do profissional.</li>
          <li>Envie o convite por e-mail ou compartilhe o link com o profissional.</li>
          <li>O profissional entra ou cria uma conta e aceita o convite.</li>
        </ol>
      </div>

      {!sortedBarbers.some((barber) => barber.active !== false) && (
        <InlineNotice tone="info" className="mb-5">
          <p className="font-bold">Nenhum profissional ativo.</p>
          <p className="mt-1">Cadastre ou ative um profissional no <a href="#management-catalog" className="font-bold underline underline-offset-4">Catálogo</a> antes de gerar um convite.</p>
        </InlineNotice>
      )}
    </section>
  );
};

const TeamAccessManager = ({ barbers, active, onActivate }: {
  barbers: BarberOption[];
  active: boolean;
  onActivate?: () => void;
}) => {
  const online = isSupabaseConfigured && !shouldUseLocalFallback;
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<TeamInvitationPreset | null>(null);
  const [pending, setPending] = useState<PendingTeamInvitation[]>([]);
  const [linkedIds, setLinkedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(online);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unlinkTarget, setUnlinkTarget] = useState<BarberOption | null>(null);
  const [unlinkBusy, setUnlinkBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (!online) return;
    const request = ++generation.current;
    setLoading(true);
    try {
      const [invitations, linked] = await Promise.all([
        listPendingTeamInvitations(),
        listLinkedBarberIds()
      ]);
      if (generation.current !== request) return;
      setPending(invitations);
      setLinkedIds(linked);
      setLoadError(null);
    } catch (error) {
      if (generation.current === request) setLoadError(getTeamInvitationErrorMessage(error));
    } finally {
      if (generation.current === request) setLoading(false);
    }
  }, [online]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { if (!active) setOpen(false); }, [active]);
  useEffect(() => () => { generation.current += 1; }, []);

  const reissue = (invitation: PendingTeamInvitation) => {
    onActivate?.();
    setPreset({ barberId: invitation.barberId, email: invitation.recipientEmail, nonce: Date.now() });
    setOpen(true);
  };

  const unlink = async () => {
    if (!unlinkTarget || unlinkBusy) return;
    setUnlinkBusy(true);
    setFeedback(null);
    try {
      await unlinkBarberProfile(unlinkTarget.id);
      setFeedback({
        type: 'success',
        message: `Acesso de ${unlinkTarget.name} removido. Agendamentos e histórico continuam registrados.`
      });
      setUnlinkTarget(null);
      await refresh();
    } catch (error) {
      setFeedback({ type: 'error', message: getTeamInvitationErrorMessage(error) });
    } finally {
      setUnlinkBusy(false);
    }
  };

  return (
    <>
      <div className="ui-owner-card-solid mb-5 rounded-md p-4">
        <Button ref={opener} type="button" variant="secondary" className="min-h-11" disabled={!online || open} aria-expanded={active && open} onClick={() => {
          onActivate?.();
          setPreset(null);
          setOpen(true);
        }}>{open ? 'Convite aberto' : 'Gerar convite'}</Button>
        {!online && <p className="ui-owner-help mt-2">{INVITATIONS_ONLINE_ONLY}</p>}
        {online && active && open && (
          <TeamInvitationForm
            key={preset?.nonce ?? 'novo'}
            barbers={barbers}
            preset={preset}
            onChanged={() => void refresh()}
            onClose={() => {
              setOpen(false);
              window.requestAnimationFrame(() => opener.current?.focus());
            }}
          />
        )}
      </div>

      {online && (
        <PendingTeamInvitations
          invitations={pending}
          loading={loading}
          error={loadError}
          onReissue={reissue}
          onChanged={() => void refresh()}
        />
      )}

      <div aria-live="polite" className="mb-5">
        {feedback && <InlineNotice tone={feedback.type}>{feedback.message}</InlineNotice>}
      </div>

      {unlinkTarget && (
        <div className="ui-owner-card-solid mb-5 rounded-md p-4" role="alertdialog" aria-label="Confirmar desvínculo">
          <p className="font-bold">Desvincular {unlinkTarget.name}?</p>
          <p className="ui-owner-help mt-1 text-sm">
            A conta perde o acesso a esta barbearia. Agendamentos, comissões e histórico continuam registrados.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="destructive" className="min-h-11" loading={unlinkBusy} onClick={() => void unlink()}>
              Confirmar desvínculo
            </Button>
            <Button type="button" variant="secondary" className="min-h-11" disabled={unlinkBusy} onClick={() => setUnlinkTarget(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-3" aria-label="Profissionais da equipe">
        {barbers.map((barber) => {
          const linked = linkedIds.includes(barber.id);
          return (
            <div key={barber.id} className="ui-owner-card-solid rounded-md p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2 text-foreground">
                  <Scissors size={16} aria-hidden="true" />
                  <p className="truncate text-sm font-bold">{barber.name}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-bold ${barber.active === false ? 'ui-owner-status-warning' : 'ui-owner-status-success'}`}>
                    <CheckCircle2 size={11} aria-hidden="true" />
                    {barber.active === false ? 'Inativo' : 'Ativo'}
                  </span>
                  {linked && (
                    <span className="ui-owner-status-success inline-flex items-center rounded-full px-2.5 py-1 font-bold">
                      Conta vinculada
                    </span>
                  )}
                  {online && linked && (
                    <Button type="button" variant="secondary" className="min-h-11" disabled={unlinkBusy}
                      onClick={() => setUnlinkTarget(barber)}>
                      Desvincular
                    </Button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
};
