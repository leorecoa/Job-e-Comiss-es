-- 057: reserva atômica da assinatura, unassigned sem acesso livre,
-- fundadora protegida na gravação e preço do plano para o webhook.
-- Rodar manualmente contra banco local descartável com migrações 001-057.
-- A concorrência real (duas transações) é provada pela chave primária da
-- reserva: a segunda inserção espera a primeira e encontra a reserva
-- vigente; aqui a sequência é exercitada na mesma transação.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);
create function pg_temp.reserva_id(n integer) returns uuid language sql immutable as $$
  select ('eeee0057-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;

-- Sem assinatura: sem acesso livre e com teto do Essencial.
insert into public.barbershops(id,name,slug)
values(pg_temp.reserva_id(1),'Sem assinatura fixture','reserva-057-1');
select is((select commercial_condition from private.resolve_tenant_entitlements(pg_temp.reserva_id(1))),
  'unassigned','sem assinatura continua unassigned');
select ok(not (select can_create_internal_appointment from private.resolve_tenant_entitlements(pg_temp.reserva_id(1))),
  'unassigned não cria agendamento interno');
select ok(not (select can_accept_public_booking from private.resolve_tenant_entitlements(pg_temp.reserva_id(1))),
  'unassigned não aceita agendamento público');
select is((select reason from private.resolve_tenant_entitlements(pg_temp.reserva_id(1))),
  'UNASSIGNED_NO_SUBSCRIPTION','motivo nomeia a ausência de assinatura');
insert into public.barbers(barbershop_id,name,active)
select pg_temp.reserva_id(1),'Barbeiro '||n,true from generate_series(1,2) n;
select throws_ok($$insert into public.barbers(barbershop_id,name,active)
  values(pg_temp.reserva_id(1),'Terceiro barbeiro',true)$$,
  'P0001','BILLING_BARBER_LIMIT_EXCEEDED','unassigned tem teto de 2 barbeiros');

-- Reserva: primeira vence, segunda simultânea é recusada, liberação e
-- expiração permitem tentar de novo.
select is((public.billing_reserve_subscription(pg_temp.reserva_id(1),'essencial','pix')->>'reserved'),
  'true','primeira reserva é concedida');
select throws_ok($$select public.billing_reserve_subscription(pg_temp.reserva_id(1),'essencial','pix')$$,
  'P0001','BILLING_SUBSCRIPTION_IN_PROGRESS','segunda reserva vigente é recusada');
select is((public.billing_release_subscription_reservation(pg_temp.reserva_id(1))->>'released'),
  'true','liberação apaga a reserva');
select is((public.billing_reserve_subscription(pg_temp.reserva_id(1),'equipe','credit_card')->>'reserved'),
  'true','após liberar, reserva nova é concedida');
update public.billing_subscribe_reservations
set reserved_at=now()-interval '20 minutes', expires_at=now()-interval '5 minutes'
where barbershop_id=pg_temp.reserva_id(1);
select is((public.billing_reserve_subscription(pg_temp.reserva_id(1),'essencial','pix')->>'plan_code'),
  'essencial','reserva vencida é assumida pela tentativa nova');

-- Gravação encerra a reserva e o preço do plano lê pelo id do provedor.
select is((public.billing_upsert_subscription(
  pg_temp.reserva_id(1),'equipe','pending',null,null,null,null,
  'pix','cus_057','sub_057')->>'plan_code'),
  'equipe','assinatura gravada no plano escolhido');
select is((select count(*) from public.billing_subscribe_reservations
  where barbershop_id=pg_temp.reserva_id(1)),
  0::bigint,'gravação apaga a reserva na mesma transação');
select is((public.billing_subscription_plan_price('sub_057')->>'price_cents'),
  '7990','preço do plano da assinatura é o do Equipe');
select is(public.billing_subscription_plan_price('sub_desconhecida'),
  null::jsonb,'assinatura desconhecida retorna null');
select throws_ok($$select public.billing_reserve_subscription(pg_temp.reserva_id(1),'essencial','pix')$$,
  'P0001','BILLING_SUBSCRIPTION_EXISTS','quem já assina não reserva de novo');

-- Fundadora: reserva e gravação recusadas, acesso e limite intactos.
insert into public.barbershops(id,name,slug)
values(pg_temp.reserva_id(2),'Fundadora fixture','reserva-057-2');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status)
values(pg_temp.reserva_id(2),'founding_partner','active');
select throws_ok($$select public.billing_reserve_subscription(pg_temp.reserva_id(2),'essencial','pix')$$,
  'P0001','BILLING_FOUNDING_PARTNER','fundadora não reserva assinatura');
select throws_ok($$select public.billing_upsert_subscription(
  pg_temp.reserva_id(2),'essencial','pending',null,null,null,null,
  'pix','cus_057b','sub_057b')$$,
  'P0001','BILLING_FOUNDING_PARTNER','fundadora não é convertida pela gravação');
select ok((select can_accept_public_booking from private.resolve_tenant_entitlements(pg_temp.reserva_id(2))),
  'fundadora continua aceitando agendamento público');
insert into public.barbers(barbershop_id,name,active)
select pg_temp.reserva_id(2),'Barbeiro '||n,true from generate_series(1,6) n;
select is((select count(*) from public.barbers where barbershop_id=pg_temp.reserva_id(2) and active),
  6::bigint,'fundadora continua sem limite de barbeiros');

select * from finish();
rollback;
