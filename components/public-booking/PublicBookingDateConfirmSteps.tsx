import React, { useState } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { shouldUseLocalFallback } from '../../lib/supabase';
import { formatBrazilianWhatsApp } from '../../utils/brazilianPhone';
import { getTodayString } from '../../utils/publicBookingBranding';
import { formatPublicBookingLongDateLabel, getPublicBookingNameError } from '../../utils/publicBookingFlow';
import type { PublicBookingState } from '../../hooks/usePublicBooking';
import { SectionTitle, SummaryRow } from './PublicBookingUi';

/** Etapas 3 (Data e hora) e 4 (Confirmação, com nome/WhatsApp mascarado). */

type DisplaySlot = PublicBookingState['displaySlots'][number];

// Agrupa os horários já retornados por período do dia, sem inventar vagas:
// no modo remoto só vêm horários livres; ocupados riscados só no modo local.
const SLOT_PERIODS = [
  { key: 'morning', label: 'Manhã', test: (hour: number) => hour < 12 },
  { key: 'afternoon', label: 'Tarde', test: (hour: number) => hour >= 12 && hour < 18 },
  { key: 'night', label: 'Noite', test: (hour: number) => hour >= 18 }
] as const;

const groupSlotsByPeriod = (slots: DisplaySlot[]) =>
  SLOT_PERIODS
    .map((period) => ({
      ...period,
      slots: slots.filter((slot) => period.test(Number(slot.label.split(':')[0]) || 0))
    }))
    .filter((period) => period.slots.length > 0);

// Fuso operacional em linguagem humana (ex.: GMT-3), sem inventar cidade:
// só aparece quando a barbearia tem operational_timezone configurado.
const getTimezoneLabel = (timeZone?: string | null): string | null => {
  if (!timeZone) return null;
  try {
    const offset = new Intl.DateTimeFormat('pt-BR', { timeZone, timeZoneName: 'shortOffset' })
      .formatToParts(new Date())
      .find((part) => part.type === 'timeZoneName')?.value;
    return offset ? `Horários no fuso da barbearia (${offset}).` : null;
  } catch {
    return null;
  }
};

