import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAccessIssues,
  buildSupportDetail,
  buildSupportOverview
} from '../../api/support/_support';
import { POST as actionHandler, parseSupportAction } from '../../api/support/_action';
import { GET as detailHandler } from '../../api/support/_barbershop';
import { GET as overviewHandler } from '../../api/support/_overview';
import { GET as sessionHandler } from '../../api/support/_session';

const SUPPORT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const SHOP_A = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const SHOP_B = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
const INVITE_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
const NOW = new Date('2026-12-18T12:00:00.000Z');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const routeFetch = (routes: Record<string, (init?: RequestInit) => Response>) => {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input);
    for (const [fragment, handler] of Object.entries(routes)) {
      if (url.includes(fragment)) return handler(init);
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
};

const shopPayload = (overrides: Record<string, unknown> = {}) => ({
  id: SHOP_A,
  name: 'Barbearia Graças',
  slug: 'barbearia-gracas',
  active: true,
  created_at: '2026-11-01T12:00:00.000Z',
  owner_user_id: OWNER_ID,
  owner_name: 'Léo',
  owner_email: 'leo@example.test',
  total_users: 2,
  active_users: 1,
  owner_users: 1,
  barber_users: 1,
  total_barbers: 2,
  active_barbers: 1,
  pending_invitations: 0,
  expired_invitations: 1,
  subscription: {
    status: 'past_due',
    effective_status: 'blocked',
    plan_code: 'essencial',
    plan_name: 'Essencial',
    trial_ends_at: null,
    current_period_ends_at: '2026-12-10T12:00:00.000Z',
    grace_until: '2026-12-13T12:00:00.000Z',
    canceled_at: null,
    data_retention_until: null,
    updated_at: '2026-12-13T12:00:00.000Z'
  },
  ...overrides
});

const overviewPayload = {
  status: 'ok',
  generated_at: NOW.toISOString(),
  staff: {
    user_id: SUPPORT_ID, email: 'suporte@example.test',
    role: 'support', display_name: 'Suporte'
  },
  barbershops: [
    shopPayload(),
    shopPayload({
      id: SHOP_B, name: 'Studio Norte', slug: 'studio-norte',
      owner_email: 'maria@example.test', subscription: null
    })
  ],
  recent_actions: [{
    id: 7, actor_email: 'suporte@example.test', action: 'support_note_added',
    target_barbershop_id: SHOP_A, target_barbershop_name: 'Barbearia Graças',
    metadata: { actor_role: 'support' }, created_at: NOW.toISOString()
  }]
};

const detailPayload = {
  status: 'ok',
  generated_at: NOW.toISOString(),
  staff: { user_id: SUPPORT_ID, email: 'suporte@example.test', role: 'support' },
  barbershop: shopPayload({ active: false }),
  users: [
    {
      id: OWNER_ID, display_name: 'Léo', role: 'owner', active: false,
      barber_id: null, barber_name: null, email: 'leo@example.test',
      email_confirmed_at: null, last_sign_in_at: null, banned_until: null,
      created_at: '2026-11-01T12:00:00.000Z'
    },
    {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', display_name: 'Gabriel',
      role: 'barber', active: true, barber_id: null, barber_name: null,
      email: 'gabriel@example.test',
      email_confirmed_at: '2026-11-02T12:00:00.000Z',
      last_sign_in_at: '2026-12-17T12:00:00.000Z', banned_until: null,
      created_at: '2026-11-02T12:00:00.000Z'
    }
  ],
  barbers: [
    {
      id: 'ffffffff-ffff-4fff-8fff-fffffffffff2', name: 'Gabriel',
      active: true, linked_user_id: null, linked_email: null, linked_active: null
    },
    {
      id: 'ffffffff-ffff-4fff-8fff-fffffffffff3', name: 'Rafa',
      active: false, linked_user_id: null, linked_email: null, linked_active: null
    }
  ],
  invitations: [{
    id: INVITE_ID,
    barber_id: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
    barber_name: 'Gabriel',
    recipient_email: 'gabriel@example.test',
    created_at: '2026-12-14T12:00:00.000Z',
    expires_at: '2026-12-16T12:00:00.000Z',
    accepted_at: null,
    revoked_at: null
  }],
  notes: [{
    id: 3, body: 'Cliente ligou sobre o acesso.',
    author_email: 'suporte@example.test', author_role: 'support',
    created_at: NOW.toISOString()
  }],
  history: [{
    id: 8, actor_email: 'suporte@example.test', action: 'support_shop_viewed',
    metadata: { actor_role: 'support' }, created_at: NOW.toISOString()
  }]
};

