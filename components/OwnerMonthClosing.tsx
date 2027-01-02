import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, LockOpen } from 'lucide-react';
import type { Client, CommissionPayment, Vale } from '../types';
import { formatCurrency } from '../utils';
import type { CommissionsSummary } from '../utils/commissions';
import {
  buildCommissionHistory,
  buildMonthClosingSnapshot,
  downloadMonthClosingCsv,
  findMonthClosing,
  isMonthClosed,
  monthClosingDivergence,
  parseStoredMonthClosingSnapshot
} from '../utils/monthlyClosing';
import {
  closeMonth,
  listMonthClosings,
  reopenMonth,
  type MonthClosing,
  type MonthClosingSource
} from '../services/monthClosingRepository';
import { Badge, Button, InlineNotice, Surface } from './ui';
import {
  financialMonthKey,
  formatFinancialDate,
  formatFinancialDateTime
} from '../utils/financialTimezone';
import {
  useFinancialDataStatus,
  type FinancialClientsStatus,
  type FinancialValesStatus
} from '../utils/financialDataStatus';
import { OwnerCommissionPayments } from './OwnerCommissionPayments';
import type { CreateCommissionPaymentInput } from '../services/commissionPaymentRepository';
import { useHistoryPayments } from '../hooks/useHistoryPayments';
import type { CommissionPaymentsStatus } from '../hooks/useCommissionPayments';

interface OwnerMonthClosingProps {
  barbershopId: string;
  clients: Client[];
  vales: Vale[];
  valesAvailable?: boolean;
  commissionRate: number;
  selectedMonth: string;
  periodLabel: string;
  summary: CommissionsSummary;
  financialTimezone?: string;
  payments?: CommissionPayment[];
  paymentsStatus?: CommissionPaymentsStatus;
  clientsStatus?: FinancialClientsStatus;
  valesStatus?: FinancialValesStatus;
  onRegisterPayment?: (
    input: Omit<CreateCommissionPaymentInput, 'idempotencyKey'>
  ) => Promise<CommissionPayment>;
  onReversePayment?: (paymentId: string, reason?: string) => Promise<CommissionPayment>;
  onSelectMonth?: (month: string) => void;
}

/**
 * Fechamento mensal: grava o retrato dos valores por profissional para
 * conferência e exporta em CSV. Mês fechado exibe e exporta o retrato
 * gravado, mesmo que os dados mudem depois; se os valores atuais
 * divergirem do retrato, a tela só avisa, sem reescrever o retrato.
 * Fechar o mês não registra
 * pagamento de comissão; o pagamento efetivo é registrado no painel
 * próprio, abaixo, separado da conferência. Reabrir é possível e fica
 * registrado (no banco, na auditoria). Carregando ou erro de clientes,
 * vales, pagamentos ou fechamentos bloqueia fechar e exportar: zero
 * de carga nunca vira retrato.
 */
