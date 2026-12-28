import { describe, expect, it, vi } from 'vitest';
import { Appointment, AppSettings, DEFAULT_SETTINGS } from '../../types';
import {
  ACTIVE_APPOINTMENT_CONFLICT_STATUSES,
  buildWhatsAppLink,
  completeAppointmentFinancialRecord,
  appointmentToClient,
  createPublicAppointment,
  DEFAULT_BARBERSHOP_BUSINESS_HOURS,
  DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES,
  getAvailableTimeSlots,
  getPublicBookingWorkdayForDate,
  hasAppointmentConflict,
  PUBLIC_BOOKING_NAME_MAX_LENGTH,
  PUBLIC_BOOKING_NOTES_MAX_LENGTH,
  PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE,
  validatePublicAppointmentRecord,
  normalizeBarbershopBusinessHours,
  normalizeBarbershopSlotStepMinutes,
  TimeSlot,
  validatePublicBookingInput
} from '../../utils/scheduling';

const makeAppointment = (overrides: Partial<Appointment> = {}): Appointment => ({
  id: 'appointment-1',
  barbershopId: 'shop-1',
  barberId: 'barber-1',
  serviceId: 'service-1',
  clientName: 'Joao',
  clientPhone: '(11) 99999-0000',
  barberName: 'Carlos',
  commissionRate: 50,
  serviceType: 'Corte',
  serviceValue: 50,
  startAt: new Date(2026, 5, 4, 10, 0).toISOString(),
  endAt: new Date(2026, 5, 4, 10, 30).toISOString(),
  status: 'scheduled',
  createdAt: new Date(2026, 5, 1, 8, 0).toISOString(),
  updatedAt: new Date(2026, 5, 1, 8, 0).toISOString(),
  ...overrides
});

const settings: AppSettings = {
  ...DEFAULT_SETTINGS,
  commissionRate: 50
};

describe('slot step and catalog duration', () => {
  it.each([null, undefined, NaN])('uses 30 for missing/invalid step %s', (value) => {
    expect(normalizeBarbershopSlotStepMinutes(value)).toBe(30);
  });

  it.each([5, 15, 30, 45, 60, 120])('preserves configured step %s', (value) => {
    expect(normalizeBarbershopSlotStepMinutes(value)).toBe(value);
  });

  it.each([30, 45, 60])('keeps exact %s minute duration with step 30', (duration) => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-10', barbershopId: 'shop-1', barberId: 'barber-1',
      barberName: 'Carlos', serviceDurationMinutes: duration, appointments: [],
      workdayStart: '09:30', workdayEnd: '12:00', slotStepMinutes: 30,
      now: new Date(2026, 5, 9)
    });
    expect(slots[0].label).toBe('09:30');
    expect(slots[1].label).toBe('10:00');
    expect(new Date(slots[0].endAt).getTime() - new Date(slots[0].startAt).getTime()).toBe(duration * 60000);
  });

  it('keeps an already started appointment occupied until its end', () => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-10', barbershopId: 'shop-1', barberId: 'barber-1',
      barberName: 'Carlos', serviceDurationMinutes: 30,
      appointments: [makeAppointment({
        startAt: new Date(2026, 5, 10, 9).toISOString(),
        endAt: new Date(2026, 5, 10, 10).toISOString()
      })],
      workdayStart: '09:00', workdayEnd: '11:00', slotStepMinutes: 30,
      now: new Date(2026, 5, 10, 9, 15)
    });
    expect(slots.find(slot => slot.label === '09:30')?.available).toBe(false);
    expect(slots.find(slot => slot.label === '10:00')?.available).toBe(true);
  });
});

