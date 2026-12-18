import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';

/**
 * Módulo de suporte (fase 4): cliente dos endpoints somente de servidor
 * /api/support/*. A sessão Supabase vai no header; quem decide o acesso
 * é o banco (platform_admins.role + RPCs service_role). Sem a migração
 * 048, a área responde indisponível e o papel responde null — o app
 * segue como antes, sem atalho para quem não é da equipe.
 */

export type StaffRole = 'super_admin' | 'support';

export type SupportEffectiveStatus =
  | 'unassigned' | 'pending' | 'trial' | 'active' | 'past_due' | 'blocked' | 'canceled';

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

export type SupportAccessIssue = {
  code: string;
  severity: 'danger' | 'warning' | 'info';
  label: string;
  detail: string;
  targetType: 'barbershop' | 'profile' | 'barber' | null;
  targetId: string | null;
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

export type SupportUnblockTarget = 'barbershop' | 'profile' | 'barber';

export type SupportResendResult = {
  invitationId: string;
  barbershopId: string;
  recipientEmail: string;
  token: string;
  expiresAt: string | null;
};

export class SupportError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly reason: string | null;

  constructor(code: string, httpStatus: number, message: string, reason: string | null = null) {
    super(message);
    this.name = 'SupportError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.reason = reason;
  }
}

const CONFLICT_MESSAGES: Record<string, string> = {
  already_accepted: 'Este convite já foi aceito, então não precisa reenviar.',
  barber_inactive: 'O barbeiro deste convite está inativo. Reative o barbeiro antes de reenviar.',
  barber_already_linked: 'Este barbeiro já tem um login vinculado, então o convite não é mais necessário.',
  already_active: 'Já está ativo — nada para desbloquear.',
  plan_barber_limit: 'O limite de barbeiros do plano contratado já foi atingido. Para reativar, o proprietário precisa trocar de plano ou desativar outro barbeiro.',
  unavailable: 'A ação não está disponível para este registro agora.'
};

const ERROR_MESSAGES: Record<string, string> = {
  SUPPORT_UNAVAILABLE:
    'A área de suporte ainda não está ativada. Quem cuida do sistema precisa aplicar a migração do suporte e liberar o acesso.',
  SUPPORT_UNAUTHORIZED: 'Sua sessão expirou. Entre novamente para abrir o suporte.',
  SUPPORT_FORBIDDEN:
    'Esta conta não tem acesso ao suporte do sistema. A área é só para a equipe da plataforma.',
  SUPPORT_NOT_FOUND: 'Registro não encontrado. Atualize a lista e tente de novo.',
  SUPPORT_INVALID: 'Confira os dados da ação e tente de novo.',
  SUPPORT_ACTION_NOT_ALLOWED: 'Esta ação não é permitida no suporte.'
};

export const supportErrorMessage = (code: string, reason?: string | null): string => {
  if (code === 'SUPPORT_CONFLICT' && reason && CONFLICT_MESSAGES[reason]) {
    return CONFLICT_MESSAGES[reason];
  }
  return ERROR_MESSAGES[code]
    || 'Não foi possível concluir a ação de suporte agora. Tente novamente.';
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Validação mínima do formato antes de mostrar dado algum na tela. */
export const parseSupportOverview = (value: unknown): SupportOverview | null => {
  if (!isRecord(value) || !isRecord(value.staff)) return null;
  if (!Array.isArray(value.barbershops) || !Array.isArray(value.recentActions)) return null;
  if (value.staff.role !== 'super_admin' && value.staff.role !== 'support') return null;
  return value as unknown as SupportOverview;
};

export const parseSupportDetail = (value: unknown): SupportDetail | null => {
  if (!isRecord(value) || !isRecord(value.staff) || !isRecord(value.barbershop)) return null;
  if (!Array.isArray(value.users) || !Array.isArray(value.barbers)) return null;
  if (!Array.isArray(value.invitations) || !Array.isArray(value.notes)) return null;
  if (!Array.isArray(value.history) || !Array.isArray(value.issues)) return null;
  return value as unknown as SupportDetail;
};

const accessToken = async (): Promise<string | null> => {
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
};

const request = async (
  path: string,
  init: RequestInit,
  fetchFn: typeof fetch
): Promise<unknown> => {
  const token = await accessToken();
  if (!token) {
    throw new SupportError('SUPPORT_UNAUTHORIZED', 401, supportErrorMessage('SUPPORT_UNAUTHORIZED'));
  }
  let response: Response;
  try {
    response = await fetchFn(path, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body ? { 'content-type': 'application/json' } : {})
      }
    });
  } catch {
    throw new SupportError('SUPPORT_UNAVAILABLE', 503, supportErrorMessage('SUPPORT_UNAVAILABLE'));
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const code = isRecord(body) && typeof body.code === 'string'
      ? body.code
      : 'SUPPORT_UNAVAILABLE';
    const reason = isRecord(body) && typeof body.reason === 'string' ? body.reason : null;
    throw new SupportError(code, response.status, supportErrorMessage(code, reason), reason);
  }
  return body;
};