const get = (path: string, withSession = true) => new Request(
  `https://example.test${path}`,
  { method: 'GET', headers: withSession ? { authorization: 'Bearer token-teste' } : {} }
);

const postAction = (body: unknown, withSession = true) => new Request(
  'https://example.test/api/support/action',
  {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(withSession ? { authorization: 'Bearer token-teste' } : {})
    },
    body: JSON.stringify(body)
  }
);

describe('suporte — payload e diagnóstico (fase 4)', () => {
  it('visão de suporte não carrega preço, pagamento nem cliente', () => {
    const overview = buildSupportOverview(overviewPayload, '');
    expect(overview).not.toBeNull();
    expect(overview!.staff.role).toBe('support');
    expect(overview!.barbershops).toHaveLength(2);
    expect(overview!.barbershops[0].effectiveStatus).toBe('blocked');
    expect(overview!.barbershops[1].effectiveStatus).toBe('unassigned');
    const serialized = JSON.stringify(overview);
    expect(serialized).not.toMatch(/price|mrr|payment|client|asaas/i);
  });

  it('busca filtra por nome sem acento e por e-mail do dono', () => {
    expect(buildSupportOverview(overviewPayload, 'graças')!.barbershops
      .map((shop) => shop.id)).toEqual([SHOP_A]);
    expect(buildSupportOverview(overviewPayload, 'maria@example')!.barbershops
      .map((shop) => shop.id)).toEqual([SHOP_B]);
  });

  it('payload sem papel de plataforma não vira visão', () => {
    expect(buildSupportOverview({ status: 'forbidden' }, '')).toBeNull();
    expect(buildSupportOverview(
      { ...overviewPayload, staff: { ...overviewPayload.staff, role: 'owner' } }, ''
    )).toBeNull();
    expect(buildSupportDetail({ status: 'not_found' })).toBeNull();
  });

  it('diagnóstico aponta bloqueios e o que o suporte pode corrigir', () => {
    const detail = buildSupportDetail(detailPayload, NOW)!;
    const codes = detail.issues.map((issue) => issue.code);
    expect(codes).toContain('barbershop_inactive');
    expect(codes).toContain('subscription_blocked');
    expect(codes).toContain('profile_inactive');
    expect(codes).toContain('email_unconfirmed');
    expect(codes).toContain('barber_user_unlinked');
    expect(codes).toContain('barber_without_login');
    expect(codes).toContain('barber_inactive');
    expect(codes).toContain('invitation_expired');
    expect(detail.invitations[0].state).toBe('expired');

    const unblockable = detail.issues.filter((issue) => issue.targetType !== null);
    expect(unblockable.map((issue) => issue.targetType).sort())
      .toEqual(['barber', 'barbershop', 'profile']);
    const blocked = detail.issues.find((issue) => issue.code === 'subscription_blocked')!;
    expect(blocked.targetType).toBeNull();
    expect(blocked.detail).toMatch(/não desbloqueia assinatura/);
  });

  it('barbearia saudável gera diagnóstico limpo', () => {
    const healthy = buildSupportDetail({
      ...detailPayload,
      barbershop: shopPayload({
        subscription: {
          status: 'active', effective_status: 'active', plan_code: 'essencial',
          plan_name: 'Essencial', trial_ends_at: null,
          current_period_ends_at: '2027-01-15T12:00:00.000Z',
          grace_until: null, canceled_at: null, data_retention_until: null,
          updated_at: null
        }
      }),
      users: [{
        id: OWNER_ID, display_name: 'Léo', role: 'owner', active: true,
        barber_id: null, barber_name: null, email: 'leo@example.test',
        email_confirmed_at: '2026-11-01T12:00:00.000Z',
        last_sign_in_at: NOW.toISOString(), banned_until: null,
        created_at: '2026-11-01T12:00:00.000Z'
      }],
      barbers: [],
      invitations: []
    }, NOW)!;
    expect(healthy.issues.map((issue) => issue.code)).toEqual(['no_issue_found']);
    expect(buildAccessIssues(healthy, NOW)).toHaveLength(1);
  });
});

