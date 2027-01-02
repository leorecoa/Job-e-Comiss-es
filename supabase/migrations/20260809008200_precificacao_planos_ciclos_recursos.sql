-- 082: precificação por plano e ciclo, preço de fundador contratado e
-- recursos por plano. Essencial (1-2) sem fidelidade/Google Wallet/
-- avaliações do Google; Equipe (3-5) e Rede (6+, contratação por
-- contato, sem autosserviço) com todos os recursos. Mensal e anual
-- (anual = 10 mensalidades). O preço de fundador não é decidido aqui:
-- o servidor só o oferece enquanto FOUNDER_OFFER_ENDS_AT estiver
-- vigente e grava o retrato contratado; cancelar perde o preço de
-- fundador (o retrato volta ao preço normal do ciclo). Teste de 14
-- dias segue no Essencial, sem os recursos pagos. Parceira fundadora
-- (founding_partner) segue gratuita, sem limite e com todos os
-- recursos. Nenhum dado de fidelidade, avaliação ou assinatura é
-- apagado: recurso fora do plano pausa o uso, preservando registros.
-- Código publicado antes desta migração degrada com segurança:
-- assinar/trocar pela nova tabela responde indisponível sem tocar no
-- provedor; cancelar, desfazer e webhook do ciclo mensal seguem.

begin;

alter table public.commercial_plans
  add column monthly_price_cents integer,
  add column annual_price_cents integer,
  add column founder_monthly_price_cents integer,
  add column founder_annual_price_cents integer,
  add column min_barbers integer,
  add column includes_loyalty boolean not null default false,
  add column includes_wallet boolean not null default false,
  add column includes_google_reviews boolean not null default false,
  add column self_serve boolean not null default true,
  add constraint commercial_plans_cycle_prices_valid check (
    (monthly_price_cents is null or monthly_price_cents > 0)
    and (annual_price_cents is null or annual_price_cents > 0)
    and (founder_monthly_price_cents is null
      or founder_monthly_price_cents > 0)
    and (founder_annual_price_cents is null
      or founder_annual_price_cents > 0)
    and (min_barbers is null or min_barbers > 0)
  );

insert into public.commercial_plans (code, name)
values ('rede', 'Rede')
on conflict (code) do nothing;

update public.commercial_plans set
  price_cents = 5990, monthly_price_cents = 5990,
  annual_price_cents = 59900,
  founder_monthly_price_cents = 4990,
  founder_annual_price_cents = 49900,
  min_barbers = 1, max_barbers = 2, trial_days = 14,
  includes_loyalty = false, includes_wallet = false,
  includes_google_reviews = false, self_serve = true
where code = 'essencial';

update public.commercial_plans set
  price_cents = 8990, monthly_price_cents = 8990,
  annual_price_cents = 89900,
  founder_monthly_price_cents = 7990,
  founder_annual_price_cents = 79900,
  min_barbers = 3, max_barbers = 5, trial_days = 0,
  includes_loyalty = true, includes_wallet = true,
  includes_google_reviews = true, self_serve = true
where code = 'equipe';

update public.commercial_plans set
  price_cents = 12990, monthly_price_cents = 12990,
  annual_price_cents = 129900,
  founder_monthly_price_cents = null,
  founder_annual_price_cents = null,
  min_barbers = 6, max_barbers = null, trial_days = 0,
  includes_loyalty = true, includes_wallet = true,
  includes_google_reviews = true, self_serve = false
where code = 'rede';

-- Parceira fundadora intacta: sem preço, sem limite, todos os recursos.
update public.commercial_plans set
  price_cents = null, monthly_price_cents = null,
  annual_price_cents = null,
  founder_monthly_price_cents = null,
  founder_annual_price_cents = null,
  min_barbers = null, max_barbers = null, trial_days = null,
  includes_loyalty = true, includes_wallet = true,
  includes_google_reviews = true, self_serve = false
where code = 'founding_partner';

alter table public.tenant_subscriptions
  add column billing_cycle text not null default 'monthly',
  add column founder_locked boolean not null default false,
  add column pending_billing_cycle text,
  add column pending_founder_locked boolean not null default false,
  add constraint tenant_subscriptions_billing_cycle_valid check (
    billing_cycle in ('monthly', 'annual')
    and (pending_billing_cycle is null
      or pending_billing_cycle in ('monthly', 'annual'))
  );

comment on column public.commercial_plans.monthly_price_cents is
  'Preço mensal vigente para novos contratos (082). price_cents espelha o mensal por compatibilidade.';
comment on column public.commercial_plans.annual_price_cents is
  'Preço anual vigente para novos contratos (082), cobrado em ciclo YEARLY no provedor.';
comment on column public.commercial_plans.self_serve is
  'false = contratação por contato (Rede) ou ato administrativo (parceira fundadora), nunca pelo painel.';
comment on column public.tenant_subscriptions.billing_cycle is
  'Ciclo contratado: monthly ou annual (082). O período pago do webhook segue este ciclo.';
comment on column public.tenant_subscriptions.founder_locked is
  'Preço de fundador travado no retrato contratado (082); cancelar perde o preço de fundador.';

-- Preço normal do plano no ciclo (sem fundador).
create function private.billing_plan_cycle_price(
  p_plan public.commercial_plans, p_cycle text
)
returns integer
language sql immutable
set search_path = pg_catalog
as $$
  select case when p_cycle = 'annual'
    then p_plan.annual_price_cents else p_plan.monthly_price_cents end;
$$;
revoke execute on function private.billing_plan_cycle_price(
  public.commercial_plans, text) from public, anon, authenticated, service_role;

-- Valida o retrato oferecido pelo servidor: só preço normal ou de
-- fundador do plano/ciclo, com a marca de fundador coerente. Quem
-- decide se a oferta de fundador está vigente é o servidor
-- (FOUNDER_OFFER_ENDS_AT); o banco nunca aceita valor arbitrário.
create function private.billing_price_snapshot_valid(
  p_plan public.commercial_plans, p_cycle text,
  p_price_cents integer, p_founder_locked boolean
)
returns boolean
language sql immutable
set search_path = pg_catalog
as $$
  select p_cycle in ('monthly', 'annual')
    and p_price_cents is not null and p_price_cents > 0
    and (
      (coalesce(p_founder_locked, false) = false
        and p_price_cents = private.billing_plan_cycle_price(p_plan, p_cycle))
      or (p_founder_locked is true
        and p_price_cents = case when p_cycle = 'annual'
          then p_plan.founder_annual_price_cents
          else p_plan.founder_monthly_price_cents end)
    );
$$;
revoke execute on function private.billing_price_snapshot_valid(
  public.commercial_plans, text, integer, boolean)
  from public, anon, authenticated, service_role;

-- Recurso do plano vigente: parceira fundadora sempre; teste e
-- estados sem período pago vigente nunca; downgrade agendado perde o
-- recurso na data efetiva; upgrade só libera após o pagamento (o
-- plano gravado muda no webhook/proporcional). Dados preservados.
create function private.plan_feature_enabled(
  p_barbershop_id uuid, p_feature text
)
returns boolean
language plpgsql stable security definer
set search_path = pg_catalog
as $$
declare
  v_sub public.tenant_subscriptions%rowtype;
  v_plan public.commercial_plans%rowtype;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_code text;
begin
  if p_barbershop_id is null
    or p_feature not in ('loyalty', 'wallet', 'google_reviews') then
    return false;
  end if;
  select s.* into v_sub from public.tenant_subscriptions as s
  where s.barbershop_id = p_barbershop_id;
  if not found then return false; end if;
  if v_sub.plan_code = 'founding_partner' then
    return v_sub.status = 'active';
  end if;
  if private.effective_subscription_status(
      v_sub.status, v_sub.trial_started_at, v_sub.trial_ends_at,
      v_sub.current_period_ends_at, v_sub.grace_until, v_now)
    not in ('active', 'past_due') then
    return false;
  end if;
  v_code := case
    when v_sub.pending_plan_kind = 'downgrade_renewal'
      and v_sub.pending_plan_code is not null
      and v_sub.pending_plan_effective_at is not null
      and v_now >= v_sub.pending_plan_effective_at
    then v_sub.pending_plan_code else v_sub.plan_code end;
  select pl.* into v_plan from public.commercial_plans as pl
  where pl.code = v_code;
  if not found then return false; end if;
  return case p_feature
    when 'loyalty' then v_plan.includes_loyalty
    when 'wallet' then v_plan.includes_wallet
    else v_plan.includes_google_reviews end;
end;
$$;
revoke execute on function private.plan_feature_enabled(uuid, text)
  from public, anon, authenticated, service_role;

create function public.billing_feature_allowed(
  p_barbershop_id uuid, p_feature text
)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select private.plan_feature_enabled(p_barbershop_id, p_feature);
$$;
revoke all on function public.billing_feature_allowed(uuid, text)
  from public, anon, authenticated;
grant execute on function public.billing_feature_allowed(uuid, text)
  to service_role;

create function public.billing_wallet_feature_allowed(p_token_hash text)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select coalesce((
    select private.plan_feature_enabled(c.barbershop_id, 'wallet')
    from public.loyalty_cards as c
    where c.public_token_hash = p_token_hash
  ), false);
$$;
revoke all on function public.billing_wallet_feature_allowed(text)
  from public, anon, authenticated;
grant execute on function public.billing_wallet_feature_allowed(text)
  to service_role;



