import React from 'react';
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
import { AUTH_CALLBACK_PATH } from './components/AuthCallbackScreen';
import { RESET_PASSWORD_PATH } from './components/ResetPasswordScreen';
import { DashboardShell } from './components/DashboardShell';
import { SubscriptionNoticeBanner } from './components/SubscriptionNoticeBanner';
import { usePlatformAccess } from './hooks/usePlatformAccess';
import { useOwnerPanelNavigation } from './hooks/useOwnerPanelNavigation';
import { useSubscriptionGuard } from './hooks/useSubscriptionGuard';
import { buildOwnerBottomNavigationItems, buildOwnerNavigationItems } from './components/ownerNavigationItems';
import { OwnerManagementSection } from './components/OwnerManagementSection';
import { OwnerDailyView } from './components/OwnerDailyView';
import { OwnerReportsView } from './components/OwnerReportsView';
import { OwnerModals } from './components/OwnerModals';
import { AppRouteScreens } from './components/AppRouteScreens';
import { getInternalAuthView, getOperationalBlockingMessage, getPublicBookingSlugFromPath, isOwnerOnboardingPath } from './utils/appBootstrap';

// Re-exportados para manter compatibilidade com os testes que importam do App.
export {
  getInitialAppSettings, getInitialUserProfile, getInternalAuthView,
  getOperationalBlockingMessage, getPublicBookingSlugFromPath,
  getResolvedDashboardShopName, isOwnerOnboardingPath, scopeOwnerAppointmentToTenant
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
  const isLoyaltyRoute = pathname === '/selos' || pathname.startsWith('/selos/');

  const { userProfile, setUserProfile, clients, setClients, vales, setVales, settings, setSettings } = useAppDataState();

  const {
    viewMode, setViewMode, activeTab, setActiveTab,
    ownerHomeView, setOwnerHomeView, reportsView, setReportsView,
    activeManagementSection, setActiveManagementSection,
    selectedBarberFilter, setSelectedBarberFilter,
    selectedScheduleBarber, setSelectedScheduleBarber
  } = useOwnerViewState();
  
  const {
    isClientModalOpen, setClientModalOpen, editingClient, setEditingClient,
    isValeModalOpen, setValeModalOpen, isAppointmentModalOpen, setAppointmentModalOpen,
    editingAppointment, setEditingAppointment, isAppointmentReadOnly, setAppointmentReadOnly,
    isSettingsModalOpen, setSettingsModalOpen, isReportModalOpen, setReportModalOpen,
    isTourOpen, setTourOpen, isTourReopenRequested, setTourReopenRequested,
    toasts, addToast, removeToast
  } = useAppUiState();
  const {
    authSession, setAuthSession, isAuthLoading, authError,
    handleLogin, handleAuthProfile, handleAuthSignIn, handleAuthSignUp, handleRequestPasswordReset, handleLogout
  } = useAuthSession({ initialAuthSession, setUserProfile, setSettings, addToast });
  // A cortina da abertura só abre com a sessão inicial resolvida.
  useSplashScreen(!isAuthLoading);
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
  const { activeOwnerSection, handleOwnerNavigation, handleOwnerRouteNavigation, handleManagementNavigation } = useOwnerNavigation({
    viewMode, setViewMode, activeTab, setActiveTab, setOwnerHomeView, setReportsView,
    activeManagementSection, setActiveManagementSection,
    authSession, isAuthLoading,
    isPublicBookingRoute, isAuthCallbackRoute, isOnboardingRoute
  });

  const { isSuperAdmin, isSupportStaff } = usePlatformAccess({
    userId: authSession?.userId,
    isAuthLoading,
    isPublicBookingRoute
  });
  const { handlePanelNavigation, activeSidebarItemId, activeBottomItemId } = useOwnerPanelNavigation({
    viewMode, activeTab, ownerHomeView, reportsView, activeManagementSection, handleOwnerRouteNavigation
  });

  const {
    subscriptionAccess, refreshSubscription, subscriptionBlocking,
    goToBillingPlans, handleOpenAppointmentGuarded
  } = useSubscriptionGuard({
    authSession, isAuthLoading, isPublicBookingRoute,
    handleManagementNavigation, handleOpenAppointment, addToast
  });

  const { tourSteps, handleTourComplete, handleReopenTour } = useAppTour({
    userProfile, isPublicBookingRoute,
    authRole: authSession?.role, viewMode,
    isTourOpen, setTourOpen, isTourReopenRequested, setTourReopenRequested,
    navigateToAgenda: () => handlePanelNavigation('appointments')
  });

  // hooks/useDashboardIdentity.ts)
  const { roleBadgeLabel, activeShopName } = useDashboardIdentity({
    authRole: authSession?.role, ownerBarbershop, userProfile, settings
  });

  // Clientes, vales e financeiro (derivados e handlers)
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

  const ownerNavigationItems = buildOwnerNavigationItems({ isSuperAdmin, isSupportStaff });
  const ownerBottomNavigationItems = buildOwnerBottomNavigationItems();

  const operationalBlockingMessage = getOperationalBlockingMessage(isProductionWithoutSupabase);
  const internalAuthView = getInternalAuthView(isAuthLoading, authSession, isSupabaseConfigured);
  const isRouteScreen = Boolean(operationalBlockingMessage) || isPublicBookingRoute || isLoyaltyRoute
    || isAuthCallbackRoute || isResetPasswordRoute
    || (isAdminRoute && Boolean(authSession)) || (isSupportRoute && Boolean(authSession))
    || internalAuthView !== 'owner-dashboard' || !userProfile;
  if (isRouteScreen) return (
    <AppRouteScreens
      operationalBlockingMessage={operationalBlockingMessage}
      isPublicBookingRoute={isPublicBookingRoute}
      isAuthCallbackRoute={isAuthCallbackRoute}
      isResetPasswordRoute={isResetPasswordRoute}
      isAdminRoute={isAdminRoute}
      isSupportRoute={isSupportRoute}
      isLoyaltyRoute={isLoyaltyRoute}
      publicBookingSlug={publicBookingSlug}
      settings={settings}
      userProfile={userProfile}
      authSession={authSession}
      subscriptionAccess={subscriptionAccess}
      toasts={toasts}
      removeToast={removeToast}
      addToast={addToast}
      appointments={appointments}
      handleCreatePublicAppointment={handleCreatePublicAppointment}
      handleCreateBarberAppointment={handleCreateBarberAppointment}
      isAuthLoading={isAuthLoading}
      authError={authError}
      handleLogin={handleLogin}
      handleAuthSignIn={handleAuthSignIn}
      handleAuthSignUp={handleAuthSignUp}
      handleRequestPasswordReset={handleRequestPasswordReset}
      handleLogout={handleLogout}
      handleCreateOwnerBarbershop={handleCreateOwnerBarbershop}
      handleCompleteOwnerBarbershopOnboarding={handleCompleteOwnerBarbershopOnboarding}
    />
  );

  return (
    <div className="font-sans selection:bg-accent-500/30">
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      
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
          <OwnerReportsView
            reportsView={reportsView}
            handlePanelNavigation={handlePanelNavigation}
            handleOwnerNavigation={handleOwnerNavigation}
            clients={clients}
            settings={settings}
            ownerBarbershop={ownerBarbershop}
            authSession={authSession}
            operationalVales={operationalVales}
            valesAvailable={valesAvailable}
            selectedMonth={selectedMonth}
            setSelectedMonth={setSelectedMonth}
            financialTimezone={financialTimezone}
          />
        )}
      </DashboardShell>

      <OwnerModals
        isClientModalOpen={isClientModalOpen}
        setClientModalOpen={setClientModalOpen}
        editingClient={editingClient}
        isValeModalOpen={isValeModalOpen}
        setValeModalOpen={setValeModalOpen}
        isSettingsModalOpen={isSettingsModalOpen}
        setSettingsModalOpen={setSettingsModalOpen}
        isAppointmentModalOpen={isAppointmentModalOpen}
        setAppointmentModalOpen={setAppointmentModalOpen}
        editingAppointment={editingAppointment}
        setEditingAppointment={setEditingAppointment}
        isAppointmentReadOnly={isAppointmentReadOnly}
        setAppointmentReadOnly={setAppointmentReadOnly}
        operationalVales={operationalVales}
        valesAvailable={valesAvailable}
        handleSaveClient={handleSaveClient}
        handleAddVale={handleAddVale}
        appointments={appointments}
        handleSaveAppointment={handleSaveAppointment}
        setSettings={setSettings}
        selectedDate={selectedDate}
        settings={settings}
        userProfile={userProfile}
        clients={clients}
        ownerBarbershop={ownerBarbershop}
        selectedScheduleBarber={selectedScheduleBarber}
        handleDownloadRange={handleDownloadRange}
        financialDate={financialDate}
        financialTimezone={financialTimezone}
        tourSteps={tourSteps}
        handleTourComplete={handleTourComplete}
        isTourOpen={isTourOpen}
        isReportModalOpen={isReportModalOpen}
        setReportModalOpen={setReportModalOpen}
      />
    </div>
  );
};

export default App;
