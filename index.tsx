import { captureInvitation } from './utils/invitationBootstrap';
import { clearLoadRetryFlag, handleLoadFailure, installPreloadErrorRetry, showLoadFallback } from './utils/loadRetry';

installPreloadErrorRetry();

const retryOnceOrShow = (message: string) => handleLoadFailure({
  storage: window.sessionStorage,
  reload: () => window.location.reload(),
  showFallback: () => showLoadFallback(message),
});

const currentPath = window.location.pathname.replace(/\/$/, '');

if (currentPath === '/privacidade' || currentPath === '/excluir-conta') {
  void import('./src/app/publicInfoBootstrap').then(({ mountPublicInfoPage }) => {
    mountPublicInfoPage(window.location.pathname);
    clearLoadRetryFlag(window.sessionStorage);
  }).catch(() => {
    retryOnceOrShow('Não foi possível carregar a página. Verifique sua conexão e tente novamente.');
  });
} else if (currentPath === '/convite-parceiro') {
  void import('./src/app/commercialBootstrap').then(({ mountCommercialPage }) => {
    mountCommercialPage();
    clearLoadRetryFlag(window.sessionStorage);
  }).catch(() => {
    retryOnceOrShow('Não foi possível carregar a apresentação. Verifique sua conexão e tente novamente.');
  });
} else {
  let invitation = captureInvitation(window);
  // Dynamic import ensures Auth/Sentry cannot initialize before URL cleanup.
  void import('./src/app/bootstrap').then(({ mountApplication }) => {
    mountApplication(invitation);
    invitation = null;
    clearLoadRetryFlag(window.sessionStorage);
  }).catch(() => {
    const hadInvitationToken = Boolean(invitation?.token);
    if (invitation) invitation.token = null;
    invitation = null;
    // O convite fica guardado na sessão da aba: recarregar pelo botão
    // manual retoma o fluxo sem reabrir o link. Sem tentativa automática.
    if (hadInvitationToken) {
      showLoadFallback('Não foi possível carregar a aplicação. Verifique sua conexão e tente novamente.');
      return;
    }
    retryOnceOrShow('Não foi possível carregar a aplicação. Verifique sua conexão e tente novamente.');
  });
}
