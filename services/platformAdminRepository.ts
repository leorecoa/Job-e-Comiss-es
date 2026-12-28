import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';

/**
 * Super Admin (fase 3): cliente dos endpoints somente de servidor
 * /api/admin/*. A sessão Supabase vai no header; quem decide o acesso é
 * o banco (platform_admins + RPC service_role). Sem a migração 047, a
 * visão responde indisponível e a checagem responde falso — o app segue
 * como antes, sem atalho de painel para quem não é super admin.
 */

export type AdminEffectiveStatus =
  | 'unassigned' | 'pending' | 'trial' | 'active' | 'past_due' | 'blocked' | 'canceled';

export type AdminSubscription = {
  status: string;
  effectiveStatus: AdminEffectiveStatus;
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
  effectiveStatus: AdminEffectiveStatus;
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

export type AdminPagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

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
  statusCounts: Record<AdminEffectiveStatus, number>;
  plans: AdminPlan[];
  barbershops: AdminBarbershop[];
  pagination?: AdminPagination;
  recentSubscriptions: AdminBarbershop[];
  cancellations: AdminBarbershop[];
  chargesSummary: AdminChargesSummary | null;
  paymentEvents: AdminPaymentEvent[];
  auditLog: AdminAuditEntry[];
};

export class PlatformAdminError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, httpStatus: number, message: string) {
    super(message);
    this.name = 'PlatformAdminError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

const ERROR_MESSAGES: Record<string, string> = {
  ADMIN_UNAVAILABLE:
    'O painel de administração ainda não está ativado. Quem cuida do sistema precisa aplicar a migração do Super Admin e liberar o acesso.',
  ADMIN_UNAUTHORIZED: 'Sua sessão expirou. Entre novamente para abrir a administração.',
  ADMIN_FORBIDDEN:
    'Esta conta não tem acesso à administração do sistema. O painel é só para o dono da plataforma.'
};

export const platformAdminErrorMessage = (code: string): string =>
  ERROR_MESSAGES[code] || 'Não foi possível carregar a administração agora. Tente novamente.';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Validação mínima do formato antes de mostrar número algum na tela. */
export const parsePlatformAdminOverview = (value: unknown): PlatformAdminOverview | null => {
  if (!isRecord(value) || !isRecord(value.metrics) || !isRecord(value.statusCounts)) return null;
  if (!Array.isArray(value.barbershops) || !Array.isArray(value.plans)) return null;
  if (!Array.isArray(value.recentSubscriptions) || !Array.isArray(value.cancellations)) return null;
  if (!Array.isArray(value.paymentEvents) || !Array.isArray(value.auditLog)) return null;
  if (typeof value.metrics.mrrCents !== 'number'
    || typeof value.metrics.totalBarbershops !== 'number') return null;
  return value as unknown as PlatformAdminOverview;
};

const accessToken = async (): Promise<string | null> => {
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
};

/** true só para o super admin; qualquer falha vira falso (sem atalho). */
export const getIsSuperAdmin = async (
  fetchFn: typeof fetch = fetch
): Promise<boolean> => {
  const token = await accessToken();
  if (!token) return false;
  try {
    const response = await fetchFn('/api/admin/session', {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` }
    });
    if (!response.ok) return false;
    const body = await response.json().catch(() => null) as { isSuperAdmin?: unknown } | null;
    return body?.isSuperAdmin === true;
  } catch {
    return false;
  }
};

export const getPlatformAdminOverview = async (
  search: string,
  page = 1,
  fetchFn: typeof fetch = fetch
): Promise<PlatformAdminOverview> => {
  const token = await accessToken();
  if (!token) {
    throw new PlatformAdminError('ADMIN_UNAUTHORIZED', 401, platformAdminErrorMessage('ADMIN_UNAUTHORIZED'));
  }
  const params = new URLSearchParams();
  if (search.trim()) params.set('q', search.trim());
  if (page > 1) params.set('page', String(Math.floor(page)));
  const query = params.toString() ? `?${params.toString()}` : '';
  let response: Response;
  try {
    response = await fetchFn(`/api/admin/overview${query}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` }
    });
  } catch {
    throw new PlatformAdminError('ADMIN_UNAVAILABLE', 503, platformAdminErrorMessage('ADMIN_UNAVAILABLE'));
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const code = isRecord(body) && typeof body.code === 'string' ? body.code : 'ADMIN_UNAVAILABLE';
    throw new PlatformAdminError(code, response.status, platformAdminErrorMessage(code));
  }
  const overview = parsePlatformAdminOverview(body);
  if (!overview) {
    throw new PlatformAdminError('ADMIN_UNAVAILABLE', 503, platformAdminErrorMessage('ADMIN_UNAVAILABLE'));
  }
  return overview;
};