export const PublicBookingDateTimeStep: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const {
    bookingStep,
    workdayLabel,
    workdayDescription,
    dateStrip,
    date,
    setDate,
    setSelectedSlot,
    subtleAccentStyle,
    barbershop,
    availabilityLoading,
    availabilityError,
    availableSlots,
    displaySlots,
    emptySlotsMessage,
    emptySlotsNextStep,
    nextDateOptions,
    selectedSlot,
    goToBookingStep
  } = booking;
  const timezoneLabel = shouldUseLocalFallback ? null : getTimezoneLabel(barbershop?.operationalTimezone);
  const slotPeriods = groupSlotsByPeriod(displaySlots);
  return (
    <>
{bookingStep === 2 && (
  <>
<div className="space-y-3">
  <SectionTitle step="03" title="Escolha o dia e um horário livre" description="Toque em um dia da faixa ou escolha outra data no calendário." />
  <p className="text-xs text-muted-foreground">{workdayLabel} · {workdayDescription}</p>
  <div className="ui-booking-date-strip-wrap relative min-w-0 max-w-full">
    <div className="ui-booking-date-strip flex max-w-full snap-x snap-mandatory scroll-px-1 gap-2 overflow-x-auto pb-1 pl-1 pr-6" role="group" aria-label="Próximos 14 dias">
      {dateStrip.map((option) => {
        const selected = date === option.date;
        const isToday = option.relativeLabel === 'Hoje';
        const label = option.relativeLabel ? `${option.relativeLabel}, ${option.dayLabel}/${option.monthLabel}` : `${option.weekdayLabel}, ${option.dayLabel} de ${option.monthLabel}`;
        return (
          <button
            key={option.date}
            type="button"
            disabled={option.closed}
            aria-pressed={selected}
            aria-label={`${label}${option.closed ? ', fechado' : option.hoursLabel ? `, das ${option.hoursLabel.replace('–', ' às ')}` : ''}`}
            onClick={() => { setDate(option.date); setSelectedSlot(null); }}
            className={`ui-booking-choice-card relative min-h-11 w-[4.75rem] shrink-0 snap-start rounded-md border px-1 py-2.5 text-center text-foreground disabled:cursor-not-allowed ${selected && !option.closed ? 'ui-owner-card-solid is-selected' : 'ui-owner-card'} ${isToday ? 'is-today' : ''}`}
          >
            {selected && !option.closed && (
              <span className="ui-booking-check-circle absolute right-1 top-1 inline-flex h-4 w-4 items-center justify-center rounded-full" aria-hidden="true">
                <Check size={10} strokeWidth={3.5} />
              </span>
            )}
            <span className="block text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{option.weekdayLabel}</span>
            <span className="font-display block text-xl font-semibold leading-tight tabular-nums">{option.dayLabel}</span>
            <span className="block text-[11px] font-semibold text-muted-foreground">{option.monthLabel}</span>
            <span className={`ui-booking-date-status block whitespace-nowrap text-[11px] font-bold leading-tight ${isToday && !option.closed ? 'is-today' : ''}`}>
              {option.closed ? 'Fechado' : option.relativeLabel || '\u00a0'}
            </span>
          </button>
        );
      })}
    </div>
  </div>
  <div className="ui-owner-card rounded-md p-4" style={subtleAccentStyle}>
    <label className="ui-label mb-1.5 block">Data</label>
    <input type="date" required min={getTodayString(shouldUseLocalFallback ? undefined : barbershop?.operationalTimezone)} value={date} onChange={(e) => { setDate(e.target.value); setSelectedSlot(null); }} className="ui-input w-full" />
  </div>
</div>

<div>
  <label className="ui-label mb-2 block">Horários</label>
  {timezoneLabel && <p className="mb-2 text-xs text-muted-foreground">{timezoneLabel}</p>}
  {availabilityLoading ? (
    <div>
      <p role="status" className="mb-2 text-sm text-muted-foreground">Consultando horários…</p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 12 }, (_, index) => (
          <span key={index} className="ui-booking-slot-skeleton min-h-11 rounded-md" />
        ))}
      </div>
    </div>
  ) : availabilityError ? <p role="alert" className="ui-owner-status-error">{availabilityError}</p> : availableSlots.length === 0 ? (
    <div className="ui-owner-empty space-y-3 text-sm">
      <p>
        {displaySlots.length > 0
          ? 'Agenda cheia nesta data: todos os horários estão ocupados.'
          : !shouldUseLocalFallback
            ? 'Sem horários neste dia. Escolha outra data ou tente outro profissional.'
            : `${emptySlotsMessage} ${emptySlotsNextStep}`}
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
            <button
              type="button"
              onClick={() => goToBookingStep(1)}
              className="ui-button ui-button-secondary min-h-11"
            >
              Trocar profissional
            </button>
          </div>
        </div>
      )}
    </div>
  ) : (
    <div className="ui-booking-options-scroll ui-booking-slots-scroll min-w-0 space-y-4" role="group" aria-label="Horários disponíveis">
      {slotPeriods.map((period) => (
        <div key={period.key}>
          <h3 className="ui-booking-slot-period mb-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">{period.label}</h3>
          <div className="grid min-w-0 grid-cols-3 gap-2 sm:grid-cols-4">
            {period.slots.map(slot => {
              const selected = selectedSlot?.startAt === slot.startAt;
              return (
                <button
                  key={slot.startAt}
                  type="button"
                  disabled={!slot.available}
                  aria-pressed={selected}
                  aria-label={!slot.available ? `Horário ocupado: ${slot.label}` : `${selected ? 'Horário selecionado' : 'Escolher horário'}: ${slot.label}`}
                  onClick={() => setSelectedSlot(slot)}
                  className={`ui-booking-slot-chip inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-2 py-3 text-sm font-bold tabular-nums ${
                    !slot.available
                      ? 'cursor-not-allowed border-border bg-[var(--disabled)] text-muted-foreground line-through'
                      : selected
                        ? 'is-selected'
                        : 'ui-owner-card text-foreground'
                  }`}
                >
                  {selected && slot.available && (
                    <span className="ui-booking-check-circle inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full" aria-hidden="true">
                      <Check size={10} strokeWidth={3.5} />
                    </span>
                  )}
                  {slot.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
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
    clientEmail,
    setClientEmail,
    setClientEmailTouched,
    clientEmailError,
    notes,
    setNotes,
    branding,
    contactLinks,
    bookingSummary,
    date,
    selectedSlot,
    goToBookingStep
  } = booking;
  const [clientNameTouched, setClientNameTouched] = useState(false);
  const clientNameError = clientNameTouched ? getPublicBookingNameError(clientName) : null;
  return (
    <>
{bookingStep === 3 && (
  <>
<div className="space-y-3">
  <SectionTitle step="04" title="Confira sua reserva" description="Confira o resumo e informe nome e WhatsApp." />
  <button
    type="button"
    onClick={() => goToBookingStep(2)}
    className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted-foreground underline decoration-border underline-offset-4 transition-colors duration-[180ms] hover:text-foreground"
  >
    <ArrowLeft size={15} aria-hidden="true" /> Voltar e alterar
  </button>

  <div className="ui-owner-card rounded-md p-4">
    <p className="mb-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">Resumo da reserva</p>
    <div className="grid gap-2 text-sm text-foreground sm:grid-cols-2">
      <SummaryRow label="Serviço" value={bookingSummary.serviceName} />
      <SummaryRow label="Profissional" value={bookingSummary.barberName} />
      <SummaryRow label="Data" value={formatPublicBookingLongDateLabel(date)} />
      <SummaryRow label="Horário" value={bookingSummary.slotLabel} highlight={Boolean(selectedSlot)} />
      <SummaryRow label="Duração" value={bookingSummary.duration} />
      <SummaryRow label="Barbearia" value={branding.shopName} />
      {contactLinks.address && <SummaryRow label="Endereço" value={contactLinks.address} />}
    </div>
    <div className="mt-3 flex items-baseline justify-between gap-4 border-t border-border pt-3">
      <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Preço total</span>
      <span className="ui-booking-accent-text font-display text-2xl font-bold tabular-nums">{bookingSummary.serviceValue}</span>
    </div>
    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
      O pagamento é feito diretamente na barbearia; nada é cobrado agora.
    </p>
  </div>
</div>

<div className="grid gap-4 md:grid-cols-2">
  <div>
    <label htmlFor="public-booking-client-name" className="ui-label mb-1.5 block">Nome completo</label>
    <input
      id="public-booking-client-name"
      required
      autoComplete="name"
      value={clientName}
      onChange={(e) => setClientName(e.target.value)}
      onBlur={() => setClientNameTouched(true)}
      placeholder="Nome de quem vai ser atendido"
      aria-invalid={Boolean(clientNameError)}
      aria-describedby={clientNameError ? 'public-booking-client-name-error' : undefined}
      className="ui-input w-full"
    />
    {clientNameError && (
      <p id="public-booking-client-name-error" role="alert" className="ui-owner-status-error mt-1.5 rounded-md px-3 py-2 text-sm font-semibold">
        {clientNameError}
      </p>
    )}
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
      aria-describedby={clientPhoneError ? 'public-booking-client-phone-error' : 'public-booking-client-phone-hint'}
      className="ui-input w-full"
    />
    {clientPhoneError ? (
      <p id="public-booking-client-phone-error" role="alert" className="ui-owner-status-error mt-1.5 rounded-md px-3 py-2 text-sm font-semibold">
        {clientPhoneError}
      </p>
    ) : (
      <p id="public-booking-client-phone-hint" className="mt-1.5 text-xs text-muted-foreground">
        Usaremos este número só para falar do seu horário.
      </p>
    )}
  </div>
</div>

<div>
  <label htmlFor="public-booking-client-email" className="ui-label mb-1.5 block">E-mail para confirmação (opcional)</label>
  <input
    id="public-booking-client-email"
    type="email"
    inputMode="email"
    autoComplete="email"
    value={clientEmail}
    onChange={(e) => setClientEmail(e.target.value)}
    onBlur={() => setClientEmailTouched(true)}
    placeholder="voce@email.com"
    aria-invalid={Boolean(clientEmailError)}
    aria-describedby={clientEmailError ? 'public-booking-client-email-error' : 'public-booking-client-email-hint'}
    className="ui-input w-full"
  />
  {clientEmailError ? (
    <p id="public-booking-client-email-error" role="alert" className="ui-owner-status-error mt-1.5 rounded-md px-3 py-2 text-sm font-semibold">
      {clientEmailError}
    </p>
  ) : (
    <p id="public-booking-client-email-hint" className="ui-inline-notice mt-2">
      <strong>Comunicação da barbearia:</strong> ao informar seu e-mail, você
      recebe a confirmação deste horário e pode receber avisos de retorno e
      fidelidade da barbearia. Sem spam: é só sobre o seu atendimento.
    </p>
  )}
</div>

<div>
  <label htmlFor="public-booking-notes" className="ui-label mb-1.5 block">Observações (opcional)</label>
  <textarea id="public-booking-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Detalhe alguma preferência para o atendimento" className="ui-textarea w-full" />
</div>
  </>
)}
    </>
  );
};