describe('suporte — ações permitidas são uma lista fechada (fase 4)', () => {
  it('aceita só observação, reenvio confirmado e desbloqueio com motivo', () => {
    expect(parseSupportAction({ action: 'add_note', barbershopId: SHOP_A, body: ' ok ' }))
      .toEqual({ action: 'add_note', barbershopId: SHOP_A, body: 'ok' });
    expect(parseSupportAction(
      { action: 'resend_invitation', invitationId: INVITE_ID, confirm: true }
    )).not.toBeNull();
    expect(parseSupportAction({
      action: 'unblock', barbershopId: SHOP_A, targetType: 'profile',
      targetId: OWNER_ID, reason: 'Cliente pediu por telefone', confirm: true
    })).not.toBeNull();
  });

  it('recusa financeiro, exclusão, privilégio e ação sem confirmação/motivo', () => {
    const forbidden = [
      { action: 'delete_barbershop', barbershopId: SHOP_A, confirm: true },
      { action: 'delete_clients', barbershopId: SHOP_A, confirm: true },
      { action: 'refund', barbershopId: SHOP_A, amount: 4990, confirm: true },
      { action: 'change_plan', barbershopId: SHOP_A, planCode: 'equipe', confirm: true },
      { action: 'unblock_subscription', barbershopId: SHOP_A, confirm: true },
      { action: 'grant_super_admin', userId: OWNER_ID, confirm: true },
      { action: 'grant_support', userId: OWNER_ID, confirm: true },
      { action: 'resend_invitation', invitationId: INVITE_ID },
      { action: 'unblock', barbershopId: SHOP_A, targetType: 'subscription', targetId: SHOP_A, reason: 'liberar', confirm: true },
      { action: 'unblock', barbershopId: SHOP_A, targetType: 'profile', targetId: OWNER_ID, confirm: true },
      { action: 'unblock', barbershopId: SHOP_A, targetType: 'profile', targetId: OWNER_ID, reason: 'x', confirm: true },
      { action: 'add_note', barbershopId: SHOP_A, body: '   ' }
    ];
    for (const body of forbidden) {
      expect(parseSupportAction(body)).toBeNull();
    }
  });
});