describe('hasAppointmentConflict', () => {
  it('detects overlapping appointments for the same barber', () => {
    const existing = makeAppointment();
    const candidate = makeAppointment({
      id: 'appointment-2',
      startAt: new Date(2026, 5, 4, 10, 15).toISOString(),
      endAt: new Date(2026, 5, 4, 10, 45).toISOString()
    });

    expect(hasAppointmentConflict([existing], candidate)).toBe(true);
  });

  it('allows adjacent appointments without overlap', () => {
    const existing = makeAppointment();
    const candidate = makeAppointment({
      id: 'appointment-2',
      startAt: existing.endAt,
      endAt: new Date(2026, 5, 4, 11, 0).toISOString()
    });

    expect(hasAppointmentConflict([existing], candidate)).toBe(false);
  });

  it('does not block different barbers by name when barberId is missing', () => {
    const existing = makeAppointment({ barberId: undefined });
    const candidate = makeAppointment({
      id: 'appointment-2',
      barberId: undefined,
      barberName: 'Marcos'
    });

    expect(hasAppointmentConflict([existing], candidate)).toBe(false);
  });

  it('detects conflict when barberId is the same', () => {
    const existing = makeAppointment({
      id: 'appointment-1',
      barberId: 'barber-1',
      barberName: 'Carlos'
    });

    const candidate = makeAppointment({
      id: 'appointment-2',
      barberId: 'barber-1',
      barberName: 'Carlos'
    });

    expect(hasAppointmentConflict([existing], candidate)).toBe(true);
  });

  it('does not detect conflict when barberName is the same but barberId is different', () => {
    const existing = makeAppointment({
      id: 'appointment-1',
      barberId: 'barber-1',
      barberName: 'Carlos'
    });

    const candidate = makeAppointment({
      id: 'appointment-2',
      barberId: 'barber-2',
      barberName: 'Carlos'
    });

    expect(hasAppointmentConflict([existing], candidate)).toBe(false);
  });

  it('does not detect conflict when barbershopId is different', () => {
    const existing = makeAppointment({
      id: 'appointment-1',
      barbershopId: 'shop-1',
      barberId: 'barber-1'
    });

    const candidate = makeAppointment({
      id: 'appointment-2',
      barbershopId: 'shop-2',
      barberId: 'barber-1'
    });

    expect(hasAppointmentConflict([existing], candidate)).toBe(false);
  });

  it('ignores cancelled appointments', () => {
    const existing = makeAppointment({ status: 'cancelled' });
    const candidate = makeAppointment({ id: 'appointment-2' });

    expect(hasAppointmentConflict([existing], candidate)).toBe(false);
  });

  it('ignores no_show appointments', () => {
    const existing = makeAppointment({ status: 'no_show' });
    const candidate = makeAppointment({ id: 'appointment-2' });

    expect(hasAppointmentConflict([existing], candidate)).toBe(false);
  });
});

describe('buildWhatsAppLink', () => {
  it('builds a manual wa.me link with sanitized phone and encoded message', () => {
    const link = buildWhatsAppLink(makeAppointment());

    expect(link).toContain('https://wa.me/5511999990000?text=');
    expect(decodeURIComponent(link || '')).toContain('Olá, Joao.');
    expect(decodeURIComponent(link || '')).toContain('Serviço: Corte.');
  });

  it('returns null without a phone', () => {
    expect(buildWhatsAppLink(makeAppointment({ clientPhone: undefined }))).toBeNull();
  });
});

describe('appointmentToClient', () => {
  it('uses appointment.commissionRate when available (snapshot priority)', () => {
    const appointment = makeAppointment({
      serviceValue: 100,
      commissionRate: 80, // Snapshot salvo no agendamento
      serviceType: 'Corte'
    });

    const customSettings: AppSettings = {
      ...settings,
      commissionRate: 40, // Taxa global diferente
      services: [
        { id: 'cut', name: 'Corte', price: 50, durationMinutes: 30, commissionRate: 50 } // Taxa atual do serviço diferente
      ]
    };

    const client = appointmentToClient(appointment, customSettings, 'client-1');

    // Deve usar os 80% do snapshot: 100 * 0.8 = 80
    expect(client.commissionValue).toBe(80);
  });

  it('falls back to service configuration when appointment.commissionRate is missing', () => {
    const appointment = makeAppointment({
      serviceValue: 100,
      commissionRate: undefined, // Sem snapshot
      serviceType: 'Corte'
    });

    const customSettings: AppSettings = {
      ...settings,
      commissionRate: 40, // Taxa global
      services: [
        { id: 'cut', name: 'Corte', price: 50, durationMinutes: 30, commissionRate: 45 } // Taxa do serviço
      ]
    };

    const client = appointmentToClient(appointment, customSettings, 'client-1');

    // Deve usar os 45% da configuração do serviço: 100 * 0.45 = 45
    expect(client.commissionValue).toBe(45);
  });
});

describe('completeAppointmentFinancialRecord', () => {
  it('does not duplicate financial records for the same completed appointment', () => {
    const appointment = makeAppointment({ status: 'completed' });
    const first = completeAppointmentFinancialRecord(appointment, [], settings, () => 'client-1');
    const second = completeAppointmentFinancialRecord(appointment, first.clients, settings, () => 'client-2');

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.clients).toHaveLength(1);
    expect(second.clients[0].appointmentId).toBe('appointment-1');
    expect(second.clients[0].commissionValue).toBe(25);
  });
});

