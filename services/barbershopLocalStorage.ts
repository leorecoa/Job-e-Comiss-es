import { Barbershop } from '../types';
import { DEFAULT_BARBERSHOP_BUSINESS_HOURS, DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES } from '../utils/scheduling';

/**
 * Barbearia no armazenamento local (fallback sem Supabase).
 * Extraído de barbershopRepository sem mudança de comportamento.
 */

export const DEFAULT_LOCAL_BARBERSHOP_SLUG = 'barbearia-local';
const LOCAL_BARBERSHOP_STORAGE_KEY = 'barbearia_barbershop_branding';

export const readLocalBarbershop = (): Barbershop => {
  const fallback: Barbershop = {
      id: 'local-barbershop',
      name: 'Barbearia Local',
      slug: DEFAULT_LOCAL_BARBERSHOP_SLUG,
      phone: null,
      address: null,
      logoUrl: null,
      coverImageUrl: null,
      description: null,
      instagramUrl: null,
      whatsapp: null,
      primaryColor: null,
      secondaryColor: null,
      businessHours: DEFAULT_BARBERSHOP_BUSINESS_HOURS,
      hasConfiguredBusinessHours: true,
      slotStepMinutes: DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES,
      hasConfiguredSlotStepMinutes: true,
      active: true
    };

  try {
    const saved = localStorage.getItem(LOCAL_BARBERSHOP_STORAGE_KEY);
    if (!saved) return fallback;

    return {
      ...fallback,
      ...JSON.parse(saved),
      id: fallback.id,
      slug: fallback.slug,
      active: true
    };
  } catch {
    return fallback;
  }
};

export const writeLocalBarbershop = (barbershop: Barbershop): void => {
  try {
    localStorage.setItem(LOCAL_BARBERSHOP_STORAGE_KEY, JSON.stringify(barbershop));
  } catch {
    // Ignore local persistence failures; the in-memory caller state still updates.
  }
};
