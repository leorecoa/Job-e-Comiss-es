import React from 'react';
import type {
  SupportAccessIssue,
  SupportDetail,
  SupportInvitation
} from '../services/supportRepository';
import { Badge, Button, Surface, Textarea } from './ui';
import {
  AUDIT_ACTION_LABEL,
  INVITATION_STATE_LABEL,
  ISSUE_TONE,
  SUPPORT_STATUS_LABEL,
  SectionTitle,
  formatSupportDate,
  type PendingUnblock
} from './SupportPanelParts';

/**
 * Detalhe do atendimento de suporte: diagnóstico, usuários, barbeiros,
 * convites, observações e histórico da barbearia selecionada. Extraído
 * de SupportPanel sem mudança de comportamento.
 */

export type SupportPanelDetailProps = {
  detail: SupportDetail;
  acting: boolean;
  noteDraft: string;
  pendingUnblock: PendingUnblock | null;
  unblockReason: string;
  pendingResend: SupportInvitation | null;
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

export const SupportPanelDetail: React.FC<SupportPanelDetailProps> = (props) => {
  const { detail } = props;
  return (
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
                          {user.role === 'owner' ? 'Dono' : 'Barbeiro'}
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
                    {note.authorRole === 'super_admin' ? 'Administrador' : 'Suporte'} ·{' '}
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
                    {AUDIT_ACTION_LABEL[entry.action] || 'Ação de suporte'}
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
  );
};
