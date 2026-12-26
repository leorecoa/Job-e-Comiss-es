export type InvitationMemory = { token: string | null };

// This module must not import Auth, monitoring or application modules.
//
// O token sai da URL na captura e fica em memória; uma cópia na sessão da
// aba (sessionStorage, nunca localStorage nem URL) permite sair, trocar de
// aplicativo ou recarregar e voltar ao convite sem reabrir o link. A cópia
// expira com o convite (48 horas), some ao aceitar, sair do convite ou
// quando a prévia confirma que o convite não vale mais, e morre com a aba.
const STORAGE_KEY = 'team-invitation-token';
const MAX_STORED_AGE_MS = 48 * 60 * 60 * 1000;
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

type InvitationBrowser = Pick<Window, 'location' | 'history' | 'sessionStorage'>;

const readStoredToken = (browser: InvitationBrowser): string | null => {
  try {
    const raw = browser.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: unknown; storedAt?: unknown };
    const fresh = typeof parsed.storedAt === 'number'
      && Date.now() - parsed.storedAt >= 0
      && Date.now() - parsed.storedAt <= MAX_STORED_AGE_MS;
    if (typeof parsed.token === 'string' && TOKEN_PATTERN.test(parsed.token) && fresh) {
      return parsed.token;
    }
    browser.sessionStorage.removeItem(STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
};

const storeToken = (browser: InvitationBrowser, token: string): void => {
  try {
    browser.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ token, storedAt: Date.now() }));
  } catch {
    // Sem armazenamento de sessão, o fluxo segue só em memória como antes.
  }
};

export const clearStoredInvitation = (browser: Pick<Window, 'sessionStorage'>): void => {
  try {
    browser.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nada a limpar se o armazenamento estiver indisponível.
  }
};

export const captureInvitation = (browser: InvitationBrowser): InvitationMemory | null => {
  if (browser.location.pathname !== '/convite') return null;
  const match = browser.location.hash.length === 71 ? /^#token=([0-9a-f]{64})$/.exec(browser.location.hash) : null;
  browser.history.replaceState(null, '', '/convite');
  if (match) {
    storeToken(browser, match[1]);
    return { token: match[1] };
  }
  // Sem fragmento novo: voltar ou recarregar a aba retoma o convite da sessão.
  return { token: readStoredToken(browser) };
};
