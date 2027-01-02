import { getServerCredentials, jsonResponse } from './_shared.js';
import { resolveSlugAliasBarbershopId } from './_slugAlias.js';
import { planFeatureAllowed } from './_planFeatures.js';

const PUBLIC_FIELDS = [
  'id', 'name', 'slug', 'phone', 'address', 'logo_url', 'cover_image_url',
  'description', 'instagram_url', 'google_reviews_url', 'google_reviews_enabled',
  'whatsapp', 'primary_color', 'secondary_color',
  'business_hours', 'slot_step_minutes', 'active', 'operational_timezone'
] as const;

// Leitura anterior às colunas de avaliações: se a migração ainda não
// chegou ao banco, o agendamento público segue respondendo sem o botão.
const LEGACY_PUBLIC_FIELDS = PUBLIC_FIELDS.filter(
  (field) => field !== 'google_reviews_url' && field !== 'google_reviews_enabled'
);

export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405, 'no-store');
  const slug = new URL(request.url, 'http://localhost').searchParams.get('slug')?.trim().toLowerCase() || '';
  if (slug.length < 3 || slug.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return jsonResponse({ code: 'PUBLIC_APPOINTMENT_INVALID_TENANT' }, 400, 'no-store');
  }

  const unavailable = () => jsonResponse({ code: 'PUBLIC_BOOKING_UNAVAILABLE' }, 503, 'no-store');
  const credentials = getServerCredentials();
  if (!credentials) return unavailable();

  try {
    // Fixed projection and tenant filter: callers cannot choose columns or filters.
    const fetchShop = (fields: readonly string[], filter: Record<string, string> = { slug: `eq.${slug}` }) => {
      const query = new URLSearchParams({ select: fields.join(','), ...filter, active: 'eq.true', limit: '1' });
      return fetch(`${credentials.url}/rest/v1/barbershops?${query}`, {
        headers: { apikey: credentials.key, authorization: `Bearer ${credentials.key}` },
        signal: AbortSignal.timeout(8_000)
      });
    };
    let response = await fetchShop(PUBLIC_FIELDS);
    if (!response.ok) response = await fetchShop(LEGACY_PUBLIC_FIELDS);
    if (!response.ok) return unavailable();
    let rows: unknown = await response.json();
    let aliasShopId: string | null = null;
    if (Array.isArray(rows) && rows.length === 0) {
      aliasShopId = await resolveSlugAliasBarbershopId(slug);
      if (aliasShopId) {
        response = await fetchShop(PUBLIC_FIELDS, { id: `eq.${aliasShopId}` });
        if (!response.ok) response = await fetchShop(LEGACY_PUBLIC_FIELDS, { id: `eq.${aliasShopId}` });
        if (!response.ok) return unavailable();
        rows = await response.json();
      }
    }
    if (!Array.isArray(rows) || rows.length > 1) return unavailable();
    if (!rows.length) return jsonResponse({ barbershop: null }, 200, 'no-store');
    const row = rows[0] as Record<string, unknown>;
    // Avaliações do Google são recurso de plano (082): fora do plano
    // a exibição some da página pública, sem apagar link/configuração.
    // Antes da migração a leitura devolve null e nada muda.
    if (row.google_reviews_enabled === true && typeof row.id === 'string') {
      const allowed = await planFeatureAllowed(row.id, 'google_reviews');
      if (allowed === false) row.google_reviews_enabled = false;
    }
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || typeof row.name !== 'string'
      || typeof row.slug !== 'string' || !row.slug || row.active !== true
      || (aliasShopId ? row.id !== aliasShopId : row.slug !== slug)
      || !(row.operational_timezone === null || typeof row.operational_timezone === 'string')) return unavailable();
    return jsonResponse({ barbershop: Object.fromEntries(PUBLIC_FIELDS.map((field) => [field, row[field]])) }, 200, 'no-store');
  } catch {
    return unavailable();
  }
}
