import React from 'react';
import type { TenantSubscriptionState } from '../services/tenantCommercialRepository';
import {
  SUBSCRIPTION_PLANS,
  formatPlanPrice,
  planPriceCents,
  type BillingCycle,
  type PlanCode
} from '../utils/subscription';
import { Badge, InlineNotice } from './ui';

/**
 * Cartões de planos da tela do dono (082): Essencial, Equipe e Rede
 * (por contato), ciclo mensal/anual e preço de fundador quando a
 * oferta está vigente no servidor. Plano atual e troca agendada
 * mostram o retrato contratado, nunca o preço público novo.
 */

const PLAN_ORDER: PlanCode[] = ['essencial', 'equipe', 'rede'];
const PLAN_TEAM_LABEL: Record<PlanCode, string> = {
  essencial: 'Para barbearia com 1 ou 2 barbeiros',
  equipe: 'Para barbearia com 3 a 5 barbeiros',
  rede: 'Para barbearia com 6 ou mais barbeiros'
};

export type OwnerBillingPlansProps = {
  state: TenantSubscriptionState | null;
  hasSubscription: boolean;
  currentPlan: PlanCode | null;
  recommended: PlanCode;
  activeBarberCount: number;
  selectedPlan: PlanCode;
  selectedCycle: BillingCycle;
  founderOfferActive: boolean;
  pricingReady: boolean;
  busy: boolean;
  effective: string;
  onSelectPlan: (plan: PlanCode) => void;
  onSelectCycle?: (cycle: BillingCycle) => void;
};

export const OwnerBillingPlans: React.FC<OwnerBillingPlansProps> = ({
  state, hasSubscription, currentPlan, recommended, activeBarberCount,
  selectedPlan, selectedCycle, founderOfferActive, pricingReady, busy,
  effective, onSelectPlan, onSelectCycle
}) => {
  const cycleLabel = selectedCycle === 'annual' ? '/ano' : '/mês';
  return (
    <>
{!pricingReady && (
  <InlineNotice className="mt-5">
    A nova tabela de planos ainda não foi ativada nesta barbearia.
    Nada foi cobrado e a agenda segue funcionando normalmente;
    assinar e trocar de plano voltam assim que a ativação terminar.
  </InlineNotice>
)}
<fieldset className="mt-5">
  <legend className="text-sm font-bold text-foreground">Cobrança</legend>
  <div className="mt-2 flex flex-wrap gap-4" role="radiogroup" aria-label="Ciclo de cobrança">
    {([
      ['monthly', 'Mensal'],
      ['annual', 'Anual (10 mensalidades)']
    ] as Array<[BillingCycle, string]>).map(([cycle, label]) => (
      <label key={cycle} className="flex items-center gap-2 text-sm text-foreground">
        <input
          type="radio"
          name="billing-cycle"
          value={cycle}
          checked={selectedCycle === cycle}
          disabled={busy}
          onChange={() => onSelectCycle?.(cycle)}
        />
        {label}
      </label>
    ))}
  </div>
  <p className="mt-2 text-sm text-muted-foreground">
    Trocar só o ciclo vale na renovação, sem cobrança proporcional
    e sem crédito pelo tempo restante.
    {founderOfferActive
      ? ' Preço de fundador vigente: travado no contrato enquanto a assinatura seguir ativa; cancelar perde o preço de fundador.'
      : ''}
  </p>
</fieldset>
<div className="mt-5 grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Escolha o plano">
  {PLAN_ORDER.map((code) => {
    const plan = SUBSCRIPTION_PLANS[code];
    const tooSmall = plan.maxBarbers !== null
      && activeBarberCount > plan.maxBarbers;
    const isCurrent = hasSubscription && currentPlan === code;
    const currentCycle = state?.billingCycle ?? 'monthly';
    const pendingCycle = state?.pendingBillingCycle ?? currentCycle;
    // Plano atual mostra o preço contratado (075/082) no ciclo
    // contratado e o alvo de troca agendada, o retrato do
    // agendamento; plano novo mostra fundador vigente ou o
    // preço normal do ciclo escolhido.
    const convertingTrial = effective === 'trial' && !state?.paymentMethod;
    const founderPrice = founderOfferActive
      && (!isCurrent || convertingTrial)
      && code !== state?.pendingPlanCode;
    const displayPriceCents = isCurrent && !convertingTrial && state?.priceCents
      && selectedCycle === currentCycle
      ? state.priceCents
      : code === state?.pendingPlanCode && state?.pendingPlanPriceCents
        && selectedCycle === pendingCycle
        ? state.pendingPlanPriceCents
        : planPriceCents(plan, selectedCycle, founderPrice);
    const contactOnly = !plan.selfServe;
    return (
      <label
        key={code}
        className={`ui-billing-plan block border p-5 ${selectedPlan === code
          ? 'ui-billing-plan-selected'
          : 'border-border'} ${tooSmall || contactOnly ? '' : 'cursor-pointer'}`}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-bold text-foreground">
            <input
              type="radio"
              name="billing-plan"
              value={code}
              checked={selectedPlan === code}
              disabled={tooSmall || contactOnly || busy}
              onChange={() => onSelectPlan(code)}
            />
            {plan.name}
          </span>
          {isCurrent && <Badge tone="success">Plano atual</Badge>}
          {!isCurrent && recommended === code && <Badge>Para sua equipe</Badge>}
        </span>
        <span className="ui-billing-price mt-3 block text-foreground">
          {formatPlanPrice(displayPriceCents)}
          <span className="text-sm font-normal text-muted-foreground">{cycleLabel}</span>
        </span>
        {founderPrice && plan.founderMonthlyPriceCents !== null && (
          <span className="mt-1 block text-sm font-semibold text-foreground">
            Preço de fundador (normal {formatPlanPrice(planPriceCents(plan, selectedCycle, false))}{cycleLabel})
          </span>
        )}
        {isCurrent && state?.founderLocked && selectedCycle === currentCycle && (
          <span className="mt-1 block text-sm font-semibold text-foreground">
            Preço de fundador travado no seu contrato
          </span>
        )}
        <span className="mt-1 block text-sm text-muted-foreground">{PLAN_TEAM_LABEL[code]}</span>
        <span className="mt-1 block text-sm text-muted-foreground">
          {plan.includesLoyalty
            ? 'Selos de fidelidade, Google Wallet e avaliações do Google incluídos.'
            : 'Sem selos de fidelidade, Google Wallet e avaliações do Google.'}
        </span>
        <span className="mt-1 block text-sm text-muted-foreground">
          {effective === 'trial' && !state?.paymentMethod
            ? 'Assine agora e a primeira cobrança só vem no fim do teste.'
            : 'Sem fidelidade: cancele quando quiser.'}
        </span>
        {contactOnly && (
          <span className="mt-2 block text-sm font-semibold text-foreground">
            Contratação por contato:{' '}
            <a href="mailto:suporte@jobecomissoes.com.br">
              suporte@jobecomissoes.com.br
            </a>
          </span>
        )}
        {tooSmall && (
          <span className="mt-2 block text-sm font-semibold text-foreground">
            Sua equipe tem {activeBarberCount} barbeiros ativos — esse plano não comporta.
          </span>
        )}
      </label>
    );
  })}
</div>
    </>
  );
};