describe('getAvailableTimeSlots', () => {
  it.each(ACTIVE_APPOINTMENT_CONFLICT_STATUSES)('blocks duplicate slots when an active appointment is %s', (status) => {
    const conflict = hasAppointmentConflict([
      makeAppointment({
        barbershopId: 'shop-1',
        barberId: 'barber-1',
        status,
        startAt: new Date(2026, 5, 10, 9, 0).toISOString(),
        endAt: new Date(2026, 5, 10, 9, 30).toISOString()
      })
    ], {
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      startAt: new Date(2026, 5, 10, 9, 0).toISOString(),
      endAt: new Date(2026, 5, 10, 9, 30).toISOString()
    });

    expect(conflict).toBe(true);
  });

  it('allows a new appointment when the previous one is cancelled', () => {
    const conflict = hasAppointmentConflict([
      makeAppointment({
        barbershopId: 'shop-1',
        barberId: 'barber-1',
        status: 'cancelled'
      })
    ], {
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      startAt: new Date(2026, 5, 10, 10, 0).toISOString(),
      endAt: new Date(2026, 5, 10, 10, 30).toISOString()
    });

    expect(conflict).toBe(false);
  });

  it('allows a new appointment when the previous one is no_show', () => {
    const conflict = hasAppointmentConflict([
      makeAppointment({
        barbershopId: 'shop-1',
        barberId: 'barber-1',
        status: 'no_show'
      })
    ], {
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      startAt: new Date(2026, 5, 10, 10, 0).toISOString(),
      endAt: new Date(2026, 5, 10, 10, 30).toISOString()
    });

    expect(conflict).toBe(false);
  });

  it('uses barber_id instead of barber_name for conflict checks', () => {
    const conflict = hasAppointmentConflict([
      makeAppointment({
        barbershopId: 'shop-1',
        barberId: 'barber-1',
        barberName: 'Carlos',
        startAt: new Date(2026, 5, 10, 9, 0).toISOString(),
        endAt: new Date(2026, 5, 10, 9, 30).toISOString()
      })
    ], {
      barbershopId: 'shop-1',
      barberId: 'barber-2',
      startAt: new Date(2026, 5, 10, 9, 0).toISOString(),
      endAt: new Date(2026, 5, 10, 9, 30).toISOString()
    });

    expect(conflict).toBe(false);
  });

  it('does not treat another tenant as a conflict for the same barber_id and start_at', () => {
    const conflict = hasAppointmentConflict([
      makeAppointment({
        barbershopId: 'shop-gm',
        barberId: 'barber-1',
        startAt: new Date(2026, 5, 10, 9, 0).toISOString(),
        endAt: new Date(2026, 5, 10, 9, 30).toISOString()
      })
    ], {
      barbershopId: 'shop-leo',
      barberId: 'barber-1',
      startAt: new Date(2026, 5, 10, 9, 0).toISOString(),
      endAt: new Date(2026, 5, 10, 9, 30).toISOString()
    });

    expect(conflict).toBe(false);
  });

  it('generates slots inside the workday', () => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-10',
      barbershopId: 'shop-1',
      barberName: 'Carlos',
      serviceDurationMinutes: 30,
      appointments: [],
      workdayStart: '09:00',
      workdayEnd: '10:00',
      slotStepMinutes: 30,
      now: new Date(2026, 5, 9, 8, 0)
    });

    expect(slots.map(slot => slot.label)).toEqual(['09:00', '09:30']);
    expect(slots.every(slot => slot.available)).toBe(true);
  });

  it('marks occupied slots unavailable', () => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-10',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      serviceDurationMinutes: 30,
      appointments: [
        makeAppointment({
          barberId: 'barber-1',
          startAt: new Date(2026, 5, 10, 9, 30).toISOString(),
          endAt: new Date(2026, 5, 10, 10, 0).toISOString()
        })
      ],
      workdayStart: '09:00',
      workdayEnd: '10:30',
      slotStepMinutes: 30,
      now: new Date(2026, 5, 9, 8, 0)
    });

    expect(slots.find(slot => slot.label === '09:30')?.available).toBe(false);
  });

  it('does not block slots with cancelled appointments', () => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-10',
      barbershopId: 'shop-1',
      barberName: 'Carlos',
      serviceDurationMinutes: 30,
      appointments: [
        makeAppointment({
          status: 'cancelled',
          startAt: new Date(2026, 5, 10, 9, 30).toISOString(),
          endAt: new Date(2026, 5, 10, 10, 0).toISOString()
        })
      ],
      workdayStart: '09:00',
      workdayEnd: '10:30',
      slotStepMinutes: 30,
      now: new Date(2026, 5, 9, 8, 0)
    });

    expect(slots.find(slot => slot.label === '09:30')?.available).toBe(true);
  });

  it('does not block slots for another barber by barberId', () => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-10',
      barbershopId: 'shop-1',
      barberId: 'barber-2',
      barberName: 'Carlos',
      serviceDurationMinutes: 30,
      appointments: [
        makeAppointment({
          barberId: 'barber-1',
          barberName: 'Carlos',
          startAt: new Date(2026, 5, 10, 9, 30).toISOString(),
          endAt: new Date(2026, 5, 10, 10, 0).toISOString()
        })
      ],
      workdayStart: '09:00',
      workdayEnd: '10:30',
      slotStepMinutes: 30,
      now: new Date(2026, 5, 9, 8, 0)
    });

    expect(slots.find(slot => slot.label === '09:30')?.available).toBe(true);
  });

  it('does not block slots for another barber by name fallback', () => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-10',
      barbershopId: 'shop-1',
      barberName: 'Marcos',
      serviceDurationMinutes: 30,
      appointments: [
        makeAppointment({
          barberId: undefined,
          barberName: 'Carlos',
          startAt: new Date(2026, 5, 10, 9, 30).toISOString(),
          endAt: new Date(2026, 5, 10, 10, 0).toISOString()
        })
      ],
      workdayStart: '09:00',
      workdayEnd: '10:30',
      slotStepMinutes: 30,
      now: new Date(2026, 5, 9, 8, 0)
    });

    expect(slots.find(slot => slot.label === '09:30')?.available).toBe(true);
  });

  it('uses longer service duration to block overlapping slots', () => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-10',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      serviceDurationMinutes: 60,
      appointments: [
        makeAppointment({
          startAt: new Date(2026, 5, 10, 10, 30).toISOString(),
          endAt: new Date(2026, 5, 10, 11, 0).toISOString()
        })
      ],
      workdayStart: '10:00',
      workdayEnd: '12:00',
      slotStepMinutes: 30,
      now: new Date(2026, 5, 9, 8, 0)
    });

    expect(slots.find(slot => slot.label === '10:00')?.available).toBe(false);
    expect(slots.find(slot => slot.label === '11:00')?.available).toBe(true);
  });

  it('does not include past slots for today', () => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-06',
      barbershopId: 'shop-1',
      barberName: 'Carlos',
      serviceDurationMinutes: 30,
      appointments: [],
      workdayStart: '09:00',
      workdayEnd: '12:00',
      slotStepMinutes: 30,
      now: new Date(2026, 5, 6, 10, 15)
    });

    expect(slots.map(slot => slot.label)).not.toContain('09:00');
    expect(slots.map(slot => slot.label)).not.toContain('10:00');
    expect(slots.map(slot => slot.label)).toContain('10:30');
  });
});

