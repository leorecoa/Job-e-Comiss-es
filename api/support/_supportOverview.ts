/**
 * Módulo de suporte (fase 4) — lógica pura do servidor.
 *
 * Papéis: `super_admin` (dono do SaaS) e `support` (suporte limitado)
 * vivem em platform_admins (migração 048); `owner`/`barber` são papéis
 * de barbearia e nunca entram aqui. Quem decide é o banco: as RPCs
 * platform_support_* (só service_role) conferem o papel e auditam toda
 * leitura/ação. Este arquivo só valida o formato do payload e monta o
 * diagnóstico de acesso — sem preço, forma de pagamento, MRR ou dado de
 * cliente (agendamento/telefone), que o suporte não recebe.
 */


/**
 * Tipos, leitura do payload e visão geral do suporte. Extraído de
 * _support sem mudança de comportamento; _support reexporta tudo e
 * mantém o diagnóstico de acesso e o detalhe da barbearia.
 */

export type StaffRole = 'super_admin' | 'support';

export type SupportEffectiveStatus =
  | 'unassigned' | 'pending' | 'trial' | 'active' | 'past_due' | 'blocked' | 'canceled';

const EFFECTIVE_STATUSES: SupportEffectiveStatus[] = [
  'unassigned', 'pending', 'trial', 'active', 'past_due', 'blocked', 'canceled'
];

export type SupportSubscription = {
  status: string;
  effectiveStatus: SupportEffectiveStatus;
  planCode: string | null;
  planName: string | null;
  trialEndsAt: string | null;
  currentPeriodEndsAt: string | null;
  graceUntil: string | null;
  canceledAt: string | null;
  dataRetentionUntil: string | null;
  updatedAt: string | null;
};

export type SupportBarbershop = {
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
  pendingInvitations: number;
  expiredInvitations: number;
  subscription: SupportSubscription | null;
  effectiveStatus: SupportEffectiveStatus;
};

export type SupportAuditEntry = {
  id: number;
  actorEmail: string | null;
  action: string;
  targetBarbershopId: string | null;
  targetBarbershopName: string | null;
  createdAt: string | null;
};

export type SupportOverview = {
  generatedAt: string | null;
  staff: { userId: string; email: string | null; role: StaffRole; displayName: string | null };
  search: string;
  barbershops: SupportBarbershop[];
  recentActions: SupportAuditEntry[];
};

export type SupportUser = {
  id: string;
  displayName: string | null;
  role: string;
  active: boolean;
  barberId: string | null;
  barberName: string | null;
  email: string | null;
  emailConfirmedAt: string | null;
  lastSignInAt: string | null;
  bannedUntil: string | null;
  createdAt: string | null;
};

export type SupportBarber = {
  id: string;
  name: string;
  active: boolean;
  linkedUserId: string | null;
  linkedEmail: string | null;
  linkedActive: boolean | null;
};

export type SupportInvitation = {
  id: string;
  barberId: string;
  barberName: string | null;
  recipientEmail: string;
  createdAt: string | null;
  expiresAt: string | null;
  acceptedAt: string | null;
  revokedAt: string | null;
  state: 'pending' | 'expired' | 'accepted' | 'revoked';
};

export type SupportNote = {
  id: number;
  body: string;
  authorEmail: string | null;
  authorRole: string;
  createdAt: string | null;
};

export type SupportDetail = {
  generatedAt: string | null;
  staff: { userId: string; email: string | null; role: StaffRole };
  barbershop: SupportBarbershop;
  users: SupportUser[];
  barbers: SupportBarber[];
  invitations: SupportInvitation[];
  notes: SupportNote[];
  history: SupportAuditEntry[];
  issues: SupportAccessIssue[];
};

export type SupportAccessIssue = {
  code: string;
  severity: 'danger' | 'warning' | 'info';
  label: string;
  detail: string;
  /** Alvo de desbloqueio operacional, quando a correção é reativar. */
  targetType: 'barbershop' | 'profile' | 'barber' | null;
  targetId: string | null;
};

export const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

export const asString = (value: unknown): string | null =>
  typeof value === 'string' && value ? value : null;

