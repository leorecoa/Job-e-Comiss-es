-- 075: preço contratado por assinatura. Mudar o preço público depois
-- da contratação não muda renovação, proporcional nem virada de
-- troca; fundadora segue sem retrato. Fixtures com rollback.
-- Rodar manualmente contra banco local descartável com migrações
-- 001-075.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

insert into public.barbershops(id,name,slug,operational_timezone,slot_step_minutes,business_hours)
select id,name,slug,'UTC',30,jsonb_object_agg(d,jsonb_build_object('active',true,'open','09:00','close','18:00'))
from (values
  ('eeee0075-0000-4000-8000-000000000001'::uuid,'T75 renovacao','t75-renovacao'),
  ('eeee0075-0000-4000-8000-000000000002'::uuid,'T75 downgrade','t75-downgrade'),
  ('eeee0075-0000-4000-8000-000000000003'::uuid,'T75 upgrade','t75-upgrade'),
  ('eeee0075-0000-4000-8000-000000000004'::uuid,'T75 fundadora','t75-fundadora')
) shops(id,name,slug)
cross join unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) d
group by id,name,slug;

-- Contratos antigos: Essencial a R$ 39,90 e Equipe a R$ 69,90.
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,
  asaas_subscription_id,contracted_price_cents)
values
  ('eeee0075-0000-4000-8000-000000000001','essencial','active',
   now()-interval '15 days',now()+interval '15 days','pix',
   'cus_t75_1','sub_t75_1',3990),
  ('eeee0075-0000-4000-8000-000000000002','equipe','active',
   now()-interval '15 days',now()+interval '15 days','pix',
   'cus_t75_2','sub_t75_2',6990),
  ('eeee0075-0000-4000-8000-000000000003','essencial','active',
   now()-interval '15 days',now()+interval '15 days','pix',
   'cus_t75_3','sub_t75_3',3990);
insert into public.tenant_subscriptions(barbershop_id,plan_code,status)
values ('eeee0075-0000-4000-8000-000000000004','founding_partner','active');

-- Preço público sobe depois da contratação.
update public.commercial_plans set price_cents = 5990 where code = 'essencial';
update public.commercial_plans set price_cents = 8990 where code = 'equipe';

-- Renovação espera e aceita o preço contratado, não o vigente.
select is(
  (public.billing_subscription_expected_price(
    'sub_t75_1',(now()+interval '15 days')::date)->>'price_cents')::integer,
  3990,'preco esperado da renovacao e o contratado');
select is(
  (public.billing_apply_webhook_event(
    'evt_t75_renewal','PAYMENT_CONFIRMED','sub_t75_1',
    'eeee0075-0000-4000-8000-000000000001',
    (now()+interval '15 days')::date,'pay_t75_renewal',3990)->>'result'),
  'processed','renovacao no preco contratado ativa');
