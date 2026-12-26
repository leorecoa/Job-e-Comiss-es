-- 059: troca proporcional/agendada e cancelamento no fim do período.
-- Fixtures com rollback: upgrade Essencial no meio do ciclo, downgrade
-- Equipe, cancelamento ativo, cancelamento em teste e fundadora.
-- Rodar manualmente contra banco local descartável com migrações 001-059.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into public.barbershops(id,name,slug,operational_timezone,slot_step_minutes,business_hours)
select id,name,slug,'UTC',30,jsonb_object_agg(d,jsonb_build_object('active',true,'open','09:00','close','18:00'))
from (values
  ('eeee0059-0000-4000-8000-000000000001'::uuid,'T59 upgrade','t59-upgrade'),
  ('eeee0059-0000-4000-8000-000000000002'::uuid,'T59 downgrade','t59-downgrade'),
  ('eeee0059-0000-4000-8000-000000000003'::uuid,'T59 cancel','t59-cancel'),
  ('eeee0059-0000-4000-8000-000000000004'::uuid,'T59 trial','t59-trial'),
  ('eeee0059-0000-4000-8000-000000000005'::uuid,'T59 founding','t59-founding')
) shops(id,name,slug)
cross join unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) d
group by id,name,slug;

insert into public.barbers(id,name,barbershop_id,active) values
  ('eeee0059-0000-4000-8000-000000000011','Barber 1','eeee0059-0000-4000-8000-000000000001',true),
  ('eeee0059-0000-4000-8000-000000000012','Barber 2','eeee0059-0000-4000-8000-000000000001',true),
  ('eeee0059-0000-4000-8000-000000000013','Barber 3','eeee0059-0000-4000-8000-000000000002',true),
  ('eeee0059-0000-4000-8000-000000000014','Barber 4','eeee0059-0000-4000-8000-000000000002',true);

-- Upgrade: ciclo de 30 dias, metade restante, diferença de R$ 30,00.
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,asaas_subscription_id)
values ('eeee0059-0000-4000-8000-000000000001','essencial','active',
  now()-interval '15 days',now()+interval '15 days','pix','cus_t59_1','sub_t59_1');
-- Downgrade: Equipe vigente até a renovação.
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,asaas_subscription_id)
values ('eeee0059-0000-4000-8000-000000000002','equipe','active',
  now()-interval '15 days',now()+interval '15 days','pix','cus_t59_2','sub_t59_2');
-- Cancelamento com período pago restante.
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,asaas_subscription_id)
values ('eeee0059-0000-4000-8000-000000000003','essencial','active',
  now()-interval '20 days',now()+interval '10 days','pix','cus_t59_3','sub_t59_3');
-- Cancelamento em teste.
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,trial_started_at,trial_ends_at)
values ('eeee0059-0000-4000-8000-000000000004','essencial','trialing',
  now()-interval '4 days',now()+interval '10 days');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status)
values ('eeee0059-0000-4000-8000-000000000005','founding_partner','active');

-- Upgrade agenda sem liberar o plano maior nem o teto dele.
select is(
  (public.billing_schedule_plan_change(
    'eeee0059-0000-4000-8000-000000000001','equipe')->>'pending_plan_kind'),
  'upgrade_proration','upgrade agendado');
select ok(
  (select proration_amount_cents between 1490 and 1500
   from public.tenant_subscriptions
   where barbershop_id='eeee0059-0000-4000-8000-000000000001'),
  'diferenca proporcional de metade do ciclo');
select is(
  (select plan_code from public.tenant_subscriptions
   where barbershop_id='eeee0059-0000-4000-8000-000000000001'),
  'essencial','plano atual vale ate pagar a diferenca');
select throws_ok(
  $$insert into public.barbers(name,barbershop_id,active)
    values ('Terceiro','eeee0059-0000-4000-8000-000000000001',true)$$,
  'P0001','BILLING_BARBER_LIMIT_EXCEEDED','teto do Essencial ate pagar');
select lives_ok(
  $$select public.billing_attach_proration_payment(
    'eeee0059-0000-4000-8000-000000000001','pay_t59_proration',
    'https://www.asaas.com/i/t59')$$,
  'cobrança avulsa ligada ao upgrade');
select is(
  (public.billing_apply_proration_payment(
    'evt_t59_wrong','PAYMENT_CONFIRMED','pay_t59_proration',100,
    (now()+interval '15 days')::date)->>'result'),
  'ignored_value_mismatch','valor abaixo da diferenca nao libera');
select is(
  (select plan_code from public.tenant_subscriptions
   where barbershop_id='eeee0059-0000-4000-8000-000000000001'),
  'essencial','sem liberacao com valor errado');
