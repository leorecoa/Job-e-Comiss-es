import { timingSafeTokenEqual } from './_asaas.js';
import { chargeFromWebhookPayment, recordCharge } from './_charges.js';
import {
  callBillingRpc,
  getSupabaseServerCredentials,
  jsonResponse,
  readJsonBody
} from './_shared.js';

/**
 * Webhook do Asaas (etapa E2).
 *
 * Fontes oficiais (docs.asaas.com, conferidas na etapa E2):
 * - O token configurado no webhook (authToken, 32–255 caracteres, nunca a
 *   chave de API) é enviado em toda notificação no header
 *   `asaas-access-token`; valide antes de processar.
 *   https://docs.asaas.com/docs/create-new-webhook-via-web-application
 * - Entrega "at least once" (pode repetir): o `id` do evento é a chave de
 *   idempotência. O formato real é `evt_<hash>&<sequência>` (com `&`),
 *   conforme os exemplos oficiais; para persistir na tabela de eventos
 *   (que aceita letras, números, `_` e `-`), o separador é normalizado
 *   para `_` de forma determinística, sem perder a idempotência.
 *   https://docs.asaas.com/docs/about-webhooks
 * - Eventos de cobrança: PAYMENT_CONFIRMED (pago, saldo ainda não liberado),
 *   PAYMENT_RECEIVED (valor na conta), PAYMENT_OVERDUE, PAYMENT_DELETED.
 *   https://docs.asaas.com/docs/payment-events
 * - Eventos de assinatura: SUBSCRIPTION_CREATED/UPDATED/INACTIVATED/DELETED.
 *   https://docs.asaas.com/docs/subscription-events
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
 *   preço não ativa: a cobrança é registrada no livro, um alerta
 *   estruturado é emitido e o evento responde 200 sem aplicar a
 *   transição, para reconciliação manual. Valor acima (multa/juros de
 *   atraso) ativa normalmente. Payload sem valor mantém o comportamento
 *   anterior e gera alerta. Se a leitura do plano da assinatura estiver
 *   indisponível, vale o piso do menor plano vendável e o alerta registra
 *   a indisponibilidade, sem travar pagamento legítimo.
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

/** Planos vendáveis usados como piso quando o plano da assinatura não lê. */
const SELLABLE_PLAN_CODES = ['essencial', 'equipe'] as const;

const SUPABASE_TIMEOUT_MS = 8_000;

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
 * Preço do plano da assinatura gravada, lido no servidor pelo id do
 * provedor. Assinatura ainda não gravada é 'not_found' (o evento segue
 * para a fila de pendentes da RPC); qualquer falha de leitura é
 * 'unavailable' e quem chama aplica o piso dos planos vendáveis.
 */
const expectedPriceForSubscription = async (
  asaasSubscriptionId: string
): Promise<ExpectedPrice> => {
  const credentials = getSupabaseServerCredentials();
  if (!credentials) return { kind: 'unavailable' };
  try {
    const query = new URLSearchParams({
      select: 'plan_code,commercial_plans(price_cents)',
      asaas_subscription_id: `eq.${asaasSubscriptionId}`,
      limit: '1'
    });
    const response = await fetch(`${credentials.url}/rest/v1/tenant_subscriptions?${query}`, {
      headers: {
        apikey: credentials.key,
        authorization: `Bearer ${credentials.key}`
      },
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS)
    });
    if (!response.ok) return { kind: 'unavailable' };
    const rows: unknown = await response.json().catch(() => null);
    if (!Array.isArray(rows)) return { kind: 'unavailable' };
    if (!rows.length) return { kind: 'not_found' };
    const row = rows[0] as Record<string, unknown>;
    const plan = Array.isArray(row.commercial_plans)
      ? row.commercial_plans[0] as Record<string, unknown> | undefined
      : row.commercial_plans as Record<string, unknown> | null;
    const priceCents = plan?.price_cents;
    if (typeof priceCents !== 'number' || !Number.isInteger(priceCents) || priceCents <= 0) {
      return { kind: 'unavailable' };
    }
    return {
      kind: 'found',
      planCode: typeof row.plan_code === 'string' ? row.plan_code : null,
      priceCents
    };
  } catch {
    return { kind: 'unavailable' };
  }
};

/** Menor preço entre os planos vendáveis, lido do banco (billing_get_plan). */
const sellableFloorCents = async (): Promise<number | null> => {
  const prices: number[] = [];
  for (const code of SELLABLE_PLAN_CODES) {
    const result = await callBillingRpc<{ price_cents: number | null }>(
      'billing_get_plan',
      { p_plan_code: code }
    );
    const price = result.data?.price_cents;
    if (typeof price === 'number' && Number.isInteger(price) && price > 0) {
      prices.push(price);
    }
  }
  return prices.length ? Math.min(...prices) : null;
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

  // Conferência de valor antes de ativar (ver cabeçalho): pagamento abaixo
  // do preço do plano não aplica a transição; fica no livro de cobranças
  // com alerta para reconciliação manual.
  if (ACTIVATING_EVENTS.has(event.event) && payment) {
    const receivedCents = paymentGrossCents(payment as Record<string, unknown>);
    if (receivedCents === null) {
      console.warn(JSON.stringify({
        code: 'BILLING_WEBHOOK_VALUE_MISSING',
        eventId: event.id,
        eventType: event.event
      }));
    } else if (asaasSubscriptionId) {
      const expected = await expectedPriceForSubscription(asaasSubscriptionId);
      let expectedCents: number | null = null;
      let expectedPlanCode: string | null = null;
      if (expected.kind === 'found') {
        expectedCents = expected.priceCents;
        expectedPlanCode = expected.planCode;
      } else if (expected.kind === 'unavailable') {
        console.warn(JSON.stringify({
          code: 'BILLING_WEBHOOK_VALUE_CHECK_UNAVAILABLE',
          eventId: event.id,
          eventType: event.event
        }));
        expectedCents = await sellableFloorCents();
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
        const mismatchCharge = chargeFromWebhookPayment(
          event.id.replace(/&/g, '_'),
          payment
        );
        if (mismatchCharge) await recordCharge(mismatchCharge);
        return jsonResponse({ received: true, result: 'ignored_value_mismatch' }, 200);
      }
    }
  }

  const result = await callBillingRpc<{
    result: string;
    status: string | null;
    attempts?: number;
  }>(
    'billing_apply_webhook_event',
    {
      // Separador do formato real do Asaas normalizado para o alfabeto
      // aceito pela tabela/RPC de eventos (ver cabeçalho do arquivo).
      p_event_id: event.id.replace(/&/g, '_'),
      p_event_type: event.event,
      p_asaas_subscription_id: asaasSubscriptionId,
      p_external_reference: externalReference,
      p_due_date: dueDate
    }
  );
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
  // aplicado. Falha aqui (ex.: migração 054 ainda não aplicada) não
  // derruba o webhook; a reconciliação pelo histórico preenche depois.
  const charge = chargeFromWebhookPayment(
    event.id.replace(/&/g, '_'),
    payment
  );
  if (charge) {
    const recorded = await recordCharge(charge);
    if (!recorded) {
      console.warn(JSON.stringify({
        code: 'BILLING_CHARGE_RECORD_FAILED',
        eventId: event.id,
        eventType: event.event
      }));
    }
  }

  return jsonResponse({ received: true, result: result.data.result }, 200);
}
