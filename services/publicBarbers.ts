import { assertOperationalSupabase, shouldUseLocalFallback } from '../lib/supabase';
import type { BarberOption } from '../types';
import { normalizeProfessionalName } from '../utils/professionalName';
import { listBarbers } from './barberRepository';

/**
 * Barbeiros ativos da página pública, lidos pela rota do servidor com
 * a barbearia resolvida pelo endereço do link. O navegador não lê a
 * tabela de barbeiros direto, então visitante não lista profissionais
 * de outras barbearias. Resposta fora da forma esperada é erro, nunca
 * lista vazia apresentada como barbearia sem barbeiros.
 */

type PublicBarberRow = {
  id: string;
  name: string;
  barbershop_id: string;
  active: boolean;
  photo_path: string | null;
};

const isPublicBarberRow = (value: unknown, barbershopId?: string): value is PublicBarberRow => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' && row.id.length > 0
    && typeof row.name === 'string' && row.name.length > 0
    && typeof row.barbershop_id === 'string'
    && (!barbershopId || row.barbershop_id === barbershopId)
    && row.active === true
    && (row.photo_path === null || typeof row.photo_path === 'string');
};

export const listPublicBarbers = async (
  barbershopSlug: string,
  barbershopId?: string
): Promise<BarberOption[]> => {
  const scopedSlug = barbershopSlug.trim().toLowerCase();
  if (!scopedSlug) throw new Error('Barbearia não encontrada ou indisponível.');
  if (shouldUseLocalFallback) return listBarbers(barbershopId);
  assertOperationalSupabase();

  const response = await fetch(`/api/public-booking/barbers?slug=${encodeURIComponent(scopedSlug)}`, {
    method: 'GET',
    headers: { accept: 'application/json' }
  });
  const body = await response.json().catch(() => null) as { barbers?: unknown; code?: string } | null;
  if (!response.ok || !body || !Array.isArray(body.barbers)
    || !body.barbers.every((row) => isPublicBarberRow(row, barbershopId))) {
    throw new Error(body?.code || 'PUBLIC_BOOKING_UNAVAILABLE');
  }

  return (body.barbers as PublicBarberRow[]).map((row) => ({
    id: row.id,
    name: normalizeProfessionalName(row.name),
    photoPath: row.photo_path,
    barbershopId: row.barbershop_id,
    active: row.active
  }));
};
