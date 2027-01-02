import { assertOperationalSupabase, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { syncAllLoyaltyWalletPasses } from './loyaltyWalletSync';
import { Barbershop, BarbershopBusinessHours } from '../types';
import { FINANCIAL_TIMEZONE_ERROR, requireFinancialTimezone } from '../utils/financialTimezone';
import { OPERATIONAL_TIMEZONE_ERROR, requireOperationalTimezone } from '../utils/operationalTimezone';
import { normalizeBarbershopBusinessHours, normalizeBarbershopSlotStepMinutes } from '../utils/scheduling';
import {
  BARBERSHOP_SLUG_ERROR, getBarbershopTextLimitError, isValidBarbershopSlug,
  normalizeBarbershopSlug
} from '../utils/barbershopOnboardingValidation';
import {
  BASIC_SELECT, DatabaseBarbershopBrandingRow, DatabaseBarbershopRow,
  INTERNAL_BRANDING_SELECT, isMissingBrandingColumnError, mapBarbershopRow
} from './barbershopRowMapping';
import { DEFAULT_LOCAL_BARBERSHOP_SLUG, readLocalBarbershop, writeLocalBarbershop } from './barbershopLocalStorage';
import { GOOGLE_REVIEWS_LINK_ERROR, normalizeGoogleReviewsUrl } from '../utils/googleReviews';

export { normalizeBarbershopSlug };

export * from './barbershopBrandingImage';

export type BarbershopBrandingInput = {
  name: string;
  phone?: string | null;
  address?: string | null;
  description?: string | null;
  whatsapp?: string | null;
  instagramUrl?: string | null;
  logoUrl?: string | null;
  coverImageUrl?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  businessHours?: BarbershopBusinessHours | null;
  slotStepMinutes?: number | null;
};

export type CreateBarbershopForCurrentOwnerInput = {
  name: string;
  financialTimezone?: string;
  operationalTimezone?: string;
  slug: string;
  phone?: string | null;
  address?: string | null;
  whatsapp?: string | null;
  description?: string | null;
  businessHours?: BarbershopBusinessHours | null;
  slotStepMinutes?: number | null;
};

const normalizeWhitespace = (value: string): string => value.trim().replace(/\s+/g, ' ');

const getActiveBarbershopBy = async (column: 'id', value: string): Promise<Barbershop | null> => {
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('barbershops')
    .select(INTERNAL_BRANDING_SELECT)
    .eq(column, value)
    .eq('active', true)
    .maybeSingle<DatabaseBarbershopBrandingRow>();

  if (error) {
    if (!isMissingBrandingColumnError(error)) throw error;

    const fallback = await supabase
      .from('barbershops')
      .select(BASIC_SELECT)
      .eq(column, value)
      .eq('active', true)
      .maybeSingle<DatabaseBarbershopRow>();

    if (fallback.error) throw fallback.error;

    return fallback.data ? mapBarbershopRow(fallback.data) : null;
  }

  return data ? mapBarbershopRow(data) : null;
};

export const getBarbershopBySlug = async (slug: string): Promise<Barbershop | null> => {
  if (shouldUseLocalFallback) {
    if (slug !== DEFAULT_LOCAL_BARBERSHOP_SLUG) return null;
    return readLocalBarbershop();
  }
  assertOperationalSupabase();

  const scopedSlug = slug.trim().toLowerCase();
  const response = await fetch(`/api/public-booking/barbershop?slug=${encodeURIComponent(scopedSlug)}`, {
    method: 'GET', headers: { accept: 'application/json' }
  });
  const body = await response.json().catch(() => null) as { barbershop?: DatabaseBarbershopBrandingRow | null } | null;
  if (!response.ok || !body || !('barbershop' in body)) throw new Error('PUBLIC_BOOKING_UNAVAILABLE');
  if (body.barbershop === null) return null;
  const row = body.barbershop;
  if (!row || typeof row.slug !== 'string' || !row.slug || row.active !== true || typeof row.id !== 'string' || typeof row.name !== 'string'
    || !(row.operational_timezone === null || typeof row.operational_timezone === 'string')) throw new Error('PUBLIC_BOOKING_UNAVAILABLE');
  return mapBarbershopRow(row);
};

export const getBarbershopOperationalTimezone = async (id: string): Promise<string | null> => {
  assertOperationalSupabase();
  const { data, error } = await supabase.from('barbershops')
    .select('operational_timezone').eq('id', id).maybeSingle();
  if (error) throw new Error('Não foi possível carregar o fuso operacional da agenda.');
  return data?.operational_timezone ?? null;
};

export const getBarbershopById = async (id: string): Promise<Barbershop | null> => {
  if (shouldUseLocalFallback) {
    return id === 'local-barbershop' ? readLocalBarbershop() : null;
  }
  assertOperationalSupabase();

  return getActiveBarbershopBy('id', id);
};

const cleanOptional = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed || null;
};

