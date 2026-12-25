import React, { useMemo, useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import type { Client, Vale } from '../types';
import { formatCurrency } from '../utils';
import { formatCalendarDate } from '../utils/financialTimezone';
import { buildCommissionsSummary, downloadCommissionsCsv } from '../utils/commissions';
import { summarizeCommissionPayments } from '../utils/commissionPayments';
import { useCommissionPayments } from '../hooks/useCommissionPayments';
import { Button, EmptyState, Input, Select, Surface, Table } from './ui';
import { OwnerMonthClosing } from './OwnerMonthClosing';

interface OwnerCommissionsProps {
  clients: Client[];
  vales: Vale[];
  valesAvailable?: boolean;
  commissionRate: number;
  selectedMonth: string;
  onMonthChange: (month: string) => void;
  financialTimezone?: string;
  barbershopId?: string;
  onBack: () => void;
}

const formatRate = (rate: number | null): string => (
  rate === null ? '—' : `${rate.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
);

/**
 * Comissões: seção dentro de Relatórios, sem rota nova, com tabela por
 * profissional a partir dos dados já no cliente. Percentual exibido é o
 * efetivo do período. Vales registrados são descontados do saldo; sem a
 * ativação no ambiente, a tela sinaliza que o saldo não desconta
 * adiantamentos. Pago e pendente vêm do registro de pagamento efetivo,
 * separado do fechamento de conferência.
 */
export const OwnerCommissions: React.FC<OwnerCommissionsProps> = ({
  clients,
  vales,
  valesAvailable = false,
  commissionRate,
  selectedMonth,
  onMonthChange,
  financialTimezone,
  barbershopId,
  onBack
}) => {
  const [professionalFilter, setProfessionalFilter] = useState('TODOS');
  const summary = useMemo(
    () => buildCommissionsSummary(clients, vales, commissionRate, selectedMonth, financialTimezone),
    [clients, vales, commissionRate, selectedMonth, financialTimezone]
  );
  const commissionPayments = useCommissionPayments(barbershopId, selectedMonth);
  const paymentSummaries = useMemo(
    () => summarizeCommissionPayments(summary.rows, commissionPayments.payments),
    [summary.rows, commissionPayments.payments]
  );
  const visibleRows = professionalFilter === 'TODOS'
    ? summary.rows
    : summary.rows.filter((row) => row.id === professionalFilter);
  const visibleTotals = professionalFilter === 'TODOS'
    ? summary.totals
    : visibleRows.reduce(
      (acc, row) => ({
        services: acc.services + row.services,
        base: acc.base + row.base,
        commission: acc.commission + row.commission,
        vales: acc.vales + row.vales,
        balance: acc.balance + row.balance,
        effectiveRate: null as number | null
      }),
      { services: 0, base: 0, commission: 0, vales: 0, balance: 0, effectiveRate: null as number | null }
    );
  if (visibleTotals.effectiveRate === null && visibleTotals.base > 0) {
    visibleTotals.effectiveRate = (visibleTotals.commission / visibleTotals.base) * 100;
  }

  const periodLabel = useMemo(() => {
    const [year, month] = selectedMonth.split('-').map(Number);
    if (!year || !month) return selectedMonth;
    return formatCalendarDate(`${selectedMonth}-01`, { month: 'long', year: 'numeric' });
  }, [selectedMonth]);

  return (
    <section className="ui-commissions" aria-labelledby="owner-commissions-title">
      <div className="ui-commissions-heading">
        <Button variant="secondary" type="button" onClick={onBack} aria-label="Voltar para a agenda">
          <ArrowLeft size={20} aria-hidden="true" />
        </Button>
        <div>
          <h2 id="owner-commissions-title">Comissões por profissional</h2>
          <p>Período analisado: {periodLabel}. Valores calculados dos atendimentos registrados; pago e pendente vêm do registro de pagamento de comissão. {valesAvailable
            ? 'Os vales registrados são descontados do saldo de cada profissional.'
            : 'Saldo sem desconto de vales: adiantamentos ainda não foram ativados neste ambiente.'}</p>
        </div>
      </div>

      <Surface className="ui-commissions-filters">
        <Input
          label="Período"
          type="month"
          value={selectedMonth}
          onChange={(event) => onMonthChange(event.target.value)}
        />
        <Select
          label="Profissional"
          value={professionalFilter}
          onChange={(event) => setProfessionalFilter(event.target.value)}
        >
          <option value="TODOS">Todos os profissionais</option>
          {summary.rows.map((row) => (
            <option key={row.id} value={row.id}>{row.professional}</option>
          ))}
        </Select>
        <Button
          variant="secondary"
          type="button"
          disabled={visibleRows.length === 0}
          onClick={() => downloadCommissionsCsv(
            { rows: visibleRows, totals: visibleTotals },
            selectedMonth,
            periodLabel,
            commissionPayments.payments
          )}
        >
          <Download size={17} aria-hidden="true" /> Exportar CSV
        </Button>
      </Surface>

      {visibleRows.length === 0 ? (
        <Surface>
          <EmptyState
            title="Nenhuma comissão neste período."
            description="Quando houver atendimentos concluídos no mês, a comissão calculada por profissional aparece aqui."
          />
        </Surface>
      ) : (
        <Surface className="ui-commissions-table-card">
          <Table label={`Comissões de ${periodLabel}`}>
            <thead>
              <tr>
                <th scope="col">Período</th>
                <th scope="col">Profissional</th>
                <th scope="col" className="ui-table-number">Atendimentos</th>
                <th scope="col" className="ui-table-number">Base</th>
                <th scope="col" className="ui-table-number">Percentual efetivo</th>
                <th scope="col" className="ui-table-number">Comissão calculada</th>
                <th scope="col" className="ui-table-number">Vales</th>
                <th scope="col" className="ui-table-number">Saldo</th>
                <th scope="col" className="ui-table-number">Pago</th>
                <th scope="col" className="ui-table-number">Pendente</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr key={row.id}>
                  <td>{periodLabel}</td>
                  <th scope="row">{row.professional}</th>
                  <td className="ui-table-number">{row.services}</td>
                  <td className="ui-table-number">{formatCurrency(row.base)}</td>
                  <td className="ui-table-number">{formatRate(row.effectiveRate)}</td>
                  <td className="ui-table-number">{formatCurrency(row.commission)}</td>
                  <td className="ui-table-number">{row.vales > 0 ? `- ${formatCurrency(row.vales)}` : '—'}</td>
                  <td className="ui-table-number ui-table-strong">{formatCurrency(row.balance)}</td>
                  <td className="ui-table-number">{formatCurrency(paymentSummaries.get(row.id)?.paid ?? 0)}</td>
                  <td className="ui-table-number">{formatCurrency(paymentSummaries.get(row.id)?.pending ?? Math.max(row.balance, 0))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{periodLabel}</td>
                <th scope="row">Total</th>
                <td className="ui-table-number">{visibleTotals.services}</td>
                <td className="ui-table-number">{formatCurrency(visibleTotals.base)}</td>
                <td className="ui-table-number">{formatRate(visibleTotals.effectiveRate)}</td>
                <td className="ui-table-number">{formatCurrency(visibleTotals.commission)}</td>
                <td className="ui-table-number">{visibleTotals.vales > 0 ? `- ${formatCurrency(visibleTotals.vales)}` : '—'}</td>
                <td className="ui-table-number ui-table-strong">{formatCurrency(visibleTotals.balance)}</td>
              </tr>
            </tfoot>
          </Table>
        </Surface>
      )}

      {barbershopId && (
        <div className="mt-4">
          <OwnerMonthClosing
            barbershopId={barbershopId}
            clients={clients}
            vales={vales}
            valesAvailable={valesAvailable}
            commissionRate={commissionRate}
            selectedMonth={selectedMonth}
            periodLabel={periodLabel}
            summary={summary}
            financialTimezone={financialTimezone}
            payments={commissionPayments.payments}
            paymentsStatus={commissionPayments.status}
            onRegisterPayment={commissionPayments.register}
            onReversePayment={commissionPayments.reverse}
            onSelectMonth={onMonthChange}
          />
        </div>
      )}
    </section>
  );
};
