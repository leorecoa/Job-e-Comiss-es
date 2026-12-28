import React, { type Dispatch, type SetStateAction } from 'react';
import { Save } from 'lucide-react';
import { Appointment, BarberOption, Service } from '../types';
import { type PublicAvailabilitySlot } from '../services/appointmentRepository';

interface AppointmentServiceFieldsProps {
  readOnly: boolean;
  remoteAvailability: boolean;
  remoteBarber: boolean;
  remoteOwner: boolean;
  barberId: string;
  barberName: string;
  onBarberChange: (value: string) => void;
  barberOptions: BarberOption[];
  serviceId: string;
  serviceName: string;
  handleServiceChange: (name: string) => void;
  serviceOptions: Service[];
  durationFromService: boolean;
  temporal: boolean;
  selectedService: Service | undefined;
  durationMinutes: string;
  setDurationMinutes: Dispatch<SetStateAction<string>>;
  initialData?: Appointment | null;
  serviceValue: string;
  setServiceValue: Dispatch<SetStateAction<string>>;
  notes: string;
  setNotes: Dispatch<SetStateAction<string>>;
  onClose: () => void;
  operationalTimezone?: string | null;
  selectedSlot: PublicAvailabilitySlot | null;
  currentSlots: PublicAvailabilitySlot[];
}

export const AppointmentServiceFields: React.FC<AppointmentServiceFieldsProps> = ({
  readOnly,
  remoteAvailability,
  remoteBarber,
  remoteOwner,
  barberId,
  barberName,
  onBarberChange,
  barberOptions,
  serviceId,
  serviceName,
  handleServiceChange,
  serviceOptions,
  durationFromService,
  temporal,
  selectedService,
  durationMinutes,
  setDurationMinutes,
  initialData,
  serviceValue,
  setServiceValue,
  notes,
  setNotes,
  onClose,
  operationalTimezone,
  selectedSlot,
  currentSlots
}) => (
  <>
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
              onChange={(e) => onBarberChange(e.target.value)}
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
                {serviceOptions.map((service) => (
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
              readOnly={remoteOwner}
              value={remoteOwner ? (initialData && selectedService?.id === initialData.serviceId ? serviceValue : selectedService?.price ?? '') : serviceValue}
              onChange={(e) => setServiceValue(e.target.value)}
              className="ui-input"
            />
            {remoteOwner && <p className="ui-label mt-1">Valor definido pelo catálogo do serviço.</p>}
          </div>

          <div>
            <label htmlFor="appointment-notes" className="ui-label block mb-1.5">
              Observações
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
  </>
);
