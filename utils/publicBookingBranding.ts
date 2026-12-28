import { AppSettings, BarberOption, Barbershop } from '../types';
import { getBrazilianWhatsAppUrl } from './brazilianPhone';
import { normalizeInstagramUrl } from './instagramHandle';
import { resolveGoogleReviewsUrl } from './googleReviews';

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
  const googleReviewsUrl = resolveGoogleReviewsUrl(barbershop?.googleReviewsEnabled, barbershop?.googleReviewsUrl);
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
    googleReviewsUrl,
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
  googleReviews: branding.googleReviewsUrl || null,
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

type RgbColor = { red: number; green: number; blue: number };

const parseHexColor = (hexColor: string): RgbColor | null => {
  if (!isSafeHexColor(hexColor)) return null;
  return {
    red: parseInt(hexColor.slice(1, 3), 16),
    green: parseInt(hexColor.slice(3, 5), 16),
    blue: parseInt(hexColor.slice(5, 7), 16)
  };
};

const toHexColor = ({ red, green, blue }: RgbColor): string => {
  const channel = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0');
  return `#${channel(red)}${channel(green)}${channel(blue)}`;
};

/** Luminância relativa WCAG de uma cor hexadecimal. */
const getRelativeLuminance = (hexColor: string): number => {
  const rgb = parseHexColor(hexColor);
  if (!rgb) return 0;
  const channel = (value: number): number => {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb.red) + 0.7152 * channel(rgb.green) + 0.0722 * channel(rgb.blue);
};

/** Razão de contraste WCAG entre duas cores hexadecimais (1 a 21). */
export const getContrastRatio = (first: string, second: string): number => {
  const firstLuminance = getRelativeLuminance(first);
  const secondLuminance = getRelativeLuminance(second);
  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);
  return (lighter + 0.05) / (darker + 0.05);
};

/**
 * Cor de texto legível sobre a cor escolhida pela barbearia: escolhe
 * entre tinta editorial e papel quente pela luminância relativa
 * (WCAG), para o botão principal nunca ficar ilegível — antes o texto
 * era sempre preto, invisível sobre cores escuras.
 */
export const getReadableTextColor = (hexColor: string): string => {
  if (!isSafeHexColor(hexColor)) return '#f3f1eb';
  return getRelativeLuminance(hexColor) > 0.32 ? '#14150f' : '#f3f1eb';
};

/** Verde-garrafa da plataforma: reserva quando a cor da loja não sustenta texto. */
export const SHOP_ACCENT_FALLBACK = '#1f4a38';

/**
 * Tom da cor da barbearia seguro para texto, borda, selo e botão
 * primário no fluxo público. A cor crua continua decorativa (capa,
 * faixa), mas nunca pinta texto: cor clara como âmbar ou amarelo
 * sobre a superfície clara some — era o que apagava data e preço do
 * resumo confirmado. Aqui o matiz é preservado e o tom escurece até
 * atingir contraste AA (4,5:1) sobre branco, sobre o sage da seleção
 * (#dce7e0) e com texto papel claro sobre ele. Cor quase branca, sem
 * matiz para preservar, cai para o verde-garrafa.
 */
export const getShopAccentColor = (hexColor: string): string => {
  const rgb = parseHexColor(hexColor);
  if (!rgb) return SHOP_ACCENT_FALLBACK;
  const channels = [rgb.red, rgb.green, rgb.blue];
  const isNearWhite = Math.min(...channels) >= 235 && Math.max(...channels) - Math.min(...channels) <= 16;
  if (isNearWhite) return SHOP_ACCENT_FALLBACK;

  const surfaces = ['#ffffff', '#dce7e0', '#f7f7f5'];
  let candidate = toHexColor(rgb);
  let factor = 1;
  while (surfaces.some((surface) => getContrastRatio(candidate, surface) < 4.5) && factor > 0.05) {
    factor *= 0.92;
    candidate = toHexColor({
      red: rgb.red * factor,
      green: rgb.green * factor,
      blue: rgb.blue * factor
    });
  }
  return candidate;
};

/** Tom mais escuro do destaque, para o estado de passagem do botão primário. */
export const getShopAccentHoverColor = (hexColor: string): string => {
  const rgb = parseHexColor(getShopAccentColor(hexColor));
  if (!rgb) return SHOP_ACCENT_FALLBACK;
  return toHexColor({ red: rgb.red * 0.85, green: rgb.green * 0.85, blue: rgb.blue * 0.85 });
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
  '--shop-secondary-soft': `${secondaryColor}66`,
  // Destaque com contraste garantido: é ele que pinta texto, borda,
  // selo de seleção e botão primário; a cor crua fica decorativa.
  '--shop-accent': getShopAccentColor(primaryColor),
  '--shop-accent-hover': getShopAccentHoverColor(primaryColor),
  '--shop-on-accent': '#f7f7f5'
});
