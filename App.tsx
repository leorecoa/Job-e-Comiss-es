
import React from 'react';
import { formatCurrency, generateId } from './utils';
import { StatsCard } from './components/StatsCard';
import { OwnerValesList } from './components/OwnerValesList';
import { OwnerClientsList } from './components/OwnerClientsList';
import { OwnerTodayPanel } from './components/OwnerTodayPanel';
import { OwnerMessageQueue } from './components/OwnerMessageQueue';
import { getBarbershopPublicBookingPath } from './services/barbershopRepository';
import { PublicBookingPage } from './components/PublicBookingPage';
import { ToastContainer } from './components/Toast';
import { useAppUiState } from './hooks/useAppUiState';
import { useOwnerViewState } from './hooks/useOwnerViewState';
import { useOwnerDateSelection } from './hooks/useOwnerDateSelection';
import { useAuthSession } from './hooks/useAuthSession';
import { useOwnerBarbershopCatalog } from './hooks/useOwnerBarbershopCatalog';
import { useOwnerBarbershopSetup } from './hooks/useOwnerBarbershopSetup';
import { useAppointments } from './hooks/useAppointments';
import { useAppDataState } from './hooks/useAppDataState';
import { useClientsValesFinancial } from './hooks/useClientsValesFinancial';
import { useSplashScreen } from './hooks/useSplashScreen';
import { useAppTour } from './hooks/useAppTour';
import { useOwnerNavigation } from './hooks/useOwnerNavigation';
import { useDashboardIdentity } from './hooks/useDashboardIdentity';
import { isProductionWithoutSupabase, isSupabaseConfigured, shouldUseLocalFallback } from './lib/supabase';
import type { AuthSession } from './services/authRepository';
import { 
  Users, 
  DollarSign, 
  Settings, 
  MinusCircle, 
  TrendingUp, 
  Download, 
  Calendar,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Filter,
  FileText,
  Percent,
  Sun,
  ShieldCheck,
  LifeBuoy,
  MessageCircle,
} from 'lucide-react';
import { AUTH_CALLBACK_PATH, AuthCallbackScreen } from './components/AuthCallbackScreen';
import { RESET_PASSWORD_PATH, ResetPasswordScreen } from './components/ResetPasswordScreen';
import { DashboardShell, type DashboardNavigationItem } from './components/DashboardShell';
import { Button, InlineNotice, Skeleton, Surface, Tabs } from './components/ui';
import { SettingsWorkspace } from './components/SettingsWorkspace';
import { TenantCommercialStateCard } from './components/TenantCommercialStateCard';
import { OwnerBillingPanel } from './components/OwnerBillingPanel';
import { PlatformAdminPanel } from './components/PlatformAdminPanel';
import { getIsSuperAdmin } from './services/platformAdminRepository';
import { SupportPanel } from './components/SupportPanel';
import { getSupportRole } from './services/supportRepository';
import { SubscriptionNoticeBanner } from './components/SubscriptionNoticeBanner';
import { useTenantSubscription } from './hooks/useTenantSubscription';
import { SUBSCRIPTION_BLOCKED_MESSAGE, isSubscriptionBlocking } from './utils/subscription';
import { FinancialTimezoneSettings } from './components/FinancialTimezoneSettings';
import { OperationalTimezoneSettings } from './components/OperationalTimezoneSettings';
import {
  AddClientModal,
  AddValeModal,
  AppointmentModal,
  AuthScreen,
  BarberDashboard,
  BarbershopBrandingSettings,
  DailySchedule,
  DashboardCharts,
  LoginScreen,
  MonthlySummary,
  OwnerBarberProfileLinking,
  OwnerBarbershopOnboarding,
  OwnerCatalogManager,
  OwnerCommissions,
  OwnerSetupChecklist,
  ReportModal,
  SettingsModal,
  TourOverlay,
  SectionFallback,
  ViewFallback
} from './components/lazyViews';
import {
  getInternalAuthView,
  getOperationalBlockingMessage,
  getPublicBookingSlugFromPath,
  isOwnerOnboardingPath,
  normalizeSettings
} from './utils/appBootstrap';

// Re-exportados para manter compatibilidade com os testes que importam do App.
export {
  getInitialAppSettings,
  getInitialUserProfile,
  getInternalAuthView,
  getOperationalBlockingMessage,
  getPublicBookingSlugFromPath,
  getResolvedDashboardShopName,
  isOwnerOnboardingPath,
  scopeOwnerAppointmentToTenant
} from './utils/appBootstrap';
export type { InternalAuthView } from './utils/appBootstrap';

