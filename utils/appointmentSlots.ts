import { Appointment, BarbershopBusinessDay, BarbershopBusinessDayKey } from '../types';
import {
  addMinutesIso,
  buildLocalDateTimeIso,
  DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES,
  getPublicBookingWorkdayForDate,
  normalizeBarbershopSlotStepMinutes,
  toLocalTimeInputValue
} from './schedulingTime';

/**
 * Conflito de horários e geração de horários disponíveis.
 * Extraído de scheduling sem mudança de comportamento; o módulo
 * original reexporta tudo para compatibilidade dos importadores.
 */

export type TimeSlot = {
  startAt: string;
  endAt: string;
  label: string;
  available: boolean;
};

export const ACTIVE_APPOINTMENT_CONFLICT_STATUSES: Appointment['status'][] = [
  'scheduled',
  'confirmed',
  'completed'
];

export const APPOINTMENT_CONFLICT_ERROR_CODE = 'APPOINTMENT_ACTIVE_SLOT_CONFLICT';
export const PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE = 'Esse hor\u00E1rio acabou de ser reservado. Escolha outro hor\u00E1rio.';

export const createAppointmentConflictError = (
  message: string = PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE
): Error & { code: string } => {
  const error = new Error(message) as Error & { code: string };
  error.code = APPOINTMENT_CONFLICT_ERROR_CODE;
  return error;
};

export const isAppointmentConflictError = (error: unknown): error is Error & { code: string } => (
  typeof error === 'object'
  && error !== null
  && 'code' in error
  && (error as { code?: string }).code === APPOINTMENT_CONFLICT_ERROR_CODE
);

const getMinutesFromTimeInput = (timeInput: string): number => {
  const [hours, minutes] = timeInput.split(':').map(Number);

  return (hours || 0) * 60 + (minutes || 0);
};

const getTimeInputFromMinutes = (totalMinutes: number): string => {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
};

const hasActiveConflictStatus = (status: Appointment['status']): boolean => (
  ACTIVE_APPOINTMENT_CONFLICT_STATUSES.includes(status)
);

const isSameBarberForConflict = (
  existing: Pick<Appointment, 'barberId'>,
  candidate: Pick<Appointment, 'barberId'>
): boolean => {
  if (!existing.barberId || !candidate.barberId) {
    return false;
  }

  return existing.barberId === candidate.barberId;
};

const isSameBarbershopForConflict = (
  existing: Pick<Appointment, 'barbershopId'>,
  candidate: Pick<Appointment, 'barbershopId'>
): boolean => {
  if (!existing.barbershopId || !candidate.barbershopId) {
    return false;
  }

  return existing.barbershopId === candidate.barbershopId;
};

export const hasAppointmentConflict = (
  appointments: Appointment[],
  candidate: Pick<Appointment, 'barbershopId' | 'barberId' | 'startAt' | 'endAt'>,
  editingAppointmentId?: string
): boolean => {
  const newStart = new Date(candidate.startAt).getTime();
  const newEnd = new Date(candidate.endAt).getTime();

  return appointments.some((existing) => {
    if (existing.id === editingAppointmentId) return false;
    if (!hasActiveConflictStatus(existing.status)) return false;
    if (!isSameBarbershopForConflict(existing, candidate)) return false;
    if (!isSameBarberForConflict(existing, candidate)) return false;

    const existingStart = new Date(existing.startAt).getTime();
    const existingEnd = new Date(existing.endAt).getTime();

    return newStart < existingEnd && newEnd > existingStart;
  });
};

export const getAvailableTimeSlots = (params: {
  date: string;
  barbershopId?: string;
  barberId?: string;
  barberName: string;
  serviceDurationMinutes: number;
  appointments: Appointment[];
  businessHours?: Partial<Record<BarbershopBusinessDayKey, Partial<BarbershopBusinessDay> | null>> | null;
  workdayStart?: string;
  workdayEnd?: string;
  slotStepMinutes?: number;
  now?: Date;
}): TimeSlot[] => {
  const {
    date,
    barbershopId,
    barberId,
    barberName,
    serviceDurationMinutes,
    appointments,
    businessHours,
    workdayStart,
    workdayEnd,
    slotStepMinutes = DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES,
    now = new Date()
  } = params;

  if (!date || !barberName || serviceDurationMinutes <= 0) return [];

  const publicWorkday = getPublicBookingWorkdayForDate(date, businessHours);
  const resolvedSlotStepMinutes = normalizeBarbershopSlotStepMinutes(slotStepMinutes);

  if (!publicWorkday && (!workdayStart || !workdayEnd)) {
    return [];
  }

  const resolvedWorkdayStart = workdayStart || publicWorkday?.start;
  const resolvedWorkdayEnd = workdayEnd || publicWorkday?.end;

  if (!resolvedWorkdayStart || !resolvedWorkdayEnd) {
    return [];
  }

  const startMinutes = getMinutesFromTimeInput(resolvedWorkdayStart);
  const endMinutes = getMinutesFromTimeInput(resolvedWorkdayEnd);

  if (startMinutes >= endMinutes) {
    return [];
  }

  const slots: TimeSlot[] = [];

  for (
    let minutes = startMinutes;
    minutes + serviceDurationMinutes <= endMinutes;
    minutes += resolvedSlotStepMinutes
  ) {
    const startAt = buildLocalDateTimeIso(date, getTimeInputFromMinutes(minutes));
    const endAt = addMinutesIso(startAt, serviceDurationMinutes);
    const startDate = new Date(startAt);

    if (startDate.getTime() <= now.getTime()) {
      continue;
    }

    const available = !hasAppointmentConflict(appointments, {
      barbershopId,
      barberId,
      startAt,
      endAt
    });

    slots.push({
      startAt,
      endAt,
      label: toLocalTimeInputValue(startDate),
      available
    });
  }

  return slots;
};
