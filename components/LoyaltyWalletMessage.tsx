import React, { useState } from 'react';
import { Button, Input, Label, Textarea } from './ui';
import { sendLoyaltyWalletMessage } from '../services/loyaltyWalletSync';

/**
 * Recado manual do proprietário para os cartões de selos já salvos na
 * Google Wallet. Confirmação explícita antes de enviar, sem nova
 * tentativa automática e sem promessa de entrega: o aviso depende
 * das notificações da carteira ligadas no celular do cliente.
 */
export const LoyaltyWalletMessage: React.FC<{
  programEnabled: boolean;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}> = ({ programEnabled, onNotice, onError }) => {
  const [header, setHeader] = useState('');
  const [body, setBody] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);

  const valid = header.trim().length >= 3 && body.trim().length >= 3
    && !/https?:\/\/|www\./i.test(`${header} ${body}`);

  const send = async () => {
    if (!valid || sending) return;
    setSending(true);
    try {
      const result = await sendLoyaltyWalletMessage(header.trim(), body.trim());
      if (!result.sent) {
        onError(
          result.code === 'WALLET_MESSAGE_QUOTA_EXCEEDED'
            ? 'O Google atingiu o limite de avisos da carteira por hoje. O recado não foi enviado; tente amanhã.'
            : result.code === 'WALLET_PASS_NOT_SAVED'
              ? 'Nenhum cliente salvou o cartão na Google Wallet ainda. O recado não foi enviado.'
              : 'Não foi possível enviar o recado para a carteira agora. Nada foi enviado; confira e tente de novo.'
        );
        return;
      }
      setHeader('');
      setBody('');
      onNotice(
        'Recado publicado nos cartões salvos na Google Wallet. O aviso no celular depende das notificações da carteira de cada cliente, sem entrega garantida.'
      );
    } finally {
      setSending(false);
      setConfirming(false);
    }
  };

  return (
    <fieldset className="mt-8 space-y-4">
      <legend className="font-bold">Recado na Google Wallet</legend>
      <p className="text-sm text-muted-foreground">
        Envie um recado curto para quem já salvou o cartão de selos na
        carteira do Android. O Google tenta avisar no celular, mas a
        entrega depende das notificações da carteira de cada cliente.
        Limite do Google: até 3 avisos por cartão em 24 horas.
      </p>
      <Input
        label="Título do recado"
        value={header}
        maxLength={60}
        onChange={(event) => setHeader(event.target.value)}
        placeholder="Ex.: Sábado com horário aberto"
      />
      <div>
        <Label htmlFor="loyalty-wallet-message-body">Mensagem</Label>
        <Textarea
          id="loyalty-wallet-message-body"
          value={body}
          maxLength={240}
          rows={3}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Ex.: Ainda temos horário neste sábado. Agende pelo link da barbearia."
        />
      </div>
      {!programEnabled ? (
        <p className="text-sm text-muted-foreground">
          Ligue o programa de selos para enviar recado na carteira.
        </p>
      ) : null}
      {confirming ? (
        <div className="rounded-md border border-border bg-surface p-4 text-sm">
          <p className="font-bold">
            Enviar este recado para todos os cartões salvos na Google Wallet?
          </p>
          <p className="mt-2 text-muted-foreground">
            Sem confirmar, nada é enviado. Depois de enviar não dá para
            desfazer o aviso.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" disabled={sending} onClick={() => void send()}>
              Confirmar envio do recado
            </Button>
            <Button
              type="button"
              disabled={sending}
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          disabled={!programEnabled || !valid || sending}
          onClick={() => setConfirming(true)}
        >
          Enviar recado na carteira
        </Button>
      )}
    </fieldset>
  );
};
