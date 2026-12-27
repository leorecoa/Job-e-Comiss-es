import { callBookingRpcPaged, jsonResponse, statusForPublicCode } from './_shared.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CATALOG_CACHE_CONTROL = 'public, s-maxage=60, stale-while-revalidate=120';

type PublicServiceRow = {
  id: string;
  name: string;
  price: number | string;
  duration_minutes: number;
};

const isPublicServiceRow = (value: unknown): value is PublicServiceRow => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  const price = typeof row.price === 'number' || typeof row.price === 'string'
    ? Number(row.price)
    : Number.NaN;
  return typeof row.id === 'string' && row.id.length > 0
    && typeof row.name === 'string' && row.name.length > 0
    && Number.isFinite(price) && price >= 0
    && typeof row.duration_minutes === 'number'
    && Number.isFinite(row.duration_minutes) && row.duration_minutes > 0;
};

export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405, 'no-store');
  }

  const slug = new URL(request.url, 'http://localhost').searchParams.get('slug')?.trim().toLowerCase() || '';
  if (slug.length < 3 || slug.length > 80 || !SLUG_PATTERN.test(slug)) {
    return jsonResponse({ code: 'PUBLIC_APPOINTMENT_INVALID_TENANT' }, 400, 'no-store');
  }

  const result = await callBookingRpcPaged(
    'get_public_services_by_slug',
    { p_slug: slug },
    'name.asc,id.asc'
  );
  if (result.errorCode) return jsonResponse({ code: result.errorCode }, statusForPublicCode(result.errorCode), 'no-store');

  // Resposta fora da forma esperada não vira catálogo vazio cacheado:
  // erro sem cache, para a página mostrar indisponibilidade e tentar de novo.
  if (!Array.isArray(result.data) || !result.data.every(isPublicServiceRow)) {
    return jsonResponse({ code: 'PUBLIC_BOOKING_UNAVAILABLE' }, 503, 'no-store');
  }

  const services = result.data.map((service) => ({
    id: service.id,
    name: service.name,
    price: Number(service.price),
    duration_minutes: service.duration_minutes
  }));

  return jsonResponse({ services }, 200, CATALOG_CACHE_CONTROL);
}
