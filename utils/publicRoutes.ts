import type { InternalAuthView } from './appBootstrap';

export type PublicAuthMode = 'signin' | 'signup';

const AUTH_CALLBACK_MARKERS = [
  'access_token',
  'refresh_token',
  'error',
  'error_code',
  'error_description',
  'type'
];

export const hasAuthCallbackMarkers = (search: string, hash: string): boolean => {
  const params = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  return AUTH_CALLBACK_MARKERS.some((marker) => params.has(marker) || hashParams.has(marker));
};

export const shouldShowLandingPage = ({
  pathname,
  search,
  hash,
  internalAuthView,
  isPlayStoreAppSession
}: {
  pathname: string;
  search: string;
  hash: string;
  internalAuthView: InternalAuthView;
  isPlayStoreAppSession: boolean;
}): boolean => (
  pathname === '/'
  && internalAuthView === 'auth'
  && !isPlayStoreAppSession
  && !hasAuthCallbackMarkers(search, hash)
);

export const getPublicAuthInitialMode = (pathname: string): PublicAuthMode => (
  pathname === '/cadastro' ? 'signup' : 'signin'
);

/**
 * Destino da setinha "Voltar" no cadastro aberto pela página pública
 * (`/cadastro`, botão "Começar agora"): volta para a landing (`/`), não
 * para o login. Quem alterna para o cadastro a partir do login continua
 * voltando para o login, dentro da própria tela.
 */
export const getSignupBackHref = (pathname: string): string | undefined => (
  pathname === '/cadastro' ? '/' : undefined
);
