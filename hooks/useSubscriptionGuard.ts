import { useTenantSubscription } from './useTenantSubscription';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';
import {
  SUBSCRIPTION_BLOCKED_MESSAGE,
  SUBSCRIPTION_BLOCKED_MESSAGE_APP,
  isSubscriptionBlocking
} from '../utils/subscription';
import { isPlayStoreAppSession } from '../utils/appRuntime';
import type { AuthSession } from '../services/authRepository';
import type { useAppUiState } from './useAppUiState';
import type { useAppointments } from './useAppointments';
import type { useOwnerNavigation } from './useOwnerNavigation';

// Assinatura: banner, bloqueio suave e abertura de agendamento protegida.
// Leitura indisponível = sem banner/bloqueio de tela (o servidor decide).
export function useSubscriptionGuard({
  authSession,
  isAuthLoading,
  isPublicBookingRoute,
  handleManagementNavigation,
  handleOpenAppointment,
  addToast
}: {
  authSession: AuthSession | null;
  isAuthLoading: boolean;
  isPublicBookingRoute: boolean;
  handleManagementNavigation: ReturnType<typeof useOwnerNavigation>['handleManagementNavigation'];
  handleOpenAppointment: ReturnType<typeof useAppointments>['handleOpenAppointment'];
  addToast: ReturnType<typeof useAppUiState>['addToast'];
}) {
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
      if (isPlayStoreAppSession()) {
        addToast(SUBSCRIPTION_BLOCKED_MESSAGE_APP, 'error');
        return;
      }
      addToast(SUBSCRIPTION_BLOCKED_MESSAGE, 'error');
      goToBillingPlans();
      return;
    }
    handleOpenAppointment();
  };

  return {
    subscriptionAccess,
    refreshSubscription,
    subscriptionBlocking,
    goToBillingPlans,
    handleOpenAppointmentGuarded
  };
}
