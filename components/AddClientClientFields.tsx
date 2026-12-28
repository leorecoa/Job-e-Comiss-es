import React, { type Dispatch, type SetStateAction } from 'react';
import { AppSettings, ClientType } from '../types';
import {
  UserPlus,
  UserCheck,
  Clock,
  ChevronDown,
  Phone,
  MapPin,
  Calendar,
  ChevronRight
} from 'lucide-react';

interface AddClientClientFieldsProps {
  settings: AppSettings;
  clientType: ClientType;
  setClientType: Dispatch<SetStateAction<ClientType>>;
  time: string;
  setTime: Dispatch<SetStateAction<string>>;
  name: string;
  setName: Dispatch<SetStateAction<string>>;
  showDetails: boolean;
  setShowDetails: Dispatch<SetStateAction<boolean>>;
  phone: string;
  setPhone: Dispatch<SetStateAction<string>>;
  birthDate: string;
  setBirthDate: Dispatch<SetStateAction<string>>;
  address: string;
  setAddress: Dispatch<SetStateAction<string>>;
  barber: string;
  setBarber: Dispatch<SetStateAction<string>>;
}

export const AddClientClientFields: React.FC<AddClientClientFieldsProps> = ({
  settings,
  clientType,
  setClientType,
  time,
  setTime,
  name,
  setName,
  showDetails,
  setShowDetails,
  phone,
  setPhone,
  birthDate,
  setBirthDate,
  address,
  setAddress,
  barber,
  setBarber
}) => (
  <>
          {/* Section 1: Who & When */}
          <div className="grid grid-cols-2 gap-4">
            {/* Client Type Toggle */}
            <div className="ui-owner-card flex rounded-md p-1">
              <button
                type="button"
                onClick={() => setClientType(ClientType.NEW)}
                className={`flex-1 flex flex-col items-center justify-center rounded-md text-xs font-bold uppercase py-2 transition-all gap-1 ${
                  clientType === ClientType.NEW
                    ? 'ui-owner-status-success'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <UserPlus size={14} /> Novo
              </button>

              <button
                type="button"
                onClick={() => setClientType(ClientType.RETURNING)}
                className={`flex-1 flex flex-col items-center justify-center rounded-md text-xs font-bold uppercase py-2 transition-all gap-1 ${
                  clientType === ClientType.RETURNING
                    ? 'ui-owner-badge'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <UserCheck size={14} /> Casa
              </button>
            </div>

            {/* Time Input */}
            <div className="relative">
              <div className="absolute left-3 top-1/2 -translate-y-1/2 text-accent-500 pointer-events-none">
                <Clock size={16} />
              </div>

              <input
                id="client-time"
                name="time"
                type="time"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="ui-input h-full w-full pl-10 pr-3 font-mono text-sm"
              />
            </div>
          </div>

          <div className="space-y-3">
            <input
              id="client-name"
              name="name"
              required
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="ui-input w-full"
              placeholder="Nome do Cliente"
              autoComplete="name"
            />

            {/* Client Details Toggle */}
            <button
              type="button"
              onClick={() => setShowDetails(!showDetails)}
              className="text-xs text-accent-500 font-bold flex items-center gap-1 hover:underline"
            >
              {showDetails ? 'Ocultar detalhes' : 'Adicionar telefone, endereço...'}
              <ChevronRight size={12} className={`transition-transform ${showDetails ? 'rotate-90' : ''}`} />
            </button>

            {/* Expanded Client Details */}
            {showDetails && (
              <div className="ui-owner-card grid grid-cols-2 gap-3 animate-slide-in">
                <div className="col-span-2 relative">
                  <Phone size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    id="client-phone"
                    name="phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="ui-input w-full pl-9 text-xs"
                    placeholder="Telefone / WhatsApp"
                    autoComplete="tel"
                  />
                </div>

                <div className="relative">
                  <Calendar size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    id="client-birth-date"
                    name="birthDate"
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="ui-input w-full pl-9 text-xs"
                    placeholder="Nascimento"
                  />
                </div>

                <div className="col-span-2 relative">
                  <MapPin size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    id="client-address"
                    name="address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="ui-input w-full pl-9 text-xs"
                    placeholder="Endereço"
                    autoComplete="street-address"
                  />
                </div>
              </div>
            )}

            {settings.barbers && settings.barbers.length > 0 ? (
              <div className="relative">
                <select
                  id="client-barber"
                  name="barberName"
                  required
                  value={barber}
                  onChange={(e) => setBarber(e.target.value)}
                  className="ui-input w-full appearance-none"
                >
                  {settings.barbers.map((barberOption) => (
  <option key={barberOption.id} value={barberOption.name}>
    {barberOption.name}
  </option>
))}
                </select>

                <ChevronDown
                  className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                  size={16}
                />
              </div>
            ) : (
              <input
                id="client-barber-fallback"
                name="barberName"
                required
                type="text"
                value={barber}
                onChange={(e) => setBarber(e.target.value)}
                className="ui-input w-full"
                placeholder="Nome do Barbeiro"
              />
            )}
          </div>
  </>
);
