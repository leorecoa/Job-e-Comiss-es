-- Etapa E2 (cobrança Asaas — integração preparada).
-- Sem chaves no banco nem no código: ASAAS_API_KEY/ASAAS_WEBHOOK_TOKEN/ASAAS_ENV
-- vivem só nas variáveis de servidor da Vercel. Sem elas, os endpoints
-- api/billing/* respondem indisponível e nada muda no app (grandfather da E1).
--
-- Superfície nova, toda service_role (servidor Vercel), nunca navegador:
--   billing_owner_context(uuid)        dono -> tenant/assinatura atual
--   billing_get_plan(text)             preço/limite/teste vêm do banco
--   billing_upsert_subscription(...)   grava assinatura criada no Asaas
--   billing_cancel_subscription(uuid)  cancela + retenção de 30 dias
--   billing_apply_webhook_event(...)   idempotente por event id do Asaas
-- Tabelas comerciais continuam fechadas (035/043): RLS sem políticas e sem
-- CRUD direto para anon/authenticated/service_role.

-- Registro de eventos de webhook já processados (idempotência). O Asaas
-- entrega "at least once": o mesmo evento pode chegar repetido e o id do
-- evento (evt_...) é a chave. Sem payload bruto: só metadados mínimos.
create table public.billing_webhook_events (
  event_id text primary key,
  event_type text not null,
  asaas_subscription_id text,
  barbershop_id uuid references public.barbershops(id) on delete restrict,
  result text not null,
  processed_at timestamptz not null default now(),
  constraint billing_webhook_events_id_valid check (
    char_length(event_id) between 1 and 128
    and event_id ~ '^[A-Za-z0-9_-]+$'
  ),
  constraint billing_webhook_events_type_valid check (
    char_length(event_type) between 1 and 64
    and event_type ~ '^[A-Z][A-Z0-9_]*$'
  ),
  constraint billing_webhook_events_subscription_valid check (
    asaas_subscription_id is null
    or asaas_subscription_id ~ '^[A-Za-z0-9_-]{1,128}$'
  ),
  constraint billing_webhook_events_result_valid check (
    result in ('processed', 'processed_noop', 'ignored_unknown_subscription',
      'ignored_tenant_mismatch', 'ignored_event', 'ignored_canceled')
  )
);

alter table public.billing_webhook_events enable row level security;
revoke all on table public.billing_webhook_events
  from public, anon, authenticated, service_role;

comment on table public.billing_webhook_events is
  'Eventos de webhook do Asaas já processados (idempotência por event_id). Sem payload bruto nem dados sensíveis. Acesso só pelas RPCs service_role da E2.';

-- Contexto do dono para o endpoint autenticado: o servidor valida a sessão
-- Supabase e passa o user id; o tenant é derivado do perfil (dono ativo),
-- nunca de um id enviado pelo navegador. IDs do Asaas vão só para o servidor.
create function public.billing_owner_context(p_user_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog
as $$
declare
  v_result jsonb;
begin
  if p_user_id is null then
    return null;
  end if;

  select pg_catalog.jsonb_build_object(
    'barbershop_id', b.id,
    'barbershop_name', b.name,
    'owner_name', p.display_name,
    'active_barbers', (
      select pg_catalog.count(*)::integer
      from public.barbers as bb
      where bb.barbershop_id = b.id and bb.active is true
    ),
    'subscription', case when s.barbershop_id is null then null else
      pg_catalog.jsonb_build_object(
        'status', s.status,
        'plan_code', s.plan_code,
        'payment_method', s.payment_method,
        'asaas_customer_id', s.asaas_customer_id,
        'asaas_subscription_id', s.asaas_subscription_id,
        'trial_started_at', s.trial_started_at,
        'trial_ends_at', s.trial_ends_at,
        'current_period_started_at', s.current_period_started_at,
        'current_period_ends_at', s.current_period_ends_at
      ) end
  )
  into v_result
  from public.profiles as p
  join public.barbershops as b on b.id = p.barbershop_id
  left join public.tenant_subscriptions as s on s.barbershop_id = b.id
  where p.id = p_user_id and p.active is true and p.role = 'owner';

  return v_result;
end;
$$;

revoke all on function public.billing_owner_context(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_owner_context(uuid) to service_role;

-- Plano pelo código: preço, limite e teste sempre do banco (commercial_plans),
-- nunca do frontend. Plano sem preço aprovado (legado) retorna price_cents
-- nulo e o endpoint recusa a assinatura.
create function public.billing_get_plan(p_plan_code text)
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog
as $$
declare
  v_result jsonb;
begin
  if p_plan_code is null or p_plan_code !~ '^[a-z][a-z0-9_]{0,63}$' then
    return null;
  end if;

  select pg_catalog.jsonb_build_object(
    'code', pl.code,
    'name', pl.name,
    'price_cents', pl.price_cents,
    'max_barbers', pl.max_barbers,
    'trial_days', pl.trial_days
  )
  into v_result
  from public.commercial_plans as pl
  where pl.code = p_plan_code;

  return v_result;
end;
$$;

revoke all on function public.billing_get_plan(text)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_get_plan(text) to service_role;

-- Grava/atualiza a assinatura depois que o Asaas confirmou a criação (ou a
-- troca de plano). Valida de novo no banco: plano com preço, limite de
-- barbeiros do plano e formatos. Erros com código estável para o servidor
-- traduzir sem vazar detalhe interno.
create function public.billing_upsert_subscription(
  p_barbershop_id uuid,
  p_plan_code text,
  p_status text,
  p_trial_started_at timestamptz,
  p_trial_ends_at timestamptz,
  p_current_period_started_at timestamptz,
  p_current_period_ends_at timestamptz,
  p_payment_method text,
  p_asaas_customer_id text,
  p_asaas_subscription_id text
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_plan record;
  v_active_barbers integer;
  v_row public.tenant_subscriptions%rowtype;
begin
  if p_barbershop_id is null
    or p_plan_code is null
    or p_status is null or p_status not in ('pending', 'trialing', 'active', 'past_due', 'blocked', 'paused')
    or p_payment_method is null or p_payment_method not in ('pix', 'credit_card')
    or p_asaas_customer_id is null or p_asaas_customer_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_asaas_subscription_id is null or p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;

  select pl.code, pl.price_cents, pl.max_barbers into v_plan
  from public.commercial_plans as pl
  where pl.code = p_plan_code
  for share;
  if not found or v_plan.price_cents is null or v_plan.price_cents <= 0 then
    raise exception using errcode = 'P0001', message = 'BILLING_PLAN_NOT_SELLABLE';
  end if;

  select pg_catalog.count(*)::integer into v_active_barbers
  from public.barbers as bb
  where bb.barbershop_id = p_barbershop_id and bb.active is true;
  if v_plan.max_barbers is not null and v_active_barbers > v_plan.max_barbers then
    raise exception using errcode = 'P0001', message = 'BILLING_BARBER_LIMIT_EXCEEDED';
  end if;

  insert into public.tenant_subscriptions as s (
    barbershop_id, plan_code, status,
    trial_started_at, trial_ends_at,
    current_period_started_at, current_period_ends_at,
    grace_until, canceled_at, data_retention_until,
    payment_method, asaas_customer_id, asaas_subscription_id
  ) values (
    p_barbershop_id, p_plan_code, p_status,
    p_trial_started_at, p_trial_ends_at,
    p_current_period_started_at, p_current_period_ends_at,
    null, null, null,
    p_payment_method, p_asaas_customer_id, p_asaas_subscription_id
  )
  on conflict (barbershop_id) do update set
    plan_code = excluded.plan_code,
    status = excluded.status,
    trial_started_at = excluded.trial_started_at,
    trial_ends_at = excluded.trial_ends_at,
    current_period_started_at = excluded.current_period_started_at,
    current_period_ends_at = excluded.current_period_ends_at,
    grace_until = case when excluded.status in ('trialing', 'active')
      then null else s.grace_until end,
    canceled_at = null,
    data_retention_until = null,
    payment_method = excluded.payment_method,
    asaas_customer_id = excluded.asaas_customer_id,
    asaas_subscription_id = excluded.asaas_subscription_id,
    updated_at = pg_catalog.clock_timestamp()
  returning s.* into v_row;

  return pg_catalog.jsonb_build_object(
    'status', v_row.status,
    'plan_code', v_row.plan_code,
    'payment_method', v_row.payment_method,
    'trial_ends_at', v_row.trial_ends_at,
    'current_period_ends_at', v_row.current_period_ends_at
  );
end;
$$;

revoke all on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text)
  to service_role;

-- Cancelamento pedido pelo dono (o servidor cancela no Asaas antes).
-- Idempotente: cancelar de novo mantém o canceled_at original.
create function public.billing_cancel_subscription(p_barbershop_id uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_row public.tenant_subscriptions%rowtype;
begin
  if p_barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;

  update public.tenant_subscriptions as s
  set status = 'canceled',
      canceled_at = coalesce(s.canceled_at, v_now),
      data_retention_until = coalesce(s.canceled_at, v_now) + interval '30 days',
      grace_until = null,
      updated_at = v_now
  where s.barbershop_id = p_barbershop_id
  returning s.* into v_row;

  if not found then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_NOT_FOUND';
  end if;

  return pg_catalog.jsonb_build_object(
    'status', v_row.status,
    'plan_code', v_row.plan_code,
    'canceled_at', v_row.canceled_at,
    'data_retention_until', v_row.data_retention_until
  );
end;
$$;

revoke all on function public.billing_cancel_subscription(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_cancel_subscription(uuid) to service_role;

-- Webhook do Asaas: aplica o evento uma única vez (event_id) e traduz para o
-- estado da E1. A assinatura é localizada pelo asaas_subscription_id gravado;
-- externalReference (barbershop_id) divergente nunca aplica em outro tenant.
--   PAYMENT_CONFIRMED/RECEIVED -> active + novo período mensal
--   PAYMENT_OVERDUE            -> past_due + grace_until (vencimento + 3d)
--   PAYMENT_DELETED / SUBSCRIPTION_DELETED / SUBSCRIPTION_INACTIVATED
--                              -> canceled + retenção de 30 dias
-- Repetido ou já no estado alvo = sem efeito (processed_noop/duplicate).
create function public.billing_apply_webhook_event(
  p_event_id text,
  p_event_type text,
  p_asaas_subscription_id text,
  p_external_reference text,
  p_due_date date
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_sub public.tenant_subscriptions%rowtype;
  v_result text;
  v_inserted text;
  v_due timestamptz;
  v_period_start timestamptz;
begin
  if p_event_id is null or p_event_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_event_type is null or p_event_type !~ '^[A-Z][A-Z0-9_]{0,63}$' then
    raise exception using errcode = 'P0001', message = 'BILLING_WEBHOOK_EVENT_INVALID';
  end if;

  -- Reserva o evento primeiro: repetido cai no conflito e não reaplica.
  insert into public.billing_webhook_events (event_id, event_type, asaas_subscription_id, result)
  values (p_event_id, p_event_type,
    case when p_asaas_subscription_id ~ '^[A-Za-z0-9_-]{1,128}$'
      then p_asaas_subscription_id else null end,
    'ignored_event')
  on conflict (event_id) do nothing
  returning event_id into v_inserted;

  if v_inserted is null then
    return pg_catalog.jsonb_build_object('result', 'duplicate');
  end if;

  if p_asaas_subscription_id is null
    or p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    v_result := 'ignored_unknown_subscription';
  else
    select s.* into v_sub
    from public.tenant_subscriptions as s
    where s.asaas_subscription_id = p_asaas_subscription_id
    for update;

    if not found then
      v_result := 'ignored_unknown_subscription';
    elsif p_external_reference is not null
      and p_external_reference <> v_sub.barbershop_id::text then
      v_result := 'ignored_tenant_mismatch';
    elsif p_event_type in ('PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED') then
      if v_sub.status = 'canceled' then
        v_result := 'ignored_canceled';
      else
        v_due := coalesce(p_due_date::timestamptz, v_now);
        if v_sub.status = 'active'
          and v_sub.current_period_ends_at is not null
          and v_sub.current_period_ends_at >= v_due + interval '20 days' then
          -- CONFIRMED e depois RECEIVED da mesma cobrança: período já cobre.
          v_result := 'processed_noop';
        else
          v_period_start := case
            when v_sub.status = 'active'
              and v_sub.current_period_ends_at is not null
              and v_sub.current_period_ends_at > v_due
              then v_sub.current_period_ends_at
            else v_due
          end;
          update public.tenant_subscriptions as s
          set status = 'active',
              current_period_started_at = v_period_start,
              current_period_ends_at = v_period_start + interval '1 month',
              grace_until = null,
              canceled_at = null,
              data_retention_until = null,
              updated_at = v_now
          where s.barbershop_id = v_sub.barbershop_id
          returning s.* into v_sub;
          v_result := 'processed';
        end if;
      end if;
    elsif p_event_type = 'PAYMENT_OVERDUE' then
      if v_sub.status = 'canceled' then
        v_result := 'ignored_canceled';
      else
        v_due := coalesce(p_due_date::timestamptz,
          v_sub.current_period_ends_at, v_sub.trial_ends_at, v_now);
        if v_sub.status = 'past_due'
          and v_sub.grace_until is not null
          and v_sub.grace_until >= v_due + interval '3 days' then
          v_result := 'processed_noop';
        else
          update public.tenant_subscriptions as s
          set status = 'past_due',
              grace_until = v_due + interval '3 days',
              updated_at = v_now
          where s.barbershop_id = v_sub.barbershop_id
          returning s.* into v_sub;
          v_result := 'processed';
        end if;
      end if;
    elsif p_event_type in ('PAYMENT_DELETED', 'SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED') then
      if v_sub.status = 'canceled' and v_sub.canceled_at is not null then
        v_result := 'processed_noop';
      else
        update public.tenant_subscriptions as s
          set status = 'canceled',
              canceled_at = coalesce(s.canceled_at, v_now),
              data_retention_until = coalesce(s.canceled_at, v_now) + interval '30 days',
              grace_until = null,
              updated_at = v_now
          where s.barbershop_id = v_sub.barbershop_id
          returning s.* into v_sub;
        v_result := 'processed';
      end if;
    else
      v_result := 'ignored_event';
    end if;
  end if;

  update public.billing_webhook_events as e
  set result = v_result,
      barbershop_id = case when v_result in ('processed', 'processed_noop', 'ignored_canceled')
        then v_sub.barbershop_id else null end
  where e.event_id = p_event_id;

  return pg_catalog.jsonb_build_object(
    'result', v_result,
    'status', case when v_result in ('processed', 'processed_noop', 'ignored_canceled')
      then v_sub.status else null end
  );
end;
$$;

revoke all on function public.billing_apply_webhook_event(text, text, text, text, date)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_apply_webhook_event(text, text, text, text, date)
  to service_role;

comment on function public.billing_apply_webhook_event(text, text, text, text, date) is
  'Webhook Asaas idempotente por event_id. Pago=active+novo período; vencido=past_due+grace 3d; excluído/cancelado=canceled+retenção 30d. Tenant localizado pelo asaas_subscription_id; externalReference divergente é ignorado.';

-- Verificação de ACL (mesmo padrão de 043): tabela de eventos fechada.
select role_name,
  not has_table_privilege(role_name, 'public.billing_webhook_events', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as table_access_denied
from unnest(array['anon', 'authenticated', 'service_role']) as roles(role_name);
