import { timingSafeTokenEqual } from './_asaas.js';
import { chargeFromWebhookPayment, recordCharge } from './_charges.js';
import {
  handleProrationWebhook,
  PRORATION_WEBHOOK_EVENTS
} from './_prorationWebhook.js';
import { recordReconciliationPending } from './_reconciliation.js';
import { callBillingRpc, jsonResponse, readJsonBody } from './_shared.js';

/**
 * Webhook do Asaas (etapa E2).
 *
 * Fontes oficiais (docs.asaas.com): o token do webhook chega no header
 * `asaas-access-token` e é validado antes de processar; a entrega é
 * "at least once" e o `id` do evento (formato real `evt_<hash>&<seq>`,
 * com `&` normalizado para `_`) é a chave de idempotência.
 *
 * Segurança:
 * - Fail-closed: sem ASAAS_WEBHOOK_TOKEN no servidor, nada é processado.
 * - Token comparado em tempo constante; payload nunca é logado.
 * - A transição é atômica e idempotente no banco
 *   (billing_apply_webhook_event), localizada pelo asaas_subscription_id
 *   gravado — o corpo do webhook não escolhe o tenant.
 * - Evento sem assinatura correspondente responde 200 para não travar a
 *   fila sequencial do Asaas, mas NÃO é consumido: fica pendente no banco
 *   (migração 046), é reaplicado quando a assinatura é gravada e reprocessa
 *   no reenvio. Cada evento não casado gera alerta estruturado em log
 *   (sem payload, sem token, sem dado pessoal) para reconciliação.
 * - Falha nossa responde 503 para o Asaas tentar de novo.
 * - Valor conferido antes de ativar: em PAYMENT_CONFIRMED/RECEIVED, o
 *   valor bruto da cobrança (originalValue quando há multa/juros, senão
 *   value; nunca o líquido netValue, que já vem sem a taxa do provedor)
 *   precisa alcançar o preço do plano da assinatura. Pagamento abaixo do
 *   preço não ativa: a cobrança é registrada no livro, a pendência de
 *   reconciliação é registrada no banco (migração 063) e o evento
 *   responde 200 sem aplicar a transição. Valor acima (multa/juros de
 *   atraso) ativa normalmente. Payload sem valor também não ativa e
 *   gera pendência registrada. Se a leitura do preço esperado estiver
 *   indisponível, responde 503 para o provedor reenviar, sem ativar
 *   sem conferência e sem piso de outro plano: plano maior nunca
 *   renova pagando o menor durante falha de leitura. O preço vem da
 *   RPC billing_subscription_expected_price (migração 059, com o
 *   downgrade agendado) e, antes dela, da
 *   billing_subscription_plan_price (057).
 * - Evento ativador que chega antes de a assinatura ser gravada fica
 *   pendente com cobrança e valor bruto gravados (migração 073) e a
 *   reaplicação confere o valor contra o preço do plano antes de
 *   ativar: abaixo do preço não ativa e gera pendência; sem valor
 *   gravado também não ativa. Antes da migração, o servidor degrada
 *   para a chamada antiga da RPC, sem sucesso falso de conferência.
 * - Troca de plano e cancelamento agendados (migração 059): com
 *   downgrade agendado, a cobrança da renovação espera o preço do plano
 *   menor (RPC `billing_subscription_expected_price` pelo vencimento);
 *   a cobrança avulsa da diferença proporcional do upgrade, sem
 *   assinatura vinculada, é aplicada pela RPC
 *   `billing_apply_proration_payment` pela identificação da cobrança e
 *   só então o valor da recorrência passa ao plano maior; se atualizar
 *   a recorrência falhar, a pendência é registrada e a resposta é 503
 *   para o provedor reenviar (063). Evento de assinatura excluída não
 *   antecipa cancelamento agendado (banco).
 * - Estorno e chargeback (PAYMENT_REFUNDED, PAYMENT_CHARGEBACK_* e
 *   afins, migração 063): a assinatura volta a inadimplente com
 *   tolerância de 3 dias e a pendência de reconciliação fica
 *   registrada. Estorno de ciclo antigo, com o período vigente já
 *   pago cobrindo, só gera a pendência e não rebaixa quem já pagou a
 *   renovação (migração 073). Habilitar esses eventos no painel do provedor é
 *   configuração da conta; o código trata quando eles chegam.
 * - Falha ao gravar no livro de cobranças gera pendência registrada;
 *   se nem a pendência grava, responde 503 para reenvio (063).
 */

