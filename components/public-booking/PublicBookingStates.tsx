import React from 'react';
import { CalendarPlus, CheckCircle, MessageCircle, RotateCcw, Scissors, Share2 } from 'lucide-react';
import { shouldUseLocalFallback } from '../../lib/supabase';
import { formatCurrency } from '../../utils';
import {
  getPublicBookingCalendarUrl,
  getPublicBookingShareUrl
} from '../../utils/publicBookingBranding';
import { formatPublicBookingDateTimeLabel } from '../../utils/publicBookingFlow';
import type { PublicBookingState } from '../../hooks/usePublicBooking';
import { SummaryRow } from './PublicBookingUi';

/** Telas inteiras do agendamento público: carregando, link indisponível e sucesso. */

export const PublicBookingLoading: React.FC = () => {
  return (
    <div className="ui-public-shell min-h-screen flex items-start justify-center p-4 pt-20 font-sans">
      <div className="ui-surface w-full max-w-md p-5 text-center">
        <div className="mx-auto mb-4 h-9 w-9 animate-pulse rounded-xl border border-gold-400/20 bg-gold-500/10" />
        <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-gold-300">Reserva pública</p>
        <h1 className="font-display text-xl font-bold mb-2">Carregando barbearia...</h1>
        <p className="ui-owner-help text-sm">Preparando a agenda.</p>
      </div>
    </div>
  );
};

export const PublicBookingUnavailable: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { barbershopError } = booking;
  // Resgate do link: sem barbearia resolvida não há canal conhecido nesta
  // tela, então nenhum contato é inventado — só tentar de novo e conferir
  // o link recebido.
  return (
    <div className="ui-public-shell min-h-screen flex items-center justify-center p-4 font-sans">
      <div className="ui-surface w-full max-w-lg rounded-3xl p-7 text-center">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-gold-400/30 bg-gold-500/10 text-gold-700">
          <Scissors size={30} aria-hidden="true" />
        </div>
        <p className="mb-2 text-xs font-bold uppercase tracking-widest text-gold-700">Link indisponível</p>
        <h1 className="font-display text-2xl font-bold mb-3">Este link expirou ou está incompleto</h1>
        <p className="ui-owner-help text-sm">{barbershopError}</p>
        <p className="ui-owner-help mt-2 text-sm">Confira se o link foi copiado inteiro ou peça o link de agendamento direto para a barbearia.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="ui-button ui-button-primary mx-auto mt-6 min-h-11"
        >
          <RotateCcw size={16} aria-hidden="true" /> Tentar novamente
        </button>
      </div>
    </div>
  );
};

export const PublicBookingSuccess: React.FC<{ booking: PublicBookingState }> = ({ booking }) => {
  const { createdAppointment, contactLinks, branding, barbershop, handleNewBooking } = booking;
  if (!createdAppointment) return null;
  const whatsappLink = contactLinks.whatsapp;
  const whenLabel = formatPublicBookingDateTimeLabel(createdAppointment.startAt, shouldUseLocalFallback ? undefined : barbershop?.operationalTimezone);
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

  return (
    <div className="ui-public-shell min-h-screen flex items-center justify-center p-4 font-sans">
      <div className="ui-surface w-full max-w-lg rounded-3xl p-7 text-center animate-slide-in">
        <div className="w-20 h-20 mx-auto rounded-2xl bg-green-500/10 border border-green-400/20 flex items-center justify-center text-green-300 mb-5">
          <CheckCircle size={42} />
        </div>
        <p className="mb-2 text-xs font-bold uppercase tracking-widest text-green-300">Reserva confirmada</p>
        <h1 className="font-display text-2xl font-bold mb-2">Horário reservado com sucesso</h1>
        <p className="ui-owner-help text-sm mb-6">A barbearia já recebeu seu agendamento. O pagamento, quando houver, é combinado diretamente no atendimento.</p>

        <div className="ui-owner-card rounded-2xl p-4 text-left space-y-3 mb-6">
          <p className="ui-owner-help text-xs font-bold uppercase tracking-widest">Resumo confirmado</p>
          <SummaryRow label="Barbearia" value={branding.shopName} />
          <SummaryRow label="Cliente" value={createdAppointment.clientName} />
          <SummaryRow label="Serviço" value={`${createdAppointment.serviceType} · ${formatCurrency(createdAppointment.serviceValue)}`} />
          <SummaryRow label="Barbeiro" value={createdAppointment.barberName} />
          <SummaryRow label="Horário" value={whenLabel} highlight />
          {contactLinks.address && <SummaryRow label="Endereço" value={contactLinks.address} />}
          <p className="ui-owner-status-success inline-flex rounded-full px-3 py-1 text-xs font-bold">Status: solicitado</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {calendarUrl && (
            <a href={calendarUrl} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11 justify-center">
              <CalendarPlus size={18} aria-hidden="true" />
              Adicionar ao calendário
            </a>
          )}
          <a href={shareUrl} target="_blank" rel="noreferrer" className="ui-button ui-button-secondary min-h-11 justify-center">
            <Share2 size={18} aria-hidden="true" />
            Compartilhar no WhatsApp
          </a>
          {whatsappLink && (
            <a href={whatsappLink} target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-green-500/20 bg-green-500/10 py-3 font-bold text-green-700">
              <MessageCircle size={18} aria-hidden="true" />
              Falar com a barbearia
            </a>
          )}
          <button onClick={handleNewBooking} className="min-h-11 rounded-xl bg-gold-500 py-3 font-bold text-black hover:bg-gold-600">
            Nova reserva
          </button>
        </div>
        <a href="/" className="mt-5 inline-block text-xs text-muted-foreground hover:text-foreground">Acesso da equipe</a>
      </div>
    </div>
  );
};
