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

const asStaffRole = (value: unknown): StaffRole | null =>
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

const parseBarbershop = (value: unknown): SupportBarbershop | null => {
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

const parseAuditEntry = (value: unknown): SupportAuditEntry | null => {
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

const invitationState = (
  raw: Record<string, unknown>,
  now: Date
): SupportInvitation['state'] => {
  if (asString(raw.accepted_at)) return 'accepted';
  if (asString(raw.revoked_at)) return 'revoked';
  const expires = Date.parse(asString(raw.expires_at) || '');
  return Number.isFinite(expires) && expires <= now.getTime() ? 'expired' : 'pending';
};

/**
 * Diagnóstico de acesso a partir do detalhe: o que provavelmente impede
 * o cliente de entrar/usar, e o que o suporte pode corrigir (reativar,
 * reenviar convite) ou só orientar (pagamento, confirmar e-mail).
 */
export const buildAccessIssues = (
  detail: Omit<SupportDetail, 'issues'>,
  now: Date = new Date()
): SupportAccessIssue[] => {
  const issues: SupportAccessIssue[] = [];
  const shop = detail.barbershop;
  const push = (issue: SupportAccessIssue) => issues.push(issue);

  if (!shop.active) {
    push({
      code: 'barbershop_inactive', severity: 'danger',
      label: 'Barbearia inativa',
      detail: 'A barbearia está desativada e não aparece para agendamento. O suporte pode reativar com motivo registrado.',
      targetType: 'barbershop', targetId: shop.id
    });
  }

  const owners = detail.users.filter((user) => user.role === 'owner');
  if (owners.length === 0) {
    push({
      code: 'owner_missing', severity: 'danger',
      label: 'Sem proprietário vinculado',
      detail: 'Nenhum usuário com papel de proprietário nesta barbearia. Confira o cadastro antes de qualquer alteração.',
      targetType: null, targetId: null
    });
  }

  const status = shop.effectiveStatus;
  if (status === 'blocked') {
    push({
      code: 'subscription_blocked', severity: 'danger',
      label: 'Assinatura bloqueada por inadimplência',
      detail: 'A tolerância venceu e novos agendamentos estão pausados. O suporte não desbloqueia assinatura: oriente o proprietário a regularizar o pagamento.',
      targetType: null, targetId: null
    });
  } else if (status === 'past_due') {
    push({
      code: 'subscription_past_due', severity: 'warning',
      label: 'Pagamento vencido (tolerância)',
      detail: 'A agenda continua funcionando durante a tolerância. Oriente o proprietário a pagar antes do bloqueio.',
      targetType: null, targetId: null
    });
  } else if (status === 'pending') {
    push({
      code: 'subscription_pending', severity: 'warning',
      label: 'Aguardando confirmação do pagamento',
      detail: 'A assinatura foi criada e a primeira confirmação ainda não chegou. Se o cliente já pagou, aguarde o provedor confirmar.',
      targetType: null, targetId: null
    });
  } else if (status === 'canceled') {
    push({
      code: 'subscription_canceled', severity: 'warning',
      label: 'Assinatura cancelada',
      detail: 'Os dados ficam guardados pelo período de retenção. Para voltar, o proprietário assina um plano novamente.',
      targetType: null, targetId: null
    });
  }

  for (const user of detail.users) {
    const who = user.displayName || user.email || 'Usuário';
    if (!user.active) {
      push({
        code: 'profile_inactive', severity: 'danger',
        label: `Usuário inativo: ${who}`,
        detail: 'O perfil está desativado e não acessa o painel. O suporte pode reativar com motivo registrado.',
        targetType: 'profile', targetId: user.id
      });
    }
    if (user.email && !user.emailConfirmedAt) {
      push({
        code: 'email_unconfirmed', severity: 'warning',
        label: `E-mail não confirmado: ${who}`,
        detail: 'O e-mail de login ainda não foi confirmado. Oriente a pessoa a confirmar pelo link recebido ou redefinir a senha.',
        targetType: null, targetId: null
      });
    }
    if (user.bannedUntil && Date.parse(user.bannedUntil) > now.getTime()) {
      push({
        code: 'user_banned', severity: 'danger',
        label: `Login suspenso: ${who}`,
        detail: 'A conta de login está suspensa no provedor de autenticação. Isso não se resolve pelo suporte: escale para o Super Admin.',
        targetType: null, targetId: null
      });
    }
    if (user.role === 'barber' && !user.barberId) {
      push({
        code: 'barber_user_unlinked', severity: 'warning',
        label: `Barbeiro sem vínculo: ${who}`,
        detail: 'O usuário é barbeiro, mas não está vinculado a um profissional. Ele precisa aceitar um convite de equipe válido.',
        targetType: null, targetId: null
      });
    }
  }

  for (const barber of detail.barbers) {
    if (!barber.active) {
      push({
        code: 'barber_inactive', severity: 'warning',
        label: `Barbeiro inativo: ${barber.name}`,
        detail: 'O profissional está desativado e não recebe agendamentos. O suporte pode reativar respeitando o limite do plano.',
        targetType: 'barber', targetId: barber.id
      });
    } else if (!barber.linkedUserId) {
      push({
        code: 'barber_without_login', severity: 'info',
        label: `Barbeiro sem login vinculado: ${barber.name}`,
        detail: 'O profissional existe na agenda, mas nenhum usuário aceitou o convite dele ainda.',
        targetType: null, targetId: null
      });
    }
  }

  for (const invite of detail.invitations) {
    if (invite.state === 'expired') {
      push({
        code: 'invitation_expired', severity: 'warning',
        label: `Convite expirado: ${invite.recipientEmail}`,
        detail: 'O link de convite venceu (48 horas). O suporte pode reenviar um convite novo para o mesmo e-mail.',
        targetType: null, targetId: null
      });
    }
  }

  if (issues.length === 0) {
    push({
      code: 'no_issue_found', severity: 'info',
      label: 'Nenhum problema de acesso encontrado',
      detail: 'Barbearia, usuários, convites e assinatura sem bloqueio aparente. Peça um print do erro ao cliente.',
      targetType: null, targetId: null
    });
  }
  return issues;
};

export const buildSupportDetail = (
  payload: unknown,
  now: Date = new Date()
): SupportDetail | null => {
  const raw = asRecord(payload);
  const staffRaw = asRecord(raw?.staff);
  const staffId = asString(staffRaw?.user_id);
  const role = asStaffRole(staffRaw?.role);
  const barbershop = parseBarbershop(raw?.barbershop);
  if (!raw || raw.status !== 'ok' || !staffId || !role || !barbershop) return null;

  const users: SupportUser[] = (Array.isArray(raw.users) ? raw.users : [])
    .flatMap((value) => {
      const user = asRecord(value);
      const id = asString(user?.id);
      if (!user || !id) return [];
      return [{
        id,
        displayName: asString(user.display_name),
        role: asString(user.role) || 'barber',
        active: user.active === true,
        barberId: asString(user.barber_id),
        barberName: asString(user.barber_name),
        email: asString(user.email),
        emailConfirmedAt: asString(user.email_confirmed_at),
        lastSignInAt: asString(user.last_sign_in_at),
        bannedUntil: asString(user.banned_until),
        createdAt: asString(user.created_at)
      }];
    });

  const barbers: SupportBarber[] = (Array.isArray(raw.barbers) ? raw.barbers : [])
    .flatMap((value) => {
      const barber = asRecord(value);
      const id = asString(barber?.id);
      if (!barber || !id) return [];
      return [{
        id,
        name: asString(barber.name) || 'Barbeiro sem nome',
        active: barber.active === true,
        linkedUserId: asString(barber.linked_user_id),
        linkedEmail: asString(barber.linked_email),
        linkedActive: typeof barber.linked_active === 'boolean' ? barber.linked_active : null
      }];
    });

  const invitations: SupportInvitation[] = (Array.isArray(raw.invitations)
    ? raw.invitations : []).flatMap((value) => {
    const invite = asRecord(value);
    const id = asString(invite?.id);
    const barberId = asString(invite?.barber_id);
    const recipientEmail = asString(invite?.recipient_email);
    if (!invite || !id || !barberId || !recipientEmail) return [];
    return [{
      id,
      barberId,
      barberName: asString(invite.barber_name),
      recipientEmail,
      createdAt: asString(invite.created_at),
      expiresAt: asString(invite.expires_at),
      acceptedAt: asString(invite.accepted_at),
      revokedAt: asString(invite.revoked_at),
      state: invitationState(invite, now)
    }];
  });

  const notes: SupportNote[] = (Array.isArray(raw.notes) ? raw.notes : [])
    .flatMap((value) => {
      const note = asRecord(value);
      if (!note || typeof note.id !== 'number' || !asString(note.body)) return [];
      return [{
        id: note.id,
        body: asString(note.body) as string,
        authorEmail: asString(note.author_email),
        authorRole: asString(note.author_role) || 'support',
        createdAt: asString(note.created_at)
      }];
    });

  const detail: Omit<SupportDetail, 'issues'> = {
    generatedAt: asString(raw.generated_at),
    staff: { userId: staffId, email: asString(staffRaw?.email), role },
    barbershop,
    users,
    barbers,
    invitations,
    notes,
    history: (Array.isArray(raw.history) ? raw.history : [])
      .map(parseAuditEntry)
      .filter((entry): entry is SupportAuditEntry => entry !== null)
  };
  return { ...detail, issues: buildAccessIssues(detail, now) };
};
