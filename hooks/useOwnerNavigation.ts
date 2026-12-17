import { useEffect, type Dispatch, type SetStateAction } from 'react';
import {
  getOwnerNavigationHash,
  getOwnerNavigationRoute,
  type ManagementSectionHash,
  type OwnerMainSection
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
  activeManagementSection: ManagementSectionHash;
  setActiveManagementSection: Dispatch<SetStateAction<ManagementSectionHash>>;
  authSession: AuthSession | null;
  isAuthLoading: boolean;
  isPublicBookingRoute: boolean;
  isAuthCallbackRoute: boolean;
  isOnboardingRoute: boolean;
}

/**
 * Navegação do painel do dono: sincronização da aba/seção com o hash da URL,
 * redirecionamento de onboarding do dono e handlers de navegação principal e
 * de gestão. Extraído do App.tsx sem mudança de comportamento (etapa 13 da
 * quebra gradual). O estado de navegação continua em
 * hooks/useOwnerViewState.ts.
 */
export const useOwnerNavigation = ({
  viewMode,
  setViewMode,
  activeTab,
  setActiveTab,
  activeManagementSection,
  setActiveManagementSection,
  authSession,
  isAuthLoading,
  isPublicBookingRoute,
  isAuthCallbackRoute,
  isOnboardingRoute
}: UseOwnerNavigationParams) => {
  useEffect(() => {
    const syncOwnerNavigationFromHash = () => {
      const route = getOwnerNavigationRoute(window.location.hash);
      setActiveManagementSection(route.managementSection);
      if (route.mainSection === 'reports') {
        setViewMode('monthly');
        return;
      }
      setViewMode('daily');
      setActiveTab(route.mainSection);
    };

    window.addEventListener('hashchange', syncOwnerNavigationFromHash);
    window.addEventListener('popstate', syncOwnerNavigationFromHash);
    return () => {
      window.removeEventListener('hashchange', syncOwnerNavigationFromHash);
      window.removeEventListener('popstate', syncOwnerNavigationFromHash);
    };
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
  const applyOwnerNavigation = (
    section: OwnerMainSection,
    managementSection: ManagementSectionHash = activeManagementSection
  ) => {
    const nextHash = getOwnerNavigationHash(section, managementSection);
    setActiveManagementSection(managementSection);
    if (section === 'reports') {
      setViewMode('monthly');
    } else {
      setViewMode('daily');
      setActiveTab(section);
    }

    if (window.location.hash === nextHash) return;
    if (nextHash) {
      window.location.hash = nextHash;
    } else {
      window.history.pushState(null, '', `${window.location.pathname}${window.location.search}`);
    }
  };
  const handleOwnerNavigation = (sectionId: string) => {
    applyOwnerNavigation(sectionId as OwnerMainSection);
  };
  const handleManagementNavigation = (section: ManagementSectionHash) => {
    applyOwnerNavigation('management', section);
  };

  return {
    activeOwnerSection,
    handleOwnerNavigation,
    handleManagementNavigation
  };
};