/** Papel de plataforma ou null; qualquer falha vira null (sem atalho). */
export const getSupportRole = async (
  fetchFn: typeof fetch = fetch
): Promise<StaffRole | null> => {
  const token = await accessToken();
  if (!token) return null;
  try {
    const response = await fetchFn('/api/support/session', {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` }
    });
    if (!response.ok) return null;
    const body = await response.json().catch(() => null) as { role?: unknown } | null;
    return body?.role === 'super_admin' || body?.role === 'support' ? body.role : null;
  } catch {
    return null;
  }
};

export const getSupportOverview = async (
  search: string,
  fetchFn: typeof fetch = fetch
): Promise<SupportOverview> => {
  const query = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
  const body = await request(`/api/support/overview${query}`, { method: 'GET' }, fetchFn);
  const overview = parseSupportOverview(body);
  if (!overview) {
    throw new SupportError('SUPPORT_UNAVAILABLE', 503, supportErrorMessage('SUPPORT_UNAVAILABLE'));
  }
  return overview;
};

export const getSupportDetail = async (
  barbershopId: string,
  fetchFn: typeof fetch = fetch
): Promise<SupportDetail> => {
  const body = await request(
    `/api/support/barbershop?id=${encodeURIComponent(barbershopId)}`,
    { method: 'GET' },
    fetchFn
  );
  const detail = parseSupportDetail(body);
  if (!detail) {
    throw new SupportError('SUPPORT_UNAVAILABLE', 503, supportErrorMessage('SUPPORT_UNAVAILABLE'));
  }
  return detail;
};

const postAction = async (
  payload: Record<string, unknown>,
  fetchFn: typeof fetch
): Promise<Record<string, unknown>> => {
  const body = await request('/api/support/action', {
    method: 'POST',
    body: JSON.stringify(payload)
  }, fetchFn);
  if (!isRecord(body)) {
    throw new SupportError('SUPPORT_UNAVAILABLE', 503, supportErrorMessage('SUPPORT_UNAVAILABLE'));
  }
  return body;
};

export const addSupportNote = async (
  barbershopId: string,
  body: string,
  fetchFn: typeof fetch = fetch
): Promise<void> => {
  await postAction({ action: 'add_note', barbershopId, body }, fetchFn);
};

/** O token volta uma vez; a tela mostra o link e não guarda nada. */
export const resendSupportInvitation = async (
  invitationId: string,
  fetchFn: typeof fetch = fetch
): Promise<SupportResendResult> => {
  const body = await postAction(
    { action: 'resend_invitation', invitationId, confirm: true },
    fetchFn
  );
  if (typeof body.token !== 'string' || !body.token) {
    throw new SupportError('SUPPORT_UNAVAILABLE', 503, supportErrorMessage('SUPPORT_UNAVAILABLE'));
  }
  return {
    invitationId: typeof body.invitationId === 'string' ? body.invitationId : invitationId,
    barbershopId: typeof body.barbershopId === 'string' ? body.barbershopId : '',
    recipientEmail: typeof body.recipientEmail === 'string' ? body.recipientEmail : '',
    token: body.token,
    expiresAt: typeof body.expiresAt === 'string' ? body.expiresAt : null
  };
};

export const unblockSupportTarget = async (
  barbershopId: string,
  targetType: SupportUnblockTarget,
  targetId: string,
  reason: string,
  fetchFn: typeof fetch = fetch
): Promise<void> => {
  await postAction(
    { action: 'unblock', barbershopId, targetType, targetId, reason, confirm: true },
    fetchFn
  );
};
