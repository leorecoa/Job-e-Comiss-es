import React, { useState } from 'react';
import { Button, InlineNotice } from './ui';
import {
  getTeamInvitationErrorMessage,
  revokeTeamInvitation,
  type PendingTeamInvitation
} from '../services/teamInvitationRepository';

export const PendingTeamInvitations = ({ invitations, loading, error, onReissue, onChanged }: {
  invitations: PendingTeamInvitation[];
  loading: boolean;
  error: string | null;
  onReissue: (invitation: PendingTeamInvitation) => void;
  onChanged: () => void;
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const revoke = async (invitation: PendingTeamInvitation) => {
    if (busyId) return;
    setBusyId(invitation.invitationId);
    setFeedback(null);
    try {
      await revokeTeamInvitation(invitation.invitationId);
      setFeedback({ type: 'success', message: `Convite de ${invitation.barberName} revogado.` });
      onChanged();
    } catch (failure) {
      setFeedback({ type: 'error', message: getTeamInvitationErrorMessage(failure) });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mb-5" aria-label="Convites pendentes">
      <h3 className="mb-3 text-base font-bold">Convites pendentes</h3>
      {loading ? <p role="status" className="ui-owner-help text-sm">Carregando convites...</p>
        : error ? <InlineNotice tone="error">{error}</InlineNotice>
        : invitations.length === 0 ? <p className="ui-owner-help text-sm">Nenhum convite pendente.</p>
        : <div className="space-y-3">
          {invitations.map((invitation) => (
            <div key={invitation.invitationId} className="ui-owner-card-solid rounded-md p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{invitation.barberName}</p>
                  <p className="ui-owner-help truncate text-sm">{invitation.recipientEmail}</p>
                  <p className="ui-owner-help text-sm">
                    {invitation.expired ? 'Expirado em ' : 'Expira em '}
                    <time dateTime={invitation.expiresAt}>
                      {new Date(invitation.expiresAt).toLocaleString('pt-BR')}
                    </time>
                  </p>
                </div>
                <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ${invitation.expired ? 'ui-owner-status-warning' : 'ui-owner-status-success'}`}>
                  {invitation.expired ? 'Expirado' : 'Pendente'}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="secondary" className="min-h-11" disabled={busyId !== null}
                  onClick={() => onReissue(invitation)}>
                  Reemitir
                </Button>
                <Button type="button" variant="destructive" className="min-h-11"
                  loading={busyId === invitation.invitationId} disabled={busyId !== null}
                  onClick={() => void revoke(invitation)}>
                  Revogar
                </Button>
              </div>
            </div>
          ))}
        </div>}
      <div aria-live="polite" className="mt-3">
        {feedback && <InlineNotice tone={feedback.type}>{feedback.message}</InlineNotice>}
      </div>
    </div>
  );
};
