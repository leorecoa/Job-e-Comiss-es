import { describe, expect, it } from 'vitest';
import {
  barberLimitMessage, canCreateNewAppointments, canWriteOperationalData,
  dataRetentionUntil, daysRemainingUntil, effectivePlanCode, formatPlanPrice,
  getSubscriptionNotice, prorationAmountCents,
  graceUntil, isSubscriptionBlocking, isSubscriptionWritePausedError,
  isWithinBarberLimit, maxBarbersForPlan, planForBarberCount,
  hasPlanFeature, planPriceCents, resolveEffectiveSubscriptionStatus, SUBSCRIPTION_PLANS,
  SUBSCRIPTION_WRITE_PAUSED_MESSAGE, trialEndsAt,
  type SubscriptionDates
} from '../../utils/subscription';

const base: SubscriptionDates = {
  status: null, trialStartedAt: null, trialEndsAt: null, currentPeriodEnd: null, graceUntil: null
};
const at = (iso: string) => new Date(iso);

describe('planos aprovados', () => {
  it('Essencial, Equipe e Rede: preços por ciclo, fundador e recursos', () => {
    expect(SUBSCRIPTION_PLANS.essencial).toMatchObject({
      priceCents: 5990, annualPriceCents: 59900,
      founderMonthlyPriceCents: 4990, founderAnnualPriceCents: 49900,
      maxBarbers: 2, trialDays: 14, includesLoyalty: false, selfServe: true
    });
    expect(SUBSCRIPTION_PLANS.equipe).toMatchObject({
      priceCents: 8990, annualPriceCents: 89900,
      founderMonthlyPriceCents: 7990, founderAnnualPriceCents: 79900,
      maxBarbers: 5, trialDays: 0, includesWallet: true, selfServe: true
    });
    expect(SUBSCRIPTION_PLANS.rede).toMatchObject({
      priceCents: 12990, annualPriceCents: 129900,
      minBarbers: 6, maxBarbers: null, selfServe: false
    });
    expect(planPriceCents(SUBSCRIPTION_PLANS.essencial, 'annual', true)).toBe(49900);
    expect(planPriceCents(SUBSCRIPTION_PLANS.essencial, 'annual', false)).toBe(59900);
    expect(planPriceCents(SUBSCRIPTION_PLANS.rede, 'monthly', true)).toBe(12990);
  });

  it('recursos só com período pago vigente no plano que inclui', () => {
    expect(hasPlanFeature('essencial', 'active', 'loyalty')).toBe(false);
    expect(hasPlanFeature('equipe', 'active', 'wallet')).toBe(true);
    expect(hasPlanFeature('equipe', 'past_due', 'google_reviews')).toBe(true);
    expect(hasPlanFeature('equipe', 'trial', 'loyalty')).toBe(false);
    expect(hasPlanFeature('rede', 'active', 'loyalty')).toBe(true);
    expect(hasPlanFeature('founding_partner', 'active', 'wallet')).toBe(true);
    expect(hasPlanFeature('equipe', 'blocked', 'loyalty')).toBe(false);
  });

  it('limite de barbeiros por plano, nas fronteiras', () => {
    expect(isWithinBarberLimit('essencial', 1)).toBe(true);
    expect(isWithinBarberLimit('essencial', 2)).toBe(true);
    expect(isWithinBarberLimit('essencial', 3)).toBe(false);
    expect(isWithinBarberLimit('equipe', 5)).toBe(true);
    expect(isWithinBarberLimit('equipe', 6)).toBe(false);
    expect(maxBarbersForPlan('founding_partner')).toBeNull();
    expect(isWithinBarberLimit('founding_partner', 99)).toBe(true);
    // Sem assinatura ou plano desconhecido: teto do Essencial, nunca ilimitado.
    expect(maxBarbersForPlan(null)).toBe(2);
    expect(maxBarbersForPlan(undefined)).toBe(2);
    expect(maxBarbersForPlan('plano_desconhecido')).toBe(2);
    expect(isWithinBarberLimit(null, 2)).toBe(true);
    expect(isWithinBarberLimit(null, 3)).toBe(false);
    expect(planForBarberCount(2)).toBe('essencial');
    expect(planForBarberCount(3)).toBe('equipe');
    expect(planForBarberCount(6)).toBe('rede');
    expect(maxBarbersForPlan('rede')).toBeNull();
  });

  it('datas derivadas: teste 14 dias, tolerância 3 dias, retenção 30 dias', () => {
    const start = at('2027-01-01T12:00:00Z');
    expect(trialEndsAt(start).toISOString()).toBe('2027-01-15T12:00:00.000Z');
    expect(graceUntil(start).toISOString()).toBe('2027-01-04T12:00:00.000Z');
    expect(dataRetentionUntil(start).toISOString()).toBe('2027-01-31T12:00:00.000Z');
  });
});

