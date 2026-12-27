-- Agenda, clientes e catálogo: correções de auditoria.
-- 1. Concluir/marcar falta em agendamento futuro é bloqueado no banco
--    (não libera o horário nem lança financeiro antes da hora).
-- 2. Editar agendamento mantendo o horário corrige barbeiro/serviço em
--    passado/cancelado sem exigir horário futuro; cancelar com
--    barbeiro/serviço inativo continua possível; reativar cancelado
--    passa pela validação de disponibilidade quando o horário é futuro.
-- 3. Snapshots de update_owner_appointment derivados no servidor.
-- 4. Agendamento público com antecedência mínima de 30 minutos e
--    horizonte máximo de 60 dias, na oferta e na criação.
-- 5. Desativar barbeiro/serviço com agendamentos futuros recusa com
--    código claro, sem abort genérico da guarda de configuração.
-- 6. commission_rate de services só é lida pelo dono, via RPC interna;
--    barbeiro recebe a taxa nula e a coluna sai da leitura direta.
-- Aplicação remota manual, com backup lógico antes, como as demais.
-- Código publicado antes desta migração degrada com segurança: a tela
-- já bloqueia concluir/falta futuro e a leitura de serviços cai para a
-- consulta direta anterior enquanto a RPC interna não existe.

create or replace function private.enforce_appointment_availability()
returns trigger language plpgsql volatile security definer set search_path = pg_catalog
as $$
declare v_expected timestamptz; v_temporal boolean;
begin
  if tg_op='DELETE' then
    perform private.lock_barber_availability(old.barbershop_id,array[old.barber_id]);
    return old;
  end if;
  if tg_op='UPDATE' then
    perform private.lock_availability_tenants(array[old.barbershop_id,new.barbershop_id]);
    perform private.lock_barber_availability(old.barbershop_id,array[old.barber_id,new.barber_id]);
  end if;
  perform private.lock_barber_availability(new.barbershop_id,array[new.barber_id]);
  if tg_op='UPDATE' then
    if old.status='completed' or old.financial_record_id is not null
      or exists(select 1 from public.financial_records f where f.appointment_id=old.id) then
      if row(new.barbershop_id,new.barber_id,new.barber_name,new.service_id,new.service_type,
        new.service_value,new.commission_rate,new.start_at,new.end_at)
        is distinct from row(old.barbershop_id,old.barber_id,old.barber_name,old.service_id,old.service_type,
        old.service_value,old.commission_rate,old.start_at,old.end_at)
        or (old.status='completed' and new.status is distinct from 'completed')
        or (new.status in ('scheduled','confirmed') and new.status is distinct from old.status) then
        raise exception 'APPOINTMENT_HISTORY_PROTECTED';
      end if;
    end if;
    v_temporal := row(new.barbershop_id,new.barber_id,new.service_id,new.start_at,new.end_at)
      is distinct from row(old.barbershop_id,old.barber_id,old.service_id,old.start_at,old.end_at);
  else
    v_temporal := true;
  end if;
  if v_temporal then
    select new.start_at+pg_catalog.make_interval(mins=>s.duration_minutes) into v_expected
    from public.services s where s.id=new.service_id and s.barbershop_id=new.barbershop_id;
    if not found then raise exception 'APPOINTMENT_INVALID_SERVICE'; end if;
    if new.end_at is distinct from v_expected then raise exception 'APPOINTMENT_DURATION_MISMATCH'; end if;
  end if;
  -- Concluir/marcar falta antes do início liberaria o horário futuro e
  -- lançaria financeiro cedo demais: transição bloqueada no banco.
  if new.status in ('completed','no_show') and new.start_at > pg_catalog.now()
    and (tg_op='INSERT' or old.status in ('scheduled','confirmed')) then
    raise exception 'APPOINTMENT_FUTURE_STATUS_CHANGE';
  end if;
  -- Mover agendamento futuro ativo para o passado não é correção: é
  -- remarcação inválida. Correção de barbeiro/serviço mantendo o
  -- horário passado/cancelado não consome horário futuro e não passa
  -- pela validação de disponibilidade (que exige início futuro).
  if tg_op='UPDATE' and new.status in ('scheduled','confirmed')
    and old.start_at > pg_catalog.now() and new.start_at <= pg_catalog.now()
    and new.start_at is distinct from old.start_at then
    raise exception 'APPOINTMENT_INVALID_TIME';
  end if;
  if new.status in ('scheduled','confirmed') and new.start_at > pg_catalog.now() and
    (v_temporal or (tg_op='UPDATE' and old.status not in ('scheduled','confirmed'))) then
    v_expected := private.validate_appointment_availability(
      new.barbershop_id,new.barber_id,new.service_id,new.start_at,new.id);
    if new.end_at is distinct from v_expected then raise exception 'APPOINTMENT_DURATION_MISMATCH'; end if;
  end if;
  return new;
