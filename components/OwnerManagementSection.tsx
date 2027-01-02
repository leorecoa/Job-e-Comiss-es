import React from 'react';
import { SettingsWorkspace } from './SettingsWorkspace';
import { TenantCommercialStateCard } from './TenantCommercialStateCard';
import { OwnerBillingPanel } from './OwnerBillingPanel';
import { AccountDeletionPanel } from './AccountDeletionPanel';
import { FinancialTimezoneSettings } from './FinancialTimezoneSettings';
import { OperationalTimezoneSettings } from './OperationalTimezoneSettings';
import { GoogleReviewsSettings } from './GoogleReviewsSettings';
import {
  BarbershopBrandingSettings,
  OwnerBarberProfileLinking,
  LoyaltyPanel,
  OwnerCatalogManager,
  OwnerSetupChecklist,
  SectionFallback
} from './lazyViews';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';
import type { AuthSession } from '../services/authRepository';
import type { BarberOption, Barbershop, Service } from '../types';
import type { ManagementSectionHash } from '../utils/ownerNavigation';
import type { useOwnerBarbershopCatalog } from '../hooks/useOwnerBarbershopCatalog';
import type { useOwnerBarbershopSetup } from '../hooks/useOwnerBarbershopSetup';
import type { useTenantSubscription } from '../hooks/useTenantSubscription';

type CatalogHandlers = Pick<
  ReturnType<typeof useOwnerBarbershopCatalog>,
  | 'handleCreateOwnerBarber' | 'handleUpdateOwnerBarber' | 'handleRemoveOwnerBarber'
  | 'handleUploadOwnerBarberPhoto' | 'handleCreateOwnerService'
  | 'handleUpdateOwnerService' | 'handleRemoveOwnerService'
>;
type SetupHandlers = Pick<
  ReturnType<typeof useOwnerBarbershopSetup>,
  | 'handleSaveOwnerBarbershopBranding' | 'handleUploadOwnerBarbershopBrandingImage'
  | 'handleSaveOwnerFinancialTimezone' | 'handleSaveOwnerOperationalTimezone'
>;

export type OwnerManagementSectionProps = CatalogHandlers & SetupHandlers & {
  activeOwnerSection: string;
  activeManagementSection: ManagementSectionHash;
  handleManagementNavigation: (section: ManagementSectionHash) => void;
  authSession: AuthSession | null;
  isAuthLoading: boolean;
  ownerBarbershop: Barbershop | null;
  isOwnerBarbershopLoading: boolean;
  isSavingOwnerBarbershop: boolean;
  ownerBarbershopError: string | null;
  ownerBarbershopSuccess: string | null;
  ownerCatalogBarbers: BarberOption[];
  ownerCatalogServices: Service[];
  isOwnerCatalogLoading: boolean;
  ownerCatalogError: string | null;
  subscriptionAccess: ReturnType<typeof useTenantSubscription>['subscriptionAccess'];
  refreshSubscription: ReturnType<typeof useTenantSubscription>['refreshSubscription'];
  goToBillingPlans: () => void;
};

// Seção de Gestão do dono: presença pública, prontidão, equipe, catálogo e
// plano. Composição idêntica à anterior, apenas fora do arquivo principal.
export const OwnerManagementSection: React.FC<OwnerManagementSectionProps> = ({
  activeOwnerSection,
  activeManagementSection,
  handleManagementNavigation,
  authSession,
  isAuthLoading,
  ownerBarbershop,
  isOwnerBarbershopLoading,
  isSavingOwnerBarbershop,
  ownerBarbershopError,
  ownerBarbershopSuccess,
  ownerCatalogBarbers,
  ownerCatalogServices,
  isOwnerCatalogLoading,
  ownerCatalogError,
  subscriptionAccess,
  refreshSubscription,
  goToBillingPlans,
  handleSaveOwnerBarbershopBranding,
  handleUploadOwnerBarbershopBrandingImage,
  handleSaveOwnerFinancialTimezone,
  handleSaveOwnerOperationalTimezone,
  handleCreateOwnerBarber,
  handleUpdateOwnerBarber,
  handleRemoveOwnerBarber,
  handleUploadOwnerBarberPhoto,
  handleCreateOwnerService,
  handleUpdateOwnerService,
  handleRemoveOwnerService
}) => (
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
          role={shouldUseLocalFallback ? 'owner' : authSession?.role ?? null}
          loading={isOwnerBarbershopLoading}
          saving={isSavingOwnerBarbershop}
          error={ownerBarbershopError}
          success={ownerBarbershopSuccess}
          onSave={handleSaveOwnerBarbershopBranding}
          onUploadImage={handleUploadOwnerBarbershopBrandingImage}
        />
        {authSession?.role === 'owner' && ownerBarbershop && (
          <GoogleReviewsSettings key={`google-reviews:${ownerBarbershop.id}`} barbershop={ownerBarbershop}
            featureAllowed={subscriptionAccess?.includesGoogleReviews} />
        )}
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
      loyalty={isSupabaseConfigured && !shouldUseLocalFallback && !isAuthLoading
        && authSession?.role === 'owner' && ownerBarbershop ? (
          <LoyaltyPanel key={`loyalty:${ownerBarbershop.id}`}
            barbershopId={ownerBarbershop.id} barbershopName={ownerBarbershop.name}
            active={activeOwnerSection === 'management'}
            canConfigure
            featureAllowed={subscriptionAccess?.includesLoyalty} />
        ) : undefined}
      accountContent={isSupabaseConfigured && !shouldUseLocalFallback && !isAuthLoading
        && authSession?.role === 'owner' ? (
          <AccountDeletionPanel role="owner" />
        ) : undefined}
      activeSection={activeManagementSection}
      onNavigate={handleManagementNavigation}
    />
  </React.Suspense>
</div>
);

// Nome de exibição estável para a pilha de componentes do monitoramento:
// em produção a minificação troca o nome da função e a tela some do alerta.
OwnerManagementSection.displayName = 'OwnerManagementSection';
