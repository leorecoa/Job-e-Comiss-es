-- Vales (adiantamentos ao profissional) persistidos no banco.
--
-- Aplicação remota manual e separada: esta migração só entra em produção
-- com autorização explícita, depois de backup/exportação do banco e das
-- migrações 001-050. Sem ela, o aplicativo degrada com segurança: a tela
-- sinaliza que os vales ainda não foram ativados neste ambiente, nenhum
-- lançamento é aceito e os saldos exibem a ressalva de não descontar
-- adiantamentos. Nenhum vale é gravado apenas no aparelho no modo online.
--
-- Segurança: isolamento por barbershop_id com RLS. O dono lê os vales da
-- própria barbearia; o profissional lê apenas os próprios. Escrita direta
-- do cliente é negada: criar e estornar passam por funções dedicadas que
-- derivam barbearia e autor da sessão, validam profissional ativo da
-- mesma barbearia, bloqueiam lançamento em mês fechado e registram
-- auditoria. Não há exclusão física: corrigir um vale é estornar e
-- relançar, preservando a trilha.

create table public.barber_advances (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  barber_id uuid not null,
  barber_name text not null check (length(trim(barber_name)) > 0),
  amount numeric(12, 2) not null check (amount > 0),
  description text not null default 'Adiantamento'
    check (length(trim(description)) > 0 and length(description) <= 200),
  occurred_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'reversed')),
  idempotency_key text not null
    check (length(idempotency_key) between 8 and 128),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  reversed_by uuid,
  reversed_at timestamptz,
  reversal_reason text check (reversal_reason is null or length(reversal_reason) <= 200),
  constraint barber_advances_barber_tenant_fkey
    foreign key (barber_id, barbershop_id)
    references public.barbers (id, barbershop_id)
    on delete restrict,
  constraint barber_advances_tenant_idempotency_key
    unique (barbershop_id, idempotency_key),
  constraint barber_advances_reversal_consistency check (
    (status = 'active' and reversed_by is null and reversed_at is null)
    or (status = 'reversed' and reversed_by is not null and reversed_at is not null)
  )
);

create index barber_advances_barbershop_occurred_idx
  on public.barber_advances (barbershop_id, occurred_at desc);
create index barber_advances_barbershop_barber_occurred_idx
  on public.barber_advances (barbershop_id, barber_id, occurred_at desc);

alter table public.barber_advances enable row level security;

create policy barber_advances_owner_read_own_barbershop
  on public.barber_advances for select to authenticated
  using (
    private.current_user_role() = 'owner'
    and barbershop_id = private.current_user_barbershop_id()
  );

create policy barber_advances_barber_read_own
  on public.barber_advances for select to authenticated
  using (
    private.current_user_role() = 'barber'
    and barbershop_id = private.current_user_barbershop_id()
    and barber_id = private.current_user_barber_id()
  );

revoke all on table public.barber_advances from public, anon, authenticated;
grant all on table public.barber_advances to postgres, service_role;
grant select on table public.barber_advances to authenticated;

-- Bloqueia lançamento e estorno em mês já fechado para conferência,
-- usando o fuso financeiro da barbearia quando configurado.
create or replace function private.barber_advance_month_is_closed(
  p_barbershop_id uuid,
  p_occurred_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from public.financial_month_closings closing
    join public.barbershops shop on shop.id = closing.barbershop_id
    where closing.barbershop_id = p_barbershop_id
      and closing.reopened_at is null
      and closing.period_month = pg_catalog.to_char(
        p_occurred_at at time zone coalesce(shop.financial_timezone, 'America/Sao_Paulo'),
        'YYYY-MM'
      )
  );
$$;

revoke all on function private.barber_advance_month_is_closed(uuid, timestamptz)
  from public, anon, authenticated;

