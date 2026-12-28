import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown } from 'lucide-react';
import { TURNSTILE_SITE_KEY } from '../../hooks/useTurnstile';
import type { PublicBookingState } from '../../hooks/usePublicBooking';
import { SummaryRow } from './PublicBookingUi';

/**
 * Honeypot sempre montado, Turnstile só na confirmação, rodapé fixo com
 * Voltar/Continuar e o único botão de enviar, e o resumo lateral.
 */

export const PublicBookingFooter: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const {
    website,
    setWebsite,
    bookingStep,
    errors,
    turnstileContainerRef,
    stickySummary,
    goToBookingStep,
    canContinueStep,
    primaryActionStyle,
    isSubmitDisabled,
    isSubmitting,
    selectedBarber,
    selectedService,
    selectedSlot,
    bookingSummary,
    selectedDateTimeLabel
  } = booking;
  const [summaryOpen, setSummaryOpen] = useState(false);
  return (
    <>
{/* Campo-armadilha anti-robô: invisível para pessoas, fora da tela e fora da navegação por teclado. */}
<div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', top: 'auto', width: '1px', height: '1px', overflow: 'hidden' }}>
  <label>
    Website
    <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" />
  </label>
</div>

{bookingStep === 3 && TURNSTILE_SITE_KEY && <div ref={turnstileContainerRef} className="flex justify-center" />}
{bookingStep === 3 && !TURNSTILE_SITE_KEY && (
  <p role="alert" className="ui-owner-status-warning rounded-md p-3 text-sm">
    A verificação de segurança do agendamento online não está configurada no momento.
    Fale com a barbearia pelo WhatsApp para marcar seu horário.
  </p>
)}

{/* Rodapé fixo no celular: resumo + Voltar/Continuar por etapa e,
    na confirmação, o único botão de enviar do formulário (sem
    duplicar envio). Honeypot fica sempre montado acima; o
    Turnstile só monta nesta etapa final. No desktop o rodapé
    volta ao fluxo do formulário. */}
<div className="ui-public-booking-footer fixed inset-x-0 bottom-0 z-40 lg:static">
  {bookingStep === 3 && errors.length > 0 && (
    <div role="alert" className="ui-owner-status-error mx-auto mb-2 flex w-full max-w-5xl flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-3 py-2 text-sm font-semibold lg:max-w-none">
      <span className="min-w-0 flex-1">{errors.join(' ')}</span>
      <button type="submit" disabled={isSubmitDisabled} className="min-h-11 shrink-0 font-bold underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-50">
        Tentar novamente
      </button>
    </div>
  )}
  {bookingStep >= 1 && summaryOpen && (
    <div id="public-booking-summary-details" className="mx-auto mb-2 w-full max-w-5xl space-y-2 lg:hidden">
      {selectedService && <SummaryRow label="Serviço" value={bookingSummary.serviceName} />}
      {selectedBarber && <SummaryRow label="Profissional" value={bookingSummary.barberName} />}
      {selectedSlot && <SummaryRow label="Data e hora" value={selectedDateTimeLabel} highlight />}
      {selectedService && <SummaryRow label="Duração" value={bookingSummary.duration} />}
      {selectedService && <SummaryRow label="Preço" value={bookingSummary.serviceValue} />}
    </div>
  )}
  <div className="mx-auto flex w-full max-w-5xl items-center gap-2 sm:gap-3 lg:max-w-none">
    {bookingStep < 3 && (
    <div className="min-w-0 flex-1 lg:hidden" aria-live="polite">
      <p className="truncate text-sm font-bold text-foreground">{stickySummary.title}</p>
      <p className="truncate text-xs text-muted-foreground">{stickySummary.detail}</p>
    </div>
    )}
    {bookingStep >= 1 && bookingStep < 3 && (
      <button
        type="button"
        aria-expanded={summaryOpen}
        aria-controls="public-booking-summary-details"
        aria-label={summaryOpen ? 'Ocultar detalhes da reserva' : 'Ver detalhes da reserva'}
        onClick={() => setSummaryOpen((open) => !open)}
        className="ui-button ui-button-secondary min-h-11 min-w-11 shrink-0 justify-center px-2 lg:hidden"
      >
        <ChevronDown size={18} aria-hidden="true" className={summaryOpen ? 'rotate-180 transition-transform duration-[180ms]' : 'transition-transform duration-[180ms]'} />
      </button>
    )}
    {bookingStep > 0 && (
      <button type="button" onClick={() => goToBookingStep(bookingStep - 1)} className="ui-button ui-button-secondary min-h-11 shrink-0">
        <ArrowLeft size={16} aria-hidden="true" /> Voltar
      </button>
    )}
    {bookingStep < 3 ? (
      <button type="button" disabled={!canContinueStep} onClick={() => goToBookingStep(bookingStep + 1)} style={primaryActionStyle} className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-5 py-3 font-bold disabled:cursor-not-allowed disabled:opacity-50 lg:flex-1 lg:justify-center">
        Continuar <ArrowRight size={16} aria-hidden="true" />
      </button>
    ) : (
      <button type="submit" disabled={isSubmitDisabled} aria-busy={isSubmitting} style={primaryActionStyle} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md px-5 py-3 font-bold transition-opacity duration-[180ms] disabled:cursor-not-allowed disabled:opacity-50">
        {isSubmitting && <span aria-hidden="true" className="ui-booking-spinner" />}
        {isSubmitting ? 'Confirmando…' : 'Confirmar agendamento'}
      </button>
    )}
  </div>
</div>
    </>
  );
};

export const PublicBookingSummaryAside: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { selectedBarber, selectedService, selectedSlot, bookingSummary, selectedDateTimeLabel, contactLinks } = booking;
  return (
    <>
{/* No celular o resumo vive no rodapé fixo (sempre visível, com
    detalhes expansíveis); o cartão lateral é só do desktop, para a
    página não ganhar uma segunda rolagem até o resumo duplicado. */}
<aside aria-label="Resumo da reserva" className="ui-surface hidden min-w-0 rounded-md p-4 lg:sticky lg:top-5 lg:block">
  <h2 className="font-display text-lg font-bold mb-3">Sua reserva</h2>
  {!selectedBarber && !selectedService && !selectedSlot && (
    <p className="text-sm text-muted-foreground">Escolha profissional, serviço e horário para montar sua reserva.</p>
  )}
  <div className="space-y-2">
    {selectedBarber && <SummaryRow label="Profissional" value={bookingSummary.barberName} />}
    {selectedService && <>
      <SummaryRow label="Serviço" value={bookingSummary.serviceName} />
      <SummaryRow label="Valor" value={bookingSummary.serviceValue} />
      <SummaryRow label="Duração" value={bookingSummary.duration} />
    </>}
    {selectedSlot && <SummaryRow label="Horário" value={selectedDateTimeLabel} highlight />}
    {contactLinks.address && <SummaryRow label="Endereço" value={contactLinks.address} />}
  </div>
</aside>
    </>
  );
};
