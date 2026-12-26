-- 059: troca de plano proporcional/agendada e cancelamento no fim do
-- período pago ou do teste.
--
-- Upgrade (Essencial -> Equipe) em ciclo pago vigente: a diferença de
-- preço proporcional ao tempo restante do ciclo é cobrada em cobrança
-- avulsa do provedor e o plano maior só vale depois da confirmação do
-- pagamento dessa cobrança (webhook pela identificação da cobrança).
-- Até pagar, vale o plano atual e o teto de barbeiros dele. A renovação
-- seguinte já nasce no valor do plano maior.
--
-- Downgrade (Equipe -> Essencial): fica agendado para a renovação. O
-- plano atual, o teto de barbeiros dele e o acesso valem até o fim do
-- ciclo já pago; a renovação cobra o plano menor e nenhum crédito é
-- gerado pelo tempo restante. Agendar exige equipe dentro do teto do
-- plano menor, para a virada não deixar barbeiro ativo acima do limite.
--
-- Cancelamento: quem está em teste ou com período pago cancela e mantém
-- o acesso até o fim do teste/período; só depois entram a tolerância de
-- 3 dias e o bloqueio suave de escrita/agendamento (migração 058). Sem
-- período restante (aguardando pagamento, bloqueada ou pausada), o
-- cancelamento é imediato. O evento de assinatura excluída do provedor
-- não antecipa o fim de um cancelamento agendado. Parceira fundadora
-- continua fora de compra, troca e cancelamento por este caminho.
--
-- Nenhuma cobrança real é criada por esta migração; ela só prepara o
-- estado e as regras. O código publicado antes dela degrada com
-- segurança: trocar de plano ou cancelar responde indisponível sem
-- tocar no provedor, em vez de aplicar a regra antiga.

begin;

alter table public.tenant_subscriptions
  add column cancel_at_period_end boolean not null default false,
  add column cancellation_effective_at timestamptz,
  add column pending_plan_code text
    references public.commercial_plans (code)
    on update restrict on delete restrict,
  add column pending_plan_kind text,
  add column pending_plan_effective_at timestamptz,
  add column proration_amount_cents integer,
  add column proration_payment_id text,
  add column proration_invoice_url text,
  add column proration_applied_at timestamptz,
  add constraint tenant_subscriptions_cancellation_schedule_valid check (
    (cancel_at_period_end is false and cancellation_effective_at is null)
    or (cancel_at_period_end is true
      and cancellation_effective_at is not null
      and pg_catalog.isfinite(cancellation_effective_at))
  ),
  add constraint tenant_subscriptions_pending_plan_valid check (
    (pending_plan_code is null and pending_plan_kind is null
      and pending_plan_effective_at is null)
    or (pending_plan_code is not null
      and pending_plan_kind in ('upgrade_proration', 'downgrade_renewal')
      and pending_plan_effective_at is not null
      and pg_catalog.isfinite(pending_plan_effective_at))
  ),
  add constraint tenant_subscriptions_proration_valid check (
    (proration_amount_cents is null or proration_amount_cents > 0)
    and (proration_payment_id is null
      or proration_payment_id ~ '^[A-Za-z0-9_-]{1,128}$')
    and (proration_invoice_url is null
      or (pg_catalog.char_length(proration_invoice_url) <= 2048
        and proration_invoice_url ~ '^https://([A-Za-z0-9-]+\.)*asaas\.com/'))
    and (pending_plan_kind is distinct from 'upgrade_proration'
      or proration_amount_cents is not null)
  );

comment on column public.tenant_subscriptions.cancel_at_period_end is
  'Cancelamento agendado para o fim do teste ou do período pago (059). O status permanece trialing/active até a data efetiva; depois valem tolerância de 3 dias e bloqueio suave.';
comment on column public.tenant_subscriptions.pending_plan_code is
  'Troca de plano agendada (059): upgrade aguardando pagamento da diferença proporcional ou downgrade valendo na renovação. Até a virada vale o plano atual e o teto dele.';
comment on column public.tenant_subscriptions.proration_amount_cents is
  'Diferença proporcional do upgrade em centavos, calculada no banco pelo tempo restante do ciclo pago (059).';

-- Resultado novo do webhook: cobrança avulsa de diferença proporcional
-- com valor abaixo do calculado não libera o plano maior.
alter table public.billing_webhook_events
  drop constraint if exists billing_webhook_events_result_valid;
