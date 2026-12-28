import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type { Appointment, Barbershop, Service } from '../types';
import { listPublicAvailability } from '../services/appointmentRepository';
import { shouldUseLocalFallback } from '../lib/supabase';
import { getAvailableTimeSlots, type TimeSlot } from '../utils/scheduling';
import { getTodayString, type PublicBarberOption } from '../utils/publicBookingBranding';

interface UsePublicBookingAvailabilityParams {
  barbershopSlug?: string;
  barbershop: Barbershop | null;
  serviceId: string;
  selectedBarber: PublicBarberOption | null;
  selectedService: Service | undefined;
  date: string;
  setDate: Dispatch<SetStateAction<string>>;
  setSelectedSlot: Dispatch<SetStateAction<TimeSlot | null>>;
  availabilityRevision: number;
  appointments: Appointment[];
  bookingReady: boolean;
}

/**
 * Disponibilidade do agendamento público: data inicial no fuso da loja,
 * consulta remota de horários (com cancelamento da consulta anterior) e
 * horários locais no modo de reserva local. Extraído de
 * usePublicBooking sem mudança de comportamento.
 */
export const usePublicBookingAvailability = ({
  barbershopSlug, barbershop, serviceId, selectedBarber, selectedService,
  date, setDate, setSelectedSlot, availabilityRevision, appointments,
  bookingReady
}: UsePublicBookingAvailabilityParams) => {
  const [remoteAvailability, setRemoteAvailability] = useState<{ key: string; slots: TimeSlot[]; error: string | null }>({ key: '', slots: [], error: null });
  const availabilityKey = JSON.stringify([barbershopSlug, serviceId, selectedBarber?.id, date, barbershop?.operationalTimezone, availabilityRevision]);
  const canLoadAvailability = Boolean(barbershop && selectedService && selectedBarber && date);
  const availabilityLoading = !shouldUseLocalFallback && canLoadAvailability && remoteAvailability.key !== availabilityKey;
  const availabilityError = !shouldUseLocalFallback && remoteAvailability.key === availabilityKey ? remoteAvailability.error : null;
  useEffect(() => {
    if (!shouldUseLocalFallback && barbershop) setDate((current) => current || getTodayString(barbershop.operationalTimezone));
  }, [barbershop]);

  useEffect(() => {
    if (shouldUseLocalFallback) return;
    setSelectedSlot(null);
    if (!canLoadAvailability || !barbershopSlug || !selectedBarber) return;
    setRemoteAvailability({ key: '', slots: [], error: null });
    const controller = new AbortController();
    let active = true;
    listPublicAvailability({ slug: barbershopSlug, serviceId, barberId: selectedBarber.id, localDate: date }, controller.signal)
      .then((slots) => {
        if (!active) return;
        if (!barbershop?.operationalTimezone) throw new Error('A agenda desta barbearia precisa ser configurada. Entre em contato com a barbearia.');
        const formatter = new Intl.DateTimeFormat('pt-BR', { timeZone: barbershop.operationalTimezone, hour: '2-digit', minute: '2-digit' });
        setRemoteAvailability({ key: availabilityKey, error: null, slots: slots.map((slot) => ({
          startAt: slot.start_at, endAt: slot.end_at, available: true, label: formatter.format(new Date(slot.start_at))
        })) });
      })
      .catch((error) => {
        if (!active) return;
        const configurationMessage = 'A agenda desta barbearia precisa ser configurada. Entre em contato com a barbearia.';
        setRemoteAvailability({ key: availabilityKey, slots: [], error: error instanceof Error && error.message === configurationMessage ? configurationMessage : 'Não foi possível consultar os horários. Tente novamente.' });
      });
    return () => { active = false; controller.abort(); };
  }, [availabilityKey, canLoadAvailability]);
  const localSlots = useMemo(() => {
    if (!shouldUseLocalFallback || !bookingReady || !selectedBarber || !selectedService || !date) return [];

    return getAvailableTimeSlots({
      date,
      barbershopId: barbershop?.id,
      barberId: selectedBarber.id,
      barberName: selectedBarber.name,
      serviceDurationMinutes: selectedService.durationMinutes,
      appointments,
      businessHours: barbershop?.businessHours,
      slotStepMinutes: barbershop?.slotStepMinutes || undefined
    });
  }, [appointments, barbershop?.businessHours, barbershop?.id, barbershop?.slotStepMinutes, bookingReady, date, selectedBarber, selectedService]);
  const availableSlots = useMemo(() => (
    shouldUseLocalFallback
      ? localSlots.filter((slot) => slot.available)
      : remoteAvailability.key === availabilityKey ? remoteAvailability.slots : []
  ), [availabilityKey, localSlots, remoteAvailability]);
  // Chips exibidos: no modo local os ocupados aparecem riscados/desabilitados;
  // no modo remoto a API só devolve horários livres, então nada é inventado.
  const displaySlots = shouldUseLocalFallback ? localSlots : availableSlots;
  return { availabilityLoading, availabilityError, availableSlots, displaySlots };
};
