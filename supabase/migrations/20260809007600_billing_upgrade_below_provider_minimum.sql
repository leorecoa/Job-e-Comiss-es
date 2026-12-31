-- Upgrade com diferença abaixo do mínimo do provedor (076).
--
-- A diferença proporcional do upgrade perto do fim do ciclo pode ficar
-- abaixo de R$ 5,00, mínimo de cobrança do provedor, e a cobrança
-- avulsa era recusada sem o cliente conseguir subir de plano. Regra:
-- diferença menor que 500 centavos não gera cobrança avulsa; o upgrade
-- fica agendado para a renovação (pending_plan_kind
-- 'upgrade_renewal'), o plano atual vale até o fim do ciclo já pago e
-- o plano novo, com o preço gravado no agendamento, vale do próximo
-- ciclo, com a renovação cobrada pelo valor dele. Diferença de
-- R$ 5,00 ou mais segue o fluxo proporcional vigente, sem mudança.
-- Repetir o pedido mantém o agendamento e escolher o plano atual
-- desfaz, restaurando o valor da renovação, como no downgrade.
-- Parceira fundadora segue sem cobrança e nenhum cadastro é apagado.
--
-- Antes desta migração, o código publicado reconhece o novo tipo e,
-- se o banco ainda devolver diferença proporcional abaixo do mínimo,
-- responde indisponível sem cobrar no provedor e sem sucesso falso.
-- Depois dela, o agendamento já nasce para a renovação nesse caso.

begin;

alter table public.tenant_subscriptions
  drop constraint tenant_subscriptions_pending_plan_valid;
alter table public.tenant_subscriptions
  add constraint tenant_subscriptions_pending_plan_valid check (
    (pending_plan_code is null and pending_plan_kind is null
      and pending_plan_effective_at is null)
    or (pending_plan_code is not null
      and pending_plan_kind in (
        'upgrade_proration', 'upgrade_renewal', 'downgrade_renewal')
      and pending_plan_effective_at is not null
      and pg_catalog.isfinite(pending_plan_effective_at))
  );

comment on column public.tenant_subscriptions.pending_plan_code is
  'Troca de plano agendada (059/076): upgrade aguardando pagamento da diferença proporcional, upgrade com diferença abaixo do mínimo do provedor valendo na renovação ou downgrade valendo na renovação. Até a virada vale o plano atual e o teto dele.';

-- Plano efetivo: troca de renovação vale da data efetiva em diante.
create or replace function private.effective_plan_code(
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
    when p_pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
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
  'Plano vigente no instante: troca agendada para a renovação (downgrade ou upgrade abaixo do mínimo do provedor) vale só da renovação em diante; upgrade proporcional não vale antes do pagamento da diferença (059/076).';


-- Preço vigente pelo retrato, incluindo a troca de renovação.
create or replace function private.billing_contracted_price_cents(
  p_sub public.tenant_subscriptions,
  p_at timestamptz
)
returns integer
language sql
stable
set search_path = pg_catalog
as $$
  select case
    when p_sub.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
      and p_sub.pending_plan_code is not null
      and p_sub.pending_plan_effective_at is not null
      and p_at >= p_sub.pending_plan_effective_at
    then coalesce(
      p_sub.pending_plan_price_cents,
      (select pl.price_cents
       from public.commercial_plans as pl
       where pl.code = p_sub.pending_plan_code))
    else coalesce(
      p_sub.contracted_price_cents,
      (select pl.price_cents
       from public.commercial_plans as pl
       where pl.code = private.effective_plan_code(
         p_sub.plan_code, p_sub.pending_plan_code,
         p_sub.pending_plan_kind, p_sub.pending_plan_effective_at,
         p_at)))
  end;
$$;

revoke execute on function private.billing_contracted_price_cents(
  public.tenant_subscriptions, timestamptz)
  from public, anon, authenticated, service_role;

comment on function private.billing_contracted_price_cents(
  public.tenant_subscriptions, timestamptz) is
  'Preço mensal vigente da assinatura pelo retrato contratado (075); sem retrato, preço do plano. Troca de renovação efetiva vale pelo retrato pendente (076).';


-- Troca de plano: diferença abaixo do mínimo agenda para a renovação.
create or replace function public.billing_schedule_plan_change(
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
      'contracted_price_cents', v_sub.contracted_price_cents,
      'pending_plan_price_cents', v_sub.pending_plan_price_cents,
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
      pending_plan_price_cents = v_target.price_cents,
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
    'already_scheduled', false
  );
end;
$$;


revoke all on function public.billing_schedule_plan_change(uuid, text)
  from public, anon, authenticated;
grant execute on function public.billing_schedule_plan_change(uuid, text)
  to service_role;


-- Preço esperado da renovação pelo retrato pendente.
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
    end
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
$$;

revoke all on function public.billing_subscription_expected_price(text, date)
  from public, anon, authenticated;
grant execute on function public.billing_subscription_expected_price(text, date)
  to service_role;

comment on function public.billing_subscription_expected_price(text, date) is
  'Servidor apenas: preço esperado da cobrança pelo retrato contratado (075); troca agendada para a renovação espera o retrato pendente pelo vencimento (076).';


-- Webhook: renovação promove a troca agendada e o retrato pendente.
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
              pending_plan_price_cents = case
                when (s.pending_plan_kind in ('downgrade_renewal', 'upgrade_renewal')
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_plan_price_cents end,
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
$$;

revoke all on function public.billing_apply_webhook_event(
  text, text, text, text, date, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_apply_webhook_event(
  text, text, text, text, date, text, integer)
  to service_role;

comment on function public.billing_apply_webhook_event(
  text, text, text, text, date, text, integer) is
  'Webhook da assinatura (046/059/063/073/075/076): transições idempotentes por evento, conferência de valor pelo preço contratado (troca de renovação pelo retrato pendente), estorno de ciclo antigo só com pendência e estorno do ciclo vigente voltando a inadimplente com tolerância.';


commit;
