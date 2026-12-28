import { assertOperationalSupabase, shouldUseLocalFallback, supabase } from '../lib/supabase';
import { Appointment } from '../types';
import { APPOINTMENT_STORAGE_KEY, getAppointmentDateInput } from '../utils/scheduling';
import {
  mapBarberAppointmentFromDb,
  mapOwnerAppointmentFromDb,
  type DatabaseInternalAppointmentRow
} from './appointmentMapping';
import { fetchAllPages } from './paginatedRead';

/**
 * Leitura interna completa da agenda e contagens derivadas dela.
 * Separado das escritas para a paginação da leitura não sobrecarregar
 * o repositório de agendamentos.
 */

export const readLocalAppointments = (): Appointment[] => {
  try {
    const saved = localStorage.getItem(APPOINTMENT_STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const writeLocalAppointments = (appointments: Appointment[]) => {
  localStorage.setItem(APPOINTMENT_STORAGE_KEY, JSON.stringify(appointments));
};

const countLocalAppointmentsBy = (
  field: 'barberId' | 'serviceId',
  entityId: string,
  barbershopId?: string
): number => {
  return readLocalAppointments().filter((appointment) => (
    appointment[field] === entityId
    && (!barbershopId || appointment.barbershopId === barbershopId)
  )).length;
};

const countRemoteAppointmentsBy = async (
  field: 'barberId' | 'serviceId',
  entityId: string,
  barbershopId?: string
): Promise<number> => {
  const appointments = await listInternalAppointments();
  return appointments.filter((appointment) => (
    appointment[field] === entityId
    && (!barbershopId || appointment.barbershopId === barbershopId)
  )).length;
};

export const countAppointmentsForBarber = async (barberId: string, barbershopId?: string): Promise<number> => {
  if (!barberId.trim()) return 0;
  if (shouldUseLocalFallback) {
    return countLocalAppointmentsBy('barberId', barberId, barbershopId);
  }
  assertOperationalSupabase();

  return countRemoteAppointmentsBy('barberId', barberId, barbershopId);
};

export const countAppointmentsForService = async (serviceId: string, barbershopId?: string): Promise<number> => {
  if (!serviceId.trim()) return 0;
  if (shouldUseLocalFallback) {
    return countLocalAppointmentsBy('serviceId', serviceId, barbershopId);
  }
  assertOperationalSupabase();

  return countRemoteAppointmentsBy('serviceId', serviceId, barbershopId);
};

export const listInternalAppointments = async (barbershopId?: string, barberId?: string): Promise<Appointment[]> => {
  void barbershopId;
  void barberId;
  if (shouldUseLocalFallback) return readLocalAppointments();
  assertOperationalSupabase();

  // Leitura completa em lotes: a função ordena do agendamento mais
  // antigo para o mais novo e a resposta é limitada a 1000 linhas,
  // então sem paginação os agendamentos futuros somem depois do
  // milésimo registro. O desempate por id mantém a ordem estável
  // entre lotes. As contagens por profissional/serviço acima leem
  // esta mesma lista completa.
  const { data, error } = await fetchAllPages<DatabaseInternalAppointmentRow>((from, to) => (
    supabase
      .rpc('get_internal_appointments')
      .order('start_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
  ));

  if (error) throw error;

  return ((data || []) as DatabaseInternalAppointmentRow[]).map((row) => (
    row.viewer_role === 'owner'
      ? mapOwnerAppointmentFromDb(row)
      : mapBarberAppointmentFromDb(row)
  ));
};

export const listAppointmentsByDate = async (date: string): Promise<Appointment[]> => {
  const appointments = await listInternalAppointments();

  return appointments.filter(appointment => getAppointmentDateInput(appointment) === date);
};

/**
 * Agendamentos futuros ativos de um barbeiro/serviço: pré-checagem para
 * desativar/excluir do catálogo sem abort genérico do banco.
 */
const countFutureAppointmentsBy = async (
  field: 'barberId' | 'serviceId',
  entityId: string,
  barbershopId?: string
): Promise<number> => {
  const now = Date.now();
  const appointments = shouldUseLocalFallback
    ? readLocalAppointments()
    : await listInternalAppointments();
  return appointments.filter((appointment) => (
    appointment[field] === entityId
    && (!barbershopId || appointment.barbershopId === barbershopId || shouldUseLocalFallback)
    && (appointment.status === 'scheduled' || appointment.status === 'confirmed')
    && new Date(appointment.startAt).getTime() > now
  )).length;
};

export const countFutureAppointmentsForBarber = async (barberId: string, barbershopId?: string): Promise<number> => {
  if (!barberId.trim()) return 0;
  if (!shouldUseLocalFallback) assertOperationalSupabase();
  return countFutureAppointmentsBy('barberId', barberId, barbershopId);
};

export const countFutureAppointmentsForService = async (serviceId: string, barbershopId?: string): Promise<number> => {
  if (!serviceId.trim()) return 0;
  if (!shouldUseLocalFallback) assertOperationalSupabase();
  return countFutureAppointmentsBy('serviceId', serviceId, barbershopId);
};

export const futureCatalogBlockMessage = (kind: 'barbeiro' | 'serviço', count: number): string => (
  `Este ${kind} tem ${count} agendamento${count === 1 ? '' : 's'} futuro${count === 1 ? '' : 's'}. `
  + `Cancele ou remarque ${count === 1 ? 'esse agendamento' : 'esses agendamentos'} antes de desativar ou excluir.`
);
