import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  BILLING_TEST_PLAN_CODE,
  BILLING_TEST_PLAN_PRICE_CENTS,
  canSubscribeBillingTestPlan,
  isBillingTestPlanEnabled
} from '../../api/billing/_testPlan';
import { OwnerBillingPanelView } from '../../components/OwnerBillingPanel';
import { parseBillingHealth } from '../../services/billingRepository';
import type { TenantSubscriptionState } from '../../services/tenantCommercialRepository';

const founding = {
  barbershop_name: 'Leandro Jessé',
  subscription: { plan_code: 'founding_partner' }
} as Parameters<typeof canSubscribeBillingTestPlan>[0];

describe('plano interno de validação de cobrança (071)', () => {
  it('valor mínimo do provedor, 500 centavos', () => {
    expect(BILLING_TEST_PLAN_CODE).toBe('validacao_cobranca');
    expect(BILLING_TEST_PLAN_PRICE_CENTS).toBe(500);
  });

  it('sem a variável ligada, ninguém assina', () => {
    expect(isBillingTestPlanEnabled({})).toBe(false);
    expect(isBillingTestPlanEnabled({ BILLING_TEST_PLAN_ENABLED: '0' })).toBe(false);
    expect(canSubscribeBillingTestPlan(founding, {})).toBe(false);
  });

  it('com a variável, só a barbearia fundadora autorizada', () => {
    const env = { BILLING_TEST_PLAN_ENABLED: '1' };
    expect(canSubscribeBillingTestPlan(founding, env)).toBe(true);
    expect(canSubscribeBillingTestPlan(
      { ...founding, barbershop_name: 'Outra Barbearia' }, env)).toBe(false);
    expect(canSubscribeBillingTestPlan(
      { ...founding, subscription: { plan_code: 'essencial' } } as typeof founding,
      env)).toBe(false);
    expect(canSubscribeBillingTestPlan(
      { ...founding, subscription: null }, env)).toBe(false);
  });

  it('migração cria o plano interno e só libera a saída de fundadora para ele', () => {
    const sql = readFileSync(
      'supabase/migrations/20260809007100_billing_internal_validation_plan.sql', 'utf8');
    expect(sql).toContain("'validacao_cobranca', 'Validação de cobrança', 500, null, 0");
    expect(sql.match(/p_plan_code <> 'validacao_cobranca'/g)).toHaveLength(2);
    expect(sql).toContain("message = 'BILLING_FOUNDING_PARTNER'");
  });

  it('servidor barra o plano interno fora da exceção e a landing não o mostra', () => {
    const server = readFileSync('api/billing/_subscription.ts', 'utf8');
    expect(server).toContain('canSubscribeBillingTestPlan(context)');
    expect(server).toContain(
      "if (plan.code === BILLING_TEST_PLAN_CODE && !subscribingTestPlan)");
    const landing = readFileSync('components/LandingPage.tsx', 'utf8');
    expect(landing).not.toContain('validacao_cobranca');
    expect(landing).not.toContain('Validação de cobrança');
  });

  it('saúde da cobrança expõe só o booleano de liberação', () => {
    const health = parseBillingHealth({
      ready: true, testPlanAvailable: true
    });
    expect(health?.testPlanAvailable).toBe(true);
    expect(parseBillingHealth({ ready: true })?.testPlanAvailable).toBe(false);
  });

  it('botão de validação só aparece quando o servidor libera', () => {
    const state: TenantSubscriptionState = {
      status: 'active', effectiveStatus: 'active', planCode: 'founding_partner',
      planName: 'Parceiro Fundador', priceCents: null, maxBarbers: null,
      trialEndsAt: null, currentPeriodEnd: null, graceUntil: null,
      paymentMethod: null, canCreateNewAppointments: true,
      evaluatedAt: '2027-01-10T12:00:00Z'
    };
    const props = {
      state, loading: false, loadError: false, activeBarberCount: 2,
      selectedPlan: 'essencial' as const, paymentMethod: 'pix' as const,
      cpfCnpj: '', busyAction: null, confirmingCancel: false,
      feedback: null, invoiceUrl: null,
      onSelectPlan: () => undefined, onPaymentMethodChange: () => undefined,
      onCpfCnpjChange: () => undefined, onSubscribe: () => undefined,
      onChangePlan: () => undefined, onRequestCancel: () => undefined,
      onConfirmCancel: () => undefined, onDismissCancel: () => undefined,
      onRetry: () => undefined
    };
    const hidden = renderToStaticMarkup(<OwnerBillingPanelView {...props} />);
    expect(hidden).not.toContain('Assinar validação de cobrança');
    const shown = renderToStaticMarkup(
      <OwnerBillingPanelView {...props} testPlanAvailable onSubscribeTestPlan={() => undefined} />);
    expect(shown).toContain('Assinar validação de cobrança — R$ 5,00');
    // Fundadora continua sem fluxo de compra dos planos públicos.
    expect(shown).not.toContain('Assinar Essencial');
  });
});
