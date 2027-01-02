import {
  AsaasError,
  asaasCycleFor,
  createAsaasClient,
  getAsaasConfig,
  type AsaasBillingType
} from './_asaas.js';
import {
  isBillingCycle,
  planPricingReady,
  resolvePlanPrice,
  type BillingCycle
} from './_pricing.js';
import {
  authenticateOwner,
  callBillingRpc,
  jsonResponse,
  normalizeCpfCnpj,
  readJsonBody
} from './_shared.js';
import {
  billingRpcFailure,
  type OwnerContext,
  type PaymentMethod,
  type Plan
} from './_billingTypes.js';
import {
  handleCancelSubscription,
  handleUndoCancelSubscription
} from './_cancellation.js';
import { handleChangePlan } from './_planChange.js';
import {
  cancelOrphanSubscription,
  closeProviderSubscription
} from './_providerCleanup.js';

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
 * - Troca de plano em ciclo pago (migração 059): upgrade agenda no
 *   banco, cobra a diferença proporcional ao tempo restante em
 *   cobrança avulsa e o plano maior só vale após a confirmação do
 *   pagamento no webhook; downgrade fica agendado para a renovação,
 *   sem crédito e sem perder o teto atual no ciclo pago. Antes da
 *   migração, trocar responde indisponível sem tocar no provedor.
 * - Cancelamento (migração 059): agenda primeiro no banco para o fim
 *   do teste/período pago e só depois encerra a recorrência no
 *   provedor, para o evento de exclusão não antecipar o fim do acesso
 *   já pago; depois da data efetiva valem tolerância de 3 dias e
 *   bloqueio suave. Desfazer o cancelamento recria a recorrência com
 *   a próxima cobrança na data efetiva. Antes da migração, cancelar
 *   responde indisponível sem tocar no provedor.
 * - Assinar reserva a barbearia no banco antes de chamar o provedor
 *   (billing_reserve_subscription, migração 057): clique duplo ou repetição
 *   simultânea é recusado com BILLING_SUBSCRIPTION_IN_PROGRESS sem criar
 *   uma segunda assinatura cobrando. A reserva é liberada em qualquer
 *   falha e apagada na gravação da assinatura. Antes da migração 057 a
 *   reserva não existe e assinar responde indisponível (falha fechada),
 *   sem criar assinatura no provedor sem registro nosso.
 * - Reassinar com recorrência antiga sem encerramento confirmado no
 *   provedor (provider_canceled_at, migração 074) encerra a antiga
 *   antes de criar a nova, dentro da reserva; falha aborta sem
 *   criar segunda recorrência e registra pendência de órfão.
 * - Precificação por ciclo (migração 082): mensal ou anual no
 *   provedor (MONTHLY/YEARLY), preço de fundador somente enquanto
 *   FOUNDER_OFFER_ENDS_AT estiver vigente no servidor e travado no
 *   retrato contratado; cancelar perde o preço de fundador. Rede
 *   (6+ barbeiros) é contratação por contato, nunca pelo painel.
 *   Antes da migração, assinar/trocar responde indisponível sem
 *   tocar no provedor; cancelar e desfazer seguem no ciclo mensal.
 */

const MAX_BODY_BYTES = 4_096;
const PLAN_CODE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

/** Único plano do período de teste gratuito. */
const TRIAL_PLAN_CODE = 'essencial';

type SubscriptionPayload = {
  action: 'subscribe' | 'change_plan' | 'cancel' | 'undo_cancel';
  planCode?: string;
  paymentMethod?: PaymentMethod;
  billingCycle?: BillingCycle;
  cpfCnpj?: string;
};

const ALLOWED_KEYS = new Set([
  'action', 'planCode', 'paymentMethod', 'billingCycle', 'cpfCnpj'
]);

const isValidPayload = (value: unknown): value is SubscriptionPayload => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  if (Object.keys(payload).some((key) => !ALLOWED_KEYS.has(key))) return false;
  if (!['subscribe', 'change_plan', 'cancel', 'undo_cancel'].includes(String(payload.action))) return false;
  if (payload.action === 'subscribe' || payload.action === 'change_plan') {
    if (typeof payload.planCode !== 'string' || !PLAN_CODE_PATTERN.test(payload.planCode)) {
      return false;
    }
  }
  if (payload.paymentMethod !== undefined
    && payload.paymentMethod !== 'pix'
    && payload.paymentMethod !== 'credit_card') return false;
  if (payload.billingCycle !== undefined
    && !isBillingCycle(payload.billingCycle)) return false;
  if (payload.action === 'subscribe' && payload.paymentMethod === undefined) return false;
  if (payload.cpfCnpj !== undefined && typeof payload.cpfCnpj !== 'string') return false;
  return true;
};

const billingTypeFor = (method: PaymentMethod): AsaasBillingType => (
  method === 'pix' ? 'PIX' : 'CREDIT_CARD'
);

