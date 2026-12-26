-- 061: reserva atômica para desfazer cancelamento e para criar a
-- cobrança avulsa da diferença proporcional. Fixtures com rollback:
-- cancelamento agendado com provedor, upgrade pendente sem cobrança
-- ligada e parceira fundadora.
-- Rodar manualmente contra banco local descartável com migrações 001-061.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into public.barbershops(id,name,slug) values
  ('eeee0061-0000-4000-8000-000000000001','T61 undo','t61-undo'),
  ('eeee0061-0000-4000-8000-000000000002','T61 proration','t61-proration'),
  ('eeee0061-0000-4000-8000-000000000003','T61 founding','t61-founding');
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,
  asaas_subscription_id,cancel_at_period_end,cancellation_effective_at)
values ('eeee0061-0000-4000-8000-000000000001','essencial','active',
  now()-interval '10 days',now()+interval '20 days','pix','cus_t61_1',
  'sub_t61_1',true,now()+interval '20 days');
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,
  asaas_subscription_id,pending_plan_code,pending_plan_kind,
  pending_plan_effective_at,proration_amount_cents)
values ('eeee0061-0000-4000-8000-000000000002','essencial','active',
  now()-interval '15 days',now()+interval '15 days','pix','cus_t61_2',
  'sub_t61_2','equipe','upgrade_proration',now()+interval '15 days',1500);
insert into public.tenant_subscriptions(barbershop_id,plan_code,status)
values ('eeee0061-0000-4000-8000-000000000003','founding_partner','active');

-- Desfazer cancelamento: primeira reserva vence, segunda é recusada,
-- liberação permite tentar de novo e a gravação encerra a reserva.
select is(
  (public.billing_reserve_provider_operation(
    'eeee0061-0000-4000-8000-000000000001','undo_cancel','essencial','pix')
    ->>'reserved'),
  'true','primeira reserva de desfazer é concedida');
select throws_ok(
  $$select public.billing_reserve_provider_operation(
    'eeee0061-0000-4000-8000-000000000001','undo_cancel','essencial','pix')$$,
  'P0001','BILLING_SUBSCRIPTION_IN_PROGRESS',
  'segunda tentativa simultânea de desfazer é recusada');
select is(
  (public.billing_release_subscription_reservation(
    'eeee0061-0000-4000-8000-000000000001')->>'released'),
  'true','liberação apaga a reserva de desfazer');
select is(
  (public.billing_reserve_provider_operation(
    'eeee0061-0000-4000-8000-000000000001','undo_cancel','essencial','pix')
    ->>'operation'),
  'undo_cancel','reserva nova registra a operação');
select lives_ok(
  $$select public.billing_upsert_subscription(
    'eeee0061-0000-4000-8000-000000000001','essencial','active',null,null,
    now()-interval '10 days',now()+interval '20 days','pix','cus_t61_1',
    'sub_t61_1b')$$,
  'gravação da recorrência recriada');
select is(
  (select count(*) from public.billing_subscribe_reservations
   where barbershop_id='eeee0061-0000-4000-8000-000000000001'),
  0::bigint,'gravação encerra a reserva de desfazer');

-- Diferença proporcional: reserva antes de criar a cobrança, segunda
-- tentativa recusada, ligação encerra a reserva e não é sobrescrita.
select is(
  (public.billing_reserve_provider_operation(
    'eeee0061-0000-4000-8000-000000000002','proration','equipe','pix')
    ->>'reserved'),
  'true','primeira reserva da diferença é concedida');
select throws_ok(
  $$select public.billing_reserve_provider_operation(
    'eeee0061-0000-4000-8000-000000000002','proration','equipe','pix')$$,
  'P0001','BILLING_SUBSCRIPTION_IN_PROGRESS',
  'segunda tentativa simultânea da diferença é recusada');
select lives_ok(
  $$select public.billing_attach_proration_payment(
    'eeee0061-0000-4000-8000-000000000002','pay_t61_1',
    'https://www.asaas.com/i/t61')$$,
  'cobrança da diferença ligada');
select is(
  (select count(*) from public.billing_subscribe_reservations
   where barbershop_id='eeee0061-0000-4000-8000-000000000002'),
  0::bigint,'ligação encerra a reserva da diferença');
select throws_ok(
  $$select public.billing_attach_proration_payment(
    'eeee0061-0000-4000-8000-000000000002','pay_t61_2',null)$$,
  'P0001','BILLING_PENDING_PLAN_CHANGE',
  'segunda cobrança não sobrescreve a ligada');
select lives_ok(
  $$select public.billing_attach_proration_payment(
    'eeee0061-0000-4000-8000-000000000002','pay_t61_1',
    'https://www.asaas.com/i/t61')$$,
  'repetir a mesma ligação é inofensivo');
select throws_ok(
  $$select public.billing_reserve_provider_operation(
    'eeee0061-0000-4000-8000-000000000002','proration','equipe','pix')$$,
  'P0001','BILLING_PENDING_PLAN_CHANGE',
  'com cobrança ligada não reserva outra');

-- Fundadora e operação inválida continuam recusadas.
select throws_ok(
  $$select public.billing_reserve_provider_operation(
    'eeee0061-0000-4000-8000-000000000003','undo_cancel','essencial','pix')$$,
  'P0001','BILLING_FOUNDING_PARTNER','fundadora não reserva operação');
select throws_ok(
  $$select public.billing_reserve_provider_operation(
    'eeee0061-0000-4000-8000-000000000001','subscribe','essencial','pix')$$,
  'P0001','BILLING_SUBSCRIPTION_INVALID','operação fora da lista é recusada');
select is(
  has_function_privilege('authenticated',
    'public.billing_reserve_provider_operation(uuid,text,text,text)',
    'execute'),
  false,'reserva de operação é só do servidor');

select * from finish();
rollback;
