-- 056: teste de 14 dias na criação e parceiras fundadoras explícitas.
-- Rodar manualmente contra banco local descartável com migrações 001-056.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
create function pg_temp.trial_id(n integer) returns uuid language sql immutable as $$
  select ('eeee0056-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;

-- Fundadora explícita: ativa sem período, sem limite e sem cobrança.
insert into public.barbershops(id,name,slug)
values(pg_temp.trial_id(1),'Fundadora fixture','trial-056-1');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status)
values(pg_temp.trial_id(1),'founding_partner','active');
select is((select commercial_condition from private.resolve_tenant_entitlements(pg_temp.trial_id(1))),
  'active','fundadora explícita está ativa');
select ok((select can_accept_public_booking from private.resolve_tenant_entitlements(pg_temp.trial_id(1))),
  'fundadora aceita agendamento público');
insert into public.barbers(barbershop_id,name,active)
select pg_temp.trial_id(1),'Barbeiro '||n,true from generate_series(1,6) n;
select is((select count(*) from public.barbers where barbershop_id=pg_temp.trial_id(1) and active),
  6::bigint,'fundadora não tem limite de barbeiros');
select throws_ok($$select public.billing_cancel_subscription(pg_temp.trial_id(1))$$,
  'P0001','BILLING_FOUNDING_PARTNER','fundadora não é cancelada pelo fluxo do dono');

-- Teste nascido no cadastro: Essencial, limite de 2 desde já.
insert into public.barbershops(id,name,slug)
values(pg_temp.trial_id(2),'Teste fixture','trial-056-2');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status,trial_started_at,trial_ends_at)
values(pg_temp.trial_id(2),'essencial','trialing',now(),now()+interval '14 days');
select is((select commercial_condition from private.resolve_tenant_entitlements(pg_temp.trial_id(2))),
  'trial_valid','teste dentro da janela está válido');
insert into public.barbers(barbershop_id,name,active)
select pg_temp.trial_id(2),'Barbeiro '||n,true from generate_series(1,2) n;
select throws_ok($$insert into public.barbers(barbershop_id,name,active)
  values(pg_temp.trial_id(2),'Terceiro barbeiro',true)$$,
  'P0001','BILLING_BARBER_LIMIT_EXCEEDED','terceiro barbeiro no teste Essencial é recusado no banco');

-- Fim do teste: tolerância de 3 dias e depois bloqueio suave.
update public.tenant_subscriptions
set trial_started_at=now()-interval '15 days', trial_ends_at=now()-interval '1 day'
where barbershop_id=pg_temp.trial_id(2);
select is((select commercial_condition from private.resolve_tenant_entitlements(pg_temp.trial_id(2))),
  'past_due','teste vencido há 1 dia está na tolerância');
select ok((select can_create_internal_appointment from private.resolve_tenant_entitlements(pg_temp.trial_id(2))),
  'tolerância ainda cria agendamento');
update public.tenant_subscriptions
set trial_started_at=now()-interval '18 days', trial_ends_at=now()-interval '4 days'
where barbershop_id=pg_temp.trial_id(2);
select is((select commercial_condition from private.resolve_tenant_entitlements(pg_temp.trial_id(2))),
  'blocked','teste vencido há 4 dias está bloqueado');
select ok(not (select can_create_internal_appointment from private.resolve_tenant_entitlements(pg_temp.trial_id(2))),
  'bloqueio suave pausa agendamento novo');

-- Nenhuma barbearia da fixture fica sem estado comercial explícito.
select is((select count(*) from public.barbershops b
  where b.id in (pg_temp.trial_id(1),pg_temp.trial_id(2))
    and not exists (select 1 from public.tenant_subscriptions s where s.barbershop_id=b.id)),
  0::bigint,'toda barbearia tem estado comercial explícito');

select * from finish();
rollback;
