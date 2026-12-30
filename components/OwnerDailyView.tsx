import React from 'react';
import {
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  Download,
  FileText,
  Filter,
  MinusCircle,
  Settings,
  TrendingUp,
  Users
} from 'lucide-react';
import { StatsCard } from './StatsCard';
import { OwnerValesList } from './OwnerValesList';
import { OwnerClientsList } from './OwnerClientsList';
import { OwnerTodayPanel } from './OwnerTodayPanel';
import { OwnerMessageQueue } from './OwnerMessageQueue';
import { getBarbershopPublicBookingPath } from '../services/barbershopRepository';
import { Button, InlineNotice, Skeleton } from './ui';
import { DashboardCharts, DailySchedule, SectionFallback } from './lazyViews';
import { formatCurrency } from '../utils';
import { shouldUseLocalFallback } from '../lib/supabase';
import { useFinancialDataStatus } from '../utils/financialDataStatus';
import { SUBSCRIPTION_BLOCKED_MESSAGE } from '../utils/subscription';
import type { AuthSession } from '../services/authRepository';
import type { AppSettings, Barbershop, Client, UserProfile } from '../types';
import type { useAppointments } from '../hooks/useAppointments';
import type { useAppUiState } from '../hooks/useAppUiState';
import type { useClientsValesFinancial } from '../hooks/useClientsValesFinancial';
import type { useOwnerDateSelection } from '../hooks/useOwnerDateSelection';
import type { useOwnerViewState } from '../hooks/useOwnerViewState';

type AppointmentsState = Pick<
  ReturnType<typeof useAppointments>,
  | 'appointments' | 'isAppointmentsLoading' | 'appointmentsError'
  | 'scheduleBarberOptions' | 'filteredAppointments' | 'handleEditAppointment'
  | 'handleAppointmentStatusChange' | 'handleCancelAppointment'
>;
type FinancialState = Pick<
  ReturnType<typeof useClientsValesFinancial>,
  | 'operationalVales' | 'valesAvailable' | 'barberFilterOptions'
  | 'selectedBarberLabel' | 'chartClients' | 'filteredClients' | 'filteredVales'
  | 'stats' | 'handleEditClient' | 'handleDeleteClient' | 'handleDeleteVale'
  | 'handleDownloadDaily'
>;
type DateState = Pick<
  ReturnType<typeof useOwnerDateSelection>,
  'selectedDate' | 'setSelectedDate' | 'financialDate' | 'setFinancialDate' | 'financialTimezone' | 'changeDate'
>;
type UiState = Pick<
  ReturnType<typeof useAppUiState>,
  'setValeModalOpen' | 'setSettingsModalOpen' | 'setReportModalOpen'
>;

export type OwnerDailyViewProps = AppointmentsState & FinancialState & DateState & UiState & {
  activeTab: ReturnType<typeof useOwnerViewState>['activeTab'];
  ownerHomeView: 'today' | 'agenda' | 'messages';
  subscriptionBlocking: boolean;
  handleOpenAppointmentGuarded: () => void;
  handleOwnerNavigation: (itemId: string) => void;
  handlePanelNavigation: (itemId: string) => void;
  clients: Client[];
  settings: AppSettings;
  userProfile: UserProfile;
  activeShopName: string;
  ownerBarbershop: Barbershop | null;
  authSession: AuthSession | null;
  selectedBarberFilter: string;
  setSelectedBarberFilter: (value: string) => void;
  selectedScheduleBarber: string;
  setSelectedScheduleBarber: (value: string) => void;
};

