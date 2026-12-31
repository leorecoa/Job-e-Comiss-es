-- Etapa E3: bloqueio suave interno (dono/barbeiro), leitura mínima de
-- acesso e limite de barbeiros do plano. Fixtures com rollback.
-- Rodar manualmente contra banco local descartável com migrações 001-045.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- Lojas: 1 bloqueada (vencida há 10 dias), 2 em tolerância (vencida há
-- 1 dia), 3 grandfather (sem assinatura), 4 Essencial no limite (2 barbeiros).
insert into public.barbershops(id,name,slug,operational_timezone,slot_step_minutes,business_hours)
select id,name,slug,'UTC',30,jsonb_object_agg(d,jsonb_build_object('active',true,'open','09:00','close','18:00'))
from (values
  ('eeee0045-0000-4000-8000-000000000001'::uuid,'E3 blocked','e3-blocked'),
  ('eeee0045-0000-4000-8000-000000000002'::uuid,'E3 grace','e3-grace'),
  ('eeee0045-0000-4000-8000-000000000003'::uuid,'E3 grandfather','e3-grandfather'),
  ('eeee0045-0000-4000-8000-000000000004'::uuid,'E3 limit','e3-limit')
) shops(id,name,slug)
cross join unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) d
group by id,name,slug;

insert into public.barbers(id,name,barbershop_id) values
  ('eeee0045-0000-4000-8000-000000000011','Barber blocked','eeee0045-0000-4000-8000-000000000001'),
  ('eeee0045-0000-4000-8000-000000000012','Barber grace','eeee0045-0000-4000-8000-000000000002'),
  ('eeee0045-0000-4000-8000-000000000013','Barber grandfather','eeee0045-0000-4000-8000-000000000003'),
  ('eeee0045-0000-4000-8000-000000000014','Limit one','eeee0045-0000-4000-8000-000000000004'),
  ('eeee0045-0000-4000-8000-000000000015','Limit two','eeee0045-0000-4000-8000-000000000004');
insert into public.services(id,name,barbershop_id,price,duration_minutes,commission_rate) values
  ('eeee0045-0000-4000-8000-000000000021','Corte','eeee0045-0000-4000-8000-000000000001',50,30,50),
  ('eeee0045-0000-4000-8000-000000000022','Corte','eeee0045-0000-4000-8000-000000000002',50,30,50),
  ('eeee0045-0000-4000-8000-000000000023','Corte','eeee0045-0000-4000-8000-000000000003',50,30,50);
insert into auth.users(id,aud,role,email) values
  ('eeee0045-0000-4000-8000-000000000031','authenticated','authenticated','e3-owner-blocked@example.test'),
  ('eeee0045-0000-4000-8000-000000000032','authenticated','authenticated','e3-owner-grace@example.test'),
  ('eeee0045-0000-4000-8000-000000000033','authenticated','authenticated','e3-owner-grandfather@example.test'),
  ('eeee0045-0000-4000-8000-000000000034','authenticated','authenticated','e3-barber-blocked@example.test');
insert into public.profiles(id,role,active,barbershop_id,barber_id) values
  ('eeee0045-0000-4000-8000-000000000031','owner',true,'eeee0045-0000-4000-8000-000000000001',null),
  ('eeee0045-0000-4000-8000-000000000032','owner',true,'eeee0045-0000-4000-8000-000000000002',null),
  ('eeee0045-0000-4000-8000-000000000033','owner',true,'eeee0045-0000-4000-8000-000000000003',null),
  ('eeee0045-0000-4000-8000-000000000034','barber',true,'eeee0045-0000-4000-8000-000000000001','eeee0045-0000-4000-8000-000000000011');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status,current_period_started_at,current_period_ends_at,payment_method) values
  ('eeee0045-0000-4000-8000-000000000001','essencial','active',now()-interval '40 days',now()-interval '10 days','pix'),
  ('eeee0045-0000-4000-8000-000000000002','essencial','active',now()-interval '31 days',now()-interval '1 day','pix'),
  ('eeee0045-0000-4000-8000-000000000004','essencial','active',now()-interval '10 days',now()+interval '20 days','pix');

select ok(has_function_privilege('authenticated','public.get_tenant_subscription_access()','EXECUTE'),
  'dono/barbeiro autenticado lê o acesso mínimo');
