import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  barbershopMatchesSearch,
  buildPlatformAdminOverview
} from '../../api/admin/_overview';
import { GET as overviewHandler } from '../../api/admin/_overview-endpoint';
import { GET as sessionHandler } from '../../api/admin/_session';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const SHOP_A = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const SHOP_B = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
const SHOP_C = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
const SHOP_D = 'ffffffff-ffff-4fff-8fff-fffffffffff1';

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

const NOW = new Date('2026-12-18T12:00:00.000Z');

const subscription = (overrides: Record<string, unknown>) => ({
  status: 'active',
  effective_status: 'active',
  plan_code: 'essencial',
  plan_name: 'Essencial',
  price_cents: 4990,
  max_barbers: 2,
  trial_days: 14,
  payment_method: 'pix',
  created_at: '2026-12-01T12:00:00.000Z',
  updated_at: '2026-12-10T12:00:00.000Z',
  trial_started_at: '2026-12-01T12:00:00.000Z',
  trial_ends_at: '2026-12-15T12:00:00.000Z',
  current_period_started_at: '2026-12-15T12:00:00.000Z',
  current_period_ends_at: '2027-01-15T12:00:00.000Z',
  grace_until: null,
  canceled_at: null,
  data_retention_until: null,
  ...overrides
});

const shop = (overrides: Record<string, unknown>) => ({
  id: SHOP_A,
  name: 'Barbearia Graças',
  slug: 'barbearia-gracas',
  active: true,
  created_at: '2026-11-01T12:00:00.000Z',
  owner_user_id: OWNER_ID,
  owner_name: 'Léo',
  owner_email: 'leo@example.test',
  total_users: 3,
  active_users: 3,
  owner_users: 1,
  barber_users: 2,
  total_barbers: 2,
  active_barbers: 2,
  total_clients: 40,
  subscription: subscription({}),
  ...overrides
});

const payload = {
  generated_at: NOW.toISOString(),
  admin: { user_id: ADMIN_ID, email: 'admin@example.test', display_name: 'Admin' },
  barbershops: [
    shop({}),
    shop({
      id: SHOP_B, name: 'Studio Norte', slug: 'studio-norte',
      owner_name: 'Maria', owner_email: 'maria@example.test',
      total_users: 6, active_users: 5, barber_users: 5,
      total_barbers: 5, active_barbers: 4, total_clients: 90,
      subscription: subscription({
        status: 'trialing', effective_status: 'trial',
        plan_code: 'equipe', plan_name: 'Equipe', price_cents: 7990, max_barbers: 5,
        created_at: '2026-12-10T12:00:00.000Z'
      })
    }),
    shop({
      id: SHOP_C, name: 'Corte Certo', slug: 'corte-certo', active: false,
      owner_name: 'João', owner_email: 'joao@example.test',
      total_users: 2, active_users: 1, barber_users: 1,
      total_barbers: 1, active_barbers: 1, total_clients: 10,
      subscription: subscription({
        status: 'past_due', effective_status: 'past_due',
        grace_until: '2026-12-20T12:00:00.000Z'
      })
    }),
    shop({
      id: SHOP_D, name: 'Antiga Barbearia', slug: 'antiga',
      owner_name: 'Pedro', owner_email: 'pedro@example.test',
      total_users: 1, active_users: 0, barber_users: 0,
      total_barbers: 1, active_barbers: 0, total_clients: 5,
      subscription: subscription({
        status: 'canceled', effective_status: 'canceled',
        canceled_at: '2026-12-05T12:00:00.000Z',
        data_retention_until: '2027-01-04T12:00:00.000Z'
      })
    }),
    shop({
      id: '99999999-9999-4999-8999-999999999991', name: 'Sem Assinatura',
      slug: 'sem-assinatura', owner_name: 'Ana', owner_email: 'ana@example.test',
      total_users: 2, active_users: 2, barber_users: 1,
      total_barbers: 2, active_barbers: 2, total_clients: 7,
      subscription: null
    })
  ],
  plans: [
    { code: 'essencial', name: 'Essencial', price_cents: 4990, max_barbers: 2, trial_days: 14 },
    { code: 'equipe', name: 'Equipe', price_cents: 7990, max_barbers: 5, trial_days: 14 }
  ],
  payment_events: [{
    event_id: 'evt_1', event_type: 'PAYMENT_CONFIRMED', result: 'processed',
    processed_at: '2026-12-15T12:00:00.000Z',
    barbershop_id: SHOP_A, barbershop_name: 'Barbearia Graças'
  }],
  audit_log: [{
    id: 1, admin_user_id: ADMIN_ID, admin_email: 'admin@example.test',
    action: 'overview_viewed', target_barbershop_id: null,
    metadata: { search_length: 0 }, created_at: NOW.toISOString()
  }]
};