describe('public booking business hours', () => {
  it('closes on monday', () => {
    expect(getPublicBookingWorkdayForDate('2026-06-08')).toBeNull();
  });

  it('opens from 08:00 to 20:00 from tuesday to saturday', () => {
    expect(getPublicBookingWorkdayForDate('2026-06-09')).toEqual({
      start: '08:00',
      end: '20:00'
    });

    expect(getPublicBookingWorkdayForDate('2026-06-13')).toEqual({
      start: '08:00',
      end: '20:00'
    });
  });

  it('opens from 10:00 to 18:00 on sunday', () => {
    expect(getPublicBookingWorkdayForDate('2026-06-14')).toEqual({
      start: '10:00',
      end: '18:00'
    });
  });

  it('does not generate slots on monday', () => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-08',
      barbershopId: 'shop-1',
      barberName: 'Carlos',
      serviceDurationMinutes: 30,
      appointments: [],
      now: new Date(2026, 5, 7, 8, 0)
    });

    expect(slots).toEqual([]);
  });

  it('generates sunday slots between 10:00 and 18:00', () => {
    const slots = getAvailableTimeSlots({
      date: '2026-06-14',
      barbershopId: 'shop-1',
      barberName: 'Carlos',
      serviceDurationMinutes: 30,
      appointments: [],
      now: new Date(2026, 5, 13, 8, 0)
    });

    expect(slots[0]?.label).toBe('10:00');
    expect(slots.at(-1)?.label).toBe('17:30');
  });

  it('does not inherit business hours from another barbershop', () => {
    const gestaoMaximaHours = normalizeBarbershopBusinessHours({
      tuesday: { active: true, open: '08:00', close: '20:00' }
    });
    const leoDoLeoHours = normalizeBarbershopBusinessHours({
      tuesday: { active: true, open: '12:00', close: '16:00' }
    });

    expect(getPublicBookingWorkdayForDate('2026-06-09', gestaoMaximaHours)).toEqual({
      start: '08:00',
      end: '20:00'
    });
    expect(getPublicBookingWorkdayForDate('2026-06-09', leoDoLeoHours)).toEqual({
      start: '12:00',
      end: '16:00'
    });
  });

  it('/book/leo-do-leo uses leo do leo business hours', () => {
    const leoDoLeoHours = normalizeBarbershopBusinessHours({
      tuesday: { active: true, open: '12:00', close: '18:00' }
    });

    const slots = getAvailableTimeSlots({
      date: '2026-06-09',
      barbershopId: 'shop-leo',
      barberName: 'Leo',
      serviceDurationMinutes: 30,
      appointments: [],
      businessHours: leoDoLeoHours,
      slotStepMinutes: 20,
      now: new Date(2026, 5, 8, 8, 0)
    });

    expect(slots[0]?.label).toBe('12:00');
    expect(slots[1]?.label).toBe('12:20');
    expect(slots.at(-1)?.label).toBe('17:20');
  });

  it('/book/gestao-maxima keeps Gestão Máxima business hours', () => {
    const gestaoMaximaHours = normalizeBarbershopBusinessHours(DEFAULT_BARBERSHOP_BUSINESS_HOURS);

    const slots = getAvailableTimeSlots({
      date: '2026-06-09',
      barbershopId: 'shop-gm',
      barberName: 'Carlos',
      serviceDurationMinutes: 30,
      appointments: [],
      businessHours: gestaoMaximaHours,
      now: new Date(2026, 5, 8, 8, 0)
    });

    expect(slots[0]?.label).toBe('08:00');
    expect(slots.at(-1)?.label).toBe('19:30');
  });

  it('does not show available slots on a closed custom day', () => {
    const leoDoLeoHours = normalizeBarbershopBusinessHours({
      tuesday: { active: false, open: '12:00', close: '18:00' }
    });

    const slots = getAvailableTimeSlots({
      date: '2026-06-09',
      barbershopId: 'shop-leo',
      barberName: 'Leo',
      serviceDurationMinutes: 30,
      appointments: [],
      businessHours: leoDoLeoHours,
      now: new Date(2026, 5, 8, 8, 0)
    });

    expect(slots).toEqual([]);
  });
});

