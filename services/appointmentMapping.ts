import { Appointment } from '../types';
import { normalizeProfessionalName } from '../utils/professionalName';

/**
 * Contrato das linhas de agendamento e conversão para o modelo da
 * tela, separado do repositório para a leitura interna paginada e as
 * escritas compartilharem o mesmo mapeamento sem arquivo sobrecarregado.
 */

export type DatabaseAppointmentRow = {
  id: string;
  barbershop_id: string | null; // Added for multi-tenancy
  client_name: string;
  client_phone: string;
  barber_id: string | null;
  barber_name: string | null;
  service_id: string | null;
  service_type: string;
  service_value: number | string;
  start_at: string;
  end_at: string;
  status: Appointment['status'];
  notes: string | null;
  financial_record_id: string | null;
  commission_rate: number | string | null;
  created_at: string;
  updated_at: string;
};

type DatabaseAppointmentInsert = Omit<
  DatabaseAppointmentRow,
  'id' | 'created_at' | 'updated_at'
>;

export type DatabaseInternalAppointmentRow = Omit<DatabaseAppointmentRow, 'client_phone' | 'service_value'> & {
  viewer_role: 'owner' | 'barber';
  client_phone: string | null;
  service_value: number | string | null;
};

export const nullableUuid = (value?: string | null): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

export const mapAppointmentFromDb = (row: DatabaseAppointmentRow): Appointment => ({
  id: row.id,
  barbershopId: row.barbershop_id || undefined,
  barberId: row.barber_id || undefined,
  serviceId: row.service_id || undefined,
  financialRecordId: row.financial_record_id || undefined,
  commissionRate: row.commission_rate == null ? undefined : Number(row.commission_rate),
  clientName: row.client_name,
  clientPhone: row.client_phone,
  barberName: normalizeProfessionalName(row.barber_name),
  serviceType: row.service_type,
  serviceValue: Number(row.service_value) || 0,
  startAt: row.start_at,
  endAt: row.end_at,
  status: row.status,
  notes: row.notes || undefined,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export const mapOwnerAppointmentFromDb = (row: DatabaseInternalAppointmentRow): Appointment => {
  if (row.viewer_role !== 'owner' || row.client_phone === null || row.service_value === null) {
    throw new Error('Contrato de agenda owner inválido.');
  }

  return mapAppointmentFromDb(row as DatabaseAppointmentRow);
};
export const mapBarberAppointmentFromDb = (row: DatabaseInternalAppointmentRow): Appointment => {
  if (row.viewer_role !== 'barber') {
    throw new Error('Contrato de agenda barber inválido.');
  }

  return {
    id: row.id,
    barbershopId: row.barbershop_id || undefined,
    barberId: row.barber_id || undefined,
    serviceId: row.service_id || undefined,
    clientName: row.client_name,
    barberName: normalizeProfessionalName(row.barber_name),
    serviceType: row.service_type,
    startAt: row.start_at,
    endAt: row.end_at,
    status: row.status,
    createdAt: row.created_at || row.start_at,
    updatedAt: row.updated_at || row.start_at
  } as Appointment;
};

export const mapAppointmentToDb = (appointment: Appointment): DatabaseAppointmentInsert => ({
  barbershop_id: nullableUuid(appointment.barbershopId),
  client_name: appointment.clientName,
  client_phone: appointment.clientPhone || '',
  barber_id: nullableUuid(appointment.barberId),
  barber_name: appointment.barberName,
  service_id: nullableUuid(appointment.serviceId),
  service_type: appointment.serviceType,
  service_value: appointment.serviceValue,
  start_at: appointment.startAt,
  end_at: appointment.endAt,
  status: appointment.status,
  notes: appointment.notes || null,
  financial_record_id: appointment.financialRecordId || null,
  commission_rate: appointment.commissionRate ?? null
});
