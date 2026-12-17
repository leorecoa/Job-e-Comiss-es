import { timingSafeTokenEqual } from './_asaas.js';
import { callBillingRpc, jsonResponse, readJsonBody } from './_shared.js';

/**
 * Webhook do Asaas (etapa E2).
 *
 * Fontes oficiais (docs.asaas.com, conferidas na etapa E2):
 * - O token configurado no webhook (authToken, 32–255 caracteres, nunca a
 *   chave de API) é enviado em toda notificação no header
 *   `asaas-access-token`; valide antes de processar.
 *   https://docs.asaas.com/docs/create-new-webhook-via-web-application
 * - Entrega "at least once" (pode repetir): o `id` do evento é a chave de
 *   idempotência. https://docs.asaas.com/docs/about-webhooks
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
 * - Evento desconhecido/sem assinatura correspondente responde 200
 *   (ignorado e registrado) para não travar a fila do Asaas; falha nossa
 *   responde 503 para o Asaas tentar de novo.
 */

const MAX_BODY_BYTES = 65_536;
const EVENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const EVENT_TYPE_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/;
const ASAAS_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type WebhookEvent = {
  id: string;
  event: string;
  payment?: {
    subscription?: unknown;
    externalReference?: unknown;
    dueDate?: unknown;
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

  const result = await callBillingRpc<{ result: string; status: string | null }>(
    'billing_apply_webhook_event',
    {
      p_event_id: event.id,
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

  return jsonResponse({ received: true, result: result.data.result }, 200);
}
