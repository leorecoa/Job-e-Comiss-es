export const MANAGEMENT_SECTION_HASHES = [
  '#management-public-presence',
  '#management-readiness',
  '#management-team',
  '#management-catalog',
  '#management-loyalty',
  '#management-billing',
  '#management-account'
] as const;

export type ManagementSectionHash = typeof MANAGEMENT_SECTION_HASHES[number];
export type OwnerMainSection = 'appointments' | 'clients' | 'vales' | 'reports' | 'management';
export type OwnerHomeView = 'today' | 'agenda' | 'messages';
export type OwnerReportsView = 'sales' | 'commissions';

/**
 * Rota completa do painel do dono, incluindo as subvisões que dividem a
 * mesma seção principal: Hoje/Agenda/Mensagens em agendamentos e
 * Vendas/Comissões em relatórios. É a forma canônica que o hash representa:
 * atualizar a página relê o hash e volta para a mesma subvisão.
 */
export type OwnerNavigationRoute = {
  mainSection: OwnerMainSection;
  managementSection: ManagementSectionHash;
  homeView: OwnerHomeView;
  reportsView: OwnerReportsView;
};

const DEFAULT_MANAGEMENT_SECTION: ManagementSectionHash = '#management-public-presence';

// Hashes já publicados continuam valendo: '' é a Agenda e '#reports' é
// Vendas. Só as subvisões que antes viviam apenas em memória ganham hash
// próprio ('#today', '#messages' e '#commissions').
const MAIN_SECTION_HASHES: Partial<Record<OwnerMainSection, string>> = {
  clients: '#clients',
  vales: '#vales',
  reports: '#reports'
};
const HOME_VIEW_HASHES: Partial<Record<OwnerHomeView, string>> = {
  today: '#today',
  messages: '#messages'
};

const route = (partial: Partial<OwnerNavigationRoute>): OwnerNavigationRoute => ({
  mainSection: 'appointments',
  managementSection: DEFAULT_MANAGEMENT_SECTION,
  homeView: 'agenda',
  reportsView: 'sales',
  ...partial
});

export const isManagementSectionHash = (hash: string): hash is ManagementSectionHash => (
  MANAGEMENT_SECTION_HASHES.includes(hash as ManagementSectionHash)
);

export const getOwnerNavigationRoute = (hash: string): OwnerNavigationRoute => {
  if (isManagementSectionHash(hash)) {
    return route({ mainSection: 'management', managementSection: hash });
  }
  if (hash === HOME_VIEW_HASHES.today) return route({ homeView: 'today' });
  if (hash === HOME_VIEW_HASHES.messages) return route({ homeView: 'messages' });
  if (hash === '#commissions') {
    return route({ mainSection: 'reports', reportsView: 'commissions' });
  }

  const mainSection = Object.entries(MAIN_SECTION_HASHES)
    .find(([, sectionHash]) => sectionHash === hash)?.[0] as OwnerMainSection | undefined;

  // Hash vazio ou desconhecido abre a Agenda, como antes.
  return route({ mainSection: mainSection || 'appointments' });
};

export const getOwnerNavigationHash = (
  mainSection: OwnerMainSection,
  managementSection: ManagementSectionHash = DEFAULT_MANAGEMENT_SECTION,
  subviews: { homeView?: OwnerHomeView; reportsView?: OwnerReportsView } = {}
): string => {
  if (mainSection === 'management') return managementSection;
  if (mainSection === 'appointments') {
    return (subviews.homeView && HOME_VIEW_HASHES[subviews.homeView]) || '';
  }
  if (mainSection === 'reports' && subviews.reportsView === 'commissions') {
    return '#commissions';
  }
  return MAIN_SECTION_HASHES[mainSection] || '';
};

export const getOwnerRouteHash = (ownerRoute: OwnerNavigationRoute): string => (
  getOwnerNavigationHash(ownerRoute.mainSection, ownerRoute.managementSection, ownerRoute)
);

/**
 * Traduz o item tocado na barra lateral/inferior (ou nas abas de
 * relatórios) para a rota completa. Item desconhecido não navega.
 * 'management' mantém a última seção de gestão aberta, como antes.
 */
export const getOwnerPanelNavigationRoute = (
  itemId: string,
  managementSection: ManagementSectionHash = DEFAULT_MANAGEMENT_SECTION
): OwnerNavigationRoute | null => {
  switch (itemId) {
    case 'today': return route({ homeView: 'today' });
    case 'appointments': return route({});
    case 'messages': return route({ homeView: 'messages' });
    case 'clients': return route({ mainSection: 'clients' });
    case 'vales': return route({ mainSection: 'vales' });
    case 'sales':
    case 'reports': return route({ mainSection: 'reports' });
    case 'commissions': return route({ mainSection: 'reports', reportsView: 'commissions' });
    case 'management': return route({ mainSection: 'management', managementSection });
    default: return null;
  }
};
