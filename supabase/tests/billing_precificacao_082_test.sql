-- 082: precificação por ciclo, fundador travado, Rede por contato e
-- recursos por plano. Fixtures com rollback.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into public.barbershops(id,name,slug,operational_timezone,slot_step_minutes,business_hours)
select id,name,slug,'UTC',30,jsonb_object_agg(d,jsonb_build_object('active',true,'open','09:00','close','18:00'))
from (values
  ('eeee0082-0000-4000-8000-000000000001'::uuid,'T82 essencial','t82-essencial'),
  ('eeee0082-0000-4000-8000-000000000002'::uuid,'T82 equipe','t82-equipe'),
  ('eeee0082-0000-4000-8000-000000000003'::uuid,'T82 teste','t82-teste'),
  ('eeee0082-0000-4000-8000-000000000004'::uuid,'T82 fundadora','t82-fundadora'),
  ('eeee0082-0000-4000-8000-000000000005'::uuid,'T82 anual','t82-anual')
) shops(id,name,slug)
cross join unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) d
group by id,name,slug;

-- Catálogo aprovado.
select is((select monthly_price_cents::text||'/'||annual_price_cents::text||'/'||
    founder_monthly_price_cents::text||'/'||founder_annual_price_cents::text
  from public.commercial_plans where code='essencial'),
  '5990/59900/4990/49900','Essencial mensal/anual e fundador');
select is((select monthly_price_cents::text||'/'||annual_price_cents::text||'/'||
    founder_monthly_price_cents::text||'/'||founder_annual_price_cents::text
  from public.commercial_plans where code='equipe'),
  '8990/89900/7990/79900','Equipe mensal/anual e fundador');
select is((select monthly_price_cents::text||'/'||annual_price_cents::text||'/'||
    min_barbers::text||'/'||self_serve::text
  from public.commercial_plans where code='rede'),
  '12990/129900/6/false','Rede 6+ por contato, sem autosservico');
select is((select coalesce(price_cents::text,'null')||'/'||
    coalesce(max_barbers::text,'null')||'/'||includes_loyalty::text
  from public.commercial_plans where code='founding_partner'),
  'null/null/true','parceira fundadora gratuita, sem teto, com recursos');

insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,
  current_period_ends_at,payment_method,asaas_customer_id,
  asaas_subscription_id,contracted_price_cents,billing_cycle,founder_locked)
values
  ('eeee0082-0000-4000-8000-000000000001','essencial','active',
   now()-interval '15 days',now()+interval '15 days','pix',
   'cus_t82_1','sub_t82_1',4990,'monthly',true),
  ('eeee0082-0000-4000-8000-000000000002','equipe','active',
   now()-interval '15 days',now()+interval '15 days','pix',
   'cus_t82_2','sub_t82_2',8990,'monthly',false),
  ('eeee0082-0000-4000-8000-000000000005','equipe','active',
   now()-interval '15 days',now()+interval '15 days','pix',
   'cus_t82_5','sub_t82_5',8990,'monthly',false);
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,trial_started_at,trial_ends_at)
values ('eeee0082-0000-4000-8000-000000000003','essencial','trialing',
  now()-interval '1 day',now()+interval '13 days');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status)
values ('eeee0082-0000-4000-8000-000000000004','founding_partner','active');

-- Recursos por plano e estado.
select is(private.plan_feature_enabled(
  'eeee0082-0000-4000-8000-000000000001','loyalty'),false,
  'Essencial pago sem fidelidade');
select is(private.plan_feature_enabled(
  'eeee0082-0000-4000-8000-000000000002','wallet'),true,
  'Equipe pago com Wallet');
select is(private.plan_feature_enabled(
  'eeee0082-0000-4000-8000-000000000003','google_reviews'),false,
  'teste sem avaliacoes do Google');
select is(private.plan_feature_enabled(
  'eeee0082-0000-4000-8000-000000000004','loyalty'),true,
  'parceira fundadora com fidelidade');

-- Rede nunca reserva pelo autosserviço.
select throws_ok(
  $$select public.billing_reserve_subscription(
    'eeee0082-0000-4000-8000-000000000003','rede','pix')$$,
  'P0001','BILLING_PLAN_NOT_SELLABLE','Rede nao e autosservico');

