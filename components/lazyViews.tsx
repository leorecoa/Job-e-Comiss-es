import React from 'react';

export const AddClientModal = React.lazy(() => import('./AddClientModal').then((module) => ({ default: module.AddClientModal })));
export const AddValeModal = React.lazy(() => import('./AddValeModal').then((module) => ({ default: module.AddValeModal })));
export const AppointmentModal = React.lazy(() => import('./AppointmentModal').then((module) => ({ default: module.AppointmentModal })));
export const AuthScreen = React.lazy(() => import('./AuthScreen').then((module) => ({ default: module.AuthScreen })));
export const BarberDashboard = React.lazy(() => import('./BarberDashboard').then((module) => ({ default: module.BarberDashboard })));
export const BarbershopBrandingSettings = React.lazy(() => import('./BarbershopBrandingSettings').then((module) => ({ default: module.BarbershopBrandingSettings })));
export const DailySchedule = React.lazy(() => import('./DailySchedule').then((module) => ({ default: module.DailySchedule })));
export const DashboardCharts = React.lazy(() => import('./DashboardCharts').then((module) => ({ default: module.DashboardCharts })));
export const LandingPage = React.lazy(() => import('./LandingPage').then((module) => ({ default: module.LandingPage })));
export const LoginScreen = React.lazy(() => import('./LoginScreen').then((module) => ({ default: module.LoginScreen })));
export const MonthlySummary = React.lazy(() => import('./MonthlySummary').then((module) => ({ default: module.MonthlySummary })));
export const OwnerBarberProfileLinking = React.lazy(() => import('./OwnerBarberProfileLinking').then((module) => ({ default: module.OwnerBarberProfileLinking })));
export const OwnerBarbershopOnboarding = React.lazy(() => import('./OwnerBarbershopOnboarding').then((module) => ({ default: module.OwnerBarbershopOnboarding })));
export const OwnerCatalogManager = React.lazy(() => import('./OwnerCatalogManager').then((module) => ({ default: module.OwnerCatalogManager })));
export const LoyaltyPanel = React.lazy(() => import('./LoyaltyPanel').then((module) => ({ default: module.LoyaltyPanel })));
export const OwnerCommissions = React.lazy(() => import('./OwnerCommissions').then((module) => ({ default: module.OwnerCommissions })));
export const OwnerSetupChecklist = React.lazy(() => import('./OwnerSetupChecklist').then((module) => ({ default: module.OwnerSetupChecklist })));
export const ReportModal = React.lazy(() => import('./ReportModal').then((module) => ({ default: module.ReportModal })));
export const SettingsModal = React.lazy(() => import('./SettingsModal').then((module) => ({ default: module.SettingsModal })));
export const TourOverlay = React.lazy(() => import('./TourOverlay').then((module) => ({ default: module.TourOverlay })));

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
