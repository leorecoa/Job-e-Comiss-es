export const LOAD_RETRY_FLAG = 'jc_load_retry';

interface LoadRetryDeps {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  reload: () => void;
  showFallback: () => void;
}

/**
 * Primeira falha de carregamento: recarrega uma única vez.
 * Segunda falha seguida: mostra a tela com botão, sem loop.
 * Retorna o que foi feito para facilitar os testes.
 */
export function handleLoadFailure({ storage, reload, showFallback }: LoadRetryDeps): 'reloading' | 'fallback' {
  let alreadyRetried = false;
  try {
    alreadyRetried = storage.getItem(LOAD_RETRY_FLAG) === '1';
    if (!alreadyRetried) storage.setItem(LOAD_RETRY_FLAG, '1');
  } catch {
    // sessionStorage indisponível: não recarrega para não entrar em loop.
    alreadyRetried = true;
  }
  if (!alreadyRetried) {
    reload();
    return 'reloading';
  }
  showFallback();
  return 'fallback';
}

/** Carregamento com sucesso libera uma nova tentativa futura. */
export function clearLoadRetryFlag(storage: Pick<Storage, 'removeItem'>): void {
  try {
    storage.removeItem(LOAD_RETRY_FLAG);
  } catch {
    // Sem sessionStorage não há flag para limpar.
  }
}

/** Tela mínima de erro com botão, sem depender do bundle que falhou. */
export function showLoadFallback(message: string): void {
  document.getElementById('splash-screen')?.remove();
  const root = document.getElementById('root');
  if (!root) return;
  root.textContent = '';
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.style.cssText = 'min-height:100dvh;display:grid;place-content:center;gap:1rem;padding:1.5rem;text-align:center;font-family:system-ui,sans-serif;color:#1c1a17;background:#efede8';
  const text = document.createElement('p');
  text.textContent = message;
  text.style.cssText = 'margin:0;font-size:1rem;line-height:1.5';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Tentar novamente';
  button.style.cssText = 'min-height:44px;padding:0.625rem 1.25rem;border:1px solid #171512;border-radius:10px;background:#171512;color:#f5eeda;font-size:1rem;font-weight:600;cursor:pointer';
  button.addEventListener('click', () => {
    clearLoadRetryFlag(window.sessionStorage);
    window.location.reload();
  });
  box.append(text, button);
  root.append(box);
  button.focus();
}

/** Falha de chunk após a abertura segue a mesma regra de uma tentativa. */
export function installPreloadErrorRetry(): void {
  if (typeof window.addEventListener !== 'function') return;
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    handleLoadFailure({
      storage: window.sessionStorage,
      reload: () => window.location.reload(),
      showFallback: () => showLoadFallback('Não foi possível carregar a aplicação. Verifique sua conexão e tente novamente.'),
    });
  });
}
