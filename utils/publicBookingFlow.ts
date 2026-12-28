import { AppSettings, Barbershop, Service } from '../types';
import {
  getPublicBookingWorkdayForDate,
  isAppointmentConflictError,
  PUBLIC_BOOKING_ACTIVE_LIMIT_MESSAGE,
  PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE,
  PUBLIC_BOOKING_COMMERCIAL_MESSAGE,
  PUBLIC_BOOKING_RATE_LIMIT_MESSAGE,
  PublicBookingInput,
  TimeSlot
} from './scheduling';
import { formatCurrency } from '../utils';
import { BRAZILIAN_WHATSAPP_ERROR, getBrazilianLocalDigits, getBrazilianWhatsAppError } from '../utils/brazilianPhone';
import { getTimeValueInMinutes, PublicBarberOption } from './publicBookingBranding';
export * from './publicBookingDates';

/**
 * Regras puras do fluxo público de agendamento: etapas, datas, resumo,
 * prontidão da barbearia e montagem/validação da entrada da reserva.
 * Extraídas de PublicBookingPage sem mudança de comportamento ou de contrato.
 */

export type PublicBookingStepKey = 'barber' | 'service' | 'slot' | 'client' | 'confirm';

export type PublicBookingStep = {
  key: PublicBookingStepKey;
  label: string;
  complete: boolean;
  active: boolean;
};

export const getPublicBookingSteps = ({
  hasBarber,
  hasService,
  hasSlot,
  hasClient,
  hasReadyToConfirm = false
}: {
  hasBarber: boolean;
  hasService: boolean;
  hasSlot: boolean;
  hasClient: boolean;
  hasReadyToConfirm?: boolean;
}): PublicBookingStep[] => {
  const steps: Array<Omit<PublicBookingStep, 'active'>> = [
    { key: 'barber', label: 'Barbeiro', complete: hasBarber },
    { key: 'service', label: 'Serviço', complete: hasService },
    { key: 'slot', label: 'Horário', complete: hasSlot },
    { key: 'client', label: 'Dados', complete: hasClient },
    { key: 'confirm', label: 'Confirmar', complete: hasReadyToConfirm }
  ];
  const activeIndex = Math.max(0, steps.findIndex((step) => !step.complete));

  return steps.map((step, index) => ({
    ...step,
    active: index === (activeIndex === -1 ? steps.length - 1 : activeIndex)
  }));
};

export const getPublicBookingSummary = (
  barber: PublicBarberOption | null,
  service: Service | undefined,
  slot: TimeSlot | null
) => ({
  barberName: barber?.name || 'Selecione um barbeiro',
  serviceName: service?.name || 'Selecione um serviço',
  serviceValue: service ? formatCurrency(service.price) : '--',
  duration: service ? `${service.durationMinutes} min` : '--',
  slotLabel: slot?.label || 'Selecione um horário',
  ready: Boolean(barber?.id && service?.id && slot)
});

/** Etapas do fluxo público, na ordem em que o cliente avança. */
export const PUBLIC_BOOKING_WIZARD_STEPS = ['Serviço', 'Profissional', 'Data e hora', 'Confirmação'] as const;

/**
 * Erro amigável do WhatsApp do cliente, no campo. Segue exatamente a regra que
 * a validação existente já aplica (DDD + número = 10 ou 11 dígitos, sem o 55);
 * a normalização enviada continua sendo só dígitos, como antes.
 */
/** Erro amigável do nome, no campo, seguindo a regra existente (2 a 80 caracteres). */
export const getPublicBookingNameError = (value: string): string | null => {
  const name = value.trim();
  if (!name) return 'Informe seu nome para a barbearia saber quem vai atender.';
  if (name.length < 2) return 'Confira o nome: informe pelo menos 2 caracteres.';
  if (name.length > 80) return 'Confira o nome: use no máximo 80 caracteres.';
  return null;
};

export const getPublicBookingPhoneError = (value: string): string | null => {
  const digits = getBrazilianLocalDigits(value);
  if (!digits) return 'Informe seu WhatsApp com DDD, como (81) 99999-9999.';
  if (digits.length !== 10 && digits.length !== 11) return BRAZILIAN_WHATSAPP_ERROR;
  // DDD válido e celular com 9 depois do DDD, mesma regra do servidor.
  return getBrazilianWhatsAppError(value);
};

