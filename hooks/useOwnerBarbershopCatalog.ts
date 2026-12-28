import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { AppSettings, BarberOption, Barbershop, Service, UserProfile } from '../types';
import { resolveOwnerScopedBarbershopId } from '../utils';
import { getBarbershopById } from '../services/barbershopRepository';
import { listBarbers } from '../services/barberRepository';
import { listServices } from '../services/serviceRepository';
import type { AuthSession } from '../services/authRepository';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import { normalizeSettings } from '../utils/appBootstrap';
import {
  activeCatalogSettingsPatch,
  ownerCatalogLoadFailure,
  resolveOwnerCatalogLoad
} from '../utils/ownerCatalog';
import { useOwnerCatalogActions } from './useOwnerCatalogActions';

interface UseOwnerBarbershopCatalogParams {
  authSession: AuthSession | null;
  isAuthLoading: boolean;
  isPublicBookingRoute: boolean;
  setSettings: Dispatch<SetStateAction<AppSettings>>;
  setUserProfile: Dispatch<SetStateAction<UserProfile | null>>;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Barbearia do dono e catálogo (barbeiros/serviços): carga, erro,
 * sincronização do catálogo ativo nas configurações e CRUD do catálogo
 * (ações em hooks/useOwnerCatalogActions.ts).
 * Onboarding, branding e timezones continuam no App.
 */
export const useOwnerBarbershopCatalog = ({
  authSession,
  isAuthLoading,
  isPublicBookingRoute,
  setSettings,
  setUserProfile,
  addToast
}: UseOwnerBarbershopCatalogParams) => {
  const [ownerBarbershop, setOwnerBarbershop] = useState<Barbershop | null>(null);
  const [isOwnerBarbershopLoading, setOwnerBarbershopLoading] = useState(false);
  const [ownerBarbershopError, setOwnerBarbershopError] = useState<string | null>(null);
  const [ownerBarbershopSuccess, setOwnerBarbershopSuccess] = useState<string | null>(null);
  const [isSavingOwnerBarbershop, setSavingOwnerBarbershop] = useState(false);
  const [ownerCatalogBarbers, setOwnerCatalogBarbers] = useState<BarberOption[]>([]);
  const [ownerCatalogServices, setOwnerCatalogServices] = useState<Service[]>([]);
  const [isOwnerCatalogLoading, setOwnerCatalogLoading] = useState(false);
  const [ownerCatalogError, setOwnerCatalogError] = useState<string | null>(null);

  const syncActiveCatalogIntoSettings = (
    barbers: BarberOption[],
    services: Service[]
  ) => {
    setSettings(prev => normalizeSettings({
      ...prev,
      barbers: barbers.filter((barber) => barber.active !== false),
      services: services.filter((service) => service.active !== false)
    }));
  };

  useEffect(() => {
    let active = true;

    const loadOwnerBarbershop = async () => {
      if (authSession?.role === 'barber') {
        setOwnerBarbershop(null);
        return;
      }

      const barbershopId = authSession?.barbershopId || (shouldUseLocalFallback ? 'local-barbershop' : undefined);

      if (!barbershopId) {
        setOwnerBarbershop(null);
        return;
      }

      setOwnerBarbershopLoading(true);
      setOwnerBarbershopError(null);

      try {
        const currentBarbershop = await getBarbershopById(barbershopId);
        if (!active) return;
        setOwnerBarbershop(currentBarbershop);
      } catch (error) {
        if (!active) return;
        logOperationalError('owner:load-barbershop', error);
        setOwnerBarbershopError(getOperationalErrorMessage(
          error,
          'Não foi possível carregar os dados da sua barbearia. Tente novamente.',
          { networkMessage: 'Não foi possível conectar ao Supabase para carregar sua barbearia.' }
        ));
      } finally {
        if (active) setOwnerBarbershopLoading(false);
      }
    };

    loadOwnerBarbershop();

    return () => {
      active = false;
    };
  }, [authSession]);

  useEffect(() => {
    if (!ownerBarbershop?.name?.trim()) return;

    setSettings(prev => normalizeSettings({ ...prev, shopName: ownerBarbershop.name }));
    setUserProfile(prev => (prev ? { ...prev, shopName: ownerBarbershop.name } : prev));
  }, [ownerBarbershop]);

  useEffect(() => {
    let active = true;

    const loadOwnerCatalog = async () => {
      if (isPublicBookingRoute) return;
      if (authSession?.role === 'barber') return;
      if (isSupabaseConfigured && (isAuthLoading || !authSession?.barbershopId)) return;

      const catalogBarbershopId = authSession?.barbershopId || (shouldUseLocalFallback ? 'local-barbershop' : undefined);

      if (!catalogBarbershopId) return;

      setOwnerCatalogLoading(true);
      setOwnerCatalogError(null);

      try {
        // Listas independentes: a falha de uma nunca esconde a outra.
        // Cadastro existente não some da Gestão por erro de leitura da
        // lista vizinha; o erro exibido nomeia a lista que falhou.
        const load = resolveOwnerCatalogLoad(
          ...(await Promise.allSettled([
            listBarbers(catalogBarbershopId, { includeInactive: true }),
            listServices(catalogBarbershopId, { includeInactive: true })
          ]) as [PromiseSettledResult<BarberOption[]>, PromiseSettledResult<Service[]>])
        );

        if (!active) return;
        if (load.barbers) setOwnerCatalogBarbers(load.barbers);
        if (load.services) setOwnerCatalogServices(load.services);
        if (load.barbers || load.services) {
          setSettings(prev => normalizeSettings({
            ...prev,
            ...activeCatalogSettingsPatch(load)
          }));
        }
        const failed = ownerCatalogLoadFailure(load);
        if (failed) {
          logOperationalError('owner:load-catalog', failed.error);
          setOwnerCatalogError(getOperationalErrorMessage(
            failed.error,
            `Não foi possível carregar ${failed.label} do catálogo. Seus cadastros não foram apagados; atualize a página para tentar de novo.`,
            { networkMessage: 'Não foi possível conectar ao Supabase para carregar o catalogo.' }
          ));
        }
      } catch (error) {
        if (!active) return;
        logOperationalError('owner:load-catalog', error);
        setOwnerCatalogError(getOperationalErrorMessage(
          error,
          'Não foi possível carregar barbeiros e serviços. Tente novamente.',
          { networkMessage: 'Não foi possível conectar ao Supabase para carregar o catalogo.' }
        ));
      } finally {
        if (active) setOwnerCatalogLoading(false);
      }
    };

    loadOwnerCatalog();
    return () => {
      active = false;
    };
  }, [authSession, isAuthLoading, isPublicBookingRoute]);

  const getOwnerCatalogBarbershopId = (): string | undefined => (
    resolveOwnerScopedBarbershopId({
      authBarbershopId: authSession?.barbershopId,
      fallbackBarbershopId: ownerBarbershop?.id,
      supabaseConfigured: isSupabaseConfigured,
      allowLocalFallback: shouldUseLocalFallback
    })
  );
  const {
    handleCreateOwnerBarber, handleUpdateOwnerBarber,
    handleUploadOwnerBarberPhoto, handleRemoveOwnerBarber,
    handleCreateOwnerService, handleUpdateOwnerService,
    handleRemoveOwnerService
  } = useOwnerCatalogActions({
    getOwnerCatalogBarbershopId, ownerCatalogBarbers, ownerCatalogServices,
    setOwnerCatalogBarbers, setOwnerCatalogServices, setOwnerCatalogError,
    setSettings, syncActiveCatalogIntoSettings, addToast
  });
  return {
    ownerBarbershop,
    setOwnerBarbershop,
    isOwnerBarbershopLoading,
    ownerBarbershopError,
    setOwnerBarbershopError,
    ownerBarbershopSuccess,
    setOwnerBarbershopSuccess,
    isSavingOwnerBarbershop,
    setSavingOwnerBarbershop,
    ownerCatalogBarbers,
    ownerCatalogServices,
    isOwnerCatalogLoading,
    ownerCatalogError,
    getOwnerCatalogBarbershopId,
    handleCreateOwnerBarber,
    handleUpdateOwnerBarber,
    handleUploadOwnerBarberPhoto,
    handleRemoveOwnerBarber,
    handleCreateOwnerService,
    handleUpdateOwnerService,
    handleRemoveOwnerService
  };
};
