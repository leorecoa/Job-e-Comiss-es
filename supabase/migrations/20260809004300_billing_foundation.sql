-- Etapa E1 (cobrança — fundação): modelo de assinatura e estado efetivo.
-- Reaproveita commercial_plans/tenant_subscriptions (035), o leitor do dono
-- (037), o writer administrativo (038/041) e o resolver de entitlement
-- (040/042). Sem integração Asaas ainda: nenhum checkout, webhook ou cobrança.
--
-- Decisão para barbearias existentes (menos disruptiva): NÃO há backfill.
-- Barbearia sem linha em tenant_subscriptions continua "unassigned" e mantém
-- o comportamento atual (grandfather), como nas migrações 035-042. O teste
-- grátis de 14 dias só começa quando uma assinatura for criada explicitamente
-- (etapa E2, no cadastro/checkout, ou atribuição administrativa). Ninguém é
-- bloqueado pela simples aplicação desta migração.

-- Catálogo de planos ganha preço/limite/teste. Colunas anuláveis porque planos
-- legados (ex.: founding_partner) não têm preço nem limite aprovados.
alter table public.commercial_plans
  add column price_cents integer,
  add column max_barbers integer,
  add column trial_days integer,
  add constraint commercial_plans_price_valid check (
    price_cents is null or price_cents >= 0
  ),
  add constraint commercial_plans_max_barbers_valid check (
    max_barbers is null or max_barbers > 0
  ),
  add constraint commercial_plans_trial_days_valid check (
    trial_days is null or trial_days >= 0
  );

-- Planos aprovados: Essencial R$ 49,90/mês (1-2 barbeiros) e
-- Equipe R$ 79,90/mês (3-5 barbeiros), teste grátis de 14 dias sem cartão.
-- Mesmo padrão de 039: identidade existente divergente nunca é sobrescrita.
do $$
declare
  v_plan record;
begin
  insert into public.commercial_plans (code, name, price_cents, max_barbers, trial_days)
  values
    ('essencial', 'Essencial', 4990, 2, 14),
    ('equipe', 'Equipe', 7990, 5, 14)
  on conflict (code) do nothing;

  -- Completa apenas campos ainda vazios de um plano pré-existente.
  update public.commercial_plans as p
  set price_cents = coalesce(p.price_cents, v.price_cents),
      max_barbers = coalesce(p.max_barbers, v.max_barbers),
      trial_days = coalesce(p.trial_days, v.trial_days)
  from (values
    ('essencial', 'Essencial', 4990, 2, 14),
    ('equipe', 'Equipe', 7990, 5, 14)
  ) as v(code, name, price_cents, max_barbers, trial_days)
  where p.code = v.code;

  for v_plan in
    select * from (values
      ('essencial', 'Essencial', 4990, 2, 14),
      ('equipe', 'Equipe', 7990, 5, 14)
    ) as v(code, name, price_cents, max_barbers, trial_days)
  loop
    if not exists (
      select 1 from public.commercial_plans as p
      where p.code = v_plan.code
        and p.name = v_plan.name
        and p.price_cents = v_plan.price_cents
        and p.max_barbers = v_plan.max_barbers
        and p.trial_days = v_plan.trial_days
      for update
    ) then
      raise exception using errcode = 'P0001', message = 'BILLING_PLAN_CONFLICT';
    end if;
  end loop;
end;
$$;

