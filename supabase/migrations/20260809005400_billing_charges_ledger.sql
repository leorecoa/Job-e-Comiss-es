-- Livro de cobranças da assinatura e reconciliação com o provedor.
--
-- Cada cobrança do Asaas vira uma linha em billing_charges, alimentada
-- pelos eventos de webhook já autenticados e pela leitura do histórico
-- na API do provedor (reconciliação). Valores vêm somente do provedor:
-- bruto (value), líquido (netValue, quando informado) e taxa derivada
-- (bruto - líquido) apenas quando os dois existem. Nada é inventado:
-- sem líquido informado, taxa e líquido ficam nulos.
--
-- Segurança: escrita somente pelo servidor (service_role) via RPC que
-- deriva a barbearia da assinatura gravada; o corpo do webhook nunca
-- escolhe o tenant. Leitura direta do cliente é negada; o resumo para
-- o painel administrativo exige Super Admin. Cobrança real NÃO é
-- ativada por esta migração.

create table public.billing_charges (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  asaas_payment_id text not null unique
    check (asaas_payment_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  asaas_subscription_id text
    check (asaas_subscription_id is null
      or asaas_subscription_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  provider_status text not null
    check (provider_status ~ '^[A-Z][A-Z0-9_]{0,39}$'),
  status text not null check (status in (
    'pending', 'confirmed', 'received', 'overdue',
    'refunded', 'chargeback', 'deleted', 'other'
  )),
  gross_cents integer not null check (gross_cents >= 0),
  net_cents integer check (net_cents is null or net_cents >= 0),
  fee_cents integer check (fee_cents is null or fee_cents >= 0),
  refunded_cents integer check (refunded_cents is null or refunded_cents >= 0),
  due_date date,
  paid_date date,
  billing_type text check (billing_type is null
    or billing_type in ('PIX', 'CREDIT_CARD', 'BOLETO', 'UNDEFINED')),
  source text not null check (source in ('webhook', 'reconciliation')),
  last_event_id text check (last_event_id is null
    or last_event_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  constraint billing_charges_net_not_above_gross
    check (net_cents is null or net_cents <= gross_cents),
  constraint billing_charges_fee_consistent
    check (fee_cents is null or net_cents is null
      or fee_cents = gross_cents - net_cents)
);

create index billing_charges_shop_due_idx
  on public.billing_charges (barbershop_id, due_date desc);
create index billing_charges_status_idx
  on public.billing_charges (status, due_date desc);

alter table public.billing_charges enable row level security;
revoke all on table public.billing_charges
  from public, anon, authenticated, service_role;

comment on table public.billing_charges is
  'Livro de cobranças da assinatura: uma linha por cobrança do provedor, com bruto, líquido e taxa somente quando informados pelo provedor. Escrita só do servidor via billing_record_charge; leitura do cliente negada.';

-- Ordem de avanço do estado: evento antigo/fora de ordem nunca regride
-- uma cobrança já recebida, estornada ou excluída.
create or replace function private.billing_charge_status_rank(p_status text)
returns integer
language sql immutable
set search_path = pg_catalog
as $$
  select case p_status
    when 'pending' then 10
    when 'overdue' then 20
    when 'confirmed' then 30
    when 'received' then 40
    when 'chargeback' then 50
    when 'refunded' then 60
    when 'deleted' then 60
    else 0
  end;
$$;

revoke all on function private.billing_charge_status_rank(text)
  from public, anon, authenticated, service_role;

-- Registra/atualiza uma cobrança a partir do webhook ou da reconciliação.
-- Idempotente por cobrança e por evento: repetir o mesmo evento não muda
-- nada; evento fora de ordem não regride o estado; estorno após o
-- recebimento é aceito e preserva os valores originais.
create or replace function public.billing_record_charge(
  p_event_id text,
  p_asaas_payment_id text,
  p_asaas_subscription_id text,
  p_external_reference text,
  p_provider_status text,
  p_gross_cents integer,
  p_net_cents integer,
  p_due_date date,
  p_paid_date date,
  p_billing_type text,
  p_source text
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_shop uuid;
  v_status text;
  v_existing public.billing_charges%rowtype;
  v_fee integer;
begin
  if p_asaas_payment_id is null
    or p_asaas_payment_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_provider_status is null
    or p_provider_status !~ '^[A-Z][A-Z0-9_]{0,39}$'
    or p_gross_cents is null or p_gross_cents < 0
    or (p_net_cents is not null and (p_net_cents < 0 or p_net_cents > p_gross_cents))
    or p_source is null or p_source not in ('webhook', 'reconciliation')
    or (p_event_id is not null and p_event_id !~ '^[A-Za-z0-9_-]{1,128}$')
    or (p_asaas_subscription_id is not null
      and p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$') then
    raise exception using errcode = 'P0001', message = 'BILLING_CHARGE_INVALID';
  end if;

  -- O tenant vem da assinatura gravada; a referência externa só confere.
  if p_asaas_subscription_id is not null then
    select s.barbershop_id into v_shop
    from public.tenant_subscriptions as s
    where s.asaas_subscription_id = p_asaas_subscription_id;
  end if;
  if v_shop is null then
    return pg_catalog.jsonb_build_object('result', 'unmatched_subscription');
  end if;
  if p_external_reference is not null
    and p_external_reference <> v_shop::text then
    return pg_catalog.jsonb_build_object('result', 'ignored_tenant_mismatch');
  end if;

  v_status := case p_provider_status
    when 'PENDING' then 'pending'
    when 'CONFIRMED' then 'confirmed'
    when 'RECEIVED' then 'received'
    when 'RECEIVED_IN_CASH' then 'received'
    when 'OVERDUE' then 'overdue'
    when 'REFUNDED' then 'refunded'
    when 'REFUND_REQUESTED' then 'refunded'
    when 'CHARGEBACK_REQUESTED' then 'chargeback'
    when 'CHARGEBACK_DISPUTE' then 'chargeback'
    when 'DELETED' then 'deleted'
    else 'other'
  end;
  v_fee := case when p_net_cents is null then null
    else p_gross_cents - p_net_cents end;

  select c.* into v_existing
  from public.billing_charges as c
  where c.asaas_payment_id = p_asaas_payment_id
  for update;

  if found then
    if v_existing.barbershop_id <> v_shop then
      return pg_catalog.jsonb_build_object('result', 'ignored_tenant_mismatch');
    end if;
    if p_event_id is not null and v_existing.last_event_id = p_event_id then
      return pg_catalog.jsonb_build_object('result', 'duplicate');
    end if;
    if private.billing_charge_status_rank(v_status)
      < private.billing_charge_status_rank(v_existing.status) then
      return pg_catalog.jsonb_build_object('result', 'ignored_stale_status');
    end if;
    update public.billing_charges as c
    set provider_status = p_provider_status,
        status = v_status,
        gross_cents = p_gross_cents,
        net_cents = coalesce(p_net_cents, c.net_cents),
        fee_cents = coalesce(v_fee, c.fee_cents),
        refunded_cents = case when v_status = 'refunded'
          then coalesce(c.refunded_cents, p_gross_cents)
          else c.refunded_cents end,
        due_date = coalesce(p_due_date, c.due_date),
        paid_date = coalesce(p_paid_date, c.paid_date),
        billing_type = coalesce(p_billing_type, c.billing_type),
        asaas_subscription_id = coalesce(p_asaas_subscription_id, c.asaas_subscription_id),
        source = p_source,
        last_event_id = coalesce(p_event_id, c.last_event_id),
        updated_at = v_now
    where c.id = v_existing.id;
    return pg_catalog.jsonb_build_object('result', 'updated');
  end if;

  insert into public.billing_charges (
    barbershop_id, asaas_payment_id, asaas_subscription_id,
    provider_status, status, gross_cents, net_cents, fee_cents,
    refunded_cents, due_date, paid_date, billing_type, source, last_event_id
  ) values (
    v_shop, p_asaas_payment_id, p_asaas_subscription_id,
    p_provider_status, v_status, p_gross_cents, p_net_cents, v_fee,
    case when v_status = 'refunded' then p_gross_cents else null end,
    p_due_date, p_paid_date, p_billing_type, p_source, p_event_id
  );
  return pg_catalog.jsonb_build_object('result', 'recorded');
end;
$$;

revoke all on function public.billing_record_charge(text, text, text, text, text, integer, integer, date, date, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_record_charge(text, text, text, text, text, integer, integer, date, date, text, text)
  to service_role;

comment on function public.billing_record_charge(text, text, text, text, text, integer, integer, date, date, text, text) is
  'Servidor apenas: registra cobrança do provedor no livro, derivando a barbearia da assinatura gravada, idempotente por cobrança/evento e sem regredir estado por evento fora de ordem.';

-- Resumo do livro para o painel administrativo. Somente Super Admin;
-- separa recebido, confirmado, pendente, vencido, taxas e estornos.
-- Não calcula lucro: despesas da plataforma não vivem neste livro.
create or replace function public.billing_charges_summary(p_user_id uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_result jsonb;
begin
  if p_user_id is null or not exists (
    select 1 from public.platform_admins as a where a.user_id = p_user_id
  ) then
    return null;
  end if;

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
      filter (where status = 'chargeback'), 0)::integer
  ) into v_result
  from public.billing_charges;

  return v_result;
end;
$$;

revoke all on function public.billing_charges_summary(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_charges_summary(uuid) to service_role;

comment on function public.billing_charges_summary(uuid) is
  'Servidor apenas: resumo do livro de cobranças para o Super Admin, separando recebido, confirmado, pendente, vencido, taxas e estornos. Não é lucro.';

-- Verificação de ACL: livro fechado para o cliente.
select role_name,
  not has_table_privilege(role_name, 'public.billing_charges', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as table_access_denied
from unnest(array['anon', 'authenticated']) as roles(role_name);
