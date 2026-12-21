/**
 * Detecção da sessão aberta pelo aplicativo Android (Trusted Web Activity).
 *
 * Na primeira navegação, o Chrome informa o aplicativo que abriu a página em
 * `document.referrer` com o esquema `android-app://<pacote>`. Nas navegações
 * seguintes esse sinal some, por isso ele é persistido em `sessionStorage`
 * apenas durante a sessão. O parâmetro `origem=app-android` é o marcador
 * configurado na URL inicial do pacote Android e cobre navegadores que não
 * informam o referrer. `display-mode: standalone` não é usado: o PWA
 * instalado pelo navegador também é standalone e mantém o fluxo da web.
 *
 * A detecção é conservadora e só remove condução a pagamento da interface;
 * ela não autoriza nenhuma operação e não substitui validação no servidor.
 */
export const PLAY_STORE_APP_SESSION_KEY = 'job:play-store-app-session';
export const PLAY_STORE_APP_ORIGIN_PARAM = 'origem';
export const PLAY_STORE_APP_ORIGIN_VALUE = 'app-android';

export type AppRuntimeSignals = {
  referrer: string;
  search: string;
  storedFlag: string | null;
};

export const hasPlayStoreAppSignals = ({ referrer, search, storedFlag }: AppRuntimeSignals): boolean => {
  if (storedFlag === '1') return true;
  if (referrer.startsWith('android-app://')) return true;
  return new URLSearchParams(search).get(PLAY_STORE_APP_ORIGIN_PARAM) === PLAY_STORE_APP_ORIGIN_VALUE;
};

let cached: boolean | null = null;

/** true quando a sessão atual foi aberta pelo aplicativo Android. */
export const isPlayStoreAppSession = (): boolean => {
  if (cached !== null) return cached;
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  let storedFlag: string | null = null;
  try {
    storedFlag = window.sessionStorage.getItem(PLAY_STORE_APP_SESSION_KEY);
  } catch {
    storedFlag = null;
  }
  cached = hasPlayStoreAppSignals({
    referrer: document.referrer || '',
    search: window.location.search || '',
    storedFlag
  });
  if (cached) {
    try {
      window.sessionStorage.setItem(PLAY_STORE_APP_SESSION_KEY, '1');
    } catch {
      // Sem armazenamento de sessão, o sinal da URL inicial continua valendo
      // nesta navegação; nenhuma operação depende desta marca.
    }
  }
  return cached;
};
