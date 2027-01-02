import React, { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { isAndroidUserAgent, requestWalletSaveUrl } from '../utils/loyaltyWallet';

type WalletState = 'idle' | 'loading' | 'error' | 'plan-required';

/**
 * Registro local de que este aparelho já salvou o cartão. O navegador
 * não consegue consultar a Google Wallet do cliente, então a detecção
 * honesta é esta: salvou por aqui, o botão vira "Ver cartão na
 * carteira"; aparelho novo ou sem registro mantém "Adicionar". A chave
 * guarda só o resumo do token, nunca o token.
 */
export const walletSavedStorageKey = async (token: string): Promise<string> => {
  try {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(token)
    );
    const hash = Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    return `selos-wallet-salvo:${hash}`;
  } catch {
    return `selos-wallet-salvo:${token.slice(-12)}`;
  }
};

const readSaved = async (token: string): Promise<boolean> => {
  try {
    return window.localStorage.getItem(await walletSavedStorageKey(token)) === '1';
  } catch {
    return false;
  }
};

const markSaved = async (token: string): Promise<void> => {
  try {
    window.localStorage.setItem(await walletSavedStorageKey(token), '1');
  } catch {
    // Sem armazenamento local, o botão volta a oferecer adicionar;
    // nenhum sucesso é fingido.
  }
};

const clearSaved = async (token: string): Promise<void> => {
  try {
    window.localStorage.removeItem(await walletSavedStorageKey(token));
  } catch {
    // Nada a limpar sem armazenamento local.
  }
};

/**
 * Botão do cartão de selos na Google Wallet, na página pública do
 * cliente. Só aparece onde funciona (Android); no iPhone mostra uma
 * explicação curta e a página de selos continua valendo como cartão.
 * Depois de salvar neste aparelho, vira "Ver cartão na carteira".
 */
export const LoyaltyWalletButton: React.FC<{
  token: string;
  userAgent?: string;
}> = ({ token, userAgent }) => {
  const [state, setState] = useState<WalletState>('idle');
  const [saved, setSaved] = useState(false);
  const agent = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');

  useEffect(() => {
    let alive = true;
    void readSaved(token).then((value) => {
      if (alive) setSaved(value);
    });
    return () => {
      alive = false;
    };
  }, [token]);

  if (!isAndroidUserAgent(agent)) {
    return (
      <p className="text-sm text-muted-foreground">
        No Android, dá para salvar este cartão na Google Wallet. Neste
        aparelho, guarde este link: ele mostra seus selos atualizados.
      </p>
    );
  }

  const handleSave = async () => {
    setState('loading');
    try {
      const saveUrl = await requestWalletSaveUrl(token);
      await markSaved(token);
      window.location.assign(saveUrl);
    } catch (caught) {
      setState(caught instanceof Error && caught.message === 'WALLET_PLAN_REQUIRED'
        ? 'plan-required'
        : 'error');
    }
  };

  if (saved) {
    return (
      <div className="flex flex-col gap-2">
        <a
          href="https://wallet.google.com/wallet"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-black px-4 py-2 font-bold text-white"
        >
          <Wallet size={18} aria-hidden />
          Ver cartão na carteira
        </a>
        <button
          type="button"
          className="min-h-11 text-sm font-bold text-muted-foreground underline"
          onClick={() => {
            void clearSaved(token);
            setSaved(false);
          }}
        >
          Não salvei ainda, quero adicionar
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={handleSave}
        disabled={state === 'loading'}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-black px-4 py-2 font-bold text-white disabled:opacity-60"
      >
        <Wallet size={18} aria-hidden />
        {state === 'loading'
          ? 'Preparando seu cartão…'
          : state === 'error'
            ? 'Tentar de novo'
            : state === 'plan-required'
              ? 'Carteira indisponível neste plano'
              : 'Adicionar à Google Wallet'}
      </button>
      {state === 'error' ? (
        <p className="text-sm text-muted-foreground" role="alert">
          A carteira está indisponível agora. Seus selos continuam
          registrados aqui nesta página; tente de novo em alguns minutos.
        </p>
      ) : null}
      {state === 'plan-required' ? (
        <p className="text-sm text-muted-foreground" role="alert">
          A Google Wallet não faz parte do plano atual desta barbearia.
          Seus selos continuam registrados aqui nesta página.
        </p>
      ) : null}
    </div>
  );
};
