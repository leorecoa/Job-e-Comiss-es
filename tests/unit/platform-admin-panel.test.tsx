import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  shouldUseLocalFallback: false,
  supabase: { auth: { getSession: mocks.getSession } }
}));

import {
  PlatformAdminPanelView,
  formatAdminMoney,
  type PlatformAdminPanelViewProps
} from '../../components/PlatformAdminPanel';
import {
  getIsSuperAdmin,
  parsePlatformAdminOverview,
  platformAdminErrorMessage,
  type PlatformAdminOverview
} from '../../services/platformAdminRepository';

const shop = {
  id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
  name: 'Barbearia Graças',
  slug: 'barbearia-gracas',
  active: true,
  createdAt: '2026-11-01T12:00:00.000Z',
  ownerUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  ownerName: 'Léo',
  ownerEmail: 'leo@example.test',
  totalUsers: 3, activeUsers: 3, ownerUsers: 1, barberUsers: 2,
  totalBarbers: 2, activeBarbers: 2, totalClients: 40,
  effectiveStatus: 'active' as const,
  subscription: {
    status: 'active', effectiveStatus: 'active' as const,
    planCode: 'essencial', planName: 'Essencial', priceCents: 4990,
    maxBarbers: 2, trialDays: 14, paymentMethod: 'pix',
    createdAt: '2026-12-01T12:00:00.000Z', updatedAt: null,
    trialStartedAt: null, trialEndsAt: null,
    currentPeriodStartedAt: null,
    currentPeriodEndsAt: '2027-01-15T12:00:00.000Z',
    graceUntil: null, canceledAt: null, dataRetentionUntil: null
  }
};

const overview: PlatformAdminOverview = {
  generatedAt: '2026-12-18T12:00:00.000Z',
  admin: { userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', email: 'admin@example.test', displayName: 'Admin' },
  search: '',
  metrics: {
    totalBarbershops: 5, activeBarbershops: 4, totalUsers: 14, activeUsers: 11,
    ownerUsers: 5, barberUsers: 9, totalBarbers: 11, activeBarbers: 9,
    totalClients: 152, totalSubscriptions: 4, mrrCents: 4990,
    mrrAtRiskCents: 4990, trialPotentialCents: 7990,
    newSubscriptions30d: 4, cancellations30d: 1,
    cancellationRatePercent: 25, retentionRatePercent: 75
  },
  statusCounts: {
    unassigned: 1, pending: 0, trial: 1, active: 1, past_due: 1, blocked: 0, canceled: 1
  },
  plans: [
    {
      code: 'essencial', name: 'Essencial', priceCents: 4990, maxBarbers: 2,
      trialDays: 14, subscriptions: 3, activeSubscriptions: 1, mrrCents: 4990
    },
    {
      code: 'equipe', name: 'Equipe', priceCents: 7990, maxBarbers: 5,
      trialDays: 14, subscriptions: 1, activeSubscriptions: 0, mrrCents: 0
    }
  ],
  barbershops: [shop],
  recentSubscriptions: [shop],
  cancellations: [],
  chargesSummary: {
    chargesCount: 3, receivedGrossCents: 4990, receivedNetCents: 4831,
    receivedWithoutNetCount: 0, confirmedGrossCents: 0,
    pendingGrossCents: 7990, overdueGrossCents: 4990,
    feesCents: 159, refundedCents: 0, chargebackGrossCents: 0,
    reconciliationPendingCount: 0
  },
  paymentEvents: [{
    eventId: 'evt_1', eventType: 'PAYMENT_CONFIRMED', result: 'processed',
    processedAt: '2026-12-15T12:00:00.000Z',
    barbershopId: shop.id, barbershopName: shop.name
  }],
  auditLog: [{
    id: 1, adminUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    adminEmail: 'admin@example.test', action: 'overview_viewed',
    targetBarbershopId: null, createdAt: '2026-12-18T12:00:00.000Z'
  }]
};

const viewProps = (patch: Partial<PlatformAdminPanelViewProps> = {}): PlatformAdminPanelViewProps => ({
  overview,
  loading: false,
  error: null,
  forbidden: false,
  search: '',
  onSearchChange: () => undefined,
  onSearchSubmit: () => undefined,
  onRefresh: () => undefined,
  ...patch
});

describe('painel do Super Admin (fase 3)', () => {
  it('mostra MRR, estados, planos com limites, busca, pagamentos, auditoria e legenda', () => {
    const html = renderToStaticMarkup(<PlatformAdminPanelView {...viewProps()} />);
    expect(html).toContain('Super Admin');
    expect(html).toContain('MRR contratado (assinaturas ativas)');
    expect(html).toContain('não é receita em caixa nem lucro');
    expect(html).toContain('Receita das assinaturas');
    expect(html).toContain('Recebido (líquido informado)');
    expect(html).toContain('48,31');
    expect(html).toContain('Taxas e estornos');
    expect(html).toContain('R$');
    expect(html).toContain('49,90');
    expect(html).toContain('Inadimplente (tolerância): 1');
    expect(html).toContain('Em teste grátis: 1');
    expect(html).toContain('Sem assinatura: 1');
    expect(html).toContain('até 5 barbeiros');
    expect(html).toContain('Buscar barbearia, dono, e-mail, plano ou id');
    expect(html).toContain('Barbearia Graças');
    expect(html).toContain('Pagamento confirmado');
    expect(html).toContain('Abriu o painel');
    expect(html).toContain('Legenda — o que cada número e estado significa');
    expect(html).toContain('Somente leitura');
  });

  it('sem permissão mostra só o aviso, sem dado global', () => {
    const html = renderToStaticMarkup(<PlatformAdminPanelView {...viewProps({
      overview: null,
      forbidden: true,
      error: platformAdminErrorMessage('ADMIN_FORBIDDEN')
    })} />);
    expect(html).toContain('não tem acesso à administração');
    expect(html).not.toContain('Barbearia Graças');
    expect(html).not.toContain('MRR contratado');
  });

  it('indisponível (sem migração) explica a ativação e oferece tentar de novo', () => {
    const html = renderToStaticMarkup(<PlatformAdminPanelView {...viewProps({
      overview: null,
      error: platformAdminErrorMessage('ADMIN_UNAVAILABLE')
    })} />);
    expect(html).toContain('ainda não está ativado');
    expect(html).toContain('Tentar novamente');
  });

  it('busca sem resultado tem estado vazio com orientação', () => {
    const html = renderToStaticMarkup(<PlatformAdminPanelView {...viewProps({
      overview: { ...overview, barbershops: [] },
      search: 'nada'
    })} />);
    expect(html).toContain('Nenhuma barbearia encontrada');
  });

  it('formata dinheiro em reais e valida o formato da visão', () => {
    expect(formatAdminMoney(7990)).toContain('79,90');
    expect(formatAdminMoney(null)).toBe('—');
    expect(parsePlatformAdminOverview(overview)).toEqual(overview);
    expect(parsePlatformAdminOverview({ metrics: {} })).toBeNull();
    expect(parsePlatformAdminOverview(null)).toBeNull();
  });

  it('atalho só para super admin: checagem falsa em qualquer falha', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: { access_token: 'token' } } });
    const okFetch = vi.fn(async () => ({
      ok: true, status: 200, json: async () => ({ isSuperAdmin: true })
    })) as unknown as typeof fetch;
    expect(await getIsSuperAdmin(okFetch)).toBe(true);

    const failFetch = vi.fn(async () => { throw new Error('rede'); }) as unknown as typeof fetch;
    expect(await getIsSuperAdmin(failFetch)).toBe(false);
  });
});
