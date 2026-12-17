-- Etapa E3 (cobrança — telas do dono + bloqueio suave completo).
-- Reaproveita o estado efetivo/resolver da E1 (043) e a integração da E2
-- (044). Sem chaves Asaas nada muda: quem não tem assinatura continua
-- grandfather (unassigned) e agenda normalmente.
--
-- O que esta migração liga no banco:
--   1. Agendamento interno do dono e do barbeiro respeita o bloqueio suave
--      (booking público já respeitava via 042): tolerância (past_due)
--      agenda normalmente; blocked/canceled/pending recusam com
--      BILLING_SUBSCRIPTION_BLOCKED. Agenda continua visível e editar/
--      concluir/cancelar agendamento existente não é afetado.
--   2. get_tenant_subscription_access(): leitura mínima (estado efetivo +
--      pode agendar) para dono E barbeiro, sem expor plano/preço ao barbeiro.
--   3. Limite de barbeiros do plano no banco: cadastrar/reativar barbeiro
--      acima do limite recusa com BILLING_BARBER_LIMIT_EXCEEDED. Sem
--      assinatura (grandfather) ou plano legado sem limite: sem trava.
--      Barbeiro já ativo nunca é afetado por edição de nome/foto.
-- Aplicação remota manual, como as demais (depois de 043 e 044).

-- Agendamento interno do dono (030) + bloqueio suave (E3).
create or replace function public.create_owner_appointment(
  p_service_id uuid,
  p_barber_id uuid,
  p_client_name text,
  p_client_phone text,
  p_start_at timestamptz,
  p_notes text default null
)
returns uuid
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_barber public.barbers%rowtype;
  v_service public.services%rowtype;
  v_end_at timestamptz;
  v_id uuid;
  v_can_create boolean;
begin
  if auth.uid() is null then
    raise exception 'OWNER_APPOINTMENT_CREATE_UNAUTHENTICATED';
  end if;
  select p.* into v_profile from public.profiles p where p.id = auth.uid();
  if not found or v_profile.active is distinct from true
    or v_profile.role is distinct from 'owner' or v_profile.barbershop_id is null then
    raise exception 'OWNER_APPOINTMENT_CREATE_FORBIDDEN';
  end if;

  -- Same tenant -> barber protocol as 027, before reading catalogue snapshots.
  perform private.lock_barber_availability(v_profile.barbershop_id, array[p_barber_id]);
  select b.* into v_barber from public.barbers b
  where b.id = p_barber_id and b.barbershop_id = v_profile.barbershop_id and b.active is true;
  if not found then raise exception 'OWNER_APPOINTMENT_INVALID_BARBER'; end if;
  select s.* into v_service from public.services s
  where s.id = p_service_id and s.barbershop_id = v_profile.barbershop_id and s.active is true;
  if not found then raise exception 'OWNER_APPOINTMENT_INVALID_SERVICE'; end if;

  -- Preserve the owner/schema input contract, including formatted phones of 8-20 characters.
  if p_client_name is null or pg_catalog.char_length(p_client_name) not between 2 and 80
    or p_client_phone is null or pg_catalog.char_length(p_client_phone) not between 8 and 20
    or (p_notes is not null and pg_catalog.char_length(p_notes) > 500) then
    raise exception 'OWNER_APPOINTMENT_INVALID_INPUT';
  end if;

  v_end_at := private.validate_appointment_availability(
    v_profile.barbershop_id, v_barber.id, v_service.id, p_start_at);
  -- Bloqueio suave (E3): tolerância agenda; bloqueado/cancelado/pendente não.
  -- Avaliado depois dos locks/validações, como no booking público (042).
  select e.can_create_internal_appointment into v_can_create
  from private.resolve_tenant_entitlements(v_profile.barbershop_id) as e;
  if v_can_create is not true then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_BLOCKED';
  end if;

  begin
    insert into public.appointments (
      barbershop_id, barber_id, barber_name, service_id, service_type,
      service_value, commission_rate, client_name, client_phone,
      start_at, end_at, status, notes, financial_record_id
    ) values (
      v_profile.barbershop_id, v_barber.id, v_barber.name, v_service.id, v_service.name,
      v_service.price, v_service.commission_rate, p_client_name, p_client_phone,
      p_start_at, v_end_at, 'scheduled', p_notes, null
    ) returning id into v_id;
  exception when unique_violation or exclusion_violation then
    raise exception 'APPOINTMENT_ACTIVE_SLOT_CONFLICT';
  end;
  return v_id;