/** E-mail opcional da confirmação: vazio é válido, preenchido precisa ser e-mail. */
export const getPublicBookingEmailError = (value: string): string | null => {
  const email = value.trim();
  if (!email) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254
    ? null
    : 'Confira o e-mail ou deixe o campo vazio.';
};

/** Resumo curto do rodapé fixo no celular: serviço + preço e data/horário. */
export const getPublicBookingStickySummary = ({
  service,
  slot,
  dateLabel,
  barberName
}: {
  service: Service | undefined;
  slot: TimeSlot | null;
  dateLabel: string;
  barberName?: string | null;
}): { title: string; detail: string } => {
  const barberPrefix = barberName ? `com ${barberName} · ` : '';
  if (service && slot) {
    return {
      title: `${service.name} · ${formatCurrency(service.price)}`,
      detail: `${barberPrefix}${dateLabel} às ${slot.label}`
    };
  }
  if (service) {
    return {
      title: `${service.name} · ${formatCurrency(service.price)}`,
      detail: barberName ? `com ${barberName} · escolha um horário` : 'Escolha um horário para continuar'
    };
  }
  if (slot) {
    return { title: 'Escolha um serviço', detail: `${barberPrefix}${dateLabel} às ${slot.label}` };
  }
  return { title: 'Sua reserva', detail: 'Escolha serviço e horário' };
};

export type PublicBookingReadiness = {
  ready: boolean;
  issues: string[];
  hasResolvedBarbershop: boolean;
  hasActiveBarbershop: boolean;
  hasConfiguredBusinessHours: boolean;
  hasValidSlotStepMinutes: boolean;
  hasActiveBarbers: boolean;
  hasActiveServices: boolean;
};

const hasAtLeastOneActiveBusinessDay = (businessHours?: Barbershop['businessHours'] | null): boolean => {
  if (!businessHours) return false;

  return Object.values(businessHours).some((day) => {
    if (!day?.active) return false;
    return getTimeValueInMinutes(day.open) < getTimeValueInMinutes(day.close);
  });
};

export const isValidPublicBookingSlotStepMinutes = (value?: number | null): boolean => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 5;
};

export const getPublicBookingReadiness = ({
  barbershop,
  barbers,
  services,
  localAvailability = true
}: {
  barbershop: Barbershop | null;
  barbers: PublicBarberOption[];
  services: Service[];
  localAvailability?: boolean;
}): PublicBookingReadiness => {
  const issues: string[] = [];

  const hasResolvedBarbershop = Boolean(barbershop);
  const hasActiveBarbershop = Boolean(barbershop?.active);
  const hasConfiguredBusinessHours = Boolean(
    barbershop?.hasConfiguredBusinessHours
    && hasAtLeastOneActiveBusinessDay(barbershop.businessHours)
  );
  const hasValidSlotStepMinutes = Boolean(
    barbershop?.hasConfiguredSlotStepMinutes
    && isValidPublicBookingSlotStepMinutes(barbershop.slotStepMinutes)
  );
  const hasActiveBarbers = barbers.length > 0;
  const hasActiveServices = services.length > 0;

  if (!hasResolvedBarbershop) {
    issues.push('Barbearia não encontrada ou indisponível.');
  } else {
    if (!hasActiveBarbershop) {
      issues.push('Barbearia inativa.');
    }
    if (localAvailability && !hasConfiguredBusinessHours) {
      issues.push('Horários de funcionamento não configurados.');
    }
    if (localAvailability && !hasValidSlotStepMinutes) {
      issues.push('Intervalo de agenda inválido.');
    }
    if (!hasActiveBarbers) {
      issues.push('Nenhum barbeiro ativo.');
    }
    if (!hasActiveServices) {
      issues.push('Nenhum serviço ativo.');
    }
  }

  return {
    ready: issues.length === 0,
    issues,
    hasResolvedBarbershop,
    hasActiveBarbershop,
    hasConfiguredBusinessHours,
    hasValidSlotStepMinutes,
    hasActiveBarbers,
    hasActiveServices
  };
};

