import React from 'react';
import { PublicBookingPage } from './PublicBookingPage';
import { LoyaltyStampsPage } from './LoyaltyStampsPage';
import { LandingBookingDemo } from './LandingBookingDemo';
import { ToastContainer } from './Toast';
import { AuthCallbackScreen } from './AuthCallbackScreen';
import { ResetPasswordScreen } from './ResetPasswordScreen';
import { PlatformAdminPanel } from './PlatformAdminPanel';
import { SupportPanel } from './SupportPanel';
import {
  AuthScreen,
  BarberDashboard,
  LandingPage,
  LoginScreen,
  OwnerBarbershopOnboarding,
  ViewFallback
} from './lazyViews';
import { getInternalAuthView } from '../utils/appBootstrap';
import { getPublicAuthInitialMode, getSignupBackHref, shouldShowLandingPage } from '../utils/publicRoutes';
import { isPlayStoreAppSession } from '../utils/appRuntime';
import { resendConfirmationEmail } from '../services/authRepository';
import { getAuthErrorMessage } from '../utils/authErrorMessages';
import { logOperationalError } from '../utils/errorHandling';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';
import type { AuthSession } from '../services/authRepository';
import type { AppSettings, UserProfile } from '../types';
import type { useAppointments } from '../hooks/useAppointments';
import type { useAppUiState } from '../hooks/useAppUiState';
import type { useAuthSession } from '../hooks/useAuthSession';
import type { useOwnerBarbershopSetup } from '../hooks/useOwnerBarbershopSetup';
import type { useTenantSubscription } from '../hooks/useTenantSubscription';

export type AppRouteScreensProps = Pick<
  ReturnType<typeof useAppUiState>,
  'toasts' | 'removeToast' | 'addToast'
> & Pick<
  ReturnType<typeof useAppointments>,
  'appointments' | 'handleCreatePublicAppointment' | 'handleCreateBarberAppointment'
> & Pick<
  ReturnType<typeof useAuthSession>,
  | 'isAuthLoading' | 'authError' | 'handleLogin' | 'handleAuthSignIn'
  | 'handleAuthSignUp' | 'handleRequestPasswordReset' | 'handleLogout'
> & Pick<
  ReturnType<typeof useOwnerBarbershopSetup>,
  'handleCreateOwnerBarbershop' | 'handleCompleteOwnerBarbershopOnboarding'
> & {
  operationalBlockingMessage: string | null;
  isPublicBookingRoute: boolean;
  isAuthCallbackRoute: boolean;
  isResetPasswordRoute: boolean;
  isAdminRoute: boolean;
  isSupportRoute: boolean;
  isLoyaltyRoute?: boolean;
  publicBookingSlug: string | null;
  settings: AppSettings;
  userProfile: UserProfile | null;
  authSession: AuthSession | null;
  subscriptionAccess: ReturnType<typeof useTenantSubscription>['subscriptionAccess'];
};

// Telas de rota fora do painel do dono: agendamento público, autenticação,
// recuperação de senha, onboarding, painel do barbeiro, administração e
// suporte. Retorna null quando a rota é o painel do dono.
export const AppRouteScreens: React.FC<AppRouteScreensProps> = ({
  operationalBlockingMessage,
  isPublicBookingRoute,
  isAuthCallbackRoute,
  isResetPasswordRoute,
  isAdminRoute,
  isSupportRoute,
  isLoyaltyRoute,
  publicBookingSlug,
  settings,
  userProfile,
  authSession,
  subscriptionAccess,
  toasts,
  removeToast,
  addToast,
  appointments,
  handleCreatePublicAppointment,
  handleCreateBarberAppointment,
  isAuthLoading,
  authError,
  handleLogin,
  handleAuthSignIn,
  handleAuthSignUp,
  handleRequestPasswordReset,
  handleLogout,
  handleCreateOwnerBarbershop,
  handleCompleteOwnerBarbershopOnboarding
}) => {
if (operationalBlockingMessage) {
  return (
    <>
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      <div className="min-h-screen flex items-center justify-center px-4 text-foreground">
        <div className="ui-surface max-w-xl p-8 text-center">
          <p className="mb-3 text-xs font-bold uppercase tracking-widest text-[#b3261e]">Configuração indisponível</p>
          <h1 className="mb-3 text-2xl font-bold text-foreground">Sistema temporariamente indisponível</h1>
          <p className="text-sm text-muted-foreground">{operationalBlockingMessage}</p>
        </div>
      </div>
    </>
  );
}

if (isLoyaltyRoute) {
  return <LoyaltyStampsPage />;
}

if (isPublicBookingRoute && !publicBookingSlug) {
  // `/book` sem slug é a demonstração fictícia aberta pela página pública:
  // mesmo fluxo do agendamento real, dados fictícios e nenhuma reserva.
  // Link de barbearia continua em `/book/:slug`, incluindo o estado de
  // link expirado ou incompleto quando o slug não resolve.
  return <LandingBookingDemo />;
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
  const showLandingPage = shouldShowLandingPage({
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    internalAuthView,
    isPlayStoreAppSession: isPlayStoreAppSession()
  });
  if (showLandingPage) {
    return (
      <React.Suspense fallback={<ViewFallback />}>
        <LandingPage />
      </React.Suspense>
    );
  }
  return (
    <>
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      <React.Suspense fallback={<ViewFallback />}>
        <AuthScreen
          initialMode={getPublicAuthInitialMode(window.location.pathname)}
          signupBackHref={getSignupBackHref(window.location.pathname)}
          onSignIn={handleAuthSignIn}
          onSignUp={handleAuthSignUp}
          onRequestPasswordReset={handleRequestPasswordReset}
          onResendConfirmation={async (email) => {
            try {
              await resendConfirmationEmail(email);
            } catch (error) {
              logOperationalError('auth:resend-confirmation', error);
              throw new Error(getAuthErrorMessage(
                error,
                'Não foi possível reenviar o e-mail de confirmação. Tente novamente em alguns minutos.'
              ));
            }
          }}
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
          onLogout={() => handleLogout(false)}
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

  return null;
};
