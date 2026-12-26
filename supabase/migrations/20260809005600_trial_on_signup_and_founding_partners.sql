-- 056: teste de 14 dias na criação da barbearia e parceiras fundadoras
-- explícitas.
--
-- Até aqui, ausência de linha em tenant_subscriptions significava uso
-- gratuito sem prazo (grandfather), inclusive para barbearia nova. A partir
-- desta migração:
-- - barbearias existentes até o corte da decisão comercial (2026-12-26
--   06:39 America/Sao_Paulo) são registradas como parceiras fundadoras:
--   plano founding_partner, status active sem período, sem limite de
--   barbeiros e sem cobrança, até ato administrativo explícito;
-- - barbearia criada depois do corte e ainda sem assinatura recebe o teste
--   do plano Essencial contado da própria criação;
-- - barbearia nova nasce em teste de 14 dias no plano Essencial, com o
--   limite de barbeiros do plano valendo desde o cadastro. Fim do teste
--   entra na tolerância de 3 dias e depois no bloqueio suave já existente.
-- Nenhuma cobrança é criada aqui e nenhum dado de pagamento é tocado.

begin;

do $preconditions$
begin
  if not exists (
    select 1 from public.commercial_plans
    where code = 'essencial' and price_cents = 4990
      and max_barbers = 2 and trial_days = 14
  ) then
    raise exception using errcode = 'P0001',
      message = 'TRIAL_ON_SIGNUP_ESSENCIAL_PLAN_DIVERGENT';
  end if;
  if not exists (
    select 1 from public.commercial_plans
    where code = 'founding_partner' and price_cents is null
      and max_barbers is null and trial_days is null
  ) then
    raise exception using errcode = 'P0001',
      message = 'TRIAL_ON_SIGNUP_FOUNDING_PLAN_DIVERGENT';
  end if;
end
$preconditions$;

-- Parceiras fundadoras: quem já estava dentro até o corte fica grátis de
-- forma explícita, nunca por ausência de assinatura.
insert into public.tenant_subscriptions (barbershop_id, plan_code, status)
select b.id, 'founding_partner', 'active'
from public.barbershops as b
where b.created_at < timestamptz '2026-12-26 06:39:00-03'
on conflict (barbershop_id) do nothing;

-- Janela entre a decisão e esta migração: teste contado da criação, para
-- ninguém virar fundadora por acidente nem ficar sem estado comercial.
insert into public.tenant_subscriptions (
  barbershop_id, plan_code, status, trial_started_at, trial_ends_at
)
select b.id, 'essencial', 'trialing', b.created_at,
  b.created_at + pg_catalog.make_interval(days => pl.trial_days)
from public.barbershops as b
join public.commercial_plans as pl on pl.code = 'essencial'
where b.created_at >= timestamptz '2026-12-26 06:39:00-03'
on conflict (barbershop_id) do nothing;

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
     or v_slug is null
     or v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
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
 SET search_path TO 'pg_catalog'
AS $function$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_row public.tenant_subscriptions%rowtype;
begin
  if exists (
    select 1 from public.tenant_subscriptions as s
    where s.barbershop_id = p_barbershop_id and s.plan_code = 'founding_partner'
  ) then
    raise exception using errcode = 'P0001', message = 'BILLING_FOUNDING_PARTNER';
  end if;

  if p_barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;

  update public.tenant_subscriptions as s
  set status = 'canceled',
      canceled_at = coalesce(s.canceled_at, v_now),
      data_retention_until = coalesce(s.canceled_at, v_now) + interval '30 days',
      grace_until = null,
      updated_at = v_now
  where s.barbershop_id = p_barbershop_id
  returning s.* into v_row;

  if not found then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_NOT_FOUND';
  end if;

  return pg_catalog.jsonb_build_object(
    'status', v_row.status,
    'plan_code', v_row.plan_code,
    'canceled_at', v_row.canceled_at,
    'data_retention_until', v_row.data_retention_until
  );
end;
$function$;


do $verification$
declare
  v_without_subscription integer;
begin
  select pg_catalog.count(*)::integer into v_without_subscription
  from public.barbershops as b
  where not exists (
    select 1 from public.tenant_subscriptions as s
    where s.barbershop_id = b.id
  );
  if v_without_subscription <> 0 then
    raise exception using errcode = 'P0001',
      message = 'TRIAL_ON_SIGNUP_SHOPS_WITHOUT_SUBSCRIPTION';
  end if;
end
$verification$;

comment on table public.tenant_subscriptions is
  'One commercial current-state record per tenant. New tenants start a 14-day Essencial trial at creation (056); founding partners are explicit founding_partner/active rows without charge or barber limit. Missing row is an anomaly, not free access.';

commit;
