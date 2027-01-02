import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  OwnerBillingPanelView,
  chargeStatusLabel,
  formatChargeDate,
  subscriptionStateSummary,
  type OwnerBillingPanelViewProps
} from '../../components/OwnerBillingPanel';
import { SubscriptionNoticeBanner } from '../../components/SubscriptionNoticeBanner';
import type { TenantSubscriptionState } from '../../services/tenantCommercialRepository';

const now = new Date('2027-01-10T12:00:00Z');
const baseState: TenantSubscriptionState = {
  status: 'trialing', effectiveStatus: 'trial', planCode: 'essencial', planName: 'Essencial',
  priceCents: 5990, maxBarbers: 2, trialEndsAt: '2027-01-24T12:00:00Z', currentPeriodEnd: null,
  graceUntil: null, paymentMethod: null, canCreateNewAppointments: true,
  evaluatedAt: now.toISOString()
};
const state = (patch: Partial<TenantSubscriptionState>): TenantSubscriptionState => ({
  ...baseState, ...patch
});
const essencial = {
  planCode: 'essencial', planName: 'Essencial', priceCents: 5990, maxBarbers: 2,
  paymentMethod: 'pix' as const
};

const viewProps = (patch: Partial<OwnerBillingPanelViewProps> = {}): OwnerBillingPanelViewProps => ({
  state: baseState,
  loading: false,
  loadError: false,
  activeBarberCount: 2,
  selectedPlan: 'essencial',
  paymentMethod: 'pix',
  cpfCnpj: '',
  busyAction: null,
  confirmingCancel: false,
  feedback: null,
  invoiceUrl: null,
  onSelectPlan: () => undefined,
  onPaymentMethodChange: () => undefined,
  onCpfCnpjChange: () => undefined,
  onSubscribe: () => undefined,
  onChangePlan: () => undefined,
  onRequestCancel: () => undefined,
  onConfirmCancel: () => undefined,
  onDismissCancel: () => undefined,
  onRetry: () => undefined,
  now,
  ...patch
});
const render = (patch: Partial<OwnerBillingPanelViewProps> = {}) =>
  renderToStaticMarkup(<OwnerBillingPanelView {...viewProps(patch)} />);

