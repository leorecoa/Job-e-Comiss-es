import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getTenantSubscriptionAccess,
  getTenantSubscriptionState,
  type SubscriptionPaymentMethod
} from '../services/tenantCommercialRepository';
import type { EffectiveSubscriptionStatus } from '../utils/subscription';

/**
 * Assinatura da barbearia para banner/bloqueio suave/limite de barbeiros
 * (E3). Dono lê o estado completo; barbeiro lê só o acesso mínimo.
 * Erro de leitura (ex.: migração ainda não aplicada) resulta em `access`
 * nulo: nenhum banner nem bloqueio de interface — quem manda é o servidor,
 * e a tela não quebra.
 */
export type SubscriptionAccess = {
  effectiveStatus: EffectiveSubscriptionStatus;
  canCreateNewAppointments: boolean;
  trialEndsAt: string | null;
  graceUntil: string | null;
  planCode: string | null;
  planName: string | null;
  maxBarbers: number | null;
  paymentMethod: SubscriptionPaymentMethod | null;
  /** Recursos do plano (082); undefined antes da migração. */
  includesLoyalty?: boolean;
  includesWallet?: boolean;
  includesGoogleReviews?: boolean;
};

type Params = {
  enabled: boolean;
  role: 'owner' | 'barber' | null | undefined;
  userId: string | null | undefined;
  barbershopId: string | null | undefined;
};

export const useTenantSubscription = ({ enabled, role, userId, barbershopId }: Params) => {
  const [access, setAccess] = useState<SubscriptionAccess | null>(null);
  const identity = enabled && role && userId && barbershopId
    ? `${role}:${userId}:${barbershopId}`
    : null;
  const identityRef = useRef<string | null>(null);
  identityRef.current = identity;

  const refresh = useCallback(async () => {
    if (!identity) {
      setAccess(null);
      return;
    }
    const currentIdentity = identity;
    try {
      const next: SubscriptionAccess = role === 'owner'
        ? await getTenantSubscriptionState().then((state) => ({
          effectiveStatus: state.effectiveStatus,
          canCreateNewAppointments: state.canCreateNewAppointments,
          trialEndsAt: state.trialEndsAt,
          graceUntil: state.graceUntil,
          planCode: state.planCode,
          planName: state.planName,
          maxBarbers: state.maxBarbers,
          paymentMethod: state.paymentMethod,
          includesLoyalty: state.includesLoyalty,
          includesWallet: state.includesWallet,
          includesGoogleReviews: state.includesGoogleReviews
        }))
        : await getTenantSubscriptionAccess().then((state) => ({
          ...state,
          planCode: null,
          planName: null,
          maxBarbers: null,
          paymentMethod: null
        }));
      if (identityRef.current === currentIdentity) setAccess(next);
    } catch {
      if (identityRef.current === currentIdentity) setAccess(null);
    }
  }, [identity, role]);

  useEffect(() => {
    setAccess(null);
    void refresh();
  }, [refresh]);

  return { subscriptionAccess: access, refreshSubscription: refresh };
};
