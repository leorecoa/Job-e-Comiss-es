-- Encerramento confirmado no provedor e pendência de órfão (074).
--
-- billing_owner_context expõe provider_canceled_at (coluna da 063):
-- sem confirmação de encerramento, cancelar de novo, reassinar e
-- desfazer o cancelamento encerram a recorrência antiga antes de
-- criar outra. A marcação por barbearia é RPC só do servidor, no
-- padrão da billing_mark_provider_canceled da 063. A pendência de
-- reconciliação ganha o tipo provider_orphan para limpeza de órfão
-- que falhou, idempotente pelo id do provedor e visível na contagem
-- do Super Admin. Recorrência nova nasce sem a marca da antiga.
--
-- Antes da migração, contexto sem o campo é tratado como não
-- confirmado (encerra a antiga antes), a RPC de marcação não existe
-- e provider_orphan é recusado: log sem sucesso falso, repetir tenta
-- de novo. Nenhuma cobrança/cadastro é criado, alterado ou apagado.

begin;

alter table public.billing_reconciliation_pending
  drop constraint if exists billing_reconciliation_pending_kind_check;
alter table public.billing_reconciliation_pending
  add constraint billing_reconciliation_pending_kind_check check (kind in (
    'value_missing', 'value_mismatch', 'charge_record_failed',
    'proration_provider_update_failed', 'proration_value_mismatch',
    'refund', 'chargeback', 'proration_refund', 'proration_chargeback',
    'provider_orphan'
  ));

comment on column public.tenant_subscriptions.provider_canceled_at is
  'Encerramento da recorrência confirmado no provedor (063/074); nulo = pode estar viva.';

create or replace function public.billing_record_reconciliation_pending(
  p_kind text,
  p_event_id text,
  p_asaas_payment_id text,
  p_asaas_subscription_id text,
  p_expected_cents integer,
  p_received_cents integer
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
begin
  if p_kind is null or p_kind not in (
      'value_missing', 'value_mismatch', 'charge_record_failed',
      'proration_provider_update_failed', 'proration_value_mismatch',
      'refund', 'chargeback', 'proration_refund', 'proration_chargeback',
      'provider_orphan')
    or (p_event_id is not null
      and p_event_id !~ '^[A-Za-z0-9_-]{1,128}$')
    or (p_asaas_payment_id is not null
      and p_asaas_payment_id !~ '^[A-Za-z0-9_-]{1,128}$')
    or (p_asaas_subscription_id is not null
      and p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$')
    or (p_expected_cents is not null and p_expected_cents < 0)
    or (p_received_cents is not null and p_received_cents < 0) then
    raise exception using errcode = 'P0001',
      message = 'BILLING_RECONCILIATION_INVALID';
  end if;

  perform private.billing_insert_reconciliation_pending(
    p_kind, p_event_id, p_asaas_payment_id, p_asaas_subscription_id,
    null, p_expected_cents, p_received_cents);
  return pg_catalog.jsonb_build_object('result', 'recorded');
end;
$$;

revoke all on function public.billing_record_reconciliation_pending(
  text, text, text, text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_record_reconciliation_pending(
  text, text, text, text, integer, integer) to service_role;

comment on function public.billing_record_reconciliation_pending(
  text, text, text, text, integer, integer) is
  'Servidor apenas: registra pendência de reconciliação da cobrança (063/074), idempotente por tipo e evento, derivando a barbearia da assinatura gravada.';

create or replace function public.billing_resolve_reconciliation_pending(
  p_kind text,
  p_asaas_subscription_id text
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_resolved integer;
begin
  if p_kind is null or p_kind not in (
      'value_missing', 'value_mismatch', 'charge_record_failed',
      'proration_provider_update_failed', 'proration_value_mismatch',
      'refund', 'chargeback', 'proration_refund', 'proration_chargeback',
      'provider_orphan')
    or p_asaas_subscription_id is null
    or p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    raise exception using errcode = 'P0001',
      message = 'BILLING_RECONCILIATION_INVALID';
  end if;

  update public.billing_reconciliation_pending as p
  set status = 'resolved',
      resolved_at = pg_catalog.clock_timestamp(),
      updated_at = pg_catalog.clock_timestamp()
  where p.kind = p_kind
    and (p.asaas_subscription_id = p_asaas_subscription_id
      or (p_kind = 'provider_orphan'
        and p.asaas_payment_id = p_asaas_subscription_id))
    and p.status = 'pending';
  get diagnostics v_resolved = row_count;
  return pg_catalog.jsonb_build_object('resolved', v_resolved);
end;
$$;

revoke all on function public.billing_resolve_reconciliation_pending(text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_resolve_reconciliation_pending(text, text)
  to service_role;

comment on function public.billing_resolve_reconciliation_pending(text, text) is
  'Servidor apenas: marca como resolvidas as pendências de reconciliação de um tipo para a assinatura, quando o reenvio conclui a operação (063/074).';

-- Marcação por barbearia indicada pelo servidor (tenant do perfil).
create or replace function public.billing_mark_provider_canceled_for_barbershop(
  p_barbershop_id uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_updated integer;
begin
  if p_barbershop_id is null then
    raise exception using errcode = 'P0001',
      message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;

  update public.tenant_subscriptions as s
  set provider_canceled_at = coalesce(
        s.provider_canceled_at, pg_catalog.clock_timestamp()),
      updated_at = pg_catalog.clock_timestamp()
  where s.barbershop_id = p_barbershop_id;
  get diagnostics v_updated = row_count;
  return pg_catalog.jsonb_build_object(
    'result', case when v_updated > 0 then 'marked' else 'no_subscription' end
  );
end;
$$;

revoke all on function public.billing_mark_provider_canceled_for_barbershop(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_mark_provider_canceled_for_barbershop(uuid)
  to service_role;

comment on function public.billing_mark_provider_canceled_for_barbershop(uuid) is
  'Servidor apenas: registra o encerramento confirmado da recorrência no provedor para a barbearia, sem deixar segunda recorrência cobrando ao reassinar ou desfazer o cancelamento (074).';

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
        'price_cents', pl.price_cents,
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
        'provider_canceled_at', s.provider_canceled_at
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
$$;

revoke all on function public.billing_owner_context(uuid)
  from public, anon, authenticated;
grant execute on function public.billing_owner_context(uuid) to service_role;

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
    -- Recorrência nova nasce sem confirmação de encerramento: a marca
    -- da antiga não pode valer para ela (074).
    provider_canceled_at = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.provider_canceled_at end,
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
    'current_period_ends_at', v_row.current_period_ends_at
  );
end;
$function$;

revoke all on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text)
  from public, anon, authenticated;
grant execute on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text) to service_role;

commit;
