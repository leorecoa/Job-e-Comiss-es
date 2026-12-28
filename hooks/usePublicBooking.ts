import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Appointment, AppSettings, UserProfile } from '../types';
import { shouldUseLocalFallback } from '../lib/supabase';
import {
  createPublicAppointment,
  isAppointmentConflictError,
  type PublicBookingInput,
  type TimeSlot
} from '../utils/scheduling';
import { generateId } from '../utils';
import { logOperationalError } from '../utils/errorHandling';
import { getTodayString } from '../utils/publicBookingBranding';
import {
  buildPublicBookingInput,
  getPublicBookingEmailError,
  getPublicBookingPhoneError,
  getPublicBookingSubmissionErrorMessage,
  isPublicBookingSubmitDisabled
} from '../utils/publicBookingFlow';
import { TURNSTILE_SITE_KEY, useTurnstile } from './useTurnstile';
import { retryPublicCatalog } from '../utils/publicCatalogStatus';
import { validatePublicBooking } from '../utils/publicBookingValidation';
import { usePublicBookingShop } from './usePublicBookingShop';
import { usePublicBookingAvailability } from './usePublicBookingAvailability';
import { usePublicBookingScheduleView } from './usePublicBookingScheduleView';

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
 * Barbearia/branding, disponibilidade e visão da agenda ficam em
 * usePublicBookingShop, usePublicBookingAvailability e
 * usePublicBookingScheduleView; a validação da reserva, em
 * utils/publicBookingValidation.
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
  const [errors, setErrors] = useState<string[]>([]);
  const [isSubmitting, setSubmitting] = useState(false);
  const submissionInFlightRef = useRef(false);
  const [createdAppointment, setCreatedAppointment] = useState<Appointment | null>(null);
  const [emailConfirmation, setEmailConfirmation] = useState<Appointment['emailConfirmation']>(undefined);
  // Chave de idempotência por intenção de reserva: repetir o mesmo
  // envio (rede caiu, resposta perdida) devolve a mesma reserva;
  // mudar qualquer dado gera chave nova.
  const idempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const {
    barbershop, loadingBarbershop, barbershopError, catalogStatus,
    branding, landingContent, contactLinks, primaryActionStyle,
    selectedCardStyle, subtleAccentStyle, shopThemeStyle,
    barberOptions, services, bookingReadiness
  } = usePublicBookingShop({ appSettings, barbershopSlug });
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
  const { availabilityLoading, availabilityError, availableSlots, displaySlots } =
    usePublicBookingAvailability({
      barbershopSlug, barbershop, serviceId, selectedBarber, selectedService,
      date, setDate, setSelectedSlot, availabilityRevision, appointments,
      bookingReady: bookingReadiness.ready
    });
  const {
    bookingDateLabel, selectedDateTimeLabel, bookingSummary, dateStrip,
    nextDateOptions, stickySummary, workdayLabel, workdayDescription,
    emptySlotsMessage, emptySlotsNextStep
  } = usePublicBookingScheduleView({
    date, selectedSlot, selectedBarber, selectedService, barbershop,
    bookingReadiness, whatsappHref: contactLinks.whatsapp
  });
  const clientPhoneError = clientPhoneTouched ? getPublicBookingPhoneError(clientPhone) : null;
  const clientEmailError = clientEmailTouched ? getPublicBookingEmailError(clientEmail) : null;
  const validateBooking = (input: PublicBookingInput) => validatePublicBooking(input, {
    appointments, barberOptions, services, availableSlots
  });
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
