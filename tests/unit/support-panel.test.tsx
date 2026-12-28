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
  SupportPanelView,
  type SupportPanelViewProps
} from '../../components/SupportPanel';
import {
  getSupportRole,
  parseSupportDetail,
  parseSupportOverview,
  supportErrorMessage,
  type SupportDetail,
  type SupportOverview
} from '../../services/supportRepository';

const shop = {
  id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
  name: 'Barbearia Graças',
  slug: 'barbearia-gracas',
  active: false,
  createdAt: '2026-11-01T12:00:00.000Z',
  ownerUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  ownerName: 'Léo',
  ownerEmail: 'leo@example.test',
  totalUsers: 2,
  activeUsers: 1,
  ownerUsers: 1,
  barberUsers: 1,
  totalBarbers: 2,
  activeBarbers: 1,
  pendingInvitations: 0,
  expiredInvitations: 1,
  effectiveStatus: 'blocked' as const,
  subscription: {
    status: 'past_due',
    effectiveStatus: 'blocked' as const,
    planCode: 'essencial',
    planName: 'Essencial',
    trialEndsAt: null,
    currentPeriodEndsAt: '2026-12-10T12:00:00.000Z',
    graceUntil: '2026-12-13T12:00:00.000Z',
    canceledAt: null,
    dataRetentionUntil: null,
    updatedAt: null
  }
};

const overview: SupportOverview = {
  generatedAt: '2026-12-18T12:00:00.000Z',
  staff: {
    userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    email: 'suporte@example.test',
    role: 'support',
    displayName: 'Suporte'
  },
  search: '',
  barbershops: [shop],
  recentActions: [{
    id: 7,
    actorEmail: 'suporte@example.test',
    action: 'support_note_added',
    targetBarbershopId: shop.id,
    targetBarbershopName: shop.name,
    createdAt: '2026-12-18T12:00:00.000Z'
  }]
};

const detail: SupportDetail = {
  generatedAt: '2026-12-18T12:00:00.000Z',
  staff: { userId: overview.staff.userId, email: 'suporte@example.test', role: 'support' },
  barbershop: shop,
  users: [{
    id: shop.ownerUserId,
    displayName: 'Léo',
    role: 'owner',
    active: false,
    barberId: null,
    barberName: null,
    email: 'leo@example.test',
    emailConfirmedAt: null,
    lastSignInAt: null,
    bannedUntil: null,
    createdAt: shop.createdAt
  }],
  barbers: [{
    id: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
    name: 'Gabriel',
    active: true,
    linkedUserId: null,
    linkedEmail: null,
    linkedActive: null
  }],
  invitations: [{
    id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
    barberId: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
    barberName: 'Gabriel',
    recipientEmail: 'gabriel@example.test',
    createdAt: '2026-12-14T12:00:00.000Z',
    expiresAt: '2026-12-16T12:00:00.000Z',
    acceptedAt: null,
    revokedAt: null,
    state: 'expired'
  }],
  notes: [{
    id: 3,
    body: 'Cliente ligou sobre o acesso.',
    authorEmail: 'suporte@example.test',
    authorRole: 'support',
    createdAt: '2026-12-18T12:00:00.000Z'
  }],
  history: [{
    id: 8,
    actorEmail: 'suporte@example.test',
    action: 'support_shop_viewed',
    targetBarbershopId: shop.id,
    targetBarbershopName: shop.name,
    createdAt: '2026-12-18T12:00:00.000Z'
  }],
  issues: [
    {
      code: 'barbershop_inactive',
      severity: 'danger',
      label: 'Barbearia inativa',
      detail: 'A barbearia está desativada. O suporte pode reativar com motivo registrado.',
      targetType: 'barbershop',
      targetId: shop.id
    },
    {
      code: 'subscription_blocked',
      severity: 'danger',
      label: 'Assinatura bloqueada por inadimplência',
      detail: 'O suporte não desbloqueia assinatura: oriente o proprietário a regularizar o pagamento.',
      targetType: null,
      targetId: null
    }
  ]
};

const baseProps: SupportPanelViewProps = {
  overview,
  detail,
  loading: false,
  detailLoading: false,
  acting: false,
  error: null,
  forbidden: false,
  notice: null,
  search: '',
  noteDraft: '',
  resentLink: null,
  pendingUnblock: null,
  unblockReason: '',
  pendingResend: null,
  onSearchChange: () => undefined,
  onSearchSubmit: () => undefined,
  onRefresh: () => undefined,
  onSelectShop: () => undefined,
  onNoteDraftChange: () => undefined,
  onAddNote: () => undefined,
  onAskUnblock: () => undefined,
  onUnblockReasonChange: () => undefined,
  onConfirmUnblock: () => undefined,
  onCancelUnblock: () => undefined,
  onAskResend: () => undefined,
  onConfirmResend: () => undefined,
  onCancelResend: () => undefined
};

