import React, { useEffect, useState } from 'react';
import {
  BillingError,
  billingHealthAlert,
  getBillingHealth,
  getBillingHistory,
  postBillingAction,
  type BillingAction,
  type BillingCharge,
  type BillingHealth
} from '../services/billingRepository';
import {
  getTenantSubscriptionState,
  type SubscriptionPaymentMethod,
  type TenantSubscriptionState
} from '../services/tenantCommercialRepository';
import {
  formatPlanPrice,
  getSubscriptionPlan,
  planForBarberCount,
  type BillingCycle,
  type PlanCode
} from '../utils/subscription';
import { OwnerBillingPanelView, type BillingFeedback } from './OwnerBillingView';

export { subscriptionStateSummary } from './subscriptionSummary';
export {
  OwnerBillingPanelView,
  chargeStatusLabel,
  formatChargeDate,
  formatChargeValue,
  type BillingFeedback,
  type OwnerBillingPanelViewProps
} from './OwnerBillingView';

/**
 * Contêiner da tela de planos do dono: carrega assinatura, histórico e
 * saúde da cobrança e conduz assinar/trocar/cancelar. A apresentação fica
 * em OwnerBillingView, reexportada aqui para compatibilidade.
 */


type PanelProps = {
  active: boolean;
  userId: string;
  barbershopId: string;
  activeBarberCount: number;
  onSubscriptionChange?: () => void;
};