const MAX_BODY_BYTES = 65_536;
const EVENT_ID_PATTERN = /^[A-Za-z0-9_&-]{1,128}$/;
const EVENT_TYPE_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/;
const ASAAS_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Resultados que pedem alerta/reconciliação (evento não casou ou é velho). */
const UNMATCHED_RESULTS = new Set([
  'pending_unknown_subscription',
  'ignored_unknown_subscription',
  'ignored_tenant_mismatch',
  'ignored_stale_event'
]);

type WebhookEvent = {
  id: string;
  event: string;
  payment?: {
    id?: unknown;
    subscription?: unknown;
    externalReference?: unknown;
    dueDate?: unknown;
    value?: unknown;
    originalValue?: unknown;
  };
  subscription?: {
    id?: unknown;
    externalReference?: unknown;
    nextDueDate?: unknown;
  };
};

const asString = (value: unknown, pattern: RegExp): string | null => (
  typeof value === 'string' && pattern.test(value) ? value : null
);

/** Eventos que ativam/renovam a assinatura: só neles o valor é conferido. */
const ACTIVATING_EVENTS = new Set(['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED']);

/**
 * Valor bruto da cobrança em centavos. Com multa/juros o Asaas informa
 * originalValue (valor sem o acréscimo); sem acréscimo, vale o value.
 * O líquido (netValue) nunca é usado: ele já desconta a taxa do provedor.
 */
const paymentGrossCents = (payment: Record<string, unknown>): number | null => {
  const raw = typeof payment.originalValue === 'number' && payment.originalValue > 0
    ? payment.originalValue
    : payment.value;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 1_000_000) {
    return null;
  }
  return Math.round(raw * 100);
};

type ExpectedPrice =
  | { kind: 'found'; planCode: string | null; priceCents: number }
  | { kind: 'not_found' }
  | { kind: 'unavailable' };

/**
 * Preço do plano da assinatura gravada, lido pela RPC
 * billing_subscription_plan_price (migração 057) pelo id do provedor.
 * Assinatura ainda não gravada é 'not_found' (o evento segue para a fila
 * de pendentes da RPC de transição, com o valor gravado para a
 * reaplicação conferir); falha de leitura é 'unavailable' e quem
 * chama responde 503 sem ativar, sem piso de outro plano.
 */
