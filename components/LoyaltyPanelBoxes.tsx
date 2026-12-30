import React from 'react';
import { Button } from './ui';
import type { LoyaltyCard } from '../services/loyaltyRepository';

/** Aviso de carteira aguardando sincronização, com nova tentativa. */
export const LoyaltyPendingSyncBox: React.FC<{
  clientName: string;
  busy: boolean;
  onRetry: () => void;
}> = ({ clientName, busy, onRetry }) => (
  <div className="mt-4 rounded-md border border-border bg-surface p-4 text-sm">
    <p className="font-bold">
      Carteira de {clientName} aguardando sincronização.
    </p>
    <Button type="button" className="mt-4" disabled={busy} onClick={onRetry}>
      Tentar sincronizar carteira de novo
    </Button>
  </div>
);

/**
 * Cliente que já tem cartão: gerar link novo só com confirmação
 * explícita de que link anterior e Wallet atual param de funcionar.
 */
export const LoyaltyExistingCardBox: React.FC<{
  card: LoyaltyCard;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ card, busy, onConfirm, onCancel }) => (
  <div className="rounded-md border border-border bg-surface p-4 text-sm">
    <p className="font-bold">
      {card.clientName} já tem cartão, com {card.balance} selo(s).
    </p>
    <p className="mt-2 text-muted-foreground">
      Gerar um link novo faz o link anterior parar de funcionar e o
      cartão já salvo na Google Wallet para de atualizar (o QR dele
      morre); o cliente precisaria salvar de novo pelo link novo.
      Sem confirmar, nada muda.
    </p>
    <div className="mt-4 flex flex-wrap gap-2">
      <Button type="button" disabled={busy} onClick={onConfirm}>
        Gerar link novo mesmo assim
      </Button>
      <Button type="button" disabled={busy} onClick={onCancel}>
        Cancelar, manter o atual
      </Button>
    </div>
  </div>
);
