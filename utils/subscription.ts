/**
 * Cobrança (etapa E1) — lógica pura de planos e estado efetivo da assinatura.
 *
 * Espelha a regra do banco em
 * supabase/migrations/20260809004300_billing_foundation.sql
 * (private.effective_subscription_status). O banco é a autoridade; está cópia
 * serve para a interface mostrar o mesmo estado sem nova consulta.
 *
 * Planos aprovados: Essencial R$ 49,90/mês (1–2 barbeiros), Equipe
 * R$ 79,90/mês (3–5 barbeiros), teste grátis de 14 dias sem cartão,
 * tolerância de 3 dias após o vencimento e bloqueio suave depois disso
 * (leitura liberada; novos agendamentos e escrita operacional pausados
 * no banco até regularizar, migração 058). Upgrade em ciclo pago cobra a
 * diferença proporcional ao tempo restante e só vale após o pagamento;
 * downgrade vale na renovação; cancelamento mantém o acesso até o fim
 * do teste/período pago e só depois entram tolerância e bloqueio
 * (migração 059).
 */

export const TRIAL_DAYS = 14;
export const GRACE_DAYS = 3;
export const DATA_RETENTION_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export type PlanCode = 'essencial' | 'equipe';

export type SubscriptionPlan = {
  code: PlanCode;
  name: string;
  priceCents: number;
  maxBarbers: number;
  trialDays: number;
};

export const SUBSCRIPTION_PLANS: Record<PlanCode, SubscriptionPlan> = {
  essencial: { code: 'essencial', name: 'Essencial', priceCents: 4990, maxBarbers: 2, trialDays: TRIAL_DAYS },
  equipe: { code: 'equipe', name: 'Equipe', priceCents: 7990, maxBarbers: 5, trialDays: TRIAL_DAYS }
};

export const getSubscriptionPlan = (planCode: string | null | undefined): SubscriptionPlan | null =>
  planCode === 'essencial' || planCode === 'equipe' ? SUBSCRIPTION_PLANS[planCode] : null;

/** Parceira fundadora: sem cobrança e sem limite de barbeiros. */
export const FOUNDING_PARTNER_PLAN_CODE = 'founding_partner';

/**
 * Limite de barbeiros do plano. Fundadora não tem limite (null); sem
 * assinatura ou plano desconhecido vale o teto do Essencial, nunca
 * ilimitado (migração 057).
 */
export const maxBarbersForPlan = (planCode: string | null | undefined): number | null => {
  if (planCode === FOUNDING_PARTNER_PLAN_CODE) return null;
  return getSubscriptionPlan(planCode)?.maxBarbers
    ?? SUBSCRIPTION_PLANS.essencial.maxBarbers;
};

/** true se a quantidade de barbeiros cabe no plano. Só a fundadora é ilimitada. */
export const isWithinBarberLimit = (planCode: string | null | undefined, barberCount: number): boolean => {
  const max = maxBarbersForPlan(planCode);
  return max === null || barberCount <= max;
};

/** Plano mínimo para uma equipe desse tamanho; null se passar do maior plano. */
export const planForBarberCount = (barberCount: number): PlanCode | null => {
  if (barberCount <= SUBSCRIPTION_PLANS.essencial.maxBarbers) return 'essencial';
  if (barberCount <= SUBSCRIPTION_PLANS.equipe.maxBarbers) return 'equipe';
  return null;
};

/** Estados gravados em tenant_subscriptions.status (035 + E1). */
export type PersistedSubscriptionStatus =
  | 'pending' | 'trialing' | 'active' | 'past_due' | 'blocked' | 'paused' | 'canceled';

/** Estado efetivo calculado a partir das datas. `unassigned` = sem registro comercial (anomalia após a migração 056; fundadora é `active`). */
export type EffectiveSubscriptionStatus =
  | 'unassigned' | 'pending' | 'trial' | 'active' | 'past_due' | 'blocked' | 'canceled';

export type SubscriptionDates = {
  status: PersistedSubscriptionStatus | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  graceUntil: string | null;
  /** Cancelamento agendado para o fim do teste/período pago (059). */
  cancelAtPeriodEnd?: boolean;
  cancellationEffectiveAt?: string | null;
};

export type PendingPlanKind = 'upgrade_proration' | 'upgrade_renewal' | 'downgrade_renewal';