const App: React.FC<{ initialAuthSession?: AuthSession }> = ({ initialAuthSession }) => {
  const pathname = window.location.pathname;
  const publicBookingSlug = getPublicBookingSlugFromPath(pathname);
  const isPublicBookingRoute = pathname === '/book' || pathname === '/agendar' || pathname.startsWith('/book/');
  const isOnboardingRoute = isOwnerOnboardingPath(pathname);
  const isAuthCallbackRoute = pathname === AUTH_CALLBACK_PATH;
  const isResetPasswordRoute = pathname === RESET_PASSWORD_PATH;
  const isAdminRoute = pathname === '/admin';
  const isSupportRoute = pathname === '/suporte';

  // Tela de abertura (splash) — hooks/useSplashScreen.ts
  useSplashScreen();

  // Perfil, clientes, vales e configurações (estado e persistência local)
  // — hooks/useAppDataState.ts
  const {
    userProfile, setUserProfile, clients, setClients,
    vales, setVales, settings, setSettings
  } = useAppDataState();

  // -- View State -- (navegação e filtros: hooks/useOwnerViewState.ts)
  const {
    viewMode, setViewMode, activeTab, setActiveTab,
    activeManagementSection, setActiveManagementSection,
    selectedBarberFilter, setSelectedBarberFilter,
    selectedScheduleBarber, setSelectedScheduleBarber
  } = useOwnerViewState();
  
  // Estado de interface (modais, tour e notificações) — hooks/useAppUiState.ts
  const {
    isClientModalOpen, setClientModalOpen, editingClient, setEditingClient,
    isValeModalOpen, setValeModalOpen, isAppointmentModalOpen, setAppointmentModalOpen,
    editingAppointment, setEditingAppointment, isAppointmentReadOnly, setAppointmentReadOnly,
    isSettingsModalOpen, setSettingsModalOpen, isReportModalOpen, setReportModalOpen,
    isTourOpen, setTourOpen, isTourReopenRequested, setTourReopenRequested,
    toasts, addToast, removeToast
  } = useAppUiState();
  // Autenticação (sessão, entrada/cadastro e saída) — hooks/useAuthSession.ts
  const {
    authSession, setAuthSession, isAuthLoading, authError,
    handleLogin, handleAuthProfile, handleAuthSignIn, handleAuthSignUp, handleRequestPasswordReset, handleLogout
  } = useAuthSession({ initialAuthSession, setUserProfile, setSettings, addToast });
  // Barbearia do dono e catálogo (barbeiros/serviços) — hooks/useOwnerBarbershopCatalog.ts
  const {
    ownerBarbershop, setOwnerBarbershop, isOwnerBarbershopLoading,
    ownerBarbershopError, setOwnerBarbershopError,
    ownerBarbershopSuccess, setOwnerBarbershopSuccess,
    isSavingOwnerBarbershop, setSavingOwnerBarbershop,
    ownerCatalogBarbers, ownerCatalogServices,
    isOwnerCatalogLoading, ownerCatalogError,
    getOwnerCatalogBarbershopId,
    handleCreateOwnerBarber, handleUpdateOwnerBarber,
    handleUploadOwnerBarberPhoto, handleRemoveOwnerBarber,
    handleCreateOwnerService, handleUpdateOwnerService, handleRemoveOwnerService
  } = useOwnerBarbershopCatalog({
    authSession, isAuthLoading, isPublicBookingRoute,
    setSettings, setUserProfile, addToast
  });
  // Onboarding e branding da barbearia do dono — hooks/useOwnerBarbershopSetup.ts
  const {
    handleCreateOwnerBarbershop, handleCompleteOwnerBarbershopOnboarding,
    handleSaveOwnerBarbershopBranding, handleUploadOwnerBarbershopBrandingImage,
    handleSaveOwnerFinancialTimezone, handleSaveOwnerOperationalTimezone
  } = useOwnerBarbershopSetup({
    authSession, setAuthSession, handleAuthProfile,
    ownerBarbershop, setOwnerBarbershop,
    setOwnerBarbershopError, setOwnerBarbershopSuccess, setSavingOwnerBarbershop,
    setSettings, setUserProfile, addToast
  });
  // Seleção de data/mês operacional e financeiro — hooks/useOwnerDateSelection.ts
  const {
    selectedDate, setSelectedDate, financialTimezone,
    financialDate, selectedMonth, setFinancialDate, setSelectedMonth,
    changeDate
  } = useOwnerDateSelection({
    activeTab,
    shouldUseLocalFallback,
    authRole: authSession?.role,
    authBarbershopId: authSession?.barbershopId,
    ownerOperationalTimezone: ownerBarbershop?.operationalTimezone,
    ownerFinancialTimezone: ownerBarbershop?.financialTimezone
  });

  // Agenda/agendamentos (estado, carregamento e handlers) — hooks/useAppointments.ts
  const {
    appointments, isAppointmentsLoading, appointmentsError,
    scheduleBarberOptions, filteredAppointments,
    handleOpenAppointment, handleSaveAppointment, handleCreateBarberAppointment,
    handleCreatePublicAppointment, handleEditAppointment,
    handleAppointmentStatusChange, handleCancelAppointment
  } = useAppointments({
    authSession, isAuthLoading, isPublicBookingRoute, publicBookingSlug,
    settings, clients, setClients, setSettings,
    ownerOperationalTimezone: ownerBarbershop?.operationalTimezone,
    getOwnerCatalogBarbershopId,
    selectedDate, setSelectedDate,
    selectedScheduleBarber, setSelectedScheduleBarber,
    editingAppointment, setEditingAppointment,
    setAppointmentModalOpen, setAppointmentReadOnly, setSettingsModalOpen,
    addToast
  });

  // Navegação do dono (hash/redirect e handlers) — hooks/useOwnerNavigation.ts
  const {
    activeOwnerSection, handleOwnerNavigation, handleManagementNavigation
  } = useOwnerNavigation({
    viewMode, setViewMode, activeTab, setActiveTab,
    activeManagementSection, setActiveManagementSection,
    authSession, isAuthLoading,
    isPublicBookingRoute, isAuthCallbackRoute, isOnboardingRoute
  });

  // Subvisões de apresentação do redesign (etapa 5): Hoje/Agenda dividem a
  // seção de agendamentos e Vendas/Comissões dividem Relatórios. Sem rota
  // nova: o hash continua sendo o das seções existentes.
  const [ownerHomeView, setOwnerHomeView] = React.useState<'today' | 'agenda' | 'messages'>('agenda');
  const [reportsView, setReportsView] = React.useState<'sales' | 'commissions'>('sales');
  // Super Admin (fase 3): o atalho do painel global só aparece para quem
  // o servidor confirma em platform_admins; sem a migração 047, nunca.
  const [isSuperAdmin, setIsSuperAdmin] = React.useState(false);
  // Suporte (fase 4): atalho só para quem o servidor confirma como
  // super_admin/support; sem a migração 048, nunca aparece.
  const [isSupportStaff, setIsSupportStaff] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    if (!isSupabaseConfigured || shouldUseLocalFallback || isAuthLoading
      || !authSession?.userId || isPublicBookingRoute) {
      setIsSuperAdmin(false);
      setIsSupportStaff(false);
      return;
    }
    void getIsSuperAdmin().then((value) => { if (!cancelled) setIsSuperAdmin(value); });
    void getSupportRole().then((role) => {
      if (!cancelled) setIsSupportStaff(role !== null);
    });
    return () => { cancelled = true; };
  }, [authSession?.userId, isAuthLoading, isPublicBookingRoute]);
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

  // Assinatura (E3): banner, bloqueio suave e limite de barbeiros.
  // Leitura indisponível = sem banner/bloqueio de tela (servidor manda).
  const { subscriptionAccess, refreshSubscription } = useTenantSubscription({
    enabled: isSupabaseConfigured && !shouldUseLocalFallback && !isAuthLoading && !isPublicBookingRoute,
    role: authSession?.role,
    userId: authSession?.userId,
    barbershopId: authSession?.barbershopId
  });
  const subscriptionBlocking = Boolean(
    subscriptionAccess && isSubscriptionBlocking(subscriptionAccess.effectiveStatus)
  );
  const goToBillingPlans = () => handleManagementNavigation('#management-billing');
  const handleOpenAppointmentGuarded = () => {
    if (subscriptionBlocking) {
      addToast(SUBSCRIPTION_BLOCKED_MESSAGE, 'error');
      goToBillingPlans();
      return;
    }
    handleOpenAppointment();
  };

  // Tour guiado (abertura, conclusão e reabertura) — hooks/useAppTour.ts
  const {
    tourSteps, handleTourComplete, handleReopenTour
  } = useAppTour({
    userProfile, isPublicBookingRoute,
    authRole: authSession?.role, viewMode,
    isTourOpen, setTourOpen, isTourReopenRequested, setTourReopenRequested,
    setViewMode
  });

  // -- Derived State -- (rótulo do papel e nome da barbearia:
  // hooks/useDashboardIdentity.ts)
  const { roleBadgeLabel, activeShopName } = useDashboardIdentity({
    authRole: authSession?.role, ownerBarbershop, userProfile, settings
  });

  // Clientes, vales e financeiro (derivados e handlers)
  // — hooks/useClientsValesFinancial.ts
  const {
    operationalVales, valesAvailable, barberFilterOptions, selectedBarberLabel, chartClients,
    filteredClients, filteredVales, stats,
    handleSaveClient, handleEditClient, handleAddVale,
    handleDeleteClient, handleDeleteVale,
    handleDownloadRange, handleDownloadDaily
  } = useClientsValesFinancial({
    clients, setClients, vales, setVales, settings,
    selectedDate, financialDate, financialTimezone,
    selectedBarberFilter, setSelectedBarberFilter,
    editingClient, setEditingClient, setClientModalOpen,
    appointments, setEditingAppointment, setAppointmentModalOpen, setAppointmentReadOnly,
    activeShopName,
    barbershopId: ownerBarbershop?.id ?? authSession?.barbershopId,
    authRole: authSession?.role,
    addToast
  });

  // Mapeamento do redesign (etapa 5): Hoje e Agenda são subvisões da seção
  // de agendamentos; Vendas e Comissões são subvisões de Relatórios.
  // Vales, Relatórios e Gestão seguem na sidebar/gaveta, sem sumir.
  const ownerNavigationItems: DashboardNavigationItem[] = [
    { id: 'today', label: 'Hoje', description: 'Resumo do dia e próximos horários.', icon: <Sun size={18} /> },
    { id: 'appointments', label: 'Agenda', description: 'Acompanhe horários e operação do dia.', icon: <Calendar size={18} /> },
    { id: 'clients', label: 'Clientes', description: 'Consulte os atendimentos registrados.', icon: <Users size={18} /> },
    { id: 'commissions', label: 'Comissões', description: 'Comissão calculada por profissional no período.', icon: <Percent size={18} /> },
    { id: 'vales', label: 'Vales', description: 'Acompanhe os descontos registrados.', icon: <MinusCircle size={18} /> },
    { id: 'reports', label: 'Relatórios', description: 'Analise resultados e períodos anteriores.', icon: <BarChart3 size={18} /> },
    { id: 'management', label: 'Gestão', description: 'Configure presença pública, equipe e catálogo.', icon: <Settings size={18} /> },
    ...(isSuperAdmin ? [{ id: 'platform-admin', label: 'Administração', description: 'Visão global do sistema: barbearias, assinaturas e MRR.', icon: <ShieldCheck size={18} /> }] : []),
    ...(isSupportStaff ? [{ id: 'platform-support', label: 'Suporte', description: 'Atendimento: barbearias, diagnóstico de acesso e convites.', icon: <LifeBuoy size={18} /> }] : [])
  ];
  const ownerBottomNavigationItems: DashboardNavigationItem[] = [
    { id: 'today', label: 'Hoje', description: 'Resumo do dia e próximos horários.', icon: <Sun size={20} /> },
    { id: 'appointments', label: 'Agenda', description: 'Acompanhe horários e operação do dia.', icon: <Calendar size={20} /> },
    { id: 'clients', label: 'Clientes', description: 'Consulte os atendimentos registrados.', icon: <Users size={20} /> },
    { id: 'sales', label: 'Vendas', description: 'Faturamento e resultados do período.', icon: <DollarSign size={20} /> },
    { id: 'commissions', label: 'Comissões', description: 'Comissão calculada por profissional no período.', icon: <Percent size={20} /> }
  ];

  // Public Booking Route
  const operationalBlockingMessage = getOperationalBlockingMessage(isProductionWithoutSupabase);

  if (operationalBlockingMessage) {
    return (
      <>
        <ToastContainer toasts={toasts} removeToast={removeToast} />
        <div className="min-h-screen flex items-center justify-center px-4 text-foreground">
          <div className="ui-surface max-w-xl p-8 text-center">
            <p className="mb-3 text-xs font-bold uppercase tracking-widest text-red-300">Configuração indisponível</p>
            <h1 className="mb-3 text-2xl font-bold text-foreground">Supabase obrigatório em produção</h1>
            <p className="text-sm text-muted-foreground">{operationalBlockingMessage}</p>
          </div>
        </div>
      </>
    );
  }

  if (isPublicBookingRoute) {
    return (
      <>
        <ToastContainer toasts={toasts} removeToast={removeToast} />
        <PublicBookingPage //
          settings={settings}
          appointments={appointments}
          barbershopSlug={publicBookingSlug}
          userProfile={userProfile}
          onCreateAppointment={handleCreatePublicAppointment}
        />
      </>
    );
  }

  if (isAuthCallbackRoute) {
    return <AuthCallbackScreen loading={isAuthLoading} session={authSession} />;
  }

  if (isResetPasswordRoute) {
    return <ResetPasswordScreen loading={isAuthLoading} session={authSession} />;
  }

  const internalAuthView = getInternalAuthView(isAuthLoading, authSession, isSupabaseConfigured);

  if (internalAuthView === 'loading') {
    return (
      <>
        <ToastContainer toasts={toasts} removeToast={removeToast} />
        <div className="min-h-screen flex items-center justify-center text-muted-foreground">
          Validando sessão...
        </div>
      </>
    );
  }

  if (internalAuthView === 'auth') {
    return (
      <>
        <ToastContainer toasts={toasts} removeToast={removeToast} />
        <React.Suspense fallback={<ViewFallback />}>
          <AuthScreen
            onSignIn={handleAuthSignIn}
            onSignUp={handleAuthSignUp}
            onRequestPasswordReset={handleRequestPasswordReset}
            loading={isAuthLoading}
            error={authError}
          />
        </React.Suspense>
      </>
    );
  }

  if (isAdminRoute && authSession) {
    return (
      <>
        <ToastContainer toasts={toasts} removeToast={removeToast} />
        <PlatformAdminPanel />
      </>
    );
  }

  if (isSupportRoute && authSession) {
    return (
      <>
        <ToastContainer toasts={toasts} removeToast={removeToast} />
        <SupportPanel />
      </>
    );
  }

  if (internalAuthView === 'owner-onboarding' && authSession?.role === 'owner') {
    return (
      <>
        <ToastContainer toasts={toasts} removeToast={removeToast} />
        <React.Suspense fallback={<ViewFallback />}>
          <OwnerBarbershopOnboarding
            authSession={authSession}
            onCreate={handleCreateOwnerBarbershop}
            onComplete={handleCompleteOwnerBarbershopOnboarding}
          />
        </React.Suspense>
      </>
    );
  }

  if (internalAuthView === 'barber-dashboard' && authSession?.role === 'barber') {
    return (
      <>
        <ToastContainer toasts={toasts} removeToast={removeToast} />
        <React.Suspense fallback={<ViewFallback />}>
          <BarberDashboard
            remote={!shouldUseLocalFallback}
            authSession={authSession}
            appointments={appointments}
            settings={settings}
            onCreateAppointment={handleCreateBarberAppointment}
            subscriptionAccess={subscriptionAccess}
            addToast={addToast}
            onSignOut={handleLogout}
          />
        </React.Suspense>
      </>
    );
  }

  // If not authenticated (local storage mode), show the local setup screen.
  if (!userProfile) return (
    <>
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      <React.Suspense fallback={<ViewFallback />}>
        <LoginScreen onLogin={handleLogin} />
      </React.Suspense>
    </>
  );

  return (
    <div className="font-sans selection:bg-gold-500/30">
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      
      {isTourOpen && (
        <React.Suspense fallback={null}>
          <TourOverlay steps={tourSteps} isOpen={isTourOpen} onComplete={handleTourComplete} />
        </React.Suspense>
      )}
      {isReportModalOpen && (
        <React.Suspense fallback={null}>
          <ReportModal isOpen={isReportModalOpen} onClose={() => setReportModalOpen(false)} onDownload={handleDownloadRange} initialDate={financialDate} financialTimezone={financialTimezone} />
        </React.Suspense>
      )}

      <DashboardShell
        barbershopName={activeShopName}
        userName={userProfile.ownerName}
        roleLabel={roleBadgeLabel}
        activeItemId={activeSidebarItemId}
        items={ownerNavigationItems}
        bottomItems={ownerBottomNavigationItems}
        activeBottomItemId={activeBottomItemId}
        onNavigate={handlePanelNavigation}
        onLogout={() => handleLogout(false)}
        headerAction={(
          <button
                type="button"
                onClick={handleReopenTour}
                className="ui-dashboard-help"
              >
                Ajuda
              </button>
        )}
      >
        
        {subscriptionAccess && !(activeOwnerSection === 'management' && activeManagementSection === '#management-billing') && (
          <SubscriptionNoticeBanner
            effectiveStatus={subscriptionAccess.effectiveStatus}
            trialEndsAt={subscriptionAccess.trialEndsAt}
            graceUntil={subscriptionAccess.graceUntil}
            onAction={goToBillingPlans}
          />
        )}

        <div hidden={activeOwnerSection !== 'management'}>
          <React.Suspense fallback={<SectionFallback />}>
            <SettingsWorkspace
              commercialStateContent={isSupabaseConfigured && !shouldUseLocalFallback && !isAuthLoading
                && authSession?.role === 'owner' && authSession.userId && authSession.barbershopId ? (
                  <>
                    <OwnerBillingPanel active={activeOwnerSection === 'management'}
                      userId={authSession.userId} barbershopId={authSession.barbershopId}
                      activeBarberCount={ownerCatalogBarbers.filter((barber) => barber.active !== false).length}
                      onSubscriptionChange={refreshSubscription} />
                    <div className="mt-6">
                      <TenantCommercialStateCard active={activeOwnerSection === 'management'}
                        userId={authSession.userId} barbershopId={authSession.barbershopId}
                        refreshKey={subscriptionAccess?.effectiveStatus ?? ''} />
                    </div>
                  </>
                ) : undefined}
              publicPresence={(
                <>
                <BarbershopBrandingSettings
                  barbershop={ownerBarbershop}
                  role={authSession?.role || 'owner'}
                  loading={isOwnerBarbershopLoading}
                  saving={isSavingOwnerBarbershop}
                  error={ownerBarbershopError}
                  success={ownerBarbershopSuccess}
                  onSave={handleSaveOwnerBarbershopBranding}
                  onUploadImage={handleUploadOwnerBarbershopBrandingImage}
                />
                {!shouldUseLocalFallback && authSession?.role === 'owner' && ownerBarbershop && (
                  <FinancialTimezoneSettings key={ownerBarbershop.id} barbershop={ownerBarbershop}
                    onSave={handleSaveOwnerFinancialTimezone} />
                )}
                {!shouldUseLocalFallback && authSession?.role === 'owner' && ownerBarbershop && (
                  <OperationalTimezoneSettings key={`operational:${ownerBarbershop.id}`} barbershop={ownerBarbershop}
                    onSave={handleSaveOwnerOperationalTimezone} />
                )}
                </>
              )}
              readiness={(
                <OwnerSetupChecklist
                  role={authSession?.role || 'owner'}
                  authSession={authSession}
                  barbershop={ownerBarbershop}
                  barbers={ownerCatalogBarbers}
                  services={ownerCatalogServices}
                />
              )}
              team={(
                <OwnerBarberProfileLinking
                  role={authSession?.role || 'owner'}
                  barbers={ownerCatalogBarbers}
                  invitationContext={`${authSession?.userId || ''}:${authSession?.barbershopId || ''}`}
                  invitationActive={activeOwnerSection === 'management' && activeManagementSection === '#management-team'}
                  onActivateInvitation={() => handleManagementNavigation('#management-team')}
                />
              )}
              catalog={(
                <OwnerCatalogManager
                  barbers={ownerCatalogBarbers}
                  services={ownerCatalogServices}
                  loading={isOwnerCatalogLoading}
                  error={ownerCatalogError}
                  barberLimit={subscriptionAccess?.maxBarbers ?? null}
                  planName={subscriptionAccess?.planName ?? null}
                  onUpgradePlan={goToBillingPlans}
                  onCreateBarber={handleCreateOwnerBarber}
                  onUpdateBarber={handleUpdateOwnerBarber}
                  onRemoveBarber={handleRemoveOwnerBarber}
                  onUploadBarberPhoto={shouldUseLocalFallback ? undefined : handleUploadOwnerBarberPhoto}
                  onCreateService={handleCreateOwnerService}
                  onUpdateService={handleUpdateOwnerService}
                  onRemoveService={handleRemoveOwnerService}
                />
              )}
              activeSection={activeManagementSection}
              onNavigate={handleManagementNavigation}
            />
          </React.Suspense>
        </div>

        {viewMode === 'daily' && activeTab !== 'management' && (
          <div className="animate-slide-in">
             <div className="ui-owner-toolbar flex flex-col md:flex-row justify-between items-center gap-4 mb-6">
                 <div id="tour-actions" className="flex gap-2 w-full md:w-auto">
                    <button onClick={handleOpenAppointmentGuarded} disabled={subscriptionBlocking}
                      title={subscriptionBlocking ? SUBSCRIPTION_BLOCKED_MESSAGE : undefined}
                      className="ui-button ui-button-secondary flex-1 md:flex-none">
                        <Calendar size={18} /> Agendar
                    </button>
                    <button
                      onClick={() => setValeModalOpen(true)}
                      disabled={!valesAvailable}
                      title={!valesAvailable ? 'Vales ainda não foram ativados neste ambiente.' : undefined}
                      className="ui-button ui-button-secondary flex-1 md:flex-none"
                    >
                        <MinusCircle size={18} /> Vale
                    </button>
                    <button id="tour-settings-btn" onClick={() => setSettingsModalOpen(true)} className="ui-button ui-button-secondary shrink-0">
                        <Settings size={18} />
                    </button>
                </div>

                <div id="tour-filters" className="flex gap-2 w-full md:w-auto items-center overflow-x-auto pb-2 md:pb-0 no-scrollbar">
                    <button onClick={() => handleOwnerNavigation('reports')} className="ui-owner-toolbar-button px-4 py-2.5 rounded-xl shrink-0">
                        <BarChart3 size={18} />
                    </button>
                    {activeTab === 'clients' && !shouldUseLocalFallback && (
                      <span className="shrink-0 text-xs font-semibold text-muted-foreground">Data de conclusão</span>
                    )}
                    <div className="ui-owner-date-control flex items-center rounded-xl p-0.5 flex-1 justify-between md:flex-none min-w-[140px]" id="tour-date-picker">
                        <button type="button" aria-label="Dia anterior" onClick={() => changeDate(-1)} className="p-2"><ChevronLeft size={20} aria-hidden="true" /></button>
                        <input aria-label={activeTab === 'clients' && !shouldUseLocalFallback ? 'Data de conclusão' : 'Data operacional'} type="date" value={activeTab === 'clients' && !shouldUseLocalFallback ? financialDate : selectedDate} onChange={(e) => activeTab === 'clients' && !shouldUseLocalFallback ? setFinancialDate(e.target.value) : setSelectedDate(e.target.value)} className="ui-owner-date-input text-sm text-center w-full md:w-32" />
                        <button type="button" aria-label="Próximo dia" onClick={() => changeDate(1)} className="p-2"><ChevronRight size={20} aria-hidden="true" /></button>
                    </div>
                    {barberFilterOptions.length > 1 && (
                        <div className="relative shrink-0">
                            <Filter size={16} className="ui-owner-filter-icon absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <select
                                value={selectedBarberFilter}
                                onChange={(e) => setSelectedBarberFilter(e.target.value)}
                                className="ui-owner-filter text-sm rounded-xl pl-9 pr-3 py-2.5 appearance-none min-w-[180px]"
                            >
                                {barberFilterOptions.map((barber) => (
                                    <option key={barber.id} value={barber.id}>
                                        {barber.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                    {/* Botão Baixar Relatório Diário */}
                    <button 
                        onClick={handleDownloadDaily}
                        className="ui-button ui-button-secondary shrink-0"
                        title="Baixar Relatório do Dia (PDF)"
                    >
                        <FileText size={18} />
                    </button>
                    {/* Botão Baixar Relatório por Período */}
                    <button 
                        onClick={() => setReportModalOpen(true)} 
                        className="ui-button ui-button-secondary shrink-0"
                        title="Exportar Dados (PDF/Excel)"
                    >
                        <Download size={18} />
                    </button>
                </div>
             </div>
             
             {activeTab === 'appointments' && ownerHomeView === 'messages' ? (
               <OwnerMessageQueue
                 barbershopId={ownerBarbershop?.id ?? authSession?.barbershopId ?? 'local'}
                 barbershopName={activeShopName}
                 bookingUrl={ownerBarbershop?.slug ? `${window.location.origin}${getBarbershopPublicBookingPath(ownerBarbershop.slug)}` : undefined}
                 appointments={appointments}
                 clients={clients}
                 timezone={ownerBarbershop?.operationalTimezone ?? undefined}
               />
             ) : activeTab === 'appointments' && ownerHomeView === 'today' ? (
               <OwnerTodayPanel
                 ownerName={userProfile.ownerName}
                 clients={clients}
                 vales={operationalVales}
                 valesAvailable={valesAvailable}
                 appointments={appointments}
                 commissionRate={settings.commissionRate}
                 financialDate={financialDate}
                 financialTimezone={financialTimezone}
                 operationalDateKey={selectedDate}
                 operationalTimezone={ownerBarbershop?.operationalTimezone}
                 remoteOwner={!shouldUseLocalFallback}
                 selectedBarberFilter={selectedBarberFilter}
                 loading={isAppointmentsLoading}
                 error={appointmentsError}
                 onRetry={() => window.location.reload()}
                 onNewAppointment={handleOpenAppointmentGuarded}
                 newAppointmentDisabled={subscriptionBlocking}
                 newAppointmentDisabledReason={SUBSCRIPTION_BLOCKED_MESSAGE}
                 onOpenAgenda={() => handlePanelNavigation('appointments')}
                 onOpenMessages={() => handlePanelNavigation('messages')}
               />
             ) : (
             <>
             {/* New Dashboard Charts */}
             <div className="mb-6">
                <React.Suspense fallback={<SectionFallback />}>
                  <DashboardCharts clients={chartClients} financialTimezone={financialTimezone} />
                </React.Suspense>
             </div>

             {!shouldUseLocalFallback && activeTab !== 'clients' && (
               <label className="mb-4 flex items-center gap-2 text-sm text-foreground">
                 Data financeira
                 <input aria-label="Data financeira" type="date" className="ui-input w-auto" value={financialDate} onChange={event => setFinancialDate(event.target.value)} />
               </label>
             )}
             <div id="tour-stats" className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                <StatsCard title="Atendimentos" value={stats.totalClients.toString()} icon={<Users size={20} />} />
                <StatsCard title="Faturamento bruto" value={formatCurrency(stats.totalSales)} icon={<DollarSign size={20} />} colorClass="ui-owner-metric" />
                <StatsCard title="Saldo estimado de comissão" value={formatCurrency(stats.netCommission)} subtitle="Comissão calculada menos vales" icon={<TrendingUp size={20} />} colorClass="ui-owner-metric" />
             </div>

              <div className="mb-6 rounded-2xl border border-blue-500/20 bg-blue-500/10 p-4 text-sm text-blue-100">
                Os valores de comissão são calculados a partir dos atendimentos registrados. Este painel não confirma pagamento de repasse.
              </div>

              {/* Lists */}
              {activeTab === 'appointments' && isAppointmentsLoading && (
                <div className="ui-schedule-loading" role="status" aria-live="polite" aria-busy="true">
                  <span className="ui-today-loading-label">Carregando agenda online…</span>
                  <Skeleton height="4rem" />
                  <Skeleton height="7rem" />
                  <Skeleton height="7rem" />
                </div>
              )}
              {activeTab === 'appointments' && appointmentsError && (
                <InlineNotice tone="error" className="ui-today-error mb-4">
                  <span>{appointmentsError}</span>
                  <Button variant="secondary" size="sm" type="button" onClick={() => window.location.reload()}>
                    Tentar novamente
                  </Button>
                </InlineNotice>
              )}
              <div className={activeTab === 'appointments' ? 'ui-schedule-host' : 'ui-owner-list overflow-hidden'}>
                 <div className="min-h-[200px]">
                    {activeTab === 'appointments' ? (
                      <React.Suspense fallback={<SectionFallback />}>
                        <DailySchedule
                          remoteOwner={!shouldUseLocalFallback}
                          operationalTimezone={ownerBarbershop?.operationalTimezone}
                          appointments={filteredAppointments}
                          selectedDate={selectedDate}
                          selectedBarber={selectedScheduleBarber}
                          barberOptions={scheduleBarberOptions}
                          onDateChange={setSelectedDate}
                          onBarberChange={setSelectedScheduleBarber}
                          onNew={handleOpenAppointmentGuarded}
                          newAppointmentDisabled={subscriptionBlocking}
                          newAppointmentDisabledReason={SUBSCRIPTION_BLOCKED_MESSAGE}
                          onEdit={handleEditAppointment}
                          onStatusChange={handleAppointmentStatusChange}
                          onCancel={handleCancelAppointment}
                        />
                      </React.Suspense>
                    ) : activeTab === 'clients' ? (
                        <OwnerClientsList
                          clients={filteredClients}
                          allClients={clients}
                          appointments={appointments}
                          selectedBarberFilter={selectedBarberFilter}
                          selectedBarberLabel={selectedBarberLabel}
                          financialTimezone={financialTimezone}
                          useLocalFallback={shouldUseLocalFallback}
                          onEditClient={handleEditClient}
                          onDeleteClient={handleDeleteClient}
                        />
                    ) : activeTab === 'vales' && !valesAvailable ? (
                        <InlineNotice tone="info" title="Vales indisponíveis no ambiente online">
                          A persistência de vales ainda não foi ativada neste ambiente. Nenhum vale será incluído nos totais ou relatórios até a ativação.
                        </InlineNotice>
                    ) : (
                        <OwnerValesList
                          vales={filteredVales}
                          selectedBarberFilter={selectedBarberFilter}
                          selectedBarberLabel={selectedBarberLabel}
                          onDeleteVale={handleDeleteVale}
                          valesAvailable={valesAvailable}
                          reverseMode={!shouldUseLocalFallback}
                        />
                    )}
                </div>
             </div>
             </>
             )}
          </div>
        )}

        {viewMode === 'monthly' && (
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
                  barbershopId={ownerBarbershop?.id ?? authSession?.barbershopId ?? 'local'}
                  onBack={() => handlePanelNavigation('appointments')}
                />
              ) : (
                <MonthlySummary clients={clients} vales={operationalVales} valesAvailable={valesAvailable} settings={settings} onBack={() => handleOwnerNavigation('appointments')} selectedMonth={selectedMonth} onMonthChange={setSelectedMonth} financialTimezone={financialTimezone} />
              )}
            </React.Suspense>
          </>
        )}
      </DashboardShell>

      <React.Suspense fallback={null}>
        {isClientModalOpen && (
          <AddClientModal isOpen={isClientModalOpen} onClose={() => setClientModalOpen(false)} settings={settings} onSave={handleSaveClient} initialData={editingClient} />
        )}
        {isValeModalOpen && valesAvailable && (
          <AddValeModal isOpen={isValeModalOpen} onClose={() => setValeModalOpen(false)} onAdd={handleAddVale} settings={settings} remoteMode={!shouldUseLocalFallback} />
        )}
        {isSettingsModalOpen && (
          <SettingsModal
            isOpen={isSettingsModalOpen}
            onClose={() => setSettingsModalOpen(false)}
            settings={settings}
            onSave={(nextSettings) => setSettings(normalizeSettings(
              isSupabaseConfigured
                ? { ...nextSettings, barbers: settings.barbers, services: settings.services }
                : nextSettings
            ))}
            userProfile={userProfile}
            clients={clients}
            vales={operationalVales}
            appointments={appointments}
            manageCatalogRemotely={isSupabaseConfigured}
            allowLocalBackupRestore={shouldUseLocalFallback}
          />
        )}
        {isAppointmentModalOpen && (
          <AppointmentModal
            isOpen={isAppointmentModalOpen}
            onClose={() => { setAppointmentModalOpen(false); setEditingAppointment(null); setAppointmentReadOnly(false); }}
            onSave={handleSaveAppointment}
            settings={settings}
            selectedDate={selectedDate}
            selectedBarber={shouldUseLocalFallback ? selectedScheduleBarber : ''}
            selectedBarberId={shouldUseLocalFallback ? undefined : selectedScheduleBarber}
            initialData={editingAppointment}
            createId={generateId}
            readOnly={isAppointmentReadOnly}
            remoteOwner={!shouldUseLocalFallback}
            operationalTimezone={ownerBarbershop?.operationalTimezone}
          />
        )}
      </React.Suspense>
    </div>
  );
};

export default App;
