-- 067: cadastro e agendamento público.
--
-- - Endereço do link da barbearia entre 3 e 80 caracteres na criação
--   (a página pública já recusava fora dessa faixa e o cadastro
--   aceitava, gerando link que não abria), com limites de nome (120),
--   endereço (300) e descrição (1000) na função de criação e em
--   gatilho para escrita direta. Nada existente é apagado ou
--   reescrito: endereço antigo fora da faixa continua gravado e ganha
--   correção pela função correct_barbershop_slug, que só aceita
--   corrigir nesse caso (endereço válido não muda, link compartilhado
--   não quebra).
-- - Visitante não enumera mais barbearias nem barbeiros: as políticas
--   de leitura pública das duas tabelas e as concessões de leitura do
--   visitante saem. A página pública lê barbearia, catálogo e
--   barbeiros pelas rotas do servidor, sempre resolvidos pelo
--   endereço do link de uma barbearia só. Esta migração só entra
--   depois do código que lê barbeiros pela rota do servidor.
-- - Criação pública idempotente por chave da intenção de reserva:
--   repetir o mesmo envio devolve a mesma reserva; mesma chave com
--   dados diferentes é recusada.
--
-- Rollback: restaurar políticas/concessões do visitante e as funções
-- anteriores; a tabela de idempotência pode ficar (só guarda chave,
-- barbearia, resumo dos dados e reserva criada).

begin;