create or replace function public.billing_get_plan(p_plan_code text)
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
    'monthly_price_cents', pl.monthly_price_cents,
    'annual_price_cents', pl.annual_price_cents,
    'founder_monthly_price_cents', pl.founder_monthly_price_cents,
    'founder_annual_price_cents', pl.founder_annual_price_cents,
    'min_barbers', pl.min_barbers,
    'max_barbers', pl.max_barbers,
    'trial_days', pl.trial_days,
    'includes_loyalty', pl.includes_loyalty,
    'includes_wallet', pl.includes_wallet,
    'includes_google_reviews', pl.includes_google_reviews,
    'self_serve', pl.self_serve
  ) into v_result
  from public.commercial_plans as pl
  where pl.code = p_plan_code;
  return v_result;
end;
$$;
revoke all on function public.billing_get_plan(text)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_get_plan(text) to service_role;


create or replace function public.billing_owner_context(p_user_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog
as $$
declare
  v_result jsonb;
  v_now timestamptz := pg_catalog.clock_timestamp();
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
        'plan_code', private.effective_plan_code(
          s.plan_code, s.pending_plan_code, s.pending_plan_kind,
          s.pending_plan_effective_at, v_now),
        'stored_plan_code', s.plan_code,
        'price_cents', private.billing_contracted_price_cents(s, v_now),
        'max_barbers', pl.max_barbers,
        'payment_method', s.payment_method,
        'asaas_customer_id', s.asaas_customer_id,
        'asaas_subscription_id', s.asaas_subscription_id,
        'trial_started_at', s.trial_started_at,
        'trial_ends_at', s.trial_ends_at,
        'current_period_started_at', s.current_period_started_at,
        'current_period_ends_at', s.current_period_ends_at,
        'cancel_at_period_end', s.cancel_at_period_end,
        'cancellation_effective_at', s.cancellation_effective_at,
        'pending_plan_code', s.pending_plan_code,
        'pending_plan_kind', s.pending_plan_kind,
        'pending_plan_effective_at', s.pending_plan_effective_at,
        'proration_amount_cents', s.proration_amount_cents,
        'proration_payment_id', s.proration_payment_id,
        'proration_invoice_url', s.proration_invoice_url,
        'provider_canceled_at', s.provider_canceled_at,
        'contracted_price_cents', s.contracted_price_cents,
        'pending_plan_price_cents', s.pending_plan_price_cents,
        'billing_cycle', s.billing_cycle,
        'founder_locked', s.founder_locked,
        'pending_billing_cycle', s.pending_billing_cycle,
        'pending_founder_locked', s.pending_founder_locked
      ) end
  )
  into v_result
  from public.profiles as p
  join public.barbershops as b on b.id = p.barbershop_id
  left join public.tenant_subscriptions as s on s.barbershop_id = b.id
  left join public.commercial_plans as pl
    on pl.code = private.effective_plan_code(
      s.plan_code, s.pending_plan_code, s.pending_plan_kind,
      s.pending_plan_effective_at, v_now)
  where p.id = p_user_id and p.active is true and p.role = 'owner';

  return v_result;
end;
$$;;
revoke all on function public.billing_owner_context(uuid) from public, anon, authenticated;
grant execute on function public.billing_owner_context(uuid) to service_role;

