/**
 * Agregações do Super Admin (fase 3) — lógica pura do servidor.
 *
 * A RPC platform_admin_overview (migração 047) devolve as linhas brutas
 * (barbearias, assinaturas, planos, eventos de pagamento e auditoria) só
 * para quem é super admin; aqui calculamos os indicadores e aplicamos a
 * busca. Definições (também na legenda da tela e em docs/super-admin.md):
 *
 * - MRR: soma do preço mensal dos planos em estado efetivo `active`.
 *   Teste grátis, pendente, bloqueado e cancelado não entram; quem está
 *   em tolerância (`past_due`) aparece separado, como MRR em risco.
 * - Inadimplentes: estado efetivo `past_due` (tolerância) + `blocked`
 *   (tolerância vencida). `canceled` é cancelamento, não inadimplência.
 * - Cancelamento/retenção: sobre o estado atual das assinaturas (uma
 *   linha por barbearia, sem livro histórico) — canceladas ÷ total de
 *   assinaturas já criadas; retenção é o complemento. Não é churn mensal.
 * - Clientes atendidos: telefones distintos por barbearia, somados; a
 *   mesma pessoa em duas barbearias conta nas duas.
 * - Indicadores são globais; a busca filtra só a lista de barbearias.
 */

export type EffectiveStatus =
  | 'unassigned' | 'pending' | 'trial' | 'active' | 'past_due' | 'blocked' | 'canceled';

export const EFFECTIVE_STATUSES: EffectiveStatus[] = ['unassigned', 'pending', 'trial', 'active', 'past_due', 'blocked', 'canceled'];

export type AdminSubscription = {
  status: string;
  effectiveStatus: EffectiveStatus;
  planCode: string | null;
  planName: string | null;
  priceCents: number | null;
  maxBarbers: number | null;
  trialDays: number | null;
  paymentMethod: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  currentPeriodStartedAt: string | null;
  currentPeriodEndsAt: string | null;
  graceUntil: string | null;
  canceledAt: string | null;
  dataRetentionUntil: string | null;
};

export type AdminBarbershop = {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  createdAt: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  totalUsers: number;
  activeUsers: number;
  ownerUsers: number;
  barberUsers: number;
  totalBarbers: number;
  activeBarbers: number;
  totalClients: number;
  subscription: AdminSubscription | null;
  /** Estado efetivo; `unassigned` quando não há assinatura (grandfather). */
  effectiveStatus: EffectiveStatus;
};

export type AdminPlan = {
  code: string;
  name: string;
  priceCents: number | null;
  maxBarbers: number | null;
  trialDays: number | null;
  subscriptions: number;
  activeSubscriptions: number;
  mrrCents: number;
};

export type AdminPaymentEvent = {
  eventId: string;
  eventType: string;
  result: string;
  processedAt: string | null;
  barbershopId: string | null;
  barbershopName: string | null;
};

export type AdminAuditEntry = {
  id: number;
  adminUserId: string;
  adminEmail: string | null;
  action: string;
  targetBarbershopId: string | null;
  createdAt: string | null;
};

export type AdminChargesSummary = {
  chargesCount: number;
  receivedGrossCents: number;
  receivedNetCents: number;
  receivedWithoutNetCount: number;
  confirmedGrossCents: number;
  pendingGrossCents: number;
  overdueGrossCents: number;
  feesCents: number;
  refundedCents: number;
  chargebackGrossCents: number;
  reconciliationPendingCount: number;
};

export type AdminPagination = { page: number; pageSize: number; total: number; totalPages: number };

export const ADMIN_PAGE_SIZE = 20;

