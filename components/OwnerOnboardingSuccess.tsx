import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Copy, MessageCircle, Share2 } from 'lucide-react';
import { getBarbershopPublicBookingPath } from '../services/barbershopRepository';
import type { Barbershop } from '../types';
import { AuthLayout, Button, InlineNotice, Surface } from './ui';

/**
 * Tela de sucesso do onboarding: link público com copiar, WhatsApp,
 * compartilhamento nativo e QR code para imprimir. Fica visível até o
 * dono tocar em "Ir pro painel", sem redirect automático.
 */

export const getOnboardingBookingUrl = (slug: string, origin?: string): string => {
  const path = getBarbershopPublicBookingPath(slug);
  const baseOrigin = origin ?? (typeof window !== 'undefined' ? window.location.origin : undefined);
  return baseOrigin ? new URL(path, baseOrigin).href : path;
};

export const getOnboardingWhatsAppShareHref = (barbershopName: string, bookingUrl: string): string => {
  const text = `Olá! Agora você pode agendar seu horário na ${barbershopName} pelo link: ${bookingUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
};

/** QR do link público para imprimir e colar na barbearia. */
export const getOnboardingBookingQrUrl = (bookingUrl: string): string =>
  `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(bookingUrl)}`;

type OwnerBarbershopOnboardingSuccessProps = {
  barbershop: Barbershop;
  bookingUrl: string;
  onComplete?: (barbershop: Barbershop) => void;
};

/**
 * Tela de sucesso que fica: sem redirect automático, para dar tempo de
 * copiar ou mandar o link de agendamento antes de ir pro painel.
 */
export const OwnerBarbershopOnboardingSuccess: React.FC<OwnerBarbershopOnboardingSuccessProps> = ({
  barbershop,
  bookingUrl,
  onComplete
}) => {
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const handleCopyLink = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setCopyFeedback('Não foi possível copiar. Segure o link acima para copiar.');
      return;
    }

    try {
      await navigator.clipboard.writeText(bookingUrl);
      setCopyFeedback('Link copiado.');
    } catch {
      setCopyFeedback('Não foi possível copiar. Segure o link acima para copiar.');
    }
  };

  const handleShareLink = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: barbershop.name,
          text: `Agende seu horário na ${barbershop.name}`,
          url: bookingUrl
        });
        return;
      } catch {
        // Compartilhamento cancelado: cai para copiar o link.
      }
    }
    await handleCopyLink();
  };

  const handleGoToPanel = () => {
    if (onComplete) {
      onComplete(barbershop);
      return;
    }
    window.location.assign('/');
  };

  return (
    <AuthLayout>
      <Surface className="ui-auth-content ui-auth-content-center" role="status" aria-live="polite">
        <CheckCircle2 className="ui-success-mark mx-auto" size={34} aria-hidden="true" />
        <h1 className="ui-state-title mt-4 text-3xl">Barbearia criada</h1>
        <p className="mt-2 text-sm text-[var(--color-muted)]">
          Guarde o link abaixo e compartilhe com seus clientes. Seu teste grátis de 14 dias no plano Essencial já começou; acompanhe o prazo em Gestão, na tela de plano.
        </p>
        <InlineNotice tone="success" className="mt-5 text-left">
          <strong>Seu link de agendamento</strong>
          <code className="mt-1 block break-all">{bookingUrl}</code>
        </InlineNotice>
        <figure className="mt-5">
          <img
            src={getOnboardingBookingQrUrl(bookingUrl)}
            alt={`QR code do link de agendamento da ${barbershop.name}`}
            width={220}
            height={220}
            loading="lazy"
            className="mx-auto rounded-md border border-border bg-white p-2"
          />
          <figcaption className="mt-2 text-xs text-[var(--color-muted)]">
            QR code do seu link: imprima e cole na barbearia para o cliente agendar apontando a câmera.
          </figcaption>
        </figure>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button type="button" variant="secondary" className="min-h-11" onClick={() => void handleCopyLink()}>
            <Copy size={16} aria-hidden="true" />
            Copiar link
          </Button>
          <a
            href={getOnboardingWhatsAppShareHref(barbershop.name, bookingUrl)}
            target="_blank"
            rel="noreferrer"
            className="ui-button ui-button-secondary min-h-11"
          >
            <MessageCircle size={16} aria-hidden="true" />
            Mandar no WhatsApp
          </a>
          <Button type="button" variant="secondary" className="min-h-11" onClick={() => void handleShareLink()}>
            <Share2 size={16} aria-hidden="true" />
            Compartilhar
          </Button>
          <Button type="button" className="min-h-11" onClick={handleGoToPanel}>
            Ir pro painel
            <ArrowRight size={16} aria-hidden="true" />
          </Button>
        </div>
        {copyFeedback && (
          <p className="mt-3 text-sm text-[var(--color-muted)]" role="status">{copyFeedback}</p>
        )}
      </Surface>
    </AuthLayout>
  );
};


