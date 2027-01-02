-- 080: endereço público editável pelo dono, sem quebrar link antigo.
--
-- - O dono pode trocar o endereço do link público. O endereço anterior
--   fica registrado como apelido permanente da mesma barbearia e a
--   resolução pública encontra a loja por ele; a página e a prévia de
--   compartilhamento apontam para o endereço atual.
-- - Endereço atual, apelido de outra barbearia e palavra reservada de
--   rota não podem ser reutilizados. Voltar para um apelido da própria
--   barbearia é permitido e troca qual endereço fica como apelido.
-- - A identidade dos passes já salvos na Google Wallet não muda com o
--   endereço público: wallet_slug nasce igual ao endereço inicial e
--   permanece estável. Nada existente é apagado.
-- - Código publicado antes desta migração degrada com aviso claro ao
--   tentar editar; agendamento e carteira seguem pelo endereço atual.
--
-- Rollback: restaurar as funções públicas anteriores e remover a
-- função de troca. A tabela de apelidos e wallet_slug podem ficar:
-- são só histórico de endereço e identidade estável da carteira.

begin;

create table public.barbershop_slug_aliases (
  alias text primary key
    check (pg_catalog.length(alias) between 1 and 80
      and alias ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  barbershop_id uuid not null
    references public.barbershops(id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now()
);

create index barbershop_slug_aliases_barbershop_idx
  on public.barbershop_slug_aliases (barbershop_id);

alter table public.barbershop_slug_aliases enable row level security;
revoke all on table public.barbershop_slug_aliases
  from public, anon, authenticated, service_role;
grant select on table public.barbershop_slug_aliases to service_role;

comment on table public.barbershop_slug_aliases is
  'Endereços públicos anteriores de cada barbearia. Link antigo continua resolvendo para a mesma loja; leitura só pelo servidor.';

alter table public.barbershops
  add column wallet_slug text;

update public.barbershops
set wallet_slug = slug
where wallet_slug is null;

comment on column public.barbershops.wallet_slug is
  'Identidade estável dos passes da Google Wallet. Nasce igual ao endereço público inicial e não muda quando o endereço é editado.';

create or replace function private.validate_barbershop_text_limits()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'INSERT' and new.wallet_slug is null then
    new.wallet_slug := new.slug;
  end if;

  if tg_op = 'UPDATE' and new.wallet_slug is distinct from old.wallet_slug
     and current_user in ('anon', 'authenticated', 'service_role') then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_WALLET_SLUG_IMMUTABLE';
  end if;

  if (tg_op = 'INSERT' or new.name is distinct from old.name)
     and pg_catalog.length(pg_catalog.btrim(new.name)) > 120 then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_TEXT_TOO_LONG';
  end if;
  if (tg_op = 'INSERT' or new.address is distinct from old.address)
     and new.address is not null
     and pg_catalog.length(pg_catalog.btrim(new.address)) > 300 then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_TEXT_TOO_LONG';
  end if;
  if (tg_op = 'INSERT' or new.description is distinct from old.description)
     and new.description is not null
     and pg_catalog.length(pg_catalog.btrim(new.description)) > 1000 then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_TEXT_TOO_LONG';
  end if;
  if tg_op = 'INSERT' or new.slug is distinct from old.slug then
    if pg_catalog.length(new.slug) not between 3 and 80
       or new.slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
      raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_INVALID';
    end if;
    if new.slug in (
      'admin', 'agendar', 'api', 'auth', 'book', 'cadastro',
      'convite-parceiro', 'entrar', 'excluir-conta', 'onboarding',
      'privacidade', 'selos', 'suporte', 'termos'
    ) then
      raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_RESERVED';
    end if;
    -- Troca de endereço só pela função do dono, que registra o
    -- apelido. Escrita direta não pode pular o histórico nem tomar
    -- endereço antigo de outra barbearia.
    if tg_op = 'UPDATE'
       and current_user in ('anon', 'authenticated', 'service_role') then
      raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_CHANGE_NOT_ALLOWED';
    end if;
    if exists (
      select 1 from public.barbershop_slug_aliases as a
      where a.alias = new.slug
        and a.barbershop_id is distinct from new.id
    ) then
      raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_TAKEN';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.validate_barbershop_text_limits()
  from public, anon, authenticated, service_role;

drop trigger if exists barbershops_text_limits_before on public.barbershops;
create trigger barbershops_text_limits_before
before insert or update of name, slug, wallet_slug, address, description
on public.barbershops
for each row execute function private.validate_barbershop_text_limits();

create or replace function private.resolve_barbershop_slug(p_slug text)
returns uuid
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select shop.id
  from public.barbershops as shop
  where shop.active is true
    and (
      shop.slug = pg_catalog.lower(pg_catalog.btrim(p_slug))
      or exists (
        select 1
        from public.barbershop_slug_aliases as alias
        where alias.alias = pg_catalog.lower(pg_catalog.btrim(p_slug))
          and alias.barbershop_id = shop.id
      )
    )
  limit 1
$$;

revoke all on function private.resolve_barbershop_slug(text)
  from public, anon, authenticated, service_role;

create function public.change_barbershop_slug(p_new_slug text)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_shop public.barbershops%rowtype;
  v_new_slug text := pg_catalog.lower(pg_catalog.btrim(p_new_slug));
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_CHANGE_NOT_ALLOWED';
  end if;

  select p.* into v_profile
  from public.profiles as p
  where p.id = v_user_id;
  if not found or v_profile.active is distinct from true
     or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_CHANGE_NOT_ALLOWED';
  end if;

  if v_new_slug is null
     or pg_catalog.length(v_new_slug) not between 3 and 80
     or v_new_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_INVALID';
  end if;
  if v_new_slug in (
    'admin', 'agendar', 'api', 'auth', 'book', 'cadastro',
    'convite-parceiro', 'entrar', 'excluir-conta', 'onboarding',
    'privacidade', 'selos', 'suporte', 'termos'
  ) then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_RESERVED';
  end if;

  -- Uma troca por vez em todo o espaço de endereços: duas lojas não
  -- disputam o mesmo nome nem cruzam apelido com endereço atual.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('barbershop-slug-namespace', 0)
  );

  select b.* into v_shop
  from public.barbershops as b
  where b.id = v_profile.barbershop_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_CHANGE_NOT_ALLOWED';
  end if;

  if v_new_slug = v_shop.slug then
    return v_new_slug;
  end if;

  if exists (
    select 1 from public.barbershops as other
    where other.slug = v_new_slug and other.id <> v_shop.id
  ) or exists (
    select 1 from public.barbershop_slug_aliases as alias
    where alias.alias = v_new_slug and alias.barbershop_id <> v_shop.id
  ) then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_TAKEN';
  end if;

  -- Voltar para endereço anterior da própria loja: ele deixa de ser
  -- apelido e o endereço atual entra no histórico logo abaixo.
  delete from public.barbershop_slug_aliases
  where alias = v_new_slug and barbershop_id = v_shop.id;

  if pg_catalog.length(v_shop.slug) between 1 and 80
     and v_shop.slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    insert into public.barbershop_slug_aliases (alias, barbershop_id)
    values (v_shop.slug, v_shop.id)
    on conflict (alias) do nothing;
  end if;

  begin
    update public.barbershops as b
    set slug = v_new_slug,
        wallet_slug = coalesce(b.wallet_slug, v_shop.slug),
        updated_at = pg_catalog.now()
    where b.id = v_shop.id;
  exception
    when unique_violation then
      raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_TAKEN';
  end;

  return v_new_slug;
end;
$$;

revoke all on function public.change_barbershop_slug(text)
  from public, anon, authenticated, service_role;
grant execute on function public.change_barbershop_slug(text) to authenticated;

comment on function public.change_barbershop_slug(text) is
  'Troca o endereço público da barbearia do dono e mantém o endereço anterior como apelido permanente para o link antigo continuar abrindo.';

-- Correção legada continua existindo para compatibilidade, agora
-- também preservando o endereço anterior quando ele é registrável.
create or replace function public.correct_barbershop_slug(p_new_slug text)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_current_slug text;
begin
  select b.slug into v_current_slug
  from public.profiles as p
  join public.barbershops as b on b.id = p.barbershop_id
  where p.id = auth.uid()
    and p.active is true
    and p.role = 'owner';
  if not found
     or (pg_catalog.length(v_current_slug) between 3 and 80
         and v_current_slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$') then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_CORRECTION_NOT_ALLOWED';
  end if;
  return public.change_barbershop_slug(p_new_slug);
end;
$$;

revoke all on function public.correct_barbershop_slug(text)
  from public, anon, authenticated, service_role;
grant execute on function public.correct_barbershop_slug(text) to authenticated;

comment on function public.correct_barbershop_slug(text) is
  'Corrige o endereço do link de barbearia antiga fora da faixa de 3 a 80 caracteres, preservando o endereço anterior como apelido.';

create or replace function public.get_public_services_by_slug(p_slug text)
returns table (
  id uuid,
  name text,
  price numeric,
  duration_minutes integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog
as $function$
declare
  v_tenant uuid := private.resolve_barbershop_slug(p_slug);
begin
  if v_tenant is null then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_INVALID_TENANT';
  end if;

  return query
  select service.id, service.name, service.price, service.duration_minutes
  from public.services as service
  where service.barbershop_id = v_tenant
    and service.active is true
  order by service.name;
end;
$function$;

revoke all on function public.get_public_services_by_slug(text)
  from public, anon, authenticated, service_role;
grant execute on function public.get_public_services_by_slug(text) to service_role;

create or replace function public.get_public_appointment_slots_by_slug(p_slug text)
returns table (
  barber_id uuid,
  barber_name text,
  start_at timestamptz,
  end_at timestamptz,
  status text
)
language sql
security definer
set search_path = pg_catalog
as $function$
  select slots.barber_id, slots.barber_name, slots.start_at,
    slots.end_at, slots.status
  from private.resolve_barbershop_slug(p_slug) as tenant(id)
  cross join lateral public.get_public_appointment_slots(tenant.id) as slots
  where tenant.id is not null;
$function$;

revoke all on function public.get_public_appointment_slots_by_slug(text)
  from public, anon, authenticated, service_role;
grant execute on function public.get_public_appointment_slots_by_slug(text) to service_role;

create or replace function public.get_public_availability_by_slug(
  p_slug text, p_service_id uuid, p_barber_id uuid, p_local_date date
)
returns table (start_at timestamptz, end_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog
as $$
declare
  v_tenant uuid;
begin
  if p_local_date is null or not pg_catalog.isfinite(p_local_date) then
    raise exception using errcode = '22023', message = 'PUBLIC_AVAILABILITY_INVALID_DATE';
  end if;
  begin
    perform p_local_date::timestamp;
  exception when datetime_field_overflow then
    raise exception using errcode = '22023', message = 'PUBLIC_AVAILABILITY_INVALID_DATE';
  end;
  v_tenant := private.resolve_barbershop_slug(p_slug);
  if v_tenant is null then
    raise exception using errcode = '22023', message = 'PUBLIC_AVAILABILITY_INVALID_TENANT';
  end if;
  return query select s.start_at, s.end_at
  from private.get_availability_slots(v_tenant, p_service_id, p_barber_id, p_local_date, null) s
  where s.start_at >= pg_catalog.now() + interval '30 minutes'
    and s.start_at <= pg_catalog.now() + interval '60 days';
end;
$$;

revoke all on function public.get_public_availability_by_slug(text,uuid,uuid,date)
  from public, anon, authenticated, service_role;
grant execute on function public.get_public_availability_by_slug(text,uuid,uuid,date)
  to service_role;

-- Cartão de selos: endereço atual para agendar e identidade estável
-- separada para os passes já salvos na carteira.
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
    'barbershopWalletSlug', coalesce(v_shop.wallet_slug, v_shop.slug),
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

revoke all on function public.get_loyalty_card_by_token_hash(text)
  from public, anon, authenticated, service_role;
grant execute on function public.get_loyalty_card_by_token_hash(text) to service_role;

notify pgrst, 'reload schema';

commit;