create or replace function public.create_barber_advance(
  p_barber_id uuid,
  p_amount numeric,
  p_description text,
  p_occurred_at timestamptz,
  p_idempotency_key text
)
returns setof public.barber_advances
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_barber public.barbers%rowtype;
  v_description text;
  v_advance public.barber_advances%rowtype;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_UNAUTHENTICATED';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid() and active = true
  limit 1;

  if v_profile.id is null or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_FORBIDDEN';
  end if;

  if p_amount is null or p_amount <= 0 or p_amount > 9999999999.99 then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_INVALID_AMOUNT';
  end if;

  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_INVALID_IDEMPOTENCY_KEY';
  end if;

  if p_occurred_at is null or p_occurred_at > now() + interval '1 day' then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_INVALID_DATE';
  end if;

  v_description := coalesce(nullif(trim(p_description), ''), 'Adiantamento');
  if length(v_description) > 200 then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_INVALID_DESCRIPTION';
  end if;

  select * into v_barber
  from public.barbers
  where id = p_barber_id
    and barbershop_id = v_profile.barbershop_id
    and active = true
  limit 1;

  if v_barber.id is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_BARBER_NOT_FOUND';
  end if;

  if private.barber_advance_month_is_closed(v_profile.barbershop_id, p_occurred_at) then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_MONTH_CLOSED';
  end if;

  insert into public.barber_advances (
    barbershop_id, barber_id, barber_name, amount, description,
    occurred_at, idempotency_key, created_by
  ) values (
    v_profile.barbershop_id, v_barber.id, v_barber.name, round(p_amount, 2),
    v_description, p_occurred_at, p_idempotency_key, auth.uid()
  )
  on conflict (barbershop_id, idempotency_key) do nothing
  returning * into v_advance;

  if v_advance.id is null then
    select * into v_advance
    from public.barber_advances
    where barbershop_id = v_profile.barbershop_id
      and idempotency_key = p_idempotency_key
    limit 1;
  end if;

  return next v_advance;
end;
$$;

create or replace function public.reverse_barber_advance(
  p_advance_id uuid,
  p_reason text default null
)
returns setof public.barber_advances
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_advance public.barber_advances%rowtype;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_UNAUTHENTICATED';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid() and active = true
  limit 1;

  if v_profile.id is null or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_FORBIDDEN';
  end if;

  if p_reason is not null and length(p_reason) > 200 then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_INVALID_DESCRIPTION';
  end if;

  select * into v_advance
  from public.barber_advances
  where id = p_advance_id
    and barbershop_id = v_profile.barbershop_id
  limit 1
  for update;

  if v_advance.id is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_NOT_FOUND';
  end if;

  if v_advance.status = 'reversed' then
    return next v_advance;
    return;
  end if;

  if private.barber_advance_month_is_closed(v_profile.barbershop_id, v_advance.occurred_at) then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_MONTH_CLOSED';
  end if;

  update public.barber_advances
  set status = 'reversed',
      reversed_by = auth.uid(),
      reversed_at = now(),
      reversal_reason = nullif(trim(p_reason), '')
  where id = v_advance.id
  returning * into v_advance;

  return next v_advance;
end;
$$;

revoke all on function public.create_barber_advance(uuid, numeric, text, timestamptz, text)
  from public, anon;
revoke all on function public.reverse_barber_advance(uuid, text)
  from public, anon;
grant execute on function public.create_barber_advance(uuid, numeric, text, timestamptz, text)
  to authenticated;
grant execute on function public.reverse_barber_advance(uuid, text)
  to authenticated;

-- Trilha de auditoria financeira: criação e estorno gravados por gatilho,
-- sem escrita direta do cliente na tabela de auditoria.
create or replace function private.audit_barber_advance()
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
    case when tg_op = 'INSERT' then 'barber_advance_created' else 'barber_advance_reversed' end,
    'barber_advances',
    new.id::text,
    pg_catalog.jsonb_build_object(
      'barber_id', new.barber_id,
      'amount', new.amount,
      'occurred_at', new.occurred_at,
      'status', new.status
    )
  );
  return new;
end;
$$;

create trigger barber_advances_audit
  after insert or update on public.barber_advances
  for each row execute function private.audit_barber_advance();

comment on table public.barber_advances is
  'Vales (adiantamentos) ao profissional, persistidos por barbearia; estorno preserva a trilha, sem exclusão física.';
comment on function public.create_barber_advance(uuid, numeric, text, timestamptz, text) is
  'Registra vale do dono autenticado na própria barbearia, com idempotência por barbearia.';
comment on function public.reverse_barber_advance(uuid, text) is
  'Estorna vale ativo da própria barbearia preservando o registro e a auditoria.';

-- Verificação somente leitura; todos os resultados devem ser true.
select
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.barber_advances'::regclass) as advances_rls,
  not has_table_privilege('anon', 'public.barber_advances', 'SELECT') as anon_advances_denied,
  not has_table_privilege('authenticated', 'public.barber_advances', 'INSERT') as client_advance_insert_denied,
  not has_table_privilege('authenticated', 'public.barber_advances', 'DELETE') as client_advance_delete_denied,
  has_function_privilege('authenticated', 'public.create_barber_advance(uuid,numeric,text,timestamptz,text)', 'EXECUTE') as create_advance_executable,
  has_function_privilege('authenticated', 'public.reverse_barber_advance(uuid,text)', 'EXECUTE') as reverse_advance_executable,
  not has_function_privilege('anon', 'public.create_barber_advance(uuid,numeric,text,timestamptz,text)', 'EXECUTE') as anon_create_advance_denied;
