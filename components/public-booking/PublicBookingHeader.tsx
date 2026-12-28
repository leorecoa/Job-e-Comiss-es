import React from 'react';
import { Check, MapPin, MessageCircle, Star } from 'lucide-react';
import { PUBLIC_BOOKING_WIZARD_STEPS } from '../../utils/publicBookingFlow';
import type { PublicBookingState } from '../../hooks/usePublicBooking';
import { PublicBookingCover } from './PublicBookingUi';

/** Cabeçalho da barbearia e indicador de progresso das 4 etapas. */

export const PublicBookingHeader: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { branding, landingContent, barberOptions, services, contactLinks } = booking;
  return (
    <>
<section className="ui-surface overflow-hidden rounded-md mb-5" aria-label="Sobre a barbearia">
  <PublicBookingCover coverImageUrl={branding.coverImageUrl} shopName={branding.shopName} variant="header" />
  <div className="space-y-4 p-4 sm:p-6">
    {/* Logo sobreposta à capa: a primeira tela abre com a cara da
        barbearia. Sem capa, logo ou inicial seguem no fluxo; sem logo,
        a inicial no sage com a cor da loja sustenta a identidade. */}
    <header className="flex flex-wrap items-start gap-3 sm:flex-nowrap sm:gap-4">
      {branding.logoUrl ? (
        <img src={branding.logoUrl} alt={`Logo da ${branding.shopName}`} className="ui-booking-logo-frame relative z-10 -mt-12 h-16 w-auto max-w-[168px] shrink-0 rounded-md bg-[var(--color-surface)] object-contain p-2 sm:-mt-14 sm:h-20 sm:max-w-[220px]" decoding="async" />
      ) : (
        <span aria-hidden="true" className="ui-booking-shop-initial ui-booking-logo-frame font-display relative z-10 -mt-12 flex h-16 w-16 shrink-0 items-center justify-center rounded-md border text-2xl font-bold sm:-mt-14 sm:h-20 sm:w-20">
          {branding.shopName.trim().charAt(0).toUpperCase() || 'B'}
        </span>
      )}
      <div className="min-w-[10rem] flex-1">
        <p className="ui-booking-accent-text text-xs font-bold uppercase tracking-widest">{landingContent.eyebrow}</p>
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
        <a href={contactLinks.whatsapp} target="_blank" rel="noreferrer" aria-label="Precisa de ajuda? Falar com a barbearia pelo WhatsApp" className="ui-button ui-button-secondary min-h-11">
          <MessageCircle size={16} aria-hidden="true" /> Precisa de ajuda?
        </a>
      )}
      {contactLinks.googleReviews && (
        <a href={contactLinks.googleReviews} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11">
          <Star size={16} aria-hidden="true" /> Ver avaliações no Google
        </a>
      )}
      {contactLinks.instagram && (
        <a href={contactLinks.instagram} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11">
          Instagram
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
<section className="ui-surface sticky top-2 z-30 mb-4 rounded-md p-4 lg:static" aria-label="Progresso do agendamento">
  <p className="sr-only" aria-live="polite">
    Etapa {bookingStep + 1} de 4: {PUBLIC_BOOKING_WIZARD_STEPS[bookingStep]}
  </p>
  <div className="sr-only" role="progressbar" aria-valuemin={1} aria-valuemax={4} aria-valuenow={bookingStep + 1} aria-label={`Etapa ${bookingStep + 1} de 4: ${PUBLIC_BOOKING_WIZARD_STEPS[bookingStep]}`} />
  <ol className="grid grid-cols-4 gap-2 sm:gap-3">
    {PUBLIC_BOOKING_WIZARD_STEPS.map((label, index) => {
      const isCurrent = index === bookingStep;
      const isDone = index < bookingStep;
      const content = (
        <>
          <span aria-hidden="true" className="block h-1 overflow-hidden rounded-full bg-[var(--disabled)]">
            <span
              className="ui-booking-progress-bar block h-full rounded-full"
              style={{ width: isDone || isCurrent ? '100%' : '0%' }}
            />
          </span>
          <span className={`mt-2 hidden items-center gap-1 text-xs font-bold sm:flex ${isCurrent ? 'text-foreground' : 'text-muted-foreground'}`}>
            {isDone && <Check size={13} aria-hidden="true" />}
            {label}
          </span>
          <span aria-hidden="true" className={`mt-2 flex items-center justify-center gap-1 text-xs font-bold sm:hidden ${isCurrent ? 'text-foreground' : 'text-muted-foreground'}`}>
            {isDone ? <Check size={13} /> : index + 1}
          </span>
        </>
      );
      return (
        <li key={label} aria-current={isCurrent ? 'step' : undefined} className="min-w-0">
          {isDone ? (
            <button type="button" onClick={() => goToBookingStep(index)} aria-label={`Voltar para ${label}`} className="min-h-11 w-full rounded-md px-1 py-1 text-left">
              {content}
            </button>
          ) : (
            <span className="block px-1 py-1">{content}</span>
          )}
        </li>
      );
    })}
  </ol>
</section>
    </>
  );
};