-- Campos de cobrança na assinatura atual (uma linha por barbearia).
-- asaas_* são preenchidos só na E2; aqui ficam anuláveis e sem valores.
alter table public.tenant_subscriptions
  add column grace_until timestamptz,
  add column canceled_at timestamptz,
  add column data_retention_until timestamptz,
  add column payment_method text,
  add column asaas_customer_id text,
  add column asaas_subscription_id text,
  add constraint tenant_subscriptions_grace_valid check (
    grace_until is null or isfinite(grace_until)
  ),
  add constraint tenant_subscriptions_canceled_valid check (
    canceled_at is null or isfinite(canceled_at)
  ),
  add constraint tenant_subscriptions_retention_valid check (
    data_retention_until is null
    or (isfinite(data_retention_until)
      and (canceled_at is null or data_retention_until >= canceled_at))
  ),
  add constraint tenant_subscriptions_payment_method_valid check (
    payment_method is null or payment_method in ('pix', 'credit_card')
  ),
  add constraint tenant_subscriptions_asaas_customer_valid check (
    asaas_customer_id is null
    or asaas_customer_id ~ '^[A-Za-z0-9_-]{1,128}$'
  ),
  add constraint tenant_subscriptions_asaas_subscription_valid check (
    asaas_subscription_id is null
    or asaas_subscription_id ~ '^[A-Za-z0-9_-]{1,128}$'
  );

-- Estados persistidos ganham past_due/blocked (a E2/webhook pode gravá-los),
-- sem remover os legados pending/trialing/paused já usados por 035-042.
alter table public.tenant_subscriptions
  drop constraint tenant_subscriptions_status_valid,
  add constraint tenant_subscriptions_status_valid check (
    status in ('pending', 'trialing', 'active', 'past_due', 'blocked', 'paused', 'canceled')
  );

create unique index tenant_subscriptions_asaas_customer_unique
  on public.tenant_subscriptions (asaas_customer_id)
  where asaas_customer_id is not null;
create unique index tenant_subscriptions_asaas_subscription_unique
  on public.tenant_subscriptions (asaas_subscription_id)
  where asaas_subscription_id is not null;
create index tenant_subscriptions_status_grace_idx
  on public.tenant_subscriptions (status, grace_until);

comment on column public.commercial_plans.price_cents is
  'Preço mensal em centavos (BRL). NULL em planos legados sem preço aprovado.';
comment on column public.commercial_plans.max_barbers is
  'Limite de barbeiros do plano. NULL = sem limite definido (legado).';
comment on column public.tenant_subscriptions.grace_until is
  'Fim da tolerância de 3 dias (exclusivo). NULL = calculado como vencimento + 72h.';
comment on column public.tenant_subscriptions.data_retention_until is
  'Cancelou: dados mantidos até esta data (cancelamento + 30 dias). Sem exclusão automática nesta etapa.';
comment on column public.tenant_subscriptions.payment_method is
  'pix ou credit_card (Asaas, etapa E2). NULL antes da primeira cobrança.';
comment on column public.tenant_subscriptions.asaas_customer_id is
  'ID do cliente no Asaas (E2). Nunca exposto ao navegador.';
comment on column public.tenant_subscriptions.asaas_subscription_id is
  'ID da assinatura no Asaas (E2). Nunca exposto ao navegador.';

-- Estado efetivo calculado a partir das datas (fonte única da regra):
-- trial dentro da janela; vencido (teste ou período) entra em past_due por
-- 3 dias de tolerância; depois blocked (agenda visível, sem novos
-- agendamentos até pagar). Pagou (status volta a active com novo período)
-- libera. canceled/paused/pending não aceitam novos agendamentos.
create function private.effective_subscription_status(
  p_status text,
  p_trial_started_at timestamptz,
  p_trial_ends_at timestamptz,
  p_current_period_ends_at timestamptz,
  p_grace_until timestamptz,
  p_at timestamptz
)
returns text
language plpgsql stable
set search_path = pg_catalog
as $$
declare
  v_due timestamptz;
  v_grace timestamptz;
begin
  if p_status is null then
    return 'unassigned';
  end if;
  if p_status = 'canceled' then
    return 'canceled';
  end if;
  if p_status in ('pending') then
    return 'pending';
  end if;
  if p_status in ('blocked', 'paused') then
    return 'blocked';
  end if;
  if p_status = 'trialing' then
    if p_at < p_trial_started_at then
      return 'pending';
    end if;
    if p_at < p_trial_ends_at then
      return 'trial';
    end if;
    v_due := p_trial_ends_at;
  elsif p_status = 'active' then
    if p_current_period_ends_at is null or p_at < p_current_period_ends_at then
      return 'active';
    end if;
    v_due := p_current_period_ends_at;
  elsif p_status = 'past_due' then
    v_due := coalesce(p_current_period_ends_at, p_trial_ends_at);
    if v_due is null and p_grace_until is null then
      return 'past_due';
    end if;
  else
    raise exception using errcode = 'P0001', message = 'COMMERCIAL_ENTITLEMENT_STATUS_INVALID';
  end if;

  v_grace := coalesce(p_grace_until, v_due + interval '72 hours');
  if p_at < v_grace then
    return 'past_due';
  end if;
  return 'blocked';
