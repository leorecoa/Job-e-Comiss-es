
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { listBarberAvailability, listOwnerAvailability, type PublicAvailabilitySlot } from '../services/appointmentRepository';
import { operationalDate, operationalTime } from '../utils/operationalTime';
import { X, Save } from 'lucide-react';
import { Appointment, AppSettings, BarberOption } from '../types';
import {
  addMinutesIso,
  buildLocalDateTimeIso,
  toLocalDateInputValue,
  toLocalTimeInputValue
} from '../utils/scheduling';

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

  const barberOptions = useMemo(
    () => normalizeBarberOptions(settings.barbers || [], selectedBarber),
    [settings.barbers, selectedBarber]
  );

  const selectedBarberOption = useMemo(
    () => barberOptions.find((barber) => remoteAvailability ? barber.id === barberId : barber.name === barberName),
    [barberOptions, barberName, barberId, remoteAvailability]
  );

  const selectedService = useMemo(
    () => settings.services.find((service) => remoteAvailability ? service.id === serviceId : service.name === serviceName),
    [settings.services, serviceName, serviceId, remoteAvailability]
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
    if (remoteAvailability) { invalidateAvailability(); setServiceId(name); }
    else setServiceName(name);

    const service = settings.services.find((item) => remoteAvailability ? item.id === name : item.name === name);

    if (service) {
      setServiceValue(String(service.price));
      setDurationMinutes(String(service.durationMinutes));
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (readOnly) {
      return;
    }

    if (remoteAvailability && temporal && (!operationalTimezone || !selectedSlot || !currentSlots.includes(selectedSlot))) return;
    const now = new Date().toISOString();
    const startAt = remoteAvailability ? (temporal ? selectedSlot!.start_at : initialData!.startAt) : buildLocalDateTimeIso(dateInput, timeInput);
    const endAt = remoteAvailability ? (temporal ? selectedSlot!.end_at : initialData!.endAt) : addMinutesIso(startAt, durationFromService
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
      barberId: remoteOwner && !temporal ? initialData?.barberId : barberId,
      serviceId: remoteOwner && !temporal ? initialData?.serviceId : selectedService?.id,
      clientName: clientName.trim(),
      clientPhone: clientPhone.trim() || undefined,
      barberName: remoteAvailability ? (!temporal ? initialData!.barberName : selectedBarberOption?.name ?? '') : barberName,
      serviceType: remoteAvailability ? (!isServiceChanged ? initialData!.serviceType : selectedService?.name ?? '') : serviceName,
      serviceValue: Math.max(0, Number(serviceValue) || 0),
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
          {readOnly && (
            <p className="ui-owner-status-info rounded-md p-3 text-sm">
              Este atendimento já foi concluído. Os dados ficam somente para consulta para preservar o lançamento financeiro.
            </p>
          )}
          <div>
            <label htmlFor="appointment-client-name" className="ui-label block mb-1.5">
              Cliente
            </label>
            <input
              id="appointment-client-name"
              name="clientName"
              required
              disabled={readOnly}
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              className="ui-input"
            />
          </div>

          <div>
            <label htmlFor="appointment-client-phone" className="ui-label block mb-1.5">
              Telefone WhatsApp
            </label>
            <input
              id="appointment-client-phone"
              name="clientPhone"
              type="tel"
              disabled={readOnly}
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              placeholder="DDD + número"
              className="ui-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="appointment-date" className="ui-label block mb-1.5">
                Data
              </label>
              <input
                id="appointment-date"
                name="date"
                type="date"
                required={!remoteAvailability || temporal}
                disabled={readOnly}
                value={dateInput}
                onChange={(e) => { barberDateManual.current = true; if (remoteAvailability) invalidateAvailability(); setDateInput(e.target.value); }}
                className="ui-input"
              />
            </div>

            {!remoteAvailability && <div>
              <label htmlFor="appointment-time" className="ui-label block mb-1.5">
                Hora
              </label>
              <input
                id="appointment-time"
                name="time"
                type="time"
                required
                disabled={readOnly}
                value={timeInput}
                onChange={(e) => setTimeInput(e.target.value)}
                className="ui-input"
              />
            </div>}
          </div>

          {remoteAvailability && (
            <div aria-live="polite" className="space-y-2">
              {!temporal && <>
                <p>Horário atual: {operationalTimezone ? `${operationalTime(initialData!.startAt, operationalTimezone)} – ${operationalTime(initialData!.endAt, operationalTimezone)}` : 'fuso operacional não configurado'}</p>
                {!readOnly && <button type="button" className="ui-button ui-button-secondary" onClick={invalidateAvailability}>Reagendar</button>}
              </>}
              {!readOnly && temporal && (!operationalTimezone ? <p role="alert">Configure o fuso operacional da barbearia antes de agendar.</p>
                : !serviceId || !barberId || !dateInput ? <p>Selecione serviço, barbeiro e data.</p>
                : availability.key !== queryKey || availability.loading ? <p>Consultando horários...</p>
                : availability.error ? <p role="alert">{availability.error}</p>
                : currentSlots.length === 0 ? <p>Nenhum horário disponível nesta data.</p>
                : <div className="flex flex-wrap gap-2" aria-label="Horários disponíveis">
                  {currentSlots.map(slot => <button key={slot.start_at} type="button" className="ui-button ui-button-secondary" aria-pressed={selectedSlot === slot} onClick={() => setSelectedSlot(slot)}>
                    {operationalTime(slot.start_at, operationalTimezone)} – {operationalTime(slot.end_at, operationalTimezone)}
                  </button>)}
                </div>)}
            </div>
          )}

          <div>
            <label htmlFor="appointment-barber" className="ui-label block mb-1.5">
              Barbeiro
            </label>
            <select
              id="appointment-barber"
              name="barberName"
              required
              disabled={readOnly || remoteBarber}
              value={remoteAvailability ? barberId : barberName}
              onChange={(e) => { if (remoteBarber) return; if (remoteOwner) { invalidateAvailability(); setBarberId(e.target.value); } else setBarberName(e.target.value); }}
              className="ui-input"
            >
              {barberOptions.map((barber) => (
                <option key={barber.id} value={remoteAvailability ? barber.id : barber.name}>
                  {barber.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="appointment-service" className="ui-label block mb-1.5">
                Serviço
              </label>
              <select
                id="appointment-service"
                name="serviceName"
                required
                disabled={readOnly}
                value={remoteAvailability ? serviceId : serviceName}
                onChange={(e) => handleServiceChange(e.target.value)}
                className="ui-input"
              >
                {settings.services.map((service) => (
                  <option key={service.id} value={remoteAvailability ? service.id : service.name}>
                    {service.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="appointment-duration" className="ui-label block mb-1.5">
                Min
              </label>
              <input
                id="appointment-duration"
                name="durationMinutes"
                type="number"
                min="1"
                required
                disabled={readOnly}
                readOnly={durationFromService || remoteAvailability}
                value={remoteAvailability ? (temporal ? selectedService?.durationMinutes ?? durationMinutes : durationMinutes) : durationFromService ? selectedService?.durationMinutes ?? 30 : durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="ui-input"
              />
            </div>
          </div>

          <div>
            <label htmlFor="appointment-service-value" className="ui-label block mb-1.5">
              Valor
            </label>
            <input
              id="appointment-service-value"
              name="serviceValue"
              type="number"
              min="0"
              step="0.01"
              required
              disabled={readOnly}
              readOnly={remoteOwner && !initialData}
              value={remoteOwner && !initialData ? selectedService?.price ?? '' : serviceValue}
              onChange={(e) => setServiceValue(e.target.value)}
              className="ui-input"
            />
            {remoteOwner && !initialData && <p className="ui-label mt-1">Valor definido pelo catálogo do serviço.</p>}
          </div>

          <div>
            <label htmlFor="appointment-notes" className="ui-label block mb-1.5">
              Observacoes
            </label>
            <textarea
              id="appointment-notes"
              name="notes"
              disabled={readOnly}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="ui-textarea"
            />
          </div>

          {readOnly ? (
            <button type="button" onClick={onClose} className="ui-button ui-button-secondary w-full">
              Fechar
            </button>
          ) : (
            <button
              type="submit"
              disabled={remoteAvailability && temporal && (!operationalTimezone || !selectedSlot || !currentSlots.includes(selectedSlot))}
              className="ui-button ui-button-primary w-full"
            >
              <Save size={20} />
              Salvar agendamento
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
