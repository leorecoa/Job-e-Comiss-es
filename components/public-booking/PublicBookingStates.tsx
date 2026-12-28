import React from 'react';
import { CalendarPlus, Check, MessageCircle, RotateCcw, Scissors, Star } from 'lucide-react';
import { shouldUseLocalFallback } from '../../lib/supabase';
import { formatCurrency } from '../../utils';
import {
  getPublicBookingCalendarUrl,
  getPublicBookingShareUrl
} from '../../utils/publicBookingBranding';
import { formatPublicBookingLongDateTimeLabel } from '../../utils/publicBookingFlow';
import type { PublicBookingState } from '../../hooks/usePublicBooking';
import { PublicBookingCover, SummaryRow } from './PublicBookingUi';

/** Telas inteiras do agendamento público: carregando, link indisponível e sucesso. */

export const PublicBookingLoading: React.FC = () => {
  return (
    <div className="ui-public-shell min-h-screen flex items-start justify-center p-4 pt-20 font-sans">
      <div className="ui-surface w-full max-w-md rounded-md p-5 text-center" role="status">
        <div className="mx-auto mb-4 h-9 w-9 animate-pulse rounded-md border border-border bg-[var(--disabled)]" aria-hidden="true" />
        <p className="ui-booking-accent-text mb-2 text-[11px] font-bold uppercase tracking-widest">Reserva pública</p>
        <h1 className="font-display text-xl font-bold mb-2">Carregando barbearia…</h1>
        <p className="ui-owner-help text-sm">Preparando a agenda.</p>
        <div className="mt-5 space-y-2" aria-hidden="true">
          <span className="ui-booking-slot-skeleton block min-h-11 rounded-md" />
          <span className="ui-booking-slot-skeleton block min-h-11 rounded-md" />
          <span className="ui-booking-slot-skeleton block min-h-11 w-2/3 rounded-md" />
        </div>
      </div>
    </div>
  );
};

export const PublicBookingUnavailable: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { barbershopError, contactLinks, shopThemeStyle } = booking;
  // Resgate do link: o botão de falar com a barbearia só aparece quando há
  // um número público já no contexto; sem barbearia resolvida, nenhum
  // contato é inventado — só tentar de novo e conferir o link recebido.
  return (
    <div className="ui-public-shell min-h-screen flex items-center justify-center p-4 font-sans" style={shopThemeStyle}>
      <div className="ui-surface w-full max-w-lg rounded-md p-7 text-center">
        <div className="ui-booking-state-icon mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-md">
          <Scissors size={30} strokeWidth={1.5} aria-hidden="true" />
        </div>
        <p className="ui-booking-accent-text mb-2 text-xs font-bold uppercase tracking-widest">Link indisponível</p>
        <h1 className="font-display text-2xl font-bold mb-3">Este link expirou ou está incompleto</h1>
        <p className="ui-owner-help text-sm">{barbershopError}</p>
        <p className="ui-owner-help mt-2 text-sm">Confira se o link foi copiado inteiro ou peça o link de agendamento direto para a barbearia.</p>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="ui-button ui-button-primary min-h-11 justify-center"
          >
            <RotateCcw size={16} aria-hidden="true" /> Tentar novamente
          </button>
          {contactLinks.whatsapp && (
            <a href={contactLinks.whatsapp} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11 justify-center">
              <MessageCircle size={16} aria-hidden="true" /> Falar com a barbearia
            </a>
          )}
        </div>
      </div>
    </div>
  );
};