const overviewRequest = (query = '', withSession = true) => new Request(
  `https://example.test/api/admin/overview${query}`,
  { method: 'GET', headers: withSession ? { authorization: 'Bearer token-teste' } : {} }
);

describe('super admin — agregações (fase 3)', () => {
  it('MRR conta só ativo; tolerância é risco e teste é potencial', () => {
    const overview = buildPlatformAdminOverview(payload, '', NOW);
    expect(overview).not.toBeNull();
    expect(overview!.metrics.mrrCents).toBe(4990);
    expect(overview!.metrics.mrrAtRiskCents).toBe(4990);
    expect(overview!.metrics.trialPotentialCents).toBe(7990);
    expect(overview!.statusCounts).toEqual({
      unassigned: 1, pending: 0, trial: 1, active: 1,
      past_due: 1, blocked: 0, canceled: 1
    });
  });

  it('totais de estabelecimentos, usuários, barbeiros e clientes', () => {
    const overview = buildPlatformAdminOverview(payload, '', NOW)!;
    expect(overview.metrics.totalBarbershops).toBe(5);
    expect(overview.metrics.activeBarbershops).toBe(4);
    expect(overview.metrics.totalUsers).toBe(14);
    expect(overview.metrics.activeUsers).toBe(11);
    expect(overview.metrics.ownerUsers).toBe(5);
    expect(overview.metrics.barberUsers).toBe(9);
    expect(overview.metrics.activeBarbers).toBe(9);
    expect(overview.metrics.totalClients).toBe(152);
    expect(overview.metrics.totalSubscriptions).toBe(4);
  });

  it('cancelamento e retenção sobre o estado atual, com janela de 30 dias', () => {
    const overview = buildPlatformAdminOverview(payload, '', NOW)!;
    expect(overview.metrics.cancellationRatePercent).toBe(25);
    expect(overview.metrics.retentionRatePercent).toBe(75);
    expect(overview.metrics.cancellations30d).toBe(1);
    expect(overview.metrics.newSubscriptions30d).toBe(4);
    expect(overview.cancellations.map((item) => item.id)).toEqual([SHOP_D]);
    expect(overview.recentSubscriptions[0].id).toBe(SHOP_B);
  });

  it('planos trazem limite, assinaturas e MRR por plano', () => {
    const overview = buildPlatformAdminOverview(payload, '', NOW)!;
    expect(overview.plans).toEqual([
      {
        code: 'essencial', name: 'Essencial', priceCents: 4990, maxBarbers: 2,
        trialDays: 14, subscriptions: 3, activeSubscriptions: 1, mrrCents: 4990
      },
      {
        code: 'equipe', name: 'Equipe', priceCents: 7990, maxBarbers: 5,
        trialDays: 14, subscriptions: 1, activeSubscriptions: 0, mrrCents: 0
      }
    ]);
  });

  it('busca filtra a lista por nome sem acento, e-mail, plano e id; métricas seguem globais', () => {
    const byName = buildPlatformAdminOverview(payload, 'graças', NOW)!;
    expect(byName.barbershops.map((item) => item.id)).toEqual([SHOP_A]);
    expect(byName.metrics.totalBarbershops).toBe(5);

    const byEmail = buildPlatformAdminOverview(payload, 'maria@example', NOW)!;
    expect(byEmail.barbershops.map((item) => item.id)).toEqual([SHOP_B]);

    const byPlan = buildPlatformAdminOverview(payload, 'equipe', NOW)!;
    expect(byPlan.barbershops.map((item) => item.id)).toEqual([SHOP_B]);

    const byId = buildPlatformAdminOverview(payload, SHOP_C, NOW)!;
    expect(byId.barbershops.map((item) => item.id)).toEqual([SHOP_C]);

    const none = buildPlatformAdminOverview(payload, 'nao-existe', NOW)!;
    expect(none.barbershops).toEqual([]);
    expect(barbershopMatchesSearch(byName.barbershops[0], '')).toBe(true);
  });

  it('lista de barbearias é paginada no servidor; métricas seguem globais', () => {
    const page2 = buildPlatformAdminOverview(payload, '', NOW, 2, 2)!;
    expect(page2.barbershops).toHaveLength(2);
    expect(page2.pagination).toEqual({ page: 2, pageSize: 2, total: 5, totalPages: 3 });
    expect(page2.metrics.totalBarbershops).toBe(5);

    const clamped = buildPlatformAdminOverview(payload, '', NOW, 99, 2)!;
    expect(clamped.pagination.page).toBe(3);
    expect(clamped.barbershops).toHaveLength(1);

    const searched = buildPlatformAdminOverview(payload, 'graças', NOW, 1, 2)!;
    expect(searched.pagination.total).toBe(1);
  });

  it('payload malformado não vira número inventado', () => {
    expect(buildPlatformAdminOverview(null, '')).toBeNull();
    expect(buildPlatformAdminOverview({ admin: {} }, '')).toBeNull();
    expect(buildPlatformAdminOverview({ ...payload, barbershops: 'x' }, '')).toBeNull();
  });
});