select ok(not has_function_privilege('anon','public.get_tenant_subscription_access()','EXECUTE')
  and not has_function_privilege('service_role','public.get_tenant_subscription_access()','EXECUTE'),
  'anon/service_role sem leitura de acesso');

-- Bloqueado: dono e barbeiro não criam agendamento interno.
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"eeee0045-0000-4000-8000-000000000031","role":"authenticated"}',true);
select throws_ok($$select public.create_owner_appointment('eeee0045-0000-4000-8000-000000000021','eeee0045-0000-4000-8000-000000000011','Cliente Teste','81999999999','2030-01-07T09:00Z',null)$$,
  'P0001','BILLING_SUBSCRIPTION_BLOCKED','dono bloqueado não agenda');
select set_config('request.jwt.claims','{"sub":"eeee0045-0000-4000-8000-000000000034","role":"authenticated"}',true);
select throws_ok($$select * from public.create_barber_appointment('eeee0045-0000-4000-8000-000000000021','Cliente Teste','81999999999','2030-01-07T09:00Z',null)$$,
  'P0001','BILLING_SUBSCRIPTION_BLOCKED','barbeiro bloqueado não agenda');

-- Leitura mínima: barbeiro vê blocked sem plano/preço; dono em tolerância agenda.
select is((select effective_status||'/'||can_create_new_appointments::text
  from public.get_tenant_subscription_access()),'blocked/false','barbeiro lê blocked e pode-agendar falso');
select set_config('request.jwt.claims','{"sub":"eeee0045-0000-4000-8000-000000000032","role":"authenticated"}',true);
select is((select effective_status||'/'||can_create_new_appointments::text
  from public.get_tenant_subscription_access()),'past_due/true','tolerância lê past_due e pode agendar');
select lives_ok($$select public.create_owner_appointment('eeee0045-0000-4000-8000-000000000022','eeee0045-0000-4000-8000-000000000012','Cliente Teste','81999999999','2030-01-07T09:00Z',null)$$,
  'tolerância agenda normalmente');

-- Sem assinatura pausa desde as migrações 056/058 (fundadora é explícita).
select set_config('request.jwt.claims','{"sub":"eeee0045-0000-4000-8000-000000000033","role":"authenticated"}',true);
select is((select effective_status||'/'||can_create_new_appointments::text
  from public.get_tenant_subscription_access()),'unassigned/false','sem assinatura lê unassigned e não agenda');
select throws_ok($$select public.create_owner_appointment('eeee0045-0000-4000-8000-000000000023','eeee0045-0000-4000-8000-000000000013','Cliente Teste','81999999999','2030-01-07T09:00Z',null)$$,
  'P0001','BILLING_SUBSCRIPTION_BLOCKED','sem assinatura não agenda');
reset role;

-- Limite do Essencial: 3º ativo recusa, inativo entra, reativar recusa,
-- editar quem já está ativo não trava.
select throws_ok($$insert into public.barbers(id,name,barbershop_id,active)
  values('eeee0045-0000-4000-8000-000000000016','Limit three','eeee0045-0000-4000-8000-000000000004',true)$$,
  'P0001','BILLING_BARBER_LIMIT_EXCEEDED','terceiro barbeiro ativo no Essencial é recusado');
select lives_ok($$insert into public.barbers(id,name,barbershop_id,active)
  values('eeee0045-0000-4000-8000-000000000016','Limit three','eeee0045-0000-4000-8000-000000000004',false)$$,
  'barbeiro inativo pode ser cadastrado');
select throws_ok($$update public.barbers set active=true
  where id='eeee0045-0000-4000-8000-000000000016'$$,
  'P0001','BILLING_BARBER_LIMIT_EXCEEDED','reativar acima do limite é recusado');
select lives_ok($$update public.barbers set name='Limit one renamed'
  where id='eeee0045-0000-4000-8000-000000000014'$$,
  'editar barbeiro já ativo não trava');
select throws_ok($$insert into public.barbers(id,name,barbershop_id,active)
  values('eeee0045-0000-4000-8000-000000000017','Grandfather extra','eeee0045-0000-4000-8000-000000000003',true)$$,
  'P0001','BILLING_WRITE_PAUSED','sem assinatura não cadastra barbeiro');

select * from finish();
rollback;
