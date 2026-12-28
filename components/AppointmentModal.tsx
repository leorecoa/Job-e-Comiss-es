
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { listBarberAvailability, listOwnerAvailability, type PublicAvailabilitySlot } from '../services/appointmentRepository';
import { operationalDate, operationalTime } from '../utils/operationalTime';
import { X } from 'lucide-react';
import { AppointmentClientFields } from './AppointmentClientFields';
import { AppointmentAvailability } from './AppointmentAvailability';
import { AppointmentServiceFields } from './AppointmentServiceFields';
import { Appointment, AppSettings, BarberOption } from '../types';
import {
  addMinutesIso,
  buildLocalDateTimeIso,
  toLocalDateInputValue,
  toLocalTimeInputValue
} from '../utils/scheduling';
import { getBrazilianWhatsAppError } from '../utils/brazilianPhone';

interface AppointmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (appointment: Appointment) => void;
  settings: AppSettings;
  selectedDate: string;
  selectedBarber: string;
  selectedBarberId?: string;
  initialData?: Appointment | null;
  createId: () => string;
  readOnly?: boolean;
  durationFromService?: boolean;
  remoteOwner?: boolean;
  remoteBarber?: boolean;
  operationalTimezone?: string | null;
}

const normalizeBarberOptions = (
  barbers: BarberOption[] = [],
  selectedBarber?: string
): BarberOption[] => {
  const validBarbers = barbers.filter(
    (barber) => barber.id?.trim() && barber.name?.trim()
  );

  if (validBarbers.length > 0) {
    return validBarbers;
  }

  if (selectedBarber?.trim()) {
    return [
      {
        id: `fallback:${selectedBarber.trim()}`,
        name: selectedBarber.trim()
      }
    ];
  }

  return [];
};

