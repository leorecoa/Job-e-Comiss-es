import React from 'react';
import { usePublicBooking } from '../hooks/usePublicBooking';
import type { PublicBookingPageProps } from '../hooks/usePublicBooking';
import {
  PublicBookingLoading,
  PublicBookingSuccess,
  PublicBookingUnavailable
} from './public-booking/PublicBookingStates';
import {
  PublicBookingHeader,
  PublicBookingProgress
} from './public-booking/PublicBookingHeader';
import {
  PublicBookingBarberStep,
  PublicBookingHiddenSelects,
  PublicBookingServiceStep
} from './public-booking/PublicBookingChoiceSteps';
import {
  PublicBookingConfirmStep,
  PublicBookingDateTimeStep
} from './public-booking/PublicBookingDateConfirmSteps';
import {
  PublicBookingFooter,
  PublicBookingSummaryAside
} from './public-booking/PublicBookingFooter';

/**
 * Página pública de agendamento (/book/:slug), em 4 etapas:
 * Serviço → Profissional → Data e hora → Confirmação.
 *
 * Este arquivo só compõe a tela. O estado e o envio ficam em
 * hooks/usePublicBooking (com o Turnstile em hooks/useTurnstile), as regras
 * puras em utils/publicBookingBranding e utils/publicBookingFlow, e cada
 * etapa/tela em components/public-booking/. Os re-exports abaixo mantêm a
 * API pública que App e testes já importavam daqui, sem mudar contrato,
 * layout, textos, honeypot, Turnstile ou máscara de telefone.
 */
export {
  getPublicBookingBranding,
  getPublicBookingCalendarUrl,
  getPublicBookingContactLinks,
  getPublicBookingLandingContent,
  getPublicBookingShareUrl,
  normalizePublicBarberOptions
} from '../utils/publicBookingBranding';
export type { PublicBarberOption } from '../utils/publicBookingBranding';
export {
  buildPublicBookingInput,
  formatPublicBookingLongDateLabel,
  formatPublicBookingLongDateTimeLabel,
  getPublicBookingDateShortcuts,
  getPublicBookingDateStrip,
  getPublicBookingNameError,
  getPublicBookingPhoneError,
  getPublicBookingReadiness,
  getPublicBookingScopedSettings,
  getPublicBookingSteps,
  getPublicBookingStickySummary,
  getPublicBookingSubmissionErrorMessage,
  getPublicBookingSummary,
  isPublicBookingSubmitDisabled,
  isValidPublicBookingSlotStepMinutes,
  PUBLIC_BOOKING_WIZARD_STEPS
} from '../utils/publicBookingFlow';
export type {
  PublicBookingDateOption,
  PublicBookingDateShortcut,
  PublicBookingReadiness,
  PublicBookingStep,
  PublicBookingStepKey
} from '../utils/publicBookingFlow';

export const PublicBookingPage: React.FC<PublicBookingPageProps> = (props) => {
  const booking = usePublicBooking(props);
  const {
    loadingBarbershop,
    barbershopError,
    catalogStatus,
    retryCatalog,
    contactLinks,
    createdAppointment,
    bookingReadiness,
    barberOptions,
    bookingStep,
    errors,
    handleSubmit,
    shopThemeStyle
  } = booking;

  if (loadingBarbershop) {
    return <PublicBookingLoading />;
  }

  if (barbershopError) {
    return <PublicBookingUnavailable booking={booking} />;
  }

  if (createdAppointment) {
    return <PublicBookingSuccess booking={booking} />;
  }

  return (
    <div className="ui-public-shell ui-public-booking-page min-h-screen p-4 md:p-8 font-sans" style={shopThemeStyle}>
      <div className="mx-auto w-full min-w-0 max-w-5xl">
        <PublicBookingHeader booking={booking} />

        <PublicBookingProgress booking={booking} />

        <main id="booking-flow" className="grid min-w-0 grid-cols-[minmax(0,1fr)] scroll-mt-24 gap-4 items-start lg:grid-cols-[minmax(0,1.18fr)_minmax(0,0.82fr)] lg:scroll-mt-6">

          <form onSubmit={handleSubmit} className="ui-surface min-w-0 rounded-md p-5 md:p-6 space-y-5">
            {catalogStatus === 'error' ? (
              <div className="ui-owner-status-error space-y-2 rounded-md p-3 text-sm" role="alert">
                <p className="font-semibold text-foreground">
                  Não foi possível carregar os serviços e profissionais desta barbearia agora.
                </p>
                <p>Isso não quer dizer que a barbearia esteja sem configuração. Verifique sua internet e tente de novo.</p>
                <button
                  type="button"
                  onClick={retryCatalog}
                  className="ui-button ui-button-primary min-h-11 justify-center"
                >
                  Tentar de novo
                </button>
              </div>
            ) : catalogStatus === 'loading' && barberOptions.length === 0 ? (
              <div className="ui-owner-info rounded-md p-3 text-sm" role="status">
                Carregando serviços e profissionais…
              </div>
            ) : (
              <>
                {!bookingReadiness.ready && (
                  <div className="ui-owner-status-warning space-y-1 rounded-md p-3 text-sm">
                    <p className="font-semibold text-foreground">Antes de agendar, esta barbearia precisa concluir a configuração:</p>
                    {bookingReadiness.issues.map((issue) => <p key={issue}>{issue}</p>)}
                  </div>
                )}

                {barberOptions.length === 0 && (
                  <div className="ui-owner-status-error rounded-md p-3 text-sm">
                    Esta barbearia ainda não tem barbeiros ativos. O dono ou responsável precisa cadastrar ou ativar um barbeiro no painel da barbearia.
                  </div>
                )}
              </>
            )}

            {errors.length > 0 && bookingStep !== 3 && (
              <div className="ui-owner-status-error space-y-1 rounded-md p-3 text-sm">
                {errors.map(error => <p key={error}>{error}</p>)}
              </div>
            )}

            {errors.some((error) => error.includes('pelo WhatsApp')) && contactLinks.whatsapp && (
              <a
                href={contactLinks.whatsapp}
                target="_blank"
                rel="noreferrer"
                className="ui-button ui-button-secondary min-h-11 justify-center"
              >
                Falar com a barbearia pelo WhatsApp
              </a>
            )}

            <PublicBookingServiceStep booking={booking} />

            <PublicBookingBarberStep booking={booking} />

            <PublicBookingHiddenSelects booking={booking} />

            <PublicBookingDateTimeStep booking={booking} />

            <PublicBookingConfirmStep booking={booking} />

            <PublicBookingFooter booking={booking} />
          </form>
          <PublicBookingSummaryAside booking={booking} />
        </main>
      </div>
    </div>
  );
};

// Nome de exibição estável para a pilha de componentes do monitoramento:
// em produção a minificação troca o nome da função e a tela some do alerta.
PublicBookingPage.displayName = 'PublicBookingPage';
