import React, { type Dispatch, type SetStateAction } from 'react';
import { formatBrazilianWhatsApp } from '../utils/brazilianPhone';

interface AppointmentClientFieldsProps {
  readOnly: boolean;
  clientName: string;
  setClientName: Dispatch<SetStateAction<string>>;
  clientPhone: string;
  setClientPhone: Dispatch<SetStateAction<string>>;
  setPhoneTouched: Dispatch<SetStateAction<boolean>>;
  phoneTouched: boolean;
  phoneError: string | null;
  remoteAvailability: boolean;
  temporal: boolean;
  dateInput: string;
  onDateChange: (value: string) => void;
  timeInput: string;
  setTimeInput: Dispatch<SetStateAction<string>>;
}

export const AppointmentClientFields: React.FC<AppointmentClientFieldsProps> = ({
  readOnly,
  clientName,
  setClientName,
  clientPhone,
  setClientPhone,
  setPhoneTouched,
  phoneTouched,
  phoneError,
  remoteAvailability,
  temporal,
  dateInput,
  onDateChange,
  timeInput,
  setTimeInput
}) => (
  <>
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
              Telefone WhatsApp *
            </label>
            <input
              id="appointment-client-phone"
              name="clientPhone"
              type="tel"
              required
              disabled={readOnly}
              value={clientPhone}
              onChange={(e) => setClientPhone(formatBrazilianWhatsApp(e.target.value))}
              onBlur={() => setPhoneTouched(true)}
              placeholder="(81) 99999-9999"
              aria-invalid={phoneTouched && Boolean(phoneError)}
              aria-describedby={phoneTouched && phoneError ? 'appointment-client-phone-error' : undefined}
              className="ui-input"
            />
            {phoneTouched && phoneError && (
              <p id="appointment-client-phone-error" role="alert" className="ui-label mt-1">{phoneError}</p>
            )}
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
                onChange={(e) => onDateChange(e.target.value)}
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
  </>
);