describe('public booking helpers', () => {
  const slot: TimeSlot = {
    startAt: new Date(2026, 5, 10, 9, 0).toISOString(),
    endAt: new Date(2026, 5, 10, 9, 30).toISOString(),
    label: '09:00',
    available: true
  };

  it('creates a scheduled appointment from public booking input', () => {
    const appointment = createPublicAppointment({
      clientName: ' Maria ',
      clientPhone: '(85) 98888-7777',
      barberId: 'barber-1',
      barbershopId: 'shop-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot,
      notes: 'Preferencia por maquina 1'
    }, 'public-1', new Date(2026, 5, 9, 8, 0));

    expect(appointment.id).toBe('public-1');
    expect(appointment.barberId).toBe('barber-1');
    expect(appointment.serviceId).toBe(settings.services[0].id);
    expect(appointment.status).toBe('scheduled');
    expect(appointment.clientName).toBe('Maria');
    expect(appointment.clientPhone).toBe('85988887777');
    expect(appointment.serviceType).toBe(settings.services[0].name);
    expect(appointment.serviceValue).toBe(settings.services[0].price);
    expect(appointment.commissionRate).toBe(settings.services[0].commissionRate);
    expect(appointment.startAt).toBe(slot.startAt);
    expect(appointment.endAt).toBe(slot.endAt);
  });

  it('rejects public appointment creation without barbershopId', () => {
    expect(() => createPublicAppointment({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barberId: 'barber-1',
      barbershopId: '',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, 'public-1')).toThrow('Barbearia');
  });

  it('rejects public appointment creation without barberId', () => {
    expect(() => createPublicAppointment({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, 'public-1')).toThrow('Selecione um barbeiro.');
  });

  it('rejects public appointment creation without serviceId', () => {
    expect(() => createPublicAppointment({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barberId: 'barber-1',
      barbershopId: 'shop-1',
      barberName: 'Carlos',
      service: { ...settings.services[0], id: '' },
      selectedSlot: slot
    }, 'public-1')).toThrow('Selecione um serviço.');
  });

  it('validates required public booking fields', () => {
    const result = validatePublicBookingInput({
      clientName: '',
      clientPhone: '',
      barbershopId: '',
      barberName: '',
      service: undefined,
      selectedSlot: null
    }, []);

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Barbearia não encontrada ou indisponível.');
    expect(result.errors).toContain('Selecione um barbeiro.');
    expect(result.errors).toContain('Selecione um serviço.');
    expect(result.errors).toContain('Escolha um barbeiro.');
    expect(result.errors).toContain('Escolha um serviço.');
    expect(result.errors).toContain('Escolha um horário disponível.');
    expect(result.errors).toContain('Informe seu nome.');
    expect(result.errors).toContain('Informe um WhatsApp válido com DDD.');
  });

  it('rejects client_name with spaces only', () => {
    const result = validatePublicBookingInput({
      clientName: '   ',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Informe seu nome.');
  });

  it('rejects client_name that is too long', () => {
    const result = validatePublicBookingInput({
      clientName: 'a'.repeat(PUBLIC_BOOKING_NAME_MAX_LENGTH + 1),
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain(`O nome deve ter no máximo ${PUBLIC_BOOKING_NAME_MAX_LENGTH} caracteres.`);
  });

  it('rejects empty client_phone', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '   ',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Informe um WhatsApp válido com DDD.');
  });

  it('rejects client_phone that is too short', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '8599',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('O WhatsApp deve ter 10 ou 11 dígitos.');
  });

  it('rejects client_phone that is too long', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '558599999999999',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('O WhatsApp deve ter 10 ou 11 dígitos.');
  });

  it('accepts a valid brazilian phone with a simple mask', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(true);
  });

  it('rejects notes that exceed the maximum length', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot,
      notes: 'a'.repeat(PUBLIC_BOOKING_NOTES_MAX_LENGTH + 1)
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain(`As observações devem ter no máximo ${PUBLIC_BOOKING_NOTES_MAX_LENGTH} caracteres.`);
  });

  it('rejects invalid start_at in the selected slot', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: {
        ...slot,
        startAt: 'invalid-date'
      }
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Horário inicial inválido.');
  });

  it('rejects end_at that is not greater than start_at', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: {
        ...slot,
        endAt: slot.startAt
      }
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('O horário final precisa ser maior que o horário inicial.');
  });

  it('rejects a selected slot that is not part of the available slot list', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: {
        ...slot,
        startAt: new Date(2026, 5, 10, 10, 0).toISOString(),
        endAt: new Date(2026, 5, 10, 10, 30).toISOString(),
        label: '10:00'
      }
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Escolha um horário disponível.');
  });

  it('rejects barber_id that does not belong to the tenant', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-gm',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('O barbeiro selecionado não pertence a esta barbearia.');
  });

  it('rejects service_id that does not belong to the tenant', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: { ...settings.services[0], id: 'service-gm' },
      selectedSlot: slot
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], id: 'service-1', barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('O serviço selecionado não pertence a esta barbearia.');
  });

  it('rejects an inactive barber', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: false }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: true }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('O barbeiro selecionado está inativo.');
  });

  it('rejects an inactive service', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, [], {
      barbers: [{ id: 'barber-1', barbershopId: 'shop-1', active: true }],
      services: [{ ...settings.services[0], barbershopId: 'shop-1', active: false }],
      availableSlots: [slot]
    });

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('O serviço selecionado está inativo.');
  });

  it('returns the public booking conflict message when the slot is already taken', () => {
    const result = validatePublicBookingInput({
      clientName: 'Maria',
      clientPhone: '(85) 98888-7777',
      barbershopId: 'shop-1',
      barberId: 'barber-1',
      barberName: 'Carlos',
      service: settings.services[0],
      selectedSlot: slot
    }, [
      makeAppointment({
        barbershopId: 'shop-1',
        barberId: 'barber-1',
        status: 'confirmed',
        startAt: slot.startAt,
        endAt: slot.endAt
      })
    ]);

    expect(result.valid).toBe(false);
    expect(result.errors).toContain(PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE);
  });

  it('repository-facing public appointment validation rejects invalid dates', () => {
    expect(validatePublicAppointmentRecord(makeAppointment({
      startAt: 'invalid-date'
    }))).toContain('Horário inicial inválido.');
  });
});

