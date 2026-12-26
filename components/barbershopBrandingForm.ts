import { Barbershop, BarbershopBusinessDayKey, BarbershopBusinessHours } from '../types';
import { AppRole } from '../services/authRepository';
import { BarbershopBrandingImageType, BarbershopBrandingInput } from '../services/barbershopRepository';
import { DEFAULT_BARBERSHOP_BUSINESS_HOURS, DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES, normalizeBarbershopBusinessHours, normalizeBarbershopSlotStepMinutes } from '../utils/scheduling';
import { formatBrazilianWhatsApp, normalizeBrazilianWhatsAppForSave } from '../utils/brazilianPhone';
import { normalizeInstagramUrl } from '../utils/instagramHandle';

/**
 * Dados e regras do formulário de presença pública, fora do componente
 * para a tela ficar abaixo do teto de linhas e a mesclagem com dados
 * recarregados do servidor ser testável sem renderizar.
 */

export type BarbershopBrandingFormData = {
  name: string;
  phone: string;
  address: string;
  whatsapp: string;
  instagramUrl: string;
  description: string;
  logoUrl: string;
  coverImageUrl: string;
  primaryColor: string;
  secondaryColor: string;
  businessHours: BarbershopBusinessHours;
  slotStepMinutes: number;
};

export const BUSINESS_DAY_FIELDS: Array<{ key: BarbershopBusinessDayKey; label: string }> = [
  { key: 'sunday', label: 'Domingo' },
  { key: 'monday', label: 'Segunda' },
  { key: 'tuesday', label: 'Terça' },
  { key: 'wednesday', label: 'Quarta' },
  { key: 'thursday', label: 'Quinta' },
  { key: 'friday', label: 'Sexta' },
  { key: 'saturday', label: 'Sábado' }
];

export const SLOT_STEP_OPTIONS = [15, 30, 45, 60] as const;

/** Fail-closed: só o dono confirmado vê controles de edição. */
export const canManageBarbershopBranding = (role?: AppRole | null): boolean => role === 'owner';

export const getBarbershopBrandingFormData = (barbershop: Barbershop | null): BarbershopBrandingFormData => ({
  name: barbershop?.name || '',
  phone: formatBrazilianWhatsApp(barbershop?.phone || ''),
  address: barbershop?.address || '',
  whatsapp: formatBrazilianWhatsApp(barbershop?.whatsapp || ''),
  instagramUrl: barbershop?.instagramUrl || '',
  description: barbershop?.description || '',
  logoUrl: barbershop?.logoUrl || '',
  coverImageUrl: barbershop?.coverImageUrl || '',
  primaryColor: barbershop?.primaryColor || '#1f4a38',
  secondaryColor: barbershop?.secondaryColor || '#dce7e0',
  businessHours: normalizeBarbershopBusinessHours(barbershop?.businessHours || DEFAULT_BARBERSHOP_BUSINESS_HOURS),
  slotStepMinutes: normalizeBarbershopSlotStepMinutes(barbershop?.slotStepMinutes || DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES)
});

export const getBarbershopBrandingSaveInput = (formData: BarbershopBrandingFormData): BarbershopBrandingInput => ({
  name: formData.name,
  phone: normalizeBrazilianWhatsAppForSave(formData.phone),
  address: formData.address,
  whatsapp: normalizeBrazilianWhatsAppForSave(formData.whatsapp),
  // Formato guiado normaliza; valor antigo fora do formato é preservado
  // aqui e pedido para correção na tela que mostra o campo.
  instagramUrl: normalizeInstagramUrl(formData.instagramUrl) ?? formData.instagramUrl.trim(),
  description: formData.description,
  logoUrl: formData.logoUrl,
  coverImageUrl: formData.coverImageUrl,
  primaryColor: formData.primaryColor,
  secondaryColor: formData.secondaryColor,
  businessHours: normalizeBarbershopBusinessHours(formData.businessHours),
  slotStepMinutes: normalizeBarbershopSlotStepMinutes(formData.slotStepMinutes)
});

export const getBarbershopBrandingImageField = (type: BarbershopBrandingImageType): 'logoUrl' | 'coverImageUrl' => (
  type === 'logo' ? 'logoUrl' : 'coverImageUrl'
);

const sameField = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Algum campo difere do último dado recebido do servidor. */
export const isBarbershopBrandingFormDirty = (
  current: BarbershopBrandingFormData,
  baseline: BarbershopBrandingFormData
): boolean => (Object.keys(baseline) as Array<keyof BarbershopBrandingFormData>)
  .some((field) => !sameField(current[field], baseline[field]));

/**
 * Recarregar dados do servidor nunca apaga edição não salva: campo que o
 * dono alterou em relação à base anterior fica como está; campo intacto
 * recebe o valor novo. Trocar de barbearia é responsabilidade de quem
 * chama (reset completo), para edição de uma nunca vazar para outra.
 */
export const mergeBarbershopBrandingForm = (
  current: BarbershopBrandingFormData,
  baseline: BarbershopBrandingFormData,
  nextServer: BarbershopBrandingFormData
): BarbershopBrandingFormData => {
  const merged = { ...nextServer };
  (Object.keys(baseline) as Array<keyof BarbershopBrandingFormData>).forEach((field) => {
    if (!sameField(current[field], baseline[field])) {
      (merged as Record<string, unknown>)[field] = current[field];
    }
  });
  return merged;
};
