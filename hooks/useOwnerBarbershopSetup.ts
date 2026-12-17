import type { Dispatch, SetStateAction } from 'react';
import type { AppSettings, Barbershop, UserProfile } from '../types';
import { resolveOwnerScopedBarbershopId } from '../utils';
import {
  BarbershopBrandingImageType,
  BarbershopBrandingInput,
  createBarbershopForCurrentOwner,
  getBarbershopPublicBookingPath,
  updateBarbershopFinancialTimezone,
  updateBarbershopOperationalTimezone,
  updateCurrentBarbershopBranding,
  uploadBarbershopBrandingImage
} from '../services/barbershopRepository';
import { getCurrentAuthSession } from '../services/authRepository';
import type { AuthSession } from '../services/authRepository';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import { normalizeSettings } from '../utils/appBootstrap';

interface UseOwnerBarbershopSetupParams {
  authSession: AuthSession | null;
  setAuthSession: Dispatch<SetStateAction<AuthSession | null>>;
  handleAuthProfile: (session: AuthSession) => void;
  ownerBarbershop: Barbershop | null;
  setOwnerBarbershop: Dispatch<SetStateAction<Barbershop | null>>;
  setOwnerBarbershopError: Dispatch<SetStateAction<string | null>>;
  setOwnerBarbershopSuccess: Dispatch<SetStateAction<string | null>>;
  setSavingOwnerBarbershop: Dispatch<SetStateAction<boolean>>;
  setSettings: Dispatch<SetStateAction<AppSettings>>;
  setUserProfile: Dispatch<SetStateAction<UserProfile | null>>;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Onboarding e branding da barbearia do dono: criação da barbearia,
 * conclusão do onboarding, salvamento da aparência pública, upload de
 * imagem de branding e timezones financeiro/operacional.
 * Extraído do App.tsx sem mudança de comportamento (etapa 10 da quebra
 * gradual): mesmas mensagens e mesma lógica; o App apenas injeta a
 * sessão, a barbearia do dono e os setters expostos pelos hooks de
 * autenticação e de catálogo, além de perfil/configurações e addToast.
 * Os handlers de timezone eram inline no JSX e só são renderizados com
 * a barbearia presente; a guarda de nulo apenas cobre esse caso
 * inalcançável.
 */
export const useOwnerBarbershopSetup = ({
  authSession,
  setAuthSession,
  handleAuthProfile,
  ownerBarbershop,
  setOwnerBarbershop,
  setOwnerBarbershopError,
  setOwnerBarbershopSuccess,
  setSavingOwnerBarbershop,
  setSettings,
  setUserProfile,
  addToast
}: UseOwnerBarbershopSetupParams) => {
  const handleCreateOwnerBarbershop = async (input: {
    name: string;
    financialTimezone?: string;
    operationalTimezone?: string;
    slug: string;
    phone?: string | null;
    address?: string | null;
    whatsapp?: string | null;
    description?: string | null;
  }) => {
    const createdBarbershop = await createBarbershopForCurrentOwner(input).catch((error) => {
      logOperationalError('owner:create-barbershop', error);
      throw error;
    });
    const refreshedSession = await getCurrentAuthSession().catch((error) => {
      logOperationalError('owner:refresh-profile-after-onboarding', error);
      return null;
    });

    setOwnerBarbershop(createdBarbershop);
    setSettings(prev => normalizeSettings({
      ...prev,
      shopName: createdBarbershop.name
    }));

    // A sessão local fica sem barbershopId de propósito: é isso que mantém
    // o App na tela de onboarding, para a tela de sucesso (com o link de
    // agendamento) ficar visível até o dono tocar em "Ir pro painel".
    // Esse botão recarrega o App, que busca a sessão real já com a
    // barbearia criada e abre o painel.
    if (refreshedSession) {
      handleAuthProfile({ ...refreshedSession, barbershopId: undefined });
    } else if (authSession) {
      const fallbackSession: AuthSession = {
        ...authSession,
        role: 'owner',
        barbershopId: undefined
      };
      setAuthSession(fallbackSession);
      handleAuthProfile(fallbackSession);
    }

    setUserProfile(prev => ({
      ownerName: refreshedSession?.displayName || authSession?.displayName || prev?.ownerName || createdBarbershop.name,
      shopName: createdBarbershop.name,
      email: refreshedSession?.email || authSession?.email || prev?.email || '',
      startDate: prev?.startDate || Date.now(),
      isPro: true,
      planType: 'trial'
    }));

    addToast(`Barbearia criada. Link público: ${getBarbershopPublicBookingPath(createdBarbershop.slug)}`, 'success');

    return createdBarbershop;
  };

  const handleCompleteOwnerBarbershopOnboarding = () => {
    window.location.assign('/');
  };

  const handleSaveOwnerBarbershopBranding = async (input: BarbershopBrandingInput) => {
    if (authSession?.role === 'barber') return;

    const barbershopId = resolveOwnerScopedBarbershopId({
      authBarbershopId: authSession?.barbershopId,
      fallbackBarbershopId: ownerBarbershop?.id,
      supabaseConfigured: isSupabaseConfigured,
      allowLocalFallback: shouldUseLocalFallback
    });

    if (!barbershopId) {
      setOwnerBarbershopError('Barbearia não encontrada para atualizar.');
      return;
    }

    setSavingOwnerBarbershop(true);
    setOwnerBarbershopError(null);
    setOwnerBarbershopSuccess(null);

    try {
      const updatedBarbershop = await updateCurrentBarbershopBranding(barbershopId, input);
      setOwnerBarbershop(updatedBarbershop);
      setSettings(prev => normalizeSettings({
        ...prev,
        shopName: updatedBarbershop.name
      }));
      setOwnerBarbershopSuccess('Aparência pública salva com sucesso.');
      addToast('Aparência pública salva.', 'success');
    } catch (error) {
      logOperationalError('owner:save-barbershop-settings', error);
      setOwnerBarbershopError(getOperationalErrorMessage(
        error,
        'Não foi possível salvar as configurações da barbearia.',
        {
          authExpiredMessage: 'Sua sessão pode ter expirado. Entre novamente antes de salvar.',
          networkMessage: 'Não foi possível conectar ao Supabase para salvar as configurações.'
        }
      ));
    } finally {
      setSavingOwnerBarbershop(false);
    }
  };

  const handleUploadOwnerBarbershopBrandingImage = async (file: File, type: BarbershopBrandingImageType): Promise<string> => {
    if (authSession?.role === 'barber') {
      throw new Error('Barbeiro não pode alterar a identidade da barbearia.');
    }

    const barbershopId = resolveOwnerScopedBarbershopId({
      authBarbershopId: authSession?.barbershopId,
      fallbackBarbershopId: ownerBarbershop?.id,
      supabaseConfigured: isSupabaseConfigured,
      allowLocalFallback: shouldUseLocalFallback
    });

    if (!barbershopId) {
      throw new Error('Barbearia não encontrada para upload.');
    }

    return uploadBarbershopBrandingImage({ barbershopId, file, type });
  };

  const handleSaveOwnerFinancialTimezone = async (timezone: string) => {
    if (!ownerBarbershop) return;
    const updated = await updateBarbershopFinancialTimezone(ownerBarbershop.id, timezone);
    setOwnerBarbershop(updated);
  };

  const handleSaveOwnerOperationalTimezone = async (timezone: string) => {
    if (!ownerBarbershop) return;
    const updated = await updateBarbershopOperationalTimezone(ownerBarbershop.id, timezone);
    setOwnerBarbershop(updated);
  };

  return {
    handleCreateOwnerBarbershop,
    handleCompleteOwnerBarbershopOnboarding,
    handleSaveOwnerBarbershopBranding,
    handleUploadOwnerBarbershopBrandingImage,
    handleSaveOwnerFinancialTimezone,
    handleSaveOwnerOperationalTimezone
  };
};
