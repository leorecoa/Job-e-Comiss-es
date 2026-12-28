import { AppSettings, Appointment, Barbershop, Client, ClientType, DEFAULT_SETTINGS, Service, UserProfile, Vale } from '../types';
import { APPOINTMENT_STORAGE_KEY } from './scheduling';
import { logOperationalError } from './errorHandling';
import { PRODUCTION_SUPABASE_UNAVAILABLE_MESSAGE } from '../lib/supabase';
import { AuthSession, canAccessInternalPanel } from '../services/authRepository';

// Funções puras de inicialização e roteamento do App, extraídas do App.tsx
// sem mudança de comportamento (primeira etapa da quebra gradual do arquivo).

export const normalizeSettings = (settings: Partial<AppSettings> | null | undefined): AppSettings => {
  const merged = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const services = Array.isArray(settings?.services)
    ? settings.services.map((service: Service) => ({ ...service, price: Number(service.price) || 0, durationMinutes: Number(service.durationMinutes) || 30 }))
    : DEFAULT_SETTINGS.services;

  return {
    ...merged,
    services: services.map((service: Service) => ({ // Explicitly type service here
      ...service,
      durationMinutes: Math.max(1, Number(service.durationMinutes) || 30),
      price: Math.max(0, Number(service.price) || 0)
    }))
  };
};

export const getTodayString = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const getCurrentMonthString = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

export const SAFE_PUBLIC_BOOKING_SHOP_NAME = 'Escolha uma barbearia';
export const SAFE_INTERNAL_SHOP_NAME = 'Sua barbearia';
export const TOUR_STORAGE_KEY = 'hasSeenTour';

export const getOperationalBlockingMessage = (blockInProductionWithoutSupabase: boolean): string | null => (
  blockInProductionWithoutSupabase
    ? PRODUCTION_SUPABASE_UNAVAILABLE_MESSAGE
    : null
);

export const getInitialUserProfile = (
  storage: Pick<Storage, 'getItem'>,
  allowLocalFallback: boolean
): UserProfile | null => {
  if (!allowLocalFallback) {
    return null;
  }

  try {
    const saved = storage.getItem('barbearia_profile');
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
};

export const getInitialAppSettings = (
  storage: Pick<Storage, 'getItem'>,
  allowLocalFallback: boolean
): AppSettings => {
  if (!allowLocalFallback) {
    return normalizeSettings({
      ...DEFAULT_SETTINGS,
      shopName: SAFE_INTERNAL_SHOP_NAME,
      barbers: [],
      services: []
    });
  }

  try {
    const saved = storage.getItem('barbearia_settings');
    const parsed = saved ? JSON.parse(saved) : DEFAULT_SETTINGS;
    return normalizeSettings(parsed);
  } catch {
    return DEFAULT_SETTINGS;
  }
};

export const getInitialClients = (
  storage: Pick<Storage, 'getItem'>,
  allowLocalFallback: boolean
): Client[] => {
  if (!allowLocalFallback) {
    return [];
  }

  try {
    const saved = storage.getItem('barbearia_clients');
    const parsed = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((c: any) => ({
        ...c,
        clientType: c.clientType || ClientType.RETURNING,
        products: c.products || [], // Ensure backward compatibility
        commissionValue: c.commissionValue // Keep existing or undefined
    }));
  } catch (e) {
    logOperationalError('local-storage:load-clients', e);
    return [];
  }
};

export const getInitialVales = (
  storage: Pick<Storage, 'getItem'>,
  allowLocalFallback: boolean
): Vale[] => {
  if (!allowLocalFallback) {
    return [];
  }

  try {
    const saved = storage.getItem('barbearia_vales');
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    logOperationalError('local-storage:load-vales', e);
    return [];
  }
};

export const getInitialAppointments = (
  storage: Pick<Storage, 'getItem'>,
  allowLocalFallback: boolean
): Appointment[] => {
  if (!allowLocalFallback) {
    return [];
  }

  try {
    const saved = storage.getItem(APPOINTMENT_STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    logOperationalError('local-storage:load-appointments', e);
    return [];
  }
};

export const getResolvedDashboardShopName = ({
  ownerBarbershop,
  userProfile,
  settings,
  supabaseConfigured
}: {
  ownerBarbershop: Barbershop | null;
  userProfile: UserProfile | null;
  settings: AppSettings;
  supabaseConfigured: boolean;
}): string => {
  const ownerBarbershopName = ownerBarbershop?.name?.trim();
  if (ownerBarbershopName) return ownerBarbershopName;

  const profileShopName = userProfile?.shopName?.trim();
  if (profileShopName) return profileShopName;

  const settingsShopName = settings.shopName?.trim();
  if (!supabaseConfigured && settingsShopName) return settingsShopName;

  return supabaseConfigured ? SAFE_INTERNAL_SHOP_NAME : SAFE_PUBLIC_BOOKING_SHOP_NAME;
};

export const scopeOwnerAppointmentToTenant = (
  appointment: Appointment,
  barbershopId: string
): Appointment => ({
  ...appointment,
  barbershopId
});

// Códigos

export const getPublicBookingSlugFromPath = (pathname: string): string | undefined => {
  if (pathname === '/book' || pathname === '/agendar') return undefined;

  if (pathname.startsWith('/book/')) {
    const rawSlug = pathname.replace('/book/', '').split('/')[0]?.trim();
    if (!rawSlug) return undefined;
    try {
      // Link copiado com caracteres escapados (%20, acentos) resolve
      // para o endereço real; escape quebrado fica como veio e cai no
      // estado de link inválido da página, sem virar demonstração.
      return decodeURIComponent(rawSlug).trim().toLowerCase() || undefined;
    } catch {
      return rawSlug.toLowerCase();
    }
  }

  return undefined;
};

export const isOwnerOnboardingPath = (pathname: string): boolean => pathname === '/onboarding';

export type InternalAuthView = 'loading' | 'auth' | 'owner-onboarding' | 'owner-dashboard' | 'barber-dashboard';

export const getInternalAuthView = (
  isLoading: boolean,
  authSession: AuthSession | null,
  supabaseConfigured: boolean
): InternalAuthView => {
  if (isLoading) return 'loading';
  if (!supabaseConfigured) return 'owner-dashboard';
  if (!authSession) return 'auth';

  if (authSession.role === 'owner' && !authSession.barbershopId?.trim()) {
    return 'owner-onboarding';
  }

  if (authSession.role === 'barber') return 'barber-dashboard';
  return canAccessInternalPanel(authSession, true) ? 'owner-dashboard' : 'auth';
};

