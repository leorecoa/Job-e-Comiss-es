import React, { useState } from 'react';
import { Wallet } from 'lucide-react';
import { isAndroidUserAgent, requestWalletSaveUrl } from '../utils/loyaltyWallet';

type WalletState = 'idle' | 'loading' | 'error';

/**
 * Botão de salvar o cartão de selos na Google Wallet, na página
 * pública do cliente. Só aparece onde funciona (Android); no iPhone
 * mostra uma explicação curta e a página de selos continua valendo
 * como cartão, ninguém fica de fora.
 */
export const LoyaltyWalletButton: React.FC<{
  token: string;
  userAgent?: string;
}> = ({ token, userAgent }) => {
  const [state, setState] = useState<WalletState>('idle');
  const agent = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');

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
      window.location.assign(saveUrl);
    } catch {
      setState('error');
    }
  };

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
            : 'Adicionar à Google Wallet'}
      </button>
      {state === 'error' ? (
        <p className="text-sm text-muted-foreground" role="alert">
          A carteira está indisponível agora. Seus selos continuam
          registrados aqui nesta página; tente de novo em alguns minutos.
        </p>
      ) : null}
    </div>
  );
};
