import React from 'react';
import { Check } from 'lucide-react';
import { Service } from '../../types';
import { formatCurrency } from '../../utils';
import type { PublicBookingState } from '../../hooks/usePublicBooking';
import { BarberPhoto } from '../BarberPhoto';
import { EmptyState, SectionTitle } from './PublicBookingUi';

/** Etapas 1 (Serviço) e 2 (Profissional) e os selects ocultos equivalentes. */

export const PublicBookingServiceStep: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { bookingStep, services, selectedService, handleServiceChange, selectedCardStyle } = booking;
  return (
    <>
{bookingStep === 0 && (
<div className="space-y-3">
  <SectionTitle step="01" title="Serviço" description="Escolha o serviço. Valor e duração aparecem em cada opção." />
  {services.length === 0 ? (
    <EmptyState message="Nenhum serviço ativo nesta barbearia. O agendamento público será liberado quando houver pelo menos um serviço cadastrado." />
  ) : (
    <div className="grid gap-3">
      {services.map((service: Service) => {
        const selected = selectedService?.id === service.id;
        return (
          <button
            key={service.id}
            type="button"
            aria-pressed={selected}
            aria-label={`${selected ? 'Serviço selecionado' : 'Escolher serviço'}: ${service.name}, ${formatCurrency(service.price)}, ${service.durationMinutes} minutos`}
            onClick={() => handleServiceChange(service.id)}
            className={`min-h-11 rounded-2xl border p-3.5 text-left text-foreground transition-all ${selected ? 'ui-owner-card-solid' : 'ui-owner-card'}`}
            style={selected ? selectedCardStyle : undefined}
          >
            <span className="flex items-start justify-between gap-4">
              <span>
                <span className="block font-bold">{service.name}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{service.durationMinutes} min</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1.5">
                <span className="ui-owner-badge rounded-xl px-3 py-2 text-sm font-bold">
                  {formatCurrency(service.price)}
                </span>
                {selected && (
                  <span className="ui-owner-status-success inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold">
                    <Check size={12} aria-hidden="true" /> Selecionado
                  </span>
                )}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  )}
</div>
)}
    </>
  );
};

export const PublicBookingBarberStep: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { bookingStep, barberOptions, selectedBarber, handleBarberChange, selectedCardStyle } = booking;
  return (
    <>
{bookingStep === 1 && (
<div className="space-y-3">
  <SectionTitle step="02" title="Profissional" description="Escolha quem vai te atender." />
  {barberOptions.length === 0 ? (
    <EmptyState message="Nenhum barbeiro ativo nesta barbearia. Assim que a equipe for configurada, os profissionais aparecerão aqui." />
  ) : (
    <div className="grid gap-3">
      {barberOptions.map((barber) => {
        const selected = selectedBarber?.value === barber.value;
        return (
          <button
            key={barber.value}
            type="button"
            aria-pressed={selected}
            aria-label={`${selected ? 'Barbeiro selecionado' : 'Escolher barbeiro'}: ${barber.name}`}
            onClick={() => handleBarberChange(barber.value)}
            className={`relative flex min-h-11 items-center gap-3.5 rounded-2xl border p-3.5 text-left text-foreground transition-all ${selected ? 'ui-owner-card-solid' : 'ui-owner-card'}`}
            style={selected ? selectedCardStyle : undefined}
          >
            {selected && (
              <span className="ui-owner-status-success absolute right-3 top-3 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold">
                <Check size={12} aria-hidden="true" /> Selecionado
              </span>
            )}
            <BarberPhoto barber={barber} size="booking" />
            <span className="min-w-0 flex-1">
              <span className="block font-bold">{barber.name}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{selected ? 'Profissional escolhido para o atendimento' : 'Toque para escolher'}</span>
            </span>
          </button>
        );
      })}
    </div>
  )}
</div>
)}
    </>
  );
};

export const PublicBookingHiddenSelects: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { selectedBarber, handleBarberChange, barberOptions, selectedService, handleServiceChange, services } = booking;
  return (
    <>
<div className="sr-only">
  <div>
    <label className="ui-label mb-1.5 block">Barbeiro</label>
    <select
  id="public-booking-barber"
  name="barberId"
  required
  value={selectedBarber?.value || ''}
  onChange={(e) => handleBarberChange(e.target.value)}
  className="ui-input w-full"
>
  <option value="" disabled>
    Selecione um barbeiro
  </option>

  {barberOptions.map((barber) => (
    <option key={barber.value} value={barber.value}>
      {barber.name}
    </option>
  ))}
</select>
  </div>
  <div>
    <label className="ui-label mb-1.5 block">Serviço</label>
    <select required
      value={selectedService?.id || ''}
      onChange={(e) => handleServiceChange(e.target.value)}
      className="ui-input w-full">
      {services.map((service: Service) => (
        <option key={service.id} value={service.id}>{service.name} · {formatCurrency(service.price)}</option>
      ))}
    </select>
  </div>
</div>
    </>
  );
};
