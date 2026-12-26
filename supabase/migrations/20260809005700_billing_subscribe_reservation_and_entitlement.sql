-- 057: reserva atômica da assinatura, ausência de assinatura sem acesso
-- livre, proteção de parceira fundadora na gravação e leitura do preço do
-- plano para o webhook.
--
-- 1. Assinar reserva a barbearia no banco antes de qualquer chamada ao
--    provedor (billing_reserve_subscription). Clique duplo ou repetição
--    simultânea encontra a reserva vigente e é recusado com
--    BILLING_SUBSCRIPTION_IN_PROGRESS, sem criar uma segunda assinatura
--    cobrando no provedor. A reserva expira em 15 minutos (processo que
--    morre no meio não trava a barbearia para sempre), é liberada em falha
--    (billing_release_subscription_reservation) e é apagada na mesma
--    transação que grava a assinatura (billing_upsert_subscription).
-- 2. Sem linha em tenant_subscriptions (unassigned) não é acesso livre:
--    após a migração 056 toda barbearia tem estado comercial explícito
--    (teste no cadastro ou parceira fundadora), então ausência é anomalia.
--    O resolvedor passa a negar agendamento interno e público, os leitores
--    do dono e do barbeiro negam can_create_new_appointments e o teto de
--    barbeiros sem assinatura é o do plano Essencial, nunca ilimitado.
--    Parceira fundadora continua ativa, sem cobrança e sem limite.
-- 3. billing_upsert_subscription recusa gravar por cima de parceira
--    fundadora (BILLING_FOUNDING_PARTNER), como o cancelamento já recusava:
--    conversão de fundadora só por ato administrativo.
-- 4. billing_subscription_plan_price lê plano e preço da assinatura gravada
--    pelo id do provedor, para o webhook conferir o valor pago contra o
--    preço cheio do plano. A leitura direta da tabela pelo servidor é
--    negada por desenho (sem CRUD direto), e era por isso que a conferência
--    caía no piso do menor plano.
-- Nenhuma cobrança é criada aqui e nenhum dado de barbearia é alterado.

begin;

create table public.billing_subscribe_reservations (
  barbershop_id uuid primary key
    references public.barbershops (id) on delete cascade,
  plan_code text not null
    references public.commercial_plans (code)
    on update restrict on delete restrict,
  payment_method text not null
    check (payment_method in ('pix', 'credit_card')),
  reserved_at timestamptz not null default pg_catalog.clock_timestamp(),
  expires_at timestamptz not null,
  constraint billing_subscribe_reservations_window_valid check (
    pg_catalog.isfinite(reserved_at)
    and pg_catalog.isfinite(expires_at)
    and expires_at > reserved_at
  )
);

alter table public.billing_subscribe_reservations enable row level security;
revoke all on table public.billing_subscribe_reservations
  from public, anon, authenticated, service_role;

comment on table public.billing_subscribe_reservations is
  'Atomic per-barbershop reservation taken before creating a provider subscription (057). One row per barbershop, 15-minute expiry, deleted when the subscription is recorded or released on failure. Server-only through billing RPCs.';