/**
 * Diferença proporcional do upgrade em centavos: diferença de preço
 * multiplicada pelo tempo restante do ciclo pago e dividida pela
 * duração do ciclo, arredondada ao centavo (mínimo de 1 centavo com
 * tempo restante). Espelha o cálculo do banco na migração 059, que é a
 * autoridade do valor cobrado. Sem ciclo vigente ou sem diferença,
 * retorna null.
 */
export const prorationAmountCents = (input: {
  currentPriceCents: number;
  targetPriceCents: number;
  periodStartedAt: string | null;
  periodEndsAt: string | null;
  now: Date;
}): number | null => {
  const difference = input.targetPriceCents - input.currentPriceCents;
  const periodEnd = input.periodEndsAt === null ? null : Date.parse(input.periodEndsAt);
  if (difference <= 0 || periodEnd === null || !Number.isFinite(periodEnd)) return null;
  const periodStart = input.periodStartedAt === null
    ? null
    : Date.parse(input.periodStartedAt);
  const cycleStart = periodStart !== null && Number.isFinite(periodStart)
    ? periodStart
    : (() => {
      const end = new Date(periodEnd);
      end.setUTCMonth(end.getUTCMonth() - 1);
      return end.getTime();
    })();
  const cycleMs = periodEnd - cycleStart;
  const remainingMs = periodEnd - input.now.getTime();
  if (cycleMs <= 0 || remainingMs <= 0) return null;
  return Math.max(1, Math.round(difference * Math.min(remainingMs, cycleMs) / cycleMs));
};

/**
 * Plano vigente no instante: troca agendada para a renovação (downgrade
 * ou upgrade com diferença abaixo do mínimo do provedor, 076) só vale
 * da renovação em diante; upgrade proporcional não vale antes do
 * pagamento da diferença.
 */
export const effectivePlanCode = (input: {
  planCode: string | null;
  pendingPlanCode: string | null;
  pendingPlanKind: PendingPlanKind | null;
  pendingPlanEffectiveAt: string | null;
  now: Date;
}): string | null => {
  if ((input.pendingPlanKind === 'downgrade_renewal'
    || input.pendingPlanKind === 'upgrade_renewal')
    && input.pendingPlanCode !== null
    && input.pendingPlanEffectiveAt !== null
    && input.now.getTime() >= Date.parse(input.pendingPlanEffectiveAt)) {
    return input.pendingPlanCode;
  }
  return input.planCode;
};

const toTime = (value: string | null): number | null => {
  if (value === null) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
};

/** Fim do teste grátis: início + 14 dias. */
export const trialEndsAt = (startedAt: Date): Date => new Date(startedAt.getTime() + TRIAL_DAYS * DAY_MS);

/** Fim da tolerância: vencimento + 3 dias. */
export const graceUntil = (dueAt: Date): Date => new Date(dueAt.getTime() + GRACE_DAYS * DAY_MS);

/** Cancelou: dados mantidos até cancelamento + 30 dias. */
export const dataRetentionUntil = (canceledAt: Date): Date =>
  new Date(canceledAt.getTime() + DATA_RETENTION_DAYS * DAY_MS);

/**
 * Estado efetivo no instante `now`. Fronteiras [início, fim): no instante
 * exato do vencimento já é past_due; no instante exato do fim da tolerância
 * já é blocked. Datas inválidas/ausentes onde são obrigatórias tratam como
 * vencidas (fail-closed), nunca como ativas.
 */
export const resolveEffectiveSubscriptionStatus = (
  subscription: SubscriptionDates,
  now: Date
): EffectiveSubscriptionStatus => {
  const { status } = subscription;
  if (status === null) return 'unassigned';
  if (status === 'canceled') return 'canceled';
  if (status === 'pending') return 'pending';
  if (status === 'blocked' || status === 'paused') return 'blocked';

  const at = now.getTime();
  // Cancelamento agendado: acesso normal até a data efetiva (fim do
  // teste/período pago); daí em diante, tolerância de 3 dias e bloqueio.
  if (subscription.cancelAtPeriodEnd) {
    const effectiveAt = toTime(subscription.cancellationEffectiveAt ?? null);
    if (effectiveAt !== null && at >= effectiveAt) {
      const grace = toTime(subscription.graceUntil)
        ?? effectiveAt + GRACE_DAYS * DAY_MS;
      return at < grace ? 'past_due' : 'blocked';
    }
  }
  let due: number | null;
  if (status === 'trialing') {
    const started = toTime(subscription.trialStartedAt);
    const ends = toTime(subscription.trialEndsAt);
    if (started !== null && at < started) return 'pending';
    if (ends !== null && at < ends) return 'trial';
    due = ends;
  } else if (status === 'active') {
    const periodEnd = toTime(subscription.currentPeriodEnd);
    if (subscription.currentPeriodEnd === null || (periodEnd !== null && at < periodEnd)) return 'active';
    due = periodEnd;
  } else {
    // past_due gravado (webhook da E2)
    due = toTime(subscription.currentPeriodEnd) ?? toTime(subscription.trialEndsAt);
    if (due === null && subscription.graceUntil === null) return 'past_due';
  }

  const grace = toTime(subscription.graceUntil) ?? (due === null ? null : due + GRACE_DAYS * DAY_MS);
  return grace !== null && at < grace ? 'past_due' : 'blocked';
};

