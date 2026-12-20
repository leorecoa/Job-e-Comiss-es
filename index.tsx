import { captureInvitation } from './utils/invitationBootstrap';
import { clearLoadRetryFlag, handleLoadFailure, installPreloadErrorRetry, showLoadFallback } from './utils/loadRetry';

installPreloadErrorRetry();

const retryOnceOrShow = (message: string) => handleLoadFailure({
  storage: window.sessionStorage,
  reload: () => window.location.reload(),
  showFallback: () => showLoadFallback(message),
});

if (window.location.pathname.replace(/\/$/, '') === '/convite-parceiro') {
  void import('./commercialBootstrap').then(({ mountCommercialPage }) => {
    mountCommercialPage();
    clearLoadRetryFlag(window.sessionStorage);
  }).catch(() => {
    retryOnceOrShow('Não foi possível carregar a apresentação. Verifique sua conexão e tente novamente.');
  });
} else {
  let invitation = captureInvitation(window);
  // Dynamic import ensures Auth/Sentry cannot initialize before URL cleanup.
  void import('./bootstrap').then(({ mountApplication }) => {
    mountApplication(invitation);
    invitation = null;
    clearLoadRetryFlag(window.sessionStorage);
  }).catch(() => {
    const hadInvitationToken = Boolean(invitation?.token);
    if (invitation) invitation.token = null;
    invitation = null;
    // Recarregar perderia o convite já retirado da URL; nesse caso o
    // botão manual é a saída segura, sem tentativa automática.
    if (hadInvitationToken) {
      showLoadFallback('Não foi possível carregar a aplicação. Verifique sua conexão e tente novamente.');
      return;
    }
    retryOnceOrShow('Não foi possível carregar a aplicação. Verifique sua conexão e tente novamente.');
  });
}
