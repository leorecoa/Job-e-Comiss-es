import { describe, expect, it } from 'vitest';
import {
  canCreateNewAppointments, dataRetentionUntil, graceUntil, isWithinBarberLimit,
  maxBarbersForPlan, planForBarberCount, resolveEffectiveSubscriptionStatus,
  SUBSCRIPTION_PLANS, trialEndsAt, type SubscriptionDates
} from '../../utils/subscription';

const base: SubscriptionDates = {
  status: null, trialStartedAt: null, trialEndsAt: null, currentPeriodEnd: null, graceUntil: null
};
const at = (iso: string) => new Date(iso);

describe('planos aprovados', () => {
  it('Essencial R$ 49,90 até 2 barbeiros e Equipe R$ 79,90 até 5, teste de 14 dias', () => {
    expect(SUBSCRIPTION_PLANS.essencial).toMatchObject({ priceCents: 4990, maxBarbers: 2, trialDays: 14 });
    expect(SUBSCRIPTION_PLANS.equipe).toMatchObject({ priceCents: 7990, maxBarbers: 5, trialDays: 14 });
  });

  it('limite de barbeiros por plano, nas fronteiras', () => {
    expect(isWithinBarberLimit('essencial', 1)).toBe(true);
    expect(isWithinBarberLimit('essencial', 2)).toBe(true);
    expect(isWithinBarberLimit('essencial', 3)).toBe(false);
    expect(isWithinBarberLimit('equipe', 5)).toBe(true);
    expect(isWithinBarberLimit('equipe', 6)).toBe(false);
    expect(maxBarbersForPlan('founding_partner')).toBeNull();
    expect(isWithinBarberLimit('founding_partner', 99)).toBe(true);
    expect(planForBarberCount(2)).toBe('essencial');
    expect(planForBarberCount(3)).toBe('equipe');
    expect(planForBarberCount(6)).toBeNull();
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

  it('sem assinatura é unassigned (grandfather) e pode agendar', () => {
    const effective = resolveEffectiveSubscriptionStatus(base, at('2027-01-01T00:00:00Z'));
    expect(effective).toBe('unassigned');
    expect(canCreateNewAppointments(effective)).toBe(true);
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
