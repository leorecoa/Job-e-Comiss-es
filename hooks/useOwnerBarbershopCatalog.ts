import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { AppSettings, BarberOption, Barbershop, Service, UserProfile } from '../types';
import { resolveOwnerScopedBarbershopId } from '../utils';
import { getBarbershopById } from '../services/barbershopRepository';
import { createBarber, listBarbers, removeBarber, updateBarber, uploadBarberPhoto } from '../services/barberRepository';
import { createService, listServices, removeService, updateService } from '../services/serviceRepository';
import type { AuthSession } from '../services/authRepository';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import { normalizeSettings } from '../utils/appBootstrap';

interface UseOwnerBarbershopCatalogParams {
  authSession: AuthSession | null;
  isAuthLoading: boolean;
  isPublicBookingRoute: boolean;
  setSettings: Dispatch<SetStateAction<AppSettings>>;
  setUserProfile: Dispatch<SetStateAction<UserProfile | null>>;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Barbearia do dono e catálogo (barbeiros/serviços): estados de
 * carregamento/erro/sucesso, sincronização do catálogo ativo nas
 * configurações, efeitos de carregamento e handlers de CRUD do catálogo.
 * Extraído do App.tsx sem mudança de comportamento (etapa 9 da quebra
 * gradual): mesmas mensagens, mesma lógica e mesmos efeitos; o App
 * apenas injeta a sessão, os setters de perfil/configurações e o
 * addToast. Os efeitos passam a ser registrados no ponto da chamada do
 * hook (logo após a autenticação, antes dos efeitos de navegação e de
 * persistência local do App, com os quais não interagem); a ordem
 * relativa entre eles e os demais efeitos de dados (redirect de
 * onboarding, carregamento remoto e tour) é a mesma de antes.
 * Onboarding, branding e timezones continuam no App, que recebe os
 * setters da barbearia para esses handlers.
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

    setSettings(prev => normalizeSettings({
      ...prev,
      shopName: ownerBarbershop.name
    }));

    setUserProfile(prev => (
      prev
        ? {
            ...prev,
            shopName: ownerBarbershop.name
          }
        : prev
    ));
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
        const [catalogBarbers, catalogServices] = await Promise.all([
          listBarbers(catalogBarbershopId, { includeInactive: true }),
          listServices(catalogBarbershopId, { includeInactive: true })
        ]);

        if (!active) return;
        setOwnerCatalogBarbers(catalogBarbers);
        setOwnerCatalogServices(catalogServices);
        syncActiveCatalogIntoSettings(catalogBarbers, catalogServices);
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

  const handleOwnerCatalogOperationError = (
    context: string,
    error: unknown,
    fallbackMessage: string
  ) => {
    logOperationalError(context, error);
    const rawMessage = (error as { message?: string })?.message || '';
    const message = rawMessage.includes('BILLING_BARBER_LIMIT_EXCEEDED')
      ? 'Sua equipe atingiu o limite de barbeiros ativos do plano. Troque para o plano Equipe na tela de planos para cadastrar mais um.'
      : rawMessage.includes('agendamento') && rawMessage.includes('futuro')
      ? rawMessage
      : rawMessage.includes('Já existe um serviço')
      ? rawMessage
      : rawMessage.includes('CATALOG_BARBER_FUTURE_APPOINTMENTS') || rawMessage.includes('CATALOG_SERVICE_FUTURE_APPOINTMENTS')
      ? 'Não foi possível desativar: há agendamentos futuros ligados a este item. Cancele ou remarque os agendamentos futuros antes de desativar ou excluir.'
      : rawMessage.includes('APPOINTMENT_INVALID_BARBER') || rawMessage.includes('APPOINTMENT_INVALID_SERVICE')
      ? 'Não foi possível concluir: há agendamentos futuros ligados a este item. Cancele ou remarque os agendamentos futuros antes de desativar ou excluir.'
      : getOperationalErrorMessage(error, fallbackMessage, {
        authExpiredMessage: 'Sua sessão pode ter expirado. Entre novamente.',
        networkMessage: 'Não foi possível conectar ao Supabase para atualizar o catalogo.'
      });
    setOwnerCatalogError(message);
    addToast(message, 'error');
  };

  const handleCreateOwnerBarber = async (name: string) => {
    const barbershopId = getOwnerCatalogBarbershopId();

    if (!barbershopId) {
      setOwnerCatalogError('Sua conta não possui uma barbearia válida para cadastrar barbeiro.');
      return false;
    }

    setOwnerCatalogError(null);
    try {
      const created = await createBarber({ name, barbershopId, active: true });
      const nextBarbers = [...ownerCatalogBarbers.filter((barber) => barber.id !== created.id), created]
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      setOwnerCatalogBarbers(nextBarbers);
      syncActiveCatalogIntoSettings(nextBarbers, ownerCatalogServices);
      addToast('Barbeiro cadastrado!', 'success');
      return true;
    } catch (error) {
      handleOwnerCatalogOperationError('owner-catalog:create-barber', error, 'Não foi possível cadastrar o barbeiro. Tente novamente.');
      return false;
    }
  };

