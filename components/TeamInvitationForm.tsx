import React, { useEffect, useRef, useState } from 'react';
import { BarberOption } from '../types';
import { isBasicEmailValid } from '../utils/emailValidation';
import { Button, InlineNotice, Input, Label } from './ui';
import {
  getTeamInvitationErrorMessage,
  issueTeamInvitation,
  revokeTeamInvitation,
  sendTeamInvitationEmail,
  type TeamInvitation
} from '../services/teamInvitationRepository';

type FeedbackState = { type: 'success' | 'error'; message: string };

export type TeamInvitationPreset = { barberId: string; email: string; nonce: number };

export const TeamInvitationForm = ({ barbers, preset, onClose, onChanged }: {
  barbers: BarberOption[];
  preset?: TeamInvitationPreset | null;
  onClose: () => void;
  onChanged?: () => void;
}) => {
  const [barberId, setBarberId] = useState(preset?.barberId ?? '');
  const [email, setEmail] = useState(preset?.email ?? '');
  const [result, setResult] = useState<TeamInvitation | null>(null);
  const [busy, setBusy] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const generation = useRef(0);
  const lock = useRef(false);
  useEffect(() => () => { generation.current += 1; }, []);
  const selected = barbers.find((barber) => barber.id === barberId && barber.active !== false);
  const link = result ? `${window.location.origin}/convite#token=${encodeURIComponent(result.token)}` : '';

  const resetResult = () => {
    generation.current += 1;
    lock.current = false;
    setBusy(false);
    setEmailSent(false);
    setResult(null);
    setFeedback(null);
  };

  const sendEmail = async () => {
    if (!result || lock.current) return;
    lock.current = true;
    setBusy(true);
    setFeedback(null);
    const request = generation.current;
    try {
      const sent = await sendTeamInvitationEmail(result.token);
      if (request === generation.current) {
        setEmailSent(true);
        setFeedback({
          type: 'success',
          message: `Convite enviado por e-mail para ${sent.recipientEmail}. Se não chegar, confira o spam ou reenvie.`
        });
      }
    } catch (error) {
      if (request === generation.current) {
        setFeedback({
          type: 'error',
          message: error instanceof Error
            ? error.message
            : 'Não foi possível enviar o e-mail. Compartilhe o link manualmente.'
        });
      }
    } finally {
      if (request === generation.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  };
  useEffect(() => {
    if (barberId && !selected) resetResult();
  }, [barberId, selected?.id]);

  const mutate = async (action: 'issue' | 'revoke') => {
    if (lock.current || (action === 'issue' && !selected) || (action === 'revoke' && !result)) return;
    lock.current = true;
    setBusy(true);
    setFeedback(null);
    if (action === 'issue') { setResult(null); setEmailSent(false); }
    const request = ++generation.current;
    try {
      if (action === 'issue') {
        const issued = await issueTeamInvitation(barberId, email);
        if (request === generation.current) setResult(issued);
      } else {
        await revokeTeamInvitation(result!.invitationId);
        if (request === generation.current) {
          setResult(null);
          setFeedback({ type: 'success', message: 'Convite revogado.' });
        }
      }
      onChanged?.();
    } catch (error) {
      if (request === generation.current) setFeedback({ type: 'error', message: getTeamInvitationErrorMessage(error) });
    } finally {
      if (request === generation.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  };

  const shareOrCopy = async (share: boolean) => {
    if (!result || lock.current) return;
    const request = generation.current;
    try {
      if (share && typeof navigator.share === 'function') {
        await navigator.share({ title: 'Convite de acesso', text: 'Use este link para acessar seu convite.', url: link });
      } else {
        if (!navigator.clipboard?.writeText) throw new Error();
        await navigator.clipboard.writeText(link);
        if (request === generation.current) setFeedback({ type: 'success', message: 'Link copiado.' });
      }
    } catch (error) {
      if (share && (error as { name?: string })?.name === 'AbortError') return;
      if (request === generation.current) setFeedback({ type: 'error', message: 'Selecione o link abaixo e copie manualmente.' });
    }
  };

  return (
    <section aria-label="Convite de acesso" className="mt-4 space-y-4" onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
      <p className="ui-owner-help">Gere o link e compartilhe com o profissional. Ele deve entrar com a conta destinatária e aceitar o convite.</p>
      <p className="ui-owner-help">Ao fechar, o link não poderá ser recuperado aqui. O convite continua na lista de pendentes para revogar ou reemitir.</p>
      <form className="grid gap-4" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); void mutate('issue'); }}>
        <div className="ui-field">
          <Label htmlFor="invite-barber">Profissional do convite</Label>
          <select autoFocus id="invite-barber" className="ui-input min-h-11" value={barberId} disabled={busy} onChange={(event) => { resetResult(); setBarberId(event.target.value); }}>
            <option value="">Selecione um profissional</option>
            {barbers.filter((barber) => barber.active !== false).map((barber) => <option key={barber.id} value={barber.id}>{barber.name}</option>)}
          </select>
        </div>
        <div className="ui-field">
          <Label htmlFor="invite-email">E-mail do convite</Label>
          <Input id="invite-email" type="email" maxLength={254} required value={email} disabled={busy} onChange={(event) => { resetResult(); setEmail(event.target.value); }} />
        </div>
        <p className="ui-owner-help">Gerar um novo convite invalida o convite anterior deste profissional.</p>
        <Button type="submit" className="min-h-11" loading={busy} disabled={!selected || !isBasicEmailValid(email)}>{busy ? 'Aguarde...' : result ? 'Gerar novo convite' : 'Gerar convite'}</Button>
      </form>
      {result && selected && <div className="space-y-3" aria-label="Resultado do convite">
        <h3 className="font-bold">Convite gerado</h3>
        <p>Expiração informada: <time dateTime={result.expiresAt}>{new Date(result.expiresAt).toLocaleString('pt-BR')}</time></p>
        <Label htmlFor="invite-link">Link do convite</Label>
        <Input id="invite-link" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" className="min-h-11" disabled={busy} onClick={() => void sendEmail()}>
            {emailSent ? 'Reenviar por e-mail' : 'Enviar por e-mail'}
          </Button>
          <Button type="button" className="min-h-11" disabled={busy} onClick={() => void shareOrCopy(false)}>Copiar</Button>
          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && <Button type="button" className="min-h-11" disabled={busy} onClick={() => void shareOrCopy(true)}>Compartilhar</Button>}
          <Button type="button" variant="destructive" className="min-h-11" disabled={busy} onClick={() => void mutate('revoke')}>Revogar</Button>
        </div>
      </div>}
      <div aria-live="polite">{feedback && <InlineNotice tone={feedback.type}>{feedback.message}</InlineNotice>}</div>
      <Button type="button" variant="secondary" className="min-h-11" onClick={onClose}>Fechar convite</Button>
    </section>
  );
};