CREATE OR REPLACE FUNCTION public.create_owner_barbershop(p_name text, p_slug text, p_phone text DEFAULT NULL::text, p_address text DEFAULT NULL::text, p_whatsapp text DEFAULT NULL::text, p_description text DEFAULT NULL::text, p_business_hours jsonb DEFAULT NULL::jsonb, p_slot_step_minutes integer DEFAULT NULL::integer)
 RETURNS TABLE(id uuid, name text, slug text, phone text, address text, logo_url text, cover_image_url text, description text, instagram_url text, whatsapp text, primary_color text, secondary_color text, business_hours jsonb, slot_step_minutes integer, active boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_barbershop public.barbershops%rowtype;
  v_name text := pg_catalog.regexp_replace(pg_catalog.btrim(p_name), '[[:space:]]+', ' ', 'g');
  v_slug text := pg_catalog.lower(pg_catalog.btrim(p_slug));
  v_phone text := nullif(pg_catalog.btrim(p_phone), '');
  v_address text := nullif(pg_catalog.btrim(p_address), '');
  v_whatsapp text := nullif(pg_catalog.btrim(p_whatsapp), '');
  v_description text := nullif(pg_catalog.btrim(p_description), '');
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'OWNER_ONBOARDING_AUTH_REQUIRED';
  end if;

  select p.*
  into v_profile
  from public.profiles as p
  where p.id = v_user_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'OWNER_ONBOARDING_PROFILE_NOT_FOUND';
  end if;

  if v_profile.active is distinct from true or v_profile.role <> 'owner' then
    raise exception using errcode = 'P0001', message = 'OWNER_ONBOARDING_NOT_AUTHORIZED';
  end if;

  if v_profile.barbershop_id is not null then
    raise exception using errcode = 'P0001', message = 'OWNER_ONBOARDING_ALREADY_CONFIGURED';
  end if;

  if v_name is null or pg_catalog.length(v_name) = 0
     or pg_catalog.length(v_name) > 120
     or v_slug is null
     or pg_catalog.length(v_slug) not between 3 and 80
     or v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
     or (v_address is not null and pg_catalog.length(v_address) > 300)
     or (v_description is not null and pg_catalog.length(v_description) > 1000)
     or (v_whatsapp is not null and v_whatsapp !~ '^\+?[0-9\s().-]{10,20}$')
     or (p_slot_step_minutes is not null and p_slot_step_minutes <= 0) then
    raise exception using errcode = 'P0001', message = 'OWNER_ONBOARDING_INVALID_INPUT';
  end if;

  begin
    insert into public.barbershops (
      name,
      slug,
      phone,
      address,
      whatsapp,
      description,
      business_hours,
      slot_step_minutes,
      active
    ) values (
      v_name,
      v_slug,
      v_phone,
      v_address,
      v_whatsapp,
      v_description,
      p_business_hours,
      p_slot_step_minutes,
      true
    )
    returning * into v_barbershop;
  exception
    when unique_violation then
      raise exception using errcode = 'P0001', message = 'OWNER_ONBOARDING_SLUG_TAKEN';
  end;

  update public.profiles as p
  set barbershop_id = v_barbershop.id,
      updated_at = pg_catalog.now()
  where p.id = v_user_id;

  -- Teste de 14 dias no plano Essencial nasce com a barbearia, sem cartão e
  -- sem assinatura no provedor. O limite de barbeiros do plano vale desde
  -- já pelo gatilho existente; fim do teste entra na tolerância de 3 dias e
  -- depois no bloqueio suave pelo resolvedor existente.
  insert into public.tenant_subscriptions (
    barbershop_id, plan_code, status, trial_started_at, trial_ends_at
  )
  select v_barbershop.id, pl.code, 'trialing',
    pg_catalog.clock_timestamp(),
    pg_catalog.clock_timestamp() + pg_catalog.make_interval(days => pl.trial_days)
  from public.commercial_plans as pl
  where pl.code = 'essencial'
  on conflict (barbershop_id) do nothing;

  if not exists (
    select 1 from public.tenant_subscriptions as s
    where s.barbershop_id = v_barbershop.id
  ) then
    raise exception using errcode = 'P0001', message = 'OWNER_ONBOARDING_TRIAL_NOT_CREATED';
  end if;

  return query
  select
    v_barbershop.id,
    v_barbershop.name,
    v_barbershop.slug,
    v_barbershop.phone,
    v_barbershop.address,
    v_barbershop.logo_url,
    v_barbershop.cover_image_url,
    v_barbershop.description,
    v_barbershop.instagram_url,
    v_barbershop.whatsapp,
    v_barbershop.primary_color,
    v_barbershop.secondary_color,
    v_barbershop.business_hours,
    v_barbershop.slot_step_minutes,
    v_barbershop.active;
end
$function$;

CREATE OR REPLACE FUNCTION public.billing_cancel_subscription(p_barbershop_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER

-- Limites dos textos e do endereço também na escrita direta do dono.
-- Só valem para valor novo ou alterado: registro antigo fora do limite
-- não é apagado nem trava salvar os outros campos.
create function private.validate_barbershop_text_limits()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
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
  end if;
  return new;
end;
$$;

revoke all on function private.validate_barbershop_text_limits()
  from public, anon, authenticated, service_role;

create trigger barbershops_text_limits_before
before insert or update of name, slug, address, description on public.barbershops
for each row execute function private.validate_barbershop_text_limits();

-- Correção do endereço antigo fora da faixa. Só o dono ativo da
-- barbearia, só quando o endereço atual está fora de 3 a 80
-- caracteres ou fora do formato, e só para endereço válido e livre.
create function public.correct_barbershop_slug(p_new_slug text)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_current_slug text;
  v_new_slug text := pg_catalog.lower(pg_catalog.btrim(p_new_slug));
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_CORRECTION_NOT_ALLOWED';
  end if;
  select p.* into v_profile from public.profiles as p where p.id = v_user_id;
  if not found or v_profile.active is distinct from true
     or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_CORRECTION_NOT_ALLOWED';
  end if;
  if v_new_slug is null
     or pg_catalog.length(v_new_slug) not between 3 and 80
     or v_new_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_INVALID';
  end if;
  select b.slug into v_current_slug
  from public.barbershops as b
  where b.id = v_profile.barbershop_id
  for update;
  if not found
     or (pg_catalog.length(v_current_slug) between 3 and 80
         and v_current_slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$') then
    raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_CORRECTION_NOT_ALLOWED';
  end if;
  begin
    update public.barbershops as b
      set slug = v_new_slug, updated_at = pg_catalog.now()
      where b.id = v_profile.barbershop_id;
  exception
    when unique_violation then
      raise exception using errcode = 'P0001', message = 'BARBERSHOP_SLUG_TAKEN';
  end;
  return v_new_slug;
end;
$$;

revoke all on function public.correct_barbershop_slug(text)
  from public, anon, authenticated, service_role;
grant execute on function public.correct_barbershop_slug(text) to authenticated;

comment on function public.correct_barbershop_slug(text) is
  'Corrige o endereço do link de barbearia antiga fora da faixa de 3 a 80 caracteres. Endereço válido não muda por aqui.';


-- Chaves de idempotência da criação pública. Esquema privado, sem
-- concessão para visitante, usuário ou servidor: só a função de
-- criação (security definer) lê e grava.
create table private.public_booking_idempotency (
  idempotency_key uuid primary key,
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  payload_hash text not null,
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now()
);

revoke all on table private.public_booking_idempotency
  from public, anon, authenticated, service_role;

comment on table private.public_booking_idempotency is
  'Intenções de reserva pública já criadas, para repetição segura do mesmo envio devolver a mesma reserva.';

drop function public.create_public_appointment(uuid, uuid, uuid, text, text, timestamptz, timestamptz, text);

create function public.create_public_appointment(
  p_barbershop_id uuid,
  p_barber_id uuid,
  p_service_id uuid,
  p_client_name text,
  p_client_phone text,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_notes text default null,
  p_idempotency_key uuid default null
)
returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_appointment_id uuid;
  v_can_accept_public_booking boolean;
  v_barber_name text;
  v_barber_tenant_id uuid;
  v_barber_active boolean;
  v_service_name text;
  v_service_price numeric(10,2);
  v_service_commission_rate numeric(5,2);
  v_service_duration_minutes integer;
  v_service_tenant_id uuid;
  v_service_active boolean;
  v_client_name text := pg_catalog.btrim(p_client_name);
  v_client_phone text := pg_catalog.regexp_replace(coalesce(p_client_phone, ''), '[^0-9]', '', 'g');
  v_notes text := nullif(pg_catalog.btrim(p_notes), '');
  v_payload_hash text;
  v_existing private.public_booking_idempotency%rowtype;
begin
  if p_barbershop_id is null or not exists (
    select 1 from public.barbershops as bs
    where bs.id = p_barbershop_id and bs.active = true
  ) then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_INVALID_TENANT';
  end if;

  -- Repetição segura da mesma intenção de reserva: mesma chave e
  -- mesmos dados devolvem a reserva já criada, sem duplicar nem
  -- esbarrar no limite de tentativas. Mesma chave com dados
  -- diferentes é recusada. A trava por chave serializa repetições
  -- simultâneas.
  if p_idempotency_key is not null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('public-booking-idempotency:' || p_idempotency_key::text, 0)
    );
    v_payload_hash := pg_catalog.md5(pg_catalog.concat_ws('|',
      p_barbershop_id::text, p_barber_id::text, p_service_id::text,
      coalesce(v_client_name, ''), v_client_phone,
      coalesce(p_start_at::text, ''), coalesce(p_end_at::text, ''),
      coalesce(v_notes, '')));
    select i.* into v_existing
    from private.public_booking_idempotency as i
    where i.idempotency_key = p_idempotency_key;
    if found then
      if v_existing.barbershop_id is distinct from p_barbershop_id
         or v_existing.payload_hash is distinct from v_payload_hash then
        raise exception using errcode = 'P0001',
          message = 'PUBLIC_APPOINTMENT_IDEMPOTENCY_CONFLICT';
      end if;
      return v_existing.appointment_id;
    end if;
  end if;

  perform private.lock_barber_availability(p_barbershop_id, array[p_barber_id]);

  select b.name, b.barbershop_id, b.active
  into v_barber_name, v_barber_tenant_id, v_barber_active
  from public.barbers as b
  where b.id = p_barber_id;

  if not found or v_barber_tenant_id is distinct from p_barbershop_id then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_INVALID_BARBER';
  end if;
  if v_barber_active is distinct from true then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_INACTIVE_BARBER';
  end if;

  select s.name, s.price, s.commission_rate, s.duration_minutes, s.barbershop_id, s.active
  into v_service_name, v_service_price, v_service_commission_rate, v_service_duration_minutes, v_service_tenant_id, v_service_active
  from public.services as s
  where s.id = p_service_id;

  if not found or v_service_tenant_id is distinct from p_barbershop_id then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_INVALID_SERVICE';
  end if;
  if v_service_active is distinct from true then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_INACTIVE_SERVICE';
  end if;

  if v_client_name is null or pg_catalog.length(v_client_name) not between 2 and 80
     or pg_catalog.length(v_client_phone) not between 10 and 11
     or (v_notes is not null and pg_catalog.length(v_notes) > 500) then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_INVALID_INPUT';
  end if;

  if p_start_at is null or p_end_at is null
     or p_start_at < pg_catalog.now() + interval '30 minutes'
     or p_start_at > pg_catalog.now() + interval '60 days'
     or p_end_at <= p_start_at
     or p_end_at <> p_start_at + pg_catalog.make_interval(mins => v_service_duration_minutes) then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_INVALID_TIME';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_barbershop_id::text || ':' || v_client_phone, 0)
  );

  if exists (
    select 1
    from public.appointments as a
    where a.barbershop_id = p_barbershop_id
      and a.client_phone = v_client_phone
      and a.created_at > pg_catalog.now() - interval '60 seconds'
  ) then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_RATE_LIMITED';
  end if;

  if (
    select pg_catalog.count(*)
    from public.appointments as a
    where a.barbershop_id = p_barbershop_id
      and a.client_phone = v_client_phone
      and a.status in ('scheduled', 'confirmed')
      and a.start_at > pg_catalog.now()
  ) >= 3 then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_ACTIVE_LIMIT';
  end if;

  begin
    perform private.validate_appointment_availability(p_barbershop_id,p_barber_id,p_service_id,p_start_at);
  exception when raise_exception then
    if sqlerrm = 'APPOINTMENT_ACTIVE_SLOT_CONFLICT' then
      raise exception 'PUBLIC_APPOINTMENT_SLOT_CONFLICT';
    end if;
    raise;
  end;

  -- Evaluate after coordination and operational checks, never before a lock wait.
  select e.can_accept_public_booking
    into v_can_accept_public_booking
  from private.resolve_tenant_entitlements(p_barbershop_id) as e;

  if v_can_accept_public_booking is not true then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_COMMERCIAL_UNAVAILABLE';
  end if;

  begin
    insert into public.appointments (
      barbershop_id, client_name, client_phone, barber_id, barber_name,
      service_id, service_type, service_value, commission_rate,
      start_at, end_at, status, notes, financial_record_id
    ) values (
      p_barbershop_id, v_client_name, v_client_phone, p_barber_id, v_barber_name,
      p_service_id, v_service_name, v_service_price, v_service_commission_rate,
      p_start_at, p_end_at, 'scheduled', v_notes, null
    ) returning id into v_appointment_id;
  exception
    when unique_violation or exclusion_violation then
      raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_SLOT_CONFLICT';
  end;

  if p_idempotency_key is not null then
    insert into private.public_booking_idempotency (
      idempotency_key, barbershop_id, payload_hash, appointment_id
    ) values (
      p_idempotency_key, p_barbershop_id, v_payload_hash, v_appointment_id
    );
  end if;

  return v_appointment_id;
end
$function$;

revoke all on function public.create_public_appointment(uuid, uuid, uuid, text, text, timestamptz, timestamptz, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.create_public_appointment(uuid, uuid, uuid, text, text, timestamptz, timestamptz, text, uuid)
  to service_role;

-- Visitante não enumera barbearias nem barbeiros. A leitura pública
-- passa pelas rotas do servidor, resolvidas pelo endereço do link.
drop policy if exists barbershops_public_read_active on public.barbershops;
drop policy if exists barbers_public_read_active on public.barbers;

revoke select on table public.barbers from anon;
revoke select (id, name, barbershop_id, active, photo_path, availability_mode, created_at, updated_at)
  on table public.barbers from anon;
revoke select (id, name, slug, phone, address, active, created_at, updated_at,
  logo_url, cover_image_url, description, instagram_url, whatsapp,
  primary_color, secondary_color, business_hours, slot_step_minutes)
  on table public.barbershops from anon;

notify pgrst, 'reload schema';

commit;
