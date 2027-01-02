import type {
  SubscriptionPaymentMethod,
  TenantSubscriptionState
} from '../services/tenantCommercialRepository';
import {
  daysRemainingUntil,
  formatPlanPrice,
  getSubscriptionPlan
} from '../utils/subscription';
import { formatBillingDate } from './SubscriptionNoticeBanner';

/**
 * Resumo humano do estado da assinatura para a tela de planos,
 * incluindo troca agendada e cancelamento no fim do período (059).
 */

export const PAYMENT_LABEL: Record<SubscriptionPaymentMethod, string> = {
  pix: 'Pix',
  credit_card: 'Cartão de crédito'
};

const subscriptionStateSummaryBase = (
  state: TenantSubscriptionState,
  now: Date = new Date(),
  hidePurchaseFlow = false
): { title: string; detail: string } => {
  const planName = state.planName || getSubscriptionPlan(state.planCode)?.name || 'Plano';
  const method = state.paymentMethod ? ` · ${PAYMENT_LABEL[state.paymentMethod]}` : '';
  if (state.planCode === 'founding_partner') {
    return {
      title: 'Barbearia parceira fundadora',
      detail: 'Uso gratuito do piloto, sem cobrança e sem limite de barbeiros.'
    };
  }
  switch (state.effectiveStatus) {
    case 'unassigned':
      return {
        title: 'Assinatura em preparação',
        detail: 'A agenda segue funcionando. Se este estado persistir, fale com o suporte.'
      };
    case 'trial': {
      const days = daysRemainingUntil(state.trialEndsAt, now);
      const ends = formatBillingDate(state.trialEndsAt);
      return {
        title: `Teste grátis do plano ${planName} — ${days <= 1 ? 'falta 1 dia' : `faltam ${days} dias`}`,
        detail: hidePurchaseFlow
          ? ends ? `O teste termina em ${ends}.` : 'Período de teste em andamento.'
          : state.paymentMethod
            ? `${ends ? `O teste termina em ${ends}. ` : ''}A primeira cobrança só acontece depois do teste${method}.`
            : `${ends ? `O teste termina em ${ends}. ` : ''}Depois há 3 dias de tolerância e então novos agendamentos pausam. Assine para não pausar; sem assinar, nada é cobrado.`
      };
    }
    case 'active': {
      const renews = formatBillingDate(state.currentPeriodEnd);
      return {
        title: `Plano ${planName} ativo`,
        detail: hidePurchaseFlow
          ? renews ? `Período atual até ${renews}.` : 'Assinatura em dia.'
          : `${renews ? `Próxima cobrança em ${renews}` : 'Assinatura em dia'}${method}.`
      };
    }
    case 'past_due': {
      const grace = formatBillingDate(state.graceUntil);
      return {
        title: `Plano ${planName} — em tolerância de 3 dias`,
        detail: hidePurchaseFlow
          ? `Você está na tolerância de 3 dias${grace ? `, até ${grace}` : ''}. A agenda continua funcionando.`
          : `Você está na tolerância de 3 dias${grace ? `, até ${grace}` : ''}. A agenda continua funcionando; regularize para não pausar os novos agendamentos.`
      };
    }
    case 'blocked':
      return {
        title: `Plano ${planName} — novos agendamentos pausados`,
        detail: hidePurchaseFlow
          ? 'A agenda continua visível para consulta.'
          : 'A agenda continua visível. Assine um plano ou regularize o pagamento para liberar novos agendamentos na hora.'
      };
    case 'canceled':
      return {
        title: 'Assinatura cancelada',
        detail: hidePurchaseFlow
          ? 'Os dados da barbearia ficam guardados por 30 dias.'
          : 'Os dados da barbearia ficam guardados por 30 dias. Assine um plano para voltar a agendar.'
      };
    case 'pending':
      return {
        title: `Plano ${planName} — aguardando pagamento`,
        detail: hidePurchaseFlow
          ? 'Os novos agendamentos são liberados quando a assinatura estiver ativa.'
          : 'Assim que o pagamento for confirmado, os novos agendamentos são liberados.'
      };
    default:
      return { title: 'Assinatura', detail: '' };
  }
};


