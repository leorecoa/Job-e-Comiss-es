import type { Appointment, Service } from '../types';
import { shouldUseLocalFallback } from '../lib/supabase';
import {
  createPublicAppointment,
  validatePublicAppointmentRecord,
  validatePublicBookingInput,
  type PublicBookingInput,
  type TimeSlot
} from './scheduling';
import type { PublicBarberOption } from './publicBookingBranding';

interface PublicBookingValidationContext {
  appointments: Appointment[];
  barberOptions: PublicBarberOption[];
  services: Service[];
  availableSlots: TimeSlot[];
}

/**
 * Validação da reserva pública: no modo local usa as regras completas
 * de entrada; no modo remoto valida o registro montado e exige que o
 * horário escolhido esteja entre os horários livres consultados.
 * Extraída de usePublicBooking sem mudança de comportamento.
 */
export const validatePublicBooking = (
  input: PublicBookingInput,
  { appointments, barberOptions, services, availableSlots }: PublicBookingValidationContext
) => {
  if (shouldUseLocalFallback) return validatePublicBookingInput(input, appointments, { barbers: barberOptions, services, availableSlots });
  try {
    const record = createPublicAppointment(input, 'validation');
    const errors = validatePublicAppointmentRecord(record);
    if (!availableSlots.some((slot) => slot.startAt === input.selectedSlot?.startAt && slot.endAt === input.selectedSlot?.endAt)) errors.push('Escolha um horário disponível.');
    return { valid: errors.length === 0, errors };
  } catch {
    return { valid: false, errors: ['Preencha seus dados e escolha um horário disponível.'] };
  }
};