  const handleUpdateOwnerBarber = async (
    barberId: string,
    patch: { name?: string; active?: boolean }
  ) => {
    const barbershopId = getOwnerCatalogBarbershopId();

    if (!barbershopId) {
      setOwnerCatalogError('Sua conta não possui uma barbearia válida para atualizar barbeiro.');
      return false;
    }

    setOwnerCatalogError(null);
    try {
      const updated = await updateBarber(barberId, patch, barbershopId);
      const nextBarbers = ownerCatalogBarbers
        .map((barber) => (barber.id === barberId ? updated : barber))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      setOwnerCatalogBarbers(nextBarbers);
      syncActiveCatalogIntoSettings(nextBarbers, ownerCatalogServices);
      addToast(updated.active === false ? 'Barbeiro desativado.' : 'Barbeiro atualizado.', 'success');
      return true;
    } catch (error) {
      handleOwnerCatalogOperationError('owner-catalog:update-barber', error, 'Não foi possível atualizar o barbeiro. Tente novamente.');
      return false;
    }
  };

  const handleUploadOwnerBarberPhoto = async (barberId: string, file: File) => {
    const barbershopId = getOwnerCatalogBarbershopId();
    if (!barbershopId) throw new Error('Barbearia não encontrada para atualizar a foto.');
    const updated = await uploadBarberPhoto(barberId, barbershopId, file);
    setOwnerCatalogBarbers(current => current.map(barber => barber.id === updated.id ? updated : barber));
    setSettings(current => ({ ...current, barbers: current.barbers.map(barber => barber.id === updated.id ? updated : barber) }));
  };

  const handleRemoveOwnerBarber = async (barberId: string) => {
    const barbershopId = getOwnerCatalogBarbershopId();

    if (!barbershopId) {
      setOwnerCatalogError('Sua conta não possui uma barbearia válida para remover barbeiro.');
      return false;
    }

    setOwnerCatalogError(null);
    try {
      const result = await removeBarber(barberId, barbershopId);
      const nextBarbers = result.action === 'deleted'
        ? ownerCatalogBarbers.filter((barber) => barber.id !== barberId)
        : ownerCatalogBarbers.map((barber) => (
            barber.id === barberId
              ? { ...barber, active: false }
              : barber
          ));

      setOwnerCatalogBarbers(nextBarbers);
      syncActiveCatalogIntoSettings(nextBarbers, ownerCatalogServices);
      addToast(
        result.action === 'deleted'
          ? 'Barbeiro removido.'
          : 'Barbeiro com histórico foi desativado para preservar a agenda.',
        'success'
      );
      return true;
    } catch (error) {
      handleOwnerCatalogOperationError('owner-catalog:remove-barber', error, 'Não foi possível remover ou desativar o barbeiro. Tente novamente.');
      return false;
    }
  };

  const handleCreateOwnerService = async (input: {
    name: string;
    price: number;
    durationMinutes: number;
    commissionRate?: number | null;
  }) => {
    const barbershopId = getOwnerCatalogBarbershopId();

    if (!barbershopId) {
      setOwnerCatalogError('Sua conta não possui uma barbearia válida para cadastrar serviço.');
      return false;
    }

    setOwnerCatalogError(null);
    try {
      const created = await createService({
        ...input,
        barbershopId,
        active: true
      });
      const nextServices = [...ownerCatalogServices.filter((service) => service.id !== created.id), created]
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      setOwnerCatalogServices(nextServices);
      syncActiveCatalogIntoSettings(ownerCatalogBarbers, nextServices);
      addToast('Serviço cadastrado!', 'success');
      return true;
    } catch (error) {
      handleOwnerCatalogOperationError('owner-catalog:create-service', error, 'Não foi possível cadastrar o serviço. Tente novamente.');
      return false;
    }
  };

  const handleUpdateOwnerService = async (
    serviceId: string,
    patch: { name?: string; price?: number; durationMinutes?: number; commissionRate?: number | null; active?: boolean }
  ) => {
    const barbershopId = getOwnerCatalogBarbershopId();

    if (!barbershopId) {
      setOwnerCatalogError('Sua conta não possui uma barbearia válida para atualizar serviço.');
      return false;
    }

    setOwnerCatalogError(null);
    try {
      const updated = await updateService(serviceId, patch, barbershopId);
      const nextServices = ownerCatalogServices
        .map((service) => (service.id === serviceId ? updated : service))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      setOwnerCatalogServices(nextServices);
      syncActiveCatalogIntoSettings(ownerCatalogBarbers, nextServices);
      addToast(updated.active === false ? 'Serviço desativado.' : 'Serviço atualizado.', 'success');
      return true;
    } catch (error) {
      handleOwnerCatalogOperationError('owner-catalog:update-service', error, 'Não foi possível atualizar o serviço. Tente novamente.');
      return false;
    }
  };

  const handleRemoveOwnerService = async (serviceId: string) => {
    const barbershopId = getOwnerCatalogBarbershopId();

    if (!barbershopId) {
      setOwnerCatalogError('Sua conta não possui uma barbearia válida para remover serviço.');
      return false;
    }

    setOwnerCatalogError(null);
    try {
      const result = await removeService(serviceId, barbershopId);
      const nextServices = result.action === 'deleted'
        ? ownerCatalogServices.filter((service) => service.id !== serviceId)
        : ownerCatalogServices.map((service) => (
            service.id === serviceId
              ? { ...service, active: false }
              : service
          ));

      setOwnerCatalogServices(nextServices);
      syncActiveCatalogIntoSettings(ownerCatalogBarbers, nextServices);
      addToast(
        result.action === 'deleted'
          ? 'Serviço removido.'
          : 'Serviço com histórico foi desativado para preservar os agendamentos.',
        'success'
      );
      return true;
    } catch (error) {
      handleOwnerCatalogOperationError('owner-catalog:remove-service', error, 'Não foi possível remover ou desativar o serviço. Tente novamente.');
      return false;
    }
  };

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
