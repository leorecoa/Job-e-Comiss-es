import { getServerCredentials, jsonResponse } from './_shared.js';
import { resolveSlugAliasBarbershopId } from './_slugAlias.js';

/**
 * Barbeiros ativos de uma barbearia para a página pública, resolvidos
 * pelo endereço do link. O navegador não lê a tabela de barbeiros
 * direto: sem isso, qualquer visitante listaria os profissionais de
 * todas as barbearias. Projeção fixa e filtro de barbearia no servidor.
 */

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PAGE_SIZE = 1000;
const MAX_PAGES = 10;

type PublicBarberRow = {
  id: string;
  name: string;
  barbershop_id: string;
  active: boolean;
  photo_path: string | null;
};

const isPublicBarberRow = (value: unknown, barbershopId: string): value is PublicBarberRow => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' && row.id.length > 0
    && typeof row.name === 'string' && row.name.length > 0
    && row.barbershop_id === barbershopId
    && row.active === true
    && (row.photo_path === null || typeof row.photo_path === 'string');
};

export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405, 'no-store');
  const slug = new URL(request.url, 'http://localhost').searchParams.get('slug')?.trim().toLowerCase() || '';
  if (slug.length < 3 || slug.length > 80 || !SLUG_PATTERN.test(slug)) {
    return jsonResponse({ code: 'PUBLIC_APPOINTMENT_INVALID_TENANT' }, 400, 'no-store');
  }

  const unavailable = () => jsonResponse({ code: 'PUBLIC_BOOKING_UNAVAILABLE' }, 503, 'no-store');
  const credentials = getServerCredentials();
  if (!credentials) return unavailable();
  const headers = { apikey: credentials.key, authorization: `Bearer ${credentials.key}` };

  try {
    const fetchShop = (filter: Record<string, string>) => {
      const shopQuery = new URLSearchParams({ select: 'id,slug,active', ...filter, active: 'eq.true', limit: '1' });
      return fetch(`${credentials.url}/rest/v1/barbershops?${shopQuery}`, {
        headers, signal: AbortSignal.timeout(8_000)
      });
    };
    let shopResponse = await fetchShop({ slug: `eq.${slug}` });
    if (!shopResponse.ok) return unavailable();
    let shops: unknown = await shopResponse.json();
    let aliasShopId: string | null = null;
    if (Array.isArray(shops) && shops.length === 0) {
      aliasShopId = await resolveSlugAliasBarbershopId(slug);
      if (aliasShopId) {
        shopResponse = await fetchShop({ id: `eq.${aliasShopId}` });
        if (!shopResponse.ok) return unavailable();
        shops = await shopResponse.json();
      }
    }
    if (!Array.isArray(shops) || shops.length > 1) return unavailable();
    if (!shops.length) return jsonResponse({ barbers: [] }, 200, 'no-store');
    const shop = shops[0] as Record<string, unknown>;
    if (typeof shop.id !== 'string' || typeof shop.slug !== 'string' || !shop.slug || shop.active !== true
      || (aliasShopId ? shop.id !== aliasShopId : shop.slug !== slug)) return unavailable();

    const barbers: PublicBarberRow[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const query = new URLSearchParams({
        select: 'id,name,barbershop_id,active,photo_path',
        barbershop_id: `eq.${shop.id}`,
        active: 'eq.true',
        order: 'name.asc,id.asc',
        limit: String(PAGE_SIZE),
        offset: String(page * PAGE_SIZE)
      });
      const response = await fetch(`${credentials.url}/rest/v1/barbers?${query}`, {
        headers, signal: AbortSignal.timeout(8_000)
      });
      if (!response.ok) return unavailable();
      const rows: unknown = await response.json();
      if (!Array.isArray(rows) || !rows.every((row) => isPublicBarberRow(row, shop.id as string))) {
        return unavailable();
      }
      barbers.push(...rows);
      if (rows.length < PAGE_SIZE) {
        return jsonResponse(
          { barbers: barbers.map(({ id, name, barbershop_id, active, photo_path }) => ({ id, name, barbershop_id, active, photo_path })) },
          200,
          'public, s-maxage=60, stale-while-revalidate=120'
        );
      }
    }
    return unavailable();
  } catch {
    return unavailable();
  }
}
