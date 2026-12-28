import { assertOperationalSupabase, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { Barbershop, BarbershopBusinessHours } from '../types';
import { FINANCIAL_TIMEZONE_ERROR, requireFinancialTimezone } from '../utils/financialTimezone';
import { OPERATIONAL_TIMEZONE_ERROR, requireOperationalTimezone } from '../utils/operationalTimezone';
import { DEFAULT_BARBERSHOP_BUSINESS_HOURS, DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES, normalizeBarbershopBusinessHours, normalizeBarbershopSlotStepMinutes } from '../utils/scheduling';
import {
  BARBERSHOP_SLUG_ERROR, getBarbershopTextLimitError, isValidBarbershopSlug,
  normalizeBarbershopSlug
} from '../utils/barbershopOnboardingValidation';

export { normalizeBarbershopSlug };

const DEFAULT_LOCAL_BARBERSHOP_SLUG = 'barbearia-local';
const LOCAL_BARBERSHOP_STORAGE_KEY = 'barbearia_barbershop_branding';

type DatabaseBarbershopRow = {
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

type DatabaseBarbershopBrandingRow = DatabaseBarbershopRow & {
  logo_url: string | null;
  cover_image_url: string | null;
  description: string | null;
  instagram_url: string | null;
  whatsapp: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  business_hours: unknown | null;
  slot_step_minutes: number | null;
};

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

export type BarbershopBrandingImageType = 'logo' | 'cover';

export type BarbershopBrandingImageUploadInput = {
  barbershopId: string;
  file: File;
  type: BarbershopBrandingImageType;
};

const BRANDING_STORAGE_BUCKET = 'barbershop-branding';
const BRANDING_ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const;
const BRANDING_ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const BRANDING_MAX_BYTES: Record<BarbershopBrandingImageType, number> = {
  logo: 2 * 1024 * 1024,
  cover: 5 * 1024 * 1024
};

const normalizeWhitespace = (value: string): string => value.trim().replace(/\s+/g, ' ');

const mapBarbershopRow = (row: DatabaseBarbershopRow | DatabaseBarbershopBrandingRow): Barbershop => {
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

const isMissingBrandingColumnError = (error: { message?: string; code?: string }): boolean => {
  const message = error.message || '';
  return error.code === '42703' || /logo_url|cover_image_url|instagram_url|whatsapp|description|primary_color|secondary_color|business_hours|slot_step_minutes/i.test(message);
};

const readLocalBarbershop = (): Barbershop => {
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

const writeLocalBarbershop = (barbershop: Barbershop): void => {
  try {
    localStorage.setItem(LOCAL_BARBERSHOP_STORAGE_KEY, JSON.stringify(barbershop));
  } catch {
    // Ignore local persistence failures; the in-memory caller state still updates.
  }
};

const BRANDING_WITH_HOURS_SELECT = 'id,name,slug,phone,address,logo_url,cover_image_url,description,instagram_url,whatsapp,primary_color,secondary_color,business_hours,slot_step_minutes,active';
const BASIC_SELECT = 'id,name,slug,phone,address,active';
const INTERNAL_BRANDING_SELECT = `${BRANDING_WITH_HOURS_SELECT},financial_timezone,operational_timezone`;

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
  if (!row || row.slug !== scopedSlug || row.active !== true || typeof row.id !== 'string' || typeof row.name !== 'string'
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
  OWNER_ONBOARDING_SLUG_TAKEN: 'Este endereço de link já está em uso. Escolha outro.',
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

export const getBarbershopBrandingImageExtension = (fileName: string): string => {
  const extension = fileName.split('.').pop()?.toLowerCase() || '';
  return extension === 'jpg' ? 'jpg' : extension;
};

export const validateBarbershopBrandingImageFile = (
  file: Pick<File, 'name' | 'size' | 'type'>,
  type: BarbershopBrandingImageType
): string => {
  const extension = getBarbershopBrandingImageExtension(file.name);

  if (!BRANDING_ALLOWED_EXTENSIONS.includes(extension as typeof BRANDING_ALLOWED_EXTENSIONS[number]) || !BRANDING_ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new Error('Use uma imagem PNG, JPG, JPEG ou WEBP.');
  }

  if (file.size > BRANDING_MAX_BYTES[type]) {
    throw new Error(type === 'logo' ? 'A logo deve ter no máximo 2MB.' : 'A imagem de capa deve ter no máximo 5MB.');
  }

  return extension;
};

// Cada envio gera um caminho novo (versão única no nome do arquivo), para a
// imagem substituída ter endereço diferente da anterior e aparecer na hora
// na prévia e na página pública, sem esperar o cache do navegador expirar.
export const getBarbershopBrandingImagePath = (
  barbershopId: string,
  type: BarbershopBrandingImageType,
  extension: string,
  version: string = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
): string => `${barbershopId}/${type}-${version}.${extension}`;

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
 * Corrige o endereço do link de barbearia antiga fora da faixa atual
 * (3 a 80 caracteres), cujo link público não abre. A função do banco
 * só aceita a correção nesse caso: endereço válido não muda por aqui,
 * para nenhum link já compartilhado quebrar.
 */
export const correctBarbershopSlug = async (newSlug: string): Promise<string> => {
  const normalizedSlug = normalizeBarbershopSlug(newSlug);
  if (!isValidBarbershopSlug(normalizedSlug)) throw new Error(BARBERSHOP_SLUG_ERROR);
  if (shouldUseLocalFallback) {
    throw new Error('A correção do endereço só está disponível com a conta conectada.');
  }
  assertOperationalSupabase();
  const { data, error } = await supabase
    .rpc('correct_barbershop_slug', { p_new_slug: normalizedSlug });
  if (error) {
    const details = `${error.code || ''} ${error.message || ''}`;
    if (details.includes('BARBERSHOP_SLUG_TAKEN')) {
      throw new Error('Este endereço de link já está em uso. Escolha outro.');
    }
    if (details.includes('BARBERSHOP_SLUG_CORRECTION_NOT_ALLOWED')) {
      throw new Error('O endereço atual do link já está válido e não pode ser alterado por aqui.');
    }
    if (details.includes('correct_barbershop_slug')) {
      throw new Error('A correção do endereço ainda não está disponível. Tente novamente mais tarde.');
    }
    throw new Error('Não foi possível corrigir o endereço do link. Tente novamente.');
  }
  return typeof data === 'string' && data ? data : normalizedSlug;
};

export const uploadBarbershopBrandingImage = async ({
  barbershopId,
  file,
  type
}: BarbershopBrandingImageUploadInput): Promise<string> => {
  if (!barbershopId?.trim()) {
    throw new Error('Barbearia não encontrada para enviar a imagem.');
  }

  if (shouldUseLocalFallback) {
    throw new Error('O envio de imagens só está disponível com a conta conectada.');
  }
  assertOperationalSupabase();

  const extension = validateBarbershopBrandingImageFile(file, type);
  const path = getBarbershopBrandingImagePath(barbershopId, type, extension);
  const bucket = supabase.storage.from(BRANDING_STORAGE_BUCKET);
  const { error } = await bucket.upload(path, file, {
    cacheControl: '3600',
    upsert: true
  });

  if (error) throw error;

  const { data } = bucket.getPublicUrl(path);
  if (!data.publicUrl) {
    throw new Error('Não foi possível gerar a URL pública da imagem.');
  }

  return data.publicUrl;
};
