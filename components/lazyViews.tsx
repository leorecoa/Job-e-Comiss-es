import React from 'react';

// Cada tela preguiçosa ganha um invólucro com nome de exibição estável.
// Em produção a minificação troca o nome da função do componente, então a
// pilha de componentes de um erro de renderização chegava ao monitoramento
// com nomes como "wI", que não localizam a tela. O nome de exibição é
// texto e sobrevive à minificação; a suspensão continua subindo para o
// Suspense mais próximo, como antes.
const namedLazy = <Props,>(
  displayName: string,
  load: () => Promise<{ default: React.ComponentType<Props> }>
): React.FC<Props> => {
  const LazyComponent = React.lazy(load);
  const NamedLazyComponent: React.FC<Props> = (props) =>
    React.createElement(LazyComponent, props);
  NamedLazyComponent.displayName = displayName;
  return NamedLazyComponent;
};

export const AddClientModal = namedLazy('AddClientModal', () => import('./AddClientModal').then((module) => ({ default: module.AddClientModal })));
export const AddValeModal = namedLazy('AddValeModal', () => import('./AddValeModal').then((module) => ({ default: module.AddValeModal })));
export const AppointmentModal = namedLazy('AppointmentModal', () => import('./AppointmentModal').then((module) => ({ default: module.AppointmentModal })));
export const AuthScreen = namedLazy('AuthScreen', () => import('./AuthScreen').then((module) => ({ default: module.AuthScreen })));
export const BarberDashboard = namedLazy('BarberDashboard', () => import('./BarberDashboard').then((module) => ({ default: module.BarberDashboard })));
export const BarbershopBrandingSettings = namedLazy('BarbershopBrandingSettings', () => import('./BarbershopBrandingSettings').then((module) => ({ default: module.BarbershopBrandingSettings })));
export const DailySchedule = namedLazy('DailySchedule', () => import('./DailySchedule').then((module) => ({ default: module.DailySchedule })));
export const DashboardCharts = namedLazy('DashboardCharts', () => import('./DashboardCharts').then((module) => ({ default: module.DashboardCharts })));
export const LandingPage = namedLazy('LandingPage', () => import('./LandingPage').then((module) => ({ default: module.LandingPage })));
export const LoginScreen = namedLazy('LoginScreen', () => import('./LoginScreen').then((module) => ({ default: module.LoginScreen })));
export const MonthlySummary = namedLazy('MonthlySummary', () => import('./MonthlySummary').then((module) => ({ default: module.MonthlySummary })));
export const OwnerBarberProfileLinking = namedLazy('OwnerBarberProfileLinking', () => import('./OwnerBarberProfileLinking').then((module) => ({ default: module.OwnerBarberProfileLinking })));
export const OwnerBarbershopOnboarding = namedLazy('OwnerBarbershopOnboarding', () => import('./OwnerBarbershopOnboarding').then((module) => ({ default: module.OwnerBarbershopOnboarding })));
export const OwnerCatalogManager = namedLazy('OwnerCatalogManager', () => import('./OwnerCatalogManager').then((module) => ({ default: module.OwnerCatalogManager })));
export const LoyaltyPanel = namedLazy('LoyaltyPanel', () => import('./LoyaltyPanel').then((module) => ({ default: module.LoyaltyPanel })));
export const OwnerCommissions = namedLazy('OwnerCommissions', () => import('./OwnerCommissions').then((module) => ({ default: module.OwnerCommissions })));
export const OwnerSetupChecklist = namedLazy('OwnerSetupChecklist', () => import('./OwnerSetupChecklist').then((module) => ({ default: module.OwnerSetupChecklist })));
export const ReportModal = namedLazy('ReportModal', () => import('./ReportModal').then((module) => ({ default: module.ReportModal })));
export const SettingsModal = namedLazy('SettingsModal', () => import('./SettingsModal').then((module) => ({ default: module.SettingsModal })));
export const TourOverlay = namedLazy('TourOverlay', () => import('./TourOverlay').then((module) => ({ default: module.TourOverlay })));

export const ViewFallback = () => (
  <div className="min-h-screen flex items-center justify-center text-muted-foreground">
    Carregando...
  </div>
);

export const SectionFallback = () => (
  <div className="ui-owner-card mb-6 text-sm">
    Carregando...
  </div>
);
