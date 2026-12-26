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
  SUBSCRIPTION_PLANS,
  daysRemainingUntil,
  formatPlanPrice,
  getSubscriptionPlan,
  planForBarberCount,
  type PlanCode
} from '../utils/subscription';
import { formatBillingDate } from './SubscriptionNoticeBanner';
import { isPlayStoreAppSession } from '../utils/appRuntime';
import { Badge, Button, InlineNotice, Surface } from './ui';

/**
 * Tela de planos do dono (E3), em linguagem de barbearia.
 * Essencial R$ 49,90 (1–2 barbeiros) e Equipe R$ 79,90 (3–5). O teste
 * grátis de 14 dias nasce na criação da barbearia, sem cartão; assinar
 * durante o teste converte a mesma janela. Assinar/trocar/cancelar chama
 * POST /api/billing/subscription (E2); preço/limite são validados no
 * servidor. CPF/CNPJ é pedido só no ato de assinar, enviado só ao endpoint
 * e apagado da tela em seguida — nunca gravado no cliente. Parceira
 * fundadora usa sem cobrança e não vê fluxo de compra.
 */

export type BillingFeedback = { tone: 'info' | 'success' | 'error'; message: string };

const PLAN_ORDER: PlanCode[] = ['essencial', 'equipe'];
const PLAN_TEAM_LABEL: Record<PlanCode, string> = {
  essencial: 'Para barbearia com 1 ou 2 barbeiros',
  equipe: 'Para barbearia com 3 a 5 barbeiros'
};
const PAYMENT_LABEL: Record<SubscriptionPaymentMethod, string> = {
  pix: 'Pix',
  credit_card: 'Cartão de crédito'
};

export const subscriptionStateSummary = (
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

const CHARGE_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Aguardando pagamento',
  CONFIRMED: 'Pago',
  RECEIVED: 'Pago',
  RECEIVED_IN_CASH: 'Pago',
  OVERDUE: 'Vencida',
  REFUNDED: 'Estornada',
  REFUND_REQUESTED: 'Estorno solicitado',
  REFUND_IN_PROGRESS: 'Estorno em andamento',
  DELETED: 'Excluída'
};

export const chargeStatusLabel = (status: string): string =>
  CHARGE_STATUS_LABEL[status] || 'Em análise';

export const formatChargeDate = (isoDate: string): string => {
  const [year, month, day] = isoDate.split('-');
  return year && month && day ? `${day}/${month}/${year}` : isoDate;
};