export const getBarbershopPublicBookingPath = (slug: string): string => `/book/${slug}`;

const OWNER_ONBOARDING_ERROR_MESSAGES: Record<string, string> = {
  INVALID_OPERATIONAL_TIMEZONE: OPERATIONAL_TIMEZONE_ERROR,
  INVALID_FINANCIAL_TIMEZONE: FINANCIAL_TIMEZONE_ERROR,
  OWNER_ONBOARDING_AUTH_REQUIRED: 'Entre novamente para criar sua barbearia.',
  OWNER_ONBOARDING_PROFILE_NOT_FOUND: 'Seu perfil ainda não está disponível. Entre novamente e tente outra vez.',
  OWNER_ONBOARDING_NOT_AUTHORIZED: 'Esta conta não possui permissão para criar uma barbearia.',
  OWNER_ONBOARDING_ALREADY_CONFIGURED: 'Esta conta já possui uma barbearia configurada.',
  OWNER_ONBOARDING_SLUG_TAKEN: 'Este endereço da página já está em uso. Escolha outro.',
  OWNER_ONBOARDING_INVALID_INPUT: 'Revise os dados da barbearia e tente novamente.'
};

const mapOwnerOnboardingError = (error: { message?: string; details?: string; hint?: string }): Error => {
  const searchable = [error.message, error.details, error.hint].filter(Boolean).join(' ');
  const code = Object.keys(OWNER_ONBOARDING_ERROR_MESSAGES).find((candidate) => searchable.includes(candidate));
  const mapped = new Error(code ? OWNER_ONBOARDING_ERROR_MESSAGES[code] : 'Não foi possível criar a barbearia. Tente novamente.');

  if (code) {
    (mapped as Error & { code?: string }).code = code;
  }

  return mapped;
};

export const toBarbershopBrandingPayload = (input: BarbershopBrandingInput) => ({
  name: input.name.trim(),
  phone: cleanOptional(input.phone),
  address: cleanOptional(input.address),
  description: cleanOptional(input.description),
  whatsapp: cleanOptional(input.whatsapp),
  instagram_url: cleanOptional(input.instagramUrl),
  logo_url: cleanOptional(input.logoUrl),
  cover_image_url: cleanOptional(input.coverImageUrl),
  primary_color: cleanOptional(input.primaryColor),
  secondary_color: cleanOptional(input.secondaryColor),
  business_hours: normalizeBarbershopBusinessHours(input.businessHours),
  slot_step_minutes: normalizeBarbershopSlotStepMinutes(input.slotStepMinutes)
});