alter table public.billing_webhook_events
  add constraint billing_webhook_events_result_valid check (
    result in ('processed', 'processed_noop', 'pending_unknown_subscription',
      'ignored_unknown_subscription', 'ignored_tenant_mismatch',
      'ignored_event', 'ignored_canceled', 'ignored_stale_event',
      'ignored_value_mismatch')
  );

-- Plano efetivo para limite e leitura: downgrade agendado só vira o
-- plano menor na data da renovação; upgrade pendente não libera o plano
-- maior antes do pagamento da diferença.
create function private.effective_plan_code(
  p_plan_code text,
  p_pending_plan_code text,
  p_pending_plan_kind text,
  p_pending_plan_effective_at timestamptz,
  p_at timestamptz
)
returns text
language sql
stable
set search_path = pg_catalog
as $$
  select case
    when p_pending_plan_kind = 'downgrade_renewal'
      and p_pending_plan_code is not null
      and p_pending_plan_effective_at is not null
      and p_at >= p_pending_plan_effective_at
    then p_pending_plan_code
    else p_plan_code
  end;
$$;

revoke execute on function private.effective_plan_code(text, text, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;

comment on function private.effective_plan_code(text, text, text, timestamptz, timestamptz) is
  'Plano vigente no instante: downgrade agendado vale só da renovação em diante; upgrade pendente não vale antes do pagamento da diferença (059).';

-- Contexto do dono: mesmo leitor da 044, com plano efetivo, preço do
-- plano vigente e o estado de troca/cancelamento agendados. IDs do
-- provedor continuam só para o servidor.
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
        'proration_invoice_url', s.proration_invoice_url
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

-- Agenda a troca de plano e devolve o valor a cobrar, se houver. O
-- banco é a autoridade do cálculo proporcional: diferença de preço
-- multiplicada pelo tempo restante e dividida pela duração do ciclo
-- pago, arredondada ao centavo. Repetir o mesmo pedido devolve o
-- agendamento existente, sem gerar segunda cobrança.
create function public.billing_schedule_plan_change(
  p_barbershop_id uuid,
  p_plan_code text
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
  v_target record;
  v_active_barbers integer;
  v_kind text;
  v_amount integer;
  v_cycle_start timestamptz;
  v_cycle_seconds numeric;
  v_remaining_seconds numeric;
begin
  if p_barbershop_id is null or p_plan_code is null then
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
      'already_scheduled', true
    );
  end if;
  if v_sub.pending_plan_code is not null then
    raise exception using errcode = 'P0001', message = 'BILLING_PENDING_PLAN_CHANGE';
  end if;

  v_current_code := private.effective_plan_code(
    v_sub.plan_code, v_sub.pending_plan_code, v_sub.pending_plan_kind,
    v_sub.pending_plan_effective_at, v_now);
  select pl.price_cents into v_current_price
  from public.commercial_plans as pl
  where pl.code = v_current_code;
  select pl.code, pl.price_cents, pl.max_barbers into v_target
  from public.commercial_plans as pl
  where pl.code = p_plan_code
  for share;
  if not found or v_target.price_cents is null or v_target.price_cents <= 0
    or v_current_price is null or v_current_price <= 0 then
    raise exception using errcode = 'P0001', message = 'BILLING_PLAN_NOT_SELLABLE';
  end if;
  if v_target.code = v_current_code or v_target.price_cents = v_current_price then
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

  if v_target.price_cents > v_current_price then
    v_kind := 'upgrade_proration';
    v_cycle_start := coalesce(
      v_sub.current_period_started_at,
      v_sub.current_period_ends_at - interval '1 month');
    v_cycle_seconds := extract(epoch from (v_sub.current_period_ends_at - v_cycle_start));
    v_remaining_seconds := extract(epoch from (v_sub.current_period_ends_at - v_now));
    if v_cycle_seconds is null or v_cycle_seconds <= 0
      or v_remaining_seconds is null or v_remaining_seconds <= 0 then
      raise exception using errcode = 'P0001', message = 'BILLING_PLAN_CHANGE_NOT_ALLOWED';
    end if;
    v_amount := greatest(1, pg_catalog.round(
      (v_target.price_cents - v_current_price)::numeric
      * least(v_remaining_seconds, v_cycle_seconds) / v_cycle_seconds
    )::integer);
  else
    v_kind := 'downgrade_renewal';
    v_amount := null;
  end if;

  update public.tenant_subscriptions as s
  set plan_code = v_current_code,
      pending_plan_code = v_target.code,
      pending_plan_kind = v_kind,
      pending_plan_effective_at = s.current_period_ends_at,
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
    'already_scheduled', false
  );
end;
$$;