-- Retrato inválido recusado; fundador válido aceito no upsert.
select throws_ok(
  $$select public.billing_upsert_subscription(
    'eeee0082-0000-4000-8000-000000000003','essencial','pending',
    null,null,null,null,'pix','cus_t82_3','sub_t82_3',
    'monthly',1234,false)$$,
  'P0001','BILLING_PLAN_NOT_SELLABLE','preco arbitrario recusado');
select is((public.billing_upsert_subscription(
    'eeee0082-0000-4000-8000-000000000003','essencial','pending',
    null,null,null,null,'pix','cus_t82_3','sub_t82_3',
    'annual',49900,true)->>'billing_cycle'),'annual',
  'fundador anual gravado no ciclo anual');

-- Webhook anual abre período de um ano.
select is((public.billing_apply_webhook_event(
    'evt_t82_annual','PAYMENT_CONFIRMED','sub_t82_3',
    'eeee0082-0000-4000-8000-000000000003',current_date,
    'pay_t82_annual',49900)->>'result'),'processed',
  'pagamento anual processa');
select ok((select current_period_ends_at > current_period_started_at + interval '360 days'
  from public.tenant_subscriptions
  where barbershop_id='eeee0082-0000-4000-8000-000000000003'),
  'periodo anual de um ano');

-- Troca de ciclo vale na renovação, sem proporcional.
select is((public.billing_schedule_plan_change(
    'eeee0082-0000-4000-8000-000000000005','equipe',
    'annual',89900,false)->>'pending_plan_kind'),'upgrade_renewal',
  'troca para anual agenda na renovacao');
select is((select pending_billing_cycle from public.tenant_subscriptions
  where barbershop_id='eeee0082-0000-4000-8000-000000000005'),'annual',
  'ciclo alvo gravado no agendamento');
select is((public.billing_subscription_expected_price(
    'sub_t82_5',(now()+interval '15 days')::date)->>'price_cents')::integer,
  89900,'renovacao espera preco anual');

-- Cancelar perde o preço de fundador.
select is((public.billing_schedule_cancellation(
    'eeee0082-0000-4000-8000-000000000001')->>'cancel_at_period_end')::boolean,
  true,'cancelamento agendado');
select is((select founder_locked from public.tenant_subscriptions
  where barbershop_id='eeee0082-0000-4000-8000-000000000001'),false,
  'cancelar perde a marca de fundador');
select is((select contracted_price_cents from public.tenant_subscriptions
  where barbershop_id='eeee0082-0000-4000-8000-000000000001'),5990,
  'retrato volta ao preco normal do ciclo');

-- Avaliações do Google: ligar fora do plano recusa, dado preservado.
update public.barbershops
set google_reviews_url = 'https://g.page/t82'
where id='eeee0082-0000-4000-8000-000000000001';
select throws_ok(
  $$update public.barbershops set google_reviews_enabled = true
    where id='eeee0082-0000-4000-8000-000000000001'$$,
  'P0001','GOOGLE_REVIEWS_PLAN_REQUIRED','ligar avaliacoes fora do plano recusa');
select is((select google_reviews_url from public.barbershops
  where id='eeee0082-0000-4000-8000-000000000001'),'https://g.page/t82',
  'link de avaliacoes preservado');
update public.barbershops
set google_reviews_url = 'https://g.page/t82-equipe',
    google_reviews_enabled = true
where id='eeee0082-0000-4000-8000-000000000002';
select is((select google_reviews_enabled from public.barbershops
  where id='eeee0082-0000-4000-8000-000000000002'),true,
  'Equipe liga avaliacoes');

-- Upgrade no mesmo ciclo com fundador: proporcional sobre o retrato.
select is((public.billing_schedule_plan_change(
    'eeee0082-0000-4000-8000-000000000002','rede',
    'monthly',12990,false)->>'pending_plan_kind'),'upgrade_proration',
  'upgrade para Rede proporcional no mesmo ciclo');
select is((select pending_plan_price_cents from public.tenant_subscriptions
  where barbershop_id='eeee0082-0000-4000-8000-000000000002'),12990,
  'retrato da Rede gravado');

select * from finish();
rollback;