/**
 * Bloqueio suave: só teste válido, ativo e tolerância criam agendamento
 * novo. Sem assinatura (unassigned) não é acesso livre: após a migração
 * 056 toda barbearia tem estado comercial explícito, então a ausência é
 * anomalia e pausa como os demais estados sem direito (migração 057).
 */
export const canCreateNewAppointments = (effective: EffectiveSubscriptionStatus): boolean =>
  effective === 'trial' || effective === 'active' || effective === 'past_due';

/** Mensagem humana única do bloqueio suave (dono e barbeiro). */
export const SUBSCRIPTION_BLOCKED_MESSAGE =
  'Novos agendamentos e registros estão pausados porque a assinatura da barbearia não está em dia. '
  + 'A agenda continua visível para consulta; assine um plano ou regularize o pagamento para voltar a registrar.';

/** Mesma pausa, sem condução a pagamento, para o aplicativo Android. */
export const SUBSCRIPTION_BLOCKED_MESSAGE_APP =
  'Novos agendamentos e registros estão pausados porque a assinatura da barbearia não está em dia. '
  + 'A agenda continua visível para consulta.';

/** Código estável do banco quando a escrita operacional está pausada (058). */
export const SUBSCRIPTION_WRITE_PAUSED_CODE = 'BILLING_WRITE_PAUSED';

/** Mensagem específica da escrita pausada, para qualquer superfície. */
export const SUBSCRIPTION_WRITE_PAUSED_MESSAGE =
  'Assinatura pausada: esta alteração não foi salva porque a assinatura da barbearia não está em dia. '
  + 'Os dados continuam visíveis para consulta; assine um plano ou regularize o pagamento para voltar a registrar.';

/** true quando o erro veio da trava de escrita do banco (058). */
export const isSubscriptionWritePausedError = (error: unknown): boolean => {
  const message = error instanceof Error
    ? error.message
    : typeof (error as { message?: unknown })?.message === 'string'
      ? (error as { message: string }).message
      : '';
  return message.includes(SUBSCRIPTION_WRITE_PAUSED_CODE)
    || message === SUBSCRIPTION_WRITE_PAUSED_MESSAGE;
};

/**
 * Escrita operacional (editar/concluir agendamento, financeiro, vales,
 * pagamentos de comissão, fechamento e cadastros) segue a mesma regra
 * do agendamento novo: teste válido, ativo e tolerância escrevem;
 * fundadora é ativa sem período e nunca pausa.
 */
export const canWriteOperationalData = canCreateNewAppointments;

/** true quando o estado efetivo impede novos agendamentos (bloqueio suave). */
export const isSubscriptionBlocking = (effective: EffectiveSubscriptionStatus): boolean =>
  !canCreateNewAppointments(effective);

/** Preço do plano em centavos para exibição: 4990 -> "R$ 49,90". */
export const formatPlanPrice = (priceCents: number): string =>
  `R$ ${(priceCents / 100).toFixed(2).replace('.', ',')}`;

/** Dias inteiros restantes até `untilIso` (arredonda para cima; 0 se já passou/inválido). */
export const daysRemainingUntil = (untilIso: string | null, now: Date): number => {
  const until = toTime(untilIso);
  if (until === null) return 0;
  return Math.max(0, Math.ceil((until - now.getTime()) / DAY_MS));
};

export type SubscriptionNoticeKind = 'trial-ending' | 'past-due' | 'blocked' | 'canceled' | 'pending';

export type SubscriptionNotice = {
  kind: SubscriptionNoticeKind;
  tone: 'info' | 'warning' | 'error';
  title: string;
  message: string;
  actionLabel: string;
  /** Data limite relevante (fim do teste/tolerância), para a tela formatar. */
  until: string | null;
  daysRemaining: number | null;
};

export type SubscriptionNoticeInput = {
  effectiveStatus: EffectiveSubscriptionStatus;
  trialEndsAt: string | null;
  graceUntil: string | null;
};

