import { AppSettings, BarberOption, Barbershop } from '../types';
import { getBrazilianWhatsAppUrl } from './brazilianPhone';
import { normalizeInstagramUrl } from './instagramHandle';

/**
 * Identidade pública da barbearia no agendamento: opções de barbeiro,
 * marca/conteúdo da página e links de contato/calendário/compartilhamento.
 * Funções puras extraídas de PublicBookingPage sem mudança de comportamento.
 */

export type PublicBarberOption = {
  value: string;
  id: string;
  name: string;
  barbershopId?: string;
  active?: boolean;
  photoPath?: string | null;
};

export const getTodayString = (timeZone?: string | null): string => {
  const d = new Date();
  if (timeZone) {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
    const part = (type: string) => parts.find((item) => item.type === type)?.value;
    return `${part('year')}-${part('month')}-${part('day')}`;
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

const normalizeSlugLabel = (slug?: string): string | null => {
  const trimmed = slug?.trim();
  if (!trimmed) return null;

  return trimmed.replace(/-/g, ' ');
};

const isBarberOption = (barber: unknown): barber is BarberOption => {
  return (
    typeof barber === 'object' &&
    barber !== null &&
    'id' in barber &&
    'name' in barber
  );
};


export const normalizePublicBarberOptions = (
  barbers: Array<BarberOption | string> = []
): PublicBarberOption[] => {
  const byValue = new Map<string, PublicBarberOption>();

  barbers.forEach((barber) => {
    if (!isBarberOption(barber)) return;

    const id = barber.id?.trim();
    const name = barber.name?.trim();

    if (!id || !name) return;

    byValue.set(`id:${id}`, {
      value: `id:${id}`,
      id,
      name,
      photoPath: barber.photoPath,
      barbershopId: barber.barbershopId,
      active: barber.active !== false
    });
  });

  return Array.from(byValue.values());
};

export const getPublicBookingBranding = (
  barbershop: Barbershop | null,
  settings: AppSettings,
  barbershopSlug?: string
) => {
  const explicitSlug = barbershopSlug?.trim();
  const hasExplicitSlug = Boolean(explicitSlug);
  const slugLabel = normalizeSlugLabel(explicitSlug);
  const fallbackShopName = hasExplicitSlug
    ? (slugLabel || 'Agendamento')
    : 'Escolha uma barbearia';
  const shopName = barbershop?.name?.trim() || fallbackShopName;
  const logoUrl = barbershop?.logoUrl?.trim() || null;
  const coverImageUrl = barbershop?.coverImageUrl?.trim() || null;
  const description = barbershop?.description?.trim() || null;
  const address = barbershop?.address?.trim() || null;
  const whatsapp = barbershop?.whatsapp?.trim() || barbershop?.phone?.trim() || null;
  const instagramUrl = barbershop?.instagramUrl?.trim() || null;
  const primaryColor = barbershop?.primaryColor?.trim() || null;
  const secondaryColor = barbershop?.secondaryColor?.trim() || null;

  return {
    shopName,
    logoUrl,
    coverImageUrl,
    description,
    address,
    whatsapp,
    instagramUrl,
    primaryColor,
    secondaryColor,
    hasVisualBranding: Boolean(logoUrl || coverImageUrl || description || address || whatsapp || instagramUrl || primaryColor || secondaryColor)
  };
};

const toCalendarUtcStamp = (isoDate: string): string | null => {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
};

/**
 * Link "Adicionar ao calendário" (Google Calendar) montado só com os dados da
 * reserva já confirmada. É apresentação: nenhum dado novo é enviado ao backend.
 */
export const getPublicBookingCalendarUrl = ({
  title,
  startAt,
  endAt,
  details,
  location
}: {
  title: string;
  startAt: string;
  endAt: string;
  details?: string | null;
  location?: string | null;
}): string | null => {
  const start = toCalendarUtcStamp(startAt);
  const end = toCalendarUtcStamp(endAt);
  if (!start || !end) return null;
  const params = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${start}/${end}` });
  if (details) params.set('details', details);
  if (location) params.set('location', location);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};

/** Compartilhar a reserva no WhatsApp: texto pronto, sem destinatário inventado. */
export const getPublicBookingShareUrl = (message: string): string =>
  `https://wa.me/?text=${encodeURIComponent(message)}`;

const DEFAULT_PUBLIC_BOOKING_DESCRIPTION = 'Corte, barba e acabamento com horário marcado.';

export const getPublicBookingLandingContent = (branding: ReturnType<typeof getPublicBookingBranding>) => {
  const description = branding.description
    || (branding.shopName === 'Escolha uma barbearia'
      ? 'Use o link público da sua barbearia para abrir a agenda correta.'
      : DEFAULT_PUBLIC_BOOKING_DESCRIPTION);

  return {
    eyebrow: 'Reserva oficial',
    headline: branding.shopName,
    subheadline: 'Agende seu horário',
    description,
    ctaLabel: 'Agendar agora',
    trustItems: ['Horário reservado', 'Atendimento por barbeiro']
  };
};

export const getPublicBookingContactLinks = (branding: ReturnType<typeof getPublicBookingBranding>) => ({
  whatsapp: branding.whatsapp ? getWhatsAppHref(branding.whatsapp) : null,
  // Valor antigo em qualquer formato aceito vira link válido; formato
  // inválido não mostra botão quebrado na página pública.
  instagram: branding.instagramUrl ? normalizeInstagramUrl(branding.instagramUrl) || null : null,
  address: branding.address || null
});

const getExternalHref = (value: string): string => {
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value}`;
};

const getWhatsAppHref = (value: string): string => (
  getBrazilianWhatsAppUrl(value) ?? getExternalHref(value)
);

export const getTimeValueInMinutes = (timeInput: string): number => {
  const [hours, minutes] = timeInput.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
};

export const isSafeHexColor = (value: string | null): value is string => {
  return Boolean(value && /^#[0-9a-f]{6}$/i.test(value));
};

/**
 * Cor de texto legível sobre a cor escolhida pela barbearia: escolhe
 * entre tinta editorial e papel quente pela luminância relativa
 * (WCAG), para o botão principal nunca ficar ilegível — antes o texto
 * era sempre preto, invisível sobre cores escuras.
 */
export const getReadableTextColor = (hexColor: string): string => {
  if (!isSafeHexColor(hexColor)) return '#f3f1eb';
  const channel = (offset: number): number => {
    const value = parseInt(hexColor.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance > 0.32 ? '#14150f' : '#f3f1eb';
};

/**
 * Variáveis CSS da identidade da barbearia para a página pública.
 * Os estilos escopados em `.ui-public-shell` consomem estas variáveis
 * com os tokens editoriais como fallback, então barbearia sem cor
 * configurada mantém exatamente o visual padrão da plataforma.
 */
export const getShopThemeStyle = (
  primaryColor: string,
  secondaryColor: string
): Record<string, string> => ({
  '--shop-primary': primaryColor,
  '--shop-secondary': secondaryColor,
  '--shop-on-primary': getReadableTextColor(primaryColor),
  '--shop-primary-soft': `${primaryColor}1f`,
  '--shop-secondary-soft': `${secondaryColor}66`
});