export type PlatformAdminOverview = {
  generatedAt: string | null;
  admin: { userId: string; email: string | null; displayName: string | null };
  search: string;
  metrics: {
    totalBarbershops: number;
    activeBarbershops: number;
    totalUsers: number;
    activeUsers: number;
    ownerUsers: number;
    barberUsers: number;
    totalBarbers: number;
    activeBarbers: number;
    totalClients: number;
    totalSubscriptions: number;
    mrrCents: number;
    mrrAtRiskCents: number;
    trialPotentialCents: number;
    newSubscriptions30d: number;
    cancellations30d: number;
    cancellationRatePercent: number | null;
    retentionRatePercent: number | null;
  };
  statusCounts: Record<EffectiveStatus, number>;
  plans: AdminPlan[];
  barbershops: AdminBarbershop[];
  pagination: AdminPagination;
  recentSubscriptions: AdminBarbershop[];
  cancellations: AdminBarbershop[];
  chargesSummary: AdminChargesSummary | null;
  paymentEvents: AdminPaymentEvent[];
  auditLog: AdminAuditEntry[];
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

const asString = (value: unknown): string | null =>
  typeof value === 'string' && value ? value : null;

const asCount = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;

const asNullableCount = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;

const asEffectiveStatus = (value: unknown): EffectiveStatus =>
  EFFECTIVE_STATUSES.includes(value as EffectiveStatus)
    ? value as EffectiveStatus
    : 'unassigned';

const parseSubscription = (value: unknown): AdminSubscription | null => {
  const raw = asRecord(value);
  if (!raw) return null;
  return {
    status: asString(raw.status) || 'pending',
    effectiveStatus: asEffectiveStatus(raw.effective_status),
    planCode: asString(raw.plan_code),
    planName: asString(raw.plan_name),
    priceCents: asNullableCount(raw.price_cents),
    maxBarbers: asNullableCount(raw.max_barbers),
    trialDays: asNullableCount(raw.trial_days),
    paymentMethod: asString(raw.payment_method),
    createdAt: asString(raw.created_at),
    updatedAt: asString(raw.updated_at),
    trialStartedAt: asString(raw.trial_started_at),
    trialEndsAt: asString(raw.trial_ends_at),
    currentPeriodStartedAt: asString(raw.current_period_started_at),
    currentPeriodEndsAt: asString(raw.current_period_ends_at),
    graceUntil: asString(raw.grace_until),
    canceledAt: asString(raw.canceled_at),
    dataRetentionUntil: asString(raw.data_retention_until)
  };
};

const parseBarbershop = (value: unknown): AdminBarbershop | null => {
  const raw = asRecord(value);
  const id = asString(raw?.id);
  if (!raw || !id) return null;
  const subscription = parseSubscription(raw.subscription);
  return {
    id,
    name: asString(raw.name) || 'Barbearia sem nome',
    slug: asString(raw.slug) || '',
    active: raw.active === true,
    createdAt: asString(raw.created_at),
    ownerUserId: asString(raw.owner_user_id),
    ownerName: asString(raw.owner_name),
    ownerEmail: asString(raw.owner_email),
    totalUsers: asCount(raw.total_users),
    activeUsers: asCount(raw.active_users),
    ownerUsers: asCount(raw.owner_users),
    barberUsers: asCount(raw.barber_users),
    totalBarbers: asCount(raw.total_barbers),
    activeBarbers: asCount(raw.active_barbers),
    totalClients: asCount(raw.total_clients),
    subscription,
    effectiveStatus: subscription?.effectiveStatus ?? 'unassigned'
  };
};

/** Busca sem acento/caixa: "graças" encontra "Gracas" e vice-versa. */
export const normalizeAdminSearch = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export const barbershopMatchesSearch = (shop: AdminBarbershop, search: string): boolean => {
  const term = normalizeAdminSearch(search);
  if (!term) return true;
  const haystack = [
    shop.id, shop.name, shop.slug,
    shop.ownerName || '', shop.ownerEmail || '', shop.ownerUserId || '',
    shop.subscription?.planCode || '', shop.subscription?.planName || '',
    shop.effectiveStatus
  ].map(normalizeAdminSearch).join(' ');
  return term.split(/\s+/).every((part) => haystack.includes(part));
};

const DAY_MS = 24 * 60 * 60 * 1000;

const withinDays = (iso: string | null, now: Date, days: number): boolean => {
  if (!iso) return false;
  const time = Date.parse(iso);
  return Number.isFinite(time) && time <= now.getTime() && now.getTime() - time <= days * DAY_MS;
};

const byDateDesc = (get: (shop: AdminBarbershop) => string | null) =>
  (a: AdminBarbershop, b: AdminBarbershop): number =>
    (Date.parse(get(b) || '') || 0) - (Date.parse(get(a) || '') || 0);

/** Fatia a lista filtrada pela busca; página fora do intervalo é limitada. */
const paginateShops = (
  shops: AdminBarbershop[], search: string, requestedPage: number, requestedPageSize: number
): { barbershops: AdminBarbershop[]; pagination: AdminPagination } => {
  const filtered = shops.filter((shop) => barbershopMatchesSearch(shop, search));
  const pageSize = Math.min(50, Math.max(1, Math.floor(requestedPageSize) || ADMIN_PAGE_SIZE));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(requestedPage) || 1));
  return {
    barbershops: filtered.slice((page - 1) * pageSize, page * pageSize),
    pagination: { page, pageSize, total: filtered.length, totalPages }
  };
};

/**
 * Monta a visão do painel a partir do payload da RPC. Retorna null se o
 * payload não tiver o formato esperado (o endpoint responde indisponível
 * em vez de mostrar número inventado).
 */
