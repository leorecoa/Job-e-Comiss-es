-- 061: reserva atômica também para desfazer cancelamento e para criar a
-- cobrança avulsa da diferença proporcional do upgrade.
--
-- A migração 057 reservou a barbearia antes de assinar, fechando o
-- clique duplo na criação da assinatura. Os dois fluxos da 059 que
-- criam cobrança no provedor ficaram fora dessa reserva:
-- - desfazer o cancelamento recria a recorrência no provedor; duas
--   tentativas simultâneas criavam duas recorrências e a gravação da
--   segunda deixava a primeira cobrando sem registro;
-- - o upgrade agenda no banco de forma idempotente, mas duas
--   tentativas simultâneas criavam duas cobranças avulsas da diferença
--   proporcional e a ligação da segunda sobrescrevia a primeira, que
--   paga não liberaria o plano maior.
--
-- Esta migração reaproveita a reserva por barbearia da 057, agora com
-- a operação registrada. Quem perde a corrida é recusado com
-- BILLING_SUBSCRIPTION_IN_PROGRESS antes de falar com o provedor. A
-- reserva é apagada na gravação que conclui a operação (assinatura
-- gravada no desfazer; cobrança ligada no upgrade), liberada em falha
-- pelo servidor e expira em 15 minutos. Ligar a cobrança avulsa também
-- passa a recusar sobrescrever uma cobrança já ligada.
--
-- Nenhuma cobrança é criada aqui e nenhum dado de barbearia é alterado.
-- O código publicado antes desta migração degrada com segurança:
-- desfazer o cancelamento com provedor e criar a cobrança da diferença
-- respondem indisponível sem tocar no provedor.

begin;

alter table public.billing_subscribe_reservations
  add column operation text not null default 'subscribe'
    check (operation in ('subscribe', 'undo_cancel', 'proration'));

comment on table public.billing_subscribe_reservations is
  'Atomic per-barbershop reservation taken before creating a provider charge (057 subscribe; 061 undo_cancel and proration). One row per barbershop, 15-minute expiry, deleted when the operation is recorded or released on failure. Server-only through billing RPCs.';

-- Reserva de operação que cria cobrança no provedor. O estado exigido é
-- conferido sob trava, na mesma transação da reserva, para a tentativa
-- simultânea encontrar a reserva vigente e não o estado intermediário.
create function public.billing_reserve_provider_operation(
  p_barbershop_id uuid,
  p_operation text,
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
  v_sub public.tenant_subscriptions%rowtype;
  v_reservation public.billing_subscribe_reservations%rowtype;
begin
  if p_barbershop_id is null
    or p_operation is null
    or p_operation not in ('undo_cancel', 'proration')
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

  if not exists (
    select 1 from public.commercial_plans as pl
    where pl.code = p_plan_code
      and pl.price_cents is not null and pl.price_cents > 0
  ) then
    raise exception using errcode = 'P0001', message = 'BILLING_PLAN_NOT_SELLABLE';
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

  if p_operation = 'undo_cancel' then
    if not v_sub.cancel_at_period_end
      or v_sub.cancellation_effective_at is null
      or v_sub.cancellation_effective_at <= v_now
      or v_sub.asaas_customer_id is null then
      raise exception using errcode = 'P0001', message = 'BILLING_CANCELLATION_SCHEDULED';
    end if;
  else
    if v_sub.pending_plan_kind is distinct from 'upgrade_proration'
      or v_sub.pending_plan_code is distinct from p_plan_code
      or v_sub.proration_payment_id is not null then
      raise exception using errcode = 'P0001', message = 'BILLING_PENDING_PLAN_CHANGE';
    end if;
  end if;

  insert into public.billing_subscribe_reservations as r (
    barbershop_id, plan_code, payment_method, operation,
    reserved_at, expires_at
  ) values (
    p_barbershop_id, p_plan_code, p_payment_method, p_operation,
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
        operation = p_operation,
        reserved_at = v_now,
        expires_at = v_now + interval '15 minutes'
    where r.barbershop_id = p_barbershop_id
    returning r.* into v_reservation;
  end if;

  return pg_catalog.jsonb_build_object(
    'reserved', true,
    'operation', v_reservation.operation,
    'plan_code', v_reservation.plan_code,
    'expires_at', v_reservation.expires_at
  );
end;
$function$;

revoke all on function public.billing_reserve_provider_operation(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.billing_reserve_provider_operation(uuid, text, text, text)
  to service_role;

comment on function public.billing_reserve_provider_operation(uuid, text, text, text) is
  'Reserva atômica por barbearia antes de criar cobrança no provedor ao desfazer o cancelamento ou gerar a diferença proporcional do upgrade (061). Tentativa simultânea é recusada com BILLING_SUBSCRIPTION_IN_PROGRESS.';

-- Assinar continua reservando como na 057/059, registrando a operação
-- ao assumir uma reserva vencida de qualquer fluxo.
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
$$;

revoke all on function public.billing_attach_proration_payment(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.billing_attach_proration_payment(uuid, text, text)
  to service_role;

-- Desfazer a troca agendada também encerra a reserva da operação, para
-- a barbearia não ficar travada até a expiração.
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
$$;

revoke all on function public.billing_clear_pending_plan_change(uuid)
  from public, anon, authenticated;
grant execute on function public.billing_clear_pending_plan_change(uuid)
  to service_role;

commit;