-- Assinatura antiga removida: os parâmetros novos têm padrão, então
-- chamadas antigas de dois argumentos seguem na função nova sem
-- ambiguidade de sobrecarga.
drop function public.billing_schedule_plan_change(uuid, text);
create function public.billing_schedule_plan_change(
  p_barbershop_id uuid,
  p_plan_code text,
  p_billing_cycle text default 'monthly',
  p_target_price_cents integer default null,
  p_founder_locked boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_sub public.tenant_subscriptions%rowtype;
  v_current_code text;
  v_current_price integer;
  v_target public.commercial_plans%rowtype;
  v_active_barbers integer;
  v_kind text;
  v_amount integer;
  v_cycle_start timestamptz;
  v_cycle_seconds numeric;
  v_remaining_seconds numeric;
  v_target_price integer;
begin
  if p_barbershop_id is null or p_plan_code is null
    or coalesce(p_billing_cycle, 'monthly') not in ('monthly', 'annual') then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;

  select s.* into v_sub
  from public.tenant_subscriptions as s
  where s.barbershop_id = p_barbershop_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_NOT_FOUND';
  end if;
  if v_sub.plan_code = 'founding_partner' then
    raise exception using errcode = 'P0001', message = 'BILLING_FOUNDING_PARTNER';
  end if;
  if v_sub.cancel_at_period_end
    and v_sub.cancellation_effective_at > v_now then
    raise exception using errcode = 'P0001', message = 'BILLING_CANCELLATION_SCHEDULED';
  end if;

  -- Repetição do mesmo pedido: devolve o agendamento vigente.
  if v_sub.pending_plan_code = p_plan_code
    and coalesce(v_sub.pending_billing_cycle, v_sub.billing_cycle)
      = coalesce(p_billing_cycle, 'monthly')
    and v_sub.pending_plan_kind is not null then
    return pg_catalog.jsonb_build_object(
      'status', v_sub.status,
      'plan_code', private.effective_plan_code(
        v_sub.plan_code, v_sub.pending_plan_code, v_sub.pending_plan_kind,
        v_sub.pending_plan_effective_at, v_now),
      'pending_plan_code', v_sub.pending_plan_code,
      'pending_plan_kind', v_sub.pending_plan_kind,
      'pending_plan_effective_at', v_sub.pending_plan_effective_at,
      'proration_amount_cents', v_sub.proration_amount_cents,
      'proration_payment_id', v_sub.proration_payment_id,
      'proration_invoice_url', v_sub.proration_invoice_url,
      'contracted_price_cents', v_sub.contracted_price_cents,
      'pending_plan_price_cents', v_sub.pending_plan_price_cents,
      'billing_cycle', v_sub.billing_cycle,
      'pending_billing_cycle', v_sub.pending_billing_cycle,
      'pending_founder_locked', v_sub.pending_founder_locked,
      'already_scheduled', true
    );
  end if;
  if v_sub.pending_plan_code is not null then
    raise exception using errcode = 'P0001', message = 'BILLING_PENDING_PLAN_CHANGE';
  end if;

  v_current_code := private.effective_plan_code(
    v_sub.plan_code, v_sub.pending_plan_code, v_sub.pending_plan_kind,
    v_sub.pending_plan_effective_at, v_now);
  -- Preço atual é o contratado (075); sem retrato, o do plano.
  select coalesce(v_sub.contracted_price_cents, pl.price_cents)
    into v_current_price
  from public.commercial_plans as pl
  where pl.code = v_current_code;
  select pl.* into v_target
  from public.commercial_plans as pl
  where pl.code = p_plan_code
  for share;
  v_target_price := coalesce(p_target_price_cents,
    private.billing_plan_cycle_price(v_target, coalesce(p_billing_cycle, 'monthly')));
  if not found or v_target_price is null or v_target_price <= 0
    or v_current_price is null or v_current_price <= 0
    or not private.billing_price_snapshot_valid(
      v_target, coalesce(p_billing_cycle, 'monthly'),
      v_target_price, coalesce(p_founder_locked, false)) then
    raise exception using errcode = 'P0001', message = 'BILLING_PLAN_NOT_SELLABLE';
  end if;
  if v_target.code = v_current_code
    and coalesce(p_billing_cycle, 'monthly') = v_sub.billing_cycle then
    raise exception using errcode = 'P0001', message = 'BILLING_PLAN_CHANGE_NOT_ALLOWED';
  end if;

  -- Troca proporcional/agendada só em ciclo pago vigente. Em teste vale
  -- o Essencial; vencida ou aguardando pagamento, regulariza primeiro.
  if v_sub.status <> 'active'
    or v_sub.current_period_ends_at is null
    or v_sub.current_period_ends_at <= v_now then
    raise exception using errcode = 'P0001', message = 'BILLING_PLAN_CHANGE_NOT_ALLOWED';
  end if;

  select pg_catalog.count(*)::integer into v_active_barbers
  from public.barbers as bb
  where bb.barbershop_id = p_barbershop_id and bb.active is true;
  if v_target.max_barbers is not null
    and v_active_barbers > v_target.max_barbers then
    raise exception using errcode = 'P0001', message = 'BILLING_BARBER_LIMIT_EXCEEDED';
  end if;

  if coalesce(p_billing_cycle, 'monthly') <> v_sub.billing_cycle then
    -- Troca de ciclo vale na renovação, sem crédito nem cobrança
    -- proporcional: o ciclo pago atual termina como contratado.
    v_kind := case when v_target_price > v_current_price
      then 'upgrade_renewal' else 'downgrade_renewal' end;
    v_amount := null;
  elsif v_target_price > v_current_price then
    v_kind := 'upgrade_proration';
    v_cycle_start := coalesce(
      v_sub.current_period_started_at,
      v_sub.current_period_ends_at - case when v_sub.billing_cycle = 'annual'
        then interval '1 year' else interval '1 month' end);
    v_cycle_seconds := extract(epoch from (v_sub.current_period_ends_at - v_cycle_start));
    v_remaining_seconds := extract(epoch from (v_sub.current_period_ends_at - v_now));
    if v_cycle_seconds is null or v_cycle_seconds <= 0
      or v_remaining_seconds is null or v_remaining_seconds <= 0 then
      raise exception using errcode = 'P0001', message = 'BILLING_PLAN_CHANGE_NOT_ALLOWED';
    end if;
    v_amount := greatest(1, pg_catalog.round(
      (v_target_price - v_current_price)::numeric
      * least(v_remaining_seconds, v_cycle_seconds) / v_cycle_seconds
    )::integer);
    -- Diferença abaixo de R$ 5,00, mínimo de cobrança do provedor
    -- (076): sem cobrança avulsa agora; o upgrade fica agendado
    -- para a renovação e o plano novo vale do próximo ciclo.
    if v_amount < 500 then
      v_kind := 'upgrade_renewal';
      v_amount := null;
    end if;
  else
    v_kind := 'downgrade_renewal';
    v_amount := null;
  end if;

  update public.tenant_subscriptions as s
  set plan_code = v_current_code,
      pending_plan_code = v_target.code,
      pending_plan_kind = v_kind,
      pending_plan_effective_at = s.current_period_ends_at,
      pending_plan_price_cents = v_target_price,
      pending_billing_cycle = coalesce(p_billing_cycle, 'monthly'),
      pending_founder_locked = coalesce(p_founder_locked, false),
      proration_amount_cents = v_amount,
      proration_payment_id = null,
      proration_invoice_url = null,
      proration_applied_at = null,
      updated_at = v_now
  where s.barbershop_id = p_barbershop_id
  returning s.* into v_sub;

  return pg_catalog.jsonb_build_object(
    'status', v_sub.status,
    'plan_code', v_current_code,
    'pending_plan_code', v_sub.pending_plan_code,
    'pending_plan_kind', v_sub.pending_plan_kind,
    'pending_plan_effective_at', v_sub.pending_plan_effective_at,
    'proration_amount_cents', v_sub.proration_amount_cents,
    'proration_payment_id', v_sub.proration_payment_id,
    'proration_invoice_url', v_sub.proration_invoice_url,
    'contracted_price_cents', v_sub.contracted_price_cents,
    'pending_plan_price_cents', v_sub.pending_plan_price_cents,
    'billing_cycle', v_sub.billing_cycle,
    'pending_billing_cycle', v_sub.pending_billing_cycle,
    'pending_founder_locked', v_sub.pending_founder_locked,
    'already_scheduled', false
  );
end;
$$;;
revoke all on function public.billing_schedule_plan_change(uuid, text, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.billing_schedule_plan_change(uuid, text, text, integer, boolean) to service_role;

create or replace function public.billing_clear_pending_plan_change(p_barbershop_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_sub public.tenant_subscriptions%rowtype;
begin
  if p_barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;
  select s.* into v_sub
  from public.tenant_subscriptions as s
  where s.barbershop_id = p_barbershop_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_NOT_FOUND';
  end if;
  if v_sub.plan_code = 'founding_partner' then
    raise exception using errcode = 'P0001', message = 'BILLING_FOUNDING_PARTNER';
  end if;
  update public.tenant_subscriptions as s
  set pending_plan_code = null,
      pending_plan_kind = null,
      pending_plan_effective_at = null,
      pending_plan_price_cents = null,
      pending_billing_cycle = null,
      pending_founder_locked = false,
      proration_amount_cents = null,
      proration_invoice_url = null,
      proration_payment_id = case
        when s.proration_applied_at is null then null
        else s.proration_payment_id end,
      updated_at = pg_catalog.clock_timestamp()
  where s.barbershop_id = p_barbershop_id
  returning s.* into v_sub;
  delete from public.billing_subscribe_reservations as r
  where r.barbershop_id = p_barbershop_id
    and r.operation = 'proration';
  return pg_catalog.jsonb_build_object(
    'status', v_sub.status,
    'plan_code', v_sub.plan_code,
    'pending_plan_code', v_sub.pending_plan_code,
    'pending_plan_kind', v_sub.pending_plan_kind
  );
end;
$$;;
revoke all on function public.billing_clear_pending_plan_change(uuid) from public, anon, authenticated;
grant execute on function public.billing_clear_pending_plan_change(uuid) to service_role;

create or replace function public.billing_schedule_cancellation(p_barbershop_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_sub public.tenant_subscriptions%rowtype;
  v_effective timestamptz;
begin
  if p_barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;
  select s.* into v_sub
  from public.tenant_subscriptions as s
  where s.barbershop_id = p_barbershop_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_NOT_FOUND';
  end if;
  if v_sub.plan_code = 'founding_partner' then
    raise exception using errcode = 'P0001', message = 'BILLING_FOUNDING_PARTNER';
  end if;
  if v_sub.status = 'canceled' or v_sub.cancel_at_period_end then
    return pg_catalog.jsonb_build_object(
      'status', v_sub.status,
      'plan_code', v_sub.plan_code,
      'cancel_at_period_end', v_sub.cancel_at_period_end,
      'cancellation_effective_at', v_sub.cancellation_effective_at,
      'canceled_at', v_sub.canceled_at,
      'data_retention_until', v_sub.data_retention_until,
      'already_scheduled', v_sub.cancel_at_period_end
    );
  end if;

  v_effective := case
    when v_sub.status = 'trialing' then v_sub.trial_ends_at
    when v_sub.status in ('active', 'past_due')
      then v_sub.current_period_ends_at
    else null
  end;

  if v_effective is null then
    update public.tenant_subscriptions as s
    set status = 'canceled',
        canceled_at = coalesce(s.canceled_at, v_now),
        data_retention_until = coalesce(s.canceled_at, v_now) + interval '30 days',
        grace_until = null,
        cancel_at_period_end = false,
        cancellation_effective_at = null,
        pending_plan_code = null,
        pending_plan_kind = null,
        pending_plan_effective_at = null,
        pending_plan_price_cents = null,
        pending_billing_cycle = null,
        pending_founder_locked = false,
        founder_locked = false,
        contracted_price_cents = case when s.founder_locked then
          (select private.billing_plan_cycle_price(pl, s.billing_cycle)
           from public.commercial_plans as pl where pl.code = s.plan_code)
          else s.contracted_price_cents end,
        proration_amount_cents = null,
        proration_invoice_url = null,
        updated_at = v_now
    where s.barbershop_id = p_barbershop_id
    returning s.* into v_sub;
  else
    update public.tenant_subscriptions as s
    set cancel_at_period_end = true,
        cancellation_effective_at = v_effective,
        canceled_at = coalesce(s.canceled_at, v_now),
        grace_until = v_effective + interval '3 days',
        data_retention_until = greatest(v_effective, v_now) + interval '30 days',
        pending_plan_code = null,
        pending_plan_kind = null,
        pending_plan_effective_at = null,
        pending_plan_price_cents = null,
        pending_billing_cycle = null,
        pending_founder_locked = false,
        founder_locked = false,
        contracted_price_cents = case when s.founder_locked then
          (select private.billing_plan_cycle_price(pl, s.billing_cycle)
           from public.commercial_plans as pl where pl.code = s.plan_code)
          else s.contracted_price_cents end,
        proration_amount_cents = null,
        proration_invoice_url = null,
        updated_at = v_now
    where s.barbershop_id = p_barbershop_id
    returning s.* into v_sub;
  end if;

  return pg_catalog.jsonb_build_object(
    'status', v_sub.status,
    'plan_code', v_sub.plan_code,
    'cancel_at_period_end', v_sub.cancel_at_period_end,
    'cancellation_effective_at', v_sub.cancellation_effective_at,
    'canceled_at', v_sub.canceled_at,
    'data_retention_until', v_sub.data_retention_until,
    'already_scheduled', false
  );
end;
$$;;
revoke all on function public.billing_schedule_cancellation(uuid) from public, anon, authenticated;
grant execute on function public.billing_schedule_cancellation(uuid) to service_role;


create or replace function public.billing_subscription_expected_price(
  p_asaas_subscription_id text,
  p_due_date date
)
returns jsonb
language plpgsql
stable security definer
set search_path = pg_catalog
as $$
declare
  v_result jsonb;
begin
  if p_asaas_subscription_id is null
    or p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    return null;
  end if;
  select pg_catalog.jsonb_build_object(
    'plan_code', case
      when s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
        and s.pending_plan_code is not null
        and p_due_date is not null
        and s.pending_plan_effective_at is not null
        and p_due_date >= s.pending_plan_effective_at::date
      then s.pending_plan_code
      else private.effective_plan_code(
        s.plan_code, s.pending_plan_code, s.pending_plan_kind,
        s.pending_plan_effective_at, pg_catalog.clock_timestamp())
    end,
    'price_cents', case
      when s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
        and s.pending_plan_code is not null
        and p_due_date is not null
        and s.pending_plan_effective_at is not null
        and p_due_date >= s.pending_plan_effective_at::date
      then coalesce(s.pending_plan_price_cents, pending_pl.price_cents)
      else coalesce(s.contracted_price_cents, effective_pl.price_cents)
    end,
    'billing_cycle', case
      when s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
        and s.pending_plan_code is not null
        and p_due_date is not null
        and s.pending_plan_effective_at is not null
        and p_due_date >= s.pending_plan_effective_at::date
      then coalesce(s.pending_billing_cycle, s.billing_cycle)
      else s.billing_cycle end,
    'founder_locked', case
      when s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
        and s.pending_plan_code is not null
        and p_due_date is not null
        and s.pending_plan_effective_at is not null
        and p_due_date >= s.pending_plan_effective_at::date
      then s.pending_founder_locked
      else s.founder_locked end
  )
  into v_result
  from public.tenant_subscriptions as s
  left join public.commercial_plans as pending_pl
    on pending_pl.code = s.pending_plan_code
  left join public.commercial_plans as effective_pl
    on effective_pl.code = private.effective_plan_code(
      s.plan_code, s.pending_plan_code, s.pending_plan_kind,
      s.pending_plan_effective_at, pg_catalog.clock_timestamp())
  where s.asaas_subscription_id = p_asaas_subscription_id;
  return v_result;
end;
$$;;
revoke all on function public.billing_subscription_expected_price(text, date) from public, anon, authenticated;
grant execute on function public.billing_subscription_expected_price(text, date) to service_role;


create or replace function public.billing_subscription_plan_price(
  p_asaas_subscription_id text
)
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog
as $$
declare
  v_result jsonb;
begin
  if p_asaas_subscription_id is null
    or p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    return null;
  end if;
  select pg_catalog.jsonb_build_object(
    'plan_code', s.plan_code,
    'price_cents', coalesce(s.contracted_price_cents, pl.price_cents),
    'billing_cycle', s.billing_cycle,
    'founder_locked', s.founder_locked
  ) into v_result
  from public.tenant_subscriptions as s
  left join public.commercial_plans as pl on pl.code = s.plan_code
  where s.asaas_subscription_id = p_asaas_subscription_id;
  return v_result;
end;
$$;
revoke all on function public.billing_subscription_plan_price(text)
  from public, anon, authenticated;
grant execute on function public.billing_subscription_plan_price(text)
  to service_role;


create or replace function public.billing_apply_proration_payment(
  p_event_id text,
  p_event_type text,
  p_payment_id text,
  p_amount_cents integer,
  p_due_date date
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_sub public.tenant_subscriptions%rowtype;
  v_existing public.billing_webhook_events%rowtype;
  v_inserted text;
  v_attempts integer := 1;
  v_result text;
  v_plan_price integer;
begin
  if p_event_id is null or p_event_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_event_type is null or p_event_type !~ '^[A-Z][A-Z0-9_]{0,63}$'
    or p_payment_id is null or p_payment_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    raise exception using errcode = 'P0001', message = 'BILLING_WEBHOOK_EVENT_INVALID';
  end if;

  insert into public.billing_webhook_events (
    event_id, event_type, asaas_subscription_id, result,
    due_date, external_reference, attempts, last_seen_at
  ) values (
    p_event_id, p_event_type, null,
    'pending_unknown_subscription', p_due_date, null, 1, v_now
  )
  on conflict (event_id) do nothing
  returning event_id into v_inserted;

  if v_inserted is null then
    select e.* into v_existing
    from public.billing_webhook_events as e
    where e.event_id = p_event_id
    for update;
    v_attempts := v_existing.attempts + 1;
    update public.billing_webhook_events as e
    set attempts = v_attempts, last_seen_at = v_now
    where e.event_id = p_event_id;
    if v_existing.result not in (
      'pending_unknown_subscription', 'ignored_unknown_subscription'
    ) then
      select s.* into v_sub
      from public.tenant_subscriptions as s
      where s.proration_payment_id = p_payment_id
        and s.proration_applied_at is not null;
      if found then
        select pl.price_cents into v_plan_price
        from public.commercial_plans as pl
        where pl.code = v_sub.plan_code;
        return pg_catalog.jsonb_build_object(
          'result', 'duplicate',
          'status', v_sub.status,
          'plan_code', v_sub.plan_code,
          'price_cents', coalesce(v_sub.contracted_price_cents, v_plan_price),
          'payment_method', v_sub.payment_method,
          'asaas_subscription_id', v_sub.asaas_subscription_id,
          'attempts', v_attempts
        );
      end if;
      return pg_catalog.jsonb_build_object(
        'result', 'duplicate', 'attempts', v_attempts);
    end if;
  end if;

  select s.* into v_sub
  from public.tenant_subscriptions as s
  where s.proration_payment_id = p_payment_id
  for update;

  if not found then
    v_result := 'pending_unknown_subscription';
  elsif p_event_type in ('PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED') then
    if v_sub.proration_applied_at is not null then
      v_result := 'processed_noop';
    elsif v_sub.pending_plan_kind is distinct from 'upgrade_proration'
      or v_sub.pending_plan_code is null then
      v_result := 'ignored_stale_event';
    elsif p_amount_cents is null
      or p_amount_cents < v_sub.proration_amount_cents then
      -- Valor divergente ou ausente não libera o plano maior e vira
      -- pendência de reconciliação visível (063), não só log.
      perform private.billing_insert_reconciliation_pending(
        'proration_value_mismatch', p_event_id, p_payment_id,
        v_sub.asaas_subscription_id, v_sub.barbershop_id,
        v_sub.proration_amount_cents, p_amount_cents);
      v_result := 'ignored_value_mismatch';
    else
      update public.tenant_subscriptions as s
      set plan_code = s.pending_plan_code,
          contracted_price_cents = coalesce(
            s.pending_plan_price_cents,
            (select pl.price_cents
             from public.commercial_plans as pl
             where pl.code = s.pending_plan_code)),
          billing_cycle = coalesce(s.pending_billing_cycle, s.billing_cycle),
          founder_locked = s.pending_founder_locked,
          pending_plan_code = null,
          pending_plan_kind = null,
          pending_plan_effective_at = null,
          pending_plan_price_cents = null,
          pending_billing_cycle = null,
          pending_founder_locked = false,
          proration_amount_cents = null,
          proration_invoice_url = null,
          proration_applied_at = v_now,
          updated_at = v_now
      where s.barbershop_id = v_sub.barbershop_id
      returning s.* into v_sub;
      v_result := 'processed';
    end if;
  elsif p_event_type in (
    'PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED',
    'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE',
    'PAYMENT_RECEIVED_IN_CASH_UNDONE'
  ) then
    -- Estorno/chargeback da diferença proporcional: o plano maior já
    -- liberado não é revertido automaticamente sem conferência; a
    -- pendência registrada exige reconciliação manual (063).
    perform private.billing_insert_reconciliation_pending(
      case when p_event_type like '%CHARGEBACK%'
        then 'proration_chargeback' else 'proration_refund' end,
      p_event_id, p_payment_id, v_sub.asaas_subscription_id,
      v_sub.barbershop_id, v_sub.proration_amount_cents, p_amount_cents);
    v_result := 'pending_reconciliation';
  elsif p_event_type = 'PAYMENT_DELETED' then
    if v_sub.proration_applied_at is null
      and v_sub.pending_plan_kind = 'upgrade_proration' then
      update public.tenant_subscriptions as s
      set pending_plan_code = null,
          pending_plan_kind = null,
          pending_plan_effective_at = null,
          pending_plan_price_cents = null,
          pending_billing_cycle = null,
          pending_founder_locked = false,
          proration_amount_cents = null,
          proration_invoice_url = null,
          proration_payment_id = null,
          updated_at = v_now
      where s.barbershop_id = v_sub.barbershop_id
      returning s.* into v_sub;
      v_result := 'processed';
    else
      v_result := 'processed_noop';
    end if;
  elsif p_event_type = 'PAYMENT_OVERDUE' then
    v_result := 'processed_noop';
  else
    v_result := 'ignored_event';
  end if;

  update public.billing_webhook_events as e
  set result = v_result,
      barbershop_id = v_sub.barbershop_id,
      asaas_subscription_id = v_sub.asaas_subscription_id,
      due_date = coalesce(p_due_date, e.due_date),
      last_seen_at = v_now
  where e.event_id = p_event_id;

  select pl.price_cents into v_plan_price
  from public.commercial_plans as pl
  where pl.code = v_sub.plan_code;

  return pg_catalog.jsonb_build_object(
    'result', v_result,
    'status', v_sub.status,
    'plan_code', v_sub.plan_code,
    'billing_cycle', v_sub.billing_cycle,
    'price_cents', case when v_result in ('processed', 'processed_noop')
      and v_sub.proration_applied_at is not null
      then coalesce(v_sub.contracted_price_cents, v_plan_price)
      else null end,
    'payment_method', v_sub.payment_method,
    'asaas_subscription_id', case when v_result in ('processed', 'processed_noop')
      and v_sub.proration_applied_at is not null
      then v_sub.asaas_subscription_id else null end,
    'attempts', v_attempts
  );
end;
$$;;
revoke all on function public.billing_apply_proration_payment(text, text, text, integer, date) from public, anon, authenticated;
grant execute on function public.billing_apply_proration_payment(text, text, text, integer, date) to service_role;

create or replace function public.billing_apply_webhook_event(
  p_event_id text,
  p_event_type text,
  p_asaas_subscription_id text,
  p_external_reference text,
  p_due_date date,
  p_payment_id text default null,
  p_amount_cents integer default null
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_sub public.tenant_subscriptions%rowtype;
  v_existing public.billing_webhook_events%rowtype;
  v_result text;
  v_inserted text;
  v_attempts integer := 1;
  v_due timestamptz;
  v_period_start timestamptz;
  v_external_shop uuid;
  v_event_shop uuid;
  v_expected_cents integer;
  v_cycle text;
  v_interval interval;
begin
  if p_event_id is null or p_event_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_event_type is null or p_event_type !~ '^[A-Z][A-Z0-9_]{0,63}$'
    or (p_payment_id is not null
      and p_payment_id !~ '^[A-Za-z0-9_-]{1,128}$')
    or (p_amount_cents is not null
      and (p_amount_cents < 0 or p_amount_cents > 100000000)) then
    raise exception using errcode = 'P0001', message = 'BILLING_WEBHOOK_EVENT_INVALID';
  end if;

  -- Reserva o evento. Resultado final repetido = duplicado sem efeito;
  -- pendente (ou ignorado-desconhecido da versão antiga) reprocessa.
  insert into public.billing_webhook_events (
    event_id, event_type, asaas_subscription_id, result,
    due_date, external_reference, attempts, last_seen_at,
    payment_id, amount_cents
  ) values (
    p_event_id, p_event_type,
    case when p_asaas_subscription_id ~ '^[A-Za-z0-9_-]{1,128}$'
      then p_asaas_subscription_id else null end,
    'pending_unknown_subscription',
    p_due_date,
    case when p_external_reference ~ '^[A-Za-z0-9_-]{1,128}$'
      then p_external_reference else null end,
    1, v_now, p_payment_id, p_amount_cents
  )
  on conflict (event_id) do nothing
  returning event_id into v_inserted;

  if v_inserted is null then
    select e.* into v_existing
    from public.billing_webhook_events as e
    where e.event_id = p_event_id
    for update;

    v_attempts := v_existing.attempts + 1;
    update public.billing_webhook_events as e
    set attempts = v_attempts,
        last_seen_at = v_now,
        due_date = coalesce(p_due_date, e.due_date),
        external_reference = coalesce(
          case when p_external_reference ~ '^[A-Za-z0-9_-]{1,128}$'
            then p_external_reference else null end,
          e.external_reference),
        payment_id = coalesce(p_payment_id, e.payment_id),
        amount_cents = coalesce(p_amount_cents, e.amount_cents)
    where e.event_id = p_event_id;

    if v_existing.result not in (
      'pending_unknown_subscription', 'ignored_unknown_subscription'
    ) then
      return pg_catalog.jsonb_build_object(
        'result', 'duplicate', 'attempts', v_attempts);
    end if;
    -- Pendente: cai no processamento abaixo com os dados do reenvio
    -- (ou os gravados, se o reenvio vier sem vencimento/referência).
    p_due_date := coalesce(p_due_date, v_existing.due_date);
    p_external_reference := coalesce(p_external_reference, v_existing.external_reference);
    p_asaas_subscription_id := coalesce(
      p_asaas_subscription_id, v_existing.asaas_subscription_id);
    -- Reaplicação do pendente confere o valor gravado na chegada,
    -- mesmo quando quem reaplica não informa valor (073).
    p_payment_id := coalesce(p_payment_id, v_existing.payment_id);
    p_amount_cents := coalesce(p_amount_cents, v_existing.amount_cents);
  end if;

  -- externalReference só vira tenant se for o uuid de uma barbearia real;
  -- nunca escolhe o tenant da transição (quem escolhe é o id da assinatura).
  if p_external_reference ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    select b.id into v_external_shop
    from public.barbershops as b
    where b.id = p_external_reference::uuid;
  end if;

  if p_asaas_subscription_id is null
    or p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    v_result := 'pending_unknown_subscription';
    v_event_shop := v_external_shop;
  else
    select s.* into v_sub
    from public.tenant_subscriptions as s
    where s.asaas_subscription_id = p_asaas_subscription_id
    for update;

    if not found then
      -- Assinatura antiga após reassinar: a barbearia já tem outra
      -- assinatura vigente gravada, então este evento é velho, não pendente.
      -- (Na corrida de gravação, a linha atual ainda é a cancelada/ausente,
      -- e o evento fica pendente até o upsert reaplicar.)
      if v_external_shop is not null and exists (
        select 1
        from public.tenant_subscriptions as s
        where s.barbershop_id = v_external_shop
          and s.asaas_subscription_id is distinct from p_asaas_subscription_id
          and s.status in ('pending', 'trialing', 'active', 'past_due', 'blocked', 'paused')
      ) then
        v_result := 'ignored_stale_event';
      else
        v_result := 'pending_unknown_subscription';
      end if;
      v_event_shop := v_external_shop;
    elsif p_external_reference is not null
      and p_external_reference <> v_sub.barbershop_id::text then
      v_result := 'ignored_tenant_mismatch';
      v_event_shop := null;
    elsif p_event_type in ('PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED') then
      v_event_shop := v_sub.barbershop_id;
      -- Conferência de valor também na reaplicação do pendente (073):
      -- o preço esperado é o do plano da assinatura, com o downgrade
      -- agendado valendo pelo vencimento (mesma regra da leitura do
      -- servidor). Sem valor gravado ou abaixo do preço, não ativa.
      if p_amount_cents is not null then
        -- Conferência pelo retrato (075): renovação com downgrade
        -- agendado espera o retrato pendente; as demais esperam o
        -- contratado. Sem retrato, reserva é o preço do plano.
        select case
          when v_sub.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
            and v_sub.pending_plan_code is not null
            and p_due_date is not null
            and v_sub.pending_plan_effective_at is not null
            and p_due_date >= v_sub.pending_plan_effective_at::date
          then coalesce(
            v_sub.pending_plan_price_cents,
            (select pl.price_cents
             from public.commercial_plans as pl
             where pl.code = v_sub.pending_plan_code))
          else coalesce(
            v_sub.contracted_price_cents,
            (select pl.price_cents
             from public.commercial_plans as pl
             where pl.code = private.effective_plan_code(
               v_sub.plan_code, v_sub.pending_plan_code,
               v_sub.pending_plan_kind,
               v_sub.pending_plan_effective_at, v_now)))
        end into v_expected_cents;
      end if;
      if v_sub.status = 'canceled' then
        v_result := 'ignored_canceled';
      elsif p_amount_cents is null then
        perform private.billing_insert_reconciliation_pending(
          'value_missing', p_event_id, p_payment_id,
          p_asaas_subscription_id, v_sub.barbershop_id, null, null);
        v_result := 'pending_reconciliation';
      elsif v_expected_cents is null or v_expected_cents <= 0
        or p_amount_cents < v_expected_cents then
        perform private.billing_insert_reconciliation_pending(
          'value_mismatch', p_event_id, p_payment_id,
          p_asaas_subscription_id, v_sub.barbershop_id,
          v_expected_cents, p_amount_cents);
        v_result := 'ignored_value_mismatch';
      else
        v_due := coalesce(p_due_date::timestamptz, v_now);
        -- Período do ciclo contratado; renovação com troca agendada
        -- já nasce no ciclo alvo (082).
        v_cycle := case
          when v_sub.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
            and v_sub.pending_plan_code is not null
            and p_due_date is not null
            and v_sub.pending_plan_effective_at is not null
            and p_due_date >= v_sub.pending_plan_effective_at::date
          then coalesce(v_sub.pending_billing_cycle, v_sub.billing_cycle)
          else v_sub.billing_cycle end;
        v_interval := case when v_cycle = 'annual'
          then interval '1 year' else interval '1 month' end;
        if v_sub.status = 'active'
          and v_sub.current_period_ends_at is not null
          and v_sub.current_period_ends_at >= v_due + interval '20 days' then
          -- CONFIRMED e depois RECEIVED da mesma cobrança: período já cobre.
          v_result := 'processed_noop';
        elsif v_sub.status = 'past_due'
          and v_sub.grace_until is not null
          and v_sub.grace_until > v_due + v_interval + interval '3 days' then
          -- Pagamento de ciclo antigo não quita a tolerância de ciclo mais
          -- novo: mantém past_due em vez de liberar como se estivesse em dia.
          v_result := 'ignored_stale_event';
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
              current_period_ends_at = v_period_start + v_interval,
              grace_until = case when s.cancel_at_period_end
                then v_period_start + v_interval + interval '3 days'
                else null end,
              -- Troca de renovação vira o plano alvo quando a renovação
              -- já chegou na data efetiva; pagamento antecipado da
              -- renovação não antecipa a troca do ciclo já pago (059/076).
              plan_code = case
                when s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                  and s.pending_plan_code is not null
                  and v_now >= s.pending_plan_effective_at
                then s.pending_plan_code else s.plan_code end,
              contracted_price_cents = case
                when s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                  and s.pending_plan_code is not null
                  and v_now >= s.pending_plan_effective_at
                then coalesce(
                  s.pending_plan_price_cents,
                  (select pl.price_cents
                   from public.commercial_plans as pl
                   where pl.code = s.pending_plan_code))
                else s.contracted_price_cents end,
              billing_cycle = case
                when s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                  and s.pending_plan_code is not null
                  and v_now >= s.pending_plan_effective_at
                then coalesce(s.pending_billing_cycle, s.billing_cycle)
                else s.billing_cycle end,
              founder_locked = case
                when s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                  and s.pending_plan_code is not null
                  and v_now >= s.pending_plan_effective_at
                then s.pending_founder_locked
                else s.founder_locked end,
              pending_plan_price_cents = case
                when (s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_plan_price_cents end,
              pending_billing_cycle = case
                when (s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_billing_cycle end,
              pending_founder_locked = case
                when (s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then false else s.pending_founder_locked end,
              pending_plan_code = case
                when (s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_plan_code end,
              pending_plan_kind = case
                when (s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_plan_kind end,
              pending_plan_effective_at = case
                when (s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_plan_effective_at end,
              proration_amount_cents = case
                when s.pending_plan_kind = 'upgrade_proration'
                  and s.pending_plan_effective_at <= v_period_start
                then null else s.proration_amount_cents end,
              proration_invoice_url = case
                when s.pending_plan_kind = 'upgrade_proration'
                  and s.pending_plan_effective_at <= v_period_start
                then null else s.proration_invoice_url end,
              -- Cobrança já emitida paga depois do cancelamento agendado
              -- estende o acesso pago e move o fim do cancelamento para
              -- o novo período, sem reabrir a recorrência (059).
              cancellation_effective_at = case when s.cancel_at_period_end
                then v_period_start + v_interval
                else s.cancellation_effective_at end,
              canceled_at = case when s.cancel_at_period_end
                then s.canceled_at else null end,
              data_retention_until = case when s.cancel_at_period_end
                then v_period_start + v_interval + interval '30 days'
                else null end,
              updated_at = v_now
          where s.barbershop_id = v_sub.barbershop_id
          returning s.* into v_sub;
          v_result := 'processed';
        end if;
      end if;
    elsif p_event_type = 'PAYMENT_OVERDUE' then
      v_event_shop := v_sub.barbershop_id;
      if v_sub.status = 'canceled' then
        v_result := 'ignored_canceled';
      elsif v_sub.cancel_at_period_end
        and coalesce(p_due_date::timestamptz, v_sub.cancellation_effective_at)
          >= v_sub.cancellation_effective_at then
        -- Sem renovação depois do cancelamento agendado: vencimento da
        -- data efetiva em diante não rebaixa o período já pago (059).
        v_event_shop := v_sub.barbershop_id;
        v_result := 'processed_noop';
      else
        v_due := coalesce(p_due_date::timestamptz,
          v_sub.current_period_ends_at, v_sub.trial_ends_at, v_now);
        if v_sub.status = 'active'
          and v_sub.current_period_ends_at is not null
          and v_sub.current_period_ends_at > v_due then
          -- Período pago já passa deste vencimento: vencimento antigo/fora
          -- de ordem não rebaixa quem já pagou.
          v_result := 'ignored_stale_event';
        elsif v_sub.status = 'trialing'
          and v_sub.trial_ends_at is not null
          and v_sub.trial_ends_at > v_due then
          -- Teste ainda vigente depois deste vencimento: evento velho.
          v_result := 'ignored_stale_event';
        elsif v_sub.status = 'past_due'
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
    elsif p_event_type in (
      'PAYMENT_REFUNDED', 'PAYMENT_RECEIVED_IN_CASH_UNDONE',
      'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE'
    ) then
      -- Estorno ou chargeback de cobrança da assinatura (063): o
      -- período pago deixou de estar pago. A assinatura volta a
      -- inadimplente com a tolerância de 3 dias e bloqueio suave
      -- depois, sem apagar histórico, e a pendência de reconciliação
      -- fica registrada para conferência manual. Cancelamento já
      -- agendado tem o fim antecipado para agora, com a mesma
      -- tolerância. Assinatura já cancelada não muda de estado.
      v_event_shop := v_sub.barbershop_id;
      perform private.billing_insert_reconciliation_pending(
        case when p_event_type like '%CHARGEBACK%'
          then 'chargeback' else 'refund' end,
        p_event_id, p_payment_id, p_asaas_subscription_id,
        v_sub.barbershop_id, null, p_amount_cents);
      if v_sub.status = 'canceled' then
        v_result := 'processed_noop';
      elsif p_due_date is not null
        and v_sub.status = 'active'
        and v_sub.current_period_started_at is not null
        and p_due_date < v_sub.current_period_started_at::date
        and v_sub.current_period_ends_at is not null
        and v_sub.current_period_ends_at > v_now then
        -- Estorno/chargeback de ciclo antigo (073): o período vigente
        -- já está pago e cobrindo, então só fica a pendência de
        -- reconciliação acima, sem rebaixar quem pagou a renovação.
        v_result := 'pending_reconciliation';
      else
        update public.tenant_subscriptions as s
        set status = 'past_due',
            grace_until = least(
              coalesce(s.grace_until, v_now + interval '3 days'),
              v_now + interval '3 days'),
            cancellation_effective_at = case
              when s.cancel_at_period_end
                then least(s.cancellation_effective_at, v_now)
              else s.cancellation_effective_at end,
            updated_at = v_now
        where s.barbershop_id = v_sub.barbershop_id
        returning s.* into v_sub;
        v_result := 'processed';
      end if;
    elsif p_event_type in (
      'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_REFUND_IN_PROGRESS',
      'PAYMENT_AWAITING_CHARGEBACK_REVERSAL'
    ) then
      -- Estorno parcial, estorno em processamento ou reversão de
      -- chargeback a caminho: sem mudança automática de estado, com
      -- pendência de reconciliação registrada (063).
      v_event_shop := v_sub.barbershop_id;
      perform private.billing_insert_reconciliation_pending(
        case when p_event_type like '%CHARGEBACK%'
          then 'chargeback' else 'refund' end,
        p_event_id, p_payment_id, p_asaas_subscription_id,
        v_sub.barbershop_id, null, p_amount_cents);
      v_result := 'pending_reconciliation';
    elsif p_event_type = 'PAYMENT_DELETED' then
      -- Excluir uma cobrança não encerra a assinatura nem pausa a agenda.
      v_event_shop := v_sub.barbershop_id;
      v_result := 'processed_noop';
    elsif p_event_type in ('SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED') then
      v_event_shop := v_sub.barbershop_id;
      if v_sub.cancel_at_period_end then
        -- Recorrência encerrada pelo cancelamento agendado: o acesso
        -- segue até o fim do teste/período pago, depois tolerância e
        -- bloqueio pelas datas já gravadas (059).
        v_result := 'processed_noop';
      elsif v_sub.status = 'canceled' and v_sub.canceled_at is not null then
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
      v_event_shop := v_sub.barbershop_id;
      v_result := 'ignored_event';
    end if;
  end if;

  update public.billing_webhook_events as e
  set result = v_result,
      barbershop_id = v_event_shop,
      due_date = coalesce(p_due_date, e.due_date),
      external_reference = coalesce(
        case when p_external_reference ~ '^[A-Za-z0-9_-]{1,128}$'
          then p_external_reference else null end,
        e.external_reference),
      payment_id = coalesce(p_payment_id, e.payment_id),
      amount_cents = coalesce(p_amount_cents, e.amount_cents),
      last_seen_at = v_now
  where e.event_id = p_event_id;

  return pg_catalog.jsonb_build_object(
    'result', v_result,
    'status', case when v_event_shop is not null
        and v_result in ('processed', 'processed_noop', 'ignored_canceled',
          'ignored_stale_event')
      then v_sub.status else null end,
    'attempts', v_attempts
  );
end;
$$;;
revoke all on function public.billing_apply_webhook_event(text, text, text, text, date, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.billing_apply_webhook_event(text, text, text, text, date, text, integer) to service_role;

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

  select pl.code, pl.price_cents, pl.max_barbers, pl.self_serve into v_plan
  from public.commercial_plans as pl
  where pl.code = p_plan_code
  for share;
  if not found or v_plan.price_cents is null or v_plan.price_cents <= 0
    or not coalesce(v_plan.self_serve, false) then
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
    if v_sub.status <> 'canceled'
      and not (v_sub.status = 'trialing' and v_sub.asaas_subscription_id is null
        and not v_sub.cancel_at_period_end)
      and not (v_sub.cancel_at_period_end
        and v_sub.cancellation_effective_at <= v_now) then
      raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_EXISTS';
    end if;
  end if;

  insert into public.billing_subscribe_reservations as r (
    barbershop_id, plan_code, payment_method, operation,
    reserved_at, expires_at
  ) values (
    p_barbershop_id, p_plan_code, p_payment_method, 'subscribe',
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
    update public.billing_subscribe_reservations as r
    set plan_code = p_plan_code,
        payment_method = p_payment_method,
        operation = 'subscribe',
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

revoke all on function public.billing_reserve_subscription(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.billing_reserve_subscription(uuid, text, text)
  to service_role;

-- Ligar a cobrança avulsa encerra a reserva e nunca sobrescreve uma
-- cobrança já ligada: repetir a mesma ligação é inofensivo, ligar outra
-- é recusado para o servidor excluir a cobrança duplicada.
create or replace function public.billing_attach_proration_payment(
  p_barbershop_id uuid,
  p_payment_id text,
  p_invoice_url text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_sub public.tenant_subscriptions%rowtype;
begin
  if p_barbershop_id is null
    or p_payment_id is null
    or p_payment_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;
  update public.tenant_subscriptions as s
  set proration_payment_id = p_payment_id,
      proration_invoice_url = case
        when p_invoice_url ~ '^https://([A-Za-z0-9-]+\.)*asaas\.com/'
          and pg_catalog.char_length(p_invoice_url) <= 2048
        then p_invoice_url else null end,
      updated_at = pg_catalog.clock_timestamp()
  where s.barbershop_id = p_barbershop_id
    and s.pending_plan_kind = 'upgrade_proration'
    and (s.proration_payment_id is null
      or s.proration_payment_id = p_payment_id)
  returning s.* into v_sub;
  if not found then
    raise exception using errcode = 'P0001', message = 'BILLING_PENDING_PLAN_CHANGE';
  end if;
  delete from public.billing_subscribe_reservations as r
  where r.barbershop_id = p_barbershop_id
    and r.operation = 'proration';
  return pg_catalog.jsonb_build_object(
    'status', v_sub.status,
    'plan_code', v_sub.plan_code,
    'pending_plan_code', v_sub.pending_plan_code,
    'pending_plan_kind', v_sub.pending_plan_kind,
    'pending_plan_effective_at', v_sub.pending_plan_effective_at,
    'proration_amount_cents', v_sub.proration_amount_cents,
    'proration_payment_id', v_sub.proration_payment_id,
    'proration_invoice_url', v_sub.proration_invoice_url
  );
end;
$$;;
revoke all on function public.billing_reserve_subscription(uuid, text, text) from public, anon, authenticated;
grant execute on function public.billing_reserve_subscription(uuid, text, text) to service_role;


-- Idem: assinatura antiga removida, parâmetros novos com padrão.
drop function public.billing_upsert_subscription(
  uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz,
  text, text, text
);
create function public.billing_upsert_subscription(
  p_barbershop_id uuid, p_plan_code text, p_status text,
  p_trial_started_at timestamptz, p_trial_ends_at timestamptz,
  p_current_period_started_at timestamptz, p_current_period_ends_at timestamptz,
  p_payment_method text, p_asaas_customer_id text, p_asaas_subscription_id text,
  p_billing_cycle text default 'monthly',
  p_contracted_price_cents integer default null,
  p_founder_locked boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_plan public.commercial_plans%rowtype;
  v_active_barbers integer;
  v_existing public.tenant_subscriptions%rowtype;
  v_row public.tenant_subscriptions%rowtype;
  v_pending record;
  v_price integer;
begin
  if p_barbershop_id is null
    or p_plan_code is null
    or p_status is null or p_status not in ('pending', 'trialing', 'active', 'past_due', 'blocked', 'paused')
    or p_payment_method is null or p_payment_method not in ('pix', 'credit_card')
    or p_asaas_customer_id is null or p_asaas_customer_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_asaas_subscription_id is null or p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or coalesce(p_billing_cycle, 'monthly') not in ('monthly', 'annual') then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;

  select pl.* into v_plan
  from public.commercial_plans as pl
  where pl.code = p_plan_code
  for share;
  v_price := coalesce(p_contracted_price_cents,
    private.billing_plan_cycle_price(v_plan, coalesce(p_billing_cycle, 'monthly')));
  if not found or v_price is null or v_price <= 0
    or not private.billing_price_snapshot_valid(
      v_plan, coalesce(p_billing_cycle, 'monthly'),
      v_price, coalesce(p_founder_locked, false)) then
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

  -- Parceira fundadora nunca é convertida por esta gravação; conversão
  -- só por ato administrativo.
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
    payment_method, asaas_customer_id, asaas_subscription_id,
    contracted_price_cents, pending_plan_price_cents,
    billing_cycle, founder_locked
  ) values (
    p_barbershop_id, p_plan_code, p_status,
    p_trial_started_at, p_trial_ends_at,
    p_current_period_started_at, p_current_period_ends_at,
    null, null, null,
    p_payment_method, p_asaas_customer_id, p_asaas_subscription_id,
    v_price, null,
    coalesce(p_billing_cycle, 'monthly'), coalesce(p_founder_locked, false)
  )
  on conflict (barbershop_id) do update set
    plan_code = excluded.plan_code,
    status = excluded.status,
    trial_started_at = excluded.trial_started_at,
    trial_ends_at = excluded.trial_ends_at,
    current_period_started_at = excluded.current_period_started_at,
    current_period_ends_at = excluded.current_period_ends_at,
    grace_until = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
        and excluded.status in ('trialing', 'active') then null
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
        then s.grace_until
      else s.grace_until end,
    -- Assinatura nova no provedor (reassinatura ou desfazer cancelamento
    -- recriando a recorrência) limpa cancelamento/troca agendados (059).
    -- Gravação da mesma assinatura (forma de pagamento) preserva tudo.
    canceled_at = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.canceled_at end,
    data_retention_until = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.data_retention_until end,
    cancel_at_period_end = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then false else s.cancel_at_period_end end,
    cancellation_effective_at = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.cancellation_effective_at end,
    pending_plan_code = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.pending_plan_code end,
    pending_plan_kind = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.pending_plan_kind end,
    pending_plan_effective_at = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.pending_plan_effective_at end,
    proration_amount_cents = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.proration_amount_cents end,
    proration_invoice_url = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.proration_invoice_url end,
    -- Recorrência nova nasce sem confirmação de encerramento: a marca
    -- da antiga não pode valer para ela (074).
    provider_canceled_at = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.provider_canceled_at end,
    -- Retrato do preço (075): mesma recorrência preserva o
    -- contratado (troca de forma de pagamento não reajusta) e só
    -- preenche retrato ainda nulo. Recorrência nova grava o preço
    -- vigente do plano contratado, exceto desfazer o cancelamento
    -- agendado no mesmo plano, que continua o mesmo contrato no
    -- preço já contratado.
    contracted_price_cents = case
      when s.asaas_subscription_id is not distinct from excluded.asaas_subscription_id
      then coalesce(s.contracted_price_cents, excluded.contracted_price_cents)
      when s.cancel_at_period_end
        and s.plan_code = excluded.plan_code
        and s.contracted_price_cents is not null
      then s.contracted_price_cents
      else excluded.contracted_price_cents end,
    pending_plan_price_cents = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.pending_plan_price_cents end,
    pending_billing_cycle = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.pending_billing_cycle end,
    pending_founder_locked = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then false else s.pending_founder_locked end,
    -- Mesmo contrato (mesma recorrência ou desfazer cancelamento no
    -- mesmo plano) preserva ciclo e fundador; recorrência nova grava
    -- o retrato oferecido pelo servidor (082).
    billing_cycle = case
      when s.asaas_subscription_id is not distinct from excluded.asaas_subscription_id
      then s.billing_cycle
      when s.cancel_at_period_end and s.plan_code = excluded.plan_code
      then s.billing_cycle
      else excluded.billing_cycle end,
    founder_locked = case
      when s.asaas_subscription_id is not distinct from excluded.asaas_subscription_id
      then s.founder_locked
      when s.cancel_at_period_end and s.plan_code = excluded.plan_code
      then s.founder_locked
      else excluded.founder_locked end,
    payment_method = excluded.payment_method,
    asaas_customer_id = excluded.asaas_customer_id,
    asaas_subscription_id = excluded.asaas_subscription_id,
    updated_at = pg_catalog.clock_timestamp()
  returning s.* into v_row;

  -- A assinatura gravada encerra a reserva da tentativa (057).
  delete from public.billing_subscribe_reservations as r
  where r.barbershop_id = p_barbershop_id;

  -- Reaplica pendentes desta assinatura (webhook antes da gravação), na
  -- ordem de chegada, com a cobrança e o valor gravados no pendente
  -- para a conferência de valor antes de ativar (073). Cada
  -- reaplicação passa pelas mesmas guardas de ordem/idempotência;
  -- evento de outro tenant continua sem aplicar.
  for v_pending in
    select e.event_id, e.event_type, e.external_reference, e.due_date,
      e.payment_id, e.amount_cents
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
      v_pending.due_date,
      v_pending.payment_id,
      v_pending.amount_cents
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
    'current_period_ends_at', v_row.current_period_ends_at,
    'contracted_price_cents', v_row.contracted_price_cents,
    'billing_cycle', v_row.billing_cycle,
    'founder_locked', v_row.founder_locked
  );
end;
$function$;
revoke all on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text, text, integer, boolean) to service_role;


drop function public.get_tenant_subscription_state();
create function public.get_tenant_subscription_state()
returns table(
  status text, effective_status text, plan_code text, plan_name text,
  price_cents integer, max_barbers integer, trial_ends_at timestamptz,
  current_period_end timestamptz, grace_until timestamptz,
  payment_method text, can_create_new_appointments boolean,
  evaluated_at timestamptz,
  cancel_at_period_end boolean, cancellation_effective_at timestamptz,
  pending_plan_code text, pending_plan_kind text,
  pending_plan_effective_at timestamptz,
  proration_amount_cents integer, proration_invoice_url text,
  pending_plan_price_cents integer,
  billing_cycle text, founder_locked boolean,
  pending_billing_cycle text,
  includes_loyalty boolean, includes_wallet boolean,
  includes_google_reviews boolean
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
    private.effective_plan_code(
      s.plan_code, s.pending_plan_code, s.pending_plan_kind,
      s.pending_plan_effective_at, v_now),
    pl.name,
    private.billing_contracted_price_cents(s, v_now),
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
    v_now,
    coalesce(s.cancel_at_period_end, false),
    s.cancellation_effective_at,
    s.pending_plan_code,
    s.pending_plan_kind,
    s.pending_plan_effective_at,
    s.proration_amount_cents,
    s.proration_invoice_url,
    s.pending_plan_price_cents,
    coalesce(s.billing_cycle, 'monthly'),
    coalesce(s.founder_locked, false),
    s.pending_billing_cycle,
    private.plan_feature_enabled(v_tenant_id, 'loyalty'),
    private.plan_feature_enabled(v_tenant_id, 'wallet'),
    private.plan_feature_enabled(v_tenant_id, 'google_reviews')
  from (values (v_tenant_id)) as tenant(id)
  left join public.tenant_subscriptions as s on s.barbershop_id = tenant.id
  left join public.commercial_plans as pl
    on pl.code = private.effective_plan_code(
      s.plan_code, s.pending_plan_code, s.pending_plan_kind,
      s.pending_plan_effective_at, v_now);
end;
$$;
revoke all on function public.get_tenant_subscription_state()
  from public, anon, authenticated, service_role;
grant execute on function public.get_tenant_subscription_state() to authenticated;

drop function public.get_tenant_subscription_access();
create function public.get_tenant_subscription_access()
returns table(
  effective_status text, can_create_new_appointments boolean,
  trial_ends_at timestamptz, grace_until timestamptz,
  includes_loyalty boolean, includes_wallet boolean,
  includes_google_reviews boolean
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
    end,
    private.plan_feature_enabled(v_tenant_id, 'loyalty'),
    private.plan_feature_enabled(v_tenant_id, 'wallet'),
    private.plan_feature_enabled(v_tenant_id, 'google_reviews')
  from (values (v_tenant_id)) as tenant(id)
  left join public.tenant_subscriptions as s on s.barbershop_id = tenant.id;
end;
$$;
revoke all on function public.get_tenant_subscription_access()
  from public, anon, authenticated, service_role;
grant execute on function public.get_tenant_subscription_access() to authenticated;


create or replace function public.record_loyalty_stamps(
  p_card_id uuid,
  p_kind text,
  p_idempotency_key text
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'private'
as $$
declare
  v_shop uuid := private.current_user_barbershop_id();
  v_program public.loyalty_programs;
  v_card public.loyalty_cards;
  v_balance integer;
  v_stamps integer;
begin
  if v_shop is null or not exists (
    select 1 from public.profiles
    where id = auth.uid() and active = true
      and barbershop_id = v_shop and role in ('owner', 'barber')
  ) then
    raise exception 'LOYALTY_NOT_AUTHENTICATED';
  end if;
  perform private.assert_tenant_write_entitlement(v_shop);
  if not private.plan_feature_enabled(v_shop, 'loyalty') then
    raise exception 'LOYALTY_PLAN_REQUIRED';
  end if;
  if p_kind not in ('earn', 'referral', 'redeem')
     or char_length(coalesce(p_idempotency_key, '')) < 8 then
    raise exception 'LOYALTY_INVALID_INPUT';
  end if;
  select * into v_program from public.loyalty_programs
    where barbershop_id = v_shop;
  if not found or not v_program.enabled then
    raise exception 'LOYALTY_PROGRAM_DISABLED';
  end if;
  select * into v_card from public.loyalty_cards
    where id = p_card_id and barbershop_id = v_shop
    for update;
  if not found then
    raise exception 'LOYALTY_CARD_NOT_FOUND';
  end if;
  if exists (
    select 1 from public.loyalty_stamp_events
    where barbershop_id = v_shop and idempotency_key = p_idempotency_key
  ) then
    return jsonb_build_object(
      'cardId', v_card.id,
      'balance', private.loyalty_card_balance(v_card.id),
      'stampsRequired', v_program.stamps_required,
      'duplicated', true
    );
  end if;
  v_balance := private.loyalty_card_balance(v_card.id);
  if p_kind = 'earn' then
    v_stamps := 1;
  elsif p_kind = 'referral' then
    if v_program.referral_stamps < 1 then
      raise exception 'LOYALTY_REFERRAL_DISABLED';
    end if;
    v_stamps := v_program.referral_stamps;
  else
    if v_balance < v_program.stamps_required then
      raise exception 'LOYALTY_INSUFFICIENT_BALANCE';
    end if;
    v_stamps := -v_program.stamps_required;
  end if;
  insert into public.loyalty_stamp_events (
    barbershop_id, card_id, kind, stamps, idempotency_key, created_by
  ) values (
    v_shop, v_card.id, p_kind, v_stamps, p_idempotency_key, auth.uid()
  );
  return jsonb_build_object(
    'cardId', v_card.id,
    'balance', v_balance + v_stamps,
    'stampsRequired', v_program.stamps_required,
    'duplicated', false
  );
end;
$$;;
revoke all on function public.record_loyalty_stamps(uuid, text, text) from public, anon;
grant execute on function public.record_loyalty_stamps(uuid, text, text) to authenticated;

create or replace function public.undo_last_loyalty_stamp(
  p_card_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'private'
as $$
declare
  v_shop uuid := private.current_user_active_barbershop_id();
  v_card public.loyalty_cards;
  v_last public.loyalty_stamp_events;
begin
  if v_shop is null then
    raise exception 'LOYALTY_NOT_AUTHENTICATED';
  end if;
  perform private.assert_tenant_write_entitlement(v_shop);
  if not private.plan_feature_enabled(v_shop, 'loyalty') then
    raise exception 'LOYALTY_PLAN_REQUIRED';
  end if;
  if char_length(coalesce(p_idempotency_key, '')) < 8 then
    raise exception 'LOYALTY_INVALID_INPUT';
  end if;
  select * into v_card from public.loyalty_cards
    where id = p_card_id and barbershop_id = v_shop
    for update;
  if not found then
    raise exception 'LOYALTY_CARD_NOT_FOUND';
  end if;
  if exists (
    select 1 from public.loyalty_stamp_events
    where barbershop_id = v_shop and idempotency_key = p_idempotency_key
  ) then
    return jsonb_build_object(
      'cardId', v_card.id,
      'balance', private.loyalty_card_balance(v_card.id),
      'duplicated', true
    );
  end if;
  select * into v_last from public.loyalty_stamp_events
    where card_id = v_card.id
    order by created_at desc, id desc
    limit 1;
  if not found or v_last.kind = 'adjust' then
    raise exception 'LOYALTY_NOTHING_TO_UNDO';
  end if;
  insert into public.loyalty_stamp_events (
    barbershop_id, card_id, kind, stamps, idempotency_key, created_by
  ) values (
    v_shop, v_card.id, 'adjust', -v_last.stamps, p_idempotency_key, auth.uid()
  );
  return jsonb_build_object(
    'cardId', v_card.id,
    'balance', private.loyalty_card_balance(v_card.id),
    'duplicated', false
  );
end;
$$;;
revoke all on function public.undo_last_loyalty_stamp(uuid, text) from public, anon;
grant execute on function public.undo_last_loyalty_stamp(uuid, text) to authenticated;

create or replace function public.ensure_loyalty_card(
  p_client_name text,
  p_client_phone_digits text,
  p_public_token_hash text,
  p_replace_existing boolean
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'private'
as $$
declare
  v_shop uuid := private.current_user_active_barbershop_id();
  v_card public.loyalty_cards;
  v_retired boolean := false;
begin
  if v_shop is null then
    raise exception 'LOYALTY_NOT_AUTHENTICATED';
  end if;
  perform private.assert_tenant_write_entitlement(v_shop);
  if not private.plan_feature_enabled(v_shop, 'loyalty') then
    raise exception 'LOYALTY_PLAN_REQUIRED';
  end if;
  if char_length(trim(coalesce(p_client_name, ''))) < 2
     or coalesce(p_client_phone_digits, '') !~ '^[1-9][0-9]{9,10}$'
     or coalesce(p_public_token_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'LOYALTY_INVALID_INPUT';
  end if;
  select * into v_card from public.loyalty_cards
    where barbershop_id = v_shop
      and client_phone_digits = p_client_phone_digits
    for update;
  if found and not coalesce(p_replace_existing, false) then
    raise exception 'LOYALTY_CARD_EXISTS';
  end if;
  if found and v_card.public_token_hash <> p_public_token_hash then
    insert into public.loyalty_wallet_retired_passes (
      barbershop_id, card_id, public_token_hash
    ) values (
      v_shop, v_card.id, v_card.public_token_hash
    )
    on conflict (card_id, public_token_hash) do nothing;
    v_retired := true;
  end if;
  insert into public.loyalty_cards (
    barbershop_id, client_name, client_phone_digits, public_token_hash
  ) values (
    v_shop, trim(p_client_name), p_client_phone_digits, p_public_token_hash
  )
  on conflict (barbershop_id, client_phone_digits) do update
    set client_name = excluded.client_name,
        public_token_hash = excluded.public_token_hash,
        updated_at = now()
  returning * into v_card;
  return jsonb_build_object(
    'cardId', v_card.id,
    'clientName', v_card.client_name,
    'balance', private.loyalty_card_balance(v_card.id),
    'retiredWalletPass', v_retired
  );
end;
$$;;
revoke all on function public.ensure_loyalty_card(text, text, text, boolean) from public, anon;
grant execute on function public.ensure_loyalty_card(text, text, text, boolean) to authenticated;

create or replace function public.update_loyalty_program(
  p_enabled boolean,
  p_stamps_required integer,
  p_referral_stamps integer
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'private'
as $$
declare
  v_shop uuid := private.current_user_barbershop_id();
  v_program public.loyalty_programs;
begin
  if v_shop is null or not exists (
    select 1 from public.profiles
    where id = auth.uid() and active = true
      and barbershop_id = v_shop and role = 'owner'
  ) then
    raise exception 'LOYALTY_NOT_AUTHENTICATED';
  end if;
  if p_stamps_required not between 2 and 50
     or p_referral_stamps not between 0 and 10 then
    raise exception 'LOYALTY_INVALID_INPUT';
  end if;
  perform private.assert_tenant_write_entitlement(v_shop);
  if coalesce(p_enabled, false)
    and not private.plan_feature_enabled(v_shop, 'loyalty') then
    raise exception 'LOYALTY_PLAN_REQUIRED';
  end if;
  insert into public.loyalty_programs (
    barbershop_id, enabled, stamps_required, referral_stamps
  ) values (v_shop, coalesce(p_enabled, false), p_stamps_required, p_referral_stamps)
  on conflict (barbershop_id) do update
    set enabled = excluded.enabled,
        stamps_required = excluded.stamps_required,
        referral_stamps = excluded.referral_stamps,
        updated_at = now()
  returning * into v_program;
  return jsonb_build_object(
    'enabled', v_program.enabled,
    'stampsRequired', v_program.stamps_required,
    'referralStamps', v_program.referral_stamps
  );
end;
$$;;
revoke all on function public.update_loyalty_program(boolean, integer, integer) from public, anon;
grant execute on function public.update_loyalty_program(boolean, integer, integer) to authenticated;


-- Avaliações do Google: ligar a exibição exige o recurso no plano;
-- desligar e manter o link gravado sempre pode (dado preservado).
create function private.enforce_google_reviews_plan()
returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if new.google_reviews_enabled is true
    and (tg_op = 'INSERT' or old.google_reviews_enabled is not true)
    and not private.plan_feature_enabled(new.id, 'google_reviews') then
    raise exception using errcode = 'P0001',
      message = 'GOOGLE_REVIEWS_PLAN_REQUIRED';
  end if;
  return new;
end;
$$;
revoke execute on function private.enforce_google_reviews_plan()
  from public, anon, authenticated, service_role;
drop trigger if exists barbershops_google_reviews_plan on public.barbershops;
create trigger barbershops_google_reviews_plan
  before insert or update of google_reviews_enabled on public.barbershops
  for each row execute function private.enforce_google_reviews_plan();

commit;