end;
$$;


create or replace function public.update_owner_appointment(
  p_appointment_id uuid,
  p_client_name text,
  p_client_phone text,
  p_barber_id uuid,
  p_barber_name text,
  p_service_id uuid,
  p_service_type text,
  p_service_value numeric,
  p_commission_rate numeric,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_status text,
  p_notes text
)
returns table (
  id uuid,
  barbershop_id uuid,
  client_name text,
  client_phone text,
  barber_id uuid,
  barber_name text,
  service_id uuid,
  service_type text,
  service_value numeric,
  commission_rate numeric,
  start_at timestamptz,
  end_at timestamptz,
  status text,
  notes text,
  financial_record_id text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_profile public.profiles%rowtype;
  v_current public.appointments%rowtype;
  v_barber public.barbers%rowtype;
  v_service public.services%rowtype;
  v_future_active boolean;
  v_barber_name text;
  v_service_type text;
  v_service_value numeric;
  v_commission_rate numeric;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'OWNER_APPOINTMENT_UPDATE_UNAUTHENTICATED';
  end if;

  select p.*
    into v_profile
  from public.profiles as p
  where p.id = auth.uid();

  if not found
    or v_profile.active is distinct from true
    or v_profile.role is distinct from 'owner'
    or v_profile.barbershop_id is null
  then
    raise exception using errcode = 'P0001', message = 'OWNER_APPOINTMENT_UPDATE_FORBIDDEN';
  end if;

  perform private.lock_availability_tenants(array[v_profile.barbershop_id]);
  select a.* into v_current from public.appointments a
    where a.id=p_appointment_id and a.barbershop_id=v_profile.barbershop_id;
  if not found then raise exception 'OWNER_APPOINTMENT_NOT_FOUND'; end if;
  perform private.lock_barber_availability(v_profile.barbershop_id,array[v_current.barber_id,p_barber_id]);
  -- The tenant gate was acquired before reading OLD and before any row lock.
  perform 1 from public.appointments a where a.id=p_appointment_id for update;

  select b.* into v_barber from public.barbers as b
  where b.id = p_barber_id and b.barbershop_id = v_profile.barbershop_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'OWNER_APPOINTMENT_INVALID_BARBER';
  end if;

  select s.* into v_service from public.services as s
  where s.id = p_service_id and s.barbershop_id = v_profile.barbershop_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'OWNER_APPOINTMENT_INVALID_SERVICE';
  end if;

  if p_status not in ('scheduled','confirmed','completed','cancelled','no_show')
    or p_client_name is null or pg_catalog.char_length(pg_catalog.btrim(p_client_name)) not between 2 and 80
    or (p_notes is not null and pg_catalog.char_length(p_notes) > 500) then
    raise exception using errcode = 'P0001', message = 'OWNER_APPOINTMENT_INVALID_INPUT';
  end if;
  -- Telefone novo precisa ser brasileiro válido (DDD + número, celular
  -- com 9); telefone legado inalterado não bloqueia cancelar/editar.
  if p_client_phone is distinct from v_current.client_phone
    and pg_catalog.regexp_replace(coalesce(p_client_phone,''), '[^0-9]', '', 'g')
      !~ '^[1-9][0-9](9[0-9]{8}|[0-9]{8})$' then
    raise exception using errcode = 'P0001', message = 'OWNER_APPOINTMENT_INVALID_INPUT';
  end if;

  if p_status = 'no_show' and v_current.status in ('scheduled','confirmed')
    and v_current.start_at > pg_catalog.now() then
    raise exception using errcode = 'P0001', message = 'APPOINTMENT_FUTURE_NO_SHOW';
  end if;
  if p_status = 'completed' and v_current.status <> 'completed' then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_COMPLETION_REQUIRED';
  end if;

  v_future_active := p_status in ('scheduled','confirmed') and p_start_at > pg_catalog.now();
  -- Barbeiro/serviço inativo: cancelar e corrigir passado/cancelado
  -- continua possível; ocupar horário futuro com inativo, não.
  if v_future_active and v_barber.active is distinct from true
    and (p_barber_id is distinct from v_current.barber_id
      or v_current.status not in ('scheduled','confirmed')) then
    raise exception using errcode = 'P0001', message = 'OWNER_APPOINTMENT_INVALID_BARBER';
  end if;
  if v_future_active and v_service.active is distinct from true
    and (p_service_id is distinct from v_current.service_id
      or v_current.status not in ('scheduled','confirmed')) then
    raise exception using errcode = 'P0001', message = 'OWNER_APPOINTMENT_INVALID_SERVICE';
  end if;

  -- Snapshots derivados no servidor: trocar barbeiro/serviço grava nome,
  -- preço e comissão do catálogo; manter os mesmos preserva o histórico.
  -- Valores enviados pelo cliente (p_barber_name etc.) são ignorados.
  v_barber_name := case when p_barber_id is distinct from v_current.barber_id
    then v_barber.name else v_current.barber_name end;
  if p_service_id is distinct from v_current.service_id then
    v_service_type := v_service.name;
    v_service_value := v_service.price;
    v_commission_rate := v_service.commission_rate;
  else
    v_service_type := v_current.service_type;
    v_service_value := v_current.service_value;
    v_commission_rate := v_current.commission_rate;
  end if;

  return query
  update public.appointments as a
  set client_name = pg_catalog.btrim(p_client_name),
      client_phone = p_client_phone,
      barber_id = p_barber_id,
      barber_name = v_barber_name,
      service_id = p_service_id,
      service_type = v_service_type,
      service_value = v_service_value,
      commission_rate = v_commission_rate,
      start_at = p_start_at,
      end_at = p_end_at,
      status = p_status,
      notes = p_notes
  where a.id = p_appointment_id
    and a.barbershop_id = v_profile.barbershop_id
  returning
    a.id, a.barbershop_id, a.client_name, a.client_phone, a.barber_id,
    a.barber_name, a.service_id, a.service_type, a.service_value,
    a.commission_rate, a.start_at, a.end_at, a.status, a.notes,
    a.financial_record_id, a.created_at, a.updated_at;

  if not found then
    raise exception using errcode = 'P0001', message = 'OWNER_APPOINTMENT_NOT_FOUND';
  end if;
end
$function$;


create or replace function public.complete_appointment_with_financial_record(p_appointment_id uuid)
returns table (appointment_id uuid, financial_record_id uuid)
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_appointment public.appointments%rowtype;
  v_financial_record_id uuid;
  v_commission_rate numeric(5,2);
  v_commission_value numeric(10,2);
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_COMPLETION_UNAUTHENTICATED';
  end if;

  select p.*
    into v_profile
  from public.profiles as p
  where p.id = auth.uid();

  if not found
    or v_profile.role is distinct from 'owner'
    or v_profile.active is distinct from true
    or v_profile.barbershop_id is null
  then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_COMPLETION_FORBIDDEN';
  end if;

  perform private.lock_availability_tenants(array[v_profile.barbershop_id]);
  select a.* into v_appointment from public.appointments a
  where a.id=p_appointment_id and a.barbershop_id=v_profile.barbershop_id;
  if not found then raise exception 'FINANCIAL_COMPLETION_APPOINTMENT_NOT_FOUND'; end if;
  perform private.lock_barber_availability(v_profile.barbershop_id,array[v_appointment.barber_id]);

  select a.*
    into v_appointment
  from public.appointments as a
  where a.id = p_appointment_id
  for update;

  if not found
    or v_appointment.barbershop_id is distinct from v_profile.barbershop_id
  then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_COMPLETION_APPOINTMENT_NOT_FOUND';
  end if;

  if v_appointment.status in ('cancelled', 'no_show') then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_COMPLETION_INVALID_STATUS';
  end if;

  select fr.id
    into v_financial_record_id
  from public.financial_records as fr
  where fr.appointment_id = v_appointment.id;

  if v_financial_record_id is not null then
    if v_appointment.status <> 'completed'
      or v_appointment.financial_record_id is distinct from v_financial_record_id::text
    then
      update public.appointments as a
      set status = 'completed', financial_record_id = v_financial_record_id::text
      where a.id = v_appointment.id;
    end if;

    return query select v_appointment.id, v_financial_record_id;
    return;
  end if;

  if v_appointment.status not in ('scheduled', 'confirmed', 'completed') then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_COMPLETION_INVALID_STATUS';
  end if;

  if v_appointment.status in ('scheduled', 'confirmed')
    and v_appointment.start_at > pg_catalog.now() then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_COMPLETION_FUTURE_APPOINTMENT';
  end if;

  v_commission_rate := coalesce(
    v_appointment.commission_rate,
    (select s.commission_rate from public.services as s where s.id = v_appointment.service_id),
    0
  );
  v_commission_value := case
    when lower(v_appointment.service_type) = 'produto' then 0
    else round(v_appointment.service_value * v_commission_rate / 100, 2)
  end;

  insert into public.financial_records (
    appointment_id, barbershop_id, barber_id, service_id, service_type,
    service_value, commission_rate, commission_value, completed_at
  ) values (
    v_appointment.id, v_appointment.barbershop_id, v_appointment.barber_id,
    v_appointment.service_id, v_appointment.service_type, v_appointment.service_value,
    v_commission_rate, v_commission_value, now()
  )
  returning id into v_financial_record_id;

  update public.appointments as a
  set status = 'completed', financial_record_id = v_financial_record_id::text
  where a.id = v_appointment.id;

  return query select v_appointment.id, v_financial_record_id;
end;
$$;


create or replace function public.create_public_appointment(
  p_barbershop_id uuid,
  p_barber_id uuid,
  p_service_id uuid,
  p_client_name text,
  p_client_phone text,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_notes text default null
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
begin
  if p_barbershop_id is null or not exists (
    select 1 from public.barbershops as bs
    where bs.id = p_barbershop_id and bs.active = true
  ) then
    raise exception using errcode = 'P0001', message = 'PUBLIC_APPOINTMENT_INVALID_TENANT';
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

  return v_appointment_id;
end
$function$;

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
  select b.id into v_tenant from public.barbershops b
  where b.slug = pg_catalog.lower(pg_catalog.btrim(p_slug)) and b.active is true;
  if not found then
    raise exception using errcode = '22023', message = 'PUBLIC_AVAILABILITY_INVALID_TENANT';
  end if;
  -- Mesma antecedência mínima (30 min) e horizonte máximo (60 dias)
  -- da criação pública: a tela não oferece o que a reserva recusaria.
  return query select s.start_at, s.end_at
  from private.get_availability_slots(v_tenant, p_service_id, p_barber_id, p_local_date, null) s
  where s.start_at >= pg_catalog.now() + interval '30 minutes'
    and s.start_at <= pg_catalog.now() + interval '60 days';
end;
$$;


create function private.guard_catalog_deactivation()
returns trigger language plpgsql volatile security definer set search_path = pg_catalog
as $$
begin
  if tg_op = 'UPDATE' and old.active is true and new.active is false then
    if tg_table_name = 'barbers' and exists (
      select 1 from public.appointments a
      where a.barbershop_id = new.barbershop_id and a.barber_id = new.id
        and a.status in ('scheduled','confirmed') and a.start_at > pg_catalog.now()
    ) then
      raise exception using errcode = 'P0001', message = 'CATALOG_BARBER_FUTURE_APPOINTMENTS';
    end if;
    if tg_table_name = 'services' and exists (
      select 1 from public.appointments a
      where a.barbershop_id = new.barbershop_id and a.service_id = new.id
        and a.status in ('scheduled','confirmed') and a.start_at > pg_catalog.now()
    ) then
      raise exception using errcode = 'P0001', message = 'CATALOG_SERVICE_FUTURE_APPOINTMENTS';
    end if;
  end if;
  return new;
end;
$$;

create trigger barbers_catalog_deactivation_before
before update of active on public.barbers
for each row execute function private.guard_catalog_deactivation();

create trigger services_catalog_deactivation_before
before update of active on public.services
for each row execute function private.guard_catalog_deactivation();

revoke all on function private.guard_catalog_deactivation()
  from public, anon, authenticated, service_role;

create function public.get_internal_services(p_include_inactive boolean default false)
returns table (
  id uuid,
  name text,
  barbershop_id uuid,
  price numeric,
  duration_minutes integer,
  commission_rate numeric,
  active boolean
)
language plpgsql stable security definer set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'INTERNAL_SERVICES_UNAUTHENTICATED';
  end if;
  select p.* into v_profile from public.profiles p where p.id = auth.uid();
  if not found or v_profile.active is distinct from true
    or v_profile.role not in ('owner','barber') or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'INTERNAL_SERVICES_FORBIDDEN';
  end if;
  return query
  select s.id, s.name, s.barbershop_id, s.price, s.duration_minutes,
    case when v_profile.role = 'owner' then s.commission_rate else null end,
    s.active
  from public.services s
  where s.barbershop_id = v_profile.barbershop_id
    and (s.active is true or (p_include_inactive and v_profile.role = 'owner'))
  order by s.name, s.id;
end;
$$;

revoke all on function public.get_internal_services(boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.get_internal_services(boolean) to authenticated;

comment on function public.get_internal_services(boolean) is
  'Catálogo interno da barbearia da sessão; commission_rate somente para o dono.';

-- Leitura direta da tabela sem a coluna de comissão. Escrita do dono
-- (insert/update/delete pelas políticas existentes) não muda; o
-- retorno dessas escritas usa só colunas liberadas.
revoke select on table public.services from authenticated;
grant select (id, name, barbershop_id, price, duration_minutes, active, created_at, updated_at)
  on table public.services to authenticated;

notify pgrst, 'reload schema';
