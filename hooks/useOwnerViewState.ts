import { useState } from 'react';
import {
  getOwnerNavigationRoute,
  type ManagementSectionHash
} from '../utils/ownerNavigation';

/**
 * Estado de navegação e filtros do painel do dono: modo de visão
 * (diário/mensal), aba ativa, seção de gestão e filtros de barbeiro.
 * Extraído do App.tsx sem mudança de comportamento (etapa 3 da quebra gradual).
 * A seleção de data/mês operacional e financeiro ficou no App.tsx por
 * depender de tenant e timezone.
 */
export const useOwnerViewState = () => {
  const initialOwnerNavigation = getOwnerNavigationRoute(window.location.hash);
  const [viewMode, setViewMode] = useState<'daily' | 'monthly'>(() => (
    initialOwnerNavigation.mainSection === 'reports' ? 'monthly' : 'daily'
  ));
  const [activeTab, setActiveTab] = useState<'appointments' | 'clients' | 'vales' | 'management'>(() => (
    initialOwnerNavigation.mainSection === 'reports' ? 'appointments' : initialOwnerNavigation.mainSection
  ));
  const [activeManagementSection, setActiveManagementSection] = useState<ManagementSectionHash>(
    initialOwnerNavigation.managementSection
  );
  const [selectedBarberFilter, setSelectedBarberFilter] = useState<string>('TODOS');
  const [selectedScheduleBarber, setSelectedScheduleBarber] = useState<string>('');

  return {
    viewMode,
    setViewMode,
    activeTab,
    setActiveTab,
    activeManagementSection,
    setActiveManagementSection,
    selectedBarberFilter,
    setSelectedBarberFilter,
    selectedScheduleBarber,
    setSelectedScheduleBarber
  };
};
