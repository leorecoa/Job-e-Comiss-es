-- Remoção do plano interno de validação de cobrança (072): a validação
-- real de R$ 5,00 foi concluída e a assinatura interna foi cancelada na
-- tela de planos. Esta migração fecha a frente sem apagar histórico:
--
-- - Restaura a barbearia autorizada para founding_partner/active, no
--   mesmo formato das demais fundadoras (sem período, sem cancelamento
--   agendado e sem assinatura do provedor vinculada). Se a assinatura
--   não estiver exatamente no estado esperado (plano interno com
--   cancelamento agendado), a migração para sem alterar nada.
-- - Desativa o plano validacao_cobranca com preço nulo: reserva,
--   gravação e servidor recusam preço nulo como plano não vendável. A
--   linha do plano e a cobrança de R$ 5,00 permanecem como histórico.
-- - Retira a exceção de saída de founding_partner da reserva e da
--   gravação: fundadora volta a não assinar nenhum plano por esta via.
-- - Nenhuma outra barbearia, assinatura ou cobrança é tocada.

do $$
declare
  v_barbershop_id uuid;
  v_updated integer;
begin
  select s.barbershop_id into v_barbershop_id
  from public.tenant_subscriptions as s
  join public.barbershops as b on b.id = s.barbershop_id
  where b.name = 'Leandro Jessé'
    and s.plan_code = 'validacao_cobranca'
    and s.cancel_at_period_end is true
    and s.canceled_at is not null
  for update of s;
  if v_barbershop_id is null then
    raise exception using errcode = 'P0001',
      message = 'BILLING_VALIDATION_REMOVAL_STATE_UNEXPECTED';
  end if;

  update public.tenant_subscriptions as s
  set plan_code = 'founding_partner',
      status = 'active',
      trial_started_at = null,
      trial_ends_at = null,
      current_period_started_at = null,
      current_period_ends_at = null,
      grace_until = null,
      canceled_at = null,
      data_retention_until = null,
      payment_method = null,
      asaas_customer_id = null,
      asaas_subscription_id = null,
      cancel_at_period_end = false,
      cancellation_effective_at = null,
      pending_plan_code = null,
      pending_plan_kind = null,
      pending_plan_effective_at = null,
      proration_amount_cents = null,
      proration_payment_id = null,
      proration_invoice_url = null,
      proration_applied_at = null,
      provider_canceled_at = null,
      updated_at = pg_catalog.clock_timestamp()
  where s.barbershop_id = v_barbershop_id;
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception using errcode = 'P0001',
      message = 'BILLING_VALIDATION_REMOVAL_STATE_UNEXPECTED';
  end if;

  delete from public.billing_subscribe_reservations as r
  where r.barbershop_id = v_barbershop_id;
end;
$$;

update public.commercial_plans
set price_cents = null,
    updated_at = pg_catalog.clock_timestamp()
where code = 'validacao_cobranca';

comment on table public.commercial_plans is
  'Catálogo de planos: Essencial e Equipe públicos; founding_partner sem cobrança; validacao_cobranca desativado após a validação, apenas histórico.';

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

revoke all on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text)
  from public, anon, authenticated;
grant execute on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text) to service_role;
