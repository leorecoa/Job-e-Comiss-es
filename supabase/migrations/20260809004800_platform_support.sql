-- Fase 4 da finalização comercial (módulo de suporte).
--
-- Papéis da plataforma, claramente distintos dos papéis de barbearia:
--   super_admin  dono do SaaS: painel global /admin (fase 3, com MRR e
--                pagamentos) e também a área de suporte.
--   support      suporte: consulta barbearias/usuários e a situação da
--                assinatura, diagnostica acesso, reenvia convite de
--                equipe, faz desbloqueio operacional autorizado
--                (reativar barbearia/perfil/barbeiro inativo, com
--                motivo) e registra observações internas.
--   owner/barber papéis de barbearia (profiles): nenhum acesso aqui.
--
-- Restrições duras do suporte, por construção (não existe RPC para isso):
-- sem acesso irrestrito ao banco (só as RPCs abaixo, service_role), sem
-- alteração financeira (preço, plano, cobrança, status/datas da
-- assinatura nunca mudam aqui — bloqueio por inadimplência se resolve
-- pagando, não pelo suporte), sem exclusão de dados de clientes e sem
-- alterar privilégio de ninguém (concessão/revogação de super_admin ou
-- support continua manual, no SQL Editor). Toda leitura e toda ação —
-- inclusive tentativa negada e ação rejeitada — grava auditoria em
-- platform_admin_audit_log. A visão de suporte não traz MRR, preço,
-- forma de pagamento, eventos de pagamento nem dados de clientes
-- (agendamentos/telefones).
--
-- Compatibilidade: sem esta migração, /api/support/* responde
-- indisponível (503) e o restante do app não muda. Aplicação remota é
-- manual, depois da 046 e da 047; ver docs/suporte.md.

-- Papel de plataforma. Linhas existentes (fase 3) viram super_admin.
alter table public.platform_admins
  add column role text not null default 'super_admin',
  add constraint platform_admins_role_valid check (
    role in ('super_admin', 'support')
  );

comment on table public.platform_admins is
  'Equipe da plataforma por user_id do Auth: role super_admin (dono do SaaS, painel global) ou support (suporte limitado, fase 4). Concessão só manual no SQL Editor; papel de barbearia (owner/barber) não concede este acesso.';
comment on column public.platform_admins.role is
  'super_admin vê o painel global financeiro; support só a área de suporte, sem financeiro, exclusão ou concessão de privilégio.';

-- Auditoria passa a aceitar as ações de suporte.
alter table public.platform_admin_audit_log
  drop constraint platform_admin_audit_action_valid,
  add constraint platform_admin_audit_action_valid check (
    action in (
      'overview_viewed', 'overview_searched', 'overview_denied',
      'support_viewed', 'support_searched', 'support_shop_viewed',
      'support_denied', 'support_note_added', 'support_invite_resent',
      'support_access_unblocked', 'support_action_rejected'
    )
  );

comment on table public.platform_admin_audit_log is
  'Auditoria administrativa e de suporte (quem, papel, quando, ação, barbearia alvo). Sem termo de busca, token de convite nem dado sensível; acesso só pelas RPCs service_role.';

-- Observações internas de atendimento, por barbearia. Nunca aparecem
-- para o cliente; autor e data ficam registrados.
create table public.platform_support_notes (
  id bigint generated always as identity primary key,
  barbershop_id uuid not null references public.barbershops(id) on delete restrict,
  author_user_id uuid not null,
  author_email text,
  author_role text not null,
  body text not null,
  created_at timestamptz not null default now(),
  constraint platform_support_notes_role_valid check (
    author_role in ('super_admin', 'support')
  ),
  constraint platform_support_notes_body_valid check (
    body = btrim(body) and char_length(body) between 1 and 2000
  ),
  constraint platform_support_notes_email_valid check (
    author_email is null or char_length(author_email) <= 254
  ),
  constraint platform_support_notes_created_valid check (isfinite(created_at))
);

create index platform_support_notes_shop_idx
  on public.platform_support_notes (barbershop_id, created_at desc);

alter table public.platform_support_notes enable row level security;
revoke all on table public.platform_support_notes
  from public, anon, authenticated, service_role;

comment on table public.platform_support_notes is
  'Observações internas de suporte por barbearia (histórico de atendimento). RLS ligada, sem políticas; só pelas RPCs service_role da fase 4.';

-- Convite reenviado pelo suporte: quem reenvia pode não ter perfil de
-- barbearia, então created_by passa a aceitar null (o ator real fica na
-- auditoria). Convites emitidos pelo dono continuam com created_by.
alter table public.team_invitations
  alter column created_by drop not null;

comment on column public.team_invitations.created_by is
  'Perfil do dono que emitiu o convite; null quando reenviado pela equipe de suporte (ator registrado na auditoria administrativa).';

-- Super Admin continua sendo só role='super_admin': suporte não entra
-- no painel global financeiro da fase 3.
create or replace function public.platform_admin_check(p_user_id uuid)
returns boolean
language plpgsql stable security definer
set search_path = pg_catalog
as $$
begin
  if p_user_id is null then
    return false;
  end if;
  return exists (
    select 1 from public.platform_admins as a
    where a.user_id = p_user_id and a.role = 'super_admin'
  );
end;
$$;

revoke all on function public.platform_admin_check(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_admin_check(uuid) to service_role;

-- A visão global da fase 3 passa a ser guardada por papel: a função
-- original vira implementação interna sem grant nenhum e a pública
-- nega (auditando) quem é só suporte ou não é da equipe.
alter function public.platform_admin_overview(uuid, text)
  rename to platform_admin_overview_impl;
revoke all on function public.platform_admin_overview_impl(uuid, text)
  from public, anon, authenticated, service_role;

create function public.platform_admin_overview(p_user_id uuid, p_search text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_email text;
begin
  if p_user_id is null then
    return null;
  end if;
  if exists (
    select 1 from public.platform_admins as a
    where a.user_id = p_user_id and a.role = 'super_admin'
  ) then
    return public.platform_admin_overview_impl(p_user_id, p_search);
  end if;
  select u.email into v_email from auth.users as u where u.id = p_user_id;
  insert into public.platform_admin_audit_log (admin_user_id, admin_email, action, metadata)
  values (p_user_id, v_email, 'overview_denied',
    pg_catalog.jsonb_build_object('actor_role', coalesce(
      (select a.role from public.platform_admins as a where a.user_id = p_user_id),
      'none')));
  return null;
end;
$$;

revoke all on function public.platform_admin_overview(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_admin_overview(uuid, text) to service_role;

comment on function public.platform_admin_overview(uuid, text) is
  'Servidor apenas (service_role): visão global do Super Admin (role super_admin), somente leitura e auditada. Suporte e papéis de barbearia recebem null.';

-- Papel de plataforma do usuário da sessão (só o próprio estado).
create function public.platform_staff_role(p_user_id uuid)
returns text
language plpgsql stable security definer
set search_path = pg_catalog
as $$
declare
  v_role text;
begin
  if p_user_id is null then
    return null;
  end if;
  select a.role into v_role
  from public.platform_admins as a where a.user_id = p_user_id;
  return v_role;
end;
$$;

revoke all on function public.platform_staff_role(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_staff_role(uuid) to service_role;

comment on function public.platform_staff_role(uuid) is
  'Servidor apenas (service_role): papel de plataforma do usuário da sessão validada (super_admin/support/null). Não lista a equipe.';

-- Resumo de uma barbearia para o suporte: sem preço, sem forma de
-- pagamento e sem dado de cliente.
create function private.platform_support_shop_json(
  p_barbershop_id uuid, p_now timestamptz)
returns jsonb
language sql stable security definer
set search_path = pg_catalog
as $$
  select pg_catalog.jsonb_build_object(
    'id', b.id,
    'name', b.name,
    'slug', b.slug,
    'active', b.active,
    'created_at', b.created_at,
    'owner_user_id', owner_profile.id,
    'owner_name', owner_profile.display_name,
    'owner_email', owner_user.email,
    'total_users', (
      select pg_catalog.count(*)::integer from public.profiles as p
      where p.barbershop_id = b.id),
    'active_users', (
      select pg_catalog.count(*)::integer from public.profiles as p
      where p.barbershop_id = b.id and p.active is true),
    'owner_users', (
      select pg_catalog.count(*)::integer from public.profiles as p
      where p.barbershop_id = b.id and p.role = 'owner'),
    'barber_users', (
      select pg_catalog.count(*)::integer from public.profiles as p
      where p.barbershop_id = b.id and p.role = 'barber'),
    'total_barbers', (
      select pg_catalog.count(*)::integer from public.barbers as bb
      where bb.barbershop_id = b.id),
    'active_barbers', (
      select pg_catalog.count(*)::integer from public.barbers as bb
      where bb.barbershop_id = b.id and bb.active is true),
    'pending_invitations', (
      select pg_catalog.count(*)::integer from public.team_invitations as i
      where i.barbershop_id = b.id and i.accepted_at is null
        and i.revoked_at is null and i.expires_at > p_now),
    'expired_invitations', (
      select pg_catalog.count(*)::integer from public.team_invitations as i
      where i.barbershop_id = b.id and i.accepted_at is null
        and i.revoked_at is null and i.expires_at <= p_now),
    'subscription', case when s.barbershop_id is null then null else
      pg_catalog.jsonb_build_object(
        'status', s.status,
        'effective_status', private.effective_subscription_status(
          s.status, s.trial_started_at, s.trial_ends_at,
          s.current_period_ends_at, s.grace_until, p_now),
        'plan_code', s.plan_code,
        'plan_name', pl.name,
        'trial_ends_at', s.trial_ends_at,
        'current_period_ends_at', s.current_period_ends_at,
        'grace_until', s.grace_until,
        'canceled_at', s.canceled_at,
        'data_retention_until', s.data_retention_until,
        'updated_at', s.updated_at
      ) end
  )
  from public.barbershops as b
  left join lateral (
    select p.id, p.display_name from public.profiles as p
    where p.barbershop_id = b.id and p.role = 'owner'
    order by p.active desc, p.created_at asc limit 1
  ) as owner_profile on true
  left join auth.users as owner_user on owner_user.id = owner_profile.id
  left join public.tenant_subscriptions as s on s.barbershop_id = b.id
  left join public.commercial_plans as pl on pl.code = s.plan_code
  where b.id = p_barbershop_id;
$$;

revoke all on function private.platform_support_shop_json(uuid, timestamptz)
  from public, anon, authenticated, service_role;

-- Lista de barbearias para atendimento (super_admin e support).
create function public.platform_support_overview(
  p_user_id uuid, p_search text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_role text;
  v_email text;
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search, '')), '');
begin
  if p_user_id is null then
    return pg_catalog.jsonb_build_object('status', 'forbidden');
  end if;
  select a.role, u.email into v_role, v_email
  from public.platform_admins as a
  join auth.users as u on u.id = a.user_id
  where a.user_id = p_user_id;
  if v_role is null then
    select u.email into v_email from auth.users as u where u.id = p_user_id;
    insert into public.platform_admin_audit_log (admin_user_id, admin_email, action, metadata)
    values (p_user_id, v_email, 'support_denied',
      pg_catalog.jsonb_build_object('attempted', 'overview'));
    return pg_catalog.jsonb_build_object('status', 'forbidden');
  end if;

  insert into public.platform_admin_audit_log (admin_user_id, admin_email, action, metadata)
  values (p_user_id, v_email,
    case when v_search is null then 'support_viewed' else 'support_searched' end,
    pg_catalog.jsonb_build_object(
      'actor_role', v_role,
      'search_length', coalesce(pg_catalog.char_length(v_search), 0)));

  return pg_catalog.jsonb_build_object(
    'status', 'ok',
    'generated_at', v_now,
    'staff', pg_catalog.jsonb_build_object(
      'user_id', p_user_id, 'email', v_email, 'role', v_role,
      'display_name', (
        select p.display_name from public.profiles as p where p.id = p_user_id)),
    'barbershops', coalesce((
      select pg_catalog.jsonb_agg(shop order by shop ->> 'created_at' desc)
      from (
        select private.platform_support_shop_json(b.id, v_now) as shop
        from public.barbershops as b
        order by b.created_at desc
        limit 5000
      ) as shops
    ), '[]'::jsonb),
    'recent_actions', coalesce((
      select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at' desc)
      from (
        select pg_catalog.jsonb_build_object(
          'id', l.id, 'actor_email', l.admin_email, 'action', l.action,
          'target_barbershop_id', l.target_barbershop_id,
          'target_barbershop_name', b.name,
          'metadata', l.metadata, 'created_at', l.created_at
        ) as entry
        from public.platform_admin_audit_log as l
        left join public.barbershops as b on b.id = l.target_barbershop_id
        where l.action like 'support\_%'
        order by l.created_at desc, l.id desc
        limit 50
      ) as entries
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.platform_support_overview(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_support_overview(uuid, text) to service_role;

comment on function public.platform_support_overview(uuid, text) is
  'Servidor apenas (service_role): lista de barbearias para suporte (super_admin/support), sem financeiro nem dado de cliente, auditada.';

-- Detalhe de atendimento de uma barbearia: usuários, barbeiros,
-- convites, situação da assinatura, observações e histórico de ações.
create function public.platform_support_barbershop(
  p_user_id uuid, p_barbershop_id uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_role text;
  v_email text;
  v_shop jsonb;
begin
  if p_user_id is null then
    return pg_catalog.jsonb_build_object('status', 'forbidden');
  end if;
  select a.role, u.email into v_role, v_email
  from public.platform_admins as a
  join auth.users as u on u.id = a.user_id
  where a.user_id = p_user_id;
  if v_role is null then
    select u.email into v_email from auth.users as u where u.id = p_user_id;
    insert into public.platform_admin_audit_log
      (admin_user_id, admin_email, action, target_barbershop_id, metadata)
    values (p_user_id, v_email, 'support_denied',
      (select b.id from public.barbershops as b where b.id = p_barbershop_id),
      pg_catalog.jsonb_build_object('attempted', 'barbershop_detail'));
    return pg_catalog.jsonb_build_object('status', 'forbidden');
  end if;

  v_shop := private.platform_support_shop_json(p_barbershop_id, v_now);
  if v_shop is null then
    insert into public.platform_admin_audit_log (admin_user_id, admin_email, action, metadata)
    values (p_user_id, v_email, 'support_action_rejected',
      pg_catalog.jsonb_build_object(
        'actor_role', v_role, 'attempted', 'barbershop_detail',
        'reason', 'barbershop_not_found'));
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;

  insert into public.platform_admin_audit_log
    (admin_user_id, admin_email, action, target_barbershop_id, metadata)
  values (p_user_id, v_email, 'support_shop_viewed', p_barbershop_id,
    pg_catalog.jsonb_build_object('actor_role', v_role));

  return pg_catalog.jsonb_build_object(
    'status', 'ok',
    'generated_at', v_now,
    'staff', pg_catalog.jsonb_build_object(
      'user_id', p_user_id, 'email', v_email, 'role', v_role),
    'barbershop', v_shop,
    'users', coalesce((
      select pg_catalog.jsonb_agg(person order by person ->> 'role', person ->> 'created_at')
      from (
        select pg_catalog.jsonb_build_object(
          'id', p.id, 'display_name', p.display_name, 'role', p.role,
          'active', p.active, 'barber_id', p.barber_id,
          'barber_name', bb.name, 'email', u.email,
          'email_confirmed_at', u.email_confirmed_at,
          'last_sign_in_at', u.last_sign_in_at,
          'banned_until', u.banned_until,
          'created_at', p.created_at
        ) as person
        from public.profiles as p
        left join auth.users as u on u.id = p.id
        left join public.barbers as bb on bb.id = p.barber_id
        where p.barbershop_id = p_barbershop_id
      ) as people
    ), '[]'::jsonb),
    'barbers', coalesce((
      select pg_catalog.jsonb_agg(barber order by barber ->> 'name')
      from (
        select pg_catalog.jsonb_build_object(
          'id', bb.id, 'name', bb.name, 'active', bb.active,
          'linked_user_id', p.id, 'linked_email', u.email,
          'linked_active', p.active
        ) as barber
        from public.barbers as bb
        left join public.profiles as p on p.barber_id = bb.id
        left join auth.users as u on u.id = p.id
        where bb.barbershop_id = p_barbershop_id
      ) as barbers
    ), '[]'::jsonb),
    'invitations', coalesce((
      select pg_catalog.jsonb_agg(invite order by invite ->> 'created_at' desc)
      from (
        select pg_catalog.jsonb_build_object(
          'id', i.id, 'barber_id', i.barber_id, 'barber_name', bb.name,
          'recipient_email', i.recipient_email,
          'created_at', i.created_at, 'expires_at', i.expires_at,
          'accepted_at', i.accepted_at, 'revoked_at', i.revoked_at
        ) as invite
        from public.team_invitations as i
        left join public.barbers as bb on bb.id = i.barber_id
        where i.barbershop_id = p_barbershop_id
        order by i.created_at desc
        limit 50
      ) as invites
    ), '[]'::jsonb),
    'notes', coalesce((
      select pg_catalog.jsonb_agg(note order by note ->> 'created_at' desc)
      from (
        select pg_catalog.jsonb_build_object(
          'id', n.id, 'body', n.body, 'author_email', n.author_email,
          'author_role', n.author_role, 'created_at', n.created_at
        ) as note
        from public.platform_support_notes as n
        where n.barbershop_id = p_barbershop_id
        order by n.created_at desc, n.id desc
        limit 100
      ) as notes
    ), '[]'::jsonb),
    'history', coalesce((
      select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at' desc)
      from (
        select pg_catalog.jsonb_build_object(
          'id', l.id, 'actor_email', l.admin_email, 'action', l.action,
          'metadata', l.metadata, 'created_at', l.created_at
        ) as entry
        from public.platform_admin_audit_log as l
        where l.target_barbershop_id = p_barbershop_id
          and l.action like 'support\_%'
        order by l.created_at desc, l.id desc
        limit 50
      ) as entries
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.platform_support_barbershop(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_support_barbershop(uuid, uuid) to service_role;

comment on function public.platform_support_barbershop(uuid, uuid) is
  'Servidor apenas (service_role): detalhe de atendimento (usuários, convites, assinatura sem valores, observações, histórico), auditado.';

-- Observação interna de atendimento.
create function public.platform_support_add_note(
  p_user_id uuid, p_barbershop_id uuid, p_body text)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_role text;
  v_email text;
  v_body text := pg_catalog.btrim(coalesce(p_body, ''));
  v_note_id bigint;
  v_created timestamptz;
begin
  if p_user_id is null then
    return pg_catalog.jsonb_build_object('status', 'forbidden');
  end if;
  select a.role, u.email into v_role, v_email
  from public.platform_admins as a
  join auth.users as u on u.id = a.user_id
  where a.user_id = p_user_id;
  if v_role is null then
    select u.email into v_email from auth.users as u where u.id = p_user_id;
    insert into public.platform_admin_audit_log
      (admin_user_id, admin_email, action, target_barbershop_id, metadata)
    values (p_user_id, v_email, 'support_denied',
      (select b.id from public.barbershops as b where b.id = p_barbershop_id),
      pg_catalog.jsonb_build_object('attempted', 'add_note'));
    return pg_catalog.jsonb_build_object('status', 'forbidden');
  end if;
  if pg_catalog.char_length(v_body) not between 1 and 2000 then
    insert into public.platform_admin_audit_log
      (admin_user_id, admin_email, action, target_barbershop_id, metadata)
    values (p_user_id, v_email, 'support_action_rejected',
      (select b.id from public.barbershops as b where b.id = p_barbershop_id),
      pg_catalog.jsonb_build_object(
        'actor_role', v_role, 'attempted', 'add_note', 'reason', 'invalid_body'));
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if not exists (select 1 from public.barbershops as b where b.id = p_barbershop_id) then
    insert into public.platform_admin_audit_log (admin_user_id, admin_email, action, metadata)
    values (p_user_id, v_email, 'support_action_rejected',
      pg_catalog.jsonb_build_object(
        'actor_role', v_role, 'attempted', 'add_note',
        'reason', 'barbershop_not_found'));
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;

  insert into public.platform_support_notes
    (barbershop_id, author_user_id, author_email, author_role, body)
  values (p_barbershop_id, p_user_id, v_email, v_role, v_body)
  returning id, created_at into v_note_id, v_created;

  insert into public.platform_admin_audit_log
    (admin_user_id, admin_email, action, target_barbershop_id, metadata)
  values (p_user_id, v_email, 'support_note_added', p_barbershop_id,
    pg_catalog.jsonb_build_object(
      'actor_role', v_role, 'note_id', v_note_id,
      'body_length', pg_catalog.char_length(v_body)));

  return pg_catalog.jsonb_build_object(
    'status', 'ok',
    'note', pg_catalog.jsonb_build_object(
      'id', v_note_id, 'body', v_body, 'author_email', v_email,
      'author_role', v_role, 'created_at', v_created));
end;
$$;

revoke all on function public.platform_support_add_note(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_support_add_note(uuid, uuid, text) to service_role;

comment on function public.platform_support_add_note(uuid, uuid, text) is
  'Servidor apenas (service_role): observação interna de suporte, auditada sem o texto na trilha.';

-- Reenvio de convite de equipe: emite token novo (48h) para o mesmo
-- barbeiro/e-mail e revoga o pendente anterior. O token volta uma vez
-- para o servidor mostrar o link; nunca é gravado nem auditado (só o
-- hash, como no fluxo do dono). Convite já aceito não é reenviado.
create function public.platform_support_resend_invitation(
  p_user_id uuid, p_invitation_id uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_role text;
  v_email text;
  v_invite public.team_invitations%rowtype;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_token text;
  v_new_id uuid;
  v_reason text;
begin
  if p_user_id is null then
    return pg_catalog.jsonb_build_object('status', 'forbidden');
  end if;
  select a.role, u.email into v_role, v_email
  from public.platform_admins as a
  join auth.users as u on u.id = a.user_id
  where a.user_id = p_user_id;
  if v_role is null then
    select u.email into v_email from auth.users as u where u.id = p_user_id;
    insert into public.platform_admin_audit_log (admin_user_id, admin_email, action, metadata)
    values (p_user_id, v_email, 'support_denied',
      pg_catalog.jsonb_build_object('attempted', 'resend_invitation'));
    return pg_catalog.jsonb_build_object('status', 'forbidden');
  end if;

  select i.* into v_invite from public.team_invitations as i
  where i.id = p_invitation_id for update;
  if not found then
    insert into public.platform_admin_audit_log (admin_user_id, admin_email, action, metadata)
    values (p_user_id, v_email, 'support_action_rejected',
      pg_catalog.jsonb_build_object(
        'actor_role', v_role, 'attempted', 'resend_invitation',
        'reason', 'invitation_not_found'));
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;

  perform 1 from public.barbers as bb
  where bb.id = v_invite.barber_id
    and bb.barbershop_id = v_invite.barbershop_id for update;

  v_reason := case
    when v_invite.accepted_at is not null then 'already_accepted'
    when not exists (
      select 1 from public.barbers as bb
      where bb.id = v_invite.barber_id and bb.active is true)
      then 'barber_inactive'
    when exists (
      select 1 from public.profiles as p where p.barber_id = v_invite.barber_id)
      then 'barber_already_linked'
    else null
  end;
  if v_reason is not null then
    insert into public.platform_admin_audit_log
      (admin_user_id, admin_email, action, target_barbershop_id, metadata)
    values (p_user_id, v_email, 'support_action_rejected', v_invite.barbershop_id,
      pg_catalog.jsonb_build_object(
        'actor_role', v_role, 'attempted', 'resend_invitation',
        'reason', v_reason, 'invitation_id', v_invite.id));
    return pg_catalog.jsonb_build_object('status', 'conflict', 'reason', v_reason);
  end if;

  update public.team_invitations as i set revoked_at = v_now
  where i.barber_id = v_invite.barber_id
    and i.barbershop_id = v_invite.barbershop_id
    and i.accepted_at is null and i.revoked_at is null;

  v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.team_invitations
    (barbershop_id, barber_id, recipient_email, token_hash, created_by,
     created_at, expires_at)
  values (v_invite.barbershop_id, v_invite.barber_id, v_invite.recipient_email,
    extensions.digest(v_token, 'sha256'),
    (select p.id from public.profiles as p where p.id = p_user_id),
    v_now, v_now + interval '48 hours')
  returning id into v_new_id;

  insert into public.platform_admin_audit_log
    (admin_user_id, admin_email, action, target_barbershop_id, metadata)
  values (p_user_id, v_email, 'support_invite_resent', v_invite.barbershop_id,
    pg_catalog.jsonb_build_object(
      'actor_role', v_role,
      'previous_invitation_id', v_invite.id,
      'invitation_id', v_new_id,
      'barber_id', v_invite.barber_id));

  return pg_catalog.jsonb_build_object(
    'status', 'ok',
    'invitation_id', v_new_id,
    'barbershop_id', v_invite.barbershop_id,
    'barber_id', v_invite.barber_id,
    'recipient_email', v_invite.recipient_email,
    'token', v_token,
    'expires_at', v_now + interval '48 hours');
exception when integrity_constraint_violation then
  return pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'unavailable');
end;
$$;

revoke all on function public.platform_support_resend_invitation(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_support_resend_invitation(uuid, uuid) to service_role;

comment on function public.platform_support_resend_invitation(uuid, uuid) is
  'Servidor apenas (service_role): reemite convite de equipe pendente/expirado com token novo de 48h, revogando o anterior; auditado sem token nem e-mail na trilha.';

-- Desbloqueio operacional autorizado: reativa barbearia, perfil ou
-- barbeiro inativo, com motivo obrigatório. Não mexe em assinatura,
-- plano, cobrança ou qualquer dado financeiro — bloqueio por
-- inadimplência continua se resolvendo pelo pagamento. Reativar
-- barbeiro respeita o limite do plano contratado.
create function public.platform_support_unblock(
  p_user_id uuid, p_barbershop_id uuid, p_target_type text,
  p_target_id uuid, p_reason text)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_role text;
  v_email text;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_active boolean;
  v_max_barbers integer;
  v_active_barbers integer;
begin
  if p_user_id is null then
    return pg_catalog.jsonb_build_object('status', 'forbidden');
  end if;
  select a.role, u.email into v_role, v_email
  from public.platform_admins as a
  join auth.users as u on u.id = a.user_id
  where a.user_id = p_user_id;
  if v_role is null then
    select u.email into v_email from auth.users as u where u.id = p_user_id;
    insert into public.platform_admin_audit_log
      (admin_user_id, admin_email, action, target_barbershop_id, metadata)
    values (p_user_id, v_email, 'support_denied',
      (select b.id from public.barbershops as b where b.id = p_barbershop_id),
      pg_catalog.jsonb_build_object('attempted', 'unblock'));
    return pg_catalog.jsonb_build_object('status', 'forbidden');
  end if;

  if p_target_type not in ('barbershop', 'profile', 'barber')
    or p_target_id is null
    or pg_catalog.char_length(v_reason) not between 3 and 500 then
    insert into public.platform_admin_audit_log
      (admin_user_id, admin_email, action, target_barbershop_id, metadata)
    values (p_user_id, v_email, 'support_action_rejected',
      (select b.id from public.barbershops as b where b.id = p_barbershop_id),
      pg_catalog.jsonb_build_object(
        'actor_role', v_role, 'attempted', 'unblock', 'reason', 'invalid_input'));
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  if p_target_type = 'barbershop' then
    if p_target_id is distinct from p_barbershop_id then
      return pg_catalog.jsonb_build_object('status', 'not_found');
    end if;
    select b.active into v_active from public.barbershops as b
    where b.id = p_barbershop_id for update;
    if not found then
      return pg_catalog.jsonb_build_object('status', 'not_found');
    end if;
    if v_active is true then
      insert into public.platform_admin_audit_log
        (admin_user_id, admin_email, action, target_barbershop_id, metadata)
      values (p_user_id, v_email, 'support_action_rejected', p_barbershop_id,
        pg_catalog.jsonb_build_object(
          'actor_role', v_role, 'attempted', 'unblock',
          'reason', 'already_active', 'target_type', p_target_type));
      return pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'already_active');
    end if;
    update public.barbershops set active = true, updated_at = v_now
    where id = p_barbershop_id;
  elsif p_target_type = 'profile' then
    -- Isolamento: perfil de outra barbearia é "não encontrado".
    select p.active into v_active from public.profiles as p
    where p.id = p_target_id and p.barbershop_id = p_barbershop_id for update;
    if not found then
      insert into public.platform_admin_audit_log
        (admin_user_id, admin_email, action, target_barbershop_id, metadata)
      values (p_user_id, v_email, 'support_action_rejected', p_barbershop_id,
        pg_catalog.jsonb_build_object(
          'actor_role', v_role, 'attempted', 'unblock',
          'reason', 'target_not_found', 'target_type', p_target_type));
      return pg_catalog.jsonb_build_object('status', 'not_found');
    end if;
    if v_active is true then
      insert into public.platform_admin_audit_log
        (admin_user_id, admin_email, action, target_barbershop_id, metadata)
      values (p_user_id, v_email, 'support_action_rejected', p_barbershop_id,
        pg_catalog.jsonb_build_object(
          'actor_role', v_role, 'attempted', 'unblock',
          'reason', 'already_active', 'target_type', p_target_type,
          'target_id', p_target_id));
      return pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'already_active');
    end if;
    update public.profiles set active = true, updated_at = v_now
    where id = p_target_id and barbershop_id = p_barbershop_id;
  else
    select bb.active into v_active from public.barbers as bb
    where bb.id = p_target_id and bb.barbershop_id = p_barbershop_id for update;
    if not found then
      insert into public.platform_admin_audit_log
        (admin_user_id, admin_email, action, target_barbershop_id, metadata)
      values (p_user_id, v_email, 'support_action_rejected', p_barbershop_id,
        pg_catalog.jsonb_build_object(
          'actor_role', v_role, 'attempted', 'unblock',
          'reason', 'target_not_found', 'target_type', p_target_type));
      return pg_catalog.jsonb_build_object('status', 'not_found');
    end if;
    if v_active is true then
      insert into public.platform_admin_audit_log
        (admin_user_id, admin_email, action, target_barbershop_id, metadata)
      values (p_user_id, v_email, 'support_action_rejected', p_barbershop_id,
        pg_catalog.jsonb_build_object(
          'actor_role', v_role, 'attempted', 'unblock',
          'reason', 'already_active', 'target_type', p_target_type,
          'target_id', p_target_id));
      return pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'already_active');
    end if;
    select pl.max_barbers into v_max_barbers
    from public.tenant_subscriptions as s
    join public.commercial_plans as pl on pl.code = s.plan_code
    where s.barbershop_id = p_barbershop_id;
    if v_max_barbers is not null then
      select pg_catalog.count(*)::integer into v_active_barbers
      from public.barbers as bb
      where bb.barbershop_id = p_barbershop_id and bb.active is true;
      if v_active_barbers >= v_max_barbers then
        insert into public.platform_admin_audit_log
          (admin_user_id, admin_email, action, target_barbershop_id, metadata)
        values (p_user_id, v_email, 'support_action_rejected', p_barbershop_id,
          pg_catalog.jsonb_build_object(
            'actor_role', v_role, 'attempted', 'unblock',
            'reason', 'plan_barber_limit', 'target_type', p_target_type,
            'target_id', p_target_id));
        return pg_catalog.jsonb_build_object(
          'status', 'conflict', 'reason', 'plan_barber_limit');
      end if;
    end if;
    update public.barbers set active = true, updated_at = v_now
    where id = p_target_id and barbershop_id = p_barbershop_id;
  end if;

  insert into public.platform_admin_audit_log
    (admin_user_id, admin_email, action, target_barbershop_id, metadata)
  values (p_user_id, v_email, 'support_access_unblocked', p_barbershop_id,
    pg_catalog.jsonb_build_object(
      'actor_role', v_role, 'target_type', p_target_type,
      'target_id', p_target_id, 'reason', v_reason));

  return pg_catalog.jsonb_build_object(
    'status', 'ok', 'target_type', p_target_type, 'target_id', p_target_id);
end;
$$;

revoke all on function public.platform_support_unblock(uuid, uuid, text, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_support_unblock(uuid, uuid, text, uuid, text)
  to service_role;

comment on function public.platform_support_unblock(uuid, uuid, text, uuid, text) is
  'Servidor apenas (service_role): reativa barbearia/perfil/barbeiro inativo com motivo obrigatório e auditoria. Nunca altera assinatura ou financeiro.';

-- Verificação somente leitura; todos os resultados devem ser true.
select role_name, table_name,
  not has_table_privilege(role_name, table_name, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as table_access_denied
from unnest(array['anon', 'authenticated', 'service_role']) as roles(role_name)
cross join unnest(array['public.platform_admins', 'public.platform_admin_audit_log', 'public.platform_support_notes']) as tables(table_name);
