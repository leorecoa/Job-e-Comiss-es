import {
  AsaasError,
  createAsaasClient,
  getAsaasConfig,
  type AsaasBillingType
} from './_asaas.js';
import {
  authenticateOwner,
  callBillingRpc,
  jsonResponse,
  normalizeCpfCnpj,
  readJsonBody
} from './_shared.js';

/**
 * Assinatura do dono (etapa E2): assinar, trocar de plano e cancelar.
 *
 * Segurança:
 * - Sessão Supabase validada no servidor; tenant derivado do perfil do dono
 *   (billing_owner_context), nunca de um id enviado pelo navegador.
 * - Preço/limite/teste vêm de commercial_plans no banco (billing_get_plan);
 *   qualquer valor enviado pelo frontend é ignorado/rejeitado.
 * - CPF/CNPJ é exigido pelo Asaas para criar o cliente: vai só para o Asaas,
 *   nunca é gravado no nosso banco nem logado.
 * - Sem ASAAS_API_KEY: 503 BILLING_UNAVAILABLE, sem tocar em nada.
 * - Teste de 14 dias: nasce na criação da barbearia (migração 056), sem
 *   cartão e sem assinatura no provedor, sempre no plano Essencial.
 *   Assinar durante o teste converte a mesma janela: primeira cobrança
 *   (nextDueDate) só no fim do teste, sem segundo teste. Assinar ou trocar
 *   para outro plano durante o teste é recusado (o teste não vira plano
 *   maior grátis); a troca fica para depois da ativação. Quem já teve
 *   assinatura (mesmo cancelada) ou deixou o teste vencer assina com
 *   primeira cobrança imediata e status pending até o webhook confirmar
 *   o pagamento.
 * - Barbearia parceira fundadora (plano founding_partner) usa sem cobrança
 *   por decisão comercial explícita: assinar, trocar de plano e cancelar
 *   são recusados aqui; conversão só por ato administrativo.
 * - Assinar reserva a barbearia no banco antes de chamar o provedor
 *   (billing_reserve_subscription, migração 057): clique duplo ou repetição
 *   simultânea é recusado com BILLING_SUBSCRIPTION_IN_PROGRESS sem criar
 *   uma segunda assinatura cobrando. A reserva é liberada em qualquer
 *   falha e apagada na gravação da assinatura. Antes da migração 057 a
 *   reserva não existe e assinar responde indisponível (falha fechada),
 *   sem criar assinatura no provedor sem registro nosso.
 */

const MAX_BODY_BYTES = 4_096;
const PLAN_CODE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

/** Único plano do período de teste gratuito. */
const TRIAL_PLAN_CODE = 'essencial';

type PaymentMethod = 'pix' | 'credit_card';

type SubscriptionPayload = {
  action: 'subscribe' | 'change_plan' | 'cancel';
  planCode?: string;
  paymentMethod?: PaymentMethod;
  cpfCnpj?: string;
};

type OwnerContext = {
  barbershop_id: string;
  barbershop_name: string;
  owner_name: string | null;
  active_barbers: number;
  subscription: {
    status: string;
    plan_code: string;
    payment_method: PaymentMethod | null;
    asaas_customer_id: string | null;
    asaas_subscription_id: string | null;
    trial_started_at: string | null;
    trial_ends_at: string | null;
    current_period_started_at: string | null;
    current_period_ends_at: string | null;
  } | null;
};

type Plan = {
  code: string;
  name: string;
  price_cents: number | null;
  max_barbers: number | null;
  trial_days: number | null;
};

const ALLOWED_KEYS = new Set(['action', 'planCode', 'paymentMethod', 'cpfCnpj']);

const isValidPayload = (value: unknown): value is SubscriptionPayload => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  if (Object.keys(payload).some((key) => !ALLOWED_KEYS.has(key))) return false;
  if (!['subscribe', 'change_plan', 'cancel'].includes(String(payload.action))) return false;
  if (payload.action !== 'cancel') {
    if (typeof payload.planCode !== 'string' || !PLAN_CODE_PATTERN.test(payload.planCode)) {
      return false;
    }
  }
  if (payload.paymentMethod !== undefined
    && payload.paymentMethod !== 'pix'
    && payload.paymentMethod !== 'credit_card') return false;
  if (payload.action === 'subscribe' && payload.paymentMethod === undefined) return false;
  if (payload.cpfCnpj !== undefined && typeof payload.cpfCnpj !== 'string') return false;
  return true;
};

const billingTypeFor = (method: PaymentMethod): AsaasBillingType => (
  method === 'pix' ? 'PIX' : 'CREDIT_CARD'
);

const isoDate = (date: Date): string => date.toISOString().slice(0, 10);

