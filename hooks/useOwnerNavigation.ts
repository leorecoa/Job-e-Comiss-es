import { useEffect, type Dispatch, type SetStateAction } from 'react';
import {
  getOwnerNavigationRoute,
  getOwnerPanelNavigationRoute,
  getOwnerRouteHash,
  type ManagementSectionHash,
  type OwnerHomeView,
  type OwnerNavigationRoute,
  type OwnerReportsView
} from '../utils/ownerNavigation';
import { isSupabaseConfigured } from '../lib/supabase';
import type { AuthSession } from '../services/authRepository';

type OwnerViewMode = 'daily' | 'monthly';
type OwnerActiveTab = 'appointments' | 'clients' | 'vales' | 'management';

interface UseOwnerNavigationParams {
  viewMode: OwnerViewMode;
  setViewMode: Dispatch<SetStateAction<OwnerViewMode>>;
  activeTab: OwnerActiveTab;
  setActiveTab: Dispatch<SetStateAction<OwnerActiveTab>>;
  setOwnerHomeView: Dispatch<SetStateAction<OwnerHomeView>>;
  setReportsView: Dispatch<SetStateAction<OwnerReportsView>>;
  activeManagementSection: ManagementSectionHash;
  setActiveManagementSection: Dispatch<SetStateAction<ManagementSectionHash>>;
  authSession: AuthSession | null;
  isAuthLoading: boolean;
  isPublicBookingRoute: boolean;
  isAuthCallbackRoute: boolean;
  isOnboardingRoute: boolean;
}

/**
 * Dono único da sincronização entre o estado de navegação do painel e o
 * hash da URL: é o único lugar que escuta 'hashchange'/'popstate' e o
 * único que escreve o hash. Toda navegação (barra lateral/inferior, abas
 * de relatórios, atalhos internos e voltar/avançar do navegador) passa
 * por applyOwnerRoute, que aplica a rota completa — seção principal e
 * subvisão (Hoje/Agenda/Mensagens, Vendas/Comissões) — de uma vez, para
 * atualizar a página voltar exatamente onde o dono estava. O estado em
 * si continua em hooks/useOwnerViewState.ts, nascendo do hash inicial.
 */
export const useOwnerNavigation = ({
  viewMode,
  setViewMode,
  activeTab,
  setActiveTab,
  setOwnerHomeView,
  setReportsView,
  activeManagementSection,
  setActiveManagementSection,
  authSession,
  isAuthLoading,
  isPublicBookingRoute,
  isAuthCallbackRoute,
  isOnboardingRoute
}: UseOwnerNavigationParams) => {
  const applyOwnerRoute = (route: OwnerNavigationRoute) => {
    // A seção de gestão é memória da última visita: sair para outra aba e
    // voltar para Gestão reabre a mesma seção, sem o hash das outras abas
    // precisar carregá-la.
    setActiveManagementSection((current) => (
      route.mainSection === 'management' ? route.managementSection : current
    ));
    setOwnerHomeView(route.homeView);
    setReportsView(route.reportsView);
    if (route.mainSection === 'reports') {
      setViewMode('monthly');
      return;
    }
    setViewMode('daily');
    setActiveTab(route.mainSection);
  };

  useEffect(() => {
    const syncOwnerNavigationFromHash = () => {
      applyOwnerRoute(getOwnerNavigationRoute(window.location.hash));
    };

    window.addEventListener('hashchange', syncOwnerNavigationFromHash);
    window.addEventListener('popstate', syncOwnerNavigationFromHash);
    return () => {
      window.removeEventListener('hashchange', syncOwnerNavigationFromHash);
      window.removeEventListener('popstate', syncOwnerNavigationFromHash);
    };
    // applyOwnerRoute só usa setters estáveis do useState.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || isAuthLoading || isPublicBookingRoute || isAuthCallbackRoute || !authSession) return;

    if (!authSession.barbershopId && !isOnboardingRoute && authSession.role === 'owner') {
      window.location.replace('/onboarding');
      return;
    }

    if (authSession.barbershopId && isOnboardingRoute) {
      window.location.replace('/');
    }
  }, [authSession, isAuthCallbackRoute, isAuthLoading, isOnboardingRoute, isPublicBookingRoute]);

  const activeOwnerSection = viewMode === 'monthly' ? 'reports' : activeTab;
  const handleOwnerRouteNavigation = (route: OwnerNavigationRoute) => {
    applyOwnerRoute(route);
    const nextHash = getOwnerRouteHash(route);
    if (window.location.hash === nextHash) return;
    if (nextHash) {
      window.location.hash = nextHash;
    } else {
      window.history.pushState(null, '', `${window.location.pathname}${window.location.search}`);
    }
  };
  const handleOwnerNavigation = (sectionId: string) => {
    const route = getOwnerPanelNavigationRoute(sectionId, activeManagementSection);
    if (route) handleOwnerRouteNavigation(route);
  };
  const handleManagementNavigation = (section: ManagementSectionHash) => {
    handleOwnerRouteNavigation({
      mainSection: 'management',
      managementSection: section,
      homeView: 'agenda',
      reportsView: 'sales'
    });
  };

  return {
    activeOwnerSection,
    handleOwnerNavigation,
    handleOwnerRouteNavigation,
    handleManagementNavigation
  };
};
