import { BRAZILIAN_WHATSAPP_ERROR, getBrazilianWhatsAppError } from './brazilianPhone';
import { Appointment, AppSettings, BarberOption, Client, ClientType, Service, ServiceType } from '../types';
import { hasAppointmentConflict, PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE, TimeSlot } from './appointmentSlots';
export type { PublicBookingWorkday } from './schedulingTime';
export type { TimeSlot } from './appointmentSlots';
import { isValidIsoDateTime, toLocalDateInputValue } from './schedulingTime';

export {
  addMinutesIso,
  buildLocalDateTimeIso,
  DEFAULT_BARBERSHOP_BUSINESS_HOURS,
  DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES,
  getPublicBookingWorkdayForDate,
  isValidIsoDateTime,
  normalizeBarbershopBusinessHours,
  normalizeBarbershopSlotStepMinutes,
  PUBLIC_BOOKING_SLOT_STEP_MINUTES,
  PUBLIC_BOOKING_SUNDAY_END,
  PUBLIC_BOOKING_SUNDAY_START,
  PUBLIC_BOOKING_WEEKDAY_END,
  PUBLIC_BOOKING_WEEKDAY_START,
  PUBLIC_BOOKING_WORKDAY_END,
  PUBLIC_BOOKING_WORKDAY_START,
  toLocalDateInputValue,
  toLocalTimeInputValue
} from './schedulingTime';
export {
  ACTIVE_APPOINTMENT_CONFLICT_STATUSES,
  APPOINTMENT_CONFLICT_ERROR_CODE,
  createAppointmentConflictError,
  getAvailableTimeSlots,
  hasAppointmentConflict,
  isAppointmentConflictError,
  PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE,
} from './appointmentSlots';

export const APPOINTMENT_STORAGE_KEY = 'barbearia_appointments';

export type PublicBookingInput = {
  clientName: string;
  clientPhone: string;
  barbershopId: string;
  barberId?: string;
  barberName: string;
  service?: Service;
  selectedSlot?: TimeSlot | null;
  notes?: string;
};

export type PublicBookingValidationResult = {
  valid: boolean;
  errors: string[];
};

export type PublicBookingValidationContext = {
  barbers?: Array<Pick<BarberOption, 'id' | 'barbershopId' | 'active'>>;
  services?: Array<Pick<Service, 'id' | 'barbershopId' | 'active'>>;
  availableSlots?: TimeSlot[];
};

export const PUBLIC_BOOKING_RATE_LIMIT_MESSAGE = 'Aguarde um minuto antes de tentar agendar novamente com este WhatsApp.';
export const PUBLIC_BOOKING_ACTIVE_LIMIT_MESSAGE = 'Este WhatsApp já possui três agendamentos futuros ativos nesta barbearia.';
export const PUBLIC_BOOKING_COMMERCIAL_MESSAGE = 'O agendamento online desta barbearia está pausado no momento. Fale com a barbearia pelo WhatsApp para marcar seu horário.';
export const PUBLIC_BOOKING_NAME_MIN_LENGTH = 2;
export const PUBLIC_BOOKING_NAME_MAX_LENGTH = 80;
export const PUBLIC_BOOKING_NOTES_MAX_LENGTH = 500;
export const PUBLIC_BOOKING_PHONE_MIN_DIGITS = 10;
export const PUBLIC_BOOKING_PHONE_MAX_DIGITS = 11;

export const normalizePhoneDigits = (phone?: string): string => {
  return (phone || '').replace(/\D/g, '');
};

export const trimPublicBookingText = (value?: string): string => {
  return (value || '').trim();
};

export const getAppointmentDateInput = (appointment: Appointment): string => {
  return toLocalDateInputValue(new Date(appointment.startAt));
};

