import React from 'react';
import { Tabs } from './ui';
import { MonthlySummary, OwnerCommissions, SectionFallback } from './lazyViews';
import type { AuthSession } from '../services/authRepository';
import type { AppSettings, Barbershop, Client } from '../types';
import type { useClientsValesFinancial } from '../hooks/useClientsValesFinancial';
import type { useOwnerDateSelection } from '../hooks/useOwnerDateSelection';
import { shouldUseLocalFallback } from '../lib/supabase';

export type OwnerReportsViewProps = Pick<
  ReturnType<typeof useClientsValesFinancial>,
  'operationalVales' | 'valesAvailable'
> & Pick<
  ReturnType<typeof useOwnerDateSelection>,
  'selectedMonth' | 'setSelectedMonth' | 'financialTimezone'
> & {
  reportsView: 'sales' | 'commissions';
  handlePanelNavigation: (itemId: string) => void;
  handleOwnerNavigation: (itemId: string) => void;
  clients: Client[];
  settings: AppSettings;
  ownerBarbershop: Barbershop | null;
  authSession: AuthSession | null;
};

// Visão de relatórios do dono: Vendas e Comissões. Composição idêntica à
// anterior, apenas fora do arquivo principal.
export const OwnerReportsView: React.FC<OwnerReportsViewProps> = ({
  reportsView,
  handlePanelNavigation,
  handleOwnerNavigation,
  clients,
  settings,
  ownerBarbershop,
  authSession,
  operationalVales,
  valesAvailable,
  selectedMonth,
  setSelectedMonth,
  financialTimezone
}) => (
<>
  <Tabs
    label="Visão de relatórios"
    items={[
      { id: 'sales', label: 'Vendas' },
      { id: 'commissions', label: 'Comissões' }
    ]}
    activeId={reportsView}
    onChange={handlePanelNavigation}
    className="mb-6"
  />
  <React.Suspense fallback={<SectionFallback />}>
    {reportsView === 'commissions' ? (
      <OwnerCommissions
        clients={clients}
        vales={operationalVales}
        valesAvailable={valesAvailable}
        commissionRate={settings.commissionRate}
        selectedMonth={selectedMonth}
        onMonthChange={setSelectedMonth}
        financialTimezone={financialTimezone}
        barbershopId={ownerBarbershop?.id ?? authSession?.barbershopId ?? (shouldUseLocalFallback ? 'local-barbershop' : undefined)}
        onBack={() => handlePanelNavigation('appointments')}
      />
    ) : (
      <MonthlySummary clients={clients} vales={operationalVales} valesAvailable={valesAvailable} settings={settings} onBack={() => handleOwnerNavigation('appointments')} selectedMonth={selectedMonth} onMonthChange={setSelectedMonth} financialTimezone={financialTimezone} />
    )}
  </React.Suspense>
</>
);

// Nome de exibição estável para a pilha de componentes do monitoramento:
// em produção a minificação troca o nome da função e a tela some do alerta.
OwnerReportsView.displayName = 'OwnerReportsView';
