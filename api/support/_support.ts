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


import {
  asRecord,
  asStaffRole,
  asString,
  parseAuditEntry,
  parseBarbershop,
  type SupportAccessIssue,
  type SupportAuditEntry,
  type SupportBarber,
  type SupportDetail,
  type SupportInvitation,
  type SupportNote,
  type SupportUser
} from './_supportOverview.js';

export * from './_supportOverview.js';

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
