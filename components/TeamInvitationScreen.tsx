import React, { useEffect, useRef, useState } from 'react';
import { AuthLayout, Button, InlineNotice, Surface } from './ui';
import { getCurrentAuthSession, requestPasswordReset, signInWithPassword, signOut, signUpWithPassword, type AuthSession } from '../services/authRepository';
import { acceptTeamInvitation, getTeamInvitationAcceptanceErrorMessage, INVITATIONS_ONLINE_ONLY, previewTeamInvitation, type TeamInvitationPreview } from '../services/teamInvitationRepository';
import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { captureInvitation, clearStoredInvitation, type InvitationMemory } from '../utils/invitationBootstrap';

const AuthScreen = React.lazy(() => import('./AuthScreen').then((module) => ({ default: module.AuthScreen })));

export function TeamInvitationScreen({ invitation, onComplete }: {
  invitation: InvitationMemory;
  onComplete: (session: AuthSession) => void;
}) {
  const online = isSupabaseConfigured && !shouldUseLocalFallback;
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(online);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalidated, setInvalidated] = useState(false);
  const [preview, setPreview] = useState<TeamInvitationPreview | 'loading' | null>(null);
  const epoch = useRef(0);
  const locked = useRef(false);
  const identity = useRef<string | null>(null);

  useEffect(() => {
    const generation = ++epoch.current;
    document.getElementById('splash-screen')?.remove();
    if (!online) invitation.token = null;
    const abandon = () => {
      ++epoch.current;
      invitation.token = null;
      setInvalidated(true);
    };
    const loadSession = (request: number) => {
      if (!online) return;
      void getCurrentAuthSession().then((current) => {
        if (epoch.current !== request) return;
        identity.current = current?.userId ?? null;
        setSession(current);
      }).catch(() => {
        if (epoch.current === request) setError('Não foi possível validar sua sessão. Entre novamente.');
      }).finally(() => {
        if (epoch.current === request) setLoading(false);
      });
    };
    const navigate = (event: Event) => {
      // A fragment navigation may emit popstate then hashchange. Ignore the latter
      // when replaceState already consumed that URL (or another navigation won).
      if (event instanceof HashChangeEvent && event.newURL !== window.location.href) return;
      const next = captureInvitation(window);
      abandon();
      if (next?.token) {
        invitation.token = next.token;
        identity.current = null;
        locked.current = false;
        setSession(null);
        setBusy(false);
        setError(null);
        setAccepted(false);
        setPendingConfirmation(false);
        setInvalidated(false);
        setLoading(online);
        loadSession(epoch.current);
      }
    };
    window.addEventListener('popstate', navigate);
    window.addEventListener('hashchange', navigate);
    // Sem pagehide matando o fluxo: sair, trocar de aplicativo ou
    // recarregar mantém o convite na sessão da aba para voltar e concluir.
    const subscription = online ? supabase!.auth.onAuthStateChange((_event, next) => {
      if (identity.current && next?.user.id !== identity.current) abandon();
    }).data.subscription : null;
    loadSession(generation);
    return () => {
      const disposed = ++epoch.current;
      subscription?.unsubscribe();
      window.removeEventListener('popstate', navigate);
      window.removeEventListener('hashchange', navigate);
      // StrictMode immediately reconnects this effect; real unmount discards the secret.
      queueMicrotask(() => { if (epoch.current === disposed) invitation.token = null; });
    };
  }, [invitation, online]);

  // Prévia de quem convidou, antes de entrar ou aceitar. Sem a função no
  // banco ou com falha de rede, a tela segue como antes, sem prévia.
  useEffect(() => {
    if (!online || !invitation.token || accepted) return;
    let cancelled = false;
    setPreview('loading');
    void previewTeamInvitation(invitation.token).then((result) => {
      if (cancelled) return;
      setPreview(result);
      if (result.status === 'invalid') clearStoredInvitation(window);
    });
    return () => { cancelled = true; };
  }, [online, invitation.token, accepted]);

  const run = async (action: (generation: number) => Promise<void>) => {
    if (locked.current || invalidated) return;
    locked.current = true;
    const generation = epoch.current;
    setBusy(true);
    setError(null);
    try { await action(generation); }
    catch {
      if (epoch.current === generation) setError('Não foi possível concluir esta ação. Tente novamente.');
    } finally {
      if (epoch.current === generation) { locked.current = false; setBusy(false); }
    }
  };

  const authenticate = (email: string, password: string, name?: string) => run(async (generation) => {
    try {
      const current = name === undefined
        ? await signInWithPassword(email, password)
        : await signUpWithPassword(email, password, name, 'barber');
      if (epoch.current !== generation) return;
      identity.current = current?.userId ?? null;
      setSession(current);
      if (!current) {
        // Convite guardado na sessão da aba: confirmar o e-mail e voltar
        // aqui continua o aceite sem reabrir o link nesta aba.
        setPendingConfirmation(true);
      }
    } catch {
      if (epoch.current === generation) {
        setError(name === undefined
          ? 'Não foi possível entrar. Confira se o e-mail é o destinatário do convite e se a senha está correta; se acabou de se cadastrar, confirme o e-mail antes de entrar. Tente novamente ou peça um novo convite ao responsável pela barbearia.'
          : 'Não foi possível criar a conta. Confira se o e-mail é o destinatário do convite; se já tiver uma conta com esse e-mail, entre com ela para aceitar. Tente novamente ou peça um novo convite ao responsável pela barbearia.');
      }
    }
  });

  const refresh = async (generation: number, userId: string) => {
    try {
      const current = await getCurrentAuthSession();
      if (epoch.current !== generation) return;
      if (!current || current.userId !== userId || current.role !== 'barber' || !current.barbershopId || !current.barberId) throw new Error();
      onComplete(current);
    } catch {
      if (epoch.current === generation) setError('Vínculo concluído, mas não foi possível atualizar o acesso. Tente atualizar o acesso novamente.');
    }
  };

  const accept = () => run(async (generation) => {
    if (!invitation.token || session?.role !== 'barber' || accepted) return;
    try {
      await acceptTeamInvitation(invitation.token);
    } catch (failure) {
      if (epoch.current === generation) setError(getTeamInvitationAcceptanceErrorMessage(failure));
      return;
    }
    if (epoch.current !== generation) return;
    invitation.token = null;
    clearStoredInvitation(window);
    setAccepted(true);
    await refresh(generation, session.userId);
  });

  const switchAccount = () => run(async (generation) => {
    const previous = identity.current;
    identity.current = null; // Explicit account switching keeps this invitation in memory.
    try {
      await signOut();
      if (epoch.current === generation) setSession(null);
    } catch {
      if (epoch.current === generation) {
        identity.current = previous;
        setError('Não foi possível sair. Tente novamente.');
      }
    }
  });

  const missing = !invitation.token && !accepted && !pendingConfirmation;
  return <AuthLayout>
    <Surface className="space-y-4 p-6">
      <h1 className="font-display text-2xl">Convite para a equipe</h1>
      {online && preview === 'loading' && !missing && !accepted && (
        <p role="status" className="text-sm">Confirmando quem convidou você...</p>
      )}
      {online && preview !== null && preview !== 'loading' && preview.status === 'ok' && !accepted && (
        <InlineNotice>
          Você foi convidado para a equipe da <strong>{preview.barbershopName}</strong> como{' '}
          <strong>{preview.barberName}</strong>. O convite vale até{' '}
          {new Date(preview.expiresAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.
          Entre ou crie a conta com o e-mail destinatário para aceitar.
        </InlineNotice>
      )}
      {online && preview !== null && preview !== 'loading' && preview.status === 'invalid' && !accepted && !pendingConfirmation && (
        <InlineNotice tone="error">
          Este convite não está mais válido. Ele pode ter expirado, sido revogado ou já aceito.
          Peça um novo convite ao responsável pela barbearia.
        </InlineNotice>
      )}
      {!online ? <InlineNotice>{INVITATIONS_ONLINE_ONLY}</InlineNotice>
        : invalidated ? <InlineNotice>Este fluxo foi encerrado. Recarregue esta página para retomar o convite guardado nesta aba ou reabra o link original.</InlineNotice>
        : pendingConfirmation ? <InlineNotice>
          <p>Cadastro criado. Confirme seu e-mail e volte a esta aba: o convite fica guardado aqui para você concluir o aceite sem reabrir o link.</p>
          <p>A confirmação do e-mail não vincula sua conta à equipe. Depois de confirmar, entre com o e-mail destinatário, se solicitado, e clique em Aceitar convite.</p>
          <p>Se confirmar em outro aparelho ou navegador, reabra o link original do convite. Sem o link, solicite um novo convite ao responsável.</p>
        </InlineNotice>
        : missing ? <InlineNotice>Link ausente ou inválido. Reabra o convite original recebido.</InlineNotice>
        : loading ? <p role="status">Validando sessão...</p>
        : accepted ? <>
          <InlineNotice tone="success">Vínculo concluído.</InlineNotice>
          <Button loading={busy} onClick={() => void run((generation) => refresh(generation, session!.userId))}>Atualizar acesso</Button>
        </> : session ? <>
          <p>{session.role === 'owner' ? 'Esta conta é de dono. Entre com uma conta de barbeiro para continuar.' : 'Use a conta destinatária do convite. O vínculo será verificado ao aceitar.'}</p>
          {session.role === 'barber' && <Button loading={busy} onClick={() => void accept()}>Aceitar convite</Button>}
          <Button variant="secondary" disabled={busy} onClick={() => void switchAccount()}>Sair e trocar de conta</Button>
        </> : <p>Entre ou crie uma conta de barbeiro para continuar. O convite será verificado somente no aceite.</p>}
      {error && <InlineNotice tone="error">{error}</InlineNotice>}
      <Button variant="ghost" onClick={() => {
        ++epoch.current;
        invitation.token = null;
        clearStoredInvitation(window);
        window.location.assign('/entrar');
      }}>Sair do convite</Button>
    </Surface>
    {online && !loading && !session && !missing && !invalidated && !pendingConfirmation && !(preview !== null && preview !== 'loading' && preview.status === 'invalid') && <React.Suspense fallback={<p role="status">Carregando acesso...</p>}><AuthScreen embedded signupRole="barber" loading={busy}
      onSignIn={(email, password) => authenticate(email, password)}
      onSignUp={(email, password, name) => authenticate(email, password, name)}
      onRequestPasswordReset={async (email) => { try { await requestPasswordReset(email); } catch { /* mensagem neutra na tela */ } }} /></React.Suspense>}
  </AuthLayout>;
}
