import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HandCoins, Undo2 } from 'lucide-react';
import type { CommissionPayment, CommissionPaymentMethod } from '../types';
import { formatCurrency } from '../utils';
import type { CommissionRow } from '../utils/commissions';
import {
  COMMISSION_PAYMENT_METHOD_LABELS,
  parseBrazilianAmount,
  summarizeCommissionPayments
} from '../utils/commissionPayments';
import {
  financialTimestampForDate,
  financialToday,
  formatFinancialDate
} from '../utils/financialTimezone';
import type { CreateCommissionPaymentInput } from '../services/commissionPaymentRepository';
import type { CommissionPaymentsStatus } from '../hooks/useCommissionPayments';
import { Badge, Button, InlineNotice, Input, Select } from './ui';

interface OwnerCommissionPaymentsProps {
  rows: CommissionRow[];
  payments: CommissionPayment[];
  status: CommissionPaymentsStatus;
  periodMonth: string;
  periodLabel: string;
  financialTimezone?: string;
  onRegister: (
    input: Omit<CreateCommissionPaymentInput, 'idempotencyKey'>
  ) => Promise<CommissionPayment>;
  onReverse: (paymentId: string, reason?: string) => Promise<CommissionPayment>;
}

const parseAmount = parseBrazilianAmount;

/**
 * Pagamento efetivo de comissão do período, separado do fechamento de
 * conferência: por profissional, comissão calculada, vales descontados,
 * saldo, pago e pendente; registro com valor, data, forma e observação;
 * estorno com confirmação, sem apagar o histórico.
 */
