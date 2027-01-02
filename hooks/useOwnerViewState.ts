import { useState } from 'react';
import {
  getOwnerNavigationRoute,
  type ManagementSectionHash,
  type OwnerHomeView,
  type OwnerReportsView
} from '../utils/ownerNavigation';

/**
 * Estado de navegação e filtros do painel do dono: modo de visão
 * (diário/mensal), aba ativa, subvisões de agendamentos (Hoje/Agenda/
 * Mensagens) e de relatórios (Vendas/Comissões), seção de gestão e
 * filtros de barbeiro. Todo o estado de navegação nasce da rota do hash
 * inicial, para atualizar a página voltar à mesma subvisão; quem
 * sincroniza estado e hash depois disso é só
 * hooks/useOwnerNavigation.ts. A seleção de data/mês operacional e
 * financeiro fica em hooks/useOwnerDateSelection.ts.
 */
export const useOwnerViewState = () => {
  const initialOwnerNavigation = getOwnerNavigationRoute(window.location.hash);
  const [viewMode, setViewMode] = useState<'daily' | 'monthly'>(() => (
    initialOwnerNavigation.mainSection === 'reports' ? 'monthly' : 'daily'
  ));
  const [activeTab, setActiveTab] = useState<'appointments' | 'clients' | 'vales' | 'management'>(() => (
    initialOwnerNavigation.mainSection === 'reports' ? 'appointments' : initialOwnerNavigation.mainSection
  ));
  const [ownerHomeView, setOwnerHomeView] = useState<OwnerHomeView>(initialOwnerNavigation.homeView);
  const [reportsView, setReportsView] = useState<OwnerReportsView>(initialOwnerNavigation.reportsView);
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
    ownerHomeView,
    setOwnerHomeView,
    reportsView,
    setReportsView,
    activeManagementSection,
    setActiveManagementSection,
    selectedBarberFilter,
    setSelectedBarberFilter,
    selectedScheduleBarber,
    setSelectedScheduleBarber
  };
};