export const isPublicBookingSubmitDisabled = ({
  readiness,
  barbershop,
  selectedBarber,
  selectedService,
  selectedSlot,
  formValid,
  isSubmitting
}: {
  readiness: PublicBookingReadiness;
  barbershop: Barbershop | null;
  selectedBarber: PublicBarberOption | null;
  selectedService: Service | undefined;
  selectedSlot: TimeSlot | null;
  formValid?: boolean;
  isSubmitting: boolean;
}): boolean => (
  isSubmitting
  || !readiness.ready
  || formValid === false
  || !barbershop?.id
  || !selectedBarber?.id
  || !selectedService?.id
  || !selectedSlot?.startAt
  || !selectedSlot?.endAt
);

const PUBLIC_BOOKING_PASSTHROUGH_MESSAGES = [
  PUBLIC_BOOKING_RATE_LIMIT_MESSAGE,
  PUBLIC_BOOKING_ACTIVE_LIMIT_MESSAGE,
  PUBLIC_BOOKING_COMMERCIAL_MESSAGE,
  'Este envio já foi registrado com outros dados. Recarregue a página e tente novamente.',
  'O agendamento online está temporariamente indisponível. Fale com a barbearia pelo WhatsApp para marcar seu horário.'
];

export const getPublicBookingSubmissionErrorMessage = (error: unknown): string => (
  isAppointmentConflictError(error)
    ? PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE
    : error instanceof Error && PUBLIC_BOOKING_PASSTHROUGH_MESSAGES.includes(error.message)
      ? error.message
      : 'Não foi possível confirmar este horário. Tente novamente.'
);

export const buildPublicBookingInput = ({
  barbershop,
  selectedBarber,
  selectedService,
  selectedSlot,
  clientName,
  clientPhone,
  notes
}: {
  barbershop: Barbershop | null;
  selectedBarber: PublicBarberOption | null;
  selectedService: Service | undefined;
  selectedSlot: TimeSlot | null;
  clientName: string;
  clientPhone: string;
  notes?: string;
}): PublicBookingInput => {
  if (!barbershop?.id) {
    throw new Error('Barbearia não encontrada ou indisponível.');
  }

  if (!selectedBarber?.id) {
    throw new Error('Selecione um barbeiro.');
  }

  if (!selectedService?.id) {
    throw new Error('Selecione um serviço.');
  }

  if (!selectedSlot) {
    throw new Error('Selecione um horário.');
  }

  if (selectedBarber.barbershopId && selectedBarber.barbershopId !== barbershop.id) {
    throw new Error('O barbeiro selecionado não pertence a esta barbearia.');
  }

  if (selectedService.barbershopId && selectedService.barbershopId !== barbershop.id) {
    throw new Error('O serviço selecionado não pertence a esta barbearia.');
  }

  return {
    clientName,
    clientPhone,
    barberId: selectedBarber.id,
    barbershopId: barbershop.id,
    barberName: selectedBarber.name,
    service: selectedService,
    selectedSlot,
    notes
  };
};

const isLocalFallbackBarbershop = (barbershop: Barbershop): boolean => barbershop.id === 'local-barbershop';

const belongsToPublicTenant = (
  itemBarbershopId: string | undefined,
  currentBarbershopId: string,
  allowUnscopedLocalItems: boolean
): boolean => {
  if (allowUnscopedLocalItems) {
    return !itemBarbershopId || itemBarbershopId === currentBarbershopId;
  }

  return itemBarbershopId === currentBarbershopId;
};

export const getPublicBookingScopedSettings = (
  appSettings: AppSettings,
  barbershop: Barbershop | null
): AppSettings => {
  if (!barbershop) {
    return appSettings;
  }

  const allowUnscopedLocalItems = isLocalFallbackBarbershop(barbershop);

  return {
    ...appSettings,
    shopName: barbershop.name,
    barbers: appSettings.barbers.filter((barber) => belongsToPublicTenant(barber.barbershopId, barbershop.id, allowUnscopedLocalItems)),
    services: appSettings.services.filter((service) => belongsToPublicTenant(service.barbershopId, barbershop.id, allowUnscopedLocalItems))
  };
};
