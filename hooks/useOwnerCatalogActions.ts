import type { Dispatch, SetStateAction } from 'react';
import type { AppSettings, BarberOption, Service } from '../types';
import {
  createBarber,
  removeBarber,
  updateBarber,
  uploadBarberPhoto
} from '../services/barberRepository';
import {
  createService,
  removeService,
  updateService
} from '../services/serviceRepository';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import { ownerCatalogKnownErrorMessage } from '../utils/ownerCatalog';

interface UseOwnerCatalogActionsParams {
  getOwnerCatalogBarbershopId: () => string | undefined;
  ownerCatalogBarbers: BarberOption[];
  ownerCatalogServices: Service[];
  setOwnerCatalogBarbers: Dispatch<SetStateAction<BarberOption[]>>;
  setOwnerCatalogServices: Dispatch<SetStateAction<Service[]>>;
  setOwnerCatalogError: Dispatch<SetStateAction<string | null>>;
  setSettings: Dispatch<SetStateAction<AppSettings>>;
  syncActiveCatalogIntoSettings: (barbers: BarberOption[], services: Service[]) => void;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Ações do catálogo do dono: cadastrar, atualizar, remover ou desativar
 * barbeiros e serviços e enviar foto do barbeiro, com o tratamento de
 * erro comum. Extraído de useOwnerBarbershopCatalog sem mudança de
 * comportamento: mesmas mensagens e mesma lógica.
 */
export const useOwnerCatalogActions = ({
  getOwnerCatalogBarbershopId, ownerCatalogBarbers, ownerCatalogServices,
  setOwnerCatalogBarbers, setOwnerCatalogServices, setOwnerCatalogError,
  setSettings, syncActiveCatalogIntoSettings, addToast
}: UseOwnerCatalogActionsParams) => {
  const handleOwnerCatalogOperationError = (
    context: string,
    error: unknown,
    fallbackMessage: string
  ) => {
    logOperationalError(context, error);
    const rawMessage = (error as { message?: string })?.message || '';
    const message = ownerCatalogKnownErrorMessage(error)
      ?? (rawMessage.includes('agendamento') && rawMessage.includes('futuro')
      ? rawMessage
      : rawMessage.includes('Já existe um serviço')
      ? rawMessage
      : rawMessage.includes('APPOINTMENT_INVALID_BARBER') || rawMessage.includes('APPOINTMENT_INVALID_SERVICE')
      ? 'Não foi possível concluir: há agendamentos futuros ligados a este item. Cancele ou remarque os agendamentos futuros antes de desativar ou excluir.'
      : getOperationalErrorMessage(error, fallbackMessage, {
        authExpiredMessage: 'Sua sessão pode ter expirado. Entre novamente.',
        networkMessage: 'Não foi possível conectar ao Supabase para atualizar o catalogo.'
      }));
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
    handleCreateOwnerBarber, handleUpdateOwnerBarber,
    handleUploadOwnerBarberPhoto, handleRemoveOwnerBarber,
    handleCreateOwnerService, handleUpdateOwnerService,
    handleRemoveOwnerService
  };
};
