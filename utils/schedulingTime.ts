import { BarbershopBusinessDay, BarbershopBusinessDayKey, BarbershopBusinessHours } from '../types';

/**
 * Horário de funcionamento e utilidades de data/hora do agendamento.
 * Extraído de scheduling sem mudança de comportamento; o módulo
 * original reexporta tudo para compatibilidade dos importadores.
 */

export const PUBLIC_BOOKING_WEEKDAY_START = '08:00';
export const PUBLIC_BOOKING_WEEKDAY_END = '20:00';
export const PUBLIC_BOOKING_SUNDAY_START = '10:00';
export const PUBLIC_BOOKING_SUNDAY_END = '18:00';
export const PUBLIC_BOOKING_SLOT_STEP_MINUTES = 30;

export const PUBLIC_BOOKING_WORKDAY_START = PUBLIC_BOOKING_WEEKDAY_START;
export const PUBLIC_BOOKING_WORKDAY_END = PUBLIC_BOOKING_WEEKDAY_END;
export const DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES = PUBLIC_BOOKING_SLOT_STEP_MINUTES;

export const DEFAULT_BARBERSHOP_BUSINESS_HOURS: BarbershopBusinessHours = {
  sunday: { active: true, open: PUBLIC_BOOKING_SUNDAY_START, close: PUBLIC_BOOKING_SUNDAY_END },
  monday: { active: false, open: PUBLIC_BOOKING_WEEKDAY_START, close: PUBLIC_BOOKING_WEEKDAY_END },
  tuesday: { active: true, open: PUBLIC_BOOKING_WEEKDAY_START, close: PUBLIC_BOOKING_WEEKDAY_END },
  wednesday: { active: true, open: PUBLIC_BOOKING_WEEKDAY_START, close: PUBLIC_BOOKING_WEEKDAY_END },
  thursday: { active: true, open: PUBLIC_BOOKING_WEEKDAY_START, close: PUBLIC_BOOKING_WEEKDAY_END },
  friday: { active: true, open: PUBLIC_BOOKING_WEEKDAY_START, close: PUBLIC_BOOKING_WEEKDAY_END },
  saturday: { active: true, open: PUBLIC_BOOKING_WEEKDAY_START, close: PUBLIC_BOOKING_WEEKDAY_END }
};

export type PublicBookingWorkday = {
  start: string;
  end: string;
};

const BUSINESS_DAY_KEYS: BarbershopBusinessDayKey[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
];

const DAY_KEY_BY_WEEKDAY: Record<number, BarbershopBusinessDayKey> = {
  0: 'sunday',
  1: 'monday',
  2: 'tuesday',
  3: 'wednesday',
  4: 'thursday',
  5: 'friday',
  6: 'saturday'
};

export const toLocalDateInputValue = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

export const toLocalTimeInputValue = (date: Date): string => {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');

  return `${hours}:${minutes}`;
};

export const buildLocalDateTimeIso = (dateInput: string, timeInput: string): string => {
  const [year, month, day] = dateInput.split('-').map(Number);
  const [hours, minutes] = timeInput.split(':').map(Number);

  return new Date(year, month - 1, day, hours, minutes || 0, 0, 0).toISOString();
};

export const addMinutesIso = (isoDate: string, minutes: number): string => {
  return new Date(new Date(isoDate).getTime() + minutes * 60 * 1000).toISOString();
};

export const isValidIsoDateTime = (value?: string | null): boolean => {
  if (!value) return false;
  return !Number.isNaN(new Date(value).getTime());
};

const isValidTimeInput = (value: string): boolean => /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);

const normalizeBusinessDay = (
  fallback: BarbershopBusinessDay,
  input?: Partial<BarbershopBusinessDay> | null
): BarbershopBusinessDay => {
  const open = typeof input?.open === 'string' && isValidTimeInput(input.open) ? input.open : fallback.open;
  const close = typeof input?.close === 'string' && isValidTimeInput(input.close) ? input.close : fallback.close;

  return {
    active: typeof input?.active === 'boolean' ? input.active : fallback.active,
    open,
    close
  };
};

export const normalizeBarbershopBusinessHours = (
  input?: Partial<Record<BarbershopBusinessDayKey, Partial<BarbershopBusinessDay> | null>> | null
): BarbershopBusinessHours => {
  return BUSINESS_DAY_KEYS.reduce((acc, dayKey) => {
    acc[dayKey] = normalizeBusinessDay(DEFAULT_BARBERSHOP_BUSINESS_HOURS[dayKey], input?.[dayKey]);
    return acc;
  }, {} as BarbershopBusinessHours);
};

export const normalizeBarbershopSlotStepMinutes = (value?: number | null): number => {
  if (value == null) return DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES;
  const numeric = Number(value);

  if (!Number.isFinite(numeric)) {
    return DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES;
  }

  return Math.max(5, Math.min(120, Math.round(numeric)));
};

const getLocalDayOfWeekFromDateInput = (dateInput: string): number | null => {
  const [year, month, day] = dateInput.split('-').map(Number);

  if (!year || !month || !day) return null;

  return new Date(year, month - 1, day).getDay();
};

export const getPublicBookingWorkdayForDate = (
  dateInput: string,
  businessHours?: Partial<Record<BarbershopBusinessDayKey, Partial<BarbershopBusinessDay> | null>> | null
): PublicBookingWorkday | null => {
  const dayOfWeek = getLocalDayOfWeekFromDateInput(dateInput);

  if (dayOfWeek === null) return null;

  const normalizedBusinessHours = normalizeBarbershopBusinessHours(businessHours);
  const dayKey = DAY_KEY_BY_WEEKDAY[dayOfWeek];
  const workday = normalizedBusinessHours[dayKey];

  if (!workday.active) {
    return null;
  }

  return {
    start: workday.open,
    end: workday.close
  };
};