export const updateCurrentBarbershopBranding = async (
  barbershopId: string,
  input: BarbershopBrandingInput
): Promise<Barbershop> => {
  const payload = toBarbershopBrandingPayload(input);

  if (!payload.name) {
    throw new Error('Informe o nome da barbearia.');
  }
  const brandingLimitError = getBarbershopTextLimitError(payload);
  if (brandingLimitError) throw new Error(brandingLimitError);

  if (shouldUseLocalFallback) {
    const updated = {
      ...readLocalBarbershop(),
      ...input,
      id: 'local-barbershop',
      slug: DEFAULT_LOCAL_BARBERSHOP_SLUG,
      name: payload.name,
      phone: payload.phone,
      address: payload.address,
      description: payload.description,
      whatsapp: payload.whatsapp,
      instagramUrl: input.instagramUrl || null,
      logoUrl: input.logoUrl || null,
      coverImageUrl: input.coverImageUrl || null,
      primaryColor: input.primaryColor || null,
      secondaryColor: input.secondaryColor || null,
      businessHours: normalizeBarbershopBusinessHours(input.businessHours),
      slotStepMinutes: normalizeBarbershopSlotStepMinutes(input.slotStepMinutes),
      active: true
    };
    writeLocalBarbershop(updated);
    return updated;
  }
  assertOperationalSupabase();

  const { data, error } = await supabase
    .from('barbershops')
    .update(payload)
    .eq('id', barbershopId)
    .select(INTERNAL_BRANDING_SELECT)
    .single<DatabaseBarbershopBrandingRow>();

  if (error) throw error;

  // Logo, nome ou cor novos precisam chegar aos passes de selos já
  // salvos na carteira dos clientes; falha não desfaz a identidade.
  void syncAllLoyaltyWalletPasses();
  return mapBarbershopRow(data);
};

export type BarbershopGoogleReviewsInput = { url: string; enabled: boolean };

/**
 * Avaliações do Google: link oficial da ficha e exibição opt-in no
 * agendamento público. Salva separado da identidade para o bloco da
 * Gestão ter confirmação própria, sem sucesso falso.
 */
export const updateBarbershopGoogleReviews = async (
  barbershopId: string,
  input: BarbershopGoogleReviewsInput
): Promise<Barbershop> => {
  const url = input.url.trim() ? normalizeGoogleReviewsUrl(input.url) : null;
  if (input.url.trim() && !url) throw new Error(GOOGLE_REVIEWS_LINK_ERROR);
  if (input.enabled && !url) {
    throw new Error('Cole o link das avaliações do Google antes de ligar a exibição.');
  }
  if (shouldUseLocalFallback) {
    const updated = { ...readLocalBarbershop(), googleReviewsUrl: url, googleReviewsEnabled: input.enabled };
    writeLocalBarbershop(updated);
    return updated;
  }
  assertOperationalSupabase();
  const { data, error } = await supabase.from('barbershops')
    .update({ google_reviews_url: url, google_reviews_enabled: input.enabled })
    .eq('id', barbershopId)
    .select(INTERNAL_BRANDING_SELECT)
    .single<DatabaseBarbershopBrandingRow>();
  if (error) {
    throw new Error(isMissingBrandingColumnError(error)
      ? 'As avaliações do Google ainda não estão disponíveis. Tente novamente mais tarde.'
      : 'Não foi possível salvar as avaliações do Google. Tente novamente.');
  }
  return mapBarbershopRow(data);
};

export const updateBarbershopFinancialTimezone = async (barbershopId: string, timezone: string): Promise<Barbershop> => {
  if (shouldUseLocalFallback) throw new Error('Esta configuração só está disponível com a conta conectada.');
  assertOperationalSupabase();
  const financialTimezone = requireFinancialTimezone(timezone);
  const { data, error } = await supabase.from('barbershops')
    .update({ financial_timezone: financialTimezone })
    .eq('id', barbershopId)
    .select(INTERNAL_BRANDING_SELECT)
    .single<DatabaseBarbershopBrandingRow>();
  if (error) throw new Error(error.message?.includes('INVALID_FINANCIAL_TIMEZONE')
    ? FINANCIAL_TIMEZONE_ERROR : 'Não foi possível salvar o fuso horário financeiro. Tente novamente.');
  return mapBarbershopRow(data);
};

export const updateBarbershopOperationalTimezone = async (barbershopId: string, timezone: string): Promise<Barbershop> => {
  if (shouldUseLocalFallback) throw new Error('Esta configuração só está disponível com a conta conectada.');
  assertOperationalSupabase();
  const operationalTimezone = requireOperationalTimezone(timezone);
  const { data, error } = await supabase.from('barbershops')
    .update({ operational_timezone: operationalTimezone })
    .eq('id', barbershopId)
    .select(INTERNAL_BRANDING_SELECT)
    .single<DatabaseBarbershopBrandingRow>();
  if (error) throw new Error(error.message?.includes('INVALID_OPERATIONAL_TIMEZONE')
    ? OPERATIONAL_TIMEZONE_ERROR : 'Não foi possível salvar o fuso horário operacional. Tente novamente.');
  return mapBarbershopRow(data);
};