describe('barbershop repository local fallback', () => {
  it('returns the neutral local fallback without image fields', async () => {
    vi.resetModules();
    vi.doMock('../../lib/supabase', () => ({
      isSupabaseConfigured: false,
      isProductionWithoutSupabase: false,
      shouldUseLocalFallback: true,
      assertOperationalSupabase: vi.fn(),
      supabase: null
    }));

    const { getBarbershopBySlug } = await import('../../services/barbershopRepository');

    await expect(getBarbershopBySlug('barbearia-local')).resolves.toMatchObject({
      slug: 'barbearia-local',
      name: 'Barbearia Local',
      logoUrl: null,
      coverImageUrl: null,
      description: null,
      instagramUrl: null,
      whatsapp: null,
      primaryColor: null,
      secondaryColor: null
    });

    vi.doUnmock('../../lib/supabase');
  });

  it('returns null for an invalid slug instead of falling back to another tenant', async () => {
    vi.resetModules();
    vi.doMock('../../lib/supabase', () => ({
      isSupabaseConfigured: false,
      isProductionWithoutSupabase: false,
      shouldUseLocalFallback: true,
      assertOperationalSupabase: vi.fn(),
      supabase: null
    }));

    const { getBarbershopBySlug } = await import('../../services/barbershopRepository');

    await expect(getBarbershopBySlug('barbearia-inexistente')).resolves.toBeNull();

    vi.doUnmock('../../lib/supabase');
  });

  it('maps Supabase branding fields to camelCase', async () => {
    vi.resetModules();

    const publicShop = {
        id: 'barbershop-brand',
        name: 'Barbearia Premium',
        slug: 'barbearia-premium',
        phone: null,
        address: 'Rua Central, 100',
        logo_url: 'https://cdn.example.com/logo.png',
        cover_image_url: 'https://cdn.example.com/cover.jpg',
        description: 'Cortes classicos com agenda online.',
        instagram_url: 'https://instagram.com/barbearia_premium',
        whatsapp: '5585999999999',
        primary_color: '#111111',
        secondary_color: '#eeeeee',
        business_hours: DEFAULT_BARBERSHOP_BUSINESS_HOURS,
        slot_step_minutes: DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES,
        operational_timezone: 'America/Recife',
        active: true
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ barbershop: publicShop })));
    vi.stubGlobal('fetch', fetchMock);
    const from = vi.fn(() => { throw new Error('anon SELECT operational_timezone denied: 42501'); });

    vi.doMock('../../lib/supabase', () => ({
      isSupabaseConfigured: true,
      isProductionWithoutSupabase: false,
      shouldUseLocalFallback: false,
      assertOperationalSupabase: vi.fn(),
      supabase: { from }
    }));

    const { getBarbershopBySlug } = await import('../../services/barbershopRepository');

    await expect(getBarbershopBySlug('barbearia-premium')).resolves.toMatchObject({
      id: 'barbershop-brand',
      slug: 'barbearia-premium',
      logoUrl: 'https://cdn.example.com/logo.png',
      coverImageUrl: 'https://cdn.example.com/cover.jpg',
      description: 'Cortes classicos com agenda online.',
      instagramUrl: 'https://instagram.com/barbearia_premium',
      whatsapp: '5585999999999',
      primaryColor: '#111111',
      secondaryColor: '#eeeeee',
      businessHours: DEFAULT_BARBERSHOP_BUSINESS_HOURS,
      slotStepMinutes: DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES
    });

    expect(from).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith('/api/public-booking/barbershop?slug=barbearia-premium', expect.objectContaining({ method: 'GET' }));

    vi.unstubAllGlobals();
    vi.doUnmock('../../lib/supabase');
  });

  it('builds a safe barbershop branding update payload', async () => {
    vi.resetModules();
    vi.doMock('../../lib/supabase', () => ({
      isSupabaseConfigured: false,
      isProductionWithoutSupabase: false,
      shouldUseLocalFallback: true,
      assertOperationalSupabase: vi.fn(),
      supabase: null
    }));

    const { toBarbershopBrandingPayload } = await import('../../services/barbershopRepository');

    expect(toBarbershopBrandingPayload({
      name: ' Gestão Máxima ',
      phone: ' ',
      address: 'Rua Principal',
      description: 'Agenda premium',
      whatsapp: '5585999999999',
      instagramUrl: 'https://instagram.com/gestão',
      logoUrl: 'https://cdn.example.com/logo.png',
      coverImageUrl: 'https://cdn.example.com/cover.jpg',
      primaryColor: '#f59e0b',
      secondaryColor: '#0ea5e9',
      businessHours: DEFAULT_BARBERSHOP_BUSINESS_HOURS,
      slotStepMinutes: DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES
    })).toEqual({
      name: 'Gestão Máxima',
      phone: null,
      address: 'Rua Principal',
      description: 'Agenda premium',
      whatsapp: '5585999999999',
      instagram_url: 'https://instagram.com/gestão',
      logo_url: 'https://cdn.example.com/logo.png',
      cover_image_url: 'https://cdn.example.com/cover.jpg',
      primary_color: '#f59e0b',
      secondary_color: '#0ea5e9',
      business_hours: DEFAULT_BARBERSHOP_BUSINESS_HOURS,
      slot_step_minutes: DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES
    });

    vi.doUnmock('../../lib/supabase');
  });

  it('rejects invalid branding image files', async () => {
    vi.resetModules();
    vi.doMock('../../lib/supabase', () => ({
      isSupabaseConfigured: false,
      isProductionWithoutSupabase: false,
      shouldUseLocalFallback: true,
      assertOperationalSupabase: vi.fn(),
      supabase: null
    }));

    const { validateBarbershopBrandingImageFile } = await import('../../services/barbershopRepository');

    expect(() => validateBarbershopBrandingImageFile({
      name: 'logo.gif',
      size: 1024,
      type: 'image/gif'
    } as File, 'logo')).toThrow('PNG, JPG, JPEG ou WEBP');

    vi.doUnmock('../../lib/supabase');
  });

  it('rejects oversized branding image files', async () => {
    vi.resetModules();
    vi.doMock('../../lib/supabase', () => ({
      isSupabaseConfigured: false,
      isProductionWithoutSupabase: false,
      shouldUseLocalFallback: true,
      assertOperationalSupabase: vi.fn(),
      supabase: null
    }));

    const { validateBarbershopBrandingImageFile } = await import('../../services/barbershopRepository');

    expect(() => validateBarbershopBrandingImageFile({
      name: 'logo.png',
      size: 2 * 1024 * 1024 + 1,
      type: 'image/png'
    } as File, 'logo')).toThrow('2MB');

    expect(() => validateBarbershopBrandingImageFile({
      name: 'cover.webp',
      size: 5 * 1024 * 1024 + 1,
      type: 'image/webp'
    } as File, 'cover')).toThrow('5MB');

    vi.doUnmock('../../lib/supabase');
  });

  it('uploads a branding image to a new versioned Supabase Storage path on every upload', async () => {
    vi.resetModules();

    const upload = vi.fn().mockResolvedValue({ error: null });
    const getPublicUrl = vi.fn((path: string) => ({
      data: { publicUrl: `https://cdn.example.com/${path}` }
    }));
    const storageFrom = vi.fn(() => ({ upload, getPublicUrl }));

    vi.doMock('../../lib/supabase', () => ({
      isSupabaseConfigured: true,
      isProductionWithoutSupabase: false,
      shouldUseLocalFallback: false,
      assertOperationalSupabase: vi.fn(),
      supabase: {
        storage: {
          from: storageFrom
        }
      }
    }));

    const { uploadBarbershopBrandingImage } = await import('../../services/barbershopRepository');
    const file = {
      name: 'brand.png',
      size: 1024,
      type: 'image/png'
    } as File;

    const firstUrl = await uploadBarbershopBrandingImage({
      barbershopId: 'barbershop-1',
      file,
      type: 'logo'
    });
    const secondUrl = await uploadBarbershopBrandingImage({
      barbershopId: 'barbershop-1',
      file,
      type: 'logo'
    });

    expect(storageFrom).toHaveBeenCalledWith('barbershop-branding');
    expect(firstUrl).toMatch(/^https:\/\/cdn\.example\.com\/barbershop-1\/logo-.+\.png$/);
    expect(secondUrl).toMatch(/^https:\/\/cdn\.example\.com\/barbershop-1\/logo-.+\.png$/);
    // Endereço novo a cada envio: a imagem substituída não fica em cache.
    expect(secondUrl).not.toBe(firstUrl);
    for (const call of upload.mock.calls) {
      expect(call[0]).toMatch(/^barbershop-1\/logo-.+\.png$/);
      expect(call[1]).toBe(file);
      expect(call[2]).toEqual({ cacheControl: '3600', upsert: true });
    }
    expect(getPublicUrl).toHaveBeenCalledTimes(2);

    vi.doUnmock('../../lib/supabase');
  });

  it('rejects branding upload when the account is not connected', async () => {
    vi.resetModules();
    vi.doMock('../../lib/supabase', () => ({
      isSupabaseConfigured: false,
      isProductionWithoutSupabase: false,
      shouldUseLocalFallback: true,
      assertOperationalSupabase: vi.fn(),
      supabase: null
    }));

    const { uploadBarbershopBrandingImage } = await import('../../services/barbershopRepository');

    await expect(uploadBarbershopBrandingImage({
      barbershopId: 'barbershop-1',
      file: {
        name: 'brand.png',
        size: 1024,
        type: 'image/png'
      } as File,
      type: 'logo'
    })).rejects.toThrow('O envio de imagens só está disponível com a conta conectada.');

    vi.doUnmock('../../lib/supabase');
  });

  it('updates current barbershop branding using only allowed fields', async () => {
    vi.resetModules();

    const single = vi.fn().mockResolvedValue({
      data: {
        id: 'barbershop-1',
        name: 'Gestão Máxima',
        slug: 'gestao-maxima',
        phone: null,
        address: 'Rua Principal',
        logo_url: 'https://cdn.example.com/logo.png',
        cover_image_url: 'https://cdn.example.com/cover.jpg',
        description: 'Agenda premium',
        instagram_url: 'https://instagram.com/gestão',
        whatsapp: '5585999999999',
        primary_color: '#f59e0b',
        secondary_color: '#0ea5e9',
        business_hours: DEFAULT_BARBERSHOP_BUSINESS_HOURS,
        slot_step_minutes: DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES,
        active: true
      },
      error: null
    });
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ update }));

    vi.doMock('../../lib/supabase', () => ({
      isSupabaseConfigured: true,
      isProductionWithoutSupabase: false,
      shouldUseLocalFallback: false,
      assertOperationalSupabase: vi.fn(),
      supabase: { from }
    }));

    const { updateCurrentBarbershopBranding } = await import('../../services/barbershopRepository');

    await expect(updateCurrentBarbershopBranding('barbershop-1', {
      name: 'Gestão Máxima',
      phone: '',
      address: 'Rua Principal',
      description: 'Agenda premium',
      whatsapp: '5585999999999',
      instagramUrl: 'https://instagram.com/gestão',
      logoUrl: 'https://cdn.example.com/logo.png',
      coverImageUrl: 'https://cdn.example.com/cover.jpg',
      primaryColor: '#f59e0b',
      secondaryColor: '#0ea5e9',
      businessHours: DEFAULT_BARBERSHOP_BUSINESS_HOURS,
      slotStepMinutes: DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES
    })).resolves.toMatchObject({
      id: 'barbershop-1',
      primaryColor: '#f59e0b',
      secondaryColor: '#0ea5e9',
      slotStepMinutes: DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES
    });

    expect(from).toHaveBeenCalledWith('barbershops');
    expect(update).toHaveBeenCalledWith({
      name: 'Gestão Máxima',
      phone: null,
      address: 'Rua Principal',
      description: 'Agenda premium',
      whatsapp: '5585999999999',
      instagram_url: 'https://instagram.com/gestão',
      logo_url: 'https://cdn.example.com/logo.png',
      cover_image_url: 'https://cdn.example.com/cover.jpg',
      primary_color: '#f59e0b',
      secondary_color: '#0ea5e9',
      business_hours: DEFAULT_BARBERSHOP_BUSINESS_HOURS,
      slot_step_minutes: DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES
    });
    expect(eq).toHaveBeenCalledWith('id', 'barbershop-1');

    vi.doUnmock('../../lib/supabase');
  });
});
