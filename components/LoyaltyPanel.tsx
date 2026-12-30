import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Gift, MessageCircle, Stamp, UserPlus } from 'lucide-react';
import { Button, EmptyState, Input, Surface } from './ui';
import { LoyaltyLinkBox, LoyaltyShareLink } from './LoyaltyShareLink';
import {
  ensureLoyaltyCardLink,
  loadLoyaltyOverview,
  recordLoyaltyStamps,
  saveLoyaltyProgram,
  type LoyaltyCard,
  type LoyaltyProgram,
  type LoyaltyStampKind
} from '../services/loyaltyRepository';
import { syncLoyaltyWalletPass } from '../services/loyaltyWalletSync';
import {
  formatBrazilianWhatsApp,
  getBrazilianLocalDigits,
  getBrazilianWhatsAppError,
  getBrazilianWhatsAppUrl
} from '../utils/brazilianPhone';
import { loyaltyProgress } from '../utils/loyaltyStamps';

interface LoyaltyPanelProps {
  barbershopId: string;
  barbershopName: string;
  active: boolean;
  /** Dono configura a regra; barbeiro só lança e resgata. */
  canConfigure: boolean;
}

const newIdempotencyKey = (): string =>
  `selos-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

const daysSince = (value: string | null): number | null => {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : Math.floor((Date.now() - time) / 86_400_000);
};

/**
 * Fidelidade por selos na Gestão: regra configurável, lançamento pelo
 * nome/telefone (sem depender de QR), resgate, link do cliente e lista
 * de retorno para aviso manual por WhatsApp. Sem envio automático.
 */
export const LoyaltyPanel: React.FC<LoyaltyPanelProps> = ({
  barbershopId,
  barbershopName,
  active,
  canConfigure
}) => {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [program, setProgram] = useState<LoyaltyProgram>({
    enabled: false, stampsRequired: 10, referralStamps: 1
  });
  const [cards, setCards] = useState<LoyaltyCard[]>([]);
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [clientLink, setClientLink] = useState<string | null>(null);
  // Cliente já cadastrado aguardando confirmação: sem o sim explícito,
  // nada muda no banco e link/Wallet atuais continuam valendo.
  const [existingCard, setExistingCard] = useState<LoyaltyCard | null>(null);
  const [pendingSyncCard, setPendingSyncCard] = useState<LoyaltyCard | null>(null);

  const reload = useCallback(async () => {
    try {
      const overview = await loadLoyaltyOverview(barbershopId);
      setAvailable(overview.available);
      setProgram(overview.program);
      setCards(overview.cards);
      setLoadError(null);
    } catch {
      // Falha de rede/servidor nunca vira carregamento eterno: o bloco
      // mostra o erro com saída para tentar de novo.
      setLoadError('Não foi possível carregar os selos agora. Confira a conexão e tente de novo; nenhum selo foi alterado.');
    }
  }, [barbershopId]);

  useEffect(() => {
    if (active) void reload();
  }, [active, reload]);

  const run = async (action: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível concluir. Nada foi gravado.');
    } finally {
      setBusy(false);
    }
  };

  const saveProgram = () => run(async () => {
    const saved = await saveLoyaltyProgram(program);
    setProgram(saved);
    return saved.enabled
      ? `Fidelidade ligada: ${saved.stampsRequired} selos valem um corte grátis.`
      : 'Fidelidade desligada. Os selos já registrados continuam guardados.';
  });

  const createCardAndLink = (replaceExisting = false) => run(async () => {
    if (clientName.trim().length < 2) throw new Error('Informe o nome do cliente.');
    const phoneError = getBrazilianWhatsAppError(clientPhone);
    if (!clientPhone.trim() || phoneError) {
      throw new Error(phoneError || 'Informe o telefone do cliente com DDD.');
    }
    if (!replaceExisting) {
      const digits = getBrazilianLocalDigits(clientPhone);
      const existing = cards.find((card) => card.clientPhoneDigits === digits);
      if (existing) {
        // Telefone já tem cartão: mostrar o existente e parar. Gerar
        // link novo sem confirmação mataria o link atual e congelaria
        // o cartão salvo na Google Wallet do cliente.
        setExistingCard(existing);
        return `${existing.clientName} já tem cartão com ${existing.balance} selo(s). Nada foi alterado: confirme abaixo só se quiser gerar um link novo.`;
      }
    }
    const result = await ensureLoyaltyCardLink(clientName, clientPhone);
    setExistingCard(null);
    setClientLink(`${window.location.origin}${result.path}`);
    return `Cartão de ${clientName.trim()} pronto, com ${result.balance} selo(s). Envie o link abaixo para o cliente guardar.`;
  });

  const record = (card: LoyaltyCard, kind: LoyaltyStampKind) => run(async () => {
    const result = await recordLoyaltyStamps(card.id, kind, newIdempotencyKey());
    const walletWarning = result.walletSynced === false
      ? ' Atenção: o cartão na Google Wallet não acompanhou agora; o selo está gravado e a página de selos mostra o saldo certo. Tente sincronizar de novo abaixo.'
      : '';
    setPendingSyncCard(result.walletSynced === false ? card : null);
    if (kind === 'redeem') return `Corte grátis resgatado para ${card.clientName}. Saldo: ${result.balance} selo(s).${walletWarning}`;
    if (kind === 'referral') return `Selo de indicação lançado para ${card.clientName}. Saldo: ${result.balance} selo(s).${walletWarning}`;
    return `Selo lançado para ${card.clientName}. Saldo: ${result.balance} de ${result.stampsRequired}.${walletWarning}`;
  });

  const retryWalletSync = () => {
    if (!pendingSyncCard || busy) return;
    const card = pendingSyncCard;
    void run(async () => {
      const synced = await syncLoyaltyWalletPass(card.id);
      if (!synced) {
        throw new Error(`A carteira de ${card.clientName} ainda não sincronizou. O selo continua gravado e a página de selos está certa; tente de novo em instantes.`);
      }
      setPendingSyncCard(null);
      return `Carteira de ${card.clientName} sincronizada com o saldo atual.`;
    });
  };

  const visibleCards = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    if (!term) return cards;
    return cards.filter((card) =>
      card.clientName.toLocaleLowerCase('pt-BR').includes(term)
      || card.clientPhoneDigits.includes(term.replace(/\D/g, '')));
  }, [cards, search]);

  const returnCards = useMemo(
    () => cards.filter((card) => {
      const days = daysSince(card.lastEventAt);
      return days !== null && days >= 21 && card.balance > 0;
    }),
    [cards]
  );

  if (available === null) {
    return (
      <Surface className="p-6">
        <h2 className="text-lg font-bold">Fidelidade por selos</h2>
        {loadError ? (
          <>
            <p role="alert" className="mt-2 text-sm text-muted-foreground">{loadError}</p>
            <Button type="button" className="mt-4" onClick={() => void reload()}>
              Tentar de novo
            </Button>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">Carregando selos…</p>
        )}
      </Surface>
    );
  }

  if (!available) {
    return (
      <Surface className="p-6">
        <h2 className="text-lg font-bold">Fidelidade por selos</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A fidelidade ainda não foi ativada neste ambiente. Nenhum selo é
          lançado até a ativação, e nada do restante da barbearia muda.
        </p>
      </Surface>
    );
  }

  return (
    <Surface className="p-6">
      <div className="flex items-start gap-4">
        <Stamp className="mt-2 text-accent-500" size={24} aria-hidden />
        <div>
          <h2 className="text-lg font-bold">Fidelidade por selos</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Cliente ganha selo a cada atendimento e vê o saldo no link dele,
            em qualquer celular, sem aplicativo. Você lança pelo nome e
            telefone aqui mesmo, sem depender de QR.
          </p>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-4 rounded-md border border-border bg-surface p-4 text-sm font-bold text-[#b3261e]">
          {error}
        </p>
      ) : null}
      {loadError ? (
        <div role="alert" className="mt-4 rounded-md border border-border bg-surface p-4 text-sm">
          <p className="font-bold text-[#b3261e]">{loadError}</p>
          <Button type="button" className="mt-4" onClick={() => void reload()}>
            Tentar de novo
          </Button>
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="mt-4 rounded-md border border-border bg-surface p-4 text-sm font-bold text-accent-500">
          {notice}
        </p>
      ) : null}
      {pendingSyncCard ? (
        <div className="mt-4 rounded-md border border-border bg-surface p-4 text-sm">
          <p className="font-bold">
            Carteira de {pendingSyncCard.clientName} aguardando sincronização.
          </p>
          <Button type="button" className="mt-4" disabled={busy} onClick={retryWalletSync}>
            Tentar sincronizar carteira de novo
          </Button>
        </div>
      ) : null}

      {canConfigure ? (
        <fieldset className="mt-6 space-y-4">
          <legend className="font-bold">Regra da barbearia</legend>
          <label className="flex min-h-11 items-center gap-4 text-sm font-bold">
            <input
              type="checkbox"
              checked={program.enabled}
              onChange={(event) => setProgram({ ...program, enabled: event.target.checked })}
            />
            Programa de selos ligado
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Selos para um corte grátis"
              type="number"
              min={2}
              max={50}
              value={program.stampsRequired}
              onChange={(event) => setProgram({
                ...program,
                stampsRequired: Number(event.target.value) || 10
              })}
            />
            <Input
              label="Selos extras por indicação (0 desliga)"
              type="number"
              min={0}
              max={10}
              value={program.referralStamps}
              onChange={(event) => setProgram({
                ...program,
                referralStamps: Number(event.target.value) || 0
              })}
            />
          </div>
          <Button type="button" disabled={busy} onClick={saveProgram}>
            Salvar regra de selos
          </Button>
        </fieldset>
      ) : null}

      <fieldset className="mt-8 space-y-4">
        <legend className="font-bold">Cartão e link do cliente</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Nome do cliente"
            value={clientName}
            onChange={(event) => setClientName(event.target.value)}
            placeholder="Nome de quem cortou"
          />
          <Input
            label="Telefone com DDD"
            value={clientPhone}
            onChange={(event) => setClientPhone(formatBrazilianWhatsApp(event.target.value))}
            placeholder="(81) 99999-9999"
            inputMode="tel"
          />
        </div>
        <Button type="button" disabled={busy || !program.enabled} onClick={() => createCardAndLink()}>
          <UserPlus size={17} aria-hidden /> Criar cartão e gerar link
        </Button>
        {!program.enabled ? (
          <p className="text-sm text-muted-foreground">
            Ligue o programa de selos para criar cartões e lançar selos.
          </p>
        ) : null}
        {existingCard ? (
          <div className="rounded-md border border-border bg-surface p-4 text-sm">
            <p className="font-bold">
              {existingCard.clientName} já tem cartão, com {existingCard.balance} selo(s).
            </p>
            <p className="mt-2 text-muted-foreground">
              Gerar um link novo faz o link anterior parar de funcionar e o
              cartão já salvo na Google Wallet para de atualizar (o QR dele
              morre); o cliente precisaria salvar de novo pelo link novo.
              Sem confirmar, nada muda.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" disabled={busy} onClick={() => createCardAndLink(true)}>
                Gerar link novo mesmo assim
              </Button>
              <Button type="button" disabled={busy} onClick={() => setExistingCard(null)}>
                Cancelar, manter o atual
              </Button>
            </div>
          </div>
        ) : null}
        {clientLink ? (
          <LoyaltyLinkBox
            link={clientLink}
            clientName={clientName}
            clientPhone={clientPhone}
            barbershopName={barbershopName}
            onNotice={setNotice}
          />
        ) : null}
      </fieldset>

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
        {visibleCards.length === 0 ? (
          <EmptyState
            title="Nenhum cartão de selos ainda"
            description="Crie o cartão pelo nome e telefone do cliente para lançar o primeiro selo."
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
                    <LoyaltyShareLink
                      clientName={card.clientName}
                      clientPhoneDigits={card.clientPhoneDigits}
                      barbershopName={barbershopName}
                      disabled={busy || !program.enabled}
                      onNotice={setNotice}
                      onError={setError}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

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
      ) : null}
    </Surface>
  );
};
