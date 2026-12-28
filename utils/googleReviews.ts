/**
 * Link de avaliações do Google da barbearia.
 * Só domínios oficiais do Google/Maps são aceitos: o botão público nunca
 * aponta para endereço arbitrário colado nas configurações.
 */

const GOOGLE_REVIEWS_HOSTS = new Set([
  'g.page',
  'maps.app.goo.gl',
  'goo.gl',
  'www.google.com',
  'google.com',
  'maps.google.com',
  'www.google.com.br',
  'google.com.br',
  'maps.google.com.br',
  'search.google.com'
]);

export const GOOGLE_REVIEWS_LINK_ERROR =
  'Cole o link oficial das avaliações da sua barbearia no Google (começa com https://g.page, https://maps.app.goo.gl ou https://www.google.com/maps).';

export const normalizeGoogleReviewsUrl = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.length > 500) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (!GOOGLE_REVIEWS_HOSTS.has(url.hostname.toLowerCase())) return null;
  if (url.username || url.password) return null;
  return url.toString();
};

export const getGoogleReviewsError = (value: string): string | null => {
  if (!value.trim()) return null;
  return normalizeGoogleReviewsUrl(value) ? null : GOOGLE_REVIEWS_LINK_ERROR;
};

/** Link exibido no book: só quando o dono ligou e o link é válido. */
export const resolveGoogleReviewsUrl = (
  enabled: boolean | null | undefined,
  value: string | null | undefined
): string | null => (enabled ? normalizeGoogleReviewsUrl(value) : null);