export const createBarbershopForCurrentOwner = async (
  input: CreateBarbershopForCurrentOwnerInput
): Promise<Barbershop> => {
  const normalizedName = normalizeWhitespace(input.name);
  const normalizedSlug = normalizeBarbershopSlug(input.slug);

  if (!normalizedName) {
    throw new Error('Informe o nome da barbearia.');
  }

  if (!isValidBarbershopSlug(normalizedSlug)) {
    throw new Error(BARBERSHOP_SLUG_ERROR);
  }
  const textLimitError = getBarbershopTextLimitError({
    name: normalizedName, address: input.address, description: input.description
  });
  if (textLimitError) throw new Error(textLimitError);

  if (shouldUseLocalFallback) {
    throw new Error('A criação da barbearia só está disponível com a conta conectada.');
  }
  assertOperationalSupabase();

  const payload = {
    p_name: normalizedName,
    p_slug: normalizedSlug,
    p_phone: cleanOptional(input.phone),
    p_address: cleanOptional(input.address),
    p_whatsapp: cleanOptional(input.whatsapp),
    p_description: cleanOptional(input.description),
    p_business_hours: normalizeBarbershopBusinessHours(input.businessHours),
    p_slot_step_minutes: normalizeBarbershopSlotStepMinutes(input.slotStepMinutes),
    ...(input.financialTimezone !== undefined
      ? { p_financial_timezone: requireFinancialTimezone(input.financialTimezone) }
      : {}),
    ...(input.operationalTimezone !== undefined
      ? {
        p_operational_timezone: requireOperationalTimezone(input.operationalTimezone),
        p_financial_timezone: input.financialTimezone !== undefined ? requireFinancialTimezone(input.financialTimezone) : null
      }
      : {})
  };

  const { data, error } = await supabase
    .rpc('create_owner_barbershop', payload)
    .single<DatabaseBarbershopBrandingRow>();

  if (error) {
    throw mapOwnerOnboardingError(error);
  }

  return mapBarbershopRow(data);
};

/**
 * Troca o endereço do link público da barbearia do dono. O banco
 * registra o endereço anterior como apelido permanente, então link
 * já compartilhado continua abrindo e aponta para o endereço atual.
 * Antes da migração 080, a função não existe e a tela recebe aviso
 * claro de indisponibilidade, sem sucesso falso.
 */
export const changeBarbershopSlug = async (newSlug: string): Promise<string> => {
  const normalizedSlug = normalizeBarbershopSlug(newSlug);
  if (!isValidBarbershopSlug(normalizedSlug)) throw new Error(BARBERSHOP_SLUG_ERROR);
  if (shouldUseLocalFallback) {
    throw new Error('A troca do endereço só está disponível com a conta conectada.');
  }
  assertOperationalSupabase();
  const { data, error } = await supabase
    .rpc('change_barbershop_slug', { p_new_slug: normalizedSlug });
  if (error) {
    const details = `${error.code || ''} ${error.message || ''}`;
    if (details.includes('BARBERSHOP_SLUG_TAKEN')) {
      throw new Error('Este endereço da página já está em uso. Escolha outro.');
    }
    if (details.includes('BARBERSHOP_SLUG_RESERVED')) {
      throw new Error('Este endereço é reservado pelo sistema. Escolha outro.');
    }
    if (details.includes('BARBERSHOP_SLUG_CHANGE_NOT_ALLOWED')) {
      throw new Error('Somente o dono da barbearia pode trocar o endereço do link.');
    }
    if (details.includes('change_barbershop_slug')) {
      throw new Error('A troca do endereço ainda não está disponível. Tente novamente mais tarde.');
    }
    throw new Error('Não foi possível trocar o endereço do link. Tente novamente.');
  }
  return typeof data === 'string' && data ? data : normalizedSlug;
};

/** Compatibilidade com a correção de endereço antigo fora da faixa. */
export const correctBarbershopSlug = changeBarbershopSlug;
