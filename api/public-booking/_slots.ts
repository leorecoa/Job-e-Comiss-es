import { callBookingRpcPaged, jsonResponse } from './_shared.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLOT_CACHE_CONTROL = 'public, s-maxage=15, stale-while-revalidate=30';

type SlotRow = {
  barber_id: string | null;
  barber_name: string;
  start_at: string;
  end_at: string;
  status: string;
};

const isSlotRow = (value: unknown): value is SlotRow => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (row.barber_id === null || typeof row.barber_id === 'string')
    && typeof row.barber_name === 'string'
    && typeof row.start_at === 'string' && Number.isFinite(Date.parse(row.start_at))
    && typeof row.end_at === 'string' && Date.parse(row.end_at) > Date.parse(row.start_at)
    && typeof row.status === 'string' && row.status.length > 0;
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
    'get_public_appointment_slots_by_slug',
    { p_slug: slug },
    'start_at.asc,barber_id.asc,end_at.asc,status.asc'
  );
  if (result.errorCode) return jsonResponse({ code: result.errorCode }, 503, 'no-store');

  // Forma inesperada nunca vira resposta pública nem entra no cache:
  // só horário válido, com projeção fixa de campos, é cacheado.
  if (!Array.isArray(result.data) || !result.data.every(isSlotRow)) {
    return jsonResponse({ code: 'PUBLIC_BOOKING_UNAVAILABLE' }, 503, 'no-store');
  }

  return jsonResponse({
    slots: result.data.map(({ barber_id, barber_name, start_at, end_at, status }) => (
      { barber_id, barber_name, start_at, end_at, status }
    ))
  }, 200, SLOT_CACHE_CONTROL);
}