describe('tela de planos do dono (E3)', () => {
  it('teste do cadastro vê os dois planos e campo de CPF só no ato de assinar', () => {
    const html = render();
    expect(html).toContain('Plano da barbearia');
    expect(html).toContain('Teste grátis do plano Essencial');
    expect(html).toContain('Essencial');
    expect(html).toContain('R$ 59,90');
    expect(html).toContain('1 ou 2 barbeiros');
    expect(html).toContain('Equipe');
    expect(html).toContain('R$ 89,90');
    expect(html).toContain('3 a 5 barbeiros');
    expect(html).toContain('Assine agora e a primeira cobrança só vem no fim do teste');
    expect(html).toContain('Assinar Essencial — cobrar só no fim do teste');
    expect(html).toContain('CPF ou CNPJ do responsável');
    expect(html).toContain('não fica gravado aqui no painel');
    expect(html).toContain('Pix');
    expect(html).toContain('Cartão de crédito');
  });

  it('ciclo anual, fundador vigente, Rede por contato e recursos por plano', () => {
    const html = render({
      selectedCycle: 'annual',
      founderOfferActive: true,
      pricingReady: true
    });
    expect(html).toContain('Anual (10 mensalidades)');
    expect(html).toContain('R$ 499,00');
    expect(html).toContain('R$ 799,00');
    expect(html).toContain('R$ 1.299,00');
    expect(html).toContain('Preço de fundador');
    expect(html).toContain('cancelar perde o preço de fundador');
    expect(html).toContain('Rede');
    expect(html).toContain('Contratação por contato');
    expect(html).toContain('Sem selos de fidelidade, Google Wallet e avaliações do Google.');
    expect(html).toContain('Selos de fidelidade, Google Wallet e avaliações do Google incluídos.');
  });

  it('antes da ativação da nova tabela, assinar pausa com aviso claro', () => {
    const html = render({ pricingReady: false });
    expect(html).toContain('A nova tabela de planos ainda não foi ativada');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Assinar Essencial/);
  });

  it('plano atual mostra o preço contratado e troca agendada o retrato pendente', () => {
    const html = render({
      state: state({
        ...essencial, status: 'active', effectiveStatus: 'active',
        // Contratado a R$ 69,90; preço vigente do Equipe não reajusta a tela.
        planCode: 'equipe', planName: 'Equipe', priceCents: 6990, maxBarbers: 5,
        currentPeriodEnd: '2027-02-01T12:00:00Z',
        pendingPlanCode: 'essencial', pendingPlanKind: 'downgrade_renewal',
        pendingPlanEffectiveAt: '2027-02-01T12:00:00Z',
        pendingPlanPriceCents: 4490
      }),
      selectedPlan: 'equipe',
      activeBarberCount: 3
    });
    expect(html).toContain('R$ 69,90');
    expect(html).toContain('R$ 44,90');
    expect(html).not.toContain('R$ 79,90');
    expect(html).not.toContain('R$ 49,90');
  });

  it('parceira fundadora vê uso gratuito sem fluxo de compra', () => {
    const html = render({
      state: state({
        status: 'active', effectiveStatus: 'active', planCode: 'founding_partner',
        planName: 'Parceiro Fundador', priceCents: null, maxBarbers: null
      }),
      charges: []
    });
    expect(html).toContain('Barbearia parceira fundadora');
    expect(html).toContain('Uso gratuito do piloto, sem cobrança e sem limite de barbeiros');
    expect(html).not.toContain('CPF ou CNPJ do responsável');
    expect(html).not.toContain('Cancelar assinatura');
    expect(html).toContain('nenhuma fatura é gerada');
  });

  it('equipe maior que o plano desabilita o Essencial e recomenda o Equipe', () => {
    const html = render({ activeBarberCount: 4, selectedPlan: 'equipe' });
    expect(html).toContain('Sua equipe tem 4 barbeiros ativos — esse plano não comporta.');
    expect(html).toContain('Para sua equipe');
    expect(html).toContain('Assinar Equipe — cobrar só no fim do teste');
  });

  it('trial mostra dias restantes; ativo mostra próxima cobrança; sem campo de CPF', () => {
    const trial = render({
      state: state({
        ...essencial, status: 'trialing', effectiveStatus: 'trial',
        trialEndsAt: '2027-01-13T12:00:00Z'
      })
    });
    expect(trial).toContain('Teste grátis do plano Essencial — faltam 3 dias');
    expect(trial).toContain('Plano atual');
    expect(trial).not.toContain('CPF ou CNPJ do responsável');
    expect(trial).toContain('Cancelar assinatura');

    const active = render({
      state: state({
        ...essencial, status: 'active', effectiveStatus: 'active',
        currentPeriodEnd: '2027-02-01T12:00:00Z'
      }),
      selectedPlan: 'equipe'
    });
    expect(active).toContain('Plano Essencial ativo');
    expect(active).toContain('Trocar para o plano Equipe');
  });

  it('tolerância, bloqueado, cancelado e pendente têm resumo próprio', () => {
    expect(subscriptionStateSummary(state({
      ...essencial, status: 'active', effectiveStatus: 'past_due',
      graceUntil: '2027-01-13T12:00:00Z'
    }), now).title).toContain('tolerância');
    expect(subscriptionStateSummary(state({
      ...essencial, status: 'active', effectiveStatus: 'blocked',
      canCreateNewAppointments: false
    }), now).detail).toContain('agenda continua visível');
    expect(subscriptionStateSummary(state({
      ...essencial, status: 'canceled', effectiveStatus: 'canceled',
      canCreateNewAppointments: false
    }), now).detail).toContain('30 dias');
    expect(subscriptionStateSummary(state({
      ...essencial, status: 'pending', effectiveStatus: 'pending',
      canCreateNewAppointments: false
    }), now).title).toContain('aguardando pagamento');
  });

  it('cancelado assina de novo sem prometer teste; fatura retornada vira link', () => {
    const html = render({
      state: state({
        ...essencial, status: 'canceled', effectiveStatus: 'canceled',
        canCreateNewAppointments: false
      }),
      invoiceUrl: 'https://www.asaas.com/i/abc'
    });
    expect(html).toContain('Assinatura cancelada');
    expect(html).toContain('>Assinar Essencial</button>');
    expect(html).not.toContain('cobrar só no fim do teste');
    expect(html).toContain('href="https://www.asaas.com/i/abc"');
    expect(html).toContain('Abrir fatura para pagar');
  });

  it('indisponível sem chaves e erro de leitura são elegantes, planos continuam visíveis', () => {
    const html = render({
      loadError: true,
      state: null,
      feedback: {
        tone: 'info',
        message: 'A cobrança ainda não está ativada nesta barbearia. Nada foi cobrado e a agenda segue funcionando normalmente.'
      }
    });
    expect(html).toContain('Não foi possível carregar o estado da assinatura agora');
    expect(html).toContain('ainda não está ativada');
    expect(html).toContain('R$ 59,90');
    expect(html).toContain('Tentar novamente');
  });

  it('alerta de saúde da cobrança aparece no topo quando falta configuração', () => {
    const html = render({
      healthAlert: 'A cobrança ainda não está ativada por completo nesta barbearia. '
        + 'Nada foi cobrado e a agenda segue funcionando normalmente.'
    });
    expect(html).toContain('ainda não está ativada por completo');
    expect(html).toContain('agenda segue funcionando');
    expect(render()).not.toContain('ainda não está ativada por completo');
  });

  it('cancelamento e troca agendados mostram acesso até o fim do período', () => {
    const scheduled = subscriptionStateSummary(state({
      ...essencial, status: 'active', effectiveStatus: 'active',
      currentPeriodEnd: '2027-02-01T12:00:00Z',
      cancelAtPeriodEnd: true, cancellationEffectiveAt: '2027-02-01T12:00:00Z'
    }), now);
    expect(scheduled.detail).toContain('Cancelamento agendado');
    expect(scheduled.detail).toContain('mantém o acesso até o fim do período já pago');
    expect(scheduled.detail).toContain('3 dias de tolerância');

    const downgrade = subscriptionStateSummary(state({
      status: 'active', effectiveStatus: 'active', planCode: 'equipe',
      planName: 'Equipe', priceCents: 7990, maxBarbers: 5, paymentMethod: 'pix',
      currentPeriodEnd: '2027-02-01T12:00:00Z',
      pendingPlanCode: 'essencial', pendingPlanKind: 'downgrade_renewal',
      pendingPlanEffectiveAt: '2027-02-01T12:00:00Z'
    }), now);
    expect(downgrade.detail).toContain('Troca para o plano Essencial agendada');
    expect(downgrade.detail).toContain('sem crédito');

    const upgrade = subscriptionStateSummary(state({
      ...essencial, status: 'active', effectiveStatus: 'active',
      currentPeriodEnd: '2027-02-01T12:00:00Z',
      pendingPlanCode: 'equipe', pendingPlanKind: 'upgrade_proration',
      pendingPlanEffectiveAt: '2027-02-01T12:00:00Z',
      prorationAmountCents: 1500,
      prorationInvoiceUrl: 'https://www.asaas.com/i/diferenca'
    }), now);
    expect(upgrade.detail).toContain('diferença proporcional de R$ 15,00');
    expect(upgrade.detail).toContain('libera assim que o pagamento for confirmado');

    const upgradeRenewal = subscriptionStateSummary(state({
      ...essencial, status: 'active', effectiveStatus: 'active',
      currentPeriodEnd: '2027-02-01T12:00:00Z',
      pendingPlanCode: 'equipe', pendingPlanKind: 'upgrade_renewal',
      pendingPlanEffectiveAt: '2027-02-01T12:00:00Z',
      pendingPlanPriceCents: 7990
    }), now);
    expect(upgradeRenewal.detail).toContain('Upgrade para o plano Equipe agendado');
    expect(upgradeRenewal.detail).toContain('sem cobrança extra agora');
    expect(upgradeRenewal.detail).toContain('menor que R$ 5,00');
    expect(upgradeRenewal.detail).toContain('vale o plano atual');

    const html = render({
      state: state({
        ...essencial, status: 'active', effectiveStatus: 'active',
        currentPeriodEnd: '2027-02-01T12:00:00Z',
        cancelAtPeriodEnd: true, cancellationEffectiveAt: '2027-02-01T12:00:00Z'
      }),
      onUndoCancel: () => undefined
    });
    expect(html).toContain('Manter assinatura');
  });

  it('confirmação de cancelamento explica o efeito antes de cancelar', () => {
    const html = render({
      state: state({ ...essencial, status: 'active', effectiveStatus: 'active' }),
      confirmingCancel: true
    });
    expect(html).toContain('Cancelar mesmo?');
    expect(html).toContain('mantém o acesso até o fim do período já pago');
    expect(html).toContain('Sim, cancelar');
  });
});