export const OwnerMonthClosing: React.FC<OwnerMonthClosingProps> = ({
  barbershopId,
  clients,
  vales,
  valesAvailable = false,
  commissionRate,
  selectedMonth,
  periodLabel,
  summary,
  financialTimezone,
  payments = [],
  paymentsStatus = 'unavailable',
  clientsStatus: clientsStatusProp,
  valesStatus: valesStatusProp,
  onRegisterPayment,
  onReversePayment,
  onSelectMonth
}) => {
  const dataStatus = useFinancialDataStatus();
  const clientsStatus = clientsStatusProp ?? dataStatus.clients;
  const valesStatus = valesStatusProp ?? dataStatus.vales;
  const [closings, setClosings] = useState<MonthClosing[]>([]);
  const [source, setSource] = useState<MonthClosingSource | null>(null);
  const [closingsError, setClosingsError] = useState<string | null>(null);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const contextRef = useRef(0);
  const historyPayments = useHistoryPayments(barbershopId);

  // Trocar de período ou de barbearia cancela confirmação pendente e
  // limpa avisos, para o botão nunca fechar um mês diferente do exibido
  // nem aviso de sucesso de outro mês/barbearia ficar na tela.
  useEffect(() => {
    contextRef.current += 1;
    setConfirmingClose(false);
    setNotice(null);
    setErrorNotice(null);
  }, [selectedMonth, barbershopId]);

  useEffect(() => {
    let cancelled = false;
    setClosings([]);
    setSource(null);
    setClosingsError(null);
    void listMonthClosings(barbershopId)
      .then((result) => {
        if (cancelled) return;
        setClosings(result.closings);
        setSource(result.source);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setClosingsError(error instanceof Error
          ? error.message
          : 'Não foi possível carregar os fechamentos mensais.');
      });
    return () => { cancelled = true; };
  }, [barbershopId]);

  const liveSnapshot = useMemo(
    () => buildMonthClosingSnapshot(summary, vales, selectedMonth, financialTimezone, payments),
    [summary, vales, selectedMonth, financialTimezone, payments]
  );
  const history = useMemo(
    () => buildCommissionHistory(
      clients, vales, commissionRate, closings, financialTimezone,
      // O mês selecionado usa os pagamentos ao vivo da tela (recém
      // registrados/estornados); os demais, a leitura de todos os períodos.
      [
        ...historyPayments.filter((payment) => payment.periodMonth !== selectedMonth),
        ...payments
      ]
    ),
    [clients, vales, commissionRate, closings, financialTimezone, historyPayments, payments, selectedMonth]
  );
  const closing = findMonthClosing(closings, selectedMonth);
  const closed = isMonthClosed(closings, selectedMonth);
  const storedSnapshot = closed && closing
    ? parseStoredMonthClosingSnapshot(closing.totals, selectedMonth)
    : null;
  const snapshot = closed && storedSnapshot ? storedSnapshot : liveSnapshot;

  const currentMonth = selectedMonth === financialMonthKey(Date.now(), financialTimezone);
  const futureMonth = selectedMonth > financialMonthKey(Date.now(), financialTimezone);
  const emptyMonth = summary.rows.length === 0
    && payments.length === 0
    && liveSnapshot.valesHistory.length === 0;
  const closingsLoading = source === null && !closingsError;
  const remoteMode = source === 'remote';
  const dataBlock = clientsStatus === 'loading'
    ? 'Carregando atendimentos do período… fechar e exportar liberam quando a carga terminar.'
    : clientsStatus === 'error'
      ? 'Não foi possível carregar os atendimentos. Fechar e exportar ficam bloqueados para não gravar valores incompletos; atualize a página.'
      : valesStatus === 'loading'
        ? 'Carregando vales do período… fechar e exportar liberam quando a carga terminar.'
        : paymentsStatus === 'loading'
          ? 'Carregando pagamentos de comissão do período… fechar e exportar liberam quando a carga terminar.'
          : closingsLoading
            ? 'Carregando fechamentos mensais…'
            : closingsError
              ? `${closingsError} Fechar e exportar ficam bloqueados até carregar.`
              : source === 'unavailable'
                ? 'O fechamento mensal não está disponível neste ambiente.'
                : null;
  const paymentsUnavailableBlock = remoteMode && paymentsStatus === 'unavailable'
    ? 'O registro de pagamento de comissão não foi carregado neste ambiente: fechar ou exportar agora gravaria pago e pendente como zero. Atualize a página.'
    : null;
  const valesUnavailableBlock = remoteMode && !valesAvailable && valesStatus === 'unavailable'
    ? 'Os vales não foram carregados neste ambiente: fechar agora gravaria o retrato sem desconto de adiantamentos.'
    : null;
  const closeBlock = dataBlock ?? paymentsUnavailableBlock ?? valesUnavailableBlock
    ?? (futureMonth
      ? 'Mês futuro não pode ser fechado. Feche quando o mês estiver em curso ou terminado.'
      : emptyMonth && !closed
        ? 'Sem atendimentos, vales nem pagamentos neste mês: mês vazio não é fechável.'
        : null);
  // Aviso de divergência retrato x valores atuais: só com tudo carregado,
  // para carga parcial nunca parecer lançamento novo. Só avisa; o retrato
  // gravado continua valendo para exibição e CSV.
  const divergence = closed && storedSnapshot
    && !dataBlock && !paymentsUnavailableBlock && !valesUnavailableBlock
    ? monthClosingDivergence(storedSnapshot, liveSnapshot)
    : null;
  const exportBlock = dataBlock ?? paymentsUnavailableBlock
    ?? (closed && !storedSnapshot
      ? 'O retrato gravado deste fechamento não pôde ser lido. Reabra e feche o mês de novo para exportar valores conferidos.'
      : null);

  const handleClose = () => {
    if (saving || closeBlock) return;
    const context = contextRef.current;
    setSaving(true);
    setErrorNotice(null);
    void closeMonth(barbershopId, selectedMonth, { ...liveSnapshot }, financialTimezone)
      .then((result) => {
        if (contextRef.current !== context) return;
        setSource(result.source);
        setClosings((current) => [
          result.closing,
          ...current.filter((entry) => entry.periodMonth !== selectedMonth)
        ]);
        setConfirmingClose(false);
        const stored = parseStoredMonthClosingSnapshot(result.closing.totals, selectedMonth);
        setNotice(`Mês de ${periodLabel} fechado com saldo de ${formatCurrency(stored?.totals.balance ?? liveSnapshot.totals.balance)}.`);
      })
      .catch((error: unknown) => {
        setErrorNotice(error instanceof Error
          ? error.message
          : 'Não foi possível fechar o mês agora. Confira a conexão e tente de novo.');
      })
      .finally(() => setSaving(false));
  };

  const handleReopen = () => {
    if (saving) return;
    const context = contextRef.current;
    setSaving(true);
    setErrorNotice(null);
    void reopenMonth(barbershopId, selectedMonth)
      .then((result) => {
        if (contextRef.current !== context) return;
        setSource(result.source);
        setClosings((current) => current.map((entry) => (
          entry.periodMonth === selectedMonth ? result.closing : entry
        )));
        setNotice(`Mês de ${periodLabel} reaberto. A reabertura fica registrada.`);
      })
      .catch((error: unknown) => {
        setErrorNotice(error instanceof Error
          ? error.message
          : 'Não foi possível reabrir o mês agora. Confira a conexão e tente de novo.');
      })
      .finally(() => setSaving(false));
  };

  return (
    <Surface className="grid gap-4 p-4" aria-labelledby="owner-month-closing-title">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="owner-month-closing-title" className="text-lg font-bold text-foreground">
          Fechamento de {periodLabel}
        </h3>
        <Badge tone={closed ? 'success' : 'warning'}>{closed ? 'Mês fechado' : 'Mês aberto'}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        Saldo do mês: <strong className="text-foreground">{formatCurrency(snapshot.totals.balance)}</strong>
        {' '}(comissão de {formatCurrency(snapshot.totals.commission)} menos vales de {formatCurrency(snapshot.totals.vales)}).
        {closed && closing
          ? ` Fechado em ${formatFinancialDateTime(Date.parse(closing.closedAt), financialTimezone)} com o retrato dos valores: pago de ${formatCurrency(snapshot.totals.paid)} e pendente de ${formatCurrency(snapshot.totals.pending)} no fechamento.`
          : ' Fechar grava o retrato dos valores por profissional para conferência.'}
      </p>
      <p className="text-sm text-muted-foreground">
        {valesStatus === 'loading'
          ? 'Carregando vales do período…'
          : valesAvailable
            ? 'Os vales registrados no mês são descontados deste saldo. '
            : 'Saldo sem desconto de vales: adiantamentos ainda não foram ativados neste ambiente, portanto este saldo não os desconta. '}
        Fechar o mês registra a conferência dos valores; o pagamento
        efetivo é registrado separadamente, no painel de pagamento abaixo.
      </p>

      {source === 'local' && (
        <InlineNotice tone="info">
          O fechamento está salvo só neste aparelho, no modo local sem banco.
          Ele não vale para o restante da equipe.
        </InlineNotice>
      )}
      {closeBlock && !closed && <InlineNotice tone="info">{closeBlock}</InlineNotice>}
      {currentMonth && !closed && !closeBlock && (
        <InlineNotice tone="info">
          Este é o mês corrente: fechar agora trava novos atendimentos, vales e
          pagamentos do mês até a reabertura registrada.
        </InlineNotice>
      )}
      {closed && exportBlock && <InlineNotice tone="info">{exportBlock}</InlineNotice>}
      {divergence && storedSnapshot && (
        <InlineNotice tone="info">
          Os valores atuais deste mês divergem do retrato gravado no
          fechamento{divergence.fields.length > 0
            ? ` (${divergence.fields.join(', ')})`
            : ' (valores por profissional)'}: saldo atual de{' '}
          {formatCurrency(liveSnapshot.totals.balance)} e saldo no retrato
          de {formatCurrency(storedSnapshot.totals.balance)}. A tela e o
          CSV continuam mostrando o retrato gravado, sem alteração. Para
          atualizar os valores conferidos, reabra o mês e feche de novo.
        </InlineNotice>
      )}
      {notice && <InlineNotice tone="success">{notice}</InlineNotice>}
      {errorNotice && <InlineNotice tone="error">{errorNotice}</InlineNotice>}

      <div className="flex flex-wrap gap-2">
        {!closed && !confirmingClose && (
          <Button type="button" onClick={() => setConfirmingClose(true)} disabled={saving || Boolean(closeBlock)}>
            <Lock size={16} aria-hidden="true" /> Fechar mês
          </Button>
        )}
        {!closed && confirmingClose && (
          <>
            <Button type="button" onClick={handleClose} disabled={saving || Boolean(closeBlock)}>
              <Lock size={16} aria-hidden="true" /> {saving ? 'Fechando…' : 'Confirmar fechamento'}
            </Button>
            <Button variant="ghost" type="button" onClick={() => setConfirmingClose(false)} disabled={saving}>
              Voltar
            </Button>
          </>
        )}
        {closed && (
          <Button variant="secondary" type="button" onClick={handleReopen} disabled={saving || closingsLoading}>
            <LockOpen size={16} aria-hidden="true" /> {saving ? 'Reabrindo…' : 'Reabrir mês'}
          </Button>
        )}
        <Button
          variant="secondary"
          type="button"
          disabled={Boolean(exportBlock)}
          onClick={() => downloadMonthClosingCsv(snapshot, periodLabel, {
            valesAvailable,
            financialTimezone,
            livePaidPending: closed && storedSnapshot
              ? { paid: liveSnapshot.totals.paid, pending: liveSnapshot.totals.pending }
              : undefined
          })}
        >
          <Download size={16} aria-hidden="true" /> Exportar fechamento CSV
        </Button>
      </div>

      {closed && storedSnapshot && storedSnapshot.rows.length > 0 && (
        <div>
          <h4 className="text-sm font-bold text-foreground">Retrato gravado no fechamento</h4>
          <p className="mt-1 text-sm text-muted-foreground">
            Pago atual de {formatCurrency(liveSnapshot.totals.paid)} e pendente atual de{' '}
            {formatCurrency(liveSnapshot.totals.pending)}: pagamento lançado depois do
            fechamento aparece aqui e no histórico, sem reescrever o retrato gravado.
          </p>
          <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
            {storedSnapshot.rows.map((row, index) => (
              <li key={`${row.professional}-${index}`}>
                {row.professional} · saldo {formatCurrency(row.balance)}
                {' · '}pago {formatCurrency(row.paid)}
                {' · '}pendente {formatCurrency(row.pending)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {onRegisterPayment && onReversePayment && (
        <OwnerCommissionPayments
          rows={summary.rows}
          payments={payments}
          status={paymentsStatus}
          periodMonth={selectedMonth}
          periodLabel={periodLabel}
          financialTimezone={financialTimezone}
          onRegister={onRegisterPayment}
          onReverse={onReversePayment}
        />
      )}

      {snapshot.valesHistory.length > 0 && (
        <div>
          <h4 className="text-sm font-bold text-foreground">Histórico de vales do mês</h4>
          <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
            {snapshot.valesHistory.map((vale, index) => (
              <li key={`${vale.timestamp}-${index}`}>
                {formatFinancialDate(vale.timestamp, financialTimezone)}
                {' · '}{vale.barberName}{' · '}{formatCurrency(vale.value)}
                {vale.description ? ` · ${vale.description}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {history.length > 0 && (
        <div>
          <h4 className="text-sm font-bold text-foreground">Histórico de fechamentos</h4>
          <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
            {history.map((entry) => (
              <li key={entry.periodMonth} className="flex flex-wrap items-center gap-2">
                <span>{entry.periodMonth}</span>
                <Badge tone={entry.status === 'closed-paid' ? 'success' : 'warning'}>
                  {entry.status === 'closed-paid'
                    ? 'Fechado — pago'
                    : entry.status === 'closed-partial'
                      ? 'Fechado — parcialmente pago'
                      : entry.status === 'closed-awaiting'
                        ? 'Fechado — aguardando pagamento'
                        : 'Aberto'}
                </Badge>
                <span>
                  saldo de {formatCurrency(entry.balance)}
                  {' · '}pago {formatCurrency(entry.paid)}
                  {' · '}pendente {formatCurrency(entry.pending)}
                </span>
                {onSelectMonth && entry.periodMonth !== selectedMonth && (
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={() => onSelectMonth(entry.periodMonth)}
                  >
                    {entry.status === 'open' ? 'Abrir para fechar' : 'Abrir mês'}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Surface>
  );
};
