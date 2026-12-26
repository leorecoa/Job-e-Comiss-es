-- Reconciliação de cobrança visível, exclusão de conta sem cobrança
-- órfã e freio na conferência de senha da exclusão (063).
--
-- O que muda:
-- * Pendência de reconciliação registrada no banco
--   (billing_reconciliation_pending), em vez de só log: pagamento sem
--   valor ou abaixo do preço não ativa e gera pendência; falha ao
--   gravar no livro de cobranças gera pendência; falha ao atualizar
--   o valor da recorrência após o upgrade proporcional gera
--   pendência e o webhook responde 503 para o provedor reenviar;
--   estorno e chargeback geram pendência e voltam a assinatura a
--   inadimplente com tolerância de 3 dias. A contagem de pendências
--   entra no resumo do livro do Super Admin.
-- * Exclusão de conta: o endpoint cancela a recorrência (e a
--   cobrança avulsa da diferença proporcional pendente) no provedor
--   antes de apagar qualquer id; falha do provedor impede a
--   exclusão, sem sucesso falso. A função transacional bloqueia
--   qualquer recorrência viva (teste, aguardando pagamento,
--   inadimplente, ativa ou pausada) sem cancelamento confirmado no
--   provedor, e libera quem já cancelou com agendamento.
-- * Conferência de senha da exclusão com freio no banco: 5 senhas
--   incorretas em 15 minutos bloqueiam novas tentativas por 15
--   minutos, para sessão roubada não testar senhas sem limite.
--
-- Degradação segura antes da migração: o endpoint de exclusão
-- responde indisponível sem apagar nada nem tocar no provedor, e o
-- webhook mantém as transições atuais respondendo 503 quando não
-- consegue registrar a pendência de uma falha. Nenhuma cobrança
-- real é criada ou ativada por esta migração.

begin;

alter table public.tenant_subscriptions
  add column provider_canceled_at timestamptz;

comment on column public.tenant_subscriptions.provider_canceled_at is
  'Momento em que o servidor confirmou o cancelamento da recorrência no provedor para excluir a conta sem deixar cobrança órfã (063). Nulo enquanto a recorrência pode estar viva.';

