import React from 'react';
import { Gift, Stamp, Undo2, UserPlus } from 'lucide-react';
import { Button, EmptyState, Input } from './ui';
import { LoyaltyShareLink } from './LoyaltyShareLink';
import type {
  LoyaltyCard, LoyaltyProgram, LoyaltyStampKind
} from '../services/loyaltyRepository';
import { formatBrazilianWhatsApp } from '../utils/brazilianPhone';
import { loyaltyProgress } from '../utils/loyaltyStamps';

interface LoyaltyCardListProps {
  cards: LoyaltyCard[];
  program: LoyaltyProgram;
  barbershopName: string;
  busy: boolean;
  search: string;
  onSearch: (value: string) => void;
  onRecord: (card: LoyaltyCard, kind: LoyaltyStampKind) => void;
  onUndo: (card: LoyaltyCard) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

/** Clientes com selos: busca, lançamento, resgate, desfazer e link. */
export const LoyaltyCardList: React.FC<LoyaltyCardListProps> = ({
  cards: visibleCards, program, barbershopName, busy, search,
  onSearch: setSearch, onRecord: record, onUndo: undoLast, onNotice, onError
}) => (
<div className="mt-8">
  <h3 className="font-bold">Clientes com selos</h3>
  <div className="mt-4">
    <Input
      label="Buscar por nome ou telefone"
      type="search"
      value={search}
      onChange={(event) => setSearch(event.target.value)}
      placeholder="Nome ou telefone"
    />
  </div>
  {search.trim() ? (
    <p role="status" className="mt-2 text-sm text-muted-foreground">
      {visibleCards.length === 1
        ? '1 cliente encontrado.'
        : `${visibleCards.length} clientes encontrados.`}
    </p>
  ) : null}
  {visibleCards.length === 0 ? (
    <EmptyState
      title={search.trim() ? 'Nenhum cliente encontrado' : 'Nenhum cartão de selos ainda'}
      description={search.trim()
        ? 'Confira o nome ou telefone digitado, ou limpe a busca para ver todos os clientes.'
        : 'Crie o cartão pelo nome e telefone do cliente para lançar o primeiro selo.'}
    />
  ) : (
    <ul className="mt-4 space-y-4">
      {visibleCards.map((card) => {
        const progress = loyaltyProgress(card.balance, program.stampsRequired);
        return (
          <li key={card.id} className="rounded-md border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold">{card.clientName}</p>
                <p className="text-sm text-muted-foreground">
                  {formatBrazilianWhatsApp(card.clientPhoneDigits)} ·{' '}
                  {progress.balance} de {progress.stampsRequired} selos
                  {progress.canRedeem
                    ? ' · corte grátis disponível'
                    : ` · faltam ${progress.missing}`}
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" disabled={busy || !program.enabled} onClick={() => record(card, 'earn')}>
                <Stamp size={16} aria-hidden /> Lançar selo
              </Button>
              {program.referralStamps > 0 ? (
                <Button type="button" disabled={busy || !program.enabled} onClick={() => record(card, 'referral')}>
                  <UserPlus size={16} aria-hidden /> Selo por indicação
                </Button>
              ) : null}
              <Button
                type="button"
                disabled={busy || !program.enabled || !progress.canRedeem}
                onClick={() => record(card, 'redeem')}
              >
                <Gift size={16} aria-hidden /> Resgatar corte grátis
              </Button>
              <Button
                type="button"
                disabled={busy || !program.enabled || card.balance === 0}
                onClick={() => undoLast(card)}
              >
                <Undo2 size={16} aria-hidden /> Desfazer último lançamento
              </Button>
              <LoyaltyShareLink
                clientName={card.clientName}
                clientPhoneDigits={card.clientPhoneDigits}
                barbershopName={barbershopName}
                disabled={busy || !program.enabled}
                onNotice={onNotice}
                onError={onError}
              />
            </div>
          </li>
        );
      })}
    </ul>
  )}
</div>
);