export const PublicBookingSuccess: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { createdAppointment, emailConfirmation, contactLinks, branding, barbershop, handleNewBooking, shopThemeStyle } = booking;
  if (!createdAppointment) return null;
  const whatsappLink = contactLinks.whatsapp;
  const whenLabel = formatPublicBookingLongDateTimeLabel(createdAppointment.startAt, shouldUseLocalFallback ? undefined : barbershop?.operationalTimezone);
  const durationMinutes = Math.round((new Date(createdAppointment.endAt).getTime() - new Date(createdAppointment.startAt).getTime()) / 60000);
  const calendarUrl = getPublicBookingCalendarUrl({
    title: `${createdAppointment.serviceType} na ${branding.shopName}`,
    startAt: createdAppointment.startAt,
    endAt: createdAppointment.endAt,
    details: `Profissional: ${createdAppointment.barberName}`,
    location: contactLinks.address
  });
  const shareUrl = getPublicBookingShareUrl(
    `Agendei ${createdAppointment.serviceType} na ${branding.shopName} para ${whenLabel}, com ${createdAppointment.barberName}.`
  );

  const hasPrice = Number.isFinite(createdAppointment.serviceValue) && createdAppointment.serviceValue > 0;
  const hasWhen = !Number.isNaN(new Date(createdAppointment.startAt).getTime());

  return (
    <div className="ui-public-shell min-h-screen flex items-center justify-center p-4 font-sans" style={shopThemeStyle}>
      <div className="ui-surface w-full max-w-lg overflow-hidden rounded-md text-center animate-slide-in">
        {/* Máscara da barbearia no topo da confirmação: capa e logo da
            loja em destaque para o cliente entender que agendou com a
            barbearia. Sem capa/logo, inicial e nome na cor da loja. */}
        <PublicBookingCover coverImageUrl={branding.coverImageUrl} shopName={branding.shopName} variant="success" />
        <div className="p-7 pt-0">
          {branding.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt={`Logo da ${branding.shopName}`}
              className="ui-booking-logo-frame relative z-10 mx-auto -mt-10 h-20 w-auto max-w-[220px] rounded-md bg-[var(--color-surface)] object-contain p-2"
              decoding="async"
            />
          ) : (
            <span aria-hidden="true" className="ui-booking-shop-initial ui-booking-logo-frame font-display relative z-10 mx-auto -mt-10 flex h-20 w-20 items-center justify-center rounded-md border text-3xl font-bold">
              {branding.shopName.trim().charAt(0).toUpperCase() || 'B'}
            </span>
          )}
          <p className="font-display mt-4 text-xl font-bold break-words">{branding.shopName}</p>
          <div className="ui-booking-success-check mx-auto mb-4 mt-5 flex h-14 w-14 items-center justify-center rounded-full">
            <Check size={30} strokeWidth={2.5} aria-hidden="true" />
          </div>
          <p className="ui-booking-accent-text mb-2 text-xs font-bold uppercase tracking-widest">Reserva confirmada</p>
          <h1 className="font-display text-3xl font-bold mb-2">Horário reservado com sucesso.</h1>
          <p className="ui-owner-help text-sm mb-6">A {branding.shopName} já recebeu seu agendamento. O pagamento, quando houver, é combinado diretamente no atendimento.</p>

          <div className="ui-owner-card rounded-md p-4 text-left space-y-2 mb-4">
            <p className="ui-owner-help text-xs font-bold uppercase tracking-widest">Resumo confirmado</p>
            <SummaryRow label="Serviço" value={createdAppointment.serviceType} />
            <SummaryRow label="Profissional" value={createdAppointment.barberName} />
            {hasWhen && <SummaryRow label="Data e hora" value={whenLabel} highlight />}
            {durationMinutes > 0 && <SummaryRow label="Duração" value={`${durationMinutes} min`} />}
            {hasPrice && <SummaryRow label="Preço" value={formatCurrency(createdAppointment.serviceValue)} highlight />}
            <SummaryRow label="Barbearia" value={branding.shopName} />
            <SummaryRow label="Cliente" value={createdAppointment.clientName} />
            {contactLinks.address && <SummaryRow label="Endereço" value={contactLinks.address} />}
          </div>

          {emailConfirmation === 'sent' && (
            <p className="mb-2 text-sm font-semibold text-foreground" role="status">
              Confirmação enviada para o seu e-mail.
            </p>
          )}
          {emailConfirmation === 'failed' && (
            <p className="mb-2 text-sm font-semibold text-foreground" role="status">
              Sua reserva está confirmada, mas não foi possível enviar o e-mail de confirmação.
            </p>
          )}
          <p className="mb-6 text-sm font-semibold text-foreground">Chegue com 5 minutos de antecedência.</p>

          <div className="grid gap-3">
            {calendarUrl && (
              <a href={calendarUrl} target="_blank" rel="noreferrer" className="ui-button ui-button-primary min-h-11 w-full justify-center">
                <CalendarPlus size={18} aria-hidden="true" />
                Adicionar ao calendário
              </a>
            )}
            <a href={shareUrl} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11 w-full justify-center">
              <MessageCircle size={18} aria-hidden="true" />
              Enviar no WhatsApp
            </a>
            {contactLinks.googleReviews && (
              <a href={contactLinks.googleReviews} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11 w-full justify-center">
                <Star size={18} aria-hidden="true" />
                Avaliar no Google
              </a>
            )}
            <button type="button" onClick={handleNewBooking} className="ui-button ui-button-ghost min-h-11 w-full justify-center font-bold underline decoration-border underline-offset-4">
              Fazer outro agendamento
            </button>
          </div>
          {whatsappLink && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
              <a href={whatsappLink} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-xs font-semibold text-muted-foreground hover:text-foreground">
                Falar com a barbearia
              </a>
            </div>
          )}
          <p className="mt-6 border-t border-border pt-4 text-xs text-muted-foreground">
            Agendamento feito pelo Job &amp; Comissões
          </p>
        </div>
      </div>
    </div>
  );
};