const isoDate = (date: Date): string => date.toISOString().slice(0, 10);

const rpcFailure = billingRpcFailure;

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
    // Falha aqui não mascara o erro principal: a reserva expira
    // sozinha em 15 minutos (057).
    await callBillingRpc('billing_release_subscription_reservation', {
      p_barbershop_id: context.barbershop_id
    });
  };
  if (current?.plan_code === 'founding_partner') {
    return jsonResponse({ code: 'BILLING_FOUNDING_PARTNER' }, 409);
  }

  try {
    if (payload.action === 'cancel') {
      return await handleCancelSubscription({ client, context, current });
    }
    if (payload.action === 'undo_cancel') {
      return await handleUndoCancelSubscription({
        client, context, current, paymentMethod: payload.paymentMethod
      });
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
    const billingCycle: BillingCycle = payload.billingCycle ?? 'monthly';
    // Rede é contratação por contato: nunca autosserviço (082).
    if (plan.self_serve === false) {
      return jsonResponse({ code: 'BILLING_PLAN_CONTACT_REQUIRED' }, 422);
    }
    const resolved = resolvePlanPrice(plan, billingCycle);
    if (!resolved || !planPricingReady(plan)) {
      // Antes da migração 082 o catálogo não traz preços por ciclo:
      // indisponível claro, sem tocar no provedor nem sucesso falso.
      // Troca só de forma de pagamento no mesmo plano/ciclo segue.
      const paymentMethodOnly = payload.action === 'change_plan'
        && current !== null
        && plan.code === current.plan_code
        && billingCycle === (current.billing_cycle ?? 'monthly')
        && !current.pending_plan_code;
      if (!paymentMethodOnly) {
        return jsonResponse({ code: 'BILLING_PRICING_NOT_READY' }, 503);
      }
    }
    const priceCents = resolved?.priceCents ?? (plan.price_cents as number);
    const value = priceCents / 100;

    if (payload.action === 'change_plan') {
      return await handleChangePlan({
        client, context, current, plan, paymentMethod: payload.paymentMethod,
        billingCycle,
        targetPriceCents: resolved?.priceCents,
        targetFounderLocked: resolved?.founderLocked
      });
    }

    // subscribe
    // Conversão do teste nascido no cadastro: linha trialing sem assinatura
    // no provedor pode assinar preservando a janela original do teste.
    const cancellationScheduled = Boolean(current?.cancel_at_period_end
      && current.cancellation_effective_at
      && new Date(current.cancellation_effective_at) > new Date());
    if (cancellationScheduled) {
      return jsonResponse({ code: 'BILLING_CANCELLATION_SCHEDULED' }, 409);
    }
    const cancellationEffective = Boolean(current?.cancel_at_period_end
      && current.cancellation_effective_at
      && new Date(current.cancellation_effective_at) <= new Date());
    const convertingTrial = current?.status === 'trialing'
      && !current.asaas_subscription_id
      && !current.cancel_at_period_end;
    if (current && current.status !== 'canceled' && !convertingTrial
      && !cancellationEffective) {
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

    // Recorrência antiga sem encerramento confirmado (074): encerra
    // antes de criar a nova para nunca deixar duas cobrando juntas.
    // Falha aborta a reassinatura (reserva liberada no catch) com
    // pendência registrada, sem criar a segunda recorrência.
    if (current?.asaas_subscription_id && !current.provider_canceled_at) {
      await closeProviderSubscription(
        client, context.barbershop_id, current.asaas_subscription_id
      );
    }

    if (!customerId) {
      // Dentro da reserva (nada toca o provedor antes dela): tentativa
      // anterior pode ter criado o cliente e falhado antes de gravar o
      // id aqui, deixando um cliente órfão no provedor. Reencontrar pelo
      // externalReference (id da barbearia) e reutilizar o mesmo cliente,
      // em vez de criar outro a cada repetição. Falha nesta busca
      // interrompe a assinatura: criar sem conferir duplicaria o órfão.
      const existingCustomer = await client.findCustomerByExternalReference(
        context.barbershop_id
      );
      customerId = existingCustomer?.id ?? null;
    }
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
      cycle: asaasCycleFor(billingCycle),
      nextDueDate,
      description: `Job & Comissões — plano ${plan.name} (${context.barbershop_name})`,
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
        p_asaas_subscription_id: subscription.id,
        p_billing_cycle: billingCycle,
        p_contracted_price_cents: priceCents,
        p_founder_locked: resolved?.founderLocked ?? false
      }
    );
    if (saved.errorCode || !saved.data) {
      // Não deixa assinatura órfã cobrando no Asaas sem registro nosso.
      await cancelOrphanSubscription(client, subscription.id);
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
      priceCents,
      billingCycle,
      founderLocked: resolved?.founderLocked ?? false,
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

