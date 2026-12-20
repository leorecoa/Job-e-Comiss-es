-- Pagamento efetivo de comissão por profissional e período.
--
-- Fechar o mês registra a conferência dos valores; esta tabela registra
-- o pagamento em si: valor efetivamente pago, data, forma, responsável,
-- observação e o retrato dos valores no momento do registro (comissão
-- calculada, vales descontados e saldo). Pagamento parcial é permitido:
-- a soma dos pagamentos ativos de um profissional num período nunca
-- passa do saldo registrado, o que bloqueia pagamento duplicado do
-- mesmo período. Corrigir é estornar e relançar, sem exclusão física.
--
-- Aplicação remota manual e separada: esta migração só entra em produção
-- com autorização explícita, depois de backup/exportação do banco e das
-- migrações 001-051. Sem ela, o aplicativo degrada com segurança: a tela
-- sinaliza que o registro de pagamento ainda não foi ativado neste
-- ambiente, nenhum lançamento é aceito e nada é gravado só no aparelho.
--
-- Segurança: isolamento por barbershop_id com RLS, no mesmo padrão dos
-- vales (migração 051). O dono lê os pagamentos da própria barbearia; o
-- profissional lê apenas os próprios. Escrita direta do cliente é
-- negada: registrar e estornar passam por funções dedicadas que derivam
-- barbearia e autor da sessão e registram auditoria financeira.

create table public.commission_payments (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  barber_id uuid not null,
  barber_name text not null check (length(trim(barber_name)) > 0),
  period_month text not null check (period_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  commission_amount numeric(12, 2) not null check (commission_amount >= 0),
  advances_amount numeric(12, 2) not null check (advances_amount >= 0),
  balance_amount numeric(12, 2) not null check (balance_amount > 0),
  amount_paid numeric(12, 2) not null check (amount_paid > 0),
  payment_method text not null
    check (payment_method in ('pix', 'cash', 'bank_transfer', 'card', 'other')),
  paid_at timestamptz not null default now(),
  note text check (note is null or length(note) <= 200),
  status text not null default 'paid' check (status in ('paid', 'reversed')),
  idempotency_key text not null
    check (length(idempotency_key) between 8 and 128),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  reversed_by uuid,
  reversed_at timestamptz,
  reversal_reason text check (reversal_reason is null or length(reversal_reason) <= 200),
  constraint commission_payments_barber_tenant_fkey
    foreign key (barber_id, barbershop_id)
    references public.barbers (id, barbershop_id)
    on delete restrict,
  constraint commission_payments_tenant_idempotency_key
    unique (barbershop_id, idempotency_key),
  constraint commission_payments_paid_within_balance
    check (amount_paid <= balance_amount),
  constraint commission_payments_reversal_consistency check (
    (status = 'paid' and reversed_by is null and reversed_at is null)
    or (status = 'reversed' and reversed_by is not null and reversed_at is not null)
  )
);

create index commission_payments_barbershop_period_idx
  on public.commission_payments (barbershop_id, period_month, paid_at desc);
create index commission_payments_barbershop_barber_period_idx
  on public.commission_payments (barbershop_id, barber_id, period_month);

alter table public.commission_payments enable row level security;

create policy commission_payments_owner_read_own_barbershop
  on public.commission_payments for select to authenticated
  using (
    private.current_user_role() = 'owner'
    and barbershop_id = private.current_user_barbershop_id()
  );

create policy commission_payments_barber_read_own
  on public.commission_payments for select to authenticated
  using (
    private.current_user_role() = 'barber'
    and barbershop_id = private.current_user_barbershop_id()
    and barber_id = private.current_user_barber_id()
  );

revoke all on table public.commission_payments from public, anon, authenticated;
grant all on table public.commission_payments to postgres, service_role;
grant select on table public.commission_payments to authenticated;

create or replace function public.create_commission_payment(
  p_barber_id uuid,
  p_period_month text,
  p_amount_paid numeric,
  p_payment_method text,
  p_paid_at timestamptz,
  p_note text,
  p_commission_amount numeric,
  p_advances_amount numeric,
  p_balance_amount numeric,
  p_idempotency_key text
)
returns setof public.commission_payments
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_barber public.barbers%rowtype;
  v_payment public.commission_payments%rowtype;
  v_already_paid numeric(12, 2);
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_UNAUTHENTICATED';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid() and active = true
  limit 1;

  if v_profile.id is null or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_FORBIDDEN';
  end if;

  if p_period_month is null or p_period_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_PERIOD';
  end if;

  if p_amount_paid is null or p_amount_paid <= 0 or p_amount_paid > 9999999999.99
     or p_balance_amount is null or p_balance_amount <= 0
     or p_commission_amount is null or p_commission_amount < 0
     or p_advances_amount is null or p_advances_amount < 0 then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_AMOUNT';
  end if;

  if p_payment_method is null
     or p_payment_method not in ('pix', 'cash', 'bank_transfer', 'card', 'other') then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_METHOD';
  end if;

  if p_paid_at is null or p_paid_at > now() + interval '1 day' then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_DATE';
  end if;

  if p_note is not null and length(p_note) > 200 then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_NOTE';
  end if;

  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_IDEMPOTENCY_KEY';
  end if;

  -- Profissional vinculado por identificador à própria barbearia.
  -- Inativo também pode receber: o pagamento pode ser posterior ao
  -- desligamento, referente a um período já trabalhado.
  select * into v_barber
  from public.barbers
  where id = p_barber_id
    and barbershop_id = v_profile.barbershop_id
  limit 1;

  if v_barber.id is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_BARBER_NOT_FOUND';
  end if;

  -- Serializa registros do mesmo profissional e período para a soma dos
  -- pagamentos ativos nunca passar do saldo (pagamento parcial válido,
  -- duplicado bloqueado).
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      v_profile.barbershop_id::text || ':' || v_barber.id::text || ':' || p_period_month,
      0
    )
  );

  select * into v_payment
  from public.commission_payments
  where barbershop_id = v_profile.barbershop_id
    and idempotency_key = p_idempotency_key
  limit 1;

  if v_payment.id is not null then
    return next v_payment;
    return;
  end if;

  select coalesce(sum(amount_paid), 0) into v_already_paid
  from public.commission_payments
  where barbershop_id = v_profile.barbershop_id
    and barber_id = v_barber.id
    and period_month = p_period_month
    and status = 'paid';

  if round(v_already_paid + p_amount_paid, 2) > round(p_balance_amount, 2) then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_EXCEEDS_BALANCE';
  end if;

  insert into public.commission_payments (
    barbershop_id, barber_id, barber_name, period_month,
    commission_amount, advances_amount, balance_amount, amount_paid,
    payment_method, paid_at, note, idempotency_key, created_by
  ) values (
    v_profile.barbershop_id, v_barber.id, v_barber.name, p_period_month,
    round(p_commission_amount, 2), round(p_advances_amount, 2),
    round(p_balance_amount, 2), round(p_amount_paid, 2),
    p_payment_method, p_paid_at, nullif(trim(p_note), ''),
    p_idempotency_key, auth.uid()
  )
  returning * into v_payment;

  return next v_payment;