const render = (props: Partial<SupportPanelViewProps> = {}) =>
  renderToStaticMarkup(<SupportPanelView {...baseProps} {...props} />);

describe('painel de suporte (fase 4)', () => {
  it('mostra papel, barbearia, diagnóstico, convite, observação e histórico', () => {
    const html = render();
    expect(html).toContain('Suporte');
    expect(html).toContain('Você está como Suporte (suporte@example.test)');
    expect(html).toContain('Barbearia Graças');
    expect(html).toContain('Bloqueada');
    expect(html).toContain('Diagnóstico de acesso');
    expect(html).toContain('Barbearia inativa');
    expect(html).toContain('Reativar…');
    expect(html).toContain('não desbloqueia assinatura');
    expect(html).toContain('gabriel@example.test');
    expect(html).toContain('Reenviar convite…');
    expect(html).toContain('Cliente ligou sobre o acesso.');
    expect(html).toContain('Histórico de ações');
    expect(html).toContain('Abriu o detalhe da barbearia');
    expect(html).not.toMatch(/R\$|price_cents/i);
  });

  it('legenda distingue Administrador, Suporte, Dono e barbeiro', () => {
    const html = render();
    expect(html).toContain('Legenda — quem pode o quê');
    expect(html).toContain('Administrador');
    expect(html).toContain('Dono e barbeiro');
    expect(html).toContain('O suporte nunca');
    expect(html).toContain('apaga dados ou concede acesso de administrador');
  });

  it('desbloqueio pede confirmação com motivo antes de executar', () => {
    const html = render({
      pendingUnblock: {
        targetType: 'barbershop',
        targetId: shop.id,
        label: 'Barbearia inativa'
      }
    });
    expect(html).toContain('Confirmar desbloqueio operacional');
    expect(html).toContain('Motivo do desbloqueio');
    expect(html).toContain('Confirmar reativação');
    expect(html).toContain('disabled');
  });

  it('reenvio pede confirmação e link novo aparece uma vez', () => {
    const confirming = render({ pendingResend: detail.invitations[0] });
    expect(confirming).toContain('Confirmar reenvio de convite');
    expect(confirming).toContain('link anterior deixará de funcionar');

    const resent = render({
      resentLink: 'https://example.test/convite#token=abc'
    });
    expect(resent).toContain('Link do convite reenviado');
    expect(resent).toContain('vale por 48 horas');
    expect(resent).toContain('Copiar link');
    expect(resent).toContain('Ocultar link');

    const expired = render({
      resentLink: 'https://example.test/convite#token=<redacted>',
      resentLinkExpiresAt: '2020-01-01T00:00:00.000Z'
    });
    expect(expired).toContain('prazo deste link venceu');
    expect(expired).not.toContain('token=abc');
  });

  it('sem permissão mostra só o aviso, sem dado de barbearia', () => {
    const html = render({
      overview: null,
      detail: null,
      forbidden: true,
      error: 'Esta conta não tem acesso ao suporte do sistema.'
    });
    expect(html).toContain('não tem acesso ao suporte');
    expect(html).not.toContain('Barbearia Graças');
    expect(html).not.toContain('leo@example.test');
  });
});

describe('repositório de suporte (fase 4)', () => {
  it('valida formato e traduz erros/conflitos em pt-BR', () => {
    expect(parseSupportOverview(overview)).toBe(overview);
    expect(parseSupportOverview({ staff: { role: 'owner' }, barbershops: [] })).toBeNull();
    expect(parseSupportDetail(detail)).toBe(detail);
    expect(parseSupportDetail({ staff: {}, barbershop: {} })).toBeNull();
    expect(supportErrorMessage('SUPPORT_FORBIDDEN')).toMatch(/não tem acesso/);
    expect(supportErrorMessage('SUPPORT_CONFLICT', 'plan_barber_limit'))
      .toMatch(/limite de barbeiros do plano/);
    expect(supportErrorMessage('SUPPORT_CONFLICT', 'already_accepted'))
      .toMatch(/já foi aceito/);
  });

  it('papel só vem do servidor; falha vira null (sem atalho)', async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { access_token: 'token-teste' } }
    });
    const asSupport = vi.fn(async () => new Response(
      JSON.stringify({ role: 'support' }), { status: 200 }
    ));
    expect(await getSupportRole(asSupport as unknown as typeof fetch)).toBe('support');

    const unavailable = vi.fn(async () => new Response(
      JSON.stringify({ code: 'SUPPORT_UNAVAILABLE' }), { status: 503 }
    ));
    expect(await getSupportRole(unavailable as unknown as typeof fetch)).toBeNull();
  });
});
