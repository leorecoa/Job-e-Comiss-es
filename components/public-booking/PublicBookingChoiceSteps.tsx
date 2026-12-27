import React from 'react';
import { Check, ChevronRight, Clock, Megaphone, MessageCircle } from 'lucide-react';
import { Service } from '../../types';
import { formatCurrency } from '../../utils';
import type { PublicBookingState } from '../../hooks/usePublicBooking';
import { BarberPhoto } from '../BarberPhoto';
import { EmptyState, SectionTitle } from './PublicBookingUi';

/** Etapas 1 (Serviço) e 2 (Profissional) e os selects ocultos equivalentes. */

// Indicador de seleção compartilhado pelos cards: selo com check no tom
// ajustado da cor da loja sobre o fundo sage quando selecionado; chevron
// discreto quando ainda dá para escolher.
const SelectionIndicator: React.FC<{ selected: boolean }> = ({ selected }) => (
  selected ? (
    <span className="inline-flex items-center gap-1.5 ui-booking-selected-label text-xs font-bold">
      <span className="ui-booking-check-circle inline-flex h-5 w-5 items-center justify-center rounded-full" aria-hidden="true">
        <Check size={12} strokeWidth={3} />
      </span>
      Selecionado
    </span>
  ) : (
    <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
  )
);

export const PublicBookingServiceStep: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { bookingStep, services, selectedService, handleServiceChange, contactLinks } = booking;
  return (
    <>
{bookingStep === 0 && (
<div className="space-y-3">
  <SectionTitle step="01" title="Escolha um serviço" description="Valor e duração aparecem em cada opção." />
  <p className="ui-inline-notice flex items-start gap-2">
    <Megaphone size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
    <span>
      Ao agendar e informar seu e-mail, você recebe a confirmação do horário
      e pode receber avisos de retorno e fidelidade da barbearia.
    </span>
  </p>
  {services.length === 0 ? (
    <EmptyState
      title="Esta barbearia ainda não cadastrou serviços"
      message="O agendamento público será liberado quando houver pelo menos um serviço cadastrado."
      action={contactLinks.whatsapp ? (
        <a href={contactLinks.whatsapp} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11">
          <MessageCircle size={16} aria-hidden="true" /> Falar com a barbearia
        </a>
      ) : undefined}
    />
  ) : (
    <div className="ui-booking-options-scroll grid min-w-0 gap-3 sm:grid-cols-2">
      {services.map((service: Service) => {
        const selected = selectedService?.id === service.id;
        return (
          <button
            key={service.id}
            type="button"
            aria-pressed={selected}
            aria-label={`${selected ? 'Serviço selecionado' : 'Escolher serviço'}: ${service.name}, ${formatCurrency(service.price)}, ${service.durationMinutes} minutos`}
            onClick={() => handleServiceChange(service.id)}
            className={`ui-booking-choice-card min-h-11 rounded-md border p-4 text-left text-foreground ${selected ? 'ui-owner-card-solid is-selected' : 'ui-owner-card'}`}
          >
            <span className="flex items-start justify-between gap-4">
              <span className="min-w-0">
                <span className="font-display block text-xl font-semibold leading-tight">{service.name}</span>
                <span className="mt-1.5 flex items-center gap-1 text-sm tabular-nums text-muted-foreground">
                  <Clock size={14} aria-hidden="true" /> {service.durationMinutes} min
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-2">
                <span className="text-sm font-bold tabular-nums">
                  {formatCurrency(service.price)}
                </span>
                <SelectionIndicator selected={selected} />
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
  const { bookingStep, barberOptions, selectedBarber, handleBarberChange, contactLinks } = booking;
  return (
    <>
{bookingStep === 1 && (
<div className="space-y-3">
  <SectionTitle step="02" title="Escolha quem vai te atender" description="O profissional é obrigatório para ver os horários livres." />
  {barberOptions.length === 0 ? (
    <EmptyState
      title="Esta barbearia ainda não cadastrou profissionais"
      message="Assim que a equipe for configurada, os profissionais aparecerão aqui."
      action={contactLinks.whatsapp ? (
        <a href={contactLinks.whatsapp} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11">
          <MessageCircle size={16} aria-hidden="true" /> Falar com a barbearia
        </a>
      ) : undefined}
    />
  ) : (
    <div className="ui-booking-options-scroll grid min-w-0 gap-3 sm:grid-cols-2">
      {barberOptions.map((barber) => {
        const selected = selectedBarber?.value === barber.value;
        return (
          <button
            key={barber.value}
            type="button"
            aria-pressed={selected}
            aria-label={`${selected ? 'Barbeiro selecionado' : 'Escolher barbeiro'}: ${barber.name}`}
            onClick={() => handleBarberChange(barber.value)}
            className={`ui-booking-choice-card relative flex min-h-11 items-center gap-3.5 rounded-md border p-4 text-left text-foreground ${selected ? 'ui-owner-card-solid is-selected' : 'ui-owner-card'}`}
          >
            <BarberPhoto barber={barber} size="booking" />
            <span className="min-w-0 flex-1">
              <span className="font-display block text-xl font-semibold leading-tight">{barber.name}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{selected ? 'Profissional escolhido para o atendimento' : 'Toque para escolher'}</span>
              <span className="mt-2 block">
                <SelectionIndicator selected={selected} />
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
