import React from 'react';
import { MessageCircle } from 'lucide-react';
import type { LoyaltyCard } from '../services/loyaltyRepository';
import { getBrazilianWhatsAppUrl } from '../utils/brazilianPhone';
import { loyaltyProgress } from '../utils/loyaltyStamps';

interface LoyaltyReturnListProps {
  cards: LoyaltyCard[];
  stampsRequired: number;
  barbershopName: string;
  daysSince: (value: string | null) => number | null;
}

/** Lista de retorno manual: selos parados há 21 dias ou mais. */
export const LoyaltyReturnList: React.FC<LoyaltyReturnListProps> = ({
  cards, stampsRequired, barbershopName, daysSince
}) => {
  const returnCards = cards;
  const program = { stampsRequired };
  return (
    <>
{returnCards.length > 0 ? (
  <div className="mt-8">
    <h3 className="font-bold">Hora de chamar de volta</h3>
    <p className="mt-2 text-sm text-muted-foreground">
      Clientes com selos parados há 21 dias ou mais. O aviso é manual:
      você confere e envia pelo seu WhatsApp, nada sai sozinho.
    </p>
    <ul className="mt-4 space-y-2 text-sm">
      {returnCards.map((card) => {
        const progress = loyaltyProgress(card.balance, program.stampsRequired);
        const text = progress.canRedeem
          ? `Olá, ${card.clientName.split(' ')[0]}! Seu corte grátis na ${barbershopName} está esperando. Quer agendar?`
          : `Olá, ${card.clientName.split(' ')[0]}! Faltam ${progress.missing} selo(s) para seu corte grátis na ${barbershopName}. Quer agendar o próximo?`;
        const url = getBrazilianWhatsAppUrl(card.clientPhoneDigits, text);
        return (
          <li key={card.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface p-4">
            <span>
              <strong>{card.clientName}</strong> · {progress.balance} selo(s) ·{' '}
              {daysSince(card.lastEventAt)} dias sem lançar
            </span>
            {url ? (
              <a className="inline-flex min-h-11 items-center gap-2 font-bold text-accent-500 underline" href={url} target="_blank" rel="noreferrer">
                <MessageCircle size={16} aria-hidden /> Avisar no WhatsApp
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  </div>
) : null}    </>
  );
};
