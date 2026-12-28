import { DEFAULT_SETTINGS, Service } from '../types';

/**
 * Catálogo de serviços no armazenamento local (fallback sem Supabase).
 * Extraído de serviceRepository sem mudança de comportamento; o módulo
 * original reexporta o tipo público para compatibilidade.
 */

export type ListServicesOptions = {
  includeInactive?: boolean;
};

const SETTINGS_STORAGE_KEY = 'barbearia_settings';

const readLocalSettings = (): { services?: Service[] } => {
  try {
    const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
    return saved ? JSON.parse(saved) : {};
  } catch {
    return {};
  }
};

export const writeLocalServices = (services: Service[]) => {
  try {
    const current = readLocalSettings();
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({
      ...current,
      services
    }));
  } catch {
    // Ignore local persistence failures.
  }
};

const isLocalTenantMatch = (itemBarbershopId: string | undefined, barbershopId?: string): boolean => {
  if (!barbershopId) return true;
  if (barbershopId === 'local-barbershop') return !itemBarbershopId || itemBarbershopId === barbershopId;
  return itemBarbershopId === barbershopId;
};

export const listLocalServices = (barbershopId?: string, options?: ListServicesOptions): Service[] => {
  try {
    const settings = readLocalSettings();
    // Ensure local services are always of type Service
    // Filter by barbershopId if provided, otherwise return all local services
    const allLocalServices = Array.isArray(settings.services)
      ? settings.services.map((s: any) => ({
          id: s.id || s.name, // Fallback ID if not present
          name: s.name,
          barbershopId: typeof s.barbershopId === 'string' ? s.barbershopId : undefined,
          price: Number(s.price) || 0,
          durationMinutes: Number(s.durationMinutes) || 30,
          commissionRate: s.commissionRate === undefined || s.commissionRate === null || s.commissionRate === ''
            ? undefined
            : Number(s.commissionRate),
          active: s.active !== false
        }))
      : DEFAULT_SETTINGS.services.map((service) => ({ ...service, active: true })); // Fallback to default if no services in local storage

    return allLocalServices.filter((service: Service) => (
      isLocalTenantMatch(service.barbershopId, barbershopId)
      && (options?.includeInactive || service.active !== false)
    ));
  } catch {
    return DEFAULT_SETTINGS.services
      .map((service) => ({ ...service, active: true }))
      .filter((service: Service) => isLocalTenantMatch(service.barbershopId, barbershopId));
  }
};
