import React, { type Dispatch, type SetStateAction } from 'react';
import { type PublicAvailabilitySlot } from '../services/appointmentRepository';
import { operationalTime } from '../utils/operationalTime';
import { Appointment } from '../types';

interface AppointmentAvailabilityProps {
  remoteAvailability: boolean;
  temporal: boolean;
  readOnly: boolean;
  operationalTimezone?: string | null;
  initialData?: Appointment | null;
  invalidateAvailability: () => void;
  serviceId: string;
  barberId: string;
  dateInput: string;
  availability: {
    key: string;
    slots: PublicAvailabilitySlot[];
    loading: boolean;
    error: string;
  };
  queryKey: string;
  currentSlots: PublicAvailabilitySlot[];
  selectedSlot: PublicAvailabilitySlot | null;
  setSelectedSlot: Dispatch<SetStateAction<PublicAvailabilitySlot | null>>;
}

export const AppointmentAvailability: React.FC<AppointmentAvailabilityProps> = ({
  remoteAvailability,
  temporal,
  readOnly,
  operationalTimezone,
  initialData,
  invalidateAvailability,
  serviceId,
  barberId,
  dateInput,
  availability,
  queryKey,
  currentSlots,
  selectedSlot,
  setSelectedSlot
}) => (
  <>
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
  </>
);