export const subscriptionStateSummary = (
  state: TenantSubscriptionState,
  now: Date = new Date(),
  hidePurchaseFlow = false
): { title: string; detail: string } => {
  const base = subscriptionStateSummaryBase(state, now, hidePurchaseFlow);
  if (state.planCode === 'founding_partner') return base;
  const cycleDetail = state.billingCycle
    ? ` Cobrança ${state.billingCycle === 'annual' ? 'anual' : 'mensal'}`
      + `${state.priceCents ? ` de ${formatPlanPrice(state.priceCents)}` : ''}`
      + `${state.founderLocked ? ' com preço de fundador travado no contrato' : ''}.`
    : '';
  const pendingCycleDetail = state.pendingBillingCycle
    && state.pendingBillingCycle !== state.billingCycle
    ? ` Na renovação, a cobrança passa a ser ${state.pendingBillingCycle === 'annual' ? 'anual' : 'mensal'}.`
    : '';
  const withCycle = (detail: string) => `${detail}${cycleDetail}${pendingCycleDetail}`;
  if (state.cancelAtPeriodEnd && state.cancellationEffectiveAt
    && new Date(state.cancellationEffectiveAt) > now) {
    const until = formatBillingDate(state.cancellationEffectiveAt);
    return {
      title: base.title,
      detail: withCycle(hidePurchaseFlow
        ? `Cancelamento agendado${until ? ` para ${until}` : ''}. O acesso segue até essa data.`
        : `Cancelamento agendado${until ? ` para ${until}` : ''}: você mantém o acesso até o fim do período já pago ou do teste. Depois há 3 dias de tolerância e então novos agendamentos e registros pausam.`)
    };
  }
  if (state.pendingPlanKind === 'downgrade_renewal' && state.pendingPlanCode) {
    const pendingName = getSubscriptionPlan(state.pendingPlanCode)?.name || state.pendingPlanCode;
    const when = formatBillingDate(state.pendingPlanEffectiveAt ?? null);
    return {
      title: base.title,
      detail: withCycle(hidePurchaseFlow
        ? `Troca para o plano ${pendingName} agendada${when ? ` para ${when}` : ''}. Até lá vale o plano atual.`
        : `Troca para o plano ${pendingName} agendada${when ? ` para a renovação em ${when}` : ' para a renovação'}: até lá vale o plano atual, sem crédito pelo tempo restante.`)
    };
  }
  if (state.pendingPlanKind === 'upgrade_renewal' && state.pendingPlanCode) {
    const pendingName = getSubscriptionPlan(state.pendingPlanCode)?.name || state.pendingPlanCode;
    const when = formatBillingDate(state.pendingPlanEffectiveAt ?? null);
    return {
      title: base.title,
      detail: withCycle(hidePurchaseFlow
        ? `Upgrade para o plano ${pendingName} agendado${when ? ` para ${when}` : ''}. Até lá vale o plano atual.`
        : `Upgrade para o plano ${pendingName} agendado${when ? ` para a renovação em ${when}` : ' para a renovação'}, sem cobrança extra agora: a diferença do tempo restante é menor que R$ 5,00. Até a renovação vale o plano atual; nela, o plano novo passa a valer e a cobrança já vem pelo valor dele.`)
    };
  }
  if (state.pendingPlanKind === 'upgrade_proration' && state.pendingPlanCode) {
    const pendingName = getSubscriptionPlan(state.pendingPlanCode)?.name || state.pendingPlanCode;
    const amount = state.prorationAmountCents
      ? ` de ${formatPlanPrice(state.prorationAmountCents)}` : '';
    return {
      title: base.title,
      detail: withCycle(hidePurchaseFlow
        ? `Troca para o plano ${pendingName} aguardando pagamento da diferença proporcional.`
        : `Troca para o plano ${pendingName} aguardando o pagamento da diferença proporcional${amount} do tempo restante do ciclo. O plano maior libera assim que o pagamento for confirmado.`)
    };
  }
  return { title: base.title, detail: withCycle(base.detail) };
};
