
import React from 'react';
import { generateId } from './utils';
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
import { AUTH_CALLBACK_PATH, AuthCallbackScreen } from './components/AuthCallbackScreen';
import { RESET_PASSWORD_PATH, ResetPasswordScreen } from './components/ResetPasswordScreen';
import { DashboardShell } from './components/DashboardShell';
import { Tabs } from './components/ui';
import { PlatformAdminPanel } from './components/PlatformAdminPanel';
import { SupportPanel } from './components/SupportPanel';
import { SubscriptionNoticeBanner } from './components/SubscriptionNoticeBanner';
import { useTenantSubscription } from './hooks/useTenantSubscription';
import { usePlatformAccess } from './hooks/usePlatformAccess';
import { buildOwnerBottomNavigationItems, buildOwnerNavigationItems } from './components/ownerNavigationItems';
import { OwnerManagementSection } from './components/OwnerManagementSection';
import { OwnerDailyView } from './components/OwnerDailyView';
import { SUBSCRIPTION_BLOCKED_MESSAGE, isSubscriptionBlocking } from './utils/subscription';
import {
  AddClientModal,
  AddValeModal,
  AppointmentModal,
  AuthScreen,
  BarberDashboard,
  LoginScreen,
  MonthlySummary,
  OwnerBarbershopOnboarding,
  OwnerCommissions,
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
  // Acesso aos painéis da plataforma — hooks/usePlatformAccess.ts
  const { isSuperAdmin, isSupportStaff } = usePlatformAccess({
    userId: authSession?.userId,
    isAuthLoading,
    isPublicBookingRoute
  });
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

  // Itens de navegação do dono — components/ownerNavigationItems.tsx
  const ownerNavigationItems = buildOwnerNavigationItems({ isSuperAdmin, isSupportStaff });
  const ownerBottomNavigationItems = buildOwnerBottomNavigationItems();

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

        <OwnerManagementSection
          activeOwnerSection={activeOwnerSection}
          activeManagementSection={activeManagementSection}
          handleManagementNavigation={handleManagementNavigation}
          authSession={authSession}
          isAuthLoading={isAuthLoading}
          ownerBarbershop={ownerBarbershop}
          isOwnerBarbershopLoading={isOwnerBarbershopLoading}
          isSavingOwnerBarbershop={isSavingOwnerBarbershop}
          ownerBarbershopError={ownerBarbershopError}
          ownerBarbershopSuccess={ownerBarbershopSuccess}
          ownerCatalogBarbers={ownerCatalogBarbers}
          ownerCatalogServices={ownerCatalogServices}
          isOwnerCatalogLoading={isOwnerCatalogLoading}
          ownerCatalogError={ownerCatalogError}
          subscriptionAccess={subscriptionAccess}
          refreshSubscription={refreshSubscription}
          goToBillingPlans={goToBillingPlans}
          handleSaveOwnerBarbershopBranding={handleSaveOwnerBarbershopBranding}
          handleUploadOwnerBarbershopBrandingImage={handleUploadOwnerBarbershopBrandingImage}
          handleSaveOwnerFinancialTimezone={handleSaveOwnerFinancialTimezone}
          handleSaveOwnerOperationalTimezone={handleSaveOwnerOperationalTimezone}
          handleCreateOwnerBarber={handleCreateOwnerBarber}
          handleUpdateOwnerBarber={handleUpdateOwnerBarber}
          handleRemoveOwnerBarber={handleRemoveOwnerBarber}
          handleUploadOwnerBarberPhoto={handleUploadOwnerBarberPhoto}
          handleCreateOwnerService={handleCreateOwnerService}
          handleUpdateOwnerService={handleUpdateOwnerService}
          handleRemoveOwnerService={handleRemoveOwnerService}
        />

        {viewMode === 'daily' && activeTab !== 'management' && (
          <OwnerDailyView
            activeTab={activeTab}
            ownerHomeView={ownerHomeView}
            subscriptionBlocking={subscriptionBlocking}
            handleOpenAppointmentGuarded={handleOpenAppointmentGuarded}
            handleOwnerNavigation={handleOwnerNavigation}
            handlePanelNavigation={handlePanelNavigation}
            clients={clients}
            settings={settings}
            userProfile={userProfile}
            activeShopName={activeShopName}
            ownerBarbershop={ownerBarbershop}
            authSession={authSession}
            selectedBarberFilter={selectedBarberFilter}
            setSelectedBarberFilter={setSelectedBarberFilter}
            selectedScheduleBarber={selectedScheduleBarber}
            setSelectedScheduleBarber={setSelectedScheduleBarber}
            appointments={appointments}
            isAppointmentsLoading={isAppointmentsLoading}
            appointmentsError={appointmentsError}
            scheduleBarberOptions={scheduleBarberOptions}
            filteredAppointments={filteredAppointments}
            handleEditAppointment={handleEditAppointment}
            handleAppointmentStatusChange={handleAppointmentStatusChange}
            handleCancelAppointment={handleCancelAppointment}
            operationalVales={operationalVales}
            valesAvailable={valesAvailable}
            barberFilterOptions={barberFilterOptions}
            selectedBarberLabel={selectedBarberLabel}
            chartClients={chartClients}
            filteredClients={filteredClients}
            filteredVales={filteredVales}
            stats={stats}
            handleEditClient={handleEditClient}
            handleDeleteClient={handleDeleteClient}
            handleDeleteVale={handleDeleteVale}
            handleDownloadDaily={handleDownloadDaily}
            selectedDate={selectedDate}
            setSelectedDate={setSelectedDate}
            financialDate={financialDate}
            setFinancialDate={setFinancialDate}
            financialTimezone={financialTimezone}
            changeDate={changeDate}
            setValeModalOpen={setValeModalOpen}
            setSettingsModalOpen={setSettingsModalOpen}
            setReportModalOpen={setReportModalOpen}
          />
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