function ActiveOwnerBillingPanel({ activeBarberCount, onSubscriptionChange }: Omit<PanelProps, 'active' | 'userId' | 'barbershopId'>) {
  const [state, setState] = useState<TenantSubscriptionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selectedPlan, setSelectedPlan] = useState<PlanCode>(() => {
    const recommended = planForBarberCount(Math.max(1, activeBarberCount));
    // Rede é contratação por contato: a tela seleciona o maior
    // plano de autosserviço até a frente de planos mostrar o contato.
    return recommended === 'rede' ? 'equipe' : recommended;
  });
  const [selectedCycle, setSelectedCycle] = useState<BillingCycle>('monthly');
  const [paymentMethod, setPaymentMethod] = useState<SubscriptionPaymentMethod>('pix');
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [busyAction, setBusyAction] = useState<BillingAction | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [feedback, setFeedback] = useState<BillingFeedback | null>(null);
  const [invoiceUrl, setInvoiceUrl] = useState<string | null>(null);
  const [health, setHealth] = useState<BillingHealth | null>(null);
  const [charges, setCharges] = useState<BillingCharge[] | null>(null);

  useEffect(() => {
    let current = true;
    getBillingHistory().then((data) => {
      if (current) setCharges(data);
    });
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => {
    let current = true;
    getBillingHealth().then((data) => {
      if (current) setHealth(data);
    });
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    getTenantSubscriptionState().then(
      (data) => {
        if (!current) return;
        setState(data);
        setLoadError(false);
        setLoading(false);
        const plan = getSubscriptionPlan(data.planCode);
        if (plan && plan.selfServe) setSelectedPlan(plan.code);
        if (data.paymentMethod) setPaymentMethod(data.paymentMethod);
        if (data.billingCycle) setSelectedCycle(data.billingCycle);
      },
      () => {
        if (!current) return;
        setLoadError(true);
        setLoading(false);
      }
    );
    return () => { current = false; };
  }, [attempt]);

  const runAction = async (action: BillingAction) => {
    if (action === 'subscribe') {
      const digits = cpfCnpj.replace(/\D/g, '');
      if (digits.length !== 11 && digits.length !== 14) {
        setFeedback({ tone: 'error', message: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para assinar.' });
        return;
      }
    }
    setBusyAction(action);
    setFeedback(null);
    try {
      const result = await postBillingAction({
        action,
        ...(action === 'cancel'
          ? {}
          : { planCode: selectedPlan, billingCycle: selectedCycle, paymentMethod }),
        ...(action === 'subscribe' ? { cpfCnpj } : {})
      });
      setInvoiceUrl(result.invoiceUrl);
      setConfirmingCancel(false);
      setFeedback({
        tone: 'success',
        message: action === 'subscribe'
          ? result.trialEndsAt
            ? 'Assinatura criada! Nenhuma cobrança foi feita agora; a primeira só vem no fim do teste.'
            : 'Assinatura criada! Pague a fatura para liberar os novos agendamentos.'
          : action === 'change_plan'
            ? result.pendingPlanKind === 'upgrade_proration'
              ? `Diferença proporcional${result.prorationAmountCents ? ` de ${formatPlanPrice(result.prorationAmountCents)}` : ''} gerada. Pague a fatura para liberar o plano maior; até lá vale o plano atual.`
              : result.pendingPlanKind === 'upgrade_renewal'
                ? 'Upgrade agendado para a renovação, sem cobrança extra agora: a diferença do tempo restante é menor que R$ 5,00. Até a renovação vale o plano atual; nela, o plano novo passa a valer e a cobrança já vem pelo valor dele.'
                : result.pendingPlanKind === 'downgrade_renewal'
                  ? 'Troca agendada para a renovação. Até lá vale o plano atual, sem crédito pelo tempo restante.'
                  : 'Plano atualizado. O novo valor vale para as próximas cobranças.'
            : action === 'undo_cancel'
              ? 'Cancelamento desfeito. A assinatura segue ativa e a próxima cobrança continua na data prevista.'
              : result.cancelAtPeriodEnd
                ? 'Cancelamento agendado. Você mantém o acesso até o fim do período já pago ou do teste; depois há 3 dias de tolerância e então os novos agendamentos pausam.'
                : 'Assinatura cancelada. Os dados da barbearia ficam guardados por 30 dias.'
      });
      setAttempt((value) => value + 1);
      onSubscriptionChange?.();
    } catch (error) {
      setFeedback({
        tone: error instanceof BillingError && error.code === 'BILLING_UNAVAILABLE' ? 'info' : 'error',
        message: error instanceof Error
          ? error.message
          : 'Não foi possível concluir agora. Tente novamente.'
      });
    } finally {
      // CPF/CNPJ nunca fica na tela depois do envio.
      setCpfCnpj('');
      setBusyAction(null);
    }
  };

  return (
    <OwnerBillingPanelView
      state={state}
      loading={loading}
      loadError={loadError}
      activeBarberCount={activeBarberCount}
      selectedPlan={selectedPlan}
      selectedCycle={selectedCycle}
      founderOfferActive={health?.founderOfferActive === true}
      pricingReady={health ? health.pricingReady : undefined}
      paymentMethod={paymentMethod}
      cpfCnpj={cpfCnpj}
      busyAction={busyAction}
      confirmingCancel={confirmingCancel}
      feedback={feedback}
      invoiceUrl={invoiceUrl}
      healthAlert={billingHealthAlert(health)}
      charges={charges}
      onSelectPlan={setSelectedPlan}
      onSelectCycle={setSelectedCycle}
      onPaymentMethodChange={setPaymentMethod}
      onCpfCnpjChange={setCpfCnpj}
      onSubscribe={() => void runAction('subscribe')}
      onChangePlan={() => void runAction('change_plan')}
      onRequestCancel={() => setConfirmingCancel(true)}
      onConfirmCancel={() => void runAction('cancel')}
      onUndoCancel={() => void runAction('undo_cancel')}
      onDismissCancel={() => setConfirmingCancel(false)}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );
}

export function OwnerBillingPanel({ active, userId, barbershopId, activeBarberCount, onSubscriptionChange }: PanelProps) {
  // Remonta por identidade: nunca mistura assinatura de outra barbearia/sessão.
  if (!active || !userId.trim() || !barbershopId.trim()) return null;
  return (
    <ActiveOwnerBillingPanel
      key={JSON.stringify([userId, barbershopId])}
      activeBarberCount={activeBarberCount}
      onSubscriptionChange={onSubscriptionChange}
    />
  );
}

