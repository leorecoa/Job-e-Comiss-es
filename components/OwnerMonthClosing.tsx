import React, { useEffect, useMemo, useState } from 'react';
import { Download, Lock, LockOpen } from 'lucide-react';
import type { Client, CommissionPayment, Vale } from '../types';
import { formatCurrency } from '../utils';
import type { CommissionsSummary } from '../utils/commissions';
import {
  buildCommissionHistory,
  buildMonthClosingSnapshot,
  downloadMonthClosingCsv,
  findMonthClosing,
  isMonthClosed
} from '../utils/monthlyClosing';
import {
  closeMonth,
  listMonthClosings,
  reopenMonth,
  type AutomationSource,
  type MonthClosing
} from '../services/automationRepository';
import { Badge, Button, InlineNotice, Surface } from './ui';
import { OwnerCommissionPayments } from './OwnerCommissionPayments';
import type { CreateCommissionPaymentInput } from '../services/commissionPaymentRepository';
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
  onRegisterPayment?: (
    input: Omit<CreateCommissionPaymentInput, 'idempotencyKey'>
  ) => Promise<CommissionPayment>;
  onReversePayment?: (paymentId: string, reason?: string) => Promise<CommissionPayment>;
}

const formatDateTime = (iso: string): string => new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short'
}).format(new Date(iso));

/**
 * Fechamento mensal: grava o retrato dos valores por profissional para
 * conferência e exporta em CSV. Fechar o mês não registra pagamento de
 * comissão; o pagamento efetivo é registrado no painel próprio, abaixo,
 * separado da conferência. Reabrir é possível e fica registrado (no
 * banco, na auditoria).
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
  onRegisterPayment,
  onReversePayment
}) => {
  const [closings, setClosings] = useState<MonthClosing[]>([]);
  const [source, setSource] = useState<AutomationSource>('local');
  const [confirmingClose, setConfirmingClose] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listMonthClosings(barbershopId).then((result) => {
      if (cancelled) return;
      setClosings(result.closings);
      setSource(result.source);
    });
    return () => { cancelled = true; };
  }, [barbershopId]);

  const snapshot = useMemo(
    () => buildMonthClosingSnapshot(summary, vales, selectedMonth, financialTimezone, payments),
    [summary, vales, selectedMonth, financialTimezone, payments]
  );
  const history = useMemo(
    () => buildCommissionHistory(clients, vales, commissionRate, closings, financialTimezone),
    [clients, vales, commissionRate, closings, financialTimezone]
  );
  const closing = findMonthClosing(closings, selectedMonth);
  const closed = isMonthClosed(closings, selectedMonth);

  const handleClose = () => {
    void closeMonth(barbershopId, selectedMonth, { ...snapshot }).then((result) => {
      setSource(result.source);
      setClosings((current) => [
        result.closing,
        ...current.filter((entry) => entry.periodMonth !== selectedMonth)
      ]);
      setConfirmingClose(false);
      setNotice(`Mês de ${periodLabel} fechado com saldo de ${formatCurrency(snapshot.totals.balance)}.`);
    });
  };

  const handleReopen = () => {
    void reopenMonth(barbershopId, selectedMonth).then((savedSource) => {
      setSource(savedSource);
      setClosings((current) => current.map((entry) => (
        entry.periodMonth === selectedMonth
          ? { ...entry, reopenedAt: new Date().toISOString() }
          : entry
      )));
      setNotice(`Mês de ${periodLabel} reaberto. A reabertura fica registrada.`);
    });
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
          ? ` Fechado em ${formatDateTime(closing.closedAt)} com o retrato dos valores.`
          : ' Fechar grava o retrato dos valores por profissional para conferência.'}
      </p>
      <p className="text-sm text-muted-foreground">
        {valesAvailable
          ? 'Os vales registrados no mês são descontados deste saldo. '
          : 'Saldo sem desconto de vales: adiantamentos ainda não foram ativados neste ambiente, portanto este saldo não os desconta. '}
        Fechar o mês registra a conferência dos valores; o pagamento
        efetivo é registrado separadamente, no painel de pagamento abaixo.
      </p>

      {source === 'local' && (
        <InlineNotice tone="info">
          O fechamento está salvo só neste aparelho e ainda não foi confirmado no servidor.
          Ele não vale para o restante da equipe até ser gravado no banco.
        </InlineNotice>
      )}
      {notice && <InlineNotice tone="success">{notice}</InlineNotice>}

      <div className="flex flex-wrap gap-2">
        {!closed && !confirmingClose && (
          <Button type="button" onClick={() => setConfirmingClose(true)} disabled={summary.rows.length === 0}>
            <Lock size={16} aria-hidden="true" /> Fechar mês
          </Button>
        )}
        {!closed && confirmingClose && (
          <>
            <Button type="button" onClick={handleClose}>
              <Lock size={16} aria-hidden="true" /> Confirmar fechamento
            </Button>
            <Button variant="ghost" type="button" onClick={() => setConfirmingClose(false)}>
              Voltar
            </Button>
          </>
        )}
        {closed && (
          <Button variant="secondary" type="button" onClick={handleReopen}>
            <LockOpen size={16} aria-hidden="true" /> Reabrir mês
          </Button>
        )}
        <Button
          variant="secondary"
          type="button"
          disabled={summary.rows.length === 0}
          onClick={() => downloadMonthClosingCsv(snapshot, periodLabel, { valesAvailable })}
        >
          <Download size={16} aria-hidden="true" /> Exportar fechamento CSV
        </Button>
      </div>

      {onRegisterPayment && onReversePayment && (
        <OwnerCommissionPayments
          rows={summary.rows}
          payments={payments}
          status={paymentsStatus}
          periodMonth={selectedMonth}
          periodLabel={periodLabel}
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
                {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(vale.timestamp))}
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
                <Badge tone={entry.status === 'paid' ? 'success' : 'warning'}>
                  {entry.status === 'paid' ? 'Fechado — aguardando pagamento' : 'Aberto'}
                </Badge>
                <span>saldo de {formatCurrency(entry.balance)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Surface>
  );
};