create table public.billing_reconciliation_pending (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  kind text not null check (kind in (
    'value_missing', 'value_mismatch', 'charge_record_failed',
    'proration_provider_update_failed', 'proration_value_mismatch',
    'refund', 'chargeback', 'proration_refund', 'proration_chargeback'
  )),
  event_id text check (event_id is null
    or event_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  asaas_payment_id text check (asaas_payment_id is null
    or asaas_payment_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  asaas_subscription_id text check (asaas_subscription_id is null
    or asaas_subscription_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  barbershop_id uuid references public.barbershops (id) on delete set null,
  expected_cents integer check (expected_cents is null or expected_cents >= 0),
  received_cents integer check (received_cents is null or received_cents >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'resolved')),
  attempts integer not null default 1 check (attempts >= 1),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  resolved_at timestamptz,
  constraint billing_reconciliation_pending_resolved_valid check (
    (status = 'pending' and resolved_at is null)
    or (status = 'resolved' and resolved_at is not null)
  )
);

create unique index billing_reconciliation_pending_event_idx
  on public.billing_reconciliation_pending (kind, event_id)
  where event_id is not null;
create index billing_reconciliation_pending_status_idx
  on public.billing_reconciliation_pending (status, created_at desc);
create index billing_reconciliation_pending_shop_idx
  on public.billing_reconciliation_pending (barbershop_id, status);

alter table public.billing_reconciliation_pending enable row level security;
revoke all on table public.billing_reconciliation_pending
  from public, anon, authenticated, service_role;

comment on table public.billing_reconciliation_pending is
  'Pendências de reconciliação da cobrança (063): divergência de valor, falha no livro, falha ao atualizar a recorrência do upgrade, estorno e chargeback. Escrita só do servidor; leitura do cliente negada; contagem no resumo do Super Admin.';

create table public.account_deletion_password_attempts (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null,
  attempted_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index account_deletion_password_attempts_user_idx
  on public.account_deletion_password_attempts (user_id, attempted_at desc);

alter table public.account_deletion_password_attempts
  enable row level security;
revoke all on table public.account_deletion_password_attempts
  from public, anon, authenticated, service_role;

comment on table public.account_deletion_password_attempts is
  'Freio da conferência de senha da exclusão de conta (063): só o id do usuário e o instante da senha incorreta, sem senha nem dado pessoal. Escrita e leitura só do servidor via RPC.';

-- Insere ou atualiza a pendência do evento, sem duplicar no reenvio
-- do provedor: repetir o mesmo evento soma tentativa e reabre a
-- pendência se ela tinha sido resolvida e o problema voltou.
create or replace function private.billing_insert_reconciliation_pending(
  p_kind text,
  p_event_id text,
  p_asaas_payment_id text,
  p_asaas_subscription_id text,
  p_barbershop_id uuid,
  p_expected_cents integer,
  p_received_cents integer
)
returns void
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_shop uuid := p_barbershop_id;
begin
  if v_shop is null and p_asaas_subscription_id is not null then
    select s.barbershop_id into v_shop
    from public.tenant_subscriptions as s
    where s.asaas_subscription_id = p_asaas_subscription_id;
  end if;

  insert into public.billing_reconciliation_pending (
    kind, event_id, asaas_payment_id, asaas_subscription_id,
    barbershop_id, expected_cents, received_cents
  ) values (
    p_kind, p_event_id, p_asaas_payment_id, p_asaas_subscription_id,
    v_shop, p_expected_cents, p_received_cents
  )
  on conflict (kind, event_id) where event_id is not null
  do update set
    asaas_payment_id = coalesce(
      excluded.asaas_payment_id,
      public.billing_reconciliation_pending.asaas_payment_id),
    asaas_subscription_id = coalesce(
      excluded.asaas_subscription_id,
      public.billing_reconciliation_pending.asaas_subscription_id),
    barbershop_id = coalesce(
      excluded.barbershop_id,
      public.billing_reconciliation_pending.barbershop_id),
    expected_cents = coalesce(
      excluded.expected_cents,
      public.billing_reconciliation_pending.expected_cents),
    received_cents = coalesce(
      excluded.received_cents,
      public.billing_reconciliation_pending.received_cents),
    status = 'pending',
    resolved_at = null,
    attempts = public.billing_reconciliation_pending.attempts + 1,
    updated_at = pg_catalog.clock_timestamp();
end;
$$;

revoke all on function private.billing_insert_reconciliation_pending(
  text, text, text, text, uuid, integer, integer)
  from public, anon, authenticated, service_role;

-- Registro de pendência pelo webhook autenticado (servidor apenas).
-- O tenant é derivado da assinatura gravada, nunca do corpo.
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
      'refund', 'chargeback', 'proration_refund', 'proration_chargeback')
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
  'Servidor apenas: registra pendência de reconciliação da cobrança (063), idempotente por tipo e evento, derivando a barbearia da assinatura gravada.';

-- Resolve as pendências de um tipo para a assinatura quando o
-- reenvio do provedor conclui o que tinha falhado (ex.: atualizar o
-- valor da recorrência após o upgrade proporcional).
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
      'refund', 'chargeback', 'proration_refund', 'proration_chargeback')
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
    and p.asaas_subscription_id = p_asaas_subscription_id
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
  'Servidor apenas: marca como resolvidas as pendências de reconciliação de um tipo para a assinatura, quando o reenvio conclui a operação (063).';

-- Resumo do livro com a contagem de pendências de reconciliação
-- (mesma função da 054, acrescida da contagem da 063).
create or replace function public.billing_charges_summary(p_user_id uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_result jsonb;
  v_pending integer;
begin
  if p_user_id is null or not exists (
    select 1 from public.platform_admins as a where a.user_id = p_user_id
  ) then
    return null;
  end if;

  select pg_catalog.count(*)::integer into v_pending
  from public.billing_reconciliation_pending
  where status = 'pending';

  select pg_catalog.jsonb_build_object(
    'charges_count', pg_catalog.count(*)::integer,
    'received_gross_cents', coalesce(pg_catalog.sum(gross_cents)
      filter (where status = 'received'), 0)::integer,
    'received_net_cents', coalesce(pg_catalog.sum(net_cents)
      filter (where status = 'received'), 0)::integer,
    'received_without_net_count', pg_catalog.count(*)
      filter (where status = 'received' and net_cents is null)::integer,
    'confirmed_gross_cents', coalesce(pg_catalog.sum(gross_cents)
      filter (where status = 'confirmed'), 0)::integer,
    'pending_gross_cents', coalesce(pg_catalog.sum(gross_cents)
      filter (where status = 'pending'), 0)::integer,
    'overdue_gross_cents', coalesce(pg_catalog.sum(gross_cents)
      filter (where status = 'overdue'), 0)::integer,
    'fees_cents', coalesce(pg_catalog.sum(fee_cents)
      filter (where status in ('confirmed', 'received')), 0)::integer,
    'refunded_cents', coalesce(pg_catalog.sum(refunded_cents)
      filter (where status = 'refunded'), 0)::integer,
    'chargeback_gross_cents', coalesce(pg_catalog.sum(gross_cents)
      filter (where status = 'chargeback'), 0)::integer,
    'reconciliation_pending_count', v_pending
  ) into v_result
  from public.billing_charges;

  return v_result;
end;
$$;

revoke all on function public.billing_charges_summary(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_charges_summary(uuid) to service_role;

-- Freio da conferência de senha da exclusão: 5 senhas incorretas em
-- 15 minutos bloqueiam novas conferências até a janela passar.
create or replace function public.account_deletion_password_gate(
  p_user_id uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_failures integer;
  v_oldest timestamptz;
begin
  if p_user_id is null then
    raise exception using errcode = 'P0001',
      message = 'ACCOUNT_DELETION_INVALID';
  end if;

  delete from public.account_deletion_password_attempts
  where attempted_at < pg_catalog.clock_timestamp() - interval '1 day';

  select pg_catalog.count(*)::integer, pg_catalog.min(attempted_at)
    into v_failures, v_oldest
  from public.account_deletion_password_attempts
  where user_id = p_user_id
    and attempted_at > pg_catalog.clock_timestamp() - interval '15 minutes';

  return pg_catalog.jsonb_build_object(
    'allowed', v_failures < 5,
    'failures', v_failures,
    'retry_after_seconds', case when v_failures >= 5
      then greatest(1, pg_catalog.ceil(
        extract(epoch from (
          v_oldest + interval '15 minutes'
          - pg_catalog.clock_timestamp())))::integer)
      else 0 end
  );
end;
$$;

revoke all on function public.account_deletion_password_gate(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.account_deletion_password_gate(uuid)
  to service_role;

create or replace function public.account_deletion_password_failed(
  p_user_id uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
begin
  if p_user_id is null then
    raise exception using errcode = 'P0001',
      message = 'ACCOUNT_DELETION_INVALID';
  end if;
  insert into public.account_deletion_password_attempts (user_id)
  values (p_user_id);
  return pg_catalog.jsonb_build_object('result', 'recorded');
end;
$$;

revoke all on function public.account_deletion_password_failed(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.account_deletion_password_failed(uuid)
  to service_role;

create or replace function public.account_deletion_password_succeeded(
  p_user_id uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
begin
  if p_user_id is null then
    raise exception using errcode = 'P0001',
      message = 'ACCOUNT_DELETION_INVALID';
  end if;
  delete from public.account_deletion_password_attempts
  where user_id = p_user_id;
  return pg_catalog.jsonb_build_object('result', 'cleared');
end;
$$;

revoke all on function public.account_deletion_password_succeeded(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.account_deletion_password_succeeded(uuid)
  to service_role;

-- Contexto da exclusão para o proprietário: ids do provedor que o
-- endpoint precisa cancelar antes de apagar qualquer dado. Deriva
-- do perfil do usuário autenticado; nenhum tenant vem do corpo.
create or replace function public.billing_account_deletion_context(
  p_user_id uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_sub public.tenant_subscriptions%rowtype;
begin
  if p_user_id is null then
    raise exception using errcode = 'P0001',
      message = 'ACCOUNT_DELETION_INVALID';
  end if;

  select p.* into v_profile
  from public.profiles as p
  where p.id = p_user_id;
  if not found or v_profile.role <> 'owner'
    or v_profile.barbershop_id is null then
    return pg_catalog.jsonb_build_object(
      'role', case when found then v_profile.role else null end,
      'asaas_subscription_id', null,
      'proration_payment_id', null,
      'cancel_at_period_end', false,
      'provider_canceled', false
    );
  end if;

  select s.* into v_sub
  from public.tenant_subscriptions as s
  where s.barbershop_id = v_profile.barbershop_id;
  if not found then
    return pg_catalog.jsonb_build_object(
      'role', 'owner',
      'asaas_subscription_id', null,
      'proration_payment_id', null,
      'cancel_at_period_end', false,
      'provider_canceled', false
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'role', 'owner',
    'status', v_sub.status,
    'asaas_subscription_id', v_sub.asaas_subscription_id,
    'proration_payment_id', case
      when v_sub.proration_applied_at is null
        then v_sub.proration_payment_id else null end,
    'cancel_at_period_end', v_sub.cancel_at_period_end,
    'provider_canceled', v_sub.provider_canceled_at is not null
  );
end;
$$;

revoke all on function public.billing_account_deletion_context(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_account_deletion_context(uuid)
  to service_role;

comment on function public.billing_account_deletion_context(uuid) is
  'Servidor apenas: ids do provedor da assinatura do proprietário para cancelar a recorrência antes da exclusão da conta (063).';

-- Marca o cancelamento no provedor como confirmado, só para a
-- barbearia do próprio proprietário autenticado.
create or replace function public.billing_mark_provider_canceled(
  p_user_id uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_shop uuid;
begin
  if p_user_id is null then
    raise exception using errcode = 'P0001',
      message = 'ACCOUNT_DELETION_INVALID';
  end if;

  select p.barbershop_id into v_shop
  from public.profiles as p
  where p.id = p_user_id and p.role = 'owner';
  if v_shop is null then
    return pg_catalog.jsonb_build_object('result', 'no_shop');
  end if;

  update public.tenant_subscriptions as s
  set provider_canceled_at = coalesce(
        s.provider_canceled_at, pg_catalog.clock_timestamp()),
      updated_at = pg_catalog.clock_timestamp()
  where s.barbershop_id = v_shop;
  return pg_catalog.jsonb_build_object('result', 'marked');
end;
$$;

revoke all on function public.billing_mark_provider_canceled(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_mark_provider_canceled(uuid)
  to service_role;

comment on function public.billing_mark_provider_canceled(uuid) is
  'Servidor apenas: registra o cancelamento confirmado no provedor para a exclusão da conta não deixar cobrança órfã (063).';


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
        p_event_id, null, p_asaas_subscription_id,
        v_sub.barbershop_id, null, null);
      if v_sub.status = 'canceled' then
        v_result := 'processed_noop';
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
        p_event_id, null, p_asaas_subscription_id,
        v_sub.barbershop_id, null, null);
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

create or replace function public.delete_own_account_data(p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_shop uuid;
  v_storage_prefix text;
begin
  if p_user_id is null then
    raise exception using errcode = 'P0001', message = 'ACCOUNT_DELETION_INVALID';
  end if;

  select p.* into v_profile
  from public.profiles as p
  where p.id = p_user_id
  for update;

  if not found then
    -- Conta de autenticação sem perfil (cadastro incompleto): nada a
    -- apagar no banco; o endpoint segue para excluir o Auth.
    return pg_catalog.jsonb_build_object('result', 'no_profile');
  end if;

  v_shop := v_profile.barbershop_id;

  if v_profile.role = 'owner' and v_shop is not null then
    perform 1 from public.barbershops as b where b.id = v_shop for update;
    if not found then
      v_shop := null;
    end if;
  end if;

  if v_profile.role = 'owner' and v_shop is not null then
    -- Recorrência viva no provedor bloqueia em qualquer estado
    -- (teste, aguardando pagamento, inadimplente, ativa, pausada),
    -- salvo cancelamento já confirmado no provedor pelo endpoint
    -- (provider_canceled_at) ou cancelamento agendado, cuja
    -- recorrência já foi encerrada no agendamento (063). Sem isso,
    -- apagar os ids do provedor deixaria cobrança órfã cobrando.
    if exists (
      select 1 from public.tenant_subscriptions as s
      where s.barbershop_id = v_shop
        and s.asaas_subscription_id is not null
        and s.status <> 'canceled'
        and s.provider_canceled_at is null
        and s.cancel_at_period_end is false
    ) then
      raise exception using errcode = 'P0001',
        message = 'ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE';
    end if;

    if exists (
      select 1 from public.profiles as p
      where p.barbershop_id = v_shop
        and p.role = 'owner'
        and p.id <> p_user_id
    ) then
      raise exception using errcode = 'P0001',
        message = 'ACCOUNT_DELETION_OTHER_OWNER';
    end if;

    v_storage_prefix := v_shop::text;

    -- Agendamentos futuros não têm valor financeiro a reter.
    delete from public.appointments as a
    where a.barbershop_id = v_shop
      and a.start_at > pg_catalog.now()
      and a.status in ('scheduled', 'confirmed');

    -- Atendimentos restantes: cliente anonimizado, valor e comissão
    -- retidos sem identificação.
    update public.appointments as a
    set client_name = 'Cliente excluído',
        client_phone = '0000000000',
        barber_name = 'Profissional excluído',
        notes = null,
        updated_at = pg_catalog.now()
    where a.barbershop_id = v_shop;

    delete from public.message_dispatches where barbershop_id = v_shop;
    delete from public.message_opt_outs where barbershop_id = v_shop;
    delete from public.team_invitations where barbershop_id = v_shop;
    delete from public.platform_support_notes where barbershop_id = v_shop;
    delete from public.financial_audit_log where barbershop_id = v_shop;
    delete from public.barber_working_hours where barbershop_id = v_shop;
    delete from public.barber_time_off where barbershop_id = v_shop;

    -- Fechamentos: mantém só o total agregado, sem nomes nem históricos.
    update public.financial_month_closings as c
    set totals = pg_catalog.jsonb_build_object('totals', c.totals -> 'totals'),
        closed_by = null,
        reopened_by = null
    where c.barbershop_id = v_shop;

    update public.barber_advances as v
    set barber_name = 'Profissional excluído',
        description = 'Adiantamento',
        reversal_reason = null
    where v.barbershop_id = v_shop;

    update public.commission_payments as v
    set barber_name = 'Profissional excluído',
        note = null,
        reversal_reason = null
    where v.barbershop_id = v_shop;

    update public.barbers as b
    set name = 'Profissional excluído',
        active = false,
        photo_path = null,
        updated_at = pg_catalog.now()
    where b.barbershop_id = v_shop;

    -- Assinatura encerrada e desvinculada do provedor; o livro de
    -- cobranças retém valores e datas sem identificar a barbearia.
    update public.tenant_subscriptions as s
    set status = 'canceled',
        canceled_at = coalesce(s.canceled_at, pg_catalog.now()),
        asaas_customer_id = null,
        asaas_subscription_id = null,
        payment_method = null,
        cancel_at_period_end = false,
        cancellation_effective_at = null,
        pending_plan_code = null,
        pending_plan_kind = null,
        pending_plan_effective_at = null,
        proration_amount_cents = null,
        proration_payment_id = null,
        proration_invoice_url = null,
        provider_canceled_at = null,
        updated_at = pg_catalog.now()
    where s.barbershop_id = v_shop;

    -- Contas dos profissionais não são apagadas: só perdem o vínculo.
    update public.profiles as p
    set barber_id = null,
        barbershop_id = null,
        active = false,
        updated_at = pg_catalog.now()
    where p.barbershop_id = v_shop
      and p.id <> p_user_id;

    update public.barbershops as b
    set name = 'Barbearia excluída',
        slug = 'excluida-' || pg_catalog.replace(b.id::text, '-', ''),
        phone = null,
        address = null,
        logo_url = null,
        cover_image_url = null,
        description = null,
        instagram_url = null,
        whatsapp = null,
        business_hours = null,
        active = false,
        updated_at = pg_catalog.now()
    where b.id = v_shop;
  elsif v_profile.role = 'barber' and v_profile.barber_id is not null
        and v_shop is not null then
    v_storage_prefix := v_shop::text || '/barbers/' || v_profile.barber_id::text;

    delete from public.barber_working_hours
    where barber_id = v_profile.barber_id and barbershop_id = v_shop;
    delete from public.barber_time_off
    where barber_id = v_profile.barber_id and barbershop_id = v_shop;

    update public.appointments as a
    set barber_name = 'Profissional excluído',
        updated_at = pg_catalog.now()
    where a.barber_id = v_profile.barber_id
      and a.barbershop_id = v_shop;

    update public.barber_advances as v
    set barber_name = 'Profissional excluído',
        description = 'Adiantamento',
        reversal_reason = null
    where v.barber_id = v_profile.barber_id
      and v.barbershop_id = v_shop;

    update public.commission_payments as v
    set barber_name = 'Profissional excluído',
        note = null,
        reversal_reason = null
    where v.barber_id = v_profile.barber_id
      and v.barbershop_id = v_shop;

    update public.barbers as b
    set name = 'Profissional excluído',
        active = false,
        photo_path = null,
        updated_at = pg_catalog.now()
    where b.id = v_profile.barber_id
      and b.barbershop_id = v_shop;
  end if;

  -- Convites e trilhas ligados à pessoa, em qualquer papel.
  delete from public.team_invitations
  where created_by = p_user_id or accepted_by = p_user_id;

  update public.platform_support_notes
  set author_email = null
  where author_user_id = p_user_id;

  update public.platform_admin_audit_log
  set admin_email = null,
      metadata = '{}'::jsonb
  where admin_user_id = p_user_id;

  update public.profiles as p
  set display_name = null,
      active = false,
      updated_at = pg_catalog.now()
  where p.id = p_user_id;

  return pg_catalog.jsonb_build_object(
    'result', 'deleted',
    'role', v_profile.role,
    'storage_prefix', v_storage_prefix
  );
end;
$$;


revoke all on function public.billing_apply_proration_payment(text, text, text, integer, date)
  from public, anon, authenticated;
grant execute on function public.billing_apply_proration_payment(text, text, text, integer, date)
  to service_role;

revoke all on function public.billing_apply_webhook_event(text, text, text, text, date)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_apply_webhook_event(text, text, text, text, date)
  to service_role;

revoke all on function public.delete_own_account_data(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_own_account_data(uuid)
  to service_role;

comment on function public.billing_apply_proration_payment(text, text, text, integer, date) is
  'Webhook da cobrança avulsa da diferença proporcional (059/063): confirmado no valor calculado libera o plano maior; valor divergente, estorno e chargeback geram pendência de reconciliação registrada.';
comment on function public.billing_apply_webhook_event(text, text, text, text, date) is
  'Webhook da assinatura (046/059/063): transições idempotentes por evento; estorno e chargeback voltam a assinatura a inadimplente com tolerância e geram pendência de reconciliação.';
comment on function public.delete_own_account_data(uuid) is
  'Servidor apenas: apaga ou anonimiza os dados da própria conta (055/063), bloqueando recorrência viva sem cancelamento confirmado no provedor e liberando cancelamento já agendado.';

-- Verificação de ACL: tabelas novas fechadas para o cliente.
select role_name,
  not has_table_privilege(role_name, 'public.billing_reconciliation_pending', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as reconciliation_table_denied,
  not has_table_privilege(role_name, 'public.account_deletion_password_attempts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as attempts_table_denied
from unnest(array['anon', 'authenticated']) as roles(role_name);

commit;