// Visão diária do dono: barra de ações, Hoje, Mensagens, gráficos,
// indicadores e listas de agenda, clientes e vales. Composição idêntica à
// anterior, apenas fora do arquivo principal.
export const OwnerDailyView: React.FC<OwnerDailyViewProps> = (props) => {
  const {
    activeTab, ownerHomeView, subscriptionBlocking, handleOpenAppointmentGuarded,
    handleOwnerNavigation, handlePanelNavigation, clients, settings, userProfile,
    activeShopName, ownerBarbershop, authSession, selectedBarberFilter,
    setSelectedBarberFilter, selectedScheduleBarber, setSelectedScheduleBarber,
    appointments, isAppointmentsLoading, appointmentsError, scheduleBarberOptions,
    filteredAppointments, handleEditAppointment, handleAppointmentStatusChange,
    handleCancelAppointment, operationalVales, valesAvailable, barberFilterOptions,
    selectedBarberLabel, chartClients, filteredClients, filteredVales, stats,
    handleEditClient, handleDeleteClient, handleDeleteVale, handleDownloadDaily,
    selectedDate, setSelectedDate, financialDate, setFinancialDate, financialTimezone,
    changeDate, setValeModalOpen, setSettingsModalOpen, setReportModalOpen
  } = props;
  const { vales: valesStatus } = useFinancialDataStatus();
  const valesLoading = valesStatus === 'loading';
  return (
<div className="animate-slide-in">
   <div className="ui-owner-toolbar flex flex-col md:flex-row justify-between items-center gap-4 mb-6">
       <div id="tour-actions" className="flex gap-2 w-full md:w-auto">
          <button onClick={handleOpenAppointmentGuarded} disabled={subscriptionBlocking}
            title={subscriptionBlocking ? SUBSCRIPTION_BLOCKED_MESSAGE : undefined}
            className="ui-button ui-button-secondary flex-1 md:flex-none">
              <Calendar size={18} /> Agendar
          </button>
          <button
            onClick={() => setValeModalOpen(true)}
            disabled={!valesAvailable}
            title={valesLoading
              ? 'Carregando vales…'
              : !valesAvailable
                ? 'Vales ainda não foram ativados neste ambiente.'
                : undefined}
            className="ui-button ui-button-secondary flex-1 md:flex-none"
          >
              <MinusCircle size={18} /> Vale
          </button>
          <button id="tour-settings-btn" onClick={() => setSettingsModalOpen(true)} className="ui-button ui-button-secondary shrink-0">
              <Settings size={18} />
          </button>
      </div>

      <div id="tour-filters" className="flex flex-wrap gap-2 w-full md:w-auto items-center pb-2 md:pb-0">
          <button onClick={() => handleOwnerNavigation('reports')} className="ui-owner-toolbar-button px-4 py-2.5 rounded-md shrink-0">
              <BarChart3 size={18} />
          </button>
          {activeTab === 'clients' && !shouldUseLocalFallback && (
            <span className="shrink-0 text-xs font-semibold text-muted-foreground">Data de conclusão</span>
          )}
          <div className="ui-owner-date-control flex items-center rounded-md p-0.5 flex-1 justify-between md:flex-none min-w-[232px]" id="tour-date-picker">
              <button type="button" aria-label="Dia anterior" onClick={() => changeDate(-1)} className="grid h-11 w-11 shrink-0 place-items-center"><ChevronLeft size={20} aria-hidden="true" /></button>
              <input aria-label={activeTab === 'clients' && !shouldUseLocalFallback ? 'Data de conclusão' : 'Data operacional'} type="date" value={activeTab === 'clients' && !shouldUseLocalFallback ? financialDate : selectedDate} onChange={(e) => activeTab === 'clients' && !shouldUseLocalFallback ? setFinancialDate(e.target.value) : setSelectedDate(e.target.value)} className="ui-owner-date-input text-sm text-center min-w-0 flex-1 md:w-32 md:flex-none" />
              <button type="button" aria-label="Próximo dia" onClick={() => changeDate(1)} className="grid h-11 w-11 shrink-0 place-items-center"><ChevronRight size={20} aria-hidden="true" /></button>
          </div>
          {barberFilterOptions.length > 1 && (
              <div className="relative flex-1 min-w-[180px] md:flex-none">
                  <Filter size={16} className="ui-owner-filter-icon absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                      value={selectedBarberFilter}
                      onChange={(e) => setSelectedBarberFilter(e.target.value)}
                      className="ui-owner-filter text-sm rounded-md pl-9 pr-3 py-2.5 appearance-none w-full md:w-auto min-w-[180px]"
                  >
                      {barberFilterOptions.map((barber) => (
                          <option key={barber.id} value={barber.id}>
                              {barber.name}
                          </option>
                      ))}
                  </select>
              </div>
          )}
          {/* Botão Baixar Relatório Diário */}
          <button 
              onClick={handleDownloadDaily}
              className="ui-button ui-button-secondary shrink-0"
              title="Baixar Relatório do Dia (PDF)"
          >
              <FileText size={18} />
          </button>
          {/* Botão Baixar Relatório por Período */}
          <button 
              onClick={() => setReportModalOpen(true)} 
              className="ui-button ui-button-secondary shrink-0"
              title="Exportar Dados (PDF/Excel)"
          >
              <Download size={18} />
          </button>
      </div>
   </div>
   
   {activeTab === 'appointments' && ownerHomeView === 'messages' ? (
     <OwnerMessageQueue
       barbershopId={ownerBarbershop?.id ?? authSession?.barbershopId ?? 'local'}
       barbershopName={activeShopName}
       bookingUrl={ownerBarbershop?.slug ? `${window.location.origin}${getBarbershopPublicBookingPath(ownerBarbershop.slug)}` : undefined}
       appointments={appointments}
       clients={clients}
       timezone={ownerBarbershop?.operationalTimezone ?? undefined}
     />
   ) : activeTab === 'appointments' && ownerHomeView === 'today' ? (
     <OwnerTodayPanel
       ownerName={userProfile.ownerName}
       clients={clients}
       vales={operationalVales}
       valesAvailable={valesAvailable}
       appointments={appointments}
       commissionRate={settings.commissionRate}
       financialDate={financialDate}
       financialTimezone={financialTimezone}
       operationalDateKey={selectedDate}
       operationalTimezone={ownerBarbershop?.operationalTimezone}
       remoteOwner={!shouldUseLocalFallback}
       selectedBarberFilter={selectedBarberFilter}
       loading={isAppointmentsLoading}
       error={appointmentsError}
       onRetry={() => window.location.reload()}
       onNewAppointment={handleOpenAppointmentGuarded}
       newAppointmentDisabled={subscriptionBlocking}
       newAppointmentDisabledReason={SUBSCRIPTION_BLOCKED_MESSAGE}
       onOpenAgenda={() => handlePanelNavigation('appointments')}
       onOpenMessages={() => handlePanelNavigation('messages')}
     />
   ) : (
   <>
   {/* New Dashboard Charts */}
   <div className="mb-6">
      <React.Suspense fallback={<SectionFallback />}>
        <DashboardCharts clients={chartClients} financialTimezone={financialTimezone} />
      </React.Suspense>
   </div>

   {!shouldUseLocalFallback && activeTab !== 'clients' && (
     <label className="mb-4 flex items-center gap-2 text-sm text-foreground">
       Data financeira
       <input aria-label="Data financeira" type="date" className="ui-input w-auto" value={financialDate} onChange={event => setFinancialDate(event.target.value)} />
     </label>
   )}
   <div id="tour-stats" className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
      <StatsCard title="Atendimentos" value={stats.totalClients.toString()} icon={<Users size={20} />} />
      <StatsCard title="Faturamento bruto" value={formatCurrency(stats.totalSales)} icon={<DollarSign size={20} />} colorClass="ui-owner-metric" />
      <StatsCard title="Saldo estimado de comissão" value={formatCurrency(stats.netCommission)} subtitle="Comissão calculada menos vales" icon={<TrendingUp size={20} />} colorClass="ui-owner-metric" />
   </div>

    <div className="mb-6 rounded-md border border-[var(--color-accent)] bg-surface p-4 text-sm text-foreground">
      Os valores de comissão são calculados a partir dos atendimentos registrados. O pagamento efetivo é registrado na tela de Comissões.
    </div>

    {/* Lists */}
    {activeTab === 'appointments' && isAppointmentsLoading && (
      <div className="ui-schedule-loading" role="status" aria-live="polite" aria-busy="true">
        <span className="ui-today-loading-label">Carregando agenda online…</span>
        <Skeleton height="4rem" />
        <Skeleton height="7rem" />
        <Skeleton height="7rem" />
      </div>
    )}
    {activeTab === 'appointments' && appointmentsError && (
      <InlineNotice tone="error" className="ui-today-error mb-4">
        <span>{appointmentsError}</span>
        <Button variant="secondary" size="sm" type="button" onClick={() => window.location.reload()}>
          Tentar novamente
        </Button>
      </InlineNotice>
    )}
    <div className={activeTab === 'appointments' ? 'ui-schedule-host' : 'ui-owner-list overflow-hidden'}>
       <div className="min-h-[200px]">
          {activeTab === 'appointments' ? (
            <React.Suspense fallback={<SectionFallback />}>
              <DailySchedule
                remoteOwner={!shouldUseLocalFallback}
                operationalTimezone={ownerBarbershop?.operationalTimezone}
                appointments={filteredAppointments}
                selectedDate={selectedDate}
                selectedBarber={selectedScheduleBarber}
                barberOptions={scheduleBarberOptions}
                onDateChange={setSelectedDate}
                onBarberChange={setSelectedScheduleBarber}
                onNew={handleOpenAppointmentGuarded}
                newAppointmentDisabled={subscriptionBlocking}
                newAppointmentDisabledReason={SUBSCRIPTION_BLOCKED_MESSAGE}
                onEdit={handleEditAppointment}
                onStatusChange={handleAppointmentStatusChange}
                onCancel={handleCancelAppointment}
              />
            </React.Suspense>
          ) : activeTab === 'clients' ? (
              <OwnerClientsList
                clients={filteredClients}
                allClients={chartClients}
                appointments={appointments}
                selectedBarberFilter={selectedBarberFilter}
                selectedBarberLabel={selectedBarberLabel}
                financialTimezone={financialTimezone}
                useLocalFallback={shouldUseLocalFallback}
                loading={isAppointmentsLoading}
                error={appointmentsError}
                onEditClient={handleEditClient}
                onDeleteClient={handleDeleteClient}
              />
          ) : activeTab === 'vales' && valesLoading ? (
              <InlineNotice tone="info" title="Carregando vales">
                Buscando os vales registrados no servidor…
              </InlineNotice>
          ) : activeTab === 'vales' && !valesAvailable ? (
              <InlineNotice tone="info" title="Vales indisponíveis no ambiente online">
                A persistência de vales ainda não foi ativada neste ambiente. Nenhum vale será incluído nos totais ou relatórios até a ativação.
              </InlineNotice>
          ) : (
              <OwnerValesList
                vales={filteredVales}
                selectedBarberFilter={selectedBarberFilter}
                selectedBarberLabel={selectedBarberLabel}
                onDeleteVale={handleDeleteVale}
                valesAvailable={valesAvailable}
                reverseMode={!shouldUseLocalFallback}
                financialTimezone={financialTimezone}
              />
          )}
      </div>
   </div>
   </>
   )}
</div>
  );
};

// Nome de exibição estável para a pilha de componentes do monitoramento:
// em produção a minificação troca o nome da função e a tela some do alerta.
OwnerDailyView.displayName = 'OwnerDailyView';