end;
$$;

-- Agendamento interno do barbeiro (027) + bloqueio suave (E3).
create or replace function public.create_barber_appointment(
  p_service_id uuid,
  p_client_name text,
  p_client_phone text,
  p_start_at timestamptz,
  p_notes text default null
)
returns table (
  id uuid,
  barbershop_id uuid,
  client_name text,
  barber_id uuid,
  barber_name text,
  service_id uuid,
  service_type text,
  start_at timestamptz,
  end_at timestamptz,
  status text
)
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_profile public.profiles%rowtype;
  v_barber public.barbers%rowtype;
  v_service public.services%rowtype;
  v_client_name text := pg_catalog.btrim(p_client_name);
  v_client_phone text := pg_catalog.regexp_replace(coalesce(p_client_phone, ''), '[^0-9]', '', 'g');
  v_notes text := nullif(pg_catalog.btrim(p_notes), '');
  v_end_at timestamptz;
  v_can_create boolean;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'BARBER_APPOINTMENT_UNAUTHENTICATED';
  end if;

  select p.*
    into v_profile
  from public.profiles as p
  where p.id = auth.uid();

  if not found
    or v_profile.active is distinct from true
    or v_profile.role is distinct from 'barber'
    or v_profile.barbershop_id is null
    or v_profile.barber_id is null
  then
    raise exception using errcode = 'P0001', message = 'BARBER_APPOINTMENT_FORBIDDEN';
  end if;

  perform private.lock_barber_availability(v_profile.barbershop_id, array[v_profile.barber_id]);

  select b.*
    into v_barber
  from public.barbers as b
  where b.id = v_profile.barber_id
    and b.barbershop_id = v_profile.barbershop_id
    and b.active is true;

  if not found then
    raise exception using errcode = 'P0001', message = 'BARBER_APPOINTMENT_INVALID_BARBER';
  end if;

  select s.*
    into v_service
  from public.services as s
  where s.id = p_service_id
    and s.barbershop_id = v_profile.barbershop_id
    and s.active is true;

  if not found then
    raise exception using errcode = 'P0001', message = 'BARBER_APPOINTMENT_INVALID_SERVICE';
  end if;

  if v_client_name is null
    or pg_catalog.length(v_client_name) not between 2 and 80
    or pg_catalog.length(v_client_phone) not between 10 and 11
    or (v_notes is not null and pg_catalog.length(v_notes) > 500)
  then
    raise exception using errcode = 'P0001', message = 'BARBER_APPOINTMENT_INVALID_INPUT';
  end if;

  if p_start_at is null or p_start_at <= pg_catalog.now() then
    raise exception using errcode = 'P0001', message = 'BARBER_APPOINTMENT_INVALID_TIME';
  end if;

  v_end_at := private.validate_appointment_availability(v_profile.barbershop_id,v_profile.barber_id,p_service_id,p_start_at);

  -- Bloqueio suave (E3): tolerância agenda; bloqueado/cancelado/pendente não.
  -- Avaliado depois dos locks/validações, como no booking público (042).
  select e.can_create_internal_appointment into v_can_create
  from private.resolve_tenant_entitlements(v_profile.barbershop_id) as e;
  if v_can_create is not true then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_BLOCKED';
  end if;

  begin
    return query
    insert into public.appointments as a (
      barbershop_id,
      client_name,
      client_phone,
      barber_id,
      barber_name,
      service_id,
      service_type,
      service_value,
      commission_rate,
      start_at,
      end_at,
      status,
      notes,
      financial_record_id
    ) values (
      v_profile.barbershop_id,
      v_client_name,
      v_client_phone,
      v_barber.id,
      v_barber.name,
      v_service.id,
      v_service.name,
      v_service.price,
      v_service.commission_rate,
      p_start_at,
      v_end_at,
      'scheduled',
      v_notes,
      null
    )
    returning
      a.id,
      a.barbershop_id,
      a.client_name,
      a.barber_id,
      a.barber_name,
      a.service_id,
      a.service_type,
      a.start_at,
      a.end_at,
      a.status;
  exception
    when unique_violation or exclusion_violation then
      raise exception using errcode = 'P0001', message = 'APPOINTMENT_ACTIVE_SLOT_CONFLICT';
  end;
end
$function$;