describe('super admin — endpoints (fase 3)', () => {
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

  it('sem sessão é 401 e não chama a RPC', async () => {
    routeFetch({ '/auth/v1/user': () => json({}, 401) });
    expect((await overviewHandler(overviewRequest('', false))).status).toBe(401);
    expect((await sessionHandler(new Request('https://example.test/api/admin/session'))).status)
      .toBe(401);
    expect(vi.mocked(fetch).mock.calls
      .some(([url]) => String(url).includes('platform_admin'))).toBe(false);
  });

  it('dono comum autenticado é 403 sem nenhum dado global (isolamento)', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: OWNER_ID, email: 'leo@example.test' }),
      'platform_admin_overview': () => json(null),
      'platform_admin_check': () => json(false)
    });
    const response = await overviewHandler(overviewRequest());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: 'ADMIN_FORBIDDEN' });

    const session = await sessionHandler(new Request(
      'https://example.test/api/admin/session',
      { headers: { authorization: 'Bearer token-teste' } }
    ));
    expect(await session.json()).toEqual({ isSuperAdmin: false });
  });

  it('super admin recebe a visão agregada; id na query não muda a identidade', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: ADMIN_ID, email: 'admin@example.test' }),
      'platform_admin_overview': () => json(payload),
      'platform_admin_check': () => json(true)
    });
    const response = await overviewHandler(
      overviewRequest(`?q=norte&userId=${OWNER_ID}&barbershopId=${SHOP_B}`)
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.barbershops.map((item: { id: string }) => item.id)).toEqual([SHOP_B]);
    expect(body.metrics.mrrCents).toBe(4990);
    expect(JSON.stringify(body)).not.toMatch(/asaas_|cus_|sub_/i);

    const rpcCall = vi.mocked(fetch).mock.calls
      .find(([url]) => String(url).includes('platform_admin_overview'));
    expect(JSON.parse(String(rpcCall?.[1]?.body))).toEqual({
      p_user_id: ADMIN_ID, p_search: 'norte'
    });

    const session = await sessionHandler(new Request(
      'https://example.test/api/admin/session',
      { headers: { authorization: 'Bearer token-teste' } }
    ));
    expect(await session.json()).toEqual({ isSuperAdmin: true });
  });

  it('sem a migração 047 (RPC ausente) degrada para 503 sem quebrar', async () => {
    routeFetch({
      '/auth/v1/user': () => json({ id: ADMIN_ID, email: 'admin@example.test' }),
      'platform_admin_overview': () => json({ message: 'function not found' }, 404),
      'platform_admin_check': () => json({ message: 'function not found' }, 404)
    });
    const response = await overviewHandler(overviewRequest());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: 'ADMIN_UNAVAILABLE' });

    const session = await sessionHandler(new Request(
      'https://example.test/api/admin/session',
      { headers: { authorization: 'Bearer token-teste' } }
    ));
    expect(session.status).toBe(200);
    expect(await session.json()).toEqual({ isSuperAdmin: false });
  });
});
