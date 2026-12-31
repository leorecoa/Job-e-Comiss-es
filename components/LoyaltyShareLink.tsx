import React, { useState } from 'react';
import { Copy, MessageCircle, Share2 } from 'lucide-react';
import { Button } from './ui';
import { ensureLoyaltyCardLink } from '../services/loyaltyRepository';
import { getBrazilianWhatsAppUrl } from '../utils/brazilianPhone';
import { shareOrCopyLoyaltyLink } from '../utils/loyaltyShare';

interface LoyaltyLinkBoxProps {
  link: string;
  clientName: string;
  clientPhone: string;
  barbershopName: string;
  onNotice: (message: string) => void;
}

/** Link gerado com copiar e WhatsApp, usado na criação e no card. */
export const LoyaltyLinkBox: React.FC<LoyaltyLinkBoxProps> = ({
  link, clientName, clientPhone, barbershopName, onNotice
}) => {
  const whatsappUrl = getBrazilianWhatsAppUrl(
    clientPhone,
    `Olá, ${clientName.trim().split(' ')[0]}! Seus selos da ${barbershopName} estão aqui: ${link}`
  );
  return (
    <div className="rounded-md border border-border bg-surface p-4 text-sm">
      <p className="break-all font-bold">{link}</p>
      <p className="mt-2 text-muted-foreground">
        Gerar um link novo para o mesmo cliente invalida o anterior e inativa o cartão já salvo na Google Wallet; o cliente salva de novo pelo link novo.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(link);
            onNotice('Link copiado.');
          }}
        >
          <Copy size={16} aria-hidden /> Copiar link
        </Button>
        {whatsappUrl ? (
          <a
            className="inline-flex min-h-11 items-center gap-2 px-4 font-bold text-accent-500 underline"
            href={whatsappUrl}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle size={16} aria-hidden /> Enviar no WhatsApp
          </a>
        ) : null}
      </div>
    </div>
  );
};

interface LoyaltyShareLinkProps {
  clientName: string;
  clientPhoneDigits: string;
  barbershopName: string;
  disabled: boolean;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

/**
 * Compartilhar permanente no card do cliente. O banco guarda só o resumo
 * do token, então o link anterior não é recuperável: compartilhar gera
 * um link novo para o mesmo cartão, com confirmação antes porque o
 * link anterior para de funcionar.
 */
export const LoyaltyShareLink: React.FC<LoyaltyShareLinkProps> = ({
  clientName, clientPhoneDigits, barbershopName, disabled, onNotice, onError
}) => {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  const generateAndShare = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await ensureLoyaltyCardLink(clientName, clientPhoneDigits, true);
      const walletWarning = result.walletRetired === false
        ? ' Atenção: não foi possível inativar o cartão antigo da Google Wallet agora; peça para o cliente apagar o cartão antigo e salvar pelo link novo.'
        : ' Se havia cartão salvo na Google Wallet, ele foi inativado.';
      const url = `${window.location.origin}${result.path}`;
      setLink(url);
      setConfirming(false);
      const outcome = await shareOrCopyLoyaltyLink(
        {
          title: `Seus selos na ${barbershopName}`,
          text: `Olá, ${clientName.trim().split(' ')[0]}! Seus selos da ${barbershopName} estão aqui:`,
          url
        },
        navigator
      );
      if (outcome === 'shared') {
        onNotice(`Link novo de ${clientName} gerado e compartilhado. O link anterior não funciona mais; peça para salvar pelo link novo.${walletWarning}`);
      } else if (outcome === 'copied') {
        onNotice(`Link copiado. O link anterior não funciona mais; peça para salvar pelo link novo.${walletWarning}`);
      } else {
        onNotice(`Link novo gerado. Copie abaixo para enviar; o link anterior não funciona mais.${walletWarning}`);
      }
    } catch (caught) {
      onError(
        caught instanceof Error
          ? caught.message
          : 'Não foi possível gerar o link agora. Nenhum selo foi alterado.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        disabled={disabled || busy}
        onClick={() => setConfirming(true)}
      >
        <Share2 size={16} aria-hidden /> Compartilhar link
      </Button>
      {confirming ? (
        <div className="mt-4 w-full rounded-md border border-border bg-surface p-4 text-sm">
          <p className="font-bold">Gerar um link novo para {clientName}?</p>
          <p className="mt-2 text-muted-foreground">
            O link anterior de selos para de funcionar e o cartão já salvo
            na Google Wallet é inativado; o cliente precisa salvar de
            novo pelo link novo. Os selos continuam os mesmos; só o
            endereço muda.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => void generateAndShare()}>
              Gerar link novo
            </Button>
            <Button type="button" disabled={busy} onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : null}
      {link ? (
        <div className="mt-4 w-full">
          <LoyaltyLinkBox
            link={link}
            clientName={clientName}
            clientPhone={clientPhoneDigits}
            barbershopName={barbershopName}
            onNotice={onNotice}
          />
        </div>
      ) : null}
    </>
  );
};
