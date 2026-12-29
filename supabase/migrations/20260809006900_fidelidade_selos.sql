-- Fidelidade por selos, sem custo de plataforma.
-- Programa por barbearia (desligado por padrão), cartão por cliente
-- identificado pelo telefone normalizado e livro de eventos de selos.
-- O link público do cliente guarda só o resumo (hash) do token: o token
-- em si nunca fica no banco. Nenhum registro existente é apagado ou
-- reescrito; barbearia sem programa continua exatamente como está.

create table if not exists public.loyalty_programs (
  barbershop_id uuid primary key references public.barbershops(id) on delete cascade,
  enabled boolean not null default false,
  stamps_required integer not null default 10
    check (stamps_required between 2 and 50),
  referral_stamps integer not null default 1
    check (referral_stamps between 0 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.loyalty_cards (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  client_name text not null check (char_length(trim(client_name)) between 2 and 120),
  client_phone_digits text not null check (client_phone_digits ~ '^[1-9][0-9]{9,10}$'),
  public_token_hash text not null unique
    check (public_token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (barbershop_id, client_phone_digits),
  unique (id, barbershop_id)
);

create table if not exists public.loyalty_stamp_events (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  card_id uuid not null,
  kind text not null check (kind in ('earn', 'referral', 'redeem', 'adjust')),
  stamps integer not null check (stamps <> 0 and stamps between -50 and 50),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 120),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (barbershop_id, idempotency_key),
  foreign key (card_id, barbershop_id)
    references public.loyalty_cards(id, barbershop_id) on delete cascade
);

create index if not exists loyalty_cards_barbershop_idx
  on public.loyalty_cards (barbershop_id);
create index if not exists loyalty_stamp_events_card_idx
  on public.loyalty_stamp_events (card_id, created_at desc);
create index if not exists loyalty_stamp_events_barbershop_idx
  on public.loyalty_stamp_events (barbershop_id, created_at desc);

alter table public.loyalty_programs enable row level security;
alter table public.loyalty_cards enable row level security;
alter table public.loyalty_stamp_events enable row level security;

-- Leitura e escrita só da equipe da própria barbearia. Visitante não lê
-- nenhuma das três tabelas: a página pública passa pela função de leitura
-- por token, executável apenas pelo servidor.
drop policy if exists loyalty_programs_tenant_read on public.loyalty_programs;
create policy loyalty_programs_tenant_read on public.loyalty_programs
  for select to authenticated
  using (barbershop_id = private.current_user_barbershop_id());

drop policy if exists loyalty_cards_tenant_read on public.loyalty_cards;
create policy loyalty_cards_tenant_read on public.loyalty_cards
  for select to authenticated
  using (barbershop_id = private.current_user_barbershop_id());

drop policy if exists loyalty_stamp_events_tenant_read on public.loyalty_stamp_events;
create policy loyalty_stamp_events_tenant_read on public.loyalty_stamp_events
  for select to authenticated
  using (barbershop_id = private.current_user_barbershop_id());

revoke all on public.loyalty_programs from anon;
revoke all on public.loyalty_cards from anon;
revoke all on public.loyalty_stamp_events from anon;
grant select on public.loyalty_programs to authenticated;
grant select on public.loyalty_cards to authenticated;
grant select on public.loyalty_stamp_events to authenticated;

-- Saldo derivado do livro de eventos, nunca gravado à parte.
create or replace function private.loyalty_card_balance(p_card_id uuid)
returns integer
language sql stable security definer
set search_path to 'public', 'private'
as $$
  select coalesce(sum(stamps), 0)::integer
  from public.loyalty_stamp_events
  where card_id = p_card_id;
$$;

-- Cria ou atualiza o cartão do cliente na barbearia da sessão e troca o
-- resumo do token (gerar link novo invalida o anterior). Quem chama é a
-- equipe autenticada; a barbearia vem da sessão, nunca do parâmetro.
create or replace function public.ensure_loyalty_card(
  p_client_name text,
  p_client_phone_digits text,
  p_public_token_hash text
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'private'
as $$
declare
  v_shop uuid := private.current_user_barbershop_id();
  v_card public.loyalty_cards;
begin
  if v_shop is null or not exists (
    select 1 from public.profiles
    where id = auth.uid() and active = true
      and barbershop_id = v_shop and role in ('owner', 'barber')
  ) then
    raise exception 'LOYALTY_NOT_AUTHENTICATED';
  end if;
  perform private.assert_tenant_write_entitlement(v_shop);
  if char_length(trim(coalesce(p_client_name, ''))) < 2
     or coalesce(p_client_phone_digits, '') !~ '^[1-9][0-9]{9,10}$'
     or coalesce(p_public_token_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'LOYALTY_INVALID_INPUT';
  end if;
  insert into public.loyalty_cards (
    barbershop_id, client_name, client_phone_digits, public_token_hash
  ) values (
    v_shop, trim(p_client_name), p_client_phone_digits, p_public_token_hash
  )
  on conflict (barbershop_id, client_phone_digits) do update
    set client_name = excluded.client_name,
        public_token_hash = excluded.public_token_hash,
        updated_at = now()
  returning * into v_card;
  return jsonb_build_object(
    'cardId', v_card.id,
    'clientName', v_card.client_name,
    'balance', private.loyalty_card_balance(v_card.id)
  );
end;
$$;

-- Lança selo (atendimento ou indicação) ou resgata o grátis, com
-- idempotência por intenção: repetir o mesmo lançamento devolve o saldo
-- sem duplicar. Resgate exige saldo suficiente no servidor.
create or replace function public.record_loyalty_stamps(
  p_card_id uuid,
  p_kind text,
  p_idempotency_key text
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'private'
as $$
declare
  v_shop uuid := private.current_user_barbershop_id();
  v_program public.loyalty_programs;
  v_card public.loyalty_cards;
  v_balance integer;
  v_stamps integer;
begin
  if v_shop is null or not exists (
    select 1 from public.profiles
    where id = auth.uid() and active = true
      and barbershop_id = v_shop and role in ('owner', 'barber')
  ) then
    raise exception 'LOYALTY_NOT_AUTHENTICATED';
  end if;
  perform private.assert_tenant_write_entitlement(v_shop);
  if p_kind not in ('earn', 'referral', 'redeem')
     or char_length(coalesce(p_idempotency_key, '')) < 8 then
    raise exception 'LOYALTY_INVALID_INPUT';
  end if;
  select * into v_program from public.loyalty_programs
    where barbershop_id = v_shop;
  if not found or not v_program.enabled then
    raise exception 'LOYALTY_PROGRAM_DISABLED';
  end if;
  select * into v_card from public.loyalty_cards
    where id = p_card_id and barbershop_id = v_shop
    for update;
  if not found then
    raise exception 'LOYALTY_CARD_NOT_FOUND';
  end if;
  if exists (
    select 1 from public.loyalty_stamp_events
    where barbershop_id = v_shop and idempotency_key = p_idempotency_key
  ) then
    return jsonb_build_object(
      'cardId', v_card.id,
      'balance', private.loyalty_card_balance(v_card.id),
      'stampsRequired', v_program.stamps_required,
      'duplicated', true
    );
  end if;
  v_balance := private.loyalty_card_balance(v_card.id);
  if p_kind = 'earn' then
    v_stamps := 1;
  elsif p_kind = 'referral' then
    if v_program.referral_stamps < 1 then
      raise exception 'LOYALTY_REFERRAL_DISABLED';
    end if;
    v_stamps := v_program.referral_stamps;
  else
    if v_balance < v_program.stamps_required then
      raise exception 'LOYALTY_INSUFFICIENT_BALANCE';
    end if;
    v_stamps := -v_program.stamps_required;
  end if;
  insert into public.loyalty_stamp_events (
    barbershop_id, card_id, kind, stamps, idempotency_key, created_by
  ) values (
    v_shop, v_card.id, p_kind, v_stamps, p_idempotency_key, auth.uid()
  );
  return jsonb_build_object(
    'cardId', v_card.id,
    'balance', v_balance + v_stamps,
    'stampsRequired', v_program.stamps_required,
    'duplicated', false
  );
end;
$$;


-- Configuração da regra só pelo dono da barbearia da sessão.
create or replace function public.update_loyalty_program(
  p_enabled boolean,
  p_stamps_required integer,
  p_referral_stamps integer
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'private'
as $$
declare
  v_shop uuid := private.current_user_barbershop_id();
  v_program public.loyalty_programs;
begin
  if v_shop is null or not exists (
    select 1 from public.profiles
    where id = auth.uid() and active = true
      and barbershop_id = v_shop and role = 'owner'
  ) then
    raise exception 'LOYALTY_NOT_AUTHENTICATED';
  end if;
  if p_stamps_required not between 2 and 50
     or p_referral_stamps not between 0 and 10 then
    raise exception 'LOYALTY_INVALID_INPUT';
  end if;
  perform private.assert_tenant_write_entitlement(v_shop);
  insert into public.loyalty_programs (
    barbershop_id, enabled, stamps_required, referral_stamps
  ) values (v_shop, coalesce(p_enabled, false), p_stamps_required, p_referral_stamps)
  on conflict (barbershop_id) do update
    set enabled = excluded.enabled,
        stamps_required = excluded.stamps_required,
        referral_stamps = excluded.referral_stamps,
        updated_at = now()
  returning * into v_program;
  return jsonb_build_object(
    'enabled', v_program.enabled,
    'stampsRequired', v_program.stamps_required,
    'referralStamps', v_program.referral_stamps
  );
end;
$$;

-- Leitura pública mínima por resumo de token, só pelo servidor: nome da
-- barbearia e marca, primeiro nome do cliente, saldo, regra e histórico
-- resumido. Sem telefone, sem lista de clientes, sem outras barbearias.
create or replace function public.get_loyalty_card_by_token_hash(
  p_public_token_hash text
)
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'private'
as $$
declare
  v_card public.loyalty_cards;
  v_program public.loyalty_programs;
  v_shop public.barbershops;
  v_history jsonb;
begin
  if coalesce(p_public_token_hash, '') !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into v_card from public.loyalty_cards
    where public_token_hash = p_public_token_hash;
  if not found then
    return null;
  end if;
  select * into v_program from public.loyalty_programs
    where barbershop_id = v_card.barbershop_id;
  if not found or not v_program.enabled then
    return null;
  end if;
  select * into v_shop from public.barbershops
    where id = v_card.barbershop_id and active = true;
  if not found then
    return null;
  end if;
  select coalesce(jsonb_agg(item order by item_created_at desc), '[]'::jsonb)
    into v_history
  from (
    select jsonb_build_object(
             'kind', kind, 'stamps', stamps, 'createdAt', created_at
           ) as item,
           created_at as item_created_at
    from public.loyalty_stamp_events
    where card_id = v_card.id
    order by created_at desc
    limit 20
  ) recent;
  return jsonb_build_object(
    'barbershopName', v_shop.name,
    'barbershopSlug', v_shop.slug,
    'logoUrl', v_shop.logo_url,
    'coverImageUrl', v_shop.cover_image_url,
    'primaryColor', v_shop.primary_color,
    'whatsapp', v_shop.whatsapp,
    'clientFirstName', split_part(trim(v_card.client_name), ' ', 1),
    'balance', private.loyalty_card_balance(v_card.id),
    'stampsRequired', v_program.stamps_required,
    'history', v_history
  );
end;
$$;

revoke all on function public.ensure_loyalty_card(text, text, text) from public, anon;
grant execute on function public.ensure_loyalty_card(text, text, text) to authenticated;
revoke all on function public.record_loyalty_stamps(uuid, text, text) from public, anon;
grant execute on function public.record_loyalty_stamps(uuid, text, text) to authenticated;
revoke all on function public.update_loyalty_program(boolean, integer, integer) from public, anon;
grant execute on function public.update_loyalty_program(boolean, integer, integer) to authenticated;
revoke all on function public.get_loyalty_card_by_token_hash(text) from public, anon, authenticated;
grant execute on function public.get_loyalty_card_by_token_hash(text) to service_role;
revoke all on function private.loyalty_card_balance(uuid) from public, anon, authenticated;