describe('estado efetivo da assinatura', () => {
  const trial: SubscriptionDates = {
    ...base, status: 'trialing',
    trialStartedAt: '2027-01-01T00:00:00Z', trialEndsAt: '2027-01-15T00:00:00Z'
  };

  it('sem registro comercial é unassigned e não é acesso livre', () => {
    const effective = resolveEffectiveSubscriptionStatus(base, at('2027-01-01T00:00:00Z'));
    expect(effective).toBe('unassigned');
    expect(canCreateNewAppointments(effective)).toBe(false);
    expect(isSubscriptionBlocking(effective)).toBe(true);
    const notice = getSubscriptionNotice(
      { effectiveStatus: effective, trialEndsAt: null, graceUntil: null },
      at('2027-01-01T00:00:00Z')
    );
    expect(notice?.title).toBe('Assinatura não encontrada');
    expect(notice?.actionLabel).toBe('Ver planos');
  });

  it('teste: antes do início pending, dentro trial, no fim exato past_due', () => {
    expect(resolveEffectiveSubscriptionStatus(trial, at('2026-12-31T23:59:59Z'))).toBe('pending');
    expect(resolveEffectiveSubscriptionStatus(trial, at('2027-01-01T00:00:00Z'))).toBe('trial');
    expect(resolveEffectiveSubscriptionStatus(trial, at('2027-01-14T23:59:59Z'))).toBe('trial');
    expect(resolveEffectiveSubscriptionStatus(trial, at('2027-01-15T00:00:00Z'))).toBe('past_due');
  });

  it('tolerância de 3 dias após o teste e bloqueio suave depois', () => {
    expect(resolveEffectiveSubscriptionStatus(trial, at('2027-01-17T23:59:59Z'))).toBe('past_due');
    expect(canCreateNewAppointments('past_due')).toBe(true);
    expect(resolveEffectiveSubscriptionStatus(trial, at('2027-01-18T00:00:00Z'))).toBe('blocked');
    expect(canCreateNewAppointments('blocked')).toBe(false);
  });

  it('grace_until gravado manda sobre o cálculo de 3 dias', () => {
    const extended = { ...trial, graceUntil: '2027-01-25T00:00:00Z' };
    expect(resolveEffectiveSubscriptionStatus(extended, at('2027-01-20T00:00:00Z'))).toBe('past_due');
    expect(resolveEffectiveSubscriptionStatus(extended, at('2027-01-25T00:00:00Z'))).toBe('blocked');
  });

  it('ativo dentro do período, past_due na tolerância, blocked depois; pagou libera', () => {
    const active: SubscriptionDates = { ...base, status: 'active', currentPeriodEnd: '2027-02-01T00:00:00Z' };
    expect(resolveEffectiveSubscriptionStatus(active, at('2027-01-31T00:00:00Z'))).toBe('active');
    expect(resolveEffectiveSubscriptionStatus(active, at('2027-02-03T00:00:00Z'))).toBe('past_due');
    expect(resolveEffectiveSubscriptionStatus(active, at('2027-02-04T00:00:00Z'))).toBe('blocked');
    const paid = { ...active, currentPeriodEnd: '2027-03-01T00:00:00Z' };
    expect(resolveEffectiveSubscriptionStatus(paid, at('2027-02-04T00:00:00Z'))).toBe('active');
    expect(resolveEffectiveSubscriptionStatus({ ...base, status: 'active' }, at('2027-02-04T00:00:00Z'))).toBe('active');
  });

  it('past_due/blocked gravados, paused legado, pending e canceled', () => {
    const pastDue: SubscriptionDates = { ...base, status: 'past_due', currentPeriodEnd: '2027-02-01T00:00:00Z' };
    expect(resolveEffectiveSubscriptionStatus(pastDue, at('2027-02-02T00:00:00Z'))).toBe('past_due');
    expect(resolveEffectiveSubscriptionStatus(pastDue, at('2027-02-04T00:00:00Z'))).toBe('blocked');
    expect(resolveEffectiveSubscriptionStatus({ ...base, status: 'past_due' }, at('2027-02-04T00:00:00Z'))).toBe('past_due');
    expect(resolveEffectiveSubscriptionStatus({ ...base, status: 'blocked' }, at('2027-02-04T00:00:00Z'))).toBe('blocked');
    expect(resolveEffectiveSubscriptionStatus({ ...base, status: 'paused' }, at('2027-02-04T00:00:00Z'))).toBe('blocked');
    expect(resolveEffectiveSubscriptionStatus({ ...base, status: 'pending' }, at('2027-02-04T00:00:00Z'))).toBe('pending');
    expect(resolveEffectiveSubscriptionStatus({ ...base, status: 'canceled' }, at('2027-02-04T00:00:00Z'))).toBe('canceled');
    expect(canCreateNewAppointments('pending')).toBe(false);
    expect(canCreateNewAppointments('canceled')).toBe(false);
  });
});