const expectedPriceForSubscription = async (
  asaasSubscriptionId: string,
  dueDate: string | null
): Promise<ExpectedPrice> => {
  // Com downgrade agendado, a renovação espera o preço do plano menor
  // (059); antes da migração a RPC nova não existe e a leitura antiga
  // pelo plano vigente continua valendo.
  let result = await callBillingRpc<{
    plan_code: string | null;
    price_cents: number | null;
  }>('billing_subscription_expected_price', {
    p_asaas_subscription_id: asaasSubscriptionId,
    p_due_date: dueDate
  });
  if (result.errorCode) {
    result = await callBillingRpc<{
      plan_code: string | null;
      price_cents: number | null;
    }>('billing_subscription_plan_price', {
      p_asaas_subscription_id: asaasSubscriptionId
    });
  }
  if (result.errorCode) return { kind: 'unavailable' };
  if (!result.data) return { kind: 'not_found' };
  const priceCents = result.data.price_cents;
  if (typeof priceCents !== 'number' || !Number.isInteger(priceCents) || priceCents <= 0) {
    return { kind: 'unavailable' };
  }
  return {
    kind: 'found',
    planCode: typeof result.data.plan_code === 'string' ? result.data.plan_code : null,
    priceCents
  };
};

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const expectedToken = process.env.ASAAS_WEBHOOK_TOKEN?.trim();
  if (!expectedToken) {
    return jsonResponse({ code: 'BILLING_WEBHOOK_UNAVAILABLE' }, 503);
  }
  const receivedToken = request.headers.get('asaas-access-token') || '';
  if (!timingSafeTokenEqual(receivedToken, expectedToken)) {
    return jsonResponse({ code: 'BILLING_WEBHOOK_UNAUTHORIZED' }, 401);
  }

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (body.ok === false) return body.response;
  const event = body.value as WebhookEvent | null;
  if (!event || typeof event !== 'object' || Array.isArray(event)
    || !asString(event.id, EVENT_ID_PATTERN)
    || !asString(event.event, EVENT_TYPE_PATTERN)) {
    return jsonResponse({ code: 'BILLING_WEBHOOK_INVALID' }, 400);
  }

  const payment = event.payment && typeof event.payment === 'object' ? event.payment : null;
  const subscription = event.subscription && typeof event.subscription === 'object'
    ? event.subscription
    : null;

  const asaasSubscriptionId = asString(payment?.subscription, ASAAS_ID_PATTERN)
    || asString(subscription?.id, ASAAS_ID_PATTERN);
  const externalReference = asString(payment?.externalReference, ASAAS_ID_PATTERN)
    || asString(subscription?.externalReference, ASAAS_ID_PATTERN);
  const dueDate = asString(payment?.dueDate, DATE_PATTERN)
    || asString(subscription?.nextDueDate, DATE_PATTERN);

  // Conferência de valor antes de ativar (ver cabeçalho): pagamento
  // sem valor ou abaixo do preço do plano não aplica a transição;
  // fica no livro de cobranças com pendência de reconciliação
  // registrada no banco (063), não só log.
  const normalizedEventId = event.id.replace(/&/g, '_');
  const paymentId = asString(payment?.id, ASAAS_ID_PATTERN);
  if (ACTIVATING_EVENTS.has(event.event) && asaasSubscriptionId) {
    const receivedCents = payment
      ? paymentGrossCents(payment as Record<string, unknown>)
      : null;
    if (receivedCents === null) {
      console.warn(JSON.stringify({
        code: 'BILLING_WEBHOOK_VALUE_MISSING',
        eventId: event.id,
        eventType: event.event
      }));
      await recordReconciliationPending({
        kind: 'value_missing',
        eventId: normalizedEventId,
        paymentId,
        subscriptionId: asaasSubscriptionId,
        expectedCents: null,
        receivedCents: null
      });
      return jsonResponse(
        { received: true, result: 'ignored_value_missing' },
        200
      );
    }
    const expected = await expectedPriceForSubscription(asaasSubscriptionId, dueDate);
    let expectedCents: number | null = null;
    let expectedPlanCode: string | null = null;
    if (expected.kind === 'found') {
      expectedCents = expected.priceCents;
      expectedPlanCode = expected.planCode;
    } else if (expected.kind === 'unavailable') {
      // Sem como conferir o valor, não ativa nem usa piso de outro
      // plano: 503 para o provedor reenviar quando a leitura voltar.
      console.warn(JSON.stringify({
        code: 'BILLING_WEBHOOK_VALUE_CHECK_UNAVAILABLE',
        eventId: event.id,
        eventType: event.event
      }));
      return jsonResponse({ code: 'BILLING_WEBHOOK_UNAVAILABLE' }, 503);
    }
    if (expectedCents !== null && receivedCents < expectedCents) {
      console.warn(JSON.stringify({
        code: 'BILLING_WEBHOOK_VALUE_MISMATCH',
        eventId: event.id,
        eventType: event.event,
        planCode: expectedPlanCode,
        expectedCents,
        receivedCents
      }));
      await recordReconciliationPending({
        kind: 'value_mismatch',
        eventId: normalizedEventId,
        paymentId,
        subscriptionId: asaasSubscriptionId,
        expectedCents,
        receivedCents
      });
      const mismatchCharge = chargeFromWebhookPayment(
        normalizedEventId,
        payment
      );
      if (mismatchCharge) {
        const recorded = await recordCharge(mismatchCharge);
        if (!recorded) {
          await recordReconciliationPending({
            kind: 'charge_record_failed',
            eventId: normalizedEventId,
            paymentId,
            subscriptionId: asaasSubscriptionId,
            expectedCents,
            receivedCents
          });
        }
      }
      return jsonResponse({ received: true, result: 'ignored_value_mismatch' }, 200);
    }
  }

  // Cobrança avulsa da diferença proporcional do upgrade: sem
  // assinatura vinculada, quem identifica é a cobrança gravada no
  // agendamento (ver _prorationWebhook.ts).
  if (payment && !asaasSubscriptionId && paymentId
    && PRORATION_WEBHOOK_EVENTS.has(event.event)) {
    return handleProrationWebhook({
      eventId: event.id,
      eventType: event.event,
      payment: payment as Record<string, unknown>,
      paymentId,
      amountCents: paymentGrossCents(payment as Record<string, unknown>),
      dueDate
    });
  }

  // Cobrança e valor bruto acompanham o evento (migração 073): se a
  // assinatura ainda não foi gravada, o pendente guarda os dois e a
  // reaplicação confere o valor antes de ativar. Antes da migração a
  // RPC nova não existe e a chamada degrada para a forma antiga, com
  // o comportamento atual, sem sucesso falso de conferência; a RPC é
  // transacional, então repetir na forma antiga após erro não duplica.
  const applyPayload = {
    // Separador do formato real do Asaas normalizado para o alfabeto
    // aceito pela tabela/RPC de eventos (ver cabeçalho do arquivo).
    p_event_id: normalizedEventId,
    p_event_type: event.event,
    p_asaas_subscription_id: asaasSubscriptionId,
    p_external_reference: externalReference,
    p_due_date: dueDate
  };
  type ApplyResult = { result: string; status: string | null; attempts?: number };
  let result = await callBillingRpc<ApplyResult>(
    'billing_apply_webhook_event',
    {
      ...applyPayload,
      p_payment_id: paymentId,
      p_amount_cents: payment
        ? paymentGrossCents(payment as Record<string, unknown>)
        : null
    }
  );
  if (result.errorCode || !result.data) {
    result = await callBillingRpc<ApplyResult>(
      'billing_apply_webhook_event',
      applyPayload
    );
  }
  if (result.errorCode || !result.data) {
    // Falha nossa (banco fora etc.): 503 para o Asaas reenviar depois.
    return jsonResponse({ code: 'BILLING_WEBHOOK_UNAVAILABLE' }, 503);
  }

  if (UNMATCHED_RESULTS.has(result.data.result)) {
    // Alerta de reconciliação (fase 2): só metadados do evento, nunca
    // payload/token/CPF. O evento fica pendente no banco e reprocessa no
    // reenvio ou quando a assinatura for gravada (migração 046); antes dela,
    // o log é o aviso para intervenção manual (docs/billing-asaas.md).
    console.warn(JSON.stringify({
      code: 'BILLING_WEBHOOK_UNMATCHED',
      eventId: event.id,
      eventType: event.event,
      result: result.data.result,
      attempts: result.data.attempts ?? null
    }));
  }

  // Livro de cobranças: grava a cobrança do evento já autenticado e
  // aplicado. Falha aqui gera pendência de reconciliação registrada
  // (063); se nem a pendência grava, responde 503 para o provedor
  // reenviar e a gravação ser repetida, sem perder a cobrança em
  // silêncio. A reconciliação pelo histórico continua preenchendo o
  // livro a partir do provedor.
  const charge = chargeFromWebhookPayment(normalizedEventId, payment);
  if (charge) {
    const recorded = await recordCharge(charge);
    // Assinatura ainda não gravada: o livro não tem tenant para a
    // cobrança e o evento fica pendente para reaplicação/reenvio; a
    // reconciliação pelo histórico completa o livro depois da
    // gravação, sem pendência espúria de falha de gravação.
    if (!recorded && result.data.result !== 'pending_unknown_subscription') {
      const pendingRecorded = await recordReconciliationPending({
        kind: 'charge_record_failed',
        eventId: normalizedEventId,
        paymentId,
        subscriptionId: asaasSubscriptionId,
        expectedCents: null,
        receivedCents: payment
          ? paymentGrossCents(payment as Record<string, unknown>)
          : null
      });
      console.warn(JSON.stringify({
        code: 'BILLING_CHARGE_RECORD_FAILED',
        eventId: event.id,
        eventType: event.event
      }));
      if (!pendingRecorded) {
        return jsonResponse({ code: 'BILLING_WEBHOOK_UNAVAILABLE' }, 503);
      }
    }
  }

  return jsonResponse({ received: true, result: result.data.result }, 200);
}