end;
$$;

revoke execute on function private.effective_subscription_status(text, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;

comment on function private.effective_subscription_status(text, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz) is
  'Estado efetivo: unassigned/pending/trial/active/past_due/blocked/canceled. Tolerância de 72h após o vencimento; fronteiras [início, fim).';

-- Resolver 040 passa a usar o estado efetivo: past_due (tolerância) ainda
-- aceita novos agendamentos; blocked não. Assinatura/retorno inalterados,
-- então o enforcement do booking público (042) herda a regra sem mudança.
create or replace function private.resolve_tenant_entitlements(p_barbershop_id uuid)
returns table (
  commercial_status text,
  commercial_condition text,
  can_create_internal_appointment boolean,
  can_accept_public_booking boolean,
  reason text,
  evaluated_at timestamptz
)
language plpgsql volatile security invoker
set search_path = pg_catalog
as $$
declare
  v_state record;
  v_effective text;
begin
  if p_barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'COMMERCIAL_ENTITLEMENT_TENANT_REQUIRED';
  end if;

  select s.barbershop_id as subscription_tenant, s.status, s.plan_code,
    s.trial_started_at, s.trial_ends_at, s.current_period_ends_at, s.grace_until,
    p.code as matched_plan_code
  into v_state
  from public.barbershops as b
  left join public.tenant_subscriptions as s on s.barbershop_id = b.id
  left join public.commercial_plans as p on p.code = s.plan_code
  where b.id = p_barbershop_id;

  if not found then
    raise exception using errcode = 'P0001', message = 'COMMERCIAL_ENTITLEMENT_TENANT_NOT_FOUND';
  end if;

  evaluated_at := pg_catalog.clock_timestamp();
  commercial_status := v_state.status;
  if v_state.subscription_tenant is null then
    commercial_condition := 'unassigned';
  else
    if v_state.matched_plan_code is null
      or pg_catalog.char_length(v_state.plan_code) not between 1 and 64
      or v_state.plan_code !~ '^[a-z][a-z0-9_]*$' then
      raise exception using errcode = 'P0001', message = 'COMMERCIAL_ENTITLEMENT_PLAN_INVALID';
    end if;
    if v_state.status is null or v_state.status not in ('pending', 'trialing', 'active', 'past_due', 'blocked', 'paused', 'canceled') then
      raise exception using errcode = 'P0001', message = 'COMMERCIAL_ENTITLEMENT_STATUS_INVALID';
    end if;
    if (v_state.trial_started_at is null) <> (v_state.trial_ends_at is null)
      or (v_state.status = 'trialing' and v_state.trial_started_at is null)
      or (v_state.trial_started_at is not null and (
        not pg_catalog.isfinite(v_state.trial_started_at)
        or not pg_catalog.isfinite(v_state.trial_ends_at)
        or v_state.trial_started_at >= v_state.trial_ends_at
      )) then
      raise exception using errcode = 'P0001', message = 'COMMERCIAL_ENTITLEMENT_TRIAL_INVALID';
    end if;

    v_effective := private.effective_subscription_status(
      v_state.status, v_state.trial_started_at, v_state.trial_ends_at,
      v_state.current_period_ends_at, v_state.grace_until, evaluated_at);
    commercial_condition := case
      when v_effective = 'trial' then 'trial_valid'
      when v_effective = 'pending' and v_state.status = 'trialing' then 'trial_not_started'
      else v_effective
    end;
  end if;

  can_create_internal_appointment := commercial_condition in ('unassigned', 'trial_valid', 'active', 'past_due');
  can_accept_public_booking := can_create_internal_appointment;
  reason := case commercial_condition
    when 'unassigned' then 'UNASSIGNED_COMPATIBILITY'
    when 'pending' then 'COMMERCIAL_PENDING'
    when 'trial_valid' then 'TRIAL_VALID'
    when 'trial_not_started' then 'TRIAL_NOT_STARTED'
    when 'active' then 'COMMERCIAL_ACTIVE'
    when 'past_due' then 'COMMERCIAL_PAST_DUE'
    when 'blocked' then case when v_state.status = 'paused' then 'COMMERCIAL_PAUSED' else 'COMMERCIAL_BLOCKED' end
    when 'canceled' then 'COMMERCIAL_CANCELED'
  end;
  return next;
end;
$$;

revoke execute on function private.resolve_tenant_entitlements(uuid)
  from public, anon, authenticated, service_role;

-- Leitura do dono: estado da assinatura já com o estado efetivo calculado.
-- Mesmo padrão do leitor 037 (owner ativo, tenant derivado de auth.uid()).
-- IDs do Asaas nunca são retornados ao navegador.
create function public.get_tenant_subscription_state()
returns table (
  status text,
  effective_status text,
  plan_code text,
  plan_name text,
  price_cents integer,
  max_barbers integer,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  grace_until timestamptz,
  payment_method text,
  can_create_new_appointments boolean,
  evaluated_at timestamptz
)
language plpgsql stable security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_tenant_id uuid;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'TENANT_SUBSCRIPTION_STATE_FORBIDDEN';
  end if;

  select p.barbershop_id into v_tenant_id
  from public.profiles as p
  join public.barbershops as b on b.id = p.barbershop_id
  where p.id = v_user_id and p.active is true and p.role = 'owner';

  if not found or v_tenant_id is null then
    raise exception using errcode = 'P0001', message = 'TENANT_SUBSCRIPTION_STATE_FORBIDDEN';
  end if;

  return query
  select
    coalesce(s.status, 'unassigned'),
    private.effective_subscription_status(
      s.status, s.trial_started_at, s.trial_ends_at,
      s.current_period_ends_at, s.grace_until, v_now),
    s.plan_code,
    pl.name,
    pl.price_cents,
    pl.max_barbers,
    s.trial_ends_at,
    s.current_period_ends_at,
    case
      when s.grace_until is not null then s.grace_until
      when private.effective_subscription_status(
        s.status, s.trial_started_at, s.trial_ends_at,
        s.current_period_ends_at, s.grace_until, v_now) in ('past_due', 'blocked')
        then coalesce(s.current_period_ends_at, s.trial_ends_at) + interval '72 hours'
      else null
    end,
    s.payment_method,
    private.effective_subscription_status(
      s.status, s.trial_started_at, s.trial_ends_at,
      s.current_period_ends_at, s.grace_until, v_now)
      in ('unassigned', 'trial', 'active', 'past_due'),
    v_now
  from (values (v_tenant_id)) as tenant(id)
  left join public.tenant_subscriptions as s on s.barbershop_id = tenant.id
  left join public.commercial_plans as pl on pl.code = s.plan_code;
end;
$$;

revoke all on function public.get_tenant_subscription_state()
  from public, anon, authenticated, service_role;
grant execute on function public.get_tenant_subscription_state() to authenticated;

comment on function public.get_tenant_subscription_state() is
  'Dono ativo apenas; tenant derivado de auth.uid()/perfil. Sem assinatura = unassigned (grandfather). Estado efetivo com tolerância de 3 dias; IDs Asaas não expostos.';

-- RLS/ACL das tabelas permanecem as de 035 (RLS ligada, sem políticas,
-- sem CRUD direto para anon/authenticated/service_role). Verificação:
select role_name, table_name,
  not has_table_privilege(role_name, table_name, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as table_access_denied
from unnest(array['anon', 'authenticated', 'service_role']) as roles(role_name)
cross join unnest(array['public.commercial_plans', 'public.tenant_subscriptions']) as tables(table_name);
