import { assertOperationalSupabase, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { Appointment } from '../types';
import {
  createAppointmentConflictError,
  PUBLIC_BOOKING_COMMERCIAL_MESSAGE,
  PUBLIC_BOOKING_ACTIVE_LIMIT_MESSAGE,
  PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE,
  PUBLIC_BOOKING_RATE_LIMIT_MESSAGE
} from '../utils/scheduling';
import { readLocalAppointments } from './internalAppointmentRead';

export type DatabaseWriteError = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
};

/**
 * Disponibilidade e horários ocupados do agendamento público, além da
 * chamada ao proxy público. Separado das escritas para nenhum arquivo
 * do repositório de agendamentos passar do teto de linhas.
 */

type DatabasePublicAppointmentSlotRow = {
  barber_id: string | null;
  start_at: string;
  end_at: string;
};

const PUBLIC_APPOINTMENT_RPC_ERRORS: Record<string, string> = {
  PUBLIC_APPOINTMENT_INVALID_TENANT: 'Barbearia não encontrada ou indisponível.',
  PUBLIC_APPOINTMENT_INVALID_BARBER: 'Barbeiro inválido para esta barbearia.',
  PUBLIC_APPOINTMENT_INACTIVE_BARBER: 'Barbeiro indisponível para agendamento.',
  PUBLIC_APPOINTMENT_INVALID_SERVICE: 'Serviço inválido para esta barbearia.',
  PUBLIC_APPOINTMENT_INACTIVE_SERVICE: 'Serviço indisponível para agendamento.',
  PUBLIC_APPOINTMENT_INVALID_TIME: 'Escolha um horário com pelo menos 30 minutos de antecedência e dentro dos próximos 60 dias.',
  PUBLIC_APPOINTMENT_INVALID_INPUT: 'Confira os dados obrigatórios do agendamento.',
  PUBLIC_APPOINTMENT_RATE_LIMITED: PUBLIC_BOOKING_RATE_LIMIT_MESSAGE,
  PUBLIC_APPOINTMENT_ACTIVE_LIMIT: PUBLIC_BOOKING_ACTIVE_LIMIT_MESSAGE,
  // Loja pausada comercialmente: direciona ao WhatsApp sem revelar o motivo.
  PUBLIC_APPOINTMENT_COMMERCIAL_UNAVAILABLE: PUBLIC_BOOKING_COMMERCIAL_MESSAGE,
  PUBLIC_APPOINTMENT_IDEMPOTENCY_CONFLICT: 'Este envio já foi registrado com outros dados. Recarregue a página e tente novamente.',
  PUBLIC_BOOKING_TURNSTILE_UNCONFIGURED: 'O agendamento online está temporariamente indisponível. Fale com a barbearia pelo WhatsApp para marcar seu horário.'
};

const mapPublicAppointmentRpcError = (error: DatabaseWriteError): Error => {
  const details = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;

  if (details.includes('PUBLIC_APPOINTMENT_SLOT_CONFLICT')) {
    return createAppointmentConflictError(PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE);
  }

  const errorCode = Object.keys(PUBLIC_APPOINTMENT_RPC_ERRORS).find((code) => details.includes(code));
  return new Error(errorCode ? PUBLIC_APPOINTMENT_RPC_ERRORS[errorCode] : 'Não foi possível confirmar este horário. Tente novamente.');
};

export const requestPublicBookingApi = async <T>(input: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(input, init);
  const body = await response.json().catch(() => null) as { code?: string } | null;

  if (!response.ok) {
    const mapped = mapPublicAppointmentRpcError({ message: body?.code || 'PUBLIC_BOOKING_UNAVAILABLE' });
    if (response.status === 429) {
      const rateLimitError = new Error(PUBLIC_BOOKING_RATE_LIMIT_MESSAGE) as Error & { retryAfter?: number };
      const retryAfter = Number(response.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) rateLimitError.retryAfter = retryAfter;
      throw rateLimitError;
    }
    throw mapped;
  }

  return body as T;
};

export type PublicAvailabilitySlot = { start_at: string; end_at: string };

export const listBarberAvailability = async (input: {
  serviceId: string; localDate: string;
}): Promise<PublicAvailabilitySlot[]> => {
  assertOperationalSupabase();
  const { data, error } = await supabase.rpc('get_barber_availability', {
    p_service_id: input.serviceId,
    p_local_date: input.localDate
  });
  if (error) {
    if (error.message?.includes('TIMEZONE_REQUIRED')) throw new Error('Configure o fuso operacional da barbearia antes de agendar.');
    throw new Error('Não foi possível consultar os horários. Verifique o serviço e a configuração da agenda.');
  }
  if (!Array.isArray(data) || !data.every(slot => (
    slot && typeof slot.start_at === 'string' && typeof slot.end_at === 'string'
    && Number.isFinite(Date.parse(slot.start_at)) && Date.parse(slot.end_at) > Date.parse(slot.start_at)
  ))) throw new Error('Não foi possível consultar os horários. Tente novamente.');
  return data.map(({ start_at, end_at }) => ({ start_at, end_at }));
};