select is(
  (select contracted_price_cents from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000001'),
  3990,'renovacao nao reajusta o retrato');

-- Upgrade: proporcional sobre o contratado (8990-3990) e retrato do alvo.
select is(
  (public.billing_schedule_plan_change(
    'eeee0075-0000-4000-8000-000000000003','equipe')->>'pending_plan_kind'),
  'upgrade_proration','upgrade agendado');
select ok(
  (select proration_amount_cents between 2490 and 2500
   from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000003'),
  'proporcional calculado sobre o preco contratado');
select is(
  (select pending_plan_price_cents from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000003'),
  8990,'retrato pendente e o preco do plano alvo no agendamento');
select lives_ok(
  $$select public.billing_attach_proration_payment(
    'eeee0075-0000-4000-8000-000000000003','pay_t75_proration',
    'https://www.asaas.com/i/t75')$$,
  'cobranca avulsa ligada ao upgrade');
select is(
  (public.billing_apply_proration_payment(
    'evt_t75_paid','PAYMENT_CONFIRMED','pay_t75_proration',2500,
    (now()+interval '15 days')::date)->>'result'),
  'processed','diferenca paga libera o plano maior');
select is(
  (select plan_code from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000003'),
  'equipe','plano maior apos pagamento');
select is(
  (select contracted_price_cents from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000003'),
  8990,'retrato pendente vira contratado no upgrade');
select is(
  (select pending_plan_price_cents from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000003'),
  null,'retrato pendente limpo apos upgrade');
update public.commercial_plans set price_cents = 9990 where code = 'equipe';
select is(
  (public.billing_apply_proration_payment(
    'evt_t75_paid','PAYMENT_CONFIRMED','pay_t75_proration',2500,
    (now()+interval '15 days')::date)->>'price_cents')::integer,
  8990,'duplicado devolve o preco contratado, nao o vigente');

-- Downgrade: renovação espera o retrato pendente; ciclo atual, o contratado.
select is(
  (public.billing_schedule_plan_change(
    'eeee0075-0000-4000-8000-000000000002','essencial')->>'pending_plan_kind'),
  'downgrade_renewal','downgrade agendado');
select is(
  (select pending_plan_price_cents from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000002'),
  5990,'retrato pendente do downgrade gravado');
select is(
  (public.billing_subscription_expected_price(
    'sub_t75_2',(now()+interval '15 days')::date)->>'price_cents')::integer,
  5990,'renovacao com downgrade espera o retrato pendente');
select is(
  (public.billing_subscription_expected_price(
    'sub_t75_2',now()::date)->>'price_cents')::integer,
  6990,'ciclo atual espera o preco contratado');
select is(
  (public.billing_clear_pending_plan_change(
    'eeee0075-0000-4000-8000-000000000002')->>'pending_plan_code'),
  null,'desfazer a troca limpa a pendencia');
select is(
  (select pending_plan_price_cents from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000002'),
  null,'desfazer a troca limpa o retrato pendente');
select is(
  (public.billing_schedule_plan_change(
    'eeee0075-0000-4000-8000-000000000002','essencial')->>'pending_plan_kind'),
  'downgrade_renewal','downgrade reagendado');
update public.tenant_subscriptions
set pending_plan_effective_at = now()-interval '1 day',
    current_period_started_at = now()-interval '31 days',
    current_period_ends_at = now()-interval '1 day'
where barbershop_id='eeee0075-0000-4000-8000-000000000002';
select is(
  (public.billing_apply_webhook_event(
    'evt_t75_downgrade','PAYMENT_CONFIRMED','sub_t75_2',
    'eeee0075-0000-4000-8000-000000000002',
    (now()-interval '1 day')::date,'pay_t75_downgrade',5990)->>'result'),
  'processed','renovacao do downgrade no retrato pendente ativa');
select is(
  (select plan_code from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000002'),
  'essencial','plano menor vale na renovacao');
select is(
  (select contracted_price_cents from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000002'),
  5990,'retrato pendente vira contratado no downgrade');
select is(
  (select pending_plan_price_cents from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000002'),
  null,'retrato pendente limpo apos downgrade');

-- Mesma recorrência preserva o retrato; recorrência nova contrata o vigente.
select is(
  (public.billing_upsert_subscription(
    'eeee0075-0000-4000-8000-000000000001','essencial','active',
    null,null,now(),now()+interval '30 days','credit_card',
    'cus_t75_1','sub_t75_1')->>'contracted_price_cents')::integer,
  3990,'mesma recorrencia preserva o preco contratado');
select is(
  (public.billing_upsert_subscription(
    'eeee0075-0000-4000-8000-000000000001','essencial','active',
    null,null,now(),now()+interval '30 days','pix',
    'cus_t75_1','sub_t75_1_new')->>'contracted_price_cents')::integer,
  5990,'recorrencia nova grava o preco vigente do plano');

-- Fundadora sem retrato e retrato negativo recusado.
select is(
  (select contracted_price_cents from public.tenant_subscriptions
   where barbershop_id='eeee0075-0000-4000-8000-000000000004'),
  null,'fundadora sem preco contratado');
select throws_ok(
  $$update public.tenant_subscriptions set contracted_price_cents = -1
    where barbershop_id='eeee0075-0000-4000-8000-000000000004'$$,
  '23514',null,'retrato negativo recusado');

select * from finish();
rollback;