end;
$$;

create or replace function public.reverse_commission_payment(
  p_payment_id uuid,
  p_reason text default null
)
returns setof public.commission_payments
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_payment public.commission_payments%rowtype;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_UNAUTHENTICATED';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid() and active = true
  limit 1;

  if v_profile.id is null or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_FORBIDDEN';
  end if;

  if p_reason is not null and length(p_reason) > 200 then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_NOTE';
  end if;

  select * into v_payment
  from public.commission_payments
  where id = p_payment_id
    and barbershop_id = v_profile.barbershop_id
  limit 1
  for update;

  if v_payment.id is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_NOT_FOUND';
  end if;

  if v_payment.status = 'reversed' then
    return next v_payment;
    return;
  end if;

  update public.commission_payments
  set status = 'reversed',
      reversed_by = auth.uid(),
      reversed_at = now(),
      reversal_reason = nullif(trim(p_reason), '')
  where id = v_payment.id
  returning * into v_payment;

  return next v_payment;
end;
$$;

revoke all on function public.create_commission_payment(uuid, text, numeric, text, timestamptz, text, numeric, numeric, numeric, text)
  from public, anon;
revoke all on function public.reverse_commission_payment(uuid, text)
  from public, anon;
grant execute on function public.create_commission_payment(uuid, text, numeric, text, timestamptz, text, numeric, numeric, numeric, text)
  to authenticated;
grant execute on function public.reverse_commission_payment(uuid, text)
  to authenticated;

-- Trilha de auditoria financeira: registro e estorno gravados por
-- gatilho, sem escrita direta do cliente na tabela de auditoria.
create or replace function private.audit_commission_payment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  insert into public.financial_audit_log (barbershop_id, actor_id, action, entity, entity_id, details)
  values (
    new.barbershop_id,
    auth.uid(),
    case when tg_op = 'INSERT' then 'commission_payment_created' else 'commission_payment_reversed' end,
    'commission_payments',
    new.id::text,
    pg_catalog.jsonb_build_object(
      'barber_id', new.barber_id,
      'period_month', new.period_month,
      'amount_paid', new.amount_paid,
      'payment_method', new.payment_method,
      'paid_at', new.paid_at,
      'status', new.status
    )
  );
  return new;
end;
$$;

create trigger commission_payments_audit
  after insert or update on public.commission_payments
  for each row execute function private.audit_commission_payment();

comment on table public.commission_payments is
  'Pagamento efetivo de comissão por profissional e período, separado do fechamento mensal de conferência; estorno preserva a trilha, sem exclusão física.';
comment on function public.create_commission_payment(uuid, text, numeric, text, timestamptz, text, numeric, numeric, numeric, text) is
  'Registra pagamento de comissão do dono autenticado na própria barbearia, com idempotência e teto no saldo do período.';
comment on function public.reverse_commission_payment(uuid, text) is
  'Estorna pagamento de comissão da própria barbearia preservando o registro e a auditoria.';

-- Verificação somente leitura; todos os resultados devem ser true.
select
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.commission_payments'::regclass) as payments_rls,
  not has_table_privilege('anon', 'public.commission_payments', 'SELECT') as anon_payments_denied,
  not has_table_privilege('authenticated', 'public.commission_payments', 'INSERT') as client_payment_insert_denied,
  not has_table_privilege('authenticated', 'public.commission_payments', 'DELETE') as client_payment_delete_denied,
  has_function_privilege('authenticated', 'public.create_commission_payment(uuid,text,numeric,text,timestamptz,text,numeric,numeric,numeric,text)', 'EXECUTE') as create_payment_executable,
  has_function_privilege('authenticated', 'public.reverse_commission_payment(uuid,text)', 'EXECUTE') as reverse_payment_executable,
  not has_function_privilege('anon', 'public.create_commission_payment(uuid,text,numeric,text,timestamptz,text,numeric,numeric,numeric,text)', 'EXECUTE') as anon_create_payment_denied;