export const listOwnerAvailability = async (input: {
  serviceId: string; barberId: string; localDate: string; appointmentId?: string;
}): Promise<PublicAvailabilitySlot[]> => {
  assertOperationalSupabase();
  const { data, error } = await supabase.rpc('get_owner_availability', {
    p_service_id: input.serviceId,
    p_barber_id: input.barberId,
    p_local_date: input.localDate,
    p_appointment_id: input.appointmentId ?? null
  });
  if (error) {
    const message = error.message || '';
    if (message.includes('TIMEZONE_REQUIRED')) throw new Error('Configure o fuso operacional da barbearia antes de agendar.');
    if (message.includes('APPOINTMENT_HISTORY_PROTECTED')) throw new Error('Este atendimento possui histórico financeiro e não pode ser reagendado.');
    throw new Error('Não foi possível consultar os horários. Verifique o serviço, o barbeiro e a configuração da agenda.');
  }
  if (!Array.isArray(data) || !data.every(slot => (
    slot && typeof slot.start_at === 'string' && typeof slot.end_at === 'string'
    && Number.isFinite(Date.parse(slot.start_at)) && Date.parse(slot.end_at) > Date.parse(slot.start_at)
  ))) throw new Error('Não foi possível consultar os horários. Tente novamente.');
  return data.map(({ start_at, end_at }) => ({ start_at, end_at }));
};

export const listPublicAvailability = async (input: {
  slug: string; serviceId: string; barberId: string; localDate: string;
}, signal?: AbortSignal): Promise<PublicAvailabilitySlot[]> => {
  assertOperationalSupabase();
  const params = new URLSearchParams({ slug: input.slug, service_id: input.serviceId, barber_id: input.barberId, local_date: input.localDate });
  const response = await fetch(`/api/public-booking/availability?${params}`, {
    method: 'GET', headers: { accept: 'application/json' }, signal
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const configuration = ['PUBLIC_AVAILABILITY_TIMEZONE_REQUIRED', 'PUBLIC_AVAILABILITY_SLOT_STEP_REQUIRED', 'PUBLIC_AVAILABILITY_INVALID_BUSINESS_HOURS'].includes(body?.code);
    throw new Error(configuration
      ? 'A agenda desta barbearia precisa ser configurada. Entre em contato com a barbearia.'
      : 'Não foi possível consultar os horários. Tente novamente.');
  }
  if (!Array.isArray(body?.slots) || !body.slots.every((slot: PublicAvailabilitySlot) => (
    slot && typeof slot.start_at === 'string' && typeof slot.end_at === 'string'
    && Number.isFinite(Date.parse(slot.start_at)) && Date.parse(slot.end_at) > Date.parse(slot.start_at)
  ))) throw new Error('Não foi possível consultar os horários. Tente novamente.');
  return body.slots.map(({ start_at, end_at }: PublicAvailabilitySlot) => ({ start_at, end_at }));
};

export const listPublicAppointmentSlots = async (barbershopSlug: string, barbershopId?: string): Promise<Appointment[]> => {
  const scopedSlug = barbershopSlug.trim().toLowerCase();

  if (!scopedSlug) {
    throw new Error('Barbearia não encontrada ou indisponível.');
  }

  if (shouldUseLocalFallback) {
    return readLocalAppointments().filter((appointment) => !barbershopId || appointment.barbershopId === barbershopId);
  }

  assertOperationalSupabase();

  const { slots } = await requestPublicBookingApi<{ slots: DatabasePublicAppointmentSlotRow[] }>(
    `/api/public-booking/slots?slug=${encodeURIComponent(scopedSlug)}`,
    { method: 'GET', headers: { accept: 'application/json' } }
  );

  return (slots || []).map((row, index) => ({
    id: `slot-${row.barber_id || 'ocupado'}-${row.start_at}-${index}`,
    barberId: row.barber_id || undefined,
    barbershopId,
    clientName: 'Horário ocupado',
    clientPhone: '',
    barberName: 'Horário ocupado',
    serviceType: 'Ocupado',
    serviceValue: 0,
    startAt: row.start_at,
    endAt: row.end_at,
    status: 'scheduled',
    createdAt: row.start_at,
    updatedAt: row.start_at,
    notes: undefined
  }));
};