describe('avisos e bloqueio suave na tela (E3)', () => {
  const now = at('2027-01-10T12:00:00Z');

  it('formata preço e dias restantes', () => {
    expect(formatPlanPrice(4990)).toBe('R$ 49,90');
    expect(formatPlanPrice(7990)).toBe('R$ 79,90');
    expect(daysRemainingUntil('2027-01-13T12:00:00Z', now)).toBe(3);
    expect(daysRemainingUntil('2027-01-09T12:00:00Z', now)).toBe(0);
    expect(daysRemainingUntil(null, now)).toBe(0);
    expect(daysRemainingUntil('invalida', now)).toBe(0);
  });

  it('fundadora ativa e teste com folga não mostram aviso', () => {
    expect(getSubscriptionNotice({ effectiveStatus: 'active', trialEndsAt: null, graceUntil: null }, now)).toBeNull();
    expect(getSubscriptionNotice({ effectiveStatus: 'trial', trialEndsAt: '2027-01-20T12:00:00Z', graceUntil: null }, now)).toBeNull();
  });

  it('teste acabando (até 3 dias) avisa com dias restantes', () => {
    const notice = getSubscriptionNotice(
      { effectiveStatus: 'trial', trialEndsAt: '2027-01-12T12:00:00Z', graceUntil: null }, now);
    expect(notice).toMatchObject({ kind: 'trial-ending', tone: 'warning', daysRemaining: 2, actionLabel: 'Assinar agora' });
    expect(notice?.message).toContain('Faltam 2 dias');
  });

  it('tolerância avisa a data limite e continua agendando', () => {
    const notice = getSubscriptionNotice(
      { effectiveStatus: 'past_due', trialEndsAt: null, graceUntil: '2027-01-13T12:00:00Z' }, now);
    expect(notice).toMatchObject({ kind: 'past-due', until: '2027-01-13T12:00:00Z', actionLabel: 'Regularizar agora' });
    expect(isSubscriptionBlocking('past_due')).toBe(false);
  });

  it('bloqueado, cancelado e pendente pausam novos agendamentos com mensagem humana', () => {
    for (const effectiveStatus of ['blocked', 'canceled', 'pending'] as const) {
      expect(isSubscriptionBlocking(effectiveStatus)).toBe(true);
      expect(getSubscriptionNotice({ effectiveStatus, trialEndsAt: null, graceUntil: null }, now)?.message)
        .toMatch(/agendamento/i);
    }
    expect(isSubscriptionBlocking('unassigned')).toBe(true);
    expect(isSubscriptionBlocking('trial')).toBe(false);
    expect(isSubscriptionBlocking('active')).toBe(false);
  });

  it('escrita operacional pausa fora de teste, ativo e tolerância (058)', () => {
    expect(canWriteOperationalData('trial')).toBe(true);
    expect(canWriteOperationalData('active')).toBe(true);
    expect(canWriteOperationalData('past_due')).toBe(true);
    expect(canWriteOperationalData('blocked')).toBe(false);
    expect(canWriteOperationalData('canceled')).toBe(false);
    expect(canWriteOperationalData('pending')).toBe(false);
    expect(canWriteOperationalData('unassigned')).toBe(false);
  });

  it('erro da trava de escrita é reconhecido pelo código e pela mensagem', () => {
    expect(isSubscriptionWritePausedError(new Error('BILLING_WRITE_PAUSED'))).toBe(true);
    expect(isSubscriptionWritePausedError({ message: 'BILLING_WRITE_PAUSED' })).toBe(true);
    expect(isSubscriptionWritePausedError(new Error(SUBSCRIPTION_WRITE_PAUSED_MESSAGE))).toBe(true);
    expect(isSubscriptionWritePausedError(new Error('outro erro'))).toBe(false);
    expect(isSubscriptionWritePausedError(null)).toBe(false);
    expect(SUBSCRIPTION_WRITE_PAUSED_MESSAGE).toContain('Assinatura pausada');
    expect(SUBSCRIPTION_WRITE_PAUSED_MESSAGE).toContain('não foi salva');
  });

  it('mensagem de limite sugere upgrade para o Equipe', () => {
    expect(barberLimitMessage('Essencial', 2)).toContain('até 2 barbeiros ativos');
    expect(barberLimitMessage('Essencial', 2)).toContain('plano Equipe');
  });
});


