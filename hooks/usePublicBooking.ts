import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Appointment, AppSettings, Barbershop, UserProfile } from '../types';
import { getBarbershopBySlug } from '../services/barbershopRepository';
import { listPublicAvailability } from '../services/appointmentRepository';
import { shouldUseLocalFallback } from '../lib/supabase';
import {
  DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES,
  createPublicAppointment,
  getAvailableTimeSlots,
  getPublicBookingWorkdayForDate,
  isAppointmentConflictError,
  PublicBookingInput,
  TimeSlot,
  validatePublicAppointmentRecord,
  validatePublicBookingInput
} from '../utils/scheduling';
import { generateId } from '../utils';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import {
  getPublicBookingBranding,
  getPublicBookingContactLinks,
  getPublicBookingLandingContent,
  getShopAccentColor,
  getShopThemeStyle,
  getTimeValueInMinutes,
  getTodayString,
  isSafeHexColor,
  normalizePublicBarberOptions
} from '../utils/publicBookingBranding';
import {
  addDaysToDateString,
  buildPublicBookingInput,
  formatPublicBookingDateLabel,
  getPublicBookingDateStrip,
  getPublicBookingEmailError,
  getPublicBookingPhoneError,
  getPublicBookingReadiness,
  getPublicBookingScopedSettings,
  getPublicBookingStickySummary,
  getPublicBookingSubmissionErrorMessage,
  getPublicBookingSummary,
  isPublicBookingSubmitDisabled,
  MONTH_LABELS,
  PublicBookingDateOption
} from '../utils/publicBookingFlow';
import { TURNSTILE_SITE_KEY, useTurnstile } from './useTurnstile';
import { isValidBarbershopSlug } from '../utils/barbershopOnboardingValidation';
import { retryPublicCatalog, usePublicCatalogState } from '../utils/publicCatalogStatus';

export interface PublicBookingPageProps {
  settings: AppSettings;
  appointments: Appointment[];
  barbershopSlug?: string;
  userProfile: UserProfile | null;
  onCreateAppointment: (appointment: Appointment) => Promise<Appointment['emailConfirmation'] | void> | Appointment['emailConfirmation'] | void;
}

/**
 * Estado e comportamento do agendamento público: resolução da barbearia pelo
 * slug, disponibilidade (local ou remota), etapas, validações, honeypot,
 * Turnstile e envio. Extraído de PublicBookingPage sem mudança de contrato:
 * o objeto enviado continua sendo o mesmo, inclusive publicBookingAntiSpam.
 */
