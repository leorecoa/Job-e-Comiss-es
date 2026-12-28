import { assertOperationalSupabase, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { Appointment } from '../types';
import { logOperationalError } from '../utils/errorHandling';
import { normalizeProfessionalName } from '../utils/professionalName';
import {
  createAppointmentConflictError,
  hasAppointmentConflict,
  PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE,
  validatePublicAppointmentRecord
} from '../utils/scheduling';
import {
  mapAppointmentFromDb,
  nullableUuid,
  type DatabaseAppointmentRow
} from './appointmentMapping';
import {
  listInternalAppointments,
  readLocalAppointments,
  writeLocalAppointments
} from './internalAppointmentRead';
import {
  requestPublicBookingApi,
  type DatabaseWriteError
} from './publicAppointmentRead';

export {
  mapAppointmentFromDb,
  mapAppointmentToDb,
  mapBarberAppointmentFromDb,
  mapOwnerAppointmentFromDb,
  type DatabaseAppointmentRow,
  type DatabaseInternalAppointmentRow
} from './appointmentMapping';
export {
  countAppointmentsForBarber,
  countAppointmentsForService,
  countFutureAppointmentsForBarber,
  countFutureAppointmentsForService,
  futureCatalogBlockMessage,
  listAppointmentsByDate,
  listInternalAppointments
} from './internalAppointmentRead';
export {
  listBarberAvailability,
  listOwnerAvailability,
  listPublicAppointmentSlots,
  listPublicAvailability,
  type PublicAvailabilitySlot
} from './publicAppointmentRead';

type DatabaseBarberAppointmentCreateRow = Pick<
  DatabaseAppointmentRow,
  'id' | 'barbershop_id' | 'client_name' | 'barber_id' | 'barber_name' |
  'service_id' | 'service_type' | 'start_at' | 'end_at' | 'status'
>;

const ACTIVE_SLOT_UNIQUE_INDEX_NAME = 'appointments_unique_active_barbershop_barber_start';
const isActiveAppointmentConflictError = (error: DatabaseWriteError): boolean => {
  const details = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`.toLowerCase();

  return (error.code === '23505' || error.code === '23P01') && (
    details.includes(ACTIVE_SLOT_UNIQUE_INDEX_NAME)
    || details.includes('barbershop_id')
    || details.includes('barber_id')
    || details.includes('start_at')
  );
};

export type AppointmentCreationResult =
  | { mode: 'local'; appointment: Appointment }
  | { mode: 'remote'; id: string };

export const OWNER_CREATE_UNCONFIRMED_MESSAGE = 'Não foi possível confirmar o identificador do agendamento. Atualize a agenda antes de tentar novamente.';

export const createAppointment = async ( // Remote owner creation; local fallback remains shared.
  appointment: Appointment,
  existingAppointments?: Appointment[]
): Promise<AppointmentCreationResult> => {
  const validationErrors = validatePublicAppointmentRecord(appointment);

  if (validationErrors.length > 0) {
    throw new Error(validationErrors[0]);
  }

  if (shouldUseLocalFallback) {
    const appointments = existingAppointments || await listInternalAppointments();
    if (hasAppointmentConflict(appointments, appointment)) {
      throw createAppointmentConflictError(PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE);
    }
    writeLocalAppointments([appointment, ...appointments]);
    return { mode: 'local', appointment };
  }
  assertOperationalSupabase();

  const { data, error } = await supabase.rpc('create_owner_appointment', {
    p_service_id: appointment.serviceId,
    p_barber_id: appointment.barberId,
    p_client_name: appointment.clientName,
    p_client_phone: appointment.clientPhone || '',
    p_start_at: appointment.startAt,
    p_notes: appointment.notes || null
  });

  if (error) {
    if (error.message === 'APPOINTMENT_ACTIVE_SLOT_CONFLICT' || isActiveAppointmentConflictError(error)) {
      throw createAppointmentConflictError(PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE);
    }

    logOperationalError('appointment-repository:create', error);
    throw error;
  }

  if (typeof data !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) {
    throw new Error(OWNER_CREATE_UNCONFIRMED_MESSAGE);
  }
  return { mode: 'remote', id: data };
};

export const createBarberAppointment = async (
  appointment: Appointment,
  existingAppointments?: Appointment[]
): Promise<Appointment> => {
  const validationErrors = validatePublicAppointmentRecord(appointment);

  if (validationErrors.length > 0) {
    throw new Error(validationErrors[0]);
  }

  if (shouldUseLocalFallback) {
    const appointments = existingAppointments || await listInternalAppointments();
    if (hasAppointmentConflict(appointments, appointment)) {
      throw createAppointmentConflictError(PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE);
    }
    writeLocalAppointments([appointment, ...appointments]);
    return appointment;
  }
  assertOperationalSupabase();

  const { data, error } = await supabase.rpc('create_barber_appointment', {
    p_service_id: nullableUuid(appointment.serviceId),
    p_client_name: appointment.clientName,
    p_client_phone: appointment.clientPhone || '',
    p_start_at: appointment.startAt,
    p_notes: appointment.notes || null
  });

  if (error) {
    const details = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
    if (details.includes('APPOINTMENT_ACTIVE_SLOT_CONFLICT')) {
      throw createAppointmentConflictError(PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE);
    }

    logOperationalError('appointment-repository:create-barber', error);
    throw error;
  }

  const row = (Array.isArray(data) ? data[0] : data) as DatabaseBarberAppointmentCreateRow | null;
  if (!row?.id) throw new Error('Não foi possível confirmar a criação do agendamento. Tente novamente.');

  return {
    ...appointment,
    id: row.id,
    barbershopId: row.barbershop_id,
    barberId: row.barber_id || undefined,
    barberName: normalizeProfessionalName(row.barber_name),
    serviceId: row.service_id || undefined,
    serviceType: row.service_type,
    serviceValue: 0,
    commissionRate: undefined,
    startAt: row.start_at,
    endAt: row.end_at,
    status: row.status,
    financialRecordId: undefined
  };
};

export const createPublicAppointment = async (
  appointment: Appointment,
  existingAppointments?: Appointment[]
): Promise<Appointment> => {
  const validationErrors = validatePublicAppointmentRecord(appointment);

  if (validationErrors.length > 0) {
    throw new Error(validationErrors[0]);
  }

  const appointments = existingAppointments || [];

  if (shouldUseLocalFallback && hasAppointmentConflict(appointments, appointment)) {
    throw createAppointmentConflictError(PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE);
  }

  if (shouldUseLocalFallback) {
    writeLocalAppointments([appointment, ...appointments]);
    return appointment;
  }
  assertOperationalSupabase();

  let data: { id: string | null; emailConfirmation?: Appointment['emailConfirmation'] };
  try {
    data = await requestPublicBookingApi<{ id: string | null; emailConfirmation?: Appointment['emailConfirmation'] }>('/api/public-booking/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        barbershopId: appointment.barbershopId,
        barberId: appointment.barberId,
        serviceId: appointment.serviceId,
        clientName: appointment.clientName.trim(),
        clientPhone: appointment.clientPhone || '',
        clientEmail: appointment.clientEmail?.trim() || null,
        startAt: appointment.startAt,
        endAt: appointment.endAt,
        notes: appointment.notes?.trim() || null,
        website: appointment.publicBookingAntiSpam?.website || '',
        formStartedAt: appointment.publicBookingAntiSpam?.formStartedAt ?? null,
        turnstileToken: appointment.publicBookingAntiSpam?.turnstileToken || null,
        idempotencyKey: appointment.publicBookingAntiSpam?.idempotencyKey || null
      })
    });
  } catch (error) {
    logOperationalError('appointment-repository:create-public', error);
    throw error;
  }

  return {
    ...appointment,
    id: data.id || appointment.id,
    emailConfirmation: data.emailConfirmation
  };
};

export const updateAppointment = async (
  id: string,
  patch: Partial<Appointment>
): Promise<Appointment> => {
  if (shouldUseLocalFallback) {
    const appointments = readLocalAppointments();

    const updated = appointments.map(appointment => (
      appointment.id === id
        ? { ...appointment, ...patch, updatedAt: patch.updatedAt || new Date().toISOString() }
        : appointment
    ));

    writeLocalAppointments(updated);

    const result = updated.find(appointment => appointment.id === id);
    if (!result) throw new Error('Agendamento não encontrado.');

    return result;
  }
  assertOperationalSupabase();

  const current = (await listInternalAppointments()).find(appointment => appointment.id === id);
  if (!current) throw new Error('Agendamento não encontrado.');

  const next = {
    ...current,
    ...patch,
    updatedAt: patch.updatedAt || new Date().toISOString()
  };

  const { data, error } = await supabase.rpc('update_owner_appointment', {
    p_appointment_id: id,
    p_client_name: next.clientName,
    p_client_phone: next.clientPhone || '',
    p_barber_id: next.barberId,
    p_barber_name: next.barberName,
    p_service_id: next.serviceId,
    p_service_type: next.serviceType,
    p_service_value: next.serviceValue,
    p_commission_rate: next.commissionRate ?? null,
    p_start_at: next.startAt,
    p_end_at: next.endAt,
    p_status: next.status,
    p_notes: next.notes || null
  });

  if (error) {
    logOperationalError('appointment-repository:update', error);
    throw error;
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('Agendamento não encontrado.');

  return mapAppointmentFromDb(row as DatabaseAppointmentRow);
};