export const buildPlatformAdminOverview = (
  payload: unknown,
  search: string,
  now: Date = new Date(),
  requestedPage = 1,
  requestedPageSize = ADMIN_PAGE_SIZE
): PlatformAdminOverview | null => {
  const raw = asRecord(payload);
  const adminRaw = asRecord(raw?.admin);
  const adminId = asString(adminRaw?.user_id);
  if (!raw || !adminId || !Array.isArray(raw.barbershops)) return null;

  const shops = raw.barbershops
    .map(parseBarbershop)
    .filter((shop): shop is AdminBarbershop => shop !== null);

  const statusCounts = Object.fromEntries(
    EFFECTIVE_STATUSES.map((status) => [status, 0])
  ) as Record<EffectiveStatus, number>;
  for (const shop of shops) statusCounts[shop.effectiveStatus] += 1;

  const withSubscription = shops.filter((shop) => shop.subscription !== null);
  const sumPrice = (status: EffectiveStatus): number => shops
    .filter((shop) => shop.effectiveStatus === status)
    .reduce((total, shop) => total + (shop.subscription?.priceCents ?? 0), 0);

  const canceled = statusCounts.canceled;
  const totalSubscriptions = withSubscription.length;
  const cancellationRate = totalSubscriptions > 0
    ? Math.round((canceled / totalSubscriptions) * 1000) / 10
    : null;

  const plansRaw = Array.isArray(raw.plans) ? raw.plans : [];
  const plans: AdminPlan[] = plansRaw.flatMap((value) => {
    const plan = asRecord(value);
    const code = asString(plan?.code);
    if (!plan || !code) return [];
    const inPlan = shops.filter((shop) => shop.subscription?.planCode === code);
    const activeInPlan = inPlan.filter((shop) => shop.effectiveStatus === 'active');
    return [{
      code,
      name: asString(plan.name) || code,
      priceCents: asNullableCount(plan.price_cents),
      maxBarbers: asNullableCount(plan.max_barbers),
      trialDays: asNullableCount(plan.trial_days),
      subscriptions: inPlan.length,
      activeSubscriptions: activeInPlan.length,
      mrrCents: activeInPlan.reduce(
        (total, shop) => total + (shop.subscription?.priceCents ?? 0), 0)
    }];
  });

  const paymentEvents: AdminPaymentEvent[] = (Array.isArray(raw.payment_events)
    ? raw.payment_events : []).flatMap((value) => {
    const event = asRecord(value);
    const eventId = asString(event?.event_id);
    if (!event || !eventId) return [];
    return [{
      eventId,
      eventType: asString(event.event_type) || '',
      result: asString(event.result) || '',
      processedAt: asString(event.processed_at),
      barbershopId: asString(event.barbershop_id),
      barbershopName: asString(event.barbershop_name)
    }];
  });

  const auditLog: AdminAuditEntry[] = (Array.isArray(raw.audit_log)
    ? raw.audit_log : []).flatMap((value) => {
    const entry = asRecord(value);
    if (!entry || typeof entry.id !== 'number') return [];
    return [{
      id: entry.id,
      adminUserId: asString(entry.admin_user_id) || '',
      adminEmail: asString(entry.admin_email),
      action: asString(entry.action) || '',
      targetBarbershopId: asString(entry.target_barbershop_id),
      createdAt: asString(entry.created_at)
    }];
  });

  const sum = (get: (shop: AdminBarbershop) => number): number =>
    shops.reduce((total, shop) => total + get(shop), 0);

  return {
    generatedAt: asString(raw.generated_at),
    admin: {
      userId: adminId,
      email: asString(adminRaw?.email),
      displayName: asString(adminRaw?.display_name)
    },
    search: search.trim(),
    metrics: {
      totalBarbershops: shops.length,
      activeBarbershops: shops.filter((shop) => shop.active).length,
      totalUsers: sum((shop) => shop.totalUsers),
      activeUsers: sum((shop) => shop.activeUsers),
      ownerUsers: sum((shop) => shop.ownerUsers),
      barberUsers: sum((shop) => shop.barberUsers),
      totalBarbers: sum((shop) => shop.totalBarbers),
      activeBarbers: sum((shop) => shop.activeBarbers),
      totalClients: sum((shop) => shop.totalClients),
      totalSubscriptions,
      mrrCents: sumPrice('active'),
      mrrAtRiskCents: sumPrice('past_due') + sumPrice('blocked'),
      trialPotentialCents: sumPrice('trial'),
      newSubscriptions30d: withSubscription
        .filter((shop) => withinDays(shop.subscription?.createdAt ?? null, now, 30)).length,
      cancellations30d: shops
        .filter((shop) => withinDays(shop.subscription?.canceledAt ?? null, now, 30)).length,
      cancellationRatePercent: cancellationRate,
      retentionRatePercent: cancellationRate === null
        ? null
        : Math.round((100 - cancellationRate) * 10) / 10
    },
    statusCounts,
    plans,
    // Paginação no servidor: indicadores são globais; só a lista vem em páginas.
    ...paginateShops(shops, search, requestedPage, requestedPageSize),
    recentSubscriptions: [...withSubscription]
      .sort(byDateDesc((shop) => shop.subscription?.createdAt ?? null))
      .slice(0, 10),
    cancellations: shops
      .filter((shop) => shop.effectiveStatus === 'canceled')
      .sort(byDateDesc((shop) => shop.subscription?.canceledAt ?? null))
      .slice(0, 10),
    chargesSummary: null,
    paymentEvents,
    auditLog
  };
};