describe('troca de plano proporcional e cancelamento agendado (059)', () => {
  const period = {
    currentPriceCents: 4990, targetPriceCents: 7990,
    periodStartedAt: '2027-01-01T00:00:00Z',
    periodEndsAt: '2027-02-01T00:00:00Z'
  };

  it('upgrade cobra a diferença proporcional ao tempo restante do ciclo', () => {
    // Ciclo de 31 dias, diferença de R$ 30,00.
    expect(prorationAmountCents({ ...period, now: at('2027-01-01T00:00:00Z') })).toBe(3000);
    expect(prorationAmountCents({ ...period, now: at('2027-01-16T12:00:00Z') })).toBe(1500);
    expect(prorationAmountCents({ ...period, now: at('2027-01-31T00:00:00Z') })).toBe(97);
    expect(prorationAmountCents({ ...period, now: at('2027-02-01T00:00:00Z') })).toBeNull();
    expect(prorationAmountCents({
      ...period, currentPriceCents: 7990, targetPriceCents: 4990,
      now: at('2027-01-16T00:00:00Z')
    })).toBeNull();
    // Sem início gravado, o ciclo é o mês anterior ao vencimento.
    expect(prorationAmountCents({
      ...period, periodStartedAt: null, now: at('2027-01-16T12:00:00Z')
    })).toBe(1500);
  });

  it('downgrade só vale na renovação e upgrade pendente não libera teto maior', () => {
    const downgrade = {
      planCode: 'equipe', pendingPlanCode: 'essencial',
      pendingPlanKind: 'downgrade_renewal' as const,
      pendingPlanEffectiveAt: '2027-02-01T00:00:00Z'
    };
    expect(effectivePlanCode({ ...downgrade, now: at('2027-01-31T23:59:59Z') })).toBe('equipe');
    expect(effectivePlanCode({ ...downgrade, now: at('2027-02-01T00:00:00Z') })).toBe('essencial');
    expect(effectivePlanCode({
      planCode: 'essencial', pendingPlanCode: 'equipe',
      pendingPlanKind: 'upgrade_proration',
      pendingPlanEffectiveAt: '2027-02-01T00:00:00Z',
      now: at('2027-01-20T00:00:00Z')
    })).toBe('essencial');
    // Upgrade abaixo do mínimo (076): plano novo só da renovação em diante.
    const upgradeRenewal = {
      planCode: 'essencial', pendingPlanCode: 'equipe',
      pendingPlanKind: 'upgrade_renewal' as const,
      pendingPlanEffectiveAt: '2027-02-01T00:00:00Z'
    };
    expect(effectivePlanCode({ ...upgradeRenewal, now: at('2027-01-31T23:59:59Z') })).toBe('essencial');
    expect(effectivePlanCode({ ...upgradeRenewal, now: at('2027-02-01T00:00:00Z') })).toBe('equipe');
  });

  it('cancelamento mantém acesso até o fim do período, depois tolerância e bloqueio', () => {
    const canceledActive: SubscriptionDates = {
      ...base, status: 'active', currentPeriodEnd: '2027-02-01T00:00:00Z',
      cancelAtPeriodEnd: true, cancellationEffectiveAt: '2027-02-01T00:00:00Z',
      graceUntil: '2027-02-04T00:00:00Z'
    };
    expect(resolveEffectiveSubscriptionStatus(canceledActive, at('2027-01-31T00:00:00Z'))).toBe('active');
    expect(canWriteOperationalData(
      resolveEffectiveSubscriptionStatus(canceledActive, at('2027-01-31T00:00:00Z')))).toBe(true);
    expect(resolveEffectiveSubscriptionStatus(canceledActive, at('2027-02-01T00:00:00Z'))).toBe('past_due');
    expect(resolveEffectiveSubscriptionStatus(canceledActive, at('2027-02-03T23:59:59Z'))).toBe('past_due');
    expect(resolveEffectiveSubscriptionStatus(canceledActive, at('2027-02-04T00:00:00Z'))).toBe('blocked');

    const canceledTrial: SubscriptionDates = {
      ...base, status: 'trialing',
      trialStartedAt: '2027-01-01T00:00:00Z', trialEndsAt: '2027-01-15T00:00:00Z',
      cancelAtPeriodEnd: true, cancellationEffectiveAt: '2027-01-15T00:00:00Z'
    };
    expect(resolveEffectiveSubscriptionStatus(canceledTrial, at('2027-01-14T00:00:00Z'))).toBe('trial');
    expect(resolveEffectiveSubscriptionStatus(canceledTrial, at('2027-01-15T00:00:00Z'))).toBe('past_due');
    expect(resolveEffectiveSubscriptionStatus(canceledTrial, at('2027-01-18T00:00:00Z'))).toBe('blocked');
  });
});