describe('suporte — endpoints (fase 4)', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it('sem sessão é 401 em tudo e não chama RPC de suporte', async () => {
    routeFetch({ '/auth/v1/user': () => json({}, 401) });
    expect((await overviewHandler(get('/api/support/overview', false))).status).toBe(401);
    expect((await detailHandler(get(`/api/support/barbershop?id=${SHOP_A}`, false))).status)
      .toBe(401);
    expect((await sessionHandler(get('/api/support/session', false))).status).toBe(401);
    expect((await actionHandler(postAction(
      { action: 'add_note', barbershopId: SHOP_A, body: 'oi' }, false
    ))).status).toBe(401);
    expect(vi.mocked(fetch).mock.calls
      .some(([url]) => String(url).includes('platform_support'))).toBe(false);
  });

  it('proprietário comum é 403 sem dado nenhum (isolamento)', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: OWNER_ID, email: 'leo@example.test' }),
      'platform_staff_role': () => json(null),
      'platform_support_overview': () => json({ status: 'forbidden' }),
      'platform_support_barbershop': () => json({ status: 'forbidden' }),
      'platform_support_add_note': () => json({ status: 'forbidden' })
    });
    const overview = await overviewHandler(get('/api/support/overview'));
    expect(overview.status).toBe(403);
    expect(await overview.json()).toEqual({ code: 'SUPPORT_FORBIDDEN' });

    expect((await detailHandler(get(`/api/support/barbershop?id=${SHOP_A}`))).status).toBe(403);
    expect((await actionHandler(postAction(
      { action: 'add_note', barbershopId: SHOP_A, body: 'tentativa' }
    ))).status).toBe(403);

    const session = await sessionHandler(get('/api/support/session'));
    expect(await session.json()).toEqual({ role: null });
  });

  it('suporte consulta lista e detalhe; identidade vem só da sessão', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: SUPPORT_ID, email: 'suporte@example.test' }),
      'platform_staff_role': () => json('support'),
      'platform_support_overview': () => json(overviewPayload),
      'platform_support_barbershop': () => json(detailPayload)
    });
    const overview = await overviewHandler(
      get(`/api/support/overview?q=norte&userId=${OWNER_ID}`)
    );
    expect(overview.status).toBe(200);
    const overviewBody = await overview.json();
    expect(overviewBody.barbershops.map((shop: { id: string }) => shop.id)).toEqual([SHOP_B]);

    const rpcCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).includes('platform_support_overview'));
    expect(JSON.parse(String(rpcCall?.[1]?.body))).toEqual({
      p_user_id: SUPPORT_ID, p_search: 'norte'
    });

    const detail = await detailHandler(get(`/api/support/barbershop?id=${SHOP_A}`));
    expect(detail.status).toBe(200);
    const detailBody = await detail.json();
    expect(detailBody.notes).toHaveLength(1);
    expect(detailBody.history[0].action).toBe('support_shop_viewed');
    expect(JSON.stringify(detailBody)).not.toMatch(/price_cents|asaas_|cus_|sub_/i);

    const session = await sessionHandler(get('/api/support/session'));
    expect(await session.json()).toEqual({ role: 'support' });
  });

  it('ação proibida é 400 antes do banco; observação válida passa', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: SUPPORT_ID, email: 'suporte@example.test' }),
      'platform_support_add_note': () => json({ status: 'ok', note: { id: 9 } })
    });
    const forbidden = await actionHandler(postAction(
      { action: 'delete_clients', barbershopId: SHOP_A, confirm: true }
    ));
    expect(forbidden.status).toBe(400);
    expect(await forbidden.json()).toEqual({ code: 'SUPPORT_ACTION_NOT_ALLOWED' });
    expect(vi.mocked(fetch).mock.calls
      .some(([url]) => String(url).includes('platform_support'))).toBe(false);

    const note = await actionHandler(postAction(
      { action: 'add_note', barbershopId: SHOP_A, body: 'Atendimento registrado.' }
    ));
    expect(note.status).toBe(200);
    expect(await note.json()).toEqual({ action: 'add_note', ok: true });
  });

  it('reenvio devolve o token uma vez; conflito vira 409 com motivo', async () => {
    let calls = 0;
    routeFetch({
      '/auth/v1/user': () => json({ id: SUPPORT_ID, email: 'suporte@example.test' }),
      'platform_support_resend_invitation': () => {
        calls += 1;
        return calls === 1
          ? json({
            status: 'ok', invitation_id: INVITE_ID, barbershop_id: SHOP_A,
            recipient_email: 'gabriel@example.test',
            token: 'a'.repeat(64), expires_at: '2026-12-20T12:00:00.000Z'
          })
          : json({ status: 'conflict', reason: 'already_accepted' });
      }
    });
    const resent = await actionHandler(postAction(
      { action: 'resend_invitation', invitationId: INVITE_ID, confirm: true }
    ));
    expect(resent.status).toBe(200);
    const body = await resent.json();
    expect(body.token).toHaveLength(64);
    expect(body.recipientEmail).toBe('gabriel@example.test');

    const conflict = await actionHandler(postAction(
      { action: 'resend_invitation', invitationId: INVITE_ID, confirm: true }
    ));
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual(
      { code: 'SUPPORT_CONFLICT', reason: 'already_accepted' }
    );
  });

  it('sem a migração 048 degrada para 503 e papel null, sem quebrar', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: SUPPORT_ID, email: 'suporte@example.test' }),
      'platform_staff_role': () => json({ message: 'function not found' }, 404),
      'platform_support_overview': () => json({ message: 'function not found' }, 404),
      'platform_support_barbershop': () => json({ message: 'function not found' }, 404),
      'platform_support_unblock': () => json({ message: 'function not found' }, 404)
    });
    expect((await overviewHandler(get('/api/support/overview'))).status).toBe(503);
    expect((await detailHandler(get(`/api/support/barbershop?id=${SHOP_A}`))).status).toBe(503);
    expect((await actionHandler(postAction({
      action: 'unblock', barbershopId: SHOP_A, targetType: 'barbershop',
      targetId: SHOP_A, reason: 'Reativar a pedido do dono', confirm: true
    }))).status).toBe(503);

    const session = await sessionHandler(get('/api/support/session'));
    expect(session.status).toBe(200);
    expect(await session.json()).toEqual({ role: null });
  });
});