export const OwnerCommissionPayments: React.FC<OwnerCommissionPaymentsProps> = ({
  rows,
  payments,
  status,
  periodMonth,
  periodLabel,
  financialTimezone,
  onRegister,
  onReverse
}) => {
  const summaries = useMemo(
    () => summarizeCommissionPayments(rows, payments),
    [rows, payments]
  );
  const payableRows = rows.filter((row) => (
    row.id.startsWith('id:') && (summaries.get(row.id)?.pending ?? 0) > 0
  ));
  // Pagamento sem linha de comissão no mês aparece na lista e nos totais.
  const displayRows = [
    ...rows,
    ...Array.from(summaries.values())
      .filter((entry) => !rows.some((row) => row.id === entry.rowId))
      .map((entry) => ({
        id: entry.rowId, period: periodMonth, professional: entry.professional,
        services: 0, base: 0, effectiveRate: null, commission: 0, vales: 0, balance: 0
      }))
  ];

  const [selectedRowId, setSelectedRowId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<CommissionPaymentMethod>('pix');
  const [paidDate, setPaidDate] = useState(() => financialToday(financialTimezone));
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reversingId, setReversingId] = useState<string | null>(null);

  const selectedRow = payableRows.find((row) => row.id === selectedRowId) ?? payableRows[0];
  const selectedPending = selectedRow ? summaries.get(selectedRow.id)?.pending ?? 0 : 0;

  const suggestedRef = useRef('');
  useEffect(() => {
    setConfirming(false);
    setError(null);
    setNotice(null);
    setReversingId(null);
    setPaidDate(financialToday(financialTimezone));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodMonth]);

  useEffect(() => {
    if (!selectedRow) return;
    const suggested = selectedPending.toFixed(2).replace('.', ',');
    // O sugerido acompanha profissional, mês e pendente (inclusive
    // depois de pagamento parcial), sem apagar valor digitado à mão.
    setAmount((current) => (
      current === '' || current === suggestedRef.current ? suggested : current
    ));
    suggestedRef.current = suggested;
  }, [selectedRow?.id, periodMonth, selectedPending]);

  const handleRegister = () => {
    if (!selectedRow || submitting) return;
    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError('Informe um valor de pagamento maior que zero.');
      return;
    }
    if (value > selectedPending + 0.005) {
      setError(`O valor passa do pendente de ${formatCurrency(selectedPending)} deste período.`);
      return;
    }
    if (!paidDate) {
      setError('Informe a data do pagamento.');
      return;
    }
    setSubmitting(true);
    setError(null);
    void onRegister({
      barberId: selectedRow.id.slice(3),
      periodMonth,
      amountPaid: Math.round(value * 100) / 100,
      paymentMethod: method,
      paidAt: new Date(financialTimestampForDate(paidDate, { hours: 12 }, financialTimezone)).toISOString(),
      note: note.trim() || undefined,
      commissionAmount: selectedRow.commission,
      advancesAmount: selectedRow.vales,
      balanceAmount: selectedRow.balance
    }).then((payment) => {
      setConfirming(false);
      setNote('');
      setNotice(
        `Pagamento de ${formatCurrency(payment.amountPaid)} para ${payment.barberName} `
        + `registrado em ${formatFinancialDate(Date.parse(payment.paidAt), financialTimezone)} via ${COMMISSION_PAYMENT_METHOD_LABELS[payment.paymentMethod]}.`
      );
    }).catch((caught: unknown) => {
      setConfirming(false);
      setError(caught instanceof Error ? caught.message : 'Não foi possível confirmar se o pagamento foi gravado. Confira o histórico do período antes de tentar novamente.');
    }).finally(() => setSubmitting(false));
  };

  const handleReverse = (payment: CommissionPayment) => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    void onReverse(payment.id).then(() => {
      setReversingId(null);
      setNotice(`Pagamento de ${formatCurrency(payment.amountPaid)} para ${payment.barberName} estornado. O registro permanece no histórico.`);
    }).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : 'Não foi possível confirmar o estorno. Confira o histórico do período antes de tentar novamente.');
    }).finally(() => setSubmitting(false));
  };

  return (
    <div className="grid gap-4" aria-labelledby="owner-commission-payments-title">
      <div>
        <h4 id="owner-commission-payments-title" className="text-base font-bold text-foreground">
          Pagamento de comissão de {periodLabel}
        </h4>
        <p className="mt-1 text-sm text-muted-foreground">
          Fechar o mês confere os valores; aqui fica registrado o pagamento em si,
          com valor, data, forma e responsável. Pagamento parcial é permitido e a
          soma nunca passa do saldo do período.
        </p>
      </div>

      {status === 'loading' && (
        <InlineNotice tone="info">Carregando pagamentos registrados…</InlineNotice>
      )}
      {status === 'unavailable' && (
        <InlineNotice tone="info">
          O registro de pagamento de comissão ainda não foi ativado neste ambiente.
          Os valores abaixo são calculados e conferidos, mas nenhum pagamento pode
          ser lançado até a ativação.
        </InlineNotice>
      )}
      {error && <InlineNotice tone="error">{error}</InlineNotice>}
      {notice && <InlineNotice tone="success">{notice}</InlineNotice>}

      {displayRows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum profissional com comissão neste período.
        </p>
      ) : (
        <ul className="grid gap-2">
          {displayRows.map((row) => {
            const summary = summaries.get(row.id);
            const paid = summary?.paid ?? 0;
            const pending = summary?.pending ?? Math.max(row.balance, 0);
            return (
              <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <strong className="text-foreground">{row.professional}</strong>
                <span className="text-muted-foreground">
                  comissão {formatCurrency(row.commission)}
                  {row.vales > 0 ? ` · vales - ${formatCurrency(row.vales)}` : ''}
                  {' · '}saldo {formatCurrency(row.balance)}
                  {' · '}pago {formatCurrency(paid)}
                  {' · '}pendente {formatCurrency(pending)}
                </span>
                {status === 'remote' && summary?.status === 'paid' && (
                  <Badge tone="success">Pago</Badge>
                )}
                {status === 'remote' && summary?.status === 'partial' && (
                  <Badge tone="warning">Parcialmente pago</Badge>
                )}
                {status === 'remote' && summary?.status === 'unpaid' && row.balance > 0 && (
                  <Badge tone="warning">Pendente</Badge>
                )}
                {(summary?.overpaid ?? 0) > 0 && (
                  <Badge tone="warning">
                    Pago acima do saldo atual em {formatCurrency(summary?.overpaid ?? 0)}
                  </Badge>
                )}
                {!row.id.startsWith('id:') && (
                  <span className="text-muted-foreground">
                    Sem vínculo de profissional: vincule os atendimentos para registrar pagamento.
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {status === 'remote' && payableRows.length > 0 && selectedRow && (
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Profissional"
              value={selectedRow.id}
              onChange={(event) => setSelectedRowId(event.target.value)}
            >
              {payableRows.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.professional} — pendente {formatCurrency(summaries.get(row.id)?.pending ?? 0)}
                </option>
              ))}
            </Select>
            <Input
              label="Valor pago (R$)"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
            <Select
              label="Forma de pagamento"
              value={method}
              onChange={(event) => setMethod(event.target.value as CommissionPaymentMethod)}
            >
              {Object.entries(COMMISSION_PAYMENT_METHOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
            <Input
              label="Data do pagamento"
              type="date"
              value={paidDate}
              onChange={(event) => setPaidDate(event.target.value)}
            />
            <Input
              label="Observação (opcional)"
              maxLength={200}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {!confirming && (
              <Button type="button" disabled={submitting} onClick={() => setConfirming(true)}>
                <HandCoins size={16} aria-hidden="true" /> Registrar pagamento
              </Button>
            )}
            {confirming && (
              <>
                <Button type="button" disabled={submitting} onClick={handleRegister}>
                  <HandCoins size={16} aria-hidden="true" />
                  {submitting ? 'Registrando…' : `Confirmar pagamento de ${formatCurrency(parseAmount(amount) || 0)}`}
                </Button>
                <Button variant="ghost" type="button" disabled={submitting} onClick={() => setConfirming(false)}>
                  Voltar
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {payments.length > 0 && (
        <div>
          <h5 className="text-sm font-bold text-foreground">Histórico de pagamentos do período</h5>
          <ul className="mt-2 grid gap-2 text-sm text-muted-foreground">
            {payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  {formatFinancialDate(Date.parse(payment.paidAt), financialTimezone)} · {payment.barberName} · {formatCurrency(payment.amountPaid)}
                  {' · '}{COMMISSION_PAYMENT_METHOD_LABELS[payment.paymentMethod]}
                  {payment.note ? ` · ${payment.note}` : ''}
                </span>
                {payment.status === 'reversed' ? (
                  <>
                    <Badge tone="warning">Estornado</Badge>
                    {payment.reversalReason ? <span>Motivo: {payment.reversalReason}</span> : null}
                    {payment.reversedAt ? <span>em {formatFinancialDate(Date.parse(payment.reversedAt), financialTimezone)}</span> : null}
                  </>
                ) : reversingId === payment.id ? (
                  <>
                    <Button variant="secondary" type="button" disabled={submitting} onClick={() => handleReverse(payment)}>
                      Confirmar estorno
                    </Button>
                    <Button variant="ghost" type="button" disabled={submitting} onClick={() => setReversingId(null)}>
                      Voltar
                    </Button>
                  </>
                ) : (
                  <Button variant="ghost" type="button" disabled={submitting} onClick={() => setReversingId(payment.id)}>
                    <Undo2 size={14} aria-hidden="true" /> Estornar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
