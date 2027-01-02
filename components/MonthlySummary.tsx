
import React, { useMemo } from 'react';
import { Client, Vale, AppSettings } from '../types';
import { formatCurrency, calculateClientCommission, getFinancialBarberKey } from '../utils';
import { StatsCard } from './StatsCard';
import { financialDateKey, financialMonthKey, formatCalendarDate } from '../utils/financialTimezone';
import { DashboardCharts } from './DashboardCharts';
import { EmptyState, InlineNotice, Table } from './ui';
import {
  useFinancialDataStatus,
  type FinancialClientsStatus,
  type FinancialValesStatus
} from '../utils/financialDataStatus';
import { ArrowLeft, DollarSign, TrendingUp, Calendar, MinusCircle, Users } from 'lucide-react';

interface MonthlySummaryProps {
  clients: Client[];
  vales: Vale[];
  valesAvailable?: boolean;
  settings: AppSettings;
  onBack: () => void;
  selectedMonth: string; // YYYY-MM
  onMonthChange: (month: string) => void;
  financialTimezone?: string;
  clientsStatus?: FinancialClientsStatus;
  valesStatus?: FinancialValesStatus;
}

export const MonthlySummary: React.FC<MonthlySummaryProps> = ({
  clients,
  vales,
  valesAvailable = false,
  settings,
  onBack,
  selectedMonth,
  onMonthChange,
  financialTimezone,
  clientsStatus: clientsStatusProp,
  valesStatus: valesStatusProp
}) => {
  const dataStatus = useFinancialDataStatus();
  const clientsStatus = clientsStatusProp ?? dataStatus.clients;
  const valesStatus = valesStatusProp ?? dataStatus.vales;
  const loading = clientsStatus === 'loading' || valesStatus === 'loading';
  
  // Filtra e calcula dados baseados no mês selecionado
  const monthlyData = useMemo(() => {

    // Filtrar itens do mês
    const filteredClients = clients.filter(c => {
      return financialMonthKey(c.timestamp, financialTimezone) === selectedMonth;
    });

    const filteredVales = vales.filter(v => {
      return financialMonthKey(v.timestamp, financialTimezone) === selectedMonth;
    });

    // Função auxiliar usando a lógica centralizada
    const getCommission = (c: Client) => {
        return calculateClientCommission(c, settings.commissionRate);
    };

    // Totais Gerais
    const totalSales = filteredClients.reduce((acc, c) => acc + c.totalValue, 0);
    const totalCommission = filteredClients.reduce((acc, c) => acc + getCommission(c), 0);
    const totalVales = filteredVales.reduce((acc, v) => acc + v.value, 0);
    const netCommission = totalCommission - totalVales;
    const estimatedShopNet = totalSales - totalCommission;
    const averageTicket = filteredClients.length > 0 ? totalSales / filteredClients.length : 0;

    // Agrupar por dia
    const daysMap: Record<string, { sales: number; commission: number; vales: number; count: number }> = {};
    // Agrupar por barbeiro.
    const barbersMap: Record<string, { name: string; sales: number; commission: number; vales: number; count: number }> = {};

    // Processar Clientes
    filteredClients.forEach(c => {
      const comm = getCommission(c);
      
      // Por dia
      const dayKey = financialDateKey(c.timestamp, financialTimezone);
      if (!daysMap[dayKey]) daysMap[dayKey] = { sales: 0, commission: 0, vales: 0, count: 0 };
      daysMap[dayKey].sales += c.totalValue;
      daysMap[dayKey].commission += comm;
      daysMap[dayKey].count += 1;

      // Por Barbeiro
      const barberName = c.barberName || 'Desconhecido';
      const barberKey = getFinancialBarberKey(c);
      if (!barbersMap[barberKey]) barbersMap[barberKey] = { name: barberName, sales: 0, commission: 0, vales: 0, count: 0 };
      barbersMap[barberKey].sales += c.totalValue;
      barbersMap[barberKey].commission += comm;
      barbersMap[barberKey].count += 1;
    });

    // Processar Vales
    filteredVales.forEach(v => {
      // Por dia
      const dayKey = financialDateKey(v.timestamp, financialTimezone);
      if (!daysMap[dayKey]) daysMap[dayKey] = { sales: 0, commission: 0, vales: 0, count: 0 };
      daysMap[dayKey].vales += v.value;

      // Por Barbeiro
      const barberName = v.barberName || 'Desconhecido';
      const barberKey = getFinancialBarberKey(v);
      if (!barbersMap[barberKey]) barbersMap[barberKey] = { name: barberName, sales: 0, commission: 0, vales: 0, count: 0 };
      barbersMap[barberKey].vales += v.value;
    });

    // Converter para array e ordenar (Dias)
    const dailyBreakdown = Object.entries(daysMap)
      .map(([date, data]) => ({ date, ...data }))
      .sort((a, b) => b.date.localeCompare(a.date));

    // Converter para array (Barbeiros)
    const teamBreakdown = Object.entries(barbersMap)
      .map(([id, data]) => ({ id, ...data }))
      .sort((a, b) => b.sales - a.sales); // Quem vendeu mais primeiro

    return {
      filteredClients, // Exposing filtered list for Charts
      totalSales,
      totalCommission,
      totalVales,
      netCommission,
      estimatedShopNet,
      averageTicket,
      totalClients: filteredClients.length,
      dailyBreakdown,
      teamBreakdown
    };
  }, [clients, vales, selectedMonth, settings.commissionRate, financialTimezone]);

  const selectedMonthLabel = useMemo(() => {
    const [year, month] = selectedMonth.split('-').map(Number);

    if (!year || !month) return selectedMonth;

    return formatCalendarDate(`${selectedMonth}-01`, {
      month: 'long',
      year: 'numeric'
    });
  }, [selectedMonth]);

  return (
    <div className="animate-slide-in space-y-6 pb-12">
      {/* Header do Relatório */}
      <div className="ui-owner-card-solid sticky top-[72px] z-30 flex flex-col items-center justify-between gap-4 p-4 md:flex-row">
        <div className="flex items-center gap-4 w-full md:w-auto">
          <button 
            onClick={onBack}
            className="ui-button ui-button-secondary"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="font-display text-xl font-bold text-foreground">Resumo financeiro mensal</h2>
            <p className="text-sm text-muted-foreground">Período analisado: {selectedMonthLabel}</p>
          </div>
        </div>

        <div className="flex gap-3 w-full md:w-auto items-center justify-end">
            <div className="relative flex-grow md:flex-grow-0">
                <div aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                    <Calendar size={16} />
                </div>
                <input
                    type="month"
                    aria-label="Mês do relatório"
                    value={selectedMonth}
                    onChange={(e) => onMonthChange(e.target.value)}
                    className="ui-input ui-month-input block cursor-pointer"
                />
            </div>
        </div>
      </div>

      {loading && (
        <InlineNotice tone="info">
          Carregando {clientsStatus === 'loading' ? 'atendimentos' : 'vales'} do período…
          os valores abaixo só valem quando a carga terminar.
        </InlineNotice>
      )}
      {clientsStatus === 'error' && (
        <InlineNotice tone="error">
          Não foi possível carregar os atendimentos. Os valores abaixo podem estar
          incompletos; atualize a página antes de conferir o mês.
        </InlineNotice>
      )}

      {/* Cards Totais (Loja Inteira) */}
      <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
        <StatsCard 
          title="Faturamento bruto" 
          value={formatCurrency(monthlyData.totalSales)} 
          subtitle={`${monthlyData.totalClients} atendimentos`}
          icon={<DollarSign size={20} />} 
          colorClass="ui-owner-metric"
        />
        <StatsCard
          title="Comissão calculada"
          value={formatCurrency(monthlyData.totalCommission)}
          subtitle="Baseada nos atendimentos"
          icon={<TrendingUp size={20} />}
          colorClass="ui-owner-metric"
        />
        <StatsCard
          title="Líquido estimado da barbearia"
          value={formatCurrency(monthlyData.estimatedShopNet)}
          subtitle="Bruto menos comissão calculada"
          icon={<DollarSign size={20} />}
          colorClass="ui-owner-metric"
        />
        <StatsCard 
          title="Vales / Despesas" 
          value={formatCurrency(monthlyData.totalVales)}
          subtitle="Lançamentos do período"
          icon={<MinusCircle size={20} />} 
          colorClass="ui-owner-metric"
        />
        <StatsCard 
          title="Saldo estimado da equipe" 
          value={formatCurrency(monthlyData.netCommission)} 
          subtitle={valesStatus === 'loading' ? 'Carregando vales…' : valesAvailable ? 'Comissão calculada menos vales registrados' : 'Comissão calculada; vales não descontados neste ambiente'}
          icon={<TrendingUp size={20} />} 
          colorClass="ui-owner-metric"
        />
      </div>

      <div className="ui-owner-info rounded-md p-4 text-sm">
        <p className="font-bold text-foreground">Nota sobre comissões</p>
        <p className="mt-1">
          Os valores de comissão representam o cálculo com base nos atendimentos registrados. O pagamento efetivo é registrado na tela de Comissões, separado do fechamento.
          {valesStatus === 'loading'
            ? ' Carregando vales do período…'
            : valesAvailable
              ? ' Os vales registrados são descontados dos saldos.'
              : ' Vales ainda não foram ativados neste ambiente, portanto os saldos não descontam adiantamentos feitos ao profissional.'}
          {monthlyData.totalClients > 0 ? ` Ticket médio do período: ${formatCurrency(monthlyData.averageTicket)}.` : ''}
        </p>
      </div>

      {/* Gráficos Mensais */}
      <div className="mt-6">
         <DashboardCharts 
            clients={monthlyData.filteredClients} 
            period="monthly" 
            selectedDate={selectedMonth} 
            financialTimezone={financialTimezone}
         />
      </div>

      {/* TABELA DE EQUIPE (Somente se houver dados de equipe ou múltiplos nomes) */}
      {monthlyData.teamBreakdown.length > 0 && (
         <div className="ui-owner-list overflow-hidden">
            <div className="ui-owner-table-head flex items-center justify-between p-4">
                <h3 className="flex items-center gap-2 font-bold text-foreground">
                    <Users size={18} className="text-[#1f4a38]"/>
                    Produção por barbeiro
                </h3>
            </div>
            <Table label="Produção por barbeiro">
                <thead>
                    <tr className="ui-owner-table-head text-xs uppercase tracking-wider">
                    <th scope="col" className="p-4 font-medium">Barbeiro</th>
                    <th scope="col" className="p-4 font-medium text-center">Atend.</th>
                    <th scope="col" className="p-4 font-medium text-right">Produção bruta</th>
                    <th scope="col" className="p-4 font-medium text-right">Comissão calculada</th>
                    <th scope="col" className="p-4 font-medium text-right">Vales</th>
                    <th scope="col" className="p-4 font-medium text-right">Saldo estimado</th>
                    </tr>
                </thead>
                <tbody>
                    {monthlyData.teamBreakdown.map((barber) => {
                        const net = barber.commission - barber.vales;
                        return (
                            <tr key={barber.id} className="ui-owner-table-row transition-colors">
                                <td className="p-4 font-bold text-foreground">{barber.name}</td>
                                <td className="p-4 text-center text-foreground">{barber.count}</td>
                                <td className="p-4 text-right text-foreground">{formatCurrency(barber.sales)}</td>
                                <td className="p-4 text-right font-mono tabular-nums text-foreground">{formatCurrency(barber.commission)}</td>
                                <td className="p-4 text-right font-mono tabular-nums text-[#b3261e]">{barber.vales > 0 ? `- ${formatCurrency(barber.vales)}` : '-'}</td>
                                <td className="p-4 text-right font-mono tabular-nums font-semibold text-foreground text-lg">{formatCurrency(net)}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </Table>
         </div>
      )}

      {/* Tabela Detalhada por Dia */}
      <div className="ui-owner-list overflow-hidden">
        <div className="ui-owner-table-head p-4">
          <h3 className="flex items-center gap-2 font-bold text-foreground">
            <Calendar size={18} className="text-muted-foreground"/>
            Histórico diário da barbearia
          </h3>
        </div>
        
        <div>
          {monthlyData.dailyBreakdown.length === 0 ? (
            <EmptyState
              title={loading
                ? 'Carregando registros do mês…'
                : clientsStatus === 'error'
                  ? 'Não foi possível carregar os registros.'
                  : 'Nenhum registro encontrado neste mês.'}
              description={clientsStatus === 'error'
                ? 'Atualize a página para tentar de novo.'
                : 'Atendimentos concluídos e vendas do período aparecerão neste histórico.'}
            />
          ) : (
            <Table label="Histórico diário da barbearia">
              <thead>
                <tr className="ui-owner-table-head text-xs uppercase tracking-wider">
                  <th scope="col" className="p-4 font-medium">Data</th>
                  <th scope="col" className="p-4 font-medium text-center">Atend.</th>
                  <th scope="col" className="p-4 text-right font-medium">Faturamento bruto</th>
                  <th scope="col" className="p-4 font-medium text-right">Comissão calculada</th>
                  <th scope="col" className="p-4 text-right font-medium">Vales</th>
                  <th scope="col" className="p-4 font-medium text-right">Saldo estimado</th>
                </tr>
              </thead>
              <tbody>
                {monthlyData.dailyBreakdown.map((day) => {
                    return (
                        <tr key={day.date} className="ui-owner-table-row transition-colors">
                            <td className="p-4 font-medium text-foreground">{formatCalendarDate(day.date)}</td>
                            <td className="p-4 text-center text-foreground">{day.count}</td>
                            <td className="p-4 text-right text-foreground">{formatCurrency(day.sales)}</td>
                            <td className="p-4 text-right font-mono tabular-nums text-foreground">{formatCurrency(day.commission)}</td>
                            <td className="p-4 text-right text-muted-foreground">{day.vales > 0 ? `- ${formatCurrency(day.vales)}` : '-'}</td>
                            <td className="p-4 text-right font-mono tabular-nums font-semibold text-foreground">{formatCurrency(day.commission - day.vales)}</td>
                        </tr>
                    );
                })}
              </tbody>
            </Table>
          )}
        </div>
      </div>
    </div>
  );
};
