import { useMemo } from 'react';
import type { Barbershop, Service } from '../types';
import { shouldUseLocalFallback } from '../lib/supabase';
import {
  DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES,
  getPublicBookingWorkdayForDate,
  type TimeSlot
} from '../utils/scheduling';
import { getTimeValueInMinutes, getTodayString, type PublicBarberOption } from '../utils/publicBookingBranding';
import {
  addDaysToDateString,
  formatPublicBookingDateLabel,
  getPublicBookingDateStrip,
  getPublicBookingStickySummary,
  getPublicBookingSummary,
  MONTH_LABELS,
  type PublicBookingDateOption,
  type PublicBookingReadiness
} from '../utils/publicBookingFlow';

interface UsePublicBookingScheduleViewParams {
  date: string;
  selectedSlot: TimeSlot | null;
  selectedBarber: PublicBarberOption | null;
  selectedService: Service | undefined;
  barbershop: Barbershop | null;
  bookingReadiness: PublicBookingReadiness;
  whatsappHref: string | null;
}

/**
 * Visão da agenda no agendamento público: rótulos de data e expediente,
 * faixa de datas, próximas datas, resumos e mensagens de horários
 * vazios. Extraído de usePublicBooking sem mudança de comportamento.
 */
export const usePublicBookingScheduleView = ({
  date, selectedSlot, selectedBarber, selectedService, barbershop,
  bookingReadiness, whatsappHref
}: UsePublicBookingScheduleViewParams) => {
  const bookingDateLabel = useMemo(() => formatPublicBookingDateLabel(date), [date]);
  const selectedDateTimeLabel = selectedSlot
    ? `${bookingDateLabel} às ${selectedSlot.label}`
    : 'Selecione data e horário';
  const bookingSummary = useMemo(
    () => getPublicBookingSummary(selectedBarber, selectedService, selectedSlot),
    [selectedBarber, selectedService, selectedSlot]
  );
  const dateStrip = useMemo(
    () => getPublicBookingDateStrip(
      getTodayString(shouldUseLocalFallback ? undefined : barbershop?.operationalTimezone),
      // Horários reais só são conhecidos nesta tela no modo local configurado;
      // no modo remoto quem responde pela disponibilidade é a API.
      bookingReadiness.hasConfiguredBusinessHours
        ? barbershop?.businessHours
        : null
    ),
    [barbershop?.businessHours, barbershop?.operationalTimezone, bookingReadiness.hasConfiguredBusinessHours]
  );
  // Agenda cheia/sem horários: próximas datas clicáveis (sem lista de espera,
  // que não existe no sistema). Fora da faixa, usa os 3 dias seguintes.
  const nextDateOptions = useMemo(() => {
    const fromStrip = dateStrip.filter((option) => option.date > date && !option.closed).slice(0, 3);
    if (fromStrip.length > 0 || !date) return fromStrip;
    return [1, 2, 3].map((offset) => {
      const nextDate = addDaysToDateString(date, offset);
      const [, nextMonth, nextDay] = nextDate.split('-');
      return {
        date: nextDate,
        weekdayLabel: formatPublicBookingDateLabel(nextDate).split(',')[0].replace('.', ''),
        dayLabel: nextDay,
        monthLabel: MONTH_LABELS[Number(nextMonth) - 1],
        relativeLabel: null,
        closed: false,
        hoursLabel: null
      } as PublicBookingDateOption;
    });
  }, [date, dateStrip]);
  const stickySummary = useMemo(
    () => getPublicBookingStickySummary({ service: selectedService, slot: selectedSlot, dateLabel: bookingDateLabel, barberName: selectedBarber?.name }),
    [bookingDateLabel, selectedBarber, selectedService, selectedSlot]
  );
  const selectedWorkday = useMemo(
    () => shouldUseLocalFallback && bookingReadiness.hasConfiguredBusinessHours
      ? getPublicBookingWorkdayForDate(date, barbershop?.businessHours)
      : null,
    [barbershop?.businessHours, bookingReadiness.hasConfiguredBusinessHours, date]
  );
  const slotStepMinutes = bookingReadiness.hasValidSlotStepMinutes
    ? barbershop?.slotStepMinutes || DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES
    : null;
  const workdayHasValidRange = selectedWorkday
    ? getTimeValueInMinutes(selectedWorkday.start) < getTimeValueInMinutes(selectedWorkday.end)
    : false;

  const workdayLabel = !shouldUseLocalFallback ? 'Disponibilidade da barbearia' : selectedWorkday
    ? `${selectedWorkday.start} - ${selectedWorkday.end}`
    : 'Fechado';

  const workdayDescription = !shouldUseLocalFallback ? 'Horários consultados no sistema de agendamento.' : selectedWorkday
    ? workdayHasValidRange
      ? `Expediente do dia selecionado · intervalos de ${slotStepMinutes} min`
      : 'Horário configurado de forma inválida para este dia'
    : !bookingReadiness.hasConfiguredBusinessHours
      ? 'Defina os horários de funcionamento no painel da barbearia.'
      : !bookingReadiness.hasValidSlotStepMinutes
        ? 'Intervalo de agenda inválido para esta barbearia.'
        : 'Sem atendimento neste dia';

  const emptySlotsMessage = !shouldUseLocalFallback ? 'Nenhum horário disponível para esta data.' : selectedWorkday
    ? workdayHasValidRange
      ? 'Nenhum horário disponível para esta combinação.'
      : 'Horário de funcionamento indisponível neste dia.'
    : !bookingReadiness.hasConfiguredBusinessHours
      ? 'Horários de funcionamento não configurados para esta barbearia.'
      : !bookingReadiness.hasValidSlotStepMinutes
        ? 'Intervalo de agenda inválido para esta barbearia.'
        : 'A barbearia não atende neste dia.';
  const emptySlotsNextStep = whatsappHref
    ? 'Escolha outra data, tente outro profissional ou fale com a barbearia pelo WhatsApp.'
    : 'Escolha outra data ou tente outro profissional, se houver outro disponível.';
  return {
    bookingDateLabel, selectedDateTimeLabel, bookingSummary, dateStrip,
    nextDateOptions, stickySummary, workdayLabel, workdayDescription,
    emptySlotsMessage, emptySlotsNextStep
  };
};
