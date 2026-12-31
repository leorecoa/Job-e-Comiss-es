-- 076: upgrade com diferença proporcional abaixo de R$ 5,00, mínimo do
-- provedor, agenda para a renovação sem cobrança avulsa; diferença de
-- R$ 5,00 mantém o fluxo proporcional. Fixtures com rollback.
-- Rodar manualmente contra banco local descartável com migrações 001-076.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into public.barbershops(id,name,slug,operational_timezone,slot_step_minutes,business_hours)
select id,name,slug,'UTC',30,jsonb_object_agg(d,jsonb_build_object('active',true,'open','09:00','close','18:00'))
from (values
  ('eeee0076-0000-4000-8000-000000000001'::uuid,'T76 abaixo','t76-abaixo'),
  ('eeee0076-0000-4000-8000-000000000002'::uuid,'T76 minimo','t76-minimo'),
  ('eeee0076-0000-4000-8000-000000000003'::uuid,'T76 renovacao','t76-renovacao'),
  ('eeee0076-0000-4000-8000-000000000004'::uuid,'T76 desfazer','t76-desfazer')
) shops(id,name,slug)
cross join unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) d
group by id,name,slug;

-- Diferença de R$ 4,99: ciclo de 30 dias, restam 4 dias 23h50.
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,asaas_subscription_id,
  contracted_price_cents)
values ('eeee0076-0000-4000-8000-000000000001','essencial','active',
  now()-interval '25 days 10 minutes',
  now()+interval '4 days 23 hours 50 minutes',
  'pix','cus_t76_1','sub_t76_1',4990);
-- Diferença de exatamente R$ 5,00: restam 5 dias e 5 minutos de 30.
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,asaas_subscription_id,
  contracted_price_cents)
values ('eeee0076-0000-4000-8000-000000000002','essencial','active',
  now()-interval '24 days 23 hours 55 minutes',
  now()+interval '5 days 5 minutes',
  'pix','cus_t76_2','sub_t76_2',4990);
-- Diferença de 1 centavo: restam 10 minutos do ciclo.
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,asaas_subscription_id,
  contracted_price_cents)
values ('eeee0076-0000-4000-8000-000000000003','essencial','active',
  now()-interval '29 days 23 hours 50 minutes',
  now()+interval '10 minutes',
  'pix','cus_t76_3','sub_t76_3',4990);
-- Desfazer o agendamento de renovação.
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,asaas_subscription_id,
  contracted_price_cents)
values ('eeee0076-0000-4000-8000-000000000004','essencial','active',
  now()-interval '29 days',now()+interval '1 day',
  'pix','cus_t76_4','sub_t76_4',4990);

-- Abaixo do mínimo: agenda para a renovação, sem valor proporcional.
select is(
  (public.billing_schedule_plan_change(
    'eeee0076-0000-4000-8000-000000000001','equipe')->>'pending_plan_kind'),
  'upgrade_renewal','diferenca de 4,99 agenda para a renovacao');
select is(
  (select proration_amount_cents from public.tenant_subscriptions
   where barbershop_id='eeee0076-0000-4000-8000-000000000001'),
  null,'sem cobranca proporcional abaixo do minimo');
select is(
  (select plan_code from public.tenant_subscriptions
   where barbershop_id='eeee0076-0000-4000-8000-000000000001'),
  'essencial','plano atual vale ate a renovacao');
select is(
  private.effective_plan_code('essencial','equipe','upgrade_renewal',
    now()+interval '5 days',now()),
  'essencial','plano novo nao vale antes da renovacao');
select is(
  private.effective_plan_code('essencial','equipe','upgrade_renewal',
    now()+interval '5 days',now()+interval '6 days'),
  'equipe','plano novo vale da renovacao em diante');
select is(
  (public.billing_subscription_expected_price(
    'sub_t76_1',(now()+interval '5 days')::date)->>'price_cents')::integer,
  7990,'renovacao espera preco do plano maior');
select is(
  (public.billing_subscription_expected_price(
    'sub_t76_1',(now()-interval '1 day')::date)->>'price_cents')::integer,
  4990,'ciclo atual espera preco contratado');
select is(
  (public.billing_schedule_plan_change(
    'eeee0076-0000-4000-8000-000000000001','equipe')->>'pending_plan_kind'),
  'upgrade_renewal','repetir mantem o agendamento de renovacao');

-- No mínimo: fluxo proporcional vigente, sem mudança.
select is(
  (public.billing_schedule_plan_change(
    'eeee0076-0000-4000-8000-000000000002','equipe')->>'pending_plan_kind'),
  'upgrade_proration','diferenca de 5,00 cobra proporcional');
select is(
  (select proration_amount_cents from public.tenant_subscriptions
   where barbershop_id='eeee0076-0000-4000-8000-000000000002'),
  500,'valor proporcional de exatamente 5,00');

-- Virada na renovação: webhook da renovação promove plano e retrato.
select is(
  (public.billing_schedule_plan_change(
    'eeee0076-0000-4000-8000-000000000003','equipe')->>'pending_plan_kind'),
  'upgrade_renewal','diferenca de 1 centavo agenda para a renovacao');
update public.tenant_subscriptions
set pending_plan_effective_at = now()-interval '1 hour',
    current_period_ends_at = now()-interval '1 hour'
where barbershop_id='eeee0076-0000-4000-8000-000000000003';
select is(
  (public.billing_apply_webhook_event(
    'evt_t76_renewal','PAYMENT_CONFIRMED','sub_t76_3',
    'eeee0076-0000-4000-8000-000000000003',current_date,
    'pay_t76_renewal',7990)->>'result'),
  'processed','renovacao pelo valor do plano maior processada');
select is(
  (select plan_code from public.tenant_subscriptions
   where barbershop_id='eeee0076-0000-4000-8000-000000000003'),
  'equipe','plano maior vale apos a renovacao paga');
select is(
  (select contracted_price_cents from public.tenant_subscriptions
   where barbershop_id='eeee0076-0000-4000-8000-000000000003'),
  7990,'retrato pendente vira preco contratado');
select is(
  (select pending_plan_code from public.tenant_subscriptions
   where barbershop_id='eeee0076-0000-4000-8000-000000000003'),
  null,'agendamento limpo apos a virada');

-- Desfazer volta ao plano atual sem pendência.
select is(
  (public.billing_schedule_plan_change(
    'eeee0076-0000-4000-8000-000000000004','equipe')->>'pending_plan_kind'),
  'upgrade_renewal','agendamento para desfazer');
select lives_ok(
  $$select public.billing_clear_pending_plan_change(
    'eeee0076-0000-4000-8000-000000000004')$$,
  'desfazer agendamento de renovacao');
select is(
  (select pending_plan_code from public.tenant_subscriptions
   where barbershop_id='eeee0076-0000-4000-8000-000000000004'),
  null,'sem pendencia apos desfazer');

select * from finish();
rollback;
