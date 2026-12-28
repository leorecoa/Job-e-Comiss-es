/**
 * Remove da barra de endereço os parâmetros que o link de confirmação
 * ou recuperação carrega (tokens e erros), depois que a sessão já foi
 * lida. Token na URL vaza em histórico, captura de tela e link
 * compartilhado; os demais parâmetros e âncoras da página ficam.
 */

const AUTH_URL_PARAMS = [
  'access_token',
  'refresh_token',
  'provider_token',
  'provider_refresh_token',
  'token_type',
  'expires_in',
  'expires_at',
  'code',
  'type',
  'error',
  'error_code',
  'error_description'
];

const stripParams = (params: URLSearchParams): boolean => {
  let changed = false;
  for (const name of AUTH_URL_PARAMS) {
    if (params.has(name)) {
      params.delete(name);
      changed = true;
    }
  }
  return changed;
};

export const stripAuthParamsFromUrl = (url: string): string => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  const queryChanged = stripParams(parsed.searchParams);
  let hashChanged = false;
  const hash = parsed.hash.replace(/^#/, '');
  // Âncora comum da página (#secao) não é parâmetro: só limpa quando o
  // trecho tem forma de parâmetros e carrega alguma chave de acesso.
  if (hash.includes('=')) {
    const hashParams = new URLSearchParams(hash);
    hashChanged = stripParams(hashParams);
    if (hashChanged) {
      const rest = hashParams.toString();
      parsed.hash = rest ? `#${rest}` : '';
    }
  }
  if (!queryChanged && !hashChanged) return url;
  return parsed.toString();
};

export const cleanAuthParamsFromAddressBar = (): void => {
  if (typeof window === 'undefined') return;
  const cleaned = stripAuthParamsFromUrl(window.location.href);
  if (cleaned !== window.location.href) {
    window.history.replaceState(null, '', cleaned);
  }
};
