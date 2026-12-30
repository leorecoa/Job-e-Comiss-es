import React, { useEffect, useState } from 'react';
import { CalendarCheck, Gift, Stamp } from 'lucide-react';
import {
  getLoyaltyTokenFromPath,
  loyaltyProgress
} from '../utils/loyaltyStamps';
import { getBrazilianWhatsAppUrl } from '../utils/brazilianPhone';
import { LoyaltyWalletButton } from './LoyaltyWalletButton';

interface LoyaltyCardData {
  barbershopName: string;
  barbershopSlug: string;
  logoUrl: string | null;
  coverImageUrl: string | null;
  primaryColor: string | null;
  whatsapp: string | null;
  clientFirstName: string;
  balance: number;
  stampsRequired: number;
  history: Array<{ kind: string; stamps: number; createdAt: string }>;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; card: LoyaltyCardData; token: string }
  | { status: 'not-found' }
  | { status: 'unavailable' };

const historyLabel = (kind: string, stamps: number): string => {
  if (kind === 'redeem') return 'Corte grátis resgatado';
  if (kind === 'referral') return `Indicação premiada (+${stamps})`;
  if (kind === 'adjust') return `Ajuste de selos (${stamps > 0 ? '+' : ''}${stamps})`;
  return `Selo do atendimento (+${stamps})`;
};

const formatDate = (value: string): string => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

/**
 * Página pública do cartão de selos do cliente (`/selos/<token>`).
 * Funciona igual em Android e iPhone, sem aplicativo e sem cadastro:
 * quem tem o link vê só os próprios selos na marca da barbearia.
 */
export const LoyaltyStampsPage: React.FC = () => {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    const token = getLoyaltyTokenFromPath(window.location.pathname);
    if (!token) {
      setState({ status: 'not-found' });
      return;
    }
    let cancelled = false;
    fetch('/api/public-booking/loyalty', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token })
    })
      .then(async (response) => {
        if (cancelled) return;
        if (response.status === 404) {
          setState({ status: 'not-found' });
          return;
        }
        if (!response.ok) {
          setState({ status: 'unavailable' });
          return;
        }
        const body = (await response.json()) as { card?: LoyaltyCardData };
        setState(
          body.card ? { status: 'ready', card: body.card, token } : { status: 'not-found' }
        );
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'unavailable' });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === 'loading') {
    return (
      <main className="ui-public-shell min-h-screen px-4 py-10 text-foreground">
        <div className="ui-surface mx-auto max-w-md p-8 text-center">
          <p className="text-sm text-muted-foreground">Carregando seus selos…</p>
        </div>
      </main>
    );
  }

  if (state.status !== 'ready') {
    return (
      <main className="ui-public-shell min-h-screen px-4 py-10 text-foreground">
        <div className="ui-surface mx-auto max-w-md p-8 text-center">
          <Stamp className="mx-auto mb-4 text-accent-500" size={32} aria-hidden />
          <h1 className="mb-2 text-xl font-bold">
            {state.status === 'not-found'
              ? 'Cartão de selos não encontrado'
              : 'Selos temporariamente indisponíveis'}
          </h1>
          <p className="text-sm text-muted-foreground">
            {state.status === 'not-found'
              ? 'Confira o link que a barbearia te mandou ou peça um novo no próximo atendimento. Seus selos continuam registrados na barbearia.'
              : 'Tente de novo em alguns minutos. Seus selos continuam registrados na barbearia.'}
          </p>
        </div>
      </main>
    );
  }

  const { card } = state;
  const progress = loyaltyProgress(card.balance, card.stampsRequired);
  const whatsappUrl = getBrazilianWhatsAppUrl(
    card.whatsapp,
    `Olá! Sou ${card.clientFirstName}, tenho ${progress.balance} selo(s) e quero agendar meu próximo corte.`
  );

  return (
    <main className="ui-public-shell min-h-screen px-4 py-8 text-foreground">
      <div className="mx-auto max-w-md">
        <header className="ui-surface overflow-hidden text-center">
          {card.coverImageUrl ? (
            <img
              src={card.coverImageUrl}
              alt=""
              className="h-28 w-full object-cover"
            />
          ) : null}
          <div className="p-6">
            {card.logoUrl ? (
              <img
                src={card.logoUrl}
                alt={`Logo de ${card.barbershopName}`}
                className="mx-auto mb-4 h-16 w-16 rounded-md object-contain"
              />
            ) : (
              <Stamp className="mx-auto mb-4 text-accent-500" size={32} aria-hidden />
            )}
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Cartão de selos
            </p>
            <h1 className="mt-2 text-2xl font-bold">{card.barbershopName}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Olá, {card.clientFirstName}! A cada atendimento você ganha um selo.
              Com {progress.stampsRequired} selos, o próximo corte é grátis.
            </p>
          </div>
        </header>

        <section className="ui-surface mt-4 p-6 text-center" aria-label="Seus selos">
          <div
            className="flex flex-wrap justify-center gap-2"
            role="img"
            aria-label={`${progress.filledInCycle} de ${progress.stampsRequired} selos`}
          >
            {Array.from({ length: progress.stampsRequired }, (_, index) => (
              <span
                key={index}
                className={
                  index < progress.filledInCycle
                    ? 'flex h-11 w-11 items-center justify-center rounded-full bg-accent-500 text-white'
                    : 'flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-muted-foreground'
                }
              >
                {index === progress.stampsRequired - 1 ? (
                  <Gift size={20} aria-hidden />
                ) : (
                  <Stamp size={20} aria-hidden />
                )}
              </span>
            ))}
          </div>
          <p className="mt-4 text-lg font-bold">
            {progress.canRedeem
              ? 'Você já pode resgatar seu corte grátis!'
              : `Falta${progress.missing === 1 ? '' : 'm'} ${progress.missing} selo${progress.missing === 1 ? '' : 's'} para o corte grátis`}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Saldo atual: {progress.balance} selo{progress.balance === 1 ? '' : 's'}.
            Guarde este link: é ele que mostra seus selos em qualquer celular.
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <LoyaltyWalletButton token={state.token} />
            <a
              href={`/book/${card.barbershopSlug}`}
              className="ui-button-primary inline-flex min-h-11 items-center justify-center gap-2 px-4 py-2 font-bold"
            >
              <CalendarCheck size={18} aria-hidden />
              Agendar meu corte
            </a>
            {whatsappUrl ? (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center justify-center px-4 py-2 font-bold text-accent-500 underline"
              >
                Falar com a barbearia no WhatsApp
              </a>
            ) : null}
          </div>
        </section>

        {card.history.length > 0 ? (
          <section className="ui-surface mt-4 p-6" aria-label="Histórico de selos">
            <h2 className="mb-4 text-base font-bold">Histórico</h2>
            <ul className="space-y-2 text-sm">
              {card.history.map((item, index) => (
                <li
                  key={`${item.createdAt}-${index}`}
                  className="flex items-center justify-between gap-4 border-b border-border pb-2 last:border-b-0 last:pb-0"
                >
                  <span>{historyLabel(item.kind, item.stamps)}</span>
                  <span className="text-muted-foreground">{formatDate(item.createdAt)}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <footer className="mt-6 text-center text-xs text-muted-foreground">
          Selos registrados pela barbearia no Job &amp; Comissões.
        </footer>
      </div>
    </main>
  );
};

// Nome de exibição estável para a pilha de componentes do monitoramento:
// em produção a minificação troca o nome da função e a tela some do alerta.
LoyaltyStampsPage.displayName = 'LoyaltyStampsPage';
