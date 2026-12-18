import React from 'react';
import { Check, MapPin, MessageCircle, Phone } from 'lucide-react';
import { PUBLIC_BOOKING_WIZARD_STEPS } from '../../utils/publicBookingFlow';
import type { PublicBookingState } from '../../hooks/usePublicBooking';

/** Cabeçalho da barbearia e indicador de progresso das 4 etapas. */

export const PublicBookingHeader: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { branding, landingContent, barberOptions, services, contactLinks } = booking;
  return (
    <>
<section className="ui-surface overflow-hidden rounded-3xl mb-5" aria-label="Sobre a barbearia">
  {branding.coverImageUrl && (
    <img
      src={branding.coverImageUrl}
      alt={`Capa da ${branding.shopName}`}
      className="h-40 w-full object-cover sm:h-52 md:h-64"
      decoding="async"
      fetchPriority="high"
      loading="eager"
    />
  )}
  <div className="space-y-4 p-4 sm:p-6">
    <header className="flex items-center gap-3">
      {branding.logoUrl && (
        <img src={branding.logoUrl} alt={`Logo da ${branding.shopName}`} className="h-14 w-14 shrink-0 rounded-xl border border-border object-contain" decoding="async" />
      )}
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{landingContent.eyebrow}</p>
        <h1 className="font-display text-2xl font-bold break-words sm:text-3xl">{landingContent.headline}</h1>
      </div>
    </header>
    <p className="text-sm leading-relaxed text-muted-foreground">{landingContent.description}</p>
    <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-foreground">
      <span>{barberOptions.length} {barberOptions.length === 1 ? 'profissional' : 'profissionais'}</span>
      <span>{services.length} {services.length === 1 ? 'serviço' : 'serviços'}</span>
    </div>
    {contactLinks.address && (
      <p className="flex items-start gap-2 text-sm text-foreground">
        <MapPin size={18} className="shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">{contactLinks.address}</span>
      </p>
    )}
    <div className="flex flex-wrap gap-3">
      <a href="#booking-flow" className="ui-button ui-button-primary min-h-11 w-full justify-center sm:w-auto">
        {landingContent.ctaLabel}
      </a>
      {contactLinks.whatsapp && (
        <a href={contactLinks.whatsapp} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11">
          <Phone size={16} aria-hidden="true" /> WhatsApp
        </a>
      )}
      {contactLinks.instagram && (
        <a href={contactLinks.instagram} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11">
          <MessageCircle size={16} aria-hidden="true" /> Instagram
        </a>
      )}
    </div>
  </div>
</section>
    </>
  );
};

export const PublicBookingProgress: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { bookingStep, goToBookingStep } = booking;
  return (
    <>
<section className="ui-surface mb-4 rounded-2xl p-4" aria-label="Progresso do agendamento">
  <ol className="grid grid-cols-4 gap-1 sm:gap-2">
    {PUBLIC_BOOKING_WIZARD_STEPS.map((label, index) => {
      const isCurrent = index === bookingStep;
      const isDone = index < bookingStep;
      const content = (
        <>
          <span className={`mx-auto mb-1 flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${isCurrent ? 'bg-gold-500 text-black' : isDone ? 'ui-owner-status-success' : 'bg-surface-muted text-muted-foreground'}`}>
            {isDone ? <Check size={14} aria-hidden="true" /> : index + 1}
          </span>
          <span className={`block text-[11px] font-bold sm:text-xs ${isCurrent ? 'text-foreground' : 'text-muted-foreground'}`}>{label}</span>
        </>
      );
      return (
        <li key={label} aria-current={isCurrent ? 'step' : undefined} className="min-w-0 text-center">
          {isDone ? (
            <button type="button" onClick={() => goToBookingStep(index)} aria-label={`Voltar para ${label}`} className="min-h-11 w-full rounded-xl px-1 py-1">
              {content}
            </button>
          ) : (
            <span className="block px-1 py-1">{content}</span>
          )}
        </li>
      );
    })}
  </ol>
  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-valuemin={1} aria-valuemax={4} aria-valuenow={bookingStep + 1} aria-label={`Etapa ${bookingStep + 1} de 4: ${PUBLIC_BOOKING_WIZARD_STEPS[bookingStep]}`}>
    <div className="ui-booking-progress-bar h-full rounded-full bg-gold-500" style={{ width: `${((bookingStep + 1) / 4) * 100}%` }} />
  </div>
</section>
    </>
  );
};
