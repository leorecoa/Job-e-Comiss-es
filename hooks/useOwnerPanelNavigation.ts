import type { useOwnerNavigation } from './useOwnerNavigation';
import type { useOwnerViewState } from './useOwnerViewState';
import { getOwnerPanelNavigationRoute } from '../utils/ownerNavigation';

// Adaptador dos itens do painel (barra lateral/inferior e abas de
// relatórios): traduz o item tocado para a rota completa e deriva o item
// ativo do estado atual. Não guarda estado nem sincroniza hash — quem
// aplica a rota e escreve o hash é só hooks/useOwnerNavigation.ts, para
// a subvisão aberta sobreviver ao atualizar a página.
export function useOwnerPanelNavigation({
  viewMode,
  activeTab,
  ownerHomeView,
  reportsView,
  activeManagementSection,
  handleOwnerRouteNavigation
}: {
  viewMode: ReturnType<typeof useOwnerViewState>['viewMode'];
  activeTab: ReturnType<typeof useOwnerViewState>['activeTab'];
  ownerHomeView: ReturnType<typeof useOwnerViewState>['ownerHomeView'];
  reportsView: ReturnType<typeof useOwnerViewState>['reportsView'];
  activeManagementSection: ReturnType<typeof useOwnerViewState>['activeManagementSection'];
  handleOwnerRouteNavigation: ReturnType<typeof useOwnerNavigation>['handleOwnerRouteNavigation'];
}) {
  const handlePanelNavigation = (itemId: string) => {
    if (itemId === 'platform-admin') { window.location.assign('/admin'); return; }
    if (itemId === 'platform-support') { window.location.assign('/suporte'); return; }
    const route = getOwnerPanelNavigationRoute(itemId, activeManagementSection);
    if (route) handleOwnerRouteNavigation(route);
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
    handlePanelNavigation,
    activeSidebarItemId,
    activeBottomItemId
  };
}