const rpcFailure = (errorCode: string): Response => {
  if (errorCode === 'BILLING_BARBER_LIMIT_EXCEEDED') {
    return jsonResponse({ code: errorCode }, 422);
  }
  if (errorCode === 'BILLING_PLAN_NOT_SELLABLE') {
    return jsonResponse({ code: errorCode }, 422);
  }
  if (errorCode === 'BILLING_SUBSCRIPTION_NOT_FOUND'
    || errorCode === 'BILLING_SUBSCRIPTION_EXISTS'
    || errorCode === 'BILLING_SUBSCRIPTION_IN_PROGRESS'
    || errorCode === 'BILLING_FOUNDING_PARTNER') {
    return jsonResponse({ code: errorCode }, 409);
  }
  return jsonResponse({ code: 'BILLING_UNAVAILABLE' }, 503);
};

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (body.ok === false) return body.response;
  if (!isValidPayload(body.value)) {
    return jsonResponse({ code: 'BILLING_INVALID_INPUT' }, 400);
  }
  const payload = body.value;

  const config = getAsaasConfig();
  if (!config) return jsonResponse({ code: 'BILLING_UNAVAILABLE' }, 503);

  const user = await authenticateOwner(request);
  if (!user) return jsonResponse({ code: 'BILLING_UNAUTHORIZED' }, 401);

  const contextResult = await callBillingRpc<OwnerContext>('billing_owner_context', {
    p_user_id: user.id
  });
  if (contextResult.errorCode) return rpcFailure(contextResult.errorCode);
  const context = contextResult.data;
  if (!context) return jsonResponse({ code: 'BILLING_FORBIDDEN' }, 403);

  const client = createAsaasClient(config);
  const current = context.subscription;
  let subscribeReserved = false;
  const releaseReservation = async (): Promise<void> => {
    if (!subscribeReserved) return;
    subscribeReserved = false;
    await callBillingRpc('billing_release_subscription_reservation', {
      p_barbershop_id: context.barbershop_id
    }).catch(() => undefined);
  };
  if (current?.plan_code === 'founding_partner') {
    return jsonResponse({ code: 'BILLING_FOUNDING_PARTNER' }, 409);
  }

  try {
    if (payload.action === 'cancel') {
      if (!current) return jsonResponse({ code: 'BILLING_SUBSCRIPTION_NOT_FOUND' }, 409);
      if (current.status === 'canceled') {
        return jsonResponse({ status: 'canceled', planCode: current.plan_code }, 200);
      }
      if (current.asaas_subscription_id) {
        await client.cancelSubscription(current.asaas_subscription_id);
      }
      const canceled = await callBillingRpc<{ status: string; plan_code: string }>(
        'billing_cancel_subscription',
        { p_barbershop_id: context.barbershop_id }
      );
      if (canceled.errorCode || !canceled.data) {
        return rpcFailure(canceled.errorCode || 'BILLING_UNAVAILABLE');
      }
      return jsonResponse(
        { status: canceled.data.status, planCode: canceled.data.plan_code },
        200
      );
    }

    const planResult = await callBillingRpc<Plan>('billing_get_plan', {
      p_plan_code: payload.planCode
    });
    if (planResult.errorCode) return rpcFailure(planResult.errorCode);
    const plan = planResult.data;
    if (!plan || plan.price_cents === null || plan.price_cents <= 0) {
      return jsonResponse({ code: 'BILLING_PLAN_NOT_SELLABLE' }, 422);
    }
    if (plan.max_barbers !== null && context.active_barbers > plan.max_barbers) {
      return jsonResponse({ code: 'BILLING_BARBER_LIMIT_EXCEEDED' }, 422);
    }
    const value = plan.price_cents / 100;

    if (payload.action === 'change_plan') {
      if (!current || current.status === 'canceled' || !current.asaas_subscription_id
        || !current.asaas_customer_id) {
        return jsonResponse({ code: 'BILLING_SUBSCRIPTION_NOT_FOUND' }, 409);
      }
      if (current.status === 'trialing' && plan.code !== TRIAL_PLAN_CODE) {
        return jsonResponse({ code: 'BILLING_TRIAL_ESSENCIAL_ONLY' }, 422);
      }
      const paymentMethod = payload.paymentMethod || current.payment_method || 'pix';
      await client.updateSubscription(current.asaas_subscription_id, {
        billingType: billingTypeFor(paymentMethod),
        value
      });
      const updated = await callBillingRpc<{ status: string; plan_code: string }>(
        'billing_upsert_subscription',
        {
          p_barbershop_id: context.barbershop_id,
          p_plan_code: plan.code,
          p_status: current.status,
          p_trial_started_at: current.trial_started_at,
          p_trial_ends_at: current.trial_ends_at,
          p_current_period_started_at: current.current_period_started_at,
          p_current_period_ends_at: current.current_period_ends_at,
          p_payment_method: paymentMethod,
          p_asaas_customer_id: current.asaas_customer_id,
          p_asaas_subscription_id: current.asaas_subscription_id
        }
      );
      if (updated.errorCode || !updated.data) {
        return rpcFailure(updated.errorCode || 'BILLING_UNAVAILABLE');
      }
      return jsonResponse({
        status: updated.data.status,
        planCode: updated.data.plan_code,
        paymentMethod,
        priceCents: plan.price_cents
      }, 200);
    }

    // subscribe
    // Conversão do teste nascido no cadastro: linha trialing sem assinatura
    // no provedor pode assinar preservando a janela original do teste.
    const convertingTrial = current?.status === 'trialing'
      && !current.asaas_subscription_id;
    if (current && current.status !== 'canceled' && !convertingTrial) {
      return jsonResponse({ code: 'BILLING_SUBSCRIPTION_EXISTS' }, 409);
    }
    const paymentMethod = payload.paymentMethod as PaymentMethod;

    // O teste gratuito vale só no Essencial: converter o teste em andamento
    // (ou ganhar um teste novo, no caminho sem linha prévia) para outro
    // plano daria o plano maior grátis até o fim da janela. Teste já
    // vencido assina qualquer plano com cobrança imediata, sem janela.
    const trialWindowRunning = convertingTrial
      && current.trial_ends_at !== null
      && new Date(current.trial_ends_at) > new Date();
    const grantsNewTrial = !current && (plan.trial_days ?? 0) > 0;
    if ((trialWindowRunning || grantsNewTrial) && plan.code !== TRIAL_PLAN_CODE) {
      return jsonResponse({ code: 'BILLING_TRIAL_ESSENCIAL_ONLY' }, 422);
    }

    let customerId = current?.asaas_customer_id || null;
    const cpfCnpj = customerId ? null : normalizeCpfCnpj(payload.cpfCnpj);
    if (!customerId && !cpfCnpj) {
      return jsonResponse({ code: 'BILLING_CPF_CNPJ_INVALID' }, 422);
    }

    // Reserva atômica por barbearia antes de qualquer chamada ao provedor:
    // a segunda tentativa simultânea é recusada aqui e não cria assinatura
    // órfã cobrando. Sem a migração 057 a RPC não existe e a resposta é
    // indisponível, sem tocar no provedor.
    const reservation = await callBillingRpc<{ reserved: boolean }>(
      'billing_reserve_subscription',
      {
        p_barbershop_id: context.barbershop_id,
        p_plan_code: plan.code,
        p_payment_method: paymentMethod
      }
    );
    if (reservation.errorCode || !reservation.data?.reserved) {
      return rpcFailure(reservation.errorCode || 'BILLING_UNAVAILABLE');
    }
    subscribeReserved = true;

    if (!customerId) {
      const customer = await client.createCustomer({
        name: (context.owner_name || context.barbershop_name).slice(0, 120),
        cpfCnpj: cpfCnpj as string,
        email: user.email,
        externalReference: context.barbershop_id
      });
      customerId = customer.id;
    }

    const now = new Date();
    // Sem linha prévia (antes da migração 056) o teste começa na assinatura,
    // como antes. Na conversão, a janela é a do cadastro, nunca renovada.
    const trialDays = current ? 0 : (plan.trial_days ?? 0);
    const trialStartedAt = convertingTrial && current.trial_started_at
      ? new Date(current.trial_started_at)
      : (trialDays > 0 ? now : null);
    const trialEndsAt = convertingTrial && current.trial_ends_at
      ? new Date(current.trial_ends_at)
      : (trialDays > 0
        ? new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1_000)
        : null);
    const trialStillRunning = trialEndsAt !== null && trialEndsAt > now;
    const nextDueDate = isoDate(trialStillRunning && trialEndsAt ? trialEndsAt : now);

    const subscription = await client.createSubscription({
      customerId,
      billingType: billingTypeFor(paymentMethod),
      value,
      nextDueDate,
      description: `Job e Comissões — plano ${plan.name} (${context.barbershop_name})`,
      externalReference: context.barbershop_id
    });

    const saved = await callBillingRpc<{ status: string; plan_code: string }>(
      'billing_upsert_subscription',
      {
        p_barbershop_id: context.barbershop_id,
        p_plan_code: plan.code,
        p_status: trialStillRunning ? 'trialing' : 'pending',
        p_trial_started_at: trialStartedAt ? trialStartedAt.toISOString() : null,
        p_trial_ends_at: trialEndsAt ? trialEndsAt.toISOString() : null,
        p_current_period_started_at: null,
        p_current_period_ends_at: null,
        p_payment_method: paymentMethod,
        p_asaas_customer_id: customerId,
        p_asaas_subscription_id: subscription.id
      }
    );
    if (saved.errorCode || !saved.data) {
      // Não deixa assinatura órfã cobrando no Asaas sem registro nosso.
      await client.cancelSubscription(subscription.id).catch(() => undefined);
      await releaseReservation();
      return rpcFailure(saved.errorCode || 'BILLING_UNAVAILABLE');
    }
    // A gravação apagou a reserva na mesma transação (migração 057).
    subscribeReserved = false;

    const invoiceUrl = await client.firstInvoiceUrl(subscription.id);
    return jsonResponse({
      status: saved.data.status,
      planCode: saved.data.plan_code,
      paymentMethod,
      priceCents: plan.price_cents,
      trialEndsAt: trialStillRunning && trialEndsAt ? trialEndsAt.toISOString() : null,
      nextDueDate,
      invoiceUrl
    }, 201);
  } catch (error) {
    await releaseReservation();
    if (error instanceof AsaasError) {
      return jsonResponse({ code: 'BILLING_PROVIDER_ERROR' }, 502);
    }
    return jsonResponse({ code: 'BILLING_UNAVAILABLE' }, 503);
  }
}