export const formatChargeValue = (valueCents: number): string =>
  (valueCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export type OwnerBillingPanelViewProps = {
  state: TenantSubscriptionState | null;
  loading: boolean;
  loadError: boolean;
  activeBarberCount: number;
  selectedPlan: PlanCode;
  paymentMethod: SubscriptionPaymentMethod;
  cpfCnpj: string;
  busyAction: BillingAction | null;
  confirmingCancel: boolean;
  feedback: BillingFeedback | null;
  invoiceUrl: string | null;
  /** Alerta humano quando a cobrança falta configuração no servidor. */
  healthAlert?: string | null;
  /** Histórico de cobranças da própria assinatura (null = não mostrar). */
  charges?: BillingCharge[] | null;
  onSelectPlan: (plan: PlanCode) => void;
  onPaymentMethodChange: (method: SubscriptionPaymentMethod) => void;
  onCpfCnpjChange: (value: string) => void;
  onSubscribe: () => void;
  onChangePlan: () => void;
  onRequestCancel: () => void;
  onConfirmCancel: () => void;
  onDismissCancel: () => void;
  onRetry: () => void;
  now?: Date;
  /** Aplicativo Android: estado e histórico apenas para consulta. */
  hidePurchaseFlow?: boolean;
};

export const OwnerBillingPanelView: React.FC<OwnerBillingPanelViewProps> = (props) => {
  const {
    state, loading, loadError, activeBarberCount, selectedPlan, paymentMethod,
    cpfCnpj, busyAction, confirmingCancel, feedback, invoiceUrl, now
  } = props;
  const effective = state?.effectiveStatus ?? 'unassigned';
  const isFoundingPartner = state?.planCode === 'founding_partner';
  const hasSubscription = Boolean(state && state.effectiveStatus !== 'unassigned'
    && state.effectiveStatus !== 'canceled');
  // Teste nascido no cadastro ainda não tem assinatura no provedor:
  // assinar converte a janela. Com forma de pagamento gravada, já converteu.
  const needsSubscribe = !hasSubscription
    || (effective === 'trial' && !state?.paymentMethod);
  const currentPlan = getSubscriptionPlan(state?.planCode)?.code ?? null;
  const recommended = planForBarberCount(Math.max(1, activeBarberCount));
  const selected = SUBSCRIPTION_PLANS[selectedPlan];
  const selectedTooSmall = activeBarberCount > selected.maxBarbers;
  const busy = busyAction !== null;
  const hidePurchaseFlow = isFoundingPartner || (props.hidePurchaseFlow ?? isPlayStoreAppSession());
  const summary = state ? subscriptionStateSummary(state, now, hidePurchaseFlow) : null;

  return (
    <Surface className="ui-billing-panel p-5" aria-label="Plano da barbearia" aria-busy={loading}>
      <h2 className="text-xl font-bold text-foreground">Plano da barbearia</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {hidePurchaseFlow
          ? 'Situação atual da assinatura da barbearia, apenas para consulta neste aplicativo.'
          : 'Assinatura mensal para manter a agenda, o agendamento online e a equipe funcionando.'}
      </p>

      {props.healthAlert && !hidePurchaseFlow && (
        <InlineNotice className="mt-4">{props.healthAlert}</InlineNotice>
      )}
      {loading && <InlineNotice className="mt-4">Carregando sua assinatura...</InlineNotice>}
      {!loading && loadError && (
        <div className="mt-4">
          <InlineNotice>
            Não foi possível carregar o estado da assinatura agora. A agenda segue funcionando
            normalmente; tente de novo em instantes.
          </InlineNotice>
          <Button type="button" variant="secondary" className="mt-3" onClick={props.onRetry}>
            Tentar novamente
          </Button>
        </div>
      )}
      {!loading && summary && (
        <div className="mt-4">
          <Badge tone={effective === 'active' || effective === 'trial' ? 'success'
            : effective === 'unassigned' ? 'neutral' : 'warning'}>
            {summary.title}
          </Badge>
          <p className="mt-2 text-sm text-muted-foreground">{summary.detail}</p>
        </div>
      )}

      {!hidePurchaseFlow && (
        <>
        <div className="mt-5 grid gap-3 md:grid-cols-2" role="radiogroup" aria-label="Escolha o plano">
          {PLAN_ORDER.map((code) => {
            const plan = SUBSCRIPTION_PLANS[code];
            const tooSmall = activeBarberCount > plan.maxBarbers;
            const isCurrent = hasSubscription && currentPlan === code;
            return (
              <label
                key={code}
                className={`ui-billing-plan block border p-5 ${selectedPlan === code
                  ? 'ui-billing-plan-selected'
                  : 'border-border'} ${tooSmall ? '' : 'cursor-pointer'}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-bold text-foreground">
                    <input
                      type="radio"
                      name="billing-plan"
                      value={code}
                      checked={selectedPlan === code}
                      disabled={tooSmall || busy}
                      onChange={() => props.onSelectPlan(code)}
                    />
                    {plan.name}
                  </span>
                  {isCurrent && <Badge tone="success">Plano atual</Badge>}
                  {!isCurrent && recommended === code && <Badge>Para sua equipe</Badge>}
                </span>
                <span className="ui-billing-price mt-3 block text-foreground">
                  {formatPlanPrice(plan.priceCents)}
                  <span className="text-sm font-normal text-muted-foreground">/mês</span>
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">{PLAN_TEAM_LABEL[code]}</span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  {effective === 'trial' && !state?.paymentMethod
                    ? 'Assine agora e a primeira cobrança só vem no fim do teste.'
                    : 'Sem fidelidade: cancele quando quiser.'}
                </span>
                {tooSmall && (
                  <span className="mt-2 block text-sm font-semibold text-foreground">
                    Sua equipe tem {activeBarberCount} barbeiros ativos — esse plano não comporta.
                  </span>
                )}
              </label>
            );
          })}
        </div>

        <fieldset className="ui-billing-payment mt-6">
          <legend className="text-sm font-bold text-foreground">Como você quer pagar?</legend>
          <div className="mt-2 flex flex-wrap gap-4">
            {(Object.keys(PAYMENT_LABEL) as SubscriptionPaymentMethod[]).map((method) => (
              <label key={method} className="flex items-center gap-2 text-sm text-foreground">
                <input
                  type="radio"
                  name="billing-payment-method"
                  value={method}
                  checked={paymentMethod === method}
                  disabled={busy}
                  onChange={() => props.onPaymentMethodChange(method)}
                />
                {PAYMENT_LABEL[method]}
              </label>
            ))}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {paymentMethod === 'pix'
              ? 'A cobrança chega em Pix para você pagar pelo banco.'
              : 'O cartão é digitado só na página segura do Asaas — nunca aqui no painel.'}
          </p>
        </fieldset>

        {needsSubscribe && (
          <div className="mt-5">
            <label htmlFor="billing-cpf-cnpj" className="text-sm font-bold text-foreground">
              CPF ou CNPJ do responsável
            </label>
            <input
              id="billing-cpf-cnpj"
              className="ui-input mt-2 w-full max-w-sm"
              inputMode="numeric"
              autoComplete="off"
              placeholder="000.000.000-00"
              value={cpfCnpj}
              disabled={busy}
              onChange={(event) => props.onCpfCnpjChange(event.target.value)}
            />
            <p className="mt-2 text-sm text-muted-foreground">
              O Asaas pede esse dado para emitir a cobrança. Ele é enviado só agora, para criar
              sua assinatura, e não fica gravado aqui no painel.
            </p>
          </div>
        )}

        {feedback && (
          <InlineNotice tone={feedback.tone} className="mt-5">{feedback.message}</InlineNotice>
        )}
        {invoiceUrl && (
          <p className="mt-4">
            <a
              href={invoiceUrl}
              target="_blank"
              rel="noreferrer"
              className="ui-button ui-button-secondary inline-flex"
            >
              Abrir fatura para pagar
            </a>
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          {needsSubscribe ? (
            <Button
              type="button"
              loading={busyAction === 'subscribe'}
              disabled={busy || selectedTooSmall}
              onClick={props.onSubscribe}
            >
              {effective === 'trial' && !state?.paymentMethod
                ? `Assinar ${selected.name} — cobrar só no fim do teste`
                : `Assinar ${selected.name}`}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                loading={busyAction === 'change_plan'}
                disabled={busy || selectedTooSmall
                  || (selectedPlan === currentPlan && paymentMethod === state?.paymentMethod)}
                onClick={props.onChangePlan}
              >
                {selectedPlan === currentPlan
                  ? 'Atualizar forma de pagamento'
                  : `Trocar para o plano ${selected.name}`}
              </Button>
              {!confirmingCancel ? (
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={props.onRequestCancel}
                >
                  Cancelar assinatura
                </Button>
              ) : (
                <>
                  <span className="self-center text-sm font-semibold text-foreground">
                    Cancelar mesmo? Novos agendamentos pausam e os dados ficam guardados por 30 dias.
                  </span>
                  <Button
                    type="button"
                    variant="destructive"
                    loading={busyAction === 'cancel'}
                    disabled={busy}
                    onClick={props.onConfirmCancel}
                  >
                    Sim, cancelar
                  </Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={props.onDismissCancel}>
                    Voltar
                  </Button>
                </>
              )}
            </>
          )}
        </div>
        </>
      )}

      {props.charges && props.charges.length === 0 && (
        <div className="mt-8" aria-label="Histórico de cobranças">
          <h3 className="text-base font-bold text-foreground">Histórico de cobranças</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Nenhuma cobrança ainda. {hidePurchaseFlow
              ? 'Quando houver registros, eles aparecem aqui para consulta.'
              : effective === 'trial'
              ? 'Durante o teste grátis de 14 dias nada é cobrado; a primeira fatura aparece aqui depois do teste.'
              : isFoundingPartner
                ? 'Barbearia parceira fundadora: nenhuma fatura é gerada.'
                : effective === 'unassigned'
                  ? 'Quando uma fatura for gerada, ela aparece aqui.'
                : 'Quando uma fatura for gerada, ela aparece aqui com valor, vencimento e link para pagar.'}
          </p>
        </div>
      )}

      {props.charges && props.charges.length > 0 && (
        <div className="mt-8" aria-label="Histórico de cobranças">
          <h3 className="text-base font-bold text-foreground">Histórico de cobranças</h3>
          <ul className="mt-3 divide-y divide-border border border-border">
            {props.charges.map((charge) => (
              <li
                key={charge.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <span className="text-sm text-foreground">
                  <strong>{formatChargeValue(charge.valueCents)}</strong>
                  {' · vencimento '}
                  {formatChargeDate(charge.dueDate)}
                  {charge.billingType
                    ? ` · ${charge.billingType === 'PIX' ? 'Pix' : 'Cartão de crédito'}`
                    : ''}
                  {charge.paymentDate
                    ? ` · pago em ${formatChargeDate(charge.paymentDate)}`
                    : ''}
                </span>
                <span className="flex items-center gap-3">
                  <Badge tone={chargeStatusLabel(charge.status) === 'Pago'
                    ? 'success'
                    : charge.status === 'OVERDUE' ? 'warning' : 'neutral'}>
                    {chargeStatusLabel(charge.status)}
                  </Badge>
                  {charge.invoiceUrl && !hidePurchaseFlow && (
                    <a
                      href={charge.invoiceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-semibold text-foreground underline"
                    >
                      Ver fatura
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Surface>
  );
};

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
  const [selectedPlan, setSelectedPlan] = useState<PlanCode>(
    () => planForBarberCount(Math.max(1, activeBarberCount)) ?? 'equipe'
  );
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
        if (plan) setSelectedPlan(plan.code);
        if (data.paymentMethod) setPaymentMethod(data.paymentMethod);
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
        ...(action === 'cancel' ? {} : { planCode: selectedPlan, paymentMethod }),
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
            ? 'Plano atualizado. O novo valor vale para as próximas cobranças.'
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
      paymentMethod={paymentMethod}
      cpfCnpj={cpfCnpj}
      busyAction={busyAction}
      confirmingCancel={confirmingCancel}
      feedback={feedback}
      invoiceUrl={invoiceUrl}
      healthAlert={billingHealthAlert(health)}
      charges={charges}
      onSelectPlan={setSelectedPlan}
      onPaymentMethodChange={setPaymentMethod}
      onCpfCnpjChange={setCpfCnpj}
      onSubscribe={() => void runAction('subscribe')}
      onChangePlan={() => void runAction('change_plan')}
      onRequestCancel={() => setConfirmingCancel(true)}
      onConfirmCancel={() => void runAction('cancel')}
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

