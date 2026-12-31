import type { AsaasCharge } from './_asaas.js';
import { callBillingRpc } from './_shared.js';

/**
 * Livro de cobranças (servidor): grava cada cobrança do provedor via
 * billing_record_charge (migração 054), a partir do webhook autenticado
 * ou da reconciliação com o histórico lido da API do Asaas.
 *
 * Degradação segura: antes da migração ser aplicada, a RPC não existe e
 * a gravação falha sem efeito — o webhook continua respondendo 200 e o
 * histórico do dono continua sendo servido. A reconciliação posterior
 * preenche o livro a partir do provedor, sem inventar valores.
 *
 * Só é sucesso o que a RPC confirma ter gravado (recorded, updated,
 * duplicate ou ignored_stale_status). Cobrança sem assinatura
 * correspondente (unmatched_subscription) ou de outro tenant
 * (ignored_tenant_mismatch) é falha: quem chama registra a pendência
 * de reconciliação em vez de tratar como gravada. A cobrança avulsa da
 * diferença proporcional, sem assinatura vinculada, é localizada pela
 * cobrança gravada no agendamento (migração 073).
 */

const RECORDED_RESULTS = new Set([
  'recorded', 'updated', 'duplicate', 'ignored_stale_status'
]);

export type ChargeRecordInput = {
  eventId: string | null;
  paymentId: string;
  subscriptionId: string | null;
  externalReference: string | null;
  providerStatus: string;
  grossCents: number;
  netCents: number | null;
  dueDate: string | null;
  paidDate: string | null;
  billingType: string | null;
  source: 'webhook' | 'reconciliation';
};

export const recordCharge = async (input: ChargeRecordInput): Promise<boolean> => {
  const result = await callBillingRpc<{ result: string }>('billing_record_charge', {
    p_event_id: input.eventId,
    p_asaas_payment_id: input.paymentId,
    p_asaas_subscription_id: input.subscriptionId,
    p_external_reference: input.externalReference,
    p_provider_status: input.providerStatus,
    p_gross_cents: input.grossCents,
    p_net_cents: input.netCents,
    p_due_date: input.dueDate,
    p_paid_date: input.paidDate,
    p_billing_type: input.billingType,
    p_source: input.source
  });
  return !result.errorCode && Boolean(result.data)
    && RECORDED_RESULTS.has(result.data?.result ?? '');
};

/** Reconciliação: grava as cobranças lidas do provedor, sem bloquear a tela. */
export const reconcileCharges = async (
  subscriptionId: string,
  externalReference: string,
  charges: AsaasCharge[]
): Promise<void> => {
  for (const charge of charges) {
    await recordCharge({
      eventId: null,
      paymentId: charge.id,
      subscriptionId,
      externalReference,
      providerStatus: charge.status,
      grossCents: charge.valueCents,
      netCents: charge.netValueCents,
      dueDate: charge.dueDate,
      paidDate: charge.paymentDate,
      billingType: charge.billingType,
      source: 'reconciliation'
    });
  }
};

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const STATUS_PATTERN = /^[A-Z][A-Z0-9_]{0,39}$/;

const asCents = (value: unknown): number | null => (
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1_000_000
    ? Math.round(value * 100)
    : null
);

/**
 * Extrai os campos da cobrança do payload do webhook já autenticado.
 * Somente valores informados pelo provedor; líquido ausente fica nulo.
 * Retorna null quando não há cobrança identificável no evento.
 */
export const chargeFromWebhookPayment = (
  eventId: string,
  rawPayment: unknown
): ChargeRecordInput | null => {
  if (!rawPayment || typeof rawPayment !== 'object') return null;
  const payment = rawPayment as Record<string, unknown>;
  const paymentId = typeof payment.id === 'string' && ID_PATTERN.test(payment.id)
    ? payment.id : null;
  const providerStatus = typeof payment.status === 'string'
    && STATUS_PATTERN.test(payment.status) ? payment.status : null;
  const grossCents = asCents(payment.value);
  if (!paymentId || !providerStatus || grossCents === null) return null;
  const netCents = asCents(payment.netValue);
  return {
    eventId,
    paymentId,
    subscriptionId: typeof payment.subscription === 'string'
      && ID_PATTERN.test(payment.subscription) ? payment.subscription : null,
    externalReference: typeof payment.externalReference === 'string'
      && ID_PATTERN.test(payment.externalReference) ? payment.externalReference : null,
    providerStatus,
    grossCents,
    netCents: netCents !== null && netCents <= grossCents ? netCents : null,
    dueDate: typeof payment.dueDate === 'string' && DATE_PATTERN.test(payment.dueDate)
      ? payment.dueDate : null,
    paidDate: typeof payment.paymentDate === 'string'
      && DATE_PATTERN.test(payment.paymentDate) ? payment.paymentDate : null,
    billingType: payment.billingType === 'PIX' || payment.billingType === 'CREDIT_CARD'
      || payment.billingType === 'BOLETO' || payment.billingType === 'UNDEFINED'
      ? payment.billingType : null,
    source: 'webhook'
  };
};