/**
 * Aviso do painel para o estado atual, ou null quando está tudo em dia
 * (fundadora, teste com folga ou ativo). Teste acabando = faltam até
 * 3 dias. Tolerância (past_due) agenda normalmente, mas avisa a data limite.
 */
export const getSubscriptionNotice = (
  input: SubscriptionNoticeInput,
  now: Date = new Date(),
  options: { hidePurchaseFlow?: boolean } = {}
): SubscriptionNotice | null => {
  const hidePurchaseFlow = options.hidePurchaseFlow === true;
  switch (input.effectiveStatus) {
    case 'trial': {
      const days = daysRemainingUntil(input.trialEndsAt, now);
      if (days > GRACE_DAYS) return null;
      return {
        kind: 'trial-ending',
        tone: 'warning',
        title: 'Seu teste grátis está acabando',
        message: hidePurchaseFlow
          ? days <= 1
            ? 'Falta 1 dia de teste grátis.'
            : `Faltam ${days} dias de teste grátis.`
          : days <= 1
            ? 'Falta 1 dia de teste grátis. Depois há 3 dias de tolerância; assine para a agenda não pausar.'
            : `Faltam ${days} dias de teste grátis. Depois há 3 dias de tolerância; assine para a agenda não pausar.`,
        actionLabel: hidePurchaseFlow ? '' : 'Assinar agora',
        until: input.trialEndsAt,
        daysRemaining: days
      };
    }
    case 'past_due':
      return {
        kind: 'past-due',
        tone: 'warning',
        title: 'Você está na tolerância de 3 dias',
        message: hidePurchaseFlow
          ? 'A agenda continua funcionando durante a tolerância de 3 dias.'
          : 'A agenda continua funcionando por enquanto. Assine ou regularize dentro da tolerância para não pausar os novos agendamentos.',
        actionLabel: hidePurchaseFlow ? '' : 'Regularizar agora',
        until: input.graceUntil,
        daysRemaining: daysRemainingUntil(input.graceUntil, now)
      };
    case 'blocked':
      return {
        kind: 'blocked',
        tone: 'error',
        title: 'Novos agendamentos pausados',
        message: hidePurchaseFlow ? SUBSCRIPTION_BLOCKED_MESSAGE_APP : SUBSCRIPTION_BLOCKED_MESSAGE,
        actionLabel: hidePurchaseFlow ? '' : 'Regularizar agora',
        until: null,
        daysRemaining: null
      };
    case 'canceled':
      return {
        kind: 'canceled',
        tone: 'error',
        title: 'Assinatura cancelada',
        message: hidePurchaseFlow
          ? 'Novos agendamentos e registros estão pausados e os dados da barbearia ficam guardados por 30 dias.'
          : 'Novos agendamentos e registros estão pausados e os dados da barbearia ficam guardados por 30 dias. Assine um plano para voltar a registrar.',
        actionLabel: hidePurchaseFlow ? '' : 'Assinar um plano',
        until: null,
        daysRemaining: null
      };
    case 'pending':
      return {
        kind: 'pending',
        tone: 'info',
        title: 'Assinatura aguardando pagamento',
        message: hidePurchaseFlow
          ? 'Os novos agendamentos são liberados quando a assinatura estiver ativa.'
          : 'Assim que o pagamento for confirmado, os novos agendamentos são liberados.',
        actionLabel: hidePurchaseFlow ? '' : 'Ver planos',
        until: null,
        daysRemaining: null
      };
    case 'unassigned':
      return {
        kind: 'blocked',
        tone: 'error',
        title: 'Assinatura não encontrada',
        message: hidePurchaseFlow
          ? SUBSCRIPTION_BLOCKED_MESSAGE_APP
          : 'Novos agendamentos e registros estão pausados porque a barbearia está sem '
            + 'assinatura registrada. Assine um plano para voltar a registrar.',
        actionLabel: hidePurchaseFlow ? '' : 'Ver planos',
        until: null,
        daysRemaining: null
      };
    default:
      return null;
  }
};

/** Mensagem de limite da equipe; sem condução a troca de plano no aplicativo. */
export const barberLimitMessage = (
  planName: string | null,
  maxBarbers: number,
  hidePurchaseFlow = false
): string =>
  `Seu plano ${planName || 'atual'} permite até ${maxBarbers} barbeiros ativos.`
  + (hidePurchaseFlow ? '' : ' Para cadastrar mais um, troque para o plano Equipe na tela de planos.');