describe('aplicativo Android sem condução a pagamento', () => {
  it('mostra estado e histórico para consulta, sem planos, preços ou fatura', () => {
    const html = render({
      hidePurchaseFlow: true,
      state: state({
        ...essencial, status: 'active', effectiveStatus: 'blocked',
        canCreateNewAppointments: false
      }),
      invoiceUrl: 'https://www.asaas.com/i/abc',
      charges: [{
        id: 'pay_1', dueDate: '2027-01-31', paymentDate: null, valueCents: 4990,
        status: 'PENDING', billingType: 'PIX', invoiceUrl: 'https://www.asaas.com/i/abc'
      }]
    });
    expect(html).toContain('Plano da barbearia');
    expect(html).toContain('apenas para consulta neste aplicativo');
    expect(html).toContain('novos agendamentos pausados');
    expect(html).toContain('Histórico de cobranças');
    expect(html).not.toContain('R$ 49,90');
    expect(html).not.toContain('Assinar');
    expect(html).not.toContain('CPF ou CNPJ');
    expect(html).not.toContain('asaas.com');
    expect(html).not.toContain('Ver fatura');
    expect(html).not.toContain('Cancelar assinatura');
  });

  it('banner no aplicativo não mostra botão nem condução', () => {
    const html = renderToStaticMarkup(
      <SubscriptionNoticeBanner
        effectiveStatus="blocked" trialEndsAt={null} graceUntil={null} now={now}
        onAction={() => undefined} hidePurchaseFlow
      />
    );
    expect(html).toContain('Novos agendamentos pausados');
    expect(html).not.toContain('Regularizar');
    expect(html).not.toContain('<button');
  });
});

