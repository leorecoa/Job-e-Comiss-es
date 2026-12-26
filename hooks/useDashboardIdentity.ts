import { useMemo } from 'react';
import { getResolvedDashboardShopName } from '../utils/appBootstrap';
import { isSupabaseConfigured } from '../lib/supabase';
import type { AppSettings, Barbershop, UserProfile } from '../types';

interface UseDashboardIdentityParams {
  authRole: string | undefined;
  ownerBarbershop: Barbershop | null;
  userProfile: UserProfile | null;
  settings: AppSettings;
}

/**
 * Identidade exibida no cabeçalho do painel: rótulo do papel em português
 * (Dono/Barbeiro/Operacional/Local) e nome ativo da barbearia.
 * Extraído do App.tsx sem mudança de comportamento (etapa 13 da quebra
 * gradual).
 */
export const useDashboardIdentity = ({
  authRole,
  ownerBarbershop,
  userProfile,
  settings
}: UseDashboardIdentityParams) => {
  const roleBadgeLabel = useMemo(() => {
    if (authRole === 'owner') return 'Dono';
    if (authRole === 'barber') return 'Barbeiro';
    return isSupabaseConfigured ? 'Operacional' : 'Local';
  }, [authRole]);

  const activeShopName = useMemo(() => (
    getResolvedDashboardShopName({
      ownerBarbershop,
      userProfile,
      settings,
      supabaseConfigured: isSupabaseConfigured
    })
  ), [ownerBarbershop, settings, userProfile]);

  return {
    roleBadgeLabel,
    activeShopName
  };
};
