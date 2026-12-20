import React from 'react';
import type { useOwnerNavigation } from './useOwnerNavigation';
import type { useOwnerViewState } from './useOwnerViewState';

// Subvisões do painel do dono: Hoje/Agenda/Mensagens dividem a seção de
// agendamentos e Vendas/Comissões dividem Relatórios, sem rota nova.
export function useOwnerPanelNavigation({
  viewMode,
  activeTab,
  handleOwnerNavigation
}: {
  viewMode: ReturnType<typeof useOwnerViewState>['viewMode'];
  activeTab: ReturnType<typeof useOwnerViewState>['activeTab'];
  handleOwnerNavigation: ReturnType<typeof useOwnerNavigation>['handleOwnerNavigation'];
}) {
  const [ownerHomeView, setOwnerHomeView] = React.useState<'today' | 'agenda' | 'messages'>('agenda');
  const [reportsView, setReportsView] = React.useState<'sales' | 'commissions'>('sales');

  const handlePanelNavigation = (itemId: string) => {
    if (itemId === 'platform-admin') { window.location.assign('/admin'); return; }
    if (itemId === 'platform-support') { window.location.assign('/suporte'); return; }
    if (itemId === 'today') { setOwnerHomeView('today'); handleOwnerNavigation('appointments'); return; }
    if (itemId === 'appointments') { setOwnerHomeView('agenda'); handleOwnerNavigation('appointments'); return; }
    if (itemId === 'messages') { setOwnerHomeView('messages'); handleOwnerNavigation('appointments'); return; }
    if (itemId === 'sales') { setReportsView('sales'); handleOwnerNavigation('reports'); return; }
    if (itemId === 'commissions') { setReportsView('commissions'); handleOwnerNavigation('reports'); return; }
    if (itemId === 'reports') { setReportsView('sales'); handleOwnerNavigation('reports'); return; }
    handleOwnerNavigation(itemId);
  };
  const activeSidebarItemId = viewMode === 'monthly'
    ? (reportsView === 'commissions' ? 'commissions' : 'reports')
    : activeTab === 'appointments'
      ? (ownerHomeView === 'today' ? 'today' : ownerHomeView === 'messages' ? 'messages' : 'appointments')
      : activeTab;
  const activeBottomItemId = viewMode === 'monthly'
    ? (reportsView === 'commissions' ? 'commissions' : 'sales')
    : activeSidebarItemId;

  return {
    ownerHomeView,
    reportsView,
    handlePanelNavigation,
    activeSidebarItemId,
    activeBottomItemId
  };
}