-- Reserva atômica: a chave primária por barbearia serializa tentativas
-- simultâneas; quem perde encontra a reserva vigente e é recusado antes de
-- falar com o provedor.
create or replace function public.billing_reserve_subscription(
  p_barbershop_id uuid,
  p_plan_code text,
  p_payment_method text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_plan record;
  v_sub public.tenant_subscriptions%rowtype;
  v_reservation public.billing_subscribe_reservations%rowtype;
  v_active_barbers integer;
begin
  if p_barbershop_id is null
    or p_plan_code is null
    or p_payment_method is null
    or p_payment_method not in ('pix', 'credit_card') then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;

  perform 1 from public.barbershops as b
  where b.id = p_barbershop_id
  for update;
  if not found then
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

  select s.* into v_sub
  from public.tenant_subscriptions as s
  where s.barbershop_id = p_barbershop_id
  for update;
  if found then
    if v_sub.plan_code = 'founding_partner' then
      raise exception using errcode = 'P0001', message = 'BILLING_FOUNDING_PARTNER';
    end if;
    -- Mesma elegibilidade do servidor: sem linha, cancelada ou teste do
    -- cadastro ainda sem assinatura no provedor podem assinar.
    if v_sub.status <> 'canceled'
      and not (v_sub.status = 'trialing' and v_sub.asaas_subscription_id is null) then
      raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_EXISTS';
    end if;
  end if;

  insert into public.billing_subscribe_reservations as r (
    barbershop_id, plan_code, payment_method, reserved_at, expires_at
  ) values (
    p_barbershop_id, p_plan_code, p_payment_method,
    v_now, v_now + interval '15 minutes'
  )
  on conflict (barbershop_id) do nothing
  returning r.* into v_reservation;

  if v_reservation.barbershop_id is null then
    select r.* into v_reservation
    from public.billing_subscribe_reservations as r
    where r.barbershop_id = p_barbershop_id
    for update;
    if v_reservation.expires_at > v_now then
      raise exception using errcode = 'P0001',
        message = 'BILLING_SUBSCRIPTION_IN_PROGRESS';
    end if;
    -- Reserva vencida: a tentativa anterior morreu no meio; assume a nova.
    update public.billing_subscribe_reservations as r
    set plan_code = p_plan_code,
        payment_method = p_payment_method,
        reserved_at = v_now,
        expires_at = v_now + interval '15 minutes'
    where r.barbershop_id = p_barbershop_id
    returning r.* into v_reservation;
  end if;

  return pg_catalog.jsonb_build_object(
    'reserved', true,
    'plan_code', v_reservation.plan_code,
    'expires_at', v_reservation.expires_at
  );
end;
$function$;

-- Liberação em falha: só apaga a reserva da própria barbearia; repetir é
-- inofensivo.
create or replace function public.billing_release_subscription_reservation(
  p_barbershop_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_deleted integer;
begin
  if p_barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;
  delete from public.billing_subscribe_reservations as r
  where r.barbershop_id = p_barbershop_id;
  get diagnostics v_deleted = row_count;
  return pg_catalog.jsonb_build_object('released', v_deleted > 0);
end;
$function$;

-- Preço do plano da assinatura gravada, pelo id do provedor. Sem assinatura
-- gravada retorna null (o webhook mantém o evento pendente); o chamador
-- distingue isso de falha de leitura pelo erro da RPC.
create or replace function public.billing_subscription_plan_price(
  p_asaas_subscription_id text
)
returns jsonb
language plpgsql
stable security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_result jsonb;
begin
  if p_asaas_subscription_id is null
    or p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    return null;
  end if;
  select pg_catalog.jsonb_build_object(
    'plan_code', s.plan_code,
    'price_cents', pl.price_cents
  )
  into v_result
  from public.tenant_subscriptions as s
  join public.commercial_plans as pl on pl.code = s.plan_code
  where s.asaas_subscription_id = p_asaas_subscription_id;
  return v_result;
end;
$function$;

revoke all on function public.billing_reserve_subscription(uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.billing_release_subscription_reservation(uuid)
  from public, anon, authenticated;
revoke all on function public.billing_subscription_plan_price(text)
  from public, anon, authenticated;
grant execute on function public.billing_reserve_subscription(uuid, text, text)
  to service_role;
grant execute on function public.billing_release_subscription_reservation(uuid)
  to service_role;
grant execute on function public.billing_subscription_plan_price(text)
  to service_role;

-- Gravação da assinatura: mesma função de antes, com a guarda de parceira
-- fundadora e o encerramento da reserva na mesma transação.
create or replace function public.billing_upsert_subscription(
  p_barbershop_id uuid, p_plan_code text, p_status text,
  p_trial_started_at timestamptz, p_trial_ends_at timestamptz,
  p_current_period_started_at timestamptz, p_current_period_ends_at timestamptz,
  p_payment_method text, p_asaas_customer_id text, p_asaas_subscription_id text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_plan record;
  v_active_barbers integer;
  v_existing public.tenant_subscriptions%rowtype;
  v_row public.tenant_subscriptions%rowtype;
  v_pending record;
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

  -- Trava os pendentes antes da assinatura (mesma ordem de trava do
  -- webhook: evento -> assinatura), evitando deadlock na corrida.
  perform 1
  from public.billing_webhook_events as e
  where e.asaas_subscription_id = p_asaas_subscription_id
    and e.result in ('pending_unknown_subscription', 'ignored_unknown_subscription')
  order by e.processed_at, e.event_id
  for update;

  -- Parceira fundadora nunca é convertida por esta gravação.
  select s.* into v_existing
  from public.tenant_subscriptions as s
  where s.barbershop_id = p_barbershop_id
  for update;
  if found and v_existing.plan_code = 'founding_partner' then
    raise exception using errcode = 'P0001', message = 'BILLING_FOUNDING_PARTNER';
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

  -- A assinatura gravada encerra a reserva da tentativa (057).
  delete from public.billing_subscribe_reservations as r
  where r.barbershop_id = p_barbershop_id;

  -- Reaplica pendentes desta assinatura (webhook antes da gravação), na
  -- ordem de chegada. Cada reaplicação passa pelas mesmas guardas de
  -- ordem/idempotência; evento de outro tenant continua sem aplicar.
  for v_pending in
    select e.event_id, e.event_type, e.external_reference, e.due_date
    from public.billing_webhook_events as e
    where e.asaas_subscription_id = p_asaas_subscription_id
      and e.result in ('pending_unknown_subscription', 'ignored_unknown_subscription')
    order by e.processed_at, e.event_id
  loop
    perform public.billing_apply_webhook_event(
      v_pending.event_id,
      v_pending.event_type,
      p_asaas_subscription_id,
      v_pending.external_reference,
      v_pending.due_date
    );
  end loop;

  select s.* into v_row
  from public.tenant_subscriptions as s
  where s.barbershop_id = p_barbershop_id;

  return pg_catalog.jsonb_build_object(
    'status', v_row.status,
    'plan_code', v_row.plan_code,
    'payment_method', v_row.payment_method,
    'trial_ends_at', v_row.trial_ends_at,
    'current_period_ends_at', v_row.current_period_ends_at
  );
end;
$function$;

-- Resolvedor de entitlement: ausência de assinatura nega agendamento novo
-- (interno e público). A condição continua unassigned para a anomalia ser
-- visível, sem virar plano gratuito implícito.
create or replace function private.resolve_tenant_entitlements(p_barbershop_id uuid)
returns table(
  commercial_status text, commercial_condition text,
  can_create_internal_appointment boolean, can_accept_public_booking boolean,
  reason text, evaluated_at timestamptz
)
language plpgsql
set search_path to 'pg_catalog'
as $function$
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

  can_create_internal_appointment :=
    commercial_condition in ('trial_valid', 'active', 'past_due');
  can_accept_public_booking := can_create_internal_appointment;
  reason := case commercial_condition
    when 'unassigned' then 'UNASSIGNED_NO_SUBSCRIPTION'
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
$function$;

-- Teto de barbeiros: sem assinatura vale o teto do Essencial; plano com
-- teto nulo (parceira fundadora) continua sem limite.
create or replace function private.enforce_barber_plan_limit()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_max_barbers integer;
  v_active_barbers integer;
  v_has_subscription boolean;
begin
  if new.active is not true or new.barbershop_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.active is true
    and old.barbershop_id is not distinct from new.barbershop_id then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('billing:barbers:' || new.barbershop_id::text, 0));

  select pl.max_barbers, true into v_max_barbers, v_has_subscription
  from public.tenant_subscriptions as s
  join public.commercial_plans as pl on pl.code = s.plan_code
  where s.barbershop_id = new.barbershop_id;

  if not coalesce(v_has_subscription, false) then
    select pl.max_barbers into v_max_barbers
    from public.commercial_plans as pl
    where pl.code = 'essencial';
  end if;

  if v_max_barbers is null then
    return new;
  end if;

  select pg_catalog.count(*)::integer into v_active_barbers
  from public.barbers as b
  where b.barbershop_id = new.barbershop_id
    and b.active is true
    and b.id is distinct from new.id;

  if v_active_barbers >= v_max_barbers then
    raise exception using errcode = 'P0001', message = 'BILLING_BARBER_LIMIT_EXCEEDED';
  end if;
  return new;
end;
$function$;

-- Leitor do dono: unassigned não cria agendamento e o teto exibido sem
-- assinatura é o do Essencial (fundadora segue com teto nulo).
create or replace function public.get_tenant_subscription_state()
returns table(
  status text, effective_status text, plan_code text, plan_name text,
  price_cents integer, max_barbers integer, trial_ends_at timestamptz,
  current_period_end timestamptz, grace_until timestamptz,
  payment_method text, can_create_new_appointments boolean,
  evaluated_at timestamptz
)
language plpgsql
stable security definer
set search_path to 'pg_catalog'
as $function$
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
    case when s.barbershop_id is null
      then (select e.max_barbers from public.commercial_plans as e
            where e.code = 'essencial')
      else pl.max_barbers end,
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
      in ('trial', 'active', 'past_due'),
    v_now
  from (values (v_tenant_id)) as tenant(id)
  left join public.tenant_subscriptions as s on s.barbershop_id = tenant.id
  left join public.commercial_plans as pl on pl.code = s.plan_code;
end;
$function$;

-- Leitor de acesso (dono e barbeiro): unassigned não cria agendamento.
create or replace function public.get_tenant_subscription_access()
returns table(
  effective_status text, can_create_new_appointments boolean,
  trial_ends_at timestamptz, grace_until timestamptz
)
language plpgsql
stable security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_user_id uuid := auth.uid();
  v_tenant_id uuid;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'TENANT_SUBSCRIPTION_ACCESS_FORBIDDEN';
  end if;

  select p.barbershop_id into v_tenant_id
  from public.profiles as p
  join public.barbershops as b on b.id = p.barbershop_id
  where p.id = v_user_id and p.active is true and p.role in ('owner', 'barber');

  if not found or v_tenant_id is null then
    raise exception using errcode = 'P0001', message = 'TENANT_SUBSCRIPTION_ACCESS_FORBIDDEN';
  end if;

  return query
  select
    private.effective_subscription_status(
      s.status, s.trial_started_at, s.trial_ends_at,
      s.current_period_ends_at, s.grace_until, v_now),
    private.effective_subscription_status(
      s.status, s.trial_started_at, s.trial_ends_at,
      s.current_period_ends_at, s.grace_until, v_now)
      in ('trial', 'active', 'past_due'),
    s.trial_ends_at,
    case
      when s.grace_until is not null then s.grace_until
      when private.effective_subscription_status(
        s.status, s.trial_started_at, s.trial_ends_at,
        s.current_period_ends_at, s.grace_until, v_now) in ('past_due', 'blocked')
        then coalesce(s.current_period_ends_at, s.trial_ends_at) + interval '72 hours'
      else null
    end
  from (values (v_tenant_id)) as tenant(id)
  left join public.tenant_subscriptions as s on s.barbershop_id = tenant.id;
end;
$function$;

commit;
