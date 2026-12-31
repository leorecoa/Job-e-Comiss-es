import type { OwnerContext } from './_billingTypes.js';

/**
 * Plano interno de validação de cobrança (migração 071).
 *
 * Existe só para provar a cobrança real de baixo valor (R$ 5,00, mínimo
 * do provedor) pelo fluxo normal de assinatura: checkout, webhook e
 * ativação. Não é plano vendável: assinar exige a variável
 * BILLING_TEST_PLAN_ENABLED=1 no servidor e a barbearia fundadora
 * autorizada abaixo. Sem a variável, o servidor responde plano não
 * vendável e a tela nem mostra o botão. Preços públicos não mudam.
 * Remoção após a validação: cancelar na tela, desligar a variável e
 * migração restaurando a barbearia para founding_partner
 * (docs/billing-asaas.md).
 */

export const BILLING_TEST_PLAN_CODE = 'validacao_cobranca';
export const BILLING_TEST_PLAN_PRICE_CENTS = 500;

/** Barbearia fundadora autorizada a validar a cobrança (nome gravado). */
const BILLING_TEST_PLAN_BARBERSHOP_NAME = 'Leandro Jessé';

export const isBillingTestPlanEnabled = (
  env: Record<string, string | undefined> = process.env
): boolean => env.BILLING_TEST_PLAN_ENABLED?.trim() === '1';

export const canSubscribeBillingTestPlan = (
  context: Pick<OwnerContext, 'barbershop_name' | 'subscription'>,
  env: Record<string, string | undefined> = process.env
): boolean => isBillingTestPlanEnabled(env)
  && context.barbershop_name === BILLING_TEST_PLAN_BARBERSHOP_NAME
  && context.subscription?.plan_code === 'founding_partner';
