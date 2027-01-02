import React, { useEffect, useMemo, useState } from 'react';
import type { AppSettings, Barbershop } from '../types';
import { getBarbershopBySlug } from '../services/barbershopRepository';
import { shouldUseLocalFallback } from '../lib/supabase';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import {
  getPublicBookingBranding,
  getPublicBookingContactLinks,
  getPublicBookingLandingContent,
  getShopAccentColor,
  getShopThemeStyle,
  isSafeHexColor,
  normalizePublicBarberOptions
} from '../utils/publicBookingBranding';
import {
  getPublicBookingReadiness,
  getPublicBookingScopedSettings
} from '../utils/publicBookingFlow';
import { isValidBarbershopSlug } from '../utils/barbershopOnboardingValidation';
import { usePublicCatalogState } from '../utils/publicCatalogStatus';

interface UsePublicBookingShopParams {
  appSettings: AppSettings;
  barbershopSlug?: string;
}

/**
 * Barbearia do agendamento público: resolução pelo slug, estado de carga
 * do catálogo, configurações no escopo da loja, branding, conteúdo da
 * página, estilos da marca, opções de barbeiro/serviço e prontidão.
 * Extraído de usePublicBooking sem mudança de comportamento.
 */
export const usePublicBookingShop = ({ appSettings, barbershopSlug }: UsePublicBookingShopParams) => {
  const [barbershop, setBarbershop] = useState<Barbershop | null>(null);
  const [loadingBarbershop, setLoadingBarbershop] = useState(false);
  const [barbershopError, setBarbershopError] = useState<string | null>(null);
  const publicCatalogState = usePublicCatalogState();
  const catalogStatus = !shouldUseLocalFallback
    && publicCatalogState.slug === (barbershopSlug?.trim().toLowerCase() ?? null)
    ? publicCatalogState.status : 'idle';
  const settings = useMemo(() => getPublicBookingScopedSettings(appSettings, barbershop), [appSettings, barbershop]);
  const branding = useMemo(
    () => getPublicBookingBranding(barbershop, settings, barbershopSlug),
    [barbershop, settings, barbershopSlug]
  );
  const landingContent = useMemo(
    () => getPublicBookingLandingContent(branding),
    [branding]
  );
  const contactLinks = useMemo(
    () => getPublicBookingContactLinks(branding),
    [branding]
  );
  const primaryColor = isSafeHexColor(branding.primaryColor) ? branding.primaryColor : '#1f4a38';
  const secondaryColor = isSafeHexColor(branding.secondaryColor) ? branding.secondaryColor : '#dce7e0';
  // Botão primário no tom ajustado da cor da loja (contraste AA).
  const shopAccentColor = getShopAccentColor(primaryColor);
  const primaryActionStyle = { backgroundColor: shopAccentColor, color: '#f7f7f5' };
  const shopThemeStyle = getShopThemeStyle(primaryColor, secondaryColor) as React.CSSProperties;
  const selectedCardStyle = { borderColor: shopAccentColor };
  const subtleAccentStyle = { borderColor: shopAccentColor };

  const barberOptions = useMemo(
    () => normalizePublicBarberOptions(settings.barbers || []),
    [settings.barbers]
  );

  const services = settings.services || [];
  const bookingReadiness = useMemo(
    () => getPublicBookingReadiness({
      barbershop,
      barbers: barberOptions,
      services,
      localAvailability: shouldUseLocalFallback
    }),
    [barberOptions, barbershop, services]
  );

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${branding.shopName} | Agendamento`;

    return () => {
      document.title = previousTitle;
    };
  }, [branding.shopName]);

  useEffect(() => {
    let active = true;
    const resolvedBarbershopSlug = barbershopSlug?.trim();

    if (!resolvedBarbershopSlug) {
      setBarbershop(null);
      setBarbershopError('Selecione uma barbearia para agendar.');
      setLoadingBarbershop(false);
      return () => {
        active = false;
      };
    }

    if (!shouldUseLocalFallback && !isValidBarbershopSlug(resolvedBarbershopSlug.toLowerCase())) {
      setBarbershop(null);
      setBarbershopError('Este link de agendamento está incompleto ou inválido. Confira se o link foi copiado inteiro ou peça o link direto para a barbearia.');
      setLoadingBarbershop(false);
      return () => {
        active = false;
      };
    }

    const loadBarbershop = async () => {
      setLoadingBarbershop(true);
      setBarbershopError(null);

      try {
        const resolvedBarbershop = await getBarbershopBySlug(resolvedBarbershopSlug);

        if (!active) return;

        if (!resolvedBarbershop) {
          setBarbershop(null);
          setBarbershopError('Barbearia não encontrada ou indisponível.');
          return;
        }

        setBarbershop(resolvedBarbershop);
        // Link antigo resolve para a mesma barbearia e a barra de
        // endereço passa a mostrar o nome atual, sem recarregar.
        if (resolvedBarbershop.slug
          && resolvedBarbershop.slug !== resolvedBarbershopSlug.trim().toLowerCase()) {
          window.history.replaceState(
            null, '', `/book/${resolvedBarbershop.slug}${window.location.search}${window.location.hash}`
          );
        }
      } catch (error) {
        if (!active) return;
        logOperationalError('public-booking:load-barbershop', error);
        setBarbershop(null);
        setBarbershopError(getOperationalErrorMessage(
          error,
          'Não foi possível carregar esta barbearia. Tente novamente.',
          { networkMessage: 'Não foi possível conectar. Verifique sua internet e tente novamente.' }
        ));
      } finally {
        if (active) setLoadingBarbershop(false);
      }
    };

    loadBarbershop();

    return () => {
      active = false;
    };
  }, [barbershopSlug]);
  return {
    barbershop, loadingBarbershop, barbershopError, catalogStatus,
    branding, landingContent, contactLinks, primaryActionStyle,
    selectedCardStyle, subtleAccentStyle, shopThemeStyle,
    barberOptions, services, bookingReadiness
  };
};