-- Leitura mínima de acesso (E3): dono ou barbeiro ativo da barbearia.
-- Tenant derivado de auth.uid()/perfil; sem plano, preço ou IDs do Asaas.
create function public.get_tenant_subscription_access()
returns table (
  effective_status text,
  can_create_new_appointments boolean,
  trial_ends_at timestamptz,
  grace_until timestamptz
)
language plpgsql stable security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_tenant_id uuid;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'TENANT_SUBSCRIPTION_ACCESS_FORBIDDEN';
  end if;

  select p.barbershop_id into v_tenant_id
  from public.profiles as p
  join public.barbershops as b on b.id = p.barbershop_id
  where p.id = v_user_id and p.active is true and p.role in ('owner', 'barber');

  if not found or v_tenant_id is null then
    raise exception using errcode = 'P0001', message = 'TENANT_SUBSCRIPTION_ACCESS_FORBIDDEN';
  end if;

  return query
  select
    private.effective_subscription_status(
      s.status, s.trial_started_at, s.trial_ends_at,
      s.current_period_ends_at, s.grace_until, v_now),
    private.effective_subscription_status(
      s.status, s.trial_started_at, s.trial_ends_at,
      s.current_period_ends_at, s.grace_until, v_now)
      in ('unassigned', 'trial', 'active', 'past_due'),
    s.trial_ends_at,
    case
      when s.grace_until is not null then s.grace_until
      when private.effective_subscription_status(
        s.status, s.trial_started_at, s.trial_ends_at,
        s.current_period_ends_at, s.grace_until, v_now) in ('past_due', 'blocked')
        then coalesce(s.current_period_ends_at, s.trial_ends_at) + interval '72 hours'
      else null
    end
  from (values (v_tenant_id)) as tenant(id)
  left join public.tenant_subscriptions as s on s.barbershop_id = tenant.id;
end;
$$;

revoke all on function public.get_tenant_subscription_access()
  from public, anon, authenticated, service_role;
grant execute on function public.get_tenant_subscription_access() to authenticated;

comment on function public.get_tenant_subscription_access() is
  'Dono/barbeiro ativo apenas; tenant derivado de auth.uid()/perfil. Só estado efetivo, pode-agendar e datas de teste/tolerância. Sem assinatura = unassigned (grandfather).';

-- Limite de barbeiros do plano (E3): vale ao cadastrar barbeiro ativo ou
-- reativar um inativo. Editar quem já está ativo na mesma barbearia nunca
-- trava (equipe legada acima do limite não quebra). Lock por barbearia
-- evita duas inserções simultâneas furarem o limite.
create function private.enforce_barber_plan_limit()
returns trigger
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_max_barbers integer;
  v_active_barbers integer;
begin
  if new.active is not true or new.barbershop_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.active is true
    and old.barbershop_id is not distinct from new.barbershop_id then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('billing:barbers:' || new.barbershop_id::text, 0));

  select pl.max_barbers into v_max_barbers
  from public.tenant_subscriptions as s
  join public.commercial_plans as pl on pl.code = s.plan_code
  where s.barbershop_id = new.barbershop_id;

  if not found or v_max_barbers is null then
    return new;
  end if;

  select pg_catalog.count(*)::integer into v_active_barbers
  from public.barbers as b
  where b.barbershop_id = new.barbershop_id
    and b.active is true
    and b.id is distinct from new.id;

  if v_active_barbers >= v_max_barbers then
    raise exception using errcode = 'P0001', message = 'BILLING_BARBER_LIMIT_EXCEEDED';
  end if;
  return new;
end;
$$;

revoke execute on function private.enforce_barber_plan_limit()
  from public, anon, authenticated, service_role;

create trigger barbers_billing_plan_limit_before
before insert or update of active, barbershop_id on public.barbers
for each row execute function private.enforce_barber_plan_limit();

comment on function private.enforce_barber_plan_limit() is
  'Limite de barbeiros ativos do plano ao cadastrar/reativar. Grandfather/plano sem limite não trava; barbeiro já ativo não é afetado.';

-- Verificação de ACL (mesmo padrão de 043/044).
select
  has_function_privilege('authenticated', 'public.get_tenant_subscription_access()', 'EXECUTE')
    as access_authenticated_execute,
  not has_function_privilege('anon', 'public.get_tenant_subscription_access()', 'EXECUTE')
    as access_anon_denied,
  has_function_privilege('authenticated', 'public.create_owner_appointment(uuid,uuid,text,text,timestamptz,text)', 'EXECUTE')
    as owner_writer_authenticated_execute,
  has_function_privilege('authenticated', 'public.create_barber_appointment(uuid,text,text,timestamptz,text)', 'EXECUTE')
    as barber_writer_authenticated_execute;