const asCount = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;

export const asStaffRole = (value: unknown): StaffRole | null =>
  value === 'super_admin' || value === 'support' ? value : null;

const asEffectiveStatus = (value: unknown): SupportEffectiveStatus =>
  EFFECTIVE_STATUSES.includes(value as SupportEffectiveStatus)
    ? value as SupportEffectiveStatus
    : 'unassigned';

const parseSubscription = (value: unknown): SupportSubscription | null => {
  const raw = asRecord(value);
  if (!raw) return null;
  return {
    status: asString(raw.status) || 'pending',
    effectiveStatus: asEffectiveStatus(raw.effective_status),
    planCode: asString(raw.plan_code),
    planName: asString(raw.plan_name),
    trialEndsAt: asString(raw.trial_ends_at),
    currentPeriodEndsAt: asString(raw.current_period_ends_at),
    graceUntil: asString(raw.grace_until),
    canceledAt: asString(raw.canceled_at),
    dataRetentionUntil: asString(raw.data_retention_until),
    updatedAt: asString(raw.updated_at)
  };
};

export const parseBarbershop = (value: unknown): SupportBarbershop | null => {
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
    pendingInvitations: asCount(raw.pending_invitations),
    expiredInvitations: asCount(raw.expired_invitations),
    subscription,
    effectiveStatus: subscription?.effectiveStatus ?? 'unassigned'
  };
};

export const parseAuditEntry = (value: unknown): SupportAuditEntry | null => {
  const raw = asRecord(value);
  if (!raw || typeof raw.id !== 'number') return null;
  return {
    id: raw.id,
    actorEmail: asString(raw.actor_email),
    action: asString(raw.action) || '',
    targetBarbershopId: asString(raw.target_barbershop_id),
    targetBarbershopName: asString(raw.target_barbershop_name),
    createdAt: asString(raw.created_at)
  };
};

/** Busca sem acento/caixa, igual ao painel do Super Admin. */
export const normalizeSupportSearch = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export const supportShopMatchesSearch = (shop: SupportBarbershop, search: string): boolean => {
  const term = normalizeSupportSearch(search);
  if (!term) return true;
  const haystack = [
    shop.id, shop.name, shop.slug,
    shop.ownerName || '', shop.ownerEmail || '', shop.ownerUserId || '',
    shop.subscription?.planCode || '', shop.subscription?.planName || '',
    shop.effectiveStatus
  ].map(normalizeSupportSearch).join(' ');
  return term.split(/\s+/).every((part) => haystack.includes(part));
};

export type SupportRpcStatus = 'ok' | 'forbidden' | 'not_found' | 'invalid' | 'conflict';

/** Status devolvido pela RPC; payload fora do formato vira null (503). */
export const supportRpcStatus = (payload: unknown): SupportRpcStatus | null => {
  const raw = asRecord(payload);
  const status = asString(raw?.status);
  return status === 'ok' || status === 'forbidden' || status === 'not_found'
    || status === 'invalid' || status === 'conflict'
    ? status
    : null;
};

export const buildSupportOverview = (
  payload: unknown,
  search: string
): SupportOverview | null => {
  const raw = asRecord(payload);
  const staffRaw = asRecord(raw?.staff);
  const staffId = asString(staffRaw?.user_id);
  const role = asStaffRole(staffRaw?.role);
  if (!raw || raw.status !== 'ok' || !staffId || !role
    || !Array.isArray(raw.barbershops)) return null;

  const shops = raw.barbershops
    .map(parseBarbershop)
    .filter((shop): shop is SupportBarbershop => shop !== null);

  return {
    generatedAt: asString(raw.generated_at),
    staff: {
      userId: staffId,
      email: asString(staffRaw?.email),
      role,
      displayName: asString(staffRaw?.display_name)
    },
    search: search.trim(),
    barbershops: shops.filter((shop) => supportShopMatchesSearch(shop, search)),
    recentActions: (Array.isArray(raw.recent_actions) ? raw.recent_actions : [])
      .map(parseAuditEntry)
      .filter((entry): entry is SupportAuditEntry => entry !== null)
  };
};

