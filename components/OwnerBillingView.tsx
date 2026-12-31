import React from 'react';
import type { BillingAction, BillingCharge } from '../services/billingRepository';
import type {
  SubscriptionPaymentMethod,
  TenantSubscriptionState
} from '../services/tenantCommercialRepository';
import {
  SUBSCRIPTION_PLANS,
  formatPlanPrice,
  getSubscriptionPlan,
  planForBarberCount,
  type PlanCode
} from '../utils/subscription';
import { PAYMENT_LABEL, subscriptionStateSummary } from './subscriptionSummary';
import { isPlayStoreAppSession } from '../utils/appRuntime';
import { Badge, Button, InlineNotice, Surface } from './ui';
import { OwnerBillingCharges } from './OwnerBillingCharges';

export {
  chargeStatusLabel,
  formatChargeDate,
  formatChargeValue
} from './OwnerBillingCharges';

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
  /** Plano interno de validação liberado pelo servidor (071). */
  testPlanAvailable?: boolean;
  onSubscribeTestPlan?: () => void;
  /** Histórico de cobranças da própria assinatura (null = não mostrar). */
  charges?: BillingCharge[] | null;
  onSelectPlan: (plan: PlanCode) => void;
  onPaymentMethodChange: (method: SubscriptionPaymentMethod) => void;
  onCpfCnpjChange: (value: string) => void;
  onSubscribe: () => void;
  onChangePlan: () => void;
  onRequestCancel: () => void;
  onConfirmCancel: () => void;
  onUndoCancel?: () => void;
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
  const cancellationEffective = Boolean(state?.cancelAtPeriodEnd
    && state.cancellationEffectiveAt
    && new Date(state.cancellationEffectiveAt) <= (now ?? new Date()));
  const needsSubscribe = !hasSubscription || cancellationEffective
    || (effective === 'trial' && !state?.paymentMethod && !state?.cancelAtPeriodEnd);
  const currentPlan = getSubscriptionPlan(state?.planCode)?.code ?? null;
  const recommended = planForBarberCount(Math.max(1, activeBarberCount));
  const selected = SUBSCRIPTION_PLANS[selectedPlan];
  const selectedTooSmall = activeBarberCount > selected.maxBarbers;
  const busy = busyAction !== null;
  const showTestPlan = Boolean(props.testPlanAvailable && props.onSubscribeTestPlan)
    && !(props.hidePurchaseFlow ?? isPlayStoreAppSession());
  const hidePurchaseFlow = isFoundingPartner || (props.hidePurchaseFlow ?? isPlayStoreAppSession());
  const summary = state ? subscriptionStateSummary(state, now, hidePurchaseFlow) : null;
  const cancellationScheduled = Boolean(state?.cancelAtPeriodEnd
    && state.cancellationEffectiveAt
    && new Date(state.cancellationEffectiveAt) > (now ?? new Date()));
  const pendingDowngrade = state?.pendingPlanKind === 'downgrade_renewal';
  const pendingUpgrade = state?.pendingPlanKind === 'upgrade_proration';
  const prorationInvoiceUrl = !hidePurchaseFlow && pendingUpgrade
    ? state?.prorationInvoiceUrl ?? null : null;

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
        {(invoiceUrl || prorationInvoiceUrl) && (
          <p className="mt-4">
            <a
              href={invoiceUrl || prorationInvoiceUrl || undefined}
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
                disabled={busy || selectedTooSmall || cancellationScheduled
                  || (selectedPlan === currentPlan
                    && paymentMethod === state?.paymentMethod
                    && !pendingDowngrade && !pendingUpgrade)}
                onClick={props.onChangePlan}
              >
                {pendingDowngrade && selectedPlan === currentPlan
                  ? `Manter plano ${selected.name}`
                  : pendingUpgrade && selectedPlan === state?.pendingPlanCode
                    ? 'Ver fatura da diferença proporcional'
                    : selectedPlan === currentPlan
                      ? 'Atualizar forma de pagamento'
                      : `Trocar para o plano ${selected.name}`}
              </Button>
              {cancellationScheduled && props.onUndoCancel && (
                <Button
                  type="button"
                  variant="secondary"
                  loading={busyAction === 'undo_cancel'}
                  disabled={busy}
                  onClick={props.onUndoCancel}
                >
                  Manter assinatura
                </Button>
              )}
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
                    Cancelar mesmo? Você mantém o acesso até o fim do período já pago ou do teste; depois há 3 dias de tolerância e então novos agendamentos e registros pausam. Os dados ficam guardados por 30 dias após o fim do período.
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

      {showTestPlan && (
        <div className="mt-6 border-t border-border pt-5">
          <p className="text-sm font-bold text-foreground">Validação de cobrança</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Assinatura interna de R$ 5,00 para validar a cobrança real de ponta a ponta.
            Pague a fatura em Pix logo em seguida; depois cancele aqui mesmo.
          </p>
          <div className="mt-4">
            <label htmlFor="billing-test-cpf-cnpj" className="text-sm font-bold text-foreground">
              CPF ou CNPJ do responsável
            </label>
            <input
              id="billing-test-cpf-cnpj"
              className="ui-input mt-2 w-full max-w-sm"
              inputMode="numeric"
              autoComplete="off"
              placeholder="000.000.000-00"
              value={cpfCnpj}
              disabled={busy}
              onChange={(event) => props.onCpfCnpjChange(event.target.value)}
            />
            <p className="mt-2 text-sm text-muted-foreground">
              O Asaas pede esse dado para emitir a cobrança. Ele é enviado só agora e não
              fica gravado aqui no painel.
            </p>
          </div>
          {feedback && (
            <InlineNotice tone={feedback.tone} className="mt-4">{feedback.message}</InlineNotice>
          )}
          {invoiceUrl && (
            <p className="mt-4">
              <a href={invoiceUrl} target="_blank" rel="noreferrer"
                className="ui-button ui-button-secondary inline-flex">
                Abrir fatura para pagar
              </a>
            </p>
          )}
          <Button
            type="button"
            className="mt-4"
            loading={busyAction === 'subscribe'}
            disabled={busy}
            onClick={props.onSubscribeTestPlan}
          >
            Assinar validação de cobrança — R$ 5,00
          </Button>
        </div>
      )}

      <OwnerBillingCharges
        charges={props.charges}
        isFoundingPartner={isFoundingPartner}
        hidePurchaseFlow={hidePurchaseFlow}
        effective={effective}
      />
    </Surface>
  );
};