export const usePublicBooking = ({
  settings: appSettings,
  appointments,
  barbershopSlug,
  userProfile,
  onCreateAppointment
}: PublicBookingPageProps) => {
  const [selectedBarberValue, setSelectedBarberValue] = useState('');
  const [serviceId, setServiceId] = useState(''); // This is the ID of the selected service
  const [date, setDate] = useState(shouldUseLocalFallback ? getTodayString() : '');
  const [availabilityRevision, setAvailabilityRevision] = useState(0);
  const [remoteAvailability, setRemoteAvailability] = useState<{ key: string; slots: TimeSlot[]; error: string | null }>({ key: '', slots: [], error: null });
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientPhoneTouched, setClientPhoneTouched] = useState(false);
  const [clientEmail, setClientEmail] = useState('');
  const [clientEmailTouched, setClientEmailTouched] = useState(false);
  const [notes, setNotes] = useState('');
  // Etapa atual do fluxo: 0 Serviço, 1 Profissional, 2 Data e hora, 3 Confirmação.
  const [bookingStep, setBookingStep] = useState(0);
  // Camada 1 anti-robô: campo-armadilha invisível e instante em que o formulário foi exibido.
  const [website, setWebsite] = useState('');
  const formStartedAtRef = useRef(Date.now());
  const { turnstileToken, turnstileContainerRef, resetTurnstile } = useTurnstile(bookingStep);
  const [barbershop, setBarbershop] = useState<Barbershop | null>(null);
  const [loadingBarbershop, setLoadingBarbershop] = useState(false);
  const [barbershopError, setBarbershopError] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [isSubmitting, setSubmitting] = useState(false);
  const submissionInFlightRef = useRef(false);
  const [createdAppointment, setCreatedAppointment] = useState<Appointment | null>(null);
  const [emailConfirmation, setEmailConfirmation] = useState<Appointment['emailConfirmation']>(undefined);
  const publicCatalogState = usePublicCatalogState();
  const catalogStatus = !shouldUseLocalFallback
    && publicCatalogState.slug === (barbershopSlug?.trim().toLowerCase() ?? null)
    ? publicCatalogState.status : 'idle';
  // Chave de idempotência por intenção de reserva: repetir o mesmo
  // envio (rede caiu, resposta perdida) devolve a mesma reserva;
  // mudar qualquer dado gera chave nova.
  const idempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const settings = useMemo(() => getPublicBookingScopedSettings(appSettings, barbershop), [appSettings, barbershop]);
  const branding = useMemo(
    () => getPublicBookingBranding(barbershop, settings, barbershopSlug),
    [barbershop, settings, barbershopSlug]
  );
  const landingContent = useMemo(
    () => getPublicBookingLandingContent(branding),
    [branding]
  );
  const contactLinks = useMemo(
    () => getPublicBookingContactLinks(branding),
    [branding]
  );
  const primaryColor = isSafeHexColor(branding.primaryColor) ? branding.primaryColor : '#1f4a38';
  const secondaryColor = isSafeHexColor(branding.secondaryColor) ? branding.secondaryColor : '#dce7e0';
  // Botão primário no tom ajustado da cor da loja (contraste AA).
  const shopAccentColor = getShopAccentColor(primaryColor);
  const primaryActionStyle = { backgroundColor: shopAccentColor, color: '#f7f7f5' };
  const shopThemeStyle = getShopThemeStyle(primaryColor, secondaryColor) as React.CSSProperties;
  const selectedCardStyle = { borderColor: shopAccentColor };
  const subtleAccentStyle = { borderColor: shopAccentColor };

  const barberOptions = useMemo(
    () => normalizePublicBarberOptions(settings.barbers || []),
    [settings.barbers]
  );

  const services = settings.services || [];
  const bookingReadiness = useMemo(
    () => getPublicBookingReadiness({
      barbershop,
      barbers: barberOptions,
      services,
      localAvailability: shouldUseLocalFallback
    }),
    [barberOptions, barbershop, services]
  );

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${branding.shopName} | Agendamento`;

    return () => {
      document.title = previousTitle;
    };
  }, [branding.shopName]);

  useEffect(() => {
    let active = true;
    const resolvedBarbershopSlug = barbershopSlug?.trim();

    if (!resolvedBarbershopSlug) {
      setBarbershop(null);
      setBarbershopError('Selecione uma barbearia para agendar.');
      setLoadingBarbershop(false);
      return () => {
        active = false;
      };
    }

    if (!shouldUseLocalFallback && !isValidBarbershopSlug(resolvedBarbershopSlug.toLowerCase())) {
      setBarbershop(null);
      setBarbershopError('Este link de agendamento está incompleto ou inválido. Confira se o link foi copiado inteiro ou peça o link direto para a barbearia.');
      setLoadingBarbershop(false);
      return () => {
        active = false;
      };
    }

    const loadBarbershop = async () => {
      setLoadingBarbershop(true);
      setBarbershopError(null);

      try {
        const resolvedBarbershop = await getBarbershopBySlug(resolvedBarbershopSlug);

        if (!active) return;

        if (!resolvedBarbershop) {
          setBarbershop(null);
          setBarbershopError('Barbearia não encontrada ou indisponível.');
          return;
        }

        setBarbershop(resolvedBarbershop);
      } catch (error) {
        if (!active) return;
        logOperationalError('public-booking:load-barbershop', error);
        setBarbershop(null);
        setBarbershopError(getOperationalErrorMessage(
          error,
          'Não foi possível carregar esta barbearia. Tente novamente.',
          { networkMessage: 'Não foi possível conectar. Verifique sua internet e tente novamente.' }
        ));
      } finally {
        if (active) setLoadingBarbershop(false);
      }
    };

    loadBarbershop();

    return () => {
      active = false;
    };
  }, [barbershopSlug]);

  useEffect(() => {
    const hasSelectedBarber = barberOptions.some((barber) => barber.value === selectedBarberValue);

    if (!barberOptions.length) {
      if (selectedBarberValue) {
        setSelectedBarberValue('');
      }
      return;
    }

    if (!hasSelectedBarber) {
      setSelectedBarberValue(barberOptions[0].value);
      setSelectedSlot(null);
    }
  }, [barberOptions, selectedBarberValue]);

  useEffect(() => {
    const hasSelectedService = services.some((service) => service.id === serviceId);

    if (!services.length) {
      if (serviceId) {
        setServiceId('');
      }
      return;
    }

    if (!hasSelectedService) {
      setServiceId(services[0].id);
      setSelectedSlot(null);
    }
  }, [serviceId, services]);

  const selectedBarber = useMemo(
    () => barberOptions.find((barber) => barber.value === selectedBarberValue) || null,
    [barberOptions, selectedBarberValue]
  );

  const selectedService = useMemo(
    () => services.find((service) => service.id === serviceId),
    [services, serviceId]
  );
  const bookingDateLabel = useMemo(() => formatPublicBookingDateLabel(date), [date]);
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
  const clientPhoneError = clientPhoneTouched ? getPublicBookingPhoneError(clientPhone) : null;
  const clientEmailError = clientEmailTouched ? getPublicBookingEmailError(clientEmail) : null;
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
  const emptySlotsNextStep = contactLinks.whatsapp
    ? 'Escolha outra data, tente outro profissional ou fale com a barbearia pelo WhatsApp.'
    : 'Escolha outra data ou tente outro profissional, se houver outro disponível.';
  
  const localSlots = useMemo(() => {
    if (!shouldUseLocalFallback || !bookingReadiness.ready || !selectedBarber || !selectedService || !date) return [];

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
  }, [appointments, barbershop?.businessHours, barbershop?.id, barbershop?.slotStepMinutes, bookingReadiness.ready, date, selectedBarber, selectedService]);
  const availableSlots = useMemo(() => (
    shouldUseLocalFallback
      ? localSlots.filter((slot) => slot.available)
      : remoteAvailability.key === availabilityKey ? remoteAvailability.slots : []
  ), [availabilityKey, localSlots, remoteAvailability]);
  // Chips exibidos: no modo local os ocupados aparecem riscados/desabilitados;
  // no modo remoto a API só devolve horários livres, então nada é inventado.
  const displaySlots = shouldUseLocalFallback ? localSlots : availableSlots;

  const validateBooking = (input: PublicBookingInput) => {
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
  const bookingValidation = validateBooking({
    clientName,
    clientPhone,
    barbershopId: barbershop?.id || '',
    barberId: selectedBarber?.id,
    barberName: selectedBarber?.name || '',
    service: selectedService,
    selectedSlot,
    notes
  });

  const handleBarberChange = (value: string) => {
    setSelectedBarberValue(value);
    setSelectedSlot(null);
  };

  const handleServiceChange = (id: string) => {
    setServiceId(id);
    setSelectedSlot(null);
  };

  const canContinueStep = bookingStep === 0
    ? Boolean(selectedService?.id)
    : bookingStep === 1
      ? Boolean(selectedBarber?.id)
      : Boolean(selectedSlot);

  const goToBookingStep = (step: number) => {
    setBookingStep(step);
    // Leva o foco (e a rolagem) para o título da nova etapa.
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('[data-booking-step-title]')?.focus({ preventScroll: false });
    });
  };

const handleSubmit = async (event: React.FormEvent) => {
  event.preventDefault();

  if (submissionInFlightRef.current) return;

  if (!bookingReadiness.ready) {
    setErrors(bookingReadiness.issues);
    return;
  }

  if (!barbershop) {
    setErrors(['Barbearia não encontrada ou indisponível.']);
    return;
  }

  if (!selectedBarber?.id) {
    setErrors(['Selecione um barbeiro.']);
    return;
  }

  if (!selectedService?.id) {
    setErrors(['Selecione um serviço.']);
    return;
  }

  if (!selectedSlot) {
    setErrors(['Selecione um horário.']);
    return;
  }

  // Horário que expirou enquanto o cliente preenchia os dados volta
  // para a etapa de data e hora, com disponibilidade recarregada.
  if (new Date(selectedSlot.startAt).getTime() <= Date.now()) {
    setSelectedSlot(null);
    setAvailabilityRevision((revision) => revision + 1);
    setErrors(['Esse horário já passou. Escolha outro horário disponível.']);
    goToBookingStep(2);
    return;
  }

  if (selectedBarber.barbershopId && selectedBarber.barbershopId !== barbershop.id) {
    setErrors(['O barbeiro selecionado não pertence a esta barbearia.']);
    return;
  }

  if (selectedService.barbershopId && selectedService.barbershopId !== barbershop.id) {
    setErrors(['O serviço selecionado não pertence a esta barbearia.']);
    return;
  }

  const input = buildPublicBookingInput({
    barbershop,
    selectedBarber,
    selectedService,
    selectedSlot,
    clientName,
    clientPhone,
    notes
  });
  const validation = validateBooking(input);

  if (!validation.valid) {
    setErrors(validation.errors);
    return;
  }

  const emailError = getPublicBookingEmailError(clientEmail);
  if (emailError) {
    setClientEmailTouched(true);
    setErrors([emailError]);
    return;
  }

  if (!shouldUseLocalFallback && !TURNSTILE_SITE_KEY) {
    setErrors(['O agendamento online está temporariamente indisponível. Fale com a barbearia pelo WhatsApp para marcar seu horário.']);
    return;
  }

  if (TURNSTILE_SITE_KEY && !turnstileToken) {
    setErrors(['Confirme que você não é um robô para continuar.']);
    return;
  }

  const fingerprint = JSON.stringify([
    barbershop.id, selectedBarber.id, selectedService.id, selectedSlot.startAt,
    selectedSlot.endAt, clientName.trim(), clientPhone, clientEmail.trim(), notes.trim()
  ]);
  if (idempotencyRef.current?.fingerprint !== fingerprint) {
    idempotencyRef.current = { fingerprint, key: crypto.randomUUID() };
  }
  const appointment = { ...createPublicAppointment(input, generateId()), clientEmail: clientEmail.trim() || undefined, publicBookingAntiSpam: { website, formStartedAt: formStartedAtRef.current, turnstileToken: turnstileToken || undefined, idempotencyKey: idempotencyRef.current.key } };

  

  submissionInFlightRef.current = true;
  setSubmitting(true);

  try {
    const confirmation = await onCreateAppointment(appointment);
    setEmailConfirmation(confirmation || undefined);
    setCreatedAppointment(appointment);
    setErrors([]);
    resetTurnstile();
  } catch (error) {
    logOperationalError('public-booking:submit', error);
    setErrors([getPublicBookingSubmissionErrorMessage(error)]);
    if (isAppointmentConflictError(error)) setBookingStep(2);
    resetTurnstile();
  } finally {
    submissionInFlightRef.current = false;
    setSubmitting(false);
  }
};

  const isSubmitDisabled = isPublicBookingSubmitDisabled({
    readiness: bookingReadiness,
    barbershop,
    selectedBarber,
    selectedService,
    selectedSlot,
    formValid: bookingValidation.valid,
    isSubmitting
  });

  const handleNewBooking = () => {
    if (!shouldUseLocalFallback) setAvailabilityRevision((revision) => revision + 1);
    setCreatedAppointment(null);
    setEmailConfirmation(undefined);
    idempotencyRef.current = null;
    setBookingStep(0);
    setSelectedSlot(null);
    setClientName('');
    setClientPhone('');
    setClientPhoneTouched(false);
    setClientEmail('');
    setClientEmailTouched(false);
    setNotes('');
    setWebsite('');
    formStartedAtRef.current = Date.now();
    resetTurnstile();
  };

  return {
    barbershop,
    loadingBarbershop,
    barbershopError,
    catalogStatus,
    retryCatalog: retryPublicCatalog,
    errors,
    isSubmitting,
    createdAppointment,
    emailConfirmation,
    branding,
    landingContent,
    contactLinks,
    primaryActionStyle,
    selectedCardStyle,
    subtleAccentStyle,
    shopThemeStyle,
    barberOptions,
    services,
    bookingReadiness,
    selectedBarber,
    selectedService,
    date,
    setDate,
    selectedSlot,
    setSelectedSlot,
    clientName,
    setClientName,
    clientPhone,
    setClientPhone,
    setClientPhoneTouched,
    clientPhoneError,
    clientEmail,
    setClientEmail,
    setClientEmailTouched,
    clientEmailError,
    notes,
    setNotes,
    bookingStep,
    website,
    setWebsite,
    turnstileContainerRef,
    bookingDateLabel,
    selectedDateTimeLabel,
    bookingSummary,
    dateStrip,
    nextDateOptions,
    stickySummary,
    workdayLabel,
    workdayDescription,
    emptySlotsMessage,
    emptySlotsNextStep,
    availabilityLoading,
    availabilityError,
    availableSlots,
    displaySlots,
    handleBarberChange,
    handleServiceChange,
    canContinueStep,
    goToBookingStep,
    handleSubmit,
    isSubmitDisabled,
    handleNewBooking
  };
};

export type PublicBookingState = ReturnType<typeof usePublicBooking>;