export const validatePublicBookingInput = (
  input: PublicBookingInput,
  appointments: Appointment[],
  context: PublicBookingValidationContext = {}
): PublicBookingValidationResult => {
  const errors: string[] = [];
  const clientName = trimPublicBookingText(input.clientName);
  const clientPhone = trimPublicBookingText(input.clientPhone);
  const notes = trimPublicBookingText(input.notes);
  const phoneDigits = normalizePhoneDigits(input.clientPhone);
  const selectedBarber = input.barberId
    ? context.barbers?.find((barber) => barber.id === input.barberId)
    : undefined;
  const selectedService = input.service?.id
    ? context.services?.find((service) => service.id === input.service?.id)
    : undefined;

  if (!input.barbershopId) errors.push('Barbearia não encontrada ou indisponível.');
  if (!input.barberId) {
    errors.push('Selecione um barbeiro.');
  } else if (context.barbers && !selectedBarber) {
    errors.push('O barbeiro selecionado não pertence a esta barbearia.');
  } else if (selectedBarber?.barbershopId && selectedBarber.barbershopId !== input.barbershopId) {
    errors.push('O barbeiro selecionado não pertence a esta barbearia.');
  } else if (selectedBarber?.active === false) {
    errors.push('O barbeiro selecionado está inativo.');
  }

  if (!input.service?.id) {
    errors.push('Selecione um serviço.');
  } else if (context.services && !selectedService) {
    errors.push('O serviço selecionado não pertence a esta barbearia.');
  } else if (selectedService?.barbershopId && selectedService.barbershopId !== input.barbershopId) {
    errors.push('O serviço selecionado não pertence a esta barbearia.');
  } else if (selectedService?.active === false) {
    errors.push('O serviço selecionado está inativo.');
  }

  if (!input.barberName) errors.push('Escolha um barbeiro.');
  if (!input.service) errors.push('Escolha um serviço.');

  if (!input.selectedSlot) {
    errors.push('Escolha um horário disponível.');
  } else {
    const startAt = input.selectedSlot.startAt;
    const endAt = input.selectedSlot.endAt;

    if (!isValidIsoDateTime(startAt)) {
      errors.push('Horário inicial inválido.');
    }

    if (!isValidIsoDateTime(endAt)) {
      errors.push('Horário final inválido.');
    }

    if (isValidIsoDateTime(startAt) && isValidIsoDateTime(endAt)) {
      if (new Date(endAt).getTime() <= new Date(startAt).getTime()) {
        errors.push('O horário final precisa ser maior que o horário inicial.');
      }
    }

    if (context.availableSlots) {
      const hasMatchingSlot = context.availableSlots.some((slot) => (
        slot.available
        && slot.startAt === input.selectedSlot?.startAt
        && slot.endAt === input.selectedSlot?.endAt
      ));

      if (!hasMatchingSlot) {
        errors.push('Escolha um horário disponível.');
      }
    }
  }

  if (!clientName) {
    errors.push('Informe seu nome.');
  } else if (clientName.length < PUBLIC_BOOKING_NAME_MIN_LENGTH) {
    errors.push(`Informe pelo menos ${PUBLIC_BOOKING_NAME_MIN_LENGTH} caracteres no nome.`);
  } else if (clientName.length > PUBLIC_BOOKING_NAME_MAX_LENGTH) {
    errors.push(`O nome deve ter no máximo ${PUBLIC_BOOKING_NAME_MAX_LENGTH} caracteres.`);
  }

  if (!clientPhone || !phoneDigits) {
    errors.push('Informe um WhatsApp válido com DDD.');
  } else if (
    phoneDigits.length < PUBLIC_BOOKING_PHONE_MIN_DIGITS
    || phoneDigits.length > PUBLIC_BOOKING_PHONE_MAX_DIGITS
  ) {
    errors.push(`O WhatsApp deve ter ${PUBLIC_BOOKING_PHONE_MIN_DIGITS} ou ${PUBLIC_BOOKING_PHONE_MAX_DIGITS} dígitos.`);
  } else if (getBrazilianWhatsAppError(clientPhone)) {
    errors.push(BRAZILIAN_WHATSAPP_ERROR);
  }

  if (notes.length > PUBLIC_BOOKING_NOTES_MAX_LENGTH) {
    errors.push(`As observações devem ter no máximo ${PUBLIC_BOOKING_NOTES_MAX_LENGTH} caracteres.`);
  }

  if (input.selectedSlot && input.barberId) {
    const hasConflict = hasAppointmentConflict(appointments, {
      barbershopId: input.barbershopId,
      barberId: input.barberId,
      startAt: input.selectedSlot.startAt,
      endAt: input.selectedSlot.endAt
    });

    if (hasConflict) {
      errors.push(PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE);
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
};

export const createPublicAppointment = (
  input: PublicBookingInput,
  id: string,
  now: Date = new Date()
): Appointment => {
  const clientName = trimPublicBookingText(input.clientName);
  const notes = trimPublicBookingText(input.notes);
  const phoneDigits = normalizePhoneDigits(input.clientPhone);

  if (!input.barbershopId) throw new Error('Barbearia não encontrada ou indisponível.');
  if (!input.barberId) throw new Error('Selecione um barbeiro.');
  if (!input.service?.id) throw new Error('Selecione um serviço.');
  if (!input.selectedSlot) throw new Error('Selecione um horário.');
  if (!clientName) throw new Error('Informe seu nome.');
  if (clientName.length < PUBLIC_BOOKING_NAME_MIN_LENGTH) {
    throw new Error(`Informe pelo menos ${PUBLIC_BOOKING_NAME_MIN_LENGTH} caracteres no nome.`);
  }
  if (clientName.length > PUBLIC_BOOKING_NAME_MAX_LENGTH) {
    throw new Error(`O nome deve ter no máximo ${PUBLIC_BOOKING_NAME_MAX_LENGTH} caracteres.`);
  }
  if (!phoneDigits || phoneDigits.length < PUBLIC_BOOKING_PHONE_MIN_DIGITS || phoneDigits.length > PUBLIC_BOOKING_PHONE_MAX_DIGITS) {
    throw new Error(`O WhatsApp deve ter ${PUBLIC_BOOKING_PHONE_MIN_DIGITS} ou ${PUBLIC_BOOKING_PHONE_MAX_DIGITS} dígitos.`);
  }
  if (getBrazilianWhatsAppError(input.clientPhone)) {
    throw new Error(BRAZILIAN_WHATSAPP_ERROR);
  }
  if (!isValidIsoDateTime(input.selectedSlot.startAt)) throw new Error('Horário inicial inválido.');
  if (!isValidIsoDateTime(input.selectedSlot.endAt)) throw new Error('Horário final inválido.');
  if (new Date(input.selectedSlot.endAt).getTime() <= new Date(input.selectedSlot.startAt).getTime()) {
    throw new Error('O horário final precisa ser maior que o horário inicial.');
  }
  if (notes.length > PUBLIC_BOOKING_NOTES_MAX_LENGTH) {
    throw new Error(`As observações devem ter no máximo ${PUBLIC_BOOKING_NOTES_MAX_LENGTH} caracteres.`);
  }

  const timestamp = now.toISOString();

  return {
    id,
    barbershopId: input.barbershopId,
    barberId: input.barberId,
    serviceId: input.service.id,
    clientName,
    clientPhone: phoneDigits,
    barberName: input.barberName,
    serviceType: input.service.name,
    serviceValue: input.service.price,
    commissionRate: input.service.commissionRate,
    startAt: input.selectedSlot.startAt,
    endAt: input.selectedSlot.endAt,
    status: 'scheduled',
    notes: notes || undefined,
    createdAt: timestamp,
    updatedAt: timestamp
  };
};

export const validatePublicAppointmentRecord = (appointment: Appointment): string[] => {
  const errors: string[] = [];
  const clientName = trimPublicBookingText(appointment.clientName);
  const phoneDigits = normalizePhoneDigits(appointment.clientPhone);
  const notes = trimPublicBookingText(appointment.notes);

  if (!appointment.barbershopId?.trim()) {
    errors.push('Barbearia não encontrada ou indisponível.');
  }

  if (!appointment.barberId?.trim()) {
    errors.push('Selecione um barbeiro.');
  }

  if (!appointment.serviceId?.trim()) {
    errors.push('Selecione um serviço.');
  }

  if (!clientName) {
    errors.push('Informe seu nome.');
  } else if (clientName.length < PUBLIC_BOOKING_NAME_MIN_LENGTH) {
    errors.push(`Informe pelo menos ${PUBLIC_BOOKING_NAME_MIN_LENGTH} caracteres no nome.`);
  } else if (clientName.length > PUBLIC_BOOKING_NAME_MAX_LENGTH) {
    errors.push(`O nome deve ter no máximo ${PUBLIC_BOOKING_NAME_MAX_LENGTH} caracteres.`);
  }

  if (!phoneDigits) {
    errors.push('Informe um WhatsApp válido com DDD.');
  } else if (
    phoneDigits.length < PUBLIC_BOOKING_PHONE_MIN_DIGITS
    || phoneDigits.length > PUBLIC_BOOKING_PHONE_MAX_DIGITS
  ) {
    errors.push(`O WhatsApp deve ter ${PUBLIC_BOOKING_PHONE_MIN_DIGITS} ou ${PUBLIC_BOOKING_PHONE_MAX_DIGITS} dígitos.`);
  } else if (getBrazilianWhatsAppError(appointment.clientPhone || '')) {
    errors.push(BRAZILIAN_WHATSAPP_ERROR);
  }

  if (!isValidIsoDateTime(appointment.startAt)) {
    errors.push('Horário inicial inválido.');
  }

  if (!isValidIsoDateTime(appointment.endAt)) {
    errors.push('Horário final inválido.');
  }

  if (isValidIsoDateTime(appointment.startAt) && isValidIsoDateTime(appointment.endAt)) {
    if (new Date(appointment.endAt).getTime() <= new Date(appointment.startAt).getTime()) {
      errors.push('O horário final precisa ser maior que o horário inicial.');
    }
  }

  if (notes.length > PUBLIC_BOOKING_NOTES_MAX_LENGTH) {
    errors.push(`As observações devem ter no máximo ${PUBLIC_BOOKING_NOTES_MAX_LENGTH} caracteres.`);
  }

  return errors;
};

export { buildWhatsAppLink } from './appointmentWhatsApp';

export const serviceNameToServiceType = (serviceName: string): ServiceType => {
  const service = Object.values(ServiceType).find((value) => value === serviceName);

  return service || ServiceType.OTHER;
};

export const appointmentToClient = (
  appointment: Appointment,
  settings: AppSettings,
  id: string
): Client => {
  const serviceType = serviceNameToServiceType(appointment.serviceType);

  const rate =
    appointment.commissionRate ??
    settings.services.find((service) => service.name === appointment.serviceType)?.commissionRate ??
    settings.commissionRate;

  const commissionValue =
    serviceType === ServiceType.PRODUCT
      ? 0
      : appointment.serviceValue * (rate / 100);

  return {
    id,
    appointmentId: appointment.id,
    name: appointment.clientName,
    phone: appointment.clientPhone,
    barberName: appointment.barberName,
    serviceType,
    clientType: ClientType.RETURNING,
    serviceValue: appointment.serviceValue,
    extraValue: 0,
    totalValue: appointment.serviceValue,
    commissionValue,
    timestamp: new Date(appointment.startAt).getTime(),
    description: appointment.notes ? `Agendamento: ${appointment.notes}` : 'Atendimento gerado pela agenda',
    products: []
  };
};

export const completeAppointmentFinancialRecord = (
  appointment: Appointment,
  clients: Client[],
  settings: AppSettings,
  createId: () => string
): { clients: Client[]; created: boolean } => {
  const alreadyExists = clients.some((client) => client.appointmentId === appointment.id);

  if (alreadyExists) {
    return {
      clients,
      created: false
    };
  }

  return {
    clients: [appointmentToClient(appointment, settings, createId()), ...clients],
    created: true
  };
};
