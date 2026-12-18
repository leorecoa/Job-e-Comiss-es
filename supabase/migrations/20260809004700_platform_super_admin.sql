-- Fase 3 da finalização comercial (Super Admin global).
--
-- Painel administrativo do dono do SaaS, cross-tenant e somente leitura
-- nesta fase. Modelo de permissão (auditado na fase 1): os papéis
-- existentes em profiles são só 'owner'/'barber', sempre presos a uma
-- barbearia — não servem para o dono da plataforma e mexer neles
-- arriscaria o isolamento. Por isso nasce uma tabela separada,
-- platform_admins: quem está nela (por user_id do Supabase Auth) é
-- super admin; ninguém entra por cadastro, convite ou frontend.
--
-- Superfície nova, toda service_role (servidor Vercel), nunca navegador:
--   platform_admin_check(uuid)          usuário é super admin?
--   platform_admin_overview(uuid, text) visão global + auditoria da leitura
-- As tabelas novas nascem fechadas (RLS ligada, sem políticas e sem CRUD
-- direto para anon/authenticated/service_role), no mesmo padrão das
-- tabelas comerciais (035/043/044). RLS das tabelas existentes não muda.
--
-- Compatibilidade: o código da fase 3 degrada sem esta migração — os
-- endpoints /api/admin/* respondem indisponível e o restante do app não
-- muda. Aplicação remota é manual (depois da 046) e o primeiro super
-- admin é inserido pelo Leandro no SQL Editor; ver docs/super-admin.md.
-- Nenhum segredo, nenhum dado de cartão/CPF: eventos de pagamento são os
-- metadados já registrados em billing_webhook_events (044/046).

-- Quem pode ver o painel global. Inserção só manual/administrativa
-- (SQL Editor do Supabase); não há tela nem endpoint de concessão.
create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  note text,
  created_at timestamptz not null default now(),
  constraint platform_admins_note_valid check (
    note is null or char_length(note) between 1 and 200
  ),
  constraint platform_admins_created_valid check (isfinite(created_at))
);

-- Trilha de auditoria administrativa: quem leu o painel global, quando e
-- com que busca (só o tamanho do termo, nunca o termo — pode conter
-- e-mail de cliente). Sem FK para auth.users: a trilha sobrevive à
-- exclusão do usuário administrador.
create table public.platform_admin_audit_log (
  id bigint generated always as identity primary key,
  admin_user_id uuid not null,
  admin_email text,
  action text not null,
  target_barbershop_id uuid references public.barbershops(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint platform_admin_audit_action_valid check (
    action in ('overview_viewed', 'overview_searched', 'overview_denied')
  ),
  constraint platform_admin_audit_email_valid check (
    admin_email is null or char_length(admin_email) <= 254
  ),
  constraint platform_admin_audit_metadata_valid check (
    pg_catalog.jsonb_typeof(metadata) = 'object'
  ),
  constraint platform_admin_audit_created_valid check (isfinite(created_at))
);

create index platform_admin_audit_log_created_idx
  on public.platform_admin_audit_log (created_at desc);

alter table public.platform_admins enable row level security;
alter table public.platform_admin_audit_log enable row level security;
revoke all on table public.platform_admins, public.platform_admin_audit_log
  from public, anon, authenticated, service_role;

comment on table public.platform_admins is
  'Super admins da plataforma (dono do SaaS), por user_id do Auth. Concessão só manual no SQL Editor; nenhum papel de barbearia (owner/barber) concede este acesso.';
comment on table public.platform_admin_audit_log is
  'Auditoria das leituras do painel global (quem, quando, ação). Sem termo de busca nem dado sensível; acesso só pelas RPCs service_role da fase 3.';

-- Checagem leve para o servidor decidir se mostra o atalho do painel.
-- Retorna só o próprio estado; não revela quem são os super admins.
create function public.platform_admin_check(p_user_id uuid)
returns boolean
language plpgsql stable security definer
set search_path = pg_catalog
as $$
begin
  if p_user_id is null then
    return false;
  end if;
  return exists (
    select 1 from public.platform_admins as a where a.user_id = p_user_id
  );
end;
$$;

revoke all on function public.platform_admin_check(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_admin_check(uuid) to service_role;

comment on function public.platform_admin_check(uuid) is
  'Servidor apenas (service_role): o usuário da sessão validada é super admin? Não lista administradores.';

-- Visão global somente leitura. Retorna null para quem não é super admin
-- (o endpoint traduz para 403) e registra a tentativa negada na
-- auditoria. Para o super admin, devolve barbearias com dono, equipe,
-- clientes atendidos e assinatura/plano (estado efetivo calculado pela
-- regra única da 043), planos com limites, eventos de pagamento já
-- registrados e a trilha de auditoria recente. IDs do Asaas e dados de
-- pagamento sensíveis nunca entram na resposta.
create function public.platform_admin_overview(p_user_id uuid, p_search text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_email text;
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search, '')), '');
  v_result jsonb;
begin
  if p_user_id is null then
    return null;
  end if;

  select u.email into v_email from auth.users as u where u.id = p_user_id;

  if not exists (
    select 1 from public.platform_admins as a where a.user_id = p_user_id
  ) then
    insert into public.platform_admin_audit_log (admin_user_id, admin_email, action)
    values (p_user_id, v_email, 'overview_denied');
    return null;
  end if;

  insert into public.platform_admin_audit_log (admin_user_id, admin_email, action, metadata)
  values (
    p_user_id,
    v_email,
    case when v_search is null then 'overview_viewed' else 'overview_searched' end,
    pg_catalog.jsonb_build_object('search_length', coalesce(pg_catalog.char_length(v_search), 0))
  );

  select pg_catalog.jsonb_build_object(
    'generated_at', v_now,
    'admin', pg_catalog.jsonb_build_object(
      'user_id', p_user_id,
      'email', v_email,
      'display_name', (
        select p.display_name from public.profiles as p where p.id = p_user_id
      )
    ),
    'barbershops', coalesce((
      select pg_catalog.jsonb_agg(shop order by shop ->> 'created_at' desc)
      from (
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
            where p.barbershop_id = b.id
          ),
          'active_users', (
            select pg_catalog.count(*)::integer from public.profiles as p
            where p.barbershop_id = b.id and p.active is true
          ),
          'owner_users', (
            select pg_catalog.count(*)::integer from public.profiles as p
            where p.barbershop_id = b.id and p.role = 'owner'
          ),
          'barber_users', (
            select pg_catalog.count(*)::integer from public.profiles as p
            where p.barbershop_id = b.id and p.role = 'barber'
          ),
          'total_barbers', (
            select pg_catalog.count(*)::integer from public.barbers as bb
            where bb.barbershop_id = b.id
          ),
          'active_barbers', (
            select pg_catalog.count(*)::integer from public.barbers as bb
            where bb.barbershop_id = b.id and bb.active is true
          ),
          'total_clients', (
            select pg_catalog.count(distinct a.client_phone)::integer
            from public.appointments as a
            where a.barbershop_id = b.id
          ),
          'subscription', case when s.barbershop_id is null then null else
            pg_catalog.jsonb_build_object(
              'status', s.status,
              'effective_status', private.effective_subscription_status(
                s.status, s.trial_started_at, s.trial_ends_at,
                s.current_period_ends_at, s.grace_until, v_now),
              'plan_code', s.plan_code,
              'plan_name', pl.name,
              'price_cents', pl.price_cents,
              'max_barbers', pl.max_barbers,
              'trial_days', pl.trial_days,
              'payment_method', s.payment_method,
              'created_at', s.created_at,
              'updated_at', s.updated_at,
              'trial_started_at', s.trial_started_at,
              'trial_ends_at', s.trial_ends_at,
              'current_period_started_at', s.current_period_started_at,
              'current_period_ends_at', s.current_period_ends_at,
              'grace_until', s.grace_until,
              'canceled_at', s.canceled_at,
              'data_retention_until', s.data_retention_until
            ) end
        ) as shop
        from public.barbershops as b
        left join lateral (
          select p.id, p.display_name
          from public.profiles as p
          where p.barbershop_id = b.id and p.role = 'owner'
          order by p.active desc, p.created_at asc
          limit 1
        ) as owner_profile on true
        left join auth.users as owner_user on owner_user.id = owner_profile.id
        left join public.tenant_subscriptions as s on s.barbershop_id = b.id
        left join public.commercial_plans as pl on pl.code = s.plan_code
        order by b.created_at desc
        limit 5000
      ) as shops
    ), '[]'::jsonb),
    'plans', coalesce((
      select pg_catalog.jsonb_agg(plan order by plan ->> 'code')
      from (
        select pg_catalog.jsonb_build_object(
          'code', pl.code,
          'name', pl.name,
          'price_cents', pl.price_cents,
          'max_barbers', pl.max_barbers,
          'trial_days', pl.trial_days
        ) as plan
        from public.commercial_plans as pl
      ) as plans
    ), '[]'::jsonb),
    'payment_events', coalesce((
      select pg_catalog.jsonb_agg(event order by event ->> 'processed_at' desc)
      from (
        select pg_catalog.jsonb_build_object(
          'event_id', e.event_id,
          'event_type', e.event_type,
          'result', e.result,
          'processed_at', e.processed_at,
          'barbershop_id', e.barbershop_id,
          'barbershop_name', b.name
        ) as event
        from public.billing_webhook_events as e
        left join public.barbershops as b on b.id = e.barbershop_id
        order by e.processed_at desc
        limit 50
      ) as events
    ), '[]'::jsonb),
    'audit_log', coalesce((
      select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at' desc)
      from (
        select pg_catalog.jsonb_build_object(
          'id', l.id,
          'admin_user_id', l.admin_user_id,
          'admin_email', l.admin_email,
          'action', l.action,
          'target_barbershop_id', l.target_barbershop_id,
          'metadata', l.metadata,
          'created_at', l.created_at
        ) as entry
        from public.platform_admin_audit_log as l
        order by l.created_at desc, l.id desc
        limit 50
      ) as entries
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.platform_admin_overview(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_admin_overview(uuid, text) to service_role;

comment on function public.platform_admin_overview(uuid, text) is
  'Servidor apenas (service_role): visão global do Super Admin, somente leitura e auditada. Null para quem não é super admin; sem IDs do Asaas nem dado sensível.';

-- Verificação somente leitura; todos os resultados devem ser true.
select role_name, table_name,
  not has_table_privilege(role_name, table_name, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as table_access_denied
from unnest(array['anon', 'authenticated', 'service_role']) as roles(role_name)
cross join unnest(array['public.platform_admins', 'public.platform_admin_audit_log']) as tables(table_name);
