-- Fase 2 da finalização comercial (cobrança Asaas — robustez do webhook).
--
-- Corrige os riscos 1 e 2 da auditoria da fase 1
-- (docs/auditoria-fase1-2026-12-18.md):
--   1. Evento que chega antes de a assinatura ser gravada era registrado como
--      "ignorado" e o reenvio virava duplicado para sempre: o pagante podia
--      ficar bloqueado até intervenção manual, sem alerta.
--   2. Eventos fora de ordem podiam regredir um estado mais novo (um
--      vencimento antigo rebaixando assinatura já paga) e excluir uma
--      cobrança (PAYMENT_DELETED) cancelava a assinatura inteira.
--
-- O que muda (sem tabela nova, sem segredo, sem payload bruto):
--   - billing_webhook_events ganha due_date/external_reference/attempts/
--     last_seen_at: metadados mínimos para reprocessar e auditar o pendente.
--   - Evento sem assinatura correspondente vira
--     'pending_unknown_subscription' (fila de pendentes), NÃO resultado
--     final: o reenvio do mesmo event_id reprocessa, e
--     billing_upsert_subscription reaplica os pendentes da assinatura assim
--     que ela é gravada (corrida webhook x gravação se resolve sozinha).
--     Linhas antigas 'ignored_unknown_subscription' também reprocessam no
--     reenvio.
--   - Guardas de ordem: vencimento com período já pago além do vencimento,
--     vencimento durante teste ainda vigente, pagamento antigo com
--     tolerância de ciclo mais novo e evento de assinatura antiga após
--     reassinar viram 'ignored_stale_event', sem tocar no estado atual.
--   - PAYMENT_DELETED não cancela mais a assinatura: excluir uma cobrança
--     não encerra a recorrência (só SUBSCRIPTION_DELETED/INACTIVATED e o
--     cancelamento do dono cancelam).
--
-- Compatibilidade: as assinaturas das RPCs não mudam; o endpoint atual
-- continua funcionando antes e depois desta migração. Aplicação remota é
-- manual e continua pendente até o Leandro aplicar no Supabase (ver
-- docs/billing-asaas.md). Cobrança real NÃO é ativada por esta migração.

alter table public.billing_webhook_events
  add column if not exists due_date date,
  add column if not exists external_reference text,
  add column if not exists attempts integer not null default 1,
  add column if not exists last_seen_at timestamptz not null default now();

alter table public.billing_webhook_events
  drop constraint if exists billing_webhook_events_result_valid;
alter table public.billing_webhook_events
  add constraint billing_webhook_events_result_valid check (
    result in ('processed', 'processed_noop', 'pending_unknown_subscription',
      'ignored_unknown_subscription', 'ignored_tenant_mismatch',
      'ignored_event', 'ignored_canceled', 'ignored_stale_event')
  ),
  add constraint billing_webhook_events_external_reference_valid check (
    external_reference is null
    or external_reference ~ '^[A-Za-z0-9_-]{1,128}$'
  ),
  add constraint billing_webhook_events_attempts_valid check (attempts >= 1);

-- Fila de pendentes: busca rápida por assinatura aguardando gravação.
create index if not exists billing_webhook_events_pending_idx
  on public.billing_webhook_events (asaas_subscription_id, processed_at)
  where result in ('pending_unknown_subscription', 'ignored_unknown_subscription');

comment on column public.billing_webhook_events.due_date is
  'Vencimento informado no evento (metadado mínimo p/ reprocessar pendente). Sem payload bruto.';
comment on column public.billing_webhook_events.attempts is
  'Quantas vezes o evento foi recebido (1 = primeira entrega). Pendente reprocessa a cada reenvio.';
comment on column public.billing_webhook_events.last_seen_at is
  'Última entrega recebida deste evento (alerta/reconciliação de pendentes).';

-- Webhook do Asaas (substitui a versão da 044, mesma assinatura):
-- idempotente por event_id para resultados finais; pendente reprocessa;
-- estado mais novo nunca regride por evento antigo/fora de ordem.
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
      v_event_shop := v_sub.barbershop_id;
      if v_sub.status = 'canceled' then
        v_result := 'ignored_canceled';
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
grant execute on function public.billing_apply_webhook_event(text, text, text, text, date)
  to service_role;

comment on function public.billing_apply_webhook_event(text, text, text, text, date) is
  'Webhook Asaas idempotente por event_id (fase 2): pendente sem assinatura reprocessa no reenvio/upsert; evento antigo não regride estado mais novo; PAYMENT_DELETED não cancela; pago=active+novo período; vencido=past_due+grace 3d; assinatura excluída=canceled+retenção 30d.';

-- Grava/atualiza a assinatura (substitui a versão da 044, mesma assinatura)
-- e, ao final, reaplica os eventos pendentes desta assinatura na ordem em
-- que chegaram: webhook que chegou antes da gravação não se perde.
create or replace function public.billing_upsert_subscription(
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
$$;

revoke all on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text)
  to service_role;

comment on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text) is
  'Grava assinatura criada/trocada no Asaas e reaplica eventos de webhook pendentes dela (fase 2), sem regredir estado mais novo.';

-- Verificação de ACL (mesmo padrão de 043/044): tabela de eventos fechada.
select role_name,
  not has_table_privilege(role_name, 'public.billing_webhook_events', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as table_access_denied
from unnest(array['anon', 'authenticated', 'service_role']) as roles(role_name);
