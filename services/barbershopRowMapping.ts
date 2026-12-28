import { Barbershop, BarbershopBusinessHours } from '../types';
import { DEFAULT_BARBERSHOP_BUSINESS_HOURS, DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES, normalizeBarbershopBusinessHours, normalizeBarbershopSlotStepMinutes } from '../utils/scheduling';

/**
 * Mapeamento das linhas da barbearia e colunas de leitura.
 * Extraído de barbershopRepository sem mudança de comportamento.
 */

export type DatabaseBarbershopRow = {
  id: string;
  financial_timezone?: string | null;
  operational_timezone?: string | null;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  business_hours?: unknown | null;
  slot_step_minutes?: number | null;
  active: boolean;
};

export type DatabaseBarbershopBrandingRow = DatabaseBarbershopRow & {
  logo_url: string | null;
  cover_image_url: string | null;
  description: string | null;
  instagram_url: string | null;
  google_reviews_url?: string | null;
  google_reviews_enabled?: boolean | null;
  whatsapp: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  business_hours: unknown | null;
  slot_step_minutes: number | null;
};

export const mapBarbershopRow = (row: DatabaseBarbershopRow | DatabaseBarbershopBrandingRow): Barbershop => {
  const hasConfiguredBusinessHours = 'business_hours' in row
    ? row.business_hours !== null && row.business_hours !== undefined
    : false;
  const hasConfiguredSlotStepMinutes = 'slot_step_minutes' in row
    ? row.slot_step_minutes !== null && row.slot_step_minutes !== undefined
    : false;

  return {
    id: row.id,
    financialTimezone: row.financial_timezone ?? null,
    operationalTimezone: row.operational_timezone ?? null,
    name: row.name,
    slug: row.slug,
    phone: row.phone,
    address: row.address,
    logoUrl: 'logo_url' in row ? row.logo_url : null,
    coverImageUrl: 'cover_image_url' in row ? row.cover_image_url : null,
    description: 'description' in row ? row.description : null,
    instagramUrl: 'instagram_url' in row ? row.instagram_url : null,
    googleReviewsUrl: 'google_reviews_url' in row ? row.google_reviews_url ?? null : null,
    googleReviewsEnabled: 'google_reviews_enabled' in row ? row.google_reviews_enabled === true : false,
    whatsapp: 'whatsapp' in row ? row.whatsapp : null,
    primaryColor: 'primary_color' in row ? row.primary_color : null,
    secondaryColor: 'secondary_color' in row ? row.secondary_color : null,
    businessHours: normalizeBarbershopBusinessHours('business_hours' in row ? (row.business_hours as Partial<BarbershopBusinessHours> | null | undefined) : DEFAULT_BARBERSHOP_BUSINESS_HOURS),
    hasConfiguredBusinessHours,
    slotStepMinutes: normalizeBarbershopSlotStepMinutes('slot_step_minutes' in row ? row.slot_step_minutes : DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES),
    hasConfiguredSlotStepMinutes,
    active: row.active
  };
};

export const isMissingBrandingColumnError = (error: { message?: string; code?: string }): boolean => {
  const message = error.message || '';
  return error.code === '42703' || /logo_url|cover_image_url|instagram_url|google_reviews_url|google_reviews_enabled|whatsapp|description|primary_color|secondary_color|business_hours|slot_step_minutes/i.test(message);
};

export const BRANDING_WITH_HOURS_SELECT = 'id,name,slug,phone,address,logo_url,cover_image_url,description,instagram_url,google_reviews_url,google_reviews_enabled,whatsapp,primary_color,secondary_color,business_hours,slot_step_minutes,active';
export const BASIC_SELECT = 'id,name,slug,phone,address,active';
export const INTERNAL_BRANDING_SELECT = `${BRANDING_WITH_HOURS_SELECT},financial_timezone,operational_timezone`;