select is(
  (public.billing_apply_proration_payment(
    'evt_t59_paid','PAYMENT_CONFIRMED','pay_t59_proration',1500,
    (now()+interval '15 days')::date)->>'result'),
  'processed','diferenca paga processada');
select is(
  (select plan_code from public.tenant_subscriptions
   where barbershop_id='eeee0059-0000-4000-8000-000000000001'),
  'equipe','plano maior libera apos pagamento');
select is(
  (public.billing_apply_proration_payment(
    'evt_t59_paid','PAYMENT_CONFIRMED','pay_t59_proration',1500,
    (now()+interval '15 days')::date)->>'result'),
  'duplicate','evento repetido nao libera duas vezes');
select lives_ok(
  $$insert into public.barbers(name,barbershop_id,active)
    values ('Terceiro','eeee0059-0000-4000-8000-000000000001',true)$$,
  'teto do Equipe apos pagamento');

-- Downgrade agenda para a renovação sem perder o teto atual.
select is(
  (public.billing_schedule_plan_change(
    'eeee0059-0000-4000-8000-000000000002','essencial')->>'pending_plan_kind'),
  'downgrade_renewal','downgrade agendado');
select is(
  (select plan_code from public.tenant_subscriptions
   where barbershop_id='eeee0059-0000-4000-8000-000000000002'),
  'equipe','plano atual vale ate a renovacao');
select lives_ok(
  $$insert into public.barbers(name,barbershop_id,active)
    values ('Quinto','eeee0059-0000-4000-8000-000000000002',true)$$,
  'teto do Equipe no ciclo pago');
select is(
  private.effective_plan_code('equipe','essencial','downgrade_renewal',
    now()+interval '15 days',now()+interval '16 days'),
  'essencial','plano menor vale da renovacao em diante');
select is(
  (public.billing_subscription_expected_price(
    'sub_t59_2',(now()+interval '15 days')::date)->>'price_cents')::integer,
  4990,'renovacao espera preco do plano menor');
select is(
  (public.billing_subscription_expected_price(
    'sub_t59_2',(now()-interval '1 day')::date)->>'price_cents')::integer,
  7990,'ciclo atual espera preco cheio');

-- Cancelamento mantém acesso até o fim do período pago.
select is(
  (public.billing_schedule_cancellation(
    'eeee0059-0000-4000-8000-000000000003')->>'cancel_at_period_end')::boolean,
  true,'cancelamento agendado');
select is(
  (select status from public.tenant_subscriptions
   where barbershop_id='eeee0059-0000-4000-8000-000000000003'),
  'active','acesso mantido no periodo pago');
select is(
  private.effective_subscription_status('active',null,null,
    now()+interval '10 days',now()+interval '13 days',now()),
  'active','ativo antes do fim do periodo');
select is(
  private.effective_subscription_status('active',null,null,
    now()-interval '1 day',now()+interval '2 days',now()),
  'past_due','tolerancia depois do fim do periodo');
select is(
  private.effective_subscription_status('active',null,null,
    now()-interval '4 days',now()-interval '1 day',now()),
  'blocked','bloqueio depois da tolerancia');
select is(
  (public.billing_apply_webhook_event(
    'evt_t59_deleted','SUBSCRIPTION_DELETED','sub_t59_3',
    'eeee0059-0000-4000-8000-000000000003',null)->>'result'),
  'processed_noop','exclusao no provedor nao antecipa o fim');
select is(
  (select status from public.tenant_subscriptions
   where barbershop_id='eeee0059-0000-4000-8000-000000000003'),
  'active','status mantido apos exclusao no provedor');

-- Cancelamento em teste mantém até o fim do teste e pode desfazer.
select is(
  (public.billing_schedule_cancellation(
    'eeee0059-0000-4000-8000-000000000004')->>'status'),
  'trialing','teste mantido apos cancelar');
select is(
  (public.billing_unschedule_cancellation(
    'eeee0059-0000-4000-8000-000000000004')->>'cancel_at_period_end')::boolean,
  false,'cancelamento desfeito no teste');

-- Fundadora fora de troca e cancelamento por este caminho.
select throws_ok(
  $$select public.billing_schedule_plan_change(
    'eeee0059-0000-4000-8000-000000000005','equipe')$$,
  'P0001','BILLING_FOUNDING_PARTNER','fundadora nao troca de plano');
select throws_ok(
  $$select public.billing_schedule_cancellation(
    'eeee0059-0000-4000-8000-000000000005')$$,
  'P0001','BILLING_FOUNDING_PARTNER','fundadora nao cancela por aqui');

select * from finish();
rollback;