-- Liga a cobrança avulsa criada no provedor ao upgrade pendente. Sem
-- este registro o webhook não libera o plano maior.
create function public.billing_attach_proration_payment(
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
  returning s.* into v_sub;
  if not found then
    raise exception using errcode = 'P0001', message = 'BILLING_PENDING_PLAN_CHANGE';
  end if;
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

-- Desfaz a troca agendada (dono manteve o plano atual ou o provedor
-- recusou a mudança). Repetir sem pendência é inofensivo.
create function public.billing_clear_pending_plan_change(p_barbershop_id uuid)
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
  if not found then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_NOT_FOUND';
  end if;
  if v_sub.plan_code = 'founding_partner' then
    raise exception using errcode = 'P0001', message = 'BILLING_FOUNDING_PARTNER';
  end if;
  return pg_catalog.jsonb_build_object(
    'status', v_sub.status,
    'plan_code', v_sub.plan_code,
    'pending_plan_code', v_sub.pending_plan_code,
    'pending_plan_kind', v_sub.pending_plan_kind
  );
end;
$$;

-- Cancelamento do dono: agenda para o fim do teste/período pago quando
-- há período restante; sem período restante cancela na hora. O servidor
-- encerra a recorrência no provedor depois deste registro, para o
-- evento de exclusão nunca antecipar o fim do acesso já pago.
create function public.billing_schedule_cancellation(p_barbershop_id uuid)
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
$$;

-- Desfaz o cancelamento agendado quando ainda não há recorrência nova
-- no provedor (teste nascido no cadastro). Com provedor, o servidor
-- recria a recorrência e a gravação limpa o agendamento.
create function public.billing_unschedule_cancellation(p_barbershop_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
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
  if not v_sub.cancel_at_period_end
    or v_sub.cancellation_effective_at <= v_now then
    raise exception using errcode = 'P0001', message = 'BILLING_CANCELLATION_SCHEDULED';
  end if;
  update public.tenant_subscriptions as s
  set cancel_at_period_end = false,
      cancellation_effective_at = null,
      canceled_at = null,
      data_retention_until = null,
      grace_until = null,
      updated_at = v_now
  where s.barbershop_id = p_barbershop_id
  returning s.* into v_sub;
  return pg_catalog.jsonb_build_object(
    'status', v_sub.status,
    'plan_code', v_sub.plan_code,
    'cancel_at_period_end', v_sub.cancel_at_period_end,
    'cancellation_effective_at', v_sub.cancellation_effective_at
  );
end;
$$;

-- Preço esperado da próxima cobrança da assinatura: com downgrade
-- agendado, a cobrança da renovação (vencimento na data efetiva ou
-- depois) espera o preço do plano menor; cobrança do ciclo atual
-- continua esperando o preço cheio do plano vigente.
create function public.billing_subscription_expected_price(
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
    'plan_code', expected.code,
    'price_cents', expected.price_cents
  )
  into v_result
  from public.tenant_subscriptions as s
  join public.commercial_plans as expected
    on expected.code = case
      when s.pending_plan_kind = 'downgrade_renewal'
        and s.pending_plan_code is not null
        and p_due_date is not null
        and p_due_date >= s.pending_plan_effective_at::date
      then s.pending_plan_code
      else private.effective_plan_code(
        s.plan_code, s.pending_plan_code, s.pending_plan_kind,
        s.pending_plan_effective_at, pg_catalog.clock_timestamp())
    end
  where s.asaas_subscription_id = p_asaas_subscription_id;
  return v_result;
end;
$$;

-- Webhook da cobrança avulsa da diferença proporcional: identificado
-- pela cobrança gravada, idempotente por evento. Pagamento confirmado
-- no valor calculado libera o plano maior sem mexer no fim do ciclo;
-- abaixo do calculado não libera. Excluir a cobrança desfaz o upgrade
-- pendente; vencimento mantém a pendência para pagamento tardio.
create function public.billing_apply_proration_payment(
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
          'price_cents', v_plan_price,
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
      v_result := 'ignored_value_mismatch';
    else
      update public.tenant_subscriptions as s
      set plan_code = s.pending_plan_code,
          pending_plan_code = null,
          pending_plan_kind = null,
          pending_plan_effective_at = null,
          proration_amount_cents = null,
          proration_invoice_url = null,
          proration_applied_at = v_now,
          updated_at = v_now
      where s.barbershop_id = v_sub.barbershop_id
      returning s.* into v_sub;
      v_result := 'processed';
    end if;
  elsif p_event_type = 'PAYMENT_DELETED' then
    if v_sub.proration_applied_at is null
      and v_sub.pending_plan_kind = 'upgrade_proration' then
      update public.tenant_subscriptions as s
      set pending_plan_code = null,
          pending_plan_kind = null,
          pending_plan_effective_at = null,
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
    'price_cents', case when v_result in ('processed', 'processed_noop')
      and v_sub.proration_applied_at is not null
      then v_plan_price else null end,
    'payment_method', v_sub.payment_method,
    'asaas_subscription_id', case when v_result in ('processed', 'processed_noop')
      and v_sub.proration_applied_at is not null
      then v_sub.asaas_subscription_id else null end,
    'attempts', v_attempts
  );
end;
$$;

revoke all on function public.billing_schedule_plan_change(uuid, text)
  from public, anon, authenticated;
revoke all on function public.billing_attach_proration_payment(uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.billing_clear_pending_plan_change(uuid)
  from public, anon, authenticated;
revoke all on function public.billing_schedule_cancellation(uuid)
  from public, anon, authenticated;
revoke all on function public.billing_unschedule_cancellation(uuid)
  from public, anon, authenticated;
revoke all on function public.billing_subscription_expected_price(text, date)
  from public, anon, authenticated;
revoke all on function public.billing_apply_proration_payment(text, text, text, integer, date)
  from public, anon, authenticated;
grant execute on function public.billing_schedule_plan_change(uuid, text) to service_role;
grant execute on function public.billing_attach_proration_payment(uuid, text, text) to service_role;
grant execute on function public.billing_clear_pending_plan_change(uuid) to service_role;
grant execute on function public.billing_schedule_cancellation(uuid) to service_role;
grant execute on function public.billing_unschedule_cancellation(uuid) to service_role;
grant execute on function public.billing_subscription_expected_price(text, date) to service_role;
grant execute on function public.billing_apply_proration_payment(text, text, text, integer, date) to service_role;

comment on function public.billing_schedule_plan_change(uuid, text) is
  'Agenda troca de plano em ciclo pago vigente (059): upgrade cobra diferença proporcional ao tempo restante e só vale após pagamento; downgrade vale na renovação, sem crédito e sem perder o teto atual no ciclo pago.';
comment on function public.billing_schedule_cancellation(uuid) is
  'Cancela mantendo acesso até o fim do teste ou período pago, com tolerância de 3 dias depois; sem período restante cancela na hora (059).';
comment on function public.billing_apply_proration_payment(text, text, text, integer, date) is
  'Webhook da cobrança avulsa da diferença proporcional (059): confirmado no valor calculado libera o plano maior sem alterar o fim do ciclo; idempotente por evento.';


-- Reserva de assinatura: mesma função da 057, aceitando reassinar
-- depois que o cancelamento agendado já efetivou (059).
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
    -- Mesma elegibilidade do servidor: sem linha, cancelada, teste do
    -- cadastro ainda sem assinatura no provedor ou cancelamento agendado
    -- já efetivado (059) podem assinar. Cancelamento agendado ainda
    -- vigente não assina por cima: desfaz o cancelamento ou espera o fim.
    if v_sub.status <> 'canceled'
      and not (v_sub.status = 'trialing' and v_sub.asaas_subscription_id is null
        and not v_sub.cancel_at_period_end)
      and not (v_sub.cancel_at_period_end
        and v_sub.cancellation_effective_at <= v_now) then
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

revoke all on function public.billing_reserve_subscription(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.billing_reserve_subscription(uuid, text, text) to service_role;

-- Gravação da assinatura: mesma função da 057, preservando troca e
-- cancelamento agendados na mesma recorrência e limpando os dois numa
-- recorrência nova (059).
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

-- Webhook da assinatura: mesma função da 046, sem antecipar
-- cancelamento agendado, sem vencimento de renovação cancelada e com a
-- virada do downgrade na renovação (059).
create or replace function public.billing_apply_webhook_event(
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
  v_existing public.billing_webhook_events%rowtype;
  v_result text;
  v_inserted text;
  v_attempts integer := 1;
  v_due timestamptz;
  v_period_start timestamptz;
  v_external_shop uuid;
  v_event_shop uuid;
begin
  if p_event_id is null or p_event_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_event_type is null or p_event_type !~ '^[A-Z][A-Z0-9_]{0,63}$' then
    raise exception using errcode = 'P0001', message = 'BILLING_WEBHOOK_EVENT_INVALID';
  end if;

  -- Reserva o evento. Resultado final repetido = duplicado sem efeito;
  -- pendente (ou ignorado-desconhecido da versão antiga) reprocessa.
  insert into public.billing_webhook_events (
    event_id, event_type, asaas_subscription_id, result,
    due_date, external_reference, attempts, last_seen_at
  ) values (
    p_event_id, p_event_type,
    case when p_asaas_subscription_id ~ '^[A-Za-z0-9_-]{1,128}$'
      then p_asaas_subscription_id else null end,
    'pending_unknown_subscription',
    p_due_date,
    case when p_external_reference ~ '^[A-Za-z0-9_-]{1,128}$'
      then p_external_reference else null end,
    1, v_now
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
          e.external_reference)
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
      if v_sub.status = 'canceled' then
        v_result := 'ignored_canceled';
      else
        v_due := coalesce(p_due_date::timestamptz, v_now);
        if v_sub.status = 'active'
          and v_sub.current_period_ends_at is not null
          and v_sub.current_period_ends_at >= v_due + interval '20 days' then
          -- CONFIRMED e depois RECEIVED da mesma cobrança: período já cobre.
          v_result := 'processed_noop';
        elsif v_sub.status = 'past_due'
          and v_sub.grace_until is not null
          and v_sub.grace_until > v_due + interval '1 month' + interval '3 days' then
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
              current_period_ends_at = v_period_start + interval '1 month',
              grace_until = case when s.cancel_at_period_end
                then v_period_start + interval '1 month' + interval '3 days'
                else null end,
              -- Downgrade agendado vira o plano menor quando a renovação
              -- já chegou na data efetiva; pagamento antecipado da
              -- renovação não antecipa a perda do teto já pago (059).
              plan_code = case
                when s.pending_plan_kind = 'downgrade_renewal'
                  and s.pending_plan_code is not null
                  and v_now >= s.pending_plan_effective_at
                then s.pending_plan_code else s.plan_code end,
              pending_plan_code = case
                when (s.pending_plan_kind = 'downgrade_renewal'
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_plan_code end,
              pending_plan_kind = case
                when (s.pending_plan_kind = 'downgrade_renewal'
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_plan_kind end,
              pending_plan_effective_at = case
                when (s.pending_plan_kind = 'downgrade_renewal'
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
                then v_period_start + interval '1 month'
                else s.cancellation_effective_at end,
              canceled_at = case when s.cancel_at_period_end
                then s.canceled_at else null end,
              data_retention_until = case when s.cancel_at_period_end
                then v_period_start + interval '1 month' + interval '30 days'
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
$$;

revoke all on function public.billing_apply_webhook_event(text, text, text, text, date)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_apply_webhook_event(text, text, text, text, date) to service_role;

-- Teto de barbeiros pelo plano efetivo: downgrade agendado mantém o
-- teto atual até a renovação; upgrade pendente não libera teto maior
-- antes do pagamento (059).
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
  join public.commercial_plans as pl
    on pl.code = private.effective_plan_code(
      s.plan_code, s.pending_plan_code, s.pending_plan_kind,
      s.pending_plan_effective_at, pg_catalog.clock_timestamp())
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

-- Leitor do dono: plano efetivo e agendamentos de troca/cancelamento.
-- Colunas novas no retorno exigem recriar a função; o cliente publicado
-- antes lê os campos antigos e ignora os novos.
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
  proration_amount_cents integer, proration_invoice_url text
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
    private.effective_plan_code(
      s.plan_code, s.pending_plan_code, s.pending_plan_kind,
      s.pending_plan_effective_at, v_now),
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
    v_now,
    coalesce(s.cancel_at_period_end, false),
    s.cancellation_effective_at,
    s.pending_plan_code,
    s.pending_plan_kind,
    s.pending_plan_effective_at,
    s.proration_amount_cents,
    s.proration_invoice_url
  from (values (v_tenant_id)) as tenant(id)
  left join public.tenant_subscriptions as s on s.barbershop_id = tenant.id
  left join public.commercial_plans as pl
    on pl.code = private.effective_plan_code(
      s.plan_code, s.pending_plan_code, s.pending_plan_kind,
      s.pending_plan_effective_at, v_now);
end;
$function$;

revoke all on function public.get_tenant_subscription_state()
  from public, anon, authenticated, service_role;
grant execute on function public.get_tenant_subscription_state() to authenticated;

comment on function public.get_tenant_subscription_state() is
  'Dono ativo apenas; tenant derivado de auth.uid()/perfil. Plano efetivo com troca agendada, cancelamento no fim do período e diferença proporcional pendente (059); IDs do provedor não expostos.';

commit;
