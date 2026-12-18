import React from 'react';
import { shouldUseLocalFallback } from '../../lib/supabase';
import { formatBrazilianWhatsApp } from '../../utils/brazilianPhone';
import { getTodayString } from '../../utils/publicBookingBranding';
import type { PublicBookingState } from '../../hooks/usePublicBooking';
import { SectionTitle, SummaryRow } from './PublicBookingUi';

/** Etapas 3 (Data e hora) e 4 (Confirmação, com nome/WhatsApp mascarado). */

export const PublicBookingDateTimeStep: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const {
    bookingStep,
    workdayLabel,
    workdayDescription,
    dateStrip,
    date,
    setDate,
    setSelectedSlot,
    selectedCardStyle,
    subtleAccentStyle,
    barbershop,
    availabilityLoading,
    availabilityError,
    availableSlots,
    displaySlots,
    emptySlotsMessage,
    emptySlotsNextStep,
    nextDateOptions,
    selectedSlot
  } = booking;
  return (
    <>
{bookingStep === 2 && (
  <>
<div className="space-y-3">
  <SectionTitle step="03" title="Data e hora" description="Escolha o dia e um horário livre." />
  <p className="text-xs text-muted-foreground">{workdayLabel} · {workdayDescription}</p>
  <div className="ui-booking-date-strip -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Próximos 14 dias">
    {dateStrip.map((option) => {
      const selected = date === option.date;
      const label = option.relativeLabel ? `${option.relativeLabel}, ${option.dayLabel}/${option.monthLabel}` : `${option.weekdayLabel}, ${option.dayLabel} de ${option.monthLabel}`;
      return (
        <button
          key={option.date}
          type="button"
          disabled={option.closed}
          aria-pressed={selected}
          aria-label={`${label}${option.closed ? ', fechado' : option.hoursLabel ? `, das ${option.hoursLabel.replace('–', ' às ')}` : ''}`}
          onClick={() => { setDate(option.date); setSelectedSlot(null); }}
          style={selected && !option.closed ? selectedCardStyle : undefined}
          className={`min-h-16 w-16 shrink-0 rounded-2xl border px-1 py-2.5 text-center text-foreground transition-all disabled:cursor-not-allowed disabled:opacity-50 ${selected && !option.closed ? 'ui-owner-card-solid' : 'ui-owner-card'}`}
        >
          <span className="block text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{option.relativeLabel || option.weekdayLabel}</span>
          <span className="block text-lg font-black leading-tight">{option.dayLabel}</span>
          <span className="block text-[11px] font-semibold text-muted-foreground">{option.closed ? 'Fechado' : option.monthLabel}</span>
        </button>
      );
    })}
  </div>
  <div className="ui-owner-card rounded-2xl p-4" style={subtleAccentStyle}>
    <label className="ui-label mb-1.5 block">Data</label>
    <input type="date" required min={getTodayString(shouldUseLocalFallback ? undefined : barbershop?.operationalTimezone)} value={date} onChange={(e) => { setDate(e.target.value); setSelectedSlot(null); }} className="ui-input w-full" />
  </div>
</div>

<div>
  <label className="ui-label mb-2 block">Horários</label>
  {availabilityLoading ? <p role="status">Consultando horários...</p> : availabilityError ? <p role="alert" className="ui-owner-status-error">{availabilityError}</p> : availableSlots.length === 0 ? (
    <div className="ui-owner-empty space-y-3 text-sm">
      <p>
        {displaySlots.length > 0
          ? 'Agenda cheia nesta data: todos os horários estão ocupados.'
          : emptySlotsMessage} {emptySlotsNextStep}
      </p>
      {nextDateOptions.length > 0 && (
        <div>
          <p className="mb-2 font-bold text-foreground">Próximas datas</p>
          <div className="flex flex-wrap gap-2">
            {nextDateOptions.map((option) => (
              <button
                key={option.date}
                type="button"
                onClick={() => { setDate(option.date); setSelectedSlot(null); }}
                className="ui-button ui-button-secondary min-h-11"
              >
                {option.relativeLabel || option.weekdayLabel} {option.dayLabel}/{option.monthLabel}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  ) : (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {displaySlots.map(slot => {
        const selected = selectedSlot?.startAt === slot.startAt;
        return (
          <button
            key={slot.startAt}
            type="button"
            disabled={!slot.available}
            aria-pressed={selected}
            aria-label={!slot.available ? `Horário ocupado: ${slot.label}` : `${selected ? 'Horário selecionado' : 'Escolher horário'}: ${slot.label}`}
            onClick={() => setSelectedSlot(slot)}
            style={selected ? selectedCardStyle : undefined}
            className={`min-h-11 rounded-2xl border px-2 py-3 text-sm font-bold transition-all ${
              !slot.available
                ? 'cursor-not-allowed border-border bg-surface-muted text-muted-foreground line-through opacity-60'
                : selected
                  ? 'ui-owner-card-solid text-foreground'
                  : 'ui-owner-card text-foreground hover:border-gold-700'
            }`}
          >
            {slot.label}
          </button>
        );
      })}
    </div>
  )}
</div>
  </>
)}
    </>
  );
};

export const PublicBookingConfirmStep: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const {
    bookingStep,
    clientName,
    setClientName,
    clientPhone,
    setClientPhone,
    setClientPhoneTouched,
    clientPhoneError,
    notes,
    setNotes,
    branding,
    contactLinks,
    bookingSummary,
    bookingDateLabel,
    selectedSlot,
    selectedService,
    isSubmitDisabled
  } = booking;
  return (
    <>
{bookingStep === 3 && (
  <>
<div className="space-y-3">
  <SectionTitle step="04" title="Confirmação" description="Confira o resumo e informe nome e WhatsApp." />
  <div className="grid md:grid-cols-2 gap-4">
  <div>
    <label htmlFor="public-booking-client-name" className="ui-label mb-1.5 block">Seu nome</label>
    <input id="public-booking-client-name" required autoComplete="name" value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Nome de quem vai ser atendido" className="ui-input w-full" />
  </div>
  <div>
    <label htmlFor="public-booking-client-phone" className="ui-label mb-1.5 block">WhatsApp</label>
    <input
      id="public-booking-client-phone"
      type="tel"
      required
      inputMode="tel"
      autoComplete="tel"
      value={clientPhone}
      onChange={(e) => setClientPhone(formatBrazilianWhatsApp(e.target.value))}
      onBlur={() => setClientPhoneTouched(true)}
      placeholder="(81) 99999-9999"
      aria-invalid={Boolean(clientPhoneError)}
      aria-describedby={clientPhoneError ? 'public-booking-client-phone-error' : undefined}
      className="ui-input w-full"
    />
    {clientPhoneError && (
      <p id="public-booking-client-phone-error" role="alert" className="ui-owner-status-error mt-1.5 rounded-xl px-3 py-2 text-sm font-semibold">
        {clientPhoneError}
      </p>
    )}
  </div>
  </div>
</div>

<div>
  <label className="ui-label mb-1.5 block">Observações</label>
  <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Opcional: detalhe alguma preferência para o atendimento" className="ui-textarea w-full" />
</div>

<div className="ui-owner-card rounded-2xl p-4">
  <p className="mb-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">Confira sua reserva</p>
  <div className="grid gap-2 text-sm text-foreground sm:grid-cols-2">
    <SummaryRow label="Barbearia" value={branding.shopName} />
    {contactLinks.address && <SummaryRow label="Endereço" value={contactLinks.address} />}
    <SummaryRow label="Barbeiro" value={bookingSummary.barberName} />
    <SummaryRow label="Serviço" value={bookingSummary.serviceName} />
    <SummaryRow label="Data" value={bookingDateLabel} />
    <SummaryRow label="Horário" value={bookingSummary.slotLabel} highlight={Boolean(selectedSlot)} />
    <SummaryRow label="Duração" value={bookingSummary.duration} />
    <SummaryRow label="Valor" value={bookingSummary.serviceValue} highlight={Boolean(selectedService)} />
    <SummaryRow label="Cliente" value={clientName.trim() || 'Informe seu nome'} />
    <SummaryRow label="Status" value={isSubmitDisabled ? 'Faltam dados' : 'Pronto para reservar'} />
  </div>
  <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
    Revise os dados antes de confirmar. Esta etapa reserva o horário, mas não confirma pagamento online.
  </p>
</div>
  </>
)}
    </>
  );
};