export const AppointmentModal: React.FC<AppointmentModalProps> = ({
  isOpen,
  onClose,
  onSave,
  settings,
  selectedDate,
  selectedBarber,
  selectedBarberId,
  initialData,
  createId,
  readOnly = false,
  durationFromService = false,
  remoteOwner = false,
  remoteBarber = false,
  operationalTimezone
}) => {
  const remoteAvailability = remoteOwner || remoteBarber;
  const barberFormInitialized = useRef(false);
  const barberDateManual = useRef(false);
  const fallbackService = settings.services[0];

  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [barberName, setBarberName] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [serviceValue, setServiceValue] = useState('');
  const [dateInput, setDateInput] = useState(selectedDate);
  const [timeInput, setTimeInput] = useState('09:00');
  const [durationMinutes, setDurationMinutes] = useState('');
  const [notes, setNotes] = useState('');
  const [barberId, setBarberId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [rescheduling, setRescheduling] = useState(false);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [availability, setAvailability] = useState<{ key: string; slots: PublicAvailabilitySlot[]; loading: boolean; error: string }>({ key: '', slots: [], loading: false, error: '' });
  const [selectedSlot, setSelectedSlot] = useState<PublicAvailabilitySlot | null>(null);
  const requestIdentity = useRef(0);
  const temporal = !initialData || rescheduling;
  const queryKey = JSON.stringify([serviceId, barberId, dateInput, initialData?.id, operationalTimezone]);
  const currentSlots = availability.key === queryKey ? availability.slots : [];
  const invalidateAvailability = () => {
    requestIdentity.current += 1;
    setSelectedSlot(null);
    setAvailability({ key: '', slots: [], loading: false, error: '' });
    setRescheduling(true);
  };

  const barberOptions = useMemo(() => {
    const options = normalizeBarberOptions(settings.barbers || [], selectedBarber);
    // Barbeiro atual inativo continua visível ao editar/cancelar o
    // agendamento dele, sem voltar para a lista de novos agendamentos.
    if (initialData?.barberId && !options.some((barber) => barber.id === initialData.barberId)) {
      return [...options, { id: initialData.barberId, name: `${initialData.barberName} (inativo)`, active: false }];
    }
    return options;
  }, [settings.barbers, selectedBarber, initialData]);

  const serviceOptions = useMemo(() => {
    const options = settings.services || [];
    if (initialData?.serviceId && !options.some((service) => service.id === initialData.serviceId)) {
      return [...options, {
        id: initialData.serviceId,
        name: `${initialData.serviceType} (inativo)`,
        price: initialData.serviceValue,
        durationMinutes: Math.max(1, Math.round((new Date(initialData.endAt).getTime() - new Date(initialData.startAt).getTime()) / 60000)),
        commissionRate: initialData.commissionRate,
        active: false
      }];
    }
    return options;
  }, [settings.services, initialData]);

  const selectedBarberOption = useMemo(
    () => barberOptions.find((barber) => remoteAvailability ? barber.id === barberId : barber.name === barberName),
    [barberOptions, barberName, barberId, remoteAvailability]
  );

  const selectedService = useMemo(
    () => serviceOptions.find((service) => remoteAvailability ? service.id === serviceId : service.name === serviceName),
    [serviceOptions, serviceName, serviceId, remoteAvailability]
  );

  useEffect(() => {
    if (!isOpen) {
      barberFormInitialized.current = false;
      barberDateManual.current = false;
      return;
    }
    if (remoteBarber && barberFormInitialized.current) {
      if (!barberDateManual.current) setDateInput(selectedDate);
      return;
    }
    barberFormInitialized.current = true;
    requestIdentity.current += 1;
    setRescheduling(false);
    setPhoneTouched(false);
    setSelectedSlot(null);
    setBarberId(initialData?.barberId ?? selectedBarberId ?? barberOptions[0]?.id ?? '');
    setServiceId(initialData?.serviceId ?? fallbackService?.id ?? '');

    if (initialData) {
      const start = new Date(initialData.startAt);
      const end = new Date(initialData.endAt);

      setClientName(initialData.clientName);
      setClientPhone(initialData.clientPhone || '');
      setBarberName(initialData.barberName);
      setServiceName(initialData.serviceType);
      setServiceValue(String(initialData.serviceValue));
      setDateInput(remoteOwner ? (operationalTimezone ? operationalDate(initialData.startAt, operationalTimezone) : '') : toLocalDateInputValue(start));
      setTimeInput(remoteOwner ? (operationalTimezone ? operationalTime(initialData.startAt, operationalTimezone) : '') : toLocalTimeInputValue(start));
      setDurationMinutes(String(Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000))));
      setNotes(initialData.notes || '');
      return;
    }

    setClientName('');
    setClientPhone('');
    setBarberName(selectedBarber || barberOptions[0]?.name || '');
    setServiceName(fallbackService?.name || 'Corte');
    setServiceValue(String(fallbackService?.price ?? 0));
    setDateInput(selectedDate);
    setTimeInput('09:00');
    setDurationMinutes(String(fallbackService?.durationMinutes ?? 30));
    setNotes('');
  }, [
    isOpen,
    initialData,
    selectedDate,
    selectedBarber,
    selectedBarberId,
    barberOptions,
    fallbackService,
    remoteOwner,
    remoteBarber,
    operationalTimezone
  ]);

  useEffect(() => {
    const identity = ++requestIdentity.current;
    if (!isOpen || !remoteAvailability || readOnly || !temporal || !serviceId || !barberId || !dateInput || !operationalTimezone) return;
    setSelectedSlot(null);
    setAvailability({ key: queryKey, slots: [], loading: true, error: '' });
    const request = remoteBarber
      ? listBarberAvailability({ serviceId, localDate: dateInput })
      : listOwnerAvailability({ serviceId, barberId, localDate: dateInput, appointmentId: initialData?.id });
    void request.then(
      slots => { if (identity === requestIdentity.current) setAvailability({ key: queryKey, slots, loading: false, error: '' }); },
      error => { if (identity === requestIdentity.current) setAvailability({ key: queryKey, slots: [], loading: false, error: error instanceof Error ? error.message : 'Não foi possível consultar os horários.' }); }
    );
    return () => { requestIdentity.current += 1; };
  }, [isOpen, remoteAvailability, remoteBarber, readOnly, temporal, serviceId, barberId, dateInput, initialData?.id, operationalTimezone, queryKey]);

  const handleServiceChange = (name: string) => {
    if (remoteBarber && name === serviceId) return;
    // Editar serviço/barbeiro mantendo o horário não força remarcação:
    // só data nova ou o botão Reagendar pedem escolha de horário. Sem
    // agendamento em edição, trocar o serviço recalcula a disponibilidade.
    if (remoteAvailability) {
      if (!initialData || rescheduling) invalidateAvailability();
      setServiceId(name);
    } else setServiceName(name);

    const service = serviceOptions.find((item) => remoteAvailability ? item.id === name : item.name === name);

    if (service) {
      setServiceValue(String(service.price));
      setDurationMinutes(String(service.durationMinutes));
    }
  };

  const handleDateChange = (value: string) => {
    barberDateManual.current = true;
    const initialDate = initialData && remoteOwner && operationalTimezone
      ? operationalDate(initialData.startAt, operationalTimezone) : null;
    if (remoteAvailability && value !== initialDate) invalidateAvailability();
    if (remoteAvailability && initialDate && value === initialDate) setRescheduling(false);
    setDateInput(value);
  };

  const handleBarberChange = (value: string) => {
    if (remoteBarber) return;
    if (remoteOwner) {
      if (!initialData || rescheduling) invalidateAvailability();
      setBarberId(value);
    } else setBarberName(value);
  };

  const phoneError = !clientPhone.trim()
    ? 'Informe o telefone WhatsApp com DDD.'
    : getBrazilianWhatsAppError(clientPhone);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (readOnly) {
      return;
    }
    setPhoneTouched(true);
    if (phoneError) return;

    if (remoteAvailability && temporal && (!operationalTimezone || !selectedSlot || !currentSlots.includes(selectedSlot))) return;
    const now = new Date().toISOString();
    const startAt = remoteAvailability ? (temporal ? selectedSlot!.start_at : initialData!.startAt) : buildLocalDateTimeIso(dateInput, timeInput);
    // Mantendo o horário, o fim acompanha a duração do serviço escolhido
    // (correção de serviço em agendamento passado/cancelado inclusive).
    const endAt = remoteAvailability
      ? (temporal ? selectedSlot!.end_at : addMinutesIso(startAt, selectedService?.durationMinutes ?? Math.max(1, Math.round((new Date(initialData!.endAt).getTime() - new Date(initialData!.startAt).getTime()) / 60000))))
      : addMinutesIso(startAt, durationFromService
      ? selectedService?.durationMinutes ?? 30
      : Math.max(1, Number(durationMinutes) || 30));

    const barberId =
      selectedBarberOption?.id && !selectedBarberOption.id.startsWith('fallback:')
        ? selectedBarberOption.id
        : undefined;

    const isServiceChanged = !initialData || (remoteAvailability ? initialData.serviceId !== serviceId : initialData.serviceType !== serviceName);
    const commissionRate = isServiceChanged
      ? selectedService?.commissionRate
      : (initialData?.commissionRate ?? selectedService?.commissionRate);

    onSave({
      id: initialData?.id || createId(),
      barberId,
      serviceId: selectedService?.id,
      clientName: clientName.trim(),
      clientPhone: clientPhone.replace(/\D/g, '') || undefined,
      barberName: remoteAvailability
        ? (selectedBarberOption?.name.replace(/ \(inativo\)$/, '') ?? initialData?.barberName ?? '')
        : barberName,
      serviceType: remoteAvailability
        ? (!isServiceChanged ? initialData!.serviceType : (selectedService?.name.replace(/ \(inativo\)$/, '') ?? ''))
        : serviceName,
      serviceValue: remoteAvailability && isServiceChanged && selectedService ? selectedService.price : Math.max(0, Number(serviceValue) || 0),
      commissionRate,
      startAt,
      endAt,
      status: initialData?.status || 'scheduled',
      notes: notes.trim() || undefined,
      createdAt: initialData?.createdAt || now,
      updatedAt: now
    });
  };

  if (!isOpen) return null;

  return (
    <div className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 animate-slide-in">
      <div className="ui-modal rounded-md w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="ui-modal-header flex justify-between items-center p-6">
          <h2 className="text-xl font-bold font-display">
            {readOnly ? 'Detalhes do agendamento' : initialData ? 'Editar agendamento' : 'Novo agendamento'}
          </h2>

          <button type="button" onClick={onClose} className="ui-modal-close">
            <X size={24} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <AppointmentClientFields
            readOnly={readOnly}
            clientName={clientName}
            setClientName={setClientName}
            clientPhone={clientPhone}
            setClientPhone={setClientPhone}
            setPhoneTouched={setPhoneTouched}
            phoneTouched={phoneTouched}
            phoneError={phoneError}
            remoteAvailability={remoteAvailability}
            temporal={temporal}
            dateInput={dateInput}
            onDateChange={handleDateChange}
            timeInput={timeInput}
            setTimeInput={setTimeInput}
          />

          <AppointmentAvailability
            remoteAvailability={remoteAvailability}
            temporal={temporal}
            readOnly={readOnly}
            operationalTimezone={operationalTimezone}
            initialData={initialData}
            invalidateAvailability={invalidateAvailability}
            serviceId={serviceId}
            barberId={barberId}
            dateInput={dateInput}
            availability={availability}
            queryKey={queryKey}
            currentSlots={currentSlots}
            selectedSlot={selectedSlot}
            setSelectedSlot={setSelectedSlot}
          />

          <AppointmentServiceFields
            readOnly={readOnly}
            remoteAvailability={remoteAvailability}
            remoteBarber={remoteBarber}
            remoteOwner={remoteOwner}
            barberId={barberId}
            barberName={barberName}
            onBarberChange={handleBarberChange}
            barberOptions={barberOptions}
            serviceId={serviceId}
            serviceName={serviceName}
            handleServiceChange={handleServiceChange}
            serviceOptions={serviceOptions}
            durationFromService={durationFromService}
            temporal={temporal}
            selectedService={selectedService}
            durationMinutes={durationMinutes}
            setDurationMinutes={setDurationMinutes}
            initialData={initialData}
            serviceValue={serviceValue}
            setServiceValue={setServiceValue}
            notes={notes}
            setNotes={setNotes}
            onClose={onClose}
            operationalTimezone={operationalTimezone}
            selectedSlot={selectedSlot}
            currentSlots={currentSlots}
          />
        </form>
      </div>
    </div>
  );
};