describe('banner de avisos (E3)', () => {
  const banner = (patch: Partial<React.ComponentProps<typeof SubscriptionNoticeBanner>>) =>
    renderToStaticMarkup(
      <SubscriptionNoticeBanner
        effectiveStatus="unassigned" trialEndsAt={null} graceUntil={null} now={now} {...patch}
      />
    );

  it('em dia não mostra nada; sem assinatura avisa', () => {
    expect(banner({ effectiveStatus: 'active' })).toBe('');
    expect(banner({})).toContain('Assinatura não encontrada');
  });

  it('trial acabando, tolerância e bloqueado avisam com botão para o dono', () => {
    const trial = banner({
      effectiveStatus: 'trial', trialEndsAt: '2027-01-12T12:00:00Z', onAction: () => undefined
    });
    expect(trial).toContain('Seu teste grátis está acabando');
    expect(trial).toContain('Assinar agora');

    const grace = banner({
      effectiveStatus: 'past_due', graceUntil: '2027-01-13T12:00:00Z', onAction: () => undefined
    });
    expect(grace).toContain('tolerância');
    expect(grace).toContain('Regularize até');
    expect(grace).toContain('Regularizar agora');

    const blocked = banner({ effectiveStatus: 'blocked', onAction: () => undefined });
    expect(blocked).toContain('Novos agendamentos pausados');
    expect(blocked).toContain('agenda continua visível');
  });

  it('barbeiro vê o aviso sem botão e com orientação de pedir ao dono', () => {
    const html = banner({ effectiveStatus: 'blocked' });
    expect(html).toContain('Peça ao dono da barbearia para regularizar');
    expect(html).not.toContain('Regularizar agora');
  });
});

describe('histórico de cobranças do dono (fase 2)', () => {
  it('lista cobranças com valor, vencimento, estado em português e fatura', () => {
    const html = render({
      state: state({ ...essencial, status: 'active', effectiveStatus: 'active' }),
      charges: [
        {
          id: 'pay_2', dueDate: '2027-01-31', paymentDate: null, valueCents: 4990,
          status: 'PENDING', billingType: 'PIX', invoiceUrl: 'https://www.asaas.com/i/abc'
        },
        {
          id: 'pay_1', dueDate: '2026-12-31', paymentDate: '2026-12-30', valueCents: 4990,
          status: 'RECEIVED', billingType: 'CREDIT_CARD', invoiceUrl: null
        },
        {
          id: 'pay_0', dueDate: '2026-11-30', paymentDate: null, valueCents: 4990,
          status: 'OVERDUE', billingType: 'PIX', invoiceUrl: null
        }
      ]
    });
    expect(html).toContain('Histórico de cobranças');
    expect(html).toContain('R$');
    expect(html).toContain('49,90');
    expect(html).toContain('vencimento 31/01/2027');
    expect(html).toContain('Aguardando pagamento');
    expect(html).toContain('Ver fatura');
    expect(html).toContain('pago em 30/12/2026');
    expect(html).toContain('Pago');
    expect(html).toContain('Vencida');
    expect(html).toContain('Cartão de crédito');
  });

  it('sem cobranças mostra estado vazio com orientação; indisponível oculta a seção', () => {
    const empty = render({ charges: [] });
    expect(empty).toContain('Histórico de cobranças');
    expect(empty).toContain('Nenhuma cobrança ainda.');
    expect(render({ charges: null })).not.toContain('Histórico de cobranças');
    expect(chargeStatusLabel('CHARGEBACK_DISPUTE')).toBe('Em análise');
    expect(formatChargeDate('2027-02-05')).toBe('05/02/2027');
  });
});

